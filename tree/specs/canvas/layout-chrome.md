---
aliases: ["Layout and chrome"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator, [[B20]] mobileFriendly, [[B2]] webTryDesktopFull -->

# Spec: Layout and chrome

Serves [[A1]] visualGraphCalculator. This spec maps the application chrome—bars, pills, panels, and overlays around the canvas—across desktop, tablet, and mobile layouts, detailing where each element anchors, what each offset measures from, and what invariants new or modified chrome must preserve. Citations name a file and CSS selector rather than line numbers so selectors remain easy to locate by search.

The primary layout hazard is floating overlays overlapping top or bottom bars. Because overlay offsets derive from the same small set of bar heights, moving or resizing a bar must move every dependent overlay with it. Two measured CSS envelopes handle most offsets automatically, and the reference tables below document every remaining constant.

## The two envelopes

- **Files:** Top envelope publishing lives in `Header.tsx`, and bottom envelope publishing lives in `chromeBottom.ts`.

Both envelopes publish measured CSS custom properties onto `:root` so sibling overlays anywhere in the DOM tree can read them (variables set on a bar element itself would not reach sibling overlays).

- **`--chrome-top`:** `Header.tsx` observes its own height with a `ResizeObserver` and publishes `--chrome-top` for all top-anchored overlays. On desktop it measures 66 px (the 22 px File / menu bar plus the 44 px Top bar), with a 2 px accent underline beneath for roughly 68 px to the canvas. Because a portrait tablet wraps the Top bar onto two rows depending on viewport width (see Tablets), `--chrome-top` is dynamic rather than a fixed constant.
- **`--chrome-bottom`:** `chromeBottom.ts` tracks every mounted bottom bar (Status bar or mobile Bottom bar) and publishes the tallest measured height. A bar hidden with `display: none` measures `0`, so whichever bar is visible sets the bottom edge. Because the mobile Bottom bar includes its own safe-area padding, `--chrome-bottom` already incorporates that inset and consumers omit any extra `env()` term.
- **Derivation rule:** Every floating overlay must derive its anchor from these envelopes using `calc(var(--chrome-*) + gap)` rather than hard-coding bar heights, so showing, hiding, or resizing a bar automatically repositions every overlay. This design would reopen if the Header and footer became flex-layout siblings of the canvas rather than floating over it.
- **First-paint fallbacks:** Every consumer includes a static fallback before observers fire: `var(--chrome-top, 66px)`, `var(--chrome-bottom, 19px)` on desktop, and `var(--chrome-bottom, calc(57px + env(safe-area-inset-bottom)))` on mobile.
- **Floor rounding:** Both envelopes publish `Math.floor` values. Because `top:` and `bottom: var(...)` align panel edges to the published height, rounding up above a bar's fractional pixel height leaves a 1 px gap at fractional device pixel ratios (observed on Chrome for Android). Flooring tucks docked panel edges cleanly beneath the opaque bars, which stack at a higher z-index.
- **Remaining literal constants:** Bar row heights (22, 44, and 52 px in each bar's CSS), 12 and 16 px gutters, per-overlay gaps, and mobile top overrides (safe-area inset plus `82px`-based offsets) remain hand-keyed. The tables below act as the source of truth, and any bar-height change requires searching for every occurrence of that literal.

Tests: `touchActions.test.ts` verifies that top-anchored overlays (`NavMenu.css`, `OutlinePanel.css`, `WebDemoBanner.css`, `selectionActions.css`, `hudStack.css`, `ReportOverlay.css`) reference `--chrome-top` with a static fallback and that `Header.tsx` publishes its measured height on the document root.

## Desktop

The desktop layout applies on mouse-driven devices and desktop user agents (without `html.is-mobile`). The Header is an absolutely positioned, full-width flex column pinned to the top edge, the footer is pinned to the bottom edge, and all other chrome floats over the canvas.

Desktop chrome placement (all elements between the Header and Status bar float above the canvas):

```mermaid
block-beta
    columns 3
    h["header: menu bar (22) + top bar (44), publishes --chrome-top"]:3
    a["navigator pill<br>(upper left)"] b["align pill (top center,<br>two or more selected)"] c["nav and zoom pill,<br>the HUD stack under it<br>(upper right)"]
    d["Conduit toolbar,<br>cable inspector<br>(left)"] e["the canvas"] f["socket legend<br>over the minimap<br>(bottom right)"]
    space g["command palette<br>(bottom center)"] space
    s["status bar (19), publishes --chrome-bottom"]:3
```

| Element | Class | Anchor | z-index | File |
| --- | --- | --- | --- | --- |
| Header wrapper | `.solenoid-header` | `top: 0`, full width, flex column | 6 | `Header.css` |
| Menu bar (row 1) | `.solenoid-menubar` | height **22px** | 2 | `MenuBar.css` |
| Top toolbar (row 2) | `.solenoid-topbar` / `.solenoid-apptools` | height **44px** | 1 / 6 | `TopBar.css`, `AppToolbar.css` |
| Tablet touch actions (in row 2) | `.solenoid-topbar__group--tablet` | inside the 44px row; adds no height | none | `TopBar.css` (under `html.is-tablet`) |
| Status bar (footer) | `.solenoid-statusbar` | `bottom: 0`, height **19px**, full width; publishes `--chrome-bottom` | 6 | `StatusBar.css` |
| Nav and zoom pill | `.solenoid-nav` | `top: chrome-top + 14px; right: 12px` (upper right) | 5 | `NavMenu.css` |
| Navigator (outline) | `.solenoid-outline` | `left: 12px` (upper left); collapsed open-pill also `top: chrome-top + 14px` | 5 | `OutlinePanel.css` |
| Web-demo banner | `.solenoid-webdemo` | `top: chrome-top + 14px` | 5 | `WebDemoBanner.css` |
| Align and distribute pill | `.solenoid-selbar` | `top: chrome-top + 10px; left: 50%` (top center), shown only when two or more nodes are selected | 7 | `selectionActions.css` |
| Socket legend | `.solenoid-legend` | `bottom: chrome-bottom + 129px; right: 16px`, stacked above the Minimap; drops to `+ 11px` when the Minimap moves or hides | 100 | `SocketLegend.css` |
| Minimap | `.solenoid-minimap` | `bottom: chrome-bottom + 11px; right: 16px`, roughly 105px tall | 100 | `Minimap.css` |
| HUD stack (alerts, pins, problems, comments) | `.solenoid-hud-stack` | `top: chrome-top + 58px; right: 12px` (pill offset 14 + pill height 34 + 10 gap) | 110 | `hudStack.css` |
| Cable inspector | `.solenoid-cable-inspector` | bottom left | 110 | `cableInspector.css` |
| Command palette | `.solenoid-cmdpalette` (with `-scrim` and `--persistent`) | docked at bottom (`left: 50%; bottom: chrome-bottom + 21px`), with a full-screen scrim behind | 300 as a modal; 150 when persistent | `CommandPalette.css` |
| Docked report panel | `.report-panel--docked` | `top: chrome-top; right: 0; bottom: chrome-bottom; width: 440px` (via `--report-dock-*`) | 5, beneath the Header, with the minimal `--dock-shadow` edge lift (DESIGN.md §4) | `ReportOverlay.css` |
| Node inspector panel | `.inspector-panel` | `top: chrome-top; right: 0; bottom: chrome-bottom; width: 340px` (via `--inspector-w`) | 5 on desktop and as the mobile sheet, beneath the Header so bars and pop-overs paint over it; `--dock-shadow` on desktop, none on the full-width mobile sheet; the Align bar hides while the mobile sheet is open | `InspectorPanel.css` |

- **Command palette:** The persistent (always-on) command palette acts as ambient chrome rather than a modal overlay: its scrim does not block the canvas, only its own box accepts input, and at z-index 150 it stays beneath the 200 modal band (Settings, Help, Shortcuts) so dialogs cover it cleanly.
- **Navigator:** When collapsed, the Navigator displays as a compact top-left pill (toggle and search side by side) with a thin border, reserving the thicker overlay border and soft shadow for the expanded panel.

### The top bar

- **Stacking context:** The Top bar stacks below the File / menu bar so menu dropdowns paint over it. Because the Top bar establishes its own z-index stacking context, the node-budget modal renders as an App-level sibling of the Status bar.
- **Bottom separator:** The Top bar ends with a hairline border and a 2 px accent highlight underneath.
- **Button pills:** Icon buttons cluster into bordered, filled pills containing borderless 28 px buttons that highlight on hover. With zero inner padding and a 1 px border, every pill measures 30 px tall—matching the apptools pill height across the entire bar. The accent swatch and theme toggle remain standalone buttons.
- **Zoom pill alignment:** The Zoom pill adds 2 px of padding for an outer height of 34 px (28 + 2·2 + 2·1), aligning both top and bottom edges with the collapsed Navigator open-pill (32 px buttons plus a 1 px border).
- **Mobile-only triggers hidden on desktop:** The app-menu trigger (a circular surface pill masking the Solenoid mark), the Top bar Navigator toggle, and the Top bar document name are hidden in base CSS and revealed only by `mobile.css`, preventing duplicates alongside the desktop wordmark and floating Navigator pill.
- **Decorative art slot:** A flexible art slot occupies leftover center space and shrinks down to zero width (`min-width: 0`) when space is tight.
- **Tidy options pop-over:** `.solenoid-tidy-options` opens from a narrow chevron beside Tidy and overflows downward over the canvas because the Header does not clip overflow.
- **Hover gating:** Hover rules are gated under `@media (hover: hover)` so touch taps never leave sticky `:hover` styling that obscures a toggle's active state. Active buttons preserve their accent ring and fill on hover so a plain `:hover` rule cannot override the single-class `--on` state.

### Tablets

A tablet (`html.is-tablet`, detected by `isTablet()` in `coarse.ts` as a coarse pointer that is not a portrait phone) runs the desktop layout because `isMobile()` requires a mobile user agent, while Chrome on tablets reports `userAgentData.mobile === false` and iPadOS intentionally sends a desktop user agent.

- **Touch actions in the Top bar:** Tablets omit the mobile Bottom bar and instead place touch actions (palette, undo, redo, select, group, delete via `TabletActions.tsx`) as standard 28 px pill buttons inside the Top bar.
- **Dimmed rather than disabled:** Buttons that require a selection dim visually while remaining tappable, because selection state polls every 200 ms and disabling the button would drop the first tap after a fresh selection.
- **Expanded touch targets:** A pseudo-element extends each button's hit area by 8 px vertically to meet the 44 px platform touch minimum while keeping the rendered pill 30 px tall.
- **Intentional omissions from the mobile Bottom bar:** Two mobile Bottom bar elements are excluded from the tablet Top bar and should not be duplicated:
  - **Add node:** Insert ▸ Add node… is already visible in the File / menu bar, so a Top bar ➕ button would be redundant.
  - **Raised FAB styling:** The raised FAB exists solely for bottom-edge thumb reach on phones; in the Top bar it would break the Quiet Accent Rule, which reserves accent fills for type and state.
- **Touch add gesture:** Long-pressing empty canvas invokes the browser's native `contextmenu` event routed by `canvasContextMenu.ts`. The complete set of add paths is canvas long-press or right-click, the mobile Bottom bar's ➕, the `A` key, and Insert ▸ Add node… (see [[touch-gestures]]).
- **Portrait wrapping:** Because the desktop Top bar overflows a portrait tablet, it wraps naturally below 1100 px onto additional rows without reordering items or forcing arbitrary row breaks.
  - The pinned right-hand trio (theme, Reference, and Settings inside `.solenoid-apptools`) stays fixed in the top-right corner via `position: absolute`, while the bar reserves its column on every row with `padding-right: calc(12px + var(--tablet-pinned-w))` (the trio's width plus an 8 px gap). `--tablet-pinned-w` is slightly generous so wrapped rows never slide beneath the trio.
  - Forced full-width break elements must not be added because they split the bar unnecessarily when items would fit, and CSS `order` rules must not be added because they scramble the single-row landscape layout.
  - Group dividers hide during wrapping so they do not orphan at row edges, leaving pill borders to separate groups.
  - Because `Header.tsx` measures its rendered height into `--chrome-top`, wrapping onto a second row automatically shifts every top-anchored overlay downward.
  - Measured in Chromium: at 768 px and 800 px, row 1 holds `SOLENOID file layout` plus the pinned trio and row 2 holds `cable palette undo/redo sel/grp/del` (80 px Top bar, 102 px Header envelope); at 1024 px, row 1 also fits `cable` and palette while only `sel/grp/del` wraps; at 1280 px, the entire bar fits on a single 44 px row flush with the padding edge.
- **Mobile browser dynamic toolbars:** Tablets run inside mobile browsers whose dynamic toolbars and system navigation bars make `100vh` taller than the usable viewport.
  - `.solenoid-app` uses `100dvh` app-wide (`App.css`, with a `100vh` fallback) rather than gating on `is-mobile`, preventing desktop bottom chrome (Status bar, Minimap, Navigator) from clipping beneath the visible screen on tablets while remaining identical to `100vh` on desktop browsers.
  - All tall overlays (Function Reference, Report window, Settings, Shortcuts, Help, table and pivot pop-ups, Add menu, command palette, and drill-in run controls) carry both `vh` and `dvh` declarations so `dvh` overrides cleanly where supported and never exceeds `vh`; new tall overlays must include this pair.
  - The Zoom pill's fullscreen button gates on `IS_COARSE` rather than `isMobile()` so tablets keep fullscreen access without an F11 key, while mouse desktops rely on F11 and browser controls.

## The desktop window frame (the Tauri shell)

In the desktop shell (`html[data-shell="desktop"]`, set in `main.tsx`), the File / menu bar doubles as the window title bar via `data-tauri-drag-region` (`MenuBar.tsx`), eliminating any separate title strip while leaving browser builds untouched. Native window decorations are disabled on both Windows and Linux, with platform-specific window controls:

| | Windows | Linux |
| --- | --- | --- |
| Native bar removed by | decorum's `create_overlay_titlebar` (`lib.rs`) | `set_decorations(false)` (`lib.rs`); decorum's overlay is not created |
| Controls | decorum's injected buttons in `[data-tauri-decorum-tb]`, a fixed click-through overlay at top right restyled by `desktopFrame.css` (22 px tall, 37 px wide, 8.5 px weight-200 glyphs in accent ink; `!important` overrides decorum's inline sizes) | `WindowControls.tsx` (`.solenoid-wincontrols`), rendered in flow at the right end of the menu bar (3 × 38 px), gated by `OWN_WINDOW_CONTROLS` |
| Bar reserve | `.solenoid-menubar { padding-right: 120px }` keeps menus clear of the overlay | None: `:has(.solenoid-wincontrols)` zeroes the reserve (`WindowControls.css`) |
| Maximize hover | decorum's Windows 11 Snap Layouts overlay | Plain toggle button |

- **Linux control styling:** Hover highlights use the menu-item ink wash (`--accent-ink` at 14%), and Close highlights in error red (`--sol-error`) with white ink. Icons are 10 px SVGs with a 1 px stroke rather than text glyphs, and the maximize icon tracks `isMaximized()` on every resize. Window commands are permitted by the `core:window:allow-*` entries in `src-tauri/capabilities/default.json`.
- **Why Linux renders custom controls:** Because desktop is the full product ([[B2]] webTryDesktopFull), Linux window buttons must work reliably, whereas decorum 1.1.1 fails on Linux in three ways: it leaves the native title bar visible, injects its control group twice (once per page-load event without a guard), and builds controls from GNOME's `button-layout` where `:minimize` receives no click handler. Windows retains decorum for Windows 11 Snap Layouts support on maximize hover. This split would reopen if decorum fixes Linux support or if Windows also switches to custom controls.
- **Linux resize grips:** Although Tauri initiates edge resizing within 5 px of an undecorated window edge, it does not update the resize cursor. `WindowControls.tsx` therefore portals eight `.solenoid-wingrip` strips to `body` (5 px edges, 10 px corners, z-index 10000, with matching resize cursors) that call `startResizeDragging` and unmount when maximized or fullscreen.
- **WebKitGTK layer promotion ban on Linux:** Configured in `src-tauri/src/linux_webview.rs` (called from `lib.rs`; [[#The desktop window frame (the Tauri shell)]]), Linux prevents node contents from becoming GPU layers because WebKitGTK rasterizes promoted compositor layers at 1× and stretches them by the viewport's `scale()`, and any transformed container holding a composited descendant is itself promoted—causing a single promoted element inside a card to pixelate the entire zoomed canvas.
  - `src-tauri/src/linux_webview.rs` disables two native promoters: `AsyncOverflowScrolling` (scrollable boxes inside nodes) and 2D canvas acceleration (canvas-drawn charts).
  - Because WebKit promotes `opacity`, `transform`, and `filter` CSS transitions onto the GPU (causing a 1 px hover squish and black flashes at far zoom-out while rasterizing at 1×), `main.tsx` stamps `html[data-webview="webkitgtk"]` and `desktopFrame.css` disables transitions inside `.react-flow__viewport` and omits the load-time node reveal. Cable flow animations animate `stroke-dashoffset`, which is never GPU-promoted and keeps running.
  - General GPU compositing remains enabled so the canvas paints into root-layer tiles at native scale, avoiding the CPU-only fallback (`WEBKIT_DISABLE_COMPOSITING_MODE=1`).
  - Any new CSS rule inside a card that triggers promotion (`will-change`, `translateZ` or other 3D transforms, `<video>`, WebGL, `position: fixed`, or transform/filter animations) must be verified on WebKitGTK with `WEBKIT_SHOW_COMPOSITING_DEBUG_VISUALS=1` (where a green box around the graph signals an unwanted viewport layer).
  - This enforces the same per-engine GPU budget discipline as [[html-in-canvas#The GPU texture budget]] and would reopen if WebKitGTK begins rasterizing layers at transformed scale.
- **Debug window identity:** Under `cfg(debug_assertions)`, `lib.rs` applies a bug-badged window icon from raw RGBA (`src-tauri/icons/debug/icon.rgba`, regenerated from `icons/icon.png` by `scripts/debug-icon.mjs` so no PNG decoder ships in the binary). Release builds omit it. `scripts/install-linux-launchers.mjs` runs debug builds through a `solenoid-debug` symlink so GTK derives a distinct `WM_CLASS` and pins debug and release launchers separately in the desktop panel.

## Mobile

The mobile layout applies under `html.is-mobile`, set in `main.tsx` from `isMobile()` (a coarse pointer and mobile user agent held in portrait). This targets upright phones accurately without catching mouse laptops, tablets, landscape phones (see Phones in landscape), or phones requesting the desktop site. Overrides live in `mobile.css`, imported last in `App.tsx` to win the cascade while keeping desktop layout rules as the base. Canvas touch navigation relies on `touch-action: none`, and inner node tap targets matter only on selected cards because touch interaction is selection-gated (`socket.css`).

The mobile top chrome stacks into two rows, paired with a Bottom bar:

| Element | Class | Height and anchor | Notes |
| --- | --- | --- | --- |
| Row A, accent menu bar | `.solenoid-menubar` | `padding-top: safe-area`, roughly 30 px of content, z-index **8** | Displays only the wordmark plus document name and caret, absorbing the top notch inset. |
| Row B, neutral tools bar | `.solenoid-topbar` | **52px** | Displays app menu, Navigator toggle, layout tools, and apptools (accent, Reference, Settings). |
| Bottom action bar | `.solenoid-mobile-bar` | `bottom: 0`, full width, roughly 57 px plus `safe-area-inset-bottom`, z-index 100 | Displays Undo, Redo, the ➕ FAB, Select, and Delete (`display: flex` only on mobile via `MobileControls.css` and `mobile.css`). Inside a composite drill-in, a sloped tab rises 12 px above the bar around the ➕ with faded 20 px accent discs for `I` (add input port) and `O` (add output port) positioned 4 px below the tab's top edge using `PortGlyph` (`touchActions.tsx`); the cluster stays within the ➕'s width so neighboring buttons do not shift. |

**The mobile top-chrome edge is `safe-area-inset-top + 82px`** (30 px for Row A plus 52 px for Row B). Every top-anchored mobile overlay clears this literal offset, so changes to Row A or Row B must update every entry in sync:

| Overlay | Mobile `top` | File |
| --- | --- | --- |
| Menu hamburger sheet | `82px + safe-area` (flush against the bottom of Row B) | `MobileMenuSheet.css` |
| Tidy dropdown menu | flush below the edge (`100% + 9px` below its pill) | `TopBar.css` |
| Nav pill | `92px + safe-area` (edge plus 10 px gap) | `mobile.css` |
| Navigator panel | `92px + safe-area`, level with the nav pill (bottom derives from `chrome-bottom + 27px`) | `mobile.css` |
| Align pill (`.solenoid-selbar`) | `92px + safe-area`, level with the nav pill | `selectionActions.css` |
| Command palette (top-anchored on mobile) | `92px + safe-area`, level with the nav pill | `CommandPalette.css` |
| Web-demo notice | `48px + safe-area` | `mobile.css` |

Placing the Align pill at `92px + safe-area` keeps it level with the nav pill; a smaller single-row offset (such as 56 px) lands inside Row B and overlaps the toolbar.

On mobile, the Minimap and Socket legend hide via `display: none` (`mobile.css`), and `FlowSurface.tsx` avoids mounting the Minimap altogether so it does not re-render a rectangle per card on every pan frame. Bottom-anchored floating chrome (docked Conduit toolbar, Cable inspector, drill-in controls, toasts, and Navigator bottom edge) offsets from the measured Bottom bar via `calc(var(--chrome-bottom, calc(57px + env(safe-area-inset-bottom))) + 27px)` or `+ 39px`, clearing the raised FAB (which protrudes roughly 8 px above the bar with a shadow) while inheriting the safe-area inset automatically.

### Row A and Row B

- **Row A:** The File / menu bar becomes a thin accent strip (accent background, accent ink, top padding for safe-area inset) with desktop menu items hidden (moved to the hamburger sheet). Its center block stays in flow at 30 px height and left-aligned so the bar maintains height rather than collapsing to `0`. The masked wordmark beside the document name is 24 px tall and must stay under 30 px so Row A does not expand and invalidate the literal `82px` offsets.
- **Row B:** Row B is 52 px tall (slightly taller than desktop's 44 px) so buttons center cleanly above the hairline and 2 px accent underline. It hides the file group (moved to the hamburger sheet), dividers, art slot, cable-shape toolbar, and duplicate brand/document name. Just left of apptools, it surfaces a Tidy dropdown pill (`TidyOptionsPopover` with `actions`) styled like the hamburger sheet (a Layout heading with Tidy and Cleanup pill buttons, followed by Direction, Density, and Width cap segmented rows) and a reduced layout pill holding Collapse All and Snap. Every Row B control is 32 px with a 16 px glyph (matching desktop's 14-in-28 half-size ratio with even pixel dimensions per DESIGN.md), making the layout pill and apptools pill both 34 px tall alongside the 32 px circular Navigator toggle and ⋮ app-menu button.
- **Apptools:** Accent, Reference, and Settings align at the right edge of Row B. The light/dark theme toggle moves into the accent palette pop-over (40 px below), allowing the accent button to become circular. All top-bar glyphs use the scaled chrome icon stroke weight (§ Icon line weight).
- **Documents menu:** The Documents menu portals to `body` and pins 10 px from both horizontal screen edges so long document names truncate cleanly inside Row A without pushing controls off-screen; its `top` position is set inline from the trigger's measured bounding rect.

### Mobile overlays

- **Shared phone panel styling:** Top-bar phone menus (the hamburger sheet, Tidy dropdown, and any future phone top-bar menu) share `.sol-mpanel` (`phonePanel.css`): panel surface, 1 px border, pop shadow, 13 px text, 33 px headings with 24 px pill buttons, 30 px rows with 28 px controls, scaled chrome icon strokes (16 px icons, 14 px in heading pills), the Navigator's segmented switch, and light-theme accent ink. Each menu handles its own positioning.
- **Hamburger sheet (`MobileMenuSheet.tsx`):** The hamburger sheet anchors at `82px + safe-area`, sized to `min(252px, 86vw)` so the nav pill and comments badge stay clear to its right, with height capped at `100dvh − 150px` minus both safe-area insets so it never overlaps the bottom-left undo/redo controls (whose top edge lies roughly 86 px plus inset above the bottom). It renders directly from the shared menu model using item shapes:
  - One-tap section actions (`inHeading`: Reload, Draw Arrow, Refresh, Recalculate) render as icon pill buttons at the right end of their section heading.
  - Icon-and-short-name commands render as a single tile strip (New, Open, Save, Save As).
  - Captioned icon groups render as a row with an icon button pill on the right (Clipboard, Arrange).
  - Captioned mutually exclusive choices render with the Navigator's segmented switch (Calculate's Mode, with Automatic shortened to Auto).
  - Remaining commands render as plain rows with a muted trailing icon when the command has an icon elsewhere (Find, Inspector, Run model check, Function reference, website).
  - Draw Arrow ([[drawn-cables]]) is a button that closes the sheet to enter drawing mode rather than a toggle switch. Commands already visible in mobile chrome carry `hideOnPhone` and are omitted: Undo, Redo, Delete, Group (Bottom bar), Add node (➕), Tidy, Cleanup, Snap (Row B), Lock (nav pill), theme (accent pop-over), Settings and Function reference under View (Row B apptools), and Keyboard shortcuts (no hardware keyboard). Switching Calculate mode keeps the sheet open; all other commands close it. View includes a compact `CableShapeSelector` row because the cable-shape toolbar is hidden in Row B on touch.
- **Nav pill:** The nav pill keeps only Fit and Lock (zoom buttons are replaced by pinch, and cable-flourish is desktop-only) with 30 px buttons scoped to the pill so Row B buttons keep their size. Swiping right tucks the pill off the right edge, leaving a 22 px left-rounded handle (`.solenoid-nav__handle`) flush with the edge with an inward chevron; pulling the handle drags the pill back out ([[touch-gestures]]).
- **Navigator:** The mobile Navigator omits the desktop collapsed open-pill because Search in the Bottom bar opens the Navigator with its search field focused. The panel is `min(248px, 84vw)` wide at the Settings sheet's compact scale: 13 px text, ~29 px rows, 28 px header buttons, a 30 px search field, 26 px connection targets overlapping row padding, and press-only row tinting without sticky hover. Keeping the header limited to the Files/Outline switch ([[workspace-tree#The pane]]) and placing filter and sort behind the search field menu ([[outline-panel]]) starts the list roughly 90 px from the panel top rather than spending nearly 300 px on controls.
- **Web-demo notice:** The web-demo notice narrows to `max-width: calc(100vw − 120px)` centered between corner controls, wraps text, and omits the desktop download button.
- **Command palette:** The mobile command palette anchors at the top with the input above the results so the on-screen keyboard does not obscure it (desktop keeps the input at the bottom), enlarges row padding for touch, and hides keyboard shortcut hints.
- **Add menu:** The mobile Add menu uses ~30 px rows capped at `92vw` by `min(86dvh, 448px)` so a 12-item menu fits without scrolling and never overflows the screen when opened from ➕.
- **Docked Conduit toolbar:** The mobile docked Conduit toolbar pins 12 px from the left edge and lifts `39px` above the Bottom bar.
- **Table editor pop-up:** The mobile table editor pop-up caps its scroll container at `48dvh` so the active row stays visible above the on-screen keyboard.
- **Function Reference:** The mobile Function Reference panel measures `92vw` by `88dvh` with a tappable backdrop margin on all sides and horizontally scrolling tabs with a 52 px right reserve for the 40 px close chip. On phones, Reference alternates between its navigator and a card or folder page (with a ‹ Cards back link) rather than showing the masonry landing (230 px+ columns) beside the navigator; Excel Coverage shows only its search bar and narrows its Excel column to 120 px.
- **Settings and Shortcuts:** Settings rows with wide controls (text inputs, palette swatches) stack full width beneath their label with left-aligned swatches, and the shortcuts grid collapses to a single column below 540 px.
- **Touch control sizing:** Node chrome, the Connection dialog, and Settings/Shortcuts overlays scale up small buttons and switches for finger input.

### Icon line weight

- **Scaling rule:** Chrome icon stroke widths scale proportionally with icon size at Tidy's ratio of 0.96 px per 14 px (about 1.1 px at 16 px). `App.css` defines `--icon-stroke-per-px`, each context sets `--icon-size`, and icons apply `--icon-size × --icon-stroke-per-px` via non-scaling strokes regardless of each glyph's native 16 or 24 viewBox or `strokeWidth`. This applies across the desktop and mobile Top bars and phone top-bar menus (`TopBar.css`, `phonePanel.css`), excluding the cable-shape picker (which renders cable art with its own weights), the Bottom bar, and the Zoom pill (which keep heavier strokes).
- **Rationale:** Testing a fixed 0.96 px stroke everywhere looked too thin on mobile's 16 px bar icons. Standard icon systems scale strokes with size (Material and Lucide use roughly 1/12, 2 px at 24 px, with Lucide's fixed-width absoluteStrokeWidth option as an opt-in override; Material's optical-size axis and IBM Carbon's filled 16 px icons add extra weight at small sizes).
- **Reopening condition:** This tuning would reopen if icons still appear too light, in which case moving from Tidy's ~1/14.6 ratio toward 1/12 (1.33 px at 16 px, 1.17 px at 14 px) or adding an optical boost below 16 px is the next step.

### Phones in landscape

A phone (`IS_PHONE`: coarse pointer plus mobile user agent) rotated sideways switches live to the tablet layout (desktop chrome with Top bar touch actions) scaled down to fit its shorter height, and returns to the full-size mobile layout when rotated back to portrait—without reloading:

- **Orientation detection:** Orientation reads the physical screen (`screen.orientation` with an `orientationchange` fallback) rather than viewport aspect ratio so opening the on-screen keyboard in portrait never triggers landscape mode. On rotation, `isMobile()` flips, `deviceModeStore` notifies subscribers (`useIsMobile()` in `useDeviceMode.ts`), and `main.tsx` updates `html.is-mobile`, `html.is-tablet`, and the viewport meta tag live.
- **Viewport scaling:** Landscape scaling pins `initial-scale`, `minimum-scale`, and `maximum-scale` to the same factor so the browser lays out a wider page and scales it down natively while keeping pointer coordinates exact.
  - `landscapePhoneScale(long side, short side − 80)` returns the smaller of `width / 1100` (1100 px fits the single-row desktop Top bar) and `height / 380` (380 px reserves canvas height between bars), clamped to `[0.6, 1]`, with 80 px accounting for browser and system bars.
  - On a Galaxy S25+ (832 × 384), this computes 0.756 (a 1100 px layout, matching typical 75–80% manual zoom).
  - Rotating back to portrait restores the original viewport meta content.
  - Because some phone browsers retain stale zoom after rotation or exiting fullscreen (observed on a Galaxy S25+), visual-viewport resize and fullscreen-change handlers check `visualViewport.scale` on non-fullscreen landscape phones and nudge the meta value by 0.001 before restoring the exact value (capped at three retries per rotation to prevent loops).
- **Chrome zoom in fullscreen:** While the Fullscreen API is active (via the Zoom pill fullscreen button), Chrome locks page scale to 1 regardless of the viewport meta tag. On a landscape phone in fullscreen, `chromeZoom.ts` and `chromeZoom.css` therefore scale the chrome itself via `html.chrome-zoomed`, applying `zoom: var(--chrome-zoom)` to bars, floating pills and panels, Socket legend, Align bar, command palette, notices, and the Documents menu, while passing the same factor to React Flow's Minimap props (`useChromeZoom` in `FlowSurface.tsx`). The canvas itself is never CSS-zoomed because React Flow reads zoomed pointer coordinates against an unzoomed transform, which would make card drags lag behind the finger. Both envelope publishers also emit `--chrome-top-px` and `--chrome-bottom-px`, which zoomed elements divide by their zoom into their local `--chrome-top` and `--chrome-bottom` (re-measured on zoom changes); screen-positioned zoomed menus (like the Documents menu) likewise divide offsets by zoom, and React Flow's attribution badge zooms alongside the Status bar so it does not protrude above it.
- **Rounded screen corners:** Fullscreen touch devices draw into hardware-rounded display corners, so `html.fullscreen-touch` (`chromeZoom.ts`) sets `--corner-inset` to 18 px (or the safe-area inset where larger) and adds it to horizontal padding on the File / menu bar, Top bar (including the pinned trio), and Status bar while keeping bar backgrounds full-bleed. Floating pills, Socket legend, and Minimap are inset far enough not to need it; zoomed chrome divides `--corner-inset` by its zoom.

Tests: `landscapePhoneScale.test.ts` verifies the 0.756 result on a Galaxy S25+, confirms short-screen height dominates when tighter, and verifies clamping to `[0.6, 1]`.

#### Installed

`public/manifest.webmanifest` enables installation via Chrome's "Add to Home screen", opening `/` with `display: standalone` to hide browser toolbars while preserving landscape viewport scaling. Using `fullscreen` display mode was rejected because installed fullscreen web apps lock scale to 1 just like the Fullscreen API (observed on a Galaxy S25+). App icons in `public/icons/` show the six-rung gold mark on the dark canvas background—a rounded tile for `any` and a full-bleed tile within the safe circle for `maskable`, regenerated from `src/logo/solenoidicon.svg` via `node scripts/pwa-icons.mjs`. No service worker is registered because Chrome installs without one and the app offers no offline mode. The manifest link includes `crossorigin="use-credentials"` so Vercel preview deployments behind authentication cookies do not redirect the anonymous manifest fetch to a login page and silently disable installation.

## Push or overlay: how the pieces interact

- **Navigator open:** Opening the Navigator toggles `body.solenoid-nav-open` (`OutlinePanel.tsx`). On desktop (`html:not(.is-mobile)`), the Navigator overlays the canvas without resizing it or moving right-side chrome; it only shifts left-anchored floating toolbars (docked Conduit toolbar in `conduit.css` and Cable inspector in `cableInspector.css`) right by 24 px plus `--nav-w` (12 px inset + 12 px gap + panel width, defaulting to 248 px unless resized).
- **Minimap position:** The `minimapPosition` setting (`"bottom"`, `"top"`, or `"hide"` in `settingsStore.ts`) sets `html.minimap-top` or `html.minimap-hidden`. Only the Socket legend responds, dropping from `bottom: chrome-bottom + 129px` down to `bottom: chrome-bottom + 11px` (`SocketLegend.css`); in top mode the Minimap aligns beneath the Zoom pill. On mobile the Minimap is always hidden, so the Socket legend already uses the lower offset.
- **Dashboard open:** `.dashboard-overlay` (`DashboardOverlay.css`) covers the canvas between `--chrome-top` and `--chrome-bottom` at z-index 170, the bottom of the document-window band, so bars stay interactive. While it is open on desktop the header rises to 183 (`Header.css`, as over a floating Report or Note window, whose backdrop also starts at `--chrome-top`) and the status bar to 178 (`StatusBar.css`), so what drops out of them (menus, the accent picker, the Tidy pop-over, status panels) opens over the board; a Function Reference or HTML Page keeps them covered. On mobile it is full-screen and pushes nothing.
- **Report undocked:** On desktop, the modal backdrop begins at `--chrome-top` so the Header remains visible and interactive (`ReportOverlay.css`); on mobile it covers the full screen.
- **Report docked (desktop):** Docking the Report sets `html.sol-report-docked` (`reportStore.ts`), defining `--report-dock-w: 440px` plus `--report-dock-top` and `--report-dock-bottom` from the chrome envelopes (`ReportOverlay.css`). This performs a full layout push:
  - `.sol-rf-appcanvas` shrinks by `--report-dock-w`, pulling the Minimap and Add menu inward automatically.
  - Fixed right-anchored overlays (`.solenoid-nav`, `.solenoid-hud-stack`, `.solenoid-legend`) shift left by their gutter plus `--report-dock-w`.
  - `.solenoid-cmdpalette` re-centers within the remaining canvas width at `clamp(340px, 42% of the canvas, 480px)`.
  - The Header, Status bar, and left Navigator remain unchanged.
- **Inspector docked (desktop and tablet):** Docking the Inspector sets `html.sol-inspector-docked` (`inspectorStore.ts`) and applies the exact same push rules scaled to `--inspector-w: 340px` (`InspectorPanel.css`). The docked Report and docked Inspector are mutually exclusive—opening either closes the other—so their squeeze rules never stack.
- **Inspector content:** The Inspector displays static reference information for the selected node as currently configured: its Function Reference summary (with a link to open its full Reference page) and a plain-English list of its inputs, outputs, expected types, and per-socket `socketDocs` notes. It omits live values (shown on cards and popups) and live connections (shown on the canvas and Cable inspector).
- **Presenting:** `html.solenoid-presenting` (`PresentationOverlay.tsx`, `PresentationOverlay.css`) hides nearly all chrome—Header, nav pill, Status bar, Navigator and open-pill, Socket legend, Minimap, mobile Bottom bar, and HUD—leaving the canvas as the slide.
- **Composite drill-in:** `html.sol-drilled-in` (`flow/FlowCompositeOverlay.tsx`) preserves the app frame while hiding the main Minimap (the drill-in mounts its own) and keeping the Navigator open to list the active composite level ([[outline-panel#Composites]]). A top-left breadcrumb strip (`.solenoid-composite-editor__strip`, `top: 74px` on desktop, stepping right of the Navigator open or collapsed; on mobile flush against `--chrome-top` and the left edge with bottom and right borders only, hidden beneath the mobile Navigator sheet in `compositeEditor.css`) mounts with a run-controls panel underneath (`top: 120px` on desktop, or the strip's second row on mobile). Its backdrop renders at z-index 4 (above the canvas, below chrome) so the app frame stays usable, and the covered main canvas stops painting ([[html-in-canvas#The GPU texture budget]]).

```mermaid
flowchart LR
    rep["the Report docked<br>(440 px)"] --> slot{"the right dock:<br>one at a time"}
    ins["the Inspector docked<br>(340 px)"] --> slot
    slot --> c1["the canvas shrinks by the dock,<br>carrying the minimap and Add menu"]
    slot --> c2["the nav pill, HUD stack and<br>socket legend move in<br>to clear the dock"]
    slot --> c3["the command palette<br>re-centers on the canvas"]
    nav["the navigator open (left)"] -.->|"overlays; shoves only"| left["the Conduit toolbar and<br>cable inspector, right"]
```

## The z-index ladder

This ladder covers application chrome only; canvas nodes stack at `0`, and cables and world-space overlay planes use negative values.

```mermaid
block-beta
    columns 4
    z0["9999"] d0["socket context menu"]:3
    zn["9800"] d_n["notice toasts"]:3
    zc["9700"] d_c["confirm dialog"]:3
    zp["9200–9600"] d_p["presentation 9200 / popups 9500 (their header panels 9600)"]:3
    z1["300"] d1["command palette scrim"]:3
    z2["200"] d2["Add menu (201 submenu) / Settings / Shortcuts / pinned-cards switcher / document-title menu"]:3
    zd["170–185"] d_d["document windows: Dashboard 170 (175 its box menu and drag ghost; 178 the status bar over it), Report and HTML Page 180 (183 the header over a Dashboard or floating Report), Function Reference 185"]:3
    z3["150"] d3["persistent command palette"]:3
    z4["110"] d4["HUD stack / cable inspector"]:3
    z5["100"] d5["minimap / socket legend / mobile bottom bar"]:3
    z6["60"] d6["docked Conduit toolbar / node-budget modal"]:3
    z7["20"] d7["menu-bar dropdown (local to the header) / Tidy options pop-over (local to the top bar, top: 100% + 6px under the layout group; it overflows onto the canvas)"]:3
    z8["7"] d8["align pill"]:3
    z9["6"] d9["header / status bar / apptools palette"]:3
    z10["5"] d10["nav pill / navigator / web-demo banner / docked report and inspector panels (under the header on purpose: the docks tuck beneath the bars)"]:3
    z11["4"] d11["composite drill-in backdrop"]:3
    z12["2"] d12[".solenoid-menubar (local; 8 on mobile)"]:3
    z13["1"] d13[".solenoid-topbar (local, inside the header)"]:3
    classDef num font-weight:bold
    class z0,zn,zc,zp,z1,z2,zd,z3,z4,z5,z6,z7,z8,z9,z10,z11,z12,z13 num
```

- **Local stacking contexts:** The File / menu bar (`2`) and Top bar (`1`) are local to `.solenoid-header` (`6`). The canvas establishes an isolated stacking context via `isolation: isolate` (`canvas.css`), which is why the Minimap requires z-index `100` to render above node cards.
- **Band convention:** Floating canvas pills occupy `5`–`7`, corner panels occupy `100`–`110`, document windows `170`–`185` (what can be opened over another sits above it: the Reference over a Report, both over a Dashboard), modals and menus start at `200` (so Settings, Shortcuts and a confirm opened over a document cover it), and transient context menus occupy the top. Any new overlay belongs in the band matching what it must paint over (for instance, `110`–`199` for elements above the HUD but below modals).
- **Nothing opens unseen:** Whatever the bars can open while a surface covers the canvas either opens over it or closes it. A panel or dialog (Settings, the Reference, Help, Notes, Shortcuts, Document properties, Add connection, the accent picker, a menu) opens over it by the ladder. A tool that shows its work on the canvas (the Navigator, Find, the Inspector, Add node) closes the cover first through `revealCanvas` (`canvasCover.ts`, which the Dashboard and HTML Page join via `useCoversCanvas`, and a floating Report or Note window via `useCanvasCover`, its backdrop letting the canvas show); a Navigator or Inspector button under a cover shows its panel rather than toggling it unseen. Ctrl+F goes the same way, except over an HTML Page, whose reader keeps it for the page. A confirm (9700) and a notice (9800) sit over every surface that can raise them, a popup and a presentation included. While covered, the canvas keyboard keeps only the document's keys (F9, Reference, Settings, Save, Open, Reload, Undo, Redo), and React Flow's Delete is off, so no card is added, moved, copied, grouped, tidied or deleted behind the board.
- **Notice toasts:** `.solenoid-notices` (`NoticeToasts`) stack transiently above chrome. A notice may include at most one single-verb action button (`NoticeAction`) alongside its message and dismiss `×` (used for `Allow` in `connectionStore`'s network-permission prompt); richer interactions belong in a panel rather than a toast.

## Before adding or moving any chrome

1. **Envelope alignment:** Top-anchored overlays must derive from `var(--chrome-top, 66px)` on desktop (and match the literal `safe-area + 82px` edge on mobile). Bottom-anchored overlays must derive from `var(--chrome-bottom, 19px)` on desktop, and `var(--chrome-bottom, calc(57px + env(safe-area-inset-bottom)))` plus the 27 or 39 px FAB clearance on mobile, reusing an existing sibling overlay's exact expression.
2. **Mobile overrides:** Because `mobile.css` gates on `html.is-mobile` and loads last to win the cascade, almost every floating element needs a mobile `top` or `bottom` rule accounting for the 82 px top chrome plus safe-area inset and the mobile Bottom bar.
3. **Reflow interactions:** Left-anchored overlays must participate in the `body.solenoid-nav-open` offset, right-anchored overlays must participate in the `sol-report-docked` and `sol-inspector-docked` shifts, and overlays that should hide during presentation or composite drill-in must join those hide lists.
4. **Safe-area insets:** Any element touching a mobile screen edge needs `env(safe-area-inset-*)` for the top notch or bottom home indicator unless it already derives from `--chrome-bottom` (which includes the bottom inset).
5. **Z-index band selection:** New overlays must choose an established band from the z-index ladder rather than wedging arbitrary intermediate values between siblings.
6. **Synchronized literals:** Before changing any shared constant, all occurrences across the repository must be searched and updated together (for example `rg '82px'` or `rg 'report-dock-top'`).

## Node header label metrics

`LABEL_MAX_HEIGHT = 60` (`nodeKit.tsx`) sets the Header label textarea's maximum height to 4 lines (4 × 13 px line height) plus 6 px of symmetric padding (58 px) and a 2 px buffer. This value must stay synchronized with the 4-line clamp on `.solenoid-node__label-display` so an edited Header label and its static display never disagree in height.
