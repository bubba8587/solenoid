---
aliases: ["Frame and Cube model"]
tags: [spec, computation]
---
<!-- [[C58]] -->
<!-- [[C130]] rustCore, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C59]] byteStringOrder, [[C10]] socketLattice, [[C25]] firstClassUnits, [[B17]] typedValueModel, [[C23]] calcModes -->

# Spec: Frame and Cube model

Serves [[C130]] rustCore, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C59]] byteStringOrder, [[C10]] socketLattice, [[C25]] firstClassUnits, [[B17]] typedValueModel, and [[C23]] calcModes. This companion to [[frame-verbs]] defines the Frame and Cube data models, CSV and Parquet ingestion, type inference, lazy FrameRefs, and the frame store.

A Frame is Solenoid's version of an Excel table—a table with headers consisting of named, typed columns of cells. A Cube is the Frame's nested sibling whose cells can hold lists and whole Frames. Relational verb contracts live in [[frame-verbs]], and higher-level analytical verbs live in [[frame-analysis-verbs]].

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
- **Loose lookup (`get_column`, `crates/solenoid-core/src/frame.rs`):** `get_column` (used by `refs::column` and the core's frame functions) trims the name, tries an exact case-sensitive match first, and otherwise accepts a bare integer string as a 1-based column index. A blank name, missing name, or out-of-range index returns `null`.
- **Get Column node lookup:** The Get Column node matches column names only and never interprets an integer string as a column position, preventing ambiguity when a column is named `"2"`. A blank column name on Get Column returns blank, while an unmatched name returns `#REF!` listing the available columns (`no_such_column` in `nodes/verbs.rs`), matching the relational verbs rather than feeding a blank into downstream aggregates like SUM.
- **Adding columns (`addColumn(f, name, values, type = "number")`):** `addColumn` appends a new column or replaces an existing column with the same name in place. A trailing `Name (unit)` suffix is stripped first and applied as the unit on number columns. Appended names are deduplicated via `makeHeaders`, and replacing an existing column drops its `raw` array. The Add Column node pads any input list shorter than the Frame's row count with blanks.
- **Tests:** `frame.test.ts` covers `makeHeaders` and `addColumn`; Add Column padding a short list is frozen in `fixtures/core/nodes/`.

### Building a Frame

| Builder | Input | Rule |
|---|---|---|
| `buildFrame(matrix, names?)` | Numeric row-major matrix | Every column is typed as number; missing cells (including ragged rows) become `null`; `Name (unit)` headers lock column units; column count comes solely from the matrix. |
| Build Frame node (core body) | Matrix of any cell values | Each column is typed by `typed_column`: an adopted matrix socket's element family applies to every column, while an unadopted socket infers each column independently. A numeric matrix produces the exact same Frame as `buildFrame`. |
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
  - **Identifiers stay text (`identifiers` in `csv.rs`):** on both paths, one text cell a number would change makes its column text: a leading zero (`02134`), a whole number over 15 digits that doesn't read back the same (`1234567890123456789`), or a code such as `1E5` when no cell writes an exponent as numbers do (`1.5E+05`). Numbers that arrive as numbers are untouched.
  - **Decimal commas:** a file's numbers are read in the US form like all typed text ([[C58]] tableInputRawText), a semicolon file's too: `1,5` is text and `1,234` is 1234. Nothing guesses a country from the delimiter ([[B28]] wysiwygValues). For such a file, pick Text for the column, then Cast to Number with its separators.
  - A type picked in the Table popup reads the column as numbers again. In a folder read as one table, a column that is identifiers in one file is in all of them (`readFilesAsOne`).
  - The `raw` array stores each cell's trimmed text (and an error's code for error cells).
  - Inference executes on the Rust core (`nodes::infer_cells` via `engine_infer_bin`): cells transfer in columnar binary form, the core returns column types plus parsed numbers, logicals, and dates, and text remains on the TypeScript side because text cells and `raw` arrays already hold the trimmed strings. List or object cells cross as their string representation, so a single-element numeric list parses as that number.
- **`typed_column(name, cells, length, known)` (`frame_fns.rs`):**
  - This path serves Build Frame (from a matrix or lists) and flat Cube-to-Frame conversion.
  - When `known` is supplied from a socket, it always wins; this is the only way Build Frame recovers a `date` column.
  - Without `known`, inference inspects runtime types without parsing text: all numbers (including unit cells) infer as `number`, all booleans infer as `logical`, and any other mix infers as `string` (so `"1"` stays text).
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
  - Explicit text-to-date parsing (Get Column read as Date, Cast to Date, Frame Input Date columns) uses `read_date_text`. A date needs a four-digit year under every setting (`1/2/26` yields `NaN`; [[C44]] dateSerials). In Auto mode `1/2/2026` yields `#AMBIGUOUS!` and `3/15/2026` parses as a date. When a card sets `dateOrder` (`MDY`, `DMY`, or `YMD`; Frame Input's setting applies to all its Date columns), numeric dates use that order (`1/2/2026` under MDY is 2 January 2026), while values violating the order (`13/2/2026` under MDY) yield `NaN`. Two-digit years are read only by DATEVALUE and by a file import told to ([[live-connections#Dates and column types of a file]]). Each relevant card exposes this selector via `DateOrderToggle`.
  - A single cell that is not an unambiguous ISO date keeps an inferred column as `string`: declining to guess is always safe, whereas guessing the wrong date silently corrupts data ([[C44]] dateSerials).
- **Tests:**
  - `frame.test.ts` covers `inferColumn` types, blanks, and `raw`, logical columns, per-cell errors, and Get Column logical reads.
  - `frameImport.test.ts` covers ISO-only date inference and fallback to text on one non-ISO cell.
  - `coreInferColumn.test.ts` snapshots core column inference (single and batched) in `fixtures/core/infer-column` (re-record with `FREEZE_CORE=infer-column`).
  - `valueKinds.test.ts` covers `coerceLogical` and `#TYPE!` propagation from `NaN`.
  - `cube.test.ts` verifies that a Frame → Cube → Frame round trip preserves units.

### Reading CSV text

All CSV parsing runs in one place—the Rust core's `csv.rs` ([[C130]] rustCore), built on BurntSushi's `csv` crate (`rust-csv`). Solenoid layers newline normalization, blank-line handling, and column typing on top. Except for Parquet files (below), every text-table entry point uses this parser: Web Source, Local File CSV and plan files, data feed presets, Frame Input CSV text, Table Input and list literal text, and the Table popup's CSV view.

- **Row parsing (`parseCsvRows(text, opts)`):**
  - Newlines `\r\n` and `\r` normalize to `\n` first (including inside quoted fields), and any leading BOM is stripped.
  - The `csv` crate parses RFC 4180 fields: a field starting with `"` is quoted with `""` unescaped to `"`, while a `"` after the first character is literal data. Rows may be ragged.
  - Malformed quotes follow the `csv` crate's behavior: characters after a closing quote up to the next delimiter or newline append to the field (`"a" ,b` parses as `a ` and `b`; `"a"b"c"` parses as `ab"c"`), and an unclosed quote consumes the rest of the input with `""` unescaped to `"`.
- **Broken quotes (`broken_quote`):** `csvToFrame` throws `BrokenCsv`, naming the line, where a quote never closes, or closes on a later line with text straight after it, since the rows it took in can't be told apart. Local File answers it as an error value and a folder names the file among those that didn't read; Web Source shows it as its status. A file picker's preview, a file's start, isn't checked (`partial`).
- **Encodings (`decodeText` in `textDecode.ts`):** Local File and plan files decode by byte-order mark, then as unmarked UTF-16 when every other byte is mostly zero, then as UTF-8, then as Windows-1252 when more bytes fail UTF-8 than read as accented text. A web response also honors the charset its Content-Type names. Other legacy encodings (Shift-JIS, Windows-1251) aren't told from Windows-1252.
- **Delimiter (`csvDelimiter.ts`):** a comma, unless the person picks Tab, Semicolon, Space or Pipe under Local File's or Web Source's Options (`delimiter`). It is never guessed (author 2026-12-30: "dont guess at delimiter"; [[B28]] wysiwygValues).
  - Picking a delimiter changes only where cells split. Numbers stay in the US form, so with Space the line `1,234 99.00 9,99` is three cells, and `9,99` is no number.
  - With Space, a run of spaces is one delimiter and spaces at a line's ends are none, as text laid out in columns needs (`padded`). A quoted cell keeps its spaces.
  - A header that still holds a tab, a semicolon or a pipe after a split on commas puts a note on the card naming the setting (`delimiterHint`); the read stands.
  - A folder read as one table uses one delimiter for all its files. The file picker's preview reads commas.
- **Blank lines (`keepBlankLines`):** When `keepBlankLines` is set (literal sources where typed blank rows are meaningful data), each empty line becomes a row containing one empty field, while a trailing newline terminates the final row without adding an extra row. When unset, rows whose fields are all whitespace are dropped.
- **Typed Frames (`csvToFrame`):**
  - `csvToFrame` parses rows by its `delimiter` with blank lines skipped.
  - The trimmed first row names columns via `makeHeaders`, and each column is typed with `inferColumn`'s text rules.
  - The Frame returns across the columnar binary boundary (`engine_csv_frame` in `binary.rs`), appending each non-text column's trimmed source text as `raw` while text columns reuse their cells as `raw`. Row arrays cross the same binary path (`engine_csv_rows`) so large files cross once and return as typed buffers.
- **Writing CSV (`unparseCsv`):** The Sink's CSV writer outputs the header row followed by each data row padded or truncated to the header width (or unmodified without a header), terminates every line including the last with `\r\n`, quotes fields containing `,`, `"`, `\r`, or `\n` (doubling internal `"`), encodes a single-empty-field row as `""` so it round-trips as a row, and still emits the header line when there are zero data rows.
- **Editor helpers:** `joinCsvRows` serializes rows for literal editors and `csvFieldSpans` locates field spans in place for the CSV editor; neither parses CSV into typed values. Blank single-column rows (including trailing or lone blank rows) round-trip cleanly through `joinCsvRows`, and `csvFieldSpans` matches the parser's field boundaries.
- **Compatibility:** Well-formed CSV (including all repository fixture CSV files) parses identically to Papa Parse 5.7.
- **Tests:**
  - `coreCsv.test.ts` snapshots `parseCsvRows`, typed Frames, Frame Input CSV sources, and Sink writes over a seeded generator and repository CSV files in `fixtures/core/csv-rows`, `csv-frames`, `csv-sources`, and `csv-unparse` (re-record with `FREEZE_CORE=csv-rows,csv-frames,csv-sources,csv-unparse`), with a subset also run in WebAssembly.
  - `csv.rs` (in `solenoid-core`) replays every frozen case natively.
  - `csv-frames` holds each file's picked delimiter and the line of a broken quote. `csvImport.test.ts` covers what an import keeps.
  - `csv.test.ts` covers `parseCsvRows`, `csvFieldSpans`, and `joinCsvRows`.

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

A Cube never enters a Frame socket ([[C10]] socketLattice). A verb node that accepts a Cube declares a cube-adoptive input via `noWidenInputs` (including Window, GROUPBY, and Chart) and either executes its dedicated Cube branch (see Eager verbs outside the seam) or converts the Cube via `flat_cube_frame(cube, only)`. A bare list or matrix wired to a cube-adoptive input still widens to a Frame just as it does on a Frame socket.

- **`flat_cube_frame(cube, only)` (`nodes/verbs.rs`):**
  - Each selected column is typed using the Cube column's carried type and retains its display format.
  - A column of `UnitCell` objects extracts their shared unit (`flat_column`, matching `inferColumn`) and tags the resulting Frame column; cells with conflicting units convert to bare base-SI numbers with no unit.
  - The `only` parameter chooses which columns to extract: a list of named columns (failing with `#REF!` on any missing name), or with none named the scalar columns (every column that contains no nested cells).
  - Any list, Frame, or Cube cell inside a named column fails with `#SHAPE!` (`Column "<name>" holds nested cells; this reads flat rows`).
  - GROUPBY extracts only its key and value columns (or its scalar columns when unconfigured); PIVOTBY, SUMIFS, and Chart read the scalar columns, so list columns are simply omitted from their fields.
- **`frameToCube`:** `frameToCube` converts in the opposite direction, producing a depth-1 Cube that preserves column element types and formats while tagging unit-locked cells.
- **Tests:** `cubeAdoptiveVerbs.test.ts` tests cube-adoptive inputs, GROUPBY column selection and its `#SHAPE!`, and list/matrix widening.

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
  - Unpicked scalar columns keep their values as received and take `inferColumn`'s type as a display hint; unpicked list or Frame columns carry no column type. A list or 2-D cell there that mixes numbers, text or logicals is `#TYPE!`, since a list holds one kind ([[value-semantics#The kinds]]) and which one was meant is never guessed: declaring the column's type settles it, as does writing every item as one kind (`["5", "7", "seven"]`).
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
| One column | `refs::column` | Single column resolved by `get_column` rules (used by Get Column, SUMIFS, Pivot, and Slicer). |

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
