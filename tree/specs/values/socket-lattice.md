---
aliases: ["Socket lattice"]
tags: [spec, values]
---
<!-- [[C137]], [[C136]] -->
<!-- [[C10]] socketLattice, [[C139]] mathlibLaws -->

# Spec: Socket lattice

Serves [[C10]] socketLattice: type separation and dimensional flow derived from the family × rank product. This spec defines legal socket connections, wildcard adoption, type settlement, and InlineCast behavior; `docs/socket-reference.md` provides the per-variant reader reference with each socket's dot shape and color.

Every socket carries a type (`SocketDataType`, `sockets.ts`) that determines which cables can connect. The Rust graph core owns the connection rules (`crates/solenoid-graph/src/lattice.rs`, [[graph-core#Phase D: the graph's derived state]]), while `sockets.ts` reads those tables and supplies colors and labels:

- **Element families:** Element families never cross automatically. Crossing families requires an explicit Cast node, with `logical ↔ number` as the single automatic bridge.
- **Dimensional rank:** Values widen upward across ranks—scalar, list, matrix, Frame, and Cube—because widening preserves all information. Narrowing requires dropping or selecting data and therefore requires an explicit node rather than an automatic cable conversion.
- **Derived from the product:** Legal connections are derived from the family × rank product rather than listed pair by pair.
- **Honest output types:** Every node declares the actual type it produces; any node whose output type depends on upstream data declares a wildcard and adopts the incoming type (req. 8) ([[B17]] typedValueModel).

The table below maps every socket type by element family and rank (a combo accepts a scalar or a list, and wildcards carry no element family):

```mermaid
block-beta
    columns 5
    h0["family / rank"] h1["scalar"] h2["list"] h3["combo"] h4["matrix"]
    f1["number"] n0["number"] n1["list"] n2["numlist"] n3["table"]
    f2["string"] s0["string"] s1["strlist"] s2["strcombo"] s3["strtable"]
    f3["date"] d0["date"] d1["datelist"] d2["datecombo"] d3["datetable"]
    f4["complex"] x0["complex"] x1["complexlist"] x2["complexcombo"] x3["complextable"]
    f5["logical"] l0["logical"] l1["logicallist"] l2["logicalcombo"] l3["logicaltable"]
    f6["wildcards"] w0["any"] w1["anylist"] w2["anycombo"] w3["anytable"]
    f7["wider wildcards"] w4["anydata: up to a matrix"]:2 w5["trueany: anything"]:2
    f8["tables"] t0["frame"]:2 t1["cube"]:2
    f9["objects"] o0["lambda"] o1["chart"] o2["document"] space
    classDef head fill:none,stroke-width:0px,font-weight:bold
    class h0,h1,h2,h3,h4,f1,f2,f3,f4,f5,f6,f7,f8,f9 head
```

Within any single family (shown below for number; string, date, complex, and logical follow the same structure), values flow along any chain of solid arrows, whereas the dotted narrowing arrow permits only a single checked step and never composes into chains ([[#The shape of what connects]]):

```mermaid
flowchart LR
    s["scalar<br>number"] --> c["combo<br>numlist"]
    s --> l["list<br>list"]
    l <--> c
    c -.->|"narrows: a singleton<br>collapses on arrival"| s
    c --> m["matrix<br>table"]
    l --> m
    m --> f["Frame"]
    f --> k["Cube"]
```

Element families stay isolated except for the bidirectional bridge between logical and number at every rank:

```mermaid
flowchart LR
    num["number family"] <-->|"0 and 1, FALSE and TRUE"| log["logical family"]
    str["string family"]
    date["date family"]
    cx["complex family"]
    cast["a Cast card"] -.->|"the only other way across"| str
```

## The shape of what connects

Serves [[C139]] mathlibLaws and [[C10]] socketLattice. `accepts` combines three kinds of edges, of which only widening composes transitively:

- **Widening (solid arrows and the logical ↔ number bridge):** Over concrete types, widening is a reflexive and transitive order (every type connects to itself, and if A reaches B and B reaches C, then A reaches C), so chaining passthrough nodes never unlocks a connection forbidden to a direct cable. It is a preorder rather than a partial order because distinct types can reach each other in both directions (a list and its family's combo, logical and number at each rank, and `logicaltable` and `table`). The name "lattice" is conventional and does not imply that every pair of types has a join.
- **Narrowing (dotted arrow from a combo, including `numlist`, to its family's scalar):** Narrowing is a checked runtime step. The connection is permitted because a combo can hold a single element, which the input boundary collapses to a scalar while rejecting multi-element values (req. 4). Checked narrowing steps do not compose: `list` reaches `numlist` and `numlist` reaches `number`, yet `list` does not reach `number`.
- **Wildcards:** Because a wildcard represents an unknown type, it accepts more inputs than any concrete type and does not compose transitively (`anydata` reaches `any` through `number`, not directly).

The formal order and path-agreement properties are pinned by core tests:

- **Preorder property:** Across the 25 concrete types, removing the seven narrowing edges yields a reflexive, transitive preorder (mathlib's Preorder class in `Mathlib/Order/Defs/PartialOrder.lean`). With those seven edges included, exactly 11 chains fail to compose—each a narrowing step following a widening step. `widening_is_a_preorder_and_narrowing_does_not_compose` (`crates/solenoid-graph/tests/lattice.rs`) verifies this property and names all seven narrowing edges.
- **Path agreement of arrival coercion:** Whenever a value can reach a target type by two widening routes (for example, list → matrix → Frame versus list → Frame directly), arrival coercion produces the same value on both paths because both treat a list as a single row (req. 5). Every family's matrix rung shapes arriving values identically to number's `table` so a scalar wired into a `strtable` input becomes a 1×1 matrix just as it does through a list socket ([[#Enforcement]]).
- **Documented exceptions:** Routes crossing the logical ↔ number bridge do not agree with direct routes because the bridge is intentionally lossy (`5` passing through a logical socket becomes `TRUE` and returns as `1`). Similarly, a Frame passed into a Cube retains column type metadata that a raw value converted directly to a Cube lacks. `coercions_agree_along_widening_paths` (`crates/solenoid-graph/tests/boundary_core.rs`) verifies path agreement while explicitly excluding the bridge and Frame metadata cases.

## Constraints

- Under [[C10]] socketLattice, a value's type is part of its meaning, so connections that would silently coerce between unrelated families are rejected.
- Adding a new element family or a second cross-family bridge reopens this spec; any such change must re-derive the lattice and exhaustive test sweep rather than hand-editing individual pairs.

## Requirements

1. **The family × rank grid:** Regular types form the element × dimension product `FAMILIES` (number, string, date, complex, logical) × `DIMS` (scalar, list, combo, matrix). Each family's rank-1 level has two variants: `list` (strict) and `combo` (scalar or list) ([[C10]] socketLattice, [[#New socket types are derived]]).
2. **Derived within-family accept-sets:** One predicate, `dim_flows(d_out, d_in)`, defines within-family flow as `rank(d_out) ≤ rank(d_in)` plus the single rank-model exception allowing a combo to narrow into its element scalar. `family_accepts` builds every within-family accept-set from this predicate ([[C10]] socketLattice).
3. **Symmetric logical ↔ number bridge:** `logical ↔ number` is the sole cross-family bridge (mapping `0`/`1` to `FALSE`/`TRUE`, matching Excel and supporting the multiply-by-condition idiom). Both directions apply `dimFlows` identically so combo-to-scalar narrowing stays symmetric (for example, `logicalcombo → number` flows wherever `logical → number` does). Arrival coercion in the graph core's input boundary executes the runtime conversion ([[compute-pass]] § Arrival coercion, [[C10]] socketLattice).
4. **Singleton collapse on combo and scalar arrival:** When a one-element list arrives at a combo or scalar rung, the input boundary's `collapse` (`boundary.rs`) unwraps it to that scalar. Strict list rungs keep lists intact and re-widen arriving scalars so round-trips remain lossless. A complex value is a tagged scalar and collapses like any other scalar, making the combo-to-scalar edge sound at runtime.
5. **Explicit cross-type dimensional edges:** Edges that rank derivation alone cannot express are listed explicitly in `accepts` (`lattice.rs`) so refactors cannot silently drop them:
   - Within each family, `combo → scalar` connects (req. 2), and `anycombo → any` mirrors that rule for wildcards.
   - As an input, `any` accepts every family scalar, every family combo, and `anycombo`; as an output, `any` connects to everything except the object family (lambda, chart, document).
   - `anylist` is strictly 1-D in both directions: as an input it accepts every rank-1 family type and `anycombo`, and as an output it connects to every family list and combo. `anycombo` is 0-D or 1-D: as an input it accepts rank-1 family types and `anylist`, and as an output it connects to every non-object input.
   - As an input, `anytable` accepts any family value of rank 2 or less plus `anylist` (widening scalars and lists into the 2-D wildcard). As an output, `anytable` is strictly 2-D, connecting only to concrete matrices and never narrowing.
   - As an input, `anydata` accepts any family value of rank 2 or less plus `anylist` and `anytable`, while rejecting Frames, Cubes, and objects. As an output, `anydata` connects to every non-object input. Only `anylist` and `anytable` outputs need explicit listing in the input branch because `anycombo` and `any` outputs already connect to every non-object input ([[#anydata, the formula-variable wildcard]]).
   - As an input, `frame` accepts any family value of rank 2 or less plus `anytable` and `anylist`, constructing a Frame via `frameFromRows` (matrices become rows × columns, 1-D lists become a single row matching CSV, and scalars become 1×1). As an output, `frame` connects only to `frame` or `cube` so column headers are never lost.
   - As an input, `cube` is the supremum over data containers, accepting everything `frame` accepts plus `frame` itself. As an output, `cube` connects only to `cube` or `trueany` so nested structure is never silently dropped. Any Frame verb that needs to accept a Cube declares its own cube-adoptive input (`cubeAdoptIn` with `noWidenInputs`, following Add Column) instead of widening the global lattice ([[C10]] socketLattice).
   - `trueany` connects to every type on both sides and resolves through adoption (req. 8).
6. **Element-agnostic 2-D inputs:** Nodes with element-agnostic 2-D inputs use the grid socket (`anyTableIn`) rather than scalar `any`, including TRANSPOSE (in Table mode), HSTACK, CHOOSEROWS, CHOOSECOLS, reshape-flatten, and the value inputs of MAP, BYROW, and REDUCE. Rank-0 wildcard inputs use `any` (comparison values, CHOOSE and SWITCH rows, EXPAND's fill, and fold seeds). Cast, Display, and IS.TEST use `trueany`; Expression and computed-column variables use `anydata`; LAMBDA captured-variable inputs use `anylist` so matrices cannot wire into a λ capture. Table Info uses a `frame` input so any value of rank 2 or less widens in and reports rows × columns. TRANSPOSE's Frame mode swaps its grid sockets for Frame sockets (matching REVERSE's List and Grid shape modes) because a single adoptive socket cannot both widen a list to a matrix and keep a Frame as a Frame.
7. **Socket type as the sole date signal:** Because date serials are numeric at runtime, every "is this a date?" check queries `isDateType`, and every port carrying dates uses the date family ([[#Date-valued ports are date-typed]]).
8. **Rank-preserving adoption:** When a cable connects to an adoptive input, `adoptTypeForBase` determines its adopted type. Strict rank-bearing bases (`anylist` and `anytable`) preserve their rank and adopt only the wired element family (accepting wider wires as is and lifting narrower wires to the base's rank in that family). On a family-less wire, every wildcard rung keeps its base (preserving what that rung rejects), including `any`, `anycombo`, and `anydata`. `trueany` adopts the wired type unchanged. Unwired adoptive inputs revert to their base, except keyed wildcard slots with an explicit kind or typed text, which adopt that kind just like a cable ([[inline-literal-maps#Wildcard slots]]). `projectTypeToBase` mirrors adoption on outputs (for example, WRAPROWS widens and flatten narrows); both functions agree for every connectable input pair and differ only when an output projects a rank-crossing reshape downward (such as TOCOL taking `strtable` and outputting `strlist`) ([[#The wildcard ladder keeps rank]]).
9. **Type Settle and runtime types:** Adoption never disconnects cables and adopted types are never saved to disk. The Type Settle (`settle.rs`) iterates until convergence and combines static wiring inference with post-calculation runtime readings:
   - **Fixed-point loop and visit order:** Each settle round repeats adoption passes until nothing changes, capped at 32 passes per round and 8 rounds (256 passes total), alternating with Conduit lane typing (at most 8 rounds) because each system can feed the other. A single frame-shape walk serves every pass because shapes depend only on topology and literal configuration. Each pass visits nodes in topological order (`visit_order`, Kahn's algorithm with graph-order tie-breaking and cycle members last), settling any acyclic graph in one pass rather than scaling with chain length. Within a pass, the settle updates every adoptive input first (`adoptTypeForBase` for wired inputs, or `base` when unwired) and then every `MutableSocket` passthrough output (projected via `projectTypeToBase` when adoptive).
   - **Order independence and loop caps:** On acyclic graphs, each port's type is uniquely determined by upstream wiring, and the fixed point is independent of node listing order (verified by reverse-order runs in `coreSettle.test.ts` and `a_chain_settles_whatever_order_its_cards_are_listed_in` in `crates/solenoid-graph/tests/settle.rs`, corresponding to `Relation.church_rosser` in `Mathlib/Logic/Relation.lean`). The iteration caps guard `#CIRC!` loops—leaving loop ports untyped as the least informative consistent typing—and remain in place as defensive bounds because monotonicity across runtime types and `trueany` vetoes is not yet formally proven.
   - **Passthrough policy and branch voting:** Output policy comes from each node's `passthrough()` declaration, the same source used by unit flow. When multi-branch nodes vote on an output type, unwired inputs and `errorOnlyOutput` sources abstain (for example, NA() always produces a tagged error, so `IF(cond, num, NA())` stays numeric). Each voting branch contributes its input socket's current type, and a `trueany` vote vetoes agreement so an unknown source (such as XLOOKUP or Get Cell) cannot be misformatted by a sibling's type (`IF(cond, XLOOKUP(…), date)` stays untyped until runtime types resolve it). Projection context (input frame shapes and wiring flags) is built lazily because only Frame extractions consult it. Rank-crossing reshapes adopt the element family at their own declared output rank ([[#The wildcard ladder keeps rank]], [[type-propagation-on-in-place-socket-retype#A trueany output declares its passthrough]]).
   - **Run-time types ([[C136]] typesKnownAfterCalc):** While wiring alone can leave an output as a wildcard before calculation, every computed output resolves to a known type afterward. After each compute pass, the core inspects the value produced on every passthrough output and every `ValueTypedSocket` (the formula family's and Script's Auto result, plus Unnest's Frame-or-Cube output) via `Val::socket_type`: Frames and Cubes map to themselves, matrices map to their family's matrix rung, other values map to their family's combo rung, and a value of mixed kinds never arises (it is `#TYPE!`, [[value-semantics#The kinds]]). The core caches these readings per output (`readTypes` in `solenoid-graph/src/wasm.rs`, keyed via `readTypeKeys` in `settleFacts.ts`), retaining the prior reading whenever a pass returns empty, blank, or errors-only values. Because readings are never saved, node bodies must never branch on a socket's settled runtime type—for example, Frame from Lists types an error-only list as Text regardless of its last settled socket type (`frame_from_lists`, `nodes/frames.rs`), preventing live-versus-reload mismatches. Type Settle applies a runtime reading only when static wiring yields a wildcard (fitting it to the output's declared rung so scalar and strict rungs keep their rank) and ignores readings whenever static wiring already determines the type (such as a passthrough's `project` reading a Frame's shape before calculation). Before any value has been computed, an output uses its source declaration (such as the column referenced by a lookup, Get Column, or SUMIFS Values) or stays at its declared rung. Whenever a reading changes—or a wildcard output can now be typed—`process.ts` reruns Type Settle and redraws affected cards. Inside a Composite, whose inner nodes compute by fetching, `readInnerTypes` (`composite.ts`) collects readings from the inner engine cache once inner nodes finish computing. Consequently, branch nodes reflect the taken branch's type, types track data across passes, and no node manually declares its output family.
10. **Two distinct wildcard predicates:** `isWildcardType` matches only the two rankless wildcards (`any` and `trueany`) because rank-bearing wildcards still enforce dimensional constraints; it is used exclusively by `familyOf`'s provisional-number rule. `isWildcardRung` matches all family-less rungs (adding `anycombo`, `anylist`, `anytable`, and `anydata`) and is backed by the core's `is_wildcard_rung` (`lattice.rs`, exposed via `wildcard` in the tables); family-resolution walks (Format Controller reconciliation and adoption settle) use `isWildcardRung` ([[#The wildcard ladder keeps rank]]).
11. **Per-port mutable sockets:** Every `MutableSocket` (Format Controller, Conduit lanes) and `AdoptiveSocket` must be allocated per port rather than shared at module scope so retyping one node never mutates another. Reconciliation locates adoptive ports using `instanceof`. Unwired `AdoptiveSocket` ports revert to their `base`, and a `base` narrower than `trueany` continues restricting legal connections while still adopting the wired concrete type ([[#Each port owns its socket instance]]).
12. **Derived socket additions:** Adding a new socket type requires only extending the family × rank product so the automated test sweep picks it up; hand-writing pair lists is forbidden ([[#New socket types are derived]]).

Tests:

- `socketConnect.test.ts` and `coreLattice.test.ts` verify reqs. 1–5 and 8 (see [[#Enforcement]]).
- `coreSettle.test.ts` verifies Type Settle's frozen results across every seed graph as saved, with every third cable removed, and in reverse node order (req. 9).
- `trueAnyAdopt.test.ts` verifies adoption in a real editor (req. 9): Display adoption and unwired reversion, no persistence of adopted types on save or paste, propagation across passthrough chains, IF agreement voting, Input Switch active-slot adoption, element-preserving list ops (Reverse, Sort By, Set, Concat, Interleave), VSTACK and HSTACK table-rank adoption, rank-crossing reshape projection, and vote veto and abstention rules.
- `typesKnownAfterCalc.test.ts` verifies runtime types (req. 9): XLOOKUP and INDEX over cabled columns, IF adopting its taken branch, card redraws after retyping, cards inside Composites, IFERROR when no error is caught, and Unnest adopting Frame or Cube after calculation.
- `cablesTypedAfterCalc.test.ts` verifies that across every shipped example graph, once calculation completes, no value-carrying cable has an untyped output or input end (req. 9), leaving Format Controller, Conduit, and Composite boundary typing to their dedicated tests.
- `catalogRegistry.test.ts` verifies that no two instances of a node class share a `MutableSocket` (req. 11) and that no catalog port labeled as a date uses a non-date socket (req. 7).

The adoption settle loop runs as follows (req. 9):

```mermaid
flowchart LR
    start["after a cable change or a load"] --> adopt["adoption pass: every adoptive input,<br>then every passthrough output"]
    adopt --> again{"anything changed?<br>(at most 32 passes)"}
    again -->|yes| adopt
    again -->|no| lanes["Conduit lane typing: each lane of a<br>Conduit (a card whose lanes pass<br>values straight through) takes<br>its real source's type"]
    lanes --> both{"both settled?<br>(at most 8 rounds)"}
    both -->|no| adopt
    both -->|yes| done["types settled; no cable touched,<br>nothing saved"]
```

## Rules and their reasons

### Date-valued ports are date-typed

**MUST:** Any socket carrying a date value must use the date family (`date`, `datecombo`, `datelist`, `datetable`) rather than `number` or `numlist` (req. 7). Wildcard rungs are permitted because they do not commit to a family.

Dates are a distinct runtime value kind ([[D114]] dateIsAKind), so a number socket would reject date values at runtime. Using the date family ensures cables, peeks, and the Add menu identify date flows prior to execution and enables the inline date-list editor when the port also declares `stringLiterals` ([[inline-literal-maps]]).

- **Exception:** Ports whose labels mention time while holding numeric counts or indices ("Start period", "Days", "Coupon rate") remain numeric. The catalog guard specifically matches labels ending in "date" or "dates" for this reason. **Removed by:** explicit port-semantic declarations replacing label inference.
- **Catalog coverage:** The guard sweeps the entire catalog because a single mistyped date port is easy to overlook when surrounding ports are correct. Formula-preset nodes expose free variables (such as a `date` port on `ROUNDUP(MONTH(date)/3,0)`) as wildcard expression variables rather than mistyped date ports.

Tests: `catalogRegistry.test.ts` ("date-valued ports are typed date") verifies that every catalog port whose label ends in "date" or "dates" is date-typed or a wildcard.

### New socket types are derived

**MUST:** New socket types must be added by extending the family × rank product rather than hand-listing connection pairs (req. 12). Cross-type dimensional edges stay explicit in `accepts` (`lattice.rs`) (req. 5) and are checked exhaustively by tests. Hand-maintained pair tables grow quadratically with variant count and inevitably drift from the underlying rules.

### The wildcard ladder keeps rank

**MUST:** The wildcard ladder progresses from `any` (scalar) → `anycombo` (scalar or list) → `anylist` (list) → `anytable` (matrix) → `anydata` (up to a matrix) → `trueany` (anything). Strict rungs (`anylist` and `anytable`) keep their rank and adopt only the wired element family; elastic rungs (`any`, `anycombo`, and `anydata`) adopt the wired type as is; and every rung keeps its base on a family-less wire (req. 8, `adoptTypeForBase`, `RANK_BASES` in the sweep).

```mermaid
flowchart LR
    any["any<br>scalar"] --> ac["anycombo<br>scalar or list"]
    ac --> al["anylist<br>list"]
    al --> at["anytable<br>matrix"]
    at --> ad["anydata<br>up to a matrix"]
    ad --> ta["trueany<br>anything"]
    classDef strict stroke-width:3px
    class al,at strict
```

Bold borders highlight the strict rungs that preserve their rank. The decision flow below shows how `adoptTypeForBase` resolves an incoming cable:

```mermaid
flowchart TD
    wire["a cable lands on an adoptive input"] --> base{"its base?"}
    base -->|trueany| asis["the wired type as is"]
    base -->|"anylist, anytable"| fam{"the wire has<br>a family?"}
    base -->|"any, anycombo, anydata"| fam2{"the wire has<br>a family?"}
    fam -->|yes| rank["the wired family at the base's rank:<br>a wider wire taken as is,<br>a narrower one lifted"]
    fam -->|no| keep["keeps its base"]
    fam2 -->|yes| asis2["the wired type as is"]
    fam2 -->|no| keep
```

**MUST:** Adoption (the core's `settle.rs`, invoked via `settleWildcardTypes`) resolves types without disconnecting cables, and adopted types are never persisted; they recompute from wiring after load (req. 9).

Allowing a wildcard to drop its rank constraint would let list ports accept matrices and bypass [[C10]] socketLattice through untyped hops. Because adoption reflects current wiring rather than user-authored types, dropping cables would destroy user work and saving adopted types would freeze stale inferences. On the canvas, `trueany` renders as a hollow ring.

The INDEX node determines its output type from its container input:

- **Frame input:** When a literal column is specified and `frameShapeResolver` knows the upstream Frame shape, INDEX adopts that column's type. When no column is specified, INDEX outputs a one-row Frame.
- **Cube input:** Because Cube slices preserve nested cells, leaving either axis blank types the output as `cube` (both blank returns the whole Cube, a column alone returns a one-column Cube, and a row alone returns a one-row Cube). Specifying both row and column yields a wildcard because Cube columns can hold heterogeneous kinds.
- **Wired axis:** When a cable supplies the row or column axis, the index is known only at runtime, so INDEX outputs a wildcard instead of relying on the stale literal behind the cable.

Any remaining wildcard output adopts the type of the value it carries once calculation runs (req. 9, runtime types).

Tests: `trueAnyAdopt.test.ts` verifies that family-less wires preserve the base rung (including `any` and `anycombo`, so occupied SWITCH rows still reject Frames) and verifies INDEX typing over Frames and Cubes for both literal and wired axes.

### anydata, the formula-variable wildcard

`anydata` is the socket type for values that can be a scalar, a list, or a matrix of any element family and must pass through without reshaping. Every formula variable uses `anydata`.

**MUST:**

- As an input, `anydata` accepts every value of rank 2 or less and the narrower wildcards (`any`, `anylist`, `anycombo`, `anytable`), while rejecting Frames, Cubes, and objects (req. 5).
- `anydata` never reshapes its incoming value: scalars stay scalars and lists stay lists.
- As an output, `anydata` connects wherever `anycombo` connects, accepting the same runtime shape uncertainty.
- Formula variable and side inputs use `anydata`, covering Expression variables and Computed Column side inputs (which may be whole lists like `SUM(list)` or row-aligned lists read via `@name`).
- Formula result sockets retain their element family instead of using `anydata`. Results of rank 1 or less use the family's combo socket, while matrix results swap to the same family's matrix socket and reconcile via `retypeOutputCables` ([[type-propagation-on-in-place-socket-retype]]), preserving Format Controller families and accurate rank reporting.

Tests: `coerceInputs.test.ts` verifies that every formula variable uses an `anydata` port tracking the formula and leaves scalars unreshaped; `coreLattice.test.ts` pins `anydata`'s complete accept set across all socket pairs.

Adjacent wildcard rungs cannot fill this role for formula variables:

- `trueany` leaves inputs unreshaped, yet also admits Frames, Cubes, and objects that must not enter formulas ([[C15]] matricesInFormulas).
- `anytable` (Any Matrix) widens scalars and lists into matrices, turning `5` into a 1×1 matrix and breaking functions expecting scalars or lists.
- `anycombo` rejects matrices, conflicting with [[C15]]'s matrix support in formulas.
- Formula result sockets avoid `anydata` because `familyOf` maps `anydata` to none, which would hide Format Controller controls when concrete matrix sockets already express both family and rank.

### Each port owns its socket instance

**MUST:** Every `MutableSocket` or `AdoptiveSocket` port must allocate its own fresh instance rather than reusing a module-level singleton (req. 11). The immutable `staticTrueAny*` / `trueAnySocket` singleton is an ordinary `SolenoidSocket` outside this rule and is ignored by the sweep.

Sharing a mutable socket causes wiring a date into one node to retype another node's port, silently coercing the second node's input under the wrong type and producing misleading numbers (a bug previously seen with Input Switch's shared `valueSocket`).

Tests:

- `catalogRegistry.test.ts` verifies that two instances of every catalog node class share no `MutableSocket`.
- `trueAnyAdopt.test.ts` verifies that two Display nodes adopt types independently.

### The InlineCast

A node's result carries the type of the value it computed rather than a user-declared output type (req. 9, runtime types). Where a node offers a type selector on its output, that control is an InlineCast—an explicit Cast placed on the result that runs Cast's conversion logic. Its default option is `∅` (no cast). Input-reading toggles (such as Value Input's type selector or Get Column's Read as) are not InlineCasts and remain separate.

- The Formula node and the LAMBDA helper nodes (MAP, BYROW / BYCOL, REDUCE, SCAN, and MAKEARRAY) provide an InlineCast in place of an output-type toggle.
- An InlineCast converts values cell by cell identically to the Cast node, including its errors (for example, casting a date to Number returns date serials).
- A result never mixes kinds (a mixing answer is `#TYPE!`, [[value-semantics#The kinds]]), and an empty result uses the type inferred from its formula and inputs rather than trusting a manual override.

## The API

- `accepts(in_t, out_t)` (`lattice.rs`) is the core directional compatibility check. `canConnect(out, inp)` and `SolenoidSocket.canConnectTo(input)` expose the directional check for the connection guard, while `areCompatible` and `isCompatibleWith` are symmetric helpers reserved for non-connection UI features such as legends and highlights.
- `is_matrix` (`lattice.rs`) matches homogeneous matrices and `anytable`, excluding `frame`.
- `elementFamilyOf(dt)` returns a type's element family at any rank (or `null` outside the five families). `typeAtRank(dt, rank)` returns the same family at another rank (for example, `strlist` at rank 2 becomes `strtable`). `comboOfType(dt)` returns the family's combo rung for element-preserving extractions whose rank depends on runtime arguments (such as INDEX), and `comboOfFamily(name)` performs the same mapping from a Frame column's `type` name.
- `latticeRank(dt)` returns `0` for scalars and `any`, `1` for lists, combos, `anylist`, and `anycombo`, `2` for matrices, `anytable`, and `anydata`, and `null` for rankless structural types.
- `SOCKET_COLORS` uses CSS variables so socket colors update live with the theme, and `SOCKET_TYPE_LABELS` supplies hover titles so socket types remain readable without relying on color alone.

## Enforcement

The **Dimensional Flow** seed demonstrates the socket lattice visually. `docs/socket-reference.md` is parsed and validated against live code so any lattice change immediately flags stale documentation lines.

Adding a new element family also requires updating string-keyed sites that neither the compiler nor the pair sweep catches automatically (listed in `docs/socket-reference.md` section 10):

- Arrival coercion rank branches (a missing rung still connects, causing the wrong rank to reach `data()`).
- Socket glyph branches (an unlisted rung falls back to a plain circle).
- CSS color variables, palette rows, and Format Controller controls.
- Matrix-rung arrival shaping: every family's matrix rung (`strtable`, `datetable`, `logicaltable`, `complextable`, matching number's `table`) converts scalars to 1×1 matrices and lists to single rows via `to_matrix` across both boundaries so node bodies always receive rank 2 ([[#The shape of what connects]]).

Tests:

- `socketConnect.test.ts` derives every expected result directly from the lattice rules so editing docs cannot mask a broken lattice: within-family widening and combo-to-scalar narrowing without invalid narrowing, symmetric `logical ↔ number` bridging, `cube` symmetry across accepted inputs, and agreement between `adoptTypeForBase` and `projectTypeToBase` on all connectable pairs (with downward projection restricted to outputs).
- `coreLattice.test.ts` verifies frozen lattice results (`fixtures/core/lattice.json.gz`): connection legality, adoptive input and output resolution for every pair of socket types, per-type rank/family/rung mappings, and settle agreement votes.
- `socketReference.test.ts` verifies `docs/socket-reference.md`: one section per variant with matching counts, exact alignment between accepts/reaches lists and `canConnect`, glyph and family tables matching code, port-factory tables referencing real factories, gray variants matching `--sock-any`, and section 8's rung-choice rule (nodes whose family-bearing inputs are all combos declare no strict-list or scalar output).
- `socketFamilyCompleteness.test.ts` discovers element families directly from code and verifies that each has all four rungs, widens and collapses properly at rank 1, has glyph branches for list/combo/matrix rungs, and defines colors and Format Controller controls.

## Out of scope

- **Unit separation:** Unit mismatches produce `#UNIT!` at compute time ([[unit-flow]], [[C25]] firstClassUnits), while `accepts()` remains unit-blind.
- **General arrival coercion:** Runtime value coercions beyond req. 4 are defined in [[compute-pass]] ("Arrival coercion").
- **In-place retype reconciliation:** Reconciling cables after an in-place socket swap is covered in [[B11]] maximalMerge and [[type-propagation-on-in-place-socket-retype]].

## Gaps

A builder that finds this spec silent stops that part and runs `python3 tools/dte.py gap [[socket-lattice]] --title "..." --by <name>`; it never improvises.
