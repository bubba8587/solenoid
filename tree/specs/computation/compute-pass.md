---
aliases: ["Compute pass and the input boundary"]
tags: [spec, computation]
---
<!-- [[C23]] calcModes, [[C24]] arraySemantics, [[D86]] blankRoles, [[C25]] firstClassUnits, [[C10]] socketLattice, [[C15]] matricesInFormulas, [[C17]] shareImpl -->

# Spec: Compute pass and the input boundary

Serves [[C23]] calcModes, [[C24]] arraySemantics, [[D86]] blankRoles, [[C25]] firstClassUnits, [[C10]] socketLattice, [[C15]] matricesInFormulas, and [[C17]] shareImpl. This spec covers the full pipeline from an edit or refresh to updated card values: how the engine executes passes, which nodes recompute, calculation modes, volatile nodes, rebuild scopes, and what happens to an object between leaving one node's output and entering the next node's `data()`. Cable connection rules live in [[socket-lattice]] ([[C10]] socketLattice); error codes live in [[error-values]]; unit propagation lives in [[unit-flow]]; and null/blank semantics inside `data()` live in [[value-semantics]].

## Terms

- **Pass:** A pass is one evaluation run that fetches node outputs from the engine. A pass can be full (clearing all caches first), targeted (clearing only a downstream cone), or additive (clearing no caches).
- **Cone:** The cone of a node (`downstreamClosure(editor, id)`) is the node `id` plus every node reachable from it by following outgoing cables.
- **Loop members:** Loop members are the nodes participating in a dependency cycle: every node with a self-cable and every node in a strongly connected component of two or more nodes. Nodes that are merely downstream of a cycle are not loop members.
- **Rung:** A rung is a socket's declared `SocketDataType` (`number`, `list`, `numlist`, `table`, `frame`, `cube`, `anylist`, and so on) that arrival coercion targets.
- **The boundary:** The input boundary (`crates/solenoid-graph/src/boundary.rs`) is the wrapper the engine runs around every node's `data()` call, nesting arrival coercion inside the error guard.

## The engine

The graph model is a `GraphEditor` (`graphEditor.ts`) wrapping a `netcore-rs` editor in the Rust graph core, and the compute engine is a `DataflowEngine` (`dataflowEngine.ts`) attached with `editor.use(engine)` (both in [[graph-core]]). The application drives the engine through `fetch`, `reset`, `seed`, and the graph-walk methods described below.

- **Input boundary:** Every engine runs each node's `data()` through the input boundary ([[#The per-node wrappers]]). Passing `{ raw: true }` to `new DataflowEngine({ raw: true })` calls `data()` directly without the boundary (used by the engine's own unit tests). `engine.compute(id, inputs)` evaluates one editor node through the boundary without touching its cache (used by Composite simulation steps), and `computeNode(node, inputs)` evaluates a standalone node outside any editor (used by tests via `tests/graph/boundaryKit.ts`).
- **Port registration:** Because the engine runs directly on its editor's core graph, nothing is mirrored: a node's input and output key sets come from the core's live port sets on every fetch ([[graph-core]] § The model), so adding or removing sockets requires no re-registration.
- **Pull execution:** `engine.fetch(id)` returns the cached outputs for `id` when present. Otherwise it starts a cancellable run that fetches every incoming cable's source concurrently (for cables whose `target` is `id` and whose `targetInput` is a current input key), builds `inputs[targetInput]` as an array of `sourceOutputs[sourceOutput]` values in cable-addition order, invokes `node.data(inputs)`, and caches the result under `id` before resolving. An unwired input has no key in `inputs`.
- **Output completeness:** Once `data()` resolves, the engine verifies that the returned object contains every current output key and throws a plain `Error` naming any missing keys otherwise. Every synthetic output builder in this spec (the error guard and loop seeding) populates all declared output keys.
- **Cache and cancellation:** Removing a node's cache entry cancels any in-flight run for that node, causing pending fetches to reject with `Cancelled` at their next step. `engine.reset()` clears every cache entry, and `engine.seed(id, outputs)` installs a resolved result without invoking `data()`.
- **Single evaluation per pass:** Every caller that fetches the same node during a pass shares the same cached promise, so fan-out incurs no redundant computation.

## The model pass

Code: `graphCompute.ts`.

`graphCompute.ts` defines the headless compute pass without any view dependencies. Graph traversals execute inside the Rust engine ([[graph-core]] § The graph walks and the pass), and `loopMembers(editor)` and `downstreamClosure(editor, id)` reach them via `engineOf(editor)`:

| Function | Behavior |
|---|---|
| `loopMembers(editor)` / `engine.loopMembers()` | Builds an adjacency graph from all connections (ignoring targets absent from the editor), records self-cables separately, runs an iterative Tarjan SCC walk (avoiding call-stack overflow on large graphs), and returns all self-loop nodes plus every member of each SCC of size two or more. |
| `downstreamClosure(editor, startId)` / `engine.downstreamClosure(startId)` | Runs a breadth-first search over outgoing cables starting at `startId` with a visited set so cycles terminate, returning the set of reachable nodes including `startId`. |
| `engine.invalidate(changedId, keepCaches)` | Without `changedId`, calls `engine.reset()` (unless `keepCaches` is true for an additive pass) and returns `null`. With `changedId`, computes its downstream cone, deletes each member's cache entry individually, and returns the cone. |
| `engine.seedLoops(message?)` | Computes all loop members and, for each member, creates a `#CIRC!` `SolError` (default message: `"This node is part of a circular dependency: the calculation feeds back into itself"`), assigns it to every output key, mirrors it onto `cachedResult`, `cachedValue`, `cachedList`, and `cachedChart` (and sets `cachedPayload` to `null`) where those properties exist, and seeds the engine cache so the member's `data()` never runs. The application pass seeds from its loop set in the exact same way. |
| `engine.fetchAll(onNode?, stopOnCancel)` | Fetches every node in `editor.getNodes()` order (skipping nodes removed while an earlier fetch awaited), invokes `onNode` with each result, and collects an ID-to-outputs map. A `Cancelled` rejection records `null`, or aborts the pass and returns `null` when `stopOnCancel` is true; any other rejection propagates. |
| `computeAll(editor, engine, changedId?)` | Calls `resolveTrigModes`, then delegates to the engine's `computeAll` (`invalidate`, `seedLoops`, and `fetchAll`). |

Loop seeding must run after invalidation and before any fetch because the pull engine resolves inputs recursively before calling `data()`, so fetching into an unseeded cycle would recurse indefinitely. Because seeded members already have resolved cache entries, downstream nodes execute normally and receive the propagated `#CIRC!` error through the error guard. Seeding only loop members—never their downstream descendants—keeps targeted passes consistent with full passes ([[#The targeted pass equals the full pass]]). If a cable is added while an application pass awaits an asynchronous node and closes a new cycle, the pass detects the cable addition and re-seeds from a fresh loop set before each top-level fetch; because each node fetch starts its upstream graph together, no fetch ever enters an unseeded cycle (`GraphCore::pass`, `circularReset.test.ts`).

`resolveTrigModes(editor)` runs before every fetch because trigonometric Math nodes in automatic angle mode read their resolved angle unit during `data()` ([[unit-flow]], the single compute-time unit lookup).

The headless CLI runner (`scripts/run-graph.ts`) invokes `computeAll`. The application pass (`processGraph`) invokes the engine's `pass` method, combining the same primitives with view and store bookkeeping described below. A Composite node's internal engine resets completely and fetches only its output markers, using the same `seedLoops` logic.

### The targeted pass equals the full pass

Regardless of how narrow a pass is, its computed values must match a clean full recalculation of the entire graph. Limiting recomputation to affected nodes is strictly an optimization and never changes results.

- **MUST:** `downstreamClosure(editor, startId)` must equal the exact set of nodes whose values could differ in a full pass: `startId` plus every transitive dependent across branches and joins, terminating cleanly at cycles. Targeted passes must also handle cycles identically by seeding `#CIRC!` on the exact set of loop members rather than recursing until stack overflow.
- **MUST:** The pass must have a single shared definition (the functions above). `processGraph`, the headless runner, and seed tests all execute that same definition; no duplicate copy of the traversal or loop seeding may exist (a Composite node's marker-only pull is the sole distinct pass shape).

Recomputing too many nodes only wastes time, whereas recomputing too few leaves stale values silently beside fresh ones with no error indicator ([[C23]] calcModes).

Tests:

- `processTargeted.test.ts` verifies that the cone captures the start node and all transitive dependents across branches and joins, scopes mid-graph edits properly, and terminates on cycles.
- `circularReset.test.ts` verifies that closing a cycle with a live cable (targeted topology pass), pasting a cycle (additive pass), or closing a cycle while an async node awaits all seed `#CIRC!` cleanly without overflowing the stack.
- `pass.rs` (solenoid-graph) natively tests loop detection and downstream closure ([[graph-core#The graph walks and the pass]]).

## The app pass

Code: `processGraph` (`process.ts`).

`process.ts` owns the active main editor, engine, and view references (`setEditorRefs`, `getEditor`, `getEngine`, `getView`) and orchestrates the application compute pass. All entry-order state and transitions (calculation mode, dirty flag, single-flight lock, coalesced reruns, recalculation generation, and rebuild depth) live in the graph core's session (`session.rs`, accessed through `passSession.ts`, which caches each returned state snapshot), while the pass body executes in the engine's `pass` method. `process.ts` handles view and store integration: the compute overlay, cable value store updates, card re-rendering, and post-pass hooks.

```ts
processGraph(changedNodeId?: string, renderOnly?: Set<string>, opts?: { force?: boolean; topology?: boolean })
```

| Call shape | Mode | Invalidation | Loop set | Nodes re-rendered |
|---|---|---|---|---|
| `processGraph()` | full | `engine.reset()` | recomputed | every node |
| `processGraph(id)` | targeted | cone of `id` deleted individually | cached (computed if absent) | early cutoff within the cone |
| `processGraph(id, undefined, { topology: true })` | targeted after a cable change | cone of `id` deleted individually | recomputed | early cutoff within the cone |
| `processGraph(undefined, set)` | additive | none; existing caches remain | recomputed | only the nodes in `set` |
| `processGraph(undefined, undefined, { topology: true })` | full | `engine.reset()` | recomputed | every node |

A targeted pass is valid only when an edit's effects flow solely through cables leaving `id` (such as editing a value on that node or rewiring a cable into it). Structural changes, loads, or uncertain scopes use the full form. Callers pass either `changedNodeId` or `renderOnly`, never both.

### Entry order

```mermaid
flowchart TD
    call["processGraph(changed?, renderOnly?, opts?)"] --> name["name the changed node to the core"]
    name --> gate{"manual mode, not forced,<br>no rebuild scope open?"}
    gate -->|yes| dirty["mark dirty, signal the change<br>(autosave, history); no pass"]
    gate -->|no| busy{"a pass already running?"}
    busy -->|yes| rerun["record a rerun<br>(forced, exact, its node id); return"]
    busy -->|no| run["overlay counter up, run the pass body,<br>clear dirty; finally: counter down"]
    run --> drain{"a rerun was recorded?"}
    drain -->|yes| full["exactly one more full pass"]
    drain -->|no| done["done"]
```

1. **Naming:** If `changedNodeId` is provided, the pass names that node to the graph core first ([[graph-core]] § Direct calls) so a deferred F9 pass or coalesced rerun refreshes that node's call header even if this invocation skips or coalesces.
2. **Calculation-mode gate:** When the mode is manual, `opts.force` is false, and no rebuild scope is open, `processGraph` marks the graph dirty, emits the graph-changed signal (scheduling autosave and recording an undo history step so edits made in manual mode are not lost before the next F9), and returns without computing. This gate is the only path that drops a pass ([[#Only the calc-mode gate skips a pass]]). Loads, seeds, and pastes run inside a rebuild scope so opened documents always compute even in manual mode.
3. **Single flight:** If a pass is already running, `processGraph` records a pending rerun (preserving whether `opts.force` was set, whether a `beginForceExact` bracket is active, and any `changedNodeId`) and returns immediately. Passes never nest because a nested pass would corrupt shared per-pass state (the engine cache, collection memo, and loop set); React mount or render effects invoking `processGraph` during a pass are the primary source of re-entrant calls.
4. **Execution and overlay:** The pass increments the compute-overlay counter (`beginCompute`), runs the pass body, clears the dirty flag on completion, and clears the in-flight flag while decrementing the counter (`endCompute`) in a `finally` block. The overlay (`computeOverlayStore.ts`) displays a `"Computing…"` curtain that blocks canvas interaction during long passes so panning, dragging, or adding nodes cannot interleave with computation. It waits 150 ms (`REVEAL_DELAY`) before appearing and stays visible for at least 350 ms (`MIN_VISIBLE`) once shown to avoid flickering; fast passes cancel the reveal timer, and a new pass cancels any pending hide timer.
5. **Drain:** After the in-flight flag clears, if a rerun was recorded, `processGraph` runs one additional full pass (`processGraph()`). If a pass throws, the pending rerun remains for the next completing pass (whereas a Wasm trap discards it). The drain pass includes `{ force: true }` if any coalesced call was forced (preventing the manual-mode gate from swallowing a coalesced F9) and opens its own `beginForceExact` bracket if any coalesced call was exact (so Sketch mode does not sample an F9 pass after the original caller's bracket closed). Because a full pass is a superset of any targeted call, coalesced arguments are collapsed except for their changed node IDs: any ID inside a Composite node has its nesting chain marked via `markInternalEdit()` (`engine.markNested`) before the rerun so step 4 of the pass body does not miss internal edits. Coalesced calls return immediately rather than waiting on the rerun so an effect inside the active pass cannot deadlock waiting on itself; external callers that need settled results (such as the Tornado sweep) await `graphSettled()`, which resolves once no pass is running and no rerun is queued (nothing inside a pass may await `graphSettled()`). Because the drain executes after the in-flight flag clears and unchanged component dependencies do not re-trigger effects, the drain terminates cleanly.

Tests: `processReentrancy.test.ts` verifies that `graphSettled` waits through coalesced reruns, that recomputes triggered during render never nest and settle as one rerun, that coalesced forced calls remain forced, that F9 during a Sketch pass still computes on full data, and that edits inside a Composite during an active pass still mark the Composite on the rerun.

### The pass body

Code: `runGraphPass`.

```mermaid
flowchart TD
    ts["TS: resolveTrigModes"] --> retarget["changed node inside a composite?<br>mark the chain, retarget to the outermost card"]
    retarget --> inv{"which pass?"}
    inv -->|full| reset["engine.reset()"]
    inv -->|targeted| cone["drop the cone's cache entries"]
    inv -->|additive| keep["drop nothing"]
    reset --> loops["loop set: reused only by a plain targeted pass;<br>seed #CIRC! on its members"]
    cone --> loops
    keep --> loops
    loops --> fetch["fetchAll in editor order;<br>the core compares each node's outputs"]
    fetch --> bump["cable readouts re-read"]
    bump --> render["re-render: full = every node,<br>additive = renderOnly, targeted = changed outputs"]
    render --> hooks["composite drill-ins, then the<br>graph-changed hook (autosave, undo step)"]
```

1. **Guard check:** `runGraphPass` returns immediately if the editor, engine, or view references are unset.
2. **Trig angle resolution:** `resolveTrigModes(editor)` runs in TypeScript before invoking the core.
3. **Lazy Frames:** Lazy Frames require no pass-level cleanup step because each ref's flush lifecycle is bound to the ref itself (§ Lazy Frames and when they are collected).
4. **Composite retargeting:** Steps 4 through 7 and the targeted render set in step 9 execute inside the Rust core. If `changedNodeId` is absent from the main editor, the core searches every nested Composite node's internal editor (registered via `nest` when each Composite joins its editor). When found, every Composite along the nesting chain receives `markInternalEdit()` (because internal value edits emit no editor topology event, this notifies heavy composites that their subgraph changed), and `changedNodeId` is retargeted to the outermost owning Composite node so its cache entry is invalidated.
5. **Invalidation:** A targeted pass computes the downstream cone and deletes each member's cache entry individually (never calling `engine.reset(id)`). A full pass calls `engine.reset()`. An additive pass clears no cache entries.
6. **Loop detection and seeding:** A targeted pass without `topology` reuses the editor's cached loop set (computing it if absent); every other pass recomputes and caches the loop set. Additive passes follow paste operations whose pasted nodes may contain a cycle, so they always recompute the loop set rather than risking an unseeded cycle. The pass then seeds `#CIRC!` on all loop members just like `seedLoops`.
7. **Fetching:** The pass runs `fetchAll` with `stopOnCancel` enabled in `editor.getNodes()` order, skipping any node removed while an earlier fetch awaited and awaiting `engine.fetch(id)` for the rest. Each completed node's outputs remain in the core, which compares them against the previously landed outputs (`!==` per output: primitives by value, objects by identity) and caches them for cable readouts ([[graph-core]] § Direct calls) with zero per-node JavaScript calls. During a targeted pass, the core marks a node as a sink when it has no output keys and as changed when any output differed. A `Cancelled` rejection aborts the pass silently without rendering or running hooks; any other rejection propagates.
8. **Cable readouts:** `cableValueStore.bump()` notifies cable value subscribers to re-read. The store queries each output from the core of the engine that ran the pass (`engine.landed`, converting on demand) to drive combo-socket cable colors, fallback card previews, and group readouts.
9. **Rendering:** A full pass re-renders every node; an additive pass re-renders only `renderOnly`; a targeted pass re-renders nodes in the cone whose outputs changed plus any sink fed directly by a changed node, skipping all nodes outside the cone. Because object outputs allocate fresh references on each run, early cutoff primarily prunes scalar chains. Selected cards re-render via `view.rerenderNode`, which increments each card's `version` in React Flow's `FlowNodeData` state so React batches the updates.
10. **Performance logging:** When `window.__solenoidPerf = true`, the pass logs one summary line showing the mode, node and cable counts, compute and render durations, IPC call counts, and the five slowest nodes exceeding 0.5 ms (measured inside the error guard).
11. **Post-pass hooks:** `compositePassStore.notify()` triggers open drill-in views to re-render their internal cards, followed by the registered graph-changed hook (`setGraphChanged`), which schedules autosave and records undo steps.

### What triggers a pass

| Trigger | Call |
|---|---|
| An in-place value edit on a card (committed field, toggle, dropdown pick, formula, added or removed row, op switch, node rename, or Format Controller / Convert / Value Input display pick) | Calls `processEdited(node.id, moved?, { topology? })`, running a targeted pass naming the edited node. `moved` lists nodes modified beyond the card itself: nodes retyped by Type Settle (`reconcileTypesAfterEdit`) and Format Controllers, Converts, or stamped sources updated by `reconcileFcs` (a Format Controller stamps its annotation onto its feeding node, affecting all other consumers of that node). If any node in `moved` lies outside the edited card's reach, `processEdited` switches to `processChanged` over all affected nodes (naming each, resetting its reach, and running one additive pass). `topology` is set whenever the edit added or removed cables so cycles are re-evaluated. Creating a Group computes nothing and calls `notifyGraphChanged` directly. |
| A live cable created or removed (canvas pipe outside a rebuild scope) | Runs Format Controller type reconciliation, then calls `processGraph(target, undefined, { topology: true })`, or a full topology pass if `target` no longer exists. |
| A node added live (Add menu or catalog placement with companion nodes) | Calls `processGraph(id, undefined, { topology: true })`. |
| Document load or switch | Calls `processGraph()` at the end of the rebuild while still inside the rebuild scope. |
| Paste | Calls `bulkSettle(pastedIds)`, running an additive pass that renders only the pasted nodes. |
| Delete, Wrap as Composite, Unpack, or Insert Conduit (main canvas) | Runs inside a rebuild scope followed by `bulkSettle(reach, { topology: true })`: every surviving card whose inputs gained or lost a cable plus every newly created card (the Composite or unpacked cards) has its reach reset, and one additive pass renders that reach (`changedReach`, `editReach.ts`). Removing cables from the cable menu follows the same pattern. Insert Conduit rewires a bundle inside the scope so individual unplug/replug events skip per-cable settles and the single pass renders only downstream cards. Inside a drill-in, the drill-in runs its own settle. |
| Undo or redo | Runs the delta's targeted additive pass over the reach of changed cards inside a rebuild scope so Manual mode computes it like a load ([[canvas-interactions#Undo history]]), falling back to a full load when the delta cannot apply. |
| F9, Calculate now, status bar Calculate button, switching to Automatic or Sketch, or local midnight on a document with volatile dates | Calls `requestRecalc()`. |
| Running a sink (Write File, Write Obsidian, or Write Tasks) while Sketch mode is active | Calls `withExactPass(write)`, waiting for any in-flight pass and then running `processGraph()` with `{ force: true }` inside a `beginForceExact` bracket held through the write without advancing the recalculation generation. |
| Live-data connection refresh or background load landing | Calls `processChanged(ids)` outside any rebuild scope ([[#A refresh never runs inside a rebuild scope]]): loads landing in the same tick recompute together by naming each card, resetting its reach, and running one additive pass. Landings inside a Composite or without a named card run `processGraph()`. Refresh All Connections runs `processGraph()`. |

`bulkSettle(renderOnly?, opts?)` invokes the settle handler registered by the canvas via `setBulkSettle`: Format Controller type reconciliation, connection-version bump, Format Controller unit-mismatch rescan, `processGraph(undefined, renderOnly, opts)`, and group-collapse sync (defaulting to a plain `processGraph(undefined, renderOnly, opts)` before registration). Because an additive pass clears no caches itself, callers that mutate values first reset each modified node's reach (`engine.reset(id)`) and pass that reach in `renderOnly`.

### The perf probe

Code: `perfProbe.ts`.

The performance probe stays inactive unless `window.__solenoidPerf = true`. When enabled, the error guard times each node's `data()` through promise settlement (`recordNode`, keyed by node ID and class name so asynchronous IPC round trips appear on that node's row), and `ipcBridge` times each engine IPC call (`recordIpc`, keyed by command with a lightweight payload-size estimate). `processGraph` clears the per-pass buffer via `beginPass()`, reads the slowest nodes via `passTopNodes(n)`, and computes the IPC delta from two `ipcSnapshot()` calls. From the devtools console, `window.__solenoidStats()` prints cumulative node and IPC timing tables sorted by total duration, and `window.__solenoidStatsReset()` clears them.

## Calc modes and the dirty flag

Code: `calcModeStore.ts`.

The graph core's session owns `mode: "auto" | "manual" | "sketch"`, the `dirty` boolean, and the `forceExact` nesting depth counter, performing all transitions below. `calcModeStore.ts` reads the cached session snapshot, persists the selected mode, and notifies subscribers; it imports only the notifier and `passSession.ts` so `process.ts` can depend on it without cycles.

- **Persistence:** Calculation mode is stored per browser rather than per document. At module load it reads `localStorage["solenoid.calcMode"]` (accepting `"manual"` and `"sketch"`, defaulting to `"auto"` for any other value or throwing accessor) and hands the value to the core on load. Every change writes back to `localStorage`, ignoring write failures so the mode still functions in memory.
- **Mode transitions (`setMode`):** `setMode(m)` returns `false` as a no-op if `m` is already active. Otherwise it updates the mode, clears `dirty` when switching to `"auto"` or `"sketch"`, persists the mode, notifies subscribers, and returns `true`. The store never runs a pass itself; the caller is responsible for any catch-up recompute. The Calculate menu calls `requestRecalc()` when switching to Automatic or Sketch returns `true`, and does nothing when switching to Manual.
- **Dirty flag:** `markDirty()` sets `dirty` (notifying only on a transition) when `processGraph` drops a pass at the manual gate. `clearDirty()` clears `dirty` (notifying only on a transition) whenever a pass finishes.
- **Sketch sampling (`sketchActive`):** `sketchActive()` is true when `mode` is `"sketch"` and `forceExact` is 0. Before running a Frame verb, the Frame layer checks `sketchActive()`; when true, large Frames are sampled down to `SKETCH_SAMPLE_ROWS` (10,000) rows, and additive aggregates are scaled back up and tagged `__approx`. Outside the Frame layer, Sketch computes identically to Automatic.
- **Exact-mode brackets:** `beginForceExact()` and `endForceExact()` bracket passes that require full unsampled data while Sketch remains selected. Using a nesting depth counter (clamped at zero) prevents an overlapping forced call from ending another caller's exact bracket prematurely.
- **Status bar indicator:** In manual mode only, the status bar shows a plain `"Manual"` label while clean and an actionable `"Calculate"` button (calling `requestRecalc()`) while `dirty` is true.

```mermaid
stateDiagram-v2
    direction LR
    Auto: auto or sketch
    Clean: manual, clean
    Dirty: manual, dirty
    Auto --> Clean: switch to manual
    Clean --> Dirty: an edit (no pass)
    Dirty --> Clean: F9 (forced exact pass)
    Clean --> Auto: switch back (catch-up pass)
    Dirty --> Auto: switch back (dirty cleared, catch-up pass)
```

| State | Edit | F9 | Switch to auto or sketch | Switch to manual |
|---|---|---|---|---|
| auto or sketch | pass runs | forced exact pass, new generation | no-op if same mode, else catch-up pass | mode changes, no pass |
| manual, clean | dirty set, no pass | forced exact pass, stays clean | dirty cleared, catch-up pass | no-op |
| manual, dirty | stays dirty, no pass | forced exact pass, dirty cleared | dirty cleared, catch-up pass | no-op |

Tests:

- `calcModeStore.test.ts` tests mode and dirty-flag transitions, verifying that subscribers fire only on actual transitions and that the store version increments with each notification.
- `session.rs` (solenoid-graph) natively tests the session state machine ([[graph-core#The session]]).
- `namedEdits.test.ts` verifies that edits deferred in manual mode are still read on F9's full pass and that components name their node before requesting a full pass.
- `processEdited.test.ts` verifies that edits recompute only their card's reach (plus any externally moved nodes and their reaches) and that simultaneous live-data landings batch together. `graphEditReach.test.ts` edits Format Controllers, names, and numbers in place across every example graph and verifies parity with a full pass.

### Only the calc-mode gate skips a pass

**MUST:** The calculation mode and dirty flag must implement the exact state machine in the table above. Manual mode marks the graph dirty instead of computing on edits; switching back to Automatic or Sketch clears the dirty flag while leaving the catch-up pass to the caller; and an unavailable `localStorage` falls back to in-memory state so the graph never silently stops recomputing. The entry-order calculation-mode gate is the sole mechanism allowed to skip a pass, and its transitions are tested directly (`calcModeStore.test.ts`) because a graph that silently stops computing looks identical to an up-to-date graph.

`requestRecalc()` increments the recalculation generation, calls `beginForceExact()`, runs `processGraph(undefined, undefined, { force: true })`, and calls `endForceExact()` in a `finally` block. As a result, F9 always computes in every mode, always evaluates on full unsampled data, and always re-rolls every volatile node.

## Volatile nodes and the recalc generation

`getRecalcGen()` returns the session's global recalculation generation, which starts at 0 and increments only in `requestRecalc()`. Sharing one global counter keeps every full-recalculation trigger (F9, the menu, the status bar, midnight rollover, and the Save Times card) synchronized on a single clock.

A random-drawing node executes its Rust body on the core and requests raw draws from the engine (`Call::rolls` for uniforms in `[0, 1)`, or `Call::drawn_text` for UUID text). The engine stores each node's draws alongside the recalculation generation in which they were produced (`Direct`, [[graph-core]] § Direct calls): within the same generation, the node receives the same draws—extended if it requests more items (such as a larger RANDARRAY count) or redrawn completely when requested with `redraw` for a changed count (such as Shuffle's per-slot keys)—while a new generation starts empty. Because the body derives its output from the stored raw draws and current inputs, changing a parameter such as a bound rescales the existing draw instead of rolling a new one ([[C23]] calcModes). Outside an engine (such as a test invoking `data()` or `nodeOnCore`), draws are not persisted: the body uses any draw stored in a frozen call's `init`, or draws fresh values otherwise.

Every volatile node renders a Recalculate button (`RecalcButton`) that re-rolls that node without triggering a full F9 pass. A Script node counts as volatile whenever its source draws random numbers or reads the clock (`scriptIsVolatile`): it shows the Recalculate button and holds its result between recalculations like other volatile nodes ([[C23]] calcModes; [[script-sandbox#The source]] covers the scan and hold).

```mermaid
flowchart LR
    body["the body asks for n draws"] --> gen{"the engine holds draws<br>for this generation?"}
    gen -->|yes| keep["the held ones, extended to n<br>(or drawn anew on redraw)"]
    gen -->|no| draw["n fresh draws in [0, 1),<br>held for this generation"]
    keep --> derive["the output from the draws<br>and the current inputs"]
    draw --> derive
```

Volatile node examples include RAND (`RandBetweenNode`), Shuffle, RANDARRAY, Promo, UUID, and the Distribution node's sample mode (whose seed comes from one draw). Raw draws are never persisted in saves; reloading a document, creating a new instance, or restarting the module generates fresh draws on the first pass.

Tests: `sourceInvariants.test.ts` enforces that no TypeScript file under `nodes/` or `packs/` calls `Math.random()` without referencing `getRecalcGen`, except explicitly allowlisted non-value uses (`nodes/composite.ts` minting port/scenario IDs).

Volatile formula functions (`RAND`, `RANDARRAY`, `SHUFFLE`, and the other draws in `fns_random.rs`: `RANDBETWEEN`, `RANDDIST`, `RANDSAMPLE`, `UUID`) draw fresh values on every evaluation, so an Expression node containing one re-rolls whenever that Expression recomputes.

The midnight rollover (`volatileDates.ts`, armed once in `App.tsx`) schedules a timer for one second past the next local midnight. When it fires, it checks whether the document contains any volatile date consumer (`hasVolatileDates`, inspecting nested composites as well): a Today / Now, Holidays, or World Clock card; any node whose `expr`, `frameText`, or `cubeText` calls `TODAY(` or `NOW(` (case-insensitive); a Knap body piping `'now' | date`; or a date input (a Value Input in Date op or a `date` literal) holding a relative date phrase. If any match, it calls `requestRecalc()` and then re-arms. A separate minute-aligned timer (`armMinuteTick`) ticks every minute and calls `processGraph` on each top-level card containing a World Clock so clocks and their dependents update without re-rolling the rest of the document (marking the document dirty instead in Manual mode). Because `TODAY` and `NOW` read the local calendar, they roll over at local midnight.

## Rebuild scopes

A rebuild scope marks the graph as undergoing a bulk structural build or rewrite rather than a live user edit.

- **Counter lifecycle:** `beginGraphRebuild()` increments the session's depth counter, `endGraphRebuild()` decrements it (clamped at zero), and `isGraphRebuilding()` returns true while the depth is positive. Every opener pairs its `endGraphRebuild()` in a `finally` block.
- **Openers:** Rebuild scopes wrap document loads and rollbacks (`persistence.ts`), paste, bulk delete, Composite creation and unpacking, the Tornado sweep, the model fuzzer, and undo/redo (via `withGraphRebuild`).
- **Helper (`withGraphRebuild`):** `withGraphRebuild(fn)` clears the session's bulk-topology-dirty flag, opens a scope, runs `fn`, closes the scope, and—if any cable changed while the scope was open (signaled by the canvas pipe calling `markBulkTopoDirty()` instead of settling per cable)—runs a single `bulkSettle()`. Callers that execute their own settle and pass (such as the undo delta) pass `{ settled: true }` to skip the automatic settle, so a pure node-move step computes nothing. Because the topology-dirty flag is a single global boolean, `withGraphRebuild` does not nest.

An open rebuild scope suppresses the following behaviors:

| Behavior | Where | Why it is suppressed |
|---|---|---|
| The manual-mode gate in `processGraph` (passes run even in manual mode) | `process.ts` | An opened document must compute rather than appear blank. |
| Per-cable settles (Format Controller reconcile, unit-mismatch rescan, targeted pass) on `connectioncreated` and `connectionremoved`; marks topology dirty instead | canvas cable pipe | Per-cable settles are quadratic; one settle runs at the end. |
| Per-node forget sweep on `noderemoved` | canvas pipe | A rebuild calls `forgetAllNodes()` once. |
| Absorbing a newly created node into an underlying Group | `FlowSurface.tsx` | Only live user creations drop into a Group. |
| Card re-render bumps (deferred and applied once when the outermost scope closes via `onGraphRebuildEnd`) | `FlowSurface.tsx` | The rebuild commits visually in one batch. |
| React Flow topology sync (retried on the next task until the scope closes) | `FlowCanvas.tsx` | The rebuild commits topology in one batch. |
| Undo-history recording | `flowHistory.ts` | A bulk load is not an undoable edit step. |
| Document lifecycle operations (switch, create, fork, and others) | `documentStore.ts` | Prevents racing against a half-built canvas. |
| Outward effects: Alert firing, Expect violations, relative-date Value Input day changes, Composite By-Row cap warnings, and Problems panel logging | nodes and `problemsStore.ts` | Opening a document must not replay historical alerts ([[alert-node-alerts-hud#When it fires]]). |
| Conduit lane-change recomputes | `ConduitComponent.tsx` | The rebuild's final settle covers lane changes. |

### A refresh never runs inside a rebuild scope

**MUST:** Live-data refreshes (`refreshConnection` from the manual button or polling interval, `refreshAllConnections`, and landing background loads) must run their compute passes outside `beginGraphRebuild` / `endGraphRebuild`. Bulk topology operations wrap themselves in rebuild scopes intentionally, but a refresh must never do so: because rebuild scopes suppress outward effects to prevent alert replays on load ([[alert-node-alerts-hud#When it fires]]), running a refresh inside a scope would silence real Alerts watching live feeds.

By contrast, the Tornado sweep intentionally opens both a rebuild scope and `beginForceExact()` so its perturbation passes run in manual mode on full unsampled data without triggering user-facing Alerts.

Tests: `connectionStore.test.ts` verifies that `refreshConnection` never enters a rebuild scope ([[live-connections#The cache key]]).

## The per-node wrappers

Every computing engine (the main canvas in `FlowCanvas.tsx`, the headless `buildModel` in `flow/flowModel.ts`, `StaticFlowStage.tsx`, landing stages, and every Composite node's internal editor) executes each node through the Rust graph core's input boundary (`boundary.rs`). Nothing is monkey-patched onto node instances—a node's `data` method remains its class method—and the execution order is `guard → coercion → node.data()`, so the guard sees raw inputs and catches any exception thrown during coercion ([[C24]] arraySemantics).

Nodes ported to Rust execute directly in Rust with their boundary running over core values (`boundary_core.rs`, [[graph-core]] § Direct calls). For all remaining JavaScript nodes, the core walks the JavaScript objects in place so unchanged values keep their object identity, reading array cell kinds in one batched call per array (`cellKinds`) to touch only cells requiring conversion. Operations only the TypeScript host knows are supplied via `nodeBoundary.ts` (`setBoundaryHost`, installed at load and reinstalled after any Wasm trap): collecting a lazy Frame (`readFrame`), constructing Frames and Cubes from rows (`frameFromRows`, `toCube`), reading a unit cell's display magnitude or a matrix's unit tag, parsing typed list literals (`parseListLiteral`, `listLiterals.ts`), looking up Frame format picks, reading node display names, notifying error sinks, feeding the perf probe, and flushing port mutations when `data()` returns (since a node can update its own sockets while computing). Frozen fixture tests (`coreBoundary.test.ts`, `fixtures/core/boundary-*`) pin coercion, literal injection, error tagging, and throw conversion to exact historical TypeScript behavior.

```mermaid
flowchart TD
    raw["the raw inputs"] --> lazy["collect lazy frames<br>(unless the class is lazy)"]
    lazy --> sc{"an input error,<br>class not in<br>SEES_ERRORS?"}
    sc -->|yes| eo["error-out: that error,<br>tagged with this node, on every output"]
    sc -->|no| unit["the unit boundary:<br>strip units unless kept"]
    unit --> coerce["coerce each value to its rung<br>(raw, element only, or full)"]
    coerce --> lit["inject typed list literals<br>on unwired list inputs"]
    lit --> data["the node's data()"]
    data -->|"throws, or returns nothing"| conv["#SHAPE! for a ShapeError,<br>else #ERROR!"] --> eo
    data -->|returns| stamp["stamp frame formats"]
    stamp --> tag["tag untagged errors<br>with this node as origin"]
    tag --> sink["report to the error sinks"]
    eo --> sink
```

## The error guard

On every node call with `inputs`, the error guard runs four stages:

1. **Short-circuit:** Unless the node's constructor name is in `SEES_ERRORS` (`boundary.rs`: `IFErrorNode`, `IsTestNode`, the branch nodes `IfNode`, `IfsNode`, `SwitchNode`, and `ChooseNode`, `ConduitNode`, `CableSwitchNode`, `DisplayNode`, `NoteNode`, `ReportNode`, `DashboardNode`, `ChartNode`, `CompositeNode`, and `CompositeOutputNode`; see [[error-values#Nodes that see raw errors]]), the guard inspects every input array's top-level values for a `SolError`. Upon finding one, it immediately triggers error-out without calling `data()`. Errors nested inside list, matrix, or Frame cells do not short-circuit and are handled per cell by the node.
2. **Invocation and throw conversion:** The guard runs arrival coercion and invokes `data()`. Any synchronous throw or rejected promise triggers error-out after conversion: a thrown `SolError` is kept as is, an error whose `name` is `"ShapeError"` becomes `#SHAPE!` with its message, and any other error becomes `#ERROR!` with `"This node failed to compute: …"`. Returning or resolving to `undefined` or `null` likewise produces `#ERROR!` with `"This node failed to compute: it returned no answer"`.
3. **Origin tagging:** On success, each output value passes through origin tagging: any untagged top-level `SolError`, as well as untagged errors inside a 1-D array's cells or a Frame's column cells, receives `origin: { nodeId, nodeName }` (copying containers as needed, creating one tagged instance per distinct untagged error). Existing origins are never overwritten ([[error-values#Producers and provenance]]), and containers with no untagged errors return their original reference unchanged. The result is then reported to all error sinks.
4. **Error-out:** Error-out tags the error with this node as origin if untagged (recording `inputSlot` with the carrying input key if the error arrived on an input, and omitting `inputSlot` otherwise), fills every current output key with the tagged error, mirrors it into `cachedResult` (and `cachedChart` on figure nodes) while setting `cachedPayload` to `null` where those properties exist, reports it to the error sinks, and returns the output map.

Error sinks (`registerErrorSink` in `errorValue.ts`, used by the Problems store) receive at most one report per node per call: either the first error discovered on the node's outputs by `findCellError` (a bounded scan of the head and a stride sample of each container; see [[error-values]], "Per-cell errors surface through a bounded scan") or `null` when all outputs are clean (which resets edge detection). The Problems store (`problemsStore.ts`) applies four rules as a sink:

- It logs an error only at its origin node (preventing one failure fanned out to N downstream nodes from logging N duplicate rows) and logs nothing while a rebuild scope is open (the post-load settle runs outside the scope).
- It is edge-detected per node: repeating the same error code on the same node logs once, and a clean report (`null`) resets only the edge detector without deleting history so a later recurrence logs again.
- Entries are ordered newest first and capped at 200. Fuzz findings (`setFuzzFindings`) replace the previous fuzz run wholesale rather than accumulating, and each finding may include a Clamp suggestion carrying the sweep's observed-safe `min` and `max` range when found.
- Deleting a node removes its entries, and a rebuild clears the store. `problemsPanelUi` holds the panel's open state externally so the status bar badge can toggle it.

When the perf probe is enabled, the guard measures each node's `data()` duration through promise settlement.

Tests:

- `errorValue.test.ts` and `errorIntegration.test.ts` test short-circuiting, throw conversion, origin tagging, and coercion `#SHAPE!` errors inside a live engine.
- `coreBoundary.test.ts` pins throw/rejection/empty-return conversion and output origin tagging against frozen fixtures ([[graph-core#The input boundary]]).

## Arrival coercion

Arrival coercion normalizes every incoming object to the shape declared by the consuming socket's rung so each node's `data()` can assume one predictable shape per input. Static connection eligibility is governed by [[socket-lattice]]; arrival coercion is the runtime counterpart and never crosses element families except across the single number/logical bridge ([[C10]] socketLattice).

### Per-call steps

1. **Collect lazy Frames:** If the node's class is not in `LAZY_FRAME_NODES` (`boundary.rs`) and any input array contains a `FrameRef`, every ref is collected via `readFrame` (concurrently within each input), turning the call asynchronous. When no ref is present, the call stays synchronous. Lazy nodes receive the `FrameRef` uncollected.
2. **Apply the unit boundary:** For every input key whose units are not preserved, each arriving value passes through `strip_unit_cells` (`boundary_core.rs`), replacing every `UnitCell` (top-level or nested in arrays) with its display magnitude while returning the original reference if none exist ([[C25]] firstClassUnits). Frames and Cubes pass untouched because Frame units live in column metadata and Cube cells retain per-cell units for Frame verbs. Units are preserved on all inputs of a node with `unitAware = true` and on the specific inputs returned by a node's `passthrough()` declaration (re-evaluated each call since it may depend on the active `op`; whether a class uses passthrough is recorded once when the node joins the editor, with `unitAware` taking precedence).
3. **Select the rung:** The target rung is the port's core type: the socket's `dataType`, or an `AdoptiveSocket`'s `base` (never the concrete display type it adopted for coloring; [[graph-core]] § The model). A type that does not correspond to a coercion rung passes values unchanged.
4. **Coerce values:** Keys in the node's `rawInputs` set bypass coercion. Keys in `noWidenInputs` receive element coercion only (§ Element coercion only). All other keys receive full per-rung coercion on every value in the input array.
5. **Inject typed list literals:** For any input key whose coerced array is missing or empty (unwired), whose socket `dataType` is `strlist`, `datelist`, or `logicallist` (or `numlist` when the node's `stringLiterals` includes that key), and whose `stringLiterals[key]` contains non-blank text, the input becomes `[parseListLiteral(text, dataType)]`. A wired cable always overrides a literal. A node setting `ownsListLiterals` (List Input) skips injection and parses its own text while preserving raw text beside the values ([[C58]] tableInputRawText).
6. **Invoke `data()`:** The boundary calls the node's own `data(coerced)`.
7. **Stamp Frame formats:** After `data()` returns (or resolves, for async nodes), every output holding an eager `FrameValue` receives this node's per-column format overrides from `frameFormatStore` (`nodeBoundary.ts`'s `stamp`; lazy Frames append format picks as a step in their plan). Any column whose stored override differs from its current `format` is shallow-copied with the override rather than mutated (since upstream Frames are cached and shared across consumers), while columns without overrides stay unchanged. Stamped Frames are memoized by input Frame identity, node, and store version so unchanged Frames preserve object identity across passes for backend upload caching and downstream identity memos ([[C118]] formatTravelsWithValue, [[unit-flow]]).

**Why the unit boundary is centralized ([[C25]] firstClassUnits):** Stripping units in one shared boundary guarantees that nodes without unit math receive plain numbers unless they explicitly opt in (`unitAware` or `passthrough()`). Without central stripping, a unit-bearing value could reach a plain numeric comparison and miscalculate `5 km > 3`. Central stripping prevents new nodes from forgetting to strip at the cost of one opt-in flag per unit-aware node. Stripping is a fallback for cards that do not yet carry units; carrying units everywhere remains the goal ([[C25]] firstClassUnits), with remaining stripping cards tracked in the backlog.

### Full coercion, per rung

```mermaid
flowchart TD
    v["a value arrives on a rung"] --> pass1{"a FrameRef or<br>a SolError?"}
    pass1 -->|yes| asis["unchanged"]
    pass1 -->|no| table{"a Frame or Cube?"}
    table -->|"a Frame, on cube"| toc["toCube"]
    table -->|"any other Frame or Cube"| asis2["unchanged; on a value rung<br>the body returns #VALUE!"]
    table -->|no| unitq{"is or directly holds<br>a UnitCell (a value<br>with a unit)?"}
    unitq -->|yes| ut["the unit-cell rules below"]
    unitq -->|no| rung["the rung's row in the table below"]
```

Three checks precede the rung table on every call: a `FrameRef` or `SolError` passes through unchanged; a Frame or Cube passes through unchanged except that a Frame arriving on `cube` converts via `toCube` (so a Frame or Cube reaching a scalar/list rung produces the body's `#VALUE!` error `"… takes a value or a list, not a table"` from `Call::value_of`, [[C15]] matricesInFormulas); and any value that is or directly contains a `UnitCell` (only possible on kept-unit inputs) uses the unit-cell table below. Otherwise, the rung table applies:

| Rung | A scalar arrives | A one-element list | A longer list | A matrix | `null` |
|---|---|---|---|---|---|
| `number` | as is (logical becomes 1 or 0) | its element | `#SHAPE!` | 1×1 gives its element, larger is `#SHAPE!` | `null` |
| `list` | `[x]` | as is | as is | 1×N or N×1 flattens, M×N is `#SHAPE!` | `null` |
| `numlist` (number combo) | as is | its element | as is | flattened like `list`, then a single element collapses | `null` |
| `table` | `[[x]]` | one row `[[x]]` | one row | as is, keeping a matrix unit tag | `null` |
| `logical`, `logicalcombo` | as is (number becomes a logical) | its element | as is | a one-row matrix becomes its row, otherwise as is | `null` |
| `logicallist` | `[x]` | as is | as is | as is | `null` |
| `logicaltable` | as is | as is | as is | as is | `null` |
| `string`, `date`, `complex`, `strcombo`, `datecombo`, `complexcombo`, `anycombo`, `anydata` | as is | its element | as is | a one-row matrix becomes its row, otherwise as is | `null` |
| `strlist`, `datelist`, `complexlist`, `anylist` | `[x]` | as is | as is | as is | `null` |
| `frame` | a 1×1 Frame | a one-row Frame | a one-row Frame | a Frame with one row per matrix row | `null` |
| `cube` | a 1×1 Cube | a one-row Cube | a one-row Cube | a Cube with one row per matrix row | `null` |
| every other rung (`strtable`, `datetable`, `complextable`, `anytable`, `any`, `trueany`, `lambda`, `chart`, `document`) | as is | as is | as is | as is | `null` |

Key details compressed by the table:

- **Logical and number bridge:** On number-family rungs (`number`, `list`, `numlist`, `table`), booleans at any nesting depth convert to `1` or `0` before shaping. On logical-family rungs, numbers at any depth convert to `value !== 0`, with `NaN` becoming `null` (unknown rather than true). `null` passes in both directions. This is the sole cross-family coercion ([[C10]] socketLattice). Any other mismatched family arriving on a typed `number`, `date`, `string`, or `logical` rung (reachable via a wildcard cable) produces `#TYPE!` (`family_cells`): text or complex values on number or logical rungs; text, logicals, or complex values on date rungs (dates are runtime numbers, so numbers pass); and any non-text value on string rungs. The `#TYPE!` replaces individual offending cells inside lists/matrices, or becomes the node's result when a lone mismatched value lands on a scalar or combo rung ([[B17]] typedValueModel). The complex family accepts any value. One exception exists: on inputs listed in `nodes::reads_text` (`nodes/mod.rs`) for a specific class and `op`, non-empty text passes through to the node body so the body handles it identically to its corresponding formula ([[C17]] shareImpl, [[D109]] aggregatesRefuseText, [[D110]] logicRefusesText)—covering Aggregate's list on ops whose formula refuses text or is `COUNT`, Rank & Percentile's list on Large, Small, Percentile, and Quartile, Group Lists' values, and Boolean Op's inputs. Empty text still produces `#TYPE!` there. Both boundaries consult `nodes::reads_text` (`boundary.rs` via the node's `op`, `boundary_core.rs` via the call's `init.op`).
- **Singleton collapse:** On the scalar and combo rungs listed above, a one-element array unwraps to its single element based strictly on outer length (so a one-row matrix unwraps to its row). Strict list rungs preserve one-element lists and wrap lone scalars, keeping combo-to-list round trips lossless. Because a complex scalar is a tagged object rather than an array, it never collapses apart.
- **Widening and narrowing:** Values only widen in rank ([[C10]] socketLattice): scalars and lists widen into `table`, `frame`, and `cube` as a single row (CSV orientation; creating a column requires Transpose). Narrowing occurs only via singleton collapse on scalar/combo rungs; incompatible narrowing throws `ShapeError`, which the error guard converts to `#SHAPE!` ([[C24]] arraySemantics). An empty list on `number` throws `#SHAPE!` (`"Expected a single value, got 0"`), while on `list` or `table` it remains empty. A jagged array mixing row arrays and scalar values (such as `[[1, 2], 3]`) cannot narrow cleanly and produces `#SHAPE!` (`"Expected a single value, got rows mixed with values"` on `number`, or `"Expected a list, got rows mixed with values"` on `list`).
- **Shape helpers (`boundary.rs`):** `to_matrix` only widens and never fails (a scalar becomes 1×1, a list becomes one row, and a matrix passes unchanged). `to_list` wraps a scalar, flattens a 1×N or N×1 matrix, and throws `ShapeError` on a multi-row, multi-column M×N matrix. `to_scalar` flattens and throws `ShapeError` if more than one element remains. Any non-array value counts as a scalar, so a string arriving via a wildcard (`trueany`) stays one value rather than splitting into characters. `to_any_matrix` generalizes `to_matrix` across element types. Table Info's outputs and the `COLUMNS` / `ROWS` formulas share one row-and-column counting rule ([[C17]] shareImpl): a list has one row, a scalar is 1×1, and a wired blank is unknown (`null`); Table Info handles Frames separately before calling this helper, and Frames never enter formulas. The error guard detects `ShapeError` by its `name` property.
- **Frame and Cube construction:** `frameFromRows(rows)` creates one column per index of the widest row, assigns headers `Col1`, `Col2`, …, and infers column types from the cells. A Frame or Cube arriving at `frame` passes through unchanged. `toCube` passes an existing Cube unchanged, converts a Frame via `frameToCube`, and builds a Cube from rows otherwise.
- **Rungs without widening:** Typed matrix rungs other than `table` (`strtable`, `datetable`, `complextable`, `logicaltable`) and `anytable` do not widen on arrival; nodes widen them with `to_any_matrix` directly. `any` does not collapse singletons. `anycombo` and `anydata` skip element coercion and widening so scalars stay scalars, and `anydata` passes matrices whole because the formula evaluator owns rank broadcasting ([[formula-language#Broadcasting]]).
- **Why strict list rungs wrap scalars:** Wrapping lone scalars guarantees that a node iterating with `for...of` never throws on a number or iterates over individual characters of a string.

**Unit-cell coercion** applies on kept-unit inputs whenever a value is a `UnitCell` or an array directly containing one, shaping by rank without invoking numeric coercers that would reject cell objects:

| Rung | Behavior |
|---|---|
| `number` | Passes a lone cell as is; unwraps a one-element array of a cell; anything else produces `#SHAPE!`. |
| `list`, `anylist` | Wraps a lone cell as `[cell]`; passes arrays as is. |
| `numlist` | Passes as is (a scalar cell stays scalar). |
| `table` | Applies `to_any_matrix`: a lone cell becomes 1×1 and a list becomes one row. |
| `frame` | Passes a Frame as is; converts an array into one row and a lone cell into 1×1. |
| `cube` | Applies `toCube`. |
| any other rung | Passes as is. |

Tests:

- `coreBoundary.test.ts` pins arrival coercion on every rung (`fixtures/core/boundary-*`) across full and element-only coercion with units kept and stripped, and `boundary_core.rs` (solenoid-graph) validates the core-value boundary against the same fixtures.
- `coerceInputs.test.ts` tests adoptive base rungs, per-family singleton collapse, strict list rungs, and `FrameRef` handling for lazy vs. eager classes.

### Element coercion only

Code: `noWidenInputs`.

For any input key listed in `noWidenInputs`, the incoming object reaches `data()` at its original rank without widening or collapsing. `FrameRef`, `SolError`, and unit-bearing values pass unchanged; otherwise, number-family rungs convert booleans to `1` or `0`, and logical-family rungs convert numbers to booleans (`NaN` to `null`). Socket types and connection acceptance are unaffected. Expression nodes update `noWidenInputs` in place whenever their variable list changes.

### `rawInputs`

Any input key in `rawInputs` skips coercion completely, though lazy Frame collection and the unit boundary still run beforehand. Polymorphic nodes use `rawInputs` to dispatch on the exact runtime shape—for example, a `cube` socket that needs to receive an incoming Frame intact rather than having `toCube` convert it. Broadcasting nodes should declare a combo rung instead of opting into `rawInputs`.

### Typed list literals

Code: `parseListLiteral`.

Typed list literal text is parsed as a single CSV line (on the core's `list_line`, § Quotes in a typed list), with each field trimmed and empty fields dropped (`listLiteralItems`). Each remaining field is parsed as a Frame cell of the rung's element type (`coerceFrameCell`; [[C58]] tableInputRawText): `numlist` and `list` parse as Number, `datelist` as Date, `logicallist` as Boolean, and `strlist` keeps plain text. An unparseable numeric field becomes `NaN`, a Boolean field accepts only values recognized by `coerceLogical`, and an ambiguous date like `02-03-2026` produces `#AMBIGUOUS!` so the user can resolve it instead of getting a silent guess. Invalid fields are never dropped, preserving element indices. Because literal maps are restored on load only onto classes that declare them ([[inline-literal-maps]]), every catalog node with an editable list input must declare `stringLiterals` so typed entries survive reload.

**Quotes in a typed list:** commas separate items and spaces around them don't matter. An item wrapped in quotes drops one pair and keeps the commas inside.

- Text that is valid CSV reads as CSV does, so what Excel or a saved list writes reads back the same: `"say ""hi"", ok"` is `say "hi", ok`, and `"""b"""` is `"b"`.
- Past CSV, an item that opens with an even run of quotes ends at the next run of as many that ends an item on its line, and one pair comes off: `""b""` is `"b"` and `""Dallas, TX""` is `"Dallas, TX"`.
- Quotes that don't wrap an item are its own text (`5, "big" deal`, `6""`), so a quote that never closes takes in no other item.
- The rule is for typed lists alone. Files and Table Input keep strict CSV ([[frame-model#Reading CSV text]]).
- Checked 2026-12-30 over all 87,381 texts of up to 8 characters from letter, comma, quote and space: every valid CSV line among them reads as Python's `csv` reads it.

Tests: `coerceInputs.test.ts` tests typed-literal injection, `noWidenInputs`, and that every catalog node with an editable list input declares `stringLiterals`; `coreBoundary.test.ts` pins typed list literals on unwired inputs.

## What `data()` receives

- **Input arrays:** `inputs[key]` is an array containing one coerced value per cable attached to `key`. An unwired input has no entry (`inputs[key]` is `undefined`) unless a typed list literal was injected.
- **Wired blanks vs. literals:** A cable carrying a blank arrives as `[null]`, representing an explicit missing value. `readInput(inputs.key, literal)` (`nodes/shared.ts`) returns `literal` only when the input is unwired (`undefined` or empty), and otherwise returns the first value with `undefined` normalized to `null` ([[D86]] blankRoles). Writing `inputs.key?.[0] ?? literal` would mistakenly replace a wired blank with the literal; per-role blank handling is specified in [[value-semantics]] "Reading an input".
- **Top-level errors:** Unless the node class is in `SEES_ERRORS`, no top-level input value is a `SolError` because the error guard already short-circuited it (except for a lazy Frame that failed during collection, described next).
- **Units:** No input value contains a `UnitCell` unless units are kept for that input.
- **Lazy Frames:** No input value is a `FrameRef` unless the node class is lazy. Because lazy collection runs before `rawInputs` is checked, even a raw input on an eager node receives a collected Frame.

Tests: `broadcastContract.test.ts` verifies that unwired inputs read literals, wired values override literals even when `0`, and wired blanks reach the node instead of falling back to literals.

## Lazy Frames and when they are collected

A Frame traveling on a cable is usually a lazy Frame: a handle (`FrameRef`) pointing to a verb chain in the Rust core ([[frame-model#Lazy frames]], [[C130]] rustCore). Classes listed in `LAZY_FRAME_NODES` (matched by constructor name) receive refs uncollected: the relational verbs (Distinct, Head, Sort, Filter, Join, Columns, GROUPBY, Unpivot, Append, Bind Columns, Rename, Fill Blanks, Replace Values, Window, Drop Blank Rows, Add Index, Split Column, Merge Columns, and Computed Column) plus nodes that inspect a ref's schema, columns, or preview (Get Column, SUMIFS, Table Info, Write File, Pivot, and Slicer). For every other node, the boundary collects incoming refs to eager Frames in the core at most once per ref (`value::collected`): a ref fanned out to multiple consumers is materialized once, and subsequent passes whose inputs have not changed do not re-read it because verb nodes memoize their outputs (`nodes::KEEPS_ANSWER`). If collecting a ref fails with an error, the boundary sends that error to every output without calling the node, unless the node is in `SEES_ERRORS`, in which case it receives the error as a value ([[C24]] arraySemantics).

Tests: `lazyChain.test.ts` verifies the `LAZY_FRAME_NODES` set and measures Frame-layer costs (ingestion count, operation count, and absence of unintended full materializations) when running a verb chain in a real editor.

## Composites

Each Composite node owns a private `GraphEditor` and `DataflowEngine` wrapped with the same input boundary, and nothing inside its subgraph enters the outer engine or cache. On each internal pass, the Composite node writes every input port's value into its input marker, runs `internalEngine.reset()`, seeds `#CIRC!` on internal loop members (with a message directing the user to Simulation mode), fetches every output marker, and—after the active run mode's passes finish—fetches all remaining unpulled internal nodes ([[composite-nodes]] § Every card inside computes). Run modes and heavy-mode holding ([[C23]] calcModes) are specified in [[composite-nodes]], and the drill-in canvas is specified in [[composite-drill-in-mount-lifecycle]]; this spec supplies only the composite retargeting step in the outer app pass.

## Delayed Pass

The Delayed Pass node (`DelayedPassNode`) breaks a dependency cycle by returning values one recalculation late: it outputs the value its `In` port held at the end of the previous recalculation, making a feedback cable through it legal (never `#CIRC!`) and advancing the loop by one step on every recalculation (both edits elsewhere and F9).

Delayed Pass is the sole exception to targeted passes matching full passes ([[#The targeted pass equals the full pass]], [[C23]] calcModes), because a document containing a Delayed Pass node depends on how many recalculations have occurred. Once held values are treated as part of the document state, any recalculation from the same held values yields identical results.

- **Excluded from engine fetches:** The graph core configures its engine with per-node port filtering (`model.rs`, `Host::delayed`): for a Delayed Pass node, every input except `in` participates in fetches, so fetching the node never follows `In` and cannot recurse around the cycle. `Start` behaves as a normal input.
- **Excluded from cycle detection:** Cables entering a Delayed Pass node's `In` port are ignored as edges by both the engine's loop finder (`pass::loop_members`'s `delayed`) and the text-form validator (`graphValidate.ts`'s `findCycle`), so cycle members are never seeded with `#CIRC!`. A cycle closing through `Start` still counts as a loop.
- **Output selection:** The Delayed Pass node outputs `held`, or falls back to `Start` when `held` is `undefined` (before the first step and immediately after Reset).
- **Post-pass advancement:** After each application pass (`runGraphPass`, right after `engine.pass`), `advanceDelayedPasses` reads every Delayed Pass node's `In` source from the engine cache (triggering no recomputation), reads all sources before updating any node, updates each node's `held` value, and increments its `stepCount`. Whenever `held` changes (tested with `Object.is`), the node's downstream reach is invalidated so the next pass (targeted or full) computes from the new value, while the canvas displays the current step's results until then.
- **Transient state:** `held` and `stepCount` are runtime-only and never saved; reopening a document or pressing Reset returns the node to `Start`.
- **Inside composites:** Inside a Composite node, a Delayed Pass node breaks cycles the same way, but no composite run mode advances it yet, so it always outputs `Start`.

Tests:

- `nodes/delayedPass.test.ts` verifies that a cycle through a Delayed Pass node steps once per full or targeted pass without `#CIRC!`, that Reset returns to `Start`, and that the text-form validator reports no cycle.
- `pass.rs` (solenoid-graph) natively tests that the loop finder cuts edges entering `In`.
