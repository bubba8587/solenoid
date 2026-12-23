// [[C58]] tableInputRawText, [[table-popup#Pasting a block]]
import { describe, it, expect } from "vitest";
import { pastedBlock, planPaste, pasteIntoGrid, pasteSummary, type PastePlan, type PasteTarget } from "../../src/graph/gridPaste";
import { pasteInCubeLevel, undoCubePaste } from "../../src/graph/components/cubeEditCell";
import { cubePopup, type CubeEditBinding, type DrillView } from "../../src/graph/cubePopupStore";
import type { CubeSource } from "../../src/graph/literalEditors";

const NAMES = ["Item", "Qty", "Due"];
const TYPES = ["string", "number", "date"] as const;
const target = (over: Partial<PasteTarget> = {}): PasteTarget => ({
  order: [0, 1, 2], at: 0, rowCount: 3, col: 0, cols: 3, nameOf: (c) => NAMES[c] ?? "", isFormula: () => false, ...over,
});
const plan = (text: string, over: Partial<PasteTarget> = {}) => planPaste(pastedBlock(text)!, target(over));
const ok = (p: PastePlan | { refused: string }): PastePlan => { if ("refused" in p) throw new Error(p.refused); return p; };
const why = (p: PastePlan | { refused: string }) => ("refused" in p ? p.refused : null);
const said = (p: PastePlan, col = 0, dateOrder?: string) => pasteSummary(p, col, { dateOrder, typeOf: (c) => TYPES[c], labelOf: (c) => NAMES[c] });
const GRID = [["a", "1", "x"], ["b", "2", "y"], ["c", "3", "z"]];

describe("what counts as a block", () => {
  it("leaves one cell to the field, and takes rows, columns and a cell holding a line break", () => {
    expect(pastedBlock("Forks")).toBeNull();
    expect(pastedBlock("Forks\r\n")).toBeNull();
    expect(pastedBlock("Denver, CO")).toBeNull();
    expect(pastedBlock("Forks\t40\r\nKnives\t60\r\n")).toEqual([["Forks", "40"], ["Knives", "60"]]);
    expect(pastedBlock('"12 Main St\nDenver, CO"')).toEqual([["12 Main St Denver, CO"]]);
  });
});

describe("where a block lands", () => {
  it("fills from the cell and adds the rows it needs", () => {
    const p = ok(plan("9\t2026-01-05\n8\t2026-01-06\n7\t2026-01-07", { at: 1, col: 1 }));
    expect(p).toMatchObject({ rows: [1, 2, 3], added: 1, heading: false });
    expect(pasteIntoGrid(GRID, p, 1, 3)).toEqual([["a", "1", "x"], ["b", "9", "2026-01-05"], ["c", "8", "2026-01-06"], ["", "7", "2026-01-07"]]);
    expect(GRID).toHaveLength(3);
  });
  it("follows the rows as shown on a sorted grid, and adds past the last source row", () => {
    const p = ok(plan("p\nq\nr", { order: [2, 0, 1], at: 1 }));
    expect(p.rows).toEqual([0, 1, 3]);
    expect(pasteIntoGrid(GRID, p, 0, 3).map((r) => r[0])).toEqual(["p", "q", "c", "r"]);
  });
  it("keeps a blank cell a blank and a short row's far cells as they were", () => {
    expect(pasteIntoGrid(GRID, ok(plan("p\t\t\nq")), 0, 3).slice(0, 2)).toEqual([["p", "", ""], ["q", "2", "y"]]);
  });
  it("never grows the table for the blank rows and columns of a dragged selection", () => {
    const p = ok(plan("p\t5\t\t\t\nq\t6\t\t\t\n\t\t\t\t\n\t\t\t\t\n", { at: 2 }));
    expect(p).toMatchObject({ rows: [2, 3], added: 1 });
    expect(p.cells.every((r) => r.length === 3)).toBe(true);
  });
  it("leaves out a heading row only when it names the columns it lands on", () => {
    expect(ok(plan("item\tQty \nForks\t4"))).toMatchObject({ cells: [["Forks", "4"]], heading: true });
    expect(ok(plan("Qty\tDue\n4\t5", { col: 1 })).heading).toBe(true);
    expect(ok(plan("Qty\tDue\n4\t5")).heading).toBe(false);
  });
});

describe("what is refused, whole", () => {
  it("a block too wide, with the way out", () => {
    expect(why(plan("1\t2\t3\n4\t5\t6", { col: 1 }))).toBe("You're pasting 3 columns and only 2 fit from here. Start further left.");
    expect(why(plan("1\t2\t3\t4\t5"))).toBe("You're pasting 5 columns and only 3 fit from here. Add 2 columns first.");
    expect(why(plan("1\t2", { col: 0, cols: 1, fixedCols: true }))).toBe("You're pasting 2 columns and only 1 fits from here.");
  });
  it("a formula column", () => {
    expect(why(plan("a\t1", { isFormula: (c) => c === 1 }))).toBe('"Qty" is a formula column, so you can\'t paste over it.');
  });
  it("rows a filter would hide, or a table can't add", () => {
    expect(why(plan("a\nb\nc", { order: [1], filtering: true }))).toBe("You're pasting 3 rows and only 1 is showing from here. Clear the filter first.");
    expect(ok(plan("a\nb", { order: [0, 2], filtering: true })).rows).toEqual([0, 2]);
    expect(why(plan("a\nb\nc", { at: 1, fixedRows: true }))).toBe("You're pasting 3 rows and only 2 fit from here.");
  });
});

describe("a whole column copied", () => {
  it("drops a million blank rows below the data without stalling", () => {
    const block = [["p", "1"], ["q", "2"], ...Array.from({ length: 1_000_000 }, () => ["", ""])];
    const from = performance.now();
    const p = ok(planPaste(block, { order: [0], at: 0, rowCount: 1, col: 0, cols: 2, nameOf: () => "", isFormula: () => false }));
    expect(p.cells).toEqual([["p", "1"], ["q", "2"]]);
    expect(performance.now() - from).toBeLessThan(5000);
  });
});

describe("what the line says", () => {
  it("counts the rows, the new ones and the cells a column can't read", () => {
    expect(said(ok(plan("p\t1\nq\t2")))).toBe("Pasted 2 rows.");
    expect(said(ok(plan("Item\tQty\tDue\np\t1,200\t2026-01-05\nq\ttwo\tsoon\nr\tthree\t\ns\t4\t", {})))).toBe(
      'Pasted 4 rows, 1 of them new. The heading row was left out. 2 cells in "Qty" can\'t be read as numbers. 1 cell in "Due" can\'t be read as dates.');
  });
  it("names #AMBIGUOUS! as the cells do, and points at the card's date order where one would read them", () => {
    const pick = ' To set which comes first, save, then pick "MDY" or "DMY" under "Advanced" on the card.';
    const p = ok(plan("3/4/2027\n3/15/2027\n5/6/2027", { col: 2 }));
    expect(said(p, 2, "")).toBe(`Pasted 3 rows. 2 dates in "Due" are #AMBIGUOUS!, either month first or day first.${pick}`);
    expect(said(p, 2)).toBe('Pasted 3 rows. 2 dates in "Due" are #AMBIGUOUS!, either month first or day first.');
    expect(said(p, 2, "MDY")).toBe("Pasted 3 rows.");
    // A two-digit year is no date under any order, so the line says what it lacks.
    const short = ok(plan("3/15/27\nTBD", { col: 2 }));
    expect(said(short, 2, "")).toBe(`Pasted 2 rows. 2 cells in "Due" can't be read as dates. A date's year needs four digits.`);
    expect(said(short, 2, "MDY")).toBe(said(short, 2, ""));
    expect(said(ok(plan("TBD\nsoon", { col: 2 })), 2, "")).toBe('Pasted 2 rows. 2 cells in "Due" can\'t be read as dates.');
  });
});

describe("a Cube Input's levels", () => {
  const start: CubeSource = {
    columns: [{ name: "Site" }, { name: "Beds", type: "number" }, { name: "Tags" }, { name: "Double", expr: "@Beds * 2" }],
    rows: [{ Site: "Austin", Beds: 2, Tags: ["a", "b"] }, { Site: "Boise", Beds: 3, Tags: null }],
  };
  function open(view: Partial<DrillView> & { kind: DrillView["kind"] }): { edit: CubeEditBinding; view: DrillView; at: (r: number, c: number) => Parameters<typeof pasteInCubeLevel>[3] } {
    let src = structuredClone(start);
    const edit: CubeEditBinding = { source: () => structuredClone(src), save: (s) => { src = s; }, cube: () => null };
    const v = { label: "Sites", path: [], ...view } as DrillView;
    cubePopup.open(v, { edit });
    return { edit, view: v, at: (r, c) => ({ r, c, order: [0, 1], across: false, filtering: false }) };
  }
  it("fills records, adds rows and undoes", () => {
    const { edit, view, at } = open({ kind: "cube" });
    const done = pasteInCubeLevel(edit, view, [["Reno", "4"], ["Tulsa", "many"]], at(1, 0));
    expect(done.text).toBe('Pasted 2 rows, 1 of them new. 1 cell in "Beds" can\'t be read as numbers.');
    expect(edit.source().rows).toEqual([start.rows[0], { Site: "Reno", Beds: 4, Tags: null }, { Site: "Tulsa", Beds: "many" }]);
    undoCubePaste(edit, done.before!);
    expect(edit.source()).toEqual(start);
  });
  it("refuses a formula column and a cell holding a list, and changes nothing", () => {
    const { edit, view, at } = open({ kind: "cube" });
    expect(pasteInCubeLevel(edit, view, [["x", "1"]], at(1, 2))).toEqual({ text: '"Double" is a formula column, so you can\'t paste over it.' });
    expect(pasteInCubeLevel(edit, view, [["x"], ["y"]], at(0, 2))).toEqual({ text: '"Tags" in row 1 holds a list, so you can\'t paste over it.' });
    expect(edit.source()).toEqual(start);
  });
  it("runs a block's cells into a list one after another", () => {
    const { edit, view, at } = open({ kind: "list", path: [0, "Tags"], items: ["a", "b"] });
    expect(pasteInCubeLevel(edit, view, [["x", "y"], ["z"]], { ...at(0, 1), across: true }).text).toBe("Pasted 3 items, 2 of them new.");
    expect(edit.source().rows[0].Tags).toEqual(["a", "x", "y", "z"]);
  });
});
