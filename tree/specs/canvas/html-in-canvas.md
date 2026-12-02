---
aliases: ["HTML-in-Canvas gesture layer"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator -->

# Spec: HTML-in-Canvas gesture layer

Serves [[A1]] visualGraphCalculator; its GPU texture constraints are defined in [[#The GPU texture budget]]. This spec defines when the optional HTML-in-Canvas gesture layer activates, its rendering lifecycle, how it captures cards and vector overlays, and how it keeps captures synchronized with live DOM state. The numeric constants below are tuning parameters rather than architectural decisions and may be adjusted whenever new measurements justify a change.

The HTML-in-Canvas layer is an opt-in setting that accelerates panning and zooming on large graphs while keeping live DOM nodes as the default. During a camera gesture, the layer hides React Flow's viewport and paints the graph onto a canvas using captured bitmaps for cards and copied vectors for cables and overlays. At rest, it continues rendering over the real DOM, which remains underneath to receive all clicks, edits, and hovers ([[#The lifecycle]]). The live DOM and this layer are the only two canvas renderers so card markup never has to stay synchronized across a third renderer. Because the layer depends on the WICG HTML-in-Canvas API (enabled by default in Chrome 157 and absent from Firefox and Safari), it remains opt-in so any API change leaves the DOM default intact. This choice would reopen if maintaining the DOM path becomes more expensive than maintaining the canvas layer.

- **Files:** `HtmlCanvasRenderer` is an imperative class mounted and driven by `HtmlCanvasLayer`. Implementation lives in `htmlCanvasRenderer.ts`, `HtmlCanvasLayer.tsx`, `htmlCanvasLayer.css`, `renderMode.ts`, `htmlCanvasSupport.ts`, `zoomSettle.ts`, `rasterAtlas.ts`, and `hicVectors.ts`.

## When it runs

- **Render mode setting:** Render mode `html` (the default is `dom`, and only `html` is persisted) is offered only when `supportsHtmlInCanvas()` (`htmlCanvasSupport.ts`) detects the shipped WICG API: the canvas `content` attribute (Chrome 155 renamed `layoutsubtree` to `content="drawable"`) and `drawElementImage` on the 2D context. That matches Chrome 157+, or Chrome 155–156 behind `chrome://flags/#canvas-draw-element`; older builds expose the pre-155 API and do not offer the option. The feature check is synchronous and cheap, so it runs at startup.
- **Size gate:** Even when render mode `html` is enabled, the layer stays inert until the graph reaches at least `RENDERER_MIN_NODES = 100` DOM units. Each node contributes a coarse weight (`nodeDomWeight` in `nodes/kind.ts`) organized into strictly ordered tiers:
  - Full figures (Chart, Histogram, Sankey, Mermaid, Record, Heatmap, and similar cards) weigh `10`.
  - Tornado cards with inline bars weigh `6`.
  - Small inline figures (Sparkline, Gauge, Chart Builder) weigh `3`.
  - Cards previewing a Frame, table, or Cube grid weigh `2`, as does an SVG Picker (which displays one `<img>` at rest and mounts its inline SVG only on hover, never during pan or zoom when the gate is evaluated).
  - Plain scalar and logic cards weigh `1`.
- **Gate behavior:** Roughly ten full charts or one hundred scalar cards engage the layer; below the gate, native DOM panning is fast enough that capture overhead is unnecessary. Total weight recalculates on bind and on every node addition or removal even while inert so crossing the threshold engages the layer immediately. Setting `window.__hcMinNodes` overrides the threshold live.
- **Both canvases:** `FlowSurface` mounts `HtmlCanvasLayer` on both the main canvas and composite drill-in canvases.

Tests:

- `renderMode.test.ts` verifies that render mode defaults to `dom`, updates on change, and does not notify listeners when set to the same value.
- `nodes/kind.test.ts` verifies the strict ordering of weight tiers and confirms that ten full charts reach the default gate of 100.

## The lifecycle

1. **Build:** Upon engaging, the layer starts in the gesture state (DOM holder hidden, canvas active) so the DOM and canvas never show as a double image. It retries capture every 120 ms until React Flow's viewport container mounts; until then, `view.viewport` is a detached placeholder, so the layer queries it fresh on each retry rather than caching the first reference. Once captured, the layer transitions to idle.
2. **Gesture:** Any camera change (or a held pointer during a gesture) enters the gesture state and adds `solenoid-html-hidden` to React Flow's viewport ("the holder"). That class hides every layer root inside the holder—card wrappers via `visibility`, edge SVGs and portal overlays via opacity—without hiding anything beneath the roots, keeping layout measurable, preserving in-flight drags, and letting the vector snapshot read child visibility accurately ([[#Cables and overlays on the canvas]]). No element stays live DOM during a gesture because any live exception (such as Conduits, ribbons, or standoff bars) runs through a separate rendering pipeline that lags the canvas by one frame on camera changes and flickers during zoom.
3. **Settle:** A gesture finishes on a timer reset by every camera change: 140 ms after a pan, and `DEFAULT_ZOOM_SETTLE_MS = 420` ms after any gesture that changed zoom.
   - Zoom changes require repainting the entire visible DOM at the new raster scale (whereas panning only recomposites), and wheel zooming arrives in discrete notches without a held-pointer signal; a short zoom settle would exit and re-enter the gesture on every notch and trigger repeated repaints.
   - Deployed testing with a 3000 ms settle showed that lengthening the timer further does not eliminate choppy zoom.
   - Setting `window.__zoomSettle` overrides the zoom settle duration live for deployed A/B testing without redeploying; only finite, non-negative numbers are accepted, with invalid values falling back to the default.
4. **Held:** When a gesture settles below `HOLD_ZOOM`, the canvas keeps drawing at rest while the DOM returns muted via opacity (preserving hit-testing) and any selected or focused cards display as live DOM above the canvas. The renderer skips live cards via `setDomLive` so nothing draws twice.
   - `HOLD_ZOOM` defaults to `Infinity`, holding the canvas at every zoom level. Returning to live DOM forces a full-screen repaint at device pixel density on every settle, which degrades repeated short pans on phones even more when zoomed in than when zoomed out.
   - The tradeoff is that unselected cards at rest render from their 2.5× capture ([[#Capture]]), which softens past 100% zoom on screens denser than 2.5×, and unselected cards display no hover state. Re-rasterizing from live elements on settle was rejected because it incurs the same full-resolution repaint cost.
   - Setting `window.__hcHoldZoom` overrides the threshold live (`0.4` restores the previous threshold below which DOM text was unreadable anyway). This default would reopen if capture softness or missing hover states outweigh the panning savings.
5. **Idle:** Above `HOLD_ZOOM` (reachable only with a `__hcHoldZoom` override), the holder restores completely and the canvas clears to transparent. The canvas element itself stays visible while idle because capture requires it to remain rendered.

```mermaid
stateDiagram-v2
    direction TB
    Build: build (retry the capture every 120 ms)
    Gesture: gesture (the DOM hidden, the canvas draws)
    Held: held (the canvas keeps drawing, the DOM muted)
    Idle: idle (the DOM back, the canvas clear)
    [*] --> Build: the size gate crossed
    Build --> Idle: captured
    Idle --> Gesture: a camera change
    Held --> Gesture: a camera change
    Gesture --> Idle: settled at or above the hold zoom (an override only)
    Gesture --> Held: settled below the hold zoom (every zoom by default)
```

- **Canvas stacking:** The canvas host mounts before `<ReactFlow>` at z-index `0`, placing React Flow above it. While the canvas draws (`sol-hic-on` on the surface), React Flow's own background becomes transparent and the DOM backing hides; the canvas draws the background color and dot grid itself using one fill and one unsmoothed pattern fill per frame (`drawBacking`, with the dot centered on a tile pixel so sub-pixel dots never blur away). Backing colors are sampled from the DOM on each build, and theme changes trigger a rebuild. Placing the canvas below React Flow allows selected or focused live cards to render on top of all canvas-drawn groups and cards (whereas mounting the canvas on top at z-index 2 caused canvas drawings to cover live cards), while the muted DOM above the canvas continues receiving all pointer input.
- **Lasso exclusion:** Starting a lasso never enters the gesture state because lassoing does not move the camera and swapping to the canvas would only display a stale snapshot.

Tests: `zoomSettle.test.ts` verifies the default settle time, honors finite non-negative overrides, and falls back to the default for invalid values.

### The GPU texture budget

Any live canvas covered by a full-viewport opaque overlay must stop painting. When a composite drill-in opens, it applies `visibility: hidden` to the covered main canvas, and any future full-viewport overlay must do the same. It must use `visibility: hidden` rather than `display: none` because the covered canvas can still be asked to re-render and re-measure cards while hidden, which requires an active layout box.

The layer never promotes the viewport to its own compositor layer because nothing inside the viewport is visible during a gesture. Mobile browsers do not reliably evict hidden subtrees from raster memory, so a covered canvas retains its layers and textures—doubling GPU memory use on mobile hardware where a single viewport bounding box multiplied by device pixel ratio can already exceed maximum texture size. Tablets run the desktop UI on mobile-class GPUs, where a viewport-sized layer fails tile allocation. The desktop shell's WebKitGTK layer policy follows the same principle per engine ([[layout-chrome#The desktop window frame (the Tauri shell)]]).

## Capture

Each card's live DOM element is cloned into the canvas and captured via the WICG API. Capture continues running while the layer is idle so a current snapshot is always ready for the next gesture.

- **Drawable opt-ins:** The canvas carries `content="drawable"` so the browser lays out its descendants, and each clone wrapper carries `drawable` (without which `drawElementImage` and `captureElementImage` throw). The canvas also sets `aria-hidden` because drawable descendants enter the accessibility tree and would otherwise cause screen readers to read every card twice.
- **Geometry preservation:** Starting in Chrome 155, drawing an element relocates its hit-test box and focus ring to the drawn rectangle. Every draw call therefore passes `preserveElementGeometry: true` so atlas rasters never move live hit boxes to atlas coordinates on screen.
- **Capture padding:** Both the capture box and draw box expand by `PAD` (10 px) on each side to accommodate sockets straddling the card edge. A card's stored `x`, `y`, `w`, and `h` remain its world top-left position and natural CSS dimensions.
- **Clone wrapper layout:** Every clone wrapper is positioned absolutely at the origin and insets the card via padding rather than explicit sizing or positioning, preserving the card's own CSS rules and cloned inline styles. Inside the wrapper, a stand-in div matching React Flow's node wrapper has zero padding, border, and margin so its padding box matches the card's border box where absolutely positioned card chrome anchors.
- **Preserving root `position`:** Clones never override `position`, letting each root's own CSS class govern positioning identically to the live DOM: `.solenoid-node` remains `static` (anchoring chrome to the relative stand-in div) while `.solenoid-note` remains `relative` (anchoring its resize handle to the card). Forcing either value breaks the other root: forcing `static` shifted the Note resize handle by 1.75 px, and forcing `relative` shifted node chrome.
- **Post-clone repairs:** Because `cloneNode(true)` copies only DOM attributes, three repair passes walk the original and cloned subtrees in lockstep (aborting if structure differs):
  - `syncFormState` copies live form properties (`value`, `selectedIndex`, `checked`) and mirrors `<select>` `selected` attributes because the clone may be captured before joining the document.
  - `syncCanvasState` replaces each `<canvas>` in the clone with an `<img>` created via `toDataURL`. Cloned canvases have empty buffers, and nested `<canvas>` elements inside drawable subtrees draw as misplaced slices in Chrome 157 (for example, showing only a heatmap's bottom row), whereas images render accurately. Rasterization waits for image `decoding` to finish so figures are not cached blank; tainted canvases cannot be read and capture blank.
  - `uniquifyIds` rewrites inline SVG `id` attributes and their `url(#id)` references so duplicated IDs do not break SVG paint servers.
- **1× layout, 2.5× raster:** Clones lay out at `REF = 1` (true CSS size) because laying out clones at a larger scale via CSS `zoom` rounds text line boxes differently from the live DOM (a measured 0.9 px drift). Rasterization draws the 1× clone at `RASTER = 2.5` so `drawElementImage` re-rasters paint commands at 2.5× rather than upscaling a 1× bitmap, keeping text crisp up to 250% zoom at 1× pixel density (125% on a 2× display) with zero layout drift. This uses 6.25× the texture memory and atlas area of a 1× capture, so initial builds take more paints and oversized cards scale down to fit the atlas. Enabling `live` mode (`window.__hcLive`) re-rasterizes at the exact camera transform every frame when sharper zoom is required.
- **Mip pyramid:** Each card builds a mipmap pyramid halving from its top bitmap scale (`RASTER`, or smaller if scaled down to fit the atlas) down to roughly `MIP_MIN_PX` (6 px). Each frame selects the level `mipLevel(top, quality × scale × dpr)` (`floor(log2(top / (quality × scale × dpr)))`) per card. A quality of `1` targets one texture pixel per screen pixel; lower values trade sharpness for speed via `setQuality`.
- **Building pyramids:** `buildMips` first attempts to use the captured image directly as a bitmap source, then tries a scratch-canvas raster of the captured image or live clone. Because the shipped WICG `ElementImage` interface exposes only `{close()}` (with dimensions from `getElementImageDefaultSize`) and is permanently excluded from `ImageBitmapSource`, both fast paths fail on most builds and cards fall back to in-paint rasterization. In-paint rasterization runs inside the `paint` event before `drawFrame`, which clears the atlas pixels during the same paint task so atlas tiles never appear on screen. To stay within frame budgets, each paint rasters at most `RASTER_BATCH` cards (24 on coarse pointers, 48 on fine pointers) and retries each card up to `RASTER_MAX_ATTEMPTS` (5) times in case a fresh clone misses its first rendering update. `buildMips` loops until no unbuilt cards remain because any `updateNodes` call arriving mid-build returns early under the `building` guard.
- **Single read-back per paint:** All cards rasterized in a paint pack into one texture atlas (`rasterAtlas.ts`). The shelf packer sorts cards tallest-first and places them left to right with a gutter, wrapping onto new shelves; a card exceeding the atlas scales down to fit alone, and cards that do not fit remain unplaced for the next round. The paint performs a single canvas read-back (`createImageBitmap(canvas)` copies synchronously at invocation so the subsequent clear cannot race it) and crops each card with `createImageBitmap(atlas, x, y, w, h)` without additional read-backs, avoiding the expensive per-card read-back pattern on mobile GPUs.
- **Ink check:** The first atlas runs a one-time ink check (since every card paints an opaque body) to catch browser builds that defer rasterization past read-back and would otherwise cache blank textures. If the check itself cannot execute, the layer proceeds normally.
- **Fallback slow path:** Cards whose mip pyramid cannot be built draw via `drawElementImage` every frame, and cards with no capture draw their live clone directly so no card ever disappears. `getStats()` reports slow draws and permanent failures. Even if every capture throws, the layer marks itself captured so the loop does not spin `requestPaint` every frame.

Tests: `rasterAtlas.test.ts` verifies empty layouts, single unscaled cards at the origin, tallest-first shelf wrapping with gutters, scaling oversized cards to fit alone, reporting unplaced cards, and guaranteeing zero overlap or out-of-bounds placement.

## Drawing and the camera

- **Inside `paint` only:** The browser snapshots canvas drawable children just before firing the `paint` event, so calling `drawElementImage` outside the `paint` handler draws a one-frame-stale snapshot (the root cause of canvas-behind-DOM lag). Any frame requiring `drawElementImage` (live mode or a visible card without a mip pyramid) routes through `requestPaint`, whereas frames built entirely from cached bitmaps draw synchronously. The `paint` handler re-reads the latest camera transform because `paint` may land one frame after the animation frame that requested it. The listener registers via `addEventListener` alone because also assigning `canvas.onpaint` fires a duplicate listener on builds exposing that IDL attribute.
- **Backing-store scaling:** The render transform scales by the canvas backing store's actual ratio to CSS pixels on each axis (`bsx`, `bsy`) rather than `devicePixelRatio`. Because backing-store dimensions round to whole pixels, using `devicePixelRatio` causes position drift proportional to world coordinate times zoom.
- **Selection visuals:** Each card's selection ring is a pseudo-element captured inside its clone, so selection changes re-capture only cards whose ring toggled. The box-select marquee draws in screen space to maintain a constant 1 px stroke.

Tests: `hicCamera.test.ts` verifies that the camera round-trips world and screen coordinates accurately.

## Cables and overlays on the canvas

All viewport visuals outside cards are world-coordinate SVGs: one SVG per cable inside React Flow's edges container (including ribbons into collapsed groups, Conduit lanes, and flow beads) plus overlays in the viewport portal (standoff bars, drawn cables, and the pending-cable ghost). The canvas snapshots these SVGs as vectors (`snapshotVectors` in `hicVectors.ts`) rather than running a second cable router, ensuring canvas cables match DOM paths identically.

- **Layer mapping:** Every direct child of the edges container or viewport portal (except the canvas backing) becomes a keyed vector layer at its computed z-index. Portal cards (such as isolate endpoints) are captured as bitmaps like React Flow cards rather than vector-copied.
- **Extracted shapes:** For each layer, the snapshot visits every `path`, `line`, `circle`, `ellipse`, `rect`, `polyline`, and `polygon` descendant that actually paints—meaning its computed stroke or fill is neither `none` nor fully transparent, which automatically skips invisible hit paths without a class allowlist. Each shape records its computed stroke, fill, width, dash array, line cap, line join, and accumulated ancestor opacity, skipping shapes whose computed visibility is not `visible` or that have no layout box. Because canvas has no equivalent to SVG `pathLength` dash reveals, animated draw-on cables render whole.
- **Coordinate mapping:** Each shape transforms into world coordinates by combining its screen CTM with the inverse of the holder's placement and transform, ensuring exact alignment regardless of intermediate SVG transforms; stroke widths and dash lengths scale by the same matrix.
- **Root-only hiding:** `htmlCanvasLayer.css` hides and mutes each layer at its root element rather than hiding the holder, so computed styles beneath each root reflect real DOM visibility (for example, cables hidden by a collapsed group remain hidden on the canvas).
- **Incremental vector updates:** A `MutationObserver` on the edges container and viewport portal marks only mutated layers dirty, and the frame loop re-snapshots dirty layers at most once per frame. This single mechanism tracks reroutes from moves, selections, hovers, new cables, and new standoffs. Theme changes alter computed colors without DOM mutations and therefore trigger a full rebuild that re-snapshots all layers. Mutations to portal cards schedule a rebuild because cards use bitmap capture.
- **Stacking order:** Cards and vector layers sort by z-index and break ties in DOM order: edges, then cards, then portal overlays. Standoff bars (`-3`) render beneath groups (`-2`), groups render beneath Conduits (`-1`), and cables render beneath cards at their assigned z-index.
- **Path batching:** Vector shapes sharing a z-index, order, and style key merge into a single `Path2D` so each frame issues only a few draw calls. Drawing under the camera transform scales stroke world widths with zoom identically to the DOM.

Tests: `hicVectors.test.ts` verifies path extraction for every SVG primitive, confirms non-painting shapes produce no output, checks paint visibility against `none`, `transparent`, and zero alpha, and confirms style keys match when and only when shapes can share a path.

## Keeping the capture fresh

Every visual change to a card must trigger a re-capture through one of four channels:

- **Render pipe:** `view.rerenderNode(id)` pushes updates through the flow view's `render` pipe.
- **DOM mutation observer:** A `MutationObserver` on React Flow's nodes container re-captures any card whose inner DOM mutates (handling figures that finish rendering asynchronously after initial mount or container measurement without a render-pipe call). It ignores React Flow's own wrapper writes—transform, selected/dragging classes, and live marks—which reposition or flag cards without altering their appearance.
- **Canvas figure event:** Canvas-drawn figures and `SurfaceView` dispatch `sol-canvas-drawn` (`canvasDrawn.ts`) after drawing, because painting pixels onto an existing `<canvas>` causes no DOM mutation.
- **Store subscriptions:** The layer subscribes to stores whose updates change card appearance without always mutating card DOM: connection topology, chevron collapse, group collapse, manual size, group membership, theme and palette, format annotations, and semantic zoom. Group collapse is included because collapsing re-renders only the group's own ID, leaving member bitmaps stale otherwise; semantic zoom is included because it toggles a root CSS class invisible to cached bitmaps. Any new store that alters card visuals must join this list.

Verification and update policies:

- **Coverage:** Adding the DOM observer and canvas-drawn channels fixed 9 of 42 cards on chart-showcase (treemap, heatmap, gauges, Sankey) that previously stayed stuck on pre-render captures. With all four channels active, all 42 cards match live DOM on load and after slider edits, and tested seeds (chart-showcase, personal-finance, power-features, tiny-transformer) produce zero idle mutations.
- **Intentional exclusions:** `cableValueStore` is excluded because value updates already reach affected cards via the render pipe and its store bump carries no node IDs, which would force full rebuilds on every pass. Socket hover highlights, format mismatches, and pack toggles are also excluded because hover churns continuously and the others are rare and minor.
- **Scoped and throttled updates:** Re-captures run via `updateNodes` on changed cards only (preserving all other mip pyramids), and selection updates re-capture only cards whose selection ring toggled so lasso sweeps stay fast. Updates are throttled to one batch every 150 ms rather than debounced, preventing a continuously mutating card from starving re-captures indefinitely.
- **Rebuilds and pyramid reuse:** When nodes are added or removed or a subscribed store fires, the affected scope is unknown and the layer runs a rebuild (`setNodes(specs, keep)`), re-reading visible cards, positions, and order while preserving cached pyramids for every card whose element and size did not change. Only theme, format annotations, and semantic zoom force full re-cloning because they restyle cards via CSS variables or root classes without mutating card DOM. Avoiding full re-clones on store changes cut a 34-frame pan right after a group-changing drop on chart-showcase (at 4× CPU throttle) from 6.9 s (with frames up to 833 ms) down to 1.85 s, compared with 1.3 s at rest.
- **Cables and lasso deferral:** When a growing value box shifts a cable, the DOM rerenders the cable and the vector observer channel tracks it ([[#Cables and overlays on the canvas]]). While a lasso drag is active, all rebuilds wait until release because only selection state is changing.

## Debugging

- `window.__hcProbe()` logs supported WICG API paths and reports whether `drawElementImage` rasterizes eagerly or defers.
- `window.__hcDiag = true` logs actual versus expected capture dimensions and compares clone element positions against live originals for each capture.
- `window.__hcOverlay` toggles a debug overlay showing the live DOM at 50% opacity above the canvas to verify alignment visually.
- `window.__hcTriggers` tallies rebuild causes by name so a store firing on every calculation pass is easy to spot in the console.
- `window.__hcStats()` returns renderer metrics plus `vectorLayers`: `slow` counts visible cards re-rasterized each frame, `failed` counts permanently unbuildable pyramids, and `vectorLayers` counts layers captured in the latest vector snapshot.
- `window.__hcQuality` adjusts the level-of-detail bias in texture pixels per screen pixel.
- Because `HtmlCanvasRenderer` is imperative, Vite HMR invalidates the module on hot reload rather than keeping a stale instance running.
