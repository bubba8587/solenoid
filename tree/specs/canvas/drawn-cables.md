---
aliases: ["Drawn cables"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator; covers: src/graph/drawnCables.ts, src/graph/drawnCablePath.ts, src/graph/components/drawnCableLayer.css, tests/graph/drawnCablePath.test.ts -->

# Spec: Drawn cables

Serves [[A1]] visualGraphCalculator. This spec defines free-drawn annotation curves—multi-point paths rendered with the same spline, diagonal, and straight drawers as wired cables inside React Flow's world-coordinate viewport portal (`ViewportLayer`, [[react-flow-surface-contract#World-coordinate overlays]]), matching the standoff overlay architecture. The layer is gated by the main-graph `hooks.drawnCables` hook and owns its own store, exclusive selection, and docked inspector panel.

- **Files:** State stores are in `drawnCables.ts`, pure path geometry in `drawnCablePath.ts`, rendering and interaction in `DrawnCableLayer.tsx` and `DrawnCableCapture.tsx`, styling in `drawnCableLayer.css`, and the docked inspector in `DrawnCableInspector.tsx`.

## Annotation, not wiring

A drawn cable is strictly a visual annotation with no sockets, value, Conduit run, ribbon membership, or participation in graph evaluation. It shares the wired cable path drawers to maintain visual consistency, while remaining independent of `cableShapeStore` (the toolbar's shape selector affects wired cables only). Each drawn cable stores its own style properties:

| Field | Values | Default |
|---|---|---|
| `shape` | spline, diagonal, straight | spline |
| `arrows` | none, start, end, both | end |
| `width` | canvas units; panel presets are Hairline 1.2, Thin 1.8, Medium 2.4, Thick 3.6, Heavy 5.2 | 2.4 |
| `headScale` | arrowhead size multiplier independent of `width`; presets are Small 0.7, Medium 1, Large 1.5, Huge 2.2 | 1 |
| `color` | a palette slot ID resolved to a color at render time | gray |

```mermaid
mindmap
  root(("a drawn cable"))
    ["points: placed by the user"]
      ["angle: an optional pinned<br>heading, 45° steps"]
    ["its own style"]
      ["shape: spline, diagonal, straight"]
      ["arrows: none, start, end, both"]
      ["width, headScale"]
      ["color: a palette slot"]
    ["never: sockets, a value,<br>a ribbon, the engine"]
```

## Stacking

In `drawnCableLayer.css`, the drawn-cable SVG layer renders above all cards (`z-index: 6`), whereas standoffs render beneath the graph (`z-index: -3`).

## Geometry

- **Chained subpath:** The complete curve calls `getCablePath` for each span between consecutive points and chains them into a single SVG subpath by rewriting each subsequent span's leading `M` command to `L` so stroke joins stay continuous.
- **Collinear joint headings:** Every point supplies the same heading to both of its adjacent spans so directional stubs stay collinear and joints never kink. If a point has a pinned `angle`, that value is used; otherwise `drawnHeadings` computes the chord from the previous point to the next (or to the single neighbor at an endpoint) snapped to the 45° grid. A degenerate zero-length chord (from coincident points) falls back to the previous point's heading, or 0° at the start of the curve, preventing NaN geometry.
- **Arrowheads and stroke pullback:** Arrowheads are closed triangular SVG paths rather than SVG markers, scaled about their tip (which lies exactly on the endpoint) so changing `headScale` never shifts the marked point. The start arrowhead points outward from the start of the run. `ARROW_LEN` (10) stays shorter than the drawers' `DIR_LEAD` (14) so the directional stub remains visible behind the arrowhead. The main stroke pulls back from each arrowed endpoint by the arrowhead length (capped at half the end span) so thick strokes and round caps do not bleed through or poke past the triangle tip.
- **Tests:** `drawnCablePath.test.ts` verifies empty output below two points, single-subpath chaining, exact start/end/interior point traversal, stroke pullback to arrowhead bases (preserving at least half of short end spans), shared collinear joint headings, coincident-point fallback, 45° grid snapping for derived headings, and arrowhead geometry (none/both, reversed start head, tip anchoring, and tip-centered scaling).

## Per-point heading

`DrawnPoint.angle` is an optional heading override in degrees clockwise from +X (matching `AngleDial`); leaving it unset uses the derived chord heading. Pinned angles are always normalized into `[0, 360)` on write and load so equivalent values such as −90 and 270 serialize identically without creating spurious undo diffs.

- **Active point and dial:** Clicking a point handle or using the inspector panel's point stepper selects the **active point**. The panel's dial displays the active point's live heading (pinned or derived), and clicking Auto clears the pin.
- **45° stepping vs. arbitrary pinned angles:** Dial stepping uses `DRAWN_ANGLE_STEP` (45°, defined in `drawnCablePath.ts` and re-exported from `drawnCables.ts`), matching the 45° snapping grid of derived headings so auto headings align with dial stops. Explicit user-pinned angles are preserved verbatim without snapping, even off the 45° grid.
- **Visual indicator and preservation:** Pinning a heading overrides both adjacent spans at that point (rotating the curve smoothly through the point without kinking) and displays a heading needle on the handle. Both `movePoint` and `translate` spread the point object so dragging preserves pinned `angle` values.
- **Active-point bookkeeping:** The active point index adjusts across point insertions and removals without ever dangling: deleting the active point clears active selection, out-of-range indices are rejected, and selecting another cable clears the active point.
- **Tests:** `drawnCablePath.test.ts` verifies angle overrides (including off-grid angles), pinning and unpinning with `[0, 360)` normalization, heading preservation during drags, active-point tracking across edits, and clearing on cable switch.

## Sizes on screen

Interactive affordances scale to screen pixels while curve artwork scales with the canvas. Handles, hit paths, and heading needles divide their sizes by the live viewport zoom to maintain constant screen dimensions, whereas stroke `width` and arrowheads stay in canvas world units. Handle fill color is passed via the `--handle-ink` CSS custom property because CSS `fill` rules override SVG `fill` attributes.

## Pointer and touch

- **Preventing canvas pan (`nopan`):** Every draggable element—the hit path while grabbable and all point handles at all times—carries the `nopan` class so React Flow's d3 pan handler yields to native mouse and touch drags that React's `stopPropagation` cannot intercept.
- **Touch interaction:** On touch screens, an unselected drawn cable body acts as a pan surface: tapping selects it via click and dragging pans the canvas (touch never selects on pointerdown; [[touch-gestures]]). Dragging a selected cable translates it, and starting a pinch mid-drag aborts the drag.
- **Mouse interaction:** Pressing a cable body with a mouse selects and drags it in one motion. Alt-clicking a handle deletes that point, and double-clicking a cable body inserts a point before the clicked span's target index (from 1 to length − 1).
- **Panel editing controls:** The inspector panel's `+` and `✕` buttons beside the point stepper provide touch-friendly insertion and deletion: `+` bisects the span after the active point (or before it when the last point is active). Deletion never reduces a cable below two points. Style pickers highlight the preset nearest the cable's numeric value so hand-edited saves always map to an active option.
- **Tests:** `drawnCablePath.test.ts` verifies the two-point minimum, interior-only point insertion, whole-cable `translate`, `+` midpoint splitting (including the last-point case), and `nearestOption` snapping.

## Drawing mode

When armed, drawing mode mounts `DrawnCableCapture`, a modal screen-space capture overlay above the canvas pane.

- **Overlay layering and panning:** Because the capture sheet spans the viewport, its `z-index` (4) stays below the Header's `z-index` (6) so the menu bar and toolbar remain clickable. As a sibling of the pane, the sheet implements its own panning: drags pan the canvas, while taps moving less than `TAP_SLOP` (12 px on coarse pointers, 4 px otherwise) place points. Repeated taps at the same coordinates as the last point are ignored.
- **Click placement and pinch zoom:** Points commit in `onClick` rather than pointerdown because `PointerEvent` always reports `detail` as 0, whereas double-click detection requires `onClick`. Pinch zooming continues working through the sheet because `flowPinch` listens in the capture phase.
- **Finishing and canceling:** Pressing Enter, double-clicking with a mouse, right-clicking, or clicking the hint strip's Finish button completes the curve, disarms the tool, and selects the new cable so its inspector opens (double-tap does not finish on touch, and finishing with fewer than two points is a no-op that leaves the tool armed). Pressing Esc or clicking Cancel discards the draft, and Backspace or Undo removes the most recently placed point. `canvasKeyboard` routes keys to the armed drawing tool before the Command Palette or isolate handlers.
- **Dual store notifications:** Cursor tracking runs at pointer frequency, so only the rubber-band preview subscribes to `subscribeCursor`, keeping the toolbar and menu bar from re-rendering on pointer movement. Structural edits notify both cursor and structural subscribers so the preview updates alongside the model.
- **Tests:** `drawnCablePath.test.ts` verifies placing, undoing, finishing, duplicate-tap filtering, ignoring single-point finish attempts, discarding drafts on disarm, isolated cursor notifications, and ignoring clicks while disarmed.

## How to reach it

The sole entry point is Insert ▸ Draw an arrow in the menu bar (labeled Draw Arrow in the phone menu's Insert section), which also populates the Command Palette from the same `menuModel.ts` definition. The menu uses "arrow" rather than "cable" so users do not confuse annotations with data-carrying wiring. No toolbar button or dedicated hotkey is allocated to this tool.

## Selection and editing

- **Exclusive selection:** Drawn-cable selection is mutually exclusive with node, wired-cable, and standoff selection in both directions, and arming drawing mode clears any existing selection.
- **Deletion scope:** On the main canvas, `deleteSelection` removes a selected drawn cable before deleting other items; a composite drill-in's delete scope ignores drawn cables.
- **Undo and autosave (`commitDrawn()`):** Every committed edit calls `commitDrawn()`, which `FlowCanvas` binds to autosave plus `flowHistory.schedule()` so `drawnCables.ts` does not import persistence or history modules. Drawn-cable edits participate in normal undo history with digest labels "Drew a cable", "Edited a drawn cable", and "Removed a drawn cable".
- **Tests:**
  - `drawnCablePath.test.ts` verifies exclusive selection upon finishing a curve (clearing cable and standoff selections) and clearing selection when a selected cable is deleted.
  - `flow/flowHistoryDigest.test.ts` verifies the drawn-cable history digest labels.

## Saving and loading

- **Persistence format:** Drawn cables serialize under `SavedGraph.drawnCables` as a plain pass-through in the text form (`text_form.rs`), since drawn cables reference no nodes. Because JSON saves round-trip through the text form, any field omitted from the text form is not persisted; graphs with no drawn cables omit `drawnCables` completely. Runtime IDs are regenerated on load rather than saved.
- **Lifecycle and validation:** `registerNodeForgetAll` clears the drawn-cable store on graph rebuilds, and the restore tail loads persisted entries. During load, malformed entries are skipped, invalid points are filtered out, entries left with fewer than two valid points are discarded, missing or invalid style fields fall back to defaults, `width` clamps to `[0.2, 40]`, `headScale` clamps to `[0.1, 10]`, and pinned angles normalize to `[0, 360)` (see [[#Per-point heading]]).
- **Tests:**
  - `drawnCablePath.test.ts` verifies serialize/load round-trips, pinned-angle round-trips (leaving unset angles absent), value clamping, skipping malformed entries, and normalizing −90 to 270.
  - `textForm.test.ts` verifies that every drawn-cable field including per-point angles round-trips through the text form, and that empty graphs omit `drawnCables`.

## Known limits

- Moving annotated cards does not automatically move or follow drawn cables.
- Composite drill-ins have no drawn-cable layer because `drawnCables` is a main-graph-only hook, matching the rule that saves bind exclusively to the main graph.
