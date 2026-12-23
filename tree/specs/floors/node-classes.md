---
aliases: ["Node classes and op modules"]
tags: [spec, floors]
---
<!-- [[save-format#A save loses nothing quietly]], [[C17]] shareImpl, [[C25]] firstClassUnits, [[C23]] calcModes, [[C28]] literalsIffEditable, [[C35]] unknownViaPlaceholder, [[B11]] maximalMerge, [[A1]] visualGraphCalculator, [[D86]] blankRoles; covers: src/graph/nodes/*.ts -->

# Spec: Node classes and op modules

Serves [[save-format#A save loses nothing quietly]], [[C17]] shareImpl, [[C25]] firstClassUnits, [[C23]] calcModes, and [[C28]] literalsIffEditable, alongside [[C35]] unknownViaPlaceholder and [[D86]] blankRoles. Node merges and control-driven socket swaps serve [[B11]] maximalMerge, and Frame input labels serve [[A1]] visualGraphCalculator.

This spec defines the baseline rules for every node class and op module under `src/graph/nodes/`. Files implementing a specific mechanism (units, dates, errors, or a family's merge) cite that mechanism's leaf in their own header; this spec's `covers:` line lets `dte blast` and `dte coverage` cover all node files without repeating a citation in every file.

A **node class** is the headless model of one card, declaring its sockets, saved fields, and `data()` method for computing outputs from inputs. An **op module** (`*Ops.ts`) holds a family's operation names, their metadata, and the pure helpers shared with its card and components; shared computations between a node class and formula functions live in the Rust core ([[node-bodies]]).

```mermaid
mindmap
  root(("a node class"))
    identity
      ["a GraphNode: its class name<br>is the saved type"]
      ["unknown on load: a Placeholder"]
    saved fields
      ["init: extractInit, plain JSON"]
      ["literals, stringLiterals:<br>only if edited inline"]
      ["valueKeys: extensible rows"]
    ports
      ["inputs, outputs: GraphInput,<br>GraphOutput, each with a socket"]
      ["inputRoles: data, setting, picks"]
      ["socketDocs, frameHints"]
    declarations
      ["unitAware: sees units"]
      ["noWidenInputs: takes a Cube as is"]
      ["passthrough(): which inputs it<br>hands on unchanged"]
    ["data(): outputs from inputs"]
      ["shares its kernel with the<br>formula"]
```

## A new function across the app

A function that exists as both a formula and a card is declared in three decoupled places: its call-table row and Rust function, its node class in TypeScript and Rust, and its **listing** (the catalog entries that make it searchable, [[add-menu]]). The `add-node` skill walks through the steps; the diagram and table below map each declaration and the tests that verify consistency. A formula-only function needs the first group plus an Excel name in its listing, whereas a card with no formula equivalent (such as a Frame verb, figure, or input node) needs the last two.

```mermaid
flowchart TB
    subgraph formula["the formula: a name in the formula bar"]
        fbody["the body: an arm of route<br>(excel_functions.rs, fns_*.rs;<br>a pack's in fns_packs.rs)"]
        traits["its call-table row (call_traits.json):<br>kind and prep (routing), free (orient),<br>matrixArgs, checksCx, scalar,<br>roles, blanks (empty slots), refusal"]
        arity["FUNCTION_ARITY and its<br>signature hint (excelFunctions.ts,<br>formulaSignatureTable.ts)"]
        roles["ARG_ROLES (inputRoles.ts):<br>the same roles, for cards"]
        units["its unit class (unit_dims.rs);<br>without one a dimensioned<br>argument is #UNIT!"]
    end
    subgraph card["the node"]
        cls["the class (src/graph/nodes/*.ts):<br>sockets from shared.ts, saved fields<br>in INIT_FIELD_ORDER, data() = nodeOnCore"]
        decl["its declarations: inputRoles (rolesFrom),<br>literals only if edited inline, unitAware,<br>passthrough(), noWidenInputs, coreFields"]
        cbody["its body in Rust:<br>nodes/family.rs, reached by nodes::run,<br>listed in DIRECT"]
        ui["kind.ts (its accent), a component,<br>components/index.ts, nodeRegistry.ts"]
    end
    subgraph find["its listing (add-menu.md)"]
        leaf["a catalog leaf (nodeCatalog.ts): label,<br>description, keywords, accent, fx"]
        ops["an op of a family: OP_META,<br>NODE_OPS"]
        excel["its Excel names: NODE_EXCEL"]
        insp["socketDocs, frameHints:<br>the Inspector's socket notes"]
    end
    cbody -->|"the same kernel,<br>or the function by name"| fbody
    decl -->|"rolesFrom"| roles
    roles -.->|"must match (inputRoles.test.ts)"| traits
    leaf -->|"fx, else the despaced label:<br>the formula name"| fbody
    ops --> leaf
    excel --> leaf
```

Each declaration in the map and the spec that governs it:

| Declaration | What it defines | Governed by |
|---|---|---|
| An arm of `route` | The Rust body that implements the formula name. | [[formula-language#The registry]] |
| `call_traits.json` | Call routing (`kind`, `prep`), vector direction (`free`), whether matrices reach the body (`matrixArgs`), whether complex values are refused beforehand (`checksCx`), arguments where lists lift (`scalar`), per-argument roles and empty-slot behavior, and blocked-name messages. | [[formula-language#The registry]], [[formula-language#Argument routing]], [[input-roles]] |
| `FUNCTION_ARITY` and the signature table | The argument count and the signature hint shown in the editor. | [[formula-language#The registry]] |
| `ARG_ROLES` | Each argument's role (data, setting, required, picks), matching the call table. | [[input-roles#The declaration]] |
| A unit class in `unit_dims.rs` | The unit dimension carried by the formula result. | [[unit-flow#Formula dimensions]] |
| The class and `INIT_FIELD_ORDER` | The card's sockets and saved fields in serialization order. | This spec, [[save-format]] |
| `data() = nodeOnCore` | Delegation of node evaluation to Rust. | [[node-bodies]] |
| `inputRoles`, literal maps, `unitAware`, `passthrough()`, `noWidenInputs` | Socket roles, inline-editable literal maps, unit awareness, passthrough inputs, and Cube-preserving inputs. | This spec, [[inline-literal-maps]], [[unit-flow]], [[compute-pass]] |
| `coreFields` | Runtime fields read by the Rust body that are not persisted (such as a resolved angle mode). | [[node-bodies#The call]] |
| `nodes::run`, `DIRECT` | Rust body dispatch by class name, and the classes the engine invokes directly in Rust without JavaScript mediation. | [[node-bodies]], [[graph-core#Direct calls]] |
| `kind.ts`, the component, and the registry | The card's accent color, its React component, and the class-to-component registry also read by persistence. | [[components]] |
| The catalog leaf, `OP_META`, `NODE_OPS`, `NODE_EXCEL` | The card's label, description, search keywords, and formula name; an op family's operations; and its Excel names. | [[add-menu]] |
| `socketDocs`, `frameHints` | Per-socket notes shown in the Inspector and example Frames for Frame inputs. | This spec |

Tests that verify each layer:

```mermaid
mindmap
  root(("the checks"))
    ["the formula"]
      ["rangeRouting.test.ts, rangeLift.test.ts:<br>a range function's routing and lifts"]
      ["vectorOrient.test.ts: every free<br>function on a list and a column"]
      ["inputRoles.test.ts: roles within arity,<br>the same on both sides"]
      ["coreConformance.test.ts:<br>the frozen answers"]
    ["the card"]
      ["the family's vitest file"]
      ["coreNodes.test.ts, cargo test --test nodes:<br>the body's frozen cases"]
      ["directBodies.test.ts: DIRECT is the<br>classes whose data() is their body"]
      ["persistenceSweep.test.ts:<br>every field saved or transient"]
      ["coerceInputs.test.ts: a typeable<br>list declares stringLiterals"]
      ["readInputSweep.test.ts: no ?? literal"]
    ["the listing"]
      ["catalogRegistry.test.ts: every class<br>built by a leaf, Excel names resolve"]
      ["nodeOps.test.ts: every op reachable"]
      ["formulaNodeCoverage.test.ts,<br>formulaNodeParity.test.ts:<br>cards and formulas cover each other"]
      ["catalogSearch.test.ts: queries<br>land on their cards"]
    ["the whole graph"]
      ["socketConnect.test.ts: the lattice"]
      ["seeds.test.ts, seedsCompute.test.ts:<br>every seed loads and computes"]
```

## Identity and persistence

- **Node class model:** Every node class extends `GraphNode` (`graphModel.ts`), with `GraphInput` and `GraphOutput` ports holding sockets. Ports change only through `addInput`, `removeInput`, `addOutput`, `removeOutput`, `moveInputLast`, a port's `socket` setter, and a `MutableSocket`'s `setType` so mutations propagate to the graph core while the node is in an editor; `inputs` and `outputs` are read-only otherwise ([[graph-core#The model]]).
- **Persisted type identity:** The class name is the persisted type and must remain preserved and unique, because renaming a class changes the save format ([[save-format#The persisted type is the class name]]).
- **Unknown types load as Placeholders:** An unknown saved type loads as a `PlaceholderNode` and saves back out identically without losing data ([[C35]] unknownViaPlaceholder). `PlaceholderNode` is omitted from the Add-menu catalog and instantiated only by the loader. It preserves the original type, init, and literal maps verbatim, rebuilds saved socket keys (adoptive inputs and `trueany` outputs) so existing cables survive, and emits `#REF!` naming the missing type on every output.
- **Explicit field persistence:** Every field on a node class is either persisted or intentionally transient, enforced by the persistence sweep ([[save-format#Every field is persisted or deliberately transient]]). `extractInit` is a fixed point—saving a freshly loaded node yields the same init—and produces plain JSON ([[save-format#The capture is a fixed point, and plain JSON]]).
- **Extensible rows rebuild exact keys:**
  - A card with addable rows (flat value rows `v0`, `v1`, …, or paired rows such as `column0` and `value0`) rebuilds the exact saved keys from `valueKeys` on load and paste rather than generating a fresh sequence (paired cards read row IDs via `pairIdsFromKeys`), keeping saved literals and cables aligned with their rows.
  - Saved files always include `valueKeys`; when hand-written or AI-authored text form omits them, `readTextForm` infers rows via `withImpliedRows` (`textFormRows.ts`) whenever a cable, inline value, or per-row setting (`condConfig`, `keyOrder`) names a row index. Without that inference, a filter's `condConfig` was ignored unless `valueKeys` was present, causing `{"0": {"op": "neq"}}` to evaluate as the default `gt`.
  - Insertion order defines row semantics (such as stack order or left-to-right concatenation). Any fixed input positioned after extensible rows (SWITCH's Default, IFS's Otherwise, Merge Plots' Options) is moved back to the end by `moveInputLast` each time a row is added so live socket order matches reload order.
- **Typed union settings:** Any setting field with fixed string choices (`how: JoinHow`, `dir: "asc" | "desc"`) is declared with that union type rather than `string`. `scripts/setting-choices.mjs` extracts every such field from the class types into `src/graph/settingChoices.json`, which the graph validator checks saved or AI-written values against and which AI grounding lists, preventing duplicate lists ([[engineering#One declaration per fact]]). Regenerate the file via `node scripts/setting-choices.mjs` after changing class settings (`setting-choices.test.ts` fails while stale). Operations keep their labeled vocabulary (`OP_META`, `opVocab.ts`), read from `op` or from `agg` on cards where the aggregator is an argument ([[C26]] opArgDistinct).

Tests: `persistenceSweep.test.ts` ([[save-format#Capturing a node's `init`]]); `sourceInvariants.test.ts` checks that both bundler configurations preserve class names.

## Formula registrations and op modules

- **Single formula contract:** Each formula function's routing, argument roles, and empty-slot behavior live in one place, the core's call table (`data/call_traits.json`), and its arity lives in `FUNCTION_ARITY`. Routing is derived from that table rather than a hand-maintained list ([[formula-language#The registry]], [[engineering#Lists of names are generated]]).
- **Graph-free op modules and shared kernels:** Op modules never import from the graph model ([[engineering#The formula path is graph-free]]). Every card and its formula share one implementation kernel ([[C17]] shareImpl): the node calls either the formula function by name or the shared kernel directly.
- **Merging variants into one card:** A variant belongs as a selector on an existing card rather than a sibling node ([[B11]] maximalMerge). An operation selects a different function, whereas an argument parameterizes the same function ([[C26]] opArgDistinct). Every merge follows these mechanics:
  - An op's formula name is `fx ?? despace(label)`. Declare `fx` when the real name uses an Excel spelling or a bare label (for example, distribution `normal` → NORM.DIST). Never evade a [[formula-language#Derived names are unique]] collision by reclassifying an op family as an argument or inventing a parallel presentation flag: the selector that names the node is always `op`, and the accent color follows it.
  - Selector-driven socket swaps prune departing keys through `dropInputCables` before calling `removeInput` ([[input-cable-pruning#The ordering rule]]), keep per-op shapes in a spec table (the `DIST_SPECS` pattern), and carry state across switches by meaning (PDF↔PMF, inverse variants → Inverse).
  - Where combinations are few, flat ops are preferred over adding a second picker so each op retains its own hover description and no extra saved field is required (such as Hypothesis Test's six tests and Rank & Percentile's INC and EXC forms).
  - A merge keeps the old Add-menu leaf types so `NODE_EXCEL` and the Function Reference remain intact, with merged nodes inventoried in `docs/node-coverage.md`; old saves load as Placeholders ([[B7]] preAlphaBreakFreely).
  - After a merge, run `nodeOps.test.ts` and `formulaNodeCoverage.test.ts` alongside the parity, catalog, and seed suites.

```mermaid
mindmap
  root(("a picker on a card"))
    ["an op: a different function"]
      ["stored as op"]
      ["a family in NODE_OPS"]
      ["OpSelect or OpToggle,<br>top of the card, accent color"]
      ["its own formula name"]
    ["an argument: a parameter<br>of the same function"]
      ["stored under its own name:<br>side, order, agg, view"]
      ["ArgSelect or SegToggle,<br>its own row, neutral"]
      ["a parameter in the formula:<br>SORT(list, index, order)"]
```

- **Op vs. argument classification:** The field name defines the entire classification ([[C26]] opArgDistinct):
  - **Operations (`op`):** An operation is stored in a field named `op`, declared as a family in `NODE_OPS`, and selected via `OpSelect` or `OpToggle` at the top of the card in the card's accent color.
  - **Arguments:** An argument is stored under its own name (`side`, `order`, `agg`, `view`, `condition`) and selected via a neutral `ArgSelect` or `SegToggle` in its own row, with search terms placed in the host leaf's `keywords`. In formulas, arguments appear as parameters of the node's single function (`SORT(list, index, order)`, `RUNNING(op, list, [window])`, `PADTEXT(text, width, [side])`). Nothing exists between these two categories: never introduce a `kind` switch, an `arg` flag, an argument family in `NODE_OPS`, or an argument stored as `op`.
  - **Aggregators:** An aggregator is an argument whenever the host node performs a broader task that the aggregator only parameterizes: Group Lists, GROUPBY, Cube Rollup, and Running each select SUM, AVERAGE, MIN, and similar aggregators as an argument with no separate formula name per aggregator. Aggregate is the exception because the aggregator is the entire node, making it an op. Missing search hits for aggregator names are addressed by adding `keywords` on the host leaf rather than adding one search row per aggregator.
  - **Classifying a new picker:** Weigh all signals together—whether the choice could arrive computed, whether it has an independent name users would search for, whether it is meaningless without its host, and (as corroboration only) whether it is an Excel function. [[formula-language#Derived names are unique]] overrides when choices would share a formula name, and a per-choice formula name follows from the classification rather than deciding it.
  - **Examples:** Distribution's `.RT` forms have search rows because Distribution is an op family, not because arguments may be searchable. Gauge's Dial and Bar modes are an argument (`mode`, a `SegToggle`) because users do not search for "dial" and Gauge has no formula surface. Whether every op is callable from a formula belongs to [[D73]] nodeCoversFormula rather than this classification; picker components and layout live in `DESIGN.md` § Op pickers.
- **Formula parity on nodes:** Every node covers everything its formula supports ([[D73]] nodeCoversFormula). A card whose body calls a formula function by name passes the function's full argument list, and a node with its own computation covers every mode via one shared kernel whenever possible (for example, the REGEX card and REGEX formulas run the core's regex engine in `text_ops.rs`). Arguments whose meaning exists only in a cell grid, or arguments accepted and ignored by the formula (such as IRR's guess), omit sockets and record the reason against that function.

Tests:

- `nodeOps.test.ts` checks that every op is reachable, and `formulaNodeCoverage.test.ts` checks that cards and formulas cover each other.
- `sourceInvariants.test.ts` checks that every `OpSelect` and `OpToggle` binds `op`, that no `ArgSelect` or `SegToggle` binds `op` or carries the retired `arg` prop ([[C26]] opArgDistinct), and that no component writes an op's catalog label into `node.label` ([[add-menu#Naming a placed node]]).

## Reading inputs

- **Value-semantics input handling:** `data()` reads inputs according to [[value-semantics#Reading an input]]:
  - Null is never treated as zero: totals skip null values, and cell-by-cell operations propagate them ([[C24]] arraySemantics).
  - An error overrides a missing value in the same cell ([[C24]] arraySemantics).
  - Producers convert non-finite results into classified errors rather than emitting them bare ([[C24]] arraySemantics).
  - An input ignores units only when declared unit-blind ([[C25]] firstClassUnits).
- **Wired beats literal, even when blank:** A connected cable's value wins even when it carries null; only an unwired slot falls back to the card's typed literal ([[D86]] blankRoles). Cards check connection presence (`readInput` or `inputs[key]?.length`) rather than `?? literal`, which would hide a wired blank behind the literal. Setting and pick sockets declare their roles (`static inputRoles`, usually via `rolesFrom` on their formula twin) and read via `readRole` ([[input-roles]]). Unwired slots read through their single backing field (`Call::unwired`, [[inline-literal-maps#One field per input]]).
- **Unit-aware nodes (`unitAware = true`):** A class setting `unitAware = true` receives intact `UnitCell` tags and performs dimension algebra directly ([[unit-flow]]); every other class receives bare magnitudes. Presentation cards that display wired values (Report, Dashboard, HTML Page) also set `unitAware = true` so amounts display with their units rather than as bare numbers ([[C25]] firstClassUnits).
- **Cube passthrough (`noWidenInputs`):** A class that accepts a Cube unchanged lists that input key in `noWidenInputs` so the coercion wrapper skips rank widening and lets the class execute its own Cube branch ([[frame-model#Frames and Cubes]]).
- **Deterministic volatile draws:** Volatile cards freeze their random draws per recalc generation. Rust bodies request draws from the engine, which holds them for the active recalc generation ([[compute-pass#Volatile nodes and the recalc generation]]); TypeScript draws key on `getRecalcGen` in `process.ts`, and nothing calls bare `Math.random()` ([[C23]] calcModes). Only the raw draw is frozen: live inputs such as bounds apply on every evaluation so changing a bound rescales the existing draw instead of rerolling.
- **No column name is reserved** ([[B28]] wysiwygValues): a card never changes what it computes because an input table happens to hold a column of some name. Every column a card reads is one the card names in a field or setting the person can see. The Solver's bounds and integer rule are limits on Each option's Amount ([[frame-analysis-verbs#Solver]]), not Min, Max or Whole columns (the author, 2026-12-09: reserving column names is "a bad bad horrible antipattern"). Still open: the Allocator finds its weight and range columns by the names weight, value, min and max, and Shortest Path's Links and Greedy Queue's transitions require columns named From and To (`docs/backlog.md`).
- **Sinks never perform side effects in `data()`** ([[B18]] safeToShare): A class with an irreversible external effect (such as a disk write) computes only a preview in `data()`. The effect lives in `run()`, invoked only from the node's Run button or an explicit CLI run (`scripts/run-graph.ts --run <label>`), and only while the `enabled` arm flag is on. When Sketch mode is active, `run()` executes through `withExactPass` (`process.ts`) to run a forced full exact pass before writing so files, notes, and tasks contain every row rather than a sample. The `enabled` flag never persists: it is excluded from `extractInit`, so reloading, pasting, or restoring a Placeholder always starts disarmed.

```mermaid
flowchart LR
    d["data()"] --> prev["a preview only:<br>never writes"]
    btn["the Run button,<br>or a CLI --run"] --> armed{"armed? (enabled,<br>never saved)"}
    armed -->|no| nothing["nothing"]
    armed -->|yes| sk{"Sketch selected?"}
    sk -->|yes| exact["an exact full pass first<br>(withExactPass)"] --> run["run(): the write"]
    sk -->|no| run
```

Tests:

- `readInputSweep.test.ts` enforces [[value-semantics#Reading an input]].
- `sourceInvariants.test.ts` enforces each rule across node files (failing any new violation unless explicitly sanctioned with a reason): no node reads a cable via `?.[0] ?? <fallback>`, any node file running dimension algebra declares `unitAware`, any node file calling `Math.random` keys on `getRecalcGen`, no `data()` body references a write API, and any node file firing an alert gates on `isGraphRebuilding()`.

## Sockets

- **Prune cables before removing sockets:** Any method that removes sockets returns the departing keys so the caller runs `dropInputCables` before calling `removeInput` ([[input-cable-pruning#The ordering rule]]).
- **Reconcile after in-place socket retypes:** Swapping `socket` on an existing input or output emits no connection event, so methods performing in-place swaps (`setOp`, `setMode`, `setDataType`) signal that they did so, and callers follow with `retypeOutputCables` for outputs or prune incompatible input cables before the swap ([[type-propagation-on-in-place-socket-retype#Control-driven socket swaps]]).
- **Inline literal maps:** A literal map exists if and only if the card edits values inline ([[C28]] literalsIffEditable; [[inline-literal-maps]]). A wildcard input row keeps its typed cell in strictly one of `literals` or `stringLiterals`.
- **Catalog warnings:** A card with intentional behavior that a user might otherwise mistake for a fault declares `warning` beside `description` on its catalog entry (for example, the Unit Circle node intentionally returns blank where a function is undefined, suppressing `#DIV/0!`). The Function Reference shows `warning` under the description and the Add menu appends it in the tooltip. Warnings are strictly for surprising intentional behavior, never general usage tips.
- **Socket documentation (`socketDocs`):** A node class may declare a static `socketDocs` map (socket key to one plain-English sentence beyond the type name) for the Inspector's per-socket details, read through `socketDocFor(node, key)`. Declaring it statically on the class matches `frameHints` and `literals`, keeping notes beside their sockets and intact under minification. Most sockets omit it because the label and `SOCKET_TYPE_LABELS` already explain them.

Tests: `sourceInvariants.test.ts` checks that files retyping sockets in place reference the reconciler and reconcile on the owning editor (`getOwningEditor`, never `getActiveEditor`).

### Frame input labels

A Frame input's label names the columns it expects in order, while an input that accepts arbitrary columns uses a plain noun; the label never states the socket shape, which the socket already indicates ([[components#The design system]]). Because the label is the only place a user sees expected columns before wiring, this rule would reopen only if nodes gained another pre-wiring way to preview expected schemas.

- **Label grammar:** Column-specific labels list expected column roles in order as Title-case words joined by `" + "` (`From + To + Value`, `Label + Value`). Standard column groups may shorten to standard initialisms (`Date + OHLC`), never spaced-out single letters. An input expecting no particular columns uses one plain Title-case noun (`Frame`, `Data`, `Series`). A Frame input with an example table reads its columns by position, whatever their headers (author, 2026-12-23: "structured frames means reading by position"); columns are matched by name only where the card gives a person a way to pick them, such as the columns popup ([[config-popups]]). Labels never include bracketed shape tags (`(2-D)`, `(list)`), which the socket and Socket Legend already show. Every role-labeled input declares its example in the class's static `frameHints` map under the input key (`frameHint.ts`), with column names matching the label's roles in order.
- **Matching example Frames:** Every role-labeled input displays a matching example table with headers whose columns follow the label in order, expanding standard initialisms (`OHLC` expands to Open, High, Low, Close). Every example—whether or not its label lists specific columns—contains 3 to 5 complete rows whose cells match the declared column types. Because missing or drifted examples mislead users, tests enforce alignment mechanically.

*Exception:* The λ-table inputs in `nodes/tableLambda.ts` are named for the λ arguments they bind (`Values (value)`, `value2 (optional)`), scoped to that file. **Removed by:** switching those nodes to bind by column name instead.

Tests: `sourceInvariants.test.ts` checks that every Frame input label parses under the grammar, and `frameHint.test.ts` validates every role-labeled input's example Frame.
