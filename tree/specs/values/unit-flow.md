---
aliases: ["Unit flow"]
tags: [spec, values]
---
<!-- [[C25]] firstClassUnits, [[C118]] formatTravelsWithValue, [[E20]] pointError, [[C139]] mathlibLaws -->

# Spec: Unit flow

Serves [[C25]] firstClassUnits and [[C118]] formatTravelsWithValue. This spec defines how physical and currency units travel on values, how the dimensional algebra evaluates operations and formulas, and how display format annotations propagate across the graph.

Unit handling has two separate layers. **The unit is a property of the value**: it travels as data attached to the value itself. **The number format** (style, precision, negatives, and K/M/B scale) is a separate display annotation that a Format Controller locks onto its segment and sends downstream. No graph walk is needed to propagate units; instead, the core's annotation walk (`annotate.rs`, exposed through `makeAnnotationResolver`, memoized and cycle-guarded) resolves formats both forward and backward.

```mermaid
flowchart LR
    subgraph unit["The unit: data on the value"]
        fc["a Format Controller (FC), Convert,<br>a column unit, a computed column,<br>Table Input"] -->|"sets it"| cell["the value: a UnitCell,<br>base SI plus a display id"]
        cell -->|"rides through every card;<br>the algebra works it out again"| down["every value downstream"]
    end
    subgraph fmt["The format: a display annotation"]
        fc2["an FC locks a style, precision,<br>negatives, K/M/B (thousands,<br>millions, billions)"] -->|"the resolver reads it,<br>forward and back"| boxes["the boxes on its segment"]
    end
```

## The unit on the value

- **Representation:** A tagged value is a base-SI `UnitCell` (`unitValue.ts`) carrying an optional `display` id.
- **Authors:** Only a value's origin sets its unit:
  - A Format Controller sets a unit via `tag_fc_unit` in its core body (`format_controller` in `nodes/docs.rs`).
  - The Convert node sets a unit in its core body (`convert` in `nodes/packs.rs`).
  - Column-unit surfaces (a `Name (unit)` header spec or the table popup's per-column unit dropdown) store a `ColumnUnit` (`unitColumn.ts`).
  - A computed column derives its unit from its formula ([[#Computed columns]]).
  - The Table Input node sets a unit through its own unit picker (the `author` policy in `matrixUnitPolicy.test.ts`). The Number node is a plain literal source and sets no unit.
- **Propagation:** A unit tag passes unchanged through any node that forwards the value. Transforms recompute the output dimension through the unit algebra (`tag_dim` in `unit_lists.rs`) and keep an operand's `display` when the result's dimension matches it (`$5 + 2 = $7`, `2 × 3 m = 6 m`). A result whose dimension matches neither operand falls back to its derived-symbol form.
- **Conversion to text:** Cast to Text writes the unit into the string using the value's display unit (`5 km`, `$5`, via `unit_cell_text` in `crates/solenoid-core/src/nodes/text.rs`) so casting never drops units silently. Cast's other operations evaluate the displayed value without unit awareness.

Tests: `unitWiring.test.ts` covers units entering through base-SI cells authored by a Format Controller, formulas, and cards; Convert tagging its output is frozen in `fixtures/core/nodes/ConvertNode.json.gz`.

## Optimization cards

Code: `nodes/measure.rs`

Greedy Queue, Local Search, Solver, Assignment, Shortest Path, and Staffing read the unit of each input column or value, compute in base SI, and attach the unit to their outputs ([[C25]] firstClassUnits). Two quantities that meet follow arithmetic's `meet` rule: a plain number adopts the other quantity's unit (a Budget of 1000 against a kg column becomes 1000 kg), while two different dimensions or two different currencies return `#UNIT!` naming both (`"Budget per step: kg and h don't add up"`).

- **Greedy Queue:** The Cost column establishes the cost unit, and plain numbers returned by a Cost formula adopt it. A Budget carrying a unit meets and converts to that unit (a Budget of 1 t against kg costs becomes 1000 kg). Picks' Cost, Used Before, and Total cost all carry that unit. Greedy Queue is `unitAware`, so Budget arrives with its unit intact.
- **Local Search:** The Cost column establishes the plan's unit, which Cost, At, Penalty, Changes' Total, and Total all carry, while plain numbers from a formula adopt it.
- **Solver:** Best carries the goal column's unit, and each limit takes its Column total's unit (keyed numbers adopt it). Used, Slack, and Shadow Price (the goal's unit per the limit's unit, such as `$/kg`; per a plain number it is the goal's own, miles in miles) carry a column unit only when all limits share one unit, because a Frame column holds a single unit; otherwise each row's numbers stay in its own limit's unit.
- **Assignment:** Every job column meets the others (plain columns adopt the shared unit), each cell converts into that unit, and Cost and Total carry it: a grid mixing hours and minutes totals in hours, while a grid mixing hours and km returns `#UNIT!`.
- **Shortest Path:** Leg, So Far, Distance, and Total carry the cost column's unit, whereas counted links remain plain numbers.
- **Staffing:** A time with a unit converts to minutes (`3 min`, `20 s`) and a rate with a unit converts to per-hour (`100 /h`), while a plain number is interpreted in the unit named by its socket description (Arrival rate per hour, Job time and Target wait in minutes; socket labels carry no units, [[add-menu]]). Any other dimension returns `#UNIT!`. Mean Wait is output in minutes. Staffing is `unitAware`.
- **Distribution Plan:** Needs, stock, orders and shipments meet in one unit, an item column with a unit beside one without is `#UNIT!`, and a lead time, shipping time or early arrival with a time unit converts to days ([[distribution-pack#Distribution Plan]]).
- **Reorder Planner:** Stock, sales, stock on the way and case size meet in one unit, a lead time converts to days, and a unit cost is money or money per unit ([[inventory-pack#Reorder Planner]]).
- **Inventory Simulator:** Quantities share demand's unit, a lead time or stock check interval with a time unit converts to the sales period, the target is a plain number, and costs are money or money per unit ([[inventory-pack#Units]]).

Tests: `optimizeUnits.test.ts`.

## Pack cards

Code: `nodes/packs.rs` (`read_in`, `in_unit`)

Each physical input of a custom-logic pack card is read in the unit its socket names: a bare number is taken in that unit, a wired quantity converts into it (`read_in_declared_unit`, matching a preset's declared unit), and any other dimension returns `#UNIT!` (`"This input reads in m; convert it first."`). These cards are `unitAware` so wired quantities arrive with their units intact, and each physical output carries its unit; because output rows print the unit, output labels name the quantity rather than its unit.

| Card | Input units | Output units |
|---|---|---|
| Standard Atmosphere | altitude m | K, Pa, kg/m³ (its derived symbols), m/s |
| Vapor Pressure | T °C | Pa; boiling point °C |
| EM Spectrum Band | frequency Hz, wavelength m | Hz, m |
| Pipe Roughness | diameter mm | ε mm; ε/D plain |
| Sun Position, Sunrise / Sunset | latitude, longitude ° | angles °; day length h |
| Moon Phase | | age day |
| Friction Factor | Re and ε/D plain (any dimension returns `#UNIT!`) | plain |

The corresponding pack functions read quantities the same way inside an Expression node ([[#Formula dimensions]]). Electrical cards (ohms and related electrical units) and Heart Rate Zones (bpm) do not yet have built-in unit definitions.

Tests: the `[[C25]] firstClassUnits` cases in `tests/graph/packs/` (thermo, earthsky, electromagnetism, and fluids).

## Dimensions

Code: `unit_dims.rs`, `unit_catalog.rs`; `dimension.ts` in the app

Dimensions form the foundation beneath every unit. The catalog, parser, and display labels live in the core; `dimension.ts` in the app defines the value types (`Dim`, `Unit`), cheap rendering checks (`dimEqual`, `isDimensionless`, `dimPow`), and memoized core queries (`fcUnitToUnit`, `formatDim`). It imports nothing from the editor, React, or any node.

- **Dimension (`Dim`):** A dimension is a map of exponents over the base axes, where an absent key means 0. Dimensions form a group under multiplication: multiplying adds exponents axis by axis, dividing subtracts them, raising to a power scales them, and the dimensionless `{}` is the identity (mathematically an exponent vector in the free abelian group on the axes, analogous to mathlib's FreeAbelianGroup in `Mathlib/GroupTheory/FreeAbelianGroup.lean`, stored as a finitely supported map like `Finsupp` in `Mathlib/Data/Finsupp/Defs.lean`). Exponents are `f64` values snapped after every product, quotient, and power to the nearest fraction with denominator up to 12 when within 10⁻⁹ (`snap_exp`), so rational exponents compare cleanly: `m^0.1 · m^0.2` equals `m^0.3`, and `(m^(1/3))^3` equals `m` (`fractional_powers_of_a_unit_meet` in `properties.rs`). The base axes (`BASE_DIMS`) are the seven SI base dimensions (length, mass, time, current, temperature, amount, luminous) plus three first-class app axes: angle, currency, and information.
- **Custom units:** A free-text Format Controller unit receives its own axis, `custom:<name>`, keeping it first-class in the algebra rather than collapsing it to a plain number so widgets per second never becomes Hz ([[C25]] firstClassUnits). The axis name is trimmed and lowercased so two Format Controllers differing only in case add instead of returning `#UNIT!`, while the entered casing is preserved on the annotation's display id. Every dimension operation iterates over all axes present in either operand so custom axes are never dropped.
- **Unit (`Unit`):** A unit pairs a dimension with its relation to base SI: a linear `scale` and, for temperatures only, an affine `offset`. An offset unit can be converted but cannot be multiplied, divided, or raised to a power (`unit_mul` and the other multiplicative unit operations return none, which callers surface as `#UNIT!`). A linear unit measures an amount, whereas an offset unit is a scale for a point kind whose readings are positions and whose differences are kelvin deltas ([[value-semantics#Points and differences]]).
- **Commensurability and conversion:** Two units are commensurable when they share the same dimension, meaning a conversion factor exists between them. `excel_units::convert` converts through base SI using both offsets and returns `null` when the units are incommensurable or the result is non-finite; callers turn `null` into `#UNIT!` (CONVERT into `#N/A`).
- **Symbol table (`unit_catalog.rs`):** A single catalog defines all unit magnitudes by canonical symbol, with every `scale` relative to base SI. It includes dimensionless `1` and `%` (0.01), length (m, in, ft, yd, mi), mass (g, kg, t, lb, oz, stone), time (s, min, h, day, wk, yr), A, mol, cd, angle (rad, deg, grad), temperature (K, and affine degC and degF), information (bit, byte), currency (`¤`), and the derived units Hz, N, Pa, J, W, and liter (`L_vol`). Derived units carry their full dimension so both the algebra and the formatter recognize them.
- **Parser (`parse_unit(expr)`):** `parse_unit(expr)` parses unit expressions such as `"m/s"`, `"kg*m/s^2"`, `"km/h"`, and `"m2"`. A bare recognized symbol short-circuits immediately so affine units that a product would reject remain valid. Otherwise the grammar accepts factors joined by `*` or `·` with at most one `/` denominator; each factor is a symbol with an optional `^n` or trailing-digit power resolved against the symbol table, the liter (`L` or `l`), or one SI prefix (yotta to yocto, with both `u` and `µ` accepted for micro and `da` tried first) on a linear base symbol. Unrecognized expressions return `null`.
- **Formatter (`format_dim(dim)`):** `format_dim(dim)` (`unit_lists.rs`, exposed as `formatDim` in the app) formats a dimension into a display symbol. It returns a named derived unit when one matches exactly (N, Pa, J, W, Hz, V, Ω, checking most specific first), or else a product of base symbols (m, kg, s, A, K, mol, cd, rad, ¤, bit), ordering base axes first and custom axes alphabetically for stability, using `^n` powers and a single `/` for negative exponents. A dimensionless value returns `""` and renders bare.

Tests:

- `coreUnitCatalog.test.ts` freezes every display unit id resolved by `fcUnitToUnit` for the core's catalog, and `unit_catalog.rs` (solenoid-core) verifies the core against it.
- `unitWiring.test.ts` verifies that two Format Controllers whose custom units differ only in case add cleanly while preserving the entered casing.

## Unit algebra

Code: `unitValue.ts`

The value-side model is compact and strict: every tagged value stores its magnitude in base SI. `unitValue.ts` defines the cell shape and readers, while the core implements the algebra (`nodes/units.rs` and `unit_lists.rs`).

### The cell

- **Shape:** A `UnitCell` is `{ __unitCell: true, value, dim, display?, ratio? }`. `value` is always stored in base SI; `display` is the unit id authored for rendering, and when it is absent the value renders its dimension's derived symbol (`formatDim`, such as `"m/s"` or `"N"`).
- **Dimensionless collapse:** A dimensionless quantity is never stored as a `UnitCell`; it remains a bare `number` so `isUnitCell` is an unambiguous check. Every algebra result passes through the single constructor `tag_dim(value, dim, display)` (`unit_lists.rs`; `tagDim` in `unitValue.ts`), ensuring dimensionless results always collapse to bare numbers.
- **Pure ratios:** The single exception is a pure ratio (such as `10 m ÷ 2 m`), created by `tag_ratio` with an empty `dim` and `ratio: true`. Because its dimensions canceled, a Format Controller cannot relabel it with a physical unit, and it renders as `5:1`. Dividing bare numbers still produces a bare number.
- **Base-SI conversion and read-back rounding:** `fromUnit(value, unit)` converts a named-unit magnitude to base SI and consumes any affine temperature offset on entry, keeping stored values linear so `+` and `−` remain plain arithmetic. Reading a value back into its display unit (`displayMagnitudeOf`) rounds at the 15th significant digit of the conversion's larger term (`roundAtLargerTerm`), so 20 °F reads back as 20 rather than 19.999999999999954, and both `a = 20` and INT match the entered value. That rounding is necessary because integer-snapping functions (INT, FLOOR, ROUND, bin edges) do not commute with unit conversion: a round trip slightly below 20 would floor to 19, so INT reads the post-rounding display value. As mathlib proves, this gap is structural rather than merely floating-point noise ([[C139]] mathlibLaws): floor is the right adjoint of integer inclusion (`FloorRing.gc_coe_floor` in `Mathlib/Algebra/Order/Floor/Defs.lean`), and even an exact order-preserving map can shift a floor by one (`Counterexamples/MapFloor.lean`).
- **Non-numeric readers:** `dimOf` returns dimensionless for `null`, a `SolError`, or any non-numeric value. `magnitudeOf` returns `NaN` for any non-numeric value, which is safe because the caller's per-cell contract runs first.

Tests: `unitValue.test.ts` covers cell readers, `tagDim` collapsing dimensionless results to bare numbers, and pure ratios; `unitWiring.test.ts` confirms that a Format Controller cannot relabel a ratio and that bare ÷ bare remains bare.

### Combining two operands

Code: `arithmetic_cell` (`nodes/units.rs`)

The dimensional layer of an element-wise operation sees only present operands because the per-cell error and missing-value contract ([[error-values]]) runs first. Operations apply these rules in order:

```mermaid
flowchart TD
    op["a op b, both present"] --> cur{"two different<br>currency codes?"}
    cur -->|yes| u1["#UNIT!"]
    cur -->|no| which{"the op?"}
    which -->|"+, −, mod"| same{"same dimension, or<br>one side bare?"}
    same -->|no| u2["#UNIT!"]
    same -->|yes| temp{"two temperature<br>readings?"}
    temp -->|"subtract"| delta["a delta in K"]
    temp -->|"add"| u3["#UNIT!"]
    temp -->|no| keep["keeps the first<br>operand's display"]
    which -->|"×, ÷, power"| aff{"an affine display<br>(°C, °F)?"}
    aff -->|yes| u4["refused: convert<br>to kelvin first"]
    aff -->|no| mul["dimensions multiply;<br>a display kept only if the<br>result stays in its dimension"]
    which -->|"compare"| cmp{"two real dimensions<br>that differ?"}
    cmp -->|yes| u5["#UNIT!"]
    cmp -->|no| base["compare the<br>base magnitudes"]
```

1. **Currency guard:** Two different currency codes return `#UNIT!` in every operation, checked up front so no operator can overlook it ([[C25]] firstClassUnits).
2. **Dimensionless adoption:** For `+`, `−`, and `mod`, a dimensionless operand adopts the other operand's display unit through `adopt_magnitude` (`nodes/units.rs`), multiplying by that unit's scale without its affine offset because the bare number represents a delta. In a comparison, it is interpreted as a reading instead (`adopt_reading`, including the offset), so `25 °C > 30` evaluates to FALSE. Multiplication (`×`) and division (`÷`) keep the bare operand's face value because a bare factor is a dimensionless multiplier (`$5 × 2 = $10`).
3. **Add, subtract, and mod:** Both operands must share the same dimension or have one dimensionless side; otherwise the operation returns `#UNIT!`. The result retains `display` from the first operand that has one.
4. **Absolute temperatures:** Subtracting two absolute temperature readings (an affine display such as °C or °F on both cells) produces a delta in its own difference unit: `25 °C − 20 °C` is designed to be 5 Δ°C (never 5 K and never −268 °C), where Δ°C and Δ°F convert by scale alone ([[C25]] firstClassUnits). Difference units are not yet built, so subtraction currently returns 5 K, which Convert and Format Controllers treat as a reading. Adding two readings has no meaning, so `add` returns `#POINT!` ([[E20]] pointError), matching `a + b` in a formula. Adding a bare delta to one absolute reading preserves the reading (`20 °C + 5 = 25 °C`). **Two different temperature units never mix** ([[C25]] firstClassUnits): combining K with °C or °C with °F under any operation returns `#UNIT!` (`"Convert to one temperature unit first"`), because a K value is ambiguous between a reading and a delta, including adding a K delta to a reading (`20 °C + 5 K`). `temperatures_mix` (`unit_value.rs`) enforces this check across the Arithmetic card, list aggregates and running operations (`for_aggregate_units`), formulas with inputs in two scales (a single list containing mixed scales mapped item by item does not trigger a meeting), and computed columns referencing two columns.
5. **Multiply, divide, quotient, mod, and power:** These operations reject affine displays with `#POINT!` (`"Convert the temperature to kelvin first"`) because an offset reading is not a magnitude. Multiplication (`×`) and division (`÷`) keep a display unit only when the result remains in an operand's dimension; `5 m × 3 s` matches neither and displays its derived symbol. A division whose dimensions cancel between two cells produces a pure ratio. Division or quotient by zero returns `#DIV/0!`. A non-dimensionless exponent returns `#UNIT!`.
6. **Comparison:** Comparisons reject two different real dimensions or two different currency codes with `#UNIT!`, and otherwise pass the two base magnitudes (after step 2 adoption) to the comparator.

Display id properties (`displayScale`, `displayOffset`, `displayDim`) delegate to `fcUnitToUnit`, so every id in the core catalog resolves consistently.

Tests:

- `unitValue.test.ts` checks every step on cells, including bare-number adoption on either side (`$5 + 2 = $7`) and plain thresholds compared against dimensioned values.
- `unitLattice.test.ts` checks `+`, `−`, and comparison across a cross-section of dimensions (dimensionless, four base dimensions, and speed): equal dimensions or one dimensionless side.
- `unitWiring.test.ts` verifies that `×` keeps a bare factor's face value and checks temperature handling across cards and formulas.

### Reducing a list

Code: `for_aggregate_units` (`unit_lists.rs`)

`for_aggregate_units` is the unit-aware counterpart to `for_aggregate`, called first by list reducers:

1. If any element is a `SolError`, the reducer immediately returns that error; missing values are dropped.
2. A first pass identifies the list's single real dimension and display unit. Encountering a second real dimension returns `#UNIT!` (`"Can't aggregate mixed units"`), and encountering two different explicit currency codes returns `#UNIT!` as well.
3. A second pass extracts magnitudes while dimensionless cells adopt the list's display unit. Because the dimension is discovered before reading any magnitudes, a leading bare number adopts a unit appearing later in the list. Bare numbers adopt as deltas (`adopt_magnitude`), or as readings (`adopt_reading`) when requested by the caller.

The reducer re-tags its result with `tagDim` using the returned `dim` and `display`:

- **Aggregate over affine displays:** The Aggregate node matches formula behavior over °C and °F: SUM of two or more readings returns `#POINT!`, while its bare numbers act as deltas (`[20 °C, 5]` sums to 25 °C). Every other operation interprets bare numbers as readings (MIN of `[25 °C, 20]` is 20 °C). AVERAGE, MIN, MAX, and MEDIAN return readings, while spreads (STDEV, AVEDEV, PTP, IQR, MAD, SEM) currently return deltas in base K until Δ°C and Δ°F are implemented ([[C25]] firstClassUnits; `backlog.md` § Leaves the code breaks).
- **Running operations:** The Running node and RUNNING follow the same rules element by element (`running` in `unit_lists.rs`): the list's unit is validated once, each running result is re-tagged, a running PRODUCT raises the dimension power by the count of terms multiplied, and error cells stay in place just as they do without units.
- **Frame and Cube verbs:** Core verbs carry each column's unit beside its cells and apply the same rules to °C and °F columns ([[frame-verbs]]). GROUPBY, PIVOTBY, and Cube Rollup reject sums, products, and shares of readings with `#POINT!` in every cell of that column, keep averages and picks as readings, and turn spreads into kelvin deltas (with VAR squared, pending Δ°C and Δ°F). Over linear units, spreads keep the unit and VAR squares it in base SI matching formula VAR (so a km column's variance is m²). Window rejects running, rolling, and group sums, shares, and percent changes on readings, and outputs `diff` as a delta. The SUMIFS node reads its Values column in that column's unit (a km column sums to km) and rejects a SUMIFS of readings; a Cube input preserves a column's unit whenever its cells share one (`flat_cube_frame`).

Tests:

- `unitValue.test.ts` tests list reduction with a leading bare number adopting a later unit, reading in an FC-authored display unit, and preserving face value when no display unit is set.
- `frameReadings.test.ts` verifies offset-scale readings through Frame verbs, Cube verbs, and the SUMIFS node across both cards and the Wasm build.

### Column and matrix units

- **Column units:** A `ColumnUnit` is `{ dim, display? }`, recording one unit for a homogeneous Frame column whose cells store bare magnitudes in that display unit (or in the derived form when `display` is absent). `sameColumnUnit` compares both fields.
- **Matrix units:** A matrix stores one `ColumnUnit` for the entire grid on a non-enumerable Symbol property so it stays hidden from iteration and JSON serialization. This tag is intentionally lossy: creating a fresh array drops it, so unit-aware matrix operations re-tag explicitly and persistence comes from the producing node. `withMatrixUnit` attaches the tag to the array it returns (clearing it for a dimensionless unit), `carryMatrixUnit` copies a tag from a source array onto a fresh array, and `stack` (`nodes/matrix.rs`) assigns a unit only when every stacked part carries the identical unit (stacking a km grid with a mi or untagged grid strips the unit).
- **Header and format parsing:** `columnUnitFromSpec(spec)` (`unitColumn.ts`) resolves a header or Format Controller unit spec into a `ColumnUnit`. A spec containing `$`, `€`, `£`, or `¥` resolves to the corresponding currency (`usd`, `eur`, `gbp`, `jpy`), so `$0.00` resolves to dollars. Otherwise, number-format characters (`0`, `#`, `,`, `.`, and spaces) are stripped, and the remaining token (retaining `/`, `^`, letters, and `%`, such as `m/s`, `m^2`, or `%`) must match a Format Controller unit id or the function returns `null`.
- **Header splitting and labels:** `parseColumnUnitFromHeader(header)` splits a trailing `(spec)` off a header; if the spec does not name a valid unit, the entire trimmed header remains the column name. `columnUnitLabel` displays the display id when it maps to a Format Controller unit, and otherwise shows the dimension vector's derived symbol (`m/s`, `N`).
- **Crossing carriers:** `tagFrameCellUnit` copies the display id into the `UnitCell` because all currencies share one dimension axis and are distinguished only by display id (`$` versus `€`). `matrixCellsFromList` drops the unit (returning none) when tagged cells disagree.

Tests: `unitColumn.test.ts` covers `columnUnitFromSpec`, header splitting, and labels; `unitValue.test.ts` covers setting and carrying matrix tags onto fresh arrays; `joinUnits.test.ts` verifies that joins read the right key in the left key's unit.

### The unit-aware broadcaster

`broadcast_unit` (`crates/solenoid-core/src/nodes/units.rs`) is the dimensional counterpart to `broadcast_err` (`nodes/kit.rs`): its per-cell callback receives raw numbers or `UnitCell` operands, and its plain-number path matches `broadcast_err` exactly so untagged graphs are unaffected. Its `guard_cell` helper applies `guard_finite` to each cell's magnitude (turning overflowing dimensioned products into `#OVERFLOW!`) while preserving `display` and any ratio brand.

## Currency: the display code is the identity

Solenoid performs no currency exchange (`currency_mismatch` in `nodes/units.rs`). Every currency lies on the single `currency` base axis at scale 1 (the direct table in `fc_unit_to_unit`, `unit_catalog.rs`), so `$5` and `5€` store identical base magnitudes and plain numeric arithmetic or comparisons would treat them as equal. Therefore, two currency cells with different explicit `display` codes are treated as incommensurable:

- **Comparisons:** `ComparisonNode` (which is `unitAware`) returns `#UNIT!` on mismatched currencies. Equality then evaluates to FALSE for `=` and TRUE for `≠`, while ordering comparisons (`<`, `>`) propagate `#UNIT!`.
- **Arithmetic and aggregation:** `arithmetic_cell` checks the currency guard up front so all seven operators reject mismatched currencies—including multiplication and division, which would otherwise invent an exchange rate (`$10 ÷ 5€` would fabricate a 2:1 ratio), and currency exponents, which are invalid twice over. `for_aggregate_units` likewise returns `#UNIT!`. Dividing matching currencies (`$10 ÷ $5`) produces a valid 2:1 ratio because the currency cancels. The guard lives once in `arithmetic_cell` (`nodes/units.rs`) for all seven ops ([[C25]] firstClassUnits; [[engineering#One declaration per fact]]).
- **Uncoded currency:** A currency cell with no display code (such as a derived `currency` result) adopts the other operand's code.
- **Formulas:** Formulas track currency codes during the dimensional pass ([[#Formula dimensions]]): operators reject mismatches with `#UNIT!`, and coded results retain their code. Codes drop at function call boundaries, so `SUM` over two coded inputs still combines inside a formula even though node-side aggregators reject it.

Every non-currency dimension compares and combines on base magnitudes because commensurable units such as km and m differ in scale. Marking `ComparisonNode` as `unitAware` ensures `5 km = 5000 m` compares in base SI, and a dimensionless operand adopts the other side's unit in comparisons (`$5 > 1000` compares 5 against 1000), matching the additive rule.

Tests:

- `unitCurrencyPolicy.test.ts` checks the currency policy for every arithmetic operator (with a completeness check requiring every operator to be listed) and for formula operators over coded inputs; any new unit combinator must register here.
- `unitValue.test.ts` (currency block) and `logic.test.ts` ("ComparisonNode is unit-aware").

## One idea, a carrier per rank

Units attach at the granularity where values are guaranteed to match ([[C25]] firstClassUnits):

| Rank | Carrier | Cells |
|---|---|---|
| scalar | a value-level `UnitCell` | base SI |
| list | a `UnitCell` per cell, mixed allowed | base SI |
| frame | a `ColumnUnit` on `FrameColumn.unit` | as typed |
| matrix | one `ColumnUnit` for the whole grid, as a non-enumerable Symbol tag (`unitValue.ts`) | as typed |
| cube | per cell, like a list; a dimensioned cell is a base-SI `UnitCell` (`CubeCell` includes it) | base SI |

`cubeCellsFromColumn` converts a Frame column into tagged Cube cells, and `inferColumn` recovers a uniform column unit when converting back to a Frame (`cellToNumber` and `cell_key_id` read display magnitudes).

```mermaid
flowchart LR
    subgraph si["stored in base SI"]
        sc["scalar:<br>a UnitCell"]
        li["list: a UnitCell<br>per cell"]
        cu["cube: per cell"]
    end
    subgraph typed["stored as typed"]
        fr["frame: a ColumnUnit<br>per column"]
        ma["matrix: one ColumnUnit,<br>a Symbol tag on the grid"]
    end
    fr -->|"tagFrameCellUnit"| li
    li -->|"displayMagnitudeOf,<br>matrixCellsFromList"| ma
    fr -->|"cubeCellsFromColumn"| cu
    cu -->|"inferColumn recovers<br>a uniform column unit"| fr
```

**Storage split:** Scalar, list, and Cube `UnitCell.value` fields are stored in base SI, whereas Frame and matrix cells are stored in their display units (as entered). Crossing between these two representations requires explicit conversion: `tagFrameCellUnit` converts display-unit values into base-SI `UnitCell`s, while `displayMagnitudeOf` and `matrixCellsFromList` convert base-SI values back to display magnitudes.

**Matrix unit policies:** Because rebuilding a JavaScript array drops its Symbol tag, every matrix operation declares an explicit unit policy:

- **carry:** Structural reshapes copy the input matrix's unit tag onto the output array.
- **carry-if-uniform:** VSTACK and HSTACK (`stack`) carry the unit only when all inputs share the same unit.
- **convert:** Rank-changing operations convert across carriers (TOCOL and TOROW flatten to a list of `UnitCell`s; WRAPROWS and WRAPCOLS build a matrix from a list via `matrixCellsFromList`).
- **strip:** Linear algebra operations (MMULT, MDETERM, MINVERSE) drop the matrix unit tag.
- **na / author:** Nodes that do not carry numeric matrix units declare `na`, while Table Input declares `author` to set a unit via its picker.

Any new unit-algebra operation sets `unitAware = true`, and any new numeric-matrix input is re-carried across arrival coercion's `table` case (`boundary.rs`). A dedicated `MatrixValue` wrapper was rejected ([[C25]] firstClassUnits) because the fragility is isolated to array-rebuild sites, making declared policies plus test guards simpler than modifying all arrival coercers.

Tests: `matrixUnitPolicy.test.ts` registers and tests every matrix node's policy and fails if any matrix-consuming node lacks one (nodes whose matrix input hides behind a wildcard or dynamic socket, such as TAKE and DROP's `anydata` or Interpolate's grid mode, are listed explicitly); `cubeColumnUnits.test.ts` tests Cube cell units.

## Formula dimensions

Code: `unit_dims.rs`

`dim_eval_with_code(ast, env, codes)` performs a static dimensional pass over a parsed formula (`Ast`) without computing numeric values. `env` maps each named input to its dimension (absent names are dimensionless), and `codes` maps pure-currency inputs to their display codes because currency identity depends on the code ([[C25]] firstClassUnits) and the numeric evaluator cannot see codes. The pass returns one of three outcomes:

- **A `Dim`:** The pass returns the resolved output dimension (`{}` means dimensionless).
- **A `SolError`:** The pass returns a `#UNIT!` error on a definite dimensional conflict (such as adding meters and seconds, taking `SIN` of a length, comparing incommensurable quantities, or mixing two currency codes).
- **`null`:** The pass returns `null` when the dimension is indeterminate (such as a non-constant exponent, an opaque LAMBDA call, or `IF` branches in two different dimensions), and the caller drops the unit without raising an error rather than guessing.

**Leaves:** Numbers, logicals, text, and blank arguments are dimensionless. Variable names, `@`-row references, and whole-column references look up `env` and `codes`, which computed columns populate from their columns' units because a Frame stores units on columns rather than individual cells ([[C25]] firstClassUnits). A named LAMBDA (`fns`, such as a computed column's `λ1`) is analyzed through its body with each parameter bound to its argument's dimension. Unary `±` and `%` preserve the argument's dimension.

**Operators:**

| Operator | Rule |
|---|---|
| `×`, `÷` | Multiply or divide the dimensions; two different currency codes return `#UNIT!` because a quotient would invent an exchange rate; a currency code carries only while the result stays in the coded operand's dimension. |
| `+`, `−` | Equal dimensions preserve the dimension (and either code); a dimensionless operand adopts the other side; two different real dimensions or two different currency codes return `#UNIT!`. |
| `^` | A constant exponent (a pure-number subtree folded by `const_num`, such as `1/2`) scales the base's dimension; a non-constant exponent is determinable only for a dimensionless base and is otherwise indeterminate. |
| `&` | Always returns dimensionless. |
| comparisons | Always return dimensionless; two different real dimensions or two different currency codes return `#UNIT!`, while an indeterminate side compares without error. |

**Functions** (case-insensitive; currency codes drop at function call boundaries so only dimensions flow into function arguments):

| Class | Functions | Rule |
|---|---|---|
| dimensionless in and out | SIN, COS, TAN, CSC, SEC, COT (which also accept a pure angle), ASIN, ACOS, ATAN, ATAN2, SINH, COSH, TANH, ASINH, ACOSH, ATANH, ACOT, EXP, LN, LOG, LOG10 | A dimensioned argument returns `#UNIT!`; an indeterminate argument is skipped. |
| dimensionless result, any arguments | COUNT, COUNTA, COUNTBLANK, COUNTIF(S), the IS tests, SIGN, LEN, EXACT, TEXT, FIXED, DOLLAR, CONCAT(ENATE), TEXTJOIN, AND, OR, NOT, XOR, ROWS, COLUMNS, MATCH, XMATCH, RANK(.EQ/.AVG), TYPE, SKEW(.P), KURT, CORREL, PEARSON | These functions count, test, rank, or inspect shapes; a dimensional conflict inside an argument still propagates. |
| preserve the shared dimension | ABS, MIN, MAX, MEDIAN, SUM, AVERAGE, AVG, ROUND, ROUNDUP, ROUNDDOWN, MROUND, CEILING, FLOOR, INT, TRUNC, MOD, GEOMEAN, HARMEAN, and the spreads STDEV, STDEV.S, STDEV.P, AVEDEV (retired spellings such as STDEVP return `#NAME?` naming their replacement regardless of units) | Mixed dimensions return `#UNIT!`. |
| square the shared dimension | VAR(.S/.P), VARP, DEVSQ, SUMSQ | Mixed dimensions return `#UNIT!`. |
| PRODUCT, SUMPRODUCT | | Multiply the argument dimensions. |
| pick from the first argument | LARGE, SMALL, PERCENTILE(.INC/.EXC), QUARTILE(.INC/.EXC), MODE(.SNGL), INDEX, SORT, UNIQUE, TAKE, DROP, FILTER, TRANSPOSE, CHOOSEROWS, CHOOSECOLS | Return the first argument's dimension; a dimensioned secondary argument returns `#UNIT!`. |
| criteria aggregates | AVERAGEIF (average range, else range), SUMIFS, AVERAGEIFS, MAXIFS, MINIFS (first argument) | Return the value range's dimension; criteria ranges are compared rather than carried. |
| lookups | XLOOKUP (return array), VLOOKUP, HLOOKUP (table), LOOKUP (result vector, else lookup vector) | Return the returned range's dimension; lookup keys are compared rather than carried. |
| SQRT | | Halves all dimension exponents. |
| POWER | | Because only the exponent's dimension (not its value) is visible, the result is determinable only for a dimensionless base. |
| IF, IFS, SWITCH, IFERROR, IFNA, CHOOSE | | Return the shared dimension of the value branches (IF's then and else, IFS's values, SWITCH's results and default, IFERROR's value and fallback, CHOOSE's options). A dimensionless branch adopts the other branch's dimension as under `+` (`IF(c, a, 0)` keeps km); disagreeing real dimensions or an indeterminate branch yields indeterminate rather than a conflict. |
| LAMBDA host or application | MAP, BYROW, BYCOL, REDUCE, SCAN, MAKEARRAY, `LAMBDA(…)(…)` | Evaluate the body's dimension with each parameter bound to its argument's dimension (an element, a whole row, or a plain index). A bare function name behaves like a lambda calling it (`REDUCE(0, a, MAX)`). A fold accumulator starting dimensionless adopts the element's dimension, while a step that changes the accumulator's dimension becomes indeterminate (`REDUCE(1, a, LAMBDA(p, v, p * v))`). |
| name bound to a LAMBDA | | Indeterminate because the body is not statically visible. |
| finance ([[C25]] firstClassUnits; `finance_money` in `finance_units.rs`) | PV, FV, PMT, IPMT, PPMT, CUMIPMT, CUMPRINC, ISPMT, NPV, XNPV, FVSCHEDULE, SLN, SYD, DB, DDB, VDB, ACCRINT, ACCRINTM, RECEIVED return money; NPER, RATE, IRR, XIRR, MIRR, RRI, PDURATION, INTRATE return a plain number | Money arguments (present and future value, payment, cash flows, cost, salvage, par, investment) share one currency with plain arguments adopting it, and money outputs carry that currency and code; all other arguments must be plain numbers. A unit on a rate or period count, non-currency money, or two currencies returns `#UNIT!`. Finance nodes share this table so nodes and formulas agree. |
| pack functions (`units_of` in `fns_packs.rs`) | STANDARDATMOSPHERE, ANTOINE, EMSPECTRUMBAND, SUNPOSITION, SUNRISE, SUNSET, DAYLENGTH, MOONPHASE, PIPEROUGHNESS | Active in Expression nodes only (`with_pack_units`); each argument converts into its card's declared unit and the output carries the card's unit (see Pack function framing below). |
| any other function | | Currently unclassified ([[C25]] firstClassUnits). Until assigned a class, these functions expect plain numbers: any dimensioned argument returns `#UNIT!` instead of silently dropping units, while all-dimensionless arguments return dimensionless (`a + RAND() * 0` preserves °C). |

**Pack function framing:** Inside an Expression node (`with_pack_units`), each pack function reads its arguments in its card's declared unit ([[#Pack cards]]): a plain argument is taken in that unit, another dimension returns `#UNIT!`, and the output carries the card's unit (using the part named by a literal text argument, or indeterminate for a computed part) even when inputs are plain. Passing an argument with an indeterminate unit (such as an `IF` selecting between two dimensions) returns `#UNIT!`.

- When all inputs and pack outputs fit a single consistent unit frame, `run_framed` (`unit_expression.rs`) evaluates the formula in that frame: each input stays in its display unit, each pack function returns its card's unit, and arguments convert from the frame into the function's expected unit. Bare numbers alongside them keep their natural meaning (`t > 50` with `t` in °C compares °C, `SUNPOSITION(…) + 90` adds 90°, and `DAYLENGTH(…) > 12` compares hours). A base-SI compound result (Pa, kg/m³) remains in base SI alongside a km input when the formula returns that quantity.
- When units cannot share a single frame (such as two scales of one dimension, an offset-scale output, or a compound output combined with another quantity), the formula evaluates in base SI instead (`convert_pack_calls`), converting each argument for the pack function and converting its result back, displaying the final result in the function's unit when the formula's output shares its dimension.
- Inside a LAMBDA, computed column, or Equation node (which do not perform pack conversion), pack functions operate on plain numbers like ordinary functions.

`dim_eval_with_code` returns both the dimension and currency code so callers combining top-level subexpressions can still detect currency conflicts when neither subexpression sees both codes.

Tests: `unitDims.test.ts` covers leaves, operators, and function classes (confirming retired spellings return no dimension so the evaluator's `#NAME?` hint surfaces); `financeUnits.test.ts` verifies that finance functions propagate shared currencies.

## Expression

`dim_eval_with_code` (`unit_dims.rs`) determines an Expression node's output dimension. Dimensionless arguments adopt the sibling dimension under `+` as well as in dimension-preserving functions (such as `ROUND`'s digits argument or `MIN(5 km, 3)`).

**Numeric evaluation basis:**

- When all united inputs share one linear display unit, the Expression node evaluates on the displayed numbers: `5 km + 3` yields 8 km, `5 km > 3000` yields FALSE, and `5 km & "x"` yields `"5x"`, matching the Arithmetic and Comparison nodes. A result whose dimension is `k` powers of that unit converts back by `scale^k`.
- Mixed units or derived unit forms evaluate in base SI.
- A list input containing two different dimensions returns `#UNIT!` (`"xs holds mixed units: m and s."`) because the formula binds each variable to a single unit; bare numbers inside a list adopt the unit of the list's united cells, matching `+`.
- List and matrix outputs are re-tagged cell by cell.

**Readings on an offset scale:** Affine units (°C, °F) are classified statically by point weight (`affine_weight` in `unit_dims.rs`, defined in [[value-semantics#Points and differences]]), where each subexpression carries the sum of its coefficients on temperature readings. A reading has weight 1, a difference or bare number has weight 0, and readings may only be scaled by constants, so `(a + b) / 2` returns to weight 1:

- **Averages and picks:** MIN, MAX, MEDIAN, and AVERAGE preserve their arguments' weight; any literal or wired bare number alongside readings is treated as a reading, matching the Aggregate node.
- **Spreads:** STDEV, AVEDEV, VAR, and DEVSQ require their arguments to agree in weight and return a difference (weight 0).
- **Sums:** SUM adds the weights of its arguments and rejects a list of readings, as do SUMIF and SUMIFS.
- **Rounding, picks, and conditional aggregates:** ROUND and other rounding functions, plus pick functions (LARGE, SORT), keep their first argument's weight; AVERAGEIF, MAXIFS, and MINIFS keep their value range's weight.
- **Branching selectors:** IF, IFS, SWITCH, IFERROR, IFNA, and CHOOSE require their branches to agree in weight, treating literal or wired bare-number branches as readings (`IF(c, a, 0)` produces 0 °C when the `0` branch is taken).
- **LAMBDAs and folds:** A LAMBDA's parameters inherit their arguments' weights whether called inline or through a host, and a fold must return its accumulator's kind on each step: `REDUCE(0, a, MAX)` produces a reading, while `REDUCE(0, a, LAMBDA(p, v, p + v))` returns `#POINT!`.
- **Other functions:** Applying any other function to a reading returns `#POINT!`.

The formula evaluates once on the readings, and the final point weight determines the result:

- **Weight 1:** The result is a temperature reading (`a + 5` evaluates to 25 °C).
- **Weight 0:** The result is a difference in base K (`b - a` currently evaluates to 10 K until Δ°C is built).
- **Any other weight:** The result is `#POINT!` (`a * 2`, `b / a`, `SUM(a, b)`). The error message identifies the cause: weights produced by a constant factor (`a * 2`, `a * 2 + b`) report that a reading cannot be scaled, while any other weight above 1 (`a + b`) reports that readings cannot be added.

Readings in different offset units (°C and °F) never mix: any formula referencing both returns `#UNIT!` (`"Convert to one temperature unit first"`).

**Declared units:** A formula preset may declare expected input units (`units` on the pack entry, `varUnits` on the Expression or Equation node, handled by `read_in_declared_unit` in `nodes/formula.rs`). Each declared variable converts into its expected unit before evaluation, bare numbers are taken as already in that unit, any incompatible dimension returns `#UNIT!`, and the converted variable is treated as dimensionless by `dim_eval_with_code`.

**Equation node:** The Equation node derives the solved unknown's unit using the same machinery: united knowns run through the numeric solver in base SI, the solved variable is tagged with the dimension implied by the isolated expression, and graphs with no units behave unchanged.

Tests:

- `unitWiring.test.ts` verifies that Expression handles united inputs consistently with Arithmetic and Comparison, and covers every offset-reading rule above.
- `thermo.test.ts` (packs) covers declared units.
- `equationUnits.test.ts` covers the Equation node's solved unit.

## Computed columns

A computed column without an authored unit derives its unit from its formula just as Expression does ([[C25]] firstClassUnits; `plan_column_units` in `crates/solenoid-core/src/nodes/columns.rs`). Because a Frame column holds a single unit, `dim_eval_with_code` runs once per column rather than once per row.

- **Inputs:** Column names, `@` reads, and `[Name]` reads adopt the referenced column's `ColumnUnit` (plus its currency code for currency columns). A wired side value contributes its cells' shared dimension, and a side list mixing two dimensions returns `#UNIT!`. The Computed Column node is `unitAware` so side values arrive with their units intact. Values captured by a LAMBDA act as side values: the LAMBDA node is `unitAware` and retains units on `capturedValues`, its own body reads them in their display units, and Computed Column passes them in the magnitudes the column evaluates on (`lambda_with_captures` in `nodes/columns.rs`). When no input carries a unit, the column computes as plain numbers and attaches only an authored unit if present.
- **Indeterminate results:** When the formula's dimension is indeterminate (`POWER(@d, 2)`, `@d ^ @q`, or `IF` branches in two dimensions), the unit drops and the column computes on displayed column numbers, carrying only an authored unit if set.
- **Conflicts:** A dimensional conflict (`@dist + @time` over km and h, or `$` beside `€`) sets every cell in the column to `#UNIT!`, matching column-level error display.
- **Readings:** Offset-scale readings are classified by `affine_weight` exactly as in Expression: over °C, `@hi - @lo` produces a difference in K, `(@lo + @hi) / 2` produces a °C reading, and `@lo + @hi` returns `#POINT!`.
- **Magnitudes:** When all united inputs use linear display units, the formula runs on displayed column numbers (`@d + 1` over km adds 1 km). A second pass treating each display unit as its own axis determines the output display unit: a single unit to the first power keeps that unit (`@price * @qty` over `$` stays `$`), a product or quotient matching an existing Format Controller unit with that exact scale keeps it (`@dist / @time` over km and hr becomes km/h), and anything else converts to base SI with its derived symbol. Display units that cannot share an axis (such as km and mi under `+`), derived unit forms, or readings in two offset units evaluate in base SI.
- **Authored units:** An authored unit (`Name (unit)` header or the Fx column's unit picker) takes precedence: a commensurable computed result converts into it, a plain-number result is tagged with it as entered, and an incompatible dimension or currency code returns `#UNIT!`.
- **Replacing a column:** Overwriting an existing column assigns the newly computed unit (or none) and never preserves the replaced column's stale unit.
- **Cubes:** A Cube's computed column (both the Computed Column node over a Cube and a Cube Input Fx column) runs the same analysis. Because a Cube stores units per cell, a column's unit is inferred from its cells including nested list items (`cube_row_table`): cells sharing one display unit evaluate in that display unit; cells sharing one dimension across multiple display units (such as km and mi) evaluate in base SI with only the dimension; cells spanning two dimensions make any formula referencing that column return `#UNIT!` in every cell (`"d holds mixed units: m and s."`), while formulas not referencing it still compute normally. The output unit is tagged onto every numeric result cell including list items, so doubling a column of km lists produces km lists and `SUM(@legs)` produces km.

Tests: `computedColumnUnits.test.ts` tests unit derivation on Frame computed columns; `cubeColumnUnits.test.ts` tests the same behavior on Cube cells.

## LAMBDA hosts over a 1-D list

- **Numeric fold basis:** REDUCE, SCAN, BYROW, and BYCOL unwrap tagged cells to plain magnitudes for numeric evaluation: they use the shared display unit when all tagged cells share one (so `+ 1` adds 1 km, and a result with `k` powers of that unit converts back by `scale^k`), and otherwise use base SI.
- **Dimension inference:** Each host runs `dim_eval_with_code` (`unit_dims.rs`) with fold and aggregate variables bound to the element's dimension, then re-tags the output while keeping `display` when the dimension is unchanged. Mixed input units or a formula clash return `#UNIT!`, while formulas producing a plain count (such as COUNT) return a bare number.
- **Offset-scale readings:** Over an affine unit, folds are classified using Expression's point-weight rules, with `values` treated as a list of readings and REDUCE's `acc` and `value` both treated as readings. REDUCE must return a reading on every step (`MAX(acc, value)` succeeds, while `acc + value` returns `#UNIT!`).
- **Initial accumulator:** REDUCE's initial value seeds the first accumulator, so its unit joins the list's unit: over a plain list, the initial value supplies the fold's unit and only `acc` carries it while `value` stays plain (`5 km` over `[1, 2]` with `acc + value` produces 8 km, and `$1000` over rates `[0.05, 0.03]` with `acc * (1 + value)` produces `$1,081.50`). An initial value whose dimension disagrees with the list returns `#UNIT!`.
- **SCAN and matrices:** SCAN over a 1-D list runs REDUCE while keeping every intermediate step (`FoldKind::Scan` in `unit_fold.rs`), re-tagging each running value with the same initial-value and reading rules (a running total of `1 km, 2 km` produces `1 km, 3 km`). MAP, MAKEARRAY, and SCAN ignore units when operating on matrices (`map_table`, `make_array`, `scan_lambda`).

Tests: `tableLambda.test.ts` and `unitWiring.test.ts` cover unit propagation through the LAMBDA hosts.

## The display bridge

Code: `fc_unit_to_unit` (`unit_catalog.rs`)

The display bridge maps Format Controller unit ids (`UNIT_ANNOTATIONS`, [[format-model]]), Convert units, and currency codes onto dimensional `Unit` values. The app reads this mapping through the memoized `fcUnitToUnit(id)` helper (`dimension.ts`), frozen in `fixtures/core/unit-catalog.json.gz`.

- **`fc_unit_to_unit(id)`:** This resolver returns none for `none`, `custom`, and `""`; otherwise it returns the first match from the direct table, the parser (via a rename table), or registered ids. The direct table holds units the parser cannot spell: `usd`, `eur`, `gbp`, and `jpy` (all on the `currency` axis at scale 1 because there are no exchange rates), `ha`, `ac`, and the US liquid gallon. The rename table maps ids whose parse strings differ (`hr` → `h`, `ms1` → `m/s`, `kmh` → `km/h`, `mph` → `mi/h`, `b` → `byte`, `kb`/`mb`/`gb`/`tb` → `kbyte`/`Mbyte`/`Gbyte`/`Tbyte`); all other ids parse directly. Finally, the resolver checks Frankfurter currency codes and Convert's unit table (`convert_units.rs`, generated from `convertUnits.ts`) so any `UnitCell.display` set by any node resolves.
- **`fc_unit_id_for_unit`:** This core helper (`card_helpers.rs`) maps a `Unit` back to a Format Controller id, preferring an exact scale-and-offset match, falling back to the first id with the same dimension, and returning none otherwise (so the value displays its derived symbol).
- **Unwrapping at the unit-blind boundary:** `displayMagnitudeOf(cell)` returns a cell's magnitude in its own display unit (5 km returns 5 rather than 5000), or its base magnitude when no usable display id is present. The input boundary's `strip_unit_cells` (`boundary_core.rs`) replaces every `UnitCell` (top-level or nested in arrays) with its display magnitude, returning the original reference unchanged when nothing is dimensioned. This enforces the unit-blind boundary ([[compute-pass]], "Arrival coercion"): non-unit-aware comparisons, thresholds, and charts downstream of a Format Controller compute on the displayed number (5 rather than base-SI 5000), whereas unit-aware nodes and pure passthroughs keep the unit tags intact.

Tests: `unitCoercion.test.ts` verifies that `UnitCell` values unwrap to display magnitudes at the boundary while unit-aware nodes and passthroughs retain them; `convertUnitLabels.test.ts` checks every Convert unit's label and annotation.

## Authoring a unit

Two nodes intentionally author a value's unit: the Format Controller (through `applyFcUnit`) and Convert.

### The FC's unit tag

Code: `tag_fc_unit(value, id, customUnit, held)`

`tag_fc_unit` is the Format Controller's value-side authoring rule (`nodes/docs.rs`), called from the app via `applyFcUnit(value, fcUnitId, customUnit?)` (`unitBridge.ts`) and frozen in `fixtures/core/fc-tag.json.gz`. The third parameter supplies the custom-unit name (a two-argument call silently drops custom units), and `held` is any grid unit already attached to a matrix.

| Input | Result |
|---|---|
| a dimensionless number + a real unit | Produces a base-SI `UnitCell` interpreting the magnitude in that unit (`5` + km becomes 5000 m, displayed as km). |
| a dimensioned cell + a commensurable unit | Re-displays the value by keeping the base magnitude and changing `display`. |
| a dimensioned cell + an incommensurable unit | Returns `#UNIT!` so dimension mismatches are reported rather than silently overwritten. |
| a pure ratio | Returns `#UNIT!` because its units canceled and it cannot be relabeled. |
| a non-blank **custom** name | Attaches an opaque `custom:<name>` tag. Only `none` or a blank custom name passes through with any held grid unit. |
| a numeric **matrix** | Attaches the unit as a grid unit on a fresh copy so the shared cached array is never mutated. |
| a numeric matrix that already carries a grid unit | Follows the cell rules: an incommensurable unit returns `#UNIT!`, while a commensurable unit re-displays by rescaling the stored cells. The Format Controller mirrors and locks a matrix's unit just as it does a cell's. |
| text or a Frame | Passes through unchanged, preserving any existing tags. |

`null` and `SolError` values pass through untouched. A custom free-text unit creates a `custom:<name>` axis with no display id so `format_dim` renders the custom name. A value is treated as a matrix when any element is an array, and it is tagged only when the first non-blank cell of its first row is a number.

Convert follows the same authoring contract: it produces a base-SI cell with the target unit's display id, and returns `#UNIT!` when an already-dimensioned input conflicts with the target unit.

Tests:

- `coreFcTag.test.ts` tests the frozen cases covering every row of the table above, built from unit ids for deterministic runs.
- `unitFlowAnnotation.test.ts` covers `applyFcUnit`'s value-changing cases, verifying that matrices are tagged on a copy and text matrices remain untouched.

### Convert

The Convert node (`nodes/convert.ts`, with its body `convert` in `crates/solenoid-core/src/nodes/packs.rs`) is `unitAware` and operates per cell via `broadcast_unit`. All conversion math lives once in the core (`convert_units.rs`, [[engineering#One declaration per fact]]), and each unit's `category` is used solely to group the dropdown.

- **Incompatible dropdown units:** When Convert's from-unit and to-unit measure different dimensions, or when either unit id is unknown, Convert returns a single `#N/A` for the entire output at every rank rather than `#UNIT!` per cell. Because the mismatch originates in the node's own dropdowns rather than in the data, `#N/A` matches Excel's CONVERT and is caught by IFNA and ISNA, while every data-driven unit mismatch remains `#UNIT!` per cell ([[C25]] firstClassUnits). This rule would reopen if Convert gained per-cell target units for mixed-unit lists.
- **Dimensioned inputs:** A dimensioned cell whose dimension matches the target is re-displayed in the target unit, while a mismatched dimension returns `#UNIT!`.
- **Plain inputs:** A plain number is interpreted in the from-unit and converted, returning `#OVERFLOW!` if the result exceeds finite numeric range.
- **Unit forwarding:** Convert's `unit` getter returns the to-unit as a Format Controller unit id (`none` when no FC counterpart exists) so a downstream Format Controller's `refreshAnnotation` treats Convert as a unit forwarder.
- **Imposing arrows:** Format Controller reconciliation (`fc.rs`) sets Convert's arrow markers (`imposesUp` and `imposesDown`) based on whether `in` and `out` are wired, independent of whether a Format Controller is connected beside them.

**Shared id space:** Convert and Format Controllers share a single unit id space. Every Convert unit that also exists in the Format Controller registry uses the Format Controller's id (`kmh`, `ms1`, `degC`, `L`, `oz`, `ac`), allowing Convert outputs to display in their target units and downstream Format Controllers to mirror them. Because `fc_unit_to_unit` reads `convert_units.rs`, every Convert unit id (such as `yd` or `psi`) resolves through the display bridge at render time even without a Format Controller twin; otherwise Convert outputs would fall back to base-SI derived symbols downstream.

Tests: `convert.test.ts` checks the shared id space and whole-output `#N/A` (with Convert's output tagging frozen in `ConvertNode.json.gz`); `unitCoercion.test.ts` verifies that a Format Controller after Convert forwards the converted unit and that a Format Controller feeding Convert is dictated its from-unit.

## The format annotation

### Per-node rule

Code: `Walk::compute` (`annotate.rs`)

For any single output, the annotation walk applies the first matching rule in order:

```mermaid
flowchart TD
    o["one output"] --> r1{"Convert?"}
    r1 -->|yes| d1["drops the format"]
    r1 -->|no| r2{"a per-output producer<br>with one for this output?"}
    r2 -->|yes| d2["its own format"]
    r2 -->|no| r3{"an FC that inherits?"}
    r3 -->|yes| d3["the arriving format<br>merged with its unit"]
    r3 -->|no| r4{"an FC or a<br>node-level producer?"}
    r4 -->|yes| d4["its own annotation"]
    r4 -->|no| r5{"a passthrough or<br>a Conduit lane?"}
    r5 -->|yes| d5["the format of the<br>branch it computed"]
    r5 -->|no| d6["a transform: carries only<br>where the op keeps the meaning"]
```

1. **Convert:** A Convert node (duck-typed by string `fromUnit` and `toUnit` properties) drops any inherited format because changing the unit and rescaling the number invalidates the previous precision. Convert is the only transform that explicitly drops formats.
2. **Per-output producer:** A node implementing `annotationFor(outKey)` locks each output's own format (such as an inverse-trig result in degrees). If `annotationFor(outKey)` returns none for a specific output, evaluation falls through to the transform carry rule below, allowing Element Z to carry no format (no `formatCarry`) while MathFn's `abs` and `round` still carry formats (keeping `abs(−5%)` as a percent).
3. **Inheriting Format Controller:** A Format Controller that supports inheritance (`resolveAnnotation`) merges the format arriving at its `in` socket with its own unit ([[format-model#Inheriting the format (`—`)]]), taking precedence whenever present.
4. **Format Controller or node-level producer:** A non-inheriting Format Controller or node-level producer locks its own `annotation()`.
5. **Passthrough:** A node declaring `passthrough()` (such as Display and selectors) forwards its input's format. When `selectedPassInput` identifies the branch computed at runtime, the walk follows that branch (so `IF(true, km, mi)` follows `then`). When the active branch is undetermined, `passInputKeys` lists the value branches and combines their annotations: all present annotations must agree on unit, format, and custom unit, or the result is none. A passthrough with no declared value keys forwards its first input's annotation.
6. **Conduit lane:** A Conduit lane `out_i` inherits from `in_i` (duck-typed via `cachedLane`), deliberately omitting a `passthrough()` declaration.
7. **Transform:** Every other node is a transform and carries a format only where its operation table declares via `formatCarryForOutput` that the operation preserves value meaning. Undeclared transforms carry nothing, so multiply, divide, power, count, variance, product, rates, z-scores, and finance outputs render plain. Carrying requires a concrete element family on the output socket (wildcards, Frames, and LAMBDAs carry no format), and the first wired, annotated input matching that family wins; the carried copy sets `unit: "none"` and clears any custom unit because units live on values ([[C25]] firstClassUnits). Two or more date-styled operands produce a span (such as date − date or NETWORKDAYS) and carry nothing ([[C118]] formatTravelsWithValue). A carry rule marked `notDate` (sums and spreads such as SUM, STDEV, PTP, and running sums) preserves numeric or percent styles while dropping date styles, because only averages, mins, maxes, and medians of dates remain dates.

Tests: `unitFlowAnnotation.test.ts` tests every rule over mock sources, selectors, transforms with real socket types, Conduit lanes, and per-output producers where only some outputs lock a format.

### What carries the format

Format propagation follows which operations preserve a value's meaning ([[C118]] formatTravelsWithValue):

- **Operations that carry formats:** Addition and subtraction (`5% + 3%` stays a percent, and a date plus days stays a date), mean, min, max, standard deviation, moving windows, EWMA, ABS, ROUND, MROUND, clamp, and EDATE/WORKDAY (which preserve dates) all carry formats.
- **Operations that drop formats:** Multiply, divide, power, MOD, count, variance, product, z-scores, correlation, free-form Expressions, and all finance results drop display formats (money results still carry currency as a value-level unit, [[C25]] firstClassUnits). Date − date and NETWORKDAYS drop date formats because they produce spans, sums and spreads of dates drop date styles, and any change of kind (such as number to text) carries no format.
- **Passthrough nodes:** Sort, Reverse, Slice, Filter, INDEX, and TRANSPOSE compute no new values and forward formats unchanged.
- **SUMIFS:** The SUMIFS node passes its Values column's format to its output for sum, average, min, and max operations, but never for count (`cachedFormat` via `annotationFor`).
- **Get Column:** The Get Column node attaches the read column's format to its output list (`cachedFormat` via `annotationFor`), allowing column formats to flow out of a Frame and through format-carrying transforms (so a SUM of a dollar column formats like the column). Reading a column as Text or Logical changes its kind and carries no format. A column's display format travels as format only; preserving a real unit across totals requires a column unit.

### Both directions, bounded only upstream

```mermaid
flowchart LR
    src["a box before the FC"] -->|cable| fc["the FC"]
    fc -->|cable| after["the boxes after it"]
    fc -.->|"format, back through<br>passthroughs only<br>(downstreamAnnotation)"| src
    fc -.->|"format, on through passthroughs<br>and meaning-keeping transforms<br>until a nearer FC (inAnnotation)"| after
```

- **Downstream propagation:** A node after a Format Controller inherits its format through `inAnnotation`, walking backward through passthroughs and declared meaning-preserving transforms without hop limits until a nearer Format Controller overrides it.
- **Upstream propagation:** A node before a trailing Format Controller inherits its format through `downstreamAnnotation`, walking forward across any number of pure passthroughs and stopping at the first transform, because a format chosen after a transform does not describe the value before it.
- **Precedence:** Both directions are derived on read, so a node's own directly attached Format Controller (`getForNode`) always wins and two Format Controllers on the same segment never overwrite each other.

Tests: `unitFlowAnnotation.test.ts` covers both direction rules.

### Who writes and who derives

- **Writing annotations:** A Format Controller's `refreshAnnotation` writes its format annotation one hop upstream onto its immediate source node in `formatAnnotationStore`, keyed by `nodeId::socketKey`. `findDockTarget` snaps the docked Format Controller to the nearest socket.
- **Unit lock states:** The Format Controller's unit lock state is derived live from the value arriving in `data()` together with `refreshAnnotation`'s check for an upstream Convert:
  - `lockedByConvert` activates when a Convert ahead dictates the Format Controller's from-unit.
  - `forwarding` activates when the incoming value already carries a unit, causing the dropdown to mirror that unit and lock because inherited units belong to the value and must be changed with Convert.
  - Only a Format Controller attached to a unitless value can freely author a new unit.
- **Reading annotations:** A hero row's `ValueDisplay` passes its `socketKey` and reads only that socket's annotation. `DisplayNode` calls `resolveDisplayAnnotation` ([[format-model]]), checking `getForNode`, then its output's `outAnnotation` (which for a passthrough equals its input's annotation), and finally `downstreamAnnotation`. An unannotated `UnitCell` renders in its own `display` unit (`formatCellWithDisplay` in `valueDisplayFormat.ts`), whereas an annotated `UnitCell` unwraps to the annotation's unit (which the Format Controller keeps synced with `display`). A card's own style selector takes priority over inherited annotations on united values: Convert's In and Out format dropdowns (`cardStyle`, `cardStyleAnnotation`) style the value while keeping its unit (so Integer displays `280 mi`), and on plain numbers the card's `render` applies directly.

### The resolver

The annotation walk runs in the core (`annotate.rs`, [[C130]] rustCore) over the core's cable graph. `annotationFacts.ts` extracts each node's facts from its JavaScript object: whether it is a Convert or Format Controller, per-output results of `annotationFor`, its node-level `annotation()`, whether it resolves and inherits, its passthrough selection and value keys, its Conduit lanes, its format carries, and each port's element family. `resolve_all` computes every port and node in one pass, memoizing each output and returning none on cycles.

- **`makeAnnotationResolver(editor)` (`unitFlow.ts`):** This helper runs the core walk on the first lookup and serves all subsequent lookups from the cached result.
- **`outAnnotation(nodeId, outKey)` and `inAnnotation(nodeId, inKey)`:** `outAnnotation` applies the per-node rule, and `inAnnotation` returns the `outAnnotation` of the cable's source port.
- **`downstreamAnnotation(nodeId, outKey)`:** This lookup follows cables forward, returning the annotation (resolved or own) of the first Format Controller consumer encountered, traversing pure passthroughs across their outputs, and stopping at any other node.
- **`valueOrigin(nodeId)`:** This lookup powers the popup's "Go to Source" navigation by walking upstream with the same relay rules. It steps through Format Controllers via `in`, through passthroughs via their selected branch or sole connected value branch (stopping when zero or multiple value branches are wired), or via the first connected input when no value keys are declared (such as Display). It stops at Convert, undetermined selectors, transforms, and source nodes, returning that node as the origin.
- **`sharedAnnotationResolver(editor)`:** This helper shares one resolver instance per editor for the current microtask and rebuilds it on the next microtask. It cannot be cached by connection version because annotations can change on any compute pass, while within one commit the graph stays fixed.
- **Frozen snapshots:** Walk outputs are frozen across every seed graph in three variants (`fixtures/core/annotations.json.gz`): as saved, with every third cable removed, and in reverse node order.

Tests: `coreAnnotations.test.ts` checks each output's annotation, governing downstream Format Controller, input annotation, and value origin after types settle; `annotate.rs` (solenoid-graph) verifies the Rust walk against those frozen snapshots; `unitCoercion.test.ts` tests the Format Controller lock states (`forwarding`, dictated by Convert, and refusing to re-author inherited units).

## A Frame's per-column format rides the value

`FrameColumn.format` travels downstream on the Frame object alongside `FrameColumn.unit`, rather than through the annotation resolver. During the input boundary's output step (the single seam crossed by every node's `data()` output, including inside composites; `stamp` in `nodeBoundary.ts`), each emitted Frame is stamped with that node's picks from `frameFormatStore`, memoized on Frame identity so backend upload caches still hit.

- Verbs that pass through or spread columns preserve `FrameColumn.format`, while columns built by a verb copy a source column's format only where they already copy its unit (such as nest and the Allocator's Allocation column).
- `frameFormatStore` is the sole persisted store, keyed by the node where the format was chosen; `format` on the Frame object is recomputed on every run and never saved.
- Readers check the local pick first and fall back to the carried format (`FrameDisplay.annFor` and the table popup's format row).
- Leaving the picker blank means no local override so the carried format displays, whereas selecting Auto is an explicit pick that overrides the carried format.

Tests: `frameColumnFormat.test.ts` tests stamping at the producer, overriding at a downstream node, carrying wherever verbs carry units, omitting from saves, and following renamed columns through the real coercion wrapper and engine.

## The one compute-time unit read

Code: `trigMode.ts`

A Math node's trig operation in **Auto** angle mode computes in degrees when its incoming value carries a `deg` format annotation from a producer emitting bare degrees (such as inverse trig in degrees; by contrast, a Triangle Solver angle column carries a real `deg` unit), detected via `makeAnnotationResolver.inAnnotation`. An angle carrying a real dimension is already stored in base radians, so `MathFXNode`'s unit-aware path computes directly on its base magnitude. Only a `deg` annotation switches Auto mode to degrees; a `grad` annotation computes as radians because the angle toggle has no gradian mode and requires Convert instead. `resolveTrigModes(editor)` runs from `processGraph` before the engine pull, stamps a transient `_resolvedAngleMode`, and returns only nodes whose resolved mode changed.

Tests: `trigMode.test.ts` verifies Auto mode in degrees after a `deg` producer, in radians after a plain source, and across a mixed list containing radian-tagged, degree-tagged, and bare cells.

## Related

How annotations render is defined separately in [[format-model]] and `formatModel.ts`. That spec covers the per-family Format Controller control truth table (hiding inapplicable controls completely rather than showing them disabled), the precision × style rule, and the advanced tier (grouping, negative styles, and K/M/B scaling), all verified against the full `SocketDataType` union by `formatModel.test.ts`.
