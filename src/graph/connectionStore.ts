// [[engineering#Untrusted content]]
import { isTrustedSource } from "./deploymentConfig";
import { createNotifier } from "./storeKit";
import { processGraph, processChanged, graphSettled, graphBusy } from "./process";
import { allTopEditors, getOwningEditor } from "./activeGraph";
import type { GraphEditor } from "./graphEditor";
import type { Schemes } from "./schemes";
import { registerNodeForget, registerNodeForgetAll } from "./nodeStoreRegistry";
import { docMetaStore } from "./docMetaStore";
import { settingsStore } from "./settingsStore";
import { pushNotice, dismissNotice } from "./noticeStore";
import { foreignCardStore } from "./foreignCardStore";
import { isSolError, solError, throwSol, type SolError } from "./errorValue";

type ConnectionStatus = "idle" | "loading" | "ok" | "error" | "gated";

export interface ConnectionState {
  status: ConnectionStatus;
  message?: string;
  rows?: number;
  cols?: number;
  /** How many files one read took, where it took several. */
  files?: number;
  fetchedAt?: number;
  /** What is wired in has changed since the answer standing, which waits for the next refresh. */
  held?: boolean;
}

const IDLE: ConnectionState = { status: "idle" };

let _gen = 0;
const _tokens = new Map<string, number>();
const _states = new Map<string, ConnectionState>();
const _live = new Set<string>();
const _landed = new Map<string, number>();
/** What each card with wired inputs last asked for: the refresh it asked under, its own settings, what was wired in. */
const _asked = new Map<string, { stamp: string; own: string; cables: string; wired: string; key: string }>();
/** Cards that asked anew and hold nothing until every load has settled, since what feeds them may still be landing. */
const _settling = new Set<string>();
const _neverHeld = new Map<string, number>();
const _timers = new Map<string, { minutes: number; handle: ReturnType<typeof setInterval> }>();
const { notify, subscribe, version } = createNotifier();

/** A composite's many runs under way: what each card first asked, those that then asked something else, and those that
 *  did in an earlier try at the same runs. */
interface ManyRuns { ids: ReadonlySet<string>; asked: Map<string, string>; differed: Set<string>; refused: ReadonlySet<string> }
const _manyRuns = new Set<ManyRuns>();
const MANY_RUNS_TRIES = 4;
const MANY_QUESTIONS = "This card keeps one answer at a time, and each run of the Composite asks it for something different. Do the lookups outside the Composite and wire the answers in.";

/** The error a card gives when a composite's runs ask it different things. */
export function isManyQuestions(v: unknown): v is SolError {
  return isSolError(v) && v.message === MANY_QUESTIONS;
}

/** Throws where a run asks card `id` something other than its first run did. */
function holdToOneQuestion(id: string, reference: string): void {
  for (const runs of _manyRuns) {
    if (!runs.ids.has(id)) continue;
    const first = runs.asked.get(id);
    if (first === undefined) runs.asked.set(id, reference);
    else if (first !== reference) runs.differed.add(id);
    if (runs.refused.has(id) || runs.differed.has(id)) throwSol(solError("#DOMAIN!", MANY_QUESTIONS));
  }
}

export const connectionStore = {
  gen: () => _gen,
  token: (id: string) => _tokens.get(id) ?? 0,
  key(id: string, reference: string): string {
    _live.add(id);
    holdToOneQuestion(id, reference);
    return `${_gen}:${_tokens.get(id) ?? 0}:${reference}`;
  },

  /** The key of a card whose reference is partly wired in ([[live-connections#A cadence holds wired changes]]): with a
   *  cadence (`minutes`), a change in `wired` alone keeps the key of the answer standing, and the state says `held`.
   *  `own` is the card's own settings, whose edits ask at once, as a cable connected, dropped or swapped does. */
  askKey(id: string, minutes: number, own: string, wired: string, standing = connectionStore.getState(id).status === "ok"): string {
    const stamp = `${_gen}:${_tokens.get(id) ?? 0}`;
    const key = connectionStore.key(id, JSON.stringify([own, wired]));
    const last = _asked.get(id);
    const cables = cablesInto(id);
    const held = minutes > 0 && standing && !!last && last.stamp === stamp && last.own === own && last.cables === cables && last.wired !== wired
      && !_settling.has(id) && !_neverHeld.has(id);
    const state = connectionStore.getState(id);
    if ((state.held ?? false) !== held) connectionStore.setState(id, { ...state, held });
    if (held) return last.key;
    if (last?.stamp !== stamp) settleBeforeHolding(id);
    _asked.set(id, { stamp, own, cables, wired, key });
    return key;
  },

  isHeld: (id: string): boolean => _states.get(id)?.held === true,

  /** Runs `fn` with nothing held on these cards: a composite's Solve asks for fresh answers, and a run of many passes
   *  gives a card another input each pass. */
  async withoutHolding<T>(ids: Iterable<string>, fn: () => Promise<T>): Promise<T> {
    const all = [...ids];
    for (const id of all) _neverHeld.set(id, (_neverHeld.get(id) ?? 0) + 1);
    try { return await fn(); } finally {
      for (const id of all) {
        const n = (_neverHeld.get(id) ?? 1) - 1;
        if (n > 0) _neverHeld.set(id, n); else _neverHeld.delete(id);
      }
    }
  },

  /** Runs `fn`, a composite's many runs over these cards, where a card the runs ask different things answers an error
   *  in all of them ([[live-connections#One question per run]]). */
  async oneQuestion<T>(ids: Iterable<string>, fn: () => Promise<T>): Promise<T> {
    const all = new Set(ids), refused = new Set<string>();
    for (let tries = 1; ; tries++) {
      const runs: ManyRuns = { ids: all, asked: new Map(), differed: new Set(), refused };
      const landed = connectionStore.landedCount(all);
      _manyRuns.add(runs);
      let out: T;
      try { out = await fn(); } finally { _manyRuns.delete(runs); }
      const fresh = [...runs.differed].filter((id) => !refused.has(id));
      if (fresh.length === 0) return out;
      // An answer that landed between two runs can itself change what the card it feeds asks.
      if (tries < MANY_RUNS_TRIES && connectionStore.landedCount(all) !== landed) continue;
      for (const id of fresh) refused.add(id);
    }
  },

  /** What a holder of these node ids must re-key on: every refresh and every landed fetch of a live card among them. */
  liveStamp(ids: Iterable<string>): string {
    const parts: string[] = [];
    for (const id of ids) if (_live.has(id)) parts.push(`${id}:${_tokens.get(id) ?? 0}:${_landed.get(id) ?? 0}`);
    return parts.length ? `${_gen}|${parts.join(",")}` : "";
  },

  landedCount(ids: Iterable<string>): number {
    let n = 0;
    for (const id of ids) n += _landed.get(id) ?? 0;
    return n;
  },

  /** The card's own `data()` keeps its timer in step, so a card that is not mounted still refreshes. */
  autoRefresh(id: string, minutes: number) {
    _live.add(id);
    const m = Math.max(0, Math.round(minutes || 0));
    const cur = _timers.get(id);
    if ((cur?.minutes ?? 0) === m) return;
    clearTimer(id);
    if (m <= 0) return;
    const handle = setInterval(() => {
      if (!nodeExists(id)) { clearTimer(id); return; }
      void refreshConnection(id);
    }, m * 60_000);
    _timers.set(id, { minutes: m, handle });
  },

  autoRefreshMinutes: (id: string) => _timers.get(id)?.minutes ?? 0,

  getState: (id: string): ConnectionState => _states.get(id) ?? IDLE,
  setState(id: string, s: ConnectionState) {
    _states.set(id, s);
    notify();
  },
  forget(id: string) {
    const had = _states.delete(id);
    _tokens.delete(id);
    _live.delete(id);
    _landed.delete(id);
    _asked.delete(id);
    _settling.delete(id);
    clearTimer(id);
    if (had) notify();
  },

  subscribe,
  version,
};

/** Where each of a card's cables comes from. */
function cablesInto(id: string): string {
  const cables = getOwningEditor(id)?.connectionsInto(id) ?? [];
  return JSON.stringify(cables.map((c) => [c.targetInput, c.source, c.sourceOutput]).sort());
}

/** A card's reference split for `askKey`: its settings with the fields typed on it, and what its cables carry. */
export function ownAndWired(settings: string, fields: [cable: readonly unknown[] | undefined, value: string][]): [own: string, wired: string] {
  const isWired = fields.map(([cable]) => cable !== undefined && cable.length > 0);
  return [
    JSON.stringify([settings, ...fields.map(([, v], i) => (isWired[i] ? null : v))]),
    JSON.stringify(fields.map(([, v], i) => (isWired[i] ? v : null))),
  ];
}

function clearTimer(id: string): void {
  const t = _timers.get(id);
  if (t) clearInterval(t.handle);
  _timers.delete(id);
}

function hasDeep(editor: GraphEditor<Schemes>, id: string): boolean {
  if (editor.getNode(id)) return true;
  return editor.getNodes().some((n) => {
    const inner = (n as unknown as { internalEditor?: GraphEditor<Schemes> }).internalEditor;
    return !!inner && hasDeep(inner, id);
  });
}

// A card inside a deleted composite is never forgotten one by one, so its timer checks before it fires.
function nodeExists(id: string): boolean {
  return allTopEditors().some((e) => hasDeep(e, id));
}


/** With `id`, for that card: a card someone else wrote, pasted into the user's own document, asks too. */
export function networkAllowed(id?: string): boolean {
  if (settingsStore.get("alwaysAllowNetwork")) return true;
  if (id && foreignCardStore.holds(id, "network")) return false;
  // Asked for no card in particular, a card that waits speaks for them all.
  if (!id && foreignCardStore.any("network")) return false;
  if (!docMetaStore.isForeign()) return true;
  return docMetaStore.networkAllowed() === true;
}

/** Whether anything here waits on the network grant: the foreign document, or a pasted card someone else wrote. */
export function networkWaits(): boolean {
  if (settingsStore.get("alwaysAllowNetwork")) return false;
  return (docMetaStore.isForeign() && docMetaStore.networkAllowed() !== true) || (foreignCardStore.any("network") && _gated.size > 0);
}

const _gated = new Set<string>();
/** Gated cards whose value does not change with the connection counter, marked edited once allowed. */
const _gatedCards = new Map<string, { edited(): void }>();
let _prompted = false;
let _promptQueued = false;
let _promptNotice: number | undefined;
let _docGeneration = 0;

/** `url`, where the card knows it: a host the deployment vouches for (`deploymentConfig.ts`) never asks. */
export function requestNetwork(id: string, card?: { edited(): void }, url?: string): boolean {
  if (networkAllowed(id) || (url !== undefined && isTrustedSource(url))) { _gated.delete(id); _gatedCards.delete(id); return true; }
  if (card) _gatedCards.set(id, card);
  askNetwork(id);
  connectionStore.setState(id, { status: "gated" });
  return false;
}

/** Holds `key` (a card, or the markdown images a render withheld) for the one prompt. It notifies nothing, so a
 *  render may ask: the prompt waits a tick, until every gated card has asked. */
export function askNetwork(key: string): void {
  _gated.add(key);
  if (!_prompted && !_promptQueued) {
    _promptQueued = true;
    setTimeout(() => {
      _promptQueued = false;
      if (_prompted || !networkWaits() || _gated.size === 0) return;
      _prompted = true;
      const n = _gated.size;
      const generation = _docGeneration;
      _promptNotice = pushNotice(
        `This document connects to ${n} ${n === 1 ? "service" : "services"}. Allow it to fetch?`,
        "warn",
        0,
        { label: "Allow", onClick: () => { if (generation === _docGeneration) allowNetwork(); } },
      );
    }, 0);
  }
}

export function allowNetwork(): void {
  if (docMetaStore.isForeign()) docMetaStore.setNetworkAllowed(true);
  foreignCardStore.allow("network");
  // A card a later change makes wait is a new question.
  _prompted = false;
  if (_promptNotice !== undefined) { dismissNotice(_promptNotice); _promptNotice = undefined; }
  _gated.clear();
  for (const card of _gatedCards.values()) card.edited();
  _gatedCards.clear();
  void refreshAllConnections();
}

registerNodeForget((id) => { _gated.delete(id); _gatedCards.delete(id); connectionStore.forget(id); });
registerNodeForgetAll(() => {
  const had = _states.size > 0 || _tokens.size > 0;
  _states.clear();
  _tokens.clear();
  _live.clear();
  _landed.clear();
  _asked.clear();
  _settling.clear();
  for (const id of [..._timers.keys()]) clearTimer(id);
  _gated.clear();
  _gatedCards.clear();
  _prompted = false;
  _docGeneration++;
  if (_promptNotice !== undefined) { dismissNotice(_promptNotice); _promptNotice = undefined; }
  if (had) notify();
});

let _recalcQueued = false;
const _inflight = new Map<Promise<unknown>, string | undefined>();

/** `id` names the card the load belongs to, so a holder of that card can wait on it. */
export function trackInflight<T>(p: Promise<T>, id?: string): Promise<T> {
  _inflight.set(p, id);
  const done = () => { _inflight.delete(p); };
  p.then(done, done);
  return p;
}

/** A card's background fetch: tracked until it has landed, then one coalesced recompute. */
export function fetchInBackground(id: string, p: Promise<unknown>): void {
  void trackInflight(p.then(() => scheduleConnectionRecalc(id)), id);
}

function pendingFor(ids?: Iterable<string>): Promise<unknown>[] {
  if (!ids) return [..._inflight.keys()];
  const want = new Set(ids);
  return [..._inflight].filter(([, id]) => id !== undefined && want.has(id)).map(([p]) => p);
}

/** With `ids`, only the loads of those cards. */
export async function whenConnectionsSettled(ids?: Iterable<string>): Promise<void> {
  const scope = ids ? [...ids] : undefined;
  for (let pending = pendingFor(scope); pending.length > 0; pending = pendingFor(scope)) {
    await Promise.allSettled(pending);
  }
}

/** With `ids`, only the loads of those cards. */
export function hasInflightConnections(ids?: Iterable<string>): boolean {
  return ids ? pendingFor(ids).length > 0 : _inflight.size > 0;
}

let _watching = false;
function settleBeforeHolding(id: string): void {
  _settling.add(id);
  if (_watching) return;
  _watching = true;
  void (async () => {
    // A landing queues its recompute for the next tick, and that pass may start the next fetch of a chain.
    do {
      await new Promise((r) => setTimeout(r, 0));
      await whenConnectionsSettled();
      await new Promise((r) => setTimeout(r, 0));
      await graphSettled();
    } while (_inflight.size > 0 || _recalcQueued || graphBusy());
    _settling.clear();
    _watching = false;
  })();
}

/** `id` names the card whose fetch landed, so a heavy composite holding it turns stale. The landings of one tick
 *  recompute together, only what those cards feed; one with no id asks for the whole graph. */
let _landedSince = new Set<string>();
let _wholeSince = false;
export function scheduleConnectionRecalc(id?: string): void {
  if (id) { _landed.set(id, (_landed.get(id) ?? 0) + 1); _landedSince.add(id); }
  else _wholeSince = true;
  if (_recalcQueued) return;
  _recalcQueued = true;
  setTimeout(() => {
    _recalcQueued = false;
    const ids = _landedSince, whole = _wholeSince;
    _landedSince = new Set(); _wholeSince = false;
    void (whole ? processGraph() : processChanged(ids));
  }, 0);
}

export async function refreshConnection(id: string): Promise<void> {
  _tokens.set(id, (_tokens.get(id) ?? 0) + 1);
  await processChanged([id]);
}

export async function refreshAllConnections(): Promise<void> {
  _gen++;
  notify();
  await processGraph();
}
