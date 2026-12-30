<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
## Reshaping on arrival

Connecting into a wider socket reshapes the value at the receiving input without altering the upstream output:

- **Scalar → List / Matrix / Frame / Cube:** becomes a 1-item list or a 1×1 container.
- **List → Matrix / Frame:** becomes a **single row**. Insert **TRANSPOSE** first when you need a column.
- **1-item List → Scalar / Combo:** unwraps to that single value. A multi-item list into a scalar input produces `#SHAPE!`.
- **Matrix → Frame:** receives default column names (`Col1`, `Col2`, …).
- **Blanks** stay `null` (missing, distinct from `0`). Aggregates skip nulls, **Filter** drops them (or keeps them with **is blank**), and **Fill** replaces them.
- **Errors** (`#DIV/0!`, `#N/A`, `#UNIT!`, etc.) propagate unchanged through every socket so you can trace any red readout back to its origin.

Disconnected Text, Date, and Boolean List inputs accept comma-separated entries directly, with double quotes around an entry that holds a comma (`"Dallas, TX", "Austin, TX"`). Spaces around commas don't matter. One pair of quotes comes off an entry, so `""b""` keeps a pair and reads as `"b"`. An entry with both a quote and a comma inside doubles its inner quotes, as in Excel: `"say ""hi"", ok"`. A **List Input** set to Text takes one entry per line instead. Unparseable entries become `null` while keeping their positions. **List Input**, **Table Input**, and **Frame Input** keep your raw source text editable while coercing blanks to `null` and unparseable numbers to `NaN`.

A CSV column of digits that a number would change stays text: ZIP codes with a leading zero (`02134`), IDs too long to hold exactly, and codes like `1E5`. To read one as numbers, pick **Number** for it in the table popup.

## Type adoption

Wildcard inputs adopt the incoming type on connection and revert when disconnected:

- **True Any** (hollow ring) adopts the exact incoming type.
- **Gray List / Matrix** keeps its shape rung and adopts only the family (wiring a number makes it a numeric List, so it still refuses a Frame).
- Pass-through nodes (**Display**, **IF**, **Conduit**, **INDEX**) inherit their output type from their input.

Changing a socket's type in place (for example, a **Cast** target, **Get Column** type, or Note frontmatter) disconnects any cables that are no longer compatible.

## When a connection is refused

A connection is refused when the canvas is locked, it connects a node to itself, the cable already exists, the types are incompatible, or two Format Controllers declare conflicting units. Dragging refuses silently; **Insert ▸ Add connection…** names the exact mismatch.

| Mismatch | Fix |
|---|---|
| Different family (e.g. Date → Number) | **Cast** |
| List → Scalar, or Matrix → List | **INDEX**, **Get Column**, or **TOROW** |
| Frame → Matrix or List | **Split Frame** or **Get Column** |
| Cube → Frame | **Unnest** |

With **Quick-wire** enabled in Settings, dropping a cable on empty canvas opens the Add Node menu filtered to compatible targets and connects the chosen node's first compatible input.

## Units and formatting

Units belong to the **value**, not to a node or cable. Assign a unit where data enters using a **Format Controller**, a Frame column unit, or **Convert**. Units carry through pass-through nodes and combine by dimensional arithmetic: `m × m` → `m²`, `km ÷ h` → speed, `10 m ÷ 2 m` → dimensionless ratio (`5:1`).

Because the unit travels with the value, a downstream Format Controller shows an incoming unit as locked and cannot relabel it. Use **Convert** to rescale between compatible units (such as `°C` ↔ `°F` or `mi` ↔ `km`).

- Adding incompatible dimensions produces `#UNIT!` (`m + s`).
- A plain unitless number adopts the other operand's unit (`$5 + 3` = `$8`, `SUM(5 km, 3)` = `8 km`).
- **Currencies** share a dimension but never mix codes (`$5 + €5` = `#UNIT!`).
- **Custom units** typed into a Format Controller (such as `widgets`) form their own dimension (`widgets ÷ s` → `widgets/s`, and `widgets` add only to `widgets`).
- Reshaping a matrix preserves its unit; stacking keeps it only when all inputs agree. Matrix algebra (`MMULT`, `MINVERSE`) drops units.

| Container | Unit granularity | Notes |
|---|---|---|
| Scalar | Single value | One value, one unit |
| List | Per item | Mixed units allowed (e.g. `[$120, 4 kg]`); aggregating mixed units produces `#UNIT!` |
| Matrix | Whole grid | Homogeneous |
| Frame | Per column | Headers like `Speed (km/h)` lock the column unit |
| Cube | Per cell | Heterogeneous cells allowed |

Number **formatting** (decimals, percent, thousands separators, `K/M/B`, date style) changes display only, never the stored value. Unlike units, formatting can be overridden freely downstream.
