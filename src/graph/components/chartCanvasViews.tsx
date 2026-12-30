// [[C100]] chartIsAValue
import { themeColor } from "./themeColor";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { appThemeStore } from "../appTheme";
import { resolveColor, heightRampColor, divergingRampColor } from "../palette";
import { colormapRgb, heatScale, type HeatScale } from "../colormaps";
import { formatNumberSpec } from "../numberSpec";
import { formatScalar } from "./format";
import { heatmapLayout, heatCellAt, heatRowY, calendarLayout, calDayAt, calCellXY, periodGrid, periodColLabels, periodLabel, periodLayout, type HeatLayout, type CalLayout, type CalPeriod, type PeriodGrid, type PeriodLayout } from "./heatmapLayout";
import { formatDateSerial, DEFAULT_DATE_FORMAT } from "../nodes/dateSerial";
import type { ChartOptions } from "../nodes/chartOptions";
import { serialToJsDate } from "../nodes/date";
import { canvasFont, cutText, useAppFaces, widestOn } from "./textWidth";
import { compactTick, niceTicks, tickWithUnit } from "./chartCore";
import { LEGEND_GAP, LEGEND_ROW_H, LegendAround, SeriesLegend, asideRows, legendCap, legendSide, rowInsets } from "./SeriesLegend";
import { LEAST_SQUARE, legendRows, smallSquare, useChartColors } from "./chartCore";
import { FigureMore, type OnExpand } from "./MoreButton";
import { combineSmall, drawnSizes, isCombined, partsBySize, pieceName } from "./combineSmall";
import { COMBINED_SHADE, combinedColor, combinedFill, shareText, useCombinedPanel, type OnDrill } from "./CombinedPanel";
import type {
  WaterfallPayload, CandlePayload, BoxplotPayload, CalHeatPayload, HeatmapPayload,
  ProportionPayload, QuiverPayload, ContourPayload,
} from "../chartValue";
import { iterMin, iterMax } from "../nodes/mathUtils";
import { canvasDrawn } from "../canvasDrawn";


type Ctx = CanvasRenderingContext2D;

function setupCanvas(canvas: HTMLCanvasElement, W: number, H: number): Ctx | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const scale = Math.min(4, (window.devicePixelRatio || 1) * 2);
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.lineJoin = "round";
  return ctx;
}

function themeInk(canvas: HTMLCanvasElement) {
  const v = (name: string, fb: string) => themeColor(name, fb, canvas);
  return {
    text: v("--text", "#ccc"),
    dim: v("--text-dim", "#888"),
    border: v("--border-strong", "#555"),
    sunken: v("--surface-sunken", "#2a2a2a"),
    emptyCell: v("--chart-empty-cell", "#141414"),
    // A rise, a fall and a total: the palette's, or what an HTML Page sets where the figure draws.
    up: v("--chart-up", resolveColor("green")),
    down: v("--chart-down", resolveColor("vermilion")),
    accent: v("--accent", resolveColor("sky")),
    neutral: v("--chart-neutral", resolveColor("blue")),
  };
}

const tickFont = (fs: number, within?: unknown) => canvasFont(500, 8.5 * fs, "sans", within);

const Y_TICKS = 3;

/** The gutter `drawYAxis`'s labels take: its widest one and 3 px off the plot, at least 30 px. */
function yGutter(ctx: Ctx, lo: number, hi: number, fs: number, unit?: string): number {
  ctx.font = tickFont(fs, ctx.canvas);
  const w = widestOn(ctx, Array.from({ length: Y_TICKS + 1 }, (_, i) => tickWithUnit(compactTick(lo + ((hi - lo) * i) / Y_TICKS), unit)));
  return Math.max(Math.round(30 * fs), Math.ceil(w) + 5);
}

function drawYAxis(ctx: Ctx, ink: ReturnType<typeof themeInk>, lo: number, hi: number, sy: (v: number) => number, x0: number, x1: number, fs: number, unit?: string) {
  ctx.font = tickFont(fs, ctx.canvas);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= Y_TICKS; i++) {
    const v = lo + ((hi - lo) * i) / Y_TICKS;
    const y = sy(v);
    ctx.strokeStyle = ink.border;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = ink.dim;
    ctx.fillText(tickWithUnit(compactTick(v), unit), x0 - 3, y);
  }
  ctx.globalAlpha = 1;
}

const fitLabel = (ctx: Ctx, s: string, max: number): string => cutText(s, max, (t) => ctx.measureText(t).width);

function span(lo: number, hi: number): [number, number] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) return [lo - 1, hi + 1];
  const pad = (hi - lo) * 0.06;
  return [lo - pad, hi + pad];
}

// ─── Waterfall ─────────────────────────────────────────────────────────────────

function drawWaterfall(canvas: HTMLCanvasElement, p: WaterfallPayload, W: number, H: number, fs: number) {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return;
  const ink = themeInk(canvas);
  const n = p.values.length;
  if (n === 0) return;
  const bars: Array<{ name: string; a: number; b: number; kind: "up" | "down" | "total" | "gap" }> = [];
  let cum = 0;
  for (let i = 0; i < n; i++) {
    const v = p.values[i];
    if (v == null) { bars.push({ name: p.names[i] ?? "", a: cum, b: cum, kind: "gap" }); continue; }
    bars.push({ name: p.names[i] ?? "", a: cum, b: cum + v, kind: v >= 0 ? "up" : "down" });
    cum += v;
  }
  if (p.total) bars.push({ name: "Total", a: 0, b: cum, kind: "total" });

  let lo = p.range?.[0] ?? 0, hi = p.range?.[1] ?? 0;
  for (const b of bars) { if (b.kind !== "gap") { lo = Math.min(lo, b.a, b.b); hi = Math.max(hi, b.a, b.b); } }
  [lo, hi] = span(lo, hi);
  const padL = yGutter(ctx, lo, hi, fs, p.unit), padR = 4, padT = Math.max(4, Math.round(4.25 * fs)), padB = Math.round(14 * fs);
  const sy = (v: number) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);
  drawYAxis(ctx, ink, lo, hi, sy, padL, W - padR, fs, p.unit);

  const plotW = W - padL - padR;
  const bw = plotW / bars.length;
  const barW = Math.max(3, bw * 0.66);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const x = padL + i * bw + (bw - barW) / 2;
    const yA = sy(b.a), yB = sy(b.b);
    if (b.kind !== "gap") {
      ctx.fillStyle = b.kind === "up" ? ink.up : b.kind === "down" ? ink.down : ink.neutral;
      ctx.fillRect(x, Math.min(yA, yB), barW, Math.max(1, Math.abs(yB - yA)));
    }
    if (i < bars.length - 1) {
      const yEnd = b.kind === "total" ? yB : sy(b.b);
      ctx.strokeStyle = ink.dim;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 0.75;
      ctx.beginPath(); ctx.moveTo(x + barW, yEnd); ctx.lineTo(padL + (i + 1) * bw + (bw - barW) / 2, yEnd); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (bw >= 20) {
      ctx.font = tickFont(fs, ctx.canvas);
      ctx.fillStyle = ink.dim;
      ctx.fillText(fitLabel(ctx, b.name, bw - 2), padL + i * bw + bw / 2, H - padB + 3);
    }
  }
  ctx.strokeStyle = ink.text;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padL, sy(0)); ctx.lineTo(W - padR, sy(0)); ctx.stroke();
  ctx.globalAlpha = 1;
}

// ─── Candlestick ───────────────────────────────────────────────────────────────

function drawCandle(canvas: HTMLCanvasElement, p: CandlePayload, W: number, H: number, fs: number) {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return;
  const ink = themeInk(canvas);
  const n = Math.min(p.open.length, p.high.length, p.low.length, p.close.length);
  if (n === 0) return;
  const candle = (i: number): { o: number; h: number; l: number; c: number } | null => {
    const o = p.open[i], h = p.high[i], l = p.low[i], c = p.close[i];
    if (o == null || h == null || l == null || c == null || h < l) return null;
    const clampIn = (v: number) => Math.min(h, Math.max(l, v));
    return { o: clampIn(o), h, l, c: clampIn(c) };
  };
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const k = candle(i); if (k) { lo = Math.min(lo, k.l); hi = Math.max(hi, k.h); } }
  if (!Number.isFinite(lo)) return;
  [lo, hi] = span(lo, hi);
  const padL = yGutter(ctx, lo, hi, fs), padR = 4, padT = Math.max(4, Math.round(4.25 * fs)), padB = Math.round(13 * fs);
  const sy = (v: number) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);
  drawYAxis(ctx, ink, lo, hi, sy, padL, W - padR, fs);

  const bw = (W - padL - padR) / n;
  const bodyW = Math.max(1.5, Math.min(9, bw * 0.6));
  for (let i = 0; i < n; i++) {
    const k = candle(i);
    if (!k) continue;
    const cx = padL + (i + 0.5) * bw;
    const upDay = k.c >= k.o;
    const col = upDay ? ink.up : ink.down;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx, sy(k.h)); ctx.lineTo(cx, sy(k.l)); ctx.stroke();
    const yO = sy(k.o), yC = sy(k.c);
    ctx.fillStyle = col;
    ctx.fillRect(cx - bodyW / 2, Math.min(yO, yC), bodyW, Math.max(1, Math.abs(yC - yO)));
  }
  ctx.font = tickFont(fs, ctx.canvas);
  ctx.fillStyle = ink.dim;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(String(p.labels[0] ?? ""), padL, H - padB + 3);
  ctx.textAlign = "right";
  ctx.fillText(String(p.labels[n - 1] ?? ""), W - padR, H - padB + 3);
}

// ─── Boxplot ───────────────────────────────────────────────────────────────────

function drawBoxplot(canvas: HTMLCanvasElement, p: BoxplotPayload, W: number, H: number, fs: number) {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return;
  const ink = themeInk(canvas);
  const boxes = p.boxes;
  if (boxes.length === 0) return;
  let lo = Infinity, hi = -Infinity;
  for (const b of boxes) {
    lo = Math.min(lo, b.lo, ...b.outliers);
    hi = Math.max(hi, b.hi, ...b.outliers);
  }
  [lo, hi] = span(lo, hi);
  const padL = yGutter(ctx, lo, hi, fs, p.unit), padR = 4, padT = Math.max(4, Math.round(4.25 * fs)), padB = Math.round(14 * fs);
  const sy = (v: number) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);
  drawYAxis(ctx, ink, lo, hi, sy, padL, W - padR, fs, p.unit);

  const bw = (W - padL - padR) / boxes.length;
  const boxW = Math.max(6, Math.min(36, bw * 0.55));
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx = padL + (i + 0.5) * bw;
    ctx.strokeStyle = ink.accent;
    ctx.lineWidth = 1;
    for (const [from, to] of [[b.lo, b.q1], [b.q3, b.hi]] as const) {
      ctx.beginPath(); ctx.moveTo(cx, sy(from)); ctx.lineTo(cx, sy(to)); ctx.stroke();
    }
    for (const v of [b.lo, b.hi]) {
      ctx.beginPath(); ctx.moveTo(cx - boxW / 4, sy(v)); ctx.lineTo(cx + boxW / 4, sy(v)); ctx.stroke();
    }
    const yQ1 = sy(b.q1), yQ3 = sy(b.q3);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = ink.accent;
    ctx.fillRect(cx - boxW / 2, yQ3, boxW, Math.max(1, yQ1 - yQ3));
    ctx.globalAlpha = 1;
    ctx.strokeRect(cx - boxW / 2, yQ3, boxW, Math.max(1, yQ1 - yQ3));
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx - boxW / 2, sy(b.med)); ctx.lineTo(cx + boxW / 2, sy(b.med)); ctx.stroke();
    ctx.fillStyle = ink.down;
    for (const v of b.outliers) {
      ctx.beginPath(); ctx.arc(cx, sy(v), 1.6, 0, Math.PI * 2); ctx.fill();
    }
    if (b.name && bw >= 20) {
      ctx.font = tickFont(fs, ctx.canvas);
      ctx.fillStyle = ink.dim;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(fitLabel(ctx, b.name, bw - 2), cx, H - padB + 3);
    }
  }
}

// ─── Calendar heatmap ──────────────────────────────────────────────────────────

function drawCalHeat(canvas: HTMLCanvasElement, p: CalHeatPayload, o: ChartOptions, W: number, H: number, fs: number): CalLayout | null {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return null;
  const ink = themeInk(canvas);
  if (p.days.length === 0) return null;
  const showCbar = o.cbar !== false;
  ctx.font = tickFont(fs, ctx.canvas);
  let tickW = 0;
  if (showCbar) {
    const est = heatScale(iterMin(p.values), iterMax(p.values), o);
    tickW = widestOn(ctx, scaleTicks(est).map((v) => compactTick(v)));
  }
  const L = calendarLayout(p.days, p.values, W, H, fs, showCbar ? tickW : null);
  if (!L) return null;
  const { byDay, start, end, gridStart, weeks, cell, gap, padL, perBand } = L;
  const scale = heatScale(L.lo, L.hi, o);
  // A day's cell: its own theme color, picked per mode in CSS, so nothing here guesses the mode from a color.
  const cellBase = ink.emptyCell;
  const paint = calPaint(o, ink);

  ctx.fillStyle = ink.dim;
  if (L.truncated) {
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(`last ${weeks} wk`, padL + perBand * cell, L.noteY);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  // A band's first week labels a month carried over from the band above when two clear weeks follow, so it never crowds the next.
  let lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    const m = serialToJsDate(gridStart + w * 7).getUTCMonth();
    const bandStart = w % perBand === 0;
    if (m !== lastMonth || bandStart) {
      const clear = [1, 2].every((k) => serialToJsDate(gridStart + (w + k) * 7).getUTCMonth() === m);
      if (m !== lastMonth ? (w > 0 || weeks < 20) : clear) {
        const { x, y } = calCellXY(L, w, 0);
        ctx.fillText("JFMAMJJASOND"[m] ?? "", x, y - 2);
      }
      lastMonth = m;
    }
  }
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let b = 0; b < L.bands; b++) {
    for (const [row, ch] of [[0, "M"], [2, "W"], [4, "F"]] as const) {
      ctx.fillText(ch, padL - 3, calCellXY(L, b * perBand, row).y + cell / 2);
    }
  }

  for (let w = 0; w < weeks; w++) {
    for (let r = 0; r < 7; r++) {
      const day = gridStart + w * 7 + r;
      if (day < start || day > end) continue;
      const { x, y } = calCellXY(L, w, r);
      const v = byDay.get(day);
      if (v == null) { ctx.fillStyle = cellBase; ctx.fillRect(x, y, cell - gap, cell - gap); }
      else paint(ctx, x, y, cell - gap, cell - gap, scale.t(v));
    }
  }
  if (L.cbar) drawColorbar(ctx, ink, L.cbar, scale, paint, scaleTicks(scale), Math.ceil(10.5 * fs));
  return L;
}

/** The calendar's own coloring: with no cmap and no center the accent at an opacity by value over the empty-day color. */
function calPaint(o: ChartOptions, ink: ReturnType<typeof themeInk>): Paint {
  const color = heatColorFn(o);
  return o.cmap || o.center !== undefined
    ? (c, x, y, w, h, t) => { c.fillStyle = rgbCss(color(t)); c.fillRect(x, y, w, h); }
    : (c, x, y, w, h, t) => {
      c.fillStyle = ink.emptyCell; c.fillRect(x, y, w, h);
      c.fillStyle = ink.accent; c.globalAlpha = 0.16 + 0.84 * t; c.fillRect(x, y, w, h); c.globalAlpha = 1;
    };
}

type PeriodDrawn = { g: PeriodGrid; L: PeriodLayout };

/** A calendar summed by week, month or year: a row per year (one row of years by year), laid out by `periodLayout`. */
function drawCalPeriod(canvas: HTMLCanvasElement, p: CalHeatPayload, period: CalPeriod, o: ChartOptions, W: number, H: number, fs: number): PeriodDrawn | null {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return null;
  const ink = themeInk(canvas);
  const g = periodGrid(p.days, p.values, period);
  if (!g) return null;
  let lo = Infinity, hi = -Infinity;
  for (let r = 0; r < g.nR; r++) for (let c = 0; c < g.nC; c++) {
    const s = g.start(r, c);
    const v = s === null ? undefined : g.byStart.get(s);
    if (v !== undefined) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  const scale = heatScale(lo, hi, o);
  ctx.font = tickFont(fs, ctx.canvas);
  const widest = (xs: Iterable<string>) => widestOn(ctx, xs);
  const rowLabelW = period === "year" ? 0 : widest(g.rows);
  const L = periodLayout(g, W, H, fs, rowLabelW, o.cbar === false ? null : widest(scaleTicks(scale).map(compactTick)));
  const { gx, gy, cw, ch, gap } = L;
  const paint = calPaint(o, ink);
  for (let r = 0; r < g.nR; r++) for (let c = 0; c < g.nC; c++) {
    const s = g.start(r, c);
    if (s === null) continue;
    const x = gx + c * cw, y = gy + r * ch;
    const v = g.byStart.get(s);
    if (v === undefined) { ctx.fillStyle = ink.emptyCell; ctx.fillRect(x, y, cw - gap, ch - gap); }
    else paint(ctx, x, y, cw - gap, ch - gap, scale.t(v));
  }
  ctx.fillStyle = ink.dim;
  if (L.rowLabelX !== null) {
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const step = Math.max(1, Math.ceil((L.lineH * 0.9) / ch));
    for (let r = 0; r < g.nR; r += step) ctx.fillText(g.rows[r], L.rowLabelX, gy + r * ch + ch / 2);
  }
  ctx.textBaseline = "top";
  ctx.textAlign = period === "week" ? "left" : "center";
  for (const { c, text } of periodColLabels(g, cw)) ctx.fillText(text, gx + c * cw + (period === "week" ? 0 : cw / 2), L.colLabelY);
  if (L.noteY !== null) {
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`last ${period === "year" ? g.nC : g.nR} yr`, gx + cw * g.nC, L.noteY);
  }
  if (L.cbar) drawColorbar(ctx, ink, L.cbar, scale, paint, scaleTicks(scale), Math.ceil(10.5 * fs));
  return { g, L };
}

// ─── Heatmap ──────────────────────────────────────────────────────────────────

type Rgb = [number, number, number];
const rgbCss = ([r, g, b]: Rgb) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
const inkOn = ([r, g, b]: Rgb) => ((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55 ? "#1a1a1a" : "#ffffff");

/** The color of `t` under the options: the named cmap, else the palette's diverging ramp with a center, else its height ramp. */
function heatColorFn(o: ChartOptions): (t: number) => Rgb {
  if (o.cmap) return (t) => colormapRgb(o.cmap!, t) ?? heightRampColor(t);
  return o.center !== undefined ? divergingRampColor : heightRampColor;
}

function heatExtent(z: (number | null)[][]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const row of z) for (const v of row) if (v != null && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

type Paint = (ctx: Ctx, x: number, y: number, w: number, h: number, t: number) => void;

/** A vertical scale bar, high at the top, its ticks labeled unless two would collide. */
function drawColorbar(ctx: Ctx, ink: ReturnType<typeof themeInk>, box: { x: number; y: number; w: number; h: number; textX: number }, scale: HeatScale, paint: Paint, ticks: number[], lineH: number) {
  const { x, y, w, h, textX } = box;
  const span = scale.hi - scale.lo;
  // One whole-pixel row each, touching and never overlapping: an overlap paints a translucent fill twice, and a
  // fractional edge antialiases, either of which shows as a hairline between the bar's segments.
  const top = Math.round(y), rows = Math.max(1, Math.round(y + h) - top), left = Math.round(x), wide = Math.round(x + w) - left;
  for (let i = 0; i < rows; i++) {
    const v = span > 0 ? scale.hi - (span * (i + 0.5)) / rows : scale.lo;
    paint(ctx, left, top + i, wide, 1, scale.t(v));
  }
  ctx.fillStyle = ink.dim;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const drawn: number[] = [];
  for (const v of ticks) {
    const ty = span > 0 ? y + ((scale.hi - v) / span) * h : y + h / 2;
    if (drawn.some((d) => Math.abs(d - ty) < lineH)) continue;
    drawn.push(ty);
    ctx.fillText(compactTick(v), textX, ty);
  }
}

const scaleTicks = (s: HeatScale) => [s.hi, ...(s.center !== undefined && s.center > s.lo && s.center < s.hi ? [s.center] : []), s.lo];

const annotText = (v: number, fmt: string | undefined) => (fmt ? formatNumberSpec(v, fmt) : null) ?? compactTick(v);

function drawHeatmap(canvas: HTMLCanvasElement, p: HeatmapPayload, o: ChartOptions, W: number, H: number, fs: number): HeatLayout | null {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return null;
  const ink = themeInk(canvas);
  const nR = p.z.length, nC = p.cols.length;
  const [dLo, dHi] = heatExtent(p.z);
  if (nR === 0 || nC === 0 || !Number.isFinite(dLo)) return null;
  const scale = heatScale(dLo, dHi, o);
  const color = heatColorFn(o);
  const cbarTicks = scaleTicks(scale);

  ctx.font = tickFont(fs, ctx.canvas);
  const widest = (xs: Iterable<string>) => widestOn(ctx, xs);
  const showCbar = o.cbar !== false;
  const note = p.totalRows !== undefined || p.totalCols !== undefined;
  const L = heatmapLayout({
    nR, nC, W, H, fs,
    rowLabelW: widest(p.rows), colLabelW: widest(p.cols),
    cbarTickW: showCbar ? widest(cbarTicks.map(compactTick)) : 0,
    xlabel: !!o.xlabel, ylabel: !!o.ylabel, cbar: showCbar,
    aspect: o.aspect ?? "equal", lower: o.origin === "lower", note,
  });
  const { gx, cw, ch } = L;

  // Cells touch: each overdraws its right and bottom neighbor by half a pixel so antialiasing leaves no seam.
  for (let r = 0; r < nR; r++) {
    const y = heatRowY(L, r);
    const row = p.z[r];
    for (let c = 0; c < nC; c++) {
      const v = row[c];
      const x = gx + c * cw;
      ctx.fillStyle = v == null ? ink.sunken : rgbCss(color(scale.t(v)));
      ctx.fillRect(x, y, cw + (c < nC - 1 ? 0.5 : 0), ch + ((L.lower ? r > 0 : r < nR - 1) ? 0.5 : 0));
    }
  }

  if (o.annot !== false) {
    const size = Math.min(12 * fs, Math.max(8.5 * fs, Math.min(cw, ch) * 0.3));
    ctx.font = canvasFont(500, size, "mono", ctx.canvas);
    let fits = ch >= size + 3;
    if (fits && o.annot === undefined) {
      for (const row of p.z) { for (const v of row) if (v != null && ctx.measureText(annotText(v, o.fmt)).width > cw - 4) { fits = false; break; } if (!fits) break; }
    }
    if (fits || o.annot === true) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let r = 0; r < nR; r++) {
        const cy = heatRowY(L, r) + ch / 2;
        for (let c = 0; c < nC; c++) {
          const v = p.z[r][c];
          if (v == null) continue;
          const text = annotText(v, o.fmt);
          let f = size;
          const w = ctx.measureText(text).width;
          if (w > cw - 3) f = size * (cw - 3) / w;
          if (f < 6 || ch < f + 2) continue;
          ctx.font = canvasFont(500, f, "mono", ctx.canvas);
          ctx.fillStyle = inkOn(color(scale.t(v)));
          ctx.fillText(text, gx + c * cw + cw / 2, cy);
          if (f !== size) ctx.font = canvasFont(500, size, "mono", ctx.canvas);
        }
      }
    }
  }

  ctx.font = tickFont(fs, ctx.canvas);
  ctx.fillStyle = ink.dim;
  if (L.rowLabels) {
    const { x, w, step } = L.rowLabels;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let r = 0; r < nR; r += step) ctx.fillText(fitLabel(ctx, p.rows[r] ?? "", w), x, heatRowY(L, r) + ch / 2);
  }
  if (L.colLabels) {
    const { y, h, rotated, step } = L.colLabels;
    for (let c = 0; c < nC; c += step) {
      const cx = gx + c * cw + cw / 2;
      if (rotated) {
        ctx.save();
        ctx.translate(cx, y);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(fitLabel(ctx, p.cols[c] ?? "", h), 0, 0);
        ctx.restore();
      } else {
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(fitLabel(ctx, p.cols[c] ?? "", Math.max(cw - 2, 8)), cx, y);
      }
    }
  }

  if (L.cbar) drawColorbar(ctx, ink, L.cbar, scale, (c, x, y, w, h, t) => { c.fillStyle = rgbCss(color(t)); c.fillRect(x, y, w, h); }, cbarTicks, L.lineH);

  ctx.fillStyle = ink.dim;
  ctx.font = canvasFont(600, 9 * fs, "sans", ctx.canvas);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (L.xlabel && o.xlabel) ctx.fillText(fitLabel(ctx, o.xlabel, cw * nC), L.xlabel.x, L.xlabel.y);
  if (L.ylabel && o.ylabel) {
    ctx.save();
    ctx.translate(L.ylabel.x, L.ylabel.y);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(fitLabel(ctx, o.ylabel, ch * nR), 0, 0);
    ctx.restore();
  }
  if (L.note) {
    const parts: string[] = [];
    if (p.totalRows !== undefined) parts.push(`${nR} of ${p.totalRows} rows`);
    if (p.totalCols !== undefined) parts.push(`${nC} of ${p.totalCols} columns`);
    ctx.font = tickFont(fs, ctx.canvas);
    ctx.textAlign = "right";
    ctx.fillText(parts.join(", "), L.note.x, L.note.y);
  }
  return L;
}

// ─── Waffle ────────────────────────────────────────────────────────────────────

/** How many of the hundred squares each value fills, the leftovers of rounding down going to the largest remainders. A
 *  lone value from 0 to 1 is a share itself. */
function waffleSquares(values: readonly number[]): number[] {
  if (values.length === 1 && values[0] >= 0 && values[0] <= 1) return [Math.round(values[0] * 100)];
  const total = values.reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (Number.isFinite(v) && v > 0 ? (v / total) * 100 : 0));
  const floors = raw.map(Math.floor);
  let rem = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f);
  for (const { i } of order) { if (rem <= 0) break; floors[i]++; rem--; }
  return floors;
}

function drawWaffle(canvas: HTMLCanvasElement, squares: readonly number[], paint: (k: number, ink: ReturnType<typeof themeInk>) => string, strength: (k: number) => number, W: number, H: number) {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return;
  const ink = themeInk(canvas);
  const side = Math.min(W, H);
  const cell = side / 10;
  const gap = Math.max(0.75, cell * 0.12);
  const ox = (W - side) / 2;
  let k = 0;
  const put = (fill: string, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.fillRect(ox + (k % 10) * cell, (9 - Math.floor(k / 10)) * cell, cell - gap, cell - gap);
    k++;
  };
  squares.forEach((n, p) => { for (let j = 0; j < n && k < 100; j++) put(paint(p, ink), strength(p)); });
  while (k < 100) put(ink.sunken);
}

// ─── Vector field (quiver) ─────────────────────────────────────────────────────

function drawQuiver(canvas: HTMLCanvasElement, p: QuiverPayload, o: ChartOptions, W: number, H: number) {
  const color = heatColorFn({ cmap: o.cmap });
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return;
  const ink = themeInk(canvas);
  const ny = Math.min(p.u.length, p.v.length);
  const nx = Math.min(p.u[0]?.length ?? 0, p.v[0]?.length ?? 0);
  if (nx === 0 || ny === 0) return;
  const pad = 4;
  const cw = (W - 2 * pad) / nx, ch = (H - 2 * pad) / ny;

  let maxMag = 0;
  for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
    const u = p.u[iy]?.[ix], v = p.v[iy]?.[ix];
    if (u == null || v == null) continue;
    maxMag = Math.max(maxMag, Math.hypot(u, v));
  }
  if (maxMag === 0) maxMag = 1;
  const reach = Math.min(cw, ch) * 0.46;

  // The grid's first row is at the bottom, as the Surface's contour draws it (matplotlib's `contour` and `quiver`):
  // row index and a positive ΔY both run up the plot.
  for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
    const cx = pad + (ix + 0.5) * cw, cy = pad + (ny - 1 - iy + 0.5) * ch;
    const u = p.u[iy]?.[ix], v = p.v[iy]?.[ix];
    if (u == null || v == null) {
      ctx.fillStyle = ink.border;
      ctx.globalAlpha = 0.4;
      ctx.beginPath(); ctx.arc(cx, cy, 0.8, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      continue;
    }
    const mag = Math.hypot(u, v);
    const t = mag / maxMag;
    const [r, g, b] = color(t);
    const col = `rgb(${r | 0},${g | 0},${b | 0})`;
    const len = reach * (0.15 + 0.85 * t);
    const ang = Math.atan2(-v, u);
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    const hx = cx + len * cosA, hy = cy + len * sinA;
    const tx = cx - len * cosA, ty = cy - len * sinA;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(0.7, Math.min(cw, ch) * 0.07 * (0.55 + 0.45 * t));
    ctx.lineCap = "round";
    const hl = Math.min(4.5, len * 0.55);
    if (hl >= 2.2) {
      const bx = hx - hl * cosA, by = hy - hl * sinA;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(bx, by); ctx.stroke();
      const wh = hl * 0.45;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(bx - wh * sinA, by + wh * cosA);
      ctx.lineTo(bx + wh * sinA, by - wh * cosA);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    }
  }
}

// ─── Contour ───────────────────────────────────────────────────────────────────

interface ContourLayout {
  x0: number; x1: number; y0: number; y1: number;
  xmin: number; xmax: number; ymin: number; ymax: number;
}

/** The height at a data point by bilinear interpolation in its grid cell, or null outside the grid or on a hole. */
export function contourAt(p: ContourPayload, x: number, y: number): number | null {
  const find = (axis: number[], v: number) => {
    for (let i = 0; i < axis.length - 1; i++) {
      const a = axis[i], b = axis[i + 1];
      if ((v >= a && v <= b) || (v <= a && v >= b)) return { i, f: b === a ? 0 : (v - a) / (b - a) };
    }
    return null;
  };
  const cx = find(p.xs, x), cy = find(p.ys, y);
  if (!cx || !cy) return null;
  const at = (ix: number, iy: number) => { const v = p.z[iy]?.[ix]; return v != null && Number.isFinite(v) ? v : null; };
  const z00 = at(cx.i, cy.i), z10 = at(cx.i + 1, cy.i), z01 = at(cx.i, cy.i + 1), z11 = at(cx.i + 1, cy.i + 1);
  if (z00 == null || z10 == null || z01 == null || z11 == null) return null;
  const { f: u } = cx, { f: v } = cy;
  return z00 * (1 - u) * (1 - v) + z10 * u * (1 - v) + z01 * (1 - u) * v + z11 * u * v;
}

function drawContour(canvas: HTMLCanvasElement, p: ContourPayload, o: ChartOptions, W: number, H: number, fs: number): ContourLayout | null {
  const ctx = setupCanvas(canvas, W, H);
  if (!ctx) return null;
  const ink = themeInk(canvas);
  const { xs, ys, z } = p;
  const nx = xs.length, ny = ys.length;
  const fin = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
  if (nx < 2 || ny < 2) return null;
  let zmin = Infinity, zmax = -Infinity;
  for (const row of z) for (const v of row) if (fin(v)) { zmin = Math.min(zmin, v); zmax = Math.max(zmax, v); }
  if (!Number.isFinite(zmin)) return null;
  const scale = heatScale(zmin, zmax, o);
  const color = heatColorFn(o);
  const xmin = iterMin(xs), xmax = iterMax(xs);
  const ymin = iterMin(ys), ymax = iterMax(ys);

  // Gutters: y ticks and label left, x ticks and label below, the colorbar right, half a tick's text above.
  ctx.font = tickFont(fs, ctx.canvas);
  const lineH = Math.ceil(10.5 * fs);
  const xTicks = (w: number) => niceTicks(xmin, xmax, Math.max(3, Math.floor(w / (45 * fs))));
  const yTicks = (h: number) => niceTicks(ymin, ymax, Math.max(3, Math.floor(h / (30 * fs))));
  const widest = (xs: number[]) => widestOn(ctx, xs.map((v) => compactTick(v)));
  const cbarTicks = scaleTicks(scale);
  const cbarW = o.cbar === false ? 0 : 6 + 8 + 3 + widest(cbarTicks);
  const padT = Math.ceil(5 * fs);
  const padB = lineH + 3 + (o.xlabel ? lineH + 2 : 0);
  const labelW = o.ylabel ? lineH + 2 : 0;
  const padL = labelW + widest(yTicks(H - padT - padB)) + 5;
  const padR = Math.max(cbarW, widest([xmax]) / 2 + 1);
  const L: ContourLayout = { x0: padL, x1: W - padR, y0: padT, y1: H - padB, xmin, xmax, ymin, ymax };
  if (L.x1 - L.x0 < 10 || L.y1 - L.y0 < 10) return null;
  const sx = (v: number) => L.x0 + ((v - xmin) / (xmax - xmin || 1)) * (L.x1 - L.x0);
  const sy = (v: number) => L.y1 - ((v - ymin) / (ymax - ymin || 1)) * (L.y1 - L.y0);

  const SUB = 6;
  for (let iy = 0; iy < ny - 1; iy++) for (let ix = 0; ix < nx - 1; ix++) {
    const z00 = z[iy]?.[ix], z10 = z[iy]?.[ix + 1], z01 = z[iy + 1]?.[ix], z11 = z[iy + 1]?.[ix + 1];
    if (!fin(z00) || !fin(z10) || !fin(z01) || !fin(z11)) continue;
    for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
      const u0 = i / SUB, u1 = (i + 1) / SUB, v0 = j / SUB, v1 = (j + 1) / SUB;
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      const zc = z00 * (1 - um) * (1 - vm) + z10 * um * (1 - vm) + z01 * (1 - um) * vm + z11 * um * vm;
      const xa = sx(xs[ix] + (xs[ix + 1] - xs[ix]) * u0), xb = sx(xs[ix] + (xs[ix + 1] - xs[ix]) * u1);
      const ya = sy(ys[iy] + (ys[iy + 1] - ys[iy]) * v0), yb = sy(ys[iy] + (ys[iy + 1] - ys[iy]) * v1);
      ctx.fillStyle = rgbCss(color(scale.t(zc)));
      // Overdraw by half a px so the subquads butt together without seams.
      ctx.fillRect(Math.min(xa, xb) - 0.5, Math.min(ya, yb) - 0.5, Math.abs(xb - xa) + 1, Math.abs(yb - ya) + 1);
    }
  }

  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 0.8;
  const levels = Math.max(2, p.levels | 0);
  const zTop = zmax === zmin ? zmin + 1 : zmax;
  for (let li = 1; li <= levels; li++) {
    const t = zmin + ((zTop - zmin) * li) / (levels + 1);
    for (let iy = 0; iy < ny - 1; iy++) for (let ix = 0; ix < nx - 1; ix++) {
      const z00 = z[iy]?.[ix], z10 = z[iy]?.[ix + 1], z01 = z[iy + 1]?.[ix], z11 = z[iy + 1]?.[ix + 1];
      if (!fin(z00) || !fin(z10) || !fin(z01) || !fin(z11)) continue;
      // Edges in grid space: top (00→10), right (10→11), bottom (01→11), left (00→01).
      const pts: Array<[number, number]> = [];
      const cross = (a: number, b: number, ax: number, ay: number, bx: number, by: number) => {
        if ((a - t) * (b - t) < 0) {
          const f = (t - a) / (b - a);
          pts.push([ax + (bx - ax) * f, ay + (by - ay) * f]);
        }
      };
      const X0 = sx(xs[ix]), X1 = sx(xs[ix + 1]), Y0 = sy(ys[iy]), Y1 = sy(ys[iy + 1]);
      cross(z00, z10, X0, Y0, X1, Y0);
      cross(z10, z11, X1, Y0, X1, Y1);
      cross(z01, z11, X0, Y1, X1, Y1);
      cross(z00, z01, X0, Y0, X0, Y1);
      if (pts.length === 2) {
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]); ctx.stroke();
      } else if (pts.length === 4) {
        const zc = (z00 + z10 + z01 + z11) / 4;
        const pairs = zc > t ? [[0, 1], [2, 3]] : [[0, 3], [1, 2]];
        for (const [a, b] of pairs) {
          ctx.beginPath(); ctx.moveTo(pts[a][0], pts[a][1]); ctx.lineTo(pts[b][0], pts[b][1]); ctx.stroke();
        }
      }
    }
  }

  // Axes: a hairline frame, outward ticks at round numbers.
  ctx.strokeStyle = ink.border;
  ctx.lineWidth = 0.5;
  ctx.strokeRect(L.x0, L.y0, L.x1 - L.x0, L.y1 - L.y0);
  ctx.font = tickFont(fs, ctx.canvas);
  ctx.fillStyle = ink.dim;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const v of xTicks(L.x1 - L.x0)) {
    const x = sx(v);
    ctx.beginPath(); ctx.moveTo(x, L.y1); ctx.lineTo(x, L.y1 + 3); ctx.stroke();
    ctx.fillText(compactTick(v), x, L.y1 + 3);
  }
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const v of yTicks(L.y1 - L.y0)) {
    const y = sy(v);
    ctx.beginPath(); ctx.moveTo(L.x0 - 3, y); ctx.lineTo(L.x0, y); ctx.stroke();
    ctx.fillText(compactTick(v), L.x0 - 4, y);
  }
  if (o.cbar !== false) {
    drawColorbar(ctx, ink, { x: L.x1 + 6, y: L.y0, w: 8, h: L.y1 - L.y0, textX: L.x1 + 6 + 8 + 3 }, scale,
      (c, x, y, w, h, t) => { c.fillStyle = rgbCss(color(t)); c.fillRect(x, y, w, h); }, cbarTicks, lineH);
  }
  ctx.fillStyle = ink.dim;
  ctx.font = canvasFont(600, 9 * fs, "sans", ctx.canvas);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (o.xlabel) ctx.fillText(fitLabel(ctx, o.xlabel, L.x1 - L.x0), (L.x0 + L.x1) / 2, H - (lineH + 2) / 2);
  if (o.ylabel) {
    ctx.save();
    ctx.translate(lineH / 2, (L.y0 + L.y1) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(fitLabel(ctx, o.ylabel, L.y1 - L.y0), 0, 0);
    ctx.restore();
  }
  return L;
}

// ─── React wrappers ────────────────────────────────────────────────────────────

function useThemedCanvas(draw: (canvas: HTMLCanvasElement) => void) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const faces = useAppFaces();
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { if (faces && ref.current) { draw(ref.current); canvasDrawn(ref.current); } });
  return ref;
}

const Empty = () => <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;

export function WaterfallView({ payload, width, height, fscale = 1 }: { payload: WaterfallPayload; width: number; height: number; fscale?: number }) {
  const ref = useThemedCanvas((c) => drawWaterfall(c, payload, width, height, fscale));
  if (payload.values.length === 0) return <Empty />;
  return <canvas ref={ref} style={{ width, height, display: "block" }} />;
}

export function CandleView({ payload, width, height, fscale = 1 }: { payload: CandlePayload; width: number; height: number; fscale?: number }) {
  const ref = useThemedCanvas((c) => drawCandle(c, payload, width, height, fscale));
  if (payload.close.length === 0) return <Empty />;
  return <canvas ref={ref} style={{ width, height, display: "block" }} />;
}

export function BoxplotView({ payload, width, height, fscale = 1 }: { payload: BoxplotPayload; width: number; height: number; fscale?: number }) {
  const ref = useThemedCanvas((c) => drawBoxplot(c, payload, width, height, fscale));
  if (payload.boxes.length === 0) return <Empty />;
  return <canvas ref={ref} style={{ width, height, display: "block" }} />;
}

/** A canvas that redraws only when `deps` change, keeping the layout it drew for hit tests: hovering re-renders the
 *  view, and a big grid is too costly to repaint per move. The draw lands after the first render, so a pointer handler
 *  reads `layout.current` when it fires, never a copy taken while rendering. */
function useHoverCanvas<L>(draw: (c: HTMLCanvasElement) => L | null, deps: unknown[]) {
  const theme = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const faces = useAppFaces();
  const ref = useRef<HTMLCanvasElement>(null);
  const layout = useRef<L | null>(null);
  useLayoutEffect(() => {
    if (faces && ref.current) { layout.current = draw(ref.current); canvasDrawn(ref.current); }
  }, [...deps, theme, faces]);
  return [ref, layout] as const;
}

type Hover = { x: number; y: number; cell?: { left: number; top: number; width: number; height: number }; label: string; value: number | undefined };

/** The canvas plus the hovered cell's outline and its readout, flipped away from the nearer edges. */
function HoverFrame({ width, height, canvasRef, onMove, hover }: {
  width: number; height: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onMove: (x: number, y: number) => void;
  hover: Hover | null;
}) {
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onMove(((e.clientX - box.left) * width) / (box.width || width), ((e.clientY - box.top) * height) / (box.height || height));
  };
  return (
    <div style={{ position: "relative", width, height }}>
      <canvas ref={canvasRef} style={{ width, height, display: "block" }} onPointerMove={move} onPointerLeave={() => onMove(-1, -1)} />
      {hover && (
        <>
          {hover.cell && <div style={{ position: "absolute", pointerEvents: "none", boxSizing: "border-box", ...hover.cell, outline: "1.5px solid var(--text)", outlineOffset: -0.75 }} />}
          <div style={{
            position: "absolute", pointerEvents: "none", whiteSpace: "nowrap", zIndex: 1,
            fontSize: 11, padding: "2px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)",
            ...(hover.x > width / 2 ? { right: width - hover.x + 10 } : { left: hover.x + 10 }),
            ...(hover.y > height / 2 ? { bottom: height - hover.y + 10 } : { top: hover.y + 10 }),
          }}>
            <span style={{ color: "var(--text-dim)" }}>{hover.label}</span>
            {"  "}
            {hover.value == null ? "—" : formatScalar(hover.value)}
          </div>
        </>
      )}
    </div>
  );
}

type CalViewProps = { payload: CalHeatPayload; options: ChartOptions; width: number; height: number; fscale?: number };

export function CalHeatView(props: CalViewProps) {
  const period = props.payload.period;
  return period && period !== "day" ? <CalPeriodView {...props} period={period} /> : <CalDayView {...props} />;
}

function CalPeriodView({ payload, options, width, height, fscale = 1, period }: CalViewProps & { period: CalPeriod }) {
  const [ref, layout] = useHoverCanvas((c) => drawCalPeriod(c, payload, period, options, width, height, fscale), [payload, period, JSON.stringify(options), width, height, fscale]);
  const [hover, setHover] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  if (payload.days.length === 0) return <Empty />;
  const P = layout.current;
  const start = hover && P ? P.g.start(hover.r, hover.c) : null;
  return (
    <HoverFrame width={width} height={height} canvasRef={ref}
      onMove={(x, y) => {
        const P = layout.current;
        const cell = P ? heatCellAt(P.L, x, y) : null;
        setHover(cell && P!.g.start(cell.r, cell.c) !== null ? { ...cell, x, y } : null);
      }}
      hover={hover && P && start !== null ? {
        x: hover.x, y: hover.y,
        cell: { left: P.L.gx + hover.c * P.L.cw, top: P.L.gy + hover.r * P.L.ch, width: P.L.cw - P.L.gap, height: P.L.ch - P.L.gap },
        label: periodLabel(period, start),
        value: P.g.byStart.get(start),
      } : null}
    />
  );
}

function CalDayView({ payload, options, width, height, fscale = 1 }: CalViewProps) {
  const [ref, layout] = useHoverCanvas((c) => drawCalHeat(c, payload, options, width, height, fscale), [payload, JSON.stringify(options), width, height, fscale]);
  const [hover, setHover] = useState<{ day: number; x: number; y: number } | null>(null);
  if (payload.days.length === 0) return <Empty />;
  const L = layout.current;
  return (
    <HoverFrame width={width} height={height} canvasRef={ref}
      onMove={(x, y) => { const L = layout.current; const day = L ? calDayAt(L, x, y) : null; setHover(day === null ? null : { day, x, y }); }}
      hover={hover && L ? {
        x: hover.x, y: hover.y,
        cell: { ...(({ x, y }) => ({ left: x, top: y }))(calCellXY(L, Math.floor((hover.day - L.gridStart) / 7), (hover.day - L.gridStart) % 7)), width: L.cell - L.gap, height: L.cell - L.gap },
        label: formatDateSerial(hover.day, DEFAULT_DATE_FORMAT),
        value: L.byDay.get(hover.day),
      } : null}
    />
  );
}

export function HeatmapView({ payload, options, width, height, fscale = 1 }: { payload: HeatmapPayload; options: ChartOptions; width: number; height: number; fscale?: number }) {
  const [ref, layout] = useHoverCanvas((c) => drawHeatmap(c, payload, options, width, height, fscale), [payload, JSON.stringify(options), width, height, fscale]);
  const [hover, setHover] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const empty = payload.z.length === 0 || payload.cols.length === 0 || !payload.z.some((r) => r.some((v) => v != null));
  if (empty) return <Empty />;
  const L = layout.current;
  return (
    <HoverFrame width={width} height={height} canvasRef={ref}
      onMove={(x, y) => { const L = layout.current; const cell = L ? heatCellAt(L, x, y) : null; setHover(cell ? { ...cell, x, y } : null); }}
      hover={hover && L ? {
        x: hover.x, y: hover.y,
        cell: { left: L.gx + hover.c * L.cw, top: heatRowY(L, hover.r), width: L.cw, height: L.ch },
        label: `${payload.rows[hover.r]} · ${payload.cols[hover.c]}`,
        value: payload.z[hover.r]?.[hover.c] ?? undefined,
      } : null}
    />
  );
}

export function WaffleView({ payload, options, width: figW, height, colors, fscale = 1, onExpand, onDrill }: { payload: ProportionPayload; options: ChartOptions; width: number; height: number; colors: string[]; fscale?: number; onExpand?: OnExpand; onDrill?: OnDrill }) {
  const { axis } = useChartColors();
  const lone = payload.values.length === 1;
  const nameOf = (i: number) => payload.names[i] || `#${i + 1}`;
  const all = payload.values.map((v, i) => ({ i, v: Number.isFinite(v) && v > 0 ? v : 0 })).filter((d) => lone || d.v > 0);
  const total = all.reduce((sum, d) => sum + d.v, 0);
  const { drawn, combined } = lone ? { drawn: all, combined: 0 } : combineSmall(all, smallSquare, compactTick);
  const combinedPanel = useCombinedPanel({ total, nameOf, text: formatScalar, onDrill });
  const squares = waffleSquares(lone ? drawn.map((d) => d.v) : drawnSizes(drawn, LEAST_SQUARE));
  // One share fills in the accent and needs no names; several are told apart by theirs.
  const named = lone ? [] : drawn.flatMap((d, k) => (isCombined(d) || payload.names[d.i] ? [{ name: pieceName(d, nameOf), k }] : []));
  const colorOf = combinedColor(drawn, colors);
  const color = (k: number) => (isCombined(drawn[k]) ? combinedFill(colorOf(drawn[k])) : colors[drawn[k].i % colors.length]);
  const side = legendSide(options.legend_pos, named.map((n) => n.name), figW, fscale, { rows: asideRows(height) });
  const inRow = rowInsets(side);
  const rows = named.length && !side.aside ? legendRows(named.map((n) => n.name), figW - inRow.insetLeft - inRow.insetRight, fscale, legendCap(figW, height)) : 0;
  const h = height - rows * LEGEND_ROW_H - (rows ? LEGEND_GAP : 0);
  const width = side.aside ? Math.min(h, figW - side.width - LEGEND_GAP) : figW;
  const ref = useThemedCanvas((c) => drawWaffle(c, squares, (k, ink) => (lone ? ink.accent : isCombined(drawn[k]) ? colorOf(drawn[k]) ?? ink.dim : color(k)), (k) => (isCombined(drawn[k]) && !colorOf(drawn[k]) ? COMBINED_SHADE : 1), width, h));
  if (payload.values.length === 0) return <Empty />;
  /** The piece whose square is under the pointer. */
  const at = (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - box.left) * (width / box.width), py = (e.clientY - box.top) * (h / box.height);
    const side = Math.min(width, h), col = Math.floor((px - (width - side) / 2) / (side / 10)), row = 9 - Math.floor(py / (side / 10));
    if (col < 0 || col > 9 || row < 0 || row > 9) return undefined;
    let k = row * 10 + col;
    return drawn.find((_, p) => (k -= squares[p]) < 0);
  };
  return (
    <div style={{ width: figW, height, position: "relative" }}>
      <LegendAround side={side} legend={named.length > 0 && <SeriesLegend series={named} paint={(j) => color(named[j].k)} fs={fscale} color={axis} width={figW} {...inRow} rows={rows} aside={side.aside ? { width: side.width, corner: side.corner, height } : undefined} />} plot={width}>
      <canvas ref={ref} className="nodrag" style={{ width, height: h, display: "block" }}
        onMouseMove={(e) => {
          const d = at(e);
          e.currentTarget.style.cursor = d && isCombined(d) ? "pointer" : "";
          e.currentTarget.title = !d ? "" : lone ? shareText(d.v) : `${pieceName(d, nameOf)}: ${formatScalar(d.v)}, ${shareText(d.v / total)}`;
        }}
        onClick={(e) => { const d = at(e); if (d && isCombined(d)) { e.stopPropagation(); combinedPanel.press(e, d); } }} />
      </LegendAround>
      <FigureMore n={combined} fs={fscale} top={0} title="Show every value" onExpand={onExpand}
        items={() => partsBySize(drawn).map((d) => ({ name: nameOf(d.i), value: formatScalar(d.v), color: isCombined(d.piece) ? combinedFill(colorOf(d.piece)) : colors[d.i % colors.length] }))} />
      {combinedPanel.panel}
    </div>
  );
}

export function QuiverView({ payload, options, width, height }: { payload: QuiverPayload; options: ChartOptions; width: number; height: number }) {
  const ref = useThemedCanvas((c) => drawQuiver(c, payload, options, width, height));
  const ny = Math.min(payload.u.length, payload.v.length);
  const nx = Math.min(payload.u[0]?.length ?? 0, payload.v[0]?.length ?? 0);
  if (nx === 0 || ny === 0) return <Empty />;
  return <canvas ref={ref} style={{ width, height, display: "block" }} />;
}

export function ContourView({ payload, options, width, height, fscale = 1 }: { payload: ContourPayload; options: ChartOptions; width: number; height: number; fscale?: number }) {
  const [ref, layout] = useHoverCanvas((c) => drawContour(c, payload, options, width, height, fscale), [payload, JSON.stringify(options), width, height, fscale]);
  const [hover, setHover] = useState<{ px: number; py: number; x: number; y: number } | null>(null);
  const empty = payload.xs.length < 2 || payload.ys.length < 2 || !payload.z.some((r) => r.some((v) => v != null && Number.isFinite(v)));
  if (empty) return <Empty />;
  return (
    <HoverFrame width={width} height={height} canvasRef={ref}
      onMove={(px, py) => {
        const L = layout.current;
        if (!L || px < L.x0 || px > L.x1 || py < L.y0 || py > L.y1) { setHover(null); return; }
        setHover({ px, py, x: L.xmin + ((px - L.x0) / (L.x1 - L.x0)) * (L.xmax - L.xmin), y: L.ymax - ((py - L.y0) / (L.y1 - L.y0)) * (L.ymax - L.ymin) });
      }}
      hover={hover ? {
        x: hover.px, y: hover.py,
        label: `x ${compactTick(hover.x)}, y ${compactTick(hover.y)}`,
        value: contourAt(payload, hover.x, hover.y) ?? undefined,
      } : null}
    />
  );
}

