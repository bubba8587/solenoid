---
aliases: ["Chart figures"]
tags: [spec, computation]
---
<!-- [[C137]] -->
<!-- [[C100]] chartIsAValue, [[C96]] chartOptionsAreMatplotlib, [[B2]] webTryDesktopFull, [[C71]] noBarEditing, [[C118]] formatTravelsWithValue, [[C26]] opArgDistinct, [[B18]] safeToShare, [[C114]] cardsView -->

# Spec: Chart figures

Serves [[C100]] chartIsAValue, [[C96]] chartOptionsAreMatplotlib, [[B2]] webTryDesktopFull, [[C71]] noBarEditing, [[C118]] formatTravelsWithValue (the Format Controller's `chart` family), and [[B11]] maximalMerge (the XY family). This spec defines the figure value, the nodes that produce it, the options string that configures it, and the renderers that draw it.

In Solenoid, a chart is a self-describing data object rather than a static drawing. Each figure node computes a compact figure value and sends it down a `chart` cable so any receiving surface—the node's own card, a Display node, the chart popup, or a Report embed—can render it at its own dimensions.

- **Values and helpers:** Figure values live in `src/graph/chartValue.ts` and `src/graph/mermaidValue.ts`, named colormaps and the heat scale in `src/graph/colormaps.ts`, and the `fmt` format spec parser in `src/graph/numberSpec.ts`.
- **Node classes and Rust bodies:** Every figure node class except Gantt lives in `src/graph/nodes/visual.ts` with its Rust body in `crates/solenoid-core/src/nodes/visual.rs` (including XY column mapping and XY merge). The Gantt node lives in `src/graph/nodes/gantt.ts` with its `gantt_card` body in `crates/solenoid-core/src/nodes/sched.rs`. The options grammar and Chart Builder target table live in `src/graph/nodes/chartOptions.ts`.
- **Renderers and surfaces:** `src/graph/components/chartView.tsx` exports the single renderer dispatcher (`ChartFigure`). Recharts renderers live in `chartRender.tsx`, CSS figures in `chartCards.tsx`, canvas figures in `chartCanvasViews.tsx`, `heatmapLayout.ts`, and `SurfaceView.tsx`, and Mermaid rendering in `MermaidView.tsx`. Surface integration lives in `ChartChip.tsx`, `ChartPopup.tsx`, `chartPopupStore.ts`, `DisplayNode.tsx`, and `inlineRefDisplay.tsx`.
- **External packages and inventory:** The Gantt layout and React figure follow their own contracts in `packages/gantt-layout/README.md` and `packages/gantt-react/README.md`. The full node inventory lives in `docs/node-coverage.md` § Output; this spec documents the mechanics.

## The values on the `chart` socket

- **Terminal values and socket typing:** Every figure node is terminal; it produces a new figure object and never passes its input object through. Socket acceptance follows [[socket-lattice]]: because `chart` is an object-family type, a `chart` output connects only to a `chart` input or a `trueany` input (Display, Report, Cable Switch, and Composite boundaries). The `chart` socket also carries two sibling brands outside this spec: `ImageValue` (`imageValue.ts`, used by the QR node and image inputs) and `SvgValue` (`svgValue.ts`, used by the SVG picker).
- **Brand checks and serialization:** Every consumer identifies a figure value by its brand field rather than by structural shape: `isChartValue(v)` checks `__chart === true`, and `isMermaidValue(v)` checks `__mermaid === true`. Both value types are flat and JSON-safe (plain objects, arrays, numbers, strings, booleans, and null), so they cross cables and React roots unchanged.

### `ChartValue`

| Field | Type | Meaning |
|---|---|---|
| `__chart` | `true` | Brand marker identifying a `ChartValue`. |
| `op` | `ChartValueOp` | Figure kind that selects the renderer (see Render dispatch). |
| `values` | `number \| number[] \| null` | Raw 1-D numbers to plot. Series figures render from this field; for payload figures it holds a summary (see the per-node table) that renderers ignore. |
| `series` | `{ name, values: (number \| null)[] }[]`, optional | Named series. Cartesian ops populate this field only when two or more numeric columns follow the label column, and `values` then mirrors the first series. Sparkline always populates one series. XY ops (Scatter, XY Line, Bubble) never populate this field because their series travel in the `xy` payload. |
| `labels` | `(string \| number)[]`, optional | Category labels (one per data point, taken from a Frame's column 0), displayed on the axis instead of 1-based indices. On Radar, this field holds the spoke names. |
| `payload` | `ChartPayload`, optional | Structured data for non-series figures. Its `kind` matches `op`. |
| `options` | `ChartOptions` | Parsed options object from the options string (see The options string). Figures without options carry `{}`. |
| `title` | string, optional | Display title resolved from the options `title`, then the node label, then the node's default name. It labels the popup header, the Report embed bar, and the chip; renderers never draw it inside the figure (the in-figure title comes from `options.title`; see Titles). |
| `unit` | string, optional | Shared unit display ID (such as `usd` or `km`) when every number column of a Chart's Frame carries the same unit. Currency signs appear on every value-axis tick (`$15M`, or `-$5M` with the minus sign outside the currency symbol, via `tickUnit` and `tickWithUnit`). Non-currency units are omitted from axis ticks because repeating a suffix like `40 km` on every tick wastes space; authors label non-currency units in axis or chart titles. The field stays unset if any number column lacks a unit or if two columns have different units, preventing an axis from claiming a unit that only some bars share ([[C25]] firstClassUnits). |

```mermaid
mindmap
  root(("a ChartValue"))
    ["__chart: the brand"]
    ["op: the figure kind,<br>picks the renderer"]
    ["values: the raw numbers"]
    ["series: two or more named series"]
    ["labels: one per data point"]
    ["payload: structured data<br>for the non-series figures"]
    ["options: the parsed options string"]
    ["title: popup, embed and chip only"]
```

`ChartValueOp` is the union of the Chart node's eleven ops (`column`, `bar`, `line`, `area`, `scatter`, `xyline`, `pie`, `radar`, `radialbar`, `funnel`, `bubble`, defined as the keys of `CHART_OP_META`) and the eighteen special ops in `CHART_SPECIAL_OPS` (`kpi`, `scale`, `proportion`, `sankey`, `surface`, `contour`, `waterfall`, `candle`, `boxplot`, `calheat`, `heatmap`, `quiver`, `record`, `overlay`, `gantt`, `ladder`, `forecast`, `usmap`). `chartValueOps()` enumerates all 29 ops at runtime, and `chartPopupCoverage.test.ts` verifies that every op reaches the shared popup path.

### Payloads

Every payload stores pure data rather than pixel geometry so each renderer can compute its own layout at any target size.

The figure value itself selects its renderer rather than the hosting surface ([[C100]] chartIsAValue):

- **Recharts (lazy chunk):** Interactive plots load in one lazy chunk ([[engineering#Heavy libraries load lazily]]).
- **CSS and SVG cards:** Structured payloads (KPI, Gauge, and Record views) render as plain DOM elements or SVG.
- **Supersampled 2-D canvas:** Data-heavy figures render onto a single `<canvas>` element regardless of point count and read theme colors from live CSS variables on each draw.
- **Responsive layout from data:** For example, the Gantt payload carries tasks, links, and non-working spans as date serials along with resolved view settings, and the layout engine computes pixel coordinates at the measured width so the same figure renders cleanly in a chip, Display, popup, or Report.

| `kind` | Fields |
|---|---|
| `kpi` | `value: number \| null`, `prev: number \| null`, `unit: string` (suffix appended after the number), and `goodUp: boolean` (whether an increase is favorable). |
| `scale` | `style: "dial" \| "bar"`, `value`, `target: number \| null`, `min`, and `max`. Dial style pins `min 0`, `max 1`, and `target null`. |
| `proportion` | `layout: "treemap" \| "waffle"`, `names: string[]`, and `values: number[]`. |
| `sankey` | Parallel arrays `sources: string[]`, `targets: string[]`, and `values: number[]`, where flow `i` runs from `sources[i]` to `targets[i]` with magnitude `values[i]`. Nodes are the unique names across both ends in first-seen order. |
| `forecast` | `days: number[]` (date serials), `high`, `low`, `rainMm`, `rainPct: (number \| null)[]`, `conditions: string[]` (Open-Meteo WMO descriptions), `unit: "C" \| "F"`, and `today: number` (the local calendar day at the forecast location derived from the reply's `utc_offset_seconds` so the marked column matches the Daily Frame's current day, falling back to the local day if the reply omits an offset; the card recomputes at midnight rollover via `volatileDates.ts`). The Weather card builds this payload in TypeScript (`forecastChart` in `weatherProvider.ts`) from its Daily Frame rather than in the Rust core. `ForecastView` (`forecastView.tsx`, SVG) renders one column per day with its weekday and sky icon (from `CardArt.tsx`), an amber-to-blue high-to-low temperature band with daily labels, and bottom rain bars where the wettest day shows `mm`; days before `today` fade and today's column is shaded. Narrow columns progressively drop weekday names, labels, and icons by width while keeping the hottest high and coldest low, and typography and icons scale with box size up to 1.7×. |
| `surface` | `xs: number[]`, `ys: number[]`, `z: (number \| null)[][]` where `z[iy][ix]` is the height at `(xs[ix], ys[iy])` and `null` marks a hole, plus `yaw` and `pitch` in degrees. |
| `contour` | `xs`, `ys`, and `z` matching Surface, plus `levels` for the iso-line count. |
| `waterfall` | `names: string[]`, `values: (number \| null)[]` (signed deltas where `null` is an unknown step), and `total: boolean` (whether to append a computed Total bar). |
| `candle` | `labels: string[]` alongside parallel `(number \| null)[]` arrays `open`, `high`, `low`, and `close`. |
| `boxplot` | `boxes: { name, lo, q1, med, q3, hi, outliers: number[] }[]`. |
| `calheat` | `period: "day" \| "week" \| "month" \| "year"`, `days: number[]` (unique ascending whole date serials representing each day, ISO-week Monday, first of the month, or January 1), and parallel `values: number[]` holding each period's total. |
| `heatmap` | Row-major `z: (number \| null)[][]` (`null` marks a gap), `rows` and `cols: string[]` labels, plus optional `totalRows?` and `totalCols?` set only when the table was truncated to `HEATMAP_MAX` (400) rows or columns. |
| `usmap` | `scope: "lower48" \| "all50"`, `lat` and `lon: number[]` (one pin per drawn row in row order), optional `text?: string[]` (pin labels), optional `c?: (number \| null)[]` (a numeric value or an index into `cCats` for text color columns), optional `cCats?`, `cRange?: [lo, hi]`, `s?: (number \| null)[]`, `sRange?`, `names: { c?, s?, text? }` (column names for tooltips and legends), and `skipped` (count of rows lacking finite in-range coordinates). |
| `quiver` | Same-shaped `(number \| null)[][]` matrices `u` and `v` giving the x and y vector components for each cell. |
| `record` | Structured card, board, gallery, or list payload (see The Record figure). |
| `overlay` | `series: OverlaySeries[]` and optional `labels?: (string \| number)[]`. Each `OverlaySeries` is `{ name, kind: "line" \| "area" \| "column" \| "bar", values: (number \| null)[], color?, markersize?, linewidth?, alpha?, marker?: boolean, secondary?: true }`, with `secondary` set when the source's `secondary_y` selects that series. |
| `xy` | `series: XYSeries[]`, optional `xcats?: string[]` (set when x is a text column, with each x value storing an index into `xcats`), optional `xDate?: true` (set when x is a date column, with each x value storing a date serial), and `names: { x?, y?, s?, c?, text? }` (column names for tooltips and colorbars). Each `XYSeries` is `{ name, points: (XYPoint \| null)[], line: "solid" \| "dashed" \| "dotted" \| "dashdot" \| "none", marker: boolean, color?, markersize?, linewidth?, alpha?, sRange?, cRange?, cCats? }`, storing points in row order with `null` as a gap; each `XYPoint` is `{ x, y, s?, c?: number \| string, text? }`. `sRange`, `cRange`, and `cCats` span all series from the same source. Chart emits this payload with op `scatter`, `xyline`, or `bubble`, and an XY Merge Plots emits it with op `overlay`. |
| `ladder` | `LadderPayload` as computed by [[frame-verbs#Choice Ladder]]: `options` in rank order (`name`, `score`, `costs` per resource, `value` per criterion), `criteria`, `resources` (`name`, `limit`, `floor`—both `null` for a rough cost—and the cost column's `format`), `states` (`id`, `depth`, `share` of flow, `taken`, `end`), `edges` (`from`, `to`, `pick`, `share`, `kind`: `clear`, `close`, `chosen`, `passed`, `must`, `required`, or `quota`, plus `struck` for options passed over and `conflicts` for options clashing with the pick), `main` (the main line's edges), `choices`, and `ruledOut` (names excluded before building the ladder). |
| `gantt` | `GanttPayload` from `@solenoid/gantt-layout`: tasks in depth-first WBS order, links, non-working spans, weekend days, holidays, `today`, `statusDate`, `projectStart`, `projectFinish`, per-task predecessor text, and resolved `view` options. The package README owns the full field list. |

### `MermaidValue`

A `MermaidValue` has the shape `{ __mermaid: true, source: string, title?: string }`. The `source` field stores Mermaid diagram text, and `title` uses the Mermaid node's label or defaults to `"Diagram"`. It travels on the same `chart` socket as `ChartValue`.

Tests:

- `chartValue.test.ts` verifies the chart value shape and ops.
- `chartLabel.test.ts` verifies `sanitizeChartLabel`.
- `chartPopupCoverage.test.ts` verifies that every op reaches the popup.

## The figure nodes

- **Caching and output:** Each figure node computes its value inside `data()`, caches it on the node (`cachedChart`, `cachedPayload`, or `cachedResult` along with `cachedSeries` and `cachedLabels`) for its card, and outputs it on `chart` (Mermaid outputs on `diagram`). Cards never invoke `data()` directly; they read from the cache.
- **Wired blank vs. unwired:** Throughout this spec, "wired blank" means a connected cable carrying null. `readInput` always distinguishes a wired blank from an unwired socket: an unwired socket falls back to the card's literal value, whereas a wired blank does not.

| Node | Inputs | Emits `op` | `values` | Options |
|---|---|---|---|---|
| Sparkline | `values` (number list) | `line` or `column` | the known numbers | none, `{}` |
| Chart | `values` (Data: Frame, Cube, list, or number, received raw), `options` | its op | first series (for an XY op: the first series' y values, with gaps as null) | yes |
| Merge Plots | `p0`, `p1`, … (charts), `options` | `overlay` | null | yes |
| Histogram 1-D | `values`, `bins`, `options` | `column` | bin counts | yes |
| Histogram 2-D | `values` (X), `bins`, `y`, `ybins`, `options` | `heatmap` | null | yes |
| Gauge, Dial | `value`, `options` | `scale` | the value | yes |
| Gauge, Bar | `value`, `target`, `max`, `options` | `scale` | the value | yes |
| KPI | `value`, `prev` (Prior), `options`; `unit` and `goodUp` on the card | `kpi` | the value | yes |
| Proportion | `frame` (Label + Value), `options` | `proportion` | the values | yes |
| Sankey | `frame` (From + To + Value), `options` | `sankey` | the flow values | yes |
| Surface (3-D view) | `z` (table), `xs`, `ys`, `options` | `surface` | null | yes |
| Surface (Flat view) | `z`, `xs`, `ys`, `levels`, `options` | `contour` | null | yes |
| Waterfall | `frame` (Label + Delta), `options` | `waterfall` | the known deltas | yes |
| Candlestick | `frame` (Date + OHLC), `options` | `candle` | the known closes | yes |
| Boxplot | `values` (Frame or list, received raw), `options` | `boxplot` | null | yes |
| Calendar Heatmap | `frame` (Date + Value), `options` | `calheat` | the values | yes |
| US Map | `frame` (Lat + Lon), `options`; Lower 48 or All 50 on the card (`scope`) | `usmap` | null | yes |
| Heatmap | `values` (Frame, table, or list, received raw), `options` | `heatmap` | null | yes |
| Record | `frame`, `rows`, `by` (Board only), `layout` (all but Cards), `options` | `record` | null | yes |
| Vector Field (Quiver) | `u`, `v` (tables), `options` | `quiver` | null | yes |
| Gantt | `schedule` (Cube), `baseline` (Cube), `holidays` (date list), `weekend_code`, `status` (date), `options` | `gantt` | null | yes |
| Choice Ladder | `frame` (Options), `weights`, `limits`, `close`; outputs `frame` (Plan) and `chart` | `ladder` | null | none, `{}` |
| Mermaid | `source` (string) | MermaidValue | n/a | n/a |

When neither the options `title` nor the node label is set, each node uses its default title: Sparkline `"Sparkline"`, Chart `"Chart"`, Merge Plots `"Merged Plot"`, Histogram `"Histogram"`, Gauge `"Gauge"`, KPI `"KPI"`, Proportion `"Proportion"`, Sankey `"Sankey"`, Surface `"Surface"` or `"Contour"`, Waterfall `"Waterfall"`, Candlestick `"Candlestick"`, Boxplot `"Boxplot"`, Calendar Heatmap `"Calendar Heatmap"`, US Map `"US Map"`, Heatmap `"Heatmap"`, Record `"Record"`, Vector Field `"Vector Field"`, Gantt `"Gantt"`, and Choice Ladder `"Choice Ladder"`. Nodes without an options input derive their title from the node label alone.

### Sparkline

The Sparkline node supports ops `line`, `column`, and `winloss` (`SPARKLINE_OP_META`), loading legacy saves with `bar` as `column` and `area` as `line`.

- **Gaps and signs:** Every cell that is not a finite number becomes a null gap rather than zero. Win/Loss maps each finite cell to its sign (`-1`, `0`, or `1`) and emits op `column`.
- **Output shape and downstream rendering:** The emitted `ChartValue` stores `series: [{ name, values }]` with gaps preserved and `values` containing only finite numbers. The Sparkline card draws its own axis-less figure (see What each card draws), while the value on the cable carries no sign colors so downstream surfaces render it as an ordinary single-series chart with axes.

### Chart

The Chart node plots a Frame, Cube, table, list, or scalar as one of eleven chart types across three families.

- **Op selection:** The Chart card selects an op in two steps: a family dropdown (Cartesian, XY, or Categorical, derived from `CHART_OP_META`'s `group`) narrows a type dropdown, and switching families jumps to that family's first type. The type selector sets the node's accented `op`, while the family selector acts strictly as a filter ([[C26]] opArgDistinct). Both derive from `CHART_OP_META` so they never drift from Add-menu rows ([[engineering#One declaration per fact]]). Because every op reads the same `values` socket, switching ops triggers only a recompute.
- **XY family design:** Scatter, XY Line, and Bubble remain three distinct types grouped into one XY family separate from category-axis charts ([[B11]] maximalMerge). They share the numeric plane and differ only in defaults (line style, markers, and default column roles for x, y, and size). Folding them into a single Scatter type with settings was rejected because users search for connected scatter and bubble by name; grouping them communicates their shared plane without hiding those names. Reopen this choice if the XY types' defaults converge until their names no longer represent distinct starting points.
- **No combined bars-and-lines type:** The Chart node has no built-in Composed type; combined bar-and-line figures use Merge Plots over a Column chart and a Line chart ([[B11]] maximalMerge), so a Frame containing both bars and lines splits into two Chart nodes first. A dedicated Composed type would duplicate a narrower subset of Merge Plots. Reopen if single-Frame bar-and-line charts prove common. The Chart Builder lists Merge Plots under Cartesian.
- **Raw input normalization:** The Chart node's `data()` reads `values` raw (`rawInputs`) so coercion does not widen a wired list into a single Frame row; Boxplot keeps its input raw for the same reason.
  - A Cube object is flattened to a Frame of its scalar columns via `flatCubeToFrame(cube, "scalar")`, skipping list and table columns that cannot be plotted.
  - A table object (such as an HSTACK matrix) becomes a Frame of columns typed by their cells and named by position via `frame_from_rows`, while a single-row table is read as the list of that row.
  - Because the Chart node belongs to the error guard's see-errors set, it still runs on errors and treats a top-level `SolError` on `values` as no data.
  - Every non-finite cell becomes null in place so category labels remain aligned with rows.
- **XY ops (`scatter`, `xyline`, `bubble`):** `build_xy` transforms the input object into an `xy` payload (see XY plots below), and the Frame-orientation bullets below do not apply.
- **Frame orientation (`plotby`):** The `plotby` option mirrors Excel's `PlotBy` setting. Reading by columns treats each numeric column as a series down the rows; reading by rows treats each row as a series across the numeric columns. When `plotby` is unset, Radar reads by rows (so a Decision Matrix row plots as one option scored across criteria) and every other op reads by columns (while setting `plotby=rows` on a Pie lets a Slicer-selected row render one slice per column). Orientation always follows the configured rule rather than guessing from Frame dimensions ([[B17]] typedValueModel), avoiding Excel's automatic row/column flipping whenever a filter changes row count. XY ops ignore `plotby`.
- **Small multiples (`facet` and `wrap`):**
  - *Cartesian and categorical ops:* On Column, Bar, Line, Area, Pie, Radar, Radial, and Funnel, the `facet` option names a column whose formatted values split the Frame into groups in first-seen order. Each group runs through `frame_series` with the facet column removed (since its value is constant within the panel and appears in the panel title). The Chart node emits `{ kind: "facet", by, panels: [{ title, values, labels, series }], range }`, where `range` spans every panel's values (including zero, and using stacked sums when stacked) so all panels share a comparable scale. `FacetView` arranges panels in a grid (`wrap` panels per row, or as close to square as fits), pinning Column, Bar, Line, and Area panels to `range` unless `ymin` or `ymax` overrides it, and rounding pinned bounds outward to tick steps via `niceBounds` so every panel ends on a clean tick. Naming a column missing from the Frame returns `#REF!` naming that column.
  - *XY ops:* Scatter, XY Line, and Bubble facet via `xy_facet`. Each group runs through `build_xy` to build its own `xy` payload, and the facet payload records shared `range` (y span) and `xrange` (x span, omitted for categorical x). `FacetView` pins every panel to those spans with 1/20 padding on each side so edge markers stay unclipped, and Bubble size and color scales span all panels uniformly.
  - *Waterfall:* Waterfall facets via `waterfall_facet`, rendering one bridge per group using the first remaining column for steps and the second for amounts. Each panel payload carries the shared `range` across all groups' running totals so every bridge uses the same scale. Other payload figures do not support faceting yet.
- **Frame by rows:** When a Frame is read by rows, a text, date, or logical first column names each row (matching Heatmap), whereas a numeric first column is plotted as data and rows are named `Row N`. Consequently, a facet panel whose row-naming column was the facet column plots every remaining numeric column as a value. `labels` holds the names of the numeric columns read, and each row becomes a series named by its formatted first-column cell with one value per label. `series` is populated only for two or more rows, with `values` holding the first row. A Pie read by rows with no `title` uses its row's name as its title.
- **Single-series rule for Pie:** A Pie chart draws only one series. If its input object contains two or more series (multiple rows when read by rows, or multiple numeric columns when read by columns), the Chart node returns `#VALUE!` `"A pie draws one series, but the data has N rows: keep one, or draw a pie for each with facet"`, instead of silently dropping extra series as Excel does. Use `facet` to draw one pie per row or per group. In row mode, `secondary_y` names rows just as it names columns in column mode.
- **Frame by columns (two or more columns):** Column 0 is always the label column, formatted by `formatFrameCell` using that column's own format ([[C118]] formatTravelsWithValue: a PIVOTBY month grouping with `MMM YYYY` formats axis ticks as `Mar 2026`, unformatted dates render as date text, and errors render as their error codes). All numeric columns after column 0 become series, while non-numeric columns are skipped. `series` is populated only when two or more numeric columns exist; `values` mirrors the first series.
- **Shared value-axis unit (`unit`, `shared_unit`):** When every numeric column in the Frame shares the same unit, its display ID is attached to `unit` on the `ChartValue` so Column, Bar, Line, Area, and facet figures can format currency ticks.
- **Single-column Frame, plain list, and scalar:** A one-column Frame plots positionally with `values` set to that column. A plain list sets `values` to the list with non-finite entries replaced by null, and a scalar sets `values` to that number.
- **Dates as values:** A plain list of dates or a one-column date Frame returns `#TYPE!` instructing the user to place dates in column 0 so they plot along the x axis. Dates in column 0 of a Frame and in the x column of an XY chart plot on a date axis; plotting dates as y-axis values requires a date y axis, which is deferred.
- **Options parsing and default axis titles:** The Chart node parses a wired options string, treats a wired blank as no options, and falls back to the inline literal for any wired non-string. Options are parsed before reading data so XY ops can resolve named columns. On Bubble—and on Scatter or XY Line when options name `x`—an unset `xlabel` defaults to the x column name and an unset `ylabel` defaults to the y column name when a single y column is present; naming `y` alone sets the default `ylabel`.

### References

Any Chart node with axes (the Cartesian and XY families) exposes a **References** input that accepts a Frame of reference lines, points, and shaded areas.

- **Row interpretation (`read_chart_refs`):** Columns are matched by name case-insensitively. A row with only `x` draws a dashed vertical line, a row with only `y` draws a dashed horizontal line, and a row with both `x` and `y` draws a reference point. Any row specifying `x2` or `y2` draws a shaded area (`refShape`) bounded horizontally by `x` and `x2` and vertically by `y` and `y2`: all four define a box, `x` and `x2` alone define a full-height band, and any omitted bound extends to the plot edge (for instance, `x`, `x2`, and `y` shade the region above `y` between `x` and `x2`). Area bounds may appear in either order, and rows with no position coordinates are skipped. These map directly to Recharts' ReferenceLine, ReferenceDot, and ReferenceArea. Optional `label` and `color` columns style the marks; labels display on lines and points, not on areas. The resolved rows travel on the `ChartValue` in `refs` so Merge Plots, Display, the popup, and Reports all render them, and Merge Plots combines `refs` from all sources.
- **X-axis positioning:** On numeric and date axes, `x` is interpreted as a number or date serial. On category axes (Line, Area, Column, Bar, and category Merge Plots), `x` resolves to a category by exact label match, by a date serial matching a formatted label, or by 1-based position when no labels exist (`categoryAt`); an unmatched `x` draws nothing. On a horizontal Bar chart, categories run along the y axis, so `x` references cross horizontally.
- **Appearance:** Reference lines render as 1 px dashed strokes, points render as 3 px dots labeled above, and areas fill at 16% opacity behind the data, clipped to the plot bounds. Colors accept palette slot names (which track theme changes) or any CSS color, defaulting to axis ink. Vertical line labels align near the top—to the right of the line by default, flipping left if right placement would clip past the plot or cross another line while left placement is clear, and stepping downward to avoid label overlap. Horizontal line labels appear at the left end of the line.
- **Why references arrive as a Frame:** Delivering references through a Frame cable rather than inside the options string allows users to edit, sort, filter, or compute reference thresholds dynamically.

### XY plots

Scatter, XY Line, and Bubble plot points on a numeric plane. Rather than adding separate sockets for each aesthetic channel, options name the Frame columns for x, y, size, color, text annotation, and series grouping ([[C96]] chartOptionsAreMatplotlib). Because many Frames do not follow a fixed "first column is x, rest are y" layout—for example, a parametric `t, x, y` Frame or a Frame with label and size columns—explicit pandas-style column roles match familiar conventions. Naming a column absent from the Frame always returns an error rather than silently ignoring a misspelled name and drawing a misleading chart. Reopen this design if chart options later become per-type fields with column pickers. `build_xy(op, input, options)` maps inputs as follows:

- **List and scalar inputs:** A plain list plots at `x = 1, 2, 3, …` with non-finite cells as gaps, and a single number plots as one point at `x = 1`. Both produce one series named `""`.
- **Frame column roles:** Options `x`, `y` (comma-separated list), `s` (size), `c` (color), `annotate` (point text), and `by` (series grouping) match Frame columns trimmed and case-insensitively; any unmatched name returns `#REF!` naming the role and column. Unassigned roles fall back by position: Scatter and XY Line assign `x` to the first unclaimed column of any type and `y` to all remaining numeric columns, while Bubble assigns `x`, `y`, and `s` to the first, second, and third unclaimed numeric columns (a single numeric column plots at `(x, x)`). A non-numeric `y` or `s` column returns `#TYPE!`, and a Frame with no `y` column produces null.
- **X-axis types:** A numeric `x` column uses raw numbers. A date `x` column stores date serials and sets `xDate`, producing a date axis spanning the exact data range: ticks fall on January 1 every 1, 2, 5, 10, 20, or 50 years for spans of three years or more, and on month starts for shorter spans (`dateTicks`), formatted as `YYYY` or `MMM YYYY`, with tooltips formatted as `DD-MMM-YYYY`. Any other column type formats cells to text and maps each to its index in `xcats` (unique strings in first-seen order) for a categorical x axis.
- **Row filtering:** Any row with a non-finite `x` or `y` becomes a null gap. `s` retains finite numbers, `c` retains finite numbers from numeric columns or formatted text otherwise, and `annotate` retains non-empty formatted text.
- **Series splitting (`by`):** The `by` option names a column to split series on, such as `by=Region` in the options string. Without `by`, each `y` column produces one series named after that column. With `by`, each `y` column splits into one series per distinct formatted value of the `by` column (with null grouped as `—`), preserving row order within each group and emitting series in first-seen group order. With one `y` column, series take the group name (such as `East`); with multiple `y` columns, series are named `y · group` (such as `Sales · East`).
- **Lines, markers, and edge spacing:** `line` uses `linestyle` when set, defaulting to `solid` on XY Line and `none` on Scatter and Bubble. Scatter and Bubble draw markers unless `marker` is turned off; XY Line follows `marker` when set and otherwise shows markers only for a single series (matching Line). Each series' `marker` is a boolean or shape (`marker_for`). Across every chart kind, markers render as solid fills in the series color and alpha (`lineDot`, `MarkerSymbol` in `chartRender.tsx`), never Recharts' default white-centered ringed dots. Because the final x label on Line and Area centers on the plot's right edge, the right margin reserves half its width (`edgeRoom` in `chartCore.ts`; XY charts measure their last tick). Short category axes display every label only if they fit without overlap, otherwise showing every k-th label starting from the first (`categoryInterval`).

### Merge Plots

The Merge Plots node combines multiple planar chart objects onto one shared coordinate plane.

- **Plot sockets and node options:** Plot inputs are keyed `p0`, `p1`, …; `nextInputId` keeps keys unique across removals, and loading a graph rebuilds the exact saved keys so cables remain aligned (`valueKeys`). A new card begins with two plot rows. Merge Plots keeps only the options the Chart Builder offers it (axes, limits, title, font size, and line width) and drops any typed `alpha`, `markersize`, `color`, or `marker` so each input plot retains its own styling.
- **Input validation:** Walking plot rows in order, empty rows and non-chart objects are skipped. If any input chart's `op` is outside `PLANAR_OPS` (`nodes/visual.rs`: `line`, `area`, `column`, `bar`, `scatter`, `xyline`, `bubble`), the node returns `#TYPE!` `"Plot N is a OP chart, which has no x/y plane to overlay"`, naming the first invalid row.
- **Category-plane merge (`overlay`):** When no input carries an `xy` payload, each source series becomes an `OverlaySeries` with `kind` set to the source's `op`, inheriting the source's `color`, `markersize`, `linewidth`, `alpha`, and `marker`, and setting `secondary` when the source's `secondary_y` is `True` or names that series. A source without `series` contributes one series from `values` named after the source's `title`. The merged `labels` array is the union of all sources' labels in first-seen order, preserving duplicate slots when a single source repeats a label; labeled sources align their values onto that merged list (leaving blanks where absent), while unlabeled sources keep positional indexing.
- **Numeric-plane merge (`xy`):** When any input carries an `xy` payload (Scatter, XY Line, or Bubble), Merge Plots produces an `xy` payload placing every series on one numeric plane (`source_as_xy` in plot order, taking `xcats` from the first source that defines them and enabling a date axis when every source uses one). All sources' reference rows concatenate into the merged `refs` in plot order.
  - XY sources contribute their series unchanged, naming a single-series source by its `title`.
  - Line and Area sources convert to solid-line series using numeric labels (or 1-based positions `1, 2, 3, …`) as x coordinates and preserving their `marker` setting; Area sources lose their fill.
  - Column or Bar sources return `#TYPE!` `"Plot N is a column chart; bars can't share an x/y plane with a scatter or XY line"`, and Line or Area sources with text labels also return `#TYPE!`.
  - Each converted series inherits its source's `markersize`, `linewidth`, and `alpha`, and inherits `color` when the source has a single series.

### Conditional Regions

The Conditional Regions node (`conditional_regions` in `nodes/visual.rs`) evaluates a Frame of points (column 0 as x, column 1 as y) against marked regions of a Scatter, XY Line, or Bubble chart and outputs a Frame containing the original x and y columns followed by a result column named uniquely via `makeHeaders`.

- **Modes (`op`):** The hoisted op toggle on the card switches between Boolean (checkbox, `op: "bool"`, default), Labels (`Aa`, `op: "text"`), and Values (`#`, `op: "num"`).
  - Boolean outputs a logical `in` column containing TRUE for points in TRUE-marked regions and FALSE for points in FALSE-marked regions.
  - Labels adds a Labels text-list input and outputs a text `label` column with the region's assigned item from that list.
  - Values adds a Values number-list input and outputs a number `value` column from that list.
  - In all three modes, points in unmarked regions or rows with a blank x or y output blank.
- **Margin column (`margin`):** When **Margin** is checked, the node appends a numeric `margin` column holding the straight-line distance in chart units from each point to the nearest boundary segment where the output changes, or blank if no boundary changes the output (`flip_pieces` splits every curve and extended reference line at intersections and keeps segments whose immediate opposite sides produce different outputs).
- **Errors and blanks:** Any chart other than Scatter, XY Line, or Bubble returns `#TYPE!`. A points Frame with fewer than two columns returns `#VALUE!`. Missing chart or missing points output blank.
- **Region boundaries (`chart_cuts`):** Each chart series defines a polyline—in row order with gaps preserved for XY Line, or sorted by x for Scatter and Bubble. Open polylines extend straight past both endpoints along their end segments (`tails`) so they partition the entire plane, whereas closed loops have no tails. Reference rows with only `x` add vertical lines and rows with only `y` add horizontal lines; reference points, bands, and boxes do not partition the plane. The card displays the resolved cuts from `cachedCuts`.
- **Region keys and stored marks (`region_key`):** A point's key encodes the count of vertical reference lines at or left of the point, the count of horizontal reference lines at or below it, and one digit per series (`1` if a vertical ray upward from the point crosses that series an odd number of times, indicating a point below a curve or inside a loop).
  - Boolean mode stores marks in `regionMarks` as `key → true | false`, and clicking a region cycles through unmarked, TRUE, and FALSE.
  - Labels and Values modes store marks in `regionLabels` and `regionValues` as `key → the item's place in the list`, and clicking cycles through unmarked and each list item in order; an index beyond the list's end behaves as unmarked.
  - Because the three maps are stored separately, switching ops preserves marks for every mode. Adding or removing a cut line renumbers keys, which shifts existing marks onto different regions.
- **Points on a boundary:** A point within 1e-9 of the largest coordinate of any line samples the regions immediately adjacent in all eight directions. In the default `≤` mode (`mode: "inclusive"`), the point inherits those adjacent markings (preferring TRUE, or the earliest listed item when regions disagree, and blank when none are marked). In `<` mode (`"strict"`), any point on a line evaluates to blank.
- **Performance on large inputs ([[engineering#Performance]]):**
  - Curve segments are bucketed by x-span into a `SegIndex` built once per evaluation so region-key lookups and on-line checks inspect only covering segments (wide segments such as extended tails are checked everywhere). During Margin splitting, curve segments intersect only overlapping buckets while horizontal reference lines test all segments.
  - Margin boundary pieces are indexed in a spatial `PieceGrid` covering the points and curves so each point searches outward until no farther cell can hold a closer piece, while reference-line and tail pieces are measured against every point.
  - The card plots at most one dot per 2 px cell per color, derives axis bounds from the point extremes, and resolves hover regions from its shading grid (querying the core only on click). Hover state lives in a dedicated store subscribed to only by the shading overlay so pointer motion redraws only the highlight tint.
- **Card rendering (`RegionsFigure` in `chartRender.tsx`):** The card renders the chart without its original markers via `XYView`'s `under` and `over` layers. Marked regions are shaded on a 3 px grid of keys from `coreRegionKeys` (calling the core's `region_keys`): green and vermilion in Boolean mode, or categorical palette colors in list order with a legend below the plot in Labels and Values modes, while all chart and reference lines draw in neutral ink. The hovered region is tinted, scatter-joined lines and extended tails draw dashed, axes expand to include every point (`extent`), and each point draws in its output color (as a hollow ring when lying on a boundary line).

### Histogram

The Histogram node bins numeric inputs into 1-D column counts or 2-D heatmap grids (`histogram_bins` and `histogram2d` in `nodes/visual.rs`).

- **1-D binning:** A non-finite `k` or `floor(k) < 1` returns `#DOMAIN!` `"Bins must be 1 or more"`. The bin count is `floor(k)` clamped to 100, and a wired blank `bins` produces an empty figure. Only finite numbers are binned; an input with no finite numbers produces `[]`, and equal minimum and maximum values place all counts into bin 0. Otherwise `equal_width_bins` partitions `[min, max]` into equal-width bins with lower edges `min + i · w`, assigning each value using those exact floating-point edges (so a value equal to an edge falls into that edge's bin regardless of how `(x - min) / w` rounds), with the final bin closed on the right.
- **2-D mode:** In 2-D mode, Histogram pairs X and Y by index, retains pairs where both values are finite, bins both axes identically (each clamped to 1–100), and emits a `heatmap` payload matching matplotlib's `hist2d`. `z[iy][ix]` holds bin counts, `rows` and `cols` hold lower y and x bin edges rounded to three significant figures, and defaults `origin=lower` and `aspect=auto` orient y upward and stretch bins to fill the plot unless overridden in options.
- **Switching modes:** Switching between 1-D and 2-D adds or removes the `y` and `ybins` inputs while keeping Options last. Before removing any input, the component prunes its connected cables ([[input-cable-pruning#The ordering rule]]).

### Gauge

The Gauge node switches between `dial` and `bar` via a segmented `mode` toggle ([[C26]] opArgDistinct).

- **Inputs and mode switching:** Both modes accept `value` and `options`. Bar mode adds `target` and `max`; switching back to Dial prunes those cables before removing the sockets. Literal defaults are value 0, target 80, and max 100.
- **Payloads:** Dial emits `{ style: "dial", value, target: null, min: 0, max: 1 }`. Bar emits `{ style: "bar", value, target, min: 0, max }`; `max` falls back to the card literal (default 100) even when wired blank because it defines the track scale, whereas `value` and `target` are data inputs where a wired blank produces null.

### Gauge dial

The dial displays its `0%` and `100%` labels in a row below the arc, clear of the arc endpoints. Inside a host with an explicit height (such as a resized Display or Dashboard box), the dial and its percentage text scale to fill the box; without an explicit height, the dial keeps its default card size.

### KPI

The KPI node displays a single headline metric and an optional comparison against a prior value.

- **Inputs and defaults:** `value` and `prev` are read via `readInput`. On a new card, Value starts at 0 and Prior starts blank with 0 shown as an Example placeholder ([[D96]] emptySlotShowsItsValue), so a KPI with no Prior displays no comparison rather than comparing against 0. `unit` is a text field on the card, `goodUp` is a card flag (on by default), and a wired blank `prev` produces null (no comparison).
- **Formatting:** Both the headline value and the absolute change use the format attached to the KPI's Value input—either a docked Format Controller or one inherited upstream through passthroughs (`resolveRefAnnotation(kpi, "value")`)—on the KPI card itself and on every embedding surface such as a Report or Dashboard box (`ChartFigure`'s `valueFormat`), defaulting to General when unformatted. Percentage change displays to one decimal place.
- **Unit awareness ([[C25]] firstClassUnits):** A value carrying a unit formats with that unit automatically even without a Format Controller (for example, summing a dollar column formats as `$1,200,000`). The payload stores the unit in `valueUnit`, and a format on the Value input inherits it when the format specifies no unit of its own (so a Millions scale formats as `$46.2M`). A unitless Prior is interpreted in the Value's unit, a Prior with a compatible unit converts into the Value's unit, and a Prior with a different dimension or currency returns `#UNIT!` naming both (`kpi_units` via Measure's `meet`), replacing the entire figure with the error.
- **Collapsed card:** When collapsed, a KPI card renders on a single line with its value slightly larger than a plain scalar, colored by trend direction (green for favorable, red for unfavorable, or neutral without a Prior) followed by the trend arrow (`kpiTrend` in `chartCards.tsx`). The collapsed card expands horizontally to fit the line with at least the 68 px square minimum used by other glance cards, and the full KPI figure renders only while the card is expanded (`KpiNode.tsx`).

### Frame-fed payload figures

Proportion, Sankey, Waterfall, Candlestick, and Calendar Heatmap read their Frame input via `readFrame`; any non-Frame object behaves as having no columns. Two shared column readers in `nodes/visual.rs` extract cell values: `col_strings` formats each cell via `formatFrameCell` (with blanks as `""`), and `col_numbers` keeps finite numbers or text parsing as finite numbers and converts everything else to null.

- **Proportion:** The Proportion node reads names from column 0 and values from column 1 (or column 0 if only one column exists), replacing null with 0. Toggling the layout (`treemap` or `waffle`) only recomputes the figure without changing sockets.
- **Sankey:** The Sankey node reads sources from column 0, targets from column 1, and values from column 2 (replacing null with 0). `merge_flows` sums duplicate From/To pairs into one flow per pair in first-seen order. `acyclic_flows` then walks the merged flows: blank endpoints, self-loops, and non-positive values stay in place untouched, while any flow whose target can already reach its source closes a cycle and is dropped (counted in `droppedLoops` and displayed beneath the figure as `"N looped flows dropped"`). If at least one flow was dropped and no drawable flow remains, the node returns `#SHAPE!` `"The flows form a loop; a Sankey needs a direction"`.
- **Waterfall:** The Waterfall node reads names from column 0 and deltas from column 1, preserving null cells as gaps and always setting `total` to true.
- **Candlestick:** The Candlestick node emits null when the Frame has no columns, and returns `#SHAPE!` `"Candlestick needs Open, High, Low and Close columns (a date column first is optional)"` for fewer than four columns. With five or more columns, column 0 provides text axis labels and columns 1–4 provide OHLC; with exactly four columns, all four are OHLC and labels default to `"1"`, `"2"`, ….
- **Calendar Heatmap:** The Calendar Heatmap node reads column 0 raw so dates remain serials, dropping rows without a finite date and flooring each serial with `floor(serial)`. Each day sums its matching rows: a row adds its column 1 number when column 1 is number-typed and the cell is finite, or adds 1 otherwise, so blank values count rows and a Frame of dated entries (with a text column 1 or only one column) counts entries per day. Days are emitted once each in ascending date order, and the renderer still sums any repeated days passed directly. The `period` option (`day`, `week`, `month`, or `year`; defaulting to `day` if unset or unrecognized, exposed as Group by in Chart Builder) aggregates totals into ISO weeks (Monday–Sunday keyed by Monday), months, or years keyed by their first day (`calendar_period_start`), and the chart's `values` hold those period totals.

### US Map

The US Map node (`us_map` in `nodes/visual.rs`, rendered by `components/usMapView.tsx` using geometry in `geo/usMapLayout.ts` and `geo/albersUsa.ts`) plots one pin per row of a Frame on a US map.

- **Column mapping and validation:** Latitude and longitude columns come from `lat` and `lon` options (plotly's `scatter_geo` names), falling back to the first column named Lat or Latitude and the first named Lon, Lng, Long, or Longitude (case-insensitively). `c` colors pins (categorically on the palette with a legend for text columns, or continuously on `cmap`, defaulting to viridis with a colorbar, for numeric columns), `s` scales pin radius from 2.5 to 9 px across a numeric column's range, and `annotate` labels pins (defaulting to the first text column that is neither a coordinate nor `c`). Naming a missing column returns `#REF!`, as does a non-empty Frame with no discoverable coordinate columns. A text `s` column returns `#TYPE!`. Rows with blank, non-numeric, or out-of-range coordinates draw no pin and increment `skipped`.
- **Scope:** Lower 48 (default) draws the contiguous states and DC; All 50 adds Alaska and Hawaii in insets. `scope` is a card toggle without a socket rather than an option or op because users do not search the Add menu for `"Lower 48"` ([[C26]] opArgDistinct).
- **Projection:** `albersUsa` implements d3-geo's `geoAlbersUsa` directly (verified against d3 to 0.01 px in `usMapLayout.test.ts`) so its 975×610 coordinate box matches us-atlas's pre-projected boundaries. Each coordinate routes to the first of the lower-48, Alaska, and Hawaii conic boxes that contains it, matching d3. On Lower 48, coordinates routing to an inset—and on either scope, coordinates outside every box—draw no pin and are counted below the map as `"N off the map"`.
- **Outlines:** State boundaries come from `geo/usStates.json` (Census cartographic boundaries from us-atlas 3.0.1 simplified to ~44 KB via `scripts/gen-us-states.mjs`) and load with the figure's lazy chunk so graphs without a map never fetch them.
- **Zoom and pan:** The figure manages its own ephemeral view state (neither saved nor stored on the chart value): wheel scrolls zoom around the pointer, dragging pans, and double-clicking or clicking Reset restores the full map, clamped between 1× and 40× zoom without panning off the map (`zoomBox`, `panBox`). Pins and state borders maintain constant screen size at every zoom level. On the canvas, the map captures wheel events only while its card is selected (`.ownwheel`, [[pointer-gestures#Opt-out classes]]) so scrolling over an unselected map still zooms the canvas; clicking the map selects the card.
- **Options read:** US Map reads `title`, `fontsize`, `lat`, `lon`, `c`, `s`, `annotate`, `color` (single pin color when `c` is unset), `cmap`, `markersize`, and `alpha`. Chart Builder does not yet include a US Map target.

### Heatmap

The Heatmap node reads its input object raw for the same reason as Chart ([[C100]] chartIsAValue).

- **Input shapes:** A list plots as a single row. A table plots directly with finite numbers or null cells (short rows padded with null) and rows/columns labeled `1`, `2`, `3`, …. A Cube flattens to scalar columns just as Chart flattens it. For a Frame (`heatmap_from_columns`), if there are two or more columns and column 0 is non-numeric, column 0 supplies row labels (`col_strings`), whereas otherwise rows are numbered; all subsequent numeric columns become heat columns named by their headers and non-numeric columns are skipped.
- **Empty inputs and truncation:** A Frame with no numeric column or a wired blank renders empty. Tables exceeding 400 rows or columns are clipped to the first 400 in each dimension (`clip_heatmap`), while the payload retains the original full dimensions.

### Boxplot

The Boxplot node reads its input object raw: a Frame produces one box per numeric column named after its header, and a plain list produces one unnamed box. `boxplot_stats` sorts finite values and computes linear-interpolated quartiles `q1`, `med`, and `q3` at 0.25, 0.5, and 0.75 (`quantile_sorted`, matching Excel `PERCENTILE.INC`). Tukey fences lie at `q1 - 1.5·IQR` and `q3 + 1.5·IQR`; `lo` and `hi` are the smallest and largest values within the fences (or the sample extremes if none lie inside), and `outliers` holds all values outside the fences. Columns containing no finite numbers produce no box.

### Surface and Contour

Surface and Contour share one node with ops `surface` (3-D view) and `contour` (Flat view).

- **Grid validation (`grid_axes(z, xs, ys)`):** `z` must be a non-empty 2-D array whose width is the widest row, with non-finite cells converted to null. Unwired `xs` or `ys` default to `1, 2, 3, …`. A wired blank, mismatched axis length, or non-finite coordinate makes the figure empty because the node catches the `#SHAPE!` or `#VALUE!` error returned by `grid_axes`.
- **3-D view (`surface`):** The 3-D view carries the card's `yaw` and `pitch` literals (default 45 degrees each, stepped in 45-degree increments by the card's rotate pad). Both angles wrap continuously from 0 to 360 degrees so pitch flips over smoothly rather than clamping, and the pad's home button resets both to 45.
- **Flat view (`contour`):** The Flat view adds a `levels` socket rounded and clamped to 2–24 (default 8; wired blank produces 0). Switching to 3-D prunes the Levels cable before removing the socket, and Options remains the last input in both views.

### Vector Field

The Vector Field node normalizes `u` and `v` into 2-D matrices of finite numbers or null cells, wrapping any non-array row as a single-cell row.

### The Record figure

Record is a single node with four view ops—`detail`, `gallery`, `board`, and `list` (`RECORD_OP_META`, each with its own Add-menu entry, [[B11]] maximalMerge). Cards is a separate node (`CardsNode`) so it can evolve independent layouts and options; both run through one Rust body (`record` in `nodes/docs.rs`) with Cards fixed to its view, and both share `RecordCardComponent`.

- **Sockets and layout suggestion:** Only Board exposes the `by` socket, and switching away from Board prunes its cable before removing the socket. Every view exposes `layout`; on Cards, an empty layout retains derived cards ([[C114]] cardsView) while an authored layout positions each card's fields ([[table-popup#The Cards view]]). When the card's layout field is empty, an inline Suggest action inspects the Frame on the Frame cable (`cableValueStore`, collecting the first `PROFILE_ROWS` via `collectPreview`) and populates a suggested layout via `suggestFrameLayout` (four columns on Detail, two on tiled views).
- **Rows and filtering:**
  - `rows` accepts a number or `numlist` (typed such as `1, 3, 5` in the card field, documented in the Inspector socket docs) with the `picks` role specifying 1-based record indices in display order, with negative indices counting from the end like CHOOSEROWS (`record_rows` in `nodes/docs.rs`). Blank, out-of-range, and non-numeric picks are ignored; no picks or a wired blank selects all records.
  - Every view renders only the picked records, and Detail pages through them using its literal `page` (1-based within picks, clamped to `1..total` and written back so card and pager stay synchronized). `total` and `index` count picks, so a single pick omits the pager and a pick list matching nothing renders empty boxes (`index` 0).
  - The popup's Filter updates the string literal `query` to narrow picks across all views (including Cards) to records containing every query word case-insensitively across their displayed cells (`record_row_matches`, matching Form view's `cardMatches`); `total` and `index` then reflect match counts and the payload sets `filtered`.
- **Layout grammar (`parseRecordLayout(text)`):**
  - Each line defines one grid row with cells split on `|`; empty cells and `.` represent gaps, and lines without named cells are dropped.
  - `Name*N` spans a cell across N columns (clamped to 1–12 and expanded before placement so subsequent cells shift right). The first `:` splits placeholder text (`Qty: e.g. 40`) stored as the field's `hint` (first authored hint wins), and a leading `#` marks the title field.
  - Repeating a field name (case-insensitively, preserving first spelling) claims the bounding rectangle of its occurrences. If that rectangle overlaps a previously placed box, it shrinks to the first clear cell in reading order, or falls back to a 1×1 cell on a new row below the layout so boxes never overlap.
  - Placements use 1-based CSS grid lines, and `cols` equals the widest placed column. An empty layout stacks all columns one per row (Board omits its grouping column) and sets `flow`, letting CSS wrap boxes into as many tile-width columns as fit (`sol-record--flow`). Any layout name matching no Frame column still renders a labeled empty box.
- **Fields:** Each field's label is the column name plus ` (unit)` when the column carries a unit. Values are produced by `formatFrameCell` (numbers stay numeric; dates, logicals, and errors become text; nulls stay null). Text values matching a `data:image/` URL or an http(s) URL ending in `png`, `jpg`, `jpeg`, `gif`, `webp`, `svg`, `avif`, or `bmp` (with optional query string) also populate `image`. Empty values carry the layout's `hint`.
- **Views:**
  - Detail renders the single record at `page` within the picks. Cards, Gallery, and List render up to `RECORD_CARD_CAP` (60) picked records and record the remaining count in `more`.
  - Board requires a `by` column (matched trimmed and case-insensitively) and renders nothing if `by` is blank or unmatched. Over the first 60 picked records, each record enters the lane matching its grouping cell (numeric value for number columns, formatted text otherwise, or `"—"` for null) in first-seen lane order, with `more` counting remaining records.
  - The `lanes` option (`lanes=Jan,Feb,Mar`, comma-separated and trimmed, numeric lanes specified by digits) pins those lanes first in order and keeps empty lanes visible (displaying None alongside each lane's count), appending any unlisted lanes afterward in first-seen order. `wrap=N` (1–12) arranges Board lanes in an N-column grid of boxed panels rather than a single horizontally scrolling row.
- **Cards view:** Cards brings the Table popup's Cards layout ([[table-popup]] § The Cards view) onto the canvas as a figure. `record_deck` labels columns with units, plans up to `PROFILE_ROWS` via `planCards` over both raw text and column-formatted text (so percent and currency columns are detected), and emits the first 60 rows (numbers raw, other cells formatted via `formatFrameCell`). Any wired or typed layout is stored in the deck as `layout` and renders using the Table popup's laid-out card rules. The `c` option (Chart Builder's Color column) tints each card like a Group or Dashboard box (`boxTintVars` in `boxTint.ts`—solid header band with contrast ink, colored border darkened in light mode, washed body): hex colors (`#d94f3d`, `#abc`) and exact palette slot names (`blue`, `vermilion`) apply directly, while all other values including blanks use the gray slot, and the column's own chip uses the card's color. An unmatched `c` column leaves cards plain.
- **Options:** `cardsize=s|m|l` (default medium) and `clamp=on|true|yes|1` apply to all views, while `lanes` and `wrap` apply to Board. `cardsize` governs Gallery and Cards tile tracks, List column widths, Board lane minimums (140, 180, or 240 px), and flow-column minimums when no layout is given (110, 150, or 200 px). `clamp` caps long values (including card notes) at three lines; cards never collapse fields. These keys are parsed directly from the raw options string rather than by `parse_chart_options`, and a wired blank Layout or Options means none was provided.
- **Sizing:** Because a Record figure is a structured stack of boxes rather than a scalable graphic, it never squashes to fit its container. Inside a Display, it scrolls within the card (preventing canvas wheel zoom when sized), starts at 280 px wide, and enforces a 260×180 px minimum. Detail grid rows share spare height without shrinking below content height (`minmax(min-content, 1fr)`), scrolling between the title and pager. Board scrolls horizontally across lanes. Unlike scalable figures that center in the chart popup, all Record views except Detail scroll from the top (`ChartPopup.tsx`) so tall stacks never push initial rows out of view.
- **Payload structure (`RecordPayload`):**
  - Shape: `{ kind: "record", view, cols, flow?, cards: RecordField[][], deck?, lanes?: { label, value?, format?, cards: number[] }[], wrap?, more?, size?, clamp?, style?, index, total, filtered? }`, where `index` is Detail's current page (0 when none) and `total` is the picked (or filtered) record count.
  - Each `RecordField` is `{ label, value: number | string | null, format?, image?, hint?, isTitle?, chip?, row, col, rowSpan, colSpan }`. For Chip-styled text columns, `chip` stores the color index from the value's first occurrence in the full column (`chip_indexes`, matching `categoryColorIndex`) so Detail, Gallery, Board, and List render identical table chips ([[B3]] sameNodeEverywhere).
  - Every view extracts cells through `record_cell`: numeric columns keep raw numbers plus column format, while other cells store formatted text (including date patterns). `recordNumberText` formats numbers using the column format (or Auto), and numeric Board lanes store `value` and `format` rendered by `recordLaneText` so decimal-place changes update without recomputing. `titleIndexFor(fields)` picks the title field consistently (first `isTitle` field, else field 0).
  - Cards sets `cards: []` and populates `RecordDeck` (`{ names, types, formats, chipCols, plan, layout?, rows, rowNumbers }`, where `rowNumbers` holds 1-based row numbers for title-less `Row N` headers), preserving formats and chip styling to match the Table popup.
  - The `cardstyle` option (Chart Builder's Card style) sets `style`: `boxed` (default, omitted from payload) renders labeled boxes; `plain` keeps the grid without box borders, placing a small label above each value; `line` renders each record on one row in Gallery, Board, and List (title followed by filled values in layout order without labels, wrapping values below long titles instead of truncating, and falling back to `plain` on Detail).

### Gantt

The Gantt node is display-only and computes no schedule dates; edits happen in the upstream plan ([[C71]] noBarEditing). A top-level `SolError` on `schedule` passes straight through to the output, and any input that is neither a Cube nor a Frame outputs null. Otherwise, `ganttPayloadFromSchedule` reads the columns appended by a Schedule node:

- **Hierarchy and task naming:** The plan flattens depth-first. The task column is the first matching `task`, `name`, or `title` (case-insensitively), or else the first column containing text; if none exists, the node returns `#VALUE!` `"Gantt needs a Task column naming each task"`. Child columns (`tasks`, `children`, `subtasks`, `steps`, or nested Frame columns containing a task column) recurse one level deeper. Rows with blank task names and rows marked inactive by Schedule (Active set to false, `is_inactive`) are skipped along with their subtrees.
- **Task fields:** Every row requires numeric `start` and `finish` values, or the node returns `#VALUE!` naming the task. A row is a summary if its `summary` cell is true or the following row is one level deeper, and a non-summary row is a milestone if its duration is 0 or it has no duration and `start === finish`. Remaining columns (`duration` or `days`, `complete` or `% complete`, `critical`, `late`, `float`, `deadline` or `due`, `segments`, `manual`, `project`/`section`/`group`, `color`, `resource`/`who`/`owner`/`assignee`, `units`) map onto the task fields documented in the gantt-layout README.
- **Links and baseline:** Predecessor links are read from `predecessors`, `predecessor`, `after`, `depends on`, `blockedby`, or `blocked by` as text, a list of names, or a nested Frame with a task column plus optional `type` (FS, SS, FF, SF; default FS) and `lag`. A baseline is a second scheduled plan matched by task name (case-insensitively); a non-plan baseline renders no ghost bars.
- **Calendar and status:** Non-working shading spans the project range padded by 14 days using `weekend_code` (Excel `WORKDAY.INTL` codes, default 1) and `holidays`. `today` uses the local date, and `status` is wire-only (omitting the status line when unwired).
- **Options:** The options string is parsed twice: `parse_chart_options` (`nodes/visual.rs`) reads `title` and `fontsize`, and `gantt_view_options` (`nodes/sched.rs`) reads Gantt view keys. `view.minutes` also enables automatically whenever any start or finish contains a fractional time-of-day component.

### Mermaid

The Mermaid node reads its diagram text from the wired `source` string, falling back to the card literal (a starter flowchart on new cards). A wired blank renders empty, and starter templates are offered only when `source` is unwired.

Tests:

- `visual.test.ts`, `mergePlots.test.ts`, `conditionalRegions.test.ts`, and `xyPlot.test.ts` cover figure node payloads.
- `heatmap.test.ts` covers colormaps, the heat scale, `fmt`, and layout.
- `recordViews.test.ts` and `masonryLayout.test.ts` cover the Record figure and masonry packing.
- `ganttPayload.test.ts` covers the Gantt payload ([[schedule-and-gantt#The payload is data]]).

## The options string

Figures with an `options` input accept a single semicolon-separated string of `key=value` pairs typed on the card or generated by a Chart Builder ([[C96]] chartOptionsAreMatplotlib).

Option names follow matplotlib (`marker`, `markersize`, `fontsize`, `linestyle`, and others) and pandas scatter conventions for Frame column roles (`x`, `y`, `s`, `c`). New options adopt matplotlib names whenever one exists; Solenoid introduces custom names only for concepts matplotlib lacks (`annotate`, `by`, `radarscale`, `pielabels`, `plotby`, and the Record and Gantt keys, noted in the tables below). Unknown keys are silently ignored rather than rejected so option strings written for newer builds still render on older ones.

### Grammar

`parse_chart_options` (`nodes/visual.rs`) parses the options string with the following rules:

- **Splitting and trimming:** The parser splits on `;` and skips any segment lacking `=`. The text before the first `=` is trimmed and lower-cased as the key, and the remainder is trimmed as the value (so `title=a=b` yields value `a=b`). There is no escape syntax, so values cannot contain `;`.
- **Override order:** Pairs apply left to right so later keys override earlier ones (`ylim=0,10;ymax=5` produces ymax 5).
- **Unknown and invalid values:** Unrecognized keys and recognized keys with unreadable values are ignored, leaving defaults intact.
- **Booleans and numbers:** Booleans accept `on`, `true`, `1`, `yes`, and `y` as true, and `off`, `false`, `0`, `no`, and `n` as false (case-insensitively); any other token is ignored. Numbers require finite `Number(text)` values; blanks are ignored.
- **Empty input:** A null or empty string produces `{}`.

### Keys read by `parse_chart_options`

| Key | Parsed as | Default when absent | Meaning |
|---|---|---|---|
| `title` | non-empty text | none | Sets both the in-figure title and the value's `title`. |
| `xlabel`, `ylabel` | non-empty text | none | Sets axis titles on axed figures. |
| `color` | non-empty text (any CSS color or palette slot name) | Display kind accent | Sets the single-series mark color; palette slot names (`green`, `amber`) adapt to theme changes. |
| `grid` | boolean | on | Toggles grid lines on axed figures. |
| `marker` | boolean, or a shape given by matplotlib code (`o`, `s`, `D` or `d`, `^`, `+`, `P`, `x` or `X`, `*`, case-sensitive) or name (`circle`, `square`, `diamond`, `triangle`, `cross` or `plus`, `star`, `wye`, where `Y` is a custom code). Codes lacking exact Recharts shapes map to the nearest equivalent: `.`, `,`, `p`, `h`, `H`, and `8` draw as a circle; `v`, `<`, and `>` as a triangle; and `x` and `X` as a cross. | on for single-series axed line, area, radar, and XY Line, and always on for Scatter and Bubble; off elsewhere | Controls point markers on line, area, radar, and XY series. Specifying a shape enables markers and draws via Recharts `Symbols` scaled to equal circle area for the given radius so shapes appear balanced; `off` hides markers, including on Scatter. Chart Builder exposes this as a Markers dropdown (Default, None, then shapes). |
| `ylim` | `lo,hi` (either side optional) | none | Sets `ymin` and `ymax`. |
| `ymin`, `ymax` | number | open (`auto`) | Sets value-axis bounds (the horizontal value axis on Bar). Setting only one bound keeps the other at its automatic default: Column, Bar, Line, Area, and Radar anchor their floor at 0 (expanding for negative data) so `ymax=1000` alone does not raise the floor to the minimum value, while XY figures fit any unset bound to the data. |
| `linewidth`, `lw` | number | 1.5 | Sets line, area, and radar stroke width. |
| `markersize`, `ms` | number greater than 0 | 2 on lines, 3 on scatter | Sets marker radius in pixels. |
| `alpha` | number | 0.25 on area and radar fill (0.18 when two or more area series overlap); opaque on lines, bars, and dots | Sets mark opacity: fill opacity for areas, radar polygons, and bars, and stroke/fill opacity for lines and scatter dots. |
| `fontsize` | number greater than 0 | 10 | Sets base text size in points; all figure typography scales by `fontsize / 10`. |
| `pielabels` | `off`, `outside` (`leader`, `on`, or a true boolean), or `inside` (`center`, `on-chart`); a false boolean maps to `off` | outside | Controls Pie category labels. |
| `xlim` | `lo,hi` (either side optional) | none | Sets `xmin` and `xmax`. |
| `xmin`, `xmax` | number | open (`auto`) | Sets x-axis bounds on XY figures. |
| `aspect` | `equal` or `auto` | auto (equal on Heatmap) | On XY figures, `equal` pads axis ranges so one unit spans equal pixels on x and y (rendering circles round) using round-number ticks. On Heatmap, `equal` draws square cells and `auto` stretches cells to fill the plot. |
| `linestyle`, `ls` | `-` or `solid`, `--` or `dashed`, `:` or `dotted`, `-.` or `dashdot`, or `none` | `solid` on XY Line, `none` on Scatter and Bubble | Connects XY series points in row order, breaking at gaps. |
| `x`, `s`, `c`, `annotate`, `by` | non-empty text (column name) | see XY plots | Names the x, size, color, point-text, and series-splitting columns of an XY figure (`s` and `c` come from pandas; `annotate` and `by` are custom). |
| `lat`, `lon` | non-empty text (column name) | standard coordinate column names (see US Map) | Names the US Map latitude and longitude columns (plotly's `scatter_geo` names). |
| `y` | comma-separated column names | see XY plots | Names the y columns of an XY figure. |
| `cmap` | colormap name (any case, optional `_r` suffix to reverse; see Heatmap) or `palette` (theme palette), stored in matplotlib spelling | theme height ramp, or diverging ramp when `center` is set; XY points without `c` use their series color | Sets colors for Heatmap and continuous numeric `c` on XY figures. When `cmap` is set on an XY figure without `c`, points are colored sequentially: `palette` cycles theme series colors while named colormaps step along the ramp from first point to last. A `c` column always takes precedence. Chart Builder lists `—` (unset) first, then Theme palette and named maps. |
| `vmin`, `vmax` | number | data range | Sets values mapped to the colormap endpoints; out-of-range values clamp to the end colors. |
| `center` | number | none | Sets the value mapped to the colormap midpoint (seaborn's `center`). |
| `annot` | boolean | when values fit (Heatmap); off (Column, Bar) | Prints values directly on cells or bars. On Column and Bar (Excel data labels / matplotlib bar labels), each bar's value appears past its positive end or before its negative end, formatted with `fmt` or else compact axis notation with currency sign (`$27.8M`), inside reserved value-axis padding (`barLabelPad`) so the longest bar clears the category axis; stacked slices remain unlabeled, and the default stays off to preserve existing bar charts. Chart Builder displays this as Value labels (Hidden or Shown) under Values alongside `fmt` for Bar and Column, and as Cell values on Heatmap. |
| `fmt` | Python format spec `[+][,][.N][f\|e\|g\|d\|%]` (`numberSpec.ts`) | compact, three significant figures | Sets the numeric format for annotated cell and bar values. |
| `cbar` | boolean | on | Toggles the colorbar. |
| `origin` | `upper` or `lower` | upper | Controls whether row 1 appears at the top or bottom of a Heatmap. |
| `yscale` | `linear` or `log` | linear | Sets the y-axis scale of an XY figure (matplotlib's `yscale`). `log` expands unset bounds to whole decades, places ticks at 1, 2, and 5 per decade (1s only beyond four decades), and drops non-positive points as gaps. |
| `maxgap` | number greater than 0 | none | Custom key (since matplotlib breaks lines only on NaN): breaks an XY line whenever consecutive points exceed this x distance in x units (days on date axes), showing missing stretches as gaps instead of straight bridges. An isolated point between gaps or blanks renders as a dot even with markers off. |
| `stacked` | `stacked` (`stack` or a true boolean, matching pandas `stacked=True`) or `percent` (`100%`, `expand`, matching Excel 100% Stacked); a false boolean disables stacking | off | Stacks multi-series Column, Bar, and Area charts. `stacked` accumulates series per category—positive bars upward and negative bars downward from zero via Recharts' `sign` offset on Column and Bar, and in series order on Area (filling stacked areas at 0.6 opacity). `percent` normalizes each category to 0%–100% shares (ignoring `ymin`/`ymax`) while tooltips retain raw values. Single-series charts ignore stacking. |
| `secondary_y` | `True` (all series) or comma-separated series names (case-insensitive); `False` disables it. Only `True` and `False` act as flags because `y`, `n`, `on`, or `1` can be column names. | off | Mirrors pandas `secondary_y` on Column, Line, and Area. Named series plot against a right-hand value axis scaled to their own values and append `Name (right)` in the legend, while the primary axis retains remaining series plus `ymin`, `ymax`, and `ylabel`. When all series use the right axis, the sole axis and its label move to the right and Line charts reserve left margin for the first category label. Stacked charts stack independently per axis. Naming a missing numeric column returns `#REF!` `"The options put "X" on the right axis, but the data has no number column of that name"` (`right_axis_names`), and on a List chart instructs using `secondary_y=True`; Chart canonicalizes matched names to column spelling (or `True` for single-series charts). Merge Plots preserves `secondary_y` per series so a Line overlaid on a Column can use its own axis. Bar and Histogram drop it (having no right axis), XY figures ignore it, and merging a Line or Area carrying `secondary_y` into an XY merge returns `#VALUE!` `"Plot N puts series on a right axis, which an x/y plane … has no room for"`. |
| `brush` | boolean | off | Custom key (Recharts `Brush`) for axed Column, Line, and Area charts. Places a 24 px range slider beneath the plot showing a thinned overview of all series with draggable ends to zoom and a draggable window to pan (`RangeSlider` in `chartRender.tsx`). The plot renders only rows inside the window, re-thinned to plot width so zooming reveals previously thinned rows, and auto-fits the value axis when `ymin`/`ymax` are unset. The slider state is ephemeral viewer state (initialized to all rows, unsaved, and reset when row count changes), blocks card dragging, and hides when fewer than three rows exist. |
| `plotby` | `columns` (`column`, `cols`) or `rows` (`row`) | rows on Radar, columns elsewhere | Custom key (Excel's `PlotBy`, since matplotlib plots DataFrame columns only): selects whether Frame series run down columns or across rows (see Chart). Read only by the core. |
| `facet` | non-empty text (column name) | none | Custom key (seaborn's `col`): names the column that splits a chart into small multiples (see Chart). Read by the core. |
| `wrap` | whole number 1 to 12 | as near square as fits | Sets panel count per row for `facet` small multiples and lane count per row for a Record Board. |
| `radarscale` | `axis` (`normalize`, `normalized`, `independent`) or `shared` (`raw`, `absolute`) | axis | Controls multi-series Radar radius scaling. `axis` normalizes each spoke to 0–1 by its maximum so large-scale columns (such as dollars alongside 0–10 scores) do not dwarf smaller ones, plotting negatives at the center; `shared` uses one unnormalized radius. |

### Keys read elsewhere

| Key | Read by | Values |
|---|---|---|
| `cardsize` | Record (`nodes/docs.rs`) | `s`, `m`, or `l` (single letter only). |
| `lanes`, `wrap` | Record's Board (`nodes/docs.rs`) | Comma-separated lane names; whole number 1 to 12. |
| `clamp` | Record (`nodes/docs.rs`) | `on`, `true`, `yes`, or `1`. |
| `layout`, `zoom`, `fit`, `tiers`, `collapse`, `fiscal_start`, `week`, `window`, `columns`, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `group_by`, `labels`, `minutes`, `histogram` | Gantt (`parseGanttViewOptions`) | Follows the gantt-react README option keys. Defaults when absent: `layout=gantt`, `zoom=fit`, two header rows, all levels expanded, ISO weeks, January fiscal year, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `group_by`, and `labels` enabled, and `histogram` and `minutes` disabled. Each `window` bound parses as a date, ignoring unreadable or ambiguous bounds. |

Each parser extracts only its own keys from the shared string and ignores all others, allowing chart keys and specialized figure keys to coexist in one options string.

### Which renderer reads which key

**MUST** ([[C96]] chartOptionsAreMatplotlib): For each chart type, the Chart Builder must offer the exact set of options that chart type renders—neither more nor fewer—and every offered option must visibly affect the figure on the node card, in a Display, in the popup, and in a Report. Because most users configure charts through the Chart Builder rather than typing raw strings, missing options are undiscoverable and inert options look broken. Adding an option to a renderer requires exposing it in the Chart Builder in the same change, and removing support requires removing it from the builder. *Unenforced:* Visual rendering changes cannot be asserted directly by headless tests; `chartTitles.test.ts` enforces title support and guarantees every offered key is parsed, while visual effects are checked manually whenever charts or the builder change. Reopen if options later move to per-type fields whose schema can be derived automatically.

Any key a renderer does not consume is inert on that figure. Each Chart Builder target's key list (`CHART_BUILDER_TARGETS`) matches the table below ([[C96]] chartOptionsAreMatplotlib), where the target's `op` names the rendered figure.

| Target (`op`) | Keys read |
|---|---|
| Column, Bar, Histogram (`column`, `bar`) | `title`, `xlabel`, `ylabel`, `color`, `grid`, `ymin`/`ymax`, `alpha`, `fontsize`; plus `plotby`, `stacked`, `facet`, and `wrap` on Column and Bar (omitted on single-series Histogram); plus `secondary_y` and `brush` on Column only (dropped on Histogram). On Bar, the value axis is horizontal. |
| Line, Area | Same as Column without `stacked`, plus `plotby`, `facet`, `wrap`, `marker`, `linewidth`, `markersize`, `secondary_y`, and `brush`; Area also reads `stacked`. |
| Scatter, Bubble | Same as Column, plus `marker`, `x`, `y`, `s`, `c`, `cmap`, `annotate`, `by`, `linestyle`, `aspect`, `yscale`, `xmin`/`xmax`, `linewidth`, and `markersize`. |
| XY Line | Same as Scatter, plus `maxgap`. |
| Pie | `title`, `fontsize`, `plotby`, `pielabels`, `facet`, `wrap`. |
| Radar | `title`, `grid`, `plotby`, `facet`, `wrap`, `marker`, `radarscale`, `ymin`/`ymax`, `linewidth`, `markersize`, `alpha`, `fontsize`. |
| Radial, Funnel | `title`, `fontsize`, `plotby`, `facet`, `wrap`. |
| Merge Plots (`overlay`) | `title`, `xlabel`, `ylabel`, `grid`, `aspect`, `xmin`/`xmax`, `ymin`/`ymax`, plus `yscale`, `maxgap`, `linewidth` (fallback for series without one), and `fontsize` on XY merges; each series retains its inherited `color`, `markersize`, `linewidth`, `alpha`, `marker`, and right-axis placement (`secondary_y` on Line/Area/Column merges; dropped on Bar and rejected on XY merges). |
| KPI, Gauge (`scale`), Proportion, Sankey, Waterfall, Candlestick, Boxplot | `title`, `fontsize`. |
| Calendar Heatmap | `title`, `period`, `cmap`, `center`, `vmin`/`vmax`, `cbar`, `fontsize`. |
| US Map | `title`, `fontsize`, `lat`, `lon`, `c`, `s`, `annotate`, `color`, `cmap`, `markersize`, `alpha`. |
| Contour (Surface, Flat view) | `title`, `xlabel`, `ylabel`, `cmap`, `center`, `vmin`/`vmax`, `cbar`, `fontsize`. |
| Surface (3-D view), Vector Field | `title`, `cmap`, `fontsize`. |
| Heatmap, Histogram 2-D | `title`, `xlabel`, `ylabel`, `cmap`, `center`, `vmin`/`vmax`, `annot`, `fmt`, `cbar`, `aspect`, `origin`, `fontsize`. |
| Record | `title`, `c`, `fontsize`, `cardsize`, `clamp`, `lanes`, `wrap`. |
| Gantt, timeline | `title`, `fontsize`, `zoom`, `tiers`, `layout`, `fit`, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `labels`, `histogram`, `minutes`, `window`, `columns`, `collapse`, `group_by`, `week`, `fiscal_start`. |
| Gantt, `layout=calendar` | `title`, `fontsize`, `layout`, `critical`, `minutes`, `window`, `week`. |

Data-dependent exceptions that the Chart Builder cannot predict statically:

- **Series count:** Multi-series Column, Bar, Line, Area, Scatter, XY Line, and Bubble charts take colors from the palette, making `color` inert. `radarscale` applies only to multi-series Radar, and under the default `radarscale=axis` (radius `[0, 1]`), `ymin`/`ymax` apply only to single-series or `shared` Radar.
- **Data shape:** `markersize` is inert whenever points are sized by an `s` column (including Bubble charts with a third numeric column). `linewidth` is inert on Scatter and Bubble without `linestyle`. `aspect` and `xmin`/`xmax` are inert on a Merge Plots with no XY source, and `aspect` is inert on XY figures with a text x column.
- **Mode:** Surface's Flat view corresponds to the Contour target, while its 3-D view corresponds to the Surface target.

### Serialization and the Chart Builder

- **Serialization order (`serializeChartOptions(fields)`):** The serializer emits only populated fields joined by `;` (so an untouched builder outputs `""`), in the fixed order `title`, `xlabel`, `ylabel`, `color`, `grid`, `marker`, `pielabels`, `radarscale`, `plotby`, `stacked`, `secondary_y`, `brush`, `zoom`, `layout`, `tiers`, `fit`, `critical`, `baseline`, `arrows`, `today`, `weekends`, `labels`, `histogram`, `minutes`, `window`, `columns`, `collapse`, `week`, `fiscal_start`, `status`, `group_by`, `cardsize`, `clamp`, `lanes`, `facet`, `x`, `y`, `s`, `c`, `annotate`, `by`, `linestyle`, `aspect`, `cmap`, `annot`, `fmt`, `cbar`, `origin`, `xlim=lo,hi`, `ylim=lo,hi` (emitted when either bound is finite, leaving an unset side blank), `linewidth`, `markersize`, `alpha`, `fontsize`, `vmin`, `vmax`, `center`, `maxgap`, and `wrap`. Text values are trimmed with blanks skipped, and numbers must be finite.
- **Value inputs vs. Pick controls:** The Chart Builder node outputs one string on `result` and divides its option fields into two categories:
  - *Values* (16 text inputs and 13 number inputs: title, axis labels, `x`, `y`, `secondary_y` labeled Right y columns, `s`, `c`, `annotate`, `by`, `color`, `fmt`, `window`, `columns`, `lanes`, `facet`, limits, sizes, and `wrap`) expose sockets so dynamic data or sliders can drive them. Each resolves to its wired value or else its card literal, with a wired blank leaving the field unset rather than falling back to the literal.
  - *Picks* (all toggles and fixed-list choices, listed in `CB_PICK_FIELDS` in `nodes/visual.ts`) have no sockets because they are card settings rather than data inputs ([[C26]] opArgDistinct), saving directly on the node for the body to read. Checkboxes align in a two-column grid of row-height cells and track each figure's default (`TOGGLE_KEYS`: Grid, Colorbar, and Gantt's Critical path, Baseline, Arrows, Today line, Status line, Weekend shading, Bar labels, and Project groups start checked); leaving a checkbox at its default keeps the serialized field empty, while toggling off default stores `on` or `off`. Dropdowns store `""` for their target-specific default (so Aspect displays square cells on Heatmap and fill the plot elsewhere, and Series in displays Rows on Radar and Columns elsewhere). The Colormap dropdown lists every map by family along with its reversed variant.
- **Target selection and switching:** The builder's `target` (one of 28 `CHART_BUILDER_TARGETS`, defaulting to `column` and falling back to `column` for stale saved targets) selects which rows appear (`chartBuilderKeys`) via a two-level `group` dropdown. Each Chart op, Histogram, Histogram 2-D, and Merge Plots is its own target matching the table above; categorical ops (Pie, Radar, Radial, Funnel) omit `color` because they use the categorical palette. Because Gantt's `layout=calendar` renders its own grid and always outlines today, shades weekends, and labels chips, it exposes only `title`, `fontsize`, `layout`, `critical`, `minutes`, `window`, and `week`.
  - Calling `setTarget` to switch targets prunes cables and clears values for every field the new target does not read, ensuring the builder only stores valid keys for its target.
  - Within the Gantt target, switching to `layout=calendar` hides timeline-only rows without clearing them so switching back restores timeline settings; any timeline-only row that is wired or set stays visible and dimmed under Not used by the Gantt calendar.
- **Collapsible sections:** When a target exposes more than ten rows, secondary rows group into collapsible sections (`SECTIONS` in `ChartBuilderNode.tsx`: Columns, Style, Axes, Color scale, Timeline, Shown, Calendar), automatically expanded whenever any row inside is wired or set (DESIGN.md § Card sections). Inside a section, row labels omit redundant prefixes (`SECTION_LABELS`, such as X under Columns or Min under Color scale) while sockets retain full names for collapsed cards and cables. Shorter targets render flat without section headers.

Tests:

- `chartOptions.test.ts` covers the options string grammar and key parsing.
- `chartTitles.test.ts` verifies that every Chart Builder target offering a title draws one, maps to a real op, and offers only keys recognized by a parser.

## Render dispatch

`ChartFigure({ value, width, height, axes = true, fontScale, recordNav, virtualize })` in `chartView.tsx` is the single dispatcher that renders any `ChartValue`. Every surface—figure cards, Display, the chart popup, Report embeds, socket peeks, and Composite boundaries—routes through it. Dispatch matches `op` together with `payload.kind`:

| Op | Renderer | Path |
|---|---|---|
| `kpi` | `KpiCard` | CSS |
| `scale`, dial | `ScaleDial` (a recharts arc under DOM text) | recharts |
| `scale`, bar | `BulletBar` | CSS |
| `proportion`, treemap | `TreemapView` | recharts |
| `proportion`, waffle | `WaffleView` | canvas |
| `sankey` | `SankeyView` | recharts |
| `surface` | `SurfaceView` | canvas |
| `contour`, `waterfall`, `candle`, `boxplot`, `calheat`, `heatmap`, `quiver` | `ContourView`, `WaterfallView`, `CandleView`, `BoxplotView`, `CalHeatView`, `HeatmapView`, `QuiverView` | canvas |
| `record` | `RecordCardView` | CSS |
| any op with an `xy` payload (`scatter`, `xyline`, `bubble`, an XY `overlay`) | `XYView` | recharts |
| `overlay` | `OverlayView` | recharts |
| `gantt` | `GanttView` (`GanttFigure` from `@solenoid/gantt-react`) | its own lazy chunk, DOM grid plus SVG |
| `ladder` | `LadderView` (`ladderView.tsx`) | CSS cards over SVG ribbons |
| `scatter`, `xyline`, `bubble` with no payload | the empty dash | |
| the other Chart ops | the series path | recharts |

```mermaid
mindmap
  root(("ChartFigure:<br>every surface"))
    ["recharts, lazy"]
      ["the series ops: column, bar,<br>line, area, pie, radar..."]
      ["XYView: scatter, xyline,<br>bubble, an XY overlay"]
      ["overlay, sankey, treemap,<br>the dial gauge"]
    ["CSS cards"]
      ["KPI, the bar gauge, Record"]
      ["the ladder: cards over SVG"]
    ["one canvas"]
      ["waffle, surface, contour,<br>waterfall, candle, boxplot"]
      ["calendar heatmap,<br>heatmap, quiver"]
    ["its own lazy chunk"]
      ["gantt"]
```

On the series path, when `series` holds two or more entries and `op` is `column`, `bar`, `line`, `area`, or `radar`, `MultiSeriesView` renders one mark per series with a legend. Otherwise `toSeries(values)` extracts each finite cell as `{ i, v }` preserving its original index `i` so labels stay aligned across gaps; if none remain it draws the empty dash, and otherwise `ChartView` draws a single series.

A `MermaidValue` is distinct from `ChartValue`; surfaces check for it separately and render `MermaidView`.

### The three paths

- **Recharts:** Every Recharts component lives in `chartRender.tsx`, the sole module under `src/` that imports `recharts`, and no module imports it statically ([[engineering#Heavy libraries load lazily]]). `chartView.tsx` and `chartCore.ts` stay Recharts-free and wrap each renderer in `lazy` and `Suspense` using a blank box of the figure's exact dimensions as fallback (without a spinner, which would flash too quickly), preventing card reflow or socket re-measurement while loading. Because charts are figures rather than selectable prose or form controls, `chartView.css` disables text selection and focus outlines across the Recharts subtree so SVG text cannot highlight in fragments and Recharts 3 marks do not receive focus rings. Because Recharts writes raw SVG attributes rather than CSS variables, `useChartColors` resolves `--border-strong` (grid), `--text-dim` (axis), `--gauge-track`, and the gold palette slot (default mark color) and refreshes on theme changes. `pele` and `@solenoid/gantt-react` follow the same dynamic-import-only boundary.
- **CSS cards:** KPI, the Bar gauge, and Record render as DOM elements styled by `chartCards.css`, where every font size uses `calc(Npx * var(--chart-fscale, 1))`.
- **Canvas:** Each canvas figure renders into a single `<canvas>` element regardless of point count. `setupCanvas` scales the backing store by `min(4, devicePixelRatio · 2)` relative to CSS dimensions so the browser downscales cleanly. On each draw, colors resolve from computed CSS variables on the canvas (`--text`, `--text-dim`, `--border-strong`, `--surface-sunken`, `--accent`, plus the palette's green, vermilion, and blue), and the component subscribes to the theme store to redraw on theme switches. Because canvas cannot consume CSS font variables directly, `canvasFont` selects only the app's primary font family from `--font-sans` or `--font-mono`, and `useAppFaces` defers painting until both bundled faces have loaded so fallback fonts never appear. Each view redraws on every layout change.

### The categorical palette

Multi-series marks, categorical slices, treemap cells, Sankey nodes, and waffle categories pull colors from `useSeriesColors()`, cycling through the twelve active-theme palette slots `blue`, `gold`, `teal`, `pink`, `green`, `purple`, `sky`, `vermilion`, `lime`, `violet`, `amber`, and `gray` by `i % 12`. `MermaidView` passes Pele the first eight slots in the same order as `--pele-series-1` through `-8`.

### Titles

The in-figure title comes from `options.title`, drawn as a centered bold strip `ceil(16 · fs)` pixels tall at `11 · fs` pixels and subtracted from the plot height by `ChartView`, `MultiSeriesView`, `OverlayView`, `XYView`, and `RecordCardView`. For figures that do not draw their own title strip (KPI, Gauge, Proportion, Sankey, Waterfall, Candlestick, Boxplot, Calendar Heatmap, Heatmap, Contour, Surface, Vector Field, Gantt, and Choice Ladder—listed in `UNTITLED_FIGURES` in `chartTitle.tsx`), `ChartFigure` renders the same strip (`chartTitle.tsx`) above the figure and passes the remaining height down. Because Sankey, KPI, and Gauge cards render through `ChartFigure`, their title and font options behave identically on cards and in Displays. The chart popup and Report embeds strip both `title` and `options.title` before rendering because their chrome already displays the title.

## The recharts figures

All Recharts figures disable animation. Tick labels render at `9 · fs` and axis titles at `10 · fs`, where `fs = fontScale · (fontsize / 10)`.

- **Axis ticks:** When `labels` are present, each tick displays the label at the rounded index (snapping numeric labels to 10 significant figures via `axisTick`, blank beyond the array ends); without `labels`, ticks display 1-based indices. All ticks display up to 12 points, after which Recharts thins them. Value axes (the y-axis, and Bar's horizontal axis) use the compact tick formatter described below, and `valueAxisWidth` sizes the y-axis gutter to the widest tick (checking data extremes rounded to two figures at 5.8 · `fs` pixels per character with a three-character floor, plus 8 px for tick spacing and 14 px when an axis title is present, preserving a 26 px baseline for short ticks) so long numbers never clip.
- **Tooltips:** Tooltip values format via `formatScalar`. Single-series tooltips display `#n` (1-based) and the value; XY tooltips list every mapped column by name (x, y, size, color, label) plus the series name when multiple series exist; categorical tooltips show only the value; multi-series tooltips list each series with a color swatch; and object values display their `code`.
- **Line, Area, and Column:** Cartesian plots reserve 14 px of top headroom for the expand button. Column bars and line strokes render in `color` at full opacity unless `alpha` is set. Dense Line and Area series are thinned as described below, whereas Column and Bar always draw every point.
- **Thinning ([[engineering#Performance]]):** Series denser than screen pixels emit only the points that change the rendered image so large datasets draw as quickly as small ones while looking identical. Every retained point preserves its original index or x value for ticks, tooltips, and references, and references on a thinned category axis snap to the nearest kept row (`snapAt`).
  - *Single-series Line or Area:* Above four points per pixel of width, `minMaxDecimate` divides the index span into `width` equal buckets and retains each bucket's minimum and maximum in index order (two points per bucket so category spacing remains uniform and every spike survives).
  - *Multi-series category Line, Area, or line/area Merge Plots:* Above four rows per series per pixel, `envelopeRows` retains each series' minimum and maximum row in each pixel span, topping up from the start of the span to two distinct rows per series without duplicating categories. Spans where a series is blank retain a blank row so gaps wider than one pixel stay visible.
  - *XY runs:* Any run longer than twice the plot width is thinned by `thinXY` on a pixel grid covering the axis domain (pinned or computed bounds, log-transformed on log axes; Recharts' rounded domain only makes physical pixels smaller than grid cells). Monotonic-x lines retain each pixel column's first, lowest, highest, and last points; non-monotonic lines retain the first and last point of each single-pixel streak; and markers retain the final (topmost) point in each pixel. Lineless series thin as dots, while lined series with markers draw as two marks (the line thinned as a line, markers thinned as dots). Series with `alpha` keep all markers so overlap conveys density, and points with size (`s`) or labels are never dropped.
- **Bar:** Bar charts render horizontal bars whose category-axis gutter is sized to the widest label by `categoryAxisWidth` (`5.2 · fs` pixels per character plus 8, clamped between 18 px and one-third of width, with a 32 px floor when an axis title is present). Multi-series legends align with that gutter.
- **XY:**
  - *Axes and runs:* XY figures draw a Recharts `ScatterChart` on numeric axes (`auto` domain unless pinned by `xmin`, `xmax`, `ymin`, or `ymax`, which clip out-of-range marks). Each series splits at gaps into contiguous runs rendered as `Scatter` marks whose connecting `line` draws `linestyle` (dashes `6 4`, dots `1.5 3`, dash-dot `6 3 1.5 3`) in row order. With `xcats`, the x axis plots indices `[0, n-1]` with 8 px padding and shows all ticks up to 12 categories. When options pin both bounds of an axis, `niceTicks` computes round-number ticks (roughly one per 60 px on x and 40 px on y, at least three). `aspect=equal` computes the plot box from figure dimensions, pads the shorter axis range, and uses the same round ticks.
  - *Marker sizing, color, and opacity:* Marker radius uses the series `markersize`, then the global option, defaulting to 3 px on lineless series and 2 px on lined series; when `s` is mapped, marker area scales linearly from 40 to 420 square pixels across the `s` range (missing sizes draw at the minimum). Fill color uses `cmap` (or the height ramp) over the numeric `c` range, the categorical palette for text `c`, or the series color (palette index for multi-series, `color` if set, or default mark color). For numeric `c`, connecting line segments match marker colors via per-segment `linearGradient` fades (preserving dash continuity), switching to each segment's starting-point color past 400 segments for performance. Opacity uses `alpha`, defaulting to 0.55 for sized markers and 1 elsewhere. `annotate` text renders to the right of each point (`sanitizeChartLabel`, capped at 12 code points).
  - *Legends:* Beneath the plot, XY renders a `SeriesLegend` for two or more series (with click spotlighting and line swatches whenever any series has a line), a category legend for a single-series text `c`, and a colorbar row for numeric `c` (showing column name, range endpoints, and ramp swatch).
- **Pie:** Zero and negative slices are excluded by `partSlices`, while remaining slices retain their row's color and label. Radius equals `max(18, min(width, height) / 2 - pad)`, where pad is 6 px with no labels, `min(16, 7% of width)` for inside labels, and `min(30, 12% of width)` for outside labels. Labels render only when `labels` exist and `pielabels` is not `off`, sanitized via `sanitizeChartLabel` (replacing control characters with spaces, collapsing whitespace, and capping at 10 code points below 260 px width or 16 otherwise with an ellipsis), omitting slices under 3%. Outside labels connect via a two-segment leader (7 px radial stub plus horizontal run to a shared column on each side); inside labels appear at 62% radius on a translucent plate for slices of 6% or more, falling back to outside leaders for smaller slices.
- **Radar:** Radar renders a polar grid (hidden when `grid=off`) with spoke names from `labels` and no radial tick text; single-series Radar uses the palette's first color. Under `radarscale=axis`, multi-series Radar divides each spoke by that spoke's maximum so values normalize proportionally to `[0, 1]` across differing units while tooltips display raw values (avoiding min-max scaling so weaker values keep their true ratio). Negative values plot at the center, and all-zero spokes plot at 0.
- **Radial:** Radial drops negative rings (`partSlices`) while keeping empty tracks for zero values, retaining each row's color. Rings span 18% to 92% radius starting at 12 o'clock, and a bottom legend lists ring names via `sanitizeChartLabel` when `labels` are provided.
- **Funnel:** Funnel renders palette-colored stages with right-aligned value labels, dropping negative stages (`partSlices`) while keeping zero stages and preserving each row's color.
- **Slice hover and spotlight (Pie, Radial, Funnel):** Hovering brightens a slice via `.sol-slice` CSS filter (matching Sankey flow lift), and clicking spotlights that slice by dimming others to 0.18 opacity via `useSeriesSpotlight` keyed by row index; clicking again clears the spotlight.
- **Multi-series legends:**
  - Legends render as 18 px DOM rows below the plot, inset by the y-axis gutter to center over the plot area, rather than Recharts' `<Legend>` (which overlaps x-axis labels and triggers layout jumps on clicks).
  - `legendRows` precomputes wrapped row counts from entry names (8 px swatch, 4 px gap, about 5.4 · `fs` px per character, 10 px between entries) and subtracts that height from the plot before drawing so the plot never jumps. `legendCap` caps legend rows to one-quarter of figure height (minimum one row) on cards, clipping overflow below the last row while the popup displays all rows.
  - Clicking an entry spotlights that series (dimming others to 0.18 opacity), and clicking again clears it. When series change, `spotlightIndex` keeps the spotlight on its slot if the name still matches, moves it to the unique series with that name if shifted, or clears it so vanishing series never leave all entries dimmed. Pointer presses on the legend stop propagation so they do not drag the card.
- **Overlay:** Overlay draws all series on one Recharts `ComposedChart` where `line`, `area`, and both `column` and `bar` (drawn as vertical bars) share the x axis. Each series uses its inherited `alpha` (line stroke, area fill, or bar fill) and falls back to the palette when no color is inherited. Legend clicks spotlight by series index (the data key), using names only to track moved series and clearing on ambiguous name collisions.
- **Treemap:** Treemap sizes cells by value (dropping non-positive values and labeling blank names as `#n`) and prints white labels only in cells wider than `46 · fs` and taller than `20 · fs`.
- **Sankey:** Sankey skips blank, self-loop, and non-positive flows, drawing nodes at width 10 with padding 16 and inward labels (left of nodes in the right half, right of nodes in the left half). Links render at 0.5 stroke opacity and lift to 0.85 on hover (`.sol-sankey .recharts-sankey-link:hover` in `chartView.css`) alongside value tooltips.
- **Dial:** Dial draws a half-ring arc for `value` clamped to `[0, 1]` over a background track, centering the percentage (one decimal place) with `0%` and `100%` at the ends. Width uses the provided `size` or clamps container width to 120–200 px, with height equal to 0.55× width. Collapsed square Gauge cards render the same arc (`GaugeArc`).
- **Tornado bars:** The Tornado node card renders `TornadoBars`, a horizontal stacked bar chart 218 px wide (`TORNADO_W`, matching Chart card width and stored as a literal in `chartView.tsx` so reading it avoids loading the Recharts chunk) and `max(70, 22 per row + 16)` tall. Each row draws a transparent offset bar plus a range bar colored `#e0524d` for rising output, `#4c8bf5` for falling output, or a muted full-width bar at 0.4 opacity for diverged (non-finite) rows. Tooltips display the output range (or `"diverged (non-finite)"`) alongside the input range and basis (slider range or ±10% for plain numbers). Tornado bars are card-only and do not produce a `ChartValue`.

Tests:

- `chartCore.test.ts` covers render dispatch and the Recharts core utilities.
- `chartThinning.test.ts` verifies that thinned series preserve strokes, cells, and envelopes.
- `sourceInvariants.test.ts` verifies that only `chartRender.tsx` imports Recharts.

## The CSS and canvas figures

- **KPI:** KPI displays the formatted value (`formatScalar`) with its unit suffix. When `prev` is finite, a delta line displays a directional arrow (up, down, or a bar for unchanged), the absolute change, and (when `prev` is non-zero) the percentage change against `|prev|`. The delta line uses semantic green (`#2fae7a`, never a series palette slot) for favorable direction (`goodUp`), error color for unfavorable direction, and dim ink when unchanged.
- **Bar gauge:** Bar gauge draws a 0 to `max` track (falling back to 0 and `min + 1` for non-finite bounds) with a value fill and target tick, coloring the fill green once `value` meets `target` and accent otherwise, with `min`, `target N`, and `max` printed below.
- **Record:**
  - *Detail:* Detail renders one CSS grid of neutral sunken square boxes at the payload's placements, overlapping shared 1 px borders into clean hairlines while leaving type signals on sockets. Title boxes omit their label and draw larger text (14 px at scale 1); image boxes display pictures; empty boxes show muted hints or a dash. When a surface supplies `recordNav` with two or more records, a pager (previous, `index / total`, next) appears beneath the card. Inside fixed-height hosts (resized Display, popup), the grid takes remaining height above the pager so short hosts clip the grid rather than the pager; auto-height hosts remain content-sized.
  - *Gallery and Cards masonry:* Gallery packs cards via `masonryLayout.ts` with 6 px gaps and target track widths of 120, 170, or 250 px for `s`, `m`, and `l` (bands 100–150, 145–210, and 215–310 px: tracks compress to the band minimum before dropping a column and never exceed the maximum). Track widths floor to whole pixels and sized Displays reserve a permanent scroll gutter to prevent scrollbar-induced layout oscillation. Placement uses the Pinterest definite-first algorithm (`packMasonry`, placing each card in the shortest column, leftmost on ties) because native CSS masonry remains flag-gated in Chromium. `planColumns` fills container width within the band without creating more tracks than cards, keeping sparse rows at ideal tile width so tile sizes stay distinct while narrow rows fill remaining columns. Container height equals the tallest column; a ResizeObserver re-packs on resize, wrap, or font-scale changes, hiding tiles until first measurement at final track width to prevent mispacked frames. When `clamp` is enabled, long values ellipsize at three lines. Cards shares `MasonryGallery` with `AutoCard` tiles using wider target tracks of 230, 300, or 390 px (bands 200–270, 260–350, and 340–450 px). Every view formats numbers via their column format (else Auto) and dates via their column pattern.
  - *Board and List:* Board renders one lane per `lanes` entry. List wraps records into columns at least 160, 220, or 300 px wide for `s`, `m`, and `l` (single column on narrow hosts), showing each record's title followed by 12 px-indented single-line ellipsized `label: value` rows (text only, clamping long values and image URLs). `+N more` appears when `more` is set. Record figure height always follows content height rather than the host's given height.
- **Waterfall:** Waterfall draws bars spanning `[cum, cum + v]` in green for increases and vermilion for decreases, leaves null steps empty without changing the running total, and draws the Total bar across `[0, sum]` in blue. Dashed connectors link consecutive tops, a zero line crosses the bars, and category labels print beneath bars at least 20 px wide.
- **Candlestick:** Candlestick treats any candle with a null OHLC value or high below low as a gap, clamps open and close into `[low, high]`, colors candles green when close is at or above open, and prints only the first and last x labels.
- **Boxplot:** Boxplot renders whiskers, end caps, a translucent IQR box, a heavier median line, and vermilion outlier dots, printing column names beneath boxes at least 20 px wide.
- **Calendar Heatmap:**
  - *Day grid:* Same-day values sum together. Weeks start on Monday so columns remain week-aligned, ending at the latest data week and starting at the later of the earliest data day or one year before the end, further trimmed to the weeks that fit at 3.2 px per cell (at least 4 weeks) so cells remain legible. When earlier data is truncated, `last N wk` appears in a reserved line at the bottom right. Month initials label Mondays that enter a new month along the top, and `M`, `W`, and `F` label weekday rows. Empty days paint in `--chart-empty-cell` (configured per theme mode in CSS between card and sunken/raised surfaces so the renderer never infers dark/light mode). Populated days map to `t` via `heatScale` over the drawn range (`vmin`, `vmax`, `center`), painting accent at opacity `0.16 + 0.84 · t` over `--chart-empty-cell` by default or using the Heatmap colormap when `cmap` or `center` is set. A colorbar appears on the right unless `cbar` is off, with `calendarLayout` trimming weeks to fit. Weeks wrap into up to four stacked bands (choosing the band count that maximizes cell size, repeating a carried-over month label if at least two weeks of that month remain in the new band). Hovering outlines a day and shows its `DD-MMM-YYYY` date and total.
  - *Period grid (week, month, year):* `CalPeriodView` (`periodGrid` in `heatmapLayout.ts`) renders square cells arranged with one row per year and columns for 53 ISO weeks (leaving absent week 53 blank; ISO year follows Thursday) or 12 months, or one single row of year cells for `year`. It retains the last 12 years of rows (60 years for `year`), showing `last N yr` at the bottom right when truncated. Left-aligned cells expand up to 16 px (week) or 30 px (month/year), with year labels on the left and bottom labels for opening month initials (week), months (initials below 22 px), or thinned years. Colors, empty cells, and colorbars match the day grid, and hover tooltips show `W07 2026`, `Feb 2026`, or `2026` with the period total.
- **Heatmap:**
  - *Layout and color scale:* Heatmap draws one touching cell per value (overdrawing right and bottom neighbors by 0.5 px to eliminate seams, and painting nulls as sunken gaps). Default `aspect` (`equal`) draws maximum-size centered square cells, while `auto` stretches to fill the plot. `heatScale` maps values across `vmin` to `vmax` or the data range, pinning `center` to the midpoint with equal color steps per unit on both sides. Without `cmap`, cells use the theme height ramp—or the theme diverging ramp (`divergingRampColor`: blue, gray, vermilion) when `center` is set. Named colormaps (`colormaps.ts`) sample matplotlib ramps at even stops: viridis, plasma, inferno, magma, cividis, turbo; Blues, Greens, Reds, Oranges, Purples, Greys, YlOrRd, YlGnBu; and coolwarm, RdBu, RdYlBu, RdYlGn, PiYG, BrBG, Spectral.
  - *Annotations, labels, and hover:* Cell values draw in monospace ink chosen (near-black or white) by cell luminance at `0.3` of the cell's short side (clamped between `8.5 · fs` and `12 · fs` px). With `annot` unset, values render only if every cell fits; with `annot` enabled, each value shrinks to fit and skips below 6 px. Row labels appear on the left and column labels below (rotating upright when wider than their cell, thinning to every Nth when crowded). An unframed colorbar appears on the right labeling endpoints and `center`, with `N of M rows` noted below if clipped. Hovering outlines the cell and displays row, column, and `formatScalar` value without repainting the underlying canvas (`useHoverCanvas`, shared with Calendar Heatmap).
- **Waffle:** Waffle renders a 10×10 grid filled bottom-up. A single value in `[0, 1]` fills that fraction in the accent color; otherwise positive values allocate 100 cells by largest-remainder shares in categorical palette colors with unfilled cells drawn sunken, plus a legend of up to four names when labels exist.
- **Contour:** Contour shades each grid cell via bilinear interpolation across 6×6 subquads (each overdrawn by 0.5 px to avoid seams) using Heatmap's `heatScale` and `cmap`/theme ramps, leaving cells with any missing corner blank like Surface holes. Marching squares extracts `levels` (at least 2) evenly spaced iso-lines strictly inside the data range, interpolating linearly along edges and resolving saddles by cell mean. The plot draws inside a hairline border with outward round-number ticks (`niceTicks`, roughly one per 45 px on x and 30 px on y, minimum three) labeled in outer gutters alongside `xlabel`, `ylabel`, and an optional right colorbar (`cbar`). Hovering reports pointer x, y, and bilinearly interpolated height (`contourAt`), or a dash over holes.
- **Surface:** Surface draws an orthographic projection of the grid normalized to a unit box (z height scaled by 0.55), rotated by yaw around vertical then pitch. Faint floor and back-wall grids render behind; complete four-corner cells paint back-to-front using the painter's algorithm (no depth buffer), colored by mean height on the height ramp or `cmap`, lit from upper front left at 0.86 opacity, with X, Y, and Z edge labels.
- **Vector Field:** Vector Field centers one arrow per cell with row 0 at the bottom (matching matplotlib `contour` and `quiver`, unlike table-oriented Heatmap), positive v pointing upward, and color mapped along the height ramp or `cmap` by relative magnitude. Arrow length is `0.15 + 0.85` of that relative magnitude times 46% of cell size, stroke width scales down on short arrows (`max(0.7, 7% of the cell × (0.55 + 0.45 · t))`) so small vectors stay crisp, arrowheads measure `min(4.5, 55% of the length)` long by 0.9× wide (omitted below 2.2 px), shafts terminate at the arrowhead base, and cells with null components draw a faint dot.
- **The ladder figure:** The ladder figure combines a value Sankey with a flowchart of decision rungs, with pure geometry computed by `ladderLayout.ts` (tested by `ladderLayout.test.ts`) and rendered by `ladderView.tsx`.
  - *Cards:* A source card displays the criteria color key, resource constraints (`≥` for floors, `≤` for caps, bare name for rough costs), and struck-through ruled-out options under `Left out`. Each rung card displays its option name and score, resource costs as `<resource> <amount>` in source order (logical costs shown by name when true, omitting costs shared by all options), criterion value bars scaled against the highest option, skipped alternatives under `Skips` (`struck`), and clashing alternatives under `Rules out` (`conflicts`). A `required` card draws dashed with a dashed bracket to its requiring card; a `quota` card draws dashed alone; settled forks carry an accent outline; Must picks carry a left accent bar; and passed-over branches appear dimmed and dashed in the next free lane to the right carrying no flow.
  - *Flow:* A single band, 96 by `fscale` pixels wide, represents total served value, summing each rung's option value times flow share bottom-up so every state's band reflects what its downstream paths serve. At each card, that card's share turns into its left edge while remaining flow continues alongside, and terminal cards absorb all arriving flow. Between rows, arriving flow splits proportionally to downstream value; when multiple flows both arrive and depart, they converge first into a centered band so flow is conserved everywhere. Cross-row links stroke along centerlines to preserve width during horizontal runs, row gaps expand to accommodate the widest horizontal band, and pieces overlap neighbors by 0.8 px under shared group opacity to eliminate seams.
  - *Lanes:* Depth-first lane assignment places a fork's main branch and its entire subtree before placing the alternate branch in the next clear lane, preventing band crossings; paths reconverging on an already-placed state merge into its lane.
  - *Choosing:* Whenever a surface resolves its owning Choice Ladder node via `ladderTarget` (its chip, popup, or downstream Display), fork cards act as interactive buttons: clicking a fork chooses that option, clicking a passed-over branch swaps to it, and clicking a settled card undoes it (`applyLadderAction`, recomputing, autosaving, and updating the popup). Non-interactive embeds such as Reports ignore clicks. The node card itself lists active choices with per-choice undo and a Clear action.
  - *Size:* Because ladder figures expand vertically like Gantt charts, the chart popup opens them at Gantt height (`MAX_H_GANTT`, 680 px in `ChartPopup.tsx`), and smaller hosts scroll the figure internally.

Canvas figures format tick labels compactly via `compactTick` (`chartCore.ts`) to three significant figures, rounding before choosing K, M, B, or T suffixes (so 999,999 formats as 1M). Recharts value axes size gutters to their widest tick including intermediate round ticks (`valueAxisWidth`). Canvas typography scales at `8.5 · fscale` pixels, and surrounding gutters (y-axis strips, Calendar Heatmap headers, Contour hints, and Waffle legends) expand proportionally.

## Mermaid

`MermaidView` renders Mermaid 12 diagrams using Pele (`pele`), loaded dynamically on first use through `pele/lazy`, which lazily fetches individual diagram-type parsers as needed.

- **Mounting and layout:** `MermaidView` mounts diagrams with `pele.mountAsync` (inheriting CSS fonts and adapting to host width) and destroys the mount on source change or unmount. Blank sources render nothing.
- **Theme integration:** `.solenoid-mermaid` maps `--pele-bg` (card surface, used by Pele for label backings, slice labels, and markers), `--pele-fg`, `--pele-muted`, `--pele-line`, `--pele-surface`, `--pele-surface-alt`, `--pele-border`, `--pele-accent`, and `--pele-error` to app theme variables, and inline styles set `--pele-series-1` through `--pele-series-8` to the first eight resolved categorical palette slots so theme changes recolor without re-rendering.
- **Security and errors:** Links and images are disabled (`links: false`, `images: false`) because diagram text may originate from wired data or shared documents ([[engineering#Untrusted content]]); Pele also escapes label text and executes no click callbacks. Pele's internal zoom is disabled because the canvas owns zoom. Parse or render failures hide the Pele host container and display a `Diagram error` box with Pele's message as its tooltip.

## Surfaces and sizing

Every rendering surface supplies explicit pixel width and height to `ChartFigure`.

- **Resize throttling for heavy figures:** Light figures redraw live during resize. Heavy figures keep rendering at the last size held for 160 ms and scale via CSS transform to the live dimensions until resizing settles, reducing drag cost to one transform per frame plus one final redraw. A figure qualifies as heavy if it contains more than 5,000 points (`figurePoints`, `HEAVY_FIGURE_POINTS`) or if its previous redraw took more than 50 ms from render to post-paint frame (`SLOW_DRAW_MS`). Gantt figures virtualize rows instead of stretching.
- **Preserving mount identity:** Stretch wrappers stay mounted even at 1× scale so enabling them mid-resize never remounts the figure, and hosting surfaces pass the same memoized value object across resizes (`ChartPopup` and Merge Plots memoize their value) to avoid spurious redraws.

| Surface | Size |
|---|---|
| Figure card | Fixed per node: Chart, Histogram, and Merge Plots use 218×150; Sparkline uses 218×56 (46×22 square-collapsed); Sankey uses 218×170; Surface uses 218×190; Waterfall, Candlestick, Boxplot, and Proportion use card width minus 22 by 170; Calendar Heatmap uses the height of the fewest bands at card width whose cells reach at least 8 px, capped at 16 px per day (`calendarHeight`); Heatmap uses the height of its rows with square cells up to 40 px, clamped to 90–320 px; Vector Field uses 190 tall; Dial uses size 160. |
| Display, unsized | 210×130. |
| Display, resized | Measured body size (at least 120×90); the card enforces a resize floor of 230×150 for charts and 200×120 for diagrams. |
| Popup | Window minus chrome, capped at 1000×380 (680 tall for Gantt and Choice Ladder), at least 200×140; once open it tracks the measured region minus 16 px padding per side (at least 160×120). Resizable down to 260×200 (520×300 for Gantt). |
| Report embed | Measured container width capped at 640 (320 before first measurement) by 200 tall. KPI and Gauge draw before measurement; other figures wait for width. |
| Socket peek | 200×120. |
| Composite boundary | 200×110. |

### What each card draws

- **Inline figure cards:** Chart, Histogram, Merge Plots, Sankey, Surface (with the 3-D rotate pad), Waterfall, Candlestick, Boxplot, Calendar Heatmap, Heatmap, Proportion, and Vector Field render through `ChartFigure`. Sparkline renders an axisless `ChartView` (coloring win/loss bars green, vermilion, or grid color for zero). KPI renders directly on its non-collapsible card, Gauge renders its Dial or Bar, and Mermaid renders its diagram beneath its source field.
- **Chip-only cards:** Gantt and Choice Ladder (alongside its Plan Frame) display only a `Chart` chip on their cards because their figures would be unreadable at card width; they render wherever the `chart` output connects ([[C100]] chartIsAValue). The Gantt card also registers an SVG export serializer (see Exports).
- **Record card:** The Record card renders its figure at card width inside a scrollable container capped at 260 px tall with an expand button to the popup; Detail pages using its built-in pager. The `layout` field lives inside a collapsible Layout section that opens by default only when written or wired, keeping unlaid-out cards focused on the figure while routing any wired layout cable to the collapsed section header.
- **Collapsed cards:** Collapsed figure cards display a `Chart` chip in their hero box instead of the figure, except Sparkline and Dial (which square-collapse to miniatures) and Mermaid (which displays a `Diagram` chip that re-expands the card).
- **Opening the chart popup:** Clicking a `Chart` chip (`ChartChip`) opens the popup titled by the chip label, else the value's title, else `Chart`. An expand button in the top-right corner of Chart, Merge Plots, Sparkline, and Display figures opens the same popup.
- **Popup behavior (`ChartPopup` and `chartPopupStore`):**
  - *State and chrome:* One `ChartPopup` instance mounts in App backed by module store `chartPopupStore` so deeply nested cards can open it without threading React context. The popup stores a snapshot rather than a live subscription, accepting either a full chart `value` (used by most surfaces; overrides series fields) or the series path (`op`, `axes`, `series`, `labels`, `opts`, `signColors`) used by Sparkline and Chart expand buttons. Initial sizing subtracts chrome (32 px overlay margin, 38 px header, 32 px chart padding) and applies 16 px padding per side around the figure. It renders via `ChartFigure` with `virtualize` enabled for Gantt (windowed rows) and offers Copy SVG in the overflow menu for Gantt (`ganttSvg` at current width). A Sparkline popup renders from the series it opened with.
  - *Record paging and filtering:* For Record Detail, the popup supports both the on-figure pager and Left/Right arrow keys (ignored while focus is in a text field), stepping the node's `page` (clamped to `1..total`), recomputing, and swapping in the updated value without modifying Rows (so a wired Rows cable defines the subset while paging moves inside it). `recordNav.ts` locates the Record node within 8 single-inlet hops and enables stepping only for Detail with two or more picked records. The header Filter (`PopupShell`'s `filter` slot, [[table-popup]] § Header) narrows any Record or Cards view by writing the node's `query` and resetting Detail to match 1 (`setRecordQuery` via `recordFilterTarget`); Detail's pager displays `index / total matches` or `No matches` when empty, and closing the popup clears the query so filters never persist after close.
  - *Gantt filtering:* In Gantt popups, the header Filter filters task rows ephemerally inside the popup (`ganttMatching`), matching on task name, resource, or group, retaining ancestor summaries for outline context and keeping full subtrees of matching summaries, while drawing only links between retained tasks.

### Display

- **Chart and diagram rendering:** A Display node receiving a chart object renders it through `ChartFigure` with an expand button, collapsing to a `Chart` chip. A `MermaidValue` renders through `MermaidView`, collapsing to a `Diagram` chip.
- **Interactive chart controls:** Display preserves all controls intrinsic to the rendered chart object rather than card-only inputs ([[C100]] chartIsAValue): Record charts keep paging controls (`recordNav`), and Choice Ladder charts keep interactive choice buttons (`ladderAction`). The 3-D Surface rotate controls are the sole current exception: although the chart object carries `yaw` and `pitch` so Display matches the Surface node's angle, the rotate pad currently exists only on `SurfaceNode.tsx` until Display adds write-back rotate buttons (`docs/backlog.md`).

### Report embeds

In a Report, a bare `{{ name }}` tag referencing a wired input becomes an inline reference (`=name` code span via `embedBareVariables`). A chart or diagram value there renders inline as a collapsible block (expanded by default) titled by the value's title or input name; inside a Note's inline span, the title appears as a caption above the figure. Any other template reference (filters, loops, or property paths) receives the data representation (`toTemplateValue`), where a chart evaluates to null and a Mermaid value evaluates to its fenced source.

### Exports

- **SVG extraction:** Webpage export and Write to Obsidian extract SVG from each source node by checking for a registered serializer first (`registerChartSvgProvider`, keyed by node ID) and falling back to the largest non-chrome `<svg>` inside the node element with computed styles inlined (`canvasCapture.ts`).
- **Gantt export registration:** Both the Gantt card (under its own node ID so Reports referencing it can export even when unmounted) and a Gantt rendered inside a canvas Display register `ganttSvg(payload, { width: 1000 })`, producing a fixed-width full export independent of viewport size. The transient popup never registers. `ganttSvg` is imported eagerly rather than with the lazy figure chunk because exports query providers synchronously.
- **Rasterization and limitations:** Write to Obsidian rasterizes exported SVG into a PNG asset. Canvas-rendered figures and nodes not present on the live canvas export nothing.

## A Format Controller on a chart socket

The `chart` family exposes a single display-only control, text scale `chartFontScale` (×0.8, ×1 default, ×1.25, ×1.5, ×2), which never alters the chart object on the cable ([[C118]] formatTravelsWithValue; full table in [[format-model]]). It multiplies with the chart's own `fontsize`: payload figures receive `fscale = chartFontScale · fontsize / 10`, and Recharts series figures compute the same product directly.

- **Consumers:** Chart and Merge Plots cards read a Format Controller docked on their own output; Display resolves it via `resolveDisplayAnnotation` (checking the Display first, then its source output or downstream); the chart popup reads the Format Controller on its originating node; and Report embeds use the Format Controller resolved for that reference. Other figure cards do not read `chartFontScale`.
- **Affected figures:** Text scaling applies to all Recharts series figures, Overlay, XY, Treemap and Sankey labels, KPI, Bar gauge, Record (via `--chart-fscale`), Gantt, and canvas text in Waterfall, Candlestick, Boxplot, Calendar Heatmap, Heatmap, Waffle, and Contour. It does not affect Dial, Surface, or Vector Field.

Tests:

- `fcLambdaChart.test.ts` verifies that a Format Controller's view-as and chart text scale reach a downstream Display through the real node resolution chain.

## Errors and empty inputs

Every figure node except Chart uses the error guard's short-circuit ([[compute-pass]]): any top-level `SolError` on an input becomes the `chart` output without running `data()`, and the guard writes that error to `cachedChart` while clearing `cachedPayload` so cards never display stale figures. Chart runs on errors, rendering nothing for a `SolError` on Data and falling back to inline card text for a `SolError` on Options. Node-generated errors:

| Node | Error |
|---|---|
| Chart | `#REF!` when an XY op's options name a column missing from the data; `#TYPE!` when a named y or size column is non-numeric, or when values are dates (§ Chart). The card shows the error chip. |
| Merge Plots | `#TYPE!` when an input plot has no x/y plane or cannot share the numeric plane of an XY merge. |
| Histogram | `#DOMAIN!` when `bins` is not 1 or more. |
| Sankey | `#SHAPE!` when every flow closes a loop. |
| Candlestick | `#SHAPE!` when the Frame has fewer than four columns. |
| Gantt | `#VALUE!` when no task column exists or a task lacks Start or Finish. |
| US Map | `#REF!` when options name a missing column or the Frame has no coordinate columns; `#TYPE!` when the size column is non-numeric. |

A `SolError` on a `chart` output renders as an error on every surface: Display's error box, a Report's inline error code, Merge Plots' error chip, and the shared figure card's error code with its message as tooltip.

Empty data is never an error:

- **Em-dash placeholder (`solenoid-node__display-value--empty`):** Renderers show the muted em-dash box whenever there is nothing to plot: the series path with no finite values (across all series for multi-series charts), Pie with no positive slice, Funnel or Radial with no non-negative value, Treemap with no positive value, Sankey with no drawable flow, XY with no valid point, Waterfall, Candlestick, Boxplot, Calendar Heatmap, Waffle, or Vector Field with no rows, Heatmap with no numeric values, and Contour or Surface with fewer than two coordinates on an axis or no finite height.
- **Other empty states:** Canvas figures whose rows are all unusable (all-gap candles, all-zero waffle) render a blank canvas. KPI and gauges draw their chrome with a dash for null values (Dial at 0%). Record with no data draws empty boxes. Candlestick with no columns and Gantt with no plan emit null, which surfaces render as empty.
- **In-data blanks and errors:** Blank and error cells within data arrays are treated as gaps rather than zeros in Sparkline, Chart, Waterfall, Candlestick, Calendar Heatmap, Heatmap, Contour, Surface, and Vector Field. Proportion and Sankey treat blank values as 0, which draws nothing.
