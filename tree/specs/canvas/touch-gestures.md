---
aliases: ["Touch gestures"]
tags: [spec, canvas]
---
<!-- [[B20]] mobileFriendly -->

# Spec: Touch gestures

Serves [[B20]] mobileFriendly. This spec inventories what every pointer gesture does on each device configuration and where it is handled. Listener mechanics (event phases, finger census, and claim tests) are specified in [[pointer-gestures]].

Some gestures arise indirectly from browser event plumbing rather than explicit handlers. For example, long-pressing empty canvas to add a node relies on the browser synthesizing a `contextmenu` event, so no code mentions "long-press". This inventory documents every gesture explicitly; any change that adds, removes, or re-gates a gesture must update this spec in the same change.

## Device configurations

- **File:** Device flags are defined in `coarse.ts`. Code must derive from these flags rather than duplicating media-query or user-agent checks. Because `isTablet()` is derived from `isMobile()` rather than sniffed independently, a device is never both mobile and tablet, and coarse-pointer devices are always one or the other.

| Flag | Definition | Interaction model |
|---|---|---|
| `IS_COARSE` | `(pointer: coarse)` matches | Touch-primary layout with enlarged hit areas and touch actions in a bar. |
| `IS_PHONE` | `IS_COARSE` and a mobile user agent | Identifies phone hardware and determines whether rotation can switch the interaction model. |
| `isMobile()` | `IS_PHONE` held in portrait, evaluated live (mirrored to `html.is-mobile` by `main.tsx`; `useIsMobile()` in renders) | Mobile interaction model with selection-gated nodes and the Bottom bar. |
| `isTablet()` | `IS_COARSE` and not `isMobile()` | Desktop interaction model with touch actions in the Top bar; phones rotated to landscape use this mode ([[layout-chrome#Phones in landscape]]). |

```mermaid
flowchart TD
    d["the device"] --> c{"pointer: coarse?<br>(IS_COARSE)"}
    c -->|no| desk["desktop: mouse and pen"]
    c -->|yes| ph{"a mobile user agent?<br>(IS_PHONE)"}
    ph -->|no| tab["isTablet(): the desktop model,<br>touch actions in the top bar"]
    ph -->|yes| por{"held in portrait?"}
    por -->|yes| mob["isMobile(): selection-gated nodes,<br>the bottom action bar"]
    por -->|"no: landscape"| tab
```

Choosing "Request desktop site" changes the user-agent check, allowing a phone user to opt out of the mobile model. Features that should switch with "Request desktop site" must never gate on `IS_COARSE` alone.

## Standing rules

Breaking any of these invariants degrades touch or mouse gestures silently:

- **Input type over device class:** Gestures follow the active pointer type rather than the device category. A finger dragging an unselected node pans the canvas, whereas a mouse or pen selects and drags it in one motion.
- **Pinch priority:** A two-finger pinch always zooms the canvas regardless of where the fingers start, and no element underneath may block it. Panning and dragging yield to controls that claim the touch ([[pointer-gestures#The ordering rule]]).
- **Capture vs. bubble phases:** `pointerGesture.ts` tracks active touches via window-capture listeners so no component calling `stopPropagation` can hide a contact. `isPinching()` (two or more fingers, excluding mouse and pen) is the sole definition of an active pinch. Code must never count raw pointers manually or move pan and drag listeners to the capture phase, because pan and drag are intentionally vetoable by child controls ([[pointer-gestures#What counts as a finger: the census]]).
- **No palm rejection:** Solenoid is a precision graph editor where users do not rest palms on the canvas, and a resting stylus deliberately does not count toward a pinch.
- **No touch selection on pointerdown:** Touch selection occurs on the tap's click event rather than on pointerdown, because an initial press may become a pan or pinch. A click firing within 400 ms after the last finger of a pinch lifts is suppressed by `flowPinch`'s click guard. A one-finger drag on an unselected card pans via `flowTouchPan.ts`, and a one-finger drag on any cable (selected or unselected) also pans: React Flow marks selectable cables `nopan` and touch adjustment snaps nearby touches onto a cable's wide hit stroke, so without this handling a pan starting near a cable would stall. Tapping a cable still selects it.
- **Mobile selection gating:** Under `html.is-mobile` (`socket.css`), every descendant of an unselected node, Conduit, group, or Note is pointer-inert so pan and pinch take precedence, while the card itself remains tappable to select it. An expanded group is the single exception whose full box is not a tap target: its interior is working canvas ([[react-flow-surface-contract#An open group's interior is working canvas]]), so only its header and edge bands accept taps. While a cable is being dragged (`--cabling`), all sockets become active targets regardless of selection. No resize grip is active on an unselected card, preventing touch adjustment from snapping a nearby pan onto an inner grip.
- **No zoom on double-click:** Both canvas surfaces pass `zoomOnDoubleClick={false}`. Cable double-clicks are detected from the click event's `detail` count inside `onClick` (`FlowCableEdge.tsx`) so the check runs before single-click selection toggling. Adding new double-tap gestures is discouraged in favor of single taps or long-presses.
- **Selective drag suppression (`stopDragStart`):** Defined in `coarse.ts`, `stopDragStart` stops `pointerdown` on desktop for read-only node chrome and single-line fields so clicking them cannot start a node drag, while letting `pointerdown` bubble on mobile so a pan can start over them. Drag-interactive controls and textareas retain an unconditional stop.
- **Commit before cabling:** Starting a cable drag blurs any focused input field (`onConnectStart` in `FlowSurface`) so an in-progress edit commits before the cable connects.

Tests: `pointerGesture.test.ts` verifies the finger census and `isPinching`.

## The inventory

### Canvas (empty space)

| Gesture | Config | Action | Where |
|---|---|---|---|
| One-finger or left-mouse drag | all | Pans the canvas. | RF pane drag (bubble, vetoable); on an unselected card, `flowTouchPan.ts` |
| Shift + left-mouse drag; one-finger drag in touch-select mode | all | Draws a lasso; clockwise selects intersected items, and counterclockwise selects enclosed items. | `canvasLasso.ts` (wrapper capture) |
| Two-finger pinch | touch | Zooms the canvas within zoom bounds without snapping mid-pinch. | `flowPinch.ts` (wrapper capture), `pointerGesture.ts` |
| Lift one finger of a pinch | touch | Continues panning smoothly with the remaining finger from its current position without jumping, dragging, or selecting. `flowPinch` retains ownership until all fingers lift because React Flow's zoom and node drag never saw the pinch movement and would otherwise resume from the first finger's landing point; the click guard starts from the final lift so lifting the remaining finger over a card does not select it. | `flowPinch.ts` |
| Wheel, or Ctrl + wheel trackpad pinch | mouse | Zooms proportionally with a per-step cap. | `flowWheel.ts` and `wheelZoomDelta` (`viewPresets.ts`) |
| Tap or click | all | Clears active cable, standoff, and endpoint selections. | `onPaneClick` in `FlowSurface.tsx` |
| Long-press (touch) or right-click | all | Routes to the matching context menu: empty canvas opens the Add menu, a socket (snapped within 11 px) opens the socket menu, a cable opens the cable menu, and a node opens the node menu headed by the node's catalog one-liner (providing touch access to the header tooltip). Suppressed completely while Isolate is active, and bypassed over focused editable fields so the browser's native menu opens. | `canvasContextMenu.ts` (single native `contextmenu` handler; touch long-press is synthesized by the browser with no custom timer) |
| Double-tap or double-click | all | Does nothing, matching the standing rules. | RF props |

Non-gesture ways to add a node are the Bottom bar's ➕ button, the `A` key, and Insert ▸ Add node….

### Nodes

| Gesture | Config | Action | Where |
|---|---|---|---|
| Tap (released within slop) | touch | Selects the node via the tap's click event. | RF click selection and `flowTouchPan.ts` |
| Drag on a card | mouse; touch only when selected | Moves the node along with any other selected items. | RF node drag (d3, bubble) |
| Stationary tap on the header label (within `HEADER_TAP_SLOP`, 4 px) | all | Enters inline editing for the Header label. | `nodeKit.tsx` |
| Tap the chevron (within slop; dragging passes through to node drag) | all | Collapses or expands the node. | `NodeCard.tsx` |
| Re-expand a square-collapsed Sparkline | all | Uses the chevron revealed on hover or selection (on touch, one tap selects to reveal the chevron and a second tap expands it); `NodeCard`'s `onDoubleClick` fallback also works with a mouse. | square-collapse rules in `nodeCard.css` |
| Drag the resize grip | all (on mobile, only when selected) | Resizes the card. | `ResizeHandle` |
| Drag a text field's grip | all (on mobile, only when selected, so an unselected grip cannot catch a nearby pan via touch adjustment) | Resizes the field; dragging sideways on Text and Value Input widens the card. | `FieldResizeGrip` |

### Sockets and cables

| Gesture | Config | Action | Where |
|---|---|---|---|
| Drag from a socket | all (mobile: on a selected node, or on any socket while `--cabling`) | Picks up and drops a cable. | RF Handle drag (`FlowSocketHandle`, `onConnect` in `FlowSurface`) |
| Hover the dot (300 ms intent) | mouse | Shows the Frame-input example hint for an unwired Frame input. | `NodeSocket.tsx` and `frameHint.ts` |
| Hover the dot (400 ms intent) | mouse | Shows a Value peek (`SocketValuePeek`, the frame-hint layer's second payload kind) as a scaled-down Display beside an output socket or wired input. Leaving the dot, scrolling the wheel, or picking up a cable dismisses it, and it never displays alongside the example hint. Desktop only (touch has no hover), and armed only when the value renders as a summary chip (`isChipSummaryPeek`: a Frame, Cube, table, list, chart, diagram, or LAMBDA), since scalars, text, and errors already appear in full on the card. An output peeks its cached value, a wired input peeks its source's formatted output, and an unwired input has nothing to peek; while open, the dot's native type tooltip is suppressed. | `NodeSocket.tsx`, `frameHint.ts`, and `FrameHintLayer.tsx` |
| Tap the input row | touch | Shows the Frame-input example hint, dismissed on the next tap or after 4 s. The dot itself intentionally does not trigger the hint because touching the dot starts a cable drag that captures the pointer before release, and the dot shrinks to a few pixels at overview zoom. | `MeasuredSocketRow` / `FrameHintLayer` |
| Long-press a socket | touch | Opens the socket context menu. | `canvasContextMenu.ts` |
| Touch hit areas | coarse | Inflates socket dot targets to roughly 28 px, except on Conduits where targets stay compact so the body remains grabbable. While cabling, every socket target expands further (from a −8 px to a −14 px inset on coarse pointers). | `socket.css` |
| Click or tap a cable | all | Selects the cable; clicking a ribbon selects it as one entity. | `flow/FlowCableEdge.tsx` |
| Double-click a cable | mouse | Selects the entire cable run using the click event's `detail` count rather than `onDoubleClick`. | `flow/FlowCableEdge.tsx` |

Tests: `frameHint.test.ts` verifies that the hint layer displays only one payload at a time (either an example hint or a value peek) and that a new payload replaces the previous one. The hint payload contract is defined in [[node-classes]].

### Drawn cables: the armed draw tool

- **File:** The capture overlay is implemented in `components/DrawnCableCapture.tsx`.

The draw tool is modal: while armed, a full-window sheet overlays the canvas pane and replaces the standard canvas gestures until disarmed. Because the sheet is a sibling of the pane, it handles camera panning directly. Finishing a cable disarms the tool and selects the newly created cable.

| Gesture | Config | Action | Where |
|---|---|---|---|
| Tap or click | all | Places a control point when release stays within `TAP_SLOP`; duplicate taps on the last point are ignored. | `DrawnCableCapture.tsx` |
| One-finger or left-mouse drag | all | Pans the camera without placing a point. | `DrawnCableCapture.tsx` `panBy` |
| Two-finger pinch | touch | Zooms the canvas without placing a point; `flowPinch` listens in capture so it operates through the sheet. | `flowPinch.ts` |
| Double-click | mouse only | Finishes the cable using the click event's `detail` count; the first click places the final point. | `DrawnCableCapture.tsx` |
| Right-click | mouse | Finishes the cable on `pointerdown`, because right-clicking does not emit a standard click event. | `DrawnCableCapture.tsx` |
| Undo, Finish, and Cancel buttons | coarse | Provides touch controls at the thumb end of the hint strip, since touch has neither double-tap finish nor an Esc key. | the hint strip |

### Drawn cables: a finished cable

- **File:** Interaction with finished drawn cables is implemented in `components/DrawnCableLayer.tsx`.

| Gesture | Config | Action | Where |
|---|---|---|---|
| Tap the body | touch | Selects the cable via the tap's click event. | `onBodyClick` in `DrawnCableLayer.tsx` |
| Drag the body of an unselected cable | touch | Pans the canvas, treating the unselected cable body as normal pan surface. | RF pane drag |
| Click or drag the body | mouse; touch only when selected | Selects and moves the entire cable (`nopan`). | `DrawnCableLayer.tsx` |
| Drag a point handle | all (handles appear only when selected) | Moves the control point without panning (`nopan`); adding a second finger hands off to pinch zoom. | `DrawnCableLayer.tsx` |
| Tap or click a handle | all | Makes that point active for the angle dial. | `DrawnCableLayer.tsx` |
| Alt-click a handle | mouse | Removes the control point; touch users use the panel's ✕ button instead. | `DrawnCableLayer.tsx` / `DrawnCableInspector.tsx` |
| Double-click the body | mouse | Inserts a point on the nearest span; touch users use the panel's + button instead. | `DrawnCableLayer.tsx` |
| Touch hit areas | coarse | Uses a 40 px hit band along the cable body and an invisible ~44 px ring behind each handle disc. | `DrawnCableLayer.tsx` |

### Chrome (bars and pop-ups)

| Gesture | Config | Action | Where |
|---|---|---|---|
| Touch action buttons | mobile: Bottom bar; tablet: Top bar | Triggers palette, undo, redo, select mode, group, delete, and (on mobile) ➕. Both bars share a single definition per action, differing only in placement and size: undo dispatches a synthetic Ctrl+Z through the canvas key handler and group invokes the `G` shortcut. The palette uses Lucide's terminal glyph (`>_`) because its search also finds nodes, and select mode uses a dashed marquee glyph. | `touchActions.tsx` |
| Swipe the nav pill right | mobile | Tucks the pill (Fit, Lock, Fullscreen) off the right edge, leaving only its left-edge handle visible; tapping the handle or swiping left drags the pill back out. The pill tracks the finger past 8 px of horizontal movement and commits past 40 px (springing back otherwise) without activating the button where the swipe began. State persists per viewer under `solenoid.navTucked`. | `NavMenu.tsx`, `edgeTuck.tsx` |
| Taps in pop-ups and overlays | all | Uses standard UI interaction; `stopDragStart` guards floating chrome positioned over the canvas. | per component |

**The two touch bars must stay in sync.** Because tablets use the desktop chrome without a Bottom bar, they expose the phone's touch actions in the Top bar using identical handlers, glyphs, and disabled states. Both bars (`MobileControls.tsx` and `TabletActions.tsx`) must import every shared handler and glyph from `touchActions.tsx` so they cannot drift silently. The Bottom bar's ➕ Add button is the only extra action and the only glyph it renders directly.

Tests: `touchActions.test.ts` verifies that both bars import all shared actions and glyphs from `touchActions.tsx`, that neither bar re-declares a shared handler, that the Bottom bar draws only the Add button's glyph while the Top bar draws none, and that tablet detection derives from `IS_COARSE` and `!isMobile()`.

This gesture inventory is not machine-verified; it serves as a manual map that must be updated whenever a gesture changes.
