<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
# Help

## Canvas and selection

- **Lasso selection:** Shift-drag on empty canvas to draw a lasso. Drawing **clockwise** is a crossing selection (dashed outline, selects everything touched); **counter-clockwise** is a window selection (solid outline, selects only items fully enclosed).
- **Axis lock:** **Shift-drag** a node to constrain movement to one axis.
- **Ghost cables:** Deleting a single-input, single-output pass-through node leaves a dashed ghost cable so you can splice the chain back together in one step.
- **Quick-wire:** When enabled in Settings, dropping a cable on empty canvas opens the Add Node menu with incompatible nodes dimmed and connects the chosen node's first compatible input.
- **Touch devices:** **Touch select** draws the same directional lasso with a finger, and **Insert ▸ Add connection…** connects sockets from lists instead of dragging.

## Organizing a graph

- **Group (`G`):** A tinted frame around related nodes. Collapsed, it displays its live readouts and docks crossing cables onto edge pills so a sub-calculation acts as one summary card.
- **Composite (`Ctrl+Shift+G`):** Packages a selected subgraph into a reusable card with exposed inputs and outputs.
- **Conduit:** Bundles up to eight cables into one wide ribbon. **Extend** continues the ribbon to another Conduit further down the canvas.
- **Standoff:** Holds two items at a fixed offset while you rearrange surrounding nodes.
- **Note frontmatter:** Starting a **Note** with a `---`-fenced YAML block turns each `key: value` pair into a typed output socket, letting the Note act as a named constants block.

## Formulas and table math

- **Expression** parses a formula such as `a * b + 1` and creates an input socket for each variable. It supports Excel functions, broadcasts over lists and matrices, and recognizes `pi`, `tau`, `e`, and `phi`.
- **LAMBDA** packages a reusable formula for **MAP**, **BYROW**, **BYCOL**, **REDUCE**, **SCAN**, **MAKEARRAY**, and computed columns.
- **Row-by-row Frame math:** Formulas do not accept Frames directly. Add an **Fx** column in **Frame Input** or insert a **Computed Column** node. Inside either, `@Price` references the current row's `Price` and bare `Price` references the whole column.

## Calculation modes

| Mode | Behavior |
|---|---|
| **Automatic** | Downstream nodes recompute on every edit (default). |
| **Manual** | Pauses recalculation for large graphs. Press **F9** to run. |
| **Sketch** | Table verbs run on a sample so large datasets stay responsive while building. Press **F9** for an exact full pass. A writing card's **Run** (Write to Obsidian, file sinks) always computes every row. |

Volatile nodes (random generators, `TODAY`, `NOW`, `UUID`) hold their value until refreshed individually or via **F9**.

## Saving

Every document autosaves locally and restores on reopen. **Save** and **Open** read and write `.json` graph files (native files on desktop, download and upload in the browser), and an opened file or example becomes a new document tab. Files from an incompatible save-format version cannot be opened.

## Coming from Excel

| In Excel | In Solenoid |
|---|---|
| `=A1*B1` filled down a column | One **Arithmetic** or **Expression** node; lists broadcast element-wise. |
| `{=array formula}` | Built in. Nodes broadcast over Lists automatically. |
| `=SUMIF` / `=AVERAGEIF` / `=COUNTIF` | **SUMIFS**, or **Filter** into **Aggregate** (`SUM`, `AVERAGE`, `COUNT`). |
| `=VLOOKUP` / `=INDEX(MATCH())` | **XLOOKUP**, or **Get Column** with **INDEX**. |
| PivotTable | **PIVOTBY** (or **GROUPBY** for row keys only). |
| `=IFERROR(x, fallback)` | **IFERROR** for errors, or **Fill** for blanks. |
| Nested `=IF(…, IF(…))` | **IFS** or **SWITCH**. |
| Power Query join / append / unpivot | **Join**, **Append**, and **Unpivot**. |

## Schedule columns

**Schedule** reads a task table. The first text column supplies task names, the first number column supplies duration in days (blank or `0` is a milestone), and **Predecessors** holds a list of predecessor task names or a nested table (`Predecessor` or `Task`, `Type` as `FS`/`SS`/`FF`/`SF`, `Lag`, `Elapsed`). A row whose `Tasks` cell holds a nested table summarizes those child tasks.

| Optional column | Effect |
|---|---|
| `Start`, `Finish` | Constrains start no earlier than a date, or caps finish and reports negative float |
| `Deadline` | Flags late completion |
| `Manual` | Pins a task to fixed dates |
| `Complete` | Percent complete (`0` to `100`) |
| `Project` | Groups the Gantt chart into sections |
| `ALAP` | Schedules as late as possible |
| `Actual start` | Date work actually began |
| `Elapsed` | Counts calendar days including weekends |
| `Weekend`, `Hours`, `Holidays` | Per-task working calendar |
| `Work`, `Units` | Effort hours and assigned capacity; derives Duration when blank |
| `Resource` | Assigned resource for the resource histogram |
| `Active` | `FALSE` keeps the row visible without scheduling dates |
| `Repeat`, `Every` | Recurring task (`N` occurrences, `k` days apart) |

## Cards

Every Frame popup includes a **Cards** view, and the **Cards** node renders the same layout on the canvas. Columns map to card slots by name, type, and content:

| Part | Matches |
|---|---|
| Picture | Text containing `data:image` data URLs (web image URLs stay plain text) |
| Key | Unique IDs: columns named `ID`, `SKU`, `Code`, or `#`, ending in `ID`, `Number`, or `No`, codes like `SO-1042`, or a first column counting `1, 2, 3` |
| Title | Paired `First Name` and `Last Name`, or the most name-like text column (`Name`, `Title`, `Product`, `Customer`) |
| Subtitle | Next short text column, then the first date (`Start` + `End` combine into a range; otherwise a `Year` column) |
| Headline | A number named like `Total`, `Amount`, `Sales`, or `Price`, else a currency column, else the rightmost number |
| Chips | Repeating short text, a column styled as Chip, or comma-separated `Tags`, `Skills`, or `Categories` |
| Swatches | Hex colors such as `#d94f3d` |
| Stars | `Rating` or `Stars` (`0` to `5`) |
| Bars | Percent-formatted numbers, or columns named like `Progress`, `Completion`, or `Usage` (`0` to `1` or `0` to `100`) |
| Checks | Boolean columns |
| Notes | Long text, or columns named `Notes`, `Description`, `Comments`, or `Bio` |
| Fields | All remaining columns, in column order |

Blank cells are omitted from the card.

To customize card layout, edit **Card Layout** under a Frame Input's Advanced section or set **Layout** on the **Cards** node. Layout uses Form syntax: `#Name | Rating` puts `Name` in the heading with `Rating` beside it, and each following line defines a row of fields. The slot rules above still style each field. **Suggest** inside an empty layout field generates a starting layout from your data, and Forms with no custom layout use that same suggestion.
