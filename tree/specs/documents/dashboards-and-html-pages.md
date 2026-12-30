---
aliases: ["Dashboards and HTML pages", "Dashboards"]
tags: [spec, documents]
---
<!-- [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, [[B18]] safeToShare -->

# Spec: Dashboards and HTML pages

Serves [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, and [[B18]] safeToShare. This companion to [[reports-and-notes]] defines Dashboard boards, layout boxes, interactive filters, and data-bound HTML Page nodes.

Notes, Reports, DocumentValue, the Knap template layer, Obsidian writes, webpage export, and sanitization boundaries live in [[reports-and-notes]].

## Dashboards

A **Dashboard** (`DashboardNode`, `nodes/dashboard.ts`) is a pure sink that displays its wired objects as boxes on a full-canvas layout. It persists `label`, `board`, `collapsed`, `boardLocked`, `boxColors`, `boxViews`, and `boxStyles` (the board and box maps via `extractInit`) and has no outputs. Dashboards share card rows (`ReportRefRow`), window header controls, and value rendering ([[reports-and-notes#On-screen rendering of the span]]) with Reports.

### The layout

- **Group tree (`dashboardLayout.ts`):**
  - The board is a nested tree of groups whose root is a loose column. Each group arranges its items either side by side (a row) or stacked vertically (a column), and each group is either **snapped** or **loose**.
  - Items in a snapped row share top and bottom edges so they always keep one uniform height while retaining independent widths. Items in a snapped column share left and right edges so they always keep one uniform width while retaining independent heights.
  - Items in a loose group size independently, and any unsized item fills its available space; a loose group therefore aligns like a snapped one until an item is explicitly resized. Groups nest freely: a box snapped to one neighbor and loose beside another is stored as a loose row containing a snapped row and the other box.
  - Layout is manipulated directly on the board and through card controls; there is no layout text field on the card and no layout text syntax.
- **Persistence format:**
  - The layout is saved as `board`: the root group `{dir: "col", items}`, where each item is either a box `{box}` (referencing its input name) or a nested group `{dir, snap, items}` (`dir` is `row` or `col`, and `snap` is `true` when snapped).
  - Items may store `w` and `h`, interpreted by their parent group: inside a row, `w` is a relative width weight against siblings and `h` is an explicit height in px (honored only in a loose row, since a snapped row's items inherit the row's height); inside a column, `h` is an explicit height in px and `w` is a width share of the column (honored only in a loose column, since a snapped column's items inherit the column's width).

```mermaid
flowchart LR
    board["board: snapped and loose groups"] --> inputs["one trueany input<br>per box, in reading order"]
    board --> draw["the board drawn live"]
    draw -->|"a grip, an edge:<br>a draft while held"| commit["commitDashboardLayout"]
    card["the card's Add Box"] --> commit
    menu["a box's Rename and Remove"] --> commit
    commit --> board
```

- **Immutable edits and tidying:**
  - Every layout change from either the card or the board runs through one `commitDashboardLayout` call and creates one undo step.
  - Layout operations (`appendBox`, `removeBox`, `renameBox`, `moveBox`, `setHeight`, `setWeights`, `setShare`) return a new tree without mutating the input and finish by running `tidy`.
  - `tidy` removes empty groups, unwraps single-item groups (promoting the item into the group's slot and dimensions), merges a child group into a parent of the same direction and snap mode (rescaling row weights to preserve widths), and drops any `w` or `h` ignored by its parent group.
  - `readBoard` treats invalid saved data as an empty board and discards malformed items, non-positive widths, and heights below the 80 px floor.
- **Tests:** `dashboardLayout.test.ts` covers reading order, malformed saves, tidying, all drop targets, loosening, bottom-edge ownership, and sizing.

### Inputs

- Every box creates one `trueany` input with the box's exact name (including spaces) in reading order (top to bottom down the board, left to right across a row, top to bottom down a column).
- The `DashboardNode` constructor creates these inputs from the saved layout so saved cables reconnect on load.
- `setBoard` drops cables on departing inputs before removing their sockets ([[input-cable-pruning#The ordering rule]]), adds sockets for new names, transfers cables, colors, and views across renames using a new-to-old rename map, and clears metadata for removed boxes.
- `DashboardNode` belongs to the graph core's `SEES_ERRORS`, so error objects reach boxes as displayable values. `refValue(name)` returns the wired object, `null` for a wired blank, or `undefined` when unwired.

### The card

- The Dashboard card (`DashboardNode.tsx`) displays an Open Dashboard button, an **Add Box** button (which appends `Box 1`, `Box 2`, and so on as a loose box at the bottom of the board with a ready-to-wire input), and one preview row per box matching the Report card.
- When a figure's own title matches the row name, the row displays the figure's kind (such as `chart`) instead of repeating the name; Report cards follow the same rule.
- When collapsed, all inputs converge onto one pill and the card displays a Dashboard chip (`DocumentChip` with its own label and opener) instead of the expanded card's Open Dashboard button.

### The board

- **Overlay chrome (`DashboardOverlay.tsx`, `dashboardStore.ts`):**
  - The board covers the canvas between `--chrome-top` and `--chrome-bottom`. On mobile, it covers everything below the accent bar (measured into `--dash-top` to account for the notch inset), while the accent bar keeps its logo and hides the document switcher.
  - While the board is open (including inside a drill-in), `useCoversCanvas` applies `html.sol-canvas-covered` to pause canvas painting underneath ([[html-in-canvas#The GPU texture budget]]).
  - In dark mode, the board background blends 65% from the canvas color toward the box surface so boxes have softer contrast than canvas cards.
  - The board header shows the Dashboard title (followed by the expanded box name when one is expanded), Refresh All Connections (`refreshAllConnections`), Edit Layout, and Close. Pressing Escape dismisses an open menu, inline rename, expanded box, or edit state before closing the board.
- **Sizing and responsive stacking:**
  - Every item lives inside a cell that carries its size. Unsized items take their content height, stretch across their row's height, and (when last in a column) extend to the column's bottom so groups never leave gaps; a group's height matches its contents.
  - Explicitly sized items retain their height (aligned to the top in a loose row) while never shrinking below what their content requires. A box constrained to a fixed height (explicitly sized or stretched inside a sized group) can shrink down to the 80 px floor; all other boxes respect their kind's minimum height.
  - `boxKind` sets each kind's minimum height and flow behavior: **tile** boxes (numbers, short text, errors, KPI cards, gauges) have a 150 px minimum with scaled figures; **figure** boxes (charts, diagrams, pictures) have a 320 px minimum and fill the box; **stack** boxes (Record in Gallery, Board, or List view, Cards, and Describe's profile) have a 420 px minimum and scroll; **bar** boxes (Controls panels) size to their content height; and **flow** boxes (Frames, tables, Cubes, documents, long text, Frames shown as cards) size to their content between 150 px and 480 px before scrolling. The cap holds only for a box taking its content's height. A **held** box (`dashboard-box--held`: sized, stretched inside a sized group, or expanded) fills with its content, and so does one stretched only by a taller neighbor (`calc-size`; a browser without it keeps the cap there). Bar and flow boxes disable size containment unless held.
  - At 640 px width or less, groups and cells dissolve (`display: contents`) and boxes stack in reading order sized to their content (a height set on the board doesn't apply, an expanded box still fills the screen), with tighter gaps and padding and arranging handles hidden. Two adjacent compact boxes (numbers, blanks, text of 24 characters or fewer, KPI cards, or gauges) share a row with each value scaled by length to fit, while a lone compact box occupies its own row. Non-KPI charts keep a 300 px minimum height, documents, tables, cards, and Describe's profile cap at 480 px (or 65% of the screen), and diagrams cap at 360 px.
  - When a scrollable box reaches its scroll limit, wheel and touch gestures hand remaining scroll to the board: new gestures chain naturally, and an in-progress touch swipe hands off through `installTouchScrollChain` (`touchScrollChain.ts`).

### A box

Each box renders its name as a label and displays its wired object through `InlineRefValue` with `rich` (a Frame's every row and column, drawn only as they scroll into the box (`FrameDisplay` `windowed`, [[table-popup#The grid]]), with `N rows` pinned at the box's foot and no trailing chip, since the box menu opens the popup; a Report's embed keeps its 25 rows, so a printed or exported Report draws what it shows) and `fill` (charts measure the box width and height without a cap). A chart's own Title appears beneath the box label unless it duplicates the box name ignoring case (`figureFor`), while all other chart options render normally.

- **Lone values:** Numbers, KPI card numbers, and dates render centered and scaled via container query units in the UI font at weight 750 (28 to 84 px). Text, lists, and hints render smaller (18 to 40 px). Numbers inherit Format Controller formatting with no extra box override.
- **Specialized Frame views:** Frames whose popup opens on a custom view render in that view (`specialFrameView`, `SpecialFrameView.tsx`): PIVOTBY outputs draw as `PivotFigure` ([[table-popup#The Pivot view]]) using the Pivot node's saved options without the ribbon (folds made in the box persist on the Pivot node), and Describe outputs draw as Profile tiles. Expanded Report embeds and expanded Display cards use the same rule, while compact card previews and collapsed Displays stay plain tables. Any future popup view added to `specialFrameView` propagates to all surfaces automatically.
- **Charts, diagrams, pictures, stacks, and tables:**
  - Charts, diagrams, and pictures fit the box (diagrams preserve aspect ratio).
  - Cards and Record Gallery, Board, or List views stack taller than the box and scroll from the top (`stacksRecords`). Their containers reserve scrollbar space (`scrollbar-gutter: stable`, matching sized Displays and Frame Cards views) so appearing scrollbars do not trigger reflow loops in masonry layouts. Describe's profile is such a stack: it fills its box, held to a neighbor's height included, and its own scroller, with the popup's 60 vh cap lifted, is the box's only one.
  - Documents, Frames, Cubes, and Frame Cards views keep their natural height and scroll within the box. Tables (Frame grids, Cubes, and Pivots) span edge to edge on a sunken neutral ground beneath a hairline under the label (or directly under a tinted header bar), keeping gridlines, a sticky header row, and first/last column padding aligned with the label. Pivot tables override Markdown table rules via `.pivot-view` (outranking `.sol-md table`, `th`, and `td`) to keep separate borders for seamless frozen first-column scrolling, right-aligned numbers, and a neutral header ground.
- **Row peek:** Clicking any row in a Frame rendered as a table (`FrameDisplay` with `openRows`, enabled on every rich embed including Dashboards, Reports, and HTML Pages) opens `RecordPeek.tsx` showing every column (including columns past the 12-column preview cap) formatted by column type, titled by the row's first text cell. The peek is portaled to the page to escape box size containment and sizes to its fields without enforcing the 440 px popup floor. Compact card previews do not open row peeks.
- **Errors, unwired boxes, and interactive figures:**
  - An error box displays its error code (16 to 32 px, a label for the message rather than a figure), its message (or standard explanation; two lines in a box under 170 px, whole in the tooltip), and, when an origin node is known, a Caused by button that closes the board and navigates to that node.
  - An unwired box displays a muted dash or the box's hint.
  - Interactive figures behave just as they do on a Display: Record ‹ › buttons and Choice Ladder actions update the upstream node, and KPI cards apply their Value input's format.

### The box's Filter

- Any box holding an object whose popup supports filtering displays the same Filter input in its label bar (`SearchField`, `boxFilter.ts`).
- Filtering matches all typed words across formatted cell text across the entire Frame (beyond the 25 rendered rows, displaying `n of N`), narrows Frame Cards, Pivots, and Profiles, filters Gantt tasks, and filters Record or Cards figures (displaying `n matches`).
- A Record box's filter updates the core query (`setRecordQuery`) while active and clears automatically when the box leaves the board (when closing the board or expanding another box).
- Each box filters independently, the board opens unfiltered, and pressing Escape while the Filter contains text clears the filter before closing anything else. Boxes 380 px wide or narrower (and all boxes on narrow screens) collapse the Filter to a magnifier icon until tapped. Boxes holding objects without popup filters (numbers, charts, Cubes, documents) omit the Filter.

### Motion

Content inside boxes animates during the board's intro window whenever the board opens, a box expands, or an expanded box returns to the board. All boxes animate together within roughly 900 ms (`DashboardOverlay.css` § Motion) while the overlay holds the `dashboard-overlay--intro` class for 1150 ms. Outside that window, recomputed charts appear immediately without replaying intro animations, while changing numbers still count smoothly to their new values. Only content animates; box containers never fly in.

| Content | Motion |
|---|---|
| Number | Counts up to its value (`CountUp`, ease-out), formatted on every frame; subsequent updates count from the previous value to the new one. Dates do not count. |
| Text, list, hint, document, Record card, KPI value | Rises into place; a KPI change value follows a beat behind. |
| Line or area chart | Draws from left to right. |
| Bars | Grow from their baseline. |
| Funnel bands | Expand outward from their center. |
| Pie slices, treemap cells | Pop outward from their centers. |
| Gauge | Arc sweeps from the left end. |
| Table rows, Frame cards | Cascade in within the intro window. |
| Diagram | Fades in. |
| Error | Settles in. |

Under reduced motion, all content renders immediately at rest and numbers show their final values with no counting animation.

### The box menu

Each box label includes a ⋯ menu shown on hover (and always visible on touch screens), rendered on the page outside the box so box clipping never cuts it off:

| Item | Behavior |
|---|---|
| Expand, Back to Board | Expands the box to fill the board alone; choosing Back to Board, pressing Escape, clicking the header back button, or double-clicking the label returns to the board. Double-clicking a label on the board also expands the box. |
| Show on Canvas | Closes the board and navigates to the node feeding the box. |
| Show as Cards / Table | Toggles a Frame box between grid view and the Table popup's Cards view laid out across the box (`boxViews`). |
| Color swatches, No Color | Tints the box like a canvas Group (`boxColors`, mapping name to palette slot): a solid header bar with contrast ink, a 2 px border (darkened in light mode), and a body wash at 8% opacity in dark mode or 14% in light mode. Chart boxes (including KPI cards, gauges, Records, and Cards figures) keep a neutral body so the wash never distorts data colors. |
| Hide Label, Show Label | Hides the name bar (`boxStyles`, `label: false`) and floats the drag grip, Filter, and ⋯ button over the box's top edge on hover (always on touch screens) so the box remains movable and configurable. |
| Hide Frame, Show Frame | Places the box directly on the board without a border or background (`frame: false`). |
| Align Left, Align Center | Aligns a lone value or KPI card to the left edge (`align: "left"`); centered by default. |
| Rename | Edits the box name inline in the label (Enter or clicking away commits; Escape cancels). A blank name keeps the old one; another box's name, ignoring case, keeps the old one and says so in a notice. Any other text is a name. |
| Remove | Commits the layout without the box. |

### Arranging the board

The board is arranged live in place while every box continues rendering its current object (`DashboardEditing.tsx`):

- **Moving a box:** Dragging the grip at the left of a label (visible on hover, always on touch screens) starts a move after 6 px of pointer travel so plain clicks do nothing. The box dims, a floating chip carrying its name follows the pointer, and an accent bar indicates the drop target (`dropAt`):
  - **Beside a box** (within its outer fifths): The moved box snaps beside that box. If the target is already in a snapped row, the moved box joins that row taking half of the target's width; otherwise the pair forms a new snapped row taking the target's slot and height.
  - **Above or below a box** (within its upper or lower half): The moved box snaps into a column with that box, sharing one width.
  - **On the board** (within 14 px of a top-level item's top or bottom edge, or in the open gap beyond): The moved box drops loose at full width.
  - **Over its own slot** (after dragging at least 24 px from the start point): A snapped box loosens in place, marked by an outline. The box leaves its group while remaining neighbors stay snapped at their shared height, and the box clears its shared dimension so it fills its space until resized. Continuing onto a neighbor's edge snaps it to that neighbor instead.
  - Releasing the pointer commits the move; pressing Escape or canceling the pointer aborts it, and ends the drag though the button is still down. A gap, share or height drag ends the same way.
- **Resizing widths:** Each gap between adjacent items in a row acts as a drag handle that redistributes width between the two items (never below 120 px each), snapping to twelfths of the row width within 10 px. Items in a loose column (including the root board) have a right-edge handle setting their width share (snapping to twelfths), and double-clicking the handle resets the item to full width.
- **Resizing heights:** A box's bottom edge acts as a drag handle targeting `heightOwner`: when a box belongs to a snapped row, its bottom edge resizes the row; when an unsized box is last in a column stretched by a row or sized column, its bottom edge resizes that column, moving and lighting the edges of every box ending on that line; otherwise it resizes the box itself. Heights never shrink below 80 px, and double-clicking clears the explicit height.
- **Locking:** The header lock toggle (saved as `boardLocked`) hides all drag and resize handles for read-only viewing. Arranging is also disabled while a single box is expanded and on mobile layouts where boxes stack.
- **Drag polish:** Active drags preview as a live draft and commit a single undo step on release only if the layout actually changed (returning a box to its original spot or clicking a handle adds no undo entry). Dragging near the top or bottom edge smoothly auto-scrolls the board at a speed proportional to proximity, strictly in the direction of pointer travel so starting near an edge does not trigger unwanted scrolling. During a height drag, a hidden spacer preserves total scroll height so shrinking the bottom box does not collapse the scroll position under the pointer, while dragging past the bottom extends scroll space smoothly. While any drag is active, the page holds the drag cursor, unrelated hover handles stay hidden, and a dragged box hides its own resize handles.

### Undo

Every board edit creates one undo step: layout changes record on graph recompute, while color and view changes record through `notifyGraphChanged`. Pressing Ctrl+Z works while the board is open without closing it: because undo rebuilds the graph with new node ids, `dashboardStore` tracks the Dashboard's addressable name alongside its id, resolves it again via `openNodeId`, and ignores close signals triggered by graph rebuilds.

### The showcase

`dashboard-showcase.json` (in Charts & reports beside the Report showcase) provides a live end-to-end model: monthly sales, channel shares, pipeline stages, and an annual target feed formulas for total revenue, margin, the last two months, share of target, and a margin-derived status. Its board displays formatted numbers, a KPI card, text, a line chart, a target gauge, a channel treemap, a deal funnel, the monthly Frame, a paged Record, and a live Report.

## HTML pages

An **HTML Page** (`HtmlPageNode`, `nodes/htmlPage.ts`) renders user-authored HTML and CSS populated with graph objects in a full-screen view. Like a Dashboard, an HTML Page node is a sink with no outputs, and its card ends with a Page chip that opens the view. It shares Knap templates ([[C68]] knapIsTheDocumentSyntax) and dynamic variable inputs with Reports, and shares full-screen chrome and value boxes with Dashboards.

- **Role in the graph:** An HTML Page serves strictly as the final presentation layer. Data retrieval, filtering, joining, and charting live in graph nodes where each step can be inspected and modified directly, while the HTML Page only formats, loops over, and lays out the resulting objects.

```mermaid
flowchart LR
    files["page.html + page.css<br>in the data folder"] --> parts["the body, its style blocks<br>(pageParts)"]
    parts --> vars["one input per variable,<br>first-use order"]
    vars --> knap["Knap, each tag's print<br>escaped (renderKnapHtml)"]
    knap --> slots["a bare tag: a slot"]
    parts --> css["CSS scoped to the page,<br>no fetches (scopeCss)"]
    slots --> view["the overlay: sanitized,<br>a slot per value"]
    css --> view
```

- **Files and persistence:**
  - An HTML Page node persists `label`, `fileName` (its `.html` file), `styleFile` (an optional `.css` file), `sideVars`, `runScripts` (whether its scripts run in its window, [[#Page windows]]), and `collapsed`.
  - Both file paths are relative to the data folder (Settings ▸ Data), matching Local File, and are read through the same file bridge: the desktop app's folder, the headless runner, or on the web the bundled demo vault (`demoVaultData.ts`). The card uses the data folder's file picker filtered to each file type.
  - The node reads its files once per file name, folder, or Refresh (when the window regains focus while the page is open, or on Refresh All Connections) rather than on every compute. An unreadable file emits `#REF!` naming the file while keeping existing inputs intact.
  - On desktop, an HTML Page card with no page selected offers **New page**, which writes starter `.html` and `.css` files (`STARTER_HTML`, `STARTER_CSS`) under `pages/` in the data folder at the first unused name (`starterName`: `page`, `page-2`, and so on) without overwriting existing files and selects both. The starter template includes a value, a filtered value, a figure, and a loop so the card exposes one input of each kind immediately.
- **Document structure:** A full HTML document contributes its `<body>` and all `<style>` blocks, while an HTML fragment serves as its own body. In the overlay, scripts, event handlers, and any other elements rejected by the note sanitizer never reach the screen ([[reports-and-notes#What is sanitized, and where]]), so a page shown inside the app runs no code. A page's scripts run only in its own window on desktop ([[#Page windows]]).
- **Inputs:** Every root variable in the body's Knap template creates one `trueany` input with that exact spelling in first-use order. Departing inputs drop their cables before socket removal ([[input-cable-pruning#The ordering rule]]), and `sideVars` preserves the names so saved cables reconnect before the files are loaded. `HtmlPageNode` belongs to the graph core's `SEES_ERRORS`, allowing error objects to flow into slots as values.
- **Rendering:**
  - A bare `{{ name }}` tag referencing a wired input becomes a slot (`embedBareVariables`, then `slotsFor`: `<span data-sol-ref="name">`) rendered by `InlineRefValue` with the input's resolved Format Controller annotation.
  - A bare tag inside an HTML attribute (such as `style="width: {{ pct }}%"`) cannot host a portaled component, so `attributeSlotsAsText` prints it as escaped text instead.
  - Every other tag renders through `renderKnapHtml`, which appends an HTML-escape filter after the tag's own filters so `{{ title | upper }}` for `Q<3` outputs `Q<3` rather than raw markup (a backtick too, so a cell reading `` `=total` `` is text and never a slot), and `{% for r in sales %}{{ r.Region }}{% endfor %}` iterates over a Frame's rows.
  - A tag referencing an unwired input remains verbatim in the output so missing bindings stay visible. Any Knap error produces `#SYNTAX!` with its line and column messages.
- **Stylesheet scoping:**
  - `scopeCss` combines inline `<style>` blocks and the external CSS file into one stylesheet scoped under `.sol-htmlpage__doc`, rewriting `html`, `body`, and `:root` to target the page container itself. Styles therefore never leak to the rest of the app, and app styles apply only where the page leaves them unset.
  - `@import` rules are stripped, and any `url()` other than an inline image or font is replaced with `none` so the stylesheet never performs network fetches.
  - Selector lists split only on top-level commas (leaving `:is(h1, h2)` and `[title="a,b"]` intact). Statement at-rules (`@charset`, `@layer a, b;`) terminate at their semicolon so following rules are still scoped. Every nested rule-bearing at-rule (`@media`, `@supports`, `@container`, `@layer`, `@scope`, `@starting-style`, and any unknown block at-rule) scopes its inner rules, while declaration-only at-rules (`@font-face`, `@keyframes`, `@page`, `@property`, and similar) pass through verbatim.
  - The page's scroll container forms its own stacking context so page `z-index` values never cover the back button. The sanitizer strips `<form>` elements while keeping their inner fields so form submission cannot navigate the app; Notes and Reports enforce the same rule.
- **Local pictures and fonts:**
  - A page can reference local assets with standard web paths such as `<img src="images/logo.svg">`, `style="background: url(images/grain.png)"`, or `@font-face { src: url(fonts/Fraunces.woff2) }`.
  - `localAssetPath` resolves each path relative to the file containing it (a leading `/` resolves from the data folder root). The node reads matching files and inlines them as `data:` URIs (`assetRefs`, `withAssets`), preserving zero network fetches and unchanged sanitizer rules.
  - Stylesheet assets resolve when the stylesheet is read; HTML assets resolve after Knap renders so data-driven paths (such as `<img src="{{ p.Photo }}">` reading `photos/ada.png`) work as well.
  - Only supported image formats (png, jpg, gif, webp, avif, svg) and font formats (woff2, woff, ttf, otf) in `ASSET_TYPES` are loaded, strictly inside the data folder (paths climbing out with `..` resolve to nothing), up to `MAX_ASSET_BYTES` (8 MB) per file.
  - Within HTML, only actual tag attributes trigger asset resolution, so literal `src` or `url()` text inside code (`<code>&lt;img src="a.png"&gt;</code>`) stays untouched. Assets reload once per Refresh with the page. Unreadable asset paths remain as written and are listed on the card (`"pages/img/gone.png isn't in the data folder"`) while the rest of the page still renders. Demo vault images and fonts ship in the web build via `DEMO_VAULT_BINARY`.
- **On-screen display (`HtmlPageOverlay.tsx`, `htmlPageStore.ts`):**
  - The overlay fills the entire window with no app chrome (menu, toolbar, status bar, or Header) above it, and `useCoversCanvas` pauses canvas painting underneath.
  - A top-left back button with the Solenoid mark (`sol-htmlpage__back`) uses neutral light or dark app styling regardless of page colors and clears mobile notches. It hides while scrolling down and reappears on upward scroll, at the top, when the pointer approaches it, or on keyboard focus; clicking it or pressing Escape closes the page.
  - Browser Back and Android back gestures (`androidBack.ts`) step backward one page at a time: a page opened via link returns to the linking page, and the first page returns to the canvas without leaving the app. `htmlPageStore.ts` tracks this trail and pushes a browser history entry per opened page, unwinding those entries on close.
  - The outer page scroller disables horizontal panning (`overflow-x` hidden) so wide code blocks or tables scroll within their own containers, and the document pads its top clear of the back button. Returning window focus reloads the page's files so external edits appear immediately.
  - On open, the page scroller takes keyboard focus so arrow keys, Space, and Page Down scroll the page while blocking canvas shortcuts behind it; closing restores previous focus.
  - Rendered HTML passes through `sanitizeNoteHtml` (with the document's network gate) and is injected imperatively like a Report preview, with each slot's value portaled into place. Scalars, text, dates, lists, and errors render inline using the page's font and text color (errors keep their red styling).
  - Figures (charts, Frames, Cubes, diagrams, pictures, SVGs, and documents) render inside a Dashboard box (`dashboard-box`) with the input name as the label and `rich` and `fill` enabled. Chart, diagram, and picture boxes default to 320 px tall and fill their box; Frames, Cubes, documents, and Controls panels size to their content up to 480 px and then scroll. Frames, Cubes, and tables omit their size chip (`[6×2 Frame]`) on an HTML Page while keeping it on Dashboards and Reports. A table keeps its own frame inside its box on a page, where on a Dashboard it runs to the box's edges and the box's frame closes it: a page styles its boxes, and one that drops their frame (`.sol-box { border: none }`) would otherwise leave the grid open on its left and bottom. Pages can size or hide individual boxes via scoped slot selectors such as `[data-sol-ref="sales"] .dashboard-box { height: 200px }`.
- **Palette and typography:**
  - App colors and fonts are CSS variables, so a page setting them in `:root` (for example `:root { --surface: #fff; --text: #1f2430; --border: #e7e1d6; --font-sans: Georgia, serif }`) styles its boxes, Frames, and charts automatically; unset variables inherit the active light or dark app theme.
  - Each slot establishes a `FigureScope` (`chartCore.ts`) so figures read CSS variables from their local container rather than the app root. This lets page-wide or per-slot rules (such as `[data-sol-ref="trend"] { --chart-1: #c2410c }`) theme SVG chart axes, grids, and series (`--text-dim`, `--border-strong`, `--chart-1` through `--chart-12`, with single-series charts using `--chart-1`), US Map land, borders, and labels (`--surface-raised`, `--border-strong`, `--text-dim`), Waterfall and Candlestick colors (`--chart-up`, `--chart-down`, `--chart-neutral`, defaulting to the palette's green, vermilion, and blue), Gauge tracks (`--gauge-track`), and canvas chart fonts. `--chart-font-scale` multiplies a chart's text size on top of any Format Controller scale.
  - Page `@media (prefers-color-scheme: …)` rules are rewritten under `:where(html[data-theme="…"])` with zero extra specificity so pages follow the app's active theme rather than the OS preference. When a page sets its own ground and ink without setting `--surface-raised`, `HtmlPageOverlay.css` derives the raised surface (such as chart tooltips and map land) from the page's ground and ink at zero specificity so a light page inside the dark app never shows dark tooltips with dark text. Surfaces outside HTML Pages set no scope and read app variables as usual.
- **Stable CSS hook classes:** Figure containers expose `.sol-box`, `.sol-box__label`, `.sol-box__value`, and `.sol-box__title` so a page that supplies its own headings can hide built-in titles (`.sol-box__label, .sol-box__title { display: none }`). These class names are stable, whereas internal app classes alongside them may change.
- **Printing:** While an HTML Page is open, pressing Ctrl+P / ⌘P (handled directly by the overlay because the desktop webview has no built-in shortcut) or using the browser Print menu adds `sol-printing-page` to the root element and activates an `@media print` block in `HtmlPageOverlay.css`. Printing hides the app chrome and back button, paginates across as many sheets as needed with preserved backgrounds (`print-color-adjust: exact`), avoids splitting boxes across page breaks, and honors the page's own `@media print` rules. PDF export is handled through the system print dialog.
- **Links:**
  - `pageLink` handles clicks on links inside an HTML Page without changing the app's own URL.
  - Fragment links (`<a href="#chairs">`) smoothly scroll to the matching `id` (which Knap can populate, such as `<section id="{{ c | lower }}">`).
  - Relative links to another `.html` file inside the data folder (`team.html`, `../q3.html#east`) open the HTML Page node in the same graph targeting that file and scroll to any fragment `id`, showing a notice if no matching node exists.
  - `http(s):` and `mailto:` links open externally through `openExternal`. Any other scheme, path outside the data folder, or non-page file does nothing.
  - Graphs can link multiple HTML Pages into a multi-page site: the showcase's Contents page links to sibling pages under thumbnail covers in `pages/images/thumbs/`, regenerated after edits via `node scripts/page-covers.mjs [seed] [page…]`. Responsive layouts on mobile rely on the page's own `@media` rules.
### Page windows

On desktop an HTML Page also opens in a window of its own (**Open in Window** on the card, `pageWindow.ts`, `src-tauri/src/page_window.rs`), the one place its scripts run: filters, expanding and collapsing sections, switching views, a charting library. The page writes nothing back; it reads the values the app sends it.

- **The seal** ([[B18]] safeToShare): what keeps a page's code from the app, the user's files and the network holds in Rust, not in the page.
  - The window loads `page.html` from its own scheme (`solpage://localhost`, `http://solpage.localhost` on Windows), another origin than the app's, so it shares none of the app's storage. In development the scheme forwards to the dev server, so the window has the same origin and policy as in a built app.
  - It is in no capability (`capabilities/*.json` list only `main`), so no plugin or core command answers it (files, the opener, events, the window API), and the command handler in `lib.rs` refuses every app command to any webview but `main`, local origin or not.
  - Every response carries its CSP (`page_window::csp`): inline and its own scripts and styles, pictures and fonts inline, no frames, objects, forms or `<base>`. The network (scripts, styles, pictures, fonts, `connect-src`) adds `https:` only when the document may reach it (`networkAllowed`); a grant given or taken while the window is open loads its page again under the new policy (`page_window_open` navigates it to its entry with or without `?net=1`), and only a window the app has granted is answered with the open policy, so a page loading `?net=1` itself gains nothing).
  - No content policy covers WebRTC, whose STUN requests go out past `connect-src`, so `RTCPeerConnection` is removed in every frame before the page's scripts run (`NO_WEBRTC`), granted or not. Removing it from the window alone would not hold: a blank `<iframe>`, which `frame-src 'none'` still allows, hands back a fresh one.
  - It never navigates: `on_navigation` allows only its own page (a fragment included), `on_new_window` and downloads are denied, and each refused address goes to the main window (`page-window-nav`).
  - The main window closing closes every page window, and so does opening another document; an undo that reloads the same one keeps them.
  - The page-window commands are `async`: a window made from a synchronous command deadlocks WebView2 on Windows, leaving the window blank and the whole app unresponsive (found on the first Windows preview).
- **What it is sent** (`pageWindowPayload.ts`): the page's scoped CSS and body, each wired value with the format it shows in (a table read whole, its column formats from the card that shows it baked into its columns), each value as a script reads it, the app's theme as the root variables it set, and the page's scripts. The app pushes it (`page_window_push`, an `eval` of `window.__solenoidPush`) whenever a value, a format, the theme or a grant changes, skipping a push identical to the last; Rust keeps the last one and sends it again when the page loads, and an inline stub in `page.html` queues a push that lands before the renderer.
- **The renderer** (`src/page/main.tsx`): draws the body and its slots with the overlay's own slot view (`pageSlot.tsx`, `RefValueView`), so a figure looks the same in both. With scripts off the body is sanitized as in the overlay; with them on it is the page as written, its `<script>` elements taken out and run from the list, in order, once the page is drawn (a web script loads before the next starts).
- **The scripts** (`runScripts`, "Allow JS Execution" on the card): every `<script>` in the source, head and body, in order (`pageScripts`): inline text, a `.js` file in the data folder relative to the page (read once a Refresh, at most `MAX_SCRIPT_BYTES`, a missing one listed on the card), or an `https:` address, which loads only with the network. They come from the source, before Knap, so a `{{ }}` in one stays as written: a script reads values from `window.solenoid`:
  - `solenoid.values`: each input as Knap sees it, a table as rows of plain objects, a date as ISO text.
  - `solenoid.onUpdate(fn)`: called with the new values after each push that keeps the page; returns a function that stops it.
  - `solenoid.page`: `{ title, file }`.
  - A push that changes the body or the scripts reloads the window, so scripts always set up against the page as written.
  - A document someone else wrote runs none until the user lets its scripts run (`requestScript`, the same grant as Script cards).
- **Links:** the main window decides each address a page window hands back. A sibling page (`team.html#east`) turns that window to the HTML Page that shows it; an `http(s):` or `mailto:` address opens outside the app, except that a page whose scripts run reaches the web only when its document may, since a script can follow a link no one clicked.
- **Not on the web or a phone:** the card shows neither the button nor the toggle (`pageWindowsAvailable`).

- **Tests:** `tests/graph/nodes/htmlPage.test.ts` covers stylesheet scoping (selectors, lists, `@media`, untouched `@keyframes`, and blocked fetches), document splitting, bare-tag slots, first-use input ordering, Knap rendering and escaping, Frame row loops, unwired tags, missing file errors, save round-trips, local asset resolution and rejection of traversal or unsupported types, data-driven asset paths, missing asset notices, and quoted inline fonts versus stripped web `url()` values, a page's scripts in order and only when the card runs them. `tests/graph/pageWindowPayload.test.ts` covers what a window is sent; `page_window.rs`'s own tests cover the policy, the labels and what the scheme serves. The seal is checked in the real app (tauri-driver under Xvfb): a page script calling every app command, the fs, opener, event and window plugins, fetching, reading the app's storage, framing and navigating is refused at each. The HTML Showcase example exercises the demo pages end to end.
