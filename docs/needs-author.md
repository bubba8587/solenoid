# Waiting on the author

**Only what an agent can't settle or do**, by the test in the playbook
([`playbook/README.md`](../playbook/README.md) § Where an item lands). Everything else open is in
[`backlog.md`](backlog.md). An answer turns an item into work: move it there with the answer, quoted and dated, or delete
it if the answer is no. Decisions about the tree itself wait in `tree/decisions/inbox/`.

## Answer: a question with a yes, a no or a pick

### Formulas and functions

**Should `ISIN(value, set)` answer TRUE or FALSE when it is given one value, instead of a list holding one?**
- [ ] **`ISIN` of a single value is a one-item list** (`"ISIN"`, `fns_packs.rs`; found 2026-12-31 from a Claude session's report). `ISIN(2, v)` answers `[TRUE]`, so `ISIN(@Site, sites)` in a Computed Column is `#SHAPE!` in every row, though `OR(ISIN(@Site, sites))` and `IF(ISIN(@Site, sites), …)` work. Lean: one value in, one answer out, as `XMATCH` and `COUNTIF` do; a list in still answers a list, a one-item one included. Until then the function's description says it is always a list and gives `COUNTIF(set, value) > 0`.

**The walk over the kinds of "nothing" is where this list starts: the CSV pass and the card-to-formula differences below wait for it. Your lean, for the walk:**
- [ ] **The author's lean for the walk below (2026-11-04):** the formula surface reads a blank one way, functions and operators alike (today a blank answers blank, [[C24]] arraySemantics; Excel's 0 or "" is the inbox item operators-read-blank-as-zero); a card differs only in its defaults and placeholders ([[formula-language#Scalar operators]]).

**What should a blank on a cable, an empty formula variable and NaN each read as?**
- [ ] **The kinds of "nothing" under C134**, walked in `p7-walk.md`: the empty field and empty slot are built; empty text `""` is ruled (the same as typing nothing), with its card side next; a blank on a cable, a formula variable left empty (`x`) and NaN are still to walk. NaN is common, not rare: "a" typed in a number column is NaN with its raw text kept ([[C58]] tableInputRawText); probe that path, not just a bare NaN. Today a bare NaN is `#DOMAIN!` in SUM/AVERAGE/MAX and `2 + x`, but COUNT counts it and AND reads it FALSE.

**Where the card and the formula differ on a blank, `""`, NaN or an error, which of the two is right?**
- [ ] **Card vs formula on a cabled blank, `""` and NaN** (must align, C17): Boolean Op reads a cabled blank Kleene-style (`AND(TRUE, blank)` blank on the card, TRUE in the formula; NOR the other way) and NaN as blank; `""` on a typed port that doesn't pass text to its body is still the port's `#TYPE!` (the cards that answer text as their formula, Aggregate, Rank & Percentile and Boolean Op, read it as a blank since 2026-11-06); COUNT with an error in the list answers the error on the card, skips it in the formula; Rank & Percentile called directly skips logicals.

**Should Get Column hand on a text column's blank cell as a blank, as it does a number's?**
- [ ] **A blank in a text column becomes zero-length text through Get Column** (`read_column`, `nodes/verbs.rs`, which does it on purpose; found 2026-12-30 by the `tests` chain). A table with T = `x`, an empty cell, `y`: in a Computed Column `ISBLANK(@T)` is FALSE, TRUE, FALSE and `LEN(@T)` 1, blank, 1. Through Get Column into a formula, ISBLANK is FALSE for all three, LEN 1, 0, 1, and `IF(ISBLANK(t),"none",t)` leaves the gap. A number column keeps its blank. The guide an AI app reads says an empty cell typed into a table is blank (`buildGroundingSpec` § Blanks), so either the card or that line changes. `agentRun.test.ts` holds the guide's claims on the table's own formulas and leaves this one out.

**Nothing to answer yet: the CSV pass starts once the walk above settles how NaN reads.**
- [ ] **CSV import, the full pass** (author 2026-11-06: production use leans on CSV, so value handling inside is finished first and import is then patched to match it). Since 2026-11-06 a number or date column keeps its stray cells as NaN with their text (`infer_text_column`, [[frame-model#Type inference]]), a stopgap: NaN is `#DOMAIN!` in SUM, so one `N/A` still breaks a column's total until the NaN walk (§ Value handling) decides how a NaN reads.
  *Fixed 2026-12-30, on the author's word ("now might be the time to get into the more complete CSV domain"): identifiers stay text, UTF-16 and Windows-1252 read, a broken quote is an error ([[frame-model#Reading CSV text]]).*

**Should `0,125` be refused as a number everywhere typed text is read, or only in file imports?**
- [ ] **`0,125` reads as 125** (put aside by the author 2026-12-30: "backlog this"). `is_grouped_text` (`value_kinds.rs`) takes a first group that starts with 0, which no US number does, so a European decimal comes in 1,000 times too big where C58 says European forms are refused. The author expects NaN in a Number column whose delimiter isn't a comma, and the text kept in a Text one. The fix is one rule, a comma-grouped number can't start with 0 (`012,345` too; `0`, `0.125` and `5,678` still read). Open: the reader is shared, so the rule would reach Frame Input, List Input, the table popup and every card that reads number text (the agent's lean, for [[C58]] tableInputRawText's one way everywhere). `VALUE("0,125")` has its own reader (`parse_value_text`) with the same gap; what Excel answers there isn't checked.

**Where a card goes blank or lenient and its formula gives Excel's error, should the card give the error too? (Doubt: A5 and C17, both ratified, point to yes, but neither names these answers.)**
- [ ] **Cards that don't answer as their formula:** Still real: DOLLARDE/FR, BINOM.DIST.RANGE, CHISQ.TEST and ISPMT blank where the formula errors; ACCRINT and PRICEDISC codes; CEILING and FLOOR lenient on a mismatched sign or zero significance.
  Found by the card-to-formula checks, [`queue/app.md`](queue/app.md) § Formulas and functions.

**Where functions quietly read a blank as 0 or skip an error, does each stay as it is, or follow the rule that a blank is missing?**
- [ ] **[[C24]] arraySemantics vs the quiet readings.** AND, OR and XOR over a list skip blanks in a formula where the
  Boolean Op card reads them as unknown (`tree/specs/computation/formula-language.md` cites C24 as sanctioning the split; C24 says the split
  never follows the surface). Blanks read as 0 in NPV, SERIESSUM, IRR, MIRR, XIRR, CONVOLVE and SPECTRUM (sound for
  cash flows, but C24 names Fill as its only exception). STDEV of one value is `#DIV/0!` in a formula and blank in
  GROUPBY. Errors and text a display drops: 
  Proportion and Sankey read null as 0, the bordered grid fill turns an error cell into a filled number, Categorize
  skips an error item, a malformed web reply reads as empty.
  *Two figures that hide an error are in [`queue/app.md`](queue/app.md) § The decision tree.*

**When a function refuses a list of dates, is it one error for the call, or one per item?**
- [ ] A refused date call answers one `#TYPE!` where a broadcast once answered one per item; decide whether the refusal should broadcast.

**In SUMX2MY2, SUMX2PY2 and SUMXMY2, is a pair holding text an error, or skipped as today?**
- [ ] **SUMX2MY2, SUMX2PY2, SUMXMY2** still skip a pair holding text, which [[D109]] aggregatesRefuseText leaves undecided for them (WAVG, WVAR and WSTDEV skip it on purpose). The author's call: `#VALUE!` as SUMPRODUCT, or skip as the weighted family.

**Should `INDEX(m, 0, c)` give a column, as Excel does? And if it does, does the card follow, or keep answering lists?**
- [ ] **`INDEX(m, 0, c)` gives a list where Excel gives a column** ([[A5]] excelParity, [[D85]] columnsStayColumns; the author's call, held 2026-11-09): with `m = [[3,1,2],[9,8,7]]`, `m / INDEX(m, 0, 1)` pairs the column's cells with the table's columns where Excel divides each row by its first value. Tried and put back the same day; what it showed: in a formula a column answer agrees with `CHOOSECOLS(m, 2)` and `TAKE(m,,1)`, which already answer one-column tables, and XLOOKUP, XMATCH, SUMPRODUCT, FILTER and SUM read it unchanged. On the card it splits things: a Table's column would be a column while a Frame's column from the same card, and Get Column's, stay lists, and a card column added to a List in an Expression becomes a grid (3 by 3) where today it pairs item by item. So the question is whether the card follows the formula here or keeps answering lists.

**Do MEANSMOOTH, MEDIANSMOOTH, SAVGOL and RUNNING refuse a fractional window with `#VALUE!`, as the newer functions do? Run 2026-12-28: the first answers `#DOMAIN!`, and RUNNING rounds 1.5 to 2.**
- [ ] **A fraction in a whole-number input answers two ways** (found 2026-12-28 by the `docs` chain, after `ea626781`):
  [[error-values]] says it is `#VALUE!` in a function Excel doesn't have, as Inventory Simulator's stock check and ROT90
  answer. MEANSMOOTH, MEDIANSMOOTH and SAVGOL answer `#DOMAIN!`, as [[shared-kernels]] says of them, and
  `RUNNING("sum", list, 1.5)` rounds the window to 2, where [[formula-functions]] says `#DOMAIN!`. Move the four to
  `#VALUE!`, or narrow the rule.

**Should NAND, NOR and XNOR give `#VALUE!` for text, as AND and OR do? And should COALESCE use a text fallback instead of dropping it without a word?**
- [ ] **Text-reading calls the no-text-guessing sweep left for the author** ([[C10]] socketLattice): NAND, NOR and XNOR answer #TYPE! for text where AND, OR, XOR and NOT answer #VALUE! ([[D110]] logicRefusesText): one error for the family? And `COALESCE(list, "n/a")` drops a text (or logical) fallback, as `../tree/specs/computation/formula-functions.md` § Lists (COALESCE and FILLVALUE) says ("other fallbacks are ignored"); a silent drop reads as a bug, so confirm it's wanted.

**Dates still act like text or plain numbers in these functions. Should each treat a date as a date?**
- [ ] **Dates through the function classes** (`date_values.rs` `class_of`): PADLEFT/PADRIGHT and CONTAINS are classed Text, so a date list pads as text and CONTAINS matches a date against its display text; SETEQUAL/SETSUBSET/SETSUPERSET/SETDISJOINT have no class and refuse dates; Builds/Reads take a date where they read a number (`EDATE(d, DATE(1900,1,1))` adds 2 months, XNPV's values); XLOOKUP's numeric not-found re-stamps as a date (30-Dec-1899); DIFF and RUNNING have no class; Group Lists keys by `value_text` (times in one minute meet). Left for the formula test set.

**Does a date match its serial number in XMATCH, ISIN, COUNTIF and XLOOKUP, or never?**
- [ ] **A date matches its serial in Counts/Returns** (XMATCH, ISIN, COUNTIF, XLOOKUP unwrap every argument): `tree/specs/values/value-semantics.md` says a date never keys as its serial, the Counts bullet says dates read as their days. Pick one.

**Should `&` keep a time's seconds, and should ISNUMBER(date) and TYPE(date) agree?**
- [ ] **`&` drops a time's seconds** (`date_text` is `DD-MMM-YYYY HH:mm`), so `"<="&@t` misses the row's own timestamp; ISNUMBER(date) is FALSE while TYPE(date) is 1.

**After text became an error in totals, these still skip it or count it. Which should follow?**
- [ ] **Text leftovers after [[D109]] aggregatesRefuseText / [[D110]] logicRefusesText:** a Frame's `min`/`max` over a text column answer first/last text where the formula is `#TYPE!` (keep the feature?); Pivot `percentof` skips text; Frame `count` counts text (COUNTA's meaning); Group Lists skips error cells; Mode, Trim Mean, Rank, Percent Rank and Correl may skip text in formulas but error on cards (unchecked; PTP, IQR, MAD, SEM, CV and RMS joined D109 on 2026-11-06); MODE.SNGL undecided (equality, not arithmetic).

**Should UNIQUE over a plain list drop repeated items, or keep treating the list as one row?**
- [ ] **UNIQUE over a list:** Whether a list should dedupe its items by rows is the author's call (D85 is contested).
  D85 is not ratified. Found rebuilding a board, [`queue/app.md`](queue/app.md) § Dashboard.

**EWMA is a core card and Smooth is in the Signals & Grids pack. Which one do they become, and where does it live?**
- [ ] **EWMA as a Smooth op** ([[B11]] maximalMerge): both smooth a series, so they belong on one card, but EWMA is core and Smooth sits in the Signals & Grids pack (off by default); the merge needs the author to pick the home.

**Should Equation give a complex answer to `x^2 + 1 = 0` instead of `#SOLVE!`? (Doubt: "asked for 2026-10-07" doesn't say by whom.)**
- [ ] **Equation answers any type, and solver cards show only the solved output**: an unwired variable's output retypes to fit its answer, so `x^2 + 1 = 0` gives a complex answer instead of `#SOLVE!` (complex, text, date or logical). The Equation card then shows an output box only for the unwired variable (asked for 2026-10-07).

**Should REDUCE and SCAN with a blank start take the first item, instead of starting from 0?**
- [ ] REDUCE/SCAN over dates need a date start (the default 0 is a mix); consider a blank start that takes the first item.

**Does "next friday" mean the coming Friday (US) or the Friday of next week (UK, today)? And should the phrases it can't read yet be read?**
- [ ] **Relative dates, left over from the move to interim:** "next friday" reads as the Friday of next week (interim's UK dialect, as chrono did); the US reading would make it the coming one, the author's call (`Dialect::Uk` in `relative_date.rs`). Still unread: "end of month", "next quarter", "tuesday next week", "in 3 business days".

**Should XLOOKUP and XMATCH accept Excel's binary search modes, ±2, and scan the list anyway?**
- [ ] **Binary search modes:** The author's call against the ruling that refuses binary search (formula-functions.md § XLOOKUP and XMATCH): Excel's ±2 is a speed hint that answers as a full scan does on sorted data and is undefined on unsorted data, so accepting it and scanning anyway would match 169 of Excel's 208 recorded binary-mode answers (the other 39 are approximate matches over mixed kinds) without building a binary search.
  Read closer to Excel, [`queue/engine.md`](queue/engine.md) § Engine and tooling.

### Units and formatting

**Should 30 °C − 20 °C answer 10 Δ°C, a difference that converts by scale, instead of a number in K?**
- [ ] **C25 firstClassUnits, a temperature difference.** The item is in [`backlog.md`](backlog.md) § Leaves the code breaks. The leaf says Δ°C, but no one has ratified it (`ratified_by:` is empty), and it changes what subtraction, STDEV and GROUPBY's spreads answer.

**Four formulas with units answer differently from their card, or pass a conflict quietly. Is each lean right: SIN(30°) is 0.5, a unit conflict in an IF's condition is an error, a result whose unit can't be worked out is `#UNIT!`, and MOD refuses two currencies?**
- [ ] **C25 firstClassUnits and C17 shareImpl, a formula and its card agree about units.** The item, with each case, is in [`backlog.md`](backlog.md) § Leaves the code breaks. C17 is ratified and says the two give one answer, but not which one; C25 is not ratified. `MOD(5 usd, 5 eur)` answered 0 when run (2026-12-28).

**Should SUM of dollars and euros be `#UNIT!`, as `+` already is? Run 2026-12-28: `SUM(5 usd, 5 eur)` answers 10 and `5 usd + 5 eur` answers `#UNIT!`.**
- [ ] **[[C25]] firstClassUnits: two currencies combine in a formula SUM** (`tree/specs/values/unit-flow.md`: codes drop at a function
  call) where the cards refuse it, against C17 shareImpl too. Not yet confirmed in the engine; a `#UNIT!` there would
  move a saved answer.

### The decision tree

**Yes or no to each inbox note. `operators-read-blank-as-zero` first, since the walk over blanks leans on it. There are five now: `escape-in-long-text` is the one the item doesn't list.**
- [ ] **4 inbox items** await placement (`python3 tools/dte.py tree` lists them: `scope-boundary`, `operators-read-blank-as-zero`, `fc-into-display`, `publish-solenoid-schedule`).

**Should LET, AVERAGEA, MINA, MAXA, SUMIF, the D* functions, CEILING.PRECISE and FLOOR.PRECISE come back, or does your ratified rule (A5) change to allow leaving them out?**
- [ ] **[[B16]] oneFormulaSurface and [[A5]] excelParity vs the blocklist.** `tree/specs/computation/formula-language.md` refuses LET, the
  A forms (AVERAGEA, MINA, MAXA), SUMIF, the D* database family and CEILING.PRECISE / FLOOR.PRECISE, which current
  Excel hasn't replaced; the leaves allow refusing only the replaced, deprecated and grid-only. Widen the leaves to
  "superseded by composition or by the typed model", or bring the functions back.

**May C80, which you ratified, gain an exception: where Excel's empty value would be an error, a formula's empty slot reads the card's default?**
- [ ] **[[C80]] blankArgIsExcelBlank vs the card's Fallback.** Where Excel's empty value would error, a formula's empty
  slot reads the card's Fallback (`CARD_FALLBACK_SLOT`, `tree/specs/values/input-roles.md`, ruled 2026-11-06). C80 says every slot reads
  Excel's own value; extend it.

**May a company's own deployment list hosts that load with no prompt, as an exception to "a shared document never reaches out on its own" (B18)?**
- [ ] **[[B18]] safeToShare vs a deployment's allowlist**: hosts in `solenoid.config.json` let Web Source, Import HTML
  and Import XML fetch with no prompt in any document (`tree/specs/computation/live-connections.md`); B18 says "Reopen if: never". Needs a
  ratified exception or the allowlist goes.

**Four small ones. Does a formula's empty variable go on reading 0? Does an Alert fire on any nonzero number, or only on 1? May a composite's hidden port use a default nobody sees? And two leaves you ratified: may the motion graphics rebuild cards in three.js (B3), and does C114 stand now that cards can be laid out by hand?**
- [ ] **Smaller ones**: [[D96]] emptySlotShowsItsValue has an unrecorded exception (a formula's variables read 0 when
  empty); an Alert's boolean mode fires only on exactly 1 where [[C133]] logicalIsZeroOrOne reads any nonzero number
  as TRUE; a composite's hidden ports compute from a default no one can see ([[C28]] literalsIffEditable); motion
  graphics rebuild cards in three.js ([[B3]] sameNodeEverywhere has no exception); [[C114]] cardsView's reopen condition fired (authored card layouts);
  *The parts that change only wording, or add a socket, are in [`queue/engine.md`](queue/engine.md) § The decision tree. C136 is under Tables.*

**B15 and B18 were reworded on 2026-12-02. For each, does the new wording stand, or the one before?**
- [ ] **[[B15]] leanCore and [[B18]] safeToShare, reworded by the 2026-12-02 copy sweep** (`d15cd46b3`). The next day's audit
  found their meaning had drifted and restored 30 leaves, but left these two because they sit at ring B. Read each
  beside its version before that commit and say which wording stands.

**May C80, which you ratified, move under B16 oneFormulaSurface?**
- [ ] **C80 blankArgIsExcelBlank still hangs off A5** (author-ratified): its natural parent is [[B16]]
  oneFormulaSurface. The one skipped-ring finding left.

**Does B7, which you ratified, keep its *Where:* line?**
- [ ] **B7's author-held `*Where:*` line remains.** The author deletes it or rules it stays.

**Should a lookup on a Date column, and Schedule's plan cells, stop reading a plain number or text as a date?**
- [ ] **[[D114]] dateIsAKind, the readings that change an answer.** A lookup on a Date column reads plain digits as a date (`lookup_needle`, against [[D123]] typedCriteria
  too); Schedule's plan cells take a serial or text as a date.
  The display half is in [`queue/app.md`](queue/app.md) § The decision tree. D114 and D123 say yes, but neither is ratified.

### Platforms

**Is a company hosting Solenoid for its own people something you support? You said you would come back to this. The next three wait for this.**
- [ ] **The product call:** a company hosting the web build is a supported deployment, recorded as a leaf before the
  rest ships (`self-hosting.md` § Open questions).

**Nothing to answer until hosting is settled. Testing it needs a Microsoft 365 developer account.**
- [ ] **Sign in with Microsoft** (MSAL, token in memory only) and SharePoint/OneDrive share links in Web Source through
  Graph's `/shares/…/driveItem/content`; `microsoft.tenantId`/`clientId` in `solenoid.config.json`. Needs a Microsoft
  365 developer tenant to test.

**Nothing to answer until hosting is settled.**
- [ ] **Open a graph from a link** (`?doc=<url>`), designed with the cloud library (`v2.0/21-collaboration.md`).

**If hosting is supported: should a trusted host's redirect to another host ask first?**
- [ ] **`solenoid.config.json` redirect trust:** trust is by host while the browser follows redirects, so an open redirect on a trusted host reaches any host unprompted (a design question for the self-hosting leaf above).

**May the desktop app open any file from a File Link? The same permission would let a page start a program.**
- [ ] **File Link's Open is refused on desktop** (read in the opener plugin's source 2026-12-22, not seen failing): `opener:allow-open-path` has no path scope, which the plugin reads as nothing allowed, and the refusal is swallowed. Needs the author's call: a scope wide enough to open any file also lets the page launch a program.

### Tables, pivots and the Frame popup

**Should a Computed Column on Auto keep text as text, so `007` stays `007`, even though columns like `TEXT(@Opening, "YYYY")` would turn from Number to Text?**
- [ ] **A Computed Column on Auto reads text as numbers when it looks numeric** (found 2026-12-16, store/stand IDs):
  `@Store` alone, a text column of `007`, `0420`, comes out a Number column, by the rule in
  `tree/specs/computation/computed-columns.md` (Auto infers from the cells' text, `infer_cells` in `nodes/list.rs`, as a
  typed-in table does). IDs, ZIP codes and part numbers lose their leading zeros unless the card's type is pinned to
  Text. The author's rule for sorting (2026-12-16) says what the app knows is text stays text: Auto would take a
  cell's kind first (text from a text column stays text) and read its look only where it has no kind. That moves the
  type of saved columns built from numeric-looking text, such as `TEXT(@Opening, "YYYY")`, which are Number today.

**The other half of the same question: when Auto does call a column a Number, should its text cells become numbers, or `#VALUE!` where they can't?**
- [ ] **A Computed Column inferred as Number keeps its text cells** (found 2026-12-16): on Auto, a column of `"007"`,
  `"0420"` is typed Number while its cells stay the strings (`computed_column_type` types the column; `settled_cells`
  leaves the values as they are). The table formats them as numbers, `7` and `420`, and the footer's Sum is 0, since
  it skips text: a mislabel, not a conversion. A Number column should hold numbers (converted, or `#VALUE!` where a
  cell can't be), or stay Text.

**The same question as the one above, seen from the leaf: does C136 give way to Auto, or Auto to C136?**
- [ ] **[[C136]] typesKnownAfterCalc.** [[C136]]
  typesKnownAfterCalc against today's Auto ruling for a computed column.

**Should a Cube allow an untyped column at all?**
- [ ] **Should a Cube allow an untyped column at all?** (the author's call, held 2026-12-22 to investigate: "maybe the problem is more at the root of allowing an untyped column in the first place"): a Cube Input column with no picked type keeps its cells as received and takes an inferred type as a display hint only ([[frame-model#The Cube value]]). A plain column holding `1` and `"x"` settles on text while its cells stay as they came, where a list doing the same is `#TYPE!`; a list in a note's properties settles on text too (`listType`, `noteFrontmatter.ts`). Hand-built Cubes carry no column types either.

**How does a flat Cube become a Frame: Unnest gives one whenever it can, or Columns set to Keep does?**
- [ ] **A flat Cube has no way to become a Frame** (found 2026-11-10 building the Tasks and tables from notes example; the author's call, it touches [[C10]] socketLattice): a note's list of records (`q3` in the sample vault's Q3 review) unnests to a Cube whose columns are all plain, and Append, Join's partner side and the other Frame-only inputs refuse it, in the editor at the cable and in the engine with "the input isn't a frame". The only cards that take it down to a Frame today are the ones that also aggregate (GROUPBY, PIVOTBY, Cube Rollup). C10 says a smaller shape takes a node that picks what to keep, and no node does that here. Options: Unnest answers a Frame whenever what it leaves is flat (its output is already `trueany`, and a nested Frame already flattens to one); or Columns set to Keep answers a Frame when every kept column is flat.

**Should a pivot over temperatures name its columns `80 °F` instead of `80`? Formulas that read `[80]` would need changing.**
- [ ] **A PIVOTBY column named from a number with a unit drops the unit**: Temperature in °F as the column field sorts as numbers (80, 90, 100, as a number column should, unit or not; text labels sort as text) but names its columns `80`, `90`, `100`, not `80 °F`. Naming them with the unit changes saved pivots' column names, so a formula reading `[80]` would break. Found building the Heat Index poster (2026-12-16, `scripts/site-shots/posters/thermo.txt`).

**Should Get Column read as Text give back the text that was imported (`02134`), not the number it was read as (`2134`)?**
- [ ] **Get Column read as Text reads the auto-typed number, not the source text** (the author's call): a CSV column of ZIP codes (`02134`) imports as a number and its `raw` keeps `"02134"`, but read as Text gives `"2134"`, and so does Add Column as Text over it. Reading `raw` when the frame still carries it would give `02134` back. Today's way through is a Frame Input with the column set to Text (it keeps the cell text), or a Computed Column `TEXT(@zip, "00000")` when the width is known.

**Should a computed column stay a date through MAX, MIN, IFERROR, CHOOSE, IFS, LET and DATE(), when every value in it is one?**
- [ ] **A computed column keeps a date only through some forms** (computed-columns: "anything else stays a number"): `@d + 1.5` and an IF chaining a date column read as dates; `MAX(@a,@b)`, `IF(c,@a,0)`, IFERROR, CHOOSE, IFS, `LET(x,@a,x+1)` and `DATE()+@a` read as numbers. Proposal: MIN/MAX/IFERROR/CHOOSE/IFS over all-date value arguments, LET passing a date, and DATE() read as dates.

**Should GROUPBY sort its groups, as Excel does, or keep the order they first appear in? (Doubt: A5, ratified, says Excel's answer, but the item also offers keeping ours as a listed difference.)**
- [ ] **GROUPBY lists its groups in first-seen order** (the verb, the card and the formula, `tree/specs/computation/frame-verbs.md` § groupBy),
  where Excel's GROUPBY sorts by its row fields ascending unless told otherwise; it isn't listed in
  `tree/specs/computation/excel-divergences.md`. Found building a sales board: Region, Month groups came out South/June first, and a line per
  region zigzagged until a Sort by Month went after it. Either sort by default as Excel does, or list the divergence.

**Should cells copied from a spreadsheet, pasted on the canvas, make a Frame Input? (Doubt: whether it is inside your "bare minimum".)**
- [ ] **Moving data at setup** (author 2026-12-22: "the bare minimum", for picking apart and recombining data while a graph
  is set up; the grid is never to be a primary surface). Copying an object and pasting a block into a grid
  ([[table-popup#Pasting a block]]) landed. Proposed next: **cells copied from a spreadsheet, pasted on the canvas,** make a
  Frame Input, or a List Input for one column. The canvas reads only its own in-memory clipboard today (`copyPaste.ts`), so
  the newer of the two copies has to win. No copying out of a grid, ranges, fill handle or cut-and-move.

**Should a typed list read `"a, b", "c, d"` as two items, with the space after the comma?**
- [ ] **A typed list with a space before a quoted item splits it** (2026-12-22): `"a, b", "c, d"` reads as `a, b`, `"c`, `d"`,
  since a quote opens an item only right after the comma. Reading past the space is what everyone means, but it moves an
  answer a saved graph gives.

**Should a pivot head its blank column `(blank)`, as Excel does, instead of `null`?**
- [ ] **A pivot's blank column item heads its column `null`** (a pivot whose column field has blanks: `js_string` of a null key in `col_header`, `frame_verbs.rs`); Excel heads it `(blank)`, as the Pivot view's labels already read. Renaming moves the output's column names, which a saved graph reads, so it waits (2026-11-11).

**What should PIVOTBY do with a cell that holds a list: pool the items into the group, average per row, or go on refusing?**
- [ ] **PIVOTBY on Cube list and grid cells** (`tree/specs/computation/frame-verbs.md`): PIVOTBY currently refuses list cells. Choice: pool list-cell items into each group (e.g. `[1,2]` and `[3,4,5]` average to 3, not 2.75) and expose each column of a grid cell as a field, vs averaging per row or continuing to refuse list cells.

**What should a nested list or table look like in the Cards view: a few names, a tiny table, or a count?**
- [ ] **Cards view previews nested cells** (asked 2026-10-05): a cell holding a list, table or Cube shows its first few names, a tiny table or a count ("12 orders") beside the chip. The layout is a design call, and Cards' row layout rules need writing first.

### Gantt, Schedule and the cards hidden until their review

**Does the Schedule card keep its per-task ALAP and Elapsed columns, pinning Actual start and card-wide switches, or go back to the leaf's four columns with no modes?**
- [ ] **[[C70]] oneScheduleRule vs the Schedule card**: per-task ALAP and Elapsed columns, an Actual start that pins,
  and card-wide Mode, Critical and Progress switches, where the leaf says four columns and no modes or switches.

**When a task is made inactive, should the tasks that depend on it still be scheduled, with a note on their rows, instead of the whole Schedule failing?**
- [ ] **Schedule tasks depending on an inactive task** (`tree/specs/computation/schedule-and-gantt.md`): toggling a task's Active off makes dependent tasks fail the whole Schedule with `"which is not a task"`. Choice: drop links to inactive tasks and annotate affected rows (for what-if toggling), drop silently, or keep the error.

**Should a Duration of `2 day` be 2 working days, instead of 48 hours spread over 6?**
- [ ] **A Duration in days or weeks counts working days and weeks**: `2 day` converts through hours to 48 h today, which an 8-hour calendar spreads over 6 working days. After, `2 day` is 2 working days and `1 week` is 5.

**Should one bad Duration or date spoil only its own row, instead of every output? The item says the spec wants this; the spec's § Errors says the opposite, that every error goes to every output.**
- [ ] **A bad Schedule row errors only that row**, as `../tree/specs/computation/schedule-and-gantt.md` says: today one bad Duration or unreadable date makes every output `#VALUE!`.

### Obsidian and TaskNotes

**Should text a Note pin or TaskNotes can't read be an error that says so, instead of a blank or FALSE? (Escape is its own question, in the tree's inbox.)**
- [ ] **Notes and Reports**: Escape in a Note or Report body does nothing yet; whether it saves
  and leaves, an exception to [[B19]] spreadsheetHabits, is the inbox item `escape-in-long-text`; a Note pin reads unreadable text as blank and "yes" as FALSE
  ([[C58]] tableInputRawText, [[B28]] wysiwygValues), as TaskNotes blanks an impossible date.
  *The bare `{{ name }}` half is in [`queue/app.md`](queue/app.md) § Obsidian and TaskNotes.*

**When a note has its own `date` or `created` property, does it win over the file's, fill in only where the file's is blank, or get its own column?**
- [ ] **A note's own `date` property never reaches Vault Folder's Cube** (found 2026-11-09 writing `tree/specs/integrations/vault-read.md`; the author's call, since it moves an answer): a frontmatter key named like a file column (`date`, `name`, `path`, `folder`, `ext`, `size`, `created`, `modified`, `links`, `embeds`) is skipped with no notice, and the file column keeps its own value. So a note with `date: 2026-03-04` shows a blank `date` unless its file name spells one, and `created: 2024-01-01` is lost to the file system's time. `date` and `created` are common Obsidian properties. Options: the property wins over the file column when present; or the property fills the file column only where it is blank; or the property lands in a second column (`date (property)`). Also `created` and `modified` read as UTC where TaskNotes' dates read as the local wall clock ([[C44]] dateSerials).

**Should Write Properties write "Kitchen remodel" exactly as given, instead of turning it into a link when a note has that name? (Doubt: it changes what lands in the vault, not what a function answers.)**
- [ ] **Write Properties auto-links plain text matching a note name** (`src/graph/frontmatterPatch.ts`): writing `"Kitchen remodel"` turns into `[[Kitchen remodel]]` whenever a note of that name happens to exist, so the same write behaves differently depending on vault state. Choice: write plain text verbatim and only emit links when the cell already carries brackets, or keep auto-linking.

**Should an imported note say when its file has changed? (Doubt: `deferrals.md` parks reloading on a file change until you pick; a badge may or may not be the same thing.)**
- [ ] **An imported note edited in Obsidian shows no staleness until Refresh** (Import Obsidian Note; the vault watcher was dropped, and Vault Folder now checks on window focus, [[vault-read#Coming back to the app]]): the same mtime check, a "file changed" badge from the existing `stat`, or keep manual refresh and say so on the card.

**Shall the plugin's What's New video go into the repository now? It was approved for 0.1.5; the plugin is at 0.1.12.**
- [ ] **`whatsnew` video (plugin 0.1.5, approved 2026-09-28) to `assets/video/`** on the author's word: re-render with
  `DEMO_FPS=60`, recording `wn-cards` in its own run after the rest (`demo-video` skill).

**Should Vault Folder order its rows by character code, the same on every machine, instead of by the computer's language?**
- [ ] **[[C59]] byteStringOrder, Vault Folder's rows:** Vault Folder orders its rows, which are data, by `localeCompare`.
  The leaf (not ratified) says yes; it would change the order the card answers in. The rest is in [`queue/paper.md`](queue/paper.md) § The decision tree.

**Should a new Vault Folder card start with Tasks on? And should ticking a task off also write its completion date, `✅ YYYY-MM-DD`? (Doubt: both change what a card gives or writes from now on, not a saved answer.)**
- [ ] **The body as data, two choices:** whether Tasks should be on for a new card is the author's call; writing a completion date beside the mark is not built (the author's call: should a tick write the Tasks plugin's `✅ YYYY-MM-DD`?).
  The rest is in [`queue/app.md`](queue/app.md) § Obsidian and TaskNotes.

### Cards, packs and seeds

**When minimizing cost, should an option with no cost typed be an error naming its row, instead of free?**
- [ ] **Solver reads a blank in the goal column as 0** (found 2026-12-22): when minimizing cost, an option with no cost
  typed is free and wins. By [[D86]] blankRoles a number nobody gave should point at itself. Lean: an error naming the
  row, as Shortest Path gives for a blank cost.

**With nothing marked uncertain, should Monte Carlo still run its samples when the inside draws random numbers?**
- [ ] **Monte Carlo mode for a composite whose randomness is inside it** (`runMonteCarlo`, `composite.ts`): the mode draws
  only inputs marked uncertain and, with none, runs one pass, so a simulation with RAND() inside has to use Data Table
  over a Run index instead. A proposal: with no uncertain input, run its samples anyway when the inside draws
  (a volatile card), each draw seeding RAND from the mode's seed so a run repeats. It changes what that mode answers.

**Should Staffing's In Time column be called On Time? (Doubt: only a name moves, but formulas read it.)**
- [ ] **Staffing's In Time column could read On Time**, to match its On-time share socket. A column rename moves what a
  saved graph's downstream cards read.

**Should A/B Test go on taking a fraction as a count, or say something?**
- [ ] **A/B Test takes a fraction as a count without a word** (a rate wired into Conversions computes; the math is valid, so left as it is 2026-11-12).

**Which development environment should check the Decision Matrix's bars? The item says to ask before starting.**
- [ ] **The plugin's breakdown bars in the app** (author 2026-09-29, queued as its own task): the Decision Matrix
  Bases View's Rankings view draws each option as a bar split into each criterion's signed contribution, with
  penalties hatched left of zero and a legend (`src/rankings-view.ts` and `styles.css` there). Bring that visual
  to the Decision Matrix node's card or popup, under [[B17]] typedValueModel and DESIGN.md; ask which dev
  environment verifies it before starting.

**Should the Script card offer Python? `out-of-scope.md` § 4, a line you revised on 2026-08-28, says "no Python, no packages, no second language".**
- [ ] **A Python option for the Script card?** (open question for the author, 2026-10-31; [[script-sandbox]]): JavaScript stays the default (no download, runs natively in the browser's sandboxed worker, and the Rust port gives no reason to change it). Python through Pyodide would suit spreadsheet and data users who know Python better than JS, at the cost of a large download loaded only when used, a slow first start and slower runs; as an option on the card or a pack, never a replacement. An embedded language (Rhai, Lua) would be sandboxed by construction but almost nobody knows one. A foreign document's scripts wait for a Run press whatever the language (`../tree/specs/computation/script-sandbox.md` § A document someone else wrote).

### Sources

**When a Composite's runs each ask a live card something different, should the card answer every run, one request each, instead of giving an error? (Doubt: this only replaces an error, but the error was chosen on purpose.)**
- [ ] **A live card that answers each run of a Composite:** today a card the runs ask different things gives an error
  (`../tree/specs/computation/live-connections.md` § One question per run). Settling each run's fetches before the next
  would answer them all, at one request a run.

**How should the canvas show many files going through one transform: a Composite mode or a region, and drawn as a stack or a ribbon? A stack needs a shadow, which `DESIGN.md` rules out at rest.**
- [ ] **Many things through one transform** (author 2026-11-09: a gap in Power Query and a milder one in LAMBDAs; each file of a folder trimmed before the files are stacked; it must read on the canvas as many in, many out; no widening of every socket to take Cubes). Found the same day: a Composite in By-Row mode already runs its inside once per item of a list of Frames and answers the list of results (probed: two files in, a Head that skips a row inside, two trimmed files out). It runs live or on Solve by its toggle since 2026-11-09 (the author: "By Row works… needs a toggle for live/on refresh and that gets us 95% of the way there for now"). The folder case runs end to end: Local File's `files` output gives a row per file, a live By-Row Composite transforms each and answers a Cube with a table per row, typed as one, and Unnest stacks it (`localFolder.test.ts`). The card says how many passes it ran. Still open, the author's call on the look: a ribbon into the card or the card drawn as a stack would say many in, many out at a glance, but a stack needs a shadow or a second outline, which `DESIGN.md` § Elevation (flat at rest) rules out as it stands; and a pager inside the drill-in for which item is shown; and inside, the row has to be unnested by hand before the first transform. The author's calls: a Composite mode or a region on the canvas, live or held, and whether the bundle is a Cube with a column of tables or a kind of its own.

**When Web Source can't read what it fetched, should it answer an error, as Local File does, instead of a blank?**
- [ ] **Web Source's failures:** Web Source answers blank with the card's status in error for a workbook it can't read, where Local File answers the error itself; every Web Source failure does, so it is one call for the card.
  From the workbook reader's item, [`queue/engine.md`](queue/engine.md) § Risks.

### Charts

**Should a month with no value keep its place on a one-series chart, drawn as a gap? (Doubt: whether a chart's drawing counts as a function's answer.)**
- [ ] **A row whose value is blank vanishes from a one-series Line, Area, Column or Bar chart** (found 2026-12-22): March with no
  sale isn't on the axis at all, so February sits beside April, while the same table with a second series keeps it as a gap.
  Lean: keep the label and draw the gap. That moves saved charts, and the axis of a Line over months the most.

**In a 100% stacked Area, what happens to negative values: share them by absolute size, or refuse the mix? (Doubt: whether a chart's drawing counts as a function's answer.)**
- [ ] **A 100% stacked Area with negative values** draws its shares over the signed sum, so a band can pass 100% (found
  2026-12-22). Stacked bars by share of the absolute sum is one answer; refusing the mix is the other.

**Should Spectrum's table name its columns, so a chart plots frequency against magnitude without being told? (Doubt: the item offers no fix, and named columns change what the card gives.)**
- [ ] **A Spectrum (FFT) table charts its phase as noise**: its `[frequency, magnitude, phase]` rows have no headers (by spec, `tree/specs/computation/shared-kernels.md`), so a Chart reads `Col1`–`Col3` and plots phase beside magnitude; the poster graph names `x=Col1;y=Col2` by hand (`scripts/site-shots/posters/signals.txt`).

### Canvas and chrome

**After a cable goes dashed because its type changed, should it stop passing its value until you accept it, and stay dashed after a reload? (Doubt: it changes what the cards after it work out.)**
- [ ] **Ghost cables across reload and value passing** (`tree/specs/canvas/react-flow-surface-contract.md` § Ghost cables): ghost state is currently view-only, so a reload turns every ghost solid, and type-change ghosts still feed mismatched values downstream. Choice: persist dashed ghost state and let only splice ghosts pass values (type-change ghosts stay silent until accepted), or keep current behavior.

**How should a collapsed card's pill list several cables on hover? (Doubt: the item says it needs a design, and no rule gives one.)**
- [ ] **A collapsed card's input pill lists every cable on hover**, not just the first (after the Obsidian work; needs a design). The same note floats a Conduit that bundles into a Cube.

### Site and demo video

**Should the website's light/dark button leave the app's own mode alone?**
- [ ] **C3 brandGoldChrome, the site's own light and dark.** Open for the author: the site's light/dark toggle (`siteNav.tsx`) writes the app's own saved mode,
  so switching the site switches the app; the leaf says "the page's light / dark mode", so ask whether the site keeps its own.
  The palette half of C3 is built (`56ca955b`).

**Should people be able to follow Solenoid by RSS or email, besides Bluesky?**
- [ ] **No way to follow along but Bluesky:** an RSS feed of releases or an email signup. (A changelog page is parked in [`deferrals.md`](deferrals.md).)
  From the site review, [`queue/site.md`](queue/site.md) § Site and demo video.

## Look: something built that needs the author's eye

### Gantt, Schedule and the cards hidden until their review

**Look over Gantt and Schedule. Unhiding them is an agent's work once you say yes. Four Schedule questions are under Answer.**
- [ ] **Author review of Gantt and Schedule** (cards, the Chart Builder target and
  `../tree/specs/computation/schedule-and-gantt.md`), alongside the two Schedule lines below; then unhide
  them and the `product-launch-gantt` seed.

**Look over Earned Value.**
- [ ] **Author review of Earned Value** (card and spec); then unhide it.

**Look over the Choice Ladder and say what stays.**
- [ ] **Author review of the Choice Ladder** (author 2026-10-29): it was built with little author attention and needs a pass through its node, figure and spec (the ladder figure bullets in `../tree/specs/computation/chart-figures.md`, and `../tree/specs/computation/frame-analysis-verbs.md` § Choice Ladder) to sort out what stays. The spec prose there hasn't had the readability pass ([[spec-prose]]). Open idea from the inbox: an option that earns back a rough cost (political capital) could enable options that need it, so order in time matters; wait until a real plan needs it.

### Canvas and chrome

**You said on 2026-12-15 "let me live with it for a bit". Are the header labels strong enough now, or should dark mode go to 62%?**
- [ ] **`--mix-ink` (55%, the color's share toward `--text`) for header labels on the new OKLCH header bands** (author 2026-12-15: "let me live with it for a bit"). Tried 2026-12-15 against every Default slot's header band: dark has room (62% keeps every label at 4.9:1 or better, vermilion lowest; 70% at 4.5:1), light doesn't (55% is already 3.2 to 4.2:1, lime lowest; 62% drops lime to 2.75:1). The proposal was 62% in dark, 55% in light, one number per theme like `TINT`.

**Turn your S25+ sideways: is anything cut off on the right, and are the corners and controls the right size?**
- [ ] **Sideways phone: verify on the S25+ (2026-10-04, untestable headless):** the scale watchdog against the right-side
  cut-off, the fullscreen chrome zoom and its 18px corner inset ([[layout-chrome#Phones in landscape]]). 
  Also on the phone: a pinch whose leftover finger lifts on a card no longer selects it (fixed by reading, untested headless).
  *The open asks are in [`queue/app.md`](queue/app.md) § Canvas and chrome.*

### Sources

**Try a web address ending in `.xlsx` in Web Source on the desktop app, or say an agent may build the desktop app to try it.**
- [ ] **Try a desktop Web Source on an `.xlsx` address** (the `binary` `net_fetch`, `src-tauri/src/net.rs`): it
  compiles and passes the shell's lints and tests in CI (Rust supply chain, 2026-11-12), but no one has run it.

**Try reading a folder pattern in Local File on the desktop app, or say an agent may build the desktop app to try it.**
- [ ] **A whole folder as one table, on the desktop:** untested in a desktop build (the folder walk runs on Tauri's `readDir` there).
  The rest is in [`queue/app.md`](queue/app.md) § Sources.

### Site and demo video

**Read the site's copy.**
- [ ] **Author reviews the site copy.** An agent pass (2026-09-23) brought every page to DESIGN.md §7;
  the Packs and Examples pages now render from the pack definitions and the seed list.

**Listen to the soundtracks, and say where each cut goes.**
- [ ] **Author review before publishing:** listen to the synthesized soundtracks (the agent checked them by numbers
  only) and pick where each cut goes: the app tour (landing page, README, release notes), the one-minute Obsidian
  cut (the plugin's README and community listing, the `/obsidian` page).

## Do: only the author's hands, accounts or machine can

### Formulas and functions

**In Excel, what do `=INT(123456789-0.0000004)` and `=MOD(123456789-0.0000004,1)` answer? With Excel's answer in hand the rest is an agent's work (A5 excelParity, ratified).**
- [ ] **INT cuts the raw binary number** where TRUNC and the rounding functions read 15 digits (found 2026-12-22):
  `INT(123456789 - 0.0000004)` is 123456788 here, and 123456789 in Excel 2003 and 2007 by three users' reports
  (Google Groups, "INT defect", 2009). Excel's recorded answers hold no INT case that tells the two apart; try it in
  Excel, with MOD, which is built on INT.

**Run the next function workbook in Excel and commit what it answers.**
- [ ] **The next Excel round trip:** an agent adds the cases first: basis 1 across a 29 February, and the 30 cases that were too large, and
  what IronCalc 0.10 fixed that no record tries (2026-12-30): HOUR, MINUTE and SECOND 0.4 s before the hour (`1/24-0.4/86400` is
  0, 59 and 59 here, while TEXT says `01:00:00`), and at 12:29:59.6; `TIME(1,32768,0)`; LARGE and SMALL at k 1.5, 2.5, 0.5
  and TRUE; the IM functions at 0 and past 1E308; PMT, FV and PV at a rate of 1E-12; `CHISQ.INV(0,3)`, `F.INV(0,2,3)`, `BETA.INV(0,2,3)`; `SKEW.P` of two
  numbers; SORT (it has no cases at all).
  The work before it is in [`queue/paper.md`](queue/paper.md) § Formulas and functions and § Engine and tooling.

**In a current Excel 365 (Formulas › Calculation Options › Compatibility Version 2), what do these answer?**
- [ ] **How the latest Excel counts emoji** (2026-12-29; the author's laptop has an older Excel): Solenoid answers by Microsoft's
  description, whose one worked example is `LEN("😀")` = 1. Ours: `LEFT("😔😄a",2)` 😔😄, `MID("😊a😊b",2,1)` a,
  `FIND("b","😊a😊b")` 4, `SEARCH("?b","😊b")` 1, `REPLACE("😊ab",2,1,"x")` 😊xb, `LEN("👨‍👩‍👧")` 5. Also whether
  `COUNTIF(range,"?")` counts a cell holding 😊: Microsoft doesn't list COUNTIF, so a `?` there still takes half an emoji.

**Run the REGEX cases in a current Excel 365.**
- [ ] **The REGEX cases:** run the 388 REGEX cases in a current Excel 365, which has the functions the workbook round's Excel lacked (they're `untestable` only for that version; it also settles REGEXTEST's 2 bugs).
  From Honest ways to read closer to Excel, [`queue/engine.md`](queue/engine.md) § Engine and tooling.

### The decision tree

**Read `out-of-scope.md` and ratify it, or mark what's wrong.**
- [ ] **Ratify `out-of-scope.md`** (DRAFT since July, no ARR anywhere in it) — the deferral
  review's standing ask. Test 3 / §3 / §11 already read the author's 2026-09-01 order
  (collaboration IN); the rest is still the agent's inference awaiting the author's word.

**Ratify the tree with an agent present.**
- [ ] **The ARR pass over the tree** (author-present) — early in a release, before the track
  work adds rules: walk `python3 tools/dte.py tree` and ratify node by
  node (`docs/dte.md` § Solenoid practice; `archive/1.4-plan.md` D3).

**Ratify the next leaves: the rest of ring B, then C.**
The tree is the author's to ratify: 80 leaves, each a product call that follows from its parent; mechanics live in
specs.

- [ ] **Author ratifies the tree, one leaf at a time**: A1, A5, A6, B1, B2, B3, B7, B20, C17, C80, C88, C114, D62
  and E10 are ratified. Next: the rest of ring B, then C. Ratifying adds the ID to `OWNER_RATIFIED` in `rules.test.ts`.

**Write the scope boundary in your own words.**
- [ ] **Author places `tree/decisions/inbox/scope-boundary.md`** (proposed ring A); then `out-of-scope.md`'s 13
  categories become B leaves and that doc goes.

**Nothing to do yet: the ids are renumbered once the tree is ratified.**
- [ ] **Renumber the tree once it is ratified** (author 2026-10-30): `python3 tools/renumber_tree.py` closes each ring's id gaps (most ids change) and rewrites the `[[ID]]` citations; run it as a commit of its own, then hand-check the bare id mentions it lists outside `docs/archive/`.

### Builds and releases

**At release, before the merge into main:**
- [ ] **Build the shipping module with `npm run build:wasm:opt`** before develop merges into main (the author's step): develop commits it unoptimized (`wasm-opt` is opt-in), about 6% bigger raw.

**Read the 2.0 plan and say what is in.**
- [ ] **Walk `2.0-plan.md`.**

### Platforms

**Have an agent on your Windows machine fix HTML Page windows.**
- [ ] **HTML Page windows fail on Windows** (for a local Windows agent, author 2026-12-08; `tree/specs/documents/dashboards-and-html-pages.md` § Page windows, `src-tauri/src/page_window.rs`). Works on Linux, dev and release builds (tauri-driver probe). On Windows, HTML Showcase → Open in Window, demo vault on: the first preview opened a blank window that wouldn't close and hung the app (graphs stuck at "loading 100%"), since `page_window_open` was a sync command, which deadlocks WebView2 when it makes a window; with the commands `async` (`03f82ebaf`) it no longer hangs but fails: *"Couldn't open the page's window: runtime error: failed to create webview … The group or resource is not in the correct state to perform the requested operation"* (HRESULT `0x8007139F`, WebView2's `ERROR_INVALID_STATE`). Suspects, unchecked, likeliest first: the page window built without `main`'s `additionalBrowserArgs` (`tauri.conf.json`) while sharing its user data folder, which WebView2 refuses with exactly this code (a static review, 2026-12-10: give the page window `.additional_browser_args(...)` matching `main`, or its own `.data_directory(...)`); then the page window asking WebView2 for an environment whose options differ from the main window's while sharing its user data folder, which WebView2 refuses with this code (its custom scheme registration, its own handlers; compare the two windows' environment options, or give the page window its own data directory), building it off the main thread (try `run_on_main_thread` from the async command), the decorum plugin's hooks on a second window, or the scheme's Windows form `http://solpage.localhost`. The seal's checks (every app command refused to a non-`main` webview, no capability, CSP, navigation lock) must still hold after the fix; re-run the probe the spec's Tests line describes.

**Try the Windows build.**
- [ ] **The Windows build is untested** since the 1.6 desktop changes, and of 2026-12-22's file handling only the registry entries and the exe swap were tried, under Wine. To try on Windows: Open with on a `.json` and an `.xlsx`, with the app closed and open; an update from one preview to the next; a folder rename in the tree.

**Have an agent on your Linux machine build the Android app and walk the plan's phases. `android.md` says it already runs on your phone (2026-11-04), so the title is behind.**
- [ ] **First build, by a local agent on the author's machine** (prepared 2026-11-04): `android.md` § Plan for the local agent, phases 1 to 7. A Play Store release would need the Storage Access Framework in place of All files access.

### Performance

**Record a popup resize in your Chrome's Performance panel, on a 366 by 41 frame. The fix waits for that measurement.**
- [ ] **Popup resize feels laggy again in real Chrome (author 2026-11-02)**, noticed after the zoom control landed; headless Chromium shows no difference between `99bdfcb9` (the resize fix) and `36819d3f` (zoom) and can't measure it (its steps are ~60 ms software paint). Leads, each tried once in headless and inside the noise there: the `.table-popup` size container costs a second style pass per step (~6 ms per step without it, ~12 with); replacing it with width flags set on the card helped only when nothing read the card's width per step (no ResizeObserver, no `clientWidth` in a layout effect; the grip's `size.w` works); `useHeaderHeightVar` rewrites `--header-h` every step (guard it to changes); the auto-growing column-name textareas against plain inputs; reverting the zoom control's body wrapper. Needs a measurement in the author's Chrome (Performance panel, a 366×41 frame) before any of these lands.

**Nothing to do yet: the zoom control comes back once the lag above is fixed.**
- [ ] **Popup zoom control (author 2026-11-02), pulled for now**: a − 100% + control in the Table, Cube and Chart popups' header that applies CSS `zoom` to everything under it, one shared setting (`popupZoom`, 70% to 200%). It landed as `36819d3f` and was reverted while the resize lag above is open, since the author noticed the lag after it; reverting that commit's revert restores it whole.

**Pan a large graph on the XPS 15 and in the Linux desktop app, and say how it feels.**
- [ ] **Unmeasured on the author's XPS 15 (UHD 630) and in WebKitGTK**: the pan layer is Chromium-only, so the Linux desktop build pans as before.

### Obsidian and TaskNotes

**Release the plugin that carries Knap notes to the community store, if it isn't there yet (not checked). The note and the page are an agent's work after that.**
- [ ] **Knap notes on show:** a `knap: true` note in the demo vault and on the `/obsidian` page, once the plugin
  release carrying it is in the community store (the demo vault installs from there).

**File these pull requests and issues from your GitHub account. Dropping each workaround as it lands is an agent's.**
- [ ] **File the Knap upstream PRs** (`knap-upstream.md`, re-verified on 0.6.0): the typed-value
  bug first (its two remaining repros, `slice` singletons and `set`), then whitespace control,
  filters in comparisons, the `sort` parameter; the API asks as issues. Retire the noted
  workarounds as each lands.

### Engine and tooling

**File these pull requests from your GitHub account. Dropping each patch as it lands is an agent's.**
- [ ] **Upstream the interim patches** (`crates/vendor/interim/PATCHES.md`, 11 of them): file each as a pull request on conradludgate/interim, the three bug fixes (1, 8, 10) first; drop each from the list as it lands, and once all have and a release carries them, depend on the release and delete the vendored copy.

**Set up the repository for the Rust chrono-node.**
- [ ] **chrono-node in Rust, as its own repository** (author 2026-11-01, the author sets it up): seed it from `relative_date.rs` and `fixtures/core/relative-dates.json.gz` as they stood before `relative_date.rs` moved to interim (git history), the fixture as its conformance suite. Solenoid moves to it only if it reads better than the patched interim.

**Publish the command-line runner to npm: your account and the package's name.**
- [ ] **Headless runner, the npm package:** publish it to npm (author's account and package name; a package.json for dist-cli/ with `bin`).
  The `package.json` is an agent's to write once you give the name. The rest is in [`queue/paper.md`](queue/paper.md) § Engine and tooling.

### Cards, packs and seeds

**Put `unit-flow.seed.json` and `unitFlowSeed.test.ts` from your backups folder into the repository. Neither is in git's history. Rebuilding the example is an agent's work after that.**
- [ ] **Bring the Unit Flow example back**: restore or rebuild it from `../backups/unit-flow.seed.json` and `../backups/unitFlowSeed.test.ts` (outside the repo) with Value Inputs; the test pinned unit-flow's captioned behaviors A to J.

### Gantt, Schedule and the cards hidden until their review

**Export the two seeds' plans from Microsoft Project.**
- [ ] **Project-exported goldens** (author): export MSPDI from a Project trial / 2024 for the two
  seeds' plans and drop them in `crates/solenoid-schedule/tests/corpus/` as `project-*.mspdi.xml`; the parity test
  picks them up; name any disagreement in `divergences.json`. Until then the corpus is authored.

### Site and demo video

**Add the site to Bing Webmaster Tools, and `solenoidngc.com` if you want it.**
- [ ] **solenoid-ngc.com follow-ups (author):** Google Search Console has the domain and its sitemap (2026-10-08).
  Left: Bing Webmaster Tools (skipped for now; Import from GSC needs no DNS). Optional: `solenoidngc.com` as a redirect.

**Switch the Bluesky handle. Changing the link the same day is an agent's.**
- [ ] **Bluesky handle `@solenoid-ngc.com` (author, later):** Bluesky Settings → Account → Handle → I have my own domain →
  DNS panel; add its TXT record (`_atproto`, `did=did:plc:…`) in Vercel's Domains → DNS Records, then Verify. (Or serve
  the bare DID at `public/.well-known/atproto-did`.) The switch frees `solenoid-ngc.bsky.social`, so links to it break:
  change `BLUESKY_URL` in `siteNav.tsx` to `https://bsky.app/profile/solenoid-ngc.com` the same day.

**Sign interoperable.md once a couple more tools have.**
- [ ] **Sign interoperable.md (author, once a couple more tools have signed):** the author opens the pull request on
  kepano/interoperable from their own fork and commits (its CI closes any pull request with a Claude `Co-Authored-By`).
  Add `- [Solenoid](https://solenoid-ngc.com/)` to their signers list after SilverBullet, upload
  `assets/solenoid-wordmark-mono.svg` as `site/assets/solenoid.svg`, tick "Downloadable software" in the template.
  Checked against their build on 2026-12-08; reread their README first, the steps changed that day.
