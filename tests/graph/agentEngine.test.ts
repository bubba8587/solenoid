// [[B13]] aiInScope, [[mcp-server#What a run can reach]]
// The window's side of the AI app's worker, over a worker the test answers for: one job at a time, an end to one that
// doesn't finish, and reads held to the folders the person allows at that moment.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { FromWorker, ToWorker } from "../../src/graph/agent/agentWorker";

const set: Record<string, unknown> = {};
vi.mock("../../src/graph/settingsStore", () => ({ settingsStore: { get: (k: string) => set[k] } }));
/** Where each path leads once its links are followed; one that isn't here is gone. */
const real = new Map<string, string>();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_cmd: string, { path }: { path: string }) => { const at = real.get(path); if (at === undefined) throw new Error("No such file"); return at; },
}));
const read: string[] = [];
vi.mock("../../src/graph/fileBridge", () => {
  const reads = (what: unknown) => async (p: string) => { read.push(p); return what; };
  return {
    readTextFilePath: reads("text"), readBinaryFilePath: reads("bytes"), readDirPath: reads([]), statPath: reads({}), pathExists: reads(true),
    joinPath: async (...p: string[]) => p.join("/"), dirOfPath: async (p: string) => p.slice(0, p.lastIndexOf("/")),
  };
});

type Sent = { id: number; job: { formula: string }; vault?: string; data?: string };
class FakeWorker {
  static all: FakeWorker[] = [];
  /** Why the next one can't be built. */
  static refuse: string | null = null;
  onmessage: ((e: { data: FromWorker }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  sent: ToWorker[] = [];
  ended = false;
  constructor() {
    const why = FakeWorker.refuse;
    FakeWorker.refuse = null;
    if (why) throw new Error(why);
    FakeWorker.all.push(this);
  }
  postMessage(m: ToWorker) { this.sent.push(m); }
  terminate() { this.ended = true; }
  say(data: FromWorker) { if (!this.ended) this.onmessage?.({ data }); }
  get jobs(): Sent[] { return this.sent.filter((m) => "job" in m) as unknown as Sent[]; }
  /** Answers the job it was last given. */
  answer(text = "done") { this.say({ id: this.jobs[this.jobs.length - 1].id, reply: { ok: true, text, notes: [] } }); }
}
(globalThis as Record<string, unknown>).Worker = FakeWorker;

type Engine = typeof import("../../src/graph/agent/agentEngine");
let engine: Engine;
const last = () => FakeWorker.all[FakeWorker.all.length - 1];
const settle = () => vi.advanceTimersByTimeAsync(0);
const ask = (formula: string, signal?: AbortSignal) => {
  const out: { text?: string; ok?: boolean } = {};
  void engine.runAgentJob({ do: "formula", formula }, signal).then((r) => { Object.assign(out, r); });
  return out;
};
/** A worker that is up. */
const up = async () => { await settle(); last().say({ ready: true }); await settle(); };
const given = () => FakeWorker.all.map((w) => w.jobs.map((j) => j.job.formula));

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FakeWorker.all = []; read.length = 0; real.clear();
  for (const k of Object.keys(set)) delete set[k];
  engine = await import("../../src/graph/agent/agentEngine");
});
afterEach(() => { vi.useRealTimers(); });

describe("one job at a time, whatever becomes of the one before", () => {
  it("jobs run in the order they came, each after the last is answered, in one worker", async () => {
    const [a, b] = [ask("a"), ask("b")];
    await up();
    expect(given()).toEqual([["a"]]);
    last().answer("A");
    await settle();
    expect([a.text, b.text, given()]).toEqual(["A", undefined, [["a", "b"]]]);
    last().answer("B");
    await settle();
    expect(b.text).toBe("B");
  });

  it("a job past 60 seconds ends its worker, and the next answers in a new one", async () => {
    const [a, b] = [ask("a"), ask("b")];
    await up();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(a.text).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_500);
    expect([a.ok, a.text]).toEqual([false, "Stopped after 60 seconds without an answer."]);
    expect(FakeWorker.all.map((w) => w.ended)).toEqual([true, false]);
    await up();
    last().answer("B");
    await settle();
    expect([b.text, given()]).toEqual(["B", [["a"], ["b"]]]);
  });

  it("the time a worker takes to load is no part of the job's", async () => {
    const a = ask("a");
    await vi.advanceTimersByTimeAsync(50_000);
    await up();
    await vi.advanceTimersByTimeAsync(50_000);
    last().answer("A");
    await settle();
    expect(a.text).toBe("A");
  });

  it("cancelled while it runs or while it waits, a job answers and the one after it runs", async () => {
    const [run, wait] = [new AbortController(), new AbortController()];
    const [a, b, c] = [ask("a", run.signal), ask("b", wait.signal), ask("c")];
    await up();
    wait.abort();
    run.abort();
    await settle();
    expect([a.text, b.text]).toEqual(["Cancelled.", "Cancelled."]);
    await up();
    expect(given()).toEqual([["a"], ["c"]]);
    last().answer("C");
    await settle();
    expect(c.text).toBe("C");
  });

  it("cancelled before its worker is up, or before it was asked, a job answers at once and is never run", async () => {
    const early = new AbortController(), d = ask("d", early.signal), e = ask("e");
    await settle();
    early.abort();
    await settle();
    expect(d.text).toBe("Cancelled.");
    await up();
    last().answer("E");
    await settle();
    const never = ask("f", AbortSignal.abort());
    await settle();
    expect([e.text, never.text, given()]).toEqual(["E", "Cancelled.", [[], ["e"]]]);
  });

  it("a late answer from a job given up on isn't taken for the next one's", async () => {
    const stop = new AbortController(), a = ask("a", stop.signal), b = ask("b");
    await up();
    const first = last(), id = first.jobs[0].id;
    stop.abort();
    await up();
    first.onmessage!({ data: { id, reply: { ok: true, text: "late", notes: [] } } });
    await settle();
    expect([a.text, b.text]).toEqual(["Cancelled.", undefined]);
  });

  it("a worker that breaks, while loading or at work, says why, and the next job gets a new one", async () => {
    const [a, b, c] = [ask("a"), ask("b"), ask("c")];
    await settle();
    last().onerror!({ message: "no such chunk" });
    await settle();
    expect(a.text).toBe("Solenoid's engine stopped: no such chunk.");
    await up();
    last().onerror!({ message: "" });
    await settle();
    expect(b.text).toBe("Solenoid's engine stopped: no reason given.");
    await up();
    last().answer("C");
    await settle();
    expect([c.text, FakeWorker.all.length]).toEqual(["C", 3]);
  });

  it("a worker that never comes up is given a minute, and the next job a new one", async () => {
    const [a, b] = [ask("a"), ask("b")];
    await vi.advanceTimersByTimeAsync(60_500);
    expect([a.text, FakeWorker.all[0].ended]).toEqual(["Solenoid's engine didn't start.", true]);
    await up();
    last().answer("B");
    await settle();
    expect(b.text).toBe("B");
  });
});

describe("a worker that can't be built", () => {
  it("answers its job with why, and the next job gets one", async () => {
    FakeWorker.refuse = "blocked by policy";
    const [a, b] = [ask("a"), ask("b")];
    await settle();
    expect([a.ok, a.text]).toEqual([false, "Solenoid's engine didn't start: blocked by policy"]);
    await up();
    last().answer("B");
    await settle();
    expect(b.text).toBe("B");
  });
});

describe("how long a worker lives", () => {
  it("five idle minutes after its last job, counted from the last", async () => {
    ask("a");
    await up();
    last().answer();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    ask("b");
    await settle();
    last().answer();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(last().ended).toBe(false);
    await vi.advanceTimersByTimeAsync(61_000);
    expect([last().ended, FakeWorker.all.length]).toEqual([true, 1]);
  });

  it("as long, when a call warmed it and no job came", async () => {
    engine.warmAgentEngine();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(last().ended).toBe(false);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(last().ended).toBe(true);
  });

  it("not into the next job, when the folders change while one runs and another call comes in", async () => {
    Object.assign(set, { claudeReadsVault: true, obsidianVault: "/vault" });
    ask("a");
    await up();
    set.claudeReadsVault = false;
    engine.warmAgentEngine();
    const b = ask("b");
    last().answer();
    await settle();
    expect(FakeWorker.all.map((w) => w.ended)).toEqual([true, false]);
    await up();
    last().answer("B");
    await settle();
    expect(b.text).toBe("B");
  });

  it("no longer than the folders it was given stay the ones allowed", async () => {
    Object.assign(set, { claudeReadsVault: true, obsidianVault: "/vault" });
    ask("a");
    await up();
    expect(last().jobs[0].vault).toBe("/vault");
    last().answer();
    await settle();
    set.claudeReadsVault = false;
    ask("b");
    await up();
    expect(FakeWorker.all.map((w) => w.ended)).toEqual([true, false]);
    expect(last().jobs[0]).not.toHaveProperty("vault");
  });
});

describe("what a run can read", () => {
  /** What a read of `path` answers the worker: its value, or why not. */
  const reads = async (path: string, fs = "readTextFile") => {
    const n = last().sent.length;
    last().say({ fs, args: [path], call: 1 } as FromWorker);
    await settle(); await settle();
    const r = last().sent[n] as { value?: unknown; error?: string };
    return r.error ?? r.value;
  };
  const NO = "the person hasn't allowed that folder", LINK = "it is a link to a file outside the folder";
  beforeEach(async () => {
    Object.assign(set, { claudeReadsVault: true, obsidianVault: "/vault", claudeReadsData: true, csvFolder: "/data" });
    for (const p of ["/vault", "/data", "/data/a.csv", "/data/sub/b.csv", "/vault/n.md", "/data2/c.csv", "/etc/passwd"]) real.set(p, p);
    real.set("/data/out.csv", "/etc/passwd");
    real.set("/data/near.csv", "/data2/c.csv");
    real.set("/data/across.md", "/vault/n.md");
    ask("a");
    await up();
  });

  it("what is in an allowed folder, and nothing beside it", async () => {
    expect([await reads("/data/a.csv"), await reads("/data/sub/b.csv"), await reads("/vault/n.md")]).toEqual(["text", "text", "text"]);
    read.length = 0;
    for (const p of ["/data2/c.csv", "/etc/passwd", "/data/../etc/passwd", "/data/sub/../../etc/passwd", "/data\\..\\etc\\passwd", "data/a.csv", ""]) expect(await reads(p), p).toBe(NO);
    expect(read).toEqual([]);
  });

  it("no link out of it, by any kind of read; one to the other allowed folder reads", async () => {
    for (const fs of ["readTextFile", "readBinary", "readDir", "stat"]) for (const p of ["/data/out.csv", "/data/near.csv"]) expect(await reads(p, fs), `${fs} ${p}`).toBe(LINK);
    expect(await reads("/data/out.csv", "exists")).toBe(false);
    expect(read).toEqual([]);
    expect(await reads("/data/across.md")).toBe("text");
  });

  it("neither folder once it is turned off, a run still going included", async () => {
    set.claudeReadsData = false;
    expect([await reads("/data/a.csv"), await reads("/data/across.md"), await reads("/vault/n.md")]).toEqual([NO, NO, "text"]);
    set.claudeReadsVault = false;
    expect(await reads("/vault/n.md")).toBe(NO);
  });

  it("one allowed folder, though the other is gone", async () => {
    real.delete("/data");
    expect([await reads("/vault/n.md"), await reads("/vault")]).toEqual(["text", "text"]);
    expect(await reads("/data/a.csv")).toBe(LINK);
  });

  it("nothing but reads", async () => {
    for (const fs of ["writeTextFile", "rename", "mkdir", "writeBinary"]) expect(await reads("/data/a.csv", fs), fs).toBe("a run only reads files");
  });
});
