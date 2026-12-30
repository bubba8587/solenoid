---
aliases: ["Workspace tree"]
tags: [spec, documents]
---
<!-- [[C132]] workspaceTree, [[D103]] folderOnDisk -->

# Spec: Workspace tree

Serves [[C132]] workspaceTree and [[D103]] folderOnDisk. This spec defines the workspace tree in the Navigator's Files section, how folders and documents map to disk and browser storage, row actions, and responsive pane layout.

**Status: planned, prototyped in the pane.** The roadmap and open design decisions live in `../../../docs/v2.0/26-navigator-tree.md`, and the page model it reads is specified in `../../../docs/v2.0/20-pages.md`. Items marked *(built)* describe shipped behavior; the remaining items define the target contract. The node outline below the tree is specified in [[outline-panel]].

## The rows

| Kind | Glyph | Children | Opens on a single click |
|---|---|---|---|
| Folder | folder | folders, documents | no: a click folds it |
| Document | file | page folders and pages, or its outline when it has one page | yes |
| Page folder | stacked pages | page folders, pages | no: a click folds it |
| Page | page | the page's outline | yes |

- **Strict containment:** Containers never hold nodes directly, and canvases never hold containers of their own kind. Folders cannot contain pages, page folders cannot contain documents, and only a page (or a single-page document) expands to an outline.
- **Single-page documents:** A single-page document omits a page row and expands directly to its outline. Adding a second page introduces page rows, with the first row representing the existing canvas.
- **Row ordering:** Folders sort before documents, and siblings sort alphabetically using natural numeric comparison and case-insensitive matching (matching the outline's alphabetical sort). Pages preserve their user-defined order because page order belongs to the document rather than the tree.
- **Active selection and auto-reveal:** The open document and open page use the selected-row fill *(built for documents)* (`--accent-soft`, matching the outline's `--sel` style). Whenever the active row changes, all of its ancestor folders expand automatically so the active item is never hidden inside a collapsed folder.
- **Empty folders:** An empty folder displays no fold toggle because it has no children to expand.

Tests: `workspaceRows.test.ts` covers row ordering and folding, empty folders, restricting outline folding to the active document (in the one-tree layout), expanding all ancestors when revealing a document, and preview page rows.

```mermaid
flowchart TD
    ws["workspace root"] --> f1["folder"]
    ws --> d0["document, one page"]
    f1 --> f2["folder"]
    f1 --> d1["document, three pages"]
    d1 --> pf["page folder"]
    d1 --> p1["page"]
    pf --> p2["page"]
    pf --> p3["page"]
    p1 --> o1["outline: groups, nodes"]
    d0 --> o0["outline: groups, nodes"]
```

## Where the tree comes from

| Platform | Root | A folder is | A document is |
|---|---|---|---|
| Desktop | the Documents folder setting (`docsFolder`) | a folder on disk under the root | a graph file under the root |
| Web | the browser library (`documentStore`) | a path on the library entry, `folder: "Finance/2026"` | a library entry |

- **Web folders as paths** *(built; currently used on desktop as well until the disk-backed tree lands)*: A folder exists whenever at least one document's path references it, or when it appears in the library index's `folders` list (preserving empty user-created folders). Renaming a folder rewrites the path prefix of every descendant document in a single library transform; every transform returns new `SolDoc` instances for modified entries ([[per-doc-autosave-persistence#Change detection is object identity]]).
- **Desktop file backing** *(built; `desktopDocs.ts`; excluded on Android, where directory access is granted)*:
  - Every non-example document without an existing file receives one immediately at `<root>/<its folder>/<its name>.json`. The root uses the Documents folder setting (`docsFolder`), defaulting to `Documents/Solenoid` under the home directory (and saving that default into the setting). Name collisions append a numeric suffix (`Untitled 2.json`).
  - New Document, Duplicate, Save on an example, and pre-existing library documents each receive a file and bind it to `filePath`.
  - Autosave writes through to disk: whenever a bound document's `updatedAt` exceeds its `fileSavedAt`, the app debounces and rewrites the file through a temporary file. Manual Save therefore adds only the confirmation notice, and relaunching after an interrupted write catches up automatically.
  - A failed disk write leaves the document marked unsaved and displays one error notice.
  - A file or folder the user picks outside the home folder stays readable and writable after a restart (`tauri-plugin-persisted-scope`, `src-tauri/src/lib.rs`).
- **Renames and moves on disk** *(built)*: `desktopDocs.ts` changes the disk first and the library only once that succeeds; a refusal leaves the row as it was, with a notice saying why.
  - A document's file takes the new name or folder, numbered past a taken name. Images it names (`assetPath`) are copied along and the originals stay, since another document may show them; a different image already at that place stops the move.
  - A folder moves whole (`move_folder`, `src-tauri/src/docs.rs`): inside the Documents folder only, never onto another folder, into itself, or through a hidden name or `..`.
  - A file opened from outside the Documents folder keeps its own name and place; only the row changes.
  - Every write, move and read-back runs through one queue (`withFiles`), so an autosave never recreates a file mid-move.
- **Files no document holds yet** *(built; desktop)*: the tree also lists them ([[workspace-tree#Files no document holds yet]]).
- **Path normalization:** Folder segments are trimmed and empty segments are removed; slashes keyed into a folder name cannot create hidden nested levels. New folder names must be unique among siblings, and renaming onto an existing sibling name appends a numeric suffix. Assigning a folder to a document creates any missing ancestor folders.
- **Moves and removals** *(built)*: Moving a document to its current folder is a no-op, and duplicating a document places the copy in the source document's folder. Renaming or moving a folder carries all descendant subfolders and documents along with it, and a folder can never be moved into itself or its own descendant. Removing a folder deletes all subfolders and documents inside it.

```mermaid
flowchart LR
    pane["a rename or move<br>in the pane"] --> disk["rename or move<br>on disk"]
    disk -->|"succeeds"| bind["update the library<br>entry's file binding"]
    disk -.->|"fails"| keep["the row stays put;<br>an error notice"]
    watch["a file changed<br>outside the app"] --> clean{"open copy<br>has edits?"}
    clean -->|"no"| reload["take it as one undo step,<br>with a notice"]
    clean -->|"yes"| ask["Use the File, Keep Both,<br>or Keep Mine"]
```

Tests: `documentFolders.test.ts` covers path normalization, `addFolder`, `moveDocument`, `renameFolder`, `moveFolder`, `removeFolder`, and library validation preserving folders. `desktopDocs.test.ts` verifies that kept documents create `<root>/<folder>/<name>.json` (creating folders, numbering collisions, persisting the default root), that edits write through once while up-to-date documents are skipped, that failed writes leave entries unbound and release the filename, that examples stay unbacked, that `fileStem` produces cross-platform safe names, and the renames, moves and refusals above. `docs.rs` tests `move_folder`'s guards.

## Files no document holds yet

*(built; desktop; `diskFiles.ts`)* A graph file under the Documents folder that no document in the library holds, such as one an AI app saved or one copied in by hand, has a dimmed row in its folder. A click opens it, which gives it its document; until then its menu offers Open, Show in Folder and Copy Path, and it can't be renamed, moved or removed.

- The app looks every four seconds while its window shows, six folders deep, and reads each version of a file once to tell a graph from other JSON.
- A file whose document was removed from Solenoid stays out of the tree until it is opened again, so removing a row removes it.

## A file changed outside the app

*(built; desktop; `desktopDocs.ts`)* The file is the user's to change with anything. Solenoid never writes over a change it hasn't read.

- **Telling a change:** each document keeps a stamp of its file as this app last wrote or read it (`fileStamp`: its time, a hash of its text, a fingerprint of the graph). A different time makes the app read the file; the same text only updates the stamp, so a sync tool touching a file is no change.
- **When it looks:** before every write, autosave and Ctrl+S alike; every 750 ms at the open document's file while the window shows; and at every document's file at startup and when the window gets the focus back.
- **No edits here:** the document takes the file's version. When the document is open, the canvas takes it as one undo step ([[canvas-interactions#Undo history]]), with a notice that says undo takes it back.
- **Edits on both sides** are merged ([[workspace-tree#Changes on both sides]]). When they can't be, a dialog asks for Use the File, Keep Both (the edits here become a second document, "Budget (my edits)") or Keep Mine. Escape and a press outside keep both, so no way of closing it loses anything. Nothing is written to that file until it is answered; other documents save on.
- **A file that isn't a graph now:** left alone, since a program may be halfway through writing it. If the next look finds the same text, one notice says nothing is being saved there and offers Overwrite.
- **A deleted file** is written again at the next edit.
- **Trust:** what the change can reach asks again before it uses the network or runs a script ([[workspace-tree#Trust after a change]]).
- **A library from before stamps** takes a file as changed only when it is over a minute newer than the last save and differs.

Tests: `desktopDocs.test.ts` covers a clean reload (open and not), each answer, Escape, a touched file and a half-written one.

### Changes on both sides

`mergeGraphs` (`graphMerge.ts`) takes the graph both sides started from, the person's and the other's, and makes one graph with every change of both. The app starts from what it last wrote to or read from the file (kept for the session, so a file changed while the app was closed asks when the document has unsaved edits too); the MCP server starts from what the model last read ([[mcp-server#Editing a saved graph]]).

- **Setting by setting.** Two changes to one card both stand when they set different things: a title here, a typed value there. A change of what a card does (its type or operation) moves its other settings with it, so only a title can change beside one.
- **Cables, group members, pins, comments, standoffs and Frame formats** merge entry by entry.
- **Where a card sits** is the person's, when both moved it. Measured sizes count as no change.
- **What can't both stand:** one setting set to two things, one input fed two ways, a card one side removed and the other changed or cabled to, and a cable into an input the other side's change took away. Those cards are kept as the person has them, with the cables into them and the cards those come from, so none is left answering from an empty input. In the AI app's folder that settles it, with a notice; anywhere else the other side may be the person too, on another machine, so the dialog asks.
- The canvas takes the merged graph as one undo step, and the file is written again with it.

A change that comes in lights up the cards it touched, and its notice names them and offers to show them (`outsideChange.ts`). A field being typed in keeps its text and focus unless its own card changed.

### Trust after a change

A document keeps the network and script permission its user gave it through a change from outside, and the file's own word on trust is never taken (`withTrustOf`, `outsideTrust.ts`; [[B18]] safeToShare). Every card the change can reach asks again: the cards it added or changed, everything down their cables, the card a changed Format Controller is docked to, every text that names other cards inline (no cable shows what those read), and every card inside a composite among them. A URL or a script's input changed upstream therefore can't use a permission given for the old one. The rule marks every such card, whatever its type, so a new kind of card that fetches is covered without being listed. The marks are set before the change is applied, and undo takes them back with it. Where a render asks for no card in particular, one card that waits answers for all.

### New graphs in the AI app's folder

A graph the AI app saves is offered in a notice with an Open button, those saved while Solenoid was closed at the next start (`agentFolder.ts`).

## Files opened from the system

*(built; desktop)* A file opened with Solenoid from the file manager, or named on its command line, opens in the app (`docs.rs` `receive`, `startOpenedFiles` in `fileSession.ts`).

- **A `.json`** opens as Open… does: a document the library already holds comes to the front, a new one is bound to its file, and one that isn't a Solenoid graph is refused with a notice.
- **A table** (`.xlsx`, `.xlsm`, `.csv`, `.parquet`) opens as a new document holding one Local File card on that file (`openData.ts`), so it stays linked and is never copied ([[live-connections#A file outside the data folder]]).
- **One window:** a second launch hands its file to the running app and stops (`tauri-plugin-single-instance`), which also keeps two copies of the app from writing over each other's library.
- **Windows' Open with menu:** the app ships with no installer, so it registers itself at each start (`open_with.rs`), for this user only. It adds Solenoid as a choice (`OpenWithProgids`) and never becomes the default: a `.json` is far more often something else.

Tests: `openData.test.ts`; `docs.rs` tests which arguments count as files. The registry entries were read back under Wine.

## Acting on rows

- **Opening** *(built for documents)*: Opening a document calls `documentStore.open(id)`, preserving outgoing capture and the rebuild guard ([[per-doc-autosave-persistence#Swapping documents]]). Switching pages is a view change within the open document (bundle 20) and never triggers a graph rebuild.
- **Renaming** *(built for documents)*: Users can trigger inline rename with F2, by double-clicking the name, or from the row menu. Double-clicking an inactive document opens it on the first click so the rename applies to the active document. Inline rename commits on Enter or click-away and cancels on Escape ([[B19]] spreadsheetHabits); empty names are ignored, and duplicate names within the same folder receive the library's ` 2`, ` 3` suffix.
- **Row menu:** The row context menu opens from a ⋯ button (shown on mouse hover and always visible on touch), a right-click, or a 500 ms long-press (canceled by pointer movement beyond 8px, suppressing both the trailing click-to-open and the browser context menu while active). A document has Open, Rename, Duplicate, Move to… and Remove or Delete, and on desktop Show in Folder and Copy Path; a folder has New Document, New Folder, Rename and Remove or Delete, and on desktop Show in Folder *(built)*.
- **Remove, or Delete** *(built; `removeDocuments.ts`)*: On desktop every document is a file and leaving the library never touches it, so the action reads Remove from Solenoid and its dialog says where the file stays; edits the file doesn't have yet are written first, and if they can't be, the app asks again. In the browser the library is the only copy, so the action reads Delete and its dialog says it can't be undone. Either prompts for confirmation. Deleting a non-empty folder prompts with its document count, whereas an empty folder deletes immediately without prompting. Deleting the last remaining document creates a fresh blank document, matching `documentStore.remove`.
- **The + menu** *(built except New Page)*: Located in the pane header, this menu offers New Document, New Folder, New Page, and New from Example… (grouped by category). New rows are created inside the most recently selected folder in the tree (defaulting to the open document's folder), and newly created documents or folders open immediately in inline rename mode.
- **Drag and drop** *(built for mouse; touch uses Move to…)*: Dragging moves documents and folders between folders, with the empty area below the list acting as the workspace root; folders cannot be dropped into themselves or their own descendants. Dragging also moves pages between page folders, and dropping outline rows onto a page row moves those nodes to that page. Dropping onto another document is rejected because cross-document wiring is not supported ([[C132]] workspaceTree).

## The pane

- **Two-section desktop layout** *(built)*: The Navigator stacks Files above Outline, each with a foldable header chevron. Placing the panel's close button inside the Files header eliminates a separate title row on desktop. Both sections can remain open simultaneously, separated by a drag handle that sets the maximum height Files may occupy (persisted per device, while short lists shrink to fit their content). The Outline header displays the active location as Document › Page *(built: the document name)*; clicking it expands Files, scrolls to the active row, and focuses it *(built)*.
- **Resizable width** *(built)*: On desktop, dragging the Navigator's right edge resizes it between 200px and 480px (persisted per device), publishing the current width via `--nav-w` on `body` so offset toolbars (docked Conduit toolbar, Cable inspector) adjust automatically. On phones, the width is fixed to `min(248px, 84vw)`.
- **Row status indicators** *(built: unsaved)*: A file-backed document with edits newer than its last disk write shows an unsaved dot beside its name. External-change indicators (from the file watcher) and per-document Problems counts will share this slot once built.
- **Search shortcuts** *(built)*: Pressing Ctrl+F on desktop or tapping Search in the Bottom bar on phones expands the Outline section if collapsed and focuses its search field.
- **Phone accordion layout** *(built)*: On phones, Files and Outline behave as a mutually exclusive accordion so the viewport never shows two stacked scroll regions. The header becomes a segmented pill switching between Files and Outline with item counts, hiding individual section headers and the Navigator title; the + and collapse-all controls appear beside the active section in the header. Opening the Navigator from the Bottom bar's Search button opens directly to Outline with its search field focused.
- **One-tree preview layout:** Layout A nests the active page's outline directly under its row in Files and removes the separate Outline section. It remains preview-only behind the layout toggle until a final layout is chosen.
- **Search scope** *(built: current document and all documents)*: A globe toggle inside the search field switches search scope. When off, search filters only the active document's outline. When on, results add an Other documents section listing matching documents (by name or folder) followed by up to 60 matching cards from other documents (by title or catalog type, excluding Format Controllers), each showing its document location. Because `documentStore` holds every document's latest captured graph, cross-document search reads those snapshots without loading other graphs. Selecting a card hit opens its document and selects and centers the card by its saved name (falling back to title and type because reloads assign fresh ids). Once pages land, a third scope—This page—will narrow outline search to the active page.
- **Keyboard navigation** *(built)*: The Files tree uses ARIA `tree` and `treeitem` roles with roving tabindex (one row in the tab order). Up/Down move between rows, Home/End jump to the first/last row, Right expands a folder or moves into its first child, Left collapses a folder or moves to its parent, Enter/Space open the row, F2 starts rename, Delete/Backspace delete (with the same confirmation prompts as the menu), and keyed letters jump to the next matching row. All handled keys stop propagation so canvas Delete and arrow shortcuts never act on selected cards simultaneously. Ending a rename via Enter, Escape, or click-away returns focus to the row.
- **Documents menu** *(built)*: Opened from the document name in the File / menu bar, the Documents menu lists the five most recently opened existing documents on this device (`recentDocsStore` under `solenoid.recentDocs`, storing up to 12 ids with the active document always included), followed by New Blank Document and New from example. Each inactive entry has an × button that removes it from recents without deleting it from the library (the active document omits × because it would immediately reappear); All Documents… opens the Navigator to Files with the active document focused. Document deletion lives exclusively in the Files tree.
- **Persisted UI state** *(built)*: Expanded folder paths, section split height, and Navigator width persist per device in `localStorage`. Expansion state is keyed by row path so renaming a folder preserves open state for itself and its subfolders without affecting other folders.

Tests:

- `workspaceRows.test.ts` ("tree keys", "expansion keys"): verifies Right, Left, Up, Down, and typeahead letter navigation, plus preserved expansion state across folder renames.
- `workspaceSearch.test.ts`: verifies document-first ordering (by name or folder), cross-document card hits (matching untitled cards by catalog name and preserving saved names for jumping), exclusion of Format Controllers, empty-query handling, and the 60-card cap.
- `recentDocs.test.ts`: verifies moving newly opened documents to the front without duplicates, the 12-entry storage limit, filtering out deleted ids, and the displayed cap.

```mermaid
flowchart TD
    open["the pane opens"] --> mob{"a phone?"}
    mob -->|"no"| both["Files and Outline,<br>both foldable, split by a handle"]
    mob -->|"yes"| one["one section open;<br>opening one folds the other"]
    search["bottom bar Search"] --> outl["the Outline section,<br>its field focused"]
```

## The preview

- Appending `?navpreview=1` to the app URL populates the Files section with a sample workspace (folders, a three-page document, and a page folder) and enables the layout toggle so the tree design can be evaluated before the folder and page models are complete *(built)*.
- Sample preview rows only fold and unfold, while the real library continues to appear beneath them. The preview mode will be removed once both models ship.
