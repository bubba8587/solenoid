// [[C100]] chartIsAValue: the legend of every figure that names its colors, in HTML so it wraps and its names can be pressed.
import { useMemo } from "react";
import { MoreList } from "./MoreButton";
import { legendFit, legendMaxRows } from "./figureRoom";
import { seriesEntry } from "./chartCore";

export const LEGEND_ROW_H = 18;

/** The most rows a legend takes of a figure this size. */
export const legendCap = (width: number, height: number): number => legendMaxRows(width, height, LEGEND_ROW_H);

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
      style={{ display: "inline-flex", alignItems: "center", gap: 4, height: LEGEND_ROW_H, whiteSpace: "nowrap", opacity: dim(j), cursor: onPick ? "pointer" : "default", ...(aside && !listed ? { flex: "none", maxWidth: "100%" } : null) }}>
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
