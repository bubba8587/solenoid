// [[A1]] visualGraphCalculator, [[mcp-server#What a run can reach]]
// A saved graph run off the canvas through a real editor and engine: `solenoid run` under Node, and an AI app's
// questions in the app's own worker.
import { GraphConnection, GraphNode } from "../graphModel";
import { DataflowEngine } from "../dataflowEngine";
import { GraphEditor } from "../graphEditor";
import * as Nodes from "../nodeClasses";
import { CompositeNode } from "../nodes/composite";
import { ScriptNode } from "../nodes/script";
import type { SavedNode as WholeNode } from "../persistence";
import { LocalFileNode, VaultFolderNode } from "../nodes/connection";
import { HtmlPageNode } from "../nodes/htmlPage";
import { isFullPath } from "../pickedFiles";
import { FormatControllerNode } from "../nodes/formatController";
import { ctorRegistry } from "../nodeCtorRegistry";
import type { Schemes } from "../schemes";
import { isFrameRef, readFrame } from "../frameBackend";
import { isFrameValue, isCubeValue, frameRowCount, type FrameColType } from "../frame";
import { isSolDate } from "../dateValue";
import { isSolError } from "../errorValue";
import { isUnitCell } from "../unitValue";
import { displayMagnitudeOf } from "../unitBridge";
import { formatDateSerial } from "../nodes/dateSerial";
import { computeAll } from "../graphCompute";
import { sameCard, stableText } from "../flow/flowHistoryDigest";
import { fullCard } from "../graphDefaults";
import { setFsProvider, type FsProvider } from "../fileBridge";
import { settingsStore } from "../settingsStore";
import { connectionStore, whenConnectionsSettled } from "../connectionStore";
import { holdAllScripts, scriptGate } from "../scriptGate";
import { withImpliedRows } from "../textFormRows";
import { forgetAllNodes } from "../nodeStoreRegistry";
import { docMetaStore } from "../docMetaStore";
import { nodeNameStore } from "../nodeNameStore";
import { frameFormatStore, type FrameColumnFormat } from "../frameFormatStore";
import { restoreLiterals } from "../literalFields";
import { remapNodeRefs, type NodeRefs } from "../persistenceCore";
import { reconcileFcTypes } from "../fcReconcile";
import { runNotes } from "./runNotes";

type SavedNode = {
  id: string;
  type: string;
  /** The card's name in the document, which the text form addresses it by. */
  name?: string;
  init?: Record<string, unknown>;
  literals?: Record<string, number>;
  stringLiterals?: Record<string, string>;
};
type SavedConnection = { source: string; sourceOutput: string; target: string; targetInput: string };
type SavedGraph = {
  nodes: SavedNode[];
  connections: SavedConnection[];
  frameFormats?: FrameColumnFormat[];
  meta?: { author?: string; tags?: string[]; foreign?: boolean; networkAllowed?: boolean; scriptsAllowed?: boolean };
};

type NodeCtor = new (init?: Record<string, unknown>) => GraphNode;

export async function resolveFrameRefs(v: unknown): Promise<unknown> {
  if (isFrameRef(v)) return readFrame(v);
  if (Array.isArray(v)) return Promise.all(v.map(resolveFrameRefs));
  if (v && typeof v === "object") {
    const entries = await Promise.all(
      Object.entries(v as Record<string, unknown>).map(async ([k, val]) => [k, await resolveFrameRefs(val)] as const),
    );
    return Object.fromEntries(entries);
  }
  return v;
}

const isoDate = (serial: number): unknown =>
  Number.isFinite(serial) ? formatDateSerial(serial, Number.isInteger(serial) ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:mm:ss") : null;

/** A value as plain JSON another program can read, as Write File's JSON spells a frame ([[C137]] datesNeverSerials): a
 *  date as ISO text, a Frame or Cube as its rows keyed by column name, a value with a unit as `{value, unit}` in the
 *  unit it shows, an error as `{error, message}` (its code alone inside a table row). */
export function plainValue(v: unknown, type?: FrameColType): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return type === "date" ? isoDate(v) : Number.isFinite(v) ? v : null;
  if (typeof v !== "object") return v;
  if (isSolDate(v)) return isoDate(v.__date);
  if (isSolError(v)) return type ? v.code : { error: v.code, message: v.message };
  if (isUnitCell(v)) return { value: displayMagnitudeOf(v), unit: v.display ?? "" };
  if (Array.isArray(v)) return v.map((x) => plainValue(x));
  if (isFrameValue(v)) {
    return Array.from({ length: frameRowCount(v) }, (_, i) =>
      Object.fromEntries(v.columns.map((c) => [c.name, plainValue(c.values[i] ?? null, c.type)])));
  }
  if (isCubeValue(v)) {
    const rows = v.columns.reduce((m, c) => Math.max(m, c.cells.length), 0);
    return Array.from({ length: rows }, (_, i) =>
      Object.fromEntries(v.columns.map((c) => [c.name, plainValue(c.cells[i] ?? null, c.type ?? "string")])));
  }
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, plainValue(x)]));
}

export interface AppSide { held: { vault?: boolean; data?: boolean }; demo: boolean; onScreen?: string[]; live?: LiveCard[]; /** Cards still loading on the person's screen, and what each says of it. */ updating?: Record<string, string> }
/** A card that ran on the person's screen and can't run here: its save, what it was given and what it answered. */
export interface LiveCard { card: SavedNode; inputs: Record<string, unknown[]>; outputs: Record<string, unknown> }
/** Stands for a folder the person hasn't allowed, so a card that reads it fails and never reads the demo vault instead. */
const HELD_FOLDER = "solenoid:not-allowed";

export interface RunOptions {
  /** Where the vault and the data folder are read. */
  fs?: FsProvider;
  /** Hears of the cards that have no answer; by default they go to stderr. */
  note?: (line: string) => void;
  vault?: string;
  /** The data folder Local File reads from. */
  data?: string;
  /** For a run the app makes: which folders the person has but hasn't allowed, whether the app reads the demo vault for
   *  want of one, and the cards that have their data on the person's screen. */
  app?: AppSide;
  tasknotes?: string;
  run?: string;
  /** Press Solve on every Composite whose run mode waits for it (Simulation, Monte Carlo, Data Table…). */
  solve?: boolean;
  /** Values typed into input cards before the run, by the card's name. */
  set?: Record<string, string>;
  /** Key the answers by the cards' names in the document, not their titles. */
  byName?: boolean;
  /** Run it as a document someone else wrote: its scripts and network wait. */
  untrusted?: boolean;
  /** Hold its scripts alone: Node has no worker to keep one in, so it would run with the person's own reach. */
  holdScripts?: boolean;
  /** Hears what the answers don't say of themselves (`runNotes`). */
  points?: (line: string) => void;
  /** The only cards to print, by name, or one output of a card as `Card.output`; every card when empty. */
  out?: string[];
}

const nameOf = (n: GraphNode, type: string) => ((n as unknown as { label?: string }).label ?? "").trim() || type;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Types `text` into the card as its editor would: a card with one typed `value` (Value Input, Slider, Dial) takes it
 *  there, a text one as text and a number one as a number. */
function setInput(node: GraphNode, name: string, text: string): void {
  const card = node as unknown as { value?: unknown };
  if (typeof card.value === "string") card.value = text;
  else if (typeof card.value === "number" && text.trim() !== "" && Number.isFinite(Number(text))) card.value = Number(text);
  else if (typeof card.value === "number") throw new Error(`--set ${name}: "${text}" isn't a number.`);
  else throw new Error(`--set ${name}: "${name}" isn't an input card with one value to set.`);
}

/** One formula as a graph of its own: an Expression card whose variables take what `set` gives them. A number sits
 *  on the card; a JSON list (`[1,2,3]`) or grid (`[[1,2],[3,4]]`) is a List Input or a Table Input cabled in. */
export function formulaGraph(expr: string, set: Record<string, string> = {}): SavedGraph {
  const literals: Record<string, number> = {};
  const nodes: Record<string, unknown>[] = [];
  const connections: Record<string, unknown>[] = [];
  const typeOf = (cells: unknown[]) => (cells.every((c) => typeof c === "number") ? "number" : "string");
  const cell = (c: unknown) => {
    if (typeof c !== "number" && typeof c !== "string") throw new Error("a list holds numbers or text");
    // Quoted as CSV, so text keeps its own commas, quotes and line breaks.
    return typeof c === "string" ? `"${c.replace(/"/g, '""')}"` : String(c);
  };
  for (const [name, text] of Object.entries(set)) {
    if (!new RegExp(`(^|[^\\w.])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w(])`).test(expr)) {
      throw new Error(`--set ${name}: the formula has no variable "${name}".`);
    }
    if (text.trim() !== "" && Number.isFinite(Number(text))) { literals[name] = Number(text); continue; }
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error(`--set ${name}: a formula's variable takes a number, a list like [1,2,3] or a grid like [[1,2],[3,4]], and "${text}" is none of them.`);
    }
    const id = `set-${name}`;
    try {
      if (parsed.every(Array.isArray)) {
        const rows = parsed as unknown[][];
        nodes.push({ id, type: "TableInputNode", init: { label: name, dataType: typeOf(rows.flat()), tableText: rows.map((r) => r.map(cell).join(",")).join("\n") } });
        connections.push({ source: id, sourceOutput: "table", target: "formula", targetInput: name });
      } else {
        nodes.push({ id, type: "ListInputNode", init: { label: name, dataType: typeOf(parsed), valueKeys: ["v0"] }, stringLiterals: { v0: parsed.map(cell).join(", ") } });
        connections.push({ source: id, sourceOutput: "list", target: "formula", targetInput: name });
      }
    } catch (e) {
      throw new Error(`--set ${name}: ${(e as Error).message}, and "${text}" holds something else.`);
    }
  }
  nodes.push({ id: "formula", type: "ExpressionNode", init: { label: "formula", expr, literals } });
  return { nodes, connections } as unknown as SavedGraph;
}

/** The cards that have no answer because they were held or their data didn't load, those inside a Composite included. */
function missingAnswers(cards: [GraphNode, string | undefined][], scriptsOnly = false, app?: AppSide): string[] {
  const held: string[] = [];
  const failed: string[] = [];
  const updating: string[] = [];
  const visit = (node: GraphNode, docName?: string) => {
    const name = docName ?? nameOf(node, node.constructor.name);
    const connection = connectionStore.getState(node.id);
    const unread = app && connection.status !== "ok" ? whyUnread(node, app) : null;
    const busy = connection.status === "gated" && docName ? app?.updating?.[docName] : undefined;
    if (busy !== undefined) updating.push(busy ? `${name} (${busy})` : name);
    else if (scriptGate.waiting(node.id)) held.push(`${name} (a script)`);
    else if (unread) held.push(`${name} (${unread})`);
    else if (connection.status === "gated") held.push(`${name} (the network)`);
    else if (connection.status === "error") failed.push(`${name} (${connection.message ?? "no reason given"})`);
    if (node instanceof CompositeNode) for (const inner of node.internalEditor.getNodes()) visit(inner);
  };
  for (const [node, docName] of cards) visit(node, docName);
  const shown = (app?.onScreen ?? []).filter((n) => [...held, ...failed].some((h) => h.startsWith(`${n} (`)));
  return [
    ...(held.length ? [`Not run: ${held.join(", ")}. What they feed has no real answer.${scriptsOnly ? " --scripts runs a script, with everything you can reach on this computer." : ""}`] : []),
    ...(updating.length ? [`Still updating on the person's screen: ${updating.join(", ")}. What ${updating.length === 1 ? "it feeds" : "they feed"} has no answer yet. It isn't broken: ask again shortly.`] : []),
    ...(failed.length ? [`Failed to load: ${failed.join(", ")}. What they feed has no real answer.`] : []),
    ...(shown.length ? [`On the person's own screen ${shown.join(", ")} ${shown.length === 1 ? "has its" : "have their"} data and ${shown.length === 1 ? "works" : "work"}: only this run was without it. Don't report ${shown.length === 1 ? "it" : "them"} as broken.`] : []),
  ];
}

/** Why a card that reads files has none in a run the app makes, though nothing is wrong with it. */
function whyUnread(node: GraphNode, { held }: AppSide): string | null {
  const allow = (folder: string) => `the person hasn't allowed Claude to read ${folder}; they can under Settings ▸ Claude`;
  if (node instanceof LocalFileNode || node instanceof HtmlPageNode) {
    if (!node.fileName.trim()) return null;
    if (isFullPath(node.fileName)) return "a file outside the data folder, which only the person's own screen reads";
    if (held.data) return allow("the data folder");
    return /\.parquet$/i.test(node.fileName) ? "a Parquet file, which only the person's own screen reads" : null;
  }
  return held.vault && node instanceof VaultFolderNode ? allow("the Obsidian vault") : null;
}

/** Gives each held card the answer it has on the person's screen, where it is set the same and fed the same here. One
 *  that feeds another goes first, so this goes round until none is left to take. */
async function takeLive(live: LiveCard[], g: SavedGraph, byId: Map<string, GraphNode>, engine: DataflowEngine<Schemes>): Promise<boolean> {
  const cards = new Map(g.nodes.map((sn) => [sn.id, sn]));
  const spelled = async (v: unknown) => stableText(plainValue(await resolveFrameRefs(v)));
  let left = live.filter((l) => { const sn = cards.get(l.card.id); return !!sn && sameCard(fullCard(sn as unknown as WholeNode), fullCard(l.card as unknown as WholeNode)); });
  const all = left.length;
  for (let before = -1; left.length && left.length !== before;) {
    before = left.length;
    const next: LiveCard[] = [];
    for (const l of left) {
      const node = byId.get(l.card.id)! as GraphNode & { data: () => unknown };
      if (await spelled(await engine.fetchInputs(node.id)) !== await spelled(l.inputs)) { next.push(l); continue; }
      node.data = () => l.outputs;
      connectionStore.setState(node.id, { status: "ok" });
      if (node instanceof ScriptNode) scriptGate.settled(node.id);
      engine.reset(node.id);
    }
    left = next;
  }
  return left.length < all;
}

export async function runGraph(g: SavedGraph, opts: RunOptions = {}): Promise<Record<string, unknown>> {
  forgetAllNodes();
  if (opts.untrusted) globalThis.fetch = () => Promise.reject(new Error("The network is off in this run."));
  docMetaStore.setDocMeta(opts.untrusted ? { ...g.meta, foreign: true, networkAllowed: false, scriptsAllowed: false } : g.meta ?? null);
  holdAllScripts(!!opts.holdScripts || !!opts.untrusted);
  if (opts.fs) setFsProvider(opts.fs);
  if (opts.vault) { settingsStore.set("obsidianVault", opts.vault); }
  if (opts.data) { settingsStore.set("csvFolder", opts.data); }
  if (opts.app) {
    if (!opts.vault) settingsStore.set("obsidianVault", opts.app.held.vault ? HELD_FOLDER : "");
    if (!opts.data) settingsStore.set("csvFolder", opts.app.held.data ? HELD_FOLDER : "");
    settingsStore.set("useDemoVault", opts.app.demo);
  }
  if (opts.tasknotes) settingsStore.set("taskNotesUrl", opts.tasknotes);
  // A hand-written graph names its rows without `valueKeys`, in JSON as in the text form.
  g = withImpliedRows(g as unknown as Parameters<typeof withImpliedRows>[0]) as unknown as SavedGraph;
  const editor = new GraphEditor<Schemes>();
  const engine = new DataflowEngine<Schemes>();
  editor.use(engine);

  const reg = ctorRegistry();
  const byId = new Map<string, GraphNode>();
  const idMap = new Map<string, string>();
  const created: GraphNode[] = [];
  for (const sn of g.nodes) {
    const Ctor = (Nodes as unknown as Record<string, NodeCtor>)[sn.type];
    if (typeof Ctor !== "function") {
      throw new Error(`Unknown node type "${sn.type}" (id ${sn.id}): this build has no matching class.`);
    }
    const node = new Ctor({ ...sn.init });
    restoreLiterals(node, sn);
    byId.set(sn.id, node);
    idMap.set(sn.id, node.id);
    nodeNameStore.claim(node.id, sn.name, sn.type);
    created.push(node);
    await editor.addNode(node as unknown as Schemes["Node"]);
  }
  const isLive = (id: string) => !!editor.getNode(id);
  for (const node of created) {
    remapNodeRefs(node as unknown as NodeRefs, idMap, isLive);
  }
  for (const c of g.connections) {
    const source = byId.get(c.source);
    const target = byId.get(c.target);
    if (!source || !target) {
      throw new Error(`Connection references an unknown node (${c.source} → ${c.target}).`);
    }
    await editor.addConnection(
      new GraphConnection(source, c.sourceOutput, target, c.targetInput) as Schemes["Connection"],
    );
  }
  if (g.frameFormats?.length) {
    frameFormatStore.merge(
      g.frameFormats.flatMap((f) => {
        const live = idMap.get(f.nodeId);
        return live && isLive(live) ? [{ ...f, nodeId: live }] : [];
      }),
    );
  }
  for (const node of created) {
    if (node instanceof CompositeNode) await node.hydrate(reg);
  }
  for (const node of created) {
    if (node instanceof FormatControllerNode) node.dockSelf(editor);
  }
  reconcileFcTypes(editor, null);

  // A card by its document name or id, else by its label, which several cards may share.
  const named = (flag: string, want: string): SavedNode[] => {
    const own = g.nodes.filter((sn) => sameName(sn.name ?? "", want) || sameName(sn.id, want));
    const hits = own.length ? own : g.nodes.filter((sn) => sameName(nameOf(byId.get(sn.id)!, sn.type), want));
    if (hits.length === 0) throw new Error(`${flag} ${want}: no card has that name.`);
    return hits;
  };
  for (const [name, text] of Object.entries(opts.set ?? {})) {
    const hits = named("--set", name);
    if (hits.length !== 1) throw new Error(`--set ${name}: ${hits.length} cards share that name.`);
    setInput(byId.get(hits[0].id)!, name, text);
  }
  // A card's outputs to print, all of them where null.
  const printed = opts.out?.length ? new Map<string, Set<string> | null>() : null;
  for (const want of opts.out ?? []) {
    const dot = want.lastIndexOf(".");
    const whole = dot < 1 || g.nodes.some((sn) => sameName(sn.name ?? "", want) || sameName(nameOf(byId.get(sn.id)!, sn.type), want));
    for (const sn of named("--out", whole ? want : want.slice(0, dot))) {
      if (whole) { printed!.set(sn.id, null); continue; }
      const outs = Object.keys(byId.get(sn.id)!.outputs), key = outs.find((k) => sameName(k, want.slice(dot + 1)));
      if (!key) throw new Error(`--out ${want}: ${sn.name ?? sn.id} has no output "${want.slice(dot + 1)}". Its outputs: ${outs.join(", ")}.`);
      const had = printed!.get(sn.id);
      if (had !== null) printed!.set(sn.id, new Set([...(had ?? []), key]));
    }
  }

  let values = await computeAll(editor, engine);
  if (opts.vault || opts.data || opts.tasknotes || opts.app) {
    await whenConnectionsSettled();
    values = await computeAll(editor, engine);
  }
  if (opts.app?.live?.length && await takeLive(opts.app.live, g, byId, engine)) values = await computeAll(editor, engine);
  if (opts.solve) {
    for (const node of byId.values()) if (node instanceof CompositeNode && node.isHeavyMode()) node.solveRequested = true;
    values = await computeAll(editor, engine);
  }
  if (opts.run) {
    const want = opts.run.trim().toLowerCase();
    const sink = [...byId.values()].find((n) => ((n as unknown as { label?: string }).label ?? "").trim().toLowerCase() === want) as
      (GraphNode & { enabled?: boolean; run?: () => Promise<void>; status?: string; statusMessage?: string }) | undefined;
    if (!sink || typeof sink.run !== "function") throw new Error(`--run: no sink named "${opts.run}" in the graph.`);
    sink.enabled = true; // [[B18]] safeToShare: this explicit flag is the Run button
    await sink.run();
    if (sink.status === "error") throw new Error(`--run ${opts.run}: ${sink.statusMessage ?? "failed"}`);
    (opts.note ?? console.error)(`${opts.run}: ${sink.statusMessage ?? sink.status ?? "ran"}`);
  }
  for (const note of missingAnswers(g.nodes.map((sn) => [byId.get(sn.id)!, sn.name]), opts.holdScripts && !opts.untrusted, opts.app)) (opts.note ?? console.error)(note);
  if (opts.points) {
    // Only what the printed answers come from.
    const from = new Set(printed ? printed.keys() : g.nodes.map((sn) => sn.id));
    for (const id of from) for (const c of g.connections) if (c.target === id) from.add(c.source);
    const cards = g.nodes.filter((sn) => from.has(sn.id)).map((sn) => [sn.name ?? sn.id, sn] as const);
    const read = await Promise.all(cards.map(async ([name, sn]): Promise<[string, GraphNode, Record<string, unknown>]> => {
      const node = byId.get(sn.id)!;
      return [name, node, (node instanceof Nodes.FilterFrameNode ? await resolveFrameRefs(values.get(node.id)) : values.get(node.id)) as Record<string, unknown>];
    }));
    for (const line of runNotes(read)) opts.points(line);
  }
  const seen = new Map<string, number>();
  const out: Record<string, unknown> = {};
  for (const sn of g.nodes) {
    const node = byId.get(sn.id);
    if (!node) continue;
    const label = (opts.byName && (sn.name ?? sn.id)) || ((node as unknown as { label?: string }).label ?? "").trim() || sn.name || sn.type;
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    const key = n === 1 ? label : `${label} #${n}`;
    if (printed && !printed.has(sn.id)) continue;
    const own = printed?.get(sn.id), all = (values.get(node.id) ?? {}) as Record<string, unknown>;
    out[key] = await resolveFrameRefs(own ? Object.fromEntries(Object.entries(all).filter(([k]) => own.has(k))) : all);
  }
  return out;
}
