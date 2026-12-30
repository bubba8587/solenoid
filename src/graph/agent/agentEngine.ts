// [[B13]] aiInScope, [[B18]] safeToShare, [[mcp-server#What a run can reach]]
// The window's side of the AI app's worker: one job in it at a time, the rest queued, and an end to one that doesn't
// finish. Reads are done here, held to the folders the person allows at that moment.
import { pathUnder } from "../documentStoreCore";
import { dirOfPath, joinPath, pathExists, readDirPath, readBinaryFilePath, readTextFilePath, statPath } from "../fileBridge";
import { settingsStore } from "../settingsStore";
import type { AgentJob, AgentReply, FromWorker, ToWorker } from "./agentWorker";
import type { AppSide } from "./runGraph";

const TIMEOUT_MS = 60_000;
/** Loading the engine is no part of a job's time. */
const START_MS = 60_000;
const IDLE_MS = 5 * 60_000;

/** The folders the person lets the AI app's graphs read, in Settings. */
export function readableFolders(): { vault?: string; data?: string } {
  const vault = settingsStore.get("claudeReadsVault") && settingsStore.get("obsidianVault");
  const data = settingsStore.get("claudeReadsData") && settingsStore.get("csvFolder");
  return { ...(vault ? { vault } : {}), ...(data ? { data } : {}) };
}

/** What a run is told of the rest: a folder that is set and not allowed is never taken for the demo vault. */
function appSide(): AppSide {
  const { vault, data } = readableFolders();
  return {
    held: { vault: !vault && !!settingsStore.get("obsidianVault"), data: !data && !!settingsStore.get("csvFolder") },
    demo: settingsStore.get("useDemoVault"),
  };
}

const realPath = async (path: string): Promise<string> => (await import("@tauri-apps/api/core")).invoke<string>("agent_real_path", { path });

/** The path, once it is known to be in an allowed folder, by its name and by where its links lead. */
async function held(path: unknown): Promise<string> {
  const p = String(path), { vault, data } = readableFolders();
  const roots = [vault, data].filter((f) => f !== undefined);
  const within = (all: string[], at: string) => all.some((r) => at === r || pathUnder(r, at) !== null);
  if (p.split(/[\\/]/).includes("..") || !within(roots, p)) throw new Error("the person hasn't allowed that folder");
  // One folder that is gone, such as an unplugged drive, is no reason to refuse the other.
  const [at, real] = await Promise.all([realPath(p), Promise.all(roots.map((r) => realPath(r).catch(() => null))).then((all) => all.filter((r) => r !== null))]);
  if (!within(real, at)) throw new Error("it is a link to a file outside the folder");
  return p;
}

const FILES: Readonly<Record<string, (...args: unknown[]) => Promise<unknown>>> = {
  readTextFile: async (p) => readTextFilePath(await held(p)),
  readBinary: async (p) => readBinaryFilePath(await held(p)),
  readDir: async (p) => readDirPath(await held(p)),
  stat: async (p) => statPath(await held(p)),
  exists: async (p) => { try { return await pathExists(await held(p)); } catch { return false; } },
  join: async (...parts) => joinPath(...parts.map(String)),
  dirname: async (p) => dirOfPath(String(p)),
};

interface Job { job: AgentJob; resolve: (r: AgentReply) => void; signal?: AbortSignal }
let worker: Worker | null = null;
let ready: Promise<void> = Promise.resolve();
let folders = "";
let current: { id: number; end: (r: AgentReply) => void } | null = null;
let seq = 0;
let idle: ReturnType<typeof setTimeout> | undefined;
const queue: Job[] = [];
const failed = (text: string): AgentReply => ({ ok: false, text, notes: [] });

function retire(): void {
  worker?.terminate();
  worker = null;
}

function spawn(): Worker {
  const w = new Worker(new URL("./agentWorker.ts", import.meta.url), { type: "module" });
  ready = new Promise((up) => {
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if ("ready" in m) up();
      else if ("fs" in m) {
        const read = FILES[m.fs];
        const answer = (value?: unknown, error?: string) => { w.postMessage({ call: m.call, ...(error === undefined ? { value } : { error }) } satisfies ToWorker); };
        (read ? read(...m.args) : Promise.reject(new Error("a run only reads files"))).then((v) => { answer(v); }, (err: unknown) => { answer(undefined, err instanceof Error ? err.message : String(err)); });
      } else if (current?.id === m.id) current.end(m.reply);
    };
  });
  w.onerror = (e) => { if (worker !== w) return; retire(); current?.end(failed(`Solenoid's engine stopped: ${e.message || "no reason given"}.`)); };
  return w;
}

/** Loads the worker ahead of the first job. */
export function warmAgentEngine(): void {
  const now = JSON.stringify([readableFolders(), appSide()]);
  // What one set of folders let a run read is no part of the next one's.
  if (worker && !current && folders !== now) retire();
  if (!worker) { worker = spawn(); folders = now; }
  if (!current) rest();
}

function rest(): void {
  clearTimeout(idle);
  idle = setTimeout(() => { if (!current) retire(); }, IDLE_MS);
}

async function next(): Promise<void> {
  if (current) return;
  const j = queue.shift();
  if (!j) return;
  if (j.signal?.aborted) { j.resolve(failed("Cancelled.")); void next(); return; }
  try { warmAgentEngine(); } catch (e) { j.resolve(failed(`Solenoid's engine didn't start: ${e instanceof Error ? e.message : String(e)}`)); void next(); return; }
  clearTimeout(idle);
  const w = worker!, id = ++seq;
  let timer = setTimeout(() => { stop("Solenoid's engine didn't start."); }, START_MS);
  const stop = (why: string) => { if (worker === w) retire(); current?.end(failed(why)); };
  const abort = () => { stop("Cancelled."); };
  current = { id, end: (r) => {
    clearTimeout(timer);
    j.signal?.removeEventListener("abort", abort);
    current = null;
    j.resolve(r);
    rest();
    void next();
  } };
  j.signal?.addEventListener("abort", abort, { once: true });
  await ready;
  if (current?.id !== id) return;
  clearTimeout(timer);
  timer = setTimeout(() => { stop(`Stopped after ${TIMEOUT_MS / 1000} seconds without an answer.`); }, TIMEOUT_MS);
  w.postMessage({ id, job: j.job, ...readableFolders(), app: appSide() } satisfies ToWorker);
}

export function runAgentJob(job: AgentJob, signal?: AbortSignal): Promise<AgentReply> {
  return new Promise((resolve) => { queue.push({ job, resolve, signal }); void next(); });
}
