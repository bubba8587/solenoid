---
aliases: ["Per-doc autosave persistence"]
tags: [spec, documents]
---
<!-- [[save-format#A save loses nothing quietly]]; covers: tests/graph/autosaveReuse.test.ts -->

# Spec: Per-doc autosave persistence

Serves [[save-format#A save loses nothing quietly]]. This spec defines how autosave stores the document library in `localStorage`, rotates write slots, captures drafts, reuses history snapshots, and recovers on startup.

- **Files:** `documentStore.ts` owns storage and the public store, `documentStoreCore.ts` owns pure library transforms, and `persistenceCore.ts` owns slot selection and validation.

## Storage layout

Each document is stored in its own pair of rotating `localStorage` slots, and one compact index pair lists library metadata without graphs:

| Key | Holds |
|---|---|
| `solenoid.docs.index.a` / `.b` | `{ seq, currentId, docs: [{ id, name, updatedAt, filePath?, folder? }], folders? }`, metadata only, no graphs |
| `solenoid.docs.doc.<id>.a` / `.b` | `{ seq, doc }`, one full document (`id`, `name`, `graph`, `updatedAt`, `filePath?`, `fileSavedAt?`, `fileStamp?`, `folder?`) |

- `folder` records each document's folder path, and `folders` lists user-created folders so empty folders persist across reloads ([[workspace-tree#Where the tree comes from]]).
- `seq` is always serialized as the first key of every slot payload ([[#Two slots per pair]]).

Tests: `documentStorePersist.test.ts` ("per-doc autosave keys") exercises the real store against an in-memory `localStorage` without an editor, verifying one index pair and one slot pair per document and confirming that a rename rewrites only that document and the index.

## Two slots per pair

Each key pair rotates between slots `a` and `b` so a crash mid-write never corrupts the only valid copy ([[save-format#A save loses nothing quietly]]).

- **Required invariants (MUST):** Every pair writes to the older slot and reads from the newer slot; `seq` comes from a strictly increasing in-session counter rather than raw wall-clock timestamps; and `seq` is always the first JSON key in every slot payload.
- **Write slot (`chooseWriteSlot`):** Writes target an empty slot first (`a` before `b`), or otherwise the slot with the lower `seq` (breaking ties in favor of `a`).
- **Read slot (`chooseReadSlot`):** Reads choose the slot with the higher `seq` (breaking ties in favor of `a`). If that slot is missing, unparsable, or fails validation, the reader falls back to the other slot.
- **Monotonic sequence counter:** `seq` initializes from `Date.now()` when the module loads and increments by 1 on every write. Using raw `Date.now()` directly would allow two writes within the same millisecond to share a sequence number, making the newer slot ambiguous and risking stale reads.
- **Prefix inspection and caching:** The store reads a slot's `seq` with the prefix regex `^\{"seq":(\d+)` so selecting a write slot avoids parsing large graphs. A payload whose first key is not `seq` is treated as having no sequence number (an empty slot), allowing the older write to win. Each slot's last known `seq` is cached in memory (`slotSeqs`) so saves do not read slots back; a cross-tab `storage` event clears that key's cached entry.

```mermaid
flowchart LR
    subgraph pair["one key pair"]
        a["slot a: seq 41"]
        b["slot b: seq 42"]
    end
    w["a write, seq 43"] -->|"goes to the older slot"| a
    r["a read"] -->|"takes the newer slot;<br>falls back to the other<br>if it is bad"| b
```

Tests:

- `documentStorePersist.test.ts`: verifies that every written slot payload begins with `{"seq":N` and that successive writes to a pair receive strictly increasing `seq` values.
- `persistenceCore.test.ts`: verifies slot selection and save validation.

## What a persist writes

`persist()` runs after every library change (live graph capture, rename, creation, duplication, deletion, switch, or file save):

1. It always writes the index pair, which is tiny and rebuilt from in-memory metadata.
2. It writes each document whose `SolDoc` object reference differs from the last persisted reference in `_lastPersisted`, recording the new reference on success.
3. It removes the slot pair for every id present in `_lastPersisted` that no longer exists in the library (`removeDocSlots`), reclaiming storage quota from deleted documents.

```mermaid
flowchart LR
    p["persist()"] --> idx["write the index<br>(always, it is tiny)"]
    p --> docs["write each document whose<br>object isn't the last one written"]
    p --> gone["remove the slots of<br>deleted documents"]
    docs -.->|"a write refused"| note["one sticky notice:<br>save to a file"]
```

- When any write fails (because storage is full or disabled), the store displays one sticky error notice: "Couldn't autosave: local storage may be full or disabled. Save your graph to a file (Ctrl+S) to be safe." The notice remains visible until a subsequent persist succeeds completely.

Tests: `documentStorePersist.test.ts` verifies that deleting a document removes its `localStorage` keys.

## Swapping documents

- **Required invariants (MUST):** Every `documentStore` verb that replaces the active document calls `captureCurrent()` before switching and returns early when `isGraphRebuilding()` is true.
- If `captureCurrent()` fails to serialize, it returns `false`, displays one sticky error notice, and the swap verb remains on the current document so unsaved canvas edits are not lost. Skipping the capture would discard edits made within the autosave debounce window, and skipping the rebuild guard would allow a swap to race an in-flight load and serialize a half-built graph into the outgoing document ([[save-format#A save loses nothing quietly]]).
- **Sanctioned exceptions:**
  - `restore` runs at startup before any live graph exists.
  - `remove` skips capture because the active document is being deleted and capturing would resurrect edits from a deleted document; `removeFolder` skips capture for the same reason when removing every document in a folder.
  - `takeEdit` has no capture of its own: the same document stays open and takes an edit worked out from its own capture, and its caller starts over when the canvas differs. It still turns away during a rebuild.
  - `reloadCurrent` relies on the rebuild guard inside `captureCurrent` and gates itself on the load reveal lock.

Tests:

- `sourceInvariants.test.ts`: verifies that every `documentStore` method that loads a graph references both `captureCurrent` and `isGraphRebuilding` unless listed as a sanctioned exception with a reason, and that every sanctioned entry still corresponds to a loading method.
- `documentStorePersist.test.ts`: verifies that a throwing capture returns `false`, displays one notice, and prevents swap verbs from leaving the document, and that a file rejected by the version gate creates no library entry and keeps the previous document active.

## Examples

A seed opened from the seed menus, an example URL (`?seed=`), a card's Reference page, or first run loads as an **example**: a document tagged with `seed: { id, fingerprint }`. Examples are live and autosaved like normal documents so reloads preserve them, but they are excluded from the Files tree and Navigator search (`list`, `searchable`). Using New from template inside the Files tree creates a regular document immediately (`asDocument`) because the user explicitly created it inside a folder.

- **Detecting edits:** An example counts as changed when its current `graphFingerprint` differs from the fingerprint recorded once the load settled. `graphFingerprint` strips the save timestamp and each card's auto-measured `width` and `height` (which cards update after render), while retaining user-dragged `size`. Timestamps alone cannot detect edits because several seeds re-measure cards during load.
- **Leaving an example:** Every verb that switches to another document (open, new, new from template, import) calls `leaveExample` first. An unmodified example is silently discarded after the switch. A modified example opens the Discard changes dialog with three actions: Keep (converts the example into a regular document), Discard (drops it), and Cancel (aborts the switch and stays on the example). Duplicate and Save As keep the newly created copy and drop the original example; a file save keeps the example as a document.
- **Saving an example:** Pressing Save (Ctrl+S) on an example prompts "Save to your documents?". Confirming converts it into a regular document in the Files tree with its name focused for editing ([[save-format#Where documents are stored]]). There is no separate Keep button; Save is the keeping action.
- **Startup restore:** `restore()` retains a non-current example only if it was modified (promoting it to a regular document) and discards unmodified non-current examples. The currently open example remains an example across reload.

Tests: `documentExamples.test.ts` covers exclusion from the Files tree, leaving unmodified examples without prompting, Keep/Discard/Cancel flows, keeping via file save, New from template in the tree, Save prompting on examples (and remaining silent on regular documents), and `graphFingerprint` sensitivity.

## Open drafts

- Because text fields keep their edit drafts local until blur ([[B19]] spreadsheetHabits), a graph capture could otherwise miss in-progress keystrokes.
- Every draft-holding input registers with `draftFlush.ts` via `usePendingDraft` whenever its local draft differs from the node state. This covers all `useDraftCommit` fields, Format Controller custom patterns, Note bodies, the Report overlay source editor, and Record layout fields.
- Calling `flushDrafts()` commits every registered draft as if the field had blurred.
- `captureCurrent()` flushes drafts before serializing so every swap verb (open, new, duplicate, import, reload) preserves pending input in the outgoing document. File saves flush before serializing as well.
- Both `pagehide` and the desktop window close event (`onCloseRequested`) flush drafts and capture whenever an open draft or pending autosave exists, because closing a Tauri window can tear down the webview without firing `pagehide`. The close handler catches all errors so a failure never blocks window closure, and the `core:window:allow-destroy` permission allows programmatic window destruction to complete.
- The idle autosave timer is the sole capture path that passes `keepDrafts`, avoiding premature reconciliation of half-keyed Note frontmatter or Report templates (which could prune cables while the user is still typing).

Tests: `draftFlush.test.ts` verifies that each registered draft commits once without a failing callback blocking others, that unregistered drafts do not flush, that all call sites behave as specified (switch, file save, page close, desktop window close, and idle autosave preserving drafts), and that the desktop window still closes afterward.

## One capture per edit

- A single canvas edit triggers two scheduled serializations: undo history captures at 400 ms after the last edit (`flowHistory`), and idle autosave captures at 700 ms.
- When undo history serializes the graph, it offers that snapshot to autosave via `offerCapture`.
- Idle autosave writes the offered snapshot directly instead of serializing again if all three conditions hold: no new `scheduleAutosave` call arrived after the snapshot was taken, no save or document switch serialized the canvas afresh (`documentStore.freshCaptures`), and the same document is still active.
- Every mutation affecting saved state calls `scheduleAutosave`: card and cable edits via canvas hooks, programmatic card moves via `afterProgrammaticMove`, and side-store changes (document meta, both palettes, active packs, comments, pins) via autosave subscriptions, while standoff and frame-format edits schedule autosave at their call sites. Each schedule increments the edit counter (including document loads), ensuring any intervening edit—even a store-only edit—forces autosave to serialize anew.
- Both undo history and idle autosave leave open drafts uncommitted, so their snapshots represent the exact same canvas state.
- An offered capture is consumed at most once, and only idle autosave reuses it. Swap verbs, file saves, and app close always flush drafts and serialize fresh.

Tests: `autosaveReuse.test.ts` verifies that a snapshot taken after the latest edit is reused, that an intervening edit, document switch, or fresh save invalidates reuse, that comment and pin edits trigger `scheduleAutosave`, and that no snapshot is reused twice.

## Change detection is object identity

- `persist()` detects modified documents by object reference equality: `_lastPersisted.get(id) === doc` skips writing that document's slots.
- **Required invariant (MUST):** Every transform in `documentStoreCore` returns a new `SolDoc` object (`{ ...d, … }`) for each document it modifies and never mutates an existing document in place. In-place mutation would update the UI while leaving the object reference unchanged, causing `persist()` to skip the write and lose the change on reload ([[save-format#A save loses nothing quietly]]). Mutating a newly created document before its first persist (as `importAsDocument` does) is safe; any transform modifying a persisted document must copy it first.
- When a captured graph equals the stored graph, `updateCurrentGraph` leaves the library untouched so `updatedAt` does not advance and nothing is rewritten. Equality compares JSON-serialized structure while ignoring key order, properties with `undefined` values, and the file's `savedAt` timestamp.
- `updatedAt` is the autosave clock read by the Save Times card, tracking the last substantive edit:
  - Importing a file seeds both `updatedAt` and `fileSavedAt` from the file's `savedAt` timestamp until the document is edited; an imported file with no `savedAt` leaves `fileSavedAt` blank.
  - Loading a document adopts the normalized post-load graph via `adoptLoadedGraph` without advancing `updatedAt`, so load-time normalization does not count as an edit.
  - Swap verbs and file saves capture pending changes without advancing `updatedAt` when the graph is unchanged.
  - Writing a file updates `fileSavedAt` only on that specific document and persists it in its slot. Duplicating a document clears both `filePath` and `fileSavedAt` because the copy has never been written to disk.

Tests:

- `documentStoreCore.test.ts`: verifies each transform and runs every exported transform against a deep-frozen library so any in-place mutation throws immediately without maintaining a manual list.
- `documentStorePersist.test.ts` ("the save clock"): verifies that file timestamps apply only to the target document, that imports seed both clocks, that unchanged captures preserve the timestamp, and that real edits advance it.

## Settling after a load

A load is not an edit. Its cards measure themselves and a Tidy may nudge them, and those changes reach autosave as any other, seconds after the load. Until the user acts (a press, a key, a paste, a drop: `userInput.ts`), a capture adopts the graph without moving `updatedAt` (`adoptLoadedGraph`). So opening a document never rewrites its file, an example opened and left asks nothing, and a file changed outside the app isn't met by edits nobody made ([[workspace-tree#A file changed outside the app]]).

## Restore

`restore()` runs on application startup:

1. It reads the newest valid index slot; an index missing a `docs` array is rejected as invalid.
2. For each index entry, it reads that document's newest valid slot. Missing or corrupt documents are skipped so the rest of the library still recovers.
3. If no valid documents remain, `restore()` reports an empty library and the caller creates an initial document.
4. It selects the index's `currentId` if that document loaded successfully, or falls back to the first loaded document.
5. It seeds `_lastPersisted` with the loaded `SolDoc` instances, calls `persist()` once to synchronize the active write slots, and displays the current document.

```mermaid
flowchart TD
    start["startup"] --> idx["read the newest valid index"]
    idx --> each["read each document's<br>newest valid slot;<br>skip a missing or corrupt one"]
    each --> any{"any documents?"}
    any -->|no| first["create a first document"]
    any -->|yes| cur["show the index's current one,<br>else the first"]
    cur --> settle["persist once into<br>the current write slots"]
```

- Because the index holds metadata only, each document's own slot is authoritative whenever the two disagree—with one exception: folder paths. Renaming or moving a folder rewrites every document under it while updating all of them atomically in the index. Reading folder paths from the index ensures that a folder move interrupted mid-write (such as by a full storage quota) recovers consistently on one side rather than split across old and new paths ([[workspace-tree#Where the tree comes from]]).

Tests: `documentStorePersist.test.ts` verifies index and slot restoration, survival of folders (including empty folders), consistent recovery of interrupted folder moves from the index, cleanup of legacy whole-library keys, and skipping of corrupt slots.

## Dev mirror

- On the development server only, each captured autosave is posted to `/__dev-graph`, where `devGraphMirror` in `vite.config.ts` writes it to `.dev/current-graph.json`.
- Headless browsers (`navigator.webdriver`) never post to this endpoint so automated probes loading seeds cannot overwrite the developer's live graph. Tests and production builds never post either.
