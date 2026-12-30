// [[C100]] chartIsAValue: the legend of every figure that names its colors, in HTML so it wraps and its names can be pressed.
import { useMemo, type ReactNode } from "react";
import type { LegendPos } from "../nodes/chartOptions";
import { MoreList } from "./MoreButton";
import { legendFit, legendMaxRows, moreText } from "./figureRoom";
import { seriesEntry } from "./chartCore";
import { textWidth, widestText } from "./textWidth";

export const LEGEND_ROW_H = 18;

/** The most rows a legend takes of a figure this size. */
export const legendCap = (width: number, height: number): number => legendMaxRows(width, height, LEGEND_ROW_H);

/** Beside a name: the box's padding, the swatch, the gap between them, and a pixel for rounding. */
const SWATCH_W = 8 + 8 + 4 + 2;

/** The Expand button's width, in the figure's top right corner. */
const EXPAND_W = 22;

/** How many names a column `height` px tall has lines for. */
export const asideRows = (height: number): number => Math.max(1, Math.floor(height / LEGEND_ROW_H));

/** Where a legend goes: across the figure above or below its plot, or a column of names beside it, `width` px that the
 *  plot gives up, a third of the figure at most. */
export interface LegendSide { pos: LegendPos; aside: boolean; width: number; /** A full column at the right starts level with the Expand button, so its first name keeps clear of it. */ corner: boolean }
export function legendSide(pos: LegendPos | undefined, names: readonly string[], figure: number, fs: number, { scale = 0, rows = Infinity }: { scale?: number; rows?: number } = {}): LegendSide {
  const aside = (names.length > 0 || scale > 0) && (pos === "left" || pos === "right");
  // A name behind the button takes no room.
  const shown = names.length <= rows ? names : [...names.slice(0, Math.max(1, rows - 1)), moreText(names.length)];
  const longest = aside ? Math.max(scale, shown.length ? SWATCH_W + Math.ceil(widestText(shown, 9 * fs)) : 0) : 0;
  const corner = aside && pos === "right" && names.length > rows;
  const first = corner ? SWATCH_W + Math.ceil(textWidth(names[0], 9 * fs)) + EXPAND_W : 0;
  return { pos: pos ?? "bottom", aside, width: Math.min(Math.round(figure / 3), Math.max(longest, first)), corner };
}

/** A legend row's insets, its names centered on the plot between them. A top row stays clear of the Expand button by
 *  giving up as much on the left. */
export function rowInsets(side: LegendSide, left = 0, right = 0): { insetLeft: number; insetRight: number } {
  const extra = side.pos === "top" ? Math.max(0, EXPAND_W - right) : 0;
  return { insetLeft: left + extra, insetRight: right + extra };
}

/** Between a legend and a plot with no margin of its own, such as a Waffle's squares or a map. */
export const LEGEND_GAP = 8;

/** A plot with its legend on the side it was given. `below` is what stays under the plot itself, such as its slider.
 *  `plot` is the drawn width of a figure that keeps its shape: beside it the legend sits by the drawing, the two centered,
 *  and above or below it leaves the gap. */
export function LegendAround({ side, legend, below, plot, children }: { side: LegendSide; legend: ReactNode; below?: ReactNode; plot?: number; children: ReactNode }) {
  if (!side.aside) {
    const gap = plot !== undefined && legend ? LEGEND_GAP : 0;
    return <>{side.pos === "top" && legend}<div style={{ paddingTop: side.pos === "top" ? gap : 0, paddingBottom: side.pos === "top" ? 0 : gap }}>{children}{below}</div>{side.pos !== "top" && legend}</>;
  }
  return (
    <div style={{ display: "flex", flexDirection: side.pos === "left" ? "row-reverse" : "row", justifyContent: "center", gap: plot === undefined ? 0 : LEGEND_GAP }}>
      <div style={plot === undefined ? { flex: "1 1 0", minWidth: 0 } : { width: plot, flex: "none" }}>{children}{below}</div>
      {legend}
    </div>
  );
}

/** A color scale standing beside a plot: its column's name, its ends and its ramp. */
export const SCALE_H = 108;
export const scaleWidth = (words: readonly string[], fs: number): number => Math.max(28, 10 + Math.ceil(widestText(words, 9 * fs)));
export function SideScale({ name, low, high, ramp, fs, color, width }: { name?: string; low: string; high: string; ramp: (to: string) => string; fs: number; color: string; width: number }) {
  return (
    <div style={{ width, height: SCALE_H, flex: "none", padding: "0 4px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, fontSize: 9 * fs, lineHeight: 1.2, color, whiteSpace: "nowrap", overflow: "hidden" }}>
      {name && <span title={name} style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>}
      <span>{high}</span>
      <span aria-hidden="true" style={{ width: 7, height: 56, borderRadius: 2, flex: "none", background: ramp("to top") }} />
      <span>{low}</span>
    </div>
  );
}

export function SeriesLegend({ series, paint, dim = () => 1, onPick, fs, color, insetLeft = 0, insetRight = 0, width, isLine = () => false, rows = 1, aside }: {
  series: { name: string }[];
  paint: (j: number) => string;
  dim?: (j: number) => number;
  /** A press on a name spotlights it, where the figure can. */
  onPick?: (j: number) => void;
  fs: number; color: string; insetLeft?: number; insetRight?: number;
  /** The figure's width, the insets included. */
  width: number;
  isLine?: (j: number) => boolean;
  rows?: number;
  /** A legend beside the plot: one name to a line in this box, centered on the plot between its `top` headroom and the
   *  axis `under` it while the names fit there. */
  aside?: { width: number; height: number; corner?: boolean; top?: number; under?: number };
}) {
  const names = useMemo(() => series.map((s) => s.name), [series]);
  const room = aside ? asideRows(aside.height) : 0;
  const shown = aside
    ? (names.length <= room ? names.length : room - 1)
    : legendFit(names, width - insetLeft - insetRight, seriesEntry(fs), rows).shown;
  const onPlot = !!aside && names.length * LEGEND_ROW_H <= aside.height - (aside.top ?? 0) - (aside.under ?? 0);
  const entry = (s: { name: string }, j: number, listed = false) => (
    <span key={j} onClick={onPick && (() => onPick(j))}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, height: LEGEND_ROW_H, whiteSpace: "nowrap", opacity: dim(j), cursor: onPick ? "pointer" : "default", ...(aside && !listed ? { flex: "none", maxWidth: j === 0 && aside.corner ? `calc(100% - ${EXPAND_W}px)` : "100%" } : null) }}>
      <span aria-hidden="true" style={{ width: 8, height: isLine(j) ? 2 : 8, borderRadius: isLine(j) ? 1 : 2, background: paint(j), flex: "none" }} />
      {aside && !listed ? <span title={s.name} style={{ overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.4 }}>{s.name}</span> : s.name}
    </span>
  );
  const text = { fontSize: 9 * fs, color, lineHeight: 1, overflow: "hidden", userSelect: "none" } as const;
  return (
    <div
      className="sol-chart-legend nodrag"
      style={aside
        ? { ...text, width: aside.width, height: aside.height, boxSizing: "border-box", padding: onPlot ? `${aside.top ?? 0}px 4px ${aside.under ?? 0}px` : "0 4px", display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: shown < names.length ? "flex-start" : "center" }
        : { ...text, height: rows * LEGEND_ROW_H, paddingLeft: insetLeft, paddingRight: insetRight, display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "flex-start", justifyContent: "center", columnGap: 10, rowGap: 0 }}
    >
      {series.slice(0, shown).map((s, j) => entry(s, j))}
      {shown < names.length && (
        <span style={{ display: "inline-flex", alignItems: "center", height: LEGEND_ROW_H }}>
          <MoreList n={names.length - shown} fs={fs} title="Show the whole legend">
            <div style={{ display: "flex", flexDirection: "column", userSelect: "none" }}>{series.map((s, j) => entry(s, j, true))}</div>
          </MoreList>
        </span>
      )}
    </div>
  );
}
