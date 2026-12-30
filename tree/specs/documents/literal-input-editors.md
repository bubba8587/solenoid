---
aliases: ["Literal input editors"]
tags: [spec, documents]
---
<!-- [[C28]] literalsIffEditable, [[C58]] tableInputRawText -->

# Spec: Literal input editors

Serves [[C28]] literalsIffEditable and [[C58]] tableInputRawText. This spec defines how rank-2+ literal input nodes edit their source data through popups, how Frame popup column headers behave, and why List Input edits inline instead.

## The popup is the editor for rank-2+ literal sources

Three literal source nodes edit their data through the table and Cube popups:

- **Table Input:** The Table Input node edits raw table cells in the table popup via `onSaveRaw`.
- **Frame Input:** The Frame Input node edits its literal-source grid in the table popup via `onSaveSource` and `onCommitSource`.
- **Cube Input:** The Cube Input node opens the Cube popup in edit mode. Clicking a nested cell drills into an editable list, table, Frame, or Cube level along the breadcrumb within the same window (never opening a nested popup), with each level bound to a records path.

- **Popup entry points:** Table Input and Frame Input open their popup from two places: the value chip at the bottom of the value box, and the Edit Table or Edit Frame button at the top of the card (`CardOpenButton`, DESIGN.md § Buttons). Both entry points call the same opener (`openArrayPopup` with the card's `popupOverrides`, and `openFrameChipPopup` in `FrameChip.tsx`) so their behavior stays identical. Cube Input opens exclusively from its value chip.
- **Raw text as source of truth:** Each node stores its source of truth as raw text (`tableText`, `frameText`, `cubeText`), following [[C58]] tableInputRawText. Saving in the popup rewrites that raw text and triggers recomputation; the editor never writes a derived value back onto the node.

**Reopen if:** a literal source node adds a bespoke editor widget instead of binding the popup, or an editor writes a derived value back to the node.

Tests: `literalEditors.test.ts` covers Cube Input source text (plain records, then `{ columns, rows }` once a column is typed or computed, plus nested table types under their records path), records-path reads and copy-on-write updates during drill-in, switching a cell between a scalar value, list, table, Frame, and Cube, and Cube Input's typed and formula columns.

## The frame popup's column header is one row

On an editable Frame, each column header arranges its controls in one row: type button → name → paintbrush → sort. On a read-only Frame, the order is name → paintbrush → sort. The paintbrush omits a dropdown chevron to save horizontal width on every column.

- **Two-line header wrapping:** Long column names wrap across up to two lines at word boundaries (never mid-word) instead of widening the column. Read-only names wrap at 14em and clip beyond two lines. Editable names use a textarea (`HeaderNameField`) that expands up to two lines, collapses to a single horizontally scrollable line while focused, commits on Enter by blurring, and converts pasted line breaks into spaces.
- **Dedicated sort button:** Across both table and Cube popups, sorting triggers exclusively from the sort button. Every sortable column renders a muted sort button that switches to the surface accent color when active; clicking elsewhere in the header does not sort. The header reserves space for the button via `--sortpad`. Row sort ordering is specified in [[table-popup#Sorting]].
- **Format Controller paintbrush:** The paintbrush button (using the shared `PaintbrushIcon` from Format Controller) opens a dropdown panel with the column's Format Controller picks (style, inherited-format hint, and unit) and tints itself once the node has an active override. Frame headers have no separate format row underneath; matrices retain their single whole-sheet format pair above the grid.
- **Fx inside the type button:** On a Frame Input node, the type button cycles through Number, Text, Date, Boolean, and Fx, and cycling past Fx returns to a Number data column. An Fx column has no manual type selector because its type is inferred from its evaluated cells; instead, it adds a second header row containing the column formula, which commits on Enter or blur.
- **Inline LAMBDA completion:** Frame Input has no separate picker for LAMBDA inputs. While a formula field has focus, the card's LAMBDA socket names (`λ1`, `λ2`) appear in a list beneath the field; choosing one inserts it at the caret (replacing any partially keyed name) without losing focus. A formula consisting solely of a LAMBDA name binds that LAMBDA's parameters to columns by name ([[C50]] lambdaBindsByName), while a call such as `λ1(@price, @qty)` passes positional arguments like any LAMBDA call. Referencing an unwired LAMBDA socket leaves the column blank. The stored column persists `expr` alone.
- **Portaled floating panels:** Both the paintbrush dropdown and the LAMBDA suggestion panel portal to `<body>` using fixed positioning anchored to their trigger, layered above the popup and clamped within the viewport so the grid's scroll container cannot clip them or lose header height. `useHangUnder` positions each panel below its anchor (or above when space below is insufficient), repositions on scroll or resize, keeps the panel hidden until its first placement, and propagates the popup's accent color across the portal boundary. Pointer presses inside a portaled panel stop propagation so React's portal event bubbling does not reach the popup card (`columnHeadControls.tsx`).

**Reopen if:** a column adds a source-mode control outside the type button, or column format controls return to a dedicated row below the header.

Tests: `computedColumn.test.ts` ("wired λ") verifies that a wired LAMBDA binds its parameters to columns by name and takes precedence over an inline formula.

## List Input is not one of them

- Following [[C28]] literalsIffEditable, the List Input node edits its rows directly on the card and has no popup editor. Every type's rows are in the UI face (`--font-sans`), not the value face.
- All row entries concatenate into one flat list in row order. Empty gaps between commas (`1,,3`) produce blank items that preserve their positions like wired blanks ([[C24]] arraySemantics), a trailing comma adds nothing, and a row containing only commas produces an empty row (`list_row_items`).
- A Text row shows one item per line (`ItemLinesField`), so a comma is part of the item: `Dallas, TX` is one, and Enter starts the next. Its card still keeps the comma-separated text every list field does, quoting an item that needs it (`listLiteralLines`, `linesToListLiteral`), so a graph saved before the field changed reads the same and shows its items on lines. A long line never wraps. Leaving the field without a change writes nothing. Number, Date and Boolean rows take commas between values, and no row wears the quote marks a single text value does.
- The List Input card renders no chip of its own: its value box displays the list, and the value box's chip opens the standard list popup in read-only mode.
- The read-only list popup omits any save callback while retaining the shell's resize grip, Row / Column switcher, and copy button. Its Source view displays the keyed items supplied by the card ([[C58]] tableInputRawText).

**Reopen if:** the list popup gains a save callback for List Input.

Tests: `listInputChip.test.ts` verifies flat concatenation in row order, the absence of a card-owned chip, passing only keyed text to the popup, preserving per-item source text beside evaluated values, and parsing keyed text inside the engine. `listCopy.test.ts` checks that a line is an item whatever it holds, that saved text shows as the items it reads as, and that a copied list pastes back whole.
