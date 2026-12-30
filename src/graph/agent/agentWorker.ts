// [[B13]] aiInScope, [[B18]] safeToShare, [[mcp-server#What a run can reach]]
// An AI app's questions and edits, worked out off the canvas on an engine of its own. The worker drops its way out to the
// network before the first call and reads files only through the app, which holds them to the folders the person allowed.
import type { FsProvider } from "../fileBridge";
import type { EditRequest } from "./editGraph";
import type { AppSide, RunOptions } from "./runGraph";

/** What the document open has worked out on screen. */
export type Seen = Pick<AppSide, "onScreen" | "live">;

export type AgentJob =
  | { do: "guide" }
  | { do: "find"; words: string }
  | { do: "cards"; names: string[] }
  | { do: "check"; graph: string }
  | { do: "read"; graph: string; only?: string[] }
  | { do: "run"; onScreen?: Seen; graph: string; out?: string[]; set?: Record<string, string> }
  | { do: "formula"; formula: string; set?: Record<string, string> }
  | { do: "edit"; onScreen?: Seen; request: EditRequest };
export interface AgentReply { ok: boolean; text: string; graph?: string; notes: string[] }

type FsCall = { fs: keyof FsProvider; args: unknown[]; call: number };
export type ToWorker = { id: number; job: AgentJob; vault?: string; data?: string; app: AppSide } | { call: number; value?: unknown; error?: string };
export type FromWorker = { id: number; reply: AgentReply } | FsCall | { ready: true };

const scope = self as unknown as { postMessage: (m: FromWorker) => void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };
const asked = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
let calls = 0;

const READS: readonly (keyof FsProvider)[] = ["readTextFile", "readDir", "exists", "stat", "join", "dirname", "readBinary"];
const files = Object.fromEntries(READS.map((name) => [name, (...args: unknown[]) => new Promise((resolve, reject) => {
  asked.set(++calls, { resolve, reject });
  scope.postMessage({ fs: name, args, call: calls });
})])) as unknown as FsProvider;

async function start() {
  const { loadWasmEngine } = await import("../engineWasm");
  await loadWasmEngine();
  const parts = await Promise.all([import("./cards"), import("./editGraph"), import("./formulaTips"), import("./readGraph"), import("./runGraph"), import("../graphValidate")]);
  for (const door of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "Worker", "SharedWorker", "importScripts", "indexedDB", "caches", "BroadcastChannel"]) {
    for (let o: object | null = self; o; o = Object.getPrototypeOf(o) as object | null) {
      try { delete (o as Record<string, unknown>)[door]; } catch { /* fixed in place: the content policy still holds */ }
    }
  }
  const [cards] = parts;
  cards.cardSpec();
  return parts;
}
const loaded = start();
void loaded.then(() => scope.postMessage({ ready: true }));

async function work(job: AgentJob, folders: { vault?: string; data?: string; app: AppSide }): Promise<AgentReply> {
  const [cards, edits, tips, reads, runs, checks] = await loaded;
  const notes: string[] = [];
  const opts: RunOptions = { ...folders, app: { ...folders.app, ...("onScreen" in job ? job.onScreen : {}) }, untrusted: true, note: (l) => { notes.push(l); }, fs: files };
  const say = (text: string, ok = true): AgentReply => ({ ok, text, notes });
  if (job.do === "guide") return say(cards.cardGuide());
  if (job.do === "find") return say(job.words.trim() ? cards.findCards(job.words) : cards.cardList());
  if (job.do === "cards") { const r = cards.readCards(job.names); return say(r.text, r.found); }
  if (job.do === "edit") {
    const r = await edits.editGraph(job.request, opts);
    return { ...say([r.refused, r.told].filter(Boolean).join("\n"), r.refused === undefined), ...(r.graph ? { graph: JSON.stringify(r.graph) } : {}) };
  }
  if (job.do === "formula") {
    const asked = runs.formulaGraph(job.formula, job.set), advice = tips.formulaTips(asked as unknown as Parameters<typeof tips.formulaTips>[0]);
    if (advice) notes.push(advice);
    const out = await runs.runGraph(asked, opts);
    return say(JSON.stringify(runs.plainValue((out.formula as { result?: unknown }).result ?? null)));
  }
  const { graph, issues } = reads.readGraph(job.graph);
  const hard = checks.hardIssues(issues);
  if (hard.length || !graph) return say(checks.formatIssues(hard), false);
  const advice = tips.formulaTips(graph);
  if (job.do === "check") return { ...say([issues.length ? checks.formatIssues(issues) : "OK", advice].filter(Boolean).join("\n\n")), graph: JSON.stringify(graph) };
  if (job.do === "read") return say(edits.readableText(graph, job.only));
  const answers = runs.plainValue(await runs.runGraph(graph as unknown as Parameters<typeof runs.runGraph>[0], { ...opts, set: job.set, out: job.out })) as Record<string, unknown>;
  if (advice) notes.push(advice);
  return say(edits.answersText(answers));
}

scope.onmessage = async ({ data }) => {
  if ("call" in data) {
    const wait = asked.get(data.call);
    asked.delete(data.call);
    if (data.error !== undefined) wait?.reject(new Error(data.error)); else wait?.resolve(data.value as never);
    return;
  }
  const { id, job, vault, data: folder, app } = data;
  const reply = await work(job, { vault, data: folder, app }).catch((e: unknown): AgentReply => ({ ok: false, text: e instanceof Error ? e.message : String(e), notes: [] }));
  scope.postMessage({ id, reply });
};
