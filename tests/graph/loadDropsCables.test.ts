// [[B28]] wysiwygValues, [[save-format#A save loses nothing quietly]]
import { describe, it, expect, beforeEach, vi } from "vitest";
import { GraphEditor } from "../../src/graph/graphEditor";
import { DataflowEngine } from "../../src/graph/dataflowEngine";
import type { Schemes } from "../../src/graph/schemes";
import type { View } from "../../src/graph/view";
import { setEditorRefs } from "../../src/graph/process";
import { loadGraph } from "../../src/graph/persistence";
import { noticeStore } from "../../src/graph/noticeStore";

beforeEach(() => {
  const editor = new GraphEditor<Schemes>();
  const engine = new DataflowEngine<Schemes>();
  editor.use(engine);
  const view = {
    hasNode: () => true, position: () => ({ x: 0, y: 0 }), moveNode: async () => {}, nodeElement: () => null,
    measured: () => ({ w: 100, h: 60 }), container: { clientWidth: 800, clientHeight: 600 }, pan: async () => {},
    zoom: async () => {}, setCamera: async () => {}, rerenderNode: async () => {}, transform: { x: 0, y: 0, k: 1 },
  } as unknown as View;
  setEditorRefs(editor, engine, view);
  vi.stubGlobal("requestAnimationFrame", () => 0);
});

const nodes = [
  { id: "g", type: "GeocodeNode", x: 0, y: 0, init: { label: "Boise" } },
  { id: "w", type: "WeatherNode", x: 300, y: 0, init: { label: "Forecast" } },
];
const load = async (connections: object[]) => {
  const before = noticeStore.get().length;
  expect(await loadGraph({ v: 2, nodes, connections } as never)).toBe(true);
  return noticeStore.get().slice(before).map((n) => n.message);
};

describe("opening a file whose cables no longer fit", () => {
  it("names each cable it had to leave out", async () => {
    const said = await load([{ source: "g", sourceOutput: "lat", target: "w", targetInput: "latitude" }]);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("Boise to Forecast");
  });

  it("says nothing when every cable is back, one written twice included", async () => {
    const cable = { source: "g", sourceOutput: "found", target: "w", targetInput: "place" };
    expect(await load([cable, cable])).toEqual([]);
  });
});
