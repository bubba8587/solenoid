---
aliases: ["Outline panel"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator, [[C52]] visibleSelection, [[C77]] compositeIsSubgraph -->

# Spec: Outline panel

Serves [[A1]] visualGraphCalculator (focusing a node) and follows [[C52]] visibleSelection. This spec defines the Outline section of the Navigator: how it lists, filters, sorts, and navigates nodes across the main canvas and drilled-in composites.

The Outline is the Navigator's lower section, listing every node on the open level (either the main canvas or the currently drilled-in composite) while mirroring group membership and collapse state. The Files section above it, along with how both sections share the pane, is covered in [[workspace-tree]]. Format Controllers are excluded from the Outline entirely.

- **File:** The Outline panel is implemented in `OutlinePanel.tsx`.

## The list

- **Tree view:** When no search query or filter is active, the Outline renders as a tree showing top-level nodes and each expanded group's members below it. Each nesting level indents by 18 px (one icon slot), aligning a member's dot directly below its group's label.
- **Flat list on search or filter:** Entering a search query or enabling a filter switches the Outline to a flat list. A search query matches both the node's display label and its catalog name (`nodeName`, the same string shown in the card's hover hint).
- **Filter and sort menu:** Filtering and sorting controls are combined in a single menu behind the funnel icon inside the search field (beside the every-document globe), saving vertical space in the panel. The menu provides Inputs and Displays toggles followed by Position and A–Z sort options. When a filter is active, the funnel icon uses the accent color and the search field's placeholder names the active filter (for example, `"Search inputs…"`).
- **Inputs and Displays filters:** The Displays filter matches display nodes, and the Inputs filter matches any node that acts as a source by either criterion:
  - The node has no input sockets and at least one output socket, so it qualifies before being wired.
  - The node has no cables wired into its inputs while its output is wired onward; wiring any input immediately removes it from this filter.
- **Sorting:** The Outline sorts rows by Position (default) or Alphabetical order, persisting the choice under `solenoid.navSort`. Position sort reads top to bottom in 120-world-unit horizontal bands and then left to right, using a wide band so small vertical offsets do not reshuffle the order. Alphabetical sort compares display names numerically and case-insensitively.
- **Group row styling:** A group row displays as a container using its own color as a 24% tint fill inside a full 1 px border at 55% opacity, without an accent stripe. The border is drawn as an inset shadow so group rows match node rows in height.
- **Alignment:** Every control box is inset one gutter from the panel edge, and all text and icons are inset one pad inside their box. A node's status dot is centered within the chevron slot so group labels and node labels share a single left column.

## Composites

- **Following the drill-in:** The Outline reads the active graph via `getActiveEditor`, so drilling into a composite switches the list to that composite's nodes. A level breadcrumb row above the search field shows the current path (Canvas › Outer › Inner), and clicking Canvas or any ancestor name backs out via `compositeEditorStore.drillTo` (registered by the mounted drill-in so exited levels settle properly). On desktop, the drill-in breadcrumb strip and its run controls shift right of the open Navigator panel; on mobile, the Navigator sheet covers the strip and the Outline's level row replaces it.
- **Expanding composites inline:** A composite row can expand inline to reveal the nodes inside it at any depth, replacing its dot with a chevron in the composite's own color. This fold state is tracked per session and per panel because composites have no canvas-level fold state. Expanding a composite whose internals have not yet loaded triggers loading them. A group inside a closed composite lists its members underneath it and cannot be collapsed or expanded from the Outline.
- **Opening a nested node:** Double-clicking a node inside a composite, pressing Enter on it, or tapping it on mobile drills down level by level, waiting for each level to mount before selecting and centering the target node. Pressing Space or using multi-select clicks skips nested rows because those nodes are not on the currently open level.
- **Searching across depths:** When a search query is active, the flat list includes matching nodes inside composites at every depth, displaying each nested node's path beside it (Outer › Inner). The section header count continues to reflect only the open level.
- **Refresh indicators:** Under manual calculation modes ([[C23]] calcModes), a held composite waiting for Refresh displays the card's hollow warning ring at the right end of its row. A composite containing a waiting composite at any deeper level displays a smaller dot so folded rows still indicate stale inner state. Only the Navigator shows this inner indicator; the outer card on the canvas omits it.

```mermaid
flowchart TD
    row["a card's row inside<br>Outer › Inner"] -->|"double click, Enter, tap"| d1["drill into Outer"]
    d1 --> w1["wait for Outer to mount"]
    w1 --> d2["drill into Inner"]
    d2 --> w2["wait for Inner to mount"]
    w2 --> f["select and center the card"]
```

## Keeping current

While open, the Outline panel polls the active graph every 300 ms and re-renders only when an order-sensitive signature of its rows changes (including composite Refresh state). This ensures that a Position re-sort after a node moves appears within one poll cycle. Per-row connection lists subscribe separately to `connectionVersionStore` because the row signature ignores connections.

## Acting on rows

- **Single click:** A plain click on a row does nothing on desktop, preventing unexpected camera jumps.
- **Double click:** Double-clicking a row selects the node and pans the camera to center it via `focusNode`, reading its bounds through `measuredBox` ([[auto-arrange-tidy#Size reads]]) so a collapsed group centers on its visible card.
- **Multi-selection:** Ctrl/Cmd-clicking toggles a row in the selection and Shift-clicking selects a range without recentering the camera. On touch devices in select mode, tapping rows accumulates the selection the same way.
- **Mobile tap:** On mobile, a plain tap selects the node and pans to it immediately because mobile devices have no double-click gesture.
- **Search shortcut:** Pressing Ctrl+F or Cmd+F (without Shift) opens the Navigator panel and focuses the Outline search field, except when a modal is open (`keyUnderModal`), which prevents the search field from stealing focus behind the modal.
- **Keyboard navigation:** The Outline is an ARIA tree with roving tabindex, sharing its keybindings with the Files tree ([[workspace-tree#The pane]]). Up, Down, Home, and End move focus; Right expands a folded group or moves into it; Left collapses an expanded group or moves out to its parent group (folding applies only in the unfiltered tree); Enter selects and centers the row like a double-click; Space toggles selection on the row; and pressing letter keys jumps to matching rows. Keys handled by the Outline stop propagating so arrow keys never also nudge selected nodes on the canvas.
- **Collapse all:** The header's collapse-all button toggles every group through `setGroupsCollapsed`, ensuring the expand push and restore passes run. Its glyph switches to show the next action: converging arrows to collapse, or diverging arrows to expand.

## Layout

While open, the Outline panel sets `body.solenoid-nav-open`, shifting bottom-left floating toolbars right so they clear the panel. Its placement relative to the rest of the app chrome is defined in [[layout-chrome]].
