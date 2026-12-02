---
aliases: ["Controls"]
tags: [spec, computation]
---
<!-- [[C100]] chartIsAValue, [[B19]] spreadsheetHabits, [[B3]] sameNodeEverywhere -->

# Spec: Controls

Serves [[C100]] chartIsAValue (a control drawn as a figure is its card drawn elsewhere) and [[B19]] spreadsheetHabits
(a filter bar of slicers and dropdowns, as a dashboard over a spreadsheet has). It covers what the Controls card answers,
how its controls are set up and saved, and how a pick anywhere they are drawn reaches the card.

A Controls card is a filter bar built in one place: pills, dropdowns and search boxes that narrow a table by its columns,
and picks that hand on one of a few options (Top 10, 20 or 50; sort by cost or by net). The class is `ControlsNode`
(`nodes/control.ts`), its body `controls` (`crates/solenoid-core/src/nodes/backend_verbs.rs`, beside Slicer's), its card
`components/ControlsNode.tsx`, its popup `components/ControlsPopup.tsx` with `controlsEditorStore.ts`, its figure
`components/ControlsView.tsx`, and the route from a figure back to the card `components/controlsNav.ts`.

## What it answers

**Data** is the table being controlled: a Frame, lazy or whole (the card is in `LAZY_FRAME_NODES`, so a ref arrives as
one and the filters plan onto it). It is the card's only Frame input. Every other setting is made in the popup, and each
pick's options are wired into its own input.

- **Filtered** (`data`) is Data with every filter applied, all of them together: a row stays only where every filter keeps
  it. With no filters, or none picking anything, Data passes through. With no Data, it is blank.
- **Controls** (`controls`, on the `chart` socket) is the panel itself, a figure of op `controls` whose payload lists each
  control's style, title, options and picks (`ControlsPayload`, `chartValue.ts`). Its title is the card's label, else
  Controls.
- **One output per pick** (`pick{id}`), the option picked. Its type is the value's once the card has run
  (`valueTypedOut`, [[C136]] typesKnownAfterCalc), since the options may be numbers, text or dates.

### Filters

A filter names a column of Data and a style.

- **Pills** and **Dropdown** offer the column's distinct filled values, sorted, numbers by value and anything else by its
  text (Slicer's `slicer_uniques`), always from the whole of Data rather than from what the other filters left, so a
  value never vanishes from one filter because of another. A pick keeps the rows whose cell is that very value
  (Slicer's comparison, `slicer_picks`), the pick reaching the filter as itself: a date or number as its number, never as its text, which a Date column would read as typed date text and match nothing. With **several at once**, any picked value keeps a row; with **one at a time**, a
  new pick replaces the last. An All pill or option clears the picks, and picking every value is the same as none, so
  All shows pressed then too. A picked value no longer in the column is kept in the save and dropped from the figure; if
  every pick is gone, no row passes, as Slicer's does. A multi-pick filter draws as pills, since a dropdown holds one.
- **Search** keeps the rows whose cell in its column holds the typed text, ignoring case (a `contains` condition); with
  no column, a row holding it in any text column. A blank search keeps every row. The text commits on Enter or blur.
- **Range** keeps the rows whose number or date lies between its two ends, From and To, each end kept (`gte` and
  `lte` conditions joined by and) and either left blank for an open end; both blank keeps every row. The ends are saved
  as numbers, a date's as its serial, and the panel shows the column's own smallest and largest values muted in the
  blank fields (`bounds`). A date end reads as the app reads a typed date (`15-Jan-2027`, `2027-01-15`), a number as
  typed with commas or a `$` allowed; text either can't read is refused and the field shows its last value. Each end
  commits on Enter or blur. A blank cell, or text in the column, never lies in a range.
- A filter's values read as its column writes them: the column's own format and unit ride on the control
  (`format`, `unit` on its row, [[C118]] formatTravelsWithValue) and the panel writes each option, a range's muted bounds
  and its ends through the table's cell formatter (`fmtCell`), so a month column formatted `MMM YYYY` offers `Mar 2026`
  and a dollar column's range reads `$1,435,954`. A typed range end reads back through a currency sign, commas, the
  column's unit and a percent; text in a scaled format (`$1.4M`) is refused and the field keeps its last value. Text left as the field shows it is the value it shows, so an end never re-reads as a rounded or month-start value on blur.
- A filter's column that Data lacks makes Filtered `#REF!`, naming the control and the column as Data spells it when it
  differs only in case: a misspelled column never reads as "keep everything".

### Picks

A pick offers the items of the list wired into its Options input (blanks left out) and hands on one of them. A table
wired there names its options by its first column and hands on its second, so a pick can read Top 10, Top 20 and All
and hand on 10, 20 and 1000; a one-column table is a list. The input is Frame-typed and kept at its rank
(`noWidenInputs`, kept current as picks come and go), since widening would lay a list out as one row. It always
holds one: the picked item while the list still offers it, else the first, so a fresh pick reads as its first option
pressed rather than as nothing. With nothing wired it offers nothing and hands on a blank. Picks are Pills or a Dropdown.

### Titles

A control's title is the one set in the popup, else its column, else Search for a search across every text column, else
Choice N. A pick's input and output carry its title, so the card and its cables read Show, not Options 3.

## Setting it up

The configuration is a list a person builds and no cable sets, so it lives in a popup ([[config-popups]]): the card's
accent **Edit Controls** button opens `ControlsPopup`, built from the `RulesPopup` kit. It has two sections, **Filters**
and **Choices** (a pick is a choice in the app's words), each a numbered list of sentences with a remove × and an
**Add Filter** or **Add Choice** button:

- a filter: *[Pills / Dropdown / Search / Range] of [column] picking [one at a time / several at once] titled [text]*
  (a search reads *in [column]*, its blank column every text column, and has no picking clause; a range has none either);
- a choice: *[Pills / Dropdown] titled [text]*; the footer notes that a choice's options come from its input on the
  card.

A new filter takes the first column of Data no filter uses yet. Adding or removing a pick adds or removes its input and
output, its cables pruned first ([[input-cable-pruning]]); a retitled pick relabels both. Every change saves and
recalculates at once, undoable as a card edit is.

The list is saved as `controlList` (`ControlSpec[]`: `id`, `kind`, `style`, `column`, `label`, `multi`, `picked`,
`query`, `from`, `to`), copied whole into a save by `extractInit` and read by the body as a field. A control's `id` never changes and
is never reused while the card lives, so a pick's sockets and cables keep their keys.

## The card

From top to bottom ([[config-popups#What stays on the card]]): Data and each pick's Options; Edit Controls; the panel
itself, live, which is the card's summary of what is set; then Filtered and each pick's output. The panel is the same
`ControlsView` a Dashboard draws ([[B3]] sameNodeEverywhere): pills on Slicer's pill style, each control under a small
uppercase title, the controls wrapping across the width they have.

While any filter narrows the data (a pick, a search's text, a range's end), the panel ends with **Clear Filters**,
which empties every filter at once and leaves each choice as it is, since a choice sets something rather than narrowing
(`filtering`, `ControlsView.tsx`; `clear` on the action, `applyControlAction`).

## A pick wherever it is drawn

The panel is a figure, so it goes wherever a chart does: a Display, the chart popup, a Report, a Dashboard box. Each of
those surfaces finds the card behind the figure (`controlsTarget`: the node itself or up to 8 single-inlet hops
upstream, as the Record pager and the Choice Ladder are found) and hands the figure a `controlAction`. A pick there
writes the card's `controlList` and recalculates from the card (`applyControlAction`), exactly as a pick on the card
does, one undo step either way ([[C100]] chartIsAValue: the author, 2026-12-01). A Dashboard has no outputs, so nothing
hangs off the board; what changes is everything the card feeds. A surface that cannot find the card (a figure copied
into a document) draws the panel without acting on a pick.

## Tests

`backendVerbCards.test.ts` § Controls: every filter together over a whole and a lazy frame, options from the whole of
Data, search across the text columns, a range with either end open over a whole and a lazy frame and over dates, a missing column's `#REF!`, a pick's default and its sockets following the list,
and the save round trip.
