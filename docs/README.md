# Docs index

Solenoid's `docs/` folder — the WORKING set only. `CLAUDE.md` (repo root) is always
loaded and is the source of truth for standing rules; this index maps everything
else. Finished docs (shipped plans, resolved scoping, point-in-time research, the
dev-notes per-item history) live in `archive/` — see `archive/README.md`.

## Start here (new agent, in this order)

1. **`../CLAUDE.md`** — standing orders (branch, verification, doc duty) and the
   pointer map; every mechanism lives in the docs below.
2. **`mental-model.md`** — how the system RUNS, end to end (the React Flow view over
   the headless graph model, the compute path, types, frames, display, save/load).
   The story the reference docs assume you know.
3. **`glossary.md`** — the invented vocabulary (Conduit, Standoff, FrameRef, unit
   flow…) plus the author's names for the on-screen chrome. Read before the
   deep-dive docs or their terms won't parse.
4. **`architecture.md`** — the file map: where things live.
5. **`dte.md`** — the decision tree: every NORMATIVE rule (what must remain true, and
   the test that enforces it) and every settled decision (the WHY and what would
   reverse it) is a leaf under `../tree/decisions/`. Read the governing leaf before touching
   sockets, formula names or value handling, or proposing anything that touches a
   settled call.

Pointer hygiene is machine-checked: `docsPointers.test.ts` fails CI on a dead
`.md` citation anywhere in the live docs, a live doc missing from this index, an
archived doc missing from the archive index, a routing-table code file that
no longer exists, or a routing-table row pointing into `archive/` — nothing live
is parked there.

## Reference (read the relevant section before touching a subsystem)

- **`subsystem-invariants.md`**: the index of every spec in `../tree/specs/` (the mechanics, one per
  subsystem, in folders), including the chrome map (`layout-chrome`), the gesture inventory
  (`touch-gestures`), the FC format model (`format-model`) and the null/NaN/error semantics with
  "Reading an input" (`value-semantics`). Read the relevant spec before touching a subsystem.
- **`socket-reference.md`** — every socket variant in plain English: what each
  carries, its glyph/color, what connects in, what is blocked, what it reaches,
  and what the coercion boundary does on arrival. Generated lists — regenerate
  with `scripts/socket-inventory.ts`.
- **`node-coverage.md`** — the node inventory + the arity/labeled-slots rules;
  `nodeCatalog.ts` is the real source of truth.
- **`knap-upstream.md`** — the `knap` bugs (with repros) and API asks found
  integrating it, each with the workaround it would retire, re-verified on every
  bump. The list to file upstream.
- **`../tree/specs/computation/excel-divergences.md`** — where Solenoid answers otherwise
  than Excel, and where it answers as Excel where Formula.js did not, and why. Read before
  changing one of those functions.
- **`../tree/specs/floors/engineering.md`** — the cross-cutting code-hygiene rules: overrides on
  the declaration, generated name lists, one implementation per gating metric, `every` for
  completeness, the graph-free formula path, lazy heavy libraries.
- **`pack-architecture.md`** — the pack authoring guide (framework BUILT); the settled
  calls are [[B15]] leanCore and its children.
- **`pack-composite-plans.md`** — queued composite-shaped pack nodes; the pack program
  is `archive/1.4-plan.md` E3 (Materials & Mechanical content) + `2.0-plan.md` Arc 7 (the
  composite pack shape + distribution).
- **`release-notes-features.md`** — the curated selling list / What's-New source for
  1.6 and its patch releases (1.6.1 on top), with the bar for what earns a spot.
- **`release-notes-1.6.md`** — the GitHub release notes for 1.6, in 1.5's shape.
- **`release-notes-1.6.1.md`** — the GitHub release notes for 1.6.1, in 1.6's shape.
- **`release-notes-1.6.2.md`** — the GitHub release notes for 1.6.2 (shipped 2026-11-13).
- **`release-notes-1.7.md`** — the GitHub release notes for 1.7, a DRAFT (2026-12-02) for the author to edit before the release.
- **`android.md`** — the Android app: what is prepared, the first build on the author's
  machine, and what to check then.
- **`out-of-scope.md`** — the standing NO list.
- **`self-hosting.md`** — proposed: a company hosting the web build, reading its workbooks from SharePoint or its own
  server (the routes, what Web Source needs, the deployment config, open questions). For the engineering team.
- **`dte.md`** — decision provenance: the vendored DTE tool (`tools/dte.py`), Solenoid's
  ring map and everyday commands. Read before creating or changing a decision leaf;
  `python3 tools/dte.py validate` must print `OK` before you finish.

## Work queue (forward-looking — verify against code; these rot)

- **`needs-author.md`** — the open items that wait on the author: questions, things to look at, things only they can do.
- **`queue/`** — OPEN items an agent can do, one file per line of work (`../playbook/README.md` § Lines), so two runs
  never hold the same file.
- **`backlog.md`** — the queue's index, what nobody has sorted yet, and the leaves the code breaks; **the single source of truth for tasks.**
  Landed items get DELETED (git + digests are the record). The next release's cut is in `1.7-plan.md`
  and the 2.0 arcs are in `2.0-plan.md`. The author's open calls,
  the risks and the release tail live here.
- **`canvas-frame-cost-findings.md`** — the 2026-10 canvas frame-cost report: what a pan/zoom
  frame costs, the source-verified Chromium mechanisms, what shipped (desktop pan layer, socket
  handle), what was reverted or rejected, and the open candidates (cables, minimap).
- **`deferrals.md`** — the parked set WITHOUT a plan (reopen-only, trigger-gated,
  parked bugs and features), with the notes needed to reopen each. Planned items live
  in `2.0-plan.md`, never here too.
- **`1.7-plan.md`** — the 1.7 release plan (PROPOSAL 2026-12-02, awaiting the author's cut): what
  `develop` already holds since v1.6.2, what is proposed before the release, and the release chores.
- **`p7-walk.md`** — the author's P7 walk (card vs formula on each kind of nothing), one case at a
  time: the rulings, the open questions and the evidence ledger; archives when P7 lands.
- **`2.0-plan.md`** — the 2.0 release plan (PROPOSAL 2026-09-01): the arcs that change
  what a document is — pages, collaboration (accounts / cloud saves / multiplayer), the
  Excel transpiler, conditional formatting, canvas at scale, value-model extensions,
  packs, Gantt — plus the cross-cutting prerequisites (save-format freeze, trust on
  open, updater, the web-target decision) and the decisions it reopens.
- **`v2.0/`** — the live plan bundles: 08 Excel transpiler, 10 decision sensitivity,
  12 uncertain/money, 20 pages, 21 collaboration, 22 canvas at scale, 23 conditional
  formatting, 24 Obsidian vault, 26 workspace tree, 27 live multiplayer; 25 Gantt is BUILT (2026-09-12) and stays live
  as the engine + figure spec. 16 widget nodes is archived; the built bundles
  are deleted; see `v2.0/README.md`.
- **`dev-notes.md`** — session DIGESTS + open problems only; per-item history in
  `archive/dev-notes-history.md`.
- **`settings-audit.md`** — the settings sweep's proposed roles for review ([[D86]] blankRoles); archived once
  the sweep lands.

## Process

- **`../playbook/README.md`** — how work runs here, by the author's Toroid framework: which files make up each of its 13
  areas, who made what, what ratifying means, and the chains agents run, one file each in `../playbook/chains/`.
- **`../CLAUDE.md`** — the standing orders for a model working here, and **`../.claude/skills/`** — how to do the
  recurring jobs (add a card, build a graph, screenshot one, film). `docsPointers.test.ts` checks the files, scripts
  and code names they cite.
- **`agent-coordination.md`** — the live claim board for parallel sessions; the protocol is the leaf it cites.

---

## Code → spec routing (grep your file here before editing)

The per-FILE version of the cheat-sheet below. Files listed here carry no prose comment
pointers by design (`../tree/specs/floors/engineering.md` § Comments) — this table IS the pointer; the one line a
file may carry is its `[[ID]]` citation, which `python3 tools/dte.py trace <file>` follows to the
governing leaves. Editing a listed file without reading its docs is how recorded negative
results get retried and settled rulings relapse.

| Code | Governing docs |
|---|---|
| `tree/decisions/**`, `tools/dte.py`, `tests/graph/rules.test.ts` | `dte.md`; `../dte-rules/` (DTE's own SPEC, CLAUDE, README, ADOPTING, DECISIONS) |
| `groupCollapse.ts`, `flyToNode.ts` | [[C88]] collapsedGroupCard; `../tree/specs/canvas/group-collapse.md` |
| `AddNodeMenu.tsx`, `catalogSearch.ts`, `nodeOps.ts` | `../tree/specs/canvas/add-menu.md`; [[B16]] oneFormulaSurface |
| `FunctionReference.tsx`, `CardReference.tsx`, `FolderPage.tsx`, `ExcelCoverage.tsx`, `FunctionReference.css` | `../tree/specs/canvas/layout-chrome.md` (the Reference panel); `../DESIGN.md` § the Tinted-Box Rule and the Accent-Mix Ladder |
| `nodeExcel.ts`, `excelSections.ts`, `formulaCards.ts`, `catalogTags.ts` | `../tree/specs/computation/excel-divergences.md` § The parity mark; `../tree/specs/canvas/add-menu.md` (tags); [[B16]] oneFormulaSurface |
| `emptySlots.ts`, `crates/solenoid-core/data/call_traits.json` (`blanks`) | `../tree/specs/values/input-roles.md` § Empty slots, § Placeholders; [[D96]] emptySlotShowsItsValue |
| `nodes/equation.ts`, `crates/solenoid-core/src/nodes/formula.rs` (Equation) | [[equation-solver]]; `../tree/specs/computation/equation-solver.md` |
| `nodes/probability.ts`, `packs/probability.ts`, `crates/solenoid-core/src/nodes/probability.rs`, `components/ProbabilityBetweenNode.tsx`, `AbTestNode.tsx`, `BootstrapNode.tsx`, `probabilityPlot.tsx` | `../tree/specs/computation/probability-pack.md`; [[B15]] leanCore |
| `nodes/inventory.ts`, `packs/inventory.ts`, `crates/solenoid-core/src/nodes/inventory.rs`, `reorder.rs`, `components/ReorderPlannerNode.tsx`, `CoverageBars.tsx`, `InventorySimulatorNode.tsx`, `InventoryNodes.tsx`, `InventoryRulesPopup.tsx`, `StockStrip.tsx`, `inventoryRulesStore.ts` | `../tree/specs/computation/inventory-pack.md`; `../tree/specs/canvas/config-popups.md`; [[B15]] leanCore |
| `nodes/distributionPlan.ts`, `packs/distribution.ts`, `crates/solenoid-core/src/nodes/distribution_plan.rs`, `components/DistributionNodes.tsx`, `LocationBars.tsx`, `locationBoardView.tsx`, `locationBoardLayout.ts`, `supplyStatus.ts` | `../tree/specs/computation/distribution-pack.md`; [[C100]] chartIsAValue; [[B15]] leanCore |
| `semanticZoomStore.ts` | [[A1]] visualGraphCalculator; `../tree/specs/canvas/react-flow-surface-contract.md` § Semantic zoom |
| `htmlCanvasRenderer.ts`, `rasterAtlas.ts`, `zoomSettle.ts`, `HtmlCanvasLayer.tsx`, `hic*.ts` | [[html-in-canvas]]; `../tree/specs/canvas/html-in-canvas.md`; [[A1]] visualGraphCalculator |
| `pointerGesture.ts`, `nodePress.ts`, `flow/flowPinch.ts`, `flow/flowTouchPan.ts` | [[touch-gestures#Standing rules]]; `../tree/specs/canvas/pointer-gestures.md` |
| `flow/FlowSurface.tsx`, `flow/FlowCanvas.tsx`, `flow/flowModel.ts`, `flow/flowView.ts`, `view.ts`, `canvasCommands.ts` | [[B3]] sameNodeEverywhere; `../tree/specs/canvas/react-flow-surface-contract.md`, `../tree/specs/canvas/canvas-interactions.md`; [[A1]] visualGraphCalculator |
| `flow/selectionMirror.ts`, `isolate.ts`, `isolateStore.ts`, `canvasActions.ts`, `canvasContextMenu.ts` | [[C52]] visibleSelection; `../tree/specs/canvas/canvas-interactions.md`; [[A1]] visualGraphCalculator |
| `flow/flowHistory.ts`, `flow/flowHistoryDigest.ts`, `graphDelta.ts` | [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]]; `../tree/specs/canvas/canvas-interactions.md` § Undo history |
| `graphCompute.ts`, `process.ts`, `editReach.ts`, `passSession.ts`, `calcModeStore.ts`, `nodeBoundary.ts`, `listLiterals.ts`, `nodeRegistry.ts`, `crates/solenoid-graph/src/boundary.rs`, `session.rs`, `pass.rs` (the pass and the input boundary) | `../tree/specs/computation/compute-pass.md`; [[C23]] calcModes; `../tree/specs/values/error-values.md` |
| `flow/FlowCableEdge.tsx`, `flow/FlowSocketHandle.tsx`, `NodeSocket.tsx`, `NodeCard.tsx` | [[B3]] sameNodeEverywhere; `../tree/specs/canvas/react-flow-surface-contract.md`; [[A1]] visualGraphCalculator; `../DESIGN.md` § Cards |
| `connectionStore.ts`, `httpBridge.ts`, `src-tauri/src/net.rs`, `dataProviders.ts`, `crates/solenoid-core/src/providers.rs`, live-source fetch | [[C23]] calcModes; `../tree/specs/computation/live-connections.md` |
| `roadProvider.ts`, `providers.rs` (`road_*`, `osrm_table`), the Road Routes node in `nodes/connection.ts` | `../tree/specs/computation/live-connections.md` § Service providers |
| `crates/solenoid-core/src/xlsx.rs`, `fixtures/xlsx/`, the workbook read in `nodes/connection.ts` | `../tree/specs/computation/live-connections.md` § Excel workbooks |
| `deploymentConfig.ts`, `public/solenoid.config.json` | `../tree/specs/computation/live-connections.md` § The network gate; `self-hosting.md` |
| `flyToNode.ts`, any camera `zoomAt` caller | [[C88]] collapsedGroupCard; `../tree/specs/canvas/group-collapse.md` (camera targets) |
| `activeGraph.ts` | [[C77]] compositeIsSubgraph; `../tree/specs/canvas/composite-drill-in-mount-lifecycle.md` (canvas-substitution seam) |
| `fns_lists.rs` `fill_grid` | [[C102]] gridFillThenForecast; `../tree/specs/computation/bordered-grid-fill.md` |
| `excel_functions.rs`, `fns_*.rs` (an answer that differs from Excel) | `../tree/specs/computation/excel-divergences.md` (why each one differs) |
| `excel_formula.rs` `apply_op` scalar operators | `../tree/specs/computation/formula-language.md` § Scalar operators |
| `nodes/matrix.ts` Table Input parse, `TablePopup.tsx`, `TableCards.tsx`, `cardLayout.ts` | [[C58]] tableInputRawText (raw text is the stored truth); `../tree/specs/documents/table-popup.md` |
| `palette.ts`, `appTheme.ts`, `themeVars.ts`, `scripts/palette-diagrams.ts` | `../tree/specs/canvas/palette-and-theme.md`; `../DESIGN.md` § Tertiary (Typed Socket Palette) |
| `CommandPalette.tsx` | `../tree/specs/canvas/command-palette.md` |
| `OutlinePanel.tsx` | `../tree/specs/canvas/outline-panel.md` |
| `pinStore.ts`, `pinActions.ts`, `PinSwitcher.tsx`, `pinLayout.ts`, `pinLinks.ts`, `cardFace.ts`, `components/PinLayer.tsx` | `../tree/specs/canvas/pinned-cards.md` |
| `cableWalk.ts`, `CableWalkPill.tsx` | `../tree/specs/canvas/canvas-interactions.md` § Walking the cables |
| `WorkspaceTree.tsx`, `workspacePreview.ts` | [[C132]] workspaceTree; `../tree/specs/documents/workspace-tree.md` |
| `cablePaths.ts`, `ribbonCable.ts`, `conduitTrace.ts`, `crates/solenoid-graph/src/conduit.rs` | [[A1]] visualGraphCalculator, [[C10]] socketLattice; `../tree/specs/canvas/cable-rendering-knobs.md` |
| `groupPush.ts`, `groupPushCore.ts`, `groupLogic.ts` | [[group-expand-push]], [[group-expand-push#Who is a member]], [[A1]] visualGraphCalculator; `../tree/specs/canvas/group-expand-push.md` |
| `standoffSolver.ts`, `standoffs.ts` | [[standoffs#The solver runs last]]; `../tree/specs/canvas/standoffs.md` |
| `drawnCables.ts`, `drawnCablePath.ts`, `components/DrawnCable*.tsx` | `../tree/specs/canvas/drawn-cables.md` |
| `tidyArrange.ts` (ELK), `nodeSize.ts` | [[A1]] visualGraphCalculator, [[group-expand-push#LayoutFx]]; `../tree/specs/canvas/auto-arrange-tidy.md` |
| `errorValue.ts`, `valueKinds.ts` | `tree/specs/values/value-semantics.md`; [[C24]] arraySemantics; `../tree/specs/values/error-values.md` |
| `inputRoles.ts`, `readRole` (`nodes/shared.ts`) | `../tree/specs/values/input-roles.md`; [[D86]] blankRoles |
| `fcReconcile.ts`, `fcFacts.ts`, `crates/solenoid-graph/src/fc.rs`, `settleFacts.ts`, `crates/solenoid-graph/src/settle.rs`, in-place socket retype | [[B11]] maximalMerge; `../tree/specs/values/type-propagation-on-in-place-socket-retype.md` |
| `unitFlow.ts`, `annotationFacts.ts`, `crates/solenoid-graph/src/annotate.rs`, `unitBridge.ts`, `unitValue.ts`, `crates/solenoid-graph/src/boundary.rs` (the unit boundary), `crates/solenoid-core/src/unit_*.rs` | `../tree/specs/values/unit-flow.md`; [[C25]] firstClassUnits |
| `formatModel.ts`, `formatController.ts`, FC controls, `dataBar.ts` and `DataBar.tsx` (a number column's Bar and Tint) | `tree/specs/values/format-model.md` |
| `alertStore.ts` | [[alert-node-alerts-hud#When it fires]]; `../tree/specs/computation/alert-node-alerts-hud.md` |
| `nodeNameStore.ts` | [[B16]] oneFormulaSurface; `../tree/specs/documents/addressable-model.md` |
| `persistence.ts`, `textForm.ts`, `crates/solenoid-graph/src/text_form.rs`, `graphValidate.ts`, `fileSession.ts` | [[save-format#A save loses nothing quietly]]; `../tree/specs/documents/save-format.md` (names: `../tree/specs/documents/addressable-model.md`) |
| `documentStore.ts`, `documentStoreCore.ts` | [[save-format#A save loses nothing quietly]]; `../tree/specs/documents/per-doc-autosave-persistence.md` |
| `persistence.ts` (load gate, literal maps), `literalFields.ts`, `crates/solenoid-core/src/nodes/fields.rs`, `components/inlineInput.tsx` (`KeyedField`, `LogicalCheck`), `ExtensibleInputs.tsx`, `PairedExtensibleInputs.tsx` | [[C28]] literalsIffEditable; `../tree/specs/documents/inline-literal-maps.md` (§ One field per input, § Wildcard slots) |
| `components/CollapsedCell.tsx` + `.css`, `NodeShell cellCollapse` | `../tree/specs/floors/components.md` § Card chrome (Cell collapse) |
| `components/IconFace.tsx` + `.css`, `components/opIcons.tsx`, `NodeShell iconCollapse` | `../tree/specs/floors/components.md` § Card chrome (Icon collapse) |
| `flow/FlowCompositeOverlay.tsx`, `flow/drillStack.ts`, drill-in lifecycle | [[C77]] compositeIsSubgraph; `../tree/specs/canvas/composite-drill-in-mount-lifecycle.md` |
| `sockets.ts`, `crates/solenoid-graph/src/lattice.rs`, `trueAnyAdopt.ts` | `../tree/specs/values/socket-lattice.md` (the spec); `socket-reference.md`; [[C10]] socketLattice |
| `nodes/cube.ts` | [[C10]] socketLattice; `../tree/specs/values/socket-lattice.md` (the Cube is the recursive lattice supremum) |
| `knapTemplate.ts`, `templateValue.ts`, `nodes/report.ts`, `nodes/annotation.ts` NoteNode.data, `components/useKnapRender.ts`, `ReportOverlay.tsx`, `reportExport.ts` | `../tree/specs/documents/reports-and-notes.md`; [[C68]] knapIsTheDocumentSyntax; `knap-upstream.md` (which workarounds are upstream bugs) |
| `nodes/dashboard.ts`, `DashboardNode.tsx`, `DashboardOverlay.tsx`, `dashboardStore.ts`, `dashboardLayout.ts`, `HtmlPageNode.tsx`, `HtmlPageOverlay.tsx` | `../tree/specs/documents/dashboards-and-html-pages.md`; [[C68]] knapIsTheDocumentSyntax |
| `nodes/composite.ts`, `compositeLogic.ts`, `components/CompositeNode.tsx` | `../tree/specs/computation/composite-nodes.md`; [[C77]] compositeIsSubgraph, [[C23]] calcModes |
| `nodes/visual.ts`, `nodes/chartOptions.ts`, `components/chartView.tsx`, `components/chartRender.tsx`, `chartCore.ts`, `chartCanvasViews.tsx`, `figureRoom.ts`, `combineSmall.ts`, `CombinedPanel.tsx`, `MoreButton.tsx`, `SeriesLegend.tsx`, `ChartExpandButton.tsx`, `expandFigure.ts`, `ChartPopup.tsx`, `usMapView.tsx`, `geo/usMapLegend.ts`, `chartCards.tsx`, `ladderView.tsx`, `ladderLayout.ts`, `ladderNav.ts` | `../tree/specs/computation/chart-figures.md`; `../tree/specs/computation/chart-figure-catalog.md`; [[C100]] chartIsAValue, [[C96]] chartOptionsAreMatplotlib |
| `nodes/script.ts`, `nodes/scriptRun.ts`, `nodes/scriptCoerce.ts`, `scriptWorker.ts`, `scriptExecutor.ts`, `jsSyntax.ts`, `components/JsEditor.tsx`, `components/ScriptPopup.tsx` | [[script-sandbox]]; `out-of-scope.md` §4 (the bounded form); `../tree/specs/computation/script-sandbox.md` |
| `excelFunctions.ts`, `excelFormula.ts`, `formulaSignatures.ts`, `crates/solenoid-core/src/excel_formula.rs`, `eval.rs`, Expression/LAMBDA | `../tree/specs/computation/formula-language.md`; `../tree/specs/computation/formula-functions.md`; `../tree/specs/computation/shared-kernels.md`; `../tree/specs/computation/excel-divergences.md`; the formula-surface nodes (`python3 tools/dte.py tree --under B16`) |
| `crates/solenoid-core/src/relative_date.rs` (relative date phrases), `DateEntry.tsx` | [[C44]] dateSerials; `../tree/specs/computation/shared-kernels.md` § Date kernels |
| A card body in `crates/solenoid-core/src/nodes/` that shares a formula function's kernel, `fns_packs.rs` over `nodes/packs.rs`, `nodes/dateSerial.ts`, `nodes/convertUnits.ts` (+ the generated `convert_units.rs`), a family's `nodes/*Ops.ts` vocabulary, `packs/*Formulas.ts` — and ANY new shared node↔formula module | [[C17]] shareImpl (one impl, two surfaces); `../tree/specs/computation/shared-kernels.md` |
| `crates/solenoid-core/src/nodes/columns.rs`, `ComputedColumnNode`, Frame Input and Cube Input Fx columns | [[C22]] rowFormulaRefs, [[C54]] noPerCellFormulas; `../tree/specs/computation/computed-columns.md` |
| Cube Input's typed columns (`crates/solenoid-core/src/nodes/cube_source.rs`, `parseCubeSource`, `typedCubeCell`), `cubeTypes.ts`, `cubeEditCell.tsx`, `CellKindMenu.tsx` | [[frame-model#The Cube value]]; `../tree/specs/computation/frame-model.md` § The Cube value, `../tree/specs/documents/table-popup.md` § Editing a Cube Input |
| `SPARKLINE` (`sparkline` in `crates/solenoid-core/src/fns_lists.rs`), picture cells (`cellImageSrc`, `CellImage`) | [[formula-functions#Lists]], [[engineering#Untrusted content]]; `../tree/specs/computation/formula-functions.md` § Lists, `../tree/specs/documents/table-popup.md` § Formatted and Source |
| `planImport.ts`, `planTypes.ts`, `nodes/schedule.ts`, `nodes/gantt.ts`, `packages/*`, `crates/solenoid-schedule`, `plan_files.rs` | `../tree/specs/computation/schedule-and-gantt.md` (the tasks cube, the nodes, the figure, dates and precision); `node-coverage.md` § Schedule and § Gantt (what stands); `v2.0/25-gantt.md` § 4.1 (the one rule); [[C69]] ganttPackages, [[C70]] oneScheduleRule, [[C71]] noBarEditing |
| `crates/solenoid-graph/`, `graphEditor.ts`, `graphModel.ts`, `dataflowEngine.ts` | `../tree/specs/computation/graph-core.md`; [[C130]] rustCore |
| `crates/solenoid-core/src/nodes/`, `nodeOnCore.ts`, `heldValues.ts`, `scripts/freeze-nodes.mjs`, `fixtures/core/nodes/` | `../tree/specs/computation/node-bodies.md`; [[C130]] rustCore |
| `crates/solenoid-core/`, `engineWasm.ts`, `engineWasm/`, `scripts/build-wasm.mjs` | `../tree/specs/computation/rust-core.md`; [[C130]] rustCore, [[D99]] rustIsSpec |
| `ControlsNode` and `TimelineNode` (`nodes/control.ts`), `ControlsNode.tsx`, `TimelineNode.tsx`, `ControlsPopup.tsx`, `ControlsView.tsx`, `controlsNav.ts`, `numberControl.ts`, `controlsEditorStore.ts`, `control_numbers.rs`, `controls` and `timeline` in `backend_verbs.rs` | [[C100]] chartIsAValue; `../tree/specs/computation/controls.md` |
| `nodes/edit_frame.rs`, `EditFrameNode` and `EditFrameComponent` (`nodes/frame.ts`, `FrameNodes.tsx`), `editFramePopup.ts` | `../tree/specs/computation/edit-frame.md` (a row's key, applying an edit, stale and settled edits, the Edits table, the edit list, the popup) |
| `frameOps.ts`, `frameBackend.ts`, `binaryCells.ts`, `frame.ts`, `frameShape.ts`, `nodes/frame.ts`, `nodes/ladderOps.ts`, `crates/solenoid-core/src/frame_verbs.rs`, `join_report.rs`, `components/JoinNote.tsx`, `frame_backend.rs`, `binary.rs`, `crates/solenoid-parquet` | `../tree/specs/computation/frame-model.md`; `../tree/specs/computation/frame-verbs.md`; `../tree/specs/computation/frame-analysis-verbs.md`; [[C130]] rustCore |
| `csv.ts`, `csvDelimiter.ts`, `textDecode.ts` (and the core's `csv` module) | `../tree/specs/computation/frame-model.md` § Reading CSV text; [[engineering#Untrusted content]] |
| `nodeOps.ts`, any `op` field, `OpSelect`/`ArgSelect`/`SegToggle`/`OpToggle` | [[C26]] opArgDistinct; `../DESIGN.md` § Op pickers; `node-coverage.md` |
| `CycleButton.tsx`, `colType.css` (the type button and its hold flyout) | `../tree/specs/documents/inline-literal-maps.md` § Explicit kind display; `../DESIGN.md` § Op pickers |
| `nodeCatalog.ts` | `node-coverage.md`; [[B16]] oneFormulaSurface (eliminated functions stay eliminated) |
| any `.css`, any visual change | `../DESIGN.md` |
| any bar/overlay position or z-index | `tree/specs/canvas/layout-chrome.md` |
| `RulesPopup.tsx`, `RulesPopup.css`, `SolverLimitsPopup.tsx`, `QueueRulesPopup.tsx`, `solverLimitsStore.ts`, `queueRulesStore.ts` | `tree/specs/canvas/config-popups.md` |
| `WindowControls.tsx`, `desktopFrame.css`, the window setup in `src-tauri/src/lib.rs` | `tree/specs/canvas/layout-chrome.md` § Desktop window frame |
| `isAndroidApp`, `src-tauri/capabilities/android.json`, `scripts/android-prep.mjs` | `android.md` |
| `desktopDocs.ts`, `diskFiles.ts`, `graphMerge.ts`, `outsideChange.ts`, `outsideTrust.ts`, `removeDocuments.ts`, `openData.ts`, `src-tauri/src/docs.rs`, `src-tauri/src/open_with.rs` | [[D103]] folderOnDisk; `../tree/specs/documents/workspace-tree.md` |
| `pickedFiles.ts` | `../tree/specs/computation/live-connections.md` § A file outside the data folder |
| `updates.ts`, `src-tauri/src/update.rs`, `.github/workflows/desktop-build.yml` | `../tree/specs/platform/desktop-updates.md` |
| `obsidianWrite.ts`, `frontmatterPatch.ts`, `obsidianTypes.ts`, `pluginColumnTypes.ts` | `../tree/specs/integrations/vault-bridge.md` (VaultBridge Nodes and VaultBridgeFx: which spec governs each), under [[B1]] obsidianBet |
| `vaultCube.ts`, `noteBody.ts`, `dailyNotesConfig.ts`, the Vault Folder node in `nodes/connection.ts` | `../tree/specs/integrations/vault-read.md` (which notes are read, the file columns, how a property column gets its shape and type, and the body as data: tasks, tables and inline fields), under [[B1]] obsidianBet |
| `src/graph/agent/`, `scripts/launcher.ts`, `src-tauri/src/agent.rs`, `crates/solenoid-channel`, `graphDefaults.ts`, `freeSpot.ts`, `scripts/agent-edit-rig.mjs`, `scripts/cli.ts`, `scripts/claude-plugin/`, `scripts/build-claude-plugin.mjs` | `../tree/specs/integrations/mcp-server.md` (the tools, and what a run can reach), under [[B13]] aiInScope |
| `taskNotesApi.ts`, `nodes/taskNotes.ts` | `../tree/specs/integrations/tasknotes.md` (the TaskNotes node's three reads and their columns, Write Tasks' plan, Preview and Run), under [[B1]] obsidianBet |
| `obsidian-plugin/**` | `../tree/specs/integrations/obsidian-plugin.md` (what it has, how it is built, every divergence from the app), under [[obsidian-plugin]] |
| `ConduitComponent.tsx`, conduit faces/lanes | [[C10]] socketLattice; `../tree/specs/canvas/conduit-lane-faces.md` |

## Task → docs cheat-sheet

- **Adding/changing a node:** `node-coverage.md` (inventory + the node-design rules)
  + `glossary.md`; `nodeCatalog.ts` is the source of truth (Add menu + Function
  Reference generate from it). Merging nodes: [[B11]] maximalMerge.
- **Anything on the canvas surface (a gesture, a key, a menu, a layer, a cable or
  socket change):** [[B3]] sameNodeEverywhere; `../tree/specs/canvas/react-flow-surface-contract.md` first;
  `tree/specs/canvas/touch-gestures.md` for gestures.
- **Choosing a socket type for a port, or "why won't this cable connect?":**
  `socket-reference.md` (the per-variant tables) + `../tree/specs/values/socket-lattice.md`.
- **Touching the FC / formats / units:** `tree/specs/values/format-model.md` +
  `../tree/specs/values/unit-flow.md` + [[C25]] firstClassUnits (units granularity).
- **Touching frames/the engine:** `glossary.md` + [[C130]] rustCore/arraySemantics + the
  frame-verb corpus (`fixtures/frame-verbs`) and the frozen verb pipelines.
- **A visual/UI change:** `../DESIGN.md` (the design-system rulebook) first, always.
- **Proposing a feature or scope change:** `out-of-scope.md` + the decision tree (`dte.md`) +
  `v2.0/README.md` (verdict-pending + ruled-out lists) — most of the idea space
  has already been walked and ruled; don't re-litigate.
- **Wrapping up a session:** the reconcile ritual in `CLAUDE.md` — extend the
  session digest (sweep digested ones to the archive), DELETE landed backlog
  lines, archive any doc whose job finished, update this index if the set changed.
