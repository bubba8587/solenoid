# Glossary — Solenoid's invented vocabulary

Solenoid has coined a lot of terms. They're used precisely and consistently in the code
and docs, but their definitions live only in whoever's head wrote them. A wrong guess
about what "Standoff" or "FrameRef" means sends an agent down the wrong path. This is the
single place to learn the words. One line each, plus where it lives in code, grouped by
area. When you coin a new load-bearing term, add it here.

A precise, named process is a Proper Noun (Vault Read, the No-Overlap Pass), and a family of
processes is an **Fx** (LayoutFx, VaultBridgeFx), kept apart from graph items such as nodes and
cables (the author, 2026-10-25).

## Graph & canvas

- **Node**: one computation unit; a card on the canvas. Its `data()` method is a pure
  function of its inputs, its body on the core. (`nodes/*.ts`, the core's `nodes/`,
  `components/nodeKit.tsx`)
- **Cable / connection**: a wire carrying a value from one node's output socket to
  another's input. The dependency edges of the graph. (`flow/FlowCableEdge.tsx`,
  `cablePaths.ts`)
- **Socket**: the typed plug where a cable attaches; shape = dimensionality, color =
  type. Locked to a deterministic 12×12 box for cable-endpoint math. (`sockets.ts`,
  `NodeSocket.tsx`)
- **Conduit**: a rotatable multi-lane node that bundles several cables through one
  routed channel; essentially a row/record and a bridge toward table ops.
  (`nodes/conduit.ts`, `ConduitComponent.tsx`)
- **Ribbon (cable)**: the visual bundling of 2+ Conduit cables running together;
  membership derived fresh per render. (`ribbonCable.ts`)
- **Standoff**: a rigid spacing constraint between nodes (axis-band; LOCKED = rigid 45°);
  a standoff-connected cluster moves as one block. (`standoffSolver.ts`)
- **Drawn cable**: a free-drawn annotation curve over the canvas: user-placed points
  rendered through the wired cables' three drawers, with its own shape, width,
  arrowheads, color and a per-point heading dial. Carries no value and joins no
  socket. (`drawnCables.ts`)
- **Group** (Add menu: Node Group): a container box around member nodes; expand/collapse pushes surrounding
  nodes out of the way. (`groupPushCore.ts`, `GroupNode.tsx`)
- **LayoutFx**: a process that moves cards the user didn't move: Tidy, Cleanup, the group
  Expand Push, the Collapse Restore, Autofit. Each ends with a `forceLock` Standoff Solve and
  the No-Overlap Pass; the user's own moves (drag, Align, paste) aren't LayoutFx. "Fx" names a
  process, kept apart from graph items. (`../tree/specs/canvas/group-expand-push.md` § LayoutFx)
- **Tidy / auto-arrange**: ELK-based layout with a custom symmetric port preset.
  (elkjs via `elkTidyLayout`, `arrangeFn`, in `tidyArrange.ts`)
- **Isolate**: a focus mode showing only a scoped sub-region of the graph.
  (`isolate.ts`, `isolateStore.ts`)
- **Pin**: a value lifted out of the graph onto a persistent HUD overlay.
  (`pinStore.ts`, `PinLayer.tsx`)
- **Collapse**: shrinking a node's body to just its result box (per-node chevron).
  (`collapseStore.ts`)
- **Snap to grid**: dropped nodes round to the 24px background-dot grid.
  (`gridSnapStore.ts`, `DOT_SPACING`)
- **Load curtain**: the progress overlay shown while a document loads.
  (`loadReveal.ts`, `LoadOverlay.tsx`)

## Values, types, errors

- **Keyed vs typed** (the author, 2026-11-04): *keyed* (keyed in, a keyed literal) is what a person enters at
  the keyboard; *typed* means a value has a type (a typed value, a typed socket). Write "keyed" for keyboard
  entry, so "typed" keeps one meaning. Older docs still say "typed literal" for a keyed one; fix it where you
  edit.
- **SolError**: a tagged error value (`#DIV/0!`, `#SHAPE!`, `#TYPE!`, `#POINT!`, `#DOMAIN!`,
  `#OVERFLOW!`, `#CIRC!`, `#N/A`…) that propagates through the graph. One notion of
  error; `ISERROR` ⟺ `IFERROR`. (`errorValue.ts`)
- **Missing / null**: a first-class "hole" in a list/frame: rendered `null`, *skipped* by
  aggregators, propagated by element-wise math, dropped by Filter. Distinct from an error.
  (`Missing` in `valueKinds.ts`)
- **`for_aggregate`**: the canonical prep an aggregator runs: propagate the first
  SolError, drop nulls, keep the rest. The correct-handling primitive for the value model.
  (the core's `value_kinds.rs`; its unit-aware twin is `for_aggregate_units`, `unit_lists.rs`)
- **Kleene logic**: 3-valued AND/OR/NOT (true/false/null) matching SQL.
  (the core's `kleene_and`/`kleene_or`, `excel_functions.rs`; [[C24]] arraySemantics)
- **Logical type**: the first-class Boolean (the blue socket family), rendering TRUE/FALSE
  and converting to and from 1/0. Logical ↔ number is the one cross-family socket bridge.
  (`sockets.ts`, `nodes/logic.ts`)
- **V / Cv**: the core's two value types. **V** is a formula value: a scalar, a list, a matrix,
  a complex number, a LAMBDA, never a table. **Cv** is a card value, what a cable holds: a `V`,
  or a Frame, a Cube (whose cells are `Cv`, so tables nest), a list holding tables (`Cells`) or
  a chart, document or image as JSON. A table reaching a value socket is `#VALUE!`.
  (`../tree/specs/computation/node-bodies.md` § The call)
- **Card wire**: how a card's values cross between TypeScript and the core: the formula value
  wire plus what only cards hand each other (`nodeWire.ts`, the core's `nodes/values.rs`).
- **Socket lattice**: the rules for what can connect to what. Type families never cross on
  their own (that takes a Cast), and values flow freely up in rank. (`sockets.ts`,
  `socketConnect.test.ts`; [[C10]] socketLattice, `../tree/specs/values/socket-lattice.md`)
- **the Type Settle**: the one process that decides every adoptive socket's current type. It
  runs after a cable change or a load, from the wiring alone, and again after a calculation
  whose run-time facts moved (the branch a card took, the family an extraction produced), so a
  wildcard left by the wiring takes the type of what it carried ([[C136]] typesKnownAfterCalc).
  Not the readouts: they only show what it decided. (the core's `settle.rs`, `trueAnyAdopt.ts`
  `settleWildcardTypes`, `settleFacts.ts`; `../tree/specs/values/socket-lattice.md` req. 9)
- **Widening / narrowing**: the two kinds of socket edge. Widening (up in rank, and the logical ↔ number bridge)
  composes through any chain of cables; narrowing (a combo into its scalar) is a checked step that collapses a
  singleton or refuses, and never composes. (`../tree/specs/values/socket-lattice.md` § The shape of what connects)
- **Point kind / difference kind**: a value that is a position, not an amount (a date, a °C or °F reading), and the
  amount between two of them (days, a kelvin delta). Point − point is a difference, point ± difference is a point,
  nothing else. (`../tree/specs/values/value-semantics.md` § Points and differences; [[D115]] datesArePoints)
- **Point weight**: the sum of an expression's coefficients on its points: 1 is a point (`(a + b) / 2`), 0 a
  difference (`b - a`), anything else refused with `#POINT!`. (`affine_weight`, the core's `unit_dims.rs`)
- **Aggregate kind**: what a total can be built from: removable (SUM, COUNT), a pick (MIN, MAX), a summary (AVERAGE,
  VAR) or whole-list (MEDIAN). Decides which subtotals add up honestly.
  (`../tree/specs/computation/formula-language.md` § Scalar operators, "What a total can be built from")
- **Cast**: the explicit node to change a value's type family (the required bridge the
  lattice won't do automatically). (`nodes/cast.ts`)
- **Fill**: the opt-in node to treat `null` as a real value.
  (`nodes/list.ts` `FillNode`)

- **Empty kind** ([[D96]] emptySlotShowsItsValue): what a card field or formula slot is when nothing is in it.
  A **Fallback** is a value the card computes with, muted and upright; a **Behavior** is something it does, a word in
  brackets (`[all]`); an **Example** is an italic hint the card computes nothing from; **Required** shows nothing and
  errors. A **default** is the value a fresh card ships in the field, which a person can clear.

## Format & units

- **Format Controller (FC)**: a node that locks a value's number format and sets a unit, but
  only on a value that has none. Both ride the value through passthroughs and selectors. The
  format also carries through a transform whose op keeps the value's meaning, and drops at
  one that doesn't ([[C118]] formatTravelsWithValue). The unit's dimension is worked out again
  through the algebra, keeping its display when the dimension survives ([[C25]]
  unitOnValue). (`nodes/formatController.ts`, `fcReconcile.ts`)
- **FC lock states**: who owns the FC's unit dropdown. *Authored*: the FC set it.
  **forwarding**: the unit came from upstream, so the FC mirrors it, locked, because a unit
  belongs to the value ([[C25]] firstClassUnits). **lockedByConvert**: a downstream Convert's
  `fromUnit` dictates it. `unitLocked = lockedByConvert || forwarding`.
  (`nodes/formatController.ts`)
- **Unit flow**: the machinery that carries an FC's unit and format along the value,
  downstream and upstream through passthroughs, derived on read. $ is a unit, not a format.
  (`unitFlow.ts` over the core's walk, `annotate.rs`; `unitFormat.ts`; `../tree/specs/values/unit-flow.md`)
- **Reference** (chart): a reference line, point, band or box on a chart with axes, one row of the Chart's References table (`x`, `x2`, `y`, `y2`, `label`, `color`). Not an Annotation.
- **Annotation**: the resolved unit/format metadata attached to a value for display;
  computed by walking the graph, mostly not stored. (`formatAnnotationStore.ts`)
- **Convert**: the node that changes a value's unit (m→ft), forwarding its target into a
  downstream FC. (`nodes/convert.ts`)

## Tables (frames) & the engine

- **Frame**: Solenoid's version of an Excel table, in plain terms a table with headers: named, typed columns that may carry nulls and per-cell errors. Specs say "Frame" for it, so that a bare "table" always means a matrix.
- **Matrix** (also **table**): rows of plain values, a list of lists one level deep (rows may differ in length), with no column names or types; a formula's dynamic array. Formulas take matrices but not Frames or Cubes ([[C15]] matricesInFormulas).
  (`frame.ts`)
- **FrameValue**: a fully-materialized frame held in JS memory. (`frame.ts`)
- **FrameRef**: a *lazy handle* on a cable pointing at a frame living in the engine
  (a query plan), not the data itself. (`frameBackend.ts` `isFrameRef`)
- **Verb node**: a relational operation node: Filter, Sort, Join, GROUPBY, Append,
  Distinct, PIVOTBY, Unpivot, Nest, Unnest, Computed Column, Split Column and the rest of
  the catalog's Table group. (`nodes/frame.ts`, the core's `frame_verbs.rs`; inventory in
  `nodeCatalog.ts`)
- **Frame store**: the core's eager frames by handle (`rs:<n>`), for the eager Frame tools
  and the verb corpus. (`engine_source` and kin; see [[C130]] rustCore)
- **Frame verbs**: the core's implementation of every verb (`frame_verbs.rs`); their
  vocabulary is `frameOps.ts`.
- **Lazy frame / FrameRef**: a frame on a cable as a base frame and a plan of ops not yet
  run, held in the core and planned on by each verb card. (`frame_ref.rs`)
- **Materialization boundary**: the point where a lazy frame is read whole (a non-lazy card's
  input, a chart, an export). (`value::collected`, `boundary.rs`)
- **Preview / collectPreview**: a verb card shows its first 5 rows, what its box draws, not the whole frame;
  `FrameValue.__totalRows` carries the true count and `__ref` the ref. (`refs::preview`)
- **Cube**: the recursive nested-table container, a Frame whose cells can be Frames, for
  nested data without flattening it to one wide sheet. It has a cached depth and a drill-in popup. (`CubeValue` in
  `frame.ts`; nodes in `nodes/cube.ts`, `cubePopupStore.ts`)
- **Plan (tasks cube)**: the Schedule node's input shape: one row per task, Predecessors a
  list cell or a nested Task · Type · Lag table, nesting as the work breakdown, the optional
  Start / Finish / Deadline / Manual / Complete columns; a Local File's Project XML or
  grammar CSV arrives in this shape. (`crates/solenoid-core/src/nodes/sched.rs`, `planImport.ts`; `../tree/specs/computation/schedule-and-gantt.md`)
- **Gantt figure**: the read-only `chart`-socket figure of a scheduled plan: bars, milestone
  diamonds, summary brackets, dependency arrows, the critical path, today / status lines,
  shaded non-working days. Data-only payload (`packages/gantt-layout/src/payload.ts`), laid
  out at its width by `@solenoid/gantt-layout`, drawn by `@solenoid/gantt-react`; it never
  writes to its source.
- **Computed column**: a Frame column calculated once per row from an inline formula or a
  wired λ, instead of typed data. One definition per column, never per cell ([[C54]]
  noPerCellFormulas). It has two surfaces on one core: an **Fx** column in the Frame Input
  popup (the last stop on the column-type button; a formula row sits under the header, and a
  wired λ is called by its socket name, `λ1` or `λ1(@a, @b)`), and the Computed Column node.
  (the core's `nodes/columns.rs`, `nodes/frame.ts`, `tablePopupStore.ts`; [[C22]] rowFormulaRefs)
- **Side value**: a value that isn't a column, wired into a computed column's formula: a
  single value or a List with one item per row. Each free name in the formula grows a side
  socket, and the socket goes when the name does (`sideVars`). `@list` reads this row's item
  of a side List after checking its length. (the core's `eval::column`, `nodes/frame.ts`)

## Formula layer

- **Expression node**: the formula node. It works on anything up to a matrix: single values,
  Lists, matrices and complex numbers. Frames and Cubes never enter it; the Frame nodes and
  computed columns handle them. (`nodes/expression.ts`; [[C15]] matricesInFormulas)
- **LAMBDA**: a reusable formula passed as a value, with named parameters, plus the 2-D
  LAMBDA family (MAP, BYROW, REDUCE…). In a computed column its parameters are bound to the
  row; any other name in the body, bare or `@`, becomes a **capture** socket on the LAMBDA
  card. (`nodes/lambda.ts` `captured`, `nodes/tableLambda.ts`)
- **`@` / this-row reference**: inside a computed column, `@name` reads this row's cell of a
  column, or this row's item of a side List. A bare name is the whole column as a List, the
  same as Excel's table references ([[C22]] rowFormulaRefs). (the core's `eval::column`,
  the tree's `atcol`/`wholecol`)
- **Structured (bracket) reference**: how to write a column name that isn't a valid
  identifier. `[Unit Price]` is the whole column; `@[Unit Price]` or `[@Unit Price]` is this
  row. (the core's `excel_formula.rs` tokens `ColRef`/`RowRef`)
- **Formula evaluator**: the tree-walking `Eval` in the core's `eval.rs`, the one place a
  formula is evaluated; `excel_formula.rs` parses it.
- **Call table**: one row per formula function (`crates/solenoid-core/data/call_traits.json`):
  how a call routes (`kind`), how a range call readies its lists (`prep`), whether it reads a
  one-column table as a list (`free`), each argument's role and empty-slot reading, and a
  blocked name's message. The formula half of a function's declarations.
  (`../tree/specs/computation/formula-language.md` § The registry)
- **Listing**: everything that makes a function findable, kept apart from what it computes:
  its catalog leaf (name, description, search keywords, accent, formula name), its op entry in
  a family's `OP_META`, its Excel names (`NODE_EXCEL`) and the Inspector's socket notes
  (`socketDocs`, `frameHints`). A function that is both a formula and a card is declared three
  times, its call-table row, its card and its listing, and one function can be listed several
  ways (a leaf, an op of a family, an alias row) without touching the other two.
  (`../tree/specs/canvas/add-menu.md`; `../tree/specs/floors/node-classes.md` § A new function across the app)
- **Range function**: a function whose call-table `kind` is `range` (SUM, MEDIAN…): a list
  argument arrives as one list, never called per element. vs. **broadcast** (called per cell)
  and **whole-list native** (`whole`: every argument exactly as it is).
- **Dispatch ladder**: the fixed order every formula call is checked in, lambda binding first
  and routing last; the first matching step answers.
  (`../tree/specs/computation/formula-language.md` § The dispatch ladder)
- **Per-cell contract**: the one rule every element-wise op runs before it computes: an error
  operand is the answer, else a blank operand is blank, else compute.
  (`../tree/specs/values/error-values.md` § The per-cell contract and the non-finite guard)

## Persistence & structure

- **Seed**: a bundled example document (plain JSON in `seedGraphs/`), machine-checked in
  CI. The template gallery + demo/marketing substrate. (`seeds.ts`, `seeds.test.ts`)
- **Placeholder node**: what an unknown/renamed node type loads as: inert, keeps wiring +
  data, re-serializes as the original type (lossless). (`nodes/placeholder.ts`)
- **Pack**: an optional node-family add-on (the lean-core split); most ship off,
  Geometry, Timesavers, and Sets & Comparisons ship on (`defaultActive`).
  (`packs.ts`, `pack-architecture.md`)
- **Note frontmatter**: a `---`-fenced YAML block at the top of a Note that turns keys
  into typed output sockets (a Note as a typed-record source). (`noteFrontmatter.ts`)
- **Knap template**: Obsidian's template language (knap.md), THE Note and Report body
  syntax: `{{ name }}`, `{% if %}`, `{% for %}` and filters, rendered at compute; a
  Report's root variables are inputs, a Note's are its frontmatter. (`knapTemplate.ts`)
- **Embed**: a bare `{{ name }}` in a Report: the wired value drawn as the canvas shows
  it (formatted scalar, grid, chart, KaTeX, a Note block). Internally the render emits
  the `` `=name` `` ref span, which resolves by kind. (`noteInlineRefs.ts`)
- **Template note**: a Note whose body has tags naming no field of its own; they stay
  literal on the card, and wired into a Report's Template input they become that
  report's inputs. (`nodes/report.ts`)
- **Mail merge / Records**: a Report's Records input: one rendering (a **page**) per
  row, `record` and `index` in scope, named by the page name; the pages write as one
  note each. (`nodes/report.ts`, `documentValue.ts`)
- **VaultBridge**: everything between a document and an Obsidian vault. The **VaultBridge
  Nodes** are its cards (Vault Folder, Import Obsidian Note, TaskNotes, Write to Obsidian, Write
  Tasks); the **VaultBridgeFx** are the processes behind them (the Vault Read, the Note Read,
  the Type Read-Back, the Note Write, the Property Patch, the TaskNotes API).
  (`../tree/specs/integrations/vault-bridge.md`)
- **Document / library**: the multi-doc model; each doc persists to its OWN
  two-slot localStorage pair plus a light index. (`documentStore.ts`, `persistence.ts`)

## Runtime & rendering

- **processGraph**: the recompute-and-rerender entry point; never call it from a text
  field's `onChange` (edits commit on Enter/blur). (`process.ts`)
- **DataflowEngine**: the PULL-based execution engine (inputs resolve recursively
  before `data()` runs; async ones awaited), rete-engine's, ported to Rust in netcore-rs.
  (`dataflowEngine.ts`, `crates/solenoid-graph`)
- **GraphEditor**: the model's TypeScript handle over the graph core's netcore-rs editor: add and
  remove nodes and cables, read them, and `addPipe` to hear their signals. (`graphEditor.ts`)
- **GraphNode / GraphSocket / GraphInput / GraphOutput / GraphConnection**: what node classes
  are built from, Solenoid's own in place of rete's classic preset. (`graphModel.ts`)
- **Calc mode**: manual vs. automatic recompute; F9 forces a recompute in manual mode.
  (`calcModeStore.ts`; see [[C23]] calcModes)
- **Compute overlay**: the deferred "Computing…" curtain that blocks interaction during a
  heavy pass. (`computeOverlayStore.ts`, `ComputeOverlay.tsx`)
- **Render mode**: `dom` (default/fallback) vs. `html` (HTML-in-canvas). (`renderMode.ts`)
- **HTML-in-Canvas renderer**: draws the real DOM cards into a canvas via a mip-pyramid of
  bitmaps during pan/zoom gestures; idle is the real DOM. (`htmlCanvasRenderer.ts`,
  `HtmlCanvasLayer.tsx`)
- **perfProbe**: the runtime instrumentation (`window.__solenoidPerf` / `__solenoidStats`)
  logging per-pass node `data()` + engine IPC. (`perfProbe.ts`)
- **Alert / HUD**: the Alert node fires on status *change* (edge-detect) → a toast + the
  HUD log. (`alertStore.ts`, `HudStack.tsx`)
- **View**: the canvas-view seam (`view.ts`):
  `position(id)`/`nodeElement(id)`/`connectionElement(id)`/`hasNode(id)`, the camera
  (`transform`/`zoom`/`pan`), `moveNode`, `rerenderNode`/`rerenderCables`, `measured`;
  `flow/flowView.ts` is the one implementation and `view` is its variable name
  everywhere. Positions live ON the node (`node.position`, absolute canvas coords) —
  there is no side map. **FlowSurface** is the one React component both canvases
  render ([[B3]] sameNodeEverywhere).

## Worlds (the Worldbuilding pack, `../tree/specs/computation/worldbuilding-pack.md`)

- **World**: a Cube of one row whose cells are tables (Tiles, Realms, Territory …). `nodes/world.rs`.
- **Territory**: the list of tiles changing hands, the only record of who held what; a year's map is its replay. `History::territory`.
- **Chronicle**: the events as sentences, in the `Events` table and beside the map. `world/chronicle.rs`.
- **Paint**: what a person changed on the land, kept as text on Hex World. `worldPaint.ts`.
- **Wish**: an event the author asks for (`Your Events`), carried out in its year or refused with a reason. `world::Wish`.
- **Seat**: a capital, for as long as a realm is ruled from it. `Realm::seats`.
- **Level**: World, Country, Province, Town, Property: the five maps a world opens through (`worldLevels.ts`). A Country or Province is a **region**, a piece of a world drawn finer (`world/region.rs`).
- **Find**: something a history left in a tile, and why. `world/finds.rs`.
- **World surface**: the full window a world opens in. `WorldOverlay.tsx`, `WorldSurface.tsx` · `.world-surface`.

## The author's UI vocabulary (chrome name → code handle)

Geometry (offsets, z-index, reflow) is `tree/specs/canvas/layout-chrome.md`; this is term → handle.

- **Header**: the top-edge flex wrapper stacking the File / menu bar and Top bar, publishing `--chrome-top`. `Header.tsx` · `.solenoid-header`.
- **File / menu bar**: top strip (File/Edit/… + doc name). `MenuBar.tsx` · `.solenoid-menubar`.
  - **Documents menu**: the caret beside the doc name: recents, New Blank, the examples. `DocumentTitle.tsx` · `.solenoid-doctitle__menu`.
- **Top bar**: toolbar row under it. `TopBar.tsx` / `AppToolbar.tsx` · `.solenoid-topbar`.
  On a TABLET it also carries the touch actions (`TabletActions.tsx`, `html.is-tablet`).
- **Navigator**: left panel. `OutlinePanel.tsx` · `.solenoid-outline` (open sets
  `body.solenoid-nav-open`; its width is `--nav-w` on `body`). Two sections:
  - **Files**: the **workspace tree** of folders, documents and (planned) pages. `WorkspaceTree.tsx` · `.solenoid-files`.
  - **Outline**: the open level's groups and cards (the drilled-into composite's while drilled in). `.solenoid-outline__list`.
- **Bottom bar** (mobile) — touch action bar. `MobileControls.tsx` · `.solenoid-mobile-bar`.
  A TABLET never gets it (it runs the desktop chrome) — same actions live in the top bar;
  both bars source handlers/glyphs from `touchActions.tsx` (drift-pinned).
- **Zoom pill** (desktop) / **Lock pill** (mobile) — upper-right canvas controls. `NavMenu.tsx`.
- **Align bar**: top-center align/distribute pill (≥2 selected). `SelectionActionsBar.tsx`.
- **Minimap**: bottom-right. RF `<MiniMap>` in `flow/FlowSurface.tsx` wearing the
  `.solenoid-minimap` window; accent policy in `components/Minimap.tsx` (hidden on mobile).
- **Cable inspector**: selected-cable panel. `CableInspector.tsx`.
- **Conduit popup**: floating toolbar on a Conduit. `ConduitComponent.tsx` ·
  `.solenoid-conduit-toolbar`.
- **Chips**: compact value previews in a value box. Our word for the design alone: shown text names the object (the List, the Frame, the Cube), never a "chip" (`DESIGN.md` §7). `ArrayChip.tsx` variants (frame/cube/chart);
  one chip registry `ValueChip.tsx` `valueChipFor`; errors → `ErrorChip`.
- **Popups**: the floating full-size viewers/editors, opened from a value **chip** or the
  **Display** node (never from the source node's own component — don't start a popup search
  there). Each is a `*PopupStore` (the open/close + payload state) rendered by a `*Popup.tsx`
  built on the shared **`PopupShell.tsx`** (resize grip, and the overflow menu holding Go to Source and Pin). To find one,
  grep `PopupShell` (the roster) or the relevant `*popupStore`. The set: **ChartPopup** (charts,
  Sparkline, **Record** cards — figure drawn by `ChartFigure` in `chartView.tsx`, record pager via
  `recordNav.ts`), **TablePopup** (list/frame; a PIVOTBY output adds the **Pivot view**, `PivotTableView.tsx`), **CubePopup**, **FormulaPopup**, **ScriptPopup**,
  **PivotEditorPopup**. (`chartPopupStore.ts` / `tablePopupStore.ts` / `cubePopupStore.ts` / …)
- **Problems / Alerts / Pins / Comments**: the right-side HUD stack. `HudStack.tsx` +
  `alertStore` / `pinStore` / `problemsStore` / `commentStore`.
- **Nodes**: the cards. `NodeCard.tsx` (NodeShell). NO single wrapper class — roots vary
  (`.solenoid-node` / `.solenoid-note` / `.solenoid-group` / `.solenoid-conduit`); map a DOM
  event → node via `view.nodeElement` containment, never a class.
- **Header label**: the user-editable text in a node's header (`node.label`); blank falls back
  to the op name (`nodeName`) as its placeholder. "Label" not "title", so it never reads as the HTML
  `title=`/tooltip. Rendered `.solenoid-node__label-display`, edited via `useDraftCommit` (the raw
  text shows while editing). A global display-only case setting (`settingsStore` `headerTitleCase`
  → an `html.hdr-case-*` class → a `text-transform` on the display) can force UPPER or Proper case;
  the stored label stays raw.
- **Family name**: a node's op-agnostic, class-derived display name (`nodeTypeName` — "Series",
  "Math FX"). The *string*; distinct from the type-hint that shows it. (`catalogUtils.ts`; [[add-menu#Naming a placed node]].)
- **Type-hint**: the hover-revealed chip on the card's right edge that *shows* the family name.
  `.solenoid-node__type-hint` (`typeHint()` in `nodeKit.tsx`).
- **Op name**: the op-specific display (`nodeName`) used by the header, Inspector, Navigator,
  popups and the cable-source label — the family name's op-level counterpart. (`catalogUtils.ts`.)
- **Node blurb** (description tooltip) — the node's description as plain text, surfaced as the
  header's HTML `title`. `headerTooltip()` in `nodeKit.tsx` (from `describeNode`).
- **Sockets**: typed dots on node edges. `NodeSocket.tsx` (`MeasuredSocketRow`);
  `.input-socket` / `.output-socket`, locked 12×12 (`../tree/specs/canvas/react-flow-surface-contract.md` § The socket box and its row).
- **Cables**: `flow/FlowCableEdge.tsx` (a `<g>` in RF's shared edge svg); paths from
  `cablePaths.ts`, ribbons from `ribbonCable.ts`.
- **Hero box**: the large result box at a node's bottom. `.solenoid-node__io-row--hero`; value
  renders as `.solenoid-node__display-value`; a chip in it (chart, frame, diagram, error) adds
  `--chip`, the one flex row that centers it (`heroChipRow` in sourceInvariants; never inline).
- **Pills**: (1) button-group pills (radius-999 clusters, segmented toggles); (2) merged-socket
  pills on a collapsed group (`.solenoid-node__output-pill` etc.).
- **App menu** (mobile) — the round ⋮ overflow button opening the menu sheet.
  `.solenoid-topbar__icon` → `MobileMenuSheet.tsx` (`.sol-msheet`). (The brand lives in Row A's
  wordmark, `.solenoid-menubar__wordmark`.)
- **FC**: the **Format Controller** node. `FormatControllerNode.tsx` · `formatController.ts`;
  model `formatModel.ts`, flow `unitFlow.ts`.
- **Reference** (also called **Function Reference** in code): the tabbed overlay (Ctrl+/). `FunctionReference.tsx` · `.fr-panel`. Its first tab is the card browser (`CardReference.tsx`: the Add menu's tree and search beside a card's page); Excel Coverage lists Excel's functions by Excel's sections, each pointing at its card (`ExcelCoverage.tsx`).
- **Inspector**: the right-dock node detail panel ((i) in the top bar). `InspectorPanel.tsx` ·
  `inspectorStore.ts` · `html.sol-inspector-docked`.
- **Kind button**: the small type button beside a card's wildcard field (`#`, `Aa`, the calendar, the checkbox); a
  click cycles the kind its keyed text is read as; a hold opens every kind in a flyout (`CycleButton`, shared by every type button). Neutral, never the card's accent. `KeyedField` in `inlineInput.tsx`
  · `.solenoid-node__keyed > .sol-coltype`. Value Input's type button looks the same but is the card's op (`OpCycle`,
  in the accent).
