---
aliases: ["Group collapse"]
tags: [spec, canvas]
---
<!-- [[C88]] collapsedGroupCard -->

# Spec: Group collapse

Serves [[C88]] collapsedGroupCard. Collapsing a group shrinks it to a compact summary card displaying the group's outputs as readout rows while leaving all internal nodes wired and evaluating normally. This spec defines which nodes and cables are hidden, how summary readout rows are selected, and how camera navigation targets nodes inside collapsed groups.

- **Files:** Collapse computation and cable settlement live in `groupCollapse.ts` (`recomputeGroupCollapse`, `settleCollapse`, `groupReadouts`), visibility classes in `flowModel.nodeClassName` and `flow.css`, and collapsed-aware camera framing in `flyToNode.ts`, `zoomAt.ts` (`frameSize`), and `Minimap.tsx` (`collapsedAwareNodesRect`).

## What collapse hides

`recomputeGroupCollapse(editor)` (invoked via `syncGroupCollapse`) recalculates collapse visibility and pill mappings for all collapsed groups in one editor at once. Although the underlying store is shared, entries are partitioned per editor so a composite drill-in recompute never wipes out the main canvas's hidden members or pills, and each drill-in computes its own groups once hydrated.

- **Hidden nodes:** Every group member is hidden along with any Format Controller docked to a member (forming the group's "extended members"), even if that FC was never absorbed into the group itself. Downstream logic treats a docked FC identically to a member, whereas an FC docked to a host outside the group remains unaffected.
- **Hidden and redirected cables:** A cable is hidden only when both of its endpoints are hidden inside the same collapsed group. Any cable crossing a collapsed group's boundary stays visible and redirects to a pill on the collapsed card: outbound cables attach to a right-side pill beside their value's readout row, and inbound cables attach to a left-side pill (one per member input). A cable connecting two different collapsed groups remains visible and runs between the two groups' pills.
- **Conduit bundling:** Multiple outputs leaving a hidden Conduit toward the same external destination share one combined readout row and output pill so their cables bundle into a single ribbon; the combined row displays the lane count instead of a single lane's value. Inbound cables from one external Conduit likewise share a single left-side pill so their ribbon trunk terminates whole on one anchor. Because bundling must know whether a target node is hidden in another collapsed group, an initial pass maps every hidden member to its collapsed group across the entire editor before processing individual groups.

```mermaid
flowchart TD
    c["a cable touching a collapsed group"] --> both{"both ends hidden<br>in the same group?"}
    both -->|yes| hid["hidden"]
    both -->|no| dir{"which way does it cross?"}
    dir -->|"out of the group"| right["drawn to a pill on the right,<br>beside that value's readout row"]
    dir -->|"into the group"| left["drawn to a pill on the left,<br>one per member input"]
    dir -->|"between two<br>collapsed groups"| two["runs between<br>both groups' pills"]
```

- **Pill keys and vertical alignment:** Each pill is keyed by the underlying socket (`nodeId::socketKey`) rather than by a connection ID, ensuring that dragging a new cable from an output pill anchors to the pill instead of the hidden member's origin. Each pill's vertical offset derives from its row index, so the row gap must match `.solenoid-group__summary`'s flex `gap` in GroupNode.css to keep cable endpoints aligned down the list.
- **Settling cable endpoints (`settleCollapse`):** Because pills reuse member socket keys, expanding a group re-renders its members one frame before re-measuring handles, whereas collapsing must skip re-rendering members so their socket positions do not overwrite the pills' positions. Docked FCs follow the same rule even when unabsorbed, since a retained Display-to-FC chain registers its pill on the FC's `out` socket.
- **CSS hiding mechanism:**
  - `flowModel.nodeClassName` assigns `sol-member-hidden` to every hidden member, which `flow.css` styles as `visibility: hidden !important` with pointer events disabled; `FlowSurface` updates these classes whenever the collapse store notifies.
  - A CSS class rule is required because React Flow owns the node wrapper's inline `visibility` style and overwrites it with `visible` after measurement.
  - Hiding uses `visibility` rather than `display` so hidden members stay laid out and retain non-zero measured dimensions and socket positions.
- **Tests:** `groupCollapse.test.ts` verifies that an unabsorbed FC docked to a member hides with its host, an FC docked to an external node stays visible, and a drill-in recompute leaves the main canvas's hidden members untouched.

## Which readouts the card shows

A collapsed group's readout rows represent the group's terminals—values that exit the group or have no downstream consumer—built by `recomputeGroupCollapse` in three passes:

```mermaid
flowchart TD
    m["a member"] --> disp{"a Display whose effective<br>output leaves the group<br>or goes nowhere?"}
    disp -->|yes| r1["pass 1: a Display row"]
    disp -->|no| cross{"an output with a cable<br>leaving the group?"}
    cross -->|yes| r2["pass 2: a generic row<br>(or a pill on the Display<br>row that already shows it)"]
    cross -->|no| leaf{"an output with<br>no cable at all?"}
    leaf -->|yes| r3["pass 3: a row for its<br>first shown output"]
    leaf -->|"no: feeds members only"| none["hidden, no row"]
```

1. **Display members:** Display nodes serve as the primary visible readouts. A Display's "effective output" is its own `out` socket unless it feeds a Format Controller that is also a member, in which case the FC's `out` becomes the effective output (the Display remains the readout while the FC stays hidden). The Display gets a readout row whenever its effective output is unwired or has any cable exiting the group:
   - Display → nothing produces a row.
   - Display → FC → outside produces a row under the Display.
   - Display → FC → inside only produces no row.
   - If a shown Display read through an FC also sends a direct cable outside the group, that direct cable attaches to the same Display row so no crossing cable points to a hidden socket.
2. **Other crossing outputs:** Every remaining member output socket with a cable exiting the group gets one generic readout row per source socket, displaying the member's label and live value from `cableValueStore`. `recomputeGroupCollapse` applies two additional refinements:
   - If the output already feeds a shown Display, its exiting cable attaches as a pill on that Display's row instead of creating a duplicate row.
   - For a Conduit lane, the row takes the label of the upstream node feeding that Conduit's matching input lane, reflecting the true origin of the value.
3. **Leaf members:** Any member that has an output socket with no outgoing cables gets a generic row for the first output socket currently visible on its card (`presentSocketKeys`, [[stores]] § Node-keyed stores in brief), ensuring hidden mode-specific sockets never appear; unrendered cards fall back to their first declared output.

- **Excluded internal members:** Members whose outputs feed only other members inside the same group are hidden without a readout row. Members already emitted in pass 1 (a Display and its FC hop) are skipped in later passes.
- **Pinned-group readouts:** `groupReadouts()` computes the same readout list for pinned groups without collapsing them (consumed by `PinLayer`), running the same three passes while skipping Conduit bundling and the two pass-2 refinements. The three passes in `recomputeGroupCollapse` and `groupReadouts()` must remain synchronized.
- **Tests:** `groupCollapse.test.ts` verifies that Display-to-FC hops work through unabsorbed docked FCs (displaying the Display with the FC's `out` value), a Display read through a member FC shares its pill with direct outbound cables, and unwired leaf rows select the first shown output rather than the first declared output.

## Camera targets across collapsed groups

`flyToNode.ts` handles every "go to node" navigation request—from the Pins HUD, Alerts HUD, cable inspector, and Presentation—and routes to the composite drill-in camera when the target node belongs to an open composite.

- **Resolving a visible target (`resolveVisibleTarget`):** Because a node hidden inside a collapsed group has no visible DOM element at the collapsed card's position, framing it directly would jump to a stale coordinate near (0, 0). Before framing, `resolveVisibleTarget` walks upward from the target node to its enclosing group until it reaches a visible node, and `flashNode` highlights that same resolved group card.
- **Sizing collapsed groups (`frameSize` and `collapsedAwareNodesRect`):** `zoomAt` measures each framed node via `frameSize`, checking React Flow's measurement first, the live DOM element second, and stored `width` / `height` last (since a collapsed group still stores its expanded dimensions). Collapsed groups are also passed to `zoomAt` as sizeless ID-only references so even the fallback tier cannot frame them at their expanded size, whereas plain nodes pass the full node object. The minimap reads directly from React Flow's node set (colored by `minimapFillForNode`), and `NavMenu`'s fit-all calculation uses `collapsedAwareNodesRect` to apply the same collapsed sizing.
- **Tests:**
  - `groupCollapse.test.ts` verifies that flying to a hidden docked FC resolves to its enclosing group card.
  - `surfaceReviewPins.test.ts` verifies that `frameSize` prioritizes React Flow's measurement over declared stored dimensions.
