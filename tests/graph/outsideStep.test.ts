// [[A1]] visualGraphCalculator, [[canvas-interactions#Undo history]], [[workspace-tree#A file changed outside the app]], [[workspace-tree#Trust after a change]]
// A changed file's graph lands on the live canvas by delta, as one step undo takes back.
import type { View } from "../../src/graph/view";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { GraphEditor } from "../../src/graph/graphEditor";
import { DataflowEngine } from "../../src/graph/dataflowEngine";
import type { Schemes } from "../../src/graph/schemes";
import { setEditorRefs } from "../../src/graph/process";
import { forgetAllNodes } from "../../src/graph/nodeStoreRegistry";
import { nodeNameStore } from "../../src/graph/nodeNameStore";
import { serializeGraph, loadGraph, type SavedGraph } from "../../src/graph/persistence";
import { flowHistory } from "../../src/graph/flow/flowHistory";
import { applyGraphDelta, diffGraphs } from "../../src/graph/graphDelta";
import { foreignCardStore } from "../../src/graph/foreignCardStore";
import { withTrustOf } from "../../src/graph/outsideTrust";
import { setDirectCalls } from "../../src/graph/engineWasm/solenoid_graph.js";
import { readTextForm } from "../../src/graph/textForm";

let editor: GraphEditor<Schemes>;
let engine: DataflowEngine<Schemes>;

beforeEach(async () => {
  forgetAllNodes();
  editor = new GraphEditor<Schemes>();
  engine = new DataflowEngine<Schemes>();
  editor.use(engine);
  const pos = new Map<string, { x: number; y: number }>();
  setEditorRefs(editor, engine, {
    hasNode: (id: string) => pos.has(id),
    position: (id: string) => pos.get(id) ?? { x: 0, y: 0 },
    moveNode: async (id: string, p: { x: number; y: number }) => { pos.set(id, { ...p }); },
    nodeElement: () => null,
    measured: () => ({ w: 100, h: 60 }),
    container: { clientWidth: 800, clientHeight: 600 },
    pan: async () => {}, zoom: async () => {}, setCamera: async () => {}, rerenderNode: async () => {}, rerenderCables: async () => {},
    transform: { x: 0, y: 0, k: 1 },
  } as unknown as View);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  await loadGraph(readTextForm('Price: ValueInputNode value="25"\nQty: ValueInputNode value="4"\nTotal: ArithmeticNode op="mul" a<-Price.value b<-Qty.value\nFar: ArithmeticNode op="add" lit:a=1 lit:b=2\n---\n{"v":2}\n'), { curtain: false });
  flowHistory.reset();
});

const live = (name: string) => nodeNameStore.byName(name)!;
const total = (name = "Total") => engine.landed(live(name), "result");
const cards = () => serializeGraph()!.nodes.map((n) => n.id).sort();

describe("an outside change is one undo step", () => {
  it("lands by delta; undo gives the earlier save, redo the file's", async () => {
    const before = serializeGraph()!;
    const far = editor.getNode(live("Far"));
    const total0 = editor.getNode(live("Total"));
    const file = structuredClone(before);
    file.savedAt = 123;
    (file.nodes.find((n) => n.id === "Price")!.init as { value: string }).value = "30";
    // As an agent writes one: no defaults.
    file.nodes.push({ id: "Twice", name: "Twice", type: "ArithmeticNode", x: 900, y: 0, init: { op: "mul" }, literals: { b: 2 } });
    file.connections.push({ source: "Total", sourceOutput: "result", target: "Twice", targetInput: "a" });

    expect(await flowHistory.take(file)).toBe(true);
    // The same live cards: a whole load would have built every one again.
    expect(editor.getNode(live("Far"))).toBe(far);
    expect(editor.getNode(live("Total"))).toBe(total0);
    expect([total(), total("Twice")]).toEqual([120, 240]);
    expect(flowHistory._state()).toEqual({ depth: 2, index: 1 });
    expect(serializeGraph()!.savedAt).toBeUndefined();
    const after = serializeGraph()!;
    // Nothing more to record: an untouched canvas would cut the redo tail.
    flowHistory.recordNow();
    expect(flowHistory._state().depth).toBe(2);

    await flowHistory.undo();
    expect(serializeGraph()).toEqual(before);
    expect(total()).toBe(100);
    await flowHistory.redo();
    expect(serializeGraph()).toEqual(after);
    expect(total("Twice")).toBe(240);
    expect(editor.getNode(live("Far"))).toBe(far);
  });

  it("the marks land with the change, are gone after undo and back after redo", async () => {
    const before = serializeGraph()!;
    const file = structuredClone(before);
    (file.nodes.find((n) => n.id === "Qty")!.init as { value: string }).value = "5";
    const marked = () => cards().filter((id) => foreignCardStore.holds(live(id), "network"));
    await flowHistory.take(withTrustOf(before, file));
    expect(marked()).toEqual(["Qty", "Total"]);
    await flowHistory.undo();
    expect(marked()).toEqual([]);
    await flowHistory.redo();
    expect(marked()).toEqual(["Qty", "Total"]);
  });

  it("a delta that only moves a mark builds no card again and reruns the ones it moved on", async () => {
    const from = serializeGraph()!;
    const to: SavedGraph = structuredClone(from);
    to.nodes.find((n) => n.id === "Total")!.foreign = { scripts: true, network: true, elsewhere: true };
    const d = diffGraphs(from, to)!;
    expect([d.added, d.removed, d.rebuilt, d.patched].flat()).toEqual([]);
    const was = editor.getNodes().map((n) => n.id);
    // Off the core's own path, so each card's run is seen here.
    setDirectCalls(false);
    const ran: string[] = [];
    for (const n of editor.getNodes()) {
      const data = n.data.bind(n);
      n.data = ((inputs: never) => { ran.push(nodeNameStore.get(n.id)!); return data(inputs); }) as typeof n.data;
    }
    try { expect(await applyGraphDelta(to)).toEqual(to); } finally { setDirectCalls(!process.env.FREEZE_NODES); }
    expect(editor.getNodes().map((n) => n.id)).toEqual(was);
    expect(foreignCardStore.get(live("Total"))).toEqual({ scripts: true, network: true, elsewhere: true });
    expect(ran).toEqual(["Total"]);
  });
});
