---
aliases: ["React Flow surface contract"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[B3]] sameNodeEverywhere, [[A1]] visualGraphCalculator, [[C52]] visibleSelection, [[C118]] formatTravelsWithValue -->

# Spec: React Flow surface contract

Serves [[B3]] sameNodeEverywhere. This spec defines the boundary between React Flow (RF) and Solenoid's headless graph model ([[A1]] visualGraphCalculator), detailing how values and edits cross the seam and how the shared surface handles keyboard shortcuts, selection, deletion, copy and paste, Format Controller docking, isolate, undo, and rendering performance.

Solenoid renders its canvas with React Flow over a headless `GraphEditor` (`graphEditor.ts`), which wraps a `netcore-rs` editor in the Rust graph core ([[C130]] rustCore, [[graph-core]]). React Flow owns screen presentation (node wrappers, the edge layer, selection visuals, dragging, and camera transforms), while the graph model owns nodes, connections, typed sockets, absolute positions, and computed values.

## One surface for both canvases

Both the main canvas (`FlowCanvas`) and the composite drill-in (`FlowCompositeOverlay`, opened when editing a composite node) render the same `FlowSurface` over a `SurfaceStack`, differing only through `SurfaceHooks`.

```mermaid
flowchart TD
    main["FlowCanvas<br>the main canvas"] --> surf["FlowSurface: gestures, menus,<br>keys, layers, installers"]
    drill["FlowCompositeOverlay<br>a composite's drill-in"] --> surf
    main -.->|"its SurfaceHooks"| surf
    drill -.->|"its SurfaceHooks: where edits land,<br>which undo answers, Escape, Delete"| surf
    surf --> stack["a SurfaceStack:<br>flow model, view, handlers"]
```

Inside a composite, every gesture, lasso, context menu, and shortcut behaves identically to the main canvas ([[B3]] sameNodeEverywhere). Hosts diverge only where their context requires it: which graph receives edits, which undo history records them, and what Escape and Delete do (enumerated in [[#The hooks]]). Sharing one surface prevents drift between the two canvases (such as the drill-in's former bare delete loop). **Reopen if:** One of the two hosts genuinely requires a behavior the other must not have.

- **Shared ownership:** Every surface-level capability—gestures, menus, keyboard shortcuts, viewport layers, and installers—belongs in `FlowSurface` rather than in an individual host, so neither canvas can silently fall behind.
- **Command slot swapping:** Top-bar chrome invokes canvas actions through command slots in `canvasCommands.ts`. While a drill-in is open, it swaps four slots to target its own level and restores them on unmount: `swapSelectionSlots` (select and unselect all), `swapArrangeSlots` (Tidy and Cleanup), `swapDeleteSlot` (the touch delete button, used on devices without a Delete key), and `swapRepositionDockedSlot` (re-seating a docked Format Controller). Any new command that a drill-in should own must add a matching `swap*` helper so it does not silently act on the main canvas. The `setClearHistory` slot must run after every document load or rebuild so Ctrl+Z never unwinds the load itself.
- **Add menu routing:** `addMenuRequest` (triggered by the command palette, the top bar's `+`, and the `A` key) nests the same way: a mounted drill-in replaces the main canvas's registration and restores it on close.
- **Graph lookup helpers:** Node-scoped code finds its owning graph with `getOwningEditor` and `getOwningView`; `getOwningView` returns `null` for nodes inside closed composites so nothing pans to, moves, or measures a hidden node. UI chrome finds the currently displayed graph with `getActiveEditor` and `getActiveView`. Bare `getEditor()` and `getView()` are restricted to persistence and main-canvas lifecycle code ([[save-format#Saving binds the main graph]]).
- **Distinct RF instance IDs:** Every simultaneously mounted React Flow instance must pass a distinct `hooks.rfId` because RF derives internal pattern, marker, and ARIA IDs from it. The main canvas uses `main`, the drill-in uses `drill`, the landing graph uses `landing`, and each landing scene card uses `scene` plus a React `useId`.

Tests: `canvasCommandsSwap.test.ts` checks that the delete slot and docked-FC reposition slot target the drill-in while swapped and return to the main canvas after restore.

### The stack and its handlers

- A `SurfaceStack` bundles a flow model, its `view`, and late-bound `SurfaceHandlers`. Each mount binds live handlers that fall back to no-ops (`idleHandlers`) when unmounted, allowing a stack to exist before and across mounts. The handlers are `bumpNode`, `bumpConnections`, `bumpAllNodes` (re-rendering every card after a completed composite pass), `moveNode`, `setViewport`, `getContainer`, `syncTopology`, and `syncSelection` (re-deriving RF's `selected` state from model flags after a verb updates them). `isRebuilding` reports a host-level rebuild (drill-in hydrate, restore, or bulk edit) during which live-creation hooks such as group absorption stand down.
- Any stack setting `afterCableChange` receives the cable-change pipe (`installCableSettlePipe` in `cableSettle.ts`), installed once per stack (`cablePipeInstalled`). Putting this on the stack ensures cable edits settle even when unmounted and prevents duplicate pipes on remount, while closed drill-in levels stand down ([[composite-drill-in-mount-lifecycle#What lasts and what doesn't]]). While mounted, the surface also re-runs the FC unit-mismatch rescan on every format annotation edit. Main canvas and drill-in stacks set `afterCableChange`; static landing and showcase stacks omit it.

### The hooks

| Hook | What it does |
|---|---|
| `rfId` | Identifies the React Flow instance; must be distinct per mounted flow. |
| `className` | Adds extra wrapper CSS classes (used by the drill-in host). |
| `history` | Provides the undo and redo history targeted by this surface. |
| `deleteSelected` | Runs the shared `deleteSelection` verb under the host's `DeleteScope` (see [[#Deleting a selection]]). |
| `afterMove` | Runs after a user drag settles so the host records position, size, and group membership. |
| `afterProgrammaticMove` | Runs after a programmatic move (nudge, group push, standoffs) to record history only. |
| `afterNodeAdded` | Runs after a node is created from the Add menu and positioned. |
| `afterConnect` | Runs after a cable is wired. |
| `standoffs` | Enables the standoff layer (main canvas only). |
| `drawnCables` | Enables the drawn-cable layer and drawing tool (main canvas only, because drawn cables persist in `SavedGraph`, which binds to the main graph per [[save-format#Saving binds the main graph]]). |
| `standsDownWhenDrilled` | Suspends the main canvas's keyboard handler while a drill-in overlay is open so the drill-in handles keys. |
| `noKeyboard` | Disables the canvas keyboard completely (no F9, Ctrl+S/O, palette, nudge, copy/paste, group verbs, or Delete), used by landing and showcase canvases that expose pointer gestures alone. |
| `noContextMenu` | Suppresses all right-click menus, including the native browser menu, and stops `contextmenu` in the DOM capture phase because touch long-presses can bypass `onPaneContextMenu`. |
| `locked` | Makes the surface view-only (no drag, connect, select, or delete) in addition to the global `canvasLockStore`, used by static showcase scene cards. |
| `staticView` | Disables all camera gestures (pan, wheel zoom, pinch zoom) so page scrolling passes over fixed illustrations framed once by `fitViewOnInit`; always paired with `locked`. |
| `fitViewOnInit` | Frames the graph once the first batch of mounted cards has been measured. |
| `onEscape` | Handles Escape when no surface-owned overlay, menu, or isolate mode is open. |

- **Framing on init:** React Flow's built-in `fitView` prop fires on the initial `setNodes`, whereas `FlowSurface` mounts empty and populates after host hydration. `fitViewOnInit` therefore waits for RF's `useNodesInitialized()`, frames the bounding box of all nodes once, and floors the resulting zoom to a snap step.

## The `View` seam and positions

- **Code:** `process.ts`, `view.ts`, `flow/flowView.ts`.

`process.ts` owns the live `_editor`, `_engine`, and `_view`. `processGraph()` recomputes the active graph through the engine's `pass`, while the view-less `computeAll` (`graphCompute.ts`) serves the CLI and tests ([[compute-pass#The model pass]]).

`_view` (`flow/flowView.ts`) is the sole implementation of the `View` interface (`view.ts`). Model-side verbs update React Flow state through late-bound callbacks supplied by `FlowSurface`, while `FlowSurface` syncs React Flow's viewport (`onMove`) and measured card dimensions (`onNodesChange` dimension events) back into the view.

```mermaid
flowchart LR
    model["the flow model:<br>GraphEditor + DataflowEngine"] -->|"verbs, through late-bound<br>callbacks (moveNode, rerender...)"| view["the View seam<br>(flowView.ts)"]
    view --> rf["React Flow state:<br>only a renderer"]
    rf -->|"viewport,<br>measured card sizes"| view
    view -->|"positions, camera,<br>sizes read back"| model
```

The `View` seam exposes:

- **Membership and coordinates:** `position(id)` reads `node.position` directly (returning `undefined` if the view's editor does not contain `id`), and `hasNode(id)` tests whether a node belongs to the surface.
- **Live DOM handles:** `nodeElement(id)` looks up the live RF node wrapper, `connectionElement(id)` looks up the live edge group, `container` references the pane, and `viewport` references the transformed content element. Because `nodeElement` queries the live DOM on every call, per-frame loops should cache the element locally.
- **Camera controls:** `transform`, `zoom` (sets scale snapped to a zoom step and applies a pan offset for anchored zooming), `pan`, and `setCamera` (applies the exact transform without snapping, used when restoring saved cameras). The view stores no live pointer coordinates because converting on every pointer move would force a layout read per pan frame; callers convert their own screen point on demand with `screenToFlowPosition`.
- **Re-render and measurement hooks:** `moveNode`, `rerenderNode`, `rerenderCables`, `onRender` (per-card re-render notifications consumed by the HTML-in-Canvas layer to re-capture), and `measured(id)` (RF's post-layout dimensions with zero DOM reads, returning `undefined` until measured; [[auto-arrange-tidy#Size reads]]).

Positions are always stored in absolute canvas coordinates directly on `node.position`, never in RF's parent-relative space. Every node creation path stamps `node.position` immediately (`buildModel` before `addNode` on load; `view.moveNode` after `addNode` on most live paths), avoiding any side position map.

`view.moveNode(nodeId, …)` is asynchronous and never lands in the same paint frame as a React commit. Features that change card size must be structured so they do not depend on a same-frame position correction ([[resizable-content-nodes]]).

## The flow model

- **Code:** `flow/flowModel.ts`.

`flow/flowModel.ts` builds the headless model—a `GraphEditor` with its `DataflowEngine` attached (`editor.use(engine)`, where coercion and error guards enforce the engine's input boundary per [[graph-core#The input boundary]])—alongside its edit verbs and RF-shaped projections. Because the projections avoid importing React Flow, they remain testable in Node.

- **Connection gating:** `canConnect` and `connect` enforce user wiring rules: socket lattice compatibility, no self-loops, and automatic eviction of an existing cable on single-connection inputs. RF's interactive connect and quick-wire flow through these functions, whereas programmatic rewires (paste, ghosts, Conduit insertion, FC splicing) call `editor.addConnection` directly using validated sources.
- **Deletion and topology:** Removing a node through the editor automatically removes its attached cables and releases its name. `toFlowNodes` lists parent groups before their member nodes as React Flow requires, and each node's handle IDs match its socket keys.
- **Evaluation defaults:** Unwired inputs evaluate from their inline literals, and cycles seed `#CIRC!` instead of overflowing the stack.

Tests:

- `flow/flowModel.test.ts` checks loading a saved graph into the model, computing values, projecting RF nodes and edges with accurate positions and handle IDs, and round-tripping every seed graph with no unknown types.
- `flow/flowModelEdit.test.ts` checks computing through wired inputs, rejecting lattice-invalid and self-loop connections, evicting existing cables on single-connection inputs, reading unwired literals, placing and computing catalog entries via `addNode`, and seeding `#CIRC!` on cycles.

### What the surface uses from the model

Serves [[A1]] visualGraphCalculator. The canvas interacts with the graph core ([[graph-core]]) through three interfaces:

- **Model classes (`graphModel.ts`):** `GraphNode`, `GraphInput`, `GraphOutput`, `GraphSocket`, and `GraphConnection` (every node class extends `GraphNode`).
- **Editor handle (`GraphEditor`):** Adding, removing, and reading nodes and connections, `reorderNodes`, and `addPipe` / `removePipe` for the `nodecreated`, `noderemoved`, `connectioncreated`, and `connectionremoved` lifecycle signals used by RF topology sync, cable and node-removal settles, group absorption, and HTML-in-Canvas recounting.
- **Compute engine (`DataflowEngine`):** `fetch`, `reset`, and `seed` (internal caches stay encapsulated).

React Flow serves purely as a visual renderer without owning the graph model, typed sockets, or evaluation engine. Alongside React Flow, the canvas relies only on `elkjs` (called directly by Tidy), the snapshot undo history below, and module-singleton stores (`storeKit.ts`).

- Pipes scoped to a single mount (group absorption, HTML-in-Canvas recount) detach on unmount via `removePipe`. Pipes scoped to a stack (topology sync, cable settle, node-removal settle) install once per stack and stand down while their level is closed.
- Components may import model types (`import type` from `graphModel.ts` and `schemes.ts`) and construct a `GraphConnection` when wiring cables; these are Solenoid's own domain types rather than renderer couplings.

## Groups are sub-flows

Each group maps to a React Flow parent node whose members set `parentId`. The model stores absolute canvas coordinates on every node while RF stores member positions relative to their parent group and tows members automatically during drags. Coordinate conversion happens exclusively at the RF seam: `flowModel.toFlowPosition` / `fromFlowPosition`, `handlers.moveNode` (which re-bases every member whenever a group moves so Tidy remains consistent even if it moves members before their group), and `onNodesChange` (which applies RF-driven moves to the model with groups processed first so members resolve against their group's updated position). Callers must never write a member's RF position directly from absolute coordinates.

```mermaid
flowchart LR
    abs["the model: every position<br>absolute (node.position)"] -->|"toFlowPosition"| rel["React Flow: a member's position<br>relative to its group"]
    rel -->|"onNodesChange,<br>fromFlowPosition"| abs
    saves["saves, Tidy, standoffs,<br>lasso, docking"] -->|"read only"| abs
```

`SolenoidNode.position` holds each node's absolute canvas position. The model layer stamps it when the node is added (no node class declares it, and it is optional on the type only for the instant before stamping). Code must mutate it only through `View.moveNode` or `flowModel.moveNode`.

- A membership rebuild re-projects nodes while preserving object identity so only re-parented cards re-render.
- During a group drag, member model positions advance by the group's per-frame delta—even for collapsed groups, because RF tows hidden children too. Selected members are skipped because RF already moves them as part of the selection.
- Nodes created live (via the Add menu or paste) inside an expanded group's bounds join that group once the card finishes rendering and measuring. The pipe handling this attaches per mount (`removePipe` on unmount) and stands down during rebuilds.

Using RF sub-flows gives towing and parent-child stacking automatically while keeping a single coordinate conversion seam so saves, Tidy, standoffs, lasso selection, and docking all read absolute coordinates directly. **Reopen if:** React Flow drops sub-flows or the graph model switches to parent-relative coordinates. Full group expansion and push rules live in [[group-expand-push]].

Tests: `flow/flowModel.test.ts` checks projecting members relative to their group, ordering groups before members, and round-trip coordinate conversion at the boundary.

## An open group's interior is working canvas

The interior of an expanded group behaves as open canvas rather than a drag handle for the group itself:

- `flowModel.nodeClassName` tags expanded group wrappers with `sol-group-open`, and `flow.css` sets `pointer-events: none !important` on that class to override RF's inline `pointer-events: all` on selectable wrappers.
- Interactive parts of the group reclaim pointer events in `GroupNode.css`: the header, the resize grip, and three `solenoid-group__band` strips along the dashed left, right, and bottom edges. Each strip is 10 px wide (4 px outside and 4 px inside the 2 px dashed border), and no strip extends under the header.
- Once the group is selected, its full body regains pointer events so the user can drag a selected group anywhere on its face.
- Unselected presses inside an open group pass straight through to the pane for panning, lasso selection, cable hit-testing, and the pane context menu. Collapsed groups carry no `sol-group-open` class and remain draggable anywhere.

Conduits use the same pointer-transparency technique: a Conduit's wrapper is a fixed 92×92 square around a smaller painted block, so `conduit.css` makes the wrapper pointer-transparent and reclaims pointer events only on the painted shell shapes and lane squares, preventing the invisible padding from blocking underlying cables, standoffs, and canvas presses. Compressed lanes (`solenoid-conduit__lane--inert`) also disable their internal RF Handle so RF's connectability rules cannot re-arm them.

## What RF owns

- **Delete, selection, and right-click:** React Flow handles Delete and Backspace (`deleteKeyCode` plus `onBeforeDelete`), selection (`mirrorSelection`), and context-menu routing (`onNodeContextMenu`, `onEdgeContextMenu`, `onPaneContextMenu`). Solenoid's commands run from those callbacks rather than adding duplicate window listeners. `deleteKeyCode` is `null` while the canvas is locked or when the host sets `noKeyboard`.
- **Disabled RF defaults:** Five RF behaviors are intentionally disabled: arrow-key movement (`disableKeyboardA11y`, because Solenoid's canvas keyboard nudges the selection on the dot grid without requiring a focused card instead of RF's 5 px steps), box select (`selectionKeyCode={null}`, reserving Shift-drag for the lasso), double-click zoom (`zoomOnDoubleClick={false}`, per [[touch-gestures]]), wheel zoom (`zoomOnScroll`, replaced by `installWheelZoom`), and automatic edge elevation (`zIndexMode="manual"` and `elevateEdgesOnSelect={false}`, so Solenoid controls selected-cable elevation itself per [[#Stacking]]).
- **Percentage fit padding:** Because React Flow 13 interprets bare numeric padding in `fitView` and `getViewportForBounds` as pixels, every fit call (`FIT_PADDING`, `zoomAt`'s `FRAME_PADDING`, drill-in fits, and landing fits) passes a `"N%"` percentage string. The values preserve React Flow 12's zoom fractions: a fraction `p` corresponds to `p / (2 + 2p)` of the viewport per side, mapping 0.15 to `6.5%` and 0.1 to `4.545%`.
- **Locking:** A locked canvas sets `nodesDraggable`, `nodesConnectable`, and `elementsSelectable` to `false`; the CSS half of locking is specified in [[pointer-gestures#Locking]].
- **Per-node visibility:** Because RF writes inline `visibility: visible` onto `.react-flow__node` after measuring, imperative visibility writes are overwritten. Per-node hiding therefore rides RF's `className` (`flowModel.nodeClassName` paired with an `!important` rule in `flow.css`), as used to hide members of a collapsed group ([[group-collapse]]). `FlowSurface` re-stamps node classes whenever the collapse store notifies, since toggling collapse leaves topology unchanged and skips `syncTopology`.
- **Stacking:** Each node receives its RF `zIndex` from `flowModel.nodeZIndex` (groups at −2, Conduits at −1, regular nodes at 0; [[#Stacking]]), ensuring group bodies remain beneath their members so members receive pointer events.
- **Card sizes and resize grips:** Grip resizing (`resizing` set on dimension changes) stays outside RF state: the model sizes the card while RF measures it and feeds the DOM-free size cache.
  - **MUST:** The corner resize grip (`flow/FlowResizeGrip.tsx`) renders RF's `NodeResizeControl` markup directly and drives `XYResizer` from `@xyflow/system` without subscribing to RF's store. RF's built-in control subscribes every grip to the store for auto-scaling (which Solenoid disables), running one selector per grip on every camera frame for no effect (the same overhead removed in [[#Sockets]]). The custom grip also omits RF's parent-growing child branch, which no card uses. **Reopen if:** An RF upgrade changes its resize control, or a card requires growing its parent, preserving aspect ratio, or directional resizing.

### Stacking

React Flow stacks nodes by `zIndex`, defining the depth bands independently of DOM order: standoff bars at −3 (`StandoffLayer.css`, rendered in RF's viewport portal), groups at −2, Conduits at −1 (stamped by `nodeZIndex` in `flowModel.ts`), and regular nodes at 0. Within each band, cards stack in the editor's node order (which RF renders in DOM order), so newly added cards appear on top.

- **Reordering commands:** Bring to front, Bring forward, Send backward, and Send to back (`stackSelection` in `selectionOps.ts`; bound to `Ctrl+Shift+]`, `Ctrl+]`, `Ctrl+[`, `Ctrl+Shift+[`, the Edit menu, and front/back in a card's right-click menu) rewrite the editor's node order. Front and back move the selection past every node, while forward and backward step each selected card past the nearest overlapping card in its band (leaving non-overlapping cards in place). The updated order commits as a whole via `editor.reorderNodes` ([[graph-core#The model]]), `stackOrderStore` re-projects every surface, and saves persist the order ([[save-format#The sidecar]]) so undo and reload preserve it.
- **Expand to front:** Manually expanding a card (via its chevron, Expand selection, or a Diagram chip) brings it to the front while `frontOnExpand` is enabled (the default in `selectionOps.ts`), preventing newly expanded cards from staying buried behind neighbors. Loads, composite passes, and collapses never restack cards.
- **Fixed temporary lifts:** Isolate endpoints, open group pickers, and selected cables retain explicit `z-index` overrides.
- **Why `zIndex` instead of DOM reordering on select:** Keeping group bodies below members requires RF's `zIndex` bands, and leaving DOM order stable on selection avoids closing native form popups inside cards (so `pointerdown` suppression on form controls only needs to stop drags). **Reopen if:** Cards stack unexpectedly after selection, or a UI control requires raising the most recently selected card on top.

Tests: `selectionOps.test.ts` checks that `restackOrder` moves selections to front or back in their existing relative order, steps forward or back past the nearest overlapping card, leaves non-overlapping cards unchanged, and moves selected pairs as a block; it also verifies that `reorderNodes` updates the saved and RF order while rejecting orders that do not name every node exactly.

### Node width and height

**MUST:** `node.width` and `node.height` always mirror the node's measured rendered size. `NodeCard`'s `ResizeObserver` overwrites both on every layout so the minimap silhouette and cable geometry stay accurate.

- Both dimensions persist for every node, but only declared size-owner classes read `init.width` and `init.height` back on load—specifically surfaces resized by user drag (annotation frames, composite cards, groups, and overlay hosts). For all other classes, saved dimensions remain inert and the class default plus fresh measurement take precedence.
- Any class with a resize gesture must either restore `init.width` / `init.height` on load or store its size through `nodeSizeStore` (as Display's resize grip does via its own persisted `sn.size` channel).
- Non-resizable classes must never start reading `init.width` or `init.height`.

Separating measurement mirroring from size ownership prevents silent drift in both directions: a resizable class that forgets to restore its saved size loses user resizes on reload ([[save-format#A save loses nothing quietly]]), while a compute card that reads saved dimensions freezes stale measurements into its layout. Layout algorithms read dimensions through `measuredBox()` ([[auto-arrange-tidy#Size reads]]).

## The dot grid

`snapToGrid` uses `[DOT_SPACING, DOT_SPACING]` (24 px), matching the arrow-key nudge grid. Objects passed as `<ReactFlow>` props (the snap grid, node and edge type maps, minimap styles, and delete keys) live at module scope so fresh object references never force redundant flow re-renders.

Canvas background color and grid dots render as a single opaque backing in graph coordinates (`CanvasBacking`, mounted via `ViewportLayer`) instead of RF's `<Background>`:

- A `div` spanning `±BACKING_SPAN` canvas units per side (a multiple of `DOT_SPACING`) paints `--canvas-bg` as its CSS background color. Keeping the solid color on the `div` lets the browser recognize the backing as opaque so the pan layer stays unsplit ([[#Drag performance]]); an SVG fill or scaled surface does not count as opaque.
- Beside it, an SVG scaled back to screen pixels (`scale(1/zoom)`) draws RF's exact dot tile (`DOT_SPACING × zoom` wide, with a dot of radius `zoom` inset by `zoom` from the tile corner in `--canvas-dot`). Screenshots against RF's `<Background>` match within 3/255 channel levels at every zoom. Drawing dots in screen units avoids the soft, dim rasterization of canvas-unit SVG patterns when zoomed out.
- The backing renders at `z-index: -1000` (below standoffs and all node bands) with `pointer-events: none` so presses pass through to the pane. `hideGridDots` hides only the SVG while keeping the solid background color.
- The dot SVG covers a three-screen window of whole `DOT_SPACING` cells anchored on the cell under the viewport center rather than spanning the full `±BACKING_SPAN` (which grew to roughly ten million pixels at high zoom and jittered during pinches). It re-renders only when zoom changes or the viewport center crosses a cell boundary, never during small pans within a cell.
- Unlike RF's screen-space `<Background>`—which rewrites `x`, `y`, and tile size on every camera frame and forces full-screen pattern re-rasterization even with pan-layer promotion—the world-space backing rides the promoted pan layer at a fraction of the raster cost and supplies the opaque first chunk needed to keep the pan layer intact (`scripts/zoom-perf-probe.mjs`; measurements in `docs/canvas-frame-cost-findings.md`).

**Reopen if:** The canvas needs a grid style the backing cannot draw (such as lines or crosses), or panning reaches beyond `BACKING_SPAN`.

## Pane and wrapper styling

- `.sol-rf-appcanvas` identifies the app-canvas container; dock and drill-in stylesheets (`ReportOverlay.css`, `InspectorPanel.css`, `compositeEditor.css`) size and hide the canvas through this class.
- The pane shows a default pointer cursor at rest and a grab hand only while actively panning, overriding RF's default always-on `grab` cursor. A locked canvas keeps `grab` because panning is then the sole gesture. Because RF styles its cursor on the pane's `::before` inside the `xyflow` CSS cascade layer, unlayered `::before` rules in `flow.css` win regardless of load order.
- The canvas layer sets `touch-action: none` (disabling text selection and touch callouts) so touch moves route to canvas gestures instead of browser page scroll and zoom while keeping field taps and focus working.
- RF's MiniMap renders inside Solenoid's `.solenoid-minimap` window: RF's default margin and inset yield to the window's measured position, and its `<svg>` stays transparent so the overlay background shows through.
- Cards size themselves (`NodeCard` sets width), leaving RF's wrapper unstyled. Any node type without a registered component falls back to the generic `SolFlowNode` card with simple value previews (`flow/preview.ts`; containers format like chips as `rows × cols Name`, using the longest column for Frame and Cube row counts).

Tests: `flowPreview.test.ts` verifies that Cube and Frame row counts use their longest column, matching chips.

## Cables

Each cable renders as an SVG `<g>` inside RF's shared edge SVG (`FlowCableEdge.tsx`).

- **Visible stroke and hit path:** Visible strokes use RF `BaseEdge` elements with inline styles so RF's default edge CSS cannot recolor selected paths, and carry `pointer-events: none`. Pointer interaction belongs solely to the `.solenoid-cable-hit` path carrying `data-conn-id`.
- **Disabled RF hit path:** RF's built-in interaction path is disabled (`interactionWidth: 0`) so it cannot sit above `.solenoid-cable-hit` and intercept `closest()` lookups or context-menu targeting.
- **Dragged connection line:** `FlowConnectionLine` renders an in-progress drag with Solenoid's own cable router and socket type color instead of RF's plain fixed-color bezier. `draggedCableArgs` launches the line from whichever side the origin handle faces (respecting flipped sockets) with the cursor end facing back: dragging from a normal output leaves rightward toward the cursor, while dragging from an input treats the cursor as the source arriving into the socket. Routing and ribbon rules live in [[cable-rendering-knobs]].
- **Connection start and visual cues:** Starting a cable drag blurs any focused field first (`onConnectStart`) so pending text edits commit before wiring; callers rely on this rather than duplicating it. During the drag, the origin socket lights up, the canvas root adds `solenoid-canvas--cabling` (causing `socket.css` to expand socket catch zones and re-enable mobile drop targets), and any valid target socket within RF's `connectionRadius` lights up once validated.
- **Cable-change settlement:** Every live cable mutation on either surface—including programmatic edits inside components—flows through the cable-change pipe ([[B11]] maximalMerge). `settleCableChange` reconciles Format Controller and wildcard types, bumps the connection version, rescans FC unit mismatches, and re-derives group collapse, after which the stack's `afterCableChange` recomputes (a targeted pass from the cable's target on the main canvas, or a no-op in drill-ins where the topology pipe already recomputes from the breadcrumb root once per burst). Under a rebuild gate, the pipe defers work: the main gate marks bulk topology dirty for `withGraphRebuild`, and bulk edit scopes settle once at the end. Dropping a cable onto empty canvas can open the quick-wire Add menu ([[add-menu]]).

Tests: `cablePaths.test.ts` checks that `draggedCableArgs` exits a normal output rightward with the pointer end facing back, exits a flipped output leftward from inside its glyph, and treats the pointer as source when dragging from an input (entering flipped inputs from the right).

## Sockets

Every socket renders inside an exact 12×12 box (`display: block; line-height: 0`, enforced globally in `nodeCard.css`; [[#The socket box and its row]]), except Conduit lane squares, which size to the lane geometry and compute cable tips mathematically.

- **Handle wrapping (`FlowSocketHandle.tsx`):** A handle reset by `.sol-rf-handle-reset` wraps each socket glyph so RF measures the handle box and anchors cables at its outer edge at mid-height.
- **MUST — Storeless handle markup:** `FlowSocketHandle.tsx` renders RF's handle DOM directly—with the same `react-flow__handle` classes and `data-handleid`, `data-nodeid`, `data-handlepos`, and `data-id` attributes, wiring drag starts via `XYHandle.onPointerDown` and click-to-connect via `XYHandle.isValid` from `@xyflow/system`—without using RF's `<Handle>` component or subscribing to RF's store.
  - React Flow 12's `<Handle>` subscribed every socket to RF's store merely to toggle `connectingfrom`, `connectingto`, `valid`, and `connectionindicator`, re-running one selector per socket on every pan frame. On large seeds, sockets accounted for roughly one third of store subscribers; removing those subscriptions cut camera update work by about a third and reduced mobile pan main-thread time by 7% to 15% (`docs/canvas-frame-cost-findings.md` § 3).
  - Because `@xyflow/system` only reads `source`, `target`, `connectable`, and `connectableend` (and the remaining classes only toggle `pointer-events`), the handle keeps the idle class set (`connectable connectablestart connectableend connectionindicator`) permanently. Nothing styles `connectingfrom`, and target highlighting comes from `litTargetStore` ([[#World-coordinate overlays]]).
  - `@xyflow/system` is pinned to the exact version used by `@xyflow/react` so both share one `XYHandle` implementation and upgrade together.
  - **Reopen if:** An RF upgrade changes `HandleComponent` markup or `XYHandle` arguments, styling requires connecting classes, or RF removes store subscriptions from `<Handle>`.
- **Relative positioning:** The reset handle uses `position: relative` rather than `static`. Because the socket wrapper's pointer-catch halo (`[data-socket-side]::before` in `socket.css`) is positioned, a static handle paints underneath it, letting the wrapper swallow presses and start a node drag instead of a cable.
- **Socket overlap:** Every cable drawer extends each endpoint `SOCKET_OVERLAP` (2 px, via `intoSocket` in `cablePaths.ts`) inside the glyph so anti-aliased strokes never leave a light seam against the half-pixel handle edge (2 px tucks safely inside every glyph, including the hollow "any" ring, and edges paint behind nodes). Collapsed-group pills and Conduit lanes compute their own endpoints and skip this overlap.
- **Anchor and row alignment:** Sockets anchor against `.solenoid-node__content` (excluding the card header), straddling the card edge with `left: -5` or `right: -5` positioned against `__content`. Neither `.io-row` nor `__body` may establish a positioning context. Vertical position is always measured per row (`MeasuredSocketRow`), never hardcoded. Conduit socket tips come from `conduitLaneOffset` rather than measured handles ([[conduit-lane-faces]]).
- **Dynamic socket updates:** `SolNodeAdapter` calls RF's `updateNodeInternals` whenever sockets are added, removed, or reordered; its `emit` callback is a stub because only `NodeSocket` consumes it on this surface and renders the handle directly.

### Socket anchors

React Flow re-measures handle boxes when a card resizes (via its own observer) or when `SolNodeAdapter` requests it. Because socket row tops are measured in a post-layout microtask batch (`useRowSocketTop` in `layoutBatch.ts`), a growing card (such as a table preview populating when a Frame arrives) triggers RF's resize measurement before the rows below the growth shift, which previously left cables 5 to 10 px above their socket dots. Whenever a socket's measured top changes, `socketMoved` (`flow/remeasure.ts`) therefore schedules a follow-up re-measurement, coalescing with adapter requests into a single `updateNodeInternals` call per animation frame for every affected card.

### The socket box and its row

**MUST:** Every socket renders as a fixed 12×12 box (`display:block; line-height:0`) inside its own measured row, deriving its vertical position exclusively from row measurement—never from a fixed constant or a CSS `transform`. Whenever a card has two or more sockets on one side, each socket must occupy its own row (`InlineInputs`, `InlineOutputRows`, `MeasuredSocketRow`, or a card-specific measured row such as the Equation card's `EquationVarRow` and `EquationOutRow`). `NodeShell` lays out output sockets only as bare dots; any card with inputs must render them itself.

React Flow places cable endpoints by measuring the handle box wrapping each socket. Any CSS `transform` or unmeasured constant offsets that measurement so cables terminate beside the dot, and sockets without their own row all fall back to `--out-socket-top, 50%` and silently stack on top of one another on the same pixel (a regression that previously stacked four Geocode outputs on one dot and hid two Weather inputs).

**Exception — Conduit lane squares:** Each Conduit lane square is itself the socket, sized to the lane geometry (`--socket-size`, equal to the base square times the collapse scale, with a 9 px fallback) and rotated with the block, while its cable tip is computed mathematically from `conduitLaneOffset` rather than measured from RF's handle box ([[conduit-lane-faces]]). **Removed by:** Switching Conduit cable tips to read RF's handle box.

## Flipped sockets

Opted-in nodes can flip their sockets horizontally, placing inputs on the right and outputs on the left.

- **State:** `socketFlipStore` stores a per-node set (structured like `collapseStore`), persisted per node as `SavedNode.flipped` in the text format's `positions` section and restored in `rebuildGraph`.
- **Opt-in types:** Node classes opt in via `flippableNodes.ts` (`isFlippableNode`, matched by constructor name), which enables Flip / Unflip in the right-click menu. Display is the first node type to opt in.
- **Visual-only swap:** Three places read the flip state and swap only visual side while keeping every Handle's semantic `type` (`source` / `target`), connection legality, and dataflow direction intact:
  - `NodeSocket` swaps CSS `left` and `right`.
  - `FlowSocketHandle` swaps the RF `Position`.
  - `FlowCableEdge` swaps each endpoint's `CablePosition` passed to `getCablePath` so flipped outputs leave leftward and flipped inputs enter from the right.
- `data-socket-side` remains semantic, and DOM lookups follow the flip automatically because they measure the socket dot.
- Toggling flip calls `rerenderNode` so RF re-measures the moved handles.

Tests: `socketFlip.test.ts` verifies toggling and setting flip state per node, notifying subscribers, forgetting nodes, clearing on rebuild, and restricting flippability to opted-in types (Display).

## World-coordinate overlays

Overlays drawn in graph coordinates render inside RF's viewport portal (placed within the transformed viewport after the edge and node layers) using `ViewportLayer` (`flow/ViewportLayer.tsx`) rather than RF's `<ViewportPortal>`. RF's `<ViewportPortal>` runs a canvas-wide `querySelector` inside its store selector on every store update, charging every pan frame once per overlay. For the same reason, per-socket and per-card components never subscribe to RF's camera (`useViewportStore`) or connection store (`useConnection`); instead, `FlowConnectionLine` publishes the hovered valid drop target to `litTargetStore`, which notifies only during cable drags.

Every surface mounts `PendingCableLayer`, whereas `StandoffLayer` and `DrawnCableLayer` mount only when the host enables `standoffs` or `drawnCables` (main canvas only). Rendering an overlay as a sibling of `<ReactFlow>` would place it in screen space instead of moving with the camera. The armed drawn-cable tool is the sole screen-space exception: because its capture sheet intercepts pointer events before the pane sees them, it pans the camera itself via a screen-space nudge on the surface ([[drawn-cables]]).

## Semantic zoom

Far-zoom card simplification (`html.solenoid-semantic-zoom`, with pure CSS hiding card details as described in [[components]]) toggles on raw CSS scale at `0.3` (`SEMANTIC_ZOOM_SCALE`), without multiplying by `devicePixelRatio`. Each surface owns the toggle for its own zoom via `syncSemanticZoomFor` inside its viewport drivers.

Folding `devicePixelRatio` into the threshold caused the switch to trip at different apparent card sizes across displays, whereas readability depends on apparent size. At scale `0.3`, a 200 px card renders at roughly 60 px—small enough that body text is unreadable while the card remains a clear block—keeping the switch conservative so it only activates in far overviews.

## Selection

React Flow owns the canonical selection state. `mirrorSelection` (`flow/selectionMirror.ts`) mirrors RF's selection into model `selected` flags (read by chrome and cards off the node payload) and into `cableSelectionStore` (read by the Cable Inspector, delete verbs, and selected-edge styling). Synchronization works in reverse as well: cables selected from Solenoid code (via hit paths or run selection) update RF's edge selection while preserving object identity on untouched edges so they skip re-rendering.

- **Mutual exclusivity:** Node selection and cable selection are mutually exclusive in chrome verbs; drawn-cable, standoff, and isolate-endpoint selections are each exclusive with all other selections.
- **Visible-only selection ([[C52]] visibleSelection):** Every selection surface targets only visible items. `Ctrl+A` selects only nodes not hidden inside collapsed groups and not receded by isolate, and creating a group from the selection skips hidden members. Collapsing a group removes its hidden members from the selection (`setGroupsCollapsed`), and entering isolate removes receded cards (`isolate.ts`), ensuring Delete, nudge, and copy never modify hidden cards.
- **Touch-select mode:** While touch-select mode is active ([[pointer-gestures#Touch-select mode]]), RF's multi-selection flag stays on and empty-pane dragging draws a lasso instead of panning.
- **Efficient mirroring:** `mirrorSelection` uses a direct store subscription instead of RF's selection-change hook, because RF's hook walks every node and edge on every store update including camera frames. On this controlled flow, `mirrorSelection` scans only when RF receives new `nodes` or `edges` array references. **Reopen if:** Selection can mutate inside RF without replacing those arrays (such as an uncontrolled flow or an RF upgrade that selects internally).

Tests: `groupPushRecords.test.ts` checks that collapsing a group removes hidden members from selection while keeping visible cards selected; `flow/selectionMirror.test.ts` checks immediate and incremental selection reporting and confirms that camera updates preserving both array references trigger zero scans.

## Context menus

React Flow reports which layer a right-click hit (node, edge, or pane), and `canvasContextMenu.ts` resolves Solenoid's finer targets along one native `contextmenu` path (a touch long-press is the browser's own synthesis of `contextmenu`; [[touch-gestures]]).

- **Socket priority:** Socket hit-testing runs first on both node and pane right-clicks because socket dots straddle card edges and can land on either layer. The resolver picks the socket directly under the pointer or the nearest socket within a small radius around the 12 px dot.
- **Active text fields:** Right-clicking inside an actively edited field preserves the browser's native context menu.
- **Cable menu:** When the clicked cable belongs to the current multi-selection, the menu acts on the entire selection; otherwise it acts on that cable alone. Ribbons expand to all their member lanes in either case. Ghost cables open no menu.
- **Node menu:** Right-clicking performs no selection surgery: the menu acts on the selection if the clicked node is selected, or on the clicked node alone otherwise. It offers Pin for a group or any node with outputs other than a Conduit or Format Controller; Link with Standoff when exactly two linkable nodes are selected (including the clicked node) and not already linked (excluding Conduits, FCs, group members, and docked nodes; [[standoffs]]); Flip for opted-in flippable nodes; and Lock position for groups.
- **Pane menu:** Right-clicking the pane opens the Add menu unless isolate mode is active.
- **Locked canvas:** Every menu above is suppressed or restricted to view-only actions as defined under gate 8 of [[#The canvas keyboard]].

Tests: `lockedContextMenus.test.ts` verifies that on a locked canvas a socket offers no Attach Format Controller, a cable opens no menu and preserves cable selection, and the node menu stays view-only without standoff linking.

## The canvas keyboard

- **Code:** `installCanvasKeyboard` in `canvasKeyboard.ts`; `modalGuard.ts`.

`FlowSurface` installs `installCanvasKeyboard` once per surface as a `window` `keydown` listener over that surface's refs. A composite drill-in installs its own listener while the main canvas stands down (`standsDownWhenDrilled`).

**Priority gates** (evaluated in strict order):

1. **Compute overlay:** While `computeOverlayStore` is active, every key returns immediately so queued keystrokes cannot mutate the graph mid-pass. This is the only gate that outranks `F9`.
2. **Drilled-in main canvas:** The main canvas returns on every key except `F9` while a composite drill-in is open.
3. **Presenting:** Presentation mode returns on every key except `F9` so arrow keys never nudge still-selected nodes on the hidden canvas.
4. **Modal guard:** Any key fired under a modal or pop-up (`keyUnderModal`) returns except `F9`, preventing Enter in a confirmation dialog from opening the palette or `A` under a Frame Input pop-up from opening the Add menu. Overlays declare themselves in the DOM (`aria-modal` dialogs or pop-up overlays), while dialog-less surfaces (the command palette, Function Reference, Settings, Shortcuts) are checked via their stores. The guard evaluates at capture time and stamps the result onto the event so a key that closes a modal still counts as under it.
5. **`.nokeys` opt-out:** Any key whose target has a `.nokeys` ancestor returns except `F9` ([[pointer-gestures#Opt-out classes]]).
6. **`F9` recompute:** `F9` triggers recomputation and remains active while typing, presenting, drilled in, or under a modal as the last remaining recompute path.
7. **Armed draw tool:** Outside text fields and without Ctrl/Cmd, the armed drawn-cable tool takes modal priority before the palette and isolate: Escape disarms it, Enter finishes the run, and Backspace drops the last point.
8. **Locked canvas:** A locked canvas is view-only. Edit keys stand down—Delete, nudge, paste, Tidy, Cleanup, group create, Wrap as Composite (`Ctrl+Shift+G`), Autofit, expand/collapse, `[` and `]` rotation, undo, and redo. Because the menu bar, command palette, and touch controls dispatch these actions through `fireMenuKey`, menu Tidy and Cleanup stand down through this same gate. The Add menu refuses to open from every entry point (`A`, the menu bar and toolbar `+` via `addMenuRequest`, and pane right-click). Context menus (`canvasContextMenu.ts`) match this boundary: sockets open no menu (Attach Format Controller adds a node), cables open no menu (Insert Conduit and Delete both edit, and targeting would select the cable), and the node menu drops Unpack composite, Link with Standoff, Flip sockets, and Lock position while keeping Inspector, Edit contents, Isolate, Where used, Pin value, and Add comment. View keys (command palette, isolate, chrome toggle, Tab, `F9`) remain active.

**Bare keys** (outside text fields, without modifiers):

- **Delete / Backspace:** Pressing Delete or Backspace deletes a selected drawn cable or standoff directly because neither lives in RF's selection and RF never fires `onBeforeDelete` for them.
- **Enter:** Pressing Enter opens the command palette unless the Add menu is open; the field gate ensures committing an inline input never triggers the palette.
- **Escape:** Pressing Escape exits isolate mode when active.
- **Arrows:** Pressing arrow keys nudges the selection by `DOT_SPACING`, or four times `DOT_SPACING` with Shift (handled before the Shift branch). Each affected node moves once, expanding the move set to whole standoff clusters so re-settling never pulls a nudged endpoint halfway back; docked FCs ride with their hosts, standoffs settle, and an autosave schedules. With nothing selected, arrow keys do nothing. Because nudging is asynchronous, the handler decides `preventDefault` from a synchronous selection check.
- **Tab / Shift+Tab:** Pressing Tab or Shift+Tab toggles all chrome anywhere on the main screen, including from focused toolbar buttons or cards, preventing Tab from walking canvas controls (`tabTogglesChrome` in `chromeToggle.ts`). Text fields keep Tab (committing and moving focus), as do popups, menus, dialogs (matching their ARIA roles, `sol-popup`, `sol-mpanel`, open menubar menus, or the Add menu), and anything outside `.solenoid-app`.
- **`[` and `]`:** These shortcuts match by produced character (`e.key`, because physical keys vary across keyboard layouts and the Shortcuts reference displays the character) and rotate the selection one step. A selected standoff rotates its axis by 45° exclusively (since standoff selection is exclusive with node selection); otherwise every selected Conduit and Angle Dial rotates. The event is consumed only when something rotated.
- **Letters** (matched by physical key `e.code`): `I` toggles isolate when `ISOLATE_ON` is enabled (currently off, so `I` passes through), `A` opens the Add menu at the cursor, `G` groups the selection, `T` runs Tidy, `C` runs Cleanup, `E` expands or collapses groups, `F` autofits groups, and `N` toggles the Navigator. `E` and `F` target selected groups plus the parent group of any selected member, or every group when nothing is selected.

**With Ctrl or Cmd:**

- `/` (matched by `e.key`, since punctuation moves on non-US layouts) toggles the Function Reference, and Comma opens Settings.
- `S` saves (`Shift+S` forces the dialog), `O` opens, and `Shift+L` reloads the current document without clashing with browser reload shortcuts. All three work even inside focused fields, calling `preventDefault` to suppress the browser's save and open dialogs. Every shortcut below is skipped inside focused fields.
- `Shift+G` wraps the selection as a Composite, `A` selects all visible nodes, `C` copies, and `V` pastes at the cursor (disabled while isolating or locked).
- `Z` undoes; `Shift+Z` and `Y` redo.

Tests: `modalGuard.test.ts` checks that closed overlays and surfaces return `false`, active DOM modals/pop-ups or open dialog-less surfaces return `true`, and the capture-time result stays pinned on the event.

## Deleting a selection

- **Code:** `deleteSelection`, `deleteCables` in `canvasActions.ts`.

`deleteSelection` is the single deletion verb shared by both surfaces across RF's `onBeforeDelete`, the canvas keyboard, and the touch delete button. `onBeforeDelete` always returns `false` so Solenoid mutates the model directly and lets RF follow via the topology pipe—preventing RF's built-in delete from also deleting a group's member nodes. A `DeleteScope` encodes host differences: whether main-only layers (drawn cables, standoffs) apply, which nodes are protected (a drill-in protects its boundary port markers), and the surface's `EditScope` rebuild gate and bulk settle (`activeGraph.ts`: `bulkSettle` on the main canvas; `settleCableChange` in a drill-in, where the topology pipe triggers recomputation).

Deletion targets the current selection plus every Format Controller docked to a deleted node at any depth (`deleteSet`). Because a docked FC belongs to its host entity (consistent with copy, isolate, nudge, and Wrap as Composite) and formats nothing once its host disappears ([[C118]] formatTravelsWithValue), deleting a host always removes its docked FCs so none are orphaned.

1. On the main canvas, a selected drawn cable deletes on its own and calls `commitDrawn()`.
2. On the main canvas, a selected standoff deletes on its own and schedules an autosave.
3. Otherwise, selected cables and nodes delete inside the rebuild gate so bulk deletion avoids running O((nodes + cables) × nodes) per-item `connectionremoved` and `noderemoved` sweeps:
   - Selecting any lane of a ribbon deletes every lane in that ribbon; any ghost cable among them commits first and is then removed.
   - Docked FCs unsplice (`removeFcInline`) and delete before all other doomed nodes so consumers revert to solid cables on the host socket, allowing a host deleted alongside its FC to see its own wiring and splice cleanly.
   - Each deleted Conduit leaves one ghost cable per lane (`conduitGhostSpecs`) because single-in/single-out splicing cannot span multi-lane bundles.
   - Any other node with exactly one incoming cable and one outgoing cable splices out: the node and both cables are removed, and a ghost cable bridges its source directly to its consumer unless that would create a self-loop or duplicate an existing cable. Clicking the ghost adopts it.
   - All remaining selected nodes delete along with all their attached cables.
4. Once the rebuild gate closes, suppressed settles execute once in the same order as per-event sweeps: stores forget every deleted node, group membership rebuilds, the scope's settle runs, and any deleted group restores the pushes it caused.

`deleteCables` (invoked by the cable context menu's Delete item) commits any ghosts and removes the targeted cables.

Tests:

- `deleteSelectionScope.test.ts` checks that deleting a docked FC returns consumers to the host with solid cables, that docked FCs delete before their host when both are selected, and that a drill-in scope protects boundary markers, leaves main-canvas layers untouched, and settles once.
- `fcChainDelete.test.ts` checks that deleting the middle FC of a host-FC-FC chain removes the downstream docked FC while keeping computation intact, deleting a host alone takes docked FCs at any depth, and nodes already removed mid-pass are skipped.
- `nodes/conduit.test.ts` checks that `conduitGhostSpecs` pairs each `in_i` with `out_i` by lane index, skips incomplete lanes, self-loops, and existing cables, and deduplicates the rest.

## Copy and paste

- **Code:** `copyPaste.ts`, `savedNodeBody.ts`.

`copyPaste.ts` operates on the active graph so copy and paste work identically on the main canvas and inside composite drill-ins.

- **Copy (`Ctrl+C`):** Copy collects the selected nodes via `copySet`. Selected groups include their members, and copied nodes include their docked FCs as part of the host entity. Composite boundary markers are always excluded, even when inside a selected group, because they represent composite ports and would paste as portless orphans.
- **Snapshot clipboard:** The clipboard captures an immutable snapshot per node: its constructor, its saved body (`savedNodeBody`—a deep copy of `extractInit` per [[save-format]], the `literals` and `stringLiterals` maps, plus size, collapse, flip, and section-fold state), its position relative to the selection's top-left corner, all cables internal to the copied set, and the copied nodes' Frame column formats. Subsequent edits or deletions to the originals never alter what pastes.
- **Cloning:** Each clone runs `new Ctor(init)` from a fresh copy of the snapshot and restores `literals` and `stringLiterals` afterward so constructor defaults cannot overwrite them. Placeholders rebuild from their saved body with their copied socket keys (`placeholderFor`).
- **Paste (`Ctrl+V`):** Paste places the clones at the mouse position plus `PASTE_OFFSET` (30 canvas units):
  - Group member lists remap to clone IDs and drop uncopied members so pasted groups never steal originals. Docked FC `hostNodeId` references remap the same way (undocking if the host was not copied), and Presentation steps remap so duplicated decks fly to their own cloned nodes.
  - Card presentation state (size, body collapse, socket flip, section folds via `restoreNodeState`) and Frame column formats restore from the snapshot. Docked FCs whose host came along re-dock onto the cloned host (`dockSelf`, with the copied cables already carrying the splice), and FC types reconcile once (`reconcileFcs`). Sequenced identities claim fresh sequence numbers (`assignFreshSeq`), and every clone receives a fresh unique name because the originals remain on the canvas.
  - All additions run inside the surface's edit scope (`editScopeFor`, targeting the drill-in when open). The gate skips per-`nodecreated` group absorption (keeping pasted membership intact rather than absorbing clones into an underlying group) and skips per-`connectioncreated` cable settles. Composite clones hydrate their captured subgraph once added, and cables re-add while skipping any incompatible or duplicate connections.
  - Existing selection clears and the pasted clones become the new selection via the selection slots (which a drill-in swaps to its own level). Because RF does not yet hold wrappers for newly pasted clones when selection is set, `syncTopology` (`mergeFlowNodes`) applies the model's `selected` flag to nodes RF has not seen yet while preserving RF's selection on existing nodes. Finally, the scope settles once: `bulkSettle` renders only the pasted nodes on the main canvas, while `settleCableChange` settles a drill-in level and its topology pipe recomputes from the breadcrumb root.

Tests: `copyPasteSnapshot.test.ts` verifies that copying a host includes its docked FC while excluding boundary markers, Placeholders paste as Placeholders with remapped references, paste reflects the snapshot rather than later edits, clones become selected with docked FCs re-docked onto cloned hosts, size and Frame column formats carry over, drill-in pastes use their own scope, and `mergeFlowNodes` initializes selection for unseen nodes while keeping RF's selection for known ones.

## Format Controller docking

- **Code:** `fcDocking.ts`, `canvasGeometry.ts` (`socketLocalCenter`).

A Format Controller (FC) can dock onto another card's socket and move with it while formatting display only ([[C118]] formatTravelsWithValue). Because `fcDocking.ts` is pure over an editor, view, container, and FC, both the main canvas and composite drill-ins share it.

- **Snapping:** `findDockTarget` finds the nearest host socket whose pairing edge lies within `DOCK_SNAP_CANVAS_PX` (34 canvas units, computed as screen distance divided by zoom so zoomed-out canvases do not snap across long distances). Host outputs pair with the FC's input edge, and host inputs pair with its output edge. An FC can never dock onto another FC—neither by drag (`canAttachFc` rejects FC hosts) nor via context menu (right-clicking an FC's own socket opens no socket menu).
- **Placement (`computeDockedCanvasPos`):** On a host input, the FC attaches to the left with its output edge meeting the socket; on a host output, it attaches to the right. Vertical centering uses the FC's measured height so stale estimates never drop it several pixels low. The anchor sums the host's model position and the socket's local offset inside the host wrapper—both read from the same DOM frame so placement stays accurate even before the wrapper commits a new position (such as post-Tidy snaps one frame after moves)—falling back to screen-to-canvas conversion when needed. The offset snaps to the half-pixel grid before rounding the final position to whole canvas pixels, preventing odd FC heights from shifting a pixel off their saved coordinates on reload and preventing fractional edges from making group Autofit creep across re-docks.
- **Following the host:** `repositionDockedFor` re-seats every FC docked to a host while skipping any selected FC currently being dragged. The main canvas registers it via `setRepositionDocked` and drill-ins swap in their own copy so docked FCs track resizes, format changes, and Tidy runs at any level. Dropping a dragged FC re-homes it to the nearest valid socket or releases its dock.
- **Splicing (`insertFcInline`):** Docking splices the FC into the host's data path without changing values while routing cables through the FC. On a host output, existing consumers rewire to the FC's `out` and the host feeds the FC's `in`. On a host input, splicing runs only when a cable already feeds that input (rewiring the source into the FC and the FC's `out` into the host input); an unwired input simply receives the annotation.
- **Unsplicing:** `removeFcInline` reverses the splice and must run before `undock()` or mutating `hostNodeId`, because it reads the host, socket, and side. If a wired FC has no host or its host no longer has that socket, `removeFcInline` bridges the FC's input source directly to its output consumers.
- **Releasing (`releaseDock`):** Dragging an FC away from every socket releases its dock without unsplicing, keeping it inline as a free FC so downstream consumers never lose their values. Otherwise, consumers return to the host output (or the source returns to the host input) and the FC's cables drop.
- **Context-menu attach:** `attachFormatController` adds the FC, docks it once `addNode` assigns its ID (`dockSelf` needs that ID so the FC does not land at the canvas origin), positions it, splices it inline, and recomputes.
- **Socket local offset:** `socketLocalCenter` walks and sums the offset chain from the socket up to its card wrapper so zoom never enters the calculation, returning `null` if the socket is undrawn or its chain does not reach the card.

Tests:

- `deleteSelectionScope.test.ts` verifies that `removeFcInline` bridges source to consumers when the host socket is missing.
- `fcDockReload.test.ts` verifies that a docked FC preserves its saved date style across load-time type transitions and adopts the cell's family on reload.
- `canvasGeometry.test.ts` verifies that `socketLocalCenter` sums the offset chain and returns `null` for undrawn sockets.

## Isolate

Isolate is a view-only focus mode: cards in the focus set stay visible while all other cards recede. Entering isolate removes nothing from the graph, writes nothing to saves, and records no undo entry.

- **Feature gate (`ISOLATE_ON`):** Isolate, Isolate chain, and Where used are currently disabled via `ISOLATE_ON = false` in `isolateStore.ts`. While disabled, every entry point in `isolate.ts` returns `false`, the `I` shortcut passes through, and the node menu, command palette, and shortcuts list omit isolate items. All rendering and boundary code remains in place behind that single flag so enabling it restores every entry point; isolate tests run only while the flag is enabled.
- **State and entity expansion:** `isolateStore` stores the active focus set (`null` when inactive), a mode label for the Isolate pill (such as `"Where used"`), and `isVisible(id)` (true when inactive or when the node belongs to the focus set). Endpoint selection on the isolate overlay is mutually exclusive with node, cable, and standoff selection. `isolate.ts` resolves through the active editor so isolate works inside drill-ins, always expanding selections to whole entities (groups include members, and nodes include docked FCs). `isolateChainOf` walks connected chains both upstream and downstream (seeded with group members so group-level cables are traversed, then re-expanded for everything reached); `isolateWhereUsed` walks only downstream from one node, distinguished visually by the pill label.
- **Boundary terminals (`isolateBoundary.ts`, `IsolateEndpoints`):** Boundary analysis identifies crossing entries (outside outputs feeding focused inputs, drawn on the left) and exits (focused outputs feeding outside inputs, drawn on the right). `IsolateEndpoints` draws two terminal cards—Input(s) and Output(s)—with one lane per crossing labeled by the outside card name and dashed cables connecting to focused sockets. Every surface mounts `IsolateEndpoints` in RF's viewport portal over its own editor and view (`z-index: 3` in `isolateEndpoints.css`) so it pans and zooms with the graph and redraws when focused cards move or re-measure (via a selector on RF's node lookup). Pressing a terminal selects and drags it, and starting a new focus resets both terminals beside the focus.
- **Dimming and interaction:** Receded cards fade out and ignore pointer events via `sol-isolate-dim` from `flowModel.nodeClassName`, re-stamped on isolate store notifications like `sol-member-hidden` because RF overwrites wrapper classes on selection changes (`canvas.css` applies `!important` `pointer-events` over RF's inline style). Positions, groups, and push records remain intact so moves made during isolate persist. The Add menu is suppressed while isolating, and pressing Escape exits.

Tests:

- `isolateActive.test.ts` checks that nothing enters isolate while disabled, and when enabled it isolates the main selection or active drill-in subgraph, targets the active editor's nodes, and drops receded cards from selection.
- `isolateStore.test.ts` checks that `chainClosure` traverses upstream and downstream within the connected component, unions multiple seeds, returns a lone seed, and terminates on cycles.
- `isolateBoundary.test.ts` checks splitting crossings into entries and exits, collecting multiple lanes per side, and returning empty results for self-contained focus sets.
- `flow/flowModel.test.ts` checks that receded cards receive `sol-isolate-dim`.

## Undo history

- **Code:** `flow/flowHistory.ts`, `flow/flowHistoryDigest.ts`, `graphDelta.ts`.

Undo uses a snapshot history ([[A1]] visualGraphCalculator). Every settled mutation records the canonical saved document (`serializeGraph`), so actions never need custom inverse handlers: restoring transitions the live canvas to the target snapshot via an incremental delta (`applyGraphDelta`) and falls back to a full `loadGraph` only when the delta cannot handle the change. Each snapshot stores top-level document fields plus one JSON string per node; unchanged nodes reuse the previous entry's string so history memory scales with what changed rather than duplicating full documents per step. The parsed document of the current entry is cached to compute the next entry's label.

- **Recording:** `schedule()` debounces snapshots by `COALESCE_MS` (400 ms), while `recordNow()` records immediately. Both ignore calls while a restore or rebuild is running. Snapshots identical to the current entry—or differing only by cards' measured `init.width` and `init.height` re-stamped after a restore mounts cards—are skipped so measurement drift never truncates the redo tail. Any new recorded snapshot clears the redo tail.
- **Recording sources:** `processGraph`'s graph-changed hook records component edits and schedules autosave; position-only mutations (nudges, group pushes, standoffs) bypass `processGraph` and record through `afterProgrammaticMove`; drawn-cable edits record through `commitDrawn()`.
- **Retention limits:** History keeps at most `MAX_DEPTH` (80) entries and `MAX_BYTES` (16 MiB, counted at two bytes per JSON character). Each entry counts only the node strings not shared with the preceding entry, while the oldest surviving entry counts in full. Eviction drops the oldest entries first while always retaining both the current entry and its immediate predecessor so the latest edit on a huge document remains undoable.
- **Restoring by delta (`applyGraphDelta(step)`):** `applyGraphDelta` serializes the live canvas, computes a pure diff against `step` keyed by card name (`diffGraphs`), and applies only the differences so the camera, selection, and untouched cards' nodes and caches stay intact:

  | What differs | Applied as |
  |---|---|
  | A card removed or added | Deleted along with its cables (and forgotten by stores), or constructed from the step as on load |
  | A typed value alone: inline fields (`literals`, `stringLiterals`, `literalKinds`), card title, or plain-assignment per-type fields (Value Input, Slider, and Angle Dial `value`, Frame Input `frameText`, Table Input and Grid Painter `tableText`, group `members`; listed in `IN_PLACE` in `graphDelta.ts`) | Written directly onto the live card, reported to the core via `named`, and type-settled via `reconcileTypesAfterEdit` so the card keeps its live node, view, focus, and drafts following the committed value |
  | Any other change to a card's type, `init`, name, trust mark, or omitted save field | Rebuilt from the step under a fresh live ID so its view mounts cleanly without stale drafts; references to the old ID (docks, group members, presentation steps) remap to the new ID and cables restore from the step |
  | A cable | Removed or added |
  | Size, fold, flip, or sections | Updated in stores with no compute pass |
  | Position | Applied via `moveNode` with no compute pass |
  | Side tables, drawn cables, palettes, or document metadata | Replaced whole from the step whenever they differ or cards were added or removed |
  | Stacking order | Reapplied via `reorderNodes` because rebuilt cards append to the top |

  Measured `init.width` and `init.height` changes alone do not trigger edits, nor do types recomputed by settlement (`SETTLED_INIT` in `flowHistoryDigest.ts`, such as a Format Controller's `socketDataType`, which remembers an emptied socket's type per [[socket-lattice#Requirements]] and therefore depends on edit history). Selected cards stay selected across rebuilds, and removed cards drop out of all group member lists. Next, cable settlement, group membership, and collapse run once, every card whose inputs changed (new or rebuilt cards, and cable targets) resets its downstream reach, and one additive pass renders that reach (`processGraph(undefined, reach, { topology })`) inside `withGraphRebuild(fn, { settled: true })` so Manual mode computes undos identically to loads without triggering a redundant `bulkSettle`. Finally, `applyGraphDelta` re-serializes the canvas and verifies it against `step` via `sameLanding` (ignoring top-level key order, cable order across distinct inputs, measured sizes, settled types, and empty literal maps), returning that verified snapshot for history to keep without re-serializing. Any mismatch, unknown card type, pack-set change, save-version mismatch, or thrown error falls back to a full load so undo can never diverge from loading the snapshot.
- **Full-load fallback and restore lifecycle:** The fallback `loadGraph` runs without the load curtain and restores the exact prior camera via `setCamera` (keeping mid-step pinch zooms unsnapped) so undo feels like an ordinary edit. Either restore path schedules an autosave and replaces the entry's stored snapshot with the resulting landed serialization so an untouched canvas never records a spurious diff that would cut the redo tail. Restores run one at a time inside a rebuild scope; both undo and redo flush any pending debounced record before opening that scope.
- **Baseline:** `reset()` binds to the `setClearHistory` slot so `loadGraph`'s end-of-load clear seeds the document's baseline labeled `"Opened"`. Restores skip `reset()` so undoing never clears the stack.
- **Labels and Session History:** `describeGraphDelta` (`flowHistoryDigest.ts`) generates each entry's label by diffing against the prior entry and joining parts with `"; "` in significance order: Added, Removed, Connected, Disconnected (a single cable formats as `"A → B"`), Renamed, and Edited (naming a single node or counting multiples). Because cards re-stamp measured `init.width` and `init.height` after every restore, dimension-only changes record nothing (`sameIgnoringDims`); group dimensions are user-authored, so a group grip resize or Autofit records an entry with the `"Edited document"` fallback. Moves appear only when nothing else changed (since moves accompany group tows and Expand Pushes). Remaining changes fall back to `"Changed standoffs"`, `"Drew a cable"`, `"Removed a drawn cable"`, `"Edited a drawn cable"`, or `"Edited document"`. `records()` returns applied transitions oldest-first for Session History, omitting the `"Opened"` baseline until eviction trims the baseline itself.

Each composite drill-in maintains its own independent per-composite history ([[composite-drill-in-mount-lifecycle]]).

Tests:

- `flow/flowHistory.test.ts` checks undoing within the coalesce window (preserving the pending edit and stepping back one entry), redoing within it (recording the edit and dropping the redo tail), byte-budget retention of the prior entry and listing all surviving entries after baseline eviction, restoring exact off-grid camera zooms, and sharing unchanged node JSON strings so a 4 MB table does not evict history.
- `flow/flowHistoryDigest.test.ts` checks the generated label for each change category.
- `graphDeltaChain.test.ts` runs six seeded live edits on every shipped example (delete, move, relabel, fold, rename, pin/comment, edit/copy, cut/rewire cable), undoes each step, and redoes each step, asserting that delta restores match captured saves and outputs (`STEPS=25 SALT=n` for stress runs).
- `groupMembersDelete.test.ts` checks that deleting a member removes it from its group and saved document.
- `graphDelta.test.ts` checks diff sorting; verifies delta undo/redo matches full-load saves and outputs across every shipped example; verifies in-place patching of typed values versus rebuilding on operator changes or dropped fields; verifies surgical resets and renders on input edits, deletions, Wrap as Composite, and Unpack; and verifies Manual-mode undo recomputation.

## The main canvas

`FlowCanvas` owns one editor, engine, and view stack for the application's lifetime. Documents load through the standard persistence and `documentStore` pipeline, and UI chrome reaches the canvas through `process.ts` slots. Once at startup, `FlowCanvas` registers the delete verb, docked-FC repositioning, Tidy and Cleanup, bulk settle (`settleCableChange` plus a compute pass after bulk topology changes like paste or unpack), standoff settle (the pure solver with locked groups pinned), and the per-node forget pipe. Its stack's `afterCableChange` runs targeted recomputation.

- Live node deletion re-derives group membership and collapse and restores pushes caused by any deleted expanded group (`settleNodeRemoved`, shared with the drill-in; [[stores#The rules]]). Inside a rebuild gate it stands down: whole-graph rebuilds run the forget-all pass once, while bulk edits forget only truly deleted nodes because Wrap as Composite and Unpack relocate nodes with their existing IDs.
- Opening a `/?seed=<id>` URL (from the Examples page) creates a new document from that seed and strips the query parameter so reloading or autosaving does not mint repeated copies.
- Global app chrome (toasts, dialogs, command palette) mounts beside `FlowSurface` rather than inside it because the main canvas wrapper switches to `visibility: hidden` while a composite drill-in is open ([[html-in-canvas#The GPU texture budget]]).

The showcase audit stage (`StaticFlowStage`, `?showcase`) provides a minimal non-interactive surface using real node components and live computed values with pan, zoom, and drag disabled. Callers populate its graph via the stack's editor and view verbs, and the stage mirrors topology into React Flow state.

## Ghost cables

A ghost cable renders dashed to signal that a connection is pending adoption or temporarily incompatible. Two mechanisms live outside the graph model in `cableState.ts`, selected by whether an underlying connection remains in the editor:

- **Option A — Surviving connection (`cableGhostStore`, keyed by live connection ID):** The connection remains real in the model and draws dashed until valid or adopted. This occurs when a node is spliced out of a chain or when an in-place socket retype stays wired. Storing ghost flags in a side set keeps the model's connection record clean for saves and copy/paste. Clicking a ghost adopts it only if its endpoints are currently type-compatible (splice ghosts always are; retype ghosts stay dashed until compatible again) and recomputes the target.
  - Because the engine sees a real connection, a ghost continues feeding values: a splice ghost passes the spliced-out node's input straight through, and a retype ghost passes whatever its source now outputs (which the target input's coercion guard converts to an error if incompatible).
  - Ghost status is view-only and unsaved, so reloading draws surviving connections solid. Whether ghost status should persist across saves or stop propagating values on type mismatches is tracked in `docs/backlog.md`.
- **Option B — Dropped connection (Input Switch pending reconnect: `cablePendingStore` and `cablePendingReconnect.ts`):** Toggling the Input Switch between One and Many retypes its `out` socket, and `retypeOutputCables` drops downstream cables that the new type cannot feed, leaving no live edge to draw dashed:
  1. Before the retype, `snapshotOutgoing` records all cables leaving `out`.
  2. Afterward, each dropped cable whose target node still exists becomes a pending ghost keyed by source, output, target, and input (making duplicate marking idempotent), storing the target input's label.
  3. Whenever the output type becomes compatible with that input again, the ghost reattaches as a real cable—matching the original input key first, or the unique input sharing the saved label (ambiguous duplicate labels keep the ghost waiting). Because One mode outputs `trueany` (compatible with every socket), flipping back reattaches all pending cables. Both drop-recording and reattachment run in a single pass on every retype.
  4. If another cable wires that single-cable input while the ghost waits, the user's cable wins and the pending ghost is discarded so a single-cable input never gains two cables. Any ghost whose target node disappears is dropped.
  5. `PendingCableLayer` renders each pending ghost dashed in Option A's stroke style directly from RF's measured handle bounds because no edge object exists.
  6. Pending ghosts are unsaved; `registerNodeForget` and `registerNodeForgetAll` clear them whenever either endpoint node is removed and on every document load.

Tests: `cablePendingReconnect.test.ts` checks idempotent marking across all four endpoint fields, removing individual ghosts and endpoint-node ghosts, reattaching by key or fallback label, waiting when incompatible or ambiguous, and discarding ghosts when the target disappears or another cable claims the input.

## Socket highlights

`cableState.ts` tracks socket highlights across three independent slots—the cable being dragged, the hovered cable, and the hovered socket—and lights a socket whenever any slot contains it. Keeping separate slots prevents a socket's `mouseleave` from clearing a cable's `mouseenter` as the cursor slides from a socket onto its cable. Writing an unchanged key skips notification because the drag slot updates on every pointer move and each notification re-renders every mounted socket, pill, and group summary. Only `NodeSocket` writes to the socket-hover slot.

## Controls inside cards

- Native form popups inside a node keep `stopPropagation` on `pointerdown` and `mousedown`, which also prevents starting a node drag (`stopDragStart` in [[pointer-gestures]]).
- Controlled `<select>` elements hold their state in `useState` and mirror changes to the node inside the change handler rather than forcing refreshes via `useReducer` forceUpdate.

## Error boundaries

Every render runs inside an error boundary (`components/ErrorBoundary.tsx`): one at the app root and one around every card (`SolNodeAdapter`). An app-level error displays the error message and component stack with a Copy button, while a failing card collapses to a small red box so the rest of the canvas continues working. Troubleshooting a blank screen should always request the copied error text first.

## Load performance

Two mechanisms keep graph loads fast ([[graph-load-teardown-performance]]): the topology pipe batches a rebuild into a single React commit, and `syncTopology` preserves object identity on surviving nodes so RF's memo skips unchanged cards and adding one node re-renders only that card.

## Drag performance

Card drags and canvas pans hold steady frame rates regardless of how many figures appear on screen:

- **Zero card re-renders during drags:** RF passes every card a fresh absolute position and `dragging` prop on every frame; `SolNodeAdapter`'s memo ignores both because no card reads them. Without that memoization, dragging a chart rebuilt every SVG mark on every frame, stalling over dozens of charts (`scripts/drag-probe.mjs` times drags and counts renders).
- **Stable figures on selection:** `ChartFigure` is memoized and the Chart card preserves its figure reference between recomputes so selecting a card never redraws its chart.
- **Isolated layer updates:** A drag re-renders only the dragged card's attached cables. Because RF stores the node list in `FlowSurface` state, every sibling layer (standoff, drawn-cable, pending-cable, HTML-in-Canvas, both cable inspectors, and drawn-cable capture) is memoized and subscribes directly to its stores; standoff bars and pending ghosts subscribe only to their own endpoints' boxes via RF store selectors.
- **Scoped hover updates:** Cards and pills subscribe to their own socket's highlight (`socketHighlightStore.isHighlighted(key)`) instead of the store version, so moving across a cable re-renders only the sockets it illuminates (`scripts/drag-probe.mjs` verifies render counts).
- **Group drag riding and paint clipping:** Because RF renders group members as siblings without adding `dragging` to them, `onNodeDragStart` adds `sol-riding` (carrying `will-change: transform`) to every member of a dragged open group and its nested groups, while the dragged open group clips its paint with a 24 px margin for its selection glow. Without paint clipping, browsers folded overlapping members into the group's compositing layer and re-recorded the whole group every frame (causing tile flashes on phones); clipping cuts group-drag painted area several times over and cuts raster time roughly in half.
- **Stable compositing layers mid-drag:** Moving items elevate above resting cards (`dragging` and `sol-riding` at z-index 1002, dragged open groups beneath their members at 1001), and chrome overlays over the canvas (Header, status bar, legend, Navigator, outline pill, HUD stack, minimap) carry `will-change: opacity` so they stay on dedicated compositing layers without creating a containing block for fixed-position menus. Keeping layers stable prevents Chrome from promoting and demoting overlapping elements mid-drag, which caused single-frame blinks on phones.
- **Dragged cards and hover suppression:** Dragged cards carry `will-change: transform` so the browser composites a moving bitmap, and `flow.css` disables pointer events on chart internals (Recharts wrappers and hover canvases) during drags and pans to skip per-frame hover hit-testing.
- **Pan-layer promotion (`flow/panLayer.ts`):** When a press on the pane starts panning, the first camera move adds `sol-pan-layer` to the viewport and pointer release removes it. Without promotion, every pan frame re-recorded and re-rastered every visible card (scaling quadratically as the camera zoomed out); promoting the viewport cuts far-out pan paint several times over and cuts raster cost by an order of magnitude (`docs/canvas-frame-cost-findings.md` § 1; measured with `scripts/zoom-perf-probe.mjs`):
  - The class promotes via a flat 3D translation (`translate: 0 0 1px` with no perspective) instead of `will-change: transform`: `will-change` rasters at a rounded scale (making text at zoom 0.3 blur mid-pan and snap sharp on release), whereas 3D translation rasters at exact zoom so mid-pan frames match resting frames.
  - Pressing the pane snaps the camera onto whole device pixels (`alignedViewport`, at most half a pixel) before the drag reads its anchor, and mouse deltas preserve integer alignment so compositing never applies fractional smoothing to text.
  - Promotion is strictly pan-only: because a promoted layer freezes its raster scale, any zoom change drops `sol-pan-layer` for the rest of the gesture, wheel and pinch zoom never promote, and clicks without motion never promote.
  - `promotesPans` restricts promotion to Chromium engines (Chrome, Edge, WebView2) with fine pointers outside HTML-in-Canvas mode: WebKit rasters promoted layers at 1× and stretches them ([[layout-chrome#The desktop window frame (the Tauri shell)]]), coarse-pointer mobile GPUs can fail tile allocation on viewport-sized layers ([[html-in-canvas#The GPU texture budget]]), and HTML-in-Canvas hides and promotes the viewport itself.
  - Each gesture promotes once and demotes once (never per frame, which would recreate and re-raster the layer); only press start and release drive the lifecycle since the press-time snap itself is a programmatic camera move.
  - The viewport stays a single layer only above the opaque canvas backing ([[#The dot grid]]): Chrome refuses to merge opaque-background text (headers, table cells) into a non-opaque layer (which would break LCD antialiasing) or merge distant elements into a sparse layer. Without the opaque backing, 1× desktop screens split the viewport into roughly a hundred layers. Combining the opaque backing, integer pixel snap, and 3D translation preserves LCD text antialiasing throughout pans.
  - **Reopen if:** The pan layer splits again (`scripts/zoom-perf-probe.mjs` reports mid-pan layer counts), mid-pan screenshots diverge from resting frames, or panning exposes unrastered tiles along the leading edge.

Tests: `flow/panLayer.test.ts` checks that `sol-pan-layer` turns on at a press pan's first move and off on release, that clicks, wheel zooms, and standalone programmatic moves never promote, that zoom changes drop the layer for the rest of the gesture while in-pan programmatic moves keep it, that `promotesPans` enforces Chromium + fine pointer + non-HTML-in-Canvas gating, and that `alignedViewport` snaps the camera to whole device pixels.

**Reopen if:** A card ever requires its live position mid-drag; it should read from a store rather than re-enabling RF position props.

## Marketing-page scenes

Serves [[B3]] sameNodeEverywhere. Every scene on the marketing pages runs real Solenoid node components over its own local stack (editor, engine, and view) rather than static images, with at most one live interactive scene per page. A locked scene (`SceneStage`) temporarily borrows the process-wide globals for a single compute pass and restores them immediately, while a page may host one interactive `LiveGraph` that retains the globals so overlays such as report and table popups work. Because the app provides only one global slot each for editor, engine, and view, all additional scenes on a page must stay locked and self-contained. Marketing scenes are specified to use brand gold and the Default palette ([[C3]] brandGoldChrome); currently only the accent CSS variables are overridden ([[palette-and-theme]]).

## Entrance choreography

Marketing stages carrying `.sol-flow-reveal` animate their entrance; the working application canvas never animates on load. Cards appear first in a light cascade across the first several cards using `opacity` and `blur` only—never CSS `transform`, because RF measures handle boxes dividing only by viewport zoom (so an in-flight scale mis-measures sockets) and `ResizeObserver` ignores transforms so the error would persist. After cards settle, cables draw from source sockets to targets ([[cable-rendering-knobs]]).

## Chart figures

Figures carried on `chart` sockets transport flat JSON data (`ChartPayload`) rather than precomputed geometry, laying themselves out dynamically at their measured container width ([[schedule-and-gantt]]; Gantt is the first figure rendered as more than a single `<svg>`).

- Every figure renders live at four sizes without pre-rendered bitmaps: the card's `[Chart]` chip, the resizable Display (subject to a size cap), the full-size popup, and Report embeds.
- `ChartFigure` (`chartView.tsx`) is the single renderer dispatcher; the popup passes `virtualize` so large figures render only visible rows.
- **Static export (`canvasCapture.ts`):** Static exports never rely on the HTML-in-Canvas API ([[html-in-canvas]]), because `drawElementImage` is Chromium-only (enabled by default from Chrome 157) and exported files must open in any browser.
  - `captureCanvasImage` rasterizes the current viewport (not the entire world) via an SVG `foreignObject` and returns `null` when unmounted or blocked by the browser so exports degrade gracefully. Because a rasterized `foreignObject` inherits no live stylesheets, all same-origin CSS rules are inlined while unreadable cross-origin stylesheets are skipped.
  - Chart SVGs serialize with computed styles inlined because exported documents ship no app stylesheet and class rules or `var(--…)` tokens must be baked in. The live SVG and its clone are traversed in lockstep because `getComputedStyle` returns empty values on detached nodes.
  - `captureChartSvgs` locates each chart node's largest `<svg>` that is neither card chrome (frame overlays are the largest SVGs on every card and draw nothing off-canvas) nor glyph-sized furniture, returning each SVG paired with its node's display name (filtered to report-referenced nodes when provided).
- **Custom export SVG seam (`registerChartSvgProvider`):** Multi-part figures that are not a single `<svg>` (such as Gantt, which renders an HTML tree grid beside one banded SVG per row) register a custom serializer keyed by host node ID. The returned disposer removes only its own registration so a later mount replacing it is never deleted by an earlier unmount. The on-canvas Display registers a provider while short-lived popups do not. Webpage export and Write-to-Obsidian images query `nodeChartSvgProvided` first (getting a complete SVG string such as `ganttSvg`, or `null` if unregistered or declined) and fall back to the largest `<svg>` only when no provider responds.


