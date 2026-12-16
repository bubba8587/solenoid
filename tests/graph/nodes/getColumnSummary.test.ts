// [[C137]] datesNeverSerials, [[C25]] firstClassUnits: Get Column's Summary, the table footer's statistics on a card.
import { describe, it, expect } from "vitest";
import { GetColumnNode } from "../../../src/graph/nodes/frame";
import { extractInit } from "../../../src/graph/nodeInit";
import { isSolDate } from "../../../src/graph/dateValue";
import { isSolError } from "../../../src/graph/errorValue";
import { isUnitCell, magnitudeOf } from "../../../src/graph/unitValue";
import { displayMagnitudeOf } from "../../../src/graph/unitBridge";
import { summarizeColumns, footerStatValue } from "../../../src/graph/components/tableFooterStats";

type Col = { name: string; type: string; values: unknown[]; unit?: unknown };
const frame = (columns: Col[]) => ({ __frame: true, columns }) as never;
const t = frame([
  { name: "Site", type: "string", values: ["a", "b", "b", null] },
  { name: "Hours", type: "number", values: [1.5, 2, 3, null] },
  { name: "Due", type: "date", values: [46027, 46082, 46054, null] },
  { name: "Done", type: "logical", values: [true, false, true, null] },
]);
const summary = (name: string, init: ConstructorParameters<typeof GetColumnNode>[0] = {}) => {
  const n = new GetColumnNode(init);
  n.stringLiterals.name = name;
  return n.data({ frame: [t] }).summary as unknown;
};

describe("Get Column's Summary", () => {
  it("defaults to its type's footer statistic: Sum on numbers, Count otherwise", () => {
    expect(summary("Hours")).toBe(6.5);
    expect(summary("Site")).toBe(3);
    expect(summary("Done", { stat: "checked" })).toBe(2);
  });

  it("gives what the table footer gives for the same column", () => {
    const [hours] = summarizeColumns([{ type: "number", values: [1.5, 2, 3, null] }])!;
    for (const stat of ["sum", "avg", "min", "max", "median", "range", "stddev", "count", "distinct", "blank"] as const) {
      expect(summary("Hours", { stat })).toBe(footerStatValue(stat, hours));
    }
  });

  it("keeps a date a date, and a column's unit on an amount", () => {
    const late = summary("Due", { stat: "latest" });
    expect(isSolDate(late) && Math.floor(late.__date)).toBe(46082);
    const kg = frame([{ name: "Mass", type: "number", values: [1, 2], unit: { dim: { mass: 1 }, display: "kg" } }]);
    const n = new GetColumnNode({ stat: "sum" });
    n.stringLiterals.name = "Mass";
    const total = n.data({ frame: [kg] }).summary;
    expect(isUnitCell(total)).toBe(true);
    // In the column's own unit: 3 kg, not the read cells' base SI and not 0.
    expect(magnitudeOf(total)).toBe(3);
    const usd = frame([{ name: "Cost", type: "number", values: [1200, 300], unit: { dim: { currency: 1 }, display: "usd" } }]);
    const m = new GetColumnNode({ stat: "avg" });
    m.stringLiterals.name = "Cost";
    expect(magnitudeOf(m.data({ frame: [usd] }).summary)).toBe(750);
  });

  it("refuses a sum of temperature readings and gives their spread as a kelvin difference", () => {
    const temps = frame([
      { name: "Temp", type: "number", values: [20, 30], unit: { dim: { temperature: 1 }, display: "degC" } },
    ]);
    const stat = (s: "sum" | "avg" | "range") => {
      const n = new GetColumnNode({ stat: s });
      n.stringLiterals.name = "Temp";
      return n.data({ frame: [temps] }).summary as unknown;
    };
    expect(isSolError(stat("sum")) && (stat("sum") as { code: string }).code).toBe("#POINT!");
    const avg = stat("avg");
    expect(isUnitCell(avg) && avg.display).toBe("degC");
    expect(isUnitCell(avg) && displayMagnitudeOf(avg)).toBeCloseTo(25);
    const range = stat("range");
    expect(isUnitCell(range) && range.display).toBeFalsy();
    expect(isUnitCell(range) && range.value).toBeCloseTo(10);
  });

  it("falls back to the read type's default when its pick doesn't fit, as the footer does", () => {
    expect(summary("Site", { stat: "sum" })).toBe(3);
    expect(summary("Hours", { stat: "sum", readAs: "text" })).toBe(3);
  });

  it("saves its statistic", () => {
    expect(extractInit(new GetColumnNode({ stat: "median" }))).toMatchObject({ stat: "median" });
  });
});
