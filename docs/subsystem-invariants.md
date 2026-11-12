# Solenoid: subsystem specs

The index of `../tree/specs/`, grouped by the folders the specs live in. Each spec states what its subsystem does, in enough detail to rebuild it, and names the decision leaves it serves on its first line. Read the whole spec before changing its subsystem. This page only points; it never holds mechanics.

## Start here

`../tree/specs/user-surfaces.md` maps the four places a person works (the main canvas, a composite's inner canvas, the Report overlay and Dashboard board, the object popups), how they connect, and which spec below owns each piece.

## Floors

Three specs govern whole classes of files through a `covers:` glob in their header. A file the glob matches is built to that spec and cites nothing class-wide itself.

| Spec | Governs |
|---|---|
| `../tree/specs/floors/components.md` | every React component |
| `../tree/specs/floors/node-classes.md` | every node class and op module |
| `../tree/specs/floors/stores.md` | every module-singleton store |
| `../tree/specs/floors/engineering.md` | cross-cutting code-hygiene rules (no `covers:` glob; each rule binds every file that does what it names) |
| `../tree/specs/floors/spec-prose.md` | how spec sentences are written (no `covers:` glob) |

## Computation

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/computation/compute-pass.md` | the recompute pass, calc modes, the per-node wrappers and arrival coercion | `graphCompute.ts`, `process.ts`, `passSession.ts`, `nodeBoundary.ts`, `listLiterals.ts`, `nodeRegistry.ts`, `crates/solenoid-graph/src/boundary.rs` |
| `../tree/specs/computation/controls.md` | Controls: a filter bar built in a popup, its panel a figure a pick on a Dashboard drives | `backend_verbs.rs` (`controls`), `ControlsNode`, `ControlsPopup.tsx`, `ControlsView.tsx`, `controlsNav.ts` |
| `../tree/specs/computation/edit-frame.md` | Edit Frame: cells of a computed table changed by hand, each kept as an edit found by its row's key | `nodes/edit_frame.rs`, `EditFrameNode`, `editFramePopup.ts` |
| `../tree/specs/computation/formula-language.md` | the formula grammar, operators, name resolution, dispatch, broadcasting, LAMBDA, Expression, parity measurement | `excelFormula.ts`, `excelFunctions.ts`, `formulaSignatures.ts` |
| `../tree/specs/computation/formula-functions.md` | per-function formula behavior notes across logic, math, text, dates, statistics, finance, lookup, lists, matrices, and criteria | `crates/solenoid-core/src/excel_functions.rs`, `fns_*.rs` |
| `../tree/specs/computation/shared-kernels.md` | Rust kernels shared between formula functions and card nodes (list, statistics, numeric, distribution, finance, date, text, matrix, signal, unit conversion, index) | `crates/solenoid-core/src/fns_*.rs`, `crates/solenoid-core/src/nodes/` |
| `../tree/specs/computation/excel-divergences.md` | where Solenoid answers otherwise than Excel, and where it answers as Excel where Formula.js did not, and why | `crates/solenoid-core/src/excel_functions.rs`, `fns_*.rs` |
| `../tree/specs/computation/function-records.md` | one record per function: its cases, Excel's answers beside Solenoid's, the edge grid, the Excel round trip, readiness | `fixtures/functions/`, `scripts/function-records/`, `functionRecords.ts` |
| `../tree/specs/computation/computed-columns.md` | per-row formulas on a Frame: Fx columns and the Computed Column node | `crates/solenoid-core/src/nodes/columns.rs`, `nodes/frame.ts` |
| `../tree/specs/computation/graph-core.md` | the dataflow engine and the graph walks on netcore-rs, in the one wasm module with the core: hosting the JS nodes, calling the cards on the core directly, errors and `Cancelled`, traps | `crates/solenoid-graph/`, `dataflowEngine.ts`, `engineWasm.ts` |
| `../tree/specs/computation/rust-core.md` | the Rust core in wasm: the port rule, what it carries, why nothing falls back, the rebase routine | `crates/solenoid-core/`, `engineWasm.ts`, `frameBackend.ts` |
| `../tree/specs/computation/frame-model.md` | the Frame and Cube data models, CSV/Parquet ingestion, type inference, lazy FrameRefs, and the frame store | `frame.ts`, `frameBackend.ts`, `cubeTypes.ts`, `crates/solenoid-core/src/frame_backend.rs`, `crates/solenoid-parquet` |
| `../tree/specs/computation/frame-verbs.md` | shared verb rules, static shape, core relational and reshaping verb contracts, and eager Frame/Cube verbs | `frameOps.ts`, `frameBackend.ts`, `crates/solenoid-core/src/frame_verbs.rs` |
| `../tree/specs/computation/frame-analysis-verbs.md` | analytical, optimization, scheduling, and decision-modeling verbs on Frames and Cubes (Reconcile, Decision Matrix, Choice Ladder, Solver, Earned Value, Describe, etc.) | `nodes/ladderOps.ts`, `crates/solenoid-core/src/nodes/backend_verbs.rs`, `crates/solenoid-core/src/nodes/frames.rs` |
| `../tree/specs/computation/composite-nodes.md` | composite nodes: ports, run modes, the heavy-mode hold, loops, save and load | `nodes/composite.ts`, `components/CompositeNode.tsx` |
| `../tree/specs/computation/chart-figures.md` | the values on the `chart` socket, the options string, render dispatch, surfaces and sizing, Format Controller styling, and errors | `chartValue.ts`, `nodes/chartOptions.ts`, `chartRender.tsx` |
| `../tree/specs/computation/chart-figure-catalog.md` | per-figure node contracts (Chart, XY plots, Heatmap, Record, US Map, Mermaid, etc.) and Recharts, CSS/Canvas, and Mermaid renderers | `nodes/visual.ts`, `chartView.tsx`, `chartCanvasViews.tsx`, `chartCards.tsx` |
| `../tree/specs/computation/schedule-and-gantt.md` | the tasks cube, the Schedule and Gantt nodes, plan import, the Gantt figure, dates and precision | `nodes/schedule.ts`, `nodes/gantt.ts`, `crates/solenoid-core/src/nodes/sched.rs`, `crates/solenoid-schedule`, `crates/solenoid-core/src/plan_files.rs`, `planImport.ts`, `packages/gantt-layout`, `packages/gantt-react` |
| `../tree/specs/computation/equation-solver.md` | solving a relation for any one variable | `nodes/equation.ts`, `crates/solenoid-core/src/nodes/formula.rs` |
| `../tree/specs/computation/probability-pack.md` | the Probability pack: Probability Between, A/B Test, Bootstrap | `nodes/probability.ts`, `packs/probability.ts`, `crates/solenoid-core/src/nodes/probability.rs`, `components/probabilityPlot.tsx` |
| `../tree/specs/computation/inventory-pack.md` | the Inventory pack: Reorder Planner, Reorder Point, Order Quantity, One-Time Order and their functions, and Inventory Simulator | `nodes/inventory.ts`, `packs/inventory.ts`, `crates/solenoid-core/src/nodes/inventory.rs`, `fns_packs.rs` `inventory` |
| `../tree/specs/computation/distribution-pack.md` | the Distribution Planning pack: Distribution Plan, Location Board, Plan Changes, and the years it was simulated over | `nodes/distributionPlan.ts`, `packs/distribution.ts`, `crates/solenoid-core/src/nodes/distribution_plan.rs`, `components/locationBoardView.tsx` |
| `../tree/specs/computation/bordered-grid-fill.md` | filling blank cells in a bordered grid | `fns_lists.rs` `fill_grid` |
| `../tree/specs/computation/script-sandbox.md` | running Script code in a worker | `scriptWorker.ts`, `scriptExecutor.ts`, `nodes/scriptRun.ts` |
| `../tree/specs/computation/live-connections.md` | fetched data: caching, refresh, the network gate | `connectionStore.ts`, `nodes/connection.ts`, `httpBridge.ts` |
| `../tree/specs/computation/alert-node-alerts-hud.md` | the Alert node and the Alerts HUD | `nodes/display.ts`, `alertStore.ts`, `AlertLayer.tsx` |

## Values and types

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/values/socket-lattice.md` | which sockets connect, and the wildcard ladder | `sockets.ts` |
| `../tree/specs/values/type-propagation-on-in-place-socket-retype.md` | reconciling downstream when a socket retypes in place | `fcReconcile.ts` |
| `../tree/specs/values/date-values.md` | dates as a value kind: representation, arithmetic, function classes, display | `date_values.rs`, `dateValue.ts` |
| `../tree/specs/values/unit-flow.md` | units on values and formats flowing downstream | `unitFlow.ts`, `unitBridge.ts`, `unitValue.ts` |
| `../tree/specs/values/error-values.md` | error codes, propagation and display | `errorValue.ts` |
| `../tree/specs/values/value-semantics.md` | null, NaN, infinity and errors per context, and reading an input (wired blank vs literal) | every `data()` |
| `../tree/specs/values/input-roles.md` | what a blank means per input role (data, setting, picks) and the one declaration cards and formulas read | `inputRoles.ts`, `readRole`, every `data()` |
| `../tree/specs/values/format-model.md` | the Format Controller's render pipeline, per-family controls and precision | `formatModel.ts`, `formatAnnotationStore.ts` |

## Platform

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/platform/desktop-updates.md` | the desktop app updating itself: tracks, finding a release, swapping the exe | `src-tauri/src/update.rs`, `updates.ts` |

## Documents

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/documents/save-format.md` | the saved document, the text form, loading | `persistence.ts`, `textForm.ts`, `graphValidate.ts` |
| `../tree/specs/documents/table-popup.md` | the Table popup: modes, editing, write-back, the Form view, copy and export | `components/TablePopup.tsx`, `tablePopupStore.ts` |
| `../tree/specs/documents/reports-and-notes.md` | Notes, Reports, and Knap: the body syntax, the shared value renderer, mail merge, vault writes, webpage export, and sanitization | `knapTemplate.ts`, `templateValue.ts`, `nodes/report.ts`, `nodes/annotation.ts`, `inlineRefDisplay.tsx` |
| `../tree/specs/documents/dashboards-and-html-pages.md` | Dashboards (layout, board, boxes, filters, edit mode) and data-bound HTML Page nodes | `nodes/dashboard.ts`, `DashboardOverlay.tsx`, `dashboardLayout.ts`, `HtmlPageNode.tsx`, `HtmlPageOverlay.tsx` |
| `../tree/specs/documents/addressable-model.md` | node names and name-addressed references | `nodeNameStore.ts`, `nodeNaming.ts` |
| `../tree/specs/documents/per-doc-autosave-persistence.md` | per-document autosave slots | `documentStore.ts` |
| `../tree/specs/documents/workspace-tree.md` | the Navigator's tree of folders and documents, their files on disk, changes made outside the app, files opened from the system | `WorkspaceTree.tsx`, `desktopDocs.ts`, `src-tauri/src/docs.rs` |
| `../tree/specs/documents/inline-literal-maps.md` | values edited on a card, and which classes restore them | node classes, `persistence.ts` |
| `../tree/specs/documents/literal-input-editors.md` | the table popup as the editor for literal sources | `TablePopup.tsx`, `columnHeadControls.tsx` |
| `../tree/specs/documents/graph-load-teardown-performance.md` | building and tearing down a large graph | `persistence.ts` `rebuildGraph`, `flow/FlowCanvas.tsx` |

## Canvas

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/canvas/react-flow-surface-contract.md` | what React Flow owns, sub-flows, cables, sockets, overlays, ghost cables, and drag/load performance | `flow/*` |
| `../tree/specs/canvas/canvas-interactions.md` | canvas selection, context menus, keyboard shortcuts, deletion, copy and paste, Format Controller docking, isolate mode, and undo history | `flow/selectionMirror.ts`, `flow/flowHistory.ts`, `graphDelta.ts`, `isolate.ts`, `canvasActions.ts` |
| `../tree/specs/canvas/pointer-gestures.md` | pinch, pan, drag and their priority (with `tree/specs/canvas/touch-gestures.md`) | `pointerGesture.ts`, `flow/flowPinch.ts`, `flow/flowTouchPan.ts` |
| `../tree/specs/canvas/html-in-canvas.md` | the HTML-in-Canvas gesture layer | `htmlCanvasRenderer.ts`, `HtmlCanvasLayer.tsx` |
| `../tree/specs/canvas/cable-rendering-knobs.md` | cable shapes, ribbons and the walk router | `cablePaths.ts`, `flow/FlowCableEdge.tsx` |
| `../tree/specs/canvas/drawn-cables.md` | annotation cables drawn by hand | `drawnCables.ts`, `DrawnCableLayer.tsx` |
| `../tree/specs/canvas/auto-arrange-tidy.md` | Tidy and Cleanup | `tidyArrange.ts` |
| `../tree/specs/canvas/group-expand-push.md` | how expanding a group moves its neighbors | `groupPush.ts`, `groupPushCore.ts` |
| `../tree/specs/canvas/group-collapse.md` | what a collapsed group shows and hides | `groupCollapse.ts` |
| `../tree/specs/canvas/standoffs.md` | standoff constraints and their solver | `standoffs.ts`, `standoffSolver.ts`, `StandoffLayer.tsx` |
| `../tree/specs/canvas/conduit-lane-faces.md` | Conduit lane geometry | Conduit components |
| `../tree/specs/canvas/resizable-content-nodes.md` | cards whose content the user resizes | Conduit, Display |
| `../tree/specs/canvas/input-cable-pruning.md` | dropping cables before their sockets go | `components/cablePrune.ts` |
| `../tree/specs/canvas/composite-drill-in-mount-lifecycle.md` | opening and leaving a composite's inner canvas | `flow/FlowCompositeOverlay.tsx`, `flow/drillStack.ts` |
| `../tree/specs/canvas/add-menu.md` | the Add menu tree, search rows and scoring | `AddNodeMenu.tsx`, `catalogSearch.ts`, `nodeOps.ts` |
| `../tree/specs/canvas/config-popups.md` | when a card edits its configuration in a popup, what its face still shows (the step-list summary), and the popup kit's design | `RulesPopup.tsx`, `SolverLimitsPopup.tsx`, `QueueRulesPopup.tsx`, `PivotEditorPopup.tsx` |
| `../tree/specs/canvas/layout-chrome.md` | where every bar and floating overlay sits, and what its offsets derive from | `Header.tsx`, `chromeBottom.ts`, the chrome CSS |
| `../tree/specs/canvas/touch-gestures.md` | the inventory of every pointer and touch gesture per device | `flow/*`, `pointerGesture.ts` |
| `../tree/specs/canvas/palette-and-theme.md` | palettes, slots, the neutral chrome ramp, document and report palettes, the accent and light or dark theme | `palette.ts`, `appTheme.ts`, `themeVars.ts` |
| `../tree/specs/canvas/command-palette.md` | the Command Palette: what it lists, search, and AI mode | `CommandPalette.tsx` |
| `../tree/specs/canvas/outline-panel.md` | the Navigator list: tree, filters, sorting, focusing | `OutlinePanel.tsx` |
| `../tree/specs/canvas/pinned-cards.md` | what a pin is, the HUD list, the pinned-cards switcher and its layout | `pinStore.ts`, `PinSwitcher.tsx`, `pinLayout.ts`, `components/PinLayer.tsx` |

## Bleeding edge

These specs live only on the bleeding-edge branch.

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/bleeding-edge/branch.md` | the branch: the generator, its dependencies, its checks, and how an agent works there | `.github/bleeding-edge/bleeding-edge.mjs`, `.github/workflows/bleeding-edge.yml` |
| `../tree/specs/bleeding-edge/platform-features.md` | the web-platform features the branch uses, what each replaced, which engines lack it, whether it's ready to port, and the candidates | this branch's `Edge:` commits |
| `../tree/specs/bleeding-edge/dependency-fixes.md` | what the newest dependencies broke, how each was fixed, and when a fix is ready to port | this branch's `Fix:` commits |
| `../tree/specs/bleeding-edge/rust-1-100.md` | Rust 1.100 read against the crates: what the branch uses, what was measured and left, what is open, and how it goes to a work branch | this branch's `Edge:` commits of 2026-11-12, `.github/bleeding-edge/rust-1.100-sweep.py`, `crates/solenoid-core/tests/alloc_probe.rs` |

## Integrations

| Spec | Subsystem | Main code |
|---|---|---|
| `../tree/specs/integrations/obsidian-plugin.md` | Solenoid Properties, the Obsidian plugin | `obsidian-plugin/` |
| `../tree/specs/integrations/vault-bridge.md` | VaultBridge: the cards and processes between a document and a vault | `obsidianWrite.ts`, `frontmatterPatch.ts` |
| `../tree/specs/integrations/vault-read.md` | Vault Read: a folder of notes as one Cube, the body's tasks, tables and inline fields included | `vaultCube.ts`, `noteBody.ts`, `dailyNotesConfig.ts` |
| `../tree/specs/integrations/mcp-server.md` | the Claude plugin: its launcher, the channel to the running app, the tools, and what a run can reach | `src/graph/agent/`, `scripts/launcher.ts` |
| `../tree/specs/integrations/tasknotes.md` | TaskNotes: reading tasks, events and counts, and Write Tasks | `taskNotesApi.ts`, `nodes/taskNotes.ts` |
