// [[D85]] columnsStayColumns, [[A5]] excelParity, [[D86]] blankRoles
import { describe, it, expect } from "vitest";
import { compileEvaluator } from "../../src/graph/excelFormula";
import { FilterNode } from "../../src/graph/nodes/list";

const ev = (e: string, env: Record<string, unknown> = {}) => compileEvaluator(e)!(env);
const code = (v: unknown) => (v as { code?: string })?.code;
const m = [[3, 30], [1, 10], [2, 20]];

describe("SORT, SORTBY, FILTER and UNIQUE take a table, as Excel's do", () => {
  it("SORT sorts rows by a column, or columns by a row with by_col; a blank setting is its default", () => {
    expect(ev("SORT(m)", { m })).toEqual([[1, 10], [2, 20], [3, 30]]);
    expect(ev("SORT(m, 2, -1)", { m })).toEqual([[3, 30], [2, 20], [1, 10]]);
    expect(ev("SORT(m, b, b)", { m, b: null })).toEqual([[1, 10], [2, 20], [3, 30]]);
    expect(ev("SORT(r, 1, 1, TRUE)", { r: [[3, 1, 2], [30, 10, 20]] })).toEqual([[1, 2, 3], [10, 20, 30]]);
    expect(code(ev("SORT(m, 3)", { m }))).toBe("#VALUE!");
  });

  it("a list is one row: SORT and UNIQUE leave it as it is unless by_col is TRUE", () => {
    expect(ev("SORT(x)", { x: [3, 1, 2] })).toEqual([3, 1, 2]);
    expect(ev("SORT(x, , , TRUE)", { x: [3, 1, 2] })).toEqual([1, 2, 3]);
    expect(ev("UNIQUE(x)", { x: [1, 1, 2] })).toEqual([1, 1, 2]);
    expect(ev("UNIQUE(x, TRUE)", { x: [1, 1, 2] })).toEqual([1, 2]);
  });

  it("an empty list sorts to an empty list, never a sort_index error", () => {
    expect(ev("SORT(x)", { x: [] })).toEqual([]);
    expect(ev("SORT(x, , -1, TRUE)", { x: [] })).toEqual([]);
  });

  it("SORTBY: column keys sort rows, earlier keys first, each with its own order", () => {
    const t = [[10], [20], [30], [40]];
    expect(ev("SORTBY(t, k1, 1, k2, -1)", { t, k1: [[2], [1], [2], [1]], k2: [[1], [5], [9], [3]] }))
      .toEqual([[20], [40], [30], [10]]);
    expect(code(ev("SORTBY(t, k1, 1, k2)", { t, k1: [[1], [2], [3], [4]], k2: [1, 2, 3, 4] }))).toBe("#VALUE!");
  });

  it("FILTER: a column mask keeps rows, a row mask keeps columns", () => {
    expect(ev("FILTER(m, k)", { m, k: [[true], [false], [true]] })).toEqual([[3, 30], [2, 20]]);
    expect(ev("FILTER(m, k)", { m, k: [false, true] })).toEqual([[30], [10], [20]]);
    expect(ev("FILTER(x, k)", { x: [1, 2, 3], k: [true, false, true] })).toEqual([1, 3]);
  });

  it("UNIQUE: distinct rows, or only the rows that appear once", () => {
    const d = [[1, 10], [2, 20], [1, 10]];
    expect(ev("UNIQUE(d)", { d })).toEqual([[1, 10], [2, 20]]);
    expect(ev("UNIQUE(d, FALSE, TRUE)", { d })).toEqual([[2, 20]]);
    expect(ev("UNIQUE(x, TRUE, TRUE)", { x: [1, 1, 2] })).toEqual([2]);
  });
});

describe("the cards take a table and keep a list a list", () => {


  it("Filter: a table's rows are tested on its Column; kept and dropped are rows", () => {
    const f = new FilterNode({ valueKeys: ["list", "column", "value0"] });
    f.condConfig["0"] = { op: "gt" };
    f.stringLiterals.value0 = "1";
    f.literals.column = 1;
    const out = f.data({ list: [m] });
    expect(out.result).toEqual([[3, 30], [2, 20]]);
    expect(out.dropped).toEqual([[1, 10]]);
    f.literals.column = 5;
    expect(code(f.data({ list: [m] }).result)).toBe("#VALUE!");
  });
});
