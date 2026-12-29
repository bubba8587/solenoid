---
aliases: ["Excel divergences"]
tags: [spec, computation]
---
<!-- [[A5]] excelParity, [[B16]] oneFormulaSurface, [[C17]] shareImpl, [[C15]] matricesInFormulas, [[D115]] datesArePoints, [[C44]] dateSerials, [[E19]] datesWeighAsPoints, [[D125]] aggregatesOfNothing, [[E20]] pointError -->

# Spec: Excel divergences

Serves [[A5]] excelParity and [[B16]] oneFormulaSurface. Solenoid functions keep Excel's names and results unless explicitly documented here; consult this spec before changing any function whose output differs from Excel's.

The first part catalogs Solenoid's deliberate divergences from Excel. The remainder documents functions where Solenoid matches Excel instead of Formula.js, the legacy JavaScript library whose bodies were ported into the Rust core ([[rust-core]]) and removed, recording why Formula.js was wrong and how Excel's behavior is verified. Every kernel file cited below resides under `crates/solenoid-core/src/`.

## Deliberate differences from Excel

Each item below is a named divergence ([[B16]] oneFormulaSurface) chosen because consistency across the graph outweighs matching an Excel quirk:

- **Mixed-kind collections:** A list or a matrix holds one kind ([[value-semantics#The kinds]]): an answer that would put numbers beside text, logicals or dates in one list or table is `#TYPE!`, whereas Excel holds any mix in one range (`IFERROR(x / y, "n/a")`, `IF(flags, xs)` with FALSE for the rest, `HSTACK(names, amounts)`, EXPAND padding numbers with `"x"`). Records of several kinds are a Frame's.
- **Zero to the zero power:** `0^0` evaluates to 1, whereas Excel returns `#NUM!`.
- **Literal years and date parsing:** DATE treats its year argument literally (26 is year 26 AD, never 1926), and date text requires a four-digit year so years have one consistent meaning everywhere ([[C44]] dateSerials). A date order (MDY, DMY, or YMD) settles day against month and never the year. The exceptions read Excel's own date text: DATEVALUE, and a Local File or Web Source with Two-digit years on, take 00–49 as 2000–2049 and 50–99 as 1950–1999 (`full_year`). Excel takes its range from the Windows Region setting, which shows 1950–2049 on current Windows (the author's machine) and 1930–2029 in Microsoft's older documentation, and users report Excel keeping 2029 until the setting is saved again; Solenoid fixes the range so a document answers the same on every machine.
- **DATEDIF `MD`:** DATEDIF with unit `MD` never returns a negative number, whereas Excel can return a negative count across a short month.
- **No implicit date-text parsing:** VALUE does not parse date or time text, and date functions reject date text with `#TYPE!` (`"YEAR needs a date"`, via `date_values::ready`); DATEVALUE or the Cast to Date node performs that conversion explicitly. Excel parses `YEAR("7/5/2008")` as 2008.
- **Zero-sized identity matrix:** MUNIT(0) returns an empty matrix, matching how SEQUENCE with zero rows returns an empty list, whereas Excel returns `#VALUE!`. A negative size returns `#DOMAIN!`.
- **Complex number functions:** The IM* functions return tagged complex values, zip list inputs pairwise, and evaluate IMARGUMENT(0) to 0; unparseable complex text returns `#VALUE!` instead of `#NUM!`.
- **EXPAND default padding:** EXPAND pads missing cells with blank by default rather than `#N/A`.
- **Full-Unicode CHAR and CODE:** CHAR and CODE behave identically to UNICHAR and UNICODE, matching the CHAR / CODE node's full-Unicode behavior, whereas Excel stops at 255 and relies on the system code page.
- **Empty arrays in SEQUENCE, RANDARRAY, TAKE, and DROP:** SEQUENCE and RANDARRAY with zero rows or zero columns return an empty list, whereas Excel lacks empty arrays and returns `#CALC!`. TAKE and DROP keep the error as `#DOMAIN!`, because requesting zero elements there almost always indicates an unintended count.
- **Zero count on TAKE / DROP node:** The TAKE / DROP node treats a count of 0 as omitted, preserving the whole axis; Excel's TAKE with 0 returns `#CALC!`, and Solenoid's TAKE formula returns `#DOMAIN!`.
- **XMATCH and XLOOKUP modes:** XMATCH and XLOOKUP reject wildcard and binary search modes.
- **Split `#NUM!` errors:** Excel's `#NUM!` is split into `#DOMAIN!`, `#OVERFLOW!`, and `#CONV!`, while `ERROR.TYPE` still reports all three as 6. Out-of-domain percentiles, taking nothing or dropping everything, and an XIRR date earlier than the first cash flow all return `#DOMAIN!`.
- **Sparse sample statistics and empty lookups:** Sample statistics with too few values (SKEW below 3, KURT below 4, and SEM or CV below 2) return blank instead of `#DIV/0!` ([[C24]] arraySemantics). AVERAGE and MEDIAN of no numbers, AVERAGEIF(S) with no matching row, and LARGE or SMALL with k exceeding the count also return blank, whereas Excel returns `#DIV/0!` or `#NUM!`. STDEV.S and VAR.S of a single value still return `#DIV/0!`, matching Excel.
- **FORECAST.ETS optimization:** FORECAST.ETS runs its own parameter search, so its forecasts are close to Excel's but not identical.

**Tests:** `excelFormula.test.ts` verifies that `ERROR.TYPE` maps the split errors to Excel's code; `formulaMatrix.test.ts` verifies blank padding in EXPAND across both the formula and the EXPAND node; `formulaComplex.test.ts` verifies that IM* functions match the complex nodes.

### Totals of nothing

Over no values, an aggregate returns its operation's mathematical identity when one exists and blank otherwise ([[D125]] aggregatesOfNothing; [[formula-language#Range functions]]). Excel returns 0 for all of these:

- **MAX and MIN:** Over no values, MAX and MIN return blank because no largest or smallest number exists.
- **PRODUCT:** Over no values, PRODUCT returns 1, the empty product (consistent with `0^0` returning 1).
- **GCD and LCM:** Over no values, GCD returns 0 and LCM returns 1, whereas Excel returns `#VALUE!`.

SUM and COUNT of no values return 0, and AVERAGE of no values returns blank. AND, OR, and XOR of no values still return `#VALUE!`, matching Excel.

**Tests:** `properties.rs` (solenoid-core) `a_total_of_nothing_is_its_identity_or_blank`.

### Dates are points

A date is its own value kind representing a point in time rather than a number ([[D114]] dateIsAKind, [[D115]] datesArePoints, [[C137]] datesNeverSerials; full rules in [[date-values]]). Because Excel stores dates as formatted numbers, Excel accepts the following operations while Solenoid rejects them—returning `#POINT!` when a date is used as an amount in arithmetic or quantity functions ([[E20]] pointError), and `#TYPE!` for all other kind mismatches:

- **Disallowed date arithmetic:** Arithmetic other than shifting a date by days, subtracting two dates, or averaging dates is rejected, including `date * 2`, `date / 7`, `date ^ 2`, `date1 + date2` on its own, `5 - date`, `-date`, and `date%`. Shifting a date by a number still yields a date, subtracting two dates yields a number of days, and taking a weighted average of dates (`(d1 + d2) / 2`) yields a date, matching Excel ([[E19]] datesWeighAsPoints).
- **Cross-kind comparisons:** Comparing a date with a number or text (`date = 46000`, `date < "x"`) is rejected; comparing two dates works as in Excel.
- **Amount functions on dates:** Passing a date to a function outside any date class is rejected, including `SUM(date)`, `ABS(date)`, `SQRT(date)`, SUMIFS over a range of dates, and sums, products, or shares of dates in Frame verbs.
- **Numbers in date positions:** Passing a plain number to a date function (`YEAR(46000)`, `EDATE(46000, 1)`) or mixing dates with plain numbers in MIN, MAX, AVERAGE, or other functions that preserve or spread dates is rejected. The Cast to Number node converts a date to its serial, and Cast to Date or DATE converts back.

**Tests:** `datesNeverSerials.test.ts` and the date-values tests ([[date-values#Functions]]).

### Days before 1900

Excel has no dates before 1 January 1900 and rejects negative date serials in TEXT, EDATE, the coupon functions, and other date functions. Solenoid supports dates everywhere starting from 01-Jan-0001 ([[date-values#Days before 1900]]). Solenoid serials omit Excel's fictional 29-Feb-1900 ([[C44]] dateSerials), so serials 1 through 60 are one day earlier than Excel's (Excel's 1 is 01-Jan-1900 while Solenoid's 1 is 31-Dec-1899), and serials from 61 onward (01-Mar-1900) match Excel.

**Tests:** `dates_before_1900.rs` (solenoid-core).

## The parity mark

A function's `parity` flag in `nodeExcel.ts` (shown as `=` or `⚠` in Excel Coverage) indicates whether someone entering the function as in Excel receives Excel's result.

- **Parity (`true`):** Every input Excel accepts produces Excel's result represented in Solenoid's value types. The following differences do not count against parity:
  - **Value types:** Results use Solenoid's native types, such as a Complex value where Excel uses text like `"3+4i"` or a Date where Excel uses a serial number.
  - **Refusal codes:** On an input that Excel rejects, any refusal counts as parity, including a more specific error code (`#DOMAIN!` for `#NUM!`, `#TYPE!` for `#VALUE!`) or a blank where Excel returns an error.
  - **Superset inputs:** Solenoid may accept additional inputs that Excel rejects (such as CHAR above 255 or extra DATEVALUE formats) while matching Excel on all inputs Excel accepts.
  - **Node argument layout:** A node may group arguments differently (such as taking one List instead of Excel's separate arguments) as long as the formula still accepts Excel's arguments and matches Excel's results. Omitting any of Excel's arguments or options breaks parity.
- **Differs (`false`):** Any input Excel accepts that produces a different result, or any omitted Excel argument, option, or mode (such as a day-count basis, match mode, or flag), sets `parity` to `false` with an explanatory `note` shown on the node's documentation page.
- **Verification:** Setting `parity` to `true` activates `cardFormulaTwins.test.ts` for the node-and-formula pair, and Excel parity claims are pinned in `excel_doc_sweep.rs` or `formulaDivergence.test.ts`.

## Excel's answer, pinned

**MUST:** Wherever Formula.js diverged from Excel, Solenoid returns Excel's result using the same kernel as the corresponding node ([[C17]] shareImpl), pinned by a test. Because no upstream vendor library updates the core, the test suite serves as the authoritative record alongside the per-function notes below.

**Tests:**

- `formulaDivergence.test.ts` pins Excel's result for each function below and verifies that the node sharing its kernel returns the same value.
- `excel_examples.rs` (solenoid-core) verifies Excel's documented examples for functions whose implementations were rewritten away from JavaScript behavior.
- `excel_doc_sweep.rs` (solenoid-core) verifies Excel's documented examples function page by function page.

## Scalar math

These functions match the Math node's own computation:

- **MOD:** MOD takes the sign of the divisor, matching Excel (`MOD(10, -3)` is -2, whereas Formula.js returned -1). A zero or blank divisor returns `#DIV/0!` because a blank evaluates as 0.
- **QUOTIENT:** Dividing by zero in QUOTIENT returns `#DIV/0!`, whereas Formula.js returned null.
- **ROUNDUP, ROUNDDOWN and TRUNC:** Formula.js scaled and rounded raw binary floating-point values, producing 0.4 for `ROUNDUP(0.1+0.2, 1)` where Excel returns 0.3. ROUND, ROUNDUP, ROUNDDOWN, TRUNC (`TRUNC(4.35, 2)` is 4.35, where the raw binary cut gives 4.34) and the ROUND node call `round_digits` (`excel_functions.rs`), which evaluates the scaled value at 15 significant digits and truncates fractional digit counts.
- **SUM:** SUM adds exactly where the terms allow (`SUM(1E+15, 0.3, -1E+15)` is 0.3), where Excel rounds its running total to 15 digits and answers 0.
- **POWER(0, 0):** `POWER(0, 0)` returns 1, matching `^` and the Arithmetic node ([[B16]] oneFormulaSurface), whereas Formula.js returned `#NUM!`.
- **ATAN2:** Excel's `ATAN2(x, y)` takes x first and computes `atan2(y, x)`, whereas Formula.js computed `atan2(x, y)`.
- **GCD and LCM:** Both functions—and the GCD node—run `gcd_lcm` (`excel_functions.rs`), which truncates each argument like Excel and returns `#DOMAIN!` for negative inputs or any input or LCM at or above 2^53. Formula.js ran Euclid's algorithm on unrounded decimals (making `GCD(4.5, 6.9)` roughly 1.8e-15 and `LCM(4.5, 6)` equal to 27) and accepted negatives.
- **Domain-checked math functions:** LN, LOG10, SQRTPI, ASIN, ACOS, ACOSH, and ATANH return `#DOMAIN!` (`"Input is outside this function's domain"`) outside their domains, whereas Formula.js silently returned null for several of them.
- **ACOT:** ACOT returns values in (0, π), matching Excel and the Math Function node (`ACOT(-1)` is 3π/4). Formula.js computed `atan(1/x)`, returning values in (−π/2, 0) for negative inputs.
- **GAMMALN and GAMMALN.PRECISE:** Both functions call `ln_gamma` (`dists.rs`), the Math Function node's kernel, returning `#DOMAIN!` (Excel's `#NUM!`) when x is 0 or less. Formula.js returned -1.38 for `GAMMALN(-3.7)`, infinity for `GAMMALN(0)`, and drifted by roughly 1e-13 at x = 100.
- **FACT, FACTDOUBLE, COMBIN, COMBINA, PERMUT, and MULTINOMIAL:** These functions and the Combinatorics node share `combinatoric` (`excel_functions.rs`, [[C17]] shareImpl); PERMUTATIONA has its own implementation.
  - Arguments are truncated toward zero; negative counts or choosing more items than available without repetition return `#DOMAIN!`, except `FACTDOUBLE(-1)` returns 1 as in Excel.
  - COMBINA allows choosing more items than available (`COMBINA(2, 5)` is 6 and `COMBINA(0, 3)` is 0).
  - COMBIN divides incrementally while multiplying so results remain exact integers wherever an IEEE double can represent them, avoiding Formula.js's factorial-division drift (`COMBIN(30, 15)` was 155117519.99999997); results beyond double range return `#OVERFLOW!`.
  - FACT and FACTDOUBLE avoid Formula.js's recursive stack overflows while multiplying in the same order so results match up to 170.
- **BINOM.DIST.RANGE:** This function runs `binom_dist_range` (`excel_functions.rs`), enforcing Excel's constraints (0 ≤ s ≤ s2 ≤ trials and probability in 0 to 1) with `#DOMAIN!`, whereas Formula.js skipped validation and summed reversed ranges to 0. Each term multiplies COMBIN's exact count by the probability powers—switching to log space when counts overflow—so `BINOM.DIST.RANGE(1e5, 0.5, 0, 50000)` succeeds without stack overflow; ranges exceeding one million outcomes return `#DOMAIN!`.
- **BESSELJ, BESSELI, BESSELK, and BESSELY:** These functions and the Bessel node (which passes its wired order directly, [[C17]] shareImpl) preserve the polynomial approximations Excel shares with bessel.js (for example, Excel documents `BESSELJ(1.9, 2)` as 0.329925829, matching bessel.js rather than libm's exact `jn` value of 0.3299257277).
  - Orders are truncated to integers as in Excel, whereas Formula.js rounded them (`BESSELJ(1, 2.7)` computed J₃).
  - A negative order returns `#DOMAIN!` (`"BESSELJ takes an order of 0 or more"`, Excel's `#NUM!`), and an order above 1,000,000 (including infinity) returns `#DOMAIN!` (`"BESSELJ takes an order of at most 1,000,000"`) so huge orders cannot hang the app through per-order recursion ([[engineering#Performance]]).
  - Text orders follow Solenoid's strict number parsing ([[C58]] tableInputRawText), so `BESSELJ(1, "-Infinity")` returns `#VALUE!` (`"BESSELJ needs a number"`) instead of looping as Formula.js did.
- **CLEAN:** CLEAN strips character codes 0 through 31 and converts numbers or logicals to text as Excel does, whereas Formula.js threw on `CLEAN(5)`. The Text Transform node's CLEAN calls the same kernel and therefore preserves DEL (127), matching Excel.

## Logic

- **IFS:** IFS evaluates each condition with `if_test`, sharing IF's logic and the IFS node's kernel: text conditions return `#VALUE!`, even `"TRUE"` ([[C10]] socketLattice). Formula.js accepted any JavaScript truthy value, causing `IFS("FALSE", 1)` to return 1.

## Text arguments

- **Strict text rejection:** Formula.js coerced numeric text to numbers (`ABS("5")` returned 5, `SUMSQ` summed `"5"`), parsed date text through `parseDate` (`EDATE("2024-01-31", 1)`), and ran `parseFloat` on text arguments in SUM. Every function ported from Formula.js now returns `#VALUE!` when given text where a number or date is required, and SUM rejects text ([[D109]] aggregatesRefuseText, [[formula-language#Text is text]]).

## Statistics

RANK, TRIMMEAN, and PERCENTRANK back the Rank & Percentile and Trim Mean nodes, while T.TEST and F.TEST back the Hypothesis Test node.

- **RANK, RANK.EQ, and RANK.AVG (`excel_rank`):** Ranking defaults to descending order with the largest value at rank 1. Ties share the lowest rank in RANK and RANK.EQ or the average rank in RANK.AVG. A value absent from the list returns `#N/A`, whereas Formula.js returned 0.
- **TRIMMEAN (`excel_trimmean`):** TRIMMEAN removes `floor(n · percent / 2)` values from each end—rounding the total trimmed count down to an even number—and averages the remaining values. Formula.js over-trimmed (`TRIMMEAN([2,4,4,4,5,5,7,9], 0.2)` is 5 in Excel vs 4.83 in Formula.js). Text and blanks inside the list are skipped, a single number behaves as a one-element list, and a percent outside `[0, 1)` or an empty numeric list returns `#DOMAIN!`.
- **PERCENTRANK, PERCENTRANK.INC, and PERCENTRANK.EXC (`excel_percent_rank`):** These functions interpolate linearly between bracketing values and truncate (never round) to `significance` digits (default 3), matching how the Rank & Percentile node truncates its significance.
  - Inclusive forms use an (n−1) basis and the exclusive form uses an (n+1) basis; exact matches use the first occurrence.
  - A value outside the data's range returns `#N/A`, whereas Formula.js's dotted variants returned 0 below the range and an error above it.
  - Blanks and text in the array are skipped, and any error in the array propagates. A single-value array ranks its sole value as 1 in every form to match Excel, avoiding a divide-by-zero in the (n−1) basis or 0.5 in the (n+1) basis.
- **SUM:** Formula.js called `SUM.apply(null, list)`, which threw stack errors above roughly 125,000 values and caused `SUM(column)` inside a computed column over a large Frame to fail on every row. Solenoid iterates over numbers and logicals in a loop, subtotaling nested lists; text (typed or in a list) returns `#VALUE!` ([[D109]] aggregatesRefuseText), and the first encountered error propagates.
- **MIN and MAX:** Formula.js spread the full list into `Math.min` and `Math.max`, throwing past roughly 125,000 values. Solenoid runs the Aggregate node's kernel over numbers, counting logicals as 1 or 0 ([[D108]] aggregatesCountLogicals) and returning `#TYPE!` on text ([[D109]] aggregatesRefuseText), blank on no numbers ([[D125]] aggregatesOfNothing), and `#DOMAIN!` on a NaN cell.
- **QUARTILE.INC:** QUARTILE.INC delegates to PERCENTILE.INC at `q/4`, so quartile 0 returns the minimum and quartile 4 returns the maximum, matching the Rank & Percentile node's interpolation. Formula.js's QUARTILE.INC errored on 0 and 4.
- **T.TEST:** Formula.js ignored `tails` and `type`. Solenoid honors both: `type` 1 is paired, 2 is equal-variance, and 3 is Welch; `tails` 1 halves the two-tailed p-value.
- **F.TEST:** Formula.js returned the variance ratio instead of the p-value. Solenoid skips text and blanks and returns `#DIV/0!` when either side has fewer than two numbers or zero variance, matching Excel.
- **SUMSQ, SUMPRODUCT, SUMX2MY2, SUMX2PY2, SUMXMY2, Z.TEST, LOG, and TYPE:** These functions match Excel rather than Formula.js's JavaScript coercions ([[B27]] computeAnswersToExcel):
  - Text passed directly as a scalar argument returns `#VALUE!` ([[C10]] socketLattice). Inside a list, text returns `#VALUE!` for SUMSQ and SUMPRODUCT ([[D109]] aggregatesRefuseText) and causes the SUMX functions to drop that pair; blanks in a list are skipped (or treated as 0 by SUMPRODUCT).
  - Mismatched list lengths return `#VALUE!` in SUMPRODUCT and `#N/A` in the SUMX functions.
  - LOG treats a base of 0 as an explicit invalid base (`#DOMAIN!`) rather than a missing argument, and a base of 1 returns `#DIV/0!`.
  - Z.TEST returns `#DIV/0!` when the sample has zero spread.
  - TYPE acts as an error handler: an error argument returns 16, a blank returns 1, a LAMBDA returns 128, and a missing argument returns `#VALUE!`.
  - WAVG, WVAR, and WSTDEV drop any pair whose value or weight is text, avoiding string concatenation in the weight sum.

## Text and number parsing

- **CONCAT, CONCATENATE, and TEXTJOIN:** These functions format numbers with `number_to_text` (15 significant digits) instead of Formula.js's number formatting.
- **SEARCH:** SEARCH interprets `?`, `*`, and `~` as Excel wildcards via `wildcard_tokens` (`excel_criteria.rs`, shared with the criteria functions; `?` takes one whole character here, and one UTF-16 unit in a criterion, which Compatibility Version 2 doesn't cover), whereas Formula.js matched them literally. Start-position and empty-pattern rules match FIND below.
- **LEFT, RIGHT, UPPER, LOWER, EXACT, FIND, TRIM, and REPLACE:** These functions match Excel's text semantics, and the Text Slice, Text Find, Text Transform, and REPLACE nodes call the same registrations:
  - Lengths and positions count characters, an emoji as one (`LEN("😀")` is 1), as Excel does from Compatibility Version 2 ([[B16]] oneFormulaSurface; the default for new Microsoft 365 workbooks on the Current Channel since April 2026). An older workbook, and Excel 2024 and before, count 2 in LEN, MID, FIND, SEARCH and REPLACE. An emoji built of several characters counts each one (a skin tone, a variation selector, the joins in 👨‍👩‍👧), as in Excel. Numbers convert through `number_to_text` (`LEFT(0.1+0.2, 3)` is `"0.3"`), logicals convert to TRUE or FALSE, and FIND returns `#VALUE!` with a descriptive message when nothing matches.
  - UPPER maps each character to its single-character uppercase equivalent and preserves characters whose uppercase expands to multiple characters (`UPPER("straße")` is `"STRAßE"`), keeping text length unchanged as in Excel.
  - TRIM (`excel_trim`, shared with the Text Transform node) strips ASCII spaces (U+0020) from both ends and collapses interior runs of spaces to one, leaving tabs and non-breaking spaces intact.
  - REPLACE converts text arguments the same way, truncates its start position, and returns `#VALUE!` for a start below 1 or a negative count. LEFT and RIGHT with a negative count, and FIND and SEARCH with a start below 1, return `#VALUE!` as in Excel, whereas Formula.js clamped them.
- **DEC2HEX, BIN2HEX, OCT2HEX, DEC2BIN, and DEC2OCT:** Hex outputs use uppercase letters A through Z (`DEC2HEX(255)` is `FF`), whereas Formula.js emitted lowercase. DEC2BIN, DEC2HEX, and DEC2OCT truncate fractional inputs (`DEC2HEX(255.9)` is `FF`), and every base conversion rejects `places` above 10 with `#NUM!`, matching Excel.
- **BASE, DECIMAL, ROMAN, ARABIC, and PERMUTATIONA:** These functions match Excel rather than Formula.js's JavaScript `parseInt` and `toString(radix)` wrappers ([[B27]] computeAnswersToExcel):
  - BASE truncates its number, radix, and length, returning `#NUM!` outside number `[0, 2^53]`, radix 2–36, or length 0–255.
  - DECIMAL parses case-insensitive digits for its radix, ignores surrounding spaces and a `0x` prefix in base 16, and returns `#NUM!` on any invalid character or value above 2^53.
  - ROMAN accepts Excel's `form` (0 to 4, with TRUE as 0 and FALSE as 4) and returns `#VALUE!` below 0 or above 3999; ARABIC accepts any case, surrounding spaces, and a leading `-`, summing numerals leniently like Excel (`IIII` is 4, `VV` is 10, `MMMM` is 4000; `roman_text` and `arabic_value` in `formulajs.rs`).
  - PERMUTATIONA truncates both counts and rejects negative counts.
- **PROPER:** PROPER and the Text Transform node call `proper_case` (`excel_functions.rs`), which capitalizes any letter following a non-letter and lowercases all other letters (`PROPER("76BudGet")` is `76Budget`, and `o'neil 2nd` becomes `O'Neil 2Nd`), matching Excel. Formula.js capitalized only after a fixed list of separators.
- **MID:** MID with length 0 returns `""` as in Excel, whereas Formula.js returned an error. A start below 1 or a negative length returns `#VALUE!`. The Text Slice node calls the same registration.
- **REPT:** REPT and the REPT node truncate fractional counts (`REPT("ab", 2.9)` is `abab`), reject negative counts, and reject results exceeding Excel's 32,767-character limit with `#VALUE!`. Formula.js threw a raw `RangeError` on fractional counts.
- **CHAR, CODE, UNICHAR, and UNICODE:** These functions and the CHAR / CODE node (via `excel_functions.rs`) operate on full Unicode scalar values (`CHAR(128512)` is 😀 and `CODE("😀")` is 128512), returning `#VALUE!` for codes outside 1–1,114,111, surrogates, or empty text. Formula.js worked in UTF-16 code units, returning lone surrogate halves and wrapping codes past 65,535. Supporting codes past 255 in CHAR and CODE is an intentional divergence from Excel listed in [[formula-language]].
- **SUBSTITUTE:** SUBSTITUTE truncates `instance` like other numeric arguments and replaces that 1-based match, whereas Formula.js replaced the `(instance + 1)`th match. An `instance` below 1 returns `#VALUE!`, and an empty search string returns the original text unchanged.
- **VALUE:** VALUE and the Cast to Number node (`parse_value_text`) parse numbers strictly rather than returning 0 on unparseable text as Formula.js did:
  - Accepted syntax consists of a plain number, an optional `$` after the sign, thousands commas, wrapping parentheses for negatives, and any number of trailing `%` signs (each dividing by 100).
  - Core numeric parsing delegates to `decimalFromText`, so `0x`, `0b`, or `0o` literals and `Infinity` return `#VALUE!` as in Excel. Any other input—including logicals (`VALUE(TRUE)`), empty text, and non-`$` currencies (`€5`)—returns `#VALUE!`.
  - VALUE intentionally refuses date and time text; DATEVALUE handles those.
  - Number text uses US format only ([[C58]] tableInputRawText): `.` is the decimal point and commas before it group thousands, three digits to a group (`VALUE("1,500")` is 1500), so a decimal comma is no number: `VALUE("1,5")` and `VALUE("12,34")` return `#VALUE!` as Excel's own answers do (function records, 2026-12-10) instead of reading as 15 and 1234, and European `1.234,5` returns `#VALUE!` instead of 1.2345.
- **SEARCH's `~`:** `~` escapes the next character; a lone `~` is the character itself, where Excel's lone `~` matches at once.
- **COUNTIF, COUNTIFS and errors or blanks:** a text criterion never equals an error value (`"#N/A"` counts the text `#N/A` only), an error being its own kind ([[B17]] typedValueModel), and a `<>` criterion never counts a blank, whose comparison is unknown ([[C24]] arraySemantics), where Excel counts both.
- **NUMBERVALUE(text, [decimal], [group]):** This formula-only function runs `number_value` (`excel_functions.rs`); its node counterpart is Cast to Number, which shares separator handling while following VALUE's stricter parsing (`parse_value_text`, accepting `$` and `(5)` and returning `#VALUE!` on empty text instead of 0, [[B11]] maximalMerge).
  - Only the first character of each separator argument is used, whitespace is stripped anywhere, trailing `%` signs each divide by 100, and empty text returns 0.
  - Group separators are valid only before the decimal point; the default group separator `,` yields automatically when the decimal separator is `,`, and only two explicitly identical separators return `#VALUE!`.
  - Remaining digits pass through `decimalFromText`, so `NUMBERVALUE("0x1F")` returns `#VALUE!` instead of JavaScript `Number`'s 31. Formula.js returned null when only a decimal separator was supplied.
- **DOLLAR:** Excel formats negative amounts in accounting style with `$` inside the parentheses (`($1,234.57)`), whereas Formula.js wrote `$(1,234.57)`. A negative value that rounds to zero keeps accounting form (`($0.00)` rather than Formula.js's `-$0.00`). `decimals` is truncated, defaulting to 2 when omitted and 0 when blank. The DOLLAR node calls the same registration.
- **FIXED and DOLLAR rounding:** Both functions and the FIXED node round through `round_digits` first so `FIXED(1.005, 2)` produces `"1.01"` as in Excel, whereas Formula.js's `toFixed` saw binary `1.00499…` and produced `"1.00"`. A negative that rounds to zero keeps its sign in DOLLAR (`DOLLAR(-0.004, 2)` is `($0.00)`) and loses it in FIXED (`FIXED(-0.001, 2)` is `0.00`), as Excel writes each, and a value whose rounding overflows `f64` at negative decimal places returns `#OVERFLOW!`. Both then write the number's 15 significant digits and pad with zeros, as TEXT and Excel do, so `FIXED(1E+308)` is a 1 and zeros and `FIXED(1234.567, 20)` ends in zeros, never a double's binary expansion; `decimals` goes up to Excel's 127.
- **CONVERT:** CONVERT takes every unit code Excel's CONVERT does, with the metric prefixes (squared and cubed for areas and volumes: `"Mm2"` is 10¹² m²) and the binary ones on bit and byte where Excel accepts them (`excel_units.rs`, each factor held to Excel's own answers in the function records), and falls back to the Convert card's own codes and unit IDs (`"t"`, `"degC"`, `"kmh"`), a superset Excel answers `#N/A` to. Zero-offset conversions divide `from.scale / to.scale` before scaling the value so extreme SI prefixes (such as `1e290` from `Ym` to `Zm`) do not overflow prematurely, and conversions whose result overflows `f64` return `#OVERFLOW!` (`ConvertError::Overflow`) rather than `#N/A`. A code Excel defines is Excel's even where a card ID spells it otherwise (`"oz"` is the fluid ounce, the card's mass ounce `"ozm"`). The card and the formula never diverge: every card unit, by code or ID, resolves to the card's own factor (`card_units_agree_with_excel_codes`). One factor differs from Excel's on purpose: the millimetre of mercury is the conventional 133.322387415 Pa, where Excel rounds it to 133.322. Unknown or cross-category units return `#N/A` as in Excel, whereas Formula.js's CONVERT errored even on Celsius to Fahrenheit.
- **TEXT:** TEXT and the Cast to Text node share `excel_format.rs` (US English Excel format codes, verified by `excel_format.rs` tests):
  - Supported format syntax includes up to four sections (positive; negative shown without its minus; zero; text), conditions (`[>100]`), digit placeholders (`0`, `#`, `?`), grouping and scaling commas, `%`, scientific (`0.00E+00`) and engineering (`##0.0E+0`) notation, fractions (`# ?/?`, `# ?/8`), date and time tokens (`m` as minutes after hours or before seconds, `[h]:mm` elapsed hours, `ss.00`, uppercase AM/PM), quoted and escaped literals, `_x` spacing, ignored `*x` fill characters, and ignored `[$€-…]` currency/color tags.
  - Numbers format from 15 significant digits rounded half up (`TEXT(1.005, "0.00")` is `"1.01"`), and values that round to zero drop their minus sign. One remaining gap with Excel is that Excel truncates typed numbers to 15 digits on entry, whereas Solenoid literals keep full IEEE double precision.
  - Text and logical values use the text section or pass through unchanged (`TEXT(TRUE, "0")` is `"TRUE"`; text is never coerced to a number, [[C10]] socketLattice).
  - Mixing digit placeholders with date codes (`0 days`), unclosed quotes or brackets, more than four sections, or a missing format string all return `#VALUE!`.
  - Dates before 1900 format normally ([[date-values#Days before 1900]]), whereas Excel rejects negative dates, and date codes display the value's own calendar day regardless of which section matches.

## Dates

- **YEAR, MONTH, DAY, HOUR, MINUTE, and SECOND:** These functions read Solenoid date serials through `serialToJsDate` and UTC getters, sharing the Date Part node's serial model instead of Formula.js's local `Date` and 1900 conventions.
- **WEEKDAY and WEEKNUM:** Both functions support all Excel return types defining the week's start day—WEEKDAY supports 1–3 and 11–17, and WEEKNUM supports 1, 2, 11–17, and 21 (ISO). Any other code returns `#DOMAIN!` (Excel's `#NUM!`). The Week Info node passes its code directly through, and `excel_doc_sweep.rs` pins the behavior.
- **TIME:** TIME and the Time node truncate each component and wrap at 24 hours as Excel does; a negative total or an hour above 32,767 returns `#DOMAIN!` (Excel's `#NUM!`).
- **EDATE:** EDATE and the Date Add node run `fx_edate` (`excel_functions.rs`), which discards the start date's time of day and truncates the month offset toward zero (whereas Formula.js called `parseInt` on text). It shifts the date by whole calendar months without time zones or daylight saving via `date_serial::civil` (shared with YEARFRAC, coupon day counts, and DATEDIF), clamps to the target month's last day, and returns a date-only serial; an offset extending past the supported calendar returns `#DOMAIN!`.
- **COUPDAYS:** COUPDAYS shares the coupon kernel (`coupon_value`, `finance_ops.rs`) with its sibling coupon functions and the Coupon node, truncating every argument before validation so a frequency of 1.5 acts as annual, matching Excel.
- **COUPDAYS on a month-end maturity:** Excel's actual/actual COUPDAYS steps a month-end maturity's coupons back a month at a time from the last step (31 August, 28 February, 28 August), where every coupon here keeps the month's end (29 February, 31 August), so `COUPDAYS(DATE(2024,4,1), DATE(2026,8,31), 2, 1)` is the period's 184 days, not Excel's 182 ([[shared-kernels#Finance kernels]]).
- **WORKDAY.INTL and NETWORKDAYS.INTL error codes:** An undefined numeric weekend code returns `#DOMAIN!` (Excel's `#NUM!`), and a malformed weekend mask returns `#VALUE!`.
- **WORKDAY and WORKDAY.INTL:** Both functions and the Workdays node run `add_workdays` (`date_ops.rs`), jumping whole weeks before stepping through the remainder instead of Formula.js's day-by-day loop (which hung on offsets like 1e9 and lacked mask support). Results outside years 1–9999 return `#DOMAIN!` (Excel's `#NUM!`). WORKDAY.INTL also accepts Excel's seven-character `0`/`1` mask starting on Monday (where 1 marks a day off); an all-ones mask, any other invalid string, or an undefined code returns `#VALUE!`.
- **NETWORKDAYS and NETWORKDAYS.INTL:** Both functions and the Workdays node run `network_days` (`date_ops.rs`), counting whole calendar days regardless of time-of-day fractions and returning the negation of the forward count for reversed spans (both miscounted by Formula.js). Weekend arguments follow WORKDAY.INTL's rules, returning `#VALUE!` for undefined codes across both the node and the formula.
- **A time within half a second of midnight:** Excel's DAYS360 and NETWORKDAYS round a time of day to the second, so 23:59:59.991 counts as the next day, where its DAYS doesn't; Solenoid keeps each date's calendar day in all of them. NETWORKDAYS.INTL with every day a weekend (`"1111111"`) counts 0 working days, as Excel's does.
- **DATEVALUE and TIMEVALUE text:** `DATEVALUE` and `TIMEVALUE` split trailing space-separated clock times (`split_date_time`) and reject trailing colons without seconds (such as `"10:30:"`) with `#VALUE!`. `DATEVALUE` answers the day written, where Excel rolls a time of `24:00` or past into the next day. A date of numbers alone that reads either way (`3/5/24`) is `#AMBIGUOUS!` naming both readings, where Excel takes its system's month-first guess (the shared reader's Auto order, [[frame-model#Type inference]]).

## Finance

- **TBILLEQ, TBILLPRICE, and TBILLYIELD:** These functions run the T-Bill node's actual/360 kernel, whereas Formula.js counted 30/360 and missed Microsoft's worked examples by a day.
- **IRR and XIRR:** Both functions run the IRR node's `solve_discount_rate` solver (`finance_ops.rs`), using Newton's method with a rate floor followed by bracketing and bisection, returning `#CONV!` only when no root exists above the floor. Formula.js returned a fabricated 1000 (100,000%) near the floor (`IRR([-4943, -2458, 285])` is −0.903). The `guess` argument is accepted and ignored because the solver needs no seed and the IRR node takes none ([[D73]] nodeCoversFormula). Both surfaces are pinned in `tests/graph/nodes/financeIterative.test.ts`.
- **RATE:** RATE runs Newton's method from `guess` as Excel does; where that doesn't converge it searches the rate range for a sign change of the value discounted to today and bisects, answering `#CONV!` only when no rate exists. It never answers a rate that isn't a root, which Formula.js's port did after 100 steps (`RATE(3300, -200, 8000)` was 0.0672); there it answers 0.025, where Excel gives `#NUM!` (a superset input, [[#The parity mark]]).
- **MIRR:** MIRR runs the node's `mirr` kernel over the same cash-flow preparation used by IRR.
- **DB and DDB:** DB matches Excel by rounding its rate to three decimal places, running periods from 1 through life, and adding a partial trailing period when the first year is partial (`month` below 12, so `DB(1000000, 100000, 6, 7, 7)` returns 15,845.10, which Formula.js rejected). DDB is Excel's closed form, a fractional period included: what the earlier periods leave, `cost·(1 − rate)^(per − 1)`, depreciates at `factor/life`, capped where the book value would pass the salvage (`DDB(100, 10.233, 4.2312, 3.2, 1.5)` is 13.5327, as Excel's; Formula.js's loop stopped at whole periods). It takes one step for any period. DB, VDB, CUMIPMT, and CUMPRINC reject any period above 1,000,000 with `#DOMAIN!` (`"DB needs a period of at most 1,000,000"`) because their per-period loops would hang on huge periods ([[engineering#Performance]]).
- **NPV:** NPV matches Formula.js's formula while using `prep: zero` so a blank period represents a zero cash flow (matching the finance nodes' `cash_prep`) rather than dropping the period and shifting later cash flows.
- **DB with salvage above cost:** DB depreciates nothing (0), where Excel's formula answers a negative depreciation (`DB(1, 10, 4, 2, 2)` is −0.879 there).

## Array-returning names and complex numbers

UNIQUE, SORT, MODE.MULT, FREQUENCY, the regression quartet (TREND, GROWTH, LINEST, LOGEST), and the IM* family are native Solenoid implementations rather than Formula.js ports. Formula.js built its array functions around 2-D spreadsheet ranges with unvetted edge cases and mutated its arguments in place ([[formula-language#The dispatch ladder]]), while its IM* functions accepted complex numbers only as text and rejected Solenoid's native complex values.

## Names

- **No cell references:** values reach a formula on cables and names, never as a reference to a cell, so OFFSET and ISREF (whose answers describe a sheet's layout) and INDEX's area number (a choice among referenced areas) have nothing to answer: OFFSET and ISREF are unknown names, and INDEX takes at most three arguments.

Dotted Excel names that Formula.js attached as properties on callable parent functions (`CEILING.MATH`, `NORM.S.DIST`, `T.TEST`) are ordinary top-level names in Solenoid. The formula editor's completion list and the dispatcher read the same set (`engine_function_names`), ensuring no offered function name can fail to dispatch. `formulaTier1.test.ts` and `formulaNodeParity.test.ts` verify dispatch of dotted names.
