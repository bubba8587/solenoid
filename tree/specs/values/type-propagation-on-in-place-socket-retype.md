---
aliases: ["Type propagation on in-place socket retype"]
tags: [spec, values]
---
<!-- [[B11]] maximalMerge, [[C10]] socketLattice -->

# Spec: Type propagation on in-place socket retype

Serves [[B11]] maximalMerge through [[#Control-driven socket swaps]]. The static shape walk serves [[C10]] socketLattice (passthroughs forward the shape) and [[engineering#One declaration per fact]] (`frameShape()` and `columnPickers()` are each a node's single declaration). This spec defines how in-place socket retypes, follower inputs, passthrough declarations, static Frame shapes, and derived-type settlement propagate through the graph.

## The trap

A Format Controller has no fixed type. It adopts the concrete type flowing into it and selects a date format when it receives a date type. The core's Format Controller reconciliation (`fc.rs`, using facts gathered by `fcFacts.ts`) walks upstream through passthrough wildcard sockets (all six family-less rungs matched by `is_wildcard_rung`, since a rank without a family carries no family information) and inspects each socket's current type. That re-adaptation normally runs on the canvas's `connectioncreated` and `connectionremoved` events.

Several nodes change an output socket's type in place from a UI control:

- **Cast:** Changing the Cast node's operation changes its output socket type in place.
- **InlineCast:** Changing the `InlineCast` on an Expression node or a LAMBDA helper changes its result socket type in place.
- **Get Column:** Changing the Get Column node's read-as mode changes its output list type. Under the default Auto mode, Get Column preserves the column's own type and its output list adopts that family through `passthrough` (or falls back to the carried values). Reading a date column as Number returns `#TYPE!`, because only the Cast node converts a date to a number ([[C137]] datesNeverSerials). Its **Summary** output (`stat`, a `ValueTypedSocket`) is one statistic of the values as read, the table footer's own (`frame_fns::column_stat` over the profile `columnProfiles` reads, so the card and the footer agree): the read type's choices (`stats_for`: Sum, Average, Min, Max, Median, Range, Std dev on numbers; Earliest, Latest on dates; Checked, Unchecked on logicals; Count, Distinct, Empty, Errors on any), empty for its default (Sum on numbers, else Count). A blank cell stays blank whatever the read made of it. Amounts keep the column's unit and Earliest and Latest are dates; on an offset scale (°C, °F) a Sum of readings is `#POINT!` and Range and Std dev are kelvin differences, as GROUPBY answers ([[unit-flow]] § Frame and Cube verbs). A pick the read's type doesn't offer gives the type's default, the footer's own rule (`footerStatFor`), and the card's dropdown shows the statistic it gives, by the values Auto read when the column's name is wired rather than typed.
- **Note:** Editing a Note node's frontmatter changes the types of its frontmatter output sockets in place.

An in-place retype fires no connection event, so without explicit reconciliation downstream Format Controllers continue formatting with the old type. For example, a date serial retyped to a number would still render as a date.

## Control-driven socket swaps

Picking a different operation, mode, or option on a node can change that node's own inputs and outputs immediately by changing socket types or adding and removing input rows. Because all variants of a node family share one node ([[B11]] maximalMerge), a control that changes what the node computes must be able to swap its sockets; otherwise each variant would require a separate node. Cables plugged into removed inputs are unplugged, and downstream consumers of a changed output are updated to match (see [[#The rule: an in-place retype re-drives FC adaptation]]). This design would reopen only if a node family were split back into separate nodes.

This pattern is standard across the codebase; check `setOp`, `setMode`, and `keysDroppedBySwitch` before assuming a node cannot retype on a mode change. A swap can change an input socket, an output socket, or both, and it can add or remove whole input rows. Control-driven swaps are separate from wildcard adoption (`trueAnyAdopt`), which is driven purely by wiring rather than by node fields.

**The recipe:**

1. The node class exposes `setOp` or `setMode` to mutate `this.inputs` and `this.outputs` (via `addInput`, `removeInput`, or `out.socket = spec.socket`), and exposes `keysDroppedBySwitch(next)` to name the input keys removed by the swap.
2. When the user changes the control, the component first calls `dropInputCables(id, departing)` ([[input-cable-pruning#The ordering rule]]) so a removed socket never leaves an invisible live cable behind.
3. Next, the component calls `setOp` or `setMode` to swap the sockets.
4. Next, the component calls `rerenderNode` to update the card on the canvas.
5. Finally, when an output socket changed, the component calls `retypeOutputCables` because the swap fired no connection event. When an input socket is retyped in place (the socket stays while its type changes), `retypeInputCables` replaces step 2 and keeps any cable that the new type still accepts.

```mermaid
flowchart LR
    pick["the user picks an op,<br>mode or option"] --> prune["dropInputCables on the<br>inputs the swap removes"]
    prune --> set["setOp / setMode<br>changes the sockets"]
    set --> rr["rerenderNode"]
    rr --> out{"an output<br>swapped?"}
    out -->|yes| rt["retypeOutputCables: keep the cables<br>that still fit, re-adapt the<br>Format Controllers downstream"]
    out -->|no| done["done"]
```

**Examples:** Nodes using this pattern include `WorkdaysNode` (Days ↔ End-date input and date ↔ number output), `SettleNode` (people-frame ↔ ledger-cube input controlled by `mode`), `RecordNode` (Row and Group-by sockets per operation), `ReturnsNode`, the finance nodes and `date.ts` (output family), `CableSwitchNode` (One ↔ Many output), `GetColumnNode`, `SplitFrameNode`, and `AddColumnNode` (`setReadAs`, `setColType`, and `setAddAs`, driven from `frameEdit.ts`), and `Expression`, `composite`, and `formatController` (`setType`).

## An input that follows another

An input socket can follow the kind of another input's settled type instead of adopting from its own cable. On the Expect node, Min and Max become `date` sockets when the checked value is a date (the In socket adopted a date rung) and `number` sockets otherwise, so dates are bounded by dates ([[date-values#Cards]]). This behavior is driven purely by wiring, like wildcard adoption, rather than by a control field.

**MUST:** Follower inputs follow these settlement and storage rules:

- A follower input is a `MutableSocket` that its node class retypes in `settleFollowers()`, returning the list of keys it retyped.
- `settleWildcardTypes` calls `settleFollowers()` on every node after applying the core's Type Settle so each node reads settled types, and marks the card so its next core call carries the updated socket type ([[graph-core#Direct calls]]).
- `reconcileFcTypes` then drops every cable wired into a retyped follower that the new socket type no longer accepts, matching `retypeInputCables`.
- The core's Type Settle never sees a follower directly because a follower is an input without adoption.
- Each kind's literal for a follower is stored separately so switching kinds preserves both values (Expect stores number bounds in `literals` and date bounds as keyed text in `stringLiterals`, which feeds the core's date field for Expect).

Tests: `expect_date_bounds.rs` (solenoid-core) verifies Expect's range check over date and number bounds using the socket types that settlement assigns to Min and Max ([[date-values#Cards]]).

## The InlineCast

Code: `InlineCast`

An Expression or LAMBDA node's result takes the type it computed, and its `InlineCast` casts that result ([[socket-lattice#The InlineCast]]; [[formula-language#The Expression node]], Result socket). The output socket swaps at the node's own dimensionality (`ResultDim`) to the cast's family, or falls back to the computed family under ∅ (`castResultSocket`). `resultSocket(dim, t)` is the single lookup table used both to construct the port (`resultOut`) and to swap it in place:

| Dimensionality | Nodes | Number | Text | Date | Boolean | Untyped |
|---|---|---|---|---|---|---|
| `scalar` | REDUCE | `number` | `string` | `date` | `logical` | `any` |
| `combo` | Expression, BYCOL | `numlist` | `strcombo` | `datecombo` | `logicalcombo` | `anycombo` |
| `matrix` | MAP, BYROW, SCAN, MAKEARRAY | `table` | `strtable` | `datetable` | `logicaltable` | `anytable` |

The untyped combo rung is `anycombo` rather than `any`, because an uncast result becomes a list whenever a list variable broadcasts, and `any` would let a list reach strict scalar inputs.

## The rule: an in-place retype re-drives FC adaptation

**MUST:** Whenever a node changes the type of one of its own inputs or outputs in place, everything wired to it must update to match instead of continuing to use the old type. Because no wiring event fires on an in-place retype ([[#Control-driven socket swaps]]), the node itself is responsible for triggering reconciliation; otherwise a downstream Format Controller keeps formatting by the old type and displays an incorrect value. The in-place retypers include Cast's operation, a LAMBDA table's result type, Get Column's read-as mode, a Note's frontmatter, List and Table Input element types, Add and Split Column, Cable Switch, and Import from Obsidian; the completeness test in `sourceInvariants.test.ts` maintains the authoritative list.

Any code that changes a socket's `dataType` in place must trigger Format Controller adaptation through `fcReconcile.ts`:

- **`reconcileFcTypes(editor, view)`** is the shared reconciliation sweep called by both the canvas connection pipe and manual retypes. It does not recompute the graph or bump the connection version; the caller owns `processGraph`. It runs four steps in order:
  1. `settleWildcardTypes` runs first so Format Controllers resolve against settled types.
  2. Every Conduit whose lane types changed and every node whose adoption changed re-renders, and then cables rebuild once instead of once per connection.
  3. `reconcileFcs` makes one core call to determine every Format Controller's type (in graph order, so each Format Controller's new type is visible to downstream Format Controllers), the from-unit dictated by an upstream Convert, and every Convert's unit arrows. Each node applies its result, and every Format Controller writes its annotation via `refreshAnnotation`. Only cards changed by reconciliation re-render (a Format Controller that retyped or whose inherited style moved, or a Convert whose arrows moved), avoiding the bulk-rewire cost of redrawing every Format Controller and Convert after each cable change.
  4. If any Format Controller retyped, cables re-render again on the next animation frame because cables attached to a retyped socket stay detached until their paths recompute.
- **`retypeOutputCables(editor, area, nodeId, outKey)`** runs after an output socket is swapped. It reads the new type from the already-swapped socket, keeps every outgoing cable that the new type can still feed (an `any` input and same-family widening both survive), drops only cables that no longer fit, and then calls `reconcileFcTypes`. An adoptive input is judged by its `base` rather than by the type it adopted from the cable being checked, so a rank-2 result retyped onto a Display that adopted a rank-1 type keeps the cable and re-adopts ([[socket-lattice#The wildcard ladder keeps rank]]). Cast, `InlineCast`, and Get Column call this helper, and Note's `commitFields` performs the same sweep for each retyped key.

The reconciliation's upstream walk traverses wildcard passthroughs (so a Display fed by a date resolves to a date) and stops at the first node with its own concrete output type, such as a math node that always outputs a number. Stopping there is intentional because that node determines its own output type.

A Format Controller resolves the family for its controls identically across all family-less rungs: wired out into `anydata`, `anylist`, or `anytable`, it stays provisional just as it does into `trueany`, offering no family controls. A Frame, a LAMBDA, or a chart carries no element family, yet each is a resolved type with its own Format Controller treatment (none, view-as, or text scale) rather than a provisional one.

Tests:

- `fcReconcile.test.ts` covers `retypeOutputCables` keeping cables into an `any` input or an adoptive target that adopted the previous type while dropping incompatible typed cables, `retypeInputCables` keeping cables the new input type still accepts, and Format Controller family resolution across every family-less rung.
- `noteFcPropagation.test.ts` verifies that retyping a Note from date to number re-adapts both a direct Format Controller and one behind a passthrough.
- `sourceInvariants.test.ts` enforces the completeness list of all in-place retypers.

## Passthrough is one declaration

Code: `nodes/passthrough.ts`

A node that forwards a value to an output (a selector, a pure passthrough, or an element-agnostic reshape) declares that relationship once through `passthrough(): PassthroughSpec[]`, returning entries of `{ output, inputs (the value branches), combine: single | agree | active, selected?() (the data-aware branch), pure? }`. The `inputs` list includes only value branches and never control inputs such as a selector's condition or Expect's min, max, and pattern.

The agreement vote (`agree_types` in `lattice.rs`) treats each unwired branch as abstaining and each wired branch as voting for its socket type. A wired branch typed `trueany` (statically unknowable) vetoes the vote and forces the result to `trueany`, preventing a typed agreement from formatting an unknown value wrongly. Having no wired branches or having branches with different types also yields `trueany`. The Display node reads the settled socket directly so it cannot diverge from the vote.

**Who reads it:**

- **trueany type adoption:** The core's Type Settle (`settle.rs`) reads `passthrough()` and applies the agreement vote.
- **Unit flow:** The core's annotation walk (`annotate.rs`, fed by `annotationFacts.ts`) reads `selected()` first and otherwise combines across the declared inputs, while `pure` governs the downstream Format Controller segment walk.
- **Frame-shape resolution:** `frameShapeResolver` calls `passthroughForOutput` to support column pickers and INDEX's Frame projection.
- **Upstream Convert checks:** A Format Controller's `refreshAnnotation` calls `isPurePassthroughNode` to detect a Convert ahead in the chain.
- **Input boundary unit preservation:** The input boundary's keep-tags branch checks `passthrough()` so forwarded values preserve their unit tags.

The Format Controller's own type-adaptation walk does not read `passthrough()`; instead, reconciliation walks upstream on socket types through `is_wildcard_rung`. Using a single passthrough declaration exists because separate markers for type and unit propagation previously drifted, causing Expect, CableSwitch, and IFERROR to forward types without forwarding units.

**Who declares it:**

- **Display and Expect:** Both nodes declare a pure `single` passthrough. Expect forwards only `in` and never its check parameters.
- **IF, IFERROR, CHOOSE, SWITCH, and IFS:** These selectors declare `agree` across their value branches. IF also provides `selected()` as its data-aware branch, where a blank condition selects no branch and leaves the pick indeterminate.
- **CableSwitch:** In One mode, CableSwitch declares `active`. In Many mode, it outputs a Cube and declares no passthrough.
- **Fill:** Coalesce declares `agree` across the List and Else rows (matching IFERROR for missing values), while the impute modes declare `single` on the List because they fill from the List's own values. Neither mode is pure because cells change.
- **Element-preserving same-rank operations:** Reverse, Slice, Take, Drop, Shuffle, NthElement, Pad, TRANSPOSE (in Table mode), CHOOSEROWS, CHOOSECOLS, table TAKE, table DROP, and EXPAND declare `single` with adoptive inputs and outputs so the output forwards the input's type.
- **The append ladder:** Concat Lists (1-D), VSTACK, and HSTACK (2-D) declare `agree` over their extensible rows, re-evaluated on every pass so newly added rows participate immediately as value branches.
- **Rank-crossing reshapes:** WRAPROWS, WRAPCOLS, TOCOL, and TOROW declare `single`, and `projectTypeToBase` projects the element family onto the output's declared rank.
- **INDEX:** INDEX extracts a value from a container rather than forwarding the container itself, so it declares `single` plus a `project(t, ctx)` callback that lowers the rank while keeping the element family. The combo rung represents "one cell or a whole axis, decided at runtime", allowing an extracted date to feed both scalar and list date inputs without ever crossing families. `ctx` (`ProjectContext`) exposes the static Frame `Shape` arriving on an input (from `frameShapeResolver`, supplied by the adoption pass) and whether an input is wired. Because a Frame socket carries no element family of its own, a blank or `0` Column returns the whole row as a `frame`, a literal `Column = c` returns that column's family at the combo rung, and `trueany` appears only when the type is genuinely unknown (a wired Column, an unresolvable upstream shape, a `dynamic` shape, an out-of-range index, or a Cube cell).
- **Generative outputs:** Nodes whose outputs are computed rather than forwarded (XLOOKUP's value-dependent result, MAP's formula-typed result, source nodes, and Boolean or Comparison operations that create a new logical) declare no passthrough and stay static.

Tests: `passthroughSystem.test.ts` ("passthrough declarations") checks each declarer's spec, re-reading of append-ladder rows on each pass, generative nodes declaring none, and INDEX's projection over a homogeneous container, an untyped wildcard, a Frame by column, and a Cube by axis.

**Unit granularity boundary:** Passthrough alone is insufficient when a forwarded value crosses a unit granularity ([[C25]] firstClassUnits), because keeping per-item `UnitCell` tags inside a matrix is forbidden by the unit model. Therefore, rank-crossing nodes (WRAPROWS, WRAPCOLS, and the stackers whose `anytable` rows accept a list) set `unitAware = true`, and their bodies reduce each input to bare magnitudes under one shared unit stored beside the matrix's cells. At the input boundary, `unitAware` takes precedence over the passthrough keep-tags branch ([[compute-pass]] § Arrival coercion), allowing both mechanisms to work together.

### A trueany output declares its passthrough

**MUST:** Every node class with a `trueany` output must declare how that output resolves its type:

- The class must either declare `passthrough()`, make the output value-typed once calculation has run (`valueTypedOut`, used by Unnest because its output is a Frame or a Cube depending on the nested column without forwarding an input), or be explicitly sanctioned with the reason its type resolves another way.
- The sanctioned exceptions are the Format Controller (which is the resolver itself), Conduit lanes (which resolve through `conduitTrace`), composite boundary ports (which sync in their own pass), and NA (which always outputs an error by design).
- No value-carrying output may remain permanently untyped: a forwarder that omits `passthrough()` leaves its output `trueany` forever, preventing downstream Format Controllers from selecting a family and causing date serials to display as raw numbers.
- Every passthrough output is retypeable so the value it carried types the socket once calculation finishes ([[socket-lattice]] req. 9; [[C136]] typesKnownAfterCalc).
- Any passthrough whose branches vote (`agree`) must also declare `selected`, identifying the input followed by the format walk and unit flow.
- *Exception:* Combiners (Concat Lists, Sets, Interleave, and Stack) merge every input into the output, so there is no single taken branch and they declare no `selected`. Inputs that mix dates with another kind return `#TYPE!` (`date_values::refuse_mixed`, [[C137]] datesNeverSerials), as do IF over a list of conditions, IFERROR over a list, and XLookup or INDEX selecting columns of different kinds with a date among them. This exception would be removed only for a combiner that preserves one input's values whole.

Tests:

- `passthroughSystem.test.ts` ("every passthrough output can take the type of its value") verifies that every passthrough output socket is retypeable and that voting branches declare `selected`.
- `catalogRegistry.test.ts` verifies that every node class with a `trueany` output declares `passthrough()` or appears in the sanctioned exception list with a reason.

### Relays are transparent

**MUST:** Every value relay (a Conduit lane, a passthrough chain, or an IF with one wired branch) is transparent to static resolution:

- A cable leaving a relay resolves its type, unit annotation, and Frame shape from the originating source's socket across chains and reverts on disconnect, rather than from the relay's own untyped lane.
- A Conduit run is identified by its origin, so every segment of a run resolves to the same run and provenance readings (such as the Cable inspector's "From") and run-wide actions behave identically regardless of which segment is clicked.

When a relay previously reported its own untyped lane instead of its origin, downstream column pickers became empty and formula column references silently failed to resolve through passthroughs without raising an error.

Tests:

- `frameShapePassthrough.test.ts` verifies that a Frame's static shape survives a Display, a Conduit lane, and an IF with one branch wired.
- `trueAnyAdopt.test.ts` verifies that a type adopted through a chain of passthroughs reverts on disconnect.
- `conduitTrace.test.ts` verifies that a Conduit run resolves to its origin from any segment.

## Frame shape is declared per producer

Code: `nodes/frameShapeHook.ts`

Every node that emits a Frame declares its output columns once through `frameShape(outKey, ctx)`:

- The hook computes output columns from wired input shapes (`ctx.inputShape`) and the node's own literals on unwired sockets (`ctx.wired`), or returns `null` when only runtime data can determine the column set (such as a fetched document, types inferred from cells, or a matrix's width).
- A misconfigured verb throws the same `#REF!` or `#VALUE!` error that runtime evaluation produces, and the resolver converts that exception to `null`.
- A node whose columns cannot be determined accurately returns `null` rather than emitting an approximate or wrong column name.
- A literal applies only when its socket is unwired; once a cable feeds a configuration input, runtime execution reads the cable and the card's literal no longer determines the columns, so the static shape becomes unknown.

### Static shape rules

Code: `frameShape.ts`

A `Shape` is `{ columns: { name, type }[], dynamic? }`. Setting `dynamic` means the output's column count depends on runtime data: `columns` lists what is statically known, and additional columns may appear at compute time.

- **Verb-derived shapes:** A verb's static shape comes directly from the verb itself ([[graph-core#Phase D: the graph's derived state]]). `shapeOf(op, input)`, `shapeOfJoin`, `shapeOfAppend`, `shapeOfAddIndex`, and `shapeOfSplitColumn` run the core's verb on an empty Frame matching the input shape so the resulting shape always matches runtime output. If the verb rejects the input (such as `#REF!` for a missing column or `#TYPE!` for mixed value columns in an unpivot), it throws and the resolver treats the shape as unknown. Nest, Unnest, and Frame Lookup do not produce static Frame shapes and have no rule. Two verbs depend on row data absent from an empty Frame, so the wrapper adds those facts:
  - A pivot is marked `dynamic` because its cross-tab columns come from row data, and its totals write a `"Total"` label into its leading row keys, converting those keys to text (`totalLabelledKeys`).
  - A split is marked `dynamic` because its part count equals the largest number of parts produced by any row.
- **Card-derived shapes:** A node whose output columns do not come from a Frame verb queries the core directly: either a Frame function run on one sample row per input (`sampleShapeOnCore`), the card's own body run dry over sample inputs (`cardShapeOnCore` and `cardOutputsOnCore`, which read outputs only without altering card display), or a data provider's reader over an empty reply (Weather, Holidays, and Currency history in `providers.rs`). Column names therefore live once in Rust. The only nodes that still list columns manually are Write to Obsidian and Write Tasks, whose previews run in TypeScript ([[graph-core]] § Phase E, vault and files). Card shapes are frozen in `fixtures/core/card-shapes.json.gz`.
- **Shape helpers:** `shapeOfFrameValue(f)` reads the shape of a literal Frame. `emptyFrameOf(shape)` constructs a zero-row Frame so producers whose columns never depend on row values can compute their shape by running their own verb instead of duplicating column logic. `columnNamesOf(shape)` extracts column names for pickers, returning an empty list for an unknown shape and the statically known columns (with free text still allowed) for a `dynamic` shape.

`frameShapeResolver.ts` implements the graph walk, using `null` for an unknown shape and calling the core's verb rules synchronously. It recognizes no specific node class other than Conduit. `makeFrameShapeResolver(editor).outShape(nodeId, outKey)` indexes connections by target once, memoizes per output, and returns `null` on cycles. For each output, it applies the first matching rule in order:

1. **Conduit lane:** Lane `out_i` forwards `in_i` verbatim. Conduit is handled explicitly here because it declares no `passthrough()`; the core's Type Settle owns lane typing (`settle.rs`), and `conduitTrace.ts` owns run membership.
2. **Combined `passthrough()` and `frameShape()`:** A node with both declarations runs `frameShape()`, because it adds or reshapes columns while still forwarding the input's rank (such as Computed Column or Add Column over a Cube), so its own columns override the forwarded shape.
3. **Pure forwarder (`passthrough()` only):** The node forwards its input shape so a Frame routed through Display, IF, or Expect retains its static shape for downstream verbs. `single` reads its sole input; `active` reads the input at the clamped `activeIndex()` (defaulting to the first when none is selected); `agree` requires every wired branch to share identical column names and types in order, and returns unknown otherwise or when no branch is wired.
4. **Producer (`frameShape()` only) or unknown:** The resolver invokes `frameShape()` with `inputShape(key)` and `wired(key)`, or returns unknown when a node has neither declaration.

Any exception thrown by a shape rule becomes `null`, matching how an invalid configuration displays an error value at runtime instead of crashing.

**Column pickers:** A node whose string literal names a column of an incoming Frame declares that binding once through `columnPickers()` (`nodes/columnPickerHook.ts`), pairing the literal's key with its Frame input. `InlineInputs` renders the shared `ColumnPickerField` for declared keys, offering the Frame's static column names (`frameShapeResolver` → `columnNamesOf`) with a free-text fallback and committing the same string literal so the socket and literal model remain unchanged. A String List input renders `ColumnListField` instead, suggesting columns not yet listed after what has already been entered. Declarations live beside `frameShape()`. Every text or list field that names a column of the node's own incoming Frame declares a picker (Sort, Filter, SUMIFS, Group By, Window, XLOOKUP, Keep Columns, Unpivot, Rename's From, and similar nodes), whereas a field that names a new column (Rename's To, New column, Nested name) or holds a value does not. A card that draws such a row manually outside `InlineInputs` and `PairedExtensibleInputs` must render `ColumnPickerField` explicitly or the declaration has no effect. Pickers over a Cube input (Unnest, Cube Rollup, Earned Value) offer no suggestions until static Cube shapes exist.

If a new Frame-producing node omits a shape declaration, it silently produces an unknown shape: every downstream column picker, INDEX projection, and Conduit trace falls back to `trueany` without raising an error.

Tests:

- `frameShapeCoverage.test.ts` verifies that every catalog Frame output declares a shape rule, forwards one, or is listed as a data-dependent producer.
- `frameShapeRules.test.ts` runs one case per declared rule, checking that static columns exactly match runtime output and that config-driven rules become unknown once their config socket is wired.
- `frameShapePassthrough.test.ts` verifies that Frame producers (such as a Note's Frame frontmatter key and Decision Matrix) carry their column types into the static shape.
- `coreCardShapes.test.ts` verifies that each card's static shape matches its frozen fixture across every mode and input shape.
- `frameShape.test.ts` checks `shapeOf` per verb, confirming that missing columns throw just as runtime evaluation does and that row-only verbs never alter columns.

## Three derived-type systems, one settle point

Three derived-type systems work together to keep socket types consistent across the graph:

1. **Conduit lanes (`settle.rs`):** A Conduit's lane sockets are all wildcards (`trueany` until settled), so inferring a leaving type from its JavaScript value would lose type information (a date is a number, and a Frame is an object). Settlement traces each lane back through any chain of Conduits to its true source (`typed_source` in `conduit.rs`) so the type passes through unchanged, using a depth cap of 16 to prevent Conduit loops (a `#CIRC!` graph) from stalling the walk. Each round retypes lanes until none change (up to 32 rounds), and any unwired lane reverts to `trueany`.
2. **Format Controller adoption:** Each Format Controller adopts the settled concrete type flowing into its input, as described in [[#The rule: an in-place retype re-drives FC adaptation]].
3. **trueany adoption (`settle.rs`, using facts from `settleFacts.ts`):** Every `AdoptiveSocket` (the marker subclass instantiated per port by `trueAnyIn` and `trueAnyOut`) adopts the wired cable's type and reverts to its declared `base` on disconnect. The default `base` is `trueany`. A narrower `base` such as `anytable` or `anylist` (`adoptiveTableIn` and `adoptiveListIn`, used by Build Frame and Frame from Lists to learn a matrix's or list's element family, including `date`) restricts the port to that rung while still adopting the concrete wired type.
   - Adoptive inputs always adopt. Adoptive outputs adopt only when the forwarded type is sound: Display, Expect, and Input Switch in One mode pass through directly; IF, IFERROR, CHOOSE, SWITCH, and IFS adopt when all wired branches agree; and INDEX projects its container's family onto its own rank, reading a Frame's per-column family from the static shape.
   - XLOOKUP's result is an adoptive output with a passthrough from its input table or Frame: wiring types the socket whenever the Return column is keyed on the card and the static shape is known, and otherwise the runtime value types it after calculation ([[C136]] typesKnownAfterCalc).
   - Unnest's result is value-typed (`valueTypedOut`): it starts untyped and becomes a Frame or a Cube according to its computed value. `staticTrueAnyOut`, the shared socket that never changes, is reserved solely for NA because its output is an untyped error.
   - The cube-family pair lets row verbs return the same rank they received. Pairing `cubeAdoptIn` (whose `base` is `cube`, accepting either a Frame or a Cube) with a `single` passthrough into `tableAdoptOut` produces a Frame for a Frame input and a Cube for a Cube input. The output's `base` is `frame` rather than `cube`, so an unadopted output (on a fresh node or during a static `validateText` check before adoption runs) behaves as a Frame and can still connect to frame-only consumers (GROUPBY, Pivot, Join) as well as Cube consumers; wiring a Cube adopts the output to `cube`.
   - `anyTableIn` and `anyListIn` adopt for display only: socket acceptance stays unchanged, and arrival coercion treats the adopted type identically to the base rung ([[compute-pass]]). `anyComboIn` accepts the same inputs as `anyListIn` while allowing a scalar to reach `data()` as a scalar for producers whose rank follows their input. `adoptiveDataOut` (with `base` `anydata`) adopts both the input's rank and element family together, so same-rank operations such as TAKE and DROP return a list for a list and a matrix for a matrix.

```mermaid
flowchart TD
    ev["a cable change, a retype, a paste or a load"] --> settle["settleWildcardTypes:<br>Conduit lanes and trueany adoption<br>until both settle"]
    settle --> conv["Convert arrows synced"]
    conv --> fc["each Format Controller adapts<br>to its settled input type"]
    fc --> cab["cables redrawn"]
```

**Single settle entry point:** `settleWildcardTypes(editor)` alternates the Conduit and `trueany` passes until both reach a fixed point, serving as the sole entry point for settlement. Both `reconcileFcTypes` and the load path in `persistence.ts` call it so the connection pipe, Note retypes, paste, and document load all settle identically.

**Execution order:** Any one-shot consumer that caches a resolved type, such as the Format Controller dock loop on load, must run after settlement. The rebuild tail in `persistence.ts` runs hydrate → settle → dock: docking only records each dock relationship, and `reconcileFcTypes` settles wildcard types before typing Format Controllers. Running before settlement would leave a projected wildcard (such as INDEX extracting a single cell from a Frame) showing its upstream's raw `frame` type, which a docked Format Controller would adopt and keep.

**Config literal edits:** Socket types can also depend on static configuration literals (such as INDEX's Column literal and the Frame shapes built from verb literals). Therefore, the literal commit paths (`InlineInputs` set and setStr, `useNodeField`, and the Frame Input source editor) call `reconcileTypesAfterEdit` in `fcReconcile.ts`, which runs settlement and triggers a full Format Controller reconciliation only when a socket type actually changes (reconciliation settles again as a no-op fixed point and handles rendering).

**Invariants:**

- Adoption never drops cables because it is purely derived state; only explicit user retypes invoke `retypeOutputCables`. A cable left ill-typed by adoption is not flagged on the canvas: it continues delivering values, and the consumer's arrival coercion enforces the check (text arriving at a number port becomes `#TYPE!` via `family_cell`, while other families pass values through).
- Adopted types are never saved to disk; they are recomputed from wiring on load.
- Every adopting port owns its own socket instance because sharing a socket instance would leak adopted types across cards ([[socket-lattice#Each port owns its socket instance]]).
- A drilled-into composite settles its inner editor independently (`settleInternalTypes` in `composite.ts`, running the same joint settlement plus boundary adoption); the main canvas pipe never touches the inner editor.

Tests:

- `trueAnyAdopt.test.ts` covers adoption and reverting, the cube-family pair, and the rank-bearing bases.
- `fcDockReload.test.ts` ("docked FC survives a reload of the computed-column → INDEX chain") verifies that docking does not type sockets and that on reload a docked Format Controller adopts the extracted cell's family rather than the raw upstream Frame.
