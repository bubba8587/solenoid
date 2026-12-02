---
aliases: ["Computed columns"]
tags: [spec, computation]
---
<!-- [[C22]] rowFormulaRefs, [[C54]] noPerCellFormulas, [[C50]] lambdaBindsByName, [[C25]] firstClassUnits -->

# Spec: Computed columns

Serves [[C22]] rowFormulaRefs and [[C54]] noPerCellFormulas; a wired LAMBDA binds under [[C50]] lambdaBindsByName. This spec defines how computed columns resolve names, evaluate rows, infer types and units, and behave across Frame Input, the Computed Column node, and Cube Input.

A computed column is a Frame or Cube column defined by one formula or one LAMBDA evaluated once per row. Because a Frame never enters a formula whole ([[C15]] matricesInFormulas), computed columns are the only mechanism for per-row math on a Frame. Three surfaces all run the same Rust core column runner (`eval::column_with`, driven by `crates/solenoid-core/src/nodes/columns.rs`) so their results stay identical:

- **Fx columns in Frame Input:** Formulas are typed into the Table popup's column header, where the popup's (i) legend lists the naming rules below ([[table-popup#The grid]]).
- **The Computed Column node:** The node appends or replaces one column on a cabled Frame or Cube object.
- **Fx columns in Cube Input:** Formulas are typed into the Cube popup's root header ([[#Fx columns in Cube Input]]).

The formula language itself is defined in [[formula-language]].

## Names inside a row

| Written | Reads |
|---|---|
| `price`, `[Unit Price]` | the whole `price` column, a one-column table as an Excel table column is |
| `@price`, `@[Unit Price]`, `[@Unit Price]` | this row's `price` cell |
| `ROW()` | this row's 1-based number (`set_row_number`, `excel_functions.rs`); outside a computed column it is `#NAME?` saying where it works |
| `ROWS(price)` | the row count, since a whole column is a column |

- **Bracketed names and LAMBDA parameters:** Brackets quote any column name that is not a valid identifier; columns match by exact name, so a numeric name is still a name rather than a position. A LAMBDA parameter also accepts brackets, both inline (`LAMBDA([Unit Price], [Unit Price] * 2)`) and on the LAMBDA card (Parameters `[Unit Price], Qty`): the parameter binds the name inside the brackets for that LAMBDA's body, while any bracketed name not listed as a parameter remains a column read (`bracket_params` and `bind_bracket_params` in `excel_formula.rs`, printing non-identifier names back in brackets). Wired lambdas therefore bind columns with spaces the same way as plain identifiers ([[C50]] lambdaBindsByName).
- **Whole-column vs. per-row reads:** Expressions such as `revenue / SUM(revenue)` compute each row's share of the total, and `SUMIFS(amt, cat, @cat)` sums rows in the current row's category. Supplying a whole column where a single value is required returns a per-row `#SHAPE!` pointing to `@` ("A computed column needs one value per row. Use @name to read this row's cell.") instead of silently reading the current row's cell.
- **Whole-column range memoization:** A range function (`kind: range` in the call table) called with the exact same argument values as its previous call (the same whole-column array and scalars by identity) returns its cached result (`Memo`, `eval.rs`, keyed per call site), keeping expressions like `revenue / SUM(revenue)` linear in row count. Only scalar and error results are cached; list results recompute each row so rows never share a mutable array. Because every range function must be pure, any new function reading a clock, random source, or row stack must not be marked `range`.
- **Row-free subtree hoisting:** Before row evaluation starts, the runner finds the largest subtrees that read no `@` cell, call no `ROW()` or random draw (`fns_random::NAMES`), name no enclosing LAMBDA parameter, and call no opaque LAMBDA (a wired or bound LAMBDA, or a LAMBDA's own parameter that might hold one). Each such subtree's result is cached from the first row that computes it (`row_free`, `Eval::hoisted`), keeping expressions like `GEOMEAN(score + 1) + @score` and `SUM(MAP(score, LAMBDA(v, v * 2))) - @score` linear. Subtrees whose evaluation raises an error are not cached, and any new function reading row context or randomness must join that exclusion list.
- **Resolution order and scope:** Names resolve in a fixed order: first a column (or an explicitly bound column), then a LAMBDA's captured values, and finally the surface's side value. Any unresolved name is a miss handled by the surface. Writing `@name` or `[Name]` outside a computed column returns a `#REF!` stating that they work only inside a computed column.

```mermaid
flowchart TD
    n["a name in the formula"] --> at{"written with @?"}
    at -->|"@name: this row"| a1{"a column of that name,<br>or the one bound to it?"}
    a1 -->|yes| cell["this row's cell"]
    a1 -->|no| a2{"a LAMBDA capture?"}
    a2 -->|yes| cap["the capture, for this row"]
    a2 -->|no| side1{"a side value?"}
    side1 -->|yes| sv1["its item for this row:<br>row-aligned or #SHAPE!"]
    side1 -->|no| miss1["a miss: the surface says<br>what it means"]
    at -->|"bare name"| b1{"a column of that name,<br>or the one bound to it?"}
    b1 -->|yes| whole["the whole column,<br>a one-column table"]
    b1 -->|no| b2{"a LAMBDA capture?"}
    b2 -->|yes| cap2["the captured value"]
    b2 -->|no| side2{"a side value?"}
    side2 -->|yes| sv2["the side value whole"]
    side2 -->|no| miss2["a miss"]
```

- **Row context stack:**
  - While a column evaluates, the runner pushes a row context onto a stack around every evaluation (inline formulas and wired LAMBDA bodies alike) and pops it afterward.
  - The row context's `at` (`@name`) and `whole` (`[Name]`, `eval.rs`) helpers read the top of the stack, allowing even a zero-parameter LAMBDA to read `@price` with no binding.
  - An `@name` read checks an explicit binding or matching column (this row's cell), then the definition's environment (a LAMBDA's captures, indexed for this row), and finally the side value.
  - A `[Name]` read returns the bound or named column whole, or else the side value whole without indexing by row.
  - On either path, a reserved name reaching the side-value step returns the reserved-name `#REF!`.
  - A LAMBDA's bare captured name follows the same priority: while a row context is active, a capture naming a column (or an explicitly bound column) resolves to that whole column, falling back to the captured value only when no column matches.
  - Because a LAMBDA parameter resolves to this row's value whether written `x` or `@x`, a LAMBDA card whose body writes the same parameter both ways shows a hint pointing to `[x]` for the whole column (`perRowParamClashes`), preventing plausible-looking silent mistakes where a bare `x` was intended as the whole column.

Tests:

- `computedColumn.test.ts`: verifies `@` reads this row and bare names read the whole column (shares of total, `SUMIFS(amt, cat, @cat)` per row); bare column where a scalar is required returns per-row `#SHAPE!` pointing to `@`; `@[Name]`, `[@Name]`, and `[@[Name]]` read non-identifier names, numeric names resolve by name, and `[Name]` reads the whole column; `ROWS(price)` returns the row count; `ROW()` returns the row number, a column named `row` stays a column, and `ROW()` outside a computed column explains where it works; `@` and brackets outside a row return a targeted `#REF!`; LAMBDA parameters shadow row reads regardless of LAMBDA casing; a zero-parameter LAMBDA reads the row via `@` with captures shadowed by matching columns; a LAMBDA's bare captured name matching a column reads the whole column; parameters written both bare and with `@` are flagged; columns outrank side values of the same name.
- `rangeCallMemo.test.ts`: verifies that a range function evaluates per row against the whole column, reads the column fresh on the next run of the same formula, and scales linearly with row count.
- `eval.rs` inline tests (solenoid-core): `keeping_row_free_subtrees_changes_no_answer` checks random formulas with and without hoisting row-free subtrees.

## Evaluating a column

1. **Bind the variables:** For an inline formula, each bare variable binds to the whole column of that name or becomes a side variable. For a LAMBDA, each parameter binds by name to this row's cell of the matching column in any order ([[C50]] lambdaBindsByName). A name colliding with one of the surface's own input names returns a whole-column `#REF!` instructing the user to rename the variable or column.
2. **Find the side names:** Every `@name` matching no column also becomes a side name so the surface can create an input for it. The surface passes these as `row_refs` (row reads not already owned by the definition, excluding a LAMBDA's captures). A bound `@name` reads its bound column instead, and a binding to a missing column returns the same whole-column `#REF!` as a missing bound variable. Side names are listed in first-appearance order (`sideVars`), which drives creating and pruning side inputs.
3. **Run each row:** The row count equals the length of the longest column. For each row, a LAMBDA parameter bound to an error cell immediately yields that error (the first such parameter in binding order) without running the body ([[C24]] arraySemantics). Whole-column bindings pass their errors into the formula under each function's own error rules, and blank cells pass through as blank so ISBLANK and IF can inspect them. Otherwise, the formula or LAMBDA body executes with the current row context active for `@` reads; a thrown exception produces the thrown error value or a `#VALUE!` carrying the message.
4. **Tag each result (`tag_computed_cell`):**
   - Errors pass through unchanged.
   - Numbers pass through except NaN, which becomes `#DOMAIN!` ([[C24]] arraySemantics); surviving infinities remain valid values because formula operators already classify overflow.
   - Text, TRUE/FALSE, and blank pass through, and an undefined result becomes blank.
   - A list returns `#SHAPE!` (one value per row) in a Frame; in a Cube, a list or grid becomes that row's cell with its items tagged by these same rules (`tag_cube_cell` in `nodes/columns.rs`, [[C22]] rowFormulaRefs). A single-item result unwraps to one value, matching formulas everywhere.
   - Any other value returns `#VALUE!` ("each row must be a number, text, TRUE/FALSE or blank").

Errors are scoped per row so one failing row never blanks the entire column.

```mermaid
flowchart LR
    rows["for each row"] --> e{"a LAMBDA parameter<br>bound to an error cell?"}
    e -->|yes| err["that error,<br>the body never runs"]
    e -->|no| run["run the formula with<br>this row's context"]
    run --> tag{"the result"}
    tag -->|"an error, a number,<br>text, a logical, blank"| keep["kept<br>(NaN becomes #DOMAIN!)"]
    tag -->|"a list"| lst{"in a Cube?"}
    lst -->|yes| cubecell["that row's cell,<br>its items tagged alike"]
    lst -->|no| shp["#SHAPE!: one value per row"]
    tag -->|"anything else"| val["#VALUE!"]
```

- **Side values:** Each side value is fetched once per column via `sideValue(name, kind)` (where `kind` indicates whether it was bound as a variable or reached from inside a row) and stays constant across all rows. Columns are always matched by exact name rather than position.
  - When read with `@name`, a side list must be row-aligned: a list matching the row count supplies its element for the current row, a matrix returns `#SHAPE!` ("a matrix has no single this-row value"), and a list of the wrong length returns `#SHAPE!` naming both counts. A scalar side value supplies the same value on every row.
  - When read bare, a side value arrives whole so expressions like `SUM(list)` work; a list with one value per row arrives as a column like the Frame's own columns, so `SUM(price * weights)` pairs them element by element ([[D85]] columnsStayColumns).

Tests:

- `computedColumn.test.ts`: verifies that source columns remain in place with the new column appended; error cells reached by `@` affect only that row; blank cells reach the formula so ISBLANK detects them; NaN produces `#DOMAIN!` and lists produce `#SHAPE!` per row; an empty Frame yields an empty typed column; side lists read with `@` are row-aligned, scalar side values apply to every row, and wrong-length lists produce per-row `#SHAPE!` naming both counts; `@[name]` reads a side list per row while `[name]` reads it whole; a LAMBDA's `@` capture reads its wired list per row.
- `computedColumnPaths.test.ts`: verifies that a LAMBDA parameter bound to an error cell returns that error for that row.

## The column's type

- **Type inference:** The column's type is inferred from the computed cell values ([[D114]] dateIsAKind, [[C136]] typesKnownAfterCalc). Cells from a Date column enter the formula as dates, functions and operators keep or reject them according to their date class ([[date-values]] § Functions), and a column whose values are all dates becomes a Date column (`computed_column_type`, `nodes/columns.rs`). A column mixing dates with another kind places `#TYPE!` in every date cell (`settled_cells`), enforcing one kind per column ([[C137]] datesNeverSerials). A date converted to text by a formula formats as a date (for example, `"Due " & @d` produces `Due 15-Jan-2026`). For all other columns, `inferColumn` infers the type from the cells.
- **Pinned output types:** The Computed Column node can pin the output type (Number, Text, Date, or Boolean) instead of inferring it. Its output type picker (`addAs`) defaults to Auto (inferring from computed cells), and offers Date to interpret a numeric column as days. Because Auto inspects the resulting cells rather than the formula text, text that looks numeric (such as `TEXT(@Opening, "YYYY")` producing `"2027"`) infers as Number; a column meant to stay text should be pinned to Text.

Tests: `computedColumn.test.ts`: verifies text inference, Auto preserving dates across date ± days while refusing to scale them, `addAs` declaring types a formula cannot imply, and Frame Input formulas keeping dates typed as Date while spans remain numeric.

## Units

- **Inference and overrides:** A computed column over a Frame or Cube inherits the unit derived from its input columns' and wired values' units, while an authored unit (from a `Name (unit)` column name or an Fx column's unit picker) takes precedence and produces `#UNIT!` in every cell on a clash ([[C25]] firstClassUnits; see [[unit-flow#Computed columns]] for full rules, magnitudes, and display behavior).
- **LAMBDAs:** A LAMBDA's unit is inferred through its body whether it defines the whole column (a wired λ, or a Frame Input column whose formula is only `λ1`), is called by name (`λ1(@lo, @hi)`), or is written inline; each parameter takes the unit of the column or argument bound to it, and captured values contribute their units.
- **Cubes:** Because a Cube carries units on individual cells, a Cube column's unit is the unit shared by its cells and the resulting unit is tagged onto each newly computed cell ([[unit-flow#Computed columns]], Cubes).

Tests:

- `computedColumnUnits.test.ts`: verifies unit inference (dollars from price times quantity, km/h from km over h, kelvin for °C differences and °C for midpoints, bare numbers beside km taking km, km beside mi converting to base SI), dropping indeterminate units, `#UNIT!` per row when adding km to h, preserving wired values' units, authored units winning or clashing with `#UNIT!`, plain formulas dropping replaced columns' units, later Frame Input columns reading earlier Fx columns' units, and wired LAMBDA captures contributing their units while the body reads their numeric values.
- `cubeColumnUnits.test.ts`: verifies that a Cube's computed column tags its formula's unit onto its cells.
- `computedColumn.test.ts`: verifies that a Frame Input column's unit propagates onto cells extracted with INDEX, and that non-numeric results carry no unit.

## Fx columns in Frame Input

- **Storage:** A computed column is stored as a column entry in Frame Input's source text (`frameText` JSON) with an `expr` field. Only the formula is persisted, with no cached cell values ([[C54]] noPerCellFormulas, [[C28]] literalsIffEditable). A Number Fx column can also carry a unit chosen in the popup, stored as the column's `ColumnUnit`.
- **Dependency order:** Fx columns evaluate in dependency order so one computed column can reference another. Dependencies include variables, `@` and `[Name]` reads, and any `@` reads or captured names inside called LAMBDAs, ensuring even a zero-parameter LAMBDA evaluates after the columns it reads. Computed columns start empty so stale values never affect row counts or earlier dependencies.
- **Cycles:** Any columns remaining unfilled when no further progress is possible form a cycle and fill with `#REF!` "Circular computed columns: A → B".
- **LAMBDA inputs:** Frame Input can create LAMBDA inputs named `λ1`, `λ2`, and so on. A column formula consisting solely of `λ1` binds that LAMBDA's parameters to columns by name; anywhere else `λ1` behaves as a normal LAMBDA value (for example, `λ1(@price, @qty)` calls it positionally and `MAP(price, λ1)` passes it). An unwired LAMBDA input leaves its column blank rather than returning an error, and removing a LAMBDA input converts any column whose entire formula was that name back into a Data column.
- **No side inputs:** Beyond its LAMBDA inputs, Frame Input accepts no side cables, so any name matching no column returns `#REF!` "No column "x"". A LAMBDA's own side values stay on the LAMBDA card's capture sockets.
- **Invalid formulas:** A formula that fails to parse fills its column with `#VALUE!` "The formula does not parse".
- **Stable output:** While the source text and all wired LAMBDAs remain unchanged, Frame Input returns the same Frame object so the relational backend's identity-keyed upload cache stays valid across recomputes.

Tests: `computedColumn.test.ts`: verifies LAMBDA-bound columns over literal columns, shared dependency ordering across formula and LAMBDA columns (including zero-parameter `@` LAMBDAs), `#REF!` on cycles leaving literal columns intact, blank output for unwired LAMBDA inputs and per-row `#REF!` for unbound parameters, reverting columns to Data when a LAMBDA input is removed and persisting LAMBDA keys, calling LAMBDA inputs positionally, `#REF!` "No column "ghost"" for missing `@name` columns, `#VALUE!` for unparseable formulas, `expr` round-tripping and dropping blank expressions, and Frame object identity stability while text and LAMBDAs remain unchanged.

Editing mechanics for Fx columns (the type button's Fx step, formula row, and λ list under the field) are specified in [[literal-input-editors]].

## The Computed Column node

- **Inputs:** The Computed Column node takes `frame` (a Frame or Cube object; a list or matrix widens to a Frame, and no input yields null), `name` (the new column's name, defaulting to `computed`), `after` (blank appends at the end; a column name inserts immediately after that column), `fn` (an optional LAMBDA), and one side input per side variable.
- **Definition precedence:** A wired LAMBDA takes precedence over the inline formula. An empty formula with nothing wired passes the input Frame object through unchanged, and a formula that fails to parse returns a whole-output `#VALUE!`.
- **Side inputs:**
  - Any variable or `@name` matching no column creates an `anydata` side input named after it so it can accept a whole list ([[socket-lattice#anydata, the formula-variable wildcard]]).
  - Side inputs track the Frame's columns: when a matching column appears, the side input is removed with its cables pruned first ([[input-cable-pruning#The ordering rule]]). Grown inputs persist in `sideVars` and rebuild on load so saved cables reconnect to their sockets.
  - An unwired side input uses its inline literal (default 0), while a wired blank stays blank ([[D86]] blankRoles).
  - Two exceptions return `#REF!` instead of a quiet 0 so columns dropped by an upstream filter or pivot never silently evaluate as zero (`missing_column` in `nodes/columns.rs`):
    - An unwired, untyped `@name` or `[name]` read (whose syntax explicitly names a column) returns `#REF!` `column "Land/LLR" not found`, whereas a bare variable still defaults to 0 because bare names are the standard spelling for side values.
    - An unwired, untyped side name that differs from an existing column only in letter case (`@date` or `date` alongside `Date`) returns `#REF!` `column "date" not found. Column names are case sensitive: the table has "Date"`, keeping column names case sensitive.
    - In both cases the side input still appears on the node, so wiring a cable or typing a literal supplies a value. Every frame verb's missing-column `#REF!` and pivot field or calculated-field parameter errors use the same wording (`column_not_found`, `case_twin` in `frame.rs`).
  - The names `frame`, `name`, `fn`, and `after` are reserved. A wired LAMBDA's captured names never grow side inputs on the Computed Column node because they live on the LAMBDA card's own sockets.
- **Explicit bindings:** The Computed Column node can bind a variable to a chosen column via `bindings`. A bound variable skips normal resolution and always reads that column; if the bound column disappears, the whole output becomes `#REF!` "No column "x" to bind "v" to" rather than falling back silently.
- **Name and placement:** Column naming runs through `addColumn`. A trailing unit such as `Price (USD)` is split off and tags a Number column with that unit. If the cleaned name matches an existing column, the new column replaces it in place regardless of `after`; otherwise, a post-cleaning name clash is made unique using standard header deduplication. An `after` name matching no column returns `#REF!`.
- **Cubes:**
  - The Computed Column node reads a Cube object through `cube_row_table` (`crates/solenoid-core/src/nodes/columns.rs`). Because Cube cells can hold lists and formulas accept lists, `@name` on a list column reads the current row's list and the formula may return a list for that row's cell ([[C22]] rowFormulaRefs), whereas nested Frames stay outside formulas.
  - A scalar column reads by its declared type when present (keeping `"5"` as text in a Text column) and by `inferColumn` otherwise.
  - A list column exposes each row's list via `@name` with items as bare magnitudes. Reading it whole stacks its rows into one list per row padded with blanks to the longest row (`stacked_rows`, treating a scalar cell as a one-item row and a blank cell as an empty row) so `SUM(prices)` totals every item and `INDEX(prices, ROW(), 2)` reads this row's second item. Blank padding is used instead of VSTACK's `#N/A` because missing positions in a short list do not exist and aggregates skip blanks.
  - A column containing a grid in any row cannot stack into a single table, so reading it whole returns `#SHAPE!` pointing to `@`. A row holding a nested Frame evaluates to `#SHAPE!` on that row alone so other rows still compute, while reading that column whole returns `#SHAPE!`.
  - Cells are tagged using Cube rules (`tag_cube_cell`), allowing rows to return lists, and the new column takes its items' type when any row is a list (`cube_cells_type`). The new column is appended back onto the original Cube with all nested columns preserved untouched ([[C10]] socketLattice).
- **Declared shape:** When the output type is pinned and neither `name` nor `after` is wired, the node declares the output columns ahead of time (`frameShape`) so downstream column pickers see the new column before computation runs. With Auto type, the shape is known only after computation.
- **Stable output:** When inputs, definition, name, placement, bindings, and side values are unchanged, the node returns the same output object.

Tests:

- `computedColumn.test.ts`: verifies passthrough on blank formula and `#VALUE!` on parse failure; wired LAMBDA name-binding taking precedence over inline formulas and columns outranking same-name captures; missing variables growing side inputs (using wired values or 0) while LAMBDA captures grow none; whole list side inputs aggregating like columns; `#REF!` on reserved names; bracket reads of missing columns growing side inputs returning `#REF!` until wired; unwired/untyped `@name` returning `#REF!` naming the column while typed ones read their value and bare names read 0; column replacement in place, `Name (unit)` unit tagging, `after` placement, replaced columns keeping position, and `#REF!` on missing anchors; explicit bindings, `#REF!` naming both missing column and variable, and saving only live variable bindings; saving and restoring `sideVars` sockets before compute; wired blank side inputs producing blank rows instead of 0; object identity stability on unchanged passes and recomputation on any change.
- `computedColumnPaths.test.ts`: verifies row-by-row Cube evaluation, list results tagged with item units, placement/pinned types/`Name (unit)` on Cubes, wired LAMBDA binding on Cubes, list/matrix widening to Frame, and preservation of units, bindings, and united LAMBDA captures.

## Fx columns in Cube Input

- **Storage:** A Cube Input formula column is stored as a `{ name, expr }` entry in the node's column list ([[frame-model#The Cube value]], Cube Input's source). It stores no cells of its own, and any raw records carrying its key are ignored.
- **Reading:** Formulas read the Cube through `cube_row_table` after typed columns are parsed by their declared types ([[frame-model#The Cube value]]), so expressions like `SPARKLINE(@history)` draw each row's typed list and rows may return lists (matching the Computed Column node's Cube rules).
- **Dependency order and cycles:** Columns order by their referenced variables and `@` reads just as in Frame Input. Any columns remaining unfilled when no progress is possible (including self-referential columns) fill with `#REF!` "Circular computed columns: A → B".
- **No side inputs:** Cube Input accepts no wired inputs, so any unresolved name returns `#REF!` "No column "x"", and Cube Input has no LAMBDA inputs.
- **Blank and invalid formulas:** An Fx column with an empty formula produces blank cells; a formula that fails to parse fills the column with `#VALUE!` "The formula does not parse".
- **Type:** A column containing any list cell takes its items' type; otherwise its type is inferred using standard computed-column inference.

Tests: `cubeInputFormulas.test.ts`: verifies `@` reading each row's list and whole columns stacking, list results typed by items, per-row grids/deeper results/NaN/errors, `#SHAPE!` for whole reads of grid-containing columns while `@` still reads, per-row `#SHAPE!` for nested tables, preservation of dates/text/logicals, untyped numeric text inference vs. Text columns preserving `5` as text, dependency ordering with cycle/miss/blank/parse errors, and whole-column functions and lookups across rows.
