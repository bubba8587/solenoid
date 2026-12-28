---
aliases: ["Function records"]
tags: [spec, computation]
---
<!-- [[A5]] -->
<!-- [[A5]] excelParity; covers: scripts/function-records/*.ts, scripts/function-records/plans/*.ts -->

# Spec: Function records

Serves [[A5]] excelParity. This spec defines the per-function parity records stored as Cubes, covering record structure, case selection, value notation, comparison rules, Excel workbook round-tripping, and readiness criteria.

Every function Solenoid computes has one record listing its test cases alongside Excel's result, Solenoid's result, the kind of truth that settles each case, a verdict, and any citation explaining a difference. The Function Reference displays each function's record in the Cube popup.

**MUST:** Every function's results are verified against a single record for that function, listing its cases with Excel's result beside Solenoid's and explaining every difference. Excel's result in a record is exclusively what Excel computed when opening and saving the case; values copied from documentation, remembered, or produced by another program are never recorded as Excel's. Every function is tested with the same argument-driven edge grid, and a missing result is never hidden: it is `untestable` with the precise reason Excel's engine can't run the case, or `pending` until Excel answers it. A difference from Excel is accepted only as equivalent under a written rule, as an intentional divergence citing the decision leaf, or as a known bug citing its backlog line. Functions absent from Excel still receive a record settled by Solenoid's own rules or an external reference.

- **Files and scope:** Records live under `fixtures/functions/` (one file per function plus the generated summary `fixtures/functions/index.json`), the workbook generator, harvester, importer, comparison engine (`compare.ts`), and Solenoid runner (`run-solenoid.ts`) live in `scripts/function-records/`, and the app loads records via `functionRecords.ts`. The records format, Solenoid runner, verdict engine, importer, and workbook round trip are built; the readiness check and organizing families beyond Text are tracked in `docs/queue/paper.md` § Engine and tooling.

```mermaid
flowchart LR
    src["the existing tests,<br>IronCalc's workbooks,<br>the edge grid"] -->|"harvest cases:<br>formula and inputs only"| rec["a function's record<br>(a Cube, one file)"]
    rec -->|"generate"| wb["a few workbooks,<br>a row per case:<br>each case a live formula"]
    wb -->|"opened, recalculated<br>and saved in Excel"| saved["the saved workbook"]
    saved -->|"the importer, which<br>refuses a file Excel didn't save"| rec
    rec -->|"the one run, once every<br>family is organized"| ours["Solenoid's answers"]
    ours --> rec
    rec --> verdict["a verdict per case;<br>the record is ready when<br>nothing is unexplained"]
    rec --> view["the Function Reference<br>shows it in the Cube popup"]
```

## What a record holds

- **File naming and family grouping:** Each function has one file at `fixtures/functions/<NAME>.json`, where `<NAME>` matches the formula spelling (such as `STDEV.S.json`). Every non-refused name in the core call table (`data/call_traits.json`) and every pack function gets a record. A function's family matches the top-level Add menu group of its Function Reference node (so TEXT and VALUE belong to Output and LEFT belongs to Text); functions without a node belong to "Formula only". Review proceeds per family; Excel answers every family in one workbook (§ Getting Excel's answers).
- **Cube format:** Each record file is Cube Input JSON (an array of objects) so Cube Input and the Cube popup load it directly without custom parsing ([[frame-model#Frames and Cubes]]). Columns remain untyped and all recorded results are stored as text so no column asserts a single type across heterogeneous cells.
- **One row per case:** A record file is its cases, one top-level row each, so the Cube opens on the cases themselves with nothing to drill through. A record whose cases fall in more than one group gives every row a `group` key naming its group (for example, "Examples" or "4. ignore_empty"); a record of only "Examples" has no `group` column at all. A group's kind follows from its name: a numbered name ("1. text") sweeps one argument across the edge grid, and "Examples" and "Sweep" hold harvested cases. Harvested cases belong to "Examples", except sweeps exceeding 200 cases from a single source worksheet for one function (such as IronCalc's ROMAN across 1 to 3999), which go into "Sweep" to keep "Examples" scannable. The record tools read a file's rows as its groups and write them back a row to a line (`groupsOf`, `rowsOf` and `recordText` in `records.ts`), so a diff names the cases that changed.
- **Case rows:** Each case row has these keys beside its `group`:
  - `formula`: Formula in Solenoid syntax without a leading `=`. This is the canonical input because empty argument slots (`TEXTJOIN(",",,"a")`) exist only in formula text.
  - `env`: Named input bindings formatted as `name=value` in Solenoid notation (such as `b=blank:` or `xs=list:num:[1, 2, 3]`), or blank when the formula reads no names.
  - `excel`: Excel's result in Excel constant notation (below), left blank until written by the importer.
  - `ours`: Solenoid's result in Solenoid notation (below), left blank until written by the Solenoid runner.
  - `expect`: Expected result in Solenoid notation for `rule` or `reference` cases (stating the cited leaf's or reference's result), written only on those rows; an `excel` case's expectation is the `excel` column.
  - `truth`: Kind of truth settling the case (below), left blank while awaiting Excel's result.
  - `verdict`: Comparison verdict (below), left blank until both results are populated.
  - `cite`: Decision leaf, spec anchor, or backlog bug line explaining any non-`same` verdict (or named equivalence rule), left blank for plain `same` verdicts.
- **Shared formula syntax and `env` cells:** Case formulas use the syntax shared by Excel and Solenoid so the exact same text runs in Excel workbooks. Because Solenoid formulas have no array literals, error literals, or escaped quotes ([[formula-language#Lexical grammar]]), lists, matrices, and strings containing `"` pass through `env` names, and errors are produced by expressions (`NA()`, `1/0`). Names in `env` never collide with Solenoid constants (`e`, `pi`, `tau`, `phi`). In generated workbooks, each `env` binding is a defined name pointing to cells holding its value: one cell for a scalar, a single row of cells for a list ([[D85]] columnsStayColumns), a block for a matrix, and an empty cell for a blank. Binding to worksheet cells rather than defined-name constants is required because Excel evaluates cell references differently from inline literals (`SUM(A1)` with cell A1 containing `"5"` returns 0, whereas `SUM("5")` returns 5), and cabled Solenoid values correspond to cell references.
- **Deduplication:** Two cases whose formulas differ only in whitespace between tokens and whose `env` bindings match are merged into one case, keeping the first spelling encountered.
- **UI integration and non-duplication:** Clicking a function's parity mark in the Function Reference's Excel Coverage tab opens its record read-only in the Cube popup (`functionRecords.ts`), while functions whose `fixtures/functions/index.json` entry is absent or empty show a plain non-clickable mark. Where Excel's engine has run any of a function's cases (a `same`, `bug` or `unexplained` case, or one of the reasons; `extends` and `untestable` cases say nothing either way), its row's mark follows those answers rather than the card's declared parity: `=` when every answered case is `same`, `≠` (in the dim ink, not a warning) when differences on purpose (a reason verdict) are the only difference, and ⚠ with the count of `unexplained` and `bug` cases when there are any. A function without a record takes its cards' declared parity, a declared difference showing `≠`, since the card's page tells why. The tab's legend counts functions the same three ways. When building the display Cube, `functionRecords.ts` keeps non-empty `env` arrays as compressed Cube list cells (`[N× List]` chips with hover preview and drill-in) while turning empty arrays into blank cells (`null`), and shows the `group` column only where the record has groups and `truth` and `expect` only where a rule settles a case (`buildRecordCube`). Records never duplicate facts already declared elsewhere (argument roles and empty-slot behavior in `data/call_traits.json`, date classes in `date_values.rs`, unit classes in [[unit-flow]], and family lists such as text-refusing aggregates); the Function Reference renders those declarations beside the record directly ([[engineering#One declaration per fact]]).

## The kinds of truth

Each case is settled by exactly one value in `truth`:

- `excel`: Excel's result imported from an Excel-saved workbook. Only the importer writes `excel`, and never from any other source.
- `rule`: A Solenoid decision settling the case when Solenoid intentionally diverges from Excel or when Excel cannot express the case (such as a Solenoid-only function or a value with a unit); `cite` names the decision leaf.
- `reference`: An external reference settling a function Excel lacks (such as SciPy for a statistical function); `cite` names the reference and call.
- `past`: Only Solenoid's previous result is known (used initially for cases harvested from frozen fixtures), never counting as proof of correctness.

Values from Microsoft documentation, memory, or third-party spreadsheet clones never count as Excel results; cases originating from them enter the record with formula and inputs only so Excel's result comes from the workbook round trip.

## Writing Excel's answers

The `excel` column stores Excel's result in Excel constant notation without type tags, reflecting Excel's four native value types (number, text, logical, error) and lack of a separate date type:

| Excel's answer | Written as |
|---|---|
| a number | its digits as the saved workbook stores them, `0.32992582866978502` |
| text | in double quotes with an inner quote doubled, `"a""b"` |
| a logical | `TRUE` or `FALSE` |
| an error | its code, `#N/A` |
| a spilled array | an array constant, columns split by `,` and rows by `;`: `{1,"a";TRUE,#N/A}` |

In Excel, dates are numbers (recorded as serials), formulas never return blanks (an empty return displays as 0, so no blank notation exists), and complex numbers are text (so `IMSUM` produces `"3+4i"`).

## Writing Solenoid's answers

The `ours` column stores what the app produces as `kind:value` using Solenoid's value model ([[socket-lattice]]):

| Solenoid's answer | Written as |
|---|---|
| a number | `num:` and the shortest digits that read back to the same number, `num:0.1`; the four non-finite forms `num:-0`, `num:inf`, `num:-inf`, `num:nan` |
| a date | `date:` and the calendar day, `date:2024-03-05`; with a time of day, to the millisecond, `date:2024-03-05T12:00:00.000` |
| text | `text:` and the text quoted as Excel quotes it, `text:"a""b"` |
| a logical | `bool:TRUE` or `bool:FALSE` |
| an error | `err:`, the code, and the message the app shows, quoted: `err:#DIV/0! "Divide by zero"` |
| a blank | `blank:` |
| a list | `list:`, its family's kind, and its items untagged: `list:num:[1, 2.5]`, `list:text:["a", "b,c"]`, `list:date:[2024-03-05, 2024-03-06]` |
| a matrix | `table:`, its family's kind, and its rows, which may differ in length: `table:num:[[1, 2], [3]]` |
| a complex number | `cx:`, the real part, the imaginary part's sign and digits, and `i`, both parts written as a number is, never rounded the way the app shows a complex number (`format_cx` keeps four digits): `cx:1.5-2.25i`, `cx:0+1i`, `cx:3+0i` |
| a value with a unit | `unit:`, the value in base SI, its dimension's symbol, and the unit it shows in when it has one: `unit:5000 m as km`; a pure ratio is `unit:5 ratio` |
| a LAMBDA | `lambda:` and its formula, `lambda:LAMBDA(x, x+1)` |

Precision and canonicalization rules:

- **Homogeneous lists:** Each list declares a single family tag so its items stay untagged. Only `blank` and error entries (`#N/A "message"`) may appear alongside any family's items. Date lists hold only dates, blanks, and errors because mixing dates with other types is refused ([[C137]] datesNeverSerials).
- **Mixed lists as findings:** A list never mixes kinds ([[value-semantics#The kinds]]), so an output that does is a bug: it serializes as `list:MIXED:[num:2, text:"a"]` (with per-item tags) and receives the `unexplained` verdict until fixed, or `bug` while its case cites the backlog line that takes it up.
- **Dates by calendar day:** Dates serialize by calendar date rather than serial number because Solenoid omits 29 February 1900 ([[C44]] dateSerials), keeping pre-March-1900 serial differences visible.
- **App-level errors:** Core Formula.js-style errors serialize as the Solenoid errors displayed by the app, omitting graph provenance metadata (origin and file reference, [[error-values#Producers and provenance]]).
- **Omitted-argument marker:** The core's omitted-argument sentinel (`Undef`) should never escape as a result; if it does, it serializes as `undef:` with verdict `unexplained`.
- **Uniform text quoting:** Every text value uses the same quoting rule so embedded commas, brackets, or quotes never break list parsing.

## Comparing the two answers

Comparison dispatches on Solenoid's value kind. A pair that matches directly gets verdict `same`; a pair matching under a documented equivalence rule gets `same` with that rule in `cite`; all other pairs count as differences.

- **Numbers:** Numbers match when they agree to 15 significant digits, matching Excel display precision and Solenoid comparisons ([[formula-language#Scalar operators]]): they round to the same 15 digits, or differ by less than a unit in the 15th, so two answers either side of a rounding boundary agree. Any looser tolerance (such as for iterative solvers) counts as a difference unless `cite` names the governing rule.
- **Dates:** A Solenoid date matches an Excel number when converting the calendar day into Excel's calendar serial equals Excel's number (to the millisecond for times of day). Dates before 1 January 1900 have no Excel serial, so Excel's error is settled by [[date-values#Days before 1900]]. A function whose date class declares a date return (`class_of`, [[date-values#Functions]]) returning `num:` is always a difference regardless of numeric equality.
- **Text and logicals:** Text and logical values match only on exact equality.
- **Errors:** Errors match when codes are identical or when Solenoid's code refines Excel's code according to the single mapping table in [[error-values]] (#DOMAIN!, #CONV!, and #OVERFLOW! for Excel's #NUM!; #SYNTAX! for Excel's #VALUE!). Error messages are ignored because Excel provides none.
- **Blanks:** A Solenoid blank never matches Excel's 0 automatically; accepting that difference requires a `cite`.
- **Lists and matrices:** A list matches a single-row or single-column Excel array with matching items in order, and a matrix matches a 2D Excel array with matching rows, while the `excel` column preserves Excel's spill orientation.
- **Complex numbers:** A complex number matches Excel text when parsing that text under complex grammar agrees to 15 significant digits in both real and imaginary parts.
- **Units and LAMBDAs:** Values with units and LAMBDAs have no Excel equivalent, so their cases use `rule` truth and compare against `expect`.

## Explaining a difference

A case whose answers differ is explained, where a written rule accounts for it, by `explain.ts` after every run; the rule's sentence becomes the case's `cite`, and the Excel Coverage cube shows it word for word, so each sentence reads on its own to a person and names the spec or leaf that decides it. This section is the home of every rule; the cube holds only each case's result and its pointer here. A rerun recomputes every sentence the module wrote and keeps any other `cite` (one written by hand, which must point at a spec section, a leaf or a backlog line). The rules, in the order tried:

- **Excel lacks the function** (`untestable`): Excel answered `#NAME?` though no input was `#NAME?`, so the Excel that ran the workbook doesn't have the function yet (the REGEX functions).
- **No Excel answer** (`explainUnanswered`): a case Excel never answered is read by why the workbook generator leaves it out: Excel refusing the formula is `same` where Solenoid refuses too and `extends` where Solenoid answers; a value, constant or function Excel doesn't have, or a Solenoid-only function, is `extends`; a cell reference is `scope` ([[excel-divergences#Names]]); any other reason (too large, recalculating, positional, too long, before Excel's calendar) is `untestable` with the generator's reason as its sentence; a case the generator would send is `pending`.
- **A refused mode** (`scope`): the message says a mode isn't supported, as XLOOKUP's and XMATCH's wildcard and binary modes ([[B16]] oneFormulaSurface).
- **Both refuse** (`same`): where Excel refuses an input, any refusal counts ([[excel-divergences#The parity mark]]); so does a blank where Excel refuses.
- **Approximations** (`same`): a function both compute by series, iteration or least squares (the distributions, GAMMA, ERF, the finance and depreciation functions, COMBIN and its kin, the regressions) agreeing to 10 significant digits or within 1e-10, item by item for a list answer. A distribution deep in a tail, over a million terms or at an ill-conditioned point agrees to 8 digits. A root search (IRR, XIRR, MIRR, RATE, YIELD, ODDFYIELD, ODDLYIELD) agrees within 1e-8 relative, as Excel's XIRR documents its own tolerance (0.000001 percent), or with both answers under 1e-6 at a double root. A sum that cancels (NPV at its own rate, a complex function's real part) agrees when both answers are under 1e-9.
- **Floating point** (`same`): a function on libm (the trigonometric and hyperbolic functions and their inverses, EXP, LN, LOG, POWER, SQRT, MOD, TIME, the IM functions) agreeing to 6 digits, or both under 1e-9: Solenoid's is correctly rounded ([[rust-core#The Rust is the spec]]), where Excel's loses digits near a zero, a pole or a large angle.
- **One kind** (`type`): Solenoid refuses an answer that would mix kinds with `#TYPE!` where Excel answers a mixed range ([[value-semantics#The kinds]]).
- **Kept approximations and conventions** (`convention`): BESSEL's polynomial approximations agreeing to 4 digits ([[excel-divergences#Scalar math]]); NPV with a blank period ([[excel-divergences#Finance]]); Excel's 29 February 1900 ([[excel-divergences#Days before 1900]]); CONVERT's millimetre of mercury ([[excel-divergences#Text and number parsing]]).
- **Refusals by their message** (`shape` for a table, `scope` for a retired name or a size cap, as each cites): a ported function given a 2-D table ([[formula-language#The dispatch ladder]], step 9), a name with a current replacement (`Use XMATCH`, [[B16]] oneFormulaSurface), a count of periods past 1,000,000 ([[excel-divergences#Finance]]), and Excel's `#NULL!` as an input, which reads as `#VALUE!` here ([[error-values#The codes]]).
- **An input read Excel's way** (`blank`, `text`, `date` or `logical`, by the input read): the case is rerun with one kind of input read as Excel reads it, and if that alone gives Excel's answer (exactly or as an approximation above), the leaf that reads it otherwise is the reason: a blank as 0 (an empty slot included, [[D86]] blankRoles), a blank cell inside a list as 0 ([[D86]] blankRoles), text as the number it spells (each quoted number on its own, [[C10]] socketLattice), a date as its serial (a `DATE(...)` literal included, [[E20]] pointError), a list's blank dropped as Excel drops an empty cell ([[C24]] arraySemantics), and a line break as the single `\n` the workbook stores. Then every reading at once, citing each.
- **A blank input, a blank answer** (`blank`): a blank in data is missing, so the answer is blank, where Excel reads 0 ([[D86]] blankRoles, [[C24]] arraySemantics); item by item in a list, a blank where Excel has its blank's 0, `""` or a refusal.
- **An error argument** (`error`): the first top-level error argument answers that error once, where Excel repeats it over another argument's list, reads it as a criterion, or never needs it ([[formula-language#The dispatch ladder]], step 8).
- **Full-Unicode CHAR and CODE**, **days before 1 March 1900** (an input, a `DATE` literal or the answer), and **ragged lists padded with blanks where Excel pads #N/A** (`convention`, `date` and `shape`): the divergences in [[excel-divergences]] and [[C24]] arraySemantics.
- **A logical** (`logical`): Solenoid computes on TRUE as 1 where Excel refuses ([[C133]] logicalIsZeroOrOne), and every aggregate reads a logical as 0 or 1 where Excel skips one in a cell ([[D108]] aggregatesCountLogicals).
- **A superset input** (`extends`): Solenoid answers an input Excel refuses, and the answer means something ([[excel-divergences#The parity mark]]). The rule applies to whatever is left of that shape, so each such case was reviewed when the rule was written (2026-12-10) and the ones whose answer meant nothing were fixed (IPMT for a period outside the loan, XNPV with more dates than values, `VALUE("1,5")`, PROB's probabilities not adding to 1, mismatched regression lists, RATE's non-root); a new one is reviewed the same way before it counts.
- **By the refusal's message** (`date`, `type`, `scope` or `text`, as each cites): `#POINT!` ([[E20]] pointError), a date position given a number ([[C137]] datesNeverSerials), a complex number given to a text function ([[B17]] typedValueModel), a required setting left blank ([[D86]] blankRoles), a year outside 1 to 9999 ([[C44]] dateSerials), and text refused as a number or a condition ([[C10]] socketLattice).

What no rule explains gets a `cite` by hand, naming the spec section that decides it (its reason read off that rule) or the backlog line that will build it (`bug`), or stays `unexplained`. The hand cites of 2026-12-10 point at [[excel-divergences]] (Dates, Finance, Names, Text and number parsing, Scalar math), [[formula-language#Broadcasting]], [[C50]] lambdaBindsByName, [[D125]] aggregatesOfNothing, and the backlog's "Functions short of Excel's signature" and "Excel forms not built yet".

## Verdicts

Each case receives one of these values in `verdict`, each saying exactly how Solenoid stands against Excel, so the Excel Coverage tab never shows Solenoid as worse than it is:

- `same`: Excel's answer, directly or by a cited equivalence rule, including both refusing (Excel refusing even to take the formula, as `SQRT(4, 5)`).
- `extends`: Solenoid goes past Excel: Excel refuses an input and Solenoid's answer means something, or Excel has no answer to give (the case reads a value with a unit, calls a Solenoid function or constant Excel doesn't have, or the function is Solenoid's own). It never counts against Excel coverage.
- A reason, where Excel answers and Solenoid answers otherwise on purpose, `cite` naming the leaf or spec section and the verdict naming the reason that rule gives (`purposeOf` in `compare.ts`): `blank` (a blank stays blank, not Excel's 0), `text` (text isn't read as a number or a logical), `date` (a date stays a date, and days before 1900 are the real calendar's), `logical` (TRUE and FALSE are 1 and 0), `type` (a value keeps its kind: a complex number, one kind to a list), `error` (an error argument answers once), `shape` (lists and tables keep their shape), `scope` (what Solenoid deliberately doesn't offer: retired names, unsupported modes, cell references, size caps) or `convention` (a documented numeric or text convention). A cited rule that names none of these leaves the case `unexplained`, so a new rule is given its reason before it counts. Only these, with `bug` and `unexplained`, mark a function as differing from Excel.
- `untestable`: Excel's engine can't run the case, and `cite` says precisely why: the Excel that ran the workbooks lacks the function (it answered `#NAME?`), or the workbook generator leaves the case out (it builds an array or text Excel may never finish, recalculates on every change, depends on where it sits, or reads a day before Excel's calendar), its reason quoted.
- `bug`: Solenoid is incorrect, with `cite` naming the backlog item.
- `pending`: Excel's engine can run the case and hasn't been asked yet; it goes in the next workbook round.
- `unexplained`: Results differ without an accepted explanation.

## The edge grid

Every function is probed uniformly by generated cases rather than ad-hoc selection. Each function's `argument` groups derive from a baseline call and a fixed probe table:

- **Baseline call:** Each function has a single baseline call that succeeds with all arguments written out (such as `TEXTAFTER("a-b-c", "-", 1, 0, 0, "none")`). Baselines are authored by hand in the family's harvest plan because distinguishing normal calls from error calls requires human judgment before execution. The build rejects any baseline whose arity conflicts with `FUNCTION_ARITY` (`excelFunctions.ts`).
- **One argument at a time:** Each `argument` group replaces one parameter of the baseline with every probe so each case differs in one position. Variadic functions probe every fixed position, the first variadic position, and one additional variadic position. Groups are named by 1-based position and parameter name from `FORMULA_SIGNATURES` (for example, "2. ignore_empty").
- **Every probe at every position:** Every probe applies regardless of expected parameter type so cross-type edges (such as passing text to a numeric parameter) are always covered.

| Kind | Probes |
|---|---|
| number | `0`, `-1`, `0.5`, `1E+307`, `1E-307` |
| text | `""`, `"abc"`, `"5"`, `" 5 "`, `"TRUE"`, `"😀"` |
| logical | `TRUE`, `FALSE` |
| date | `DATE(2024,3,5)`, `DATE(1900,1,1)`, `DATE(2024,3,5)+TIME(12,0,0)` |
| blank value | a name bound to a blank, `p_blank` with `p_blank=blank:` |
| empty slot | nothing between the commas; left out where it would leave the call with no argument at all (`LEN()`), which Excel refuses to enter |
| error | `NA()`, `1/0` |
| list | names bound to lists, since a formula has no array literal: `p_nums=list:num:[1, 2, 3]`, `p_texts=list:text:["a", "b"]`, `p_bools=list:bool:[TRUE, FALSE]`, `p_table=table:num:[[1, 2], [3, 4]]` |
| complex | `COMPLEX(1,2)` |
| a value with a unit | a name bound to one, `p_unit=unit:5000 m as km`. Excel can't hold it, so the case `extends` Excel: only Solenoid answers it, by unit-flow's rules for the function |

In addition, `mode` groups cover every declared value of setting arguments, and `pair` groups are hand-authored where single-argument sweeps cannot reach interacting parameters. A grid case Excel's engine can run but hasn't answered is `pending`; one it can't run is `untestable`, saying why.

## Getting Excel's answers

Excel's results come exclusively from workbooks opened, recalculated, and saved in Excel:

- **Workbook generation:** `scripts/function-records/to-excel.ts` writes every case Excel hasn't answered into `fixtures/functions/excel/functions.to-excel.part<N>.xlsx`, as few parts of at most 33,000 cases as will do, split evenly (two today) (`workbook.ts` builds each). All 65,000 in one workbook never finished opening in Excel (2026-12-10), so the parts stay small and each workbook has three sheets: Calibration, Values and Cases, one row per case rather than a sheet per function. Each Cases row holds the function, the case key (formula plus `env`, matching independently of record order), and one formula that spills the answer and the shape into the two cells after it, so a case runs once. Excel recalculates all formulas on open.
- **Numbers Excel can't read:** A case that writes a number past Excel's largest, 9.99999999999999E+307 (such as `1e400`), is left out: Excel discards the whole formula on opening (2026-12-10).
- **Values where Excel takes a reference:** A case that passes a constant, an array or a function's value where an Excel function takes only a reference (COUNTIF's and SUMIF's ranges, RANK's list, OFFSET's base and the like, `REFERENCE_ONLY` in `workbook.ts`) is left out: Excel refuses the formula on opening, so it has no answer (2026-12-10).
- **Position-dependent cases:** A case calling ROW, COLUMN, OFFSET, INDIRECT, ANCHORARRAY, CELL, INFO, FORMULATEXT, ISFORMULA or SHEET(S) is left out: its bound values sit on the Values sheet, not where its source had them, so Excel's answer would describe the workbook's layout (ROW(c_A2) reads the Values row), and INDIRECT and OFFSET recalculate on every change.
- **Argument counts Excel refuses:** A case calling a function with more arguments than Excel takes, or none where it takes some (`ROUND(2.6, 1, 3)`, `SIN()`, `TEXTJOIN(x)`), is left out: Excel refuses the formula on opening, and repairing a workbook full of them hung Excel (2026-12-10). The limits are the core's call table, corrected where Excel's differ (`EXCEL_MOST_ARGS`, `EXCEL_FEWEST_ARGS` in `workbook.ts`).
- **Counts Excel loops over:** A case giving a function Excel answers by stepping once per period, day, term or coupon (VDB, WORKDAY, NETWORKDAYS, the BINOM and POISSON family, the bond functions; `LOOPS` in `workbook.ts`) a number of ten million or more, such as `VDB(1, 0, 1e300, 0, 1e300)`, is left out: Excel never finishes it.
- **Spaces before a call:** The Excel copy drops the spaces between a function's name and its `(`: the shared syntax reads `SUM (1)` as a call, and Excel refuses it.
- **A name bound twice:** A LAMBDA, or a LET, that names one parameter twice, such as `LAMBDA(x, x, x + 1)`, is left out of the workbooks: Excel refuses the formula on opening. A LET value that merely reads an earlier name, as in `LET(x, 1, y, x, y)`, is not a second binding.
- **Long cases:** A case whose formula and bindings run past 2,000 characters is left out: its key must fit in one cell, which holds at most 32,767.
- **Huge cases:** A case that sizes an array or a text (SEQUENCE, MUNIT, REPT, LINSPACE and the like) with a number of five digits or more, such as `MUNIT(100000)`, is left out of the workbooks: it tests Solenoid's own limits, and Excel may never finish building it.
- **Cells for `env` bindings:** Each distinct `env` binding across a workbook gets its own cells on the Values sheet, and the workbook formula reads them by absolute reference (`Values!$A$12`, `Values!$A$14:$C$15`), because a single record name (such as IronCalc's `c_A2`) can hold different values in different cases. Defined names did the same and slowed Excel's opening by the tens of thousands; only the calibration's three remain. Renaming occurs only in the workbook formula; the record preserves original names.
- **Unsupported Excel inputs:** Cases whose `env` contains values Excel cannot represent (values with units, empty lists, −0, NaN, ±∞, or dates before 31 December 1899, which Excel stores as serial 0) are omitted from the workbook, leaving their `excel` column blank.
- **Excel formula metadata:** Post-Excel-2007 functions require Excel's storage prefixes (`_xlfn.TEXTJOIN`, `_xlfn._xlws.FILTER`) and LET/LAMBDA parameters require `_xlpm.` to avoid `#NAME?`. Prefixes are extracted from IronCalc's Excel-saved workbooks, and an unmapped function halts generation. Every formula cell is marked as a dynamic-array formula (via its `cm` attribute and dynamic-array metadata) so Excel does not silently apply legacy implicit intersection to list arguments.
- **Spill containment:** Each case's formula is `LET(res, <formula>, HSTACK(IF(ISERROR(ROWS(res)), res, IF(ROWS(res)*COLUMNS(res)=1, res, ARRAYTOTEXT(res, 1))), IFERROR(ROWS(res)&"x"&COLUMNS(res), "1x1")))`, its name `res` because Excel refuses `r` and `c`, which read as R1C1 references; for the same reason a case's own LET or LAMBDA parameter that reads as a cell (`c`, `x1`) gets a trailing underscore in the Excel copy only. arrays serialize inside the answer cell without spilling onto subsequent rows, and the shape cell beside it records dimensions (`2x2`, or `1x1` for scalars) so literal text like `{1,2}` is never confused with an array. Numeric formatting inside ARRAYTOTEXT is calibrated by the calibration sheet.
- **Calibration sheet:** Every workbook starts with fixed calibration cases verified by the importer before reading function sheets: a number, text, logical, error, date, 1×3 and 2×2 arrays, SUM over a bound cell containing `"5"` returning 0 (confirming cell-backed bindings), and LEFT over a bound row returning a 1×2 array (confirming dynamic-array evaluation). Any mismatch rejects the entire workbook.
- **Importer rules:** Only the importer writes `excel` values. It rejects any workbook whose `docProps/app.xml` `Application` metadata does not identify Microsoft Excel (blocking un-opened generated files), reads each answer cell and its shape (an error answer leaves the shape cell empty, since nothing spills beside a lone error, and reads as `1x1`), populates `excel`, and sets `truth` to `excel` whenever `truth` was blank. Cases with `rule` or `reference` truth keep their truth and `expect` while displaying Excel's value beside them for reference. The author saves each handed-out `functions.to-excel.*.xlsx` in Excel under the same name (a browser's `(1)` suffix is fine) and never renames anything: the importer, and the generator before it writes a new set, moves each Excel-saved one to the next round, `fixtures/functions/excel/functions.xlsx` then `functions.2.xlsx` and on, archived for repeatable imports, and reads the Cases sheet of each. A file Excel never saved is left in place. A row whose formula Excel discarded while repairing the file on opening (a formula it can't read) is skipped and listed, its case left unanswered, so a repaired save still imports; a row that keeps its formula but has no answer still rejects the workbook.
- **Volatile functions:** Volatile functions (TODAY, NOW, RAND, RANDARRAY, RANDBETWEEN) change on every recalculation, so their records test properties (such as type and bounds) under `rule` truth and never enter Excel workbooks.
- **Harvesting existing tests and IronCalc workbooks:**
  - Harvested cases import formulas and inputs only (plus `expect`, `truth`, and `cite` where the source encodes a Solenoid rule), obtaining Excel's results through the same workbook round trip.
  - IronCalc workbooks are archived at `fixtures/functions/sources/ironcalc/` with their licenses and commit metadata for repeatable harvesting.
  - Each IronCalc formula cell whose outermost call is the target function becomes a case. Referenced cells and ranges become `env` bindings (c_B2, range r_B2_B5, cross-sheet c_Sheet2_B2) using saved cell values: date-formatted numbers become dates, other numbers stay numbers, and empty cells become blanks. Single-row ranges become lists, all other ranges (including single columns) become matrices, and array constants (`{",",";"}`) become `env` bindings named `k1`, `k2` in order.
  - Shared formulas reconstruct each copy by shifting relative references as Excel does, and Excel storage prefixes (`_xlfn.`, `_xlws.`, `_xlpm.`) are stripped. Cases outside shared syntax (mixed-type ranges or array constants, whole-column references, defined names) are skipped and recorded in the harvest ledger.

## The harvest ledger

Harvesting produces `fixtures/functions/harvest.json` to verify complete migration. For every input source (test file, spec, or workbook), the ledger records every case moved (by function) and every un-moved mention along with its reason (a property check with no single value, a card-vs.-formula parity check, unsupported syntax, or non-answer prose). Any mention neither moved nor explained fails the harvest. Source attribution lives in the ledger rather than inside individual function records.

## Readiness

Populating records follows four strict sequential stages, where no stage begins until the preceding stage finishes for all functions:

1. **Organize:** Move all cases from existing sources into function records with formulas, inputs, `truth`, and `cite`; generate every function's edge grid; turn every contradiction between old sources into a case. Leave `excel` and `ours` blank.
2. **Excel's answers:** Round-trip every family workbook through Excel and import the `excel` column.
3. **Solenoid's answers:** Run Solenoid once across all records to populate the `ours` column.
4. **Verdicts:** Compute every case's verdict.

A record is ready once it contains zero `unexplained` and zero `pending` verdicts. CI checks compare live Solenoid results against each record's `ours` column and fail whenever a verdict would change, ensuring intentional behavior changes update the record, verdict, and citation in the same commit.

## What stays outside the records

- **Frozen fixtures (`fixtures/core/`):** Frozen fixtures remain unchanged as regression baselines that detect any behavioral shift ([[rust-core]]); cases harvested from them enter records only with `past` truth.
- **Non-single-answer tests:** Checks without a single answer stay as unit or property tests, including algebraic properties (inverse round trips, conservation laws), card-matches-formula tests ([[C17]] shareImpl), performance bounds ([[engineering#Performance]]), and panic-free fuzz tests.
- **Core plumbing:** Parsing, the socket lattice, CSV handling, and boundary marshaling do not belong to individual functions.
- **Rule citations (`rules.test.ts`):** Decision leaves requiring test citations keep tests that read the function record cases settled by those leaves.

## Where the old content goes

- Hand-written Excel parity cases (`excel_doc_sweep.rs`, `excel_examples.rs`, `excelChecked.test.ts`, and Excel-checked portions of finance, rounding, date, and distribution tests) migrate into function records, leaving only non-case tests in those files.
- Per-function notes in [[formula-functions]] and [[excel-divergences]] migrate into cited record cases, while those specs retain family-wide rules and mechanisms.
- Whenever two legacy sources disagree on a function's result, the conflict becomes a record case settled by Excel or a Solenoid ruling, and the losing assertion is deleted.
