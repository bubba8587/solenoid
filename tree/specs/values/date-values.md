---
aliases: ["Date values"]
tags: [spec, values]
---
<!-- [[C44]] -->
<!-- [[D114]] dateIsAKind, [[D115]] datesArePoints, [[E19]] datesWeighAsPoints, [[E20]] pointError, [[C137]] datesNeverSerials, [[C44]] dateSerials -->

# Spec: Date values

A date is a first-class value kind alongside numbers, text, and booleans ([[D114]] dateIsAKind), behaving as an affine point whose difference unit is days ([[D115]] datesArePoints). This spec defines how the Rust core, wire protocol, and TypeScript represent dates, how operators, functions, and cards handle them, and how they format for display.

## Representation

A date is a distinct runtime type at every layer rather than a plain number with an external flag.

| Layer | Number | Text | Logical | Date |
|---|---|---|---|---|
| Core value (`V`) | `Num(f64)` | `Str` | `Bool` | `Date(f64)` |
| Table cell (`FrameCell`) | `Num` | `Str` | `Bool` | `Num` in a Date column (column metadata marks it as a date) |
| Wire (`nodeWire`) | number | string | boolean | `{ "__date": serial }` |
| TypeScript value | `number` | `string` | `boolean` | `SolDate` (`dateValue.ts`: frozen `{ __date: serial }`, with `isSolDate`, `solDate(n)`) |

- Serial numbers count days from `30-Dec-1899` (serial `0`) without Excel's fictitious `29-Feb-1900` ([[C44]] dateSerials). As a result, `01-Mar-1900` is serial `61` (matching Excel), while `01-Jan-1900` through `28-Feb-1900` are one day higher than Excel's serials. The fractional part stores time of day. A `Num` value is never treated as a date.
- Date columns pack cells compactly as `f64` (like Number columns) under their declared column type; reading a cell into a formula materializes a `Date` value, keeping the packing internal.
- When inferring a column type from values (`infer_column`, Build Frame, Frame from Lists, Cube columns, or loose Cube cells), all non-blank, non-error cells being `Date` produces a Date column, while mixing dates with another type is rejected.
- Saved typed inputs (Value Input, List Input, and Frame Input) store serial numbers under their declared type and reconstruct `Date` values on load; saves never embed loose `{ "__date": ... }` objects inside typed columns.
- A computed column (`eval::column`) returning dates becomes a Date column; if it mixes dates with another value kind, every date cell in that column becomes `#TYPE!`.

Tests:

- `formulaDates.test.ts`: a computed column returning dates (`MAX`, `INDEX`, `IF`, `ROUND`, `EDATE`, or a `LAMBDA`) becomes a Date column; a date difference or `STDEV` remains a Number column; summing dates or mixing a date with numbers in one column produces `#TYPE!` in the date cells.

## Arithmetic

In `eval.rs`, scalar operators match `Date` before `Num` ([[value-semantics#Points and differences]]). If direct operator evaluation rejects an expression, the evaluator retries using affine point weights ([[E19]] datesWeighAsPoints, `by_point_weight`): first across the whole formula, then across each rejected subexpression, assigning weight `1` to input dates and weight `0` to plain numeric inputs. Weight `1` produces a `Date`, weight `0` produces a number of days, and any other weight preserves the error. Thus `(d1 + d2) / 2`, `(1 - k) * d1 + k * d2`, and `YEAR((d1 + d2) / 2)` succeed, while `d1 + d2` and `(d1 + d2) / 3` fail, and a date the formula makes itself (`DATE`, `TODAY`) added to another date stays refused. No formula that answered before the retry existed changes its answer.

| Left | Op | Right | Result |
|---|---|---|---|
| Date | `+` `-` | Num | Date (Num treated as days) |
| Num | `+` | Date | Date |
| Date | `-` | Date | Num (days) |
| Date | `=` `<>` `<` `<=` `>` `>=` | Date | Bool |
| Date | any other operator | anything | `#POINT!` ("A date can't be used with … Shift it by days, subtract two for the days between, or average them") ([[E20]] pointError) |
| Date | any comparison | Num or Str | `#TYPE!` |
| unary `-` or `%` | Date | | `#POINT!` |

Tests: `properties.rs` (solenoid-core) `a_weighted_average_of_dates_is_a_date`; `fuzz_formulas.rs` (solenoid-core) `dates_through_every_operator_row`, verifying every table row on both modern and pre-1900 dates.

## Functions

Every function is assigned one date-handling class in `class_of` (`date_values.rs`). Blocked legacy names (`VLOOKUP`, `MATCH`) error before reaching `class_of`. After arguments evaluate and before the body runs, `ready` (invoked by `Eval::call` as well as eta-expanded lambdas and named function calls via `date_values::call`) prepares date arguments from that class, so individual function bodies never inspect for `Date` manually. A class activates only when an argument contains a date or text (`Census::note` ignores `V::Fx` and tracks text presence for date-class checks), or when the function builds or reads dates (while top-level error arguments short-circuit via `V::is_err` before `#TYPE!`).

The classes:

- **Builds** (`DATE`, `DATEVALUE`, `TODAY`, `NOW`, `FROMEPOCH`, `EDATE`, `EOMONTH`, `WORKDAY`, `WORKDAY.INTL`, `COUPNCD`, `COUPPCD`): returns a `Date`; a plain number or a logical in a date slot returns `#TYPE!` (`"… takes a date there, not a number. Cast to Date or build it with DATE()"`) ([[C10]] socketLattice). `DATETRUNC`, `TIMEZONECONVERT`, `SUNRISE`, and `SUNSET` return a `Date` and also accept numeric inputs.
- **Reads** (`YEAR`, `MONTH`, `DAY`, `WEEKDAY`, `WEEKNUM`, `ISOWEEKNUM`, `TOEPOCH`, `DAYS`, `DAYS360`, `DATEDIF`, `YEARFRAC`, `NETWORKDAYS`, `NETWORKDAYS.INTL`, coupon day-count functions, dated finance functions, and the date inputs of `XNPV` and `XIRR`): returns a number; a plain number in a date slot returns `#TYPE!`, and so does a logical, which is the number 0 or 1 ([[C133]] logicalIsZeroOrOne), unless another argument is an error, which answers first (for example, `YEAR(46000)` returns `#TYPE!`, while `YEAR(DATE(2025, 12, 9))` returns `2025`). `HOUR`, `MINUTE`, `SECOND`, `TEXT`, `DAYLENGTH`, `SUNPOSITION`, and `MOONPHASE` accept either a date or a number because times of day are currently numeric.
- **Keeps** (`MIN`, `MAX`, `MEDIAN`, `MODE`, `AVERAGE`, and `CLAMP` across all arguments; `LARGE`, `SMALL`, `PERCENTILE`, `QUARTILE`, `TRIMMEAN`, rounding functions, and `WAVG` on their first argument): returns a `Date` when target inputs are dates, and `#TYPE!` if dates appear in non-target arguments or mixed with plain numbers. `MAXIFS`, `MINIFS`, `AVERAGEIFS`, and `AVERAGEIF` apply the same rule to their value range while accepting dates in criteria ranges. `SEQUENCE` starting from a date produces dates.
- **Criteria family** (`*IFS`, `COUNTIF`, `AVERAGEIF`): receives its arguments with dates kept, never unwrapped to serials, so the criteria kernel matches date criteria against date cells and rejects numeric criteria against dates ([[D123]] typedCriteria, [[formula-functions#Criteria]]). The function's class still sets the return type (`Date` for `MINIFS`/`MAXIFS`/`AVERAGEIFS`, `#TYPE!` for `SUMIFS`).
- **Spreads** (`STDEV`, `VAR` and their variants, `AVEDEV`, `DEVSQ`, `IQR`, `MAD`, `PTP`, `SEM`): returns a plain number of days (`VAR` in days squared); mixing dates with plain numbers returns `#TYPE!`.
- **Counts** (`COUNT`, `COUNTA`, `COUNTBLANK`, `COUNTIF`, `COUNTIFS`, `COUNTDISTINCT`, `RANK`, `PERCENTRANK`, `XMATCH`, `ROWS`, `COLUMNS`, `ARGSORT`, `ARGMIN`, `ARGMAX`, `ISIN`, `TALLY`, `WHICH`): operates on dates' day values and returns a number.
- **Compares** (`IS`, `ISNOT`, `ABOVE`, `BELOW`, `ATLEAST`, `ATMOST`, `BETWEEN`): receives `Date` values directly; the comparison kernel compares dates only against dates ([[formula-language#Scalar operators]]).
- **Sums** (`SUMIFS`): rejects dates in the sum range while accepting dates in criteria ranges.
- **Text** (`CONCAT`, `TEXTJOIN`, `LEN`, `LEFT`, `SUBSTITUTE`, regex, padding, and related string functions): converts dates to formatted text.
- **Moves** (`IF`, `IFS`, `SWITCH`, `CHOOSE`, `IFERROR`, `IFNA`, `INDEX`, `TAKE`, `DROP`, reshape/stack functions, `FILTER`, `IS*`, `TYPE`, and `LAMBDA` helpers): passes `Date` values through unchanged.
- **Returns** (`SORT`, `SORTBY`, and `UNIQUE` on their first argument; `XLOOKUP` on its return array; set functions across all arguments): compares by day value and returns `Date` values when given dates; mixing dates and numbers returns `#TYPE!`.
- **Unlisted** (`SUM`, `PRODUCT`, `SUMPRODUCT`, and any function without a class): returns `#POINT!` (`"… takes no date. Cast to Number for its serial"`) on any date argument, preventing new functions from leaking raw serials.

Long lists are inspected once per list rather than once per row (`date_values.rs`), keeping per-row range calls in computed columns linear ([[engineering#Performance]]):

- `date_values.rs` caches whether a list contains dates or plain numbers (`SEEN`, pruned whenever it doubles) alongside its serial, text, and date-wrapped views (`COPIES`, retaining recently used entries).
- Cached views preserve object identity across rows so range memoization and lookup indexes hit as they do for numeric columns, and re-stamped date outputs reuse the same list allocation.

Table verbs (Group By, Pivot, Window, Rollup) and the `SUMIFS` card inspect Date columns by column type (`dates_plan`, [[frame-verbs]]):

- `min`, `max`, `mean`, `median`, `mode`, `lag`, and running/rolling/per-group `min`, `max`, and `mean` over dates produce dates;
- `count`, `rank`, and differences produce numbers;
- `sum`, `product`, running/rolling/per-group `sum`, share, and percent change over dates produce `#POINT!`.

Mixed date and non-date collections return `#TYPE!` ([[C137]] datesNeverSerials), including:

- `Concat Lists` combining a date list and a number list;
- `IF` over a condition list with one date branch and one number branch;
- `XLOOKUP` or `INDEX` selecting across both a date column and a number column;
- `Get Column` forced to read a Date column as Number (by default it preserves dates);
- `Split Frame` set to `All` over a Date column (no numeric matrix is produced; `Date` mode extracts a date table);
- a Chart given a plain date list or a single Date column as bar/line heights;
- a `Reduce` fold over dates initialized with a plain `0` (folding dates requires a date initial value).

Dates match only identical dates, never raw serial numbers or different dates, in `Is In`, `Tally`, `XMatch` (exact and approximate), and `SWITCH` on both cards and formulas.

Tests:

- `fuzz_formulas.rs` (solenoid-core): `dates_through_every_function_class` tests every class on modern and pre-1900 dates, and `no_function_hands_a_date_back_as_its_serial` passes a date into each of the first three parameter positions of every callable function to verify none panics or leaks a serial.
- `datesNeverSerials.test.ts`: covers the table-verb rules, the `SUMIFS` card, and all mixed-kind rejections listed above.
- `dateMatching.test.ts`: verifies that dates match only identical dates in `Is In`, `Tally`, `XMatch`, and `SWITCH`.

## Days before 1900

Dates before `01-Jan-1900` are full-fledged dates throughout Solenoid (unlike Excel, which refuses them):

- **Negative serials.** Pre-1900 dates have negative serials and work across all functions, cards, displays, sorts, and typed inputs.
- **Supported range.** Serials span `01-Jan-0001` (`FIRST_SERIAL` in `date_serial.rs`) through `31-Dec-9999` (`END_SERIAL` is the following day).
- **Calendar system.** All dates use the proleptic Gregorian calendar via Howard Hinnant's civil-date algorithms, giving consistent weekdays and leap years back to year `1`.
- **Expanded function support.** `EDATE`, coupon and discount functions (`parse_date` in `fns_stats.rs`), `TEXT` (`format_date` in `excel_format.rs`), and the Date Range card all accept pre-1900 dates. Stepping outside `01-Jan-0001`..`31-Dec-9999` in `EDATE`, `EOMONTH`, `WORKDAY`, or `NETWORKDAYS` returns `#DOMAIN!`.
- **Full year fidelity.** Years `1` through `99` are never remapped to `1900`..`1999` (`date_utc` in `date_serial.rs`), and negative serials with a time-of-day fraction floor to the preceding day rather than truncating toward zero (`YEARFRAC` floors consistently).
- **Typed text parsing.** Date inputs accept four-digit years below `1000` (such as `04-Jul-0426`), matching the default display format.

Tests: `dates_before_1900.rs` (solenoid-core), exploiting the exact 400-year Gregorian cycle (`146,097` days, an exact multiple of 7 days):

- **Anchors.** Pins dates around serial `0` (`28-Feb-1900` followed directly by `01-Mar-1900`) and historical dates (`1776`, `1066`, `1600`, `01-Jan-0001`) against Python's proleptic Gregorian calendar, plus out-of-range refusals (`year 0`, stepping before `01-Jan-0001`).
- **Function sweep.** Evaluates every date function, operator row, and date class shifted `400`, `800`, and `1,600` years back: returned dates shift by the exact day offset, returned years shift by the exact year offset, and all other numeric results stay identical (requiring at least half the calls to return non-error values).
- **Card sweep.** Runs the frozen test cases for `Date Part`, `Date Add`, `Date Diff`, `Workdays`, `Week Info`, and `Date Trunc` shifted `400` and `1,600` years back under the same invariant, excluding `Date Part`'s year op, `Epoch` (anchored at 1970), and `Today`, `Now`, and `Date Value` (no wired date).

## Text and display

- Converting a `Date` to text (`&`, `CONCAT`, `TEXTJOIN`, template interpolation, or writing to a note) uses any display format attached to the value ([[C118]] formatTravelsWithValue), falling back to `DD-MMM-YYYY` ([[C44]] dateSerials).
- Every display surface (card value boxes, popups, chips, Slicer chips, socket peeks, readouts, and exports) formats a `SolDate` from its runtime value rather than inspecting its socket type.
- Pivot formats date column headers as dates (`09-Dec-2025`, never `46000`), and Replace Values matches and writes typed dates as dates.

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

Card bodies share the formula date dispatcher (`date_values::call`, used by `Eval::call`, `core_call`, and `engine_call` with `scan`), so date cards and their identically named formulas behave identically ([[C17]] shareImpl, [[D114]] dateIsAKind). Branch and fallback cards (`IfNode`, `IFErrorNode`) verify post-evaluation kind homogeneity via `one_kind`, rejecting mixed date and non-date collections with `#TYPE!`. Low-level function-body fixtures (`engine_call` without `scan`) continue passing plain numbers.

- **Data sources.** Value Input and List Input configured as Date, Get Column reading a Date column, saved literals on date sockets (`Call::literal`), and Date columns in Frames and Cubes all emit `Date` values directly.
- **Numeric-role planners.** Planners that look up numeric columns by name (`Allocator`, `Payoff Planner`, `Group Cost Settle`, `Earned Value` cost) never accept a Date column for amounts, rates, or weights.
- **Explicit conversion.** `Cast` is the sole explicit conversion from a date to its serial number; casting a date to text preserves any time-of-day component.
- **Wildcard outputs.** Post-pass type settlement reads each wildcard output's type from its runtime value ([[socket-lattice]] req. 9), so cards do not manually declare date output families.
- **Filters.** `Frame Filter` and `List Filter` compare dates by day value across wired dates, typed literals on Date columns, and date lists.
- **Expect range bounds.** In `In range` mode, `ExpectNode.settleFollowers` switches `Min` and `Max` sockets to `date` when the checked input is a date ([[type-propagation-on-in-place-socket-retype]]):
  - bounds can be typed directly as dates or wired from upstream, and both are inclusive;
  - a blank bound imposes no limit, so any saved numeric literals are never read as date serials;
  - a non-date literal typed into a date bound returns `#VALUE!`;
  - checking a number against date bounds, or a date against numeric bounds, returns `#TYPE!`;
  - pre-1900 dates are checked identically to modern dates.

Tests:

- `date_fuzz.rs` (solenoid-core): substitutes dates into every date-capable input across all frozen card fixtures (turning numeric inputs into dates and Number columns into Date columns), asserting no card panics or silently returns a date's raw serial (`Cast` and `Describe`'s count columns exempt; `DATE_FUZZ_REPORT=1` prints rejections/blanks).
- `dateFilters.test.ts`: verifies `Frame Filter` and `List Filter` day-based date comparisons.
- `nodes/dateParity.test.ts`: verifies card-to-formula parity for `DATE`, `TIME`, `DATEVALUE`, `TIMEVALUE`, week functions, `DAYS`, `DAYS360`, `YEARFRAC`, and `DATEDIF`.
- `nodes/date.test.ts`: tests date card operations (`WORKDAY` holidays, `DATE` literal years, date text parsing, `DATEDIF`, `EDATE` month-end handling) and verifies date cards reject plain numbers.
- `expect_date_bounds.rs` (solenoid-core): tests every `Expect` range-bound combination.

## Retired, not to return

Answers are typed by their values, so these workarounds are gone and stay gone: guessing a date from a formula's text (`date_typing.rs`), the LAMBDA helpers' date bookkeeping, per-card stripping of dates back to serials, re-wrapping date-typed inputs into formulas and LAMBDA helpers, the wired-source-type relay for tables, Cast's and Script's source-socket sniffing, and display hand-offs that formatted a number as a date by its source socket (peeks, Report and Note refs, exports, templates).
