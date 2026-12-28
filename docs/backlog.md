# Solenoid — Backlog

**Open items an agent can do, kept terse.** What waits on the author is in [`needs-author.md`](needs-author.md); the test
for which is which is in [the playbook](../playbook/README.md) § Where an item lands. When an item lands, delete its line: git history and the dev-notes digests are the
record. 1.6.2 shipped 2026-11-13; the next cut is proposed in [`1.7-plan.md`](1.7-plan.md). The structural arcs are
[`2.0-plan.md`](2.0-plan.md) and `v2.0/`; parked items with no plan, [`deferrals.md`](deferrals.md); ruled-out ideas,
[`out-of-scope.md`](out-of-scope.md); settled calls, the decision tree ([`dte.md`](dte.md)).

Sections run from what binds first (a leaf the code breaks, an open author call, a real risk) to the product areas,
then the platforms, then what only the author can do.

## Unsorted

An item nobody has placed yet. The `triage` chain empties this.

## Leaves the code breaks

Each line is a leaf whose rule the code doesn't keep yet. The leaf carries an `*Unenforced:*` bullet pointing here ([dte.md](dte.md) § Solenoid practice). Highest stakes first; delete a line when the code keeps the rule, and delete the leaf's bullet with it.

- [ ] **C3 brandGoldChrome** (the marketing pages wear gold and the Default palette): `.sol-landing` overrides only the four
  accent variables, so a visitor's own palette (a cream workbench, say) reaches the site's chrome, its socket colors and
  the scenes' node colors. Pin the Default palette on the marketing pages, chrome and scenes alike, without touching the
  palette the app saved. Open for the author: the site's light/dark toggle (`siteNav.tsx`) writes the app's own saved mode,
  so switching the site switches the app; the leaf says "the page's light / dark mode", so ask whether the site keeps its own.
- [ ] **C25 firstClassUnits** (a temperature difference stays a difference): subtracting two °C or °F readings, and a spread over readings (STDEV, GROUPBY's), should give Δ°C or Δ°F. Today it gives K, and converting that to °C shows −263.15 °C. Needs Δ°C and Δ°F units that convert by scale and add back to a reading.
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
- [ ] **C100 chartIsAValue** (a Display carries a chart's own controls): a Display carries every control that belongs to a rendered chart object (`../tree/specs/computation/chart-figures.md` § Display), but the 3-D Surface's rotate and Home buttons live only on `SurfaceNode.tsx`. Give the Display the same buttons for a surface chart, writing `yaw` and `pitch` back to the upstream Surface node the way `recordNav` steps the upstream Record node. Then delete the spec's exception sentence. Also check the chart popup and Report embeds for other in-figure controls they drop.
- [ ] **A live card that answers each run of a Composite:** today a card the runs ask different things gives an error
  (`../tree/specs/computation/live-connections.md` § One question per run). Settling each run's fetches before the next
  would answer them all, at one request a run.

## Needs the author's call

- [ ] **INT cuts the raw binary number** where TRUNC and the rounding functions read 15 digits (found 2026-12-22):
  `INT(123456789 - 0.0000004)` is 123456788 here, and 123456789 in Excel 2003 and 2007 by three users' reports
  (Google Groups, "INT defect", 2009). Excel's recorded answers hold no INT case that tells the two apart; try it in
  Excel, with MOD, which is built on INT.
- [ ] **Solver reads a blank in the goal column as 0** (found 2026-12-22): when minimizing cost, an option with no cost
  typed is free and wins. By [[D86]] blankRoles a number nobody gave should point at itself. Lean: an error naming the
  row, as Shortest Path gives for a blank cost.
- [ ] **A row whose value is blank vanishes from a one-series Line, Area, Column or Bar chart** (found 2026-12-22): March with no
  sale isn't on the axis at all, so February sits beside April, while the same table with a second series keeps it as a gap.
  Lean: keep the label and draw the gap. That moves saved charts, and the axis of a Line over months the most.
- [ ] **Assignment takes a number column first as a job, never as the names** (found 2026-12-22, as its spec says): a table
  whose first column is crew numbers 1, 2, 3 assigns people to "Crew". Options: a Names column setting, or leave it.
- [ ] **A Computed Column on Auto reads text as numbers when it looks numeric** (found 2026-12-16, store/stand IDs):
  `@Store` alone, a text column of `007`, `0420`, comes out a Number column, by the rule in
  `tree/specs/computation/computed-columns.md` (Auto infers from the cells' text, `infer_cells` in `nodes/list.rs`, as a
  typed-in table does). IDs, ZIP codes and part numbers lose their leading zeros unless the card's type is pinned to
  Text. The author's rule for sorting (2026-12-16) says what the app knows is text stays text: Auto would take a
  cell's kind first (text from a text column stays text) and read its look only where it has no kind. That moves the
  type of saved columns built from numeric-looking text, such as `TEXT(@Opening, "YYYY")`, which are Number today.
- [ ] **A PIVOTBY column named from a number with a unit drops the unit**: Temperature in °F as the column field sorts as numbers (80, 90, 100, as a number column should, unit or not; text labels sort as text) but names its columns `80`, `90`, `100`, not `80 °F`. Naming them with the unit changes saved pivots' column names, so a formula reading `[80]` would break. Found building the Heat Index poster (2026-12-16, `scripts/site-shots/posters/thermo.txt`).
Each was tried or reasoned through and either moves an answer a saved graph already gives or is a product call, so it
waits for the author's word however much it reads like a plain bug (CLAUDE.md § Reflexes).

### Where the code or a spec has moved past a leaf (found 2026-12-02, checking every spec against the tree)
The specs now describe what the code does; each line asks whether the leaf changes (an exception, a rewrite) or the
code does. Biggest first.
- [ ] **[[D114]] dateIsAKind vs dates held as serials.** A Frame's date column holds numbers and its tag says they are
  dates (`tree/specs/computation/frame-model.md` § The Frame value); a display still decides a number is a date by its socket
  (`nodeOutputElemFamily`, `dateFormatDisplay`, `valueDisplayFormat.ts`, called by CableInspector, PinLayer and
  GroupNode); a lookup on a Date column reads plain digits as a date (`lookup_needle`, against [[D123]] typedCriteria
  too); Schedule's plan cells take a serial or text as a date. `tree/specs/values/socket-lattice.md` req. 7, `tree/specs/values/format-model.md` and
  `tree/specs/floors/components.md` still say so. The leaf is ahead of the code.
- [ ] **[[C24]] arraySemantics vs the quiet readings.** AND, OR and XOR over a list skip blanks in a formula where the
  Boolean Op card reads them as unknown (`tree/specs/computation/formula-language.md` cites C24 as sanctioning the split; C24 says the split
  never follows the surface). Blanks read as 0 in NPV, SERIESSUM, IRR, MIRR, XIRR, CONVOLVE and SPECTRUM (sound for
  cash flows, but C24 names Fill as its only exception). STDEV of one value is `#DIV/0!` in a formula and blank in
  GROUPBY. Errors and text a display drops: a Chart's top-level error draws nothing, Surface swallows `#SHAPE!`,
  Proportion and Sankey read null as 0, the bordered grid fill turns an error cell into a filled number, Categorize
  skips an error item, a malformed web reply reads as empty.
- [ ] **[[B16]] oneFormulaSurface and [[A5]] excelParity vs the blocklist.** `tree/specs/computation/formula-language.md` refuses LET, the
  A forms (AVERAGEA, MINA, MAXA), SUMIF, the D* database family and CEILING.PRECISE / FLOOR.PRECISE, which current
  Excel hasn't replaced; the leaves allow refusing only the replaced, deprecated and grid-only. Widen the leaves to
  "superseded by composition or by the typed model", or bring the functions back.
- [ ] **[[C80]] blankArgIsExcelBlank vs the card's Fallback.** Where Excel's empty value would error, a formula's empty
  slot reads the card's Fallback (`CARD_FALLBACK_SLOT`, `tree/specs/values/input-roles.md`, ruled 2026-11-06). C80 says every slot reads
  Excel's own value; extend it.
- [ ] **[[C25]] firstClassUnits: two currencies combine in a formula SUM** (`tree/specs/values/unit-flow.md`: codes drop at a function
  call) where the cards refuse it, against C17 shareImpl too. Not yet confirmed in the engine; a `#UNIT!` there would
  move a saved answer.
- [ ] **[[C70]] oneScheduleRule vs the Schedule card**: per-task ALAP and Elapsed columns, an Actual start that pins,
  and card-wide Mode, Critical and Progress switches, where the leaf says four columns and no modes or switches.
- [ ] **[[B18]] safeToShare vs a deployment's allowlist**: hosts in `solenoid.config.json` let Web Source, Import HTML
  and Import XML fetch with no prompt in any document (`tree/specs/computation/live-connections.md`); B18 says "Reopen if: never". Needs a
  ratified exception or the allowlist goes.
- [ ] **[[C23]] calcModes lacks the Delayed Pass exception** (`tree/specs/computation/compute-pass.md` names it and what would remove it); and
  [[C130]] rustCore says only the UI stays TypeScript, where [[E18]] portWhenWorthIt keeps layout, vault and YAML code
  there.
- [ ] **[[C59]] byteStringOrder**: interface lists (menus, the Navigator, the popup's column sort) keep a locale order,
  an exception written only in `tree/specs/computation/frame-verbs.md`; and Vault Folder orders its rows, which are data, by `localeCompare`.
- [ ] **Notes and Reports**: a Note's bare `{{ name }}` prints a list or frame as data, not as the canvas shows it
  ([[C68]] knapIsTheDocumentSyntax); Escape in a Note or Report body does nothing yet; whether it saves
  and leaves, an exception to [[B19]] spreadsheetHabits, is the inbox item `escape-in-long-text`; a Note pin reads unreadable text as blank and "yes" as FALSE
  ([[C58]] tableInputRawText, [[B28]] wysiwygValues), as TaskNotes blanks an impossible date.
- [ ] **Smaller ones**: [[D96]] emptySlotShowsItsValue has an unrecorded exception (a formula's variables read 0 when
  empty); an Alert's boolean mode fires only on exactly 1 where [[C133]] logicalIsZeroOrOne reads any nonzero number
  as TRUE; a composite's hidden ports compute from a default no one can see ([[C28]] literalsIffEditable); motion
  graphics rebuild cards in three.js ([[B3]] sameNodeEverywhere has no exception); a chart option the build doesn't
  know is ignored, where [[B12]] noForwardCompat voids the stated reason; TREND and GROWTH's omitted-X defaults have no
  socket ([[D73]] nodeCoversFormula); [[C114]] cardsView's reopen condition fired (authored card layouts); [[C136]]
  typesKnownAfterCalc against today's Auto ruling for a computed column; [[D99]] rustIsSpec's MUST names Excel's
  documented examples where `tree/specs/computation/function-records.md` takes only Excel's computed answers; [[D115]] datesArePoints still
  says `#TYPE!` where its child [[E20]] pointError answers `#POINT!`.
- [ ] **Rules living only in spec prose that may want leaves**: one name per node on every surface (`tree/specs/canvas/add-menu.md`,
  credited to B16), a name in capitals is a function you can type (`tree/specs/computation/formula-language.md`), text is always well-formed
  with a lone surrogate read as U+FFFD (`tree/specs/computation/rust-core.md`), and a pie draws one series (`tree/specs/computation/chart-figures.md`).
- [ ] **[[B15]] leanCore and [[B18]] safeToShare, reworded by the 2026-12-02 copy sweep** (`d15cd46b3`). The next day's audit
  found their meaning had drifted and restored 30 leaves, but left these two because they sit at ring B. Read each
  beside its version before that commit and say which wording stands.

### Formulas and values
- [ ] **The author's lean for the walk below (2026-11-04):** the formula surface reads a blank one way, functions and operators alike (today a blank answers blank, [[C24]] arraySemantics; Excel's 0 or "" is the inbox item operators-read-blank-as-zero); a card differs only in its defaults and placeholders ([[formula-language#Scalar operators]]).
- [ ] **The kinds of "nothing" under C134**, walked in `p7-walk.md`: the empty field and empty slot are built; empty text `""` is ruled (the same as typing nothing), with its card side next; a blank on a cable, a formula variable left empty (`x`) and NaN are still to walk. NaN is common, not rare: "a" typed in a number column is NaN with its raw text kept ([[C58]] tableInputRawText); probe that path, not just a bare NaN. Today a bare NaN is `#DOMAIN!` in SUM/AVERAGE/MAX and `2 + x`, but COUNT counts it and AND reads it FALSE.
- [ ] **Card vs formula on a cabled blank, `""` and NaN** (must align, C17): Boolean Op reads a cabled blank Kleene-style (`AND(TRUE, blank)` blank on the card, TRUE in the formula; NOR the other way) and NaN as blank; `""` on a typed port that doesn't pass text to its body is still the port's `#TYPE!` (the cards that answer text as their formula, Aggregate, Rank & Percentile and Boolean Op, read it as a blank since 2026-11-06); COUNT with an error in the list answers the error on the card, skips it in the formula; Rank & Percentile called directly skips logicals.
- [ ] **Get Column read as Text reads the auto-typed number, not the source text** (the author's call): a CSV column of ZIP codes (`02134`) imports as a number and its `raw` keeps `"02134"`, but read as Text gives `"2134"`, and so does Add Column as Text over it. Reading `raw` when the frame still carries it would give `02134` back. Today's way through is a Frame Input with the column set to Text (it keeps the cell text), or a Computed Column `TEXT(@zip, "00000")` when the width is known.
- [ ] A refused date call answers one `#TYPE!` where a broadcast once answered one per item; decide whether the refusal should broadcast.
- [ ] **SUMX2MY2, SUMX2PY2, SUMXMY2** still skip a pair holding text, which [[D109]] aggregatesRefuseText leaves undecided for them (WAVG, WVAR and WSTDEV skip it on purpose). The author's call: `#VALUE!` as SUMPRODUCT, or skip as the weighted family.
- [ ] **`INDEX(m, 0, c)` gives a list where Excel gives a column** ([[A5]] excelParity, [[D85]] columnsStayColumns; the author's call, held 2026-11-09): with `m = [[3,1,2],[9,8,7]]`, `m / INDEX(m, 0, 1)` pairs the column's cells with the table's columns where Excel divides each row by its first value. Tried and put back the same day; what it showed: in a formula a column answer agrees with `CHOOSECOLS(m, 2)` and `TAKE(m,,1)`, which already answer one-column tables, and XLOOKUP, XMATCH, SUMPRODUCT, FILTER and SUM read it unchanged. On the card it splits things: a Table's column would be a column while a Frame's column from the same card, and Get Column's, stay lists, and a card column added to a List in an Expression becomes a grid (3 by 3) where today it pairs item by item. So the question is whether the card follows the formula here or keeps answering lists.
- [ ] **Card-to-formula checks skip every `parity: false` row; they shouldn't** (author 2026-11-05: we own the whole formula surface, so `parity` is an Excel note only). `cardFormulaTwins.test.ts` and `emptyFieldKinds.test.ts` gate on `eq.parity`. Waiting on the author's pick of how to take it. Done on the way (2026-11-05 parity audit): the harness sets Distributions' INV forms and reads a card's own input order; the REPLACE, REPT, Date Add (EDATE), Roman, Bessel and Coupon cards answer as their formulas, and COUPDAYS shares the coupon kernel. Still to compare: the harness can't read IM Unpack, LINEST, LOGEST (several outputs), Forecast's GROWTH socket order, FILTER, SORTBY, MAP, GROUPBY, FORECAST.ETS.CONFINT, RANDBETWEEN, Cast's TEXT. Still real: DOLLARDE/FR, BINOM.DIST.RANGE, CHISQ.TEST and ISPMT blank where the formula errors; ACCRINT and PRICEDISC codes; CEILING and FLOOR lenient on a mismatched sign or zero significance. The empty fields follow the author's rule (2026-11-06, [[input-roles#Placeholders]]): a card's Fallback is what the formula's empty slot reads, and a Fallback where Excel's empty value means something is set wrong (it becomes that value). The parity functions are done but XIRR and XNPV's dates (`EMPTY_PENDING`, `emptyFieldKinds.test.ts`: the card reads empty dates as a periodic schedule, a behavior with no formula slot yet); the `parity: false` ones (ACCRINT's rate and par, DATE's year, PRICE and YIELD, the rest the gate hides) are the ongoing walk once the gate goes.
- [ ] **A fraction in a whole-number input answers two ways** (found 2026-12-28 by the `docs` chain, after `ea626781`):
  [[error-values]] says it is `#VALUE!` in a function Excel doesn't have, as Inventory Simulator's stock check and ROT90
  answer. MEANSMOOTH, MEDIANSMOOTH and SAVGOL answer `#DOMAIN!`, as [[shared-kernels]] says of them, and
  `RUNNING("sum", list, 1.5)` rounds the window to 2, where [[formula-functions]] says `#DOMAIN!`. Move the four to
  `#VALUE!`, or narrow the rule.
- [ ] **Text-reading calls the no-text-guessing sweep left for the author** ([[C10]] socketLattice): NAND, NOR and XNOR answer #TYPE! for text where AND, OR, XOR and NOT answer #VALUE! ([[D110]] logicRefusesText): one error for the family? And `COALESCE(list, "n/a")` drops a text (or logical) fallback, as `../tree/specs/computation/formula-functions.md` § Lists (COALESCE and FILLVALUE) says ("other fallbacks are ignored"); a silent drop reads as a bug, so confirm it's wanted.
- [ ] **Dates through the function classes** (`date_values.rs` `class_of`): PADLEFT/PADRIGHT and CONTAINS are classed Text, so a date list pads as text and CONTAINS matches a date against its display text; SETEQUAL/SETSUBSET/SETSUPERSET/SETDISJOINT have no class and refuse dates; Builds/Reads take a date where they read a number (`EDATE(d, DATE(1900,1,1))` adds 2 months, XNPV's values); XLOOKUP's numeric not-found re-stamps as a date (30-Dec-1899); DIFF and RUNNING have no class; Group Lists keys by `value_text` (times in one minute meet). Left for the formula test set.
- [ ] **A date matches its serial in Counts/Returns** (XMATCH, ISIN, COUNTIF, XLOOKUP unwrap every argument): `tree/specs/values/value-semantics.md` says a date never keys as its serial, the Counts bullet says dates read as their days. Pick one.
- [ ] **`&` drops a time's seconds** (`date_text` is `DD-MMM-YYYY HH:mm`), so `"<="&@t` misses the row's own timestamp; ISNUMBER(date) is FALSE while TYPE(date) is 1.
- [ ] **A computed column keeps a date only through some forms** (computed-columns: "anything else stays a number"): `@d + 1.5` and an IF chaining a date column read as dates; `MAX(@a,@b)`, `IF(c,@a,0)`, IFERROR, CHOOSE, IFS, `LET(x,@a,x+1)` and `DATE()+@a` read as numbers. Proposal: MIN/MAX/IFERROR/CHOOSE/IFS over all-date value arguments, LET passing a date, and DATE() read as dates.
- [ ] **GROUPBY lists its groups in first-seen order** (the verb, the card and the formula, `tree/specs/computation/frame-verbs.md` § groupBy),
  where Excel's GROUPBY sorts by its row fields ascending unless told otherwise; it isn't listed in
  `tree/specs/computation/excel-divergences.md`. Found building a sales board: Region, Month groups came out South/June first, and a line per
  region zigzagged until a Sort by Month went after it. Either sort by default as Excel does, or list the divergence.
- [ ] **Untyped list output wired into a typed table input** (`tree/specs/values/socket-lattice.md`): an untyped list output (before upstream wiring gives it a type) connects to Frame and untyped table inputs, but is refused by typed table inputs (e.g. a number table), even though untyped scalar and combo outputs connect and check types at runtime. Choice: allow the connection with runtime type checking to match other wildcards, or keep it refused and document why.

### Tables, notes and cubes
- [ ] **Moving data at setup** (author 2026-12-22: "the bare minimum", for picking apart and recombining data while a graph
  is set up; the grid is never to be a primary surface). Copying an object and pasting a block into a grid
  ([[table-popup#Pasting a block]]) landed. Proposed next: **cells copied from a spreadsheet, pasted on the canvas,** make a
  Frame Input, or a List Input for one column. The canvas reads only its own in-memory clipboard today (`copyPaste.ts`), so
  the newer of the two copies has to win. No copying out of a grid, ranges, fill handle or cut-and-move.
- [ ] **A typed list with a space before a quoted item splits it** (2026-12-22): `"a, b", "c, d"` reads as `a, b`, `"c`, `d"`,
  since a quote opens an item only right after the comma. Reading past the space is what everyone means, but it moves an
  answer a saved graph gives.
- [ ] **A pivot's blank column item heads its column `null`** (a pivot whose column field has blanks: `js_string` of a null key in `col_header`, `frame_verbs.rs`); Excel heads it `(blank)`, as the Pivot view's labels already read. Renaming moves the output's column names, which a saved graph reads, so it waits (2026-11-11).
- [ ] **A flat Cube has no way to become a Frame** (found 2026-11-10 building the Tasks and tables from notes example; the author's call, it touches [[C10]] socketLattice): a note's list of records (`q3` in the sample vault's Q3 review) unnests to a Cube whose columns are all plain, and Append, Join's partner side and the other Frame-only inputs refuse it, in the editor at the cable and in the engine with "the input isn't a frame". The only cards that take it down to a Frame today are the ones that also aggregate (GROUPBY, PIVOTBY, Cube Rollup). C10 says a smaller shape takes a node that picks what to keep, and no node does that here. Options: Unnest answers a Frame whenever what it leaves is flat (its output is already `trueany`, and a nested Frame already flattens to one); or Columns set to Keep answers a Frame when every kept column is flat.
- [ ] **Should a Cube allow an untyped column at all?** (the author's call, held 2026-12-22 to investigate: "maybe the problem is more at the root of allowing an untyped column in the first place"): a Cube Input column with no picked type keeps its cells as received and takes an inferred type as a display hint only ([[frame-model#The Cube value]]). A plain column holding `1` and `"x"` settles on text while its cells stay as they came, where a list doing the same is `#TYPE!`; a list in a note's properties settles on text too (`listType`, `noteFrontmatter.ts`). Hand-built Cubes carry no column types either.
- [ ] **A note's own `date` property never reaches Vault Folder's Cube** (found 2026-11-09 writing `tree/specs/integrations/vault-read.md`; the author's call, since it moves an answer): a frontmatter key named like a file column (`date`, `name`, `path`, `folder`, `ext`, `size`, `created`, `modified`, `links`, `embeds`) is skipped with no notice, and the file column keeps its own value. So a note with `date: 2026-03-04` shows a blank `date` unless its file name spells one, and `created: 2024-01-01` is lost to the file system's time. `date` and `created` are common Obsidian properties. Options: the property wins over the file column when present; or the property fills the file column only where it is blank; or the property lands in a second column (`date (property)`). Also `created` and `modified` read as UTC where TaskNotes' dates read as the local wall clock ([[C44]] dateSerials).
- [ ] **PIVOTBY on Cube list and grid cells** (`tree/specs/computation/frame-verbs.md`): PIVOTBY currently refuses list cells. Choice: pool list-cell items into each group (e.g. `[1,2]` and `[3,4,5]` average to 3, not 2.75) and expose each column of a grid cell as a field, vs averaging per row or continuing to refuse list cells.
- [ ] **Write Properties auto-links plain text matching a note name** (`src/graph/frontmatterPatch.ts`): writing `"Kitchen remodel"` turns into `[[Kitchen remodel]]` whenever a note of that name happens to exist, so the same write behaves differently depending on vault state. Choice: write plain text verbatim and only emit links when the cell already carries brackets, or keep auto-linking.

### Cards, seeds and simulations
- [ ] **Cards that still read columns by a reserved name** (found 2026-12-09; the author: reserving column names is "a
  bad bad horrible antipattern", `tree/specs/floors/node-classes.md` § Reading inputs): the Allocator finds its weight
  column by the names weight, weights or value and its range by min and max, falling back to the first number columns
  (`decision.rs`, `allocate_frame`); Shortest Path's Links and Greedy Queue's transitions require columns named From and
  To (`solver.rs` `shortest_path`, `queue.rs`). Each should name these columns in fields on the card, as the Solver now
  does with its limits.
- [ ] **`validate-graph` passes a Frame Filter test the engine doesn't know** (found 2026-12-03 rebuilding the
  service-territory seed): `condConfig={"0":{"op":"le"}}` validates OK, then every card downstream answers `#ERROR!`
  "unknown name \"le\"" (the name is `lte`). `src/graph/graphValidate.ts` checks no `condConfig` op against the core's
  list; it should refuse it with the nearest name, as it does an unknown setting value.
- [ ] **Monte Carlo mode for a composite whose randomness is inside it** (`runMonteCarlo`, `composite.ts`): the mode draws
  only inputs marked uncertain and, with none, runs one pass, so a simulation with RAND() inside has to use Data Table
  over a Run index instead. A proposal: with no uncertain input, run its samples anyway when the inside draws
  (a volatile card), each draw seeding RAND from the mode's seed so a run repeats. It changes what that mode answers.
- [ ] **Staffing's In Time column could read On Time**, to match its On-time share socket. A column rename moves what a
  saved graph's downstream cards read.
- [ ] **Wrap as Composite over cards a path leaves and comes back to makes a loop**: in the Fluids example, wrapping `ValueInput_3`, `Expression_4`, `Expression_5`, `Expression_1` and `Expression_2` leaves `Expression_3` outside between them, so the new card both feeds it and is fed by it and everything downstream reads `#CIRC!` (found by `graphEditReach.test.ts`). `tree/specs/computation/composite-nodes.md` § Make a composite from a selection says nothing of it. Refuse with a notice naming the card between, take the cards between in, or leave it.
- [ ] **A/B Test takes a fraction as a count without a word** (a rate wired into Conversions computes; the math is valid, so left as it is 2026-11-12).
- [ ] **Schedule tasks depending on an inactive task** (`tree/specs/computation/schedule-and-gantt.md`): toggling a task's Active off makes dependent tasks fail the whole Schedule with `"which is not a task"`. Choice: drop links to inactive tasks and annotate affected rows (for what-if toggling), drop silently, or keep the error.

### Canvas, tooling and process
- [ ] **Two locked groups that overlap stay overlapped, silently** ([[group-expand-push#LayoutFx]] leaves them alone), and a layout action can make it (a locked group expanding onto another, Tidy inside one widening it onto a locked neighbour). Keep it silent; have `separateAll` return the leftover fixed pairs and raise an alert naming both; or clamp a locked group's growth into another locked box (an exception under D63).
- [ ] **An imported note edited in Obsidian shows no staleness until Refresh** (Import Obsidian Note; the vault watcher was dropped, and Vault Folder now checks on window focus, [[vault-read#Coming back to the app]]): the same mtime check, a "file changed" badge from the existing `stat`, or keep manual refresh and say so on the card.
- [ ] **Nothing lists what a chart renderer reads**, so an option a renderer reads but the builder doesn't offer goes unnoticed (Merge Plots over XY reading `opts.alpha` was the one found, fixed 2026-10-05). A per-op `RENDERER_READS` table beside the targets, with `reads ⊆ keys` tested. Tried 2026-11-21 by reading every renderer against `CHART_BUILDER_TARGETS`, with no code changed. Column, Bar, Line, Area, Pie, Radar, Radial, Funnel, Scatter, XY Line and Bubble, in one series and in several, read only the options they offer. The gaps: **Merge Plots over category plots** offers aspect, yscale, xmin, xmax and maxgap, which only its XY form (`XYView`) reads, so on a category overlay (`OverlayView`) they are silently ignored (choice: keep them and document the data-dependent exception, or split Merge Plots into category and XY targets). And a TS-only table would be incomplete, because the core reads options too: XY Line's `marker` (`marker_for` in `visual.rs`), and Merge Plots copies each XY source's markersize, linewidth, alpha and marker onto its series (`merge_xy`). The table needs a core half, or each op's reads have to be declared once and checked on both sides. Not yet read: the heatmap, calendar heatmap, contour, surface and quiver views. The other direction, an offered option that nothing reads, is tested for the Recharts figures (`chartOptionsRead.test.ts`).
- [ ] **Ghost cables across reload and value passing** (`tree/specs/canvas/react-flow-surface-contract.md` § Ghost cables): ghost state is currently view-only, so a reload turns every ghost solid, and type-change ghosts still feed mismatched values downstream. Choice: persist dashed ghost state and let only splice ghosts pass values (type-change ghosts stay silent until accepted), or keep current behavior.
- [ ] **Copy/paste card side-table parity** (`tree/specs/documents/save-format.md` § Capturing a node's `init`): pasting a composite preserves inner cards' pins, comments, and standoffs, while pasting top-level cards carries only `frameFormats`. Choice: carry pins, comments, and standoffs for both, carry comments and standoffs only (not pins), or drop all three for both.
- [ ] **About 30 of 41 seeds have no value pinned** (`seedsCompute.test.ts` fails only on an unexpected error cell; 11 per-seed suites pin about 180 values): a golden snapshot per seed, regenerated on purpose, or pins on the showcase seeds only.
- [ ] **`linux_webview.rs` turns off `AsyncOverflowScrolling` by name**: a renamed identifier in a WebKitGTK update fails silently. Log when no identifier matched, and set `bundle.linux.deb.depends: ["libwebkit2gtk-4.1-0 (>= 2.42)"]`.
- [ ] **No written recovery for a failed release build**: a flaky run is "Re-run failed jobs" on the tag's run; a code fix is delete the tag, fix on develop, merge, re-tag. Write it beside the release paragraph in CLAUDE.md.
- [ ] **`--mix-ink` (55%, the color's share toward `--text`) for header labels on the new OKLCH header bands** (author 2026-12-15: "let me live with it for a bit"). Tried 2026-12-15 against every Default slot's header band: dark has room (62% keeps every label at 4.9:1 or better, vermilion lowest; 70% at 4.5:1), light doesn't (55% is already 3.2 to 4.2:1, lime lowest; 62% drops lime to 2.75:1). The proposal was 62% in dark, 55% in light, one number per theme like `TINT`.
- [ ] **On a phone (needs the rig's mobile emulation):** the table popup footer's touch targets, and the keyboard covering the Save row.

## Risks: security and robustness

- [ ] **An offline page window can give itself the network** (static review 2026-12-10, unchecked on a running build; `src-tauri/src/page_window.rs`): `serve()` takes the CSP from the request's own query (`wants_net`), and `is_entry()` compares scheme, host, port and path but not the query, so a script in a window opened without the network can `location.href = "/page.html?net=1"`, be let through, get an `https:` CSP, and on load be pushed the graph's values again: the seal's network gate is open to the page it seals. Fix: keep each window's `net` in `Pages` beside its payload, keyed by window label, and have `serve()` read it from there instead of the URL; set it in `open()` before re-navigating. A query check in `is_entry()` alone would also refuse `open()`'s own re-navigation when the grant changes (`nav_home` is captured once).
- [ ] **Desktop fs scoped to picked folders** (security review 2026-10-24; the rest of F1 landed 2026-11-06): the fs scope still reaches every non-hidden `$HOME/**/*.json|csv|md|yaml`, and since 2026-12-02 (`f040f94`) also reads and writes `*.html|htm|css|svg|xml|txt|base` and reads `*.xlsx|xlsm`, images and fonts anywhere under `$HOME`, so this grew rather than shrank; grant the data, Documents and vault folders and dialog-picked files at runtime instead (persisted across launches), with each write path (a document's `images/`) inside a grant. `opener:allow-open-path` stays unscoped; `openLocalPath` asks before a program or a shared document's link.
- [ ] **Workbooks, what the reader still trusts** (`tree/specs/computation/live-connections.md` § Excel workbooks, Limits): nothing caps what a workbook's zip inflates to (its shared strings), and calamine panics on a workbook whose sheet relationships point outside `xl/`, which resets the engine. Web Source answers blank with the card's status in error for a workbook it can't read, where Local File answers the error itself; every Web Source failure does, so it is one call for the card.
- [ ] **A JS card's answer that throws while the core reads it hangs the fetch** (found 2026-11-04, after 1.6): a list with a throwing index getter, or one deep enough to overflow the JS stack, unwinds through wasm frames (`js_sys::Array::get` doesn't catch), so the fetch never settles and the error is unhandled; the RefCell flags it held stay set. No card makes one today (Script results are coerced; Note and Report bodies are app code). The fix reads a card's answer through calls that catch, or converts a JS card's answer in JavaScript before it crosses.

## Dashboard

- [ ] **Two boxes of one name in a board's saved text** give the raw "input with key" error on load (found 2026-12-22; the app itself can't make one). Wants the validator's message.
- [ ] **Does Slicer hide a pick its data lost?** Controls did until 2026-12-22 and Slicer matches the same way; not checked.
- [ ] **Arranging, what is left** (author 2026-12-01: "fine for now"). Snapped boxes show nothing at rest; a mark on a
  shared edge would say which neighbors move together. The board-edge band (14 px into each item of the board) wins over
  a stack drop aimed at a box's bottom edge in that item. A slow height drag on snapped boxes flashed its handle; the
  fix (no hover lighting mid-drag, smooth per-frame edge scrolling) is unconfirmed with a real mouse.
- [ ] **A chart box's settings gear opens a Chart Builder with no sockets.** Author's design: with a real Chart Builder wired into the chart's Options, the gear edits that builder and locks every slot wired into it; with nothing wired, the gear writes the options straight into the chart's Options field; Dashboards take exceptions to graph rules for this. Found so far: the builder's rows (`ChartBuilderNode.tsx`, `BuilderRows`, `InlineInputs`) edit the node's own literals and already show a wired slot as `↩ Source`, so rendering a real builder's rows in a panel locks for free; outside a canvas a socket is a plain dot (`useFlowSocket` is null), hideable by CSS. A standalone builder needs a commit seam, since every row ends in `processGraph(node.id)` on a node no graph holds: a context `InlineInputs`, `TogglePicks` and `SelectPickRow` read, defaulting to today's call. Its options text comes from the core (`chart_builder`, `nodes/visual.rs`: `k=v` joined by `;`, `xlim=lo,hi` for the axis bounds, no escaping, so a `;` in a title would split it), and the parse back into fields must keep pairs the builder has no field for. Open: what the gear does when Options is wired from something that is not a Chart Builder (read-only, most likely).
- [ ] **Found rebuilding a Development Costs board** (2026-12-01, a temporary rebuild since deleted: Controls,
  KPIs, By month, By phase, a stacked bar and a Top N table, from 480 stand-in transactions). What it took that it
  shouldn't have:
  - A KPI wears its value's unit now (`$13,637,312.17` from a dollar column), but a Millions scale is still a Format
    Controller per tile. A board or a Controls-style shared format would save five cards on a five-tile row.
  - UNIQUE over Get Column's list dedupes nothing unless By Columns is on ([[D85]] columnsStayColumns: a list is one
    row), so counting distinct IDs the obvious way answers the row count. The card now says `one row; repeats kept`
    when that happens; whether a list should dedupe its items by rows is the author's call (D85 is contested).
  - PIVOTBY's per-row total is a separate Row Totals output named `Grand Total`, joined back by hand to sort a project by
    its net. The obvious alternative, a computed `@[Dev. cost] + @[Land/LLR]`, now answers `#REF!` naming the column
    when a filter has removed Land/LLR, rather than a quiet Dev, but still needs the column to be there.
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
- [ ] **A 100% stacked Area with negative values** draws its shares over the signed sum, so a band can pass 100% (found
  2026-12-22). Stacked bars by share of the absolute sum is one answer; refusing the mix is the other.
- [ ] **Chart axis labels print raw numbers** (found building the pack posters, 2026-12-16): a log axis reads `100000000` where 10⁸ or 100M would, and a Line chart over a numeric x (the Spectrum's frequencies) labels each tick with its float, `1.953125`, `23.4375`. Both read through `axisTick` and the category path in `chartRender.tsx`.
- [ ] **A Spectrum (FFT) table charts its phase as noise**: its `[frequency, magnitude, phase]` rows have no headers (by spec, `tree/specs/computation/shared-kernels.md`), so a Chart reads `Col1`–`Col3` and plots phase beside magnitude; the poster graph names `x=Col1;y=Col2` by hand (`scripts/site-shots/posters/signals.txt`).
- [ ] **A Bar gauge with a negative Max reads like a number line**: Max on the left, 0 on the right, the fill growing leftward from 0 (today Max -50 reads "0 … -50"). A Max of exactly 0 draws an empty track.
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

- [ ] **A Computed Column inferred as Number keeps its text cells** (found 2026-12-16): on Auto, a column of `"007"`,
  `"0420"` is typed Number while its cells stay the strings (`computed_column_type` types the column; `settled_cells`
  leaves the values as they are). The table formats them as numbers, `7` and `420`, and the footer's Sum is 0, since
  it skips text: a mislabel, not a conversion. A Number column should hold numbers (converted, or `#VALUE!` where a
  cell can't be), or stay Text.
### Pivot (`tree/specs/computation/frame-verbs.md` § pivot)
- [ ] **Conditional formatting, what is left** (author 2026-11-11: one layer every Frame and List view hooks into): the color scale and data bars landed 2026-12-01 as a number column's Mark (Tint, Bar), saved with the column's format and drawn by one component (`NumberMarkCell`) in the card grid, a Dashboard table, the popup's grid and the Pivot view, totals out of the range ([[format-model#The control truth table]]). Left: the Cards view and a List's popup, rules driven by a graph value (a logical column tinting its rows), and icon sets.
- [ ] **Date filters on a pivot field, what is left**: Before, After and Between on a date field, and relative ones (This Month, Year to Date), which recalculate as days pass and so stay opt-in by [[C44]] dateSerials: the author's call. The year › month › day checklist landed 2026-11-11 (`PivotFilterList.tsx`).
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
- [ ] **Custom subtotal functions**: a field's subtotals with a function other than its cells' (Excel's Field Settings ▸ Custom subtotals). Totals today re-aggregate the source with the value's own function.

### The popup
- [ ] **A blank Frame's CSV view starts empty, and its header line looks like one** (author 2026-10-29): today it opens with an empty header line, so pasting `name,age` and rows makes `name,age` the first data row under blank names. Start empty, so a paste's first line becomes the column names, with a test of pasting into a blank Frame. In the CSV editor, set the first line apart as the header (a slightly darker band or similar, per DESIGN.md), so it's clear which line names the columns. Frames only: a table (matrix) has no header row.
- [ ] **Cards view previews nested cells** (asked 2026-10-05): a cell holding a list, table or Cube shows its first few names, a tiny table or a count ("12 orders") beside the chip. The layout is a design call, and Cards' row layout rules need writing first.
- [ ] **The editing footer's Insert and Delete menus are pills**, matching the toggles beside them; Cancel and Save keep their dialog-button style.
- [ ] **The formula highlighter paints a called λ socket (`λ1(`) as an unknown function** (`identClass`,
  formulaSyntax.ts). No surface shows it today (the popup's formula field is a plain input); fix it the day a
  highlighted editor edits a Frame Input column formula.
- [ ] **Pivot view follow-ups** ([[table-popup#The Pivot view]], built 2026-10-20): fold column items as rows fold; sort an
  axis from its header (Configure Fields holds the sort today); Excel's "Merge and center cells with labels";
  drill-through from a value cell (Details lists a leaf's rows; a cell's rows also split by its column item), and
  Details on a subtotal or the grand total.
- [ ] **Cube Input λ inputs** for Fx columns, as Frame Input has (`lambdaKeys`); today a name that is no column is `#REF!`.

## Formulas and functions

- [ ] **Basis 1 for the one-period security functions, to settle with Excel** (2026-12-10): ACCRINTM, INTRATE, RECEIVED, YIELDDISC, DISC and PRICEDISC now take actual/actual's year as YEARFRAC does, the mean of the years spanned (`actual_year_days`). DISC's Excel records bear it out (365.25 over 2026-05-28 → 2033-05-29); no record tells it from the old year-from-settlement rule for the others. Put a case across a 29 February inside one year (2027-06-01 → 2028-05-01: 365.5 against 366) for each in the next round trip.
- [ ] **A hint for a formula shaped like a date** (found 2026-11-04): `IF(TRUE, 01-Feb-1992)` is `01 − Feb − 1992`, `Feb` a variable socket read as 0, so -1991. Never guessed as a date ([[C10]] socketLattice), and no date literal syntax (no spreadsheet has one; the author 2026-11-05): when a formula has a number-month-number shape, the card says "for a date, write DATE(1992, 2, 1)".
- [ ] **Array literals** (`{1, 2, 3}`, Excel's) don't parse in a formula, so a list argument's empty slot can't fall back to a typed list (`p7-walk.md` § Open).
- [ ] **Text leftovers after [[D109]] aggregatesRefuseText / [[D110]] logicRefusesText:** a Frame's `min`/`max` over a text column answer first/last text where the formula is `#TYPE!` (keep the feature?); Pivot `percentof` skips text; Frame `count` counts text (COUNTA's meaning); Group Lists skips error cells; Mode, Trim Mean, Rank, Percent Rank and Correl may skip text in formulas but error on cards (unchecked; PTP, IQR, MAD, SEM, CV and RMS joined D109 on 2026-11-06); MODE.SNGL undecided (equality, not arithmetic).
- [ ] **Functions short of Excel's signature** (the parity check, `excelArityParity.test.ts`, lists each with its reason):
  GROUPBY's five trailing options; MAP past three arrays; LINEST and LOGEST over a table of Xs (one X only).
  The reference (`tests/graph/fixtures/excelArity.ts`) covers the registered Excel names that declare an arity. PRICE,
  YIELD and the odd-coupon functions take `basis` since 2026-12-10, checked against Excel's answers in the function
  records.
- [ ] **A list read as a column** (the author, 2026-09-26): if TAKE/DROP ever need to count a list's items as rows,
  that is a toggle on the card plus a formula argument, never an exception in [[D85]] columnsStayColumns.
- [ ] **Cards that lack their formula's options** ([[D73]] nodeCoversFormula): WORKDAY and NETWORKDAYS take a weekend pattern like "0000011", CONCAT rows take a list, TEXTJOIN gets more than one text row, TEXTSPLIT's delimiter takes one text where the formula takes a set of them. FILTER's include mask and if_empty, and XLOOKUP over plain lists are already on another card (Frame Filter, Frame from Lists); point to it from the card's description.
- [ ] **Merges under [[B11]] maximalMerge**: REDUCE with SCAN; Append with Bind Columns; FIXED with DOLLAR (DOLLAR adds the currency sign); Web Source, Import HTML and Import XML as one fetcher with a format choice. Group Lists stays, as the quick one-dimensional version of the Frame GROUPBY card. Formula names and answers stay; old saves break (pre-alpha).
- [ ] **More 2-D from numpy / scipy / MATLAB** (rounds one and two landed 2026-11-05: Smooth, Convolve, Integrate, DIFF with ∇², Find Peaks and RANDARRAY Grid modes, INTERPOLATE's Points, the Connected Regions card; hole filling is INTERPOLATE's Grid mode): GRIDDATA's `linear` method (a Delaunay triangulation, a library is fine), FFT2 (waits on complex values). A smooth 2-D density (`kde2d`) is already Histogram 2-D into Smooth's Gaussian.
- [ ] **EWMA as a Smooth op** ([[B11]] maximalMerge): both smooth a series, so they belong on one card, but EWMA is core and Smooth sits in the Signals & Grids pack (off by default); the merge needs the author to pick the home.
- [ ] **A check for [[D73]] nodeCoversFormula**: a card marked `parity: false` skips every card-to-formula test, so nothing notices a card missing one of its formula's arguments (RANDARRAY's columns went unnoticed until 2026-11-05). `rolesFrom` maps only settings, so it can't tell; each card would declare the socket or field that covers each argument, and a test would fail a gap that isn't written into its Excel note.
- [ ] **Finish the settings sweep** ([[D86]] blankRoles): the inputs `docs/settings-audit.md` § Not swept yet lists (column choices on table cards, an as-of Join's tolerance, the Slider's bounds) get their roles the way the swept ones did.
- [ ] **Equation answers any type, and solver cards show only the solved output**: an unwired variable's output retypes to fit its answer, so `x^2 + 1 = 0` gives a complex answer instead of `#SOLVE!` (complex, text, date or logical). The Equation card then shows an output box only for the unwired variable (asked for 2026-10-07).
- [ ] A case setting on the cards and functions that order text (sorts, `<`/`>`), case-insensitive as Excel's when on; [[C59]] byteStringOrder stays the default and text against a number stays `#TYPE!` (author 2026-11-01).
- [ ] What's left is wording: comments that still describe a body by the JavaScript it once copied (`V8's Math.hypot`, `JS undefined`, `JS a > b`) and `truthy`'s name for the logical reading of a number. No answer changes; the coercions, number readers, regex, TEXT, zones and card truthiness went 2026-11-01 and 02.

### Dates ([[D114]] dateIsAKind; `tree/specs/values/date-values.md`)
- [ ] **Probe a first-time-empty answer for its type** (parked; reopen if wildcards staying untyped until a result arrives feels bad): when an output that has never carried a value answers empty, run the card once on one sample value per wired input's family and type the socket from that, in place of the source's declared type ([[socket-lattice#Requirements]]).
- [ ] REDUCE/SCAN over dates need a date start (the default 0 is a mix); consider a blank start that takes the first item.

## Units and formatting

- [ ] **Units in column headers are invisible** (author 2026-10-29): a number column named `Price (USD)` becomes `Price` tagged USD (`parseColumnUnitFromHeader`, `unitColumn.ts`; `../tree/specs/computation/frame-model.md` § Units and formats), but nothing in the UI says so. Find every path that reads a header this way (`buildFrame`, Build Frame, `addColumn`, CSV and pasted headers?), then decide whether it stays and, if so, how the user learns it: a hint in the column-name field, the Reference docs, or a notice when a header turns into a unit.
- [ ] **Cards that strip units** ([[C25]] firstClassUnits): 45 of about 340 card classes are `unitAware` (the money finance cards joined under [[C25]] firstClassUnits); the rest read the numbers their inputs show and answer plain numbers, the boundary's fallback. Each family is owed carrying, as its formula functions do; do them family by family, a unit test per card.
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
- [ ] **The body as data, what's left** (built 2026-11-10 as Vault Folder's Tasks, Tables, Fields and Backlinks boxes; `tree/specs/integrations/vault-read.md` § The body as data): the boxes are off by default so no saved graph's Cube changed, and whether Tasks should be on for a new card is the author's call; Import Obsidian Note gives one note's tasks and tables as outputs whenever the note has them (its inline fields are not read yet); Write to Obsidian's Tasks target ticks an item back by its `path`, `line` and `done` (built 2026-11-10), on Run only, and Edit Frame is where a person ticks them by hand first (built 2026-11-10, `tree/specs/computation/edit-frame.md`); writing a completion date beside the mark is not built (the author's call: should a tick write the Tasks plugin's `✅ YYYY-MM-DD`?), nor an example graph chaining Vault Folder, Edit Frame and the Tasks write; a task's own extra inline fields (`[effort:: 3]`) stay in its text.
- [ ] **`whatsnew` video (plugin 0.1.5, approved 2026-09-28) to `assets/video/`** on the author's word: re-render with
  `DEMO_FPS=60`, recording `wn-cards` in its own run after the rest (`demo-video` skill).
- [ ] **Knap notes on show:** a `knap: true` note in the demo vault and on the `/obsidian` page, once the plugin
  release carrying it is in the community store (the demo vault installs from there).
- [ ] **Knap for dynamic write paths / content** (author, parked): use Knap to template a Write to
  Obsidian `path` or the written body from wired values — the successor to the removed `{{date}}`
  grammar, now that `path` is a plain wireable string.
- [ ] **Write mega-merge, phase 2** (author 2026-09-10, maximalMerge): the vault half LANDED
  2026-09-11 — Write Properties folded into Write to Obsidian (Auto / Note / Properties target).
  Remaining: fold **Write File** (disk CSV/JSON/MD) and **Write Tasks** (API) into the same sink as
  further targets. Original note: Write File + Write to Obsidian as
  ONE sink with a target selector (file / vault), formats as arguments (CSV, JSON, Markdown),
  and the merge-to-folder behavior (`ec715ed` built it on Write File: a document input, one
  `.md` per page into the path as a folder, a frame under MD as a pipe table; backed out
  pending the merge). Write Tasks / Write Properties are candidates for the same card.
- [ ] **File the Knap upstream PRs** (`knap-upstream.md`, re-verified on 0.6.0): the typed-value
  bug first (its two remaining repros, `slice` singletons and `set`), then whitespace control,
  filters in comparisons, the `sort` parameter; the API asks as issues. Retire the noted
  workarounds as each lands.

## Gantt, Schedule and the cards hidden until their review (author 2026-11-04)

Choice Ladder, Gantt (card and Chart Builder target), Schedule and Earned Value are out of the menus ([[add-menu]]):
`hidden: true` in `nodeCatalog.ts` and `nodes/chartOptions.ts`, the `choice-ladder` and `product-launch-gantt` seeds
hidden. Saved documents still load them, and `whats-new` and `kitchen-remodel-tasknotes` still show Gantt and
Schedule. Each comes back once its review is done.

- [ ] **Author review of Gantt and Schedule** (cards, the Chart Builder target and
  `../tree/specs/computation/schedule-and-gantt.md`), alongside the two Schedule lines below; then unhide
  them and the `product-launch-gantt` seed.
- [ ] **A Duration in days or weeks counts working days and weeks**: `2 day` converts through hours to 48 h today, which an 8-hour calendar spreads over 6 working days. After, `2 day` is 2 working days and `1 week` is 5.
- [ ] **A bad Schedule row errors only that row**, as `../tree/specs/computation/schedule-and-gantt.md` says: today one bad Duration or unreadable date makes every output `#VALUE!`.
- [ ] **Project-exported goldens** (author): export MSPDI from a Project trial / 2024 for the two
  seeds' plans and drop them in `crates/solenoid-schedule/tests/corpus/` as `project-*.mspdi.xml`; the parity test
  picks them up; name any disagreement in `divergences.json`. Until then the corpus is authored.
- [ ] **Author review of Earned Value** (card and spec); then unhide it.
- [ ] **Author review of the Choice Ladder** (author 2026-10-29): it was built with little author attention and needs a pass through its node, figure and spec (the ladder figure bullets in `../tree/specs/computation/chart-figures.md`, and `../tree/specs/computation/frame-analysis-verbs.md` § Choice Ladder) to sort out what stays. The spec prose there hasn't had the readability pass ([[spec-prose]]). Open idea from the inbox: an option that earns back a rough cost (political capital) could enable options that need it, so order in time matters; wait until a real plan needs it.

## Sources

- [ ] **A whole folder as one table, what's left** ([[B11]] maximalMerge, built 2026-11-09 as a pattern in Local File's name): untested in a desktop build (the folder walk runs on Tauri's `readDir` there); the desktop file dialog can't pick a pattern, only the `All matching` field types one; a folder of JSON files isn't read (CSV, Parquet and Excel files are).
- [ ] **Many things through one transform** (author 2026-11-09: a gap in Power Query and a milder one in LAMBDAs; each file of a folder trimmed before the files are stacked; it must read on the canvas as many in, many out; no widening of every socket to take Cubes). Found the same day: a Composite in By-Row mode already runs its inside once per item of a list of Frames and answers the list of results (probed: two files in, a Head that skips a row inside, two trimmed files out). It runs live or on Solve by its toggle since 2026-11-09 (the author: "By Row works… needs a toggle for live/on refresh and that gets us 95% of the way there for now"). The folder case runs end to end: Local File's `files` output gives a row per file, a live By-Row Composite transforms each and answers a Cube with a table per row, typed as one, and Unnest stacks it (`localFolder.test.ts`). The card says how many passes it ran. Still open, the author's call on the look: a ribbon into the card or the card drawn as a stack would say many in, many out at a glance, but a stack needs a shadow or a second outline, which `DESIGN.md` § Elevation (flat at rest) rules out as it stands; and a pager inside the drill-in for which item is shown; and inside, the row has to be unnested by hand before the first transform. The author's calls: a Composite mode or a region on the canvas, live or held, and whether the bundle is a Cube with a column of tables or a kind of its own.
- [ ] **CSV import, the full pass** (author 2026-11-06: production use leans on CSV, so value handling inside is finished first and import is then patched to match it). Since 2026-11-06 a number or date column keeps its stray cells as NaN with their text (`infer_text_column`, [[frame-model#Type inference]]), a stopgap: NaN is `#DOMAIN!` in SUM, so one `N/A` still breaks a column's total until the NaN walk (§ Value handling) decides how a NaN reads.
- [ ] **Widget nodes Tier 2 (`archive/16-widget-nodes.md`):** Air Quality/Pollen preset of Weather, Ticking Now timer.
- [ ] **Try a desktop Web Source on an `.xlsx` address** (the `binary` `net_fetch`, `src-tauri/src/net.rs`): it
  compiles and passes the shell's lints and tests in CI (Rust supply chain, 2026-11-12), but no one has run it.

## Cards, packs and seeds

- [ ] **ODE Integrate solves one equation, not a system** (2026-12-16): `y0` is a number and the lambda must return one (a `VSTACK` of three is `#SHAPE!`: "Expected a single value, got 3"; `{…}` literals aren't formula syntax), so the textbook systems (Lorenz, predator–prey, a pendulum as two first-order equations) can't be integrated; scipy's `solve_ivp`, which the card names, takes a vector. The Lorenz attractor would be the Scientific pack's poster.
- [ ] **The engineering packs' standard charts aren't cards** (author 2026-12-16, "probably actual gaps in the app"): the Moody chart took a Reynolds-number table, eight Computed Columns of `COLEBROOK` and a log-log XY chart (`scripts/site-shots/posters/fluids.txt`). A Fluids card that draws it for a pipe (its Re and ε/D marked) is the obvious one; the same question stands for the other packs' textbook figures (a psychrometric chart for Thermo, a Bode plot for Electricity).
- [ ] **Tests the 2026-12-16 review asked for and that weren't written**: `ControlsNode.pairedOutput` (`control.ts`); `lp::dive` and `WORK_BUDGET` reaching `Outcome::Unfinished` and the stopped-search gap status (needs a MIP big enough to stop, cheaply); CountUp over plain numbers, annotated cells, km and °C, which needs its counting pulled out of `DashboardOverlay.tsx` into a pure function first (vitest runs in node, no component renders).
- [ ] **The plugin's breakdown bars in the app** (author 2026-09-29, queued as its own task): the Decision Matrix
  Bases View's Rankings view draws each option as a bar split into each criterion's signed contribution, with
  penalties hatched left of zero and a legend (`src/rankings-view.ts` and `styles.css` there). Bring that visual
  to the Decision Matrix node's card or popup, under [[B17]] typedValueModel and DESIGN.md; ask which dev
  environment verifies it before starting.
- [ ] **Probability pack, next cards** (`../tree/specs/computation/probability-pack.md`): a Sample Size card (visitors needed per version to detect a given lift, the two overlapping curves shaded for the error rates) to plan what A/B Test then reads, and a Regression Playground (a fit over Point Plotter data with each point's pull on the line). Each draws its distribution like the three already there.
- [ ] **Cards that only call a function:** Ordinal Suffix (Common Excel Timesavers) is a locked Expression whose whole formula is `ORDINAL(n)`, and Spell Number's ordinal mode is the direct card for the same answer. Drop Ordinal Suffix from the pack and its example, then empty the list in `packSeeds.test.ts`.
- [ ] **Inventory pack, left out for now** (`../tree/specs/computation/inventory-pack.md`): several warehouses feeding each other, and a Solver example where items share one budget or shelf.
- [ ] **Custom pack format and loading**: write down the file format of a custom pack and load the folder Settings already shows, so a pack saved there shows its cards in the Add menu. Waits on file access.
- [ ] **Solver balancing wastes below the peak** (offered 2026-12-14, author: not now). Minimax gives no credit under the peak: the service seed balanced by Operator cut the busiest from 738 to 680 drive hours but raised the total 36% (4,193.6 → 5,691.9; OP-07 97 → 577). Two pieces: list each group's total in Constraints (the rows balancing already adds, hidden today), and a second pass holding the peak and minimizing the goal's total.
- [ ] **Optimize run mode for composites**, like Excel's Solver over arbitrary cards: the inputs that make a result as large or small as possible within constraints. Since 2026-11-18 the Solver card covers most of it on one card (author: "most of that on a single card vs composite"): a goal formula of each option's amount or of the plan's totals, solved by separable pieces or a trust-region search ([[frame-analysis-verbs#Solver]]). What's left for a composite mode: a goal computed by a chain of cards no one formula can say, and limits that are themselves computed. `search` in `nodes/solver.rs` is the engine it would reuse.
- [ ] **Earth's radius is a number in two presets** (`es-haversine`, `es-horizon`): Physics Constant has no Earth
  radius op, so these two keep their digits where every other preset cables a constant in
  (`pack-architecture.md` § Physical constants). Add the op (with Earth's mass and standard gravity's neighbors) or
  decide geodesy constants are a separate card.
- [ ] **Bring the Unit Flow example back**: restore or rebuild it from `../backups/unit-flow.seed.json` and `../backups/unitFlowSeed.test.ts` (outside the repo) with Value Inputs; the test pinned unit-flow's captioned behaviors A to J.
- [ ] **A Python option for the Script card?** (open question for the author, 2026-10-31; [[script-sandbox]]): JavaScript stays the default (no download, runs natively in the browser's sandboxed worker, and the Rust port gives no reason to change it). Python through Pyodide would suit spreadsheet and data users who know Python better than JS, at the cost of a large download loaded only when used, a slow first start and slower runs; as an option on the card or a pack, never a replacement. An embedded language (Rhai, Lua) would be sandboxed by construction but almost nobody knows one. A foreign document's scripts wait for a Run press whatever the language (`../tree/specs/computation/script-sandbox.md` § A document someone else wrote).

### The `deny (src-tauri)` check is red (needs the author's call)
- [ ] **RUSTSEC-2026-0724 in `zbus` 5.19** (published 2026-12-27; Linux desktop build only: a stray message can cut the app off from D-Bus). Fixed in 6.0, which `tauri-plugin-opener` 2.7.3 and `tauri-plugin-single-instance` 2.5.5 don't allow yet. Either wait for them, or ignore this one in `deny.toml` with a date to look again.

### Worldbuilding (2026-12-27, from the agents that built it and a look at each surface)

- [ ] **The vault loop on the author's own machine**: written and read back in a real Obsidian on Linux through the video rig's file bridge (2026-12-27); not yet in the desktop app with its own file access, nor Open Note and New Note pressed there.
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
- [ ] **A collapsed card's input pill lists every cable on hover**, not just the first (after the Obsidian work; needs a design). The same note floats a Conduit that bundles into a Cube.
- [ ] **The app's own tooltip** in place of the 600-odd system ones (`title=`): on the Linux desktop app they're huge and instant, since WebKitGTK hands them to the system. Not urgent.
- [ ] **Softer canvas dots on the Linux desktop app**: WebKitGTK draws the tiny background circles with harsher edges than Chrome. Give that engine its own dot color or size, the way its zoom fixes are already set.
- [ ] **Custom logomarks on desktop** (author 2026-11-01): let a desktop user replace each of the app's logomarks (the wordmark, the mark in the menu bar and top bar, the app-menu trigger, the help dialogs' and the site nav's marks; `TopBar.tsx`, `MenuBar.tsx`, `HelpDialogs.tsx`, `siteNav.tsx`) with their own SVG of exactly the same size, refused when its box differs. Desktop only (it reads a local file); kept per install, with a way back to the default.
- [ ] **Sideways phone: verify on the S25+ (2026-10-04, untestable headless):** the scale watchdog against the right-side
  cut-off, the fullscreen chrome zoom and its 18px corner inset ([[layout-chrome#Phones in landscape]]). Open asks: refit the
  camera on rotate; a service worker if Android Chrome still won't offer Install; the six-rung mark for the desktop icon.
  Also on the phone: a pinch whose leftover finger lifts on a card no longer selects it (fixed by reading, untested headless).

### Workspace tree (`v2.0/26-navigator-tree.md`, [[C132]] workspaceTree)
- [ ] Desktop: the tree lists the library, so a file put in the Documents folder by hand doesn't show until it is opened ([[D103]] folderOnDisk). Renames, moves and changes made outside the app are on disk since 2026-12-22.
- [ ] Pages and page folders as rows once bundle 20's model lands; drop outline rows on a page row; This page search scope; drop the `?navpreview=1` mock (`workspacePreview.ts`).
- [ ] Row status beyond unsaved: a Problems count (needs problems kept per document).
- [ ] Drag on touch (long-press to lift); today touch moves through Move to….

## Performance

### The table popup
- [ ] **Popup resize feels laggy again in real Chrome (author 2026-11-02)**, noticed after the zoom control landed; headless Chromium shows no difference between `99bdfcb9` (the resize fix) and `36819d3f` (zoom) and can't measure it (its steps are ~60 ms software paint). Leads, each tried once in headless and inside the noise there: the `.table-popup` size container costs a second style pass per step (~6 ms per step without it, ~12 with); replacing it with width flags set on the card helped only when nothing read the card's width per step (no ResizeObserver, no `clientWidth` in a layout effect; the grip's `size.w` works); `useHeaderHeightVar` rewrites `--header-h` every step (guard it to changes); the auto-growing column-name textareas against plain inputs; reverting the zoom control's body wrapper. Needs a measurement in the author's Chrome (Performance panel, a 366×41 frame) before any of these lands.
- [ ] **Popup zoom control (author 2026-11-02), pulled for now**: a − 100% + control in the Table, Cube and Chart popups' header that applies CSS `zoom` to everything under it, one shared setting (`popupZoom`, 70% to 200%). It landed as `36819d3f` and was reverted while the resize lag above is open, since the author noticed the lag after it; reverting that commit's revert restores it whole.
- [ ] **Table popup filter** formats every row per keystroke (`TablePopup.tsx` `matchedOrder`; the rows it keeps are windowed since 2026-12-14); a memo needs every display dep (format controls, Source toggle, column types, computed values) or it filters stale text.

### Canvas frame cost (found 2026-10-08)
- [ ] **A zoom step re-records every card on screen** (zoom snaps to 0.1, so each notch that crosses a step is one full repaint): personal-finance at 0.2, about 20 ms paint and 40 ms main per step in dev, 7 ms main at zoom 1. Priced by knockout, no card style dominates (shadow, filter, radius, text, opacity, clips, cables each within noise); the dot grid is about half the step's raster in headless CPU raster only; hidden group members cost about 1 ms of layout; keeping the pan layer through the zoom saved nothing. What's left scales with elements per card (about 3,000 on screen). The minimap re-lays out a rect per card whenever its viewBox follows the camera.
- [ ] **Layerize runs every pan frame** (~1.5 ms on personal-finance at zoom 0.1, more in dev): Chrome takes no direct-transform fast path for a style-driven transform; RF writes the viewport transform as inline style.
- [ ] **Cable beads on a canvas overlay (low priority, author 2026-11-03).** Every bead frame makes Blink rebuild and layerize the whole page's paint (personal-finance idle, beads on: ~826 ms/s main, ~1.6 s/s raster; `scripts/cable-flow-probe.mjs`). Plan: one canvas above the graph draws the beads, with card rects and socket glyphs cut out so beads still pass under them; prototype and measure before building. Needs a spec entry first (a new canvas layer), and care for isolate dimming, collapsed-group ribbons, the selected cable's lift, HTML-in-Canvas mode and the phone's GPU texture budget. A 30fps shared clock (~25% main, ~half raster, beads step ~1px) was offered as a stopgap and declined.
- [ ] **Unmeasured on the author's XPS 15 (UHD 630) and in WebKitGTK**: the pan layer is Chromium-only, so the Linux desktop build pans as before.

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
- [ ] **Upstream the interim patches** (`crates/vendor/interim/PATCHES.md`, 11 of them): file each as a pull request on conradludgate/interim, the three bug fixes (1, 8, 10) first; drop each from the list as it lands, and once all have and a release carries them, depend on the release and delete the vendored copy.
- [ ] **Relative dates, left over from the move to interim:** "next friday" reads as the Friday of next week (interim's UK dialect, as chrono did); the US reading would make it the coming one, the author's call (`Dialect::Uk` in `relative_date.rs`). Still unread: "end of month", "next quarter", "tuesday next week", "in 3 business days".
- [ ] Regex recursion (`(?R)`, `(?1)`, `(?&name)`) and branch-reset groups (`(?|…)`): Excel runs both (author's Excel 2026-11-01), fancy-regex has neither, so they are `#VALUE!` naming the feature (`excel_regex.rs` `pcre2_lower`). Needs a PCRE2 engine in the wasm or a rewrite (a branch reset renumbers each alternative's groups onto one set, which `Found` would map back).
- [ ] **chrono-node in Rust, as its own repository** (author 2026-11-01, the author sets it up): seed it from `relative_date.rs` and `fixtures/core/relative-dates.json.gz` as they stood before `relative_date.rs` moved to interim (git history), the fixture as its conformance suite. Solenoid moves to it only if it reads better than the patched interim.
- [ ] **Type Check's ISNULL duplicates its ISBLANK** since ISBLANK tests per cell (2026-11-02); the author kept ISNULL for now. Dropping it breaks saves that use `isnull` ([[B7]] preAlphaBreakFreely) and renames the error table's "detect missing" (`tree/specs/values/error-values.md`).
- [ ] **Function records for every family** ([[function-records]], `tree/specs/computation/function-records.md`): Text is organized (records, ledger, grid, workbook); the ten other families are drafts (`harvest.json` lists each one's undecided mentions, held-back cases and functions without a baseline). Excel has answered 65,474 cases (rounds 1 to 5, `fixtures/functions/excel/functions*.xlsx`, 2026-12-10), and every one is accounted for (2026-12-10): 60,645 the same as Solenoid's; 4,037 different on purpose, each verdict naming its reason (1,352 blank, 1,155 text, 918 date, 307 scope, 87 convention, 69 logical, 54 error, 48 shape, 47 type) and citing the leaf or spec section that decides it (§ Explaining a difference); 355 extending Excel (Solenoid answers where Excel has none to give), 435 Excel's engine can't test (the REGEX functions this Excel lacks, cases too large or recalculating, each saying why), and 2 bugs citing their backlog line (regex recursion and branch-reset groups); none unexplained. 406 are left out of the workbooks, each with its reason in the generator's report. Open: the drafts' families; a new superset case (Solenoid answers, Excel refuses) is reviewed before the superset rule counts it.
- [ ] **Excel Coverage tells reasons, not case counts** (author 2026-12-10): a case count measures how hard the grid probed a function, not how it behaves, so a function's tooltip should name which reasons apply, once each in plain words ("Differs from Excel on purpose: a blank stays blank · text isn't read as a number"; "Goes beyond Excel: answers some inputs Excel refuses"; "Excel can't test: cases too large for Excel to finish"), with the cube keeping every case. The legend keeps counting functions, perhaps adding "N go beyond Excel" (functions with an `extends` case); ⚠ keeps its count, which is actionable. `functionRecordTooltip` (`functionRecords.ts`) and the legend in `ExcelCoverage.tsx`.
- [ ] **Honest ways to read closer to Excel, from the records** (2026-12-10): run the 388 REGEX cases in a current Excel 365, which has the functions the workbook round's Excel lacked (they're `untestable` only for that version; it also settles REGEXTEST's 2 bugs); wildcard matching in XLOOKUP and XMATCH (match_mode 2; 3 cases) through the criteria functions' `wildcard_tokens`; send the 30 "too large" cases at sizes just past Excel's own limits, where Excel refuses at once instead of hanging. The author's call against the ruling that refuses binary search (formula-functions.md § XLOOKUP and XMATCH): Excel's ±2 is a speed hint that answers as a full scan does on sorted data and is undefined on unsorted data, so accepting it and scanning anyway would match 169 of Excel's 208 recorded binary-mode answers (the other 39 are approximate matches over mixed kinds) without building a binary search.
- [ ] **Formal proofs for small kernels with Anneal** (google/anneal, read 2026-12-10; alpha, "a useful oracle for program bugginess" but not yet for correctness): Lean 4 specs and proofs checked against the Rust, `cargo anneal verify` printing what's proven and what's assumed. Its main target, `unsafe`, doesn't apply (every crate is `#![forbid(unsafe_code)]`); its other use, proving a function right for every input, does. Not for the formula core at large (hand-written proofs out of line, rebroken by every body change; the conformance suite covers that ground far cheaper). Worth trying on a small, stable kernel whose silent bug would poison many answers: the date affine math first (`date_serial.rs`, serial ↔ civil date across 01-Jan-0001 onward, without Excel's fictitious 29-Feb-1900; `tree/specs/values/date-values.md`), then unit conversion and rounding. An experiment for `bleeding-edge` once Anneal leaves alpha (author agreed 2026-12-10), and behind the outside references: the author would rather the project be proven by others' answers (Excel's own outputs, the function workbooks' round trip, reference calendars) than by proofs it writes for itself, since a Lean spec is still Solenoid's own claim.
- [ ] **A function's setting values have no declaration**, so the records' `mode` groups (ROMAN's forms 0 to 4, a regex case flag) can't be generated; the grid's probes cover part of it. A card's settings have one since 2026-11-09 (`src/graph/settingChoices.json`, read off the classes' types), which the records could read for a function its card covers.
- [ ] **What a function does with a unit is unstated** for most functions (unit-flow.md's "any other function" row): each record's unit probes extend Excel (Excel can't hold a unit), answered by unit-flow's general rule until a function's own rule says more.
- [ ] **The function-wide notes beside a record** (argument roles, date class, unit class, the family lists naming it) aren't rendered yet; the Cube popup shows the record alone.
- [ ] **Name the behind-the-scenes processes** in `docs/glossary.md`, as LayoutFx and VaultBridge are: the Pass (one recalculation), the Dimension Pass, the Rebuild, the Error Guard, and candidates such as the Reader and the Formatter. "Plan" alone has five meanings today.
- [ ] **Scroll hands on at the edge, app-wide** (author 2026-10-28; the Dashboard is done: a box scrolls the board once at its end): canvas card scrollers (`src/graph/flow/flowWheel.ts`: a `.nowheel` area swallows the wheel while it *can* scroll in that direction, even at its end, so the canvas never gets it; test the edge, not the overflow), `overscroll-behavior: contain` on `.table-cards-wrap` (TableCards.css) and any popup body, `ladderView.tsx`'s wheel `stopPropagation`; a swipe already under way hands on only through `installTouchScrollChain` (`touchScrollChain.ts`, browser scroll latching), so install it on the other outer scrollers (popups, the Report, panels).
- [ ] **Headless runner as a pipeline step** (author 2026-10-28, pitch: "build the model visually, run it from a script, feed any dashboard"; `out-of-scope.md` §1/§5/§11 keep it a step, not a dashboard backend or server). `npm run build:cli` makes dist-cli/ (Node only): one `solenoid` command with `guide`, `cards`, `validate` and `run`, so an agent or a script builds and runs a graph with no checkout; a vault folder filtered and grouped answers in half a second. Left: publish it to npm (author's account and package name; a package.json for dist-cli/ with `bin`), a check of Script and the file and network connections under plain Node, and one example (a seed + a scheduled GitHub Action publishing JSON a dashboard reads). No serve or watch mode.

## Platforms

### Desktop (low priority, author 2026-11-10)
- [ ] **HTML Page windows fail on Windows** (for a local Windows agent, author 2026-12-08; `tree/specs/documents/dashboards-and-html-pages.md` § Page windows, `src-tauri/src/page_window.rs`). Works on Linux, dev and release builds (tauri-driver probe). On Windows, HTML Showcase → Open in Window, demo vault on: the first preview opened a blank window that wouldn't close and hung the app (graphs stuck at "loading 100%"), since `page_window_open` was a sync command, which deadlocks WebView2 when it makes a window; with the commands `async` (`03f82ebaf`) it no longer hangs but fails: *"Couldn't open the page's window: runtime error: failed to create webview … The group or resource is not in the correct state to perform the requested operation"* (HRESULT `0x8007139F`, WebView2's `ERROR_INVALID_STATE`). Suspects, unchecked, likeliest first: the page window built without `main`'s `additionalBrowserArgs` (`tauri.conf.json`) while sharing its user data folder, which WebView2 refuses with exactly this code (a static review, 2026-12-10: give the page window `.additional_browser_args(...)` matching `main`, or its own `.data_directory(...)`); then the page window asking WebView2 for an environment whose options differ from the main window's while sharing its user data folder, which WebView2 refuses with this code (its custom scheme registration, its own handlers; compare the two windows' environment options, or give the page window its own data directory), building it off the main thread (try `run_on_main_thread` from the async command), the decorum plugin's hooks on a second window, or the scheme's Windows form `http://solpage.localhost`. The seal's checks (every app command refused to a non-`main` webview, no capability, CSP, navigation lock) must still hold after the fix; re-run the probe the spec's Tests line describes.
- [ ] **A page's own `.js` and `.mjs` files can't be read on desktop** (static review 2026-12-10): `pageScripts()` accepts them and `HtmlPageNode.scripts()` reads them through `readFileText`, but `fs:allow-read-text-file` in `src-tauri/capabilities/default.json` lists no `$HOME/**/*.js` or `*.mjs`, so the read is refused outside tests and the bundled demo vault. Add both, read-only.
- [ ] **A page window's reload can show the previous payload** (static review 2026-12-10): `page_window::desktop::push()` evals the push before storing the payload in `Pages`; when the body or scripts change, `window.__solenoidPush` (`src/page/main.tsx`) reloads, and `on_page_load(Finished)` re-pushes whatever `Pages` holds. Store first, then eval.
- [ ] **`../` links from a nested page land a folder too deep** (static review 2026-12-10): the window loads at `solpage://localhost/page.html`, so the browser resolves `<a href="../b.html">` in `pages/sub/a.html` to `/b.html` before `on_navigation` sees it, and `followed()` looks up `pages/sub/b.html` instead of `pages/b.html`. Needs the window to load at the page's own path, or the link's raw href.
- [ ] **The Windows build is untested** since the 1.6 desktop changes, and of 2026-12-22's file handling only the registry entries and the exe swap were tried, under Wine. To try on Windows: Open with on a `.json` and an `.xlsx`, with the app closed and open; an update from one preview to the next; a folder rename in the tree.
- [ ] **File Link's Open is refused on desktop** (read in the opener plugin's source 2026-12-22, not seen failing): `opener:allow-open-path` has no path scope, which the plugin reads as nothing allowed, and the refusal is swallowed. Needs the author's call: a scope wide enough to open any file also lets the page launch a program.
- [ ] **Updates carry no signature of our own** (`../tree/specs/platform/desktop-updates.md` § Putting it in place): a signing key once the app has users beyond the author.

### Android (`android.md`)
- [ ] **First build, by a local agent on the author's machine** (prepared 2026-11-04): `android.md` § Plan for the local agent, phases 1 to 7. A Play Store release would need the Storage Access Framework in place of All files access.

### Self-hosting (`self-hosting.md`, proposed 2026-11-12; the author returns to it later)
- [ ] **The product call:** a company hosting the web build is a supported deployment, recorded as a leaf before the
  rest ships (`self-hosting.md` § Open questions).
- [ ] **Sign in with Microsoft** (MSAL, token in memory only) and SharePoint/OneDrive share links in Web Source through
  Graph's `/shares/…/driveItem/content`; `microsoft.tenantId`/`clientId` in `solenoid.config.json`. Needs a Microsoft
  365 developer tenant to test.
- [ ] **Open a graph from a link** (`?doc=<url>`), designed with the cloud library (`v2.0/21-collaboration.md`).
- [ ] **`solenoid.config.json` redirect trust:** trust is by host while the browser follows redirects, so an open redirect on a trusted host reaches any host unprompted (a design question for the self-hosting leaf above).

## Dependencies (walking them one at a time)

Last walk 2026-12-21 (held to 2026-12-14): every minor and patch in range taken, npm and all five Cargo lockfiles, Tauri 2.13 included (its crates moved to webkit2gtk 3 / gtk-rs 0.19; `linux_webview.rs` builds unchanged, since the 3.x bindings still stop at WebKitGTK 2.40 and the feature calls stay hand-declared). eslint 10 and puppeteer-core 26 taken the same day (below). Not taken: three r187+ (the motion player, unverified), `tsrs` 7.1.0 (too new for the hold).
eslint 10 runs only `plugin:lint`: the same 53 warnings as on 9, though three plugins inside `eslint-plugin-obsidianmd` 0.6 (Microsoft's SDL rules, `eslint-plugin-import`, `eslint-plugin-react`) still declare `eslint ^9`, so npm prints a peer override; their minimatch chain is the audit's last 4 moderates. puppeteer-core 26 (clicks scroll in and refuse a covered element, Shift applies to a typed character) checked on `shot-graph` (click, type, press, drag, popup), `prerender-site` (byte-identical) and `site-shots --thumbs`; the demo-video, motion and Obsidian-rig scripts weren't run.
`@xyflow/react` and `@xyflow/system` are both exact pins (13.1.0 / 1.0.2), matching the version `@xyflow/react` pins (the socket handle calls its `XYHandle`, the corner grip its `XYResizer`); bump them together, and diff RF's `HandleComponent` and resize control against the app's copies first. `magic-string` stays on 0.30 (the plugin build's pin; 1.x is a new major).
Crates wait a week (author 2026-11-12): `.cargo/config.toml` keeps Cargo from taking a crate version until it has been public for 7 days, when a lockfile is resolved (`cargo update`, a new dependency); the file names the override for a fix that can't wait. npm 10.9 has no such setting; a bump by hand takes the same hold with `npm install --before=<a week ago> <pkg>@<version>`, which resolves every package, transitive ones included, as of that date.

## Author-run

### Releasing
- [ ] **Build the shipping module with `npm run build:wasm:opt`** before develop merges into main (the author's step): develop commits it unoptimized (`wasm-opt` is opt-in), about 6% bigger raw.
- [ ] **Walk `2.0-plan.md`.**
- [ ] **Ratify `out-of-scope.md`** (DRAFT since July, no ARR anywhere in it) — the deferral
  review's standing ask. Test 3 / §3 / §11 already read the author's 2026-09-01 order
  (collaboration IN); the rest is still the agent's inference awaiting the author's word.
- [ ] **The ARR pass over the tree** (author-present) — early in a release, before the track
  work adds rules: walk `python3 tools/dte.py tree` and ratify node by
  node (`docs/dte.md` § Solenoid practice; `archive/1.4-plan.md` D3).

### The decision tree (`docs/dte.md`)
The tree is the author's to ratify: 80 leaves, each a product call that follows from its parent; mechanics live in
specs.
- [ ] **Author ratifies the tree, one leaf at a time**: A1, A5, A6, B1, B2, B3, B7, B20, C17, C80, C88, C114, D62
  and E10 are ratified. Next: the rest of ring B, then C. Ratifying adds the ID to `OWNER_RATIFIED` in `rules.test.ts`.
- [ ] **4 inbox items** await placement (`python3 tools/dte.py tree` lists them: `scope-boundary`, `operators-read-blank-as-zero`, `fc-into-display`, `publish-solenoid-schedule`).
- [ ] **Author places `tree/decisions/inbox/scope-boundary.md`** (proposed ring A); then `out-of-scope.md`'s 13
  categories become B leaves and that doc goes.
- [ ] **C80 blankArgIsExcelBlank still hangs off A5** (author-ratified): its natural parent is [[B16]]
  oneFormulaSurface. The one skipped-ring finding left.
- [ ] **Renumber the tree once it is ratified** (author 2026-10-30): `python3 tools/renumber_tree.py` closes each ring's id gaps (most ids change) and rewrites the `[[ID]]` citations; run it as a commit of its own, then hand-check the bare id mentions it lists outside `docs/archive/`.
- [ ] **B7's author-held `*Where:*` line remains.** The author deletes it or rules it stays.

### Site (the five pages share `landing/siteNav.tsx`; see architecture.md)
- [ ] **solenoid-ngc.com follow-ups (author):** Google Search Console has the domain and its sitemap (2026-10-08).
  Left: Bing Webmaster Tools (skipped for now; Import from GSC needs no DNS). Optional: `solenoidngc.com` as a redirect.
- [ ] **Bluesky handle `@solenoid-ngc.com` (author, later):** Bluesky Settings → Account → Handle → I have my own domain →
  DNS panel; add its TXT record (`_atproto`, `did=did:plc:…`) in Vercel's Domains → DNS Records, then Verify. (Or serve
  the bare DID at `public/.well-known/atproto-did`.) The switch frees `solenoid-ngc.bsky.social`, so links to it break:
  change `BLUESKY_URL` in `siteNav.tsx` to `https://bsky.app/profile/solenoid-ngc.com` the same day.
- [ ] **Tagline "node graph calculator" in the site copy** (author 2026-10-04, aligned during the copy pass): it is only in
  the README today; the planned domain (solenoid-ngc.com) carries its initials, the copy spells it out, never "NGC".
- [ ] **Author reviews the site copy.** An agent pass (2026-09-23) brought every page to DESIGN.md §7;
  the Packs and Examples pages now render from the pack definitions and the seed list.
- [ ] **Public changelog page (parked, author wants it later).** Would live at `/changelog` off
  `docs/release-notes-features.md` + the What's New slides. Deferred so it does not just mirror
  GitHub Releases; revisit when there is a reason it earns its own surface.
- [ ] **Site review (2026-11-12, from screenshots of the live site), remaining:**
  - **Examples:** the "What's new in 1.4" tile is stale at 1.6.1; the thumbnails are whole graphs too small to read. Add
    a line under each tile, or crop the thumbnail to the card that matters.
  - **Obsidian page copy:** "turbocharges" reads as stock marketing; "Knap + Reports" is named without saying what Knap is.
  - **No way to follow along but Bluesky:** an RSS feed of releases or an email signup. (A changelog page is parked above.)
- [ ] **Sign interoperable.md (author, once a couple more tools have signed):** the author opens the pull request on
  kepano/interoperable from their own fork and commits (its CI closes any pull request with a Claude `Co-Authored-By`).
  Add `- [Solenoid](https://solenoid-ngc.com/)` to their signers list after SilverBullet, upload
  `assets/solenoid-wordmark-mono.svg` as `site/assets/solenoid.svg`, tick "Downloadable software" in the template.
  Checked against their build on 2026-12-08; reread their README first, the steps changed that day.
- [ ] **Finish the landing/Obsidian scene rebuild.** Feature scenes are real canvases (Obsidian
  hero `LiveGraph`, `VaultTableScene`, `LocalFileScene`, `NoteImportScene`, `TaskNotesScene` on the
  demo API fake). Still hand-built DOM/SVG: the Presenter scene (landing) and the Obsidian page's
  bridge + Plan vignettes — none maps to a single locked pass.

### Demo video (`assets/video/`, the `demo-video` skill)
- [ ] **Re-film the `types` and `units` scenes**: `scripts/demo-video/scenes.mjs` now builds Value Inputs, and the units scene's input FCs merged into the inputs' own units.
- [ ] **Re-film after 2026-09-29's UI changes:** type icons on every type toggle and column header, the narrower
  Cast card with its Separators, the 4-decimal number display, palette-following Add menu tints and neutral accents,
  card sections and the liquid fold, the Edit Frame / Edit Table buttons.
- [ ] **Author review before publishing:** listen to the synthesized soundtracks (the agent checked them by numbers
  only) and pick where each cut goes: the app tour (landing page, README, release notes), the one-minute Obsidian
  cut (the plugin's README and community listing, the `/obsidian` page).
