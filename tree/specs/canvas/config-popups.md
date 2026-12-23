---
aliases: ["Configuration popups"]
tags: [spec, canvas]
---
<!-- [[A6]] divergeByDesign, [[B19]] spreadsheetHabits -->

# Spec: Configuration popups

Serves [[A6]] divergeByDesign (cards show their work directly on the graph) and [[B19]] spreadsheetHabits (matching Excel's PivotTable field pane and Solver dialog). This spec defines when a card uses a configuration popup, what summary and sockets must remain visible on the card face, and how configuration popups are structured for consistency across cards.

- **Files:** The shared kit is in `RulesPopup.tsx` and `RulesPopup.css`; specific popups are `PivotEditorPopup.tsx` (the first, using a custom drag-zone layout), `SolverLimitsPopup.tsx`, `QueueRulesPopup.tsx`, `InventoryRulesPopup.tsx` ([[inventory-pack]]), `TableColumnsPopup.tsx` (§ The columns popup), and `ControlsPopup.tsx` ([[controls]]); transient open-popup stores are `pivotEditorStore.ts`, `solverLimitsStore.ts`, `controlsEditorStore.ts`, `queueRulesStore.ts`, `inventoryRulesStore.ts`, and `tableColumnsStore.ts`.

## When a card gets one

Whenever possible, a card keeps all of its controls directly on the card face. A card moves configuration into a popup only when its configuration meets one of four criteria:

- **Interdependent multi-rule configuration:** Many settings belong to one operation and only make sense together, such as Greedy Queue's ordering, cost, group, step, and fit rules, or a Solver's limits.
- **Non-wired choices:** Settings are chosen interactively by the user rather than supplied as cabled objects.
- **Drag-and-drop field arrangement:** Configuration relies on dragging fields across zones rather than wiring sockets, such as assigning PIVOTBY fields between Rows, Columns, and Values.
- **Columns of several tables:** The card reads named columns of two or more tables, such as Distribution Plan's fifteen in four. Matching them to a person's tables is one job, done once, and a dropdown of the table's own columns does it better than a field. A card reading one table keeps its few fields on the face.

Cards with a small number of settings, or settings that accept cables, keep them on the card face—folding secondary settings into collapsible sections (`CardSection`, DESIGN.md § Card sections). Popups are never used merely to shorten a tall card.

## What stays on the card

Every card with a configuration popup remains readable without opening the popup. From top to bottom, the card displays:

1. **Wired inputs:** Input Frames or tables, formulas (LAMBDA sockets), and numbers wired from named value cards (such as Budget or capacity). Secondary inputs fold into collapsible sections (for example, Greedy Queue's Formulas, Numbers, and Columns), each opening automatically once any socket inside it is wired or set; collapsed sections still expose wired sockets on their caption row.
2. **Wireable column-name sockets:** Any column-name socket that a cable can drive remains on the card inside a folded section (such as Greedy Queue's Columns), even when the column can also be chosen inside the popup. While a cable drives that socket, the popup displays the setting as "wired".
3. **Open button:** An accent button (`CardOpenButton`) named for what it edits (for example, Configure fields…, Edit Constraints, or Edit Rules).
4. **Configuration summary:** A step list using the Pipeline card's `solenoid-pipeline__step` layout (matching Edit Frame's edit list) showing a number, label, and value per line:
   - Values are never truncated (the label truncates first), and hovering shows the full line.
   - Popup-managed lists (such as Solver limits) render item by item with an inline remove `×` on each row.
   - Rule-based configurations (such as Greedy Queue) render one plain-language line per question ("Next: cheapest first", "Cost: Hours + transitions", "Per step: within Budget, skip what won't fit"), displaying the default ("Steps: all at once") or omitting the line when no rule applies.
   - Every summary line reflects only what the engine actually executes: "Route: round trip" appears only when a Start is configured; "Next: as listed (no cost to compare)" replaces lowest cost first when nothing provides a cost; "Per step: within Budget" appears only once the engine runs with an active Budget (a wired blank Budget sets no limit, and the popup's Oversize items row notes this); and a per-step reset start is named even without an Opening step column.
   - PIVOTBY summarizes its configuration as a single-line field list.
5. **Outputs:** Standard output sockets at the bottom of the card.

Because the summary is the card's live representation of its configuration, the card subscribes to its popup store's version and redraws on every popup edit.

## The popup

All configuration popups except PIVOTBY (which needs custom drag zones) are built with the shared `RulesPopup` kit:

- **Chrome:** Each popup uses `PopupShell` tinted with the card's accent (`popupCardVars`), titled "Card name: what it edits" (for example, "Nearest next: Rules"). The dialog is centered and resizable, and closes on Escape or the `×` button.
- **Body layout:** The popup body follows Settings grammar, grouping related controls by question under 10px uppercase muted section captions (such as Next item, Cost of an item, Groups, Steps, Budget per step, or The plan must keep) separated by hairlines. Each row places a 13px label and optional 11.5px muted help line on the left and its control on the right.
- **Controls:**
  - Two to four choices use a Settings segmented control whose active segment uses the card's accent fill and ink (per DESIGN.md's Nearest-Accent Rule).
  - Column pickers and longer option lists use a recessed 28px select control; any previously saved column name absent from the current input remains in the dropdown so another column is never silently substituted.
  - Number and text fields commit on Enter or blur ([[B19]] spreadsheetHabits), and percentages are typed and displayed as percents.
- **Visual hierarchy (`RulesGroup`):** Sub-settings that belong to one topic or depend on the preceding row indent along the same vertical guide line used by limit clauses, under a small subject caption when grouped (for example, Transitions' four settings under "Transitions", or Turn order and Reassignment under Group column). Indentation conveys hierarchy visually instead of relying on explanatory help text.
- **Inactive settings stay visible:** A setting rendered inactive by other rules or missing inputs remains visible rather than hiding dynamically when cables arrive or options change. Its label dims and its help text explains the prerequisite ("Set or connect a Budget on the card to enable.", "Unused when Priority is Lowest cost first.").
- **Rule lists and clauses:**
  - Numbered list items (such as Solver limits) render as a sentence of inline fields with a remove `×` aligned to the item's right edge.
  - Optional clauses and the **Add Condition** button indent beneath the sentence on a vertical guide line, with each clause on its own row and right-aligned `×`; before any clause exists, the button appears alone without a guide line.
  - **Add Condition** is a plain secondary button without a dropdown caret that opens the app's popup menu (`sol-popup-menu`) listing all unused clauses—even when only one clause remains so the button behaves consistently—and hides once all clauses are attached. The menu mounts in the popup overlay positioned from the button (avoiding scroll clipping and flipping upward when bottom space runs short).
  - Section-level creation actions ("Add Limit") appear on the section caption row, matching "Add Field" in the Pivot editor. Empty lists explain what having zero items means.
- **Footer:** The footer displays a muted note on the left whenever parts of the card remain outside the popup ("Formulas and numbers are wired on the card."), paired with the accent **Done** button on the right.
- **Immediate live editing:** Every change saves and recalculates immediately through `processEdited` (including type reconciliation) and integrates directly into undo history, with no Apply button. Column selectors read available columns from input shape (`useFeedShape`) so dropdowns populate even before the first compute pass.
- **Phone and touch responsiveness:**
  - Below 640px width, the popup spans viewport width minus 20px, and every row stacks its control below its label uniformly (preventing ragged mixes of side-by-side and wrapped rows).
  - On coarse touch pointers, controls reuse established touch dimensions from existing popups rather than introducing custom sizes: segments, selects, inputs, and **Add Condition** match the table popup's 30px pill height with desktop font sizing, remove `×` buttons match Pivot chips (24px), and **Done** matches the Pivot editor (13px text, 9px by 16px padding).

## The columns popup

The columns popup (author, 2026-12-23: "distribution plan card looks quite hefty. evaluate for use of pop-up UI") is shared by Distribution Plan and Reorder Planner. It is built from what the card already declares, so a card takes it by drawing `TableColumns` and nothing else.

- **On the card:** a folded Columns section holds the column-name sockets, closed even when some are set, since the list says so. Below it are the Edit Columns button and a line for each column that isn't the usual one, so a table with the usual names adds no lines.
- **In the popup:** a section per table in the order of the card's `columnPickers`, titled with the table's socket label, and a row per column with its socket help. The control is a dropdown of the table's columns, its empty choice the usual name the field falls back to, or "None".
- **Lists of columns:** a picker with `only` names a type, and its list shows every column of that type as a switch (Non-item columns: every number column).
- **A missing column says so:** where the table has no column by the name the row reads, the help line asks for another. Until a table is connected its rows dim under a line saying to connect it.

## A new one

Adding a configuration popup to a new card requires creating a transient store via `createValueStore` (registered as a sanctioned single-open-popup store in `sourceInvariants.test.ts`), mounting the popup in `App.tsx` and `NodeShowcase.tsx`, building its UI from `RulesPopup`, rendering the card's summary lines keyed to the store's version, and adding the popup to the file list at the top of this spec. Each card's own spec documents what its settings compute; this spec governs how they are presented.
