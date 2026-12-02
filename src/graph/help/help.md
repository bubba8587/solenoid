<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
# Help

Tooltips and the Socket Legend cover individual nodes and sockets. This guide covers canvas workflows, formulas, schedules, cards, and shortcuts.

## Selecting

Shift-drag on empty canvas to draw a free-form **lasso**. Like AutoCAD, the drawing direction chooses the selection rule:

- **Clockwise** is a *crossing* selection (dashed outline) that selects every item the loop touches.
- **Counter-clockwise** is a *window* selection (solid outline) that selects only items fully enclosed.

On touch devices, **Touch select** draws the same lasso with a finger.

## Connections

Most inputs provide both an inline field and a socket; a connected cable overrides the inline field. Sockets connect only when their types are compatible; use a **Cast** node to convert between families.

Deleting a single-input, single-output pass-through node leaves a dashed **ghost cable** so you can splice the chain back together in one step. **Shift-drag** a node to constrain movement to one axis.

## Conduits, groups, and standoffs

- A **Group** is a tinted frame around related nodes. When collapsed, it displays its live readouts and docks crossing cables onto edge pills so a sub-calculation behaves like a single summary box.
- A **Conduit** bundles up to eight cables into a single wide **ribbon**. **Extend** continues the ribbon to another Conduit further down the canvas.
- A **Standoff** holds two items at a fixed offset while you rearrange surrounding nodes, and can be edited or removed at any time.
- A **Note** is a markdown card on the canvas. Starting it with a `---`-fenced YAML block turns each `key: value` pair into a typed output socket, letting the Note serve as a named constants block.

## Reading a graph

- **Pin** docks a node's live value in the top pin strip; selecting a pin centers the canvas on that node.
- Failed calculations highlight the readout in red with a standard error code (`#DIV/0!`, `#N/A`, `#SHAPE!`, `#UNIT!`). Errors propagate downstream so you can trace any red readout back to its origin. Catch errors with **IFERROR**, **IFNA**, or **Type Check**.

## Units and formatting

A **Format Controller** docks beside a socket to control display formatting (decimals, significant figures, percent, date style) and **units**. Currency is a unit rather than a number format, so `$1,234.50` combines two decimals with US dollars. Display formatting propagates through pass-through nodes and unit-preserving operations (such as adding percentages) and resets after operations that change meaning (such as multiplication). Units belong to the value itself; use **Convert** to rescale between units such as `°C` and `°F` or miles and kilometers. Open the **Unit Flow** example to see this in action.

## Formulas

The **Expression** node parses a formula such as `a * b + 1` and turns each variable into an input socket. It supports Excel functions, broadcasts over lists and matrices, and recognizes `pi`, `tau`, `e`, and `phi`. **MAP**, **BYROW**, **BYCOL**, **REDUCE**, and **SCAN** apply a formula across collections, and **LAMBDA** packages a reusable formula for any of them.

Formulas do not accept Frames directly. For row-by-row table math, add an **Fx** column in **Frame Input** or use **Computed Column**. Inside a computed column, `@Price` references the current row's `Price` and bare `Price` references the whole column, matching Excel table syntax.

## Recalculation

Calculations update automatically as inputs change. Volatile nodes (random generators, `TODAY`, `NOW`, `UUID`) hold their current value until you trigger their refresh button or press **F9** to refresh all volatile nodes. For large graphs, switch to **Calculate ▸ Manual** and press **F9** to recalculate on demand.

## Saving

Every document autosaves locally and restores on reopen. **Save** and **Open** read and write `.json` graph files (native files on desktop; download and upload in the browser). Opening a file or an example adds it as a new document tab. Files from incompatible save-format versions cannot be opened.

## Coming from Excel

| In Excel | In Solenoid |
|---|---|
| `=A1*B1` filled down a column | One **Arithmetic** or **Expression** node; pass a List and it broadcasts element-wise. |
| `{=array formula}` (Ctrl+Shift+Enter) | Built in. Every node broadcasts over Lists automatically. |
| `=SUMIF` / `=AVERAGEIF` / `=COUNTIF` | **SUMIFS**, or **Filter** into **Aggregate** (`SUM`, `AVERAGE`, `COUNT`). |
| `=VLOOKUP` / `=INDEX(MATCH())` | **XLOOKUP**, or **Get Column** with **INDEX**. |
| PivotTable | **PIVOTBY** (or **GROUPBY** for row keys only). |
| `=IFERROR(x, fallback)` | **IFERROR** for errors, or **Fill** for blanks. |
| Nested `=IF(…, IF(…))` | **IFS** or **SWITCH** with as many cases as needed. |
| Power Query join / append / unpivot | **Join**, **Append**, and **Unpivot**. |

## Plans

**Schedule** reads a table of tasks. The first text column supplies task names, the first number column supplies duration in days (blank or `0` is a milestone), and **Predecessors** holds either a list of predecessor task names or a nested table with columns `Predecessor` (or `Task`), `Type` (`FS`, `SS`, `FF`, or `SF`), `Lag`, and `Elapsed`. A row whose `Tasks` cell holds a nested table acts as a summary of those child tasks. Optional columns:

| Column | Effect |
|---|---|
| Start, Finish | Constrains start no earlier than a date, or caps finish and reports negative float |
| Deadline | Flags late completion |
| Manual | Pins a task to fixed dates |
| Complete | Percent complete (`0` to `100`) |
| Project | Groups the Gantt chart into sections |
| ALAP | Schedules a task as late as possible |
| Actual start | Date work actually began |
| Elapsed | Counts calendar days including weekends |
| Weekend, Hours, Holidays | Per-task working calendar |
| Work, Units | Effort hours and assigned capacity; derives Duration when blank |
| Resource | Assigned resource, used for the resource histogram |
| Active | `FALSE` keeps the row visible without scheduling dates |
| Repeat, Every | Recurring task (`N` occurrences, `k` days apart) |

**Gantt** reads layout options from a semicolon-separated `key=value` string:

| Key | Values |
|---|---|
| zoom | `day`, `week`, `month`, `quarter`, `year`, `fit` |
| tiers | `1` or `2` header rows |
| window | Two dates, such as `1-Jun,31-Aug`, framing the visible timeline |
| collapse | Collapse nesting below this depth |
| columns | `name`, `start`, `finish`, `duration`, `float`, `complete`, `predecessors` |
| layout | `gantt`, or `calendar` for a month grid |
| fit | `page` fits the full schedule to one export width |
| week | `iso` or `us` |
| fiscal_start | Starting month (`1` to `12`) of the fiscal year |
| critical, baseline, arrows, today, status, weekends, labels, histogram, minutes, group_by | `on` or `off` |

Standard chart options such as `title` and `fontsize` also apply.

## Cards

Every Frame popup includes a **Cards** view, and the **Cards** node renders the same layout on the canvas. Columns map to card slots by name, type, and content:

| Part | Matches |
|---|---|
| Picture | Text containing `data:image` data URLs (web image URLs remain plain text) |
| Key | Unique IDs: columns named `ID`, `SKU`, `Code`, or `#`, ending in `ID`, `Number`, or `No`, codes like `SO-1042`, or a first column counting `1, 2, 3` |
| Title | Paired `First Name` and `Last Name`, or the most name-like text column (`Name`, `Title`, `Product`, `Customer`) |
| Subtitle | Next short text column, then the first date (`Start` + `End` combine into a range; otherwise a `Year` column) |
| Headline | A number named like `Total`, `Amount`, `Sales`, or `Price`, else a currency column, else the rightmost number |
| Chips | Repeating short text, a column styled as Chip, or comma-separated `Tags`, `Skills`, or `Categories` |
| Swatches | Hex colors such as `#d94f3d` |
| Stars | `Rating` or `Stars` (`0` to `5`) |
| Bars | Percent-formatted numbers, or columns named like `Progress`, `Completion`, or `Usage` (`0`–`1` or `0`–`100`) |
| Checks | Boolean columns |
| Notes | Long text, or columns named `Notes`, `Description`, `Comments`, or `Bio` |
| Fields | All remaining columns, in column order |

Blank cells are omitted from the card.

To customize card layout, edit **Card Layout** under a Frame Input's Advanced section or set **Layout** on the **Cards** node. Layout uses Form syntax: `#Name | Rating` places `Name` in the heading with `Rating` beside it, and each following line defines a row of fields. The slot rules above still style each field. **Suggest** inside an empty layout field generates a starting layout from your data, and Forms with no custom layout use that same suggestion.

## Keyboard

Single-key shortcuts apply whenever no text field has focus.

| | |
|---|---|
| **A** | Add a node at the cursor |
| **N** | Show or hide the Navigator |
| **Enter** | Open the Command Palette |
| **G** | Group the selection |
| **T** / **C** | Tidy (auto-arrange) / Cleanup (tidy, collapse, fit) |
| **E** / **F** | Expand or collapse groups / fit a group to its members |
| **[** **]** | Rotate the selected Conduit, Angle Dial, or Standoff |
| **Arrow keys** | Nudge the selection; hold Shift for a larger step |
| **Tab** | Show or hide side panels |
| **Ctrl+Z / Ctrl+Shift+Z** | Undo / redo |
| **Ctrl+C / Ctrl+V** | Copy / paste with connections intact |
| **Ctrl+Shift+G** | Create a Composite from the selection |
| **Ctrl+] / Ctrl+[** | Bring selection forward / send backward (add Shift for front / back) |
| **Ctrl+A / Ctrl+F** | Select all / find a node |
| **Ctrl+S / Ctrl+Shift+S** | Save / Save As |
| **Ctrl+O / Ctrl+Shift+L** | Open / reload document |
| **Ctrl+/ / Ctrl+,** | Function Reference / Settings |
| **F9** | Recalculate volatile nodes |

## Phone and tablet

The app menu provides the same tools on touch screens. **Touch select** draws a lasso with a finger, and **Insert ▸ Add connection…** connects two sockets by choosing them from lists instead of dragging.
