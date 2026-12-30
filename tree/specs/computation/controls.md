---
aliases: ["Controls"]
tags: [spec, computation]
---
<!-- [[C100]] chartIsAValue, [[B19]] spreadsheetHabits, [[B3]] sameNodeEverywhere -->

# Spec: Controls

Serves [[C100]] chartIsAValue (a control rendered as a figure acts as its card rendered elsewhere) and [[B19]] spreadsheetHabits (a filter bar of slicers and dropdowns, like a spreadsheet dashboard). This spec defines the Controls node's outputs, filter, choice and number rules, configuration popup, card layout, and remote interaction from figures.

The **Controls** node builds an interactive filter bar in one place: pills, dropdowns, search boxes, and ranges that narrow a Frame by its columns, alongside choice controls ("picks") that output one of several options (such as Top 10, 20, or 50, or sorting by cost vs. net) and sliders and dials for numbers.

- **Files:** `ControlsNode` lives in `nodes/control.ts`, its Rust body `controls` lives in `crates/solenoid-core/src/nodes/backend_verbs.rs` (alongside Slicer), its card lives in `components/ControlsNode.tsx`, its configuration popup lives in `components/ControlsPopup.tsx` with `controlsEditorStore.ts`, the numbers' part of the body in `control_numbers.rs`, its figure component lives in `components/ControlsView.tsx` with `components/numberControl.ts` (how a slider or dial moves), and figure-to-node routing lives in `components/controlsNav.ts`.

## What it answers

The **Data** input takes the Frame object to control (materialized or lazy; `ControlsNode` is in `LAZY_FRAME_NODES`, so lazy refs arrive as refs and filters plan onto them). **Add table** grows more tables beside it (Data 2, Data 3…, sockets `data1`, `data2`…, kept in `valueKeys`), each with its own Filtered output, so one filter bar narrows several tables, as one Excel slicer drives several pivots ([[B19]] spreadsheetHabits): the sites a dashboard maps and the home bases among them. Removing a table prunes the cables of its input and its Filtered first. On the card the filter panel comes first, then each table as one row, its input on the left and its Filtered on the right, named for its source card as Input Switch's rows are (its place, muted, while unwired; `ExtensibleInputs` with `pairedOutput`, the row a `MeasuredSocketRow` with `through`, as an Equation's variable is), a row that stays shown when the card is collapsed. All filter settings live in the popup, and each pick's options wire into its own input socket.

- **Filtered (`data`, and `data1`… for the tables beside it):** Each Filtered output returns its table with every active filter applied together (a row stays only if every filter keeps it). A filter narrows only the tables holding its column and leaves the others whole; a search over all text columns searches each table's own. With no filters or no active selections, a table passes through unchanged; with nothing wired, its Filtered is blank.
- **Controls (`controls`, on the `chart` socket):** The Controls output emits the control panel as a figure of op `controls` whose payload lists each control's style, title, options, and current selections (`ControlsPayload`, `chartValue.ts`). Its title is the node's label, defaulting to Controls when blank.
- **One output per pick (`pick{id}`):** Each pick output emits the selected option for that choice control. Its socket type adopts the value's type once the node has run (`valueTypedOut`, [[C136]] typesKnownAfterCalc), supporting numbers, text, or dates.

### Filters

Each filter targets a column of Data with one of four styles:

- **Pills and Dropdown:**
  - Both styles offer the column's distinct non-blank values across every table that has it, sorted numerically for numbers and lexicographically for other types (using Slicer's `slicer_uniques`), always computed from the full tables rather than from rows left by other filters so options never vanish due to another filter.
  - An error is no option: the control says how many of its values are errors and the first one's code (`errors` on its row), and All still passes their rows. A pick whose options are all errors outputs the first. Slicer offers no errors either.
  - Matching keeps rows whose cell equals a picked value (Slicer's `slicer_picks`), passing each selection as its native value (numbers and dates as numbers, rather than formatted text that would fail to match a Date column).
  - With **several at once**, rows matching any picked value stay, and the control renders as pills because a dropdown holds only one value. With **one at a time**, each new pick replaces the previous selection.
  - An All pill or option clears all selections, and picking every available value is equivalent to picking none (so All displays as active).
  - A pick its column no longer holds still narrows the data, to no rows when nothing else is picked, so the panel shows it (`missing` on its row): a dashed pill reading `Central, not in the data`, which a press drops, or the dropdown's shown value. All stays off and Clear Filters shows. Picking or dropping another value leaves it in place; All clears it.
  - More pills than fit in about seven rows scroll inside their own control, as Slicer's do.
- **Search:** A Search filter keeps rows whose cell in the chosen column contains the typed text case-insensitively (`contains`), or rows containing it in any text column when no column is chosen. A blank search keeps all rows, and edits commit on Enter or blur.
- **Range:**
  - A Range filter keeps rows whose numeric or date cell lies between From and To inclusive (`gte` and `lte` joined with AND), with either bound optional for an open end and both blank keeping all rows. Blank cells and text cells never match a range. An end set on a text column makes every Filtered `#TYPE!`, naming the control and the column, since text has no order against a number; a logical column ranges as 0 and 1 ([[C133]] logicalIsZeroOrOne).
  - Bounds persist as numbers (dates as serials), while empty From and To fields show the column's minimum and maximum values muted (`bounds`).
  - Date bounds parse using the app's standard date parser (`15-Jan-2027`, `2027-01-15`), and numeric bounds accept commas or a `$`; unparseable input is rejected and reverts the field to its previous value. Bounds commit on Enter or blur.
- **Column formatting:** Every filter displays values using its column's format and unit (`format`, `unit` on its row, [[C118]] formatTravelsWithValue) via `fmtCell`, so a month column formatted `MMM YYYY` offers `Mar 2026` and a dollar range displays `$1,435,954`. Typed range bounds accept a currency sign, commas, the column's unit, and percent, while rejecting scaled formats (`$1.4M`) and reverting to the previous value. Unmodified displayed text keeps its underlying value on blur so bounds never re-parse as rounded or month-start values.
- **Missing columns:** If no table has a filter's target column, every Filtered returns `#REF!` naming the control (and naming the spelling a table has when it differs only in case), ensuring a misspelled column never silently passes every row. A column only some tables have narrows those and passes the rest by. A filter's type, format and unit come from the first table that has its column, and a range's bounds span them all.

### Picks

- A pick offers the non-blank items of the list wired into its Options input and outputs one selected value.
- When a two-column table is wired into Options, the first column supplies display labels and the second column supplies the emitted values (for example, showing Top 10, Top 20, and All while outputting 10, 20, and 1000); a one-column table acts as a list.
- The Options input is Frame-typed and kept at its original rank (`noWidenInputs`, updated as picks come and go) so lists do not widen into a single row.
- A pick always holds a selection when options exist: it retains the picked item while the list still offers it and falls back to the first item otherwise, so a fresh pick defaults to its first option. With nothing wired, it offers nothing and outputs blank. Picks render as Pills or a Dropdown.

### Numbers

A number is a slider or a dial. The author's ask (2026-12-27) was "a clean way of adding number sliders / dials to the Controls panel that integrates cleanly with name-value column-column Frames", so the table is the panel:

- **The Numbers input** takes a table of two columns, a name and its number, read by position ([[node-classes#Frame input labels]]). Each row is a control, a slider unless the popup says dial. Only those two columns are read. Later ones pass through, since a table shaped this way often has more of its own: a Decision Matrix's weights go on to a norm and two limits.
- **The Values output** is the same table with each number as it is set: the other columns, the unit and the format are the ones it came with ([[C25]] firstClassUnits, [[C118]] formatTravelsWithValue), so it goes wherever the table went before. The panel writes each number in the column's format and unit.
- **A moved number is kept by its row's name**, so it survives a sort or a new row. An untouched one follows its table. A moved one says so with a reset, which hands it back to the table, and Reset Numbers does all of them once two have moved. A setting for a row the table no longer has stays, listed in the popup as not in the table, and can be removed there.
- **The range** is the popup's Lowest, Highest and Step where set. Otherwise it is worked out from the table's own number, never from the moved one, so it stays put under a drag (one added by hand has only its own number, so it gets 0 to 100, widened by a number typed past it): 0 to a round number at least twice it (down from 0 for a negative), 0 to 1 for a share from a quarter up (so a 6.5% rate gets 0 to 0.2), 0 to 100 for a blank or a 0, in steps of about a two-hundredth, whole for whole numbers. A number typed past a range nobody set widens it. A table's number outside a range someone set is left as it is, its handle at the end: a control that has not been moved never changes a number.
- **A number added by hand** (Add Number in the popup) starts at 50 between 0 and 100 and has an output of its own (`number{id}`), as a choice has. With no table connected, Values is the hand-made numbers as a Name and Value table. With one connected they stay out of it, since they would take on its unit.
- **Refusals:** fewer than two columns is `#SHAPE!`; text where the numbers go, a number with no name, two rows of one name, or more than 200 rows is `#VALUE!`. The error is Values' alone and the panel says it where the sliders would be, so the filters and choices go on working. A row blank in both columns is a gap and gets no control; an error cell passes through with none.
- **Dragging** recalculates as it goes: the handle follows the pointer at once and the graph takes the newest value each time it finishes the last (`useLiveNumber`), so a heavy graph drops frames rather than queueing them. A dial turns by angle over 270° and stops at an end instead of crossing the gap. Arrows move a step, Shift or Page Up and Page Down ten, Home and End to the ends, and the value beside the control takes typing like a range's ends.

### Titles

A control's title uses the label set in the popup; if blank, it falls back to its column name, to Search for an all-text-columns search, or to Choice N for a pick. Each pick's input and output sockets adopt its title so cables display meaningful labels (such as Show instead of Options 3).

## Setting it up

Because control setup is an authored list that no cable configures, it lives in a popup ([[config-popups]]). Clicking the Controls card's accent **Edit Controls** button opens `ControlsPopup` (built from `RulesPopup`), split into **Filters**, **Choices** (picks are called choices in the UI) and **Numbers**, each displaying numbered sentence rows with a remove × and an **Add Filter** or **Add Choice** button:

- **Filter row:** *[Pills / Dropdown / Search / Range] of [column] picking [one at a time / several at once] titled [text]* (Search shows *in [column]* with blank targeting all text columns and omits the picking clause; Range also omits the picking clause).
- **Choice row:** *[Pills / Dropdown] titled [text]*, with a footer note explaining that each choice's options arrive through its input socket on the card.

- **Number row:** *[Slider / Dial] titled [text] from [lowest] to [highest] by [step]*, the range showing what it comes to while blank. A connected table's rows are listed too, named by the table and with no remove, under a Sliders or Dials choice for all of them.

- **Socket synchronization:** A new filter defaults to the first column of Data not yet used by another filter. Adding or removing a pick adds or removes its input and output sockets with departing cables pruned first ([[input-cable-pruning]]), and renaming a pick relabels both sockets. Every change saves and recalculates immediately as a standard undoable edit.
- **Persistence:** Controls persist in `controlList` (`ControlSpec[]`: `id`, `kind`, `style`, `column`, `label`, `multi`, `picked`, `query`, `from`, `to`, and a number's `value`, `min`, `max`, `step` and `row`, the table row it is for), copied whole into saves by `extractInit` and read by the Rust body as a field. A control's `id` never changes, so its sockets and cables keep stable keys. Removing a control takes its cables with it, so the highest id can be given out again.

## The card

- **Layout:** From top to bottom ([[config-popups#What stays on the card]]), the Controls card shows the Edit Controls button, the live `ControlsView` panel (serving as the card's summary), each table's row (its input on the left, its Filtered on the right), then Numbers with Values on one row, then each pick's row the same way: its Options input on the left, its picked value on the right, titled by the pick and muted while Options is unwired (`pairedOutput` pairs `options{id}` with `pick{id}`), then each hand-made number's output. The panel is the exact same `ControlsView` component rendered on Dashboards ([[B3]] sameNodeEverywhere), using Slicer-styled pills under small uppercase titles that wrap across the available width.
- **Clear Filters:** Whenever any filter is narrowing the data (a selection, search text, or range bound), the panel ends with **Clear Filters**, which clears every filter at once while leaving all choices intact (`filtering`, `ControlsView.tsx`; `clear` action in `applyControlAction`).

## A pick wherever it is drawn

Because the control panel is a figure object, it renders anywhere a chart can appear: a Display, the chart popup, a Report, or a Dashboard box.

- **Routing interactions:** Each surface resolves the originating Controls node via `controlsTarget` (checking the node itself or up to 8 single-inlet hops upstream, matching the Record pager and Choice Ladder) and provides a `controlAction` callback.
- **State updates:** Interacting with a remote figure updates the Controls node's `controlList` and recalculates from that node (`applyControlAction`) as one undo step, matching a click on the card itself ([[C100]] chartIsAValue). Because a Dashboard has no outputs, nothing attaches to the board; changing a control updates everything downstream of the Controls node.
- **Detached copies:** A surface that cannot locate the originating Controls node (such as a figure copied into a document) renders the panel without responding to clicks.

## The Timeline card

The **Timeline** card (`TimelineNode` in `nodes/control.ts`, Rust body `timeline` in `backend_verbs.rs`, card `components/TimelineNode.tsx`) is a one-column date filter: a strip of Day, Month, Quarter or Year tiles over a date column of its Frame input, dragged across to pick a span, as Excel's timeline slicer does ([[B19]] spreadsheetHabits).

- **Outputs:** **Filtered** (`result`) keeps the rows whose date falls in the span, `raw` remapped to the surviving rows; **Mask** (`mask`) is one logical per input row, ready for PIVOTBY's Filter input, so one Timeline drives several pivots. With no span picked, Filtered is the input unchanged and every mask entry is TRUE. A blank or non-date cell is outside any span.
- **The span:** `startDate` and `endDate` are date serials saved on the card. `startDate` is inclusive; `endDate` names the last day kept, whole, so a datetime anywhere in that day stays (the Rust body compares against the next day's start). Either bound may be missing, leaving that side open.
- **The column:** `selectedColumn` picks among the input's Date columns, falling back to the first one. With no Date column the card says "No date column" and passes its input through; `granularity` (`day`, `month`, `quarter`, `year`) only changes the tiles drawn. The strip draws up to 730 tiles at any granularity (`buildTiles`, `timelineTiles.ts`); past that it names the longer periods that fit, or, when none does, the first and last date, since one stray date is what stretches a column that far.
- **Picking:** a press on a tile and a sweep across others picks the span, and the picked tile pressed again clears it, as Clear does. The span reads on a line of its own, as tall with Clear as without, so the tiles stay still under the sweep. A touch that turns into scrolling the strip picks nothing. Each output has its own row: Filtered with its preview, then Mask.
- **Lazy input:** `TimelineNode` is in `LAZY_FRAME_NODES`; the body collects a lazy ref before filtering.
- **Tests:** `timelineAndCharts.test.ts`.

## Tests

`backendVerbCards.test.ts` § Controls: verifies combined filters on whole and lazy Frames, unfiltered option lists from Data, search across text columns, open-ended numeric and date ranges on whole and lazy Frames, a range on a text column refused and on a logical column read as 0 and 1, picks the column no longer holds, `#REF!` on missing columns, pick defaults and dynamic sockets, and save round-tripping. Its `numbers` group covers the table in and out on whole and lazy Frames, units and extra columns, moved and reset rows, ranges, hand-made numbers and each refusal. `numberControl.test.ts` covers steps, keys and the dial's angle.
