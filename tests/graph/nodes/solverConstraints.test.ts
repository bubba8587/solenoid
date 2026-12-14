// [[B19]] spreadsheetHabits: the Solver's constraints read as Excel writes them, and an incomplete one can't be saved.
import { it, expect } from "vitest";
import { constraintText, draftOf, limitOf, newDraft, draftMissing, relationOptions } from "../../../src/graph/solverConstraints";
import type { SolverLimit } from "../../../src/graph/nodes/optimize";

it("writes each saved constraint as one finished line, in Excel's notation and the variable's name", () => {
  const lines: [SolverLimit, string][] = [
    [{ of: "", by: "Site", sign: "eq", limit: 1 }, "SUM(Covers) per Site must be = 1"],
    [{ of: "Incidents per Yr", by: "Operator", sign: "le", limit: null, limitColumn: "Capacity" }, "SUMPRODUCT(Incidents per Yr, Covers) per Operator must be <= Capacity"],
    [{ measure: "each", of: "", sign: "le", limit: null, limitColumn: "Max" }, "Covers must be <= Max"],
    [{ measure: "each", of: "", sign: "semi", limit: 50 }, "Covers must be = 0 or >= 50"],
    [{ measure: "average", of: "Fat", sign: "le", limit: 0.06 }, "WAVG(Fat, Covers) must be <= 0.06"],
    [{ measure: "share", of: "", where: "Ingredient", is: "Corn", sign: "le", limit: 0.5 }, "% of total of SUM(Covers) where Ingredient = Corn must be <= 50%"],
    [{ measure: "share", of: "", by: "Blend", where: "Bean", is: "Brazil", sign: "le", limit: 0.5 }, "% of total of SUM(Covers) per Blend, where Bean = Brazil must be <= 50%"],
    [{ measure: "used", of: "", where: "Area", is: "", sign: "ne", limit: 2 }, 'COUNTIF(Covers, ">0") where Area = [blank] must be <> 2'],
  ];
  // A Boolean plan sums as 1 and 0 (D108), but COUNTIF's ">0" skips it, so it is counted where TRUE.
  expect(constraintText({ measure: "used", of: "", sign: "le", limit: 2 }, "Funded", true)).toBe("COUNTIF(Funded, TRUE) must be <= 2");
  expect(constraintText({ of: "", sign: "le", limit: 2 }, "Funded", true)).toBe("SUM(Funded) must be <= 2");
  expect(constraintText({ of: "Cost", sign: "le", limit: 9 }, "Funded", true)).toBe("SUMPRODUCT(Cost, Funded) must be <= 9");
  for (const [l, text] of lines) {
    expect(constraintText(l, "Covers")).toBe(text);
    // The form reads a saved constraint back unchanged.
    expect(limitOf(draftOf(l))).toEqual(l);
  }
  expect(constraintText({ of: " covers ", sign: "le", limit: 5 }, "Covers")).toBe("SUM(Covers) must be <= 5");
  expect(constraintText({ measure: "each", of: "Covers", sign: "ge", limit: 2 }, "Covers")).toBe("Covers must be >= 2");
  expect(draftOf({ measure: "each", of: "Covers", sign: "ge", limit: 2 }, "Covers").of).toBe("");
});

it("saves nothing until every field the constraint needs is filled", () => {
  const d = newDraft();
  expect(limitOf(d)).toBe(null);
  expect(draftMissing(d)).toBe("No bound");
  expect(limitOf({ ...d, number: "300" })).toEqual({ of: "", sign: "le", limit: 300 });
  expect(limitOf({ ...d, of: "Wood", number: "300" })).toEqual({ of: "Wood", sign: "le", limit: 300 });
  const average = { ...d, measure: "average" as const, number: "0.06" };
  expect(draftMissing(average)).toBe("No column");
  expect(limitOf({ ...d, of: "Wood", number: "300", where: "" })).toBe(null);
  expect(limitOf({ ...d, number: "abc" })).toBe(null);
  // A share is keyed as a percent, and needs Where or For each.
  expect(limitOf({ ...d, measure: "share", number: "30" })).toBe(null);
  expect(limitOf({ ...d, measure: "share", number: "30%", where: "Blend", is: "House" })).toEqual({ measure: "share", of: "", where: "Blend", is: "House", sign: "le", limit: 0.3 });
});

it("offers <, > and <> only where the measure is a whole number, and 0 or >= only on each option's own variable", () => {
  const labels = (...a: Parameters<typeof relationOptions>) => relationOptions(...a).map((o) => o.label);
  expect(labels("total", "", false)).toEqual(["<=", "=", ">="]);
  expect(labels("total", "", true)).toEqual(["<=", "=", ">=", "<", ">", "<>"]);
  expect(labels("used", "", false)).toEqual(["<=", "=", ">=", "<", ">", "<>"]);
  expect(labels("average", "Fat", true)).toEqual(["<=", "=", ">="]);
  expect(labels("each", "", false)).toEqual(["<=", "=", ">=", "0 or >="]);
  expect(labels("each", "Wood", false)).toEqual(["<=", "=", ">="]);
});

it("saves Where's value as a number on a column of numbers, and won't save text there", () => {
  const d = { ...newDraft(), number: "1", where: "Miles", is: "1,200" };
  const numeric = (c: string) => c === "Miles";
  expect(limitOf(d, numeric)).toMatchObject({ where: "Miles", is: 1200 });
  expect(draftMissing({ ...d, is: ">300" }, numeric)).toBe("Miles holds numbers");
  expect(limitOf({ ...d, is: ">300" }, numeric)).toBe(null);
  // Blank matches a blank cell; a text column keeps the text keyed.
  expect(limitOf({ ...d, is: "" }, numeric)).toMatchObject({ is: "" });
  expect(limitOf({ ...d, where: "Blend", is: "House" }, numeric)).toMatchObject({ is: "House" });
  // Editing it again shows the number.
  expect(draftOf({ of: "", where: "Miles", is: 1200, sign: "le", limit: 1 }).is).toBe("1200");
});

it("holds Where to a relation: = and <> on any column, the orders on a column of numbers", () => {
  const numeric = (c: string) => c === "Miles";
  const d = { ...newDraft(), measure: "each" as const, relation: "eq" as const, number: "0", where: "Miles", is: "300", isOp: "gt" as const };
  const l = limitOf(d, numeric);
  expect(l).toMatchObject({ measure: "each", where: "Miles", is: 300, isOp: "gt", sign: "eq", limit: 0 });
  expect(constraintText(l!, "Covers", true)).toBe("Covers where Miles > 300 must be = 0");
  // = is the default and isn't stored; an order on text, or with no value, isn't saved.
  expect(limitOf({ ...d, isOp: "eq" }, numeric)).not.toHaveProperty("isOp");
  expect(draftMissing({ ...d, where: "Blend", is: "House" }, numeric)).toBe("> needs a column of numbers");
  expect(draftMissing({ ...d, is: "" }, numeric)).toBe("No Where value");
  expect(draftOf(l!).isOp).toBe("gt");
});

it("names a Specific row by typed column values, a number column's saved as a number, and says what's missing", () => {
  const numeric = (c: string) => c === "Miles";
  const d = { ...newDraft(), measure: "row" as const, relation: "eq" as const, number: "1",
    rowKeys: [{ column: "Site", value: "S-123" }, { column: "Miles", value: "1,200" }] };
  const l = limitOf(d, numeric);
  expect(l).toMatchObject({ measure: "row", sign: "eq", limit: 1, row: { Site: "S-123", Miles: 1200 } });
  expect(constraintText(l!, "Covers")).toBe("Covers for Site = S-123, Miles = 1200 must be = 1");
  expect(draftOf(l!).rowKeys).toEqual([{ column: "Site", value: "S-123" }, { column: "Miles", value: "1200" }]);
  expect(draftMissing({ ...d, rowKeys: [{ column: "", value: "" }] }, numeric)).toBe("No row column");
  expect(draftMissing({ ...d, rowKeys: [{ column: "Site", value: " " }] }, numeric)).toBe("No value for Site");
  expect(draftMissing({ ...d, rowKeys: [{ column: "Miles", value: "far" }] }, numeric)).toBe("Miles holds numbers");
  expect(draftMissing({ ...d, rowKeys: [{ column: "Site", value: "a" }, { column: "site", value: "b" }] }, numeric)).toBe("site is named twice");
});
