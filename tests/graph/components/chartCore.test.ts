// [[C100]] chartIsAValue, [[B2]] webTryDesktopFull, [[C24]]
import { textWidth } from "../../../src/graph/components/textWidth";
import { describe, it, expect } from "vitest";
import { axisTick, niceBounds, tickUnit, categoryAxisWidth, compactTick, tickWithUnit, valueAxisWidth, valueTickFormat, toSeries, partSlices, spotlightIndex, logTicks, legendRows, dateTicks, endTicks, fitTicks, slantedLabels, facetGrid } from "../../../src/graph/components/chartCore";
import { solError } from "../../../src/graph/errorValue";

describe("axisTick", () => {
  it("snaps float / precision noise to the clean value (a 'really 3' reads as 3)", () => {
    expect(axisTick(3.0000000004)).toBe("3");
    expect(axisTick(2.9999999998)).toBe("3");
    expect(axisTick(0.1 + 0.2)).toBe("0.3"); // 0.30000000000000004
    expect(axisTick(3)).toBe("3");
    expect(axisTick(1234.5)).toBe("1234.5"); // no trailing zeros
    expect(axisTick(3.14159)).toBe("3.14159"); // real precision kept
  });
  it("returns empty string for non-finite", () => {
    expect(axisTick(NaN)).toBe("");
    expect(axisTick(Infinity)).toBe("");
  });
});

describe("compactTick", () => {
  it("keeps three significant figures and scales past a thousand, so a value axis fits its gutter", () => {
    expect(compactTick(0)).toBe("0");
    expect(compactTick(0.125)).toBe("0.125");
    expect(compactTick(800)).toBe("800");
    expect(compactTick(1500)).toBe("1.5K");
    expect(compactTick(150000)).toBe("150K");
    expect(compactTick(1234567)).toBe("1.23M");
    expect(compactTick(-2500000000)).toBe("-2.5B");
  });
  it("rounds before it picks the unit, so a value just under a boundary takes the next one", () => {
    expect(compactTick(999.5)).toBe("1K");
    expect(compactTick(999999)).toBe("1M");
    expect(compactTick(-999.7)).toBe("-1K");
    expect(compactTick(2.5e12)).toBe("2.5T");
  });
  it("keeps the decimals its axis's step needs, so close ticks stay apart", () => {
    expect([100000, 100250, 100500].map((n) => compactTick(n, 250))).toEqual(["100K", "100.25K", "100.5K"]);
    expect([0.1, 0.1001, 0.1002].map((n) => compactTick(n, 0.0001))).toEqual(["0.1", "0.1001", "0.1002"]);
    expect(compactTick(150000, 50000)).toBe("150K");
    expect(compactTick(0, 250)).toBe("0");
  });
  it("valueTickFormat reads the step from the axis's ticks, or from round ticks over the values", () => {
    expect([100000, 100500].map(valueTickFormat([], [100000, 100500, 101000]))).toEqual(["100K", "100.5K"]);
    const fmt = valueTickFormat([100000, 100480, null, "x"]);
    expect([100000, 100100, 100200].map(fmt)).toEqual(["100K", "100.1K", "100.2K"]);
    expect([0, 25000, 50000].map(valueTickFormat([0, 50000]))).toEqual(["0", "25K", "50K"]);
  });
  it("returns empty string for non-finite", () => {
    expect(compactTick(NaN)).toBe("");
    expect(compactTick(Infinity)).toBe("");
  });
});

describe("valueAxisWidth", () => {
  it("fits the widest tick as the axis writes it, at least three characters, plus an axis title", () => {
    expect(valueAxisWidth([0, 1, 2], 1)).toBe(26);
    expect(valueAxisWidth([0, 1, 2], 1, true)).toBe(40);
    expect(valueAxisWidth([], 1)).toBe(26);
    expect(valueAxisWidth([-4.5e6, 0], 1, false, () => "-$4.5M")).toBe(42);
  });
  it("scales with the font, and a narrow range's longer ticks fit", () => {
    expect(valueAxisWidth([0, 1, 2], 2)).toBeGreaterThan(valueAxisWidth([0, 1, 2], 1));
    const v = [100000, 100480];
    expect(valueAxisWidth(v, 1, false, valueTickFormat(v))).toBeGreaterThan(valueAxisWidth(v, 1));
  });
});

describe("a pinned value axis's ticks", () => {
  it("ends on the bounds and steps through zero", () => {
    expect(endTicks(0, 100)).toEqual([0, 25, 50, 75, 100]);
    expect(endTicks(-50000, 200000)).toEqual([-50000, 0, 50000, 100000, 150000, 200000]);
  });
  it("a short axis thins to every k-th tick and keeps zero", () => {
    const ticks = [-50, 0, 50, 100, 150, 200];
    expect(fitTicks(ticks, 200, 1)).toEqual(ticks);
    expect(fitTicks(ticks, 50, 1)).toEqual([0, 100, 200]);
    expect(fitTicks(undefined, 40, 1)).toBeUndefined();
  });
});

describe("slantedLabels", () => {
  it("takes the height its text needs, and cuts the text at the height allowed", () => {
    const free = slantedLabels(["East Industrial Park"], -90, 400, 1, 1000);
    expect(free).toMatchObject({ interval: 0 });
    expect(free.room).toBeGreaterThanOrEqual(textWidth("East Industrial Park", 9));
    const tight = slantedLabels(["East Industrial Park"], -90, 400, 1, 60);
    expect(tight.height).toBe(60);
    expect(tight.room).toBeLessThan(free.room);
  });
  it("skips labels that would touch", () => {
    expect(slantedLabels(Array.from({ length: 100 }, () => "Name"), -45, 300, 1, 100).interval).toBeGreaterThan(0);
  });
});

describe("facetGrid", () => {
  it("shows every panel where they fit, and only the rows with room in a short box", () => {
    expect(facetGrid(4, 300, 200)).toMatchObject({ cols: 2, shown: 4 });
    const small = facetGrid(50, 300, 150);
    expect(small.shown).toBeLessThan(50);
    expect(small.shown % small.cols).toBe(0);
  });
  it("a set wrap decides the columns", () => {
    expect(facetGrid(6, 600, 400, 3).cols).toBe(3);
  });
});

describe("toSeries", () => {
  it("drops non-finite / error / null cells, keeping ORIGINAL indices (labels stay aligned)", () => {
    expect(toSeries([10, null, 30])).toEqual([{ i: 0, v: 10 }, { i: 2, v: 30 }]);
    expect(toSeries([1, NaN, Infinity, 4])).toEqual([{ i: 0, v: 1 }, { i: 3, v: 4 }]);
    expect(toSeries([1, solError("#DIV/0!", "x") as unknown as number, 3])).toEqual([{ i: 0, v: 1 }, { i: 2, v: 3 }]);
  });
  it("handles a scalar, null, and a bare error without throwing", () => {
    expect(toSeries(5)).toEqual([{ i: 0, v: 5 }]);
    expect(toSeries(null)).toEqual([]);
    expect(toSeries(solError("#DIV/0!", "x"))).toEqual([]);
  });
});

describe("partSlices", () => {
  it("a pie drops zero and negative slices and keeps each slice's row index", () => {
    expect(partSlices("pie", toSeries([10, -5, 0, 3]))).toEqual([{ i: 0, v: 10 }, { i: 3, v: 3 }]);
  });

  it("a funnel or radial drops a negative stage and keeps a zero one", () => {
    for (const op of ["funnel", "radialbar"] as const) {
      expect(partSlices(op, toSeries([10, -5, 0, 3]))).toEqual([{ i: 0, v: 10 }, { i: 2, v: 0 }, { i: 3, v: 3 }]);
    }
  });

  it("leaves an axis figure's series whole", () => {
    expect(partSlices("column", toSeries([10, -5]))).toEqual([{ i: 0, v: 10 }, { i: 1, v: -5 }]);
  });
});

describe("spotlightIndex", () => {
  it("keeps the picked series while it holds its slot", () => {
    expect(spotlightIndex({ index: 1, name: "b" }, ["a", "b", "c"])).toBe(1);
  });
  it("follows the picked name when the series reorder", () => {
    expect(spotlightIndex({ index: 2, name: "c" }, ["c", "a", "b"])).toBe(0);
  });
  it("drops a spotlight whose series is gone, so nothing dims", () => {
    expect(spotlightIndex({ index: 2, name: "c" }, ["a", "b"])).toBeNull();
  });
  it("drops a moved spotlight whose name is ambiguous", () => {
    expect(spotlightIndex({ index: 2, name: "" }, ["", ""])).toBeNull();
  });
});

describe("categoryAxisWidth", () => {
  it("fits the widest label, at least 18, at most a third of the width", () => {
    expect(categoryAxisWidth(["1", "2"], 300, 1)).toBe(18);
    expect(categoryAxisWidth(["North America", "EU"], 300, 1)).toBe(12 + Math.ceil(textWidth("North America", 9)));
    expect(categoryAxisWidth(["x".repeat(80)], 300, 1)).toBe(100);
  });
  it("keeps room for an axis title", () => {
    expect(categoryAxisWidth(["a"], 300, 1, true)).toBe(32);
  });
});

describe("logTicks", () => {
  it("marks 1, 2 and 5 of each decade, and only the 1s past four decades", () => {
    expect(logTicks(100, 10000)).toEqual([100, 200, 500, 1000, 2000, 5000, 10000]);
    expect(logTicks(1, 1e6)).toEqual([1, 10, 100, 1000, 10000, 100000, 1e6]);
    expect(logTicks(0, 10)).toEqual([]);
  });
});

describe("legendRows", () => {
  it("wraps entries onto as many rows as the width needs", () => {
    const names = ["Alpha", "Beta", "Gamma", "Delta"];
    expect(legendRows(names, 1000, 1)).toBe(1);
    expect(legendRows(names, 90, 1)).toBe(2);
    expect(legendRows(names, 10, 1)).toBe(4);
    expect(legendRows([], 100, 1)).toBe(1);
    expect(legendRows(names, 10, 1, 2)).toBe(2);
  });
});

describe("dateTicks", () => {
  const serial = (y: number, m: number, d = 1) => Date.UTC(y, m, d) / 86400000 + 25569;
  it("ticks each year start, widening the step to fit", () => {
    const span = dateTicks(serial(2014, 0), serial(2026, 9), 7);
    expect(span.byYear).toBe(true);
    expect(span.ticks).toEqual([2014, 2016, 2018, 2020, 2022, 2024, 2026].map((y) => serial(y, 0)));
  });
  it("ticks month starts under three years", () => {
    const span = dateTicks(serial(2025, 0, 15), serial(2025, 6, 2), 12);
    expect(span.byYear).toBe(false);
    expect(span.ticks).toEqual([1, 2, 3, 4, 5, 6].map((m) => serial(2025, m)));
  });
});

describe("a value axis wears the unit its values share", () => {
  it("a currency goes before the number, inside the minus; any other unit after", () => {
    expect(tickWithUnit("15M", "usd")).toBe("$15M");
    expect(tickWithUnit("-5M", "usd")).toBe("-$5M");
    expect(tickWithUnit("40", "km")).toBe("40 km");
    expect(tickWithUnit("40", undefined)).toBe("40");
    expect(valueTickFormat([0, 15e6], undefined, "usd")(1e7)).toBe("$10M");
  });
});

describe("which unit a value axis's ticks wear", () => {
  it("a currency's sign; any other unit is left off the axis", () => {
    expect(tickUnit("usd")).toBe("usd");
    expect(tickUnit("km")).toBeUndefined();
    expect(tickUnit(undefined)).toBeUndefined();
  });
});

describe("niceBounds", () => {
  it("rounds a range out to the step its ticks are drawn at", () => {
    expect(niceBounds(0, 63812)).toEqual([0, 80000]);
    expect(niceBounds(-3220000, 8160000)).toEqual([-5000000, 10000000]);
    expect(niceBounds(0, 60000)).toEqual([0, 60000]);
    expect(niceBounds(5, 5)).toEqual([5, 5]);
  });
});
