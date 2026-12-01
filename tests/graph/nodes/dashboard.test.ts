// [[B11]] maximalMerge
import { describe, it, expect } from "vitest";
import { DashboardNode } from "../../../src/graph/nodes/dashboard";
import { solError } from "../../../src/graph/errorValue";
import { extractInit } from "../../../src/graph/nodeInit";
import { readTextForm, writeTextForm } from "../../../src/graph/textForm";
import type { SavedGraph } from "../../../src/graph/persistence";
import { throughBoundary } from "../boundaryKit";
import { readBoard, type BoardLayout } from "../../../src/graph/dashboardLayout";

/** Rows of snapped columns, each a snapped stack of boxes. */
const board = (...rows: string[][][]): BoardLayout => readBoard({
  dir: "col",
  items: rows.map((cols) => ({ dir: "row", snap: true, items: cols.map((boxes) => ({ dir: "col", snap: true, items: boxes.map((box) => ({ box })) })) })),
});

describe("DashboardNode: one input per box", () => {
  it("mints a trueany input per box, in reading order", () => {
    const n = new DashboardNode({ board: board([["Revenue"], ["Costs"]], [["Chart"], ["Total", "Count"]]) });
    expect(n.refKeys()).toEqual(["Revenue", "Costs", "Chart", "Total", "Count"]);
    expect(Object.keys(n.inputs)).toEqual(["Revenue", "Costs", "Chart", "Total", "Count"]);
    expect(n.inputs.Revenue?.socket.name).toBe("trueany");
  });

  it("an empty board has no boxes and no inputs; a save that isn't a board reads as empty", () => {
    expect(new DashboardNode().refKeys()).toEqual([]);
    expect(Object.keys(new DashboardNode({ board: "Revenue | Costs" }).inputs)).toEqual([]);
  });

  it("setBoard adds the new boxes and removes the departed ones", async () => {
    const n = new DashboardNode({ board: board([["A"], ["B"]]) });
    n.data({ A: [1], B: [2] });
    await n.setBoard(board([["B"], ["C"]]));
    expect(Object.keys(n.inputs).sort()).toEqual(["B", "C"]);
    expect(n.refValue("A")).toBeUndefined();
  });

  it("data() records each wired value; an unwired box reads undefined, a wired blank null", () => {
    const n = new DashboardNode({ board: board([["Total"], ["Blank"], ["Open"]]) });
    n.data({ Total: [42], Blank: [null] });
    expect(n.refValue("Total")).toBe(42);
    expect(n.refValue("Blank")).toBeNull();
    expect(n.refValue("Open")).toBeUndefined();
  });

  it("an error reaches the box as a value, so the box can show it", () => {
    const n = throughBoundary(new DashboardNode({ board: board([["Ratio"]]) }));
    const e = solError("#DIV/0!", "x");
    n.data({ Ratio: [e] });
    expect(n.refValue("Ratio")).toEqual(e);
  });

  it("the board saves, a set height included, and a cable into a name with a space survives the text form", () => {
    const b: BoardLayout = { dir: "col", items: [{ dir: "row", h: 240, items: [{ box: "Unit Price", w: 2, h: 240 }, { box: "Sales", w: 1 }] }] };
    const n = new DashboardNode({ board: b });
    const g: SavedGraph = {
      v: 1,
      nodes: [
        { id: "a", type: "ValueInputNode", init: { label: "Price" } },
        { id: "d", type: "DashboardNode", init: extractInit(n) },
      ],
      connections: [{ source: "a", sourceOutput: "value", target: "d", targetInput: "Unit Price" }],
    } as unknown as SavedGraph;
    const back = readTextForm(writeTextForm(g));
    const d = back.nodes.find((x) => x.type === "DashboardNode")!;
    expect(d.init?.board).toEqual(b);
    expect(back.connections.map((c) => c.targetInput)).toEqual(["Unit Price"]);
    expect(Object.keys(new DashboardNode(d.init as never).inputs)).toEqual(["Unit Price", "Sales"]);
  });
});

describe("a ref preview reads a date by its value", () => {
  it("a date previews as a date, a number as a number", async () => {
    const { refPreview } = await import("../../../src/graph/components/inlineRefDisplay");
    const { solDate } = await import("../../../src/graph/dateValue");
    expect(refPreview(solDate(46323), undefined)).toBe("28-Oct-2026");
    expect(refPreview([solDate(46323), solDate(46324)], undefined)).toBe("[28-Oct-2026, 29-Oct-2026]");
    expect(refPreview(46323, undefined)).toBe("46323");
  });
});

describe("box colors follow the layout", () => {
  it("a renamed box keeps its color and a removed box drops it", async () => {
    const n = new DashboardNode({ board: board([["A"], ["B"], ["C"]]), boxColors: { A: "green", B: "sky", C: "amber" }, boxViews: { A: "cards", C: "cards" } });
    await n.setBoard(board([["Alpha"], ["B"]]), new Map([["Alpha", "A"]]));
    expect(n.boxColors).toEqual({ Alpha: "green", B: "sky" });
    expect(n.boxViews).toEqual({ Alpha: "cards" });
  });

  it("a box's look follows a rename, leaves with the box, and saves through the text form", async () => {
    const n = new DashboardNode({ board: board([["A"], ["B"]]), boxStyles: { A: { label: false, align: "left" }, B: { frame: false } } });
    await n.setBoard(board([["Alpha"]]), new Map([["Alpha", "A"]]));
    expect(n.boxStyles).toEqual({ Alpha: { label: false, align: "left" } });
    const g = { v: 1, nodes: [{ id: "d", type: "DashboardNode", init: extractInit(n) }], connections: [] } as unknown as SavedGraph;
    expect(new DashboardNode(readTextForm(writeTextForm(g)).nodes[0].init as never).boxStyles).toEqual({ Alpha: { label: false, align: "left" } });
  });

  it("colors and views are saved, through the text form and back", () => {
    const n = new DashboardNode({ board: board([["A"], ["B"]]), boxColors: { A: "green" }, boxViews: { B: "cards" } });
    const g = { v: 1, nodes: [{ id: "d", type: "DashboardNode", init: extractInit(n) }], connections: [] } as unknown as SavedGraph;
    const back = new DashboardNode(readTextForm(writeTextForm(g)).nodes[0].init as never);
    expect(back.boxColors).toEqual({ A: "green" });
    expect(back.boxViews).toEqual({ B: "cards" });
  });
});

