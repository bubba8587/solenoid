---
aliases: ["Formula function notes"]
tags: [spec, computation]
---
<!-- [[B16]] oneFormulaSurface, [[C15]] matricesInFormulas, [[C17]] shareImpl, [[C24]] arraySemantics, [[C44]] dateSerials, [[C45]] excelComparisons, [[C48]] appendLadder, [[C51]] formulaNaming, [[C80]] blankArgIsExcelBlank -->

# Spec: Formula function notes

Serves [[B16]] oneFormulaSurface, [[C15]] matricesInFormulas, [[C17]] shareImpl, [[C24]] arraySemantics, [[C44]] dateSerials, [[C45]] excelComparisons, [[C48]] appendLadder, [[C51]] formulaNaming, and [[C80]] blankArgIsExcelBlank. This companion to [[formula-language]] documents per-function behavior not already determined by argument routing.

This section documents per-function behavior not already determined by argument routing. Because nodes and formulas call shared kernels ([[C17]] shareImpl), kernel algorithms live in [[shared-kernels]], and intentional divergences from Excel or Formula.js live in [[excel-divergences]]. Omitted optional arguments take their defaults; blank arguments follow [[formula-language#Blank and omitted arguments]].

## Logic and choice

- **IF(test, [then], [else])** evaluates its condition through `if_test` (shared with the IF node): a blank test returns blank, nonzero numbers are true, and text (even `"TRUE"`) returns `#VALUE!` ([[C10]] socketLattice). Omitting `else` with a false test returns `FALSE`, and omitting `then` with a true test returns `TRUE`. An empty branch slot (`IF(x,,y)`) evaluates as 0 (matching Excel per [[C80]] blankArgIsExcelBlank), while a blank *value* in a branch stays blank.
- **IFS(test1, value1, …)** evaluates each test through `if_test` (matching the IFS node) and returns the value for the first true test. A blank test before any true test returns blank, an unreadable test or odd argument count returns `#VALUE!`, and no matching test returns `#N/A`.
- **CHOOSE(index, v1, …)** follows the Choose node's rules: a blank index returns `#SYNTAX!` (a required setting per [[input-roles]]), fractional indices truncate (`CHOOSE(2.7, …)` picks the second item), indices outside 1…n return `#VALUE!`, and the selected value passes through unchanged (including blank). Because CHOOSE is `inspectsNull`, blanks in unselected branches do not blank the result.
- **NAND, NOR, and XNOR** are variadic three-valued functions matching the Boolean Op node: each operand converts to a logical (nonzero numbers are true; text returns `#TYPE!`), unknowns (null) propagate via Kleene logic, and results are logicals. XNOR is true when an even number of inputs are true, and any unknown produces unknown.
- **ISCLOSE(a, b, [tolerance])** tests `|a − b| ≤ tolerance` (default 10⁻⁹) and returns blank if an operand is blank. **ISBOOLEAN** returns true only for a logical value.
- **CLAMP(x, lo, hi)** returns `#VALUE!` for non-numeric inputs. **BETWEEN(values, low, high)** (inclusive) and **IS, ISNOT, ABOVE, BELOW, ATLEAST, ATMOST(values, x)** are the Sets pack's comparison functions sharing the operator kernel (see [[formula-language#Scalar operators]]).

Tests:

- `excelFormula.test.ts` verifies that untaken IF, IFS, and CHOOSE branches do not propagate errors and that an empty IF branch evaluates to 0.
- `noTextGuessing.test.ts` verifies that conditions refuse the text `"TRUE"`.
- `excelFunctions.test.ts` verifies that CLAMP bounds numbers and BETWEEN returns logicals, both advertised.
- `comparisonFunctions.test.ts` verifies comparison functions and BETWEEN against their nodes and operators.
- `cardsRefuseText.test.ts` verifies that NAND, NOR, and XNOR refuse text item-by-item matching the Boolean Op node.

## Math

- **ROUND, ROUNDUP, and ROUNDDOWN** call `round_digits` (`excel_functions.rs`, shared with the ROUND node). ROUND rounds half away from zero (`ROUND(-2.5, 0)` is −3, matching Excel). The digit count truncates toward zero (blank defaults to 0), and the scaled value is normalized to 15 significant digits before rounding so binary representation noise never flips a boundary (`ROUND(1.005, 2)` is 1.01, and `ROUNDUP(0.1+0.2, 1)` is 0.3).
- **POWER** shares the `^` operator and Arithmetic node's power op: `POWER(0, 0)` is 1 ([[B16]] oneFormulaSurface) and `POWER(0, -1)` is `#DIV/0!`.
- **LOG2** returns `#DOMAIN!` for x ≤ 0 (matching LN per [[C24]] arraySemantics), and **HYPOTENUSE(x, y)** returns blank if either operand is blank.
- **ERF.PRECISE and ERFC.PRECISE** are Excel's single-argument aliases and delegate directly to ERF and ERFC.
- **CONVERT** delegates to the unit system over the Convert node's unit table, accepting Excel codes or unit IDs ([[excel-divergences]]).
- **MOD and QUOTIENT** implement two distinct division conventions, matching Excel ([[C139]] mathlibLaws). MOD uses floored division so its remainder takes the divisor's sign (`MOD(-7, 3)` is 2) and satisfies `n = d·INT(n/d) + MOD(n, d)` (Lean's `Int.fmod_add_fdiv_mul`). QUOTIENT truncates toward zero (`QUOTIENT(-7, 3)` is −2) and pairs with the truncated remainder `n − d·QUOTIENT(n, d)` (`Int.tmod_add_tdiv_mul`). Consequently, `d·QUOTIENT(n, d) + MOD(n, d)` equals n only when n and d have the same sign, which both node descriptions note (both lemmas live in Lean core's `src/Init/Data/Int/DivMod/Lemmas.lean` at v4.36.0-rc2).

Tests:

- `excelFunctions.test.ts` verifies half-away-from-zero ROUND, `#DOMAIN!` errors for SQRT/LN/LOG10/SQRTPI/ASIN/ACOS/ATANH, MOD's divisor sign, ATAN2's Excel argument order, `#DIV/0!` for zero-divisor MOD and QUOTIENT, and CONVERT's unit table.
- `broadcastContract.test.ts` verifies that `0^0` equals 1.
- `properties.rs` (solenoid-core) `mod_and_quotient_keep_their_division_laws` verifies both division laws across random integers of every sign.

## Text

- **Numeric formatting:** Text functions format numbers through `number_to_text` at 15 significant digits so `(0.1+0.2) & "kg"` evaluates to `0.3kg`.
- **TEXTJOIN, CONCAT, and CONCATENATE:** In TEXTJOIN(delimiter, ignore_empty, …), only `FALSE` or 0 preserves empty strings; an empty `ignore_empty` slot evaluates as `TRUE` (matching Excel), whereas a blank value evaluates as `FALSE` ([[formula-language#Blank and omitted arguments]]). CONCAT and TEXTJOIN take whole ranges, whereas CONCATENATE is element-wise.
- **VALUETOTEXT** implements only Excel's concise form (format 0), matching Cast to Text with no format.
- **REGEXTEST, REGEXEXTRACT, and REGEXREPLACE** accept Excel's documented optional arguments. `case_sensitivity` is 0 (case-sensitive, default, matching the Regex node's Match case button) or 1 (case-insensitive), returning `#VALUE!` otherwise. REGEXREPLACE's `occurrence` is 0 (default, all matches), n (nth match), or -n (nth from end), truncating fractions and returning `#VALUE!` on non-finite values (shared with the node via `regex_occurrence`). REGEXEXTRACT's `return_mode` is 0 (first match, default), 1 (all matches as a list), or 2 (first match's capture groups as a list).
- **SIMILARITY, LEVENSHTEIN, and FUZZYMATCH:** SIMILARITY(a, b, [method]) accepts `ratio` (default), `damerau`, `jaro_winkler` (alias `jaro`), or `levenshtein` case-insensitively with `-` and spaces mapped to `_`, returning `#DOMAIN!` otherwise. LEVENSHTEIN(a, b) returns raw edit distance. FUZZYMATCH(text, candidates, [threshold], [method]) returns the highest-scoring text candidate (default threshold 0.6) or `#N/A` if none meets the threshold.
- **PADTEXT, TRUNCATETEXT, SLUGIFY, and WRAPTEXT:** PADTEXT(text, width, [side], [fill]) defaults `side` to `right` (also accepting `left`, or `center` / `both`) and `fill` to a space. TRUNCATETEXT defaults its ellipsis to "…", SLUGIFY defaults its separator to `-`, and WRAPTEXT rejects widths below 1 with `#DOMAIN!`.
- **HASH, UUID, and Base64:** HASH(text, [algorithm]) defaults to SHA-256; it lowercases the algorithm name, strips `-`, `_`, and spaces, validates against `HASH_ALGORITHM_META` (`#DOMAIN!` otherwise), and computes lowercase hex digests over UTF-8 in `hash_ops.rs`. UUID() returns a cryptographically random v4 UUID. Base64 uses standard padded encoding over UTF-8 and passes invalid base64 through unchanged.
- **TEMPLATE(text, v0, v1, …)** supports positional placeholders only (`{0}`, `{1}`, `{0:0.00}`), rejecting named placeholders with `#NAME?` (named placeholders belong to the Template node, which creates sockets for them) and formatting numbers through TEXT with General (`@`) as the default spec.
- **Blank propagation:** Solenoid-native text functions (REVERSETEXT, UNACCENT, LINKNAME, LINKPATH, SLUGIFY, PADTEXT, TRUNCATETEXT, WRAPTEXT, SPELLNUMBER, DECODEURL, Base64 functions, HASH, and TEMPLATE) return blank for blank text inputs.

Tests:

- `formulaTier1.test.ts` verifies node-formula parity for TEXTSPLIT, TEXTAFTER, TEXTBEFORE (including blank on not-found), ENCODEURL, and REGEX functions (including capture groups, occurrence targeting, and `$n`/`${name}`/`$0`/`$$` expansions), plus FIND/SEARCH empty-needle bounds, SEARCH wildcards, and VALUE comma grouping.
- `formulaReviewFixes.test.ts` verifies that REGEXTEST's third argument is `case_sensitivity` and rejects values other than 0 or 1 with `#VALUE!`.
- `blankArgIsExcelBlank.test.ts` verifies TEXTJOIN's empty `ignore_empty` slot versus blank value.
- `excelFormula.test.ts` verifies 15-significant-digit numeric formatting in TEXTJOIN, CONCAT, and CONCATENATE.

## Dates and times

- **Shared UTC serial model:** All date functions call the date nodes' shared kernels on a single UTC serial model ([[C44]] dateSerials; see [[shared-kernels#Date kernels]]), and every date function supports days before 1900 as dates ([[date-values#Days before 1900]]).
- **DATE(year, month, day):** The year is literal, and a blank day evaluates as 0 (the last day of the preceding month).
- **DAYS, DAYS360, YEARFRAC, WEEKDAY, WEEKNUM:** DAYS(end, start) is signed; DAYS360(start, end, [method]) uses European 30/360 when `method` is `TRUE`; YEARFRAC defaults its basis to 0; WEEKDAY and WEEKNUM default their return type to 1.
- **DATEDIF(start, end, unit)** rejects a start date after the end date for every unit with `#DOMAIN!` (matching Excel, whereas the Date Diff node's Days op preserves sign), and rejects unknown units with `#DOMAIN!`.
- **TODAY() and NOW():** TODAY() returns today's local calendar date as an integer serial, and NOW() returns the local wall clock with its fractional time of day. Both read the calculation pass's clock (`engineClock`, sourced from `wallClockSerial`) shared with the Today / Now node and relative date strings such as `tomorrow`, so the calendar day turns at local midnight when rollover recalculates.
- **FROMEPOCH, TOEPOCH, and DATETRUNC:** FROMEPOCH(value, [unit]) and TOEPOCH(date, [unit]) accept `s` (default) or `ms` case-insensitively and reject other units with `#DOMAIN!`. DATETRUNC(date, [unit], [ceiling]) defaults to `day` and rejects unknown units with `#DOMAIN!`.
- **TIMEZONECONVERT(datetime, from, to)** converts a datetime serial from one IANA zone's wall clock to another via the Time Zone Convert node's `convert_zone`, returning blank if any argument is blank.

Tests:

- `excelFormula.test.ts` verifies that TODAY() is a whole-day date and NOW() includes time of day, and that TEXT formats dates with date codes while passing numeric codes through.
- `excelFunctions.test.ts` verifies that YEAR, EOMONTH, and datetime extractors match the Date Part node and that date-returning functions return typed dates rather than bare serials ([[D114]] dateIsAKind).
- `formulaTier1.test.ts` verifies that YEARFRAC basis 1 uses 366 when a February 29 falls inside the span.
- The date-values test suite ([[date-values#Functions]]) and `dates_before_1900.rs` (solenoid-core) cover additional date behavior.

## Statistics

- **Shared kernels and input prep:** Statistics functions call the corresponding node kernels (Aggregate, Rank & Percentile, Correlation, Mode, Fisher). Because `prep_range_args` prepares range arguments beforehand, registrations collect numbers directly, skipping text (including numeric text per [[C10]] socketLattice) when the function does not refuse text first ([[D109]] aggregatesRefuseText) and keeping first-class infinities as the nodes do.
- **Flat Excel defaults:** Flat Excel spellings use Excel's defaults: STDEV and VAR are sample forms, PERCENTILE and QUARTILE are inclusive, MODE is single, and COVAR is population.
- **Linear regression and rank:** SLOPE, INTERCEPT, STEYX, and RSQ take Excel's argument order (known Ys first). FORECAST.LINEAR(x, known_ys, known_xs) calls the node's `linear_fit` and returns `#DIV/0!` on zero-variance Xs. PERCENTRANK(array, x, [significance]) computes the inclusive form defaulting to 3 significant digits.
- **Extended hypothesis tests:** Tests beyond Excel's four call the Hypothesis Test node's kernels: ANOVA and KRUSKAL take each group as a separate list argument (whereas the node reads matrix columns), MANNWHITNEY, WILCOXON, and KSTEST take two lists, and FISHEREXACT(a, b, c, d), PROPTEST(x1, n1, x2, n2), and BINOMTEST(k, n, p) take scalars. T.TEST(a, b, tails, type) defaults tails to 2 and returns `#DOMAIN!` if type is not 1, 2, or 3 or tails is not 1 or 2.
- **PROB and COUNTDISTINCT:** In PROB(range, probabilities, lower, [upper]), an omitted upper bound equals the lower bound. COUNTDISTINCT counts unique values by content (`set_key`), skipping blanks and returning any error in the list.
- **Distributions:** Functions absent from Formula.js (T.DIST, T.DIST.RT, T.DIST.2T, T.INV, T.INV.2T, CHISQ.DIST.RT, CHISQ.INV.RT, F.DIST.RT, F.INV.RT, GAMMA.DIST, GAMMA.INV) call the core's own kernels; all other distributions (NORM.*, CHISQ.DIST, CHISQ.INV, F.DIST, F.INV, BETA.*, LOGNORM.*, WEIBULL.DIST, EXPON.DIST, BINOM.DIST, BINOM.INV, POISSON.DIST, HYPGEOM.DIST, NEGBINOM.DIST) call the Distribution node's `dists.rs` specs with Excel's argument order mapped to value-then-parameters. Any out-of-domain parameter or x returns `#DOMAIN!` (Excel's `#NUM!`) on both surfaces ([[C24]] arraySemantics). The `cumulative` flag accepts `TRUE`, 1, `"true"`, or `"1"`. BETA.DIST and BETA.INV support Excel's optional [A, B] bounds by mapping x to `(x − A)/(B − A)`, scaling density by `1/(B − A)`, mapping quantiles back, and returning `#DOMAIN!` if B ≤ A.
- **RANDDIST(family, n, [params…])** draws n values (rounded, maximum 100,000) from a Distribution-node family by inverse CDF, providing the formula counterpart to the node's `sample` form. Family names are case-insensitive with spaces mapped to hyphens (unknown names return `#DOMAIN!` listing valid families), omitted parameters take node defaults, non-finite draws become blank, and calls are volatile like RAND (drawing a fresh stream on every evaluation whereas the node holds draws per recalculation).
- **FITDIST(sample, [family]):** FITDIST(sample) returns the name of the best-fitting family by AIC; FITDIST(sample, family) returns that family's parameters in Distribution-node order. Both `lognormal` and `exponential` are accepted spellings; unknown families return `#DOMAIN!`, and samples a family cannot fit return `#VALUE!`.
- **Regression quartet (TREND, GROWTH, LINEST, LOGEST):** TREND(known_ys, [known_xs], [new_xs], [const]) and GROWTH (exponential counterpart) fit and predict, while LINEST(known_ys, [known_xs]) returns `[slope, intercept, R²]` and LOGEST(known_ys, [known_xs]) returns `[m, b]`.
  - Pairs are prepared via `pair_present`: errors return immediately, blank-sided pairs drop, and ragged tails truncate. Omitted Xs default to 1…n and omitted new Xs default to known Xs.
  - TREND and GROWTH honor Excel's `const`: `FALSE` fits through the origin (b = 0 for TREND, b = 1 for GROWTH via least squares on ln y). LINEST and LOGEST omit `const` and `stats` until their output shapes match Excel.
  - Errors in prediction targets return immediately, blank targets drop, and text in Ys, Xs, or new Xs returns `#VALUE!` ("Known Ys need numbers", [[C10]] socketLattice).
  - Blank `known_ys` returns blank; LINEST and LOGEST with zero-variance Xs (two or more points) return `#DIV/0!` ("Known Xs have zero variance", matching the node); GROWTH and LOGEST with any y ≤ 0 return `#DOMAIN!` ("Exponential fit needs every y above 0", matching the Fit node's exponential op per [[C24]] arraySemantics); unfittable TREND or GROWTH returns `[]`.
- **INTERPOLATE** covers both modes of the Interpolate node under one name ([[formula-language#Derived names are unique]]), selected by the first argument's rank.
  - List mode (`INTERPOLATE(known_ys, known_xs, new_xs)`) requires all three arguments (`#VALUE!` otherwise), prepares pairs with `pair_present`, and evaluates linear interpolation via `interpolate` (`fns_lists.rs`). Text in `known_ys`, `known_xs`, or `new_xs` returns `#VALUE!` naming the argument ("INTERPOLATE: known_ys need numbers", [[C10]] socketLattice); query errors return immediately, blank queries stay blank in place, and scalar queries return scalars.
  - Grid mode (`INTERPOLATE(table, [xs], [ys], [forecast])`) takes a matrix first and runs [[bordered-grid-fill]], where a blank positional argument acts as an omitted 1, 2, 3 axis (like an unwired socket) and `forecast` defaults to `TRUE`.
- **FORECAST.ETS family:** FORECAST.ETS, FORECAST.ETS.CONFINT, and FORECAST.ETS.SEASONALITY call the Forecast (ETS) node's kernel (see [[shared-kernels#Signal and forecasting kernels]]).

Tests:

- `excelFunctions.test.ts` verifies flat-name defaults (STDEV, VAR, MODE, PERCENTILE, QUARTILE, COVAR), RANK returning `#N/A` when absent, TRIMMEAN at 0.2 over five values trimming nothing, PERCENTRANK interpolation and truncation, and STANDARDIZE returning `#DOMAIN!` for non-positive standard deviation.
- `formulaReviewFixes.test.ts` verifies F.TEST's two-tailed p-value, T.TEST's paired/pooled/Welch selection and one-tail halving, `#DOMAIN!` on invalid type or tails, PROB's omitted upper bound, and INTERPOLATE dropping incomplete pairs and refusing text.
- `formulaTier1.test.ts` verifies FORECAST.LINEAR parity and `#DIV/0!` on zero-variance Xs, plus TREND and GROWTH with `const` set to `FALSE`.
- `rangeRouting.test.ts` verifies whole-range behavior for TREND, GROWTH, LINEST, and LOGEST (default `new_xs`, Forecast node shape matching, exponential log-scale R², `#DOMAIN!` for y ≤ 0, and dropped blank pairs).
- `distributionFormula.test.ts` verifies distribution formulas against both the Distribution node and absolute Excel examples, including BETA bounds, `#DOMAIN!` refusals, CHISQ/F/GAMMA at and below 0, RANDDIST sampling and unknown-family refusal, and infinite-count refusal in BINOM.INV and HYPGEOM.DIST.
- `formulaMatrix.test.ts` verifies that INTERPOLATE selects list vs. grid mode from the first argument's rank.
- `logicals_in_aggregates.rs` (solenoid-core) verifies that aggregates treat `TRUE` as 1 and `FALSE` as 0 whether typed or inside lists ([[D108]] aggregatesCountLogicals).

## Finance

- **Bonds, coupons, discounts, and T-bills:** COUP*, ACCRINTM, INTRATE, RECEIVED, YIELDDISC, TBILLEQ, TBILLPRICE, TBILLYIELD, PRICEMAT, YIELDMAT, DURATION, MDURATION, PRICE, YIELD, ODDFPRICE, ODDFYIELD, ODDLPRICE, and ODDLYIELD call the finance nodes' kernels in Excel's argument order. Arguments producing `#NUM!` in Excel return `#DOMAIN!` naming the violation, and only missing dates return blank ([[C24]] arraySemantics). ODDF functions take both an issue date and a first-coupon date, whereas ODDL functions take only a last-interest date.
- **IRR, MIRR, and XIRR:** IRR(values), MIRR(values, finance_rate, reinvest_rate), and XIRR(values, dates) prepare cash flows with `cash_prep` and `dated_prep`: blank cash flows become 0 and blank dates return blank. IRR and MIRR skip text among cash flows (matching Excel), whereas XNPV and XIRR return `#VALUE!` on text in cash flows or dates ([[C10]] socketLattice). Fewer than two cash flows return blank, and solver failure returns `#CONV!` noting that no internal rate of return may exist. XIRR (node and formula via `xirr` in `finance_ops.rs`) rejects any date earlier than the first date with `#DOMAIN!` (Excel's `#NUM!`) so negative exponents cannot corrupt the solver.
- **VDB** switches from declining balance to straight-line when straight-line yields a larger charge by default, or stays on declining balance throughout when `no_switch` is `TRUE` (matching Excel). `factor` defaults to 2; negative cost or salvage, non-positive life or factor, or periods violating 0 ≤ start ≤ end ≤ life return `#DOMAIN!`.
- **Return series:** LOGRETURNS, SIMPLERETURNS (`pₜ / pₜ₋₁ − 1`, preserving length with a leading blank unlike DIFF's PCTCHANGE which is one shorter), CUMRETURNS, DRAWDOWN, MAXDRAWDOWN, CAGR(list, [periods per year]), VOLATILITY(list, [periods per year]), SHARPE(list, [risk-free rate per period], [periods per year]), and SORTINO (same arguments as SHARPE) expose the Returns node's ops. Periods per year defaults to 1 and risk-free rate defaults to 0.

Tests:

- `formulaTier1.test.ts` verifies node-formula parity and `#DOMAIN!` checks for COUPNUM, COUPDAYBS (including 30/360 end-of-February handling), PRICE/YIELD round-trips, DURATION, MDURATION, and VDB (with `no_switch`).
- `excelFunctions.test.ts` verifies that cash-flow functions consume whole lists matching the nodes.
- `noTextGuessing.test.ts` verifies that XNPV and XIRR refuse text in cash flows while IRR and MIRR skip it.
- `coreLimits.test.ts` verifies that PRICE and YIELD with far maturities do not iterate over every intermediate coupon.

## Lookup and reference

- **XLOOKUP and XMATCH:** XLOOKUP(lookup, keys, values, [if_not_found], [match_mode], [search_mode]) and XMATCH(lookup, keys, [match_mode], [search_mode]) call `xmatch_index`, the XMATCH node's kernel, on Solenoid's 1-D list model.
  - `match_mode` accepts 0 (exact, default when omitted), 1 (next larger), or −1 (next smaller); wildcard mode (2) returns `#VALUE!` ("isn't supported"), and any other value returns `#VALUE!`. Approximate matches compare numeric lookups against numeric keys and text lookups against text keys case-insensitively in character-code order ([[C59]] byteStringOrder, matching Excel's sorted-text lookups); any other lookup type returns `#VALUE!`.
  - `search_mode` accepts 1 (first, default) or −1 (last); binary search (±2) returns `#VALUE!` because every search scans the full list. A blank mode argument evaluates as 0 ([[formula-language#Blank and omitted arguments]]), which `search_mode` rejects as Excel does.
  - Both functions declare `matrixArgs` so matrices reach them whole and orientation-free 1-D vectors (1 × N or N × 1) flatten into lists, while true 2-D grids in lookup or return arrays return `#VALUE!`.
  - Array lookup values spill element-by-element (matching Excel): lists and 1 × N or N × 1 matrices spill into matching results, whereas a true 2-D grid lookup value returns `#SHAPE!`. This spill behavior is specific to the lookup family rather than general argument lifting ([[formula-language#Argument routing]]).
  - XLOOKUP requires equal lookup and return array lengths (`#VALUE!` otherwise) and returns `if_not_found` when supplied or `#N/A` on no match. XMATCH returns a 1-based position.
- **INDEX(array, [row], [col])** calls the INDEX node's shared accessor `index_into` so formulas match the node (see [[shared-kernels#Index access]]).

Tests:

- `excelFunctions.test.ts` verifies exact matching, 1 × N and N × 1 lookup arrays, `#VALUE!` on 2-D grid arrays, spilling on list and 1-row lookup values, and `#SHAPE!` on 2-D grid lookup values.
- `excelFormula.test.ts` verifies case-insensitive text matching in XLOOKUP and XMATCH, plus INDEX whole-axis 0 and out-of-range `#REF!`.
- `blankArgIsExcelBlank.test.ts` verifies blank match and search mode arguments.
- `coreLimits.test.ts` verifies that multi-lookup lists index keys once, reverse search finds the last match, and text matches case-insensitively.

## Lists

- **Scalar widening and shared kernels:** List functions call the list nodes' kernels ([[shared-kernels#List kernels]]). A bare scalar argument widens to a one-element list just as cabling a Number into a list socket does (`REVERSE(5)` returns `[5]`), while a blank argument becomes an empty list.
- **Declared formula overrides:** Formula names for Sets and Fill ops (`SETUNION`, `FILLVALUE`, and siblings) are declared explicitly on `SET_OP_META`, `SET_RELATION_META`, and `FILL_OP_META` because despacing their op labels would collide with other names ([[engineering#An override lives on the declaration it overrides]]).
- **Generation caps:** LINSPACE, REPEAT, GEOMETRIC, RANGE, PADLEFT, and PADRIGHT enforce caps at the formula boundary just as their nodes do: non-finite counts return `#VALUE!`, and counts above `MAX_GENERATED` return `#OVERFLOW!` ([[C17]] shareImpl, one function, one limit). Because RANGE(start, [stop], [step]) takes no count argument, it caps on implied length (`range_count`) and rejects endless walks with `#VALUE!`. FIBONACCI caps itself at 78 terms.
- **RUNNING(op, list, [window])** exposes the Running node under one name with the aggregator passed as a text argument ([[C26]] opArgDistinct): SUM, AVERAGE (or AVG), MIN, MAX, MEDIAN, PRODUCT, or STDEV (case-insensitive; any other string returns `#VALUE!` listing valid ops). A blank op or list returns blank; an omitted, blank, or 0 window is cumulative, a positive integer is a sliding window, and any other window returns `#DOMAIN!`. Under [[B11]] maximalMerge, cumulative and rolling calculations share the single Running node with no mode switch because Window alone controls the mode (0 runs from the start; N covers the last N items); reopen only if startup handling diverges in ways a single rule cannot express.
- **LENGTH and CONTAINS:** LENGTH counts every slot including blanks (requiring the whole-list route). CONTAINS(list, value) rejects matrices with `#SHAPE!`.
- **COALESCE and FILLVALUE:** COALESCE(list, fallback1, …) is variadic (matching the node's extensible Else rows) and selects the first non-blank value per position across the list and each fallback; list fallbacks extend output length, scalar numbers broadcast, and other fallbacks are ignored. FILLVALUE(list, value) replaces every blank with the given value.
- **Signal and outlier functions:** ISOUTLIER(list, [method], [threshold]) defaults to method `z` and also accepts `iqr` or `mad` (`#DOMAIN!` otherwise) with each method's default threshold. DECOMPOSE(list, period, component, [model]), SAVGOL(list, window, order), LOWESS(list, [frac]) (default 2/3), GAUSSIANSMOOTH(data, sigma), MEANSMOOTH(data, [size]), MEDIANSMOOTH(data, [size]), and FINDPEAKS(list, [height], [distance], [prominence]) (returning peak positions) call the signal kernels.
- **SHUFFLE and RANDSAMPLE:** SHUFFLE(list) is volatile, generating a fresh permutation on every evaluation (whereas the Shuffle node holds keys until recalculation). RANDSAMPLE(list, [count], [weights]) draws `count` items with replacement (defaulting blank `count` to list length), optionally weighted by non-negative per-item weights where weight 0 is never drawn. Negative counts, mismatched weight lengths (`#SHAPE!`), all-zero weights, or empty inputs return `#VALUE!` (or `#SHAPE!` for length mismatch). RANDSAMPLE is volatile like SHUFFLE, while the Shuffle node's Sample op holds draws per recalculation (`sample_with`, `fns_random.rs`).
- **SPARKLINE(range, [type])** renders a compact 80 × 20 SVG chart as a `data:image/svg+xml` string so Frame cells display it inline as an image ([[engineering#Untrusted content]]).
  - `type` accepts `line` (default, including blank), `column`, or `winloss` case-insensitively (matching the Sparkline node); unknown types return `#VALUE!` listing valid types.
  - `range` accepts a list or a matrix read row by row, skipping text, booleans, and blanks, returning the first cell error, and returning blank when no numbers exist.
  - Ranges exceeding 40 numbers are averaged into 40 equal buckets (`sparkline` in `crates/solenoid-core/src/fns_lists.rs`) so cell payloads stay compact.
  - Output uses one path (line or column in gold) or two paths (green and vermilion for win/loss) with one-decimal coordinates, embeds Default palette hex colors tagged with `class='sol-spark'`, and is dynamically repainted into the active theme palette by `CellImage` (`components/cubeCell.tsx`) via `repaintSparkline` and `SPARK_SLOTS` (matching the Sparkline node).

Tests:

- `formulaTier3.test.ts` verifies node-formula parity across list functions (REVERSE, SLICE, NTHELEMENT, INTERLEAVE, PADLEFT, PADRIGHT, DIFF, NORMALIZE, LENGTH, ARGMAX, ARGMIN, ARGSORT, WHICH, CONTAINS, weighted statistics, generators, Set and Fill families, COALESCE, RANGE, CONCATLISTS), checks RUNNING's single-name design and refusal of per-op RUNNING* names, verifies null/error preservation, scalar widening, generator caps, volatile SHUFFLE, and weighted RANDSAMPLE.
- `formulaReviewFixes.test.ts` verifies blank needle in CONTAINS, `#SYNTAX!` for blank SLICE/NTHELEMENT/PADLEFT settings, FILLVALUE filling blanks, DIFF missing neighbors, and zero-step RANGE errors.
- `dispatchThrow.test.ts` verifies that NTILE and GAUSSIANSMOOTH refuse counts exceeding allocation or loop limits.
- `sparklineFormula.test.ts` verifies SPARKLINE SVG output for line, column, and win/loss modes, type validation, error propagation, blank/text skipping, row-major matrix reading, 40-bucket capping, palette repainting, and clean CSV/frontmatter round-trips.

## Matrices and dynamic arrays

- **Shape normalization:** Matrices enter unchanged, lists enter as a single row ([[C10]] socketLattice), scalars enter as 1 × 1, and blanks remain blank.
- **COLUMNS and ROWS** share the Table Info node's shape rules: a list counts as 1 row with length columns, a scalar counts as 1 × 1, and a blank is unknown.
- **Stacks and selection:** HSTACK, VSTACK, and XSTACK(axis, …) (requiring `"v"` or `"h"`, else `#VALUE!`) share the Stack node's kernels: blank inputs drop, empty inputs return blank, and ragged edges pad with `#N/A` ([[C48]] appendLadder). CHOOSECOLS and CHOOSEROWS flatten their trailing arguments into the index list.
- **EXPAND(array, rows, [cols], [pad_with])** grows an array while keeping any axis whose target count is blank ([[input-roles]]); an omitted `pad_with` pads with blank rather than Excel's `#N/A`.
- **Linear algebra:** MMULT requires complete numeric matrices with matching inner dimensions (`#SHAPE!` otherwise). MDETERM and MINVERSE require square matrices (`#SHAPE!` otherwise); MDETERM of a singular matrix is 0 (matching Excel), while MINVERSE of a singular matrix is `#DIV/0!`, detected at any scale ([[shared-kernels#Matrix kernels]]). MUNIT(n) builds an n × n identity matrix.
- **DIAGONAL and OUTER:** DIAGONAL(list) matches `numpy.diag`, placing a list on the diagonal of a square matrix with 0 elsewhere (only the node offers a blank off-diagonal); although the implementation can extract a matrix diagonal, DIAGONAL does not declare `matrixArgs`, so matrix arguments return `#SHAPE!` before reaching it. OUTER(a, b) returns the outer product matrix.
- **TRACE, MATRIXRANK, NORM, SOLVE, EIGENVALUES, and EIGENVECTORS** call the Matrix Determinant, Solve, and Eigen nodes' kernels. SOLVE(A, b) requires square A with matching row count in b (`#SHAPE!`) and returns `#DIV/0!` for scale-invariant singular A; eigen functions require square symmetric matrices.
- **SPECTRUM and HISTOGRAM2D:** SPECTRUM(list, [rate]) returns the FFT node's one-sided spectrum as `[frequency, magnitude, phase]` rows. HISTOGRAM2D(xs, ys, kx, ky) returns only the ky × kx count matrix (`counts[y bin][x bin]`, matching the Histogram node's 2-D grid without separate coordinate outputs), returning blank if no finite pairs exist; it pairs samples by index, skips non-finite pairs, clamps each axis to 1–100 equal-width bins, and collapses constant axes to one bin.
- **WRAPROWS and WRAPCOLS(list, count, [pad_with]):** Blank list or count returns blank; `count` truncates via `wrap_count` (`fns_matrix.rs`, shared with Table Reshape), values below 1 return `#DOMAIN!` (Excel's `#NUM!`), and default padding is `#N/A` ([[C48]] appendLadder).
- **TOCOL and TOROW(array, [ignore], [scan_by_column]):** TOCOL stacks cells into a one-column table, while TOROW flattens them into a list (one row) ([[D85]] columnsStayColumns), making TOROW the explicit converter from tables or columns to lists. Both scan row by row unless `scan_by_column` is `TRUE`; `ignore` accepts 0 (keep all), 1 (skip blanks), 2 (skip errors), or 3 (skip both), returning `#VALUE!` for other values or non-boolean `scan_by_column`. Table Reshape's TOCOL and TOROW ops share `flatten_args` (`fns_matrix.rs`).
- **SEQUENCE(rows, [cols], [start], [step]):** One column returns a 1-D list (matching the Sequence node), while multiple columns wrap row by row. Blank rows return blank, counts truncate, negative counts return `#VALUE!`, and zero rows or columns return an empty list.
- **SORT, SORTBY, FILTER, and UNIQUE** (`crates/solenoid-core/src/shapers.rs`: `sort`, `sort_by`, `filter`, `unique`) accept lists or tables, treating a list as one row ([[D85]] columnsStayColumns) and returning a list whenever one row remains.
  - SORT(array, [sort_index], [sort_order], [by_col]) sorts rows by column `sort_index` (or columns by row `sort_index` when `by_col` is `TRUE`), returning `#VALUE!` for out-of-range indices (so a list is unchanged unless `by_col` is `TRUE`).
  - SORTBY(array, by_array1, [sort_order1], …) infers sort axis from key shape (one-column tables sort rows, rows/lists sort columns), applying keys in order with independent directions and returning `#VALUE!` for mixed orientations or mismatched lengths.
  - FILTER(array, include, [if_empty]) infers filter axis from the mask shape (column masks keep rows, row masks keep columns; mismatched length returns `#VALUE!`), returning `if_empty` if supplied when empty. Include cells evaluate through `if_test` (non-boolean text returns `#VALUE!`, blank excludes, first include error returns immediately, while data errors remain in place per [[E10]] pickVsAggregateErrors). Grids are never filtered cell-by-cell; flatten via TOCOL first ([[C49]] filterOneJob). FILTER's computed mask has no card twin because the List Filter node uses condition rows instead.
  - UNIQUE(array, [by_col], [exactly_once]) keeps first occurrences of distinct rows (or columns with `by_col`), or only singletons when `exactly_once` is `TRUE` (leaving a list unchanged without `by_col`).
  - Sort orders other than 1 or −1 return `#VALUE!`, and settings use declared input roles so blanks fall back to defaults ([[input-roles]]). Sorting uses `compare_list_cells`: numbers numerically, text by character code ([[C59]] byteStringOrder), then `FALSE` and `TRUE`, with blanks, errors, and NaN stably last in either direction.
- **Set Cell** has no formula counterpart because variadic matrix writes lack a clean formula signature. The Set Cell node extends each write from its anchor by value shape (scalar to one cell, list to a row segment, matrix to a block), applies writes in order so later writes win, and returns `#REF!` naming the overflowing axis with no clipping.
- **TAKE and DROP(array, rows, [cols])** apply signed counts per axis via `take_slice` and `drop_slice`. Because a list is one row ([[D85]] columnsStayColumns), its items are columns: `TAKE(x, , 2)` takes the first two items, `TAKE(x, 2)` returns the whole list, `DROP(x, 1)` drops the sole row, and list inputs return lists. Taking 0 rows/columns or dropping everything returns `#DOMAIN!` (Excel's `#CALC!`), while dropping 0 drops nothing. A blank row count preserves all rows (`TAKE(m,,2)`, `DROP(m,,1)`) matching Excel's blank semantics ([[C80]] blankArgIsExcelBlank); on the TAKE / DROP node, where counts cannot be left syntactically absent, 0 means "omitted" and keeps the whole axis.
- **UNIQUE, MODE.MULT, and FREQUENCY** return blank for blank arguments. FREQUENCY(data, bins) skips non-numeric bins (matching Excel), returning one count per numeric bin plus one overflow count.
- **RANDARRAY([rows], [cols], [min], [max], [integer])** defaults to 1 row, 1 column, min 0, and max 1. Counts truncate via `array_count` (`fns_random.rs`, shared with the RANDARRAY node), rejecting negatives with `#VALUE!` and returning an empty list for zero. Min > Max returns `#VALUE!` (matching Excel). Integer mode draws uniformly from integers in [Min, Max] and returns `#VALUE!` if no integer lies in the range (`rand_array_range` and `rand_array_draw` in `fns_random.rs`, mirrored by `rand_array` in `nodes/list.rs`). RANDARRAY is volatile, whereas the node holds rolls until recalculation.

Tests:

- `formulaMatrix.test.ts` verifies node-formula parity and error codes across all matrix functions (MMULT, MDETERM, MINVERSE, TRANSPOSE, MUNIT, DIAGONAL, OUTER, COLUMNS, ROWS, stacks, XSTACK, CHOOSECOLS, CHOOSEROWS, EXPAND, TOCOL, TOROW, WRAPROWS, WRAPCOLS, SEQUENCE, SORT, SORTBY, FILTER, UNIQUE, TAKE, DROP), EXPAND `#OVERFLOW!` caps, FILTER condition/error rules, INTERPOLATE grid mode, and Set Cell node writes.
- `listSortOrder.test.ts` verifies SORT character-code text ordering, mixed-type ordering with blanks/errors/NaN last, and SORTBY text keys matching the Sort node.
- `indexPosition.test.ts` verifies multi-position INDEX array arguments.
- `dispatchThrow.test.ts` verifies `#OVERFLOW!` on excessive WRAPROWS and WRAPCOLS counts.
- `generatorCaps.test.ts` verifies MAKEARRAY's shared cap and truncation.

## Criteria

Code: `excel_criteria.rs`.

The criteria family (SUMIFS, COUNTIFS, AVERAGEIFS, MINIFS, MAXIFS, COUNTIF, AVERAGEIF) and the SUMIFS node's condition rows share one criterion kernel ([[D123]] typedCriteria). Plural functions take `(values, range1, criterion1, range2, criterion2, …)` (COUNTIFS omits `values`), returning `#VALUE!` ("Criteria come in range, criterion pairs") on empty or odd range/criterion lists. Singular functions take `(range, criterion, [values])`, defaulting `values` to `range`. A bare scalar range acts as a one-cell range.

- **Typed joined criteria (`criterion_slot`):** Inside a criterion argument position, `"<op>" & value`—where the left operand is a string literal equal to `<>`, `>=`, `<=`, `=`, `>`, or `<`—evaluates into an internal typed criterion (`Eval::criterion`, `V::Crit`) that preserves `value`'s type: `">="&DATE(2026,1,1)` and `"<="&cutoff` compare as dates, and `">"&5` compares as a number. A list on the right produces a list of criteria that broadcasts across the call. Outside a criterion position, `">="&x` remains ordinary string concatenation. Joining a string value behaves like plain text criteria, so `"<>"&"ban*"` retains wildcards.
- **Preserved dates:** Criteria functions skip date-to-serial unwrapping (`date_values::ready`) so date ranges reach the kernel as dates; dates in the values range operate as days for MIN, MAX, and AVERAGE and remain refused by SUMIFS ([[date-values]]).
- **Parsing a criterion (`parse_criterion(raw, holds)`):** Using `holds` (whether the target range contains numbers, text, and dates), criteria parse in this order:
  1. Blank means "equals blank"; a logical means "equals" that logical; an error returns immediately; a number means "equals" that number; a date means "equals" that date.
  2. A typed number against a date range returns `#TYPE!` ("… is a number, and this range holds dates. Write DATE(year, month, day), or a name holding a date", including any joined operator). A date against a numeric range (or text range with no dates) returns `#TYPE!` ("A date criterion needs a range of dates…"). A typed number with an ordering operator against a text range returns `#TYPE!`.
  3. Text may begin with a comparison prefix tested in order `<>`, `>=`, `<=`, `=`, `>`, `<`. An empty remainder means blank (so `"<>"` means "not blank"). The remainder matches exact-case `TRUE` or `FALSE` as logicals.
  4. **Criterion text never parses as a date or serial:** Against a date-only range (no text), a remainder shaped like a number or date (`parse_date`, including ambiguous day-month text) returns `#TYPE!` instructing the typed joined form: `">=2026-01-06" is text, which never reads as a date. Write ">="&DATE(2026,1,6), or join ">=" to a name holding a date` (or naming `DATE(year, month, day)` for numeric remainders).
  5. Against a numeric-only range (no text), the remainder parses as a number, while a date-shaped remainder stays text (matching only `<>`). Over any other range it stays text so `COUNTIF(ids, "10")` matches text `"10"` ([[B17]] typedValueModel). An ordering prefix with a numeric-shaped remainder over a text range returns `#TYPE!` instead of doing alphabetical ordering (preventing `"9"` from passing `>15`).
  6. Remaining strings parse as text criteria; with `=`, `<>`, or no prefix, `*` and `?` act as wildcards and `~` escapes the next character.
- **Matching a cell (`criterion_matches`):** Error cells never match. Blank criteria match blank cells (null or empty text) and "not blank" matches everything else; otherwise blank cells match only `<>`. Logical criteria match only logical cells, number criteria match only number cells, and date criteria match only date cells (text never coerces to a number per [[B17]] typedValueModel, so non-matching types satisfy only `<>`, and logicals match neither numbers nor dates). Text compares case-insensitively (wildcards match the entire cell; ordering prefixes compare lowercased strings by code point via `compare_strings` per [[C45]] excelComparisons), unless `match_case` is enabled (the SUMIFS node's Match case option), which compares text and wildcards case-sensitively.
- **The SUMIFS node** (`sum_ifs_over`, `nodes/verbs.rs`) evaluates each condition row through `card_criterion`, pairing its op (`eq` … `lte`) with its value just like `">"&value` over the column (keeping Date columns as dates). Wired values pass unchanged; typed values parse according to the column type ([[C10]] socketLattice: numbers in Number columns, `parse_date` in Date columns, `TRUE`/`FALSE` in Logical columns; unparseable text stays text, so typing `60` in a Date column triggers the `#TYPE!` refusal). Typed text in a String column stays literal and never merges with its op (so `<` with `=x` compares `< "=x"`). Is blank and Not blank map to `=` and `<>` blank, while Contains, Starts with, and Ends with use the Filter node's text matcher (`compile_filter`).
- **Aggregating (`criteria_aggregate(kind, values, pairs)`):** Ranges and `values` zip to the shortest length, including rows matching every criterion. An error in a matched value cell returns immediately (matching Excel). Only finite numbers and dates (by day) contribute to values; text (including numeric text) is ignored. COUNT returns matched row count, SUM of no matches returns 0, AVERAGE of no matches returns blank, and MIN/MAX of no matches return 0 (matching Excel). Sorted-run and tally fast paths safely index numbers and dates together because step 2 prevents numeric criteria on date ranges and date criteria on numeric ranges.

Tests:

- `criteriaFamily.test.ts` verifies wildcards, `~` escapes, text comparisons and `<>`, date-shaped text over numbers, all criteria functions, blank/numeric/error matching, node-formula parity, numeric-text refusal/ignoring, typed joined criteria (dates, wired names, lists), refused date/serial text and cross-type criteria, and SUMIFS node parity across typed/wired dates, case sensitivity, wildcards, and blank tests.
- `excelFormula.test.ts` verifies that COUNTIF and AVERAGEIF ignore numeric-text ranges and that COUNTIF consumes whole ranges.

## Deliberate differences from Excel

Every intentional difference between Solenoid and Excel, together with its rationale and tests (`formulaDivergence.test.ts` and Excel verification checks), is documented in [[excel-divergences#Deliberate differences from Excel]].
