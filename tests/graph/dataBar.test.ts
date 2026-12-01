// [[C118]]
import { describe, it, expect } from "vitest";
import { barScale, barSpan } from "../../src/graph/dataBar";
import { describeAnnotation } from "../../src/graph/frameFormatStore";

describe("data bars", () => {
  it("share one scale per column that always takes in zero", () => {
    expect(barScale([3, 10, 4])).toEqual({ lo: 0, hi: 10 });
    expect(barScale([-5, 15, null, "x", NaN])).toEqual({ lo: -5, hi: 15 });
    expect(barScale([null, "x"])).toBeNull();
    expect(barScale([0, 0])).toBeNull();
  });

  it("run from the zero line to the value, either side, so zero sits at one place on every row", () => {
    const s = { lo: -5, hi: 15 };
    expect(barSpan(15, s)).toEqual({ left: 25, width: 75, zero: 25, negative: false });
    expect(barSpan(-5, s)).toEqual({ left: 0, width: 25, zero: 25, negative: true });
    expect(barSpan(0, s).width).toBe(0);
  });

  it("names itself in the column's format summary", () => {
    expect(describeAnnotation({ format: "decimal", unit: "none", bar: true }, "number")).toMatch(/· Bar$/);
    expect(describeAnnotation({ format: "decimal", unit: "none" }, "number")).not.toMatch(/Bar/);
  });
});
