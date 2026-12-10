// [[B16]] oneFormulaSurface, [[C17]] shareImpl, [[formula-language#Lexical grammar]], [[formula-language#The registry]], [[formula-language#Broadcast]], [[formula-language#Scalar operators]], [[formula-functions#Logic and choice]], [[formula-functions#Math]], [[formula-functions#Dates and times]], [[formula-functions#Statistics]], [[formula-functions#Finance]], [[formula-functions#Lookup and reference]]
import { solDate, isSolDate, type SolDate } from "../../src/graph/dateValue";
import { describe, it, expect } from "vitest";
import { formulaFunctionNames } from "../../src/graph/excelFunctions";
import { compileEvaluator } from "../../src/graph/excelFormula";
import { coreFunction } from "./coreFunction";
import { EXCEL_NAMES } from "./fixtures/excelNames";
import { isSolError, type SolError } from "../../src/graph/errorValue";
import { jsDateToSerial, serialToJsDate } from "../../src/graph/nodes/date";

describe("a number as text — 15 significant digits, trailing zeros stripped", () => {
  const text = (x: number) => compileEvaluator('x & ""')!({ x });
  it("strips IEEE representation noise", () => {
    expect(text(0.1 + 0.2)).toBe("0.3");
    expect(text(1 / 3)).toBe("0.333333333333333"); // 15 sig digits
  });
  it("leaves clean values alone", () => {
    expect(text(42)).toBe("42");
    expect(text(-0)).toBe("0");
    expect(text(1234567.5)).toBe("1234567.5");
    expect(text(0)).toBe("0");
  });
});

describe("first wave of native impls (registered through the seam)", () => {
  const fn = (name: string) => coreFunction(name)!;

  it("SQRT mints a tagged #DOMAIN! on a negative (vs Formula.js's Error object)", () => {
    expect(fn("SQRT")(9)).toBe(3);
    const neg = fn("SQRT")(-1);
    expect(isSolError(neg)).toBe(true);
    expect((neg as SolError).code).toBe("#DOMAIN!");
  });
  it("STANDARDIZE = (x-mean)/sd, #DOMAIN! on a non-positive sd", () => {
    expect(fn("STANDARDIZE")(8, 5, 3)).toBe(1);
    expect(isSolError(fn("STANDARDIZE")(8, 5, 0))).toBe(true);
  });
  it("YEAR + EOMONTH operate on the Solenoid date serial", () => {
    const serial = jsDateToSerial(new Date(Date.UTC(2026, 2, 15))); // 2026-03-15
    expect(fn("YEAR")(solDate(serial))).toBe(2026);
    const d = serialToJsDate((fn("EOMONTH")(solDate(serial), 0) as SolDate).__date);
    expect([d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]).toEqual([2026, 2, 31]); // 2026-03-31
  });
  it("LEN is string → number", () => {
    expect(fn("LEN")("hello")).toBe(5);
  });
  it("the datetime extractors read OUR serial, matching DatePartNode (getUTC*)", () => {
    // 2026-03-15 14:25:36 UTC
    const serial = jsDateToSerial(new Date(Date.UTC(2026, 2, 15, 14, 25, 36)));
    expect(fn("MONTH")(solDate(serial))).toBe(3);
    expect(fn("DAY")(solDate(serial))).toBe(15);
    expect(fn("HOUR")(solDate(serial))).toBe(14);
    expect(fn("MINUTE")(solDate(serial))).toBe(25);
    expect(fn("SECOND")(solDate(serial))).toBe(36);
    // non-number arg → tagged #VALUE!
    expect(isSolError(fn("MONTH")("nope"))).toBe(true);
  });
});

describe("Solenoid-only functions — the registry ADDS what Formula.js lacks", () => {
  const fn = (name: string) => coreFunction(name)!;

  it("CLAMP / ORDINAL / BETWEEN don't exist in Formula.js but ARE in the autocomplete list", () => {
    for (const name of ["CLAMP", "ORDINAL", "BETWEEN"]) {
      expect(EXCEL_NAMES.has(name)).toBe(false);                       // not an Excel name
      expect(formulaFunctionNames()).toContain(name);                  // but offered + highlighted
    }
  });
  it("CLAMP bounds a number (number type)", () => {
    expect(fn("CLAMP")(15, 0, 10)).toBe(10);
    expect(fn("CLAMP")(-4, 0, 10)).toBe(0);
    expect(fn("CLAMP")(5, 0, 10)).toBe(5);
  });
  it("ORDINAL is number → string (covers the string output type)", () => {
    expect([1, 2, 3, 11, 22, 113].map((n) => fn("ORDINAL")(n)))
      .toEqual(["1st", "2nd", "3rd", "11th", "22nd", "113th"]);
  });
  it("BETWEEN is a real boolean (covers the logical output type)", () => {
    expect(fn("BETWEEN")(5, 0, 10)).toBe(true);
    expect(fn("BETWEEN")(11, 0, 10)).toBe(false);
  });
});

describe("statistics flat names — registered so a formula can call them at all", () => {
  const ev = (expr: string, env: Record<string, unknown>) => compileEvaluator(expr)!(env);
  const X = { x: [2, 4, 4, 4, 5, 5, 7, 9] };

  it("STDEV defaults to sample, VAR to sample, MODE to single", () => {
    expect(ev("STDEV(x)", X)).toBeCloseTo(2.13809, 4);   // sample stdev (sum sq dev 32 / 7)
    expect(ev("VAR(x)", X)).toBeCloseTo(4.57143, 4);      // sample variance 32/7
    expect(ev("MODE(x)", X)).toBe(4);                      // MODE.SNGL
    expect(ev("PERCENTILE(x, 0.5)", X)).toBe(4.5);         // .INC, = median
    expect(ev("QUARTILE(x, 2)", X)).toBe(4.5);
  });
});

describe("scalar-math — formula path overrides Formula.js where it's wrong", () => {
  const ev = (expr: string, env: Record<string, unknown> = {}) => compileEvaluator(expr)!(env);
  it("MOD takes the divisor's sign (Excel); Formula.js gets it wrong", () => {
    expect(ev("MOD(10, -3)")).toBe(-2);   // FX gives -1
    expect(ev("MOD(-10, -3)")).toBe(-1);  // FX gives 4
    expect(ev("MOD(10, 3)")).toBe(1);
  });
  it("a domain miss tags #DOMAIN! instead of going blank (LN/LOG10/SQRTPI/ASIN/ACOS/ATANH)", () => {
    for (const expr of ["LN(-1)", "LOG10(0)", "SQRTPI(-1)", "ASIN(2)", "ACOS(2)", "ATANH(1)"]) {
      const r = ev(expr);
      expect(isSolError(r) && (r as SolError).code).toBe("#DOMAIN!");
    }
  });
  it("MOD / QUOTIENT by zero is #DIV/0!", () => {
    expect(isSolError(ev("MOD(5, 0)")) && (ev("MOD(5, 0)") as SolError).code).toBe("#DIV/0!");
    expect(isSolError(ev("QUOTIENT(5, 0)")) && (ev("QUOTIENT(5, 0)") as SolError).code).toBe("#DIV/0!");
  });

  it("CONVERT uses our unit system (handles C->F, which Formula.js can't)", () => {
    expect(ev('CONVERT(100, "C", "F")', {})).toBeCloseTo(212, 6);
    expect(ev('CONVERT(1, "m", "ft")', {})).toBeCloseTo(3.280839895, 6);
    expect(isSolError(ev('CONVERT(1, "m", "kg")', {}))).toBe(true); // cross-category → #N/A
  });

  it("a loop a step per period or outcome stops at a million instead of stalling the calc", () => {
    for (const src of ["DB(1000, 10, 1e300, 1e300)", "BINOM.DIST.RANGE(10, 0.5, 0, 1e9)"]) {
      expect((ev(src, {}) as SolError).code).toBe("#DOMAIN!");
    }
    // DDB is Excel's closed form, one step for any period, using log1p/exp so large life stays accurate (2e-297 * e^-2).
    expect(ev("DDB(1000, 10, 1e300, 1e300)", {})).toBeCloseTo(2e-297 * Math.exp(-2), 310);
    expect(ev("DDB(1000, 10, 5, 2)", {})).toBe(240);
    for (const src of ["BINOMTEST(5, 1e9, 0.5)", "FISHEREXACT(1e7, 1e7, 1e7, 1e7)"]) {
      expect((ev(src, {}) as SolError).code).toBe("#DOMAIN!");
    }
  });

  it("CONVERT reads only the table's own units, not Object.prototype's members", () => {
    for (const [from, to] of [["toString", "m"], ["m", "constructor"], ["valueOf", "__proto__"]]) {
      expect((ev(`CONVERT(1, "${from}", "${to}")`, {}) as SolError).code).toBe("#N/A");
    }
  });

  it("cashflow functions pass the list whole (range functions), matching the nodes", () => {
    const cf = { c: [-1000, 300, 400, 500, 200] };
    expect(ev("NPV(0.1, c)", cf)).toBeCloseTo(105.0599, 3);
    expect(ev("IRR(c)", cf)).toBeCloseTo(0.15322, 4);
    expect(ev("MIRR(c, 0.1, 0.12)", cf)).toBeCloseTo(0.13903, 4);
  });

  it("XLOOKUP / XMATCH take a 1×N or N×1 MATRIX as the lookup array (Excel's orientation-free 1-D); a grid is #VALUE!; an orientation-free matrix lookup VALUE spills; a true 2-D grid VALUE is #SHAPE!", () => {
    const row = [["a", "b", "c"]], colm = [["a"], ["b"], ["c"]], grid = [["a", "b"], ["c", "d"]];
    expect(ev("XMATCH(\"b\", ks)", { ks: row })).toBe(2);
    expect(ev("XMATCH(\"c\", ks)", { ks: colm })).toBe(3);
    expect(ev("XLOOKUP(\"b\", ks, vs)", { ks: row, vs: [[10, 20, 30]] })).toBe(20);
    expect(ev("XLOOKUP(\"b\", ks, vs)", { ks: colm, vs: [[10], [20], [30]] })).toBe(20);
    expect(ev("XLOOKUP(\"b\", ks, vs)", { ks: row, vs: [10, 20, 30] })).toBe(20); // mixed: a row array and a plain list
    const code = (v: unknown) => (v as { code?: string })?.code;
    expect(code(ev("XMATCH(\"b\", ks)", { ks: grid }))).toBe("#VALUE!");
    expect(code(ev("XLOOKUP(\"b\", ks, vs)", { ks: row, vs: grid }))).toBe("#VALUE!");
    expect(code(ev("XLOOKUP(\"b\", ks, vs)", { ks: row, vs: [[10, 20]] }))).toBe("#VALUE!"); // length mismatch
    // A 1×N / N×1 matrix lookup VALUE spills over its cells, like the lookup array does (B5).
    expect(ev("XMATCH(m, ks)", { m: [["b", "c"]], ks: ["a", "b", "c"] })).toEqual([2, 3]);
    expect(ev("XMATCH(m, ks)", { m: [["b"], ["a"]], ks: ["a", "b", "c"] })).toEqual([2, 1]);
    expect(ev("XLOOKUP(m, ks, vs)", { m: [["b", "c"]], ks: ["a", "b", "c"], vs: [10, 20, 30] })).toEqual([20, 30]);
    // A TRUE 2-D grid lookup VALUE is still #SHAPE!.
    expect(code(ev("XMATCH(m, ks)", { m: grid, ks: ["a", "b"] }))).toBe("#SHAPE!");
    expect(code(ev("XLOOKUP(m, ks, ks)", { m: grid, ks: ["a", "b"] }))).toBe("#SHAPE!");
  });
  it("XLOOKUP / XMATCH (exact match) work in a formula — Formula.js lacks them", () => {
    const env = { k: 20, ks: [10, 20, 30], vs: [100, 200, 300] };
    expect(ev("XLOOKUP(k, ks, vs)", env)).toBe(200);
    expect(ev("XMATCH(k, ks)", env)).toBe(2);
    expect(ev("XLOOKUP(99, ks, vs, -1)", env)).toBe(-1);           // if-not-found
    expect(isSolError(ev("XMATCH(99, ks)", env))).toBe(true);      // no match → #N/A
  });

  it("an ARRAY lookup value SPILLS — one result per element (Excel parity)", () => {
    const env = { qs: [30, 10, 99], ks: [10, 20, 30], vs: [100, 200, 300] };
    const m = ev("XMATCH(qs, ks)", env) as unknown[];
    expect(m.slice(0, 2)).toEqual([3, 1]);                              // hits keep their positions
    expect(isSolError(m[2]) && (m[2] as SolError).code).toBe("#N/A");    // a miss spills #N/A in place
    expect(ev("XLOOKUP(qs, ks, vs, -1)", env)).toEqual([300, 100, -1]);  // -1 = if-not-found, per element
  });

  it("DOTTED function names parse + resolve (the tokenizer + namespace walk)", () => {
    expect(ev("STDEV.S(x)", { x: [2, 4, 4, 4, 5, 5, 7, 9] })).toBeCloseTo(2.13809, 4);
    expect(ev("PERCENTILE.INC(x, 0.5)", { x: [1, 2, 3, 4, 5] })).toBe(3);
    expect(ev("RANK.EQ(4, x)", { x: [1, 2, 3, 4, 5] })).toBe(2);
    expect(ev("NORM.DIST(0, 0, 1, 1)", {})).toBe(0.5);
  });

  it("date-returning functions answer a date value, not a bare serial ([[D114]] dateIsAKind)", () => {
    expect(ev("DATE(2026, 3, 15)")).toEqual(solDate(46096));           // 2026-03-15
    expect(ev("EDATE(DATE(2026, 3, 15), 2)")).toEqual(solDate(46157)); // 2026-05-15
    expect(isSolDate(ev("DATEVALUE(\"2026-03-15\")"))).toBe(true);
  });
});
