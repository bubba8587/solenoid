---
aliases: ["Graph core"]
tags: [spec, computation]
---
<!-- [[C130]] rustCore, [[C23]] calcModes -->

# Spec: the graph core

Serves [[C130]] rustCore. The graph model, the dataflow engine, the input boundary around every node call, and the compute pass with its session state all run in Rust inside `crates/solenoid-graph`, built on [netcore-rs](https://github.com/bubba8587/netcore-rs) (a standalone Rust port of rete and rete-engine). Pass execution semantics are defined in [[compute-pass]]; this spec covers how the model and engine are hosted and bridged to TypeScript.

## The module

```mermaid
flowchart TB
    subgraph app["TypeScript app"]
        rf["React Flow view"]
        ge["GraphEditor handle"]
        de["DataflowEngine handle"]
    end
    obj["TypeScript node objects:<br>class, saved fields,<br>data() of a JS card"]
    subgraph wasm["one wasm module"]
        subgraph graph["solenoid-graph"]
            gcore["GraphCore: a netcore-rs NodeEditor<br>with its dataflow engine"]
            bnd["the input boundary"]
            pass["the pass and its session"]
        end
        subgraph core["solenoid-core"]
            fx["formulas and functions"]
            bodies["node bodies"]
        end
    end
    rf --> ge
    ge -->|"every edit"| gcore
    de -->|"fetch, pass"| pass
    pass --> gcore
    gcore --> bnd
    bnd -->|"a direct card"| bodies
    bnd -->|"a JS card"| obj
    bodies --> fx
```

- **Single WebAssembly module:** `crates/solenoid-graph` depends on `crates/solenoid-core` (which links `crates/solenoid-schedule`, [[schedule-and-gantt]]) and compiles as a single `cdylib` at `src/graph/engineWasm/`. Sharing one Wasm instance lets the engine invoke ported Rust nodes directly (§ Direct calls) and serve formula commands (`engine_invoke` and the rest) from the same memory space. A trap anywhere in the module drops the graph along with the instance, and the host recovers by rebuilding every live editor from its TypeScript handle (§ Traps).
- **Build pipeline:** `npm run build:wasm` compiles incrementally using the `release` profile (no LTO, parallel codegen, skipping `wasm-opt`) and stamps both crates and vendored dependencies in `source-stamp.txt`, keeping edit rebuilds fast with identical runtime behavior. Release builds run `npm run build:wasm:opt` (the `ship` profile followed by `wasm-opt`) because both the web app and the desktop app ship the committed Wasm module.
- **Dependency pinning:** `netcore-rs` is pinned by git revision in `crates/solenoid-graph/Cargo.toml`. Updating the pin requires four steps: change `rev`, run `cargo test --manifest-path crates/solenoid-graph/Cargo.toml`, rebuild the Wasm module, and run the test suite.
- **Required runtime:** Nothing computes without the Wasm module; there is no TypeScript fallback and no setting to disable it.
  - Application chrome renders immediately while `startCore()` (`coreReady.ts`) loads the module, whereas surfaces that construct graphs (the canvas, landing scenes, and the node showcase) wait until `useCoreReady()` reports that loading has finished.
  - Constructing an editor or engine before load completes is allowed because `GraphEditor.core()` initializes the underlying core lazily on first use; attempting an edit before load throws `"the wasm engine isn't loaded"`.
  - Tests load the module in `tests/setup/graphEngine.ts`. Node scripts read the bytes at `wasmUrl` and call `loadWasmEngineSync` (`scripts/run-graph.ts`, executed via `scripts/vite-run.mjs` like every script that imports application code).

Tests:

- `wasmStamp.test.ts` verifies that the committed Wasm module's stamp matches the sources it links.
- The entire vitest suite (including every seed graph) runs against the compiled Wasm module, and `netcore-rs`'s own suite validates parity against the pinned `rete-engine` oracle.

## The model

Code: `graphEditor.ts`, `graphModel.ts`, `model.rs`.

- **Core representation:** Each editor owns a `netcore-rs` `NodeEditor` wrapped inside `GraphCore` (`wasm.rs`, over `model.rs`'s `Graph`). The core stores the set of nodes in insertion order, each node's input and output port keys in JavaScript key order along with each port's declared socket type (its `name`, which for an `AdoptiveSocket` is its base rung rather than its adopted display type), and all cables between ports. Because the dataflow engine attaches directly to this same editor, no graph state is mirrored and every fetch reads port keys without crossing into JavaScript.
- **TypeScript handle:** `GraphEditor` exposes the same method names the application used on rete's editor (`addNode`, `removeNode`, `addConnection`, `removeConnection`, `clear`, `getNode`, `getNodes`, `getConnection`, `getConnections`, `addPipe`, `use`), plus `removePipe` and `reorderNodes` (which sets the full node stacking order atomically with no signal via `netcore-rs`'s `reorder_nodes`). Every mutation executes in the core, and the handle updates its cached lists only when core signals fire.
- **ID generation:** `getUID()` (`graphModel.ts`) delegates to `netcore-rs`'s `get_uid` (`uid()` in the graph module), generating 16 lowercase hexadecimal digits from 8 cryptographically secure random bytes batched from the platform. Constructing a node or cable before the Wasm module loads throws an error.
- **JavaScript object storage:** TypeScript retains each node's JavaScript object (its class, saved fields, and `data()` method for non-direct nodes) and each cable object. The core holds references to these objects beside the Rust nodes and cables, and the handle maintains ID-to-object maps; a direct node's displayed fields live on the Rust node (§ Direct calls).
  - `getNode` and `getConnection` look up entries directly in the handle's maps.
  - `getNodes()` and `getConnections()` return a fresh copy (matching rete's `slice()`) of a cached array rebuilt once per mutation in core insertion order, so iterating over nodes or cables never crosses into Wasm.
- **Node and port classes:** Every node class extends `GraphNode` (`graphModel.ts`, alongside `GraphSocket`, `GraphInput`, `GraphOutput`, and `GraphConnection`, replacing rete's classic preset).
  - While a node belongs to an editor, port mutations (`addInput`, `removeInput`, `addOutput`, `removeOutput`, `moveInputLast`, assigning a port's `socket`, and calling `MutableSocket`'s `setType`) propagate to the core.
  - The node notifies each owning editor via `PortListener.portsMoved`; the editor queues the node and sends its current ports in one batched `setPorts` call before the next core call or when the node's `data()` returns (allowing a node to modify its own sockets during computation).
  - `inputs` and `outputs` are read-only outside these methods so external code cannot mutate key sets behind the core's back.
  - `new GraphConnection(...)` throws if the source output or target input does not exist (matching rete); the editor itself does not duplicate that check.
- **Signals and pipes:** `addPipe(pipe)` appends a pipe to the editor's `netcore-rs` scope after all existing pipes, while the engine occupies the position where `use(engine)` was called.
  - **Events emitted:** The core invokes each pipe with a fresh `{ type, data }` object (where `data` is the node or cable's JavaScript object) for `nodecreate`, `nodecreated`, `noderemove`, `noderemoved`, `connectioncreate`, `connectioncreated`, `connectionremove`, `connectionremoved`, `clear`, `clearcancelled`, and `cleared`, in rete's order. `clear` removes every cable first and then every node, emitting one signal per removal.
  - **Cancellation and return values:** Pipes receive independent `{ type, data }` objects, so return values are not forwarded down the chain. Returning any non-nullish value continues the chain; returning `undefined` or `null` halts the chain and cancels a present-tense ("before") operation, causing the edit to return `false` (and a canceled `clear` to emit `clearcancelled`).
  - **Errors:** If a pipe throws, the chain stops immediately and the edit rejects with that error.
  - **Timing and ordering:** Pipes are synchronous. The handle's own pipe is always registered first, so `getNode(id)` finds the node inside a `nodecreated` pipe and does not find it inside a `nodecreate` pipe, matching rete.

```mermaid
flowchart LR
    edit["an edit<br>(addNode, removeConnection, ...)"] --> p1["the handle's own pipe"]
    p1 --> p2["the app's pipes,<br>in the order added"]
    p2 --> done["the change is made; its after-signal<br>(nodecreated, connectionremoved...)<br>runs the same chain"]
    p2 -.->|"returns nothing"| cancel["chain stops: on a before-signal<br>(nodecreate, connectionremove...)<br>the edit returns false"]
    p2 -.->|"throws"| rej["chain stops:<br>the edit rejects with it"]
```

- **Nested composite editors:** When a Composite node (or any node carrying an `internalEditor`) is added to an editor, the outer editor's core registers the inner core with `nest` (and removes it with `unnest` when the node leaves) so compute passes can retarget edits made inside nested composites (§ The graph walks and the pass).
- **Disposal and memory management:** The Rust core holds JavaScript references to every node, cable, pipe, and callback outside the JavaScript garbage collector's reach, so an undisposed core keeps its entire graph alive.
  - Calling `dispose` copies every core-held field back onto its node object (`release`, matching node removal) and frees both the editor's core and the cores of all nested composites.
  - Any subsequent call on a disposed handle builds a fresh core from the handle's state, matching post-trap recovery.
  - Removing a Composite node from its editor automatically disposes its internal editor's core.
  - Surfaces that construct standalone editors (the landing graph, scenes, and the node showcase) call `dispose` on unmount, and `removePipe` releases the pipe callback.
- **Synchronous completion:** `addNode` and the other mutation methods return promises to preserve rete's API, but the change and all of its signals finish synchronously before the call returns (whereas rete settled one or more microtasks later).
- **Error messages:** Rete's exact error messages are preserved: adding a duplicate ID fails with `"node has already been added"`, and removing a missing item fails with `"cannot find node"` or `"cannot find connection"`.

Tests:

- `graphEditor.test.ts` covers signal order (`clear` removing cables before nodes), `getNode` visibility in `nodecreated` vs. `nodecreate`, canceling pipes and canceled `clear`, throwing pipes, removed pipes, rete error messages, core port key order across every port mutation, and fresh array copies from list getters.
- `graphEditorDispose.test.ts` verifies under garbage collection that a dropped editor's graph is reclaimed only after `dispose`, that fields return to their nodes and a fresh core rebuilds on reuse, and that removing a Composite node disposes its internal core.
- `model.rs` (solenoid-graph) natively tests the same signals, cancellations, throws, removed pipes, error messages, and port ordering.

## The engine

Code: `dataflowEngine.ts`, `wasm.rs`.

- **Attachment:** `DataflowEngine` preserves `rete-engine`'s shape: a handle attached via `editor.use(engine)`, after which all calls execute on that editor's core. Nodes already present in the editor when `use` is called are registered immediately; calling an unattached engine fails with `"DataflowEngine isn't attached to NodeEditor"`.
- **Node invocation:** Nodes remain TypeScript objects, and the engine dispatches them according to whether they are ported to Rust.
  - Direct nodes run their Rust bodies directly inside the core (§ Direct calls).
  - All other nodes run their own `data(inputs)` method with the node bound as `this` through the input boundary (§ The input boundary); if `data()` returns a promise the engine awaits it, and otherwise treats the return value directly as the outputs map.
  - `new DataflowEngine({ raw: true })` invokes `data()` without the input boundary, preserving bare `rete-engine` behavior for engine unit tests.
  - Because input and output keys come directly from the core model (§ The model), a node that adds or removes sockets never needs to be re-registered.
- **Single-node execution:**
  - `compute(id, inputs)` runs one editor node through the input boundary like a fetch, without reading from or writing to the cache (used by Composite simulation rounds).
  - `computeNode(node, inputs, data?)` runs a standalone node object outside any editor through the input boundary using the ports on the object, returning synchronously if the computation does not await (used by unit tests via `tests/graph/boundaryKit.ts`).
- **Values by reference:** Each output value is stored in a single shared cell in the core (`value.rs`), so every downstream JavaScript consumer and every `fetch` result sees the exact same JavaScript object identity, and every direct Rust consumer sees the exact same core value. The outputs object returned by `fetch` is assembled per fetch in the node's key order, converting any values JavaScript has not yet seen; `fetchAll` passes `onNode` the same object it inserts into its result map.
- **Error handling:**
  - Through the input boundary, a synchronous throw or rejected promise from `data()` becomes the error guard's error value on every output key.
  - On a `raw` engine, a throw or rejection rejects the fetch with that exact value.
  - Clearing an in-flight fetch via `reset()` rejects it with a fresh `Cancelled` instance (`dataflowEngine.ts`), and a `Cancelled` propagated from an inner engine is recognized as cancellation (matching `rete-engine`'s `instanceof` check).
  - Internal engine failures preserve `rete-engine`'s plain `Error` messages (such as `"node is not initialized"`).
  - If a node omits a declared output key, the core fills that key with `#VALUE!` (`"The card gave no answer for …"`) so only that node fails, whereas `rete-engine` rejected the entire fetch (`Host::missing_output`).
  - When a Rust body mutates a field stored in its cached call header (such as a Slider clamping `value` or a Format Controller adopting a `unit`), the core marks the node so its call header is re-read on the next compute (`direct.rs` `show`).
- **Cache lifecycle:** The cache is internal and not directly exposed.
  - `seed(id, outputs)` installs a resolved output map for a node without running it (used for cycle seeding and Composite simulation state).
  - `forget(id)` removes a single node's cache entry, and `reset()` clears every entry.
  - Removing a node immediately removes and cancels its cache entry if a fetch is in flight (whereas `rete-engine` retained stale entries until the next full reset).
  - The first core created on a thread spawns `netcore-rs`'s `background()` task on the event loop so abandoned runs (such as siblings of an early-stopped pass) settle normally like promises instead of stalling until the next core call.
- **Differences from `rete-engine`:** Full differences are documented in `netcore-rs`'s `tree/specs/port.md`. The sole difference observable to a node is that a cable whose source returned no value for its output key contributes nothing to the target input's array, whereas `rete-engine` pushed `undefined`.

Tests:

- `dataflowEngine.test.ts` tests value identity by reference (one array per wired input), synchronous and asynchronous `data()` throws rejecting raw fetches, `Cancelled` rejections from mid-fetch resets and inner-engine propagation, seeded results bypassing execution, and registration of pre-existing nodes upon attachment.
- `model.rs` (solenoid-graph) verifies that the engine reads ports directly from the model, registers pre-existing nodes, isolates missing output keys to their own node, and evicts removed nodes from the cache immediately.

## The graph walks and the pass

Code: `pass.rs`, `wasm.rs`.

The engine performs graph traversals over its editor and executes compute passes; `graphCompute.ts` accesses these methods for any editor via `engineOf(editor)`:

| Call | Behavior |
|---|---|
| `loopMembers()` | Returns self-cabled nodes in cable order followed by every strongly connected component of size 2 or more, found with an iterative Tarjan walk. Cables targeting missing nodes are ignored, and cables entering a Delayed Pass node's `In` port are excluded as edges ([[compute-pass#Delayed Pass]]). |
| `downstreamClosure(id)` | Returns `id` and every node reachable from it over outgoing cables via breadth-first search, visiting each node once. |
| `invalidate(id, keepCaches)` | Given a node ID, clears cache entries for its downstream cone and returns that cone. Without an ID, calls `reset()` unless `keepCaches` is true, and returns `null`. |
| `fetchAll(onNode?, stopOnCancel)` | Fetches every node in editor insertion order, skipping nodes removed mid-pass. A canceled fetch records `null`, or immediately aborts the pass and returns `null` when `stopOnCancel` is true; any other rejection propagates. |
| `seedLoops(message?)` | Finds all loop members and seeds `#CIRC!` on every output key and on each node's cached fields ([[compute-pass]] § The model pass). |
| `computeAll(id?)` | Runs the headless model pass: `invalidate(id, false)`, `seedLoops()`, and `fetchAll()`. |
| `pass(changed?, renderOnly?, topology)` | Runs the application pass body ([[compute-pass]] § The pass body), following the six steps below. |
| `markNested(id)` | Marks every enclosing Composite node containing `id` as internally edited and returns the outermost Composite node's ID. |

The `pass` method executes six steps in order:

1. If `changed` belongs to a nested composite, the pass marks every composite along the nesting chain as edited and retargets `changed` to the outermost Composite node.
2. The pass runs `invalidate` according to whether the pass is full, targeted, or additive.
3. The pass reads the editor's cached loop set (reused only by a non-topology targeted pass; recomputed otherwise) and seeds `#CIRC!` on all loop members.
4. The pass runs `fetchAll` with `stopOnCancel` enabled.
5. Each node's outputs are recorded in the core (`landed(id, key)` reads a single landed output) and compared against the node's previously landed outputs.
6. The pass returns the list of nodes to re-render in editor order (`render_set`), or `null` if a reset canceled the pass.

Tests: `pass.rs` (solenoid-graph) tests the loop finder (self-loops, multi-node cycles, cycles broken by a Delayed Pass node, acyclic graphs, and a 50,000-node ring), breadth-first closure through cycles, `invalidate` clearing only the affected cone, `fetchAll` ordering and cancellation, and loop seeding returning seeded errors.

## The input boundary

Code: `boundary.rs`, `nodeBoundary.ts`.

The input boundary wraps every engine invocation of a node. Exact rules for each step live in [[compute-pass]] § The per-node wrappers, § The error guard, and § Arrival coercion.

- **Inbound pipeline:** The boundary runs the error guard, lazy Frame collection, the unit boundary, per-rung arrival coercion, and typed list literal injection before calling the node.
- **Outbound pipeline:** After the node returns, the boundary stamps per-column Frame format picks and applies error origin tagging.
- **Dual implementations with identical semantics:**
  - `boundary_core.rs` operates directly on Rust core values for direct nodes (§ Direct calls).
  - `boundary.rs` operates on JavaScript values for TypeScript nodes, walking them in place through `js_sys`. It queries every cell kind of an array in a single batched host call (`cellKinds`) so the walk touches only cells that need modification; retaining `cellKinds` avoids the ~25 ms overhead of crossing the Wasm boundary per cell on a 100,000-item list.
- **Host callbacks:** Application-specific operations come from `nodeBoundary.ts` via `setBoundaryHost`, which `dataflowEngine.ts` imports so every engine instance has the host installed automatically.

Tests:

- `coreBoundary.test.ts` pins the JavaScript boundary's outputs against frozen fixtures (`fixtures/core/boundary-*.json.gz`) covering every rung under full coercion, element-only coercion (`noWidenInputs`), and raw inputs (with units kept and stripped), typed list literals on unwired inputs, error origin tagging, and error conversion for throws, rejections, and empty returns.
- `boundary_core.rs` (solenoid-graph) validates the core-value boundary natively against the same frozen fixtures.

## The session

Code: `session.rs`, `passSession.ts`.

The session stores compute-pass state that persists across passes (one session per Wasm module, matching the single application pass). It holds:

- the calculation mode (`auto`, `manual`, or `sketch`);
- the dirty flag;
- the force-exact nesting depth;
- the recalculation generation counter;
- the rebuild scope depth and its bulk-topology-dirty flag;
- the single-flight flag and any coalesced rerun request queued while a pass is in flight.

Every state transition executes inside the core (`sessionEnter`, `sessionExit`, `sessionSetMode`, and related calls). `passSession.ts` caches the snapshot returned by each transition so `calcModeStore`, `getRecalcGen()`, and `isGraphRebuilding()` can read current state without crossing into Wasm. The browser's persisted calculation mode is handed to the session when the module loads.

Tests: `session.rs` (solenoid-graph) natively tests manual-mode gating (bypassed by force or an open rebuild scope), single-flight coalescing into one rerun, failed passes handing pending reruns to the next pass, depth counters clamping at zero, and rebuild scopes tracking topology changes.

## Traps

A trap anywhere in the Wasm module—whether in a formula, a Rust node body, or the graph core itself—terminates the instance. A Rust panic triggers the module's panic hook (`setPanicHandler`) first, whereas a non-panic trap such as a stack overflow surfaces as a `WebAssembly.RuntimeError` at the Wasm boundary. In either case, `engineWasm.ts` recovers through five steps:

```mermaid
flowchart TD
    t["a trap: a panic,<br>or a stack overflow"] --> c["the call that trapped throws CoreTrap"]
    c --> a["a formula or card returns #ERROR!;<br>waiting fetches reject, so the pass ends"]
    a --> m["a microtask later: the instance is dropped<br>and the module instantiated afresh"]
    m --> h["the load hooks run again: boundary host,<br>session snapshot, handle numbering"]
    h --> r["each live GraphEditor rebuilds its core:<br>pipes and engine, then nodes and cables,<br>pipes held silent"]
    r --> n["caches start empty: the next pass<br>recomputes everything"]
```

1. **Immediate error surfacing:** The call that trapped throws `CoreTrap`. Formulas and nodes return `#ERROR!` with the restart message, and every pending fetch and `fetchAll` rejects with `CoreTrap` so the pass terminates cleanly instead of hanging. Until the instance swap completes in step 2, every subsequent call throws `CoreTrap` instead of touching the dead instance, and any coalesced rerun is discarded.
2. **Instance replacement:** Once execution unwinds out of the Wasm module (one microtask later), the dead instance is dropped and the compiled module is re-instantiated via `__wbg_reset`.
3. **Load hooks:** Every hook registered with `whenWasmEngineLoads` re-runs, reinstalling the boundary host, restoring the session's last snapshot, and advancing handle numbering past the dead instance's IDs.
4. **Editor reconstruction:** Every live `GraphEditor` builds a new core from its handle's state—re-registering pipes and the engine in order, then re-adding nodes (with their current ports) and cables. Pipes are silenced during reconstruction so node install hooks and canvas syncs do not re-fire.
5. **Fresh caches:** All engine caches and per-node core state (§ Direct calls) start empty, so the next pass recomputes the entire graph.

State held solely inside the dead instance is lost permanently:

- Any Frame stored by the verb backend inside the dead instance is gone, so verbs operating on it return `#REF!` until the document reloads. Because a lazy Frame's JavaScript handle outlives the dead instance, its preview rejects with `#REF!`, which the error guard attaches to that node so nothing downstream reads an invalid handle.
- Closures and handles from the dead instance are isolated from the new one: `build-wasm.mjs` patches `wasm-bindgen`'s glue so closures from a dead instance (such as late-settling node promises) become no-ops, dead finalizers free nothing, and the object heap starts empty. The build fails if the generated glue changes unexpectedly.

Tests (triggered via `graphTrap()` and `engine_trap`):

- `graphTrap.test.ts` verifies that a panic in the graph core rejects the in-flight fetch and that the engine computes again on a fresh instance with its editor rebuilt.
- `coreTrap.test.ts` verifies that a trap surfaces cleanly to its caller, subsequent calls throw `CoreTrap` until the swap, 300 consecutive traps each recover, formula/call/column paths work afterward, and a lazy Frame left in a dead instance rejects its preview with `#REF!`.

## Performance

Each measurement below identifies the exact code path timed:

- **Graph core vs. `rete-engine`:** The former `perfScaling.test.ts` benchmark (removed alongside `rete-engine` and preserved in git history) compared full reset-and-fetch passes on 2× to 8× copies of the personal-finance seed (median of 30 runs in Node against `rete-engine` 2.1.0 on the same machine). Node `data()` work is included in both columns; `rete-engine`'s per-node overhead stayed flat while the Rust core's dropped:

| nodes | rete-engine ms | graph core ms |
| ---: | ---: | ---: |
| 308 | 18.5 | 13.4 |
| 616 | 38.2 | 23.5 |
| 1232 | 88.3 | 39.5 |

- **Moving the model into the core:** On the same scaling benchmark (loaded machine, two runs each), compute time remained steady (1,232 nodes: 101–106 ms before vs. 90–92 ms after) while graph construction time dropped by half (99–152 ms before vs. 47–76 ms after) because `getNodes()` and `getConnections()` return cached arrays without crossing into Wasm.
- **Moving the boundary, pass, and session into the core:** On the same scaling benchmark (two runs each), full compute time stayed flat (1,232 nodes: 95–102 ms before vs. 100 ms after).
  - For large objects, the Rust boundary outperformed the TypeScript wrappers (median of 20 single-node boundary calls in Node): a 100,000-item list on a `list` port took 1.3 ms (down from 4.9 ms), a 300 × 300 table on `table` took 1.5 ms (down from 2.5 ms), and a 100,000 × 5 Frame returned and tagged took 3.0 ms (down from 3.9 ms), while a scalar took ~0.05 ms vs. ~0.01 ms.
  - Reading cell kinds per element across the boundary initially cost 25 ms on the 100,000-item list; batching via `cellKinds` eliminated that regression.
  - Loading the personal-finance seed in the built app (Chromium, median of five loads) computed its first full pass in 472 ms and settled cards in 3.3 s (vs. 507 ms and 3.25 s before).
- **Direct Rust calls:** Measured in Node (median of 15–30 runs on a shared machine, before and after on the same run), direct calls deliver their largest gains on targeted value-edit passes that do not re-read cached call headers:
  - A chain of 1,000 Arithmetic nodes recomputed from its source dropped from 26 ms to 5.3 ms on a scalar and from 39 ms to 5.9 ms on a 10-item list.
  - A chain of 20 Arithmetic nodes over a 100,000-item list dropped from 1,231 ms to 162 ms because the list never crosses into JavaScript between nodes.
  - On 8× personal-finance (1,232 nodes), recomputing one input's cone through the app pass dropped from 3.8 ms to 2.1 ms.
  - On a full pass that clears every cache (which re-reads each direct node's call header), wall time stays comparable to the previous crossing (81 ms vs. 71 ms wall clock; 6.1 s vs. 6.3 s CPU across 60 passes; 81 ms vs. 69 ms on `perfScaling.test.ts`, which also converted every output for `fetchAll`). In Chromium (median of five personal-finance loads), the first full pass took 501 ms vs. 549 ms and cards settled in 1.52 s vs. 1.53 s with identical outputs.
- **Ongoing benchmark (`passBench.test.ts`):** Application-level performance is measured by `passBench.test.ts`, which executes full app passes (`engine.pass`, then `landed` for card display reads) over 800,000-item node chains and over the engine-speed-test seed's composite wired as a single chain. Calling a node's `data()` or `nodeOnCore` from JavaScript bypasses the direct-call path (§ Direct calls) and does not reflect real pass speed. Run `BENCH=1 npx vitest run tests/graph/passBench.test.ts` to print the timing table, set `BENCH_OUT=<file>` to write it to a file (since vitest suppresses stdout), and set `BENCH_ITEMS` to override the item count.

## Direct calls

The engine invokes ported Rust nodes directly inside Wasm with zero JavaScript mediation between consecutive direct nodes.

```mermaid
flowchart LR
    out["an output:<br>one shared cell"] --> who{"who reads it?"}
    who -->|"a direct card"| cv["its core form, a Cv,<br>made once"]
    who -->|"a JS card"| js["its JS form, an object,<br>made once"]
    cv --> bc["boundary_core.rs"] --> rb["the body in Rust"]
    js --> bj["boundary.rs"] --> jd["data() in JavaScript"]
    cv <-.->|"converted on first ask:<br>toCore, fromCore, fromCoreBin"| js
```

- **Eligible classes (`nodes::DIRECT`):**
  - Any node class whose `data()` delegates exclusively to its Rust body (`return nodeOnCore(this, inputs)`).
  - The classes in `nodes::OFF_CORE` (Display, Expect, Format Controller), whose `data()` also forwards JavaScript-only objects that the core cannot represent; when their pass-through input carries a LAMBDA or another non-wire object, the engine falls back to calling their JavaScript `data()`.
  - A node class may list fields mutated by its Rust body in `static coreWatch`; whenever the body changes a watched field, `coreWatched()` runs in TypeScript (handling Expression and Series socket retyping, Describe dashboard tiles, and Alert/Expect notifications, [[alert-node-alerts-hud]] § When it fires) identically for both `nodeOnCore` and direct calls.
  - All other nodes run in JavaScript as usual: pure TypeScript nodes (Note, Report, Composite, Conduit) and TypeScript shells around Rust bodies (such as upload or file-read nodes) that cross via `nodeOnCore`.
- **Output memoization (`nodes::KEEPS_ANSWER`):** Build Frame, Frame from Lists, Frame Input, Cube Input, and LAMBDA reuse their previous output objects whenever their call header and inputs match the previous run (`direct.rs` `same_inputs`).
  - Memoization ensures full passes preserve Frame identity (which the Frame backend uses to key uploads) and LAMBDA identity (which downstream consumers memoize on).
  - Only explicitly listed classes memoize because nodes that read the clock or draw random values cannot safely reuse prior outputs.
  - If a memoized node's body reads the clock (`Call::volatile`, such as a Frame Input or Cube Input expression or LAMBDA calling `TODAY` or `NOW`), its cached output holds only for the current recalculation generation (advanced by F9 and local midnight).
- **Shared value cells (`value.rs`):**
  - Each cable output lives in a shared cell storing the representation created by its producer: either a core value (`Cv`, with any matrix unit beside it) or a JavaScript object. When a consumer of the opposite kind first reads the cell, the opposite form is converted once and cached alongside the original so every subsequent consumer of that kind receives the same reference.
  - Direct nodes receive core values; JavaScript nodes receive JavaScript objects.
  - Conversions use the card wire (`nodeWire.ts`: `toCore`, `fromCore`, and `fromCoreBin`, which transfers large flat Frames and lists as typed buffers, [[node-bodies#The call]]): at most one host call per converted object, never per cell, and large objects convert at most once. Re-sending a JavaScript object that already exists in the core passes only its core ID.
  - When a node outputs one of its input values unmodified, the output reuses that exact shared cell.
  - Errors preserve their origin metadata across the wire ([[error-values#Producers and provenance]]).
- **Core-value boundary:** `boundary_core.rs` applies the full input boundary directly to core values and is validated natively against every frozen arrival and tagging fixture (`tests/boundary_core.rs`). Only application-specific operations cross back to the host, and only when needed (such as collecting a lazy Frame or looking up Frame ref format picks).
- **Per-node core state:**
  - **Call header (`coreHeader`):** The header stores the node's class, saved fields excluding canvas-only `VIEW_FIELDS` (`nodeInit.ts`—resizing, folding, or recoloring a card leaves the call header untouched, and no Rust body reads view fields), literal maps, sockets, outputs, adopted types, boundary keys, parsed typed list literals, cached-field presence flags, and Frame format picks.
  - **When the call header is refreshed:** The core reads the header from the JavaScript node on its first compute, and refreshes it only after the node is explicitly named as edited, its ports change, it is forgotten (`forget`, targeted `reset`, `invalidate`, or a pass naming it), or it runs through `compute`. A full cache clear does not re-read call headers: existing stamps stay valid. Because headers carry a stamp, a refresh that matches what the core already holds sends and parses nothing.
  - **Random draws (`nodes::Draws`):** Random draws are stored alongside the call header together with the recalculation generation they belong to (`session.rs`). Each call supplies the stored draws (`Call::draws`) if the generation matches, or starts empty otherwise, and saves whatever the body leaves behind ([[compute-pass]] § Volatile nodes and the recalc generation). Forgetting a node or clearing caches preserves its draws; advancing the recalculation generation, removing the node from the editor, or a Wasm trap clears them.
- **Explicit edit naming:** Any in-place edit to a node (a field, literal, or label) must name the node before triggering a pass.
  - `processGraph(id)` names `id` before the calculation-mode gate and single-flight check, ensuring edits held back in manual mode or coalesced into a rerun are still refreshed on the next F9 full pass.
  - An edit that requests a full pass calls `node.edited()` first, notifying every editor holding that node (`GraphEditor.named`, searching nested composite editors at any depth).
  - External state read by a call header also names the affected node when it changes: `AdoptiveSocket.setType` for adopted socket types and `frameFormatStore` (via `nodeEdited(id)`) for Frame format picks.
  - In tests, `auditNamedEdits` (`tests/setup/graphEngine.ts`) forces every full clear to re-read unnamed nodes' call headers and fails the test if any unnamed node's header changed silently.
  - Fields listed in a class's `static coreFields` are re-read on every call.
- **Component display fields (`cachedResult` and siblings):** Fields written by a Rust body for its React card live on the Rust node.
  - The first time a body writes a cached field, `GraphEditor.adopt` installs a property accessor on the JavaScript node object so the value converts to JavaScript lazily only when a component reads it; unread fields never cross the boundary ([[engineering#Performance]]).
  - Standard card readouts (`previewed`, `listPreview.ts`) of large lists, tables, or Frames (10,000 rows or more) fetch only the first 4 rows cached by the core (`shownPreview`); tables also slice to the first 4 columns, whereas Frames keep all columns. The preview carries metadata for the full row count (and column count for tables) so chips display exact counts, while popups, copy actions, inline lists, and full tables fetch the complete data on demand via `fullList`.
  - Frame verb cards already display a 100-row preview (`collectPreview`), while the Frame backend retains the full data.
  - All other reads convert the field in full. Writing a cached field from JavaScript writes through to the core, and removing a node from the editor restores all cached fields as plain JavaScript properties holding their current values.
- **Change detection and cable values:** The core retains each node's previously landed outputs and compares new outputs directly in Rust (primitives by value, objects by identity, matching JavaScript `!==`). `cableValueStore` reads individual outputs from the engine that ran the pass on demand via `landed`, converting them only when requested. Consequently, the compute pass executes zero per-node JavaScript callbacks.
- **Once-per-pass batching:** Boundary flags (perf probe and error sinks), the evaluation clock (`engineClock()` for `NOW`'s serial and timestamp), and error-sink reports are batched once per pass or fetch rather than per node.
- **Test recorder:** `FREEZE_NODES` disables direct calls via `setDirectCalls` (`tests/setup/graphEngine.ts`) so fixture recording observes every call through JavaScript `data()`.
- **Fields remaining on JavaScript objects:** `_resolvedAngleMode` (populated in TypeScript by `resolveTrigModes` walking Format Controller annotations before each pass) and Composite nodes' `markInternalEdit` remain on the TypeScript objects.

Tests:

- `directBodies.test.ts` verifies that `nodes::DIRECT` matches the exact set of classes delegating solely to `nodeOnCore` (or forwarding non-wire objects), that direct nodes compute inside an editor without calling JavaScript `data()`, that lone UTF-16 surrogates in labels convert to `U+FFFD`, and that a body mutates sockets through `coreWatch`.
- `namedEdits.test.ts` verifies that full clears preserve call headers while naming, forgetting, or targeting a node refreshes its header; that edits deferred in manual mode reach F9's full pass; that resizing, folding, or recoloring leaves headers untouched; that `auditNamedEdits` catches unnamed in-place edits; that a scan of `src/` confirms every post-edit full pass follows `edited()` (or documents an exception); and that a scan of Rust sources confirms no body reads a view field.
- `listPreview.test.ts` verifies that card readouts of large lists, tables, and Frames return truncated previews with full counts and expand cleanly on demand, while values below the threshold or outside card previews return whole.
- `cableValueStore.test.ts` verifies that the store reads each output from the last landed pass, forgets removed nodes, and notifies subscribers only on `bump()` ([[compute-pass]] § The pass body).

## Phase D: the graph's derived state

Derived graph state computed after an edit and before a pass—specifically the Type Settle and Format Controller reconciliation ([[type-propagation-on-in-place-socket-retype]]) along with their supporting tables—also runs in the Rust core ([[C130]] rustCore), ported using the [[rust-core]] routine (freeze TypeScript outputs, validate Rust parity, then delete the TypeScript copy).

```mermaid
flowchart LR
    d1["D1: the socket lattice<br>(lattice.rs)"] --> d5
    d2["D2: each node's settle facts<br>as data the core reads"] --> d5
    d3["D3: frame shapes: each card's<br>output shape from its config"] --> d5
    d4["D4: Conduit lane typing"] --> d5
    d5["D5: the Type Settle in Rust:<br>adoption and passthroughs<br>to a fixpoint"] --> d6
    d6["D6: the Format Controller<br>reconcile and the annotations"]
```

- **D1, the socket lattice (complete):** `lattice.rs` defines socket compatibility, adoptive socket resolution, and every type's rank and family. `sockets.ts` reads these tables via `latticeTables` and retains only visual metadata (colors and labels). Frozen in `fixtures/core/lattice.json.gz` (`coreLattice.test.ts`, `tests/lattice.rs`).
- **D2, settle facts (complete):** `settleFacts.ts` extracts each node's sockets (current type, declared base, and kind), declarative passthrough rules (active input and table projection), and Conduit lanes as plain data for the core, which already holds node order and cables.
- **D3, Frame shapes:**
  - Verb-derived Frame shapes run the core's verb on an empty Frame matching the input shape (complete: `frameShape.ts`, frozen in `fixtures/core/shapes.json.gz`, `coreShapes.test.ts`), and Type Settle consumes those shapes through settle facts.
  - Per-card Frame shapes come from the card's body, Frame function, or provider reader in the core (complete: `cardShapeOnCore`, `sampleShapeOnCore`, `providers.rs`, frozen in `fixtures/core/card-shapes.json.gz`).
  - Write to Obsidian and Write Tasks preview columns remain in TypeScript with the vault group (§ Phase E).
- **D4 and D5, Conduit lanes and Type Settle (complete):** `settle.rs` solves Conduit lane typing and Type Settle to a joint fixpoint (`GraphCore.settleTypes`) and returns every socket whose type changed. `settleWildcardTypes` applies those type updates and triggers view re-renders. Frozen across every seed graph in three configurations (`fixtures/core/settle.json.gz`, `coreSettle.test.ts`, `tests/settle.rs`).
- **D6, annotations and Format Controller reconciliation:**
  - The annotation walk is complete (`annotate.rs`, `GraphCore.annotate`, fed by `annotationFacts.ts`; [[unit-flow]] § The resolver), frozen across every seed graph in three configurations (`fixtures/core/annotations.json.gz`, `coreAnnotations.test.ts`, `tests/annotate.rs`).
  - Format Controller reconciliation is complete (`fc.rs`, `GraphCore.reconcileFcs`, fed by `fcFacts.ts`), computing each Format Controller's type and dictated source unit plus each Convert node's arrows. Frozen across every seed graph in three configurations and 300 seeded graphs of Format Controllers, Displays, and Converts (`fixtures/core/fc-reconcile.json.gz`, `coreFcReconcile.test.ts`, `tests/fc.rs`).
  - Writing resolved values into the annotation store remains in TypeScript.

React components and their rendering stay in TypeScript; computational graph logic lives in Rust.

## Phase E: everything else that computes

The table below catalogs the remaining non-component TypeScript modules in `src/graph/` by group (with approximate line counts). Additional modules move to Rust under the same freeze-and-port routine only when porting delivers a correctness improvement, eliminates a duplicate implementation, or solves a real speed bottleneck ([[E18]] portWhenWorthIt).

| Group | Modules | Lines |
|---|---|---|
| Graph model | Moved: text form (`text_form.rs`, frozen in `fixtures/core/text-form.json.gz`). Stays in TypeScript: `graphValidate` (reads node classes; its shared `canConnect` rule already reads the core's tables), `persistenceCore`, `copyPaste`, `persistence`, `compositeLogic`, `nodeInit`, `historyDigest` (drive the editor, view, and stores, or format labels). | ~2,800 |
| Layout (the LayoutFx) | Stays in TypeScript: `groupPushCore`, `groupPush`, `groupCollapse`, `groupLogic`, `standoffSolver`, `collapseSweep`, `selectionOps`, `canvasGeometry`, `nodeSize`, `tidyArrange` (around ELK). These have no core counterpart and operate directly on live view boxes; revisit only if profiling shows a bottleneck. | ~3,000 |
| Cable geometry | Stays in TypeScript: `cablePaths`, `cableShape`, `ribbonCable`, `drawnCables`, `drawnCablePath`. Pure drawing math with no core counterpart. | ~1,400 |
| Values and annotations | Moved: unit catalog, dimension labels, and Format Controller tagging (`fc_unit_to_unit`, `format_dim`, `tag_fc_unit`; consumed by `dimension.ts` and `unitBridge.ts`, frozen in `fixtures/core/unit-catalog.json.gz`, `dim-labels.json.gz`, `fc-tag.json.gz`) plus date style patterns via the core's formatter. Stays in TypeScript: value shape helpers and cheap render-time checks (`dimEqual`, `displayMagnitudeOf`), `frame` builders for app-constructed Frames whose text parsing already delegates to the core ([[C58]] tableInputRawText), `formatModel`, `numberSpec`. | ~1,800 |
| Catalog and search | Stays in TypeScript: `catalogSearch`, `fuzzy`, `nodeOps`, `catalogUtils`, which inspect node classes and the catalog registry. | ~900 |
| Colors and drawing math | Stays in TypeScript: `palette`, `colormaps` (color stops are rendered here; the core retains only palette names to validate picks), and `htmlCanvasRenderer` geometry. | ~2,000 |
| Vault and files | Stays in TypeScript: `vaultCube`, `frontmatterPatch`, `obsidianWrite`, `noteMarkdown`, `taskNotesApi` readers, and Write to Obsidian / Write Tasks preview columns. File access and YAML have no core counterpart. | ~2,800 |
| Node classes | Stays in TypeScript: `nodes/*.ts`, socket definitions, saved fields, op lists, and `frameShape` / `passthrough()` declarations. The core already consumes these declarations as facts (`settleFacts`, `annotationFacts`, `fcFacts`) and executes the node bodies, so moving the class definitions yields no benefit. | ~19,500 |

Conduit graph walks (`conduit.rs`) are also complete in Rust, resolving output value sources and cable runs across Conduits, frozen over 300 seeded graphs (`fixtures/core/conduit-walks.json.gz`, `coreConduitWalks.test.ts`, `tests/conduit.rs`).
