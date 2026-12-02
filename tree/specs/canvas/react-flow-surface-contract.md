---
aliases: ["React Flow surface contract"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[B3]] sameNodeEverywhere, [[A1]] visualGraphCalculator, [[C52]] visibleSelection, [[C118]] formatTravelsWithValue -->

# Spec: React Flow surface contract

Serves [[B3]] sameNodeEverywhere. It covers what the system does and blocks, and the decision each behavior serves.

The canvas is drawn by React Flow (RF) over a headless model ([[A1]] visualGraphCalculator): a `GraphEditor` (`graphEditor.ts`), the handle on a netcore-rs editor in the Rust graph core ([[C130]] rustCore, [[graph-core]]). RF owns the screen: node wrappers, the edge layer, selection, dragging, the camera. The model owns the graph: nodes, connections, absolute positions, values. React Flow only draws and knows nothing of typed sockets or values flowing; the graph core supplies those. This spec says which side owns what, how values cross the seam between them, and what the one shared surface does: its keyboard, its selection, deletion, copy and paste, Format Controller docking, isolate, and undo.

## One surface for both canvases

The main canvas (`FlowCanvas`) and the composite drill-in (`FlowCompositeOverlay`, the view shown when opening a composite node) render the same `FlowSurface` over a `SurfaceStack`. The two hosts differ only through `SurfaceHooks`.

```mermaid
flowchart TD
    main["FlowCanvas<br>the main canvas"] --> surf["FlowSurface: gestures, menus,<br>keys, layers, installers"]
    drill["FlowCompositeOverlay<br>a composite's drill-in"] --> surf
    main -.->|"its SurfaceHooks"| surf
    drill -.->|"its SurfaceHooks: where edits land,<br>which undo answers, Escape, Delete"| surf
    surf --> stack["a SurfaceStack:<br>flow model, view, handlers"]
```


Inside a composite the user works on the same canvas as the main one: gestures, the lasso, menus and keys all behave the same ([[B3]] sameNodeEverywhere: the inside of a composite is one more place a node appears). They differ only where the place has to: what an edit lands in, which undo history answers, and what Escape and Delete do (the hooks table below lists every difference). Two separate canvases would drift apart, and the inside would slowly stop feeling like the canvas the user learned; the drill-in's old bare delete loop was exactly that drift. **Reopen if:** one of the two genuinely needs a behavior the other must not have.

- Anything that belongs to the surface goes in `FlowSurface`, never in one host. That covers gestures, menus, keys, layers and installers. A behavior installed in one host is a behavior the other silently lacks.
- The top-bar chrome calls commands through slots in `canvasCommands.ts`. While a drill-in is open it swaps four of them to point at its own level and restores them on unmount: `swapSelectionSlots` (select, unselect all), `swapArrangeSlots` (Tidy and Cleanup), `swapDeleteSlot` (the delete button used on touch, where there is no Delete key) and `swapRepositionDockedSlot` (re-seating a docked Format Controller). A new slot that the drill-in should own needs its own `swap*` function here, or the command silently acts on the main canvas. The `setClearHistory` slot must run after every document load or rebuild, or Ctrl+Z unwinds the load itself.
- The "open the Add menu here" request (`addMenuRequest`, used by the command palette, the top bar's + and the `A` key) nests the same way: the drill-in's registration replaces the main canvas's while open and restores it on close.
- Code that runs for one node finds its graph with `getOwningEditor` / `getOwningView`; `getOwningView` is null for a node no surface shows (one in a closed composite), so nothing pans to, moves or measures it through a view that doesn't hold it. Chrome finds the graph the user is looking at with `getActiveEditor` / `getActiveView`. The bare `getEditor()` / `getView()` are only for persistence and main-only lifecycle code ([[save-format#Saving binds the main graph]]).
- Two mounted flows must carry different RF `id`s (`hooks.rfId`), because RF derives every internal pattern, marker and aria id from it. The main canvas uses `main`, the drill-in `drill`, the landing graph `landing`, and each landing scene card `scene` plus a React `useId`.

Tests: `canvasCommandsSwap.test.ts`: the delete slot and the docked-FC reposition slot act on the drill-in while swapped and on the main canvas again after the restore.

### The stack and its handlers

A `SurfaceStack` is a flow model plus its `view` and a set of `SurfaceHandlers`. The handlers are late-bound: each mount binds them and they fall back to no-ops (`idleHandlers`), so a stack can exist before, and across, mounts. They are `bumpNode`, `bumpConnections`, `bumpAllNodes` (re-render every card after a completed composite pass), `moveNode`, `setViewport`, `getContainer`, `syncTopology` and `syncSelection` (re-derive RF's `selected` from the model flags after a verb wrote them). `isRebuilding` reports a host-level rebuild (a drill-in hydrate, restore or bulk edit), during which live-creation behaviors such as group absorption stand down.

A stack that sets `afterCableChange` gets the cable-change pipe (`installCableSettlePipe`, `cableSettle.ts`), installed by the surface once per stack (`cablePipeInstalled`), so it settles every cable change on the stack whether or not a surface shows it, and a remount adds no second one; a closed drill-in level's stands down ([[composite-drill-in-mount-lifecycle#What lasts and what doesn't]]). It is a stack field rather than a hook for the same reason. The surface also re-runs the FC unit-mismatch rescan on every format annotation edit while it is mounted. The main canvas and the drill-in set it; the landing and showcase stacks, whose cables never change live, don't.

### The hooks

| Hook | What it does |
|---|---|
| `rfId` | The RF instance id; distinct per mounted flow. |
| `className` | Extra wrapper classes (the drill-in host). |
| `history` | The undo and redo this surface answers. |
| `deleteSelected` | What Delete removes: the shared `deleteSelection` verb under the host's `DeleteScope` (below). |
| `afterMove` | A drag settled; the host records position, size and membership. |
| `afterProgrammaticMove` | A programmatic move landed (nudge, push, standoffs); record only. |
| `afterNodeAdded` | A node was added from the Add menu and positioned. |
| `afterConnect` | A cable was wired. |
| `standoffs` | Render the standoff layer. Main canvas only. |
| `drawnCables` | Render the drawn-cable layer and its tool. Main canvas only, because drawn cables persist in `SavedGraph`, which binds to the main graph ([[save-format#Saving binds the main graph]]). |
| `standsDownWhenDrilled` | The main canvas's keyboard stands down while a drill-in is open (the drill-in installs its own). |
| `noKeyboard` | Skip the canvas keyboard entirely: no F9, Ctrl+S or O, palette, nudge, copy and paste, group verbs or Delete. The landing and showcase mounts run the canvas for its gestures alone. |
| `noContextMenu` | Suppress every right-click menu, the native one included. It also kills `contextmenu` at the DOM in the capture phase, because a touch long-press is not reliably seen by `onPaneContextMenu` and would otherwise raise the Add menu or the native menu. |
| `locked` | View-only (no drag, connect, select or delete) on top of the global `canvasLockStore`. A landing scene card locks itself so it stays a static, precomputed showcase. |
| `staticView` | No camera gestures either: no pan, no wheel or pinch zoom, and the page scrolls over the card instead of the card taking the wheel. For a fixed illustration framed once by `fitViewOnInit`; pair it with `locked`. |
| `fitViewOnInit` | Frame the graph once the first mounted cards have measured. |
| `onEscape` | Escape with nothing of the surface's own open (a menu, isolate, an overlay). |

**Framing on init.** RF's own `fitView` prop resolves on the first `setNodes`, but the surface mounts empty and fills after the host hydrates. So `fitViewOnInit` waits for RF's `useNodesInitialized()`, frames the bounds of all nodes once, and floors the zoom to a snap step.

## The `View` seam and positions

Code: `process.ts`, `view.ts`, `flow/flowView.ts`.

`process.ts` holds the live `_editor`, `_engine` and `_view`. `processGraph()` recomputes through the engine's `pass`; the view-less pass (`computeAll`, `graphCompute.ts`) serves the CLI and the tests ([[compute-pass#The model pass]]).

`_view` is `flow/flowView.ts`, the one implementation of the `View` interface in `view.ts`. Model-side verbs become RF state through late-bound callbacks the surface supplies, and the surface writes back what RF reports: the viewport (from `onMove`) and each card's measured size (from `onNodesChange` dimension changes). The view offers:

```mermaid
flowchart LR
    model["the flow model:<br>GraphEditor + DataflowEngine"] -->|"verbs, through late-bound<br>callbacks (moveNode, rerender...)"| view["the View seam<br>(flowView.ts)"]
    view --> rf["React Flow state:<br>only a renderer"]
    rf -->|"viewport,<br>measured card sizes"| view
    view -->|"positions, camera,<br>sizes read back"| model
```


- `position(id)`, a live read of `node.position`, undefined for an id the view's editor doesn't hold; `hasNode(id)`, the "belongs to this surface" test;
- `nodeElement(id)`, the live RF node wrapper, and `connectionElement(id)`, the live edge group;
- the pane (`container`) and the transformed content element (`viewport`);
- the camera: `transform`, `zoom` (set the scale, snapped to a zoom step, then add an offset to the pan: the anchored-zoom step), `pan`, and `setCamera` (the whole transform as given, never snapped, for bringing back a saved camera). The view keeps no pointer position: converting one on every pointer move would cost a layout read per pan frame, so a caller converts the screen point it holds when it needs one (`screenToFlowPosition`);
- `moveNode`, `rerenderNode`, `rerenderCables` and `onRender` (per-card re-render events, which the HTML-in-Canvas layer uses to re-capture);
- `measured(id)`, RF's post-layout size with no DOM read, undefined until measured ([[auto-arrange-tidy#Size reads]]).

Positions are always absolute canvas coordinates, never RF's parent-relative ones. A node's absolute position lives on the node itself (`node.position`). An add path sets it right after `addNode` (a load's `buildModel` before, most others through `view.moveNode` after), so there is no side map and nothing to reconcile. `nodeElement` looks up the live DOM element on every call, so a per-frame loop should cache the result locally.

`view.moveNode(nodeId, …)` is async and never lands in the same paint as a React commit. If a size change would need a matching position change in the same frame, restructure so it doesn't ([[resizable-content-nodes]]).

## The flow model

Code: `flow/flowModel.ts`.

`flow/flowModel.ts` builds the headless model: a `GraphEditor` with its `DataflowEngine` attached (`editor.use(engine)`; the coercion and error guards are the engine's input boundary, [[graph-core#The input boundary]]), its edit verbs, and the projections RF reads. The projections are RF-shaped without importing RF, so they stay testable in the node test environment.

- `canConnect` / `connect` are the user's connection gate: the socket lattice rule plus no self-loop, and a single-connection input evicts its existing cable first. RF's connect and quick-wire go through them. Programmatic rewires (paste, ghosts, Conduit insert, the FC splice) still call `editor.addConnection` directly and rely on their own sources being valid.
- Removing nodes removes their cables through the editor, and their names go too.
- `toFlowNodes` lists parents before their children, as RF requires. A node's handle ids are its socket keys.
- An unwired input reads its literal, and a cycle seeds `#CIRC!` rather than overflowing.

Tests:

- `flow/flowModel.test.ts`: a saved graph builds the model, computes, and projects RF nodes and edges with their positions and handle ids; every seed round-trips through the model with no unknown types.
- `flow/flowModelEdit.test.ts`: computing through wired inputs, the gate refusing a lattice-invalid or self connection, a single-connection input evicting its cable, an unwired input's literal, `addNode` placing a catalog entry that computes, and a cycle seeding `#CIRC!`.

### What the surface uses from the model

Serves [[A1]] visualGraphCalculator. The surface reaches the model through three things, each in [[graph-core]]: the model classes in `graphModel.ts` (`GraphNode`, `GraphInput`, `GraphOutput`, `GraphSocket`, `GraphConnection`; every node class extends `GraphNode`), the `GraphEditor` handle (add, remove and get nodes and connections, `reorderNodes`, and `addPipe` / `removePipe` for the `nodecreated`, `noderemoved`, `connectioncreated` and `connectionremoved` signals that the RF topology sync, the cable and node-removal settles, group absorption and the HTML-in-Canvas recount hang off), and `DataflowEngine` (`fetch`, `reset`, `seed`; the cache is not exposed).

- React Flow is only a renderer, with no graph model, typed ports or engine. Beside it the canvas takes only elkjs: Tidy calls elkjs directly, undo is the snapshot history below, and app-wide state is the module-singleton stores (`storeKit.ts`).
- A pipe that serves one mount is removed when the mount goes (the group-absorb pipe, the HTML-in-Canvas recount). A pipe that serves the stack (the topology sync, the cable settle, the node-removal settle) is installed once per stack and stands down while its level is closed.
- Components may import the model's types (`import type` from `graphModel.ts` and `schemes.ts`) and construct a `GraphConnection` when they wire a cable. That is the app's own model type, not a coupling to a renderer.

## Groups are sub-flows

A group is an RF parent node, and each member sets `parentId` to it. The model keeps absolute positions; RF holds a member's position relative to its group and tows members itself. Conversion happens only at the boundary: `flowModel.toFlowPosition` / `fromFlowPosition`, `handlers.moveNode` (where moving a group re-bases every member, so a Tidy that moves members before their group still ends consistent) and `onNodesChange` (which applies RF-driven moves to the model, groups first, so a member resolves against its group's new spot). Never write a member's RF position from absolute coordinates.

```mermaid
flowchart LR
    abs["the model: every position<br>absolute (node.position)"] -->|"toFlowPosition"| rel["React Flow: a member's position<br>relative to its group"]
    rel -->|"onNodesChange,<br>fromFlowPosition"| abs
    saves["saves, Tidy, standoffs,<br>lasso, docking"] -->|"read only"| abs
```

`SolenoidNode.position` is the node's absolute canvas position. The model layer stamps it when the node is added; no node class declares it, and it is optional in the type only for the instant before the stamp. Write it only through `View.moveNode` or `flowModel.moveNode`.

- A membership rebuild re-projects the nodes; it keeps object identity, so only re-parented cards re-render.
- During a group drag, the model's member positions follow the group by its per-frame delta, collapsed groups included, since RF tows hidden member children either way. Selected members are skipped, because RF already moves them as part of the selection.
- A node created live (the Add menu, paste) inside an expanded group's box joins it once the card has rendered, since containment needs its size. The pipe that does this lives as long as the surface mount (`removePipe` on unmount) and stands down during a rebuild.

Why: RF's own parenting gives towing and stacking for free, but everything else in the app (saves, Tidy, standoffs, the lasso, docking) reads absolute positions, and each would need its own conversion. One seam costs less than a relative model everywhere. **Reopen if:** RF drops sub-flows, or the model goes relative for some other reason.

The full rules are in [[group-expand-push]].

Tests: `flow/flowModel.test.ts`: a member projects relative to its group, the group first, and the positions convert both ways at the boundary.

## An open group's interior is working canvas

The inside of an expanded group behaves like empty canvas, not like a handle for dragging the group.

- `flowModel.nodeClassName` gives an expanded group's wrapper the class `sol-group-open`, and flow.css makes that wrapper `pointer-events: none !important`. The `!important` is needed because RF stamps `pointer-events: all` inline on every selectable wrapper.
- The parts that should take presses claim their own pointers in GroupNode.css: the header, the grip, and three `solenoid-group__band` strips along the dashed side and bottom edges. The header is the top edge, so no strip reaches into the group under it. Each strip is 10px wide and straddles the edge, 4px outside and 4px inside the 2px dashed line.
- While the group is selected, its whole body takes pointers again, so a selected group drags by its face.
- Every other press inside the group falls through to the pane: pan, lasso, cable hits and the canvas context menu.
- A collapsed group gets no such class and stays draggable everywhere.

A Conduit gets the same treatment: its node box is a fixed 92 square around a much smaller block, and an invisible box that took pointers would out-rank the cables, standoffs and canvas under it. So the wrapper is pointer-transparent and the painted shell shapes and lane squares claim their own pointers (conduit.css). A compressed lane (`solenoid-conduit__lane--inert`) also turns off the RF Handle inside it, which RF's connectable rules would otherwise re-arm.

## What RF owns

- **Delete, selection and right-click.** RF handles Delete and Backspace (`deleteKeyCode` plus `onBeforeDelete`), selection (`mirrorSelection`) and context-menu routing (`onNodeContextMenu`, `onEdgeContextMenu`, `onPaneContextMenu`). The app's commands run from those callbacks. Don't add a second window listener for any of them. `deleteKeyCode` is null while the canvas is locked or the host sets `noKeyboard`.
- **Settings that are off on purpose.** RF's own arrow-key move is off (`disableKeyboardA11y`), because the canvas keyboard nudges the selection on the dot grid, and RF's version needs a focused card and steps 5px. RF's box select is off (`selectionKeyCode={null}`), because shift-drag belongs to the lasso. Double-click zoom is off (`zoomOnDoubleClick={false}`, see [[touch-gestures]]). `zoomOnScroll` is off, because `installWheelZoom` is the one wheel path. `zIndexMode="manual"`, and `elevateEdgesOnSelect={false}` (RF 13's default lifts a selected card's cables; the selected cable's lift is the app's own, [[#Stacking]]).
- **Fit padding is a percentage string.** A bare number in `fitView`'s or `getViewportForBounds`' padding is pixels since RF 13, so every fit in the app (`FIT_PADDING`, `zoomAt`'s `FRAME_PADDING`, the drill-in and landing fits) passes `"N%"`. The values are RF 12's fractions carried over at the same zoom: a fraction `p` is `p / (2 + 2p)` of the screen per side, so 0.15 is `6.5%` and 0.1 is `4.545%`.
- **Locking.** A locked canvas passes `nodesDraggable`, `nodesConnectable` and `elementsSelectable` all false; the CSS half of locking is in [[pointer-gestures#Locking]].
- **A node wrapper's inline `visibility`.** RF writes `visible` onto `.react-flow__node` after measuring, so any imperative visibility write there is silently overwritten. Per-node hide and show rides RF's `className` instead (`flowModel.nodeClassName` plus an `!important` rule in flow.css). Hiding the members of a collapsed group is the standing example ([[group-collapse]]). The surface re-stamps the classes whenever the collapse store notifies, because a collapse toggle changes no topology and `syncTopology` never runs for it.
- **Stacking.** Each node's stacking is its RF `zIndex`, from `flowModel.nodeZIndex`: groups −2, Conduits −1, everything else 0 ([[#Stacking]]). Without it a group's body sits level with its members and takes their pointer events.
- **Card sizes.** A grip resize (`resizing` set on the dimension change) stays out of RF state: the model sizes the card and RF only measures it. RF's own measures feed the DOM-free size source.
  - **MUST:** the corner grip (`flow/FlowResizeGrip.tsx`) is RF's `NodeResizeControl` markup rendered by the app, driven by `XYResizer` from `@xyflow/system` with the changes RF's control sends, and no store subscription. RF's control subscribes every grip to the store for its auto-scale, which the grip turns off, so every camera frame ran one selector per grip for nothing; the same reasoning as [[#Sockets]]. It drops RF's branch for a child that grows its parent, since no card asks for that. **Reopen if** an RF upgrade changes its resize control, or a card needs a growing parent, a kept aspect ratio or a resize direction.

### Stacking

RF stacks nodes by their `zIndex`, and the area-plane ladder is that data, not DOM order: standoff bars lowest, groups at −2 and Conduits at −1 (stamped by `nodeZIndex` in `flowModel.ts`), ordinary nodes at 0. Within a band, cards stack in the editor's node order, which RF draws in DOM order: a new card lands on top. Bring to front, Bring forward, Send backward and Send to back (`stackSelection` in `selectionOps.ts`; Ctrl+Shift+], Ctrl+], Ctrl+[, Ctrl+Shift+[, the Edit menu, and front and back on a card's right-click) rewrite that order: front and back move the selection past everything, forward and backward step each selected card past the nearest card of its band it overlaps, and a card with nothing overlapping it stays put. The new order goes to the core whole through `editor.reorderNodes` ([[graph-core#The model]]); `stackOrderStore` then re-projects every surface. The save keeps the order ([[save-format#The sidecar]]), so undo and a reload bring it back. Expanding a card by hand (its chevron, Expand selection, a Diagram chip) brings it to the front while the `frontOnExpand` setting is on, the default (`frontOnExpand` in `selectionOps.ts`), so a card grown over its neighbors isn't left underneath them; a load, a composite pass or Collapse never restacks. The fixed lifts (isolate endpoints, an open group picker, the selected cable) stay explicit z-index writes. The standoff layer's depth is its own CSS (`StandoffLayer.css`, `z-index: -3`), since it renders in RF's viewport portal rather than as a node.

Why: a group's body has to sit below its members, or it catches their pointer events, and RF's own model for that is `zIndex`. Selecting a node never moves its DOM element, so selection can't close a native popup inside a card; the `pointerdown` swallow on form controls exists only to prevent a drag. **Reopen if:** cards visibly stack wrongly after selection, or a control needs the last-selected card on top, which RF's `zIndex` model does not give.

Tests: `selectionOps.test.ts`: `restackOrder` takes the selection to the front or back in its own order, steps forward or back past the nearest overlapping card, leaves a card with nothing overlapping in place and moves a selected pair as a block; `reorderNodes` rewrites the order the save and RF read and ignores an order that doesn't name every node exactly.

### Node width and height

**MUST:** `node.width` and `node.height` mirror the node's measured size. NodeCard's ResizeObserver overwrites both with the rendered pixels on every layout, and the minimap silhouette and the cable geometry read them.

- Both persist for every node, but only the declared size-owner classes read `init.width` and `init.height` back on load: the surfaces the user sizes by dragging (the annotation frames, the composite card, groups and the overlay hosts). For every other class the saved values are inert, and the class default plus a fresh measure win.
- A class with a resize gesture either reads the init back or routes its size through `nodeSizeStore`, as Display's grip does (its own persisted channel, `sn.size`).
- No other class may start reading the init.

Why: a field with two jobs drifts silently, and this one can drift either way. A new resizable class that forgets to read the init back loses the user's drag on reload ([[save-format#A save loses nothing quietly]]); a compute class that starts reading it freezes an old measured size into its layout. Layout math reads sizes through `measuredBox()` ([[auto-arrange-tidy#Size reads]]).

## The dot grid

`snapToGrid` uses `[DOT_SPACING, DOT_SPACING]` (24), the lattice the arrow-key nudge also uses. Objects handed to `<ReactFlow>` (the snap grid, node and edge types, minimap style, delete keys) live at module scope, because a fresh reference per render re-renders the flow.

The canvas color and the dots are one opaque backing in graph coordinates (`CanvasBacking`, rendered through `ViewportLayer`), not RF's `<Background>`. A div `±BACKING_SPAN` canvas units on a side (a multiple of `DOT_SPACING`) wears `--canvas-bg` as its own background color; beside it an SVG scaled back to screen pixels (`scale(1/zoom)`) draws the dots with RF's own tile: `DOT_SPACING × zoom` wide, a dot of radius `zoom` placed `zoom` in from the tile's corner, in `--canvas-dot`. That is RF's grid at the same places, size and antialiasing at every zoom (a screenshot against RF's background differs by at most 3 levels in 255). It sits at `z-index: -1000`, below the standoff layer and every node band, and takes no pointer, so presses fall through to the pane. `hideGridDots` hides the SVG and keeps the color. The SVG covers three screens around the view (a window of whole `DOT_SPACING` cells anchored on the cell under the screen's center), not the backing, and re-renders when the zoom changes or the view's center crosses into another cell, never on a pan inside it.

- The color is the div's background because the browser only knows a box's background color is opaque; an SVG fill, or anything under a scale, it doesn't, and the pan layer then splits ([[#Drag performance]]).
- The SVG spans a window, not the backing, because spanning the backing it reached about ten million pixels zoomed in close and was re-rendered every frame of a pinch, the likely cause of the dots jittering mid-pinch there.
- The dots are drawn at screen size because an SVG pattern rasters its tile in the SVG's own units: drawn in canvas units, a zoomed-out dot rastered soft and dim.

Why the backing and not RF's background:

- RF's background is a screen-space pattern whose `x`, `y` and tile size it rewrites on every camera change, so every pan frame re-rastered a full-screen pattern, even with the pan layer on ([[#Drag performance]]); the backing rides the layer and costs a small fraction of that raster. `scripts/zoom-perf-probe.mjs` measures it by phase; the numbers are in `docs/canvas-frame-cost-findings.md`.
- The pan layer needs an opaque first chunk to stay one layer ([[#Drag performance]]).

**Reopen if:** a canvas needs a background RF draws that the backing can't (lines or crosses), or a pan reaches past `BACKING_SPAN`.

## Pane and wrapper styling

- `.sol-rf-appcanvas` is the app-canvas layer. The dock and drill-in rules (ReportOverlay.css, InspectorPanel.css, compositeEditor.css) size and hide the canvas by this class.
- The pane's cursor is a plain pointer at rest and the grab-hand only while panning; RF defaults to `grab` everywhere, which reads as always about to pan. A locked canvas keeps `grab`, since panning is then the only gesture. RF puts its cursor on the pane's `::before` and its stylesheet in the `xyflow` cascade layer, so flow.css's unlayered `::before` rules override it wherever it loads.
- The layer sets `touch-action: none` (with no text selection and no touch callout), handing every touch gesture to the canvas. Without it the browser takes touch moves as page scroll and zoom. Field taps and focus still work.
- RF's MiniMap wears the app's `.solenoid-minimap` window: its own margin and inset yield to the window's measured position, and its svg is transparent so the overlay background reads through.
- A card sizes itself (NodeCard sets its width), so RF's wrapper adds no visible box. A node type with no registered component draws the generic fallback card `SolFlowNode`, with crude value previews (`flow/preview.ts`; containers read like the chips, rows × cols Name, a Frame's or Cube's rows its longest column).

Tests: `flowPreview.test.ts`: a Cube's and a Frame's rows are their longest column, as the chips count them.

## Cables

A cable renders as an SVG `<g>` inside RF's shared edge SVG (`FlowCableEdge.tsx`).

- The visible strokes are RF `BaseEdge`s styled inline, because RF's edge CSS would otherwise recolor a selected path. They are `pointer-events: none`. The one hit target is the named `.solenoid-cable-hit` path, which carries `data-conn-id`.
- RF's own interaction path stays disabled (`interactionWidth: 0`). Left on, it sits over the hit path and catches `closest()` lookups and context-menu targeting first.
- The cable being dragged from a socket (`FlowConnectionLine`) uses the same router and type color as a live cable; RF's default is a plain bezier in a fixed color. It leaves the origin socket on the side its handle faces (`draggedCableArgs`), so a flipped socket's drag leaves the other way, and the pointer end faces back at it: from a plain output it leaves rightward toward the pointer; from an input the pointer end is the source and it arrives at the socket.
- Routing and ribbons are in [[cable-rendering-knobs]].

Starting a cable drag blurs the focused field first (`onConnectStart`), so a value that is mid-edit commits before it is wired. Rely on this; don't re-implement it. The drag also lights the origin socket for its duration, and the canvas root wears `solenoid-canvas--cabling` from pickup to drop: socket.css grows every socket's catch zone and re-arms mobile's drop targets off that class. The socket a dragged cable would land on (RF snaps within `connectionRadius`) lights once the pair validates.

Tests: `cablePaths.test.ts`: `draggedCableArgs` leaves a plain output rightward with the pointer end facing back, a flipped output leftward from inside its glyph, and from an input takes the pointer as the source, a flipped input entered from the right.

Every live cable change on either surface, including the ones components make themselves, settles through the cable-change pipe ([[B11]] maximalMerge). `settleCableChange` reconciles FC and wildcard types, bumps the connection version, rescans FC unit mismatches and re-derives group collapse; then the stack's `afterCableChange` recomputes. On the main canvas that is a targeted pass from the cable's target. The drill-in's is empty, because its topology pipe already recomputes from the breadcrumb root once per burst. Under a rebuild gate the pipe holds: the main gate marks the bulk topology dirty for `withGraphRebuild`, and a bulk edit's scope settles once at its end. A cable dropped on empty canvas can open the Add menu instead (quick-wire, [[add-menu]]).

## Sockets

The socket box is always exactly 12×12 ([[#The socket box and its row]]): `display: block; line-height: 0`, a global rule in `nodeCard.css`. The one exception is the Conduit's lane squares, sized to the lane geometry, whose tips are computed rather than measured.

- A handle wraps the socket glyph (`FlowSocketHandle.tsx`, reset by `.sol-rf-handle-reset`). RF measures the handle's box for cable endpoints and uses its outer edge at mid-height.
- **MUST:** the handle is RF's handle markup rendered by the app, never RF's `<Handle>`: the same `react-flow__handle` classes and `data-handleid`, `data-nodeid`, `data-handlepos` and `data-id` attributes, a connection started by `XYHandle.onPointerDown` (and click-to-connect by `XYHandle.isValid`) from `@xyflow/system` with the arguments RF's own Handle passes, and no store subscription.
  - Why: React Flow 12's `<Handle>` subscribed every socket to its one store to toggle `connectingfrom`, `connectingto`, `valid` and `connectionindicator`, and a store update notifies every subscriber, so every pan frame re-ran that selector once per socket. On a large seed the sockets were about a third of the store's subscribers, and dropping them cut a camera update by about a third and a phone pan's main-thread time by 7 to 15% (`docs/canvas-frame-cost-findings.md` § 3, which says how to rerun it).
  - Those classes only switch `pointer-events` in RF's stylesheet, and `@xyflow/system` reads only `source`, `target`, `connectable` and `connectableend`, so the handle wears the idle set (`connectable connectablestart connectableend connectionindicator`) for good. The one thing lost is the dragged-from socket's `connectingfrom` class, which nothing styles; the socket a dragged cable would land on still lights from `litTargetStore` ([[#World-coordinate overlays]]).
  - `@xyflow/system` is pinned to the exact version `@xyflow/react` pins, so the handle and RF run one `XYHandle`; the two bump together.
  - **Reopen if:** an RF upgrade changes `HandleComponent` (its markup or what it passes `XYHandle`), a style needs the connecting classes, or RF stops subscribing a Handle to the store.
- The reset Handle is `position: relative`, not `static`. The socket wrapper's pointer-catch halo (`[data-socket-side]::before` in socket.css) is a positioned box, so a static Handle paints under it, the wrapper swallows the press, and RF starts a node drag instead of a cable.
- Every cable drawer then pulls that end `SOCKET_OVERLAP` (2px, via `intoSocket` in `cablePaths.ts`) into the glyph. A stroke that only touches the half-pixel handle edge leaves a lighter seam, because two anti-aliased edges never sum to a solid pixel. 2px is under every glyph, the hollow "any" ring's stroke band included. Edges paint under nodes, so the overlap is hidden. Collapsed-group pills and Conduit lanes compute their own points and skip this.
- Every socket anchors to `.solenoid-node__content`, which excludes the header, so socket positions don't depend on the header.
- Vertical placement is measured per row (`MeasuredSocketRow`), never a fixed constant.
- The dot straddles the card edge with `left: -5` / `right: -5`, positioned against `__content`. Don't make the io-row or `__body` a positioning context.
- A Conduit's socket tips come from `conduitLaneOffset`, not from the measured handle ([[conduit-lane-faces]]).
- The card adapter (`SolNodeAdapter`) calls RF's `updateNodeInternals` when a card's sockets are added, removed or reordered; its `emit` is a stub, because on this surface only `NodeSocket` consumes it and `NodeSocket` renders the socket handle.

### Socket anchors

RF re-measures a card's handle boxes when the card resizes (its own observer) or the adapter asks. A socket's row is measured after layout, in a batch written in a microtask (`useRowSocketTop`, `layoutBatch.ts`), so a card that grows (a table preview that fills in once its frame lands) resizes, RF measures, and only then do the sockets below the growth move: the cables kept the old spots, 5 to 10 px above their dots under a preview. So a socket whose measured top changes asks for its card to be measured again (`socketMoved`, `flow/remeasure.ts`), queued with the adapter's own requests into one `updateNodeInternals` a frame for every card that moved.


### The socket box and its row

**MUST:** every socket renders as a fixed 12×12 box (`display:block; line-height:0`) inside its own measured row, and its vertical position comes from measuring that row: never a fixed constant, and never a `transform`. When a card has two or more sockets on one side, each gets its own row: `InlineInputs`, `InlineOutputRows` or `MeasuredSocketRow`, or a card's own measured row (as the Equation card's `EquationVarRow` and `EquationOutRow` are). `NodeShell` lays out output sockets only, and only as bare dots; a card that declares inputs renders them itself.

Why: RF places a cable's endpoint by measuring the Handle box that wraps the socket. A `transform` or an unmeasured constant makes that measurement report the wrong spot, so the cable ends beside the dot instead of on it. A socket with no row of its own gets no position of its own: `NodeSocket` falls back to `--out-socket-top, 50%`, so every dot on that side lands on the same pixel, one visible handle with the rest stacked under it, and nothing throws (Geocode once shipped four outputs on one point, and Weather two inputs with no dot to plug into).

**Exception, the Conduit's lane squares:** each lane square is the socket itself, sized to the lane geometry (`--socket-size`, the base square times the collapse scale, with a 9px fallback) and rotated with the block, and its cable tip is computed from `conduitLaneOffset`, never measured ([[conduit-lane-faces]]). The measured box exists so RF's handle measurement lands on the dot, and a Conduit's tips never read that measurement. **Removed by:** a Conduit cable tip that reads RF's handle box.

## Flipped sockets

A node can flip its sockets to the opposite side, inputs on the right and outputs on the left.

- **State.** `socketFlipStore` holds a per-node set, shaped like `collapseStore`. It saves per node as `SavedNode.flipped` through the text form's `positions` and is restored in `rebuildGraph`.
- **Which nodes.** A node type opts in through `flippableNodes.ts` (`isFlippableNode`, tested by constructor name). The right-click menu then shows Flip or Unflip. Display is the first node to opt in.
- **Visual only.** Three places read the flip, and each swaps only the visual side, never a Handle's `type`. Target and source stay semantic, so connection legality and cable direction are unchanged.
  - `NodeSocket` swaps the CSS `left` / `right`.
  - `FlowSocketHandle` swaps the RF `Position`.
  - `FlowCableEdge` swaps each endpoint's `CablePosition` passed to `getCablePath`, so the outward stub leaves from the correct edge. A flipped output exits to the left and a flipped input enters from the right.
- `data-socket-side` stays semantic. DOM lookups find sockets by the measured dot, so they follow the flip with no extra work.
- Toggling calls `rerenderNode`, so RF re-measures the moved handles.

Tests: `socketFlip.test.ts`: the store toggles and sets per node, notifies, forgets a node and clears on a rebuild, and only an opted-in type (Display) is flippable.

## World-coordinate overlays

An overlay drawn in graph coordinates renders into RF's viewport portal, which RF places inside the transformed viewport after the edge and node layers. It goes through `ViewportLayer` (`flow/ViewportLayer.tsx`), never RF's `<ViewportPortal>`: that one re-runs a `querySelector` over the whole canvas in its store selector on every store update, so every pan frame paid for it once per overlay. For the same reason a per-socket or per-card component never subscribes to RF's camera (`useViewportStore`) or connection store (`useConnection`): every pan frame runs every camera subscriber's selector, so the socket a dragged cable would land on comes from `litTargetStore`, which the drag line (`FlowConnectionLine`) publishes and which changes only while a cable is dragged. Every surface mounts `PendingCableLayer`; `StandoffLayer` and `DrawnCableLayer` mount only when the host's `standoffs` / `drawnCables` hooks are on, which only the main canvas does. A sibling of `<ReactFlow>` would paint in screen space and not move with the camera. The armed drawn-cable tool is the exception: its capture sheet is screen-space, and because the pane never sees its presses, it pans the camera itself through a screen-space nudge on the surface ([[drawn-cables]]).

## Semantic zoom

The far-zoom simplification (the class `html.solenoid-semantic-zoom`, with plain CSS doing the swap; what a card shows is in [[components]]) switches on the raw CSS scale, at a threshold of 0.3 (`SEMANTIC_ZOOM_SCALE`), never folded with the device pixel ratio. The surface being zoomed owns the toggle: `syncSemanticZoomFor` runs from that surface's viewport drivers.

Why: folding the pixel ratio in was tried and measured worse. It made the switch trip at a different apparent zoom on each display, and legibility depends on apparent size. At 0.3 a 200px card draws at about 60px, where its body text is unreadable but the card is still a clear block. The threshold is conservative, applying only to a far overview a user can actually reach.

## Selection

RF's selection is the selection. `mirrorSelection` (`flow/selectionMirror.ts`) mirrors it into the model's `selected` flags, which chrome and components read off the node payload, and into the cable store (`cableSelectionStore`, read by the Cable inspector, the delete verbs and the edge's selected color). The other direction holds too: a cable selected on the app side (its hit path, a run selection) is selected in RF, and the update keeps object identity so untouched edges skip re-rendering.

- Node and cable selection are mutually exclusive with each other in the chrome's verbs, and drawn-cable, standoff and isolate-endpoint selection are each exclusive with all the rest.
- Every selection surface reaches only what the user can see ([[C52]] visibleSelection): Ctrl+A selects every node not hidden in a collapsed group and not receded by isolate, and creating a group from the selection skips hidden members. Collapsing a group drops its hidden members from the selection (`setGroupsCollapsed`), and entering isolate drops the receded cards (`isolate.ts`), so Delete, nudge and copy never act on an invisible card.
- In touch-select mode (see [[pointer-gestures#Touch-select mode]]) RF's multi-selection flag is held and pane-drag panning yields to the lasso.

- The mirror is a store subscription, not RF's selection-change hook. RF's listener walks every node and edge on every store update, a camera frame included; the mirror scans only when RF is handed new `nodes` or `edges` arrays, which every selection change on this controlled flow does. **Reopen if** a selection can change in RF's lookups without a new array (an uncontrolled flow, an RF upgrade that selects internally).

Tests: `groupPushRecords.test.ts`: a member hidden by a collapse leaves the selection while a visible card stays. `flow/selectionMirror.test.ts`: the selection reports at once and on each change, and an update that keeps both arrays (a camera move) never scans.

## Context menus

RF reports which layer a right-click hit (node, edge or pane), and `canvasContextMenu.ts` resolves the app's finer targets. It is one native `contextmenu` path; a touch long-press is the browser's own synthesis of it ([[touch-gestures]]).

- A socket resolves first, on the node and pane menus alike, because its dot straddles the card edge and can sit on either. The target is the socket under the pointer, or the nearest one within a small radius, since the dot is about 12px and a press can land beside it.
- An actively edited field keeps the browser's own menu.
- **Cable menu.** It acts on the whole multi-selection when the clicked cable is part of it, else on just that cable; ribbons expand to their member lanes either way. A ghost cable gets no menu.
- **Node menu.** There is no selection surgery on right-click: the menu acts on the selection only if it contains the clicked node, else on that node alone. It offers Pin for a group or a node with outputs that is not a Conduit or a Format Controller; Link with Standoff when exactly two linkable nodes are selected, one of them the clicked node, and they are not already linked (linkable excludes Conduits, FCs, group members and docked nodes; see [[standoffs]]); Flip for a flippable node; and Lock position for a group.
- **Pane menu.** The Add menu; suppressed while isolating.
- **Locked canvas.** Every menu above stands down or goes view-only; the list is under the canvas keyboard's gate 8.

Tests: `lockedContextMenus.test.ts`: on a locked canvas a socket offers no Attach Format Controller, a cable opens no menu and leaves the cable selection alone, and the node menu is view-only with no standoff link.

## The canvas keyboard

Code: `installCanvasKeyboard` in `canvasKeyboard.ts`, `modalGuard.ts`.

`installCanvasKeyboard` is installed by the surface, once per surface, as a `window` keydown listener over that surface's refs. The drill-in installs its own; the main canvas stands down while a drill-in is open (`standsDownWhenDrilled`).

The gates run in this order:

1. While the compute overlay is up (`computeOverlayStore`), every key returns. The overlay blocks pointer input, and the keyboard too, so a queued key can't mutate the graph mid-pass. This is the only gate that outranks F9.
2. The main canvas under an open drill-in returns, except F9.
3. Presenting returns, except F9; otherwise the arrow keys would nudge a still-selected node on the hidden canvas.
4. A key under a modal or pop-up (`keyUnderModal`, the modal guard) returns, except F9: Enter in a confirm must not also open the palette, and `A` under a Frame Input pop-up must not open the Add menu. An overlay declares itself in the DOM (an `aria-modal` dialog or a pop-up overlay); the dialog-less surfaces (the palette, the Function Reference, Settings, Shortcuts) are read from their stores. The answer is taken when the key is captured and pinned on the event, so a key that closed its modal still reads as under it.
5. A key whose target has a `.nokeys` ancestor returns, except F9 ([[pointer-gestures#Opt-out classes]]).
6. F9 recomputes. It stays live while typing, presenting, drilled in and under a modal, where it is the only remaining recompute path.
7. The armed draw tool is modal: outside a field and without Ctrl or Cmd, Escape disarms it, Enter finishes the run and Backspace drops the last point, before the palette and isolate can claim those keys.
8. A locked canvas is view-only: the keys that move, add or remove stand down (Delete, nudge, paste, Tidy, Cleanup, group create, Wrap as Composite (Ctrl+Shift+G), Autofit, expand and collapse, `[` and `]` rotation, undo and redo). The menu bar, palette and touch commands press these same keys (`fireMenuKey`), so menu Tidy and Cleanup stand down through this gate too. The Add menu does not open from any entry point: the `A` key, the menu bar and toolbar `+` (both through `addMenuRequest`), and the pane's right-click menu. The other right-click menus follow the same line (`canvasContextMenu.ts`): a socket opens no menu (its one item, Attach Format Controller, adds a node), a cable opens none (Insert Conduit and Delete both edit, and resolving the target would select the cable), and the node menu is view-only, dropping Unpack composite, Link with Standoff, Flip sockets and Lock position while Inspector, Edit contents, Isolate, Where used, Pin value and Add comment stay. The view keys (palette, isolate, chrome, Tab, F9) keep working.

Bare keys, outside a field and without a modifier:

- **Delete or Backspace** with a selected drawn cable or standoff runs the app's delete. Neither is RF's selection, so RF never fires its delete hook for them.
- **Enter** opens the command palette, unless the Add menu is open. The field gate means committing a field never opens it.
- **Escape** while isolating exits isolate.
- **Arrows** nudge the selection by `DOT_SPACING`, four times that with Shift (handled before the Shift split). Each affected node moves exactly once. The move set is expanded so a standoff cluster moves whole, because nudging one end and then re-settling would pull it halfway back. A docked FC rides with its host, standoffs settle, and an autosave is scheduled. With nothing selected an arrow does nothing at all. The nudge is async, so the key handler decides `preventDefault` from a synchronous selection check.
- **Tab** (and Shift+Tab) toggles all chrome anywhere on the main screen, a focused toolbar button or card included, so it never walks the canvas's controls (`tabTogglesChrome`, `chromeToggle.ts`). A text field keeps Tab (it commits and moves on), and so do a popup, menu or dialog (their roles, `sol-popup`, `sol-mpanel`, an open menubar menu, the Add menu) and anything outside `.solenoid-app`.
- **`[` and `]`**, matched by the produced character (they sit on different physical keys across layouts, and the reference shows the character), rotate the selection one step. A selected standoff rotates its axis by 45° and goes first, on its own, since it is exclusive with node selection; otherwise every selected Conduit and Angle Dial turns. The key is swallowed only when something rotated.
- **Letters**, matched by physical key (`e.code`): I toggles isolate on the selection (while isolate is switched on, `ISOLATE_ON`; today it is off and I passes through), A opens the Add menu at the mouse, G groups the selection, T runs Tidy, C runs Cleanup, E expands or collapses groups, F autofits groups, N toggles the navigator. E and F act on the selected groups plus the group of any selected member, or every group when nothing is selected.

With Ctrl or Cmd:

- `/` (matched by `e.key`, since punctuation moves on non-US layouts) toggles the Function Reference, and Comma opens Settings.
- S saves (Shift forces the dialog), O opens, and Shift+L reloads the current document, a combination that avoids the browser's reload keys. These work even while a field is focused, and `preventDefault` blocks the browser's own save and open dialogs. Every key below is skipped in a field.
- Shift+G makes a composite from the selection; A selects all visible nodes; C copies; V pastes at the mouse (never while isolating or locked).
- Z undoes; Shift+Z and Y redo.

Tests: `modalGuard.test.ts`: no overlay and every surface closed reads false; a modal dialog or pop-up in the DOM, or an open dialog-less surface, reads true; and the capture-time answer is pinned on the event.

## Deleting a selection

Code: `deleteSelection`, `deleteCables` in `canvasActions.ts`.

`deleteSelection` is the one delete verb for both surfaces, behind RF's `onBeforeDelete`, the canvas keyboard and the touch delete button. `onBeforeDelete` itself returns false: the app deletes from the model and RF follows through the topology pipe, since RF's own delete would also take a deleted group's members. A `DeleteScope` carries the host's differences: whether the main-only layers (drawn cables, standoffs) are in play, which nodes Delete keeps (a drill-in keeps its boundary markers, which are its ports), and the surface's `EditScope`, the rebuild gate and the one settle every bulk edit shares (`activeGraph.ts`: `bulkSettle` on the main canvas; `settleCableChange` in a drill-in, whose topology pipe then recomputes).

What goes is the selection plus every FC docked to a doomed node, at any depth (`deleteSet`). A docked FC is part of its host's entity, as copy, isolate, nudge and Wrap as Composite treat it, and it formats nothing once its host is gone ([[C118]] formatTravelsWithValue), so deleting a host takes its FCs and no FC is ever left docked to a missing host.

1. On the main canvas, a selected drawn cable is its own target: it is removed and `commitDrawn()` records it.
2. On the main canvas, a selected standoff is its own target: it is removed and an autosave scheduled.
3. Otherwise the selected cables and nodes go under the rebuild gate, because the per-item `connectionremoved` and `noderemoved` sweeps are O((nodes + cables) × nodes), and a bulk delete would hang the tab.
   - A selected cable that is a ribbon lane takes every lane of its ribbon. Any ghost among them is committed first, then removed.
   - A docked FC is unspliced (`removeFcInline`) and then removed, so its consumers go back to the host socket as solid cables. Docked FCs go before the other doomed nodes, so a host deleted with its FC still sees its own wiring and then splices or goes like any other node.
   - A deleted Conduit leaves one ghost cable per lane (`conduitGhostSpecs`), since the generic path below can't see a multi-lane bundle.
   - A node with exactly one cable in and one out is spliced out: both cables and the node go, and a ghost cable joins its source to its consumer, unless that would be a self-loop or duplicate an existing cable. Clicking the ghost adopts it.
   - Any other node goes with all its cables.
4. After the gate, the suppressed settles run once, in the order the per-event sweeps would: each deleted node's stores forget it, group membership rebuilds, the scope's settle runs, and a deleted group restores the pushes it caused.

`deleteCables` (the cable menu's Delete) commits any ghost and removes the cables.

Tests:

- `deleteSelectionScope.test.ts`: deleting a docked FC hands every consumer back to the host with solid cables, a docked FC goes before its host when both are selected, and a drill-in's scope keeps boundary markers, leaves the main canvas's layers alone and settles once.
- `fcChainDelete.test.ts`: deleting the middle FC of a host, FC, FC chain takes the FC docked on it and keeps computing; deleting a host alone takes its docked FCs at any depth; a node removed mid-pass is skipped.
- `nodes/conduit.test.ts`: `conduitGhostSpecs` pairs each `in_i` with `out_i` by lane index, and skips a lane missing an end, a self-loop and a cable that already exists, deduplicating the rest.

## Copy and paste

Code: `copyPaste.ts`, `savedNodeBody.ts`.

`copyPaste.ts` works on the active graph, so it works inside a drill-in too.

- **Copy** (Ctrl+C) takes the selected nodes (`copySet`). A selected group brings its members, and a copied node brings its docked FCs, since a docked FC is part of its host's entity. A composite's boundary markers never go, even as a group's members, because they are its ports: a pasted marker would be an orphan with no port.
- **The clipboard is a snapshot.** It holds, per node, the constructor, the node's saved body (`savedNodeBody`: a deep copy of `extractInit` ([[save-format]]), the `literals` and `stringLiterals` maps, and the size, collapse, flip and section-fold state) and the position relative to the selection's top-left corner, plus the cables internal to the copied set and the copied nodes' Frame column formats. Editing or deleting a source after the copy never changes what pastes.
- **Cloning.** A clone is `new Ctor(init)` from a fresh copy of the snapshot, and its `literals` and `stringLiterals` maps are restored after construction, or the constructor's own defaults would overwrite them. A Placeholder is rebuilt from its saved body with its copied socket keys (`placeholderFor`).
- **Paste** (Ctrl+V) places the clones at the mouse plus `PASTE_OFFSET` (30 canvas units).
  - A group's member list is remapped to the clones, dropping members that weren't copied, so a pasted group can't take originals. A docked FC's `hostNodeId` is remapped too; an FC whose host wasn't copied undocks. A Presentation's steps are remapped the same way, so a duplicated deck flies to its own nodes.
  - The card state (size, body collapse, socket flip, section folds; `restoreNodeState`) and the Frame column formats carry over from the snapshot. A pasted FC whose host came along re-docks onto the clone (`dockSelf`); the copied cables already carry its splice. FC types then reconcile once (`reconcileFcs`). A sequenced identity re-claims a fresh number (`assignFreshSeq`), and every clone gets a fresh name, never the source's, since the source is still on the canvas.
  - Everything is added under the surface's edit scope (`editScopeFor`, the drill-in's own while one is open). Its gate skips the per-`nodecreated` absorb sweep, so pasted nodes keep their copied membership instead of joining whatever group they land in, and skips the per-cable settle of `connectioncreated`. A composite clone hydrates its captured subgraph once it has been added. Cables are re-added, skipping any that are incompatible or duplicate.
  - The selection clears first and the pasted nodes become the selection, through the selection slots, which a drill-in swaps to its own level. RF has no wrapper for a clone yet when it is selected, so `syncTopology` (`mergeFlowNodes`) gives a node RF hasn't seen the model's `selected` flag, while a node RF already holds keeps RF's. The scope's settle runs once: on the main canvas `bulkSettle` renders only the pasted nodes; in a drill-in `settleCableChange` settles the level and its topology pipe recomputes from the breadcrumb root.

Tests: `copyPasteSnapshot.test.ts`: a copied host brings its docked FC and a boundary marker never goes; a Placeholder pastes as a Placeholder whose references follow the paste; the paste is what was copied, not what the source became; the clones are selected and a pasted docked FC re-docks onto the pasted host; size and Frame column formats come along; a paste inside a drill-in gates and settles through its own scope; and `mergeFlowNodes` gives a node RF hasn't seen the model's selection and keeps RF's for a known one.

## Format Controller docking

Code: `fcDocking.ts`, `canvasGeometry.ts` (`socketLocalCenter`).

A Format Controller (FC) can dock onto a socket of another card and ride with it ([[C118]] formatTravelsWithValue: a docked FC formats display only). `fcDocking.ts` is pure over an editor, a view, a container and the FC, so the main canvas and a drill-in share it.

- **Snapping.** `findDockTarget` finds the nearest host socket whose pairing edge is within `DOCK_SNAP_CANVAS_PX` (34 canvas units, the screen distance divided by the zoom; raw screen pixels would let a zoomed-out canvas snap to a far host). A host output pairs with the FC's input edge and a host input with its output edge. An FC never docks onto another FC, by a drag or from the socket menu: `canAttachFc` refuses an FC host, and right-clicking an FC's own socket opens no socket menu.
- **Placement** (`computeDockedCanvasPos`). On a host input the FC sits to the left, its output edge meeting the socket; on a host output it sits to the right. It is centered vertically on the socket using its measured size, because a stale estimate drops it several pixels low. The anchor is the host's model position plus the socket's offset inside the host wrapper, both read from the same DOM frame, so it holds even before the wrapper has re-committed at a new position (the post-Tidy snap runs a frame after the moves); a screen-to-canvas conversion is the fallback. The offset is snapped to the half-pixel grid first and the result rounded to whole canvas pixels. Without the snap, an odd FC height makes the rounding a coin flip that re-docks the FC a pixel off its saved spot on every load; without the rounding, a fractional edge shifts on every re-dock and a group's Autofit creeps after it.
- **Following the host.** `repositionDockedFor` re-seats every FC docked to a host, skipping a selected FC (the user is dragging it). The main canvas registers it with `setRepositionDocked` and a drill-in swaps in its own copy, so a docked FC follows its host on a resize, a format change or a Tidy at any level. A dragged FC re-homes to the nearest socket on drop, or releases its dock.
- **Splicing** (`insertFcInline`). Docking splices the FC into the host's data path; values are unchanged, but cables now originate at the FC. On a host output, the host's consumers are rewired to the FC's `out` and the host feeds the FC's `in`. On a host input, the splice happens only when a cable feeds it (an unwired input has nothing to route, so the FC just annotates): the source feeds the FC and the FC's `out` feeds the host input.
- **Unsplicing** (`removeFcInline`) reverses it, and must run before `undock()` or any change to `hostNodeId`, since it reads the host, socket and side. A wired FC with no host, or whose host no longer has that socket, bridges its input's source straight to its output's consumers.
- **Releasing.** An FC dragged off every socket releases its dock (`releaseDock`) without unsplicing: it stays in the data path as a free FC, so no consumer loses its value. Otherwise the consumers go back to the host output, or the source goes back to the host input, and the FC's own cables are dropped.
- Adding an FC from a socket's menu (`attachFormatController`) docks it (`dockSelf` needs the id `addNode` assigns; undocked, the FC would land at the canvas origin), positions it, splices it in and recomputes.
- **A socket's offset inside its card** (`socketLocalCenter`) sums the offset chain from the socket up to the card, so the zoom never enters it; it is null when the socket isn't drawn or its chain never reaches the card.

Tests:

- `deleteSelectionScope.test.ts`: `removeFcInline` with the host socket gone bridges the FC's source straight to its consumers.
- `fcDockReload.test.ts`: a docked FC keeps its saved date style through the load-time type hops, and on reload adopts the cell's family.
- `canvasGeometry.test.ts`: `socketLocalCenter` sums the offset chain, and is null for an undrawn socket.

## Isolate

Isolate is a view-only focus: the focus set shows and every other card recedes. Nothing is removed, and nothing is saved or recorded in undo.

**Switched off for now.** Isolate, Isolate chain and Where used are switched off: no menu item, command, shortcut or gesture enters an isolate view. `ISOLATE_ON` (`isolateStore.ts`) is false, so `isolate.ts`'s entry points enter nothing and return false, the I key passes through, and the node menu, the command palette and the shortcuts list carry no isolate items. The code that draws an isolate view stays in place behind that one switch, and turning it on restores every entry point. Everything below is the mechanism the switch restores; its tests run only while it is on.

- `isolateStore` holds the focus set (null when not isolating), a mode label for the Isolate pill ("Where used"), and `isVisible(id)`, true when not isolating or when the node is in the set. The endpoint selection on the isolate overlay is exclusive with node, cable and standoff selection.
- `isolate.ts` resolves through the active editor, so isolate works in a drill-in. It always expands to whole entities: a group brings its members and a node brings its docked FCs. Isolate chain (`isolateChainOf`) takes the connected chain both up- and downstream, seeded with group members so a group's own cables are walked, then re-expanded for anything reached. Where-used (`isolateWhereUsed`) takes only the downstream stream from one node; it dims the same way, so the pill's label is what tells the two apart.
- The overlay's boundary analysis (`isolateBoundary.ts`) finds the entries (an outside output feeding a focused input, drawn on the left) and the exits (a focused output feeding an outside input, drawn on the right).
- `IsolateEndpoints` draws them as two terminal cards, Input(s) and Output(s), one lane per crossing named for the outside card, with dashed cables to the focused sockets. Every surface mounts it in RF's viewport portal over its own editor and view, so it pans and zooms with the graph and draws only where the focus is; its layer is lifted above every card (`z-index: 3`, `isolateEndpoints.css`). It redraws when the focus cards move or re-measure (a selector on RF's node lookup). Pressing a terminal selects it and drags it; a new focus puts both back beside the focus.
- Receded cards fade out when isolation starts and take no pointer events. The dim is the `sol-isolate-dim` class from `flowModel.nodeClassName`, re-stamped when the isolate store notifies, like `sol-member-hidden`: RF rebuilds a wrapper's className on every selection change, so a class written on the element directly would drop, and its `pointer-events` rule is `!important` over RF's inline style (canvas.css). Positions, groups and push records are untouched: a move made while isolating stays. The Add menu is suppressed while isolating, and Escape exits.

Tests:

- `isolateActive.test.ts`: switched off, nothing enters isolate; switched on, it isolates the main selection with no drill-in open and the subgraph's while drilled in, targets the active editor's nodes, and drops a receded card from the selection.
- `isolateStore.test.ts`: `chainClosure` walks up- and downstream within the connected component, unions several seeds, returns a lone seed and ends on a cycle.
- `isolateBoundary.test.ts`: the crossings split into entries and exits, several lanes per side collect, and a self-contained focus has none.
- `flow/flowModel.test.ts`: a receded card carries `sol-isolate-dim`.

## Undo history

Code: `flow/flowHistory.ts`, `flow/flowHistoryDigest.ts`, `graphDelta.ts`.

Undo is a snapshot history ([[A1]] visualGraphCalculator). Every settled mutation records the canonical document (`serializeGraph`), so no action needs its own inverse: an undo moves the canvas to the earlier snapshot by its delta (below), and a whole `loadGraph` of it only where the delta can't. A snapshot is stored as the document's top-level fields plus one JSON string per node, and a node unchanged since the step before reuses that step's string, so history costs one document plus what each step changed rather than one document per step. The parsed document of the current entry is kept for the next record's label.

- **Recording.** `schedule()` debounces by `COALESCE_MS` (400 ms); `recordNow()` records at once. Neither records while a restore or a rebuild is running. A snapshot identical to the current one is skipped, and so is one that differs only by the cards' measured `init.width` and `init.height`, which re-stamp after a restore mounts the cards; recording that drift would cut off the redo tail for nothing. A new record truncates the redo tail.
- **Who records.** `processGraph`'s graph-changed hook records component edits and autosaves; position-only changes (a nudge, a group push, standoffs), which never run `processGraph`, record through `afterProgrammaticMove`; drawn-cable edits record through `commitDrawn()`.
- **Limits.** At most `MAX_DEPTH` (80) entries and `MAX_BYTES` (16 MiB, counted as two bytes per JSON character), where each entry counts only the strings it doesn't share with the entry before it and the oldest surviving entry counts in full. The oldest entries go first, but the current entry and the one before it always stay, so the last edit on a document whose two snapshots exceed the budget can still be undone.
- **Restoring by delta.** `applyGraphDelta(step)` serializes the live canvas, diffs it against the step by card name (`diffGraphs`, pure) and changes only what differs, so the canvas, the camera, the selection and every untouched card's node and caches stay as they are:

  | What differs | Applied as |
  |---|---|
  | a card gone or new | deleted with its cables (its stores forgotten) / built from the step as a load builds it |
  | a typed value alone: a card's inline fields (`literals`, `stringLiterals`, `literalKinds`), its title, and per type the field its edit sets by plain assignment (Value Input, Slider and Angle Dial's `value`, Frame Input's `frameText`, Table Input and Grid Painter's `tableText`, a group's `members`; `IN_PLACE` in `graphDelta.ts`) | set on the live card as its edit set it, the core told its call changed (`named`), the types settled as the edit settles them (`reconcileTypesAfterEdit`): the card keeps its node, its view, its focus and its drafts, which follow the committed value |
  | anything else in a card's type, `init`, name or trust mark, or a field the step's save leaves out | rebuilt from the step under a fresh live id, so its view mounts afresh rather than keeping the old card's drafts; what referred to the old id (a dock, a group's members, a presentation's steps) is pointed at the new one, and its cables come back from the step |
  | a cable | removed or added |
  | size, fold, flip, sections | the stores, no pass |
  | position | `moveNode`, no pass |
  | side tables, drawn cables, palettes, document meta | replaced whole from the step when they differ or a card came or went |
  | stacking order | `reorderNodes` to the step's, since a rebuilt card was added on top |

  A measured `init.width` or `init.height` alone is no edit, and nor is a type the settle works out again (`SETTLED_INIT` in `flowHistoryDigest.ts`: a Format Controller's `socketDataType`, which follows its socket's with the memory an emptied socket keeps, [[socket-lattice#Requirements]], so it depends on the path to a canvas and not only on the canvas). A selected card stays selected through its rebuild, and a removed card leaves every group's members. Then the cable settle, group membership and collapse run once, each card whose inputs changed (a new or rebuilt card, a cable's target) has its reach reset, and one additive pass renders that reach (`processGraph(undefined, reach, { topology })`), inside the rebuild scope, so Manual computes an undo as it computed the whole load. The scope is `withGraphRebuild(fn, { settled: true })`, so the cables it moved ask for no whole `bulkSettle`. Finally the canvas is serialized again and compared with the step (`sameLanding`: top-level key order, the order of cables feeding different inputs, measures, settled types and empty literal maps aside); that read-back is what `applyGraphDelta` answers, and the history keeps it as the entry without serializing again. A miss, an unknown card type, another pack set or save version, or a throw falls back to the whole load, so undo never lands anywhere a load wouldn't.
- **Restoring whole.** The fallback runs without the load curtain and puts the camera back exactly where it was (`setCamera`, so a zoom a pinch left between steps is not snapped), so an undo feels like an edit. Either way the restore then schedules an autosave, since the restored state is now the document, and the entry's snapshot becomes the canvas as it landed (by either path), so the next record compares with what is there and an untouched canvas records nothing (which would cut off the redo tail). One restore runs at a time, inside a rebuild scope. Undo first flushes a pending debounced record, before that scope opens, since nothing records inside it.
- **The baseline.** `reset()` is the `setClearHistory` slot: `loadGraph`'s own end-of-load clear seeds the new document's baseline, labeled "Opened". Restores skip it, so an undo never wipes the stack.
- **Labels.** `describeGraphDelta` (`flowHistoryDigest.ts`) derives each entry's label by diffing it against the one before. The parts join with "; ", most significant first: Added, Removed, Connected and Disconnected (a single cable reads "A → B"), Renamed, then Edited, each naming a single node or counting several. A card's `init.width` and `init.height` are measures re-stamped after every restore, so a change to them alone records nothing (`sameIgnoringDims`). A group's are the user's, so a grip resize or Autofit records an entry, labeled with the "Edited document" fallback. A redo first flushes a pending edit, as undo does, so the edit is kept. Moves are reported only when nothing else changed, since they ride along with group tows and Expand Pushes. Failing all of those, the label is "Changed standoffs", "Drew a cable", "Removed a drawn cable", "Edited a drawn cable" or "Edited document". `records()` lists the applied transitions still on the stack, oldest first and without the "Opened" baseline (once the limits trim the baseline, the oldest surviving entry is listed too), for Session History.

A composite drill-in keeps its own per-composite history ([[composite-drill-in-mount-lifecycle]]).

Tests:

- `flow/flowHistory.test.ts`: an undo within the coalesce window keeps the pending edit and steps back one entry, a redo within it records the edit and drops the redo tail, the byte budget keeps the entry before the current one and lists every surviving action once the baseline is trimmed, the camera comes back exactly between zoom steps, and an unchanged node is shared between steps so a 4 MB table doesn't crowd out history.
- `flow/flowHistoryDigest.test.ts`: the labels each change gets.
- `graphDeltaChain.test.ts`: on every shipped example, six edits drawn from a fixed seed (a card deleted as Delete deletes it, moved, relabeled, folded, renamed, pinned and commented, typed into or copied, a cable cut or wired back), each made live and captured, then undone one by one and redone, each landing the captured save and answers by delta (`STEPS=25 SALT=n` stresses it).
- `groupMembersDelete.test.ts`: a deleted member leaves its group and the save.
- `graphDelta.test.ts`: the diff's sorting; over every shipped example and two kinds of step (a card deleted, one moved, a cable cut; a card renamed, one folded, a value typed, a pin and a comment), undo and redo by delta land the save and the answers a whole load of the step lands; a typed value is patched and an operator or a dropped field rebuilds; an undo of one input's edit sets it on the live card, resets only that card and renders only its chain; a delete renders only what lost a cable and lands what a fresh load of the rest gives; Wrap as Composite and Unpack each render only what they reach; in Manual an undo still computes.

## The main canvas

`FlowCanvas` owns one editor, engine and view stack for the app's lifetime. Documents load through the real persistence and `documentStore` path, and chrome reaches the canvas through the `process.ts` slots. Once, at startup, it registers the delete verb, the docked-FC reposition, Tidy and Cleanup, the bulk settle (`settleCableChange` plus a pass, the one settle after a bulk topology change such as paste or unpack), the standoff settle (the pure solver, with locked groups pinned) and the per-node forget pipe. Its stack's `afterCableChange` is the targeted recompute.

- A live node deletion re-derives membership and collapse, and deleting an expanded group restores the pushes it caused (`settleNodeRemoved`, shared with the drill-in; [[stores#The rules]]). Under a rebuild gate it does nothing: a whole-graph rebuild runs the forget-all pass once instead, and a bulk edit forgets only what it truly deleted, since Wrap as Composite and Unpack relocate nodes with their ids.
- A `/?seed=<id>` link (from the Examples page) opens that seed as a new document, then strips the parameter, so a reload or an autosave doesn't keep minting copies.
- The app chrome (toasts, dialogs, the palette) renders beside the surface, not inside it, because the main wrapper is `visibility: hidden` under a drill-in ([[html-in-canvas#The GPU texture budget]]).

The showcase audit stage (`StaticFlowStage`, `?showcase`) is a minimal non-interactive surface: real components and real values with no pan, zoom or drag. Callers build its graph through the stack's editor and view verbs, and the stage mirrors the topology into RF state.

## Ghost cables

A ghost cable is a cable drawn dashed to show it is not yet valid or not yet real. There are two mechanisms, chosen by whether a real connection survives. Both live outside the model, in `cableState.ts`.

- **Option A: the connection survives** (`cableGhostStore`, keyed by a live connection id). The connection is real and is only drawn dashed until it is valid or adopted. Two cases produce it: a node spliced out of a chain, and an in-place socket retype that stays wired. The store is a side set keyed by id rather than a property on the connection, so the connection stays the model's plain record of its two ends, which saves and copies read. Clicking a ghost adopts it only when its endpoints are type-compatible right now: a splice ghost always is, while a retype ghost stays dashed until its source fits again. Adopting it recomputes the target.
  - A ghost is a real connection to the engine, so it feeds its value like any cable: a splice ghost carries the spliced-out node's input straight through, and a retype ghost feeds whatever its source now holds, which the input's coercion guard turns into an error value when it doesn't fit.
  - The ghost mark is view state and is not saved: a reload draws every surviving connection solid. Whether it should survive a save and whether type-change ghosts should stop feeding values is tracked in `docs/backlog.md`.
- **Option B: the connection is dropped** (the Input Switch pending reconnect: `cablePendingStore` and `cablePendingReconnect.ts`). The Input Switch's One/Many toggle retypes its `out` socket, and `retypeOutputCables` drops the downstream cables the new type can't feed, so there is no connection left to draw dashed.
  1. Before the retype, `snapshotOutgoing` records the cables leaving `out`.
  2. After it, each cable that disappeared (and whose target node still exists) is recorded as a pending ghost keyed by source, output, target and input, so re-marking the same drop is idempotent, along with the target input's label.
  3. Whenever the output type fits that input again, the ghost becomes a real cable: the same input key if it is back, otherwise the one input with the same label. Two inputs sharing the label are ambiguous, and the ghost waits. In One mode the output is `trueany`, which fits every socket, so flipping back reattaches all of them. Both halves run on every retype, so a flip that drops one cable and reattaches another does both in one pass.
  4. If the user wired that single-cable input from elsewhere while the ghost waited, theirs wins and the ghost dies, never a second cable on the input. A ghost whose target node is gone is dropped.
  5. `PendingCableLayer` draws each pending ghost dashed, in the Option A stroke, from RF's measured handle bounds, since no edge exists to carry it.
  6. Nothing is saved. `registerNodeForget` / `registerNodeForgetAll` clear a ghost when either of its nodes is removed, and on every load.

Tests: `cablePendingReconnect.test.ts`: marking is idempotent by the four endpoint fields, a drop removes one ghost and a node's removal those on either end; a ghost reattaches when the output fits the same key again, waits while it can't, falls back to the same label, waits on an ambiguous label, and dies when its target is gone or another source took the input.

## Socket highlights

`cableState.ts` also holds the socket highlights, in three independent slots: the cable being dragged, the hovered cable and the hovered socket. A socket is lit if any slot holds it. One shared slot would let a socket's `mouseleave` clear the cable's `mouseenter` as the pointer slides off the socket onto its cable. An unchanged key skips the notify, because the drag slot is written on every pointer move and each notify re-renders every mounted socket, pill and group summary. Only `NodeSocket` writes the socket-hover slot.

## Controls inside cards

- A native form popup inside a node keeps its `pointerdown` / `mousedown` `stopPropagation`. The stop also prevents a node drag (`stopDragStart` in [[pointer-gestures]]).
- A controlled `<select>` gets its value from `useState` and mirrors it to the node in the change handler. Never refresh it through a `useReducer` forceUpdate.

## Error boundaries

Every render is inside an error boundary (`components/ErrorBoundary.tsx`): one at the app root and one around each card (`SolNodeAdapter`). An app-level throw shows the message and component stack with a Copy button. A single bad card shrinks to a small red box while the rest of the canvas keeps working. When a black screen is reported, ask for the copied text first.

## Load performance

Two mechanisms keep loads fast ([[graph-load-teardown-performance]]). The topology pipe merges a rebuild into one React commit. `syncTopology` keeps each surviving node's object identity, so RF's memo skips cards that didn't change, and adding one node re-renders one card.

## Drag performance

A drag or pan holds the frame rate however many figures the canvas shows.

- A drag never re-renders a card. RF hands every card its absolute position and a `dragging` flag as props, the position new each frame; `SolNodeAdapter`'s memo ignores both, since no card reads them. Without this, a dragged chart rebuilt every mark each frame, and a drag over a few dozen charts took seconds (`scripts/drag-probe.mjs` times a drag and counts what it renders).
- Selecting a card doesn't redraw its figure: `ChartFigure` is memoized and the Chart card keeps its figure value stable between computes.
- A drag re-renders the dragged card's cables and nothing else of the app's. RF keeps the node list in `FlowSurface`'s state, so the surface re-renders every frame; every layer it renders (the standoff, drawn-cable and pending-cable layers, the HTML-canvas layer, both cable inspectors, the drawn-cable capture) is memoized and draws from its stores, and a standoff bar re-renders only when its own two cards move or resize (an RF-store selector on their boxes, as the pending ghosts do).
- A hover never redraws every card: a card or pill reads its own socket's highlight (`socketHighlightStore.isHighlighted(key)` as the snapshot), never the store's version, so crossing a cable redraws only the sockets it lights. `scripts/drag-probe.mjs` counts what a drag renders.
- A group drag moves its members without RF's `dragging` class, since RF renders them as the group's siblings. For the drag, `onNodeDragStart` gives each member of a dragged open group (and of the groups nested in it) the `sol-riding` class, which wears `will-change: transform` too, and a dragged open group clips its paint with a 24 pixel margin (room for its selection glow). Without the clip the browser folded the members overlapping the moving group into the group's layer and re-recorded the whole group every frame, the tile flashing on a phone; the clip cuts a group drag's painted area several times over and its raster time about in half.
- Nothing changes compositing layers mid-drag. Chrome gives a layer to anything painted over a moving layer that overlaps it, and takes it away again as the overlap ends; on a phone the element blinks out for the frame its new layer waits for raster. So what moves floats above the cards for the drag (`dragging` and `sol-riding` at z 1002, an open group under its members at 1001), and the chrome over the canvas (header, status bar, legend, nav, outline pill, HUD stack, minimap) wears `will-change: opacity`, a layer of its own without becoming the containing block of its fixed-position menus. With the layer tree watched mid-drag, a group drag makes no layer changes.
- A dragged card wears `will-change: transform` (one composited layer, so the browser moves a bitmap instead of repainting), and while a card is dragged or the canvas pans, chart internals (recharts' wrapper, the hover canvases) take no pointer, so they don't re-run hover hit-testing every frame (flow.css).
- A pan moves a bitmap, not a repaint. When a press on the pane starts a pan, the first camera move gives the viewport the `sol-pan-layer` class, and the pan's end (or any pointer release) takes it away (`flow/panLayer.ts`). Without the layer, every pan frame re-recorded and re-rastered every card on screen, and the cards on screen grow with the square of how far out the camera is. The layer cuts a far-out pan's paint several times and its raster by an order of magnitude (`docs/canvas-frame-cost-findings.md` § 1; rerun with `scripts/zoom-perf-probe.mjs`).
  - The layer comes from a flat 3D translate (`translate: 0 0 1px`, no perspective, so nothing moves), not `will-change: transform`. A `will-change` layer rasters at a rounded scale, so at zoom 0.3 text panned visibly soft and snapped sharp on release; a 3D-transformed layer rasters at the exact zoom, and screenshots mid-pan match the canvas at rest.
  - The camera is on whole device pixels for the pan: a press on the pane snaps it there (`alignedViewport`, at most half a pixel) before the drag reads its anchor, and a mouse's deltas keep it whole. A layer at a fractional offset is composited with smoothing, and text panned soft.
  - It is a pan-only layer. A layer keeps its raster scale while it zooms, so text would blur until the gesture ended; a camera move that changes the zoom drops the layer for the rest of the gesture, and wheel or pinch zoom (no press) never takes it. A click on the pane moves nothing and never promotes.
  - Chromium engines (Chrome, Edge, WebView2) with a fine pointer only, and never in the HTML-in-Canvas mode (`promotesPans`). The merge and raster behavior is measured in Chromium only; WebKit rasters a layer at 1× and stretches it ([[layout-chrome#The desktop window frame (the Tauri shell)]]); a coarse pointer may be a mobile GPU, where a viewport-sized layer fails tile allocation ([[html-in-canvas#The GPU texture budget]]); the HTML-in-Canvas mode hides the viewport for the gesture and promotes it itself.
  - One promote and one demote per gesture, never per frame: a flip re-creates the layer and re-rasters it. Only a press starts or ends it, since the press-time snap is itself a programmatic camera move.
  - It stays one layer only over the opaque backing ([[#The dot grid]]). Chrome won't merge text on an opaque fill (a header, a table cell) into a layer whose contents aren't known to be opaque, since the text would lose its LCD antialiasing, nor two distant pieces into one sparse layer; with nothing opaque under the cards the promoted viewport split into about a hundred layers, every cable and header its own. A desktop screen at 1× is where this bites: with LCD text off, as at a phone's pixel density, it stayed at a dozen.
  - Text keeps its LCD antialiasing in the layer: Chrome keeps it for a layer that is opaque, on whole pixels and not `will-change`, which the backing, the snap and the 3D translate give.
  - **Reopen if:** the layer splits again (`scripts/zoom-perf-probe.mjs` prints the layer count mid-pan), a mid-pan screenshot stops matching the canvas at rest, or a pan shows unrastered tiles at its leading edge.

Tests: `flow/panLayer.test.ts`: the layer comes on with a press pan's first move and goes at its end; a click, a wheel zoom or a programmatic move never promotes; a zoom change drops it for the rest of the gesture, and a programmatic move inside the pan keeps it; it stays off where the gate refuses (Chromium with a fine pointer, outside the HTML-in-Canvas mode); and `alignedViewport` snaps the camera to whole device pixels.

Reopen if a card needs its live position while it moves; it should read it from a store, not RF's props.

## Marketing-page scenes

Serves [[B3]] sameNodeEverywhere: every scene on the marketing pages is the real app, never a picture of it, and at most one scene per page is live. Feature scenes on the marketing pages render the real node components over a local stack (their own editor, engine and view). A locked scene (`SceneStage`) borrows the process-wide globals for a single compute and then restores them. A page may host one live, interactive stage (`LiveGraph`) that keeps the globals, so its overlays, such as the report and table popups, work. A page has only one slot each for the global editor, engine and view, which is why it can hold at most one live stage and every other scene is locked and self-contained. Every scene is to wear the brand gold and the Default palette ([[C3]] brandGoldChrome), which today reaches only the accent variables ([[palette-and-theme]]).

## Entrance choreography

The marketing stages (the surfaces carrying `.sol-flow-reveal`) animate their entrance; the working canvas never does. The cards pop in first with a light cascade across the first several, using opacity and blur only, never a transform. RF measures each handle's position off the node's box and divides out only the viewport zoom, so a scale in flight mis-measures the sockets, and ResizeObserver ignores transforms, so it never corrects itself. Then every cable draws itself from its source socket to its target (see [[cable-rendering-knobs]]).

## Chart figures

A figure on a `chart` socket carries data, not geometry, and lays itself out at its measured width ([[schedule-and-gantt]]; the Gantt is the first figure that isn't a single `<svg>`).

- The value on the cable is flat JSON, a `ChartPayload`.
- The same figure draws at four sizes: the card's [Chart] chip, the resizable Display (with a size cap), the popup, and a Report embed. None of them uses a pre-rendered pixel frame.
- `ChartFigure` (`chartView.tsx`) is the one dispatcher. The popup passes `virtualize`, which renders only the visible rows.

**Static export** (`canvasCapture.ts`) never uses the HTML-in-Canvas API ([[html-in-canvas]]): `drawElementImage` exists only in Chromium (on by default from Chrome 157), and the recipient of an exported file may open it anywhere.

- `captureCanvasImage` rasterizes the current viewport (not the whole world) through a `foreignObject`, and returns null when unmounted or when the browser refuses it, so an export fails soft. A rasterized `foreignObject` inherits no live stylesheets, so every same-origin stylesheet rule is inlined; an unreadable cross-origin sheet is skipped.
- A chart's SVG is serialized with its rendered styles inlined, since the exported document ships no app stylesheet and anything a chart takes from class rules or `var(--…)` must be baked in. The original and the clone are walked in lockstep, because `getComputedStyle` is blank on a detached node.
- A node's chart is its largest SVG that isn't card chrome (the frame overlays, which are the biggest SVGs on every card and paint nothing off-canvas) or glyph-sized furniture. `captureChartSvgs` returns every rendered chart node's SVG with the node's display name, narrowed to the report-referenced set when given.

**The export SVG seam.** A figure whose drawing is not one `<svg>` (the Gantt draws an HTML tree grid beside one banded SVG per row) registers its own serializer with `registerChartSvgProvider`, keyed by the host node it draws in. The disposer it returns removes only that provider, so a later mount that replaced it wins and an unmount can't delete the winner. The on-canvas Display registers one; the short-lived popup does not. The webpage export and the Write-to-Obsidian image both ask the provider first (`nodeChartSvgProvided`, null when none is registered or it declined) for a whole-chart SVG string (`ganttSvg`), and fall back to the largest `<svg>` only when there is none.

