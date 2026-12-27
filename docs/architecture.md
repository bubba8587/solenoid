# Solenoid — Architecture & File Map

Living document, kept at **module granularity** (one line per concern, not one
line per node file — there are ~300 of those and the registry is the real
index). Update when a new module or concern lands, in the same commit.

Mechanics and gotchas live in the specs under `tree/specs/` (indexed by `docs/subsystem-invariants.md`); rules and rulings in the
decision tree (`tree/decisions/`, see `docs/dte.md`); the running log in `docs/dev-notes.md`.
This file is the map.

---

## Top-level layout

```mermaid
mindmap
  root(("the repo"))
    the app
      ["src/: the React frontend"]
      ["crates/: the Rust core,<br>graph and Parquet reader"]
      ["src-tauri/: the desktop shell"]
      ["packages/: in-repo workspaces"]
    ["obsidian-plugin/"]
    proof
      ["tests/: mirrors src/"]
      ["fixtures/: frozen answers,<br>the verb corpus"]
    ["docs and tooling"]
      ["docs/"]
      ["scripts/"]
      [".claude/, .github/workflows/"]
    ["assets: public/, assets/"]
    ["root config: package.json,<br>vite, vitest, index.html"]
```

| Path | What |
|---|---|
| `docs/` | Planning, design, decisions, this map |
| `src/` | React + TypeScript frontend (the canvas + UI) |
| `tests/` | ALL vitest suites, mirroring src/ (tests/graph/foo.test.ts tests src/graph/foo.ts; "(+`.test.ts`)" below means its suite lives at the mirrored path) |
| `src-tauri/` | Tauri (Rust) shell: window, fs/dialog plugins, the Parquet read |
| `crates/` | solenoid-core, the Rust core (formulas, functions, verbs, card bodies; wasm in the app, native in tests; ../tree/specs/computation/rust-core.md), solenoid-schedule (the scheduling engine and the plan-file readers, MIT and publishable on its own), solenoid-graph (the model, the engine and the pass on netcore-rs; it links solenoid-core into the one wasm module) and solenoid-parquet (the desktop's Parquet reader, on the parquet and arrow crates); vendor/ holds the patched interim |
| `public/` | Static assets served by Vite |
| `assets/` | loose design sources and test inputs (logo, cube glyph, CSVs); video/ holds the kept cut of the demo video and its poster (scripts/demo-video/) |
| `fixtures/` | frame-verbs/ — the verb corpus, run in wasm and natively; core/ — the core's frozen answers (replayed natively by solenoid-core's tests/conformance.rs and tests/nodes.rs, in wasm by coreConformance, a sample, and coreNodes); schedule/ — MSPDI goldens + divergences.json for the scheduling engine |
| `packages/` | In-repo MIT workspaces resolved by alias (tsconfig paths, vite, vitest): gantt-layout, gantt-react (packages/README.md) |
| `obsidian-plugin/` | Solenoid Properties, the Obsidian plugin ([[obsidian-plugin]]): the real chips + popups behind the shims in src/shims/, in Shadow DOM. `npm run plugin:build` writes it into obsidian-plugin/dist/ (ignored; the demo vault installs the plugin from the community store); src/yamlValue.ts is the pure YAML ⇄ value mapping; src/knapNote.ts renders a `knap: true` note's body, src/knapBody.ts draws it in Reading view, src/knapLive.ts in Live Preview ([[obsidian-plugin#Knap notes]]) |
| `scripts/` | new-node.mjs (scaffold), setting-choices.mjs (every card setting's fixed choices, read off the TypeScript types into src/graph/settingChoices.json for the validator and the AI grounding), build-wasm.mjs (`npm run build:wasm`: the app's wasm module into src/graph/engineWasm/; `--plugin`: the Obsidian plugin's, into the ignored src/graph/engineWasmPlugin/) + wasm-stamp.mjs (the Rust sources' hash beside it, so a Rust change without a rebuild fails `wasmStamp.test.ts`), freeze-nodes.mjs (folds a `FREEZE_NODES=1` run's card calls into fixtures/core/nodes/) + node-cases.mjs (the frozen form and case key it shares) + answer-tests.mjs (deletes the tests those fixtures now hold) + fix-unused.mjs (what a cut leaves unused), gen-convert-units.mjs (the core's generated unit tables), rust-licenses.mjs (public/third-party-licenses-rust.txt through cargo-about; rerun after a Rust dependency change, CI checks it), dev-up.mjs (the dev server, started and stopped by PID), vite-run.mjs (runs a script that imports the app through Vite's loader), prerender-site.mjs + site-shots.mjs (the site's crawler snapshots and pictures; `--site` redraws only the plain canvas shots) + site-shots/cubes-panels.mjs and site-shots/optimize-maps.mjs (the landing page's composited Cubes and Optimization tiles, which `--site` never overwrites) + card-stills.mjs (one card cut out on a transparent background, both themes, for the pack posters; or a popup the card opens, cropped to its best part, as Chemistry's periodic table) + pack-posters.mjs (a chart a pack's own cards draw, from a graph in scripts/site-shots/posters/, its figure shot for the poster), export-plugin-source.mjs (the plugin's source for its own repository), socket-box-probe.mjs + socket-drag-probe.mjs + tidy-drift-probe.mjs (live-page probes on the dev server: socketBox12's rendering half, a cable starts from either socket end, Tidy is a fixed point + the confirm's Enter stays modal), run-graph.ts (`--vault / --tasknotes / --run`, the headless seam; `run-graph-vault.test.ts`) (headless runner; takes JSON, shot-graph's short form or the text form, gated on graphValidate; `--set name=value` types into an input card, `--out name` prints only that card, `--formula` runs one formula; it prints plain JSON, dates as ISO text and a table as its rows, `--raw` the engine's values) + run-graph.vite.config.ts (`npm run build:cli`: the runner as one Node file beside the wasm in dist-cli/) + cli-smoke.mjs (runs that bundle alone from an empty folder after each build), validate-graph.ts (strict-reader CLI; `--json` prints a text-form graph as the JSON save, laid out), ai-grounding.ts (model-facing spec CLI; `--guide` the format alone, `--list` every card on a line, `--card <words>` those cards' entries), cli.ts (the `solenoid` command over those three: `guide`, `cards`, `validate`, `run`; what `npm run build:cli` bundles as dist-cli/solenoid.mjs), entry.ts (whether a script was the one launched), ai-prompt.ts (the palette's AI loop from a terminal, real key), socket-inventory.ts (regenerates socket-reference counts), copy-inventory.ts (shipped-string extract/apply), tune-seeds.mjs, parity.ts, release-build.mjs, browser.mjs (the one browser-path resolver the puppeteer scripts share), shot-graph.mjs (a graph JSON, short form or saved, loaded into the dev app and screenshotted, canvas or a frame popup, or `--shot <css>` one element; examples in shot-graphs/; the shot-graph skill), drag-probe.mjs (counts the components a 30-step card drag renders; Drag performance), zoom-perf-probe.mjs (pan and wheel cost per zoom from a Chrome trace, layers mid-pan), debug-icon.mjs (the bug-badged icon debug builds wear), install-linux-launchers.mjs (pinnable .desktop launchers for the local release + debug apps), demo-video/ (the demo video: scripted scenes filmed in Chromium and a real Obsidian, cut with ffmpeg; the demo-video skill runs it), motion/ (motion graphics: cards read off the live app as geometry, rebuilt and animated in three.js, the rest frame held against the app; the motion skill) |
| `.claude/` | Claude Code project config: skills/ (add-node, demo-video, motion, shot-graph), commands/, settings.json |
| `.github/workflows/` | CI: test.yml (tsrs+vitest), engine-test.yml (cargo test, on engine or corpus changes), desktop-build.yml (solenoid.exe + the Linux .deb, built once per merge to main; a `v*` tag publishes that build; Run workflow with `preview` ticked publishes any branch's head as the next `v<NEXT_RELEASE>-preview.<n>` pre-release), rust-supply-chain.yml (cargo-deny over every Rust crate against `deny.toml`, the Rust license inventory, the desktop shell's fmt + clippy + tests; weekly too), plugin-build.yml (Solenoid Properties built by hand as a run artifact) |
| `package.json` | JS deps + scripts (dev, build, test, tauri) |
| `rust-toolchain.toml`, `.cargo/config.toml` | The Rust every branch builds with (1.100.0), and Cargo's cooldown: a crate version is taken only once it has been public for 7 days, when a lockfile is resolved; the file names the override |
| `vite.config.ts` | Vite config (keepNames: constructor.name is load-bearing) |
| `vitest.config.ts` | Test runner config |
| `index.html` | HTML entry point |

## Stack

- **View layer**: React Flow (`@xyflow/react`) — the ONE renderer. Cards, cables,
  minimap, viewport all render in the app's single React tree.
- **Model/compute spine**: the graph core (`crates/solenoid-graph`, Rust on netcore-rs, linked
  with the formula core into one wasm module, [[C130]] rustCore): a netcore-rs editor holding the nodes, their ports
  and the cables, behind `GraphEditor` (`graphEditor.ts`), and the DataflowEngine
  (pull-based recompute, `dataflowEngine.ts`) on that same editor. `elkjs` is called
  directly for Tidy.
- **UI**: React + Vite, desktop shell via Tauri. KaTeX (formula popup), marked (help panel).
- Cross-surface state stays in module-level singleton stores (`storeKit.ts`
  pattern) read via `useSyncExternalStore` — they predate the single tree and
  remain the app-state convention.

---

## Frontend (`src/`)

```mermaid
mindmap
  root(("src/"))
    ["main.tsx: the entry"]
    ["App.tsx: canvas and overlays"]
    ["styles: App.css, mobile.css,<br>desktopFrame.css"]
    ["logo/"]
    ["graph/: everything graph-related"]
```

| Path | What |
|---|---|
| `main.tsx` | Entry — init theme/packs/flow stores, mount &lt;App /> |
| `App.tsx` | Top-level: canvas + overlays (popups, dialogs, settings) |
| `App.css` | Theme token layer (dark/light ramps; socket colors are BUILT by palette.ts/themeVars.ts and written by appTheme.ts, not defined here. The NEUTRAL ramp IS defined here, but a palette may replace it — appTheme writes or CLEARS every chrome var per apply, see paletteAllOrNone) |
| `mobile.css` | @media (pointer: coarse) overrides (desktop layout is truth) |
| `desktopFrame.css` | Tauri window chrome |
| `devCopyEdit.ts` | DEV-only copy-edit freeze (Ctrl+Alt+E): a click edits a string's source through Vite's `/__copy-edit` (`vite.config.ts`) |
| `logo/` | Brand assets |
| `graph/` | Everything graph-related (flat; grouped below by concern) |

### Engine / core (`src/graph/`)

| Module | Role |
|---|---|
| `process.ts` | The app's recompute ONLY: the MAIN `_editor/_engine/_view` refs, the graph-rebuild guard, `processGraph()` (the engine's `pass` + targeted re-render, cable values, perf, the compute overlay), `requestRecalc`, `bulkSettle`; the entry order's state and decisions are the graph core's session (`passSession.ts`). **STAYS MAIN-ONLY** (persistence/serialize read it) |
| `passSession.ts` | The compute pass's state in the graph core (`session.rs`: calc mode, dirty flag, force-exact depth, recalc generation, rebuild depth, single flight and its rerun) and the snapshot each transition answers (`../tree/specs/computation/graph-core.md` § The session) |
| `graphCompute.ts` | THE model-level pass, one definition for every caller (`../tree/specs/computation/compute-pass.md` § The targeted pass equals the full pass): `loopMembers` and `downstreamClosure` (the engine's, through `engineOf`), `computeAll`; the engine runs `invalidate`, `seedLoops` (`#CIRC!` seeding + value boxes) and `fetchAll`. `computeAll` serves `scripts/run-graph.ts` and the tests; `processGraph` runs the same walks through the engine's `pass`, and a composite's internal engine pulls only its output markers |
| `canvasCommands.ts` | The chrome → surface command slots (select/unselect, Tidy/Cleanup, delete, dock reposition, clear history) the mounted FlowSurface registers and the drill-in swaps (`swapSelectionSlots`/`swapArrangeSlots`) |
| `graphSignals.ts`, `ctorProvider.ts` | The tiny version/flag stores cards subscribe to (connection version, cable-drag, conduit angle); the ctor-registry provider copyPaste reads (a cycle-breaker) |
| `activeGraph.ts` (+`.test.ts`) | The canvas-substitution SEAM: `setActiveGraph(ctx\|null)` registers a substituting surface (composite drill-in), `getActive*`/`getOwningEditor` resolve override-else-main. Chrome/actions read these so a drill-in is first-class; `getEditor()`/persistence stay MAIN (locked by the test). Register on mount / clear on unmount; nested surfaces REPLACE (breadcrumb stack lives in compositeEditorStore). Also an OWNERSHIP-only registry (`registerOwnedGraph`, distinct from the action-target override) so locked landing scene canvases resolve their OWN nodes for render-time cross-node resolvers (output-socket type → date/unit rendering); scenes are never the action target |
| `viewPresets.ts` | The pure zoom module both surfaces share: `MIN_ZOOM`/`MAX_ZOOM`, `clampZoom`, `wheelZoomDelta` (the proportional wheel curve — px slope, step cap, line/page normalization) |
| `view.ts` | THE canvas-view seam, `View`: what model-side code may ask of the view — `position(id)`/`nodeElement(id)`/`connectionElement(id)`/`hasNode(id)` (position reads `node.position`, the model's one source of truth; elements resolve to the live RF DOM per call), `container`/`viewport`, the camera (`transform`, `zoom`, `pan`), `moveNode`, `rerenderNode`/`rerenderCables`, `onRender`, `measured`; `flow/flowView.ts` is the one implementation |
| `zoomAt.ts` | Frame a node set over a `Pick` of the `View` seam (`ZoomView`): RF's `getNodesBounds` + `getViewportForBounds` (padding 0.1, never zooms IN past 1), zoom floored to the snap step |
| `graphEditor.ts` | `GraphEditor`, the handle over the graph core's editor: edits, the node and cable lists, pipes, the module's load and trap recovery (`../tree/specs/computation/graph-core.md` § The model) |
| `graphModel.ts` | `GraphNode`, `GraphSocket`, `GraphInput`, `GraphOutput`, `GraphConnection`: what node classes are built from; port changes reach the core |
| `dataflowEngine.ts` | The `DataflowEngine` handle: fetch, reset, seed and the graph walks, on the editor's core |
| `schemes.ts` | The node and cable types an editor holds (`SolenoidNode`, `SolenoidConnection`) |
| `nodeClasses.ts` | The barrel re-exporting every node class |
| `nodeRegistry.ts` | `NODE_COMPONENTS`: `[Ctor, Component]` rows — the one place a node binds its React component |
| `engineWasm.ts` (+`engineWasm/`, `coreReady.ts`) | The one wasm module (the graph core and the formula core it links): its load, `wasmInvokeSync`, and a trap's fresh instance (`../tree/specs/computation/graph-core.md` § Traps); `coreReady.ts` is the ready flag and its listeners |
| `nodeOnCore.ts`, `nodeWire.ts`, `heldValues.ts`, `coreValues.ts` | A card's body on the core: its call (`coreHeader`, `coreInit`) and `nodeOnCore`; the card wire (`toCore`, `fromCore`), a big value crossing it once (`heldValues.ts`); values across to the formula core and back (`../tree/specs/computation/node-bodies.md`) |
| `nodeBoundary.ts` | What the graph core's input boundary (`crates/solenoid-graph/src/boundary.rs`: the error guard and arrival coercion every `data()` call runs through) asks the app for: lazy frame collects, frame and cube construction, unit display magnitudes, list literals, format stamps, names, the error sinks, the perf probe, each array's cell kinds. Mechanics: `../tree/specs/computation/compute-pass.md` § The per-node wrappers |
| `volatileDates.ts` | The midnight rollover: a document holding a day-reading value (TODAY, NOW, the Today, Holidays and World Clock cards, a relative Date Input) recalculates at local midnight ([[C23]] calcModes) |
| `presentSocketStore.ts` | The sockets each card shows right now, wired or not, so layout sees a card as drawn |
| `listLiterals.ts` | The typed list literals: `TYPEABLE_LIST`, how a list input's text splits (`listLiteralItems`, `listLiteralText`) and reads (`parseListLiteral`) |
| `planImport.ts` (+`planTypes.ts`) | A Project XML / GanttProject / XER file or a grammar CSV → the plan cube (Local File's `plan` socket), through the core's readers (`crates/solenoid-core/src/plan_files.rs` over `crates/solenoid-schedule`); `planTypes.ts` holds the plan JSON's shapes. The Schedule, Gantt and Earned Value bodies are `crates/solenoid-core/src/nodes/sched.rs` over the same crate; the Gantt payload's contract is `packages/gantt-layout/src/payload.ts` |
| `persistence.ts` (+`persistenceCore.ts`) | JSON save/load (format v2), localStorage autosave, export/import; ctor lookup derived from the catalog; `rebuildGraph` one-commit rebuild behind the load curtain. The rebuild tail docks every FC, then `reconcileFcTypes` (which settles the wildcards before typing the FCs, `fcDockReload.test.ts`). `persistenceCore` holds the pure validate/version helpers (`validateSavedGraph`, `CURRENT_SAVE_VERSION`) |
| `loadReveal.ts`, `components/LoadOverlay.tsx` | The load-curtain store (idle/building + progress) + the build-phase progress overlay |
| `copyPaste.ts` (+`clipboard.ts`) | Ctrl+C/V with topology, id remap (`copySelected`/`pasteClipboard`); `clipboard.ts` is the execCommand-fallback text copy |
| `nodeInit.ts`, `savedNodeBody.ts` | What a save holds of a card: `extractInit` over `INIT_FIELD_ORDER`, and `callInit`, the same less the `VIEW_FIELDS` only the canvas reads (a card's call, `../tree/specs/computation/graph-core.md` § Direct calls); `savedNodeBody.ts` is one node's saved body |
| `nodeCtorRegistry.ts` | The ctor lookup, DERIVED from the catalog (calls every `FLAT_CATALOG` factory, keys by `ctor.name`) — what persistence resolves types through |
| `documentStore.ts` (+`documentStoreCore.ts`) | Multi-document library: the documents, their folders (a path per document plus the folders listed in the index, `../tree/specs/documents/workspace-tree.md`) and the current one; per-doc autosave as ONE two-slot pair per doc id (`solenoid.docs.doc.<id>.a/.b`) plus a light two-slot index, object-identity change-detection so an unchanged doc costs zero serialization (`documentStorePersist.test.ts`); `documentStoreCore` holds the pure validate/transform helpers |
| `textForm.ts` | The addressable model's text projection: `SavedGraph ↔ text` (one node per line, topological + alphabetical-tie order, name-addressed connections), written and read on the core (`text_form.rs`) from the names and field order the app gives; `serializeGraph`'s JSON is generated by round-tripping through it, not hand-maintained; robustness fuzzed in `textFormFuzz.test.ts` (clean rejection or round-trip closure, never a hang) |
| `graphValidate.ts` | The STRICT validating reader (B13 aiInScope pre-apply gate): every silently-repaired load condition is a repair-grade, line-anchored issue; op values checked against `opVocab.ts`; recurses into composite internals; cycles are warnings. False-positive guards: the seeds + whole-catalog sweeps in its test |
| `opVocab.ts` | Per-class `op=` vocabulary (NODE_OPS + catalog leaves + hiddenOps + the dropdown-only aggregate families); shared by the validator and the grounding spec |
| `aiGrounding.ts` | The model-facing authoring spec, GENERATED from the catalog + live classes (grammar, socket lattice, per-class init/inline/ops); cached per session as the AI system prompt |
| `draftFlush.ts` | Commits every open draft before a document switch, a file save or the page closing ([[B19]] spreadsheetHabits) |
| `externalLinks.ts`, `csvSafety.ts`, `svgSanitize.ts`, `cssFetch.ts` | The untrusted-content seams ([[engineering#Untrusted content]]): where a link may open, a CSV cell a spreadsheet would run as a formula, SVG scrubbed of script, CSS and SVG attributes that would fetch |
| `aiService.ts` (+`aiKey.ts`, `apiKeyStore.ts`, `aiDemo.ts`, `aiReveal.ts`) | The AI palette's loop: prompt + current text form → `claude-opus-5` (SDK, browser opt-in, user's key) → prose answer or fenced full rewrite, validator-gated with repair rounds; canonicalized for the diff; `aiDemo.ts` fakes the transport for the keyless demo, `aiReveal.ts` animates AI-added nodes, `apiKeyStore.ts` holds the device-local keys |
| `textDiff.ts` | Pure LCS line diff for the AI apply-approval view |
| `nodeNameStore.ts`, `nodeNaming.ts`, `nodeNames.ts` | The addressable model's other half: every node's stable, user-editable, unique `name` (separate from the regenerated-on-load `id`); `nodeNames.ts` derives live display names + endpoints for the connection dialog |
| `docMetaStore.ts` | Per-document metadata (F-2): author + tags → `SavedGraph.meta`, sidecar-carried; the Document Properties modal open flag (`docPropertiesPanel`). Title stays the documentStore name |
| `seeds.ts` + `seedGraphs/*.json` (+`seedTune.ts`) | Example graphs in Export format, globbed into a registry; `seedTune.ts` is the console-only live group-fit tuner `scripts/tune-seeds.mjs` drives |
| `flow/flowModel.ts` (+`.test.ts`, `flowModelEdit.test.ts`) | The headless graph model builder (real GraphEditor + DataflowEngine + coercion + guards, no view), its edit verbs (`connect`/`moveNode` under the lattice; `buildModel` loads a saved graph for the tests) + the RF projections `toFlowNodes`/`toFlowEdges` (plain RF-shaped objects, no @xyflow import — node-vitest-testable): a group member projects as an RF child (`parentId`, position relative to the group, parents first), `toFlowPosition`/`fromFlowPosition` convert at the boundary, `nodeZIndex` (groups −2 < conduits −1 < nodes 0) |
| `flow/FlowSurface.tsx` | THE surface, shared by the main canvas and the drill-in: the RF element + identity-preserving `syncTopology`, handler binding, gesture installers, lasso, the socket/cable/node context menus, canvas keyboard, add menu (quick-wire), FC docking on drop, standoff tow (RF tows group members itself), RF-driven Delete (`onBeforeDelete`), selection mirror (`mirrorSelection`), right-click routing (`onNode/Edge/PaneContextMenu`), snapToGrid, isolate, touch select, RF `<MiniMap>`, `StandoffLayer` (hosts opting in), `HtmlCanvasLayer`, `CableInspector`. Takes a `SurfaceStack` + `SurfaceHooks` |
| `flow/CanvasBacking.tsx`, `flow/panLayer.ts` (+test) | The canvas color and dot grid as an opaque backing in graph coordinates, and the pan layer that moves the viewport as one composited bitmap during a press pan (`tree/specs/canvas/react-flow-surface-contract.md` § The dot grid, § Drag performance) |
| `flow/FlowCanvas.tsx` | The main host: app-lifetime stack (editor + engine + flowView + rebuild-aware topology pipe), the canvasCommands slot registrations, cable-change pipe, document restore, autosave + snapshot history hooks, and the app chrome rendered BESIDE the surface (palette, toasts, dialogs, legend, load/compute overlays) so it stays visible under a drill-in |
| `flow/flowView.ts` | `makeFlowView` — the ONE `View` implementation: the seam's verbs become RF state via late-bound callbacks; `position(id)` reads/writes `node.position` on the editor's nodes, `nodeElement`/`connectionElement` resolve the live RF DOM per call; the surface writes back camera/pointer/measured sizes through the `FlowView` half |
| `flow/SolNodeAdapter.tsx` + `flow/SolFlowNode.tsx` | The RF node type: adapts a node instance to the registered card component (version-bumped re-renders, ErrorBoundary per card) |
| `flow/FlowCableEdge.tsx` | The cable renderer (RF edge type; paths from `cablePaths.ts`, visible strokes as `<BaseEdge>`s styled inline, ribbons, run selection, hit path `.solenoid-cable-hit`) |
| `flow/FlowConnectionLine.tsx` | The cable being DRAGGED from a socket (RF `connectionLineComponent`): same router + type color as a live cable |
| `flow/FlowSocketHandle.tsx` | The handle each socket renders through (measurement + cable anchoring): RF's handle markup and `XYHandle` connection start without RF's `<Handle>`, so no socket subscribes to the RF store; lights the socket a dragged cable would land on (`litTargetStore`, published by `FlowConnectionLine.tsx` so sockets never watch the RF store) |
| `flow/FlowResizeGrip.tsx` | The corner resize grip: RF's `NodeResizeControl` markup on `XYResizer`, with no store subscription, wearing the app's grip mark; the model keeps the size (FlowSurface drops the resizer's own dimension changes) |
| `flowSurface.ts` | The injection seam: node components ask for the RF `Handle` (`useFlowSocket`) and the resize grip (`useFlowResizeGrip`); the flow chunk injects both so shared component code never imports @xyflow/react |
| `flow/flowPinch.ts`, `flow/flowTouchPan.ts`, `flow/flowWheel.ts` | The gesture installers both surfaces wire (see `tree/specs/canvas/pointer-gestures.md`) |
| `flow/flowHistory.ts` + `flow/flowHistoryDigest.ts` (+tests) | Snapshot undo — THE undo: debounced full-graph snapshots + `describeGraphDelta` labels |
| `flow/drillStack.ts` | The per-composite drill stack that outlives the drill-in: its flow view, topology pipe, open gate and snapshot history |
| `flow/FlowCompositeOverlay.tsx` | The drill-in host: a `FlowSurface` over the composite internal editor plus the breadcrumb strip, port promotion and run controls; registers the active graph and swaps the select / arrange slots while open (see `tree/specs/canvas/composite-drill-in-mount-lifecycle.md`) |
| `flow/StaticFlowStage.tsx` | Non-interactive RF stage (landing demo, node showcase): `makeStaticStack` + controlled viewport |
| `flow/preview.ts` | Generic-card value previews |
| `canvasKeyboard.ts` | `installCanvasKeyboard(deps)` — the whole keyboard map (single-key graph actions, Ctrl chords, F9, arrows/nudge, rotate, Tab chrome toggle) + its helpers (resolveGroupTargets, rotateSelection, nudgeSelection) |
| `modalGuard.ts` | `modalOwnsKeyboard()` — the one gate every canvas-level key handler (canvasKeyboard, the surface's Escape, RF's delete hook) asks first: an `aria-modal` dialog / pop-up overlay in the DOM, or an open palette / reference / settings / shortcuts, and the canvas shortcuts stand down (F9 excepted) |
| `canvasLasso.ts` | `installLassoSelection(deps)` — shift-drag / touch-select lasso: winding-direction touch vs enclose modes, cached node rects, frame-coalesced live apply, release-time cable path sampling |
| `canvasContextMenu.ts` | Right-click TARGET resolvers behind RF's node/edge/pane handlers: socket (with near-miss radius), cable (ribbon/selection expansion), node body (pin/standoff offers) |
| `canvasActions.ts` | The graph actions those menus/keys invoke: `deleteSelection` (ghost-splicing bulk delete), `insertConduitForCables` (lane-bundled Conduit splice), `linkStandoffBetween`, `deleteCables`, `attachFormatController` |
| `canvasGeometry.ts` | Screen ↔ canvas coordinate helpers (`getSocketScreenCenter`, `screenToCanvas`) shared by FC docking + quick-wire placement |
| `fcDocking.ts` | FC docking: `findDockTarget` (canvas-unit snap), `computeDockedCanvasPos`/`dockedRenderedDims`, and the inline splice/unsplice (`insertFcInline`/`removeFcInline`) |
| `tidyArrange.ts` | Tidy + Cleanup: `makeEnsureElk` (lazy elkjs), `elkTidyLayout` (the direct ELK call — symmetric FIXED_POS ports, port-id edges), `makeArrangeFn` (the group/standoff/docked-FC-aware layout — see `tree/specs/canvas/auto-arrange-tidy.md`), `makeCleanupFn` |
| `storeKit.ts` | The module-singleton store kit (`createNotifier` / `createToggleStore` / `createValueStore`) every app-wide store builds on (see Conventions) |
| `pointerGesture.ts` | THE two-finger gesture definition: window-capture contact census, `isPinching()` (≥2 fingers) — what the pinch-priority rule stands on |
| `historyDigest.ts` | Human-readable session-history text (`digestLabeled` over flowHistory's labeled records) |
| `modelFuzz.ts` | Model fuzzing: valid-shaped inputs per typed leaf source, driven through targeted recompute; findings land in the Problems panel (origin "fuzz") |
| `imageAssets.ts` | Desktop image persistence: a node's session `dataUrl` becomes a plain file in `images/` beside the doc (`assetPath`), so saves never carry base64 |
| `fileSession.ts` | Disk save/open: native dialogs on desktop, download / file-input on web; a path-bound doc saves through documentStore |
| `saveTimeStore.ts` | The save-clock read seam (per-doc autosave + file-save stamps) documentStore injects, since node classes can't import it |
| `noteFrontmatterSync.ts` | THE one cable-drop for cables stranded by a frontmatter re-sync (Note on-blur commit + Import file-load share it) |
| `noteInlineRefs.ts` | The INTERNAL `` `=name` `` ref span (Expression's identifier grammar; trailing `!` is display-only tinting). Nobody types it: the Report's render emits it for a bare `{{ name }}` |
| `knapTemplate.ts` | Knap (knap.md) IS the Note/Report body syntax: `hasKnapSyntax` gates the async render, `extractKnapVariables` walks the AST for the ROOT names a Report mints as inputs, `bareTags` finds a bare `{{ input }}` and `embedBareVariables` rewrites it to the ref span so it embeds by kind, `renderKnap` wraps the `knap` engine (standard filters). The only module that calls `knap`; the Obsidian plugin bundles it, so it imports no value modules |
| `templateValue.ts` | `toTemplateValue` flattens frames/cubes to rows and date serials to ISO text by SOURCE socket type: what Knap reads for a value |
| `reportStore.ts` + `reportExport.ts` | Report chrome seam (open/docked state) and the static HTML export (document-valued refs render as embed blocks) |
| `dashboardStore.ts` + `components/DashboardOverlay.tsx` | The Dashboard's open state and its full-canvas grid of boxes, each value drawn by the Report's embed renderer |
| `worldSurfaceStore.ts` + `components/WorldOverlay.tsx`, `worldNav.ts`, `components/worldMap/` | The World surface's open state and mounting, the way from a map back to the cards that made it, and the map itself: decoding, drawing, scrubbing, painting (`../tree/specs/computation/worldbuilding-pack.md`) |

### Typing / sockets / units

| Module | Role |
|---|---|
| `sockets.ts` | `SocketDataType` + `SOCKET_COLORS` (CSS vars, incl. blue = logical) and labels; `canConnect`/`areCompatible`/`adoptTypeForBase` and the rank and family helpers read the core's lattice tables (`lattice.rs`: `FAMILIES`, the element × dim lattice, derives every accept-set). Governing rule: enforce TYPE separation (Cast to cross families; only logical↔number bridges), allow DIMENSIONAL flow (scalar→list→matrix→frame); `anytable`/`frame` widen from lower rank. The wildcard ladder (wildcardLadder): `any` = untyped SCALAR, `anycombo` = 0-or-1-D, `anylist`/`anytable` = 1-D/2-D, `anydata` = rank ≤ 2 (matricesInFormulas), `trueany` = the adopt-anything supremum (hollow ring; `AdoptiveSocket`/`MutableSocket`, `isWildcardType`) |
| `inputRoles.ts` | `ARG_ROLES`, the one declaration of which arguments are settings or picks and what a blank there reads as; `applyRole` / `apply_arg_roles` read it for cards (`readRole`) and formulas |
| `valueKinds.ts` | First-class value-model kinds: `null` (missing), the logical and number coercions, `Tri` (three-valued logic's type; the logic is the core's, `kleene_and`/`kleene_or`), `UncertainNumber` |
| `errorValue.ts` | Tagged `SolError` values (Excel-style `#CODE!`), `SolErrorOrigin` (the FIRST mint site, so a chain of passthroughs still points at the true source), `registerErrorSink` (the seam the Problems panel taps; the guard reports `null` on a clean call so a relapse re-fires). The error guard itself is the graph core's input boundary (`boundary.rs`) |
| `nodeStoreRegistry.ts` | The forget seam: any node-keyed module store (collapse, manual size, cable values, socket angles…) calls `registerNodeForget(fn)` once; `forgetNode(id)` runs from the `noderemoved` pipe AND the bulk-delete path (`canvasActions`), so a deleted node's entries don't leak — a new store never threads its own cleanup |
| `flyToNode.ts` | Pan/zoom the viewport to center one or more nodes (expanding a collapsed host group first) — the shared "go to this node" action behind the pins HUD, alerts HUD, popup "Go to node" buttons, and Presentation's per-step camera fly |
| `nodes/kind.ts` | node → `NodeKind` CLASSIFIER (`nodeKindOf`) + per-kind weights/resizable/wide flags; the kind → accent map (`NODE_KIND_ACCENTS`) lives in `nodes/shared.ts` |
| `dimension.ts` | The unit value shape, graph-free: `Dim` vectors, `Unit`, the compare and format helpers, `fcUnitToUnit` over the core's catalog (`unit_catalog.rs`) |
| `unitValue.ts` | The unit-on-the-VALUE layer (FC A4): `UnitCell` (base-SI magnitude + display id), mirrors `valueKinds.ts`'s shape; the unit catalog and labels are the core's, read through `dimension.ts` (`fcUnitToUnit`, `formatDim`) |
| `unitBridge.ts` | The unit-blind boundary (at arrival the input boundary strips per input, `strip_unit_cells` in the core; `unitAware = true` opts a node into the algebra — perInputUnitBlind) + `applyFcUnit`, the FC card's tagging rule on the core (`tag_fc_unit`) |
| `unitColumn.ts` | Per-column frame units: `ColumnUnit`, `columnUnitFromSpec`, `parseColumnUnitFromHeader` — the unitGranularity frame granularity, incl. computed columns |
| `unitFlow.ts`, `annotationFacts.ts` | Format-annotation resolver over the core's annotation walk (`annotate.rs`, facts from `annotationFacts.ts`): `makeAnnotationResolver` (+ the microtask-shared `sharedAnnotationResolver`) answers `outAnnotation`, `inAnnotation` (upstream), `downstreamAnnotation` (an FC ahead through pure passthroughs) and `valueOrigin` (the popup Go-to-source walk) |
| `unitFormat.ts` | Unit + number-format rendering helpers |
| `formatModel.ts` | The FC control truth table (`familyOf`/`controlsFor`/`precisionApplies`) — the machine mirror of `tree/specs/values/format-model.md` |
| `formatAnnotationStore.ts` | Per-socket display annotations (Format Controller writes, value boxes read) |
| `fcReconcile.ts`, `fcFacts.ts` | Type propagation: `reconcileFcTypes` settles, then `reconcileFcs` runs the core's FC reconcile (`fc.rs`: every FC's type and dictated from-unit, every Convert's arrows) and writes each FC's annotation (shared by the Canvas connection pipe + in-place retypes); `retypeOutputCables` keeps still-valid cables + reconciles after a Cast/LAMBDA/Get Column/Note output retype |
| `trueAnyAdopt.ts`, `settleFacts.ts` | `settleWildcardTypes`, the ONE settle point: gathers each node's facts (`settleFacts`) and runs the core's Type Settle (`settle.rs`: every `AdoptiveSocket` takes the wired cable's type / reverts on disconnect, outputs adopt only where honest, Conduit lanes alternate with adoption to a joint fixpoint), then retypes the sockets it names (called by `reconcileFcTypes`). After a pass, `readTypeKeys` names the outputs whose type their value may give, the core reads them off the landed values (`readTypes`), and `process.ts` settles again when a reading moved ([[C136]] typesKnownAfterCalc, [[socket-lattice#Requirements]]) |
| `conduitTrace.ts` | The walks through Conduits, on the core (`conduit.rs`): `resolveTypedSource` traces an output lane back through chained Conduits to the real source socket (cable colors); also `conduitPath` — the whole RUN a cable belongs to (origin producer, every terminal consumer, Conduits crossed), used by the Cable inspector and double-click cable selection |
| `trigMode.ts` | `resolveTrigModes(editor)` — the ONE compute-time unit read: an Auto-mode trig `Math` node computes degrees when its input resolves to the `deg` unit, else radians (Excel parity). Run from `processGraph` before the engine pull, stamps a transient `_resolvedAngleMode`. Main-editor only |
| `noteFrontmatter.ts` | Pure parser: a Note body's YAML frontmatter → typed fields (→ NoteNode output sockets) + the markdown below the block |
| `scalarText.ts` | `guessScalarText`: how a note reads one scalar's text (null, Boolean, number, ISO date, complex, else text), shared by the frontmatter parser, a Note's quoted Knap fields and the Obsidian plugin |
| `frame.ts` | Frame value model (named typed columns) + helpers; also the Cube model (recursive cells), and cached `depth`; `FrameSourceColumn` carries the column-source model (Data, or a formula `expr?` that may name a λ socket) |
| `nodes/cube.ts` | Cube nodes: Build Cube (extensible any-cell constructor), Nest Join, Cube Columns, Cube Rollup |
| `nodes/equation.ts` | The ACAUSAL Equation node (equationNode): every variable is an input AND an output + a logical Check; one unknown → solved, by the core (`nodes/formula.rs`). `nodes/finance.ts` TvmNode/Compound Growth/Effective Rate + the pack presets subclass/lock it |
| `cubePopupStore.ts` + `components/CubePopup.tsx` / `CubeChip.tsx` / `CubeDisplay.tsx` / `cubeCell.tsx` | Cube drill-in popup (depth + breadcrumb), result-box chip + preview, per-cell rendering |
| `literalEditors.ts`, `tableEdit.ts`, `valuePopup.ts`, `pivotLayout.ts` (+`frameSidecar.ts`, `cellText.ts`), `cubeLevelTable.ts`, `cubeTypes.ts`, `pivotFromPopup.ts`, `recordCardsFromPopup.ts` | The table popup's pure halves: literal text ⇄ records and the grid's row/column edits, an array's element family, the Pivot view's axes and side info, a Cube level as a table and the declared types at each depth ([[frame-model#The Cube value]]), and the cards a popup action places |
| `components/ResultDisplay.tsx` | Dispatches a result box to CubeDisplay / FrameDisplay / ValueDisplay by container kind (used by `makeNodeComponent`) |
| `chartValue.ts` / `mermaidValue.ts` | First-class FIGURE values (`__chart` / `__mermaid`) riding the green `chart` "Special" socket; a node output, embedded in Reports |
| `nodes/visual.ts` + `components/{ChartNode,MermaidNode,MermaidView}.tsx` | Visual nodes (Sparkline/Chart/Gauge/Heatmap/**Mermaid**; Heatmap's colormaps in `colormaps.ts`); `MermaidView` draws Mermaid text with Pele (`pele/lazy`, dynamically imported) only when a diagram is on screen |
| `components/inlineRefDisplay.tsx` | The ONE render path for a Report/Note inline `` `=name` `` ref → live value by kind (scalar/frame/chart/mermaid/lambda-KaTeX/document — a wired Note embeds whole); `CollapsibleFigure` (Report embeds fold); `InlineRefBody` swaps `=name` code spans via imperative innerHTML + portals |
| `compositeEditorStore.ts` + `flow/FlowCompositeOverlay.tsx` + `compositeLogic.ts` | Composite drill-in, a FIRST-CLASS canvas: a breadcrumb STACK of composite instances (multi-layer, `Canvas ▸ A ▸ B`); the subgraph canvas sits IN the canvas region (`html.sol-drilled-in`) so the app chrome stays and drives it via `activeGraph.ts`; own minimap + `CompositeRunControls` panel; recompute retargets `stack[0]`; `compositeLogic.ts` = create/unpack |
| `compositeStaleStore.ts` | Which composites are STALE (a heavy run mode — goal-seek/scenarios/data-table/simulation — whose inputs/config changed since the last Solve). Drives the arm-and-run status dot, and holds each one's last solve time for the "last run" line; a module store because a HELD composite's output doesn't change, so processGraph's re-render pruning would skip the card |
| `presentationStore.ts` + `components/PresentationOverlay.tsx` | Presenter mode: full-screen slideshow, hides chrome (`html.solenoid-presenting`), flies the camera per step (click/Space/→/←/Esc) |
| `cxValue.ts` | Tagged complex values (tagSpecialScalars), graph-free: the `Cx` shape, its display and `parseCx`; the IM* bodies are the core's (`fns_complex.rs`) |
| `lambdaValue.ts` | Lambda values, graph-free so the formula path runs editor-less |
| `scriptWorker.ts` + `scriptExecutor.ts` | The Script node's sandbox ([[script-sandbox]]): a module Worker whose only import is the app-free evaluator `nodes/scriptRun.ts`, and its main-thread client with the wall clock |
| `documentValue.ts` / `imageValue.ts` / `svgValue.ts` | The other first-class content values: a Note/Report's renderable content on a cable, images (a chart-socket sibling), inline SVG markup (never a URL — the picker hovers inner elements) |
| `valueKindLabel.ts` | value → display-kind label, one classifier for chips and popups |
| `frameFormatStore.ts` | Per-column display-format annotations keyed `${nodeId}::${columnName}` — display only, never the column's UNIT |
| `frameHint.ts` (+`components/FrameHintLayer.tsx`) | Per-frame-input EXAMPLE hints: a node class declares a tiny sample frame; hovering the socket floats it as a mini-table |
| `locale.ts` | The single shared locale for every `toLocaleString` call |

### Relational engine (lazy frames + verbs)
| Module | Role |
|---|---|
| `frameBackend.ts` | The thin JS readers of a lazy frame (`readFrame`, `collectPreview`, `refWithFormats`), the eager Frame tools over the core's frame store (CSV, `frameFnOnCore`, `pivotOnEngine`) and the desktop's Parquet read. The lazy frames themselves are the core's (`frame_ref.rs`, `nodes/refs.rs`). Mechanics: `../tree/specs/computation/frame-verbs.md` |
| `binaryCells.ts` | The columnar hand-off's TypeScript side: a frame's cells to the core's buffers and back (`binary.rs`). |
| `frameOps.ts` | The verbs' vocabulary: `FrameOp` and its settings (the verbs are the core's, `frame_verbs.rs`). Contracts: `../tree/specs/computation/frame-verbs.md` |
| `ipcBridge.ts` (+`.test.ts`) | Web→Rust door: `ipcInvoke` (guarded by `isDesktop()`), `toSolError` maps a rejected `invoke` to a tagged `SolError`. Lazy `@tauri-apps/api/core` import → node/web-safe |
| `frameShape.ts` (+`.test.ts`) | Static frame shape: column names/types computed AHEAD of running anything, as the core's verb run on an empty frame of the input's shape, so it cannot disagree with the verb. `emptyFrameOf` is the other route — a zero-row frame a producer runs its OWN verb over. Nest/Unnest and Frame Lookup fall outside this on purpose (their outputs aren't a Frame shape) |
| `frameShapeResolver.ts` | The graph walk alone (`makeFrameShapeResolver(editor)` → `outShape(nodeId, outKey)`, memoized + cycle-guarded): resolve the input shapes, then read the producer's own `frameShape()` declaration (`nodes/frameShapeHook.ts`). Node-agnostic — it names only the Conduit lane case and reads `passthrough()` for forwarders; anything undeclared is unknown (`null`) |

### Cables

| Module | Role |
|---|---|
| `cablePaths.ts` (+`.test.ts`) | Path generators: walk-enumeration router (diagonal/straight), tangent-exact spline; property tests guard continuity invariants |
| `cableShape.tsx`, `CableShapeSelector.tsx` | Graph-wide shape setting + toolbar |
| `cableAngleStore.ts` | Per-socket exit-angle overrides (Conduit lanes) |
| `cableState.ts`, `cableValueStore.ts` | Hover/selection state; live per-connection values |
| `cableFlowStore.ts`, `cableFlourishStore.ts` | Flow-bead animation toggle; decorative flourish |
| `ribbonCable.ts` | Ribbon (bundled trunk + fans) membership/geometry — derived fresh per render |
| `flow/FlowCableEdge.tsx` | The cable renderer (RF edge type: hit strokes, ribbon/pill rerouting, flow-bead overlay, run selection) |

### Renderers — the RF DOM surface + the HTML-in-Canvas gesture layer

React Flow renders everything: cards, cables, minimap, viewport. On top of it
the experimental **HTML-in-Canvas** mode (a shipped Setting, gated on
`supportsHtmlInCanvas()` — author ruling 2026-08-26: HIC is IN) draws the
captured graph to a canvas during pan/zoom gestures, hiding the RF viewport;
idle is always the real DOM. There is no third renderer; do not build one.

| File | Responsibility |
|---|---|
| `renderMode.ts` | Render-mode store `dom`\|`html` (default `dom`; only `html` persists) + `useRenderMode` hook |
| `htmlCanvasSupport.ts` | Gates the `html` option on `supportsHtmlInCanvas()` |
| `htmlCanvasRenderer.ts` | The HTML-in-Canvas renderer: captures the real node DOM via `drawElementImage` into mip pyramids; pan/zoom draws the canvas, idle shows the DOM |
| `components/HtmlCanvasLayer.tsx` | Mounted by FlowSurface (both canvases) over the editor and view it renders; engages when mode is `html` ≥100 weighted nodes: gesture swap (RF viewport hidden ↔ canvas), held on at rest below 40% zoom (DOM muted, selected/focused cards live), targeted re-capture per changed node id (the flowView `render` pipe), DOM-only escape hatch (conduits) |
| `hicCamera.ts` (+`.test.ts`) | world↔screen camera math (the transform `htmlCanvasRenderer` drives; the Pixi-era pan/zoom/pinch/fit helpers are deleted) |
| `hicVectors.ts` (+`.test.ts`) | every SVG the viewport draws outside the cards (cables, ribbons, standoffs, drawn cables) copied onto the HTML-in-Canvas layer as world-space vectors |
| `rasterAtlas.ts` (+`.test.ts`) | the capture atlas (`packAtlas`) — one canvas read-back per paint |
| `zoomSettle.ts` (+`.test.ts`) | The gesture-exit settle window (default 420 ms; `window.__zoomSettle` override) |
| `canvasCapture.ts` | Static-export capture, deliberately separate from the live HTML-in-Canvas capture |
| `devHarness.ts` | DEV-only screenshot-comparison hooks (tree-shaken from production) |
| `collapseSweep.ts` (+`flow/devRfStores.ts`) | Console-only probe `scripts/collapse-sweep.mjs` drives: every catalog card's sockets measured expanded and collapsed against the collapsed-card rules |

### Groups / layout / standoffs

| Module | Role |
|---|---|
| `groupLogic.ts`, `groupMembership.ts` | Group create/resize/autofit; hybrid (explicit + spatial) membership |
| `groupCollapse.ts` | Visual-only collapse: retain rules, pill sockets, readouts |
| `groupPush.ts` + `groupPushCore.ts` (+`.test.ts`) | Expand-push displacement (rails/clear/cascade) + snap-back records; pure core is unit-tested |
| `standoffs.ts`, `standoffSolver.ts` (+`.test.ts`), `components/StandoffLayer.tsx` | User-declared axis-band constraints; iterative-projection solver runs after every layout pass |
| `drawnCables.ts`, `drawnCablePath.ts` (+`.test.ts`), `components/DrawnCableLayer.tsx` + `DrawnCableCapture.tsx` + `DrawnCableInspector.tsx` | Free-drawn annotation curves: the store + draw-mode store, the pure span-chaining geometry over `getCablePath`, the world-space layer ABOVE the graph, the armed tool's capture sheet, and the selected cable's shape / ends / width / head / color panel |
| `layoutInvariants.test.ts` | Seeded-PRNG property tests over the pure layout cores (`groupPushCore`'s `separateAll`, on plain boxes and with clusters, a `computeExpandPush` NaN fuzz, `distributeDeltas`, `solveStandoffs`) machine-checking the "nodes/groups never overlap after a layout op" rule. `alignDeltas` is pinned per arm in `selectionOps.test.ts`; ELK Tidy integration lives in `tidyArrangeGroups.test.ts` |
| `lasso.ts`, `canvasLock.ts`, `nodeSizeStore.ts`, `collapseStore.ts`, `dockedNodeStore.ts` | Box-select, lock, per-node size/collapse, FC docking |
| `sectionFoldStore.ts`, `cableEndMotion.ts` | A card section's saved hand fold (per node and label, the save's `sections`); the transient cable ends a fold's liquid carries |
| `selectionOps.ts` + `components/SelectionActionsBar.tsx`/`selectionActions.css` | Align/distribute deltas (pure) + the top-center overlay pill (≥2 nodes selected) that surfaces them outside the Command Palette |
| `calcModeStore.ts` | Manual/automatic calculation mode + the dirty flag (`processGraph` short-circuits in manual; F9/Calculate Now forces) — persisted like Excel's per-workbook flag |
| `computeOverlayStore.ts` + `components/ComputeOverlay.tsx` | Deferred "Computing…" curtain over an irreducibly heavy pass (150 ms reveal / 350 ms min) |
| `perfProbe.ts` | Runtime perf instrumentation: `window.__solenoidPerf` per-pass node `data()` + engine IPC timings; `window.__solenoidStats()` cumulative tables |
| `nodes/placeholder.ts` | `PlaceholderNode` — what an unknown/renamed node type loads as: inert, keeps wiring + init data, re-serializes as the original type (lossless) |
| `isolate.ts` + `isolateBoundary.ts` | Isolate mode: downstream-closure focus, plus entry/exit boundary analysis for the overlay (outside output feeding a focused input = LEFT; focused output feeding outside = RIGHT) |
| `nodeSize.ts` | The ONE node-size read for layout math — never raw offsetWidth (an unpainted node reads zero and collapses the bounding box) |
| `AngleDial.tsx` (+`.css`) | The shared angle-knob control (standoff angles, Conduit rotation) |

### Catalog / menus / packs

| Module | Role |
|---|---|
| `nodeCatalog.ts` | The Add-menu category tree (`NODE_CATALOG`) |
| `catalogUtils.ts`, `catalogValidator.ts` | `buildCatalog` (pack insertion, dedup, prune) + dev-time consistency check |
| `nodeExcel.ts`, `excelToCatalog.ts` | Excel equivalence metadata (single source of truth) + derived maps; `EXCEL_GAP` parity list |
| `functionReference.ts`, `frStore.ts` | Function Reference overlay data (generated from the catalog): a page per card, and the Excel coverage rows |
| `formulaCards.ts` | Which card each formula function belongs to (Excel names, op formula names, labels, `FORMULA_CARD_HOMES`) |
| `components/FunctionReference.tsx`, `CardReference.tsx`, `FolderPage.tsx`, `ExcelCoverage.tsx` | The Reference overlay's tabs: the card browser (the Add menu's navigator, a card's page, a folder's page, the masonry landing) and Excel Coverage (Excel's functions under `excelSections.ts`'s sections, each pointing at its card, with a parity mark) |
| `catalogTags.ts`, `cardExamples.ts` | Search tags (the words people mean a card by, ranked a step above labels) and the seeds that use a card, for its Reference page |
| `packs.ts`, `fcExtensions.ts` | Pack framework (registry/activation store, placements, `NODE_PACK_TAGS` derived from per-pack tags, FC unit/format contributions); the pack definitions themselves live in `packs/` (its own section below) |
| `AddNodeMenu.tsx`, `addMenuStore.ts`, `fuzzy.ts`, `catalogSearch.ts` (+`.test.ts`) | Right-click add menu + search; `catalogSearch.ts` extracts the scoring (per query word over label/description/Excel names/category path/keywords, one-edit typo tolerance via `fuzzy.ts`) plus the quick-wire drop filter, which memoizes each catalog type's socket signature so a drop doesn't re-`create()` every leaf |
| `excelFunctions.ts` | The names the editor reads: each function's arity (`FUNCTION_ARITY`), the blocked and wrong-surface names, and the names the core resolves (`formulaFunctionNames`, `isFunctionName`, `packFunctionNames`, from `engine_function_names`) |
| `excelFormula.ts` (+`.test.ts`) | The formula tree's type and `parseFormula` (the core's tree, `engine_formula_parse`), `compileEvaluator` over the core, and the editor's analyses of the tree: variables, row references (`[Col]` / `@[Col]`), LaTeX, the step trace |
| `closeParens.ts` | `closeParens` for every formula surface's commit ([[formula-language#Syntax hints]]); outside `excelFormula.ts` so the Obsidian plugin doesn't bundle the engine |
| `formulaSignatures.ts` (+`formulaSignatureTable.ts`, `emptySlots.ts`), `formulaSyntax.ts`, `formulaExtensions.ts`, `formulaNodeParity.ts` | The formula-surface cluster: signature metadata (the bare table, import-free) + what an empty argument slot reads as + syntax hints, highlighting, pack formula declarations, and the node↔formula parity model (`inFormula`/`excelCovered` — oneMetricImpl/oneThingPerMetric/useEveryNotSome) |
| `nodeOps.ts` | Per-class op declarations (`kind: "op" \| "argument"`) — what the Add-menu search may surface and how ops are counted; aggregator hosts are `argument` (never searchable) |
| `formulaDivergence.test.ts` | Pins the Excel-correct answers where Formula.js was wrong (MOD/QUOTIENT/ATAN2/ROUND/RANK/TRIMMEAN/PERCENTRANK and the rest, `../tree/specs/computation/excel-divergences.md`) |

### App chrome

`TopBar`, `MenuBar`, `NavMenu` (seeds, export/import, tidy, fit), `StatusBar`,
`Header`, `AppToolbar` (accent + light/dark via `appTheme.ts`), `OutlinePanel` (the Navigator:
its Files section is `WorkspaceTree` over `workspaceRows.ts`, the pure row, fold and key logic, with
`workspaceSearch.ts` for the every-document search and `workspacePreview.ts` the `?navpreview=1` sample;
it lists the open drill-in level and folds composites open), `DocumentTitle` (the documents menu: recents from
`recentDocsStore`, New Blank, the examples),
`Settings` (+`settingsStore`), `ShortcutsOverlay`, `Minimap.tsx` (the minimap
accent policy `minimapFillForNode` shared by both RF `<MiniMap>`s + the
collapse-aware `collapsedAwareNodesRect` behind NavMenu's fit-all; the
`.solenoid-minimap` window CSS both minimaps wear),
`MobileControls` (+`mobileMenuStore`, `touchSelectStore`), `MobileMenuSheet` (the phone ⋮ menu; `phonePanel.css` is the look it shares with the phone Tidy dropdown),
`WebDemoBanner`, `CommandPalette.tsx` (+ `palette.ts`, the app palette engine
behind `PaletteEditor`/`paletteStore`), plus dialog/popup stores
(`confirmStore`, `connectionDialogStore`, `formulaPopupStore`,
`tablePopupStore` — the last also defines the LIVE-COMMIT seam:
`SourceCommitRefresh` + `onCommitSource`, produced by `FrameNodes.tsx` and
consumed by `TablePopup.tsx`, so a formula/unit pick recomputes through the
real engine and refreshes the open popup).
The HUD family stacks in `components/HudStack.tsx`: `pinStore` (pinned
values), `alertStore` (threshold fires, edge-detected on status not a
boolean), `problemsStore` (error-sink relapse tracking), `commentStore`
(node-anchored comments), `noticeStore` (the toast/warn channel — e.g. the
drill-in dropped-cable notice). Other cross-cutting toggles:
`semanticZoomStore`, `gridSnapStore`, `isolateStore`.
The rest of the chrome plumbing, one clause each: `menuModel.ts` (ONE source for the
MenuBar dropdowns AND the Command Palette, so every menubar action is a palette
command by construction), `commandRecents.ts` (MRU command labels both share),
the touch cluster (`touchActions.tsx` — one definition of the keyboard-less edit
actions; `TabletActions.tsx` — the tablet top-bar row; `coarse.ts` — the
touch-vs-mouse flags), window/boot plumbing (`chromeBottom.ts` measured bottom
envelope, `chromeToggle.ts` the chrome-collapse hotkey registry, `fullscreen.ts`,
`nativeAccent.ts` Windows 11 border sync, `WindowControls.tsx` the Linux desktop's
own minimize / maximize / close in the menu bar, `devtoolsHotkey.ts` F12 in the Tauri
shell, `chunkReloadGuard.ts` the once-per-window preload-error reload),
`nodeBudget.ts` (the soft web-demo node cap), and the remaining popup/panel
stores (`outlineStore`, `shortcutsStore`, `helpDialogStore`, `chartPopupStore`,
`elementPickerStore`, `pivotEditorStore`).
The node INSPECTOR (`components/InspectorPanel.tsx` + `inspectorStore.ts`, the top
bar's (i) button): a right dock on the pinned Report's chrome pattern
(`html.sol-inspector-docked` squeezes the canvas; the two right docks are mutually
exclusive) reading the active surface's selected node: STATIC reference only — the
Function Reference derivation, real socket glyphs with `SOCKET_TYPE_LABELS`, opt-in
per-socket detail (`socketDocs.ts`, a static class map like `frameHints`), and each
declared frame-input example table (`FrameHintTable`, shared with the hover layer).
`copyCorpus.ts` is the one collector for every shipped UI string (help pages,
catalog labels/descriptions, attribute and option-table strings, seed prose),
shared by the voice lint (`uiCopy.test.ts`) and the hand-rewrite tool
(`scripts/copy-inventory.ts`, extract/apply).

### External data

`connectionStore.ts` (cached async fetch + refresh generation),
`fileBridge.ts` (Tauri fs/dialog behind an `isDesktop()` guard, plus a
path-aware dispatch so a demo-vault path routes to the in-memory provider),
`chooseFile.ts` + `FilePicker.tsx` + `PickField.tsx` (a card's file or folder pick: the
operating system's dialog on desktop, the app's own picker on the web and for the demo vault),
`demoVault.ts` + `demoVaultData.ts` (the bundled read-only demo vault behind
the sentinel root `solenoid:demo-vault`, so the vault readers work with no
filesystem — web included; `getVaultRoot()` selects it via the "Use demo
vault" setting, files lazily code-split from `/demo-vault`),
`httpBridge.ts` (proxy-aware fetch), `csv.ts` (CSV rows in and out, read and written on the core's `csv.rs`),
`nodes/connection.ts` (Web Source, Local File (CSV/Parquet), Import HTML/XML, Geocode, Weather, Holidays, Currency: the
cards fetch and cache, `geocodeProvider.ts` / `weatherProvider.ts` / `holidaysProvider.ts` / `fxProvider.ts` build the URLs, and the core's
`providers.rs` reads each reply),
`dataProviders.ts` + `nodes/dataFeed.ts` (the keyed data-feed providers),
`obsidianMarkdown.ts` + `obsidianWrite.ts` + `nodes/obsidian.ts` (the
Obsidian vault import/export direction), with the vault cluster: `vaultCube.ts` (a folder's notes
as a cube), `vaultTypes.ts` + `obsidianTypes.ts` + `mdbaseTypes.ts` + `pluginColumnTypes.ts` (what
a property's type is: `.obsidian/types.json`, mdbase schemas, the plugin's picks; [[C67]]
mdbaseCeiling), `frontmatterPatch.ts` ([[vault-bridge#What every VaultBridgeFx holds to]]), `managedBlock.ts`, `graphStub.ts`,
`baseView.ts` (the writers' note edits and `.base` companion), `noteMarkdown.ts` (wikilinks, tags,
highlights), `dailyNotesConfig.ts`, `obsidianLinks.ts`, and `taskNotesApi.ts` (+`demoTaskNotes.ts`,
the TaskNotes HTTP API and its canned demo replies).

### Node compute layer (`src/graph/nodes/`)

One file per family of node classes: each class declares its sockets and saved fields, and its
`data()` calls its body on the core (`nodeOnCore`; the bodies are
`crates/solenoid-core/src/nodes/`, `../tree/specs/computation/node-bodies.md`). A family's
`*Ops.ts` sibling holds its settings vocabulary and tables (op types, labels, the element table),
not its math. Families: `scalar`, `list`, `stats`, `distribution`, `finance`, `text`, `date`
(+ `dateSerial`, the date-text reading), `complex`, `matrix`, `frame`, `cube`,
`tableLambda`, `lambda`, `expression`, `equation`, `script` (+ `scriptRun`, `scriptCoerce`: the
Script sandbox's own JavaScript), `convert`, `convertUnits`, `schedule` + `gantt` + `earnedValue`,
`qr`, `taskNotes`, the pack cards (`astro`, `chemistry`, `electrical`, `emSpectrum`, `fluids`,
`health`, `physicsConstants`, `thermo`, `triangle`),
`logic`, `input`, `control`,
`display`, `group`, `conduit` (block bundler), `formatController`, `composite`,
`annotation` (Note — its body's YAML frontmatter becomes typed OUTPUT sockets,
parsed by `noteFrontmatter.ts`), `report` (Report — plain-markdown sink with
Knap template body whose root variables mint inputs and whose bare `{{ name }}`
embeds by kind, with a fixed Template input (a wired Note as the text) and Records
input (a mail merge, one page per row); the mirror-image counterpart to Note — both render
through `knapTemplate.ts`, async only when a tag is left for the engine), `visual`
(the figure family incl. Mermaid), `presentation`, `tornado`,
`quality` (Expect — data-quality checks, frame-cell-aware), `sink` (Write
CSV/JSON), `obsidian`, `dataFeed`, `history`, `chartOptions`, `cast`,
`coerce`, `connection`, `passthrough` (the appendLadder passthrough declarations),
`frameShapeHook` (the producer sibling: `frameShape(outKey, ctx)` + `frameShapeOf`, node-class-free),
`columnPickerHook`, `formatCarry` (the duck-typed format-carry declaration the annotation walk reads),
`placeholder`, plus `shared.ts` (port factories,
broadcast + `NODE_KIND_ACCENTS`), `mathUtils.ts`, and `kind.ts` (the node → kind classifier).
The kernels are the core's (`crates/solenoid-core`); a family's `*Ops.ts` (`listOps`, `financeOps`, `textOps`,
`matrixOps`, `fitOps`, `distributionOps`, `convertUnits`, the packs' `chemistryOps` and siblings) keeps only the op
types and option tables its card and component read.
Composite run modes live one level up (`src/graph/monteCarlo.ts` + `tornadoRun.ts` —
simulation / sensitivity sweeps; only the `tornado` node class is in `nodes/`), as
does `svgLayer.ts` (SVG Picker's DOM-agnostic layer hit-test). The bodies' answers are frozen
in `fixtures/core/nodes/`; the full inventory
by category is `docs/node-coverage.md`, hand-maintained against
`nodeCatalog.ts` — nothing generates it.

### Node components (`src/graph/components/`)

One React component per node, mostly one-line `makeNodeComponent` calls
(`standardNode.tsx`). Shared kit: `nodeKit.tsx` (NodeShell, ValueDisplay,
OpSelect, InlineOutputRows), `NodeCard.tsx`, `NodeSocket.tsx`
(MeasuredSocketRow), `SocketComponent.tsx`, `inlineInput.tsx` (the input-row fields: `KeyedField`, `LogicalCheck`; which field a row gets is `literalFields.ts`, asking the core's `nodes/fields.rs`), `CollapsedCell.tsx` (a cell-collapse card's collapsed value cell), `colType.css` (the shared type button),
`ExtensibleInputs.tsx` (flat variadic value rows, optional fixed `leadingKeys`),
`PairedExtensibleInputs.tsx` (variadic input PAIRS — IFS/SWITCH — with optional
fixed leading/trailing rows), `CardSection.tsx` (a captioned, optionally folding run of rows; its liquid fold is
`SocketGoo.tsx`), `CardOpenButton.tsx` (an input card's Edit Frame / Edit Table), `ArrayChip` / `TablePopup` (+ `TableCards`, its Cards view,
planned by `cardLayout.ts`) / `FormulaPopup` (+ `popupChrome.css`), `FrameChip` / `FrameDisplay`, `SegToggle`, `SwatchGrid`, `PaletteEditor`
(F-1 app custom-palette editor, Settings-only), `DocumentProperties` (F-2
doc metadata + per-doc palette base modal), `ResizeHandle`, `RecalcButton`.
Adding a node: see the `add-node` skill /
`scripts/new-node.mjs`.

### Help (`src/graph/help/`)

In-app markdown: `help.md` (getting around), `notes.md` (concepts: frames,
live data, units), `data-model.md` + `data-types.md` (the value-model and
socket-lattice tabs) — rendered by `components/Markdown.tsx` in the Reference
overlay tabs.

### Packs (`src/graph/packs/`)

One file per pack on `packs/packShared.ts` (authoring types,
`formulaNode`/`placeFormulas`, Equation presets; a pack file may import ONLY
packShared, its `<id>Formulas.ts`, `../nodeClasses`, and type-only app seams — never core internals),
its formula functions declared in `packs/<id>Formulas.ts` (name, arity, hint; the bodies are the core's, `fns_packs.rs`),
each with a vitest file pinning its formulas (`packs/formulaTestKit.ts`).
Framework + activation live with the catalog cluster (`packs.ts` /
`fcExtensions.ts` above); the settled calls are [[B15]] leanCore and its children, the
authoring guide `docs/pack-architecture.md`.

### Packages (`packages/`, `crates/solenoid-schedule`)

Separately publishable MIT packages, extracted only on a second consumer ([[C69]] ganttPackages):
the Rust crate `solenoid-schedule` (calendar in unit index space, WBS graph, the CPM passes,
diagnostics, Mermaid, the predecessor grammar, the MSPDI, GanttProject and XER readers and the
MSPDI writer; the core depends on it), and two TS packages the app consumes by alias,
`gantt-layout` (payload → render frame at a width; the headless SVG serializer) and
`gantt-react` (the read-only figure). The TS tests live beside the source (`packages/**/*.test.ts`).

### Landing & showcase (`src/graph/landing/`)

The marketing site: five pages sharing one chrome. `siteNav.tsx` owns the header, nav,
footer, theme toggle and `Feature` row (the nav lists Obsidian/Examples/Packs/Download, marks
the active route, and the wordmark covers Home). Pages: `LandingPage.tsx` (overview, the
one live hero graph) + `ObsidianPage.tsx` (the plugin and the app over a vault; `PropertiesDemo.tsx` renders the plugin's own `PropertyChip` over the demo vault's Property types note) + `DownloadPage.tsx` +
`ExamplesPage.tsx` (the seed library from `SEED_GROUPS`; each tile deep-links `/?seed=<id>`,
which `flow/FlowCanvas.tsx` boot opens as a new document) + `PacksPage.tsx` (the domain
packs from `BUILTIN_PACKS` and `PACK_GROUP_ORDER`). Scenes live in `LandingScenes.tsx` (+
`LandingGraph.tsx` with its hero scene switcher, `SceneStage.tsx`, and `SceneThread.tsx`, the
decorative bezier joining the scene viewports); styles in `LandingPage.css` + `ObsidianPage.css` +
`SitePages.css`. `App.tsx` routes each page by pathname (`/obsidian`, `/download`,
`/examples`, `/packs`, and `/about`, the landing page, since `/` is the app). `siteMeta.ts` holds each page's title and link-preview text; the build writes `<page>.html` per page (`vite.config.ts` sitePageHtml) and `vercel.json` routes each path to its file ahead of the catch-all. The build also writes `robots.txt` and `sitemap.xml` from `SITE_ORIGIN`, and `index.html` names the site as `%SITE_ORIGIN%` (filled in by the same plugin), so a domain move is one line in `siteMeta.ts`. Each page's HTML also carries a plain-text snapshot of the page (headings, paragraphs, list items, links) inside `#root`, from `prerender/<page>.html`, so crawlers and link previews read it without JavaScript; React replaces it on mount. Vercel's build can't run a browser, so the snapshots are committed: the agent that changes a site page's copy reruns `node scripts/prerender-site.mjs`, which also records a fingerprint of the sources the text comes from (`prerender/fingerprint.txt`); `prerender.test.ts` fails when a page has no snapshot or those sources moved on without a rerun. `public/` carries
each page's link-preview card (`og-hero.png`, `og-obsidian.png`, `og-download.png`, `og-examples.png`, `og-packs.png`; `siteMeta.ts` names one per page and `pageHtml` swaps it in) and `obsidian-look.png` (the plugin's theme, from the plugin repo's screenshots). The cards and the README screenshots are drawn from the live app by `scripts/site-shots.mjs`; rerun it after a UI change. The /examples tiles show `public/thumbs/examples/<id>-<theme>.webp` through `SiteThumb` (`siteNav.tsx`), drawn by `site-shots.mjs --thumbs`, and `siteThumbs.test.ts` fails when an example has none; the /packs page shows a poster per pack (`PackPoster.tsx`), not a canvas shot. `siteChrome.ts`
lets a page suppress app-only overlay chrome (the Report's Export/Dock). The dev node
gallery is `showcase/NodeShowcase.tsx`.

---

## Rust crates (`crates/`)

What each module is for; what runs where, and the frozen answers that hold it, is
`../tree/specs/computation/rust-core.md` § What runs on the core, and the graph core's mechanics
are `../tree/specs/computation/graph-core.md`.

### `crates/solenoid-graph/src/` (the graph core, [[C130]] rustCore)

| Module | Role |
|---|---|
| `lib.rs`, `wasm.rs` | The crate root and the WebAssembly entry: one `GraphCore` per editor, the pipes `graphEditor.ts` adds and the engine `dataflowEngine.ts` drives; it links `solenoid-core` into the one module |
| `model.rs` | The graph model on netcore-rs: classic nodes (ports, socket types) beside the host's node object, cables, signals, the attached engine |
| `pass.rs`, `session.rs` | The pass's walks (loops, the downstream cone, invalidation, the pull in editor order) and its state between passes (calc mode, dirty flag, generation, rebuild depth, single flight) |
| `direct.rs`, `value.rs` | A card the engine calls in Rust (its call, shown fields and draws for the recalc generation), and the value on a cable (one shared cell, core and JavaScript forms) |
| `boundary.rs`, `boundary_core.rs` | The input boundary (error guard, arrival coercion, unit boundary, list literals) over JavaScript values and over core values |
| `lattice.rs`, `settle.rs`, `conduit.rs`, `fc.rs`, `annotate.rs` | The socket lattice tables, the Type Settle, the walks through Conduits, the FC reconcile, the format-annotation walk |
| `text_form.rs` | The text form a save passes through |

### `crates/solenoid-core/src/` (formulas, functions, verbs, card bodies, [[C130]] rustCore)

| Module | Role |
|---|---|
| `lib.rs`, `wasm.rs`, `wire.rs`, `binary.rs` | The crate root, the wasm entry (one string-in, string-out call per command), the JSON cell wire `frameBackend.ts` speaks, and the columnar hand-off for frames in bulk |
| `excel_formula.rs`, `eval.rs` | The formula tokenizer and parser; the array-aware evaluator |
| `excel_functions.rs`, `formulajs.rs`, `fns_*.rs`, `excel_criteria.rs`, `compare.rs`, `shapers.rs`, `dists.rs`, `finance_ops.rs`, `date_ops.rs`, `text_ops.rs`, `hash_ops.rs`, `excel_format.rs`, `excel_regex.rs` | Every function body: the registry and Solenoid's own, Formula.js 4.6.1's, lists, matrix and lookups, stats, complex, random, packs, criteria, the one comparison the operators and the comparison functions share, the dynamic-array shapers, distributions, finance, dates, text, Excel's number format codes (TEXT, Cast to Text), regular expressions |
| `jsnum.rs`, `string_order.rs`, `zone.rs` | Number and string conversion, string order, time zones |
| `sort.rs` | a stable sort that never panics on an inconsistent comparator, and `num_order` (numbers, NaN last) |
| `unit_value.rs`, `unit_catalog.rs`, `unit_dims.rs`, `unit_expression.rs`, `unit_fold.rs`, `unit_lists.rs`, `finance_units.rs`, `convert_units.rs` | Values with a unit: the catalog, a formula's result dimension, Expression's and the LAMBDA folds' unit wrappers, list bodies over unit cells, finance money, CONVERT's table (generated) |
| `frame.rs`, `frame_backend.rs`, `frame_verbs.rs`, `frame_fns.rs` | The frame model, the backend holding frames by handle, the verbs, and the frame computations no formula shares |
| `decision.rs`, `planners.rs`, `ladder.rs`, `card_helpers.rs` | Decision Matrix and Allocator, the planners and models (Payoff Planner, Group Cost Settle, amortization, K-Means, PCA, logistic regression), the Choice Ladder, and what the Record card shares with the Table popup |
| `csv.rs`, `providers.rs`, `plan_files.rs` | CSV text read and written, the data providers' replies read, the plan-file readers' JSON (over `solenoid-schedule`) |
| `world/` | The Worldbuilding pack's generator, with no card in sight: hex grid, land, climate, names, history and its chronicle, journeys; `nodes/world.rs` binds it to the cards and the Cube |
| `value_kinds.rs`, `error_value.rs`, `date_serial.rs`, `spelled.rs` | Value kinds, error values, a serial day formatted, the closed name sets that cross the wire as text |
| `nodes/` | The card bodies, one module per family (`mod.rs` routes `engine_node`; `kit.rs` the broadcasters and guards; `columnar.rs` cells on the columnar wire), `../tree/specs/computation/node-bodies.md` |

### `crates/solenoid-schedule/src/`, `crates/solenoid-parquet/src/`

| Module | Role |
|---|---|
| `calendar.rs`, `graph.rs`, `cpm.rs`, `report.rs` | The scheduling engine: working calendars, the flattened name-keyed task graph, the forward and backward passes, and what a schedule reports (checks, Mermaid, MSPDI, link text) |
| `grammar.rs`, `files.rs`, `mspdi.rs`, `gan.rs`, `xer.rs`, `xml.rs` | The predecessor grammar and the plan-file readers (Project XML, GanttProject, Primavera XER) on a small XML reader |
| `dates.rs`, `num.rs`, `tests.rs` | Day serials, JavaScript's number rules, the engine's own tests |
| `solenoid-parquet/src/lib.rs` | The desktop's Parquet reader: a file's columns as the core's frame |

---

## Tauri shell (`src-tauri/`)

```mermaid
mindmap
  root(("src-tauri/"))
    ["config: Cargo.toml,<br>tauri.conf.json"]
    ["capabilities/default.json:<br>permissions"]
    ["src/lib.rs: commands"]
    ["src/ipc.rs: read_parquet, net_fetch"]
```

| Path | What |
|---|---|
| `Cargo.toml` | Crate manifest (+ fs/dialog plugin deps, solenoid-parquet) |
| `tauri.conf.json` | Window, identifier, build hooks |
| `capabilities/default.json` | Permissions: dialog + fs read/write scoped to $HOME/\*\* + opener + window/decorum commands. Read-text also allows `.yaml`/`.yml` (mdbase schemas, bundle 24) and `fs:allow-stat` ($HOME/\*\*) backs the Vault Folder cube's created/modified columns (`statVaultFile`); `opener:allow-open-url` is widened to `obsidian://**` for Open in Obsidian (bundle 24 D). The text read / write / rename scopes name `$HOME/**/.obsidian/*.json` literally: on Unix a `**` never matches a dot-directory (the fs plugin's `requireLiteralLeadingDot` defaults true there, false on Windows), so without the entry `.obsidian/types.json` and `daily-notes.json` fail silently on Linux. `tauri.conf.json` sets `requireLiteralLeadingDot: true` (F1, 2026-11-06), so every other hidden directory (`.ssh`, `.git`, `.config`…) is closed to the webview on Windows too. Web fetches are no capability: they go through the app's own `net_fetch` command (`net.rs`, [[live-connections#HTTP]]) |
| `src/ipc.rs` | `read_parquet` (Local File's Parquet, as one columnar buffer; async on a blocking thread, a sync command would decode on the main thread and freeze the window; capped at `solenoid_parquet::MAX_CELLS`, 25 million, refused from the footer's row count before decoding) + `net_fetch` (every web fetch, `net.rs`) + `IpcError` (serializes SolError-shaped). |
| `src/lib.rs` | Plugin registration + `invoke_handler`: window commands (`open_devtools`, `set_window_border`, `toggle_fullscreen`) + `read_parquet` + `net_fetch` |
| `src/net.rs` | The web fetch: no CORS wall, a 64 MB body cap, and what someone else wrote kept off this computer and the local network by the address it resolves to, on every redirect ([[live-connections#HTTP]]) |
| `src/linux_webview.rs` | Linux only: WebKitGTK feature settings that keep cards off GPU layers, for crisp canvas zoom (`tree/specs/canvas/layout-chrome.md`) |

The web layer reaches `ipc.rs` via `src/graph/ipcBridge.ts` (`ipcInvoke`, guarded by `isDesktop()` like
`fileBridge.ts`); a Rust `Err` arrives as a tagged `SolError`. Table verbs run on the core in wasm on desktop
as on the web ([[C130]] rustCore).

---

## Docs (`docs/`)

Live docs only — one row per file. Archived material (shipped plans, condensed
rationale, point-in-time research, the dev-notes history) is indexed in
`archive/README.md`; don't duplicate its rows here.

| File | Status | Purpose |
|---|---|---|
| `README.md` | living | the docs index — start here |
| `mental-model.md` | living | how the system runs, end to end — the onboarding story |
| `architecture.md` | living | (this file) module map |
| `glossary.md` | living | the invented vocabulary |
| `dte.md` | living | the decision tree how-to — every rule (MUST + enforcing test) and settled decision is a node under `tree/decisions/` |
| `subsystem-invariants.md` | living | the index of every spec under `tree/specs/` (the mechanics, one per subsystem) |
| `dev-notes.md` | living log | open problems + the latest session digests only (history in `archive/dev-notes-history.md`) |
| `backlog.md` | living | OPEN items only (landed items are deleted) |
| `deferrals.md` | living | the deferred/parked/author-gated set, incl. Pushed-to-1.4/2.0 |
| `1.7-plan.md` | proposal | the 1.7 release plan (what `develop` holds since 1.6.2, proposed additions, release chores) |
| `2.0-plan.md` | living | the author-present flagships — release view over `v2.0/` |
| `release-notes-features.md` | living | curated feature list — release-notes source + What's-New slide content |
| `release-notes-1.6.md`, `release-notes-1.6.1.md`, `release-notes-1.6.2.md`, `release-notes-1.7.md` | release notes | GitHub release notes (1.6 through 1.6.2 shipped; 1.7 draft) |
| `socket-reference.md` | living | every socket variant in plain English (connection lists machine-checked by `socketReference.test.ts`) |
| `v2.0/` | living plans | the open build bundles — 08 transpiler, 10 sensitivity, 12 uncertain/money, 20 pages, 21 collaboration, 22 canvas at scale, 23 conditional formatting, 24 Obsidian vault, 25 Gantt, 26 workspace tree, 27 live multiplayer |
| `node-coverage.md` | living | node inventory by category (`nodeCatalog.ts` is the real source) |
| `pack-architecture.md` | authoring guide | building a pack node, input coercion, per-port promotion, restrictions (settled calls: [[B15]] leanCore) |
| `pack-composite-plans.md` | plans (parked) | queued composite-shaped pack nodes |
| `out-of-scope.md` | policy | the standing NO list |
| `android.md` | living | Android app preparation, first-build instructions, and checklist |
| `self-hosting.md` | proposal | self-hosted web build notes (routes, Web Source, deployment config) |
| `knap-upstream.md` | living | upstream `knap` bugs and API requests tracked per version bump |
| `canvas-frame-cost-findings.md` | living report | pan/zoom frame-cost measurements and Chromium mechanisms |
| `p7-walk.md` | working log | card-vs-formula empty/nothing walk rulings and evidence ledger |
| `settings-audit.md` | working draft | settings-sweep proposed blank roles for review |
| `agent-coordination.md` | parallel-session board | the live claim list; the protocol is its node |
| `archive/` | index | everything finished/inactive — see `archive/README.md` |

---

## Conventions

- **One node class per family file, one component row in `nodeRegistry.ts`,
  one catalog leaf.** `constructor.name` is the persistence type key
  (`keepNames` in vite.config.ts makes it prod-stable).
- **`extractInit` allowlist** (`INIT_FIELD_ORDER` in `nodeInit.ts`): a node's
  persistent constructor fields must be listed there or they silently don't survive
  save/load/paste.
- **Module-singleton stores** for app-wide state read by cards, chrome and the
  headless paths alike (`storeKit.ts`: `createNotifier` / `createToggleStore` /
  `createValueStore` — the last is the "one nullable open/close value"
  popup-store shape), consumed via `useSyncExternalStore`. Plain React
  context/props are fine for anything local to one tree region.
- **Composability rule**: scalars → fine-grained one-op nodes; lists/tables →
  bundled task-shaped nodes with op selectors.
- **Excel metadata lives on the node** (`nodeExcel.ts`); menus and the
  Function Reference are generated, never hand-listed.
- **Stable ids** from `crypto.randomUUID()`; loads remap ids.
- Rendering/measurement gotchas (socket boxes, measured rows, async
  `view.moveNode`, pointer-event traps): `tree/specs/canvas/react-flow-surface-contract.md`
  and `tree/specs/canvas/pointer-gestures.md`.
