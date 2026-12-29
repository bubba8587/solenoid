---
aliases: ["Shared kernels"]
tags: [spec, computation]
---
<!-- [[C17]] shareImpl, [[B16]] oneFormulaSurface, [[C15]] matricesInFormulas, [[C24]] arraySemantics, [[C44]] dateSerials, [[C48]] appendLadder, [[B11]] maximalMerge, [[C26]] opArgDistinct, [[C139]] mathlibLaws -->

# Spec: Shared kernels

Serves [[C17]] shareImpl, [[B16]] oneFormulaSurface, [[C15]] matricesInFormulas, [[C24]] arraySemantics, [[C44]] dateSerials, [[C48]] appendLadder, [[B11]] maximalMerge, [[C26]] opArgDistinct, and [[C139]] mathlibLaws. This companion to [[formula-language]] specifies the Rust kernels shared between formula functions and card nodes.

Nodes and formulas call the same Rust kernels so both surfaces produce identical results. Each kernel below is identified by its Rust function name where one exists, or by the formula function whose dispatch arm implements it, grouped by core source file ([[C17]] shareImpl, [[engineering#The formula path is graph-free]]). Kernels never import the graph model; any data needed from a graph-aware module is passed as an argument. Kernels accept plain values and return a result value, `null` for "no result" (displayed as blank), or a `SolError` for a domain failure, while each caller (node or formula) prepares inputs and tags surface-specific failures.

Every formula sharing a node kernel is verified directly against its node rather than against an independent expectation: the function must resolve and return the same values and error codes as its node for identical inputs. Functions whose surfaces intentionally use different clocks (SHUFFLE, RANDARRAY, and RANDDIST redraw on every formula evaluation whereas their nodes hold a draw per recalculation) are verified by output shape instead.

Tests:

- `cardFormulaTwins.test.ts` checks that every node marked `parity: true` in the catalog matches its formula twin with inputs mapped to arguments in order (identical values and error codes, while messages may differ), and verifies that every excluded pair names an existing node and its reason.
- `formulaTier1.test.ts`, `formulaTier3.test.ts`, `formulaMatrix.test.ts`, `formulaLambda.test.ts`, `formulaComplex.test.ts`, `distributionFormula.test.ts`, `nodes/dateParity.test.ts`, and `nodes/financeIterative.test.ts` test each function family against its corresponding nodes.

## List kernels

Code: `fns_lists.rs`, `nodes/list.rs`; additional kernels live in `fns_matrix.rs`, `fns_complex.rs`, `shapers.rs`, and `nodes/stats.rs`.

A `Cell` holds a number, `null`, or a `SolError`, and `first_error` returns the first `SolError` in a list. Two policies govern list kernels: a **position-preserving** op keeps each `null` in place and carries cell errors along in place, while a **reduction** (a statistic or whole-list scale) returns the first error in the list and skips `null` entries.

**Shape: list in, list out** (position-preserving unless noted)

| Kernel | Behavior |
|---|---|
| `SLICE(arr, start, end?)` | Slices 1-based and inclusively, matching the Slice node's Start and End fields; an omitted `end` runs to the end of the list. |
| `nth_element(arr, n)` | Takes every nth element starting from the first; `n` rounds and clamps to at least 1, so 1 is the identity. |
| `interleave(a, b)` | Alternates elements from `a` and `b`, padding the shorter list with `null` to match the longer list's length so alternation stays aligned and no tail elements drop. |
| `pad_list(arr, n, fill, dir)` | Pads to length `round(n)` on the right or left; a list already at least that long returns unchanged. |
| DIFF | Computes successive differences, one element shorter than the input; a missing neighbor makes that difference `null`, errors propagate into touched differences, and text yields `#VALUE!` in place. On a grid, `DIFF(data, [by_col])` runs down columns or across rows when `by_col` is `TRUE` (matching numpy `diff` along axis 0 or 1 via `along` in `grid_filters.rs`); on a list `by_col` is ignored. |
| PCTCHANGE | Computes `(x[i] − x[i−1]) / x[i−1]`, one element shorter; missing neighbors yield `null`, a zero base yields `#DIV/0!`, errors and text follow DIFF, and grid `by_col` follows DIFF. |
| NORMALIZE | Rescales finite numbers to 0–1 using the list's own min and max (returning all zeros for a flat list); the scale is a reduction, and non-finite cells stay `null` in place. |
| ZSCORE | Computes `(x − mean) / sd` using population standard deviation (all zeros for a flat list), following NORMALIZE's policy. |
| `SHIFT(arr, k, wrap)` | Shifts each element `round(k)` positions later (negative shifts earlier); vacated slots become `null`, or wrap around from the opposite end when `wrap` is true (like `numpy.roll`). |
| `bin_index(arr, breaks, rightInclusive)` | Counts how many sorted breakpoints lie at or below each value (0 below the first break, producing bins 0 through n for n breaks); edges belong to the upper bin (`numpy.digitize`), or strictly below when right-inclusive (pandas `qcut`). Errors pass through and other non-numbers become `null`. |
| `combinations_of(arr, k, kind)` | Generates every k-length combination (unordered) or permutation (ordered), one row each; k < 0 returns `#VALUE!`, k > length returns `[]`, and counts (computed multiplicatively to prevent factorial overflow) above 10,000 return `#OVERFLOW!`. |
| `GRIDDATA(xs, ys, zs, grid_xs, grid_ys, [method])` | Interpolates scattered points onto a grid (one column per grid x, one row per grid y): `idw` (default) weights points by 1 / d² (returning exact z at a point's coordinates) and `nearest` selects the nearest point's z (first on a tie, matching scipy `griddata`). Points missing x, y, or z drop; text or zero valid points return `#VALUE!` (`griddata`, `grid_filters.rs`; Interpolate's Points mode). |
| `CONNECTEDREGIONS(data, [diagonal])` | Labels contiguous patches of nonzero numbers 1, 2, 3… in reading order with 0 between them (matching scipy `ndimage.label`), using 4-connectivity or 8-connectivity with `diagonal`. Blanks stay blank and separate regions; errors return immediately and text returns `#VALUE!` (`connected_regions`, `grid_filters.rs`; Connected Regions node). |
| `FINDPEAKS(grid, [height])` | On a grid, returns `[row, column]` pairs in reading order for cells strictly above all neighbors (up to eight) and at least `height`, treating blanks as neither peaks nor neighbors; distance and prominence apply only to lists and return `#VALUE!` on a grid (`peaks_2d`, `grid_filters.rs`; Find Peaks' Grid mode). |
| `SVD(matrix)` | Computes singular values in descending order as square roots of AᵀA's eigenvalues via the symmetric Jacobi solver, matching numpy `linalg.svd(compute_uv=False)` to 1e-9 (Eigen node's SVD op, which also returns right singular vectors). |
| `PINV(matrix)` | Computes the Moore–Penrose pseudo-inverse V Σ⁺ Uᵀ from the same decomposition, treating singular values below 10⁻⁶ of the largest as zero (coarser than numpy's 1e-15 cutoff because of this decomposition path; MDETERM node's PINV op). |
| `KRON(a, b)` | Computes the Kronecker block product of `a` and `b` (matching numpy `kron`), returning `#OVERFLOW!` above 1,000,000 cells (MMULT node's KRON op). |
| `ROT90(matrix, [turns])` | Rotates counterclockwise by `turns` quarter-turns (default 1; negative rotates clockwise, matching numpy `rot90`), treating a list as one row (TRANSPOSE node's Rotate op). `REVERSE(data, [by_col])` on a grid reverses row order or each row with `by_col` (matching numpy `flipud` and `fliplr`; REVERSE's Grid mode). |
| `LAPLACIAN(data)` | Sums second differences `[1, −2, 1]` across each axis with reflect padding (matching scipy `ndimage.laplace`) and preserves input shape; a blank in a cell's neighborhood blanks that cell, errors return immediately, and text returns `#VALUE!` (`laplacian`, `grid_filters.rs`; DIFF's ∇² op). |
| `GRADIENT(data, [by_col])` | Computes central differences inside and one-sided differences at boundaries with matching length; missing neighbors yield `null`, fewer than two cells yield all `null`, errors return immediately, and text returns `#VALUE!`. Grids accept `by_col` like DIFF, so numpy `gradient`'s two arrays are `GRADIENT(data)` and `GRADIENT(data, TRUE)`. |
| `EWMA(arr, alpha)` | Computes `y[0] = x[0]` and `y[i] = α·x[i] + (1 − α)·y[i−1]`, carrying the previous value forward across blanks (`null` before the first number). Alpha outside (0, 1] returns `#DOMAIN!` (matching pandas rather than silently clamping), and errors return immediately. |
| `TRAPZ(data, dx, [dy])` | Computes trapezoidal area with uniform spacing `dx` (returning `#VALUE!` on any gap or non-number and 0 for fewer than two points). On a grid, it integrates rows at `dx` and column totals at `dy` (matching `numpy.trapz` along each axis, returning 0 for a one-row or one-column grid; formulas flatten one-row/one-column tables to lists first). Passing `dy` with a list returns `#VALUE!` (`trapz_grid`, `grid_filters.rs`). |
| `CONVOLVE(a, b, [shape])` | Computes linear convolution of two lists or grids (treating a list beside a grid as one row, matching `scipy.signal.convolve`): `full` (default) returns all overlaps (`a + b − 1` per axis), `same` returns the central slice matching `a`, and `valid` returns only full overlaps (`#SHAPE!` if neither fits inside the other). Blanks count as 0, text returns `#VALUE!`, signals validate before shape (invalid shapes return `#VALUE!`), empty operands return `[]`, and exceeding 100 million multiplications returns `#DOMAIN!` (`convolve`, `grid_filters.rs`). |
| RLE | Encodes consecutive runs of equal values (compared via `set_key`) into `[value, count]` rows. |
| `cross_product(a, b)` | Computes the 3-D cross product of each side's present numbers, requiring exactly three numbers per side (`#SHAPE!` otherwise). |
| `polyfit_eval(xs, ys, degree)` | Fits a least-squares polynomial of degree `degree` via Gaussian elimination with partial pivoting (pivots below 10⁻¹² return `#SOLVE!`) over pairs where both x and y are present so blanks never shift alignment, then evaluates at each present x (missing x stays `null`). No valid pairs returns all `null`, and fewer than `degree + 1` points returns `#VALUE!`. |
| `running(op, arr, window)` | Computes one aggregate per cell over the trailing window ending at that cell for `sum`, `avg`, `min`, `max`, `median`, `product`, or `stdev` (sample). A `null` or `< 1` window accumulates from the start; otherwise the window slides over the last `round(window)` cells (running short near the start). An error inside the window becomes that cell's result (propagating to all subsequent cells in cumulative mode). Nulls are skipped; empty windows return 0 for `sum` and `null` otherwise, and `stdev` of fewer than two numbers returns `null`. |

**Find: list in, scalar or positions out**

| Kernel | Behavior |
|---|---|
| `ARGSORT(arr, desc)` | Returns 1-based indices that sort the numbers stably on ties; blank, error, and non-numeric cells sort last in either direction in their original order. |
| WHICH | Returns 1-based positions of truthy cells (`TRUE`, nonzero finite numbers, or non-empty text), ignoring blanks and errors. |
| `arg_min_max` | Returns the 1-based position of the first maximum or minimum under the reduction policy, or `null` when no numbers exist. `ARG_LIST_OPS` (`argsort`, `argsort_desc`, `which`) return a list, so the node's output retypes between number and list. |
| `lookup_eq` | Implements Excel lookup equality: strings compare case-insensitively (use EXACT for case-sensitive checks) and all other values compare with `===`. |
| `xmatch_index(lookup, keys, matchMode, searchMode)` | Backs the XMATCH node and the XMATCH and XLOOKUP formulas, returning the 0-based index of the matching key or −1. Null and error keys never match so unpicked errors cannot poison a lookup. `searchMode: "last"` scans from the end to control which duplicate wins. Approximate modes (`next_larger`, `next_smaller`) require a finite numeric lookup (`#VALUE!` otherwise), skip non-numeric keys, return exact matches immediately, and otherwise pick the closest key above or below (first in scan order on ties), mirroring `lookup_row_index` (`frame_fns.rs`). |
| `contains` (`nodes/list.rs`) | Tests value membership via `set_key` (see Sets below) and returns a boolean; blank and error cells are never members. |

**Weighted statistics:** `weighted` (WAVG, WVAR, WSTDEV) pairs values and weights by position, skips pairs missing either side, and returns the first error in either list. Empty values, fewer weights than values, no surviving pairs, zero total weight, or non-finite results return `null`. `wavg` computes `Σw·x / Σw`, `wvar` computes reliability-weighted variance `Σw·(x − μ)² / (Σw − Σw²/Σw)` (returning `null` when the denominator is non-positive), and `wstdev` takes its square root.

**Build: scalars in, list out.** These kernels are uncapped internally; each surface enforces `MAX_GENERATED` (1,000,000) at its own boundary and returns `#OVERFLOW!` above it rather than truncating silently.

- LINSPACE(start, end, count) returns `round(count)` evenly spaced points including both endpoints, returning `[]` for 0 or fewer and `[start]` for 1.
- `REPEAT(value, count)`, GEOMETRIC(start, ratio, count) (`start·ratioⁱ`), and the Series node's sequence `(count, start, step)` (`start + i·step`, count floored) build standard sequences.
- FIBONACCI(count) generates 1, 1, 2, 3, … and caps at 78 terms because F79 exceeds 2⁵³ and loses integer precision.
- `range_count(start, stop, step)` and RANGE generate the inclusive interval `[start, stop]` spaced by `step` so the series ends on Stop, unlike `numpy.arange` ([[C110]] rangeIncludesStop; documented in the Range op description). An unset stop produces an empty series (count 0), not a blank. A zero step yields one value if start equals stop and an infinite count otherwise; `range_count` computes `floor((stop − start)/step + 10⁻⁹) + 1` (at least 0) so callers can enforce the cap. Each element evaluates `start + i·step` directly (never accumulated), snapping the final value onto Stop when within `|step|·10⁻⁹` so 0 to 1 by 0.1 lands on 1.
- `concat_lists` concatenates lists end-to-end in 1-D, skipping missing lists.

**Sets:** Every set operation, deduplication, tally, and membership check compares values by content rather than object identity so equal values from different nodes match. `set_key` encodes complex numbers as canonical strings and leaves primitives unchanged; blank and error cells match nothing and are never members. Keying through `set_key` prevents JavaScript `Set` and `Map` from comparing tagged objects like complex numbers by reference ([[value-semantics#The value grammar]]).

- `set_operation(op, a, b)` (`union`, `intersect`, `difference`, `symdiff`) returns deduplicated values in first-seen order (like UNIQUE) with blanks dropped. Because error cells match nothing, `union`, `difference`, and `symdiff` pass them through in place while `intersect` drops them.
- The set relations (`nodes/list.rs`: `equal`, `subset`, `superset`, `disjoint`) compare member sets using standard set theory (the empty set is a subset of every set, disjoint from every set, and equal to itself).

**Fill and Coalesce** (`fill_list`) provide explicit opt-in replacement for missing values:

- `constant` replaces every gap with a supplied value, `ffill` carries the previous value forward (leaving leading gaps `null`), and `bfill` carries the next value backward (leaving trailing gaps `null`).
- `mean`, `median`, and `mode` fill gaps with that statistic over present finite numbers (`impute_stat`), leaving gaps `null` if no finite numbers exist (the mode is the first value reaching the highest frequency).
- `interpolate` fills interior gaps linearly between finite neighbors, leaving leading/trailing runs and error-bounded gaps `null`.
- `drop` removes missing cells.
- `coalesce` picks, at each position, the first non-missing value from the primary list followed by each fallback in order; a list fallback extends output length, a bare number broadcasts without extending, and a `null` fallback contributes nothing.

**Shuffle:** `shuffle(arr, keys)` sorts by caller-supplied keys so volatility remains with the caller (the Shuffle node caches keys until recalculation whereas the SHUFFLE formula draws fresh keys on each evaluation). Weighted shuffles compute `weighted_shuffle_key` (`nodes/list.rs`) as `−ln(u)/w` with `u` clamped inside (0, 1); ascending sort yields Efraimidis–Spirakis weighted sampling where first-place probability is proportional to weight, and non-positive or non-finite weights receive an infinite key so they sink to the end.

**Array-returning core ([[C15]] matricesInFormulas):**

- `unique` deduplicates by value in first-seen order while keeping every error cell so error counts remain deterministic.
- `sort_numeric(arr, desc)` performs stable numeric sorting with `null` and error cells placed last in both directions (preventing `null` from sorting as 0).
- SORTBY's `(arr, by, desc)` reorders `arr` by parallel numeric keys, padding ragged lengths with `null` and stably sending `null` or error keys to the tail in either direction.
- `take_slice` and `drop_slice` take signed counts (positive from start, negative from end, 0 as identity), shared across 1-D nodes, 2-D per-axis nodes, and formulas.
- FILTER's `(arr, mask)` retains cells whose mask evaluates truthy via `if_test` (`TRUE` or nonzero number; text yields `#VALUE!`), returning any error in the mask; callers validate matching sizes.
- `mode_mult` returns all values tied for the highest frequency (at least 2) in first-seen order keyed by value, ignoring blanks, returning errors immediately, and returning `[]` when no value repeats.
- `frequency_bins(data, bins)` counts values in each sorted interval `(previous bin, bin]`, reports counts in the input bins' order, and appends one overflow count above the largest bin, returning errors in either list immediately.
- `ntile(arr, n)` assigns position-preserving quantile buckets 1 to n with right-inclusive PERCENTILE.INC edges at k/n (matching pandas `qcut`, placing edge values in the lower bucket); n < 1 returns `#VALUE!`.
- `outlier_flags(arr, method, threshold)` flags outliers using `z` (`|x − mean| / sd > t`, sample sd, default 3), `iqr` (outside `Q1 − t·IQR` to `Q3 + t·IQR`, default 1.5), or `mad` (`|0.6745·(x − median) / MAD| > t`, default 3.5). Blanks remain `null`, errors pass through, and fewer than three numbers or zero spread flag all `FALSE`.
- `fft_real` (`fns_lists.rs`) computes the discrete Fourier transform of any real list as `{ re, im }`, using iterative radix-2 Cooley–Tukey for power-of-two lengths and Bluestein's chirp-z over a power-of-two FFT of size at least 2n − 1 for all other lengths so zero-padding never distorts the result.
- `spectrum` (`fns_lists.rs`, backing SPECTRUM and the Spectrum node) computes the one-sided amplitude spectrum for bins 0 to ⌊n/2⌋ with frequency `k·rate/n`, phase in radians, and magnitudes scaled by 2/n (1/n at DC and at even-length Nyquist) so a pure sine of amplitude A reports amplitude A. Blanks in the signal count as 0, text returns `#VALUE!` ([[C10]] socketLattice), and any signal error or rate error returns immediately.

Tests:

- `formulaTier3.test.ts` verifies node-formula parity across list functions over shared kernels, including in-place `null` and error preservation.
- `formulaReviewFixes.test.ts` checks DIFF missing neighbors, SERIESSUM blank coefficients in place, and INTERPOLATE dropping incomplete pairs.
- `formulaMatrix.test.ts` verifies UNIQUE, SORT, and SORTBY with blanks last, TAKE and DROP across ranks, FILTER masks, whole-list MODE.MULT and FREQUENCY, and RANDARRAY shape.
- `nodes/pythonRGap.test.ts` verifies NTILE equal-count buckets (with blanks and errors preserved), Bin node quantile parity, and ISOUTLIER's z, IQR, and MAD rules on both surfaces.

## Statistics kernels

Code: `excel_functions.rs`, `fns_stats.rs`.

The Aggregate, Rank & Percentile, Correlation, Mode, Fisher, and Hypothesis Test nodes share these kernels with the statistics formulas. Callers pass already-prepared numbers (errors propagated, blanks skipped). Returning `null` indicates insufficient data to compute the statistic (too few points or zero spread, displayed as blank per [[C24]] arraySemantics), while a `SolError` indicates a domain failure.

**`aggregate(op, nums)`** implements the Aggregate node's reducers:

- Empty inputs return identities for `sum` (0), `count` (0), and `product` (1), and `null` for all other ops.
- Sample `stdev` and `var_s` of a single value return `#DIV/0!` (matching Excel); `stdev_p` and `var_p` compute population forms.
- Sample-adjusted `skew` requires 3 values, `skew_p` requires 2, and sample-adjusted `kurt` requires 4; smaller samples or zero spread return `null`.
- `geomean` and `harmean` return `#DOMAIN!` if any value is ≤ 0.
- `countdistinct` counts distinct numbers; `sumsq`, `devsq`, and `avedev` match Excel.
- Solenoid-only reducers are `ptp` (max − min), `iqr` (Q3 − Q1 via PERCENTILE.INC), `mad` (unscaled median absolute deviation, matching scipy rather than R's 1.4826-scaled `mad`), `sem` (sample sd / √n, `null` below 2), `cv` (sample sd / mean, `null` below 2, `#DIV/0!` for zero mean), and `rms`.

**Percentiles and ranks:**

- `percentile_of(sorted, p, exc)` linearly interpolates a sorted list at index `p·(n − 1)` (inclusive) or `p·(n + 1) − 1` (exclusive).
- `percentile` enforces Excel domains: INC requires 0 ≤ p ≤ 1 and EXC requires 1/(n + 1) ≤ p ≤ n/(n + 1), returning `#DOMAIN!` (Excel's `#NUM!`) outside and `null` for an empty list.
- `quartile` evaluates `percentile` at `trunc(q)/4`, returning `#DOMAIN!` if truncated q falls outside 0–4; INC 0 and 4 return min and max, while EXC refuses 0 and 4 (and may refuse interior quartiles at small n).
- `nth_extreme` implements LARGE and SMALL (1-based), truncating fractional k in ascending index order (matching Excel, so SMALL with 2.5 picks the 2nd smallest and LARGE with 2.5 picks the 3rd largest); k < 1 returns `#DOMAIN!`, non-numeric k returns `#VALUE!` ([[C24]] arraySemantics), and k past the count returns `null`.

**Correlation and regression** operate on pre-paired numbers (blank pairs already removed) over the shorter list's length:

- `pearson` (CORREL, and RSQ with `rsq`) returns `null` for fewer than two pairs and `#DIV/0!` for zero variance in either list.
- `average_ranks` assigns tied values their mean rank, and `spearman` runs Pearson over those ranks.
- `kendall_tau` computes tie-corrected τ-b in O(n²) and returns `#DIV/0!` when a list is all ties.
- `covariance` (COVARIANCE.P, and COVARIANCE.S with `sample`) returns `null` for fewer than two pairs.
- `regression` (SLOPE, INTERCEPT, STEYX) computes the least-squares line, returning `null` for fewer than two pairs (fewer than three for STEYX's n − 2 denominator) and `#DIV/0!` for zero X variance.

**Mode and Fisher:** `mode_single` implements Excel's MODE and MODE.SNGL, returning the most frequent value (first occurring on ties) or `null` when empty. The Mode node (`mode`, `nodes/stats.rs`, built on MODE.MULT) returns a single number for a unique mode or all tied modes sorted ascending. `fisher` computes `atanh` on (−1, 1) (`#DOMAIN!` outside), and its inverse computes `tanh`.

**Hypothesis tests beyond Excel's four:** Each kernel returns a two-sided p-value (or upper tail of F or χ² for ANOVA and Kruskal–Wallis) and returns `null` when data cannot support the test (too few points, zero variance, or an empty group), following R and scipy where they agree.

| Kernel | Test |
|---|---|
| `anova_p(groups)` | Computes one-way ANOVA over non-empty groups (requiring at least two groups and more values than groups); zero within-group spread returns 0, or `null` if between-group spread is also zero. |
| `mann_whitney_p(a, b)` | Computes Mann–Whitney U (Wilcoxon rank-sum) via normal approximation with tie and continuity corrections (matching R's `wilcox.test` for larger samples and scipy's asymptotic `mannwhitneyu` with continuity). |
| `wilcoxon_p(a, b)` | Computes Wilcoxon signed-rank on paired differences after dropping zero differences, using normal approximation with tie and continuity corrections. |
| `kruskal_p(groups)` | Computes tie-corrected Kruskal–Wallis H against the χ² upper tail with k − 1 degrees of freedom (requiring at least two groups and three values). |
| `fisher_exact_p(a, b, c, d)` | Computes Fisher's exact test on the 2×2 table `[[a, b], [c, d]]` by summing all table probabilities no larger than the observed probability (within 10⁻⁷ relative tolerance); cells round, and negative, non-finite, or all-zero tables return `null`. |
| `ks_two_sample_p(a, b)` | Computes the exact two-sample Kolmogorov–Smirnov test as the probability that a random interleaving keeps every ECDF gap below observed D, tracking D as the integer `|i·n₂ − j·n₁|` via O(n₁·n₂) lattice-path counting without asymptotic approximation (D = 0 returns 1). |
| `two_proportion_p(x1, n1, x2, n2)` | Computes the two-proportion z-test with pooled standard error and no continuity correction (matching statsmodels `proportions_ztest` and R `prop.test(correct = FALSE)`); zero standard error returns 0, or `null` when proportions are equal. |
| `binom_test_p(k, n, p0)` | Computes the exact binomial test by summing all outcome probabilities no larger than the observed one; p₀ of 0 or 1 returns 1 when k matches and 0 otherwise. |

Tests:

- `rangeRouting.test.ts` checks that degenerate inputs return blank, `#DIV/0!`, or `#DOMAIN!` matching the nodes rather than bare NaN.
- `excelFunctions.test.ts` verifies that RANK, TRIMMEAN, and PERCENTRANK match Excel and the Rank & Percentile node.
- `formulaReviewFixes.test.ts` verifies `t_test_p`'s three kinds and tails, F.TEST's p-value, and PROB's pairing.
- `nodes/pythonRGap.test.ts` verifies that the ANOVA p-value matches `scipy.stats.f_oneway`.

## Numeric kernels

Code: `dists.rs`; `iterMin`, `iterMax`, and `stdNormCDF` in `nodes/mathUtils.ts` for the canvas.

- **Safe extrema:** `iterMin` and `iterMax` find the minimum and maximum over any iterable, returning `Infinity` and `-Infinity` for empty input (matching `Math.min()`). Callers must use these on user data rather than `Math.min(...arr)`, which throws `RangeError` past roughly 125,000 elements.
- **Special functions:**
  - `ln_gamma` implements the Lanczos approximation (g = 7) with the reflection formula below 0.5, returning `Infinity` at or below 0.
  - `regularized_gamma(a, x)` computes P(a, x) via series expansion for x < a + 1 and a Lentz continued fraction otherwise.
  - `regularized_beta(x, a, b)` computes Iₓ(a, b) via a Lentz continued fraction, using `Iₓ(a, b) = 1 − I₁₋ₓ(b, a)` to stay in the convergent region. Both regularized functions return NaN for out-of-domain arguments.
- **Normal distribution and inversion:**
  - `stdNormCDF` (used by Monte Carlo's uniform draw and mirrored in the Rust core) implements W. J. Cody's rational Chebyshev algorithm (ACM TOMS 715, matching R's `pnorm`): three ranges, double-precision relative error, exact 0.5 at 0, and accurate tails where erf-based forms underflow.
  - `norm_s_inv` uses Peter Acklam's rational approximation (error below 1.15 × 10⁻⁹) refined with one Halley step against the CDF for full precision.
  - `bisection_inv(cdf, p, lo, hi)` inverts a non-decreasing CDF on [lo, hi] by bisection (up to 200 steps to 10⁻¹⁰), returning `lo` when p ≤ 0 and `hi` when p ≥ 1.
- **Continuous distributions:** The Distribution node and formulas share `t_cdf` (via the incomplete beta), `t_pdf`, `chi_sq_cdf`, `f_cdf`, `gamma_cdf`, and `gamma_pdf` with a scale parameter (Excel's β), filling the gaps Formula.js lacked. The CDFs and gamma PDF return 0 at or below the origin, and the CDFs back every inverse form through `bisection_inv`.
- **Fits and interpolation:**
  - `linear_fit(xs, ys, with_r2)` (`fns_matrix.rs`) computes the least-squares line over the shorter list's length, returning null for fewer than two points or zero X variance so each surface applies its own error code. Enabling `with_r2` adds R², which is 0 when Y has zero variance.
  - `exp_fit` fits `y = b·mˣ` by least squares on ln y and returns null if any y ≤ 0 or the log fit is undefined; `LinestNode`'s exponential mode delegates to `LOGEST` with stats for slope, intercept, and log-scale R².
  - `interpolate` (`fns_lists.rs`, list mode) performs piecewise-linear interpolation over pairs sorted by x (using the shorter list's length). Queries past either endpoint clamp to the endpoint value, NaN queries stay NaN, empty pair sets return NaN everywhere, and duplicate x values have zero step weight between them.
  - `pair_present(xs, ys)` enforces the paired policy: the first error cell in either list returns immediately, pairs with a null on either side drop, and any extra tail on the longer list is truncated.
  - `grid_axes` and `fill_grid` back the Interpolate node's grid mode and INTERPOLATE's matrix form (see [[bordered-grid-fill]]).
- **Hypothesis tests and probabilities:**
  - `t_test_p(kind, a, b)` computes the two-tailed Student-t p-value: `paired` uses differences over the shorter length, `equal-var` uses pooled variance, and `unequal-var` uses Welch's t and degrees of freedom. It returns null if a sample has fewer than two values, variance is zero, or t or df is non-finite, and clamps p to [0, 1]. F.TEST computes the two-tailed variance-ratio p-value under the same guards.
  - `prob_between(range, probs, lo, hi)` implements Excel's PROB, summing probabilities for values in [lo, hi] under the paired policy, clamping to [0, 1], and returning null when no pairs remain.
- **Polynomial roots:** `poly_roots(coeffs)` finds every complex root of a polynomial whose coefficients are ordered highest degree first (matching `numpy.roots`), returning `[re, im]` pairs in arbitrary order. Leading zeros drop, constants return `[]`, and empty or non-finite inputs return null. The solver runs Durand–Kerner iteration (up to 500 rounds) from a circle sized by the coefficient bound, followed by up to four Newton polishing steps per root (rejecting steps that jump too far so polishing cannot wander). Parts negligible relative to root magnitude snap to 0 (10⁻¹² for the real part, 10⁻⁷ for the imaginary part) so multiple roots with linear convergence residuals near 10⁻⁹ report as clean real roots, matching numpy.

Tests:

- `nodes/distributions.test.ts` verifies that normal, t, χ², F, beta, gamma, and Poisson kernels match Excel and that NORM.INV inverts NORM.DIST.
- `distributionFormula.test.ts` verifies that distributions absent from Formula.js match the Distribution node, including CHISQ, F, and GAMMA at and below 0.
- `formulaTier1.test.ts` and `rangeRouting.test.ts` verify `linear_fit` behind FORECAST.LINEAR and the regression quartet.

## Distribution table

Code: `nodes/distributionOps.ts`.

**One Distribution node ([[B11]] maximalMerge):** Every probability distribution lives on the single Distribution node rather than separate per-distribution or per-function nodes. One picker chooses the distribution and a second chooses the computation (CDF, PDF, an inverse, or a sample), preserving the second choice by meaning when switching distributions. Reopen this rule if a future distribution requires a second x input or a non-numeric parameter.

*Exception:* Binomial Range remains its own node because it requires a second x input. **Removed by:** adding a second x input to the Distribution node.

On the Distribution node, the op selects the distribution (`DistKey`) and the form selects the curve or inverse. `DIST_SPECS` defines each distribution's label, group (Continuous or Discrete), Excel names, supported forms (first is default), first input key/label/default, inverse input label (`probLabel`, default "Probability"), and parameters with defaults. Both the Distribution node and distribution formulas call the same core curves (`dists.rs`) so results stay identical.

- **Forms (`DIST_FORM_META`):** Supported forms are `cdf` (P(X ≤ x)), `pdf`, `pmf` (P(X = k)), `2t` (two-tailed probability), `rt` (right-tail probability), `inv` (quantile), `inv2t`, `invrt`, `sample` (N random draws re-rolled on recalculation), and `half` (Φ − ½, area from 0 to x). Any inverse form (`isInverseForm`, starting with `inv`) takes a probability input; all other forms take x.
- **Domain refusals:** Curves refuse invalid parameters and out-of-range inverse probabilities outside (0, 1) with `#DOMAIN!` on both the Distribution node and formulas, while the broadcaster enforces finiteness centrally.
- **Standard-normal forms:** PHI and GAUSS are standard-normal forms rather than standalone distributions. PHI is the density and GAUSS is Φ − ½, so GAUSS uses form `half` and is never labeled a CDF.
- **Discrete CDFs:** Discrete CDFs return 1 above their support and 0 below it (never blank) for BINOM, POISSON, and HYPGEOM (beyond `min(n, M)`); invalid parameters return `#DOMAIN!`. The binomial CDF evaluates `I₁₋ₚ(n − k, k + 1)` via the regularized incomplete beta, and BINOM.INV returns the smallest k whose cumulative probability reaches alpha (or n if none does).
- **Form preservation on switch:** When the Distribution node switches distributions, `formAfterSwitch(form, next)` (`distributionOps.ts`) keeps the current form if the target supports it. Otherwise, PDF and PMF map to each other across continuous and discrete families, any inverse form maps to plain `inv`, and any remaining mismatch falls back to the target's default (first) form.
- **Sampling:** `sample_quantile` (`fns_random.rs`) produces one draw for the `sample` form from a uniform `u` clamped to (10⁻¹², 1 − 10⁻¹²): distributions with an inverse form evaluate it directly, continuous distributions without one (Weibull, exponential) invert their CDF by bisection on [0, 10⁶], and discrete distributions (Poisson, hypergeometric, negative binomial) step k upward from 0 until the CDF reaches `u`, returning null for invalid parameters. `sample_quantiles` returns a full sample in draw order; for discrete families without an inverse form, it sorts the uniform draws and sweeps the CDF once so cost scales with the maximum k reached rather than the draw count.

Tests:

- `nodes/distributions.test.ts` verifies that inverse forms swap the first input between x and probability, distribution switches preserve shared parameters and relabel/swap the rest, form switches drop only replaced inputs, form preservation works across switches, PHI and GAUSS match on both surfaces, and discrete sampling sweeps the CDF once (drawing 1,000 Poisson values with λ = 10⁴).
- `distributionFormula.test.ts` verifies that the `sample` form draws N values matching the marginal distribution (stable within a pass, re-rolled on recalculation) and that RANDDIST draws from the same family.
- `nodes.rs` (solenoid-core) checks the Distribution node's frozen cases (`fixtures/core/nodes/DistributionsNode.json.gz`).

## Finance kernels

Code: `finance_ops.rs`.

The finance nodes and finance formulas share these kernels, whose entry points accept date serials. A missing date returns null (the quiet blank of [[C24]] arraySemantics). Any argument for which Excel returns `#NUM!` produces `#DOMAIN!` naming the issue identically on both surfaces: frequencies other than 1, 2, or 4; bases outside 0 to 4; settlement on or after maturity (or issue on or after settlement for ACCRINT and ACCRINTM); and out-of-range rates, yields, prices, discounts, par values, or redemptions. Kernels never throw or fabricate numbers. Formulas pass Excel's argument order with defaults `basis` = 0, `frequency` = 2, `par` = 1000, and `redemption` = 100.

**Day counts.** `day_count` counts basis 0 with `days360_us` (US 30/360, the start-date method of the ExcelFinancialFunctions reference): an end on February's last day counts as the 30th when the start is February's last day too, an end on the 31st counts as the 30th when the start (as written) is the 30th or 31st, and then a start on the 31st or February's last day counts as the 30th, so `COUPDAYBS(DATE(2019,2,28), DATE(2024,2,29), 2, 0)` is 0, as Excel's. Basis 4 counts with `days360_eu` (30E/360), and every other basis counts actual days with `actual_days`. `basis_days` returns year length: 365 for basis 3, 365.25 for basis 1, and 360 otherwise.

**Coupon periods.** `coup_dates` locates the coupon period surrounding settlement by stepping backward from maturity in multiples of `12/freq` months anchored at maturity itself (`coupon_date`) so short months never drift the schedule: days clamp to month length, and a month-end maturity keeps every coupon at month end (matching Excel, where 31 Aug steps back to 29 Feb). `coup_period_days` returns that period's day counts under a basis: `e` is the full period (COUPDAYS), `dsc` is settlement to next coupon (COUPDAYSNC), and `dsbs` is previous coupon to settlement (COUPDAYBS). `e` counts actual days only on basis 1, is `365/freq` on basis 3 and `360/freq` on the rest (basis 2, actual/360, included, as Excel's COUPDAYS). Under 30/360 US (basis 0) `dsc` is the whole period counted with both ends adjusted less `dsbs` (Excel's COUPDAYSNC: a previous coupon on 28 February counts 178 days to 28 August, not 180); under 30E/360 (basis 4) `dsc` and `dsbs` are each counted directly, as the ExcelFinancialFunctions reference does, so a month-end coupon never leaves a negative count (`COUPDAYSNC(DATE(2021,5,30), DATE(2023,11,30), 4, 4)` is 0, where the whole period less the days run would be −2); otherwise `dsc` and `dsbs` count actual days. `coupon_value` computes the COUP* ops, where COUPNCD and COUPPCD return date serials and COUPNUM counts coupons from the next coupon through maturity. Excel's actual/actual COUPDAYS slides a month-end maturity's coupons (31 August to 28 February to 28 August), where this schedule keeps them on the month's end: a deliberate difference, its two cases cited in the function records.

**Bonds** (PRICE, YIELD and the four odd-coupon functions take Excel's `basis`, on the formula and the Bond Pricing card alike):

- `bond_price` (PRICE) takes `e` per basis as COUPDAYS does, `a` (days run) as 30/360 US on basis 0, 30E/360 on basis 4 and actual days otherwise, and `dsc = e − a`. The dirty price discounts redemption and each coupon at `y = yield/freq` over `k − 1 + DSC/E` periods, minus accrued interest `C·A/E`. With one coupon period or less remaining, PRICE switches to simple interest: `(redemption + C) / (1 + (DSC/E)·y) − C·A/E`.
- `solve_yield` solves for yield from a target price via Newton's method starting from the coupon rate (or 0.05) with a numeric derivative, running up to 100 steps clamped to [−0.9999, 100] to prevent divergence. YIELD and ODDFYIELD call it; Excel's own search stops some 1e-10 short of the root, so the function records compare the two within 1e-9 ([[function-records#Explaining a difference]]).
- `duration_value` (DURATION, MDURATION) returns Macaulay duration in years, with modified duration dividing by `1 + y`. The first period's remaining fraction is `(e − dsbs)/e`, Excel's DSC for duration, which differs from COUPDAYSNC under 30/360 and actual/360.
- `oddf_price` (ODDFPRICE) and `oddl_value` (ODDLPRICE, and ODDLYIELD in closed form) follow Excel's odd-coupon formulas, walking the coupon schedule a period at a time from the last step (so a 30th steps to 28 February and stays on the 28th, as Excel's does) and counting days per basis, a basis-0 odd last period with both ends adjusted. They are ported from ExcelFinancialFunctions (Apache 2.0, fsprojects/ExcelFinancialFunctions `oddbonds.fs`), and every case in `fixtures/functions/ODD*.json` matches Excel.
- `odd_coupon` enforces Excel's date ordering: maturity > first coupon > settlement ≥ issue for ODDF, and maturity > settlement > last interest date for ODDL. Out-of-order dates return `#DOMAIN!`.

**Accrued interest and discounted securities:**

- `accrint` (ACCRINT) is Excel's algorithm: interest accrues period by period on the schedule `first_interest` anchors, each period's share its days over its length (per basis, as COUPDAYS). With `calc_method` TRUE (the default) a settlement past the first coupon counts every whole period since issue, its last part over the first period's length; with FALSE it accrues from the first coupon, negative before it. An empty `first_interest` puts the first coupon a period after issue, on the formula and on the Accrued Interest card, which calls the formula ([[D73]] nodeCoversFormula). The period walk follows ExcelFinancialFunctions (`bonds.fs`), corrected where Excel's answers disagree; all of `fixtures/functions/ACCRINT.json` matches Excel. `accrint_m` (ACCRINTM) accrues a security paying at maturity.
- `security_disc` (DISC, INTRATE, RECEIVED) returns `#DOMAIN!` in RECEIVED when the denominator `1 − discount·DSM/B` is zero or negative (matching Excel's `#NUM!`).
- `price_disc` (PRICEDISC, YIELDDISC) uses a 365-day year on basis 3 and 360 otherwise.
- `price_mat` (PRICEMAT, YIELDMAT) spans three intervals: issue to maturity for total interest, settlement to maturity for discounting, and issue to settlement for accrued interest deducted from price.
- `tbill` (TBILLPRICE, TBILLYIELD, TBILLEQ) counts actual days over 360. TBILLYIELD computes a 360-day money-market yield. TBILLEQ uses `365·rate / (360 − rate·DSM)` up to 182 days and switches past 182 days to the closed-form semiannual bond-equivalent yield. Maturity more than one clamped calendar year after settlement returns `#DOMAIN!` (matching Excel's `#NUM!`).

**Depreciation:** `vdb` (VDB) computes depreciation between two periods by taking the larger of declining balance (`book·factor/life`) and straight-line over remaining life each period without dropping below salvage, charging fractional periods pro rata, and returning null for out-of-range arguments. When `no_switch` is true, every period uses declining balance.

**Cash-flow preparation ([[formula-language#Range functions]]):**

- `cash_prep` returns the first error cell if present and replaces null cash flows with 0 in place (never dropping them, which would shift later periods).
- `dated_prep` returns the first error in values or dates ([[C24]] arraySemantics), replaces null cash flows with 0, and marks the whole schedule unknown (`blank`) if any date is null.

**Discount-rate solver:** `solve_discount_rate(values, exponents)` solves `Σ vᵢ / (1 + r)^eᵢ = 0` for both modes of the IRR node and the IRR and XIRR formulas ([[C17]] shareImpl). Periodic IRR uses period indices as exponents, whereas XIRR uses year fractions from the first date (days / 365). Returning null signals that no root was found above the floor, which each surface reports as `#CONV!`.

1. **Newton (`newton_discount_rate`):** The solver starts at 0.1 and runs up to 100 steps, clamping each step at `RATE_FLOOR` (−0.9999) because rates below −1 make fractional-exponent discounts NaN and flip integer-exponent signs each period. Steps pinned at the floor never count as converged. Convergence is relative (`|Δ| < 10⁻¹² · (1 + |r|)`) to handle unbounded roots (both 0.05 and 31,000). A flat derivative below 10⁻¹⁵ or non-convergence returns null to signal a stall.
2. **Bracket and bisect (`bracket_discount_rate`):** This fallback runs only when Newton stalls, preserving Newton's root choice when multiple roots exist while rescuing roots near the steep asymptote around −0.95. It scans `1 + r` across a 2,000-step log grid from the floor to r = 10⁷ and bisects the first sign change upward from the floor (up to 200 steps to 10⁻¹³ relative width), returning null if no sign change exists.

**MIRR (`mirr`):** `mirr` operates on periodic flows already zero-filled by `cash_prep`, discounting negatives at the finance rate and compounding positives at the reinvestment rate. It requires at least one positive and one negative flow (`#DIV/0!` otherwise, matching Excel) and returns `#OVERFLOW!` on non-finite results.

**Amortization:** `amortization_frame(rate, nper, pv, fv, type)` (`planners.rs`) builds the level-payment Frame matching Excel's PMT, IPMT, and PPMT per period. Positive `pv` represents a loan received, so payment, interest, and principal are negative, and `balance` tracks remaining principal ending at `−fv`. Interest equals IPMT on the balance after k − 1 payments; with `type` = 1 (beginning-of-period payments), period 1 bears no interest and later interest discounts by one period. Rates with magnitude below 10⁻¹² divide evenly, and fewer than one period or non-finite inputs yield no table.

**Return series (`returns_op`):** `returns_op` dispatches the Returns node's ops (`RETURNS_OP_META` records each op's output shape and whether it expects prices or returns):

- `log` and `simple` returns (`returns`, `fns_lists.rs`) leave the first slot blank, leave any period with a blank neighbor or zero prior price blank, and pass errors through in place.
- `cumulative` (`Π(1 + r) − 1` running) compounds blank returns as 0 while keeping blank slots blank.
- `drawdown` (`pₜ / running max − 1`, at most 0) preserves blanks without changing the running peak, and `maxdrawdown` returns the deepest drawdown.
- `cagr` computes `(p_last / p_first)^(periodsPerYear / periods elapsed) − 1` across present prices, returning null for fewer than two prices and `#DOMAIN!` for any non-positive price.
- `volatility` multiplies sample standard deviation of returns by `√periodsPerYear`.
- `sharpe` and `sortino` compute annualized ratios on excess returns `r − rf` using per-period risk-free rate `rf` and `periods_per_year`: Sharpe divides by sample standard deviation and Sortino divides by downside deviation (root mean square of negative excess returns). Zero spread returns `#DIV/0!`, and fewer than two returns gives null.

Because Formula.js lacked most bond and coupon functions, tests verify mathematical invariants (inverse round-trips, day-count identities, depreciation totals, and solver roots zeroing their equation) alongside hand-verified Excel results.

Tests:

- `nodes/financeInvariants.test.ts` checks Excel values for ODDFPRICE, ODDFYIELD, ODDLPRICE, ODDLYIELD, ACCRINT per basis, fractional-period VDB, MDURATION (noting Microsoft's published 5.7355689 is a typo for Excel's 5.735669814), and COUP* on a coupon date; verifies odd-coupon price/yield inversion, modified duration as Macaulay over `1 + y/freq`, first-period day-count fractions (`DSC/E/freq` with one coupon remaining), ACCRINTM's closed form, full-life VDB totaling cost − salvage, op switches, and `#DOMAIN!` for out-of-order odd-coupon dates.
- `nodes/financeIterative.test.ts` verifies node-formula parity for IRR, XIRR, NPV, and MIRR, `#CONV!` for same-sign series, blank for too few points, zero-filled blank cash flows, blank XIRR on blank dates, and `#DIV/0!` on same-sign MIRR.
- `nodes/finance.test.ts` verifies Payment Breakdown's IPMT, PPMT, CUMIPMT, and CUMPRINC against Excel (with `#DOMAIN!` out of range), TBILLEQ's switch past 182 days, T-bill and PRICEMAT refusals and blank dates, DISC day-count bases, FVSCHEDULE parity and `#OVERFLOW!`, DB's first-year month, Depreciation domain errors, and dated NPV against Excel's XNPV example.
- `formulaTier1.test.ts` verifies node-formula parity for coupon, price, yield, duration, and VDB formulas.
- `nodes/pythonRGap.test.ts` verifies that the amortization Frame reaches 0 balance, interest plus principal equals each payment, totals match CUMIPMT, and counts past one million are refused immediately.
- `coreLimits.test.ts` verifies that PRICE and YIELD with far maturities do not iterate over every intermediate coupon.

## Date kernels

Code: `date_serial.rs`, `date_ops.rs`.

**The serial model:** A date is an Excel-style serial number counting from serial 0 on 1899-12-30, placing the Unix epoch at serial 25569 and storing time of day in the fractional part. Serials match Excel from 1900-03-01 onward and run one day ahead earlier because Excel counts a nonexistent 29 February 1900. `serialToJsDate` and `jsDateToSerial` convert using UTC getters so every serial represents the same calendar day on every machine ([[C44]] dateSerials). `DEFAULT_DATE_FORMAT` is `DD-MMM-YYYY` and `DEFAULT_DATETIME_FORMAT` is `DD-MMM-YYYY HH:mm`.

**`parseDate(text, opts)`** is the single text-to-date parser for typed entry (Cast to date, Frame and Table date columns, Date Value Input, and Get Column's read-as). It preserves fractional time and returns the serial, `#AMBIGUOUS!`, or NaN for non-dates in this order:

1. Trimmed empty text returns NaN.
2. **Relative phrases:** Phrases flagged by `is_relative` (`relative_date.rs`: today, tonight, tomorrow, yesterday, now, next, last, this, coming, upcoming, ago, later, hence, weekend, "from now", "in" before a count, or weekday names/abbreviations) return NaN unless `opts.relative` is enabled. Text containing a four-digit year is never treated as relative ("Monday, 16 March 2026" parses as a fixed date). With `relative` enabled, the core parses the phrase against `opts.now` (defaulting to the wall clock; Date Value Input supplies the pass's clock) using interim (`crates/vendor/interim`, patched per `PATCHES.md`): trailing dots and commas drop, the whole string must parse, and the result is the target calendar day ("friday" and "this coming friday" mean the coming Friday, "next friday" means Friday of next week per interim's UK convention, "last friday" means the previous Friday, "last <today's weekday>" means one week ago, "this/next weekend" means that weekend's Saturday, and trailing times like "tomorrow at 5pm" parse and drop). `tests/relative_dates.rs` exercises these phrases. Only Date Value Input enables `relative` when Settings ▸ Data ▸ Relative dates is on (off by default), raising a warning alert when the resolved calendar day changes ([[C44]] dateSerials).
3. **Absolute date formats:** All remaining strings go through the core's `engine_parse_date` (`parse_date` in `excel_criteria.rs`), shared with explicit formula converters and CSV/Frame readers. Text without a four-digit year returns NaN (no two-digit century pivot exists here, nor under an explicit date order in `read_date_text`; DATEVALUE has its own, and a file import told its years are two digits writes them out first with `with_full_year`, the `shortYears` option of `engine_parse_date`). Accepted shapes (each ending only with spaces, dots, or commas) are:
   - ISO: `YYYY-MM` or `YYYY-MM-DD` (optional sign, up to six year digits, no 0–99 pivot), or `YYYY-M-D` with `THH:MM[:SS[.fff]]` and optional `Z` or `±HH[:MM]`.
   - Year first: `YYYY/MM/DD`, `YYYY.MM.DD`, or `YYYY Month D` (swapping a month above 12 with a valid day).
   - Day first: `D Month YYYY`, `D-Mon-YYYY`, or `5th of March 2024`.
   - Month first: `March 5, 2024`, `Mar. 5 2024`, or `March 5th 2024`, optionally preceded by a weekday (`Tuesday, March 5, 2024`, `Tue Mar 05 2024`; the weekday is not validated against the calendar date).
   - Numeric: `M/D/YYYY` separated by `/`, `-`, or `.`. If both leading components are ≤ 12 and unequal, parsing returns `#AMBIGUOUS!` (with or without a trailing time) requesting a month name (3-Apr-2026) or ISO format; if one component exceeds 12, the unambiguous reading applies. The parser never guesses.
   - Optional trailing time after spaces, one comma, or `at`: `10:30`, `15:00:00`, `3pm`, or `3:30 pm`, plus optional zone (`Z`, `GMT`, `UTC`, `±HHMM`). Invalid calendar days (`February 29, 2023`, `April 31`) return NaN. Explicit time zones preserve an absolute instant, whereas zone-less times represent the same wall clock on every machine.

`parseDateToSerial` collapses every failure (including `#AMBIGUOUS!`) to NaN; callers that surface `#AMBIGUOUS!` invoke `parseDate` directly.

`formatDateSerial(serial, pattern)` (core `format_date_serial`) expands tokens `YYYY`, `YY`, `MMMM` (full month), `MMM`, `MM`, `M`, `DDDD` (full weekday), `DDD`, `DD`, `D`, `HH`, `hh`, `h` (12-hour), `mm`, `ss`, and `A`/`a` (AM/PM, am/pm) in UTC, printing non-finite serials with `String(serial)`.

**Date functions (`date_ops.rs` and `excel_functions.rs`):** Entry points take serials. Domain errors return a `SolError`, while undefined results (such as DATEDIF over a reversed range) return null.

- `date_from_parts` (DATE) takes literal years from 1 to 9999 (`#DOMAIN!` outside; 26 means year 26, not 1926, an intentional divergence from Excel). Month and day overflow carries, and day 0 yields the last day of the prior month.
- TIME computes a day fraction that wraps past 24 hours, matching Excel.
- DATEVALUE parses Excel date strings via `excel_datevalue`: slash-separated numbers allow day/month in either order (`#AMBIGUOUS!` when both could be months such as `3/5/24`, while values past 12 force the day such as `13/5/24` or `5/13` in the current year), plus `5-Mar-24`, `Mar 5`, `Mar 5, 2024`, and `March 2024` (first day of the month), mapping two-digit years 00–49 to 2000–2049 and the rest to 1950–1999 (`full_year`). Other strings fall back to `parse_date` (propagating `#AMBIGUOUS!`), and unparseable text returns `#VALUE!`. An optional second argument specifies numeric component order (`DateOrder`, `datevalue_text` in `excel_criteria.rs`): `"MDY"`, `"DMY"`, or `"YMD"` (case-insensitive), or blank for the default rule above; the Date/Time Value node passes its Order picker (Auto, MDY, DMY, YMD via `dateOrder`) here. Under an explicit order, numbers split by `/`, `-`, or `.` follow that order strictly (`DATEVALUE("1/2/26", "MDY")` is 2 January 2026; `"DMY"` is 1 February 2026), out-of-range fields return `#VALUE!` (`13/2/26` under MDY never falls back to another order), month names and ISO still parse normally, and invalid order strings return `#VALUE!` naming the bad value (unlike Excel, which uses the system locale).
- TIMEVALUE parses `h:mm`, `h:mm:ss`, or fractional seconds with optional AM/PM (hours 1–12 with AM/PM, 0–23 otherwise) into a 0–1 fraction. Other inputs fall back to `parse_date` (rejecting ambiguous dates) and extract the fractional time, returning `#VALUE!` on failure. It avoids `new Date("1970-01-01T…")`, which would interpret zone-less strings in local time.
- WEEKDAY, WEEKNUM, and ISOWEEKNUM: WEEKDAY return type 1 maps 1 = Sunday through 7 = Saturday, type 2 maps 1 = Monday through 7 = Sunday, and type 3 maps 0 = Monday through 6 = Sunday. WEEKNUM type 1 counts Sunday-start weeks and type 2 counts Monday-start weeks from 1 January. ISOWEEKNUM computes ISO 8601 weeks (Monday start, week 1 contains 4 January) and ignores return type.
- `date_diff(op, start, end, basis)`:
  - `days` (DAYS) returns the signed day difference.
  - `days360` implements US 30/360 on basis 0 (start on the 31st or end of February becomes 30; end on the 31st becomes 30 if start is 30; February ends stay unchanged) and European 30/360 on all other bases (every 31st becomes 30).
  - `yearfrac` (YEARFRAC) truncates both dates to whole days, accepts either order, and rejects bases outside 0–4 with `#DOMAIN!`. Basis 0 uses NASD 30/360 over 360 (start on 31st becomes 30 and end on 31st becomes 30; otherwise end on 31st becomes 30 only after start on 30th; otherwise start on end of February becomes 30 and end on end of February follows); basis 1 uses Excel's actual/actual (actual days over 366 if the span is at most one year and can contain 29 February or both dates share a leap year, over 365 for other spans up to a year, and over the average length of touched calendar years for longer spans); basis 2 is actual/360; basis 3 is actual/365; basis 4 is European 30/360 over 360.
  - DATEDIF units (`date_diff_op_for_unit`: `D`, `Y`, `M`, `YM`, `MD`, `YD`, case-insensitive) return null over reversed ranges. `MD` advances the start date by whole months clamped to month length (31 January + 1 month = 28 February) so it never becomes negative, whereas Excel's MD can produce −2 from 31 January to 1 March.
- `epoch_to_serial` and `serial_to_epoch` (FROMEPOCH, TOEPOCH) convert Unix seconds or milliseconds since 1970-01-01 UTC.
- `date_trunc(serial, unit, ceiling)` (DATETRUNC) floors to the start of the day, week (Monday, or Sunday for `week_sun`), month, quarter, or year; with `ceiling` enabled, it returns the start of the next period unless the value already falls exactly on a boundary, in which case it remains unchanged. `date_trunc_unit_for` accepts `d`, `day`, `days`, `w`, `week`, `weeks`, `week_mon`, `monday`, `week_sun`, `sunday`, `m`, `month`, `months`, `q`, `quarter`, `quarters`, `y`, `year`, and `years` case-insensitively.

Tests:

- `nodes/date.test.ts` verifies WORKDAY and NETWORKDAYS (holidays, whole weeks, counts past year 9999), DATE's literal year, `parseDate` (ordinals, month names, day-first separators, `#AMBIGUOUS!`, relative-phrase refusal, garbage rejection, exact four-digit years), serial 25569 as Unix epoch, DATEDIF units, timezone independence of `parseDateToSerial` and TIMEVALUE across `TZ` values, EDATE month-end clamping, combined DATEVALUE/TIMEVALUE card behavior, and list broadcasting with scalar settings.
- `nodes/dateParity.test.ts` verifies node-formula parity for DATE, TIME, date/time parsers, WEEKDAY, WEEKNUM, ISOWEEKNUM, YEARFRAC, DAYS, DAYS360, and DATEDIF.
- `nodes/relativeDates.test.ts` verifies that relative phrases require the Relative dates setting, resolve to whole days against now, and alert only when the resolved day shifts rather than when the phrase is edited.
- `relative_dates.rs` (solenoid-core) tests native relative-phrase parsing for Date Value Input.
- `coreParseDate.test.ts` validates the typed-entry date corpus (`fixtures/core/parse-date.json.gz`), frozen from chrono-node with one intentional change: ambiguous day/month dates remain `#AMBIGUOUS!` even with a trailing time (`FREEZE_CORE=parse-date` updates the fixture after deliberate changes).
- `dates_before_1900.rs` (solenoid-core) verifies the pre-1900 serial model ([[date-values#Days before 1900]]).

## Text kernels

Code: `text_ops.rs`, `nodes/text.rs`, `excel_functions.rs`.

Each text kernel processes a single string, and both text nodes and text formulas broadcast it. They all count Unicode code points, and so do LEN, LEFT, MID, RIGHT, FIND, SEARCH and REPLACE, as Excel's latest compatibility version counts (`LEN("😀a")` is 2, [[excel-divergences#Text and number parsing]]).

- **Splitting and slicing:**
  - `split_text` (TEXTSPLIT(text, [col_delimiter], [row_delimiter], [ignore_empty], [match_mode], [pad_with])) splits into individual characters when given an empty delimiter. Without a row delimiter it returns a list (one row); with a row delimiter it splits rows first and returns a table with short rows padded by `pad_with` or `#N/A`. Supplying only a row delimiter returns a one-column table (`TEXTSPLIT("a;b", , ";")`, matching Excel), while supplying neither delimiter returns `#SYNTAX!`. `ignore_empty` drops empty parts, and match_mode 1 matches case-insensitively. A list of delimiters, in either slot, is a set of alternatives, as in Excel: any of them splits, the longest where two start at the same place (`TEXTSPLIT("a,b;c", {",", ";"})` is `a`, `b`, `c`). TEXTSPLIT answers a list for each text, so a list of texts, or a list in one of its options, is `#SHAPE!` ([[formula-language#Argument routing]]), where Excel keeps each text's first piece and drops the rest. A list in a TEXTAFTER or TEXTBEFORE option (`match_mode`, `match_end`) maps cell by cell, any number but 0 reading TRUE ([[C133]] logicalIsZeroOrOne), where Excel refuses an option past 1.
  - `text_after_before` (TEXTAFTER, TEXTBEFORE(text, delimiter, [instance_num], [match_mode], [match_end], [if_not_found])) extracts text after or before the `instance_num`-th delimiter occurrence (negative counts from the end; 0 returns `#VALUE!`). Setting `match_end` to 1 treats the end of the string (or start when counting backward) as an extra delimiter. An empty delimiter is found at once, at the start counting forward and at the end counting back, as Excel's is (`TEXTAFTER("abc", "")` is `"abc"`); a missing occurrence returns `if_not_found` when provided, or null otherwise (diverging from Excel's `#N/A`). `instance_num` is read as Excel's INT (−1.2 is −2), and a blank text answers blank ([[D86]] blankRoles). Settings are declared input roles ([[input-roles]]).
  - *Not built yet:* Excel treats an array of delimiters as "any of them" in TEXTAFTER and TEXTBEFORE too; Solenoid's pair a delimiter list item by item with the input texts (backlog: Functions short of Excel's signature).
- **Encoding:** ENCODEURL, DECODEURL, ENCODEBASE64, and DECODEBASE64 pass malformed URL escapes or invalid base64 strings through unchanged.
- **Regular expressions (`excel_regex.rs`):** Shared by the REGEX functions, the Regex node, Data Validation's pattern check, and TEMPLATE token parsing. Patterns follow Excel's PCRE2 semantics atop fancy-regex: lookaround, backreferences, atomic groups, possessive quantifiers, inline `(?i)`, `(?m)`, `(?s)`, and `(?x)`, `\x{…}`, `\u0061`, POSIX classes, `\p{…}`, and Unicode-aware `\w`, `\d`, `\s`, and caseless matching (`Σ` is a word character, `٣` is a digit, and `ſ` matches `s` case-insensitively). Without `(?m)`, `$` also matches just before a trailing newline. `pcre2_lower` rewrites PCRE2 constructs that Rust regex interprets differently: `\h` and `\H` become horizontal space, `\Q…\E` quotes literally, `\0dd` and `\ddd` past the group count or inside character classes parse as octal, a leading `]` in a class is literal, POSIX classes inside character classes do not close the outer class, `[[]` is rejected, and `&&`, `--`, and `~~` inside classes stay literal (matching Excel). Recursion (`(?R)`, `(?1)`, `(?&name)`) and branch-reset groups (`(?|…)`) return `#VALUE!` stating they are unsupported. Invalid patterns and matches exceeding one million backtracking steps return `#VALUE!`, while an empty pattern returns null. Operations are `test` (1 or 0), `extract` (first match), `extract_all` (all matches), `extract_groups` (first match's capture groups with unmatched groups as `""`), each returning `#N/A` on no match, and `replace` (all matches, or only the 1-based/negative nth match when occurrence is nonzero, leaving text unchanged if fewer matches exist). Replacement strings interpret `$$` as a literal dollar, `$n`, `${n}`, and `\n` as capture groups, `$0` and `$&` as the whole match, and `${name}` and `$name` as named groups; referencing a missing group returns `#VALUE!`. Verified against Excel in `excel_regex.rs` tests.
- **Formatting and cleaning:**
  - `ordinal_text` (ORDINAL) appends an English ordinal suffix to the truncated integer (1st, 22nd, 113th).
  - `spell_number` (SPELLNUMBER, `text_ops.rs`) spells numbers with magnitude below 10¹⁵ in English words (`#DOMAIN!` at or above 10¹⁵ or for non-finite inputs), using "negative", hyphenated tens ("twenty-one"), scale words up to trillion, and up to six decimal digits spoken individually after "point".
  - REVERSETEXT reverses by Unicode code point.
  - `unaccent` (UNACCENT, `text_ops.rs`) removes combining marks after NFD decomposition and transliterates non-decomposable letters to ASCII via `translit` (ß to ss, æ to ae, ø to o, œ to oe, đ, ł, ð, þ to th, ı, ŋ to ng, and uppercase counterparts), following unidecode.
  - `link_path` and `link_name` (LINKPATH, LINKNAME, `text_ops.rs`) parse Obsidian-style note links: `[[Folder/Note#Heading|Alias]]`, `![[…]]`, and `[alias](Folder/Note.md)` all yield path `Folder/Note` (stripping heading, alias, `.md`, and `%20`) and name after the final `/`. Non-link strings pass through unchanged so mixed columns of links and plain names join cleanly.
  - `slugify` (SLUGIFY, `text_ops.rs`) unaccents, lowercases, replaces runs outside a–z and 0–9 with `sep`, and trims leading/trailing separators.
  - `pad_text(t, width, side, fill)` (PADTEXT) pads to `width` code points on `side` (`left`, `right`, or `center`, placing any odd extra character on the right), cycling `fill` (space when empty) and leaving longer strings unchanged.
  - `truncate_text(t, width, ellipsis)` (TRUNCATETEXT) truncates to at most `width` code points ending with `ellipsis` (default …) when shortened, truncating the ellipsis itself if it exceeds `width`.
  - `wrap_text(t, width)` (WRAPTEXT) greedily word-wraps on whitespace to at most `width` code points per line (minimum 1), collapsing whitespace runs to single spaces, keeping words longer than `width` unbroken on their own line, and returning `[]` for empty or blank text.
- **Similarity and fuzzy matching (`fns_complex.rs`):**
  - `levenshtein` computes edit distance (insert, delete, substitute), `damerau` computes optimal string alignment (adding adjacent transpositions), and `jaro_winkler` computes Jaro–Winkler similarity with prefix scale 0.1 over up to 4 characters applied at every Jaro score (avoiding threshold jumps in FUZZYMATCH).
  - `text_similarity(a, b, method)` returns 0 to 1 for `ratio` (`1 − levenshtein / longer length`, rapidfuzz normalized Levenshtein), `damerau` (normalized with transpositions), and `jaro_winkler` (with two empty strings returning 1), and returns the raw integer distance for `levenshtein`. All methods are case-sensitive; trim and lowercase upstream when needed.
  - `fuzzy_best(needle, candidates, method, threshold)` (FUZZYMATCH) returns the highest-scoring candidate (first on ties) with its score, or null if no candidate meets the threshold or the list is empty; `levenshtein` scores via `ratio` so it compares against the threshold.
- **Templates:** A placeholder has the form `{name}` or `{name:spec}`, where `name` is a number or an identifier (starting with a letter or `_`, continuing with letters, digits, `_`, spaces, `.`, or `-`), `spec` is an Excel TEXT format code or date format passed to the caller's formatter, and `{{` and `}}` represent literal braces. The Template node creates one input per distinct name in first-appearance order (`varsMove`, [[node-bodies]] § What moves and what stays). TEMPLATE (`template`, `nodes/docs.rs`) substitutes each placeholder via `lookup` and `fmt`. `template_format` formats blanks as "", errors as their error codes, logicals as `TRUE` or `FALSE`, numbers through the injected number formatter (or date formatter for date-typed inputs), and lists as elements joined with ", ".

Tests:

- `nodes/textOps.test.ts` verifies that `wrap_text` greedily wraps whole words, collapses whitespace, preserves long unbroken words, refuses widths below 1, returns empty for blank text, and counts code points, and confirms WRAPTEXT shares the kernel.
- `formulaTier1.test.ts` verifies node-formula parity for TEXTSPLIT, TEXTAFTER, TEXTBEFORE, ENCODEURL, REGEX functions, and REGEXREPLACE substitutions.

## Matrix kernels

Code: `fns_matrix.rs`, `shapers.rs`.

The matrix nodes and matrix formulas share these pure shape and arithmetic kernels; the nodes add unit tagging on top.

- **Construction and outer products:**
  - `transpose` (`shapers.rs`) swaps rows and columns. MUNIT's `(n, offDiag)` builds an identity matrix where `n` rounds and values below 1 return an empty matrix, and DIAGONAL's `(values, offDiag)` places a list along the diagonal of a square matrix. The off-diagonal fill is 0 (as in MUNIT) or `null` (a blank that stays out of sums); a `null` in the list leaves a blank diagonal cell.
  - `OUTER(a, b)` builds the matrix of products `a[i]·b[j]`; a `null` in either operand blanks its entire row or column.
- **Numeric validation and linear algebra:**
  - `as_numeric` (`fns_matrix.rs`) validates linear algebra inputs: a missing cell (`null`, `undefined`, or `""`) returns `#VALUE!` because linear algebra requires complete data, and any other non-number returns `#TYPE!` because a table can carry text cells.
  - `mat_mul` returns `null` when inner dimensions differ or are 0. `mat_det` and `mat_inverse` use elimination with partial pivoting (LU for the determinant, Gauss–Jordan for the inverse) and return `null` for non-square matrices.
  - **The determinant has no cutoff.** Because a determinant is defined for every square matrix, a column with no nonzero pivot yields exactly 0, and a tiny pivot yields a tiny determinant (`[[1,2,3],[4,5,6],[7,8,9]]` evaluates to 6.66E-16, matching Excel).
  - **Scale-invariant singularity detection (`singular_at_any_scale`):** Before checking invertibility or solvability, the kernel balances the matrix by a power of two per row and per column so nonzero entries are as close to 1 as row and column scaling permits (via least squares on log₂ magnitudes in `balance_exps`, which is exact because powers of two only shift exponents). The balanced matrix is eliminated with partial pivoting and treated as singular when a pivot falls below 10⁻¹⁴ (MINVERSE) or 10⁻¹² (SOLVE). The actual result is computed on the original unscaled matrix so previously invertible matrices produce identical bit-for-bit values.
  - **Algebraic laws ([[C139]] mathlibLaws, [[engineering#Laws come from mathlib, by name]]):**
    - Scaling a matrix by c scales its determinant by cⁿ (`Matrix.det_smul` in `Mathlib/LinearAlgebra/Matrix/Determinant/Basic.lean`).
    - Scaling one row or one column by c scales the determinant by c (`Matrix.det_mul_row`, `Matrix.det_mul_column` in the same file).
    - A repeated row makes the determinant 0 (`Matrix.det_zero_of_row_eq` in the same file), and the 0×0 matrix has determinant 1 (`Matrix.det_isEmpty` in the same file), which the MDETERM node returns for an empty matrix.
    - Scaling a matrix by c scales its inverse by 1/c (`Matrix.inv_smul` in `Mathlib/LinearAlgebra/Matrix/NonsingularInverse.lean`), so rescaling never turns an invertible matrix singular, and rewriting an equation or variable in different units leaves SOLVE's solution unchanged or scaled by 1/c.
    - While mathlib defines the inverse of a singular matrix as 0 (`Matrix.nonsing_inv_apply_not_isUnit`) for proof convenience, MINVERSE returns `#DIV/0!`.
- **Wrapping, stacking, selecting, and expanding ([[C48]] appendLadder):**
  - `wrap_cells(list, w, dir, pad)` wraps a list into rows of width `w` or into `w` rows filled column by column. Leftover cells call `pad()`, which formulas default to `#N/A` so an explicit `pad_with` argument overrides it cleanly.
  - Shape construction pads with `#N/A` cells rather than `null`, with EXPAND's fill as the sole exception. `stack_h` (HSTACK) joins matrices left to right and pads shorter inputs downward; `stack_v` (VSTACK) stacks matrices top to bottom and pads narrower inputs to the right. A bare list enters as one row, so VSTACK of two lists produces a 2 × n grid.
  - `choose_axis` (CHOOSEROWS, CHOOSECOLS) selects by 1-based index, counting negative indices from the end and truncating fractional indices toward zero. A zero or out-of-range index fails the call with `#VALUE!`; a blank index is skipped, and leaving no indices returns `#SYNTAX!`.
  - Each rung of the append ladder accepts any number of rows of any element type and adds a new row as one is connected: Concat Lists (lists), Stack (grids via VSTACK and HSTACK), and Append (Frames with columns matched by name). Interleave, Pad, Repeat, Add Column, and Build Frame versus Frame from Lists remain deliberately separate. Append refuses a plain list because it matches columns by name.
  - `expand_mat(m, rows, cols, fill)` (EXPAND) grows a matrix to rows × cols, filling new cells with `fill`. A target of 0 (Excel's omitted size) keeps that axis unchanged, and shrinking returns `#VALUE!`. Both the EXPAND node and the EXPAND formula pass `null` as the default fill, diverging from Excel's `#N/A` ([[value-semantics]]).
- **Cell writes and spectral/matrix reductions:**
  - `set_cells(m, writes)` (the Set Cell node) overwrites cells starting at a 1-based (row, column) anchor after normalizing ragged rows to a full grid padded with blank. Each write extends by its value's shape: a scalar (including `null` or an error) writes one cell, a list writes a row segment to the right, and a matrix writes a block, matching numpy's `A[r:r+h, c:c+w] = B`. Any anchor, segment, or block extending past the table edge fails the entire result with `#REF!` using the shared `index_ref_error` message naming the overflowing axis, without clipping. A non-numeric Row or Column fails with `#VALUE!` (`Row must be a number`). Writes apply in order so later writes win.
  - TRACE sums the main diagonal. `mat_rank` runs Gaussian elimination with partial pivoting and treats any pivot within 10⁻¹⁰ of the largest entry as zero. NORM computes the Frobenius norm by default, or the 1-norm (largest column sum), ∞-norm (largest row sum), or largest absolute entry.
  - `mat_solve` (`nodes/matrix.rs`, SOLVE) solves `A·x = b` via Gaussian elimination with partial pivoting and returns `null` when A is singular (`singular_at_any_scale` at 10⁻¹²), non-square, or mismatched with b's length.
  - `mat_eigh` (`fns_matrix.rs`, the Eigen node and EIGENVALUES) decomposes a symmetric matrix via cyclic Jacobi rotations (up to 100 sweeps), returning eigenvalues in descending order and unit-length eigenvectors as columns of `vectors` in matching order, with each eigenvector's largest-magnitude component oriented positive for deterministic signs. It returns `null` if the matrix is non-square or asymmetric beyond 10⁻⁹ of its scale.

Tests:

- `properties.rs` (solenoid-core): `matrix_functions_keep_their_scaling_laws` verifies determinant, inverse, and solve under c·A and single-row/single-column scaling for c from 1e-15 to 1e15 over random well-conditioned matrices, and `a_singular_matrix_has_determinant_zero` checks singular determinants.
- `formulaMatrix.test.ts` verifies node-formula parity for every matrix kernel (MMULT's `#SHAPE!` and `#TYPE!`, MDETERM's and MINVERSE's `#SHAPE!`, MINVERSE's `#DIV/0!`, DIAGONAL with a blank off-diagonal, stack `#N/A` padding, EXPAND's blank fill and shrink refusal) and verifies the Set Cell node's writes (row order, blocks, segments, and `#REF!` naming the overflowing axis).

## Signal and forecasting kernels

Code: `fns_lists.rs`.

**Smoothing and peaks.** Error cells pass through in place and blanks remain blank unless noted below.

- `savgol(values, window, order)` (SAVGOL) fits a least-squares polynomial of degree `order` over an odd `window` of neighbors at each position and evaluates it at that point. Near the edges, it evaluates the nearest full window off-center (matching scipy's `mode="interp"`). Blank and error cells are excluded from the fits. `savgol_problem` reports why an invalid call cannot run (non-integer window or order, even window, order not less than window, or window longer than the list), which the formula returns as `#DOMAIN!`.
- The grid filters (`grid_filters.rs`) accept a list or a rectangular grid (ragged rows return `#SHAPE!`), return the same shape as the input, and match scipy's `ndimage` filters with `mode="reflect"` (`d c b a | a b c d | d c b a`), pinned against scipy 1.18 to 1e-12 in `grid_filters` tests. A blank or text cell stays blank, and neighboring cells skip it while renormalizing weights over present numbers (astropy's normalized convolution), matching scipy exactly when no blanks are present. Each parameter must be a single number (a list or grid parameter returns `#VALUE!` naming the parameter), and exceeding 100 million kernel-width-times-cell operations returns `#DOMAIN!`.
  - `gaussian` (GAUSSIANSMOOTH) applies a Gaussian truncated at 4σ along each axis (`gaussian_filter1d` on a list, `gaussian_filter` on a grid), returning the input unchanged when sigma is non-positive.
  - `mean` and `median` (MEANSMOOTH, MEDIANSMOOTH, defaulting `size` to 3 when omitted or empty) compute the average or median over a centered window of width `size` (`size × size` on a grid), matching `uniform_filter` and `median_filter`. The `size` must be an odd integer of at least 1, or the call returns `#DOMAIN!`.
- `lowess(values, frac, iterations)` (LOWESS, defaulting `frac` to 2/3 and `iterations` to 3) performs local linear regression over positions 1 to n with tricube weights across the nearest `frac·n` points (at least 2), followed by bisquare robustness iterations scaled by 6 × the median absolute residual (Cleveland 1979, matching statsmodels and R without R's delta speedup). Inputs with fewer than three present points return unchanged.
- `find_peaks(values, { height, distance, prominence })` (FINDPEAKS) matches `scipy.signal.find_peaks`: it finds strict local maxima (counting a flat plateau once at its midpoint), then filters by minimum height, minimum prominence, and greedy minimum distance from highest peak downward. A peak's prominence is its height above the higher of its two base minima, each measured between the peak and the nearest higher point (or signal end) on that side. Blank and error cells break the signal. Positions are 1-based, and the formula returns the positions.

**Exponential smoothing (`run_hw`).** Solenoid implements additive Holt–Winters (ETS AAN without seasonality, AAA with seasonality, matching statsmodels `ExponentialSmoothing` add/add). The seasonal component updates against the previous level plus previous trend (`s = γ(y − ℓₜ₋₁ − bₜ₋₁) + (1 − γ)sₜ₋ₘ`), matching statsmodels rather than R's `HoltWinters` (which uses the updated level). Excel's FORECAST.ETS belongs to the same family with Microsoft's own parameter search, so results are close without exact parity (`parity: false`).

- `fit_ets(y, season)` fits an equally spaced series (where season 1 means trend-only Holt) and returns `null` when given fewer than 3 values or fewer than 2 full seasons for seasonal data. With seasonality, initial level is the first season's mean, initial trend is the difference of the first two seasons' means divided by the season length, and initial seasonal terms are the first season's deviations; without seasonality, initial level is the first value and initial trend is the first step. Parameters α, β, and γ are selected by a coarse grid search (α and γ over 0.05, 0.15, 0.3, 0.5, 0.7, 0.9; β over 0, 0.05, 0.15, 0.3, 0.6) followed by coordinate refinement halving step sizes from 0.05 down to 10⁻⁴ to minimize one-step squared error after the initialization window. The fit stores one-step fitted values and σ, the residual standard deviation of those one-step errors.
- `ets_forecast(fit, h)` projects level + k × trend (+ the seasonal term) for k = 1 to h.
- FORECAST.ETS.CONFINT's `(fit, h, confidence)` returns the half-width `z · σ · √h`, where z is the two-sided normal quantile for `confidence` (default 0.95).
- `detect_season(y)` (FORECAST.ETS.SEASONALITY) selects the lag from 2 to min(n/2, 24) with the highest autocorrelation of the differenced series when that autocorrelation exceeds 0.3 and is at least as large as its neighbors; otherwise it returns 1 (no season). Series with fewer than 6 values or a flat differenced series return 1.
- **Formula wrappers:** FORECAST.ETS(target, values, timeline, [seasonality]) requires an equally spaced timeline and sets the horizon to the step count from the timeline's last point to the target (at least 1). A horizon above 1,000,000 steps returns `#DOMAIN!` because the forecast steps once per period ([[engineering#Performance]]). Seasonality 1 (default) auto-detects, 0 disables seasonality, and n sets the period; a failed seasonal fit falls back to non-seasonal. Excel's data-completion and aggregation arguments are accepted and ignored (blanks drop and each step is one value). FORECAST.ETS.CONFINT adds `confidence` (default 0.95; values outside (0, 1) return `#DOMAIN!`). Unfittable series return `#VALUE!`, and FORECAST.ETS.SEASONALITY returns 0 when no season is found.

**Decomposition.** DECOMPOSE(list, period, component, [model]) returns one of the Decompose node's three components (`trend`, `seasonal`, or `residual`) using `model` set to `additive` (default), `multiplicative`, or `stl`.

- `seasonal_decompose(y, period, model)` implements classical decomposition (matching statsmodels `seasonal_decompose` and R's `decompose`). The trend is a centered moving average over the period (a 2 × MA for even periods), leaving blanks for the half-window at each end. The seasonal term is the per-position mean of the detrended series centered to zero (additive) or one (multiplicative) and tiled, and the residual is the remainder. Input blanks propagate into any window touching them. The kernel requires a period of at least 2 and two full periods, returning `null` otherwise.
- `stl_decompose(y, period)` implements STL with a periodic seasonal component (matching R's `stl(s.window = "periodic")`). The seasonal component is strictly periodic, with each phase equal to its cycle-subseries mean centered to zero, and the trend is a LOWESS fit of the deseasonalized series with frac `min(1, 1.5 · period / n)` refined across 15 inner passes (keeping clean-signal residuals well below 10⁻⁴). Because LOWESS is locally linear, smooth trends recover cleanly, linear trends recover exactly, and the trend has no blank ends. It requires a gap-free series and at least two full periods, returning `null` otherwise.

Tests:

- `nodes/signalFormulas.test.ts` verifies that Savitzky–Golay, Gaussian smoothing, and FINDPEAKS match scipy (`savgol_filter` with `mode="interp"`, `gaussian_filter1d`, `find_peaks`), that blanks are excluded from neighboring fits and even windows are refused, and that LOWESS reproduces a straight line and downweights an outlier (with slight noise keeping the median absolute deviation above 0, matching R's `lowess`).
- `nodes/stlDecompose.test.ts` verifies that STL recovers a near-zero residual, a strictly periodic zero-sum seasonal component, and a gap-free linear trend, and returns blank for too few periods, invalid periods, or gappy series.
- `coreLimits.test.ts` verifies that the Forecast (ETS) node caps its horizon at the generated-values limit and that FINDPEAKS with distance walks only nearby peaks rather than all peaks.

## Distribution fitting

Code: `fns_lists.rs`.

FITDIST and the Fit Distribution node share `fit_distribution(data, family)`, following `scipy.stats.<dist>.fit` and R's fitdistrplus. The kernel fits one family to finite values using the Distribution node's parameterization (`DIST_SPECS`) so fitted parameters plug directly into the Distribution node. It returns parameter names and values, log-likelihood, AIC (`2k − 2·logLik`), the one-sample Kolmogorov–Smirnov statistic against the fitted CDF (smaller is closer), and sample size n, or `null` when the data cannot support the family (fewer than 3 values or values outside the family's support).

| Family | Parameters | Fit |
|---|---|---|
| `normal` | mean, stdev | maximum likelihood (the variance divides by n) |
| `lognorm` | mean, stdev of ln x | maximum likelihood on ln x; every value above 0 |
| `expon` | lambda | 1 / mean; no negative values |
| `gamma` | alpha, beta (scale) | Newton on `ln a − ψ(a) = ln(mean) − mean(ln x)` from Minka's starting value; every value above 0 |
| `weibull` | alpha (shape k), beta (scale) | Newton on the profile likelihood for k from 1.2, scale from k; every value above 0 |
| `uniform` | min, max | the sample's range |
| `beta` | alpha, beta | method of moments; every value strictly inside (0, 1) |
| `poisson` | lambda | the mean; non-negative whole numbers only |

The Fit Distribution node's all-families mode (`nodes/frames.rs`) fits every supported family and sorts results by AIC, lowest first.

## Unit conversion

Code: `nodes/convertUnits.ts`.

`CONVERT_UNIT_DEFS` defines the Convert node's unit table, keyed by the dropdown's unit ID (matching the Format Controller's ID wherever shared, such as `kmh`, `degC`, and `L`), with each unit's label, Excel code, and category (angle, length, mass, temperature, time, area, volume, speed, energy, pressure). Every conversion factor is relative to its category's local base unit (radian, meter, gram, second, square meter, liter, m/s, joule, pascal), and a unit's SI scale equals that factor times the base's SI scale (`CATEGORY_DIM`: 0.001 for gram and liter, 1 otherwise). Temperature is affine, with its `dim` unit operating in kelvin with an offset. CONVERT resolves its unit arguments through `excel_units::resolve` (Excel's codes and prefixes first, then the card's codes and IDs) and converts through base SI, answering `#N/A` for an unknown unit or incompatible dimensions ([[excel-divergences#Text and number parsing]]).

Tests: `excelFunctions.test.ts` verifies that CONVERT runs the unit table (including °C to °F) and accepts only its own table entries, never `Object.prototype` properties.

## Index access

Code: `index_into` (`excel_functions.rs` and `nodes/list.rs`).

The INDEX node and the INDEX formula share `index_into` for scalars, lists, and matrices; the INDEX node adds Frame and Cube slicing and unit tagging on top.

- **Axis resolution:** An axis (`IndexAxis`) is a 1-based position, `undefined` for an omitted axis, or `null` for a blank axis. `resolve_axes` truncates fractional positions (`INDEX(x, 1.9)` selects row 1), interprets 0 or `undefined` as the entire axis (matching Excel's omitted `row_num`), and returns blank if either axis is blank; because the node and formula already map a blank setting to omitted ([[D86]]), only direct kernel callers see a blank position. A blank container returns blank.
- **Scalars:** A scalar behaves as a 1 × 1 table: position 1 or the whole axis returns the scalar, and any other index returns `#REF!`.
- **Single-index matrix access:** Given one index and no column argument, a one-row or one-column matrix traverses its items directly (matching Excel): `INDEX(m, 2)` on a one-row table `m` and `INDEX(TOCOL(x), 2)` both return the second value. Any multi-row, multi-column matrix treats a single index as a row selection.
- **Two-axis matrix access:** Selecting both whole axes passes the matrix through; selecting a whole column returns a list (with short ragged rows contributing blank); selecting a whole row returns a list; selecting a single cell returns that cell. On the INDEX node, a homogeneous matrix unit propagates onto each extracted number, whereas the unit-blind formula surface carries no unit.
- **Flat lists ([[D85]] columnsStayColumns):** A flat list is a single row, matching ROWS and COLUMNS. With one index, INDEX walks along the list (`INDEX(x, 2)` returns the second item and 0 returns the entire list). With two indices, the row must be 1 or 0 and the column picks the item: `INDEX(x, 1, 2)` and `INDEX(x, 0, 2)` return the second item, `INDEX(x, 1, 0)` returns the entire list, and `INDEX(x, 2, 1)` returns `#REF!` (just as `CHOOSEROWS(x, 2)` returns `#VALUE!`). Column-shaped outputs (TOCOL, BYROW, single-column MAKEARRAY) are one-column tables, so `INDEX(TOCOL(x), 2, 1)` returns the second cell.
- **Node sockets:** The INDEX node's position sockets are number lists (`numlist`), so wired position lists behave identically to formulas while typed positions act as single numbers. When a list connects, the node swaps its Row and Column sockets for a single Position socket, swapping back when a table connects (pruning cables first per [[B11]] maximalMerge); a typed number carries across between Position and Row. A blank, error, or empty array leaves the sockets unchanged (just as Filter's Column socket stays unchanged on an empty array) so a temporarily empty table keeps its cables. `indexAxes` in the saved graph records which socket layout is active.
- **Array positions:** A position argument may be a list or table of positions, matching Excel's array arguments: INDEX evaluates once per position and matches the positions' shape (`INDEX(x, p)` with `p` = 1, 3 returns a list of the 1st and 3rd items). When both axes are provided, they pair via Excel broadcasting (a list against a column expands into a table, and size mismatches pad with `#N/A`), and any pair selecting a whole row returns `#VALUE!`. A list of positions paired with a whole table axis selects those rows or columns, matching CHOOSEROWS and CHOOSECOLS. A blank inside a flat list of positions is skipped, and a list with no positions remaining selects the whole axis ([[D86]]); a blank inside a table of positions (including a blank row) returns `#SYNTAX!` at those cells because argument roles process it before the kernel (`input-roles`), whereas the kernel alone would return blank. A Frame or Cube accepts only one position per axis (`#VALUE!` otherwise).
- **Out-of-range wording:** Out-of-range indices return `#REF!` via `index_ref_error` (for example, "Row 5 is outside 1…3"), keeping wording identical on both surfaces.

Tests:

- `indexPosition.test.ts` verifies INDEX on a single row or column, multi-position array arguments, and the INDEX node swapping Row and Column for Position on a list with `numlist` position sockets.
- `formulaMatrix.test.ts` verifies that INDEX matches the INDEX node across whole-axis and rank-2 cases and returns `#SYNTAX!` for a blank row in a table of positions.
- `excelFormula.test.ts` and `blankArgIsExcelBlank.test.ts` verify that 0 or a blank position selects the whole axis and out-of-range indices return `#REF!`.
