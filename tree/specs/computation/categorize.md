---
aliases: ["Categorize"]
tags: [spec, computation]
---
<!-- [[B19]] spreadsheetHabits, [[D96]] emptySlotShowsItsValue, [[B7]] preAlphaBreakFreely -->

# Spec: Categorize

Serves [[B19]] spreadsheetHabits. This spec defines the Categorize node's lookup output, assignment persistence, and interactive sorter popup.

The **Categorize** node maps a list of raw values onto a small set of hand-picked categories (for example, twenty vendor spellings onto five vendors, or forty expense memos onto eight budget lines). Instead of typing a two-column lookup table by hand and joining it back with XLOOKUP, users build that lookup Frame by dragging items into categories.

- **Files:** `CategorizeNode` lives in `nodes/frame.ts`, its Rust body `categorize` lives in `crates/solenoid-core/src/nodes/frames.rs`, its card lives in `components/CategorizeNode.tsx`, its sorter popup lives in `components/CategorizePopup.tsx` with `categorizeEditorStore.ts`, and its sort edit helpers live in `categorizeConfig.ts`.

## What it answers

- **Items input:** **Items** accepts any list object (a table input object is read cell by cell, row by row). Each distinct value becomes one item in first-seen order; duplicates count once and blanks or errors are skipped, so a raw column with repeated values can wire directly in.
- **Categories input:** **Categories** accepts a text list. When wired, its distinct non-blank text entries define the categories in order; when typed inline, the field's items define them; when left blank, the node defaults to `Category 1`, `Category 2`, and `Category 3` (`DEFAULT_CATEGORIES`, with the empty field showing the Behavior placeholder `[3 categories]`).
- **Lookup output:** The Categorize node outputs **Lookup**, a two-column Frame with columns `Item` and `Category`:
  - Categorized items appear first, ordered by category order and then by drop order within each category, followed by all unsorted items in first-seen order with a blank `Category`. Keeping unsorted items in the output Frame ensures remaining unmapped values stay visible downstream and a Join sees the same blank either way.
  - The `Item` column preserves the items' type: Date when every item is a date, Number when every item is a number, Logical when every item is a logical, and Text otherwise (converting each item to text). A list mixing dates with another type is refused under the same rule as Frame from Lists. An empty item list produces a blank output.
  - The columns are always named `Item` and `Category` because a list carries no column name; Join specifies its key column independently on each side, so `Item` joins onto any column.

## The sort

The Categorize node saves assignments in `assigned` as `[category, [item key, …]]`, storing each category's items in drop order. An item's key is its text, a number's digits, or a date's serial (`item_key`), so assignments stay consistent regardless of display formatting. Nothing is saved by position, following the Pivot sort design ([[frame-verbs#pivot]]): adding, removing, or reordering items or categories leaves every sorted item in its assigned category.

- **Missing items:** An item that leaves the Items input keeps its entry in `assigned` and returns to its category automatically if it reappears.
- **Missing categories:** A category removed from Categories (via a changing wired list or an inline rename) keeps its items in `assigned` without outputting them as categorized. Those items appear as unsorted with a blank `Category` in the Lookup Frame, while the sorter marks them with their former category until they are reassigned or the category returns; they are never moved into another category automatically.
- **Duplicate claims:** If two saved categories both list the same item, the first category claims it (`readAssigned` merges duplicate category entries, and the Rust body's walk takes the first claim).
- **Save and display data:** `assigned` is copied into saved documents by `extractInit`, matching Pivot placements. The Rust body exposes `sortItems` (each item's `[key, text]`, formatting dates as `DD-MMM-YYYY`) and `sortCategories` (the active categories) for the card and sorter, which never compute either list in React ([[components#The rules]]).

## The sorter

Clicking **Sort items…** on the Categorize card opens the sorter popup, while the card's summary below the button displays the count of sorted items. The popup reuses Pivot's Configure Fields components (`components/FieldChips.tsx`: `FieldsPanel` and `FieldChip`, styled with `PivotEditorPopup.css`), placing unsorted items in the Fields list on top, category columns below (up to four across initially and wrapping after), and `+ Category` in the footer.

- **Color:** Each category column follows the Tinted-Box Rule (DESIGN.md), applying its color to the header band and top cap while keeping the body neutral. Colors come from the chart series palette in order, omitting error vermilion and gray (`useDataColors`, `chartCore.ts`), so no category looks like an error.
- **Long items and column layout:** Because items are often long (such as bank memos or free-text responses), chips wrap instead of clipping: up to three lines inside a category column, and up to two lines capped at 300 pixels wide in the unsorted items list so long items pack side by side. Chips wrap between words and break inside a word only when that single word is wider than the chip. Columns per row depend solely on the category count (`perRow`: at most five, balanced across rows, so seven categories arrange as four and three) rather than popup width; resizing the popup (880 pixels initially) stretches the columns without moving categories between rows. Below 130 pixels per column, the grid scrolls horizontally instead, except on phones (640 pixels wide or less), which fix two columns per row.
- **Placing items:** Dragging a chip into a column assigns it to that category; dropping it onto a chip inserts it before that chip; dragging it back to the items list (or clicking its ×) unassigns it. Clicking selects a chip, Ctrl or Cmd toggles individual chips, and Shift selects the range from the last selection in the same list. Dragging a selected chip carries all selected chips together, and clicking a column's empty space assigns all currently selected chips to that category. Each move commits immediately and recalculates the Categorize node.
- **Naming categories:** When Categories is unwired, a column header edits in place (committing on Enter or blur and rejecting duplicate names) while keeping its items attached. Clicking × removes a column and returns its items to the unsorted list (the last remaining column cannot be removed), and `+ Category` appends `Category N` using the lowest unused number. Each edit writes back to the Categories field so the field and sorter share one list, and the first such edit writes out the three default names. When Categories is wired, category names come from the cable and columns only accept item assignments.

## Testing

`tests/graph/nodes/categorize.test.ts`: verifies output ordering and column types, duplicate and blank handling, default and wired categories, sort stability when items or categories change, and `categorizeConfig.ts` edits.
