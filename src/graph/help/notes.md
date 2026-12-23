<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
# Notes

## Error codes

Errors propagate downstream unchanged so any red readout traces back to its origin. Catch errors with **IFERROR** or **IFNA**, or test values with **Type Check**.

| Code | Meaning |
|---|---|
| `#DIV/0!` | Division by zero (often an empty or zeroed field upstream), or a sample variance or stdev of one value |
| `#N/A` | A lookup or match found nothing |
| `#VALUE!` | An argument of the wrong kind, or a formula that failed while evaluating |
| `#TYPE!` | The wrong element kind, such as a number where a date belongs or a Date compared with a Number |
| `#POINT!` | A position (a date or a °C reading) used as an amount: `date * 2`, `SUM(dates)` |
| `#SHAPE!` | List or matrix sizes that don't line up, such as a multi-item list into a scalar input |
| `#UNIT!` | Units that don't match dimensionally: `m + s`, `$5 + €5`, a sum over mixed units |
| `#DOMAIN!` | An input outside what the function accepts: `LN(-1)`, `ASIN(2)`, `TAKE` of `0` |
| `#OVERFLOW!` | A result too large or too small to represent |
| `#CONV!` | An iterative solver (Goal Seek, `IRR`, `RATE`) didn't converge |
| `#SOLVE!` | The Equation node found no value that satisfies the equation, or a solver card was given an unsolvable set of parts |
| `#AMBIGUOUS!` | Date text that reads as month-first or day-first (`3/5/24`); write the month as a name or use ISO |
| `#SYNTAX!` | A formula, Knap template, or script that doesn't parse, or a required setting left blank |
| `#NAME?` | An unrecognized function or variable name |
| `#REF!` | A reference to something that doesn't exist: a deleted node or column, or a missing file |
| `#CIRC!` | A cycle: the calculation feeds back into itself |
| `#UNCALC!` | An Excel workbook formula with no saved answer (open and save it in Excel, then refresh) |
| `#ERROR!` | An unexpected failure, likely a Solenoid bug |

## Where Solenoid differs from Excel

Solenoid matches Excel's function names and answers except where consistency across the graph takes precedence. **Excel Coverage** marks each function with `=` (exact parity) or `⚠` (differs, with details on its card page).

- **Dates are points, not serial numbers.** Dates cannot be multiplied, summed, or compared against plain numbers (`#POINT!` or `#TYPE!`). Date functions reject text (`YEAR("2024-01-01")` → `#TYPE!`); convert first with **DATEVALUE** or **Cast**. Dates work back to `01-Jan-0001` (omitting Excel's fictional `29-Feb-1900`), and default to `DD-MMM-YYYY`.
- **Text is never coerced to numbers.** `ABS("5")`, `SUM` over text, and `IFS("TRUE", 1)` return `#VALUE!`.
- **Totals of nothing return identities or blank.** Over empty inputs: `SUM` and `COUNT` return `0`; `PRODUCT` returns `1`; `GCD` returns `0`; `LCM` returns `1`; `MAX`, `MIN`, `AVERAGE`, and `MEDIAN` return blank. `0^0` is `1`.
- **Sparse sample stats return blank** instead of `#DIV/0!`: `SKEW` under 3 values, `KURT` under 4, `SEM` and `CV` under 2. `STDEV.S` and `VAR.S` of one value still return `#DIV/0!`.
- **Split `#NUM!` errors.** Excel's `#NUM!` splits into `#DOMAIN!`, `#OVERFLOW!`, and `#CONV!` (`ERROR.TYPE` still reports all three as `6`).
- **Literal years.** `DATE(26, 1, 1)` is year 26 AD, never 1926. Two-digit year expansion (`00–49` → 2000s, `50–99` → 1900s, the range in current Windows Region settings; some copies of Excel still split at 2029) applies only in `DATEVALUE` and in a Local File or Web Source with **Two-digit years as 1950–2049** on; everywhere else a date needs a four-digit year.
- **Empty arrays and padding.** `SEQUENCE` and `RANDARRAY` with zero rows return an empty list (not `#CALC!`). `EXPAND` pads with blank instead of `#N/A`. `CHAR` and `CODE` cover full Unicode.

## Evaluation rules and limits

- **Edits commit on Enter or blur** (Escape reverts). The graph does not recompute mid-keystroke.
- **Format propagation** carries a Format Controller's display format through pass-through nodes (such as Display) and unit-preserving operations, and resets when an operation changes meaning (such as multiplication).
- **Lambdas do not recurse.**
- **Cube cells can hold full tables**, which open for inspection in place.

## Desktop vs browser

| Capability | Desktop | Browser |
|---|---|---|
| CSV and Excel files | Any file in the data folder | Demo vault only |
| Parquet files | Supported | Not supported |
| Obsidian vault (read folder, write notes) | Direct vault access | Demo vault only |
| Web requests | Unrestricted | Subject to browser CORS |
| Attached local images | Saved beside the document | Current session only (image URLs persist in both) |

## File over app

Your work is files you own, in open formats. Any app or agent can read them offline, without a login or API key, and without asking Solenoid.

- **Documents:** each is a plain `.json` file in your Documents folder (`Documents/Solenoid` by default), with attached images in an `images/` folder beside it. Change one in another program and Solenoid takes the change in; if you've edited both, it asks which to keep. Its notes, formulas, and tables read as text in any editor.
- **Data:** **Local File** reads CSV files where they sit; **Vault Folder** and **Import Obsidian Note** read Markdown notes and their frontmatter.
- **Results:** **Write File** writes CSV or JSON; **Write to Obsidian** writes Markdown notes and frontmatter properties.
