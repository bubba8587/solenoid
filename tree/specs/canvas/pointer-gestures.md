---
aliases: ["Pointer gestures"]
tags: [spec, canvas]
---
<!-- [[B20]] mobileFriendly, [[B3]] sameNodeEverywhere, [[C52]] visibleSelection -->

# Spec: Pointer gestures

Serves [[B20]] mobileFriendly and [[B3]] sameNodeEverywhere. This spec defines the mechanics of canvas pointer input: which listener handles each gesture, which DOM event phase it binds in, how fingers are distinguished from mice and pens, and how both canvases share one gesture wiring. [[touch-gestures]] is the companion inventory of what every gesture does on each device.

## The ordering rule

Pinch listens in the capture phase and cannot be vetoed, while pan and node drag listen in the bubble phase and can be vetoed ([[touch-gestures#Standing rules]]). Both phase assignments are load-bearing and depend on React Flow binding its handlers in the bubble phase; if React Flow ever moves them to capture, this ordering contract must be redesigned.

```mermaid
flowchart TD
    ev["a pointer or touch event"] --> cap["capture phase, on the canvas wrapper:<br>the pinch, wheel zoom, card pan, lasso"]
    cap -->|"two fingers: consumed here,<br>no stopPropagation can hide them"| zoom["the camera moves"]
    cap -->|"anything else"| ctl["a control inside a card<br>(slider, dial, text field)"]
    ctl -->|"may stop it"| stop["no pan, no drag"]
    ctl -->|"lets it bubble"| bub["bubble phase: React Flow's<br>node drag and pane pan"]
```

React Flow's node drag (`d3-drag`) and pane pan bind in the bubble phase on node and pane elements. Because pinch listens in capture on the canvas wrapper, it receives every two-finger move first and consumes it, so no child component calling `stopPropagation` can block zoom. Inner controls (sliders, dials, text fields) can still stop pointer events to prevent panning or card dragging without special handling to keep pinch working.

## Pinch

- **Code:** `installFlowPinch` in `flow/flowPinch.ts`.

Pinch binds in the capture phase on the canvas wrapper using touch events rather than pointer events, because only touch events reliably enumerate every active finger (matching how d3 listens).

1. A `touchstart` with exactly two touches arms the gesture and records the initial finger distance, midpoint, and viewport. If the two touches share the exact same coordinates (distance 0, such as a palm or a stylus beside a finger), pinch does not arm because dividing by zero would produce a `NaN` camera.
2. While armed, each two-touch `touchmove` calls `preventDefault` and `stopImmediatePropagation` so React Flow's bubble handlers never receive it, and updates the viewport directly:
   - The new zoom equals the start zoom times the ratio of current to start distance, bounded by `boundZoom` without snapping to zoom steps so scaling tracks the fingers smoothly (any non-finite ratio clamps to `MIN_ZOOM` or `MAX_ZOOM` rather than producing `NaN`).
   - The world point under the starting midpoint stays pinned under the fingers as the viewport pans with the midpoint.
3. A third finger disarms the gesture.
4. When fewer than two touches remain (`touchend` or `touchcancel`), the gesture ends.

- **Preventing accidental selection:** Because the first finger may land on a card before the second touch identifies a pinch, ending a pinch installs a 400 ms capture-phase click guard that swallows clicks. Preventing the click up front avoids a visible select-and-deselect flicker.

## Zoom steps

- Discrete zoom actions (wheel notches, the zoom pill, keyboard shortcuts) snap to 10% increments so the zoom readout stays clean and steps stay repeatable.
- Every fit frames the part of the canvas the app's bars leave clear (`visibleInsets` for Fit all, `chromeOver` in `zoomAt.ts` for the load fit and framing a card), so an opened document's top row is never under the toolbar.
- Fit actions (Fit all, load fit, framing a card) use the exact zoom needed to fit without snapping to the grid, because rounding a fit down to a step would waste up to a third of the screen at 30% and half at 20%.
- Pinch zooms smoothly without snapping while the fingers move, and the next discrete zoom action after a pinch or fit rounds back onto the step grid ([[touch-gestures#Standing rules]]).
- Both `MIN_ZOOM` and `MAX_ZOOM` lie on the step grid. **Reopen if:** The step size should scale with the zoom level.

Tests: `viewPresets.test.ts` checks that `clampZoom` snaps to the nearest step within range, `boundZoom` bounds without snapping (and never returns `NaN` for non-finite input), and both bounds lie on the grid.

## Wheel zoom

- **Code:** `installWheelZoom` in `flow/flowWheel.ts`; curve helpers in `viewPresets.ts`.

Wheel zoom listens in the capture phase on the canvas wrapper as the sole wheel zoom path; React Flow's `zoomOnScroll` is disabled.

- Only wheel events over `.react-flow` zoom the canvas; the minimap zooms itself, and panels and inspectors lie outside the pane.
- Each wheel event scales an unsnapped virtual zoom by `wheelZoomDelta` and snaps the applied value with `clampZoom`, allowing smooth trackpad glides of tiny deltas to accumulate to the next step instead of rounding back to the current step ([[#Zoom steps]]). Any other zoom path (the zoom pill, a fit, a pinch) resets the virtual zoom.
- The world point under the cursor stays pinned during zoom.

**The curve** (shared by every surface):

- `wheelZoomDelta` normalizes wheel deltas to pixels (16 px per line, 400 px per page), multiplies by `−ZOOM_SCALE` (0.0028), and caps the result at ±`ZOOM_STEP_CAP` (0.24), yielding new scale `k × (1 + delta)`. The gentler per-pixel slope lets trackpad scrolling glide smoothly while the higher cap keeps mouse notches responsive.
- Scale stays between `MIN_ZOOM` (0.1, below which the dot grid disappears and cards shrink to specks) and `MAX_ZOOM` (where a card fills the viewport).
- `boundZoom` clamps without snapping for pinch and fits.
- `clampZoom` clamps and snaps to the nearest `ZOOM_SNAP` step (0.1), landing every discrete zoom (wheel notch, zoom pill, or shortcut) on a 10% step and returning to the grid after a pinch or fit.
- Fits bound without snapping and apply the full camera at once via `View.setCamera`, because `View.zoom` snaps.

## One finger on a card

- **Code:** `installTouchCardPan` in `flow/flowTouchPan.ts`.

Card pan listens in the capture phase on the canvas wrapper ([[touch-gestures#Standing rules]]). On touch input, a one-finger drag starting on an unselected card or group pans the canvas so dense graphs still leave panning surfaces available, while a selected node drags (giving touch users a tap-to-select, then drag workflow). Mouse and pen keep single-motion select-and-drag. This rule keys on the event's `pointerType` rather than the device class.

```mermaid
flowchart TD
    p["a press on the canvas"] --> kind{"its pointerType"}
    kind -->|"mouse or pen"| rf["React Flow: select and drag<br>in one motion"]
    kind -->|"touch: count fingers"| n{"how many<br>fingers down?"}
    n -->|"two"| pinch["the pinch zooms"]
    n -->|"one"| on{"on an unselected card,<br>not on a control?"}
    on -->|yes| pan["the canvas pans;<br>a tap still selects"]
    on -->|"no: a selected card"| drag["the card drags"]
    on -->|"no: empty canvas"| pane["the pane pans<br>(the lasso in touch-select mode)"]
```

**Claim test:** A press belongs to card pan when both conditions hold:

- The target lies inside a `.react-flow__node` that lacks `.selected` (React Flow stamps `.selected` synchronously, making it reliable at `pointerdown`).
- The target is not inside a discrete control matching `button, select, .react-flow__handle, [data-socket-key], .sol-rf-grip` (keeping resize grips active).
- Text fields do not veto card pan: a tap focuses the field, while a drag starting over the field pans the canvas.

**Claimed press lifecycle:**

1. A single-touch `touchstart` stops propagation so `d3-drag`'s bubble-phase `touchstart.drag` on the node never fires. Stopping `pointerdown` alone would let node drag keep running—hidden in pan mode because viewport pan cancels the flow-coordinate delta, but visible as soon as panning turns off in select mode.
2. A touch `pointerdown` with no other finger down stops propagation so React Flow's node drag never starts, and records the starting point and viewport.
3. Each `pointermove` for that pointer pans the viewport by the finger's offset from the start point at the start zoom.
4. `pointerup` or `pointercancel` ends the pan.

None of these handlers call `preventDefault`, so a short tap still dispatches `click` and selects the card. If a second finger lands mid-drag (`touchCount()` reaches 2), card pan releases and `installFlowPinch` takes over.

## Touch-select mode

`touchSelectStore` toggles a touch-friendly multi-select mode, replacing Shift (lasso) and Ctrl (accumulate selection) on phones without modifier keys. While touch-select mode is active:

- React Flow's `multiSelectionActive` store flag stays `true` on coarse-pointer devices so every tap adds a card to or removes it from the selection like Ctrl+click.
- `panOnDrag` turns off because the prop evaluates `!(IS_COARSE && touchSelect)`.
- A one-finger drag on empty canvas draws a lasso without requiring Shift ([[#The lasso]]).
- Card pan stops claimed presses on unselected cards without panning or dragging, letting the subsequent `click` toggle the card's selection.

## What counts as a finger: the census

- **Code:** `pointerGesture.ts`.

`pointerGesture.ts` maintains a global census of active contacts as a module singleton. It attaches window-capture listeners (`pointerdown` adds, `pointerup` and `pointercancel` remove) on import—the only position that is global, impossible for child elements to swallow, and active on the very first frame before any surface mounts.

- Any contact whose `pointerType` is neither `mouse` nor `pen` counts as a finger, ensuring a resting stylus never becomes the second contact of a zoom. An unknown or missing `pointerType` counts as touch because only digitizers omit it.
- `touchCount()` returns the active finger count, and `isPinching()` returns `true` at two or more fingers (one finger pans, and lifting a finger releases the pinch). Every gesture that yields to pinch reads these helpers rather than counting raw pointers directly.
- Two backstops prevent missed `pointerup` events from stranding stale contacts: a new primary touch (`isPrimary`) drops all other listed fingers while leaving held mice and pens alone, and a bubble-phase window `blur` listener empties the census (`resetPointerCensus`; capture phase would catch individual element blurs).

Tests: `pointerGesture.test.ts` checks two-finger pinch detection, lifting and re-arming, mouse and pen exclusion, unknown pointer types counting as touch, canceled contacts dropping out, primary touches clearing stranded fingers while leaving mice and pens intact, and window blur emptying the census.

## The lasso

- **Code:** `installLassoSelection` in `canvasLasso.ts`.

The lasso binds a capture-phase `pointerdown` listener on the canvas wrapper so React Flow's pane never intercepts a lasso press.

- **Starting:**
  - A primary-button press starts a lasso when Shift is held, or without Shift while touch-select mode is active; any other press falls through to pane panning.
  - A second contact, or a press while a lasso is already active, cancels the lasso unapplied and lets the event pass unstopped so pinch takes over ([[touch-gestures#Standing rules]]). This check runs before card containment so a second finger landing on a card still yields to pinch.
  - A press inside any card never starts a lasso, keeping socket cable drags intact. Containment checks live DOM elements (`view.nodeElement(id).contains`) rather than CSS class checks, which can silently miss some roots.
  - On desktop, the press stops propagation so the pane does not pan under the lasso; in touch-select mode it does not stop propagation so pinch can still observe the first finger.
- **Drawing:**
  - Card rectangles are read once at lasso start (avoiding per-frame O(N) reflows while the lasso owns the pointer), excluding cards hidden in collapsed groups or receded by isolate so the lasso reaches only visible cards ([[C52]] visibleSelection).
  - Each `pointermove` at least 3 px from the previous point appends a vertex. Winding direction picks the AutoCAD-style selection rule: clockwise (positive signed area in screen coordinates) is a crossing lasso, and counterclockwise is a window lasso.
    - A **window lasso** selects a card when all four of its corners lie inside the polygon.
    - A **crossing lasso** selects a card when any corner lies inside, when the polygon lies wholly inside the card, or when any lasso edge crosses the card's box.
  - The outline updates on every move while selection matching coalesces to once per animation frame. Unchanged match sets skip re-selection so selected cards do not re-render unnecessarily.
  - Any of five interruptions ends a lasso unapplied, clearing its outline and releasing `lassoActiveStore` (which pauses HTML-in-Canvas layer rebuilds): a mid-drag pinch, a `pointercancel`, window blur, Escape, or surface unmount.
- **Releasing:**
  - Release flushes the last pending frame and matches cables once (sampling every cable path per frame would be too expensive). Each `.solenoid-cable-hit` path is sampled roughly every 12 screen px (capped at 64 samples so very long cables stay cheap), ribbons are judged and selected as whole units, and ghost cables are skipped. Crossing lassos match cables with any sample inside; window lassos match cables with every sample inside.
  - Because the stopped `pointerdown` still emits a `click` on release that would clear React Flow's selection on the pane, the lasso swallows that one trailing click.

Tests: `canvasLasso.test.ts` checks that `pointercancel`, window blur, Escape, and surface unmount each cancel a lasso unapplied.

## Pens and palms

Solenoid implements no palm rejection ([[touch-gestures#Standing rules]]). A pen behaves purely as a precise pointer: it never counts toward a pinch, and it keeps single-motion select-and-drag like a mouse.

## Tablets

`isMobile()` returns `false` on tablets (for example, iPadOS sends a desktop user agent by default; see `coarse.ts`), so tablets use desktop chrome. Because the gesture model keys on `pointerType`, touch input on a tablet still behaves identically to a phone: one finger pans over unselected cards (tap then drag to move), and two fingers pinch-zoom anywhere on the canvas.

## Both canvases wire the gestures once

Both the main canvas (`FlowCanvas`) and the composite drill-in (`FlowCompositeOverlay`) render the same `FlowSurface` ([[B3]] sameNodeEverywhere). `FlowSurface` installs `installFlowPinch`, `installTouchCardPan`, `installWheelZoom`, the lasso, context menus, and keyboard handling on its wrapper. Static surfaces (`hooks.staticView`, used by landing scenes) install none of them. Wiring any gesture inside a single host instead of `FlowSurface` would leave the other canvas silently missing that behavior.

## Locking

Canvas locking combines CSS and React Flow props, applied consistently across both surfaces:

- The wrapper receives `.solenoid-canvas--locked`, which applies `pointer-events: none !important` to node chrome, group chrome, and cable hit paths (`canvas.css`). Presses and wheels pass through to the pane so pan and zoom stay active while wiring, selection, and editing are blocked. Because keyboard focus ignores `pointer-events`, locking also blurs any focused field inside a card or group (committing its draft like any blur) and immediately re-blurs any subsequent Tab focus landing inside one.
- The surface sets `nodesDraggable`, `nodesConnectable`, and `elementsSelectable` to `!locked`.
- The Add menu cannot open while locked—via the `A` key, the menu bar, pane right-click, or a dropped cable—and `[` / `]` rotation and `Ctrl+Shift+G` are blocked alongside the other edit keys listed in the surface contract's lock gate.

Both surfaces must keep `.solenoid-canvas--locked` so a locked drill-in cannot leave fields or sockets editable. Keyboard lock rules are specified in [[canvas-interactions#The canvas keyboard]], and view-only context menus in [[canvas-interactions#Context menus]].

Per-group position locking is finer-grained: `toFlowNodes` emits `draggable: false` for a group with `lockedPosition` (a per-node setting overrides board-wide `nodesDraggable`), and `syncTopology` compares `draggable` so toggling the lock re-projects the node. Resize grips remain active on locked groups because they use a custom grip rather than React Flow node dragging.

## Opt-out classes

- **Code:** `.nowheel` (`scrollsInDirection`) and `.ownwheel` in `flow/flowWheel.ts`; `.nokeys` in `canvasKeyboard.ts`.

Figures that own scrolling, zooming, or keyboard navigation place these classes on their root so canvas gestures yield inside them:

- **`.nowheel`:** `installWheelZoom` allows the wheel to scroll the element instead of zooming only when some ancestor between the target and the `.nowheel` root can actually scroll in the wheel's direction (`scrollsInDirection`). A `.nowheel` container with nothing to scroll still zooms the canvas.
- **`.ownwheel`:** Self-zooming figures such as the US Map carry this class on their root. `installWheelZoom` yields to `.ownwheel` while the card is selected and zooms the canvas when unselected, preventing a figure passed under the cursor from trapping canvas zoom; the figure's own listener performs the same check. Outside the canvas (popups, Displays, Reports), the figure always handles the wheel.
- **`.nodrag`:** React Flow's built-in class that stops a press from starting a node drag. Any control dragged inside a card (pads, handles, painted grids) must carry `.nodrag` on the interactive element because React Flow's native drag listener on the card wrapper fires before React's root listener, making React `stopPropagation()` too late. `sourceInvariants.test.ts` fails any component that captures the pointer without `.nodrag` (apart from a named allowlist of non-card surfaces).
- **`.nokeys`:** The keyboard counterpart to `.nowheel` (`canvasKeyboard.ts`). The canvas keyboard handler returns early for any key whose target has a `.nokeys` ancestor so grid arrow keys and letters do not nudge nodes, open the Add menu, or run Tidy. `F9` still recomputes, matching its behavior under modals, while presenting, and while drilled in.

The Gantt figure's tree grid (`role=treegrid`) uses `.nowheel`, `.nodrag`, and `.nokeys`, while single-`<svg>` charts need none of them.

Tests: `surfaceReviewPins.test.ts` checks that a non-scrollable `.nowheel` body lets wheel zoom pass through while a scrollable one retains it.

## Stopping a press inside a card

- **Code:** `stopDragStart` in `coarse.ts`.

`stopDragStart` decides whether a single-finger drag starting on an inner element belongs to that element or pans the canvas: on desktop it stops `pointerdown` propagation so a click cannot start a node drag, while on mobile (`IS_MOBILE`) it lets `pointerdown` bubble so touch panning can start over the element. Read-only node chrome and single-line inputs use `stopDragStart`.

Every card also stops presses on its own controls in the capture phase (`NodeCard`, by `cardStopsPress` in `nodePress.ts`), since the node drag listener is native and would run first. A field stops both `pointerdown` and `mousedown`. A button stops only `mousedown`, which is where the drag starts, and hears its own `pointerdown`: a hold on a type button and a sweep across Timeline's tiles start on it. The chevron stops neither. Tests: `nodePress.test.ts`.

Three categories of controls keep an unconditional `stopPropagation` instead:

- Dragged controls that own the pointer (sliders, dials, the Conduit, group bodies, resize handles).
- `<textarea>` and contenteditable elements that own scrolling and text selection.
- Native popup controls (`<select>`, `LazySelect`, and `<input>` of type `color`, `date`, or `file`), preventing both accidental card drags and unintended pans from small controls.

In addition, `FlowSurface` shields every editable field from node dragging by stopping `mousedown` and `touchstart` in the capture phase on its wrapper whenever the target is an `input`, `textarea`, `select`, or contenteditable element (`d3-drag` listens on the node wrapper and only filters `.nodrag`, so dragging to select text would otherwise drag the card). Focus and native text selection remain unaffected as browser default actions, and pointer events still bubble so touch card pan works from a text field.

None of these stops interfere with pinch because both the contact census and the pinch listener run in the capture phase.
