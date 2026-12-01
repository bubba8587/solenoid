// [[C100]]
import { describe, it, expect } from "vitest";
import { rowTracks, ROW_TRACK } from "../../src/graph/dashboardRows";

describe("a Dashboard's row heights", () => {
  it("fit a row whose boxes are all one row tall and compact; every other row keeps the floor", () => {
    const placed = [
      { name: "Filters", row: 1, rowSpan: 1 },
      { name: "Kpi", row: 2, rowSpan: 1 },
      { name: "Chart", row: 3, rowSpan: 2 },
      { name: "Search", row: 3, rowSpan: 1 },
    ];
    const compact = (n: string) => n === "Filters" || n === "Search";
    // Row 3 holds a compact box beside a two-row chart, so it keeps the floor.
    expect(rowTracks(placed, compact)).toBe(["max-content", ROW_TRACK, ROW_TRACK, ROW_TRACK].join(" "));
    expect(rowTracks([], compact)).toBe("");
  });
});
