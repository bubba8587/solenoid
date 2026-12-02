Solenoid 1.7

> **DRAFT (2026-12-02), for the author to edit before the release.** Built from the `NEXT_RELEASE` cards in
> `nodeCatalog.ts` and the commits on `develop` since v1.6.2. Left out on purpose, as in 1.6: the Choice Ladder,
> Gantt, Schedule and Earned Value (still hidden), Isolate (switched off) and the headless CLI (unpublished). Anything
> merged after this draft needs adding; `git log v1.6.2..develop` is the list.

Dashboards you arrange live, a Controls card for filters, your own HTML pages, small multiples, an optimization suite
(Solver, routing, assignment, staffing) and a US Map. Runs free in your browser at solenoid-ngc.com; the Windows exe and
the Linux .deb are below.

Highlights

- Dashboards arrange live on the board: drop a box beside another to share a row, under one to stack, or on a row's top or
  bottom edge to start a new row. Snapped boxes size together; a box loosened from its neighbors sizes on its own. Boxes can hide their
  label or frame and align left.
- Controls: a panel of filters and choices, set up in Edit Controls.
  - Filters narrow a table by its columns: pills, dropdowns, a search box and From/To ranges, all together. Clear Filters
    empties them at once.
  - A choice passes one of its wired options on to another card's setting, such as a Top N or a sort.
  - On a Dashboard, a Report or a page, a pick works as it does on the card.
  - A filter's values read in their column's own format and unit, as a table's cells and a chart's labels do: a month
    column formatted `MMM YYYY` offers `Mar 2026`, and a dollar column's range reads `$1,435,954`.
- HTML Page: your own page from an HTML file and a CSS file in the data folder, shown full screen.
  - Each `{{ name }}` becomes an input: a number or text prints in place, and a chart, table or diagram draws as a box,
    as on a Dashboard. Knap's `{% for %}` and `{% if %}` work too.
  - A Controls panel in a page filters the whole page through the graph, with no script.
  - Pictures and fonts come from the data folder, a link to another page's file opens that page, and Ctrl+P prints it.
- Optimization:
  - Solver: how much of each option to use for the best total within limits (a product mix, a diet, staffing). Excel's
    Solver, Simplex LP.
  - Greedy Queue builds a plan one pick at a time; Local Search improves it by small moves and swaps.
  - Assignment gives each person one job at the lowest total cost or highest score.
  - Shortest Path finds the cheapest route through a table of links.
  - Pareto Front keeps only the options nothing beats on every measure.
  - Staffing (Erlang C): how many people a queue needs, with each level's chance of waiting and share started on time.
- US Map: a pin per row on a map of the states, colored, sized and named by columns, Lower 48 or all 50. Geocode gives a
  place name its coordinates.

Charts

- Small multiples: `facet` splits a chart into a panel per group, sharing one scale, on bar, line, pie, scatter and
  waterfall charts.
- Series in rows or columns (Chart Builder, Series in): a table's rows can be the series.
- Value labels on Column and Bar, in a format you choose.
- A right-hand axis for named series (`secondary_y`), on Column, Line and Area.
- A range slider under Column, Line and Area (`brush`) to zoom and pan.
- Marker shapes by matplotlib's codes or by name.
- A value's unit shows on KPI cards, chart axes and table grids: a dollar column's total reads in dollars.

Tables and records

- Column marks: a number column can draw a bar behind each value (data bars) or tint its cells by value (a color
  scale), in tables, on a Dashboard and in the Pivot view.
- Head takes the Top N or Bottom N by a column.
- TRANSPOSE turns a table, its header row becoming the first column.
- A Record Board's lanes come in a named order with empty ones kept, wrapped as a grid of small multiples; a Chip
  column draws as a chip on a card; cards come Boxed, Plain or on One line.
- Every field that names an incoming column offers a column picker.
- Pivot totals sit in their own rows.

Fixes

- A computed column's `@name` that matches no column answers `#REF!` naming it, rather than reading 0, so a column a
  filter or pivot drops can't quietly total as zero.
- Pack formulas and cards carry their inputs' units.
- Get Column reads a column by name only; digits are a name, never a position.
- Alerts clear themselves when their card's status changes; Clear All is on a right-click.
- An edit serializes the graph once, and autosave reuses it.
