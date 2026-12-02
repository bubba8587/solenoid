# Solenoid dev notes

Running notes on direction, deferred work, and non-obvious technical gotchas.
Live window: the current sessions' DIGESTS + open problems ONLY. Digested
sessions sweep verbatim to `archive/dev-notes-history.md` — read a digest here
first; drill into the archive (or `git log`) only for the mechanics of a
specific item.

### SESSION DIGEST (2026-12-02: an `@name` that finds no column; the plans and specs reconciled; cloud session)
- **An unwired, untyped `@name` or `[name]` in a computed column is `#REF!` naming the column** (author-approved
  2026-12-01), never a quiet 0, so a column a filter or pivot drops can't total as zero. A bare variable still reads 0;
  the side input still grows and wiring or typing a value makes it an input (`missing_column`, `nodes/columns.rs`;
  [[computed-columns]] § Side inputs). Four ComputedColumnNode card fixtures refrozen.
- **Planning docs reconciled**: the backlog regrouped (leaves the code breaks, one list of author calls, risks, then
  the product areas, platforms and author-run work); `1.6-plan.md` archived; `1.7-plan.md` proposed (the board
  release, awaiting the author's cut); `2.0-plan.md` says where its arcs stand.
- **Every spec checked against the tree**: the stale lines fixed where the code already follows the leaf (autosave
  writes desktop files, `#POINT!` for readings and dates, dates shown as dates in pivots and Describe, Align settles,
  isolate off, and more); [[C100]] chartIsAValue marked unenforced (a Display of a Surface can't rotate it). What
  waits on the author is `backlog.md` § Needs the author's call, "Where the code or a spec has moved past a leaf".

### SESSION DIGEST (2026-12-01: series in rows or columns; cloud session)
- **`plotby`** (Excel's `PlotBy`, the Chart Builder's Series in row on the series and categorical targets): a Frame's
  series run down its columns or across its rows. Absent: Radar by rows as before, the rest by columns. Excel's
  automatic pick by shape was tried as the Pie default and removed (author: a default that reads the data's shape is
  an anti-pattern here, [[B17]] typedValueModel). A Pie by rows titles itself with the row it drew, so Frame → Slicer →
  Pie with a Chart Builder set to Series in Rows draws one project's costs with no reshaping (`tree/specs/computation/chart-figures.md` § Chart).
- **TRANSPOSE has a Frame mode** (a shape mode, `applyShapeMode`, at the author's word): a Frame turns as Excel turns a
  range with its header row. One adoptive socket was tried first and broke `dimensional-flow` (a list into TRANSPOSE
  typed its table answer as a list), so each mode keeps its own honest sockets ([[frame-verbs#Frame tidies]]).
- **Head: Top N by and Bottom N by** a column (sort then head, planned lazily); no row for the rest, a sum of what was
  left out being a guess.
- **Controls** (`tree/specs/computation/controls.md`): a filter bar built in an Edit Controls popup (pills, dropdowns,
  search over Data's columns, and picks over wired options), its panel a figure on the chart socket. A pick on a
  Dashboard, Display, Report or the chart popup is a pick on the card ([[C100]] extended at the author's ruling).
- **Both pages rebuilt twice** (`scripts/shot-graphs/`: `development-costs.json`, `store-openings.json`, their pages
  under `pages/`, copied into `demo-vault/Data/pages/` only to shoot them): as a Dashboard and as an HTML Page. A pick
  in a page's Controls slot filters the whole page through the graph, so a page with no script is still interactive.
- **Record Board small multiples** (`lanes`, `wrap` options, Chart Builder rows on the Record target): lanes in a
  named order with empty ones kept, a count on each, wrapped as a grid of panels. General for any grouped records;
  the Store Openings calendar is its first use.
- **KPI's Prior starts blank** (author: the literal 0 predated the empty-field kinds): its field shows 0 as an Example,
  and a KPI with no Prior draws no change.
- **Units reach the figures** ([[C25]] firstClassUnits): the KPI is unit-aware (a dollar sum reads `$46.2M` under a
  Millions FC, a Prior of another dimension is `#UNIT!`); a Chart whose number columns share a unit puts a
  currency's sign on its value axis ticks (`ChartValue.unit`); any other unit stays off the axis (author 2026-12-01:
  not repeated down the ticks, and not written into a label); a table grid on a card, a Dashboard or a page writes a column's unit in its cells as
  the popup does, under the same Settings switch. Before, the Development Costs board showed `46187953.78` and bare
  axes even with the dollar unit on the data.
- **A prefix unit sits inside the minus** (`-$15.3M`, was `$-15.3M`; `card_helpers.rs`, `number-format` refrozen),
  kept at the author's word (2026-12-01).
- **Axis ticks wrapped early on every recharts chart**: recharts measures a tick by its `style` to decide where to
  wrap, and the ticks gave their size only as an attribute, so a 9 px label was measured at the body's size (`Tier 2`
  broke in two beside a one-line `Tier 1`). The tick style now carries the size (`chartRender.tsx`, `AXIS`).
- **Value labels on bars** (`annot` on Column and Bar, Value labels in the Chart Builder's Values section): each bar's
  value past its end, in the value axis's padding so the longest bar's label clears the category axis. Off by default
  there, so saved charts draw as before.
- **A record draws a Chip column as the table's chip** (Detail, Gallery, Board, List; the color by first appearance in
  the column, `chip_indexes`).
- **XY small multiples**: Scatter, XY Line and Bubble take `facet`, every panel on one x and y range and one bubble
  scale (`xy_facet`).
- **Dashboards are laid out as snapped and loose groups** (author 2026-12-01: the layout text and the grid editor
  were both clumsy; then, on arranging, boxes touching on a side are snapped on that side, one height side by side,
  one width stacked, and can be loosened in place). `board` is a tree (`dashboardLayout.ts`); arranging is live on the
  board (a grip, a width gap, a bottom edge, a lock), each change one undo step, none for a change that changes
  nothing. Two row-height models came first and went: one box's edge moving the whole row read wrong, and copying a
  neighbor's height didn't keep edges together. A height drag holds the board's scroll height (a hidden spacer) and edge scrolling
  runs only the way the pointer has gone, which ended a runaway scroll on the lowest box's edge. react-grid-layout and `writeRecordLayout` are gone; seeds and benches
  were converted by one-off scripts.
- **Controls grow a Range filter** (From/To over a number or date column, either end open) and **Clear Filters**
  (shown while any filter narrows; choices keep their picks). The popup's sections read Filters and Choices.
- **Waterfall facets** (a bridge per group on one scale); facet ranges round out to their tick step (`niceBounds`).
- **A third bench, `scripts/shot-graphs/sales.json`**, built from scratch in the text form: it put GROUPBY's
  first-seen order and ungrouped currency (`$839795.75`) on the backlog for the author.
- **UNIQUE says `one row; repeats kept`** when a list arrives by rows with repeats ([[D85]] is contested, so the answer
  stays). A computed column's `@name` reading 0 when its column vanishes is on the backlog for the author.
- **Months are dates wearing a format**: the Store Openings heatmap pivots on `Months (Opening)` formatted `MMM`, so it
  heads `Jan` and sorts by value. Text gets no special handling, month names included (author 2026-12-01: dates go in
  as dates to get date handling; a month written as a month is a formatter's job, downstream or in place).

### SESSION DIGEST (2026-11-22: an audit of 2026-11-21's work, fixed; cloud session)
- **Autosave:** comments and pins ask for an autosave (the subscription loop in `persistence.ts`), so does a card a
  command moves (`afterProgrammaticMove`), and the history's capture is written only while no save or swap has
  serialized afresh since (`documentStore.freshCaptures`). Before, a comment or pin made after the 400 ms capture was
  overwritten by it and never saved, and a Ctrl+S could be undone by the pending timer
  (`tree/specs/documents/per-doc-autosave-persistence.md` § One capture per edit).
- **Pack formulas run in one frame of units** (`run_framed`, `unit_expression.rs`): inputs in their display units, pack
  functions answering in their cards' units, so `t > 50` beside ANTOINE compares °C and `DAYLENGTH(…) > 12` compares
  hours, and plain inputs answer in the card's unit too. Units that fit no frame fall back to the base-SI path. An
  argument whose unit can't be told is `#UNIT!` (`tree/specs/values/unit-flow.md`, pack functions row).
- **Charts:** a Bar and a Histogram drop `secondary_y` (and a Histogram `brush`); an XY Merge Plots refuses a source
  carrying `secondary_y` instead of dropping it; matplotlib's other marker codes draw as the nearest shape; under the
  range slider the value axes and label room fit the rows shown (`tree/specs/computation/chart-figures.md`).
- **Alerts and Reports:** the By-Row cap warning goes whenever By-Row no longer runs over the cap; the Clear All menu
  closes with the last alert; a carded Frame's export reads its image as the Cards view does and says No rows.
- **A cloud container** needs `cargo install wasm-bindgen-cli --version 0.2.130 --locked` before `npm run build:wasm`.

### SESSION DIGEST (2026-11-21b: Get Column by name, an Excel reference engine; QueueBox, Agent 3)
- **Get Column reads names only** (author: "just names only"): digits are a name, never a position, on every input
  shape (`get_column`, `nodes/verbs.rs`); SUMIFS and the other verbs keep the loose lookup (`tree/specs/computation/frame-verbs.md` §
  Loose lookup). Six frozen answers refrozen with `FREEZE_CORE=nodes npx vitest run tests/graph/coreNodes.test.ts -t GetColumnNode`, which rewrites one class only.
- **A clean wasm in a shared tree:** with peers' uncommitted Rust in the main tree, build the committed wasm in a
  detached worktree of HEAD (`node_modules` and `crates/solenoid-graph/target` symlinked in, so it takes ~20 s), commit
  there, then `git update-ref` develop forward and `git reset -- src/graph/engineWasm` in the main tree.
- **LibreOffice as a reference engine:** `soffice` 24.2 is on the dev machine. A flat ODS with `of:=` formulas
  (declare `xmlns:of`), converted headless to CSV with a private `-env:UserInstallation`, answers a grid of
  formulas in seconds. It matches Excel's documented PRICE, YIELD, ODDLPRICE and ODDLYIELD; it has no working
  ODDF* and no TEXTSPLIT/TEXTBEFORE/TEXTAFTER. It found the coupon-day divergence now on the backlog.
- **`dte.py validate` skips `.queuebox/`** (`.dteignore`): QueueBox's event log quotes retired leaf ids.

### SESSION DIGEST (2026-11-21: the theme kit; cloud session)
- **Blockmap moved out (2026-11-22)** to its own repository, now QueueBox; nothing of it is left here, and the theme
  kit's `VENDOR` list is empty. Its history is in git.
- **The theme kit:** `tools/solenoid-theme/` is Solenoid's palette system for other apps, generated from
  `src/graph/{palette,storeKit,colormaps,themeVars,appTheme}.ts` (Node strips the types), App.css's token blocks and
  the toolbar pill, swatch grid, Settings Appearance and Custom editor CSS; `controls.js` ports those controls to plain
  DOM with Solenoid's class names. **A change to any of those Solenoid files needs `node tools/solenoid-theme/sync.mjs`**,
  which also copies it into each `VENDOR` folder; `--check` (run by the kit's tests) fails while the kit lags. Built so
  it can become its own package (author: maybe a shared repository for all their apps); the README says how.
- **Tests:** `node --test tools/solenoid-theme/test/kit.test.js` (6), outside vitest's globs and `tests/buckets.mjs`,
  so CI doesn't run it.
- **Reopen if** Solenoid starts importing the kit, which flips the sync around.

### SESSION DIGEST (2026-11-19: the Solenoid look over TaskNotes 5.0.1; cloud session)
- **What stands** ([[obsidian-plugin#The look]], Other plugins' views): the plain-button pill is a `:where()` rule and
  skips `.tasknotes-plugin` subtrees, which fixed the agenda (every ghost button had become a sunken pill: blob day
  links, oval week-strip days). A TaskNotes section at the end of `look.css` sets its view headings to the text color
  (`--hN-color: currentColor`; `inherit` in a custom property inherits the variable, not the color), places its
  dialog title without the header divider, clears the mini calendar's empty corner, and makes its in-note task card
  and relationships widget surface cards. Settings pages needed nothing: they are stock setting rows.
- **Rig in the cloud:** Obsidian from the Snap (`unsquashfs` after `apt-get install squashfs-tools`), TaskNotes'
  `main.js`/`styles.css`/`manifest.json` from `github.com/callumalpass/tasknotes/releases/download/<v>/` (release
  downloads work; the API and jsDelivr don't), copied into the rig vault's plugins and enabled by `eval`. The plugin
  build needs `cargo install wasm-bindgen-cli --version 0.2.130`. A settings window open in the rig takes the next
  modal; close it first. A 1.15 modal's close button is `.modal-header-button`.
- **1 px round corners are painted twice** ([[obsidian-plugin#The look]]): an outline at `-1px` on a border, a shadow ring
  listed twice. Found at 1x, not 4x: check a stroke at the scales people run (1, 1.5, 2), blown up with point
  filtering. `corner-shape: round` renders identically to none; `mod-macos` on the body emulates the Mac superellipse.
- **The plugin's module is 780 KB** (from 1.41 MB; `main.js` 1.76 MB from 2.60 MB): the `plugin` feature drops the wasm
  exports only the graph calls, and `engineGlue.ts` throws in their place. Still compiled but linked out: the Excel
  readers and netcore; making them optional deps would speed the snapshot's build but not shorten its lock files.
- **Plugin review warnings, 69 to 47** (`npm run plugin:lint`); what stands is in [[obsidian-plugin]] § Publishing.
  Open: `networkAllowed()` is true in the plugin (a vault note is never foreign), so a web image URL in a cell loads,
  beside the README's "no network access".

### SESSION DIGEST (2026-11-19: Calendar Heatmap by week, month or year; cloud session)
- **What stands:** the options' `period` (Group by on a Chart Builder's Calendar Heatmap target: Day, ISO week, Month,
  Year; author: the pick belongs on the builder, not on the chart card) sums days into ISO weeks, months or years on the
  core (`calendar_period_start`, `nodes/visual.rs`); the grouped figure is `CalPeriodView` over `periodGrid` and
  `periodLayout` (`heatmapLayout.ts`). Spec: [[chart-figures]] § Calendar Heatmap.
- **Why week rows aren't square:** 53 columns on a 300 px card leave ~4 px cells, and four years of those stacked
  can't be told apart or labeled; a week row is at least a label line tall instead (seen in a shot, fixed).
- **Cloud gotcha:** `npm run build:wasm` needs `wasm-bindgen` 0.2.130 (`cargo install wasm-bindgen-cli --version 0.2.130 --locked`), which a fresh container lacks.

### SESSION DIGEST (2026-11-18b: the optimization suite's UI, the Solver in depth, a recalc leak, Plan C, HTML Page; cloud session)
**Solver** ([[frame-verbs#Solver]], pinned in `solver.test.ts` against exact answers)
- Limits are a saved `limitList`, edited in a PIVOTBY-style popup a sentence each and listed on the card in the pipeline
  stepper. A limit measures a Total, weighted Average, Share, Number used or Each option's, once or **for each** group,
  its number typed or read from a column ("at most its Supply"). Also Balance across (minimax) and Min If Used.
- The goal can be a formula of each option's amount (separable pieces, a switch per kink only: a switch per piece took
  20,000 branches and 29 s on a setup fee) or of the plan's totals (trust-region sequential LP from six starts, a local
  best, said so in the status). An independent review found five more bugs, all fixed and pinned.
- Lesson: a Share bug (always 100% without For each) was found by building the feed-blend example, not by the tests.
  Build the example.

**Greedy Queue and Local Search**
- **Configuration popups** ([[config-popups]]): the cards keep their tables, folded Formulas, Numbers and Columns
  sections, an accent Edit Rules button and their rules as plain stepper lines; every setting is asked in a popup on a
  shared kit (`RulesPopup.tsx`), which Solver's Limits use too. The author's rules for it are in the spec (no row hides
  when a cable lands, no caret on a non-dropdown, the app's touch sizes, one phone layout, guide-line hierarchy). The
  configPopup leaf the author asked for was refused twice by the leaf hook as feature design; the rule lives in the spec.
- **Transitions** (was Legs; author: "does it have to be roads?"): the cost of taking an item after another, by name, in
  any unit; Unlisted pairs go through others (a road network) or are refused (a changeover table).
- The rules summary says only what the engine does: "then by formula" when the Order formula breaks ties, a budget only
  once the engine ran with one (a wired blank Budget is none; `cachedOver` is blank then).

**Strings** (DESIGN.md § Voice): a setting's label is a noun phrase, the noun last (Unlisted pairs, Turn order, Oversize
items; Column total, Lower-is-better columns, On-time share). Labels name the quantity, never the unit (Staffing's Arrival
rate, Job time, Target wait; "socket labels carry no parentheticals", [[add-menu]]): the socket's description says what a plain
number is read in, and a wired value with any unit converts. **Pick Columns** is Keep/Drop
Columns' class (`PickColumnsNode`), so the header's hover names it; Columns stays the menu category.

**A leak on every recalculation** (`nodes/refs.rs` `preview`, pinned by `a_ref_goes_once_nothing_holds_it_or_its_preview`):
a lazy frame cached its card-face preview, and the preview names the frame as its source, so the two held each other
and every recalc left a frame behind (+19 MB a pass on the service-territory Monte Carlo; the main canvas the same per
edit). The ref now keeps its preview weakly. How it was found, for the next one: a counting global allocator and a
FrameRef live count (temporary, not committed); live bytes, not wasm memory size, separate a held value from
fragmentation, and bisecting the graph by card narrowed it to any lazy frame. `computeAll` never sends JavaScript's
collected ids (`forgetCollected`), only `pass` does, so a harness that loops `computeAll` sees the kept map grow on its own.

**Service territory, Plan C** (`scripts/service-territory/gen-baseline.mjs`, then the seed): an Operators table with home
bases and a Capacity (292 incidents a year: one job a day, kept 80% busy); every site paired with every operator within
250 miles, costed in incident-miles; the Solver picks one whole operator a site for the fewest, none past Capacity.
Without Capacity it is each site's nearest base, which is Plan B: the cap makes it a plan (three Houston-area sites move
to OP-01). The 250-mile prefilter cuts 2,500 pairs to 866 and the solve from 7 s to under 1 with the same answer; at
7 s, four engine tests that load the seed timed out in CI. The Monte Carlo runs all three plans on the same incidents:
Plan B saves about 109 drive hours a year, Plan C about 102, and all leave about 3 incidents open, within noise.

**Solenoid Properties ships a guide for agents** ([[obsidian-plugin#The guide for agents]], `agentGuide.ts`): each data
object type's YAML, `types.json`, the rules a value follows, column types and Knap notes, every example checked against
the plugin's validator and Solenoid's note reader. Written to the plugin's folder as AGENTS.md when its text changes,
as a note on command, and by `api.agentGuide()`. `plugin:lint` had drifted to 3 errors that would fail the directory's
review; it holds 0 again. Ships with the next plugin release (version and What's New are the author's step).

**Also:** sockets re-measure when a late row moves them (`flow/remeasure.ts`); Shortest Path's every-place view writes
each Route out and totals it; the optimize seed gained an ad budget, a shipping plan and a feed blend; fourteen
plain-language asks from an agent with no Solenoid context were built end to end and checked against brute force.

**HTML Page** ([[reports-and-notes#HTML pages]], `nodes/htmlPage.ts`, the author's idea): a page from an `.html` and a
`.css` in the data folder, each `{{ name }}` an input, shown full screen like a Dashboard, a figure wired in drawn as a
Dashboard box. The CSS is scoped to the page and can't fetch; each tag's print is escaped after its filters
(`renderKnapHtml`; escaping the inputs first broke `upper` and `length`); scripts never run. A page sets the app's color and
font variables, plus `--chart-1`… and `--chart-font-scale`, and figures read them from their own slot (`FigureScope`), so a
page's charts take its palette and type; `.sol-box`, `.sol-box__label`, `.sol-box__title` are the names a page styles; an
in-page `#id` link scrolls the page. Pictures and fonts a page names (`src`, CSS `url()`, `@font-face`) are read from
the data folder and inlined as `data:` URIs, from tags only (a `src` shown as text stays text); Print prints the page
alone. A bare tag inside an attribute prints as text; `prefers-color-scheme` follows the app's theme; an open page
re-reads its files on window focus; on the desktop, New page writes a starter pair under `pages/` (not yet eyeballed in
the desktop build). Links between pages (`pageLink`): a sibling `.html` opens the card showing
it, a web link opens outside the app, nothing moves the app's address. Figures a page restyles now include the US Map
(land, borders, ink) and a Waterfall's or Candlestick's rise, fall and total (`--chart-up`, `--chart-down`,
`--chart-neutral`). The showcase is eleven pages: Contents, the guide, the six earlier, a road trip (US Map), an annual
report (Sankey, Waterfall, Gauge) and a year of running (Calendar Heatmap, KPI; `runs-2026.csv` in the demo vault). A
slot is a `span`, so a page's rule for `span` reaches it (the guide says so). Audit, 2026-11-19: a page has the whole window (one back button, Back steps
through the pages, Ctrl+P prints, focus moves into the page); CSS scoping no longer leaks after `@charset` or `@layer
a, b;` or inside `@scope`, and splits selectors only on top-level commas; the sanitizer drops `<form>` (pages, Notes,
Reports); a light page in the dark app gets a readable tooltip; every showcase page passes a 3:1 text-contrast sweep in
both themes (the script is ad hoc, not in the repo; `oklch()` colors read wrong in it). The HTML Showcase example renders seven pages from `demo-vault/Data/pages/` (a one-pager, a project brief, a team
directory, a shop catalog, an invoice, a money letter and "Writing a page", a guide that is itself a page), with
OFL fonts and pictures in `pages/fonts` and `pages/images`, which the web build bundles (`DEMO_VAULT_BINARY`).

**Open, the author's call:** the Monte Carlo composite mode varies only inputs marked uncertain, so the seed's RAND-inside
simulation can't use it (Data Table over a Run index stands in); Staffing's In Time column could read On Time; the
dispatch simulation still starts each operator at their first job, not their home base; Plan C's capacity (292) is a
starting point. **Not done:** a limit that is itself a formula; a composite optimize mode (a goal no one formula can
say); shadow prices for averages, shares and counts; chart axes ignore a column's percent format.

### SESSION DIGEST (2026-11-18: a cut of tests with no lasting value; cloud session)
- About 95 test blocks went (plus ~85 loop-generated cases), none of them the only pin of live behavior: duplicates (the `LEGACY_ALIASES` loop in
  `formulaTier1.test.ts` already holds every blocked spelling; `searchSamples` holds the search queries; the frozen node
  fixtures hold 18 `widgetBodies` cases, confirmed by `scripts/answer-tests.mjs --list`), Formula.js-era and rete-era
  pins, tombstones for one retired name each (the picker `arg` prop, `INPUT_ROW_TOP`, the RUNNING* and per-distribution
  ids), answer-free recorder feeds in `computedColumnPaths`, a source-text pin in `touchActions`, a frozen 1.6 release
  checklist, and two benches of paths the app no longer runs (`perfScaling`, `cardBatchBench`; `passBench` is the bench).
- Dead code that only its test kept alive went with it: `cssColor.ts`, `stripUnitCells` (the core's `strip_unit_cells`
  does the strip), `logicalOrTypeError` (the core's `logical_or_type_error`), and the old whole-library key cleanup in
  `documentStore.restore()` (a migration, [[B7]]).
- Looked at and kept: the lazy-vs-eager parity in `frameNodeBackend`, the 200k-row window/aggregate guards in
  `frameVerbsEdge`, `pfSeedCheck`'s demo-data sums, `coreTextForm`'s seed round-trip (it reaches pack seeds
  `textForm.test.ts` does not), and `distributions.test.ts` (answer-tests finds calls not frozen). Not yet frozen and so
  TS-only pins: the Optimize cards (Solver, Assignment, Shortest Path, Pareto, Staffing, Greedy Queue, Local Search).
- `answer-tests.mjs` is conservative by file: one JS card in a file (`SvgPickerNode`) skips the whole file, and a helper
  calling `magnitudeOf`/`dimOf`/`parseDateToSerial`/`formatDim` or assigning `.mode =` keeps a test. Running it per test
  on `convert`, `colorBlend` and `distributionInvariants` is the next pass.
- That pass ran (a scratch copy of `answer-tests.mjs`: per-test JS-card check, `magnitudeOf`/`dimOf`/`parseDateToSerial`/
  `solDate`/`isUnitCell` as value inspectors, a `.mode`/`.op` set before the call allowed): 29 more card tests, every
  call frozen and answering the same, mostly chart payloads in `visual.test.ts`. The rest of `convert` and
  `distributionInvariants` stays: their calls are not all frozen. Also gone: an empty test left in `taskNotesWrite` when
  `parseWrittenTaskPath` was deleted. Sweeps that found nothing more: whole-test copy-paste, tests with no assertion,
  opt-in suites nothing sets, and the core's inline `#[cfg(test)]` modules. `buildModel` (`flow/flowModel.ts`) has no
  caller in `src`: a test-only loader beside `persistence.loadGraph`.
- Every vitest run now ends with a per-area summary (`tests/setup/bucketReporter.ts`, wired in `vitest.config.ts`):
  each of the 11 domains in `tests/buckets.mjs` as ✓, ✗ with its failing tests named, or `not run`, and no counts.
  A `--reporter=` flag on the command line replaces it, as it replaces the default.
- Cargo too: `scripts/cargo-test.mjs` wraps `cargo test` (CI's core and graph steps, `check-rust.sh --test`) and
  ends with each test binary's plain name, ✓ or ✗ with the failed tests, also on the job's summary page on GitHub.
  `cargoLabels.test.ts` fails a core or graph test file with no name in its `LABELS`.

### SESSION DIGEST (2026-11-17b: the US Map card, a service-territory baseline; cloud session)
- **Greedy Queue** (`GreedyQueueNode`, `nodes/queue.rs`, [[frame-verbs#Greedy Queue]]): the sequential loop of a
  run-optimization model, generic; the rule is LAMBDA cards (Order by, a number or a list sorted in turn; Cost; Allowed)
  over the item's columns, `last_` (the group's last pick), `group_` (its Start row), `wait`, `step`, `used`. Groups take
  turns or best pair first; budget a step with stop or skip on a misfit; blank group = shared; blank Steps = until done.
  The **Greedy Queue: three run problems** seed (`scripts/greedy-queue/gen-examples.mjs`): a job shop (earliest due
  4 days late in total vs shortest first 37), truck loading (first-fit decreasing 12 trucks vs 14), a route (nearest
  next 310 km vs 684). It replaced a dispatch-only card from the same day, which buried the rule in Rust.
- **Local Search** (`LocalSearchNode`, `nodes/improve.rs`, [[frame-verbs#Local Search]]): the improvement half (OR-Tools'
  first solution, then local search). Moves: move (relocate), swap, flip (2-opt), between groups or within; fewer
  Allowed refusals first, then the lower total; Cost reads `before`/`position`, Penalty reads `at`. With no formula
  reading those, a move is scored by its links, O(1); else by walking from the change. 250 stops: nearest-next 14,693
  to 12,595 in well under a second. Not built: a metaheuristic past the local optimum (guided local search,
  annealing). The seed is now "Greedy Queue and Local Search: three run problems", each problem three flat groups
  (shared, not optimized, optimized) with a note each; the job shop's earliest-due plan goes 2.0 to 0.8 days late by
  the hour. Both cards' copy is plain English (dropdowns included). A value-axis bound set alone now keeps the other
  at the axis' default (floor 0), so `ymax` alone no longer lifts a Column chart's floor to its smallest bar.
  `validate-graph` flags a group inside a group (groups don't nest; the tidy scatters one).
- **Rules that are only a column are picked, not written** (author: a formula card that names a column is a UI gap).
  Greedy Queue's Order by is a column with Smallest first / Largest first, an Order formula (a LAMBDA) after it or alone; Cost (both
  cards) is a column plus an optional Cost formula. Conditions are named value cards ("Hours a machine works a day")
  wired into Budget and the rest, and both cards show a wired card's whole name. Picks lead with their question
  (`AskSelect`: "If an item won't fit" Stop / Skip it). Typed-in-place formulas were tried and refused (author).
  Notes are the last resort: the seed keeps one per problem for what no card shows.
- **Local Search runs of 2 and 3** (Or-opt) beside single moves: 250 random stops 12,595 to 12,375 km at no
  measurable time. **Greedy Queue guards:** a Budget with no Cost is `#VALUE!`; picks over the budget on their own
  (a step's first always goes) show as an **Over budget** count on the card.
- **Plan B on the same incidents** (service-territory seed): Plan B Operator is a visible column (crossovers back to
  the nearest operator; the outliers were already their nearest's, so moving them saved exactly 0). Each run feeds one
  draw of incidents to both queues, so the saving is paired (common random numbers): 110 h a year ± 6.7, where one
  plan's own total carries ± 23.
- **CI's Test was red from 11a3e6788** (`graphDelta`, `graphEditReach` timing out at 20 s on the greedy-queue seed: 12.5 s
  here). The job-shop Local Search ran its formulas in the slow (walking) path with every name built per call. Now
  `Body::call_by` builds only the names a LAMBDA reads, walking formulas keep answers by their place, a changed
  walk stops where it rejoins the old one, and don't-look bits skip settled items: 1.4 s. **Search: Quick /
  Thorough** (guided local search, bounded at 10x the Quick work) is never worse; a choice because it costs time.
- **An Optimize category** (Frames): Greedy Queue, Local Search, and four new cards. **Solver** (`nodes/solver.rs`,
  engine `crate::lp`): Excel's Simplex LP from an Options table (Min, Max, Whole by name) and limits (since 18b, the
  card's own, edited in a popup), with Used, Slack and Shadow Price; branch and bound for Whole.
  **Assignment** (Hungarian), **Shortest Path** (Dijkstra; From/To columns by name), **Pareto Front**. A csv field
  reads through `Call::csv_text`, not `unwired` (which answers Undef for it).
- **Staffing (Erlang C)** joins Optimize: arrivals, minutes a job, target wait and share in; a row per server count
  and the fewest that meet the share out (checked against Erlang C computed directly). The **Optimize seed**
  (`scripts/optimize/gen-seed.mjs`) has six problems: a roast mix with shadow prices, a project portfolio, crews to
  jobs, a road route, plans worth weighing, dispatchers on shift. Seeds now use SUM, ROUND, AVERAGE, STDEV.S,
  CONFIDENCE.NORM, Range and Running cards where they had single-function Expressions. Not done: a Gantt of the
  job shop (it works in machine hours; the Gantt needs dates, and a job crossing a day's end needs a split).
- **Units through the optimization cards** ([[C25]] firstClassUnits; `nodes/measure.rs`, unit-flow § Optimization
  cards): every cost, total, Best, Used, path and wait carries its column's unit, a plain number takes the other's unit
  as arithmetic does, two dimensions refuse with `#UNIT!`. Found by reading the tree: the cards had dropped units
  everywhere (a kg budget beside hour costs passed). The seeds now key units in their tables ("Hours (h)").
- **Engine checks**: `lp.rs` runs 300 random whole-number programs against every integer point, 300 random programs
  against their duals (feasible, equal to the best total: the shadow prices hold), 200 assignments against every
  permutation. The Solver's size cap is the tableau's (25 million cells): a 40 × 40 transport plan solves in < 1 s.
- **Service-territory step 2** (`scripts/service-territory/sim-graph.mjs`, in the seed): a Data Table Composite, a pass
  per run (sites × days, a draw each, then the Greedy Queue); 50 runs solve in ~2 s and settle near 2,350 drive hours
  a year, ±0.9 %. Past ~60 passes the core-table leak in `docs/backlog.md` § Performance slows it. Not done: common
  random numbers (a seeded draw) to compare assignments on the same incidents. Pooled dispatch (best pair first)
  measured ~3,500 h a year against ~2,330 for the territories; the author's real problem assigns by set lists.
- **Pivot inside Markdown**: `.sol-md`'s table rules out-ranked the Pivot view's in Dashboard boxes and Reports
  (collapsed borders, so a seam beside the frozen column); its grid rules now sit under `.pivot-view`.
- Tooling: `run-graph --solve`; `shot-graph --eval`, `--hscroll`, `--wheel`; the grounding names every card of a
  class of up to four (Keep Columns was invisible to `--list`).

- **US Map** (`UsMapNode`, `us_map` in `nodes/visual.rs`, op `usmap`): a pin per frame row on the states, Lower 48 or All 50 on a
  `scope` toggle, `c`/`s`/`annotate` plus new `lat`/`lon` option keys. The projection is d3's `geoAlbersUsa` written out
  (`geo/albersUsa.ts`, pinned to d3 in a test); outlines are `geo/usStates.json` (44 KB, lazy, `scripts/gen-us-states.mjs`).
  Spec: [[chart-figures#US Map]]. Not done: a Chart Builder target, and a fit-to-pins view (a regional data set draws small).
- **`.ownwheel`** ([[pointer-gestures#Opt-out classes]]): a figure that zooms itself takes the wheel only while its card is
  selected, so a map passed over never traps canvas zoom. `shot-graph` gained `--wheel <css> <dy>` to check it.
- **`scripts/service-territory/`** and the **Service territory baseline** seed (Modeling; temporary, the author will remove it): a seeded 250-site baseline (`gen-baseline.mjs`; 113 west, mostly spread over southeast Texas with about 20 in
  Arkansas, 137 east; none in Mississippi, west Tennessee or the Gulf; 20 crossovers) for a dispatch Monte Carlo, with an
  Operator Load Composite and two maps. No home bases: service starts at a site, so the graph carries no distances yet. Friction worth a look: PIVOTBY renames values to `Sum of …`, and a later
  `@[Old Name]` reads 0 quietly rather than `#REF!` (the documented unknown-name-is-an-input rule, but here it hid a real slip).

### SESSION DIGEST (2026-11-17: React Flow 13.0.1; cloud session)

- **React Flow is 13.0.1, `@xyflow/system` 1.0.0** (exact, as RF pins it): bleeding-edge's next.3 port (`3374277`) carried to the
  stable release. The split stores, changesets and `forceColorMode` are as that finding had them; the stable release added two
  things it didn't: a bare-number fit padding is pixels (every fit now passes RF 12's fraction as the same-zoom percentage,
  [[react-flow-surface-contract#What RF owns]]), and the pane cursor lives on `::before`. `elevateEdgesOnSelect` is held at false.
- Checked live (card drag, grip resize, socket drag, pane cursor, theme, minimap) and the full suite. Not re-measured: the frame
  cost the split stores should save (`docs/canvas-frame-cost-findings.md` § 4).
