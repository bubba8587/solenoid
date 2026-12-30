// [[C100]] chartIsAValue: the legend of every figure that names its colors, in HTML so it wraps and its names can be pressed.
import { useMemo, type ReactNode } from "react";
import type { LegendPos } from "../nodes/chartOptions";
import { MoreList } from "./MoreButton";
import { legendFit, legendMaxRows } from "./figureRoom";
import { seriesEntry } from "./chartCore";

export const LEGEND_ROW_H = 18;

/** The most rows a legend takes of a figure this size. */
export const legendCap = (width: number, height: number): number => legendMaxRows(width, height, LEGEND_ROW_H);

/** Where a legend goes: across the figure above or below its plot, or a column of names beside it, `width` px that the
 *  plot gives up, a third of the figure at most. */
export interface LegendSide { pos: LegendPos; aside: boolean; width: number; /** Kept free at a top row's right end, where the Expand button sits. */ clear: number }
const EXPAND_W = 22;
export function legendSide(pos: LegendPos | undefined, names: readonly string[], figure: number, fs: number): LegendSide {
  const aside = names.length > 0 && (pos === "left" || pos === "right");
  const longest = aside ? names.reduce((m, n) => Math.max(m, 26 + Math.ceil(n.length * 5.4 * fs)), 0) : 0;
  return { pos: pos ?? "bottom", aside, width: Math.min(Math.round(figure / 3), longest), clear: pos === "top" ? EXPAND_W : 0 };
}

/** A plot with its legend on the side it was given. `below` is what stays under the plot itself, such as its slider. */
export function LegendAround({ side, legend, below, children }: { side: LegendSide; legend: ReactNode; below?: ReactNode; children: ReactNode }) {
  if (!side.aside) return <>{side.pos === "top" && legend}{children}{below}{side.pos !== "top" && legend}</>;
  return (
    <div style={{ display: "flex", flexDirection: side.pos === "left" ? "row-reverse" : "row" }}>
      <div style={{ flex: "1 1 0", minWidth: 0 }}>{children}{below}</div>
      {legend}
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
  /** A legend beside the plot: one name to a line in this box. */
  aside?: { width: number; height: number };
}) {
  const names = useMemo(() => series.map((s) => s.name), [series]);
  const room = aside ? Math.max(1, Math.floor(aside.height / LEGEND_ROW_H)) : 0;
  const shown = aside
    ? (names.length <= room ? names.length : room - 1)
    : legendFit(names, width - insetLeft - insetRight, seriesEntry(fs), rows).shown;
  const entry = (s: { name: string }, j: number, listed = false) => (
    <span key={j} onClick={onPick && (() => onPick(j))}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, height: LEGEND_ROW_H, whiteSpace: "nowrap", opacity: dim(j), cursor: onPick ? "pointer" : "default", ...(aside && !listed ? { flex: "none", maxWidth: j === 0 && shown < names.length ? `calc(100% - ${EXPAND_W}px)` : "100%" } : null) }}>
      <span aria-hidden="true" style={{ width: 8, height: isLine(j) ? 2 : 8, borderRadius: isLine(j) ? 1 : 2, background: paint(j), flex: "none" }} />
      {aside && !listed ? <span title={s.name} style={{ overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.4 }}>{s.name}</span> : s.name}
    </span>
  );
  const text = { fontSize: 9 * fs, color, lineHeight: 1, overflow: "hidden", userSelect: "none" } as const;
  return (
    <div
      className="sol-chart-legend nodrag"
      style={aside
        ? { ...text, ...aside, boxSizing: "border-box", padding: "0 4px", display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: shown < names.length ? "flex-start" : "center" }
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
