// [[C100]] chartIsAValue
import type { CardColType, CardPlan } from "./cardLayout";
import type { RecordPlacement } from "./recordLayout";
import { formatNumberWithAnnotation, isDateStyle, type FormatAnnotation } from "./formatAnnotationStore";
import { type ChartOp, CHART_OP_META } from "./nodes/visual";
import type { CalendarPeriod, ChartOptions, LineStyle, MarkerShape } from "./nodes/chartOptions";
import type { GanttPayload } from "@solenoid/gantt-layout";

export interface KpiPayload {
  kind: "kpi";
  value: number | null;
  prev: number | null;
  unit: string;
  goodUp: boolean;
  /** The display id of the value's own unit (usd, km): the value and its change show in it. */
  valueUnit?: string;
}
export interface ScalePayload {
  kind: "scale";
  style: "dial" | "bar";
  value: number | null;
  target: number | null;
  min: number;
  max: number;
  /** A Bar's value's unit by its display id; its Target and Max read in it. */
  valueUnit?: string;
}
export interface ProportionPayload {
  kind: "proportion";
  layout: "treemap" | "waffle";
  names: string[];
  values: number[];
}
export interface SankeyPayload {
  kind: "sankey";
  sources: string[];
  targets: string[];
  values: number[];
}
export interface SurfacePayload {
  kind: "surface";
  xs: number[];
  ys: number[];
  z: (number | null)[][];
  yaw: number;
  pitch: number;
}
export interface ContourPayload {
  kind: "contour";
  xs: number[];
  ys: number[];
  z: (number | null)[][];
  levels: number;
}
export interface WaterfallPayload {
  kind: "waterfall";
  names: string[];
  values: (number | null)[];
  total: boolean;
  /** A span the scale takes in, so small multiples share one ([[chart-figure-catalog#Chart]] facet). */
  range?: [number, number];
  /** The amounts' unit by its display id: the value axis wears it. */
  unit?: string;
}
export interface CandlePayload {
  kind: "candle";
  labels: string[];
  open: (number | null)[];
  high: (number | null)[];
  low: (number | null)[];
  close: (number | null)[];
}
export interface BoxplotPayload {
  kind: "boxplot";
  boxes: Array<{ name: string; lo: number; q1: number; med: number; q3: number; hi: number; outliers: number[] }>;
  /** The unit every box shares by its display id: the value axis wears it. */
  unit?: string;
}
export interface CalHeatPayload {
  kind: "calheat";
  /** What a cell is; each of `days` is its period's first day (an ISO week's Monday, a month's 1st, 1 January). */
  period: CalendarPeriod;
  days: number[];
  values: number[];
}
export interface HeatmapPayload {
  kind: "heatmap";
  /** `z[r][c]`, row-major as the table reads; null is a gap. */
  z: (number | null)[][];
  rows: string[];
  cols: string[];
  /** Set only when the table was cut to the 400 rows or columns a Heatmap draws. */
  totalRows?: number;
  totalCols?: number;
}
export interface QuiverPayload {
  kind: "quiver";
  u: (number | null)[][];
  v: (number | null)[][];
}
interface RecordField {
  label: string;
  value: number | string | null;
  /** A number's column format, read by `recordNumberText` when drawn. */
  format?: FormatAnnotation;
  image?: string;
  hint?: string;
  isTitle?: boolean;
  /** A Chip-styled column's color index for this value (its first appearance in the column), as the table colors it. */
  chip?: number;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}
export type RecordSize = "s" | "m" | "l";

export function titleIndexFor(fields: RecordField[]): number {
  const marked = fields.findIndex((f) => f.isTitle);
  return marked >= 0 ? marked : fields.length > 0 ? 0 : -1;
}

/** The Cards view's rows: every column's name, type and format, the plan, and each drawn row's cells (numbers raw, everything else as shown) and row number. */
/** A Record or Cards number's text in its column's format, which the core has already given the column's unit
 *  (`$839,795.75`, `12.5 km`), else Auto. */
export function recordNumberText(v: number, fmt: FormatAnnotation | null | undefined): string {
  return formatNumberWithAnnotation(v, fmt && !isDateStyle(fmt.format) ? fmt : { format: "auto", unit: "none" });
}

export function recordFieldText(f: RecordField): string {
  if (f.value === null) return f.hint ?? "—";
  return typeof f.value === "number" ? recordNumberText(f.value, f.format) : f.value;
}

export function recordLaneText(lane: { label: string; value?: number; format?: FormatAnnotation | null }): string {
  return lane.value === undefined ? lane.label : recordNumberText(lane.value, lane.format);
}

interface RecordDeck {
  names: string[];
  types: CardColType[];
  formats: (FormatAnnotation | null)[];
  chipCols: number[];
  plan: CardPlan;
  /** The authored card layout's placements ([[table-popup#The Cards view]]); none draws the inferred cards. */
  layout?: RecordPlacement[];
  rows: (number | string | null)[][];
  /** Each drawn row's 1-based number in the frame. */
  rowNumbers: number[];
}
/** A Record or Cards figure other than Detail is a stack of boxes taller than its frame, not a drawing that scales: a
 *  surface scrolls it from its top. Detail scrolls inside its own grid. */
export function stacksRecords(v: ChartValue | null | undefined): boolean {
  return v?.op === "record" && v.payload?.kind === "record" && v.payload.view !== "detail";
}

export interface RecordPayload {
  /** No layout was written, so the boxes flow into as many columns as fit rather than one stacked column. */
  flow?: boolean;
  kind: "record";
  view: "detail" | "cards" | "gallery" | "board" | "list";
  deck?: RecordDeck;
  cols: number;
  cards: RecordField[][];
  /** A number column's lane keeps its number and format, read by `recordLaneText` when drawn. */
  lanes?: Array<{ label: string; value?: number; format?: FormatAnnotation | null; cards: number[]; /** Records in the lane it doesn't draw. */ more?: number }>;
  /** A Board's lanes wrapped this many to a row, as a grid of panels, instead of one row that scrolls sideways. */
  wrap?: number;
  more?: number;
  size?: RecordSize;
  clamp?: boolean;
  /** How a card draws its fields: plain label-over-value text, or the record on one line; boxed when absent. */
  style?: "plain" | "line";
  index: number;
  total: number;
  /** Detail only: a filter holds, so `total` counts the matching records. */
  filtered?: boolean;
}
interface OverlaySeries {
  name: string;
  kind: "line" | "area" | "column" | "bar";
  values: (number | null)[];
  color?: string;
  markersize?: number;
  linewidth?: number;
  alpha?: number;
  marker?: boolean | MarkerShape;
  /** Drawn against the right-hand axis: its source chart's `secondary_y` named it. */
  secondary?: boolean;
}
export interface OverlayPayload {
  kind: "overlay";
  series: OverlaySeries[];
  labels?: (string | number)[];
}
export interface XYPoint {
  x: number;
  y: number;
  s?: number;
  c?: number | string;
  text?: string;
}
interface XYSeries {
  name: string;
  /** In row order; null is a gap, where a connecting line breaks. */
  points: (XYPoint | null)[];
  line: LineStyle;
  marker: boolean | MarkerShape;
  color?: string;
  markersize?: number;
  linewidth?: number;
  alpha?: number;
  sRange?: [number, number];
  cRange?: [number, number];
  cCats?: string[];
}
export interface XYPayload {
  kind: "xy";
  series: XYSeries[];
  /** Set when x is a text column: each x is an index into these. */
  xcats?: string[];
  /** Set when x is a date column: each x is a date serial, and the axis reads as dates. */
  xDate?: boolean;
  names: { x?: string; y?: string; s?: string; c?: string; text?: string };
}
/** A point in the ladder: the set taken so far (option indexes) and the share of the flow that reaches it. */
interface LadderState { id: number; depth: number; share: number; taken: number[]; end: boolean }
/** A rung: taking `pick` from one state to the next with `share` of the flow. `close` is one side of a fork, `chosen` a
 *  fork the user settled, `required` an option taken first because the next one needs it. `struck` options are ruled out here. */
export interface LadderEdge { from: number; to: number; pick: number; share: number; kind: "clear" | "close" | "chosen" | "passed" | "must" | "required" | "quota"; struck: number[]; conflicts: number[] }
export interface LadderPayload {
  kind: "ladder";
  /** In rank order; `value` is what each serves per criterion, never negative. */
  options: { name: string; score: number; costs: number[]; value: number[] }[];
  criteria: string[];
  /** A null limit is a rough cost with no total. */
  resources: { name: string; limit: number | null; floor: number | null; logical?: boolean; format?: FormatAnnotation | null }[];
  states: LadderState[];
  edges: LadderEdge[];
  /** The edges of the main line, top first. */
  main: number[];
  /** The forks the user settled, by the name of the option taken. */
  choices: string[];
  /** Options left out before the ladder: failing a deal-breaker, marked Never, or needing one of those. */
  ruledOut: string[];
}
/** A daily weather forecast, a day per index; `today` is the day it was made, which the figure marks. */
export interface ForecastPayload {
  kind: "forecast";
  days: number[];
  high: (number | null)[];
  low: (number | null)[];
  rainMm: (number | null)[];
  rainPct: (number | null)[];
  conditions: string[];
  unit: "C" | "F";
  today: number;
}
/** Where every item of every location is, locations soonest first. Rows are locations, columns items; null is an item the
 *  location doesn't need. `status` numbers `SUPPLY_STATUSES`, the furthest from done first. */
export interface LocationBoardPayload {
  kind: "locboard";
  locations: string[];
  due: (number | null)[];
  items: string[];
  status: (number | null)[][];
  need: (number | null)[][];
  have: (number | null)[][];
  /** Set when the board was cut to 400 of either. */
  totalLocations?: number;
  totalItems?: number;
}
/** Pins in row order; `c` is a number, or an index into `cCats` when the color column is text. */
export interface UsMapPayload {
  kind: "usmap";
  scope: "lower48" | "all50";
  lat: number[];
  lon: number[];
  text?: string[];
  c?: (number | null)[];
  cCats?: string[];
  cRange?: [number, number];
  s?: (number | null)[];
  sRange?: [number, number];
  /** A shape per pin, an index into `symbolCats` (the shape column's values in first-seen order). */
  symbol?: number[];
  symbolCats?: string[];
  /** The hover card's cells per pin, one per `names.hover` column. */
  hover?: string[][];
  names: { c?: string; s?: string; text?: string; symbol?: string; hover?: string[]; region?: string };
  /** Each pin's region group, an index into `cCats` where the pins are colored by category, else into `groups`. */
  region?: number[];
  /** Each pin's ring radius in miles, null for none. */
  ring?: (number | null)[];
  /** A second place each pin draws a line to, null for none. */
  toLat?: (number | null)[];
  toLon?: (number | null)[];
  /** The region and line groups' names, where the pins aren't colored by category (then a group indexes `cCats`). */
  groups?: string[];
  lines?: UsMapLayer;
  /** Rows without a finite latitude and longitude in range, the layers' included. */
  skipped: number;
}
/** A layer's places in row order, each with its name and, where the table has one, its group. */
export interface UsMapLayer {
  lat: number[];
  lon: number[];
  name: string[];
  group?: number[];
  groupName?: string;
}
/** Small multiples: a chart split by a column, each group a panel of the same figure on one shared value range. */
export interface FacetPayload {
  kind: "facet";
  by: string;
  /** A category chart's panel carries its values, labels and series; an XY plot's panel carries its own `xy` payload. */
  panels: { title: string; values?: number | number[] | null; labels?: (string | number)[]; series?: { name: string; values: (number | null)[] }[]; payload?: XYPayload | WaterfallPayload }[];
  /** The value range every panel shares, zero included on a category chart; on an XY plot, the y range of every point. */
  range?: [number, number];
  /** The range the panels' right axes share (`secondary_y`), zero included. */
  range2?: [number, number];
  /** An XY plot's x range every panel shares; absent on a categorical x. */
  xrange?: [number, number];
}

/** One control of a Controls card as it draws: its options and what is picked, or its search text. */
export interface ControlRow {
  id: number | string;
  kind: "filter" | "pick" | "number";
  style: "pills" | "dropdown" | "search" | "range" | "slider" | "dial";
  label: string;
  multi: boolean;
  column?: string;
  /** A filter's column type, for how its options read (a date as a date). */
  type?: string;
  /** A filter's column format and unit, so its options and range ends read as the column's cells do. */
  format?: FormatAnnotation;
  unit?: { display?: string };
  options?: (number | string | boolean)[];
  /** A pick's options as it shows them, when a table's first column names them. */
  labels?: string[];
  picked?: (number | string | boolean)[];
  /** A filter's picks its column no longer holds: they still narrow, to no rows when nothing else is picked. */
  missing?: (number | string | boolean)[];
  query?: string;
  /** A range's ends (a date's as its serial; null open) and its column's own span. */
  from?: number | null;
  to?: number | null;
  bounds?: [number, number];
  /** A number as it's set (null where its table's cell is blank), and the range and step it moves in. */
  value?: number | null;
  min?: number;
  max?: number;
  step?: number;
  /** A table row's number moved off its table's value. */
  moved?: boolean;
}
/** A Controls card's panel ([[controls]]): drawn on the card and wherever the figure goes, and clicked in either. */
export interface ControlsPayload {
  kind: "controls";
  rows: ControlRow[];
  /** Why the Numbers table can't be sliders, said where they would be. */
  numbersError?: string;
  /** The table's rows whose number is an error, so they have no slider now. */
  numbersHeld?: string[];
}
/** What a world map colors its tiles by. */
export type HexMapLayer = "terrain" | "realms" | "faiths" | "elevation" | "temperature" | "rainfall" | "farmland";
/** One realm on a world map; it holds a tile as its place in the list, counted from 1. `seats` are the capitals it was
 *  ruled from, each by the year it became that and its tile. */
export interface HexMapRealm { name: string; founded: number; fallen: number | null; color: number; seats: [year: number, tile: number][]; rulers: HexMapRuler[] }
/** One settlement: `people` at each census from year 0 (`censusEvery` apart), 0 while it isn't there. */
export interface HexMapSettlement { name: string; tile: number; founded: number; abandoned: number | null; harbor: boolean; people: number[] }
/** Who ruled a realm: a name, from a year to a year (null at the end of the history), and how it ended, a few words. */
export interface HexMapRuler { name: string; from: number; to: number | null; end: string }
export interface HexMapEvent { year: number; kind: string; realm: number; other: number; /** Null for a note about nowhere. */ tile: number | null; text: string; /** The author's own. */ own?: boolean }
/** A place the author put on the map, there from one year to another (null open). */
export interface HexMapPlace { name: string; tile: number; from: number | null; to: number | null }
/** Something to be found, there since a year; `leads` is the find it points to by its place in the list, or null. */
export interface HexMapFind { kind: string; name: string; tile: number; since: number; text: string; leads: number | null }
/** Something somebody wants done, from one year to another (null open): asked at `tile`, leading to `goal`. */
export interface HexMapQuest { name: string; from: number; to: number | null; giver: string; tile: number; goal: number; about: string; text: string; against: string; otherwise: string; secret: string; reward: string; own: boolean }
/** A religion: its holy place, the one it broke from (1 the first, 0 none), and its believers at each census. */
export interface HexMapFaith { name: string; founded: number; faded: number | null; /** Null off a map cut from the world. */ tile: number | null; founder: string; god: string; parent: number; color: number; creed: string[]; people: number[] }
export interface HexMapRoad { built: number; lost: number | null; path: number[] }
/** A world and its history ([[worldbuilding-pack#World Map]]). A tile is `row * cols + col`, on pointy-top hexes in rows, the odd
 *  ones half a hex to the right. The long lists are base64 of little-endian numbers, a tile (or a change) after another. */
export interface HexMapPayload {
  kind: "hexmap";
  cols: number;
  rows: number;
  tileKm: number;
  /** The last year, 0 with no history, and the year the card is set to. */
  years: number;
  year: number;
  /** The year comes from another card, so the scrubber looks around and doesn't set it. */
  yearWired: boolean;
  layer: HexMapLayer;
  /** Meters, Int16. */
  elevation: string;
  /** °C, Int8. */
  temperature: string;
  /** mm a year, Uint16. */
  rainfall: string;
  /** Uint8, a place in `biomes`; 0 Ocean, 1 Coastal water and 2 Lake are the water. */
  biome: string;
  biomes: string[];
  /** People a tile feeds, Uint32. */
  feeds: string;
  /** Cubic meters a second where a river runs, else 0, Uint32. */
  flow: string;
  /** The tile a river's water runs to, Uint32, 4294967295 none. */
  down: string;
  rivers: { name: string; path: number[] }[];
  lands: { name: string; tile: number; tiles: number }[];
  realms: HexMapRealm[];
  settlements: HexMapSettlement[];
  censusEvery: number;
  /** Tiles changing hands in year order: the year Uint16, the tile Uint32, the realm Uint16 (0 nobody). */
  changeYear: string;
  changeTile: string;
  changeRealm: string;
  /** The religions, and tiles turning from one to another, packed as the realms' changes are: a faith by its place counted
   *  from 1, 0 none. Absent in a world without them. */
  faiths?: HexMapFaith[];
  quests?: HexMapQuest[];
  beliefYear?: string;
  beliefTile?: string;
  beliefFaith?: string;
  events: HexMapEvent[];
  roads: HexMapRoad[];
  places: HexMapPlace[];
  finds: HexMapFind[];
  /** What each tile gives, base64 of a byte a tile: its place in `goodNames`, 0 for nothing. */
  goods: string;
  goodNames: string[];
  /** Set on one floor of a building or a dungeon: its realms are its rooms, and `floors` run from the top down. */
  plan?: { kind: string; name: string; floor: number; floors: string[] };
  /** Set on the map of a town: its realms are its districts, and its walls each go round a set of tiles from a year on. */
  town?: { name: string; walls: { built: number; tiles: number[] }[] };
  /** Set on a region of a world: kilometers from the whole world's first tile to this one's. */
  atKm?: [number, number];
  /** The author's vault notes about things here; absent with none. */
  notes?: { kind: string; name: string; path: string }[];
  /** What each thing told by another name was made as: renamed, or standing aside for one that was. */
  made?: Record<string, string>;
  /** A journey's tiles, first to last. */
  route?: number[];
}
export type ChartPayload =
  | KpiPayload | ScalePayload | ProportionPayload | SankeyPayload | SurfacePayload
  | ContourPayload | WaterfallPayload | CandlePayload | BoxplotPayload
  | CalHeatPayload | HeatmapPayload | QuiverPayload | RecordPayload | OverlayPayload
  | XYPayload | GanttPayload | LadderPayload | ForecastPayload | UsMapPayload | LocationBoardPayload | ControlsPayload | HexMapPayload | FacetPayload;

const CHART_SPECIAL_OPS = [
  "kpi", "scale", "proportion", "sankey", "surface", "contour", "waterfall",
  "candle", "boxplot", "calheat", "heatmap", "quiver", "record", "overlay", "gantt", "ladder", "forecast", "usmap", "locboard", "controls", "hexmap",
] as const;

export type ChartValueOp = ChartOp | (typeof CHART_SPECIAL_OPS)[number];

/** Lazy: `CHART_OP_META`'s module imports this one back, so reading it at load time sees it half-initialized. */
export function chartValueOps(): readonly ChartValueOp[] {
  return [...(Object.keys(CHART_OP_META) as ChartOp[]), ...CHART_SPECIAL_OPS];
}

/** A reference mark on an axed figure, one row of a References table (`refShape` says which mark). On a category axis
 *  `x` names a category by its label. */
export interface ChartRef {
  x?: number | string;
  x2?: number | string;
  y?: number;
  y2?: number;
  label?: string;
  color?: string;
}

export interface ChartValue {
  __chart: true;
  op: ChartValueOp;
  values: number | number[] | null;
  series?: { name: string; values: (number | null)[] }[];
  labels?: (string | number)[];
  payload?: ChartPayload;
  options: ChartOptions;
  title?: string;
  refs?: ChartRef[];
  /** The unit every plotted number column shares, by its display id (usd, km): the value axis wears it. */
  unit?: string;
  /** Sensible shared column display format for the value axis (currently `"percent"` only). */
  axisFormat?: "percent";
  /** On a facet's panel, the span its right axis takes, shared by every panel. */
  range2?: [number, number];
}

export function isChartValue(v: unknown): v is ChartValue {
  return typeof v === "object" && v !== null && (v as { __chart?: unknown }).__chart === true;
}
