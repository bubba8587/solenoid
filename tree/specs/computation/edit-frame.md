---
aliases: ["Edit Frame"]
tags: [spec, computation]
---
<!-- [[C58]] tableInputRawText, [[B18]] safeToShare -->

# Spec: Edit Frame

Serves [[A1]] visualGraphCalculator. This spec defines the Edit Frame node, which applies manual per-cell overrides to an upstream Frame without modifying the upstream node.

When a person opens the output Frame in the Table popup and edits a value or checks a box, the **Edit Frame** node records each change as an explicit cell edit kept visible on the card. A common workflow checks off vault tasks and writes them back: Vault Folder (with Tasks enabled) feeds Unnest of `note-tasks`, into Edit Frame keyed by `path, task`, and into Write to Obsidian in Tasks mode (which writes only when armed and Run is pressed, [[B18]] safeToShare; [[reports-and-notes#Write to Obsidian]]). Edit Frame itself modifies only its output Frame object, so downstream counts and charts reflect edits immediately before anything is written to disk.

- **Files:** `EditFrameNode` lives in `nodes/frame.ts`, its Rust body lives in `nodes/edit_frame.rs`, its card `EditFrameComponent` lives in `FrameNodes.tsx`, and its popup controller lives in `editFramePopup.ts`.

```mermaid
flowchart LR
    up["the table above:<br>Unnest of note-tasks"] --> ef["Edit Frame<br>Key: path, task"]
    pop["the popup:<br>type a value, tick a box"] -->|"each changed cell"| ef
    ef -->|Frame| w["Write to Obsidian, Tasks<br>armed Run"]
    ef -->|Frame| cnt["a count, a chart"]
    ef -->|Edits| log["column, row, previous,<br>new, status"]
```

## The card

- **Inputs:** The Edit Frame node takes `frame` (the input Frame object) and `key` (comma-separated, trimmed column names identifying each row). Key column names match exactly first, falling back to case-insensitive and edge-trimmed matching. When `key` is empty, its Behavior placeholder shows `[row number]` and each row is keyed by its 1-based row number. A key naming a column absent from the Frame returns `#REF!` ("No column "x" for the key"), and a non-text `key` returns `#TYPE!`.
- **Outputs:** The node outputs `frame` (the Frame object with edits applied) and `edits` (a Frame listing all unsettled edits).
- **Persistence:** Edits persist in `cellEdits` as a list of `{ row, column, value }` entries holding the row key, column name, and raw typed text preserved verbatim ([[C58]] tableInputRawText). The key string persists in `stringLiterals.key`.
- **Card layout:** From top to bottom, the card renders an Edit Cells button (`CardOpenButton`, matching Frame Input's Edit Frame and Table Input's Edit Table; inactive when no Frame is wired), the input sockets, the edit list with the Edits output socket centered beside it, and the Frame output row. The card uses the 340 px width (`nodeXWide`) so each edit's row key and value fit on one line.

## A row's key

The Edit Frame node builds each row's key by joining its key cells' displayed text with ` · ` via `cell_text`: text verbatim, logicals as TRUE or FALSE, numbers in shortest exact digits, dates formatted with their column's pattern, and blanks as empty text. For example, keying by `path, task` yields keys such as `Projects/Alpha.md · Call Bob`.

Matching rows by displayed key allows edits to follow their target rows across upstream sorts, inserted rows, or text edits earlier in a note (whereas keying by `line` alone would shift whenever lines above change).

## Applying an edit

The Edit Frame node applies each saved edit in saved order:

1. **Locate the column:** The node matches the edit's column using the same matching rules as key columns. If no column matches, the edit becomes `stale`.
2. **Locate the row:** The node searches for the single row whose key equals the edit's `row`. Zero matches mark the edit `stale`; two or more matches mark it `ambiguous` and modify none of the matching rows.
3. **Parse the value:** The node parses the typed text into the column's type using Frame Input's cell parser (`frame_cell_of`, [[C58]] tableInputRawText): numbers for Number columns, dates for Date columns, `TRUE` or `FALSE` for Logical columns, verbatim text for Text columns, and blank for empty text. Text that a Number, Date, or Logical column cannot parse becomes NaN rather than throwing (allowing an upstream type change to convert the column to text). Columns storing typed text (`raw`) also receive the typed string.
4. **Compare and apply:** If the parsed value already equals the existing upstream cell, the edit becomes `settled` and drops (below). Otherwise, the edit becomes `applied` and updates the cell.

Stale and ambiguous edits remain stored on the node, appear struck through with their status in error ink in the edit list, and stay in the `edits` output Frame. They are never dropped silently because the upstream Frame may recover (such as when a vault finishes loading or a filter widens), leaving removal to the user.

## Settled edits drop

An edit whose target cell already holds its edited value has nothing left to override (for example, a task checked manually, written to the vault, and read back checked, or a cell reverted to its upstream value).

- The Rust body lists settled edits in the `settled` field, joining each `column` and `row` with U+001F.
- Inside `coreWatched` ([[node-bodies]]), the Edit Frame node removes those entries from `cellEdits` and marks itself edited so the next save excludes them.
- Settled edits match by column and row key rather than list index so concurrently added edits are never removed by mistake, and settled edits are omitted from the `edits` Frame.

## The Edits table

The `edits` output emits a Frame with one row per unsettled edit in saved order, with every column typed as Text:

| Column | What |
|---|---|
| `column` | the edit's column |
| `row` | its row's key |
| `previous` | the cell as the upstream Frame gave it, as shown (blank for a stale or ambiguous edit) |
| `new` | the cell as the edit makes it, as shown (the typed text for a stale or ambiguous edit) |
| `status` | `applied`, `stale` or `ambiguous` |

## The edit list

- **Layout:** The card displays edits in the same style as a Pipeline step list ([[composite-nodes#Manual refresh and Pipeline]]): numbered rows inside a Recess that scrolls past roughly seven entries (216 px, `nowheel`).
- **Row content:** Each row shows its number, row key, and either `column = value` (`blank` for an empty value) or the `stale`/`ambiguous` status with a tooltip explaining why it changes nothing, alongside a remove button that deletes that edit.
- **Display cap:** The card renders at most the first 20 edits (`EDIT_LIST_CAP`) and shows a remainder count below (`+57 more…`), while persisting all edits and emitting every edit in the `edits` Frame. When empty, the list displays `no edits`.

## The popup

- **Editing:** Clicking Edit Cells opens the Edit Frame node's edited output Frame in the Table popup (`openEditFramePopup`), where every cell is editable, Logical cells render as checkboxes, and Date cells provide a calendar picker ([[table-popup]]).
- **Fixed structure:** Columns and rows are locked (`fixedCols`, `fixedRows`) so columns or rows cannot be added, removed, or renamed, and the CSV view is read-only.
- **Saving diffs:** The grid initializes with each cell's formatted text as shown in the edit list (dates as `DD-MMM-YYYY`). Saving compares each cell against its initial text and records edits for every changed cell using the Rust body's last `rowKeys` and column names (`changedCells`, `setCellEdits`). Editing the same cell again replaces its existing edit, and reverting a cell to the upstream value settles and drops the edit.

## Tests

`tests/graph/nodes/editFrame.test.ts`: verifies unchanged output with no edits, row lookup by key and column-typed cell parsing, edits tracking rows across reorders, stale and ambiguous edits staying listed without mutating data, settled edits dropping while remaining edits stay, `#REF!` on missing key columns, unwired input behavior, typed dates parsed as days, `cellEdits` serialization through `extractInit`, overwriting an existing edit on the same cell, and popup saves recording only changed cells.
