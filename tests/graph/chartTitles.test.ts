// [[C100]] chartIsAValue, [[C96]] chartOptionsAreMatplotlib, [[chart-figures#Which renderer reads which key]]
import { describe, it, expect } from "vitest";
import { CHART_TARGET_LIST, chartBuilderKeys, type ChartBuilderKey } from "../../src/graph/nodes/chartOptions";
import { chartOptionsOf } from "./coreVerbs";
import { chartValueOps } from "../../src/graph/chartValue";
import { UNTITLED_FIGURES } from "../../src/graph/components/chartTitle";
import { ganttViewOf } from "./scheduleOnCard";

/** Figures that draw their own title inside the plot. */
const SELF_TITLED_FIGURES: ReadonlySet<string> = new Set(["column", "bar", "line", "area", "scatter", "xyline", "pie", "radar", "radialbar", "funnel", "bubble", "overlay", "record", "usmap"]);

const SAMPLE: Record<ChartBuilderKey, string> = {
  title: "T", xlabel: "X", ylabel: "Y", color: "#123456", grid: "off", marker: "on", pielabels: "inside",
  radarscale: "shared", plotby: "rows", stacked: "percent", secondary_y: "b", brush: "on", ymin: "1", ymax: "2", linewidth: "2", markersize: "4", alpha: "0.5", fontsize: "12",
  zoom: "week", layout: "calendar", tiers: "1", fit: "page", critical: "off", baseline: "off", arrows: "off",
  today: "off", status: "off", weekends: "off", labels: "off", histogram: "on", minutes: "on",
  window: "2026-01-01,2026-02-01", columns: "name", collapse: "0", week: "us", fiscal_start: "4", group_by: "off",
  cardsize: "l", cardstyle: "line", clamp: "on", show: "all", lanes: "Jan,Feb", wrap: "3", facet: "g",
  x: "t", y: "a,b", s: "n", c: "k", annotate: "name", by: "group", linestyle: "--", aspect: "equal", yscale: "log", maxgap: "0.5", xmin: "0", xmax: "5",
  cmap: "viridis", vmin: "0", vmax: "1", center: "0", annot: "on", fmt: ".2f", cbar: "off", origin: "lower", period: "week",
  curve: "monotone", connect_nulls: "on", bar_radius: "4", inner_radius: "50", start_angle: "180", end_angle: "0", pad_angle: "2", reversed: "on", tick_angle: "-30", xscale: "log", legend_pos: "top", sync_id: "sales",
  lat: "la", lon: "lo", symbol: "kind", hover: "a,b", size_min: "4", size_max: "20", cluster: "on", geodesic: "on", ring: "300", to_lat: "la2", to_lon: "lo2", region: "k", statelabels: "on", regionlabels: "on", autofit: "off",
};
const RECORD_ONLY = new Set<ChartBuilderKey>(["cardsize", "cardstyle", "clamp", "show", "lanes"]);

describe("chart titles", () => {
  it("every Chart Builder target that offers a title has a renderer that draws it", () => {
    const missing = CHART_TARGET_LIST
      .filter((t) => t.keys.includes("title"))
      .filter((t) => !UNTITLED_FIGURES.has(t.op) && !SELF_TITLED_FIGURES.has(t.op))
      .map((t) => t.id);
    expect(missing, "add the op to UNTITLED_FIGURES (ChartFigure draws the strip) or make its view draw options.title").toEqual([]);
  });
  it("no op is in both sets, which would draw the title twice", () => {
    expect([...UNTITLED_FIGURES].filter((op) => SELF_TITLED_FIGURES.has(op))).toEqual([]);
  });
});

describe("Chart Builder key lists", () => {
  it("every target draws a real chart op", () => {
    const ops = new Set<string>(chartValueOps());
    expect(CHART_TARGET_LIST.filter((t) => !ops.has(t.op)).map((t) => t.id)).toEqual([]);
  });

  it("every offered key is one a parser reads", () => {
    const lists = [...CHART_TARGET_LIST.map((t) => [t.id, t.keys] as const), ["gantt calendar", chartBuilderKeys("gantt", "calendar")] as const];
    for (const [id, keys] of lists) {
      for (const k of keys) {
        const s = `${k}=${SAMPLE[k]}`;
        const read = RECORD_ONLY.has(k)
          ? id === "record"
          : Object.keys(chartOptionsOf(s)).length > 0 || Object.keys(ganttViewOf(s)).length > 0;
        expect(read, `${id}:${k}`).toBe(true);
      }
    }
  });

  it("only the Gantt target offers the Gantt view keys", () => {
    const leaks = CHART_TARGET_LIST
      .filter((t) => t.id !== "gantt")
      .flatMap((t) => t.keys.filter((k) => Object.keys(ganttViewOf(`${k}=${SAMPLE[k]}`)).length > 0).map((k) => `${t.id}:${k}`));
    expect(leaks).toEqual([]);
  });
});
