<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
## Connection rules

The ladder above defines shape compatibility. Its boundary rules are:

- A **combo** (split-square) socket can feed a scalar input of its own family, because it may hold a single value. A plain List cannot; extract an element with **INDEX** instead.
- A **Frame** output connects only to Frame, Cube, or hollow-ring inputs. A matrix input would drop its column names and types, so **Get Column** and **Split Frame** take the pieces out on purpose.
- A **Cube** output connects only to Cube or hollow-ring inputs so nesting is never dropped silently. Use **Unnest** to flatten a Cube into a Frame. Going the other way, any data value can become a Cube cell.
- **LAMBDA**, **Chart**, and **Document** sockets are non-data types. Each connects only to its own kind or to a hollow ring.
- Gray **wildcard** sockets still enforce shape: a gray List socket refuses a Frame. The **hollow ring** accepts any value, including LAMBDAs, Charts, and Documents.

## Value conversion on arrival

When a connection delivers a value to an input, the input reshapes it without modifying the upstream output:

- A scalar feeding a List input becomes a one-item list; feeding a Matrix, Frame, or Cube input, it becomes a 1×1 container.
- A **List feeding a 2-D input becomes a single row**. Use **TRANSPOSE** first when you need a column.
- A one-item List feeding a scalar or combo input unwraps to that single value. A multi-item List feeding a numeric scalar input produces `#SHAPE!`.
- A Matrix feeding a Frame input receives default column names (`Col1`, `Col2`, …).
- **Boolean and Numeric values** convert automatically in either direction.
- Blanks stay **null** (missing, distinct from zero). Aggregates skip nulls, Filter drops them (or selects them with **is blank**), and Fill replaces them.
- Errors such as `#DIV/0!` and `#N/A` propagate unchanged through every socket so you can trace any error directly back to its source.

When disconnected, Text, Date, and Boolean List inputs accept comma-separated entries directly. Any entry that fails to parse becomes null while preserving its position.

List Input, Table Input, and Frame Input preserve your raw text as entered. Stray non-numeric entries or blank rows remain editable in the source text while the output coerces blanks to null and unparseable values to `NaN`.

## Type adoption

Some inputs **adopt** the type of the connected source and revert when disconnected. A hollow ring adopts the incoming type exactly. A gray List or Matrix input keeps its shape rung and adopts only the incoming family: connecting a number to a gray List input makes it a numeric List socket, so it still refuses a Frame. Adopted types are recomputed on load, paste, and drill-in rather than saved. Pass-through nodes such as Display, IF, Conduit lanes, and INDEX inherit their output type from their input.

Changing a socket's type in place (such as changing a **Cast** target, a **Get Column** type, or a Note's frontmatter) disconnects any cable that is no longer compatible.

## Why a connection is refused

A cable will not connect if the canvas is **locked**, if it would connect a node **to itself**, if the **connection already exists**, if the **types are incompatible**, or if two Format Controllers specify **conflicting units**. Dragging refuses silently; the connection dialog displays the exact mismatch (for example, `Incompatible types: Date → Number`).

To resolve a type mismatch:

- **Different family** (such as Date into Number): insert a **Cast** node. Only Boolean and Number bridge automatically.
- **Higher rank than the input** (such as a List into a scalar, or a Matrix into a List): narrow it with **INDEX**, **Get Column**, or **TOROW**.
- **Container into a simpler shape** (such as a Cube into a Frame, or a Frame into a Matrix): use **Unnest**, **Split Frame**, or **Get Column**.

With **Quick-wire** enabled in Settings, dropping a cable on empty canvas opens the Add Node menu with incompatible nodes dimmed and connects the chosen node to its first compatible input.

## Display and formatting by socket type

**Display.** Socket type determines how values render and which accent color a chip uses. For example, a Date socket always formats its values as calendar dates according to the active date style.

**Format Controller.** A Format Controller shows controls matching its socket's family. Frame, Cube, LAMBDA, Chart, Document, and gray List or combo sockets offer no format controls.

## Units

A unit belongs to the **value**, not to a node or a cable. Set a unit where a value originates using a **Format Controller**, a Frame column's unit picker, or **Convert**. Units carry forward through pass-through nodes (selectors, Displays, reshapes) and propagate through calculations using dimensional arithmetic: `m × m` produces `m²`, `km ÷ h` produces a speed, and `10 m ÷ 2 m` cancels to a dimensionless **ratio** (`5:1`).

Because the unit travels with the value, a downstream Format Controller displays an incoming unit as **locked** and cannot relabel it. Use **Convert** to rescale a value into another unit.

Adding incompatible dimensions produces `#UNIT!` (for example, meters plus seconds). A plain unitless number adapts to the other operand's display unit: `$5 + 3` equals `$8`, and `SUM(5 km, 3)` equals `8 km`.

Unit granularity matches each container:

| Container | Unit granularity | Reason |
|---|---|---|
| Scalar | Single value | One value, one unit |
| List | **Per item** | Items can carry different units, such as `[$120, 4 kg]` |
| Matrix | **Whole grid** | Matrices are homogeneous |
| Frame | **Per column** | Each column is homogeneous, and headers like `Speed (km/h)` lock the column unit |
| Cube | Per cell | Cube cells can hold heterogeneous values |

Aggregating mixed units (such as `SUM` over `[$120, 4 kg]`) produces `#UNIT!`. Reshaping a matrix preserves its unit; stacking preserves the unit only when all inputs agree. Matrix algebra (`MMULT`, `MINVERSE`) drops units.

Two special cases apply:

- **Currencies** share one dimension but never mix codes (`$5 + €5` produces `#UNIT!`, since Solenoid does not assume exchange rates).
- **Custom units** typed into a Format Controller (such as `widgets`) form their own dimension: `widgets ÷ s` renders as `widgets/s`, and `widgets` add only to `widgets`.

Number **formatting** (decimals, percent, thousands separators, `K/M/B`) changes only how a value is displayed, never the underlying value. Unlike units, display formatting can be overridden freely downstream.
