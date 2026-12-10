// [[A5]] excelParity, [[function-records]]
import { describe, expect, it, afterEach } from "vitest";
import {
  compareOursToExcel,
  compareOursToOurs,
  computeVerdict,
  parseExcelComplex,
  sameNum15,
  summarizeRecord,
} from "../../scripts/function-records/compare";
import type { Case, Group } from "../../scripts/function-records/records";
import {
  buildRecordCube,
  functionRecordSummary,
  functionRecordTooltip,
  hasFunctionRecord,
  openFunctionRecord,
  type RawRecordGroup,
} from "../../src/graph/functionRecords";
import { cubePopup } from "../../src/graph/cubePopupStore";
import { isCubeValue } from "../../src/graph/frame";

const blankCase = (overrides: Partial<Case> = {}): Case => ({
  formula: "ABS(-1)",
  env: [],
  excel: "",
  ours: "",
  expect: "",
  truth: "",
  verdict: "",
  cite: "",
  ...overrides,
});

describe("function-records comparison and verdict engine", () => {
  it("compares numbers to 15 significant digits", () => {
    expect(sameNum15(1 / 3, 0.333333333333333)).toBe(true);
    expect(sameNum15(1.00000000000001, 1.00000000000002)).toBe(false);
    expect(sameNum15(-0, 0)).toBe(true);
    expect(sameNum15(NaN, NaN)).toBe(true);
    expect(sameNum15(Infinity, Infinity)).toBe(true);
    expect(sameNum15(Infinity, -Infinity)).toBe(false);
  });

  it("parses Excel complex text forms", () => {
    expect(parseExcelComplex("3+4i")).toEqual({ re: 3, im: 4 });
    expect(parseExcelComplex("1.5-2.25j")).toEqual({ re: 1.5, im: -2.25 });
    expect(parseExcelComplex("-i")).toEqual({ re: 0, im: -1 });
    expect(parseExcelComplex("5")).toEqual({ re: 5, im: 0 });
    expect(parseExcelComplex("1e-5-2e+3i")).toEqual({ re: 1e-5, im: -2e3 });
    expect(parseExcelComplex("nope")).toBeNull();
  });

  it("compares Solenoid values against Excel constants per spec rules", () => {
    // Numbers, text, booleans
    expect(compareOursToExcel("num:0.3333333333333333", "0.333333333333333")).toBe(true);
    expect(compareOursToExcel('text:"a""b"', '"a""b"')).toBe(true);
    expect(compareOursToExcel("bool:TRUE", "TRUE")).toBe(true);
    expect(compareOursToExcel("bool:TRUE", "1")).toBe(false);

    // Dates against Excel serials (including 1900 leap-year offset and time-of-day)
    expect(compareOursToExcel("date:2024-03-05", "45356")).toBe(true);
    expect(compareOursToExcel("date:2024-03-05T12:00:00.000", "45356.5")).toBe(true);
    expect(compareOursToExcel("date:1900-01-01", "1")).toBe(true);
    expect(compareOursToExcel("date:1899-12-31", "0")).toBe(true);
    expect(compareOursToExcel("date:1899-12-30", "-1")).toBe(false);

    // Errors: exact and Solenoid refinements
    expect(compareOursToExcel('err:#DIV/0! "Divide by zero"', "#DIV/0!")).toBe(true);
    expect(compareOursToExcel('err:#DOMAIN! "sqrt of negative"', "#NUM!")).toBe(true);
    expect(compareOursToExcel('err:#CONV! "did not converge"', "#NUM!")).toBe(true);
    expect(compareOursToExcel('err:#OVERFLOW! "overflow"', "#NUM!")).toBe(true);
    expect(compareOursToExcel('err:#SYNTAX! "bad regex"', "#VALUE!")).toBe(true);
    expect(compareOursToExcel('err:#VALUE! "wrong type"', "#NUM!")).toBe(false);

    // Blanks never auto-match Excel 0
    expect(compareOursToExcel("blank:", "0")).toBe(false);

    // Complex numbers match Excel text
    expect(compareOursToExcel("cx:3+4i", '"3+4i"')).toBe(true);
    expect(compareOursToExcel("cx:3+0i", "3")).toBe(true);

    // Lists match 1-row or 1-column Excel arrays; matrices match 2D arrays
    expect(compareOursToExcel("list:num:[1, 2, 3]", "{1,2,3}")).toBe(true);
    expect(compareOursToExcel("list:num:[1, 2, 3]", "{1;2;3}")).toBe(true);
    expect(compareOursToExcel("table:num:[[1, 2], [3, 4]]", "{1,2;3,4}")).toBe(true);
    expect(compareOursToExcel("list:num:[1, 2]", "{1,2;3,4}")).toBe(false);
  });

  it("compares Solenoid values against rule/reference expectations", () => {
    expect(compareOursToOurs("unit:5000 m as km", "unit:5000 m as km")).toBe(true);
    expect(compareOursToOurs("unit:5000 m as km", "unit:5000 m")).toBe(false);
    expect(compareOursToOurs('err:#VALUE! "msg a"', 'err:#VALUE! "msg b"')).toBe(true);
    expect(compareOursToOurs("list:MIXED:[num:1, text:\"a\"]", "list:MIXED:[num:1, text:\"a\"]")).toBe(true);
  });

  it("assigns verdicts accurately", () => {
    expect(computeVerdict(blankCase({ ours: "num:1" }))).toBe("gap");
    expect(computeVerdict(blankCase({ ours: "num:1", excel: "1", truth: "excel" }))).toBe("same");
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel", cite: "[[C44]] dateSerials" }))).toBe("deliberate");
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel", cite: "backlog.md § Engine" }))).toBe("bug");
    expect(computeVerdict(blankCase({ ours: 'list:MIXED:[num:1, text:"a"]', excel: '{1,"a"}', truth: "excel" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: 'list:MIXED:[num:1, text:"a"]', excel: '{1,"a"}', truth: "excel", cite: "backlog: x" }))).toBe("bug");
    expect(computeVerdict(blankCase({ ours: "undef:" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: "text:\"a\"", truth: "rule", expect: "text:\"a\"", cite: "[[C50]]" }))).toBe("same");
    expect(computeVerdict(blankCase({ ours: "text:\"b\"", truth: "rule", expect: "text:\"a\"", cite: "[[C50]]" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: "text:\"a\"", truth: "rule" }))).toBe("gap");
  });

  it("summarizes group counts", () => {
    const groups: Group[] = [
      {
        group: "Examples",
        axis: "examples",
        cite: [],
        cases: [
          blankCase({ ours: "num:1", excel: "1", verdict: "same" }),
          blankCase({ ours: "num:2", verdict: "gap" }),
        ],
      },
    ];
    expect(summarizeRecord(groups)).toEqual({
      groups: 1,
      cases: 2,
      ours: 2,
      excel: 1,
      same: 1,
      deliberate: 0,
      bug: 0,
      gap: 1,
      unexplained: 0,
    });
  });
});

describe("functionRecords UI adapter", () => {
  afterEach(() => {
    cubePopup.close();
  });

  it("hides empty placeholder records and exposes populated ones via index.json", () => {
    expect(hasFunctionRecord("LEFT")).toBe(true);
    expect(hasFunctionRecord("SUM")).toBe(true);
    // Empty placeholder fixture files (`[]`) must not render clickable parity buttons.
    expect(hasFunctionRecord("SLICE")).toBe(false);
    expect(hasFunctionRecord("NOT_A_REAL_FN")).toBe(false);

    const sumSummary = functionRecordSummary("SUM");
    expect(sumSummary).not.toBeNull();
    expect(sumSummary!.cases).toBeGreaterThan(0);
    expect(sumSummary!.ours).toBe(sumSummary!.cases);
    expect(functionRecordTooltip("SUM")).toContain("cases");
    expect(functionRecordTooltip("SLICE")).toBe("No parity cases recorded yet");
  });

  it("keeps non-empty env and cite as compressed Cube list cells and turns empty arrays into blanks", () => {
    const sample: RawRecordGroup[] = [
      {
        group: "Examples",
        axis: "examples",
        cite: ["[[A5]] excelParity", "[[function-records]]"],
        cases: [
          {
            formula: "SUM(a, b)",
            env: ["a=num:1", "b=num:2"],
            ours: "num:3",
            excel: "",
            verdict: "gap",
            truth: "",
            expect: "",
            cite: "",
          },
          {
            formula: "SUM(1, 2)",
            env: [],
            ours: "num:3",
            excel: "",
            verdict: "gap",
            truth: "",
            expect: "",
            cite: "",
          },
        ],
      },
      {
        group: "Empty cite",
        axis: "argument",
        cite: [],
        cases: [],
      },
    ];
    const { cube, caseCubes } = buildRecordCube(sample);
    expect(cube.columns.map((c) => c.name)).toEqual(["group", "axis", "count", "cases", "cite"]);
    expect(cube.columns[2].cells[0]).toBe(2);
    expect(cube.columns[4].cells[0]).toEqual(["[[A5]] excelParity", "[[function-records]]"]);
    expect(cube.columns[4].cells[1]).toBeNull();
    expect(isCubeValue(cube.columns[3].cells[0])).toBe(true);

    const c = caseCubes[0];
    expect(c.columns.map((col) => col.name)).toEqual(["formula", "env", "ours", "excel", "verdict", "truth", "expect", "cite"]);
    expect(c.columns[0].cells[0]).toBe("SUM(a, b)");
    expect(c.columns[1].cells[0]).toEqual(["a=num:1", "b=num:2"]);
    expect(c.columns[1].cells[1]).toBeNull();
    expect(c.columns[2].cells[0]).toBe("num:3");
    expect(c.columns[4].cells[0]).toBe("gap");
  });

  it("auto-drills single-group records straight to the cases Cube while preserving breadcrumb navigation", async () => {
    await openFunctionRecord("ABS");
    const snap = cubePopup.get();
    expect(snap).not.toBeNull();
    expect(snap!.stack.length).toBe(2);
    expect(snap!.stack[0].kind).toBe("cube");
    expect(snap!.stack[0].label).toBe("ABS");
    expect(snap!.stack[1].kind).toBe("cube");
    expect(snap!.stack[1].label).toBe("Examples");
  });

  it("opens multi-group records at the top-level group Cube", async () => {
    await openFunctionRecord("LEFT");
    const snap = cubePopup.get();
    expect(snap).not.toBeNull();
    expect(snap!.stack.length).toBe(1);
    expect(snap!.stack[0].kind).toBe("cube");
    expect(snap!.stack[0].label).toBe("LEFT");
  });
});
