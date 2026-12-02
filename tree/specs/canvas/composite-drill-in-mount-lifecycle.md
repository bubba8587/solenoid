---
aliases: ["Composite drill-in mount lifecycle"]
tags: [spec, canvas]
---
<!-- [[C77]] compositeIsSubgraph -->

# Spec: Composite drill-in mount lifecycle

Serves [[C77]] compositeIsSubgraph. This spec defines the mount and unmount lifecycle when opening ("drilling into") a composite node's `internalEditor` inside `FlowCompositeOverlay`—which renders the same `FlowSurface` as the main canvas—along with what persists across close/reopen cycles and how app chrome follows the active graph.

- **Files:** Overlay mounting is implemented in `FlowCompositeOverlay.tsx`, drill-stack caching in `flow/drillStack.ts`, navigation state in `compositeEditorStore.ts`, port reconciliation in `compositeLogic.ts`, and canvas substitution in `activeGraph.ts`.

## What lasts and what doesn't

The drill-in separates state into two deliberate lifetimes:

- **Persistent drill stack:** `DrillStack` holds the level's flow view, topology pipe, and snapshot history. `getDrillStack` constructs it once per composite instance (with `recordNow` and `scheduleRecord`) and caches it on the node as `__flowDrill`. Caching preserves the composite's undo history across close and reopen cycles and ensures the topology pipe attaches to the long-lived `internalEditor` only once.
- **Transient React tree:** Closing a drill-in unmounts the entire React surface so every inner card component's effects and timers stop cleanly, leaving no background React roots running. Any card that must continue updating while closed keeps that logic out of its React component—for example, a Connection node runs auto-refresh from its store and `data()` ([[live-connections]]).
- **Inactive closed pipes:** The stack's `open` flag turns true on mount and false on unmount, causing `isRebuilding()` to return true while closed. As a result, the topology pipe, cable-settle pipe, and group-absorb pipe perform no work for closed levels, and unmount resets the stack's handlers to idle so a stale flow view cannot drive unmounted React state.
- **Closed-composite parity:** A closed composite behaves identically to one that was never opened. Its own internal pipe still settles cable types ([[composite-nodes]]), and removing a node from a closed composite's editor counts as a relocation (such as Unpack) that preserves the node's store entries.
- **Tests:**
  - `drillStackGate.test.ts` verifies that inner edits sync and record only while open, reopening records edits made while closed, removals while closed preserve stores whereas removals while open forget them, and unpacking after close keeps unpacked cards' stores without waking the closed stack.
  - `liveCardUnmounted.test.ts` verifies that a live card inside a composite continues refreshing on cadence via `data()` and stops when deleted.

```mermaid
stateDiagram-v2
    direction LR
    Closed: closed (no React tree, its pipes stand down)
    Open: open (the level is the active graph)
    [*] --> Closed: the drill stack is made once per composite, history kept
    Closed --> Open: mount: hydrate, place, sync, take the chrome slots
    Open --> Closed: leave: reconcile ports, save positions, recompute
```

## The topology pipe

The cached topology pipe watches `internalEditor` for `nodecreated`, `noderemoved`, `connectioncreated`, and `connectionremoved` events (`noderemoved` also runs per-node store cleanup; see [[#Bulk edits inside a level]]). Each burst of events schedules one microtask sync with four steps:

1. If the level is closed, the sync aborts immediately. If the stack is rebuilding (`s.rebuilding`, the drill-in counterpart to `isGraphRebuilding`), the sync retries on a 0ms timer until rebuilding finishes.
2. The sync updates the React Flow node set via `syncTopology`.
3. The sync triggers recomputation targeting the breadcrumb root (`stack[0]`, the ancestor residing in the main editor).
4. The sync schedules both an autosave and an undo snapshot.

- **Cable-change settlement:** Cable edits also flow through the surface's cable-change pipe, which the drill stack enables with an empty `afterCableChange` callback. Format Controller and wildcard types, unit-mismatch rescans, and collapse state settle per cable, while the topology pipe performs the single batched recompute ([[react-flow-surface-contract]]). Both pipes pause while `s.rebuilding` is active.

## Opening a level

On mount, `FlowDrillInner` initializes the drill-in surface in six steps:

1. It raises the rebuild gate (`s.rebuilding = true`) and hydrates the composite's internal graph, docking its Format Controllers and settling wildcard and FC types ([[composite-nodes]]; undo restores re-hydrate the same way so restored graphs come back settled).
2. It restores each internal node's saved coordinates from `comp.internalPositions`, placing any unpositioned node onto a four-column fallback grid spaced 260 × 160 apart.
3. It clears the rebuild gate and runs a single `syncTopology`.
4. It registers the level as the active graph (`setActiveGraph({ editor, view, scope })`) so chrome targets this subgraph and bulk edits run under its edit scope.
5. It rebinds the four chrome command slots to this level: selection, Tidy and Cleanup, the touch delete button, and docked-FC repositioning ([[react-flow-surface-contract]]).
6. It captures an undo snapshot (deduplicated if identical to the latest entry), recording any changes made while the level was closed—such as port reconciliation when leaving a deeper level—that no pipe observed.

- **Unmount cleanup:** Unmounting restores the four chrome command slots, exits isolate mode, clears the active graph (`setActiveGraph(null)`), copies current node positions back into `comp.internalPositions`, and re-applies the main canvas's semantic zoom.
- **Deferred viewport framing:** Framing immediately on mount would measure unmeasured nodes and misplace the camera. Instead, the drill-in configures `fitViewOnInit` so `FlowSurface` waits for React Flow's `useNodesInitialized()`, fits the bounds of all internal nodes once, and floors the resulting zoom to a snap step.

## Leaving a level

Leaving one or more levels—via the breadcrumb or via Escape (which steps up one level)—runs `leaveLevels(i)`, then `compositeEditorStore.backTo(i)`, and finally `settleAfterLeave`.

- **Reconciling exited levels:** `leaveLevels` first flushes the open level's pending undo record and saves its node positions. Then, iterating from the deepest exited level upward (a breadcrumb click two levels up exits two levels), it calls `reconcileLeftPorts` (`compositeLogic.ts`) against each level's parent editor: any composite port whose internal marker node was deleted is removed along with its parent cables, and remaining port labels resync. Whenever parent cables are removed, a warning notice per level reports how many cables and ports were dropped. Drilling deeper exits no levels, so any intermediate level bypassed on the way down is reconciled when a later jump leaves it.
- **Main-graph settlement:** `settleAfterLeave` re-renders the composite card on the main canvas (when returning to the main editor), triggers recomputation from `stack[0]`, and schedules an autosave.
- **Tests:** `compositeLeaveLevels.test.ts` verifies that `reconcileLeftPorts` removes ports whose internal markers were deleted along with their parent cables while preserving intact ports.

## Undo inside a composite

Each composite maintains its own snapshot undo stack on its `DrillStack`, allowing undo history to persist across close and reopen cycles.

- **Snapshot policy:** Each undo record stores `comp.snapshotInternal()` as JSON after flushing current node positions into the composite. Records merge within 400ms, skip duplicates matching the current entry, and cap at 50 entries.
- **Restoring snapshots:** Undo and redo call `comp.restoreInternal()`, tearing down the internal graph and re-hydrating it under the rebuild gate. Only one restore executes at a time, and the compute pass triggered by restoration records no new snapshot because the state matches.
- **Detecting component-level edits:** Because the topology pipe observes only structural graph events, in-card edits (such as changing an op) are detected via `compositePassStore`: whenever `comp.runSeq` advances, every internal card re-renders and an undo record is scheduled. The `runSeq` counter tracks this composite's own `data()` executions—which always increment on internal changes—whereas `compositePassStore` ticks on every `processGraph` call globally and cannot serve as a per-composite signal alone.
- **Move tracking:** Node moves also record undo entries through the `afterMove` and `afterProgrammaticMove` hooks.

## Deleting inside a level

The drill-in delegates deletion to the main canvas's `deleteSelection` command configured with its own `DeleteScope` ([[react-flow-surface-contract]]). This guarantees identical behavior for splicing ghost cables and Conduit ghosts, unsplicing docked Format Controllers, and deleting a host's docked FCs together with the host.

## Bulk edits inside a level

Delete, paste, Wrap as Composite, and Unpack all execute inside the level's `EditScope` (`s.scope`):

- **Scoped gating and settlement:** `begin` raises `s.rebuilding` to pause topology sync, cable settlement, and group absorption; `settle` runs `settleCableChange` once over `internalEditor`; and the queued topology sync updates React Flow and recomputes from `stack[0]`. None of these operations activates the main canvas's rebuild gate or runs `bulkSettle`, avoiding unnecessary full main-graph recomputes. Boundary markers are never deleted or copied because they define the composite's ports, and main-canvas drawn cables and standoffs are never touched.
- **Per-node cleanup vs. relocations:** The topology pipe invokes `settleNodeRemoved` (`canvasActions.ts`), matching the main canvas ([[stores#The rules]]). Outside the rebuild gate, `noderemoved` clears the node's stores, rebuilds group membership, resyncs collapse state, and restores deleted group pushes. Inside the gate, `settleNodeRemoved` is skipped because gated removals may be relocations (Wrap as Composite and Unpack transfer node instances between editors with their IDs intact, so docks, names, and collapse state must survive). Instead, each gated operation forgets only truly deleted IDs: Delete forgets removed IDs, Unpack forgets the unpacked composite, and `restoreInternal` forgets all replaced IDs at every depth (re-hydrating under fresh IDs from the snapshot). Permanently deleting a composite forgets its nested inner cards at every depth.
- **Tests:**
  - `relocationKeepsStores.test.ts` verifies that Wrap as Composite inside a drill-in preserves wrapped nodes' docks, names, and collapse state, Unpack forgets only the composite, real composite deletion forgets nested inner cards at every depth, and ungated removals still forget stores.
  - `copyPasteSnapshot.test.ts` verifies that pasting inside a drill-in gates and settles through the drill-in's own scope rather than the main canvas's scope.

## Document switches

`rebuildGraph` in `persistence.ts` calls `compositeEditorStore.close()` during bulk graph resets alongside `reportStore.close()` and `presentationStore.stop()`. Closing the drill-in prevents an open overlay from displaying a composite node belonging to a discarded document.

## Shared behavior comes from shared modules

Every interaction shared between the drill-in and the main canvas imports from the same module rather than duplicating code: `installFlowPinch`, `installTouchCardPan`, `installWheelZoom`, `FlowCableEdge`, `SolNodeAdapter`, `minimapFillForNode`, and the Tidy factories `makeArrangeFn` and `makeCleanupFn` ([[pointer-gestures]]). Using `makeArrangeFn` ensures groups move with their members instead of detaching them under raw ELK, and Tidy refits the drill-in viewport afterward unless scoped to a single group via the group header's Tidy button.

## The breadcrumb

`compositeEditorStore.ts` (`compositeEditorStore`) stores the drill-in stack as an array of composite node instances rather than IDs, because nested composites are not registered in the main editor and cannot be resolved by ID alone. The stack provides two core lookups:

1. **Recompute root:** Recomputation always targets `stack[0]`, the outermost composite residing in the main editor, propagating deeply nested edits outward accurately.
2. **Parent editor:** Each level's parent editor is the internal editor of `stack[i-1]` (or the main editor at level 0), which serves as the reconciliation target when that level closes.

## Drill-in chrome

- **Opaque canvas swap:** The drill-in backdrop covers the exact region of the main canvas—above the main canvas and below the app chrome (Header, status bar, menus, and Navigator)—with an opaque fill so drilling in replaces only the canvas surface while the surrounding app frame stays unchanged.
- **Breadcrumb and port strip (desktop):** The sole drill-in-specific chrome is a floating top-left strip below the Header and clear of the top-right menu, styled with a sunken fill and accent-tinted border as a state cue. It contains the breadcrumb (quiet text buttons per level, with the current level emphasized and inert) and port-promotion buttons. Deep paths wrap onto additional lines rather than clipping (wrapping past 460px on desktop and at strip width on phones), keeping each separator attached to its following crumb and truncating long individual crumbs at their cap. Standard actions (undo, delete, add, zoom) use the shared toolbar and keyboard bound to the active graph.
- **Run-mode panel:** The run-mode panel appears directly below the breadcrumb strip so the top-right corner remains clear for the Zoom pill and Problems/Alerts HUDs. It mirrors the outer composite card's controls, keeping its header visible with the current run mode while its body collapses.
- **Minimap, Navigator, and GPU occlusion:** While drilled in (`html.sol-drilled-in`), the main minimap hides in favor of the drill-in minimap, and the covered main canvas sets `visibility: hidden` to stop painting ([[html-in-canvas#The GPU texture budget]]). The Navigator stays open showing the active drill-in level and backs out via `compositeEditorStore.drillTo` (registered by the mounted drill-in so exited levels reconcile cleanly, [[outline-panel#Composites]]). On desktop, the strip and run controls offset right of the Navigator's open panel or collapsed pill (`--nav-pill-w`).
- **Mobile layout:** On phones, the strip docks flush in the top-left corner below the top bar's accent line (displaying only bottom and right borders) and stops before the right-anchored Fit and Lock pill. Port buttons relocate to the bottom bar as I and O on a tab beside the ➕ button (`MobileControls.tsx`), wired to the drill-in adder via `compositeEditorStore.registerAddPort`. The run panel folds into the strip's second row below a hairline at breadcrumb header height, starting collapsed and expanding inline. The drill-in minimap is disabled on mobile.

## The canvas-substitution seam

`activeGraph.ts` provides the shared substitution interface for any overlay surface that temporarily takes over the canvas (the composite drill-in today, and potential future focus or scratch surfaces).

- **Activation and edit scope:** On mount, the surface calls `setActiveGraph({ editor, view, scope })`, and on unmount it calls `setActiveGraph(null)`. `editScopeFor(editor)` returns the override's scope when editing the override's editor and the main canvas scope otherwise. `subscribeActiveGraph` notifies listeners on every change.
- **Active vs. persistent accessors:** App chrome calls `getActiveEditor` and `getActiveView` (and per-node code calls `getOwningEditor` and `getOwningView`) rather than `getEditor`, so shortcuts, copy/paste, context menus, Command Palette, Tidy, selection, zoom, fit, lock, and minimap automatically follow the active surface. `getEditor()` and `getView()` stay permanently bound to the main graph because persistence reads them; redirecting them would autosave a composite subgraph over the main document ([[save-format#Saving binds the main graph]]).
- **Per-node resolution:** `getOwningEditor(id)` resolves a node's owning editor in five tiers:
  1. The active override editor.
  2. The main editor.
  3. Any auxiliary canvas registered via `registerOwnedGraph` (locked non-target graphs such as landing-page scenes, stored as a set because multiple can be mounted simultaneously).
  4. Internal editors of closed composites at any depth (including inside owned graphs), allowing background operations like `data()`-time pruning to find their graph.
  5. Fallback to the main editor.
- **Per-node view resolution:** `getOwningView` mirrors steps 1–3 and returns null if none match, because no surface renders nodes inside closed composites and returning the main view would pan, move, or measure an ID it does not contain. A main-graph node re-rendering behind an open drill-in therefore reaches the main view instead of the drill-in view, and callers that still settle model state pass null safely (`reconcileFcTypes` skips re-rendering when view is null).
- **Single-slot override:** `_override` stores only the current active surface rather than a stack because drilling deeper unmounts the current level (clearing `_override`) before mounting the deeper level (setting `_override`), while `compositeEditorStore` tracks the full breadcrumb path. `_override` needs a push/pop stack only if a future feature requires two live action surfaces simultaneously.
- **Tests:**
  - `activeGraph.test.ts` verifies main-graph routing when closed, subgraph routing when drilled in, `getEditor` staying bound to main, `getOwningEditor` and `getOwningView` across closed composites and owned canvases, scoped bulk edits, cleanup on close, and main-graph retyping behind an open drill-in.
  - `isolateActive.test.ts` verifies that isolate targets the main selection when closed and the subgraph selection while drilled in.
  - `documentSource.test.ts` verifies that document chips resolve Reports and Notes inside a drill-in as well as on the main canvas.
