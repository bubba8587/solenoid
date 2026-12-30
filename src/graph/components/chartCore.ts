// [[C100]] chartIsAValue, [[B2]] webTryDesktopFull
// Must stay recharts-free: a helper imported from here must not drag recharts into the main bundle.
import { legendFit, type EntrySize } from "./figureRoom";
import { themeColor } from "./themeColor";
import { useContext, useState, useSyncExternalStore } from "react";
import { FigureScope, SERIES_SLOTS } from "./seriesColors";
import { appThemeStore } from "../appTheme";
import { resolveColor } from "../palette";
import { dateTrunc, dateFromParts } from "../nodes/dateOps";
import { serialToJsDate } from "../nodes/dateSerial";
import type { ChartValue } from "../chartValue";
import { unitById } from "../formatAnnotationStore";
import { cellUnitAnnotation } from "../unitColumn";

export type ChartShape =
  | "line" | "area" | "bar" | "column"       // cartesian (axes-aware)
  | "pie" | "radar" | "radialbar" | "funnel"; // categorical / polar


/** The text scale the figure's scope sets (`--chart-font-scale`), 1 outside one. */
export function useFigureFontScale(): number {
  const scope = useContext(FigureScope);
  if (!scope) return 1;
  const n = parseFloat(getComputedStyle(scope).getPropertyValue("--chart-font-scale"));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function useChartColors() {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const figure = useContext(FigureScope);
  const scope = figure ?? document.documentElement;
  const get = (name: string, fallback: string) => themeColor(name, fallback, scope);
  return {
    grid: get("--border-strong", "#3a3a3a"),
    axis: get("--text-dim", "#888"),
    track: get("--gauge-track", "#4d5157"),
    // One series is the first series: a scope's `--chart-1` colors it too.
    viz: (figure ? themeColor("--chart-1", "", figure) : "") || resolveColor("gold"),
  };
}

/** The series colors with the error color (vermilion, `--sol-error`) and the neutral gray left out: for marks that each
 *  stand for one thing beside many, where a red one would read as a fault and a gray one as nothing (Describe's tiles). */
export function useDataColors(): string[] {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  return SERIES_SLOTS.filter((slot) => slot !== "vermilion" && slot !== "gray").map((slot) => resolveColor(slot));
}

/** The color of a Conditional Regions label at `i`, the categorical palette in turn. */
export function regionLabelColor(colors: readonly string[], i: number): string {
  return colors[i % colors.length];
}

type SeriesSpotlight = { index: number; name: string } | null;

/** The series a legend spotlight picks out now: the picked slot while it still holds the picked name, else the one
 *  series still wearing that name, else none. */
export function spotlightIndex(focus: SeriesSpotlight, names: readonly string[]): number | null {
  if (!focus) return null;
  if (names[focus.index] === focus.name) return focus.index;
  const at = names.indexOf(focus.name);
  return at >= 0 && names.lastIndexOf(focus.name) === at ? at : null;
}

/** A legend click spotlights a series (a second click clears it); `dim(j)` is series j's opacity. */
export function useSeriesSpotlight(names: readonly string[]) {
  const [focus, setFocus] = useState<SeriesSpotlight>(null);
  const on = spotlightIndex(focus, names);
  return {
    on,
    dim: (j: number) => (on !== null && on !== j ? 0.18 : 1),
    pick: (j: number) => setFocus(on === j ? null : { index: j, name: names[j] ?? "" }),
  };
}

export function axisTick(n: number): string {
  if (!Number.isFinite(n)) return "";
  return String(Number(n.toPrecision(10)));
}

const sig3 = (n: number): string => String(Number(n.toPrecision(3)));

/** A value-axis tick: three significant figures, with K, M, B, T above a thousand. It rounds before it picks the
 *  unit, so 999,999 reads 1M, not 1000K. */
/** The app's own face, the first family of `--font-sans` or `--font-mono`: a canvas names only it, so no other face can stand in. */
function appFamily(face: "sans" | "mono", within: unknown = document.documentElement): string {
  const el = within instanceof Element ? within : document.documentElement;
  return getComputedStyle(el).getPropertyValue(face === "mono" ? "--font-mono" : "--font-sans").split(",")[0].trim();
}

/** A canvas font in the face its canvas sits under (`within`: the canvas, so a page's `--font-sans` reaches it), since a
 *  canvas can't read a CSS variable itself. */
export function canvasFont(weight: number, px: number, face: "sans" | "mono" = "sans", within?: unknown): string {
  return `${weight} ${px}px ${appFamily(face, within)}`;
}

// A canvas paints its text once, in whatever face is loaded at that moment, and the bundled faces load
// asynchronously; so the canvas figures wait for both faces, the Latin and Latin Extended glyphs included.
const FACE_SAMPLE = "0123456789 AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvWwXxYyZz .,:;%+-·…éüñçłő";
let facesReady = false;
const faceSubs = new Set<() => void>();
function subscribeFaces(cb: () => void) {
  faceSubs.add(cb);
  if (!facesReady && faceSubs.size === 1) {
    void Promise.all((["sans", "mono"] as const).map((f) => document.fonts.load(canvasFont(500, 12, f), FACE_SAMPLE)))
      .finally(() => { facesReady = true; faceSubs.forEach((f) => f()); });
  }
  return () => { faceSubs.delete(cb); };
}
/** False until the app's faces are loaded; a canvas figure paints only once it is true. */
export function useAppFaces(): boolean {
  return useSyncExternalStore(subscribeFaces, () => facesReady);
}

/** A tick in three figures with a K/M/B/T unit. Given about the axis's tick `step`, when three figures can't tell
 *  neighbours apart it writes the tick in full, to two places past the step's (100000, 100250 → 100K, 100.25K). */
export function compactTick(n: number, step?: number): string {
  if (!Number.isFinite(n)) return "";
  const r = Number(n.toPrecision(3));
  const a = Math.abs(r);
  const unit = a >= 1e12 ? 1e12 : a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : a >= 1e3 ? 1e3 : 1;
  const suffix = unit === 1e12 ? "T" : unit === 1e9 ? "B" : unit === 1e6 ? "M" : unit === 1e3 ? "K" : "";
  if (step && step > 0 && Number.isFinite(step) && n !== 0 && step < 10 ** (Math.floor(Math.log10(Math.abs(n))) - 2)) {
    const places = (x: number, cap: number) => {
      let d = 0;
      while (d < cap && Math.abs(Math.round(x * 10 ** d) - x * 10 ** d) > 1e-6) d++;
      return d;
    };
    return `${Number((n / unit).toFixed(places(n / unit, places(step / unit, 12) + 2)))}${suffix}`;
  }
  return `${sig3(r / unit)}${suffix}`;
}

/** One value axis's tick formatter: `compactTick` at the step of the axis's ticks, or of round ticks over the
 *  values' own range when the axis picks its ticks itself. */
/** A tick wearing the unit its values share (`$15M`, `-$5M`, `40 km`): a prefix unit inside the minus, any other after. */
export function tickWithUnit(tick: string, unit: string | undefined): string {
  const u = cellUnitAnnotation(unit);
  if (u.unit === "none" || tick === "") return tick;
  if (u.unit === "custom") return `${tick}${u.customUnit ?? ""}`;
  const a = unitById(u.unit);
  if (!a.prefix) return `${tick}${a.label}`;
  return tick.startsWith("-") ? `-${a.label}${tick.slice(1)}` : `${a.label}${tick}`;
}

/** The unit a value axis's ticks wear: a prefix unit (a currency's sign, `$15M`) only. Any other unit is left off
 *  the axis rather than repeated down it. */
export function tickUnit(unit: string | undefined): string | undefined {
  const u = cellUnitAnnotation(unit);
  return u.unit !== "none" && u.unit !== "custom" && unitById(u.unit).prefix ? unit : undefined;
}

/** `unit` is the display id the values share (the chart's `unit`), written on every tick. `axisFormat` applies
 *  sensible shared column formats (currently `"percent"`). */
export function valueTickFormat(
  values: Iterable<unknown>,
  ticks?: readonly number[],
  unit?: string,
  axisFormat?: "percent",
): (n: number) => string {
  let step = Infinity;
  if (ticks && ticks.length > 1) for (let i = 1; i < ticks.length; i++) step = Math.min(step, Math.abs(ticks[i] - ticks[i - 1]) || Infinity);
  else {
    let lo = Infinity, hi = -Infinity;
    for (const v of values) if (typeof v === "number" && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const t = hi > lo ? niceTicks(lo, hi, 5) : [];
    if (t.length > 1) step = t[1] - t[0];
  }
  const s = Number.isFinite(step) ? step : undefined;
  if (!unit && axisFormat === "percent") {
    return (n: number) => `${compactTick(n * 100, s !== undefined ? s * 100 : undefined)}%`;
  }
  return (n: number) => tickWithUnit(compactTick(n, s), unit);
}

/** Ticks on a date axis from serial `lo` to `hi`, about `count` of them, on the calendar boundaries DATETRUNC uses:
 *  the first of January every 1, 2, 5, 10, 20 or 50 years across three years or more, else the first of a month every
 *  1, 2, 3 or 6 months. `byYear` tells the caller to label them with the year alone. */
export function dateTicks(lo: number, hi: number, count: number): { ticks: number[]; byYear: boolean } {
  if (!(hi > lo)) return { ticks: [lo], byYear: false };
  const want = Math.max(2, count);
  const years = (hi - lo) / 365.25;
  const byYear = years >= 3;
  const steps = byYear ? [1, 2, 5, 10, 20, 50] : [1, 2, 3, 6];
  const span = byYear ? years : years * 12;
  const step = steps.find((s) => span / s <= want) ?? steps[steps.length - 1];
  const first = serialToJsDate(dateTrunc(lo, byYear ? "year" : "month", true));
  let y = first.getUTCFullYear(), m = first.getUTCMonth();
  // Align to the step so ticks land on round years (2020, 2025) or quarter and half-year starts.
  if (byYear) y = Math.ceil(y / step) * step;
  else { const k = Math.ceil((y * 12 + m) / step) * step; y = Math.floor(k / 12); m = k % 12; }
  const ticks: number[] = [];
  for (;;) {
    const t = dateFromParts(y, m + 1, 1);
    if (typeof t !== "number" || t > hi) break;
    ticks.push(t);
    if (byYear) y += step; else { m += step; y += Math.floor(m / 12); m %= 12; }
  }
  return { ticks, byYear };
}

/** What a series legend's entry takes at type scale `fs`: an 8 px swatch, a 4 px gap and its text, entries 10 px apart. */
export const seriesEntry = (fs: number): EntrySize => ({ char: 5.4 * fs, pad: 12, gap: 10 });

/** How many rows a series legend takes across `width` px, at most `maxRows`; the entries past them sit behind its button. */
export function legendRows(names: readonly string[], width: number, fs: number, maxRows = Infinity): number {
  return legendFit(names, width, seriesEntry(fs), maxRows).rows;
}

/** Log-axis ticks inside [lo, hi] (both above zero): 1, 2 and 5 of each decade, or only the 1s past four decades. */
export function logTicks(lo: number, hi: number): number[] {
  if (!(lo > 0) || !(hi >= lo)) return [];
  const steps = Math.log10(hi / lo) > 4 ? [1] : [1, 2, 5];
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++)
    for (const m of steps) { const v = Number((m * 10 ** e).toPrecision(12)); if (v >= lo && v <= hi) out.push(v); }
  return out;
}

/** Round-number ticks inside [lo, hi], about `count` of them. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const raw = (hi - lo) / count;
  if (!(raw > 0) || !Number.isFinite(raw)) return [lo];
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** Ticks for an axis whose two ends are given: the round step that lands on both ends and splits the span nearest to
 *  four ways, so the ticks take in zero wherever the span crosses it; with no such step, the round values inside. */
export function endTicks(lo: number, hi: number): number[] {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return [lo];
  const whole = (x: number) => Math.abs(x - Math.round(x)) < 1e-6;
  const top = 10 ** Math.floor(Math.log10(span));
  let best = 0;
  for (const mag of [top, top / 10]) for (const m of [5, 2.5, 2, 1]) {
    const step = m * mag, parts = span / step;
    if (parts < 2 || parts > 8 || !whole(lo / step) || !whole(hi / step)) continue;
    if (!best || Math.abs(parts - 4) < Math.abs(span / best - 4)) best = step;
  }
  if (!best) return niceTicks(lo, hi, 5);
  return Array.from({ length: Math.round(span / best) + 1 }, (_, i) => Number((lo + i * best).toPrecision(12)));
}

/** The ticks a `px`-tall axis has room for: all of them, or every k-th counted from zero, so zero is one that stays.
 *  Recharts drops labels nearer than about 17 px by its own count, which can lose the zero. */
export function fitTicks(ticks: readonly number[] | undefined, px: number, fs: number): number[] | undefined {
  if (!ticks || ticks.length < 3) return ticks?.slice();
  const step = ticks[1] - ticks[0];
  const k = Math.max(1, Math.ceil(((ticks.length - 1) * 18 * fs) / Math.max(1, px)));
  return ticks.filter((t) => Math.round(t / step) % k === 0);
}

/** A range rounded out to the round step `niceTicks` would draw it at, so a pinned axis ends on a tick of its own
 *  (63.8K pinned reads 80K, not an odd top label). */
export function niceBounds(lo: number, hi: number, count = 5): [number, number] {
  const raw = (hi - lo) / count;
  if (!(raw > 0) || !Number.isFinite(raw)) return [lo, hi];
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  return [Number((Math.floor(lo / step + 1e-9) * step).toPrecision(12)), Number((Math.ceil(hi / step - 1e-9) * step).toPrecision(12))];
}

/** The right margin a plot needs so the x label centered on its right edge isn't cut off: half that label's width (at
 *  the axes' 9px type, 5.8px a character as `valueAxisWidth` reads it), never under the usual 8. */
export function edgeRoom(lastLabel: string, fs: number, base = 8): number {
  return Math.max(base, Math.ceil((lastLabel.length * 5.8 * fs) / 2) + 2);
}

/** A category x axis's interval: every label when they fit side by side across `plotW`, else every k-th, the first
 *  kept (a tick forced at every point ran five-digit labels into each other). */
export function categoryInterval(labels: readonly string[], plotW: number, fs: number): number {
  const widest = Math.max(1, ...labels.map((l) => l.length)) * 5.8 * fs + 6;
  const per = plotW / Math.max(1, labels.length);
  return per >= widest ? 0 : Math.ceil(widest / per) - 1;
}

/** A value axis's gutter in px: its widest tick at 5.8 · fs a character (never under three) as the axis writes it, plus
 *  recharts' 8 px of tick spacing and 14 for an axis title. */
export function valueAxisWidth(ticks: Iterable<number>, fs: number, titled = false, fmt: (n: number) => string = compactTick): number {
  let widest = 3;
  for (const t of ticks) widest = Math.max(widest, fmt(t).length);
  return Math.ceil(widest * 5.8 * fs + 8) + (titled ? 14 : 0);
}

/** A category axis's labels turned by `angle` degrees: the axis height their slant needs, at most `maxH`; the most
 *  characters that height holds, a longer label ending in an ellipsis; the `interval` that keeps slanted neighbors
 *  apart; and how far the longest one reaches sideways. */
export function slantedLabels(labels: readonly string[], angle: number, plotW: number, fs: number, maxH: number): { height: number; chars: number; interval: number; reach: number } {
  const rad = (Math.abs(angle) * Math.PI) / 180;
  const sin = Math.sin(rad), cos = Math.cos(rad);
  const longest = labels.reduce((m, l) => Math.max(m, l.length), 1);
  const CH = 5.4 * fs, line = 11 * fs;
  const rest = line * cos + 10;
  const height = Math.min(maxH, longest * CH * sin + rest);
  const chars = sin > 0.05 ? Math.max(3, Math.min(longest, Math.floor((height - rest) / (CH * sin) + 1e-6))) : longest;
  const per = plotW / Math.max(1, labels.length);
  const need = Math.min(line / Math.max(sin, 0.01), chars * CH * cos + 6);
  return { height: Math.ceil(height), chars, interval: per >= need ? 0 : Math.ceil(need / per) - 1, reach: Math.ceil(chars * CH * cos) };
}

/** A string cut to `chars` characters, the last an ellipsis. */
export function clipText(s: string, chars: number): string {
  return s.length > chars ? `${s.slice(0, Math.max(1, chars - 1))}…` : s;
}

/** A horizontal Bar's category gutter in px: its widest tick at 5.2 · fs a character plus 12, at least 18, at most a
 *  third of the width, and at least 32 under an axis title. */
export function categoryAxisWidth(ticks: Iterable<string>, width: number, fs: number, titled = false): number {
  let longest = 0;
  for (const t of ticks) longest = Math.max(longest, t.length);
  const w = Math.min(Math.round(width / 3), Math.max(18, 12 + Math.ceil(longest * 5.2 * fs)));
  return titled ? Math.max(32, w) : w;
}

/**
 * A line's points thinned to each of `buckets` index spans' lowest and highest point, kept in index order, so a
 * series far denser than its pixels draws the same envelope (every spike included) from 2 × `buckets` points.
 * Every span gives exactly two (a flat span repeats its point), since a category axis spaces points by count.
 * Up to `dense` points a span draw as they are.
 */
export function minMaxDecimate<P extends { v: number }>(series: P[], buckets: number, dense = 4): P[] {
  const n = series.length;
  if (buckets < 1 || n <= buckets * dense) return series;
  const out: P[] = [];
  for (let b = 0; b < buckets; b++) {
    const lo = Math.floor((b * n) / buckets), hi = Math.floor(((b + 1) * n) / buckets);
    let min = lo, max = lo;
    for (let k = lo + 1; k < hi; k++) {
      if (series[k].v < series[min].v) min = k;
      if (series[k].v > series[max].v) max = k;
    }
    if (min <= max) out.push(series[min], series[max]);
    else out.push(series[max], series[min]);
  }
  return out;
}

/**
 * The rows of several index-aligned series that keep each one's envelope on `buckets` spans: every span gives each
 * series' lowest and highest row, topped up to two distinct rows per series, so every span gives the same count of
 * distinct rows and a category axis keeps its spacing. A span
 * where a series is blank gives a blank row for it, so a gap wider than a pixel stays a gap. Null when the series are
 * not dense enough to thin: up to `dense` rows a series in each span.
 */
export function envelopeRows(series: readonly (readonly (number | null)[])[], n: number, buckets: number, dense = 4): number[] | null {
  const k = series.length;
  if (buckets < 1 || k === 0 || n <= buckets * k * dense) return null;
  const out: number[] = [];
  const picks: number[] = [];
  for (let b = 0; b < buckets; b++) {
    const lo = Math.floor((b * n) / buckets), hi = Math.floor(((b + 1) * n) / buckets);
    picks.length = 0;
    for (const vals of series) {
      let min = -1, max = -1;
      for (let r = lo; r < hi; r++) {
        const v = vals[r];
        if (v == null) continue;
        if (min < 0 || v < (vals[min] as number)) min = r;
        if (max < 0 || v > (vals[max] as number)) max = r;
      }
      if (min < 0) picks.push(lo, lo);
      else picks.push(min, max);
    }
    // Distinct rows, topped up from the span's start where series share a pick, so no category repeats.
    const set = new Set(picks);
    for (let r = lo; set.size < picks.length && r < hi; r++) set.add(r);
    for (const r of [...set].sort((a, b2) => a - b2)) out.push(r);
  }
  return out;
}

/** The narrowest a bar is drawn, its share of the gap included: any thinner and it can't be told from its neighbors. */
const BAR_PX = 2;
/** The same for a radar's spokes at the rim, a radial bar's ring and a funnel's stage; a pie's slice by its rim. */
const SPOKE_PX = 4, RING_PX = 4, STAGE_PX = 12, SLICE_PX = 2;

/** Whether `rows` rows of `beside` bars each fit `room` px at a readable width. */
export const barsFit = (rows: number, room: number, beside = 1): boolean => rows * beside * BAR_PX <= room;

/** One series' bars at no less than `px` each: past that, each span keeps its lowest and highest. Each bar is its own
 *  element, so thousands would freeze the page besides. */
export function thinBars<P extends { v: number }>(series: P[], room: number, px = BAR_PX): P[] {
  return minMaxDecimate(series, Math.max(1, Math.floor(room / px / 2)), 2);
}

/** The rows of a chart of several series' bars, `beside` one another in each row (1 for a pile), that keep each of
 *  `tracks`' envelope once the bars would be too narrow; null while they fit. */
export function barRows(tracks: readonly (readonly (number | null)[])[], n: number, room: number, beside: number): number[] | null {
  if (barsFit(n, room, beside)) return null;
  return envelopeRows(tracks, n, Math.max(1, Math.floor(room / (beside * BAR_PX) / (2 * tracks.length))), 2);
}

/** The px a radar `radius` across its spokes' ends has for them, as `barRows` counts room. */
export const spokeRoom = (radius: number): number => (2 * Math.PI * radius * BAR_PX) / SPOKE_PX;
/** The rings a radial bar `radius` px out holds between its hole and its rim, and the stages a funnel this tall does. */
export const ringsFit = (radius: number): number => Math.max(1, Math.floor((radius * 0.74) / RING_PX));
export const stagesFit = (height: number): number => Math.max(1, Math.floor(height / STAGE_PX));

/** A pie's slices at `radius`: those too thin to see are one last slice, `i` -1, when there are two or more of them. */
export function pieSlices(slices: { i: number; v: number }[], radius: number): { slices: { i: number; v: number }[]; merged: number } {
  const total = slices.reduce((sum, d) => sum + d.v, 0);
  const thin = (d: { v: number }) => (d.v / total) * 2 * Math.PI * radius < SLICE_PX;
  const small = slices.filter(thin);
  if (small.length < 2) return { slices, merged: 0 };
  return { slices: [...slices.filter((d) => !thin(d)), { i: -1, v: small.reduce((sum, d) => sum + d.v, 0) }], merged: small.length };
}

const FACET_GAP = 10;
/** The smallest panel that still shows a plot under its title. */
const FACET_MIN_W = 60;
const FACET_MIN_H = 80;
const FACET_MORE_H = 14;

/** A facet figure's grid in a `width` by `height` box: `wrap` panels to a row, or as near square as fits, each panel at
 *  least big enough to read, and the count that has room; past it a line names how many more there are. */
export function facetGrid(panels: number, width: number, height: number, wrap?: number): { cols: number; shown: number; panelW: number; panelH: number } {
  const fit = (room: number, min: number) => Math.max(1, Math.floor((room + FACET_GAP) / (min + FACET_GAP)));
  const cols = Math.min(panels, wrap ?? Math.ceil(Math.sqrt(panels)), fit(width, FACET_MIN_W));
  const all = Math.ceil(panels / cols) <= fit(height, FACET_MIN_H);
  const room = all ? height : height - FACET_MORE_H;
  const rows = all ? Math.ceil(panels / cols) : fit(room, FACET_MIN_H);
  return {
    cols, shown: Math.min(panels, rows * cols),
    panelW: (width - FACET_GAP * (cols - 1)) / cols,
    panelH: Math.max(FACET_MIN_H, (room - FACET_GAP * (rows - 1)) / rows),
  };
}

/** The height a facet figure wants at `panelH` a panel; null for any other figure. */
export function facetHeight(value: ChartValue | null | undefined, width: number, panelH: number): number | null {
  if (value?.payload?.kind !== "facet") return null;
  const n = value.payload.panels.length;
  if (n === 0) return null;
  const rows = Math.ceil(n / facetGrid(n, width, Infinity, value.options?.wrap).cols);
  return rows * (panelH + FACET_GAP) - FACET_GAP;
}

/** A card's height for a facet figure: enough for its rows of panels, from `base` up to 320 px. */
export function facetCardHeight(value: ChartValue | null | undefined, width: number, base: number): number {
  // Panels of several series each draw a legend under the plot.
  const legends = value?.payload?.kind === "facet" && value.payload.panels.some((p) => (p.series?.length ?? 0) > 1);
  return Math.max(base, Math.min(320, facetHeight(value, width, legends ? 130 : 100) ?? 0));
}

/** How a run of XY points thins: a markerless line by its pixel columns, a line with markers by its consecutive
 *  pixel cells, scattered dots by every pixel cell. */
export type ThinMode = "line" | "markers" | "dots";

/**
 * An XY run without the points no one could see. `px` and `py` map a point to the pixel it lands on (fractional is
 * fine; the scale may be coarser than the axis's real one, never finer). A markerless line whose x only climbs or only
 * falls keeps each pixel column's first, lowest, highest and last point, which draws the same strokes; otherwise
 * (`markers`, or x that turns back) a streak of points in one pixel keeps its first and last. Dots keep the last point
 * in each pixel, the one drawn on top. Point order is kept.
 */
export function thinXY<P extends { x: number; y: number }>(rows: readonly P[], px: (x: number) => number, py: (y: number) => number, mode: ThinMode): P[] {
  const n = rows.length;
  if (n < 3) return rows.slice();
  const cell = (p: P) => `${Math.floor(px(p.x))},${Math.floor(py(p.y))}`;
  if (mode === "dots") {
    const seen = new Set<string>();
    const keep: P[] = [];
    for (let r = n - 1; r >= 0; r--) {
      const c = cell(rows[r]);
      if (seen.has(c)) continue;
      seen.add(c);
      keep.push(rows[r]);
    }
    return keep.reverse();
  }
  let up = true, down = true;
  for (let r = 1; r < n && (up || down); r++) {
    if (rows[r].x < rows[r - 1].x) up = false;
    if (rows[r].x > rows[r - 1].x) down = false;
  }
  const out: P[] = [];
  if (mode === "line" && (up || down)) {
    let start = 0;
    while (start < n) {
      const col = Math.floor(px(rows[start].x));
      let end = start + 1;
      while (end < n && Math.floor(px(rows[end].x)) === col) end++;
      let min = start, max = start;
      for (let r = start + 1; r < end; r++) {
        if (rows[r].y < rows[min].y) min = r;
        if (rows[r].y > rows[max].y) max = r;
      }
      const picks = [start, min, max, end - 1].sort((a, b) => a - b);
      picks.forEach((r, i) => { if (i === 0 || r !== picks[i - 1]) out.push(rows[r]); });
      start = end;
    }
    return out;
  }
  let start = 0;
  while (start < n) {
    const c = cell(rows[start]);
    let end = start + 1;
    while (end < n && cell(rows[end]) === c) end++;
    out.push(rows[start]);
    if (end - 1 > start) out.push(rows[end - 1]);
    start = end;
  }
  return out;
}

export function toSeries(v: unknown): { i: number; v: number }[] {
  if (v == null) return [];
  const arr: unknown[] = Array.isArray(v) ? v : [v];
  const out: { i: number; v: number }[] = [];
  for (let i = 0; i < arr.length; i++) {
    const x = arr[i];
    if (typeof x === "number" && Number.isFinite(x)) out.push({ i, v: x });
  }
  return out;
}

/** The rows a part-of-whole figure can place: a pie has no slice for zero or less, a funnel stage or radial ring none below zero. */
export function partSlices(op: ChartShape, series: readonly { i: number; v: number }[]): { i: number; v: number }[] {
  if (op === "pie") return series.filter((d) => d.v > 0);
  if (op === "funnel" || op === "radialbar") return series.filter((d) => d.v >= 0);
  return [...series];
}

/** What a reference row draws: any second end makes an area whose missing ends run to the plot's edges (a box when
 *  both axes are bounded), an x and a y alone a point, otherwise a line across the plot. */
export function refShape(r: { x?: unknown; x2?: unknown; y?: unknown; y2?: unknown }): "area" | "point" | "vline" | "hline" | null {
  if (r.x2 !== undefined || r.y2 !== undefined) return "area";
  if (r.x !== undefined && r.y !== undefined) return "point";
  if (r.x !== undefined) return "vline";
  return r.y !== undefined ? "hline" : null;
}

/** Past this many points a figure redraws once a resize settles, stretching its last drawing until then. */
export const HEAVY_FIGURE_POINTS = 5000;

/** The points a figure draws, counted from what it holds. */
export function figurePoints(value: ChartValue): number {
  const p = value.payload;
  if (p?.kind === "xy") return p.series.reduce((m, s) => m + s.points.length, 0);
  if (p?.kind === "overlay") return p.series.reduce((m, s) => m + s.values.length, 0);
  if (value.series) return value.series.reduce((m, s) => m + s.values.length, 0);
  return Array.isArray(value.values) ? value.values.length : 0;
}
