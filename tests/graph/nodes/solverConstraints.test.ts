// [[B19]] spreadsheetHabits: the Solver's constraints read as Excel writes them, and an incomplete one can't be saved.
import { it, expect } from "vitest";
import { constraintText, draftOf, limitOf, newDraft, draftMissing, relationOptions } from "../../../src/graph/solverConstraints";
import type { SolverLimit } from "../../../src/graph/nodes/optimize";

it("writes each saved constraint as one finished line, in Excel's notation", () => {
  const lines: [SolverLimit, string][] = [
    [{ of: "", by: "Site", sign: "eq", limit: 1 }, "SUM(Amount) = 1, for each Site"],
    [{ of: "Incidents per Yr", by: "Operator", sign: "le", limit: null, limitColumn: "Capacity" }, "SUMPRODUCT(Incidents per Yr, Amount) <= Capacity, for each Operator"],
    [{ measure: "each", of: "", sign: "int", limit: null }, "Amount = integer"],
    [{ measure: "each", of: "", sign: "bin", limit: null }, "Amount = binary"],
    [{ measure: "each", of: "", sign: "le", limit: null, limitColumn: "Max" }, "Amount <= Max"],
    [{ measure: "each", of: "", sign: "semi", limit: 50 }, "Amount = 0 or >= 50"],
    [{ measure: "average", of: "Fat", sign: "le", limit: 0.06 }, "SUMPRODUCT(Fat, Amount) / SUM(Amount) <= 0.06"],
    [{ measure: "share", of: "", where: "Ingredient", is: "Corn", sign: "le", limit: 0.5 }, "Share of SUM(Amount) <= 50%, where Ingredient = Corn"],
    [{ measure: "used", of: "", where: "Area", is: "", sign: "le", limit: 2 }, 'COUNTIF(Amount, ">0") <= 2, where Area is blank'],
  ];
  for (const [l, text] of lines) {
    expect(constraintText(l)).toBe(text);
    // The form reads a saved constraint back unchanged.
    expect(limitOf(draftOf(l))).toEqual(l);
  }
});

it("saves nothing until every field the constraint needs is filled", () => {
  const d = newDraft();
  expect(limitOf(d)).toBe(null);
  expect(draftMissing(d)).toBe("Type the limit");
  expect(limitOf({ ...d, number: "300" })).toEqual({ of: "", sign: "le", limit: 300 });
  const product = { ...d, measure: "sumproduct" as const, number: "300" };
  expect(limitOf(product)).toBe(null);
  expect(draftMissing(product)).toBe("Choose the column");
  expect(limitOf({ ...product, column: "Wood" })).toEqual({ of: "Wood", sign: "le", limit: 300 });
  expect(limitOf({ ...product, column: "Wood", where: "" })).toBe(null);
  expect(limitOf({ ...d, number: "abc" })).toBe(null);
  // A share is typed as a percent, and needs Where or For each.
  expect(limitOf({ ...d, measure: "share", number: "30" })).toBe(null);
  expect(limitOf({ ...d, measure: "share", number: "30%", where: "Blend", is: "House" })).toEqual({ measure: "share", of: "", where: "Blend", is: "House", sign: "le", limit: 0.3 });
});

it("offers integer and binary only on each option's Amount, as Excel's int and bin hold changing cells", () => {
  expect(relationOptions("each").map((o) => o.label)).toEqual(["<=", "=", ">=", "int", "bin", "0 or >="]);
  expect(relationOptions("sum").map((o) => o.label)).toEqual(["<=", "=", ">="]);
  expect(limitOf({ ...newDraft(), measure: "each", relation: "int" })).toEqual({ measure: "each", of: "", sign: "int", limit: null });
});
