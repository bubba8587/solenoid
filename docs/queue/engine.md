# Engine

Items that have to change the Rust under `crates/`. Runs on different Rust files can go at once;
none of them commits the compiled module, which the merge builds once. The lines are in [the playbook](../../playbook/README.md) § Lines; what waits on the
author is in [`needs-author.md`](../needs-author.md).

## The decision tree

### Where the code or a spec has moved past a leaf (found 2026-12-02, checking every spec against the tree)

The specs now describe what the code does; each line asks whether the leaf changes (an exception, a rewrite) or the
code does. Biggest first.

- [ ] **Smaller ones, the wording and the missing socket:** a chart option the build doesn't
  know is ignored, where [[B12]] noForwardCompat voids the stated reason;
  TREND and GROWTH's omitted-X defaults have no
  socket ([[D73]] nodeCoversFormula);
  [[D99]] rustIsSpec's MUST names Excel's
  documented examples where `tree/specs/computation/function-records.md` takes only Excel's computed answers;
  [[D115]] datesArePoints still
  says `#TYPE!` where its child [[E20]] pointError answers `#POINT!`.
  *Ready: the leaves named are not ratified and sit at ring C or below, except B12, where it is the spec's stated reason that changes, not the leaf; no answer changes. The rest of the item is in [`needs-author.md`](../needs-author.md) § Answer, The decision tree (`Chain: triage`, 2026-12-28).*

## Risks: security and robustness

- [ ] **Workbooks, what the reader still trusts** (`tree/specs/computation/live-connections.md` § Excel workbooks, Limits): nothing caps what a workbook's zip inflates to (its shared strings), and calamine panics on a workbook whose sheet relationships point outside `xl/`, which resets the engine.
  *Web Source's blank answer is in [`needs-author.md`](../needs-author.md) § Answer, Sources (`Chain: triage`, 2026-12-28).*
- [ ] **A JS card's answer that throws while the core reads it hangs the fetch** (found 2026-11-04, after 1.6): a list with a throwing index getter, or one deep enough to overflow the JS stack, unwinds through wasm frames (`js_sys::Array::get` doesn't catch), so the fetch never settles and the error is unhandled; the RefCell flags it held stay set. No card makes one today (Script results are coerced; Note and Report bodies are app code). The fix reads a card's answer through calls that catch, or converts a JS card's answer in JavaScript before it crosses.

## Dashboard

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

Checked against the code 2026-12-28, Recharts coverage included (`Chain: clear`): none left unproven.

- [ ] **A chart option nobody reads is dropped in silence** (found 2026-12-22): `colr=red`, or a color that isn't one, draws the
  default with no word, where [[B28]] wysiwygValues would have the card say so. Wants one notice on the card naming the option.
- [ ] **Nothing lists what a chart renderer reads**, so an option a renderer reads but the builder doesn't offer goes unnoticed (Merge Plots over XY reading `opts.alpha` was the one found, fixed 2026-10-05). A per-op `RENDERER_READS` table beside the targets, with `reads ⊆ keys` tested. Tried 2026-11-21 by reading every renderer against `CHART_BUILDER_TARGETS`, with no code changed. Column, Bar, Line, Area, Pie, Radar, Radial, Funnel, Scatter, XY Line and Bubble, in one series and in several, read only the options they offer. The gaps: **Merge Plots over category plots** offers aspect, yscale, xmin, xmax and maxgap, which only its XY form (`XYView`) reads, so on a category overlay (`OverlayView`) they are silently ignored (choice: keep them and document the data-dependent exception, or split Merge Plots into category and XY targets). And a TS-only table would be incomplete, because the core reads options too: XY Line's `marker` (`marker_for` in `visual.rs`), and Merge Plots copies each XY source's markersize, linewidth, alpha and marker onto its series (`merge_xy`). The table needs a core half, or each op's reads have to be declared once and checked on both sides. Not yet read: the heatmap, calendar heatmap, contour, surface and quiver views. The other direction, an offered option that nothing reads, is tested for the Recharts figures (`chartOptionsRead.test.ts`).
  *Ready: keeping Merge Plots whole or splitting it is a choice alone; no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*

### Recharts coverage (author 2026-10-14: wire up everything recharts 3 offers that we skip)

Audited against recharts 3.10.1; only `chartRender.tsx` imports it. Each item lands as Chart Builder options and a spec line in `tree/specs/computation/chart-figures.md`.

- [ ] **Stacking:** streamgraph (`silhouette`, `wiggle`); `BarStack`. (Stacked and 100% stacked Column, Bar and Area landed: the `stacked` option.)
- [ ] **Dual y axes on XY figures:** `secondary_y` (Column, Line, Area and their Merge Plots) landed; Scatter, XY Line, Bubble and an XY Merge Plots still draw one value axis (matplotlib's `twinx`).
- [ ] **Line and Area (remaining):** `baseValue` (fill to a value, not zero); range areas from a `[lo, hi]` pair (confidence bands); `layout="vertical"` for Line and Area. (`curve` and `connect_nulls` landed.)
- [ ] **Bars (remaining):** floating and range bars from a `[lo, hi]` pair; a `background` track; `minPointSize`, `maxBarSize`, `barGap`, `barCategoryGap`. (`bar_radius` landed.)
- [ ] **Pie (remaining):** `cornerRadius`, nested rings (several `Pie`s), `activeShape` hover pop-out. (`inner_radius`, `start_angle`, `end_angle`, `pad_angle` landed.)
- [ ] **Axes (remaining):** `sqrt`, `pow` and `symlog` scales beside linear and log; ticks inside the plot (`mirror`). (`reversed`, `tick_angle`, `xscale` landed.)
- [ ] **Value labels:** `LabelList` on Line, Area, pie slices and a stack's slices (Column and Bar label their bars through `annot` since 2026-12-01; Funnel, XY `annotate` and `pielabels` draw their own); the `Label` component for positioned axis and reference text.
- [ ] **Legend (remaining):** swatch `iconType`. (`legend_pos` landed.)
- [ ] **ErrorBar** whiskers on bars, lines and scatter points, from error columns.
- [ ] **ZAxis** for Bubble size instead of the hand-sized markers.
- [ ] **SunburstChart** for hierarchies; nested Treemap (`children`); Sankey node and link styling as options; RadialBar `label`, and its `background` track as an option (it always draws one today).
- [ ] **ReferenceLine `segment`:** sloped lines between two points (trendlines) in References; needs a call on how a row asks for it, since `x`, `x2`, `y`, `y2` already draw a box.

## Tables, pivots and the Frame popup

- [ ] **Untyped list output wired into a typed table input** (`tree/specs/values/socket-lattice.md`): an untyped list output (before upstream wiring gives it a type) connects to Frame and untyped table inputs, but is refused by typed table inputs (e.g. a number table), even though untyped scalar and combo outputs connect and check types at runtime. Choice: allow the connection with runtime type checking to match other wildcards, or keep it refused and document why.
  *Ready: an input that accepts one more cable changes no answer already given, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). `tree/specs/values/socket-lattice.md` (rank 4) already checks other untyped outputs at runtime (`Chain: triage`, 2026-12-28).*

### Pivot (`tree/specs/computation/frame-verbs.md` § pivot)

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

- [ ] **Cube Input λ inputs** for Fx columns, as Frame Input has (`lambdaKeys`); today a name that is no column is `#REF!`.

## Formulas and functions

- [ ] **Functions short of Excel's signature** (the parity check, `excelArityParity.test.ts`, lists each with its reason):
  GROUPBY's five trailing options; MAP past three arrays; LINEST and LOGEST over a table of Xs (one X only).
  The reference (`tests/graph/fixtures/excelArity.ts`) covers the registered Excel names that declare an arity. PRICE,
  YIELD and the odd-coupon functions take `basis` since 2026-12-10, checked against Excel's answers in the function
  records.
- [ ] **Cards that lack their formula's options** ([[D73]] nodeCoversFormula): WORKDAY and NETWORKDAYS take a weekend pattern like "0000011", CONCAT rows take a list, TEXTJOIN gets more than one text row, TEXTSPLIT's delimiter takes one text where the formula takes a set of them. FILTER's include mask and if_empty, and XLOOKUP over plain lists are already on another card (Frame Filter, Frame from Lists); point to it from the card's description.
- [ ] **Merges under [[B11]] maximalMerge**: REDUCE with SCAN; Append with Bind Columns; FIXED with DOLLAR (DOLLAR adds the currency sign); Web Source, Import HTML and Import XML as one fetcher with a format choice. Group Lists stays, as the quick one-dimensional version of the Frame GROUPBY card. Formula names and answers stay; old saves break (pre-alpha).
- [ ] **More 2-D from numpy / scipy / MATLAB** (rounds one and two landed 2026-11-05: Smooth, Convolve, Integrate, DIFF with ∇², Find Peaks and RANDARRAY Grid modes, INTERPOLATE's Points, the Connected Regions card; hole filling is INTERPOLATE's Grid mode): GRIDDATA's `linear` method (a Delaunay triangulation, a library is fine), FFT2 (waits on complex values). A smooth 2-D density (`kde2d`) is already Histogram 2-D into Smooth's Gaussian.
- [ ] A case setting on the cards and functions that order text (sorts, `<`/`>`), case-insensitive as Excel's when on; [[C59]] byteStringOrder stays the default and text against a number stays `#TYPE!` (author 2026-11-01).
- [ ] What's left is wording: comments that still describe a body by the JavaScript it once copied (`V8's Math.hypot`, `JS undefined`, `JS a > b`) and `truthy`'s name for the logical reading of a number. No answer changes; the coercions, number readers, regex, TEXT, zones and card truthiness went 2026-11-01 and 02.

## Units and formatting

- [ ] **Cards that strip units** ([[C25]] firstClassUnits): 45 of about 340 card classes are `unitAware` (the money finance cards joined under [[C25]] firstClassUnits); the rest read the numbers their inputs show and answer plain numbers, the boundary's fallback. Each family is owed carrying, as its formula functions do; do them family by family, a unit test per card.
  *Changes what cards answer, and is ready: A6 excelGaps (rank 1, `ratified_by: the author`) says every function and every node carry units where possible, and C17 (rank 1, `ratified_by: the author`) that the card answers as its formula. A card whose formula's unit isn't settled goes to the author (`Chain: triage`, 2026-12-28).*
- [ ] **Preset units, the rest** (`../../tree/specs/values/unit-flow.md` § Expression, Declared units): coulomb, farad, mAh and bpm inputs still wait for units the app knows, and the presets' result units are the next step.

## Cards, packs and seeds

- [ ] **ODE Integrate solves one equation, not a system** (2026-12-16): `y0` is a number and the lambda must return one (a `VSTACK` of three is `#SHAPE!`: "Expected a single value, got 3"; `{…}` literals aren't formula syntax), so the textbook systems (Lorenz, predator–prey, a pendulum as two first-order equations) can't be integrated; scipy's `solve_ivp`, which the card names, takes a vector. The Lorenz attractor would be the Scientific pack's poster.
- [ ] **The engineering packs' standard charts aren't cards** (author 2026-12-16, "probably actual gaps in the app"): the Moody chart took a Reynolds-number table, eight Computed Columns of `COLEBROOK` and a log-log XY chart (`scripts/site-shots/posters/fluids.txt`). A Fluids card that draws it for a pipe (its Re and ε/D marked) is the obvious one; the same question stands for the other packs' textbook figures (a psychrometric chart for Thermo, a Bode plot for Electricity).
- [ ] **Tests the 2026-12-16 review asked for and that weren't written**: `ControlsNode.pairedOutput` (`control.ts`); `lp::dive` and `WORK_BUDGET` reaching `Outcome::Unfinished` and the stopped-search gap status (needs a MIP big enough to stop, cheaply); CountUp over plain numbers, annotated cells, km and °C, which needs its counting pulled out of `DashboardOverlay.tsx` into a pure function first (vitest runs in node, no component renders).
- [ ] **Probability pack, next cards** (`../../tree/specs/computation/probability-pack.md`): a Sample Size card (visitors needed per version to detect a given lift, the two overlapping curves shaded for the error rates) to plan what A/B Test then reads, and a Regression Playground (a fit over Point Plotter data with each point's pull on the line). Each draws its distribution like the three already there.
- [ ] **Inventory pack, left out for now** (`../../tree/specs/computation/inventory-pack.md`): several warehouses feeding each other, and a Solver example where items share one budget or shelf.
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

*Checked 2026-12-28 (`Chain: clear`): nothing finished. Unproven: the game master's evening, which [`worldbuilding-plan.md`](../worldbuilding-plan.md) says its maker played once, before religions, quests and Keep, with no record of what annoyed; and the scrub steps on a real graphics card, which a cloud session doesn't have.*

- [ ] **A kept realm's borders** don't carry to another history: the realm, its towns and its kept rulers are there, its wars are others.
- [ ] **World History is slow to answer**: about 0.4 s at 120 by 80 and 3 s at 300 by 200, nearly all of it the tile Cube made and handed to JavaScript though only Open Row and the `Tiles` output read it. It wants a Cube that crosses when something asks (`kept_cube`, `values.rs`).
- [ ] **The same quests and creeds come round again**: 110 quests in 27 kinds and 16 kinds of religion; one year reads fresh, centuries of scrubbing don't.
- [ ] **A quest's giver has no pronouns** the story knows of, so "my husband" can sit oddly on a name.
- [ ] **Going in on a 300 by 200 world** takes about half a second the first time (a province 0.46 s, a large town 0.67 s): the tile Cube crossing to JavaScript is most of it, and only Open Row reads it.
- [ ] **A world moves under a saved graph** when `land.rs` changes: paint, `made` names and the example's story all hang on what a seed makes. Free now, worth freezing before the pack is released.
- [ ] **Coronations and usurpations** are only in the Rulers table, not events of the chronicle.
- [ ] **Trade** along the roads that moves the goods, and a play page a hex.

## Performance

Checked against the code 2026-12-28: all four open, none unproven.

### Engine

- [ ] **`raw` source text** rides beside every imported number/date column (`inferColumn`), doubling its memory. The value popup reads it, and so do `retypeColumns` (`frame.ts`), `FrameCards.tsx`, `reportExport.ts` and several Rust verbs.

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
- [ ] **Honest ways to read closer to Excel, from the records** (2026-12-10): wildcard matching in XLOOKUP and XMATCH (match_mode 2; 3 cases) through the criteria functions' `wildcard_tokens`; send the 30 "too large" cases at sizes just past Excel's own limits, where Excel refuses at once instead of hanging.
  *What's left here is ready: Excel's wildcard match is Excel's answer (A5 excelParity, rank 1, `ratified_by: the author`). The REGEX run is in [`needs-author.md`](../needs-author.md) § Do and the binary modes in § Answer, Formulas and functions (`Chain: triage`, 2026-12-28).*
- [ ] **A function's setting values have no declaration**, so the records' `mode` groups (ROMAN's forms 0 to 4, a regex case flag) can't be generated; the grid's probes cover part of it. A card's settings have one since 2026-11-09 (`src/graph/settingChoices.json`, read off the classes' types), which the records could read for a function its card covers.
