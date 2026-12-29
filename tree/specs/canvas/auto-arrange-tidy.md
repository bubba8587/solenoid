---
aliases: ["Auto-arrange / Tidy"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator -->

# Spec: Auto-arrange / Tidy

Serves [[A1]] visualGraphCalculator. This spec defines how Tidy and Cleanup rearrange nodes with the ELK layered layout engine, how sizes are measured ([[#Size reads]]), how position-locked groups behave ([[#Position-locked groups]]), how standoff clusters move as units ([[standoffs]]), and how manual align and distribute commands operate.

- **Files:** Layout orchestration is in `tidyArrange.ts` (`makeArrangeFn`, `makeCleanupFn`), shared size reads in `nodeSize.ts`, and selection layout commands in `selectionOps.ts`.
- **Overview:** Tidy arranges cards into a left-to-right or top-to-bottom flow without ever resizing them. Cleanup builds a larger pass on top of Tidy: it tidies the members inside every unlocked group, autofits and collapses those groups, and then tidies the top-level canvas.
- **Integration test harness:** `tidyArrangeGroups.test.ts` runs the real arrange and Cleanup functions with real elkjs against a fake area that models the DOM contract: node positions, measurable elements whose dimensions track React state (expanded group boxes and collapsed cards), and inline size pins that persist until explicitly cleared. The test manually queues and flushes animation frames so deferred Format Controller snap-backs and Standoff Solves execute deterministically.

## What Tidy guarantees

Tidy invokes the ELK layered layout directly and moves cards without resizing them. Ports are aligned to socket heights (or placed symmetrically) so connected cards align cleanly, the resulting footprint is anchored to the leading edge and cross-axis center of the original layout, and no LayoutFx leaves a fixed inline size on a card. A global Tidy treats every group as a rigid unit without entering it, whereas a group's own Tidy arranges only that group's members.

- **Why each guarantee exists:**
  - The legacy rete-auto-arrange `classic` preset placed outputs at the top and inputs at the bottom, staircasing every connected target upward so graphs drifted high.
  - Anchoring to the top-left corner dropped flattened rows to the top edge of the old bounding box, producing the opposite drift.
  - The old applier wrote an inline height onto every card, freezing card dimensions; moving without resizing keeps cards content-driven as required by [[react-flow-surface-contract#Node width and height]].
  - Symmetric ports combined with leading-edge anchoring produce identical results in both layout directions, ensuring Cleanup's Tidy-then-Autofit cycle reaches a fixed point.
- **Reopen conditions:** Revisit these guarantees if ELK is replaced or if React Flow takes over owning card dimensions (which would make the inline-size pin-drop guard obsolete).
- **Tests:** `tidyArrangeGroups.test.ts` verifies that a global Tidy moves an expanded group's members rigidly, never places a loose card inside the group's box, preserves the group's box dimensions, and is idempotent within 1px under RIGHT, under DOWN, and with a width cap of 3.

## Entry points

- **Tidy:** Tidy runs from the top-bar Tidy button, View ▸ Tidy in the menu bar, or the `T` key. When a selection exists, Tidy arranges only the selection; otherwise it arranges the entire canvas. A selection contained entirely inside one group runs as a within-group Tidy of that group. When the scope exceeds `TIDY_CONFIRM_THRESHOLD` layout units (excluding docked FCs and group members, using the same predicate as `layoutTargets` so the prompt matches the actual scope), Tidy asks for confirmation first.
- **Group Tidy:** Group Tidy runs from the Tidy button in a group's header. It executes a within-group arrange (`arrangeFn({ groupId })`), waits two animation frames so deferred docked-FC snap-backs complete, and then autofits the group box around its members. A position-locked group keeps its origin corner during Autofit by moving its members relative to the box.
- **Cleanup:** Cleanup runs from View ▸ Cleanup or the `C` key, requesting confirmation above `TIDY_CONFIRM_THRESHOLD` layout units.
- **Composite drill-in:** The composite drill-in (`FlowCompositeOverlay.tsx`) runs its own arrange instance configured by the same Tidy settings.
- **Tests:** `tidyArrangeGroups.test.ts` verifies that the Group Tidy flow (arrange, two frames, Autofit) places every member inside the final box and pushes a right-hand neighbor clear.

## Size reads

Every size measurement in the movement stack (Tidy, group push, standoffs, splice, align, Autofit, focus, and the Outline panel) calls `measuredBox()` in `nodeSize.ts`. It never returns a zero dimension and checks four tiers in order:

1. **React Flow measurement (`view.measured`):** The first tier uses the mounted card's cached React Flow size at zero layout cost, avoiding a forced synchronous DOM reflow after pending writes.
2. **Live DOM size (`offsetWidth` / `offsetHeight`):** The second tier reads live DOM dimensions once both are non-zero, reflecting the painted DOM including collapse state.
3. **Stored node dimensions (`width` / `height`):** The third tier reads the ResizeObserver mirror supplied via the `editor` argument.
4. **Fallback default:** The final tier returns `FALLBACK_NODE_W` × `FALLBACK_NODE_H` (180 × 100).

- **Collapse awareness:** Tiers 3 and 4 account for collapse state, reporting `COLLAPSED_NODE_H` (52) for an unpainted collapsed card instead of its taller expanded height.
- **MUST:** Features must never perform ad-hoc `offsetWidth || node.width || 100` reads. Independent readers diverged on critical edge cases: unpainted members measured as zero and collapsed bounding boxes to a corner, while reading stored dimensions before live DOM sizes caused OutlinePanel to center the camera on a collapsed group's expanded footprint.
- **Enforced exceptions:** A source invariant sweep rejects any direct `offsetWidth` or `offsetHeight` read inside movement-stack modules outside `nodeSize.ts` unless the preceding line includes `measuredBox exception:` and a reason (covering two-line reads too; `void el.offsetWidth` reflow triggers are excluded). Five sanctioned exceptions remain, each following the same ladder with a custom final fallback until `measuredBox` accepts caller-supplied fallbacks:
  - `zoomAt.frameSize` accepts a narrower surface interface so callers outside the flow view can frame nodes.
  - The push engine reads expanded groups at their stored size, which matches what they render because React Flow's measure lags resizes by one frame.
  - Expand Push reads collapsed cards via its layout formula.
  - Group containment falls back to the stored box.
  - Docked FC callers supply their own fallback dimensions.
- **Reopen conditions:** If React Flow's measurement becomes reliable before first paint, the multi-tier ladder can collapse to a single step.
- **Tests:**
  - `sourceInvariants.test.ts` checks for unsanctioned `offsetWidth` or `offsetHeight` reads across `tidyArrange.ts`, `groupPush.ts`, `groupPushCore.ts`, `groupLogic.ts`, `groupCollapse.ts`, `standoffs.ts`, `standoffSolver.ts`, `flyToNode.ts`, `fcDocking.ts`, `canvasActions.ts`, `OutlinePanel.tsx`, and `zoomAt.ts`.
  - `tidyArrangeGroups.test.ts` verifies that Tidy reserves a plain card's measured box rather than a stale constructor size.

## Building the ELK graph

`elkTidyLayout` and `makeEnsureElk` in `tidyArrange.ts` construct the ELK graph and apply positions through a `translate` callback. Because elkjs is a large bundle, `makeEnsureElk` loads it lazily on the first Tidy; a failed load clears the cache so subsequent attempts retry, and a surface destroyed mid-load returns null.

- **Root options:** `ELK_ROOT_OPTIONS` sets `elk.algorithm = layered`, `elk.edgeRouting = POLYLINE` and the lane options ([[#Cable lanes]]) without `elk.hierarchyHandling`. ELK receives a flat graph in which each group is a single rectangle; enabling `INCLUDE_CHILDREN` disables ELK's disconnected-component packing, which would stack unconnected cards and collapsed groups into one tall column instead of packing them into a compact block. Both `elkTidyLayout` and the integration test import `ELK_ROOT_OPTIONS` and `tidyLayerSplitFor` directly so production and test configurations cannot drift ([[engineering#One declaration per fact]]).
- **Card ports and edges:** Each card becomes an ELK child with `portConstraints: FIXED_POS` and ports sorted by socket index. Included ports cover all currently visible sockets (`presentSocketStore`) plus any socket referenced by an edge (since ELK throws on missing ports); unrendered cards expose all declared sockets. Restricting ports to visible sockets prevents multi-mode cards like Chart Builder from reserving inflated dimensions for hidden fields. Edges connect port IDs formatted as `${nodeId}_${key}_${side}`, falling back to the node itself when a socket key is empty.
- **Docked Format Controllers:** Docked FCs are visual adornments rather than layout nodes. They are omitted from ELK, and inline cables passing through them are bridged (`host → FC → consumer` becomes `host → consumer`) so graph topology remains intact.
- **Edge filtering and remapping:** ELK receives only edges whose endpoints are both in the layout targets (preventing ELK errors on dangling edges). Edges targeting group members are remapped to node-level edges on the group, and edges targeting standoff cluster followers are remapped to the cluster leader.
- **Groups and Conduits:** A group enters ELK as a single portless rectangle at its measured size, and its members are translated rigidly by the group's net delta afterward. A Conduit exposes only its wired lanes as ports (or one input and one output if unwired) so ELK does not reserve space for unused lanes.
- **Proxy boxes and reservations:** Cards are passed to ELK via Proxy wrappers that preserve `id` for translation while holding reserved dimensions without mutating the card:
  - A plain card reserves its measured box.
  - A standoff cluster leader ([[standoffs]]) reserves the entire cluster's bounding box, and its followers are restored to their relative offsets before anchoring.
  - A layout-target host carrying docked output FCs reserves an expanded proxy box covering the host plus its FCs: width increases by each FC's width plus 8, and height covers the FC centered on its socket. Socket height is read from card layout offsets (`socketLocalCenter`) rather than screen rects divided by zoom, avoiding zoom-quantization jitter across runs.

```mermaid
flowchart LR
    sel["the layout targets"] --> build["one ELK child per card,<br>ports at socket heights"]
    build --> fold["a group: one rectangle;<br>a standoff cluster: its leader's box;<br>a docked FC: folded into its host"]
    fold --> elk["ELK layered layout<br>(a flat graph)"]
    elk --> anchor["shift back: keep the leading<br>edge and the cross-axis center"]
    anchor --> move["move every card once;<br>group members ride their group"]
    move --> after["one frame later: FCs re-dock,<br>standoffs settle, overlaps pushed apart"]
```

- **Tests:**
  - `tidyArrangeGroups.test.ts` verifies that nine unconnected cards pack as a block rather than one column, cards reserve only shown sockets (such as Chart Builder's active target rows), and two expanded groups with a docked FC on a member move rigidly without overlap.
  - `tidyDisplayFcWidth.test.ts` verifies that a docked FC's host socket offset is read from card layout without screen-rect measurement.
  - `layoutTidyIntegration.test.ts` verifies that `ELK_ROOT_OPTIONS` combined with Tidy knobs wraps wide layers in elkjs without overlaps.

## Ports

Ports are positioned at matching offsets on both sides of each card so connected cards align instead of staircasing. `symmetricPortPreset(direction)` builds the preset dynamically per layout so settings changes need no re-registration. Each port is 15 × 15 with 16px spacing.

- **Side assignment:** Under **RIGHT**, inputs are placed on WEST and outputs on EAST along card height. Under **DOWN**, inputs are placed on NORTH and outputs on SOUTH across card width.
- **Alignment modes:** The `tidyAlign` setting is stored in `settingsStore` and exposed as a Balanced / Sockets / Center / Top segmented control (`"segment"` field type) in Settings ▸ Canvas:
  - **Balanced** (default) places each port halfway between the Center position and the socket's actual card offset (`socketLocalCenter`).
  - **Sockets** places each port at the socket's actual offset so ELK aligns connected sockets and runs cables horizontally.
  - **Center** distributes ports around the card's midpoint so card centers align while cables angle toward off-center sockets.
  - **Top** places the first port 20px from the leading edge so card top edges (or left edges under DOWN) align.
- **Mode fallbacks:** Balanced and Sockets apply only under RIGHT because sockets lie along left and right edges. Under DOWN, or for unrendered sockets (unmounted cards and landing scenes), Center placement is used.
- **Why Balanced is default:** Most cards place outputs near the bottom and inputs along the left side, so pure socket alignment staircases chains downward. Benchmarked across eight seed graphs (counting a cable as level when its rise is within half the mean height of its two cards), Balanced kept at least as many cables level as Center on every seed (53–73% vs. 46–62% on the four differing seeds) while cutting center offset roughly in half compared to Sockets and preserving Center's side-by-side placement.
- **Tests:** `tidyArrangeGroups.test.ts` verifies that drawn sockets place ports at their row (or halfway under Balanced) while undrawn sockets use the evenly spaced fallback.

## The three Tidy knobs

`tidyLayoutOptions` and `tidyLayerSplitFor` in `tidyArrange.ts` translate user settings into ELK options, while `TidyOptionsPopover.tsx` (`.solenoid-tidy-options`) mirrors the Settings rows off the top-bar Tidy button. Both the main canvas and the composite drill-in read settings live via `tidyOptionsFromSettings`; the port preset's own `spacing` affects only port placement.

| Setting | ELK option | Values |
|---|---|---|
| `tidyDirection` | `elk.direction` | `right` → RIGHT, `down` → DOWN (ports and anchor transpose with it) |
| `tidyDensity` | `elk.layered.spacing.nodeNodeBetweenLayers` / `elk.spacing.nodeNode` | compact 36 / 24, normal 55 / 38, airy 80 / 56 (`elk.spacing.edgeNode` is half the second, [[#Cable lanes]]) |
| `tidyWidthCap` | layer unzipping | off, 2, 3, or 4 cards per layer |

Enabling `tidyWidthCap` activates ELK layer unzipping (requiring elkjs 0.11+; the project uses 0.12):

- **Root strategy:** The root graph receives `elk.layered.layerUnzipping.strategy = ALTERNATING` when capped, and omits it when the cap is off.
- **Per-card split:** Every card receives `elk.layered.layerUnzipping.layerSplit` through the port preset's per-node `options` hook because ELK ignores that option on the root.
- **Per-layout calculation:** `elkTidyLayout` computes `tidyLayerSplitFor(nodeCount, cap) = ceil(nodeCount / cap)` with a minimum of 1 (or omitted when off) fresh for each layout, so every caller—including the landing page scene—receives an isolated value. Using the total node count (since per-layer widths are unknown before ELK runs) safely over-splits multi-layer graphs: any layer of width W satisfies W ≤ nodeCount and therefore W / split ≤ cap.
- **Tests:** `layoutTidyIntegration.test.ts` verifies each knob's ELK option mapping, `tidyLayerSplitFor` rounding and floor behavior, and wrapping of a nine-card fan under RIGHT and DOWN without exceeding the cap or creating overlaps.

## Cable lanes

ELK routes cables around cards, so it holds a clear lane through every column a cable skips and moves cards to make room. In this app cables go behind cards (author 2026-12-29), so Tidy keeps ELK from spending space on lanes, with three options and no layout code of its own:

- **`elk.spacing.edgeEdge = 0`:** lanes from one output lie on one line, give or take 3px each.
- **`elk.spacing.edgeNode` = half of `elk.spacing.nodeNode`:** two cards with one lane between them stand at the normal card gap, neither wider nor closer, at every density. Lanes from separate outputs still add about a socket's spacing (16px) each, since network simplex keeps them level with their sockets.
- **`elk.layered.nodePlacement.strategy = NETWORK_SIMPLEX`:** ELK's default (Brandes-Köpf) keeps a long cable straight at any cost, which threw a card to the top of its group to sit level with its lane (HTML Showcase's Invoice, "Awaiting payment"). Network simplex places cards by how far their cables climb. The price: a card feeding several others can sit level with one of them rather than centered on all.

Which column a card gets, and the order within a column, are ELK's as before.

## Flipped cards

A card recorded in `socketFlipStore` accepts inputs on its right and emits outputs on its left, so Tidy treats it as a predecessor in the flow.

- **Edge reversal:** Whenever either endpoint of an edge is flipped (checked by ELK-visible ID, so grouped members inherit their group's unflipped state), the edge is reversed and converted to a portless node-level edge so mirrored sockets do not conflict with symmetric port placement. Under RIGHT, a flipped sink therefore lands to the left of its source.
- **Layer ordering:** Because a flipped sink shares a layer with its source, within-layer ordering determines whether it lands above or below its layer-mates. Whenever any ELK-visible target is flipped, `elkTidyLayout` moves flipped cards to the end of the child list and adds `FLIPPED_MODEL_ORDER_OPTIONS` (`elk.layered.considerModelOrder.strategy = NODES_AND_EDGES`, `elk.layered.crossingMinimization.forceNodeModelOrder = true`, and `elk.hierarchyHandling = INCLUDE_CHILDREN`). ELK requires the strategy alongside the force flag so model order survives into crossing minimization, and `INCLUDE_CHILDREN` is required for forced model order to place flipped cards at the trailing edge of their layer (trading off component packing only when flipped cards are present). Layouts without flipped cards keep standard options and child order.
- **Tests:** `tidyArrangeGroups.test.ts` verifies that unflipped sinks land right of their source, flipped sinks land left and below, and unflipped layouts leave options and child order untouched.

## Anchoring the result

Because ELK lays out graphs starting from the origin, the result is shifted back to anchor the **leading edge and cross-axis center** rather than the top-left corner. Both the pre-layout and post-layout footprints are computed as the union of the exact boxes passed to ELK (cluster blocks, host-plus-FC reservations, and measured group boxes) so both sides use identical geometry.

- **Under RIGHT:** The shift preserves the original left edge and vertical center.
- **Under DOWN:** The shift preserves the original top edge and horizontal center.
- **Within a group:** The shift anchors to the group interior (inset by `GROUP_PAD` and below `GROUP_HEADER`), clamping so centering never pushes members above the header under RIGHT or past the left padding under DOWN.
- **Determinism:** Both reference frames are deterministic in either direction, making Cleanup's Tidy-then-Autofit cycle converge to a fixed point.
- **Tests:** `tidyArrangeGroups.test.ts` verifies that a second Tidy stays within 1px under RIGHT, under DOWN, and with a width cap of 3.

## After the layout

Selection is temporarily cleared during placement and restored afterward because translating a selected card triggers group-follow, which would compound across per-card moves. Once ELK returns, five steps execute in order:

1. **Single integer move:** Every card moves once directly to whole-pixel coordinates: ELK's position plus the anchor shift, cluster followers at their offsets from their cluster block, and laid-out group members by their group's net delta. Nothing is re-measured between ELK and translation.
2. **Pin-drop cleanup:** Inline size overrides are cleared (see [[#Cards stay content-sized]]).
3. **Within-group box growth:** For a within-group Tidy, the group box expands to enclose its members and pushes neighbors if enabled (see [[#Growing a group]]).
4. **Autosave and selection restore:** Autosave is scheduled (`view.moveNode` does not schedule autosave itself, and the debounce flushes after the deferred settle frame so final positions are saved), the selection is restored, and a selection-scoped Tidy zooms to the selection.
5. **Deferred settle frame:** One animation frame later—after sockets have rendered at the updated host positions—docked FCs snap back to their hosts, standoffs settle with `forceLock` so clusters re-tighten into rigid blocks, and the No-Overlap Pass runs ([[group-expand-push#LayoutFx]], skipped when Cleanup passes `skipPush` because Cleanup's top-level Tidy runs it). The No-Overlap Pass prefers layout targets (or the group during a within-group Tidy) so unselected neighbors yield to a selection Tidy while tidied cards yield to position-locked groups. For a whole-canvas Tidy, one additional frame elapses before calling `fitAll` (never raw `zoomAt`, which ignores docked panels).
- **Tests:** `tidyArrangeGroups.test.ts` verifies that a selection Tidy never leaves cards overlapping an unselected neighbor.

## Cards stay content-sized

No LayoutFx may leave a fixed inline `height` on a card, because a pinned height prevents collapse from shrinking the card and clips growing values. Although `View` has no resize operation and `elkTidyLayout` only emits positions via `translate`, `arrangeFn` keeps a pin-drop loop as an active guard across all layout targets:

- **Standard NodeCards (`.solenoid-node`):** The loop removes any inline `height`. For inline `width`, it either re-applies an explicit manual width from `nodeSizeStore` (because React does not re-diff imperatively mutated inline styles) or removes it. Reading `offsetWidth` (border-box) and writing it back to a content-box card would inflate its width by its border on every Tidy.
- **Collapsed cards:** Collapsed cards retain their compact width and never receive a manual width, matching NodeCard's own collapse behavior.
- **Non-NodeCard roots (Note, Image, Conduit, Obsidian cards):** The pin-drop loop skips these roots because their components apply inline width through React's `style` prop; clearing that style imperatively would leave React unable to restore it until the resize grip is touched, causing the card to shrink-wrap against the zoom plane.
- **Tests:**
  - `tidyDisplayFcWidth.test.ts` verifies that a Display host with a docked FC keeps its width across three Tidies, a manually resized card preserves its width, and a Note's inline width stays untouched while standard cards lose height pins.
  - `tidyArrangeGroups.test.ts` verifies that no card retains a pinned height after tidying two groups, and that collapsed cards receive no manual width while manually sized expanded cards keep theirs.

## Position-locked groups

A position-locked group (`GroupNode.lockedPosition`, persisted via `INIT_FIELD_ORDER`) acts as a fixed obstacle across every LayoutFx—Tidy, Cleanup, Expand Push, Collapse Restore, Autofit, Standoff Solve, and the No-Overlap Pass ([[group-expand-push#LayoutFx]]). The lock fixes the group box's coordinates rather than its internal layout, so everything else yields around it to keep layouts overlap-free.

- **Global Tidy and Cleanup:** Locked groups are excluded from `layoutTargets`, so global Tidy never moves them or their members. Cleanup skips locked groups during member Tidy, Autofit, and collapse.
- **No-Overlap Pass and Standoffs:** The final No-Overlap Pass holds locked group boxes fixed, moving colliding tidied cards right or down (with pushed groups carrying their members and pushed hosts carrying docked FCs). Every `solveStandoffs` call wraps locked groups with `withLockedGroupsPinned` so standoff adjustments fall entirely on the unlocked end.
- **Within-group Tidy:** A locked group's header Tidy button remains usable; only the box's origin corner is fixed.
- **Toggling the lock:** Users toggle the lock from the group context menu ("Lock position" / "Unlock position") or the header lock icon (placed left of the Tidy icon and shown only while locked), with `setGroupLocked` in `groupLogic.ts` acting as the single entry point.
- **Reopen conditions:** Revisit if locking should also freeze internal member layout or if users expect global Tidy to move locked groups.
- **Tests:**
  - `tidyArrangeGroups.test.ts` verifies that locked groups and their members do not move during Tidy and no tidied card lands on them.
  - `groupPushRecords.test.ts` verifies that expand pushes yield to locked groups and Autofit preserves a locked group's corner while moving its members.
  - `selectionOps.test.ts` verifies that a locked group is excluded from the move set while its members remain individually movable.

## Growing a group

After a within-group Tidy positions its members, the group box grows to enclose them: `width` and `height` become the maximum of their previous values and the members' extent plus `GROUP_PAD`, rounded to whole integers so edges never fall on half-pixels.

- **Neighbor push (`pushForGrownGroups` in `groupPush.ts`):** If either dimension grows by more than 0.5px and the `groupPush` setting is enabled, `tidyArrange.ts` calls `pushForGrownGroups`. It reuses the `runExpandPushes` engine with pre-grow sizes as `preSizes` and passes `record: false`: because Tidy is an explicit manual action, neighbor displacement is permanent, no restore record is written, and any neighbor that previously held an expand-push record is marked manually moved so later collapses do not pull it back.
- **When grow push is skipped:** Cleanup passes `skipPush: true` during per-group Tidies because it immediately follows with Autofit, collapse, and a top-level Tidy. Selection and whole-canvas Tidies move groups as rigid units without modifying their interiors and rely on the final No-Overlap Pass for collisions.
- **Tests:** `tidyArrangeGroups.test.ts` verifies that three members cramped into an undersized box fit inside the grown box and push an adjacent right-hand neighbor clear.

## Cleanup

`makeCleanupFn` in `tidyArrange.ts` arranges group interiors before laying out collapsed groups and loose cards at the top level so nothing is arranged twice:

1. Clear node and cable selections.
2. Tidy every unlocked group's members with `skipPush: true`.
3. Wait two animation frames (one for the snap-back frame, one for its translation) so deferred docked-FC snap-backs finish, then Autofit every unlocked group without padding around stale FC positions.
4. Collapse every unlocked expanded group and wait two animation frames so React Flow updates its measurements; reading stale expanded sizes during the top-level Tidy would space collapsed groups too far apart and cause a second Cleanup to shift the layout again.
5. Run a top-level Tidy with groups as rigid collapsed units and no confirmation dialog, fitting the viewport and scheduling autosave.

- **Stability across repeated runs:** A second Tidy or Cleanup moves nothing unless card content changed size in between. Because even sub-pixel input drift can flip ELK ordering and move cards hundreds of pixels, all inputs stay deterministic through whole-pixel outputs from Tidy, Standoff Solve, and Autofit alongside zoom-free socket offsets.
- **Tests:** `tidyArrangeGroups.test.ts` verifies that members follow their group through Tidy, Autofit, collapse, and top-level Tidy while staying inside the stored expanded box for later expansion, and that a second and third group Tidy-and-Autofit cycle moves nothing even with fractional card heights.

## Align and distribute

`selectionOps.ts` provides manual layout commands over the active selection—align, distribute, and batch collapse—invoking the `process.ts` singletons so they can be called from any UI surface.

- **Move set (`expandMoveSet`):** Each selected card brings along its group members (if it is a group) and its entire standoff cluster so linked bars stay attached. Position-locked groups are always excluded from the move set whether selected directly or reached via a cluster ([[#Position-locked groups]]); arrow-key nudging shares this exact move set. Each physical card moves at most once (following its first seed if reached twice) using upfront box snapshots so deltas do not compound. Selection is cleared during translation and restored afterward to suppress compounding group-follow.
- **Align (`alignDeltas`, `alignSelection`):** The pure `alignDeltas` function aligns card edges or centers to the selection's bounding box (left, right, top, bottom, or center along either axis, matching Figma and Illustrator). Because raw alignment can stack cards sharing the cross axis, `alignSelection` finishes with the No-Overlap Pass like every other LayoutFx ([[group-expand-push#LayoutFx]]).
- **Distribute:** The pure `distributeDeltas` function spaces the gaps between card edges evenly—rather than card centers, which would overlap tall cards—when at least three cards are selected, guaranteeing no overlap and a minimum gap of `DISTRIBUTE_GAP` (40px, matching Tidy's 38px normal spacing):
  - When the span from the first card to the last card already accommodates all cards plus `DISTRIBUTE_GAP` between neighbors, both endpoints stay fixed and interior cards are spaced evenly with gaps of at least `DISTRIBUTE_GAP`.
  - When the cards are too cramped to fit, the first card stays fixed and each subsequent card is placed at exactly `DISTRIBUTE_GAP` past the previous card, expanding the span.
- **Batch collapse:** `collapseSelection` collapses or expands selected cards while silently skipping groups, Notes, Conduits, and non-collapsible cards. Cards rendered with `collapsible={false}` carry `.solenoid-node--no-chevron`, which serves as the sole DOM signal readable outside the React tree.
- **Tests:**
  - `selectionOps.test.ts` verifies every alignment edge and center, gap-based distribution (no-op below three cards, gaps rather than centers, both axes, cramped expansion to `DISTRIBUTE_GAP`), move-set rules (excluding locked groups and leaving hidden collapsed-group standoff partners behind), and graph-change reporting on batch collapse.
  - `layoutInvariants.test.ts` checks over random boxes that distribute enforces at least `DISTRIBUTE_GAP` between neighbors along its axis, without asserting overlap-freedom on bare `alignDeltas`.
