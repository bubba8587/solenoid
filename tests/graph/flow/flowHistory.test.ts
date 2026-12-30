// [[A1]] visualGraphCalculator, [[canvas-interactions#Undo history]]
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { SavedGraph } from "../../../src/graph/persistence";

const h = vi.hoisted(() => ({
  doc: null as unknown,
  rebuilding: 0,
  view: null as unknown,
  loads: [] as Array<{ doc: unknown; gated: boolean }>,
  onLoad: null as null | (() => void),
  refuse: false,
}));

vi.mock("../../../src/graph/persistence", () => ({
  serializeGraph: () => (h.doc ? structuredClone(h.doc) : null),
  loadGraph: async (g: unknown) => {
    h.loads.push({ doc: g, gated: h.rebuilding > 0 });
    if (h.refuse) return false;
    h.doc = g;
    h.onLoad?.();
    return true;
  },
  scheduleAutosave: () => {},
  offerCapture: () => {},
}));

vi.mock("../../../src/graph/process", async (orig) => ({
  ...(await orig<typeof import("../../../src/graph/process")>()),
  getView: () => h.view,
  isGraphRebuilding: () => h.rebuilding > 0,
  withGraphRebuild: async <T>(fn: () => Promise<T>): Promise<T> => {
    h.rebuilding++;
    try { return await fn(); } finally { h.rebuilding--; }
  },
}));

// The snapshot stack under test; the delta that applies a step is `graphDelta.test.ts`'s, so every step loads whole here.
vi.mock("../../../src/graph/graphDelta", () => ({ applyGraphDelta: async () => null }));

import { flowHistory } from "../../../src/graph/flow/flowHistory";

const doc = (name: string, value: unknown = 1): SavedGraph =>
  ({ v: 2, nodes: [{ id: name, type: "ValueInputNode", name, x: 0, y: 0, init: { value } }], connections: [] }) as SavedGraph;

beforeEach(() => {
  vi.useFakeTimers();
  h.doc = null;
  h.rebuilding = 0;
  h.view = null;
  h.loads = [];
  h.onLoad = null;
  h.refuse = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("undo and redo flush a pending edit", () => {
  it("an undo within the coalesce window keeps the pending edit and steps back one entry", async () => {
    h.doc = doc("a", 1);
    flowHistory.reset();
    h.doc = doc("a", 2);
    flowHistory.recordNow();
    h.doc = doc("a", 3);
    flowHistory.schedule();

    await flowHistory.undo();

    expect(h.loads).toHaveLength(1);
    expect(h.loads[0].gated).toBe(true);
    expect((h.loads[0].doc as SavedGraph).nodes[0].init).toEqual({ value: 2 });
    expect(flowHistory.canRedo()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(flowHistory._state()).toEqual({ depth: 3, index: 1 });
    await flowHistory.redo();
    expect((h.doc as SavedGraph).nodes[0].init).toEqual({ value: 3 });
  });

  it("a redo within the coalesce window records the pending edit, which drops the redo tail", async () => {
    h.doc = doc("a", 1);
    flowHistory.reset();
    h.doc = doc("a", 2);
    flowHistory.recordNow();
    await flowHistory.undo();
    h.doc = doc("a", 5);
    flowHistory.schedule();

    await flowHistory.redo();

    expect(h.loads).toHaveLength(1);
    expect(flowHistory._state()).toEqual({ depth: 2, index: 1 });
    expect((h.doc as SavedGraph).nodes[0].init).toEqual({ value: 5 });
  });
});

describe("the byte budget", () => {
  const big = (n: number) => doc("a", String(n).repeat(4_500_000));

  it("keeps the entry before the current one, so an edit to a large document stays undoable", () => {
    h.doc = big(1);
    flowHistory.reset();
    for (const n of [2, 3, 4]) {
      h.doc = big(n);
      flowHistory.recordNow();
      expect(flowHistory.canUndo()).toBe(true);
    }
    expect(flowHistory._state()).toEqual({ depth: 2, index: 1 });
  });

  it("lists every surviving action once the baseline is trimmed away", () => {
    h.doc = big(1);
    flowHistory.reset();
    expect(flowHistory.records()).toEqual([]);
    h.doc = big(2);
    flowHistory.recordNow();
    h.doc = big(3);
    flowHistory.recordNow();
    expect(flowHistory.records()).toHaveLength(2);
  });
});

describe("the camera across a restore", () => {
  it("comes back exactly, even between zoom steps where a pinch left it", async () => {
    vi.stubGlobal("document", { createElement: () => ({}) });
    const { makeFlowView } = await import("../../../src/graph/flow/flowView");
    const view = makeFlowView({ getNode: () => undefined } as never, {
      bumpNode() {}, bumpConnections() {}, moveNode() {}, setViewport() {}, getContainer: () => null,
    });
    h.view = view;
    view.setTransform({ x: 13, y: -41, k: 1.37 });
    h.onLoad = () => view.setTransform({ x: 0, y: 0, k: 0.6 });
    h.doc = doc("a", 1);
    flowHistory.reset();
    h.doc = doc("a", 2);
    flowHistory.recordNow();

    await flowHistory.undo();

    expect({ ...view.transform }).toEqual({ x: 13, y: -41, k: 1.37 });
  });
});

describe("a big graph keeps its undo depth", () => {
  it("shares an unchanged node between steps, so a 4 MB table doesn't crowd out history", async () => {
    const big = "x".repeat(2 * 1024 * 1024);
    const graph = (value: number): SavedGraph => ({
      v: 2,
      nodes: [
        { id: "t", type: "FrameInputNode", name: "t", x: 0, y: 0, init: { frameText: big } },
        { id: "n", type: "ValueInputNode", name: "n", x: 0, y: 0, init: { value } },
      ],
      connections: [],
    }) as SavedGraph;
    h.doc = graph(0);
    flowHistory.reset();
    for (let i = 1; i <= 20; i++) { h.doc = graph(i); flowHistory.recordNow(); }
    expect(flowHistory._state()).toEqual({ depth: 21, index: 20 });
    await flowHistory.undo();
    const restored = h.doc as SavedGraph;
    expect((restored.nodes[1].init as { value: number }).value).toBe(19);
    expect((restored.nodes[0].init as { frameText: string }).frameText).toBe(big);
  });
});

describe("a graph from outside that can't load ([[canvas-interactions#Undo history]])", () => {
  it("leaves the steps as they were, the ones redo goes to included", async () => {
    h.doc = doc("a", "1");
    flowHistory.reset();
    for (const v of ["2", "3"]) { h.doc = doc("a", v); flowHistory.recordNow(); }
    await flowHistory.undo();
    const before = { ...flowHistory._state(), steps: flowHistory._stack().map((e) => e.snap.nodes.join()) };
    h.refuse = true;
    expect(await flowHistory.take(doc("a", "9"))).toBe(false);
    h.refuse = false;
    expect({ ...flowHistory._state(), steps: flowHistory._stack().map((e) => e.snap.nodes.join()) }).toEqual(before);
    await flowHistory.redo();
    expect((h.doc as SavedGraph).nodes[0].init).toEqual({ value: "3" });
  });

  it("costs no step when the history is full", async () => {
    h.doc = doc("a", "0");
    flowHistory.reset();
    for (let i = 1; i <= 100; i++) { h.doc = doc("a", String(i)); flowHistory.recordNow(); }
    const steps = () => flowHistory._stack().map((e) => e.snap.nodes.join());
    const before = steps();
    expect(before).toHaveLength(80);
    h.refuse = true;
    expect(await flowHistory.take(doc("a", "x"))).toBe(false);
    expect(steps()).toEqual(before);
    expect(flowHistory._state()).toEqual({ depth: 80, index: 79 });
  });

  it("leaves every step's size as it was, when making room for it had let go of several", async () => {
    // A 4 MB card every step shares, so a step let go of leaves its bytes to the next.
    const table = doc("table", "x".repeat(2 * 1024 * 1024)).nodes[0];
    const step = (v: string) => { const g = doc("a", v); return { ...g, nodes: [table, ...g.nodes] }; };
    h.doc = step("0");
    flowHistory.reset();
    for (const v of ["1", "2", "3"]) { h.doc = step(v); flowHistory.recordNow(); }
    const sizes = () => flowHistory._stack().map((e) => e.ownBytes);
    const before = sizes();
    h.refuse = true;
    expect(await flowHistory.take(step("y".repeat(7 * 1024 * 1024)))).toBe(false);
    expect(sizes()).toEqual(before);
  });
});
