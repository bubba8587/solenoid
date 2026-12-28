# Solenoid — Backlog

**Open items an agent can do, kept terse.** What waits on the author is in [`needs-author.md`](needs-author.md); the test
for which is which is in [the playbook](../playbook/README.md) § Where an item lands. When an item lands, delete its line: git history and the dev-notes digests are the
record. 1.6.2 shipped 2026-11-13; the next cut is proposed in [`1.7-plan.md`](1.7-plan.md). The structural arcs are
[`2.0-plan.md`](2.0-plan.md) and `v2.0/`; parked items with no plan, [`deferrals.md`](deferrals.md); ruled-out ideas,
[`out-of-scope.md`](out-of-scope.md); settled calls, the decision tree ([`dte.md`](dte.md)).

Sections run from what binds first (a leaf the code breaks, a real risk) to the product areas, then the platforms, the
site and the dependencies.

## Unsorted

An item nobody has placed yet. The `triage` chain empties this.

- [ ] **Pointers the sort of 2026-12-28 left behind**, outside the files it may change: `tree/specs/integrations/vault-read.md`
  sends a note's own `date` property to § Needs the author's call, and `docs/dev-notes.md` sends pasted spreadsheet cells to
  § Tables, notes and cubes. Both are in [`needs-author.md`](needs-author.md) § Answer now, under Obsidian and TaskNotes, and under Tables.
  `src/graph/packs.ts` and `tests/graph/packSeeds.test.ts` still read right.
- [ ] **The function records name backlog lines by number** (`docs/backlog.md:83` and five more in
  `scripts/function-records/plans/text.ts`). The numbers were already wrong before the sort (line 83 was about blocked
  functions, not the records' `mode` groups), so any edit to the backlog breaks them. Name the item's title instead.

## Leaves the code breaks

Each line is a leaf whose rule the code doesn't keep yet. The leaf carries an `*Unenforced:*` bullet pointing here ([dte.md](dte.md) § Solenoid practice). Highest stakes first; delete a line when the code keeps the rule, and delete the leaf's bullet with it.

- [ ] **C3 brandGoldChrome** (the marketing pages wear gold and the Default palette): `.sol-landing` overrides only the four
  accent variables, so a visitor's own palette (a cream workbench, say) reaches the site's chrome, its socket colors and
  the scenes' node colors. Pin the Default palette on the marketing pages, chrome and scenes alike, without touching the
  palette the app saved.
  *The light/dark question is in [`needs-author.md`](needs-author.md) § Answer, Site and demo video; the palette work doesn't wait on it (`Chain: triage`, 2026-12-28).*
- [ ] **C25 firstClassUnits** (a temperature difference stays a difference): subtracting two °C or °F readings, and a spread over readings (STDEV, GROUPBY's), should give Δ°C or Δ°F. Today it gives K, and converting that to °C shows −263.15 °C. Needs Δ°C and Δ°F units that convert by scale and add back to a reading.
  *Waits on the author: it changes an answer. The question is in [`needs-author.md`](needs-author.md) § Answer, Units and formatting (`Chain: triage`, 2026-12-28).*
- [ ] **C25 firstClassUnits and C17 shareImpl** (a formula and its card agree about units; found 2026-12-22 in the 1.7
  review, in an Expression with united inputs; each fix moves an answer, so the author's word first):
  - `SIN(a)` with `a` = 30° answers −0.988, the sine of 30 radians, where the Trig card and a computed column answer 0.5.
    COS and TAN alike. And `SIN(RADIANS(a))`, the way around it, is `#UNIT!`. Lean: an angle converts to radians first.
  - A unit conflict in the condition of an IF, IFS or SWITCH (`IF(length > time, …)`) is dropped, and a branch answers.
  - A result whose unit can't be worked out (`PI()*POWER(w,2)*h`, an IF whose branches are ft and kg) comes out as a bare
    number in base units, meters for feet. Lean: `#UNIT!` naming what conflicts, and POWER carries its unit.
  - `MOD` of dollars by euros answers a number. QUOTIENT refuses it, as `/` does. Lean: MOD refuses it too.
  - Whatever is chosen, add the test that would have caught them: the same formula with united inputs through an
    Expression, a computed column and the card.
  *Waits on the author: each fix changes an answer. The question is in [`needs-author.md`](needs-author.md) § Answer, Units and formatting (`Chain: triage`, 2026-12-28).*
- [ ] **C100 chartIsAValue** (a Display carries a chart's own controls): a Display carries every control that belongs to a rendered chart object (`../tree/specs/computation/chart-figures.md` § Display), but the 3-D Surface's rotate and Home buttons live only on `SurfaceNode.tsx`. Give the Display the same buttons for a surface chart, writing `yaw` and `pitch` back to the upstream Surface node the way `recordNav` steps the upstream Record node. Then delete the spec's exception sentence. Also check the chart popup and Report embeds for other in-figure controls they drop.

## The decision tree

### Where the code or a spec has moved past a leaf (found 2026-12-02, checking every spec against the tree)
The specs now describe what the code does; each line asks whether the leaf changes (an exception, a rewrite) or the
code does. Biggest first.
- [ ] **[[D114]] dateIsAKind vs dates held as serials.** A Frame's date column holds numbers and its tag says they are
  dates (`tree/specs/computation/frame-model.md` § The Frame value); a display still decides a number is a date by its socket
  (`nodeOutputElemFamily`, `dateFormatDisplay`, `valueDisplayFormat.ts`, called by CableInspector, PinLayer and
  GroupNode); `tree/specs/values/socket-lattice.md` req. 7, `tree/specs/values/format-model.md` and
  `tree/specs/floors/components.md` still say so. The leaf is ahead of the code.
  *Ready: what's left here is how a display knows a date, which changes no answer; D114 (rank 4, `ratified_by:` empty) says how (`Chain: triage`, 2026-12-28).*
  *Its lookup and Schedule half is in [`needs-author.md`](needs-author.md) § Answer, The decision tree.*
- [ ] **[[C23]] calcModes lacks the Delayed Pass exception** (`tree/specs/computation/compute-pass.md` names it and what would remove it); and
  [[C130]] rustCore says only the UI stays TypeScript, where [[E18]] portWhenWorthIt keeps layout, vault and YAML code
  there.
  *Ready: C23 and C130 are ring C and not ratified, so an agent may write both exceptions in; no answer changes (`Chain: triage`, 2026-12-28).*
- [ ] **[[C59]] byteStringOrder**: interface lists (menus, the Navigator, the popup's column sort) keep a locale order,
  an exception written only in `tree/specs/computation/frame-verbs.md`.
  *Ready: C59 is ring C and not ratified, so an agent may write the menus' exception in; no answer changes (`Chain: triage`, 2026-12-28).*
  *Vault Folder's row order is in [`needs-author.md`](needs-author.md) § Answer, Obsidian and TaskNotes.*
- [ ] **Rules living only in spec prose that may want leaves**: one name per node on every surface (`tree/specs/canvas/add-menu.md`,
  credited to B16), a name in capitals is a function you can type (`tree/specs/computation/formula-language.md`), text is always well-formed
  with a lone surrogate read as U+FFFD (`tree/specs/computation/rust-core.md`), and a pie draws one series (`tree/specs/computation/chart-figures.md`).
  *Ready: `docs/dte.md` § What is a leaf and what is a spec (agent-made; the playbook doesn't rank it) says which of these become leaves, and a ring C leaf is an agent's to add (`Chain: triage`, 2026-12-28).*
- [ ] **[[C24]] arraySemantics, errors a figure drops:** a Chart's top-level error draws nothing, Surface swallows `#SHAPE!`.
  *Ready: an error that shows changes no answer; C24 (rank 4, `ratified_by:` empty) says errors aren't dropped. The rest of the item is in [`needs-author.md`](needs-author.md) § Answer, Formulas and functions (`Chain: triage`, 2026-12-28).*
- [ ] **Smaller ones, the wording and the missing socket:** a chart option the build doesn't
  know is ignored, where [[B12]] noForwardCompat voids the stated reason;
  TREND and GROWTH's omitted-X defaults have no
  socket ([[D73]] nodeCoversFormula);
  [[D99]] rustIsSpec's MUST names Excel's
  documented examples where `tree/specs/computation/function-records.md` takes only Excel's computed answers;
  [[D115]] datesArePoints still
  says `#TYPE!` where its child [[E20]] pointError answers `#POINT!`.
  *Ready: the leaves named are not ratified and sit at ring C or below, except B12, where it is the spec's stated reason that changes, not the leaf; no answer changes. The rest of the item is in [`needs-author.md`](needs-author.md) § Answer, The decision tree (`Chain: triage`, 2026-12-28).*

## Risks: security and robustness

- [ ] **Desktop fs scoped to picked folders** (security review 2026-10-24; the rest of F1 landed 2026-11-06): the fs scope still reaches every non-hidden `$HOME/**/*.json|csv|md|yaml`, and since 2026-12-02 (`f040f94`) also reads and writes `*.html|htm|css|svg|xml|txt|base` and reads `*.xlsx|xlsm`, images and fonts anywhere under `$HOME`, so this grew rather than shrank; grant the data, Documents and vault folders and dialog-picked files at runtime instead (persisted across launches), with each write path (a document's `images/`) inside a grant. `opener:allow-open-path` stays unscoped; `openLocalPath` asks before a program or a shared document's link.
- [ ] **Workbooks, what the reader still trusts** (`tree/specs/computation/live-connections.md` § Excel workbooks, Limits): nothing caps what a workbook's zip inflates to (its shared strings), and calamine panics on a workbook whose sheet relationships point outside `xl/`, which resets the engine.
  *Web Source's blank answer is in [`needs-author.md`](needs-author.md) § Answer, Sources (`Chain: triage`, 2026-12-28).*
- [ ] **A JS card's answer that throws while the core reads it hangs the fetch** (found 2026-11-04, after 1.6): a list with a throwing index getter, or one deep enough to overflow the JS stack, unwinds through wasm frames (`js_sys::Array::get` doesn't catch), so the fetch never settles and the error is unhandled; the RefCell flags it held stay set. No card makes one today (Script results are coerced; Note and Report bodies are app code). The fix reads a card's answer through calls that catch, or converts a JS card's answer in JavaScript before it crosses.

## Dashboard

- [ ] **Two boxes of one name in a board's saved text** give the raw "input with key" error on load (found 2026-12-22; the app itself can't make one). Wants the validator's message.
- [ ] **Does Slicer hide a pick its data lost?** Controls did until 2026-12-22 and Slicer matches the same way; not checked.
- [ ] **A chart box's settings gear opens a Chart Builder with no sockets.** Author's design: with a real Chart Builder wired into the chart's Options, the gear edits that builder and locks every slot wired into it; with nothing wired, the gear writes the options straight into the chart's Options field; Dashboards take exceptions to graph rules for this. Found so far: the builder's rows (`ChartBuilderNode.tsx`, `BuilderRows`, `InlineInputs`) edit the node's own literals and already show a wired slot as `↩ Source`, so rendering a real builder's rows in a panel locks for free; outside a canvas a socket is a plain dot (`useFlowSocket` is null), hideable by CSS. A standalone builder needs a commit seam, since every row ends in `processGraph(node.id)` on a node no graph holds: a context `InlineInputs`, `TogglePicks` and `SelectPickRow` read, defaulting to today's call. Its options text comes from the core (`chart_builder`, `nodes/visual.rs`: `k=v` joined by `;`, `xlim=lo,hi` for the axis bounds, no escaping, so a `;` in a title would split it), and the parse back into fields must keep pairs the builder has no field for. Open: what the gear does when Options is wired from something that is not a Chart Builder (read-only, most likely).
- [ ] **Found rebuilding a Development Costs board** (2026-12-01, a temporary rebuild since deleted: Controls,
  KPIs, By month, By phase, a stacked bar and a Top N table, from 480 stand-in transactions). What it took that it
  shouldn't have:
  - A KPI wears its value's unit now (`$13,637,312.17` from a dollar column), but a Millions scale is still a Format
    Controller per tile. A board or a Controls-style shared format would save five cards on a five-tile row.
  - UNIQUE over Get Column's list dedupes nothing unless By Columns is on ([[D85]] columnsStayColumns: a list is one
    row), so counting distinct IDs the obvious way answers the row count. The card now says `one row; repeats kept`
    when that happens. 
  - PIVOTBY's per-row total is a separate Row Totals output named `Grand Total`, joined back by hand to sort a project by
    its net. The obvious alternative, a computed `@[Dev. cost] + @[Land/LLR]`, now answers `#REF!` naming the column
    when a filter has removed Land/LLR, rather than a quiet Dev, but still needs the column to be there.
  *Whether UNIQUE dedupes a list is in [`needs-author.md`](needs-author.md) § Answer, Formulas and functions (`Chain: triage`, 2026-12-28).*
- [ ] **Found rebuilding a Store Openings board** (2026-12-01, a temporary rebuild since deleted: Controls,
  a month calendar as a Record Board, Pipeline, Frequency, On hold, red dates, DD tiers, a variance bar and the table):
  - **Facets, what is left**: a Record Board's `lanes` and `wrap` now draw small multiples of records (every named
    lane kept, a count on each, a grid of panels). What a Board can't do is repeat a chart or a table per group; a
    figure-agnostic small-multiples wrapper is the general form. An HTML Page already draws it
    (the rebuild's page): Nest Join of a twelve-month frame with the sites gives each month its
    sites, empty months included, and the page loops months then sites; a Dashboard has no such loop.
  - A page formats every number it shows on the canvas (`TEXT(x, "$#,##0;-$#,##0")`), a card per figure, since a page
    keeps no logic (Knap is not ours to change). A slot's box and label take the page's palette and hide by the
    documented names, `.sol-box__label`, `--surface`.
  - A Heatmap of a PIVOTBY takes the row key as data when it is a number (a Year), so the year has to be made text first.
  - **A grouped date field can't be reformatted** (author 2026-12-01: the only hardcoded date format is the ISO default;
    elsewhere there must be an affordance to reformat). The Pivot's Months grouping writes `MMM YYYY` into its headings
    (`date_group_column`, `backend_verbs.rs`) and no pick reaches them, so a one-year heatmap reads `Jan 2027` where `Jan`
    would do. Not a priority. Grouping the same month across years is a computed column's job, not a grouping's.

## Charts

- [ ] **A chart option nobody reads is dropped in silence** (found 2026-12-22): `colr=red`, or a color that isn't one, draws the
  default with no word, where [[B28]] wysiwygValues would have the card say so. Wants one notice on the card naming the option.
- [ ] **Chart axis labels print raw numbers** (found building the pack posters, 2026-12-16): a log axis reads `100000000` where 10⁸ or 100M would, and a Line chart over a numeric x (the Spectrum's frequencies) labels each tick with its float, `1.953125`, `23.4375`. Both read through `axisTick` and the category path in `chartRender.tsx`.
- [ ] **A Bar gauge with a negative Max reads like a number line**: Max on the left, 0 on the right, the fill growing leftward from 0 (today Max -50 reads "0 … -50"). A Max of exactly 0 draws an empty track.
- [ ] **Nothing lists what a chart renderer reads**, so an option a renderer reads but the builder doesn't offer goes unnoticed (Merge Plots over XY reading `opts.alpha` was the one found, fixed 2026-10-05). A per-op `RENDERER_READS` table beside the targets, with `reads ⊆ keys` tested. Tried 2026-11-21 by reading every renderer against `CHART_BUILDER_TARGETS`, with no code changed. Column, Bar, Line, Area, Pie, Radar, Radial, Funnel, Scatter, XY Line and Bubble, in one series and in several, read only the options they offer. The gaps: **Merge Plots over category plots** offers aspect, yscale, xmin, xmax and maxgap, which only its XY form (`XYView`) reads, so on a category overlay (`OverlayView`) they are silently ignored (choice: keep them and document the data-dependent exception, or split Merge Plots into category and XY targets). And a TS-only table would be incomplete, because the core reads options too: XY Line's `marker` (`marker_for` in `visual.rs`), and Merge Plots copies each XY source's markersize, linewidth, alpha and marker onto its series (`merge_xy`). The table needs a core half, or each op's reads have to be declared once and checked on both sides. Not yet read: the heatmap, calendar heatmap, contour, surface and quiver views. The other direction, an offered option that nothing reads, is tested for the Recharts figures (`chartOptionsRead.test.ts`).
  *Ready: keeping Merge Plots whole or splitting it is a choice alone; no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*

### Recharts coverage (author 2026-10-14: wire up everything recharts 3 offers that we skip)
Audited against recharts 3.10.1; only `chartRender.tsx` imports it. Each item lands as Chart Builder options and a spec line in `tree/specs/computation/chart-figures.md`.

- [ ] **Stacking:** streamgraph (`silhouette`, `wiggle`); `BarStack`. (Stacked and 100% stacked Column, Bar and Area landed: the `stacked` option.)
- [ ] **Dual y axes on XY figures:** `secondary_y` (Column, Line, Area and their Merge Plots) landed; Scatter, XY Line, Bubble and an XY Merge Plots still draw one value axis (matplotlib's `twinx`).
- [ ] **Line and Area (remaining):** `baseValue` (fill to a value, not zero); range areas from a `[lo, hi]` pair (confidence bands); `layout="vertical"` for Line and Area. (`curve` and `connect_nulls` landed.)
- [ ] **Bars (remaining):** floating and range bars from a `[lo, hi]` pair; a `background` track; `minPointSize`, `maxBarSize`, `barGap`, `barCategoryGap`. (`bar_radius` landed.)
- [ ] **Pie (remaining):** `cornerRadius`, nested rings (several `Pie`s), `activeShape` hover pop-out. (`inner_radius`, `start_angle`, `end_angle`, `pad_angle` landed.)
- [ ] **Axes (remaining):** `sqrt`, `pow` and `symlog` scales beside linear and log; ticks inside the plot (`mirror`); `unit` suffixes. (`reversed`, `tick_angle`, `xscale` landed.)
- [ ] **Value labels:** `LabelList` on Line, Area, pie slices and a stack's slices (Column and Bar label their bars through `annot` since 2026-12-01; Funnel, XY `annotate` and `pielabels` draw their own); the `Label` component for positioned axis and reference text.
- [ ] **Legend (remaining):** swatch `iconType`. (`legend_pos` landed.)
- [ ] **ErrorBar** whiskers on bars, lines and scatter points, from error columns.
- [ ] **ZAxis** for Bubble size instead of the hand-sized markers.
- [ ] **SunburstChart** for hierarchies; nested Treemap (`children`); Sankey node and link styling as options; RadialBar `label`, and its `background` track as an option (it always draws one today).
- [ ] **ReferenceLine `segment`:** sloped lines between two points (trendlines) in References; needs a call on how a row asks for it, since `x`, `x2`, `y`, `y2` already draw a box.
- [ ] **Dense XY markers as one layer**: Scatter still draws one SVG element per point (`chartRender.tsx`), so the settle redraw of a 30k-dot scatter takes about 3 s; draw the dots as one canvas or path layer through the chart hooks Conditional Regions already uses (`usePlotArea`, `useXAxisScale`).
- [ ] **`Text`** (wrapping SVG text) for long titles and labels.
- Skipped on purpose, reopen if the reason goes: `ResponsiveContainer` (we size every figure), `RechartsThemeProvider` and its themes (the palette themes charts), animation (`AnimationControllerProvider` and the rest; charts draw static), the shape primitives (`Cross`, `Curve`, `Dot`, `Polygon`, `Rectangle`, `Sector`, `Trapezoid`, `Surface`, `Layer`, `ZIndexLayer`) except as building blocks for the items above.

## Tables, pivots and the Frame popup

- [ ] **Untyped list output wired into a typed table input** (`tree/specs/values/socket-lattice.md`): an untyped list output (before upstream wiring gives it a type) connects to Frame and untyped table inputs, but is refused by typed table inputs (e.g. a number table), even though untyped scalar and combo outputs connect and check types at runtime. Choice: allow the connection with runtime type checking to match other wildcards, or keep it refused and document why.
  *Ready: an input that accepts one more cable changes no answer already given, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). `tree/specs/values/socket-lattice.md` (rank 4) already checks other untyped outputs at runtime (`Chain: triage`, 2026-12-28).*

### Pivot (`tree/specs/computation/frame-verbs.md` § pivot)
- [ ] **Conditional formatting, what is left** (author 2026-11-11: one layer every Frame and List view hooks into): the color scale and data bars landed 2026-12-01 as a number column's Mark (Tint, Bar), saved with the column's format and drawn by one component (`NumberMarkCell`) in the card grid, a Dashboard table, the popup's grid and the Pivot view, totals out of the range ([[format-model#The control truth table]]). Left: the Cards view and a List's popup, rules driven by a graph value (a logical column tinting its rows), and icon sets.
- [ ] **Date filters on a pivot field, what is left**: Before, After and Between on a date field, and relative ones (This Month, Year to Date), which recalculate as days pass and so stay opt-in by [[C44]] dateSerials: the author's call. The year › month › day checklist landed 2026-11-11 (`PivotFilterList.tsx`).
  *All of it is ready: a new filter changes no answer already given, and C44 (rank 4, `ratified_by:` empty) already makes the relative ones opt-in. "The author's call" has no quote behind it (`Chain: triage`, 2026-12-28).*
- [ ] **A workbook's PivotTables as sources** (author 2026-11-12, backlogged): Local File and Web Source list a workbook's
  PivotTables beside its Tables, and a pick outputs the pivot's saved source rows (its pivot cache:
  `Xlsx::pivot_tables` and `pivot_table_data` in calamine). The rows are as fresh as the pivot's last Refresh in Excel,
  not the last save; a workbook saved without its source data ("Save source data with file" off) has no cache, and
  says so. Excel's rendered summary cells are not read (compact layout, blank repeated labels, subtotal rows).
- [ ] **"Recreate this pivot"** (author 2026-11-12, backlogged; after the one above): with a pivot picked, a button
  drops a Pivot card wired to it and set as Excel's: the definition's `rowFields`, `colFields`, `dataFields` (each
  with its subtotal function), page fields and hidden items mapped to `PivotSpec`. calamine doesn't parse the
  definition (`xl/pivotTables/pivotTableN.xml`); read it with quick-xml. What has no match (calculated items, Show
  Values As, some date groupings) is listed on the card, never dropped silently. The button's look is the author's call.
  *The button is ready too: `DESIGN.md` (rank 4 at most) has the rules for a button, and "the author's call" has no quote behind it. It waits only for the item above (`Chain: triage`, 2026-12-28).*
- [ ] **Custom subtotal functions**: a field's subtotals with a function other than its cells' (Excel's Field Settings ▸ Custom subtotals). Totals today re-aggregate the source with the value's own function.

### The popup
- [ ] **A blank Frame's CSV view starts empty, and its header line looks like one** (author 2026-10-29): today it opens with an empty header line, so pasting `name,age` and rows makes `name,age` the first data row under blank names. Start empty, so a paste's first line becomes the column names, with a test of pasting into a blank Frame. In the CSV editor, set the first line apart as the header (a slightly darker band or similar, per DESIGN.md), so it's clear which line names the columns. Frames only: a table (matrix) has no header row.
- [ ] **The editing footer's Insert and Delete menus are pills**, matching the toggles beside them; Cancel and Save keep their dialog-button style.
- [ ] **Pivot view follow-ups** ([[table-popup#The Pivot view]], built 2026-10-20): fold column items as rows fold; sort an
  axis from its header (Configure Fields holds the sort today); Excel's "Merge and center cells with labels";
  drill-through from a value cell (Details lists a leaf's rows; a cell's rows also split by its column item), and
  Details on a subtotal or the grand total.
- [ ] **Cube Input λ inputs** for Fx columns, as Frame Input has (`lambdaKeys`); today a name that is no column is `#REF!`.

## Formulas and functions

- [ ] **Basis 1 for the one-period security functions, to settle with Excel** (2026-12-10): ACCRINTM, INTRATE, RECEIVED, YIELDDISC, DISC and PRICEDISC now take actual/actual's year as YEARFRAC does, the mean of the years spanned (`actual_year_days`). DISC's Excel records bear it out (365.25 over 2026-05-28 → 2033-05-29); no record tells it from the old year-from-settlement rule for the others. Put a case across a 29 February inside one year (2027-06-01 → 2028-05-01: 365.5 against 366) for each in the next round trip.
  *Adding the cases is ready. Running them in Excel is in [`needs-author.md`](needs-author.md) § Do, Formulas and functions (`Chain: triage`, 2026-12-28).*
- [ ] **A hint for a formula shaped like a date** (found 2026-11-04): `IF(TRUE, 01-Feb-1992)` is `01 − Feb − 1992`, `Feb` a variable socket read as 0, so -1991. Never guessed as a date ([[C10]] socketLattice), and no date literal syntax (no spreadsheet has one; the author 2026-11-05): when a formula has a number-month-number shape, the card says "for a date, write DATE(1992, 2, 1)".
- [ ] **Functions short of Excel's signature** (the parity check, `excelArityParity.test.ts`, lists each with its reason):
  GROUPBY's five trailing options; MAP past three arrays; LINEST and LOGEST over a table of Xs (one X only).
  The reference (`tests/graph/fixtures/excelArity.ts`) covers the registered Excel names that declare an arity. PRICE,
  YIELD and the odd-coupon functions take `basis` since 2026-12-10, checked against Excel's answers in the function
  records.
- [ ] **Cards that lack their formula's options** ([[D73]] nodeCoversFormula): WORKDAY and NETWORKDAYS take a weekend pattern like "0000011", CONCAT rows take a list, TEXTJOIN gets more than one text row, TEXTSPLIT's delimiter takes one text where the formula takes a set of them. FILTER's include mask and if_empty, and XLOOKUP over plain lists are already on another card (Frame Filter, Frame from Lists); point to it from the card's description.
- [ ] **Merges under [[B11]] maximalMerge**: REDUCE with SCAN; Append with Bind Columns; FIXED with DOLLAR (DOLLAR adds the currency sign); Web Source, Import HTML and Import XML as one fetcher with a format choice. Group Lists stays, as the quick one-dimensional version of the Frame GROUPBY card. Formula names and answers stay; old saves break (pre-alpha).
- [ ] **More 2-D from numpy / scipy / MATLAB** (rounds one and two landed 2026-11-05: Smooth, Convolve, Integrate, DIFF with ∇², Find Peaks and RANDARRAY Grid modes, INTERPOLATE's Points, the Connected Regions card; hole filling is INTERPOLATE's Grid mode): GRIDDATA's `linear` method (a Delaunay triangulation, a library is fine), FFT2 (waits on complex values). A smooth 2-D density (`kde2d`) is already Histogram 2-D into Smooth's Gaussian.
- [ ] **A check for [[D73]] nodeCoversFormula**: a card marked `parity: false` skips every card-to-formula test, so nothing notices a card missing one of its formula's arguments (RANDARRAY's columns went unnoticed until 2026-11-05). `rolesFrom` maps only settings, so it can't tell; each card would declare the socket or field that covers each argument, and a test would fail a gap that isn't written into its Excel note.
- [ ] **Finish the settings sweep** ([[D86]] blankRoles): the inputs `docs/settings-audit.md` § Not swept yet lists (column choices on table cards, an as-of Join's tolerance, the Slider's bounds) get their roles the way the swept ones did.
- [ ] A case setting on the cards and functions that order text (sorts, `<`/`>`), case-insensitive as Excel's when on; [[C59]] byteStringOrder stays the default and text against a number stays `#TYPE!` (author 2026-11-01).
- [ ] What's left is wording: comments that still describe a body by the JavaScript it once copied (`V8's Math.hypot`, `JS undefined`, `JS a > b`) and `truthy`'s name for the logical reading of a number. No answer changes; the coercions, number readers, regex, TEXT, zones and card truthiness went 2026-11-01 and 02.
- [ ] **Card-to-formula checks skip every `parity: false` row; they shouldn't** (author 2026-11-05: we own the whole formula surface, so `parity` is an Excel note only). `cardFormulaTwins.test.ts` and `emptyFieldKinds.test.ts` gate on `eq.parity`. Waiting on the author's pick of how to take it. Done on the way (2026-11-05 parity audit): the harness sets Distributions' INV forms and reads a card's own input order; the REPLACE, REPT, Date Add (EDATE), Roman, Bessel and Coupon cards answer as their formulas, and COUPDAYS shares the coupon kernel. Still to compare: the harness can't read IM Unpack, LINEST, LOGEST (several outputs), Forecast's GROWTH socket order, FILTER, SORTBY, MAP, GROUPBY, FORECAST.ETS.CONFINT, RANDBETWEEN, Cast's TEXT. The empty fields follow the author's rule (2026-11-06, [[input-roles#Placeholders]]): a card's Fallback is what the formula's empty slot reads, and a Fallback where Excel's empty value means something is set wrong (it becomes that value). The parity functions are done but XIRR and XNPV's dates (`EMPTY_PENDING`, `emptyFieldKinds.test.ts`: the card reads empty dates as a periodic schedule, a behavior with no formula slot yet); the `parity: false` ones (ACCRINT's rate and par, DATE's year, PRICE and YIELD, the rest the gate hides) are the ongoing walk once the gate goes.
  *Ready: the author's words of 2026-11-05 (rank 3), as the item records them, say the checks shouldn't skip these rows. "Waiting on the author's pick" has no quote behind it, and a check changes no answer (`Chain: triage`, 2026-12-28).*
  *The differences it already found are in [`needs-author.md`](needs-author.md) § Answer, Formulas and functions; a new one it finds goes there too. An empty field's Fallback follows the author's rule of 2026-11-06 (rank 3), above.*

## Units and formatting

- [ ] **Units in column headers are invisible** (author 2026-10-29): a number column named `Price (USD)` becomes `Price` tagged USD (`parseColumnUnitFromHeader`, `unitColumn.ts`; `../tree/specs/computation/frame-model.md` § Units and formats), but nothing in the UI says so. Find every path that reads a header this way (`buildFrame`, Build Frame, `addColumn`, CSV and pasted headers?), then decide whether it stays and, if so, how the user learns it: a hint in the column-name field, the Reference docs, or a notice when a header turns into a unit.
  *Ready up to the finding: whether a header goes on turning into a unit changes a value, so that part goes to the author once every path is known (`Chain: triage`, 2026-12-28).*
- [ ] **Cards that strip units** ([[C25]] firstClassUnits): 45 of about 340 card classes are `unitAware` (the money finance cards joined under [[C25]] firstClassUnits); the rest read the numbers their inputs show and answer plain numbers, the boundary's fallback. Each family is owed carrying, as its formula functions do; do them family by family, a unit test per card.
  *Changes what cards answer, and is ready: A6 excelGaps (rank 1, `ratified_by: the author`) says every function and every node carry units where possible, and C17 (rank 1, `ratified_by: the author`) that the card answers as its formula. A card whose formula's unit isn't settled goes to the author (`Chain: triage`, 2026-12-28).*
- [ ] **A percent value typed on a card reads as a fraction**: Staffing's On-time share shows 0.8 where the rules popups
  type and show percents (80%). A socket whose value is a share could say so and show it as one.
- [ ] **Preset units, the rest** (`../tree/specs/values/unit-flow.md` § Expression, Declared units): coulomb, farad, mAh and bpm inputs still wait for units the app knows, and the presets' result units are the next step.

## Obsidian and TaskNotes (author 2026-09-07: the adoption bet; correct, great, useful)

The bundle `v2.0/24-obsidian-vault.md` is promoted to the flagship track; its § Defaults are the
build rules and § Sequencing the order (A′ → A → B → D → C → F → I → J → E). Every item ships
verified in the desktop app against the demo vault. Landed ledger: the bundle's § What stands today.

- [ ] **A daily-note source card**: outputs today's daily-note path from the user's Obsidian daily-notes settings, to wire into a vault-writing card. It replaces the removed `{{daily}}` shortcut, asked back as something wirable; its exact shape is open.
- [ ] **A Note card shows a list property as a chip** ([[obsidian-plugin#Knap notes]]): a bare `{{ items }}` holding a list or table prints raw text such as `[1,2,3]` on the card, where Obsidian with the plugin draws the chip.
- [ ] **Import Obsidian Note: every property as one Cube** (author 2026-11-09, for 1.7): an option that answers the note's properties as a single Cube, a column per property, in place of a socket each, to simplify the card.
- [ ] **The plugin lets a cell's web image load** (`networkAllowed()` is true there, a vault note never being foreign),
  where the site's Obsidian page (`ObsidianPage.tsx`) and `tree/specs/integrations/obsidian-plugin.md` say the plugin
  makes no network access. Say so there, or gate images as the app does.
- [ ] **The body as data, what's left** (built 2026-11-10 as Vault Folder's Tasks, Tables, Fields and Backlinks boxes; `tree/specs/integrations/vault-read.md` § The body as data): the boxes are off by default so no saved graph's Cube changed; Import Obsidian Note gives one note's tasks and tables as outputs whenever the note has them (its inline fields are not read yet); Write to Obsidian's Tasks target ticks an item back by its `path`, `line` and `done` (built 2026-11-10), on Run only, and Edit Frame is where a person ticks them by hand first (built 2026-11-10, `tree/specs/computation/edit-frame.md`); not built: an example graph chaining Vault Folder, Edit Frame and the Tasks write; a task's own extra inline fields (`[effort:: 3]`) stay in its text.
  *Tasks on by default, and the completion date, are in [`needs-author.md`](needs-author.md) § Answer, Obsidian and TaskNotes (`Chain: triage`, 2026-12-28).*
- [ ] **Write mega-merge, phase 2** (author 2026-09-10, maximalMerge): the vault half LANDED
  2026-09-11 — Write Properties folded into Write to Obsidian (Auto / Note / Properties target).
  Remaining: fold **Write File** (disk CSV/JSON/MD) and **Write Tasks** (API) into the same sink as
  further targets. Original note: Write File + Write to Obsidian as
  ONE sink with a target selector (file / vault), formats as arguments (CSV, JSON, Markdown),
  and the merge-to-folder behavior (`ec715ed` built it on Write File: a document input, one
  `.md` per page into the path as a folder, a frame under MD as a pipe table; backed out
  pending the merge). Write Tasks / Write Properties are candidates for the same card.
- [ ] **Notes and Reports, a bare name:** a Note's bare `{{ name }}` prints a list or frame as data, not as the canvas shows it
  ([[C68]] knapIsTheDocumentSyntax).
  *Ready: C68 (rank 4, `ratified_by:` empty) says a bare name draws as the canvas shows it. The same work as the Note card's chip in this section. The rest of the item is in [`needs-author.md`](needs-author.md) § Answer, Obsidian and TaskNotes (`Chain: triage`, 2026-12-28).*

## Gantt, Schedule and the cards hidden until their review (author 2026-11-04)

Choice Ladder, Gantt (card and Chart Builder target), Schedule and Earned Value are out of the menus ([[add-menu]]):
`hidden: true` in `nodeCatalog.ts` and `nodes/chartOptions.ts`, the `choice-ladder` and `product-launch-gantt` seeds
hidden. Saved documents still load them, and `whats-new` and `kitchen-remodel-tasknotes` still show Gantt and
Schedule. Each comes back once its review is done.

## Sources

- [ ] **A whole folder as one table, what's left** ([[B11]] maximalMerge, built 2026-11-09 as a pattern in Local File's name): the desktop file dialog can't pick a pattern, only the `All matching` field types one; a folder of JSON files isn't read (CSV, Parquet and Excel files are).
  *The desktop try is in [`needs-author.md`](needs-author.md) § Look, Sources (`Chain: triage`, 2026-12-28).*
- [ ] **Widget nodes Tier 2 (`archive/16-widget-nodes.md`):** Air Quality/Pollen preset of Weather, Ticking Now timer.

## Cards, packs and seeds

- [ ] **ODE Integrate solves one equation, not a system** (2026-12-16): `y0` is a number and the lambda must return one (a `VSTACK` of three is `#SHAPE!`: "Expected a single value, got 3"; `{…}` literals aren't formula syntax), so the textbook systems (Lorenz, predator–prey, a pendulum as two first-order equations) can't be integrated; scipy's `solve_ivp`, which the card names, takes a vector. The Lorenz attractor would be the Scientific pack's poster.
- [ ] **The engineering packs' standard charts aren't cards** (author 2026-12-16, "probably actual gaps in the app"): the Moody chart took a Reynolds-number table, eight Computed Columns of `COLEBROOK` and a log-log XY chart (`scripts/site-shots/posters/fluids.txt`). A Fluids card that draws it for a pipe (its Re and ε/D marked) is the obvious one; the same question stands for the other packs' textbook figures (a psychrometric chart for Thermo, a Bode plot for Electricity).
- [ ] **Tests the 2026-12-16 review asked for and that weren't written**: `ControlsNode.pairedOutput` (`control.ts`); `lp::dive` and `WORK_BUDGET` reaching `Outcome::Unfinished` and the stopped-search gap status (needs a MIP big enough to stop, cheaply); CountUp over plain numbers, annotated cells, km and °C, which needs its counting pulled out of `DashboardOverlay.tsx` into a pure function first (vitest runs in node, no component renders).
- [ ] **Probability pack, next cards** (`../tree/specs/computation/probability-pack.md`): a Sample Size card (visitors needed per version to detect a given lift, the two overlapping curves shaded for the error rates) to plan what A/B Test then reads, and a Regression Playground (a fit over Point Plotter data with each point's pull on the line). Each draws its distribution like the three already there.
- [ ] **Cards that only call a function:** Ordinal Suffix (Common Excel Timesavers) is a locked Expression whose whole formula is `ORDINAL(n)`, and Spell Number's ordinal mode is the direct card for the same answer. Drop Ordinal Suffix from the pack and its example, then empty the list in `packSeeds.test.ts`.
- [ ] **Inventory pack, left out for now** (`../tree/specs/computation/inventory-pack.md`): several warehouses feeding each other, and a Solver example where items share one budget or shelf.
- [ ] **Custom pack format and loading**: write down the file format of a custom pack and load the folder Settings already shows, so a pack saved there shows its cards in the Add menu. Waits on file access.
- [ ] **Optimize run mode for composites**, like Excel's Solver over arbitrary cards: the inputs that make a result as large or small as possible within constraints. Since 2026-11-18 the Solver card covers most of it on one card (author: "most of that on a single card vs composite"): a goal formula of each option's amount or of the plan's totals, solved by separable pieces or a trust-region search ([[frame-analysis-verbs#Solver]]). What's left for a composite mode: a goal computed by a chain of cards no one formula can say, and limits that are themselves computed. `search` in `nodes/solver.rs` is the engine it would reuse.
- [ ] **Earth's radius is a number in two presets** (`es-haversine`, `es-horizon`): Physics Constant has no Earth
  radius op, so these two keep their digits where every other preset cables a constant in
  (`pack-architecture.md` § Physical constants). Add the op (with Earth's mass and standard gravity's neighbors) or
  decide geodesy constants are a separate card.
- [ ] **Assignment takes a number column first as a job, never as the names** (found 2026-12-22, as its spec says): a table
  whose first column is crew numbers 1, 2, 3 assigns people to "Crew". Options: a Names column setting, or leave it.
  *Ready: a Names column setting that starts as today's reading changes no answer, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **Cards that still read columns by a reserved name** (found 2026-12-09; the author: reserving column names is "a
  bad bad horrible antipattern", `tree/specs/floors/node-classes.md` § Reading inputs): the Allocator finds its weight
  column by the names weight, weights or value and its range by min and max, falling back to the first number columns
  (`decision.rs`, `allocate_frame`); Shortest Path's Links and Greedy Queue's transitions require columns named From and
  To (`solver.rs` `shortest_path`, `queue.rs`). Each should name these columns in fields on the card, as the Solver now
  does with its limits.
  *Ready: the author's words, 2026-12-09 (rank 3): reserving column names is "a bad bad horrible antipattern" (`Chain: triage`, 2026-12-28).*

### Worldbuilding (2026-12-27, from the agents that built it and a look at each surface)
- [ ] **A kept realm's borders** don't carry to another history: the realm, its towns and its kept rulers are there, its wars are others.
- [ ] **World History is slow to answer**: about 0.4 s at 120 by 80 and 3 s at 300 by 200, nearly all of it the tile Cube made and handed to JavaScript though only Open Row and the `Tiles` output read it. It wants a Cube that crosses when something asks (`kept_cube`, `values.rs`).
- [ ] **The same quests and creeds come round again**: 110 quests in 27 kinds and 16 kinds of religion; one year reads fresh, centuries of scrubbing don't.
- [ ] **A quest's giver has no pronouns** the story knows of, so "my husband" can sit oddly on a name.
- [ ] **Slow scrub steps** on a 300 by 200 world: the median is 2.8 ms, the slowest no better than before; not timed on a real graphics card.
- [ ] **Zooming or panning a large town** repaints all of it when it comes to rest, and its houses take about a second to fill in the first time.
- [ ] **Going in on a 300 by 200 world** takes about half a second the first time (a province 0.46 s, a large town 0.67 s): the tile Cube crossing to JavaScript is most of it, and only Open Row reads it.
- [ ] **A world moves under a saved graph** when `land.rs` changes: paint, `made` names and the example's story all hang on what a seed makes. Free now, worth freezing before the pack is released.
- [ ] **Coronations and usurpations** are only in the Rulers table, not events of the chronicle.
- [ ] **Trade** along the roads that moves the goods, and a play page a hex.
- [ ] **A game master's evening** played through on the example, with what annoys fixed.

## Canvas and chrome (author 2026-09-07: "not top priority")

- [ ] **The Value input's type switch is misaligned** (author 2026-12-15, screenshot): the `#` button beside the entry box is shorter than the box, so their tops line up but the button's bottom stops short of the box's. It should match the entry's height (or center on it), in both modes.
- [ ] **The Composite's run modes aren't Add menu keywords** (author 2026-12-09): "goal seek" finds nothing. Give the Composite row keywords for its modes (Goal seek, By Row, …), or a row per mode the way Proportion and Record expose theirs (`DESIGN.md` § the OP/ARG test).
- [ ] **Rename List Sort and List Filter to Sort and Filter**, beside Frame Sort and Frame Filter: both take tables now, so "List" no longer describes them. Update the seeds and the catalog.
- [ ] **Fix titles that come out of code names**: "IFError" → "If Error"; Mat Det (MDETERM, MINVERSE, TRACE, NORM, MATRIXRANK) and MRound (MROUND, CEILING, FLOOR) get family names; automatic naming learns acronyms and hyphens ("URL Encode", "E-Series"). A bad family name is fixed by renaming the class (`../tree/specs/canvas/add-menu.md`).
- [ ] **Collapsed-card rules, the stragglers**: the solver cards (TVM, Compound Growth, Effective Rate, Ohm's Law, dBm/W, Wavelength/Frequency, Ideal Gas, Moles/Mass, pH) collapse to a row per variable instead of one pill, since each variable is both input and output; Expect, Grid Painter, Curve, Point Plotter, RANDARRAY, Color and Resistor keep settings visible when collapsed. A collapsed Slider and World Clock show their value and an input pill but no output socket (seen 2026-11-12, the same on 1.6.1), and `scripts/collapse-sweep.mjs` reports "output invisible" for a different handful of cards on each run (Constant, Date, KPI, Gauge), so its flags want a second run before they are believed.
- [ ] **Expanding a group never leaves an overlap** ([[group-expand-push#LayoutFx]]): with "Auto-arrange groups on expand" off, the setting also turns off the overlap cleanup, so an expanded group can sit on its neighbors. Off should skip the big push but still move a covered card just clear.
- [ ] **Hand-tidied groups then a canvas Tidy, twice, moved personal finance ~530 px** (2026-09-30). A canvas Tidy run twice from the seed is a fixed point now (`tidy-drift-probe.mjs personal-finance`, 2026-10-26); the path that tidies each group by hand first is still unchecked.
- [ ] **The app's own tooltip** in place of the 600-odd system ones (`title=`): on the Linux desktop app they're huge and instant, since WebKitGTK hands them to the system. Not urgent.
- [ ] **Softer canvas dots on the Linux desktop app**: WebKitGTK draws the tiny background circles with harsher edges than Chrome. Give that engine its own dot color or size, the way its zoom fixes are already set.
- [ ] **Custom logomarks on desktop** (author 2026-11-01): let a desktop user replace each of the app's logomarks (the wordmark, the mark in the menu bar and top bar, the app-menu trigger, the help dialogs' and the site nav's marks; `TopBar.tsx`, `MenuBar.tsx`, `HelpDialogs.tsx`, `siteNav.tsx`) with their own SVG of exactly the same size, refused when its box differs. Desktop only (it reads a local file); kept per install, with a way back to the default.
- [ ] **Wrap as Composite over cards a path leaves and comes back to makes a loop**: in the Fluids example, wrapping `ValueInput_3`, `Expression_4`, `Expression_5`, `Expression_1` and `Expression_2` leaves `Expression_3` outside between them, so the new card both feeds it and is fed by it and everything downstream reads `#CIRC!` (found by `graphEditReach.test.ts`). `tree/specs/computation/composite-nodes.md` § Make a composite from a selection says nothing of it. Refuse with a notice naming the card between, take the cards between in, or leave it.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed); the composite spec says nothing of it (`Chain: triage`, 2026-12-28).*
- [ ] **Two locked groups that overlap stay overlapped, silently** ([[group-expand-push#LayoutFx]] leaves them alone), and a layout action can make it (a locked group expanding onto another, Tidy inside one widening it onto a locked neighbour). Keep it silent; have `separateAll` return the leftover fixed pairs and raise an alert naming both; or clamp a locked group's growth into another locked box (an exception under D63).
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **Copy/paste card side-table parity** (`tree/specs/documents/save-format.md` § Capturing a node's `init`): pasting a composite preserves inner cards' pins, comments, and standoffs, while pasting top-level cards carries only `frameFormats`. Choice: carry pins, comments, and standoffs for both, carry comments and standoffs only (not pins), or drop all three for both.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **On a phone (needs the rig's mobile emulation):** the table popup footer's touch targets, and the keyboard covering the Save row.
  *Ready: B20 worksOnPhones (rank 1, `ratified_by: the author`) asks for it, and the rig's phone emulation can check it (`Chain: triage`, 2026-12-28).*
- [ ] **Sideways phone, the open asks:** Open asks: refit the
  camera on rotate; a service worker if Android Chrome still won't offer Install; the six-rung mark for the desktop icon.
  *Ready, the service worker only if the phone check says so. The check is in [`needs-author.md`](needs-author.md) § Look, Canvas and chrome (`Chain: triage`, 2026-12-28).*

### Workspace tree (`v2.0/26-navigator-tree.md`, [[C132]] workspaceTree)
- [ ] Desktop: the tree lists the library, so a file put in the Documents folder by hand doesn't show until it is opened ([[D103]] folderOnDisk). Renames, moves and changes made outside the app are on disk since 2026-12-22.
- [ ] Pages and page folders as rows once bundle 20's model lands; drop outline rows on a page row; This page search scope; drop the `?navpreview=1` mock (`workspacePreview.ts`).
- [ ] Row status beyond unsaved: a Problems count (needs problems kept per document).
- [ ] Drag on touch (long-press to lift); today touch moves through Move to….

## Performance

### Canvas frame cost (found 2026-10-08)
- [ ] **A zoom step re-records every card on screen** (zoom snaps to 0.1, so each notch that crosses a step is one full repaint): personal-finance at 0.2, about 20 ms paint and 40 ms main per step in dev, 7 ms main at zoom 1. Priced by knockout, no card style dominates (shadow, filter, radius, text, opacity, clips, cables each within noise); the dot grid is about half the step's raster in headless CPU raster only; hidden group members cost about 1 ms of layout; keeping the pan layer through the zoom saved nothing. What's left scales with elements per card (about 3,000 on screen). The minimap re-lays out a rect per card whenever its viewBox follows the camera.
- [ ] **Layerize runs every pan frame** (~1.5 ms on personal-finance at zoom 0.1, more in dev): Chrome takes no direct-transform fast path for a style-driven transform; RF writes the viewport transform as inline style.
- [ ] **Cable beads on a canvas overlay (low priority, author 2026-11-03).** Every bead frame makes Blink rebuild and layerize the whole page's paint (personal-finance idle, beads on: ~826 ms/s main, ~1.6 s/s raster; `scripts/cable-flow-probe.mjs`). Plan: one canvas above the graph draws the beads, with card rects and socket glyphs cut out so beads still pass under them; prototype and measure before building. Needs a spec entry first (a new canvas layer), and care for isolate dimming, collapsed-group ribbons, the selected cable's lift, HTML-in-Canvas mode and the phone's GPU texture budget. A 30fps shared clock (~25% main, ~half raster, beads step ~1px) was offered as a stopgap and declined.

### Engine
- [ ] **`raw` source text** rides beside every imported number/date column (`inferColumn`), doubling its memory; only the value popup reads it.

## Engine and tooling

- [ ] **Two silent slips in the text form** (found 2026-12-16 drafting a coverage variant of service-territory):
  a JSON setting with spaces in it (`limitList=[{"of": "", …}]`, as `json.dumps` writes it) loses its whole line,
  and `validate-graph` then reports the cables into it (`cable Solve.plan -> Plan.frame names no node "Solve"`), not
  the line it couldn't read; and a Frame Input whose `frameText` is JSON-encoded twice (a JSON string of the JSON
  string) loads as an empty table with no error, so every card downstream reports a missing column instead.
- [ ] **Layer the core**: five groups (formulas, values, tables, planners, cards), each relying only on those below; today it's a flat list and a couple of low-level pieces reach up into card code. Publishing the function library on its own needs it.
- [ ] **Cargo 1.100 reports `wasm-bindgen-futures` as unused** in the graph crate's Obsidian plugin build (`--features plugin`; the warning shows in `scripts/check-rust.sh`, which passes). Whether that build drops it is the author's call; the rest of the Rust 1.100 report (`git show origin/bleeding-edge:tree/specs/bleeding-edge/rust-1-100.md`) is ported.
  *Ready, all of it: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). "The author's call" has no quote behind it (`Chain: triage`, 2026-12-28).*
- [ ] Regex recursion (`(?R)`, `(?1)`, `(?&name)`) and branch-reset groups (`(?|…)`): Excel runs both (author's Excel 2026-11-01), fancy-regex has neither, so they are `#VALUE!` naming the feature (`excel_regex.rs` `pcre2_lower`). Needs a PCRE2 engine in the wasm or a rewrite (a branch reset renumbers each alternative's groups onto one set, which `Found` would map back).
- [ ] **Function records for every family** ([[function-records]], `tree/specs/computation/function-records.md`): Text is organized (records, ledger, grid, workbook); the ten other families are drafts (`harvest.json` lists each one's undecided mentions, held-back cases and functions without a baseline). Excel has answered 65,474 cases (rounds 1 to 5, `fixtures/functions/excel/functions*.xlsx`, 2026-12-10), and every one is accounted for (2026-12-10): 60,645 the same as Solenoid's; 4,037 different on purpose, each verdict naming its reason (1,352 blank, 1,155 text, 918 date, 307 scope, 87 convention, 69 logical, 54 error, 48 shape, 47 type) and citing the leaf or spec section that decides it (§ Explaining a difference); 355 extending Excel (Solenoid answers where Excel has none to give), 435 Excel's engine can't test (the REGEX functions this Excel lacks, cases too large or recalculating, each saying why), and 2 bugs citing their backlog line (regex recursion and branch-reset groups); none unexplained. 406 are left out of the workbooks, each with its reason in the generator's report. Open: the drafts' families; a new superset case (Solenoid answers, Excel refuses) is reviewed before the superset rule counts it.
- [ ] **Excel Coverage tells reasons, not case counts** (author 2026-12-10): a case count measures how hard the grid probed a function, not how it behaves, so a function's tooltip should name which reasons apply, once each in plain words ("Differs from Excel on purpose: a blank stays blank · text isn't read as a number"; "Goes beyond Excel: answers some inputs Excel refuses"; "Excel can't test: cases too large for Excel to finish"), with the cube keeping every case. The legend keeps counting functions, perhaps adding "N go beyond Excel" (functions with an `extends` case); ⚠ keeps its count, which is actionable. `functionRecordTooltip` (`functionRecords.ts`) and the legend in `ExcelCoverage.tsx`.
- [ ] **Honest ways to read closer to Excel, from the records** (2026-12-10): wildcard matching in XLOOKUP and XMATCH (match_mode 2; 3 cases) through the criteria functions' `wildcard_tokens`; send the 30 "too large" cases at sizes just past Excel's own limits, where Excel refuses at once instead of hanging.
  *What's left here is ready: Excel's wildcard match is Excel's answer (A5 excelParity, rank 1, `ratified_by: the author`). The REGEX run is in [`needs-author.md`](needs-author.md) § Do and the binary modes in § Answer, Formulas and functions (`Chain: triage`, 2026-12-28).*
- [ ] **A function's setting values have no declaration**, so the records' `mode` groups (ROMAN's forms 0 to 4, a regex case flag) can't be generated; the grid's probes cover part of it. A card's settings have one since 2026-11-09 (`src/graph/settingChoices.json`, read off the classes' types), which the records could read for a function its card covers.
- [ ] **What a function does with a unit is unstated** for most functions (unit-flow.md's "any other function" row): each record's unit probes extend Excel (Excel can't hold a unit), answered by unit-flow's general rule until a function's own rule says more.
- [ ] **The function-wide notes beside a record** (argument roles, date class, unit class, the family lists naming it) aren't rendered yet; the Cube popup shows the record alone.
- [ ] **Name the behind-the-scenes processes** in `docs/glossary.md`, as LayoutFx and VaultBridge are: the Pass (one recalculation), the Dimension Pass, the Rebuild, the Error Guard, and candidates such as the Reader and the Formatter. "Plan" alone has five meanings today.
- [ ] **Scroll hands on at the edge, app-wide** (author 2026-10-28; the Dashboard is done: a box scrolls the board once at its end): canvas card scrollers (`src/graph/flow/flowWheel.ts`: a `.nowheel` area swallows the wheel while it *can* scroll in that direction, even at its end, so the canvas never gets it; test the edge, not the overflow), `overscroll-behavior: contain` on `.table-cards-wrap` (TableCards.css) and any popup body, `ladderView.tsx`'s wheel `stopPropagation`; a swipe already under way hands on only through `installTouchScrollChain` (`touchScrollChain.ts`, browser scroll latching), so install it on the other outer scrollers (popups, the Report, panels).
- [ ] **Headless runner as a pipeline step** (author 2026-10-28, pitch: "build the model visually, run it from a script, feed any dashboard"; `out-of-scope.md` §1/§5/§11 keep it a step, not a dashboard backend or server). `npm run build:cli` makes dist-cli/ (Node only): one `solenoid` command with `guide`, `cards`, `validate` and `run`, so an agent or a script builds and runs a graph with no checkout; a vault folder filtered and grouped answers in half a second. Left: a check of Script and the file and network connections under plain Node, and one example (a seed + a scheduled GitHub Action publishing JSON a dashboard reads). No serve or watch mode.
  *Publishing is in [`needs-author.md`](needs-author.md) § Do, Engine and tooling (`Chain: triage`, 2026-12-28).*
- [ ] **`validate-graph` passes a Frame Filter test the engine doesn't know** (found 2026-12-03 rebuilding the
  service-territory seed): `condConfig={"0":{"op":"le"}}` validates OK, then every card downstream answers `#ERROR!`
  "unknown name \"le\"" (the name is `lte`). `src/graph/graphValidate.ts` checks no `condConfig` op against the core's
  list; it should refuse it with the nearest name, as it does an unknown setting value.
  *Ready: it is a check in a tool, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **About 30 of 41 seeds have no value pinned** (`seedsCompute.test.ts` fails only on an unexpected error cell; 11 per-seed suites pin about 180 values): a golden snapshot per seed, regenerated on purpose, or pins on the showcase seeds only.
  *Ready: pinning a seed moves nothing, and the author's words, 2026-12-28 (rank 3), leave seeds free to change; no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **No written recovery for a failed release build**: a flaky run is "Re-run failed jobs" on the tag's run; a code fix is delete the tag, fix on develop, merge, re-tag. Write it beside the release paragraph in CLAUDE.md.
  *Ready: it writes down steps that exist; no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*

## Platforms

### Desktop (low priority, author 2026-11-10)
- [ ] **A page's own `.js` and `.mjs` files can't be read on desktop** (static review 2026-12-10): `pageScripts()` accepts them and `HtmlPageNode.scripts()` reads them through `readFileText`, but `fs:allow-read-text-file` in `src-tauri/capabilities/default.json` lists no `$HOME/**/*.js` or `*.mjs`, so the read is refused outside tests and the bundled demo vault. Add both, read-only.
- [ ] **A page window's reload can show the previous payload** (static review 2026-12-10): `page_window::desktop::push()` evals the push before storing the payload in `Pages`; when the body or scripts change, `window.__solenoidPush` (`src/page/main.tsx`) reloads, and `on_page_load(Finished)` re-pushes whatever `Pages` holds. Store first, then eval.
- [ ] **`../` links from a nested page land a folder too deep** (static review 2026-12-10): the window loads at `solpage://localhost/page.html`, so the browser resolves `<a href="../b.html">` in `pages/sub/a.html` to `/b.html` before `on_navigation` sees it, and `followed()` looks up `pages/sub/b.html` instead of `pages/b.html`. Needs the window to load at the page's own path, or the link's raw href.
- [ ] **`linux_webview.rs` turns off `AsyncOverflowScrolling` by name**: a renamed identifier in a WebKitGTK update fails silently. Log when no identifier matched, and set `bundle.linux.deb.depends: ["libwebkit2gtk-4.1-0 (>= 2.42)"]`.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*

## Site and demo video

### Site (the five pages share `landing/siteNav.tsx`; see architecture.md)
- [ ] **Tagline "node graph calculator" in the site copy** (author 2026-10-04, aligned during the copy pass): it is only in
  the README today; the planned domain (solenoid-ngc.com) carries its initials, the copy spells it out, never "NGC".
  *Ready: the author's words, 2026-10-04 (rank 3), as the item records them. No page of the site says it yet (`Chain: triage`, 2026-12-28).*
- [ ] **Site review (2026-11-12, from screenshots of the live site), remaining:**
  - **Examples:** the "What's new in 1.4" tile is stale at 1.6.1; the thumbnails are whole graphs too small to read. Add
    a line under each tile, or crop the thumbnail to the card that matters.
  - **Obsidian page copy:** "turbocharges" reads as stock marketing; "Knap + Reports" is named without saying what Knap is.
  *Ready: what's left is a stale tile, thumbnails and wording, which `DESIGN.md` § 7 covers (rank 4 at most). "turbocharges" is already gone from the page (`Chain: triage`, 2026-12-28).*
- [ ] **Finish the landing/Obsidian scene rebuild.** Feature scenes are real canvases (Obsidian
  hero `LiveGraph`, `VaultTableScene`, `LocalFileScene`, `NoteImportScene`, `TaskNotesScene` on the
  demo API fake). Still hand-built DOM/SVG: the Presenter scene (landing) and the Obsidian page's
  bridge + Plan vignettes — none maps to a single locked pass.
  *Ready: B3 sameNodeEverywhere (rank 1, `ratified_by: the author`): the site uses real cards, not mockups. `ObsidianPage.tsx` still draws its flow and plan scenes by hand; no Presenter scene is left on the landing page (`Chain: triage`, 2026-12-28).*

### Demo video (`assets/video/`, the `demo-video` skill)
- [ ] **Re-film the `types` and `units` scenes**: `scripts/demo-video/scenes.mjs` now builds Value Inputs, and the units scene's input FCs merged into the inputs' own units.
  *Ready: the scenes are built, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). Your review of the finished film is its own item (`Chain: triage`, 2026-12-28).*
- [ ] **Re-film after 2026-09-29's UI changes:** type icons on every type toggle and column header, the narrower
  Cast card with its Separators, the 4-decimal number display, palette-following Add menu tints and neutral accents,
  card sections and the liquid fold, the Edit Frame / Edit Table buttons.
  *Ready: it films what already changed, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*

## Dependencies (walking them one at a time)

Last walk 2026-12-21 (held to 2026-12-14): every minor and patch in range taken, npm and all five Cargo lockfiles, Tauri 2.13 included (its crates moved to webkit2gtk 3 / gtk-rs 0.19; `linux_webview.rs` builds unchanged, since the 3.x bindings still stop at WebKitGTK 2.40 and the feature calls stay hand-declared). eslint 10 and puppeteer-core 26 taken the same day (below). Not taken: three r187+ (the motion player, unverified), `tsrs` 7.1.0 (too new for the hold).
eslint 10 runs only `plugin:lint`: the same 53 warnings as on 9, though three plugins inside `eslint-plugin-obsidianmd` 0.6 (Microsoft's SDL rules, `eslint-plugin-import`, `eslint-plugin-react`) still declare `eslint ^9`, so npm prints a peer override; their minimatch chain is the audit's last 4 moderates. puppeteer-core 26 (clicks scroll in and refuse a covered element, Shift applies to a typed character) checked on `shot-graph` (click, type, press, drag, popup), `prerender-site` (byte-identical) and `site-shots --thumbs`; the demo-video, motion and Obsidian-rig scripts weren't run.
`@xyflow/react` and `@xyflow/system` are both exact pins (13.1.0 / 1.0.2), matching the version `@xyflow/react` pins (the socket handle calls its `XYHandle`, the corner grip its `XYResizer`); bump them together, and diff RF's `HandleComponent` and resize control against the app's copies first. `magic-string` stays on 0.30 (the plugin build's pin; 1.x is a new major).
Crates wait a week (author 2026-11-12): `.cargo/config.toml` keeps Cargo from taking a crate version until it has been public for 7 days, when a lockfile is resolved (`cargo update`, a new dependency); the file names the override for a fix that can't wait. npm 10.9 has no such setting; a bump by hand takes the same hold with `npm install --before=<a week ago> <pkg>@<version>`, which resolves every package, transitive ones included, as of that date.

- [ ] **RUSTSEC-2026-0724 in `zbus` 5.19** (published 2026-12-27; Linux desktop build only: a stray message can cut the app off from D-Bus). Fixed in 6.0, which `tauri-plugin-opener` 2.7.3 and `tauri-plugin-single-instance` 2.5.5 don't allow yet. Either wait for them, or ignore this one in `deny.toml` with a date to look again.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). The precedent is an ignore with a reason, removed when the fix lands (`deny.toml`, `1453e61f`, rank 5) (`Chain: triage`, 2026-12-28).*
