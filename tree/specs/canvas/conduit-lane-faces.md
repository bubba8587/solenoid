---
aliases: ["Conduit lane faces"]
tags: [spec, canvas]
---
<!-- [[C10]] socketLattice, [[B19]] spreadsheetHabits -->

# Spec: Conduit lane faces

Serves [[C10]] socketLattice. This spec defines the rotation, socket face layout, shared lane geometry, cable exit directions, dynamic expansion, housing visuals, and selection toolbar of a Conduit—a rotatable multi-lane wiring block where each lane pairs an input socket `in_i` on one face with a pass-through output socket `out_i` on the opposite face. The Conduit's outer body box is covered in [[resizable-content-nodes]].

- **Files:** Lane geometry math is in `ribbonCable.ts` (`conduitLaneOffset`, `conduitLanePoint`, `conduitFacePoint`), rendering and toolbar controls in `components/ConduitComponent.tsx`, and node state in `nodes/conduit.ts`.

## Rotation

- **Snapped angle:** `ConduitNode.angle` is measured in degrees clockwise from +X, always snapped to a multiple of 45° and normalized into [0, 360) via `snapConduitAngle`. The constructor applies snapping as well so hand-edited or AI-generated saves stay on the 45° grid, preventing awkward diagonal cable routing.
- **Rotating the block:** The angle changes through the toolbar's angle dial or by pressing `[` (counterclockwise) and `]` (clockwise) on a selected Conduit, calling `rotateBy` in 45° steps that wrap cleanly across 0° and 360°. The component reads `ConduitNode.angle` on every render and subscribes to `conduitAngleStore` so external rotations repaint immediately.
- **Tests:** `nodes/conduit.test.ts` verifies that `rotateBy` steps 45° in both directions with wraparound past 360° and below 0°, and that loaded angles snap onto the 45° grid within [0, 360).

## Faces

A Conduit has **no flip rule**: inputs always lie on the block's local **−x** face and outputs on its local **+x** face, rotating rigidly with the block regardless of angle sign.

In the block's unrotated local coordinate frame:

- **Scale and base dimensions:** Every dimension multiplies by `scale`, which is 1 when expanded and 0.6 when collapsed. Base constants are `CONDUIT_SQ` (10) for each socket square, `CONDUIT_COL_GAP` (1.5) between input and output columns, and `CONDUIT_ROW_GAP` (1.5) between adjacent lane rows.
- **Column centers:** The input column center lies at x = −(SQ + COL_GAP) × scale / 2, and the output column center lies symmetrically at +x.
- **Row centers:** Lane `i` out of `lanes` lies at y = (i − (lanes − 1) / 2) × (SQ + ROW_GAP) × scale, centering the lane stack on the pivot (an even lane count straddles the pivot symmetrically).
- **Rigid rotation:** Each local point rotates clockwise (with +y downward) by the block's angle around the pivot at the center of the body square, preserving distances from the pivot. Each painted socket square also rotates by the same angle around its own center.
- **Tests:** `conduitLaneGeometry.test.ts` verifies half-column symmetry around the pivot, centered lane pitch, input/output mirroring across the pivot, uniform collapse scaling on both axes, and rigid rotation without deformation.

## One lane geometry

`conduitLaneOffset` is the single source of truth for lane geometry: the component paints every socket square from it, and `conduitLanePoint` places every cable endpoint from it so cable tips never drift off their sockets.

- **Center attachment:** Every cable tip terminates at the **center** of its lane square rather than on its rim.
- **Computed rather than measured positions:** Conduit tip coordinates are computed mathematically instead of reading React Flow's stored handle box, which fails for Conduits in two ways: React Flow only re-measures handles on a node version bump (leaving stale geometry after expand/collapse), and its DOM bounding box around a rotated square inflates by up to √2 off-axis.
- **First-frame lane clamping:** Because a newly attached cable can render one frame before the component republishes its updated lane count, lane indices clamp to the last published lane.
- **Ribbon attachment:** `conduitFacePoint` computes a ribbon trunk's attachment point by offsetting from the pivot along the Conduit's angle by the column half-offset for the output or input face ([[cable-rendering-knobs]]).
- **Layout publication (`conduitLayoutStore`):** The component publishes `{ angle, scale, selected, lanes }` whenever any field changes and clears the entry on unmount. Publishing `lanes` and `scale` keeps cable tips and ribbon trunks synchronized across shape changes, while publishing `selected` triggers connected ribbons to separate into individual cables. Whenever `angle`, `scale`, or `lanes` changes, the component also calls `rerenderNode` on the view so React Flow updates its handle drop targets to match the painted squares.

## Cable direction

For all `CONDUIT_MAX_LANES` (8) lanes, the component writes the snapped block angle into `cableAngleStore` for both `in_i` and `out_i`, clearing them on unmount. Output cables therefore depart the +x face along the Conduit's angle and input cables enter the −x face along the same angle, keeping both perpendicular to their faces.

## Lane count and expansion

- **Dynamic lane count:** A Conduit displays one more lane than its highest wired lane index, counted within its own graph (a Conduit inside a composite drill-in counts drill-in cables), with a minimum of one lane so a fresh Conduit always exposes a connectable socket.
- **Proximity and selection expansion:** The block expands when selected or while a cable drag brings the pointer within 140 px of that specific Conduit (evaluated per block so distant Conduits stay compact). During a proximity drag, if fewer than 8 lanes are wired, one extra phantom lane appears to accept the incoming cable.
- **Recomputing on lane changes:** Changes in wired lane count trigger graph recomputation so downstream nodes receive new lanes. Recomputation is skipped during a graph rebuild because the mount effect fires mid-load before the engine is ready and the rebuild runs its own final compute pass afterward.
- **Stacking and lane parsing:** Conduits render behind cables (`z-index: -1` on the node holder) so cables plug in cleanly over the lane squares. `conduitLaneOf(key, side)` parses socket keys like `in_3` or `out_3` to lane index 3 and returns −1 for any non-lane key.
- **Tests:** `nodes/conduit.test.ts` verifies that `conduitLaneOf` extracts valid lane indices and returns −1 otherwise.

## The housing

The Conduit renders like an IDC connector: a gray shell enclosing the rotated grid of lane squares centered on the pivot.

- **Shell geometry:** The shell pads the lane grid by 2 × `scale` (`SHELL_PAD`) on all sides and extends upward to form the grab handle. Its border is 1.25px wide, and its corner radius is the smaller of half its width and 6 × `scale`.
- **Grab handle and pin-1 stripe:** The grab handle ([[resizable-content-nodes]]) spans the shell's full-width top edge with matching top corners, a flat bottom edge, and a 1 px hairline above the grid, shaded one step lighter than the shell to signal draggability. A 3px-tall pin-1 stripe in the accent color, inset 2.5px inside the handle, marks block orientation; it keeps its color regardless of selection and is never red so it cannot be mistaken for an error.
- **Lane squares:** Each lane square acts directly as the socket: type glyphs are hidden, and the square draws a dark pin hole sized to `--socket-size` (set inline to the base size times `scale`) so the painted square coincides with the wrapped React Flow Handle. Its rim uses an inset ring rather than a layout border so the Handle is not shifted 1 px off center.
- **Selection and light mode:** While selected, the housing keeps its neutral gray body, switches its border to the accent color with a soft accent glow, and expands in scale to confirm selection. In light mode, the shell shifts to a lighter gray with a darker rim and mid-gray pin holes so the block does not look like a dark blob against a light canvas.

## The toolbar

While a Conduit is selected, its toolbar appears in the viewport-fixed dock ([[resizable-content-nodes]]).

- **Header and sequence number:** The toolbar header matches a standard card header accented with softened pin-1 red and displays the Conduit's sequence number. A Conduit's default label is `Conduit N` derived from that number ([[add-menu#Naming a placed node]]), assigned on placement or load whenever the label is blank or bare "Conduit". Editing the sequence number commits on Enter or blur ([[B19]] spreadsheetHabits); any number already used by another Conduit in the same graph is rejected via `conduitSeqTaken` and reverted so two Conduits never share a default name. Accepting a new number also updates a default "Conduit N" label and triggers graph recomputation to refresh dependent surfaces.
- **Extend action:** Clicking Extend adds a new Conduit in the same graph at the same angle, positioned 130 px forward along that angle, and wires every used lane `out_i` to the new block's `in_i` (wiring at least one lane).
- **Angle dial:** The angle dial adjusts the Conduit's rotation angle in 45° steps.
- **Tests:** `nodes/conduit.test.ts` verifies that `conduitSeqTaken` detects sequence numbers already held by another Conduit in the same graph.
