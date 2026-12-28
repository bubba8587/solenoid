---
aliases: ["Error values"]
tags: [spec, values]
---
<!-- [[C24]] arraySemantics, [[C25]] firstClassUnits, [[E20]] pointError -->

# Spec: Error values

Serves [[C24]] arraySemantics. This spec defines the mechanics of error values in Solenoid: error codes, the error guard, origin tracking, per-cell error propagation, loop detection, and model fuzzing. Semantic rules for `null`, NaN, Infinity, and per-context propagation live in [[value-semantics]].

Errors in Solenoid are first-class values. When a node fails to compute a result, it returns a tagged error object that travels along cables like any other value and displays as a red badge in the value box until an error-handling node catches it.

```mermaid
flowchart LR
    a["a card can't answer:<br>÷0 gives #DIV/0!"] -->|"the guard tags it:<br>origin = this card"| b["a downstream card"]
    b -->|"error in, the same error out;<br>its body never runs,<br>the origin is kept"| c["another card"]
    c --> d{"a card in SEES_ERRORS?"}
    d -->|"IFERROR"| e["catches it:<br>the fallback value goes on"]
    d -->|"any other card"| f["the error goes on,<br>a red badge on each card"]
```

## Errors are values

Code: `errorValue.ts`

- **Shape:** A `SolError` is a tagged plain object (`{ __solError: true, code, message, origin? }`) rather than a class instance, so it survives `structuredClone` and avoids cross-module `instanceof` failures.
- **Minting and testing:** `solError(code, message)` creates a `SolError`, and `isSolError(v)` tests for the tag.
- **Messages and explanations:** The `message` field holds a concise structural explanation (such as "Division by zero") suitable for a tooltip, while `ERROR_EXPLANATIONS` stores longer per-code text for inspection panels so badges and producer messages stay brief.

Tests: `errorValue.test.ts` ("SolError tagging") verifies that a tagged error round-trips through the error guard.

### The codes

Error codes follow Excel's `#CODE!` notation, expanded beyond Excel's seven codes with distinctions from SQLSTATE class 22 and OpenFormula Err:5xx. `SolErrorCode` defines the union of all eighteen codes.

The eighteen codes form a flat set, grouped below by failure category:

```mermaid
mindmap
  root(("SolError codes"))
    a number couldn't be had
      ["#DIV/0!"]
      ["#DOMAIN!"]
      ["#OVERFLOW!"]
      ["#CONV!: no convergence"]
      ["#SOLVE!: no root"]
    the wrong kind or shape
      ["#VALUE!"]
      ["#TYPE!"]
      ["#SHAPE!"]
      ["#UNIT!"]
      ["#POINT!: a position as an amount"]
    nothing there
      ["#N/A"]
      ["#NAME?"]
      ["#REF!"]
      ["#UNCALC!: a workbook formula never calculated"]
    what was typed
      ["#SYNTAX!"]
      ["#AMBIGUOUS!: D/M or M/D"]
    the engine
      ["#CIRC!"]
      ["#ERROR!: the catch-all"]
```

| Code | Meaning | Maps to |
|---|---|---|
| `#DIV/0!` | division by zero | Excel; SQLSTATE 22012; Err:532 |
| `#N/A` | no data, or a lookup miss | Excel; SQLSTATE 02000 |
| `#DOMAIN!` | an input outside a function's domain, such as √−1 | splits Excel's #NUM!; SQLSTATE 2201E / 2201F; Err:503 |
| `#CONV!` | an iterative solver did not converge (IRR) | splits Excel's #NUM!; Err:523 |
| `#OVERFLOW!` | a finite computation whose true result exceeds the float type (2^5000), or a generator asked for more elements than its cap | splits Excel's #NUM!; SQLSTATE 22003; Err:512 |
| `#SYNTAX!` | formula text did not parse, or a required setting or pick is blank ([[D86]] blankRoles, [[input-roles]]) | splits Excel's #VALUE!; Err:516 |
| `#VALUE!` | wrong type, or operand misuse | Excel; SQLSTATE 22018 |
| `#TYPE!` | the wrong element type for the operation | Solenoid only; Excel folds it into #VALUE! |
| `#SHAPE!` | a list or matrix dimension mismatch | no Excel scalar equivalent; nearest is #SPILL! |
| `#UNIT!` | incommensurable units in an operation (same element type, incompatible dimension; the core's `unit_value.rs`) | Solenoid only |
| `#POINT!` | a position (such as a date or temperature reading) used as an amount: adding two points, scaling a point, or summing points ([[E20]] pointError; `point_error`, `point_refused`) | Solenoid only; Excel returns a number |
| `#NAME?` | an unknown name | Excel; Err:525 |
| `#REF!` | a dangling reference | Excel; Err:524 |
| `#CIRC!` | a circular dependency | Err:522; Excel only warns |
| `#UNCALC!` | a formula saved in an Excel workbook without a cached result, read by Local File or Web Source ([[live-connections#Excel workbooks]]); Excel's `#GETTING_DATA` also maps to this code | Solenoid only; ERROR.TYPE 8, matching Excel's #GETTING_DATA |
| `#SOLVE!` | the Equation node found no root (the core's `nodes/formula.rs`) | Solenoid only |
| `#AMBIGUOUS!` | a date string that could be interpreted as either D/M or M/D (`parse_date` in the core's `excel_criteria.rs`, through `parseDate` in `nodes/dateSerial.ts`) | Solenoid only |
| `#ERROR!` | an unexpected internal failure; the guard's catch-all | Err:517 |

An input that takes only whole numbers answers a fraction with `#VALUE!`, since a fraction is the right type and not a value the input can use, and a number outside its range with `#DOMAIN!`. A function that Excel has follows Excel instead: it drops the fraction where Excel does (`FACT(2.5)` is 2), and answers `#DOMAIN!` where Excel answers `#NUM!` (the bitwise functions).

Error-catching behavior follows three rules:

- The IFERROR node catches every error code, whereas the IFNA and ISNA nodes match only `#N/A`.
- The IFERROR node catches errors per cell inside lists, Frames, and Cubes, including nested cells.
- Over a Frame or Cube, the IFERROR node accepts a single fallback value. In any column whose type does not match that fallback (such as text in a number column), the caught cell becomes `#TYPE!` instead so columns never mix value families ([[B17]] typedValueModel).

Tests: `errorValue.test.ts` ("error consumers") verifies that IFERROR catches every code and IFNA catches only `#N/A`, including per cell over a list.

### The guard

The error guard wraps every node's `data()` call inside the graph core's input boundary (see [[compute-pass]], "The error guard", for the call sequence):

- **Error short-circuiting:** When any input carries an error, the guard forwards that error to every output without running the node's `data()` method.
- **Uncaught exceptions:** When `data()` throws an ordinary exception, the guard converts it into a local `#ERROR!` so one failing node cannot abort a recompute pass.
- **Thrown `SolError` instances:** When a verb or node throws a `SolError` (for example, to report a missing column or invalid shape), the guard preserves its code and message.
- **Result mirroring:** The guard mirrors the error into `cachedResult` so the value box displays the red code badge via `ValueDisplay`, with the structural message as its tooltip.
- **Figure clearing:** On figure cards, the guard also writes the error to `cachedChart` and clears `cachedPayload` to `null` so the card never continues showing its last good figure.

Tests:

- `errorValue.test.ts` ("the error guard") verifies that an error input propagates to every output without running the node, a throwing `data()` becomes `#ERROR!`, a thrown `SolError` preserves its code and message, and a figure card clears its last figure.
- `errorIntegration.test.ts` verifies that an error travels along a cable through a real editor and engine into a downstream computation.

### Nodes that see raw errors

`SEES_ERRORS` (`crates/solenoid-graph/src/boundary.rs`) lists node classes by constructor name whose `data()` receives raw error values instead of short-circuiting ([[C24]] arraySemantics):

- **IFERROR and the IS-check nodes:** These nodes inspect or recover from errors directly.
- **IF, IFS, SWITCH, and CHOOSE:** These branch nodes propagate errors only from the selector or the selected branch, matching their formula equivalents ([[D122]] branchCardsSeeTheirTest; formula dispatch in [[formula-language#The dispatch ladder]]). IF checks its condition (per cell over a list of conditions), CHOOSE checks its index, SWITCH checks its input value and any case reached before the match, and IFS checks each condition up to the first TRUE condition. An error on an untaken branch never reaches the output.
- **Conduit and CableSwitch:** These nodes route lanes independently, so short-circuiting all outputs on one errored input would corrupt sibling lanes.
- **Display:** The Display node reads `cachedValue` rather than the `cachedResult` field mirrored by the guard, so it must run on raw errors to display the badge and forward the error on `out`. Most other nodes render `cachedResult` and already show propagated errors; only the minority rendering `cachedValue`, `cachedList`, or `cachedText` need this handling.
- **Report and Note:** The Report node's inline references behave as independent lanes, and the output-only Note node is listed to keep its read path uniform.
- **Composite and its output marker:** A Composite acts as a subgraph boundary. Incoming errors cross into member nodes, where each member's own guard applies, so an inner IFERROR node catches the error and unrelated lanes preserve their values just as in an unpacked graph. Because the output marker has no outputs of its own, short-circuiting it would turn an arriving error into a blank.
- **Chart:** The Chart node is a figure sink that renders an errored input as an empty figure and never emits a `SolError` on its `chart` socket, because every downstream consumer of a `chart` socket expects a chart object.

Tests:

- `errorValue.test.ts` verifies that an error consumer receives raw errors and that a Chart node given an error returns an empty chart.
- `errorIntegration.test.ts` verifies that a Display node shows an error in its value box, forwards it, and causes a downstream ISERROR node to report TRUE.
- `nodes/branchErrors.test.ts` verifies that each branch node with an error in an untaken branch returns the taken branch, returns the error when it occurs in the test or taken branch, and matches its formula equivalent.

### Producers and provenance

A node returns `solError(...)` for actual failures and reserves `null` strictly for legitimate blanks.

Every error records the node where it started in its `origin` field, and that origin never changes as the error flows downstream. An error with no traceable origin is tagged with the first node where it appears:

- **Origin fields:** Each `origin` stores `nodeId`, `nodeName` (the node's title, or its type name when untitled), and `inputSlot`, which is set only when the origin was tagged at a relay rather than where the error was minted.
- **Node-level provenance:** Provenance records the producing node rather than a row index, because row indices become stale after the first downstream sort or filter.
- **Write-once tagging:** The guard sets `origin` at the minting node or at the first relay that observes an untagged error, and never overwrites an existing origin, so chains of passthrough nodes still point back to the original producer.
- **Per-cell tagging:** Per-cell errors inside lists or Frame-shaped outputs receive `origin` tags just like scalar errors, while cells that are already tagged keep their existing origin.
- **Performance:** Tagging copies only containers that change and returns clean values untouched, keeping the error-free path zero-cost. Within one output, every cell holding the same untagged error shares a single tagged copy (so a 100k-cell column of `#DIV/0!` allocates one error object rather than 100k), and distinct errors tag in time linear in the number of cells ([[engineering#Performance]]).

Tests: `errorValue.test.ts` ("SolError origin") verifies origins on minted, thrown, and relayed errors, origin preservation across passthroughs, per-cell tagging in lists and Frames, shared copies for repeated errors, and linear scaling across distinct errors.

## The value model inside containers

Lists, matrices, and Frames carry three distinct kinds alongside ordinary values ([[C24]] arraySemantics):

- A first-class `null` represents a missing value; it renders as `null`, is skipped by aggregators, is dropped by Filter's predicate, and propagates through element-wise math.
- Per-cell `SolError` values propagate through operations.
- A first-class logical value belongs to the blue socket family (TRUE/FALSE) and converts to and from 1/0.

The core and UI layers support these container kinds consistently:

- The core implements container rules through `for_aggregate` (`value_kinds.rs`, skipping `null` and propagating errors) and Kleene logic (`kleene_and`, `kleene_or`).
- `FrameColumn` supports a `logical` column type and per-cell errors, and the table popup edits number, text, date, and logical columns.
- `IS.TEST` (including ISNULL and type checks) evaluates per cell to any depth, including inside Frames.
- Saving requires no new format because computed values regenerate on load, and Frame Input's logical and `null` cells round-trip through `frameText`. In the popup grid, an error cell displays its code as text rather than as a badge.

### Element-wise math tags per-cell errors the same as scalars

Any condition that produces a tagged error at scalar rank (division by zero gives `#DIV/0!`, a domain miss gives `#DOMAIN!`, and overflow gives `#OVERFLOW!`) produces the same error tag per cell inside a list. No node may collapse a per-item error to NaN or null.

- Element-wise broadcasters use `broadcast_err` (`crates/solenoid-core/src/nodes/kit.rs`) over `each`, the shared item loop whose element function can return an error value.
- The Arithmetic, Math (MathFn), TwoInputMath (LOG), Standardize, and Fisher nodes use `broadcast_err`, while the Convert node achieves the same behavior through `broadcast_unit` (`nodes/units.rs`).
- The `broadcast` form (`broadcast_num` in `nodes/scalar.rs`, along with copies in `nodes/date.rs` and `nodes/docs.rs`) also avoids collapsing to NaN by passing every result through `guard_finite`, which converts any NaN result into a per-cell `#DOMAIN!`. Only a function explicitly returning null leaves a cell blank.
- Whole-node errors, such as an incommensurable unit choice on the Convert node ([[C25]] firstClassUnits), remain a single error value at every rank.

### The per-cell contract and the non-finite guard

Every element-wise broadcaster (`broadcast_err`, the `broadcast` copies, and `broadcast_unit` under `crates/solenoid-core/src/nodes/`; `eval.rs` `broadcast_call` and the formula operators; `nodes/logic.rs` `broadcast_el`) applies one ordered rule per output cell before running the operation:

1. If any operand is a `SolError`, return the first error in argument order unchanged.
2. Otherwise, if any operand is `null`, return `null`.
3. Otherwise, run the computation.

**Error beats missing.** When a cell combines an error and a missing value, the error takes priority and passes through unchanged, never converting into text, NaN, or `[object Object]`. Checking for missing values first would hide real failures as blanks or stringified objects. The same priority binds any node that reads settings and inspects a list for errors ([[input-roles#Where the check goes]]).

- Every broadcaster zips ragged lists to the longest input length, treating padded positions as `null`. Non-numeric families (such as text, whose output can belong to another family) also use `broadcast_err`: their bodies can return any value, and only numeric results pass through the non-finite guard.
- The shared helper is `short_circuit` (`nodes/kit.rs`), which implements the full rule. For Kleene logic, `broadcast_el` checks errors only and passes `null` to its logical function. List cells therefore behave identically to scalars and ragged pads: `[1, #DIV/0!, 3] + 10` preserves the error, and `[1, null, 3] + 10` produces `[11, null, 13]`. `broadcast_call` skips the `null` short-circuit for predicates whose traits declare `inspects_null` (such as ISBLANK and ISNUMBER) because those functions need to observe blank cells.

**`guard_finite`** (in the core's `value_kinds.rs`) ensures that numeric computations never emit bare NaN or unintended Infinity values. It inspects each result alongside its inputs:

- Any NaN result becomes `#DOMAIN!`.
- Any ±Infinity result produced from all-finite inputs becomes `#OVERFLOW!` (a dedicated code split out from Excel's #NUM!, ERROR.TYPE 6).
- Any ±Infinity result when at least one input was already infinite passes through unchanged, because the Constant node's ∞ is a real value (∞ + 5 = ∞, 2 × ∞ = ∞, 5 / ∞ = 0).

Guarded producers and non-finite edge cases follow these rules:

- `guard_finite` runs at each producing operation so Expression's `tag_result` can trust the result. Guarded core producers include element-wise broadcasters (`guard_finite`, `nodes/kit.rs`), formula operators, broadcast and range calls, statistics kernels called by nodes (`aggregate`, `percentile`, `quartile`, `pearson`, `covariance`, and `regression`), the Frame aggregation path (`guard_agg`, `frame_verbs.rs`), and the native engine's result normalizer (frameBackend).
- A kernel with its own documented non-finite convention (such as a quiet null, a tagged error, or IMDIV's `cx(NaN, NaN)`) is a deliberate alternative rather than an exemption ([[C24]] arraySemantics).
- Both engines mask non-finite join keys so they never match in a Join. During grouping, deduplication, and windowing, +∞, −∞, and NaN form three separate keys, and none of them matches in a Join: merging them into one bucket would conflate values distinguished elsewhere, and two rows that overflowed do not represent equal values ([[C24]] arraySemantics).
- The Expression node trusts the guard: an intentional ∞ passes through, and any stray NaN becomes `#DOMAIN!`. `0^0 = 1` matches JavaScript and Polars rather than Excel's #NUM! (`parity: false` on the pow leaf).

**Scalar reads** use `readInput(wired, literal)` (`shared.ts`) for data inputs so a wired `null` propagates instead of falling back to the literal. Configuration inputs (such as base, digits, order, and counts) retain their defaults. Full input-reading rules are in [[value-semantics#Reading an input]].

Tests:

- `broadcastContract.test.ts` verifies `readInput` (unwired falls back to literal, wired 0 wins, wired `null` propagates), the formula broadcasters' per-cell rules for calls, unary minus, and percent (with ISBLANK still observing blanks), and `2^5000`, `EXP(1000)`, and `0^0` in formulas.
- `readInputSweep.test.ts` enforces the zero-floor ratchet against unsafe fallback reads across `nodes/*.ts`.

### Producers of each code

- **Finance nodes:** IRR, RATE, and XIRR return `#CONV!` when iteration does not converge (for example, all-positive cash flows have no IRR). The TVM node returns `#SOLVE!` via Equation's numeric fallback when no rate balances all-same-sign cash flows. IRR stays blank when wired with too few points. MIRR returns `#DIV/0!` when no flow is negative (nothing was invested), answers −1 when no flow is positive (everything is lost), as Excel does, and returns `#OVERFLOW!` on overflow.
- **Scalar nodes:** Combinatorics returns `#DOMAIN!` for out-of-domain arguments and `#OVERFLOW!` when the result exceeds float range.
- **Convert node:** Convert returns `#N/A` for an incommensurable unit choice and `#OVERFLOW!` on overflow.
- **Statistics nodes:** Correl, Standardize, Forecast, and Regression return `#DIV/0!` on zero variance. Fisher and Percentile return `#DOMAIN!` on out-of-domain inputs. Rank, PercentRank, and FIND return `#N/A` when nothing matches.
- **Cast and text nodes:** Parse failures return `#VALUE!`.
- **Date nodes:** DATEVALUE and TIMEVALUE return `#VALUE!` for unparseable non-empty text, while blank inputs stay blank.
- **Matrix nodes:** Singular matrices return `#DIV/0!`, and non-conformable or non-square matrices return `#SHAPE!`.
- **List nodes:** INDEX returns `#REF!` when out of range and stays blank when no list is wired. XLOOKUP and XMATCH return `#N/A` on a miss; when a list of lookup values spills, each miss produces `#N/A` in place and XLOOKUP's If-not-found applies per element, while an unwired XMATCH stays blank. The 1-D Filter node never errors on shape; an error cell fails its condition and exits via Dropped.
- **Expression node:** An unparseable formula returns `#SYNTAX!`, while an empty formula stays blank.

The only remaining deliberate null-on-failure sentinels are the discrete-distribution pmf and cdf helpers (`binom_pmf`, `binom_cdf`, `hypgeom_pmf` in `crates/solenoid-core/src/dists.rs`), where an argument outside the distribution's support is blank by design rather than a failed computation. A `broadcast` or `.map` over a list preserves per-item `null`s, while only a scalar result becomes a `SolError`. `Displayable` (`standardNode.tsx`) includes `SolError`, so any producer built with `makeNodeComponent((n) => n.cachedResult)` renders the error badge automatically.

Tests: `errorValue.test.ts` ("error producers") verifies scalar division by zero, domain misses, XLOOKUP and XMATCH misses, and Expression, pairing each failure case with a succeeding case; Filter, the finance solvers, MIRR, Combinatorics, INDEX, and Convert are frozen in `fixtures/core/nodes/`.

## Detect and recover: one notion of error

Detection and recovery form a 2 × 2 matrix across missing values (`null`) and errors (`SolError`):

| | missing | error |
|---|---|---|
| **detect** | ISNULL (per cell, deep) | ISERROR (`isSolError`), ISNA |
| **recover** | Fill (`FillNode`: constant, ffill, bfill, mean, median, mode, interpolate, drop, coalesce) | IFERROR, IFNA (per cell) |

Solenoid maintains a single definition of error so ISERROR and IFERROR never disagree on the same cell and non-finite numbers never receive inconsistent treatment across nodes:

1. A tagged `SolError` is the sole definition of an error, so ISERROR and IFERROR match the exact same values (`isSolError`). A bare NaN is not an error; `guard_finite` classifies non-finite results upstream so untagged NaNs never reach these nodes.
2. A `null` value is never treated as an error. It passes through IFERROR and IFNA untouched and is handled by Fill instead. A genuine "not found" result (such as an XLOOKUP miss) is a tagged `#N/A`, never `null`.
3. The `#N/A` check lives in one place—the `IFNA | ISNA` arm of `error_handler` (`crates/solenoid-core/src/excel_functions.rs`)—shared by ISNA and IFNA so they cannot diverge.
4. Any error consumer reading a wired input that may be `null` uses `readInput` rather than `inputs.x?.[0] ?? literal`, which would mistake a delivered `null` for an unwired slot and hide the missing cell.

```mermaid
flowchart TD
    cell["a cell"] --> k{"what is it?"}
    k -->|"null: missing"| m["ISNULL detects it;<br>Fill recovers it;<br>IFERROR passes it by"]
    k -->|"a SolError"| e["ISERROR detects it;<br>IFERROR recovers it;<br>Fill passes it by"]
    k -->|"a value"| v["none of them touch it"]
```

The Fill and IFERROR nodes split responsibilities cleanly: Fill never alters errors, and IFERROR never alters `null`. Fill's `coalesce` operation mirrors IFERROR's recovery shape for `null` across any number of inputs:

- FillNode's Else rows are extensible (`e0`, `e1`, and so on, using CHOOSE-style `valueKeys` round-tripping).
- For each position, the first non-null value from List followed by each Else input wins.
- A typed literal on an unwired Else row acts as a broadcast last-resort constant.

The IS-check nodes return real logical values, and each records the error it inspected for the explanation panel. ISNULL tests per cell across lists and matrices: a wired `null` returns TRUE, any value or error returns FALSE, and an unwired ISNULL has nothing to test and returns blank. ISBLANK also tests per cell, matching the ISBLANK formula over a list ([[C17]] shareImpl).

Tests: `errorValue.test.ts` ("error consumers") verifies that `null` passes through IFERROR and IFNA, IFNA catches only `#N/A` across a list, a bare NaN is neither detected by ISERROR nor caught, and ISNULL and ISBLANK evaluate per cell.

## Shape errors are part of this system

Central input coercion runs inside the error guard within the graph core's input boundary. A narrowing failure produces a shape error that the guard converts into a tagged `#SHAPE!`, and a `ShapeError` thrown directly by a node's `data()` is matched by `e.name` in the same way. Dimension mismatches therefore render the error badge and propagate through the standard error path without a separate shape-error mechanism.

All shared result displays (`ValueDisplay`, `TableDisplay`, `FrameDisplay`, and the collapsed GroupNode readout) accept a `SolError` in `cachedResult` and render the error badge instead of crashing. Every new custom result display must include an `isSolError(v)` branch up front.

Tests:

- `errorValue.test.ts` verifies that a thrown `ShapeError` becomes `#SHAPE!` rather than `#ERROR!`.
- `errorIntegration.test.ts` verifies that wiring a 2×2 table into a scalar number input produces `#SHAPE!` on the consumer.

## A formula node keeps both signals

The Expression, LAMBDA, MAP, BYROW, BYCOL, MAKEARRAY, REDUCE, and Filter nodes emit two signals when evaluation fails:

- **Inline authoring hint:** Each node sets a rich `cachedError` string on the card (such as `Shape mismatch (3×2 vs 2×2)`) and leaves `cachedResult` as `null` so the card displays the detailed inline message.
- **Downstream error value:** Each node returns a propagating `SolError` whose code matches the failure (`#SYNTAX!` for an invalid formula, `#VALUE!` for arity or evaluation failures, `#NAME?` for an invalid parameter, `#SHAPE!` for dimension mismatches, and `#OVERFLOW!` for size overflow), carrying its message as a tooltip downstream.
- **Blank formulas:** An empty formula stays `null` as a legitimate empty result rather than an error.

Tests: `errorIntegration.test.ts` verifies that a broken LAMBDA carries `#NAME?` along its cable into MAP.

## `#CIRC!` is engine-level, not a producer

Because the pull-based DataflowEngine resolves a node's inputs recursively before invoking its `data()`, a dependency cycle would cause `engine.fetch` to deadlock rather than throw. To prevent deadlocks, the compute pass identifies all cycle members up front using Tarjan's strongly connected components algorithm (`loopMembers` in the graph core, matching components of two or more nodes plus self-loops) and seeds every output of those members with `#CIRC!` (`seedLoops`, [[graph-core#The graph walks and the pass]]).

Downstream nodes then read seeded cycle members directly from the cache instead of recursing into the loop, allowing them to compute normally and display the propagated `#CIRC!`. Only actual SCC members are seeded; seeding their descendants would overwrite their own computations. The connection guard already prevents self-loops at connection time, while multi-node loops are handled here.

Every pass type seeds loops using the same rule:

- A targeted topology pass triggered by adding a cable that closes a loop resets downstream state without traversing the loop before seeding.
- An additive pass over pasted nodes that form a loop detects the cycle fresh instead of relying on a loop set cached by an earlier pass.
- A pass awaiting a slow node (such as a Script in its Worker or a Web Source) when a new cable closes a loop meanwhile seeds the new loop members before fetching into them so the pass still settles.

Tests:

- `errorIntegration.test.ts` verifies that `loopMembers` flags only loop members, nodes downstream of a loop display the propagated `#CIRC!`, and nodes outside the loop compute normally.
- `circularReset.test.ts` verifies that each pass type above settles with `#CIRC!` on the loop members.

```mermaid
flowchart LR
    x["A"] --> y["B"]
    y --> x
    y --> z["C, downstream"]
    seed["seedLoops: #CIRC! on A and B,<br>before any fetch"] -.-> x
    seed -.-> y
    z --> show["C computes from the cache<br>and shows the propagated #CIRC!"]
```

## Per-cell errors surface through a bounded scan

The error sink backing the Problems panel (`_errorSinks`, `errorValue.ts`) and `modelFuzz.badValue` detect per-cell errors inside lists, matrices, and Frames in addition to top-level `SolError` values. The node boundary scans outputs via `find_cell_error` (`findCellError` in the graph core's `boundary.rs`), while `modelFuzz` uses `sampledCellIndices` (`errorValue.ts`) with the same cap. Because scanning every row and column of every node on every pass is too expensive, each container scan checks a fixed head (`CELL_SCAN_HEAD` = 64) plus evenly strided tail samples (`CELL_SCAN_STRIDE_SAMPLES` = 32), giving a constant per-container bound with matrix rows recursing under the same bound.

```mermaid
flowchart LR
    c["a container of N cells"] --> head["cells 0 to 63:<br>always checked"]
    c --> tail["the rest:<br>32 evenly strided samples"]
    head --> found{"an error?"}
    tail --> found
    found -->|yes| rep["reported to the sinks"]
    found -->|no| ok["clean (a lone bad cell<br>between strides can slip by)"]
```

- A whole-column error (the common case for a failing transform) is always caught within the head.
- A single bad cell past the head that falls between stride points can be missed, which is the accepted trade-off for constant-time scanning per output.
- `modelFuzz` reuses the same bound (`badValue` → `collectFinite` / `sampledCellIndices`), and `null` cells are ignored because missing values are valid data.

Tests: `cellErrorScan.test.ts` verifies the scan bound (checking every index when a container fits in the head, and head plus strides when larger), top-level and nested error detection in lists, matrices, and Frame columns, whole-column error detection in large lists, and the expected miss of a single cell between strides.

## Literal sources: coercion happens at the value boundary

Input nodes never rewrite keyed text; raw storage and computed values remain separate.

- **Frame Input:** Frame Input stores a raw `FrameSource` in `frameText`, recording `{name, type, cells: string[]}` plus optional `unit?` and `expr?` fields per column exactly as typed. At compute time, the Frame Input node derives a typed `FrameValue` (`frame_input`, `nodes/docs.rs`)—including booleans and date serials—using `parse_frame_source` and `derive_column`, which coerces each cell through `frame_cell_of` (the core's `coerceFrameCell`). In TypeScript, `parseFrameSource` and `frameSourceToText` load and save editor state, while `frameFromInputText = deriveFrame ∘ parseFrameSource` provides the card's shape. Legacy typed-`values` JSON and legacy CSV still parse with raw cells preserved.
- **Computed columns:** A column can be computed from an inline `expr` that invokes a wired λ by socket name ([[literal-input-editors]]). `frame_input` evaluates computed columns in dependency order, rejects cycles with `#REF!` ("Circular computed columns"), and carries the source unit onto the derived column. `FrameInputNode.data()` caches the result by the identity of its text and wired λs. Row reference rules (bare column names for whole columns, `@` for the current row, and bracket references; [[C22]] rowFormulaRefs) live in `eval::column` so Frame Input and the Computed Column node stay identical. The popup edits definitions through the live-commit seam (`tablePopupStore` `SourceCommitRefresh` / `onCommitSource`), where blur or selection triggers a real engine recompute and refreshes the open popup.
- **Preserving `FrameColumn.raw?: string[]`:** Source Frames store each cell's pre-inference text in `FrameColumn.raw?: string[]`. `inferColumn` populates it for CSV, Web, and Import Frames, and `deriveFrame` copies Frame Input's cells. Any transform that alters rows or values must keep `raw` row-aligned by remapping or dropping it: Slicer and Get Row remap `raw` to surviving or selected rows, while relational verbs that reorder or rewrite cells and Add Column's replace mode drop it ([[frame-verbs]]) so the Source view never misaligns.
- **Table Input:** Table Input follows the same separation. `tableText` stores raw text, and `table_raw_cells` and `table_input` (`crates/solenoid-core/src/nodes/matrix.rs`) derive the typed matrix through `frame_cell_of` (the core's `coerceFrameCell`: blank → null, invalid number or date → NaN, invalid logical → null). The grid popup edits raw cells directly through `onSaveRaw` rather than round-tripping through parse and serialize. A single `dataType` SegToggle (number, text, date, logical) retypes the output socket in place via `retypeOutputCables`.

The popup's Source and Formatted views, Form view fields, cell affixes and suggestions, and CSV view rules are specified in [[table-popup]].

## Model fuzzing

`runModelFuzz()` (`modelFuzz.ts`) searches for plausible user inputs that cause downstream errors. It perturbs every leaf source in the main graph—each unwired Slider Input and each unwired number or text Value Input—across 120 samples (`SAMPLES_PER_LEAF`) and scans the downstream cone (`downstreamClosure`) after each targeted recompute.

- **Samples:** Sample values come from a fixed-seed generator (`mulberry32(0x5EEDF022)`) so runs are reproducible and a clean run is repeatable. Input types are never fuzzed. Numeric samples are always finite, starting with fixed edge values (0, ±1, ±0.0001, ±100, ±1e6, 1e-8) followed by random magnitudes from roughly 0.001 to 1e6 with random signs. String samples start with awkward inputs (empty, whitespace, emoji, 200 characters, a newline, "50%", "1,234.56", and similar cases) followed by random printable ASCII.
- **Failure criteria:** A node counts as a finding when any cached result field (`cachedResult`, `cachedValue`, `cachedString`, `cachedText`, `cachedList`, `cachedMatrix`, `cachedHeaders`, checked generically without a per-class allowlist) contains a tagged error, a leaked NaN (reported as `#VALUE!`), or an infinity (reported as `#OVERFLOW!`). Because `guard_finite` blocks bare non-finite outputs, any leaked non-finite is flagged, whereas `null` is a valid missing value and never a finding. Lists, matrix rows, and Frame columns use the bounded scan (`sampledCellIndices`) because scanning runs on every downstream node for every sample. Expect nodes are excluded because the fuzzer intentionally sends out-of-range values that Expect exists to reject. Findings are deduplicated by node and error code.
- **Clamp suggestions:** For error codes that min/max bounds can plausibly prevent (`#VALUE!`, `#OVERFLOW!`, `#DOMAIN!`, `#DIV/0!`, `#CONV!`, excluding structural codes like `#REF!` or `#NAME?`), the finding suggests splicing a Clamp node before the failing node's first number or number-list input. Across all clean samples, the fuzzer records the range of values arriving on that input and seeds the Clamp bounds when the recorded finite range is non-degenerate (min strictly below max); a single-point range seeds no bounds so it does not pin the input. This suggestion is heuristic because a Clamp enforces only outer bounds and cannot exclude an invalid interior point.
- **Execution lifecycle:** The entire sweep runs inside a single compute bracket (keeping the compute curtain active between per-sample passes) and inside the rebuild gate (allowing sampled passes to run in manual-calc mode while suppressing Alert and Expect triggers). Every leaf's original value is restored and recomputed on every exit path.
- **Splicing Clamps:** `insertClampBefore(nodeId, socketKey, bounds?)` splices a Clamp node onto the cable feeding that input (doing nothing if unwired), positioned midway between the two cards and 60 units above, with the suggested bounds written as min and max literals. Unwired min and max inputs read those literals so the Clamp arrives preconfigured rather than acting as a pass-through.

Tests: `clampSeeding.test.ts` verifies the pure helpers behind Clamp suggestions (`collectFinite`, `extendSafeRange`, `boundsFromSafeRange`) and leaf-source classification. The full sweep requires the canvas view, which is unavailable in the unit test environment.

## Enforcement

The **Errors, Null & Logic** seed (`seedGraphs/null-and-logical.json`) exercises the error codes end to end:

- Each row wires a producer for a code from the set current when the seed was authored through a Display node into an ISERROR node, verifying badge rendering, propagation, and error explanation.
- `#ERROR!` is noted in the seed as the unreachable internal catch-all, and `#TYPE!`, `#UNIT!`, and `#SOLVE!` are not toured in this seed.
- The `#CIRC!` row creates a cycle through an upside-down Conduit node.

Tests:

- `errorSeed.test.ts` loads the seed JSON, executes it through a real editor and engine using the full compute pass (coercion, guards, and loop seeding), and checks that every ISERROR node reports its row's expected code and every preceding Display node renders the badge, ensuring a wrong socket key or silent null fails CI rather than displaying blank in the app.
- `seeds.test.ts` validates the seed's structure.
