// [[C96]] chartOptionsAreMatplotlib
import type { ChartValueOp } from "../chartValue";

export interface ChartOptions {
  title?: string;
  xlabel?: string;
  ylabel?: string;
  color?: string;
  grid?: boolean;
  /** On, off, or the shape that turns them on (matplotlib's `marker`). */
  marker?: boolean | MarkerShape;
  ymin?: number;
  ymax?: number;
  xmin?: number;
  xmax?: number;
  aspect?: AspectMode;
  /** Calendar Heatmap: sum the days into ISO weeks, months or years. */
  period?: CalendarPeriod;
  yscale?: AxisScale;
  maxgap?: number;
  linestyle?: LineStyle;
  linewidth?: number;
  markersize?: number;
  alpha?: number;
  fontsize?: number;
  pielabels?: PieLabelMode;
  radarscale?: RadarScale;
  /** Excel's `PlotBy`: the series run down the columns or across the rows. Read by the core. */
  plotby?: PlotBy;
  /** Small multiples: the column a chart splits its Frame by, a panel per group. Read by the core. */
  facet?: string;
  /** Panels (or a Board's lanes) to a row. */
  wrap?: number;
  stacked?: StackMode;
  /** pandas' `secondary_y`: every series (`True`) or the named ones on a right-hand value axis. */
  secondary_y?: true | string[];
  /** Our own key, recharts' `Brush`: a range slider under a long series that zooms and pans the plot. */
  brush?: boolean;
  /** Recharts curve interpolation type for Line, Area, and XY Line. */
  curve?: CurveType;
  /** Bridge gaps across null values in Line and Area series. */
  connect_nulls?: boolean;
  /** Rounded corner radius (px) for Column and Bar shapes. */
  bar_radius?: number;
  /** Donut inner radius (%) for Pie charts (0–90). */
  inner_radius?: number;
  /** Start and end angles (degrees) for partial/half Pie charts. */
  start_angle?: number;
  end_angle?: number;
  /** Gap angle (degrees) between Pie slices. */
  pad_angle?: number;
  /** Reverse the value axis direction. */
  reversed?: boolean;
  /** Rotation angle (degrees) for category tick labels. */
  tick_angle?: number;
  /** X-axis scale on XY plots (`linear` or `log`). */
  xscale?: AxisScale;
  /** Where the legend goes, on every figure that has one. */
  legend_pos?: LegendPos;
  /** Shared Recharts `syncId` for linked hover cursors across charts. */
  sync_id?: string;
  x?: string;
  y?: string[];
  s?: string;
  c?: string;
  /** The column whose text labels each point. */
  annotate?: string;
  /** The US Map's other permanent labels: every state's name, and each region's. */
  statelabels?: boolean;
  regionlabels?: boolean;
  /** The US Map opens framed on what it shows, unless off. */
  autofit?: boolean;
  /** The US Map's latitude and longitude columns, by plotly's `scatter_geo` names. */
  lat?: string;
  lon?: string;
  /** The US Map's shape column (plotly's `symbol`), hover card columns (`hover_data`), pin size range in px, and its
   *  two switches: crowded pins drawn as counts, and lines along the great circle. */
  symbol?: string;
  hover?: string[];
  /** The US Map's per-pin layers: a column grouping pins into regions, a ring radius (column or miles), a second place to line to. */
  region?: string;
  ring?: string;
  to_lat?: string;
  to_lon?: string;
  size_min?: number;
  size_max?: number;
  cluster?: boolean;
  geodesic?: boolean;
  /** The US Map's colors by category (seaborn's `palette` dict), the category in lower case. */
  palette?: Record<string, string>;
  by?: string;
  cmap?: string;
  vmin?: number;
  vmax?: number;
  center?: number;
  annot?: boolean;
  fmt?: string;
  cbar?: boolean;
  origin?: HeatOrigin;
}

type HeatOrigin = "upper" | "lower";
/** recharts' `Symbols` shapes. */
export type MarkerShape = "circle" | "square" | "diamond" | "triangle" | "cross" | "star" | "wye";
export type LineStyle = "solid" | "dashed" | "dotted" | "dashdot" | "none";
export type CurveType = "linear" | "monotone" | "natural" | "basis" | "step" | "stepBefore" | "stepAfter";
export type LegendPos = "bottom" | "top" | "left" | "right";
type AspectMode = "auto" | "equal";
type AxisScale = "linear" | "log";
type PieLabelMode = "off" | "outside" | "inside";
type RadarScale = "axis" | "shared";
type PlotBy = "columns" | "rows";
/** The series piled on one another, or each category's piles as shares of 100%. */
export type StackMode = "stacked" | "percent";

// Update these key lists whenever a renderer learns or drops an option.

export type CalendarPeriod = "day" | "week" | "month" | "year";

export type ChartBuilderKey =
  | "title" | "xlabel" | "ylabel" | "color" | "grid" | "marker" | "pielabels" | "radarscale" | "plotby" | "stacked" | "secondary_y" | "brush" | "zoom"
  | "curve" | "connect_nulls" | "bar_radius" | "inner_radius" | "start_angle" | "end_angle" | "pad_angle" | "reversed" | "tick_angle" | "xscale" | "legend_pos" | "sync_id"
  | "layout" | "tiers" | "fit" | "critical" | "baseline" | "arrows" | "today" | "weekends" | "labels" | "histogram" | "minutes" | "window" | "columns"
  | "collapse" | "week" | "fiscal_start" | "status" | "group_by"
  | "cardsize" | "cardstyle" | "clamp" | "show" | "lanes" | "wrap" | "facet"
  | "x" | "y" | "s" | "c" | "annotate" | "by" | "linestyle" | "aspect" | "xmin" | "xmax"
  | "ymin" | "ymax" | "linewidth" | "markersize" | "alpha" | "fontsize"
  | "cmap" | "vmin" | "vmax" | "center" | "annot" | "fmt" | "cbar" | "origin" | "yscale" | "maxgap" | "period"
  | "lat" | "lon" | "symbol" | "hover" | "size_min" | "size_max" | "cluster" | "geodesic" | "ring" | "to_lat" | "to_lon" | "region" | "statelabels" | "regionlabels" | "autofit";

export type ChartTargetId =
  | "column" | "bar" | "line" | "area" | "scatter" | "xyline"
  | "pie" | "radar" | "radialbar" | "funnel"
  | "bubble" | "overlay"
  | "histogram" | "histogram2d" | "kpi" | "scale" | "proportion" | "sankey"
  | "waterfall" | "candle" | "boxplot" | "calheat" | "heatmap" | "contour" | "surface" | "quiver" | "gantt" | "record" | "usmap" | "locboard";

const XY_KEYS: readonly ChartBuilderKey[] =
  ["title", "xlabel", "ylabel", "color", "grid", "ymin", "ymax", "reversed", "alpha", "fontsize"];
const BAR_KEYS: readonly ChartBuilderKey[] = [...XY_KEYS, "plotby", "stacked", "bar_radius", "annot", "fmt", "legend_pos", "sync_id", "facet", "wrap"];
const COLUMN_KEYS: readonly ChartBuilderKey[] = [...BAR_KEYS, "tick_angle", "secondary_y", "brush"];
const LINE_KEYS: readonly ChartBuilderKey[] =
  ["title", "xlabel", "ylabel", "color", "grid", "plotby", "curve", "connect_nulls", "marker", "ymin", "ymax", "reversed", "tick_angle", "linewidth", "markersize", "alpha", "fontsize", "legend_pos", "sync_id", "facet", "wrap"];
const AREA_KEYS: readonly ChartBuilderKey[] = [...LINE_KEYS, "stacked", "secondary_y", "brush"];
const SCATTER_KEYS: readonly ChartBuilderKey[] =
  ["title", "xlabel", "ylabel", "color", "grid", "marker", "x", "y", "s", "c", "cmap", "annotate", "by", "linestyle", "aspect", "xscale", "yscale", "reversed",
    "xmin", "xmax", "ymin", "ymax", "linewidth", "markersize", "alpha", "fontsize", "legend_pos", "facet", "wrap"];
const XYLINE_KEYS: readonly ChartBuilderKey[] = [...SCATTER_KEYS, "curve", "maxgap"];
const PIE_KEYS: readonly ChartBuilderKey[] = ["title", "fontsize", "plotby", "pielabels", "inner_radius", "start_angle", "end_angle", "pad_angle", "facet", "wrap"];
const RADAR_KEYS: readonly ChartBuilderKey[] =
  ["title", "grid", "plotby", "facet", "wrap", "marker", "radarscale", "ymin", "ymax", "linewidth", "markersize", "alpha", "fontsize", "legend_pos"];
const SLICE_KEYS: readonly ChartBuilderKey[] = ["title", "fontsize", "plotby", "facet", "wrap"];
const RADIAL_KEYS: readonly ChartBuilderKey[] = [...SLICE_KEYS, "legend_pos"];
const OVERLAY_KEYS: readonly ChartBuilderKey[] =
  ["title", "xlabel", "ylabel", "grid", "aspect", "yscale", "xmin", "xmax", "ymin", "ymax", "maxgap", "linewidth", "fontsize", "legend_pos"];
const STAT_KEYS: readonly ChartBuilderKey[] = ["title", "fontsize"];
const WATERFALL_KEYS: readonly ChartBuilderKey[] = [...STAT_KEYS, "facet", "wrap"];
const GANTT_TIMELINE_KEYS: readonly ChartBuilderKey[] =
  ["title", "fontsize", "zoom", "tiers", "layout", "fit", "critical", "baseline", "arrows", "today", "status", "weekends", "labels", "histogram", "minutes", "window", "columns", "collapse", "group_by", "week", "fiscal_start"];
const GANTT_CALENDAR_KEYS: readonly ChartBuilderKey[] =
  ["title", "fontsize", "layout", "critical", "minutes", "window", "week"];
const RECORD_KEYS: readonly ChartBuilderKey[] =
  ["title", "c", "fontsize", "cardsize", "cardstyle", "clamp", "show", "lanes", "wrap"];
const CALHEAT_KEYS: readonly ChartBuilderKey[] = ["title", "period", "cmap", "center", "vmin", "vmax", "cbar", "fontsize"];
const CONTOUR_KEYS: readonly ChartBuilderKey[] = ["title", "xlabel", "ylabel", "cmap", "center", "vmin", "vmax", "cbar", "fontsize"];
const FIELD_KEYS: readonly ChartBuilderKey[] = ["title", "cmap", "fontsize"];
const USMAP_KEYS: readonly ChartBuilderKey[] =
  ["title", "fontsize", "lat", "lon", "c", "s", "symbol", "annotate", "hover", "color", "marker", "markersize", "size_min", "size_max", "alpha",
    "linewidth", "cluster", "region", "ring", "to_lat", "to_lon", "geodesic", "statelabels", "regionlabels", "autofit", "cmap", "legend_pos"];
const HEATMAP_KEYS: readonly ChartBuilderKey[] =
  ["title", "xlabel", "ylabel", "cmap", "center", "vmin", "vmax", "annot", "fmt", "cbar", "aspect", "origin", "fontsize"];

export const CHART_BUILDER_TARGETS: Record<ChartTargetId, { label: string; group: string; op: ChartValueOp; keys: readonly ChartBuilderKey[]; hidden?: boolean }> = {
  column:    { label: "Column",           group: "Cartesian",    op: "column", keys: COLUMN_KEYS },
  bar:       { label: "Bar",              group: "Cartesian",    op: "bar", keys: BAR_KEYS },
  line:      { label: "Line",             group: "Cartesian",    op: "line", keys: [...LINE_KEYS, "secondary_y", "brush"] },
  area:      { label: "Area",             group: "Cartesian",    op: "area", keys: AREA_KEYS },
  overlay:   { label: "Merge Plots",      group: "Cartesian",    op: "overlay", keys: OVERLAY_KEYS },
  scatter:   { label: "Scatter",          group: "XY",           op: "scatter", keys: SCATTER_KEYS },
  xyline:    { label: "XY Line",          group: "XY",           op: "xyline", keys: XYLINE_KEYS },
  bubble:    { label: "Bubble",           group: "XY",           op: "bubble", keys: SCATTER_KEYS },
  pie:       { label: "Pie",              group: "Categorical",  op: "pie", keys: PIE_KEYS },
  radar:     { label: "Radar",            group: "Categorical",  op: "radar", keys: RADAR_KEYS },
  radialbar: { label: "Radial",           group: "Categorical",  op: "radialbar", keys: RADIAL_KEYS },
  funnel:    { label: "Funnel",           group: "Categorical",  op: "funnel", keys: SLICE_KEYS },
  histogram: { label: "Histogram",        group: "Figures",      op: "column", keys: XY_KEYS },
  histogram2d: { label: "Histogram 2-D",  group: "Figures",      op: "heatmap", keys: HEATMAP_KEYS },
  kpi:       { label: "KPI",              group: "Figures",      op: "kpi", keys: STAT_KEYS },
  scale:     { label: "Gauge",            group: "Figures",      op: "scale", keys: STAT_KEYS },
  proportion: { label: "Proportion",      group: "Figures",      op: "proportion", keys: [...STAT_KEYS, "legend_pos"] },
  sankey:    { label: "Sankey",           group: "Figures",      op: "sankey", keys: STAT_KEYS },
  waterfall: { label: "Waterfall",        group: "Figures",      op: "waterfall", keys: WATERFALL_KEYS },
  candle:    { label: "Candlestick",      group: "Figures",      op: "candle", keys: STAT_KEYS },
  boxplot:   { label: "Boxplot",          group: "Figures",      op: "boxplot", keys: STAT_KEYS },
  calheat:   { label: "Calendar Heatmap", group: "Figures",      op: "calheat", keys: CALHEAT_KEYS },
  heatmap:   { label: "Heatmap",          group: "Figures",      op: "heatmap", keys: HEATMAP_KEYS },
  contour:   { label: "Contour",          group: "Figures",      op: "contour", keys: CONTOUR_KEYS },
  surface:   { label: "Surface",          group: "Figures",      op: "surface", keys: FIELD_KEYS },
  quiver:    { label: "Vector Field",     group: "Figures",      op: "quiver", keys: FIELD_KEYS },
  gantt:     { label: "Gantt",            group: "Figures",      op: "gantt", keys: GANTT_TIMELINE_KEYS, hidden: true },
  record:    { label: "Record",           group: "Figures",      op: "record", keys: RECORD_KEYS },
  usmap:     { label: "US Map",           group: "Figures",      op: "usmap", keys: USMAP_KEYS },
  locboard:  { label: "Location Board",   group: "Figures",      op: "locboard", keys: STAT_KEYS },
};

export const CHART_TARGET_LIST = (Object.keys(CHART_BUILDER_TARGETS) as ChartTargetId[])
  .map((id) => ({ id, ...CHART_BUILDER_TARGETS[id] }));

export function chartBuilderKeys(target: ChartTargetId, layout: string | undefined): readonly ChartBuilderKey[] {
  if (target === "gantt" && (layout ?? "").trim().toLowerCase() === "calendar") return GANTT_CALENDAR_KEYS;
  return CHART_BUILDER_TARGETS[target].keys;
}
