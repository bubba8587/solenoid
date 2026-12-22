// [[B11]] maximalMerge
import { solDate } from "../../../src/graph/dateValue";
import { cellImageSrc } from "../../../src/graph/recordLayout";
import { describe, it, expect } from "vitest";
import {
  SparklineNode, ChartNode, MermaidNode, GaugeNode, ChartBuilderNode, SurfaceNode,
  BoxplotNode, CalendarHeatmapNode, ProportionNode, 
  HistogramNode, KpiNode, WaterfallNode,
  RecordNode, CardsNode, parseRecordLayout, recordImageSrc,
} from "../../../src/graph/nodes/visual";
import { CHART_BUILDER_FIELDS } from "../../../src/graph/nodes/visual";
import { CHART_BUILDER_TARGETS, CHART_TARGET_LIST } from "../../../src/graph/nodes/chartOptions";
import type { XYPayload, BoxplotPayload, CalHeatPayload, ProportionPayload, RecordPayload } from "../../../src/graph/chartValue";
import type { FrameValue, FrameColumn } from "../../../src/graph/frame";
import { XYPadNode } from "../../../src/graph/nodes/control";
import { ValueInputNode } from "../../../src/graph/nodes/control";
import { extractInit } from "../../../src/graph/nodeInit";
import { pasteCopy } from "../fixtures/pasteCopy";
import { jsDateToSerial, parseDate } from "../../../src/graph/nodes/date";
import type { ChartValue } from "../../../src/graph/chartValue";
const draw = (n: ChartNode, inputs: Parameters<ChartNode["data"]>[0]) => n.data(inputs) as { chart: ChartValue };
import { isSolError, type SolError } from "../../../src/graph/errorValue";
import { fromUnit } from "../../../src/graph/unitValue";
import { fcUnitToUnit } from "../../../src/graph/dimension";
import { columnUnitFromSpec } from "../../../src/graph/unitColumn";
import { isMermaidValue } from "../../../src/graph/mermaidValue";

describe("visual nodes", () => {
  it("Sparkline emits a chart value; Chart emits a first-class chart value", () => {
    const sp = new SparklineNode({ op: "column" });
    expect(sp.data({ values: [[1, 2, 3]] }).chart).toMatchObject({ __chart: true, op: "column", values: [1, 2, 3] });
    expect(sp.data({}).chart).toMatchObject({ __chart: true, values: [] });
    // legacy "bar" migrates to "column"; retired "area" → "line"
    expect(new SparklineNode({ op: "bar" as "column" }).op).toBe("column");
    expect(new SparklineNode({ op: "area" as "line" }).op).toBe("line");
    // win/loss renders as a column chart of the signs (+1 / −1 / 0)
    expect(new SparklineNode({ op: "winloss" }).data({ values: [[3, -2, 0, 5]] }).chart)
      .toMatchObject({ op: "column", values: [1, -1, 0, 1] });

    // A Chart is a terminal figure — its output is the `chart` object value
    // (op + values + options), the thing a Report renders inline, NOT a
    // numlist pass-through (nothing consumed that; a chart is a sink).
    const ch = new ChartNode({ op: "line" });
    expect(draw(ch, { values: [[4, 5]] })).toEqual({
      // A plain list gives no labels/series — just the values figure.
      chart: { __chart: true, op: "line", values: [4, 5], options: {}, title: "Chart" },
    });
  });

  it("Chart parses its Options socket into chartOptions", () => {
    const ch = new ChartNode();
    draw(ch, { values: [[1, 2]], options: ["title=Hi;color=red;grid=off;ylim=0,9"] });
    expect(ch.chartOptions).toEqual({ title: "Hi", color: "red", grid: false, ymin: 0, ymax: 9 });
    // no options wired → empty (Sparkline-equivalent look)
    draw(ch, { values: [[1, 2]] });
    expect(ch.chartOptions).toEqual({});
  });

  it("radar reads a frame transposed: number columns are spokes, rows are series", () => {
    const frame: FrameValue = { __frame: true, columns: [
      { name: "Laptop", type: "string", values: ["A", "B"] },
      { name: "Speed", type: "number", values: [9, 6] },
      { name: "Price", type: "number", values: [1800, 1400] },
    ] };
    const out = draw(new ChartNode({ op: "radar" }), { values: [frame] }).chart;
    expect(out.labels).toEqual(["Speed", "Price"]);       // spokes = the number columns
    expect(out.series).toEqual([
      { name: "A", values: [9, 1800] },                    // one polygon per row, named by col 0
      { name: "B", values: [6, 1400] },
    ]);
    // A cartesian chart keeps the other orientation: col 0 labels, columns are series.
    const bar = draw(new ChartNode({ op: "bar" }), { values: [frame] }).chart;
    expect(bar.labels).toEqual(["A", "B"]);
    expect(bar.series).toEqual([
      { name: "Speed", values: [9, 6] },
      { name: "Price", values: [1800, 1400] },
    ]);
  });

  it("a chart's labels read as their column's format shows them", () => {
    const f: FrameValue = { __frame: true, columns: [
      { name: "Month", type: "date", values: [46082, 46113], format: { format: "date_custom", customPattern: "MMM YYYY", unit: "none" } },
      { name: "Cost", type: "number", values: [5, 7] },
    ] };
    expect(draw(new ChartNode({ op: "column" }), { values: [f] }).chart.labels).toEqual(["Mar 2026", "Apr 2026"]);
  });

  it("facet splits a chart into small multiples on one shared range, the facet column left out", () => {
    const f: FrameValue = { __frame: true, columns: [
      { name: "Company", type: "string", values: ["LLC", "LLC", "GA", "GA"] },
      { name: "Month", type: "string", values: ["Jan", "Feb", "Jan", "Feb"] },
      { name: "Cost", type: "number", values: [5, 8, -2, 9] },
    ] };
    const out = draw(new ChartNode({ op: "column" }), { values: [f], options: ["facet=Company;wrap=2"] }).chart;
    const p = out.payload as { kind: string; panels: { title: string; labels?: unknown[]; values: unknown }[]; range?: number[] };
    expect(p.kind).toBe("facet");
    expect(p.panels.map((x) => x.title)).toEqual(["LLC", "GA"]);
    expect(p.panels[1]).toMatchObject({ labels: ["Jan", "Feb"], values: [-2, 9] });
    expect(p.range).toEqual([-2, 9]);
    expect(out.options.wrap).toBe(2);
    const gone = draw(new ChartNode({ op: "column" }), { values: [f], options: ["facet=company"] }).chart as unknown;
    expect(gone).toMatchObject({ __solError: true, code: "#REF!" });
  });

  it("facet panels share a right axis too, for the series the option names in any case", () => {
    const f: FrameValue = { __frame: true, columns: [
      { name: "Region", type: "string", values: ["E", "E", "W", "W"] },
      { name: "Month", type: "string", values: ["Jan", "Feb", "Jan", "Feb"] },
      { name: "Revenue", type: "number", values: [120, -30, 200, null] },
      { name: "Rate", type: "number", values: [0.1, 0.4, 0.2, 0.3] },
    ] };
    const out = draw(new ChartNode({ op: "line" }), { values: [f], options: ["facet=Region;secondary_y=rate"] }).chart;
    expect(out.options.secondary_y).toEqual(["Rate"]);
    expect(out.payload).toMatchObject({ range: [-30, 200], range2: [0, 0.4] });
    // Every series on the right leaves one axis.
    const all = draw(new ChartNode({ op: "line" }), { values: [f], options: ["facet=Region;secondary_y=Revenue,Rate"] }).chart;
    expect(all.payload).toMatchObject({ range: [-30, 200] });
    expect(all.payload).not.toHaveProperty("range2");
  });

  it("a facet column with more than 60 values is refused by name", () => {
    const f = (n: number): FrameValue => ({ __frame: true, columns: [
      { name: "ID", type: "string", values: Array.from({ length: n }, (_, i) => `id ${i}`) },
      { name: "Cost", type: "number", values: Array.from({ length: n }, (_, i) => i) },
    ] });
    const at = (n: number) => draw(new ChartNode({ op: "column" }), { values: [f(n)], options: ["facet=ID"] }).chart as unknown;
    expect(at(60)).toHaveProperty("payload.panels.length", 60);
    expect(at(61)).toMatchObject({ __solError: true, code: "#VALUE!", message: expect.stringMatching(/"ID".*60/) });
  });

  it("a later secondary_y=False undoes an earlier True", () => {
    const ch = new ChartNode();
    draw(ch, { values: [[1, 2]], options: ["secondary_y=True;secondary_y=False"] });
    expect(ch.chartOptions).toEqual({});
  });

  it("a pie with more than one series is an error, and facet draws a pie for each", () => {
    const costs: FrameValue = { __frame: true, columns: [
      { name: "ID", type: "string", values: ["TB-1", "TB-2"] },
      { name: "Building", type: "number", values: [70, 50] },
      { name: "Site", type: "number", values: [30, 50] },
    ] };
    const two = draw(new ChartNode({ op: "pie" }), { values: [costs], options: ["plotby=rows"] }).chart as unknown;
    expect(two).toMatchObject({ __solError: true, code: "#VALUE!" });
    expect(String((two as { message: string }).message)).toMatch(/2 rows.*facet/);
    // A pie per project: each panel is one row, and with the facet column gone every column is a value.
    const per = draw(new ChartNode({ op: "pie" }), { values: [costs], options: ["plotby=rows;facet=ID"] }).chart;
    const panels = (per.payload as { panels: { title: string; labels?: unknown[]; values: unknown }[] }).panels;
    expect(panels.map((p) => p.title)).toEqual(["TB-1", "TB-2"]);
    expect(panels[0]).toMatchObject({ labels: ["Building", "Site"], values: [70, 30] });
  });

  it("plotby picks whether the series run down the columns or across the rows", () => {

    const costs: FrameValue = { __frame: true, columns: [
      { name: "ID", type: "string", values: ["TB-1"] },
      { name: "Building", type: "number", values: [70] },
      { name: "Site", type: "number", values: [20] },
      { name: "Signage", type: "number", values: [10] },
    ] };
    // Read across its one row, a pie draws a slice per column and names the row it drew.
    const pie = draw(new ChartNode({ op: "pie" }), { values: [costs], options: ["plotby=rows"] }).chart;
    expect(pie.labels).toEqual(["Building", "Site", "Signage"]);
    expect(pie.values).toEqual([70, 20, 10]);
    expect(pie.options.title).toBe("TB-1");
    expect(draw(new ChartNode({ op: "pie" }), { values: [costs], options: ["plotby=rows;title=Mine"] }).chart.options.title).toBe("Mine");
    // Unasked, the shape never decides: read by columns, a one-row frame of three number columns is three series,
    // which a pie refuses rather than drawing the first.
    expect(draw(new ChartNode({ op: "pie" }), { values: [costs] }).chart).toMatchObject({ __solError: true, code: "#VALUE!" });
    // A long label, value frame: a slice per row.
    const long: FrameValue = { __frame: true, columns: [
      { name: "Phase", type: "string", values: ["Building", "Site", "Signage"] },
      { name: "Cost", type: "number", values: [70, 20, 10] },
    ] };
    const slices = draw(new ChartNode({ op: "pie" }), { values: [long] }).chart;
    expect(slices.labels).toEqual(["Building", "Site", "Signage"]);
    expect(slices.options.title).toBeUndefined();
    // Asked for, any series chart flips, and a radar can read the other way.
    const two: FrameValue = { __frame: true, columns: [
      { name: "Laptop", type: "string", values: ["A", "B"] },
      { name: "Speed", type: "number", values: [9, 6] },
      { name: "Price", type: "number", values: [1800, 1400] },
    ] };
    const bar = draw(new ChartNode({ op: "bar" }), { values: [two], options: ["plotby=rows"] }).chart;
    expect(bar.labels).toEqual(["Speed", "Price"]);
    expect(bar.series).toEqual([{ name: "A", values: [9, 1800] }, { name: "B", values: [6, 1400] }]);
    const radar = draw(new ChartNode({ op: "radar" }), { values: [two], options: ["plotby=columns"] }).chart;
    expect(radar.labels).toEqual(["A", "B"]);
    // The right axis takes a row's name when the series are rows.
    const col = draw(new ChartNode({ op: "column" }), { values: [two], options: ["plotby=rows;secondary_y=b"] }).chart;
    expect(col.options.secondary_y).toEqual(["B"]);
  });

  it("bubble names its axes after the x/y columns unless the options label them", () => {
    const frame: FrameValue = { __frame: true, columns: [
      { name: "Spend", type: "number", values: [12, 25] },
      { name: "Return", type: "number", values: [18, 32] },
      { name: "Reach", type: "number", values: [40, 90] },
    ] };
    const out = draw(new ChartNode({ op: "bubble" }), { values: [frame] }).chart;
    expect((out.payload as XYPayload).names).toEqual({ x: "Spend", y: "Return", s: "Reach" });
    expect(out.options).toMatchObject({ xlabel: "Spend", ylabel: "Return" });
    // An authored label wins; a plain list has no column names to fall back on.
    const named = draw(new ChartNode({ op: "bubble" }), { values: [frame], options: ["xlabel=£ spent"] }).chart;
    expect(named.options).toMatchObject({ xlabel: "£ spent", ylabel: "Return" });
    expect(draw(new ChartNode({ op: "bubble" }), { values: [[1, 2, 3]] }).chart.options).toEqual({});
  });

  it("Mermaid emits a first-class diagram value from its source", () => {
    const m = new MermaidNode({ label: "Flow" });
    // Inline source is stored in stringLiterals (round-trips like Chart's options).
    m.stringLiterals.source = "graph TD; A-->B";
    const out = m.data({});
    expect(isMermaidValue(out.diagram)).toBe(true);
    expect(out.diagram).toEqual({ __mermaid: true, source: "graph TD; A-->B", title: "Flow" });
    // A wired source socket overrides the inline text.
    const wired = m.data({ source: ["sequenceDiagram; A->>B: hi"] });
    expect(wired.diagram.source).toBe("sequenceDiagram; A->>B: hi");
    expect(m.cachedSource).toBe("sequenceDiagram; A->>B: hi");
  });

  it("Gauge (Dial) emits a scale chart payload — value read as a fraction of 1", () => {
    const g = new GaugeNode();
    const out = g.data({ value: [1.5] }).chart;
    expect(out.op).toBe("scale");
    expect(out.payload).toMatchObject({ kind: "scale", style: "dial", value: 1.5, target: null, min: 0, max: 1 });
    // unwired value → literal fallback (0)
    expect((g.data({}).chart.payload as { value: number }).value).toBe(0);
  });

  it("op + literals round-trip through extractInit", () => {
    const sp = new SparklineNode({ op: "column" });
    const sp2 = new SparklineNode(extractInit(sp));
    expect(sp2.op).toBe("column");

    const g = new GaugeNode({ mode: "bar" });
    const init = extractInit(g);
    expect(new GaugeNode(init as { mode: "bar" }).mode).toBe("bar");
  });
});

describe("Surface (3-D plot)", () => {
  it("the view angles round-trip through the paste path (rotate buttons persist)", async () => {
    const s = new SurfaceNode();
    s.literals.yaw = 135;
    s.literals.pitch = 60;
    const s2 = await pasteCopy(s);
    expect(s2.data({}).chart.payload).toMatchObject({ yaw: 135, pitch: 60 });
  });
});

describe("Chart Builder", () => {
  it("joins inline fields into the options string, omitting empties", () => {
    const b = new ChartBuilderNode();
    b.stringLiterals.title = "Sales";
    b.stringLiterals.color = "#56b4e9";
    b.stringLiterals.grid = "on";
    b.literals.ymin = 0;
    b.literals.ymax = 100;
    b.literals.linewidth = 2;
    expect(b.data({})).toEqual({ result: "title=Sales;color=#56b4e9;grid=on;ylim=0,100;linewidth=2" });
    expect(b.cachedString).toBe("title=Sales;color=#56b4e9;grid=on;ylim=0,100;linewidth=2");
  });

  it("a wired input overrides the inline literal", () => {
    const b = new ChartBuilderNode();
    b.stringLiterals.title = "inline";
    expect(b.data({ title: ["wired"] })).toEqual({ result: "title=wired" });
  });

  it("an untouched builder emits an empty string", () => {
    expect(new ChartBuilderNode().data({})).toEqual({ result: "" });
  });

  it("target round-trips through extractInit; a stale target falls back to column", () => {
    const b = new ChartBuilderNode({ target: "kpi" });
    const init = extractInit(b);
    expect(new ChartBuilderNode(init as { target?: never }).target).toBe("kpi");
  });

  it("serialization ignores the target — set fields always emit", () => {
    const b = new ChartBuilderNode({ target: "proportion" });
    b.stringLiterals.title = "T";
    b.stringLiterals.color = "#123456"; // inert for proportion, still serialized
    expect(b.data({})).toEqual({ result: "title=T;color=#123456" });
  });

  it("switching the target clears every field the new figure does not read", () => {
    const b = new ChartBuilderNode({ target: "scatter" });
    Object.assign(b.stringLiterals, { title: "T", color: "#123456", x: "t", aspect: "equal" });
    Object.assign(b.literals, { markersize: 4, fontsize: 12, xmin: 0 });
    b.setTarget("heatmap");
    expect(b.target).toBe("heatmap");
    expect(b.stringLiterals).toEqual({ title: "T", aspect: "equal" });
    expect(b.literals).toEqual({ fontsize: 12 });
    expect(b.data({})).toEqual({ result: "title=T;aspect=equal;fontsize=12" });
  });

  it("every target key is a real builder field, and every target reads title", () => {
    const fields = new Set<string>([...CHART_BUILDER_FIELDS.str, ...CHART_BUILDER_FIELDS.num]);
    for (const { id, keys } of CHART_TARGET_LIST) {
      for (const k of keys) expect(fields.has(k), `${id}:${k}`).toBe(true);
      expect(keys).toContain("title");
    }
    // Every builder field is reachable from at least one target (no orphan socket).
    const reachable = new Set<string>(CHART_TARGET_LIST.flatMap((t) => [...t.keys]));
    expect(reachable).toEqual(fields);
    // pielabels belongs to the pie target only.
    expect(CHART_BUILDER_TARGETS.pie.keys).toContain("pielabels");
    expect(CHART_BUILDER_TARGETS.bar.keys).not.toContain("pielabels");
  });
});

/** A 1-D Histogram's counts, or the error it draws, for these values and bin count. */
const histogramBins = (vals: unknown[], k: number) => new HistogramNode().data({ values: [vals], bins: [k] }).chart;
const counts = (vals: unknown[], k: number) => (histogramBins(vals, k) as ChartValue).values;

describe("Histogram bins", () => {
  it("labels each bin with its range, in the values' unit when they share one", () => {
    expect((histogramBins([0, 1000, 4000], 2) as ChartValue).labels).toEqual(["0–2K", "2K–4K"]);
    const usd = (n: number) => fromUnit(n, fcUnitToUnit("usd")!, "usd");
    const km = (n: number) => fromUnit(n, fcUnitToUnit("km")!, "km");
    expect((histogramBins([usd(4500), usd(839795.75)], 2) as ChartValue).labels).toEqual(["$4.5K–$422K", "$422K–$840K"]);
    expect((histogramBins([km(1), km(3)], 2) as ChartValue).labels).toEqual(["1–2 km", "2–3 km"]);
    expect((histogramBins([5, 5], 3) as ChartValue).labels).toEqual(["5", "", ""]);
  });

  it("counts values into equal-width bins over the data's own range", () => {
    // 0..9 into 5 bins → pairs, with the max landing in the closed last bin
    expect(counts([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5)).toEqual([2, 2, 2, 2, 2]);
    expect(counts([], 5)).toEqual([]);
    expect(counts([3, 3, 3], 4)).toEqual([3, 0, 0, 0]); // one spike, all in bin 0
  });

  it("a value on a bin's lower edge lands in that bin, however the division rounds", () => {
    const w = 0.3 / 7;
    expect(counts([0, 3 * w, 6 * w, 0.3], 7)).toEqual([1, 0, 0, 1, 0, 0, 2]);
    expect((histogram2d([0, 3 * w, 0.3], [0, 0, 0.3], 7, 1) as Histogram2d).counts[0]).toEqual([1, 0, 0, 1, 0, 0, 1]);
  });

  it("a large series doesn't RangeError (iterMin/iterMax, not Math.min/max spread)", () => {
    // A histogram over a big frame column is an ordinary ask; the spread form
    // throws past ~125k args on min/max.
    const N = 200_000;
    const vals = Array.from({ length: N }, (_, i) => i);
    const bins = counts(vals, 10) as number[];
    expect(bins).toHaveLength(10);
    expect(bins.reduce((a, b) => a + b, 0)).toBe(N);
  });
});

type Histogram2d = { counts: number[][]; xEdges: number[]; yEdges: number[] };
/** The 2-D Histogram card's grid and bin edges, null with no finite pair, or its error. */
function histogram2d(xs: unknown[], ys: unknown[], kx: number, ky: number): Histogram2d | SolError | null {
  const n = new HistogramNode({ mode: "2d" });
  const chart = n.data({ values: [xs], y: [ys], bins: [kx], ybins: [ky] }).chart;
  if (isSolError(chart)) return chart;
  const p = (chart as ChartValue).payload as { z: number[][]; rows: string[]; cols: string[] };
  return p.z.length ? { counts: p.z, xEdges: p.cols.map(Number), yEdges: p.rows.map(Number) } : null;
}

describe("histogram2d (numpy histogram2d)", () => {
  it("tallies paired samples into a y-bin × x-bin grid; last edge inclusive", () => {
    // A 2×2 grid over [0,2]×[0,2]: (0,0) low-low, (1,1)+(2,2) hit the closed upper bin.
    const h = histogram2d([0, 1, 2, 0], [0, 1, 2, 2], 2, 2) as Histogram2d;
    expect(h.counts).toEqual([[1, 0], [1, 2]]); // counts[yBin][xBin]
    expect(h.xEdges).toEqual([0, 1]);
    expect(h.yEdges).toEqual([0, 1]);
  });

  it("skips a pair when either coordinate is non-finite (numpy drops NaN pairs)", () => {
    const h = histogram2d([0, null, 2], [0, 5, 2], 2, 2) as Histogram2d;
    // Only (0,0) and (2,2) survive → one in each diagonal corner.
    expect(h.counts).toEqual([[1, 0], [0, 1]]);
  });

  it("an axis whose values are all equal collapses to one bin (single-spike rule)", () => {
    const h = histogram2d([5, 5, 5], [0, 1, 2], 4, 2) as Histogram2d;
    expect(h.xEdges).toHaveLength(1); // x collapsed
    expect(h.counts).toEqual([[1], [2]]); // one x column; y=0 → bin 0, y=1 and y=2 → the closed bin 1
  });

  it("0, negative or non-numeric bins are #DOMAIN!, as in 1-D mode", async () => {
    const { coreFunction } = await import("../coreFunction");
    for (const [kx, ky] of [[0, 2], [2, -1], [NaN, 2]]) {
      const h = histogram2d([0, 1], [0, 1], kx, ky);
      expect(isSolError(h) && h.code).toBe("#DOMAIN!");
    }
    const f = coreFunction("HISTOGRAM2D")!([0, 1], [0, 1], 0, 2);
    expect(isSolError(f) && f.code).toBe("#DOMAIN!");
    const n = new HistogramNode();
    n.setMode("2d");
    const chart = n.data({ values: [[0, 1]], y: [[0, 1]], bins: [0], ybins: [2] }).chart;
    expect(isSolError(chart) && chart.code).toBe("#DOMAIN!");
  });

  it("a live mode switch relabels Values and Bins as a fresh card of that mode reads", () => {
    const n = new HistogramNode();
    n.setMode("2d");
    const fresh = new HistogramNode({ mode: "2d" });
    expect([n.inputs.values?.label, n.inputs.bins?.label]).toEqual([fresh.inputs.values?.label, fresh.inputs.bins?.label]);
    n.setMode("1d");
    expect([n.inputs.values?.label, n.inputs.bins?.label]).toEqual(["Values", "Bins"]);
  });

  it("HISTOGRAM2D answers the grid the node draws: a row per y bin", async () => {
    const { coreFunction } = await import("../coreFunction");
    const xs = [0, 1, 2, 0, 2], ys = [0, 0, 0, 3, 3];
    const f = coreFunction("HISTOGRAM2D")!(xs, ys, 3, 2);
    expect(f).toEqual([[1, 1, 1], [1, 0, 1]]);
    const n = new HistogramNode();
    n.setMode("2d");
    const chart = n.data({ values: [xs], y: [ys], bins: [3], ybins: [2] }).chart as ChartValue;
    expect((chart.payload as { z: number[][] }).z).toEqual(f);
  });

  it("no finite pair → null", () => {
    expect(histogram2d([null, null], [1, 2], 2, 2)).toBeNull();
    expect(histogram2d([], [], 2, 2)).toBeNull();
  });

});

describe("control nodes", () => {
  it("a logical Value Input reads TRUE or FALSE and refuses other text", () => {
    const logical = (value: string) => new ValueInputNode({ op: "logical", value }).data().value;
    expect(logical("true")).toBe(true);
    expect(logical("")).toBe(false);
    const bad = logical("yes");
    expect(isSolError(bad) && bad.code).toBe("#VALUE!");
  });
  it("a date Value Input derives its date from the raw source text", () => {
    const date = (value?: string) => new ValueInputNode({ op: "date", value });
    expect(date("20-Mar-2026").data().value).toEqual(solDate(Math.floor(parseDate("20-Mar-2026") as number)));
    expect(date("").data()).toEqual({ value: null });
    // The card keeps its type: text it can't read as a date is #VALUE!, as a Number card's is.
    const bad = date("not a date").data().value;
    expect(isSolError(bad) && bad.code).toBe("#VALUE!");
    // default is today
    expect(date().data().value).toEqual(solDate(Math.floor(jsDateToSerial(new Date()))));
  });
  it("a date Value Input keeps the raw text verbatim and surfaces #AMBIGUOUS! instead of guessing", () => {
    const d = new ValueInputNode({ op: "date", value: "20-mar-2026" });
    expect(d.value).toBe("20-mar-2026"); // raw is the source of truth
    const amb = new ValueInputNode({ op: "date", value: "3/4/2026" }).data().value;
    expect(isSolError(amb) && amb.code).toBe("#AMBIGUOUS!");
  });

  it("XY Pad outputs its two fractions and round-trips", async () => {
    const p = new XYPadNode({ fx: 0.25, fy: 0.75 });
    expect(p.data()).toEqual({ x: 0.25, y: 0.75 });
    const p2 = await pasteCopy(p);
    expect(p2.literals.fx).toBe(0.25);
    expect(p2.literals.fy).toBe(0.75);
  });
});

// ─── The 2026-07-16 chart wave ─────────────────────────────────────────────────

const frame = (cols: Array<Pick<FrameColumn, "name" | "type" | "values">>): FrameValue =>
  ({ __frame: true, columns: cols as FrameColumn[] });

describe("Boxplot statistics", () => {
  const boxes = (sample: unknown[]) => ((new BoxplotNode().data({ values: [sample] }).chart as ChartValue).payload as BoxplotPayload).boxes;

  it("linear-interpolated quantiles (PERCENTILE.INC)", () => {
    const [b] = boxes([1, 2, 3, 4]);
    expect(b.lo).toBe(1);
    expect(b.hi).toBe(4);
    expect(b.med).toBe(2.5);
    expect(b.q1).toBeCloseTo(1.75, 12);
  });

  it("five-number summary with Tukey whiskers + outliers", () => {
    // 1..9 plus a wild 100: IQR fences exclude it → outlier, whisker stops at 9.
    const [s] = boxes([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]);
    expect(s.med).toBeCloseTo(5.5, 12);
    expect(s.hi).toBe(9);
    expect(s.outliers).toEqual([100]);
    expect(boxes([null, null])).toEqual([]);
    // Nulls are skipped, not zeroes.
    expect(boxes([null, 5, null])[0].med).toBe(5);
  });
});

describe("chart-wave nodes emit their payloads", () => {
  it("Boxplot: one box per numeric frame column; a plain list gets one box", async () => {
    const n = new BoxplotNode();
    const f = frame([
      { name: "City", type: "string", values: ["a", "b", "c", "d", "e"] },
      { name: "Temp", type: "number", values: [1, 2, 3, 4, 5] },
      { name: "Wind", type: "number", values: [10, 20, 30, 40, 50] },
    ]);
    const p = (await n.data({ values: [f] })).chart.payload as BoxplotPayload;
    expect(p.boxes.map((b) => b.name)).toEqual(["Temp", "Wind"]);
    expect(p.boxes[0].med).toBe(3);
    const pl = (await n.data({ values: [[1, 2, 3]] })).chart.payload as BoxplotPayload;
    expect(pl.boxes).toHaveLength(1);
    expect(pl.boxes[0].med).toBe(2);
  });

  it("Calendar keeps date SERIALS (not formatted text) and pairs values", async () => {
    const n = new CalendarHeatmapNode();
    const f = frame([
      { name: "Day", type: "date", values: [45000, 45001, null] },
      { name: "N", type: "number", values: [3, 5, 7] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as CalHeatPayload;
    expect(p.days).toEqual([45000, 45001]); // the null day drops WITH its value
    expect(p.values).toEqual([3, 5]);
  });

  it("Calendar Heatmap sums each day's rows, counts a row with no number as 1, and orders the days", async () => {
    const n = new CalendarHeatmapNode();
    expect(n.label).toBe("Calendar Heatmap");
    const f = frame([
      { name: "Day", type: "date", values: [45002.75, 45000, 45002.25, 45000] },
      { name: "N", type: "number", values: [2, 3, null, 4] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as CalHeatPayload;
    expect(p.days).toEqual([45000, 45002]);
    expect(p.values).toEqual([7, 3]);
    const entries = frame([
      { name: "Day", type: "date", values: [45000, 45001, 45000] },
      { name: "Title", type: "string", values: ["a", "b", "c"] },
    ]);
    const q = (await n.data({ frame: [entries] })).chart.payload as CalHeatPayload;
    expect(q.days).toEqual([45000, 45001]);
    expect(q.values).toEqual([2, 1]);
  });

  it("Calendar Heatmap sums by ISO week, month or year from the options' period, keyed by each one's first day", async () => {
    // 29-Dec-2025 (Mon) 46020, 04-Jan-2026 (Sun) 46026, 05-Jan-2026 (Mon) 46027, 01-Feb-2026 46054.
    const f = frame([
      { name: "Day", type: "date", values: [46020, 46026, 46027, 46054] },
      { name: "N", type: "number", values: [1, 2, 4, 8] },
    ]);
    const by = async (period: string) => {
      const b = new ChartBuilderNode({ target: "calheat" });
      b.stringLiterals.period = period;
      const options = b.data({}).result;
      const p = (await new CalendarHeatmapNode().data({ frame: [f], options: [options] })).chart.payload as CalHeatPayload;
      return [p.period, p.days, p.values];
    };
    expect(await by("week")).toEqual(["week", [46020, 46027, 46048], [3, 4, 8]]);
    expect(await by("month")).toEqual(["month", [45992, 46023, 46054], [1, 6, 8]]);
    expect(await by("year")).toEqual(["year", [45658, 46023], [1, 14]]);
    expect(await by("")).toEqual(["day", [46020, 46026, 46027, 46054], [1, 2, 4, 8]]);
    expect(await by("fortnight")).toEqual(["day", [46020, 46026, 46027, 46054], [1, 2, 4, 8]]);
  });

  it("Proportion emits the waffle layout when its op is waffle, round-tripping through extractInit", async () => {
    const n = new ProportionNode({ op: "waffle" });
    const f = frame([{ name: "Part", type: "string", values: ["A"] }, { name: "Share", type: "number", values: [1] }]);
    expect(((await n.data({ frame: [f] })).chart.payload as ProportionPayload).layout).toBe("waffle");
    const n2 = new ProportionNode(extractInit(n));
    expect(n2.op).toBe("waffle");
    n2.setOp("treemap");
    expect(((await n2.data({ frame: [f] })).chart.payload as ProportionPayload).layout).toBe("treemap");
  });

});

describe("Surface — the 3-D / Flat view toggle (old Contour)", () => {
  it("the toggle swaps the payload kind and owns the Levels socket", () => {
    const n = new SurfaceNode();
    expect(Object.keys(n.inputs)).toEqual(["z", "xs", "ys", "options"]);
    n.setOp("contour");
    expect(Object.keys(n.inputs)).toEqual(["z", "xs", "ys", "levels", "options"]);
    const z = [[10, 20], [30, 40]];
    expect(n.data({ z: [z] }).chart).toMatchObject({ op: "contour", payload: { kind: "contour", levels: 8 } });
    n.setOp("surface");
    expect(Object.keys(n.inputs)).toEqual(["z", "xs", "ys", "options"]);
    expect(n.data({ z: [z] }).chart).toMatchObject({ op: "surface", payload: { kind: "surface", yaw: 45 } });
  });

  it("op round-trips through the paste path with the view's literals", async () => {
    const n = new SurfaceNode({ op: "contour", levels: 12 });
    const clone = await pasteCopy(n);
    expect(clone.op).toBe("contour");
    expect(clone.literals.levels).toBe(12);
  });
});

describe("Record node", () => {
  it("parseRecordLayout: rows on lines, cells on |, gaps, merges, ragged rows", () => {
    const placed = parseRecordLayout("Name | Name | Photo\nPrice | Qty | Photo\nNotes");
    expect(placed).toEqual([
      { name: "Name", row: 1, col: 1, rowSpan: 1, colSpan: 2 },
      { name: "Photo", row: 1, col: 3, rowSpan: 2, colSpan: 1 },
      { name: "Price", row: 2, col: 1, rowSpan: 1, colSpan: 1 },
      { name: "Qty", row: 2, col: 2, rowSpan: 1, colSpan: 1 },
      { name: "Notes", row: 3, col: 1, rowSpan: 1, colSpan: 1 },
    ]);
    // "." and empty cells are gaps; blank-only lines drop out entirely.
    expect(parseRecordLayout("A | . | B\n\n . | C")).toEqual([
      { name: "A", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
      { name: "B", row: 1, col: 3, rowSpan: 1, colSpan: 1 },
      { name: "C", row: 2, col: 2, rowSpan: 1, colSpan: 1 },
    ]);
    // Case-insensitive dedup keeps the first spelling; a non-rectangular repeat
    // degrades to its bounding rectangle.
    expect(parseRecordLayout("Qty | .\n. | QTY")).toEqual([
      { name: "Qty", row: 1, col: 1, rowSpan: 2, colSpan: 2 },
    ]);
  });

  it("parseRecordLayout: *N widens a cell and shifts later cells right", () => {
    expect(parseRecordLayout("Item | Photo*2 | Qty")).toEqual([
      { name: "Item", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
      { name: "Photo", row: 1, col: 2, rowSpan: 1, colSpan: 2 },
      { name: "Qty", row: 1, col: 4, rowSpan: 1, colSpan: 1 },
    ]);
    // A widened cell still merges with plain repeats on other rows (the seed's
    // Photo shape), and the span is clamped to at least 1.
    expect(parseRecordLayout("A | Photo*2\nB | Photo")).toEqual([
      { name: "A", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
      { name: "Photo", row: 1, col: 2, rowSpan: 2, colSpan: 2 },
      { name: "B", row: 2, col: 1, rowSpan: 1, colSpan: 1 },
    ]);
    expect(parseRecordLayout("A*0 | B")).toEqual([
      { name: "A", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
      { name: "B", row: 1, col: 2, rowSpan: 1, colSpan: 1 },
    ]);
  });

  it("parseRecordLayout: a first colon splits off the box's placeholder hint", () => {
    expect(parseRecordLayout("SKU: e.g. HB-401 | Qty")).toEqual([
      { name: "SKU", row: 1, col: 1, rowSpan: 1, colSpan: 1, hint: "e.g. HB-401" },
      { name: "Qty", row: 1, col: 2, rowSpan: 1, colSpan: 1 },
    ]);
    // The hint composes with *N (span binds to the name), and the first
    // authored hint wins across repeats.
    expect(parseRecordLayout("Photo*2: paste an image URL\nPhoto*2: ignored")).toEqual([
      { name: "Photo", row: 1, col: 1, rowSpan: 2, colSpan: 2, hint: "paste an image URL" },
    ]);
    expect(parseRecordLayout("Notes | notes: added later")).toEqual([
      { name: "Notes", row: 1, col: 1, rowSpan: 1, colSpan: 2, hint: "added later" },
    ]);
  });

  it("recordImageSrc: data:image and image-extension URLs only", () => {
    expect(recordImageSrc("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(recordImageSrc(" https://x.test/a.JPG?w=2 ")).toBe("https://x.test/a.JPG?w=2");
    expect(recordImageSrc("https://x.test/page.html")).toBeNull();
    expect(recordImageSrc("Bolt M4")).toBeNull();
    expect(recordImageSrc("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(recordImageSrc("javascript:alert(1)//.png")).toBeNull();
  });
  // [[engineering#Untrusted content]]: the grid and the Cards view show data:image text only, never a fetched address.
  it("cellImageSrc: data:image only, so no web address and no other data: type", () => {
    expect(cellImageSrc(" data:image/svg+xml,%3Csvg/%3E")).toBe("data:image/svg+xml,%3Csvg/%3E");
    expect(cellImageSrc("https://x.test/a.png")).toBeNull();
    expect(cellImageSrc("data:text/html,<b>x</b>")).toBeNull();
    expect(cellImageSrc(42)).toBeNull();
  });

  it("no layout → the columns stack; row 1 is the default record", async () => {
    const n = new RecordNode();
    const f = frame([
      { name: "Item", type: "string", values: ["Bolt", "Nut"] },
      { name: "Qty", type: "number", values: [40, 120] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    expect(p).toMatchObject({ kind: "record", view: "detail", cols: 1, index: 1, total: 2 });
    expect(p.cards[0]).toEqual([
      { label: "Item", value: "Bolt", row: 1, col: 1, rowSpan: 1, colSpan: 1 },
      { label: "Qty", value: 40, row: 2, col: 1, rowSpan: 1, colSpan: 1 },
    ]);
  });

  it("a layout places boxes, matches columns case-insensitively, keeps unknown names", async () => {
    const n = new RecordNode();
    n.stringLiterals.layout = "item | item\nqty | Missing";
    const f = frame([
      { name: "Item", type: "string", values: ["Bolt"] },
      { name: "Qty", type: "number", values: [40] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    expect(p.cols).toBe(2);
    // Matched names take the column's own spelling; an unknown name keeps its
    // box (a draftable layout), just empty.
    expect(p.cards[0]).toEqual([
      { label: "Item", value: "Bolt", row: 1, col: 1, rowSpan: 1, colSpan: 2 },
      { label: "Qty", value: 40, row: 2, col: 1, rowSpan: 1, colSpan: 1 },
      { label: "Missing", value: null, row: 2, col: 2, rowSpan: 1, colSpan: 1 },
    ]);
  });

  it("cells format for display: dates as text, booleans as TRUE/FALSE, nulls empty, images detected", async () => {
    const n = new RecordNode();
    n.literals.page = 2;
    const f = frame([
      { name: "When", type: "date", values: [45000, 45001] },
      { name: "Done", type: "logical", values: [false, true] },
      { name: "Note", type: "string", values: ["x", null] },
      { name: "Photo", type: "string", values: ["p", "https://x.test/b.png"] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    expect(p.index).toBe(2);
    const by = Object.fromEntries(p.cards[0].map((fl) => [fl.label, fl]));
    expect(typeof by.When.value).toBe("string"); // serial formatted to date text
    expect(by.Done.value).toBe("TRUE");
    expect(by.Note.value).toBeNull();
    expect(by.Photo.image).toBe("https://x.test/b.png");
  });

  it("Rows picks the records: a wired blank is every row, out-of-range picks are dropped, Detail pages through the picks", async () => {
    const n = new RecordNode();
    const f = frame([{ name: "A", type: "number", values: [10, 20, 30, 40, 50] }]);
    const valueOf = (p: RecordPayload) => p.cards[0][0].value;
    // Wired blank → the picks left out, so every row ([[D86]] blankRoles).
    let p = (await n.data({ frame: [f], rows: [null] })).chart.payload as RecordPayload;
    expect(p).toMatchObject({ index: 1, total: 5 });
    // A list: Detail pages through those rows, in that order; the pager's page clamps and mirrors back.
    n.literals.page = 99;
    p = (await n.data({ frame: [f], rows: [[5, 1, 3]] })).chart.payload as RecordPayload;
    expect(p).toMatchObject({ index: 3, total: 3 });
    expect(valueOf(p)).toBe(30);
    expect(n.literals.page).toBe(3);
    n.literals.page = 1;
    expect(valueOf((await n.data({ frame: [f], rows: [[5, 1, 3]] })).chart.payload as RecordPayload)).toBe(50);
    // One number is one record; an out-of-range pick is dropped, and nothing left shows empty boxes.
    expect(valueOf((await n.data({ frame: [f], rows: [2] })).chart.payload as RecordPayload)).toBe(20);
    p = (await n.data({ frame: [f], rows: [7] })).chart.payload as RecordPayload;
    expect(p).toMatchObject({ index: 0, total: 0 });
    expect(valueOf(p)).toBeNull();
  });

  it("Rows narrows and orders Gallery, List, Board and Cards too", async () => {
    const f = frame([
      { name: "Item", type: "string", values: ["a", "b", "c", "d"] },
      { name: "Status", type: "string", values: ["Open", "Done", "Open", "Done"] },
    ]);
    const gallery = new RecordNode({ op: "gallery" });
    let p = (await gallery.data({ frame: [f], rows: [[4, 2]] })).chart.payload as RecordPayload;
    expect(p.cards.map((c) => c[0].value)).toEqual(["d", "b"]);
    const board = new RecordNode({ op: "board" });
    board.stringLiterals.by = "Status";
    p = (await board.data({ frame: [f], rows: [[3, 1, 2]] })).chart.payload as RecordPayload;
    expect(p.lanes).toEqual([{ label: "Open", cards: [0, 1] }, { label: "Done", cards: [2] }]);
    const cards = new CardsNode();
    p = (await cards.data({ frame: [f], rows: [[-1, 1]] })).chart.payload as RecordPayload;
    expect(p.deck?.rows.map((r) => r[0])).toEqual(["d", "a"]);
    expect(p.deck?.rowNumbers).toEqual([4, 1]);
  });

  it("Rows: 1-based picks in order, negatives from the end, junk and out of range dropped, none is every row", async () => {
    const f = frame([{ name: "Item", type: "string", values: ["a", "b", "c"] }]);
    const n = new CardsNode();
    const picked = async (rows?: unknown) =>
      ((await n.data({ frame: [f], ...(rows === undefined ? {} : { rows: [rows] }) })).chart.payload as RecordPayload).deck?.rowNumbers;
    expect(await picked()).toEqual([1, 2, 3]);
    expect(await picked(2)).toEqual([2]);
    expect(await picked([3, 1, 1])).toEqual([3, 1, 1]);
    expect(await picked([-1, 0, 4, 2.4, "x"])).toEqual([3, 2]);
  });

  it("a layout stands without a frame (draftable), and no inputs at all is empty", async () => {
    const n = new RecordNode();
    n.stringLiterals.layout = "A | B";
    const p = (await n.data({})).chart.payload as RecordPayload;
    expect(p.total).toBe(0);
    expect(p.cards[0].map((fl) => fl.label)).toEqual(["A", "B"]);
    n.stringLiterals.layout = "";
    const empty = (await n.data({})).chart.payload as RecordPayload;
    expect(empty.cards[0]).toEqual([]);
  });

  it("Options styles the figure; label + op round-trip through extractInit", async () => {
    const n = new RecordNode({ label: "Part", op: "gallery" });
    const f = frame([{ name: "A", type: "number", values: [1] }]);
    const out = await n.data({ frame: [f], options: ["title=Sheet"] });
    expect(out.chart.title).toBe("Sheet");
    const clone = new RecordNode(extractInit(n) as { op: "gallery" });
    expect(clone.label).toBe("Part");
    expect(clone.op).toBe("gallery");
  });

  it("gallery draws every row as a card, capped with a `more` count", async () => {
    const n = new RecordNode({ op: "gallery" });
    const f = frame([{ name: "A", type: "number", values: Array.from({ length: 70 }, (_, i) => i + 1) }]);
    const out = await n.data({ frame: [f] });
    const p = out.chart.payload as RecordPayload;
    expect(p.view).toBe("gallery");
    expect(p.cards.length).toBe(60);
    expect(p.more).toBe(10);
    expect(p.cards[2][0]).toMatchObject({ label: "A", value: 3 });
    // No pick in a gallery.
    expect(p.index).toBe(0);
  });

  it("board groups rows into lanes by the named column, blanks last as an em-dash lane", async () => {
    const n = new RecordNode({ op: "board" });
    n.stringLiterals.by = "status";
    const f = frame([
      { name: "Item", type: "string", values: ["a", "b", "c", "d"] },
      { name: "Status", type: "string", values: ["Open", "Done", "Open", null] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    expect(p.view).toBe("board");
    expect(p.lanes).toEqual([
      { label: "Open", cards: [0, 2] },
      { label: "Done", cards: [1] },
      { label: "—", cards: [3] },
    ]);
    // The default stacked card skips the grouping column (the lane already says it).
    expect(p.cards[0].map((fl) => fl.label)).toEqual(["Item"]);
    // A blank or unmatched grouping column draws nothing.
    n.stringLiterals.by = "nope";
    expect(((await n.data({ frame: [f] })).chart.payload as RecordPayload).cards).toEqual([]);
    n.stringLiterals.by = "Status";
    expect(((await n.data({ frame: [f], by: [null as unknown as string] })).chart.payload as RecordPayload).cards).toEqual([]);
  });

  it("a board counts every record in its lane, draws 60 a lane, and draws them all with show=all", async () => {
    // 36, 23 and 70 stores: the first two lanes alone used to fill a cap of 60 over the whole board.
    const ops = [...Array(36).fill("OP-01"), ...Array(23).fill("OP-02"), ...Array(70).fill("OP-03")];
    const f = frame([
      { name: "Store", type: "string", values: ops.map((_, i) => `S${i}`) },
      { name: "Operator", type: "string", values: ops },
    ]);
    const payload = async (op: "board" | "gallery" | "list", options: string) => {
      const n = new RecordNode({ op });
      n.stringLiterals.by = "Operator";
      n.stringLiterals.options = options;
      return (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    };
    const lanes = (p: RecordPayload) => p.lanes!.map((l) => [l.label, l.cards.length, l.more]);
    const p = await payload("board", "");
    expect(lanes(p)).toEqual([["OP-01", 36, undefined], ["OP-02", 23, undefined], ["OP-03", 60, 10]]);
    expect(p.more).toBeUndefined();
    expect(lanes(await payload("board", "show=All"))[2]).toEqual(["OP-03", 70, undefined]);
    expect(lanes(await payload("board", "show=5"))).toEqual([["OP-01", 5, 31], ["OP-02", 5, 18], ["OP-03", 5, 65]]);
    expect((await payload("gallery", "")).more).toBe(69);
    expect((await payload("gallery", "show=all")).cards).toHaveLength(129);
    expect((await payload("list", "show=100")).more).toBe(29);
  });

  it("board lanes follow a named order, keep an empty named lane, and wrap to a grid", async () => {
    const n = new RecordNode({ op: "board" });
    n.stringLiterals.by = "Status";
    n.stringLiterals.options = "lanes=Todo, Open ,Done;wrap=2";
    const f = frame([
      { name: "Item", type: "string", values: ["a", "b", "c", "d"] },
      { name: "Status", type: "string", values: ["Open", "Done", "Open", "Blocked"] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    // Named lanes first in their order, an empty one kept; a lane the list leaves out still follows.
    expect(p.lanes).toEqual([
      { label: "Todo", cards: [] },
      { label: "Open", cards: [0, 2] },
      { label: "Done", cards: [1] },
      { label: "Blocked", cards: [3] },
    ]);
    expect(p.wrap).toBe(2);
    n.stringLiterals.options = "wrap=0";
    expect(((await n.data({ frame: [f] })).chart.payload as RecordPayload).wrap).toBeUndefined();
  });

  it("setOp swaps the Group-by socket with the view; Rows and Layout stay on every view", () => {
    const n = new RecordNode();
    expect(Object.keys(n.inputs)).toEqual(["frame", "rows", "layout", "options"]);
    n.setOp("board");
    expect(Object.keys(n.inputs)).toEqual(["frame", "rows", "layout", "options", "by"]);
    for (const op of ["detail", "list", "gallery"] as const) {
      n.setOp(op);
      expect(Object.keys(n.inputs)).toEqual(["frame", "rows", "layout", "options"]);
    }
    expect(Object.keys(new CardsNode().inputs)).toEqual(["frame", "rows", "layout", "options"]);
  });

  it("Cards plans the whole frame and ships the drawn rows, numbers raw and the rest as shown", async () => {
    const n = new CardsNode();
    n.stringLiterals.layout = "#Name | Price"; // a written layout rides along; the plan still reads every column
    const f: FrameValue = { __frame: true, columns: [
      { name: "Name", type: "string", values: Array.from({ length: 70 }, (_, i) => `Item ${i + 1}`) },
      { name: "Price", type: "number", values: Array.from({ length: 70 }, (_, i) => i + 0.5), format: { format: "decimal", unit: "none" } },
      { name: "Due", type: "date", values: Array.from({ length: 70 }, () => 46023) },
      { name: "Ok", type: "logical", values: Array.from({ length: 70 }, (_, i) => i % 2 === 0) },
    ] };
    const p = (await n.data({ frame: [f] })).chart.payload as RecordPayload;
    expect(p.view).toBe("cards");
    expect(p.cards).toEqual([]);
    expect(p.more).toBe(10);
    const deck = p.deck!;
    expect(deck.rows).toHaveLength(60);
    expect(deck.names).toEqual(["Name", "Price", "Due", "Ok"]);
    expect(deck.plan).toMatchObject({ title: 0, hero: 1, meta: 2, flags: [3] });
    expect(deck.rows[0]).toEqual(["Item 1", 0.5, "01-Jan-2026", "TRUE"]);
    expect(deck.formats[1]).toMatchObject({ format: "decimal" });
    expect(deck.layout).toEqual([
      { name: "Name", row: 1, col: 1, rowSpan: 1, colSpan: 1, title: true },
      { name: "Price", row: 1, col: 2, rowSpan: 1, colSpan: 1 },
    ]);
  });
});

describe("figures: a blank cell is a gap, never a zero (review pins)", () => {
  const frame = (columns: FrameColumn[]): FrameValue => ({ __frame: true, columns });
  it("Surface carries the parsed options on both views", () => {
    const n = new SurfaceNode({ op: "contour" });
    n.stringLiterals.options = "title=Terrain;cmap=magma";
    const flat = n.data({ z: [[[1, 2], [3, 4]]] }).chart;
    expect(flat).toMatchObject({ op: "contour", title: "Terrain", options: { cmap: "magma" } });
    n.setOp("surface");
    expect(n.data({ z: [[[1, 2], [3, 4]]] }).chart.options).toMatchObject({ cmap: "magma" });
  });
  it("Calendar Heatmap counts a dated row whose value is blank as 1, never 0", async () => {
    const n = new CalendarHeatmapNode();
    const f = frame([
      { name: "Day", type: "date", values: [46023, 46024, 46025] },
      { name: "N", type: "number", values: [3, null, 4] },
    ]);
    const p = (await n.data({ frame: [f] })).chart.payload as CalHeatPayload;
    expect(p.days).toEqual([46023, 46024, 46025]);
    expect(p.values).toEqual([3, 1, 4]);
  });
});

describe("Sankey loops, Histogram bins, Date Range order (review pins)", () => {
  it("Sankey drops the links that close a loop and keeps the rest in order", async () => {
    const { SankeyNode } = await import("../../../src/graph/nodes/visual");
    const n = new SankeyNode();
    const r = (await n.data({ frame: [{ __frame: true, columns: [
      { name: "From", type: "string", values: ["A", "B", "B"] }, { name: "To", type: "string", values: ["B", "A", "C"] },
      { name: "Value", type: "number", values: [10, 5, 3] },
    ] } as never] })).chart as { payload?: { sources: string[]; targets: string[] } };
    expect(r.payload?.sources).toEqual(["A", "B"]);
    expect(r.payload?.targets).toEqual(["B", "C"]);
    expect(n.droppedLoops).toBe(1);
    const f = { __frame: true, columns: [
      { name: "From", type: "string", values: ["A", "B"] }, { name: "To", type: "string", values: ["B", "A"] }, { name: "Value", type: "number", values: [10, 5] },
    ] };
    const out = await n.data({ frame: [f as never] });
    expect((out.chart as { payload?: { sources: string[] } }).payload?.sources).toEqual(["A"]);
    expect(n.droppedLoops).toBe(1);
    const all = await n.data({ frame: [{ __frame: true, columns: [
      { name: "From", type: "string", values: ["A"] }, { name: "To", type: "string", values: ["A"] }, { name: "Value", type: "number", values: [1] },
    ] } as never] });
    expect((all.chart as { payload?: unknown }).payload).toBeDefined(); // a self-loop is skipped, not a cycle
  });

  it("Histogram refuses a bins count below 1 or not a number", () => {
    const err = histogramBins([1, 2, 3], 0);
    expect((err as { code?: string }).code).toBe("#DOMAIN!");
    expect((histogramBins([1, 2, 3], NaN) as { code?: string }).code).toBe("#DOMAIN!");
  });

});

describe("KPI and Chart carry the value's unit", () => {
  const usd = (n: number) => fromUnit(n, fcUnitToUnit("usd")!, "usd");
  const km = (n: number) => fromUnit(n, fcUnitToUnit("km")!, "km");

  it("a Gauge bar shows its value in the value's unit, a plain Target and Max read in it", () => {
    const g = new GaugeNode({ mode: "bar" });
    const ch = g.data({ value: [usd(856295.75)], target: [500000], max: [1000000] } as never).chart as ChartValue;
    expect(ch.payload).toMatchObject({ value: 856295.75, target: 500000, max: 1000000, valueUnit: "usd" });
  });

  it("a Chart of a list of amounts in one unit wears it on its value axis", () => {
    expect(new ChartNode().data({ values: [[usd(10), usd(20)]] } as never).chart).toMatchObject({ values: [10, 20], unit: "usd" });
    expect(new ChartNode().data({ values: [[km(1), 2]] } as never).chart).not.toHaveProperty("unit");
  });

  it("a Gauge dial reads a unit value as its number, a fraction of one", () => {
    const pct = fromUnit(0.75, fcUnitToUnit("km")!, "km");
    expect((new GaugeNode().data({ value: [pct] } as never).chart as ChartValue).payload).toMatchObject({ style: "dial", value: 0.75 });
  });

  it("a Waterfall and a Boxplot carry their amounts' unit to the value axis", () => {
    const usdCol = { dim: { currency: 1 }, display: "usd" };
    const frame: FrameValue = {
      __frame: true,
      columns: [
        { name: "Step", type: "string", values: ["Start", "Fees"] },
        { name: "Amount", type: "number", values: [1000, -200], unit: usdCol },
      ],
    };
    expect((new WaterfallNode().data({ frame: [frame] } as never).chart as ChartValue).payload).toMatchObject({ unit: "usd" });
    expect((new BoxplotNode().data({ values: [frame] }).chart as ChartValue).payload).toMatchObject({ unit: "usd" });
    const list = (new BoxplotNode().data({ values: [[usd(10), usd(20), usd(30), usd(40)]] }).chart as ChartValue).payload as BoxplotPayload;
    expect(list.unit).toBe("usd");
    expect(list.boxes[0]).toMatchObject({ lo: 10, hi: 40 });
    const kms = (new BoxplotNode().data({ values: [[km(1), km(2), km(3), km(4)]] }).chart as ChartValue).payload as BoxplotPayload;
    expect(kms).toMatchObject({ unit: "km", boxes: [{ lo: 1, hi: 4 }] });
  });
  const payload = (inputs: Record<string, unknown[]>) => {
    const n = new KpiNode();
    const out = n.data(inputs as never).chart as unknown;
    return { out, payload: n.cachedPayload, error: n.cachedError };
  };

  it("a KPI shows its value in the value's unit, a plain Prior read in it", () => {
    const { payload: p } = payload({ value: [usd(1200000)], prev: [1000000] });
    expect(p).toMatchObject({ value: 1200000, prev: 1000000, valueUnit: "usd" });
  });

  it("a Prior of another dimension is #UNIT!, never a change between them", () => {
    const { out, error } = payload({ value: [usd(5)], prev: [km(3)] });
    expect(isSolError(out) && out.code).toBe("#UNIT!");
    expect(error?.code).toBe("#UNIT!");
  });

  it("a chart's table whose number columns share a unit names it; mixed or bare names none", () => {
    const col = (name: string, values: number[], u?: string): FrameColumn =>
      ({ name, type: "number", values, ...(u ? { unit: columnUnitFromSpec(u)! } : {}) });
    const label: FrameColumn = { name: "Month", type: "string", values: ["Jan", "Feb"] };
    const chart = (...cols: FrameColumn[]) => draw(new ChartNode({ op: "column" }), { values: [{ __frame: true, columns: [label, ...cols] }] }).chart;
    expect(chart(col("A", [1, 2], "usd"), col("B", [3, 4], "usd")).unit).toBe("usd");
    expect(chart(col("A", [1, 2], "usd"), col("B", [3, 4])).unit).toBeUndefined();
    expect(chart(col("A", [1, 2], "usd"), col("B", [3, 4], "km")).unit).toBeUndefined();
  });
});

describe("an XY plot in small multiples", () => {
  it("splits by the facet column, every panel on one x and y range and one bubble size scale", () => {
    const frame: FrameValue = {
      __frame: true,
      columns: [
        { name: "Region", type: "string", values: ["East", "West", "East", "West"] },
        { name: "Spend", type: "number", values: [1, 2, 3, 10] },
        { name: "Sales", type: "number", values: [5, 6, 7, 30] },
        { name: "Stores", type: "number", values: [1, 2, 3, 40] },
      ],
    };
    const ch = draw(new ChartNode({ op: "bubble" }), { values: [frame], options: ["x=Spend;y=Sales;s=Stores;facet=Region"] }).chart;
    const p = ch.payload as unknown as { kind: string; panels: { title: string; payload: XYPayload }[]; range: number[]; xrange: number[] };
    expect(p.kind).toBe("facet");
    expect(p.panels.map((q) => q.title)).toEqual(["East", "West"]);
    expect(p.xrange).toEqual([1, 10]);
    expect(p.range).toEqual([5, 30]);
    const sizes = p.panels.map((q) => (q.payload.series[0] as unknown as { sRange: number[] }).sRange);
    expect(sizes[0]).toEqual(sizes[1]);
  });

  it("a facet column the data lacks is #REF!", () => {
    const frame: FrameValue = { __frame: true, columns: [{ name: "x", type: "number", values: [1, 2] }, { name: "y", type: "number", values: [3, 4] }] };
    const ch = draw(new ChartNode({ op: "scatter" }), { values: [frame], options: ["facet=Nope"] }).chart as unknown;
    expect(isSolError(ch) && ch.code).toBe("#REF!");
  });
});

describe("a Waterfall in small multiples", () => {
  it("draws a bridge per group on the span of every group's running totals", () => {
    const frame: FrameValue = {
      __frame: true,
      columns: [
        { name: "Project", type: "string", values: ["A", "A", "B", "B"] },
        { name: "Phase", type: "string", values: ["Build", "Credit", "Build", "Credit"] },
        { name: "Cost", type: "number", values: [10, -4, 30, -1] },
      ],
    };
    const n = new WaterfallNode();
    const ch = n.data({ frame: [frame], options: ["facet=Project"] } as never).chart as ChartValue;
    const p = ch.payload as unknown as { kind: string; range: number[]; panels: { title: string; payload: { names: string[]; values: number[] } }[] };
    expect(p.kind).toBe("facet");
    expect(p.panels.map((q) => q.title)).toEqual(["A", "B"]);
    expect(p.panels[1].payload).toMatchObject({ names: ["Build", "Credit"], values: [30, -1] });
    expect(p.range).toEqual([0, 30]);
    // The card shows the error it sends on.
    const bad = n.data({ frame: [frame], options: ["facet=Projects"] } as never).chart as unknown;
    expect(bad).toMatchObject({ __solError: true, code: "#REF!" });
    expect(n.cachedChart).toMatchObject({ code: "#REF!" });
  });
});
