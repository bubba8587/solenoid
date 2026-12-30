// [[C96]] chartOptionsAreMatplotlib, [[chart-figures#Which renderer reads which key]]
// Draws each chart through its card and its view with Recharts swapped for a stub that writes its props out as text,
// and asks of every option Chart Builder offers: does setting it change what is drawn?
import { describe, it, expect, vi } from "vitest";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import { CHART_BUILDER_TARGETS, type ChartBuilderKey, type ChartTargetId } from "../../src/graph/nodes/chartOptions";
import { ChartNode, HistogramNode, MergePlotsNode, ProportionNode, UsMapNode, type ChartOp } from "../../src/graph/nodes/visual";
import type { ChartValue } from "../../src/graph/chartValue";
import { isSolError, type SolError } from "../../src/graph/errorValue";
import type { FrameValue } from "../../src/graph/frame";
import { ChartFigure } from "../../src/graph/components/chartView";

// The server renderer wants a server snapshot; the stores' own one serves.
vi.mock("react", async (original) => {
  const real = await original<typeof import("react")>();
  const useSyncExternalStore = <T,>(sub: (cb: () => void) => () => void, get: () => T) => real.useSyncExternalStore(sub, get, get);
  return { ...real, useSyncExternalStore };
});

vi.mock("recharts", async (original) => {
  const real = await original<Record<string, unknown>>();
  const MARK = { cx: 5, cy: 5, x: 5, y: 5, width: 9, height: 9, index: 0, value: 7, payload: { x: 1, y: 3, i: 0 } };
  const text = (v: unknown, depth = 0): string => {
    if (depth > 6) return "";
    // A function is a tick formatter, given a number, or a mark's shape, given where the mark goes.
    if (typeof v === "function") {
      return `fn:${[1234.5, MARK].map((arg) => { try { return text((v as (x: unknown, i: number) => unknown)(arg, 0), depth + 1); } catch { return "-"; } }).join("|")}`;
    }
    if (isValidElement(v)) return text(v.props, depth + 1);
    if (Array.isArray(v)) return `[${v.map((x) => text(x, depth + 1)).join()}]`;
    if (v && typeof v === "object") return `{${Object.entries(v).map(([k, x]) => `${k}:${text(x, depth + 1)}`).join()}}`;
    return String(v);
  };
  const stub = (name: string) => ({ children, ...props }: { children?: ReactNode }) =>
    createElement("i", { title: `${name} ${text(props)}` }, typeof children === "function" ? null : children);
  return Object.fromEntries(Object.entries(real).map(([name, v]) => [name, /^[A-Z]/.test(name) ? stub(name) : v]));
});

vi.stubGlobal("document", { documentElement: {} });
vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => name }));

const col = (name: string, values: (string | number | null)[], type: "string" | "number" = "number") => ({ name, type, values });
const TABLE = { __frame: true, columns: [
  col("t", ["Q1", "Q2", "Q3", "Q4"], "string"), col("g", ["u", "u", "v", "w"], "string"),
  col("a", [3, null, 14, 20]), col("b", [100, 90, 120, 70]),
] } as FrameValue;
/** One series, which `color` paints; several take the palette. */
const ONE = { __frame: true, columns: TABLE.columns.filter((c) => c.name !== "b") } as FrameValue;
/** One row of several columns, for a figure of one series read across. */
const ROW = { __frame: true, columns: [col("t", ["Q1"], "string"), col("a", [3]), col("b", [100])] } as FrameValue;
const POINTS = { __frame: true, columns: [
  col("x", [1, 2, 3, 40]), col("y", [3, 8, 14, 200]), col("n", [1, 5, 2, 9]), col("g", ["u", "u", "v", "w"], "string"),
] } as FrameValue;

type Draw = (options: string) => ChartValue | SolError;
const chart = (op: ChartOp, frame: FrameValue): Draw => (options) =>
  (new ChartNode({ op }).data({ values: [frame], options: [options] } as never) as { chart: ChartValue | SolError }).chart;

/** How each target's card draws its chart from an options string, over each table that gives some option its work. */
const DRAW: Partial<Record<ChartTargetId, readonly Draw[]>> = {
  ...Object.fromEntries((["column", "bar", "line", "area", "radar", "radialbar", "funnel"] as const).map((op) => [op, [chart(op, TABLE), chart(op, ONE)]])),
  ...Object.fromEntries((["scatter", "xyline", "bubble"] as const).map((op) => [op, [chart(op, POINTS)]])),
  pie: [chart("pie", ONE), chart("pie", ROW)],
  histogram: [(options) => (new HistogramNode().data({ values: [[1, 2, 2, 3, 9]], options: [options] } as never) as { chart: ChartValue }).chart],
  overlay: [(options) => {
    const plots = { p0: [chart("scatter", POINTS)("")], p1: [chart("xyline", POINTS)("")] };
    return (new MergePlotsNode({ valueKeys: ["p0", "p1"] } as never).data({ ...plots, options: [options] } as never) as { chart: ChartValue }).chart;
  }],
};

const VALUES: Partial<Record<ChartBuilderKey, readonly string[]>> = {
  title: ["T"], xlabel: ["X"], ylabel: ["Y"], color: ["#123456"], grid: ["off"], marker: ["on", "off", "square"], pielabels: ["inside", "off"],
  radarscale: ["shared"], plotby: ["rows", "columns"], stacked: ["on", "percent"], secondary_y: ["b"], brush: ["on"],
  ymin: ["1"], ymax: ["500"], xmin: ["0.5"], xmax: ["50"], linewidth: ["5"], markersize: ["9"], alpha: ["0.4"], fontsize: ["20"],
  wrap: ["1"], facet: ["g"], x: ["n"], y: ["n"], s: ["n"], c: ["n"], annotate: ["g"], by: ["g"], linestyle: ["--"], aspect: ["equal"],
  xscale: ["log"], yscale: ["log"], maxgap: ["1"], cmap: ["magma"], annot: ["on"], fmt: [".3f"], curve: ["monotone", "step"], connect_nulls: ["on"],
  bar_radius: ["7"], inner_radius: ["40"], start_angle: ["90"], end_angle: ["180"], pad_angle: ["6"], reversed: ["on"], tick_angle: ["-45"],
  legend_pos: ["top", "left", "right"], sync_id: ["sales"],
};
/** What else must be set for a key to have something to act on; each is tried when the plain chart doesn't change. */
const ALONGSIDE: readonly string[] = ["", "facet=g", "c=n", "annot=on", "stacked=on", "linestyle=-;marker=on", "by=g"];
/** Every value of these must draw its own picture, not only one of them. */
const EACH_VALUE: ReadonlySet<string> = new Set(["legend_pos", "curve"]);

/** The chart's markup, or null when the card refuses to draw one. */
async function drawn(value: ChartValue | SolError): Promise<string | null> {
  if (isSolError(value)) return null;
  const failed: unknown[] = [];
  const figure = createElement(ChartFigure, { value, width: 600, height: 400 } as never);
  const stream = await renderToReadableStream(figure, { onError: (e) => { failed.push(e); } });
  await stream.allReady;
  const html = await new Response(stream).text();
  if (failed.length) throw failed[0];
  return html;
}

describe("options Chart Builder offers", () => {
  for (const [id, draws] of Object.entries(DRAW) as [ChartTargetId, readonly Draw[]][]) {
    it(`${id}: each one changes the drawing`, async () => {
      const cases = await Promise.all(draws.flatMap((draw) => ALONGSIDE.map(async (also) => ({ draw, also, plain: await drawn(draw(also)) }))));
      expect(cases[0].plain).toContain("<i title=");
      expect(await drawn(draws[0]("tick_angel=5"))).toBe(cases[0].plain);
      const inert: string[] = [];
      for (const key of CHART_BUILDER_TARGETS[id].keys) {
        const read: boolean[] = [];
        for (const v of VALUES[key] ?? []) {
          let changed = false;
          for (const { draw, also, plain } of cases) {
            const now = await drawn(draw(`${also};${key}=${v}`));
            if (now !== null && now !== plain) { changed = true; break; }
          }
          read.push(changed);
        }
        if (EACH_VALUE.has(key) ? !read.length || read.includes(false) : !read.includes(true)) inert.push(key);
      }
      expect(inert, "the drawing code ignores these: make it read them, or stop offering them").toEqual([]);
    });
  }
});

// [[chart-figures]] `legend_pos`: these two keep their shape, so their legend is laid out apart from the Recharts figures'.
describe("legend_pos on a figure that keeps its shape", () => {
  const PINS = { __frame: true, columns: [
    col("Lat", [30.27, 34.75, 35.96]), col("Lon", [-97.74, -92.29, -83.92]), col("Kind", ["Depot", "Store", "Depot"], "string"), col("Load", [3, 8, 14]),
  ] } as FrameValue;
  const SHARES = { __frame: true, columns: [col("t", ["North", "South", "East", "Isles"], "string"), col("a", [100, 200, 300, 0.1])] } as FrameValue;
  const usMap = (c: string): Draw => (options) => (new UsMapNode().data({ frame: [PINS], options: [`c=${c};${options}`] } as never) as { chart: ChartValue }).chart;
  const waffle: Draw = (options) => (new ProportionNode({ op: "waffle" }).data({ frame: [SHARES], options: [options] } as never) as { chart: ChartValue }).chart;

  for (const [name, draw, words] of [
    ["Waffle", waffle, ["North", "South", "East", "Isles"]], ["US Map, categories", usMap("Kind"), ["Depot", "Store"]], ["US Map, a color scale", usMap("Load"), ["Load"]],
  ] as const) {
    it(`${name}: bottom, top, left and right each draw their own picture, every name in it`, async () => {
      const seen = await Promise.all(["", "legend_pos=bottom", "legend_pos=top", "legend_pos=left", "legend_pos=right"].map(async (o) => (await drawn(draw(o)))!));
      expect(seen[0]).toBe(seen[1]);
      expect(new Set(seen).size).toBe(4);
      for (const html of seen) for (const w of words) expect(html).toContain(w);
    });
  }
});
