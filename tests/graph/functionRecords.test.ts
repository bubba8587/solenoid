// [[A5]] excelParity, [[function-records]]
import { describe, expect, it, afterEach } from "vitest";
import {
  compareOursToExcel,
  compareOursToOurs,
  computeVerdict,
  purposeOf,
  parseExcelComplex,
  sameNum15,
  summarizeRecord,
} from "../../scripts/function-records/compare";
import { groupsOf, rowsOf, type Case, type Group } from "../../scripts/function-records/records";
import { explainUnanswered } from "../../scripts/function-records/explain";
import {
  buildRecordCube,
  functionRecordSummary,
  functionRecordTooltip,
  hasFunctionRecord,
  openFunctionRecord,
  type RawRecordRow,
} from "../../src/graph/functionRecords";
import { cubePopup } from "../../src/graph/cubePopupStore";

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
    expect(computeVerdict(blankCase({ ours: "num:1" }))).toBe("pending");
    expect(computeVerdict(blankCase({ ours: "num:1", excel: "1", truth: "excel" }))).toBe("same");
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel", cite: "[[C44]] dateSerials" }))).toBe("date");
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel", cite: "backlog.md § Engine" }))).toBe("bug");
    expect(computeVerdict(blankCase({ ours: 'list:MIXED:[num:1, text:"a"]', excel: '{1,"a"}', truth: "excel" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: 'list:MIXED:[num:1, text:"a"]', excel: '{1,"a"}', truth: "excel", cite: "backlog: x" }))).toBe("bug");
    expect(computeVerdict(blankCase({ ours: "undef:" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: "text:\"a\"", truth: "rule", expect: "text:\"a\"", cite: "[[C50]]" }))).toBe("same");
    expect(computeVerdict(blankCase({ ours: "text:\"b\"", truth: "rule", expect: "text:\"a\"", cite: "[[C50]]" }))).toBe("unexplained");
    expect(computeVerdict(blankCase({ ours: "text:\"a\"", truth: "rule" }))).toBe("pending");
  });

  it("summarizes group counts", () => {
    const groups: Group[] = [
      {
        group: "Examples",
        axis: "examples",
        cite: [],
        cases: [
          blankCase({ ours: "num:1", excel: "1", verdict: "same" }),
          blankCase({ ours: "num:2", verdict: "pending" }),
        ],
      },
    ];
    expect(summarizeRecord(groups)).toEqual({
      groups: 1,
      cases: 2,
      ours: 2,
      excel: 1,
      same: 1,
      different: 0,
      purposes: {},
      bug: 0,
      extends: 0,
      untestable: 0,
      pending: 1,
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

  it("a record's Cube is its rows: env as compressed list cells, a group column only where there are groups", () => {
    const rows: RawRecordRow[] = [
      { formula: "SUM(a, b)", env: ["a=num:1", "b=num:2"], ours: "num:3", excel: "", verdict: "pending", truth: "", expect: "", cite: "" },
      { formula: "SUM(1)", env: [], ours: "num:1", excel: "1", verdict: "same", truth: "excel", expect: "", cite: "" },
    ];
    const cube = buildRecordCube(rows);
    expect(cube.columns.map((col) => col.name)).toEqual(["formula", "env", "ours", "excel", "verdict", "cite"]);
    const ruled = buildRecordCube([{ ...rows[0], truth: "rule", expect: "num:3" }]);
    expect(ruled.columns.map((col) => col.name)).toEqual(["formula", "env", "ours", "excel", "verdict", "truth", "expect", "cite"]);
    expect(cube.columns[0].cells[0]).toBe("SUM(a, b)");
    expect(cube.columns[1].cells[0]).toEqual(["a=num:1", "b=num:2"]);
    expect(cube.columns[1].cells[1]).toBeNull();
    expect(cube.columns[4].cells[0]).toBe("pending");
    const grouped = buildRecordCube(rows.map((r, i) => ({ ...r, group: i ? "1. number1" : "Examples" })));
    expect(grouped.columns[0].name).toBe("group");
    expect(grouped.columns[0].cells).toEqual(["Examples", "1. number1"]);
  });

  it("opens a record as one Cube of its rows, with nothing to drill through", async () => {
    for (const fn of ["ABS", "LEFT"]) {
      await openFunctionRecord(fn);
      const snap = cubePopup.get();
      expect(snap!.stack.length, fn).toBe(1);
      expect(snap!.stack[0].label).toBe(fn);
    }
  });

  it("a difference on purpose is named by its reason, read off the rule it cites", () => {
    expect(purposeOf("[[D86]] blankRoles: a blank input is missing data")).toBe("blank");
    expect(purposeOf("[[C10]] socketLattice: text is never read as a number")).toBe("text");
    expect(purposeOf("[[E20]] pointError: a date is a point in time")).toBe("date");
    expect(purposeOf("An error argument answers that error once ([[formula-language#The dispatch ladder]], step 8)")).toBe("error");
    expect(purposeOf("[[formula-language#Argument routing]]: TEXTSPLIT answers a list for each text")).toBe("shape");
    expect(purposeOf("[[excel-divergences#Names]]: no cell references")).toBe("scope");
    expect(purposeOf("[[A6]] divergeByDesign: a rule no reason names")).toBeNull();
    expect(computeVerdict(blankCase({ ours: "num:2", excel: "1", truth: "excel", cite: "[[A6]] divergeByDesign" }))).toBe("unexplained");
  });

  it("a case without an Excel answer says why: untestable, beyond Excel, both refusing, or not yet asked", () => {
    const at = (formula: string, ours: string, env: string[] = []) => blankCase({ formula, ours, env });
    expect(explainUnanswered("SEQUENCE", at("SEQUENCE(2000000)", "err:#OVERFLOW! \"x\""), "builds a huge array or text, which Excel may never finish"))
      .toEqual({ verdict: "untestable", cite: "Excel's engine can't test this: the case builds a huge array or text, which Excel may never finish" });
    expect(explainUnanswered("SQRT", at("SQRT(4, 5)", 'err:#SYNTAX! "SQRT takes at most 1 argument"'), null).verdict).toBe("same");
    expect(explainUnanswered("SIN", at("SIN()", "num:0"), "calls SIN with 0 arguments, a count Excel refuses").verdict).toBe("extends");
    expect(explainUnanswered("LEFT", at("LEFT(u, 2)", "err:#UNIT! \"x\"", ["u=unit:5 m"]), "a value with a unit, which Excel has no form for").verdict).toBe("extends");
    expect(explainUnanswered("HASH", at('HASH("abc")', 'text:"ba78"'), null).verdict).toBe("extends");
    expect(explainUnanswered("ABS", at("ABS(1)", "num:1"), null)).toMatchObject({ verdict: "pending" });
  });

  it("records round-trip between rows on disk and groups in memory", () => {
    const groups = groupsOf([
      { formula: "A", env: [], excel: "", ours: "", expect: "", truth: "", verdict: "", cite: "" },
    ]);
    expect(groups.map((g) => [g.group, g.axis])).toEqual([["Examples", "examples"]]);
    expect(rowsOf(groups)[0]).not.toHaveProperty("group");
    // An empty expect isn't written, and reads back as "".
    expect(rowsOf(groups)[0]).not.toHaveProperty("expect");
    expect(groups[0].cases[0].expect).toBe("");
    const two = groupsOf([
      { group: "Examples", formula: "A", env: [], excel: "", ours: "", expect: "", truth: "", verdict: "", cite: "" },
      { group: "2. digits", formula: "B", env: [], excel: "", ours: "", expect: "", truth: "", verdict: "", cite: "" },
    ]);
    expect(two.map((g) => [g.group, g.axis])).toEqual([["Examples", "examples"], ["2. digits", "argument"]]);
    expect(rowsOf(two).map((r) => r.group)).toEqual(["Examples", "2. digits"]);
  });
});
