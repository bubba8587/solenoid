---
aliases: ["Canvas interactions and history"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[B3]] sameNodeEverywhere, [[A1]] visualGraphCalculator, [[C52]] visibleSelection, [[C118]] formatTravelsWithValue -->

# Spec: Canvas interactions and history

Serves [[B3]] sameNodeEverywhere, [[A1]] visualGraphCalculator, [[C52]] visibleSelection, and [[C118]] formatTravelsWithValue. This companion to [[react-flow-surface-contract]] defines canvas selection, context menus, keyboard shortcuts, deletion, copy and paste, Format Controller docking, isolate mode, and undo history.

The React Flow rendering surface, View seam, sub-flows, cables, sockets, overlays, and drag performance live in [[react-flow-surface-contract]].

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
- **Node menu:** Right-clicking performs no selection surgery: the menu acts on the selection if the clicked node is selected, or on the clicked node alone otherwise. It offers Copy list, table, frame or cube when the click is on such an object ([[#Copy an object]]); Pin or Unpin for anything but a Conduit or Format Controller ([[pinned-cards#A pin]]); Link with Standoff when exactly two linkable nodes are selected (including the clicked node) and not already linked (excluding Conduits, FCs, group members, and docked nodes; [[standoffs]]); Flip for opted-in flippable nodes; and Lock position for groups.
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
8. **Locked canvas:** A locked canvas is view-only. Edit keys stand down—Delete, nudge, paste, Tidy, Cleanup, group create, Wrap as Composite (`Ctrl+Shift+G`), Autofit, expand/collapse, `[` and `]` rotation, undo, and redo. Because the menu bar, command palette, and touch controls dispatch these actions through `fireMenuKey`, menu Tidy and Cleanup stand down through this same gate. The Add menu refuses to open from every entry point (`A`, the menu bar and toolbar `+` via `addMenuRequest`, and pane right-click). Context menus (`canvasContextMenu.ts`) match this boundary: sockets open no menu (Attach Format Controller adds a node), cables open no menu (Insert Conduit and Delete both edit, and targeting would select the cable), and the node menu drops Unpack composite, Link with Standoff, Flip sockets, and Lock position while keeping Inspector, Edit contents, Isolate, Where used, Copy of an object, Pin, and Add comment. View keys (command palette, isolate, chrome toggle, Tab, pinning, the switcher, walking the cables, `F9`) remain active.

**Bare keys** (outside text fields, without modifiers):

- **Delete / Backspace:** Pressing Delete or Backspace deletes a selected drawn cable or standoff directly because neither lives in RF's selection and RF never fires `onBeforeDelete` for them.
- **Enter:** Pressing Enter opens the command palette unless the Add menu is open; the field gate ensures committing an inline input never triggers the palette.
- **Escape:** Pressing Escape exits isolate mode when active.
- **Arrows:** Pressing arrow keys nudges the selection by `DOT_SPACING`, or four times `DOT_SPACING` with Shift (handled before the Shift branch). Each affected node moves once, expanding the move set to whole standoff clusters so re-settling never pulls a nudged endpoint halfway back; docked FCs ride with their hosts, standoffs settle, and an autosave schedules. With nothing selected, arrow keys do nothing. Because nudging is asynchronous, the handler decides `preventDefault` from a synchronous selection check.
- **Tab / Shift+Tab:** Pressing Tab or Shift+Tab toggles all chrome anywhere on the main screen, including from focused toolbar buttons or cards, preventing Tab from walking canvas controls (`tabTogglesChrome` in `chromeToggle.ts`). Text fields keep Tab (committing and moving focus), as do popups, menus, dialogs (matching their ARIA roles, `sol-popup`, `sol-mpanel`, open menubar menus, or the Add menu), and anything outside `.solenoid-app`.
- **`[` and `]`:** These shortcuts match by produced character (`e.key`, because physical keys vary across keyboard layouts and the Shortcuts reference displays the character) and rotate the selection one step. A selected standoff rotates its axis by 45° exclusively (since standoff selection is exclusive with node selection); otherwise every selected Conduit and Angle Dial rotates. The event is consumed only when something rotated.
- **Letters** (matched by physical key `e.code`): `I` and `O` walk the cables ([[#Walking the cables]]), `P` pins or unpins the selection and `Q` opens the pinned cards ([[pinned-cards]]; `Q` works under a Dashboard too), `S` toggles isolate when `ISOLATE_ON` is enabled (currently off, so `S` passes through), `A` opens the Add menu at the cursor, `G` groups the selection, `T` runs Tidy, `C` runs Cleanup, `E` expands or collapses groups, `F` autofits groups, and `N` toggles the Navigator. `E` and `F` target selected groups plus the parent group of any selected member, or every group when nothing is selected.

**With Ctrl or Cmd:**

- `/` (matched by `e.key`, since punctuation moves on non-US layouts) toggles the Function Reference, and Comma opens Settings.
- `S` saves (`Shift+S` forces the dialog), `O` opens, and `Shift+L` reloads the current document without clashing with browser reload shortcuts. All three work even inside focused fields, calling `preventDefault` to suppress the browser's save and open dialogs. Every shortcut below is skipped inside focused fields.
- `Shift+G` wraps the selection as a Composite, `A` selects all visible nodes, `C` copies, and `V` pastes at the cursor (disabled while isolating or locked).
- `Z` undoes; `Shift+Z` and `Y` redo.

Tests: `modalGuard.test.ts` checks that closed overlays and surfaces return `false`, active DOM modals/pop-ups or open dialog-less surfaces return `true`, and the capture-time result stays pinned on the event.

## Walking the cables

- **Code:** `cableWalk.ts`, `CableWalkPill.tsx`.

With one card selected, `I` selects the first card feeding it, and each further press the next; `O` does the same through the cards it feeds, and Shift goes back through them. The card the walk began on stays home, so every press is another of its cables. Enter makes the card you are on the new home, and Escape returns to home and the view the walk began with. Any other key, or a press on the canvas, ends the walk where it stands.

- **Order:** The home card's sockets as they stand, and the cards on one socket from top to bottom. A card reached by several cables is one stop. A group walks the cables that cross its edge.
- **Through the wiring:** A Conduit and a docked Format Controller are passed through to the card beyond; ghost cables are ignored. A card inside a collapsed group selects the group.
- **What it shows:** The cables to the card light up. The view moves only when home and the card aren't both in it already, and shows the card alone when both would be under 45% zoom.
- **The pill** at the bottom says only what the canvas doesn't: home's socket and the count, and home's name when home is out of view.

Tests: `cableWalk.test.ts` checks socket order, a card on two sockets, passing through a Conduit and a docked Format Controller, and a group's edge.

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

## Copy an object

- **Code:** `objectCopy.ts`, `shownObject.ts`, and `copyCards` in `copyPaste.ts`.

A list, table, Frame or Cube a card shows can be copied free of that card, from the node menu when the click is on the object or the cells drawn beside it. The copy is the same value on the Input card of its kind, with nothing wired to it. No setting of the source card comes along.

- **Two clipboards, one copy:** The Input card goes on the canvas clipboard, so `Ctrl+V` on the canvas pastes it. Text goes on the system clipboard, so `Ctrl+V` anywhere else pastes that: a line per item for a list, tab-separated cells for a table or Frame (a Frame's names on top, and the formula guard of [[engineering#Untrusted content]]), and the Cube Input source for a Cube.
- **The value, never its drawing:** `objectRef` (`shownObject.ts`, light enough for the Obsidian plugin's displays) ties the drawn element to the raw value, so a displayed format or a shortened preview never becomes the data. A lazy Frame is read whole first.
- **Kept:** Types, names, blanks between items, dates to the second, units, and what a Cube's cells nest. A computed column copies as its values. A list's unit comes on a Format Controller docked to the new List Input, because a List Input holds plain numbers.
- **Refused with a notice, both clipboards untouched:** A list whose items carry different units, complex or infinite numbers, a unit the Input card can't name, a unit inside a Cube, a sketch's sample of a larger Frame, and more than 200,000 cells. Blanks at the end of a list or table, which an Input card drops, are announced rather than refused, and so are errors in its cells, which an Input card reads as text or NaN.

Tests: `objectCopy.test.ts` builds each kind, runs the new card, and compares its answer with the original.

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

- **Feature gate (`ISOLATE_ON`):** Isolate, Isolate chain, and Where used are currently disabled via `ISOLATE_ON = false` in `isolateStore.ts`. While disabled, every entry point in `isolate.ts` returns `false`, the `S` shortcut passes through, and the node menu, command palette, and shortcuts list omit isolate items. All rendering and boundary code remains in place behind that single flag so enabling it restores every entry point; isolate tests run only while the flag is enabled.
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
- **A graph from outside:** `flowHistory.take(graph)` puts a changed file's graph on the canvas as one new step, through the same delta, so undo takes it back and the earlier steps and the camera stay ([[workspace-tree#A file changed outside the app]]). Settings a hand-written card leaves out are filled in first and the file's save time dropped (`withDefaults`), since the delta compares cards as a save spells them. When the graph can't load, the step is dropped.
- **Baseline:** `reset()` binds to the `setClearHistory` slot so `loadGraph`'s end-of-load clear seeds the document's baseline labeled `"Opened"`. Restores skip `reset()` so undoing never clears the stack.
- **Labels and Session History:** `describeGraphDelta` (`flowHistoryDigest.ts`) generates each entry's label by diffing against the prior entry and joining parts with `"; "` in significance order: Added, Removed, Connected, Disconnected (a single cable formats as `"A → B"`), Renamed, and Edited (naming a single node or counting multiples). Because cards re-stamp measured `init.width` and `init.height` after every restore, dimension-only changes record nothing (`sameIgnoringDims`); group dimensions are user-authored, so a group grip resize or Autofit records an entry with the `"Edited document"` fallback. Moves appear only when nothing else changed (since moves accompany group tows and Expand Pushes). Remaining changes fall back to `"Changed standoffs"`, `"Drew a cable"`, `"Removed a drawn cable"`, `"Edited a drawn cable"`, or `"Edited document"`. `records()` returns applied transitions oldest-first for Session History, omitting the `"Opened"` baseline until eviction trims the baseline itself.

Each composite drill-in maintains its own independent per-composite history ([[composite-drill-in-mount-lifecycle]]).

Tests:

- `flow/flowHistory.test.ts` checks undoing within the coalesce window (preserving the pending edit and stepping back one entry), redoing within it (recording the edit and dropping the redo tail), byte-budget retention of the prior entry and listing all surviving entries after baseline eviction, restoring exact off-grid camera zooms, and sharing unchanged node JSON strings so a 4 MB table does not evict history.
- `flow/flowHistoryDigest.test.ts` checks the generated label for each change category.
- `graphDeltaChain.test.ts` runs six seeded live edits on every shipped example (delete, move, relabel, fold, rename, pin/comment, edit/copy, cut/rewire cable), undoes each step, and redoes each step, asserting that delta restores match captured saves and outputs (`STEPS=25 SALT=n` for stress runs).
- `groupMembersDelete.test.ts` checks that deleting a member removes it from its group and saved document.
- `graphDelta.test.ts` checks diff sorting; verifies delta undo/redo matches full-load saves and outputs across every shipped example; verifies in-place patching of typed values versus rebuilding on operator changes or dropped fields; verifies surgical resets and renders on input edits, deletions, Wrap as Composite, and Unpack; and verifies Manual-mode undo recomputation.
