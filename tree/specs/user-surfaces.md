---
aliases: ["User surfaces"]
tags: [spec, hub]
---
<!-- [[A1]] visualGraphCalculator, [[B3]] sameNodeEverywhere, [[C100]] chartIsAValue, [[B20]] mobileFriendly -->

# Spec: User surfaces

Serves [[A1]] visualGraphCalculator, [[B3]] sameNodeEverywhere, [[C100]] chartIsAValue, and [[B20]] mobileFriendly. This spec maps the four surfaces where work happens in Solenoid: the main canvas, composite inner canvases, full-window boards (the Report overlay, the Dashboard board and the World surface), and object popups. It defines each surface's role, how navigation moves between them, what remains consistent across all of them, and which spec owns each subsystem's detailed mechanics.

## The map

The main canvas is the home surface; every other surface opens from it, overlays it, and returns to it.

```mermaid
flowchart TD
    main["Main canvas<br>the document's graph"]
    inner["Composite inner canvas<br>one level per open composite;<br>opens everything the main canvas does"]
    report["Report overlay<br>a Report's source and preview, or a Note"]
    board["Dashboard board<br>a Dashboard's boxes"]
    world["World surface<br>a world's map and years"]
    popups["Object popups<br>Table, Cube and chart popups"]
    hud["HUD column<br>pins, alerts, problems, comments"]

    main <-->|"Edit contents / breadcrumb, Escape"| inner
    main -->|"the Document chip"| report
    main -->|"Open Dashboard"| board
    main -->|"Open World"| world
    main -->|"a chip, or a Display's expand button"| popups
    report -->|"a chip in the preview"| popups
    popups -->|"Go to Source"| main
    popups -->|"Pin to HUD"| hud
```

| Surface | What happens there | Opens from | Closes or leaves by | Owning specs |
|---|---|---|---|---|
| Main canvas | Users build and run the graph by placing nodes, wiring cables, and reading results on cards. | Opening a document | Switching documents | [[react-flow-surface-contract]], [[layout-chrome]] |
| Composite inner canvas | Users build the subgraph inside a Composite node using the same canvas surface. | Edit contents on a Composite node's card or its context menu | Clicking a breadcrumb level, or pressing Escape to step up one level | [[composite-drill-in-mount-lifecycle]], [[composite-nodes]] |
| Report overlay | Users write a Report node's Knap template and read its rendered document, or read a Note node. | The Document chip on a Report or Note node | Pressing Escape, clicking the close button, or clicking the backdrop | [[reports-and-notes#The overlay]] |
| Dashboard board | Users read a Dashboard node's inputs as a grid of boxes and arrange that layout. | Open Dashboard on a Dashboard node's card | Pressing Escape (after any open menu, rename, expanded box, or edit), clicking Close, or clicking Caused by on an error box to fly to its origin | [[dashboards-and-html-pages#Dashboards]] |
| World surface | Users explore a world's map and years, and paint its land. | Open World on a Hex World or World Map card | Pressing Escape or clicking Close | [[worldbuilding-pack#The World surface]] |
| Object popups | Users inspect an object at full size and edit a literal source node's object. | An object chip, or a Display node's expand button | Pressing Escape, clicking the close button, or clicking the dimmed overlay | [[table-popup]], [[chart-figures#Surfaces and sizing]] |

## What covers what

- The surfaces stack in a fixed z-order, with exact layer values defined in [[layout-chrome#The z-index ladder]] and [[table-popup#The popup shell]].
- A full-window board or composite inner canvas covers only the main canvas region, so the Header, the Navigator, and the surrounding bars remain visible around it.
- Object popups layer above every full-window surface, so a popup opened from inside a Report or a composite drill-in appears on top.
- Docking a Report shrinks the canvas region instead of covering it ([[layout-chrome#Push or overlay: how the pieces interact]]).
- While a full-window surface covers the canvas, the hidden canvas pauses painting ([[html-in-canvas]] § The GPU texture budget).

```mermaid
block-beta
    columns 3
    a["transient context menus"]:3
    b["object popups"]:3
    c["Report overlay, Dashboard board, World surface, Function Reference"]:3
    d["app chrome: the Header, the Navigator, the HUD column, the bottom bar"]:3
    e["composite inner canvas (covers the canvas region only)"]:3
    f["main canvas"]:3
```

## One object, every surface

An object (a number, list, Frame, Cube, chart, or document) looks identical wherever it appears because every surface draws it with the same shared renderers: chips, chart figures, and the value renderer shared by Reports and Dashboards ([[B3]] sameNodeEverywhere, [[C100]] chartIsAValue).

```mermaid
flowchart LR
    obj(["an object on a cable"])
    obj --> card["a node card's value box,<br>as a chip when collapsed"]
    obj --> display["a Display node,<br>drawn at the card's size"]
    obj --> peek["the value peek,<br>hovering an output socket"]
    obj --> embed["a Report embed"]
    obj --> box["a Dashboard box"]
    obj --> popup["an object popup,<br>at full size"]
    obj --> pin["a HUD pin"]
```

- A number takes its display format from a Format Controller on every surface, and no surface adds a competing format of its own ([[format-model]], [[C118]] formatTravelsWithValue). The documented exceptions still apply: a Constant card and chart axis ticks keep their own formatting rules, and a source card such as Value Input sets its own value format.
- A chart retains its interactive controls on every surface: a Record pages on a Display node, in a Dashboard box, and in the chart popup alike, and a Choice Ladder accepts actions on both a Display node and a Dashboard box ([[chart-figures#Surfaces and sizing]]).
- An error displays its code and message on every surface. When an error's origin is known, both a Report's card and a Dashboard box offer a link that flies to the producing node ([[error-values]], [[dashboards-and-html-pages#A box]]).

## The main canvas

The main canvas hosts the document's graph: node cards on a dot grid, cables between sockets, groups around cards, Conduits that bundle cables, standoffs that hold spacing, and drawn arrows for annotation. Because results appear directly on the cards, most work stays on this surface. React Flow renders the canvas over the graph model in the Rust core, with ownership split as specified in [[react-flow-surface-contract]].

App chrome frames the canvas as mapped in [[layout-chrome]]: the Header (the menu bar and top bar), the Navigator on the left, the Zoom pill at the top right, the HUD column below the Zoom pill, the minimap at the bottom right, and the bottom bar on phones. A tablet runs the desktop chrome with touch gestures, and a phone in landscape mode runs a scaled-down tablet layout.

| Topic | Spec |
|---|---|
| React Flow ownership, sockets, cables, selection, shortcuts, copy and paste, and undo | [[react-flow-surface-contract]] |
| Mouse, pen, and touch gestures and gesture precedence | [[pointer-gestures]], [[touch-gestures]] |
| Placing a node | [[add-menu]] |
| Running commands by name and using the AI assistant | [[command-palette]] |
| The Navigator: documents and the active level's outline | [[outline-panel]], [[workspace-tree]] |
| Expanding and collapsing groups | [[group-expand-push]], [[group-collapse]] |
| Tidy, Cleanup, and standoffs | [[auto-arrange-tidy]], [[standoffs]] |
| Cable rendering, Conduits, and drawn arrows | [[cable-rendering-knobs]], [[conduit-lane-faces]], [[drawn-cables]] |
| Cards whose content resizes | [[resizable-content-nodes]] |
| Drawing large graphs as cached images during movement | [[html-in-canvas]] |
| Pins, alerts, problems, and comments in the HUD column | [[alert-node-alerts-hud#The HUD column]] |
| Accent colors, palettes, and light or dark mode | [[palette-and-theme]] |
| Presentation mode: the canvas as slides with chrome hidden | [[layout-chrome#Push or overlay: how the pieces interact]] |

## Composite inner canvases

A Composite node contains an internal subgraph. Choosing Edit contents opens that subgraph as a full canvas over the main canvas, and opening a nested Composite node pushes another level onto the stack. The breadcrumb at the top left lists every open level and jumps back to any ancestor, while Escape steps up one level. The inner canvas uses the same surface, gestures, menus, shortcuts, and node cards as the main canvas ([[B3]] sameNodeEverywhere), differing only in where edits land, which undo history responds, and how Escape and Delete behave ([[react-flow-surface-contract#One surface for both canvases]]).

```mermaid
flowchart LR
    m["Main canvas"] -->|"Edit contents"| l1["Level 1:<br>a composite's subgraph"]
    l1 -->|"Edit contents on a<br>composite inside"| l2["Level 2"]
    l2 -->|"Escape"| l1
    l2 -->|"a crumb"| m
    l1 -->|"Escape"| m
```

- The strip below the breadcrumb holds buttons for adding input and output ports, and the run-mode panel below it mirrors the outer Composite card's run controls (Single run, Scenarios, Goal Seek, Monte Carlo, and other modes) ([[composite-drill-in-mount-lifecycle#Drill-in chrome]], [[composite-nodes#Run modes]]). On phones, the port buttons move to the bottom bar.
- The Navigator remains open, lists the active level's cards, and steps back up levels the same way the breadcrumb does ([[outline-panel#Composites]]).
- Workspace chrome targets whichever level is currently active: Tidy, Cleanup, selection, and the touch delete button all operate on the open inner canvas ([[composite-drill-in-mount-lifecycle#Opening a level]]).
- Edits made inside a composite propagate outward when the level closes by triggering a recompute from the outer Composite node on the main canvas ([[composite-drill-in-mount-lifecycle#Leaving a level]], [[composite-nodes#Edits inside and how they reach the outside]]).

## Reports and Dashboards

Two full-window surfaces present graph results for reading and layout. Both cover the canvas region beneath the Header and render wired values through the same shared value renderer ([[reports-and-notes#On-screen rendering of the span]]).

- **Report overlay:** The Report overlay opens from the Document chip on a Report or Note node. On a Report node, it provides a source pane for the Knap template alongside a live preview pane rendered against the latest values (side by side on wide screens, or as Draft and Preview tabs on narrow screens), and it can dock to the right of the canvas so the graph remains visible while editing. On a Note node, the overlay opens as a read-only view; when a Records object is wired into a Report node, the preview pages through one rendered document per record ([[reports-and-notes#The overlay]], [[reports-and-notes#What an author types]]).
- **Dashboard board:** The Dashboard board opens from Open Dashboard on a Dashboard node's card. It arranges the node's wired inputs into a grid of boxes defined with the Record figure's layout grammar, scaling numbers as hero figures, fitting charts to their boxes, and scrolling Frames or documents inside their boxes. Any box can expand to fill the board, Edit Layout rearranges the grid, and narrow screens stack boxes in reading order ([[dashboards-and-html-pages#Dashboards]]).
- **Exporting documents:** Rendered documents can also leave Solenoid: Write to Obsidian saves a document into a vault note, and webpage export saves it as a standalone page ([[reports-and-notes#Write to Obsidian]], [[reports-and-notes#Webpage export]]).

```mermaid
flowchart LR
    vals["values wired in"] --> rep["Report node"] --> doc["a rendered document:<br>the Document chip, the overlay,<br>Write to Obsidian, webpage export"]
    vals --> dash["Dashboard node"] --> grid["the board:<br>a grid of boxes"]
```

## Object popups

An object popup displays a single object at full size. It opens from the object's chip or from a Display node's expand button rather than from the producing node directly, and the opener chooses the popup based on the object's kind ([[table-popup#The store and the openers]]).

```mermaid
flowchart LR
    from["a chip, or a Display's<br>expand button"] --> kind{"the object's kind"}
    kind -->|"a list, a matrix, a Frame"| table["Table popup:<br>Grid, CSV, Cards, Form,<br>Pivot and Profile views"]
    kind -->|"a Cube"| cube["Cube popup"]
    kind -->|"a chart"| chart["chart popup:<br>the figure at full size,<br>Record paging, Gantt rows"]
    kind -->|"a number or text"| none["no popup:<br>the card shows it whole"]
```

- **Table popup:** The Table popup views and edits lists, tables (matrices), and Frames as a grid, CSV text, cards, a one-record form, a pivot table for a Pivot node's output, or a column dashboard for a Describe node's output ([[table-popup]], [[table-popup#The Pivot view]]). For literal source nodes such as Frame Input, the Table popup acts as the editor, and Save writes changes back to the node ([[literal-input-editors]], [[table-popup#Modes and what Save writes back]]).
- **Cube popup:** The Cube popup drills into a Cube one level at a time and edits a Cube Input node's value ([[table-popup#The Cube popup]]).
- **Chart popup:** The chart popup renders a chart object at full window size, supports keyboard paging for Record figures, and copies Gantt figures as SVG ([[chart-figures#Surfaces and sizing]]).
- **Shared popup shell:** Every object popup shares one shell with a header matching the source node's accent and group framing, an overflow menu containing Go to Source and Pin to HUD, a resize grip, and uniform close controls ([[table-popup#The popup shell]]).
- **Node editor windows:** Windowed node editors—the Formula, Script, and pivot-field editors—reuse the same popup shell and follow the component rules in [[components]].
- **Value peek:** Hovering an output socket opens a value peek, a tooltip-sized read-only Display of the socket's object; it acts as a hover preview rather than a full popup ([[table-popup#The example hint and the value peek]]).

## What stays the same everywhere

- **Same node everywhere:** Every node card looks and behaves identically on the main canvas, inside a composite, and in website scenes, and the Obsidian plugin renders Solenoid values with the app's own chips ([[B3]] sameNodeEverywhere, [[obsidian-plugin]]).
- **Same object rendering:** Every surface draws an object through the shared renderers and preserves the display format set by its Format Controller.
- **Consistent Escape behavior:** Pressing Escape always backs out one step, closing the topmost popup, menu, or board, or stepping up one level from a composite inner canvas.
- **Full touch support:** Every surface supports touch gestures and the on-screen keyboard alongside mouse and keyboard input ([[B20]] mobileFriendly, [[touch-gestures]], [[layout-chrome#Mobile]]).
- **Explicit text commit:** Typed edits commit on Enter or click-away on both cards and popup cells rather than on every keystroke. In a Report's source pane, where Enter inserts a newline, edits commit on click-away, closing the overlay, or switching to Preview ([[B19]] spreadsheetHabits).

## Spec map

```mermaid
mindmap
  root((User surfaces))
    Main canvas
      react-flow-surface-contract
      layout-chrome
      pointer-gestures and touch-gestures
      add-menu and command-palette
      outline-panel and workspace-tree
      groups, Tidy, standoffs, cables
      alert-node-alerts-hud
    Composite inner canvas
      composite-drill-in-mount-lifecycle
      composite-nodes
    Reports and Dashboards
      reports-and-notes
      chart-figures
    Object popups
      table-popup
      literal-input-editors
      chart-figures
```
