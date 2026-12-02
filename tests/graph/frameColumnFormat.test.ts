// [[C118]] formatTravelsWithValue, [[unit-flow#A Frame's per-column format rides the value]], [[frame-verbs#Units and formats]]
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GraphEditor } from "../../src/graph/graphEditor";
import { GraphConnection, GraphNode } from "../../src/graph/graphModel";
import { DataflowEngine } from "../../src/graph/dataflowEngine";
import type { Schemes } from "../../src/graph/schemes";
import { frameFormatStore, columnFormatRow, describeAnnotation } from "../../src/graph/frameFormatStore";
import { fmtCell } from "../../src/graph/components/FrameDisplay";
import {
  FrameInputNode, SortFrameNode, PickColumnsNode, ComputedColumnNode, AddIndexNode, DescribeNode, GetColumnNode,
} from "../../src/graph/nodes/frame";
import { AggregateNode } from "../../src/graph/nodes/list";
import { makeAnnotationResolver } from "../../src/graph/unitFlow";
import {
  frameSourceToText, frameColumnsToInputText, isFrameValue,
  type FrameColumn, type FrameSource, type FrameValue,
} from "../../src/graph/frame";
import { readFrame } from "../../src/graph/frameBackend";
import { describeTilesOf } from "../../src/graph/describeProfile";

import type { FormatAnnotation } from "../../src/graph/formatAnnotationStore";
import seed from "../../src/graph/seedGraphs/allocator.json";

const DEC3: FormatAnnotation = { format: "decimal", unit: "none", decimalDigits: 3, decimalMode: "places" };
const DEC0: FormatAnnotation = { format: "decimal", unit: "none", decimalDigits: 0, decimalMode: "places" };

const source = (cols: Array<{ name: string; type: FrameColumn["type"]; cells: string[]; unit?: string }>): string =>
  frameSourceToText(cols as FrameSource);

const col = (f: FrameValue, name: string): FrameColumn => f.columns.find((c) => c.name === name)!;

/** The real pipeline: the coercion wrapper (where the OUTPUT stamp lives) plus the
 *  engine, so a frame arrives at the last node exactly as it does on the canvas. */
async function chain(nodes: GraphNode[], lastKey = "frame"): Promise<Record<string, unknown>> {
  const editor = new GraphEditor<Schemes>();
  const engine = new DataflowEngine<Schemes>();
  editor.use(engine);
  for (const n of nodes) await editor.addNode(n as Schemes["Node"]);
  for (let i = 1; i < nodes.length; i++) {
    const key = i === nodes.length - 1 ? lastKey : "frame";
    await editor.addConnection(new GraphConnection(nodes[i - 1], "frame", nodes[i], key) as Schemes["Connection"]);
  }
  return engine.fetch(nodes[nodes.length - 1].id) as Promise<Record<string, unknown>>;
}

async function collected(out: Record<string, unknown>): Promise<FrameValue> {
  const f = await readFrame(out.frame as never);
  if (!isFrameValue(f)) throw new Error("not a frame");
  return f;
}

beforeEach(() => { frameFormatStore.clear(); });
afterEach(() => { frameFormatStore.clear(); });

describe("a per-column format rides the frame downstream", () => {
  it("survives Sort → Columns and renders through fmtCell", async () => {
    const input = new FrameInputNode({
      frameText: source([
        { name: "A", type: "number", cells: ["2", "1"] },
        { name: "B", type: "number", cells: ["1.23456", "9.87654"] },
      ]),
    });
    frameFormatStore.set(input.id, "B", DEC3);
    const sort = new SortFrameNode();
    sort.stringLiterals.column = "A";
    const keep = new PickColumnsNode({ op: "keep" });
    keep.stringLiterals.columns = "B";

    const out = await collected(await chain([input, sort, keep]));
    const b = col(out, "B");
    expect(b.format).toEqual(DEC3);
    expect(fmtCell(b.values[0], b.type, b.format)).toBe("9.877");
  });

  it("Describe's stamped summary keeps its Dashboard tiles ([[table-popup#The Pivot view]])", async () => {
    const input = new FrameInputNode({ frameText: source([{ name: "A", type: "number", cells: ["1", "2", "4"] }]) });
    const desc = new DescribeNode();
    frameFormatStore.set(desc.id, "mean", DEC3);
    const out = (await chain([input, desc])).frame as FrameValue;
    expect(col(out, "mean").format).toEqual(DEC3);
    expect(describeTilesOf(out)?.map((t) => t.name)).toEqual(["A"]);
  });

  it("a nearer node's own pick overrides the inherited one", async () => {
    const input = new FrameInputNode({
      frameText: source([{ name: "B", type: "number", cells: ["1.23456"] }]),
    });
    frameFormatStore.set(input.id, "B", DEC3);
    const idx = new AddIndexNode();
    frameFormatStore.set(idx.id, "B", DEC0);

    const b = col(await collected(await chain([input, idx])), "B");
    expect(b.format).toEqual(DEC0);
    expect(fmtCell(b.values[0], b.type, b.format)).toBe("1");
  });

  it("a lazy node's own pick rides its plan, so it reaches downstream too", async () => {
    const input = new FrameInputNode({ frameText: source([{ name: "B", type: "number", cells: ["1.23456", "0.5"] }]) });
    frameFormatStore.set(input.id, "B", DEC3);
    const sort = new SortFrameNode();
    sort.stringLiterals.column = "B";
    frameFormatStore.set(sort.id, "B", DEC0);
    const b = col(await collected(await chain([input, sort, new PickColumnsNode()])), "B");
    expect(b.values).toEqual([0.5, 1.23456]);
    expect(b.format).toEqual(DEC0);
  });

  it("an unstamped column keeps whatever arrived; a stamp never touches its siblings", async () => {
    const input = new FrameInputNode({
      frameText: source([
        { name: "A", type: "number", cells: ["1.5"] },
        { name: "B", type: "number", cells: ["2.5"] },
      ]),
    });
    frameFormatStore.set(input.id, "B", DEC3);
    const out = await collected(await chain([input, new SortFrameNode()]));
    expect(col(out, "A").format).toBeUndefined();
    expect(col(out, "B").format).toEqual(DEC3);
  });
});

describe("Get Column carries its column's format onto the list", () => {
  it("a number read keeps it, and a SUM of the list reads it on; a text read does not", async () => {
    const input = new FrameInputNode({ frameText: source([{ name: "Revenue", type: "number", cells: ["42000", "45500"] }]) });
    frameFormatStore.set(input.id, "Revenue", DEC0);
    const get = new GetColumnNode();
    get.stringLiterals.name = "Revenue";
    const sum = new AggregateNode({ op: "sum" });
    const editor = new GraphEditor<Schemes>();
    const engine = new DataflowEngine<Schemes>();
    editor.use(engine);
    for (const n of [input, get, sum]) await editor.addNode(n as Schemes["Node"]);
    await editor.addConnection(new GraphConnection(input, "frame", get, "frame") as Schemes["Connection"]);
    await editor.addConnection(new GraphConnection(get, "values", sum, "list") as Schemes["Connection"]);
    await engine.fetch(sum.id);
    expect(get.cachedFormat).toEqual(DEC0);
    const r = makeAnnotationResolver(editor as never);
    expect(r.outAnnotation(get.id, "values")).toMatchObject({ format: "decimal", decimalDigits: 0 });
    expect(r.outAnnotation(sum.id, "result")).toMatchObject({ format: "decimal", decimalDigits: 0 });
    get.setReadAs("text");
    engine.reset();
    await engine.fetch(get.id);
    expect(get.cachedFormat).toBeNull();
  });
});

describe("the Allocator seed's Headroom column", () => {
  const hd = seed.nodes.find((n) => n.id === "hd")!;

  it("carries the pick made on the Computed Column to the frame the Display receives", async () => {
    // The join's output the seed feeds `hd`: an Allocation and the price ceiling.
    const input = new FrameInputNode({
      frameText: source([
        { name: "Category", type: "string", cells: ["Car", "Other"] },
        { name: "Allocation", type: "number", cells: ["31250", "18750"] },
        { name: "Max", type: "number", cells: ["40000", "25000"] },
      ]),
    });
    const cc = new ComputedColumnNode(hd.init as ConstructorParameters<typeof ComputedColumnNode>[0]);
    cc.stringLiterals = { ...hd.stringLiterals } as Record<string, string>;
    frameFormatStore.set(cc.id, "Headroom", DEC3);

    const out = await collected(await chain([input, cc]));
    const headroom = col(out, "Headroom");
    expect(headroom.values).toEqual([8750, 6250]);
    expect(headroom.format).toEqual(DEC3);
    expect(fmtCell(headroom.values[0], headroom.type, headroom.format)).toBe("8,750.000");
  });
});

describe("a DERIVED column carries the format only where it carries the unit", () => {
  it("Add Index: the index column carries nothing, the existing ones keep theirs", async () => {
    const input = new FrameInputNode({
      frameText: source([{ name: "B", type: "number", cells: ["1.5", "2.5"] }]),
    });
    frameFormatStore.set(input.id, "B", DEC3);
    const idx = new AddIndexNode();
    const out = await collected(await chain([input, idx]));
    expect(col(out, "Index").format).toBeUndefined();
    expect(col(out, "B").format).toEqual(DEC3);
  });

  it("Computed Column: an APPENDED column inherits no format (it inherits no unit either)", async () => {
    const input = new FrameInputNode({
      frameText: source([{ name: "B", type: "number", cells: ["1.5", "2.5"] }]),
    });
    frameFormatStore.set(input.id, "B", DEC3);
    const cc = new ComputedColumnNode({ expr: "@B * 2" });
    cc.stringLiterals = { name: "Doubled", after: "" };
    const out = await collected(await chain([input, cc]));
    expect(col(out, "Doubled").format).toBeUndefined();
    expect(col(out, "B").format).toEqual(DEC3);
  });

});


describe("the format row's current value and hint", () => {
  it("no local pick + an inherited format: blank, and the hint names what flows in", () => {
    expect(columnFormatRow(undefined, DEC3)).toEqual({ value: "", hint: "← Decimal · 3 places" });
    expect(columnFormatRow(undefined, { format: "auto", unit: "none" }))
      .toEqual({ value: "", hint: "← Auto" });
    expect(columnFormatRow(undefined, { ...DEC3, decimalDigits: 1 }).hint).toBe("← Decimal · 1 place");
    expect(columnFormatRow(undefined, { ...DEC3, decimalMode: "sigfigs" }).hint).toBe("← Decimal · 3 sig figs");
  });

  it("a local pick reads as the picked style, with no hint", () => {
    expect(columnFormatRow(DEC0, DEC3)).toEqual({ value: "decimal" });
    expect(columnFormatRow({ format: "auto", unit: "none" }, DEC3)).toEqual({ value: "auto" });
  });

  // The gap: Custom was offered in every table popup with no pattern box to type into.
  it("a local Custom pick carries its pattern box, with the rendering default when none was typed", () => {
    expect(columnFormatRow({ format: "custom", unit: "none" }, undefined)).toEqual({ value: "custom", pattern: { text: "0.00", date: false } });
    expect(columnFormatRow({ format: "custom", unit: "none", customPattern: "#,##0.0" }, undefined).pattern).toEqual({ text: "#,##0.0", date: false });
    expect(columnFormatRow({ format: "date_custom", unit: "none" }, undefined, "date").pattern).toEqual({ text: "DD-MMM-YYYY", date: true });
    expect(columnFormatRow(DEC0, undefined).pattern).toBeUndefined();
    expect(columnFormatRow(undefined, { format: "custom", unit: "none", customPattern: "0.0" }).pattern).toBeUndefined();
  });

  it("an inherited Custom names its pattern in the hint", () => {
    expect(columnFormatRow(undefined, { format: "custom", unit: "none", customPattern: "0.0" }).hint).toBe("← Custom · 0.0");
    expect(columnFormatRow(undefined, { format: "date_custom", unit: "none", customPattern: "YYYY" }, "date").hint).toBe("← Custom · YYYY");
  });

  it("neither: blank and silent", () => {
    expect(columnFormatRow(undefined, undefined)).toEqual({ value: "" });
  });

  it("a logical/text column names its own axis", () => {
    expect(columnFormatRow(undefined, { format: "auto", unit: "none", logicalStyle: "yesno" }, "logical"))
      .toEqual({ value: "", hint: "← Yes / No" });
    expect(columnFormatRow({ format: "auto", unit: "none", textCase: "upper" }, undefined, "string"))
      .toEqual({ value: "upper" });
  });
});

describe("a stamped format is never serialized", () => {
  it("stays out of the frame text form both ways", async () => {
    const input = new FrameInputNode({
      frameText: source([{ name: "B", type: "number", cells: ["1.5"] }]),
    });
    frameFormatStore.set(input.id, "B", DEC3);
    const out = await collected(await chain([input, new SortFrameNode()]));
    expect(frameColumnsToInputText(out.columns)).not.toContain("format");
    expect(input.frameText).not.toContain("format");
  });
});

describe("describeAnnotation — the one shared inherit/column hint wording", () => {
  // The docked FC's inherit hint (FormatControllerNode.describeInheritedStyle) now
  // delegates here instead of re-implementing the wording, so this is the single guard
  // for both surfaces.
  it("dispatches by column type — string reads case, logical reads show-as, number reads format", () => {
    const ann: FormatAnnotation = {
      format: "decimal", unit: "none", decimalDigits: 0, decimalMode: "places",
      textCase: "upper", logicalStyle: "yesno",
    };
    const distinct = new Set([
      describeAnnotation(ann, "string"),
      describeAnnotation(ann, "logical"),
      describeAnnotation(ann, "number"),
    ]);
    expect(distinct.size, "each column type reads a different axis").toBe(3);
  });
});

// [[save-format#A save loses nothing quietly]]: a column's format follows the column through a rename in the Frame Input popup.
describe("frameFormatStore.rekey", () => {
  it("moves a renamed column's format to its new name", async () => {
    const input = new FrameInputNode({ frameText: source([{ name: "B", type: "number", cells: ["1.23456"] }]) });
    frameFormatStore.set(input.id, "B", DEC3);
    frameFormatStore.rekey(input.id, ["B"], ["Price"]);
    input.frameText = source([{ name: "Price", type: "number", cells: ["1.23456"] }]);
    expect(frameFormatStore.get(input.id, "B")).toBeUndefined();
    expect(col(await collected(await chain([input])), "Price").format).toEqual(DEC3);
  });

  it("drops a removed column's format, so a later column of that name starts plain", () => {
    frameFormatStore.set("n", "A", DEC0);
    frameFormatStore.set("n", "B", DEC3);
    frameFormatStore.rekey("n", ["A", "B"], ["A"]);
    expect(frameFormatStore.get("n", "B")).toBeUndefined();
    expect(frameFormatStore.get("n", "A")).toEqual(DEC0);
  });

  it("swaps formats when two columns swap names", () => {
    frameFormatStore.set("n", "A", DEC0);
    frameFormatStore.rekey("n", ["A", "B"], ["B", "A"]);
    expect(frameFormatStore.get("n", "B")).toEqual(DEC0);
    expect(frameFormatStore.get("n", "A")).toBeUndefined();
  });
});

describe("a grid writes a number column's unit in its cells", () => {
  it("in the column's own unit, under its format, and plain where the setting is off", async () => {
    const { cellUnitOf } = await import("../../src/graph/components/FrameDisplay");
    const { settingsStore } = await import("../../src/graph/settingsStore");
    const { columnUnitFromSpec } = await import("../../src/graph/unitColumn");
    const col = { name: "Cost", type: "number" as const, values: [-1234.5], unit: columnUnitFromSpec("usd")! };
    expect(fmtCell(-1234.5, "number", undefined, cellUnitOf(col))).toBe("-$1,234.5");
    expect(fmtCell(-1234.5, "number", { format: "decimal", unit: "none", decimalDigits: 0, decimalMode: "places" }, cellUnitOf(col))).toBe("-$1,235");
    const was = settingsStore.get("tablePopupCellUnits");
    settingsStore.set("tablePopupCellUnits", false);
    try {
      expect(fmtCell(-1234.5, "number", undefined, cellUnitOf(col))).toBe("-1234.5");
    } finally {
      settingsStore.set("tablePopupCellUnits", was);
    }
  });
});
