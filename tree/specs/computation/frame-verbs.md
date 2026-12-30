---
aliases: ["Frame model and relational verbs"]
tags: [spec, computation]
---
<!-- [[C58]] -->
<!-- [[C130]] rustCore, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C59]] byteStringOrder, [[C10]] socketLattice, [[C25]] firstClassUnits, [[B17]] typedValueModel, [[C23]] calcModes -->

# Spec: Frame model and relational verbs

Serves [[C130]] rustCore, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C59]] byteStringOrder, and [[C10]] socketLattice. This spec defines the relational and reshaping verb contracts on Frames and Cubes. Data structures, ingestion, and lazy execution live in [[frame-model]]; analytical and optimization verbs live in [[frame-analysis-verbs]].

A Frame is Solenoid's version of an Excel table—a table with headers consisting of named, typed columns of cells. Relational verbs (`select`, `sort`, `filter`, `groupBy`, `join`, and the rest) accept Frames and return new Frames. All verbs execute behind one seam on the Rust core ([[rust-core]]), compiled to WebAssembly on both web and desktop, and a shared fixture corpus verifies their outputs. A Cube is the Frame's nested sibling whose cells can hold lists and whole Frames.

| File | Holds |
|---|---|
| `src/graph/frame.ts` | The Frame and Cube values, builders, and type inference |
| `crates/solenoid-core/src/frame_verbs.rs`, `frame_fns.rs` | The verbs (cells, units, and formats), eager table tools, and analysis verbs |
| `src/graph/frameOps.ts` | The verb vocabulary: `FrameOp` and its settings |
| `src/graph/frameBackend.ts` | The core seam, lazy refs, materialization, and sketch mode |
| `src/graph/nodes/frame.ts` | The verb node cards |
| `crates/solenoid-parquet` | The desktop Parquet reader |
| `fixtures/frame-verbs/` | The verb fixture corpus |

Computed columns (Frame Input's Fx column and the Computed Column node) have their own spec in [[computed-columns]]. A verb's output columns are predicted statically before any data flows ([[#Static shape]]).


## Rules shared by every verb

- **Structural errors throw:** Every verb throws a tagged `SolError` on structural invalidity: `#REF!` for missing columns, `#TYPE!` for type conflicts, `#VALUE!` for invalid settings, and `#NAME?` for unknown aggregates. The calling node converts thrown errors into its output error value, and lazy flushes store them as the ref's error (`frame_ref.rs`).
- **Degenerate shapes succeed:** Empty (zero-row) Frames, ragged Frames, all-null key columns, and zero-row takes never throw. Row verbs return zero rows with the original schema; schema verbs (`select`, `drop`, `rename`) reshape columns as normal; `groupBy`, `pivot`, `unpivot`, and `nest` return their output columns with zero rows; and `append` over empty Frames returns the union schema with zero rows.
- **Row verbs preserve metadata via `reorder_rows`:** `sort`, `distinct`, `head`, and `filter` compute row indices and rebuild every column through `reorder_rows`, preserving column types, units, and formats and passing untouched columns (including error cells) through intact.
- **Linear time in row count ([[engineering#Performance]]):** Windows and aggregates over a single 200,000-row partition execute in linear time without spreading partition arrays into variadic function calls.
- **Identity keys (`cell_key`):** `distinct`, `groupBy`, Window partitions, Pivot axes, and Join keys classify each cell with `cell_key` (`frame_verbs.rs`) into blank, logical, number, string, or error-by-code:
  - `1` and `"1"` are distinct keys.
  - `null` differs from `0` and `""`, and two `null` values share one key.
  - `0` and `-0` share one key.
  - All `NaN` values share one key, while `+Infinity` and `-Infinity` each have their own key.
  - Error cells key by error code.
  - Keys always compare case-sensitively ([[C45]] excelComparisons).
- **Case folding in comparisons vs. keys:** String `eq`/`neq` and Filter text predicates fold both sides with plain Unicode lowercase (`toLowerCase` / Rust `to_lowercase`) unless `matchCase` is enabled. Ordering comparisons (`lt`, `gt`, and `sort`) and identity keys never fold case.
- **Code-point string order ([[C59]] byteStringOrder):** Every data sort and ordered string comparison uses code-point order (`compare_text`), which is case- and accent-sensitive (`"B"` precedes `"a"`, and `"é"` follows `"z"`). UI lists (menus, the Navigator, and the table popup's interactive sort) use friendly alphabetical order; language-aware data sorting would require a per-document locale setting.
- **Header deduplication:** Any verb that combines or invents column names runs them through `makeHeaders`, deduplicating left to right.
- **Tests:** `frameVerbsEdge.test.ts` tests every verb on empty Frames, joins with an empty side, ragged and all-null columns, and a 200,000-row partition for windows and aggregates.

## Static shape

`frameShape.ts` predicts each verb's output columns before data flows via `shapeOf(op, input)`—plus `shapeOfJoin`, `shapeOfAppend`, `shapeOfAddIndex`, and `shapeOfSplitColumn` for verbs outside a single unary op—so downstream column pickers list available columns and passthroughs project column types.

- Predictions report the exact column names and types that a real `preview()` produces.
- When output columns depend on runtime data (such as pivoted columns or split columns), the predicted shape is marked `dynamic` and includes only the columns known statically (pivot row keys, untouched columns in a split).
- Structural failures throw the same error code as the verb (`#REF!`, `#VALUE!`, `#TYPE!`).
- An empty split delimiter predicts the input Frame's shape unchanged, matching the verb's output.
- **Tests:** `frameShape.test.ts` compares every static prediction against the verb's actual output columns; `coreShapes.test.ts` snapshots the core's shape predictions and error codes in `fixtures/core/shapes`.

## Verb contracts

### Summary

| Verb | Card | Refuses with |
|---|---|---|
| `select` | Pick Columns (Keep) | `#REF!` unknown column |
| `drop` | Columns (Drop) | nothing |
| `rename` | Rename | nothing |
| `sort` | Frame Sort | `#REF!` |
| `distinct` | Distinct | `#REF!` |
| `head` | Head (First N) | nothing |
| `sliceRows` | Head (Last N, Skip first N, Rows M to N) | nothing |
| `filter` | none emits it | `#REF!`, `#TYPE!` |
| `filterMulti` | Frame Filter, Slicer | `#REF!`, `#TYPE!` |
| `groupBy` | GROUPBY | `#REF!`, `#NAME?` |
| `unpivot` | Unpivot | `#REF!`, `#TYPE!` |
| `pivot` | PIVOTBY, GROUPBY with totals | `#REF!`, `#VALUE!` |
| `window` | Window | `#REF!`, `#VALUE!` (unknown function) |
| `fillBlanks` | Fill Down | `#REF!` |
| `replaceValues` | Replace Values | `#REF!` |
| `dropBlankRows`, `addIndex`, `splitColumn`, `mergeColumns` | Drop Blank Rows, Add Index, Split Column, Merge Columns | `#REF!`, `#VALUE!` |
| `formats` | none: the coercion wrapper adds it | nothing |
| `join` | Join | `#REF!`, `#TYPE!`, `#UNIT!`, `#VALUE!` |
| `append` | Append | `#TYPE!` |
| `bindColumns` | Bind Columns | nothing |

Every verb below has a fixture file at `fixtures/frame-verbs/<verb>.json` ([[frame-model#The corpus]]) verifying its outputs; the **Tests** bullet under each section lists only additional tests outside the corpus.

### select

- **Op:** `{ kind: "select", columns }` selects columns by name.
- **Columns:** The verb returns the listed columns in the given order, keeping only the first occurrence of any repeated name and preserving each column's type, unit, format, and `raw`.
- **Edges:** Any unknown column name fails with `#REF!`. An empty column list returns a Frame with zero columns.
- **Pick Columns (Keep) node:** The Keep node passes its input Frame through unchanged when its column list is empty.

### drop

- **Op:** `{ kind: "drop", columns }` removes columns by name.
- **Columns:** Listed columns are removed, unknown names are ignored, and remaining columns retain their order and all metadata.
- **Edges:** Dropping every column yields a zero-column Frame. A `drop` with an empty list serves as the canonical no-op plan emitted by idle verb cards to forward a ref unchanged.

### rename

- **Op:** `{ kind: "rename", map }` renames columns using an old-name to new-name mapping.
- **Columns:** Each column takes `map[name]` if present or keeps its existing name, and the full list then runs through `makeHeaders` so names are trimmed and collisions rename the later column (renaming `a` to `b` in `a, b` produces `b, b2`). Column order never changes.
- **Edges:** Map entries naming absent columns are ignored.
- **Rename node:** The Rename node pairs its From and To lists by index, skips pairs with a blank side, and passes its input Frame through when no complete pair exists.

### sort

- **Op:** `{ kind: "sort", by, dir: "asc" | "desc" }` orders rows by one column.
- **Comparison order:** Present values compare within the column's type: numbers and dates compare numerically (with `±Infinity` ordered by magnitude), strings compare in code-point order, and logicals order `FALSE` before `TRUE`.
- **Tail placement:** Blank cells, error cells, and `NaN` form a tail placed last in both ascending and descending directions in their original input order. `NaN` is explicitly routed into the tail because all comparisons against `NaN` are false and would otherwise depend on comparator order.
- **Stability:** The sort is stable in both directions, keeping ties in input order.
- **Frame Sort node:** The Frame Sort node passes its input Frame through when its sort column is blank.
- **Shared index kernels:** `sorted_index_order` computes row ordering for both Frame sort and Cube sort (`sort_cube` in `nodes/verbs.rs` runs Frame sort over the scalar column), guaranteeing identical ordering across Frames and Cubes. `distinct_index_order` plays the same shared role for Distinct.
- **Tests:** `frameVerbs.test.ts` verifies that error cells sort last alongside their rows.

### distinct

- **Op:** `{ kind: "distinct", columns? }` deduplicates rows.
- **Rows:** The verb keeps the first occurrence of each distinct row in input order, keying on `cell_key` across the listed columns (or across all columns when omitted) and returning whole rows.
- **Edges:** Any unknown listed column fails with `#REF!`. Unlike list UNIQUE, Frame Distinct merges error cells sharing the same error code ([[C24]] arraySemantics), while `+∞`, `−∞`, `NaN`, and `null` remain four distinct keys.
- **Distinct node:** **Columns** (`columns`, a list; Behavior: every column) names what makes a row a repeat: naming Home Base keeps the first row of each home base, whatever its other columns say, a blank counting as one more value. Empty, whole rows are compared.
- **Tests:** `frameVerbs.test.ts` verifies that `+∞`, `−∞`, `NaN`, and `null` form distinct keys.

### head

- **Op:** `{ kind: "head", n }` takes leading rows.
- **Rows:** The verb returns the first `trunc(n)` rows, clamped to `[0, rowCount]`.
- **Edges:** A negative `n` returns zero rows while preserving the schema.

### sliceRows

- **Op:** `{ kind: "sliceRows", mode, n, to? }` extracts a contiguous slice `[start, end)` computed by `slice_bounds`, where `N = max(0, trunc(n))`:

| Mode | Window |
|---|---|
| `first` | `[0, min(rows, N))` |
| `last` | `[max(0, rows − N), rows)` |
| `skip` | `[min(rows, N), rows)` |
| `range` | `[max(0, trunc(n) − 1), min(rows, trunc(to ?? n)))`, 1-based inclusive rows `n` through `to` |

- **Edges:** An inverted window returns zero rows with the schema preserved.
- **Head node:** The Head node emits `head` for First N and `sliceRows` for Last N, Skip first N, and Rows M–N, reading `to` only in range mode.
- **Top N by and Bottom N by (`top`, `bottom`):** These modes return the N rows with the largest or smallest values in the card's Column by planning `sort` (descending or ascending, keeping blanks and errors last and preserving tie order) followed by `head`, matching Frame Sort plus First N. On a Cube, `top_rows` (`nodes/verbs.rs`) runs `sort_cube` and takes the first N rows. Column is read only for these two ops, and an empty Column passes the input object through unchanged. No "Other" summary row is synthesized because summing excluded rows is only valid for additive quantities.

### filter and filterMulti

- **`filter`:** `{ kind: "filter", column, op, value, matchCase? }` keeps rows whose cell satisfies a single predicate.
- **`filterMulti`:** `{ kind: "filterMulti", combine: "and" | "or", conditions: [{ column, op, value, matchCase? }], complement? }` keeps rows satisfying all conditions (`and`) or any condition (`or`). An error or blank cell fails only its own condition, so under `or` another condition can still keep the row.
- **Empty conditions:** An empty condition list acts as the identity under both `and` and `or`; with `complement: true`, it returns zero rows with the original schema.
- **`complement`:** Setting `complement: true` returns the exact set of rows dropped by the plain filter (the row complement rather than predicate negation), so rows with blank or error cells land in the complement.
- **Row order and validation:** Kept rows retain input order. All condition column names are validated up front (`#REF!` on any unknown column), and an error supplied as the filter `value` returns that error for the entire filter regardless of column.
- **A new condition tests "equals"** on Frame Filter, List Filter and SUMIFS alike, so a condition with a column and a value and no test picked keeps the rows that hold the value, on the card and in the text form.
- **Text predicates (`contains`, `startsWith`, `endsWith`) ([[C10]] socketLattice):**
  - Text predicates accept string columns only. On any non-string column they fail with `#TYPE!` naming the column, its type, and the two remedies: a Computed Column such as `TEXT(@<col>, "@")` or Cast to Text. One such condition fails the entire filter even under `or`.
  - Every Frame filter entry point (Filter verbs and `*IFS` criteria) calls the single gate `require_text_column` (`frame_verbs.rs`). No filter path coerces numbers, dates, or logicals via `String(cell)`, keeping results independent of JavaScript formatting.
  - The List Filter node applies the list counterpart (`filter` in `crates/solenoid-core/src/nodes/list.rs`): an empty or all-blank list succeeds with zero items, a list of numbers, dates, or logicals fails with `#TYPE!` (even under `or`), and a list mixing text with other values evaluates item by item—filtering the text items while keeping each non-text item in place as `#TYPE!`.
- **Cell evaluation (`filter_rows(f, column, op, value, match_case)` in `frame_verbs.rs`):** A row passes according to the following precedence:
  1. List-cell ops (`listContains`, `listContainsAny`, `listContainsAll`, `listEmpty`) never match a Frame cell.
  2. `iserror` keeps error cells; `noterror` keeps all non-error cells, including blanks.
  3. `isblank` keeps `null` cells; `notblank` keeps all non-null cells (including error cells and `NaN`).
  4. For all remaining ops, a blank or error cell fails, and a `null` criterion value matches nothing.
  5. Text predicates compare cell text against criterion text with case folding unless `matchCase` is set.
  6. On string columns, `eq`/`neq` compare folded text unless `matchCase` is set, while `lt`/`lte`/`gt`/`gte` compare by code-point order without case folding.
  7. On number or date columns, cells compare numerically against `decimal_from_text` (`value_kinds.rs`, matching numeric parsing above). Non-numeric criteria match zero rows (other `or` conditions can still match); blank criteria never reach the core because the node omits them. Date columns parse date text via `filter_value_to_number`, returning an error on ambiguous dates.
  8. On logical columns, cells convert to `1`/`0` and criteria pass through `logical_or_type_error` (`value_kinds.rs`: case-insensitive `TRUE`/`FALSE` or any number accepted by `decimal_from_text` where non-zero is true, and `#TYPE!` naming any other text), so `eq 12` matches `TRUE` rows. Blank and `NaN` cells in logical columns match no op, including `neq`.
- **Frame Filter node:**
  - Each condition row specifies a column, an op, and a value. `filter_value` (`nodes/verbs.rs`) converts wired scalar values to text and error values to their error code.
  - A condition with a blank column, or a blank value for an op that requires one, is skipped whether typed or wired ([[D86]] blankRoles). When no conditions apply, **Kept** forwards the input object unchanged and **Dropped** outputs blank.
  - Both **Kept** and **Dropped** are permanent outputs (`filterMulti` with `complement` false and true). **Dropped** also emits a lazy ref with no preview of its own so it stays deferred until consumed.
  - Using a list-cell op on a Frame input returns `#SHAPE!` instructing the user to connect a Cube. On a Cube input, the node runs `filter_cube` (see Eager verbs outside the seam).
  - The op picker uses `FILTER_OP_OPTIONS_WITH_ERROR` (`FILTER_OP_OPTIONS` plus `noterror` and `iserror`) on Frames and `FILTER_OP_OPTIONS_WITH_LIST` (adding the four list-cell ops) on Cubes; error ops stay off `FILTER_OP_OPTIONS` so SUMIFS never offers them.
  - Value-free ops (`VALUELESS_FILTER_OPS`: blank ops, error ops, and `listEmpty`) hide the Value field and ignore wired values. The case toggle (`Aa`) appears only for case-sensitive text ops (`TEXT_MATCH_OPS`: `eq`, `neq`, `contains`, `startsWith`, `endsWith`) and is ignored by numeric, date, and logical comparisons.
- **Tests:** `frameVerbs.test.ts` covers error cells in `filter` and `filterMulti`, text-predicate `#TYPE!` errors and messages, and logical columns with `NaN` or unreadable criteria.

### groupBy

- **Op:** `{ kind: "groupBy", keys, aggs: [{ column, op, as }] }` groups rows and aggregates each group.
- **Rows:** The verb emits one row per distinct key tuple (keyed by `cell_key`) in first-seen order. `null`, each non-finite number, and each error code form separate groups. An empty `keys` list treats the whole Frame as one group, and a zero-row Frame produces zero output rows.
- **Columns:** Output columns contain the key columns (preserving type and unit, dropping format, taking each group's first-seen cell) followed by one column per aggregate named `as`. All output names run through `makeHeaders`, so an aggregate colliding with a key renames to `k2` while the key keeps its name.
- **Edges:** Any unknown key or aggregate column fails with `#REF!`.

`aggregate_group(cells, op, type?)` defines each aggregation:

| Op | Result | Empty group | Output type | Unit kept |
|---|---|---|---|---|
| `count` | Count of non-null cells (errors and `NaN` count) | 0 | number | no |
| `sum` | Sum | 0 | number | yes |
| `avg` | Mean | null | number | yes |
| `min`, `max` | Minimum or maximum; on a text column, first or last string in code-point order | null | source type (date stays date; logical returns TRUE/FALSE; text stays text) | yes |
| `product` | Product | 1 | number | no (known gap: [[C25]] firstClassUnits asks for the unit's power) |
| `median` | Middle value; an even count averages the middle pair `(lo + hi) / 2` | null | number | yes |
| `mode` | Most frequent value, breaking ties by first occurrence | null | number | yes |
| `stdev`, `var` | Sample (`n − 1`); `null` when fewer than two points | null | number | `stdev` keeps it; `var` squares it |
| `stdevp`, `varp` | Population (`n`); `0` for one point | null | number | `stdevp` keeps it; `varp` squares it |
| `textjoin` | The group's values in row order as one text, split by `, ` (`TEXTJOIN(", ", TRUE, …)`): blanks left out, repeats kept, a date in the default format | null | text | no |
| `percentof` | `null` (requires a total set; computed only by Pivot) | null | number | no |

- **Cell evaluation order inside a group:**
  1. **Errors:** Except for `count`, any error cell in the group returns the first error in row order.
  2. **Text refusal:** Every op except `count` and `textjoin` operates on numeric cells (treating logicals as `1`/`0`). Non-empty text in a group returns the same error and message as the corresponding spreadsheet formula (`text_refused`, sharing `text_refusal`; [[D109]] aggregatesRefuseText, [[C17]] shareImpl): `#VALUE!` for `sum`, `avg`, `product`, and spreads; `#TYPE!` for `min`, `max`, and `median`. `mode` ignores text (matching `MODE.SNGL`), as does Pivot's `percentof` (`sum_group`).
  3. **Text columns for `min`/`max`:** On a string column ([[C24]] arraySemantics), `min` and `max` compare text by code point ([[C59]] byteStringOrder), matching Sort—case-sensitive with numeric strings compared lexicographically (`"10"` before `"9"`). Mixed number/text columns are already string columns (`typed_column`) and follow this rule. Blanks and empty strings are skipped, returning blank if none remain. Callers pass the column type explicitly because cell values alone cannot distinguish a string column from a number column containing a stray string.
  4. **Non-finite guard:** Any `NaN` input fails the group with `#DOMAIN!` before reduction so results never depend on order. A `NaN` result becomes `#DOMAIN!`, an infinite result from all-finite inputs becomes `#OVERFLOW!`, and an infinite result from an infinite input stays infinite. Placing this guard inside `aggregate_group` automatically covers Pivot's re-aggregated totals as well.
  5. **Unknown op:** Any unrecognized op name fails the entire verb with `#NAME?` (`Unknown aggregation "<op>"`) when the core first aggregates a group with numeric cells.
- **Numerical methods:** Variance uses the two-pass sequential algorithm (sum, mean, sum of squared deviations), and median averages the middle pair `(lo + hi) / 2` for even counts.
- **Date columns ([[C137]] datesNeverSerials):** Dates represent points in time rather than summable quantities:
  - `min`, `max`, `avg`, `median`, and `mode` return a `date` column (`AggOp::keeps_dates`).
  - Spreads (`stdev`, `var`, `stdevp`, `varp`) return numeric day counts, and `count` returns a count.
  - Ops invalid on point readings (`sum`, `product`, `percentof`; Window's running, rolling, and group sums, `share`, and `pct_change`; and SUMIFS over dates) return `#POINT!` in every cell (`dates_plan`, [[E20]] pointError) instead of summing day serials. Cast to Number first if raw serial sums are intended.
- **Offset-scale readings (°C, °F):** Offset-scale columns match formula semantics ([[C25]] firstClassUnits, [[unit-flow]]), governed by `agg_unit_plan` and `agg_unit`:
  - `sum`, `product`, and `percentof` return `#POINT!` in every group ([[E20]] pointError) with no output unit.
  - `stdev` and `stdevp` return deltas in kelvin and `var` and `varp` return squared kelvin (scaling by the unit scale per power, e.g., `5/9` for °F, with the bare temperature dimension; [[C25]] firstClassUnits notes `Δ°C`/`Δ°F` as a known gap tracked in `backlog.md` § Leaves the code breaks).
  - `count` carries no unit, and all remaining ops keep the source column's reading unit.
- **Linear units:** `stdev` and `stdevp` preserve the source column's unit, while `var` and `varp` square it into base SI to match formula `VAR` (for example, a `km` column's variance reports in `m²`, scaled by the unit scale squared). Aggregate columns keep units for `sum`, `avg`, `min`, `max`, `median`, `mode`, and the spreads above; `count` and `percentof` carry no unit, and no aggregate output carries a display format.
- **Cube Rollup:** Cube Rollup runs `aggregate_group` over each nested sub-Frame column (`nodes/frames.rs`), forwarding its type and unit so Cube Rollup and GROUPBY share all edge cases and unit rules.
  - For a nested Cube column, tagged `UnitCell` values first unwrap to a shared unit via `matrixCellsFromList`; if the column has no declared type, `inferColumn` infers one from non-error cells while preserving error cells.
  - A roll-up producing any text cell outputs a string column; otherwise it outputs a number column carrying any unit agreed on across rows.
  - Window's `group_min`, `rolling_min`, `cummin`, and their max counterparts remain numeric, and list formulas `MIN`/`MAX` keep Excel's behavior of ignoring text; only Frame aggregates compare text columns ([[C24]] arraySemantics).
- **GROUPBY node:**
  - The GROUPBY node runs one aggregate on its Aggregate column with `as` equal to that column's name.
  - When totals depth is non-zero, it collects its input and delegates to `pivot` with that single value field and no column fields so totals re-aggregate the source rows.
  - Cube inputs flatten through `flat_cube_frame`, and missing keys or aggregate column pass the input through unchanged.
  - Both GROUPBY and PIVOTBY derive their aggregate selectors from `AGG_OP_META` ([[engineering#One declaration per fact]]), omitting `pivotOnly` ops from GROUPBY.
- **Tests:**
  - `frameVerbs.test.ts` covers error cells in `sum`/`avg`/`count`, text `min`/`max` in GROUPBY and PIVOTBY, and key/aggregate unit preservation.
  - `frame_aggregates_refuse_text.rs` (in `solenoid-core`) verifies formula-matching text refusal errors, error precedence, and text `min`/`max`.
  - `frameReadings.test.ts` verifies GROUPBY, PIVOTBY, and Cube Rollup on offset readings and linear units in WebAssembly.
  - `datesNeverSerials.test.ts` verifies table verbs on Date columns ([[date-values#Functions]]).

### unpivot

- **Op:** `{ kind: "unpivot", idColumns, valueColumns, variableName?, valueName? }` reshapes wide columns into long rows.
- **Rows:** For each input row in order, the verb emits one output row per column in `valueColumns` in the listed order.
- **Columns:** Output columns include the `idColumns` (preserving type and unit), a string column named `variableName` (default `variable`) holding the source column name, and a column named `valueName` (default `value`) holding the cell value with the value columns' shared type and shared unit (if all agree). All output names run through `makeHeaders`.
- **Edges:** Value columns with mismatched types fail with `#TYPE!` (`Unpivot value columns must share a type (…)`); any unknown column fails with `#REF!`.
- **Unpivot node:** The Unpivot node passes its input Frame through when Melt is empty.
- **Tests:** `frameVerbs.test.ts` verifies ID column unit preservation and shared value unit preservation.

### pivot

The `pivot` verb (`{ kind: "pivot", rowFields, colFields, values, funcs, rowTotalDepth?, colTotalDepth?, rowSort?, colSort?, relativeTo?, filter?, details? }`) implements Excel's PIVOTBY. The PIVOTBY node executes it (`nodes/backend_verbs.rs`), and GROUPBY totals run it through `pivotOnEngine`. Pivot always runs eagerly on a collected Frame.

- **Setup:**
  - Blank field names are discarded. Omitting all value fields fails with `#VALUE!` (`PIVOTBY needs at least one value field`), and any unknown field fails with `#REF!`.
  - `funcs[i]` applies to `values[i]`, falling back to `funcs[0]` and then `sum`.
  - When `filter` is provided, only source rows whose mask entry is `true` participate.
  - `details` specifies extra columns retained for the Pivot view only ([[table-popup#The Pivot view]]): the Frame output is identical with or without it, while the attached layout records each row leaf's source rows and detail values when row fields exist. Any unknown detail column fails with `#REF!`.
- **Axis ordering:** Each axis (rows and columns) builds leaf groups from distinct field tuples among the kept rows. Leaves sort hierarchically: each level ranks values ascending by column type (text by code point per [[C59]] byteStringOrder, numbers and dates numerically, blanks and errors last), and tuples sort level by level so outer groups stay contiguous. GROUPBY totals use the same pivot engine and therefore share this ordering. An axis with no fields has one anonymous leaf.
- **Sorting:**
  - In the wire op, `rowSort` and `colSort` are signed 1-based indices into `[fields…, values…, calculated fields on the pivot…]` (negative for descending, matching PIVOTBY's `sort_order`).
  - Rather than persisting positional indices, the PIVOTBY node saves `{ by: "field" | "value" | "calc", name, desc? }` (`PivotSort` in `pivotConfig.ts`), naming an axis field, a value field, or a calculated field ID. On every pass, `sort_position` (`nodes/backend_verbs.rs`) resolves that name against the live typed or wired lists so adding, removing, reordering, or regrouping other fields never shifts the sort target.
  - While a sorted field is temporarily absent (dropped from a wired list, missing from upstream data, or unwired), the axis falls back to default order and automatically restores the sort when the field returns. Removing a field explicitly through an editor clears its sort: Configure Fields and the Pivot view menu do so via `writePivotConfig`, dragging a calculated field back to the Fields list clears it, and removing a calculated field row on the card clears it. Regrouping a date field carries any sort on it to the new grouped name (`regroupField`).
  - Configure Fields' Sort picker lists every axis field, value, and active calculated field in both directions; a saved sort targeting a missing field remains visible marked `"(not on the pivot)"` rather than silently switching targets. Legacy saved graphs holding a numeric sort index treat it as no sort ([[B7]] preAlphaBreakFreely), and `validate-graph` rejects numeric sort values and index-based `calcPlace` entries with guidance toward the supported format.
  - A field sort sorts that level by default order (descending reverses the whole level, placing blanks first). A value sort reorders leaves flatly by that value's axis-wide aggregate (`percentof` scores by sum; text `min`/`max` scores by code unit per [[C24]] arraySemantics), placing blank, `NaN`, and error scores last and reordering only when the axis has multiple leaves.
- **Totals (`rowTotalDepth`, `colTotalDepth`):**
  - `0` adds no totals, `1` adds a grand total, `2` or more adds subtotals as well, and negative depths place totals before their groups. Totals require at least one field on the axis.
  - Subtotal levels equal `min(|depth| − 1, fields − 1)`; for each prefix length `p` from `1` up to that limit, every contiguous run of leaves sharing a `p`-field prefix receives a subtotal slot.
  - With positive depth, subtotals follow their run (inner levels first) and the grand total comes last; with negative depth, subtotals precede their run (outer levels first) and the grand total comes first.
- **Cell calculation:**
  - Each cell for value `v` aggregates the raw source cells across all covered row and column leaves with `v`'s function, so totals always re-aggregate source rows (a grand average is the mean of all source rows, not the mean of group averages). Combinations with no source rows are blank.
  - `percentof` evaluates `SUM(cell) / SUM(total set)`, where `relativeTo` selects the denominator: `0` column total, `1` row total, `2` grand total, `3` parent column group (leaves sharing all but the last column field), and `4` parent row group. A zero denominator yields blank, and errors propagate.
- **All values (`each`, PIVOTBY only):** The pivot lists a value instead of summarizing it, as Power Query's Don't Aggregate does: Operator in Columns and Store in Values heads a column per operator with its stores beneath.
  - A leaf's row repeats to the length of its longest listed cell, the k-th row holding each cell's k-th value in source order. Blanks keep their place, so two listed values from one source row stay side by side.
  - A summarized value or calculated field beside a listed one stands on its leaf's first row, so a sum downstream counts it once.
  - A listed value has no totals, takes no total column, and heads its columns with its own name. Where every value is listed, both total depths are ignored. A sort by it goes by how many values each row or column holds.
  - Its columns keep the source column's type, unit and format. Repeated rows carry `nth` in the layout, and Row Totals keeps the first of each.
- **Output schema and headers:**
  - Output columns contain one key column per row field (normalized via `makeHeaders`), followed by one body column per column slot and value.
  - Leaf key cells hold the row tuple; subtotal rows hold the prefix, `Total` in the next field, and blanks after; grand total rows place `Grand Total` in the first key column. Any key column receiving `Total` or `Grand Total` becomes a string column with other cells formatted via `formatFrameCell` (dates as `DD-MMM-YYYY`, logicals as `TRUE`/`FALSE`).
  - Body headers join column tuple values with ` | ` formatted via `key_text` (so dates keep their column format per [[C137]] datesNeverSerials and blanks print `null`). Grand total columns use `Grand Total`, and subtotal columns append `Total` to their prefix. When multiple values exist, ` | <value header>` is appended; with no column fields and one value, the header is just the value header. All body headers run through `makeHeaders`.
  - Summarized value headers use captions such as `Sum of Cost`, `Count of Projected Year`, and `Average of Cost` (`agg_caption`, matching the Pivot view's `FUNC_CAPTION` labels) so downstream charts and lookups never confuse an aggregate with a raw column. Calculated fields keep their given names. The Pivot view layout keeps raw field names and applies captions itself; GROUPBY totals keep the raw column name to match Excel's GROUPBY and totals-free GROUPBY (`pivot_value_names.rs` in core).
  - Body columns have type `number`, except `min` or `max` over a text column, which has type `string` ([[C24]] arraySemantics). Each body column keeps the unit produced by its aggregate (matching `groupBy`) and drops its display format; key columns carry neither unit nor format. Layout Details columns keep their source column formats ([[table-popup#The Pivot view]]).
- **Calculated fields:**
  - A calculated field is an explicit LAMBDA whose parameters bind column names ([[C50]] lambdaBindsByName), such as `LAMBDA(Miles, Gallons, SUM(Miles) / SUM(Gallons))`. It runs on every leaf, subtotal, and grand total over that cell's source rows (`pivot_frame_calc` and `PivotCalc` in `frame_verbs.rs`; `calc_fields` and `calc_cell` in `nodes/backend_verbs.rs`), passing each referenced column as a list of its values in those rows (Date columns as dates) so ratios of sums stay exact at every total level.
  - Because aggregation is explicit rather than Excel's implicit `SUM`, `AVERAGE`, `MAX`, `SUMPRODUCT`, `COUNTIFS`, and other functions all work; returning an unaggregated list yields `#SHAPE!` on multi-row cells (single-row cells unwrap single-item lists, making the error clear on multi-row cells).
  - Row references (`@`, `@x`) fail with `#REF!` because pivot cells span multiple rows, and any parameter naming a non-existent column fails with `#NAME?` (with a case-mismatch hint when applicable).
  - Columns with spaces work as bracketed parameters (`LAMBDA([Miles Driven], [Fuel Gallons], SUM([Miles Driven]) / SUM([Fuel Gallons]))`, per [[computed-columns#Names inside a row]]) or as direct `[Column]` body references (`SUM([Miles Driven]) / SUM([Fuel Gallons])` via `Eval::with_slices`). Bare names work identically: captures matching a column bind that column's slice (column names outrank captures, per [[C22]] rowFormulaRefs and `lambda_body`), captures not matching a column use their wired or typed LAMBDA card value, and an empty LAMBDA capture slot fails with `#NAME?` (tracked via `LambdaV::empty` / wire `empty`, with a case hint when close to a column name) so misspelled columns never evaluate silently to `0` or `#DIV/0!`.
  - Calculated field columns use headers `<name>` or `<column> | <name>`, take type `date` if all results are dates, `string` if all are text, and `number` otherwise, record `calc` in layout `funcs`, carry no unit, and display by their own name in the Pivot view ([[table-popup#The Pivot view]]).
  - On the PIVOTBY card, the Calculated fields section manages paired Name and `λ` sockets (`calcName{id}`, `calcFn{id}` via `PairedExtensibleInputs`, saved in `valueKeys`), empty by default; blank names default to `Calculated N`, unwired rows are skipped, and the card summary lists active calculated fields after `λ`.
  - In Configure Fields, each wired calculated field appears as a `λ` chip draggable anywhere in Values. Placements save in `calcPlace` (`CalcPlaces`, a list of `[id, place]` pairs): `place` is the name of the value field it precedes, `null` for after all values (the default for newly wired fields), or `false` when removed to the Fields list (leaving its cable attached, and restoring on drag-back or re-wiring via `inputUnwired`). Saving by value name rather than index preserves relative placement when values are added, removed, or reordered; if the anchor value is absent, the field appears after all values until it returns. Multiple fields at the same anchor maintain list order (`calc_fields_all`), which also defines their sort indices (`valuesWithCalcs` and `placesFrom` in `pivotConfig.ts`; `PivotCalc::at` in `pivot_frame_calc`). The layout exposes all wired field names by ID (`calcNames`, `calcFieldName`). Active calculated fields sort rows and columns just like values (scored by their cell result and saved by ID), while editing the formula stays on the LAMBDA card. When calculated fields are present, static shape prediction is disabled, and lazy upstream fetches also pull every column referenced in parameters, captures, or bodies (`body_names`).
- **PIVOTBY node behavior:**
  - When no value fields are configured, PIVOTBY forwards its input object unchanged. Saved fields absent from the current upstream Frame are skipped without deleting them from configuration so they resume once the column returns (marked in Configure Fields).
  - The PIVOTBY card's main Frame output contains leaf rows by leaf columns only—no subtotal or grand total rows or columns—so downstream sums and charts never double-count totals, and row key columns retain their native types and formats ([[table-popup#The Pivot view]]). `rowTotalDepth` and `colTotalDepth` still drive the Pivot view, Dashboard boxes, and Reports via `totals` carried on the layout (`split_pivot_totals` in `frame_verbs.rs`; `pivotLayout.ts` and `pivotAddress`).
  - Enabling **Export totals** (`exportTotals`, off by default in Configure Fields) adds two outputs: **Row Totals** (one row per leaf row with row keys followed by grand total and column subtotal columns) and **Column Totals** (one row per leaf column item with column keys, a `Value` caption column such as `Sum of Sales` or calculated field name when multiple values exist, and one column per total row headed like `East | Total` or `Grand Total`). Corner intersections appear only in the Pivot view; disabling `exportTotals` prunes cables on both outputs first.
  - Inside formulas, `PIVOTBY()` returns `#TYPE!` because Frames stay out of formulas ([[C15]] matricesInFormulas); if formula `PIVOTBY()` is ever re-enabled, spilling totals inline while the card separates them is an accepted difference.
  - Rows, Columns, and Values serialize as list literals via `listLiteralText` (`listLiterals.ts`) and parse via `csvList` so field names with commas or quotes round-trip cleanly. Every edit in Configure Fields calls `notifyGraphChanged` so changes persist even without a compute pass.
  - Configure Fields (`PivotEditorPopup.tsx`) uses HTML5 drag and drop (attaching the field name in `dragstart` for Firefox compatibility); the desktop shell disables Tauri's native file-drop interceptor (`dragDropEnabled: false` in `tauri.conf.json`) so Windows WebView2 delivers HTML5 drag events.
  - Per-field value exclusions (keyed by `pivot_cell_key` in `nodes/backend_verbs.rs`: blank as `""`, error as its code, logical as `TRUE`/`FALSE`, others via `String()`) combine with any wired logical mask into `filter`, removing excluded rows before aggregation.
  - On a lazy input, PIVOTBY reads the schema via a zero-row preview and fetches only columns needed for pivot fields, active filters, calculated fields, and Details (`detailFields`, pruned alongside fields). This async fetch participates in `beginPass` cancellation, discarding stale results if a newer pass starts.
  - **Grouped date fields:** Fields named `Years (When)`, `Quarters (When)`, `Months (When)`, `Weeks (When)`, or `Days (When)` derive period buckets from date column `When` before pivoting (`date_group_of`, `with_date_groups` in `nodes/backend_verbs.rs`): Years outputs numeric years, Quarters outputs text `2026 Q1` (sorting chronologically as text), Months outputs the first day of each month as a date formatted `MMM YYYY` (displaying `Jan 2026` and sorting by value), Weeks outputs the week's Monday date, and Days strips time of day. Blanks and errors pass through unchanged; buckets always represent distinct calendar periods (so Jan 2025 and Jan 2026 stay separate). An actual column with the same name takes precedence, non-date columns do not group, and lazy inputs fetch the underlying date column. Multiple groupings can nest (`Years › Months`). Configure Fields (`regroupField` in `pivotConfig.ts`, renaming in place and clearing filters on the old grouping) and the Pivot view menu expose Group By; `key_text` formats column headers using custom date patterns (such as `Jan 2026`), and the layout preserves `rowFormats` and `colFormats` for the Pivot view.
  - **Source column metadata and filter UI:** Each compute caches `sourceColumns` (name, type, distinct keys, and `distinctTotal`) so Configure Fields opens without re-fetching. Fields with active exclusions sort all keys (numbers/dates numerically, text by code point per [[C59]] byteStringOrder, blank last) capped at 10,000 entries while `distinctTotal` records the full count; other fields sample only their first 200 first-seen keys (unfetched columns on lazy inputs keep empty lists). Row filtering checks exclusions via a hash set lookup per row. `PivotFilterList.tsx` provides text search, All/None over search matches, Only (leaving values beyond the 10,000 cap untouched), a hierarchical year › month › day tree for dates (flattening during search), virtualized rendering, a draggable bottom edge, a cap notice (`first 10,000 of 25,310 values`), and corner resizing on Configure Fields.
- **Tests:**
  - `frameVerbs.test.ts` covers re-aggregating totals, top totals, per-value functions, grand total columns, value and field sorting, masks, `percentof`, extra functions, and composite headers.
  - `pivotNodeFilter.test.ts` covers field names with commas/quotes and preserving missing fields.
  - `pivotDateGroups.test.ts` covers date buckets, headers, `Years › Months`, grouped filters, non-date sources, real-column precedence, lazy inputs, and regrouping.
  - `pivotFilterValues.test.ts` covers sorted filter keys, blank-last ordering, the 10,000 cap, and filtering 12,000 rows with 5,000 hidden keys.
  - `pivotLayout.test.ts` covers the attached layout and Details ([[table-popup#The Pivot view]]).
  - `lazyChain.test.ts` verifies that PIVOTBY fetches only its referenced columns from a lazy upstream.

### window

- **Op:** `{ kind: "window", partitionBy, orderBy?, orderDir?, fn, column?, as, n? }` computes one column per partition and writes it back in original row order without modifying other columns.
- **Partitions and ordering:** Partitions group by distinct `partitionBy` tuples via `cell_key` (empty means the entire Frame). Within each partition, rows either keep input order or sort stably by `orderBy` (placing blank, `NaN`, and error keys last, with `desc` reversing present keys and treating `NaN` like blank, matching Sort). `N` equals `max(1, round(n ?? 1))`.
- **Errors and placement:** Any unknown partition, order, or value column fails with `#REF!`, and an unknown function name fails with `#VALUE!`. If a column named `as` (or `fn` when `as` is blank) already exists, it is replaced by appending the new column at the end.
- **Value handling:** Arithmetic window functions read a numeric view of `column` (finite and infinite numbers as numbers, logicals as `1`/`0`, and `NaN` or text as blank), while `lag`, `lead`, `first`, and `last` read raw cells. An error cell anywhere in a partition's value column propagates to every row in that partition for cumulative, difference, rolling, group, share, `first`, and `last` functions.

| Function | Result per row (`p` is 1-based position in the ordered partition, `m` is partition size) |
|---|---|
| `row_number`, `cumcount` | `p` |
| `rank` | Competition rank on the order key (ties share the first tied position); `p` without an order column; blank key gives blank |
| `dense_rank` | Dense rank counting distinct keys; `p` without an order column; blank key gives blank |
| `percent_rank` | `(rank − 1) / (ranked − 1)`, where `ranked` is the count of rows with a present key; `0` when `ranked ≤ 1` |
| `ntile` | `floor((p − 1) × N / m) + 1` |
| `cumsum`, `cumavg`, `cummin`, `cummax` | Aggregate over present values up to this row; blank when this row's value is blank |
| `lag`, `lead` | Raw value `N` rows before or after (including blanks); blank past partition edges |
| `diff` | Current value minus previous row's value; blank when either is blank |
| `pct_change` | `(cur − prev) / prev`; blank when either is blank (checked first); `#DIV/0!` when `prev` is `0` |
| `rolling_sum`, `rolling_avg`, `rolling_min`, `rolling_max` | Aggregate over present values in the last `N` rows; blank until `p ≥ N` or when this row's value is blank |
| `group_sum`, `group_avg`, `group_min`, `group_max` | Partition aggregate broadcast to every row; blank when the partition has no present values |
| `group_count` | Count of present values in the partition (`0` when none) |
| `share` | Current value divided by partition sum; blank when current value is blank (checked first, so an all-blank partition stays blank); `#DIV/0!` when sum is `0` |
| `first`, `last` | First or last raw value in the ordered partition, broadcast to every row |

- **Output types and units:** `lag`, `lead`, `first`, and `last` preserve the value column's type; all other window functions produce `number`. Units carry over for cumulative, `lag`, `lead`, `diff`, rolling, group sum/avg/min/max, `first`, and `last` functions, but not for ranks or counts. On offset-scale temperature readings (matching `groupBy`), `cumsum`, `rolling_sum`, `group_sum`, `share`, and `pct_change` return `#POINT!` on every row, and `diff` returns a kelvin delta (`Δ°C`/`Δ°F` remains a known gap).
- **Window node:** The Window node always passes `orderDir: "asc"`, derives `as` from the function label and Value column when blank, includes `n` only for functions that use it, and passes through when a value-reading function has no Value column. On a Cube input, `window_cube` (below) appends the computed column and the output socket adopts the Cube rank.
- **Tests:** `frameReadings.test.ts` covers Window over temperature readings (including Cubes); `frameVerbs.test.ts` covers unit retention on running sums versus ranks.

### fillBlanks

- **Op:** `{ kind: "fillBlanks", columns, dir: "down" | "up" }` fills blank cells from adjacent non-blank values.
- **Cells and errors:** In each listed column (or all columns when `columns` is empty), every `null` cell copies the nearest non-blank value above (`down`) or below (`up`), leaving leading (for `down`) or trailing (for `up`) blank runs empty. Error cells count as present values: they are never overwritten and propagate forward/backward into subsequent blanks.
- **Edges:** Any unknown column fails with `#REF!`.

### replaceValues

- **Op:** `{ kind: "replaceValues", column, find, replaceWith, mode: "cell" | "substring", matchCase? }` replaces matching cell values or substrings.
- **Scope and edges:** The verb targets `column` or every column when `column` is blank. An empty `find` acts as the identity, and an unknown column fails with `#REF!`.
- **Case sensitivity:** Text matching ignores case unless `matchCase` is set (controlled by the `Aa` toggle beside Find, matching Filter); logical matching always ignores case.
- **Substring mode (`substring`):** In string columns only, every literal occurrence of `find` is replaced without regular expressions (`replace_caseless` when case-insensitive), leaving surrounding text intact.
- **Whole-cell mode (`cell`):** Blank and error cells never match; otherwise a cell matches when:
  - In a number or date column, its value equals `decimal_from_text(find)` (so `5.0` and `5` both match `5`, while non-numeric `find` matches nothing).
  - In a logical column, its `TRUE`/`FALSE` string equals uppercased `find` (so `1` and `0` never match).
  - In a string column, its text equals `find` (case-sensitive when `matchCase` is set, otherwise case-insensitive).
- **Replacement parsing ([[C58]] tableInputRawText):** Each matched cell parses `replaceWith` into the column's type:
  - Blank text becomes `null`.
  - Number columns require a finite number, date columns parse via `date_text_serial`, and logical columns accept case-insensitive `true`/`1` or `false`/`0`.
  - Text that cannot parse for the column's type writes `NaN` into each matched cell (matching Frame Input rather than silently skipping or blanking it), so replacing `5` with `apple` in a number column writes `NaN` and surfaces `#DOMAIN!` in downstream totals; picking Text type upstream lets the same card write `"apple"` as text.
  - String columns accept replacement text verbatim. The verb never fails the Frame over an unparseable replacement, and `raw` is dropped from rewritten columns.
- **Replace Values node:** Find and Replace accept wired values of any type (converted to text via `filter_value` in `nodes/verbs.rs`, matching Filter), while typed values stay exact as typed.
- **Tests:** `frameVerbs.test.ts` covers whole-cell matching, `NaN` on unparseable replacements, and dropping `raw`; `frameNodeBackend.test.ts` covers wired numbers/booleans and verbatim typed Find/Replace values.

### formats

- **Op:** `{ kind: "formats", formats }` stamps each named column's display `format` without modifying cells (`with_formats` in `frame_verbs.rs`).
- **Producer:** No user-facing card emits this op directly; the coercion wrapper appends it to a lazy node's output ref to apply `frameFormatStore` picks ([[C118]] formatTravelsWithValue) identically to materialized Frames.
- **Edges:** Named columns keep their units, unknown column names are ignored, and a `pivot` followed only by `formats` ops preserves its attached layout.
- **Tests:** `frameBackend.test.ts` verifies that format picks ride as an op in lazy plans.

### join

`join_frames(left, right, { leftKeys, rightKeys, how, asofDirection?, asofTolerance? })` joins two Frames (or Cubes with nested columns).

- **Cube inputs:** When either side is a Cube (such as a vault folder's notes), `join_side` (`nodes/backend_verbs.rs`) attaches a row-number column, joins the plain scalar columns, and `with_nested` reattaches nested list/Frame/Cube columns into a Cube output (filling unmatched rows with blanks and dropping the temporary row-number columns). Two plain Frames (or Cubes with no nested columns) output a Frame; the Join node's Left and Right inputs accept Frames or Cubes and its output adopts the matching rank (`linkTarget.test.ts`).
- **Key validation and matching:**
  - Each left key pairs with the right key in the same place, and a row matches where every pair does. Different counts (`#VALUE!`, `Each left key matches the right key in its place, and there are <n> left and <m> right`) and a column named twice on one side (`#VALUE!`) are refused. (`join_keys.rs` covers several keys.)
  - Both columns of a pair must exist (`#REF!`) and share the same column type (`#TYPE!`, `Join keys must share a type ("<left>" is <l>, "<right>" is <r>)`), except for `cross` joins, which require no keys ([[C10]] socketLattice).
  - Key cells compare case-sensitively by `cell_key`. `null`, error, and non-finite keys never match anything (not even identical values), and one in any key keeps its row from matching, though unmatched rows still flow through outer joins.
- **Whole-row joins (`join_whole_rows`):** Leaving both keys blank (including whitespace) matches whole rows across all columns shared by exact case-sensitive name in the left Frame's order:
  - One-sided columns do not participate in matching and carry through as non-key columns.
  - Shared cells compare via `cell_key` like Distinct, so blanks match blanks and identical error codes match (ensuring every row matches itself in a copy of its own Frame).
  - Each shared column must have the same type on both sides (`#TYPE!`, `Join columns must share a type ("<name>" is <l> on the left, <r> on the right)`), and shared unit-locked number columns convert like keys. Having zero shared columns fails with `#VALUE!` (`The tables share no column to match rows on. Name a key, or give them a column in common`).
  - Duplicates fan out in `inner`, `left`, `right`, and `outer` joins, while `anti` removes every copy of any row present on the right. Each shared column appears once in the output under the left's name, filled from whichever side provides the row.
  - `asof` always requires a key column (waiting empty on the card, or failing with `#VALUE!` `An as-of join needs a key column` on the plan path). Supplying only a right key with a blank left key fails with `#VALUE!` (`Name the left key too, or leave both keys blank to match whole rows`) once both tables are wired. Empty key fields display placeholders `whole rows` (Left keys) and `as left` (Right keys) ([[D96]] emptySlotShowsItsValue). (`join_whole_rows.rs` in core tests all whole-row cases.)
- **Unit-aware keys ([[C25]] firstClassUnits):**
  - When both numeric columns of a pair carry different units of the same dimension, `join_key_transform` converts the right key into the left key's unit via `right × scale + offset` (handling temperature offsets so `0 °C` matches `273.15 K`). Treating each unit as affine to base SI (`base = a·x + b`), `scale = a_right / a_left` and `offset = (b_right − b_left) / a_left`.
  - `convert_key` rounds half-up at the 15th significant digit of `max(|right × scale|, |offset|)` (zeroing residuals below that precision using exact decimal expansion matching JavaScript `toPrecision`), so `68 °F` matches `20 °C`, `32 °F` matches `0 °C`, and `0.3048 m` matches `1 ft`.
  - The transform applies only to numeric keys and skips identity transforms. Mismatched dimensions or distinct currencies fail with `#UNIT!` (`Join keys measure different things (<l> and <r>). Convert one key first`). A unit on only one side performs no conversion.
- **Output layout (equality and as-of joins):** Output columns include every left column followed by every right column except the right keys, normalized via `makeHeaders` (colliding right columns become `name2`). Each key appears once under the left key's name (carrying the left key's unit and format, with right-only outer rows converted into the left key's unit). Unmatched cells are `null`, and every column preserves its source unit and format (including `semi` and `anti`).

| `how` | Rows |
|---|---|
| `inner` | For each left row in order, one row per matching right row in right order (fan-out). |
| `left` | As `inner`, plus each unmatched left row once in place. |
| `right` | For each right row in order, one row per matching left row in left order, or the unmatched right row alone. |
| `outer` | All `left` join rows, followed by each unmatched right row in right order. |
| `semi` | Matching left rows in order with no fan-out, keeping left columns only (with units and formats). |
| `anti` | Unmatched left rows (including null and non-finite keys) in order, keeping left columns only. |
| `asof` | Every left row once in order, paired with at most one right row (no fan-out). |
| `cross` | Cartesian product of left and right rows (left-major) with all columns from both sides (keeping units and formats, names via `makeHeaders`) and no keys; an empty side yields zero rows with full headers. |

- **As-of join rules:** The last key pair is the nearest one, and any before it match exactly, so each left row looks only among the right rows that share them. The last pair must be `number` or `date` (`#VALUE!`, `As-of join requires a numeric or date key`). Finite right keys sort ascending (ties in row order). `backward` (default) picks the last right key `≤` left key, `forward` picks the first right key `≥` left key, and `nearest` picks the closer key (breaking ties backward); exact matches always win. Matches farther than `asofTolerance` (when set) are rejected, and left rows with blank or non-finite keys never match. An unknown `how` fails with `#VALUE!`.
- **Join node:** Left keys and Right keys are text lists, as GROUPBY's keys are: typed names take commas, a name holding a comma takes quotes, and a blank among wired names is `#VALUE!` beside others and blanks the output when it is null. Blank Right keys reuse the Left keys; blank Left keys output nothing unless `how` is `cross` (or both keys are blank for whole-row matching). Tolerance is read only for `asof`, and a wired blank in Tolerance or a wired blank key makes the output blank.
- **Row counts on the Join node:** One small line above the result (`JoinNote.tsx`, `9 unmatched, 1 repeated`, both sides together) says when the output's rows aren't the ones a person would assume, and is absent when every count is zero. Its (i) (`InfoButton`) opens the breakdown: the values that missed, by side and reason.
  - **Which rows count:** left rows with no match and left rows with several (each in the output once per match) for `inner`, `left`, `outer`, and `asof`; right rows instead for `right`; unmatched right rows as well for `inner` and `outer`. Right rows matched by several left rows are not counted outside a `right` join: many orders sharing one customer is an ordinary lookup. `semi`, `anti`, and `cross` report nothing, and an error or an unwired table clears the report.
  - **Reasons (`join_report.rs`):** the first that holds, so each row is told once. A key is blank, or an error; a key's value isn't in the other table's column, tried in key order; every value is there but never in one row; no as-of row is close enough. A whole-row join has no blank reason, since a blank matches a blank there.
  - **Values:** each reason lists its 8 commonest values with their row counts, then how many more. A missing text value names the other table's value that differs only in capitals or outer spaces. A right key converted to the left key's unit shows in that unit.
  - **Cost:** the report reads the pairs the join already built, only `join_frames_reported` asks for it, and a side with nothing to tell stops at its counts.
- **Tests:** `joinUnits.test.ts` covers cross-unit keys, rounding, temperatures, dimension/currency errors, one-sided units, outer-join right keys, and metadata preservation; `frameVerbsEdge.test.ts` covers joins with empty sides.

### append

- **Function:** `append_frames(frames)` stacks Frames vertically in order, matching columns by exact name.
- **Columns and types:** Output columns are the union of column names in first-seen order; Frames missing a column contribute blanks for their rows. Conflicting column types across Frames fail with `#TYPE!` (`append: column "<n>" is <t1> in one frame and <t2> in another`) without implicit coercion.
- **Units and formats:** A column retains its unit or format only if every Frame containing that column agrees exactly (including display unit); a Frame containing the column with no unit disagrees with one carrying a unit, while Frames omitting the column do not vote.
- **Append node:** The Append node stacks wired inputs in row order and passes a single Frame through unchanged.
- **Tests:** `frameVerbsEdge.test.ts` covers unit/format agreement and appending empty Frames.

### bindColumns

- **Function:** `bind_columns(frames)` concatenates columns from each Frame side by side in order, normalizing names via `makeHeaders`.
- **Rows and metadata:** The output row count equals the longest input Frame (padding shorter Frames with blanks), zero-column Frames contribute nothing, and every column retains its unit and format.
- **Bind Columns node:** The Bind Columns node passes a single Frame through unchanged.
- **Tests:** `joinUnits.test.ts` verifies unit and format retention across `bindColumns`.

## Eager verbs outside the seam

These verbs execute eagerly in `frame_fns.rs` over collected values rather than through `FrameOp` plans or corpus fixtures. Their node outputs are snapshot-tested alongside all other node classes in `fixtures/core/nodes/<Class>.json.gz`, replayed by `nodes.rs` (in `solenoid-core`) and `coreNodes.test.ts` ([[node-bodies]]).

### Verbs on a Cube

- **Cube column verbs (`select_cube_columns`, `window_cube` in `nodes/verbs.rs`):** These implement the Columns and Window nodes when the input object is a Cube:
  - `select_cube_columns` keeps listed columns in order (failing with `#REF!` on any missing name) or drops listed columns (ignoring absent names).
  - `window_cube` extracts only the partition, order, and value columns via scalar conversion (failing with `#SHAPE!` if any of them contains a list, Frame, or Cube cell), plus a hidden row index to preserve row count when a window function reads no column. It runs `window_frame` on those columns and appends (or replaces) the output Cube column with the unit and type returned by the Frame window (for example, lagging a date column produces a date column).
  - All other columns, including nested cells, pass through untouched, allowing a vault Cube (whose `tags`, `links`, and `embeds` are lists) to run a rolling average and trim down to flat columns for charting.
- **Cube row verbs (`sort_cube`, `distinct_cube`, Head's slice, and `filter_cube` in `nodes/verbs.rs`):** These implement row verbs on a Cube input:
  - Row ordering reuses the Frame index kernels over a scalar view of the target column (using its declared type if present, else `inferColumn`, so a declared text column sorts as text; any nested list or table cell fails with `#SHAPE!`), guaranteeing identical sort, distinct, slice, and filter behavior between Frames and Cubes.
  - Every column, including nested cells, carries along by reference.
  - `distinct_cube` keys across the columns Distinct names, or every column, encoding nested cells structurally.
  - `filter_cube` adds the four list-cell ops: scalar cells act as single-item lists, blanks act as empty lists, membership folds case unless `matchCase` is set, and `listContainsAny`/`listContainsAll` split criteria on commas. Applying a scalar op to a list column fails with `#SHAPE!`.
- **Computed and added columns:** The Computed Column and Add Column nodes also output a Cube when given a Cube input ([[computed-columns]]).
- **Tests:** `cubeRowVerbs.test.ts` covers sort, distinct, head, and filter on Cubes versus Frames, whole-row retention, list-cell ops and `#SHAPE!`, Computed Column and Add Column on Cubes, and declared column types.

### Nest and Unnest

- **Nest (`nest_frame(f, keyColumns, nestedName = "items")`):** The Nest node groups a flat Frame into a Cube—the single-Frame counterpart of Nest Join and the inverse of Unnest:
  - Each distinct key tuple (by `cell_key`, in first-seen order) produces one row containing the key columns (preserving their type and format so date keys remain date-matchable in Cube XLOOKUP) plus one nested column holding the matching non-key rows as a sub-Frame (preserving type, unit, and format).
  - A blank nested name defaults to `items`, all output names run through `makeHeaders`, and any missing key column fails with `#REF!`.
- **Unnest (`unnest_cube(c, nestedColumn)`):** The Unnest node expands one level of a nested column (failing with `#REF!` if the nested column is missing):
  - Each cell in the nested column votes on container kind: non-empty lists vote list, Frames vote Frame, Cubes vote Cube, and empty lists abstain because they represent zero children. Mixing two kinds fails with `#TYPE!` (`nested cells must all be lists, all tables, or all cubes`). If no cell votes, the list path runs when any cell is an empty list; otherwise the Frame path runs.

| Path | Result |
|---|---|
| List | Returns a Frame. Each parent row repeats once per list item under the same column name (so a `Predecessors` list round-trips into Schedule's Links input). An empty or missing list keeps its parent row once with a blank cell so tasks without predecessors survive. All columns re-infer their types, and parent columns keep their formats. |
| Table | Returns a Frame. Each parent row repeats once per child row with child columns appended in first-seen order across all child sub-Frames (each column takes the type from the first child containing it and pads with blanks for children lacking it, ensuring columns present only in later children are never dropped). Parent rows with zero child rows (including empty lists alongside tables) are omitted. Parent columns re-infer and keep formats, child columns keep type, unit, and format, and names run through `makeHeaders`. |
| Cube | Returns a Cube one level shallower. Columns gather across all child Cubes exactly as in the Table path, preserving column types, formats, and deeper nested columns so a depth-2 Cube unnests to depth 1 and a second Unnest yields flat rows. |

- **Tests:** `frameVerbs.test.ts` covers Nest/Unnest round-trips, key types, units, formats, missing columns, peeling a depth-2 Cube, the list path, mixed-kind `#TYPE!`, and empty lists alongside tables.

### Frame tidies

These Power Query-style column and row verbs return new Frames with output names normalized through `makeHeaders`. `splitColumn`, `addIndex`, `mergeColumns`, and `dropBlankRows` are also `FrameOp` variants executed lazily like relational verbs, while Headers (`promoteHeaders` and `demoteHeaders`) and `transposeFrame` run directly.

| Function | Card | Rule |
|---|---|---|
| `splitColumn(f, column, delimiter, names?)` | Split Column | Splits each cell's display text (`formatFrameCell`, so dates split as `15-Mar-2023` and logicals as `TRUE`) on `delimiter` into `N` string columns, where `N` is the maximum part count across rows. Short rows pad with blanks, blank or error cells yield blanks, and the new columns replace `column` in place using trimmed `names` (auto-numbering parts beyond `names`) or `<column> 1` … `<column> N`. An empty delimiter returns the Frame unchanged. |
| `add_index_column(f, name, start)` | Add Index | Prepends a number column counting up from `start` (default `1`) by `1`, named trimmed `name` (default `Index`). Because the index column precedes existing columns, `makeHeaders` renames any colliding existing column. |
| `mergeColumns(f, columns, separator, name)` | Merge Columns | Requires at least two columns (`#VALUE!`, `Merge needs at least two columns`). Joins each row's display text (`formatFrameCell`, formatting errors as codes and blanks as `""`) with `separator` into one string column named trimmed `name` (default `Merged`) at the first source column's position, removing the source columns. This is the inverse of Split Column. |
| `promoteHeaders(f)` | Headers | Turns the first row into column names (blank or error cells become `Col{i}`, other cells use trimmed display text, deduplicated via `makeHeaders`), removes the first row, and keeps all column types. Empty Frames return unchanged. |
| `demoteHeaders(f)` | Headers | Inserts existing column names as row 0, renames columns to `Col1`, `Col2`, …, and converts every column to `string` using display text (passing blanks and errors through) because the header row is text. |
| `transposeFrame(f)` | TRANSPOSE | Implements Excel `TRANSPOSE` with headers: column 0's cells become the new column names (following Promote Headers rules), column 0's name remains the first column's header, and the first column holds the old headers as text. All remaining columns swap axes and must share a type (`#TYPE!`, `Transposed columns must share a type (…)`, matching Unpivot), keeping their unit when all agree. TRANSPOSE exposes this via its Frame shape mode (`transpose_card`, `applyShapeMode`) with dedicated Frame sockets, while Table mode uses grid sockets (widening lists to 1-row tables) and is the only mode offering Rotate 90° because a quarter turn would place headers along a side. |
| `dropBlankRows(f, mode)` | Drop Blank Rows | In `all` mode, removes rows where every cell is blank (spacer rows); in `any` mode, keeps only rows with no blank cells. Error cells count as present values, not blanks. |

- **Constrained-entry helper:** `distinctColumnValues(cells, isExcluded?)` (`TablePopup.tsx`) returns distinct non-blank cell texts (`null` and `""` skipped) in first-seen order while skipping entries rejected by `isExcluded` (used to exclude error codes).
- **Tests:** `frameVerbs.test.ts` covers Split Column, Add Index, Merge Columns, Promote/Demote Headers, Drop Blank Rows, and dropping `raw` on row and value verbs.

### Lookup over a Frame

The XLookup node searches a Frame or Cube for a matching row or column; Frames convert via `frameToCube` first so one implementation serves both.

- **Input normalization:** `xlookup` (`nodes/frames.rs`) passes Cubes and Frames directly and converts matrices to Frames by rows. Because the Table input sets `noWidenInputs`, wired Frames preserve column types (so date columns match ISO date lookups) while bare scalars or lists reach the node's shape guard and return `#VALUE!` suggesting Build Frame instead of silently widening. Behind that guard, fallback helpers widen a flat list to a 1-row Frame and a scalar to a 1×1 Frame.
- **Output typing:** The Table input adopts the wired object and the output projects from it (`passthrough`, `project`): a named Return column on a Frame of known shape projects that column's element family onto the combo rung (so date cells display as dates rather than serials per [[C137]] datesNeverSerials), a blank Return with a single lookup returns a 1-row Frame or Cube, and all other cases stay `trueany`.
- **Across direction (`direction`):** Switching `direction` between Rows and Columns lets XLookup search horizontally across columns:
  - Columns mode replaces In column and Return with numeric fields In row and Return row (pruning departing cables first).
  - `xlookup_across` (`nodes/frames.rs`) searches column headers (or 1-based row `inRow` when specified) and returns either the matched column as a list or its cell at `returnRow`, failing with `#REF!` if a row index exceeds the table height.
  - Match mode, First/Last, If not found, and list lookups work identically to Rows mode. Header names compare case-insensitively as text, while numeric rows parse numeric lookup strings as numbers. Output typing is known only when a typed lookup matches a known column name case-insensitively; otherwise it stays `trueany`.
- **Row matching (`lookupRowIndex` in `frame_fns.rs`):** `lookupRowIndex(cube, lookupColumn, lookup, matchMode = "exact", searchMode = "first")` returns the 0-based matching row index or `-1`:
  1. The lookup column must exist at the top level (`#REF!` if absent); nested cells are never searched.
  2. The key type comes from the column's declared type (allowing ISO date matching on date columns). Untyped hand-built Cube columns fall back to `infer_cube_key_type` (all numbers → `number`, all booleans → `logical`, anything else → `string`, ignoring blanks and errors and never inferring `date`).
  3. `lookup_needle` (`frame_fns.rs`) parses the lookup text according to the key type: logical via `logical_or_type_error` (`#TYPE!` on invalid text), date as a serial for plain digits or via `parse_date` (ambiguous or invalid dates become `NaN`, matching nothing), number via `decimal_from_text`, and string verbatim.
  4. For unit-locked key columns (stored as base-SI `UnitCell` objects after `frameToCube`), `keys_in_display_unit` converts every key into the first keyed cell's display unit (or base SI if unitless) and rejects keys of incompatible dimensions, so searching `5` in a USD column finds \$5 for both exact and approximate matches, matching formula XLOOKUP ([[C25]] firstClassUnits, [[unit-flow#Expression]]).
  5. Matching delegates to `xmatch_index` so the XLookup node and formula XLOOKUP never diverge. String keys match case-insensitively; blank, error, and container cells never match.
- **Match and search modes:**
  - `matchMode` reuses Filter's ops in Filter's order ([[B11]] maximalMerge), labeling the four ordering ops as nearest matches (`≤` equal or nearest below, `≥` equal or nearest above, `＜` nearest below, `＞` nearest above): `eq` (default), `lte`, `gte`, `lt`, `gt`, `neq`, `contains`, `startsWith`, `endsWith`, `isblank`, `notblank`.
  - `eq`, `lte`, and `gte` match Excel's match_mode `0`, `-1`, and `1` (exact match, or closest value at most / at least the lookup; text compares case-insensitively in code-point order per [[C59]] byteStringOrder). `lt` and `gt` select the closest key strictly below or above. All four ordering modes reject logical columns with `#VALUE!` (`A closest-match lookup needs a number, date or text column`) and require a finite lookup for number/date keys.
  - All other ops pick the first (or last, when `searchMode` is `last`) row passing `compile_filter` (so text predicates on non-text columns raise Filter's `#TYPE!`, and `isblank`/`notblank` ignore the lookup value). Frame, Cube, and Across lookups all route through `lookupRowIndex`.
  - `searchMode` (`first` default, or `last`, matching Excel's search_mode `1` and `-1`) selects which tie wins among equal keys.
- **Return value:** `lookupCell(cube, lookupColumn, returnColumn, …)` validates `returnColumn` (`#REF!` even on miss) and returns the matched cell intact (preserving nested Frames or Cubes) or `undefined` on miss. Leaving Return blank (displaying `all`) returns a 1-row Frame via `frameRowAt` (dropping `raw`) or a 1-row Cube via `cube_row_at` (preserving nested cells and types).
- **Tests:** `frameLookup.test.ts` verifies XMATCH parity, cell and whole-row returns, type-preserving coercion and scalar/list guards, approximate matching, unit-locked keys, Across mode, and Filter-op match modes.
