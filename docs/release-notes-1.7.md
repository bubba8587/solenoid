Solenoid 1.7

> **DRAFT (brought up to 2026-12-22), for the author to edit before the release.** Built from the `NEXT_RELEASE` cards in
> `nodeCatalog.ts` and the commits on `develop` since v1.6.2. Omitted, as in 1.6: Choice Ladder,
> Gantt, Schedule, and Earned Value (hidden), Isolate (disabled), and the headless CLI (unpublished). Anything
> merged after this draft still needs to be added; see `git log v1.6.2..develop`.

Live-arranged Dashboards, Controls and Timeline cards for interactive filtering, custom HTML pages, small multiples, an
optimization suite (Solver, routing, assignment, staffing), a US Map, and road distances. Runs free in the browser at solenoid-ngc.com; Windows `.exe` and
Linux `.deb` builds are attached below.

Highlights

- Dashboards arrange directly on the board: drop a tile beside another to share a row, under one to stack, or on a row's top or
  bottom edge to start a new row. Snapped tiles resize together; detaching a tile lets it resize independently. Tiles can hide their
  label or frame and align left.
- Controls: a panel of filters and choices configured in Edit Controls.
  - Filters narrow a table by column using pills, dropdowns, search boxes, and From/To ranges. Clear Filters
    resets all filters at once.
  - One Controls card can narrow several tables at once: a filter applies to every table that has its column.
  - A choice control forwards one of its connected options to another card's input, such as a Top N count or sort key.
  - Controls embedded in a Dashboard, Report, or HTML Page drive the graph the same way they do on the canvas.
  - Filter values use their column's display format and unit: a month column formatted `MMM YYYY` lists `Mar 2026`, and a currency
    column's range displays `$1,435,954`.
- Timeline: filter a table by dragging across days, months, quarters, or years. It also outputs a Mask, so one Timeline can
  drive several pivots.
- HTML Page: render a full-screen custom page from an HTML file and CSS file in the data folder.
  - Each `{{ name }}` placeholder becomes an input socket: numbers and text interpolate inline, while charts, tables, and diagrams
    render as embedded boxes. Knap `{% for %}` and `{% if %}` blocks are also supported.
  - A Controls card embedded in an HTML Page filters the page through the graph with no JavaScript.
  - Images and fonts load from the data folder, links to another page file navigate to that page, and Ctrl+P prints cleanly.
  - On desktop, a page can open in a window of its own where its scripts may run, sealed off from the app and your files.
- Optimization:
  - Solver: Simplex LP optimization (matching Excel's Solver) to find the best mix of options within constraints, such as product
    mix, diet, or staffing models. Goals can also be a formula, including setup fees and price breaks. It solves when you
    press Recalculate, and lists each constraint's slack and shadow price.
  - Greedy Queue builds a plan one pick at a time; Local Search improves a plan with incremental moves and swaps.
  - Assignment pairs each person with one job at minimum total cost or maximum score.
  - Shortest Path finds the lowest-cost route through a table of edges.
  - Pareto Front keeps only the options not dominated on every objective.
  - Staffing (Erlang C): calculates staffing levels for a queue, along with wait probability and service-level percentages.
- Distribution Planning pack (off by default, turn it on under Packs), for getting a known list of things to a known list of places on time:
  - Distribution Plan takes a table with a row per location and a column per item. It says where every item is (on site, on the way,
    ready to send, still to order), when to send and order the rest, the soonest each location can be ready and what it's waiting on.
    It also makes your shipping list and your order list, soonest first, with orders for the same item grouped together.
  - Location Board draws all of it as one grid, a row per location. A check means it's all there. A filled box is waiting on
    you and a border alone is already moving. Click a location, an item or a status to fade everything else.
  - Plan Changes compares two plans, such as before and after a date moves, and says what it does to every location in sentences you can send.
- Inventory pack (off by default, turn it on under Packs):
  - Reorder Planner reads your products and your sales export and lists what to order today: how many, what it'll cost, and what's
    about to run out. It learns each product's reorder point from its own sales, so bulk buyers and slow sellers are both handled.
  - Inventory Simulator plays back your past sales to show when you'd have run out, how much stock you'd have kept, and what it
    would have cost. Leave Reorder point blank and it finds the lowest one that reaches your target in-stock rate.
  - Reorder Point (with its safety stock), Order Quantity, and One-Time Order cards work out when to order and how much. Each one is a
    formula too (`REORDERPOINT`, `SAFETYSTOCK`, `ORDERQUANTITY`, `ONETIMEORDER`).
- US Map: plots a pin per row across the Lower 48 or all 50 states, with color, size, and label driven by columns, and a color of your choosing for each category. Pins can carry
  rings, clusters, shaded regions, and lines to a second place.
- Road Routes: road distance and drive time between every pair of places in two tables, from OpenStreetMap data.
- Geocode takes a whole list of place names at once and returns a table that Weather, Road Routes, and US Map read directly.

Charts

- Small multiples: `facet` splits bar, line, pie, scatter, and waterfall charts into a panel per group on a shared scale.
- Series in rows or columns (Chart Builder, Series in): plot a table's rows directly as series.
- Value labels on Column and Bar charts with a configurable format.
- Secondary right-hand Y axis (`secondary_y`) for named series on Column, Line, and Area charts.
- Range slider (`brush`) under Column, Line, and Area charts for zooming and panning.
- Marker shapes selectable by matplotlib code or by name.
- Histogram bins are labeled with their ranges.
- Units now display on KPI cards, chart axes, and table grids (for example, a currency column total shows its currency symbol).

Tables and records

- Column marks: number columns can display inline data bars or value-tinted color scales across tables, Dashboards, and Pivot views.
- Head returns the Top N or Bottom N rows ordered by a column.
- Get Column has a Summary: a total, average, or other statistic of the column, in its own unit.
- Rows copied from a spreadsheet paste into a Table, Frame or Cube Input: they fill from the cell you're in, add the rows they
  need, and keep each column's type. A line says what landed and what a column couldn't read, with an Undo.
- A date needs a four-digit year on every card, whichever order you pick for day and month. If a file writes 3/15/27, turn on
  Two-digit years as 1950–2049 on its Local File or Web Source. DATEVALUE uses the same range, so 3/15/30 is 2030 there now, not 1930.
- An Excel Table stops at its last filled row, so one that thinks it has a million rows reads as the sixty it holds, and quickly.
- Tables open on their first rows, so a very long table opens quickly.
- TRANSPOSE rotates a table so its header row becomes the first column.
- Record Board lanes support explicit ordering, retain empty lanes, and wrap into a grid of small multiples. Chip columns render
  as chips on cards, with Boxed, Plain, and One-line card styles.
- A Record Board counts every record in its lane and draws the first 60 of each; `show=all` in Options draws every record, in every
  Record and Cards view.
- PIVOTBY can list a value under each column instead of summarizing it (All values), such as the stores each operator covers.
- GROUPBY, PIVOTBY, and Cube Rollup can list a group's names in one cell with TEXTJOIN, such as every store an operator covers.
- Distinct can keep one row per value of the columns you name, such as one row per customer.
- Every field that references an incoming column now offers a column picker.
- Pivot totals render in dedicated total rows.

Connections

- Auto-refresh sets when a connection updates: above 0, it holds changes from upstream until the next refresh or a manual one, and
  the status dot turns to a hollow ring while a change waits. At 0, it updates as soon as something upstream changes.

Look

- Retuned tints across every palette, a warmer amber, and accent text that stays readable in light mode.
- Hold a type button to pick from a list instead of cycling through.

Answers that change

- Functions were checked against tens of thousands of answers from Excel itself, and the ones that differed by mistake now match.
  The Function Reference's Excel Coverage tab lists each difference that remains and why.
- A formula that would answer two kinds of value in one list is `#TYPE!` instead of a mixed list. The common case is an `IF` with no
  third argument, as in `AVERAGE(IF(xs>1, xs))`: use `FILTER`, or give the `IF` its last argument.
- A live card (Currency, Weather, Road Routes and the like) inside a Composite gives an error when the Composite's runs ask it for
  different things. Every row used to show the last answer to arrive.
- `TRUNC` keeps the digits you see, as `ROUNDDOWN` does: `TRUNC(4.35, 2)` is 4.35, where it was 4.34.

Fixes

- Unmatched `@name` references in computed columns now return `#REF!` naming the missing column instead of evaluating as 0,
  preventing dropped columns from silently totaling to zero.
- A Frame Input opened from its preview reads dates in the order picked on the card, as Edit Frame does.
- Pack formulas and cards preserve their input units.
- Get Column always matches columns by name; numeric strings are treated as names rather than column indices.
- Alerts clear automatically when their source card's status changes, and right-clicking offers Clear All.
- Graph edits serialize once per change, and autosave reuses that serialized snapshot.
