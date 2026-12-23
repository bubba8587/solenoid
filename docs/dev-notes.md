# Solenoid dev notes

Running notes on direction, deferred work, and non-obvious technical gotchas.
Live window: the current sessions' DIGESTS + open problems ONLY. Digested
sessions sweep verbatim to `archive/dev-notes-history.md` — read a digest here
first; drill into the archive (or `git log`) only for the mechanics of a
specific item.

### SESSION DIGEST (2026-12-22: files on the desktop, Open with, updates; cloud session)
Driven in the real Linux build (tauri-driver, WebKitWebDriver, Xvfb); Windows only through a cross-target clippy and Wine.
- **A file changed outside the app** comes in, or asks when both sides have edits ([[workspace-tree#A file changed outside the app]]). It was written over within a second before, because the only copy the app trusted was its own.
- **A load no longer counts as an edit** (`userInput.ts`): cards measuring themselves moved `updatedAt`, so opening a document rewrote its file and an untouched example asked to be kept.
- **Remove, not Delete**, wherever a file stays; renames and moves change the disk first ([[D103]] folderOnDisk).
- **Open with** ([[workspace-tree#Files opened from the system]]): a table opens as a Local File card, which may now read a file outside the data folder once the user has picked it ([[live-connections#A file outside the data folder]]).
- **Updates** (`../tree/specs/platform/desktop-updates.md`): Main and Preview tracks; the workflow names a build before making it. The first build that can update itself is the first one published after this.
- **Group drags** move the members React Flow doesn't list as dragged, whatever is selected ([[group-expand-push#Groups are React Flow sub-flows]]); a pasted group's members kept their old model positions.
- **List Input's Text rows take an item per line** (`ItemLinesField`; [[literal-input-editors#List Input is not one of them]]); what a card saves is unchanged, so no saved answer moved.
- **A copied list keeps its items** (`listCopyText`, a line each), and spreadsheet cells paste into a list field as items; right-clicking an object copies it as its own Input card (`objectCopy.ts`: the same value, free of its host, "if you're imagining something more complex, don't"); spreadsheet cells onto the canvas or into a grid wait on the author (`backlog.md` § Tables, notes and cubes).
- **No mixed columns, anywhere** (author: "There's none! We don't allow them!"; "our rules explicitly forbid guessing at types"): a list of two kinds in an undeclared Cube column is `#TYPE!` ([[frame-model#The Cube value]]), and the table popup lost its mixed-list handling.
- **Join takes several keys** ([[frame-verbs#join]]): Left keys and Right keys are lists, paired by place, and a row matches where every pair does. In an as-of join the last pair is the nearest one. A graph with one key answers as before. Nest Join and Reconcile still take one key.

### SESSION DIGEST (2026-12-22: repeated names, the Solver's size, whole boards; cloud session)
From the author's live service-territory graph: candidate cities appended to operator bases gave Road Routes four names twice.
- **The Solver's `#DOMAIN!` was its size guard**, not a refusal of repeats: each yes-or-no took a row for its upper bound even where "one operator per site" already held it. Those rows are gone (`held_by_a_row` in `lp.rs`), so an assignment fits up to 5,000 options; no frozen answer moved. The seed's 2,500 options with every operator listed twice answer the same 4,193.6.
- **Road Routes keeps every row**, against another agent's suggestion to drop repeated names: two places can share a name, and the first copy isn't known to be the right one. It says which names repeat, and Distinct takes **Columns**, which drops them where the person can see it.
- **PIVOTBY lists values** ([[frame-verbs#pivot]], All values): the author wanted each operator's store names, "values-in-columns instead of aggregating them", and called concatenating "strictly inferior to a visual option". `TEXTJOIN` is there too, in GROUPBY, PIVOTBY and Cube Rollup.
- **A Record Board drew the first 60 records of the whole table**, its lane counts included, so later lanes went missing. Counts are whole now, a lane draws 60, and `show=all` lifts it in every view.

### SESSION DIGEST (2026-12-22: the Inventory pack; cloud session)
- **Off by default** (`../tree/specs/computation/inventory-pack.md`): Inventory Simulator, three direct cards over four functions, and a seed (`pack-inventory`). The card holds the numbers and the answers; its four choices are in Edit Rules, which the author asked for once a card gets cramped.
- **Copy is written the way it would be said in chat** (author), now a rule in DESIGN.md §7; the pack's spec has the word choices. For this pack the author also asked for names in quotes and terms that make sense out of context, read by a non-expert. A reader who sees only the words is the check that found the most: "Demand", "Past sales" and "In-stock target" all misread. The author then put the plain trade words back (demand, lead time, shortage cost) and asked for nouns throughout, example card titles included; "Sales period length" over "Each sales number covers".
- **The example is a story in groups** (author): Rosa's bike shop, a question per group, built from the pack's own cards. A first version called their functions in computed columns, which hid the cards it was there to show; `packSeeds.test.ts` now refuses that for every pack. `tune-seeds.mjs` now takes a pack's example by name (`packs/pack-inventory`).
- **A switched-off pack's function no longer shows in typo red** (`formulaSyntax.ts`): it answers either way, so every pack example looked broken until its pack was on.
- **A function's card is a direct card** (author): the stock cards were first locked Expressions calling their own functions (`SAFETYSTOCK(…)` as Safety Stock's whole formula), which showed nothing and worked like nothing else in the app. They are node classes running the function in the core now, and Safety Stock is Reorder Point's second output since both take the same inputs. `packSeeds.test.ts` refuses a new one; Ordinal Suffix is the one left (`backlog.md`).
- **What the seed shows**: a 95% textbook reorder point doesn't restock in time 95% of the time when stock is checked once a day, since the day's demand overshoots the level first. Over 2,000 simulated days (lead 7, order 14 days' worth) a steady item got about 76%, and 93% with half a day added to the lead time, which Reorder Point's lead time tooltip says and the example does. An item that sells in bursts got about 90% (lead 10).

### SESSION DIGEST (2026-12-22: faster desktop builds; cloud session)
Measured on a 4-core Linux container as CI's cache hit runs it (dependencies built, our five crates not): 175 s to 123 s. Windows unmeasured.
- **`src-tauri/Cargo.toml`** optimizes the crates that compress `dist` inside `generate_context!` (the app crate alone, 84 s to 59) and builds the rlib alone, so the app crate starts at `solenoid-core`'s metadata rather than its finished code. `android-prep.mjs` adds the cdylib Android loads.
- **Tried and dropped**: the app crate at `opt-level = 1` (slower, 162 s, and 5 MB larger); `solenoid-core` at 1 (4 s).
- **Still open**: `solenoid-core` is about 90 s of native build for the few types the Parquet reader uses (`binary`, `frame`, `error_value`); a small crate for those would drop it. A changed lockfile restores the old CI cache yet recompiled 429 crates on Linux (run 51086513782), cause not found.

### SESSION DIGEST (2026-12-22: the review before 1.7; cloud session)
Every surface was opened and driven, and the 1.7 cards checked against independent answers. Open findings are backlog lines.
- **Solver** never calls a plan that breaks a rule Optimal (rows are scaled and the final plan is checked, `lp.rs`); price breaks, Local Search's unlisted groups, Shortest Path's blank cost and Staffing past 200 rows fixed. A used cell's own error is the card's answer (`unusable` in `solver.rs`, [[E10]] pickVsAggregateErrors).
- **Held connection cards** ask at once when a cable is swapped (`askKey` compares `cablesInto`). A document that loses a cable on load names it in a notice (`persistence.ts`). Page windows close when another document opens.
- **Charts**: every option Chart Builder offers draws, held by `chartOptionsRead.test.ts`; facets on Waterfall and the right-hand axis; an edit over a 100k-row table is about 70 ms where it was 780.
- **Timeline** picks whole periods and lists both outputs. The Obsidian page waits for the engine where a slow phone used to crash.
- **Opening a document** frames the canvas the bars leave clear (`chromeOver` in `zoomAt.ts`). 16 seeds re-tuned: their cards had grown past their groups. The tuner measures a live card before its data lands, so What's New's Everyday sources group is sized by hand.
- **Untrusted content**: one allowlist decides what CSS may load (`cssFetch.ts`), for notes, page CSS and SVGs; a `<style>` in a note or report is always dropped. A page window's network grant lives with the window, so its own script can't take it, and WebRTC is removed in every frame. The desktop side was only compiled by CI.
- **Two of the calls answered**: a live card a Composite's runs ask different things gives an error (`connectionStore.oneQuestion`), and `TRUNC` reads 15 digits as `ROUNDDOWN` does. `INT` still cuts the raw number, which waits for a try in Excel.
- **Boards**: a Controls pick the data lost shows as "not in the data"; a range on a text column is `#TYPE!`; the Timeline draws at most 730 tiles; Escape ends a Dashboard drag.
- **Leaves changed**: [[C23]] calcModes (the auto-refresh hold is an exception), [[C25]] firstClassUnits (an Unenforced note); neither is ratified.

### SESSION DIGEST (2026-12-21: Geocode takes a list; a cadence holds wired changes; cloud session)
- **Geocode** takes a list on its Place input (now the text-or-list socket): a row per name plus `Searched`, each different name asked once and paced to the free limit. No formula version; the live-connections spec says why.
- **Auto-refresh above 0 holds wired changes** until the next refresh, on every connection card with both (`connectionStore.askKey`; live-connections § A cadence holds wired changes). FX converts in the pair its rate is for, where a new pair used to borrow the old rate until its own landed.

### SESSION DIGEST (2026-12-21: dependency walk, Tauri 2.13, the serde_json mute retired; cloud session)
- **Every in-range bump taken under the week's hold** (npm and all five Cargo locks); what stays behind and why is the backlog's Dependencies section. React Flow 13.1's click-after-drag guard is ported into `FlowSocketHandle.tsx`.
- **Tauri 2.13** (webkit2gtk 3): `linux_webview.rs` builds unchanged; the release binary was built and launched under Xvfb.
- **`deny.toml`** drops the serde_json (0649/0650/0659) and parquet (0595) ignores with the expiry step that turned CI red.
- **eslint 10 and puppeteer-core 26** (the backlog's Dependencies says what each was checked on). `plugin:lint` had been failing before the lint ran: `export-plugin-source.mjs` didn't pin `@tanstack/react-virtual`, which the plugin bundles; pinned, and the two type-assertion errors it then showed are gone.
- **Recharts 3.11 and blanks**, measured on old and new side by side: Pie, Radial and Funnel unchanged; Radar now leaves a gap at a blank where 3.10 drew a zero, which is what `../tree/specs/computation/chart-figures.md` § In-data blanks already required; 3.10 also skipped some horizontal gridlines. Line, Area, Column and XY Line draw the same marks.

### SESSION DIGEST (2026-12-16: a review of 2026-12-14/15's commits, checked and fixed; cloud session)
An outside review's findings, each read against the code first; the ones that didn't hold are listed so nobody re-chases them.
- **Solver** (`lp.rs`, `nodes/solver.rs`): a whole-number option pinned to a fractional value is Infeasible, not a fractional plan; `dive` counts against `WORK_BUDGET` from the same start as branch and bound and skips a rounding outside the bounds rather than clamping to one; Cost of Rule frees a `<>` pin's two switch rows and says "grew too large to finish" when the freed solve stops; the stopped-search gap rounds up so "at most" holds. An input error on a Solves-on-Recalculate card clears `cachedStale` with the held plan, and a lazy frame that fails to collect drops the plan too (`forget_plan`, `direct.rs`).
- **Get Column Summary over °C/°F**: Sum is `#POINT!`, Range and Std dev are kelvin differences, as GROUPBY answers. This moved one frozen answer (`GetColumnNode` fixture refrozen). The stat menu infers the type from the read values when the name is wired.
- **UI**: `ElementPicker` sets `--el-header`; table headers outside a card fall back to `--text-dim` again in dark (`FrameDisplay`, `CubeDisplay`); CountUp counts an unannotated unit amount in its display unit (no more −273.15 °C start); CubePopup holds column widths; a partial frame popup is read-only and a failed read shows its error; CycleButton's hold ends on a release anywhere, its flyout keeps its listeners across re-renders and stays on screen; the US Map's hover card is placed right on a zoomed canvas and its category filter matches by name; Road Routes re-checks its key after the request gap and reports its real column count, and both it and Weather drop an in-flight fetch on an error; the palette editor's sample tints against the draft's surface and canvas; `/about` mounts only the hero branch for the width.
- **Site assets**: the card stills and the Cubes composite redrawn with the current tints; the orphaned canvas shots (`dashboard`, `report`, `htmlpage`, `obsidian`, `packs`) and every pack thumbnail removed, with `buildPack` and `scripts/site-shots/packs/`; `site-shots.mjs --site` no longer lists the composited Cubes and Optimization tiles, so it can't overwrite them.
- **Checked and left**: Presentation's Present button already resolves `--node-accent-text` against `--pres-color` (`.solenoid-pres` sets `--node-accent`); `--accent-text` stays on `*`, since scoped to `:root` every card would inherit the app's accent; `fitBox` can't see 0/0 (`mapH` floors at 40); the app runs without StrictMode, so SurfaceLive's memo-and-dispose is safe (its async build now stops on unmount).
- **Tints** also carry about 15% less chroma since `643bd7a` (the 2026-12-15 digest predates it).

### SESSION DIGEST (2026-12-15: Controls choice rows, cable flourish, dashboard count-up, landing scenes and site review; cloud session)
- **A Controls choice is one row** (`ControlsNode.tsx`, `pairedOutput` in `nodes/control.ts` pairs `options{id}` with `pick{id}`): Options in on the left, the picked value out on the right, as a table's row. Spec: [[controls#The card]].
- **Cable flourish draws again** (`CableFlourish.tsx`, the main surface's `flourish` hook): it painted under the opaque canvas backing since 2026-10-08; it now sits in the viewport layer at `z-index: -999`, in canvas units. Anything meant to show on the canvas color draws there ([[react-flow-surface-contract#The dot grid]]).
- **Dashboard count-up of an amount** (`CountUp`, `DashboardOverlay.tsx`): with no format annotation it counted the amount's formatted text and showed NaN for the whole animation; it now counts the cell's magnitude and writes each frame as that amount.
- **Landing scenes** (`LandingGraph.tsx`): the 3D surface is a noisy 14x14 survey, Interpolate fills its gaps, Smooth (Gaussian, grid) with a Sigma slider, raw and smoothed surfaces side by side over a contour; Solar payback charts net savings as a green area over zero; the Sales board puts filters and total over the orders and a pie over its table.
- **Site review** (desktop, phone, light): surface shots fit whole; the Obsidian scene thread runs behind the cards; the function wall and every list or table chip (app and plugin, `ArrayChip.css`, on `:root` and `:host`) ink toward the text in light mode at `--mix-ink`; the 1.4 example is "A tour of everyday features". Left as is: dark default whatever the OS (DESIGN.md "Dark-default workbench"); the live graphs on /about and /obsidian fit at 25 to 45% zoom, too small to read, a layout call for the redesign.

- **Tints are one OKLCH rule** (`tint`/`TINT`, memoized, in `palette.ts`; DESIGN.md § Tints): the Wash and the header band, published per slot by `themeVars`; `headerBand` for a held color. Note and Presentation bodies are `cardVeil` (the surface's Wash, see-through over the canvas), Group bodies `canvasVeil` (the canvas's); `veil` solves the rgba at 60% so the dots still show. Dashboard boxes' `--box-fill` (`boxTint.ts`) still runs the old alpha: the next candidate.
- **Accent text is ink in light mode** (`--accent-text`, `--node-accent-text` in `App.css`; DESIGN.md): text on a tinted ground keeps `--mix-ink`; markdown links are underlined in both modes. `--mix-ink` per theme is on the backlog, the author living with it.
- **Amber is `#ee7a1f`** (L 0.70, C 0.17), in line with its neighbors; the palette spec diagrams and the vault snippet regenerated with it.
- **US Map**: a state filter drops lines and spokes that leave the state; Fit and zoom frame at the box's own aspect (`fitBox`/`zoomBox` take it), so a tall state fills a square box. The About tile shows both maps narrowed to Alabama (`scripts/site-shots/optimize-maps.mjs`).
- **Site**: the header wears `assets/solenoid-wordmark-mono.svg` (24px, 22px on a phone); the app's bars keep the equal-height wordmark. The hero is "Your workbooks, now in node-graph form."; the main page's and the app's tab title is plain Solenoid. The plugin's `appTheme` shim carries `headerBand`, `canvasVeil`, `cardVeil` (the plugin build failed without them).
### SESSION DIGEST (2026-12-14: Solver on Recalculate; type-button flyout; Road Routes; service territory on real roads with a Dashboard; cloud session)
- **US Map layers** (`nodes/visual.rs`, `usMapView.tsx`, geometry in `geo/usMapLayout.ts`): what is per pin or groups pins is a Pins column (`region=`, `ring=`, `to_lat`/`to_lon` lines to a second place); the Lines input is the one table with rows of its own (`map_lines`, by position). Regions are tight shapes (`regionShape`). Pins gain a shape column, a size range, clustering and a hover card; a click on a state, legend entry or pin narrows the map alone and fits it; Fit reuses the canvas's icon (`FitIcon`). Chart Builder has a US Map target. Spec: [[chart-figure-catalog#US Map]]. Open: a choropleth, nearest-site regions; regions recomputed per zoom (asked).
- **One Controls card narrows several tables** (`controls` in `nodes/backend_verbs.rs`, Add table on the card): Data, Data 2… each with its own Filtered; a filter narrows the tables with its column and passes the rest; `#REF!` only when no table has it. `ExtensibleInputs` learned `pairedOutput` (an output that comes and goes with its input). The service territory maps its home bases as pins this way (bases through Data 2, appended at each map, `symbol=Kind`), so the dashboard's filters take them and Both allocations stays sites only. Spec: [[controls]].
- **Solver: Specific row** (`pinned_row` in `nodes/solver.rs`): a constraint that pins one option, named by its text cells, with an exact **Cost of Rule** in Constraints (solved again without it). A per-option sensitivity column (reduced costs) was built and dropped: on whole-number plans it is only a lower bound, loosened by the continuous-vs-whole gap and degenerate duals (S-123's 0.6 read 0.4). Reopen only with a cheap exact method. The card's Goal section folds; By changing puts Column above its type.
- **The Solver never searches unbounded** (`lp::dive`, `lp::WORK_BUDGET`): a dive finds a whole-number plan in a few solves before branch and bound, which stops at a work budget and says how far its plan can be from the best. The service seed with Balancing = Operator went from hours (a frozen app) to about 6 s in the browser, its busiest operator at 679.7 hours.
- **Dashboard tables re-fit their box** (`FrameDisplay`): held column widths are read again when the box changes width.
- **Seed groups take the majority color:** `tune-seeds.mjs` gives a group still at the default gray the color `majorityColor` gives a new group of its members; `--colors` does only that (14 groups in 10 seeds, plus service-territory's).
- **Windowed tables read widths once rows are drawn** (`useHeldColumnWidths`): the first pass has no scroll box and draws only a spacer, and widths read then were the header letters' (a 99-item list opened crushed).
- **Solver holds its plan until a recalculation** (`nodes::SOLVES_ON_RECALC`, the branch in `direct.rs::call`), flagging `cachedStale`, drawn as the Composite's `StatusDot` (now `StatusDot.tsx`). A held card's outputs don't change, so the pass doesn't redraw it: the card reads `cachedStale` on `cableValueStore`'s pass-end notice. Reopen if a second heavy card wants a per-card Solve rather than the global generation (Recalculate also rerolls RAND).
- **A Date goal column is `#POINT!`** ([[E20]] pointError). A Date column named as By changing is still replaced by a Number column, as the spec says; constraint Of on a Date column still reads serials (open, below the bar for now).
- **Service-territory drives real roads:** a Routes table (Operator, Site, Road Miles, Drive Minutes one way, 2,500 rows) from the public OSRM server over OpenStreetMap, fetched once and kept in the seed's own Routes table (the generator that fetched them is gone, 2026-12-14: the seed JSON is the source), joined to Sites and Operators in place of the cross join, the haversine formula, the road factor and the speed. Road miles run 1.09–1.34× straight miles (median 1.17, worst 2.25). A Note credits OpenStreetMap (ODbL).
- **Road Routes** (`RoadRoutesNode`, `roadProvider.ts`, `providers.rs`): the connection-card pattern (status row, Refresh, Auto-refresh) over OSRM's table service, paced to its fair use; the live-connections spec has the rules.
- **Place tables:** Geocode outputs one row `[Place], [Lat], [Lon], [Time zone]`; Weather (its Place input replaced Lat and Lon) and Road Routes read `[name], [lat], [lon]` by position, the charts' column-order pattern, so Geocode wires straight into both. The garden and What's New seeds rewired. Open: a self-hosted OSRM or another provider for tables past 60 requests.
- **Service-territory Dashboard:** a Controls card (State pills, Operator search) after Both allocations feeds everything shown (both maps, the KPI's totals, What moves and its count). The 300-mile reach is a Solver constraint (`Covers where Road Miles > 300 must be = 0`), so a site no operator reaches makes the Solver say no plan meets every constraint. Each site's State comes from `geo/usStates.json` by point-in-polygon (nearest outline on a coast). US Map's new `order=` keeps an operator's color the same on both maps under any filter.
- **Solver Where on a column of numbers** saves a number (`solverConstraints.ts` `whereValue`); the form refuses text there, and the engine refuses a saved text value (`#TYPE!`) instead of holding nothing. A graph saved before today with a number keyed into Where now shows that error until the constraint is re-saved.
- **Solver Where takes a relation** (`=`, `<>`, and the orders on numbers, through `card_criterion`), and `lp.rs` drops pinned variables before solving (`presolved`), which is what keeps the 2,500-pairing reach constraint as fast as the old filter. Tried first and backed out the same day: Each row on a column as a bound, which blanked those rows' shadow prices.
- **Rows are windowed** (`VirtualRows.tsx`, TanStack Virtual 3.15.0, from the `tan` branch, which shares no history with `develop` and is carried over by hand): the Table and Cube popups lost their 1,000-row cap, and a Dashboard or page box's Frame draws every row and column with `N rows` at its foot (`FrameDisplay` `windowed`); its wrapper must not scroll itself, or the sticky header and count stick to it instead of the box. A Report embed keeps 25 rows so print and export match the screen. `tan`'s TanStack Charts work is not carried over.
- **Get Column's Summary** (`stat`, output `summary`): the table footer's statistics on the card, computed by the footer's own `describe_column` (`frame_fns::column_stat`), chosen by the footer's rule (`footerStatFor`: the pick while the read's type offers it, else Sum or Count). It replaces Get Column + Aggregate/Expression chains; the service-territory seed uses it three times.
- **Embedded tables** (Report, Dashboard; `FrameDisplay` `sheet`): the popup grid's classes, its type glyph, label and sort button in each header; the embed's overrides are scoped to `.solenoid-table-display` so they can't out-rank the popup's own (`--sortpad`). Tinted Dashboard boxes draw their border as an overlay over the content (`::after`), which ends the dark corner hairline. Popup column names are in the UI's type.
- **`CycleButton`** is every type button: click cycles, a 350 ms hold opens the flyout. `shot-graph --drag-hold <css> 0 0` then `--hover` a tile shows it; release can only be checked with a synthetic `pointerup` (`--eval`).

### SESSION DIGEST (2026-12-10: an audit of `4d5fb5511`, the outside audit; cloud session)
- **Answers put back:** RATE converges on Excel's tolerance again and accepts a root only where the value discounted to today is 0 too (the loose test took -100% for a root); basis truncates before it's checked (COUPNUM basis -0.25 is 38); the TEXTSPLIT card passes a delimiter list whole, as the formula does; TREND and GROWTH read their const flag after their arguments, so an argument's error answers first; a bond's NaN is blank and the discount functions refuse NaN.
- **Solver 0 or >=:** the review's 2.1 was wrong (the floor of 0 while unused is `42a6c3f64`'s design and test); used, an option now takes the higher of the two floors. The spec Neon rewrote says so.
- **Test trims reverted where they emptied a guard:** the spread-limit, perf, trap and time-zone tests run full size again (under 5 s together); Rust fuzz depth is back (2 s); CI walks every seed (`ALL_SEEDS`); a local run keeps the twelve.
- **The audit's other moved answers, settled (author: Excel where the runs show it, else my call):** DDB is back to Excel's form, its records as before (Excel's 2e-297 at 1e300). Kept: basis 1 as YEARFRAC's mean year (DISC's Excel records agree; a backlog line asks Excel about the rest), XIRR's text date as `#TYPE!` (parity for `#VALUE!`, as dates refuse text), date functions refusing a whole list with text (as they already refuse a list with numbers), Script's one-kind columns (a nested list now obeys it too), RRI refusing opposite signs, and RATE's real roots where Excel finds none.

### SESSION DIGEST (2026-12-10: every Excel answer accounted for; the function fixes it found; shape audit; cloud session)
- **What stands:** Excel's 65,474 answers are all explained in the records and the Excel Coverage cubes: same, deliberate (a leaf or spec section), bug (a backlog line) or gap. The rules live in `tree/specs/computation/function-records.md` § Explaining a difference (code: `scripts/function-records/explain.ts`, `compare.ts`); the cubes hold only results and pointers.
- **Fixed against Excel's answers** (each with a check in `formulaDivergence.test.ts`, `financeInvariants.test.ts`, `excelArityParity.test.ts`, `roundingParity.test.ts`, or the `excel_units` unit tests): ACCRINT's period-by-period algorithm with first_interest and calc_method; PRICE, YIELD and the odd-coupon functions take `basis` (ported from ExcelFinancialFunctions, Apache 2.0, every record matching); COUPDAYS basis 2 and COUPDAYSNC on 30/360; 30E/360 for basis 4; actual/actual securities; CONVERT takes Excel's whole unit table with prefixes (`excel_units.rs`); the t family's degrees of freedom and tail precision; CUMIPMT/CUMPRINC without cancellation; DDB's closed form; RATE never answers a non-root; the type tests answer for an error (`ISNUMBER(SEARCH(...))`); CHOOSE and IF with one selector return their branch whole; VALUE refuses a decimal comma; IPMT/PPMT/XNPV/PROB/RRI/regressions refuse meaningless inputs; text, date, rounding and hyperbolic edges (see the backlog line and the specs for each).
- **Cards follow their formulas:** the Accrued Interest card gained First interest date and From issue and calls ACCRINT; Bond Pricing gained Basis; Payment Breakdown, TEXTJOIN and the t family call their formulas; the Convert card's knot, calorie, kcal and psi now equal CONVERT's (guarded by `card_units_agree_with_excel_codes`).
- **Moves an author may want to look at:** `VALUE("1,5")` is now `#VALUE!` (was 15; Excel agrees), the type tests no longer propagate errors, the Convert card's calorie is Excel's 4.1868 J, DDB at period 0 refuses.
- **Second pass, the backlogged forms:** TEXTSPLIT, TEXTAFTER and TEXTBEFORE read a list of delimiters as alternatives, as Excel (`whole_positions`, `eval.rs`); TEXT's General fits 11 characters (`general_text`, `excel_format.rs`); TIMEVALUE reads `4 pm`, `4 : 35`, `24:00` and a 60th second; TEXTJOIN maps a list of ignore_empty flags; LINEST and LOGEST answer Excel's `[m, b]` row, take const and stats (the 5 × 2 grid), and are axis functions with `matrixArgs` (their answer is coefficients, never re-oriented as a column); FIXED and DOLLAR take Excel's 127 decimals and write 15 significant digits, then zeros, as TEXT does; 30/360 US on basis 0 is the reference's (`days360_us`); a logical in a date slot is `#TYPE!` as a number is, with an error elsewhere answering first. INDEX on a list and ISOMITTED are rulings, not gaps ([[D85]] columnsStayColumns; formula-language § Syntax and evaluation).
- **Shapes, checked against the specs:** a broadcast whose cells answer lists is one `#SHAPE!` (formula-language § Argument routing: output rank is the inputs'); TEXTJOIN takes lists, so a table of flags flattens (matrix containment); the TEXTSPLIT card's delimiter stays one text. The records' comparisons respect shape (`sameShape`, `explain.ts`).
- **One kind per list or matrix** (value-semantics § The kinds, the lattice's family × rank grid): an answer mixing numbers, text, logicals, dates or complex numbers is `#TYPE!` (`one_kind` in `date_values::call`, so formulas and cards alike); records of several kinds are a Frame's. A text list keys GROUPBY by its text (`"5"`, never 5). A logical in a date slot is `#VALUE!`, as the author's Excel refuses it (`toolpak_dates_refuse_logicals`).
- **Records are their cases:** a record file is one row per case, `group` a column only where a record has more than one group, so its Cube opens on the cases with nothing to drill through (function-records.md § What a record holds; `records.ts` reads rows as groups for the tools).
- **Excel Coverage marks:** `=` same as Excel, `≠` (dim ink) differs only on purpose, ⚠ with its count differs with no reason yet (only REGEXTEST today); a function without a record shows `≠` for a declared difference and opens its card, whose page says why (function-records.md § UI integration).
- **Verdicts say exactly how Solenoid stands:** same, extends (Solenoid goes past Excel: answers where Excel refuses or has nothing to give), a reason for a difference on purpose (blank, text, date, logical, type, error, shape, scope, convention; `purposeOf` reads it off the cited rule, and only these mark ≠ with bug and unexplained), untestable (Excel's engine can't run it, the workbook generator's reason quoted), bug, pending (Excel can run it but hasn't yet: none today), unexplained. "gap" is gone (function-records.md § Verdicts; `explainUnanswered`).
- **Settled on the author's word:** the type tests answer FALSE for an error and COUPDAYS follows Excel ("fix backlogged bugs"). 30E/360 counts days to the next coupon directly (the basis 4 quarterly case is 92 and 0, never −2). Script answers `#TYPE!` for a mixed list, table or Frame column; `#AMBIGUOUS!` is only a date that reads two ways. Open: the two regex forms the engine can't run (recursion, branch-reset groups), flagged in their records.

### SESSION DIGEST (2026-12-09: Solver bounds are limits, not reserved columns; service-territory trimmed)
- **Solver:** no Options column is read by its name. Min, Max, Whole and Min If Used are gone; an option's bounds are limits on Each option's Amount (at most, at least, exactly, and two new rules, `int` "integer" and `semi` "0 or at least"), turned into variable bounds by `option_bounds` in `solver.rs`, reported per option with blank Shadow Price. Spec: `tree/specs/computation/frame-analysis-verbs.md` § Solver; the rule for every card: `tree/specs/floors/node-classes.md` § Reading inputs. `solver.test.ts` holds that a column named Max or Whole bounds nothing on its own. The optimize seed's roast mix reads its Max column through a limit; the portfolio uses at most 1 and integer.
- **Column lists:** `useFeedShape` (`ColumnPickerField.tsx`) falls back to the columns of the table the last pass landed on the cable (a one-row `collectPreview`) when the static shape can't be told; a fresh Solver fed by a cross join listed only Amount until a limit made it solve. `RulesColumn` mutes the empty choice, sets it apart from the columns (an optgroup), and takes a `blankHint`.
- **Service-territory seed:** drive hours only (no severity, no dollars), no per-plan summary pivot or moved-sites why/hours chain; four groups; each site goes to one operator through a Boolean variable, Covers. Today 6111.6 h, optimized 4193.6 h, 99 of 250 sites move (OSRM drive times, 2026-12-14; it was 102 on straight miles × 1.25 at 50 mph): about 70 close-call crossovers plus 4 far "strays" per operator (`STRAYS_EACH`). Sites are listed by today's operator and the routes operator by operator, so both maps meet the operators in the same order and color them alike (US Map colors categories in first-seen order).
- **Constraints, Excel-style:** the popup is Excel Solver's constraint list and Add Constraint dialog in Solenoid's words (Measure, Of, Relation, Limit, For each, Where; `[none]`, `[all]` and `[<variable>]` bracketed as Behaviors); every constraint reads as one Excel-notation line in the variable's name (`solverConstraints.ts`, and `left_side` in `solver.rs` for the report), and Add/Save stays disabled until the draft is complete.
- **The variable:** the card's By changing… section, a Column (Fallback `Amount`) and its type (Number | Integer | Boolean, Boolean written TRUE/FALSE), replace the fixed Amount and the `int`/`bin` constraints; the goal formula reads the variable by its name (`total_<variable>`). `<`, `>`, `<>` hold only whole-number measures, exactly. The report's columns are Constraint, Value, Relation, Limit, Slack, Shadow Price, and messages say constraint, not limit. Spec: `tree/specs/computation/frame-analysis-verbs.md` § Solver. Open, the author's call: Excel's non-negative checkbox (the variable is still never below 0 unless a constraint says so), and the Measure choice words.
- **Open:** the Allocator, Shortest Path and Greedy Queue still read reserved column names (`docs/backlog.md`).

### SESSION DIGEST (2026-12-08: figure units, Histogram bin labels, nothing opens unseen, HTML Page windows; cloud session)
- **Units on figures:** Chart, Gauge, Boxplot and Histogram are `unitAware`; a unit value draws in its shown unit (`shown_number`, `list_unit` in `visual.rs`), never its SI base. Histogram bins carry `lo–hi` labels (`histogram_labels`, 3 significant figures, the unit once).
- **Layering:** the z-index ladder and the "nothing opens unseen" rule are in `tree/specs/canvas/layout-chrome.md`; `canvasCover.ts` + `revealCanvas()` close a covering overlay before a canvas tool opens, and the canvas keyboard (Delete included) stands down under a cover.
- **HTML Page windows (desktop):** `tree/specs/documents/dashboards-and-html-pages.md` § Page windows. The seal was checked in the real debug app with tauri-driver + WebKitWebDriver under Xvfb (`apt-get install webkit2gtk-driver`, `cargo install tauri-driver --version 2.2.0`): every app command, the fs/opener/event/window plugins, fetches, the app's storage, frames and navigation refused from a page script; web images load only with the network. The built app (`tauri build --no-bundle`) passed the same probe. On Windows the first preview hung the app (a blank page window that wouldn't close, graphs stuck loading): `page_window_open` was a synchronous command, which deadlocks WebView2 when it makes a window; the commands are `async` now. Open: the fix is checked on Linux only, Windows needs the author's retry.

### SESSION DIGEST (2026-12-04: Formula.js error attribution, Solver simplex/memo speedup, service-territory reach guard)
- **Formula.js error attribution:** replaced `Eval::fx_origin` with per-call naming through shared `name_fx` (`Eval::call`, `Eval::call_with` memo path, and `eval::named_call`). Switching `name_fx`'s pass-through check from `holds_error` to `holds_fx` stopped unrelated upstream `V::Err` values (another row in a broadcast list or an unselected branch in `SWITCH`) from stripping the function name. `NOT` handed text now says `"NOT needs TRUE, FALSE or a number, not text"` (matching `tree/specs/computation/formula-language.md` § A Formula.js error says why; `AND`/`OR`/`XOR` already use `refuses_text`).
- **Solver speed (`crates/solenoid-core/src/lp.rs`):** `solve_scaled` now reuses the root relaxation instead of solving it twice, borrows `lo`/`hi` without cloning constraints, skips dense allocations for finite upper bounds, uses a sparse non-zero pivot loop, and memoizes the 8 most recent exact bit-equal solves. `graphDeltaChain` on `service-territory` dropped from 41.6 s to 6.6 s.
- **Service-territory seed:** added `Sites outside reach` (`COUNT(today) - COUNT(best)`) and guarded `Drive hours a year, optimized` with `IF(uncovered > 0, NA(), SUM(hours))`, so lowering `reach` below 231.1 road miles surfaces uncovered sites and refuses to report inflated `$` / KPI savings; refroze `settle` and `annotations`.

### SESSION DIGEST (2026-12-03: service-territory seed rebuilt as an allocation decision)
- **What stands:** the seed answers "who should cover which site". In: Sites (location, Incidents per Yr, Severity, Current Operator) and Operators (home base, Capacity), plus road factor, speed, $/drive hour, a severity weight and a reach limit. Every site × operator pair is costed as round-trip drive hours a year; today's allocation is the pairs on Current Operator; Solver picks one operator a site, minimizing severity-weighted hours within each operator's capacity. Out: hours and $ saved (KPI), per-plan totals, each operator's load today vs optimized with an over-capacity flag, and the sites that change hands with hours saved and why. Edited by hand since 2026-12-14; each map shades each operator's territory (`region=Operator`) and draws a line from each site to its operator's base, so today's tangle and the optimized territories read side by side.
- **Removed:** the 50-run dispatch Monte Carlo (`sim-graph.mjs`), Plans A/B/C and the crossover/outlier labels; its four backlog lines went with it. What would reopen a simulation: a measure the expected-value model can't give (waits, backlog under bursty demand).

### SESSION DIGEST (2026-12-03: audit of the 2026-12-02/03 Antigravity and copy-sweep commits)
- **What stands after the audit:** the engine work (fill_grid prefix sums, lambda env pool, unit_dims additions, error-string sweep) checked out; fill_grid's naive-equivalence test and all conformance suites pass, and the refrozen fixtures moved only error text and new Chart Builder fields, no answers.
- **Fixed:** custom unit dims now lowercase one way everywhere (`lower_text(trim_space)`; `frame_verbs.rs`, `frames.rs` had their own); the lambda env pool reuses only an unshared map; Timeline's `endDate` keeps its whole last day; units the socket-label sweep dropped live in `socketDocs`; ~50 references stranded by the spec split retargeted; meaning drift and dropped author quotes in 30 leaves restored; copy claims the code contradicts (help, Shortest Path, Solver Limits, queue popups, health caveat) corrected.
- **Open for the author:** B15 and B18 drifted at ring B in the sweep (see the restoring commit); the desktop fs scope grew (backlog § Desktop fs scoped); `docs/out-of-scope.md` §14 was redrawn; DESIGN §7's slogan/teased-count rules and `docs/google-style/` were retired in `ae9e1d9`; the inbox triage `f00ea8a` moved 8 calls to the backlog (escape-in-long-text is back in the inbox). A Formula.js error now names its function and why (formula-language § A Formula.js error says why); the generic "The formula produced an error" is left only where an argument brought the error in.

### SESSION DIGEST (2026-12-03: Engine robustness, units & formatting, plugin updates, composite names, Recharts 3, Timeline card, site polish)
- **Engine & robustness**: `withImpliedRows` recurses into composite `init.internal`; `validateGraph` allows cycles inside simulation-mode composites; `loadDeploymentConfig` fetches root-relative `/solenoid.config.json` and is awaited in `startCore()`; `Eval::lambda_body` reuses cached parameter env maps (`CachedLamEnv`) and hoists `argv` in `ColumnSpec::Lambda`; `INTERPOLATE` `fill_grid` uses pre-sorted axes + 2D prefix sums (`O(1)` box count); standardized user-facing Rust error strings across `grid_filters.rs`, `excel_functions.rs`, `fns_lists.rs`, `fns_matrix.rs`, `frame_verbs.rs`, and node bodies.
- **Units & formatting + Chart axis format**: Frame column format popups now match Format Controller options (precision digits/mode, grouping, negative style, K/M/B scale, custom unit field, text styling); `CEILING.MATH`, `FLOOR.MATH`, `EVEN`, `ODD`, and `QUOTIENT` carry unit dimensions in `unit_dims.rs`; socket labels drop parenthesized units/hints (`astro.ts`, `visual.ts`, `tableLambda.ts`); charts inherit `axisFormat: "percent"` when all plotted numeric columns share `style: "percent"` with no unit override.
- **Solenoid Properties plugin**: registered app `TypeIcon` glyphs (`solenoid-number`, `solenoid-string`, `solenoid-date`, `solenoid-logical`, `solenoid-complex`), raised mobile chip tap target to 36px, and persisted Frame column units (`columnUnits` in `data.json`) read by Vault Folder and Import Obsidian Note.
- **Composite-scoped inner card names**: `nodeNameStore` scopes names per composite with local-first `byName(name, scope)`; `CompositeNode` saves `name` in `snapshotInternal()` and restores it on `hydrate()`.
- **Charts (Recharts 3 coverage) & Timeline card**: added 12 Recharts 3 Chart Builder options (`curve`, `connect_nulls`, `bar_radius`, `inner_radius`, `start_angle`, `end_angle`, `pad_angle`, `reversed`, `tick_angle`, `xscale`, `legend_pos`, `sync_id`), fixed multi-series Radar `ymin`/`ymax` auto-switching to `shared` scale, and added the `Timeline` card (`TimelineNode`) with a Day/Month/Quarter/Year drag strip emitting both a filtered `Frame` and a per-row logical `Mask` for `PIVOTBY`'s Filter input.
- **Site & landing pages**: single-row mobile header (`Open app` + compact GitHub icon), static hero fallback on phones, `Socket types` legend beside `Typed sockets`, both Windows and Linux downloads with version on `/download` (hidden on phones), and regenerated `prerender/*.html` + `prerender/fingerprint.txt`.

### SESSION DIGEST (2026-12-02: repo-wide audit, copy rewrite, spec/doc/DTE cleanup, and headless/desktop fixes)
- **Copy rewrite across public, plugin, help, catalog, packs, UI chrome, and seeds**:
  - Rewrote `README.md`, `PRODUCT.md`, all 5 marketing pages (`src/graph/landing/`), `siteMeta.ts`, `LandingScenes.tsx`, and regenerated `prerender/*.html` + `prerender/fingerprint.txt`.
  - Rewrote `obsidian-plugin/` copy (`manifest.json`, `WhatsNewPage.tsx`, `main.tsx`, `pluginNotes.ts`, `agentGuide.ts`) and all 5 in-app help pages (`src/graph/help/*.md`).
  - Rewrote all 12 node packs, `nodeCatalog.ts`, `nodeExcel.ts`, `OP_META`/`socketDocs` across node modules, `Settings.tsx`/`settingsStore.ts`, UI chrome (`CloseIcon`, Title Case button labels, em-dash removal), and seed prose (including regenerating `personal-finance.json` from `scripts/gen-personal-finance-seed.cjs`). Hardened `uiCopy.test.ts` British-spelling lint with `hypothesis`.
- **Docs, specs, and Ring C/D DTE leaves reconciled**:
  - Updated `DESIGN.md` (`sock-logical`, `{rounded.card}`, `nodeXWide` 340px + `US Map`/`Element`/`Edit Frame`), `CLAUDE.md`, `docs/socket-reference.md`, `docs/out-of-scope.md`, `docs/architecture.md`, `docs/glossary.md`, `docs/dte.md`, `docs/mental-model.md`, `docs/pack-architecture.md`, `docs/node-coverage.md`, and rewrote `docs/release-notes-1.7.md`.
  - Swept `tree/specs/` against `../tree/specs/floors/spec-prose.md` (unwrapped 15 hard-wrapped specs, removed second-person phrasing, fixed American spellings, aligned `Add Condition`/`Add Limit` labels, fixed its tag to `floors`).
  - Cleaned up 11 unratified Ring C/D leaves (`C10`, `C23`, `C102`, `C133`, `C134`, `C137`, `D96`, `D109`, `D110`, `D114`, `D115`); human-held, Ring A/B, and `inbox/` findings deferred to the author.
- **Desktop capabilities and headless runner fixed**:
  - `src-tauri/capabilities/default.json`: added missing FS scopes for Excel `.xlsx`/`.xlsm`, HTML Page (`.html`/`.htm`/`.css`/images/fonts), plan files (`.xml`/`.gan`/`.xer`), Write File Text (`.txt`/`.xml`/`.svg`), and Obsidian `.base`; pruned redundant `images` mkdir/exists entries.
  - `scripts/run-graph.ts`: aligned headless loader with `persistence.ts:rebuildGraph` (`forgetAllNodes`, `docMetaStore`, `restoreLiterals`, `nodeNameStore.claim`, `remapNodeRefs`, `frameFormats`, post-connection composite hydration, `FormatControllerNode.dockSelf`, `reconcileFcTypes`) and updated stale JS-oracle header comment.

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
- **The rest of the queue**: digests before 11-22 swept to the archive (their leftovers into the backlog); deferrals
  drop what has since been built (Assignment, Staffing, the Solver's blends, the parity checker as the function
  records); the v2.0 index says where bundles 23, 24 and 26 stand.
- **Every backlog line checked against the code** (four read-only passes): two landed and went (the SUMIFS card's
  blank tests, a weighted Shuffle/Sample), one duplicate merged (PRICE's `basis`), a dozen reworded where a file,
  count or behavior had moved. Each author-call item's quoted answer was re-run and still holds.
- **Controls write a filter's values in their column's format and unit** (author's ask): the row carries the column's
  `format` and `unit` and the panel writes options, range bounds and ends through `fmtCell`, as a table does
  ([[controls]] § Filters). A pick's options still read plainly: a wired list carries no column format.
  Then a date pick filtered to nothing, on Controls and Slicer alike (older than the format change, exposed by it):
  `slicer_picks` sent the pick to the filter as its text, which a Date column reads as typed date text. A pick now
  reaches the filter as itself; a range end left as shown no longer re-reads on blur. Pinned in `backendVerbCards.test.ts`.
- **`node-coverage.md` checked against the code**: the cards since 1.6.2 added; 37 drifted lines fixed (menu paths,
  op counts, edge answers). A checker's claim about HYPOTENUSE was wrong and is put back: verify a removal first.
- **Formats reach totals** (author's calls): money with no format groups its thousands (`$839,795.75`); Get Column
  hands its list the column's format, so a SUM of a dollar column reads as the column did. A column's *display* unit
  doesn't survive a transform, only a real unit does, which is why the dashboard seed's columns now carry USD as a unit.
  The dashboard seed lost two Format Controllers and its COUNT-indexed Expressions (TAKE −1, TAKE −2 into INDEX).
  Personal Finance then lost 12 of its 22: a unit picked on any card's column (a Local File's) is now that column's real
  unit, and SUMIFS hands on its Values column's format; the 10 left format a percent, finance results and Expressions.
  The seed comes from `scripts/gen-personal-finance-seed.cjs`; edit the generator, never the JSON.
- **The Format Controller grew on hover** (a regression since `LazySelect`'s floor became `--lazy-min`): fixed.
- **The dashboard seed reads as cards, not Expressions** (author: single-function Expressions are generally bad; an
  Expression earns its place compressing much graph into one fixed step): Share of target is Arithmetic ÷, Status a
  Comparison into IF, Latest month and Month before INDEX 2 and 1 of one TAKE of the last two months; Margin stays a
  formula. IF now reads its slots' kinds from its saved init (a text slot reloaded as a number).
- **A list's box is always its chip**, except an expanded Display's (author's call); a format no longer turns it to text.
- **Report, Dashboard and HTML Page keep units** (they were stripped at the input boundary, hidden by the FCs the seeds
  carried): a Dashboard box treats a number with a unit as a number, so it scales and counts up as one figure.
- **A collapsed KPI** is one line in its change's color with its arrow, a step larger, as wide as its text; Slider and
  World Clock's collapsed lines take their text's width too.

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
- **Both pages rebuilt twice**, as a Dashboard and as an HTML Page (temporary shot graphs, deleted 2026-12-02 at the
  author's word; what they taught is on the backlog's Dashboard lines). A pick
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
