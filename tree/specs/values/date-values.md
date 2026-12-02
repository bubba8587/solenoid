---
aliases: ["Date values"]
tags: [spec, values]
---
<!-- [[C44]] -->
<!-- [[D114]] dateIsAKind, [[D115]] datesArePoints, [[E19]] datesWeighAsPoints, [[E20]] pointError, [[C137]] datesNeverSerials, [[C44]] dateSerials -->

# Spec: Date values

A date is a first-class value kind alongside numbers, text, and booleans ([[D114]] dateIsAKind), behaving as an affine point that shifts and differences by days ([[D115]] datesArePoints). This spec defines how the Rust core, the wire protocol, and TypeScript represent dates, how operators and functions handle them, and how they format for display.

Status: implemented. Every data source emits typed date values and every card body accepts them; legacy relays that re-tagged plain serial numbers as dates have been removed (§ What was removed).

## Representation

A date is a distinct value type at every layer rather than a plain number with an external flag.

| Layer | Number | Text | Logical | Date |
|---|---|---|---|---|
| Core value (`V`) | `Num(f64)` | `Str` | `Bool` | `Date(f64)` |
| Table cell (`FrameCell`) | `Num` | `Str` | `Bool` | `Num` in a Date column (column metadata marks it as a date) |
| Wire (`nodeWire`) | number | string | boolean | `{ "__date": serial }` |
| TypeScript value | `number` | `string` | `boolean` | `SolDate` (`dateValue.ts`: frozen `{ __date: serial }`, with `isSolDate`, `solDate(n)`) |

- Serial numbers count days from `30-Dec-1899` (serial `0`) without Excel's fictitious `29-Feb-1900` ([[C44]] dateSerials). As a result, `01-Mar-1900` is serial `61` (matching Excel), while `01-Jan-1900` through `28-Feb-1900` are one day higher than Excel's serials. The fractional part holds the time of day. A `Num` value is never treated as a date.
- Frame columns keep their declared type. Date columns pack cells compactly as `f64` (like Number columns), and reading a cell into a formula materializes a `Date` value; the packed representation is internal to the column.
- When inferring a column's type from values, a column whose non-blank, non-error cells are all `Date` becomes a Date column. Cube columns and loose Cube cells follow the same rule.
- Saved typed inputs (Value Input, List Input, and Frame Input) store serial numbers under their declared column or socket type and reconstruct `Date` values on load; saves never embed loose `{ "__date": ... }` objects inside typed columns.
- A computed column that produces dates becomes a Date column. If a computed column mixes dates with another value kind, every date cell in that column becomes `#TYPE!` regardless of how the column is evaluated (`eval::column`).

Tests:

- `formulaDates.test.ts`: a computed column returning dates (`MAX`, `INDEX`, `IF`, `ROUND`, `EDATE`, or a `LAMBDA`) becomes a Date column; a date difference or `STDEV` remains a Number column; summing dates or mixing a date with numbers in the same column produces `#TYPE!` in the date cells.

## Arithmetic

A date is a point value whose difference unit is days ([[value-semantics#Points and differences]]). In `eval.rs`, scalar operators match `Date` before `Num`. If direct operator evaluation rejects an expression, the evaluator retries using affine point weights ([[E19]] datesWeighAsPoints, `by_point_weight`): first over the whole formula, then over each rejected subexpression, treating date inputs as weight `1` and plain numeric inputs as weight `0`. A resulting weight of `1` produces a `Date`, weight `0` produces a number of days, and any other weight preserves the error. Thus `(d1 + d2) / 2`, `(1 - k) * d1 + k * d2`, and `YEAR((d1 + d2) / 2)` succeed, while `d1 + d2` and `(d1 + d2) / 3` fail, and dates constructed inside the formula (`DATE`, `TODAY`) added together still fail. Expressions that already succeeded before point weighting are unchanged.

| Left | Op | Right | Result |
|---|---|---|---|
| Date | `+` `-` | Num | Date (Num treated as days) |
| Num | `+` | Date | Date |
| Date | `-` | Date | Num (days) |
| Date | `=` `<>` `<` `<=` `>` `>=` | Date | Bool |
| Date | any other operator | anything | `#POINT!` ("A date can't be used with … Shift it by days, subtract two for the days between, or average them") ([[E20]] pointError) |
| Date | any comparison | Num or Str | `#TYPE!` |
| unary `-` or `%` | Date | | `#POINT!` |

Tests: `properties.rs` (solenoid-core) `a_weighted_average_of_dates_is_a_date`; `fuzz_formulas.rs` (solenoid-core) `dates_through_every_operator_row`, which verifies every row of this table on both modern and pre-1900 dates.

## Functions

Every function belongs to a single date-handling class, and argument preparation runs centrally from that class:

- **Class registry.** `class_of` in `date_values.rs` assigns each function its class. Blocked legacy names (such as `VLOOKUP` or `MATCH`) error before reaching `class_of`.
- **Execution point.** After arguments evaluate and before the function body runs, `ready` (invoked by `Eval::call`) prepares date arguments according to the function's class. Individual function bodies do not check for `Date` manually.
- **Scope.** A function's class activates only when an argument contains a date, or when the function constructs or reads dates.

The classes:

- **Builds** (`DATE`, `DATEVALUE`, `TODAY`, `NOW`, `FROMEPOCH`, `EDATE`, `EOMONTH`, `WORKDAY`, `WORKDAY.INTL`, `COUPNCD`, `COUPPCD`): returns a `Date`; passing a plain number where a date is expected returns `#TYPE!` (`"… takes a date there, not a number. Cast to Date or build it with DATE()"`) ([[C10]] socketLattice). `DATETRUNC`, `TIMEZONECONVERT`, `SUNRISE`, and `SUNSET` return a `Date` and also accept numeric inputs.
- **Reads** (`YEAR`, `MONTH`, `DAY`, `WEEKDAY`, `WEEKNUM`, `ISOWEEKNUM`, `TOEPOCH`, `DAYS`, `DAYS360`, `DATEDIF`, `YEARFRAC`, `NETWORKDAYS`, `NETWORKDAYS.INTL`, coupon day-count functions, dated finance functions, and the date inputs of `XNPV` and `XIRR`): returns a number; passing a plain number where a date is expected returns `#TYPE!` (for example, `YEAR(46000)` returns `#TYPE!`, while `YEAR(DATE(2025, 12, 9))` returns `2025`). `HOUR`, `MINUTE`, `SECOND`, `TEXT`, `DAYLENGTH`, `SUNPOSITION`, and `MOONPHASE` accept either a date or a number (because times of day are currently represented as numbers).
- **Keeps** (`MIN`, `MAX`, `MEDIAN`, `MODE`, `AVERAGE`, and `CLAMP` across all arguments; `LARGE`, `SMALL`, `PERCENTILE`, `QUARTILE`, `TRIMMEAN`, rounding functions, and `WAVG` on their first argument): returns a `Date` when its target inputs are dates, and returns `#TYPE!` if dates appear in non-target arguments or mixed with plain numbers. `MAXIFS`, `MINIFS`, `AVERAGEIFS`, and `AVERAGEIF` follow the same rule on their value range while accepting dates in criteria ranges. `SEQUENCE` starting from a date produces dates.
- **Criteria family** (`*IFS` functions, `COUNTIF`, `AVERAGEIF`): receives arguments with `Date` values preserved rather than unwrapped to serials, so the criteria kernel matches date criteria against date cells and rejects numeric criteria against dates ([[D123]] typedCriteria, [[formula-language#Criteria]]). The function's class still governs the return type (`Date` for `MINIFS`/`MAXIFS`/`AVERAGEIFS` over dates, `#TYPE!` for `SUMIFS` over dates).
- **Spreads** (`STDEV`, `VAR` and their variants, `AVEDEV`, `DEVSQ`, `IQR`, `MAD`, `PTP`, `SEM`): returns a plain number of days (`VAR` in days squared); mixing dates with plain numbers returns `#TYPE!`.
- **Counts** (`COUNT`, `COUNTA`, `COUNTBLANK`, `COUNTIF`, `COUNTIFS`, `COUNTDISTINCT`, `RANK`, `PERCENTRANK`, `XMATCH`, `ROWS`, `COLUMNS`, `ARGSORT`, `ARGMIN`, `ARGMAX`, `ISIN`, `TALLY`, `WHICH`): operates on dates' day values and returns a number.
- **Compares** (`IS`, `ISNOT`, `ABOVE`, `BELOW`, `ATLEAST`, `ATMOST`, `BETWEEN`): receives `Date` values directly; the comparison kernel compares dates only against dates ([[formula-language#Scalar operators]]).
- **Sums** (`SUMIFS`): rejects dates in the sum range while accepting dates in criteria ranges.
- **Text** (`CONCAT`, `TEXTJOIN`, `LEN`, `LEFT`, `SUBSTITUTE`, regex, padding, and related string functions): converts dates to their formatted text representation.
- **Moves** (`IF`, `IFS`, `SWITCH`, `CHOOSE`, `IFERROR`, `IFNA`, `INDEX`, `TAKE`, `DROP`, reshape/stack functions, `FILTER`, `IS*` functions, `TYPE`, and `LAMBDA` helpers): passes `Date` values through unchanged.
- **Returns** (`SORT`, `SORTBY`, and `UNIQUE` on their first argument; `XLOOKUP` on its return array; set functions across all arguments): compares by day value and returns `Date` values when given dates; mixing dates and numbers returns `#TYPE!`.
- **Unlisted** (`SUM`, `PRODUCT`, `SUMPRODUCT`, and any function without a class): returns `#POINT!` (`"… takes no date. Cast to Number for its serial"`) on any date argument, ensuring new functions cannot leak raw serial numbers by default.

Long lists are inspected once per list rather than once per row (`date_values.rs`), keeping per-row range calls in computed columns linear ([[engineering#Performance]]):

- **Cached metadata.** `date_values.rs` caches whether a list contains dates or plain numbers (`SEEN`, pruned whenever it doubles in size) along with its serial, text, and date-wrapped views (`COPIES`, keeping recently used entries).
- **Stable list addresses.** Cached views preserve object identity across rows so range memoization and lookup indexes hit just as they do for numeric columns, and re-stamped date outputs reuse the same list allocation.

Table verbs (Group By, Pivot, Window, Rollup) and the `SUMIFS` card inspect Date columns by column type (`dates_plan`, [[frame-verbs]]):

- `min`, `max`, `mean`, `median`, `mode`, `lag`, and running/rolling/per-group `min`, `max`, and `mean` over dates produce dates;
- `count`, `rank`, and differences produce numbers;
- `sum`, `product`, running/rolling/per-group `sum`, share, and percent change over dates produce `#POINT!`.

Mixed date and non-date collections are rejected with `#TYPE!` ([[C137]] datesNeverSerials). Covered cases:

- `Concat Lists` combining a date list and a number list;
- `IF` over a condition list with one date branch and one number branch;
- `XLOOKUP` or `INDEX` selecting across both a date column and a number column;
- `Get Column` forced to read a Date column as Number (by default it preserves dates);
- `Split Frame` set to `All` over a Date column (no numeric matrix is produced; `Date` mode extracts a date table);
- a Chart given a plain date list or a single Date column as bar/line heights;
- a `Reduce` fold over dates initialized with a plain `0` (folding dates requires a date initial value).

Dates match only identical dates, never raw serial numbers or different dates, in `Is In`, `Tally`, `XMatch` (exact and approximate), and `SWITCH` on both cards and formulas.

Tests:

- `fuzz_formulas.rs` (solenoid-core): `dates_through_every_function_class` tests every class on both modern and pre-1900 dates, and `no_function_hands_a_date_back_as_its_serial` passes a date into each of the first three parameter positions of every callable function to verify none panics or leaks a raw serial.
- `datesNeverSerials.test.ts`: covers the table-verb rules, the `SUMIFS` card, and all mixed-kind rejections listed above.
- `dateMatching.test.ts`: verifies that dates match only identical dates in `Is In`, `Tally`, `XMatch`, and `SWITCH`.

## Days before 1900

Dates before `01-Jan-1900` are full-fledged dates throughout Solenoid, whereas Excel refuses pre-1900 dates:

- **Negative serials.** Pre-1900 dates have negative serial numbers and work across all functions, cards, displays, sorts, and typed inputs.
- **Supported range.** Serials span `01-Jan-0001` (`FIRST_SERIAL` in `date_serial.rs`) through `31-Dec-9999` (`END_SERIAL` is the following day).
- **Calendar system.** All dates use the proleptic Gregorian calendar via Howard Hinnant's civil-date algorithms, giving consistent weekdays and leap years back to year `1`.
- **Expanded function support.** Functions that Excel refuses on negative serials (`EDATE`, coupon and discount functions via `parse_date` in `fns_stats.rs`, `TEXT` via `format_date` in `excel_format.rs`, and the Date Range card) accept pre-1900 dates. Stepping outside `01-Jan-0001`..`31-Dec-9999` in `EDATE`, `EOMONTH`, `WORKDAY`, or `NETWORKDAYS` returns `#DOMAIN!`.
- **Full year fidelity.** Years `1` through `99` are never remapped to `1900`..`1999` (`date_utc` in `date_serial.rs`), and negative serials with a time-of-day fraction floor to the preceding day rather than truncating toward zero (`YEARFRAC` floors consistently).
- **Typed text parsing.** Date inputs accept four-digit years below `1000` (such as `04-Jul-0426`), matching the default display format.

Tests: `dates_before_1900.rs` (solenoid-core), exploiting the exact 400-year Gregorian cycle (`146,097` days, an exact multiple of 7 days):

- **Anchors.** Pins dates around serial `0` (confirming no `29-Feb-1900`, so `28-Feb-1900` is followed directly by `01-Mar-1900`) and historical dates (`1776`, `1066`, `1600`, `01-Jan-0001`) against Python's proleptic Gregorian calendar, while verifying out-of-range refusals (`year 0`, stepping before `01-Jan-0001`).
- **Function sweep.** Evaluates every date function, operator row, and date class on inputs shifted `400`, `800`, and `1,600` years back: returned dates shift by the exact day offset, returned years shift by the exact year offset, and all other numeric results remain identical. At least half of the probed calls must produce non-error values so the test compares real results rather than errors.
- **Card sweep.** Runs the frozen test cases for `Date Part`, `Date Add`, `Date Diff`, `Workdays`, `Week Info`, and `Date Trunc` shifted `400` and `1,600` years back under the same invariant. `Date Part`'s year operation is excluded (years shift by years rather than days), along with `Epoch` (anchored at 1970) and `Today`, `Now`, and `Date Value` (which take no wired date).

## Text and display

- Converting a `Date` to text (`&`, `CONCAT`, `TEXTJOIN`, template interpolation, or writing to a note) uses any display format attached to the value ([[C118]] formatTravelsWithValue), falling back to `DD-MMM-YYYY` ([[C44]] dateSerials).
- Every display surface (card value boxes, popups, chips, Slicer chips, socket peeks, readouts, and exports) formats a `SolDate` based on its runtime value rather than inspecting its socket type.
- Date values remain formatted as dates when used as keys or targets: Pivot formats date column headers as dates (`09-Dec-2025`, never `46000`), and Replace Values matches and writes typed dates as dates.

Tests:

- `formulaDates.test.ts`: verifies that dates converted to text by `&`, `CONCAT`, and `TEXTJOIN` format as `DD-MMM-YYYY`.
- `datesNeverSerials.test.ts`: verifies Pivot date headers and Replace Values typed-date handling.

## Card types after a run

A card's output type family is determined from its computed values after execution rather than guessed from formula text ([[C136]] typesKnownAfterCalc):

- an output containing exclusively `Num`, `Str`, `Bool`, or `Date` values adopts that family;
- a mixed-type output stays untyped;
- an empty output retains the previous run's family.

Tests: `formulaDates.test.ts` (Formula card in `Auto` mode): `MAX` of dates adopts Date, text built from a date formats as a date, a date difference adopts Number, and casting to Number produces serial numbers.

## Cards

Card bodies accept and return dates identically to formulas ([[D114]] dateIsAKind):

- Function calls route through one central class-based date dispatcher (`date_values::call`), shared by formula evaluation (`Eval::call`), standard card bodies (`core_call`), and direct node calls (`engine_call` with `scan`). Consequently, date cards construct and read dates, `MIN`/`MAX` preserve dates, and `SUM` rejects them. Bare kernel calls (`engine_call` without `scan`, used by low-level function-body fixtures) continue taking plain numbers.
- Data sources emit `Date` values directly: Value Input and List Input configured as Date, Get Column reading a Date column, and saved literals on date sockets (stored as serials and reconstructed as `Date` by `Call::literal`). Frames and Cubes store dates in Date columns.
- Table constructors (`infer_column`, Build Frame, Frame from Lists) infer Date columns for all-date inputs and reject columns mixing dates with other types; lists widened into tables follow the same rule.
- Planners that look up numeric columns (amounts, rates, or weights) by name (`Allocator`, `Payoff Planner`, `Group Cost Settle`, `Earned Value` cost) never accept a Date column for a numeric role.
- `Cast` is the sole explicit conversion from a date to its serial number; casting a date to text preserves any time-of-day component.
- Wildcard outputs adopt date types automatically because post-pass type settlement reads each output's type from its runtime value ([[socket-lattice]] req. 9), so cards do not manually declare date output families.
- `Frame Filter` and `List Filter` compare dates by day value across wired dates, literal dates typed on Date columns, and date lists compared against wired dates.
- Date cards and their identically named formula functions return identical results ([[C17]] shareImpl).
- Range checks adapt their bound types to the checked value: the `Expect` node's `In range` mode bounds dates with dates and numbers with numbers, never comparing dates against numeric serials. `ExpectNode.settleFollowers` switches `Min` and `Max` sockets to `date` when the checked input is a date ([[type-propagation-on-in-place-socket-retype]]):
  - bounds can be typed directly as dates or wired from upstream;
  - both bounds are inclusive;
  - a blank bound imposes no limit, so any numeric literals saved on the card are never misinterpreted as date serials;
  - a non-date literal typed into a date bound returns `#VALUE!`;
  - checking a number against date bounds, or a date against numeric bounds, returns `#TYPE!`;
  - pre-1900 dates are checked identically to modern dates.

Tests:

- `date_fuzz.rs` (solenoid-core): substitutes dates into every date-capable input (wildcard, table, and date sockets) across all frozen card fixtures, turning numeric inputs into dates and Number columns into Date columns. No card may panic or silently return a date's raw serial number where the frozen fixture produced a number (`Cast` is exempt because `Cast to Number` intentionally produces serials, and `Describe`'s `count`, `blank`, and `distinct` columns are always counts). Setting `DATE_FUZZ_REPORT=1` prints cases that reject or blank for inspection.
- `dateFilters.test.ts`: verifies `Frame Filter` and `List Filter` day-based date comparisons.
- `nodes/dateParity.test.ts`: verifies card-to-formula parity for `DATE`, `TIME`, `DATEVALUE`, `TIMEVALUE`, week functions, `DAYS`, `DAYS360`, `YEARFRAC`, and `DATEDIF`.
- `nodes/date.test.ts`: tests date card operations (`WORKDAY` holidays, `DATE` literal years, date text parsing, `DATEDIF`, `EDATE` month-end handling) and verifies date cards reject plain numbers.
- `expect_date_bounds.rs` (solenoid-core): tests every `Expect` range-bound combination.

## What was removed

Because formulas and cards now carry runtime `Date` values directly, the following legacy workarounds have been deleted:

- static formula-text date guessing (`date_typing.rs`);
- date bookkeeping inside `LAMBDA` helpers;
- per-card unwrapping of dates back into plain serials;
- re-wrapping of date-typed inputs before formula and `LAMBDA` evaluation;
- wired-source-type relays for tables;
- source-socket sniffing inside `Cast` and `Script`;
- display-layer hacks that formatted plain numbers as dates based on upstream socket types (peeks, Report and Note references, exports, and templates).
