// [[C22]] rowFormulaRefs, [[C80]] blankArgIsExcelBlank
import { describe, it, expect } from "vitest";
import { compileEvaluator } from "../../src/graph/excelFormula";
import { RoundNNode, type RoundNOp } from "../../src/graph/nodes/scalar";

// The rounding family follows Excel: Excel's half-AWAY-from-zero
// rule differs from JS Math.round's half-UP, and the sign conventions (INT floors toward
// −∞, TRUNC toward 0, EVEN/ODD away from 0) are exact, documented Excel behavior. These
// are unambiguous rules, not golden numbers.
const ev = (e: string) => compileEvaluator(e)!({}) as number;

describe("ROUND is half-away-from-zero (not JS half-up)", () => {
  it("the .5 cases round away from zero on BOTH signs", () => {
    expect(ev("ROUND(2.5, 0)")).toBe(3);
    expect(ev("ROUND(-2.5, 0)")).toBe(-3);   // Math.round(-2.5) = -2 would be the bug
  });
  it("ROUNDUP is away from zero, ROUNDDOWN toward zero", () => {
    expect(ev("ROUNDUP(1.1, 0)")).toBe(2);
    expect(ev("ROUNDUP(-1.1, 0)")).toBe(-2);
    expect(ev("ROUNDDOWN(1.9, 0)")).toBe(1);
    expect(ev("ROUNDDOWN(-1.9, 0)")).toBe(-1);
  });
});

describe("the rounding family reads the scaled value at 15 digits, as Excel does", () => {
  const node = (op: RoundNOp, value: number, digits: number) => {
    const n = new RoundNNode({ op });
    return n.data({ value: [value], digits: [digits] }).result;
  };
  it("binary noise never tips a rounding: formula and node agree", () => {
    const cases: [RoundNOp, number, number, number][] = [
      ["round", 1.005, 2, 1.01],
      ["round", 2.675, 2, 2.68],
      ["round", -1.005, 2, -1.01],
      ["roundup", 0.1 + 0.2, 1, 0.3],
      ["rounddown", 0.29, 2, 0.29],
      ["rounddown", 1234.5, -2, 1200],
      ["roundup", -1.21, 1, -1.3],
    ];
    for (const [op, v, d, want] of cases) {
      expect(ev(`${op.toUpperCase()}(${v}, ${d})`)).toBe(want);
      expect(node(op, v, d)).toBe(want);
    }
  });
  it("TRUNC reads a number as ROUNDDOWN does, never a digit short of what is typed", () => {
    for (const [v, d, want] of [[4.35, 2, 4.35], [0.29, 2, 0.29], [-0.29, 2, -0.29], [10.04, 2, 10.04], [1.75, 1, 1.7], [31415.92654, -2, 31400]]) {
      expect(ev(`TRUNC(${v}, ${d})`)).toBe(want);
      expect(ev(`ROUNDDOWN(${v}, ${d})`)).toBe(want);
    }
    expect(ev("TRUNC(21.624/24 + 0.009, 2)")).toBe(0.91);
    expect(ev("TRUNC((188.13 - 188) * 100)")).toBe(12); // Excel: 12, short of 13 within the 15 digits
  });
  it("fractional digits truncate toward zero", () => {
    expect(ev("ROUND(1.26, 1.7)")).toBe(1.3);
    expect(node("round", 1.26, 1.7)).toBe(1.3);
    expect(ev("ROUND(1250, -2.9)")).toBe(1300);
  });
  it("a digits count past the float range leaves the value, or zeroes it", () => {
    expect(ev("ROUND(1.5, 400)")).toBe(1.5);
    expect(ev("ROUND(1.5, -400)")).toBe(0);
    expect(Object.is(ev("ROUND(-0.4, 0)"), 0)).toBe(true);
  });
});

describe("INT vs TRUNC sign conventions", () => {
  it("INT floors toward −∞; TRUNC truncates toward 0", () => {
    expect(ev("INT(-2.5)")).toBe(-3);
    expect(ev("TRUNC(-2.5)")).toBe(-2);
    expect(ev("INT(2.9)")).toBe(2);
    expect(ev("TRUNC(2.9)")).toBe(2);
  });
});

describe("EVEN / ODD round away from zero to the next even/odd", () => {
  it("both signs, and an already-even/odd value is unchanged", () => {
    expect(ev("EVEN(3)")).toBe(4);
    expect(ev("EVEN(-3)")).toBe(-4);
    expect(ev("EVEN(2)")).toBe(2);
    expect(ev("ODD(2)")).toBe(3);
    expect(ev("ODD(-2)")).toBe(-3);
    expect(ev("ODD(3)")).toBe(3);
  });
});

describe("MROUND / CEILING / FLOOR to a multiple", () => {
  it("MROUND rounds to the nearest multiple (half away from zero)", () => {
    expect(ev("MROUND(10, 3)")).toBe(9);
    expect(ev("MROUND(11, 3)")).toBe(12);
    expect(ev("MROUND(-10, -3)")).toBe(-9);
  });
  it("CEILING rounds up, FLOOR down, to the significance", () => {
    expect(ev("CEILING(2.1, 1)")).toBe(3);
    expect(ev("FLOOR(2.9, 1)")).toBe(2);
    expect(ev("CEILING(2.5, 0.5)")).toBe(2.5);
  });
  it("matches Excel's answers at the edges: zero over a zero significance, a quotient a hair off a whole", () => {
    expect(ev("FLOOR(0, 0)")).toBe(0); // Excel: 0; FLOOR(5, 0) stays #DIV/0!
    expect(ev("FLOOR.MATH(7.1, 0.1)")).toBeCloseTo(7.1, 14); // Excel: 7.1, though 7.1 / 0.1 is 70.99999999999999
    expect(ev("CEILING(7.1, 0.1)")).toBeCloseTo(7.1, 14);
  });
  it("LEFT and RIGHT truncate a fractional count and refuse any count below 0, as Excel does", () => {
    expect(ev('RIGHT("A Wonderful World", 3.7)')).toBe("rld");
    expect(ev('RIGHT("abc", 0.5)')).toBe("");
    expect(ev('LEFT("abc", -0.5)')).toMatchObject({ code: "#VALUE!" });
  });
});
