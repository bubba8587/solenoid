---
aliases: ["Standoffs"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[A1]] visualGraphCalculator -->

# Spec: Standoffs

Serves [[A1]] visualGraphCalculator; layer stacking is defined in [[react-flow-surface-contract#Stacking]]. This spec defines standoff constraints between canvas items, how the solver maintains them across drags and layout passes, and how they render and behave in seed graphs.

A standoff is a user-declared spacing constraint between two canvas items requiring them to stay within a minimum and maximum distance along a chosen direction. Visually, a standoff renders as a pale, thick bar connecting the two items. No layout pass may leave a standoff violated, so items joined by standoffs move together as a single cluster. Standoffs exist only on the main canvas and are unavailable inside composite drill-ins. Wrapping items as a Composite removes any standoff that would cross the composite boundary; a standoff with both ends inside the composite is preserved in the composite's snapshot (hidden) and restored upon Unpack ([[composite-nodes]]).

## What a standoff links

- **Files:** The data model (`Standoff` and `standoffStore`) is defined in `standoffs.ts`, and persisted standoffs (including `locked`) are stored in `SavedGraph.standoffs`.
- **Eligible endpoints:** A standoff links two top-level items: loose nodes or groups. Conduits, Format Controllers (whether docked or loose), and group members cannot be linked.
- **Anchors:** Each endpoint specifies one of eight anchor points on its item's bounding box: a side midpoint (`n`, `e`, `s`, `w`) or a corner (`ne`, `nw`, `se`, `sw`). The two endpoints always use opposite anchors so the bar spans cleanly between the pair.
- **Uniqueness:** Any pair of items can have at most one standoff between them.

## The constraint

The constraint axis runs from endpoint `a`'s anchor toward endpoint `b` (`ANCHOR_DIR[a.anchor]`, a unit vector along one of the eight compass directions). Distance is measured by projecting the vector between the two anchor points onto that axis. The constraint is satisfied when:

`min ≤ dot(P_b − P_a, axis) ≤ max`

where `P_a` and `P_b` are the two anchor points. Because this defines an axis band, only the distance along the axis is constrained by default.

- **Unlocked standoffs:** Cross-axis offset is unconstrained, and the bar slants visually to show any sideways slack.
- **Locked standoffs:** The solver also drives the cross-axis offset to `0`, aligning the two anchors strictly along one of the eight directions. New standoffs start locked by default and can be unlocked via the toolbar's Lock toggle.
- **Distance floor:** Both `add` and `setBand` enforce that `min` is never less than `STANDOFF_MIN` (30) and `max` is never less than `min`.
- **Direction changes:** The toolbar's angle dial sets the standoff direction by calling `setAxis`, which updates endpoint `a`'s anchor and sets endpoint `b` to the opposite anchor.

Tests:

- `standoffSolver.test.ts` verifies that a satisfied band moves nothing, that overstretched or compressed pairs return to the band, that cross-axis offset is preserved when unlocked and zeroed when locked or under `forceLock`, and that diagonal standoffs correct strictly along their 45° axis.
- `layoutInvariants.test.ts` verifies across randomized anchors, bands, and positions that solving with one pinned endpoint places the axis distance inside the band (and on the axis when locked), and that chains of standoffs satisfy every band.

## Creating one

- **File:** Creation is implemented by `linkStandoffBetween` in `canvasActions.ts`.

To create a standoff, the user selects two linkable items that are not already linked, right-clicks one of them, and chooses "Link with Standoff".

1. `anchorFromVector` selects whichever of the eight compass directions is closest by angle (0° east, y pointing down) to the vector from item `a`'s center to item `b`'s center, assigning the opposite anchor to item `b`.
2. The initial band sets `min` to `STANDOFF_MIN` (30) and `max` to the current projected distance along the axis (clamped up to 30 if smaller). Although the code requests `min(PUSH_GAP, distance)`, that value is always below `STANDOFF_MIN`, so the floor governs the initial `min`.
3. The new standoff starts locked, replaces any active node or cable selection, and settles immediately so the pair snaps into alignment.

Tests: `standoffSolver.test.ts` verifies that `anchorFromVector` maps each of the eight directions to its corresponding anchor.

## The solver runs last

- **File:** `solveStandoffs` is implemented in `standoffSolver.ts`, and the canvas registers the live settle callback via `setStandoffSettle`.

`solveStandoffs` is a pure function taking plain boxes, standoffs, a set of pinned IDs, and an optional `forceLock` flag, and returning a displacement per box.

- **Whole-pixel rounding:** Every displacement lands its box on an integer pixel coordinate so repeated settles cannot accumulate fractional drift. Because the solver stops once errors fall within `0.25`, unrounded leftovers would otherwise feed into Tidy's cluster offsets and alter block sizes on subsequent passes.
- **Iterative projection:** The solver runs up to 48 rounds, projecting every active standoff in turn and stopping early once no correction exceeds 0.25 px. Corrections propagate along chains (a pinned item tows its neighbor, which tows the next), and unsatisfiable cycles remain bounded instead of diverging.
- **Split and pinning:** Each correction splits evenly between both endpoints, unless one endpoint is pinned, in which case the unpinned endpoint absorbs the full correction. Standoffs with both endpoints pinned or with a missing box are skipped.
- **Rigid clusters (`forceLock`):** Passing `forceLock` treats every standoff as locked for that solve without modifying the saved `locked` flag. Every LayoutFx uses `forceLock` so connected standoff clusters (`standoffClusters()`) behave as rigid blocks.
- **Position-locked groups:** `withLockedGroupsPinned` ensures that position-locked groups are always included in the pinned set.
- **Scoped solves (`touching`):** A settle can limit work via `touching`, solving only clusters that contain at least one touched ID (`standoffsTouching`). Every LayoutFx scopes its `forceLock` solve to the items it moved so unrelated unlocked standoffs keep their slant.

The solver runs as the final layout constraint pass after every operation that moves items, ensuring no layout pass leaves a standoff broken:

| Pass | When and how |
|---|---|
| Live drag | Runs only when a dragged item (or a member of a dragged group) participates in a standoff, gated by `standoffStore.participants()` so unlinked drags incur zero overhead. It runs once per animation frame during the drag and once more on drop, with dragged items pinned. Live drag uses band-only mode (never `forceLock`) so unlocked slants survive dragging. Programmatic moves do not trigger it. |
| Group expand | Runs inside `runExpandPushes`. After the push heuristics, each cluster moves as a block by giving every member the cluster's largest displacement so a single push is not pulled partway back. A `forceLock` solve then runs, folding its corrections into the push records so Collapse Restore reverses them as well ([[group-expand-push]]). |
| Group collapse | Runs after pushes restore, applying a `forceLock` re-solve to touched clusters because shrinking groups shifts anchor positions. Any cluster whose solve would cause a box overlap is skipped; applied moves are recorded so re-expanding slides them back ([[group-expand-push]]). |
| Autofit | `autofitGroupWithHistory` re-solves the fitted group's cluster with `forceLock`, pinning the group. |
| Tidy | Runs a final `forceLock` settle on all clusters that contain a laid-out box. |
| Toolbar edits | Any edit to band bounds, lock state, or angle settles immediately. |

```mermaid
flowchart LR
    op["a LayoutFx: a group expand<br>or collapse, Autofit, Tidy"] --> moves["its own moves"]
    moves --> solve["a forceLock Standoff Solve of the<br>clusters it touched: each cluster<br>a rigid block"]
    solve --> ov["the No-Overlap Pass:<br>a cluster moves as one unit"]
    drag["a live drag"] --> band["a band-only solve,<br>the dragged items pinned"]
```

Every pass in the table except live drag and toolbar edits is a LayoutFx and therefore ends with the No-Overlap Pass ([[group-expand-push#LayoutFx]]). The No-Overlap Pass translates each standoff cluster as a single unit so bands never tear, while checking collisions only against each member's individual box rather than the cluster's combined bounding box.

Tests:

- `standoffSolver.test.ts` verifies even splitting between free endpoints, chain towing from a pinned root, bounded behavior on contradictory cycles, skipping standoffs with both ends pinned or missing, integer-pixel displacements, and `standoffsTouching` filtering to exactly the affected clusters.
- `groupPushRecords.test.ts` verifies that collapsing pulls a standoff partner in and expanding restores it exactly, that collapsing leaves a partner in place if solving would overlap another box, and that toggling leaves unrelated slanted standoffs unchanged.
- `groupPushCore.test.ts` verifies that the No-Overlap Pass moves a standoff cluster intact while leaving an unrelated box positioned between its members unmoved.

## Tidy and clusters

- **File:** Cluster super-node handling is implemented in `makeArrangeFn` (`tidyArrange.ts`), wired into the canvas by `FlowCanvas`.

Tidy lays out each qualifying cluster of loose items as a single super-node in ELK (the automatic layout engine behind Tidy):

1. A cluster qualifies only when every one of its members is a loose target of the current Tidy pass.
2. Tidy picks the member nearest the top-left (smallest `x + y`), preferring a non-group, as the cluster leader.
3. Tidy presents the leader to ELK via a proxy object sized to the cluster's full bounding box so ELK reserves space for the entire block without resizing the real node.
4. Edges attached to other cluster members are remapped onto the leader as node-level edges, matching how edges to groups are handled.
5. After ELK finishes, Tidy places every cluster member at its saved offset relative to the leader's new position.

When no clusters qualify, this path is skipped completely and graphs without standoffs tidy identically to before. Any cluster that does not qualify (for example, one reaching inside a group) is resolved by the final `forceLock` settle instead.

## Drawing and selection

- **Files:** Rendering and styles live in `StandoffLayer.tsx` and `StandoffLayer.css`.

`StandoffLayer` renders standoff bars inside an SVG mounted in React Flow's viewport portal via `ViewportLayer` ([[react-flow-surface-contract#World-coordinate overlays]]), so bars move automatically with the camera. Only the main canvas mounts it (through the host's `standoffs` hook). The layer redraws on standoff or collapse changes, and each bar redraws whenever React Flow reports a position or size update for either endpoint (`endsKey`, a selector over React Flow's node lookup). Because the controlled flow replaces the `nodes` array only when cards move or remeasure, the selector reuses its cached key during pure camera pans and zooms ([[engineering#Performance]]).

- **Bar geometry:** Each standoff renders as a 9 px line connecting the two live anchor points with a small cap circle at each end, backed by an invisible 18 px hit line.
- **Stacking:** Per [[react-flow-surface-contract#Stacking]], standoff bars stack at z-index `-3`, beneath groups (`-2`), Conduits (`-1`), and regular nodes (`0`). `nodeZIndex` in `flowModel.ts` assigns node z-indices while `StandoffLayer.css` sets `z-index: -3` on the standoff SVG. Because both share the viewport's stacking context, dragging a card over a bar visually covers the bar even though the viewport portal follows the node layer in DOM order.
- **Selection:** Clicking a bar selects it and clears any active node or cable selection; clicking a selected bar deselects it. Standoff selection is always mutually exclusive with node and cable selection. Each bar stops `pointerdown` and `mousedown` events so pressing a bar never initiates a canvas pan or lasso.
- **Toolbar and deletion:** Selecting a standoff displays a docked toolbar containing `min` and `max` band inputs (committed on Enter or blur via `useDraftCommit`), the 45° Lock toggle, the angle dial, and a delete button. Pressing the Delete key also deletes the selected standoff. Deleting either endpoint node automatically removes its standoffs via `registerNodeForget`, and a full graph rebuild clears all standoffs via `registerNodeForgetAll`.

Tests: `drawnCablePath.test.ts` verifies that finishing a drawn cable selects it exclusively and clears any active standoff selection.

## Known gaps

- Dragging a linked item into a group keeps its standoff intact, which allows a group member to remain an endpoint. When an endpoint is hidden inside a collapsed group, its standoff becomes dormant: the bar is hidden, and every solver and cluster lookup reads `liveStandoffs`, which omits dormant standoffs.
- A cluster whose members are not all loose targets in a Tidy pass bypasses the ELK super-node path and falls back to the final `forceLock` settle.
- Standoff edits do not currently record their own undo history entries.
- Tidy and Cleanup edge cases involving heavy overlap among standoff clusters are not yet exhaustively tested.

Tests:

- `standoffSolver.test.ts` verifies that a standoff with an endpoint hidden inside a collapsed group is excluded from `liveStandoffs` so the solver does not pull the visible endpoint toward the hidden one.
- `selectionOps.test.ts` verifies that moving a linked item does not pull a partner hidden inside a collapsed group.

## In seeds

Seed graphs use groups freely and standoffs sparingly:

- A seed standoff only anchors an unwired explanatory Note to the item it explains.
- A Note wired through its frontmatter exports does not receive a standoff.
- A data node never uses a standoff to connect to its consumer; instead, an exhibit and its Note share a group (Notes are valid group members).

After editing seed graphs, running `scripts/tune-seeds.mjs` re-bakes their layout. The script expands every group for the duration of the Tidy pass and re-collapses collapsed groups afterward; otherwise, tidying collapsed groups packs their small collapsed cards tightly and traps hidden members underneath neighboring boxes, which `seeds.test.ts` rejects. `decision-matrix.json` and `table-verbs.json` serve as the reference seed exemplars.

Tests: `seeds.test.ts` verifies that every seed standoff references nodes present in the seed, that every group box contains exactly its members' centers, and that no non-member card's center falls inside an expanded group's box.
