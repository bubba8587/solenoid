# Bundle 12 — Value-model extensions: As-Of time, uncertain values, money mode

**Source:** scope-features #22 (IN, build now), #21 (IN, very late), #43 (IN, defer).

---

## #22: As-Of Join and As-Of Lookup (SHIPPED 2026-07-03)

Join's `how` takes `asof` with a direction and a tolerance, and XLOOKUP over a table has the approximate matches. Live
truth: `tree/specs/computation/frame-verbs.md`, `docs/node-coverage.md`, `crates/solenoid-core/src/frame_verbs.rs`.

## #21 — Uncertain values: numbers with error bars that propagate (IN — VERY LATE)

**NEEDS AUTHOR INPUT before build:** pick `10 ± 2` (symmetric error bar) vs. `between 8
and 12` (interval) as the v1 scalar kind.

**Precedent now exists (not a substitute for the app-wide call):** Monte Carlo's
composite-scoped `UncertainNumber` (mean ± sd, `valueKinds.ts`, shipped 2026-07-12) is a
concrete tagged-shape implementation of exactly this kind — scoped to composite run modes,
not threaded through app-wide arithmetic. The eventual app-wide representation call can
build on it.

**Value-kind pattern to mirror — the core's `value_kinds.rs` (the editor's `valueKinds.ts`
keeps the types):** every existing extra kind (null/logical/error) is a plain runtime value
acting as its own tag, not a wrapper object: `Missing = null`, logical = raw `boolean`,
error = `SolError`. Cross-kind coercion lives in dedicated functions (`number_to_logical`,
`coerce_logical`), Kleene 3-valued logic (`kleene_and`, `kleene_or`), and one central
chokepoint `for_aggregate` every reducer routes through. **An "uncertain number" kind can't literally be `null`/`boolean`**
— it needs a distinct tagged shape, e.g. `{value: number; error: number}`, with an
`isUncertain(v): v is UncertainNumber` predicate, coercion helpers, and — critically —
its own propagation rule added to `for_aggregate` and every element-wise
arithmetic op, mirroring exactly how `SolError` propagates and `Missing` gets skipped.

**Authoring surface — a number Value Input:** `ValueInputNode` (`src/graph/nodes/control.ts`),
`op: "number"`. The typed text (`value: string`) is the one stored field and the output socket
is `"value"`. **This is where the `±` field gets added** (e.g. an `errorValue` field shown only
in Number mode, switching the output to emit an `UncertainNumber` when nonzero).

**Build (once representation chosen):**
1. Add the `UncertainNumber` tagged shape + predicate to `valueKinds.ts`, following the
   exact pattern above.
2. Wire propagation into `for_aggregate` and the four arithmetic ops (sums add
   uncertainties, products compound — real error-propagation math).
3. Display: render the `±` like a unit suffix (reuse `ValueDisplay`'s formatting stack,
   detailed in bundle 13).
4. Add the `±` field to the number Value Input (`ValueInputNode`, `control.ts`).
5. Wire as bundle 09's Monte Carlo distribution-input — an uncertain input is exactly
   what a Monte Carlo run samples; this is the connective tissue between the two bundles.

## #43 — Money mode: exact decimal arithmetic (IN — DEFER, sequence very late)

**NEEDS AUTHOR INPUT / scope check:** per-document mode, or per-unit (anything tagged
`$`)?

**What to reuse:** ROUND, ROUNDUP and ROUNDDOWN are one card with an op (`round_n`, `crates/solenoid-core/src/nodes/scalar.rs`),
rounding halves away from zero as Excel does. A rounding policy extends that set with half-even instead of adding a
second mechanism.

**Build (once scope confirmed):**
1. A decimal number in the core (`V` holds 64-bit floats today) with its arithmetic, which is the real cost: every
   element-wise op, aggregate and table verb has to take it.
2. How a decimal column crosses to the canvas and into a save without becoming a float on the way.
3. The rounding-policy setting above.
4. Scope honestly: money first, not general arbitrary-precision arithmetic.

## Exit criteria

As-Of has shipped. Uncertain values and money mode each wait on one answer from the author before any code: how an
uncertain value is written, and whether money mode is per document or per unit.
