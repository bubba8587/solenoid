// [[B13]] aiInScope, [[mcp-server]]
// An AI app's calls answered in the app: what they can reach, whose changes stand, and what is asked. The real library
// over a canvas that is one variable, the worker stood in for by the functions it runs.
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AgentJob, AgentReply } from "../../src/graph/agent/agentWorker";
import type { DiskFile } from "../../src/graph/diskFiles";
import type { SavedGraph } from "../../src/graph/persistence";
import type { SeedId } from "../../src/graph/seeds";

const _mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => _mem.get(k) ?? null,
  setItem: (k: string, v: string) => { _mem.set(k, v); },
  removeItem: (k: string) => { _mem.delete(k); },
  clear: () => { _mem.clear(); },
  key: (i: number) => [..._mem.keys()][i] ?? null,
  get length() { return _mem.size; },
};

const live: { g: SavedGraph | null } = { g: { v: 2, nodes: [], connections: [] } };
const disk = new Map<string, string>();
const unheld: { files: DiskFile[] } = { files: [] };
vi.mock("../../src/graph/fileBridge", async (orig) => ({
  ...(await orig<typeof import("../../src/graph/fileBridge")>()),
  isDesktop: () => true,
  isAndroidApp: () => false,
  fileTime: async () => 1,
  readTextFilePath: async (p: string) => { const t = disk.get(p); if (t === undefined) throw new Error(`read ${p}`); return t; },
}));
vi.mock("../../src/graph/persistence", async (orig) => ({
  ...(await orig<typeof import("../../src/graph/persistence")>()),
  serializeGraph: () => live.g,
  loadGraph: async (g: SavedGraph) => { live.g = g; return true; },
}));
vi.mock("../../src/graph/diskFiles", async () => {
  const { documentStore } = await import("../../src/graph/documentStore");
  return { diskFiles: { list: () => unheld.files.filter((f) => !documentStore.documentAt(f.path)) } };
});
const lit = vi.fn();
vi.mock("../../src/graph/outsideChange", () => ({ showOutsideChange: (...a: unknown[]) => { lit(...a); } }));

/** Runs before a job's answer goes back: what a person does, or the AI app cancelling, while the worker works. */
const during: { do: null | ((job: AgentJob, nth: number) => void | Promise<void>); /** Once the answer is on its way. */ after: null | (() => void) } = { do: null, after: null };
let jobs = 0;
vi.mock("../../src/graph/agent/agentEngine", async () => {
  const { editGraph, readableText, answersText } = await import("../../src/graph/agent/editGraph");
  const { readGraph } = await import("../../src/graph/agent/readGraph");
  const { runGraph, plainValue } = await import("../../src/graph/agent/runGraph");
  const work = async (job: AgentJob): Promise<AgentReply> => {
    if (job.do === "edit") {
      const r = await editGraph(job.request, {});
      return { ok: r.refused === undefined, text: [r.refused, r.told].filter(Boolean).join("\n"), notes: [], ...(r.graph ? { graph: JSON.stringify(r.graph) } : {}) };
    }
    if (job.do !== "read" && job.do !== "check" && job.do !== "run") return { ok: true, text: job.do, notes: [] };
    const { graph } = readGraph(job.graph);
    if (!graph) return { ok: false, text: "not a graph", notes: [] };
    if (job.do === "read") return { ok: true, text: readableText(graph, job.only), notes: [] };
    if (job.do === "check") return { ok: true, text: "OK", notes: [], graph: JSON.stringify(graph) };
    return { ok: true, text: answersText(plainValue(await runGraph(graph as never, { set: job.set, out: job.out })) as Record<string, unknown>), notes: [] };
  };
  return {
    readableFolders: () => ({}), warmAgentEngine: () => undefined,
    runAgentJob: async (job: AgentJob, signal?: AbortSignal): Promise<AgentReply> => {
      const nth = ++jobs;
      const reply = await work(job).catch((e: Error): AgentReply => ({ ok: false, text: e.message, notes: [] }));
      await during.do?.(job, nth);
      if (signal?.aborted) return { ok: false, text: "Cancelled.", notes: [] };
      during.after?.();
      return reply;
    },
  };
});

const { documentStore } = await import("../../src/graph/documentStore");
const { settingsStore } = await import("../../src/graph/settingsStore");
const { confirmStore, answerConfirm } = await import("../../src/graph/confirmStore");
const { noticeStore, dismissNotice } = await import("../../src/graph/noticeStore");
const { readTextForm } = await import("../../src/graph/textForm");
const { fullCard } = await import("../../src/graph/graphDefaults");
const { TOOLS } = await import("../../src/graph/agent/tools");
// The history puts an edit on the canvas, then its pass may wait on a file (`flowHistory.take`): what is done meanwhile.
const midStep: { do: null | (() => void) } = { do: null };
(await import("../../src/graph/canvasCommands")).setTakeAsStep(async (g) => { live.g = g; midStep.do?.(); return true; });
const { answerAgent } = await import("../../src/graph/agent/agentTools");

const graph = (cards: string): SavedGraph => { const g = readTextForm(`${cards}\n---\n{"v":2}\n`); return { ...g, nodes: g.nodes.map(fullCard) }; };
const bill = (price = "25") => graph(`Price: ValueInputNode value="${price}"\nQty: ValueInputNode value="4"\nTotal: ArithmeticNode op="mul" a<-Price.value b<-Qty.value`);
const secret = () => graph('Salary: ValueInputNode value="91234"');
const call = (tool: string, input: object = {}, signal = new AbortController().signal) => answerAgent({ tool, input }, signal, async () => undefined);
const value = (g: SavedGraph | null | undefined, name: string) => g?.nodes.find((n) => n.id === name)?.init.value;
/** The person types a value on the canvas; the library learns of it at the next capture. */
const types = (name: string, v: string) => { live.g = { ...live.g!, nodes: live.g!.nodes.map((n) => (n.id === name ? { ...n, init: { ...n.init, value: v } } : n)) }; };
const names = (g: SavedGraph | null | undefined) => g?.nodes.map((n) => n.id).join();
const MADE = 'A: ValueInputNode value="7"\n---\n{"v":2,"positions":{"A":{"x":0,"y":0}}}\n';
const flush = () => new Promise((r) => setTimeout(r, 5));
/** A document on screen, kept outside the AI app's folder unless one is given. */
async function open(g: SavedGraph, name: string, folder = ""): Promise<string> {
  await documentStore.newFromGraph(g, name);
  const id = documentStore.currentId()!;
  if (folder) documentStore.moveToFolder(id, folder);
  return id;
}

beforeEach(async () => {
  during.do = null; during.after = null; midStep.do = null; jobs = 0; unheld.files = []; disk.clear(); lit.mockClear();
  answerConfirm("cancel");
  for (const n of [...noticeStore.get()]) dismissNotice(n.id);
  settingsStore.set("claudeConnects", "on");
  documentStore.keepCurrent();
  for (const d of documentStore.list()) await documentStore.remove(d.id);
});

describe("what a tool can reach", () => {
  it("a document neither open nor in the Claude folder is never named, read or changed, by any tool", async () => {
    await open(bill(), "Shop");
    const [root, near, deep] = [["Payroll", ""], ["Payslips", "Claudette"], ["Payouts", "Home/Claude"]].map(([name, folder]) => documentStore.addGraph(secret(), name, folder).id);
    const was = [root, near, deep].map((id) => documentStore.graphOf(id));
    unheld.files = [{ path: "/d/Claudette/Paylist.json", name: "Paylist", folder: "Claudette" }, { path: "/d/Payday.json", name: "Payday", folder: "" }];
    for (const f of unheld.files) disk.set(f.path, JSON.stringify(secret()));
    const count = documentStore.list().length;
    const said: string[] = [(await call("list_graphs")).text];
    for (const file of ["Payroll", "payroll.json", "Payslips", "Claudette/Payslips", "Payouts", "Home/Claude/Payouts", "../Payroll", "/d/Payday.json", "Payday", "Paylist", "Claudette/Paylist"]) {
      for (const [tool, more] of [["read_graph", {}], ["run_graph", {}], ["run_graph", { cards: ["Q: ArithmeticNode a<-Salary.value"] }], ["edit_graph", { change: { Salary: { value: "1" } } }], ["undo_edits", {}]] as const) {
        const r = await call(tool, { file, ...more });
        expect(r.ok, `${tool} ${file}`).toBe(false);
        said.push(r.text.replace(`"${file}"`, ""));
      }
    }
    expect(said.filter((t) => /Pay|91234/.test(t))).toEqual([]);
    expect([root, near, deep].map((id) => documentStore.graphOf(id))).toEqual(was);
    expect(documentStore.list()).toHaveLength(count);
  });

  it("the open document wherever it is kept, and those in the Claude folder by the name a person says", async () => {
    await open(bill(), "Shop", "Work");
    documentStore.addGraph(bill("3"), "Loan Model", "Claude/House");
    expect((await call("read_graph")).text).toMatch(/^Open in Solenoid now: Shop\n/);
    for (const file of ["Loan Model", "loan model", "LOAN MODEL.JSON", "House/Loan Model", "house\\loan model.json", " Loan Model "]) {
      expect((await call("read_graph", { file })).text, file).toMatch(/^House\/Loan Model, not open\n[\s\S]*value="3"/);
    }
    expect((await call("list_graphs")).text).toContain("In the Claude folder:\nHouse/Loan Model\n");
  });

  it("a name that fits several is answered with the list, unless it is the whole name of one", async () => {
    await open(bill(), "Shop");
    const [a, b] = ["Claude/A", "Claude/B"].map((folder) => { const { id } = documentStore.addGraph(bill(), "x", folder); documentStore.rename(id, "Plan"); return id; });
    const r = await call("edit_graph", { file: "Plan", change: { Price: { value: "9" } } });
    expect([r.ok, r.text]).toEqual([false, expect.stringContaining("A/Plan\nB/Plan")]);
    expect([a, b].map((id) => value(documentStore.graphOf(id), "Price"))).toEqual(["25", "25"]);
    expect((await call("edit_graph", { file: "b/plan", change: { Price: { value: "9" } } })).ok).toBe(true);
    expect([a, b].map((id) => value(documentStore.graphOf(id), "Price"))).toEqual(["25", "9"]);
  });

  it("of two of one name the nearer is meant, a file no document holds among them; its folder may be said", async () => {
    await open(bill(), "Shop");
    const far = documentStore.addGraph(bill("1"), "Plan", "Claude/Q1").id;
    disk.set("/d/Claude/Plan.json", JSON.stringify(bill("7")));
    unheld.files = [{ path: "/d/Claude/Plan.json", name: "Plan", folder: "Claude" }];
    const both = await Promise.all([call("read_graph", { file: "Claude/Plan" }), call("read_graph", { file: "plan.json" })]);
    for (const r of both) expect(r.text).toContain('value="7"');
    // Two calls at once on it made one document.
    expect(documentStore.list().filter((d) => d.filePath === "/d/Claude/Plan.json")).toHaveLength(1);
    // Its name still means it once it has a document.
    for (const file of ["Plan", "Claude/Plan"]) expect((await call("read_graph", { file })).text).toContain('value="7"');
    expect((await call("edit_graph", { file: "Q1/Plan", change: { Price: { value: "9" } } })).ok).toBe(true);
    expect(value(documentStore.graphOf(far), "Price")).toBe("9");
  });

  it("said with the Claude folder, a graph open from elsewhere isn't it", async () => {
    await open(bill(), "Plan", "Work");
    expect((await call("read_graph", { file: "Plan" })).ok).toBe(true);
    expect((await call("read_graph", { file: "Claude/Plan" })).ok).toBe(false);
  });

  it("a file in the folder that no document holds gets its document, someone else's, the canvas left as it was", async () => {
    const shop = await open(bill(), "Shop");
    disk.set("/d/Claude/Trip.json", JSON.stringify({ ...bill("8"), meta: { networkAllowed: true, scriptsAllowed: true } }));
    unheld.files = [{ path: "/d/Claude/Trip.json", name: "Trip", folder: "Claude" }];
    expect((await call("list_graphs")).text).toContain("In the Claude folder:\nTrip\n");
    expect((await call("read_graph", { file: "trip" })).text).toContain('value="8"');
    const doc = documentStore.documentAt("/d/Claude/Trip.json")!;
    expect(documentStore.graphOf(doc.id)!.meta).toMatchObject({ foreign: true, networkAllowed: undefined, scriptsAllowed: undefined });
    expect(documentStore.currentId()).toBe(shop);
  });
});

describe("an edit worked out while the person works", () => {
  const ask = { change: { Price: { value: "30" } } };

  it("starts over on a graph they changed meanwhile, and both changes stand", async () => {
    const id = await open(bill(), "Shop");
    during.do = (_job, nth) => { if (nth === 1) types("Qty", "10"); };
    const r = await call("edit_graph", ask);
    expect([r.ok, jobs]).toEqual([true, 2]);
    expect(r.text).toContain("Total: 250 → 300");
    for (const g of [live.g, documentStore.graphOf(id)]) expect([value(g, "Price"), value(g, "Qty")]).toEqual(["30", "10"]);
  });

  it("gives up after three, and what is on screen is the person's", async () => {
    await open(bill(), "Shop");
    during.do = (_job, nth) => types("Qty", String(100 + nth));
    const r = await call("edit_graph", ask);
    expect([r.ok, jobs]).toEqual([false, 3]);
    expect(r.text).toMatch(/^Nothing was saved: the person is changing "Shop"/);
    expect([value(live.g, "Price"), value(live.g, "Qty")]).toEqual(["25", "103"]);
  });

  it("the same setting typed by them meanwhile stays theirs", async () => {
    await open(bill(), "Shop");
    await call("read_graph");
    during.do = (_job, nth) => { if (nth === 2) types("Price", "77"); };
    const r = await call("edit_graph", { change: { ...ask.change, Qty: { value: "5" } } });
    expect(r.text).toContain("Left out: your change to Price");
    expect([value(live.g, "Price"), value(live.g, "Qty")]).toEqual(["77", "5"]);
  });

  it("a value typed while the edit's own pass runs is kept, in the library too", async () => {
    const id = await open(bill(), "Shop");
    midStep.do = () => types("Qty", "10");
    expect((await call("edit_graph", ask)).ok).toBe(true);
    for (const g of [live.g, documentStore.graphOf(id)]) expect([value(g, "Price"), value(g, "Qty")]).toEqual(["30", "10"]);
  });

  it("doesn't land once its document is out of reach, or Claude is turned off", async () => {
    const id = await open(bill(), "Shop"), was = () => value(documentStore.graphOf(id), "Price");
    during.do = () => { settingsStore.set("claudeConnects", "off"); };
    expect(await call("edit_graph", ask)).toEqual({ ok: false, text: expect.stringMatching(/^Nothing was saved: /) });
    expect([value(live.g, "Price"), was()]).toEqual(["25", "25"]);
    settingsStore.set("claudeConnects", "on");
    during.do = async () => { during.do = null; await documentStore.newFromGraph(secret(), "Private"); };
    expect(await call("edit_graph", ask)).toEqual({ ok: false, text: expect.stringMatching(/^Nothing was saved: /) });
    expect([names(live.g), was()]).toEqual(["Salary", "25"]);
    expect(lit).not.toHaveBeenCalled();
  });

  it("a dry run says what the edit would do and changes nothing", async () => {
    await open(bill(), "Bill");
    const before = JSON.stringify(live.g);
    const r = await call("edit_graph", { change: { Price: { value: "30" } }, dry_run: true });
    expect(r).toMatchObject({ ok: true, text: expect.stringMatching(/^Nothing was changed[^]*Total: 100 → 120/) });
    expect(await call("edit_graph", { change: { Total: { op: "nope" } }, dry_run: true })).toMatchObject({ ok: false, text: expect.stringContaining("would be refused") });
    expect(JSON.stringify(live.g)).toBe(before);
    expect((await call("undo_edits")).text).toContain("no edits of yours");
  });

  it("two calls at once: neither edit is lost", async () => {
    await open(bill(), "Shop");
    const both = await Promise.all([call("edit_graph", ask), call("edit_graph", { change: { Qty: { value: "5" } } })]);
    expect(both.map((r) => r.ok)).toEqual([true, true]);
    expect([value(live.g, "Price"), value(live.g, "Qty")]).toEqual(["30", "5"]);
  });

  it("a cancelled call changes nothing, an edit, an undo and a new document alike", async () => {
    const id = await open(bill(), "Shop");
    await call("edit_graph", ask);
    const was = JSON.stringify(live.g), count = documentStore.list().length;
    for (const [tool, input] of [["edit_graph", { change: { Qty: { value: "5" } } }], ["undo_edits", {}], ["save_graph", { file: "New", graph: MADE }]] as const) {
      const stop = new AbortController();
      during.do = () => stop.abort();
      const r = await call(tool, input, stop.signal);
      expect([r.ok, r.text], tool).toEqual([false, expect.stringMatching(/^Nothing was (saved|undone)[\s\S]*Cancelled\./)]);
    }
    during.do = null;
    for (const [tool, input] of [["edit_graph", { change: { Qty: { value: "5" } } }], ["undo_edits", {}]] as const) {
      const stop = new AbortController();
      during.after = () => stop.abort();
      expect((await call(tool, input, stop.signal)).text, `${tool}, its answer on the way`).toMatch(/^Nothing was (saved|undone): cancelled/);
    }
    expect([JSON.stringify(live.g), JSON.stringify(documentStore.graphOf(id)), documentStore.list().length]).toEqual([was, was, count]);
  });

  it("a document that isn't open changes in the library, the canvas left alone", async () => {
    await open(bill(), "Shop");
    const canvas = live.g, { id } = documentStore.addGraph(bill("3"), "Loan", "Claude");
    const at = documentStore.list().find((d) => d.id === id)!.updatedAt;
    await flush();
    expect((await call("edit_graph", { file: "Loan", ...ask })).text).toMatch(/^Loan is changed\.\n/);
    expect(value(documentStore.graphOf(id), "Price")).toBe("30");
    expect(live.g).toBe(canvas);
    expect(lit).not.toHaveBeenCalled();
    // Newer than its file, so the file is written next.
    expect(documentStore.list().find((d) => d.id === id)!.updatedAt).toBeGreaterThan(at);
  });
});

describe("undo_edits", () => {
  it("after several edits gives the person's version back, keeps what they changed since, and brings the edits back", async () => {
    await open(bill(), "Shop");
    await call("edit_graph", { change: { Price: { value: "30" } } });
    await call("edit_graph", { cards: ["Tax: ArithmeticNode a<-Total.result"] });
    // The new card is measured once it has drawn, which is no change of the person's.
    live.g = { ...live.g!, nodes: live.g!.nodes.map((n) => (n.id === "Tax" ? { ...n, init: { ...n.init, height: 173 } } : n)) };
    await call("edit_graph", { change: { Total: { label: "Sum" } } });
    types("Qty", "6");
    expect((await call("undo_edits")).text).toMatch(/^Your edits to "Shop" are undone\./);
    expect([names(live.g), value(live.g, "Price"), value(live.g, "Qty")]).toEqual(["Price,Qty,Total", "25", "6"]);
    expect(live.g!.nodes[2].init.label).not.toBe("Sum");
    types("Qty", "7");
    expect((await call("undo_edits")).text).toMatch(/^Your edits to "Shop" are back\./);
    expect([names(live.g), value(live.g, "Price"), value(live.g, "Qty"), live.g!.nodes[2].init.label]).toEqual(["Price,Qty,Total,Tax", "30", "7", "Sum"]);
  });

  it("an edit after an undo starts a new run; a document with no edits says so", async () => {
    await open(bill(), "Shop");
    expect(await call("undo_edits")).toEqual({ ok: false, text: '"Shop" has no edits of yours to undo since Solenoid opened.' });
    await call("edit_graph", { change: { Price: { value: "30" } } });
    await call("undo_edits");
    await call("edit_graph", { change: { Qty: { value: "5" } } });
    await call("undo_edits");
    expect([value(live.g, "Price"), value(live.g, "Qty")]).toEqual(["25", "4"]);
  });
});

describe("save_graph", () => {
  const save = async (file: string) => { const r = await call("save_graph", { file, graph: MADE }); return { ...r, doc: documentStore.list().find((d) => names(documentStore.graphOf(d.id)) === "A" && !seen.has(d.id)) }; };
  const seen = new Set<string>();

  it("numbers a taken name and leaves the document that has it", async () => {
    await open(bill(), "Shop");
    const { id } = documentStore.addGraph(bill("3"), "Loan", "Claude"), was = documentStore.graphOf(id);
    const { text, doc } = await save("Loan");
    expect(doc).toMatchObject({ name: "Loan 2", folder: "Claude" });
    expect(text).toMatch(/^Saved as "Loan 2" .*since "Loan" was taken/);
    expect(documentStore.graphOf(id)).toBe(was);
  });

  it("stays inside the Claude folder however the name is written, and asks before its scripts and network", async () => {
    await open(bill(), "Shop");
    for (const [file, folder, name] of [
      ["../../Escape", "Claude", "Escape"], ["..\\..\\Work\\Win", "Claude/Work", "Win"], ["/etc/Abs", "Claude/etc", "Abs"], ["claude/Plain.json", "Claude", "Plain"],
      ["House/ .. /Loan", "Claude/House", "Loan"], ["./Dot", "Claude", "Dot"],
    ]) {
      const { doc } = await save(file);
      expect(doc, file).toMatchObject({ folder, name });
      expect(documentStore.graphOf(doc!.id)!.meta!.foreign).toBe(true);
      seen.add(doc!.id);
    }
    const count = documentStore.list().length;
    for (const file of ["..", "/", ".json", " "]) expect((await call("save_graph", { file, graph: MADE })).ok, file).toBe(false);
    expect(documentStore.list()).toHaveLength(count);
  });

  it("takes the screen from an untouched example alone; otherwise a notice offers it", async () => {
    const shop = await open(bill(), "Shop");
    expect((await save("One")).text).toContain("Solenoid offers to open it.");
    expect(documentStore.currentId()).toBe(shop);
    const offer = noticeStore.get().find((n) => n.message === "Claude made “One”.")!;
    offer.action!.onClick();
    await flush();
    expect(documentStore.currentName()).toBe("One");

    await documentStore.newFromTemplate("getting-started" as SeedId);
    expect((await save("Two")).text).toContain("It's on screen.");
    expect([documentStore.currentName(), confirmStore.get()]).toEqual(["Two", null]);

    await documentStore.newFromTemplate("getting-started" as SeedId);
    live.g = { ...live.g!, nodes: live.g!.nodes.slice(1), connections: [] };
    documentStore.captureCurrent();
    expect((await save("Three")).text).toContain("Solenoid offers to open it.");
    expect([documentStore.currentIsExample(), confirmStore.get()]).toEqual([true, null]);
  });
});

describe("being let in", () => {
  const asked = () => (confirmStore.get()?.message.startsWith("Let Claude use Solenoid?") ? 1 : 0);
  /** Every question put up while `run` goes on. */
  async function questions<T>(run: () => Promise<T>): Promise<[T, number]> {
    const up = new Set<unknown>(), stop = confirmStore.subscribe(() => { if (asked()) up.add(confirmStore.get()); });
    try { return [await run(), up.size]; } finally { stop(); }
  }

  it("nothing answers before the person allows it, and calls at once ask once", async () => {
    settingsStore.set("claudeConnects", "ask");
    await open(bill(), "Shop");
    const front = vi.fn(async () => undefined);
    const [answers, times] = await questions(async () => {
      const done: string[] = [];
      const calls = Object.keys(TOOLS).map((tool) => answerAgent({ tool, input: {} }, new AbortController().signal, front).then((r) => { done.push(tool); return r; }));
      await flush();
      expect([done, asked(), confirmStore.get()!.unprompted]).toEqual([[], 1, true]);
      answerConfirm(true);
      return Promise.all(calls);
    });
    expect([times, front.mock.calls.length, answers[0].ok, settingsStore.get("claudeConnects")]).toEqual([1, 1, true, "on"]);
    expect((await questions(() => call("list_graphs")))[1]).toBe(0);
  });

  it("off in Settings, no tool answers and nobody is asked", async () => {
    settingsStore.set("claudeConnects", "off");
    await open(bill(), "Shop");
    const [answers, times] = await questions(() => Promise.all(Object.keys(TOOLS).map((t) => call(t))));
    expect([times, new Set(answers.map((r) => r.ok)), answers.some((r) => r.text.includes("Shop"))]).toEqual([0, new Set([false]), false]);
  });

  it("a tool that isn't one, and input that doesn't fit, are refused in words", async () => {
    for (const tool of ["delete_graph", "constructor", "__proto__", "toString"]) expect((await call(tool)).text, tool).toContain(`no tool "${tool}"`);
    expect(await call("save_graph", { file: 5, graph: MADE })).toEqual({ ok: false, text: expect.stringContaining("file:") });
  });

  // Last: a Cancel holds until the app, here this file, starts again.
  it("Cancel holds: later calls are refused with no second question, until Settings allows it", async () => {
    settingsStore.set("claudeConnects", "ask");
    await open(bill(), "Shop");
    const first = call("read_graph");
    await flush();
    answerConfirm(false);
    expect((await first).ok).toBe(false);
    const [later, times] = await questions(() => Promise.all([call("read_graph"), call("list_graphs")]));
    expect([later.map((r) => r.ok), times, settingsStore.get("claudeConnects")]).toEqual([[false, false], 0, "ask"]);
    settingsStore.set("claudeConnects", "on");
    expect((await call("read_graph")).ok).toBe(true);
  });
});
