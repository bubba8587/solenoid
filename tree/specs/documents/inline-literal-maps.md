---
aliases: ["Inline literal maps"]
tags: [spec, documents]
---
<!-- [[C28]] literalsIffEditable -->

# Spec: Inline literal maps

Serves [[C28]] literalsIffEditable. This spec defines how inline literal maps are declared, restored, displayed, and read for unwired card inputs.

- A **literal** is a value keyed directly into a card's input row rather than supplied over a cable.
- A card stores its literals in one or both of two maps: `literals` (mapping input key to number) and `stringLiterals` (mapping input key to raw text for CSV lists, column pickers, and text rows).
- An unwired input uses its literal value, whereas a wired input always uses the object arriving over its cable.
- **Governing convention:** A node class declares a literal map if and only if its card edits that map inline. Every rule below follows from this invariant.

## Load restores literals only onto declaring classes

- When a load restores a saved node (`restoreLiterals` in `literalFields.ts`), it copies saved `literals` and `stringLiterals` onto the new instance only if the class already declares that field as an object. Any saved map that the class does not declare is discarded.
- Wire-only cards declare neither map. For example, the Equation family (Equation and TVM) resolves its variables exclusively through cables, and `equation` (`crates/solenoid-core/src/nodes/formula.rs`) provides no literal fallback. Dropping undeclared maps prevents a hand-edited save or seed from planting hidden hardcoded values that cannot be seen or edited on the card.

Tests: `persistenceSweep.test.ts` verifies that perturbed literals survive a construct cycle for every catalog node.

## Seeds are checked when they are written

- A seed node whose `literals` or `stringLiterals` target a class that does not declare that map fails validation at authoring time instead of silently losing values on load.
- Any seed that requires a fixed value on a wire-only card must wire a visible input card (such as Value Input) instead.

Tests: `seeds.test.ts` ("authored literals land on inline-editable (declaring) classes only") enforces this check across all seeds.

## A typeable list implies the declaration

- Any socket of type `strlist`, `datelist`, or `logicallist` (the `TYPEABLE_LIST` set in the core input boundary, `crates/solenoid-graph/src/boundary.rs`) is typeable: its card renders an inline CSV editor.
- Every node with a typeable list input must declare `stringLiterals`, where the CSV editor stores raw keyed text.
- When that input is unwired, the input boundary parses the text with `parseListLiteral` (`listLiterals.ts`) and supplies the resulting list as the input value (for Rust-ported nodes, `coreHeader` in `nodeOnCore.ts` sends the parsed list). Blank text supplies nothing, and a connected cable always takes precedence.
- The List Input node sets `ownsListLiterals` and parses its own rows directly ([[C58]] tableInputRawText).
- A `numlist` input becomes typeable in the same way only when the node opts in by including that input's key in its `stringLiterals`.

Tests: `coerceInputs.test.ts` constructs every catalog entry and fails if any node has a typeable input without `stringLiterals`, preventing reload data loss; it also verifies `numlist` opt-in, `parseListLiteral` per list type, unwired injection, and wired precedence.

## One field per input

- **What a card computes from matches what it displays.** Every unwired input maps to exactly one field kind, which determines both where its value is stored and how it is read. The core owns the single lookup table (`nodes/fields.rs`, `field_of(card class, key, declared rung)`), and all consumers query it:
  - **Canvas rendering:** Every row host (fixed, extensible, and paired rows) renders the field returned by `literalFieldOf` over wasm. Cards that render custom rows (criteria rows on Filter, Frame Filter, and SUMIFS, and the In list on Expect) render the field specified by the table for those keys.
  - **Node bodies:** Bodies read unwired inputs through `Call::unwired`, `Call::read`, and `Call::read_num` to obtain a number, a logical (`TRUE` or `FALSE`), raw text, a keyed value with its chosen kind, or a range bound matching its rung. A keyed list enters the body through the boundary as if wired, while a list on a rung the boundary does not parse (Expect's In list) is read as raw text through `Call::csv_text`. The literal maps are private to `nodes/fields.rs` (`fields::Saved`), preventing bodies from bypassing the field lookup.
  - **Restore paths:** Every restore path (document load, composite hydration, Flow model creation, and paste) runs `restoreLiterals`, which calls `pruneLiterals` to drop any saved entry whose input field does not read that map, preventing invisible values from lingering in storage.
- **Field kinds:**
  - `number`: numeric input backed by `literals`.
  - `logical`: `TRUE`/`FALSE` checkbox used by Value Input's Boolean mode, backed by `literals` as `1` or `0`.
  - `text`: raw text input backed by `stringLiterals`.
  - `csv`: comma-separated list input backed by `stringLiterals`. Cells copied from a spreadsheet paste as its items, quoted where one holds a comma (`pasteIntoListLiteral`, `clipboardCells`): a browser field alone would run the lines together. One plain line pastes as typed. `listCopy.test.ts` covers both, and that a copied list reads back as itself.
  - `keyed`: wildcard slot holding raw text plus an explicit kind ([[#Wildcard slots]]).
  - `bound`: range bound that uses a numeric field on a number rung and date text on a date rung, storing each kind separately so switching between number and date preserves both values ([[date-values#Cards]]).
  - `none`: wire-only input with no inline field.
- **Override tables:** The declared socket rung selects the field unless the core table explicitly lists the card or row:
  - `KEYED` and `TEXT`: cards whose wildcard slots accept keyed typed values or raw text (see below).
  - `NUMBER_VARIABLES`: cards whose unwired variables accept a keyed number regardless of what a cable might carry (Expression, LAMBDA, and Computed Column side variables).
  - `ROWS`: specific inputs matched by key (including numbered rows): criteria rows on Filter, Frame Filter, and SUMIFS (`text`); Expect's Min and Max (`bound`) and In list (`csv`); Is Close's A and B (`number`); REDUCE's and SCAN's Initial (`number`); and Fill's Else rows (`number`).
- A saved key that does not correspond to an input socket (such as a card-level setting replaced in another mode, or internal widget state) belongs to the card itself: bodies read it as saved and `pruneLiterals` leaves it untouched.

Tests: `seedsLiteralFields.test.ts` verifies that every class's fresh defaults and every seed node (including nested nodes) retain all saved values across restore; `graphValidate.ts` flags saved values that no field reads and its catalog sweep enforces that rule across all catalog leaves; `fields.rs` unit tests pin the lookup table's results.

**Reopen if:** a card requires an unwired value that no visible field represents.

## Defaults

- When a class initializes a literal map (for example, `literals = { rate: 0.05, … }`), those values act as the field's **default**—an initial value shown in the field that the card computes with and that a user can clear.
- Defaults are used where an empty field would cause a newly placed card to return an error immediately (such as `0` or `1` in a divisor, count, or digits field).
- Once cleared, the field is empty and follows its empty-field kind ([[#What an empty field is]]). A default typically matches the field's Fallback, though it does not have to.

## What an empty field is

Every field declares its empty-state behavior as one of four kinds and renders it in place ([[D96]] emptySlotShowsItsValue):

| Kind | The field shows | `Call::unwired` reads | The card |
|---|---|---|---|
| **Fallback** | the value, muted, upright | the value | computes with it |
| **Behavior** | a word in brackets (`[all]`), muted, upright | `undefined`, as now | performs the named behavior (the body's handling of an omitted field) |
| **Example** | a hint, muted, in italics | `undefined`, as now | computes nothing from it, so an empty field may produce a blank output |
| **Required** | nothing | `#SYNTAX!`: "*label* is empty, and it has no default" | returns that error |

Where each field's empty kind is declared:

- **Settings:** Setting sockets declare their empty kind through their input role ([[input-roles#The roles]]), shared with formula functions: a blank default is a Fallback, `LEFT_OUT` is a Behavior displaying its bracketed word, and a required setting is Required.
- **All other fields:** Non-setting fields declare their empty kind in the core lookup table (`EMPTY` in `nodes/fields.rs`, queried via `empty_of(card class, op, key)`), keyed by card class and input key. Numbered rows match their base key just as `ROWS` does, with exact keys taking priority (`df1` matches its own entry rather than row 1 of `df`). Fields whose empty meaning depends on `op` declare per-op entries in `EMPTY_BY_OP`, which takes precedence over `EMPTY` (for example, LOG's base falls back to `10` while other two-input ops fall back to `0` for `B`; CEILING.MATH and FLOOR.MATH fall back to `1` for significance while MROUND requires it; DROP's counts show `[none]` while TAKE's show `[all]`). `Call::unwired` applies the declared Fallback whenever a field holds no saved value or empty text, guaranteeing that bodies compute with the same value shown on screen.
- **Canvas rendering:** The canvas queries `emptyFieldShown` in `emptySlots.ts` with the card's `op`, which checks the core over wasm (`coreEmptyField`) and falls back to the setting's role. The row host renders `shown` as the input placeholder and applies `solenoid-node__io-row--example` only to Example fields, which styles the placeholder in italics (`nodeCard.css`). Paired rows (the cases and outputs of IFS and SWITCH, via `pairPlaceholders`) are Examples.
- **Solver cards:** Solver cards (Equation and TVM) declare every field as `[solve]` through `SOLVERS`, indicating that an empty field is the unknown to solve for.
- **Single reader invariant:** Bodies read empty fields only through `Call::unwired`; no body supplies its own ad-hoc default. Formula variables (on Formula, LAMBDA, and Computed Column cards) read `0` when empty through `Call::read_variable`. A Fallback of empty text evaluates to blank.
- **Card and formula parity:** Every card and its formula twin agree on empty-field behavior ([[input-roles#Placeholders]]): a Fallback matches the formula's empty-slot value, and a Behavior matches the formula's omitted-argument behavior.

Tests: `emptyFieldKinds.test.ts` verifies that every catalog card's fields (aside from formula variables) declare an empty kind and match their formula twins (`TWINS_APART` documents intentional exceptions with reasons); `emptySlots.test.ts` verifies `emptyFieldShown` for each kind; `fields.rs` unit tests pin the displayed placeholder strings.

## Which field a row edits

An unwired input row's editor is chosen from its socket type, and that editor determines which literal map it writes to.

```mermaid
flowchart TD
    row["an unwired input row"] --> t{"its socket type"}
    t -->|"number, numlist"| nf["a number field"] --> lit["literals"]
    t -->|"string, strcombo"| tf["a text field<br>or a column picker"] --> sl["stringLiterals"]
    t -->|"strlist, datelist, logicallist,<br>an opted-in numlist"| csv["a CSV field"] --> sl
    t -->|"any, anycombo, anydata, trueany"| w{"the node opts in?"}
    w -->|"a keyed card"| keyed["the keyed field and its<br>kind button"] --> sl
    w -->|"a text card"| txt["a text field, as typed"] --> sl
    w -->|neither| wire["wire-only"]
    t -->|"anything else"| wire
```

In `InlineInputs` (the fixed rows on most cards):

| Socket type | Field | Map |
|---|---|---|
| `number`, and `numlist` unless opted in | number field | `literals` |
| `string`, `strcombo` | text field, or a column picker when the node declares that key as a Frame column picker | `stringLiterals` |
| `strlist`, `datelist`, `logicallist`, an opted-in `numlist` | CSV field without surrounding quotes (which would imply a single string) | `stringLiterals` |
| `any`, `anycombo`, `anydata`, `trueany` on a keyed card | keyed field with its Kind button (below) | `stringLiterals`, with the kind in `literalKinds` |
| `any`, `anycombo`, `anydata`, `trueany` on a text card (Replace Values) | plain text field stored verbatim | `stringLiterals` |
| anything else | none | none |

- Explicit per-card and per-key entries from the core table (see § One field per input) take precedence over socket type: any row listed there uses its assigned field regardless of its rung.
- Combo sockets (`numlist`, `strcombo`, `anycombo`) edit inline as scalars and accept lists only when supplied by a cable.
- `ExtensibleInputs` (addable/removable rows) and `PairedExtensibleInputs` use the same field selection per row, displaying the row number on wire-only rows.

## Wildcard slots

- **Keyed cards (`KEYED` in `nodes/fields.rs`):** Wildcard rows accept keyed values when the core table lists the card in `KEYED`. This includes value selectors (whose wildcard rows are value branches), Cube builders (whose rows are cells), IFERROR (whose fallback is a typed value), and CONTAINS (whose target value is searched). Wildcard sinks and relays (such as Display, Cast, and Report) omit this opt-in and remain wire-only. The opt-in applies to `any`, `anycombo`, `anydata`, and `trueany`; lists and matrices still arrive exclusively over cables.
- **Text cards (`TEXT` in `nodes/fields.rs`):** Cards whose operation always interprets a wildcard slot as text opt into `TEXT` instead, giving their rows a plain text field so values like a space, `007`, or `1.50` reach the operation verbatim without trimming or numeric parsing. Replace Values uses this for Find and Replace, while still accepting wired objects of any type.

Tests: `cubeLiteralCells.test.ts` verifies that unwired wildcard rows on Cube builders accept numeric or text cells and that removing a row clears both its keyed text and its kind.

- **Explicit kind display:** Text converts to another data type only when that type is visible on screen ([[C10]] socketLattice). `KeyedField` stores the raw keyed text in `stringLiterals` and places the Kind button (`sol-coltype`, reusing the Frame column type button and icons) to its right. Clicking the button cycles through Number, Text, Date, and Boolean (defaulting to Number when unset), and holding it opens all four in a flyout (`CycleButton`, as every type button does: the Frame and Cube column types and Value Input's `OpCycle`): the current one ringed, a light following the pointer, release over one to pick it, or arrows and Enter and persists the selection in the init field `literalKinds`. The system never infers a kind from text content: `12` entered with Text selected stays `"12"`, and a SWITCH case of `12` matches only values of its selected kind. Text values display inside quotation marks, and Date fields display the date format as a placeholder.
- **Shared cell parser:** Each kind uses the same parser as Frame Input cells ([[C58]] tableInputRawText). Rust bodies read keyed slots via `Call::keyed` (`keyed_value` over `frame_cell_of`), and JavaScript bodies (Script) read them via `readKeyed` over the same wasm parsers. Text that fails to parse under the chosen kind returns `#TYPE!` naming that kind, blank text leaves the input unset, and cycling the kind re-parses the existing text.
- **Unwired socket color:** Once a kind is selected or text is keyed, the Type Settle adopts the unwired input socket to that kind (`keyedRestType`, recorded on the input fact's `rest`), updating the socket color and any downstream passthroughs. Connecting a cable overrides the settled type, while connection validation continues to check the declared base socket so any compatible cable can attach.
- **No drag-to-scrub:** Keyed fields do not support drag-to-scrub.
