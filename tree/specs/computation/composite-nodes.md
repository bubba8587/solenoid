---
aliases: ["Composite nodes"]
tags: [spec, computation]
---
<!-- [[B15]], [[A1]], [[B11]] -->
<!-- [[C77]] compositeIsSubgraph, [[C23]] calcModes, [[B11]] maximalMerge, [[C35]] unknownViaPlaceholder, [[save-format#A save loses nothing quietly]], [[B3]] sameNodeEverywhere, [[C28]] literalsIffEditable, [[B15]] leanCore, [[C79]] packActivationIsPresentation -->

# Spec: Composite nodes

Serves [[C77]] compositeIsSubgraph, [[C23]] calcModes, [[B11]] maximalMerge, and [[C35]] unknownViaPlaceholder, alongside [[save-format#A save loses nothing quietly]], [[B3]] sameNodeEverywhere, [[C28]] literalsIffEditable, [[B15]] leanCore, and [[C79]] packActivationIsPresentation.

This spec owns the Composite node: its value model, boundary ports and markers, run modes, heavy-mode hold, internal loops, selection wrapping and unpacking, save/load serialization, and outward edit propagation. Drill-in canvas mounting, leaving, undo, and graph substitution live in [[composite-drill-in-mount-lifecycle]]; outer compute-pass retargeting lives in [[compute-pass]]; and the `init.internal` save schema is also summarized in [[save-format]].

- **Files:** `src/graph/nodes/composite.ts` (`CompositeNode`, `CompositeInputNode`, `CompositeOutputNode`, `byRowValues`, `stopConditionMet`, `solveGoalSeek`), `src/graph/compositeLogic.ts` (wrap and unpack), `src/graph/components/CompositeNode.tsx` (card, run controls, and marker cards), `src/graph/compositeEditorStore.ts`, `src/graph/compositeStaleStore.ts`, `src/graph/monteCarlo.ts` (composite-scoped sampler), `src/graph/flow/FlowCompositeOverlay.tsx`, and `src/graph/flow/drillStack.ts`.

## Terms

- **Composite:** A Composite node (`CompositeNode`, registry type `CompositeNode`) encapsulates a real subgraph and exposes only a declared boundary of input and output ports.
- **Internal editor and engine:** Each Composite node owns a private `GraphEditor` (`internalEditor`) and `DataflowEngine` (`internalEngine`). Every member node belongs exclusively to `internalEditor` and is evaluated only by `internalEngine`.
- **Port:** A boundary entry stored as a `CompositeInputPort` or `CompositeOutputPort` record on the Composite node. Every exposed input port and every output port corresponds to a socket on the card keyed by the port ID.
- **Marker:** The internal boundary node bound to a port: a `CompositeInputNode` (`"Composite Input"`) for an input port, or a `CompositeOutputNode` (`"Composite Output"`) for an output port. Each port references its marker via `internalNodeId`.
- **Seed:** An input marker's editable `defaultValue`, entered directly on the marker card inside the drill-in canvas.
- **Run mode:** The `runMode` property, set to one of `single`, `manual`, `pipeline`, `scenarios`, `data-table`, `simulation`, `goal-seek`, `montecarlo`, or `by-row`.
- **Internal pass:** A single `runPass` execution that injects every input marker's value, resets the internal engine, seeds internal loops, and fetches every output marker. Every run mode except Simulation executes one or more internal passes.
- **Heavy:** A run-mode configuration for which `isHeavyMode()` returns true. A heavy Composite node holds its last solved outputs until the user triggers Solve or Refresh.
- **Drill-in:** The full-viewport canvas editing a Composite node's `internalEditor`, opened via Edit contents.

```mermaid
mindmap
  root(("a Composite"))
    the card
      ["input ports: exposed or hidden"]
      ["output ports"]
      ["runMode and its config"]
      ["cachedOutputs: one value, or one per run"]
    ["inside: never in the outer engine"]
      ["internal editor and engine"]
      ["Composite Input markers: a seed each"]
      ["the member cards"]
      ["Composite Output markers"]
    run modes
      ["single: live"]
      ["manual: one pass on Refresh"]
      ["pipeline: manual, one chain, its steps listed"]
      ["scenarios: one pass per scenario"]
      ["data-table: one pass per combination"]
      ["goal-seek: trials toward a target"]
      ["montecarlo: one pass per draw"]
      ["by-row: one pass per input row"]
      ["simulation: a loop, round by round"]
```

## Value model

A Composite node is a subgraph container rather than a Group variant ([[C77]] compositeIsSubgraph): it has boundary sockets and a `data()` method, whereas a Group has neither.

```mermaid
flowchart LR
    subgraph outer["the outer graph: one card"]
        win["a wired input"] --> card["the Composite card"]
        card --> wout["its output sockets"]
    end
    subgraph inner["inside: a private editor and engine"]
        im["Composite Input<br>markers"] --> mem["the member cards"]
        mem --> om["Composite Output<br>markers"]
    end
    card -.->|"each internal pass sets<br>the markers' values"| im
    om -.->|"fetched: one value<br>per output port"| card
```

- **Private editor and engine:** The `CompositeNode` constructor creates `internalEditor`, attaches its internal event pipe, builds `internalEngine`, and attaches it via `internalEditor.use(internalEngine)`. Because `internalEngine` runs every member node through the same input boundary as the main canvas, internal nodes narrow inputs and guard errors identically ([[compute-pass]] § The per-node wrappers).
- **Outer engine isolation:** No internal member registers with the outer engine, enters the outer cache, or publishes entries to `cableValueStore`. The outer engine sees only the Composite node itself, whose `data()` returns one value per output port.
- **Output caching:** The Composite node stores its own results in `cachedOutputs`, keyed by output port ID. In multi-run modes, each entry holds an array (or single-column Cube of Frames/Cubes) with one entry per run in execution order.
- **Internal event pipe:** The internal pipe listens to `nodecreated`, `noderemoved`, `connectioncreated`, and `connectionremoved`; each event calls `markInternalEdit()` (incrementing `internalEditSeq`), and any connection event outside `hydrate()` also calls `settleInternalTypes()`.
- **Drill-in render tracking:** `runSeq` counts invocations of `data()`, allowing an open drill-in canvas to re-render its internal cards only when `runSeq` advances ([[composite-drill-in-mount-lifecycle]] § Undo inside a composite).
- **Nesting:** Composites nest arbitrarily; an internal member may itself be a `CompositeNode` whose `data()` executes during the enclosing Composite node's internal pass.
- **Dimensions and catalog:** The Composite card owns its size, reading `width` and `height` from `init` with defaults of `240 × 140` ([[react-flow-surface-contract#Node width and height]]). Boundary markers default to `140 × 70`. The node's catalog kind is `util`.

## Ports

### Input ports

Each input port is stored as a `CompositeInputPort` record `{ id, label, exposure, tier, internalNodeId, default? }`:

| Field | Meaning |
|---|---|
| `id` | Stable port key and card input socket key; generated as `in_<index>_<5 random base-36 chars>` unless explicitly supplied. |
| `label` | Label displayed on the card socket, synchronized from the bound marker's label. |
| `exposure` | `exposed` adds a real input socket on the card; `hidden` omits the card socket and uses only internal values. |
| `tier` | `basic` or `advanced`; persisted in saves but not yet consumed by the UI. |
| `internalNodeId` | Live node ID of the bound `CompositeInputNode` (translated to its saved ID during serialization). |
| `default` | Optional fallback value consulted below the marker's seed; set only by saved or authored documents. |

- **Socket type and card display:** Every exposed input port creates an `AdoptiveSocket` with base `trueany`: it remains a wildcard while unwired and adopts the concrete type of an incoming cable during the outer Type Settle. Because unwired wildcard sockets on a Composite node take no inline literal ([[inline-literal-maps#One field per input]]), the card displays each exposed input as a label row showing the upstream source name when wired and nothing when unwired; unwired values come from the internal marker's seed.
- **Adding and removing ports:** `addInputPort(spec)` appends the port record, creates the card socket when `exposure` is `exposed`, and returns the port ID. `removeInputPort(id)` expects the caller to have already removed any outer cables connected to that socket; it deletes the port record and socket, strips the port's key from every scenario's `overrides` and from `dataTableValues`, clears `goalSeek` if the port was its driver, and clears `byRowPortId` if the port was the By-Row port.

### Output ports

Each output port is stored as a `CompositeOutputPort` record `{ id, label, tier, internalNodeId }` with IDs generated as `out_<index>_<5 chars>`, and every output port creates an `AdoptiveSocket` on the card. `addOutputPort` appends the record and socket; `removeOutputPort(id)` (with the same cable-removal precondition) deletes the record, socket, and `cachedOutputs` entry, and clears `goalSeek` if the port was its target.

### The input value fallback order

During an internal pass, each input marker's `value` is resolved to the first available entry in this precedence order: an override that is not `undefined`, a wired outer input (where a wired blank arrives as `null`, [[D86]] blankRoles), a non-nullish marker seed, and a non-nullish port default:

```mermaid
flowchart LR
    o{"a run-mode override<br>for this port?"} -->|yes| ov["the override"]
    o -->|no| w{"exposed, and a value<br>on the card input?"}
    w -->|yes| wv["the wired value"]
    w -->|no| s{"a seed on<br>the marker?"}
    s -->|yes| sv["the seed"]
    s -->|no| d{"a port default?"}
    d -->|yes| dv["the default"]
    d -->|no| nv["null"]
```

1. The active run mode's override for this port ID (a scenario cell, Data Table value, Monte Carlo draw, Goal Seek trial, or By-Row element).
2. For exposed ports only, the first value on the card's wired input (`inputs[id][0]`).
3. The input marker's seed (`defaultValue`).
4. The port record's `default`.
5. `null`.

Hidden input ports skip step 2. An explicit override of `null` is used as `null` rather than falling through.

### Labels and types across the boundary

- **Label sync (`syncPortLabels`):** `syncPortLabels()` copies each marker's current label onto its port record and card socket, falling back to `"Input"` or `"Output"` when a marker's label is cleared and preserving the existing label if the marker is missing. It runs at the start of every `data()` call and whenever a drill-in level closes.
- **Marker socket display (`syncMarkerSocketTypes`):** Marker sockets are per-instance `MutableSocket`s excluded from the `trueany` adoption fixpoint and used strictly for display. On every `data()` call, `syncMarkerSocketTypes()` sets each input marker's `value` output socket to the outer card input socket's current type, and sets each output marker's `value` input socket to the type of the internal socket feeding it (`trueany` when unwired).
- **Output boundary adoption (`adoptBoundaryTypes`):** `adoptBoundaryTypes()` sets each output port's outer card socket to the `dataType` of the internal socket feeding its marker (or `trueany` when unwired or when the marker is missing) and returns whether any socket type changed. Boundary adoption never disconnects existing outer cables.
- **Internal type settle (`settleInternalTypes`):** `settleInternalTypes()` runs `reconcileFcTypes(internalEditor, null)` (resolving wildcard types, Convert arrows, and every Format Controller's type and annotation, [[B11]] maximalMerge) followed by `adoptBoundaryTypes()`. It runs at the end of `hydrate()`, after every internal connection event outside hydration, and once at the end of make-from-selection. Because the main canvas's cable-change settle does not reach inside closed composites and an unopened composite has no drill-in settle, `settleInternalTypes()` ensures closed-composite topology changes (such as a `data()`-time cable prune) still settle properly; once opened, the drill-in's settle also runs to re-render the view ([[react-flow-surface-contract]]).

Tests: `composite.test.ts` verifies that hidden ports resolve to their baked defaults, that the outer output socket adopts its internal source type along the wildcard ladder and reverts when disconnected, and that a composite rebuilt solely from its saved snapshot computes identically.

## The boundary markers

Boundary markers cannot be added from the Add menu: their catalog entries (`composite-input`, `composite-output`) are hidden and exist only for snapshot reconstruction. Markers live exclusively inside a Composite node's `internalEditor`, which enforces no connection-time type check so only runtime object shapes matter.

- **`CompositeInputNode`:** Each input marker declares one output socket (`value`). Its `data()` returns `{ value: this.value }`, reading the value injected by the owning Composite node before the internal pass:

| Field | Persisted | Meaning |
|---|---|---|
| `label` | yes | Display label (defaults to `Input`). |
| `defaultValue` | yes | Editable seed (`number` or `null`). |
| `uncertainty` | only when > 0 | Monte Carlo spread (1σ for normal, half-width for uniform); `null` or `0` means a deterministic point value. |
| `distribution` | only when `uniform` | Sampling distribution: `normal` (default) or `uniform`. |
| `value` | transient | Runtime value injected for the current internal pass. |
| `externallyWired` | transient | Stamped on every `data()` call when the port is exposed and its outer card socket has a wired value. |
| `goalDriver`, `solvedValue` | transient | Marks the active Goal Seek driver and holds its solved result (a number, `#CONV!`, or `null`). |
| `modeNote` | transient | Active run-mode badge `{ tag, text }`, or `null`. |

- **`modeNote` values:** Under Monte Carlo with a positive spread, `modeNote` is `{ tag: "± spread", text: "<spread> · <distribution>" }`; under By-Row on the iterated port, `"by row"` / `"one run per row"`; under Scenarios on any port overridden by at least one scenario, `"scenarios"` / `"varies"`; under Data Table with `N` swept values, `"data table"` / `"N value(s)"`; in all other cases (including Goal Seek), `modeNote` is `null`.
- **`CompositeOutputNode`:** Each output marker declares one input socket (`value`). Its `data()` returns the first incoming value (or `null`) and stores it in `cachedResult` for the drill-in display (the error guard also mirrors errors into `cachedResult`). Each `data()` call stamps `goalTarget` with the Goal Seek target when this marker is the active target output, or `null` otherwise. Whenever a driver (multi-run, Simulation, or Monte Carlo) computes a port's final series or summary without invoking the output marker's own `data()`, it writes that final result into `cachedResult` so the drill-in matches the outer card.
- **Marker cards (drill-in only):** When `externallyWired` is true, an input marker renders the wired object by kind; otherwise it shows a numeric field bound to `defaultValue` that commits on Enter or blur (blank commits `0`, non-numbers are rejected as invalid drafts) and triggers a full `processGraph()`. When acting as the Goal Seek driver, the input marker adds a `solves to` note showing `—`, the solved value, or `no solution`, followed by `modeNote`. An output marker renders a sparkline above numeric series of length two or more, the value rendered by kind, and a `target` note during Goal Seek.
- **Rendering by kind (`CompositeBoundaryValue`):** Both the outer card and boundary markers render Frames, Cubes, charts, Mermaid diagrams, SVGs, and lambdas with their specialized displays, and pass all other values to `ValueDisplay`; boundary values are never stringified.
- **Protection from copy and delete:** Drill-in copy ignores markers and drill-in delete excludes them. A port can lose its marker only if drill-in undo restores a snapshot predating the port; the dangling port remains until the drill-in level closes and prunes it ([[composite-drill-in-mount-lifecycle]] § Leaving a level).

Tests: `composite.test.ts` verifies that marker sockets start as hollow wildcard rings and adopt outer input and internal source types, that input markers display their active values, and that a Display node placed inside adopts socket types via the internal pipe's settle.

## The card

`CompositeComponent` renders five regions from top to bottom:

1. **Edit contents button:** On the main canvas, clicking **Edit contents** opens the drill-in at depth 1 (`compositeEditorStore.open`); inside a drill-in, it opens one level deeper (`drillInto`). The card context menu exposes both **Edit contents** and **Unpack composite**.
2. **Exposed input rows:** `InlineInputs` renders one row per exposed input port.
3. **Run controls (`CompositeRunControls`):** The run controls are shared between the outer card and the drill-in panel:
   - The run-mode dropdown appears whenever the Composite node has at least one port, offering Single run, Manual refresh, Pipeline, Scenarios, Data table, Simulation, Goal seek, Monte Carlo, and By row.
   - In any heavy configuration, the controls display a **Solve** button with a play icon (labeled **Refresh** with a refresh icon in `manual` and `pipeline` modes) beside a status dot: hollow orange `"Stale"`, filled red `"No solution"` (when the Goal Seek result is an error), or filled `"Up to date"`. Clicking Solve or Refresh calls `requestSolve(insideOnly)` followed by `processGraph(node.id)`.
   - When heavy and solved at least once since creation or load, the controls show `"last run"` and the previous solve's wall-clock duration (`340 ms`, `1.24 s`) beneath the button to support timing comparisons (such as the `"Rust engine speed test"` seed).
   - The active mode's configuration editor renders below the button.
4. **Output boxes:** One box per output port displays the port label above a socket row anchoring the port's output socket, with a sparkline above any numeric series of two or more values. Under Goal Seek, normal output boxes are hidden because the Goal Seek editor's Solution box anchors the target port's output socket instead.
5. **Empty state:** When the Composite node has zero ports, the card displays `no ports`.

Inside a drill-in, the same run controls appear in a collapsible panel titled with the active mode's label (collapsed by default on mobile) and pass `insideOnly` on Solve. Inside the drill-in, the Goal Seek Solution renders as a plain readout because the output socket belongs to the outer card.

## Run modes

Every run mode except Simulation builds on `runPass(inputs, overrides?)`, which executes four steps:

1. For each input port with an existing marker, `runPass` assigns `marker.value` using the input value fallback order.
2. `runPass` calls `internalEngine.reset()`.
3. `runPass` seeds `#CIRC!` on all internal loop members via `internalEngine.seedLoops(message)` with the message `"Part of a circular dependency: the calculation feeds itself. Switch the container to Simulation mode to run it as a feedback loop."`
4. For each output port, `runPass` calls `internalEngine.fetch(marker.id)` and takes `.value ?? null`, returning `null` if the marker is missing or if fetching throws.

`SolError` objects travel across the subgraph like ordinary values, so an internal error reaches any connected output port unchanged.

```mermaid
flowchart LR
    a["set each input marker's value<br>by the fallback order"] --> b["reset the<br>internal engine"]
    b --> c["seed #CIRC! on the<br>internal loop members"]
    c --> d["fetch each output marker:<br>its value, or null"]
```

Every run mode other than Simulation executes a sequence of `runPass` calls: one pass for Single, Manual, and Pipeline; one per scenario, Data Table combination, Monte Carlo draw, or By-Row item; and one per Goal Seek trial plus one final pass at the solution. Simulation instead advances its feedback loop round by round (§ Loops).

- **Series aggregation (`collectMultiple`):** `collectMultiple(inputs, overridesList)` runs one `runPass` per entry in `overridesList` and collects each output port's results in run order. When the passes return plain values, the result is a list; when the passes return Frames or Cubes, `seriesValue` wraps them in a single-column Cube named after the port with one Frame or Cube per row (ready to be stacked by Unnest).
- **Series socket typing:** While `answersSeries()` is true, `adoptBoundaryTypes` maps each output socket through `seriesTypeOf` (a scalar becomes a list, a list becomes a table, a Frame or Cube becomes a Cube), and reverts to the inner socket type when switching back to a single-value mode. `data()` re-runs boundary adoption whenever a Composite node transitions between single-value and per-pass series output, regardless of which control triggered the change.

`runActiveMode(inputs)` dispatches by `runMode`:

| `runMode` | Condition | Execution |
|---|---|---|
| `simulation` | always | Runs `runSimulation`. |
| `scenarios` | at least one scenario | Runs `collectMultiple` across all scenario override maps. |
| `data-table` | at least one axis | Runs `collectMultiple` across the Cartesian product; runs one pass if no axis is defined. |
| `goal-seek` | `goalSeek` configured | Runs `runGoalSeek`. |
| `montecarlo` | always | Runs `runMonteCarlo` (falls back to one plain pass when no input has positive uncertainty). |
| `by-row` | always | Runs `runByRow` (falls back to one plain pass when unset or given zero rows). |
| anything else | always | Runs one plain pass (`single`, `manual`, `pipeline`, and unconfigured cases above). |

Tests:

- `composite.test.ts` tests every run mode (Scenarios, Data Table with first axis varying slowest, By-Row row splitting and single cap warning, Goal Seek bounds/seed/`#CONV!`, Monte Carlo with and without numeric means, Simulation, Manual refresh, and the Pipeline preset and chain validation), verifies that switching into a heavy mode starts unsolved, and verifies that errors cross composite boundaries identically to unpacked graphs.
- `compositeSeed.test.ts` verifies that every Composite node in the Composite Workbench seed produces its pinned values in a real editor and that serialized composite bytes are stable across save → load → save.

### Single run

Single run executes one internal pass live on every outer compute pass that reaches the Composite node.

### Manual refresh and Pipeline

Both Manual refresh and Pipeline execute one internal pass identical to Single run, but they are always heavy and recompute only when the user clicks Refresh. `insideOnly` never applies to `manual` or `pipeline` modes (`refreshes()`).

- **Pipeline preset:** Pipeline is Solenoid's counterpart to Power Query, built as a preconfigured `CompositeNode` catalog preset rather than a separate class. Its steps are standard Frame nodes inside the subgraph, and it computes on Refresh; `"power query"` remains a catalog search keyword alongside the industrial naming of Solenoid, Conduit, and Cable. The `pipeline` catalog entry constructs a `CompositeNode` labeled `Pipeline` with `runMode: "pipeline"`, one exposed basic input port `table` (label `Table`, marker `qin`), one output port `result` (label `Result`, marker `qout`), and a pending internal snapshot placing the two markers at `(0, 0)` and `(420, 0)` connected by a cable. Every node-creation path hydrates newly created composites immediately after `create()` so Pipeline's pending snapshot materializes right away.
- **Single-chain validation (`pipelineChain`):** `pipelineChain()` traces internal cables starting at the first input port's marker and ending at the first output port's marker, requiring each visited node to feed exactly one next node. The primary Frame flows sequentially from the Table marker through each step to the Result marker, while secondary step inputs (such as a Join's right Frame or a threshold) enter via additional Pipeline input ports. `pipelineChain()` returns the ordered steps plus the first fault `{ kind, node }`, where `kind` is `unwired` (the Table marker feeds nothing), `dead-end` (a step feeds nothing), `branch` (a step feeds two or more nodes), `cycle`, or `off-chain` (an unreached internal node that is not an input marker; additional input markers may feed any step). A chain fault does not block execution, and the card names the offending node.
- **Step list UI (`PipelineSteps`):** Rendered by `CompositeNode.tsx` in `pipeline` mode, the step list reads `pipelineChain()` on every render and displays numbered step names in a scrollable list (`216px` max height, ~7 visible steps, `nowheel`). Clicking a row selects that step (defaulting to the first step; transient view state, not saved) using the same ring-and-tint styling as a selected Navigator group row in the card's accent color. A collapsible **Preview** section (collapsed by default, fold state saved like any card section) displays the selected step's Frame via `FrameDisplay` (supporting full popup inspection). The internal graph remains the sole source of truth: the step list is read-only and never reorders, skips, or adds steps.

### Scenarios

Configuration: `scenarios: CompositeScenario[]`, where each entry is `{ id, name, overrides }` with `overrides` keyed by input port ID. `addScenario()` mints ID `sc_<n>_<5 chars>` with default name `Scenario <n+1>`.

- **Heavy trigger:** Scenarios mode is heavy whenever at least one scenario exists.
- **Execution:** The node runs one internal pass per scenario in list order with that scenario's overrides; ports omitted from a scenario use their normal fallback values. Each output port produces an array with one entry per scenario.
- **Editor:** The editor displays a grid with a Scenario name column, one column per exposed input port, a row remove button, and `+ Scenario`. Scenario names commit on every keystroke; override cells commit on blur or Enter (blank removes the override, finite numbers store as numbers, and all other text stores as strings). With no exposed input ports, the editor displays `"expose an input to give scenarios something to vary"`.

### Data Table

Configuration: `dataTableValues: Record<portId, unknown[]>`. Calling `setDataTableValues(port, [])` deletes that port's entry.

- **Axes and heavy trigger:** Every exposed input port with a non-empty value list forms an axis, ordered by input-port order. Data Table mode is heavy whenever at least one axis exists.
- **Execution:** The node evaluates the full Cartesian product across all axes with the first axis varying slowest—for example, axes `A = [1, 2]` and `B = [x, y]` execute `(1, x)`, `(1, y)`, `(2, x)`, `(2, y)`—returning one array per output port in that order. More than two axes are allowed with no row cap.
- **Editor:** The editor shows one comma-separated text field per exposed input port. Values split on commas, trim whitespace, drop blanks, store finite numbers as numbers and all other entries as strings, and commit on blur or Enter. With no exposed input ports, the editor displays `"expose an input to sweep it"`.

### By-Row

Configuration: `byRowPortId` (`""` when unset) and `byRowLive` (defaults to `false`).

- **Heavy vs. live mode:** By-Row mode is heavy when `byRowPortId` names an existing input port and `byRowLive` is `false`. The editor's `On Solve` / `Live` toggle controls `byRowLive`: enabling `Live` recomputes all row passes automatically on every outer pass (useful for transforming a live list of Frames from a folder without clicking Solve), bounded by the 500-row cap below. `runsMany()` reports multi-pass execution regardless of whether the mode holds, so internal unpulled cards still compute once after all passes finish.
- **Row splitting (`byRowValues`):** The Composite node reads the chosen port's normal fallback value (wired value, else seed, else port default; hidden ports skip wired) and splits it via `byRowValues(v)`:

| Object | Rows produced |
|---|---|
| `null` or `undefined` | None. |
| Cube | One single-row Cube per row, preserving all column names, types, formats, and nested cells. |
| Frame | One single-row Frame per row, preserving headers. |
| array | Its top-level elements (a 1-D list yields scalars; a matrix yields its rows). |
| any other object | The object itself as a single row. |

- **Execution:** If `byRowPortId` is unknown or splits to zero rows, the node runs one plain pass. Otherwise it runs one pass per row with that row overriding the chosen port, returning an array per output port in row order.
- **500-row cap (`BY_ROW_MAX_ROWS = 500`):** Because By-Row derives its pass count from incoming data and every pass recomputes the entire subgraph, an unbounded Frame could freeze the main thread. Rows beyond 500 are dropped from the tail and trigger a visible warning alert (Alerts HUD and toast) reading ``"`<name>`: By-Row ran the first 500 of `<total>` rows (the rest were skipped)"`` (where `<name>` is the trimmed label or `Composite`). The warning is edge-detected on `lastByRowCapTotal` (transient, firing only when `<total>` changes and resetting whenever a run stays within the cap) and is suppressed while a rebuild scope is open ([[alert-node-alerts-hud#When it fires]], [[alert-node-alerts-hud]]).
- **Editor and status readout:** Below the toggle, the card displays the last run summary (`byRowLastRuns`), such as `` `3 runs` `` or `` `ran the first 500 of 812` `` when capped. The port selector is a `"For each"` picker over exposed input ports with `— none`, displaying `— expose an input to iterate` when no inputs are exposed.

### Goal Seek

Configuration: `goalSeek: { inputPortId, outputPortId, target, maxIterations?, tolerance?, boundsLo?, boundsHi? }` or `null`. `setGoalSeek(patch)` initializes the config on first use with the first exposed input port, the first output port, and `target: 0`. The editor initializes the config on first render whenever both an exposed input and an output exist, and triggers a pass.

- **Heavy trigger:** Goal Seek mode is heavy once `goalSeek` is configured; without a config, the node runs as a live single pass.
- **Starting point:** The solver starts at the driver port's wired value, falling back to the marker seed, the port default, or `0` (non-numeric starts also become `0`). If the starting value is a `SolError`, solving is skipped: the error is stored in `goalSeekResult` and the driver marker's `solvedValue`, one pass runs with no override, and the target output port returns that error.
- **Objective function:** Evaluating trial `x` runs one internal pass overriding the driver port to `x` and returns `coerceNumber(output) − target`. `coerceNumber` maps finite numbers to themselves, uncertain numbers to their central `value`, booleans to `1` or `0`, non-blank strings via `decimalFromText` (the core decimal parser), and all other values to `NaN`.
- **Root-finding algorithm (`solveGoalSeek(f, x0, opts)`):**
  - Tolerances and limits: `FTOL` is `tolerance` when `> 0` (else `1e-7`), `XTOL` is `1e-9`, and `MAX` is `round(maxIterations)` when `≥ 1` (else `80`). Bounds take effect only when both `boundsLo` and `boundsHi` are finite with `lo < hi`, clamping every secant step to `[lo, hi]`.
  - Initial check: Evaluate `f(a)` at `a = clamp(x0)`. A non-finite residual fails immediately; a residual within `FTOL` returns `a`.
  - Secant phase: Set `b = a + (1 if a === 0 else 0.001·|a|)` and iterate up to `MAX` steps while `f(b)` is finite: return `b` if `|f(b)| ≤ FTOL`; stop if `f(b) − f(a) === 0`; compute `c = clamp(b − f(b)(b − a) / (f(b) − f(a)))`; stop if `c` is non-finite; shift `a ← b`, `b ← c`. If `|c − b| < XTOL`, return `c` when its residual is within `FTOL`, otherwise stop.
  - Bracketing fallback: If bounds are active, start with `[lo, hi] = [boundsLo, boundsHi]`. Otherwise set `lo = x0` and `hi = x0 + (1 if x0 === 0 else |x0|)` and expand up to 60 times while `f(hi)` is non-finite or shares the sign of `f(lo)`, doubling `span` and alternating `hi` between `x0 + span` and `x0 − span`. A non-finite `f(lo)` or failure to find a sign change fails the solve.
  - Bisection phase: Run up to 200 halvings over `[lo, hi]`; a non-finite midpoint residual fails immediately; return the midpoint once its residual is within `FTOL` or the bracket width drops below `XTOL`, or return the midpoint after 200 halvings.
- **Success handling:** The solution is rounded to 12 significant digits (stripping floating-point noise while preserving high-precision drivers such as a monthly interest rate `0.032173`; display rounding belongs to the readout). The solved value is stored in `goalSeekResult` and the driver marker's `solvedValue`, leaving the marker's seed untouched so the user's starting guess is preserved. One final pass executes at the solved driver value: every non-target port outputs that pass's value, while the target port outputs the solved driver value itself (since the achieved output merely equals `target`).
- **Failure handling:** When solving fails, `#CONV!` with message ``Goal seek couldn't drive "<inputPortId>" to make "<outputPortId>" reach <target>`` is stored in `goalSeekResult` and `solvedValue`, one pass runs with no override, and the target port returns that `#CONV!` error ([[error-values]]).
- **Editor:** The editor displays **Set** (output port), **To value** (`target`), **By changing** (exposed input port), a disclosure for Max iters, Tolerance, and Bounds lo/hi, and **Solution:** `<driver label>` with the result. Without both an exposed input and an output, the editor displays `"expose a numeric input and output to goal-seek"`.

### Monte Carlo

Configuration: `monteCarlo: { samples, seed, correlations? }` or `null`, with defaults `DEFAULT_MC_SAMPLES = 500` and `DEFAULT_MC_SEED = 1`. Each input port's spread (`uncertainty`) and distribution (`normal` or `uniform`) live on its `CompositeInputNode` marker.

- **Uncertain ports and heavy trigger:** Uncertain ports are all input ports whose marker has `uncertainty > 0`, taken in input-port order. Monte Carlo mode is heavy whenever at least one uncertain port exists; with none, it executes one plain pass.
- **Sample count and PRNG:** Draw count is `max(1, round(samples))`. Randomness uses `mulberry32((seed | 0) >>> 0)`, making a fixed seed deterministic across platforms and repeated solves.
- **Nominal means and validation:** Each uncertain port's mean is taken from its wired value (for exposed ports with a wired value), else its marker seed, else its port default, else `0`, passed through `coerceNumber`. If any mean is a `SolError`, every output port returns that error; if any mean is otherwise non-finite (such as a wired blank or text), every output port returns `null`. In both failure cases, zero draws execute.
- **Correlations (Gaussian copula):** The correlations field parses pairs separated by `;` or `,` matching `<name> ~ <name> = <number>` (for example, `a ~ b = 0.7; c ~ d = -0.3`) with `ρ` in `[−1, 1]` and two distinct names; malformed, out-of-range, unresolved, or self pairs are dropped. Names resolve to uncertain ports by port ID or trimmed label. If any valid pair remains, the `k × k` correlation matrix (1 on the diagonal, paired `ρ` off-diagonal, `0` elsewhere) is Cholesky-factored, treating pivots `≤ 1e-12` as non-positive-definite; if factorization fails, off-diagonal entries shrink toward `0` in steps of `0.05` until positive definite (falling back to the identity matrix rather than refusing inconsistent pairs). Correlated standard normals map onto each port's declared marginal via a Gaussian copula so every input retains its exact marginal distribution while acquiring dependence; the entered `ρ` is the normal-score (Pearson) correlation, inducing a Spearman rank correlation of `(6/π)·asin(ρ/2)` (within 2% of `ρ` across the range).
- **Per-draw sampling:**
  - Independent draws iterate uncertain ports in order: `normal` draws `mean + z·spread` using Box-Muller (two uniforms, cosine branch, redrawing if the first uniform is `≤ Number.EPSILON`), and `uniform` draws `mean + (2u − 1)·spread`.
  - Correlated draws generate `k` standard normals, multiply by the Cholesky factor, and map each onto its marginal: `mean + z·spread` for `normal`, and `mean + (2Φ(z) − 1)·spread` for `uniform`.
  - Each draw runs one internal pass with the sampled overrides.
- **Output summarization (`summarizeSamples`):** Each output port converts its per-draw results via `coerceNumber`, drops and counts non-finite draws in `dropped`, and returns an uncertain number `{ kind: "uncertain", value, error, samples, dropped? }` where `value` is the sample mean (`NaN` when `N = 0`) and `error` is the sample standard deviation using denominator `N − 1` for `N ≥ 2` (or `0` for `N = 1`).
- **Editor:** Opening the editor initializes `monteCarlo` with defaults. It lists each exposed input port with a `±` spread field (`≤ 0` clears uncertainty) and a Normal/Uniform toggle, renders a 16-bin histogram of the first output having more than one sample (`histogram` skips non-finite draws, yields one empty bucket if none remain and one full bucket if all draws are identical, and places the maximum in the last bin), shows ``"`<kept>` of `<N>` draws"`` whenever any draw was dropped, and puts Samples (blank or `< 1` resets to `500`), Seed, and Correlations under a disclosure. With no exposed input ports, it displays `"expose an input to give it an error bar"`.

#### The uncertain number

An uncertain number (`UncertainNumber` in `valueKinds.ts`) has the shape `{ kind: "uncertain", value, error, samples?, dropped? }`, representing `value ± error` where `error` is a non-negative 1σ standard deviation (`uncertain()` stores `|error|`). Uncertain numbers are scoped to composites rather than threaded through general graph arithmetic; numeric consumers read their central `value` via `coerceNumber`.

- `samples` stores the raw Monte Carlo draw array backing the histogram and is omitted from hand-constructed `value ± error` objects since it is not part of value identity.
- `dropped` records how many draws could not be summarized (from errors or blanks) so the UI can warn `"200 of 500 draws"` rather than displaying a misleadingly confident mean.

### Simulation

Configuration: `simulationSteps` (default `10`), `stopWhenPortId` (`""` for none), `stopWhenOp` (default `eq`), and `stopWhenValue` (default `1`).

- Simulation mode is always heavy; its feedback-loop execution is detailed in § Loops below.

## Loops

Cable cycles inside a Composite node are detected with the same `loopMembers` algorithm used on the main canvas: every node with a self-cable plus every strongly connected component of two or more nodes.

**Outside Simulation mode**, every internal pass seeds `#CIRC!` on all loop members before fetching so pulls into the cycle terminate immediately rather than recursing; all loop members and downstream nodes report `#CIRC!` with the message pointing to Simulation mode.

**In Simulation mode**, `runSimulation(inputs)` evaluates the cycle as bounded iterative feedback:

1. The node injects each input marker's value using the fallback order with no overrides.
2. The node resets `internalEngine` and clears `simLastSteps`. If no loop members exist, it falls back to one plain pass.
3. For every loop member, the node identifies incoming cables from non-member sources and fetches those upstream sources once through `internalEngine` (since they remain constant across rounds).
4. Loop members are ordered according to `internalEditor.getNodes()`.
5. For `steps = max(1, round(simulationSteps))` rounds, each loop member executes in order, receiving its static upstream inputs plus the latest output from a shared `state` map for any cable coming from another loop member (a member that has not yet produced an output contributes nothing, leaving that input unwired on round 1). Each member runs via `internalEngine.compute(id, inputs)` (applying the input boundary without reading or writing the cache), and its output replaces its entry in `state`. This is Gauss-Seidel stepping: members later in the order observe the current round's outputs, while earlier members observe the previous round's outputs. After each round, a snapshot of all loop members' outputs appends to the series.
6. If `stopWhenPortId` names an output port whose marker has an incoming cable, the node evaluates the stop condition after each round and keeps the halting round in the series. If the marker is fed directly by a loop member, the check reads from `state`; otherwise the node resets `internalEngine`, seeds every loop member's current `state` into the cache, and fetches the node feeding the marker. `stopConditionMet(raw, op, value)` converts booleans to `1` or `0` and other values via `Number`, treating `null`, `undefined`, and non-finite values as never halting so broken rounds cannot prematurely stop the simulation. Supported ops are `gt`, `ge`, `lt`, `le`, `eq`, and `ne`.
7. `simLastSteps` records the number of rounds executed; a value below `steps` indicates the stop condition halted the run early.
8. Each loop member's final `state` output is seeded into `internalEngine`'s cache so downstream observer nodes resolve through normal fetches.
9. Each output port whose marker is fed directly by a loop member receives that member's per-round series (mirrored into the marker's `cachedResult`); every other output port is fetched once from `internalEngine` and receives its single final value.

When a stop port is configured, `simulationSteps` acts as an upper bound labeled **Max steps**. The **Stop when** picker offers all output ports whose adopted socket type is `number`, `numlist`, `logical`, `logicalcombo`, `any`, `trueany`, or unresolved (plus the currently selected port), and the operator picker displays `≥`, `≤`, `>`, `<`, `=`, and `≠`. After a run with a stop port configured, the editor displays `"stopped at step N"` or `"ran all N steps (never met)"`.

Tests: `composite.test.ts` verifies that a two-node feedback Simulation compounds identically regardless of node order (reading the starting literal on step 1), that stop conditions halt on both loop members and downstream observers, and that the series mirrors into the output marker's `cachedResult`.

## The heavy-mode hold

A Composite node in a heavy configuration holds its last solved outputs until the user explicitly requests Solve or Refresh, and never solves automatically on document load, paste, creation, or switching into a heavy mode ([[C23]] calcModes). Skipping automatic solves prevents opening a document from stalling and leaves unsolved heavy cards blank until the user invokes Solve, whereas Single run remains fully live.

- **Cascading nested solves (`aroundSolving`):** While an enclosing Composite node is solving, every held Composite node nested inside it at any depth solves automatically on its live inputs as though its own Solve were pressed, and records that solve. Multi-run passes therefore recompute nested held composites on every pass as their inputs vary (timing only top-level solves so store listeners do not churn per pass). Rather than a module global, this context is a counter stored on each Composite node and raised only for its direct children (`withInner`), preventing concurrent engine fetches from letting an unrelated held sibling mistake another card's solve for its own.
- **Definition of heavy (`isHeavyMode`):** Heavy means holding outputs until requested, regardless of computational cost: Manual refresh and Pipeline run only a single pass yet are always heavy because holding is their purpose, whereas Monte Carlo is heavy only when at least one input has positive uncertainty:

| Mode | Heavy when |
|---|---|
| `single` | never |
| `manual`, `pipeline` | always |
| `simulation` | always |
| `scenarios` | at least one scenario exists |
| `goal-seek` | `goalSeek` is configured |
| `montecarlo` | at least one input marker has `uncertainty > 0` |
| `by-row` | `byRowPortId` names an existing input port and `byRowLive` is false |
| `data-table` | at least one exposed input port has a non-empty value list |

All hold state is transient and never persisted, ensuring loaded heavy composites always start unsolved: `solveRequested`, `solveInsideOnly`, `lastSolveKey` (`null` means never solved), `stale`, `goalSeekResult`, `simLastSteps`, and `_lastRunMode`.

Every `data(inputs)` call follows seven steps:

1. **Metadata and marker stamps:** The node increments `runSeq`, calls `syncPortLabels()` and `syncMarkerSocketTypes()`, and stamps markers (`externallyWired`, `goalDriver`, clearing `solvedValue` on non-drivers, `modeNote`, and `goalTarget`). Because stamps depend only on topology and configuration, they remain current even on held passes.
2. **Trig angle modes:** The node calls `resolveTrigModes` over `internalEditor` before any internal pull so Auto-mode trig nodes inside observe incoming angle units rather than defaulting to radians.
3. **Mode-switch reset:** If the current mode is heavy and differs from `_lastRunMode`, the node resets `lastSolveKey = null`, then records the current mode and whether this pass was heavy.
4. **Heavy solve execution:** When heavy and either `solveRequested` is true or an enclosing Composite node is solving (`aroundSolving`), the node executes a solve:
   - The node runs the active mode on `{}` when `solveInsideOnly` is set (for this node's own request only), or on `inputs` otherwise.
   - If any live-data node inside triggered a fetch, the node awaits `whenConnectionsSettled(ids)` and—whenever `connectionStore.landedCount(ids)` advances—re-runs the mode up to `SOLVE_FETCH_ROUNDS` (4) additional rounds so a single Solve resolves on fresh data and chained live nodes settle one link per round.
   - The node stores outputs in `cachedOutputs`, records `lastSolveKey = solveKey(inputs)` (always keyed on real `inputs` after the run finishes), clears both request flags, and sets `stale` only if `unsettled` remains true (rounds exhausted while fetches were still landing, a polling cadence, a chain deeper than 4 links, or `gatedInside()` waiting on document network permission). While `gatedInside()` holds, the run controls show `"Waiting for permission"` beneath Solve with the connection cards' `Settings ▸ Data` hint so a blank result explains its cause.
   - **Inner solve forwarding:** Before falling through to steps 5 and 6, a held Composite node whose subgraph contains a pending Solve or Refresh (`innerSolvePending()` at any depth) runs one plain internal pass (plus `computeTheRest`) so the request reaches the target inner node, then clears any remaining pending inner requests (preventing an unreachable or looped card from keeping the outer card re-running on every pass) without modifying the outer node's `cachedOutputs`, `lastSolveKey`, or `stale` state. Live-mode composites clear their own `solveRequested` flag on each pass.
5. **Heavy, never solved (`lastSolveKey === null`):** The node fills every output port key in `cachedOutputs` with `null` (satisfying the engine's output-completeness check), clears `lastPassKey`, `goalSeekResult`, and every marker's `solvedValue`, marks `stale`, and returns the blank outputs.
6. **Heavy, previously solved:** The node sets `stale = unsettled || solveKey(inputs) !== lastSolveKey` and returns `cachedOutputs` unchanged.
7. **Live (not heavy):** The node runs the active mode on `inputs`, stores the outputs alongside `passKey(inputs)`, clears `stale`, and returns the fresh outputs. One optimization applies on the first live pass right after leaving a heavy mode: if `passKey(inputs)` equals `lastPassKey`, the node returns `cachedOutputs` without recomputing (avoiding a 2–3 second main-thread stall on 800,000-row tables when switching from Manual to Single right after a Refresh). `lastPassKey` is set by a Manual refresh solve on real inputs and by every live pass, and cleared by all other solves and by step 5's blanks. `passKey` hashes the same inputs, seeds, spreads, internal edits, and live-data stamp as `solveKey` without run-mode config, plus the recalculation generation (advanced by F9) and whether Sketch sampling is active, so F9, internal edits, fresh live data, or changed inputs still recompute.

Every branch publishes staleness to `compositeStaleStore` (a set of stale node IDs with a notifier; forgetting a node removes its ID), and step 4 records the solve's wall-clock duration (`ran`, read via `lastRunMs`, not saved). Run controls subscribe to `compositeStaleStore` because a held card's outputs do not change and targeted render cutoff would otherwise skip re-rendering its stale indicator.

```mermaid
flowchart TD
    data["data(inputs)"] --> stamp["stamp the markers; resolve trig modes"]
    stamp --> heavy{"heavy?"}
    heavy -->|no| live["run the mode on inputs:<br>fresh outputs, not stale"]
    heavy -->|yes| req{"Solve or Refresh<br>asked for?"}
    req -->|yes| solve["run the mode (again while live<br>fetches inside land, up to 4 rounds);<br>store outputs and the solve key"]
    req -->|no| ever{"ever solved?"}
    ever -->|no| blank["every output blank, stale"]
    ever -->|yes| held["the held outputs; stale<br>when the solve key changed"]
```

- **Staleness key (`solveKey(inputs)`):** `solveKey(inputs)` serializes a JSON key covering `inputs` (primitives by value; objects by a per-composite reference token so a fresh Frame object flags staleness without deep serialization), every input marker's `defaultValue` seed, every input marker's `[uncertainty, distribution]`, `internalEditSeq`, the live-data stamp of internal cards (`connectionStore.liveStamp`, flagging landed fetches as changes), and the mode config fields (`runMode`, `goalSeek`, `monteCarlo`, `scenarios`, `dataTableValues`, `simulationSteps`, `stopWhenPortId`, `stopWhenOp`, `stopWhenValue`, `byRowPortId`). Any change after a solve turns the status dot stale while retaining held outputs until the next Solve.
- **Solve from inside (`requestSolve(insideOnly)`):** `requestSolve(insideOnly)` sets `solveRequested = true` and sets `solveInsideOnly = insideOnly && runMode !== "manual"`. Drill-in controls pass `insideOnly = true` so solving from inside runs on `{}` (falling back to marker seeds for exposed ports, Monte Carlo means, and Goal Seek starts) while still recording `lastSolveKey` against the real `inputs` so the outer card does not immediately turn stale.
- **Error propagation:** Both `CompositeNode` and `CompositeOutputNode` belong to `SEES_ERRORS` ([[C24]] arraySemantics). An error arriving on a wired input crosses into the subgraph through its input marker like any other object and is handled by each internal node's own guard: an internal `IFERROR` catches it, unrelated output lanes keep their values, and any error reaching an output marker becomes that port's output—matching unpacked behavior ([[C77]] compositeIsSubgraph). A held heavy card retains its held outputs and marks itself stale ([[error-values]]).

Tests:

- `composite.test.ts` verifies that heavy composites stay blank and stale until Solve, hold outputs and flag stale on input or internal edits, re-solve on Solve, start unsolved on load, hold nested manual refreshes three levels deep without cross-sibling leakage, clear requests properly, and handle gated live cards inside heavy composites.
- `liveCardUnmounted.test.ts` verifies that a live card inside a heavy composite flags it stale and that Solve awaits its fetch ([[live-connections#The cache key]]).

## Make a composite from a selection

`createCompositeFromSelection(editor, view)` runs on `Ctrl+Shift+G` (`Cmd+Shift+G` on macOS) over the focused surface's editor whenever at least one node is selected (the Composite catalog description lists the shortcut):

1. The operation clears the current cable selection.
2. It collects eligible members: every selected node that is not a Group, not a Composite, and not hidden inside a collapsed Group, plus every Format Controller docked to a selected member (keeping each docked FC attached to its host inside the composite). If no eligible members or measurable bounding boxes exist, it returns `null`.
3. It computes the composite's origin as the minimum `x` and `y` across all members' measured boxes.
4. It partitions all cables into three sets: internal (both endpoints are members), incoming (target is a member), and outgoing (source is a member).
5. Inside the surface's edit scope (`editScopeFor`: the main canvas rebuild gate or the active drill-in's gate), it removes all three cable sets from the outer editor, moves each live member instance (not a clone) into the new composite's `internalEditor` while storing its position relative to the origin in `internalPositions`, and re-adds all internal cables. Because each member retains its original node ID, its store entries (size, pins, comments, Frame formats, and standoffs between two members) move intact; any standoff between a member and an external node is removed because standoffs bind only nodes on the same canvas ([[standoffs]]).
6. For each incoming cable individually, it creates a `CompositeInputNode` labeled `<target label or class name> · <target input label or key>`, places it 220 px left of the target member, connects it to the member's input, registers an exposed basic input port, and connects the outer source to that port. Two incoming cables create two separate ports even if they originate from the same outer node.
7. For each outgoing cable individually, it creates a `CompositeOutputNode` labeled `<source label or class name> · <source output label or key>`, places it 80 px right of the source member's right edge (using measured width, or 220 px when unknown), connects the member's output to it, registers an output port, and connects that port to the outer target. One internal output feeding two outer targets creates two separate output ports.
8. It runs `settleInternalTypes()`, adds the new Composite node to the outer editor at the origin, closes the edit scope, and runs a single settle: on the main canvas, an additive pass over the new composite and every outer card whose input cables changed along with their downstream reach (`changedReach`, `editReach.ts`), preserving all other caches; inside a drill-in, that drill-in level's settle.

The newly created Composite node starts labeled `Composite` in `single` mode, and `createCompositeFromSelection` returns its ID. If a wrapped member belonged to a Group, the Composite node replaces it in the first such Group (and Unpack returns the unpacked nodes back into the Composite node's Group via `swapMembers`), rebuilding Group tints afterward.

Tests: `compositeLogic.test.ts` verifies that an empty selection returns `null`, that mixed selections wrap into a working Composite node computing end to end, that docked Format Controllers move with their hosts, that selections without crossing cables produce port-less composites, that relative positions are preserved, and that already-selected Composite nodes are excluded.

## Unpack

`unpackComposite(editor, view, id)` (invoked via the context menu's **Unpack composite**) returns `false` if `id` is not a `CompositeNode`. Otherwise it runs seven steps:

1. The operation hydrates the Composite node if its internal snapshot is still pending.
2. It reads the card's measured position as `base` (defaulting to `(0, 0)` when unknown).
3. Inside a rebuild scope, it removes every outer cable connected to the Composite card and moves every internal node except boundary markers into the outer editor at `base + internalPositions[id]` (defaulting offset to `(0, 0)` if unrecorded). Internal nodes are not explicitly removed from `internalEditor` first so they do not emit `noderemoved` events to an unrelated drill-in history; `internalEditor` is discarded with the card.
4. It re-adds every internal cable that does not touch a boundary marker.
5. It collapses each input port by adding one cable from every outer source wired into that port to every internal target wired out of its input marker.
6. It collapses each output port by adding one cable from the internal source wired into its output marker to every outer target wired out of that port.
7. It removes the Composite card, closes the rebuild scope, and runs one settle (on the main canvas, over the unpacked nodes and every outer card whose input cables changed, matching make-from-selection).

Any reconstructed cable rejected by the editor is dropped silently. Boundary-only state does not survive unpacking: marker seeds, port defaults, Monte Carlo spreads, run modes, and mode configurations are discarded, so an unwired input that relied on a seed becomes unwired.

Tests: `compositeLogic.test.ts` verifies that unpacking restores nodes, cables, and computation while acting as a no-op on non-composites. `graphEditReach.test.ts` runs sequences of wraps, unpacks, deletes, cut cables, and inserted Conduits across every example graph and verifies parity with a clean full pass.

## Save and load

A Composite node serializes through the generic `extractInit` mechanism with no composite-specific code in persistence:

| `init` key | Content |
|---|---|
| `label`, `width`, `height` | Saved scalar card properties. |
| `runMode`, `simulationSteps`, `stopWhenPortId`, `stopWhenOp`, `stopWhenValue`, `byRowPortId` | Saved scalar mode settings. |
| `inputPorts`, `outputPorts` | Cloned port records with `internalNodeId` translated to each marker's saved ID. |
| `scenarios`, `dataTableValues` | Deep copies. |
| `goalSeek`, `monteCarlo` | Omitted while `null`. |
| `internal` | Output of `snapshotInternal()`. |

`snapshotInternal()` returns `{ nodes, connections, standoffs?, pins?, comments?, frameFormats? }`, where every node reference uses a **saved ID** (`savedInternalId`—the ID from which the node was hydrated, or its live ID if added afterward) so save → load → save produces byte-identical output:

- **Pending composites:** If a loaded composite was never hydrated, `snapshotInternal()` returns the pending snapshot untouched.
- **Internal nodes:** Each node serializes as `{ id, type, name?, init, literals?, stringLiterals?, size?, collapsed?, flipped?, x?, y? }`, with `id` as its saved ID, `name` when named, `x`/`y` from `internalPositions` when recorded, and all remaining fields produced by `savedNodeBody(n)` (`savedNodeBody.ts`—the same serializer used by main saves so the two formats never diverge). On a `CompositeInputNode`, transient `init.value` is stripped.
- **Scoped node names ([[C77]] compositeIsSubgraph):** Names assigned to internal nodes are scoped to their enclosing composite (`nodeNameStore`, keyed by the composite's id), so they may repeat a name used on the main canvas or in another composite, and a copied composite keeps its names without renaming. Internal `name` fields are saved in `snapshotInternal()` and restored scoped to the enclosing composite on hydrate and drill-in undo; an inner card saved without a name gets none. `byName(name, scope)` looks in the given scope first, then the main canvas. *Not built yet:* no formula reads a card by its name, so the ruling's "a formula inside finds its own composite's name first" has no reader, and the Outline, Dashboard and HTML Page lookups still search the main canvas only.
- **Unknown node preservation:** A `PlaceholderNode` serializes as its original missing type with its saved `init` and literal maps rather than as a Placeholder ([[C35]] unknownViaPlaceholder).
- **Side tables:** `savedSideTables` (`savedNodeBody.ts`) captures every standoff, pin, comment, and Frame format whose referenced nodes all live inside `internalEditor` under their saved IDs. Because the main save calls the same helper over the main editor, each entry is saved exactly once by its owning graph and travels automatically across saves, main and drill-in undos, copies, and duplicates (with nested composites carrying their own side tables).
- **Connections:** Each cable serializes as `{ source, sourceOutput, target, targetInput }` using saved IDs.

During construction, `CompositeNode` copies ports, scenarios, overrides, data-table lists, and mode configs, adds card sockets (exposed inputs and all outputs), and parks `init.internal` as pending rather than building the subgraph immediately (avoiding a circular import between the class registry, catalog, and `composite.ts`). Subgraph construction waits for `hydrate(reg)`.

`hydrate(reg)` returns immediately if no snapshot is pending. Otherwise, with `_hydrating` enabled, it runs five steps:

1. `hydrate` identifies saved nodes whose `type` is absent from `reg` and infers their socket keys from saved connections via `deriveMissingNodeSockets`.
2. It reconstructs each saved node in order: unknown types become `PlaceholderNode`s retaining `missingType`, saved `init` and literal maps, derived socket keys, and a label from `init.label` or the type name, emitting `#REF!` on all outputs. Known types are constructed with a copy of `init`, restoring literal maps only onto classes declaring them ([[C28]] literalsIffEditable); nested composites hydrate immediately so they compute inside the parent's pass instead of returning `null` until opened. Each node restores its size, collapse, and flip state via `restoreNodeState` (shared with main loads), joins `internalEditor`, records its saved coordinates under its new live ID, and records its saved-ID mapping.
3. It re-adds saved connections between reconstructed nodes, silently skipping any refused or dangling cable.
4. It restores side tables onto the new live IDs via `restoreSideTables` (shared with main loads; additive, minting fresh comment IDs on collisions such as repeated pastes), and remaps every port's `internalNodeId` from its saved ID to the newly constructed marker ID (leaving stale IDs untouched if a marker was absent).
5. It clears `_hydrating`, calls `dockSelf` on every internal Format Controller (registering the dock, or leaving the FC undocked if its host is gone, [[save-format]]), and runs `settleInternalTypes()` once so wildcards settle before Format Controllers adopt types—ensuring both drill-in opens and undo restores start fully docked and settled.

Hydration runs on document load (after outer cables, using the same registry), Add menu placement, paste (per cloned composite), drill-in open, and unpack. Disabled packs still register their node classes, so pack nodes inside a composite construct normally ([[C79]] packActivationIsPresentation) and only genuinely unregistered types become Placeholders; formula pack nodes are core Expressions and always load ([[#Packs]]).

- **Drill-in undo (`restoreInternal(snapshot, reg)`):** `restoreInternal(snapshot, reg)` forgets store entries for all internal nodes at every depth, removes all internal connections and nodes, clears `internalPositions`, translates every port's `internalNodeId` back to its saved ID, clears the saved-ID map, parks `snapshot` as pending, and calls `hydrate(reg)`.
- **Copy, paste, save, and validation:** Main-canvas copy/paste treats a Composite node like any other node: cloning via `extractInit` carries `internal` along and hydrates the clone before adding it. Drill-in copy operates on `internalEditor` and skips markers. Document save always serializes the main graph rather than an open drill-in ([[save-format#Saving binds the main graph]]). The save validator recurses into `init.internal`, prefixing findings with `"inside the composite"` ([[save-format]]).

Tests:

- `compositeCardState.test.ts` verifies that internal cards preserve size, collapse, and flip across both save formats.
- `compositeInnerSideTables.test.ts` verifies that internal pins, comments, Frame formats, and standoffs persist and travel with the composite.
- `compositeNodeRefs.test.ts` verifies that node references inside a composite survive save and load.
- `compositeFcSettle.test.ts` verifies that hydration and undo restores dock and type internal Format Controllers from their hosts, and load orphaned FCs undocked.

## Edits inside and how they reach the outside

The drill-in reuses the main canvas's surface component over `internalEditor` ([[B3]] sameNodeEverywhere). Edits made inside propagate outward through six paths:

```mermaid
flowchart TD
    edit["an edit inside the drill-in"] --> k{"what changed?"}
    k -->|"a node or cable"| topo["the composite's pipe bumps<br>internalEditSeq, settles types"]
    k -->|"a value, a seed, a spread"| val["processGraph(the inner id)"]
    k -->|"card or run-control config"| cfg["processGraph(the card)"]
    topo --> pass["a pass at the outermost composite<br>on the breadcrumb"]
    val -->|"not in the main editor: mark the<br>nesting chain, retarget"| pass
    cfg --> pass
    pass --> recompute["the card's data() runs its<br>internal passes afresh<br>(a held heavy card recomputes nothing)"]
```

- **Topology changes (nodes or cables added/removed inside):** The Composite node's internal pipe increments `internalEditSeq` and (on cable events) runs `settleInternalTypes()`. The drill stack's pipe then calls `processGraph(stack[0].id)` targeting the outermost composite on the breadcrumb, and schedules autosave and undo recording.
- **Value edits (internal fields, marker seeds, Monte Carlo spreads):** The edited component calls `processGraph` with the internal node's ID (or no ID). Finding the ID absent from the main editor, the outer pass calls `markInternalEdit()` on every composite along the nesting chain and retargets the pass to the outermost owning Composite node ([[compute-pass#The pass body]], step 4).
- **Run-control or card config edits:** Controls on the card or inside the drill-in call `processGraph(node.id)`, which retargets identically when nested.
- **Port creation:** Clicking `+ Input` or `+ Output` in the drill-in strip (or `I` and `O` beside the bottom bar's `➕` on phones) places a new marker at the left or right viewport edge labeled `Input N` or `Output N`, registers the matching exposed basic input port or output port, re-renders the outer card when the parent is the main canvas, recomputes, and autosaves.
- **Leaving a drill-in level:** Closing a level reconciles ports whose markers are missing (removing their outer cables with a notice) and runs `syncPortLabels()` so renamed markers update the outer card's sockets ([[composite-drill-in-mount-lifecycle]] § Leaving a level).
- **Drill-in undo and redo:** Undo/redo inside a drill-in restores internal nodes and cables without rewriting port lists. Ports whose markers were removed by undo remain until the level closes (so redo reattaches them cleanly), and any marker restored without a matching port automatically receives one both on the undo/redo step and on leaving via `adoptMarkerPorts` so no marker is ever stranded.

Because every internal pass calls `internalEngine.reset()`, the subgraph recomputes completely whenever the Composite node's `data()` runs, while a held heavy card recomputes nothing.

- **Computing unpulled internal cards (`computeTheRest`):** After `runActiveMode` finishes its passes in any mode, `computeTheRest` fetches every internal node that no output marker pulled from the last pass's `internalEngine` (mirroring how the main canvas computes every card). Loose Value Inputs, Displays, and port-less nested composites (at any depth) therefore display live values inside the drill-in. Because `internalEngine`'s cache already holds every node pulled by output markers, `computeTheRest` pays only for unpulled cards, and multi-run modes (Scenarios, Data Table, Monte Carlo, Goal Seek, By-Row) pay for it once on the final run rather than per pass. Held heavy cards run no passes and skip `computeTheRest` unless an inner Refresh is pending (§ The heavy-mode hold, step 4). During multi-run passes, nested composites suppress their own `computeTheRest` (`aroundMultiRun`) so loose side-effect cards inside nested composites (such as Alerts or file writes) do not fire on every pass; once the multi-run finishes, `computeTheRestAfterMultiRun` fills direct unpulled cards and then recursively fills every nested composite that ran (leaving untouched held nested composites alone). When Monte Carlo encounters a non-numeric uncertain input, it runs one plain pass before aborting so internal cards reflect the current inputs rather than stale values from an earlier run.

Tests:

- `composite.test.ts` verifies that all internal cards compute in Single mode at two nesting depths, after Scenarios (both port-less and output-pulled nested composites), and in Monte Carlo's non-numeric fallback, and that drill-in edits mark held composites stale.
- `closedCompositePrune.test.ts` verifies that a node inside a closed composite (including nested composites) resolves to its `internalEditor` so cable pruning reaches its cables.
- `compositeLeaveLevels.test.ts` verifies that closing a drill-in drops ports with deleted markers (and their parent cables) and creates ports for orphaned markers.
- `compositeFcSettle.test.ts` verifies that a `data()`-time cable prune inside a closed composite re-types its Format Controller.

## Packs

Pack nodes default to data-driven ready-made formulas rather than custom TypeScript classes; a pack explicitly marks only the nodes requiring custom code. Packs preserve canvas readability by treating locked internals as the silent default and visually marking only controls the user can modify.

- Every physical constant in a preset is wired from a Physics Constant node into a named variable rather than hardcoded as bare digits in formula text, keeping both the value's identity and source visible.
- Every preset input carries a variable description explaining what it represents.

When a pack node requires more than one formula, it is built as a Composite node ([[C77]] compositeIsSubgraph, `docs/pack-architecture.md`). Composite ports already persist two fields reserved for future pack composites—`exposure: "hidden"` (omitting the outer socket and ignoring wired values) and `tier: "advanced"`—but nothing in the application currently creates hidden ports, reads `tier`, or declares pack composites, so all user-created ports are exposed and basic. When pack composites gain locked internals, locked will remain the unmarked default and only user-promotable ports will show a visual mark; for now, Composite cards have no locked state. Input constraints (such as minimum values) attach directly to the input rather than hiding extra enforcement nodes inside a simple pack node, keeping single-formula pack nodes visually and behaviorally consistent with multi-node composites (matching appearance, input limits, and error reporting) if they later expand into full composites.

## Refused and not built

- Groups, existing Composite nodes, and nodes hidden inside collapsed Groups are excluded when wrapping a selection into a Composite node so wrapping never silently extracts nodes from a collapsed Group.
- Boundary markers cannot be added from the Add menu, copied, or deleted inside a drill-in.
- Heavy Composite nodes never solve automatically without an explicit Solve or Refresh.
- By-Row caps execution at 500 rows; Scenarios, Data Table, and Monte Carlo impose no cap beyond their configured inputs.
