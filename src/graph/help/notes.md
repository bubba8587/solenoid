<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
# Notes

## Error codes

Errors propagate downstream unchanged so any red readout traces back to its origin. Catch errors with **IFERROR** or **IFNA**, or test values with **Type Check**.

| Code | Meaning |
|---|---|
| `#DIV/0!` | Division by zero, or sample variance/stdev of one value |
| `#N/A` | Lookup found no match, or explicit NA |
| `#VALUE!` | Invalid argument value (for example, text where a number or boolean is required) |
| `#TYPE!` | Incompatible value kinds (for example, comparing a Date to a Number, or passing text to `YEAR`) |
| `#POINT!` | Position value (a Date or temperature reading) used as an amount (for example, `date * 2` or `SUM(dates)`) |
| `#SHAPE!` | Incompatible array dimensions (multi-item list into a scalar, ragged matrix rows) |
| `#UNIT!` | Incompatible units or dimensions (`m + s`, `$5 + €5`, summing mixed units) |
| `#DOMAIN!` | Input outside a function's mathematical domain (`LN(-1)`, `SQRT(-1)`, `TAKE` of `0`) |
| `#OVERFLOW!` | Result exceeds finite floating-point range |
| `#CONV!` | Iterative solver or financial function (`IRR`, `XIRR`, `RATE`) failed to converge |
| `#AMBIGUOUS!` | Date text could be month-first or day-first (`3/5/24`) without an explicit date order |
| `#SYNTAX!` | Malformed formula, Knap template, script, or missing required input |
| `#NAME?` | Unknown function or variable name |
| `#REF!` | Missing column name or unreadable file/path |
| `#CIRC!` | Circular dependency in the graph |
| `#SOLVE!` | Solver found no feasible or optimal solution |
| `#UNCALC!` | Imported Excel formula cell has no saved cached value |
| `#ERROR!` | General runtime or I/O error |

## Where Solenoid differs from Excel

Solenoid matches Excel's function names and answers except where consistency across the graph takes precedence. **Excel Coverage** marks each function with `=` (exact parity) or `⚠` (differs, with details on its card page).

- **Dates are points, not serial numbers.** Dates cannot be multiplied, summed, or compared against plain numbers (`#POINT!` or `#TYPE!`). Date functions reject text (`YEAR("2024-01-01")` → `#TYPE!`); convert first with **DATEVALUE** or **Cast**. Dates work back to `01-Jan-0001` (omitting Excel's fictional `29-Feb-1900`), and default to `DD-MMM-YYYY`.
- **Text is never coerced to numbers.** `ABS("5")`, `SUM` over text, and `IFS("TRUE", 1)` return `#VALUE!`.
- **Totals of nothing return identities or blank.** Over empty inputs: `SUM` and `COUNT` return `0`; `PRODUCT` returns `1`; `GCD` returns `0`; `LCM` returns `1`; `MAX`, `MIN`, `AVERAGE`, and `MEDIAN` return blank. `0^0` is `1`.
- **Split `#NUM!` errors.** Excel's `#NUM!` splits into `#DOMAIN!`, `#OVERFLOW!`, and `#CONV!` (`ERROR.TYPE` still reports all three as `6`).
- **Sparse sample stats return blank.** `SKEW` (< 3 values), `KURT` (< 4), and `AVERAGE`/`MEDIAN` of no numbers return blank instead of `#DIV/0!`.
- **Literal years.** `DATE(26, 1, 1)` is year 26 AD, never 1926. Two-digit year expansion (`00–29` → 2000s, `30–99` → 1900s) applies only in `DATEVALUE` and explicit date-order parsers (`MDY`/`DMY`/`YMD`).
- **Empty arrays and padding.** `SEQUENCE` and `RANDARRAY` with zero rows return an empty list (not `#CALC!`). `EXPAND` pads with blank instead of `#N/A`. `CHAR` and `CODE` cover full Unicode.

## Evaluation rules and limits

- **Edits commit on Enter or blur** (Escape reverts). The graph does not recompute mid-keystroke.
- **Format propagation** carries a Format Controller's display format through pass-through nodes (such as Display) and unit-preserving operations, and resets when an operation changes meaning (such as multiplication).
- **Lambdas do not recurse.**
- **Cube cells can hold full tables**, which open for inspection in place.

## Desktop vs browser

| Capability | Desktop | Browser |
|---|---|---|
| Local files and folders (CSV, JSON, HTML) | Direct disk access | Session-only upload or demo vault |
| Excel (`.xlsx`) and Parquet files | Supported | Not supported |
| Obsidian vault (read folder, write notes) | Direct vault access | Built-in demo vault only |
| Web requests | Unrestricted | Subject to browser CORS |
| Attached local images | Saved beside the document | Current session only (image URLs persist in both) |
