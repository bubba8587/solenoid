// [[B3]] sameNodeEverywhere, [[C100]] chartIsAValue
import { lazy, memo, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChartShape } from "./chartCore";
import { tickUnit, niceBounds, facetGrid, toSeries, partSlices, figurePoints, HEAVY_FIGURE_POINTS } from "./chartCore";
import type { ChartOptions } from "../nodes/chartOptions";
import type { TornadoBar } from "./chartRender";
import type { ChartRef, ChartValue, ScalePayload, OverlayPayload, XYPayload, UsMapPayload, FacetPayload } from "../chartValue";
import { KpiCard, BulletBar, RecordCardView } from "./chartCards";
import type { FormatAnnotation } from "../formatAnnotationStore";
import { SurfaceView } from "./SurfaceView";
import { useChartColors } from "./chartCore";
import { useSeriesColors } from "./seriesColors";
// `ganttSvg` is imported eagerly: the export provider must return a string synchronously.
import { ganttSvg, type GanttPayload } from "@solenoid/gantt-layout";
import { LadderView } from "./ladderView";
import { ForecastView } from "./forecastView";
import { LocationBoardView } from "./locationBoardView";
import type { LadderAction } from "../nodes/ladderOps";
import { ControlsView, type OnControlAction } from "./ControlsView";
import { registerChartSvgProvider } from "../canvasCapture";
import { useHostNodeId } from "./nodeContext";
import { COUNT_STRIP_H, FullFigure, LeftOutSlot, roomyFontsize } from "./figureRoom";
import { MoreButton, useLeftOut, type OnExpand } from "./MoreButton";
import { drillFigure, expandFigure } from "./expandFigure";
import type { OnDrill } from "./CombinedPanel";
import { ChartTitle, titleHeight, UNTITLED_FIGURES } from "./chartTitle";
import {
  WaterfallView, CandleView, BoxplotView, CalHeatView, HeatmapView, WaffleView, QuiverView, ContourView,
} from "./chartCanvasViews";

export { useChartColors, toSeries } from "./chartCore";
export type { ChartShape } from "./chartCore";
export type { TornadoBar } from "./chartRender";

const ChartViewInner = lazy(() => import("./chartRender").then((m) => ({ default: m.ChartView })));
const GaugeArcInner = lazy(() => import("./chartRender").then((m) => ({ default: m.GaugeArc })));
const TornadoBarsInner = lazy(() => import("./chartRender").then((m) => ({ default: m.TornadoBars })));
const TreemapViewInner = lazy(() => import("./chartRender").then((m) => ({ default: m.TreemapView })));
const SankeyViewInner = lazy(() => import("./chartRender").then((m) => ({ default: m.SankeyView })));
const XYViewInner = lazy(() => import("./chartRender").then((m) => ({ default: m.XYView })));
const MultiSeriesViewInner = lazy(() => import("./chartRender").then((m) => ({ default: m.MultiSeriesView })));
const OverlayViewInner = lazy(() => import("./chartRender").then((m) => ({ default: m.OverlayView })));
const UsMapViewInner = lazy(() => import("./usMapView").then((m) => ({ default: m.UsMapView })));
const GanttFigureInner = lazy(() => import("@solenoid/gantt-react").then((m) => ({ default: m.GanttFigure })));

const GANTT_EXPORT_W = 1000;

const MULTI_SERIES_OPS = new Set<ChartShape>(["column", "bar", "line", "area", "radar"]);

function box(width: number | string, height: number): ReactNode {
  return <div style={{ width, height }} />;
}

type ChartViewProps = {
  onExpand?: OnExpand;
  onDrill?: OnDrill;
  op: ChartShape;
  series: { i: number; v: number }[];
  width: number;
  height: number;
  axes: boolean;
  opts?: ChartOptions;
  signColors?: { pos: string; neg: string };
  labels?: (string | number)[];
  fontScale?: number;
  refs?: readonly ChartRef[];
  unit?: string;
  axisFormat?: "percent";
};

export function ChartView(props: ChartViewProps) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <ChartViewInner {...props} />
    </Suspense>
  );
}

function TreemapView(props: { names: string[]; values: number[]; width: number; height: number; fscale?: number; onExpand?: OnExpand; onDrill?: OnDrill }) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <TreemapViewInner {...props} />
    </Suspense>
  );
}

function SankeyView(props: { sources: string[]; targets: string[]; values: number[]; width: number; height: number; fscale?: number; onExpand?: OnExpand; onDrill?: OnDrill }) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <SankeyViewInner {...props} />
    </Suspense>
  );
}

function XYView(props: { payload: XYPayload; width: number; height: number; opts?: ChartOptions; fontScale?: number; refs?: readonly ChartRef[] }) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <XYViewInner {...props} />
    </Suspense>
  );
}

function MultiSeriesView(props: {
  op: ChartShape; series: { name: string; values: (number | null)[] }[];
  labels?: (string | number)[]; width: number; height: number; axes: boolean;
  opts?: ChartOptions; fontScale?: number; refs?: readonly ChartRef[]; unit?: string; axisFormat?: "percent"; range2?: [number, number]; onExpand?: OnExpand;
}) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <MultiSeriesViewInner {...props} />
    </Suspense>
  );
}

function OverlayView(props: { payload: OverlayPayload; width: number; height: number; opts?: ChartOptions; fontScale?: number; refs?: readonly ChartRef[]; onExpand?: OnExpand }) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <OverlayViewInner {...props} />
    </Suspense>
  );
}

// The outlines ride the map's own chunk, so a graph without one never loads them.
function UsMapView(props: { payload: UsMapPayload; options: ChartOptions; width: number; height: number; fscale?: number }) {
  return (
    <Suspense fallback={box(props.width, props.height)}>
      <UsMapViewInner {...props} />
    </Suspense>
  );
}

function GanttView({ payload, width, height, virtualize, fontScale }: {
  payload: GanttPayload; width: number; height: number; virtualize?: boolean; fontScale?: number;
}) {
  const hostId = useHostNodeId();
  useEffect(() => {
    if (!hostId || virtualize) return;
    return registerChartSvgProvider(hostId, () => ganttSvg(payload, { width: GANTT_EXPORT_W }));
  }, [hostId, virtualize, payload]);
  return (
    <Suspense fallback={box(width, height)}>
      <GanttFigureInner payload={payload} width={width} height={height} virtualize={virtualize} fontScale={fontScale} />
    </Suspense>
  );
}

type FigureProps = {
  value: ChartValue; width: number; height: number; axes?: boolean;
  fontScale?: number;
  recordNav?: (delta: number) => void;
  /** Draws more of a Record figure's records in place; without it the button for the rest opens the popup. */
  recordMore?: () => void;
  /** A Choice Ladder's figure can change its node's choices when the surface knows the node. */
  ladderAction?: (a: LadderAction) => void;
  /** A Controls panel picks on its node when the surface knows the node. */
  controlAction?: OnControlAction;
  virtualize?: boolean;
  /** A KPI card's number format, from its Value input. */
  valueFormat?: FormatAnnotation;
};

const RESIZE_SETTLE_MS = 160;
/** A redraw that takes longer than this to reach the screen makes the figure stretch through a resize: under 20 frames a second. */
const SLOW_DRAW_MS = 50;

/** Times each redraw into `ms`: from its render to the frame after it painted.
 *  A newer redraw never cancels an older timing, since the next resize step lands before the frame that would end it. */
function useDrawTime(ms: { current: number }, deps: readonly unknown[]): void {
  const live = useRef(true);
  const start = performance.now();
  useLayoutEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => { if (live.current) ms.current = performance.now() - start; }));
  }, deps);
  useEffect(() => () => { live.current = false; }, []);
}

/** The size a heavy figure draws at: the live size once it has held still for a moment, else the last such size. */
function useSettledSize(width: number, height: number, heavy: boolean): { w: number; h: number } {
  const [settled, setSettled] = useState({ w: width, h: height });
  useEffect(() => {
    if (settled.w === width && settled.h === height) return;
    if (!heavy) { setSettled({ w: width, h: height }); return; }
    const t = setTimeout(() => setSettled({ w: width, h: height }), RESIZE_SETTLE_MS);
    return () => clearTimeout(t);
  }, [width, height, heavy, settled]);
  return heavy ? settled : { w: width, h: height };
}

// [[engineering#Performance]]: a resize of a heavy figure costs a transform per frame, and one redraw when it stops.
export const ChartFigure = memo(function ChartFigure(props: FigureProps) {
  const { value: given, width, height } = props;
  // Type picked for a big figure shrinks to what this one has room for.
  const fontsize = roomyFontsize(given.options?.fontsize, width);
  const value = useMemo(() => (fontsize === given.options?.fontsize ? given : { ...given, options: { ...given.options, fontsize } }), [given, fontsize]);
  const drawMs = useRef(0);
  const heavy = value.op !== "gantt" && (figurePoints(value) > HEAVY_FIGURE_POINTS || drawMs.current > SLOW_DRAW_MS);
  const { w, h } = useSettledSize(width, height, heavy);
  useDrawTime(drawMs, [value, w, h, props.fontScale]);
  // The wrappers stay in the tree when they stretch nothing, since adding them mid-resize would remount the figure.
  const stretched = w !== width || h !== height;
  return (
    <div style={stretched ? { width, height, overflow: "hidden" } : { display: "contents" }}>
      <div style={stretched ? { width: w, height: h, transform: `scale(${width / w}, ${height / h})`, transformOrigin: "0 0", willChange: "transform" } : { display: "contents" }}>
        <FigureBody {...props} value={value} width={w} height={h} />
      </div>
    </div>
  );
});

const FigureBody = memo(function FigureBody({ value, width, height, axes = true, fontScale, recordNav, recordMore, ladderAction, controlAction, virtualize, valueFormat }: FigureProps) {
  const fscale = (fontScale ?? 1) * ((value.options?.fontsize ?? 10) / 10);
  // Before any early return: a conditional hook here black-screens the app.
  const seriesColors = useSeriesColors();
  const hostId = useHostNodeId();
  const full = useContext(FullFigure);
  const onExpand: OnExpand = (from) => expandFigure(value, from, hostId);
  const share = value.payload?.kind === "proportion" ? value.payload : null;
  const drillShare: OnDrill | undefined = share ? (piece, nameOf, from) =>
    drillFigure(value, { ...value, payload: { ...share, names: piece.rows.map((d) => nameOf(d.i)), values: piece.rows.map((d) => d.v) } }, piece.name, full, from, hostId) : undefined;
  const title = value.options?.title?.trim();
  if (title && UNTITLED_FIGURES.has(value.op)) {
    const th = titleHeight(fscale);
    return (
      <div style={{ width, margin: "0 auto" }}>
        <ChartTitle text={title} fs={fscale} />
        <FigureBody
          value={{ ...value, options: { ...value.options, title: undefined } }}
          width={width} height={Math.max(0, height - th)} axes={axes} fontScale={fontScale} recordNav={recordNav} recordMore={recordMore} ladderAction={ladderAction} controlAction={controlAction} virtualize={virtualize} valueFormat={valueFormat}
        />
      </div>
    );
  }
  if (value.payload?.kind === "facet")
    return <FacetView value={value} payload={value.payload} width={width} height={height} axes={axes} fontScale={fontScale} />;
  if (value.op === "kpi" && value.payload?.kind === "kpi") return <KpiCard payload={value.payload} fscale={fscale} format={valueFormat} />;
  if (value.op === "scale" && value.payload?.kind === "scale")
    return value.payload.style === "dial"
      ? <ScaleDial payload={value.payload} width={width} height={height} fscale={fscale} />
      : <BulletBar payload={value.payload} width={width} fscale={fscale} />;
  if (value.op === "proportion" && value.payload?.kind === "proportion")
    return value.payload.layout === "treemap"
      ? <TreemapView names={value.payload.names} values={value.payload.values} width={width} height={height} fscale={fscale} onExpand={onExpand} onDrill={drillShare} />
      : <WaffleView payload={value.payload} options={value.options} width={width} height={height} colors={seriesColors} fscale={fscale} onExpand={onExpand} onDrill={drillShare} />;
  if (value.op === "sankey" && value.payload?.kind === "sankey") {
    const flows = value.payload, only = (of: readonly string[] | readonly number[], piece: Parameters<OnDrill>[0]) => piece.rows.map((d) => of[d.i]);
    return <SankeyView sources={flows.sources} targets={flows.targets} values={flows.values} width={width} height={height} fscale={fscale} onExpand={onExpand}
      onDrill={(piece, _nameOf, from) => drillFigure(value, { ...value, payload: { ...flows, sources: only(flows.sources, piece) as string[], targets: only(flows.targets, piece) as string[], values: only(flows.values, piece) as number[] } }, piece.name, full, from, hostId)} />;
  }
  if (value.op === "surface" && value.payload?.kind === "surface")
    return <SurfaceView payload={value.payload} options={value.options} width={width} height={height} />;
  if (value.op === "contour" && value.payload?.kind === "contour")
    return <ContourView payload={value.payload} options={value.options} width={width} height={height} fscale={fscale} />;
  if (value.op === "waterfall" && value.payload?.kind === "waterfall")
    return <WaterfallView payload={value.payload} width={width} height={height} fscale={fscale} />;
  if (value.op === "candle" && value.payload?.kind === "candle")
    return <CandleView payload={value.payload} width={width} height={height} fscale={fscale} />;
  if (value.op === "boxplot" && value.payload?.kind === "boxplot")
    return <BoxplotView payload={value.payload} width={width} height={height} fscale={fscale} />;
  if (value.op === "calheat" && value.payload?.kind === "calheat")
    return <CalHeatView payload={value.payload} options={value.options} width={width} height={height} fscale={fscale} />;
  if (value.op === "heatmap" && value.payload?.kind === "heatmap")
    return <HeatmapView payload={value.payload} options={value.options} width={width} height={height} fscale={fscale} />;
  if (value.op === "quiver" && value.payload?.kind === "quiver")
    return <QuiverView payload={value.payload} options={value.options} width={width} height={height} />;
  if (value.op === "record" && value.payload?.kind === "record")
    return <RecordCardView payload={value.payload} width={width} fscale={fscale} title={value.options?.title} onStep={recordNav} colorBy={value.options?.c} onMore={recordMore ?? ((from) => expandFigure(value, from, hostId))} />;
  if (value.payload?.kind === "xy")
    return <XYView payload={value.payload} width={width} height={height} opts={value.options} fontScale={fontScale} refs={value.refs} />;
  if (value.op === "overlay" && value.payload?.kind === "overlay")
    return <OverlayView payload={value.payload} width={width} height={height} opts={value.options} fontScale={fontScale} refs={value.refs} onExpand={(from) => expandFigure(value, from, hostId)} />;
  if (value.op === "gantt" && value.payload?.kind === "gantt")
    return <GanttView payload={value.payload} width={width} height={height} virtualize={virtualize} fontScale={fscale} />;
  if (value.op === "ladder" && value.payload?.kind === "ladder")
    return <LadderView payload={value.payload} width={width} height={height} fscale={fscale} onAction={ladderAction} />;
  if (value.op === "controls" && value.payload?.kind === "controls")
    return <ControlsView payload={value.payload} onAction={controlAction} fscale={fscale} />;
  if (value.op === "forecast" && value.payload?.kind === "forecast")
    return <ForecastView payload={value.payload} width={width} height={height} fscale={fscale} />;
  if (value.op === "locboard" && value.payload?.kind === "locboard")
    return <LocationBoardView payload={value.payload} width={width} height={height} fscale={fscale} onMore={(from) => expandFigure(value, from, hostId)} />;
  if (value.op === "usmap" && value.payload?.kind === "usmap")
    return <UsMapView payload={value.payload} options={value.options} width={width} height={height} fscale={fscale} />;
  if (value.op === "scatter" || value.op === "xyline" || value.op === "bubble") return EMPTY_FIGURE;
  return renderSeries(value, value.op as ChartShape, width, height, axes, onExpand, fontScale, (piece, nameOf, from) =>
    drillFigure(value, { ...value, values: piece.rows.map((d) => d.v), labels: piece.rows.map((d) => nameOf(d.i)) }, piece.name, full, from, hostId));
});

const EMPTY_FIGURE = <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;

function renderSeries(value: ChartValue, op: ChartShape, width: number, height: number, axes: boolean, onExpand: OnExpand, fontScale?: number, onDrill?: OnDrill) {
  if (value.series && value.series.length >= 2 && MULTI_SERIES_OPS.has(op)) {
    if (!value.series.some((s) => toSeries(s.values).length > 0)) return EMPTY_FIGURE;
    return <MultiSeriesView op={op} series={value.series} labels={value.labels} width={width} height={height} axes={axes} opts={value.options} fontScale={fontScale} refs={value.refs} unit={tickUnit(value.unit)} axisFormat={value.axisFormat} range2={value.range2} onExpand={onExpand} />;
  }
  const series = partSlices(op, toSeries(value.values));
  if (series.length === 0) return EMPTY_FIGURE;
  return <ChartView op={op} series={series} width={width} height={height} axes={axes} opts={value.options} labels={value.labels} fontScale={fontScale} refs={value.refs} unit={tickUnit(value.unit)} axisFormat={value.axisFormat} onExpand={onExpand} onDrill={onDrill} />;
}

export function GaugeArc(props: { pct: number; track: string; size: number }) {
  return (
    <Suspense fallback={box(props.size, props.size)}>
      <GaugeArcInner {...props} />
    </Suspense>
  );
}

/** Given a height, the dial grows to fill it (a resized Display, a Dashboard box); else it stays card-sized. The scale's
 *  ends sit on a row under the arc, where the arc's own ends would cover them. */
function ScaleDial({ payload, width, height, size, fscale = 1 }: { payload: ScalePayload; width?: number; height?: number; size?: number; fscale?: number }) {
  const { track } = useChartColors();
  const v = typeof payload.value === "number" && Number.isFinite(payload.value) ? payload.value : null;
  const frac = v === null ? 0 : Math.min(1, Math.max(0, v));
  const ends = Math.round(13 * fscale);
  const dim = size ?? Math.max(120, Math.min(width ?? 160, height ? (height - ends) / 0.55 : 200));
  return (
    <div style={{ position: "relative", width: dim, height: Math.round(dim * 0.55) + ends, margin: "2px auto 0", overflow: "hidden" }}>
      <GaugeArc pct={frac * 100} track={track} size={dim} />
      <div style={{ position: "absolute", left: 0, right: 0, top: Math.round(dim * 0.31), textAlign: "center", fontSize: Math.max(16, dim / 10) * fscale, fontWeight: 600, color: "var(--text)" }}>
        {v === null ? "—" : `${Math.round(v * 1000) / 10}%`}
      </div>
      <div style={{ position: "absolute", left: 4, bottom: 0, fontSize: 9 * fscale, color: "var(--text-dim)" }}>0%</div>
      <div style={{ position: "absolute", right: 4, bottom: 0, fontSize: 9 * fscale, color: "var(--text-dim)" }}>100%</div>
    </div>
  );
}

export function TornadoBars(props: { data: TornadoBar[]; grid: string; axis: string }) {
  // 218 is TORNADO_W, as a literal so reading it doesn't pull the lazy chunk.
  return (
    <Suspense fallback={box(218, Math.max(70, props.data.length * 22 + 16))}>
      <TornadoBarsInner {...props} />
    </Suspense>
  );
}

/** Value-axis figures pin every panel to the shared range; the others (a pie, a funnel) have no axis to pin. */
const FACET_AXED = new Set<string>(["column", "bar", "line", "area", "scatter", "xyline", "bubble"]);

const QUIET = () => {};

/** Small multiples: a grid of panels, `wrap` to a row or as near square as fits, each the same figure on its group's
 *  data, titled by the group and on one value range unless the options set the axis. Panels past the ones that fit are
 *  counted, and the popup shows them all. */
function FacetView({ value, payload, width, height: figH, axes, fontScale }: { value: ChartValue; payload: FacetPayload; width: number; height: number; axes: boolean; fontScale?: number }) {
  const root = useRef<HTMLDivElement>(null);
  const hostId = useHostNodeId();
  const n = payload.panels.length;
  const top = UNTITLED_FIGURES.has(value.op) || !value.options?.title?.trim() ? 0 : titleHeight((fontScale ?? 1) * ((value.options?.fontsize ?? 10) / 10));
  const all = n === 0 || facetGrid(n, width, figH - top, value.options?.wrap).shown === n;
  const beside = useContext(LeftOutSlot) !== null && !useContext(FullFigure);
  const strip = beside && !all && !top ? COUNT_STRIP_H : 0;
  const fitted = n === 0 ? null : facetGrid(n, width, figH - top - strip, value.options?.wrap);
  const told = useLeftOut(fitted && !all ? n - fitted.shown : 0);
  if (n === 0) return EMPTY_FIGURE;
  // A Waterfall's title strip is already drawn over the figure.
  const title = UNTITLED_FIGURES.has(value.op) ? undefined : value.options?.title?.trim();
  const fs = (fontScale ?? 1) * ((value.options?.fontsize ?? 10) / 10);
  const { cols, shown, panelW: pw, panelH: ph } = fitted ?? facetGrid(n, width, figH - top, value.options?.wrap);
  const pin = FACET_AXED.has(value.op) && payload.range;
  // An XY plot's shared ranges are its points' own, so a twentieth of the span each side keeps an edge marker whole.
  const xyPad = (r: [number, number]): [number, number] => { const d = (r[1] - r[0]) / 20; return [r[0] - d, r[1] + d]; };
  // Each shared range rounded out to its round step, so every panel's axis ends on a tick of its own.
  const nice = (r: [number, number]) => niceBounds(r[0], r[1]);
  const xy = payload.panels.some((p) => p.payload?.kind === "xy");
  const yr = payload.range && nice(xy ? xyPad(payload.range) : payload.range);
  const xr = payload.xrange ? nice(xyPad(payload.xrange)) : undefined;
  // A panel's own bars left out are the whole figure's to say, by its Expand.
  const grid = (
    <LeftOutSlot.Provider value={QUIET}>
    <div className="sol-facet" style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, ${pw}px)`, gap: 10, width, paddingTop: strip || undefined }}>
      {payload.panels.slice(0, shown).map((p, i) => (
        <ChartFigure
          key={i}
          width={pw}
          height={ph}
          axes={axes}
          fontScale={fontScale}
          value={{
            ...value,
            // A bridge takes the span every panel's running totals share.
            payload: p.payload?.kind === "waterfall" && payload.range ? { ...p.payload, range: payload.range } : p.payload,
            values: p.values ?? null,
            labels: p.labels,
            series: p.series,
            range2: payload.range2 && nice(payload.range2),
            options: {
              ...value.options,
              facet: undefined,
              title: p.title,
              ...(pin && value.options?.ymin === undefined ? { ymin: yr![0] } : null),
              ...(pin && value.options?.ymax === undefined ? { ymax: yr![1] } : null),
              ...(xr && value.options?.xmin === undefined ? { xmin: xr[0] } : null),
              ...(xr && value.options?.xmax === undefined ? { xmax: xr[1] } : null),
            },
          }}
        />
      ))}
    </div>
    </LeftOutSlot.Provider>
  );
  if (!title && (shown === n || told)) return grid;
  return (
    <div ref={root} style={{ width }}>
      {title && <ChartTitle text={title} fs={fs} />}
      {grid}
      {shown < n && !told && (
        <div className="sol-record__more" style={{ marginTop: 0, display: "flex", justifyContent: "flex-end" }}>
          <MoreButton n={n - shown} expands title="Show every panel" onOpen={() => expandFigure(value, root.current, hostId)} />
        </div>
      )}
    </div>
  );
}
