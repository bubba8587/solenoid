---
aliases: ["Live connections"]
tags: [spec, computation]
---
<!-- [[C23]] calcModes; covers: public/solenoid.config.json -->

# Spec: Live connections

Serves [[C23]] calcModes. This spec defines how connection nodes fetch, cache, gate, and refresh external data.

A **connection node** pulls data from outside the graph: a URL (Web Source, Import HTML, Import XML), a local file (Local File), a web or plugin service (Geocode, Weather, Road Routes, Holidays, FX, Data Feed, Task Notes, Import Obsidian Note), or a vault folder (Vault Folder).

- **Path safety:** Vault Folder rejects any folder path that escapes the vault, and Local File rejects any filename that escapes its data folder (including `..` segments and network shares) before reading anything, except a file the user picked themselves ([[#A file outside the data folder]]). If a note is renamed or deleted between directory listing and reading, Vault Folder omits that note rather than failing the whole read.
- **Persistence:** A connection node saves only its reference (URL, path, or query) in the document and never saves fetched data, so reopening a document fetches fresh data.
- **Files:** Shared caching and status state live in `connectionStore.ts`, node fetch logic lives in `nodes/connection.ts` and the respective node modules, HTTP transport lives in `httpBridge.ts`, and status rows and refresh buttons live in `components/ConnectionNodes.tsx`.

## The cache key

Each connection node caches its latest result under a composite key produced by `connectionStore.key(id, reference)`:

```
<globalGen>:<nodeToken>:<reference>
```

- **`globalGen`:** This is a single application-wide counter shared across all connection nodes.
- **`nodeToken`:** This is a per-node counter that starts at `0` until first incremented.
- **`reference`:** This is the node's own descriptor of what it fetches—for example, a trimmed URL, `url#t=<table>` for Import HTML, or `lat,lon,unit,pastDays,forecastDays` for Weather. An empty reference means the node has nothing to fetch, leaving it idle with a null output.
- **Post-fetch selection:** Each node excludes parameters that can be applied locally to cached data—such as Geocode's selected match, Holidays' region filter, and Currency's conversion amount—so changing those inputs recomputes without triggering a network request.

An ordinary `processGraph()` pass triggered by editing an unrelated node leaves all three key parts unchanged, so the connection node returns its cached result with no network or disk access. A refresh changes exactly one part:

```mermaid
flowchart LR
    key["the cache key:<br>globalGen : nodeToken : reference"]
    one["refreshConnection(id),<br>its button or timer"] -->|"bumps nodeToken"| key
    all["refreshAllConnections()"] -->|"bumps globalGen"| key
    edit["editing the card's reference<br>(URL, path, query)"] -->|"changes reference"| key
    other["any other processGraph()"] -.->|"changes nothing:<br>answers from the cache"| key
```

- **Single-node refresh (`refreshConnection(id)`):** Incrementing `nodeToken` causes only that node to fetch again. Both the card's refresh button and its auto-refresh timer call `refreshConnection(id)`. The timer resides in `connectionStore` (`connectionStore.autoRefresh(id, minutes)`) and is synchronized by the node's `data()` and cadence field, so an unmounted node inside a composite or collapsed group continues refreshing; a timer whose node no longer exists in any graph clears itself on its next tick.
- **Global refresh (`refreshAllConnections()`):** Incrementing `globalGen` forces every connection node to fetch again and notifies store subscribers. It backs the "Refresh all connections" menu item.
  - Import Obsidian Note observes the updated counter in its `data()` and re-reads its note (from a wired path or picked file), so unmounted instances inside composites or collapsed groups refresh as well.
  - If an Obsidian note was renamed or deleted since it was last read, Import Obsidian Note retains the last loaded content and displays `"Gone from the vault (renamed or deleted). Showing the last copy."` above the body (a wired path pointing to no note states that instead).
  - Opening a document checks whether the note still exists without re-reading it (`checkGone` via `vaultFileExists`; platforms without vault access never mark a note gone), and a failed read runs the same check before setting the flag. The gone flag travels on the node's connection state and clears on the next successful read.
- **Heavy-mode composite staleness:** A heavy-mode composite (which holds outputs until Solve) tracks staleness via `connectionStore.liveStamp(ids)` across every nested node, combining `globalGen`, each live node's `nodeToken`, and a per-node count of completed fetches incremented by `scheduleConnectionRecalc(id)`. Refreshing or receiving new data marks the composite stale rather than passing silently, and Solve waits for fetches it initiates. If Solve exhausts its rounds while fetches are still completing, the composite stays stale; a global refresh with no live node inside leaves the composite held.
- **Alert compatibility:** Both `refreshConnection(id)` and `refreshAllConnections()` invoke `processGraph()` outside any rebuild scope ([[compute-pass#A refresh never runs inside a rebuild scope]]) so downstream Alert nodes still fire on updated live values ([[alert-node-alerts-hud#When it fires]]). Because a rebuild scope suppresses alerts, running a refresh inside one would drop alerts that should fire.

**Tests:**

- `connectionStore.test.ts` verifies that `refreshConnection` never enters a rebuild scope and that changing the cache key delivers new values to a downstream Alert so status transitions fire.
- `liveCardUnmounted.test.ts` verifies heavy-composite staleness on refresh and fetch completion, first-Solve waiting, out-of-rounds staleness, unaffected composites on global refresh with no inner live nodes, cadence refresh inside composites, cleanup after node deletion, and timer clearing when cadence is `0`.
- `importObsidianGone.test.ts` verifies that missing vault notes show the gone flag while preserving body text, that the flag clears when the note returns, that platforms without vault access never flag a note gone, and that a node with no selected note is never marked gone.

## A cadence holds wired changes

A card with **Auto-refresh** above 0 keeps its answer until the next refresh when what is wired into it changes (author 2026-12-21). At 0 it fetches as soon as its inputs change. Weather, Road Routes, FX, Vault Folder, Task Notes and Import Obsidian Note, the cards with both a cadence and a wired reference, take their key from `connectionStore.askKey(id, minutes, own, wired)`, which returns the standing answer's key while it holds.

- **What asks anyway:** the card's Refresh, its timer, Refresh all connections, and an edit to the card itself: a setting, a typed field, or connecting, disconnecting or swapping a cable (an undo's swap too: `askKey` compares where the card's cables come from). `ownAndWired` splits typed fields from wired ones. Setting the cadence to 0 releases a held change at once.
- **What is never held:** only a landed answer is worth keeping, so a card whose last fetch failed, or that has none, asks. A blank or error input answers for the card at once.
- **Chains still land:** a card that asks anew (first open, or a refresh) holds nothing until every load and its recompute have settled, so Refresh all connections brings a Web Source's new rows through Road Routes instead of holding them for a cadence.
- **Composites:** a Solve is itself a request for fresh answers, and a run of many passes (By-Row, live or held) gives a card a different input each pass, so neither holds (`withoutHolding`). What such a run may ask is § One question per run.
- **It shows it:** the status row's dot turns to the hollow gold ring a Composite or Solver waiting on its button shows (`StatusDot`, `held` on the connection state), with no text (author 2026-12-21; its tooltip says to refresh): the row keeps the time of the answer shown. Import Obsidian Note, which has no status row, shows the ring beside its wired path. The answer shown is wholly the old one: Road Routes keeps its last table rather than joining new places to old distances, and FX converts in the currencies its rate is for; an amount that has since changed currency is `#UNIT!` saying to refresh.

**Tests:** `connectionHold.test.ts` verifies the hold, each way out of it, chains on a refresh, failed fetches, and composite runs.

## One question per run

A live card keeps one answer, and its fetch lands after the pass that asked. So when a Composite runs its inside many times (By-Row, Scenarios, Data Table, Goal Seek, Monte Carlo, Simulation) and the runs ask a card inside for different things, the card can't answer each run (author 2026-12-22): it gives `#DOMAIN!` in every run, saying to do the lookups outside and wire the answers in. Before, every row showed the last answer to land, and By-Row set to run live asked the service again without end.

- **What counts:** the reference a card passes to `connectionStore.key`, not its cables. Runs that ask the same thing answer as they would outside, so a Currency card whose amount differs by row at one rate is right in every row, and so is a run of one scenario or one row. A blank or error input is a question of its own, since the card drops its answer for one: Weather and Road Routes ask for `""` there.
- **How:** `connectionStore.oneQuestion(ids, fn)` wraps the runs. `key` throws the error on the first run that asks something else, before the card fetches, so the service hears the first question alone. The runs then go again with that card refused from the start, and the engine's guard carries the error to every output it feeds, and no other.
- **Chains:** an answer landing between two runs can change what the card it feeds asks. Where one landed, the runs start over (four tries) before a card is refused.
- **Modes that sum up their runs:** Monte Carlo and Goal Seek answer with this error itself (`isManyQuestions`), not a spread of nothing or `#CONV!`.

**Tests:** `connectionHold.test.ts` ("a live card in a composite's many runs") verifies each mode, the single request, runs that ask the same thing, a nested composite, and a landing mid-run.

## Fetching in the background

A connection node's `data()` remains synchronous. On each evaluation pass, it follows four steps:

1. The node constructs the cache key and returns the cached result immediately if the key matches the last completed fetch (`lastKey`).
2. The node checks the network gate (below) and returns the cached result if permission is denied; it records the key as fetched only after a fetch actually starts, so a denied pass asks again on the next run.
3. If no fetch for this key is already in flight (`inflightKey`), the node launches one without awaiting it.
4. The node returns the cached result (stale or null) until the fetch completes. An unfetched Frame output is always null rather than an empty Frame with no columns.

```mermaid
flowchart TD
    d["the card's data(), synchronous"] --> same{"key = the last<br>fetched key?"}
    same -->|yes| cache["the cached result"]
    same -->|no| gate{"the network gate<br>allows it?"}
    gate -->|no| gated["the cached result,<br>status gated; asks again next run"]
    gate -->|yes| fly{"already fetching<br>this key?"}
    fly -->|no| start["start the fetch,<br>don't wait"]
    fly -->|yes| ret
    start --> ret["the cached result for now<br>(stale or null)"]
    start -.->|"it lands"| land["store it; one coalesced<br>processGraph() next tick"]
```

- **Synchronous design rationale:** Making `data()` async would block every graph recompute—including every frame of a slider drag—behind network latency, and `engine.reset()` on overlapping recomputes would cancel in-flight fetches.
- **Async exceptions:** Import HTML, Import XML, and Local File use an async `data()` that returns the in-flight promise for the current key (`inflight`) so recomputation awaits their read. When the desktop shell's Parquet reader rejects a column, Local File surfaces the reader's error rather than `#REF!`.
- **In-flight tracking and race protection:** Background nodes launch requests through `fetchInBackground(id, promise)`, which tracks each promise under the node's ID until completion. When a fetch resolves, the node stores the result and key and calls `scheduleConnectionRecalc(id)`, scheduling a single coalesced `processGraph()` on the next tick so multiple simultaneous completions trigger one recompute.
  - A fetch whose key has been superseded by a newer request is discarded, preventing slow responses for an earlier reference (such as a previous currency pair, location, or URL) from overwriting newer data.
  - A failed fetch still records its key so broken URLs do not retry continuously until the key changes.
- **Settlement helpers:** Other asynchronous loads register via `trackInflight(promise, id?)`. `whenConnectionsSettled(ids?)` resolves once every tracked load (or every load matching `ids`) settles, and `hasInflightConnections()` reports whether any loads remain pending. Headless runners such as the marketing scene stage await settlement to recompute once; inside the interactive app, only a heavy composite's Solve awaits its inner nodes ([[composite-nodes]]), while normal passes never block.

**Tests:**

- `connectionRace.test.ts` verifies that stale Currency and Weather responses arriving after newer requests are discarded.
- `liveCardUnmounted.test.ts` verifies that Web Source retains the newer URL's data when an older response arrives later, and preserves the original data when switching away from a URL and back.
- `localFileRace.test.ts` verifies that an older Parquet read never overwrites a newer Frame, that rejected columns report the reader's error, and that filenames escaping the data folder are rejected before any read occurs.
- `connectionStore.test.ts` verifies that Weather's daily Frame stays null until its fetch completes.

## Status

- **Status states:** Each connection node stores its status in `connectionStore` as `idle`, `loading`, `ok` (with row count, column count, and `fetchedAt`), `error` (with an error message displayed on the card), or `gated` (rendered in the status row as `"Waiting for permission"`).
- **Lifecycle cleanup:** `connectionStore` implements `forget` and `forgetAll` ([[stores#The rules]]). Deleting a node clears its status and token, and a full graph rebuild clears all statuses and tokens while dismissing any pending permission prompt so an Allow button left over from a previous document disappears and grants nothing if clicked.

## The network gate

A document opened or imported from an external source is marked **foreign**, and its connection nodes fetch nothing until permission is granted ([[engineering#Untrusted content]]).

- **Permission check:** `networkAllowed()` returns true for user-authored documents, when the "always allow" preference (`alwaysAllowNetwork`) is enabled, or after permission has been granted for the current document. Every network-fetching node calls `requestNetwork(id)` before fetching (Local File reads local disk only and bypasses the gate):
  - When allowed, the node proceeds with the fetch.
  - When denied, the node records itself as `gated`. On the next tick, once all gated nodes have registered, a single sticky warning prompts `"This document connects to N services. Allow it to fetch?"` with an **Allow** button. It is shown once until it is answered: dismissed, it stays away for the document, and once allowed, a card that a later change makes wait ([[workspace-tree#Trust after a change]]) asks anew.
- **Web images and Markdown resources:** External media counts as a network fetch. While permission is withheld, remote images on Image cards, Reports, and Frame cells (Record, Cards, and popup Form views) render a dashed `"Web image"` placeholder (`components/WebImage.tsx`). Rendered Markdown (in Note cards or text values) strips external `src`, `srcset`, `poster`, `background`, SVG `href`, and any style or SVG attribute that would fetch ([[reports-and-notes#What CSS may load]]) via `noteHtml.ts`.
  - A URL counts as external whenever browser URL resolution leaves the app's origin (`webUrl.ts`), catching forms like `\\host/x` and embedded newlines inside `https`.
  - An image object held by its source node carries a `held` flag wherever it renders, so a card pasted from a foreign document ([[script-sandbox#A document someone else wrote]]) continues withholding its image even inside a user-authored Report.
  - Each held resource joins the shared permission prompt via `askNetwork`, which increments the prompt count without mutating node state so render passes can invoke it safely. Inline `data:` images render immediately.
- **Deployment trusted sources:** Self-hosted web deployments can list pre-trusted hosts in `solenoid.config.json` alongside `index.html` (`deploymentConfig.ts`, `docs/self-hosting.md`), loaded once at browser startup; the public web build ships an empty list, and the desktop app ignores this file.
  - Nodes that supply their target URL (`requestNetwork(id, card, url)`: Web Source, Import HTML, Import XML) fetch from listed hosts without prompting in any document, while unlisted hosts still prompt.
  - Valid entries are lowercase exact hosts (`portal.company.com`) or leading-dot domain suffixes matching the domain and subdomains (`.company.com`), with an optional port that must match exactly; wildcards, schemes, and paths are discarded. Missing, malformed, or SPA-fallback HTML responses configure no trusted hosts.
  - Trusted hosts only skip the browser permission prompt; the desktop shell's local-network block for foreign documents still applies. Verified in `deploymentConfig.test.ts`.
- **Granting access:** Calling `allowNetwork()` (via the Allow button or Settings ▸ Data) persists the grant in the document's metadata and invokes `refreshAllConnections()`. Importing a file strips any saved grant from the file so shared documents cannot bypass the prompt.

**Tests:**

- `connectionStore.test.ts` verifies that user-authored documents are never gated, undecided foreign documents gate nodes as `gated`, `allowNetwork()` and `alwaysAllowNetwork` lift the gate, stale Allow prompts from previous documents never apply after switching documents, and saved grants persist across reloads.
- `foreignPaste.test.ts` verifies that web images pasted from foreign documents remain held until network access is allowed, while user-authored cards remain unaffected.

## The demo vault

Serves [[vault-read#Which notes are read]]. Solenoid bundles a read-only demo vault so Obsidian and local-file features work in the browser and before a local folder is configured.

- **In-memory provider:** The demo vault (`demoVault.ts`, `demoVaultData.ts`) uses the sentinel root `solenoid:demo-vault`. Path-aware `fs()` routing in `fileBridge` directs paths under that root to an in-memory provider while leaving real desktop filesystem operations untouched.
  - Any write attempt against the demo vault throws an error.
  - Prefix checks enforce a path boundary so paths like `solenoid:demo-vault-evil/x` do not match.
  - Because the sentinel root contains a colon, it cannot collide with a user-entered folder path.
  - Demo files are lazy-loaded outside the main bundle. Directory listings return only direct entries, and `stat` returns no timestamps because bundled files carry none.
- **Data folder resolution:** Local File resolves its data folder in the same precedence order as the vault ([[D62]] demoVaultResolution): `getCsvFolder` returns the demo vault's `Data` folder when a marketing page forces demo mode, otherwise the data folder configured in Settings, otherwise the demo `Data` folder when "Use demo vault" is enabled. Sample seeds (such as Personal Finance) read tables from this folder rather than bundled URLs. Demo workbooks read through the standard workbook pipeline (§ Excel workbooks), demo CSVs read through `fs()` and parse in the core (`csvToFrame`), and Parquet files require the desktop shell's reader and a real filesystem folder.
- **Marketing override and dev server:** The marketing force switch locks the vault root and data folder together and is never persisted. On the development server, `/__demo-vault` (`vite.config.ts`) reads demo files live from disk so Obsidian edits appear on refresh.
- **Picking a file or folder:** Local File, Import Obsidian Note, Vault Folder, and Write to Obsidian all select targets through `PickField.tsx`, which calls `chooseFile` (`chooseFile.ts`).
  - **Desktop dialog:** On desktop, `chooseFile` opens the native OS file dialog rooted at the data folder or vault and filtered to the node's extensions, avoiding browser prompt dialogs ([[components#The rules]] and the stores floor spec). Selected paths are stored relative to that root (handling Windows slashes and case insensitivity), selections outside the root are rejected with a notice (Local File takes them: [[#A file outside the data folder]]), and a second request cancels the first.
  - **In-app picker:** On the web, and for the demo vault on any platform, `chooseFile` opens `FilePicker.tsx` inside the shared popup shell (`filePickerModel.ts`). Without a query, the picker browses folder by folder with breadcrumbs, item counts, folders sorted before files, and →/← navigation; typing in the header Filter searches all paths, ranking filename matches above folder matches with matched characters highlighted. The popup adopts the calling card's accent (`readChipPopupStyle`), finishes with a footer confirm action, supports click-to-select and double-click/Enter/Choose confirmation, and lists the current folder first in folder mode. On phones (640 px and below), the list fills the popup without a preview pane, taps pick files or open folders directly, Filter collapses to a magnifier icon, touch rows enlarge, and breadcrumbs reuse the Cube popup's drill-down bar.
  - **Preview, recents, and missing picks:** On desktop widths, a preview pane displays note properties (formatting dates as dates) and opening lines, Frame headers and initial rows, or folder contents. Recent picks per kind (`Recent`, stored in browser storage) lead the list, the popup resizes via its corner grip, and a previously picked path that no longer exists still displays on the card marked as missing.
  - **Large-vault performance:** File listings run once per session so reopening the picker displays cached entries immediately while refreshing in the background (`listed`, `relist`, [[engineering#Performance]]). Search operates on pre-lowercased paths deferred behind typing and caps rendered rows at 300 while reporting how many additional matches exist. Previews read only file heads (`readTextHead`: 64 KB for CSV, 16 KB for notes, sliced in memory for the demo vault), parse complete CSV lines through `csvToFrame`, and render via `FrameDisplay`.

**Tests:**

- `demoVault.test.ts` verifies path-boundary matching, precedence of marketing force and configured folders over the demo vault, in-memory listing/reading/existence/path-joining and write rejection, and Local File reading bundled CSVs into typed Frames without desktop APIs.
- `chooseFile.test.ts` verifies relative-path normalization (including empty root, outside-root rejection, and Windows slashes/casing), web picker resolution and cancellation, and cancellation of an open picker by a second request.
- `filePickerModel.test.ts` verifies folder-first natural sorting, name-first search ranking and highlighting, fast capped search over 100,000 paths, partial trailing-line removal on head reads, and per-session listing caching.

## A file outside the data folder

Local File's `fileName` is a path inside the data folder, or on desktop a full path (`C:\Users\…\sales.xlsx`) to a file anywhere on the computer. It needs no data folder set.

- **The user's pick opens it, never the document's word** (`pickedFiles.ts`): the app keeps, on this computer, the files the user chose in the card's dialog or opened with Solenoid from the file manager ([[workspace-tree#Files opened from the system]]), and reads a full path only when it is one of those. A document from someone else that names a private file gets an error asking to pick it, whatever it was allowed otherwise ([[B18]] safeToShare).
- Paths are compared as written, so `..` never leads from a picked file to another, and a network share isn't a full path.
- On another computer the card asks for the file again.
- A pick inside the data folder still keeps the path relative to it. Every other field that picks a file refuses one outside its root.

Tests: `openData.test.ts`.

## Dates and column types of a file

- **CSV date order:** Local File's Dates toggle (`dateOrder`: Auto, MDY, DMY, YMD) controls how numeric-only dates in CSV files are parsed (`csvToFrame(text, order, shortYears)`, `frame_columnar`, and `infer_file_column` in `csv.rs`).
  - In Auto mode, a column infers Date only for ISO dates ([[C44]] dateSerials, [[frame-model#Type inference]]).
  - Under an explicit order, columns whose cells parse in that order (such as `1/2/2026` under MDY) also infer Date with the same stray-cell tolerance as numeric columns, while columns that fail the order (such as `3/15/2026` under DMY) remain Text rather than partially converting.
  - `dateOrder` and `shortYears` are part of the cache key, so changing it re-reads the file (or every file in a pattern). File previews always parse in Auto mode.
- **Two-digit years (`shortYears`):** off by default, since a date needs a four-digit year everywhere ([[C44]] dateSerials, author 2026-12-23). The checkbox beside Dates, "Two-digit years as 1950–2049" (the range is in the label at the author's ask), says the file writes them short: 00–49 is 2000–2049, 50–99 is 1950–1999, as DATEVALUE reads them ([[excel-divergences]]). It is saved on the card and not in Settings, because a file's meaning belongs to the document: a Setting would change the answers when someone else opens it.
  - `with_full_year` (`excel_criteria.rs`) writes the year out in full (`3/15/27` as `3/15/2027`, `15-Mar-27` as `15-Mar-2027`, `27/3/15` under YMD as `2027/3/15`) and the ordinary reader reads that, so every rule above still holds. It needs a day, a month and exactly two digits of year: `3/15`, `Mar-27` and `3/15/927` stay text.
  - With it on, a column of such dates infers Date in Auto too, unless any cell could be either order (`3/4/27`): that column stays Text until MDY or DMY is picked, because a stray cell would be lost to `NaN`. Told it is Date in the popup, those cells are `#AMBIGUOUS!`.
- **Column retyping from the Table popup:** Local File's output opens in the Table popup with live header type buttons (`onRetypeColumn`, cycling Number / Text / Date / Boolean just like Frame Input; [[table-popup]]).
  - Clicking a header saves the override by column name in `columnTypes`, re-reads the file, and reopens the popup on the updated Frame (`retypeColumn` in `ConnectionNodes.tsx`).
  - Retyping re-parses from the Frame's preserved source text (`retypeColumns` in `frame.ts`, using `raw`), so switching a column to Text recovers leading zeros like `02134` that Number read as `2134`, and Date uses the node's `dateOrder` and `shortYears`.
  - Selecting the file's original inferred type removes the override entry (compared against `readTypes`) so the column follows future file changes automatically. Because overrides key by column name, re-exported files with reordered columns preserve them; for file patterns, each file is retyped before stacking. Overrides are part of the cache key.
- **Web Source parity:** Web Source shares the same `dateOrder` toggle and Two-digit years checkbox for fetched CSVs (leaving JSON parsing unchanged) and saves Table popup `columnTypes` overrides against `readTypes` so refetches reapply them. Both Local File and Web Source share `retypeAndReopen` (`ConnectionNodes.tsx`) and `pickedColumnTypes`. Verified in `webSourceDates.test.ts`.

## Excel workbooks

Local File and Web Source read `.xlsx` and `.xlsm` workbooks directly in the Rust core (`xlsx.rs` on the `calamine` crate), making workbooks available across the browser, desktop app, demo vault, and headless runner. Macros are never executed; files are read-only.

- **Named Excel Tables only:** Workbooks are read exclusively through named Excel Tables (Insert ▸ Table or Ctrl+T), never raw worksheets or ad-hoc cell ranges, because Tables define explicit boundaries and header rows whereas worksheets contain title banners, notes, and gaps.
  - Once a read discovers Tables (`xlsxTables`), the node's Table picker (`tableName`, persisted) lists each Table along with its sheet name (omitting the sheet name when it matches the Table name; row counts belong to the output Frame).
  - An empty pick automatically reads the sole Table when a workbook has only one; when multiple Tables exist, the node stays idle with status `"Pick a Table: …"` (an idle node's status text replaces `"Not connected"`).
  - Table matching is case-insensitive, matching Excel. Workbooks with no Tables error with instructions for creating one, and missing Table picks error while listing available Table names. Support for raw sheets or ranges remains intentionally omitted unless real protected or externally owned workbooks require reopening it.
- **Cached formula results:** Each cell reads the cached value Excel saved in the workbook without recalculating formulas.
  - A formula cell lacking a cached value (such as one generated by a script and never saved by Excel) produces a per-cell `#UNCALC!` naming the cell and formula (`"F6 holds a formula (=B6*2) Excel never calculated. Open the workbook in Excel and save it."`) rather than a blank, while distinguishing it from a formula that genuinely evaluated to `""` (which imports as blank).
  - Excel error cells translate to Solenoid errors (`#NUM!` becomes `#DOMAIN!`, `#NULL!` becomes `#VALUE!`, and `#GETTING_DATA` becomes `#UNCALC!`, naming the cell and Excel's code). Results reflect the file's last save and never unsaved edits in an open Excel window.
- **Cell-based column typing:** A column adopts the type shared by the majority of its populated cells (Number, Date by number format, or Boolean) when at most 10% of populated cells disagree; each stray cell becomes `#VALUE!` naming the cell and its content, while missing-value markers (`n/a`, `-`, and similar) become blank.
  - Columns exceeding the stray threshold become Text with every cell rendered as text. Text stored as text in Excel remains Text so codes like `02134` retain leading zeros.
  - Dates normalize to Excel's displayed calendar day: 1904-system serials shift to the 1900 system, and serials before 1 March 1900 shift past Excel's fictional 29 February 1900 ([[C44]] dateSerials). Durations (`[h]:mm`) read as numeric days.
- **Retyping workbook columns:** Non-Text columns preserve cell text in `raw` (with dates formatted as ISO) so Table popup type buttons behave identically to CSVs (§ Dates and column types of a file). Under a picked type, errors without underlying text (Excel error cells or uncalculated formulas) remain errors, stray values re-parse from their text (`retypeColumns` in `frame.ts`), and blank cells remain blank. Text columns carry no `raw` array and preserve their error cells under retyping.
- **Workbook patterns:** File patterns (§ A folder as one table) match workbooks too, reading the selected Table (or each workbook's sole Table) across matched files and reporting workbooks missing that Table in the skipped-files note. The Table picker aggregates all Tables across matched workbooks and idles on `"Pick a Table: …"` when no Table is picked and nothing could be read.
- **Web Source binary fetches:** Web Source fetches URLs ending in `.xlsx` or `.xlsm` as raw bytes via `fetchBytes` (`httpBridge.ts`; on desktop `net_fetch` returns base64 when `binary` is requested). If any other URL (such as a share link) returns a response starting with zip magic bytes (`PK\3\4`), Web Source re-fetches it as bytes and parses it as a workbook.
- **Card layout:** The card leads with the file or URL field, Table picker, and status row, while `All matching`, `Dates`, `Two-digit years as 1950–2049`, and `Auto-refresh` reside in a collapsible Options section (DESIGN.md § Card sections) that opens automatically when any of those options is configured.
- **Demo workbook:** The demo vault ships `Data/sales-targets.xlsx` (containing Tables `Targets` and `Reps`, generated by `scripts/xlsx-fixtures.py`) so browser users can test workbooks. Binary demo files register via `DEMO_VAULT_BINARY`, fetch through `readBinary`, and are served raw by the dev server.
- **Streaming Table-bounded reads:** The reader extracts each Table's bounds from its XML part (`table_parts` in `xlsx.rs`: `ref`, `headerRowCount`, `totalsRowCount`, and column names from any `.xml` entry with root `table`) and streams only cells inside those data rows via calamine's `worksheet_cells_reader`. This avoids calamine's dense full-sheet table loader (which turns a stray cell far down the sheet into gigabytes of memory), lets Table listing skip sheet decoding, excludes header and totals rows (including headerless Tables with totals rows), and yields zero-row Frames for header-only Tables. Formula text is streamed in a second pass only when a formula in the Table has no cached value.
- **Blank rows at the end:** a Table ends at its last filled row, whatever its range claims (author 2026-12-23: a pasted whole column left a 60-row source claiming a million). Styled empty cells, formulas that answered `""` and text of spaces alone count as blank; a formula Excel never calculated doesn't. Only filled rows take memory (`Grid` in `xlsx.rs`). Once 1,000 rows sit blank, the reader asks `filled_rows` where the sheet's last filled cell is, which reads the XML as text from the end of each stretch, and stops there; a full sheet never asks. A Table claiming a million blank rows past sixty reads in about a tenth of the time parsing them took. XML it doesn't recognize means every cell is parsed. A blank row between filled ones stays, as it may be there on purpose; a CSV drops every blank row wherever it is, one of commas alone included.
- **Limits and open gaps:** A Table whose filled rows pass `MAX_CELLS` (25,000,000 cells) is refused as it is read, and fetched workbooks obey `MAX_FETCH_BYTES`. Two open gaps remain: zip inflation (such as huge shared-string tables) is not yet capped, and calamine panics on workbooks whose sheet relationships point outside `xl/`, resetting the engine.

**Tests:**

- `crates/solenoid-core/tests/xlsx.rs` tests hand-built workbooks in `fixtures/xlsx/` (`scripts/xlsx-fixtures.py`), covering Table listing, Tables beneath title rows, cell-based typing, strays and missing markers, uncalculated/blank/shared formulas, Excel error cells, `raw` preservation, 1904 dates, far-corner stray cells, totals rows with and without headers, header-only Tables, and errors for missing Tables, tableless workbooks, and non-workbook files.
- `xlsxConnections.test.ts` tests Local File's pick prompt, saved picks, single-Table auto-selection, retyping preservation of textless errors and blanks, missing Tables, workbook patterns and Table lists, Web Source extension and magic-byte detection, and tableless workbooks.

## A folder as one table

Reading a single file and reading a folder of files serve one workflow and therefore share the Local File node ([[B11]] maximalMerge). Local File's `fileName` holds either a single filename or a glob pattern containing `*` or `?` (`isFilePattern` in `fileGlob.ts`).

- **Glob matching (`matchFiles`):** Patterns split on `/`, where `*` matches characters within one folder, `?` matches one character, and `**` matches the current folder and all nested subfolders up to `GLOB_MAX_DEPTH`, skipping hidden folders. Matching is case-insensitive, includes only CSV, Parquet, and Excel files (`listLocalFilesMatching`), caps results at `GLOB_MAX_FILES`, and sorts naturally with numeric segments ordered by value (`2026-2` before `2026-10`).
- **Stacking (`readFilesAsOne` in `nodes/connection.ts`):** Each matched file reads normally, receives a leading `File` column containing its path relative to the data folder (named `Source file` if the file already has a `File` column), and stacks through the Append node's body so columns align by name and missing columns fill with blanks.
- **Partial and total failures:** Unreadable files are skipped and listed beneath the status count (`"1 didn't read: name (reason)"`, naming up to the first three) while remaining files load. Matching zero files or failing to read any file puts the node in an error state.
- **Status and refresh:** Multi-file reads report the file count via `files` on connection state (for example, `"3 files · 6:21:48 AM"`, never repeating output dimensions already shown on the chip). Newly added files are picked up on manual Refresh or auto-refresh like any other change.
- **Card UI:** The card exposes patterns in an `All matching` field below the file picker. Typing a pattern replaces the picked file, picking a file replaces the pattern, and clearing the field clears only a pattern.
- **Runtime support:** Folder patterns work wherever CSVs work—the desktop app, demo vault, and headless runner (`run-graph --data <folder>`)—while Parquet files still require the desktop shell's reader.
- **Per-file Cube output (`files`):** The `files` output emits a Cube with one row per loaded file containing `File` and `Table` (the file's own Frame), or empty for single-file reads. A By-Row Live Composite ([[composite-nodes#By-Row]]) consumes this Cube one row per pass, unnests `Table` inside, and returns a Cube of transformed Frames that Unnest stacks downstream ([[frame-verbs#Nest and Unnest]]); applying Unnest directly to `files` stacks the raw files.
- **No Plan output:** A pattern never produces a Plan output because a folder of project files does not define a single schedule.

**Tests:** `localFolder.test.ts` tests pattern matching against a synthetic directory tree, stacked output Frames, partial file failures, empty matches, and per-file processing through a live By-Row Composite and Unnest.

## HTTP

`fetchText` and `fetchJson` in `httpBridge.ts` execute HTTP requests across desktop and browser builds.

- **Desktop transport:** On desktop, absolute `http(s)` URLs route through the shell's `net_fetch` (`src-tauri/src/net.rs`), bypassing browser CORS restrictions. Relative URLs (such as bundled assets) still use browser `fetch`.
- **Local-network isolation for untrusted documents:** Documents authored elsewhere—and cards pasted from foreign documents (`writtenElsewhere`, [[script-sandbox#A document someone else wrote]])—can never reach the host machine or local network even after network access is allowed ([[B18]] safeToShare).
  - The desktop shell inspects resolved network addresses rather than URL spelling, checking the initial host, every redirect target, embedded IPv4 representations (IPv4-mapped, NAT64, 6to4), and every DNS-resolved IP at connect time with no proxy.
  - Loopback, private, link-local, carrier-grade NAT, unique-local, and other non-public ranges are rejected with an explicit refusal error. User-authored cards may still reach local addresses (such as TaskNotes on localhost).
- **User-Agent:** Desktop requests send `DATA_FETCH_UA` (`"curl/8.4.0"`), because endpoints like FRED's `fredgraph.csv` operate behind firewalls that allow recognized CLI clients (`curl`, `python-requests`, `wget`) while dropping browser strings, custom strings, and reqwest's default User-Agent.
- **Browser errors and HTTP status:** In the browser build, cross-origin blocks surface as `CorsLikelyError` directing users to the desktop app. Non-OK responses throw `HTTP <status> <text>`.
- **Binary bodies and size cap:** `fetchBytes` returns binary payloads (such as Excel workbooks) under the same errors and size limit, requesting `binary` (base64) from desktop `net_fetch`. Every response is capped at `MAX_FETCH_BYTES` (64 MB): oversized `Content-Length` headers are rejected before reading, and streamed responses abort immediately upon crossing the limit.

**Tests:**

- `net.rs` unit tests (`cargo test --manifest-path src-tauri/Cargo.toml net`) verify rejection of all non-public address encodings and DNS names resolving to loopback, acceptance of public addresses, and loopback access for user-authored fetches vs rejection for foreign fetches.
- `httpBridge.test.ts` tests desktop local-network flags, refusals, HTTP statuses, and empty 204 responses, plus browser text/content-type handling, `TypeError` to `CorsLikelyError` mapping, HTTP errors, pass-through failures, pre-read `Content-Length` rejection, under-cap reads, and relative URLs using plain fetch.

## Service providers

The five built-in service nodes call keyless, CORS-open public APIs: each provider module builds request URLs, the node owns fetching and caching, and the Rust core parses responses (`providers.rs`, frozen in `fixtures/core/providers.json.gz`). Geocode match selection remains on the node (`pickGeocodeMatch`). Malformed replies parse as empty rather than throwing errors, and every populated column aligns to one row per dated entry in the reply. Currency and country pickers read bundled copies of each provider's list to avoid unnecessary requests for static metadata.

- **FX:** FX calls Frankfurter's ECB reference rates (updated once per business day) at `/v1/latest?base=X&symbols=Y` for spot rates and `/v1/{start}..{end}?base=X&symbols=Y` for inclusive ISO date ranges. Malformed bodies produce a null rate, time series sort by date, and non-trading days (weekends and holidays) are omitted rather than null. Every currency code registers as a display unit so the node's target-currency unit resolves at render. The spot node's Amount input is a combo socket that converts list inputs item by item at the single spot rate.
- **Holidays:** Holidays calls Nager.Date (`/api/v3/PublicHolidays/{year}/{CC}`), truncating the year to an integer and trimming/uppercasing the country code. The node caches the raw response text and filters by region on each evaluation. Output rows preserve the API's ascending date order, dropping undated entries; nationwide holidays always apply, subdivision holidays apply when the selected region appears in their counties list, and a blank region keeps all holidays. Days-to-next counts whole days between UTC-midnight serials, returning `0` for today and null when no holidays remain.
- **Place tables:** Geocode outputs one, and Weather and Road Routes read one: a place per row, its columns `[name], [lat], [lon]` by position whatever their headers (the charts' pattern of reading columns in order, documented on the socket and in its example), so Geocode's output wires straight in. `places` in `providers.rs` reads one: fewer than three columns is `#SHAPE!` (`"From needs a place per row: a name, a latitude and a longitude, in that order"`), a latitude or longitude that isn't a number within ±90 or ±180 is `#VALUE!` naming the place by its name cell and the column (`"From: the latitude of Austin (Lon) isn't a number from -90 to 90"`).
- **Road Routes (`RoadRoutesNode`, `roadProvider.ts`, `providers.rs` `places`/`osrm_table`/`road_routes`):** every place in **From** with every place in **To** by road, through the public OSRM server's table service over OpenStreetMap (keyless, CORS-open), each side a place table. The output is the cross join (From's columns first, Join's name rule on clashes) plus **Road Distance** (mi) and **Drive Time** (min), one way, to a tenth, carrying their units. A pair no road joins is `#N/A` `"No road joins Houston and Rig 7"`, and a place more than 5 miles from any road (`ROAD_SNAP_MILES`) is `#N/A` `"Island is 7.5 miles from the nearest road"`, since the server would quietly route from that road instead. **Fair use:** the server takes 100 places a request and asks for one a second, so the card splits the table into From blocks of up to 50 by To blocks filling the rest (`routeBlocks`), asks them in turn 1.1 s apart, showing `"Routing 2 of 3…"`, and refuses past 60 requests (`#DOMAIN!`, about a minute) before asking anything. The reference is the places alone, so other columns changing recompute the join from the cache without a request; until a new reference's routes land, the last whole table stands. **Repeated names:** a name that comes in twice is routed twice, since two places can share a name and dropping one would lose a row nobody asked to lose; the card says so (`repeatedNames`), because a later Join on the name multiplies its rows. Where the coordinates repeat with the name it suggests Distinct on all three columns; where only the name does, both places are real, and it says to match on the coordinates too (author 2026-12-31). Refresh is the card's own (status row) and Auto-refresh, which the Options recommend no oftener than weekly (10080 min). Routes that landed are kept for the places they are of, so an error, a blank or other places upstream and then the same places again asks the server nothing; Refresh does.
- **Geocode:** Geocode calls Open-Meteo's geocoding API for up to 10 English-labeled matches ranked best first. Its **Place** input takes text or a list, and its **Place** output is a place table (`[Place], [Lat], [Lon], [Time zone]`). The service itself reads a qualified name (`Paris, Texas`; `Boise, ID`).
  - **One name** gives the picked match's row, null until a match. A pick stores its `"City, Region, Country"` label rather than an index because refreshes can reorder results, falling back to the top match if a saved label disappears.
  - **A list** gives a row per name in its order, blanks and repeats included, each its top match, plus `[Searched]`, the name as it came in, so the answer joins back to its table. A name with no match is `#N/A` `"No place found for "Bosie""` across its row and is counted under the status; an error in the list stays in its row.
  - **Batching:** the API takes one name a request and 600 requests a minute, so the card asks for each different name once, one every 110 ms (`LOOKUP_GAP_MS`), showing `"Looking up 12 of 50…"`, and refuses past 1,000 different names (`MAX_LOOKUPS`, `#DOMAIN!`) before asking anything. Names already looked up since the last refresh are kept, so a list that gains a place asks for that one alone. Until every name lands the last whole table stands; a request that fails stops the batch, and the names it cut off are `#ERROR!` saying why.
  - **No formula version:** a formula answers in the same pass it runs in and may run once per row, which a paced web request can't do; a formula builds the list instead (`[City] & ", " & [State]`).
  - Each match includes an IANA time zone (`""` when omitted by the API, blank in the table) for Weather and Time Zone Convert.
- **Weather:** Weather reads its **Place**, a place table (the first row is the place; none wired or no rows leaves it idle), and calls Open-Meteo's forecast API to retrieve past daily rows (clamped to 0–92 days), future daily rows (clamped to 1–16 days), and current conditions in one request. WMO codes map to short descriptions, and temperature columns carry the chosen °C or °F unit. Daily rows use the location's local clock (`timezone=auto`), and the Forecast figure marks today using that same clock.

**Tests:**

- `coreProviders.test.ts` freezes well-formed and malformed provider parsing (`fixtures/core/providers.json.gz`), enforced in Rust by `providers.rs` (solenoid-core).
- `fxProvider.test.ts` verifies spot and range URLs, the bundled currency list, and currency-dimension unit tagging beyond the built-in four currencies.
- `geocodeProvider.test.ts` verifies URL construction and label-based match selection (defaulting to the top match when blank or unknown, preserving matches across reorders, and returning null for empty results).
- `holidaysProvider.test.ts` verifies URL construction and the bundled country list.
- `weatherProvider.test.ts` verifies temperature unit parameters and clamped past/future day windows.
