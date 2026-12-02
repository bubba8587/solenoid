---
aliases: ["Probability pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C118]] formatTravelsWithValue -->

# Spec: Probability pack

Serves [[B15]] leanCore. Defines computation, visuals, and statistical choices for the Probability pack's three nodes: **Probability Between**, **A/B Test**, and **Bootstrap**.

- **Files:** pack definition in `packs/probability.ts` (disabled by default, group Analysis); node classes in `nodes/probability.ts`; Rust bodies in `crates/solenoid-core/src/nodes/probability.rs` ([[node-bodies]]); React cards in `components/ProbabilityBetweenNode.tsx`, `AbTestNode.tsx`, and `BootstrapNode.tsx`; shared plot strip in `components/probabilityPlot.tsx`; example seed in `seedGraphs/packs/pack-probability.json`.

## The pictures

- Each card renders a plot strip from points precomputed by its Rust body (`plotX`/`plotY`, or `plotA`/`plotB`); components never compute curves themselves ([[components#The rules]]).
- Active probability regions use the card's accent color (translucent wash under continuous curves, solid bars for discrete columns); the rest stays neutral.
- Strips omit axes, ticks, and captions because exact values already appear in the input and output rows above and below.
- The A/B Test strip adds bare `"A"` and `"B"` peak labels so the two curves can be told apart.

## Percents

- Probability Between's output and all four A/B Test outputs attach a `percent` display format via `annotationFor`, which propagates downstream ([[C118]] formatTravelsWithValue).
- Underlying numeric values stay fractions (e.g., `0.9245`, not `92.45`), including relative lift; a docked Format Controller overrides the percent format normally.
- Bootstrap outputs inherit the input list's units and attach no custom format.

## Probability Between

Computes the probability that a draw from a distribution falls between `Low` and `High`.

- **Families (`op`):** Normal, Student's t, Chi-squared, F, Beta, Gamma, Lognormal, Weibull, Exponential, Binomial, Poisson, Hypergeometric, and Negative Binomial — sharing parameter sockets, labels, and defaults with the Distributions node's `DIST_SPECS`. Standard Normal, φ, and Gauss are omitted (`Normal(0, 1)` covers Standard Normal; the others are special forms, not families).
- **Calculation:**
  - Continuous families: `CDF(High) − CDF(Low)`.
  - Discrete families: probability of integers in `[ceil(Low), floor(High)]` inclusive (`0` if none).
  - Both call the Distributions node's `dists::compute` CDF kernels so the two nodes never diverge.
- **Empty and reversed bounds:**
  - Empty `Low` is `−∞` (`[−∞]`), empty `High` is `+∞` (`[∞]`), shown as Behavior placeholders.
  - Reversed bounds compute the interval between them; dragging one handle past the other swaps the two fields on release so `Low ≤ High`.
- **Errors:**
  - Out-of-domain parameters return `#DOMAIN!`, matching Distributions.
  - A wired blank parameter or a bound wired to a blank returns blank (a wired blank means a missing value; only an empty field means unbounded).
- **Plot and interactive drag:**
  - Range spans the 0.1% to 99.9% quantiles, extending to a nearby finite support boundary (all integers when they fit as discrete bars; otherwise within 25% of plotted width) so ends like Binomial `0`/`n` and Chi-squared `0` stay reachable.
  - Continuous families draw curves; discrete families draw bars, switching to an evenly sampled curve above 161 integers.
  - Slight end padding keeps boundary handles visible; drags clamp to the plotted range.
  - Pressing anywhere in the strip grabs the nearer unwired handle, snapping to integers for discrete families or ~1/200 of the plotted width for continuous ones.
  - On bar plots, handles align to the outer edge of the last included bar so inclusion is visually unambiguous.
  - Recomputes at most once per animation frame during drag; right-clicking a handle clears that bound; wired handles draw faded and cannot be dragged.
- **Switching families:** drops cables on departing parameter sockets first ([[input-cable-pruning]]) and resets both handles to the new family's default range (e.g., `−1` to `1` for Normal, ~68%).

## A/B Test

Compares two variants from visitor and conversion counts, outputting four values: `B beats A` (`P(rate_B > rate_A)`), `Lift` (median of `(rate_B / rate_A) − 1`), and `Lift low` / `Lift high` (2.5% and 97.5% lift quantiles, forming a 95% credible interval).

- **Model:**
  - Each variant uses a `Beta(1 + conversions, 1 + visitors − conversions)` posterior (flat uniform prior) so users do not have to configure priors.
  - Complements the frequentist `Two-proportion z` op on Hypothesis Test by directly answering probability of superiority and relative lift rather than a p-value.
- **Numerical integration:**
  - Uses deterministic integration instead of Monte Carlo so results are exact to displayed precision and identical across runs.
  - Each posterior is tabulated on 4,001 points across `mean ± 12` standard deviations, with its CDF built by the trapezoid rule and normalized to `1`.
  - `P(B ≤ t·A)` uses Simpson's rule over whichever posterior is narrower at scale `t`, interpolating the other's CDF table so sharp peaks stay resolved.
  - `B beats A` is `1 − P(B ≤ A)`; lift quantiles bisect `t` in log space.
  - Accuracy: `B beats A` matches Evan Miller's closed form to `10⁻⁵` (five Rust tests); lift quantiles match Monte Carlo within sampling noise.
- **Inputs and errors:**
  - Empty counts default to `0` (flat prior); wired blank counts blank all four outputs.
  - Negative counts return `#DOMAIN!`; conversions exceeding visitors return `#VALUE!` naming the variant. Either error propagates to all four outputs and clears the plot.
- **Plot:** draws both posteriors across the union of `mean ± 5` standard deviations (A neutral, B accent).

## Bootstrap

Estimates sampling uncertainty for a list statistic, outputting `Estimate` (labeled with `op`), `Low` (2.5% quantile), and `High` (97.5% quantile). Supported ops: `Mean`, `Median`, and `Std dev` (sample standard deviation, `n − 1`).

- **Method:** draws `n` values with replacement per resample and computes the plain 95% percentile interval via `PERCENTILE.INC` interpolation (chosen over bias-corrected intervals so bounds can be verified visually on the histogram).
- **Seed:**
  - Empty (`[from values]`): derives a deterministic FNV-1a hash of the input numbers' bit patterns in order, giving reproducible results across machines while keeping different lists statistically independent.
  - Typed integer: selects that seed (like R's `set.seed`); a wired Slider scrubs seeds to show resampling noise.
  - Random reseeding per pass was rejected because jittering intervals for unchanged data look like changing data.
- **Resample count:** 10,000 by default, scaling down on long lists to stay near `2 × 10⁷` total draws with a floor of 200 (full 10,000 up to 20,000 items; floor of 200 above 100,000 items, where intervals are already tight).
- **Inputs and errors:**
  - Blanks are skipped and booleans count as `1` or `0`, matching standard aggregates.
  - Text returns `#TYPE!` ([[D109]] aggregatesRefuseText); date lists return `#TYPE!` naming dates ([[D114]] dateIsAKind).
  - An empty list blanks all three outputs; a single value returns `#DIV/0!`.
- **Plot:** histogram of resampled statistics with bars inside `[Low, High]` in accent, outer bars neutral, and a dashed line at `Estimate`. Uses one bar per step when a discrete-valued statistic (such as the mean of integers, stepping by `1/n`) has at most 60 distinct steps; otherwise uses 30 equal-width bins.

## What would reopen this

Requests for a configurable A/B Test prior, a confidence level other than 95%, or extra Bootstrap statistics (correlation, custom percentiles, user LAMBDAs) would each add controls omitted to keep these cards approachable without a statistics background.
