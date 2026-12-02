---
aliases: ["Probability pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C118]] formatTravelsWithValue -->

# Spec: Probability pack

Serves [[B15]] leanCore. This spec defines the computation, visuals, and statistical choices for the Probability pack's three nodes: **Probability Between**, **A/B Test**, and **Bootstrap**.

- **Files:** The pack is registered in `packs/probability.ts` (disabled by default, group Analysis). Node classes live in `nodes/probability.ts`, Rust bodies in `crates/solenoid-core/src/nodes/probability.rs` ([[node-bodies]]), React cards in `components/ProbabilityBetweenNode.tsx`, `AbTestNode.tsx`, and `BootstrapNode.tsx`, the shared plot strip in `components/probabilityPlot.tsx`, and the example seed in `seedGraphs/packs/pack-probability.json`.

## The pictures

- Each card renders a plot strip from points precomputed by its Rust body (`plotX`/`plotY`, or `plotA`/`plotB`); components never compute curves themselves ([[components#The rules]]).
- Active probability regions use the card's accent color (a translucent wash under continuous curves, or solid bars for discrete columns), while the rest of the distribution stays neutral.
- Strips omit axes, ticks, and captions because the exact values already appear in the input and output rows above and below.
- The A/B Test strip places bare `"A"` and `"B"` labels at the two peaks so the two curves can be told apart.

## Percents

- Probability Between's output and all four A/B Test outputs attach a `percent` display format via `annotationFor`, which propagates downstream with the value ([[C118]] formatTravelsWithValue).
- The underlying numeric values stay fractions (for example, `0.9245`, not `92.45`), including relative lift; a docked Format Controller overrides the percent format like any other format.
- Bootstrap outputs inherit the input list's units and attach no custom format.

## Probability Between

The Probability Between node computes the probability that a random draw from a chosen distribution falls between `Low` and `High`.

- **Families (`op`):** Supported families are Normal, Student's t, Chi-squared, F, Beta, Gamma, Lognormal, Weibull, Exponential, Binomial, Poisson, Hypergeometric, and Negative Binomial, sharing parameter sockets, labels, and defaults with the Distributions node's `DIST_SPECS`. Standard Normal, φ, and Gauss are omitted because `Normal(0, 1)` already covers Standard Normal and the other two are special forms rather than separate families.
- **Calculation:**
  - For continuous families, the node returns `CDF(High) − CDF(Low)`.
  - For discrete families, the node returns the probability of the integers in `[ceil(Low), floor(High)]` inclusive, or `0` if none lie in that interval.
  - Both paths call the Distributions node's `dists::compute` CDF kernels so the two nodes never diverge.
- **Empty and reversed bounds:**
  - Leaving `Low` empty represents `−∞` (`[−∞]`) and leaving `High` empty represents `+∞` (`[∞]`), shown as Behavior placeholders.
  - Reversed bounds still compute the probability over the interval between them, and dragging one handle past the other swaps the two fields on release so `Low ≤ High`.
- **Errors:**
  - Out-of-domain parameters return `#DOMAIN!`, matching Distributions.
  - A wired blank parameter or a bound wired to a blank returns blank: a wired blank means a missing value, whereas only an empty field means an unbounded end.
- **Plot and interactive drag:**
  - The plot spans the 0.1% to 99.9% quantiles, extending to a nearby finite support boundary (all integers when they fit as discrete bars; otherwise within 25% of the plotted width) so boundaries like Binomial `0`/`n` and Chi-squared `0` stay reachable.
  - Continuous families draw as curves; discrete families draw as bars, switching to an evenly sampled curve above 161 integers.
  - Slight end padding keeps boundary handles fully visible, and drags clamp to the plotted range.
  - Pressing anywhere in the strip grabs the nearer unwired handle, snapping to integers for discrete families or to roughly 1/200 of the plotted width for continuous ones.
  - On bar plots, each handle aligns to the outer edge of the last included bar so inclusion is visually unambiguous.
  - The output recomputes at most once per animation frame during a drag. Right-clicking a handle clears that bound, while wired handles draw faded and cannot be dragged.
- **Switching families:** Changing the distribution drops cables on departing parameter sockets first ([[input-cable-pruning]]) and resets both handles to the new family's default range (for example, `−1` to `1` for Normal, ~68%).

## A/B Test

The A/B Test node compares two variants from visitor and conversion counts, outputting four values: `B beats A` (`P(rate_B > rate_A)`), `Lift` (median of `(rate_B / rate_A) − 1`), and `Lift low` / `Lift high` (the 2.5% and 97.5% lift quantiles, forming a 95% credible interval).

- **Model:**
  - Each variant uses a `Beta(1 + conversions, 1 + visitors − conversions)` posterior (a flat uniform prior) so users do not have to configure priors.
  - This complements the frequentist `Two-proportion z` op on Hypothesis Test by directly answering probability of superiority and relative lift rather than a p-value.
- **Numerical integration:**
  - A/B Test uses deterministic integration instead of Monte Carlo so results are exact to displayed precision and identical across runs.
  - Each posterior is tabulated on 4,001 points across `mean ± 12` standard deviations, with its CDF built by the trapezoid rule and normalized to `1`.
  - `P(B ≤ t·A)` is evaluated by Simpson's rule over whichever posterior is narrower at scale `t`, interpolating the other's CDF table so sharp peaks stay resolved.
  - `B beats A` is `1 − P(B ≤ A)`, and lift quantiles are found by bisecting `t` in log space.
  - `B beats A` matches Evan Miller's closed form to `10⁻⁵` (verified by five Rust tests), and lift quantiles match Monte Carlo simulations within sampling noise.
- **Inputs and errors:**
  - Empty counts default to `0` (leaving that variant at the flat prior); wired blank counts blank all four outputs.
  - Negative counts return `#DOMAIN!`, and conversions exceeding visitors return `#VALUE!` naming the variant. Either error propagates to all four outputs and clears the plot.
- **Plot:** The strip draws both posteriors across the union of `mean ± 5` standard deviations (A in neutral, B in accent).

## Bootstrap

The Bootstrap node estimates sampling uncertainty for a list statistic, outputting `Estimate` (labeled with `op`), `Low` (2.5% quantile), and `High` (97.5% quantile). Supported ops are `Mean`, `Median`, and `Std dev` (sample standard deviation with denominator `n − 1`).

- **Method:** Each resample draws `n` values with replacement from the input list, and the 95% interval is the plain percentile interval computed with `PERCENTILE.INC` interpolation (chosen over bias-corrected variants so bounds can be verified visually against the histogram).
- **Seed:**
  - When empty (`[from values]`), the seed is a deterministic FNV-1a hash of the input numbers' bit patterns in order, giving reproducible results across machines while keeping different lists statistically independent.
  - A typed integer selects that specific seed (like R's `set.seed`), and a wired Slider scrubs through seeds to visualize resampling noise.
  - Random reseeding per pass was rejected because a jittering interval for unchanged data looks like changing data.
- **Resample count:** Bootstrap runs 10,000 resamples by default, scaling down on long lists to stay near `2 × 10⁷` total draws with a floor of 200 (full 10,000 up to 20,000 items; floor of 200 above 100,000 items, where intervals are already tight).
- **Inputs and errors:**
  - Blanks are skipped and booleans count as `1` or `0`, matching standard aggregates.
  - Text returns `#TYPE!` ([[D109]] aggregatesRefuseText), and date lists return `#TYPE!` naming dates ([[D114]] dateIsAKind).
  - An empty list blanks all three outputs, and a single value returns `#DIV/0!`.
- **Plot:** The strip draws a histogram of the resampled statistics with bars inside `[Low, High]` in accent, outer bars in neutral, and a dashed line at `Estimate`. When a discrete-valued statistic (such as the mean of integers, stepping by `1/n`) has at most 60 distinct steps, the histogram uses one bar per step to avoid empty aliasing gaps; otherwise it uses 30 equal-width bins.

## What would reopen this

Requests for a configurable A/B Test prior, a confidence level other than 95%, or extra Bootstrap statistics (such as correlation, custom percentiles, or user LAMBDAs) would each add controls omitted to keep these cards approachable without a statistics background.
