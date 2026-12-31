// [[C24]] arraySemantics
import { SolenoidSocket } from "../../../src/graph/sockets";
import { describe, it, expect } from "vitest";
import { getColumn } from "../frameKit";
import { evalPackFormula } from "../../../src/graph/packs/formulaTestKit";
import { IsInNode, AggregateNode } from "../../../src/graph/nodeClasses";
import { type JoinOpts } from "../../../src/graph/frameOps";
import { joinFrames } from "../coreVerbs";
import { shapeOfJoin } from "../../../src/graph/frameShape";
import { inferColumn, type FrameValue } from "../../../src/graph/frame";
import { solError, isSolError } from "../../../src/graph/errorValue";

describe("IsInNode", () => {
  const run = (a: unknown[], b: unknown[]) =>
    new IsInNode().data({ a: [a], b: [b] }).result;

  it("masks membership aligned to A", () => {
    expect(run([1, 2, 3, 4], [2, 4, 9])).toEqual([false, true, false, true]);
    expect(run(["x", "y"], ["y"])).toEqual([false, true]);
  });

  it("A-side null stays null, error propagates; B-side blanks/errors aren't members", () => {
    const err = solError("#DIV/0!", "x");
    expect(run([1, null, err], [1, null, err])).toEqual([true, null, err]);
  });

  it("one value answers one, through the Boolean-or-list socket", () => {
    const one = (v: unknown) => new IsInNode().data({ a: [v], b: [["x", 2]] }).result;
    expect([one("x"), one(3), one(null)]).toEqual([true, false, null]);
    expect((new IsInNode().outputs.result!.socket as SolenoidSocket).dataType).toBe("logicalcombo");
  });
});


describe("pack formula functions ([[C51]] formulaNaming decision 4)", () => {
  it("ISIN masks membership aligned to the values list", () => {
    expect(evalPackFormula("ISIN(v, s)", { v: [1, 2, 3, 4], s: [2, 4, 9] }))
      .toEqual([false, true, false, true]);
  });
  it("ISIN of one value is one answer, in a table's row too; a one-item list stays a list", () => {
    expect(evalPackFormula("ISIN(v, s)", { v: 2, s: [2, 4] })).toBe(true);
    expect(evalPackFormula("ISIN(v, s)", { v: 3, s: [2, 4] })).toBe(false);
    expect(evalPackFormula("ISIN(v, s)", { v: null, s: [2, 4] })).toBe(null);
    expect(evalPackFormula("ISIN(v, s)", { v: [2], s: [2, 4] })).toEqual([true]);
  });
  it("TALLY returns counts per distinct value, first-seen order", () => {
    expect(evalPackFormula("TALLY(v)", { v: ["b", "a", "b", "c", "a", "b"] })).toEqual([3, 2, 1]);
  });
});

describe("COUNT DISTINCT aggregate op", () => {

  it("counts names too: its list input takes any scalar list, and the numeric ops read numbers", () => {
    const n = new AggregateNode({ op: "countdistinct" });
    expect(n.data({ list: [["Ana", "Bo", "Ana", null, "bo"]] }).result).toBe(3);
    expect((n.inputs.list!.socket as SolenoidSocket).dataType).toBe("anylist");
    n.setOp("sum");
    expect((n.inputs.list!.socket as SolenoidSocket).dataType).toBe("list");
  });
});

describe("semi / anti join", () => {
  const f = (cols: Record<string, unknown[]>): FrameValue => ({
    __frame: true,
    columns: Object.entries(cols).map(([name, values]) => inferColumn(name, values)),
  });
  const opts = (how: JoinOpts["how"]): JoinOpts => ({ leftKeys: ["id"], rightKeys: ["fk"], how });

  const left = f({ id: [1, 2, 3], a: ["p", "q", "r"] });
  const right = f({ fk: [2, 2], v: ["x", "y"] });

  it("semi keeps matching left rows, left columns only, no fan-out", () => {
    const out = joinFrames(left, right, opts("semi"));
    expect(out.columns.map((c) => c.name)).toEqual(["id", "a"]);
    expect(getColumn(out, "id")!.values).toEqual([2]);
    expect(getColumn(out, "a")!.values).toEqual(["q"]);
  });

  it("anti keeps non-matching left rows", () => {
    const out = joinFrames(left, right, opts("anti"));
    expect(getColumn(out, "id")!.values).toEqual([1, 3]);
    expect(getColumn(out, "a")!.values).toEqual(["p", "r"]);
  });

  it("null keys never match: dropped by semi, kept by anti", () => {
    const l = f({ id: [1, null], a: ["p", "q"] });
    const r = f({ fk: [1, null], v: ["x", "y"] });
    expect(getColumn(joinFrames(l, r, opts("semi")), "id")!.values).toEqual([1]);
    expect(getColumn(joinFrames(l, r, opts("anti")), "id")!.values).toEqual([null]);
  });

  it("shape declaration matches: left columns only", () => {
    const shape = shapeOfJoin(
      { columns: left.columns.map((c) => ({ name: c.name, type: c.type })) },
      { columns: right.columns.map((c) => ({ name: c.name, type: c.type })) },
      opts("semi"),
    );
    expect(shape.columns.map((c) => c.name)).toEqual(["id", "a"]);
  });

  it("missing key column still #REF!s", () => {
    expect(() => joinFrames(left, right, { leftKeys: ["nope"], rightKeys: ["fk"], how: "anti" })).toThrowError();
    try {
      joinFrames(left, right, { leftKeys: ["nope"], rightKeys: ["fk"], how: "anti" });
    } catch (e) {
      expect(isSolError(e)).toBe(true);
    }
  });
});
