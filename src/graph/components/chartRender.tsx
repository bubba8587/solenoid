// [[C100]] chartIsAValue
import { fitText, textWidth, widestText } from "./textWidth";
import { formatNumberSpec } from "../numberSpec";
import { BarChart, Bar, LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, RadialBarChart, RadialBar, PolarAngleAxis, PolarGrid, PolarRadiusAxis, RadarChart, Radar, PieChart, Pie, ScatterChart, Scatter, FunnelChart, Funnel, LabelList, Cell, Treemap, Sankey, ComposedChart, Symbols, Brush, ReferenceLine, ReferenceArea, ReferenceDot, getNiceTickValues, usePlotArea, useXAxisScale, useYAxisScale, useXAxisInverseScale, useYAxisInverseScale } from "recharts";
import { useContext, type SyntheticEvent, type ComponentProps, useId, useMemo, useState, useSyncExternalStore, type ReactElement, type ReactNode, type PointerEvent, type MouseEvent } from "react";
import "./chartView.css";
import { formatScalar } from "./format";
import { LEGEND_GAP, LEGEND_ROW_H, LegendAround, SCALE_H, SeriesLegend, SideScale, asideRows, legendCap, legendSide, rowInsets, scaleWidth } from "./SeriesLegend";
import { COUNT_STRIP_H, FullFigure, drawsNames, isWide, roomyFontsize } from "./figureRoom";
import { FigureMore, type ListItem, type OnExpand } from "./MoreButton";
import { fullestColumn, sankeyParts } from "./sankeyParts";
import { combineSmall, drawnSizes, edgeStrip, isCombined, partsBySize, pieceName, smallShare, type Part } from "./combineSmall";
import { combinedColor, combinedFill, shareText, useCombinedPanel, type OnDrill } from "./CombinedPanel";
import { useChartColors, spreadApart, BAR_PX, MUTED, axisTick, compactTick, valueAxisWidth, valueTickFormat, edgeRoom, categoryInterval, categoryAxisWidth, niceTicks, niceBounds, endTicks, fitTicks, slantedLabels, logTicks, legendRows, dateTicks, partSlices, useSeriesSpotlight, regionLabelColor, barRows, barsFit, minMaxDecimate, leastSlice, LEAST_PX, ringsFit, spokeRoom, stagesFit, thinBars, refShape, thinXY, envelopeRows, type ChartShape, type ThinMode, tickWithUnit } from "./chartCore";
import { useSeriesColors } from "./seriesColors";
import type { ChartOptions, LineStyle, MarkerShape } from "../nodes/chartOptions";
import type { ChartValue, OverlayPayload, XYPayload, XYPoint, ChartRef } from "../chartValue";
import type { RegionCuts, RegionPoint } from "../nodes/visual";
import { coreRegionKeys } from "../engineWasm";
import { stopDragStart } from "../coarse";
import { formatDateSerial } from "../nodes/dateSerial";
import { formatFrameCell } from "../frame";
import { heightRampColor, resolveColor, PALETTE, contrastInk } from "../palette";
import { colormapRgb } from "../colormaps";
import { ChartTitle, titleHeight } from "./chartTitle";
import { iterMin, iterMax } from "../nodes/mathUtils";

const LINE_DOT_R = 2;
/** A line's marker: a solid dot in the series' color, as an XY chart's points are (Recharts' own is a white dot ringed
 *  in the color). */
const lineDot = (color: string, r: number, opacity = 1, marker?: boolean | MarkerShape) => {
  const shape = typeof marker === "string" ? marker : "circle";
  if (shape === "circle") return { r, fill: color, fillOpacity: opacity, stroke: "none" };
  return (p: { cx?: number; cy?: number; key?: string | number | bigint | null; index?: number }) => (
    <MarkerSymbol key={String(p.key ?? p.index)} shape={shape} cx={p.cx} cy={p.cy} r={r} fill={color} opacity={opacity} />
  );
};
/** A marker of radius `r` as a shape: every shape takes the circle's area, so none reads larger than another. */
function MarkerSymbol({ shape, cx, cy, r, fill, opacity }: { shape: MarkerShape; cx?: number; cy?: number; r: number; fill: string; opacity: number }) {
  if (cx == null || cy == null) return <g />;
  if (shape === "circle") return <circle cx={cx} cy={cy} r={r} fill={fill} fillOpacity={opacity} />;
  return <Symbols type={shape} cx={cx} cy={cy} size={Math.PI * r * r} fill={fill} fillOpacity={opacity} stroke="none" />;
}
const SCATTER_DOT_R = 3;
const PLOT_TOP = 14;
const ALL_TICKS_UPTO = 12;

function ChartTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: { value?: number }[];
  label?: number | string;
}) {
  if (!active || !payload || !payload.length) return null;
  const v = payload[0]?.value;
  const idx = Number(label);
  return (
    <div style={{ fontSize: 11, padding: "2px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      <span style={{ color: "var(--text-dim)" }}>#{Number.isFinite(idx) ? Math.round(idx) + 1 : "?"}</span>
      {"  "}
      {tipValue(v)}
    </div>
  );
}

// An object value must become a string here, or React throws on it as a child.
function tipValue(v: unknown): string {
  if (typeof v === "number") return formatScalar(v);
  if (v == null) return "";
  if (typeof v === "object") return String((v as { code?: string }).code ?? "—");
  return String(v);
}

const TIP = <Tooltip isAnimationActive={false} cursor={{ stroke: "rgba(128,128,128,0.5)", fill: "rgba(128,128,128,0.12)" }} content={<ChartTooltip />} />;

/** A piece of a whole: its name, value and share. */
function PartTooltip({ active, payload, over, total, nameOf, text }: { active?: boolean; payload?: { payload?: unknown }[]; over?: Part | null; total: number; nameOf: (i: number) => string; text: (v: number) => string }) {
  const p = over ?? (payload?.[0]?.payload as Part | undefined);
  if (!active || !p || typeof p.v !== "number") return null;
  const name = pieceName(p, nameOf);
  return (
    <div style={{ fontSize: 11, padding: "2px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      {name && <div style={{ fontWeight: 600 }}>{name}</div>}
      {text(p.v)}, {shareText(p.v / total)}
    </div>
  );
}

/** A funnel's stage or a radial's ring: its name and value, with no share, since they are no parts of one whole. */
function SliceTooltip({ active, payload, nameOf }: { active?: boolean; payload?: { value?: number; payload?: unknown }[]; nameOf: (i: number) => string }) {
  if (!active || !payload || !payload.length) return null;
  const v = payload[0]?.value, row = payload[0]?.payload as { i?: number } | undefined;
  return (
    <div style={{ fontSize: 11, padding: "2px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      {typeof row?.i === "number" && <div style={{ fontWeight: 600 }}>{nameOf(row.i)}</div>}
      {tipValue(v)}
    </div>
  );
}

const RADIAN = Math.PI / 180;
export function sanitizeChartLabel(raw: string, cap = 16): string {
  let clean = "";
  for (const ch of raw) {
    const c = ch.codePointAt(0);
    clean += (c !== undefined && (c < 0x20 || (c >= 0x7f && c <= 0x9f))) ? " " : ch;
  }
  clean = clean.replace(/\s+/g, " ").trim();
  const cps = [...clean]; // code points, so the cap never splits a surrogate pair
  return cps.length > cap ? `${cps.slice(0, cap - 1).join("").trimEnd()}…` : clean;
}

type AxisDomain = [number | string, number | string];

/** The value axis' bounds: a bound left unset stays where the axis puts it with neither set, the floor at 0. */
function yDomainOf(opts: ChartOptions | undefined): AxisDomain | undefined {
  return opts?.ymin !== undefined || opts?.ymax !== undefined ? [opts?.ymin ?? 0, opts?.ymax ?? "auto"] : undefined;
}

/** Where a value axis over `values` ticks, so its gutter is measured on the labels it draws: Recharts' own round ticks
 *  while an end is open, and `endTicks`, which the axis takes as `given`, once both are set. */
function valueTicks(values: Iterable<unknown>, domain: AxisDomain | undefined): { ticks: number[]; given?: number[] } {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (typeof v === "number" && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (hi < lo) return { ticks: [] };
  const [from, to] = domain ?? [0, "auto"];
  if (typeof from === "number") lo = Math.min(lo, from);
  if (typeof to === "number") hi = Math.max(hi, to);
  if (typeof from === "number" && typeof to === "number") {
    const given = endTicks(lo, hi);
    return { ticks: given, given };
  }
  return { ticks: getNiceTickValues([lo, hi], 5) };
}

/** `tick_angle` on a category axis: what the axis takes, and the plot margins the slanted labels need at its two ends. */
function slantAxis(angle: number, labels: readonly string[], plotW: number, fs: number, maxH: number, band: number) {
  const s = slantedLabels(labels, angle, plotW, fs, maxH);
  const over = Math.max(0, s.reach - band / 2);
  return { height: s.height, interval: s.interval, room: s.room, left: angle < 0 ? over : 0, right: angle > 0 ? over : 0, tick: { angle, textAnchor: angle < 0 ? "end" as const : "start" as const } };
}

/** `annot` on a Column or Bar chart: each bar's value past its end (before a negative one), in `fmt` when set, else
 *  the axis's compact form with its currency sign. Recharts' own positions put a negative bar's label at the zero
 *  line, so the end is worked out from the bar's rectangle. */
function barValueLabels(horizontal: boolean, fs: number, fill: string, text: (v: number) => string) {
  return (
    <LabelList
      dataKey={undefined as never}
      content={(p: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: unknown }) => {
        const v = typeof p.value === "number" ? p.value : Number(p.value);
        if (!Number.isFinite(v)) return null;
        const x = Number(p.x), y = Number(p.y), w = Number(p.width), h = Number(p.height);
        const t = text(v);
        if (horizontal) {
          const neg = v < 0;
          const end = neg ? Math.min(x, x + w) - 4 : Math.max(x, x + w) + 4;
          return <text x={end} y={y + h / 2} dy="0.35em" textAnchor={neg ? "end" : "start"} fill={fill} fontSize={9 * fs}>{t}</text>;
        }
        const neg = v < 0;
        const end = neg ? Math.max(y, y + h) + 4 : Math.min(y, y + h) - 4;
        return <text x={x + w / 2} y={end} dy={neg ? "0.8em" : 0} textAnchor="middle" fill={fill} fontSize={9 * fs}>{t}</text>;
      }}
    />
  );
}

/** The axis padding `annot`'s labels need past the value axis's ends, in px: on a Bar the widest positive label's on
 *  the right and the widest negative one's on the left; on a Column a line above and below. Padding the axis, not the
 *  plot, keeps the label of the longest bar clear of the category axis. */
function barLabelPad(values: Iterable<number | null | undefined>, text: (v: number) => string, fs: number, horizontal: boolean) {
  const pos: string[] = [], neg: string[] = [];
  let anyPos = false, anyNeg = false;
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (v < 0) { anyNeg = true; if (horizontal) neg.push(text(v)); } else { anyPos = true; if (horizontal) pos.push(text(v)); }
  }
  if (!horizontal) return { top: anyPos ? Math.ceil(12 * fs) : 0, bottom: anyNeg ? Math.ceil(12 * fs) : 0 };
  const room = (of: string[]) => (of.length ? Math.ceil(widestText(of, 9 * fs)) + 8 : 0);
  return { left: room(neg), right: room(pos) };
}

export function ChartView({
  op, series: given, width, height, axes, opts, signColors, labels, fontScale, refs, unit, axisFormat, onExpand, onDrill,
}: {
  onDrill?: OnDrill;
  onExpand?: OnExpand;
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
  /** The unit the values share (`ChartValue.unit`): the value axis wears it. */
  unit?: string;
  axisFormat?: "percent";
}) {
  const { grid, axis, viz } = useChartColors();
  const seriesColors = useSeriesColors();
  // `brush`: the plot draws the rows the slider picks, thinned anew. Rows are label positions, which skip blanks.
  const nRows = Math.max(labels?.length ?? 0, given.length ? given[given.length - 1].i + 1 : 0);
  const full = useContext(FullFigure) || isWide(width);
  const bars = op === "column" || op === "bar";
  const barRoom = op === "bar" ? height : width;
  // Bars too many to draw: where there is nowhere bigger to open, the slider reaches every one.
  const brushOn = axes && nRows > 2 && ((opts?.brush === true && (op === "line" || op === "area" || op === "column")) || (bars && full && !barsFit(given.length, barRoom)));
  const [rangeLo, rangeHi, setRange] = useRowRange(nRows);
  const inRange = brushOn ? given.filter((d) => d.i >= rangeLo && d.i <= rangeHi) : given;
  // A sparkline's bars, with no axes, go down to a pixel.
  const series = op === "line" || op === "area" ? minMaxDecimate(inRange, width) : bars ? thinBars(inRange, barRoom, axes ? undefined : 1)
    : op === "radar" ? thinBars(inRange, spokeRoom(Math.min(width, height) * 0.36)) : inRange;
  const paint = (i: number) => seriesColors[i % seriesColors.length];
  // A Pie, Funnel or Radial slice spotlights on a click, as a legend entry does on a multi-series chart.
  // A slice is known by its row, a pie's combined pieces by theirs, below zero.
  const sliceKeys = [...series.map((d) => d.i), ...(op === "pie" ? Array.from({ length: 24 }, (_, k) => -1 - k) : [])];
  const spotlight = useSeriesSpotlight(sliceKeys.map(String));
  const sliceDim = (i: number) => spotlight.dim(sliceKeys.indexOf(i));
  const sliceLit = (i: number) => spotlight.on !== null && sliceKeys[spotlight.on] === i;
  const pickSlice = (i: number) => { const at = sliceKeys.indexOf(i); if (at >= 0) spotlight.pick(at); };
  const fs = (fontScale ?? 1) * ((opts?.fontsize ?? 10) / 10);
  // recharts measures a tick by its `style` to wrap it, so the style carries the size the tick draws at.
  const AXIS = { fontSize: 9 * fs, fill: axis, style: { fontSize: `${9 * fs}px` } } as const;
  // A numeric index axis hands back fractional ticks (0.5, 1.5), so round to a datum.
  const tickFmt = (i: number | string) => {
    const n = Number(i);
    if (!Number.isFinite(n)) return "";
    const idx = Math.round(n);
    if (labels) {
      const lab = labels[idx];
      if (lab == null || typeof lab === "object") return "";
      return typeof lab === "number" ? axisTick(lab) : String(lab);
    }
    return idx >= 0 ? String(idx + 1) : "";
  };

  const color = markColor(opts?.color, viz);
  const lw = opts?.linewidth ?? 1.5;
  const showGrid = axes && (opts?.grid ?? true);
  const showMarkers = opts?.marker ?? axes;
  const dotR = opts?.markersize ?? LINE_DOT_R;
  const fillAlpha = opts?.alpha ?? 0.25;
  const yDomain = yDomainOf(opts);
  // `secondary_y` on a one-series Column, Line or Area moves its axis right, as pandas draws it.
  const flip = (op === "column" || op === "line" || op === "area") && opts?.secondary_y !== undefined;
  const xLabel = axes && opts?.xlabel
    ? { value: opts.xlabel, position: "insideBottom" as const, offset: -3, fontSize: 10 * fs, fill: axis }
    : undefined;
  const yLabel = axes && opts?.ylabel
    ? { value: opts.ylabel, angle: flip ? 90 : -90, position: flip ? "insideRight" as const : "insideLeft" as const, fontSize: 10 * fs, fill: axis }
    : undefined;
  const title = opts?.title;
  const titleH = title ? titleHeight(fs) : 0;
  const chartH = height - titleH - (brushOn ? BRUSH_H : 0);
  const yAxis = valueTicks(series.map((d) => d.v), yDomain);
  const yFmt = valueTickFormat([], yAxis.ticks, unit, axisFormat);
  const annot = opts?.annot === true;
  const annotText = (v: number) =>
    (opts?.fmt ? formatNumberSpec(v, opts.fmt) : null)
    ?? (!unit && axisFormat === "percent" ? `${compactTick(v * 100)}%` : tickWithUnit(compactTick(v), unit));
  const yAxisW = axes ? valueAxisWidth(yAxis.ticks, fs, !!yLabel, yFmt) : 0;
  const bottomM = axes ? (xLabel ? 18 : 4) : 2;
  // `reversed` runs the categories from the far end: the first label on the right.
  const reversed = opts?.reversed === true;
  const edgeLabel = (end: "left" | "right") => tickFmt(series[(end === "left") !== reversed ? 0 : series.length - 1]?.i ?? 0);
  const curved = op === "line" || op === "area";
  const slant = axes && opts?.tick_angle && op !== "bar"
    ? slantAxis(opts.tick_angle, series.map((d) => tickFmt(d.i)), width - yAxisW, fs, chartH * 0.45, curved ? 0 : (width - yAxisW) / Math.max(1, series.length))
    : null;
  // A line or area puts its last point on the plot's right edge, its label centered there; a Bar its last value tick.
  const lineEdge = slant ? Math.max(8, slant.right) : curved ? edgeRoom(edgeLabel("right"), fs)
    : op === "bar" && yAxis.ticks.length ? edgeRoom(yFmt(yAxis.ticks[yAxis.ticks.length - 1]), fs) : 8;
  const rightM = flip ? Math.max(4, lineEdge - yAxisW) : lineEdge;
  // A line's first label sits on the plot's left edge, over the axis there, or the open edge once its axis moved right.
  const leftM = slant ? Math.max(0, slant.left - (flip ? 0 : yAxisW)) : curved ? Math.max(0, edgeRoom(edgeLabel("left"), fs) - (flip ? 0 : yAxisW)) : 0;
  const margin = axes ? { top: PLOT_TOP, right: rightM, bottom: bottomM, left: leftM } : { top: 2, right: 2, bottom: 2, left: 2 };
  const catInterval = series.length <= ALL_TICKS_UPTO ? 0 : undefined;
  const xInterval = slant ? slant.interval : series.length <= ALL_TICKS_UPTO
    ? categoryInterval(series.map((d) => tickFmt(d.i)), width - yAxisW - margin.right - margin.left, fs)
    : undefined;
  const refCtx = brushOn
    ? { axis, fs, reversed, xLo: rangeLo, xHi: Math.max(rangeLo + 1, rangeHi), pw: width - yAxisW - margin.right - leftM }
    : { axis, fs, reversed, xLo: 0, xHi: Math.max(1, (labels?.length ?? series.length) - 1), pw: width - yAxisW - margin.right - leftM };
  const refAt = snapAt(categoryAt(labels), series === given ? null : series.map((d) => d.i));
  const refEls = refMarks(refs, refAt, refCtx);
  const refElsSwap = refMarks(refs, refAt, { ...refCtx, swap: true });

  const curve = opts?.curve ?? "linear";
  const connectNulls = opts?.connect_nulls === true;
  const xTickProps = slant ? { ...AXIS, ...slant.tick } : AXIS;
  const xTickFmt = slant ? (i: number | string) => fitText(tickFmt(i), 9 * fs, slant.room) : tickFmt;
  const xAxisH = slant ? slant.height : xLabel ? 28 : undefined;
  const yShown = fitTicks(yAxis.given, chartH - margin.top - margin.bottom - (xAxisH ?? 30), fs);
  const syncId = opts?.sync_id || undefined;
  const colRadius: [number, number, number, number] | undefined = opts?.bar_radius ? [opts.bar_radius, opts.bar_radius, 0, 0] : undefined;
  const barRadius: [number, number, number, number] | undefined = opts?.bar_radius ? [0, opts.bar_radius, opts.bar_radius, 0] : undefined;

  const whole = op === "pie" ? partSlices(op, series).reduce((sum, d) => sum + d.v, 0) : 0;
  const pieText = (n: number) => tickWithUnit(String(tipValue(n)), unit);
  /** A pie's slice, a funnel's stage or a radial's ring by its name, or by its place where it has none, as a treemap's box is. */
  const partName = (i: number) => (labels && tickFmt(i)) || `#${i + 1}`;
  const combinedPanel = useCombinedPanel({ total: whole, nameOf: partName, text: pieText, onDrill });
  // What the figure left out: bars open it bigger; a part of a whole is listed with its value.
  let more = axes && bars && !brushOn ? inRange.length - series.length : 0;
  let items: (() => ListItem[]) | undefined;
  const listed = (rows: readonly { i: number; v: number }[], nameOf: (i: number) => string, colored = true) => () =>
    rows.map((d) => ({ name: nameOf(d.i), value: String(tipValue(d.v)), color: colored ? paint(d.i) : undefined }));

  let chart;
  if (op === "line") {
    chart = (
      <LineChart width={width} height={chartH} data={series} margin={margin} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} />}
        {axes && <XAxis dataKey="i" tick={xTickProps} tickLine={false} tickFormatter={xTickFmt} interval={xInterval} label={xLabel} height={xAxisH} reversed={reversed} />}
        {axes && <YAxis orientation={flip ? "right" : "left"} tick={AXIS} tickLine={false} tickFormatter={yFmt} width={yAxisW} domain={yDomain} ticks={yShown} label={yLabel} />}
        {axes && refEls}
        {TIP}
        <Line type={curve} connectNulls={connectNulls} dataKey="v" stroke={color} strokeOpacity={opts?.alpha ?? 1} strokeWidth={lw} isAnimationActive={false} dot={showMarkers ? lineDot(color, dotR, opts?.alpha ?? 1, opts?.marker) : false} />
      </LineChart>
    );
  } else if (op === "area") {
    chart = (
      <AreaChart width={width} height={chartH} data={series} margin={margin} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} />}
        {axes && <XAxis dataKey="i" tick={xTickProps} tickLine={false} tickFormatter={xTickFmt} interval={xInterval} label={xLabel} height={xAxisH} reversed={reversed} />}
        {axes && <YAxis orientation={flip ? "right" : "left"} tick={AXIS} tickLine={false} tickFormatter={yFmt} width={yAxisW} domain={yDomain} ticks={yShown} label={yLabel} />}
        {axes && refEls}
        {TIP}
        <Area type={curve} connectNulls={connectNulls} dataKey="v" stroke={color} fill={color} fillOpacity={fillAlpha} strokeWidth={lw} isAnimationActive={false} dot={showMarkers ? lineDot(color, dotR, 1, opts?.marker) : false} />
      </AreaChart>
    );
  } else if (op === "bar") {
    const catW = categoryAxisWidth(series.map((d) => tickFmt(d.i)), width, fs, !!yLabel);
    chart = (
      <BarChart width={width} height={chartH} data={series} layout="vertical" margin={margin} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} horizontal={false} />}
        {axes && <XAxis type="number" tick={AXIS} tickLine={false} tickFormatter={yFmt} domain={yDomain} ticks={yAxis.given} label={xLabel} height={xLabel ? 28 : undefined} padding={annot ? barLabelPad(series.map((d) => d.v), annotText, fs, true) : undefined} />}
        {axes && <YAxis type="category" dataKey="i" tick={AXIS} tickLine={false} width={catW} tickFormatter={(i) => fitText(tickFmt(i), 9 * fs, catW - 10 - (yLabel ? 14 : 0))} interval={catInterval} reversed={reversed} label={yLabel} />}
        {axes && refElsSwap}
        {TIP}
        <Bar dataKey="v" fill={color} fillOpacity={fillAlpha < 1 && opts?.alpha !== undefined ? fillAlpha : 1} radius={barRadius} isAnimationActive={false}>
          {annot && barValueLabels(true, fs, axis, annotText)}
        </Bar>
      </BarChart>
    );
  } else if (op === "pie") {
    const all = partSlices(op, series);
    const pieMode = opts?.pielabels ?? "outside";
    const labeled = pieMode !== "off";
    const pad = !labeled ? 6 : pieMode === "inside" ? Math.min(16, width * 0.07) : Math.min(30, width * 0.12);
    const r = Math.max(18, Math.min(width, chartH) / 2 - pad);
    const { drawn: slices, combined } = combineSmall(all, smallShare, (n) => tickWithUnit(compactTick(n), unit));
    more = combined;
    const colorOf = combinedColor(slices, seriesColors);
    const sliceFill = (d: Part) => (isCombined(d) ? combinedFill(colorOf(d)) : paint(d.i));
    items = () => partsBySize(slices).map((d) => ({ name: partName(d.i), value: String(tipValue(d.v)), color: sliceFill(d.piece) }));
    const innerR = opts?.inner_radius ? (r * opts.inner_radius) / 100 : 0;
    const startAngle = opts?.start_angle ?? 0;
    const endAngle = opts?.end_angle ?? startAngle + 360;
    const padAngle = opts?.pad_angle ?? 0;
    const turn = Math.min(1, Math.abs(endAngle - startAngle) / 360) || 1;
    const sizes = drawnSizes(slices, leastSlice(r, turn));
    // A picked slice the pie no longer draws (it combined, or came apart) mutes nothing.
    const pieDim = slices.some((d) => sliceLit(d.i)) ? sliceDim : () => 1;
    const pieData = slices.map((d, k) => ({ ...d, size: sizes[k] }));
    const cap = width < 260 ? 10 : 16;
    const stub = 7;
    const font = 9 * fs;
    // A sliver of a slice has no label, but the combined piece, thin by nature, always does. The labels beside the pie
    // are set apart in their slices' order, so close ones neither overlap nor cross.
    const sizeSum = sizes.reduce((a, b) => a + b, 0) || 1;
    const labelAt = new Map<number, number>();
    let turned = 0;
    const beside = sizes.flatMap((v, k) => {
      turned += v;
      const share = v / sizeSum, mid = (startAngle + ((endAngle - startAngle) * (turned - v / 2)) / sizeSum) * RADIAN;
      if (!isCombined(slices[k]) && share < 0.03) return [];
      return pieMode === "inside" && share >= 0.06 ? [] : [{ k, right: Math.cos(mid) >= 0, y: chartH / 2 - (r + stub) * Math.sin(mid) }];
    });
    for (const right of [true, false]) {
      const side = beside.filter((d) => d.right === right).sort((a, b) => a.y - b.y);
      spreadApart(side.map((d) => d.y), font * 1.2, font * 0.6, chartH - font * 0.6).forEach((y, n) => labelAt.set(side[n].k, y));
    }
    const pieLabel = (p: { cx?: number; cy?: number; midAngle?: number; outerRadius?: number; index?: number; percent?: number; payload?: unknown }) => {
      const cx = p.cx ?? 0, cy = p.cy ?? 0, mid = p.midAngle ?? 0, outerR = p.outerRadius ?? 0, index = p.index ?? 0;
      const rowI = (p.payload as { i?: number } | undefined)?.i ?? slices[index]?.i ?? index;
      const piece = slices[index];
      const name = piece && isCombined(piece) && piece.rows.length > 1 ? piece.name : sanitizeChartLabel(piece ? pieceName(piece, partName) : partName(rowI), cap);
      const pct = p.percent ?? 0;
      if (!name || !piece) return null;
      const cos = Math.cos(-mid * RADIAN), sin = Math.sin(-mid * RADIAN);
      if (pieMode === "inside" && pct >= 0.06) {
        const rr = innerR > 0 ? (innerR + outerR) / 2 : outerR * 0.62;
        const x = cx + rr * cos, y = cy + rr * sin;
        const w = name.length * font * 0.6 + 6, h = font + 4;
        return (
          <g>
            <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={3} fill="var(--surface)" opacity={0.72} />
            <text x={x} y={y} fill={axis} fontSize={font} textAnchor="middle" dominantBaseline="central">{name}</text>
          </g>
        );
      }
      const y = labelAt.get(index);
      if (y === undefined) return null;
      const side = cos >= 0 ? 1 : -1;
      const sx = cx + outerR * cos, sy = cy + outerR * sin;
      const mx = cx + (outerR + stub) * cos;
      const colX = cx + (outerR + stub) * side;
      // A name is cut to the room beside the pie; with none for a few letters, it and its line both go.
      const shown = fitText(name, font, side > 0 ? width - colX - 4 : colX - 4);
      if (!shown || (shown !== name && [...shown].length < 4)) return null;
      return (
        <g>
          <polyline points={`${sx},${sy} ${mx},${y} ${colX},${y}`} stroke={grid} fill="none" />
          <text x={colX + side * 3} y={y} fill={axis} fontSize={font} textAnchor={side > 0 ? "start" : "end"} dominantBaseline="central">{shown}</text>
        </g>
      );
    };
    chart = (
      <PieChart width={width} height={chartH}>
        <Pie data={pieData} dataKey="size" nameKey="i" cx="50%" cy="50%" innerRadius={innerR} outerRadius={r} startAngle={startAngle} endAngle={endAngle} paddingAngle={padAngle} stroke="var(--surface)" isAnimationActive={false}
             label={labeled ? pieLabel : undefined} labelLine={false}
             onClick={(_e, k, ev) => {
               const d = slices[k];
               if (!d) return;
               if (isCombined(d) && !sliceLit(d.i)) combinedPanel.press(ev, d);
               pickSlice(d.i);
             }}>
          {slices.map((d) => <Cell key={d.i} fill={sliceFill(d)} fillOpacity={pieDim(d.i)} className="sol-slice" />)}
        </Pie>
        <Tooltip isAnimationActive={false} content={<PartTooltip total={whole} nameOf={partName} text={pieText} />} />
      </PieChart>
    );
  } else if (op === "radar") {
    more = inRange.length - series.length;
    items = listed(inRange, tickFmt, false);
    chart = (
      <RadarChart width={width} height={chartH} data={series} cx="50%" cy="50%" outerRadius="72%">
        {(opts?.grid ?? true) && <PolarGrid stroke={grid} />}
        <PolarAngleAxis dataKey="i" tick={AXIS} tickFormatter={tickFmt} />
        {/* Radial tick text would print rotated on the polygon. */}
        <PolarRadiusAxis tick={false} axisLine={false} tickCount={4} domain={yDomain} />
        {TIP}
        {/* The palette, never `color`. */}
        <Radar dataKey="v" stroke={paint(0)} fill={paint(0)} fillOpacity={fillAlpha} strokeWidth={lw} isAnimationActive={false} dot={showMarkers ? lineDot(paint(0), dotR, 1, opts?.marker) : false} />
      </RadarChart>
    );
  } else if (op === "radialbar") {
    // recharts colors a ring by the `fill` on its row.
    const all = partSlices(op, series);
    const drawn = all.slice(0, ringsFit(Math.min(width, chartH) / 2));
    more = all.length - drawn.length;
    items = listed(all, partName);
    const rings = drawn.map((d) => ({ ...d, name: sanitizeChartLabel(partName(d.i)), fill: paint(d.i) }));
    const side = legendSide(opts?.legend_pos, rings.map((d) => d.name), width, fs, { rows: asideRows(chartH) });
    const rows = !side.aside ? legendRows(rings.map((d) => d.name), width - 2 * rowInsets(side).insetLeft, fs, legendCap(width, chartH)) : 0;
    const ringH = chartH - rows * LEGEND_ROW_H - (rows ? LEGEND_GAP : 0);
    const ringW = side.aside ? Math.min(ringH, width - side.width - LEGEND_GAP) : width;
    const legend = <SeriesLegend series={rings} paint={(k) => rings[k].fill} dim={(k) => sliceDim(rings[k].i)} onPick={(k) => pickSlice(rings[k].i)} fs={fs} color={axis} width={width} {...rowInsets(side)} rows={rows} aside={side.aside ? { width: side.width, corner: side.corner, height: chartH } : undefined} />;
    chart = (
      <LegendAround side={side} legend={legend} plot={ringW}>
      <RadialBarChart width={ringW} height={ringH} cx="50%" cy="50%" innerRadius="18%" outerRadius="92%" data={rings} startAngle={90} endAngle={-270}>
        <RadialBar dataKey="v" background={{ fill: grid }} cornerRadius={3} isAnimationActive={false} onClick={(_e, k) => { if (rings[k]) pickSlice(rings[k].i); }}>
          {rings.map((d) => <Cell key={d.i} fill={d.fill} fillOpacity={sliceDim(d.i)} className="sol-slice" />)}
        </RadialBar>
        <Tooltip isAnimationActive={false} content={<SliceTooltip nameOf={partName} />} />
      </RadialBarChart>
      </LegendAround>
    );
  } else if (op === "funnel") {
    const all = partSlices(op, series);
    const stages = all.slice(0, stagesFit(chartH));
    // A funnel fills its box to the corner the count sits in.
    const top = all.length > stages.length && !title ? COUNT_STRIP_H : 5;
    more = all.length - stages.length;
    items = listed(all, partName);
    chart = (
      <FunnelChart width={width} height={chartH} margin={{ top, right: 5, bottom: 5, left: 5 }}>
        <Tooltip isAnimationActive={false} content={<SliceTooltip nameOf={partName} />} />
        <Funnel dataKey="v" data={stages} isAnimationActive={false} onClick={(_e: unknown, k: number) => { if (stages[k]) pickSlice(stages[k].i); }}>
          <LabelList position="right" dataKey="v" fill={axis} stroke="none" fontSize={10 * fs} />
          {/* Each stage's name inside its band, in the ink that reads on the band's color. */}
          <LabelList
            dataKey="i"
            content={(p: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; index?: number }) => {
              const d = stages[p.index ?? -1];
              const name = d ? partName(d.i) : "";
              // A band runs from its own width to the next band's (to a point for the last), each in proportion to its value, so a
              // name wider than the band's middle would spill out of it. recharts gives the wider of the two as its width.
              const next = stages[(p.index ?? 0) + 1]?.v ?? 0;
              const mid = !d || !(d.v > 0) ? 0 : (Number(p.width) * (d.v + next)) / 2 / Math.max(d.v, next);
              if (!d || !name || textWidth(name, 10 * fs) > mid * 0.9) return null;
              return (
                <text
                  x={width / 2} y={Number(p.y) + Number(p.height) / 2}
                  textAnchor="middle" dominantBaseline="central" fontSize={10 * fs} fontWeight={600}
                  fill={contrastInk(paint(d.i))} fillOpacity={sliceDim(d.i)} pointerEvents="none"
                >{name}</text>
              );
            }}
          />
          {stages.map((d) => <Cell key={d.i} fill={paint(d.i)} fillOpacity={sliceDim(d.i)} className="sol-slice" />)}
        </Funnel>
      </FunnelChart>
    );
  } else {
    chart = (
      <BarChart width={width} height={chartH} data={series} margin={margin} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} vertical={false} />}
        {axes && <XAxis dataKey="i" tick={xTickProps} tickLine={false} tickFormatter={xTickFmt} interval={slant?.interval} label={xLabel} height={xAxisH} reversed={reversed} />}
        {axes && <YAxis orientation={flip ? "right" : "left"} tick={AXIS} tickLine={false} tickFormatter={yFmt} width={yAxisW} domain={yDomain} ticks={yShown} label={yLabel} padding={annot ? barLabelPad(series.map((d) => d.v), annotText, fs, false) : undefined} />}
        {axes && refEls}
        {TIP}
        <Bar dataKey="v" fill={color} fillOpacity={opts?.alpha !== undefined ? fillAlpha : 1} radius={colRadius} isAnimationActive={false}>
          {signColors && series.map((d, i) => (
            <Cell key={i} fill={d.v > 0 ? signColors.pos : d.v < 0 ? signColors.neg : grid} />
          ))}
          {annot && barValueLabels(false, fs, axis, annotText)}
        </Bar>
      </BarChart>
    );
  }

  if (brushOn) {
    const col = Array.from<number | null>({ length: nRows }).fill(null);
    for (const d of given) col[d.i] = d.v;
    return (
      <div style={{ width }} onPointerDown={chartControlPress} onMouseDown={chartControlPress}>
        {title && <ChartTitle text={title} fs={fs} />}
        {chart}
        <RangeSlider
          cols={[col]} n={nRows} width={width} insetLeft={(flip ? 0 : yAxisW) + margin.left} insetRight={margin.right + (flip ? yAxisW : 0)}
          lo={rangeLo} hi={rangeHi} onRange={setRange} tickFmt={tickFmt} stroke={grid} paint={() => color}
        />
      </div>
    );
  }
  const moreBtn = <FigureMore n={more} fs={fs} top={titleH} items={items} title={items ? "Show every value" : "Show every bar"} onExpand={onExpand} />;
  if (!title && more <= 0 && !combinedPanel.panel) return chart;
  return (
    <div style={{ width, position: "relative" }}>
      {title && <ChartTitle text={title} fs={fs} />}
      {chart}
      {moreBtn}
      {combinedPanel.panel}
    </div>
  );
}

function MultiTooltip({ active, payload, label, tickFmt, rawFromNorm }: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string; dataKey?: string; payload?: Record<string, number | null> }[];
  label?: number | string;
  tickFmt: (i: number | string) => string;
  rawFromNorm?: boolean;
}) {
  if (!active || !payload || !payload.length) return null;
  const shown = (p: { value?: number; dataKey?: string; payload?: Record<string, number | null> }) =>
    rawFromNorm && typeof p.dataKey === "string" && p.dataKey.startsWith("_n") && p.payload
      ? p.payload[`s${p.dataKey.slice(2)}`]
      : p.value;
  return (
    <div style={{ fontSize: 11, padding: "3px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      <div style={{ color: "var(--text-dim)", marginBottom: 2 }}>{tickFmt(label ?? "")}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color, flex: "0 0 auto" }} />
          <span style={{ color: "var(--text-dim)" }}>{p.name}</span>
          <span style={{ marginLeft: "auto" }}>{tipValue(shown(p) ?? undefined)}</span>
        </div>
      ))}
    </div>
  );
}

const BRUSH_H = 24;

/** The rows `[lo, hi]` a plot shows, picked on its range slider: every row until the slider moves, and again once the
 *  row count changes. */
function useRowRange(n: number): [number, number, (lo: number, hi: number) => void] {
  const [r, setR] = useState({ n, lo: 0, hi: n - 1 });
  const cur = r.n === n ? r : { n, lo: 0, hi: n - 1 };
  return [cur.lo, cur.hi, (lo, hi) => setR({ n, lo, hi })];
}

/** The `brush` option's slider: an overview of the whole series, thinned to its width, under a window whose ends and
 *  middle drag. It reports rows, never the overview's thinned indices, so the plot above redraws them in full. */
function RangeSlider({ cols, n, width, insetLeft, insetRight, lo, hi, onRange, tickFmt, stroke, paint }: {
  cols: readonly (readonly (number | null)[])[]; n: number; width: number; insetLeft: number; insetRight: number;
  lo: number; hi: number; onRange: (lo: number, hi: number) => void; tickFmt: (i: number) => string;
  stroke: string; paint: (j: number) => string;
}) {
  const kept = envelopeRows(cols, n, Math.max(1, Math.round(width - insetLeft - insetRight))) ?? Array.from({ length: n }, (_, i) => i);
  const rows = kept.map((i) => {
    const o: Record<string, number | null> = { i };
    cols.forEach((c, j) => { o[`s${j}`] = c[i] ?? null; });
    return o;
  });
  // The overview row at or before a data row.
  const at = (row: number) => {
    let k = 0;
    while (k + 1 < kept.length && kept[k + 1] <= row) k++;
    return k;
  };
  return (
    <div className="sol-chart-brush nodrag" style={{ height: BRUSH_H }}>
      <LineChart width={width} height={BRUSH_H} data={rows} margin={{ top: 0, right: insetRight, bottom: 0, left: insetLeft }}>
        <Brush
          dataKey="i" y={0} height={BRUSH_H} travellerWidth={6} stroke={stroke} fill="transparent"
          startIndex={at(lo)} endIndex={at(hi)} tickFormatter={(i: number) => tickFmt(i)}
          onChange={(r) => onRange(kept[r.startIndex ?? 0] ?? 0, kept[r.endIndex ?? kept.length - 1] ?? n - 1)}
        >
          <LineChart data={rows}>
            {cols.map((_, j) => <Line key={j} dataKey={`s${j}`} stroke={paint(j)} strokeOpacity={0.55} strokeWidth={1} dot={false} isAnimationActive={false} />)}
          </LineChart>
        </Brush>
      </LineChart>
    </div>
  );
}

/** The canvas's node drag starts on mousedown and would steal a click on the legend or a drag on the range slider: both
 *  carry React Flow's `nodrag`, since its native drag listener runs before this, and this keeps the press off the canvas. */
const chartControlPress = (e: SyntheticEvent) => {
  if ((e.target as Element | null)?.closest?.(".sol-chart-legend, .sol-chart-brush")) e.stopPropagation();
};

/** Which series pandas' `secondary_y` moves to the right-hand axis: every one (`True`) or the named ones. */
function rightSeries(opts: ChartOptions | undefined, series: readonly { name: string }[]): boolean[] {
  const r = opts?.secondary_y;
  return series.map((s) => r === true || (Array.isArray(r) && r.includes(s.name)));
}

/** `dual`: some series on each side, a second axis on the right; `flip`: all on the right, the one axis moved there. */
function axisSides(right: readonly boolean[]): { dual: boolean; flip: boolean } {
  const some = right.some(Boolean);
  const all = right.length > 0 && right.every(Boolean);
  return { dual: some && !all, flip: all };
}

export function MultiSeriesView({
  op, series, labels, width: figW, height, axes, opts, fontScale, refs, unit, axisFormat, range2, onExpand,
}: {
  onExpand?: OnExpand;
  op: ChartShape;
  series: { name: string; values: (number | null)[] }[];
  labels?: (string | number)[];
  width: number; height: number; axes: boolean;
  opts?: ChartOptions; fontScale?: number; refs?: readonly ChartRef[];
  /** The unit every series shares (`ChartValue.unit`): both value axes wear it. */
  unit?: string;
  axisFormat?: "percent";
  /** The span the right axis takes instead of its own series', so a facet's panels share it. */
  range2?: [number, number];
}) {
  const { grid, axis } = useChartColors();
  const colors = useSeriesColors();
  const paint = (j: number) => colors[j % colors.length];
  const { dim, pick } = useSeriesSpotlight(series.map((s) => s.name));
  const fs = (fontScale ?? 1) * ((opts?.fontsize ?? 10) / 10);
  const AXIS = { fontSize: 9 * fs, fill: axis, style: { fontSize: `${9 * fs}px` } } as const;
  const xLabel = axes && opts?.xlabel
    ? { value: opts.xlabel, position: "insideBottom" as const, offset: -3, fontSize: 10 * fs, fill: axis }
    : undefined;
  const right = op === "column" || op === "line" || op === "area" ? rightSeries(opts, series) : series.map(() => false);
  const { dual, flip } = axisSides(right);
  const legendName = (j: number) => (right[j] ? `${series[j].name} (right)` : series[j].name);
  const side = legendSide(opts?.legend_pos, series.map((_, j) => legendName(j)), figW, fs, { rows: asideRows(height - (opts?.title ? titleHeight(fs) : 0)) });
  const width = figW - side.width;
  // The primary axis (`ymin`, `ymax`, `ylabel`) holds every series not moved to a second one; all moved, it moves right.
  const onPrimary = (j: number) => !dual || !right[j];
  const yLabel = axes && opts?.ylabel
    ? { value: opts.ylabel, angle: flip ? 90 : -90, position: flip ? "insideRight" as const : "insideLeft" as const, fontSize: 10 * fs, fill: axis }
    : undefined;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const n = series.reduce((m, s) => Math.max(m, s.values.length), 0);
  const cols = series.map((s) => Array.from({ length: n }, (_, i) => num(s.values[i])));
  // `brush`: the plot draws the rows the slider picks, thinned anew, so zooming in shows them all,
  // and the value axes fit those rows.
  const full = useContext(FullFigure) || isWide(figW);
  const bars = op === "column" || op === "bar";
  // The bars side by side in a row; a pile is one.
  const beside = opts?.stacked ? 1 : series.length;
  const brushOn = axes && n > 2 && ((opts?.brush === true && (op === "line" || op === "area" || op === "column"))
    || (bars && full && !barsFit(n, op === "bar" ? height : width, beside)));
  const [rangeLo, rangeHi, setRange] = useRowRange(n);
  const vLo = brushOn ? rangeLo : 0;
  const vHi = brushOn ? rangeHi : n - 1;
  // Stacked, the value axis spans each category's piles: bars pile positives up and negatives down, areas add up in
  // series order. 100% stacked spans 0 to 1.
  const stack = op === "column" || op === "bar" || op === "area" ? opts?.stacked : undefined;
  const pilesOf = (primary: boolean) => stack === "stacked"
    ? Array.from({ length: vHi - vLo + 1 }, (_, k) => vLo + k).flatMap((i) => {
      const own = cols.flatMap((c, j) => (onPrimary(j) === primary ? [c[i] ?? 0] : []));
      let up = 0, down = 0, sum = 0;
      return op === "area" ? own.map((v) => (sum += v)) : own.flatMap((v) => (v > 0 ? [up += v] : [down += v]));
    })
    : [];
  const share = (v: number) => `${Math.round(v * 100)}%`;
  const sideValues = (primary: boolean) => cols.filter((_, j) => onPrimary(j) === primary).flatMap((c) => c.slice(vLo, vHi + 1));
  const axisValues = (primary: boolean) => stack === "percent" ? [0, 1] : stack ? pilesOf(primary) : sideValues(primary);
  const yDomain: AxisDomain | undefined = stack === "percent" ? [0, 1] : yDomainOf(opts);
  const y2Domain: AxisDomain | undefined = stack === "percent" ? [0, 1] : range2;
  const yAxis = valueTicks(axisValues(true), yDomain);
  const yFmt = stack === "percent" ? share : valueTickFormat([], yAxis.ticks, unit, axisFormat);
  // `annot` labels each bar's end; a stacked bar's slices are left unlabeled, a value per slice being clutter.
  const annot = opts?.annot === true && !stack;
  const annotText = (v: number) =>
    (opts?.fmt ? formatNumberSpec(v, opts.fmt) : null)
    ?? (!unit && axisFormat === "percent" ? `${compactTick(v * 100)}%` : tickWithUnit(compactTick(v), unit));
  // One padding on both axes, so their zero lines stay level.
  const labelPad = annot ? barLabelPad(cols.flat(), annotText, fs, false) : undefined;
  const yAxisW = valueAxisWidth(yAxis.ticks, fs, !!yLabel, yFmt);
  const y2Axis = dual ? valueTicks(axisValues(false), y2Domain) : { ticks: [] };
  const y2Fmt = stack === "percent" ? share : valueTickFormat([], y2Axis.ticks, unit, axisFormat);
  const y2AxisW = dual && axes ? valueAxisWidth(y2Axis.ticks, fs, false, y2Fmt) : 0;
  // The width the value axes take on each side of the plot.
  const leftW = flip ? 0 : yAxisW;
  const rightW = flip ? (axes ? yAxisW : 0) : y2AxisW;
  const stackId = (j: number) => (!stack ? undefined : onPrimary(j) ? "stack" : "stack-right");
  const yAxisId = (j: number) => (onPrimary(j) ? 0 : "right");
  const stackOffset = stack === "percent" ? "expand" as const : stack && op !== "area" ? "sign" as const : undefined;
  const shown = Array.from({ length: vHi - vLo + 1 }, (_, k) => vLo + k);
  const inView = cols.map((c) => c.slice(vLo, vHi + 1));
  // A pile shows as its two ends, so those are what thinning keeps; piled to 100% every end is level, and its parts are.
  const ends = (up: boolean) => shown.map((_, k) => inView.reduce((sum, c) => sum + (up ? Math.max(0, c[k] ?? 0) : Math.min(0, c[k] ?? 0)), 0));
  const barTracks = () => (stack === "stacked" ? [ends(true), ends(false)] : inView);
  const thin = op === "line" || op === "area" ? envelopeRows(inView, shown.length, Math.round(width - leftW - rightW))
    : op === "column" || op === "bar"
      ? barRows(barTracks(), shown.length, op === "bar" ? height : width - leftW - rightW, beside)
      : op === "radar" ? barRows(inView, shown.length, spokeRoom(Math.min(width, height) * 0.34), 1) : null;
  const kept = thin ? thin.map((r) => r + vLo) : brushOn ? shown : null;
  const data = (kept ?? shown).map((i) => {
    const o: Record<string, number | null> = { i };
    cols.forEach((c, j) => { o[`s${j}`] = c[i]; });
    return o;
  });
  const tickFmt = (i: number | string) => {
    const idx = Math.round(Number(i));
    if (!Number.isFinite(idx)) return "";
    if (labels) { const lab = labels[idx]; return lab == null || typeof lab === "object" ? "" : typeof lab === "number" ? axisTick(lab) : String(lab); }
    return idx >= 0 ? String(idx + 1) : "";
  };
  const lw = opts?.linewidth ?? 1.5;
  const showGrid = axes && (opts?.grid ?? true);
  const showMarkers = opts?.marker ?? false;
  const dotR = opts?.markersize ?? LINE_DOT_R;
  // Stacked areas never cover one another, so they fill nearly solid.
  const fillAlpha = opts?.alpha ?? (stack && op === "area" ? 0.6 : op === "area" && series.length >= 2 ? 0.18 : 0.25);
  const markAlpha = opts?.alpha ?? 1;
  const title = opts?.title;
  const titleH = title ? titleHeight(fs) : 0;
  // `reversed` runs the categories from the far end: the first label on the right.
  const reversed = opts?.reversed === true;
  const curved = op === "line" || op === "area";
  const plotW = width - leftW - rightW;
  const slant = axes && opts?.tick_angle && (curved || op === "column")
    ? slantAxis(opts.tick_angle, data.map((d) => tickFmt(d.i as number)), plotW, fs, height * 0.35, curved ? 0 : plotW / Math.max(1, data.length))
    : null;
  // A right axis has room under it for the last category's label to run into.
  const lineEdge = slant ? Math.max(8, slant.right) : axes && curved ? edgeRoom(tickFmt(reversed ? vLo : vHi), fs)
    : axes && op === "bar" && yAxis.ticks.length ? edgeRoom(yFmt(yAxis.ticks[yAxis.ticks.length - 1]), fs) : 8;
  const leftEdge = slant ? Math.max(0, slant.left - leftW) : axes && curved ? Math.max(0, edgeRoom(tickFmt(reversed ? vHi : vLo), fs) - leftW) : 0;
  const margin = { top: axes ? PLOT_TOP : 6, right: rightW ? Math.max(4, lineEdge - rightW) : lineEdge, bottom: axes ? 4 : 2, left: leftEdge };
  const catInterval = vHi - vLo + 1 <= ALL_TICKS_UPTO ? 0 : undefined;
  const xInterval = slant ? slant.interval : vHi - vLo + 1 <= ALL_TICKS_UPTO
    ? categoryInterval(data.map((d) => tickFmt(d.i as number)), width - leftW - rightW - margin.right - margin.left, fs)
    : undefined;
  const catW = op === "bar" ? categoryAxisWidth(data.map((d) => tickFmt(d.i as number)), width, fs, !!yLabel) : 0;
  const legendInsetLeft = op === "radar" ? 0 : op === "bar" ? catW : leftW + margin.left;
  const legendInsetRight = op === "radar" ? 0 : margin.right + rightW;
  const inRow = rowInsets(side, legendInsetLeft, legendInsetRight);
  const legendN = side.aside ? 0 : legendRows(series.map((_, j) => legendName(j)), width - inRow.insetLeft - inRow.insetRight, fs, legendCap(figW, height));
  const refCtx = { axis, fs, reversed, xLo: vLo, xHi: Math.max(vLo + 1, vHi), pw: width - legendInsetLeft - legendInsetRight };
  const refAt = snapAt(categoryAt(labels), kept);
  const refEls = refMarks(refs, refAt, refCtx);
  const refElsSwap = refMarks(refs, refAt, { ...refCtx, swap: true });
  const chartH = height - titleH - legendN * LEGEND_ROW_H - (brushOn ? BRUSH_H : 0);
  const legend = (
    <SeriesLegend
      series={series.map((_, j) => ({ name: legendName(j) }))} paint={paint} dim={dim} fs={fs} color={axis} rows={legendN}
      aside={side.aside ? { width: side.width, corner: side.corner, height: chartH, ...(axes && op !== "radar" ? { top: margin.top, under: margin.bottom + (slant ? slant.height : 30) } : null) } : undefined}
      {...inRow}
      width={width} isLine={() => op === "line"}
      onPick={pick}
    />
  );
  const tip = <Tooltip isAnimationActive={false} cursor={{ fill: "rgba(128,128,128,0.12)" }} content={<MultiTooltip tickFmt={tickFmt} />} />;

  const curve = opts?.curve ?? "linear";
  const connectNulls = opts?.connect_nulls === true;
  const xTickProps = slant ? { ...AXIS, ...slant.tick } : AXIS;
  const xTickFmt = slant ? (i: number | string) => fitText(tickFmt(i), 9 * fs, slant.room) : tickFmt;
  const xAxisH = slant ? slant.height : xLabel ? 28 : undefined;
  const plotH = chartH - margin.top - margin.bottom - (xAxisH ?? 30);
  const syncId = opts?.sync_id || undefined;
  const colRadius: [number, number, number, number] | undefined = opts?.bar_radius ? [opts.bar_radius, opts.bar_radius, 0, 0] : undefined;
  const barRadius: [number, number, number, number] | undefined = opts?.bar_radius ? [0, opts.bar_radius, opts.bar_radius, 0] : undefined;

  let chart;
  if (op === "line" || op === "area") {
    const Container = op === "area" ? AreaChart : LineChart;
    chart = (
      <Container width={width} height={chartH} data={data} margin={margin} stackOffset={stackOffset} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} />}
        {axes && <XAxis dataKey="i" tick={xTickProps} tickLine={false} tickFormatter={xTickFmt} interval={xInterval} label={xLabel} height={xAxisH} reversed={reversed} />}
        {axes && <YAxis orientation={flip ? "right" : "left"} tick={AXIS} tickLine={false} tickFormatter={yFmt} width={yAxisW} domain={yDomain} ticks={fitTicks(yAxis.given, plotH, fs)} label={yLabel} />}
        {axes && dual && <YAxis yAxisId="right" orientation="right" tick={AXIS} tickLine={false} tickFormatter={y2Fmt} width={y2AxisW} domain={y2Domain} ticks={fitTicks(y2Axis.given, plotH, fs)} />}
        {!axes && dual && <YAxis yAxisId="right" hide domain={y2Domain} />}
        {axes && refEls}
        {tip}
        {series.map((s, j) => op === "area"
          ? <Area key={j} type={curve} connectNulls={connectNulls} dataKey={`s${j}`} name={s.name} yAxisId={yAxisId(j)} stackId={stackId(j)} stroke={paint(j)} strokeOpacity={dim(j)} fill={paint(j)} fillOpacity={fillAlpha * dim(j)} strokeWidth={lw} dot={showMarkers ? lineDot(paint(j), dotR, dim(j), opts?.marker) : false} isAnimationActive={false} />
          : <Line key={j} type={curve} connectNulls={connectNulls} dataKey={`s${j}`} name={s.name} yAxisId={yAxisId(j)} stroke={paint(j)} strokeOpacity={markAlpha * dim(j)} strokeWidth={lw} dot={showMarkers ? lineDot(paint(j), dotR, markAlpha * dim(j), opts?.marker) : false} isAnimationActive={false} />)}
      </Container>
    );
  } else if (op === "bar") {
    chart = (
      <BarChart width={width} height={chartH} data={data} layout="vertical" margin={margin} stackOffset={stackOffset} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} horizontal={false} />}
        {axes && <XAxis type="number" tick={AXIS} tickLine={false} tickFormatter={yFmt} domain={yDomain} ticks={yAxis.given} label={xLabel} height={xLabel ? 28 : undefined} padding={annot ? barLabelPad(series.flatMap((x) => x.values), annotText, fs, true) : undefined} />}
        {axes && <YAxis type="category" dataKey="i" tick={AXIS} tickLine={false} width={catW} tickFormatter={(i) => fitText(tickFmt(i), 9 * fs, catW - 10 - (yLabel ? 14 : 0))} interval={catInterval} reversed={reversed} label={yLabel} />}
        {axes && refElsSwap}
        {tip}
        {series.map((s, j) => <Bar key={j} dataKey={`s${j}`} name={s.name} stackId={stackId(j)} fill={paint(j)} fillOpacity={markAlpha * dim(j)} radius={barRadius} isAnimationActive={false}>{annot && barValueLabels(true, fs, axis, annotText)}</Bar>)}
      </BarChart>
    );
  } else if (op === "radar") {
    const radarNorm = (opts?.radarscale ?? "axis") === "axis" && opts?.ymin === undefined && opts?.ymax === undefined;
    const rData = !radarNorm ? data : data.map((row) => {
      const hi = series.reduce((m, _, j) => { const x = row[`s${j}`]; return x == null ? m : Math.max(m, x); }, 0);
      const out = { ...row };
      series.forEach((_, j) => { const rv = row[`s${j}`]; out[`_n${j}`] = rv == null ? null : hi > 0 ? Math.max(0, rv / hi) : 0; });
      return out;
    });
    const key = (j: number) => (radarNorm ? `_n${j}` : `s${j}`);
    const radarTip = <Tooltip isAnimationActive={false} content={<MultiTooltip tickFmt={tickFmt} rawFromNorm={radarNorm} />} />;
    chart = (
      <RadarChart width={width} height={chartH} data={rData} cx="50%" cy="50%" outerRadius="68%">
        {(opts?.grid ?? true) && <PolarGrid stroke={grid} />}
        <PolarAngleAxis dataKey="i" tick={AXIS} tickFormatter={tickFmt} />
        {/* Radial tick text would print rotated on the polygons. */}
        <PolarRadiusAxis tick={false} axisLine={false} tickCount={4} domain={radarNorm ? [0, 1] : yDomain} />
        {radarTip}
        {series.map((s, j) => <Radar key={j} dataKey={key(j)} name={s.name} stroke={paint(j)} strokeOpacity={dim(j)} fill={paint(j)} fillOpacity={fillAlpha * dim(j)} strokeWidth={lw} dot={showMarkers ? lineDot(paint(j), dotR, dim(j), opts?.marker) : false} isAnimationActive={false} />)}
      </RadarChart>
    );
  } else {
    chart = (
      <BarChart width={width} height={chartH} data={data} margin={margin} stackOffset={stackOffset} syncId={syncId}>
        {showGrid && <CartesianGrid stroke={grid} vertical={false} />}
        {axes && <XAxis dataKey="i" tick={xTickProps} tickLine={false} tickFormatter={xTickFmt} interval={xInterval} label={xLabel} height={xAxisH} reversed={reversed} />}
        {axes && <YAxis orientation={flip ? "right" : "left"} tick={AXIS} tickLine={false} tickFormatter={yFmt} width={yAxisW} domain={yDomain} ticks={fitTicks(yAxis.given, plotH, fs)} label={yLabel} padding={labelPad} />}
        {axes && dual && <YAxis yAxisId="right" orientation="right" tick={AXIS} tickLine={false} tickFormatter={y2Fmt} width={y2AxisW} domain={y2Domain} ticks={fitTicks(y2Axis.given, plotH, fs)} padding={labelPad} />}
        {!axes && dual && <YAxis yAxisId="right" hide domain={y2Domain} />}
        {axes && refEls}
        {tip}
        {series.map((s, j) => <Bar key={j} dataKey={`s${j}`} name={s.name} yAxisId={yAxisId(j)} stackId={stackId(j)} fill={paint(j)} fillOpacity={markAlpha * dim(j)} radius={colRadius} isAnimationActive={false}>{annot && barValueLabels(false, fs, axis, annotText)}</Bar>)}
      </BarChart>
    );
  }

  return (
    <div style={{ width: figW, height, position: "relative" }} onPointerDown={chartControlPress} onMouseDown={chartControlPress}>
      {(bars || op === "radar") && thin && !brushOn && axes && (
        <FigureMore n={shown.length - thin.length} fs={fs} top={titleH} title="Show every row" onExpand={onExpand}
          items={op === "radar" ? () => shown.map((i) => ({ name: tickFmt(i), value: cols.map((c) => String(tipValue(c[i] ?? undefined))).join(", ") })) : undefined} />
      )}
      {title && <ChartTitle text={title} fs={fs} />}
      <LegendAround side={side} legend={legend} below={brushOn && (
        <RangeSlider
          cols={cols} n={n} width={width} insetLeft={legendInsetLeft} insetRight={legendInsetRight}
          lo={vLo} hi={vHi} onRange={setRange} tickFmt={tickFmt} stroke={grid} paint={paint}
        />
      )}>{chart}</LegendAround>
    </div>
  );
}

export function OverlayView({ payload, width: figW, height, opts, fontScale, refs, onExpand }: {
  onExpand?: OnExpand;
  payload: OverlayPayload;
  width: number; height: number; opts?: ChartOptions; fontScale?: number; refs?: readonly ChartRef[];
}) {
  const { grid, axis } = useChartColors();
  const colors = useSeriesColors();
  const series = payload.series;
  const labels = payload.labels;
  const paint = (j: number) => series[j]?.color || colors[j % colors.length];
  const { dim, pick } = useSeriesSpotlight(series.map((s) => s.name));
  const fs = (fontScale ?? 1) * ((opts?.fontsize ?? 10) / 10);
  const AXIS = { fontSize: 9 * fs, fill: axis, style: { fontSize: `${9 * fs}px` } } as const;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const n = series.reduce((m, s) => Math.max(m, s.values.length), 0);
  const cols = series.map((s) => Array.from({ length: n }, (_, i) => num(s.values[i])));
  const bars = series.filter((s) => s.kind === "column" || s.kind === "bar").length;
  const right = series.map((s) => !!s.secondary);
  const legendName = (j: number) => (right[j] ? `${series[j].name} (right)` : series[j].name);
  const side = legendSide(opts?.legend_pos, series.map((_, j) => legendName(j)), figW, fs, { rows: asideRows(height - (opts?.title ? titleHeight(fs) : 0)) });
  const width = figW - side.width;
  const full = useContext(FullFigure) || isWide(figW);
  const [rangeLo, rangeHi, setRange] = useRowRange(n);
  const brushOn = bars > 0 && full && n > 2 && !barsFit(n, width, bars);
  const shown = Array.from({ length: brushOn ? rangeHi - rangeLo + 1 : n }, (_, k) => k + (brushOn ? rangeLo : 0));
  const inView = brushOn ? cols.map((c) => c.slice(rangeLo, rangeHi + 1)) : cols;
  const thin = bars ? barRows(inView, shown.length, width, bars) : envelopeRows(cols, n, Math.round(width));
  const kept = thin ? thin.map((r) => shown[r]) : brushOn ? shown : null;
  const data = (kept ?? shown).map((i) => {
    const o: Record<string, number | null> = { i };
    cols.forEach((c, j) => { o[`s${j}`] = c[i]; });
    return o;
  });
  const tickFmt = (i: number | string) => {
    const idx = Math.round(Number(i));
    if (!Number.isFinite(idx)) return "";
    if (labels) { const lab = labels[idx]; return lab == null || typeof lab === "object" ? "" : typeof lab === "number" ? axisTick(lab) : String(lab); }
    return idx >= 0 ? String(idx + 1) : "";
  };
  const showGrid = opts?.grid ?? true;
  const yDomain = yDomainOf(opts);
  const title = opts?.title;
  const titleH = title ? titleHeight(fs) : 0;
  // A source's `secondary_y` puts its series on a right-hand axis; the Merge's own limits and label stay on the primary one.
  const { dual, flip } = axisSides(right);
  const onPrimary = (j: number) => !dual || !right[j];
  const xLabel = opts?.xlabel ? { value: opts.xlabel, position: "insideBottom" as const, offset: -3, fontSize: 10 * fs, fill: axis } : undefined;
  const yLabel = opts?.ylabel ? { value: opts.ylabel, angle: flip ? 90 : -90, position: flip ? "insideRight" as const : "insideLeft" as const, fontSize: 10 * fs, fill: axis } : undefined;
  const sideValues = (primary: boolean) => series.filter((_, j) => onPrimary(j) === primary).flatMap((s) => s.values);
  const yAxis = valueTicks(sideValues(true), yDomain);
  const yFmt = valueTickFormat([], yAxis.ticks);
  const yAxisW = valueAxisWidth(yAxis.ticks, fs, !!yLabel, yFmt);
  const y2Ticks = dual ? valueTicks(sideValues(false), undefined).ticks : [];
  const y2Fmt = valueTickFormat([], y2Ticks);
  const y2AxisW = dual ? valueAxisWidth(y2Ticks, fs, false, y2Fmt) : 0;
  const leftW = flip ? 0 : yAxisW;
  const rightW = flip ? yAxisW : y2AxisW;
  // Lines and areas end on the plot's edge; a column or bar keeps its label inside its band.
  const banded = series.some((s) => s.kind === "column" || s.kind === "bar");
  const lineEdge = banded ? 8 : edgeRoom(tickFmt((payload.labels?.length ?? n) - 1), fs);
  const margin = { top: PLOT_TOP, right: rightW ? Math.max(4, lineEdge - rightW) : lineEdge, bottom: xLabel ? 18 : 4, left: banded ? 0 : Math.max(0, edgeRoom(tickFmt(0), fs) - leftW) };
  const inRow = rowInsets(side, leftW + margin.left, margin.right + rightW);
  const legendN = side.aside ? 0 : legendRows(series.map((_, j) => legendName(j)), width - inRow.insetLeft - inRow.insetRight, fs, legendCap(figW, height));
  const refEls = refMarks(refs, snapAt(categoryAt(payload.labels), kept), { axis, fs, xLo: brushOn ? rangeLo : 0, xHi: brushOn ? Math.max(rangeLo + 1, rangeHi) : Math.max(1, (payload.labels?.length ?? 1) - 1), pw: width - leftW - rightW - margin.right - margin.left });
  const chartH = height - titleH - legendN * LEGEND_ROW_H - (brushOn ? BRUSH_H : 0);
  const legend = (
    <SeriesLegend
      series={series.map((_, j) => ({ name: legendName(j) }))} paint={paint} dim={dim} fs={fs} color={axis} rows={legendN}
      aside={side.aside ? { width: side.width, corner: side.corner, height: chartH, top: margin.top, under: margin.bottom + 30 } : undefined}
      {...inRow}
      width={width} isLine={(j) => series[j]?.kind === "line"}
      onPick={pick}
    />
  );
  const tip = <Tooltip isAnimationActive={false} cursor={{ fill: "rgba(128,128,128,0.12)" }} content={<MultiTooltip tickFmt={tickFmt} />} />;

  const chart = (
    <ComposedChart width={width} height={chartH} data={data} margin={margin}>
      {showGrid && <CartesianGrid stroke={grid} vertical={false} />}
      <XAxis dataKey="i" tick={AXIS} tickLine={false} tickFormatter={tickFmt} allowDuplicatedCategory={false} label={xLabel} height={xLabel ? 28 : undefined} />
      <YAxis orientation={flip ? "right" : "left"} tick={AXIS} tickLine={false} tickFormatter={yFmt} width={yAxisW} domain={yDomain} ticks={yAxis.given} label={yLabel} />
      {dual && <YAxis yAxisId="right" orientation="right" tick={AXIS} tickLine={false} tickFormatter={y2Fmt} width={y2AxisW} />}
      {refEls}
      {tip}
      {series.map((s, j) => {
        const c = paint(j);
        const o = dim(j);
        const lw = s.linewidth ?? opts?.linewidth ?? 1.5;
        const fillAlpha = (s.alpha ?? 0.25) * o;
        const lineDotR = s.markersize ?? LINE_DOT_R;
        if (s.kind === "line") {
          return <Line key={j} dataKey={`s${j}`} name={s.name} yAxisId={onPrimary(j) ? 0 : "right"} stroke={c} strokeOpacity={(s.alpha ?? 1) * o} strokeWidth={lw} dot={s.marker ? lineDot(c, lineDotR, (s.alpha ?? 1) * o, s.marker) : false} isAnimationActive={false} />;
        }
        if (s.kind === "area") {
          return <Area key={j} dataKey={`s${j}`} name={s.name} yAxisId={onPrimary(j) ? 0 : "right"} stroke={c} strokeOpacity={o} fill={c} fillOpacity={fillAlpha} strokeWidth={lw} dot={s.marker ? lineDot(c, lineDotR, o, s.marker) : false} isAnimationActive={false} />;
        }
        return <Bar key={j} dataKey={`s${j}`} name={s.name} yAxisId={onPrimary(j) ? 0 : "right"} fill={c} fillOpacity={(s.alpha ?? 1) * o} isAnimationActive={false} />;
      })}
    </ComposedChart>
  );

  // The canvas's node drag starts on mousedown and would steal the legend's click.
  const legendPress = (e: SyntheticEvent) => {
    if ((e.target as Element | null)?.closest?.(".sol-chart-legend, .sol-chart-brush")) e.stopPropagation();
  };
  return (
    <div style={{ width: figW, height, position: "relative" }} onPointerDown={legendPress} onMouseDown={legendPress}>
      {title && <ChartTitle text={title} fs={fs} />}
      {bars > 0 && thin && !brushOn && <FigureMore n={n - thin.length} fs={fs} top={titleH} title="Show every row" onExpand={onExpand} />}
      <LegendAround side={side} legend={legend} below={brushOn && (
        <RangeSlider cols={cols} n={n} width={width} insetLeft={leftW + margin.left} insetRight={margin.right + rightW}
          lo={rangeLo} hi={rangeHi} onRange={setRange} tickFmt={tickFmt} stroke={grid} paint={paint} />
      )}>{chart}</LegendAround>
    </div>
  );
}

type TreemapCellProps = {
  x?: number; y?: number; width?: number; height?: number; name?: string; fscale?: number;
  fill: string; onPress?: (e: MouseEvent) => void;
};
function TreemapCell({ x = 0, y = 0, width = 0, height = 0, name = "", fscale = 1, fill, onPress }: TreemapCellProps) {
  return (
    <g onClick={onPress} style={onPress ? { cursor: "pointer" } : undefined}>
      <rect x={x} y={y} width={width} height={height} fill={fill} stroke="var(--surface)" strokeWidth={1} />
      {width > 46 * fscale && height > 20 * fscale ? (
        <text x={x + 5} y={y + 5 + 10 * fscale} fontSize={10 * fscale} fill="#fff" style={{ pointerEvents: "none" }}>{fitText(name, 10 * fscale, width - 8)}</text>
      ) : null}
    </g>
  );
}

export function TreemapView({ names, values, width, height, fscale = 1, onExpand, onDrill }: {
  names: string[]; values: number[]; width: number; height: number; fscale?: number; onExpand?: OnExpand; onDrill?: OnDrill;
}) {
  const colors = useSeriesColors();
  const nameOf = (i: number) => names[i] || `#${i + 1}`;
  const text = (v: number) => String(tipValue(v));
  const all = names.map((_, i) => ({ i, v: Math.max(0, values[i] ?? 0) })).filter((d) => d.v > 0);
  const total = all.reduce((sum, d) => sum + d.v, 0);
  const { drawn, combined } = combineSmall(all, smallShare, compactTick);
  const combinedPanel = useCombinedPanel({ total, nameOf, text, onDrill });
  const [overStrip, setOverStrip] = useState(false);
  if (all.length === 0) return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;
  const colorOf = combinedColor(drawn, colors);
  const edge = edgeStrip(drawn, width, height, LEAST_PX);
  const data = drawn.filter((d) => d !== edge?.strip)
    .map((d) => ({ ...d, name: pieceName(d, nameOf), size: d === edge?.host ? d.v + edge.size : d.v }));
  return (
    <div style={{ width, height, position: "relative" }}>
      {/* recharts 3 passes geometry only to a function `content`; an element collapses every cell to 0×0. */}
      <Treemap width={width} height={height} data={data} dataKey="size" isAnimationActive={false}
        content={(props) => {
          const { i } = props as unknown as Part;
          if (edge && i === edge.host.i) {
            const { x = 0, y = 0, width: w = 0, height: h = 0 } = props as unknown as TreemapCellProps;
            const thick = (edge.size / (edge.host.v + edge.size)) * Math.max(w, h);
            const wide = w >= h;
            return (
              <g>
                <TreemapCell {...props} width={wide ? w - thick : w} height={wide ? h : h - thick} fscale={fscale} fill={colors[i % (colors.length || 1)] || "var(--accent)"} />
                <g onMouseEnter={() => setOverStrip(true)} onMouseLeave={() => setOverStrip(false)}>
                  <TreemapCell x={wide ? x + w - thick : x} y={wide ? y : y + h - thick} width={wide ? thick : w} height={wide ? h : thick}
                    fill={combinedFill(null)} onPress={(e) => { e.stopPropagation(); combinedPanel.press(e, edge.strip); }} />
                </g>
              </g>
            );
          }
          const piece = i < 0 ? drawn.find((d) => d.i === i) : undefined;
          return (
            <TreemapCell {...props} fscale={fscale} fill={piece ? combinedFill(colorOf(piece)) : colors[(i ?? 0) % (colors.length || 1)] || "var(--accent)"}
              onPress={piece && isCombined(piece) ? (e) => { e.stopPropagation(); combinedPanel.press(e, piece); } : undefined} />
          );
        }}>
        <Tooltip isAnimationActive={false} content={<PartTooltip over={overStrip ? edge?.strip : null} total={total} nameOf={nameOf} text={text} />} />
      </Treemap>
      <FigureMore n={combined} fs={fscale} top={0} title="Show every value" onExpand={onExpand}
        items={() => partsBySize(drawn).map((d) => ({ name: nameOf(d.i), value: text(d.v), color: isCombined(d.piece) ? combinedFill(colorOf(d.piece)) : colors[d.i % (colors.length || 1)] }))} />
      {combinedPanel.panel}
    </div>
  );
}

type SankeyNodeProps = {
  x?: number; y?: number; width?: number; height?: number;
  payload?: { name?: string }; fill: string; containerWidth?: number; fscale?: number; dim?: number;
  /** The room between this box and the next. */
  gap: number;
};
function SankeyNodeShape({ x = 0, y = 0, width = 0, height = 0, payload, fill, containerWidth = 0, fscale = 1, dim = 1, gap }: SankeyNodeProps) {
  const rightHalf = x > containerWidth / 2;
  const tall = Math.max(height, BAR_PX);
  return (
    <g className="sol-slice" opacity={dim}>
      <rect x={x} y={y + (height - tall) / 2} width={width} height={tall} fill={fill} rx={1} />
      {/* Too close to the next box's to read, its name waits for the hover. */}
      {tall + gap >= 9.5 * fscale && (
        <text
          x={rightHalf ? x - 6 : x + width + 6}
          y={y + height / 2}
          textAnchor={rightHalf ? "end" : "start"}
          dominantBaseline="middle"
          fontSize={10 * fscale}
          fill="var(--text)"
        >{payload?.name}</text>
      )}
    </g>
  );
}

type SankeyLinkProps = {
  sourceX: number; sourceY: number; sourceControlX: number; targetX: number; targetY: number; targetControlX: number; linkWidth: number;
};
/** A flow, never thinner than a bar may be, in a wider unseen one that takes the pointer. */
function SankeyFlow({ link: f, stroke, dim, lit }: { link: SankeyLinkProps; stroke: string; dim: number; lit: boolean }) {
  const d = `M${f.sourceX},${f.sourceY} C${f.sourceControlX},${f.sourceY} ${f.targetControlX},${f.targetY} ${f.targetX},${f.targetY}`;
  return (
    <g className="sol-sankey-flow">
      <path d={d} fill="none" className="recharts-sankey-link" stroke={stroke} strokeWidth={Math.max(f.linkWidth, BAR_PX)} strokeOpacity={lit ? 0.85 : 0.5} opacity={dim} />
      <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(f.linkWidth, 8)} pointerEvents="stroke" />
    </g>
  );
}

/** What a pointer on a Sankey is over: a box by its name, a flow by its two ends, and the amount. */
function SankeyTooltip({ active, payload }: { active?: boolean; payload?: { value?: number; payload?: unknown }[] }) {
  const at = payload?.[0];
  if (!active || !at) return null;
  type Ends = { name?: string; source?: { name?: string }; target?: { name?: string } };
  const outer = at.payload as (Ends & { payload?: Ends }) | undefined, over = outer?.payload ?? outer;
  const name = over?.source && over.target ? `${over.source.name} → ${over.target.name}` : over?.name;
  return (
    <div style={{ fontSize: 11, padding: "2px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      {name && <div style={{ fontWeight: 600 }}>{name}</div>}
      {tipValue(at.value)}
    </div>
  );
}

export function SankeyView({ sources, targets, values, width, height, fscale = 1, onExpand, onDrill }: {
  sources: string[]; targets: string[]; values: number[]; width: number; height: number; fscale?: number; onExpand?: OnExpand; onDrill?: OnDrill;
}) {
  const colors = useSeriesColors();
  const { grid } = useChartColors();
  const text = (v: number) => String(tipValue(v));
  // What a press picked, by name, so it holds while the values change: a box, or a flow by its two ends.
  const [picked, setPicked] = useState<{ from: string; to?: string } | null>(null);
  const { boxes, rows, whole, combined, nameOf } = useMemo(() => sankeyParts(sources, targets, values, compactTick), [sources, targets, values]);
  const combinedPanel = useCombinedPanel({ total: whole, nameOf, text, onDrill });
  if (rows.length === 0) return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;
  const names = rows.map((l) => ({ from: boxes[l.source].name, to: boxes[l.target].name }));
  // A picked box lights its own flows and the boxes at their other ends; a picked flow, itself and its two ends.
  const holds = (f: { from: string; to: string }) => (picked?.to === undefined ? f.from === picked?.from || f.to === picked?.from : f.from === picked.from && f.to === picked.to);
  const litFlows = new Set(picked ? names.flatMap((f, k) => (holds(f) ? [k] : [])) : []);
  const litBoxes = new Set([...litFlows].flatMap((k) => [rows[k].source, rows[k].target]));
  const any = litFlows.size > 0;
  const lone = boxes.filter((b) => b.piece).length === 1;
  const fillOf = (k: number) => (boxes[k].piece && (lone || boxes[k].piece.v < whole / 2) ? combinedFill(null) : colors[k % (colors.length || 1)] || "var(--accent)");
  // Boxes keep 16 px apart until a column holds so many that the gaps would take over half the height.
  const most = fullestColumn(boxes.length, rows), gap = Math.min(16, (height - 12) / 2 / Math.max(1, most - 1));
  return (
    <div style={{ width, height, position: "relative" }}>
      <Sankey
        className="sol-sankey"
        width={width}
        height={height}
        data={{ nodes: boxes.map((b) => ({ name: b.name })), links: rows }}
        nodePadding={gap}
        nodeWidth={10}
        link={(props) => {
          const k = (props as unknown as { index: number }).index;
          return <SankeyFlow link={props as unknown as SankeyLinkProps} stroke={grid} dim={any && !litFlows.has(k) ? MUTED : 1} lit={litFlows.has(k)} />;
        }}
        onClick={(item, type, e) => {
          const k = (item as unknown as { index: number }).index;
          const next: { from: string; to?: string } = type === "node" ? { from: boxes[k].name } : names[k];
          const again = any && picked?.from === next.from && picked.to === next.to;
          const piece = type === "node" ? boxes[k].piece : undefined;
          if (piece && !again) combinedPanel.press(e, piece);
          setPicked(again ? null : next);
        }}
        // recharts' node props omit containerWidth; without it every label sits in the right half.
        node={(props) => <SankeyNodeShape {...props} fill={fillOf(props.index)} gap={gap} containerWidth={width} fscale={fscale} dim={any && !litBoxes.has(props.index) ? MUTED : 1} />}
        // The count sits in the top corner, over the last column.
        margin={{ top: combined > 0 ? COUNT_STRIP_H + 6 : 6, right: 10, bottom: 6, left: 10 }}
      >
        <Tooltip isAnimationActive={false} content={<SankeyTooltip />} />
      </Sankey>
      <FigureMore n={combined} fs={fscale} top={0} title="Show every combined end" onExpand={onExpand}
        items={() => boxes.flatMap((b, k) => (b.piece ? partsBySize([b.piece]).map((d) => ({ name: nameOf(d.i), value: text(d.v), color: fillOf(k) })) : []))} />
      {combinedPanel.panel}
    </div>
  );
}

const LINE_DASH: Record<LineStyle, string | undefined> = {
  solid: undefined, dashed: "6 4", dotted: "1.5 3", dashdot: "6 3 1.5 3", none: undefined,
};
const BUBBLE_AREA: [number, number] = [40, 420];

type XYRow = XYPoint & { _j: number; _i?: number; label?: string };

const NO_SHAPE = () => <g />;

function XYTooltip({ active, payload, names, xcats, xDate, multi, seriesName }: {
  active?: boolean;
  payload?: { payload?: XYRow }[];
  names: XYPayload["names"]; xcats?: string[]; xDate?: boolean; multi: boolean; seriesName: (j: number) => string;
}) {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const row = (name: string, v: string | undefined) => (v === undefined ? null : (
    <div style={{ display: "flex", gap: 8 }}>
      <span style={{ color: "var(--text-dim)" }}>{name}</span>
      <span style={{ marginLeft: "auto" }}>{v}</span>
    </div>
  ));
  const xText = xcats ? xcats[d.x] : xDate ? String(formatFrameCell("date", d.x)) : axisTick(d.x);
  return (
    <div style={{ fontSize: 11, padding: "3px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      {multi && <div style={{ color: "var(--text-dim)", marginBottom: 2 }}>{seriesName(d._j)}</div>}
      {row(names.x ?? "x", xText)}
      {row(names.y ?? "y", tipValue(d.y))}
      {row(names.s ?? "size", d.s === undefined ? undefined : tipValue(d.s))}
      {row(names.c ?? "color", d.c === undefined ? undefined : typeof d.c === "number" ? tipValue(d.c) : d.c)}
      {row(names.text ?? "label", d.text)}
    </div>
  );
}

const rampCss = (t: number, cmap?: string) => { const [r, g, b] = (cmap ? colormapRgb(cmap, t) : null) ?? heightRampColor(t); return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`; };

// Past this many segments a gradient per segment costs more than it shows; each takes its first point's color.
const GRADIENT_SEGMENTS_MAX = 400;

/** A joint line whose color runs between its points' marker colors, one segment at a time. */
function rampLine(id: string, colors: string[], width: number, dash: string | undefined, opacity: number) {
  const RampLine = ({ points }: { points?: { x: number | null; y: number | null }[] }) => {
    if (!points || points.length < 2) return null;
    const lines: ReactElement[] = [];
    const stops: ReactElement[] = [];
    const smooth = points.length - 1 <= GRADIENT_SEGMENTS_MAX;
    let run = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1];
      if (a.x == null || a.y == null || b.x == null || b.y == null) continue;
      const ca = colors[i], cb = colors[i + 1];
      let stroke = ca;
      if (ca !== cb && smooth) {
        stroke = `url(#${id}-${i})`;
        stops.push(
          <linearGradient key={i} id={`${id}-${i}`} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
            <stop offset="0" stopColor={ca} /><stop offset="1" stopColor={cb} />
          </linearGradient>,
        );
      }
      lines.push(<line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeDashoffset={dash ? -run : undefined} />);
      run += Math.hypot(b.x - a.x, b.y - a.y);
    }
    // Opacity on the group, so the round caps where segments meet don't darken.
    return (
      <g opacity={opacity} fill="none" strokeWidth={width} strokeDasharray={dash} strokeLinecap={dash ? "butt" : "round"}>
        {stops.length > 0 && <defs>{stops}</defs>}
        {lines}
      </g>
    );
  };
  return RampLine;
}

/** Pads [lo, hi] so a unit spans the same pixels on both axes. */
function equalDomains(x: [number, number], y: [number, number], pw: number, ph: number): { x: [number, number]; y: [number, number] } {
  const dx = x[1] - x[0] || 1, dy = y[1] - y[0] || 1;
  const u = Math.max(dx / Math.max(1, pw), dy / Math.max(1, ph));
  const grow = (d: [number, number], span: number): [number, number] => {
    const mid = (d[0] + d[1]) / 2;
    return [mid - span / 2, mid + span / 2];
  };
  return { x: grow(x, u * pw), y: grow(y, u * ph) };
}

const VSPAN_ALPHA = 0.16;

/** An annotation color: a palette slot name follows the theme, anything else is taken as CSS. */
function markColor(c: string | undefined, fallback: string): string {
  if (!c) return fallback;
  if (c in PALETTE) return resolveColor(c);
  // Text no browser reads as a color would draw black.
  return typeof CSS === "undefined" || CSS.supports("color", c) ? c : fallback;
}

type VLinePlace = { row: number; flip: boolean };

/** Each labelled line's label place: right of the line, or left of it when the right would run past the plot or across
 *  another line and the left would not, in the first row where it clears the labels already placed. */
function vlinePlaces(lines: readonly { x: number; label?: string }[], xLo: number, xHi: number, pw: number, fs: number): VLinePlace[] {
  const pxPerX = xHi > xLo ? pw / (xHi - xLo) : 0;
  const taken: [number, number][][] = [];
  const places: VLinePlace[] = lines.map(() => ({ row: 0, flip: false }));
  [...lines.keys()].sort((a, b) => lines[a].x - lines[b].x).forEach((k) => {
    const label = lines[k].label;
    if (!label) return;
    const at = (lines[k].x - xLo) * pxPerX;
    const w = 6 + textWidth(label, 9 * fs);
    // Right of the line unless that runs past the plot or across another line and the left side doesn't.
    const others = lines.filter((_, o) => o !== k).map((l) => (l.x - xLo) * pxPerX);
    const clear = (a: number, b: number) => a >= 0 && b <= pw && others.every((o) => o <= a || o >= b);
    const flip = !clear(at, at + w) && (clear(at - w, at) || (at + w > pw && at - w >= 0));
    const span: [number, number] = flip ? [at - w, at] : [at, at + w];
    let r = taken.findIndex((row) => row.every(([a, b]) => span[1] <= a || span[0] >= b));
    if (r < 0) { r = taken.length; taken.push([]); }
    taken[r].push(span);
    places[k] = { row: r, flip };
  });
  return places;
}

function VLineLabel({ viewBox, text, place, fs, fill }: {
  viewBox?: { x?: number; y?: number }; text: string; place: VLinePlace; fs: number; fill: string;
}) {
  if (viewBox?.x == null || viewBox.y == null) return null;
  return (
    <text x={viewBox.x + (place.flip ? -3 : 3)} y={viewBox.y + (place.row + 1) * 11 * fs} fontSize={9 * fs} fill={fill}
      textAnchor={place.flip ? "end" : "start"}>{text}</text>
  );
}

/** Where a category axis puts a reference's x: the index of the label it names (a date serial matches its formatted
 *  label), or with no labels its 1-based position; null when it names no category. */
function categoryAt(labels: readonly (string | number)[] | undefined) {
  return (v: number | string): number | null => {
    if (!labels) return typeof v === "number" && Number.isInteger(v) ? v - 1 : null;
    const idx = labels.findIndex((l) => l === v || String(l) === String(v)
      || (typeof v === "number" && typeof l === "string" && l === formatFrameCell("date", v)));
    return idx >= 0 ? idx : null;
  };
}

/** A category position moved to the nearest row a thinned series kept, so a reference never lands on a dropped row. */
function snapAt(at: (v: number | string) => number | null, kept: readonly number[] | null) {
  if (!kept?.length) return at;
  return (v: number | string): number | null => {
    const i = at(v);
    if (i === null) return null;
    let lo = 0, hi = kept.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kept[mid] < i) lo = mid + 1; else hi = mid; }
    return lo > 0 && i - kept[lo - 1] < kept[lo] - i ? kept[lo - 1] : kept[lo];
  };
}

/** A figure's references as recharts marks: areas first so they sit behind, then lines, then points. `at` maps an x to
 *  the axis's own value, or null when it isn't on the axis (the row draws nothing). On a horizontal Bar (`swap`) the
 *  categories run down the y axis. */
function refMarks(refs: readonly ChartRef[] | undefined, at: (v: number | string) => number | null,
  ctx: { axis: string; fs: number; xLo: number; xHi: number; pw: number; swap?: boolean; reversed?: boolean }): ReactElement[] {
  if (!refs?.length) return [];
  const { axis, fs, swap } = ctx;
  const areas: ReactElement[] = [], lines: ReactElement[] = [], dots: ReactElement[] = [];
  const vlines: { r: ChartRef; x: number }[] = [];
  const ordered = (a?: number, b?: number) => (a !== undefined && b !== undefined && a > b ? [b, a] : [a, b]);
  refs.forEach((r, k) => {
    const x = r.x === undefined ? undefined : at(r.x), x2 = r.x2 === undefined ? undefined : at(r.x2);
    if (x === null || x2 === null) return;
    const color = markColor(r.color, axis);
    const shape = refShape(r);
    if (shape === "area") {
      let [xa, xb] = ordered(x, x2);
      if (ctx.reversed && (xa === undefined) !== (xb === undefined)) [xa, xb] = [xb, xa];
      let [ya, yb] = ordered(r.y, r.y2);
      // Recharts runs a missing end to the screen's first pixel (y1) or last (y2), and a value y axis grows upward.
      if (!swap && (ya === undefined) !== (yb === undefined)) [ya, yb] = [yb, ya];
      const box = swap ? { x1: ya, x2: yb, y1: xa, y2: xb } : { x1: xa, x2: xb, y1: ya, y2: yb };
      areas.push(<ReferenceArea key={`ra${k}`} {...box} fill={color} fillOpacity={VSPAN_ALPHA} stroke="none" ifOverflow="hidden" />);
    } else if (shape === "point") {
      dots.push(<ReferenceDot key={`rd${k}`} {...(swap ? { x: r.y, y: x } : { x, y: r.y })} r={3} fill={color} stroke="none" ifOverflow="hidden"
        label={r.label ? { value: r.label, position: "top", fill: color, fontSize: 9 * fs } : undefined} />);
    } else if (shape === "vline") {
      vlines.push({ r, x: x! });
    } else if (shape === "hline") {
      lines.push(<ReferenceLine key={`ry${k}`} {...(swap ? { x: r.y } : { y: r.y })} stroke={color} strokeDasharray="4 3" strokeWidth={1} ifOverflow="hidden"
        label={r.label ? { value: r.label, position: swap ? "insideTopRight" : "insideTopLeft", fill: color, fontSize: 9 * fs } : undefined} />);
    }
  });
  const places = vlinePlaces(vlines.map(({ r, x }) => ({ x: ctx.reversed ? ctx.xLo + ctx.xHi - x : x, label: r.label })), ctx.xLo, ctx.xHi, ctx.pw, fs);
  vlines.forEach(({ r, x }, k) => {
    const color = markColor(r.color, axis);
    lines.push(<ReferenceLine key={`rx${k}`} {...(swap ? { y: x } : { x })} stroke={color} strokeDasharray="4 3" strokeWidth={1} ifOverflow="hidden"
      label={r.label ? (swap ? { value: r.label, position: "insideTopRight", fill: color, fontSize: 9 * fs } : <VLineLabel text={r.label} place={places[k]} fs={fs} fill={color} />) : undefined} />);
  });
  return [...areas, ...lines, ...dots];
}

/** Scatter, XY Line, Bubble and an XY Merge Plots: every series on one numeric plane, broken at each gap. */
export function XYView({ payload, width: figW, height, opts, fontScale, refs, under, over, extent }: {
  payload: XYPayload; width: number; height: number; opts?: ChartOptions; fontScale?: number; refs?: readonly ChartRef[];
  /** Drawn in the plot, beneath the marks and above them. */
  under?: ReactNode; over?: ReactNode;
  /** Points the axes take in without drawing them. */
  extent?: readonly XYPoint[];
}) {
  const { grid, axis, viz } = useChartColors();
  const colors = useSeriesColors();
  const fs = (fontScale ?? 1) * ((opts?.fontsize ?? 10) / 10);
  const AXIS = { fontSize: 9 * fs, fill: axis, style: { fontSize: `${9 * fs}px` } } as const;
  const { series, xcats, names, xDate } = payload;
  const { dim, pick } = useSeriesSpotlight(series.map((s) => s.name));
  const gradId = useId().replace(/:/g, "");
  const multi = series.length > 1;
  const paint = (j: number) => series[j]?.color || (multi ? colors[j % colors.length] : markColor(opts?.color, viz));
  const pts = [...series.flatMap((s) => s.points.filter((p): p is XYPoint => p !== null)), ...(extent ?? [])];
  if (pts.length === 0) return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;

  const cats = series.find((s) => s.cCats)?.cCats;
  const cRange = series.find((s) => s.cRange)?.cRange;
  const catLegend = !multi && !!cats && cats.length > 0;
  const legendNames = multi ? series.map((s) => s.name) : catLegend ? cats! : [];
  // A color scale beside the plot stands upright, as wide as its widest words.
  const side = legendSide(opts?.legend_pos, legendNames, figW, fs, {
    scale: cRange && scaleWidth([names.c ?? "", compactTick(cRange[0]), compactTick(cRange[1])], fs),
    rows: asideRows(height - (opts?.title ? titleHeight(fs) : 0) - (cRange ? SCALE_H : 0)),
  });
  const width = figW - side.width;
  const pointFill = (p: XYPoint & { _i?: number }, j: number): string => {
    const s = series[j];
    if (typeof p.c === "number" && s.cRange) {
      const [lo, hi] = s.cRange;
      return rampCss(hi > lo ? (p.c - lo) / (hi - lo) : 0.5, opts?.cmap);
    }
    if (typeof p.c === "string" && s.cCats) return colors[Math.max(0, s.cCats.indexOf(p.c)) % colors.length];
    // With no Color column a colormap colors the points in their order: the theme palette cycles its colors, a named
    // map steps along its ramp. Left unset, every point keeps its series' one color.
    if (opts?.cmap && p._i !== undefined && !s.cRange && !s.cCats) {
      if (opts.cmap === "palette") return colors[p._i % colors.length];
      const n = s.points.length;
      return rampCss(n > 1 ? p._i / (n - 1) : 0.5, opts.cmap);
    }
    return paint(j);
  };
  const pointR = (p: XYPoint, j: number): number => {
    const s = series[j];
    if (s.sRange) {
      const [lo, hi] = s.sRange;
      const t = p.s === undefined ? 0 : hi > lo ? (p.s - lo) / (hi - lo) : 0.2;
      return Math.sqrt((BUBBLE_AREA[0] + t * (BUBBLE_AREA[1] - BUBBLE_AREA[0])) / Math.PI);
    }
    return s.markersize ?? opts?.markersize ?? (s.line === "none" ? SCATTER_DOT_R : LINE_DOT_R);
  };

  const xLabel = opts?.xlabel ? { value: opts.xlabel, position: "insideBottom" as const, offset: -3, fontSize: 10 * fs, fill: axis } : undefined;
  const yLabel = opts?.ylabel ? { value: opts.ylabel, angle: -90, position: "insideLeft" as const, fontSize: 10 * fs, fill: axis } : undefined;
  const title = opts?.title;
  const margin = { top: PLOT_TOP, right: 12, bottom: xLabel ? 18 : 4, left: 0 };
  const yVals = [...pts.map((p) => p.y), opts?.ymin, opts?.ymax];
  // The axis's own ticks, and the round ones a given bound or an equal aspect draws, whose step waits on this width.
  const yGuess = valueTicks(yVals, ["auto", "auto"]).ticks;
  const yAxisW = valueAxisWidth(yGuess.length > 1 ? [...yGuess, ...niceTicks(yGuess[0], yGuess[yGuess.length - 1], 4)] : yGuess, fs, !!yLabel, valueTickFormat(yVals));
  const inRow = rowInsets(side, yAxisW, margin.right);
  const legendW = width - inRow.insetLeft - inRow.insetRight;
  const seriesRows = legendNames.length && !side.aside ? legendRows(legendNames, legendW, fs, legendCap(figW, height)) : 0;
  const chartH = height - (title ? titleHeight(fs) : 0) - (seriesRows + (cRange && !side.aside ? 1 : 0)) * LEGEND_ROW_H;
  const xAxisH = xLabel ? 28 : 30;

  const ext = (vals: number[], lo?: number, hi?: number): [number, number] =>
    [lo ?? iterMin(vals), hi ?? iterMax(vals)];
  let xDomain: [number | string, number | string] = [opts?.xmin ?? "auto", opts?.xmax ?? "auto"];
  let yDomain: [number | string, number | string] = [opts?.ymin ?? "auto", opts?.ymax ?? "auto"];
  let xTicks: number[] | undefined = xcats && xcats.length <= ALL_TICKS_UPTO ? xcats.map((_, i) => i) : undefined;
  let yTicks: number[] | undefined;
  const pw = width - yAxisW - margin.left - margin.right, ph = chartH - margin.top - margin.bottom - xAxisH;
  // A given bound is where the axis ends; the other end is the data's, rounded out to a tick: Recharts left alone rounds
  // a given end out past it too (an xmax of 500 drew to 600).
  const pinned = (vals: number[], lo: number | undefined, hi: number | undefined, count: number): { domain: [number, number]; ticks: number[] } => {
    const [dlo, dhi] = ext(vals, lo, hi);
    const [nlo, nhi] = niceBounds(dlo, dhi, count);
    const domain: [number, number] = [lo ?? nlo, hi ?? nhi];
    return { domain, ticks: niceTicks(domain[0], domain[1], count) };
  };
  if (!xcats && !xDate && (opts?.xmin !== undefined || opts?.xmax !== undefined)) {
    ({ domain: xDomain, ticks: xTicks } = pinned(pts.map((p) => p.x), opts?.xmin, opts?.xmax, Math.max(3, Math.round(pw / 60))));
  }
  // A date axis spans its data exactly (round serials mean nothing) and ticks on calendar boundaries.
  let byYear = false;
  if (xDate) {
    const [lo, hi] = ext(pts.map((p) => p.x), opts?.xmin, opts?.xmax);
    xDomain = [lo, hi];
    ({ ticks: xTicks, byYear } = dateTicks(lo, hi, Math.max(3, Math.round(pw / 70))));
  }
  if (opts?.ymin !== undefined || opts?.ymax !== undefined) {
    ({ domain: yDomain, ticks: yTicks } = pinned(pts.map((p) => p.y), opts?.ymin, opts?.ymax, Math.max(3, Math.round(ph / 40))));
  }
  if (opts?.aspect === "equal" && !xcats) {
    const eq = equalDomains(ext(pts.map((p) => p.x), opts?.xmin, opts?.xmax), ext(pts.map((p) => p.y), opts?.ymin, opts?.ymax), pw, ph);
    xDomain = eq.x;
    yDomain = eq.y;
    xTicks = niceTicks(eq.x[0], eq.x[1], Math.max(3, Math.round(pw / 60)));
    yTicks = niceTicks(eq.y[0], eq.y[1], Math.max(3, Math.round(ph / 40)));
  }
  // A log axis has no place for zero or less: such points drop out as gaps, and the domain snaps out to whole decades.
  const logX = opts?.xscale === "log" && !xcats && !xDate;
  if (logX) {
    const pos = pts.map((p) => p.x).filter((v) => v > 0);
    if (pos.length) {
      const lo = opts?.xmin !== undefined && opts.xmin > 0 ? opts.xmin : 10 ** Math.floor(Math.log10(iterMin(pos)));
      const hi = opts?.xmax ?? 10 ** Math.ceil(Math.log10(iterMax(pos)));
      xDomain = [lo, hi];
      xTicks = logTicks(lo, hi);
    }
  }
  const logY = opts?.yscale === "log";
  if (logY) {
    const pos = pts.map((p) => p.y).filter((v) => v > 0);
    if (pos.length) {
      const lo = opts?.ymin !== undefined && opts.ymin > 0 ? opts.ymin : 10 ** Math.floor(Math.log10(iterMin(pos)));
      const hi = opts?.ymax ?? 10 ** Math.ceil(Math.log10(iterMax(pos)));
      yDomain = [lo, hi];
      yTicks = logTicks(lo, hi);
    }
  }
  const xFmt = (t: number | string) => {
    const n = Number(t);
    if (!Number.isFinite(n)) return "";
    if (xcats) { const lab = xcats[Math.round(n)]; return lab ?? ""; }
    if (xDate) return formatDateSerial(n, byYear ? "YYYY" : "MMM YYYY");
    return axisTick(n);
  };
  // `reversed` runs x from the right. The x tick on the plot's right edge has its label centered there.
  const reversed = opts?.reversed === true;
  if (xTicks?.length) margin.right = edgeRoom(xFmt(xTicks[reversed ? 0 : xTicks.length - 1]), fs, margin.right);

  const runs: { j: number; rows: XYRow[]; dots?: XYRow[] }[] = [];
  series.forEach((s, j) => {
    let cur: XYRow[] = [];
    s.points.forEach((p, i) => {
      if (p === null || (logY && !(p.y > 0)) || (logX && !(p.x > 0))) { if (cur.length) runs.push({ j, rows: cur }); cur = []; return; }
      if (cur.length && opts?.maxgap !== undefined && Math.abs(p.x - cur[cur.length - 1].x) > opts.maxgap) { runs.push({ j, rows: cur }); cur = []; }
      cur.push({ ...p, _j: j, _i: i, ...(p.text ? { label: sanitizeChartLabel(p.text, 12) } : {}) });
    });
    if (cur.length) runs.push({ j, rows: cur });
  });
  // A run denser than its pixels draws the same from the points that land on distinct pixels ([[engineering#Performance]]).
  // Dots and markers under an alpha would lose their stacked density, and a bubble or a labeled point is never dropped.
  const xOf = logX ? Math.log10 : (v: number) => v;
  const yOf = logY ? Math.log10 : (v: number) => v;
  const span = (d: [number | string, number | string], vals: () => number[], f: (v: number) => number): [number, number] =>
    typeof d[0] === "number" && typeof d[1] === "number" ? [f(d[0]), f(d[1])] : ext(vals().map(f));
  const [tx0, tx1] = xcats ? [0, Math.max(1, xcats.length - 1)] : span(xDomain, () => pts.map((p) => p.x).filter((v) => !logX || v > 0), xOf);
  const [ty0, ty1] = span(yDomain, () => pts.map((p) => p.y).filter((v) => !logY || v > 0), yOf);
  const px = (x: number) => ((xOf(x) - tx0) / (tx1 - tx0 || 1)) * pw;
  const py = (y: number) => ((yOf(y) - ty0) / (ty1 - ty0 || 1)) * ph;
  const gridOk = [tx0, tx1, ty0, ty1, pw, ph].every(Number.isFinite) && pw > 0 && ph > 0;
  for (const run of gridOk ? runs : []) {
    const s = series[run.j];
    if (run.rows.length <= 2 * pw || s.sRange || run.rows.some((d) => d.text)) continue;
    const mode: ThinMode = s.line === "none" ? "dots" : s.marker ? "markers" : "line";
    if (mode !== "line" && (s.alpha ?? opts?.alpha ?? 1) < 1) continue;
    // A line's markers are dots over it: each thins as what it draws.
    if (mode === "markers") run.dots = thinXY(run.rows, px, py, "dots");
    run.rows = thinXY(run.rows, px, py, mode === "markers" ? "line" : mode);
  }
  const anyText = drawsNames(pts.filter((p) => p.text).length, width) && pts.some((p) => p.text);
  const curve = opts?.curve ?? "linear";
  const refAt = (v: number | string) => xcats ? (typeof v === "string" && xcats.includes(v) ? xcats.indexOf(v) : null) : typeof v === "number" ? v : null;
  const refX = (refs ?? []).flatMap((r) => [r.x, r.x2]).map((v) => (v === undefined ? null : refAt(v))).filter((v): v is number => v !== null);
  const xExt = ext([...pts.map((p) => p.x), ...refX], opts?.xmin, opts?.xmax);
  const refEls = refMarks(refs, refAt, { axis, fs, reversed, xLo: xExt[0], xHi: xExt[1], pw });

  const chart = (
    <ScatterChart width={width} height={chartH} margin={margin}>
      {(opts?.grid ?? true) && <CartesianGrid stroke={grid} />}
      <XAxis type="number" dataKey="x" tick={AXIS} tickLine={false} tickFormatter={xFmt}
        scale={logX ? "log" : undefined} domain={xcats ? [0, Math.max(0, xcats.length - 1)] : xDomain} ticks={xTicks} allowDecimals={xcats ? false : undefined}
        padding={xcats ? { left: 8, right: 8 } : undefined} allowDataOverflow={opts?.xmin !== undefined || opts?.xmax !== undefined} reversed={reversed}
        label={xLabel} height={xAxisH} />
      <YAxis type="number" dataKey="y" tick={AXIS} tickLine={false} tickFormatter={valueTickFormat(yVals, yTicks)} width={yAxisW}
        scale={logY ? "log" : undefined} domain={yDomain} ticks={yTicks} allowDataOverflow={opts?.ymin !== undefined || opts?.ymax !== undefined} label={yLabel} />
      {under}
      {refEls}
      <Tooltip isAnimationActive={false} cursor={{ strokeDasharray: "3 3", stroke: "rgba(128,128,128,0.5)" }}
        content={<XYTooltip names={names} xcats={xcats} xDate={xDate} multi={multi} seriesName={(j) => series[j]?.name ?? ""} />} />
      {runs.map(({ j, rows, dots }, k) => {
        const s = series[j];
        const o = dim(j);
        const alpha = s.alpha ?? opts?.alpha ?? (s.sRange ? 0.55 : 1);
        const lw = s.linewidth ?? opts?.linewidth ?? 1.5;
        const lineAlpha = (s.alpha ?? opts?.alpha ?? 1) * o;
        const line = s.line === "none" || rows.length < 2 ? false
          : s.cRange && rows.some((d) => typeof d.c === "number")
            ? rampLine(`${gradId}-${k}`, rows.map((d) => pointFill(d, j)), lw, LINE_DASH[s.line], lineAlpha)
            : { stroke: paint(j), strokeWidth: lw, strokeDasharray: LINE_DASH[s.line], strokeOpacity: lineAlpha, fill: "none" };
        const shape = (p: { cx?: number; cy?: number; payload?: XYRow }) => {
          const d = p.payload;
          // A lone point on a markerless line would draw nothing, so it draws as a dot.
          if (!d || p.cx == null || p.cy == null || (!s.marker && (rows.length > 1 || s.line === "none"))) return <g />;
          return <MarkerSymbol shape={typeof s.marker === "string" ? s.marker : "circle"} cx={p.cx} cy={p.cy} r={pointR(d, j)} fill={pointFill(d, j)} opacity={alpha * o} />;
        };
        if (dots) return [
          <Scatter key={`${k}l`} name={s.name} data={rows} line={line as ComponentProps<typeof Scatter>["line"]} lineType="joint" lineJointType={curve} shape={NO_SHAPE} isAnimationActive={false} />,
          <Scatter key={`${k}d`} name={s.name} data={dots} shape={shape as ComponentProps<typeof Scatter>["shape"]} isAnimationActive={false} />,
        ];
        return (
          <Scatter key={k} name={s.name} data={rows} line={line as ComponentProps<typeof Scatter>["line"]} lineType="joint" lineJointType={curve} shape={shape as ComponentProps<typeof Scatter>["shape"]} isAnimationActive={false}>
            {anyText && <LabelList dataKey="label" position="right" fill={axis} fontSize={8.5 * fs} />}
          </Scatter>
        );
      })}
      {extent?.length ? <Scatter data={[...extent]} shape={NO_SHAPE} isAnimationActive={false} legendType="none" tooltipType="none" /> : null}
      {over}
    </ScatterChart>
  );

  const legendPress = (e: SyntheticEvent) => {
    if ((e.target as Element | null)?.closest?.(".sol-chart-legend")) e.stopPropagation();
  };
  const ramp = (to: string) => `linear-gradient(${to}, ${[0, 0.25, 0.5, 0.75, 1].map((t) => rampCss(t, opts?.cmap)).join(", ")})`;
  const asideH = chartH - (cRange && legendNames.length ? SCALE_H : 0);
  const colorbar = cRange && (side.aside ? (
    <SideScale name={names.c} low={compactTick(cRange[0])} high={compactTick(cRange[1])} ramp={ramp} fs={fs} color={axis} width={side.width} />
  ) : (
    <div style={{ height: LEGEND_ROW_H, paddingLeft: inRow.insetLeft, paddingRight: inRow.insetRight, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, fontSize: 9 * fs, color: axis, whiteSpace: "nowrap", overflow: "hidden" }}>
      {names.c && <span>{names.c}</span>}
      <span>{compactTick(cRange[0])}</span>
      <span aria-hidden="true" style={{ width: 60, height: 7, borderRadius: 2, flex: "none", background: ramp("to right") }} />
      <span>{compactTick(cRange[1])}</span>
    </div>
  ));
  const aside = side.aside ? { width: side.width, corner: side.corner, height: Math.min(asideH, legendNames.length * LEGEND_ROW_H) } : undefined;
  const fits = (aside?.height ?? 0) + (cRange ? SCALE_H : 0) <= ph;
  const legend = (
    <div style={side.aside ? { height: chartH, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "center", ...(fits ? { paddingTop: margin.top, paddingBottom: margin.bottom + xAxisH } : null) } : undefined}>
      {multi && (
        <SeriesLegend
          series={series} paint={paint} dim={dim} fs={fs} color={axis} rows={seriesRows} aside={aside}
          width={width} {...inRow} isLine={() => series.some((s) => s.line !== "none")}
          onPick={pick}
        />
      )}
      {catLegend && (
        <SeriesLegend
          series={cats!.map((name) => ({ name }))} paint={(k) => colors[k % colors.length]} fs={fs} color={axis} rows={seriesRows} aside={aside}
          width={width} {...inRow}
        />
      )}
      {colorbar}
    </div>
  );
  return (
    <div style={{ width: figW, height }} onPointerDown={legendPress} onMouseDown={legendPress}>
      {title && <ChartTitle text={title} fs={fs} />}
      <LegendAround side={side} legend={legend}>{chart}</LegendAround>
    </div>
  );
}

// `pct` is 0 to 100; the caller crops the `size` square to its top half.
export function GaugeArc({ pct, track, size }: { pct: number; track: string; size: number }) {
  const { viz } = useChartColors();
  return (
    <RadialBarChart
      width={size}
      height={size}
      cx="50%"
      cy="50%"
      innerRadius="72%"
      outerRadius="94%"
      barSize={14}
      data={[{ value: pct }]}
      startAngle={180}
      endAngle={0}
      style={{ position: "absolute", top: 0, left: 0 }}
    >
      <PolarAngleAxis type="number" domain={[0, 100]} tick={false} angleAxisId={0} />
      <RadialBar background={{ fill: track }} dataKey="value" cornerRadius={7} fill={viz} angleAxisId={0} isAnimationActive={false} />
    </RadialBarChart>
  );
}

const RISING = "var(--sol-error)";
const DIVERGED = "var(--text-dim)";

export type TornadoBar = {
  label: string; offset: number; range: number; rising: boolean;
  diverged?: boolean;
  outLow?: number; outHigh?: number; inLow?: number; inHigh?: number; basis?: "slider" | "number";
};

function TornadoTooltip({ active, payload }: { active?: boolean; payload?: { payload?: TornadoBar }[] }) {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const dim = { color: "var(--text-dim)" };
  return (
    <div style={{ fontSize: 11, padding: "3px 7px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)" }}>
      <div style={{ fontWeight: 600 }}>{d.label}</div>
      <div>
        output{" "}
        {d.diverged
          ? "diverged (non-finite)"
          : `${formatScalar(d.outLow ?? 0)} → ${formatScalar(d.outHigh ?? 0)}`}
      </div>
      {typeof d.inLow === "number" && typeof d.inHigh === "number" && (
        <div style={dim}>
          input {formatScalar(d.inLow)} → {formatScalar(d.inHigh)}{" "}
          ({d.basis === "slider" ? "slider range" : "±10%"})
        </div>
      )}
    </div>
  );
}

const TORNADO_W = 218;

export function TornadoBars({ data, grid, axis }: { data: TornadoBar[]; grid: string; axis: string }) {
  const falling = resolveColor("blue");
  return (
    <BarChart
      width={TORNADO_W}
      height={Math.max(70, data.length * 22 + 16)}
      data={data}
      layout="vertical"
      margin={{ top: 2, right: 10, bottom: 2, left: 2 }}
    >
      <CartesianGrid stroke={grid} horizontal={false} />
      <XAxis type="number" tick={{ fontSize: 9, fill: axis }} tickLine={false} />
      <YAxis type="category" dataKey="label" width={64} tick={{ fontSize: 9, fill: axis }} tickLine={false} />
      <Tooltip isAnimationActive={false} content={<TornadoTooltip />} />
      <Bar dataKey="offset" stackId="tornado" fill="transparent" isAnimationActive={false} />
      <Bar dataKey="range" stackId="tornado" isAnimationActive={false}>
        {data.map((d, i) => <Cell key={i} fill={d.diverged ? DIVERGED : d.rising ? RISING : falling} fillOpacity={d.diverged ? 0.4 : 1} />)}
      </Bar>
    </BarChart>
  );
}

// ─── Conditional Regions ──────────────────────────────────────────────────────

/** The shading's grain in screen pixels: each cell takes the region at its center. */
const CELL = 3;
const SHADE_ALPHA = 0.36;

type Cells = { x0: number; y0: number; w: number; h: number; nx: number; ny: number; keys: string[] };

function useRegionCells(cutsText: string): Cells | null {
  const area = usePlotArea();
  const xInv = useXAxisInverseScale();
  const yInv = useYAxisInverseScale();
  return useMemo(() => {
    if (!area || !xInv || !yInv || area.width <= 0 || area.height <= 0) return null;
    const nx = Math.ceil(area.width / CELL), ny = Math.ceil(area.height / CELL);
    const xs: number[] = [], ys: number[] = [];
    for (let j = 0; j < ny; j++) {
      const y = Number(yInv(area.y + Math.min(area.height, (j + 0.5) * CELL)));
      for (let i = 0; i < nx; i++) {
        xs.push(Number(xInv(area.x + Math.min(area.width, (i + 0.5) * CELL))));
        ys.push(y);
      }
    }
    return { x0: area.x, y0: area.y, w: area.width, h: area.height, nx, ny, keys: coreRegionKeys(cutsText, xs, ys) };
  }, [area, xInv, yInv, cutsText]);
}

/** One rect per run of same-colored cells along a row. */
function runs(cells: Cells, fill: (key: string) => string | null): { x: number; y: number; w: number; h: number; fill: string }[] {
  const out = [];
  for (let j = 0; j < cells.ny; j++) {
    const y = j * CELL, h = Math.min(CELL, cells.h - y);
    let i = 0;
    while (i < cells.nx) {
      const f = fill(cells.keys[j * cells.nx + i]);
      let k = i + 1;
      while (k < cells.nx && fill(cells.keys[j * cells.nx + k]) === f) k++;
      if (f) out.push({ x: cells.x0 + i * CELL, y: cells.y0 + y, w: Math.min(k * CELL, cells.w) - i * CELL, h, fill: f });
      i = k;
    }
  }
  return out;
}

/** A region's color by its mark: a Bool card's TRUE and FALSE, a Text card's label by its place in the list. */
type MarkPaint = (mark: boolean | number | null | undefined) => string | null;

/** The cell grid the shading drew, which the click target reads for the region under a hovering pointer. */
type CellsRef = { current: Cells | null };

/** The hovered region, which only the shading listens to, so a pointer move redraws the tint and nothing else. */
type HoverStore = { get: () => string | null; set: (k: string | null) => void; subscribe: (fn: () => void) => () => void };

function hoverStore(): HoverStore {
  let key: string | null = null;
  const fns = new Set<() => void>();
  return {
    get: () => key,
    set: (k) => { if (k !== key) { key = k; fns.forEach((fn) => fn()); } },
    subscribe: (fn) => { fns.add(fn); return () => fns.delete(fn); },
  };
}

function RegionShade({ cutsText, marks, paint, hoverAt, curves, cellsRef }: {
  cutsText: string; marks: Record<string, boolean | number>; paint: MarkPaint; hoverAt: HoverStore; curves: number[][];
  cellsRef: CellsRef;
}) {
  const hover = useSyncExternalStore(hoverAt.subscribe, hoverAt.get);
  const cells = useRegionCells(cutsText);
  cellsRef.current = cells;
  const clip = useId().replace(/:/g, "");
  const xs = useXAxisScale();
  const ys = useYAxisScale();
  const { axis } = useChartColors();
  const shade = useMemo(() => (cells ? runs(cells, (k) => paint(marks[k])) : []), [cells, marks, paint]);
  const lit = useMemo(() => (cells && hover ? runs(cells, (k) => (k === hover ? axis : null)) : []), [cells, hover, axis]);
  if (!cells) return null;
  const px = (v: number) => Number(xs?.(v)), py = (v: number) => Number(ys?.(v));
  return (
    <g pointerEvents="none" clipPath={`url(#${clip})`}>
      <clipPath id={clip}><rect x={cells.x0} y={cells.y0} width={cells.w} height={cells.h} /></clipPath>
      {shade.map((r, k) => <rect key={k} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} fillOpacity={SHADE_ALPHA} />)}
      {lit.map((r, k) => <rect key={`h${k}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} fillOpacity={0.14} />)}
      {xs && ys && curves.map((c, k) => {
        const d: string[] = [];
        for (let i = 0; i + 3 < c.length; i += 4) d.push(`M${px(c[i])},${py(c[i + 1])}L${px(c[i + 2])},${py(c[i + 3])}`);
        return <path key={`c${k}`} d={d.join("")} stroke={axis} strokeWidth={1} strokeDasharray="3 2" fill="none" />;
      })}
    </g>
  );
}

/** The dots' grain in screen pixels: one dot per spot and color, however many points land there ([[engineering#Performance]]). */
const DOT_GRAIN = 2;

function RegionPick({ cutsText, points, paint, onHover, onToggle, cellsRef }: {
  cutsText: string; points: readonly RegionPoint[]; paint: MarkPaint;
  onHover: (key: string | null) => void; onToggle: (key: string) => void; cellsRef: CellsRef;
}) {
  const area = usePlotArea();
  const xs = useXAxisScale(), ys = useYAxisScale();
  const xInv = useXAxisInverseScale(), yInv = useYAxisInverseScale();
  const { axis } = useChartColors();
  const dots = useMemo(() => {
    if (!area || !xs || !ys) return [];
    const inside = (cx: number, cy: number) => cx >= area.x && cx <= area.x + area.width && cy >= area.y && cy <= area.y + area.height;
    const seen = new Set<string>();
    const out: ReactElement[] = [];
    for (const [x, y, mark, onLine] of points) {
      const cx = Number(xs(x)), cy = Number(ys(y));
      if (!inside(cx, cy)) continue;
      const fill = paint(mark) ?? axis;
      const spot = `${Math.round(cx / DOT_GRAIN)},${Math.round(cy / DOT_GRAIN)},${fill},${onLine}`;
      if (seen.has(spot)) continue;
      seen.add(spot);
      out.push(<circle key={spot} cx={cx} cy={cy} r={onLine ? 3 : 2.5} fill={onLine ? "none" : fill} stroke={onLine ? fill : "none"} strokeWidth={1.25} pointerEvents="none" />);
    }
    return out;
  }, [area, xs, ys, points, paint, axis]);
  if (!area || !xs || !ys || !xInv || !yInv) return null;
  // The card may be zoomed: the plot's drawn size against its own units scales the pointer back.
  const keyAt = (e: PointerEvent<SVGRectElement> | MouseEvent<SVGRectElement>): string | null => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const x = Number(xInv(area.x + ((e.clientX - r.left) * area.width) / r.width));
    const y = Number(yInv(area.y + ((e.clientY - r.top) * area.height) / r.height));
    return Number.isFinite(x) && Number.isFinite(y) ? coreRegionKeys(cutsText, [x], [y])[0] ?? null : null;
  };
  // Hovering reads the shading's grid; only a click asks the core for the exact region.
  const hoverKey = (e: PointerEvent<SVGRectElement>): string | null => {
    const cells = cellsRef.current;
    const r = e.currentTarget.getBoundingClientRect();
    if (!cells || r.width <= 0 || r.height <= 0) return null;
    const i = Math.floor(((e.clientX - r.left) * cells.w) / r.width / CELL);
    const j = Math.floor(((e.clientY - r.top) * cells.h) / r.height / CELL);
    return i >= 0 && j >= 0 && i < cells.nx && j < cells.ny ? cells.keys[j * cells.nx + i] : null;
  };
  return (
    <g>
      {dots}
      <rect
        className="nodrag nopan solenoid-node__regions-pick"
        x={area.x} y={area.y} width={area.width} height={area.height}
        fill="transparent" style={{ cursor: "pointer" }}
        onPointerDown={stopDragStart}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => onHover(hoverKey(e))}
        onPointerLeave={() => onHover(null)}
        onClick={(e) => {
          e.stopPropagation();
          const key = keyAt(e);
          if (key !== null) onToggle(key);
        }}
      />
    </g>
  );
}

export function RegionsFigure({ chart, cuts, points, marks, labels, width, height, fontScale, onToggle }: {
  chart: ChartValue; cuts: RegionCuts; points: readonly RegionPoint[]; marks: Record<string, boolean | number>;
  /** A Text card's labels; null on a Bool card. */
  labels: readonly string[] | null;
  width: number; height: number; fontScale?: number; onToggle: (key: string) => void;
}) {
  const [hoverAt] = useState(hoverStore);
  const [cellsRef] = useState<CellsRef>(() => ({ current: null }));
  useChartColors();
  const colors = useSeriesColors();
  const yes = resolveColor("green"), no = resolveColor("vermilion");
  const count = labels?.length ?? null;
  const paint: MarkPaint = useMemo(() => (count === null
    ? (m) => (m === true ? yes : m === false ? no : null)
    : (m) => (typeof m === "number" && m >= 0 && m < count ? regionLabelColor(colors, m) : null)), [count, colors, yes, no]);
  // A Text card's region colors come from the palette, so its lines draw in the neutral ink.
  const ink = count === null ? null : getComputedStyle(document.body).color || "#e6e6e6";
  const cutsText = useMemo(() => JSON.stringify(cuts), [cuts]);
  // The points' corners are all the axes need to take them in.
  const extent = useMemo(() => {
    if (!points.length) return [];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
  }, [points]);
  // The chart's own markers go: the only dots on the card are the points being sorted.
  const payload = useMemo(() => {
    const p = chart.payload as XYPayload;
    return { ...p, series: p.series.map((s) => ({ ...s, marker: false, ...(ink ? { color: ink, cRange: undefined } : {}) })) };
  }, [chart.payload, ink]);
  const refs = useMemo(() => (ink ? chart.refs?.map((r) => ({ ...r, color: ink })) : chart.refs), [chart.refs, ink]);
  // An XY Line already draws its lines; a scatter's joined points are drawn here, and every open line's ends.
  const curves = useMemo(() => [...(chart.op === "xyline" ? [] : cuts.curves), ...cuts.tails], [chart.op, cuts]);
  return (
    <XYView
      payload={payload} width={width} height={height} opts={{ ...chart.options, fontsize: roomyFontsize(chart.options?.fontsize, width) }} fontScale={fontScale} refs={refs}
      under={<RegionShade cutsText={cutsText} marks={marks} paint={paint} hoverAt={hoverAt} curves={curves} cellsRef={cellsRef} />}
      over={<RegionPick cutsText={cutsText} points={points} paint={paint} onHover={hoverAt.set} onToggle={onToggle} cellsRef={cellsRef} />}
      extent={extent}
    />
  );
}
