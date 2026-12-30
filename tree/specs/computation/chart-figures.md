---
aliases: ["Chart figures"]
tags: [spec, computation]
---
<!-- [[C137]] -->
<!-- [[C100]] chartIsAValue, [[C96]] chartOptionsAreMatplotlib, [[B2]] webTryDesktopFull, [[C71]] noBarEditing, [[C118]] formatTravelsWithValue, [[C26]] opArgDistinct, [[B18]] safeToShare, [[C114]] cardsView -->

# Spec: Chart figures

Serves [[C100]] chartIsAValue, [[C96]] chartOptionsAreMatplotlib, [[B2]] webTryDesktopFull, [[C71]] noBarEditing, [[C118]] formatTravelsWithValue (the Format Controller's `chart` family), and [[B11]] maximalMerge (the XY family). This spec defines the figure value model, the options string that configures it, render dispatch, surface sizing, Format Controller styling, and error handling. Per-figure node payloads and renderer details (Recharts, CSS/Canvas, Mermaid) live in [[chart-figure-catalog]].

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

`ChartValueOp` is the union of the Chart node's eleven ops (`column`, `bar`, `line`, `area`, `scatter`, `xyline`, `pie`, `radar`, `radialbar`, `funnel`, `bubble`, defined as the keys of `CHART_OP_META`) and the nineteen special ops in `CHART_SPECIAL_OPS` (`kpi`, `scale`, `proportion`, `sankey`, `surface`, `contour`, `waterfall`, `candle`, `boxplot`, `calheat`, `heatmap`, `quiver`, `record`, `overlay`, `gantt`, `ladder`, `forecast`, `usmap`, `locboard`). `chartValueOps()` enumerates every op at runtime, and `chartPopupCoverage.test.ts` verifies that every op reaches the shared popup path.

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
| `usmap` | `scope: "lower48" \| "all50"`, `lat` and `lon: number[]` (one pin per drawn row in row order), optional `text?: string[]` (pin labels), optional `c?: (number \| null)[]` (a numeric value or an index into `cCats` for text color columns), optional `cCats?`, `cRange?: [lo, hi]`, `s?: (number \| null)[]`, `sRange?`, optional `symbol?: number[]` (an index into `symbolCats`, the shape column's values), optional `hover?: string[][]` (each pin's hover card cells), `names: { c?, s?, text?, symbol?, hover?, region? }` (column names for the hover card and legends), each pin's `region?: number[]` (a group index), `ring?: (number \| null)[]` (miles) and `toLat?`/`toLon?: (number \| null)[]` (a second place), the Lines layer `lines?` (`{ lat, lon, name, group?, groupName? }`), `groups?` (region and line group names where the pins carry no color categories; otherwise a group indexes `cCats`), and `skipped` (count of rows, the layers' included, lacking finite in-range coordinates). |
| `locboard` | `locations`, `due`, `items`, and row-major `status`, `need` and `have` grids ([[distribution-pack#Location Board]]). |
| `quiver` | Same-shaped `(number \| null)[][]` matrices `u` and `v` giving the x and y vector components for each cell. |
| `record` | Structured card, board, gallery, or list payload (see The Record figure). |
| `overlay` | `series: OverlaySeries[]` and optional `labels?: (string \| number)[]`. Each `OverlaySeries` is `{ name, kind: "line" \| "area" \| "column" \| "bar", values: (number \| null)[], color?, markersize?, linewidth?, alpha?, marker?: boolean, secondary?: true }`, with `secondary` set when the source's `secondary_y` selects that series. |
| `xy` | `series: XYSeries[]`, optional `xcats?: string[]` (set when x is a text column, with each x value storing an index into `xcats`), optional `xDate?: true` (set when x is a date column, with each x value storing a date serial), and `names: { x?, y?, s?, c?, text? }` (column names for tooltips and colorbars). Each `XYSeries` is `{ name, points: (XYPoint \| null)[], line: "solid" \| "dashed" \| "dotted" \| "dashdot" \| "none", marker: boolean, color?, markersize?, linewidth?, alpha?, sRange?, cRange?, cCats? }`, storing points in row order with `null` as a gap; each `XYPoint` is `{ x, y, s?, c?: number \| string, text? }`. `sRange`, `cRange`, and `cCats` span all series from the same source. Chart emits this payload with op `scatter`, `xyline`, or `bubble`, and an XY Merge Plots emits it with op `overlay`. |
| `ladder` | `LadderPayload` as computed by [[frame-analysis-verbs#Choice Ladder]]: `options` in rank order (`name`, `score`, `costs` per resource, `value` per criterion), `criteria`, `resources` (`name`, `limit`, `floor`—both `null` for a rough cost—and the cost column's `format`), `states` (`id`, `depth`, `share` of flow, `taken`, `end`), `edges` (`from`, `to`, `pick`, `share`, `kind`: `clear`, `close`, `chosen`, `passed`, `must`, `required`, or `quota`, plus `struck` for options passed over and `conflicts` for options clashing with the pick), `main` (the main line's edges), `choices`, and `ruledOut` (names excluded before building the ladder). |
| `gantt` | `GanttPayload` from `@solenoid/gantt-layout`: tasks in depth-first WBS order, links, non-working spans, weekend days, holidays, `today`, `statusDate`, `projectStart`, `projectFinish`, per-task predecessor text, and resolved `view` options. The package README owns the full field list. |

### `MermaidValue`

A `MermaidValue` has the shape `{ __mermaid: true, source: string, title?: string }`. The `source` field stores Mermaid diagram text, and `title` uses the Mermaid node's label or defaults to `"Diagram"`. It travels on the same `chart` socket as `ChartValue`.

Tests:

- `chartValue.test.ts` verifies the chart value shape and ops.
- `chartLabel.test.ts` verifies `sanitizeChartLabel`.
- `chartPopupCoverage.test.ts` verifies that every op reaches the popup.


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
| `color` | non-empty text (any CSS color or palette slot name) | Display kind accent | Sets the single-series mark color; palette slot names (`green`, `amber`) adapt to theme changes, and text the browser reads as no color keeps the default. |
| `grid` | boolean | on | Toggles grid lines on axed figures. |
| `marker` | boolean, or a shape given by matplotlib code (`o`, `s`, `D` or `d`, `^`, `+`, `P`, `x` or `X`, `*`, case-sensitive) or name (`circle`, `square`, `diamond`, `triangle`, `cross` or `plus`, `star`, `wye`, where `Y` is a custom code). Codes lacking exact Recharts shapes map to the nearest equivalent: `.`, `,`, `p`, `h`, `H`, and `8` draw as a circle; `v`, `<`, and `>` as a triangle; and `x` and `X` as a cross. | on for single-series axed line, area, radar, and XY Line, and always on for Scatter and Bubble; off elsewhere | Controls point markers on line, area, radar, and XY series. Specifying a shape enables markers and draws via Recharts `Symbols` scaled to equal circle area for the given radius so shapes appear balanced; `off` hides markers, including on Scatter. Chart Builder exposes this as a Markers dropdown (Default, None, then shapes). |
| `ylim` | `lo,hi` (either side optional) | none | Sets `ymin` and `ymax`. |
| `ymin`, `ymax` | number | open (`auto`) | Sets value-axis bounds (the horizontal value axis on Bar). Setting only one bound keeps the other at its automatic default: Column, Bar, Line, Area, and Radar anchor their floor at 0 (expanding for negative data) so `ymax=1000` alone does not raise the floor to the minimum value, while XY figures fit any unset bound to the data. With both set, the axis ticks on round steps from one bound to the other (`endTicks`: 0 to 100 by 25), and on a short plot keeps every k-th of them counted from zero (`fitTicks`). |
| `linewidth`, `lw` | number | 1.5 | Sets line, area, and radar stroke width. |
| `markersize`, `ms` | number greater than 0 | 2 on lines, 3 on scatter | Sets marker radius in pixels. |
| `alpha` | number | 0.25 on area and radar fill (0.18 when two or more area series overlap); opaque on lines, bars, and dots | Sets mark opacity: fill opacity for areas, radar polygons, and bars, and stroke/fill opacity for lines and scatter dots. |
| `fontsize` | number greater than 0 | 10 | Sets base text size in points, capped by the figure's width ([[#What a figure shows at its size]]); all figure typography scales by `fontsize / 10`. |
| `pielabels` | `off`, `outside` (`leader`, `on`, or a true boolean), or `inside` (`center`, `on-chart`); a false boolean maps to `off` | outside | Controls Pie category labels. |
| `xlim` | `lo,hi` (either side optional) | none | Sets `xmin` and `xmax`. |
| `xmin`, `xmax` | number | open (`auto`) | Sets x-axis bounds on XY figures. |
| `aspect` | `equal` or `auto` | auto (equal on Heatmap) | On XY figures, `equal` pads axis ranges so one unit spans equal pixels on x and y (rendering circles round) using round-number ticks. On Heatmap, `equal` draws square cells and `auto` stretches cells to fill the plot. |
| `linestyle`, `ls` | `-` or `solid`, `--` or `dashed`, `:` or `dotted`, `-.` or `dashdot`, or `none` | `solid` on XY Line, `none` on Scatter and Bubble | Connects XY series points in row order, breaking at gaps. |
| `x`, `s`, `c`, `annotate`, `by` | non-empty text (column name) | see XY plots | Names the x, size, color, point-text, and series-splitting columns of an XY figure (`s` and `c` come from pandas; `annotate` and `by` are custom). |
| `lat`, `lon` | non-empty text (column name) | standard coordinate column names (see US Map) | Names the US Map latitude and longitude columns (plotly's `scatter_geo` names). |
| `symbol` | non-empty text (column name) | none (every pin the `marker` shape) | Names the US Map's shape column (plotly's `symbol`): its values take circle, square, diamond, triangle, cross, star and wye in turn, with a legend. |
| `hover` | comma-separated column names | every column but the place and the pin's name, the first eight | Names the columns the US Map's hover card shows (plotly's `hover_data`). |
| `size_min`, `size_max` | positive number (px, at most 80) | 5 and 18 | A US Map pin's diameter at the size column's smallest and largest values. |
| `cluster` | boolean | off | On the US Map, pins nearer than 22 px draw as one count; a click on a count zooms to its pins. |
| `geodesic` | boolean | off | On the US Map, lines follow the great circle between places rather than a straight line on the map. |
| `region` | non-empty text (column name) | none | Groups the US Map's pins by the column's values, each group shaded as a region. |
| `ring` | a column name, or a positive number (miles) | none | A dashed circle around each US Map pin, of the column's radius or the one given, in miles (a length unit converts). |
| `to_lat`, `to_lon` | non-empty text (column names), both | none | A line from each US Map pin to its row's second place. |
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
| `secondary_y` | `True` (all series) or comma-separated series names (case-insensitive); `False` disables it, an earlier `True` included. Only `True` and `False` act as flags because `y`, `n`, `on`, or `1` can be column names. | off | Mirrors pandas `secondary_y` on Column, Line, and Area. Named series plot against a right-hand value axis scaled to their own values and append `Name (right)` in the legend, while the primary axis retains remaining series plus `ymin`, `ymax`, and `ylabel`. When all series use the right axis, the sole axis and its label move to the right and Line charts reserve left margin for the first category label. Stacked charts stack independently per axis. Naming a missing numeric column returns `#REF!` `"The options put "X" on the right axis, but the data has no number column of that name"` (`right_axis_names`), and on a List chart instructs using `secondary_y=True`; Chart canonicalizes matched names to column spelling (or `True` for single-series charts). Merge Plots preserves `secondary_y` per series so a Line overlaid on a Column can use its own axis. Bar and Histogram drop it (having no right axis), XY figures ignore it, and merging a Line or Area carrying `secondary_y` into an XY merge returns `#VALUE!` `"Plot N puts series on a right axis, which an x/y plane … has no room for"`. |
| `brush` | boolean | off, but a wide Column, Bar, or Merge Plots with more bars than fit turns it on by itself ([[#What a figure shows at its size]]) | Custom key (Recharts `Brush`) for axed Column, Line, and Area charts. Places a 24 px range slider beneath the plot showing a thinned overview of all series with draggable ends to zoom and a draggable window to pan (`RangeSlider` in `chartRender.tsx`). The plot renders only rows inside the window, re-thinned to plot width so zooming reveals previously thinned rows, and auto-fits the value axis when `ymin`/`ymax` are unset. The slider state is ephemeral viewer state (initialized to all rows, unsaved, and reset when row count changes), blocks card dragging, and hides when fewer than three rows exist. |
| `plotby` | `columns` (`column`, `cols`) or `rows` (`row`) | rows on Radar, columns elsewhere | Custom key (Excel's `PlotBy`, since matplotlib plots DataFrame columns only): selects whether Frame series run down columns or across rows (see Chart). Read only by the core. |
| `facet` | non-empty text (column name) | none | Custom key (seaborn's `col`): names the column that splits a chart into a panel per value (see Chart). Read by the core. |
| `wrap` | whole number 1 to 12 | as near square as fits | Sets panel count per row for `facet` and lane count per row for a Record Board. |
| `radarscale` | `axis` (`normalize`, `normalized`, `independent`) or `shared` (`raw`, `absolute`) | axis (auto-switches to `shared` when `ymin` or `ymax` is set) | Controls multi-series Radar radius scaling. `axis` normalizes each spoke to 0–1 by its maximum so large-scale columns (such as dollars alongside 0–10 scores) do not dwarf smaller ones, plotting negatives at the center; `shared` uses one unnormalized radius. Setting `ymin` or `ymax` switches multi-series Radar to `shared` so the bounds take effect. |
| `curve` | `linear`, `monotone`, `natural`, `basis`, `step`, `stepBefore`, `stepAfter` | linear | Sets the interpolation curve for Line, Area, and XY Line series (Recharts `type`). Inert on an XY Line colored along its length by a numeric `c`, which draws segment by segment. |
| `connect_nulls` | boolean | off | Bridges missing/blank values across gaps on Line and Area series (Recharts `connectNulls`). |
| `bar_radius` | number ≥ 0 (px) | 0 | Rounds the outer corners of Column and Bar rectangles (Recharts `radius`). |
| `inner_radius` | number 0–90 (% of outer radius) | 0 | Turns a Pie into a donut chart (Recharts `innerRadius`). |
| `start_angle` | number (degrees) | 0 | Sets where a Pie's first slice starts, counterclockwise from the right (Recharts `startAngle`); alone it turns the whole pie, and with `end_angle` it draws a half or partial one. |
| `end_angle` | number (degrees) | `start_angle` + 360 | Sets the ending angle of a Pie (Recharts `endAngle`). |
| `pad_angle` | number ≥ 0 (degrees) | 0 | Adds angular spacing between Pie slices (Recharts `paddingAngle`). |
| `reversed` | boolean | off | Runs the category or x axis from its far end on Column, Bar, Histogram, Line, Area, Scatter, XY Line, and Bubble (Recharts `reversed`), reference marks with it; the value axis never turns. On Bar the categories run down the left, so the last comes first. The range slider's overview keeps the data's order. |
| `tick_angle` | number (−90 to 90 degrees) | 0 | Turns the category labels of Column, Line, and Area (Recharts `angle`). The axis takes the height the turned labels need, up to a share of the plot, past which a label ends in an ellipsis; labels that would touch are skipped (`slantedLabels`). |
| `xscale` | `linear` or `log` | linear | Sets the x-axis scale of numeric XY figures (Scatter, XY Line, Bubble). |
| `legend_pos` | `bottom`, `top`, `left`, `right` | bottom | Places the legend of every figure that has one: several series, Merge Plots, an XY color column, Radial, Waffle and US Map. `left` and `right` stack it in a column beside the plot, centered on it, as wide as the names it shows and at most a third of the figure, a longer one ending in an ellipsis; a color scale stands upright there (`SideScale`). A Radial, Waffle or map keeps its shape, so its legend sits by the drawing and the two are centered; a map's card is then shorter. A `top` row is centered on the plot too, clear of the Expand button. One helper lays them all out (`legendSide`, `LegendAround`, `SeriesLegend.tsx`). |
| `sync_id` | non-empty text | none | Links tooltip hover and cursor across charts sharing the same `sync_id` (Recharts `syncId`). |

When every plotted numeric column on a chart shares a sensible display format (currently `percent`, when no unit overrides it), the chart inherits `axisFormat: "percent"` so axis ticks and bar value labels render as percentages without needing an explicit `fmt`.

### Keys read elsewhere

| Key | Read by | Values |
|---|---|---|
| `cardsize` | Record (`nodes/docs.rs`) | `s`, `m`, or `l` (single letter only). |
| `show` | Record (`nodes/docs.rs`) | A whole number from 1, or `all`: how many records a view draws, a Board's to a lane (60 when unset); the popup can draw more ([[#What a figure shows at its size]]). |
| `lanes`, `wrap` | Record's Board (`nodes/docs.rs`) | Comma-separated lane names; whole number 1 to 12. |
| `clamp` | Record (`nodes/docs.rs`) | `on`, `true`, `yes`, or `1`. |
| `layout`, `zoom`, `fit`, `tiers`, `collapse`, `fiscal_start`, `week`, `window`, `columns`, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `group_by`, `labels`, `minutes`, `histogram` | Gantt (`parseGanttViewOptions`) | Follows the gantt-react README option keys. Defaults when absent: `layout=gantt`, `zoom=fit`, two header rows, all levels expanded, ISO weeks, January fiscal year, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `group_by`, and `labels` enabled, and `histogram` and `minutes` disabled. Each `window` bound parses as a date, ignoring unreadable or ambiguous bounds. |

Each parser extracts only its own keys from the shared string and ignores all others, allowing chart keys and specialized figure keys to coexist in one options string.

### Which renderer reads which key

**MUST** ([[C96]] chartOptionsAreMatplotlib): For each chart type, the Chart Builder must offer the exact set of options that chart type renders, neither more nor fewer, and every offered option must visibly affect the figure on the node card, in a Display, in the popup, and in a Report. Because most users configure charts through the Chart Builder rather than typing raw strings, missing options are undiscoverable and inert options look broken. Adding an option to a renderer requires exposing it in the Chart Builder in the same change, and removing support requires removing it from the builder. `chartOptionsRead.test.ts` draws every target Recharts draws through its card and its view, sets each offered option, and fails on one that changes nothing; a new offered key needs a sample value there. `chartTitles.test.ts` covers titles and that every offered key is parsed. *Unenforced:* the other direction (an option read but not offered), and the canvas and map figures, which draw in the browser only; check those by eye. Reopen if options later move to per-type fields whose schema can be derived automatically.

Any key a renderer does not consume is inert on that figure. Each Chart Builder target's key list (`CHART_BUILDER_TARGETS`) matches the table below ([[C96]] chartOptionsAreMatplotlib), where the target's `op` names the rendered figure.

| Target (`op`) | Keys read |
|---|---|
| Column, Bar, Histogram (`column`, `bar`) | `title`, `xlabel`, `ylabel`, `color`, `grid`, `ymin`/`ymax`, `alpha`, `fontsize`, `reversed`; plus `bar_radius`, `annot`, `fmt`, `legend_pos`, `sync_id`, `plotby`, `stacked`, `facet`, and `wrap` on Column and Bar (omitted on single-series Histogram); plus `tick_angle`, `secondary_y` and `brush` on Column only (dropped on Histogram). On Bar, the value axis is horizontal. |
| Line, Area | Same as Column without `bar_radius`, `annot`, `fmt`, or `stacked`, plus `plotby`, `facet`, `wrap`, `marker`, `linewidth`, `markersize`, `secondary_y`, `brush`, `curve`, and `connect_nulls`; Area also reads `stacked`. |
| Scatter, Bubble | `title`, `xlabel`, `ylabel`, `color`, `grid`, `ymin`/`ymax`, `alpha`, `fontsize`, `reversed`, `facet`, `wrap`, `marker`, `x`, `y`, `s`, `c`, `cmap`, `annotate`, `by`, `linestyle`, `aspect`, `xscale`, `yscale`, `xmin`/`xmax`, `linewidth`, `markersize`, and `legend_pos`. |
| XY Line | Same as Scatter, plus `maxgap` and `curve`. |
| Pie | `title`, `fontsize`, `plotby`, `pielabels`, `inner_radius`, `start_angle`, `end_angle`, `pad_angle`, `facet`, `wrap`. |
| Radar | `title`, `grid`, `plotby`, `facet`, `wrap`, `marker`, `radarscale`, `ymin`/`ymax`, `linewidth`, `markersize`, `alpha`, `fontsize`, `legend_pos`. |
| Radial, Funnel | `title`, `fontsize`, `plotby`, `facet`, `wrap`; plus `legend_pos` on Radial. |
| Merge Plots (`overlay`) | `title`, `xlabel`, `ylabel`, `grid`, `aspect`, `xmin`/`xmax`, `ymin`/`ymax`, `yscale`, `maxgap`, `linewidth` (fallback for series without one), `fontsize`, `legend_pos`; each series retains its inherited `color`, `markersize`, `linewidth`, `alpha`, `marker`, and right-axis placement (`secondary_y` on Line/Area/Column merges; dropped on Bar and rejected on XY merges). |
| KPI, Gauge (`scale`), Proportion, Sankey, Waterfall, Candlestick, Boxplot | `title`, `fontsize`; plus `facet` and `wrap` on Waterfall. |
| Calendar Heatmap | `title`, `period`, `cmap`, `center`, `vmin`/`vmax`, `cbar`, `fontsize`. |
| US Map | `title`, `fontsize`, `lat`, `lon`, `c`, `s`, `symbol`, `annotate`, `hover`, `color`, `marker`, `cmap`, `markersize`, `size_min`/`size_max`, `alpha`, `linewidth`, `cluster`, `geodesic`, `region`, `ring`, `to_lat`, `to_lon`, `order`, `palette`. |
| Contour (Surface, Flat view) | `title`, `xlabel`, `ylabel`, `cmap`, `center`, `vmin`/`vmax`, `cbar`, `fontsize`. |
| Surface (3-D view), Vector Field | `title`, `cmap`, `fontsize`. |
| Heatmap, Histogram 2-D | `title`, `xlabel`, `ylabel`, `cmap`, `center`, `vmin`/`vmax`, `annot`, `fmt`, `cbar`, `aspect`, `origin`, `fontsize`. |
| Record | `title`, `c`, `fontsize`, `cardsize`, `cardstyle`, `clamp`, `show`, `lanes`, `wrap`. |
| Gantt, timeline | `title`, `fontsize`, `zoom`, `tiers`, `layout`, `fit`, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `labels`, `histogram`, `minutes`, `window`, `columns`, `collapse`, `group_by`, `week`, `fiscal_start`. |
| Gantt, `layout=calendar` | `title`, `fontsize`, `layout`, `critical`, `minutes`, `window`, `week`. |

Data-dependent exceptions that the Chart Builder cannot predict statically:

- **Series count:** Multi-series Column, Bar, Line, Area, Scatter, XY Line, and Bubble charts take colors from the palette, making `color` inert. `radarscale` applies only to multi-series Radar, and setting `ymin` or `ymax` automatically switches multi-series Radar to `shared` scaling so the bounds take effect.
- **Data shape:** `markersize` is inert whenever points are sized by an `s` column (including Bubble charts with a third numeric column). `linewidth` is inert on Scatter and Bubble without `linestyle`. `aspect` and `xmin`/`xmax` are inert on a Merge Plots with no XY source, and `aspect` is inert on XY figures with a text x column.
- **Mode:** Surface's Flat view corresponds to the Contour target, while its 3-D view corresponds to the Surface target.

### Serialization and the Chart Builder

- **Serialization order (`serializeChartOptions(fields)`):** The serializer emits only populated fields joined by `;` (so an untouched builder outputs `""`), in the fixed order `title`, `xlabel`, `ylabel`, `color`, `grid`, `marker`, `pielabels`, `radarscale`, `plotby`, `stacked`, `secondary_y`, `brush`, `zoom`, `layout`, `tiers`, `fit`, `critical`, `baseline`, `arrows`, `today`, `weekends`, `labels`, `histogram`, `minutes`, `window`, `columns`, `collapse`, `week`, `fiscal_start`, `status`, `group_by`, `cardsize`, `clamp`, `show`, `lanes`, `facet`, `x`, `y`, `s`, `c`, `annotate`, `by`, `linestyle`, `aspect`, `cmap`, `annot`, `fmt`, `cbar`, `origin`, `xlim=lo,hi`, `ylim=lo,hi` (emitted when either bound is finite, leaving an unset side blank), `linewidth`, `markersize`, `alpha`, `fontsize`, `vmin`, `vmax`, `center`, `maxgap`, and `wrap`. Text values are trimmed with blanks skipped, and numbers must be finite.
- **Value inputs vs. Pick controls:** The Chart Builder node outputs one string on `result` and divides its option fields into two categories:
  - *Values* (16 text inputs and 13 number inputs: title, axis labels, `x`, `y`, `secondary_y` labeled Right y columns, `s`, `c`, `annotate`, `by`, `color`, `fmt`, `window`, `columns`, `lanes`, `facet`, limits, sizes, and `wrap`) expose sockets so dynamic data or sliders can drive them. Each resolves to its wired value or else its card literal, with a wired blank leaving the field unset rather than falling back to the literal.
  - *Picks* (all toggles and fixed-list choices, listed in `CB_PICK_FIELDS` in `nodes/visual.ts`) have no sockets because they are card settings rather than data inputs ([[C26]] opArgDistinct), saving directly on the node for the body to read. Checkboxes align in a two-column grid of row-height cells and track each figure's default (`TOGGLE_KEYS`: Grid, Colorbar, and Gantt's Critical path, Baseline, Arrows, Today line, Status line, Weekend shading, Bar labels, and Project groups start checked); leaving a checkbox at its default keeps the serialized field empty, while toggling off default stores `on` or `off`. Dropdowns store `""` for their target-specific default (so Aspect displays square cells on Heatmap and fill the plot elsewhere, and Series in displays Rows on Radar and Columns elsewhere). The Colormap dropdown lists every map by family along with its reversed variant.
- **Target selection and switching:** The builder's `target` (one of 28 `CHART_BUILDER_TARGETS`, defaulting to `column` and falling back to `column` for stale saved targets) selects which rows appear (`chartBuilderKeys`) via a two-level `group` dropdown. Each Chart op, Histogram, Histogram 2-D, and Merge Plots is its own target matching the table above; categorical ops (Pie, Radar, Radial, Funnel) omit `color` because they use the categorical palette. Because Gantt's `layout=calendar` renders its own grid and always outlines today, shades weekends, and labels chips, it exposes only `title`, `fontsize`, `layout`, `critical`, `minutes`, `window`, and `week`.
  - Calling `setTarget` to switch targets prunes cables and clears values for every field the new target does not read, ensuring the builder only stores valid keys for its target.
  - Within the Gantt target, switching to `layout=calendar` hides timeline-only rows without clearing them so switching back restores timeline settings; any timeline-only row that is wired or set stays visible and dimmed under Not used by the Gantt calendar.
- **Every option has a row:** the card draws its rows from four lists (`STR_KEYS`, `TOGGLE_KEYS`, `SELECT_KEYS`, `NUM_KEYS`), and a `ChartBuilderKey` in none of them is a compile error (`everyOptionDrawn`). Until 2026-12-30 `facet`, `show` and `lanes` were accepted, saved and tested, and the card never drew them.
- **Splitting a chart:** Facet (`facet`) and Panels per row (`wrap`) sit together, last on a short card and in a Facet section on a sectioned one, where the row reads By column (author 2026-12-30: "small multiples" means nothing to a reader, so no label says it). On the Record target `wrap` reads Lanes per row, beside Lanes.
- **Collapsible sections:** When a target exposes more than ten rows, secondary rows group into collapsible sections (`SECTIONS` in `ChartBuilderNode.tsx`: Columns, Style, Layers, Axes, Color scale, Values, Facet, Timeline, Shown, Calendar), automatically expanded whenever any row inside is wired or set (DESIGN.md § Card sections). Inside a section, row labels omit redundant prefixes (`SECTION_LABELS`, such as X under Columns or Min under Color scale) while sockets retain full names for collapsed cards and cables. Shorter targets render flat without section headers.

Tests:

- `chartOptions.test.ts` covers the options string grammar and key parsing.
- `chartOptionsRead.test.ts` verifies that every option offered for a Recharts figure changes its drawing.
- `chartTitles.test.ts` verifies that every Chart Builder target offering a title draws one, maps to a real op, and offers only keys recognized by a parser.

## Render dispatch

`ChartFigure({ value, width, height, axes = true, fontScale, recordNav, recordMore, ladderAction, controlAction, virtualize, valueFormat })` in `chartView.tsx` is the single dispatcher that renders any `ChartValue`. Every surface—figure cards, Display, the chart popup, Report embeds, socket peeks, and Composite boundaries—routes through it. Dispatch matches `op` together with `payload.kind`:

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
- **Opening the chart popup:** Clicking a `Chart` chip (`ChartChip`) opens the popup titled by the chip label, else the value's title, else `Chart`. An expand button in the top-right corner of Chart, Merge Plots, Sparkline, Record, Display, and the figure cards `makeFigureComponent` builds opens the same popup, and so do a figure's own button for what it left out ([[#What a figure shows at its size]]) and a combined piece's Drill In ([[#Combined pieces]]).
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

The `chart` family exposes a single display-only control, text scale `chartFontScale` (×0.8, ×1 default, ×1.25, ×1.5, ×2), which never alters the chart object on the cable ([[C118]] formatTravelsWithValue; full table in [[format-model]]). It multiplies with the chart's own `fontsize`, once that is capped by the figure's width: payload figures receive `fscale = chartFontScale · fontsize / 10`, and Recharts series figures compute the same product directly.

- **Consumers:** Chart and Merge Plots cards read a Format Controller docked on their own output; Display resolves it via `resolveDisplayAnnotation` (checking the Display first, then its source output or downstream); the chart popup reads the Format Controller on its originating node; and Report embeds use the Format Controller resolved for that reference. Other figure cards do not read `chartFontScale`.
- **Affected figures:** Text scaling applies to all Recharts series figures, Overlay, XY, Treemap and Sankey labels, KPI, Bar gauge, Record (via `--chart-fscale`), Gantt, Waffle's legend, and canvas text in Waterfall, Candlestick, Boxplot, Calendar Heatmap, Heatmap, and Contour. It does not affect Dial, Surface, or Vector Field.

Tests:

- `fcLambdaChart.test.ts` verifies that a Format Controller's view-as and chart text scale reach a downstream Display through the real node resolution chain.

## Combined pieces

Pie, Treemap and Waffle draw parts of one whole, so the part or parts too small to see are one gray piece (`combineSmall.ts`; author 2026-12-30): any under 1% of the whole (`smallShare`), one of a waffle's squares. Share alone decides it, never pixels (author 2026-12-30: "i dont wanna derive this from the pixels"), so a card and its popup combine the same parts. A Sankey combines only its small ends (below). Funnel, Radial, Radar and bars never combine: their values are steps or separate amounts, and a sum of some of them is a number that isn't in the data.

- **One alone is gray too** (author 2026-12-30), at the least size below, since it is as hard to see as several. It goes by its own name (`pieceName`), and its panel gives its value and share with no Drill In. Gray so says one thing: too small to draw to scale.
- **Two or more** are one gray piece, last: gray, since it is no category of its own.
- **A least size** (`drawnSizes`; author 2026-12-30: "a false minimum size"): a combined piece too small to see or press is drawn bigger than it is, 6 px at a pie's rim, one square of a waffle, a strip 6 px thick or more in a treemap. The pixels hold whatever share of the whole they take (author 2026-12-30: "physical pixels have to override any % requirement"). The other pieces share what is left in their true proportions.
- **A treemap's strip** (`edgeStrip`) runs along the short edge of the largest box. That box is laid out with the strip's area added to its own, so no box loses any and none is covered (a square laid over a corner was "not acceptable"). A combined piece with room for 6 px along the figure's longer side has a box of its own at its true size.
- Every hover and panel gives the true value and share.
- **Its name:** a combined piece is named by its values and its count, `0.5 to 4 (30)`, or `7 (30)` where they are all the same (author 2026-12-30): it says what is in it, and can't clash with a row called Other.
- **Past half the whole** they split by size into pieces of about an eighth, equal values kept in one piece unless they alone pass half the whole; pieces that would then share a name are numbered (`7 (125) #2`). They take the palette's colors, past the ones the named pieces wear (`combinedColor`; author 2026-12-30). One gray pie would say nothing, and drilling into it would show the same pie again; split, each level always holds fewer than the last.
- **A press** opens a panel with its total, its share and everything in it, and **Drill In** (`useCombinedPanel`). On a pie it also spotlights the piece and mutes the rest, as a press on any slice does, and a second press clears that. That opens those rows as the same kind of figure in the popup, under the Cube popup's trail (`Sales ▸ 0.5 to 4 (30)`): a press on a level goes back to it, and Escape goes up one (`drillFigure`, `drillBack`, the popup store's `trail`). Its parts are then shares of that piece alone, so fewer are small, and a combined piece drills in turn.
- **Its label on a pie:** a slice under 3% has no label, but the gray piece always has one, inside mode included, since thin is what it is.
- **A pie label with no room** is cut to what there is, and goes with its line where fewer than three letters would fit, as in four panels across a card; the hover still names the slice.
- **Labels beside a pie never overlap or cross:** those on each side keep their slices' order and move as little as gives each its line (`spreadApart` in `chartCore.ts`, the one helper for labels in a column). The geometry cards' `separate` pushes boxes apart in two directions with no order to keep, and a reference line's label takes a row (`vlinePlaces`): different jobs.
- **Hover** names any piece with its value and share.
- **A Sankey's small ends** (`sankeyParts`): boxes with one flow and nothing past them, on the same box and the same side of it, each under 1% of all that flows, are one gray box there, with the same name, panel, list and Drill In as a pie's piece. Forty of them used to push the big flows off the card. A box in the middle of a path never combines, since each path through it would be lost, and one small end alone keeps its own box, which is named and never too thin to see.
- **A part with no name goes by its place, `#3`** (`partName`; author 2026-12-30), as every one from a List does: a Pie's slices, a Funnel's stages, a Radial's rings, a Treemap's boxes and a Waffle's colors, on the figure, in its legend, its hover and its lists. A Radar's spokes and a bar chart's columns stand on an axis, so they keep its plain numbers.

## How wide text is

`textWidth.ts` is the one place that says how wide a text draws: `textWidth` measures it on a canvas in the app's own face, at the size and weight it is drawn, once per text (`widestText` for the widest of many, `monoWidth` for the mono face, whose characters are all one width). Every gutter, margin, legend and column that keeps room for text asks it, and so does every cut with an ellipsis (`fitText`, `cutText`), on a chart, the location board, the socket pill, the table and geometry cards. Nobody multiplies a letter count by a guess: nine guesses once differed by a fifth, and short names were cut in legends with room beside them (author 2026-12-30: "a deduplicated solid system for text width"). `useAppFaces` draws a figure again once the bundled faces load. Without a canvas, as in a test, a letter counts 0.6 em. The Gantt package is published on its own and keeps its own estimate.

## What a figure shows at its size

One rule for every figure (`figureRoom.ts`, author 2026-12-29): a card's figure keeps its plot, and a wide one, 480 px or more (Expand, a big Display or Dashboard box), shows everything. Size decides it, never which surface it is on.

- **Legends:** at most a quarter of the figure's height on a card and half when wide (`legendMaxRows`).
- **Names beside points** (`annotate` on XY figures): past 20 they draw only when wide; the hover card always has them.
- **Type:** `fontsize` holds up to a 25th of the figure's width, never under the default 10, so a size picked for a Dashboard doesn't crowd a card (`roomyFontsize`, applied once in `ChartFigure`).
- **What is left out is one press away** (DESIGN.md § Buttons). A figure tells the Expand button beside it how many (`useLeftOut`, `ExpandableFigure`), whose four corners part around `+12 more`; with no Expand beside it (a Dashboard box, a report) it draws a button of its own, in the same corner (`FigureMore`) or, for facet panels, Location Board and Records, where the rest would be (`MoreButton`). A figure with no headroom keeps a 17 px strip clear for the count. In the popup (`FullFigure`) everything is reachable in place:
  - Columns and bars too many to draw turn the range slider on by themselves, as they do on any wide figure, and the plot fits the rows it picks.
  - Pie, Treemap, Waffle, Radial, Funnel and Radar list every value (`ItemList`): past 20 rows with a Filter over names and values, and more rows as it scrolls, never another button. Pie, Treemap and Waffle list the largest first, each row in the color of the piece it is drawn in, gray for the combined one (`partsBySize`); the others keep their own order, a funnel's steps being one; Facet panels and Location Board locations scroll.
  - Records draw 300, and 300 more a press (`setRecordsShown`, the `shown` value the core reads over `show`; a card draws 60); the card gets its own number back when the popup closes.
  - A legend's `+12 more` lists the whole legend in place, its names still spotlighting, and Plan Changes lists every change. A Location Board past the core's 400 locations says how many it has instead.

## Errors and empty inputs

Every figure node except Chart uses the error guard's short-circuit ([[compute-pass]]): any top-level `SolError` on an input becomes the `chart` output without running `data()`, and the guard writes that error to `cachedChart` while clearing `cachedPayload` so cards never display stale figures. Chart runs on errors, rendering nothing for a `SolError` on Data and falling back to inline card text for a `SolError` on Options. Node-generated errors:

| Node | Error |
|---|---|
| Chart | `#REF!` when an XY op's options name a column missing from the data; `#TYPE!` when a named y or size column is non-numeric, or when values are dates ([[chart-figure-catalog#Chart]]). The card shows the error chip. |
| Merge Plots | `#TYPE!` when an input plot has no x/y plane or cannot share the numeric plane of an XY merge. |
| Histogram | `#DOMAIN!` when `bins` is not 1 or more. |
| Sankey | `#SHAPE!` when every flow closes a loop. |
| Candlestick | `#SHAPE!` when the Frame has fewer than four columns. |
| Gantt | `#VALUE!` when no task column exists or a task lacks Start or Finish. |
| US Map | `#REF!` when options name a missing column or the Frame has no coordinate columns; `#TYPE!` when the size or ring column is non-numeric; `#VALUE!` when only one of `to_lat` and `to_lon` is named; `#SHAPE!` when the Lines table has fewer than three columns; `#UNIT!` when the ring column's unit is not a length. |

A `SolError` on a `chart` output renders as an error on every surface: Display's error box, a Report's inline error code, Merge Plots' error chip, and the shared figure card's error code with its message as tooltip.

Empty data is never an error:

- **Em-dash placeholder (`solenoid-node__display-value--empty`):** Renderers show the muted em-dash box whenever there is nothing to plot: the series path with no finite values (across all series for multi-series charts), Pie with no positive slice, Funnel or Radial with no non-negative value, Treemap with no positive value, Sankey with no drawable flow, XY with no valid point, Waterfall, Candlestick, Boxplot, Calendar Heatmap, Waffle, or Vector Field with no rows, Heatmap with no numeric values, and Contour or Surface with fewer than two coordinates on an axis or no finite height.
- **Other empty states:** Canvas figures whose rows are all unusable (all-gap candles, all-zero waffle) render a blank canvas. KPI and gauges draw their chrome with a dash for null values (Dial at 0%). Record with no data draws empty boxes. Candlestick with no columns and Gantt with no plan emit null, which surfaces render as empty.
- **In-data blanks and errors:** Blank and error cells within data arrays are treated as gaps rather than zeros in Sparkline, Chart, Waterfall, Candlestick, Calendar Heatmap, Heatmap, Contour, Surface, and Vector Field. Proportion and Sankey treat blank values as 0, which draws nothing. On a Line or Area that draws no markers (several series, by default), a value with a blank on each side has no segment and so draws nothing; the chart adds no dot for it, since markers are one option away (author 2026-12-21: "people are competent enough to turn on dots or not").
