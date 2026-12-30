---
aliases: ["Module-singleton stores"]
tags: [spec, floors]
---
<!-- [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]], [[B2]] webTryDesktopFull; covers: src/graph/*Store.ts, src/graph/storeKit.ts, src/graph/nodeStoreRegistry.ts -->

# Spec: Module-singleton stores

This spec defines the baseline rules for every `*Store.ts` module under `src/graph/`. Stores hold app-wide state kept outside React (`storeKit.ts` `createNotifier`) in support of [[A1]] visualGraphCalculator; this spec's `covers:` line allows `dte blast` and `dte coverage` to cover all stores without repeating a citation in every file.

A **store** is a plain module holding one slice of shared state, such as collapsed cards, pinned values, the toast queue, or dialog open state. Components subscribe to a store and re-render when it changes. Using module singletons instead of React component state lets deep canvas cards drive popups mounted in App without threading context (for example, opening the Script editor), lets non-React code read and update state directly, and lets Canvas keydown handlers read current state without stale closures.

Stores fall into four common categories:

- **Node-keyed stores:** These hold a map from node ID to per-node state, such as `collapseStore`, `pinStore`, `commentStore`, and `nodeNameStore`.
- **Open-state stores:** These hold a single boolean flag or active value, such as a popup or dialog.
- **Preference stores:** These persist app settings in `localStorage`, such as `gridSnapStore` and `settingsStore`.
- **Bridges:** These hold a single callback registered by a mounted component so code elsewhere can trigger it, such as `addMenuRequest` and `outlineSearch`.

```mermaid
mindmap
  root(("module-singleton stores"))
    ["node-keyed: node id to state"]
      collapseStore
      pinStore
      commentStore
      nodeNameStore
    ["open-state: one flag or value"]
      ["a popup: scriptPopup, cubePopup"]
      ["a dialog: settingsPanel"]
    ["preferences: localStorage"]
      settingsStore
      gridSnapStore
    ["bridges: one registered callback"]
      addMenuRequest
      outlineSearch
```

## The rules

1. **Every store is a module singleton with a notifier.** Components subscribe via `useSyncExternalStore(store.subscribe, getSnapshot)`, where the snapshot getter is `store.version` or another getter returning a primitive (such as `gridSnapStore.get`) so snapshots remain stable between notifications. A store holds no React state or context, though it may export a thin hook built on `useSyncExternalStore` (such as `useGridSnap` on `gridSnapStore` or the hook exported by `cableFlowStore`).
2. **Every node-keyed store registers both `forget` and `forgetAll` with `nodeStoreRegistry`.** Registration happens at module scope via `registerNodeForget` and `registerNodeForgetAll`. **MUST:** Persistence code never clears stores manually, and Canvas never wires per-node cleanup by hand; whole-graph rebuilds call `forgetAllNodes()` once.
   - **Live deletion:** Deleting a node runs `forgetNodeDeep`, which calls `forgetNode(id)` on every registered store for the deleted node and every card nested inside a deleted composite at every depth.
   - **Whole-graph rebuilds:** Loading a graph or switching documents skips per-node cleanup (which would cost O(nodes × entries)) and runs `forgetAllNodes()` once so IDs from the previous graph cannot leak into the next one.
   - **Bulk edits and composite moves:** A bulk edit running under a surface's rebuild gate forgets only the IDs it deleted. Wrap as Composite and Unpack move nodes between editors under their unchanged IDs, so their store entries remain intact (`settleNodeRemoved`, [[react-flow-surface-contract]]).
   - **Non-node-keyed stores:** A store that does not hold a per-node map (for example, a store holding one transient ID for an open popup or overlay) is exempt only when listed with its reason in the sanctioned table of the `sourceInvariants` sweep; any other store that omits either registration fails the sweep.
   - **Why registration is mandatory:** Ad hoc cleanup paths previously drifted out of sync—leaving dead IDs in maps until reload, duplicating manual `clear()` calls in persistence, running unconditional per-node scans during rebuilds despite `isGraphRebuilding`, or leaving stale isolate state dimming a newly loaded graph.

```mermaid
flowchart LR
    del["a node deleted live"] --> deep["forgetNodeDeep: the node, and every<br>card inside a deleted composite"]
    deep --> each["forget(id) on every<br>registered store"]
    rb["a whole-graph rebuild<br>(a load, a document switch)"] --> all["forgetAllNodes() once:<br>every store's forgetAll"]
    move["Wrap as Composite, Unpack:<br>same id, another editor"] -.-> kept["entries kept"]
```

3. **Document state lives in the saved text form, never in a store alone** ([[save-format#Every save passes through the text form]]).
   - **Per-node fields:** Any store that must survive reload mirrors a persisted field: saving serializes the store into the field, and loading writes it back. `nodeSizeStore`, `collapseStore`, `socketFlipStore`, and `sectionFoldStore` round-trip through a saved node's `size`, `collapsed`, `flipped`, and `sections` fields on both the main canvas and inside a composite's `init.internal` (`savedNodeBody.ts`).
   - **Side tables:** `standoffStore`, `pinStore`, `commentStore`, and `frameFormatStore` round-trip through side tables read and written by `savedSideTables` and `restoreSideTables` (`savedNodeBody.ts`) for both the main canvas and composite snapshots, merging each graph's entries additively under its remapped IDs.
   - **Scope and preferences:** Stores bound to the main graph never leak into a composite drill-in ([[save-format#Saving binds the main graph]]). Only app preferences—never document state—persist directly to `localStorage` under a `solenoid.` key, with every read and write wrapped in try/catch so private browsing windows continue to work.
4. **Stores affecting rendered output notify once per settled edit, never per keystroke** ([[B19]] spreadsheetHabits). Two animation stores notify at frame rate, each with a dedicated notifier and a single consumer: the drawn-cable cursor in `drawnCables.ts` (subscribed to only by the preview stroke, [[drawn-cables]]) and `cableEndMotion.ts` (the animated cable endpoints during a section fold, read only by cable edges and cleared when the animation ends).
5. **The app never calls `window.alert`, `window.confirm`, or `window.prompt`** ([[components#The rules]]). Native browser dialogs are unreliable in the Tauri desktop WebView, so user messages use `noticeStore` and confirmations use `confirmStore`. Provider API keys live strictly in the current device's `localStorage` (`apiKeyStore.ts`) and never appear in a saved graph or text form ([[B18]] safeToShare).

Tests:

- `sourceInvariants.test.ts` checks that every `src/graph/*Store*.ts` module registers both callbacks with `nodeStoreRegistry` or is listed in the sanctioned table with its reason for holding no per-node map.
- `nodeStoreRegistry.test.ts` verifies that forgetting a node clears it across every real node-keyed store, leaves unrelated nodes and shared-prefix IDs intact, and resets scanning stores in one pass via `forgetAllNodes` (per-store suites such as `collapseStore.test.ts` and `nodeSizeStore.test.ts` delegate cross-store cleanup coverage to it).
- `apiKeyStore.test.ts` exercises the key map with no `localStorage` available to verify the in-memory fallback guards.

## The building blocks

Code: `storeKit.ts`

- `createNotifier()` returns `notify`, `subscribe`, and `version`. Calling `notify()` increments a counter and invokes every listener, `subscribe(listener)` returns an unsubscribe function, and `version()` returns the current counter.
- `createToggleStore(initial = false)` manages a boolean open/closed flag with `get`, `set`, `open`, `close`, `toggle`, and `subscribe`. Calling `set`, `open`, or `close` does nothing when the value would not change, whereas `toggle` always flips the flag and notifies listeners.
- `createValueStore<T>()` stores either a value or null (closed) with `get`, `open`, `close`, `subscribe`, and `version`. Calling `open` always stores the value and notifies listeners, whereas `close` does nothing when already closed. Stores needing additional operations spread this core and build on `get` and `open` (`cubePopup`, `scriptPopup`, `connectionDialog`).
- A bridge holds a single registered handler, and `register(fn)` returns an unregister function that clears the slot only if it still holds `fn`. `addMenuRequest` nests instead so a composite drill-in temporarily overrides the main canvas handler and restores the previous opener when unregistered.

## Shared slots

- **Right docks:** The node Inspector (`inspectorStore`) and the pinned Report share the right side, with whichever opened last taking the slot: opening the Inspector closes a docked Report, and the Inspector panel watches `reportStore` to do the reverse. The class `html.sol-inspector-docked` drives the canvas squeeze ([[layout-chrome]]). Calling `openFor(nodeId)` sets an explicit focus node that overrides the current selection until the user selects something else or closes the panel.
- **Help dialogs:** About and What's New share one modal slot (`helpDialogStore`) so only one appears at a time. `autoShowWhatsNewOnce()` displays What's New once per content release, tracked by `WHATS_NEW_VERSION` (the version of the slides rather than the app version). First-time visitors are recorded without opening the modal so it does not interrupt their first load.
- **Popups mounted once in App:** Each singleton popup mounted in App is backed by a value store holding its active payload or null when closed:
  - `elementPicker` stores the node's current symbol and an `onPick` callback so the opener updates the node and recomputes.
  - `pivotEditor` stores the live `PivotNode` (edited in place before calling `processGraph`) and the host's resolved accent color.
  - `scriptPopup` stores the open Script node's ID and ignores attempts to reopen the node that is already open.
  - `connectionDialog` stores optional prefilled endpoints and an `editId` for editing an existing connection by deleting and re-adding it.
  - `cubePopup` backs the nested-data viewer as a single popup with an internal drill stack rather than spawning a second window.
- **Reference overlay (`frStore`):** This store tracks open state, the active tab (`reference`, `excel`, `sockets`, `help`, `knap`, `notes`), and a one-shot landing target. Calling `open(tab?)` switches tabs only when a tab is provided, and `toggle` leaves the tab unchanged. Calling `openCard(type, op?)` or `openPack(id)` targets a card page (optionally at a specific op) or a pack folder; the Reference consumes that focus once (`takeFocus`) so reopening later returns to the reader's previous spot.
- **Presentation and mobile menu:** `presentationStore` tracks which Presentation node is running as a full-screen slideshow while the overlay owns the active slide index and camera and the node keeps only its ordered steps. `mobileMenuStore` lets the top bar's logo button toggle the mobile menu sheet.

## Notices and confirmations

- `pushNotice(message, tone = "info", ttl = 6500, action?)` queues a transient notice and returns its ID. Passing a `ttl` of 0 creates a sticky notice that persists until dismissed via the returned ID, and an optional single action (such as "Allow" on the network prompt) runs its `onClick` callback and dismisses the notice.
- `requestConfirm(message or options)` opens the confirmation dialog and resolves to true or false. If a confirmation is already open when a new one arrives, the earlier request resolves to false first. Calling `answerConfirm(ok)` closes the dialog and then resolves the promise.
- These two stores provide the app's only modal interruptions (rule 5), replacing unstyled browser dialogs with in-app dialogs that match the app's styling and keyboard handling. Operating-system file-access prompts are outside this rule.

Tests: `inspectorStore.test.ts` verifies that a context-menu focus node clears when the Inspector closes so a subsequent open displays the current selection.

## Node-keyed stores in brief

- `collapseStore` tracks the set of collapsed node IDs; a collapsed card keeps its result box and socket dots, or shrinks to a square, a value cell or an icon box ([[components#Card chrome]]).
- `pinStore` holds at most one pin per node, recording which output key to show rather than storing the node element. `pinNodeValue` is the single entry point that maps a node ID to a pin and toggles it: a group has no single output and pins with an empty key (recognized by its class name, [[save-format#The persisted type is the class name]]), while any other node pins its first output.
- `commentStore` holds node-anchored comment threads saved as an optional field, with no identity or permission model. A blank author becomes "Anonymous", `update` edits only the text and resolved flag so the original author is preserved, and `load` keeps the ID counter above every loaded `cm<n>` ID. The author name (`commentAuthorStore`, `solenoid.commentAuthor`) is stored per machine rather than per document. `commentsPanelUi` keeps the panel's open state externally so a right-click "Add comment" action can open a specific node's thread (`openFor`, consumed once via `consumeFocusNode`).
- `presentSocketStore` tracks the sockets each card currently renders, wired or unwired. Every rendered socket (`NodeSocket.tsx`) increments its count on mount and decrements it on unmount: a socket removed from a card that stays mounted (such as on a mode switch) leaves immediately, whereas a card that unmounts whole (such as a collapsed group's member) retains its last rendered set. Changes settle and notify once per commit. `presentSocketKeys(node, side)` filters declared sockets to rendered ones (or returns all declared sockets for a card that has never rendered) for Tidy's ports and collapsed group leaf rows; this state is render-only and never saved.
- `nodeNameStore` manages every node's addressable name ([[addressable-model]]). Calling `ensure(id, ctorName)` assigns a type-scoped default such as `Filter_2` when none is set, deriving the prefix from the class name or a placeholder's missing type. During loading, `claim` accepts a valid saved name as given, falls back to `ensure` if the name is invalid or already claimed rather than overwriting another node, and releases the old name when renaming an already-named ID. User renames run through `rename`, which validates identifier syntax and document uniqueness; loading or renaming to a numbered name advances that prefix's counter past it.

Tests: `collapseStore.test.ts`, `pinStore.test.ts` (toggle, remove, clear, and notifying only on change), `commentStore.test.ts` (editing never alters the author), `presentSocketStore.test.ts` (unrendered cards, declared socket order, and reference-counting duplicate mounts), `nodeSizeStore.test.ts`, `isolateStore.test.ts`, `nodeNameStore.test.ts`, and `saveTimeStore.test.ts`.

## App settings

Code: `settingsStore`

- **Storage and API:** `settingsStore` persists all app-wide preferences as one object under `solenoid.settings`. Calling `initSettings()` reads it once at startup and overlays saved values onto `DEFAULT_SETTINGS`. Callers access settings via `get(key)`, `set(key, value)` (a no-op when unchanged), and `toggle(key)` for booleans. Changes to `numberDecimals` and `sciAbove` push to the core formatter (`format.ts`) on load and on every change, and `formatAnnotationStore` and `frameFormatStore` both notify (`displaySettingsKey`) so every value box and Frame card redraws ([[C118]] formatTravelsWithValue). `settingsPanel` tracks whether the Settings dialog is open.
- **Schema and field types:** Adding a new setting requires updating the `Settings` interface, `DEFAULT_SETTINGS`, and `SETTINGS_SCHEMA` (which lays out the Settings dialog as titled sections of fields). Each field declares `key`, `label`, optional `help`, and `type`:
  - `boolean` (the default) renders a toggle.
  - `folder` renders a read-only path with a Choose button that opens the system folder picker (desktop only).
  - `segment` renders a row of mutually exclusive buttons from `options`.
  - `text` renders a free-text input with an optional `placeholder` that commits on blur or Enter rather than per keystroke.
  - Consecutive fields sharing an `accordion` title render inside one collapsible section matching the Packs accordion chrome.
- **Dialog sections (`Settings.tsx`):** The Settings dialog renders directly from `SETTINGS_SCHEMA` so new controls appear automatically. Sections appear in fixed order:
  - Appearance (the color palette picker from [[palette-and-theme]], with accent swatches below it rendered by the toolbar accent picker's `SwatchGrid` backed by the same store).
  - Schema sections in declared order; the Data section also displays "Network for this document" with an Allow button when the open document is foreign and still undecided, providing a path back to Allow after dismissing the network notice.
  - Renderer (the HTML-in-Canvas toggle, available only when Chrome's `canvas-draw-element` flag is enabled).
  - Packs (grouped into Everyday, Analysis, Science & Engineering, and Other for packs with no declared group).
  - Credentials (AI and data API keys) at the bottom.
- **Mobile exclusions:** A field marked `disabledOnMobile` has no mobile counterpart, so every consumer must both gray out the control and skip its behavior instead of silently doing nothing. The dialog grays out the row with "Not available in mobile mode." rather than hiding it so the page keeps a consistent layout and desktop users can still locate the row. This currently applies to Minimap position (the minimap does not render on mobile) and Always show Command Palette (the mobile palette anchors to the top and has no bottom strip to dock to).
- **Dialog layout and search:** The Settings dialog is a 580 px column (narrowing on phones with a 12 px gutter) that never widens with the window. It grows to fit its content up to 80% of the screen height and anchors 10% from the top so filtering shrinks it from the bottom without shifting the header. A `SearchField` at the right of the header beside the close button filters the dialog: while text is entered, the dialog flattens and shows only schema fields whose section title, label, help text, or accordion title contains every typed word, along with matching packs and fixed sections (Appearance, Renderer, AI, API keys), or a no-matches message when empty. Pressing Escape clears the search before closing the dialog.
- **CSS-driven settings:** On every change, `settingsStore` updates classes on `<html>` so stylesheets across React roots can respond: `hideGridDots` toggles `perf-no-grid-dots`; `minimapPosition` toggles `minimap-top` or `minimap-hidden` ([[layout-chrome]]); and `headerTitleCase` sets `hdr-case-upper`, `hdr-case-proper`, or `hdr-case-as-typed` to apply `text-transform` strictly to the card title's display element while keeping raw text in the editing input.
- **Grid snap (`gridSnapStore`):** `gridSnapStore` is a separate preference persisted under `solenoid.gridSnap`. Its snap step matches the canvas dot spacing (`DOT_SPACING` = 24 world units) so snapped positions land directly on visible dots: `FlowSurface` aligns React Flow's background pattern to the same lattice used by React Flow's `snapToGrid` and scales the dot tile from it.

Tests: `settingsStore.test.ts` verifies that `initSettings()` overlays saved values onto defaults using an in-memory `localStorage`.
