// [[C130]] rustCore, [[D99]] rustIsSpec, [[frame-verbs#join]]
// The cards whose verb reads whole frames at once (Join, Append, Bind Columns) or a ref's schema and columns (Table
// Size, Slicer, PIVOTBY), driven through data() over values and refs alike.
import { describe, it, expect } from "vitest";
import { readFrame, isFrameRef, type FrameRef } from "../../src/graph/frameBackend";
import { planned, planOf } from "./frameRefKit";
import { JoinNode, AppendNode, BindColumnsNode, PivotNode } from "../../src/graph/nodes/frame";
import { TableInfoNode } from "../../src/graph/nodes/matrix";
import { SlicerNode, ControlsNode, type ControlSpec } from "../../src/graph/nodes/control";
import { extractInit } from "../../src/graph/nodeInit";
import { parseListLiteral } from "../../src/graph/listLiterals";
import { solError } from "../../src/graph/errorValue";
import type { ControlsPayload } from "../../src/graph/chartValue";
import { makeCube, type FrameValue } from "../../src/graph/frame";
import { pivotLayoutOf } from "../../src/graph/pivotLayout";
import { joinNoteText } from "../../src/graph/components/JoinNote";
import { joinFrames } from "./coreVerbs";
import type { FrameColumn } from "../../src/graph/frame";
import type { JoinReport } from "../../src/graph/nodes/frame";
import type { JoinHow } from "../../src/graph/frameOps";

const sales: FrameValue = {
  __frame: true,
  columns: [
    { name: "Rep", type: "string", values: ["Ada", "Bo", "Ada", "Cy"] },
    { name: "Region", type: "string", values: ["N", "S", "N", "E"] },
    { name: "Amount", type: "number", values: [100, 50, 30, 200], unit: { dim: { length: 1 }, display: "km" } },
  ],
};
const reps: FrameValue = {
  __frame: true,
  columns: [
    { name: "Rep", type: "string", values: ["Ada", "Bo", "Di"] },
    { name: "Team", type: "string", values: ["Red", "Blue", "Gold"] },
  ],
};
const times: FrameValue = { __frame: true, columns: [{ name: "t", type: "number", values: [1, 5, 9] }, { name: "x", type: "number", values: [10, 50, 90] }] };
const marks: FrameValue = { __frame: true, columns: [{ name: "t", type: "number", values: [0, 4, 6] }, { name: "y", type: "string", values: ["a", "b", "c"] }] };
const mixed: FrameValue = {
  __frame: true,
  columns: [
    { name: "k", type: "string", values: ["b", "a", null, "b", "", "c", "A"] },
    { name: "n", type: "number", values: [3, 1, 2, 3, null, NaN, 10] },
    { name: "on", type: "logical", values: [true, false, true, null, true, false, true] },
  ],
};

const lazy = async (f: FrameValue): Promise<FrameRef> => planned(f, { kind: "distinct" });
const shown = async (v: unknown) => (isFrameRef(v) ? readFrame(v) : v) as Promise<FrameValue | null>;
const cols = (f: FrameValue | null) => f && Object.fromEntries(f.columns.map((c) => [c.name, c.values]));

describe("Join", () => {
  const join = async (init: ConstructorParameters<typeof JoinNode>[0], keys: Record<string, string>, inputs: Record<string, unknown[]>) => {
    const n = new JoinNode(init);
    Object.assign(n.stringLiterals, keys);
    // Typed names reach the body as a list, as the pass hands them over.
    const typed = Object.entries(keys).filter(([k]) => !(k in inputs)).map(([k, text]) => [k, [parseListLiteral(text, "strlist")]]);
    return (await n.data({ ...Object.fromEntries(typed), ...inputs })).frame;
  };

  it.each(["inner", "left", "right", "outer", "semi", "anti"] as const)("%s on values and refs", async (how) => {
    const want = cols(await shown(await join({ how }, { leftKey: "Rep" }, { left: [sales], right: [reps] })));
    expect(want).not.toBeNull();
    expect(cols(await shown(await join({ how }, { leftKey: " Rep ", rightKey: "" }, { left: [await lazy(sales)], right: [await lazy(reps)] })))).toEqual(want);
  });

  it("both keys blank match whole rows on the shared columns; as-of waits for a key; Cross needs none", async () => {
    // Rep is the one column both hold, so the whole-row anti is the rows whose Rep the right lacks.
    expect(cols(await shown(await join({ how: "anti" }, { leftKey: "  " }, { left: [sales], right: [reps] })))?.Rep).toEqual(["Cy"]);
    expect(cols(await shown(await join({ how: "semi" }, {}, { left: [sales], right: [reps] })))?.Rep).toEqual(["Ada", "Bo", "Ada"]);
    expect(await join({ how: "asof" }, {}, { left: [times], right: [marks] })).toBeNull();
    expect(cols(await shown(await join({ how: "cross" }, {}, { left: [times], right: [marks] })))?.t).toHaveLength(9);
  });

  it("a right key with the left blank names nothing to match it to", async () => {
    await expect(join({ how: "inner" }, { rightKey: "Rep" }, { left: [sales], right: [reps] })).rejects.toMatchObject({ code: "#VALUE!" });
  });

  it("a missing side or a wired blank key answers nothing", async () => {
    expect(await join({}, { leftKey: "Rep" }, { left: [sales] })).toBeNull();
    expect(await join({}, { leftKey: "Rep" }, { left: [sales], right: [null] })).toBeNull();
    expect(await join({}, {}, { left: [sales], right: [reps], leftKey: [null] })).toBeNull();
    expect(await join({}, { leftKey: "Rep" }, { left: [sales], right: [reps], rightKey: [null] })).toBeNull();
  });

  it("a wired key names the column", async () => {
    expect(cols(await shown(await join({ how: "semi" }, {}, { left: [sales], right: [reps], leftKey: ["Rep"], rightKey: ["Rep"] })))?.Rep).toEqual(["Ada", "Bo", "Ada"]);
  });

  it("Tolerance is read only by as-of", async () => {
    expect(await join({ how: "asof" }, { leftKey: "t" }, { left: [times], right: [marks], tolerance: [null] })).toBeNull();
    expect(await join({ how: "inner" }, { leftKey: "t" }, { left: [times], right: [marks], tolerance: [null] })).not.toBeNull();
    for (const asofDirection of ["backward", "forward", "nearest"] as const) {
      const all = cols(await shown(await join({ how: "asof", asofDirection }, { leftKey: "t" }, { left: [times], right: [marks] })));
      const near = cols(await shown(await join({ how: "asof", asofDirection }, { leftKey: "t" }, { left: [times], right: [marks], tolerance: [1] })));
      expect(all?.y).toHaveLength(3);
      expect(near?.y).toHaveLength(3);
    }
  });

  it("a join the backend refuses answers its error", async () => {
    const out = await join({}, { leftKey: "Nope" }, { left: [sales], right: [reps] });
    expect((out as { code?: string }).code).toBe("#REF!");
    const typed = await join({}, { leftKey: "Rep", rightKey: "Amount" }, { left: [reps], right: [sales] });
    expect((typed as { code?: string }).code).toBe("#TYPE!");
  });

  it("several keys match a row where every one does, typed or wired", async () => {
    const plan: FrameValue = {
      __frame: true,
      columns: [
        { name: "Region", type: "string", values: ["N", "S", "N"] },
        { name: "Who", type: "string", values: ["Ada", "Bo", "Zed"] },
        { name: "Goal", type: "number", values: [7, 8, 9] },
      ],
    };
    const typed = await shown(await join({ how: "left" }, { leftKey: "Rep, Region", rightKey: "Who, Region" }, { left: [sales], right: [plan] }));
    expect(cols(typed)).toMatchObject({ Rep: ["Ada", "Bo", "Ada", "Cy"], Goal: [7, 8, 7, null] });
    expect(Object.keys(cols(typed)!)).toEqual(["Rep", "Region", "Amount", "Goal"]);
    const wired = await join({ how: "left" }, {}, { left: [sales], right: [plan], leftKey: [["Rep", "Region"]], rightKey: [["Who", "Region"]] });
    expect(cols(await shown(wired))).toEqual(cols(typed));
    const short = await join({}, { leftKey: "Rep, Region", rightKey: "Who" }, { left: [sales], right: [plan] });
    expect((short as { code?: string }).code).toBe("#VALUE!");
  });

  it("a key that isn't text fails the card", async () => {
    await expect(join({}, {}, { left: [sales], right: [reps], leftKey: [3] })).rejects.toThrow();
    await expect(join({}, { leftKey: "Rep" }, { left: [sales], right: [reps], rightKey: [true] })).rejects.toThrow();
  });
});

describe.each([["Append", AppendNode], ["Bind Columns", BindColumnsNode]] as const)("%s", (_name, Card) => {
  const run = async (inputs: Record<string, unknown[]>, keys?: string[]) => (await new Card({ valueKeys: keys }).data(inputs)).frame;

  it("nothing wired answers nothing", async () => {
    expect(await run({})).toBeNull();
    expect(await run({ f0: [null], f1: [] })).toBeNull();
  });

  it("one frame passes through: a value as itself, a ref as a plan on it", async () => {
    expect(await run({ f1: [sales] })).toBe(sales);
    const ref = await lazy(reps);
    const out = await run({ f0: [ref] });
    expect(planOf(out)).toEqual(["distinct", "drop"]);
    expect(cols(await shown(out))).toEqual(cols(reps));
  });

  it("frames combine in socket order, an unwired socket skipped", async () => {
    const out = await run({ f0: [times], f2: [await lazy(marks)] }, ["f0", "f1", "f2"]);
    expect(cols(await shown(out))).not.toBeNull();
    const flipped = await run({ f2: [times], f0: [marks] }, ["f0", "f1", "f2"]);
    expect(cols(await shown(flipped))).not.toEqual(cols(await shown(out)));
  });

  it("three frames, values and refs", async () => {
    const out = await run({ f0: [sales], f1: [await lazy(sales)], f2: [sales] }, ["f0", "f1", "f2"]);
    expect((await shown(out))?.columns.length).toBeGreaterThan(0);
  });
});

describe("Join's report", () => {
  const strings = (name: string, values: (string | null)[]): FrameColumn => ({ name, type: "string", values });
  const numbers = (name: string, values: (number | null)[], display?: string): FrameColumn =>
    ({ name, type: "number", values, ...(display && { unit: { dim: { length: 1 }, display } }) });
  const table = (...columns: FrameColumn[]): FrameValue => ({ __frame: true, columns });

  const orders = table(strings("Customer", ["Ann", "Bo", "Cy", "ann"]), numbers("Order", [1, 2, 3, 4]));
  const customers = table(strings("Customer", ["Ann", "Ann", "Bo", "Di"]), numbers("Row", [1, 2, 3, 4]));
  const keepsLeft = {
    unmatched: 2,
    repeated: 1,
    groups: [
      { reason: "missing", column: "Customer", rows: 2, items: [{ text: "Cy", rows: 1 }, { text: "ann", rows: 1, twin: "Ann" }], more: 0 },
      { reason: "repeated", rows: 1, items: [{ text: "Ann", rows: 1, matches: 2 }], more: 0 },
    ],
  };
  const di = { unmatched: 1, repeated: 0, groups: [{ reason: "missing", column: "Customer", rows: 1, items: [{ text: "Di", rows: 1 }], more: 0 }] };

  const run = (n: JoinNode, keys: string[], left: FrameValue | null, right: FrameValue | null, more: Record<string, unknown[]> = {}) =>
    n.data({ left: [left], right: [right], ...(keys.length > 0 && { leftKey: [keys] }), ...more } as Parameters<JoinNode["data"]>[0]);
  const report = (init: ConstructorParameters<typeof JoinNode>[0], keys: string[], left: FrameValue, right: FrameValue, more?: Record<string, unknown[]>) => {
    const n = new JoinNode(init);
    run(n, keys, left, right, more);
    return n.cachedReport;
  };

  it.each<[JoinHow, JoinReport | null]>([
    ["left", { left: keepsLeft, right: null } as JoinReport],
    ["inner", { left: keepsLeft, right: di } as JoinReport],
    ["outer", { left: keepsLeft, right: di } as JoinReport],
    ["right", { left: null, right: di } as JoinReport],
    ["semi", null],
    ["anti", null],
    ["cross", null],
  ])("%s counts the sides whose rows it keeps, and changes no answer", async (how, want) => {
    const n = new JoinNode({ how });
    const out = await shown(run(n, ["Customer"], orders, customers).frame);
    expect(n.cachedReport).toEqual(want);
    expect(out).toEqual(joinFrames(orders, customers, { leftKeys: ["Customer"], rightKeys: ["Customer"], how }));
  });

  it("a right join tells the right rows it repeats", () => {
    expect(report({ how: "right" }, ["Customer"], customers, orders)).toEqual({ left: null, right: keepsLeft });
  });

  it("an error or an unwired side clears the last report", () => {
    const n = new JoinNode({ how: "left" });
    const good = () => { run(n, ["Customer"], orders, customers); expect(n.cachedReport).not.toBeNull(); };
    good();
    run(n, ["Nope"], orders, customers);
    expect(n.cachedReport).toBeNull();
    good();
    expect(() => run(n, [], orders, customers, { rightKey: [["Customer"]] })).toThrow();
    expect(n.cachedReport).toBeNull();
    good();
    n.data({ left: [orders], leftKey: [["Customer"]] } as Parameters<JoinNode["data"]>[0]);
    expect(n.cachedReport).toBeNull();
    good();
    run(n, ["Customer"], null, customers);
    expect(n.cachedReport).toBeNull();
  });

  it("with two keys, each row is told once, by the first reason that holds", () => {
    const left = table(strings("Region", ["East", "North", "West", "East"]), strings("Month", ["Jan", "Jan", "Feb", null]));
    const right = table(strings("Region", ["East", "East", "West", "East"]), strings("Month", ["Jan", "Jan", "Jan", "Feb"]));
    expect(report({ how: "left" }, ["Region", "Month"], left, right)).toEqual({
      left: {
        unmatched: 3,
        repeated: 1,
        groups: [
          { reason: "blank", column: "Month", rows: 1, items: [{ text: "East", rows: 1 }], more: 0 },
          { reason: "missing", column: "Region", rows: 1, items: [{ text: "North", rows: 1 }], more: 0 },
          { reason: "apart", rows: 1, items: [{ text: "West, Feb", rows: 1 }], more: 0 },
          { reason: "repeated", rows: 1, items: [{ text: "East, Jan", rows: 1, matches: 2 }], more: 0 },
        ],
      },
      right: null,
    });
  });

  it("a blank only key has nothing to list, and blanks match when whole rows do", () => {
    const [left, right] = [table(strings("k", ["a", null, null])), table(strings("k", ["a", null]))];
    expect(report({ how: "left" }, ["k"], left, right)?.left).toEqual({
      unmatched: 2, repeated: 0, groups: [{ reason: "blank", column: "k", rows: 2, items: [], more: 0 }],
    });
    expect(report({ how: "left" }, [], left, right)?.left).toEqual({ unmatched: 0, repeated: 0, groups: [] });
    expect(report({ how: "left" }, [], left, table(strings("k", ["a"])))?.left?.groups).toEqual([
      { reason: "missing", column: "k", rows: 2, items: [{ text: "(blank)", rows: 2 }], more: 0 },
    ]);
  });

  it("an as-of row past the tolerance is far, with no column at fault", () => {
    const [left, right] = [table(numbers("t", [0, 2, 9])), table(numbers("t", [1]))];
    expect(report({ how: "asof" }, ["t"], left, right, { tolerance: [3] })).toEqual({
      left: { unmatched: 2, repeated: 0, groups: [{ reason: "far", rows: 2, items: [{ text: "0", rows: 1 }, { text: "9", rows: 1 }], more: 0 }] },
      right: null,
    });
  });

  it("lists the 8 commonest values and counts the rest", () => {
    const left = table(strings("k", [..."abcdefghij", "j", "j", "i"]));
    const group = report({ how: "left" }, ["k"], left, table(strings("k", ["z"])))?.left?.groups[0];
    expect(group?.items.map((i) => [i.text, i.rows])).toEqual([["j", 3], ["i", 2], ...[..."abcdef"].map((k) => [k, 1])]);
    expect(group).toMatchObject({ rows: 13, more: 2 });
  });

  it("a twin differs in capitals or outer spaces, and a right key shows in the left key's unit", () => {
    const names = report({ how: "left" }, ["k"], table(strings("k", ["ZOË", "Bo"])), table(strings("k", [" zoë ", "Bob"])));
    expect(names?.left?.groups[0].items).toEqual([{ text: "ZOË", rows: 1, twin: " zoë " }, { text: "Bo", rows: 1 }]);
    const lengths = report({ how: "right" }, ["d"], table(numbers("d", [2], "km")), table(numbers("d", [2000, 5000], "m")));
    expect(lengths?.right?.groups[0].items).toEqual([{ text: "5", rows: 1 }]);
  });

  it("the note sums both sides and leaves out a zero", () => {
    const side = (unmatched: number, repeated: number) => ({ unmatched, repeated, groups: [] });
    expect(joinNoteText({ left: side(2, 1), right: side(3, 0) })).toBe("5 unmatched, 1 repeated");
    expect(joinNoteText({ left: null, right: side(1, 4) })).toBe("1 unmatched, 4 repeated");
    expect(joinNoteText({ left: side(0, 2), right: null })).toBe("2 repeated");
    expect(joinNoteText({ left: side(0, 0), right: side(0, 0) })).toBe("");
  });
});

describe("Table Size", () => {
  const size = async (v: unknown, wired = true) => {
    const n = new TableInfoNode();
    const out = await n.data(wired ? { matrix: [v] } : {});
    return [out.rows, out.cols, n.cachedRows, n.cachedCols];
  };

  it("counts a frame, held or lazy, without its cells", async () => {
    expect(await size(sales)).toEqual([4, 3, 4, 3]);
    expect(await size(await lazy(sales))).toEqual([4, 3, 4, 3]);
    expect(await size({ __frame: true, columns: [] })).toEqual([0, 0, 0, 0]);
    expect(await size(await lazy({ __frame: true, columns: [{ name: "a", type: "number", values: [] }] }))).toEqual([0, 1, 0, 1]);
    expect(await size({ ...sales, __totalRows: 900 })).toEqual([900, 3, 900, 3]);
  });

  it("counts a table, a list and a value", async () => {
    expect(await size([[1, 2, 3], [4, 5, 6]])).toEqual([2, 3, 2, 3]);
    expect(await size(["a", "b"])).toEqual([1, 2, 1, 2]);
    expect(await size(7)).toEqual([1, 1, 1, 1]);
    expect(await size([])).toEqual([0, 0, 0, 0]);
    expect((await size(null)).slice(0, 2)).toEqual([null, null]);
    expect((await size(undefined, false)).slice(0, 2)).toEqual([null, null]);
  });

  it("a ref whose plan fails answers its error", async () => {
    const bad = planned(sales, { kind: "select", columns: ["Nope"] });
    const [rows, colsOut, cr, cc] = await size(bad);
    expect((rows as { code?: string }).code).toBe("#REF!");
    expect(colsOut).toEqual(rows);
    expect([cr, cc]).toEqual([null, null]);
  });
});

describe("Controls", () => {
  const run = async (f: unknown, controlList: ControlSpec[], extra: Record<string, unknown[]> = {}) => {
    const n = new ControlsNode({ controlList });
    const out = (await n.data({ data: [f], ...extra })) as Record<string, unknown>;
    return { n, out, data: await shown(out.data), rows: (out.controls as { payload: ControlsPayload }).payload.rows };
  };

  it.each([false, true])("narrows by every filter together: picks within one are either, search is any text column (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(sales) : sales;
    const both = await run(src, [
      { id: 0, kind: "filter", style: "pills", column: "Rep", multi: true, picked: ["Ada", "Cy"] },
      { id: 1, kind: "filter", style: "dropdown", column: "Region", picked: ["N"] },
    ]);
    expect(cols(both.data)?.Rep).toEqual(["Ada", "Ada"]);
    // Each filter lists its column's values from the whole table, not what the others left.
    expect(both.rows[0]).toMatchObject({ label: "Rep", options: ["Ada", "Bo", "Cy"], picked: ["Ada", "Cy"] });
    const search = await run(src, [{ id: 0, kind: "filter", style: "search", query: "b" }]);
    expect(cols(search.data)?.Rep).toEqual(["Bo"]);
    expect(search.rows[0].label).toBe("Search");
    const none = await run(src, [{ id: 0, kind: "filter", style: "pills", column: "Rep" }]);
    expect(cols(none.data)?.Rep).toEqual(["Ada", "Bo", "Ada", "Cy"]);
  });

  it.each([false, true])("a range keeps the rows between its ends, each kept and either open (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(sales) : sales;
    const both = await run(src, [{ id: 0, kind: "filter", style: "range", column: "Amount", from: 50, to: 100 }]);
    expect(cols(both.data)?.Rep).toEqual(["Ada", "Bo"]);
    expect(both.rows[0]).toMatchObject({ style: "range", type: "number", bounds: [30, 200], from: 50, to: 100 });
    const open = await run(src, [{ id: 0, kind: "filter", style: "range", column: "Amount", from: 100 }]);
    expect(cols(open.data)?.Rep).toEqual(["Ada", "Cy"]);
    const none = await run(src, [{ id: 0, kind: "filter", style: "range", column: "Amount" }]);
    expect(cols(none.data)?.Rep).toEqual(["Ada", "Bo", "Ada", "Cy"]);
  });

  it.each([false, true])("a range with an end on a text column is refused, naming the column and what it holds (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(sales) : sales;
    const r = await run(src, [{ id: 0, kind: "filter", style: "range", column: "Rep", to: 5 }]);
    expect(r.data).toMatchObject({ __solError: true, code: "#TYPE!" });
    expect(String((r.data as { message?: string }).message)).toMatch(/"Rep" holds text/);
    const open = await run(src, [{ id: 0, kind: "filter", style: "range", column: "Rep" }]);
    expect(cols(open.data)?.Rep).toEqual(["Ada", "Bo", "Ada", "Cy"]);
  });

  it.each([false, true])("a range over a logical column reads it as 0 and 1 (lazy %s)", async (isLazy) => {
    const f: FrameValue = { __frame: true, columns: [
      { name: "Site", type: "string", values: ["a", "b", "c"] },
      { name: "Open", type: "logical", values: [true, false, true] },
    ] };
    const r = await run(isLazy ? await lazy(f) : f, [{ id: 0, kind: "filter", style: "range", column: "Open", from: 1 }]);
    expect(cols(r.data)?.Site).toEqual(["a", "c"]);
  });

  it.each([false, true])("a pick its column no longer holds still narrows, and the panel is told of it (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(sales) : sales;
    const only = await run(src, [{ id: 0, kind: "filter", style: "pills", column: "Region", picked: ["Central"] }]);
    expect(cols(only.data)?.Rep).toEqual([]);
    expect(only.rows[0]).toMatchObject({ picked: [], missing: ["Central"] });
    const both = await run(src, [{ id: 0, kind: "filter", style: "pills", column: "Rep", multi: true, picked: ["Zed", "Bo"] }]);
    expect(cols(both.data)?.Rep).toEqual(["Bo"]);
    expect(both.rows[0]).toMatchObject({ picked: ["Bo"], missing: ["Zed"] });
  });

  it("a date range compares dates", async () => {
    const days: FrameValue = { __frame: true, columns: [
      { name: "Site", type: "string", values: ["a", "b", "c"] },
      { name: "Opening", type: "date", values: [46000, 46100, 46200] },
    ] };
    const r = await run(days, [{ id: 0, kind: "filter", style: "range", column: "Opening", from: 46050, to: 46200 }]);
    expect(cols(r.data)?.Site).toEqual(["b", "c"]);
  });

  it("hands each filter its column's format and unit, so its options read as the column's cells do", async () => {
    const priced: FrameValue = { __frame: true, columns: [
      { name: "Cost", type: "number", values: [1234.5, 99], unit: { dim: { length: 1 }, display: "km" }, format: { format: "number", decimals: 1 } as never },
      { name: "Rep", type: "string", values: ["Ada", "Bo"] },
    ] };
    const r = await run(priced, [
      { id: 0, kind: "filter", style: "pills", column: "Cost" },
      { id: 1, kind: "filter", style: "range", column: "Cost" },
      { id: 2, kind: "filter", style: "pills", column: "Rep" },
    ]);
    expect(r.rows[0]).toMatchObject({ format: { format: "number", decimals: 1 }, unit: { display: "km" } });
    expect(r.rows[1]).toMatchObject({ format: { format: "number", decimals: 1 }, unit: { display: "km" } });
    expect(r.rows[2].format).toBeUndefined();
  });

  it.each([false, true])("a pill or dropdown pick on a date column keeps that date's rows (lazy %s)", async (isLazy) => {
    const days: FrameValue = { __frame: true, columns: [
      { name: "Site", type: "string", values: ["a", "b", "c"] },
      { name: "Opening", type: "date", values: [46000, 46100, 46000] },
    ] };
    const src = isLazy ? await lazy(days) : days;
    for (const style of ["pills", "dropdown"] as const) {
      const r = await run(src, [{ id: 0, kind: "filter", style, column: "Opening", picked: [46000] }]);
      expect(cols(r.data)?.Site, style).toEqual(["a", "c"]);
    }
  });

  it("refuses a filter on a column the data lacks, naming the control", async () => {
    const r = await run(sales, [{ id: 0, kind: "filter", style: "pills", column: "rep", picked: ["Ada"] }]);
    expect(r.data).toMatchObject({ __solError: true, code: "#REF!" });
    expect(String((r.data as { message?: string }).message)).toMatch(/Rep/);
  });

  it("hands on the picked option, the first while none is, and its own sockets follow the list", async () => {
    const n = new ControlsNode();
    const c = n.addControl("pick");
    expect(Object.keys(n.inputs)).toContain(`options${c.id}`);
    n.controlList = n.controlList.map((x) => ({ ...x, label: "Show" }));
    n.relabel(n.controlList[0]);
    expect(n.outputs[`pick${c.id}`]?.label).toBe("Show");
    const first = (await n.data({ [`options${c.id}`]: [[10, 20, 50]] })) as Record<string, unknown>;
    expect(first[`pick${c.id}`]).toBe(10);
    n.controlList = n.controlList.map((x) => ({ ...x, picked: [50] }));
    expect(((await n.data({ [`options${c.id}`]: [[10, 20, 50]] })) as Record<string, unknown>)[`pick${c.id}`]).toBe(50);
    // A pick no longer offered falls back to the first.
    expect(((await n.data({ [`options${c.id}`]: [[10, 20]] })) as Record<string, unknown>)[`pick${c.id}`]).toBe(10);
    n.removeControl(c.id);
    expect(Object.keys(n.inputs)).not.toContain(`options${c.id}`);
    expect(Object.keys(n.outputs)).not.toContain(`pick${c.id}`);
  });

  // [[controls#Filters]]: an error is nothing to pick.
  it.each([false, true])("offers no error as an option and says how many there are (lazy %s)", async (isLazy) => {
    const bad = () => solError("#VALUE!", "no"), other = solError("#N/A", "none");
    const table = async (values: unknown[]) => {
      const f = { __frame: true, columns: [{ name: "Rep", type: "string", values }, { name: "N", type: "number", values: values.map((_, i) => i) }] } as FrameValue;
      return isLazy ? planned(f, { kind: "head", n: 1000 }) : f;
    };
    const mixed = ["Bo", bad(), "Ada", null, "Bo", bad(), "Ada", other];
    for (const [values, options, errors] of [[Array.from({ length: 50 }, bad), [], { count: 50, code: "#VALUE!" }], [mixed, ["Ada", "Bo"], { count: 3, code: "#VALUE!" }], [["Bo", "Ada"], ["Ada", "Bo"], undefined]] as const) {
      for (const style of ["pills", "dropdown"] as const) {
        const { rows, data } = await run(await table([...values]), [{ id: 0, kind: "filter", style, column: "Rep" }]);
        expect(rows[0].options, style).toEqual(options);
        expect((rows[0] as { errors?: unknown }).errors, style).toEqual(errors);
        // All passes the rows whose value is an error too.
        expect(cols(data)?.N, style).toEqual(values.map((_, i) => i));
      }
      const slicer = new SlicerNode({ selectedColumn: "Rep" });
      const { result } = await slicer.data({ frame: [await table([...values])] }) as { result: unknown };
      expect(slicer.cachedUniqueValues).toEqual(options);
      expect(cols(await shown(result))?.N).toEqual(values.map((_, i) => i));
    }
  });

  it("a pick over errors and values offers the values by their own labels; over errors alone it outputs the first", async () => {
    const [first, second] = [solError("#VALUE!", "one"), solError("#N/A", "two")];
    const pick = async (options: unknown, picked: unknown[] = []) => {
      const n = new ControlsNode({ controlList: [{ id: 0, kind: "pick", style: "pills", label: "Show", picked }] as ControlSpec[] });
      const out = (await n.data({ options0: [options] })) as Record<string, unknown>;
      return { pick: out.pick0, row: (out.controls as { payload: ControlsPayload }).payload.rows[0] as unknown as Record<string, unknown> };
    };
    const table = (labels: string[], values: unknown[]) => ({ __frame: true, columns: [{ name: "Label", type: "string", values: labels }, { name: "N", type: "number", values }] });
    const some = table(["Bad", "Ten", "Blank", "Worse", "Twenty"], [first, 10, null, second, 20]);
    const at = await pick(some, [20]);
    expect(at.pick).toBe(20);
    expect(at.row).toMatchObject({ options: [10, 20], labels: ["Ten", "Twenty"], picked: [20], errors: { count: 2, code: "#VALUE!" } });
    expect((await pick(some)).pick).toBe(10);
    for (const options of [table(["Bad", "Worse"], [first, second]), [first, second]]) {
      const none = await pick(options);
      expect(none.pick).toMatchObject({ code: "#VALUE!", message: "one" });
      expect(none.row).toMatchObject({ options: [], picked: [], errors: { count: 2, code: "#VALUE!" } });
    }
  });

  it("a pick's options may be a table whose first column names what the second hands on", async () => {
    const n = new ControlsNode({ controlList: [{ id: 0, kind: "pick", style: "pills", label: "Show", picked: [1000] }] });
    const labeled: FrameValue = { __frame: true, columns: [
      { name: "Label", type: "string", values: ["Top 10", "Top 20", "All"] },
      { name: "N", type: "number", values: [10, 20, 1000] },
    ] };
    const out = (await n.data({ options0: [labeled] })) as Record<string, unknown>;
    expect(out.pick0).toBe(1000);
    expect((out.controls as { payload: ControlsPayload }).payload.rows[0]).toMatchObject({ labels: ["Top 10", "Top 20", "All"], options: [10, 20, 1000] });
    // A list stays a list of options, never a one-row table.
    const listed = (await n.data({ options0: [["a", "b"]] })) as Record<string, unknown>;
    expect((listed.controls as { payload: ControlsPayload }).payload.rows[0].options).toEqual(["a", "b"]);
  });

  it("saves its controls with their picks, and loads them back with a pick's sockets", () => {
    const n = new ControlsNode({ controlList: [
      { id: 0, kind: "filter", style: "pills", column: "Rep", picked: ["Ada"] },
      { id: 3, kind: "pick", style: "dropdown", label: "Show" },
    ] });
    const init = extractInit(n) as { controlList: ControlSpec[] };
    expect(init.controlList).toEqual(n.controlList);
    expect(init.controlList[0].picked).not.toBe(n.controlList[0].picked);
    const back = new ControlsNode(init);
    expect(Object.keys(back.inputs)).toEqual(["data", "numbers", "options3"]);
    expect(Object.keys(back.outputs)).toEqual(["data", "controls", "values", "pick3"]);
  });

  it.each([false, true])("narrows each table beside Data by the filters whose column it has, the rest whole (lazy %s)", async (isLazy) => {
    const n = new ControlsNode({ controlList: [
      { id: 0, kind: "filter", style: "pills", column: "Rep", multi: true, picked: ["Ada", "Di"] },
      { id: 1, kind: "filter", style: "pills", column: "Region", picked: ["N"] },
    ] });
    const key = n.addValueInput();
    expect(key).toBe("data1");
    expect(n.outputs.data1?.label).toBe("Filtered 2");
    const [a, b] = isLazy ? [await lazy(sales), await lazy(reps)] : [sales, reps];
    const out = (await n.data({ data: [a], data1: [b] })) as Record<string, unknown>;
    expect(cols(await shown(out.data))?.Rep).toEqual(["Ada", "Ada"]);
    // Reps has Rep but no Region: the Rep pick narrows it, the Region pick leaves it be.
    expect(cols(await shown(out.data1))?.Rep).toEqual(["Ada", "Di"]);
    // The pills offer every table's values.
    const rows = (out.controls as { payload: ControlsPayload }).payload.rows;
    expect(rows[0].options).toEqual(["Ada", "Bo", "Cy", "Di"]);
    expect(rows[0].picked).toEqual(["Ada", "Di"]);
  });

  it("refuses a column no table has, a search reads each table's own text columns, and a table comes and goes with its Filtered", async () => {
    const n = new ControlsNode({ controlList: [{ id: 0, kind: "filter", style: "pills", column: "Team", picked: ["Red"] }] });
    n.addValueInput();
    const out = (await n.data({ data: [sales], data1: [reps] })) as Record<string, unknown>;
    expect(cols(await shown(out.data))?.Rep).toEqual(["Ada", "Bo", "Ada", "Cy"]);
    expect(cols(await shown(out.data1))?.Rep).toEqual(["Ada"]);
    n.controlList = [{ id: 0, kind: "filter", style: "pills", column: "Nope", picked: ["x"] }];
    const bad = (await n.data({ data: [sales], data1: [reps] })) as Record<string, unknown>;
    expect(bad.data).toMatchObject({ code: "#REF!" });
    expect(bad.data1).toMatchObject({ code: "#REF!" });
    n.controlList = [{ id: 0, kind: "filter", style: "search", query: "gold" }];
    const searched = (await n.data({ data: [sales], data1: [reps] })) as Record<string, unknown>;
    expect(cols(await shown(searched.data))?.Rep).toEqual([]);
    expect(cols(await shown(searched.data1))?.Rep).toEqual(["Di"]);
    const back = new ControlsNode(extractInit(n) as never);
    expect(Object.keys(back.outputs)).toEqual(["data", "data1", "controls", "values"]);
    back.removeValueInput("data1");
    expect(Object.keys(back.inputs)).toEqual(["data", "numbers"]);
    expect(Object.keys(back.outputs)).toEqual(["data", "controls", "values"]);
  });

  describe("numbers", () => {
    const usd = { dim: { usd: 1 }, display: "usd" };
    const budget = {
      __frame: true,
      columns: [
        { name: "Item", type: "string", values: ["Rent", "Food", "Fun"] },
        { name: "Monthly", type: "number", values: [1450, 600, null], unit: usd },
        { name: "Paid by", type: "string", values: ["Ann", "Bo", "Ann"] },
      ],
    } as unknown as FrameValue;
    const at = async (n: ControlsNode, f: unknown) => {
      const out = (await n.data(f === undefined ? {} : { numbers: [f] })) as Record<string, unknown>;
      return { out, values: await shown(out.values), payload: (out.controls as { payload: ControlsPayload }).payload };
    };

    it.each([false, true])("a row each, and the same table back with what was moved (lazy %s)", async (isLazy) => {
      const src = isLazy ? await lazy(budget) : budget;
      const n = new ControlsNode();
      const still = await at(n, src);
      expect(cols(still.values)).toEqual({ Item: ["Rent", "Food", "Fun"], Monthly: [1450, 600, null], "Paid by": ["Ann", "Bo", "Ann"] });
      expect(still.payload.rows.map((r) => [r.id, r.label, r.value, r.min, r.max, r.moved])).toEqual([
        ["row:Rent", "Rent", 1450, 0, 5000, false], ["row:Food", "Food", 600, 0, 2000, false], ["row:Fun", "Fun", null, 0, 100, false],
      ]);
      n.setNumber("row:Rent", { value: 1300 });
      const moved = await at(n, src);
      expect(cols(moved.values)?.Monthly).toEqual([1300, 600, null]);
      expect((moved.values as FrameValue).columns[1].unit).toEqual(usd);
      // The range stays where the table's value put it.
      expect(moved.payload.rows[0]).toMatchObject({ value: 1300, max: 5000, moved: true, style: "slider" });
    });

    it("an untouched row follows its table, a moved one keeps its number through a sort, and a reset goes back", async () => {
      const n = new ControlsNode();
      n.setNumber("row:Rent", { value: 1300 });
      const sorted = { ...budget, columns: [
        { name: "Item", type: "string", values: ["Food", "Rent"] }, { name: "Monthly", type: "number", values: [650, 1500] },
      ] } as FrameValue;
      expect(cols((await at(n, sorted)).values)?.Monthly).toEqual([650, 1300]);
      n.resetNumbers();
      expect(n.controlList).toEqual([]);
      expect(cols((await at(n, sorted)).values)?.Monthly).toEqual([650, 1500]);
    });

    it("the popup's range holds, a typed number past an unset range widens it, and a dial outlives a reset", async () => {
      const n = new ControlsNode();
      n.setNumber("row:Rent", { style: "dial", min: 1000, max: 2000, step: 25, value: 1800 });
      n.setNumber("row:Food", { value: 9000 });
      const { payload } = await at(n, budget);
      expect(payload.rows[0]).toMatchObject({ style: "dial", min: 1000, max: 2000, step: 25 });
      expect(payload.rows[1]).toMatchObject({ value: 9000, max: 10000 });
      n.resetNumbers();
      expect(n.controlList).toHaveLength(1);
      expect((await at(n, budget)).payload.rows[0]).toMatchObject({ value: 1450, style: "dial", moved: false });
    });

    it("one added by hand has its own output, and they are the table when none is connected", async () => {
      const n = new ControlsNode();
      const c = n.addControl("number");
      n.controlList = n.controlList.map((x) => ({ ...x, label: "Growth" }));
      n.relabel(n.controlList[0]);
      n.setNumber(c.id, { value: 12 });
      expect(n.outputs[`number${c.id}`]?.label).toBe("Growth");
      const alone = await at(n, undefined);
      expect(alone.out[`number${c.id}`]).toBe(12);
      expect(cols(alone.values)).toEqual({ Name: ["Growth"], Value: [12] });
      const both = await at(n, budget);
      expect(both.out[`number${c.id}`]).toBe(12);
      expect(cols(both.values)?.Item).toEqual(["Rent", "Food", "Fun"]);
      expect(both.payload.rows.map((r) => r.label)).toEqual(["Growth", "Rent", "Food", "Fun"]);
      const back = new ControlsNode(extractInit(n) as never);
      expect(Object.keys(back.outputs)).toContain(`number${c.id}`);
      back.removeControl(c.id);
      expect(Object.keys(back.outputs)).not.toContain(`number${c.id}`);
      expect((await at(new ControlsNode(), undefined)).values).toBeNull();
    });

    it("says what it can't read, and the filters go on without it", async () => {
      const make = (names: unknown[], values: unknown[], type = "number") =>
        ({ __frame: true, columns: [{ name: "N", type: "string", values: names }, { name: "V", type, values }] }) as unknown as FrameValue;
      for (const [f, says] of [
        [make(["a", "a"], [1, 2]), /named "a"/],
        [make(["a", null], [1, 2]), /Row 2 .* no name/],
        [make(["a"], ["x"], "string"), /numbers/],
        [{ __frame: true, columns: [{ name: "V", type: "number", values: [1] }] }, /a name and its number/],
        [make(Array.from({ length: 201 }, (_, i) => `n${i}`), Array(201).fill(1)), /201 rows/],
      ] as const) {
        const r = await at(new ControlsNode(), f);
        expect(r.values).toMatchObject({ __solError: true, message: expect.stringMatching(says) });
        expect(r.payload.numbersError).toMatch(says);
        expect(r.payload.rows).toEqual([]);
      }
      // A row blank all through is a gap in the table, not a control.
      const gap = await at(new ControlsNode(), make(["a", null, "b"], [1, null, 2]));
      expect(gap.payload.rows.map((r) => r.label)).toEqual(["a", "b"]);
      expect(cols(gap.values)?.V).toEqual([1, null, 2]);
    });
  });
});

describe("Slicer", () => {
  const slice = async (f: unknown, init: ConstructorParameters<typeof SlicerNode>[0] = {}) => {
    const n = new SlicerNode(init);
    const out = await n.data({ frame: [f] });
    return { n, out: await shown(out.result) };
  };

  it.each([false, true])("a pick on a date column keeps that date's rows (lazy %s)", async (isLazy) => {
    const days: FrameValue = { __frame: true, columns: [
      { name: "Site", type: "string", values: ["a", "b", "c"] },
      { name: "Opening", type: "date", values: [46000, 46100, 46000] },
    ] };
    const r = await slice(isLazy ? await lazy(days) : days, { selectedColumn: "Opening", selectedValues: [46000] });
    expect(cols(r.out)?.Site).toEqual(["a", "c"]);
  });

  it.each([false, true])("lists a column's values in order and filters to the picked ones (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(mixed) : mixed;
    const k = await slice(src, { selectedColumn: "k" });
    expect(k.n.cachedColumns).toEqual(["k", "n", "on"]);
    expect(k.n.cachedColumnType).toBe("string");
    expect(k.n.cachedUniqueValues).toEqual(["A", "a", "b", "c"]);
    expect(cols(k.out)).toEqual(cols(mixed));
    const picked = await slice(src, { selectedColumn: "k", selectedValues: ["b", "A"] });
    expect(cols(picked.out)?.k).toEqual(["b", "b", "A"]);
    const nums = await slice(src, { selectedColumn: "n", selectedValues: [3, 10] });
    expect(nums.n.cachedColumnType).toBe("number");
    expect(cols(nums.out)?.n).toEqual([3, 3, 10]);
  });

  it.each([false, true])("reads the first column when the picked one is gone (lazy %s)", async (isLazy) => {
    const s = await slice(isLazy ? await lazy(mixed) : mixed, { selectedColumn: "gone", selectedValues: ["a"] });
    expect(s.n.cachedUniqueValues).toEqual(["A", "a", "b", "c"]);
    expect(cols(s.out)?.k).toEqual(["a"]);
  });

  it("orders numbers by value and the rest as text", async () => {
    const f: FrameValue = { __frame: true, columns: [{ name: "v", type: "number", values: [10, 9, 100, -1, 9, 0.5] }] };
    expect((await slice(f)).n.cachedUniqueValues).toEqual([-1, 0.5, 9, 10, 100]);
    const logical = await slice(mixed, { selectedColumn: "on" });
    expect(logical.n.cachedUniqueValues).toEqual([false, true]);
  });

  it("an empty frame or none passes through, its values cleared", async () => {
    const none = await slice(null);
    expect(none.out).toBeNull();
    expect(none.n.cachedColumns).toEqual([]);
    expect(none.n.cachedUniqueValues).toEqual([]);
    const empty: FrameValue = { __frame: true, columns: [] };
    expect((await slice(empty)).out).toEqual(empty);
    const lazyEmpty = await slice(await lazy({ __frame: true, columns: [] }), { selectedValues: [1] });
    expect(lazyEmpty.n.cachedUniqueValues).toEqual([]);
  });

  it("a ref whose schema can't be read passes on, and its preview fails the card", async () => {
    const bad = planned(mixed, { kind: "select", columns: ["Nope"] });
    await expect(slice(bad, { selectedValues: ["a"] })).rejects.toThrow();
  });

  it.each([false, true])("a pick matches only the very value its button shows (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(mixed) : mixed;
    expect(cols((await slice(src, { selectedColumn: "n", selectedValues: ["3"] })).out)?.n).toEqual([]);
    expect(cols((await slice(src, { selectedColumn: "n", selectedValues: ["3", 10] })).out)?.n).toEqual([10]);
    expect(cols((await slice(src, { selectedColumn: "on", selectedValues: [true] })).out)?.on).toEqual([true, true, true, true]);
    expect(cols((await slice(src, { selectedColumn: "on", selectedValues: ["true"] })).out)?.on).toEqual([]);
  });

  it.each([false, true])("names the column exactly, as its dropdown does (lazy %s)", async (isLazy) => {
    const src = isLazy ? await lazy(mixed) : mixed;
    for (const name of [" n ", "2"]) {
      const s = await slice(src, { selectedColumn: name, selectedValues: ["a"] });
      expect(s.n.cachedColumnType, name).toBe("string");
      expect(cols(s.out)?.k, name).toEqual(["a"]);
    }
  });
});

describe("PIVOTBY beyond the field filter", () => {
  const pivot = (init: ConstructorParameters<typeof PivotNode>[0] = {}) => new PivotNode(init);

  it("pivots a lazy frame as it pivots the value", async () => {
    const lits = { rowFields: [["Rep"]], colFields: [["Region"]], values: [["Amount"]] };
    const held = await pivot({ rowTotalDepth: 1 }).data({ frame: [sales], ...lits });
    const n = pivot({ rowTotalDepth: 1 });
    const fromRef = await n.data({ frame: [await lazy(sales)], ...lits });
    expect(cols(fromRef.frame as FrameValue)).toEqual(cols(held.frame as FrameValue));
    const wide = fromRef.frame as FrameValue;
    expect(wide.columns[wide.columns.length - 1].unit).toEqual(sales.columns[2].unit);
    // The layout lays out the view, totals included; the Frame is its leaf rows ([[table-popup#The Pivot view]]).
    const laid = pivotLayoutOf(fromRef.frame as FrameValue)!;
    expect(laid.rows.length - (laid.totals?.rows.length ?? 0)).toBe((fromRef.frame as FrameValue).columns[0].values.length);
    expect(n.sourceColumns.map((c) => c.distinct.length)).toEqual([3, 3, 4]);
  });

  it("a grouped month row key keeps its MMM YYYY format into the Frame", async () => {
    const dated: FrameValue = { __frame: true, columns: [
      { name: "When", type: "date", values: [46082, 46113, 46085] },
      { name: "Amount", type: "number", values: [1, 2, 3] },
    ] };
    const out = await pivot().data({ frame: [dated], rowFields: [["Months (When)"]], values: [["Amount"]] });
    expect((out.frame as FrameValue).columns[0].format).toMatchObject({ format: "date_custom", customPattern: "MMM YYYY" });
  });

  it("a lazy frame with no value fields passes on", async () => {
    const ref = await lazy(sales);
    const n = pivot();
    const out = await n.data({ frame: [ref], rowFields: [["Rep"]] });
    expect(isFrameRef(out.frame) && planOf(out.frame)).toEqual(["distinct", "drop"]);
    expect(n.sourceColumns.map((c) => c.distinct)).toEqual([["Ada", "Bo", "Cy"], [], []]);
  });

  it("a ref that can't be read answers its error", async () => {
    const bad = planned(sales, { kind: "select", columns: ["Nope"] });
    const n = pivot();
    const out = await n.data({ frame: [bad], rowFields: [["Rep"]], values: [["Amount"]] });
    expect((out.frame as { code?: string }).code).toBe("#REF!");
    expect(n.sourceColumns).toEqual([]);
  });


  it("pivots a cube's flat columns", async () => {
    const cube = makeCube([
      { name: "g", cells: ["x", "y", "x"] },
      { name: "v", cells: [1, 2, 3] },
      { name: "nested", cells: [[1], [2], [3]] },
    ]);
    const n = pivot({ agg: "count" });
    const out = await n.data({ frame: [cube], rowFields: [["g"]], values: [["v"]] });
    expect(cols(out.frame as FrameValue)?.["Count of v"]).toEqual([2, 1]);
    expect(n.sourceColumns.map((c) => c.name)).toEqual(["g", "v"]);
  });


});
