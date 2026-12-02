---
aliases: ["Frame model and relational verbs"]
tags: [spec, computation]
---
<!-- [[C58]] -->
<!-- [[C130]] rustCore, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C59]] byteStringOrder, [[C10]] socketLattice, [[C25]] firstClassUnits, [[B17]] typedValueModel, [[C23]] calcModes -->

# Spec: Frame model and relational verbs

Serves [[C130]] rustCore, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C59]] byteStringOrder, and [[C10]] socketLattice. This spec defines the Frame and Cube data models, lazy execution, and every relational, reshaping, and analysis verb.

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

## The Frame value

### Shape

A Frame is a `FrameValue` object with the structure `{ __frame: true, columns: FrameColumn[] }`. Code identifies a Frame solely by the `__frame` marker field via `isFrameValue`, never by structural inspection, so wildcard sockets (including `trueany`) recognize Frames uniformly. Three optional fields appear only when a lazy Frame materializes into concrete columns, such as a card preview:

| Field | Set when | Meaning |
|---|---|---|
| `__totalRows` | A head-N card preview is materialized | The true row count when only the first N rows are populated in `columns`. |
| `__ref` | A head-N card preview is materialized | The underlying lazy handle, so the table popup and Copy CSV fetch the full Frame instead of exporting the preview. |
| `__approx` | A sketch-mode aggregate is materialized | `{ factor }`: sum and count columns were scaled up from a sample, so chips must never present them as exact. |

Each entry in `columns` is a `FrameColumn`:

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Unique column name within the Frame (see Names). |
| `type` | `"number" \| "string" \| "date" \| "logical"` | The column's element family. A date column stores day serials, and this type tag is the only marker identifying those numbers as dates ([[C44]] dateSerials). |
| `values` | `FrameCell[]` | One cell per row: `number \| string \| boolean \| null \| SolError`. |
| `unit` | `ColumnUnit`, optional | Present only on number columns. Cells store bare magnitudes as typed in the display unit, not base SI ([[C25]] firstClassUnits). |
| `format` | `FormatAnnotation`, optional | Display format stamped by the producing node; never persisted to saved files. |
| `raw` | `string[]`, optional | Source text per cell before type inference, present only on source Frames (Frame Input or imports). A blank cell stores `""`. |

```mermaid
mindmap
  root(("a Frame"))
    ["columns: FrameColumn, one per column"]
      ["name: unique in the frame"]
      ["type: number, string, date or logical"]
      ["values: one cell per row"]
      ["unit: number columns only, cells as typed"]
      ["format: stamped by the producer, never saved"]
      ["raw: source text, source frames only"]
    ["only at a materialization boundary"]
      ["__totalRows: a preview's true row count"]
      ["__ref: the lazy handle behind a preview"]
      ["__approx: a sketch-mode scale factor"]
```

- **Tests:** `frame.test.ts` verifies that `isFrameValue` accepts constructed Frames and rejects all other values.

### Rows

- A Frame has no intrinsic row identifier; a row is identified purely by its positional index.
- The Frame's row count equals the length of its longest column (`frameRowCount`), and reading past the end of a shorter column returns `null` via the core's `cell_at` (`frame.rs`), so ragged columns behave as if padded with blanks.
- Every verb returns a new Frame and never mutates its input Frames.
- Any verb that reorders, filters, or rewrites cells (`sort`, `distinct`, `head`, `filter`, `slice`, `fill`, `replace`, drop blank rows, and every verb built on `reorder_rows`) drops `raw`, because derived columns no longer correspond to original source text.
- **Tests:**
  - `frameVerbCorpus.test.ts` verifies that every corpus case leaves its input Frames untouched.
  - `frameVerbsEdge.test.ts` verifies that a column shorter than the Frame's row count produces blanks through a row verb.

### Names

- **Header normalization (`makeHeaders(names, ncols)`):** Every builder and verb that produces new column names runs them through `makeHeaders(names, ncols)` (mirrored in Rust by `make_headers`). It always returns exactly `ncols` names: each input name is trimmed, blank names become `Col{i+1}` (1-based position), and duplicates receive the smallest unused integer suffix starting at `2` (for example, `Date, Name, Date` becomes `Date, Name, Date2`). Processing runs left to right, so the later colliding column is renamed.
- **Strict lookup (`require_column`):** Every relational verb that references a column looks it up with an exact, case-sensitive match. A missing column fails with `#REF!` and the message `column "<name>" not found`.
- **Loose lookup (`getColumn`):** `getColumn` (used by SUMIFS and the `column` backend call, mirrored by `engine_column`) trims the name, tries an exact case-sensitive match first, and otherwise accepts a bare integer string as a 1-based column index. A blank name, missing name, or out-of-range index returns `null`.
- **Get Column node lookup:** The Get Column node matches column names only and never interprets an integer string as a column position, preventing ambiguity when a column is named `"2"`. A blank column name on Get Column returns blank, while an unmatched name returns `#REF!` listing the available columns (`no_such_column` in `nodes/verbs.rs`), matching the relational verbs rather than feeding a blank into downstream aggregates like SUM.
- **Adding columns (`addColumn(f, name, values, type = "number")`):** `addColumn` appends a new column or replaces an existing column with the same name in place. A trailing `Name (unit)` suffix is stripped first and applied as the unit on number columns. Appended names are deduplicated via `makeHeaders`, and replacing an existing column drops its `raw` array. The Add Column node pads any input list shorter than the Frame's row count with blanks.
- **Tests:** `frame.test.ts` covers `makeHeaders`, `getColumn` by name and index, `addColumn`, and Add Column padding a short list.

### Building a Frame

| Builder | Input | Rule |
|---|---|---|
| `buildFrame(matrix, names?)` | Numeric row-major matrix | Every column is typed as number; missing cells (including ragged rows) become `null`; `Name (unit)` headers lock column units; column count comes solely from the matrix. |
| Build Frame node (core body) | Matrix of any cell values | Each column is typed by `typedColumn`: an adopted matrix socket's element family applies to every column, while an unadopted socket infers each column independently. A numeric matrix produces the exact same Frame as `buildFrame`. |
| `frameFromCells(headers, rows)` | Row-major cells (HTML tables, tests) | Each column runs through `inferColumn`; width is the maximum of the header length and the widest row. |
| `csvToFrame(text)` (`frameBackend.ts`) | CSV text | Parsed on the Rust core ([[#Reading CSV text]]): the first row supplies column headers, each column is typed as `inferColumn` types text, and width follows `frameFromCells`. |
| `frameFromRecords(records)` | JSON array of objects | Columns are the union of keys in first-seen order; missing keys in any record become `null`. |
| `frameFromRows(rows, headers?)` | JSON array of arrays | Positional columns built from row arrays. |
| `frameFromColumnar(obj)` | `{ col: [values] }` map | Each entry becomes a column; a scalar value becomes a single-row column. |

- **Socket type mapping:** `colTypeForSocket(dataType)` maps a socket's element family to `"number"`, `"string"`, `"date"`, or `"logical"`, returning `null` for wildcard rungs or `complex` so callers fall back to inference.
- **Display formatting:**
  - `formatFrameCell(type, v, format?)` formats an error as its code, a logical as `TRUE`/`FALSE`, and a finite date serial with the format annotation's date pattern or the default `DD-MMM-YYYY`; all other values return unchanged.
  - `frameToGrid` builds a row-major grid for the table popup, converting blanks to `""` and logicals to `TRUE`/`FALSE` while passing error cells through unchanged.
- **Tests:**
  - `frame.test.ts` covers `frameFromCells`, ragged `buildFrame` rows, `colTypeForSocket`, Build Frame across adopted sockets, Frame from Lists, and `formatFrameCell`.
  - `frameImport.test.ts` covers the record, row, and columnar builders.

### Type inference

Four distinct entry paths infer or coerce Frame column types, each with its own rules:

- **`inferColumn(name, cells)` (and batched `inferColumns`):**
  - This path serves CSV import (via `infer_text_column` in `csv.rs`, using the same rule over text cells), HTML tables (`frameFromCells`), JSON records, row arrays, columnar objects, Cube-to-Frame conversions, and Unnest.
  - Cells equal to `null`, `undefined`, or whitespace-only text count as blank, and error cells remain unchanged in any column type without affecting inference.
  - An all-blank column infers as string. Otherwise, the column takes the first type that matches every non-blank, non-error cell:
    1. Every cell is a JS boolean → `logical`.
    2. Every cell parses as a number → `number`.
    3. Every cell is the text `TRUE` or `FALSE` (case-insensitive) → `logical`.
    4. Every cell is an unambiguous ISO date → `date` (converted to day serials).
    5. Otherwise → `string`, with each cell trimmed.
  - CSV text (`infer_text_column`) additionally tolerates stray non-matching cells in a number or date column ([[C58]] tableInputRawText): missing markers (`N/A`, `NaN`, `null`, `-`, or error codes such as `#DIV/0!`) and up to 10% of filled cells containing other text parse as `NaN` while retaining the original text in `raw`. A column containing only missing markers stays `string`. Value-based `inferColumn` does not apply this tolerance.
  - The `raw` array stores each cell's trimmed text (and an error's code for error cells).
  - Inference executes on the Rust core (`nodes::infer_cells` via `engine_infer_bin`): cells transfer in columnar binary form, the core returns column types plus parsed numbers, logicals, and dates, and text remains on the TypeScript side because text cells and `raw` arrays already hold the trimmed strings. List or object cells cross as their string representation, so a single-element numeric list parses as that number.
- **`typedColumn(name, cells, length, knownType)`:**
  - This path serves Build Frame (from a matrix or lists) and flat Cube-to-Frame conversion.
  - When `knownType` is supplied from a socket, it always wins; this is the only way Build Frame recovers a `date` column.
  - Without `knownType`, inference inspects runtime types without parsing text: all numbers (including unit cells) infer as `number`, all booleans infer as `logical`, and any other mix infers as `string` (so `"1"` stays text).
  - Cells are then coerced to the chosen type: string columns stringify values, logical columns treat non-booleans as true only for the text `true`, and unparseable number or date cells become `NaN`. Blanks and errors pass through unchanged, and columns shorter than `length` pad with blanks.
- **`coerceFrameCell(type, raw)` via `deriveFrame`:**
  - This path serves Frame Input, whose column types are explicitly declared rather than inferred.
  - Blank text produces `null`, string columns retain text verbatim, logical columns pass through `coerceLogical`, and number columns parse trimmed text or yield `NaN`.
  - Date columns first try parsing a bare number as a day serial, then fall back to `parseDate`; parse errors such as `#AMBIGUOUS!` remain as error cells, and non-finite results become `NaN`.
- **CSV path of `parseFrameSource` (`source_columns` in `csv.rs`):**
  - This path serves hand-typed or CSV-shaped `frameText`.
  - It infers column types only (testing number, logical, ISO date, then string over trimmed non-blank cells) while keeping all cells as raw text. A column mixing `1` and `TRUE` infers as `string` with both literals preserved verbatim.

- **Unified text parsing ([[C58]] tableInputRawText):** `coerceFrameCell` is the single parser wherever text becomes a value of a declared type—Frame Input cells, typed or wired List Input items, inline list fields on any card, typed Cube list items (`coerceListItem`), Get Column's Number or Date conversion, and typed or inferred vault note properties. Because all six paths share one parser:
  - Text that fails to parse for the declared type becomes `NaN` everywhere rather than silently turning blank, while ambiguous dates preserve their error cell.
  - A bare number typed into a Date list is a day serial just as in a Frame Date column (`2024` is 16-Jul-1905).
  - `yes` and `no` are never parsed as booleans in list fields or Frame cells.
  - A `NaN` item is numeric, so COUNT includes it, and a Date list displays a `NaN` item as `NaN` in its value box and popup.
  - List Input retains typed text alongside each parsed value so the list popup's Source view displays the original text ([[literal-input-editors]]).
- **Numeric parsing (`cellToNumber`):**
  - `cellToNumber` accepts finite numbers, booleans (as `1` or `0`), `UnitCell` values (as their display magnitude), and text accepted by `decimalFromText` (`valueKinds.ts`; mirrored by `decimal_from_text` in `value_kinds.rs`).
  - `decimalFromText` accepts trimmed plain decimal or scientific notation, as well as comma-grouped thousands matching `^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$`, so European decimals like `3,5` and malformed comma groupings remain text.
  - Radix prefixes (`0x`, `0b`, `0o`) and `Infinity` remain text, matching Excel.
  - Because all-boolean columns infer as `logical` before numeric inference runs, a column of booleans stays `logical`, whereas a mix of booleans and numbers infers as `number` with `1`/`0` cells. A `0`/`1` column stays `number` because logical inference recognizes only `TRUE`/`FALSE`.
- **Unit recovery:** When `inferColumn` encounters any `UnitCell` (such as reading a Cube column back into a Frame), `matrixCellsFromList` unwraps cells to their display magnitudes and extracts their shared unit to tag the resulting number column; mixed units drop the unit tag. A Frame → Cube → Frame round trip therefore preserves column units.
- **Logical coercion (`coerceLogical`):**
  - `coerceLogical` (`valueKinds.ts`; mirrored by `coerce_logical` in `value_kinds.rs`) handles all explicit logical conversions: Cast to Boolean, Get Column read as Logical, Frame Input logical columns, lists parsed as logical, filter and lookup values on logical columns, and logical settings of INTERPOLATE, TOROW, and TOCOL.
  - Booleans return unchanged, finite numbers or numeric text (`1`, `0`, `-2.5`) evaluate to true when non-zero, other trimmed text accepts only `true` or `false` (case-insensitive), and blank returns `null`.
  - Any other text (`yes`, `maybe`, `0x1`) becomes `NaN` ([[C58]] tableInputRawText, [[B17]] typedValueModel). The cell stores and displays `NaN`, downstream computations turn it into `#TYPE!` naming the invalid text (`logical_or_type_error`), and a `NaN` cell in a logical column matches no filter.
- **Date inference and parsing:**
  - Unambiguous ISO dates match `YYYY-MM-DD` with an optional space or `T` time `hh:mm[:ss[.f]]` and optional `Z` or `±hh[:]mm` offset, and must produce a finite day serial. Bare years and slash dates such as `1/2/26` never infer as dates.
  - Explicit text-to-date parsing (Get Column read as Date, Cast to Date, Frame Input Date columns) uses `read_date_text`. In Auto mode, slash dates require a four-digit year (`1/2/26` yields `NaN`, `1/2/2026` yields `#AMBIGUOUS!`, and `3/15/2026` parses as a date). When a card sets `dateOrder` (`MDY`, `DMY`, or `YMD`; Frame Input's setting applies to all its Date columns), numeric dates use that order with two-digit years parsed like DATEVALUE (`1/2/26` under MDY is 2 January 2026), while values violating the order (`13/2/26` under MDY) yield `NaN`. Each relevant card exposes this selector via `DateOrderToggle`.
  - A single cell that is not an unambiguous ISO date keeps an inferred column as `string`: declining to guess is always safe, whereas guessing the wrong date silently corrupts data ([[C44]] dateSerials).
- **Tests:**
  - `frame.test.ts` covers `inferColumn` types, blanks, and `raw`, `typedColumn`, logical columns, per-cell errors, and Get Column logical reads.
  - `frameImport.test.ts` covers ISO-only date inference and fallback to text on one non-ISO cell.
  - `coreInferColumn.test.ts` snapshots core column inference (single and batched) in `fixtures/core/infer-column` (re-record with `FREEZE_CORE=infer-column`).
  - `valueKinds.test.ts` covers `coerceLogical` and `#TYPE!` propagation from `NaN`.
  - `cube.test.ts` verifies that a Frame → Cube → Frame round trip preserves units.

### Reading CSV text

All CSV parsing runs in one place—the Rust core's `csv.rs` ([[C130]] rustCore), built on BurntSushi's `csv` crate (`rust-csv`). Solenoid layers newline normalization, delimiter detection, blank-line handling, and column typing on top. Except for Parquet files (below), every text-table entry point uses this parser: Web Source, Local File CSV and plan files, data feed presets, Frame Input CSV text, Table Input and list literal text, and the Table popup's CSV view.

- **Row parsing (`parseCsvRows(text, opts)`):**
  - Newlines `\r\n` and `\r` normalize to `\n` first (including inside quoted fields), and any leading BOM is stripped.
  - The `csv` crate parses RFC 4180 fields: a field starting with `"` is quoted with `""` unescaped to `"`, while a `"` after the first character is literal data. Rows may be ragged.
  - Malformed quotes follow the `csv` crate's behavior: characters after a closing quote up to the next delimiter or newline append to the field (`"a" ,b` parses as `a ` and `b`; `"a"b"c"` parses as `ab"c"`), and an unclosed quote consumes the rest of the input with `""` unescaped to `"`.
- **Delimiter detection (`detectDelimiter`):**
  - When `detectDelimiter` is off, the delimiter is always `,`, even if the text contains semicolons.
  - When `detectDelimiter` is enabled (file ingestion), the parser tests `,`, tab, `|`, `;`, record separator, and unit separator over the first ten parsed rows of each candidate: the candidate with the lowest total row-to-row change in field count wins, ties break in favor of the larger mean field count, candidates averaging under two fields are disqualified, and `,` is the fallback if none qualify. (No maintained sniffer crate fits: `csv-sniffer` is unmaintained, and `qsv-sniffer` targets qsv, requires a seekable reader, and adds regex and date-parser dependencies.)
- **Blank lines (`keepBlankLines`):** When `keepBlankLines` is set (literal sources where typed blank rows are meaningful data), each empty line becomes a row containing one empty field, while a trailing newline terminates the final row without adding an extra row. When unset, rows whose fields are all whitespace are dropped.
- **Typed Frames (`csvToFrame`):**
  - `csvToFrame` parses rows with delimiter detection on and blank lines skipped.
  - The trimmed first row names columns via `makeHeaders`, and each column is typed with `inferColumn`'s text rules.
  - The Frame returns across the columnar binary boundary (`engine_csv_frame` in `binary.rs`), appending each non-text column's trimmed source text as `raw` while text columns reuse their cells as `raw`. Row arrays cross the same binary path (`engine_csv_rows`) so large files cross once and return as typed buffers.
- **Writing CSV (`unparseCsv`):** The Sink's CSV writer outputs the header row followed by each data row padded or truncated to the header width (or unmodified without a header), terminates every line including the last with `\r\n`, quotes fields containing `,`, `"`, `\r`, or `\n` (doubling internal `"`), encodes a single-empty-field row as `""` so it round-trips as a row, and still emits the header line when there are zero data rows.
- **Editor helpers:** `joinCsvRows` serializes rows for literal editors and `csvFieldSpans` locates field spans in place for the CSV editor; neither parses CSV into typed values. Blank single-column rows (including trailing or lone blank rows) round-trip cleanly through `joinCsvRows`, and `csvFieldSpans` matches the parser's field boundaries.
- **Compatibility:** Well-formed CSV (including all repository fixture CSV files) parses identically to Papa Parse 5.7.
- **Tests:**
  - `coreCsv.test.ts` snapshots `parseCsvRows`, typed Frames, Frame Input CSV sources, and Sink writes over a seeded generator and repository CSV files in `fixtures/core/csv-rows`, `csv-frames`, `csv-sources`, and `csv-unparse` (re-record with `FREEZE_CORE=csv-rows,csv-frames,csv-sources,csv-unparse`), with a subset also run in WebAssembly.
  - `csv.rs` (in `solenoid-core`) replays every frozen case natively.
  - `csv.test.ts` covers `parseCsvRows`, `parseCsvLine`, delimiter detection, `csvFieldSpans`, and `joinCsvRows`.

### Reading Parquet

Local File reads `.parquet` files on desktop only, joining `folder/name` with the same path rules used for CSV files. On the web, selecting a Parquet file reports that Parquet is desktop-only.

- **Decode pipeline:** The desktop shell's async `read_parquet` command (`src-tauri/src/ipc.rs`) decodes on a blocking thread using Apache's `parquet` and `arrow` crates (`crates/solenoid-parquet`), serializes the result into a single columnar buffer (`read_bytes`, `Columnar::to_bytes`), transfers those bytes over IPC, and reconstructs a plain Frame in the app (`readParquetFrame`, `binaryFromBytes`).
- **Cell cap:** Before decoding any row groups, `read_capped` checks the Parquet footer's row count and rejects files exceeding `MAX_CELLS` (25 million cells) with `#VALUE!`.
- **Column type mapping:** Parquet column types map to Frame column types as follows:
  - Boolean columns become `logical`.
  - Text columns (including dictionary-encoded text) become `string` using their decoded string values.
  - `Date` columns convert to day serials (`Unix days + 25569`, since serial 1 is 1900-01-01 and the Unix epoch is 25569).
  - Timestamp columns convert to fractional day serials according to their time unit.
  - All other columns that cast to float become `number`.
- **Empty files:** A zero-row Parquet file preserves its column names and types with zero rows.
- **Errors and path safety:** Columns that cannot cast to a Frame type (lists, structs, or binary data) fail the read with `#VALUE!` naming the column. A missing file or a path escaping the configured folder (`inside` rejects blank names, `..`, absolute paths, `./` prefixes, and symlinks pointing outside the folder) returns `#REF!`.
- **Tests:** `read.rs` (in `solenoid-parquet`) tests column types, date serials, dictionary columns, empty files, `#VALUE!` on uncastable columns, missing files, and path-escape rejections.

### Frame Input's source

Frame Input is the editable literal Frame node. Its stored source text is never rewritten automatically; instead, the typed Frame flowing downstream is derived from the source text at compute time, so computed errors and logical values are always recomputed rather than stored.

- **`FrameSource`:** A `FrameSource` is a list of `{ name, type, cells, unit?, expr? }` column descriptors. `cells` holds raw typed strings without coercion, `unit` holds a Format Controller unit ID, and a non-empty `expr` marks the column as computed ([[computed-columns]]), ignoring its raw `cells`.
- **`deriveFrame(source)`:** `deriveFrame` builds a typed `FrameValue` by coercing each cell through `coerceFrameCell` while retaining the original strings in `raw` so read-only viewers can still inspect the literal source. A column's `unit` applies only when the column type is `number`, resolved via `columnUnitFromSpec`.
- **Serialization (`frameText` and `frameSourceToText`):** `frameText` persists as JSON matching `[{ name, type, cells, unit?, expr? }]`, omitting `unit` and `expr` when unset.
- **Deserialization (`parseFrameSource`):**
  - All column names pass through `makeHeaders`; unrecognized `type` values default to `number`, and blank `expr` strings are dropped.
  - Typed-`values` JSON (the format `frameColumnsToInputText` produces from an existing typed Frame) is also accepted, converting values back into raw cell strings with booleans formatted as `TRUE`/`FALSE`.
  - Any other text, including malformed JSON, falls back to the CSV source parser (`engine_csv_source`), which trims cells and infers each column's type from its text.
- **Entry point:** `frameFromInputText` composes `parseFrameSource` followed by `deriveFrame`.
- **Tests:** `frame.test.ts` verifies blank CSV cells becoming `null`, CSV and JSON round-trips preserving logical columns and blanks, mixed `1`/`TRUE` logical columns and date columns keeping their typed text alongside derived typed values, and Form/Card layouts hiding fields without deleting data.

### Nulls, errors and non-finite numbers

- **`null`:** A `null` value represents an empty cell. Aggregates skip `null`, comparisons exclude it, sorting places it last, and grouping and deduplication treat `null` as its own distinct key ([[C24]] arraySemantics).
- **`SolError`:** A `SolError` cell is a present value rather than a blank. It propagates through aggregates, sorts last, and keys by its error code ([[C24]] arraySemantics).
- **`±Infinity`:** Positive and negative infinity are valid values in number columns.
- **`NaN`:** A `NaN` cell is present but invalid: aggregates count it as non-blank and poison to `#DOMAIN!`, sorting places it in the tail, and every filter predicate except `neq` rejects it.
- **Tests:** `frameVerbs.test.ts` covers error cells across sort, filter, `filterMulti`, and groupBy; the corpus (`fixtures/frame-verbs/`) checks blanks, errors, and non-finite cells per verb by error code.

### Units and formats

A number column receives a fixed unit either from its header when the Frame is built (`buildFrame`, the Build Frame node, `addColumn`) or from a Frame Input column's `unit` field.

- **Header units:**
  - When a number column's header ends with a recognized unit in parentheses (such as `Price (USD)`), the column is named `Price` and tagged with that unit.
  - Unrecognized parenthetical text (such as `Notes (draft)`) remains part of the column name.
  - Name collisions are checked against the stripped column name without the unit suffix.
  - When a Frame converts into a Cube, `cubeCellsFromColumn` converts cells of a unit-locked column into per-cell base-SI `UnitCell` objects carrying their display unit, while plain columns keep bare magnitudes. Reading a Cube column back through `inferColumn` recovers a uniform unit.
- **Display formats ([[C118]] formatTravelsWithValue):**
  - The input-coercion wrapper stamps `format` annotations from `frameFormatStore` onto a node's `FrameValue` outputs per node and column; a closer downstream pick overrides an upstream one.
  - Store entries key on `<nodeId>::<columnName>`, so picks follow a column across reorders as long as its name is unchanged.
  - The annotation's own `unit` field is ignored because a column's unit belongs to its value rather than its display format.
  - A verb's output column preserves a `format` only where it also preserves a `unit` (so Add Index and appended computed columns carry neither); the converse does not always hold, because a groupBy key keeps its unit while dropping its format.
  - `frameFormatStore` is the single persisted location; stamped `format` fields on runtime `FrameValue` objects are never written to saved documents. Calling `load` on the store replaces the entire map, after the caller has already remapped node IDs.
- **Related specs and tests:** The table popup's column-format row and inherit hint are defined in [[format-model]], per-verb unit and format behavior appears under each verb below, and unit arithmetic rules belong to [[unit-flow]]. `frameColumnFormat.test.ts` verifies format propagation, override precedence, unit-format coupling, and non-serialization; `cube.test.ts` verifies unit-locked versus plain column conversion into Cubes.

### Frames and Cubes

A Cube never enters a Frame socket ([[C10]] socketLattice). A verb node that accepts a Cube declares a cube-adoptive input via `noWidenInputs` (including Window, GROUPBY, and Chart) and either executes its dedicated Cube branch (see Eager verbs outside the seam) or converts the Cube via `flatCubeToFrame(cube, only?)`. A bare list or matrix wired to a cube-adoptive input still widens to a Frame just as it does on a Frame socket.

- **`flatCubeToFrame(cube, only?)`:**
  - Each selected column runs through `typedColumn` using the Cube column's carried type and retains its display format.
  - A column of `UnitCell` objects extracts their shared unit via `matrixCellsFromList` (matching `inferColumn`) and tags the resulting Frame column; cells with conflicting units convert to bare base-SI numbers with no unit.
  - The `only` parameter chooses which columns to extract: all columns, a list of named columns (failing with `#REF!` on any missing name), or `"scalar"` (every column that contains no nested cells).
  - Any list, Frame, or Cube cell inside a selected column fails with `#SHAPE!` (`Column "<name>" holds nested cells; this reads flat rows`).
  - GROUPBY extracts only its key and value columns (or its `"scalar"` columns when unconfigured); PIVOTBY, SUMIFS, and Chart request `"scalar"`, so list columns are simply omitted from their fields.
- **`frameToCube`:** `frameToCube` converts in the opposite direction, producing a depth-1 Cube that preserves column element types and formats while tagging unit-locked cells.
- **Tests:** `cubeAdoptiveVerbs.test.ts` tests `flatCubeToFrame` types, `#SHAPE!`, format preservation, cube-adoptive inputs, GROUPBY column selection, and list/matrix widening.

### The Cube value

A Cube is a `CubeValue` object with the structure `{ __cube: true, columns: CubeColumn[], depth }`, identified solely by its `__cube` marker via `isCubeValue`. A `CubeCell` can hold any value recursively: a Frame cell, a whole Frame, a nested Cube, a `UnitCell`, or a list of cells. Because Cubes are heterogeneous per cell ([[C25]] firstClassUnits), dimensioned values carry their units per cell as base-SI `UnitCell` objects.

Each entry in `columns` is a `CubeColumn` with fields `{ name, cells, type?, format? }`:

- **`type`:** A column's `type` records its element type. A declared type (from Cube Input, a Solenoid Properties pick, or a source Frame column) governs scalar values and list items in that column, never a Frame nested inside a cell. Every nested Frame or Cube types its own columns independently at every depth. Declaring a type changes how typed text is parsed without rewriting stored text; an inferred type on an undeclared column is only a display hint, and hand-built Cubes carry no column types. A list column's `type` describes its element type so its chips color and format accordingly.
- **`format`:** A column's `format` is the Cube counterpart of `FrameColumn.format`, allowing producing verbs to stamp display formats (for example, a Minutes-mode Schedule stamps `DD-MMM-YYYY HH:mm` on `Start` and `Finish`).

```mermaid
flowchart LR
    cube["a Cube"] --> col["CubeColumn:<br>name, cells, type?, format?"]
    col --> cell{"a cell"}
    cell --> sc["a scalar or a<br>Frame cell"]
    cell --> uc["a UnitCell,<br>base SI"]
    cell --> li["a list of cells"]
    cell --> fr["a whole Frame"]
    cell --> sub["a Cube:<br>depth + 1"]
```

- **Depth:** `makeCube` is the sole Cube constructor and caches `depth` bottom-up so no later traversal is needed. A Cube's depth is `1` plus the maximum depth of any nested Cube in its cells: a Cube cell contributes its cached depth, a list cell contributes the maximum depth among its items, and scalars or nested Frames contribute `0`. A flat Cube therefore has depth `1` and a Cube of Cubes has depth `2`.
- **Rows:** A Cube's row count equals the length of its longest column (`cubeRowCount`).
- **Constructors:**
  - `cubeFromColumns(cols)` normalizes column names with `makeHeaders` while preserving each column's `type` and `format`.
  - `cubeFromRows(rows, headers?)` builds a Cube from a row-major grid, padding short rows with `null`.
  - `toCube(v)` widens any value analogously to Frame arrival coercion ([[compute-pass#Arrival coercion]]): a Cube passes through, a Frame converts via `frameToCube`, a 2-D array becomes a grid, a 1-D list becomes a single row, and a scalar becomes a 1×1 Cube.
  - The Build Cube node reads each wired value as a column via `cube_column_from_value` (`nodes/frames.rs`): a list supplies its elements, a single-column Cube supplies that column's cells (so cell-wise Build Cube chains cleanly), a Frame, matrix, or scalar becomes a single cell holding that object, and `null` produces an empty column. The Cube Columns node builds one column per input using the same rule and pads shorter columns to the longest length.
- **Row subsets:** The core's `select_cube_rows` (`nodes/frames.rs`) extracts whole rows by index while carrying nested cells by reference, allowing Cube row verbs to reorder rows without inspecting nested cells. Out-of-bounds indices produce blank rows.
- **Records to a Cube (`recordsToCube(records, picks?, nested?, base?)`):**
  - Frontmatter and vault readers share `recordsToCube` to build Cubes from arrays of record objects without mutating the source records.
  - Columns are the union of record keys in first-seen order, normalized through `makeHeaders`.
  - List values become list cells (never concatenated into strings), and lists of lists become 2-D list cells. A list whose non-null items are all objects becomes a nested Cube (with any `null` item alongside objects becoming an empty record), and a single object becomes a one-row nested Cube.
  - `picks` types top-level columns only via `typedCubeCell` (nested tables declare their own types): scalars parse through `coerceFrameCell` so unparseable text becomes `NaN` rather than blank ([[C58]] tableInputRawText), items of lists or 2-D cells parse through `coerceListItem` with the same `NaN` rule (for example, Date over `[10-Sep-2026, apple]` yields a date and `NaN`), and nested Cubes or Frames pass through untouched.
  - `nested` (`cubeTypes.ts`) maps each nested table's records path from the root (`tableKey`: row index and property key at each level, plus list index when inside a list; `base` is the current path) to `{ frame?, types? }`, allowing different rows of one column to declare independent Frame schemas. A path with `frame: true` builds a Frame cell via `frameCellFromRecords` (picked columns use `coerceFrameCell` keeping text in `raw`, unpicked columns use `inferColumn`, and nested values become blank); all other nested tables recursively build nested Cubes.
  - Unpicked scalar columns keep their values as received and take `inferColumn`'s type as a display hint; unpicked list or Frame columns carry no column type.
- **Cube Input's source (`cubeText`):**
  - `cubeSourceToText` serializes `cubeText` as a plain JSON array of records when no column at any depth is typed or computed, and switches to `{ columns, rows, nested? }` once any type, formula, or nested declaration exists. Both the core body (`nodes/cube_source.rs`) and the Cube popup editor (`parseCubeSource` returning `CubeSource`) parse both forms identically.
  - `columns` lists every column in order as `{ name, type?, expr? }`; unrecognized types are ignored, blank or duplicate names are dropped, and any record key absent from `columns` is appended in first-seen order (following JavaScript property order with array indices first).
  - `nested` stores nested-table declarations; `readNestedTables` discards invalid paths, `frame` flags other than `true`, and unrecognized type picks.
  - `rows` holds the raw typed records. The node builds columns like `recordsToCube`, applies `columns` ordering, and evaluates top-level formula columns ([[computed-columns]], `nodes/columns.rs`). Formula columns are allowed at the top level only; nested Frames can type their columns but cannot hold formulas.
  - Blank `cubeText` produces an empty Cube, while malformed text outside those two JSON shapes returns `#VALUE!` with a reason. Unchanged `cubeText` returns the same Cube object across passes unless it calls `TODAY` or `NOW`, which rebuilds on each recalculation ([[graph-core#Direct calls]]).
- **Tests:**
  - `cube.test.ts` covers `__cube`, row counts, constructors, heterogeneous cells, cached depth (nested Frames adding `0`, deepest branch winning, list traversal), `toCube`, and `frameToCube` types.
  - `cubeNodes.test.ts` covers Build Cube and the Cube Columns node.
  - `noteFrontmatterCube.test.ts` covers `recordsToCube` list cells, nested Cubes, and `null` beside records becoming an empty row.
  - `cubeTypes.test.ts` covers nested-table declarations ([[table-popup#Editing a Cube Input]]).

### Nest Join

The Nest Join node relates two Frames on a shared key column and outputs a Cube via `relate_frames(parent, child, key, nested_name)` (`nodes/frames.rs`).

- **Output shape:** The resulting Cube contains every parent column plus one nested column (named `items` by default, normalized via `makeHeaders`). Each parent row's nested cell holds the matching child rows; unmatched parent rows remain with an empty sub-Frame or sub-Cube. Parent cells are tagged with their column units via `tag_cell_unit`.
- **Missing key:** Nest Join returns `null` if either side lacks the key column, and the node outputs blank until parent, child, and key are all supplied.
- **Child containers:** Matching rows from a Frame child form a sub-Frame preserving column types, units, formats, and `raw` (so a Cube of Frames has depth `1`). Matching rows from a Cube child form a sub-Cube via `select_cube_rows`, preserving its nesting.
- **Quantity-aware key matching:**
  - Logicals key as `1` or `0`.
  - A `UnitCell` keys by dimension and base-SI magnitude, so `5 km` matches `5000 m` but never `5 kg` or bare `5`.
  - Currencies also include their display code in the key (with no exchange-rate conversion, so \$5 does not match 5€).
  - Dimensionless ratios key by bare magnitude.
  - Numbers in unit-locked columns convert to base-SI quantities first so they match equivalent `UnitCell` keys.
  - Base-SI magnitudes round at the 15th significant digit of the larger term (`round_at_larger_term` in `unit_value.rs`, matching Join), so `1 in` matches `2.54 cm` and `−459.67 °F` matches `−273.15 °C`.
- **Non-matching keys:** Blank cells, error cells, and nested Frame, Cube, or list cells never match any key.
- **Cube parents (`relate_cube`):** `relate_cube(parent, child, key, nested_name)` extends a hierarchy by one level per call. It locates the first parent column containing a Frame or Cube cell (choosing the first deterministically when multiple exist) and recurses into each cell; if no such column exists, it returns the parent Cube unchanged.
- **Tests:** `cubeNodes.test.ts` covers nesting on a key, unmatched parents, custom nested names, missing keys, unit and currency keys, Cube children, and `relate_cube`; `joinUnits.test.ts` covers unit-aware Nest Join keys.

## Lazy frames

### FrameRef

A Frame passed along a cable between verb nodes is typically a lazy Frame—a Rust core value (`Cv::Ref` in `crates/solenoid-core/src/frame_ref.rs`) holding a base Frame, a plan of deferred ops, and the parent ref it extends by one op.

- **Deferred planning:** Because verb nodes are direct ([[graph-core#Direct calls]]), refs travel inside the core and each verb body only builds a plan—either extending an incoming ref or wrapping an incoming `FrameValue` via `refs::planned` (ingested once per value by object identity).
- **No-op passthrough:** A verb card with nothing to apply forwards its input object: a `FrameValue` passes through unchanged, and a ref produces a new ref with no additional op.
- **JavaScript handle:** JavaScript sees a ref as `{ __frameRef: id }` (`isFrameRef`), keyed by the core's handle ID (`heldValues.ts`). After a WebAssembly trap, stale IDs evaluate to `#REF!` ("The frame isn't held any more").
- **Multi-input verbs:** Join, Append, and Bind Columns flush their input refs, execute their verb eagerly, and return a new ref with an empty plan.

```mermaid
flowchart LR
    src["a FrameValue"] -->|"taken in once<br>(by identity)"| r1["a ref:<br>base, plan: op 1"]
    r1 -->|"the next verb extends it,<br>nothing run"| r2["a ref:<br>op 2 on ref 1"]
    r2 --> mb{"a reader"}
    mb -->|"flush: runs op 2 on<br>ref 1's flush, once"| f["its frame"]
    f --> full["collect:<br>the whole frame"]
    f --> prev["preview:<br>the first 5 rows"]
    f --> one["column / schema"]
```

- **Tests:** `lazyVerbBodies.test.ts` verifies that every lazy verb card plans over a `FrameValue` or extends a ref, passes through no-ops, populates both Filter outputs, runs Cube verbs on Cube cells, and exercises all ops and settings in a sweep.

### Flushing

- A ref caches its flush result once per sketch mode so every downstream reader shares a single execution.
- Flushing a ref runs only its single op on its parent ref's cached flush, so a chain of N previewing verb cards executes one op per card.
- A ref whose plan includes a `groupBy` instead runs its plan from the base Frame because the aggregate guard inspects the plan's original input.
- Op JSON normalizes identically to JavaScript's serialization (`as_js`).

### Readers

| Reader | Call | Result |
|---|---|---|
| Whole Frame | `refs::collect` (JS: `readFrame`, `frameRefRead`) | The full Frame, cached on the ref so fan-out across multiple readers collects only once. |
| Card preview | `refs::preview(r, 5)` (JS: `collectPreview`, `frameRefPreview`) | Preview for a card's body: Frames of 5 or fewer rows return whole, while longer Frames return their first 5 rows with `total_rows` holding the full count and `source` (JS: `__ref`) pointing to the ref. |
| Schema | `refs::schema` | Column names, column types, and row count without materializing row data (used by Table Size and Pivot). |
| One column | `refs::column` | Single column resolved by `getColumn` rules (used by Get Column, SUMIFS, Pivot, and Slicer). |

- Every reader applies the aggregate guard (below) via `Flushed::finish`.
- A failing plan evaluates to its error value on normal reads and throws that error on previews.
- Non-ref values (plain Frames, `null`, or errors) pass through any reader unchanged.
- `frame_ref::take_stats` (`engine_frame_stats`) records flush counts, op counts, ingested Frames, and full collects for diagnostics and tests.
- **Tests:**
  - `frameBackend.test.ts` verifies single-execution caching on whole reads, preview metadata (`__totalRows` and `__ref`), short-Frame whole previews, failing plans, non-ref passthrough, and format picks appending as an op.
  - `frameNodeBackend.test.ts` verifies that lazy plans, joins, and appends match eager verb outputs and that structural errors return error values rather than throwing.
  - `lazyChain.test.ts` verifies that a verb chain ingests its source once, executes one op per card without full collects, and skips recomputation when inputs do not change.
  - `frameVerbsPipeline.test.ts` verifies chained join, groupBy, and sort handles where every intermediate handle remains independently readable.

### Who receives a ref

`LAZY_FRAME_NODES` (`crates/solenoid-graph/src/boundary.rs`) lists every node class that receives a `FrameRef` directly: all verb cards, Get Column, SUMIFS, Table Size, Write File, PIVOTBY, Slicer, and Computed Column. Every node whose body plans over a ref must appear in this set. All other nodes (direct or JavaScript) receive a materialized Frame collected once inside the core via `value::collected` and shared across readers.

- Table Size reads only the schema's row count without materializing rows.
- SUMIFS reads only its referenced columns and resolves positional column indices against the upstream Frame.
- Write File retains the ref through `data()` and materializes the full Frame only when executing a write.
- Slicer reads one column and plans its filter as a `filterMulti` op, or forwards the ref via an empty `drop` when nothing is selected.
- PIVOTBY reads only its configured field columns.
- **Lifetime:** A ref stays alive while referenced by a cable value, a cached node output (`nodes::KEEPS_ANSWER`, which includes verb cards so unchanged passes skip work), or a JavaScript handle (`heldValues.ts`). Its cached flush and reader results are freed when the ref drops.
- **Tests:** `lazyChain.test.ts` verifies that `LAZY_FRAME_NODES` includes every ref-planning class and tests each lazy reader; `lazyFrameReads.test.ts` confirms that lazy readers match eager Frame reads identically.

### Sketch mode and the aggregate guard

```mermaid
flowchart LR
    flush["a flush in sketch mode"] --> samp["sample its input:<br>10,000 evenly strided rows"]
    samp --> run["run the plan on the sample"]
    run --> g{"a groupBy<br>in the plan?"}
    g -->|yes| scale["right after the first groupBy:<br>its sum and count × total/sampled,<br>the value marked approx"]
    g -->|no| plain["the sampled rows as they are"]
```

In sketch calculation mode (`frame_ref::set_sketch`, kept synchronized on every session step):

- **Deterministic sampling:** Before running a plan, a flush draws a deterministic strided sample of `SKETCH_SAMPLE_ROWS = 10,000` rows at indices `floor(i × total / n)` in source order (never randomly). Flushes over an already-sampled parent do not re-sample, and Frames with at most 10,000 rows are never sampled.
- **Aggregate scaling:** When a sampled plan contains a `groupBy`, `scale_sums` immediately multiplies the first `groupBy`'s `sum` and `count` output columns by `total / sampled` and tags the result with `approx`. Downstream ops (such as filters on totals) therefore operate on whole-table estimates. Averages are never scaled, and subsequent `groupBy` ops are not re-scaled because they aggregate already-grouped rows rather than a sample.
- **Mode separation and exact override:** Flush caches and reader results are keyed by sketch mode, so switching out of sketch mode or triggering an F9 forced exact pass (`beginForceExact`) reads exact results immediately.
- **Preview sampling helper:** `sampleFrame(f, n)` (`engine_sample`) returns `n` evenly spaced rows in order (including row 0), or returns `f` unchanged when `f` has at most `n` rows or `n` is non-positive.
- **Exports stay exact:** Write File and exports always materialize all exact rows even while sketch mode samples interactive passes.
- **Aggregate guard ([[C24]] arraySemantics):** Whenever a plan containing a `groupBy` is read, any aggregate output column holding a non-finite number runs through `guard_finite`, which checks whether the corresponding source column in the plan's input contains `±Infinity`. Overflow from finite inputs therefore becomes `#OVERFLOW!`, whereas sums over actual infinite inputs stay infinite. Refs extending a GROUPBY ref inherit both its guard and scaled totals, so downstream readers (SUMIFS, Get Column, PIVOTBY, Slicer) and truncated previews classify non-finite values and read scaled totals identically to the GROUPBY card.
- **Tests:**
  - `frameNodeBackend.test.ts` covers exact sums outside sketch, scaled `approx` sums and previews in sketch, F9 exact override, small-Frame bypass, `approx` propagation past `groupBy`, and the aggregate guard on collected `groupBy` results.
  - `lazyFrameReads.test.ts` verifies that single-column readers downstream of GROUPBY observe the same totals as GROUPBY.
  - `sketchExport.test.ts` verifies that Write File exports all exact rows of a sampled lazy input.
  - `frameVerbs.test.ts` covers `sampleFrame`.

## The frame store

Alongside lazy refs, the Rust core maintains an eager handle store (`rs:<n>`, with handle numbers advancing past any trapped instance via `engine_handle_base`).

- **Callers:** Eager Frame helpers operating outside a compute pass (`onCoreFrames`, `bindSchema`, `pivotOnEngine`, `frameFnOnCore`, and CSV conversion) and the fixture corpus use the handle store.
- **Store commands:** The store exposes `engine_source`, `engine_apply`, `engine_apply_many`, `engine_join`, `engine_append`, `engine_bind_columns`, `engine_preview`, `engine_collect`, `engine_column`, `engine_drop`, and `engine_sample`. Addressing a missing handle returns `#REF!` (`frame handle <h> not found (dropped or never created)`).
- **Binary and JSON wire encoding:**
  - Whole Frames cross the WebAssembly boundary as columnar binary buffers (`wasmSourceBin`, `wasmReadBin`, `crates/solenoid-core/src/binary.rs`).
  - Inline op cells (such as filter criteria) and pivot layout cells cross as JSON via `encodeWireCell` and `decodeWireCell` (`wire.rs`): non-finite numbers encode as `{"__nf": "inf" | "-inf" | "nan"}`, and `SolError` values encode as `{"__err": code, "msg", "ref"}`, where `ref` points into a weak-reference registry (`errorRef`) so the original `SolError` instance, message, and origin are recovered while alive.
- **Column metadata across the seam:** Every column transfers its name, type, cells, `unit`, and `format`, leaving `raw` behind. Inside the core, `FrameColumn` carries `unit` as a `ColumnUnit` (dimension and display) and treats `format` as an opaque annotation. Each verb governs propagation per its contract below ([[C25]] firstClassUnits, [[C118]] formatTravelsWithValue): any column whose cells pass through keeps both `unit` and `format`, while unit-sensitive verbs inspect `unit` directly (aggregates and windows on offset temperature scales, variance on scaled linear units, and join keys). Eager Frame tools and computed columns send cells without units because formula evaluation resolves units independently ([[computed-columns]]).

### The corpus

Every verb in `FRAME_OP_KINDS`, along with the binary verbs `join`, `append`, and `bindColumns` plus multi-step `pipeline.json`, is specified by a JSON fixture file in `fixtures/frame-verbs/<verb>.json`.

- **File schema:** Each file has the shape `{ verb, cases: [{ name, frames, op, expect | expectError }] }`, with unique case names per file and exactly one of `expect` or `expectError` per case.
- **Inputs (`frames` and `op`):** `frames` maps input names to wire Frames (`in` for unary verbs, `left` and `right` for `join`, and the ordered names listed in `op.frames` for `append` and `bindColumns`, since JSON object key order is not relied upon). `op` holds the wire op—`{ kind: "join", …JoinOpts }` for join and `{ kind: "pipeline", ops }` for sequential pipelines. Because binary verbs are store commands rather than `FrameOp` variants, test runners dispatch them explicitly.
- **Expected output and wire cells:** `expect` holds an expected wire Frame and `expectError` holds an error code. Because the corpus uses the wire JSON format, non-finite numbers appear as `{"__nf": …}` and error cells as `{"__err": code}`.
- **Equality rules:** Comparisons check column name, type, `unit`, `format`, and cell values while ignoring `raw`. `-0` compares equal to `0` (matching JSON wire serialization, and no UI surface distinguishes them), and error cells compare by error code alone.
- **Completeness enforcement:** Missing fixture files for any verb in `FRAME_OP_KINDS`, or fixture files for unlisted verbs, fail the test suite. A compile-time check binds `FRAME_OP_KINDS` to the `FrameOp` union so adding a new op kind fails compilation until listed and fails tests until corpus cases exist.
- **MUST:** Every verb must be specified by corpus cases; a verb without corpus coverage must not ship.
- **Tests:** `frameVerbCorpus.test.ts` runs every fixture through WebAssembly while verifying input immutability, inventory completeness, and unique case names; `corpus.rs` (in `solenoid-core`) replays the exact same files natively through store commands.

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

Every verb below has a fixture file at `fixtures/frame-verbs/<verb>.json` ([[#The corpus]]) verifying its outputs; the **Tests** bullet under each section lists only additional tests outside the corpus.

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
- **Distinct node:** The Distinct node omits `columns` to perform whole-row deduplication.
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
| `percentof` | `null` (requires a total set; computed only by Pivot) | null | number | no |

- **Cell evaluation order inside a group:**
  1. **Errors:** Except for `count`, any error cell in the group returns the first error in row order.
  2. **Text refusal:** Every op except `count` operates on numeric cells (treating logicals as `1`/`0`). Non-empty text in a group returns the same error and message as the corresponding spreadsheet formula (`text_refused`, sharing `text_refusal`; [[D109]] aggregatesRefuseText, [[C17]] shareImpl): `#VALUE!` for `sum`, `avg`, `product`, and spreads; `#TYPE!` for `min`, `max`, and `median`. `mode` ignores text (matching `MODE.SNGL`), as does Pivot's `percentof` (`sum_group`).
  3. **Text columns for `min`/`max`:** On a string column ([[C24]] arraySemantics), `min` and `max` compare text by code point ([[C59]] byteStringOrder), matching Sort—case-sensitive with numeric strings compared lexicographically (`"10"` before `"9"`). Mixed number/text columns are already string columns (`typedColumn`) and follow this rule. Blanks and empty strings are skipped, returning blank if none remain. Callers pass the column type explicitly because cell values alone cannot distinguish a string column from a number column containing a stray string.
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
  - Cube inputs flatten through `flatCubeToFrame`, and missing keys or aggregate column pass the input through unchanged.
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

`join_frames(left, right, { leftKey, rightKey, how, asofDirection?, asofTolerance?, rightKeyScale?, rightKeyOffset? })` joins two Frames (or Cubes with nested columns).

- **Cube inputs:** When either side is a Cube (such as a vault folder's notes), `join_side` (`nodes/backend_verbs.rs`) attaches a row-number column, joins the plain scalar columns, and `with_nested` reattaches nested list/Frame/Cube columns into a Cube output (filling unmatched rows with blanks and dropping the temporary row-number columns). Two plain Frames (or Cubes with no nested columns) output a Frame; the Join node's Left and Right inputs accept Frames or Cubes and its output adopts the matching rank (`linkTarget.test.ts`).
- **Key validation and matching:**
  - Both key columns must exist (`#REF!`) and share the same column type (`#TYPE!`, `Join keys must share a type ("<l>" vs "<r>")`), except for `cross` joins, which require no keys ([[C10]] socketLattice).
  - Key cells compare case-sensitively by `cell_key`. `null`, error, and non-finite keys never match anything (not even identical values), though unmatched rows still flow through outer joins.
- **Whole-row joins (`join_whole_rows`):** Leaving both keys blank (including whitespace) matches whole rows across all columns shared by exact case-sensitive name in the left Frame's order:
  - One-sided columns do not participate in matching and carry through as non-key columns.
  - Shared cells compare via `cell_key` like Distinct, so blanks match blanks and identical error codes match (ensuring every row matches itself in a copy of its own Frame).
  - Each shared column must have the same type on both sides (`#TYPE!`, `Join columns must share a type ("<name>" is <l> on the left, <r> on the right)`), and shared unit-locked number columns convert like keys. Having zero shared columns fails with `#VALUE!` (`The tables share no column to match rows on. Name a key, or give them a column in common`).
  - Duplicates fan out in `inner`, `left`, `right`, and `outer` joins, while `anti` removes every copy of any row present on the right. Each shared column appears once in the output under the left's name, filled from whichever side provides the row.
  - `asof` always requires a key column (waiting empty on the card, or failing with `#VALUE!` `An as-of join needs a key column` on the plan path). Supplying only a right key with a blank left key fails with `#VALUE!` (`Name the left key too, or leave both keys blank to match whole rows`) once both tables are wired. Empty key fields display placeholders `whole rows` (Left key) and `as left` (Right key) ([[D96]] emptySlotShowsItsValue). (`join_whole_rows.rs` in core tests all whole-row cases.)
- **Unit-aware keys ([[C25]] firstClassUnits):**
  - When both numeric key columns carry different units of the same dimension, `join_key_transform` converts the right key into the left key's unit via `right × scale + offset` (handling temperature offsets so `0 °C` matches `273.15 K`). Treating each unit as affine to base SI (`base = a·x + b`), `scale = a_right / a_left` and `offset = (b_right − b_left) / a_left`.
  - `convert_key` rounds half-up at the 15th significant digit of `max(|right × scale|, |offset|)` (zeroing residuals below that precision using exact decimal expansion matching JavaScript `toPrecision`), so `68 °F` matches `20 °C`, `32 °F` matches `0 °C`, and `0.3048 m` matches `1 ft`.
  - The transform applies only to numeric keys and skips identity transforms. Mismatched dimensions or distinct currencies fail with `#UNIT!` (`Join keys measure different things (<l> and <r>). Convert one key first`). A unit on only one side performs no conversion.
- **Output layout (equality and as-of joins):** Output columns include every left column followed by every right column except the right key, normalized via `makeHeaders` (colliding right columns become `name2`). The key appears once under the left key's name (carrying the left key's unit and format, with right-only outer rows converted into the left key's unit). Unmatched cells are `null`, and every column preserves its source unit and format (including `semi` and `anti`).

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

- **As-of join rules:** Both keys must be `number` or `date` (`#VALUE!`, `As-of join requires a numeric or date key`). Finite right keys sort ascending (ties in row order). `backward` (default) picks the last right key `≤` left key, `forward` picks the first right key `≥` left key, and `nearest` picks the closer key (breaking ties backward); exact matches always win. Matches farther than `asofTolerance` (when set) are rejected, and left rows with blank or non-finite keys never match. An unknown `how` fails with `#VALUE!`.
- **Join node:** A blank Right key reuses the Left key; a blank Left key outputs nothing unless `how` is `cross` (or both keys are blank for whole-row matching). Tolerance is read only for `asof`, and a wired blank in Tolerance or a wired blank key makes the output blank.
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
  - `distinct_cube` keys across every column, encoding nested cells structurally.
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

## Analysis verbs

Analysis verbs execute eagerly on collected values, with node outputs snapshot-tested in `fixtures/core/nodes/` ([[node-bodies]]).

### Reconcile

The Reconcile node compares a before Frame (left) against an after Frame (right) row by row on a key via `reconcileFrames(left, right, { leftKey, rightKey, priceColumn?, qtyColumn? })`. Both key columns must exist (`#REF!`).

- **Keys and columns:** Keys index using Join's rules (ignoring blank, error, and non-finite keys) and emit in first-seen order (left keys first, then right-only keys). Shared columns are left non-key columns that also exist by exact name on the right. One-sided non-key columns appear in the summary as removed or added and never affect a row's status (a renamed column therefore reports as one removed and one added).
- **Row pairing and status:** Duplicate keys pair positionally, with excess rows on the longer side marked `added` or `removed` so row totals stay exact. Right-only rows are `added`, left-only rows are `removed`, and paired rows are `changed` if any shared column differs (two blanks count as equal; error cells are never unchanged) or `unchanged` otherwise. Rows with blank, error, or non-finite keys cannot match; they append after all matched rows (left then right) with status `skipped` and count only in `skipped`.
- **Output Frame and summary:** Output columns consist of the key column (left key's name and type, populated from whichever side has the row), `Status`, `<name> (before)` and `<name> (after)` per shared column (plus `<name> Δ` equal to `after − before` when both sides are numeric), followed by `<name> (removed)` and `<name> (added)` (blank where that side is absent), all normalized through `makeHeaders`. The summary counts `added`, `removed`, `changed`, `unchanged`, and `skipped`.
- **Price, volume, mix (`pvm`):** When `priceColumn` and `qtyColumn` name shared numeric columns on both sides, the summary includes `pvm`. Missing sides on added/removed rows contribute genuine `0` factors, whereas any non-numeric cell (blank or error) on a present side excludes the row from `pvm` and increments `excluded`. Across included rows: `totalBefore = Σ P0·Q0`, `totalAfter = Σ P1·Q1`, `price = Σ (P1−P0)·Q0`, `volume = Σ (Q1−Q0)·P0`, `mix = Σ (P1−P0)·(Q1−Q0)`, and `delta = totalAfter − totalBefore = price + volume + mix`.
- **Tests:** `reconcile.test.ts` covers skipped keyless rows, one-sided and renamed columns, removed/added column alignment, and `pvm` exclusions.

### Decision Matrix and Decision Sensitivity

The Decision Matrix node scores and ranks a Frame (or Cube) of options via `decisionMatrix(f, weights, normalize, breakdown = false, normalizeOverrides = {}, bounds = null)` ([[B17]] typedValueModel).

- **Scoring pipeline:**
  1. **Columns (`decision_columns`):** The first string column serves as the option label (defaulting to `Option 1`, `Option 2`, … when absent), and every other number or logical column serves as a criterion. Date columns are never criteria because serials are not scores. Having zero criteria fails with `#VALUE!` (`Decision Matrix needs at least one numeric criterion column`), and any error cell inside a criterion returns that error directly.
  2. **Deal-breaker screening (`decision_screen`):** Screening runs before imputation, normalization, and scoring so excluded options never skew column medians or scales. Any criterion with an `At least` or `At most` bound rules out options whose finite value (logical as `1`/`0`) violates the bound; non-numeric cells never fail a bound. A criterion with weight `0` acts purely as a screen.
  3. **Missing-score imputation:** Finite numbers score directly and logicals score as `1`/`0`. Missing numeric cells (blank, text, or non-finite) take the median of the remaining options' finite numbers in that column (averaging the middle pair for even counts, or `0` if none exist), while blank logical cells become `FALSE`. Imputed criteria are disclosed in the `Filled in` output column.
  4. **Normalization:** Each criterion uses `normalizeOverrides[name]` if present (safe against JavaScript prototype keys like `constructor`), otherwise `normalize`:
     - `none` keeps raw values unchanged.
     - `max` (default) divides by the column's maximum absolute value (leaving all-zero columns at `0`), mapping values into `[0, 1]` or `[−1, 1]`.
     - `range` maps the column minimum to `0` and maximum to `1` via `(v − min) / (max − min)` (constant columns become `0`), spreading bunched values like ratings or interest rates across the full range.
     - `rank` maps each value to the fraction of other rows it strictly beats, `count(o < v) / (n − 1)` (ties share the same fraction; a single row scores `1`).
  5. **Weighted score:** Non-finite weights default to `1`. `Score = round4(Σ effective × weight / Σ |weight|)` (or `0` when weights sum to `0`). `round4` rounds to 4 decimal places during computation (converting `-0` to `0`) so options displaying the same score always tie.
  6. **Ranking and output:** Options sort highest rounded score first using competition ranking (ties share a rank and skip subsequent ranks). Output columns include the label column (its source name or `Option`), optional signed per-criterion contributions `round4(effective × weight / Σ |weight|)` when `breakdown` is enabled (summing to `Score` within rounding and showing negative-weight criteria as penalties), `Score`, and `Rank`. Ruled-out options append at the bottom in input order with blank numbers and a `Ruled out by` column listing reasons such as `Rent over 2,400`, `Support under 6` (formatted with American comma grouping), or `no acceptable <nested>` (omitted if no bounds are set). If any ranked option used median imputation, a final `Filled in` column names those criteria. All column names run through `makeHeaders`.
- **Chained decisions on Cubes (`rank_cube` in `nodes/frames.rs`):** When a Cube enters Decision Matrix, the node ranks level by level and outputs a Cube (ports adopt Frame → Frame and Cube → Cube):
  - Each column holding nested Frames (such as from Nest Join) acts as an extra criterion whose value is the best acceptable option's score inside that row's Frame. Nested Cubes recurse cleanly, sharing a single Weights Frame matched by name across all levels.
  - Parent columns repeated verbatim in every cell of every nested Frame (matched using Nest Join's quantity/text key rules) are recognized as join keys and excluded from scoring at both levels; a numeric key labels rows by its display text when no text column exists. Non-key columns merely sharing a name or matching coincidentally in one Frame still score.
  - All nested Frames under one nested column pool together for screening, imputation, and normalization so options compare across parent rows before each nested Frame ranks its own rows. Pooled Frames unify option labels using each Frame's first non-key text column under the first Frame's label name.
  - Nested columns whose Frames have no scorable criteria (such as notes) carry through untouched at the end. Parent rows whose nested Frame is empty, missing, or completely ruled out are ruled out with `no acceptable <nested>`.
  - The output Cube inserts `Best in <nested>` (the top child's label) after the parent label column, names nested breakdown contributions `<nested> score`, and appends the ranked nested Frames at the end under their original names without colliding with `Score`.
- **Weights table (`resolve_weights(weights_frame, criteria)` in `decision.rs`):**
  - The first string column names criteria (trimmed, case-insensitive, first row wins). The weight column is the number column named `Weight`, `Weights`, or `Value` (else the first number column excluding `At least` and `At most`, which define bounds).
  - Non-finite weights (logicals count as `1`/`0`), omitted criteria, and unwired Weights Frames default to `1`—except on rows specifying `At least` or `At most` with a blank weight, where the weight defaults to `0` so limit-only rows act purely as screens (Sensitivity applies the same rule per scenario). Error cells return directly.
  - An optional `Norm` column overrides normalization per criterion via `parse_normalize` (lowercasing and stripping `÷` and spaces to match `raw`/`none`, `max`/`divmax`, `range`/`minmax`, or `rank`; anything else inherits the default).
- **Decision Sensitivity (`decision_sensitivity(scores, scenarios, normalize)`):**
  - The Scenarios Frame extends the Weights Frame: its first string column lists criteria, every number column other than `At least` and `At most` defines one named scenario, and optional `Norm` and bound columns apply to all scenarios. Omitted criteria default to weight `1`.
  - Missing scenario columns fail with `#VALUE!` (`Scenarios needs a number column per scenario`), and a Scenarios Frame whose rows match zero criteria fails with `#VALUE!` (`No Scenarios row is named after a criterion`) to catch renamed criteria instead of silently producing identical scenarios.
  - Output is a Cube with one row per scenario: `Scenario` (column header), `Winner` (top option, or `Tie: A, B` on rank-1 ties), `Margin` (`round4(top − runner-up)`, blank for one option, `0` exactly on ties), and `Ranking` (nested Frame with label, `Score`, and `Rank`).
- **Flip points (`flipPoints(scores, weights, normalize)`):**
  - Flip points mode reads the Decision Matrix's Weights Frame (including bounds; default all `1` if unwired), screens options, and identifies winner `W` as the first row of the ranked matrix (first in input order on ties). Nothing flips if one or zero options remain.
  - Holding all other weights fixed, option `i`'s score orders linearly by `A_i + e_ic · t` as criterion `c`'s weight `t` varies (sharing denominator `Σ|w|`). Options with `e_ic > e_Wc` overtake `W` when `t` increases past `t = (A_W − A_i) / (e_ic − e_Wc)`, and options with `e_ic < e_Wc` overtake when `t` decreases past that threshold. Crossings are constrained to stay on the current weight's side of zero so costs never flip sign into benefits; a crossing exactly at `0` is only a tie, not a flip. For a weight of `0`, the Less side is blank and the More side reports the nearer crossing in either direction.
  - Output is a Frame with one row per criterion: `Criterion`, `Weight`, `Less at`, `Winner if less`, `More at`, `Winner if more` (moving toward or away from zero in magnitude, so for negative cost weights Less is higher/closer to zero and More is more negative). Weights round to 2 decimals; absent crossings leave the threshold blank and repeat the current winner. Because crossings are unrounded, ties in the rounded 4-decimal ranking can appear slightly before a flip point.
- **Design rationale ([[B17]] typedValueModel):**
  - Defaulting to `max` normalization outperforms `range` and `rank` on the independent intuition battery (`decisionIntuition.test.ts` over `tests/fixtures/decision-scenarios.json`, exporting `answer` and recording intentional mathematical rulings in `ruling`) while remaining fixable via deal-breakers or `range` overrides when needed.
  - Signed breakdown contributions avoid displaying an expensive, negatively weighted option with a positive `1.0`; unscaled values would be a separate detail option rather than replacing signed contributions.
  - Ranking on rounded scores guarantees consistency between displayed scores, ranks, and Sensitivity's zero-margin ties; median imputation prevents missing prices from winning as `$0` while `Filled in` keeps imputation transparent; screening before scoring prevents eliminated outliers from distorting scales; and flip points report exact single-criterion sensitivity in user weights (while multi-weight simultaneous sensitivity, soft penalty thresholds, probabilistic decision trees, or per-level Weights Frames would each reopen these choices).
- **Tests:** `decisionMatrix.test.ts` covers scoring, weights, normalizations, overrides, median fill, breakdown, deal-breakers, Sensitivity, flip points, chained Cubes, and `Filled in`; `decisionIntuition.test.ts` covers the scenario battery including Choice Ladder; `decisionSeed.test.ts` verifies the Decision Matrix seed notes against computed outputs.

### Choice Ladder

`choiceLadder(f, weights, limits, normalize, close, choices)` turns a Decision Matrix's options into a prioritized action sequence under resource limits and dependencies. Core kernels live in `ladder.rs`, interactive choice updates live in `nodes/ladderOps.ts` (`nextChoices`: taking a choice, moving a retaken pick to the end, undoing by name, clearing), and the visual figure is specified in [[chart-figures#The CSS and canvas figures]].

- **Inputs and validation:**
  1. **Limits:** Each row defines one resource: its first text column names an Options number or logical column (trimmed, case-insensitive, first row wins), `At most` sets its cap (defaulting to the first other number column if absent), and `At least` sets its floor. Resources with a finite cap or floor are **countable**; resources with neither are **rough** costs with no fixed budget (such as political capital). Unwired Limits means zero resources. Missing text columns, missing Options columns (`Choice Ladder: no Options number column is named …`), unreachable floors (`Choice Ladder: the options can't reach …'s At least`), and cell errors fail with `#VALUE!` (or propagate the cell error).
  2. **Relations and flags:** Optional text columns `Requires` (`Needs`, `Prerequisites`, `Depends on`) and `Excludes` (`Conflicts`, `Conflicts with`) list option names separated by commas or semicolons (trimmed, case-insensitive; self-references and unknown names are ignored; `Excludes` is symmetric). Optional logical columns `Must` (`Must have`) and `Never` flag options, and optional text column `One of` forms mutually exclusive groups (trimmed, case-insensitive; blank means ungrouped).
  3. **Screening:** Before scoring, options failing a Weights deal-breaker (Decision Matrix step 2), flagged `Never`, or transitively requiring an excluded option are removed into `ruledOut` in input order; remaining steps ignore them. Any `Must` option excluded here fails with `#VALUE!` explaining why (`Choice Ladder: Must option … is also marked Never`, `… is ruled out by …`, or `… needs an option that is ruled out`).
  4. **Scoring and costs:** Cost columns are excluded from criteria unless explicitly named in the Weights Frame; relation and flag columns are never criteria or labels. Remaining criteria score identically to Decision Matrix (`decision_scores`). Each criterion's **value** is its contribution—or `|w|/Σ|w| + contribution` for negatively weighted criteria—so values stay non-negative. Options scoring `0` are taken only when they fit; options scoring below `0` are taken only when required by another option. Negative countable costs clamp to `0`, while rough costs retain their sign so negative rough costs earn capital back. Logical cost cells map `TRUE` to `1` and all else to `0`; non-finite numeric costs impute the kept options' column median (`0` if none), and error cells propagate.
  5. **Priority order (`priorities`) and closeness (`is_close`):** With rough costs, priority equals score divided by the option's share of rough costs (each rough cost divided by its column's max magnitude), putting zero- or negative-rough-cost options first by score; without rough costs, priority equals score. Two options in the same tier are close when their priorities differ by at most `close` of the larger (`close` is a fraction, with values `≥ 1` interpreted as percents, negative/non-finite/wired blank becoming `0`, and card default `0.05`).
- **Planning and rung construction:**
  - **Optimal plan (`best_plan`):** When any countable resource exists, exact branch-and-bound maximizes total score subject to every cap, floor, `Requires`, and `Excludes` constraint (pruning branches unable to meet remaining floors, breaking score ties toward more options so zero-score options ride along and negative-score options enter only when required). Exceeding `MAX_OPTIONS` (`40` in `ladder.rs`) or two million steps, or having no feasible plan meeting all floors (`Choice Ladder: no plan meets every At least`), fails with `#VALUE!`. Without countable resources, open options scoring `≥ 0` enter in priority order along with their prerequisites if conflict-free and net score `≥ 0`, banning options with unsatisfiable prerequisites and rerunning so options blocked only by them can enter.
  - **Rung building (`build_ladder`):** Starting from full limits:
    - Any untaken `Must` option is picked first (`must`) with no forks or strikes. Conflicting or over-budget `Must` sets (including their prerequisites) fail up front with `#VALUE!` (`must_clash`).
    - Otherwise, the ladder picks the highest-priority open option included in the current `best_plan`. Earlier open options omitted by that side's best plan are marked `struck` on that branch only, while options conflicting with the pick record in `conflicts`. Unmet prerequisites pull in ahead of their dependent (`required`), and options taken solely to satisfy a remaining floor mark as `quota`.
    - **Forks:** Only merit picks (never `must`, `required`, or `quota`) can fork, pairing with the nearest open affordable option whose prerequisites are met, provided it is close, preserves floor feasibility, and yields a different final option set (`same_set`—mere reordering does not fork). Flow splits proportionally to scores (`close`), the unpicked option stays open, neither child forks on its immediately following rung, and active parallel paths cap at `6`. Saved choices settle matching forks (`chosen`, later choice winning) and leave the skipped branch as a dead-end `passed` rung with zero flow; choices whose fork never arises are ignored.
    - **Merging and main line:** Paths reaching identical future states (same open options, met prerequisites, remaining caps, and remaining floors) merge and sum their flow even after different earlier picks. Paths end when nothing remains to take, and the **main line** follows the higher-flow branch at each fork (matching the optimal plan in order when no forks occur).
- **Outputs:**
  - `Plan` lists the main line with columns `Rung`, the label column (or `Option`), `Choice` (`Clear pick`, `Close`, `Your pick`, `Must`, or `Needed` for `required` and `quota`), `Score`, one column per resource (carrying the cost column's unit and format), `<resource> so far` running totals (letting readers cut rough costs where they judge capacity runs out), and `Filled in` when any score or cost was median-imputed. Names run through `makeHeaders`; `frameShape` declares the first four columns and marks the shape `dynamic`.
  - `Ladder` outputs the figure value carrying states, edges, and fork-settling choices.
- **Design scope:** Choice Ladder focuses on sequential prioritization with optional human judgment at close, outcome-changing forks; time-dependent capital recovery or valuing unspent capital would reopen this design.
- **Tests:** `choiceLadder.test.ts` covers seed plans, forks, saved choices, `close`, deal-breakers, `Must`/`Never`, floors, missing costs, `One of`, and `#VALUE!` errors; `ladder.rs` unit tests compare `best_plan` against exhaustive search on 1,500 random problems; `ladderOps.test.ts` tests `nextChoices`; `decisionIntuition.test.ts` tests ladder scenarios.

### Allocator

`allocateFrame(f, mode, amount)` distributes an amount across categories within per-row bounds using exact closed-form kernels in `decision.rs` (`allocate_frame`, `allocate_budget`, `allocate_min_target`, `allocate_proportional`) with no general solver.

- **Columns (trimmed, case-insensitive):**
  - The weight column matches `weight`, `weights`, or `value` (non-finite weights default to `1`; ordered weights use this column rather than a wired list).
  - Range columns match `min` and `max`, falling back to the first two non-weight number columns; missing either fails with `#VALUE!` (`Allocator needs a min and a max number column`), non-finite bounds fail with `#VALUE!` (`Allocator: every min must be a number`), and error cells return directly. Each row swaps `min`/`max` if inverted so the smaller value is the floor and the larger is the ceiling.
  - The first string column names categories (defaulting to `Item 1`, `Item 2`, …).
- **Weight normalization and output:** Non-finite or non-positive weights clamp to `0`; if every weight is `0`, all weights become `1` so dividing by `Σw` is always valid. Output columns are `<name column or Category>`, `Allocation` (carrying the `min` column's unit and format, placed first among numbers for charting), and `Share` (raw fraction of total allocation, or `0` when total is non-positive).
- **Modes:**
  - **`budget` (Fit budget, water-filling):** This mode allocates `amount` proportionally to weights within bounds via `clamp(λ·wᵢ, minᵢ, maxᵢ)`, finding the exact level `λ` among breakpoints `minᵢ/wᵢ` and `maxᵢ/wᵢ`. Zero-weight categories take their floor unless all weighted categories hit their ceilings with budget remaining, in which case the surplus splits equally among zero-weight categories. Budgets `≤ Σmin` return all floors, and budgets `≥ Σmax` return all ceilings.
  - **`minTarget` (Min for target, fractional knapsack):** This mode finds the minimum total spend achieving weighted value `Σwᵢaᵢ ≥ amount` by funding all floors first and then buying additional allocation from highest-weight categories down to their ceilings. Unreachable targets fail with `#VALUE!` reporting `Σwᵢ·maxᵢ` (`The target is out of reach: the most is <n>`).
  - **`minProportional` (Min proportional, ignoring `amount`):** This mode finds the minimum spend keeping positive-weight categories proportional above their floors via `k = maxᵢ(minᵢ / wᵢ)` and `aᵢ = clamp(k·wᵢ)`, setting zero-weight categories to their floor.
- **Tests:** `allocator.test.ts` covers the seed allocation, worked examples and edge cases for all three modes, and inverted-range normalization.

### Greedy Queue

`greedy_queue` (`nodes/queue.rs`) runs the sequential construction loop of a run-optimization model while leaving domain rules (priority order, pick cost, and eligibility) as readable, editable LAMBDA cards in the graph. One node covers dispatch (severity, age, distance), job-shop scheduling (earliest due date or shortest processing time on machines with daily capacity), bin packing (heaviest first), and nearest-neighbor routing, executing a simulated year in well under a second compared to ~5 s in a Simulation Composite.

- **Inputs and groups:**
  - **Items** is a Frame with one row per item. **Group column** (Behavior: one group) assigns each item to a group; blank cells (or omitting the column when Start names it) place items in a shared pool available to any group. **Opening step** (`step`, Behavior: all at step 1) is the floored step when an item opens (non-numeric cells fail with `#VALUE!` naming the row). Any named column missing from Items fails with `#REF!`.
  - **Groups** (`start`) is a Frame carrying the group column; groups register in Start's row order followed by any new group names found in Items (matching trimmed, case-insensitive, keeping first spelling, matching Local Search). Without a group column, one group takes every item. Inside formulas, the picking group's Start row exposes `group_<column>` and also supplies `last_<column>` before the group's first pick wherever Start shares an item column name.
- **Ordering, cost, and transitions:**
  - **Order by** and **Cost** are item column pickers (Behavior: none); with neither an Order by column nor an Order formula, items pick in input order. The card's order toggle selects **Smallest first**, **Largest first** (both using the Order by column via `orderBy: column` and `orderDir`, blanks last in both directions), or **Cheapest first** (`orderBy: cost`, ordering lowest total pick cost first so nearest-neighbor routing wires its distance formula once into Cost, hiding the Order by column unless wired).
  - **Order formula** (`order`) is a LAMBDA whose return value (a number or comparison list, smallest first, blank as `0`) breaks ties after the Order by column or defines the full order alone; remaining ties break by earliest opening step and then input row order. **Cost formula** is a LAMBDA returning a number (its first value; `0` if unwired) added to the Cost column.
  - **Transitions** (`transitions`) is a Frame with **From**, **To**, and a numeric value column in any unit ([[C25]] firstClassUnits: drive minutes, kilometers, changeover time, or setup dollars). Each item's transition cost from the group's previous pick (or its Start row; `0` before the first pick without Start, and `0` when the item has the same name as the previous pick) adds to its pick cost. Its rules popup sets four options:
    - **Direction (`transitionsDirection`):** Either **Both ways** (keeping the minimum of both directions) or **From → To only** (for one-way streets and asymmetric changeovers).
    - **Unlisted pairs (`transitionsUnlisted`):** **Go through others** (`through`, default) computes all-pairs shortest chains upfront via Floyd–Warshall (up to 500 distinct names, else `#DOMAIN!`), allowing chains to undercut direct rows, whereas **Not allowed** (`none`) uses listed rows directly.
    - **Name column (`transitionsMatch`):** The Items column matching From/To (defaulting to the first text column other than the group column, and matched by name or first non-group text column on Start).
    - **Value column (`transitionsOf`):** The numeric cost column in Transitions (defaulting to the first number column other than From and To).
  - Missing columns or Items lacking a text match column fail with `#REF!`; unknown place names fail with `#REF!` (`"Transitions never names X"`). Unlisted or unreachable pairs fail with `#VALUE!` (`"Transitions has no row from X to Y"` or `"no way from X to Y"`), as do negative, blank, or non-numeric transition costs, blank item/Start names, and non-numeric Cost column cells. The pick cost inherits the Cost column's unit or the transitions' unit (mismatched units fail with `#UNIT!`), and Budget can spend from transitions alone.
- **LAMBDA parameter bindings ([[C50]] lambdaBindsByName, `matrix::wired_lambda`):** Formulas bind item columns by name, `last_<column>`, `group_<column>`, `wait` (steps since opening), `step`, and `used` (budget spent this step). Unrecognized parameters fail with `#VALUE!`. **Allowed** returns `TRUE`/`FALSE` (non-zero numbers are true, blanks are false, unwired allows every item). Non-numeric/non-boolean returns fail with `#VALUE!` naming the row, and formula errors become the card's output.
- **Step loop and turn order:**
  - Starting from the earliest item's opening step, the loop runs for **Step count** steps (or until all items are picked; exceeding 100,000 steps fails with `#DOMAIN!`). At each step, newly opened items join their queues, and **Step start: Back at its start** (`stepStart`) resets `last_` to each group's Start row.
  - Picks continue until no group can pick. Under **Turn order: Each group in turn** (`turns: rotate`), groups take one pick per round in order; under **Best match, any group** (`best`), every pick selects the best-keyed `(group, item)` pair across all groups (ties go to the earlier group).
  - A group picks its best-ordered allowed item from its own queue or the shared pool that fits within **Picks per step** and **Budget per step** (`used + cost ≤ budget`). A group's first pick of a step always fits so oversized items cannot deadlock, and the card surfaces **Over budget** with the count of solo over-budget picks. Setting Budget without a Cost column, Cost formula, or Transitions fails with `#VALUE!`; leaving both Picks per step and Budget unset allows one pick per group per step. When the best item does not fit, **Oversize items: Stop** (`mode: stop`) ends the group's step, while **Skip it** (`skip`) tries the next item (first-fit packing).
- **Outputs:** **Picks** returns picked items in pick order with their original columns plus `Picked` (step), `Wait`, `Cost`, and `Used Before` (updating or adding the group column for pooled items and replacing colliding column names). **Left** returns unpicked items in input order. **Total** sums every pick's `Cost`.
- **Heuristics and card face:** Standard examples implement earliest due date (Jackson's rule), shortest processing time, first-fit decreasing (Dósa 2007, at most 11/9 OPT + 6/9 bins), and nearest-neighbor routing; Graham's list scheduling corresponds to **Best match, any group** ordered by `used`. Settings live in the rules popup ([[config-popups]]) so the card face stays compact: tables (Items, Groups, Transitions), three collapsible socket sections (**Formulas**, **Numbers**, **Columns**, opening automatically when wired/set and keeping wired sockets live on captions), the accent **Edit Rules** button (`CardOpenButton`), a pipeline-stepper summary of active rules (e.g., `"Next: cheapest first"`, `"Next: largest Severity first, then by formula"`, `"Cost: Hours + transitions"`, `"Groups: by Machine, in turn"`, `"Steps: all at once"`, `"Per step: within Budget, skip what won't fit"`, showing `"wired"` for cabled columns), and outputs. Local Search follows the same face layout with Plan, Cost/Penalty/Allowed if formulas, Rounds, Cost/Group column sockets, and Cost/Groups/Ends/Search summaries. Optimization cards head their controls consistently: Solver (**Goal**: Maximize | Minimize, **Column total**, **Formula total**, **Balancing column**, and **Limits**), Assignment (**Goal**), Shortest Path (**Each link** and **Route**), Pareto Front (**Columns**: **Lower-is-better**, **Higher-is-better**), and Staffing (**Work** and **Target**). Each setting label is a noun phrase while its choices carry verbs (DESIGN.md § Voice, such as **Oversize items**: Stop, Skip it).
- **Tests:** `queue.test.ts` covers list ordering, budget and both oversize modes, Start rows, Allowed with `group_`, shared items, both turn modes, error refusals, and persistence.

### The rules popups

Greedy Queue and Local Search configure their settings through dedicated rules popups following [[config-popups]] (store: `queueRulesStore.ts`; component: `QueueRulesPopup.tsx`):

- **Greedy Queue popup:** The Greedy Queue popup presents **Next item** (Order: Smallest first | Largest first | Cheapest first; Order column, dimmed under Cheapest first), **Cost of an item** (Cost column; Transitions Direction, Unlisted pairs, Name column, and Value column, dimmed without a wired Transitions Frame), **Groups** (Group column; Turn order), **Steps** (Opening step; Step start, dimmed without Groups), and **Budget per step** (Oversize items, dimmed without a Budget).
- **Local Search popup:** The Local Search popup presents **Cost of an item** (matching Greedy Queue), **Groups** (Group column; Item moves; Group end), and **Search** (Search effort: Quick | Thorough).

### Local Search

`local_search` (`nodes/improve.rs`) implements the improvement phase paired with Greedy Queue's construction phase (mirroring OR-Tools' first-solution + local-search architecture). Given a plan and LAMBDA rules in the graph, it applies classic neighborhood moves while lowering the total objective.

- **Inputs and sequence walk:**
  - **Items** is an ordered plan Frame (such as Greedy Queue's Picks). **Group column** (Behavior: one group) partitions rows by group (missing column on Items or Start fails with `#REF!`); groups register from Start's rows followed by new item group names (case-insensitive), allowing empty Start groups to receive items.
  - Each group's sequence is walked in order. Each item's cost equals its **Cost** column (`0` if blank) plus **Cost formula** (binding item columns, `last_<column>` from the previous item or Start row, `group_<column>`, `before` as cumulative group cost, and 1-based `position`; reading `at` in Cost formula fails with `#VALUE!`). `at` equals `before + cost` (modeling release times via `MAX(0, ready - before)`). **Penalty** binds the same variables plus `at` and adds to the objective without advancing `at` (such as tardiness `MAX(0, at - due)`). **Allowed if** returns `TRUE`/`FALSE` over the same variables, counting refusals against the plan.
  - With **Group end: Back at its start** (`ends: return`), every group with a Start row adds a return leg back to its Start row, included in **Total** and reported on each group's last item in the **Back Home** column so `Cost` plus `Back Home` equals `Total`. **Transitions** works identically to Greedy Queue (including the return leg under `ends: return`). Unwired Cost and Penalty default to `0`, unwired Allowed allows every position, and non-numeric outputs fail with `#VALUE!` naming the row.
- **Objective and neighborhood moves:**
  - The objective is lexicographic: minimize constraint refusals first (repairing infeasible plans automatically), then minimize `Σ Cost + Σ Penalty`, requiring improvement exceeding `1e-9` of the starting total to avoid floating-point noise.
  - Neighborhood moves (Lin 1965; Or 1976; Croes 1958 for 2-opt) include **move** (relocate 1 item, plus **move 2 together** and **move 3 together** for Or-opt chains), **swap** two items, and **flip** (2-opt segment reversal within a group). Under **Item moves: Move between groups** (`reach: across`, default), moves and swaps span all groups; under **Stay in their group** (`within`), they stay inside each group.
  - Passes sweep items group by group, taking each item's best improving move and skipping quiescent items via don't-look bits (Bentley 1992) until an adjacent link changes. Search stops at a local optimum, after **Rounds** (`passes`; `0` evaluates the input plan without moving), or at a deterministic work cap of 1,000 passes / 20 million item evaluations (recording a `"time limit"` row).
- **Search effort (`stuck`):** **Quick** (`stop`) halts at the first local optimum. **Thorough** (`look`) adds guided local search (Voudouris & Tsang 1999): at each local optimum, it penalizes links with the highest cost-to-penalty ratio (each mark adds `0.1 × mean link cost` to the guided objective), reactivates endpoint items, continues searching, and scores each new optimum unpenalized (logging `"kept looking"` when a new best is found). Thorough search budgets up to 10× Quick's work (floor 200,000 evaluations) within `passes`, ensuring it is never worse than Quick while bounding runtime (for example, 100 random stops improve from 7,808 to 7,612 km in ~0.1 s extra, and 250 stops from 12,375 to 12,164 km in ~1.2 s extra).
- **Fast move evaluation:** Each LAMBDA call builds only the variable bindings it reads (`Body::call_by`). When no formula reads `before`, `at`, or `position`, move scoring evaluates only broken/created links in O(1) using cached item/pair/group evaluations and running sums for 2-opt flips. When prefix-dependent variables are read, changed sequences walk from the first modified position, memoizing up to 400,000 `(item, prev, group, cost-so-far)` evaluations and short-circuiting whenever the walk rejoins the previous walk's state. Both paths produce identical plans.
- **Outputs:** **Plan** returns ordered groups and items with updated group column plus `Position`, `Cost`, `So Far` (`at`), `Penalty`, and `Allowed` (replacing colliding names). **Total** returns the final objective. **Changes** logs each improvement starting from `Change` `0` (`Kind` `start`) with `Kind` (`move`, `move 2 together`, `move 3 together`, `swap`, `flip`, `time limit`), `Total`, and `Not Allowed`.
- **Tests:** `localSearch.test.ts` covers route uncrossing, round trips, machine-job tardiness with release times, refusal-first repair, improving Greedy Queue routes, fast-link vs. full-walk equivalence, error refusals, and persistence.

### Solver

`solver` (`nodes/solver.rs`) brings Excel's Simplex LP (plus MIP, separable piecewise-linear, and trust-region nonlinear optimization) to a single card. Its core engine `crate::lp` runs dense two-phase simplex (Dantzig's rule switching to Bland's rule after 50 degenerate pivots to prevent cycling) with dual values and depth-first branch-and-bound on the most fractional integer variable (preferring the branch nearer the LP relaxation, capped at 20,000 sub-problems).

- **Options and linear goal:** **Options** is a Frame with one row per decision variable. **Goal** (Behavior: sum of amounts if no formula) names the column whose weighted sum (`Σ column × amount`) is maximized (**Maximize**, `goal: max`) or minimized (**Minimize**). Built-in option columns are **Min** (blank defaults to `0`), **Max** (blank means unbounded), **Whole** (`TRUE`, `1`, or `yes` constrains the amount to integers), and **Min If Used** (semi-continuous lower bound enforced with a binary switch, setting `Min` to `0`).
- **Limits (`limitList` and `SolverLimitsPopup.tsx`):** Limits are stored as `{ measure?, of, by?, where?, is?, sign, limit, limitColumn? }` (`sign` in `le`, `ge`, `eq`) and edited via the **Edit Limits** button (`CardOpenButton`, [[config-popups]]). Each limit is written as a structured sentence: `[measure] [Options column or Amount] must be [at most / at least / exactly] [number or its column]`, with optional **Add Condition** clauses (`"Only where a column is a value"` and `"Once for each value of a column"`, matching values like SUMIFS: numbers numerically, text case-insensitively):
  - **Total (`total`, default):** This measure constrains `Σ column × amount`.
  - **Average (`average`, requires a column):** This measure constrains the weighted average `Σ c·x ÷ Σ x` linearly as `Σ (c − bound)·x` against `0`.
  - **Share of (`share`, requires Only where or For each):** This measure constrains a subset's or group's share of its parent total (fraction entered/displayed as percent like `"30%"`); columns cannot be negative so the linearized inequality preserves direction.
  - **Number used (`used`):** This measure constrains the count of positive-amount options using a binary switch per option (`sliver × switch ≤ amount ≤ reach × switch`, where `sliver` is `1` for Whole options or `1e-6` otherwise, and `reach` is `Max` or the LP maximum with every Min If Used option's Min at `0`, failing with `#SOLVE!` `"Nothing limits … give it a Max"` if unbounded). `lp::solve_scaled` requires `|switch − round(switch)| × reach < 1e-7` so huge reaches cannot leak non-zero amounts through near-zero switches. Options counted by `used`, `average`, or `share` cannot have negative `Min` (`#VALUE!` naming the option). Switching away from `each` without `by` clears any column-sourced bound.
  - **Each option's (`each`):** This measure emits one row per counted option (`column × amount`), labeled `"Amount of Chair"` from the option's first text cell.
  - **For each (`by`):** This clause repeats the limit per distinct value of `by` in first-seen order (blank as its own group, e.g., `"Total Amount for From A"`). Bounds can reference a column (`limitColumn`, skipping blanks and failing with `#VALUE!` `"Limit N: Supply differs within From A, so it can't be one limit"` if values disagree within a group). Numeric bounds commit on Enter/blur (commas allowed; blank fails with `#VALUE!` `"Limit N has no number"`), saving and recalculating immediately. **Add limit** initializes a Total on the first unconstrained column, and measures that require columns or conditions auto-populate them.
- **Balancing column (`balance`):** When set (Behavior: none), Solver minimax/maximin balances the goal column across `balance` groups (minimizing the maximum group total or maximizing the minimum group total via free variable `t = t⁺ − t⁻` with `Best = t`). Balancing applies only to the linear goal column; when a goal formula is wired, it is ignored and its row moves beneath `"Not used by a goal formula"`. Shadow prices are blank under balancing.
- **Separable goal formula (`goalFormula`, `curved`):** A wired LAMBDA evaluates per option using the option's columns and `amount`, summing across options plus any configured goal column (an unset goal column contributes `0` when a formula is wired). Using separable programming (Dantzig 1960), each option's range `[Min, Max]` (or LP-derived upper bound; unbounded fails with `#SOLVE!` `"Nothing limits option row N: give it a Max or a limit"`) is sampled at 17 points (every integer if Whole with range ≤ 32) into piecewise-linear variables:
  - For concave-maximizing / convex-minimizing curves, the LP fills pieces in order automatically and reports **Optimal**.
  - For non-convex kinks (setup costs, bulk discounts, rising-and-falling curves), binary switches are added only at kinks where piece `k+1` beats piece `k` (switch on forces piece `k` full; switch off zeros all pieces after `k`), solved by branch-and-bound with status `"Best found: the goal formula rises and falls, so it was searched in steps"`.
  - Thirteen refinement rounds sample 5 points around the previous solution at half the prior spacing (retaining coarse points so distant regions stay visible), reaching ~1/260,000 precision (`60.0002` for exact `60` on `[0, 100]`). **Best** reports the exact formula value at the final amounts, limits stay linear, and the size guard counts pieces, switches, and bounded options upfront (failing with `#DOMAIN!` `"Too large for the Solver with a goal formula"`).
- **Coupled nonlinear goal formula (`search`):** When `goalFormula` reads plan totals (`total_amount` for `Σ amounts`, or `total_<column>` for `Σ column × amount` with text and blanks as `0`), the problem is non-separable and runs sequential linear programming in a trust region (Griffith & Stewart 1961), filling Excel GRG's role:
  - Starting from a feasible plan, central-difference gradients (step `1e-6 × range`, one-sided at bounds so formulas like `SQRT(amount)` never evaluate outside `[Min, Max]`) are optimized by LP inside a trust box starting at 25% of each range (doubling up to full range on improvement, quartering on rejection, stopping under `1e-7` of range or 200 steps). Whole variables and switches stay integer inside every step's LP.
  - Solver runs 6 deterministic starts (the linear LP optimum plus 5 xorshift-seeded feasible corners) and returns the best local optimum with status `"Best found: the best of 6 searches from different starting plans, each to a plan no small change improves"`. Discontinuous jumps (like `IF` on a total) can halt at the jump, shadow prices are blank, 30 options solve in ~150 ms, and formula returns must evaluate to numbers (lists sum, blanks count as `0`, quantities use display magnitude; anything else fails with `#VALUE!` naming the row).
- **Outputs and limits:** **Plan** appends **Amount** to Options; **Best** holds the objective total; **Limits** lists each built constraint (**Limit**, e.g., `"Average Fat where Blend is House"`, **Must Be**, **Bound**, **Used**, **Slack** with `0` on `=`, and **Shadow Price**, blank when integer variables, averages, shares, or counts apply). Magnitudes within `1e-9` of `0` snap to `0`. Non-optimal runs display their status (such as `"Best found: stopped after 20000 branches"`). Missing columns fail with `#REF!`, invalid numbers/coefficients fail with `#VALUE!`, infeasible or unbounded models fail with `#SOLVE!` (`"No plan meets every limit"` or missing-limit notice), and models exceeding 5,000 options, 2,000 limits, or a 25M-cell tableau fail with `#DOMAIN!` (a 40×40 transport plan with 1,600 options and 80 limits solves well under a second).
- **Tests:** `lp.rs` tests Wyndor's mix/duals, diet, equalities/bounds, infeasible/unbounded cases, branch-and-bound knapsack, 300 random MIPs vs. brute force, 300 random LPs vs. duals, and 200 assignments vs. all permutations; `solver.test.ts` covers all linear/MIP/separable/coupled features, limits, balancing, Min If Used, edge-case regressions, error refusals, and persistence.

### Assignment

`assignment` (`nodes/solver.rs`) solves optimal 1-to-1 matching on a cost grid for **Least total** (`goal: min`) or **Greatest total** (`max`) using the exact Hungarian algorithm with potentials (Kuhn 1955; Munkres 1957; `lp::assign`, O(`rows² × columns`)), transposing automatically so the shorter side is assigned.

- **Costs input:** The first column names rows when it holds text, and every numeric column represents a job. Blank cells denote forbidden pairs (priced above any valid plan so they are left unassigned unless forced, then cleared); non-numeric non-blank cells fail with `#VALUE!` naming the cell.
- **Outputs:** **Pairs** returns one row per input row (name column, **Assigned** job header or blank, and **Cost**), leaving excess rows blank when rows outnumber jobs; **Total** sums assigned costs.

### Shortest Path

`shortest_path` (`nodes/solver.rs`) runs Dijkstra's algorithm over a **Links** Frame containing **From** and **To** columns (rows with either blank are skipped) and an optional **Cost** column picker (Behavior: `1` per link to count hops; negative or non-numeric costs fail with `#VALUE!`). Links traverse **Both ways** (`direction: both`) or **From → To only** (`one`), and place names match case-insensitively while preserving first-seen spelling.

- **Single-target vs. all-destinations mode:** **From** names the origin (empty outputs blank; unknown place fails with `#REF!`). When **To** is set, **Path** lists the route step by step (**Step** from `0`, **Place**, **Leg**, **So Far**) and **Total** gives total cost (`#SOLVE!` if unreachable). When **To** is empty (Behavior: every place), **Path** lists every reachable place nearest first (**Place**, **Distance**, **Route** written out like `"Depot → Downtown → Sequoyah"`) and **Total** sums all distances to compare hub candidates. Ties keep the first path found.

### Pareto Front

`pareto` (`nodes/solver.rs`) filters options to the non-dominated Pareto front—options that no other option beats on one measure while matching or beating on all others—in O(`options² × measures`) up to 5,000 options.

- **Inputs and outputs:** **Lower-is-better columns** and **Higher-is-better columns** accept comma-separated lists (`Call::csv_text`) or wired lists (both empty outputs blank). Missing columns fail with `#REF!`, and non-numeric measure cells fail with `#VALUE!` naming the row. **Front** returns non-dominated options in input order; **All** returns every option with **On Front** and **Beaten By** (dominating count).
- **Tests:** `networks.test.ts` covers Assignment, Shortest Path (both/one-way, hop counts, all-destinations, refusals, persistence), and Pareto Front.

### Staffing (Erlang C)

`staffing` (`nodes/solver.rs`) models an M/M/c queue (Erlang 1917) from required inputs **Arrival rate** (per hour) and **Job time** (minutes)—empty outputs blank, non-positive values fail with `#DOMAIN!`, and inputs may carry compatible time/rate units ([[unit-flow#Optimization cards]]).

- **Calculation:** Offered load equals `arrivals × minutes / 60` servers (loads above 10,000 servers fail with `#DOMAIN!`). Starting from the fewest servers `c > load`, Erlang B computes recursively and Erlang C evaluates as `C = cB / (c − load(1 − B))` to avoid factorial overflow.
- **Outputs:** **Target wait** (minutes, Fallback `0`) and **On-time share** (Fallback `0.8`, must be `< 1` else `#DOMAIN!`) determine **Staff needed**, the fewest servers meeting the target share. **Staff levels** tabulates rows up to 3 servers past Staff needed (capped at 200 rows) with **Staff**, **Busy** (`load / c`), **Chance to Wait** (`C`), **Mean Wait** (`C × minutes / (c − load)` in minutes), and **In Time** (`1 − C·e^(−(c − load) × target / minutes)`). **Busy**, **Chance to Wait**, and **In Time** carry a 1-decimal percent display format (`0.84` displays as `84.0%` while remaining fractional), and **Mean Wait** carries a 1-decimal numeric format.
- **Tests:** `networks.test.ts` verifies 100 calls/hour at 3 minutes targeting 80% within 20 seconds (8 agents) and checks every row's service level against direct Erlang C computation.

### Group Cost Settle

The Group Cost Settle node computes who pays whom in the fewest transfers using greedy kernels in `planners.rs` without a solver. Both modes feed `min_transfers(balances)`:

1. Balances for the same person net first (names match case-insensitively, keeping first spelling) so nobody pays themselves.
2. Creditors (net above half a cent) and debtors sort stably largest-first so ties preserve input order deterministically.
3. The largest creditor repeatedly settles against the largest debtor until one reaches zero, rounding every transfer to cents.

- **Totals mode (`settle_frame` in `planners.rs`):** Each row provides a name, amount paid (non-finite treated as `0`), and optional `share` weight (`1` for equal share). Weights apply whenever any row supplies one or the card's `split` requests weighted shares (blank, negative, or non-finite weights default to `1`). Fair share equals `paid total × weight / Σ weights` and balance equals `paid − share` (positive is owed, negative owes).
- **Ledger mode (`settleLedger(expenses)`):** Each expense specifies an amount fronted by one or more payers and split equally across its beneficiaries (`null` beneficiaries means the full group roster). The entire roster registers upfront in first-appearance order (payers before beneficiaries, row by row; duplicate names within one expense count once; expenses without payers or beneficiaries skip). Each expense credits payers equally and debits beneficiaries equally (negative amounts represent refunds). Per-person paid totals, fair shares, and nets round to cents before feeding `min_transfers`; Ledger mode is equal-split only.
- **Outputs:** `transfers` has columns `From`, `To`, and `Amount`. `net` has columns `Person`, `Paid`, `Owes`, `Owed`, and `Net`, where `Net` is each person's fair share (true cost), `Owes` is positive remaining balance owed to the group, `Owed` is negative amount coming back, and `Paid + Owes + Owed = Net`.
- **Tests:** `settle.test.ts` covers both modes, weighted shares, cent rounding, empty groups, full-group rosters, case-insensitive names, and refunds.

### Payoff Planner

The Payoff Planner node runs month-by-month debt amortization in `planners.rs` without a solver.

- **Debts and priority (`payoff_plan` in `planners.rs`):** Each debt has a name, balance, APR (fractions like `0.18`, or `≥ 1` interpreted as percents like `18`; negative/non-finite defaults to `0`; monthly rate is `APR / 12`), and minimum monthly payment. Avalanche orders debts highest monthly rate first (so `18` and `0.24` compare accurately), while snowball orders smallest balance first; ties keep input order.
- **Monthly step (`payoff_plan(debts, extra, order)`):**
  1. Interest accrues on every open debt, and each open debt pays its minimum capped at its balance.
  2. The cascade pot collects `extra`, freed minimums from debts that started open and cleared, and any unused portion of a minimum exceeding a debt's balance.
  3. The pot pays down the highest-priority open debt and cascades down the order.
- **Completion and limits:** Balances at or below half a cent count as cleared. The plan returns total months to clear, monthly balances (`[month][debt]` rounded to cents, with month `0` as starting balances), per-debt payoff month (`0` if already clear) and interest, and total interest. If any debt remains open past 600 months, the kernel throws naming the first unpayable debt and the node returns `#VALUE!`.
- **Outputs:** A wired blank `extra` defaults to `0`. **Summary** has one row per debt (`Debt`, `Months`, `Interest` in the Balance column's unit, and `Payoff date` adding months to the start date using `EDATE` month-end clamping); **Schedule** has `Month` plus one balance column per debt.
- **Tests:** `payoffPlanner.test.ts` covers payment cascades, avalanche and snowball orders, percent APRs, single/already-clear debts, Summary/Schedule outputs, wired extra payments, and runaway plans.

### Earned Value

The Earned Value node computes project earned-value metrics in `earned_value_card` (`crates/solenoid-core/src/nodes/sched.rs`: `metrics_for`, `planned_fraction`). Kernels operate on unit-free magnitudes while the node attaches the Cost column's currency to monetary columns (never to dimensionless indices). Inputs are a schedule Cube and optional baseline Cube joined by task name for budget and planned span; a missing schedule outputs blank, and a schedule lacking a `Task` column fails with `#VALUE!`.

- **Per-task base values:** `BAC` (budget at completion) equals the `Cost` column; `BCWS` (planned value, `PV`) equals `BAC × planned_fraction`; `BCWP` (earned value, `EV`) equals `BAC × percent complete / 100`; and `ACWP` (actual cost, `AC`) equals the `Actual cost` column if present, else `BCWP`.
- **Planned fraction (`planned_fraction`):** `planned_fraction` measures the working-day share of the baseline span elapsed through the status date using the schedule calendar's inclusive `count_between` (`crates/solenoid-schedule/src/calendar.rs`, respecting weekends and holidays): `0` without a baseline or before baseline start, `1` on or after baseline finish, and `count(start, status) / count(start, finish)` otherwise (so the start day yields `1 / total`).
- **Derived metrics and totals:**
  - `SV = BCWP − BCWS` and `CV = BCWP − ACWP`.
  - `SPI = BCWP / BCWS` and `CPI = BCWP / ACWP`.
  - `EAC = BAC / CPI` (or `BAC` when `CPI` is unknown or non-positive, assuming remaining work runs to budget).
  - `VAC = BAC − EAC` and `TCPI = (BAC − BCWP) / (BAC − ACWP)`.
  - Ratios with a zero denominator return `null` (displaying blank). Project-level totals compute each ratio from summed components rather than averaging task ratios.
- **Tests:** `earnedValueOps.test.ts` covers working-day planned fractions, metrics, component-based totals, and cost overruns; `earnedValue.test.ts` covers Summary/totals, baseline joins, currency propagation, holidays, and blank/`#VALUE!` inputs.

### K-Means, PCA and Logistic Regression

These statistical kernels live in `planners.rs` and `nodes/frames.rs`, operating on `rows × features` numeric matrices extracted from numeric Frame columns after dropping rows containing any blank.

- **`kmeans(points, k)`:** `kmeans` runs Lloyd's algorithm with k-means++ seeding over 10 restarts of up to 300 iterations each, keeping the lowest-inertia partition (sum of squared distances to cluster centers).
  - Randomness uses deterministic `mulberry32` (default seed `0x5eed`) so recalculations are reproducible ([[C23]] calcModes); empty clusters re-seed at a random point.
  - Cluster labels are 1-based and renumbered in first-appearance order so identical partitions always produce identical labels.
  - Zero-row Frames output blank; non-numeric, infinite, `< 1`, or oversized `k` fail with `#VALUE!` on both outputs naming the reason (`K-Means needs at least 1 cluster`, `K-Means can't make 8 clusters from 7 rows with every number filled in`).
- **`pca(points, { standardize })`:** `pca` computes principal components of the centered covariance matrix via `mat_eigh` (matching scikit-learn and R `prcomp`), or the correlation matrix when `standardize` is enabled (dividing each feature by its sample standard deviation, or `1` if zero). It outputs `scores` (`rows × components`), `loadings` (`features × components`, unit-length columns sign-oriented so the largest-magnitude entry is positive), `variance` (descending, floored at `0`), and `ratio` (variance share). Fewer than two rows returns `null`.
- **`logistic_fit(X, y)`:** `logistic_fit` fits unregularized binary logistic regression via iteratively reweighted least squares on `[1 | X]` against a `0`/`1` target (matching R `glm(binomial)` and statsmodels `Logit`) for up to 100 iterations until maximum coefficient change falls below `10⁻¹⁰`. It outputs intercept-first coefficients, Wald standard errors from the final information matrix, z-scores, two-sided normal p-values, fitted `P(y = 1)` per row in input order, and log-likelihood. Empty data, mismatched targets, `rows ≤ columns`, constant targets, or singular matrices return `null`; perfectly separable data stops at the iteration cap with `converged: false`.
- **Tests:** Snapshot tests live in `fixtures/core/nodes/KMeansNode`, `PcaNode`, and `LogisticNode`, replayed by `nodes.rs` (in `solenoid-core`) and `coreNodes.test.ts`.

### Describe and Correlation Matrix

- **`describe_column(values, type)` (`frame_fns.rs`):** `describe_column` profiles one column for the Describe node and, through `columnProfiles`, the table popup summary footer:
  - Every column computes `count` (non-null cells including errors), `blank`, `error` (error cells within `count`), and `distinct` (type-aware distinct non-error values, so `1` and `"1"` differ).
  - Number columns add `mean`, sample `std`, `min`, quartiles `q25`, `median`, `q75` (`PERCENTILE.INC`, pandas' linear method), and `max` over finite numbers.
  - Date columns add `min` and `max` formatted in the column's date format; other column types leave numeric statistics blank.
- **`describeFrame(f)`:** `describeFrame` emits one row per input column with columns `column`, `type`, `count`, `blank`, `distinct`, `mean`, `std`, `min`, `25%`, `50%`, `75%`, and `max`.
- **`correlationMatrix(f, method)`:** `correlationMatrix` computes pairwise-complete matrices over all numeric columns using `pearson`, `spearman`, `kendall`, or sample `covariance` (matching pandas `df.corr` and `df.cov`). Each pair uses rows where both columns hold finite numbers (returning blank on insufficient data or zero variance). The output consists of a `column` string column followed by one numeric column per variable, normalized via `makeHeaders` (so a variable named `column` renames to `column2`).
- **Tests:** Describe snapshots live in `fixtures/core/nodes/DescribeNode` (replayed by `nodes.rs` and `coreNodes.test.ts`), and `describeProfile.test.ts` verifies that Describe dashboard tiles come from the node's own compute pass ([[table-popup]]).
