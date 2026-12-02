---
aliases: ["Resizable-content nodes"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator, [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]] -->

# Spec: Resizable-content nodes

Serves [[save-format#A save loses nothing quietly]]. This spec defines how nodes with dynamically sized content keep a fixed body box, position their inspector toolbars outside the canvas transform, and restrict pointer hit areas to painted geometry.

- **Files:** Implementation lives in `ConduitComponent.tsx`, `conduit.css`, `flow/flowModel.ts` (`nodeClassName`), and `flow.css`.

Some nodes render content whose dimensions change with live input, such as a slider, a drag, or a growing list. For these nodes, the **node body stays a constant size** (acting as the `offsetParent` its contents position against), while the visible content overflows outside it. Because the body dimensions never change, the node's top-left corner remains fixed as its content changes and never needs recentering.

Any inspector toolbar for a resizable-content node must stay detached from the changing content. The Conduit's toolbar uses `createPortal` to render outside the canvas transform inside a viewport-fixed dock (`.solenoid-conduit-toolbar--docked`), so neither zoom nor content changes move it:

- The docked toolbar is positioned 14 px from the left edge and 15 px above `--chrome-bottom`.
- On desktop, the docked toolbar shifts to 272 px from the left edge while the Navigator panel is open.
- The docked toolbar appears only while the Conduit is selected.

## The Conduit

The Conduit is currently the only node that uses the constant-body pattern.

- **Body and pivot:** The Conduit body is a fixed `CONDUIT_BODY_SIZE` (92) square whose center acts as the pivot.
- **Overflowing geometry:** The housing and lane sockets render relative to the pivot with `overflow: visible`, so absolutely positioned sockets may extend past the body boundary.
- **Collapse scaling:** Collapsing and expanding the Conduit applies a layout scale factor (`0.6` when collapsed, `1` when expanded) directly to every dimension rather than using a CSS transform, keeping socket positions accurate.

**The constant body is a pivot box rather than a hit target.** Because the 92 px square is much larger than the rendered Conduit block, an active hit box of that size would intercept clicks meant for cables, standoffs, and the canvas underneath.

- `nodeClassName` adds `sol-conduit-node` to the React Flow wrapper, and `flow.css` makes that wrapper pointer-transparent with `!important` to override the inline `pointer-events: all` that React Flow sets on every selectable wrapper. The `.solenoid-conduit` root is also pointer-transparent.
- Pointer events land only on painted geometry: the shell shapes, plus the lane squares when the Conduit is expanded. Because `pointer-events` inherits, each interactive descendant explicitly sets `auto`. On mobile, selecting a Conduit also requires tapping its painted shell rather than the surrounding box.
- Collapsed lanes receive the `solenoid-conduit__lane--inert` class, which also disables React Flow's Handle inside each lane. Without this class, the compressed lane squares would cover the entire block and turn every press into a cable drag instead of a node drag.
- The **grab handle** is the shell's top strip, with a height of `HANDLE_H` (12) that ignores the collapse scale. No cable crosses this strip, so the Conduit remains draggable at any lane count or zoom level.

## What not to do

- The node body must never resize to fit variable content, because growing the body shifts the toolbar and top-left position and causes visible jiggle.
- Components must never try to pin the visible center by translating the node inside `useLayoutEffect`. Calling `view.moveNode` updates the model position and schedules a React Flow re-projection on a subsequent render, which makes the node flash out of place for one frame.
