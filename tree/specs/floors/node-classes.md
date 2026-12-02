---
aliases: ["Node classes and op modules"]
tags: [spec, floors]
---
<!-- [[save-format#A save loses nothing quietly]], [[C17]] shareImpl, [[C25]] firstClassUnits, [[C23]] calcModes, [[C28]] literalsIffEditable, [[C35]] unknownViaPlaceholder, [[B11]] maximalMerge, [[A1]] visualGraphCalculator, [[D86]] blankRoles; covers: src/graph/nodes/*.ts -->

# Spec: Node classes and op modules

Serves [[save-format#A save loses nothing quietly]], [[C17]] shareImpl, [[C25]] firstClassUnits, [[C23]] calcModes and [[C28]] literalsIffEditable, with [[C35]] unknownViaPlaceholder and [[D86]] blankRoles. Node merges and control-driven socket swaps serve [[B11]] maximalMerge; frame input labels serve [[A1]] visualGraphCalculator.

This is the floor every node class and op module under `src/graph/nodes/` is built to. A file that implements a specific mechanism (units, dates, errors, a family's merge) cites that leaf in its own header. This spec's `covers:` line is what `dte blast` and `dte coverage` read instead of a citation in every file.

A **node class** is the headless model of one card: its sockets, its saved fields and its `data()`, which computes outputs from inputs. An **op module** (`*Ops.ts`) holds a family's op names, their metadata and the few pure helpers its card and components share; the calculations a class and its formula functions share are the core's ([[node-bodies]]).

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

A function that is both a formula and a card is declared in three places that never import each other: its call-table row and Rust function, its node class in TypeScript and Rust, and its **listing**, the catalog entries that make it findable ([[add-menu]]). The `add-node` skill walks the steps; this is the map of what each one is and which check catches a gap. A function that is only a formula needs the first box and an Excel name in its listing; a card no formula expresses (a Frame verb, a figure, an input) needs the last two.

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

Each declaration in the map, and the spec that governs it:

| Declaration | What it says | Governed by |
|---|---|---|
| an arm of `route` | the body that answers the formula name | [[formula-language#The registry]] |
| `call_traits.json` | how a call routes (`kind`, `prep`), its vector direction (`free`), whether a matrix reaches the body (`matrixArgs`) and a complex value is refused before it (`checksCx`), the arguments a list lifts in (`scalar`), each argument's role and empty-slot reading, a blocked name's message | [[formula-language#The registry]], [[formula-language#Argument routing]], [[input-roles]] |
| `FUNCTION_ARITY`, the signature table | the argument count and the hint the editor shows | [[formula-language#The registry]] |
| `ARG_ROLES` | each argument's role (data, setting, required, picks), the same as the call table's | [[input-roles#The declaration]] |
| a unit class in `unit_dims.rs` | what dimension the answer carries | [[unit-flow#Formula dimensions]] |
| the class, `INIT_FIELD_ORDER` | the card's sockets and saved fields, in the save's order | this spec, [[save-format]] |
| `data() = nodeOnCore` | the node's work is done in Rust | [[node-bodies]] |
| `inputRoles`, literal maps, `unitAware`, `passthrough()`, `noWidenInputs` | which roles its sockets take, which values it types inline, whether it sees units, which inputs it hands on unchanged, whether a Cube arrives as is | this spec, [[inline-literal-maps]], [[unit-flow]], [[compute-pass]] |
| `coreFields` | run-time fields the body reads that no save keeps (a resolved angle mode) | [[node-bodies#The call]] |
| `nodes::run`, `DIRECT` | the Rust body's dispatch by class name; the classes the engine calls in Rust with no JavaScript between | [[node-bodies]], [[graph-core#Direct calls]] |
| `kind.ts`, the component, the registry | the card's accent, its face, and the class-to-component table persistence also reads | [[components]] |
| the catalog leaf, `OP_META`, `NODE_OPS`, `NODE_EXCEL` | its name, description, search words and formula name; an op family's ops; its Excel names | [[add-menu]] |
| `socketDocs`, `frameHints` | the Inspector's sentence per socket, and an example table per frame input | this spec |

What catches a gap:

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

- **A node class is a `GraphNode`** (`graphModel.ts`), its ports `GraphInput`s and `GraphOutput`s holding sockets. Its ports change only through `addInput`, `removeInput`, `addOutput`, `removeOutput`, `moveInputLast`, a port's `socket` setter and a `MutableSocket`'s `setType`, which reach the graph core while the node is in an editor; `inputs` and `outputs` are read-only otherwise ([[graph-core#The model]]).
- **The class name is the persisted type.** It is kept and unique, so renaming a class changes the save format ([[save-format#The persisted type is the class name]]).
- **An unknown saved type loads as a Placeholder** and saves back out as itself, losing nothing ([[C35]] unknownViaPlaceholder). `PlaceholderNode` is not in the Add-menu catalog; only the loader builds one. It keeps the original type, init and literal maps verbatim, rebuilds the saved socket keys (adoptive inputs, `trueany` outputs) so the cables survive, and every output emits `#REF!` naming the missing type.
- **Every field is either persisted or deliberately transient**, and the persistence sweep knows which ([[save-format#Every field is persisted or deliberately transient]]). `extractInit` is a fixed point, so saving a freshly loaded node gives back the same init, and its output is plain JSON ([[save-format#The capture is a fixed point, and plain JSON]]).
- **Extensible rows rebuild their exact keys.** A card with addable rows (value rows `v0`, `v1`, …, or paired rows such as `column0` and `value0`) takes the saved keys from `valueKeys` on load and paste and rebuilds exactly those, never a fresh sequence; paired cards read the ids through `pairIdsFromKeys`. Otherwise saved literals and cables stop lining up with their rows. A save always carries `valueKeys`; a text-form line written by hand or by a model may leave them out, and `readTextForm` then takes them from what the line names (`withImpliedRows`, `textFormRows.ts`): a row exists once a cable, an inline value or a per-row setting (`condConfig`, `keyOrder`) names its number. Without that a filter's `condConfig` was read only when `valueKeys` came with it, so `{"0": {"op": "neq"}}` alone ran as the default `gt`. A row's insertion order is its meaning (stack order, concatenation order, left to right). A fixed input that sits after the rows (SWITCH's Default, IFS's Otherwise, Merge Plots' Options) is re-seated last by `moveInputLast` each time a row is added, so the live socket order is the one a reload rebuilds.

- **A setting with fixed choices is typed as their union.** A field that takes one of a few words (`how: JoinHow`, `dir: "asc" | "desc"`) is declared with that union type, never as `string`: `scripts/setting-choices.mjs` reads every such field off the classes' types into `src/graph/settingChoices.json`, which the graph validator checks a saved or AI-written value against and the AI grounding lists, so no second list of the choices is kept ([[engineering#One declaration per fact]]). The table is regenerated after a class's settings change (`node scripts/setting-choices.mjs`; `setting-choices.test.ts` fails while it is stale). An operation keeps its labeled vocabulary (`OP_META`, `opVocab.ts`), read from `op`, or from `agg` on the cards whose aggregator is an argument ([[C26]] opArgDistinct).

Tests: `persistenceSweep.test.ts` ([[save-format#Capturing a node's `init`]]); `sourceInvariants.test.ts`: both bundler configs keep class names.

## Formula registrations and op modules

- **A formula function's contract lives in one place**, the core's call table (`data/call_traits.json`): its routing, its argument roles and its empty-slot readings; its arity is `FUNCTION_ARITY`. Routing is derived from that table, never from a hand-kept list ([[formula-language#The registry]], [[engineering#Lists of names are generated]]).
- **An op module imports nothing from the graph model** ([[engineering#The formula path is graph-free]]). **A card and its formula share one kernel** ([[C17]] shareImpl): the node calls the formula's function by name, or its kernel.
- **A variant is a selector on the existing card, never a sibling node** ([[B11]] maximalMerge). An op is a different function; an argument is a parameter of the same function ([[C26]] opArgDistinct). A merge follows these mechanics, each of which was once gotten wrong:
  - An op's formula name is `fx ?? despace(label)`. When the real name is an Excel spelling or the label went bare, declare `fx` (distribution `normal` → NORM.DIST). Never dodge a [[formula-language#Derived names are unique]] collision by reclassifying the family as an argument or inventing a parallel presentation flag: the selector that names the node is the `op` field, and the accent follows.
  - Selector-driven socket swaps prune departing keys through `dropInputCables` before `removeInput` ([[input-cable-pruning#The ordering rule]]), keep the per-op shape in a spec table (the `DIST_SPECS` pattern), and carry state across a switch by meaning (PDF↔PMF, inverse variants → Inverse).
  - Where the combinations are few, flat ops beat a second picker: each op keeps its own hover description and no new saved field is needed (Hypothesis Test's six tests, Rank & Percentile's INC and EXC forms).
  - A merge keeps the old Add-menu leaf types, so `NODE_EXCEL` and the Function Reference are untouched; the merged nodes are inventoried in `docs/node-coverage.md`. Old saves load as Placeholders ([[B7]] preAlphaBreakFreely).
  - After a merge, run `nodeOps.test.ts` and `formulaNodeCoverage.test.ts` beside the parity, catalog and seed suites.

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

- **The field name is the whole op/argument classification** ([[C26]] opArgDistinct). An op is stored in a field named `op`, declared as a family in `NODE_OPS`, and picked with `OpSelect` or `OpToggle` at the top of the card, in the accent color. An argument is stored under its own name (`side`, `order`, `agg`, `view`, `condition`) and picked with a neutral `ArgSelect` or `SegToggle` in its own row; its search words go in the host leaf's `keywords`. Nothing sits between the two: no `kind` switch, no `arg` flag, no argument family in `NODE_OPS`, no argument stored as `op`. In a formula an argument is a parameter of the node's one function: `SORT(list, index, order)`, `RUNNING(op, list, [window])`, `PADTEXT(text, width, [side])`.
  - **An aggregator is an argument when the host has a job the aggregator only parameterizes.** Group Lists, GROUPBY, Cube Rollup and Running each pick SUM, AVERAGE, MIN and so on as an argument, with no function name per aggregator. Aggregate is the exception: the aggregator is the whole node, so it is an op. If users search for aggregator names and miss, the fix is more `keywords` on the host leaf, never a search row per aggregator.
  - **Classifying a new picker.** Weigh the signals together; none wins on its own. Would the user pick it, or could it arrive computed? Does it have its own name? Would the user search for it? Is it meaningless without its host? Is it an Excel function (which only corroborates)? [[formula-language#Derived names are unique]] can overrule: choices that would share a formula name can't be ops. A per-choice formula name follows from the answer, never decides it.
  - Distribution's `.RT` forms have search rows because Distribution is an op family, not because arguments may be searchable. Gauge's Dial and Bar are an argument (`mode`, a `SegToggle`): nobody searches for "dial", and the card has no formula surface. Whether every op is callable from a formula is [[D73]] nodeCoversFormula's business, not this classification's. The picker components and their layout: `DESIGN.md` § Op pickers.
- **A node reaches everything its formula does** ([[D73]] nodeCoversFormula). A card whose body calls a function by name passes the function's full argument list. A node with its own computation covers every mode the registration does, preferably through one shared kernel: the REGEX card and the REGEX formulas run the core's one regex engine (`text_ops.rs`). An argument whose meaning lives only in a cell grid, or one the formula accepts and ignores (IRR's guess), has no socket; the reason is recorded against that function.

Tests:

- `nodeOps.test.ts`: every op reachable; `formulaNodeCoverage.test.ts`: cards and formulas cover each other.
- `sourceInvariants.test.ts`: every `OpSelect` and `OpToggle` binds the node's own `op`, no `ArgSelect` or `SegToggle` does and no picker carries the retired `arg` prop ([[C26]] opArgDistinct), and no component writes an op's catalog label into `node.label` ([[add-menu#Naming a placed node]]).

## Reading inputs

- **`data()` reads inputs the value-semantics way** ([[value-semantics#Reading an input]]):
  - a null is never treated as zero: a total skips it and cell-by-cell work passes it on ([[C24]] arraySemantics);
  - an error beats a missing value in the same cell ([[C24]] arraySemantics);
  - a producer turns a non-finite result into a classified error rather than emitting it bare ([[C24]] arraySemantics);
  - an input ignores units only where that input is declared unit-blind ([[C25]] firstClassUnits).
- **Wired beats literal, even when blank.** A connected cable's value wins even when it carries null; only an unwired slot falls back to the card's typed literal ([[D86]] blankRoles). So a card tests connection presence (`readInput`, or `inputs[key]?.length`), never `?? literal`, which would hide a wired blank behind the literal. A setting or pick socket declares its role (`static inputRoles`, usually `rolesFrom` its formula twin) and reads through `readRole` ([[input-roles]]). An unwired slot is read through its one field (`Call::unwired`, [[inline-literal-maps#One field per input]]).
- **A unit-aware class sets `unitAware = true`.** It then receives `UnitCell` tags intact and runs the dimension algebra itself ([[unit-flow]]); every other class sees bare magnitudes. A card that only shows what it is wired (Report, Dashboard, HTML Page) is unit-aware too, so a wired amount prints with its unit rather than as a bare number ([[C25]] firstClassUnits).
- **A class that takes a Cube as is lists the input in `noWidenInputs`**, so the coercion wrapper skips rank widening there and the class runs its own Cube branch ([[frame-verbs]] § Frames and Cubes).
- **A volatile card freezes its random draw per recalc.** Its body asks the call for its draws, which the engine holds for the recalc generation ([[compute-pass#Volatile nodes and the recalc generation]]); a TypeScript draw keys on `getRecalcGen` in `process.ts`. So every read within one recalc sees the same value, and nothing calls a bare `Math.random()` ([[C23]] calcModes). The raw draw is what freezes; live inputs such as bounds apply to it on every call, so a new bound rescales the same draw instead of rerolling.
- **A sink never acts from `data()`** ([[B18]] safeToShare). A class with an irreversible external effect (a disk write) computes only a preview in `data()`. The effect lives in `run()`, which fires only from the node's Run button or an explicit CLI run (`scripts/run-graph.ts --run <label>`, which stands in for the button), and only while the `enabled` arm flag is on. While Sketch is selected, `run()` goes through `withExactPass` (`process.ts`), which runs a forced exact full pass before the write, so a file, note or task carries every row rather than the sample. The arm flag never persists: it is left out of the `extractInit` whitelist, so every load path (reopening a save, paste, Placeholder restore) starts disarmed.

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

- `readInputSweep.test.ts` ([[value-semantics#Reading an input]]).
- `sourceInvariants.test.ts`, each sweep failing a new file that forgets its rule unless it is sanctioned with a reason: no node reads a cable as `?.[0] ?? <fallback>`; a node file that runs the dimension algebra declares `unitAware`; a node file calling `Math.random` keys on `getRecalcGen`; no `data()` body references a write API; a node file firing an alert gates on `isGraphRebuilding()`.

## Sockets

- **A socket that is about to disappear loses its cables first.** A method that removes sockets returns the departing keys, so the caller runs `dropInputCables` before `removeInput` ([[input-cable-pruning#The ordering rule]]).
- **A socket retyped in place reconciles everything downstream** ([[type-propagation-on-in-place-socket-retype#Control-driven socket swaps]]). Swapping `socket` on an existing input or output fires no connection event, so the method that does it (`setOp`, `setMode`, `setDataType`) says so, and the caller follows with `retypeOutputCables` for outputs, or prunes an input's incompatible cables before the swap.
- **A literal map exists if and only if the card edits it inline** ([[C28]] literalsIffEditable; [[inline-literal-maps]]). A wildcard input row keeps its typed cell in exactly one of `literals` and `stringLiterals`.
- **A warning is opt-in and lives on the catalog entry.** A card that does something on purpose a user would otherwise take for a fault declares `warning` beside its `description` (Unit Circle answers a blank where a function is undefined, so it suppresses `#DIV/0!` on purpose). The Function Reference shows it under the description and the Add menu's tooltip after it. A warning is for that alone, never for usage tips.
- **Socket docs are opt-in and live on the class.** A node class may declare a static `socketDocs` map (socket key to one plain-English sentence beyond the type name) for the Inspector's per-socket detail, read through `socketDocFor(node, key)`. It has the same declare-on-the-class shape as `frameHints` and `literals`, so the text sits beside the sockets it documents and survives minification. Most sockets need none, since the label plus `SOCKET_TYPE_LABELS` already describes them.

Tests: `sourceInvariants.test.ts`: a file that retypes sockets in place references the reconciler, and a node class reconciles on the editor that owns it (`getOwningEditor`, never `getActiveEditor`).

### Frame input labels

A Frame input's label names the columns it expects, in order, and an input that takes any columns gets a plain noun; the label never states the shape, which the socket already shows ([[components#The design system]]). The label is the only place a user can see what columns a node wants before wiring it up. This would reopen if a node could show its expected columns some other way before it is wired.

- **The label grammar.** A label that names columns lists their roles in the expected order, each a Title-case word, joined with `" + "` (`From + To + Value`, `Label + Value`); a standard group of columns may shorten to its standard initialism (`Date + OHLC`), never spaced-out single letters. An input that expects no particular columns is one plain Title-case noun (`Frame`, `Data`, `Series`). A label never carries the shape in brackets (`(2-D)`, `(list)`), which the socket and the Socket Legend already show. A role-labeled input declares its example in the class's static `frameHints` map under the input key (`frameHint.ts`), and the hint's column names equal the label's roles in order.
- **Every role-labeled input shows a matching example table**. Its columns are the label's columns, in order, with a standard initialism spelled out (`OHLC` is Open, High, Low, Close). Every example, whether or not its label lists columns, is 3 to 5 full rows whose cells match the declared column types. The example is the label worked through, so the two are one promise: a labeled input with no example leaves the user guessing, and an example whose columns drift from the label shows a confidently wrong table, which is worse than none. That is why a test enforces it rather than care.

*Exception:* the λ-table inputs in `nodes/tableLambda.ts` are named for the λ argument they bind (`Values (value)`, `value2 (optional)`), since that is what the user needs to know there; the exception is scoped to that file. **Removed by:** those nodes binding by column name instead.

Tests: `sourceInvariants.test.ts`: every Frame input label parses by the grammar; `frameHint.test.ts`: every role-labeled input's example table.
