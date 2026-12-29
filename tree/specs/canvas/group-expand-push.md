---
aliases: ["Group Expand Push"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[A1]] visualGraphCalculator, [[C52]] visibleSelection -->

# Spec: Group Expand Push

Serves [[A1]] visualGraphCalculator. This spec defines how expanding a collapsed group pushes neighboring cards aside and restores them on collapse, how LayoutFx passes enforce the canvas no-overlap rule, how groups map onto React Flow sub-flows, and how group membership changes.

A collapsed group renders as a compact card. Expanding it back to full size would otherwise cover nearby cards, so the expansion pushes neighboring items just far enough aside, records each displacement in memory, and returns them to their previous positions when the group collapses again. Any neighbor moved manually by the user after the push remains where the user placed it.

## The world the push works on

- **Files:** The pure layout core (`computeExpandPush` and `separateAll`) is implemented in `groupPushCore.ts` over plain bounding boxes with no editor or DOM dependency. `groupPush.ts` builds the box snapshot from the live graph and applies the resulting displacements.
- **Movable boxes:** Movable entities are every group plus every loose node (any node that is neither a group member nor a docked Format Controller).
- **Loose node boxes:** Because a docked Format Controller (FC) has no independent box, a loose node's box extends over its docked FCs by FC width plus 8 px—rightward for an output-docked FC and leftward for an input-docked FC.
- **Expanded group boxes:** An expanded group uses its stored dimensions, which match its rendered size immediately (whereas React Flow's measured size lags a resize by one frame).
  - The group box expands further to cover any FC docked to a member that protrudes past the group edge (such as an input FC on a member near the left padding), because that FC moves with the member.
  - When such a group expands, its collapsed card reference widens to the same top-left corner so the right and bottom seams stay aligned with the card's original edges.
- **Collapsed group boxes:** A collapsed group uses its compact card size, because its members and their FCs are hidden.
- **Coupled movement:** Moving a group moves all of its members and every FC docked to those members; moving a loose node moves every FC docked to it.
- **Shared box state:** Every pass reads and mutates the same in-memory box map, and the cumulative displacements apply once at the end, because `view.moveNode` is asynchronous and DOM positions would be stale between passes.
- **Setting gate:** The expand push runs only when the `groupPush` setting ("Auto-arrange groups on expand") is enabled. Currently, disabling `groupPush` also skips the No-Overlap Pass on expand, which violates the LayoutFx no-overlap invariant ([[#LayoutFx]]); running the No-Overlap Pass even when the setting is off is tracked in `docs/queue/app.md` § Canvas and chrome.

Tests: `pushWorldDockedFc.test.ts` verifies that a neighbor underneath a host's docked FC on either side is separated, and that a neighbor underneath a member's protruding FC on an open group is also separated.

## The push, per expanding group

When multiple groups expand together, they process in ascending `x + y` order (top-left first), with each group operating against the box positions produced by earlier groups in the batch.

For each expanding group, the expanded box starts at the group's top-left corner at full size, and the collapsed card occupies that same corner at card size. The card's right and bottom edges act as the seams from which the expansion grows.

- **Satellites:** A loose node wired to any member of the expanding group is classified as a satellite based on its cable counts:
  - Counting cables entering the group's members (upstream) versus leaving them (downstream) determines the satellite's side: strictly more upstream cables make it a feeder, and strictly more downstream cables make it a consumer.
  - A node with equal upstream and downstream cable counts has no dominant side and is not treated as a satellite.
  - A satellite's target height is the mean vertical center of the members it connects to in world coordinates, adjusted by any displacement the group has already accumulated in the current batch (since member coordinates update only when the batch applies).
- **Anchors:** Every non-satellite loose box computes anchor points from the centers of the push entities its cables connect to:
  - Each cable endpoint resolves to a push entity by mapping group members to their group and docked FCs to their host node.
  - Satellites and groups receive no anchors, ensuring groups clear purely by geometry rather than moving toward connected items and piling interconnected groups onto one spot during batch expansion.
- **Exempt boxes:** Two kinds of boxes are never moved by the per-group push steps:
  - Position-locked groups ([[auto-arrange-tidy#Position-locked groups]]).
  - Boxes that already overlapped the collapsed card before expansion (placed there deliberately by the user).
- **Baseline pairs:** Pairs of boxes that already overlap each other before the push are recorded as baseline pairs. The cascade step never separates baseline pairs—both boxes may still clear the expanding group and their offset may shrink, but neither moves farther than a single clearing distance—leaving full separation to the final No-Overlap Pass.

```mermaid
flowchart TD
    g["a group expands"] --> rails["1. rails: wired loose nodes it would<br>touch go beside it, feeders left,<br>consumers right"]
    rails --> clear["2. clear: each other covered box<br>steps out past the nearest edge<br>(toward its cables when it has some)"]
    clear --> resid["3. residual: anything still overlapping<br>moves right or down"]
    resid --> casc["4. cascade: a moved box pushes what it<br>lands on, keeping the original order"]
    casc --> next["the next expanding group (top-left first),<br>then: standoff clusters as blocks,<br>a Standoff Solve, the No-Overlap Pass"]
```

The four push steps execute in order:

1. **Rails:** Each satellite touched by the expanded box moves onto its dataflow side.
   - Feeders move left of the expanded box and consumers move right of it, separated by `PUSH_GAP` (28 px) and vertically centered on their target height (clamped within the expanded box's vertical span).
   - A consumer already positioned to the right of the group that would clear rightward is deferred to step 2 so it clears cleanly without changing rows.
   - Multiple satellites on the same side stack downward in ascending y order separated by `RAIL_STACK_GAP` (12 px).
   - Satellites not touched by the expanded box remain in place.
2. **Clear:** Every remaining box overlapped by the expanded box moves past an edge plus `PUSH_GAP`; untouched boxes remain in place when the group expands into free space.
   - A box with anchors evaluates all four directions (right, down, left, up) and chooses the direction minimizing the mean distance from its new center to its anchors plus `0.5` times the move distance, allowing a node wired to the left to move left out of the way.
   - A box without anchors moves right if its center is past the right seam and it overlaps vertically, or down if its center is below the bottom seam and it overlaps horizontally. When both conditions hold, it moves along the axis where its center is farther from the collapsed card's center; when neither holds, it waits for step 3.
3. **Residual clear:** Any box (including satellites) still overlapping the expanded box after steps 1 and 2 takes the shorter of a rightward or downward move to clear the box by `PUSH_GAP`.
4. **Cascade:** Each moved box, processed in ascending order of its original `x + y`, pushes any box it now overlaps clear by `PUSH_GAP` along its primary direction of travel.
   - A cascading box pushes only boxes that started ahead of it along that axis and never moves exempt boxes or splits baseline pairs.
   - Every box displaced by the cascade cascades recursively, preserving the original ordering of a displaced band rather than flattening or reversing it.

Tests:

- `groupPushCore.test.ts` verifies clearing on plain boxes (clearing past edges, shortest exit from deep overlap, corner dominant axis, no left/up moves without anchors, expanding into free space without moving neighbors, exempt parked boxes), rails (feeders left, consumers right, consumers already to the right keeping their row, untouched satellites unchanged, vertical stacking), cascading (following direction of travel, preserving original order, skipping out-of-band neighbors, respecting baseline pairs), anchors (left, up, and right clearing, untouched boxes, satellites staying on rails), and zero movement when a group does not grow.
- `layoutInvariants.test.ts` verifies that `computeExpandPush` always produces finite coordinates across randomized fixtures.

## After all groups: the Standoff Solve and the No-Overlap Pass

After all expanding groups complete their per-group steps, three canvas-wide passes run on the same box map:

1. **Rigid standoff cluster propagation:** For each cluster of boxes connected by standoffs ([[standoffs]]), every non-locked member adopts the largest displacement received by any member of the cluster, and the cluster's contributing group set becomes the union of all members' contributing groups. This prevents a subsequent standoff solve from pulling a single pushed item halfway back.
2. **Standoff Solve:** `solveStandoffs` runs with `forceLock` over all clusters touched by the expansion (`standoffsTouching`: clusters containing any expanding group or moved box), pinning expanding groups and position-locked groups while leaving unrelated unlocked clusters at their existing slant. Corrections are added to the cumulative displacements and credited to all expanding groups.
3. **No-Overlap Pass:** `separateAll` removes every remaining overlap across the canvas with no exemptions, separating even pre-existing user overlaps ([[#LayoutFx]]).
   - Each standoff cluster translates as a single rigid unit so bands never tear, while collision checks test only individual member boxes (so an unrelated card located between two standoff partners stays unmoved).
   - Position-locked groups are fixed, and expanding groups are preferred so non-expanding neighbors yield first.
   - All displacements from this pass are credited to every expanding group.

How `separateAll` resolves overlaps:

- **Two passes:** `separateAll` invokes `separateUnits` twice—first pinning both fixed and preferred units, and second pinning only fixed units to resolve any overlap left between two pinned units in the first pass.
- **Placement order:** Each pass places pinned units first, followed by remaining units in ascending `x + y` order (top-left first).
- **Pinned units:** Pinned boxes stay at their current coordinates.
- **Unpinned units:** While an unpinned box overlaps any already-placed box, it shifts right or down (whichever distance is shorter) to clear the most deeply overlapped placed box by `PUSH_GAP`.
- **Properties:** The top-left anchor keeps its corner, free partners yield to pinned units (even when the free partner is further top-left), and only two fixed units can still overlap afterward. Because boxes move only right or down, termination is guaranteed and hundreds of boxes resolve in milliseconds.

Tests:

- `groupPushCore.test.ts` verifies `separateAll` on coincident boxes and packed grids, right/down-only movement, zero movement when non-overlapping, free partners yielding to pinned boxes, two pinned boxes remaining overlapping, and standoff clusters moving intact without disturbing a card located between their members.
- `layoutInvariants.test.ts` verifies zero remaining overlaps across randomized boxes and after every layout operation's final pass.

## LayoutFx

A **LayoutFx** is any automated process that moves cards the user did not manually drag: Tidy, Cleanup, Align, Distribute, Group Expand Push, Collapse Restore, Autofit, and expanding a card's body chevron ("Fx" distinguishes processes from graph items). No LayoutFx may leave two nodes or groups overlapping anywhere on the canvas, and no LayoutFx may move a position-locked group ([[auto-arrange-tidy#Position-locked groups]]). Every LayoutFx terminates with the same two steps:

1. A `forceLock` Standoff Solve scoped to the items it moved ([[standoffs]]).
2. The No-Overlap Pass to separate any remaining overlaps.

```mermaid
flowchart LR
    fx["a LayoutFx: Tidy, Cleanup, Align,<br>Distribute, Expand Push, Collapse Restore,<br>Autofit, a card opening"] --> own["its own moves"]
    own --> solve["a forceLock Standoff Solve<br>of what it moved"]
    solve --> ov["the No-Overlap Pass"]
    user["the user's moves: a drag,<br>a nudge, paste"] --> stay["stay where they're put"]
```

Classification of canvas operations:

- **Manual drags:** Dragging is a direct user move; cards remain where dropped and do not trigger the No-Overlap Pass.
- **Paste:** Pasting is an intentional exception; pasted cards land at the pointer plus a small offset and may overlap existing cards.
- **Align, Distribute, and card chevron expansion:** All three are LayoutFx operations ending in the No-Overlap Pass while preferring the newly placed or expanded cards (`settle` and `cardsExpanded` in `selectionOps.ts`). When an affected card belongs to an open group, `settleMemberOverlaps` (`groupLogic.ts`) runs the pass on that group's members first and grows only the group edges a member crosses, whether displaced or itself the card that opened, before the top-level pass separates the grown group from its neighbors (`groupMemberOverlaps.test.ts`).
- **Live content growth:** A card that grows dynamically during recalculation (such as a Display showing a longer value or a list gaining rows) pushes nothing immediately; any resulting overlap clears on the next LayoutFx's No-Overlap Pass, which measures the grown card.
- **Constant-body overflow:** Content overflowing a constant-size body ([[resizable-content-nodes]]) is never counted in overlap checks because the pass reads the card's body box.

Tests: `groupPushRecords.test.ts` verifies that layout operations never leave overlaps, including separating pre-existing overlaps distant from an expanding group, keeping locked groups stationary on expand, and separating a collapsed-group restore that lands on a card added while the group was open.

## Records and restore

Each displaced box receives an in-memory push record (never persisted; reloading keeps current positions). Every record stores:

- The box's position before the first push.
- The position where the most recent push placed the box.
- `dueTo`, the set of expanding groups responsible for moving it.

Record lifecycle:

- **Merging:** When a subsequent expansion moves the same box again, the push merges into the existing record only if the box is still within `EPS` (2 px) of where the previous push left it. Merging preserves the original baseline (adjusted by any tiny nudge within `EPS`) and unions the new groups into `dueTo`. If the box moved farther than `EPS` in the meantime (for example via Tidy, Cleanup, Align, or Distribute), the prior record is discarded and a fresh record begins at the box's current position.
- **Restoring:** After a group collapses or is deleted, `restoreSettledPushes` inspects every record whose `dueTo` groups are all collapsed or deleted.
  - If the box is still within `EPS` of where its last push placed it, it translates back by the recorded push delta—returning exactly to its original position if untouched, or preserving a sub-`EPS` nudge (such as a 1 px Tidy shift) so repeated expand/collapse cycles never drift a card away from its neighbors.
  - If the box has moved beyond `EPS`, it stays where it is so manual moves always win.
  - In either case, the record is deleted.
- **Invalidation:** Finishing a manual drag in React Flow's `onNodeDragStop` deletes all records for the dragged item as well as all records caused by expanding that item (`groupPushStore.invalidateGroup`). A plain click never initiates a React Flow drag, so only actual moves invalidate records.

Tests: `groupPushRecords.test.ts` verifies that a 1 px Tidy nudge after a push survives collapse, that a nudge between merged pushes carries into the restored position, that a programmatic move outside `EPS` (such as Tidy's `view.translate`) starts a fresh record so collapse returns only to the post-move position, and that a single group's expand/collapse round trip restores exactly.

## Entry points

`setGroupsCollapsed` is the sole entry point for toggling group collapse state, called by the group header chevron, the Outline panel, and the `E` hotkey. It runs four steps:

1. **Measure collapsed sizes:** Before toggling, `setGroupsCollapsed` records the collapsed card dimensions of every group about to expand as seam origins, reading the painted DOM element first because React Flow's measured size still reflects the pre-toggle size during the toggle frame.
2. **Toggle and sync:** It flips `collapsed`, recomputes collapse state (`syncGroupCollapse`), waits for affected groups to re-render so measured footprints are current, and updates cable endpoints (`settleCollapse`).
3. **Run collapse or expand passes:**
   - **On collapse:** It runs `restoreSettledPushes`, then re-solves standoffs with `forceLock` on clusters containing any collapsed group or restored box because shrinking groups shifts anchor coordinates (a no-op if restores already satisfied every band). Collapsing never rearranges the canvas: any cluster whose re-solve would overlap another box stays in place with its standoff bar stretched until the group re-expands. Applied re-solve moves are recorded like push records so re-expanding slides them back by the re-solve delta if they remain within `EPS`. Two animation frames later, after React Flow remeasures the cards, `settleOverlapsAfterPaint` runs the No-Overlap Pass preferring collapsed groups in case a restored card overlaps a card placed while the group was open.
   - **On expand:** When `groupPush` is enabled, it executes the expand push pipeline.
4. **Autosave:** It schedules an autosave.

ELK (the layout engine behind Tidy) is never invoked during expand or collapse.

`pushForGrownGroups` reuses the same push engine outside collapse toggles when a within-group Tidy enlarges a group box ([[auto-arrange-tidy]]). It uses the pre-growth box rather than a collapsed card as the seam origin so newly covered neighbors move aside while already-clear neighbors stay in place. Because it creates no push records, growth displacements are permanent and do not undo on collapse.

Tests:

- `groupPushRecords.test.ts` verifies that collapsing pulls a standoff partner in and expanding restores it exactly, that collapsing skips a standoff re-solve that would overlap another box, that toggling leaves unrelated slanted standoffs untouched, and that collapsing deselects hidden members while keeping visible cards selected ([[C52]] visibleSelection).
- `groupPushCore.test.ts` verifies `pushForGrownGroups`.
- `tidyArrangeGroups.test.ts` verifies that a within-group Tidy grows the group, pushes a right-hand neighbor clear, and autofits cleanly.

## Groups are React Flow sub-flows

Each group member projects as a React Flow child node (`flowModel.toFlowNodes`) with `parentId` set to its group, a React Flow position relative to its group's top-left corner, and parents ordered before children in the node array. React Flow automatically drags members with their group and stacks them above it.

The underlying graph model remains strictly in absolute world coordinates so saves, Tidy, standoffs, lasso selection, and docking read `view.position` and `node.position` unchanged. Coordinate conversion happens exclusively at the React Flow boundary:

- `toFlowPosition` and `fromFlowPosition` convert between world and parent-relative coordinates.
- `handlers.moveNode` rebases every member whenever a group moves so a Tidy moving members before their group ends in a consistent state.
- `onNodesChange` applies React Flow drag changes back to the model, processing groups before members.

Any membership change triggers a node re-projection via the `groupMembershipStore` subscription. During a group drag, `moveGroupMembers` updates member model positions by the group's per-frame delta (including for collapsed groups). A drag passes the ids React Flow is dragging, so a member it moves itself isn't moved twice. That list, and not the selection, decides: React Flow leaves out a selected member whose group it is also dragging (a pasted group arrives with its members selected), and skipping one by its selection left its model position at the old place, where the next re-projection put it. A programmatic push passes no ids.

Tests:

- `flow/flowModel.test.ts` verifies that members project relative to their group and that groups precede their members in the output array.
- `groupLogic.test.ts` verifies that `moveGroupMembers` moves every member for a push and for a drag that lists the group alone, and leaves a member the drag lists itself.

## Creating and fitting a group

- **Grouping (`G` key or menu):** `createGroupFromSelection` (`groupLogic.ts`) wraps the current selection into a new group.
  - Because membership is exclusive, any selected member already belonging to another group leaves its previous group.
  - The No-Overlap Pass pushes any non-selected bystanders overlapped by the new group box out of the way.
  - Nodes hidden inside collapsed groups are excluded so actions like Ctrl+A followed by `G` never absorb hidden members ([[C52]] visibleSelection).
  - Cable selection clears before grouping so selected cables do not render artifacts during group reflow.
- **Box sizing and integer edges:** The group box wraps its members' bounding box (from `measuredBox`) with `GROUP_PAD` (24 px) on each side and `GROUP_HEADER` (34 px, matching GroupNode.css) on top.
  - Each box edge rounds independently to an integer pixel. Fractional edges place the selection ring on half-pixels, and rounding width/height instead of edges left up to 0.5 px of interior asymmetry that caused within-group Tidy (which centers members) to creep by 0.25 px on every Cleanup.
  - Group creation, within-group Tidy, and Autofit share `GROUP_PAD` and `GROUP_HEADER` so Cleanup's tidy-then-autofit sequence is a fixed point with zero drift.
- **Group color:** A new group takes the most frequent card accent slot among its selected members (`nodeAccentSlot`, the slot underlying `nodeAccent`, so uncategorized cards contribute their output's color per [[palette-and-theme#Card colors]]). Ties or all-distinct selections fall back to gray (`GROUP_DEFAULT_COLOR`), and members adopt the group tint immediately.
- **Autofit (`F` key or double-clicking the resize grip):** Autofit wraps the group tightly around its current members using the same padding, clamped to the resize minimums (`GROUP_MIN_W` 140, `GROUP_MIN_H` 90) and rounded to integers.
  - `autofitGroupWithHistory` records position, size, and member updates as a single undo entry across both entry points.
  - Autofit then runs a `forceLock` Standoff Solve pinning the fitted group, followed by the No-Overlap Pass preferring the fitted group so any growth clears neighbors.
  - A position-locked group keeps its top-left corner and translates its members into the fitted box instead ([[auto-arrange-tidy#Position-locked groups]]).
- **Stacking:** Group boxes stack behind their members and behind member Conduits (`-1`) so Conduits inside a group remain selectable ([[react-flow-surface-contract#Stacking]]).
- **Position lock:** Position locks are toggled exclusively through `setGroupLocked`, whose re-projection updates both React Flow's `draggable` flag and the header lock icon ([[auto-arrange-tidy#Position-locked groups]]). Every Standoff Solve wraps pinned IDs with `withLockedGroupsPinned` to pin every locked group and its members so a member's standoff cannot slide it out of a locked group.

Tests:

- `groupPushRecords.test.ts` verifies that Autofit keeps a locked group's corner while moving members to it, that a growing Autofit pushes neighbors clear, and that grouping removes a node from its prior group and clears bystanders off the new box.
- `tidyArrangeGroups.test.ts` verifies that within-group Tidy followed by Autofit is a fixed point.
- `groupLogic.test.ts` verifies that `withLockedGroupsPinned` pins all locked groups while preserving caller-specified pins.

## Who is a member

Group membership changes only through explicit gestures that add or remove nodes:

- **Dragging a node in or out:** On React Flow drag stop, `reconcileGroupMembership` runs for every dragged non-group node. Membership is exclusive and sticky: a node belongs to at most one group and remains in it as long as its center stays inside that group's rendered box. Once its center exits, it leaves that group and joins the first other expanded group whose rendered box contains its center. Any FC docked to a node automatically follows its host's membership.
- **Select and group:** Invoking Group wraps selected visible nodes into a new group.
- **Manual resize:** Dragging a group's resize grip invokes `reconcileGroupBox`, which adds every non-group node whose center falls inside the new box (unless it already belongs to another group) and removes every current member whose center falls outside.
- **Creating a node inside a group:** Live node creation (Add menu or paste) invokes `absorbIntoContainingGroup`, which adds an ungrouped node to the first expanded group whose rendered box fully contains it. During document loads or seed rebuilds, membership comes directly from the saved member list instead.

Rules and edge cases:

- **No nested groups:** A group can never become a member of another group.
- **Rendered box definition:** "Rendered box" refers to the group element's live DOM dimensions (falling back to stored size), ensuring a collapsed group's small card does not absorb nodes dropped over where its expanded box would be.
- **Node deletion:** Deleting a node removes its ID from every group's member list.
- **Autofit preserves membership:** Because Autofit wraps only existing members, `autofitGroupWithHistory` never calls `reconcileGroupBox` (which would accidentally absorb bystanders inside the bounding box); it calls `rebuildGroupMembership` to refresh color markers from the unchanged member list.
- **Collapsed groups never gain members:** Adding a node to a collapsed group would immediately hide it on the next collapse sync. All three membership editors guard against this:
  - `reconcileGroupMembership` skips collapsed groups as join targets.
  - `absorbIntoContainingGroup` skips collapsed groups.
  - `reconcileGroupBox` is a no-op while the group is collapsed (which also prevents reconciling against the small card from dropping existing members).

Changing membership of a collapsed group requires expanding it first.

Tests: `groupLogic.test.ts` verifies that dropping a node onto a collapsed group's card does not add it while dropping into an expanded group does, and that creating a new node over a collapsed card does not absorb it while creating one inside an expanded box does.
