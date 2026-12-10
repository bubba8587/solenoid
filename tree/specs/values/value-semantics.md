---
aliases: ["Value semantics"]
tags: [spec, values]
---
<!-- [[C24]] arraySemantics, [[D114]] dateIsAKind, [[D115]] datesArePoints, [[D86]] blankRoles, [[C45]] excelComparisons, [[B16]] oneFormulaSurface, [[C22]] rowFormulaRefs, [[C139]] mathlibLaws -->

# Spec: Value semantics

Serves [[C24]] arraySemantics (the value model), [[D86]] blankRoles, [[C45]] excelComparisons (comparisons versus identity, list versus relational), and [[B16]] oneFormulaSurface.

This spec defines the meaning, origin, propagation rules, and display behavior of every special kind in Solenoid's value model. Error-handling mechanics (the error guard, per-cell contract, and bounded scan) live in [[error-values]]. Every rule here is built; a rule that is decided but not yet built gets a `[decided <date>]` tag here and an item in the backlog.

## The kinds

| Kind | Meaning | Behavior |
|---|---|---|
| value | a real number, string, date, logical, or complex | the normal case |
| `null` | **missing**: no value is present | valid data, not a failure |
| `SolError` | **failure**: a computation could not produce a result (a tagged code, one of 18, including `#OVERFLOW!` and the internal `#ERROR!` catch-all) | propagates loudly until caught |
| `NaN` | **a leaked undefined number**: neither an error nor missing | numeric residue that computations must not produce (`guard_finite`) |
| `Infinity` | **a definable infinity**: declared explicitly (the Constant node) or derived from an infinite input | a first-class value |

A **complex** value is represented as the tagged object `{ __cx: true, re, im }` (`cxValue.ts`) rather than a bare `[re, im]` array. Because no scalar uses an array representation, `Array.isArray` always indicates a 1-D list—or a matrix when its elements are arrays (rank 2 is supported per [[C15]] matricesInFormulas)—and `isCx` (`cxValue.ts`) is the single test for complex numbers.

**A list or a matrix holds one kind.** Numbers, text, logicals, dates and complex numbers never share a list or a table; blanks and errors stand beside any of them, as every socket type is one family's ([[socket-lattice#Requirements]], the family × rank grid). Records of several kinds belong in a Frame, whose columns each keep one type (Frame from Lists makes each list a column), or a Cube. A function or card whose answer would mix kinds answers `#TYPE!` instead, naming two of them (`one_kind` in `date_values::call`, the one path every formula call, card body and direct engine call takes), so `IFERROR(x / y, "n/a")` over a list, `IF(flags, xs)` without an else, `HSTACK(names, amounts)` or an EXPAND padding numbers with text refuses rather than hand on a mixed value. Dates were the first case of this rule ([[C137]] datesNeverSerials).

### The value grammar

**MUST:** Every runtime value has one of four shapes:

- A primitive scalar holds a single JavaScript primitive value.
- A tagged scalar represents a single value requiring multiple JavaScript fields via a tagged object: `SolError` (`{__solError…}`), `UnitCell`, or complex (`{__cx, re, im}`).
- A 1-D `Array` holds a list of cells.
- A 2-D `Array` of row `Array`s holds a matrix.

```mermaid
flowchart TD
    v["a runtime value"] --> a{"an Array?"}
    a -->|no| t{"a tagged object?"}
    t -->|"SolError, UnitCell,<br>complex"| ts["a tagged scalar"]
    t -->|no| ps["a primitive scalar"]
    a -->|yes| r{"are its items<br>Arrays?"}
    r -->|no| l["a 1-D list"]
    r -->|"yes: rows"| d{"are the rows' items<br>Arrays?"}
    d -->|no| m["a matrix"]
    d -->|yes| sh["not a value:<br>#SHAPE!"]
```

- Because no scalar is a bare array, checking `Array.isArray` at two depths completely determines value rank without per-consumer shape heuristics.
- Values nested to depth 3 or more are invalid and produce `#SHAPE!` at any surface that encounters them; deeper nesting belongs in a Cube container rather than a raw array value.
- Representing complex numbers as `[re, im]` tuples previously forced four workarounds across the codebase (a custom broadcaster in complex.ts, special cases in `coerceInputs`, array canonicalization in `set_key`, and `ArrayChip.is2D`, where complex lists rendered as two-column tables). Maintaining a single grammar allows [[C15]] matricesInFormulas to support matrices without branded wrapper types.

Tests:

- `broadcastRules.test.ts` verifies that a value nested deeper than a matrix returns `#SHAPE!` in a formula.
- `complexInvariants.test.ts` verifies tagged complex values across the IM functions using algebraic identities (inverses, Euler's identity, sin² + cos² = 1) without requiring an external oracle.

Three core distinctions govern how special kinds interact:

- **Null versus error:** A blank cell represents missing data, whereas an error represents a failed computation. Aggregators skip `null` and propagate errors, Filter drops rows with a `null` predicate, Fill and Coalesce recover `null`, and IFERROR and IFNA recover errors. Detection and recovery form a 2 × 2 matrix: ISNULL, ISERROR, and ISNA detect, while Fill, Coalesce, IFERROR, and IFNA recover.
- **NaN versus `#N/A`:** Despite similar spellings, these are unrelated. `#N/A` is a tagged error ("no result exists") produced by XLOOKUP misses, the NA node, and unmatched IFS or SWITCH expressions, and caught by IFNA. `NaN` is IEEE floating-point residue with no error status: IFNA ignores it, and it renders as `NaN` on a muted chip rather than "N/A".
- **Infinity versus overflow:** `10^400` represents a finite number too large for IEEE floats and produces `#OVERFLOW!` rather than `Infinity`. `Infinity` arises only from explicit infinite inputs.

## Where each kind comes from

- **Errors (`SolError`):** Nodes mint specific error codes at the point of failure: `#DIV/0!` on division by zero, `#DOMAIN!` on domain failures in sqrt, log, or pow, `#N/A` on lookup or branch misses, `#SHAPE!` on coercion failures and per-row computed-column shape errors (such as a list-shaped cell result or an `@`-read of a mis-sized list, intentionally failing loudly when a bare column name appears in scalar position per [[C22]] rowFormulaRefs), `#CIRC!` on engine loop seeding, and `#OVERFLOW!` on representation overflow. A raw NaN is never used as a failure signal.
- **Fill's default pad:** An unwired pad input on the Fill node defaults to `null` (first-class missing) rather than the `#N/A` that Excel's EXPAND uses for an omitted `pad_with`; wiring the NA node into Fill reproduces Excel's behavior (`fill` in the core's `nodes/list.rs`).
- **The non-finite guard (`guard_finite`, `value_kinds.rs`):** Every numeric operation runs through `guard_finite`:
  - Any `NaN` result becomes `#DOMAIN!` (covering indeterminate forms such as `(-8)^(1/3)`, `∞−∞`, `∞/∞`, `0×∞`, and operations given a NaN input).
  - Any `±Infinity` result from all-finite inputs becomes `#OVERFLOW!`.
  - Any `±Infinity` result when at least one input was already infinite passes through unchanged because the infinity is definable.

  ```mermaid
  flowchart LR
      op["a numeric op's result"] --> n{"NaN?"}
      n -->|yes| dom["#DOMAIN!"]
      n -->|no| inf{"±Infinity?"}
      inf -->|"from all-finite inputs"| ov["#OVERFLOW!"]
      inf -->|"from an infinite input"| pass["passes: definable"]
      inf -->|no| ok["the number"]
  ```

  Because `guard_finite` blocks computations from emitting `NaN`, the only remaining `NaN` sources are data entry (dirty imported data or unparseable text in typed cells, list items, or list fields parsed via `coerceFrameCell`, [[C58]] tableInputRawText) and one bug class: a `UnitCell` escaping the unit-blind boundary into `coerceNumber` (which `strip_unit_cells` guards against).

```mermaid
flowchart LR
    t["typed text its type can't read<br>(any typed cell, list item or field,<br>through coerceFrameCell)"] --> nan["a NaN cell"]
    d["dirty imported data"] --> nan
    bug["a UnitCell past the unit-blind<br>boundary (a bug: strip_unit_cells<br>exists to stop it)"] --> nan
    nan --> show["shows NaN on a muted chip:<br>not an error, not #N/A, not blank;<br>ISERROR is FALSE, IFNA passes it"]
    nan -->|"enters a numeric op"| dom["#DOMAIN! (guard_finite)"]
    op["a computation's own result"] -.->|"never NaN: a NaN result<br>is #DOMAIN!"| dom
```

- **Missing values (`null`):** `null` enters from missing data (blank cells and CSV holes), padding in ragged lists, empty aggregations (such as `AVG([])`), and Kleene logic operations whose truth value cannot be determined.

## Propagation, by context

Propagation depends on the computational context rather than the function name:

| Context | An error | A `null` | Where |
|---|---|---|---|
| **Element-wise numeric** (operators, mapped functions) | propagates unchanged per cell, first in argument order | propagates (`null + 5` is `null`: the SQL model, not Excel's blank-as-0) | `map_cells` and `broadcast_call` (`eval.rs`) for formulas; `broadcast_err` (`nodes/kit.rs`) for cards |
| **Element-wise logical** (Comparison, BooleanOp, NOT; IF and its kin propagate errors only from their test and chosen branch, [[D122]] branchCardsSeeTheirTest) | propagates unchanged | follows Kleene logic: `FALSE AND null` is FALSE, `TRUE AND null` is null, `TRUE OR null` is TRUE, `FALSE OR null` is null; a test involving a blank evaluates to unknown rather than FALSE ([[C24]] arraySemantics) | `broadcast_el` and the Kleene tables (`nodes/logic.rs`) |
| **Reduction or aggregate** (SUM, AVG, formula AND and OR, the Aggregate node) | propagates; first error wins | skipped (matching Excel range behavior and SQL aggregates) | `for_aggregate`, `prep_range_args` |
| **Paired, index-aligned** (SUMPRODUCT, CORREL, SUMIF…) | propagates | a `null` in any range drops that entire row pairwise; ragged ranges truncate to the shortest length (equivalent to pad-then-drop) | `prep: paired` |
| **Positional lookups** (XLOOKUP, XMATCH, INDEX) | propagates | nulls remain in place so indices never shift | `prep: positional` |
| **The COUNT family** | classified rather than propagated (COUNT skips errors, COUNTA counts them) | COUNTBLANK counts nulls | `prep: raw` |
| **A ragged element-wise zip** | — | pads shorter inputs to the longest length with `null` | every broadcaster |
| **Computed column, per row** | a row-bound error cell (a λ parameter or `@`-read) fails only that row; an error inside a whole-column binding flows into the formula under the aggregate's own rule | flows into the formula (ISBLANK sees it); an `undefined` result is treated as blank | the core's `tag_computed_cell` (`excel_formula.rs`) ([[C22]] rowFormulaRefs, [[C54]] noPerCellFormulas) |

```mermaid
mindmap
  root(("a blank inside<br>a computation"))
    ["element-wise math:<br>propagates, null + 5 is null"]
    ["element-wise logic: Kleene,<br>FALSE AND null is FALSE"]
    ["a reduction (SUM, AVERAGE,<br>formula AND): skipped"]
    ["a paired range (SUMPRODUCT,<br>CORREL): the whole row drops"]
    ["a positional lookup (XLOOKUP,<br>INDEX): stays in place"]
    ["the COUNT family:<br>counted or not, by name"]
    ["a computed column row:<br>flows in, ISBLANK sees it"]
```

- **Sanctioned divergence ([[C24]] arraySemantics):** The formula `AND(x)` is a reduction and skips `null` as Excel does, whereas the BooleanOp node is element-wise and uses Kleene logic. Both behaviors are intentional for their respective contexts; any other disagreement between a node and a formula is a bug.
- **Kleene logic rationale:** Treating `null` as "either TRUE or FALSE, unknown which", a Kleene operation returns a concrete truth value only when every possible assignment to the unknown inputs yields that same value, and returns `null` otherwise (so `FALSE AND null` is FALSE, while `TRUE AND null` is `null`). Filling in a missing input later can never contradict an earlier Kleene result, and in order theory this is the most-defined monotone extension of two-valued logic (with unknown ordered below TRUE and FALSE). Any modification to the Kleene tables must preserve this property.
- **Boolean and numeric inputs to Kleene logic:** The Kleene operators accept both native booleans delivered by the input boundary and `0`/`1` values arriving over number cables (`AND(FALSE, TRUE)` evaluates to FALSE and `NOT(FALSE)` evaluates to TRUE in either case), while a wired blank always evaluates as unknown.

Tests:

- `valueKinds.test.ts` verifies that Aggregate list preparation skips `null` and propagates the first error.
- `broadcastContract.test.ts` verifies that element-wise calls, unary minus, and percent propagate errors and `null` per cell.
- `wiredNull.test.ts` ("Kleene logic through the real coercion wrapper") verifies AND and NOT across the input boundary for both number and boolean cables, with wired blanks treated as unknown.

**Scalar operators:** The operator table (`apply_op`: errors first, then `null` propagation, the logical bridge, case-insensitive `=`, and code-unit ordering with `#TYPE!` across mismatched types) and blank arguments (defaulting to `null` unless `ARG_ROLES` specifies another role per [[input-roles]], so `IF(x,,y)` returns `null` rather than 0) are specified in [[formula-language]].

## Reading an input

While the propagation table above governs how missing values behave inside computations, every node must also distinguish a wired blank from a typed card literal when reading inputs. Every new node must follow the rules in this section.

Values can also enter a computation through references resolved against a computed column's row rather than through a socket ([[C22]] rowFormulaRefs). Resolution order and miss handling live in [[computed-columns]]; any new computed-column surface must supply the core's `sideValue` hook and return an explicit miss value (as Frame Input does with `#REF!`), because the core supplies no default.

### The one rule

Most node inputs combine a socket with an inline literal field on the card. Nodes must read them with `readInput` (`nodes/shared.ts`) in TypeScript or `Call::read_input` (`nodes/mod.rs`) in Rust:

```ts
const n = readInput(inputs.count, this.literals.count ?? 1);
```

- When the slot is **unwired** (arriving as `undefined`), `readInput` returns the card's typed literal.
- When the slot is **wired**, the cabled value always wins—**even when it is `null`** (arriving as `[null]`)—so the card's typed literal never replaces a wired blank. How the node handles that blank depends on the input's role ([[input-roles]]).
- When an input distinguishes an omitted value from a wired blank, the caller omits the default argument so `readInput` returns `undefined` for an unwired slot and `null` for a blank cable.
- Both halves of the rule are equally important: propagating a blank on an unwired slot breaks card defaults just as swallowing a wired blank breaks propagation, so tests always pair wired blanks alongside unwired literals.

```mermaid
flowchart TD
    slot["an input slot"] --> w{"wired?"}
    w -->|no| lit["the typed literal<br>on the card"]
    w -->|yes| cable["the cable's value,<br>even a blank"]
    cable --> b{"a blank?"}
    b -->|no| val["the value"]
    b -->|yes| role{"the input's role"}
    role -->|data| stay["stays blank"]
    role -->|"a setting"| def["its default"]
    role -->|"a pick"| drop["dropped"]
    role -->|"required,<br>no default"| syn["#SYNTAX!"]
```

- **Avoid `inputs.x?.[0] ?? this.literals.x`:** The `??` operator cannot distinguish an unwired slot from a cable carrying `null`, silently substituting the card's local literal for the graph's blank result and producing an untraceable wrong number. Solenoid follows its own blank-propagation model here rather than Excel's omitted-argument defaults.
- **Wildcard slot literals:** Slots typed `any`, `anycombo`, `anydata`, or `trueany` are element-agnostic, so their typed text (`stringLiterals`) is parsed strictly according to their selected kind button (`literalKinds`, defaulting to Number) rather than guessed from the text ([[inline-literal-maps#Wildcard slots]]). Only cards registered in the core's field table expose this literal field ([[inline-literal-maps#One field per input]]): value selectors (IF, IFS, SWITCH, CHOOSE) and value-taking builders (Build Cube, Cube Columns, Script, XMATCH, Set Cell). Wildcard sinks and relays (Display, Cast, Report) remain wire-only. Wired cables always win; when unwired, the core reads the slot via `Call::unwired`.

Tests:

- `readInputSweep.test.ts` enforces a zero floor across `src/graph/nodes/` and new-node templates, failing on any `?? literal` or `|| literal` read of a wired input regardless of whitespace or line breaks (ignoring comments while ensuring trailing comments cannot hide live reads).
- `broadcastContract.test.ts` verifies `readInput` for unwired slots, wired `0`, and wired `null`.
- `wiredNull.test.ts` verifies each input role in wired-blank versus unwired-literal pairs ([[input-roles]]).

### What the node does with a blank

Once a wired blank has been read correctly, the input's role determines the node's response: data inputs remain blank, setting inputs use their default, pick inputs are dropped, and required inputs with no default return `#SYNTAX!` ([[D86]] blankRoles). The complete role definitions, shared declaration (`ARG_ROLES`, `readRole`), per-kind behavior, check placement, and new-node checklist live in [[input-roles]].

## Comparing, keying and storing a value

Node bodies must never build private value-conversion logic for comparisons, keys, or Frame cells. Each operation has one canonical path so adding a new value kind (most recently dates, [[D114]] dateIsAKind) requires updating only that path. Local converters with catch-all arms cause silent drift—such as dates falling back to display text and comparing lexicographically, or collapsing onto a shared key. `crates/solenoid-core/tests/value_paths.rs` enforces these boundaries automatically.

| Job | Canonical path |
|---|---|
| Inspecting which kinds a value contains (single kind, mixed, or dates beside other kinds) | `value_kinds::Census`, accessed via `date_values::census` (cached for long lists) |
| Converting a loose value to a Frame cell | `FrameCell::of_scalar`: stores dates as their day number matching Date columns; rejects lists, LAMBDAs, and complex numbers |
| Converting a wired value to a filter test value | `frame_verbs::filter_cell` (uses `of_scalar` and represents errors by code) |
| Serializing a value to text for text-based plans (lookups, finds, list tests) | `frame_verbs::plan_text`: emits dates as exact day numbers that Date columns parse back losslessly |
| Strict equality (`===`) for matches, SWITCH cases, and membership | `excel_functions::strict_equals`: a date matches only the same date, never its raw serial |
| Building keys for sets, tallies, indices, and lookups | `fns_matrix::set_key`, `fns_lists` `key_of`, `ExactKey`, and `shapers` `KeyPart`: each includes a dedicated Date key variant so dates never collide with serials |
| Extracting a date input's day number | `kit::day` (dates only), `kit::cell_day` (a date or a Date column's packed number), and `dayOf` (`dateValue.ts`) in TypeScript |
| Guarding combined inputs against mixed dates | `Call::mixes_dates` across inputs or `date_values::refuse_mixed` on the result |

Display formatting (`value_text`, `formatDateSerial`) is reserved strictly for UI presentation and text-function arguments, never for values that will subsequently be compared.

Only four sites may define a dedicated value-to-cell `match` alongside `FrameCell::of_scalar`, each because its cell rules genuinely differ:

- Computed-cell tagging in `frame.rs` assigns distinct errors for NaN, formats, and list results.
- Binary list transport in `nodes/columnar.rs` preserves date tags along the JSON path.
- Frame function argument handling in `frame_fns.rs` rejects dates until their target column is typed.
- Cast to Logical in `nodes/text.rs` implements logical parsing directly.

Only one site (`nodes/list.rs`) converts display text into a cell used for subsequent comparisons, and no site may maintain a local copy of `strict_equals`.

Tests: `value_paths.rs` (solenoid-core) scans the core's source and fails if any local `===` copy, extra value-to-cell `match`, or display-text comparison cell appears outside the listed exceptions.

## Points and differences

Two value kinds represent positions rather than amounts: **dates** ([[D115]] datesArePoints) and **temperature readings** on offset scales (`°C` and `°F`, [[C25]] firstClassUnits). Each **point kind** pairs with a **difference kind**—days for dates, and kelvin (or Δ°C, Δ°F) deltas for temperature readings. Both obey the same affine arithmetic rules:

- Subtracting a point from a point produces a difference.
- Adding or subtracting a difference to or from a point produces a point.
- Adding or subtracting two differences, or scaling a difference by a plain number, produces a difference.
- All other operations on points—adding two points, scaling a point, negating a point, or raising a point to a power—are disallowed.

Differences behave like ordinary numeric amounts across the entire value model, whereas points have an arbitrary zero (30-Dec-1899 for dates, the freezing point of water for Celsius) so any expression whose result would shift when zero moves is meaningless.

**Point weight** classifies expressions over points by summing the coefficients on point terms: a point has weight 1, a difference or plain number has weight 0, `a + b` has weight 2, `(a + b) / 2` and `a + (b - a) / 2` have weight 1, and `b - a` has weight 0:

- An expression with weight 1 produces a point (an **affine combination**, such as a midpoint or weighted average).
- An expression with weight 0 produces a difference.
- Any expression with another weight is meaningless and fails with `#POINT!` for both dates and temperature readings ([[E20]] pointError).

Because expressions of weight 1 and weight 0 are invariant under shifting the scale's origin, functions follow the same rule: averages, minimums, maximums, and medians of points return points, spreads return differences, and sums of two or more points fail.

```mermaid
flowchart LR
    e["an expression over points"] --> w{"its point weight"}
    w -->|1| p["a point:<br>a date, a reading"]
    w -->|0| d["a difference:<br>days, a delta"]
    w -->|"anything else"| r["refused:<br>#POINT! for both"]
```

- **Implementation:** Temperature readings classify entire formulas statically by weight (`affine_weight`, [[unit-flow#Expression]]), allowing `(a + b) / 2` over readings to return a reading. Dates check individual operators first (`date_op`, [[date-values#Arithmetic]]) and retry rejected formulas via point weights ([[E19]] datesWeighAsPoints, `by_point_weight`)—first across the whole formula, then across each rejected subexpression—so `(d1 + d2) / 2` produces a date and `YEAR((d1 + d2) / 2)` returns its year. Both point kinds therefore behave identically.
- **Mathematical correspondence ([[C139]] mathlibLaws, [[engineering#Laws come from mathlib, by name]]):** A point kind paired with its difference kind forms a *torsor* (the class AddTorsor in `Mathlib/Algebra/Torsor/Defs.lean`, or an affine space when differences are scalable). Weight-1 expressions are *affine combinations* (`Finset.affineCombination`) and weight-0 expressions are *weighted differences* (`Finset.weightedVSub`), both in `Mathlib/LinearAlgebra/AffineSpace/Combination.lean`, backed by origin-invariance theorems `Finset.weightedVSubOfPoint_vadd_eq_of_sum_eq_one` and `Finset.weightedVSubOfPoint_eq_of_sum_eq_zero`. These formal terms stay out of user-facing UI copy.

## Boundaries and bridges

- **Logical and number bridge (arrival coercion, `boundary.rs`):** A logical value corresponds to `0` or `1` ([[C133]] logicalIsZeroOrOne): FALSE acts as `0` and TRUE acts as `1` in arithmetic, comparisons, and aggregates, while its display format (TRUE/FALSE, 1/0, Yes/No, or check marks) affects presentation only. When a number arrives at a logical socket, `0` converts to FALSE, any other non-NaN number converts to TRUE, and **`NaN` converts to `null`** (unknown truth value, matching R and pandas and consistent with `coerceLogical`).
- **Text parsed as a number (`decimalFromText`, `valueKinds.ts`):** Every subsystem that parses numbers from text—`coerceNumber`, `coerceLogical`, Frame type inference, filter and lookup verbs, criteria functions, VALUE, NUMBERVALUE, and the table popup—delegates to `decimalFromText`, which calls the Rust core's `decimal_from_text` (`crates/solenoid-core/src/value_kinds.rs`). It accepts trimmed plain decimal or scientific notation as well as comma-grouped thousands (`1,234.5`). Radix prefixes (`0x`, `0b`, `0o`), `Infinity`, and all other strings return `NaN` (so `0x1F` remains text, matching Excel). Only US formatting is accepted ([[C58]] tableInputRawText), so European formats like `3,5` or `1.234,5` are not parsed as numbers; VALUE and Cast to Number treat commas anywhere before the decimal point as grouping separators ([[excel-divergences]]).
- **Text on a number port (arrival coercion, `boundary.rs` `family_cell`):** Only a wildcard cable can deliver text or a complex value to a number-family input. Arrival coercion rejects it with `#TYPE!` (per cell on list or matrix ports, or across the whole node on scalar ports) rather than parsing text into a number ([[B17]] typedValueModel).
- **Unit-blind boundary and wired null handling:** Arrival coercion and `readInput` rules are defined in [[compute-pass]] ("Arrival coercion") and [[unit-flow]].
- **IPC and Frame boundary:** Non-finite numbers and per-cell errors cross the IPC boundary as tagged sentinels, and Frame aggregates apply the scalar non-finite guard ([[frame-model#The frame store]]).
- **List ops versus relational verbs ([[C45]] excelComparisons):** List UNIQUE never deduplicates error cells because each error represents an independent failure, whereas Frame Distinct deduplicates errors by error code (SQL value identity). Both List Sort and Frame Sort place `null` and error cells last in both sort directions while preserving stability.

Tests:

- `valueKinds.test.ts` verifies the logical ↔ number bridge and `coerceLogical` (booleans, case-insensitive trimmed TRUE/FALSE text, numbers and numeric text via the bridge, and other text returning NaN, which computations turn into `#TYPE!` naming the offending value).
- `coerceInputs.test.ts` and `coreBoundary.test.ts` verify frozen boundary results for text arriving on a number port.

## Display

- **`null`:** A scalar `null` displays as a muted em dash, while a `null` cell inside a list or Frame displays as muted `null`.
- **`SolError`:** An error displays as a red badge showing its error code; all 18 codes are defined in `errorValue.ts`, and `#OVERFLOW!` is included in the error showcase seed.
- **`NaN`:** A leaked `NaN` displays as the literal `NaN` with a muted background tint (distinct from error red and category chips) and a fixed structural tooltip, never as "N/A".
- **`Infinity`:** Positive and negative infinity display as `∞` and `-∞` in `formatScalar` and list previews (`format.ts`).

Tests: `format.test.ts` ("formatScalar") verifies that `NaN` displays as `NaN` and `±Infinity` displays as `∞` and `-∞`.

## Open divergence

When a mode selector receives a wired blank, `text.ts` and `date.ts` fall back to the typed literal, whereas the propagation table above specifies propagating the blank. Which behavior should apply remains open.
