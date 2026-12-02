---
aliases: ["Formula language and evaluator"]
tags: [spec, computation]
---
<!-- [[C100]], [[C54]] -->
<!-- [[B16]] oneFormulaSurface, [[C15]] matricesInFormulas, [[C17]] shareImpl, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C50]] lambdaBindsByName, [[C51]] formulaNaming, [[C80]] blankArgIsExcelBlank, [[C44]] dateSerials, [[C48]] appendLadder, [[B11]] maximalMerge, [[C26]] opArgDistinct, [[C139]] mathlibLaws -->

# Spec: Formula language and evaluator

Serves [[B16]] oneFormulaSurface and its subtree: [[C15]] matricesInFormulas, [[C17]] shareImpl, [[C24]] arraySemantics, [[C45]] excelComparisons, [[C50]] lambdaBindsByName, [[C51]] formulaNaming, and [[C80]] blankArgIsExcelBlank. The shared kernels and parity measurement also serve [[C44]] dateSerials, [[C48]] appendLadder, [[B11]] maximalMerge, and [[C26]] opArgDistinct.

- **One shared function set ([[B16]] oneFormulaSurface):** Formulas and nodes expose one unified set of functions; any new function ships on both surfaces in the same change. Non-function nodes that formulas cannot express (Frame verbs, figures, and inputs) stay outside this set, and any simplified surface filters this single set rather than defining a second one.
- **Scope:** The formula language is the Excel-style expression language entered in Expression nodes, LAMBDA nodes, and computed columns. Each formula parses once into an AST and evaluates on every recompute against its variables. Every callable function is implemented in Rust ([[rust-core]]) and typically shares its kernel with the matching node. This spec defines the grammar, name and call resolution, argument preparation and broadcasting, per-function notes, shared graph-free kernels, and node-formula parity checks.
- **Related specs:** Intentional differences from Excel and Formula.js live in [[excel-divergences]]. Mechanics below reference the Rust core (`eval.rs` unless noted) and its call table, since TypeScript duplicates are removed ([[D99]] rustIsSpec). Computed-column name resolution lives in [[computed-columns]], symbolic rearrangement for the Equation node lives in [[equation-solver]], and parallel dimensional analysis lives in [[unit-flow]].

```mermaid
flowchart LR
    text["formula text, from an Expression,<br>a LAMBDA card or a computed column"] -->|"parsed once<br>(excel_formula.rs)"| tree["a syntax tree"]
    tree -->|"evaluated each recompute<br>against the variables (eval.rs)"| calls["each call:<br>the dispatch ladder"]
    calls --> bodies["the functions<br>(excel_functions.rs, fns_*.rs),<br>sharing kernels with the nodes"]
    bodies --> ans["the answer: a V"]
```

## Files

| File | Owns |
|---|---|
| `crates/solenoid-core/src/excel_formula.rs` | Tokenizer, parser, and AST (`engine_formula_parse` exposes the AST to TypeScript). |
| `crates/solenoid-core/src/eval.rs` | Evaluator: argument routing and preparation, broadcasting (`map_cells`), operator table, error handlers, LAMBDA special form and hosts, and computed-column row context. |
| `crates/solenoid-core/src/excel_functions.rs`, `fns_*.rs`, `fns_packs.rs` | All function bodies; `route` resolves each function name to its arm or module. |
| `crates/solenoid-core/data/call_traits.json` | Per-function contracts (see *The registry*). |
| `src/graph/excelFormula.ts` | AST types, `parseFormula` (core AST wrapper), `compileEvaluator` and `compilePositional` over the core (`evaluateOnCore`), static analyses (`extractVariables` and siblings), LaTeX rendering, and step trace. |
| `src/graph/excelFunctions.ts` | Editor metadata: function arities (`FUNCTION_ARITY`), blocklist (`LEGACY_ALIASES` and `POSITION_NAMES`), wrong-surface tables (`FRAME_SURFACE_NAMES`, `NODE_SURFACE_NAMES`), and core name queries (`formulaFunctionNames`, `isFunctionName`). |
| `src/graph/closeParens.ts` | `closeParens`, which appends missing closing parentheses on commit ([[#Syntax hints]]), isolated so callers outside the engine (such as the Obsidian plugin column header) avoid pulling in the engine. |
| `src/graph/formulaSignatures.ts` | Display-only argument signature hints per function name. |
| `src/graph/formulaExtensions.ts` | Pack formula declarations and the active advertised (autocomplete) name set. |
| `src/graph/formulaSyntax.ts` | Editor highlighting, caret word lookup, autocomplete suggestions, and enclosing-call detection. |
| `src/graph/formulaLayout.ts` | Parenthesis-driven formatting (`indentFormula`) and live newline indentation (`indentAt`). |
| `src/graph/lambdaValue.ts` | `LambdaValue` type shape and `isLambdaValue` guard. |
| `src/graph/nodeExcel.ts` | `NODE_EXCEL` (catalog node types mapped to Excel equivalents with `parity` and notes) and `EXCEL_GAP` (unmapped Excel functions flagged out of scope or superseded), read by the Function Reference and catalog rather than the evaluator. |
| `src/graph/nodes/expression.ts` | The Expression node. |
| `src/graph/nodes/lambda.ts` | The LAMBDA node, which emits a `LambdaValue`. |
| `src/graph/nodes/tableLambda.ts` | The MAP, BYROW, BYCOL, REDUCE, SCAN, and MAKEARRAY nodes (their evaluation bodies and wired-LAMBDA binding live in the core). |
| `src/graph/cxValue.ts` | Tagged complex value representation, text formats, and arithmetic helpers. |
| `src/graph/excelToCatalog.ts` | `EXCEL_TO_CATALOG` and `CATALOG_TO_EXCEL`, derived from `NODE_EXCEL` (never hand-edited). |
| `src/graph/formulaNodeParity.ts` | Node-and-formula parity measurement (see *Parity measurement*). |
| `src/graph/nodes/*Ops.ts` | Metadata still read by UI components and node shells; computational kernels themselves live in the Rust core (see *Shared kernels*). |
| `src/graph/packs/*Formulas.ts` | Pack `formulas` declarations: name, arity, and argument hint per pack function. |

Every module imported by the formula path—including every pack's `*Formulas.ts`—must remain graph-free ([[engineering#The formula path is graph-free]]). Because the headless evaluator (`run-graph`, Expression host) loads `excelFormula.ts`, `excelFunctions.ts`, and shared op modules directly, none of them may value-import the graph model (`graphModel`, `graphEditor`, `dataflowEngine`) or the socket lattice (`sockets.ts`); `import type` is permitted since it produces no runtime import.

Tests: `formulaPathIsGraphFree.test.ts` verifies that the relative import graph from `excelFormula.ts`, `excelFunctions.ts`, and every pack's `*Formulas.ts` contains no value imports of the graph model or `sockets.ts`.

## Lexical grammar

The tokenizer (`tokenize(src)` in `excel_formula.rs`) scans formula text left to right. Any character that cannot start or continue a valid token makes `tokenize(src)` return `None`, causing a syntax error (`#SYNTAX!` on Expression and LAMBDA nodes). Spaces, tabs, newlines, and carriage returns separate tokens and are otherwise ignored.

| Token | Form | Notes |
|---|---|---|
| number | A digit, or `.` followed by a digit; followed by digits/dots and optional `e`/`E` with optional sign and digits | Must form one valid number (at most one decimal point, digits required after an exponent), or parsing fails (`1.2.3` and `2e` are syntax errors). Thousands separators, hex literals, and leading signs are excluded (signs parse as unary operators). |
| string | `"` up to the next `"` | Supports no escape sequences: `"a""b"` tokenizes as two adjacent strings (a syntax error). Unterminated strings fail to parse, and single quotes are not string delimiters. |
| name | Starts with `A`–`Z`, `a`–`z`, `_`, or `λ`; continues with those or digits; consumes `.` only when another identifier character follows | Dotted functions like `NORM.S.DIST` and `STDEV.S` tokenize as one name while trailing dots stay separate. Only ASCII letters and `λ` are allowed (`é` is unrecognized); `λ` permits typing wired LAMBDA socket names like `λ1`. |
| operator | `<>`, `<=`, `>=` (matched first), then any of `+ - * / ^ % & = < > @` | |
| paren | `(` or `)` | |
| comma | `,` | Sole argument separator. |
| column reference | `[` text `]` | Whole-column reference; text is trimmed up to the first `]`, cannot contain `]`, and cannot be empty. |
| row reference | `[@` text `]` or `[@[` text `]]` | Current-row reference; the inner bracket form allows characters not permitted in bare names. |

Any other character (`{`, `}`, `;`, `#`, `'`, `!`, `:`, `$`) is unrecognized and causes a syntax error. Error literals, array literals, and spreadsheet cell references do not exist; `A1` is an ordinary variable name.

`TRUE` and `FALSE` tokenize as names; the parser converts a bare `TRUE` or `FALSE` (any case, not followed by `(`) into a boolean literal.

Tests: `excelFormula.test.ts` verifies that malformed numbers (`1.2.3`, `2e`) fail to parse while `2e3 + .5` evaluates to 2000.5, and `excelFunctions.test.ts` verifies that dotted names (`NORM.S.DIST`, `STDEV.S`) tokenize and resolve as single names.

## Syntax

A recursive-descent parser parses the token stream as one expression consuming every token; trailing tokens, empty formulas, and whitespace-only formulas are syntax errors.

Operator precedence runs from loosest to tightest, with every binary level left-associative (including `^`, so `2^3^2` equals 64, matching Excel):

| Level | Operators | Form |
|---|---|---|
| 1 comparison | `=` `<>` `<` `>` `<=` `>=` | binary; chains left to right so `1<2<3` parses as `(1<2)<3` |
| 2 concatenation | `&` | binary |
| 3 additive | `+` `-` | binary |
| 4 multiplicative | `*` `/` | binary |
| 5 exponent | `^` | binary |
| 6 percent | `%` | postfix, repeatable (`50%%` equals 0.005) |
| 7 unary | `-` `+` | prefix, repeatable |
| 8 primary | literals, names, calls, references, `( expr )`, postfix application | |

Unary operators bind tighter than `^` (`-2^2` is `(-2)^2` = 4 and `-x^2` is `(-x)^2`, matching Excel), while `%` binds looser than unary (`-50%` is `(-50)%`).

Primary expressions produce these AST nodes:

| Source | AST node |
|---|---|
| number token | `{ t: "num", v }` (raw text, parsed with `Number`) |
| string token | `{ t: "str", v }` |
| bare `TRUE` / `FALSE` | `{ t: "bool", v }` |
| bare name | `{ t: "name", name }` |
| name `(` args `)` | `{ t: "call", name, args }` |
| `@` name or `@` `[Name]` | `{ t: "atcol", name }` (current-row reference) |
| `[@Name]` or `[@[Name]]` | `{ t: "atcol", name }` |
| `[Name]` | `{ t: "wholecol", name }` (whole-column reference) |
| `(` expr `)` | Inner expression |
| primary `(` args `)` | `{ t: "apply", fn, args }`, repeatable (`LAMBDA(x, x+1)(5)`, `f(2)(3)`) |

A bare name followed immediately by `(` always parses as a `call` rather than an `apply`; postfix application applies to any other complete primary, including the result of a call. `@` must be followed by a name or `[Name]` or parsing fails.

Argument lists contain zero or more comma-separated slots inside `(` and `)`. `F()` has zero arguments. Any empty slot—where a comma or closing parenthesis appears where an expression is expected—parses as `{ t: "blank" }`: `IF(x,,y)` has three arguments (the middle blank), `F(a,)` has two, and `F(,)` has two blanks.

`parseFormula` returns the core's AST (or `null` on a syntax error) for editor static analyses.

Tests: `excelFormula.test.ts` verifies precedence (`a + b * c`, `2 ^ 3 ^ 2` = 64, `50%`), `null` on empty or unparseable formulas, and empty slots (`IF(x,,y)`, `F(a,)`); `formulaLambda.test.ts` verifies postfix application on lambdas and call results.

### Syntax hints

`syntax_hint` (`nodes/matrix.rs`) diagnoses failed parses and returns `null` if no specific issue matches. String literals are blanked first so quoted text never triggers false hints. Checks execute in order and return the first match:

1. **Braces anywhere:** The hint explains that array literals are unsupported and suggests wiring a List or Table instead.
2. **Leading `=`:** The hint instructs removing the leading `=`.
3. **Semicolon `;`:** The hint instructs using commas as argument separators.
4. **Unbalanced brackets:** The hint flags unbalanced `[` and `]`.
5. **Unmatched parentheses:** The hint flags more `(` than `)` (reporting the missing count), more `)` than `(`, or balanced counts with a `)` preceding its opening `(` (`)a(`), ignoring parentheses inside `[column]` or `[@[column]]` references.
6. **Trailing operator or comma:** The hint indicates that the formula ends mid-expression.

Missing closing parentheses rarely reach check 5 after interactive edits because every formula input commits through `closeParens`:

- `closeParens` appends missing `)` characters at the end when there are more `(` than `)` outside string literals and `[column]` references (scanned identically to the tokenizer via `referenceEnd`).
- An unterminated string or bracket reference is left untouched so the parser reports the real error rather than inserting `)` inside it, and excess `)` characters are left for `syntax_hint`.
- Both the formula popup (`commit`) and the Fx column header (`ColumnExprField`, shared by Frame Input and Cube popups, on blur) invoke `closeParens` only on commit so text never shifts under the cursor while typing.

Tests:

- `formulaSignatures.test.ts` verifies each diagnostic hint (braces, leading `=`, `;`, unclosed `[`, missing `)` count) and confirms that valid formulas and braces inside strings produce no hint.
- `excelFormula.test.ts` verifies that `closeParens` closes missing parentheses outside strings and `[column]` references, leaves unterminated strings/references and over-closed formulas untouched, and triggers the hint for `)a(`.

## Names

A bare identifier (`{ t: "name" }`) resolves in two steps:

1. **Constant:** `pi`, `tau` (2π), `e`, and `phi` (the golden ratio) match case-insensitively against `FORMULA_CONSTANTS`. Constants always take precedence, including inside LAMBDA bodies ([[C50]] lambdaBindsByName), so a formula cannot define a variable named `e`, `E`, `pi`, or `PI`, and a LAMBDA cannot declare a parameter with a constant's name (see *Syntax and evaluation* under LAMBDA).
2. **Environment:** Any other bare name looks up `env[name]` case-sensitively. In the Expression node, every non-constant bare name becomes a variable with its own socket so it is always bound (see *The Expression node*); an unbound name evaluates to `undefined`.

Function names in call position are case-insensitive and resolve through the registry (see *Calls*). Variables and functions occupy separate namespaces (`SUM` bare is a variable named `SUM`, whereas `SUM(…)` calls the function), with one crossover: a call whose raw name is bound in the environment to a `LambdaValue` invokes that lambda.

Row and column references (`@name`, `@[Name]`, `[@Name]`, and `[Name]`) read a computed column's row context. Outside a computed column they return `#REF!` ("@ reads the current row, so it only works inside a computed column", or the corresponding whole-column message for `[Name]`). `extractVariables` skips them so they never create input sockets.

Tests:

- `excelFormula.test.ts` verifies that constants evaluate without inputs, match case-insensitively, and coexist with variables.
- `formulaLambda.test.ts` verifies that constants retain their meaning inside LAMBDA bodies, constant parameter names are rejected on formulas and nodes, and positional bindings never shadow constants.

## Calls

### The registry

Every callable name resolves in one place: `route` (`excel_functions.rs`) maps the name to its match arm in `call_function` or its implementing module, returning `#NAME?` ("Unknown function") if nothing matches. The editor loads function name sets directly from the core (`engine_function_names`): `formulaFunctionNames()` returns all callable names, `isFunctionName` tests every name that resolves (including blocked names), and `packFunctionNames()` returns pack functions.

`data/call_traits.json` defines every function's contract, keyed by uppercase name ([[engineering#One declaration per fact]]):

| Field | Meaning |
|---|---|
| `kind` | Routing mode: `range` (receives whole lists), `broadcast` (maps cell by cell), `whole` (whole-list native receiving unmodified arguments), or `handler` (error handlers). |
| `prep` | Range preparation policy ([[#Range functions]]): `default` (drops blanks), `zero` (replaces blanks with 0), `paired` (drops any index blank in any list), `raw` (passes lists untouched), or `positional` (passes lists untouched and rejects matrices). |
| `inspectsNull` | Allows the function to inspect blank arguments instead of returning blank automatically. |
| `nullableOk` | Marks a whole-list native that handles blank scalar arguments itself. |
| `scalar` | Marks range-function argument positions where list or table inputs lift element-by-element (`LARGE`'s k, `PERCENTILE`'s p). |
| `matrixArgs` | Allows 2-D matrices to reach the function body whole. |
| `checksCx` | Rejects complex arguments with `#TYPE!` before calling the body; disabled for IM* functions, value-passers, and whole-list natives. |
| `free` | Marks vector direction as orientation-free (otherwise axis-aware): one-column and one-row tables unwrap to items and list outputs preserve incoming column orientation. |
| `roles`, `blanks` | Declares per-argument input roles and empty-slot readings ([[C80]] blankArgIsExcelBlank). |
| `known`, `resolves`, `refusal` | Marks whether the name is curated in Solenoid, resolves to a body, and carries a blocked-name refusal message. |

Function arities live in TypeScript (`FUNCTION_ARITY` in `excelFunctions.ts`) for signature hints and tests, while each Rust body validates missing or extra arguments directly.

- **Shared generation limits ([[C17]] shareImpl):** Nodes and formulas share kernels and caps ("one function, one limit"). Generators reachable from formulas (`SEQUENCE`, `RANDARRAY`, `MAKEARRAY`, and list generators) enforce `MAX_GENERATED` (1,000,000 elements) and return `#OVERFLOW!` above it, and 2-D builders (`EXPAND`, `MUNIT`, `DIAGONAL`, `OUTER`) enforce the same cell-count cap inside `fns_matrix.rs` so formulas can never generate more values than their corresponding nodes.
- **Depth limits:** To prevent WebAssembly stack overflows (which trap the entire module), formulas nested deeper than 400 levels across parentheses, argument lists, unary operators, or tree depth (including a flat 400-term sum) fail to parse (`MAX_DEPTH` in `excel_formula.rs`), and calls nested deeper than 500 frames in a single evaluation (including recursive LAMBDAs) return `#OVERFLOW!` (`MAX_CALL_DEPTH` in `eval.rs`).

Tests:

- `coreLimits.test.ts` verifies that formulas exceeding `MAX_DEPTH` return `#SYNTAX!` while long flat expressions succeed, infinite LAMBDA recursion returns `#OVERFLOW!` while bounded recursion succeeds, and `MAKEARRAY` with non-numeric sides builds nothing ([[rust-core#Where it runs]]).
- `generatorCaps.test.ts` verifies that `MAKEARRAY` shares the million-element cap and truncates sizes, and that fractional counts cap after rounding on both nodes and formulas.
- `formulaLambda.test.ts` verifies that `MAKEARRAY` caps rows and columns individually so zero columns cannot mask a billion rows.
- `excelFunctions.test.ts` verifies that period/outcome loops stop at one million iterations rather than stalling.
- `fuzz_formulas.rs` (solenoid-core) fuzzes every callable function with hostile inputs (extreme numbers, infinities, blanks, empty slots, text, lists, tables, nested calls, and dates) to guarantee zero panics and zero stalls (`FUZZ_CASES=200000 cargo test --release --test fuzz_formulas` runs larger sweeps; `FUZZ_SEED=n` changes the seed).

### Blocked and wrong-surface names

Four tables define names that formulas refuse before evaluating any arguments, ensuring a blocked call over a list returns one error rather than a list of errors ([[#Blocked and wrong-surface names]]).

**MUST:** Retired Excel names ([[B16]] oneFormulaSurface) must return `#NAME?` naming their replacement before argument evaluation or routing, receive no range routing, autocomplete, or function highlighting, and derive automatically from `LEGACY_ALIASES` rather than manual pruning. Checking the blocklist first ensures users always see the replacement redirect rather than an unrelated argument error.

| Table | Error | Examples |
|---|---|---|
| `LEGACY_ALIASES` (blocklist, [[B16]] oneFormulaSurface) | `#NAME?` "Use {replacement}" | `VLOOKUP`, `HLOOKUP`, `LOOKUP` → `XLOOKUP`; `MATCH` → `XMATCH`; D* database functions → their aggregates; pre-2010 statistics spellings (`NORMDIST`, `STDEVP`, `TDIST`); undotted variants (`STDEVS`, `PERCENTILEINC`); `CEILING.PRECISE`, `FLOOR.PRECISE`, `ISO.CEILING`; `SUBTOTAL`, `AGGREGATE` → `SUM`; `SUMIF` → `SUMIFS`; A-suffix forms (`AVERAGEA`, `MINA`, `MAXA`, `STDEVA`, `STDEVPA`, `VARA`, `VARPA`) → plain forms. |
| `FRAME_SURFACE_NAMES` ([[C15]] matricesInFormulas; Frames do not flow through formulas so large tables stay out of eager formula loading) | `#TYPE!` "Frames don't flow through formulas, use the {node} node, or a Computed Column for row math" | `BUILDFRAME`, `JOIN`, `FRAMEFILTER`, `PIVOTBY`, `UNPIVOT`, `KMEANS`, `SETCELL`. |
| `NODE_SURFACE_NAMES` | `#NAME?` "Use the {node} node" | `TEXTFILTER` → List Filter. |
| `POSITION_NAMES` (cell-position functions, [[B16]] oneFormulaSurface) | `#NAME?` with custom message | `COLUMN` states that columns are referenced by name. `ROW()` is excluded here because it returns a computed column's row number ([[computed-columns]]). |

Dotted children of retired stems are blocked as well (`TDIST.RT`, `CHIDIST.RT`, `BINOMDIST.RANGE`, `ISO.CEILING.MATH`, and siblings): `TDIST` redirects to `T.DIST.RT` (Excel split tails into `.RT` and `.2T`), and `TINV` redirects to `T.INV.2T`. `ELIMINATED_FUNCTIONS` derives directly from the union of `LEGACY_ALIASES` and `POSITION_NAMES` keys. Each blocked name's message is stored in `refusal` so nodes calling by name receive the same redirect, and blocked names are stripped from all advertised lists.

**Rationale per blocked family ([[B16]] oneFormulaSurface):** A name is blocked only once its replacement is live so redirects never point to missing functions. `INDEX` remains callable because it was never superseded.

- **LET:** `LET` is unlisted and returns `#NAME?` ("Unknown function LET" for `LET(x, 2, x * 3)`). Every bare identifier in a formula is already a unique wireable variable socket on the node, so `LET` would duplicate cabling and hide intermediate values off the canvas.
- **D* database functions:** `DSUM`, `DAVERAGE`, `DGET`, and siblings are superseded by composing Frame Filter with an aggregate (or `XLOOKUP` for `DGET`), avoiding Formula.js's broken implementations.
- **`CEILING.PRECISE`, `FLOOR.PRECISE`, and `ISO.CEILING`** differ from the MATH forms only by ignoring the significance sign and redirect to `CEILING.MATH` and `FLOOR.MATH`.
- **`SUBTOTAL` and `AGGREGATE`** select operations by numeric code with spreadsheet-grid hidden-row options and redirect to `SUM`.
- **`COLUMN` and `ROW`:** `COLUMN` depends on spreadsheet grid coordinates and is blocked with a message explaining that columns are accessed by name; `ROW()` works inside computed columns ([[C22]] rowFormulaRefs) and explains its context elsewhere.
- **A-suffix aggregates (`AVERAGEA`, `MINA`, `MAXA`, `STDEVA`, `STDEVPA`, `VARA`, `VARPA`):** Solenoid lists are typed (text never mixes silently with numbers) and all aggregates already count booleans as 1 and 0 uniformly ([[D108]] aggregatesCountLogicals), so each redirects to its plain form (`AVERAGE`, `MIN`, `MAX`, `STDEV.S`, `STDEV.P`, `VAR.S`, `VAR.P`).
- **`SUMIF`** is covered by single-pair `SUMIFS`, matches the plural-only node, and avoids Formula.js's string-concatenation bug on numeric text; `COUNTIF` and `AVERAGEIF` remain live because they behave accurately.
- **`FORECAST`** redirects to its current spelling `FORECAST.LINEAR`.

**Recognized wrong-surface verbs:** Frame verbs taught by the Add menu (`JOIN`, `PIVOTBY`, `GETCOLUMN`) and node-only verbs (`TEXTFILTER`, merged into List Filter) are recognized as valid names on the wrong surface rather than typos, producing `#TYPE!` or `#NAME?` naming the target node, violet editor highlighting (*Editor support*), and redirect prose in the parameter bar. `FRAME_SURFACE_NAMES` is maintained next to `LEGACY_ALIASES` and bidirectionally checked against the catalog so every typeable non-dispatching Frames/Tables leaf appears in it and no entry shadows a dispatchable name, blocked name, or nonexistent leaf (labels retaining punctuation after despacing, such as `"BYROW/BYCOL"`, cannot be typed and are excluded).

Tests:

- `formulaTier1.test.ts` verifies that every blocked name returns `#NAME?` pointing to a live replacement, core refusals match TypeScript tables, `COLUMN` explains name-based access, blocked names are never advertised or range-routed, and `FORECAST` redirects to `FORECAST.LINEAR`.
- `excelFormula.test.ts` verifies redirects for `VLOOKUP`, `HLOOKUP`, `LOOKUP`, `MATCH`, and `SUMIF` while keeping `SUMIFS`, `COUNTIF`, `AVERAGEIF`, and `INDEX` live.
- `blankArgIsExcelBlank.test.ts` verifies that blocked functions (`MATCH`, `VLOOKUP`, `HLOOKUP`) require no empty-slot entries.
- `formulaMatrix.test.ts` verifies that D* database functions are blocked.
- `frameSurfaceNames.test.ts` verifies bidirectional catalog consistency (including Data Science pack Frame verbs like K-Means, PCA, and Logistic), `#TYPE!` and `#NAME?` redirects in Expression and Equation, violet highlighting, and parameter-bar redirects.

### Excel names on nodes

**All-caps node or op names signify callable formula functions ([[B16]] oneFormulaSurface).** Any node or op label in all capitals must either dispatch in formulas or be an Excel function whose typed name redirects to that node (`GROUPBY`, `PIVOTBY`); all other names use Title Case so casing reliably signals callability. Reopen this rule if formula names stop using capitals.

*Exception:* Well-known acronyms (`BMI`, `TDEE`, `SVG`, `KPI`) and the Solenoid-only `ISNULL` op stay all-caps despite not dispatching, while the flagship `Convert` stays Title Case even though `CONVERT` dispatches. **Removed by:** nothing; acronyms keep standard spelling and `Convert` keeps its familiar name.

Nodes that mirror Excel functions wear the Excel spelling in capitals even when formulas refuse them:

- **Automated check:** Every all-caps catalog leaf label or `NODE_OPS` op label (including dotted names like `STDEV.S` and each token of an `"X / Y"` pair) must appear in `formulaFunctionNames()` or `FRAME_SURFACE_NAMES` (excluding the allowlist above; `PCA` is already a `FRAME_SURFACE_NAMES` key).
- **`GROUPBY` and `PIVOTBY`:** Both are Frame nodes refused by formulas via `FRAME_SURFACE_NAMES` ([[C15]] matricesInFormulas), with the refusal naming the node so capitals still guide users to the right tool. Frame verbs without Excel equivalents (Unpivot, Nest, Rename) stay Title Case; if the stack merge lands, Append and Bind Columns become `VSTACK` and `HSTACK`. Reopen if formulas ever accept Frames.
- **`ISBOOLEAN`** serves as the Type Check op label to match Solenoid's Boolean type name; the core evaluates `ISBOOLEAN(v)` with `ISLOGICAL`'s test so it stays genuinely callable without an allowlist entry in `nameCase.test.ts`. `ISLOGICAL` remains callable for Excel parity and stays the saved op key (`islogical`) and Inspector Excel equivalent. Reopen if the type is renamed.
- **DATE (Build)** uses a Title Case parenthetical to distinguish `DATE(year, month, day)` from Value Input's Date row in the Add menu (permitted by [[add-menu#Naming a placed node]]), while DATE remains the callable token. Reopen if that row is renamed.
- **No bare structural count labels:** No Frame or Table node may use a bare count/structural name (`ROWS`, `COLUMNS`, `ROW`, `COLUMN`) it does not execute; relational leaves use action names (`Keep Columns`, `Drop Columns`) so "Columns" is never confused with `COLUMNS()`.

`formulaFunctionNames()` returns all callable core names uppercase and sorted, excluding `ELIMINATED_FUNCTIONS`.

Tests:

- `nameCase.test.ts` verifies that every all-caps leaf or op token is callable or allowlisted and that no Title Case leaf despaces to a live Excel function except `Convert` (reading raw labels before `despace` uppercases).
- `frameSurfaceNames.test.ts` verifies that no Frames or Tables leaf uses a bare structural count name.

### Packs

Pack formula functions live in the Rust core (`fns_packs.rs`, calling the node kernels in `nodes/packs.rs`) so saved formulas continue computing even when their pack is disabled. Each pack declares its functions' names, arities, and hints (`PackFormula`); `initPackFormulas()` records ownership and throws at startup if two packs claim the same name. `advertisedFunctionNames()` hides inactive packs' functions from editor autocomplete ([[C51]] formulaNaming).

Global resolution paired with active-only advertising ensures that disabling a pack never breaks saved Expression documents with `#NAME?` ([[composite-nodes#Packs]]), while autocomplete only teaches functions from enabled packs.

Tests: `formulaExtensions.test.ts` verifies that pack functions compute while disabled, advertise only when enabled, never hide core functions on toggle, supply signature hints, match core pack functions one-to-one, reject cross-pack duplicate claims while allowing re-registration by the same pack, and clean up removed packs.

### Derived names are unique

**MUST:** Every rule that derives a formula name—such as despacing node labels per [[C51]] formulaNaming—must be total and injective (producing a unique name for every distinct target). Both properties are enforced by automated tests, and `initPackFormulas` throws at startup if two packs claim the same name.

When a despaced name collides, the conflicting declaration carries an explicit `fx` override ([[engineering#An override lives on the declaration it overrides]]): Fill's `Interpolate` op declares `fx: "FILLINTERPOLATE"` so it does not collide with `INTERPOLATE` in `stats.ts`. Uniqueness is required across op families and catalog leaves because parity measurement assumes that a dispatching op name uniquely identifies that op:

- An operation-kind op in `NODE_OPS` claims `fx ?? despace(label)`. An argument-kind op claims no formula name; its host node claims the name instead ([[C26]] opArgDistinct).
- A family whose ops appear directly as catalog leaves is checked by the leaf sweep.
- A catalog leaf may share an op's name when that leaf instantiates that exact op on the family's node.
- Figure styles (chart and sparkline `LINE` and `COLUMN`, and gauge `BAR`) share words across families because figure cards register no formula names.
- Previously, a math-function `round` op collided with two-argument `ROUND` and was removed because RoundN at 0 digits covers it.

Tests:

- `formulaTier3.test.ts` verifies that no two visible catalog leaves despace to the same formula name, that all declared `fx` overrides (Set, Set relation, and Fill ops) are mutually distinct and distinct from despaced labels, and that every operation-kind op name is unique across families and leaves.
- `formulaExtensions.test.ts` verifies that two packs cannot claim the same formula name.

### The dispatch ladder

Evaluating `{ t: "call", name, args }` uppercases `name` and takes the first matching step:

```mermaid
flowchart TD
    c["a call: NAME(args)"] --> s1{"a LAMBDA bound<br>to that name?"}
    s1 -->|yes| lam["call it (arity checked)"]
    s1 -->|no| s2{"LAMBDA itself?"}
    s2 -->|yes| sf["the special form"]
    s2 -->|no| s3{"a blocked or<br>wrong-surface name?"}
    s3 -->|yes| blk["its error"]
    s3 -->|no| s4{"known?"}
    s4 -->|no| nm["#NAME?"]
    s4 -->|yes| ev["evaluate the arguments;<br>empty slots and roles read"]
    ev --> s7{"an error handler?"}
    s7 -->|yes| eh["gets its arguments<br>as they are"]
    s7 -->|no| s8{"a top-level<br>error argument?"}
    s8 -->|yes| err["that error is the answer"]
    s8 -->|no| s9{"a matrix it doesn't<br>declare matrixArgs for?"}
    s9 -->|yes| shp["#SHAPE!, or flattened<br>for a range function"]
    s9 -->|no| s10{"a complex, and<br>checksCx on?"}
    s10 -->|yes| typ["#TYPE!"]
    s10 -->|no| route["route: whole-list native,<br>range function, or broadcast"]
```

1. **Lambda binding:** If `env[rawName]` (case-sensitive) holds a `LambdaValue`, the evaluator evaluates the arguments (passing errors as values into the body, converting Formula.js errors to `SolError`), returns `#VALUE!` ("{name} takes N arguments, not M") when declared parameter count differs, and otherwise invokes the lambda.
2. **LAMBDA:** The evaluator handles `LAMBDA` as a special form (see *LAMBDA*).
3. **Blocked or wrong-surface name:** Any name whose call-table entry declares a `refusal` (from the four blocked/wrong-surface tables) returns that error immediately before evaluating arguments.
4. **Unknown name:** If no body resolves, the call returns `#NAME?` ("Unknown function {NAME}").
5. **Evaluate arguments:** Each argument evaluates eagerly. Inside a lambda host (`MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, `GROUPBY`), bare dispatchable function names eta-expand instead (see *LAMBDA*).
6. **Empty slots and input roles:** Empty argument slots resolve to their parameter's Excel blank default, and `apply_arg_roles` applies declared input roles from the call table ([[input-roles]]): blank settings take defaults, blank picks drop, and missing required settings return `#SYNTAX!` (see *Blank and omitted arguments*).
7. **Error handlers:** `IFERROR`, `IFNA`, `ISERROR`, `ISERR`, `ISNA`, `ERROR.TYPE`, and `TYPE` receive their arguments verbatim before error propagation (see *Error-handling functions*).
8. **Error propagation:** The first top-level error argument returns immediately, normalizing Formula.js errors (`NA()` or body `#VALUE!`) via `V::as_error` so `CONCAT(NA(), "a")` returns `#N/A` rather than `"#N/Aa"`. Errors inside lists are not hoisted here; each route handles them. Branching functions (`IF`, `IFS`, `CHOOSE`, `SWITCH`) propagate errors only from their selector (`branch_selector`: `IF`'s condition, `IFS`'s conditions up to the first true condition, `CHOOSE`'s index, or `SWITCH`'s selector and cases checked before matching), both scalar and cell-by-cell when broadcasting, so untaken branches never fail the call (`IF(@qty = 0, 0, @total / @qty)` yields 0 when qty is 0, and `SWITCH(1, 2, NA(), 9)` yields 9, matching Excel). `COUNT` and `COUNTA` receive errors directly so `COUNT` skips them and `COUNTA` counts them (`COUNT(1, NA())` is 1 and `COUNTA(1, NA())` is 2, matching Excel).
9. **Matrix containment:** When any argument is a matrix and the function omits `matrixArgs`, `positional` functions return `#SHAPE!`, range functions flatten matrices row-major and continue, whole-list natives and ported Formula.js bodies (`known` false in the call table) return a single `#SHAPE!` ("{NAME} works on values and 1-D lists, not a 2-D matrix"), and internally registered element-wise functions proceed to broadcasting ([[#The dispatch ladder]]).
10. **Complex containment:** When any argument is or contains a complex value and `checksCx` is enabled, the call returns `#TYPE!` ("{NAME} doesn't compute on complex numbers, use the IM* family").
11. **Route:** The call dispatches as a whole-list native, a range function, or an element-wise broadcast (see *Argument routing*).

If a body raises an exception (`throw`), `call_caught` (`excel_formula.rs`) catches it at the call site and converts it into a `#VALUE!` value ("{NAME} can't compute with these arguments") so an enclosing `IFERROR` can handle it like any other error.

**MUST (containment):** A matrix reaches a function body whole only when the function declares `matrixArgs`, and a complex value reaches a body only when `checksCx` is off; all other cases stop at step 9 or 10. Ported Formula.js bodies therefore receive only lists and scalars permanently and must never mutate cached graph lists in place (preventing historic bugs where CHISQ.TEST mutated cables, where `UNIQUE([3,1,3,2])` or MMULT/TREND/GROWTH/LINEST/LOGEST broadcast element-wise after [[C15]] matricesInFormulas lifted the formula rank cap, or where `cx + 1` yielded `"[object Object]1"`). The three complex exemptions are functions that must handle opaque values: `inspectsNull` value-passers (such as `IF` and type checks), error handlers, and whole-list natives (such as `REVERSE` over a complex list).

Tests:

- `excelFormula.test.ts` verifies `IFERROR`, `IFNA`, and `IS*` catching formula and wired errors cell by cell, untaken branch suppression in `IF`/`IFS`/`CHOOSE`, and top-level normalization of Formula.js errors (`NA()`, `ASIN(2)`) to `SolError`.
- `dispatchThrow.test.ts` verifies that throwing bodies return `#VALUE!` catchable by `IFERROR` and `ISERROR`.
- `formulaMatrix.test.ts` verifies that `MMULT` and matrix functions compose via `matrixArgs`.
- `formulaComplex.test.ts` verifies `#TYPE!` refusal of complex values in arithmetic, scalar functions, and range aggregates, while value-passers and whole-list natives accept them.
- `formulaReviewFixes.test.ts` verifies that `CHISQ.TEST` does not mutate its argument lists.

## Blank and omitted arguments

Five distinct argument states can appear in a formula call, each following explicit rules ([[C80]] blankArgIsExcelBlank):

- **Empty slot:** A comma with nothing before the next comma or closing parenthesis resolves to Excel's blank reading for that parameter (0, `FALSE`, `""`, or omitted), or to the node's fallback when Excel's blank would produce an error ([[input-roles#Placeholders]]). Every parameter's empty-slot reading is declared once ([[input-roles#Empty slots]]) and rendered in the editor whenever it is not `""` ([[D96]] emptySlotShowsItsValue).
- **Empty parentheses:** Calling a function that requires an argument with empty parentheses (`SQRT()`) supplies one empty slot for its first argument (governed by `needsArg` in the call table and `needsArgument` in `emptySlots.ts`, generated from arity and signatures). Zero-argument functions like `PI()` and `TODAY()` stay unchanged. The parse tree preserves the call as typed, and the evaluator inserts the empty slot.
- **Too many arguments:** Passing more arguments than a function's `maxArgs` bound (shared with `maxArguments` in `emptySlots.ts`) returns `#SYNTAX!` naming the limit ("ROUND takes at most 2 arguments", matching Excel), and slots beyond `maxArgs` show no empty-slot hints. Variadic functions (`SUM`, `CONCAT`) have no upper bound.
- **Blank value:** A variable or cell evaluating to blank follows the parameter's declared role ([[D86]] blankRoles, [[input-roles]]): blank data stays missing ([[C24]] arraySemantics), blank settings use defaults, and blank picks drop.
- **Omitted trailing argument:** An absent trailing argument passes `undefined` to the implementation so it applies its default. Implementations treat `undefined` as omitted and never treat `null` as omitted.

Examples of how these rules interact:

- `TEXTJOIN(",",,"a","","b")` evaluates to `a,b` because an empty `ignore_empty` slot defaults to `TRUE` (matching Excel), whereas a blank value in that position evaluates as `FALSE` and yields `a,,b`.
- `XMATCH(7, x, )` performs an exact match, and `XLOOKUP(9, a, b, )` with no match returns `#N/A` because an empty `if_not_found` slot is treated as omitted.
- `POWER(2, )` evaluates to 1, and `IF(x,,y)` returns 0 when `x` is true.
- `SQRT()` and `SIN()` both return 0 (matching `SQRT(0)` and `SIN(0)`), while `ISNUMBER()` returns `FALSE` and `ISBLANK()` returns `TRUE` because value predicates read an empty slot as an empty cell.
- `AVERAGE(2,)` evaluates to 1 (empty slot as 0), whereas `AVERAGE(2, b)` with blank `b` evaluates to 2 (blank value skipped).
- A blank `search_mode` evaluates to 0, which the implementation rejects matching Excel.

An empty slot or declared-role argument does not trigger null propagation; a blank value in an undeclared parameter still propagates as missing rather than fabricating 0.

Tests:

- `blankArgIsExcelBlank.test.ts` verifies `TEXTJOIN` empty slots vs. blank values, `XMATCH`/`XLOOKUP` blank modes, scalar blank values vs. empty slots, `INDEX` whole-axis blank positions, `EXPAND`/`TAKE`/`DROP` blank sizes, and undeclared blank parameters.
- `emptySlots.test.ts` verifies that every empty slot matches typing its displayed reading explicitly and renders that reading ([[D96]] emptySlotShowsItsValue).
- `excelFormula.test.ts` verifies empty middle `IF` branches, trailing empty slots, blank values vs. empty slots, aggregate empty slots as 0, and `extractVariables` ignoring empty slots.

## Lists, columns and tables

Solenoid's orientation model distinguishes lists (rows) from columns and tables ([[D85]] columnsStayColumns):

- **A List is one row:** Everywhere—for shape inspection, broadcasting, and indexing—a flat list is a single row. `INDEX(x, 2, 1)` returns `#REF!`, `CHOOSEROWS(x, 2)` returns `#VALUE!`, `INDEX(SEQUENCE(5), 3)` returns item 3, and `INDEX(SEQUENCE(5), 3, 1)` returns `#REF!`.
- **A whole Frame column is a one-column table:** Matching Excel table columns ([[computed-columns]]), a column read whole is an N×1 table, so `ROWS(price)` returns the row count and `SORT`, `UNIQUE`, and `TAKE` operate vertically down the column.
- **Column-shaped outputs stay columns:** Functions whose Excel semantics produce a column return a one-column table: `TOCOL`, single-column `MAKEARRAY`, and `BYROW`. This allows `m / BYROW(m, SUM)` to divide each row by its own sum and `HSTACK(m, BYROW(m, SUM))` to append row totals beside `m`. Table Reshape's TOCOL op and By Axis's BYROW op also output one-column tables (retyping their output on op switch). `SEQUENCE(n)` remains a flat list because its orientation is unconstrained and the Sequence node outputs a list.
- **Per-function direction (`free`):** Functions flagged `free` in the call table accept a one-column or one-row table as a flat item sequence and preserve the first vector's column orientation on output, so `price * REVERSE(price)` pairs element-by-element instead of expanding into a 2-D grid. Axis-aware functions (`SORT`, `TAKE`, `VSTACK`, and other Excel shapers) receive tables unchanged.
- **Explicit shape converters:** Frame from Lists turns lists into Frame columns, Get Column extracts a column as a list, and `TOROW` flattens a table or column row-by-row into a list. No other operation converts silently between shapes.
- **Lists under Excel shapers:** `TAKE` and `DROP` count a list's items as columns and return a list (*Matrices and dynamic arrays*). `INDEX` accepts a list of positions on both surfaces and returns a list (*Index access*). `CHOOSEROWS` and `CHOOSECOLS` explicitly address rows and columns and therefore always return tables (`CHOOSECOLS(x, 1, 3)` is a one-row table). `SORT` and `UNIQUE` operate on rows by default and follow Excel strictly, leaving a 1-row list unchanged unless `by_col` is `TRUE` (exposed on the Sort and UNIQUE nodes as a Rows / Columns toggle defaulting to Rows); any friendlier list-specific behavior belongs on a node toggle or a distinct function rather than as an exception inside `SORT` or `UNIQUE`.

Tests:

- `vectorOrient.test.ts` verifies `ROWS(price)` on a column and element-wise pairing in `SUM(price * weights)`.
- `excelFormula.test.ts` verifies that `INDEX` treats a list as one row (`INDEX(x, 2, 1)` returns `#REF!`) and indexes `TOCOL` outputs by row.
- `indexPosition.test.ts` verifies single-index traversal over lists, one-row tables, and one-column tables.
- `formulaMatrix.test.ts` verifies that `TAKE` and `DROP` treat list items as columns and return lists, `UNIQUE` on a list deduplicates by column, and `TOCOL` returns a column.
- `listSortOrder.test.ts` verifies that lists sort as columns under Excel's `by_col`.
- `formulaLambda.test.ts` verifies that `BYROW` and single-column `MAKEARRAY` return one-column tables.

## Argument routing

Every dispatched call takes exactly one of three routes based on its `kind` declaration ([[#Argument routing]]):

```mermaid
flowchart TD
    call["a dispatched call"] --> w{"kind: whole?"}
    w -->|yes| whole["whole-list native:<br>every argument unchanged,<br>positions kept"]
    w -->|no| r{"kind: range?"}
    r -->|yes| rng["range function: a list<br>arrives as one list,<br>its policy preparing it"]
    r -->|no| b["broadcast: called per cell<br>through map_cells"]
```

**MUST:** Every function taking whole lists—and every scalar-argument function returning a list—must route past element-wise broadcasting. Otherwise the evaluator invokes the function once per element, returning N results to a single-result question (as when `T.TEST` and `F.TEST` returned lists of empty objects or `MODE.SNGL` echoed its input) or building nested 2-D arrays that violate formula rank rules ([[C15]] matricesInFormulas).

Tests: `rangeRouting.test.ts` verifies output shape for every whole-sample function (`GCD`, hypothesis tests, pairwise sums, `MODE.SNGL`, `PROB`, `SERIESSUM`, `FVSCHEDULE`, `SUM`, `CORREL`, `SUMPRODUCT`, `NPV`, and siblings) and confirms that element-wise functions like `SQRT` still broadcast.

### Whole-list natives

Functions with `kind` set to `whole` (and not blocked) receive all arguments unchanged—preserving nulls and cell errors in place (`REVERSE([1, null, 3])` returns `[3, null, 1]`). List-returning functions with scalar arguments (`SEQUENCE`, `QUADRATICROOTS`) also declare `whole` so they never broadcast.

- **Top-level scalar null rule:** Before dispatch, any top-level `null` scalar argument makes the call return `null` unless the parameter is a declared setting or pick ([[input-roles]]), an empty argument slot (`TRIANGLESOLVER(3, 4, , , , 90)` still reaches its body), or the function is marked `nullableOk`.
- **`nullableOk` functions:** These decide blank handling themselves: `FILLVALUE`, `COALESCE`, matrix/array shapers (`SEQUENCE`, `WRAPROWS`, `WRAPCOLS`, `MMULT`, `MDETERM`, `MINVERSE`, `TRANSPOSE`, `MUNIT`, `TOCOL`, `TOROW`, `UNIQUE`, `SORT`, `SORTBY`, `FILTER`, `TAKE`, `DROP`, `MODE.MULT`, `FREQUENCY`, `RANDARRAY`, `RANDDIST`, `INTERPOLATE`, `HSTACK`, `VSTACK`, `CHOOSECOLS`, `CHOOSEROWS`, `EXPAND`), lambda hosts (`MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, `MAKEARRAY`, `GROUPBY`), the regression quartet (`TREND`, `GROWTH`, `LINEST`, `LOGEST`), and the criteria family (`SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `MINIFS`, `MAXIFS`, `COUNTIF`, `AVERAGEIF`).
- **`INDEX` and matrix functions:** `INDEX` is `whole` with `positional` prep for its matrix check. Matrix functions combine `whole` with `matrixArgs` so 1-D arguments also arrive whole (`TRANSPOSE` of a list produces a column, and `COLUMNS`/`ROWS` count a list as one row).
- **Vector direction (`free` vs. `axis`, [[D85]] columnsStayColumns):**
  - Before the matrix guard, a `free` function passes arguments through `read_vectors`: a one-column table (multiple 1-cell rows) unwraps to its items, a one-row table unwraps to its row, and wider matrices stay tables so grid modes (`INTERPOLATE`, `DIAGONAL`) receive their grids.
  - When the first vector argument arrived as a column, any flat list output wraps back into a one-column table via `as_column`, so `SUM(price * REVERSE(price))` for `price` = 10, 20, 30 evaluates element-by-element (10·30 + 20·20 + 30·10 = 1000) rather than forming a 3×3 grid (3600).
  - An `axis` function (`SORT`, `UNIQUE`, `TAKE`, `DROP`, `INDEX`, `ROWS`, `COLUMNS`, `VSTACK`, `HSTACK`, `TRANSPOSE`, linear algebra, and LAMBDA hosts) receives tables unchanged and inspects rows and columns directly.

```mermaid
flowchart TD
    f["a whole-list call"] --> fr{"free in the call table?"}
    fr -->|"no: axis (SORT, TAKE,<br>VSTACK, INDEX...)"| ax["each table arrives as it is;<br>the body reads rows and columns"]
    fr -->|yes| arg{"each argument"}
    arg -->|"a one-column table"| items["its items"]
    arg -->|"a one-row table"| row["its row"]
    arg -->|"wider"| tbl["stays a table<br>(a grid mode sees its grid)"]
    items --> ans{"the first vector<br>came in as a column?"}
    row --> ans
    ans -->|yes| col["a flat list answer goes<br>back out as a column"]
    ans -->|no| lst["the answer as it is"]
```

Tests:

- `vectorOrient.test.ts` verifies that every `free` function (including pack functions) accepts one-column tables like lists and preserves column orientation on output, while `axis` functions inspect column orientation directly.
- `formulaReviewFixes.test.ts` verifies blank scalar propagation in whole-list natives (`CONTAINS` with a blank needle), `#SYNTAX!` for blank settings without defaults, and custom handling in `nullableOk` functions (`FILLVALUE`).
- `formulaComplex.test.ts` verifies that whole-list natives treat complex elements as opaque values.
- `formulaMatrix.test.ts` verifies that `COLUMNS` and `ROWS` count lists as one row, scalars as 1×1, and blanks as unknown, matching Table Info.

### Range functions

A function of kind `range` takes one or more whole-range arguments: aggregates (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, STDEV/VAR families, `MEDIAN`, `LARGE`, `PERCENTILE`, `RANK`, and siblings), `GCD`, `LCM`, `MULTINOMIAL`, workday functions (their holiday list), correlation and regression pairs, `AND`, `OR`, `XOR`, `TEXTJOIN`, `CONCAT`, criteria aggregates, `NPV`, `XNPV`, `FVSCHEDULE`, lookups, statistical tests, and pairwise sums. Each list argument arrives whole rather than broadcasting element-by-element. Blocked spellings (`VLOOKUP`, `SUBTOTAL`, and the rest) receive no range routing. Every `range` function requires a corresponding entry in `rangeRouting.test.ts`.

- **Lifting scalar parameters ([[A5]] excelParity):** Many range functions also accept single-value parameters such as `LARGE`'s k, `PERCENTILE`'s p, `RANK`'s value, criteria values, or `NPV`'s rate. The call table's `scalar` field marks these positions (every second argument from the first criterion for criteria functions). Passing a list or table in a marked `scalar` slot lifts before other routing: the function executes once per item with all range arguments intact and returns a result shaped like the lifted argument via `map_cells` (for example, `LARGE(x, SEQUENCE(3))` returns the top three values and `COUNTIF(x, {list})` returns one count per item). Each item evaluates independently: an error or blank item yields that item's result, and per-item errors (such as `RANK` returning `#N/A` for an absent value) remain in place. `XLOOKUP`, `XMATCH`, and `INDEX` lift their own lookup values and positions without declaring `scalar`. `rangeLift.test.ts` verifies these declarations.
- **Argument preparation (`prep_range_args`, [[#Range functions]]):** **MUST:** Every routed range function declares a preparation policy matching its semantics rather than its category; position-preserving whole-list natives bypass `prep_range_args` by using kind `whole` (so `REVERSE([1, null, 3])` returns `[3, null, 1]` rather than `[3, 1]`). Policies run in the following order:

| Policy | Members | Errors | Nulls |
|---|---|---|---|
| `raw` | `COUNT`, `COUNTA`, `COUNTBLANK`, and the criteria family `SUMIF(S)`, `COUNTIF(S)`, `AVERAGEIF(S)`, `MAXIFS`, `MINIFS` | Untouched so each function classifies them (COUNT skips errors, COUNTA counts them). | Untouched (COUNTBLANK counts them; blank criteria match blank cells). |
| `positional` | `XLOOKUP`, `XMATCH`, `INDEX` | Untouched so an error at an unvisited index cannot poison a lookup. | Untouched so positions never shift. |
| `zero` | `SERIESSUM`, `NPV` | The first cell error in any list argument returns immediately. | Each null becomes 0 in place. |
| `paired` (index-aligned term-by-term definitions) | `SUMPRODUCT`, `CORREL`, `PEARSON`, `SPEARMAN`, `KENDALL`, `WILCOXON`, `COVAR`, `COVARIANCE.P`, `COVARIANCE.S`, `SLOPE`, `INTERCEPT`, `RSQ`, `STEYX`, `FORECAST.LINEAR`, `XNPV`, `SUMX2MY2`, `SUMX2PY2`, `SUMXMY2`, `CHISQ.TEST`, `PROB` | The first cell error returns immediately; mismatched list lengths return `#N/A` (`#VALUE!` for SUMPRODUCT, `#DOMAIN!` for XNPV, matching Excel). | Any index holding null in any list drops from all lists; `CHISQ.TEST` alone accepts matrices whole (one row each for Excel's (r − 1)(c − 1) degrees of freedom, where text pairs add nothing while still counting toward degrees of freedom). |
| pooled (`default`) | Every other range function, including `T.TEST` and `F.TEST` | The first cell error returns immediately. | Each list drops its own nulls independently. |

- **Error detection and infinities:** Both `SolError` values and Formula.js errors (`V::Fx`) inside lists count as errors. Scalar arguments pass through every policy untouched. Numeric results pass `guard` against all flattened inputs so `SUM` over a list containing a first-class infinity still returns infinity.
- **Pooled tests:** Dropping nulls independently would break paired alignment, so `paired` drops whole index rows; `T.TEST` and `F.TEST` remain pooled so independent two-sample tests can accept unequal sample lengths ([[#Range functions]]). **Removed by:** value-dependent routing by test type if the evaluator ever dispatches on argument values.
- **Null-skipping reductions:** Reductions skip nulls whereas operators and element-wise functions propagate them, so `AND(x)` over `[TRUE, null, TRUE]` returns `TRUE`—the single intentional node-versus-formula split under [[C24]] arraySemantics.
- **Empty inputs ([[D125]] aggregatesOfNothing, [[excel-divergences#Totals of nothing]]):** Aggregates over no values return their algebraic identity or blank: `SUM` and `COUNT` return 0, `PRODUCT` returns 1 (mathlib `Finset.prod_empty`), `GCD` returns 0 and `LCM` returns 1 (`Finset.gcd_empty`, `Finset.lcm_empty`), `CONCAT` and `TEXTJOIN` return empty text, `MAX`, `MIN`, and statistics return blank (`List.maximum_nil`), and `AND`, `OR`, and `XOR` return `#VALUE!`.
- **Degenerate inputs ([[C24]] arraySemantics):** Degenerate range calls match their nodes rather than returning bare NaN:
  - Insufficient data returns blank (SKEW with fewer than 3 values, KURT with fewer than 4, or T.TEST of two identical constant samples).
  - Sample spread of a single value returns `#DIV/0!` (matching Excel for STDEV and VAR).
  - Zero variance under division returns `#DIV/0!` (CORREL, SLOPE, and RSQ of constants, or Z.TEST of a constant).
  - Log-domain violations return `#DOMAIN!` (GEOMEAN of a negative value).

Tests:

- `rangeRouting.test.ts` verifies degenerate range outputs, lists exceeding JS call-stack argument limits (200,000 values through AVERAGE and MEDIAN), and `whole` routing for the regression quartet.
- `rangeLift.test.ts` verifies independent per-item lifted results (such as `#N/A` in RANK), output shape matching lifted arguments, scalar arguments reading full ranges, and valid `scalar` declarations.
- `excelFormula.test.ts` verifies range aggregation combined with element-wise math (`x / SUM(x)`, `x - AVERAGE(x)`), list error propagation, null skipping, `raw` COUNT functions, paired null dropping in SUMPRODUCT, and position preservation in XMATCH.
- `formulaReviewFixes.test.ts` verifies that SERIESSUM replaces blank coefficients with 0 in place (`a` = 1, blank, 3 at x = 2 equals 1 + 0 + 12 = 13 rather than shifting to 7), PROB pairs values with probabilities and skips missing pairs, and F.TEST and T.TEST match the nodes' p-values.

### Broadcast

All remaining functions are element-wise. With only scalar arguments, the function runs once under the same null contract: any blank value produces blank unless the function declares `inspectsNull`, whereas an empty argument slot is not a blank value (`ROUND(2.5, )` evaluates to 3). With at least one list or matrix argument, `map_cells` aligns operands (see *Broadcasting*) and invokes the function cell by cell under this contract:

1. If any operand for the cell is a `SolError`, that error is the cell's result.
2. Otherwise, if any operand is `null`, the cell returns `null` unless the function declares `inspectsNull` (`ISBLANK`, `ISNUMBER`, `ISTEXT`, `ISNONTEXT`, `ISLOGICAL`, `ISBOOLEAN`, `ISREF`, `N`, `T`, `TYPE`, `IF`, `CHOOSE`), which inspects the `null`.
3. Otherwise the function runs, and any numeric result passes `guard` against that cell's arguments.

If every list argument is empty, the result is `[]`.

```mermaid
flowchart LR
    cell["one cell's operands"] --> e{"an error<br>among them?"}
    e -->|yes| ea["that error"]
    e -->|no| n{"a null among them,<br>not inspectsNull?"}
    n -->|yes| na["null"]
    n -->|no| run["the function runs;<br>a number passes guard"]
```

This per-cell contract applies uniformly to in-range list cells, repeated scalars, and positions past a shorter list's end.

Tests:

- `broadcastContract.test.ts` verifies per-cell error propagation, per-cell blank propagation, `inspectsNull` predicates such as ISBLANK seeing blanks, and unary minus/percent preserving errors and blanks without turning blanks into −0.
- `excelFunctions.test.ts` verifies that core-owned scalar functions broadcast element-by-element over lists.

## Broadcasting

`map_cells(argv, cell)` is the single shape broadcaster for every element-wise surface: binary operators, unary minus and plus, percent, `IFERROR` and `IFNA`, and element-wise function broadcasting ([[#Broadcasting]]). It manages only array alignment and delegates per-cell semantics to `cell`. Its rules match the broadcast table below and `tests/graph/broadcastRules.test.ts`:

```mermaid
flowchart TD
    args["the arguments"] --> deep{"nested deeper<br>than a matrix?"}
    deep -->|yes| sh["one #SHAPE!"]
    deep -->|no| col["each collapses a singleton:<br>a one-item list or a 1×1<br>matrix is its value"]
    col --> rank{"the highest rank"}
    rank -->|0| one["one call"]
    rank -->|1| zip["zip to the longest list;<br>scalars repeat; past a<br>short list's end is null"]
    rank -->|2| grid["rows: the most matrix rows;<br>a list is one row, repeated down;<br>a cell nobody supplies is null"]
```

- Any operand nested deeper than a matrix (a matrix cell containing an array) returns a single `#SHAPE!`.
- Singleton collapse runs first on every operand: a 1×1 matrix or a one-element list unwraps to its scalar, so `[5] + [1,2,3]` evaluates to `[6,7,8]` (B10, B11).
- Output rank equals the highest rank among collapsed operands.
- Rank 0 makes one call (B1).
- Rank 1 repeats scalars, zips lists to the longest length, and sets positions past any shorter list's end to `null` without invoking `cell` (B2–B4).
- Rank 2 uses the largest matrix row count as output height and the largest of all matrix widths (1 for single-column matrices) and list lengths as output width. Lists and single-row matrices repeat vertically across all rows, single-column matrices repeat horizontally across all columns, and any missing cell yields `null` without invoking `cell` (B5–B9).

In the broadcast table below, `s` is a scalar, `L(n)` is a list of length n (oriented as a `1×n` row when paired with a matrix), and `M(m×k)` is an m×k matrix; each row corresponds to a test case in `broadcastRules.test.ts`.

| # | Left | Right | Result | Rule |
|---|---|---|---|---|
| B1 | `s` | `s` | `s` | one call |
| B2 | `s` | `L(n)` | `L(n)` | the scalar repeats |
| B3 | `L(n)` | `L(n)` | `L(n)` | element-wise zip |
| B4 | `L(n)` | `L(p)`, n≠p | `L(max)` | zip to the longest, the short tail `null` |
| B5 | `s` | `M(m×k)` | `M(m×k)` | the scalar repeats over every cell |
| B6 | `L(k)` | `M(m×k)` | `M(m×k)` | the list is a row, repeated down the m rows |
| B7 | `L(n)` | `M(m×k)`, n≠k | `M(m×max(n,k))` | width mismatch pads each row with `null` |
| B8 | `M(m×k)` | `M(m×k)` | `M(m×k)` | cell by cell |
| B9 | `M(m×k)` | `M(p×q)`, shapes differ | `M(max×max)` | a one-row or one-column matrix repeats along its singleton axis, then the rest pads with `null` |
| B10 | `M(1×1)` | anything | as `s` | a 1×1 matrix collapses to its scalar |
| B11 | `L(1)` | anything | as `s` | a one-item list collapses to its scalar |

**MUST:** Every element-wise surface routes through `map_cells`, and the broadcast table and `broadcastRules.test.ts` stay strictly synchronized (applying [[engineering#A gating metric has one implementation]] to semantics so expressions never diverge across surfaces).

Ragged element-wise arithmetic always pads with `null`, whereas shape-building functions (`VSTACK`, `HSTACK`, `WRAPROWS`, `WRAPCOLS`) pad with `#N/A` inside their own kernels without passing through `map_cells` ([[C15]] matricesInFormulas, [[C48]] appendLadder).

Tests:

- `broadcastRules.test.ts` tests every row of the broadcast table (B1 through B11).
- `excelFormula.test.ts` verifies operator and function broadcasting over lists, ragged null padding, and singleton list collapse.

## Scalar operators

- **Root addition snapping (`snapped_sum`):** Matching Excel, a `+` or `-` at a formula's root snaps to 0 when its two operands cancel to 15 significant digits (`0.1+0.2-0.3`, `(0.1+0.2)-0.3`, and `1E+15+0.3-1E+15` all evaluate to 0).
  - Only the root operation snaps: the same subtraction wrapped in outer parentheses around the entire formula, inside a function argument, before multiplication, or inside a comparison retains its 5.55E-17 residual.
  - `formula` sets the root flag unless `wholly_parenthesized` holds, and `unit_expression.rs` follows the same rule. Because computed columns store parsed trees rather than raw text, wholly parenthesized column formulas still snap.
  - Each LAMBDA body acts as its own root when called inline or via a host (`call_lambda`), so `LAMBDA(x, x-0.3)(0.1+0.2)` evaluates to 0 (matching Excel).
- **Exact, order-independent sums and products (`exact_sum.rs`, [[C139]] mathlibLaws):**
  - Every list total—SUM, AVERAGE, SUMIFS, AVERAGEIFS, AVERAGEIF, Group By, Pivot, Rollup, Window sums/means, and running/rolling sums—computes the exact sum rounded once so totals are invariant under permutation (`List.Perm.sum_eq` in `Mathlib/Algebra/BigOperators/Group/List/Basic.lean`, `Multiset.sum` in `Mathlib/Algebra/BigOperators/Group/Multiset/Defs.lean`), guaranteeing bit-identical agreement across SUM, SUMIFS, and Group By and enabling sorted-run criteria sums and O(1) sliding windows ([[engineering#Performance]]).
  - Totals snap to 0 only when the inputs' shortest decimal representations cancel exactly: `SUM(0.1, 0.2, -0.3)` is 0, while `SUM(1E+15, 0.3, -1E+15)` is 0.3 and `SUM(1E+297, -1E+297, -0.089061)` is -0.089061 (unlike Excel, which snaps each intermediate addition to 0).
  - Statistics that sum derived terms (`terms_sum` in `excel_functions.rs`: SUMSQ, DEVSQ, VAR/STDEV families, AVEDEV, SKEW, KURT, GEOMEAN logs, and HARMEAN reciprocals over an exact mean) use exact summation as well so Group By and formulas agree to the last bit.
  - PRODUCT multiplies in sorted order (`product_of`) with separated exponents to prevent intermediate overflow, making it order-independent (`List.Perm.prod_eq`). Running and rolling sums/means use exact summation (snapping wherever SUM over the prefix would), whereas running PRODUCT multiplies in prefix order and may differ from whole-list PRODUCT in the last bits. Regression functions retain their own arithmetic.
- **Aggregate algebraic classes:** Aggregates fall into four structural classes that determine whether subtotals (as in Pivot or Rollup) can be combined without recomputing over raw rows:
  - **Removable totals** (SUM, COUNT) combine additively over disjoint parts (`Finset.sum_union` in `Mathlib/Algebra/BigOperators/Group/Finset/Basic.lean`) and support element removal (`ExactSum::remove`) for sliding windows (commutative group).
  - **Picks** (MIN, MAX) combine across overlapping or disjoint parts (`Finset.sup_union` in `Mathlib/Data/Finset/Lattice/Fold.lean`) without element removal (semilattice), so sliding windows must rescan when the current extremum leaves.
  - **Summaries** (AVERAGE, VAR, STDEV, and siblings) combine only via kept summary tuples (count, sum, sum of squares) rather than combining precomputed averages (monoid on summaries).
  - **Whole-list aggregates** (MEDIAN, PERCENTILE, MODE, RANK) require all raw values because partial results cannot combine.

`op2(op, a, b)` evaluates binary operators per cell in order: an error in `a` then `b` returns immediately; `null` on either side returns `null`; complex operands route to `apply_cx_op`; LAMBDA operands return `#TYPE!` ("A LAMBDA isn't a value…"). Otherwise `apply_op` (`excel_formula.rs`) bridges logicals to 1 and 0 for arithmetic and ordering and executes:

| Operator | Result |
|---|---|
| `+` `-` `*` `^` | Numeric arithmetic followed by `guard`. `^` shares the POWER and Arithmetic node kernel (zero to a negative power returns `#DIV/0!`, matching Excel). Any text operand to `+`, `-`, `*`, `/`, or `^` returns `#VALUE!` ("Arithmetic needs numbers. Join text with &, or read a number from text with NUMBERVALUE", [[C10]] socketLattice). |
| `/` | Returns `#DIV/0!` when dividing a number by 0; otherwise divides and applies `guard`. |
| `&` | Converts both sides to text (numbers via `number_to_text`, logicals as `TRUE`/`FALSE`, strings verbatim) and concatenates; `null & "a"` returns `null`. |
| `=` `<>` | Compares two strings case-insensitively (`toLowerCase`, [[C45]] excelComparisons); compares other types with `===` after the logical bridge (`5 = "5"` is `FALSE`, `TRUE = 1` is `TRUE`), treating numbers matching to 15 significant digits as equal (`same_to_15`, so `0.1+0.2=0.3` is `TRUE`). |
| `<` `>` `<=` `>=` | Compares numbers numerically with 15-significant-digit equality (`0.1+0.2>0.3` is `FALSE`, `<=` is `TRUE`), compares strings case-sensitively by code point (`compare_text` in `jsnum.rs`, [[C59]] byteStringOrder), and rejects mixed types with `#TYPE!` ("Cannot order values of different types; Cast one side first"). |

- **Unified comparison kernel (`compare` in `compare.rs`):** All six comparison operators, the Sets pack functions IS, ISNOT, ABOVE, BELOW, ATLEAST, ATMOST, and BETWEEN, and the Comparison and Between nodes share `compare`:
  - Errors return first, followed by blank on either side returning blank ([[C24]] arraySemantics, so `ABOVE(x, 2)` with blank `x` returns blank; whether operators should treat blanks as 0 or empty text remains open in inbox `operators-read-blank-as-zero`).
  - Dates compare only with dates; comparing a date against any other type returns `#TYPE!` ("A date compares only with a date…") for all operators including `=` ([[D115]] datesArePoints).
  - Unit-tagged values follow the Comparison node's rule: incompatible dimensions or differing currencies are unequal (`=` `FALSE`, `<>` `TRUE`) and unordered (`#UNIT!`), while a bare number beside a unit value adopts that value's display unit (on both nodes and unit-aware Expression).
  - Numbers, text, logicals, and cross-type pairs follow the table above.
  - IS(values, x) equals `values = x`, ISNOT equals `<>`, ABOVE equals `>`, BELOW equals `<`, ATLEAST equals `>=`, and ATMOST equals `<=`, broadcasting identically to operators. BETWEEN(values, low, high) evaluates ATLEAST(values, low) and ATMOST(values, high) per value (supporting numbers, dates, and text), returning any error or blank on either bound.
  - On the Comparison and Between nodes, inputs accept any type (`anycombo` for A, B, and Value; `any` for Low and High), unwired fields parse according to their type button ([[inline-literal-maps#Wildcard slots]]), and empty fields are blank. The Comparison node returns blank when both A and B are blank, and the Between node returns blank when Low or High is blank; otherwise both invoke the comparison function item-by-item via `core_call`.
  - The Comparison node lives in core Logic (never removed by packs), whereas Sets, Between, Is In, and Tally (along with the comparison functions) live in the default-enabled Sets pack.
- **Case sensitivity ([[C45]] excelComparisons):** Equality tests and matches are case-insensitive (`=`, `<>`, Comparison equality ops, lookups, criteria, and Filter text ops), with EXACT and "Match case" providing case-sensitive matching. Identity operations (Join keys, GROUPBY keys, and Distinct in [[frame-verbs]]) preserve case so distinct labels like "Apple" and "apple" never merge silently, and ordering compares by character code ([[C59]] byteStringOrder).
- **Zero to the zeroth power:** `0^0` evaluates to 1 (matching Google Sheets, IEEE 754 `pow`, and standard mathematics rather than Excel's `#NUM!`) so polynomials, series, and `x^0` columns work cleanly at zero ([[B27]] computeAnswersToExcel).
- **Number-to-text formatting (`number_to_text(x)`):** Non-finite numbers format with `String`. Finite numbers round to 15 significant digits with trailing zeros stripped (`(0.1+0.2) & "kg"` is `0.3kg`). Magnitudes ≥ 1e20 use uppercase signed scientific notation with at least two exponent digits (`1E+20`, while `1E+19` prints in full). Magnitudes below 1 print in full when that requires at most 18 digits after the decimal point (`0.00000000015`, `0.000123456789012345`, `0.000000000000000001`) and switch to `E` notation beyond 18 digits (`1.23456789012345E-05`, `1E-20`, matching Excel). Typed numeric literals preserve all entered digits rather than zeroing past the 15th digit as Excel does (`1234567890123456` never truncates to `1234567890123450`).
- **Complex operands (`apply_cx_op`):** `&` formats complex numbers via `format_cx` (`eval.rs`); `=` and `<>` compare real and imaginary parts for equality between two complex values; ordering returns `#TYPE!` ("Complex numbers have no order…"); arithmetic returns `#TYPE!` naming `IMSUM`, `IMSUB`, `IMPRODUCT`, and `IMDIV`.
- **Unary operators and percent:** Unary `-`, unary `+`, and postfix `%` run per cell via `map_cells` (or directly on scalars) without calling `guard`: errors pass through, `null` stays `null`, complex values return `#TYPE!` (naming `IMSUB(0, z)` or `IMDIV(z, COMPLEX(100, 0))`), text returns the binary arithmetic `#VALUE!` ([[C10]] socketLattice), and numbers/logicals (1 or 0) compute `-x`, `+x`, or `x/100`.

Tests:

- `comparisonFunctions.test.ts` and `compare.rs` inline tests verify every Comparison op, comparison function, operator, BETWEEN, unit/currency rules, blanks, and typed unwired inputs.
- `excelFormula.test.ts` verifies the full operator table, text refusal in arithmetic, `&` joining, `#DIV/0!` propagation, and 15-digit formatting of `0.1 + 0.2` as `0.3` across `&`, CONCAT, CONCATENATE, and TEXTJOIN.
- `excelFunctions.test.ts` verifies 15-significant-digit number-to-text formatting.
- `broadcastContract.test.ts` verifies `#OVERFLOW!` for `2^5000` and `EXP(1000)` and `0^0` equal to 1.
- `formulaComplex.test.ts` verifies the complex operand table.
- `excel_examples.rs` (solenoid-core) verifies root addition snapping (including the unit-aware path) and 15-digit near-equal comparisons and formatting.
- `exact_sum.rs` inline tests (solenoid-core) verify single-rounded order-independent exact sums, sliding-window snapping, and overflow recovery via a 2^600-scaled tier for values ≥ 2^400 so sums that transiently pass the finite double limit become exact again when large terms leave the window.
- `properties.rs` (solenoid-core) `order_free_aggregates_survive_a_shuffle` verifies bit-identical results under permutation across 21 aggregates including spreads and PRODUCT (`List.Perm.sum_eq`, `List.Perm.prod_eq`), and verifies SUM laws over random lists.

## Text is text

**A formula never coerces text into a number, date, or logical** ([[C10]] socketLattice). Only explicit converters (VALUE, NUMBERVALUE, DATEVALUE, TIMEVALUE) and base-conversion functions whose purpose is parsing text (BIN2DEC, HEX2DEC, OCT2DEC, DECIMAL, ARABIC) parse text inputs. Complex-number functions (IMSUM, IMABS, and the rest) also parse strings such as `"3+4i"` as a recorded exception because Excel represents complex numbers as text, and criterion strings are governed separately (see *Criteria*).

- **Numeric readers:** `to_num` (`excel_functions.rs`, Solenoid's own bodies) returns NaN for text so numeric functions return `#VALUE!` ("NAME needs a number"). `parse_number` (ported Formula.js bodies) returns `#VALUE!` ("The formula produced an error") while passing errors through. `num_blank_zero` (which treats blanks as 0) and readers built on it treat text and multi-element lists as NaN. Formula.js's `parseDate` and `new Date` never parse date strings, and JavaScript's `acc + v` never re-parses concatenated text as a number.
- **Aggregates and logic:** Aggregates built on arithmetic or ordering refuse text—including numeric text—whether typed directly, passed via a variable, or nested inside a list at any depth ([[D109]] aggregatesRefuseText). AND, OR, and XOR likewise refuse text (including `"TRUE"`) with `#VALUE!` ([[D110]] logicRefusesText).
  - `refuses_text` (`excel_functions.rs`) maps each function to its error code (`#VALUE!` for arithmetic, `#TYPE!` for ordering, checking only the list argument for LARGE, SMALL, PERCENTILE, and QUARTILE). `call_resolved` scans values in order before running the body and rejects non-empty text with that error, while still propagating any error appearing before or after the text (`SUM(x, NA())` and `AND(x, NA())` return `#N/A`) and leaving empty strings unchanged.
  - Functions outside `refuses_text` that skip non-numbers (COUNT, MODE.SNGL, criteria functions, and other statistics kernels) skip numeric text along with other text (`nums_of`).
  - Matching nodes run the same check (`text_refusal`) after their own error check ([[C17]] shareImpl): Aggregate, Rank & Percentile (Large, Small, Percentile, Quartile), Group Lists (per group), Frame `aggregate_group`, and Boolean Op (including NAND, NOR, and XNOR).
- **Position-based refusals (`REFUSED`):** Where a ported body would otherwise apply silent JavaScript coercion (producing a NaN count or truthy flag), `REFUSED` (`excel_functions.rs`) marks argument positions requiring a number or boolean so `call_function` returns `#VALUE!` ("NAME needs a number" or "NAME needs TRUE or FALSE") before invoking the body. A unit test requires every entry in `REFUSED` to match a live body.
- **Conditions and logical arguments:** Conditions (`if_test`) and logical arguments (`logical_or_type_error`) never parse the strings `"TRUE"` or `"FALSE"`: a text condition returns `#VALUE!` ("A condition needs a logical. Compare text with = to get one"), and a text logical argument returns `#TYPE!` ("PLACE: "text" is text. Use TRUE, FALSE or a number").
- **Typed node sockets:** Nodes that accept text from typed inputs parse through `value_kinds.rs` ([[C58]] tableInputRawText); text on a number or logical port triggers `#TYPE!` before the body runs unless the port is listed in `nodes::reads_text`, which handles text identically to its formula ([[compute-pass]] § Full coercion, per rung). Get Column's read-as Logical parses cells through `value_kinds::logical_or_type_error`.
- **Remaining exceptions (unenforced):** The IM* functions still parse Excel `a+bi` strings (including plain numeric strings like `IMABS("5")` returning 5) until a dedicated complex-from-text converter exists, and pack functions currently return blank rather than `#VALUE!` for unparseable text. **Removed by:** adding a complex-from-text converter and updating pack bodies to refuse unreadable values.

Evaluation is strictly eager: both operands of every operator and every argument of every function call—including both branches of `IF`—are evaluated before the operator or function runs.

Tests:

- `noTextGuessing.test.ts` verifies that arithmetic operators, numeric functions, date functions, conditions, and logical arguments refuse text, that aggregates refuse numeric text while COUNT skips it, that explicit converters parse text, that paired-list functions drop text pairs like blanks, and that pack, coupon, dated cash-flow, and signal functions refuse numeric text while IRR and MIRR skip it.
- `cardsRefuseText.test.ts` verifies that Aggregate, Rank & Percentile, Boolean Op, and Group Lists nodes refuse text with the same error code and message as their formulas.
- `aggregates_refuse_text.rs` (solenoid-core) verifies text refusal for aggregates across literals, variables, and lists ([[D109]] aggregatesRefuseText).
- `logic_refuses_text.rs` (solenoid-core) verifies `#VALUE!` text refusal for AND, OR, and XOR across literals, variables, and lists ([[D110]] logicRefusesText).
- `frame_aggregates_refuse_text.rs` (solenoid-core) verifies that Frame GroupBy, Pivot, and Rollup match formula text errors while allowing text-column MIN and MAX ordering.

## Numeric and vendor boundaries

- **Finiteness guard (`guard(result, inputs)`):** Defined in `excel_formula.rs` over `guard_finite` ([[C24]] arraySemantics), `guard` passes finite numbers unchanged, maps NaN to `#DOMAIN!`, and maps infinite results to `#OVERFLOW!` unless at least one input was already infinite (preserving first-class infinities from the Constant node). Operators, range dispatch, broadcast calls, and eta calls all apply `guard`.
- **Formula.js error boundary (`fx_error_to_sol`):** Ported Formula.js bodies report errors internally as `V::Fx` so error handlers inside a formula can inspect them. At the evaluator boundary (`run`), `fx_error_to_sol` (`excel_functions.rs`) converts them to `SolError`: `#DIV/0!`, `#N/A`, `#NAME?`, `#REF!`, and `#VALUE!` keep their codes, `#NULL!` becomes `#VALUE!`, `#NUM!` becomes `#DOMAIN!`, and any unrecognized code becomes `#VALUE!`.
- **Compiled evaluators:** `compileEvaluator(expr)` parses once and returns `(env) => value` (or `null` on a syntax error). The returned evaluator produces `#VALUE!` ("LAMBDA needs arguments…") if the top-level result is an unapplied `LambdaValue`, maps top-level Formula.js errors as above, and returns array results as-is so each host cleans cells itself.
- **Positional binding (`compilePositional(expr, paramNames)`):** `compilePositional` wraps `compileEvaluator` so argument `i` binds to `paramNames[i]` in a fresh environment. Constants still take precedence over parameter names (the LAMBDA node rejects constant parameter names before compilation). The card wire uses `compilePositional` to rebuild a LAMBDA node's λ (see *The LAMBDA node and wired lambdas*).

Tests:

- `broadcastContract.test.ts` verifies `guard` behavior for NaN, overflow from finite inputs, propagated infinities, and finite results.
- `excelFormula.test.ts` verifies top-level Formula.js error mapping (`ASIN(2)`'s `#NUM!` becoming `#DOMAIN!`) and positional binding in `compilePositional`.
- `formulaLambda.test.ts` verifies that an unapplied top-level LAMBDA returns `#VALUE!`.

## Complex numbers

A complex value is represented as a tagged object `{ __cx: true, re, im }` (`cxValue.ts`, [[value-semantics#The value grammar]]) so `Array.isArray` remains unambiguous and every complex check runs through `isCx` rather than structural array checks. Complex values reach only functions that do not set `checksCx` (step 10 of the dispatch ladder), namely the IM* family; COMPLEX takes real inputs, sets `checksCx`, and refuses complex arguments.

- **Arguments (`to_cx` in `fns_complex.rs`):** Both IM* formulas and IM nodes accept tagged complex values unchanged, real numbers as `re + 0i`, or strings matching Excel's `a+bi` grammar. Unparseable text returns `#VALUE!` (diverging from Excel's `#NUM!`), and any other type (including logicals) returns `#TYPE!`.
- **Results and shared kernels:** IM* functions return tagged complex values rather than Excel complex strings (except IMREAL, IMAGINARY, IMABS, and IMARGUMENT, which return numbers). Each IM* formula calls the IM nodes' shared kernels so both surfaces match ([[C17]] shareImpl).
- **Element-wise broadcasting:** Because IM* functions are not marked `whole`, they broadcast element-by-element over lists like their nodes; IMSUM and IMPRODUCT over two lists therefore zip pairwise rather than reducing a range as Excel does.
- **Specific IM* rules:** IMARGUMENT(0) returns 0 (matching atan2 and the IM Unpack node, diverging from Excel's `#DIV/0!`). IMPOWER requires a real exponent on both surfaces (`#TYPE!` for a complex exponent). COMPLEX(re, im, [suffix]) validates that an optional suffix is `"i"` or `"j"` (`#VALUE!` otherwise) and discards it because tagged complex values store no unit suffix.
- **Polynomial roots:** QUADRATICROOTS(a, b, c) returns `[x₁, x₂]` matching the Quadratic Roots node's two outputs—`(−b − √D)/2a` then `(−b + √D)/2a`—as real numbers when discriminant D ≥ 0 and as a complex conjugate pair otherwise, returning `#DOMAIN!` when `a = 0` and normalizing −0 parts to 0. POLYROOTS(coefficients) returns all complex roots via `poly_roots`.
- **Text formatting and parsing:** `assembleCx` formats complex spellings (`a + bi`, `a - bi`, `bi`, `-bi`, `i`, `a`, `0`, or `NaN` when either part is NaN). The core's `format_cx` produces the Excel/coercion form used by `&` and text casts, dropping zero parts (`23`, `4i`), printing integers or up to 4 decimals without trailing zeros, and round-tripping with `parseCx`. `formatCxDisplay` always displays both parts (`0 + 4i`, `23 + 0i`) using standard unformatted number display ([[C118]] formatTravelsWithValue), and `hasBothParts` identifies two-term strings that unit wrappers must parenthesize. `parseCx` accepts Excel forms and spaced forms (`3 + 4i`, `-2.5-1e3j`, `i`, `-j`, bare reals) and returns `null` on failure so callers choose the error.
- **Low-level arithmetic kernels:** `cx_add` through `cx_cosh` (`fns_complex.rs`) propagate non-finite floats (for example, division by zero yields `cx(NaN, NaN)`) without minting tagged errors; `cx_pow(0, n)` returns 0.

Tests: `formulaComplex.test.ts` verifies `parseCx` round-trips, `formatCxDisplay`, node-formula parity and list broadcasting for every IM* function and QUADRATICROOTS, coercion errors (`#VALUE!`, `#TYPE!`), operator errors and equality, containment rules, and numeric composition via IMABS.

## Error-handling functions

`IFERROR`, `IFNA`, `ISERROR`, `ISERR`, `ISNA`, and `ERROR.TYPE` (`kind: handler` in the call table) run through `error_handler` (`excel_functions.rs`) before standard error propagation. Both `SolError` and Formula.js errors count as errors. `IFNA` and `ISNA` catch only `#N/A`, `ISERR` catches all errors except `#N/A`, and the remaining functions catch every error.

- **`IFERROR(value, fallback)` and `IFNA`:** Scalar errors return `fallback` (defaulting to `null` if omitted). When either argument is a list or matrix, both broadcast through `map_cells` just like operator operands ([[#Broadcasting]]), treating a list fallback as a row across a matrix and padding cells past shorter edges with `null`.
- **`ISERROR`, `ISERR`, and `ISNA`** return `TRUE` or `FALSE`, evaluating cell by cell across lists and matrices.
- **`ERROR.TYPE`** evaluates cell by cell across lists and matrices and returns Excel's error codes (`#DIV/0!` → 2, `#VALUE!` → 3, `#REF!` → 4, `#NAME?` → 5, `#N/A` → 7, and `#NUM!` plus Solenoid's `#DOMAIN!`, `#OVERFLOW!`, and `#CONV!` → 6), mapping unrecognized errors to 3 and non-errors to `#N/A`.

Tests: `excelFormula.test.ts` verifies `IFERROR` and `IFNA` catching formula and wired errors, `ISERROR`/`ISNA`/`ISERR` classification, cell-by-cell list broadcasting, `IFERROR(XLOOKUP(…), default)` composition, list fallback broadcasting, and `ERROR.TYPE` code mapping across matrices.

## LAMBDA

### Syntax and evaluation

`LAMBDA(p1, …, pn, body)` is a special form whose arguments are not eagerly evaluated. Calling `LAMBDA()` with no arguments returns `#VALUE!` ("LAMBDA needs a body…"). Every argument except the final body must be a bare name (`#VALUE!` "LAMBDA parameters must be plain names" otherwise), parameter names must be unique (`#NAME?` "LAMBDA parameter x appears twice"), and constant names are forbidden (`#NAME?` "e is a constant, so it can't name a LAMBDA parameter", [[C50]] lambdaBindsByName). Evaluating a LAMBDA produces a closure (`LambdaV`) capturing its parameters, body, and full defining environment so bodies can reference outer formula variables and return other lambdas. Calling a closure (`call_lambda`) clones the defining environment, binds parameter `i` to argument `i` (with missing arguments bound to `undefined`), and evaluates the body.

A lambda can be invoked in three ways:

- **Postfix application `(lambda)(args)`:** The callee must evaluate to a `LambdaValue` (`#VALUE!` "Only a LAMBDA can be called like a function" otherwise). Arguments evaluate with eta expansion, and error arguments pass into the body as values so `LAMBDA(x, IFERROR(x, 0))(NA())` evaluates to 0 (matching Excel). If the lambda declares parameters and the argument count does not match, invocation returns `#VALUE!` ("This LAMBDA takes N arguments, not M").
- **Named invocation:** A call whose raw name is bound to a lambda in the environment (a LAMBDA parameter or a λ socket in a computed column) invokes it at step 1 of the dispatch ladder.
- **Host function:** A lambda host calls it directly via `call_lambda`.

Lambdas cannot escape a formula as ordinary graph values: the top-level evaluator rejects an unapplied lambda with `#VALUE!`, and operators reject lambda operands with `#TYPE!`.

Tests: `formulaLambda.test.ts` verifies top-level refusal of unapplied lambdas, parameter validation, closure capture, inline/curried/higher-order application, arity checks, non-lambda application errors, and `#TYPE!` in operators.

### Eta expansion

Inside any argument of `MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, or `GROUPBY`, or any argument of a postfix application, a bare name that is neither bound in the environment nor a constant and resolves to a function automatically wraps into an eta lambda (a parameterless `LambdaV` whose `eta` field names the function). `call_lambda` dispatches that function and runs its result through `guard`. Hosts invoke eta lambdas with only their meaningful argument count (for example, `MAP` over one array passes one cell value without row/column indices so `SQRT` never receives extra coordinates). `MAKEARRAY` does not eta-expand because its generator expects `(row, col)`. An environment variable or parameter with the same name always takes precedence over eta expansion.

Tests: `formulaLambda.test.ts` verifies that bare function names in host slots eta-expand without creating variables, multi-array eta calls zip cell by cell, cell errors propagate locally, bound variables shadow function names, and postfix applications support eta expansion (`LAMBDA(f, f(9))(SQRT)` returns 3).

### Formula hosts

Lambda host functions accept a list, a matrix, or a scalar (treated as 1×1), treating lists as single rows. Each host requires a `LambdaValue` in its lambda slot (`#VALUE!` "{HOST} needs a LAMBDA as its last argument" otherwise) and returns `null` if an array argument is `null`. Formula hosts bind lambda parameters positionally (matching Excel):

| Host | Lambda arguments | Result |
|---|---|---|
| `MAP(a1, [a2], [a3], λ)` | `(v1, v2, v3, row, col)`: each array's cell (`null` past edges or when absent) plus 1-based indices | Matrix sized to max rows by max width (or a list when the first array is a list). |
| `BYROW(a, λ)` | `(row as a list)` | One-column table aligned beside input rows ([[D85]] columnsStayColumns). |
| `BYCOL(a, λ)` | `(column as a list)`, using `null` for short rows | List with one entry per column. |
| `REDUCE(init, a, λ)` | `(acc, value, step)` in row-major order, starting `acc` at `init` (or `null`) | Final accumulator; any cell error or error accumulator stops the fold and returns immediately. |
| `SCAN(init, a, λ)` | Same as REDUCE | Intermediate accumulators in the input's shape; once an error occurs, every remaining cell is that error. |
| `MAKEARRAY(rows, cols, λ)` | `(row, col)`, 1-based | `rows × cols` matrix (including single-column tables per [[D85]] columnsStayColumns); `null` dimension returns `null`, exceeding `MAX_GENERATED` returns `#OVERFLOW!`. |
| `GROUPBY(keys, values, λ)` | `(the group's values as a list)` | Two-column matrix `[key, result]` in first-seen key order keyed by value (`set_key`) over the shorter list's length. |

Hosts do not check lambda arity: missing parameters bind `null` and extra host arguments are ignored.

In `MAP`, `BYROW`, `BYCOL`, `SCAN`, and `MAKEARRAY`, each lambda invocation must return a single scalar value (matching Excel's `#CALC!` restriction): returning a multi-element list produces `#SHAPE!` ("{HOST}'s LAMBDA answers one value for each {cell, row, column, step}, not a list") because nested arrays past rank 2 are unsupported. A 1-element list or 1×1 table unwraps to its sole cell so patterns like `MAP(ys, LAMBDA(x, FILTER(vals, keys = "b")))` succeed when one match exists. Both `REDUCE` accumulators and `GROUPBY` group results may be lists.

Host nodes running inline formulas and formula hosts running inline `LAMBDA(…)` execute the same evaluation path over the same tagged `LambdaValue`, guaranteeing identical results ([[C17]] shareImpl).

Tests: `formulaLambda.test.ts` verifies node-formula parity for every host (MAP zipping, BYROW/BYCOL slices, row-major REDUCE/SCAN, SCAN matching Running SUM, 1-based MAKEARRAY keeping one column as a column, GROUPBY first-seen grouping and blank keys), REDUCE error short-circuiting, blank cells reaching lambdas, `#SHAPE!` on list returns, 1-cell unwrapping, and `#VALUE!` for non-lambda arguments.

### The LAMBDA node and wired lambdas

The LAMBDA node (`nodes/lambda.rs`) holds a comma-separated `params` field and a formula body `expr`. Every non-parameter variable in `expr`, plus every identifier-shaped `@name` from `atColNames`, becomes a capture input socket. The Rust body returns the lambda's text and captures, and the card wire reconstructs `{ __lambda: true, params, fn, expr, captured, descriptions }`, where `fn(...args)` compiles `compilePositional(expr, [...params, ...captures])` and passes the first `params.length` arguments followed by captured values ([[node-bodies]] § The call). Recomputes with unchanged inputs reuse the exact same object identity so downstream consumers can memoize on reference identity. Invalid, duplicate, or constant parameter names return `#NAME?` with the reason displayed on the card ("e is a constant" per [[C50]] lambdaBindsByName); unparseable bodies return `#SYNTAX!` with a syntax hint; empty bodies return `null`.

When a LAMBDA node is wired into a MAP, BYROW, BYCOL, REDUCE, SCAN, or MAKEARRAY node, binding happens by parameter name rather than position ([[C50]] lambdaBindsByName):

- Each host node exposes fixed variable names: MAP (`value`, `value2`, `value3`, `row`, `col`), BYROW and BYCOL (`values`), REDUCE and SCAN (`acc`, `value`, `step`), and MAKEARRAY (`row`, `col`). The wired lambda may declare them in any order while still carrying captured variables through.
- Declaring a parameter outside the host node's allowed names returns `#VALUE!` listing the node's valid variable names.
- A captured variable whose name matches one of the host node's built-in variables is flagged on the card as a likely missing parameter (`undeclaredConsumerVars`).
- Without a wired lambda, the host node compiles its inline formula against its fixed variables and returns `#NAME?` pointing to the LAMBDA node for any other identifier.
- REDUCE and SCAN accept a scalar on their Initial input so a wired number seeds the fold directly rather than broadcasting every step into a list.

Positional binding applies only to formula hosts; name-based binding applies to canvas host nodes. Unit propagation across host node folds is specified in [[unit-flow]].

Tests:

- `nodes/tableLambda.test.ts` verifies that the LAMBDA node emits a callable value with positional parameters, SCAN and REDUCE seed from scalar Initial sockets, undeclared host variables are flagged, hosts propagate units over lists, wired lambdas bind `acc` and `value` by name regardless of declaration order, and unrecognized parameter names return `#VALUE!` listing allowed variables.
- `nodes.rs` (solenoid-core) verifies frozen host-node test cases including wired lambdas with captures ([[node-bodies#Checks]]).
- `formulaLambda.test.ts` verifies that duplicate or constant parameter names are rejected on the LAMBDA node.

## Errors a formula answers

| Code | When |
|---|---|
| `#SYNTAX!` | The formula fails to parse (Expression and LAMBDA nodes), exceeds the maximum argument count, or omits a required setting. |
| `#NAME?` | The formula calls an unknown function, a blocked legacy spelling (naming its replacement), or a node-only verb (naming its node). |
| `#TYPE!` | The formula calls a Frame verb, orders values of incompatible types, passes a complex value to an operator or undeclared function, or uses a lambda as an operand. |
| `#SHAPE!` | A value is nested deeper than a matrix, or a matrix is passed to a whole-list native, a positional lookup without `matrixArgs`, or a function ported from Formula.js. |
| `#VALUE!` | The formula applies a non-lambda, passes the wrong lambda arity, defines invalid LAMBDA parameters or no body, returns an unapplied lambda at top level, omits a lambda in a host function, hits a Formula.js `#VALUE!`/`#NULL!`/unrecognized error, or fails an implementation's argument check. |
| `#DIV/0!` | The formula divides by zero, raises zero to a negative power, or hits an implementation's division-by-zero error. |
| `#DOMAIN!` | An operator, broadcast call, range call, or Expression's final check produces NaN, or a Formula.js function returns `#NUM!`. |
| `#OVERFLOW!` | Finite inputs produce an infinite result, or a generator exceeds `MAX_GENERATED`. |
| `#REF!` | A row or column reference appears outside a computed column, or an index exceeds bounds. |
| `#N/A` | `ERROR.TYPE` receives a non-error, a lookup finds no match, or a shape builder pads ragged edges. |
| `#CONV!` | An iterative finance function (IRR, XIRR, RATE) fails to converge. |

Function-specific argument errors (such as a negative `SQRT` input) are defined by each implementation and are omitted from this summary table, which recaps the rules tested in the sections above.

## The Expression node

`ExpressionNode` (catalog type `expression`, Rust body in `nodes/formula.rs`) is the canvas formula node. Its persisted fields are `label`, `expr`, `locked`, `castTo`, `literals` (variable name to number), `varDescriptions` (variable name to prose shown in hover tooltips and legends, never part of the formula), `varUnits` (preset input units mapping variable name to unit ID), and `varRequired` (variables without defaults that return `#SYNTAX!` "*name* is blank, and it has no default" instead of 0 when unwired and empty, used by pack presets' physical constants). Its input sockets are derived from `expr`. Each variable accepts a scalar, a list, or a matrix, never a Frame or Cube ([[C15]] matricesInFormulas); workflows needing Frames or Cubes use a Composite instead.

- **Variables (`extractVariables(expr)`):** `extractVariables(expr)` walks the AST and collects every bare `name` that is not a constant in first-appearance order without duplicates across operator operands, call arguments, application callees and arguments, and LAMBDA bodies. Function names in call position, `@` and bracket references, literals, bound LAMBDA parameters, and bare function names in eta-expanded lambda slots (arguments of `MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, `GROUPBY`, or postfix applications) are excluded. Both `MAP(x, LAMBDA(v, v*2))` and `MAP(x, SQRT)` therefore create only the single socket `x`. Unparseable formulas yield no variables.
- **Rebuilding sockets (`_rebuild()`):** `_rebuild()` recomputes the variable list, creates an `anydata` input (scalar, list, or matrix, never a Frame) for each new variable, and returns the added and removed names. The single edit entry point `applyExprChange` (`components/expressionEdit.ts`) is a no-op when `locked` is true (locked nodes are pack presets whose formula is read-only while the title remains editable); otherwise it updates `expr`, calls `_rebuild()`, prunes cables on departing sockets before removing those sockets ([[input-cable-pruning#The ordering rule]]), resizes the card, and recomputes the graph.
- **Reading inputs:** Each variable is read via `Call::read_variable`: unwired inputs use their literal value (0 when empty), whereas wired inputs pass the cable's value verbatim, including `null`, so a wired blank remains blank through evaluation. If `varUnits` declares a unit for the variable, `read_in_declared_unit` treats a bare number as already in that unit, converts compatible-dimension cells, and returns `#UNIT!` for incompatible dimensions ([[C25]] firstClassUnits). Because the error guard around every `data()` short-circuits a wired top-level `SolError` before the formula runs, `IFERROR(x, 0)` catches errors raised inside the formula and cell errors inside a wired list, but not a wired scalar error. Unit-tagged cells are stripped to base-SI magnitudes before numeric evaluation.
- **Evaluation:**
  1. If `expr` is empty, the Expression node returns `null` with no error; if `expr` fails to parse, the node returns `#SYNTAX!` carrying the syntax hint (or "The formula has a syntax error" when no hint applies), and the card displays the hint (or "Syntax error").
  2. When any input carries a unit, `expression_units` (`unit_expression.rs`) evaluates the formula and `dim_eval_with_code` (`unit_dims.rs`) computes the output dimension from the AST, input dimensions, and currency codes. Dimension errors return immediately, known dimensions tag every numeric output cell, and indeterminate dimensions drop the unit ([[unit-flow]]).
  3. Otherwise the core evaluator runs and `tag_result` normalizes every output cell (scalar, list cell, or matrix cell): `SolError` passes through, Formula.js errors map via `fx_error_to_sol`, NaN becomes `#DOMAIN!`, strings/logicals/numbers (including infinities)/complex values pass through, and everything else becomes `null`.
  4. Any body that raises an exception returns `#VALUE!` ("The formula failed to evaluate").
- **Result socket and InlineCast:** The Expression node infers its result type from the computed values ([[socket-lattice#The InlineCast]], [[D114]] dateIsAKind, [[C136]] typesKnownAfterCalc): number, date, text, or logical; mixed-kind results become untyped (the combo wildcard), empty results keep the previous run's family, and uncomputed nodes start as untyped combo. Variables read dates as dates rather than plain numbers ([[date-values]]). Without a cast, the output socket adopts the value's type (`ValueTypedSocket`, [[socket-lattice]] req. 9): tables take their family's matrix socket, all other results take their family's combo socket, downstream cables settle after the pass, and error results leave the socket unchanged ([[socket-lattice#Requirements]]). Setting the node's **InlineCast** (`castTo`: `none` by default, or `number`, `text`, `date`, `logical`) runs Cast's conversion over every cell (`inline_cast` with Cast's default separators and no format pattern), returning `#VALUE!` for cells that fail conversion, returning serials when casting dates to Number ([[C137]] datesNeverSerials), and setting the socket to the cast's family. The core helper `typed_answer` implements this for both the Expression node and the LAMBDA helper nodes (MAP, BYROW / BYCOL, REDUCE, SCAN, MAKEARRAY), whose inputs read dates the same way (so folds over dates must seed from a date rather than a plain 0).

Tests:

- `expressionMatrix.test.ts` verifies that fresh Expression nodes declare `anydata` sockets, accept matrices of every family while refusing Frames, Cubes, and other objects, broadcast and aggregate wired matrices with per-cell blanks and errors, and update or retain result socket types per [[socket-lattice#Requirements]].
- `excelFormula.test.ts` verifies that `extractVariables` collects bare names in first-appearance order while skipping functions, constants, references, and literals.
- `formulaLambda.test.ts` verifies that LAMBDA parameters and eta-expanded function names do not create input sockets.

## Static analyses

Other surfaces inspect formulas statically without evaluating them, returning empty results when a formula has a syntax error.

| Function | Returns |
|---|---|
| `extractVariables(expr)` | Bare variable names in first-appearance order, as described above. |
| `engine_formula_names` (`rows` in the core) | Every `@` and bracket reference name, excluding names bound by an enclosing LAMBDA parameter (used for computed-column dependency tracking). |
| `atColNames(expr)` | Identifier-shaped `@name` references only (used for LAMBDA node capture sockets). |
| `formulaFunctionNames()` | Every dispatchable function name. |

Tests: `excelFormula.test.ts` covers `extractVariables`, and `formulaLambda.test.ts` covers LAMBDA parameters and eta-expanded names.

## Rendering

- **LaTeX rendering (`formulaToLatex(expr)`):** `formulaToLatex(expr)` renders the AST for KaTeX and returns `null` on a syntax error. It uses KaTeX operator names (such as `\arcsin`, never `\asin`) and keeps quotes literal inside `\text{}` because KaTeX lacks `\textquotedbl`. Division renders as `\frac`, `*` as `\cdot`, `^` as superscript, comparisons as math symbols, `&` as `\mathbin{\&}`, blank slots as `\varnothing`, strings as `\text{"…"}` with LaTeX specials escaped, logicals as upright words, and references as `\text{@name}` or `\text{[Name]}`. `SQRT`, `ABS`, `POWER`, `EXP`, `PI()`, `LN`, one-argument `LOG` and `LOG10`, and trigonometric/hyperbolic functions use standard math notation; all other calls render as `\operatorname{NAME}`. Identifiers split into base and subscript at the first underscore or trailing digit run (`x2` becomes `x_2`), Greek bases map to Greek letters (`phi` becomes `\varphi`), multi-character bases render upright, and parentheses appear only where precedence requires them.
- **Step trace (`evaluateSteps(expr, vars)`):** `evaluateSteps(expr, vars)` generates one LaTeX step per operation and function call (deduplicated by rendered output) for scalar numeric formulas. It uses plain JavaScript arithmetic rather than `apply_op`, treats unbound variables and blanks as 0 and logicals as 1 or 0, and returns `null` for strings, references, postfix applications, `&`, undispatchable calls, non-finite results, or zero-step formulas. Each step formats as `operands = result` using standard unformatted number display ([[C118]] formatTravelsWithValue).

Tests: `excelFormula.test.ts` verifies `formulaToLatex` (math forms, Greek bases, subscripts, minimal parentheses, KaTeX arc names, and escaped strings) and `evaluateSteps` (ordered steps, deduplication, no steps for bare literals or percents, and unformatted number display).

## Editor support

- **Highlighting (`highlightFormula(src)`):** `highlightFormula(src)` runs a position-preserving tokenizer so every source character reaches the highlighted overlay and half-typed formulas never abort rendering. The advertised function set is re-read on every call (never cached as a module constant) because packs register after load and toggling a pack changes it. Empty argument slots whose reading is not `""` display their reading via `emptySlotReading` ([[D96]] emptySlotShowsItsValue) as a CSS ghost span in the editor (never entering editable text) and inline text in read-only views.

| Class | Token |
|---|---|
| `fx-num` | A numeric literal scanned with the lexer's rules. |
| `fx-str` | A string literal; an unterminated string highlights through to the end of the input. |
| `fx-var` | A non-constant bare name, an `@name` reference, or a bracket reference (`[…]` or `@[…]`, tokenized as one span through its matching `]` with nesting counted, or to the end if unclosed). |
| `fx-const` | A bare constant name (case-insensitive). |
| `fx-fn` | A name in call position (next non-space character is `(`) present in `advertisedFunctionNames()`. |
| `fx-frame` | A name in call position that is a Frame verb or node-only verb, highlighted in violet rather than typo red to show it is recognized on the wrong surface. |
| `fx-unknown` | Any other name in call position. |
| `fx-op`, `fx-paren`, `fx-comma` | Operators (`<>`, `<=`, `>=` matched first), parentheses, and commas. |
| `fx-err` | Any character unrecognized by the tokenizer. |

- **Autocomplete (`tokenAtCaret`, `suggestFor`):** `tokenAtCaret(src, caret)` returns the identifier ending at the caret, or `null` if it does not begin with a letter, `_`, or `λ`. `suggestFor(word, extraNames, limit = 8)` ranks the node's variables, constants, and advertised function names using `fuzzyScore` (1,000 for exact prefix + fuzzy score + 3 for variables or + 2 for constants so local variables beat function names on ties, breaking remaining ties by shorter length). Fully typed suggestions are omitted except for functions, where accepting still appends `(` and displays the hint from `signatureFor`.
- **Signatures (`formulaSignatures.ts`):** `signatureFor(name)` checks in order: `frame verb — use the {node} node` for Frame verbs, `use the {node} node` for node-only verbs, curated `FORMULA_SIGNATURES` entries, pack-declared signatures, placeholders generated from `FUNCTION_ARITY`, or `null` (never a bare argument count). Curated entries are keyed uppercase, separate parameters with ", ", wrap optional parameters in brackets, end variadic tails with `…`, and exclude blocked names. `genericSignature([min, max])` emits `arg1, arg2, [arg3]` up to max parameters, `max(min, 1)` parameters followed by `…` for variadic functions (max ≥ 255), or `""` for zero-argument functions. `signatureParams(sig)` splits signatures for the parameter bar, returning `[]` for `""` and `null` for prose redirects (containing " — " or starting with "use the "), which the bar displays as prose. Every signature (curated, pack, or generated) must agree with its function's declared arity: unbracketed parameters equal minimum arity, and total named parameters equal maximum arity unless `…` makes it variadic (LAMBDA's `parameter1, …, calculation` is exempt, and Formula.js bodies without declared arity cannot be checked).
- **Layout (`formulaLayout.ts`):** `indentFormula(src, width = 40)` formats long formulas by parenthesized structure without changing semantics and is idempotent.
  - It first joins existing lines via `flattenFormula` (removing breaks adjacent to brackets or commas, converting other breaks to single spaces, and leaving string literals untouched) and returns unchanged if the result fits within `width`.
  - Longer expressions break before top-level binary `+`, `-`, and `&`, then `*` and `/`, packing segments onto lines while they fit; wrapped lines lead with the operator and one space, with continuation lines indented one level. Unary signs (after an operator, bracket, or comma, or inside exponents like `1e-5`) are never break points.
  - Each indent level is one tab, measured as two columns (matching editor tab width) when checking line fit.
  - Any parenthesized group exceeding line width expands with one argument per line indented one level deeper and its closing parenthesis aligned with the opening line; brace arrays and empty calls never expand.
  - Every `FormulaEditor` auto-indents while typing: Enter indents by one level per unclosed bracket before the caret (`indentAt`), pressing Enter right before a closer moves the closer to its own line at its opener's indent, typing `)` or `}` on a blank line dedents to its opener's indent, and Shift+Alt+F runs full layout. Pack presets are formatted on creation (`formulaNode`), while narrow canvas cards display formulas flattened on one line (`FormulaField`) and reserve multi-line layout for the popup editor.
- **Parameter bar (`enclosingCall(src, caret)`):** `enclosingCall(src, caret)` locates the innermost named call containing the caret and its zero-based argument index, skipping string literals and counting commas only within the innermost open group so nested anonymous parentheses do not shift argument indices.

Tests:

- `formulaLayout.test.ts` verifies unchanged short formulas, preserved strings when flattening, operator break points excluding signs and exponents, one-argument-per-line call wrapping, idempotence, whitespace-only formatting of all pack presets, and `indentAt` outside strings.
- `formulaSyntax.test.ts` verifies lossless highlighting, token classification, HTML escaping, `tokenAtCaret`, `suggestFor` ranking and hints, and `enclosingCall` across strings and nested parentheses.
- `formulaSignatures.test.ts` verifies that all curated signatures reference live functions, omit bare counts, match declared arities, and round-trip through `genericSignature` and `signatureParams`.
- `frameSurfaceNames.test.ts` verifies violet highlighting and redirect hints for Frame verbs and node-only verbs.
- `emptySlots.test.ts` verifies that the highlighter renders empty-slot readings ([[D96]] emptySlotShowsItsValue).
- `formulaExtensions.test.ts` verifies that pack argument hints reach `signatureFor`.

## Computed columns

Computed-column formulas run on this same evaluator inside a row context pushed by `eval::column`. Inside that context, a bare name resolves to the entire column as a list, while `@name`, `@[Name]`, and `[@Name]` resolve to the current row's cell via the row context's `at` lookup (checking columns, then built-ins, then the enclosing LAMBDA environment, then the surface's side value per [[C22]] rowFormulaRefs). Full computed-column rules live in [[computed-columns]].

## Function notes

This section documents per-function behavior not already determined by argument routing. Because nodes and formulas call shared kernels ([[C17]] shareImpl), kernel algorithms live under *Shared kernels*, and intentional divergences from Excel or Formula.js live in [[excel-divergences]]. Omitted optional arguments take their defaults; blank arguments follow *Blank and omitted arguments*.

### Logic and choice

- **IF(test, [then], [else])** evaluates its condition through `if_test` (shared with the IF node): a blank test returns blank, nonzero numbers are true, and text (even `"TRUE"`) returns `#VALUE!` ([[C10]] socketLattice). Omitting `else` with a false test returns `FALSE`, and omitting `then` with a true test returns `TRUE`. An empty branch slot (`IF(x,,y)`) evaluates as 0 (matching Excel per [[C80]] blankArgIsExcelBlank), while a blank *value* in a branch stays blank.
- **IFS(test1, value1, …)** evaluates each test through `if_test` (matching the IFS node) and returns the value for the first true test. A blank test before any true test returns blank, an unreadable test or odd argument count returns `#VALUE!`, and no matching test returns `#N/A`.
- **CHOOSE(index, v1, …)** follows the Choose node's rules: a blank index returns `#SYNTAX!` (a required setting per [[input-roles]]), fractional indices truncate (`CHOOSE(2.7, …)` picks the second item), indices outside 1…n return `#VALUE!`, and the selected value passes through unchanged (including blank). Because CHOOSE is `inspectsNull`, blanks in unselected branches do not blank the result.
- **NAND, NOR, and XNOR** are variadic three-valued functions matching the Boolean Op node: each operand converts to a logical (nonzero numbers are true; text returns `#TYPE!`), unknowns (null) propagate via Kleene logic, and results are logicals. XNOR is true when an even number of inputs are true, and any unknown produces unknown.
- **ISCLOSE(a, b, [tolerance])** tests `|a − b| ≤ tolerance` (default 10⁻⁹) and returns blank if an operand is blank. **ISBOOLEAN** returns true only for a logical value.
- **CLAMP(x, lo, hi)** returns `#VALUE!` for non-numeric inputs. **BETWEEN(values, low, high)** (inclusive) and **IS, ISNOT, ABOVE, BELOW, ATLEAST, ATMOST(values, x)** are the Sets pack's comparison functions sharing the operator kernel (see *Scalar operators*).

Tests:

- `excelFormula.test.ts` verifies that untaken IF, IFS, and CHOOSE branches do not propagate errors and that an empty IF branch evaluates to 0.
- `noTextGuessing.test.ts` verifies that conditions refuse the text `"TRUE"`.
- `excelFunctions.test.ts` verifies that CLAMP bounds numbers and BETWEEN returns logicals, both advertised.
- `comparisonFunctions.test.ts` verifies comparison functions and BETWEEN against their nodes and operators.
- `cardsRefuseText.test.ts` verifies that NAND, NOR, and XNOR refuse text item-by-item matching the Boolean Op node.

### Math

- **ROUND, ROUNDUP, and ROUNDDOWN** call `round_digits` (`excel_functions.rs`, shared with the ROUND node). ROUND rounds half away from zero (`ROUND(-2.5, 0)` is −3, matching Excel). The digit count truncates toward zero (blank defaults to 0), and the scaled value is normalized to 15 significant digits before rounding so binary representation noise never flips a boundary (`ROUND(1.005, 2)` is 1.01, and `ROUNDUP(0.1+0.2, 1)` is 0.3).
- **POWER** shares the `^` operator and Arithmetic node's power op: `POWER(0, 0)` is 1 ([[B16]] oneFormulaSurface) and `POWER(0, -1)` is `#DIV/0!`.
- **LOG2** returns `#DOMAIN!` for x ≤ 0 (matching LN per [[C24]] arraySemantics), and **HYPOTENUSE(x, y)** returns blank if either operand is blank.
- **ERF.PRECISE and ERFC.PRECISE** are Excel's single-argument aliases and delegate directly to ERF and ERFC.
- **CONVERT** delegates to the unit system over the Convert node's unit table, accepting Excel codes or unit IDs ([[excel-divergences]]).
- **MOD and QUOTIENT** implement two distinct division conventions, matching Excel ([[C139]] mathlibLaws). MOD uses floored division so its remainder takes the divisor's sign (`MOD(-7, 3)` is 2) and satisfies `n = d·INT(n/d) + MOD(n, d)` (Lean's `Int.fmod_add_fdiv_mul`). QUOTIENT truncates toward zero (`QUOTIENT(-7, 3)` is −2) and pairs with the truncated remainder `n − d·QUOTIENT(n, d)` (`Int.tmod_add_tdiv_mul`). Consequently, `d·QUOTIENT(n, d) + MOD(n, d)` equals n only when n and d have the same sign, which both node descriptions note (both lemmas live in Lean core's `src/Init/Data/Int/DivMod/Lemmas.lean` at v4.36.0-rc2).

Tests:

- `excelFunctions.test.ts` verifies half-away-from-zero ROUND, `#DOMAIN!` errors for SQRT/LN/LOG10/SQRTPI/ASIN/ACOS/ATANH, MOD's divisor sign, ATAN2's Excel argument order, `#DIV/0!` for zero-divisor MOD and QUOTIENT, and CONVERT's unit table.
- `broadcastContract.test.ts` verifies that `0^0` equals 1.
- `properties.rs` (solenoid-core) `mod_and_quotient_keep_their_division_laws` verifies both division laws across random integers of every sign.

### Text

- **Numeric formatting:** Text functions format numbers through `number_to_text` at 15 significant digits so `(0.1+0.2) & "kg"` evaluates to `0.3kg`.
- **TEXTJOIN, CONCAT, and CONCATENATE:** In TEXTJOIN(delimiter, ignore_empty, …), only `FALSE` or 0 preserves empty strings; an empty `ignore_empty` slot evaluates as `TRUE` (matching Excel), whereas a blank value evaluates as `FALSE` (*Blank and omitted arguments*). CONCAT and TEXTJOIN take whole ranges, whereas CONCATENATE is element-wise.
- **VALUETOTEXT** implements only Excel's concise form (format 0), matching Cast to Text with no format.
- **REGEXTEST, REGEXEXTRACT, and REGEXREPLACE** accept Excel's documented optional arguments. `case_sensitivity` is 0 (case-sensitive, default, matching the Regex node's Match case button) or 1 (case-insensitive), returning `#VALUE!` otherwise. REGEXREPLACE's `occurrence` is 0 (default, all matches), n (nth match), or -n (nth from end), truncating fractions and returning `#VALUE!` on non-finite values (shared with the node via `regex_occurrence`). REGEXEXTRACT's `return_mode` is 0 (first match, default), 1 (all matches as a list), or 2 (first match's capture groups as a list).
- **SIMILARITY, LEVENSHTEIN, and FUZZYMATCH:** SIMILARITY(a, b, [method]) accepts `ratio` (default), `damerau`, `jaro_winkler` (alias `jaro`), or `levenshtein` case-insensitively with `-` and spaces mapped to `_`, returning `#DOMAIN!` otherwise. LEVENSHTEIN(a, b) returns raw edit distance. FUZZYMATCH(text, candidates, [threshold], [method]) returns the highest-scoring text candidate (default threshold 0.6) or `#N/A` if none meets the threshold.
- **PADTEXT, TRUNCATETEXT, SLUGIFY, and WRAPTEXT:** PADTEXT(text, width, [side], [fill]) defaults `side` to `right` (also accepting `left`, or `center` / `both`) and `fill` to a space. TRUNCATETEXT defaults its ellipsis to "…", SLUGIFY defaults its separator to `-`, and WRAPTEXT rejects widths below 1 with `#DOMAIN!`.
- **HASH, UUID, and Base64:** HASH(text, [algorithm]) defaults to SHA-256; it lowercases the algorithm name, strips `-`, `_`, and spaces, validates against `HASH_ALGORITHM_META` (`#DOMAIN!` otherwise), and computes lowercase hex digests over UTF-8 in `hash_ops.rs`. UUID() returns a cryptographically random v4 UUID. Base64 uses standard padded encoding over UTF-8 and passes invalid base64 through unchanged.
- **TEMPLATE(text, v0, v1, …)** supports positional placeholders only (`{0}`, `{1}`, `{0:0.00}`), rejecting named placeholders with `#NAME?` (named placeholders belong to the Template node, which creates sockets for them) and formatting numbers through TEXT with General (`@`) as the default spec.
- **Blank propagation:** Solenoid-native text functions (REVERSETEXT, UNACCENT, LINKNAME, LINKPATH, SLUGIFY, PADTEXT, TRUNCATETEXT, WRAPTEXT, SPELLNUMBER, DECODEURL, Base64 functions, HASH, and TEMPLATE) return blank for blank text inputs.

Tests:

- `formulaTier1.test.ts` verifies node-formula parity for TEXTSPLIT, TEXTAFTER, TEXTBEFORE (including blank on not-found), ENCODEURL, and REGEX functions (including capture groups, occurrence targeting, and `$n`/`${name}`/`$0`/`$$` expansions), plus FIND/SEARCH empty-needle bounds, SEARCH wildcards, and VALUE comma grouping.
- `formulaReviewFixes.test.ts` verifies that REGEXTEST's third argument is `case_sensitivity` and rejects values other than 0 or 1 with `#VALUE!`.
- `blankArgIsExcelBlank.test.ts` verifies TEXTJOIN's empty `ignore_empty` slot versus blank value.
- `excelFormula.test.ts` verifies 15-significant-digit numeric formatting in TEXTJOIN, CONCAT, and CONCATENATE.

### Dates and times

- **Shared UTC serial model:** All date functions call the date nodes' shared kernels on a single UTC serial model ([[C44]] dateSerials; see *Date kernels*), and every date function supports days before 1900 as dates ([[date-values#Days before 1900]]).
- **DATE(year, month, day):** The year is literal, and a blank day evaluates as 0 (the last day of the preceding month).
- **DAYS, DAYS360, YEARFRAC, WEEKDAY, WEEKNUM:** DAYS(end, start) is signed; DAYS360(start, end, [method]) uses European 30/360 when `method` is `TRUE`; YEARFRAC defaults its basis to 0; WEEKDAY and WEEKNUM default their return type to 1.
- **DATEDIF(start, end, unit)** rejects a start date after the end date for every unit with `#DOMAIN!` (matching Excel, whereas the Date Diff node's Days op preserves sign), and rejects unknown units with `#DOMAIN!`.
- **TODAY() and NOW():** TODAY() returns today's local calendar date as an integer serial, and NOW() returns the local wall clock with its fractional time of day. Both read the calculation pass's clock (`engineClock`, sourced from `wallClockSerial`) shared with the Today / Now node and relative date strings such as `tomorrow`, so the calendar day turns at local midnight when rollover recalculates.
- **FROMEPOCH, TOEPOCH, and DATETRUNC:** FROMEPOCH(value, [unit]) and TOEPOCH(date, [unit]) accept `s` (default) or `ms` case-insensitively and reject other units with `#DOMAIN!`. DATETRUNC(date, [unit], [ceiling]) defaults to `day` and rejects unknown units with `#DOMAIN!`.
- **TIMEZONECONVERT(datetime, from, to)** converts a datetime serial from one IANA zone's wall clock to another via the Time Zone Convert node's `convert_zone`, returning blank if any argument is blank.

Tests:

- `excelFormula.test.ts` verifies that TODAY() is a whole-day date and NOW() includes time of day, and that TEXT formats dates with date codes while passing numeric codes through.
- `excelFunctions.test.ts` verifies that YEAR, EOMONTH, and datetime extractors match the Date Part node and that date-returning functions return typed dates rather than bare serials ([[D114]] dateIsAKind).
- `formulaTier1.test.ts` verifies that YEARFRAC basis 1 uses 366 when a February 29 falls inside the span.
- The date-values test suite ([[date-values#Functions]]) and `dates_before_1900.rs` (solenoid-core) cover additional date behavior.

### Statistics

- **Shared kernels and input prep:** Statistics functions call the corresponding node kernels (Aggregate, Rank & Percentile, Correlation, Mode, Fisher). Because `prep_range_args` prepares range arguments beforehand, registrations collect numbers directly, skipping text (including numeric text per [[C10]] socketLattice) when the function does not refuse text first ([[D109]] aggregatesRefuseText) and keeping first-class infinities as the nodes do.
- **Flat Excel defaults:** Flat Excel spellings use Excel's defaults: STDEV and VAR are sample forms, PERCENTILE and QUARTILE are inclusive, MODE is single, and COVAR is population.
- **Linear regression and rank:** SLOPE, INTERCEPT, STEYX, and RSQ take Excel's argument order (known Ys first). FORECAST.LINEAR(x, known_ys, known_xs) calls the node's `linear_fit` and returns `#DIV/0!` on zero-variance Xs. PERCENTRANK(array, x, [significance]) computes the inclusive form defaulting to 3 significant digits.
- **Extended hypothesis tests:** Tests beyond Excel's four call the Hypothesis Test node's kernels: ANOVA and KRUSKAL take each group as a separate list argument (whereas the node reads matrix columns), MANNWHITNEY, WILCOXON, and KSTEST take two lists, and FISHEREXACT(a, b, c, d), PROPTEST(x1, n1, x2, n2), and BINOMTEST(k, n, p) take scalars. T.TEST(a, b, tails, type) defaults tails to 2 and returns `#DOMAIN!` if type is not 1, 2, or 3 or tails is not 1 or 2.
- **PROB and COUNTDISTINCT:** In PROB(range, probabilities, lower, [upper]), an omitted upper bound equals the lower bound. COUNTDISTINCT counts unique values by content (`set_key`), skipping blanks and returning any error in the list.
- **Distributions:** Functions absent from Formula.js (T.DIST, T.DIST.RT, T.DIST.2T, T.INV, T.INV.2T, CHISQ.DIST.RT, CHISQ.INV.RT, F.DIST.RT, F.INV.RT, GAMMA.DIST, GAMMA.INV) call the core's own kernels; all other distributions (NORM.*, CHISQ.DIST, CHISQ.INV, F.DIST, F.INV, BETA.*, LOGNORM.*, WEIBULL.DIST, EXPON.DIST, BINOM.DIST, BINOM.INV, POISSON.DIST, HYPGEOM.DIST, NEGBINOM.DIST) call the Distribution node's `dists.rs` specs with Excel's argument order mapped to value-then-parameters. Any out-of-domain parameter or x returns `#DOMAIN!` (Excel's `#NUM!`) on both surfaces ([[C24]] arraySemantics). The `cumulative` flag accepts `TRUE`, 1, `"true"`, or `"1"`. BETA.DIST and BETA.INV support Excel's optional [A, B] bounds by mapping x to `(x − A)/(B − A)`, scaling density by `1/(B − A)`, mapping quantiles back, and returning `#DOMAIN!` if B ≤ A.
- **RANDDIST(family, n, [params…])** draws n values (rounded, maximum 100,000) from a Distribution-node family by inverse CDF, providing the formula counterpart to the node's `sample` form. Family names are case-insensitive with spaces mapped to hyphens (unknown names return `#DOMAIN!` listing valid families), omitted parameters take node defaults, non-finite draws become blank, and calls are volatile like RAND (drawing a fresh stream on every evaluation whereas the node holds draws per recalculation).
- **FITDIST(sample, [family]):** FITDIST(sample) returns the name of the best-fitting family by AIC; FITDIST(sample, family) returns that family's parameters in Distribution-node order. Both `lognormal` and `exponential` are accepted spellings; unknown families return `#DOMAIN!`, and samples a family cannot fit return `#VALUE!`.
- **Regression quartet (TREND, GROWTH, LINEST, LOGEST):** TREND(known_ys, [known_xs], [new_xs], [const]) and GROWTH (exponential counterpart) fit and predict, while LINEST(known_ys, [known_xs]) returns `[slope, intercept, R²]` and LOGEST(known_ys, [known_xs]) returns `[m, b]`.
  - Pairs are prepared via `pair_present`: errors return immediately, blank-sided pairs drop, and ragged tails truncate. Omitted Xs default to 1…n and omitted new Xs default to known Xs.
  - TREND and GROWTH honor Excel's `const`: `FALSE` fits through the origin (b = 0 for TREND, b = 1 for GROWTH via least squares on ln y). LINEST and LOGEST omit `const` and `stats` until their output shapes match Excel.
  - Errors in prediction targets return immediately, blank targets drop, and text in Ys, Xs, or new Xs returns `#VALUE!` ("Known Ys need numbers", [[C10]] socketLattice).
  - Blank `known_ys` returns blank; LINEST and LOGEST with zero-variance Xs (two or more points) return `#DIV/0!` ("Known Xs have zero variance", matching the node); GROWTH and LOGEST with any y ≤ 0 return `#DOMAIN!` ("Exponential fit needs every y above 0", matching the Fit node's exponential op per [[C24]] arraySemantics); unfittable TREND or GROWTH returns `[]`.
- **INTERPOLATE** covers both modes of the Interpolate node under one name ([[#Derived names are unique]]), selected by the first argument's rank.
  - List mode (`INTERPOLATE(known_ys, known_xs, new_xs)`) requires all three arguments (`#VALUE!` otherwise), prepares pairs with `pair_present`, and evaluates linear interpolation via `interpolate` (`fns_lists.rs`). Text in `known_ys`, `known_xs`, or `new_xs` returns `#VALUE!` naming the argument ("INTERPOLATE: known_ys need numbers", [[C10]] socketLattice); query errors return immediately, blank queries stay blank in place, and scalar queries return scalars.
  - Grid mode (`INTERPOLATE(table, [xs], [ys], [forecast])`) takes a matrix first and runs [[bordered-grid-fill]], where a blank positional argument acts as an omitted 1, 2, 3 axis (like an unwired socket) and `forecast` defaults to `TRUE`.
- **FORECAST.ETS family:** FORECAST.ETS, FORECAST.ETS.CONFINT, and FORECAST.ETS.SEASONALITY call the Forecast (ETS) node's kernel (see *Signal and forecasting kernels*).

Tests:

- `excelFunctions.test.ts` verifies flat-name defaults (STDEV, VAR, MODE, PERCENTILE, QUARTILE, COVAR), RANK returning `#N/A` when absent, TRIMMEAN at 0.2 over five values trimming nothing, PERCENTRANK interpolation and truncation, and STANDARDIZE returning `#DOMAIN!` for non-positive standard deviation.
- `formulaReviewFixes.test.ts` verifies F.TEST's two-tailed p-value, T.TEST's paired/pooled/Welch selection and one-tail halving, `#DOMAIN!` on invalid type or tails, PROB's omitted upper bound, and INTERPOLATE dropping incomplete pairs and refusing text.
- `formulaTier1.test.ts` verifies FORECAST.LINEAR parity and `#DIV/0!` on zero-variance Xs, plus TREND and GROWTH with `const` set to `FALSE`.
- `rangeRouting.test.ts` verifies whole-range behavior for TREND, GROWTH, LINEST, and LOGEST (default `new_xs`, Forecast node shape matching, exponential log-scale R², `#DOMAIN!` for y ≤ 0, and dropped blank pairs).
- `distributionFormula.test.ts` verifies distribution formulas against both the Distribution node and absolute Excel examples, including BETA bounds, `#DOMAIN!` refusals, CHISQ/F/GAMMA at and below 0, RANDDIST sampling and unknown-family refusal, and infinite-count refusal in BINOM.INV and HYPGEOM.DIST.
- `formulaMatrix.test.ts` verifies that INTERPOLATE selects list vs. grid mode from the first argument's rank.
- `logicals_in_aggregates.rs` (solenoid-core) verifies that aggregates treat `TRUE` as 1 and `FALSE` as 0 whether typed or inside lists ([[D108]] aggregatesCountLogicals).

### Finance

- **Bonds, coupons, discounts, and T-bills:** COUP*, ACCRINTM, INTRATE, RECEIVED, YIELDDISC, TBILLEQ, TBILLPRICE, TBILLYIELD, PRICEMAT, YIELDMAT, DURATION, MDURATION, PRICE, YIELD, ODDFPRICE, ODDFYIELD, ODDLPRICE, and ODDLYIELD call the finance nodes' kernels in Excel's argument order. Arguments producing `#NUM!` in Excel return `#DOMAIN!` naming the violation, and only missing dates return blank ([[C24]] arraySemantics). ODDF functions take both an issue date and a first-coupon date, whereas ODDL functions take only a last-interest date.
- **IRR, MIRR, and XIRR:** IRR(values), MIRR(values, finance_rate, reinvest_rate), and XIRR(values, dates) prepare cash flows with `cash_prep` and `dated_prep`: blank cash flows become 0 and blank dates return blank. IRR and MIRR skip text among cash flows (matching Excel), whereas XNPV and XIRR return `#VALUE!` on text in cash flows or dates ([[C10]] socketLattice). Fewer than two cash flows return blank, and solver failure returns `#CONV!` noting that no internal rate of return may exist. XIRR (node and formula via `xirr` in `finance_ops.rs`) rejects any date earlier than the first date with `#DOMAIN!` (Excel's `#NUM!`) so negative exponents cannot corrupt the solver.
- **VDB** switches from declining balance to straight-line when straight-line yields a larger charge by default, or stays on declining balance throughout when `no_switch` is `TRUE` (matching Excel). `factor` defaults to 2; negative cost or salvage, non-positive life or factor, or periods violating 0 ≤ start ≤ end ≤ life return `#DOMAIN!`.
- **Return series:** LOGRETURNS, SIMPLERETURNS (`pₜ / pₜ₋₁ − 1`, preserving length with a leading blank unlike DIFF's PCTCHANGE which is one shorter), CUMRETURNS, DRAWDOWN, MAXDRAWDOWN, CAGR(list, [periods per year]), VOLATILITY(list, [periods per year]), SHARPE(list, [risk-free rate per period], [periods per year]), and SORTINO (same arguments as SHARPE) expose the Returns node's ops. Periods per year defaults to 1 and risk-free rate defaults to 0.

Tests:

- `formulaTier1.test.ts` verifies node-formula parity and `#DOMAIN!` checks for COUPNUM, COUPDAYBS (including 30/360 end-of-February handling), PRICE/YIELD round-trips, DURATION, MDURATION, and VDB (with `no_switch`).
- `excelFunctions.test.ts` verifies that cash-flow functions consume whole lists matching the nodes.
- `noTextGuessing.test.ts` verifies that XNPV and XIRR refuse text in cash flows while IRR and MIRR skip it.
- `coreLimits.test.ts` verifies that PRICE and YIELD with far maturities do not iterate over every intermediate coupon.

### Lookup and reference

- **XLOOKUP and XMATCH:** XLOOKUP(lookup, keys, values, [if_not_found], [match_mode], [search_mode]) and XMATCH(lookup, keys, [match_mode], [search_mode]) call `xmatch_index`, the XMATCH node's kernel, on Solenoid's 1-D list model.
  - `match_mode` accepts 0 (exact, default when omitted), 1 (next larger), or −1 (next smaller); wildcard mode (2) returns `#VALUE!` ("isn't supported"), and any other value returns `#VALUE!`. Approximate matches compare numeric lookups against numeric keys and text lookups against text keys case-insensitively in character-code order ([[C59]] byteStringOrder, matching Excel's sorted-text lookups); any other lookup type returns `#VALUE!`.
  - `search_mode` accepts 1 (first, default) or −1 (last); binary search (±2) returns `#VALUE!` because every search scans the full list. A blank mode argument evaluates as 0 (*Blank and omitted arguments*), which `search_mode` rejects as Excel does.
  - Both functions declare `matrixArgs` so matrices reach them whole and orientation-free 1-D vectors (1 × N or N × 1) flatten into lists, while true 2-D grids in lookup or return arrays return `#VALUE!`.
  - Array lookup values spill element-by-element (matching Excel): lists and 1 × N or N × 1 matrices spill into matching results, whereas a true 2-D grid lookup value returns `#SHAPE!`. This spill behavior is specific to the lookup family rather than general argument lifting ([[#Argument routing]]).
  - XLOOKUP requires equal lookup and return array lengths (`#VALUE!` otherwise) and returns `if_not_found` when supplied or `#N/A` on no match. XMATCH returns a 1-based position.
- **INDEX(array, [row], [col])** calls the INDEX node's shared accessor `index_into` so formulas match the node (see *Index access*).

Tests:

- `excelFunctions.test.ts` verifies exact matching, 1 × N and N × 1 lookup arrays, `#VALUE!` on 2-D grid arrays, spilling on list and 1-row lookup values, and `#SHAPE!` on 2-D grid lookup values.
- `excelFormula.test.ts` verifies case-insensitive text matching in XLOOKUP and XMATCH, plus INDEX whole-axis 0 and out-of-range `#REF!`.
- `blankArgIsExcelBlank.test.ts` verifies blank match and search mode arguments.
- `coreLimits.test.ts` verifies that multi-lookup lists index keys once, reverse search finds the last match, and text matches case-insensitively.

### Lists

- **Scalar widening and shared kernels:** List functions call the list nodes' kernels (*List kernels*). A bare scalar argument widens to a one-element list just as cabling a Number into a list socket does (`REVERSE(5)` returns `[5]`), while a blank argument becomes an empty list.
- **Declared formula overrides:** Formula names for Sets and Fill ops (`SETUNION`, `FILLVALUE`, and siblings) are declared explicitly on `SET_OP_META`, `SET_RELATION_META`, and `FILL_OP_META` because despacing their op labels would collide with other names ([[engineering#An override lives on the declaration it overrides]]).
- **Generation caps:** LINSPACE, REPEAT, GEOMETRIC, RANGE, PADLEFT, and PADRIGHT enforce caps at the formula boundary just as their nodes do: non-finite counts return `#VALUE!`, and counts above `MAX_GENERATED` return `#OVERFLOW!` ([[C17]] shareImpl, one function, one limit). Because RANGE(start, [stop], [step]) takes no count argument, it caps on implied length (`range_count`) and rejects endless walks with `#VALUE!`. FIBONACCI caps itself at 78 terms.
- **RUNNING(op, list, [window])** exposes the Running node under one name with the aggregator passed as a text argument ([[C26]] opArgDistinct): SUM, AVERAGE (or AVG), MIN, MAX, MEDIAN, PRODUCT, or STDEV (case-insensitive; any other string returns `#VALUE!` listing valid ops). A blank op or list returns blank; an omitted, blank, or 0 window is cumulative, a positive integer is a sliding window, and any other window returns `#DOMAIN!`. Under [[B11]] maximalMerge, cumulative and rolling calculations share the single Running node with no mode switch because Window alone controls the mode (0 runs from the start; N covers the last N items); reopen only if startup handling diverges in ways a single rule cannot express.
- **LENGTH and CONTAINS:** LENGTH counts every slot including blanks (requiring the whole-list route). CONTAINS(list, value) rejects matrices with `#SHAPE!`.
- **COALESCE and FILLVALUE:** COALESCE(list, fallback1, …) is variadic (matching the node's extensible Else rows) and selects the first non-blank value per position across the list and each fallback; list fallbacks extend output length, scalar numbers broadcast, and other fallbacks are ignored. FILLVALUE(list, value) replaces every blank with the given value.
- **Signal and outlier functions:** ISOUTLIER(list, [method], [threshold]) defaults to method `z` and also accepts `iqr` or `mad` (`#DOMAIN!` otherwise) with each method's default threshold. DECOMPOSE(list, period, component, [model]), SAVGOL(list, window, order), LOWESS(list, [frac]) (default 2/3), GAUSSIANSMOOTH(data, sigma), MEANSMOOTH(data, [size]), MEDIANSMOOTH(data, [size]), and FINDPEAKS(list, [height], [distance], [prominence]) (returning peak positions) call the signal kernels.
- **SHUFFLE and RANDSAMPLE:** SHUFFLE(list) is volatile, generating a fresh permutation on every evaluation (whereas the Shuffle node holds keys until recalculation). RANDSAMPLE(list, [count], [weights]) draws `count` items with replacement (defaulting blank `count` to list length), optionally weighted by non-negative per-item weights where weight 0 is never drawn. Negative counts, mismatched weight lengths (`#SHAPE!`), all-zero weights, or empty inputs return `#VALUE!` (or `#SHAPE!` for length mismatch). RANDSAMPLE is volatile like SHUFFLE, while the Shuffle node's Sample op holds draws per recalculation (`sample_with`, `fns_random.rs`).
- **SPARKLINE(range, [type])** renders a compact 80 × 20 SVG chart as a `data:image/svg+xml` string so Frame cells display it inline as an image ([[engineering#Untrusted content]]).
  - `type` accepts `line` (default, including blank), `column`, or `winloss` case-insensitively (matching the Sparkline node); unknown types return `#VALUE!` listing valid types.
  - `range` accepts a list or a matrix read row by row, skipping text, booleans, and blanks, returning the first cell error, and returning blank when no numbers exist.
  - Ranges exceeding 40 numbers are averaged into 40 equal buckets (`sparkline` in `crates/solenoid-core/src/fns_lists.rs`) so cell payloads stay compact.
  - Output uses one path (line or column in gold) or two paths (green and vermilion for win/loss) with one-decimal coordinates, embeds Default palette hex colors tagged with `class='sol-spark'`, and is dynamically repainted into the active theme palette by `CellImage` (`components/cubeCell.tsx`) via `repaintSparkline` and `SPARK_SLOTS` (matching the Sparkline node).

Tests:

- `formulaTier3.test.ts` verifies node-formula parity across list functions (REVERSE, SLICE, NTHELEMENT, INTERLEAVE, PADLEFT, PADRIGHT, DIFF, NORMALIZE, LENGTH, ARGMAX, ARGMIN, ARGSORT, WHICH, CONTAINS, weighted statistics, generators, Set and Fill families, COALESCE, RANGE, CONCATLISTS), checks RUNNING's single-name design and refusal of per-op RUNNING* names, verifies null/error preservation, scalar widening, generator caps, volatile SHUFFLE, and weighted RANDSAMPLE.
- `formulaReviewFixes.test.ts` verifies blank needle in CONTAINS, `#SYNTAX!` for blank SLICE/NTHELEMENT/PADLEFT settings, FILLVALUE filling blanks, DIFF missing neighbors, and zero-step RANGE errors.
- `dispatchThrow.test.ts` verifies that NTILE and GAUSSIANSMOOTH refuse counts exceeding allocation or loop limits.
- `sparklineFormula.test.ts` verifies SPARKLINE SVG output for line, column, and win/loss modes, type validation, error propagation, blank/text skipping, row-major matrix reading, 40-bucket capping, palette repainting, and clean CSV/frontmatter round-trips.

### Matrices and dynamic arrays

- **Shape normalization:** Matrices enter unchanged, lists enter as a single row ([[C10]] socketLattice), scalars enter as 1 × 1, and blanks remain blank.
- **COLUMNS and ROWS** share the Table Info node's shape rules: a list counts as 1 row with length columns, a scalar counts as 1 × 1, and a blank is unknown.
- **Stacks and selection:** HSTACK, VSTACK, and XSTACK(axis, …) (requiring `"v"` or `"h"`, else `#VALUE!`) share the Stack node's kernels: blank inputs drop, empty inputs return blank, and ragged edges pad with `#N/A` ([[C48]] appendLadder). CHOOSECOLS and CHOOSEROWS flatten their trailing arguments into the index list.
- **EXPAND(array, rows, [cols], [pad_with])** grows an array while keeping any axis whose target count is blank ([[input-roles]]); an omitted `pad_with` pads with blank rather than Excel's `#N/A`.
- **Linear algebra:** MMULT requires complete numeric matrices with matching inner dimensions (`#SHAPE!` otherwise). MDETERM and MINVERSE require square matrices (`#SHAPE!` otherwise); MDETERM of a singular matrix is 0 (matching Excel), while MINVERSE of a singular matrix is `#DIV/0!`, detected at any scale ([[#Matrix kernels]]). MUNIT(n) builds an n × n identity matrix.
- **DIAGONAL and OUTER:** DIAGONAL(list) matches `numpy.diag`, placing a list on the diagonal of a square matrix with 0 elsewhere (only the node offers a blank off-diagonal); although the implementation can extract a matrix diagonal, DIAGONAL does not declare `matrixArgs`, so matrix arguments return `#SHAPE!` before reaching it. OUTER(a, b) returns the outer product matrix.
- **TRACE, MATRIXRANK, NORM, SOLVE, EIGENVALUES, and EIGENVECTORS** call the Matrix Determinant, Solve, and Eigen nodes' kernels. SOLVE(A, b) requires square A with matching row count in b (`#SHAPE!`) and returns `#DIV/0!` for scale-invariant singular A; eigen functions require square symmetric matrices.
- **SPECTRUM and HISTOGRAM2D:** SPECTRUM(list, [rate]) returns the FFT node's one-sided spectrum as `[frequency, magnitude, phase]` rows. HISTOGRAM2D(xs, ys, kx, ky) returns only the ky × kx count matrix (`counts[y bin][x bin]`, matching the Histogram node's 2-D grid without separate coordinate outputs), returning blank if no finite pairs exist; it pairs samples by index, skips non-finite pairs, clamps each axis to 1–100 equal-width bins, and collapses constant axes to one bin.
- **WRAPROWS and WRAPCOLS(list, count, [pad_with]):** Blank list or count returns blank; `count` truncates via `wrap_count` (`fns_matrix.rs`, shared with Table Reshape), values below 1 return `#DOMAIN!` (Excel's `#NUM!`), and default padding is `#N/A` ([[C48]] appendLadder).
- **TOCOL and TOROW(array, [ignore], [scan_by_column]):** TOCOL stacks cells into a one-column table, while TOROW flattens them into a list (one row) ([[D85]] columnsStayColumns), making TOROW the explicit converter from tables or columns to lists. Both scan row by row unless `scan_by_column` is `TRUE`; `ignore` accepts 0 (keep all), 1 (skip blanks), 2 (skip errors), or 3 (skip both), returning `#VALUE!` for other values or non-boolean `scan_by_column`. Table Reshape's TOCOL and TOROW ops share `flatten_args` (`fns_matrix.rs`).
- **SEQUENCE(rows, [cols], [start], [step]):** One column returns a 1-D list (matching the Sequence node), while multiple columns wrap row by row. Blank rows return blank, counts truncate, negative counts return `#VALUE!`, and zero rows or columns return an empty list.
- **SORT, SORTBY, FILTER, and UNIQUE** (`crates/solenoid-core/src/shapers.rs`: `sort`, `sort_by`, `filter`, `unique`) accept lists or tables, treating a list as one row ([[D85]] columnsStayColumns) and returning a list whenever one row remains.
  - SORT(array, [sort_index], [sort_order], [by_col]) sorts rows by column `sort_index` (or columns by row `sort_index` when `by_col` is `TRUE`), returning `#VALUE!` for out-of-range indices (so a list is unchanged unless `by_col` is `TRUE`).
  - SORTBY(array, by_array1, [sort_order1], …) infers sort axis from key shape (one-column tables sort rows, rows/lists sort columns), applying keys in order with independent directions and returning `#VALUE!` for mixed orientations or mismatched lengths.
  - FILTER(array, include, [if_empty]) infers filter axis from the mask shape (column masks keep rows, row masks keep columns; mismatched length returns `#VALUE!`), returning `if_empty` if supplied when empty. Include cells evaluate through `if_test` (non-boolean text returns `#VALUE!`, blank excludes, first include error returns immediately, while data errors remain in place per [[E10]] pickVsAggregateErrors). Grids are never filtered cell-by-cell; flatten via TOCOL first ([[C49]] filterOneJob). FILTER's computed mask has no card twin because the List Filter node uses condition rows instead.
  - UNIQUE(array, [by_col], [exactly_once]) keeps first occurrences of distinct rows (or columns with `by_col`), or only singletons when `exactly_once` is `TRUE` (leaving a list unchanged without `by_col`).
  - Sort orders other than 1 or −1 return `#VALUE!`, and settings use declared input roles so blanks fall back to defaults ([[input-roles]]). Sorting uses `compare_list_cells`: numbers numerically, text by character code ([[C59]] byteStringOrder), then `FALSE` and `TRUE`, with blanks, errors, and NaN stably last in either direction.
- **Set Cell** has no formula counterpart because variadic matrix writes lack a clean formula signature. The Set Cell node extends each write from its anchor by value shape (scalar to one cell, list to a row segment, matrix to a block), applies writes in order so later writes win, and returns `#REF!` naming the overflowing axis with no clipping.
- **TAKE and DROP(array, rows, [cols])** apply signed counts per axis via `take_slice` and `drop_slice`. Because a list is one row ([[D85]] columnsStayColumns), its items are columns: `TAKE(x, , 2)` takes the first two items, `TAKE(x, 2)` returns the whole list, `DROP(x, 1)` drops the sole row, and list inputs return lists. Taking 0 rows/columns or dropping everything returns `#DOMAIN!` (Excel's `#CALC!`), while dropping 0 drops nothing. A blank row count preserves all rows (`TAKE(m,,2)`, `DROP(m,,1)`) matching Excel's blank semantics ([[C80]] blankArgIsExcelBlank); on the TAKE / DROP node, where counts cannot be left syntactically absent, 0 means "omitted" and keeps the whole axis.
- **UNIQUE, MODE.MULT, and FREQUENCY** return blank for blank arguments. FREQUENCY(data, bins) skips non-numeric bins (matching Excel), returning one count per numeric bin plus one overflow count.
- **RANDARRAY([rows], [cols], [min], [max], [integer])** defaults to 1 row, 1 column, min 0, and max 1. Counts truncate via `array_count` (`fns_random.rs`, shared with the RANDARRAY node), rejecting negatives with `#VALUE!` and returning an empty list for zero. Min > Max returns `#VALUE!` (matching Excel). Integer mode draws uniformly from integers in [Min, Max] and returns `#VALUE!` if no integer lies in the range (`rand_array_range` and `rand_array_draw` in `fns_random.rs`, mirrored by `rand_array` in `nodes/list.rs`). RANDARRAY is volatile, whereas the node holds rolls until recalculation.

Tests:

- `formulaMatrix.test.ts` verifies node-formula parity and error codes across all matrix functions (MMULT, MDETERM, MINVERSE, TRANSPOSE, MUNIT, DIAGONAL, OUTER, COLUMNS, ROWS, stacks, XSTACK, CHOOSECOLS, CHOOSEROWS, EXPAND, TOCOL, TOROW, WRAPROWS, WRAPCOLS, SEQUENCE, SORT, SORTBY, FILTER, UNIQUE, TAKE, DROP), EXPAND `#OVERFLOW!` caps, FILTER condition/error rules, INTERPOLATE grid mode, and Set Cell node writes.
- `listSortOrder.test.ts` verifies SORT character-code text ordering, mixed-type ordering with blanks/errors/NaN last, and SORTBY text keys matching the Sort node.
- `indexPosition.test.ts` verifies multi-position INDEX array arguments.
- `dispatchThrow.test.ts` verifies `#OVERFLOW!` on excessive WRAPROWS and WRAPCOLS counts.
- `generatorCaps.test.ts` verifies MAKEARRAY's shared cap and truncation.

### Criteria

Code: `excel_criteria.rs`.

The criteria family (SUMIFS, COUNTIFS, AVERAGEIFS, MINIFS, MAXIFS, COUNTIF, AVERAGEIF) and the SUMIFS node's condition rows share one criterion kernel ([[D123]] typedCriteria). Plural functions take `(values, range1, criterion1, range2, criterion2, …)` (COUNTIFS omits `values`), returning `#VALUE!` ("Criteria come in range, criterion pairs") on empty or odd range/criterion lists. Singular functions take `(range, criterion, [values])`, defaulting `values` to `range`. A bare scalar range acts as a one-cell range.

- **Typed joined criteria (`criterion_slot`):** Inside a criterion argument position, `"<op>" & value`—where the left operand is a string literal equal to `<>`, `>=`, `<=`, `=`, `>`, or `<`—evaluates into an internal typed criterion (`Eval::criterion`, `V::Crit`) that preserves `value`'s type: `">="&DATE(2026,1,1)` and `"<="&cutoff` compare as dates, and `">"&5` compares as a number. A list on the right produces a list of criteria that broadcasts across the call. Outside a criterion position, `">="&x` remains ordinary string concatenation. Joining a string value behaves like plain text criteria, so `"<>"&"ban*"` retains wildcards.
- **Preserved dates:** Criteria functions skip date-to-serial unwrapping (`date_values::ready`) so date ranges reach the kernel as dates; dates in the values range operate as days for MIN, MAX, and AVERAGE and remain refused by SUMIFS ([[date-values]]).
- **Parsing a criterion (`parse_criterion(raw, holds)`):** Using `holds` (whether the target range contains numbers, text, and dates), criteria parse in this order:
  1. Blank means "equals blank"; a logical means "equals" that logical; an error returns immediately; a number means "equals" that number; a date means "equals" that date.
  2. A typed number against a date range returns `#TYPE!` ("… is a number, and this range holds dates. Write DATE(year, month, day), or a name holding a date", including any joined operator). A date against a numeric range (or text range with no dates) returns `#TYPE!` ("A date criterion needs a range of dates…"). A typed number with an ordering operator against a text range returns `#TYPE!`.
  3. Text may begin with a comparison prefix tested in order `<>`, `>=`, `<=`, `=`, `>`, `<`. An empty remainder means blank (so `"<>"` means "not blank"). The remainder matches exact-case `TRUE` or `FALSE` as logicals.
  4. **Criterion text never parses as a date or serial:** Against a date-only range (no text), a remainder shaped like a number or date (`parse_date`, including ambiguous day-month text) returns `#TYPE!` instructing the typed joined form: `">=2026-01-06" is text, which never reads as a date. Write ">="&DATE(2026,1,6), or join ">=" to a name holding a date` (or naming `DATE(year, month, day)` for numeric remainders).
  5. Against a numeric-only range (no text), the remainder parses as a number, while a date-shaped remainder stays text (matching only `<>`). Over any other range it stays text so `COUNTIF(ids, "10")` matches text `"10"` ([[B17]] typedValueModel). An ordering prefix with a numeric-shaped remainder over a text range returns `#TYPE!` instead of doing alphabetical ordering (preventing `"9"` from passing `>15`).
  6. Remaining strings parse as text criteria; with `=`, `<>`, or no prefix, `*` and `?` act as wildcards and `~` escapes the next character.
- **Matching a cell (`criterion_matches`):** Error cells never match. Blank criteria match blank cells (null or empty text) and "not blank" matches everything else; otherwise blank cells match only `<>`. Logical criteria match only logical cells, number criteria match only number cells, and date criteria match only date cells (text never coerces to a number per [[B17]] typedValueModel, so non-matching types satisfy only `<>`, and logicals match neither numbers nor dates). Text compares case-insensitively (wildcards match the entire cell; ordering prefixes compare lowercased strings by code point via `compare_strings` per [[C45]] excelComparisons), unless `match_case` is enabled (the SUMIFS node's Match case option), which compares text and wildcards case-sensitively.
- **The SUMIFS node** (`sum_ifs_over`, `nodes/verbs.rs`) evaluates each condition row through `card_criterion`, pairing its op (`eq` … `lte`) with its value just like `">"&value` over the column (keeping Date columns as dates). Wired values pass unchanged; typed values parse according to the column type ([[C10]] socketLattice: numbers in Number columns, `parse_date` in Date columns, `TRUE`/`FALSE` in Logical columns; unparseable text stays text, so typing `60` in a Date column triggers the `#TYPE!` refusal). Typed text in a String column stays literal and never merges with its op (so `<` with `=x` compares `< "=x"`). Is blank and Not blank map to `=` and `<>` blank, while Contains, Starts with, and Ends with use the Filter node's text matcher (`compile_filter`).
- **Aggregating (`criteria_aggregate(kind, values, pairs)`):** Ranges and `values` zip to the shortest length, including rows matching every criterion. An error in a matched value cell returns immediately (matching Excel). Only finite numbers and dates (by day) contribute to values; text (including numeric text) is ignored. COUNT returns matched row count, SUM of no matches returns 0, AVERAGE of no matches returns blank, and MIN/MAX of no matches return 0 (matching Excel). Sorted-run and tally fast paths safely index numbers and dates together because step 2 prevents numeric criteria on date ranges and date criteria on numeric ranges.

Tests:

- `criteriaFamily.test.ts` verifies wildcards, `~` escapes, text comparisons and `<>`, date-shaped text over numbers, all criteria functions, blank/numeric/error matching, node-formula parity, numeric-text refusal/ignoring, typed joined criteria (dates, wired names, lists), refused date/serial text and cross-type criteria, and SUMIFS node parity across typed/wired dates, case sensitivity, wildcards, and blank tests.
- `excelFormula.test.ts` verifies that COUNTIF and AVERAGEIF ignore numeric-text ranges and that COUNTIF consumes whole ranges.

### Deliberate differences from Excel

Every intentional difference between Solenoid and Excel, together with its rationale and tests (`formulaDivergence.test.ts` and Excel verification checks), is documented in [[excel-divergences#Deliberate differences from Excel]].

## Shared kernels

Nodes and formulas call the same Rust kernels so both surfaces produce identical results. Each kernel below is identified by its Rust function name where one exists, or by the formula function whose dispatch arm implements it, grouped by core source file ([[C17]] shareImpl, [[engineering#The formula path is graph-free]]). Kernels never import the graph model; any data needed from a graph-aware module is passed as an argument. Kernels accept plain values and return a result value, `null` for "no result" (displayed as blank), or a `SolError` for a domain failure, while each caller (node or formula) prepares inputs and tags surface-specific failures.

Every formula sharing a node kernel is verified directly against its node rather than against an independent expectation: the function must resolve and return the same values and error codes as its node for identical inputs. Functions whose surfaces intentionally use different clocks (SHUFFLE, RANDARRAY, and RANDDIST redraw on every formula evaluation whereas their nodes hold a draw per recalculation) are verified by output shape instead.

Tests:

- `cardFormulaTwins.test.ts` checks that every node marked `parity: true` in the catalog matches its formula twin with inputs mapped to arguments in order (identical values and error codes, while messages may differ), and verifies that every excluded pair names an existing node and its reason.
- `formulaTier1.test.ts`, `formulaTier3.test.ts`, `formulaMatrix.test.ts`, `formulaLambda.test.ts`, `formulaComplex.test.ts`, `distributionFormula.test.ts`, `nodes/dateParity.test.ts`, and `nodes/financeIterative.test.ts` test each function family against its corresponding nodes.

### List kernels

Code: `fns_lists.rs`, `nodes/list.rs`; additional kernels live in `fns_matrix.rs`, `fns_complex.rs`, `shapers.rs`, and `nodes/stats.rs`.

A `Cell` holds a number, `null`, or a `SolError`, and `first_error` returns the first `SolError` in a list. Two policies govern list kernels: a **position-preserving** op keeps each `null` in place and carries cell errors along in place, while a **reduction** (a statistic or whole-list scale) returns the first error in the list and skips `null` entries.

**Shape: list in, list out** (position-preserving unless noted)

| Kernel | Behavior |
|---|---|
| `SLICE(arr, start, end?)` | Slices 1-based and inclusively, matching the Slice node's Start and End fields; an omitted `end` runs to the end of the list. |
| `nth_element(arr, n)` | Takes every nth element starting from the first; `n` rounds and clamps to at least 1, so 1 is the identity. |
| `interleave(a, b)` | Alternates elements from `a` and `b`, padding the shorter list with `null` to match the longer list's length so alternation stays aligned and no tail elements drop. |
| `pad_list(arr, n, fill, dir)` | Pads to length `round(n)` on the right or left; a list already at least that long returns unchanged. |
| DIFF | Computes successive differences, one element shorter than the input; a missing neighbor makes that difference `null`, errors propagate into touched differences, and text yields `#VALUE!` in place. On a grid, `DIFF(data, [by_col])` runs down columns or across rows when `by_col` is `TRUE` (matching numpy `diff` along axis 0 or 1 via `along` in `grid_filters.rs`); on a list `by_col` is ignored. |
| PCTCHANGE | Computes `(x[i] − x[i−1]) / x[i−1]`, one element shorter; missing neighbors yield `null`, a zero base yields `#DIV/0!`, errors and text follow DIFF, and grid `by_col` follows DIFF. |
| NORMALIZE | Rescales finite numbers to 0–1 using the list's own min and max (returning all zeros for a flat list); the scale is a reduction, and non-finite cells stay `null` in place. |
| ZSCORE | Computes `(x − mean) / sd` using population standard deviation (all zeros for a flat list), following NORMALIZE's policy. |
| `SHIFT(arr, k, wrap)` | Shifts each element `round(k)` positions later (negative shifts earlier); vacated slots become `null`, or wrap around from the opposite end when `wrap` is true (like `numpy.roll`). |
| `bin_index(arr, breaks, rightInclusive)` | Counts how many sorted breakpoints lie at or below each value (0 below the first break, producing bins 0 through n for n breaks); edges belong to the upper bin (`numpy.digitize`), or strictly below when right-inclusive (pandas `qcut`). Errors pass through and other non-numbers become `null`. |
| `combinations_of(arr, k, kind)` | Generates every k-length combination (unordered) or permutation (ordered), one row each; k < 0 returns `#VALUE!`, k > length returns `[]`, and counts (computed multiplicatively to prevent factorial overflow) above 10,000 return `#OVERFLOW!`. |
| `GRIDDATA(xs, ys, zs, grid_xs, grid_ys, [method])` | Interpolates scattered points onto a grid (one column per grid x, one row per grid y): `idw` (default) weights points by 1 / d² (returning exact z at a point's coordinates) and `nearest` selects the nearest point's z (first on a tie, matching scipy `griddata`). Points missing x, y, or z drop; text or zero valid points return `#VALUE!` (`griddata`, `grid_filters.rs`; Interpolate's Points mode). |
| `CONNECTEDREGIONS(data, [diagonal])` | Labels contiguous patches of nonzero numbers 1, 2, 3… in reading order with 0 between them (matching scipy `ndimage.label`), using 4-connectivity or 8-connectivity with `diagonal`. Blanks stay blank and separate regions; errors return immediately and text returns `#VALUE!` (`connected_regions`, `grid_filters.rs`; Connected Regions node). |
| `FINDPEAKS(grid, [height])` | On a grid, returns `[row, column]` pairs in reading order for cells strictly above all neighbors (up to eight) and at least `height`, treating blanks as neither peaks nor neighbors; distance and prominence apply only to lists and return `#VALUE!` on a grid (`peaks_2d`, `grid_filters.rs`; Find Peaks' Grid mode). |
| `SVD(matrix)` | Computes singular values in descending order as square roots of AᵀA's eigenvalues via the symmetric Jacobi solver, matching numpy `linalg.svd(compute_uv=False)` to 1e-9 (Eigen node's SVD op, which also returns right singular vectors). |
| `PINV(matrix)` | Computes the Moore–Penrose pseudo-inverse V Σ⁺ Uᵀ from the same decomposition, treating singular values below 10⁻⁶ of the largest as zero (coarser than numpy's 1e-15 cutoff because of this decomposition path; MDETERM node's PINV op). |
| `KRON(a, b)` | Computes the Kronecker block product of `a` and `b` (matching numpy `kron`), returning `#OVERFLOW!` above 1,000,000 cells (MMULT node's KRON op). |
| `ROT90(matrix, [turns])` | Rotates counterclockwise by `turns` quarter-turns (default 1; negative rotates clockwise, matching numpy `rot90`), treating a list as one row (TRANSPOSE node's Rotate op). `REVERSE(data, [by_col])` on a grid reverses row order or each row with `by_col` (matching numpy `flipud` and `fliplr`; REVERSE's Grid mode). |
| `LAPLACIAN(data)` | Sums second differences `[1, −2, 1]` across each axis with reflect padding (matching scipy `ndimage.laplace`) and preserves input shape; a blank in a cell's neighborhood blanks that cell, errors return immediately, and text returns `#VALUE!` (`laplacian`, `grid_filters.rs`; DIFF's ∇² op). |
| `GRADIENT(data, [by_col])` | Computes central differences inside and one-sided differences at boundaries with matching length; missing neighbors yield `null`, fewer than two cells yield all `null`, errors return immediately, and text returns `#VALUE!`. Grids accept `by_col` like DIFF, so numpy `gradient`'s two arrays are `GRADIENT(data)` and `GRADIENT(data, TRUE)`. |
| `EWMA(arr, alpha)` | Computes `y[0] = x[0]` and `y[i] = α·x[i] + (1 − α)·y[i−1]`, carrying the previous value forward across blanks (`null` before the first number). Alpha outside (0, 1] returns `#DOMAIN!` (matching pandas rather than silently clamping), and errors return immediately. |
| `TRAPZ(data, dx, [dy])` | Computes trapezoidal area with uniform spacing `dx` (returning `#VALUE!` on any gap or non-number and 0 for fewer than two points). On a grid, it integrates rows at `dx` and column totals at `dy` (matching `numpy.trapz` along each axis, returning 0 for a one-row or one-column grid; formulas flatten one-row/one-column tables to lists first). Passing `dy` with a list returns `#VALUE!` (`trapz_grid`, `grid_filters.rs`). |
| `CONVOLVE(a, b, [shape])` | Computes linear convolution of two lists or grids (treating a list beside a grid as one row, matching `scipy.signal.convolve`): `full` (default) returns all overlaps (`a + b − 1` per axis), `same` returns the central slice matching `a`, and `valid` returns only full overlaps (`#SHAPE!` if neither fits inside the other). Blanks count as 0, text returns `#VALUE!`, signals validate before shape (invalid shapes return `#VALUE!`), empty operands return `[]`, and exceeding 100 million multiplications returns `#DOMAIN!` (`convolve`, `grid_filters.rs`). |
| RLE | Encodes consecutive runs of equal values (compared via `set_key`) into `[value, count]` rows. |
| `cross_product(a, b)` | Computes the 3-D cross product of each side's present numbers, requiring exactly three numbers per side (`#SHAPE!` otherwise). |
| `polyfit_eval(xs, ys, degree)` | Fits a least-squares polynomial of degree `degree` via Gaussian elimination with partial pivoting (pivots below 10⁻¹² return `#SOLVE!`) over pairs where both x and y are present so blanks never shift alignment, then evaluates at each present x (missing x stays `null`). No valid pairs returns all `null`, and fewer than `degree + 1` points returns `#VALUE!`. |
| `running(op, arr, window)` | Computes one aggregate per cell over the trailing window ending at that cell for `sum`, `avg`, `min`, `max`, `median`, `product`, or `stdev` (sample). A `null` or `< 1` window accumulates from the start; otherwise the window slides over the last `round(window)` cells (running short near the start). An error inside the window becomes that cell's result (propagating to all subsequent cells in cumulative mode). Nulls are skipped; empty windows return 0 for `sum` and `null` otherwise, and `stdev` of fewer than two numbers returns `null`. |

**Find: list in, scalar or positions out**

| Kernel | Behavior |
|---|---|
| `ARGSORT(arr, desc)` | Returns 1-based indices that sort the numbers stably on ties; blank, error, and non-numeric cells sort last in either direction in their original order. |
| WHICH | Returns 1-based positions of truthy cells (`TRUE`, nonzero finite numbers, or non-empty text), ignoring blanks and errors. |
| `arg_min_max` | Returns the 1-based position of the first maximum or minimum under the reduction policy, or `null` when no numbers exist. `ARG_LIST_OPS` (`argsort`, `argsort_desc`, `which`) return a list, so the node's output retypes between number and list. |
| `lookup_eq` | Implements Excel lookup equality: strings compare case-insensitively (use EXACT for case-sensitive checks) and all other values compare with `===`. |
| `xmatch_index(lookup, keys, matchMode, searchMode)` | Backs the XMATCH node and the XMATCH and XLOOKUP formulas, returning the 0-based index of the matching key or −1. Null and error keys never match so unpicked errors cannot poison a lookup. `searchMode: "last"` scans from the end to control which duplicate wins. Approximate modes (`next_larger`, `next_smaller`) require a finite numeric lookup (`#VALUE!` otherwise), skip non-numeric keys, return exact matches immediately, and otherwise pick the closest key above or below (first in scan order on ties), mirroring `lookup_row_index` (`frame_fns.rs`). |
| `contains` (`nodes/list.rs`) | Tests value membership via `set_key` (see Sets below) and returns a boolean; blank and error cells are never members. |

**Weighted statistics:** `weighted` (WAVG, WVAR, WSTDEV) pairs values and weights by position, skips pairs missing either side, and returns the first error in either list. Empty values, fewer weights than values, no surviving pairs, zero total weight, or non-finite results return `null`. `wavg` computes `Σw·x / Σw`, `wvar` computes reliability-weighted variance `Σw·(x − μ)² / (Σw − Σw²/Σw)` (returning `null` when the denominator is non-positive), and `wstdev` takes its square root.

**Build: scalars in, list out.** These kernels are uncapped internally; each surface enforces `MAX_GENERATED` (1,000,000) at its own boundary and returns `#OVERFLOW!` above it rather than truncating silently.

- LINSPACE(start, end, count) returns `round(count)` evenly spaced points including both endpoints, returning `[]` for 0 or fewer and `[start]` for 1.
- `REPEAT(value, count)`, GEOMETRIC(start, ratio, count) (`start·ratioⁱ`), and the Series node's sequence `(count, start, step)` (`start + i·step`, count floored) build standard sequences.
- FIBONACCI(count) generates 1, 1, 2, 3, … and caps at 78 terms because F79 exceeds 2⁵³ and loses integer precision.
- `range_count(start, stop, step)` and RANGE generate the inclusive interval `[start, stop]` spaced by `step` so the series ends on Stop, unlike `numpy.arange` ([[C110]] rangeIncludesStop; documented in the Range op description). An unset stop produces an empty series (count 0), not a blank. A zero step yields one value if start equals stop and an infinite count otherwise; `range_count` computes `floor((stop − start)/step + 10⁻⁹) + 1` (at least 0) so callers can enforce the cap. Each element evaluates `start + i·step` directly (never accumulated), snapping the final value onto Stop when within `|step|·10⁻⁹` so 0 to 1 by 0.1 lands on 1.
- `concat_lists` concatenates lists end-to-end in 1-D, skipping missing lists.

**Sets:** Every set operation, deduplication, tally, and membership check compares values by content rather than object identity so equal values from different nodes match. `set_key` encodes complex numbers as canonical strings and leaves primitives unchanged; blank and error cells match nothing and are never members. Keying through `set_key` prevents JavaScript `Set` and `Map` from comparing tagged objects like complex numbers by reference ([[value-semantics#The value grammar]]).

- `set_operation(op, a, b)` (`union`, `intersect`, `difference`, `symdiff`) returns deduplicated values in first-seen order (like UNIQUE) with blanks dropped. Because error cells match nothing, `union`, `difference`, and `symdiff` pass them through in place while `intersect` drops them.
- The set relations (`nodes/list.rs`: `equal`, `subset`, `superset`, `disjoint`) compare member sets using standard set theory (the empty set is a subset of every set, disjoint from every set, and equal to itself).

**Fill and Coalesce** (`fill_list`) provide explicit opt-in replacement for missing values:

- `constant` replaces every gap with a supplied value, `ffill` carries the previous value forward (leaving leading gaps `null`), and `bfill` carries the next value backward (leaving trailing gaps `null`).
- `mean`, `median`, and `mode` fill gaps with that statistic over present finite numbers (`impute_stat`), leaving gaps `null` if no finite numbers exist (the mode is the first value reaching the highest frequency).
- `interpolate` fills interior gaps linearly between finite neighbors, leaving leading/trailing runs and error-bounded gaps `null`.
- `drop` removes missing cells.
- `coalesce` picks, at each position, the first non-missing value from the primary list followed by each fallback in order; a list fallback extends output length, a bare number broadcasts without extending, and a `null` fallback contributes nothing.

**Shuffle:** `shuffle(arr, keys)` sorts by caller-supplied keys so volatility remains with the caller (the Shuffle node caches keys until recalculation whereas the SHUFFLE formula draws fresh keys on each evaluation). Weighted shuffles compute `weighted_shuffle_key` (`nodes/list.rs`) as `−ln(u)/w` with `u` clamped inside (0, 1); ascending sort yields Efraimidis–Spirakis weighted sampling where first-place probability is proportional to weight, and non-positive or non-finite weights receive an infinite key so they sink to the end.

**Array-returning core ([[C15]] matricesInFormulas):**

- `unique` deduplicates by value in first-seen order while keeping every error cell so error counts remain deterministic.
- `sort_numeric(arr, desc)` performs stable numeric sorting with `null` and error cells placed last in both directions (preventing `null` from sorting as 0).
- SORTBY's `(arr, by, desc)` reorders `arr` by parallel numeric keys, padding ragged lengths with `null` and stably sending `null` or error keys to the tail in either direction.
- `take_slice` and `drop_slice` take signed counts (positive from start, negative from end, 0 as identity), shared across 1-D nodes, 2-D per-axis nodes, and formulas.
- FILTER's `(arr, mask)` retains cells whose mask evaluates truthy via `if_test` (`TRUE` or nonzero number; text yields `#VALUE!`), returning any error in the mask; callers validate matching sizes.
- `mode_mult` returns all values tied for the highest frequency (at least 2) in first-seen order keyed by value, ignoring blanks, returning errors immediately, and returning `[]` when no value repeats.
- `frequency_bins(data, bins)` counts values in each sorted interval `(previous bin, bin]`, reports counts in the input bins' order, and appends one overflow count above the largest bin, returning errors in either list immediately.
- `ntile(arr, n)` assigns position-preserving quantile buckets 1 to n with right-inclusive PERCENTILE.INC edges at k/n (matching pandas `qcut`, placing edge values in the lower bucket); n < 1 returns `#VALUE!`.
- `outlier_flags(arr, method, threshold)` flags outliers using `z` (`|x − mean| / sd > t`, sample sd, default 3), `iqr` (outside `Q1 − t·IQR` to `Q3 + t·IQR`, default 1.5), or `mad` (`|0.6745·(x − median) / MAD| > t`, default 3.5). Blanks remain `null`, errors pass through, and fewer than three numbers or zero spread flag all `FALSE`.
- `fft_real` (`fns_lists.rs`) computes the discrete Fourier transform of any real list as `{ re, im }`, using iterative radix-2 Cooley–Tukey for power-of-two lengths and Bluestein's chirp-z over a power-of-two FFT of size at least 2n − 1 for all other lengths so zero-padding never distorts the result.
- `spectrum` (`fns_lists.rs`, backing SPECTRUM and the Spectrum node) computes the one-sided amplitude spectrum for bins 0 to ⌊n/2⌋ with frequency `k·rate/n`, phase in radians, and magnitudes scaled by 2/n (1/n at DC and at even-length Nyquist) so a pure sine of amplitude A reports amplitude A. Blanks in the signal count as 0, text returns `#VALUE!` ([[C10]] socketLattice), and any signal error or rate error returns immediately.

Tests:

- `formulaTier3.test.ts` verifies node-formula parity across list functions over shared kernels, including in-place `null` and error preservation.
- `formulaReviewFixes.test.ts` checks DIFF missing neighbors, SERIESSUM blank coefficients in place, and INTERPOLATE dropping incomplete pairs.
- `formulaMatrix.test.ts` verifies UNIQUE, SORT, and SORTBY with blanks last, TAKE and DROP across ranks, FILTER masks, whole-list MODE.MULT and FREQUENCY, and RANDARRAY shape.
- `nodes/pythonRGap.test.ts` verifies NTILE equal-count buckets (with blanks and errors preserved), Bin node quantile parity, and ISOUTLIER's z, IQR, and MAD rules on both surfaces.

### Statistics kernels

Code: `excel_functions.rs`, `fns_stats.rs`.

The Aggregate, Rank & Percentile, Correlation, Mode, Fisher, and Hypothesis Test nodes share these kernels with the statistics formulas. Callers pass already-prepared numbers (errors propagated, blanks skipped). Returning `null` indicates insufficient data to compute the statistic (too few points or zero spread, displayed as blank per [[C24]] arraySemantics), while a `SolError` indicates a domain failure.

**`aggregate(op, nums)`** implements the Aggregate node's reducers:

- Empty inputs return identities for `sum` (0), `count` (0), and `product` (1), and `null` for all other ops.
- Sample `stdev` and `var_s` of a single value return `#DIV/0!` (matching Excel); `stdev_p` and `var_p` compute population forms.
- Sample-adjusted `skew` requires 3 values, `skew_p` requires 2, and sample-adjusted `kurt` requires 4; smaller samples or zero spread return `null`.
- `geomean` and `harmean` return `#DOMAIN!` if any value is ≤ 0.
- `countdistinct` counts distinct numbers; `sumsq`, `devsq`, and `avedev` match Excel.
- Solenoid-only reducers are `ptp` (max − min), `iqr` (Q3 − Q1 via PERCENTILE.INC), `mad` (unscaled median absolute deviation, matching scipy rather than R's 1.4826-scaled `mad`), `sem` (sample sd / √n, `null` below 2), `cv` (sample sd / mean, `null` below 2, `#DIV/0!` for zero mean), and `rms`.

**Percentiles and ranks:**

- `percentile_of(sorted, p, exc)` linearly interpolates a sorted list at index `p·(n − 1)` (inclusive) or `p·(n + 1) − 1` (exclusive).
- `percentile` enforces Excel domains: INC requires 0 ≤ p ≤ 1 and EXC requires 1/(n + 1) ≤ p ≤ n/(n + 1), returning `#DOMAIN!` (Excel's `#NUM!`) outside and `null` for an empty list.
- `quartile` evaluates `percentile` at `trunc(q)/4`, returning `#DOMAIN!` if truncated q falls outside 0–4; INC 0 and 4 return min and max, while EXC refuses 0 and 4 (and may refuse interior quartiles at small n).
- `nth_extreme` implements LARGE and SMALL (1-based), truncating fractional k in ascending index order (matching Excel, so SMALL with 2.5 picks the 2nd smallest and LARGE with 2.5 picks the 3rd largest); k < 1 returns `#DOMAIN!`, non-numeric k returns `#VALUE!` ([[C24]] arraySemantics), and k past the count returns `null`.

**Correlation and regression** operate on pre-paired numbers (blank pairs already removed) over the shorter list's length:

- `pearson` (CORREL, and RSQ with `rsq`) returns `null` for fewer than two pairs and `#DIV/0!` for zero variance in either list.
- `average_ranks` assigns tied values their mean rank, and `spearman` runs Pearson over those ranks.
- `kendall_tau` computes tie-corrected τ-b in O(n²) and returns `#DIV/0!` when a list is all ties.
- `covariance` (COVARIANCE.P, and COVARIANCE.S with `sample`) returns `null` for fewer than two pairs.
- `regression` (SLOPE, INTERCEPT, STEYX) computes the least-squares line, returning `null` for fewer than two pairs (fewer than three for STEYX's n − 2 denominator) and `#DIV/0!` for zero X variance.

**Mode and Fisher:** `mode_single` implements Excel's MODE and MODE.SNGL, returning the most frequent value (first occurring on ties) or `null` when empty. The Mode node (`mode`, `nodes/stats.rs`, built on MODE.MULT) returns a single number for a unique mode or all tied modes sorted ascending. `fisher` computes `atanh` on (−1, 1) (`#DOMAIN!` outside), and its inverse computes `tanh`.

**Hypothesis tests beyond Excel's four:** Each kernel returns a two-sided p-value (or upper tail of F or χ² for ANOVA and Kruskal–Wallis) and returns `null` when data cannot support the test (too few points, zero variance, or an empty group), following R and scipy where they agree.

| Kernel | Test |
|---|---|
| `anova_p(groups)` | Computes one-way ANOVA over non-empty groups (requiring at least two groups and more values than groups); zero within-group spread returns 0, or `null` if between-group spread is also zero. |
| `mann_whitney_p(a, b)` | Computes Mann–Whitney U (Wilcoxon rank-sum) via normal approximation with tie and continuity corrections (matching R's `wilcox.test` for larger samples and scipy's asymptotic `mannwhitneyu` with continuity). |
| `wilcoxon_p(a, b)` | Computes Wilcoxon signed-rank on paired differences after dropping zero differences, using normal approximation with tie and continuity corrections. |
| `kruskal_p(groups)` | Computes tie-corrected Kruskal–Wallis H against the χ² upper tail with k − 1 degrees of freedom (requiring at least two groups and three values). |
| `fisher_exact_p(a, b, c, d)` | Computes Fisher's exact test on the 2×2 table `[[a, b], [c, d]]` by summing all table probabilities no larger than the observed probability (within 10⁻⁷ relative tolerance); cells round, and negative, non-finite, or all-zero tables return `null`. |
| `ks_two_sample_p(a, b)` | Computes the exact two-sample Kolmogorov–Smirnov test as the probability that a random interleaving keeps every ECDF gap below observed D, tracking D as the integer `|i·n₂ − j·n₁|` via O(n₁·n₂) lattice-path counting without asymptotic approximation (D = 0 returns 1). |
| `two_proportion_p(x1, n1, x2, n2)` | Computes the two-proportion z-test with pooled standard error and no continuity correction (matching statsmodels `proportions_ztest` and R `prop.test(correct = FALSE)`); zero standard error returns 0, or `null` when proportions are equal. |
| `binom_test_p(k, n, p0)` | Computes the exact binomial test by summing all outcome probabilities no larger than the observed one; p₀ of 0 or 1 returns 1 when k matches and 0 otherwise. |

Tests:

- `rangeRouting.test.ts` checks that degenerate inputs return blank, `#DIV/0!`, or `#DOMAIN!` matching the nodes rather than bare NaN.
- `excelFunctions.test.ts` verifies that RANK, TRIMMEAN, and PERCENTRANK match Excel and the Rank & Percentile node.
- `formulaReviewFixes.test.ts` verifies `t_test_p`'s three kinds and tails, F.TEST's p-value, and PROB's pairing.
- `nodes/pythonRGap.test.ts` verifies that the ANOVA p-value matches `scipy.stats.f_oneway`.

### Numeric kernels

Code: `dists.rs`; `iterMin`, `iterMax`, and `stdNormCDF` in `nodes/mathUtils.ts` for the canvas.

- **Safe extrema:** `iterMin` and `iterMax` find the minimum and maximum over any iterable, returning `Infinity` and `-Infinity` for empty input (matching `Math.min()`). Callers must use these on user data rather than `Math.min(...arr)`, which throws `RangeError` past roughly 125,000 elements.
- **Special functions:**
  - `ln_gamma` implements the Lanczos approximation (g = 7) with the reflection formula below 0.5, returning `Infinity` at or below 0.
  - `regularized_gamma(a, x)` computes P(a, x) via series expansion for x < a + 1 and a Lentz continued fraction otherwise.
  - `regularized_beta(x, a, b)` computes Iₓ(a, b) via a Lentz continued fraction, using `Iₓ(a, b) = 1 − I₁₋ₓ(b, a)` to stay in the convergent region. Both regularized functions return NaN for out-of-domain arguments.
- **Normal distribution and inversion:**
  - `stdNormCDF` (used by Monte Carlo's uniform draw and mirrored in the Rust core) implements W. J. Cody's rational Chebyshev algorithm (ACM TOMS 715, matching R's `pnorm`): three ranges, double-precision relative error, exact 0.5 at 0, and accurate tails where erf-based forms underflow.
  - `norm_s_inv` uses Peter Acklam's rational approximation (error below 1.15 × 10⁻⁹) refined with one Halley step against the CDF for full precision.
  - `bisection_inv(cdf, p, lo, hi)` inverts a non-decreasing CDF on [lo, hi] by bisection (up to 200 steps to 10⁻¹⁰), returning `lo` when p ≤ 0 and `hi` when p ≥ 1.
- **Continuous distributions:** The Distribution node and formulas share `t_cdf` (via the incomplete beta), `t_pdf`, `chi_sq_cdf`, `f_cdf`, `gamma_cdf`, and `gamma_pdf` with a scale parameter (Excel's β), filling the gaps Formula.js lacked. The CDFs and gamma PDF return 0 at or below the origin, and the CDFs back every inverse form through `bisection_inv`.
- **Fits and interpolation:**
  - `linear_fit(xs, ys, with_r2)` (`fns_matrix.rs`) computes the least-squares line over the shorter list's length, returning null for fewer than two points or zero X variance so each surface applies its own error code. Enabling `with_r2` adds R², which is 0 when Y has zero variance.
  - `exp_fit` fits `y = b·mˣ` by least squares on ln y and returns null if any y ≤ 0 or the log fit is undefined; `exp_fit_r2` adds R² on the log scale (matching Excel's LOGEST with stats).
  - `interpolate` (`fns_lists.rs`, list mode) performs piecewise-linear interpolation over pairs sorted by x (using the shorter list's length). Queries past either endpoint clamp to the endpoint value, NaN queries stay NaN, empty pair sets return NaN everywhere, and duplicate x values have zero step weight between them.
  - `pair_present(xs, ys)` enforces the paired policy: the first error cell in either list returns immediately, pairs with a null on either side drop, and any extra tail on the longer list is truncated.
  - `grid_axes` and `fill_grid` back the Interpolate node's grid mode and INTERPOLATE's matrix form (see [[bordered-grid-fill]]).
- **Hypothesis tests and probabilities:**
  - `t_test_p(kind, a, b)` computes the two-tailed Student-t p-value: `paired` uses differences over the shorter length, `equal-var` uses pooled variance, and `unequal-var` uses Welch's t and degrees of freedom. It returns null if a sample has fewer than two values, variance is zero, or t or df is non-finite, and clamps p to [0, 1]. F.TEST computes the two-tailed variance-ratio p-value under the same guards.
  - `prob_between(range, probs, lo, hi)` implements Excel's PROB, summing probabilities for values in [lo, hi] under the paired policy, clamping to [0, 1], and returning null when no pairs remain.
- **Polynomial roots:** `poly_roots(coeffs)` finds every complex root of a polynomial whose coefficients are ordered highest degree first (matching `numpy.roots`), returning `[re, im]` pairs in arbitrary order. Leading zeros drop, constants return `[]`, and empty or non-finite inputs return null. The solver runs Durand–Kerner iteration (up to 500 rounds) from a circle sized by the coefficient bound, followed by up to four Newton polishing steps per root (rejecting steps that jump too far so polishing cannot wander). Parts negligible relative to root magnitude snap to 0 (10⁻¹² for the real part, 10⁻⁷ for the imaginary part) so multiple roots with linear convergence residuals near 10⁻⁹ report as clean real roots, matching numpy.

Tests:

- `nodes/distributions.test.ts` verifies that normal, t, χ², F, beta, gamma, and Poisson kernels match Excel and that NORM.INV inverts NORM.DIST.
- `distributionFormula.test.ts` verifies that distributions absent from Formula.js match the Distribution node, including CHISQ, F, and GAMMA at and below 0.
- `formulaTier1.test.ts` and `rangeRouting.test.ts` verify `linear_fit` behind FORECAST.LINEAR and the regression quartet.

### Distribution table

Code: `nodes/distributionOps.ts`.

**One Distribution node ([[B11]] maximalMerge):** Every probability distribution lives on the single Distribution node rather than separate per-distribution or per-function nodes. One picker chooses the distribution and a second chooses the computation (CDF, PDF, an inverse, or a sample), preserving the second choice by meaning when switching distributions. Reopen this rule if a future distribution requires a second x input or a non-numeric parameter.

*Exception:* Binomial Range remains its own node because it requires a second x input. **Removed by:** adding a second x input to the Distribution node.

On the Distribution node, the op selects the distribution (`DistKey`) and the form selects the curve or inverse. `DIST_SPECS` defines each distribution's label, group (Continuous or Discrete), Excel names, supported forms (first is default), first input key/label/default, inverse input label (`probLabel`, default "Probability"), and parameters with defaults. Both the Distribution node and distribution formulas call the same core curves (`dists.rs`) so results stay identical.

- **Forms (`DIST_FORM_META`):** Supported forms are `cdf` (P(X ≤ x)), `pdf`, `pmf` (P(X = k)), `2t` (two-tailed probability), `rt` (right-tail probability), `inv` (quantile), `inv2t`, `invrt`, `sample` (N random draws re-rolled on recalculation), and `half` (Φ − ½, area from 0 to x). Any inverse form (`isInverseForm`, starting with `inv`) takes a probability input; all other forms take x.
- **Domain refusals:** Curves refuse invalid parameters and out-of-range inverse probabilities outside (0, 1) with `#DOMAIN!` on both the Distribution node and formulas, while the broadcaster enforces finiteness centrally.
- **Standard-normal forms:** PHI and GAUSS are standard-normal forms rather than standalone distributions. PHI is the density and GAUSS is Φ − ½, so GAUSS uses form `half` and is never labeled a CDF.
- **Discrete CDFs:** Discrete CDFs return 1 above their support and 0 below it (never blank) for BINOM, POISSON, and HYPGEOM (beyond `min(n, M)`); invalid parameters return `#DOMAIN!`. The binomial CDF evaluates `I₁₋ₚ(n − k, k + 1)` via the regularized incomplete beta, and BINOM.INV returns the smallest k whose cumulative probability reaches alpha (or n if none does).
- **Form preservation on switch:** When the Distribution node switches distributions, `formAfterSwitch(form, next)` (`distributionOps.ts`) keeps the current form if the target supports it. Otherwise, PDF and PMF map to each other across continuous and discrete families, any inverse form maps to plain `inv`, and any remaining mismatch falls back to the target's default (first) form.
- **Sampling:** `sample_quantile` (`fns_random.rs`) produces one draw for the `sample` form from a uniform `u` clamped to (10⁻¹², 1 − 10⁻¹²): distributions with an inverse form evaluate it directly, continuous distributions without one (Weibull, exponential) invert their CDF by bisection on [0, 10⁶], and discrete distributions (Poisson, hypergeometric, negative binomial) step k upward from 0 until the CDF reaches `u`, returning null for invalid parameters. `sample_quantiles` returns a full sample in draw order; for discrete families without an inverse form, it sorts the uniform draws and sweeps the CDF once so cost scales with the maximum k reached rather than the draw count.

Tests:

- `nodes/distributions.test.ts` verifies that inverse forms swap the first input between x and probability, distribution switches preserve shared parameters and relabel/swap the rest, form switches drop only replaced inputs, form preservation works across switches, PHI and GAUSS match on both surfaces, and discrete sampling sweeps the CDF once (drawing 1,000 Poisson values with λ = 10⁴).
- `distributionFormula.test.ts` verifies that the `sample` form draws N values matching the marginal distribution (stable within a pass, re-rolled on recalculation) and that RANDDIST draws from the same family.
- `nodes.rs` (solenoid-core) checks the Distribution node's frozen cases (`fixtures/core/nodes/DistributionsNode.json.gz`).

### Finance kernels

Code: `finance_ops.rs`.

The finance nodes and finance formulas share these kernels, whose entry points accept date serials. A missing date returns null (the quiet blank of [[C24]] arraySemantics). Any argument for which Excel returns `#NUM!` produces `#DOMAIN!` naming the issue identically on both surfaces: frequencies other than 1, 2, or 4; bases outside 0 to 4; settlement on or after maturity (or issue on or after settlement for ACCRINT and ACCRINTM); and out-of-range rates, yields, prices, discounts, par values, or redemptions. Kernels never throw or fabricate numbers. Formulas pass Excel's argument order with defaults `basis` = 0, `frequency` = 2, `par` = 1000, and `redemption` = 100.

**Day counts.** `days30_360` implements DAYS360's US 30/360 convention: a start on the 31st or the last day of February counts as the 30th, and an end on the 31st counts as the 30th when the start is the 30th or 31st. `actual_days` counts calendar days. Bases 0 and 4 use 30/360, while all other bases count actual days. `basis_days` returns year length: 365 for basis 3, 365.25 for basis 1, and 360 otherwise.

**Coupon periods.** `coup_dates` locates the coupon period surrounding settlement by stepping backward from maturity in multiples of `12/freq` months anchored at maturity itself (`coupon_date`) so short months never drift the schedule: days clamp to month length, and a month-end maturity keeps every coupon at month end (matching Excel, where 31 Aug steps back to 29 Feb). `coup_period_days` returns that period's day counts under a basis: `e` is the full period (COUPDAYS), `dsc` is settlement to next coupon (COUPDAYSNC), and `dsbs` is previous coupon to settlement (COUPDAYBS). Under 30/360, `e` is `360/freq` and `dsc` is `e − dsbs`; under basis 3, `e` is `365/freq`; otherwise all three count actual days. Both the COUP* family and DURATION's first-period fraction read this single definition. `coupon_value` computes the COUP* ops, where COUPNCD and COUPPCD return date serials and COUPNUM counts coupons from the next coupon through maturity.

**Bonds:**

- `bond_price` (PRICE) uses 30/360: the dirty price discounts redemption and each coupon at `y = yield/freq` over `k − 1 + DSC/E` periods, minus accrued interest `C·A/E`. With one coupon period or less remaining, PRICE switches to simple interest: `(redemption + C) / (1 + (DSC/E)·y) − C·A/E`.
- `solve_yield` solves for yield from a target price via Newton's method starting from the coupon rate (or 0.05) with a numeric derivative, running up to 100 steps clamped to [−0.9999, 100] to prevent divergence. YIELD, ODDFYIELD, and ODDLYIELD all call `solve_yield`.
- `duration_value` (DURATION, MDURATION) returns Macaulay duration in years, with modified duration dividing by `1 + y`. The remaining fraction of the first period is `dsc/e` from `coup_period_days`, day-counted per basis.
- `oddf_price` (ODDFPRICE) applies Excel's quasi-coupon formula for a long or short odd first period (a short period is one quasi period), accruing the first coupon from issue across quasi periods under 30/360 only.
- `odd_coupon` enforces Excel's date ordering: maturity > first coupon > settlement ≥ issue for ODDF, and maturity > settlement > last interest date for ODDL. Out-of-order dates return `#DOMAIN!`.
- `oddl_price` (ODDLPRICE) discounts the entire odd last period with simple interest `1 + (DSC/E)·y` (never compounded, matching PRICEMAT) when settlement falls inside the odd last period. Otherwise it discounts regular coupons up to the last interest date and places the final cash flow one odd fraction `Nc` after them. ODDF ops take an issue date and a first-coupon date, while ODDL ops take only a last-interest date.

**Accrued interest and discounted securities:**

- `accrint` (ACCRINT) accrues from issue to settlement using actual period length only on basis 1, `365/freq` on basis 3, and `360/freq` otherwise; Excel's `first_interest` and `calc_method` arguments are not modeled. `accrint_m` (ACCRINTM) accrues a security paying at maturity.
- `security_disc` (DISC, INTRATE, RECEIVED) returns `#DOMAIN!` in RECEIVED when the denominator `1 − discount·DSM/B` is zero or negative (matching Excel's `#NUM!`).
- `price_disc` (PRICEDISC, YIELDDISC) uses a 365-day year on basis 3 and 360 otherwise.
- `price_mat` (PRICEMAT, YIELDMAT) spans three intervals: issue to maturity for total interest, settlement to maturity for discounting, and issue to settlement for accrued interest deducted from price.
- `tbill` (TBILLPRICE, TBILLYIELD, TBILLEQ) counts actual days over 360. TBILLYIELD computes a 360-day money-market yield. TBILLEQ uses `365·rate / (360 − rate·DSM)` up to 182 days and switches past 182 days to the closed-form semiannual bond-equivalent yield. Maturity more than one clamped calendar year after settlement returns `#DOMAIN!` (matching Excel's `#NUM!`).

**Depreciation:** `vdb` (VDB) computes depreciation between two periods by taking the larger of declining balance (`book·factor/life`) and straight-line over remaining life each period without dropping below salvage, charging fractional periods pro rata, and returning null for out-of-range arguments. When `no_switch` is true, every period uses declining balance.

**Cash-flow preparation ([[#Range functions]]):**

- `cash_prep` returns the first error cell if present and replaces null cash flows with 0 in place (never dropping them, which would shift later periods).
- `dated_prep` returns the first error in values or dates ([[C24]] arraySemantics), replaces null cash flows with 0, and marks the whole schedule unknown (`blank`) if any date is null.

**Discount-rate solver:** `solve_discount_rate(values, exponents)` solves `Σ vᵢ / (1 + r)^eᵢ = 0` for both modes of the IRR node and the IRR and XIRR formulas ([[C17]] shareImpl). Periodic IRR uses period indices as exponents, whereas XIRR uses year fractions from the first date (days / 365). Returning null signals that no root was found above the floor, which each surface reports as `#CONV!`.

1. **Newton (`newton_discount_rate`):** The solver starts at 0.1 and runs up to 100 steps, clamping each step at `RATE_FLOOR` (−0.9999) because rates below −1 make fractional-exponent discounts NaN and flip integer-exponent signs each period. Steps pinned at the floor never count as converged. Convergence is relative (`|Δ| < 10⁻¹² · (1 + |r|)`) to handle unbounded roots (both 0.05 and 31,000). A flat derivative below 10⁻¹⁵ or non-convergence returns null to signal a stall.
2. **Bracket and bisect (`bracket_discount_rate`):** This fallback runs only when Newton stalls, preserving Newton's root choice when multiple roots exist while rescuing roots near the steep asymptote around −0.95. It scans `1 + r` across a 2,000-step log grid from the floor to r = 10⁷ and bisects the first sign change upward from the floor (up to 200 steps to 10⁻¹³ relative width), returning null if no sign change exists.

**MIRR (`mirr`):** `mirr` operates on periodic flows already zero-filled by `cash_prep`, discounting negatives at the finance rate and compounding positives at the reinvestment rate. It requires at least one positive and one negative flow (`#DIV/0!` otherwise, matching Excel) and returns `#OVERFLOW!` on non-finite results.

**Amortization:** `amortization_frame(rate, nper, pv, fv, type)` (`planners.rs`) builds the level-payment Frame matching Excel's PMT, IPMT, and PPMT per period. Positive `pv` represents a loan received, so payment, interest, and principal are negative, and `balance` tracks remaining principal ending at `−fv`. Interest equals IPMT on the balance after k − 1 payments; with `type` = 1 (beginning-of-period payments), period 1 bears no interest and later interest discounts by one period. Rates with magnitude below 10⁻¹² divide evenly, and fewer than one period or non-finite inputs yield no table.

**Return series (`returns_op`):** `returns_op` dispatches the Returns node's ops (`RETURNS_OP_META` records each op's output shape and whether it expects prices or returns):

- `log` and `simple` returns (`returns`, `fns_lists.rs`) leave the first slot blank, leave any period with a blank neighbor or zero prior price blank, and pass errors through in place.
- `cumulative` (`Π(1 + r) − 1` running) compounds blank returns as 0 while keeping blank slots blank.
- `drawdown` (`pₜ / running max − 1`, at most 0) preserves blanks without changing the running peak, and `maxdrawdown` returns the deepest drawdown.
- `cagr` computes `(p_last / p_first)^(periodsPerYear / periods elapsed) − 1` across present prices, returning null for fewer than two prices and `#DOMAIN!` for any non-positive price.
- `volatility` multiplies sample standard deviation of returns by `√periodsPerYear`.
- `sharpe` and `sortino` compute annualized ratios on excess returns `r − rf` using per-period risk-free rate `rf` and `periods_per_year`: Sharpe divides by sample standard deviation and Sortino divides by downside deviation (root mean square of negative excess returns). Zero spread returns `#DIV/0!`, and fewer than two returns gives null.

Because Formula.js lacked most bond and coupon functions, tests verify mathematical invariants (inverse round-trips, day-count identities, depreciation totals, and solver roots zeroing their equation) alongside hand-verified Excel results.

Tests:

- `nodes/financeInvariants.test.ts` checks Excel values for ODDFPRICE, ODDFYIELD, ODDLPRICE, ODDLYIELD, ACCRINT per basis, fractional-period VDB, MDURATION (noting Microsoft's published 5.7355689 is a typo for Excel's 5.735669814), and COUP* on a coupon date; verifies odd-coupon price/yield inversion, modified duration as Macaulay over `1 + y/freq`, first-period day-count fractions (`DSC/E/freq` with one coupon remaining), ACCRINTM's closed form, full-life VDB totaling cost − salvage, op switches, and `#DOMAIN!` for out-of-order odd-coupon dates.
- `nodes/financeIterative.test.ts` verifies node-formula parity for IRR, XIRR, NPV, and MIRR, `#CONV!` for same-sign series, blank for too few points, zero-filled blank cash flows, blank XIRR on blank dates, and `#DIV/0!` on same-sign MIRR.
- `nodes/finance.test.ts` verifies Payment Breakdown's IPMT, PPMT, CUMIPMT, and CUMPRINC against Excel (with `#DOMAIN!` out of range), TBILLEQ's switch past 182 days, T-bill and PRICEMAT refusals and blank dates, DISC day-count bases, FVSCHEDULE parity and `#OVERFLOW!`, DB's first-year month, Depreciation domain errors, and dated NPV against Excel's XNPV example.
- `formulaTier1.test.ts` verifies node-formula parity for coupon, price, yield, duration, and VDB formulas.
- `nodes/pythonRGap.test.ts` verifies that the amortization Frame reaches 0 balance, interest plus principal equals each payment, totals match CUMIPMT, and counts past one million are refused immediately.
- `coreLimits.test.ts` verifies that PRICE and YIELD with far maturities do not iterate over every intermediate coupon.

### Date kernels

Code: `date_serial.rs`, `date_ops.rs`.

**The serial model:** A date is an Excel-style serial number counting from serial 0 on 1899-12-30, placing the Unix epoch at serial 25569 and storing time of day in the fractional part. Serials match Excel from 1900-03-01 onward and run one day ahead earlier because Excel counts a nonexistent 29 February 1900. `serialToJsDate` and `jsDateToSerial` convert using UTC getters so every serial represents the same calendar day on every machine ([[C44]] dateSerials). `DEFAULT_DATE_FORMAT` is `DD-MMM-YYYY` and `DEFAULT_DATETIME_FORMAT` is `DD-MMM-YYYY HH:mm`.

**`parseDate(text, opts)`** is the single text-to-date parser for typed entry (Cast to date, Frame and Table date columns, Date Value Input, and Get Column's read-as). It preserves fractional time and returns the serial, `#AMBIGUOUS!`, or NaN for non-dates in this order:

1. Trimmed empty text returns NaN.
2. **Relative phrases:** Phrases flagged by `is_relative` (`relative_date.rs`: today, tonight, tomorrow, yesterday, now, next, last, this, coming, upcoming, ago, later, hence, weekend, "from now", "in" before a count, or weekday names/abbreviations) return NaN unless `opts.relative` is enabled. Text containing a four-digit year is never treated as relative ("Monday, 16 March 2026" parses as a fixed date). With `relative` enabled, the core parses the phrase against `opts.now` (defaulting to the wall clock; Date Value Input supplies the pass's clock) using interim (`crates/vendor/interim`, patched per `PATCHES.md`): trailing dots and commas drop, the whole string must parse, and the result is the target calendar day ("friday" and "this coming friday" mean the coming Friday, "next friday" means Friday of next week per interim's UK convention, "last friday" means the previous Friday, "last <today's weekday>" means one week ago, "this/next weekend" means that weekend's Saturday, and trailing times like "tomorrow at 5pm" parse and drop). `tests/relative_dates.rs` exercises these phrases. Only Date Value Input enables `relative` when Settings ▸ Data ▸ Relative dates is on (off by default), raising a warning alert when the resolved calendar day changes ([[C44]] dateSerials).
3. **Absolute date formats:** All remaining strings go through the core's `engine_parse_date` (`parse_date` in `excel_criteria.rs`), shared with explicit formula converters and CSV/Frame readers. Text without a four-digit year returns NaN (no two-digit century pivot exists here; DATEVALUE and explicit date orders handle two-digit years in `read_date_text`). Accepted shapes (each ending only with spaces, dots, or commas) are:
   - ISO: `YYYY-MM` or `YYYY-MM-DD` (optional sign, up to six year digits, no 0–99 pivot), or `YYYY-M-D` with `THH:MM[:SS[.fff]]` and optional `Z` or `±HH[:MM]`.
   - Year first: `YYYY/MM/DD`, `YYYY.MM.DD`, or `YYYY Month D` (swapping a month above 12 with a valid day).
   - Day first: `D Month YYYY`, `D-Mon-YYYY`, or `5th of March 2024`.
   - Month first: `March 5, 2024`, `Mar. 5 2024`, or `March 5th 2024`, optionally preceded by a weekday (`Tuesday, March 5, 2024`, `Tue Mar 05 2024`; the weekday is not validated against the calendar date).
   - Numeric: `M/D/YYYY` separated by `/`, `-`, or `.`. If both leading components are ≤ 12 and unequal, parsing returns `#AMBIGUOUS!` (with or without a trailing time) requesting a month name (3-Apr-2026) or ISO format; if one component exceeds 12, the unambiguous reading applies. The parser never guesses.
   - Optional trailing time after spaces, one comma, or `at`: `10:30`, `15:00:00`, `3pm`, or `3:30 pm`, plus optional zone (`Z`, `GMT`, `UTC`, `±HHMM`). Invalid calendar days (`February 29, 2023`, `April 31`) return NaN. Explicit time zones preserve an absolute instant, whereas zone-less times represent the same wall clock on every machine.

`parseDateToSerial` collapses every failure (including `#AMBIGUOUS!`) to NaN; callers that surface `#AMBIGUOUS!` invoke `parseDate` directly.

`formatDateSerial(serial, pattern)` (core `format_date_serial`) expands tokens `YYYY`, `YY`, `MMMM` (full month), `MMM`, `MM`, `M`, `DDDD` (full weekday), `DDD`, `DD`, `D`, `HH`, `hh`, `h` (12-hour), `mm`, `ss`, and `A`/`a` (AM/PM, am/pm) in UTC, printing non-finite serials with `String(serial)`.

**Date functions (`date_ops.rs` and `excel_functions.rs`):** Entry points take serials. Domain errors return a `SolError`, while undefined results (such as DATEDIF over a reversed range) return null.

- `date_from_parts` (DATE) takes literal years from 1 to 9999 (`#DOMAIN!` outside; 26 means year 26, not 1926, an intentional divergence from Excel). Month and day overflow carries, and day 0 yields the last day of the prior month.
- TIME computes a day fraction that wraps past 24 hours, matching Excel.
- DATEVALUE parses Excel date strings via `excel_datevalue`: slash-separated numbers allow day/month in either order (`#AMBIGUOUS!` when both could be months such as `3/5/24`, while values past 12 force the day such as `13/5/24` or `5/13` in the current year), plus `5-Mar-24`, `Mar 5`, `Mar 5, 2024`, and `March 2024` (first day of the month), mapping two-digit years 00–29 to 2000–2029. Other strings fall back to `parse_date` (propagating `#AMBIGUOUS!`), and unparseable text returns `#VALUE!`. An optional second argument specifies numeric component order (`DateOrder`, `datevalue_text` in `excel_criteria.rs`): `"MDY"`, `"DMY"`, or `"YMD"` (case-insensitive), or blank for the default rule above; the Date/Time Value node passes its Order picker (Auto, MDY, DMY, YMD via `dateOrder`) here. Under an explicit order, numbers split by `/`, `-`, or `.` follow that order strictly (`DATEVALUE("1/2/26", "MDY")` is 2 January 2026; `"DMY"` is 1 February 2026), out-of-range fields return `#VALUE!` (`13/2/26` under MDY never falls back to another order), month names and ISO still parse normally, and invalid order strings return `#VALUE!` naming the bad value (unlike Excel, which uses the system locale).
- TIMEVALUE parses `h:mm`, `h:mm:ss`, or fractional seconds with optional AM/PM (hours 1–12 with AM/PM, 0–23 otherwise) into a 0–1 fraction. Other inputs fall back to `parse_date` (rejecting ambiguous dates) and extract the fractional time, returning `#VALUE!` on failure. It avoids `new Date("1970-01-01T…")`, which would interpret zone-less strings in local time.
- WEEKDAY, WEEKNUM, and ISOWEEKNUM: WEEKDAY return type 1 maps 1 = Sunday through 7 = Saturday, type 2 maps 1 = Monday through 7 = Sunday, and type 3 maps 0 = Monday through 6 = Sunday. WEEKNUM type 1 counts Sunday-start weeks and type 2 counts Monday-start weeks from 1 January. ISOWEEKNUM computes ISO 8601 weeks (Monday start, week 1 contains 4 January) and ignores return type.
- `date_diff(op, start, end, basis)`:
  - `days` (DAYS) returns the signed day difference.
  - `days360` implements US 30/360 on basis 0 (start on the 31st or end of February becomes 30; end on the 31st becomes 30 if start is 30; February ends stay unchanged) and European 30/360 on all other bases (every 31st becomes 30).
  - `yearfrac` (YEARFRAC) truncates both dates to whole days, accepts either order, and rejects bases outside 0–4 with `#DOMAIN!`. Basis 0 uses NASD 30/360 over 360 (start on 31st becomes 30 and end on 31st becomes 30; otherwise end on 31st becomes 30 only after start on 30th; otherwise start on end of February becomes 30 and end on end of February follows); basis 1 uses Excel's actual/actual (actual days over 366 if the span is at most one year and can contain 29 February or both dates share a leap year, over 365 for other spans up to a year, and over the average length of touched calendar years for longer spans); basis 2 is actual/360; basis 3 is actual/365; basis 4 is European 30/360 over 360.
  - DATEDIF units (`date_diff_op_for_unit`: `D`, `Y`, `M`, `YM`, `MD`, `YD`, case-insensitive) return null over reversed ranges. `MD` advances the start date by whole months clamped to month length (31 January + 1 month = 28 February) so it never becomes negative, whereas Excel's MD can produce −2 from 31 January to 1 March.
- `epoch_to_serial` and `serial_to_epoch` (FROMEPOCH, TOEPOCH) convert Unix seconds or milliseconds since 1970-01-01 UTC.
- `date_trunc(serial, unit, ceiling)` (DATETRUNC) floors to the start of the day, week (Monday, or Sunday for `week_sun`), month, quarter, or year; with `ceiling` enabled, it returns the start of the next period unless the value already falls exactly on a boundary, in which case it remains unchanged. `date_trunc_unit_for` accepts `d`, `day`, `days`, `w`, `week`, `weeks`, `week_mon`, `monday`, `week_sun`, `sunday`, `m`, `month`, `months`, `q`, `quarter`, `quarters`, `y`, `year`, and `years` case-insensitively.

Tests:

- `nodes/date.test.ts` verifies WORKDAY and NETWORKDAYS (holidays, whole weeks, counts past year 9999), DATE's literal year, `parseDate` (ordinals, month names, day-first separators, `#AMBIGUOUS!`, relative-phrase refusal, garbage rejection, exact four-digit years), serial 25569 as Unix epoch, DATEDIF units, timezone independence of `parseDateToSerial` and TIMEVALUE across `TZ` values, EDATE month-end clamping, combined DATEVALUE/TIMEVALUE card behavior, and list broadcasting with scalar settings.
- `nodes/dateParity.test.ts` verifies node-formula parity for DATE, TIME, date/time parsers, WEEKDAY, WEEKNUM, ISOWEEKNUM, YEARFRAC, DAYS, DAYS360, and DATEDIF.
- `nodes/relativeDates.test.ts` verifies that relative phrases require the Relative dates setting, resolve to whole days against now, and alert only when the resolved day shifts rather than when the phrase is edited.
- `relative_dates.rs` (solenoid-core) tests native relative-phrase parsing for Date Value Input.
- `coreParseDate.test.ts` validates the typed-entry date corpus (`fixtures/core/parse-date.json.gz`), frozen from chrono-node with one intentional change: ambiguous day/month dates remain `#AMBIGUOUS!` even with a trailing time (`FREEZE_CORE=parse-date` updates the fixture after deliberate changes).
- `dates_before_1900.rs` (solenoid-core) verifies the pre-1900 serial model ([[date-values#Days before 1900]]).

### Text kernels

Code: `text_ops.rs`, `nodes/text.rs`, `excel_functions.rs`.

Each text kernel processes a single string, and both text nodes and text formulas broadcast it. The kernels below count Unicode code points, whereas Excel's built-in text functions (LEN, LEFT, MID, RIGHT, FIND, SEARCH, REPLACE) count UTF-16 code units matching Excel (`LEN("😀a")` equals 3).

- **Splitting and slicing:**
  - `split_text` (TEXTSPLIT(text, [col_delimiter], [row_delimiter], [ignore_empty], [match_mode], [pad_with])) splits into individual characters when given an empty delimiter. Without a row delimiter it returns a list (one row); with a row delimiter it splits rows first and returns a table with short rows padded by `pad_with` or `#N/A`. Supplying only a row delimiter returns a one-column table (`TEXTSPLIT("a;b", , ";")`, matching Excel), while supplying neither delimiter returns `#SYNTAX!`. `ignore_empty` drops empty parts, and match_mode 1 matches case-insensitively.
  - `text_after_before` (TEXTAFTER, TEXTBEFORE(text, delimiter, [instance_num], [match_mode], [match_end], [if_not_found])) extracts text after or before the `instance_num`-th delimiter occurrence (negative counts from the end; 0 returns `#VALUE!`). Setting `match_end` to 1 treats the end of the string (or start when counting backward) as an extra delimiter. An empty delimiter or missing occurrence returns `if_not_found` when provided, or null otherwise (diverging from Excel's `#N/A`). Settings are declared input roles ([[input-roles]]).
  - *Divergence:* Unlike Excel, which treats an array of delimiters as "any of them," Solenoid accepts one delimiter string, and element-wise TEXTAFTER/TEXTBEFORE pair a delimiter list item-by-item with input texts.
- **Encoding:** ENCODEURL, DECODEURL, ENCODEBASE64, and DECODEBASE64 pass malformed URL escapes or invalid base64 strings through unchanged.
- **Regular expressions (`excel_regex.rs`):** Shared by the REGEX functions, the Regex node, Data Validation's pattern check, and TEMPLATE token parsing. Patterns follow Excel's PCRE2 semantics atop fancy-regex: lookaround, backreferences, atomic groups, possessive quantifiers, inline `(?i)`, `(?m)`, `(?s)`, and `(?x)`, `\x{…}`, `\u0061`, POSIX classes, `\p{…}`, and Unicode-aware `\w`, `\d`, `\s`, and caseless matching (`Σ` is a word character, `٣` is a digit, and `ſ` matches `s` case-insensitively). Without `(?m)`, `$` also matches just before a trailing newline. `pcre2_lower` rewrites PCRE2 constructs that Rust regex interprets differently: `\h` and `\H` become horizontal space, `\Q…\E` quotes literally, `\0dd` and `\ddd` past the group count or inside character classes parse as octal, a leading `]` in a class is literal, POSIX classes inside character classes do not close the outer class, `[[]` is rejected, and `&&`, `--`, and `~~` inside classes stay literal (matching Excel). Recursion (`(?R)`, `(?1)`, `(?&name)`) and branch-reset groups (`(?|…)`) return `#VALUE!` stating they are unsupported. Invalid patterns and matches exceeding one million backtracking steps return `#VALUE!`, while an empty pattern returns null. Operations are `test` (1 or 0), `extract` (first match), `extract_all` (all matches), `extract_groups` (first match's capture groups with unmatched groups as `""`), each returning `#N/A` on no match, and `replace` (all matches, or only the 1-based/negative nth match when occurrence is nonzero, leaving text unchanged if fewer matches exist). Replacement strings interpret `$$` as a literal dollar, `$n`, `${n}`, and `\n` as capture groups, `$0` and `$&` as the whole match, and `${name}` and `$name` as named groups; referencing a missing group returns `#VALUE!`. Verified against Excel in `excel_regex.rs` tests.
- **Formatting and cleaning:**
  - `ordinal_text` (ORDINAL) appends an English ordinal suffix to the truncated integer (1st, 22nd, 113th).
  - `spell_number` (SPELLNUMBER, `text_ops.rs`) spells numbers with magnitude below 10¹⁵ in English words (`#DOMAIN!` at or above 10¹⁵ or for non-finite inputs), using "negative", hyphenated tens ("twenty-one"), scale words up to trillion, and up to six decimal digits spoken individually after "point".
  - REVERSETEXT reverses by Unicode code point.
  - `unaccent` (UNACCENT, `text_ops.rs`) removes combining marks after NFD decomposition and transliterates non-decomposable letters to ASCII via `translit` (ß to ss, æ to ae, ø to o, œ to oe, đ, ł, ð, þ to th, ı, ŋ to ng, and uppercase counterparts), following unidecode.
  - `link_path` and `link_name` (LINKPATH, LINKNAME, `text_ops.rs`) parse Obsidian-style note links: `[[Folder/Note#Heading|Alias]]`, `![[…]]`, and `[alias](Folder/Note.md)` all yield path `Folder/Note` (stripping heading, alias, `.md`, and `%20`) and name after the final `/`. Non-link strings pass through unchanged so mixed columns of links and plain names join cleanly.
  - `slugify` (SLUGIFY, `text_ops.rs`) unaccents, lowercases, replaces runs outside a–z and 0–9 with `sep`, and trims leading/trailing separators.
  - `pad_text(t, width, side, fill)` (PADTEXT) pads to `width` code points on `side` (`left`, `right`, or `center`, placing any odd extra character on the right), cycling `fill` (space when empty) and leaving longer strings unchanged.
  - `truncate_text(t, width, ellipsis)` (TRUNCATETEXT) truncates to at most `width` code points ending with `ellipsis` (default …) when shortened, truncating the ellipsis itself if it exceeds `width`.
  - `wrap_text(t, width)` (WRAPTEXT) greedily word-wraps on whitespace to at most `width` code points per line (minimum 1), collapsing whitespace runs to single spaces, keeping words longer than `width` unbroken on their own line, and returning `[]` for empty or blank text.
- **Similarity and fuzzy matching (`fns_complex.rs`):**
  - `levenshtein` computes edit distance (insert, delete, substitute), `damerau` computes optimal string alignment (adding adjacent transpositions), and `jaro_winkler` computes Jaro–Winkler similarity with prefix scale 0.1 over up to 4 characters applied at every Jaro score (avoiding threshold jumps in FUZZYMATCH).
  - `text_similarity(a, b, method)` returns 0 to 1 for `ratio` (`1 − levenshtein / longer length`, rapidfuzz normalized Levenshtein), `damerau` (normalized with transpositions), and `jaro_winkler` (with two empty strings returning 1), and returns the raw integer distance for `levenshtein`. All methods are case-sensitive; trim and lowercase upstream when needed.
  - `fuzzy_best(needle, candidates, method, threshold)` (FUZZYMATCH) returns the highest-scoring candidate (first on ties) with its score, or null if no candidate meets the threshold or the list is empty; `levenshtein` scores via `ratio` so it compares against the threshold.
- **Templates:** A placeholder has the form `{name}` or `{name:spec}`, where `name` is a number or an identifier (starting with a letter or `_`, continuing with letters, digits, `_`, spaces, `.`, or `-`), `spec` is an Excel TEXT format code or date format passed to the caller's formatter, and `{{` and `}}` represent literal braces. The Template node creates one input per distinct name in first-appearance order (`varsMove`, [[node-bodies]] § What moves and what stays). TEMPLATE (`template`, `nodes/docs.rs`) substitutes each placeholder via `lookup` and `fmt`. `template_format` formats blanks as "", errors as their error codes, logicals as `TRUE` or `FALSE`, numbers through the injected number formatter (or date formatter for date-typed inputs), and lists as elements joined with ", ".

Tests:

- `nodes/textOps.test.ts` verifies that `wrap_text` greedily wraps whole words, collapses whitespace, preserves long unbroken words, refuses widths below 1, returns empty for blank text, and counts code points, and confirms WRAPTEXT shares the kernel.
- `formulaTier1.test.ts` verifies node-formula parity for TEXTSPLIT, TEXTAFTER, TEXTBEFORE, ENCODEURL, REGEX functions, and REGEXREPLACE substitutions.

### Matrix kernels

Code: `fns_matrix.rs`, `shapers.rs`.

The matrix nodes and matrix formulas share these pure shape and arithmetic kernels; the nodes add unit tagging on top.

- **Construction and outer products:**
  - `transpose` (`shapers.rs`) swaps rows and columns. MUNIT's `(n, offDiag)` builds an identity matrix where `n` rounds and values below 1 return an empty matrix, and DIAGONAL's `(values, offDiag)` places a list along the diagonal of a square matrix. The off-diagonal fill is 0 (as in MUNIT) or `null` (a blank that stays out of sums); a `null` in the list leaves a blank diagonal cell.
  - `OUTER(a, b)` builds the matrix of products `a[i]·b[j]`; a `null` in either operand blanks its entire row or column.
- **Numeric validation and linear algebra:**
  - `as_numeric` (`fns_matrix.rs`) validates linear algebra inputs: a missing cell (`null`, `undefined`, or `""`) returns `#VALUE!` because linear algebra requires complete data, and any other non-number returns `#TYPE!` because a table can carry text cells.
  - `mat_mul` returns `null` when inner dimensions differ or are 0. `mat_det` and `mat_inverse` use elimination with partial pivoting (LU for the determinant, Gauss–Jordan for the inverse) and return `null` for non-square matrices.
  - **The determinant has no cutoff.** Because a determinant is defined for every square matrix, a column with no nonzero pivot yields exactly 0, and a tiny pivot yields a tiny determinant (`[[1,2,3],[4,5,6],[7,8,9]]` evaluates to 6.66E-16, matching Excel).
  - **Scale-invariant singularity detection (`singular_at_any_scale`):** Before checking invertibility or solvability, the kernel balances the matrix by a power of two per row and per column so nonzero entries are as close to 1 as row and column scaling permits (via least squares on log₂ magnitudes in `balance_exps`, which is exact because powers of two only shift exponents). The balanced matrix is eliminated with partial pivoting and treated as singular when a pivot falls below 10⁻¹⁴ (MINVERSE) or 10⁻¹² (SOLVE). The actual result is computed on the original unscaled matrix so previously invertible matrices produce identical bit-for-bit values.
  - **Algebraic laws ([[C139]] mathlibLaws, [[engineering#Laws come from mathlib, by name]]):**
    - Scaling a matrix by c scales its determinant by cⁿ (`Matrix.det_smul` in `Mathlib/LinearAlgebra/Matrix/Determinant/Basic.lean`).
    - Scaling one row or one column by c scales the determinant by c (`Matrix.det_mul_row`, `Matrix.det_mul_column` in the same file).
    - A repeated row makes the determinant 0 (`Matrix.det_zero_of_row_eq` in the same file), and the 0×0 matrix has determinant 1 (`Matrix.det_isEmpty` in the same file), which the MDETERM node returns for an empty matrix.
    - Scaling a matrix by c scales its inverse by 1/c (`Matrix.inv_smul` in `Mathlib/LinearAlgebra/Matrix/NonsingularInverse.lean`), so rescaling never turns an invertible matrix singular, and rewriting an equation or variable in different units leaves SOLVE's solution unchanged or scaled by 1/c.
    - While mathlib defines the inverse of a singular matrix as 0 (`Matrix.nonsing_inv_apply_not_isUnit`) for proof convenience, MINVERSE returns `#DIV/0!`.
- **Wrapping, stacking, selecting, and expanding ([[C48]] appendLadder):**
  - `wrap_cells(list, w, dir, pad)` wraps a list into rows of width `w` or into `w` rows filled column by column. Leftover cells call `pad()`, which formulas default to `#N/A` so an explicit `pad_with` argument overrides it cleanly.
  - Shape construction pads with `#N/A` cells rather than `null`, with EXPAND's fill as the sole exception. `stack_h` (HSTACK) joins matrices left to right and pads shorter inputs downward; `stack_v` (VSTACK) stacks matrices top to bottom and pads narrower inputs to the right. A bare list enters as one row, so VSTACK of two lists produces a 2 × n grid.
  - `choose_axis` (CHOOSEROWS, CHOOSECOLS) selects by 1-based index, counting negative indices from the end and truncating fractional indices toward zero. A zero or out-of-range index fails the call with `#VALUE!`; a blank index is skipped, and leaving no indices returns `#SYNTAX!`.
  - Each rung of the append ladder accepts any number of rows of any element type and adds a new row as one is connected: Concat Lists (lists), Stack (grids via VSTACK and HSTACK), and Append (Frames with columns matched by name). Interleave, Pad, Repeat, Add Column, and Build Frame versus Frame from Lists remain deliberately separate. Append refuses a plain list because it matches columns by name.
  - `expand_mat(m, rows, cols, fill)` (EXPAND) grows a matrix to rows × cols, filling new cells with `fill`. A target of 0 (Excel's omitted size) keeps that axis unchanged, and shrinking returns `#VALUE!`. Both the EXPAND node and the EXPAND formula pass `null` as the default fill, diverging from Excel's `#N/A` ([[value-semantics]]).
- **Cell writes and spectral/matrix reductions:**
  - `set_cells(m, writes)` (the Set Cell node) overwrites cells starting at a 1-based (row, column) anchor after normalizing ragged rows to a full grid padded with blank. Each write extends by its value's shape: a scalar (including `null` or an error) writes one cell, a list writes a row segment to the right, and a matrix writes a block, matching numpy's `A[r:r+h, c:c+w] = B`. Any anchor, segment, or block extending past the table edge fails the entire result with `#REF!` using the shared `index_ref_error` message naming the overflowing axis, without clipping. A non-numeric Row or Column fails with `#VALUE!` (`Row must be a number`). Writes apply in order so later writes win.
  - TRACE sums the main diagonal. `mat_rank` runs Gaussian elimination with partial pivoting and treats any pivot within 10⁻¹⁰ of the largest entry as zero. NORM computes the Frobenius norm by default, or the 1-norm (largest column sum), ∞-norm (largest row sum), or largest absolute entry.
  - `mat_solve` (`nodes/matrix.rs`, SOLVE) solves `A·x = b` via Gaussian elimination with partial pivoting and returns `null` when A is singular (`singular_at_any_scale` at 10⁻¹²), non-square, or mismatched with b's length.
  - `mat_eigh` (`fns_matrix.rs`, the Eigen node and EIGENVALUES) decomposes a symmetric matrix via cyclic Jacobi rotations (up to 100 sweeps), returning eigenvalues in descending order and unit-length eigenvectors as columns of `vectors` in matching order, with each eigenvector's largest-magnitude component oriented positive for deterministic signs. It returns `null` if the matrix is non-square or asymmetric beyond 10⁻⁹ of its scale.

Tests:

- `properties.rs` (solenoid-core): `matrix_functions_keep_their_scaling_laws` verifies determinant, inverse, and solve under c·A and single-row/single-column scaling for c from 1e-15 to 1e15 over random well-conditioned matrices, and `a_singular_matrix_has_determinant_zero` checks singular determinants.
- `formulaMatrix.test.ts` verifies node-formula parity for every matrix kernel (MMULT's `#SHAPE!` and `#TYPE!`, MDETERM's and MINVERSE's `#SHAPE!`, MINVERSE's `#DIV/0!`, DIAGONAL with a blank off-diagonal, stack `#N/A` padding, EXPAND's blank fill and shrink refusal) and verifies the Set Cell node's writes (row order, blocks, segments, and `#REF!` naming the overflowing axis).

### Signal and forecasting kernels

Code: `fns_lists.rs`.

**Smoothing and peaks.** Error cells pass through in place and blanks remain blank unless noted below.

- `savgol(values, window, order)` (SAVGOL) fits a least-squares polynomial of degree `order` over an odd `window` of neighbors at each position and evaluates it at that point. Near the edges, it evaluates the nearest full window off-center (matching scipy's `mode="interp"`). Blank and error cells are excluded from the fits. `savgol_problem` reports why an invalid call cannot run (non-integer window or order, even window, order not less than window, or window longer than the list), which the formula returns as `#DOMAIN!`.
- The grid filters (`grid_filters.rs`) accept a list or a rectangular grid (ragged rows return `#SHAPE!`), return the same shape as the input, and match scipy's `ndimage` filters with `mode="reflect"` (`d c b a | a b c d | d c b a`), pinned against scipy 1.18 to 1e-12 in `grid_filters` tests. A blank or text cell stays blank, and neighboring cells skip it while renormalizing weights over present numbers (astropy's normalized convolution), matching scipy exactly when no blanks are present. Each parameter must be a single number (a list or grid parameter returns `#VALUE!` naming the parameter), and exceeding 100 million kernel-width-times-cell operations returns `#DOMAIN!`.
  - `gaussian` (GAUSSIANSMOOTH) applies a Gaussian truncated at 4σ along each axis (`gaussian_filter1d` on a list, `gaussian_filter` on a grid), returning the input unchanged when sigma is non-positive.
  - `mean` and `median` (MEANSMOOTH, MEDIANSMOOTH, defaulting `size` to 3 when omitted or empty) compute the average or median over a centered window of width `size` (`size × size` on a grid), matching `uniform_filter` and `median_filter`. The `size` must be an odd integer of at least 1, or the call returns `#DOMAIN!`.
- `lowess(values, frac, iterations)` (LOWESS, defaulting `frac` to 2/3 and `iterations` to 3) performs local linear regression over positions 1 to n with tricube weights across the nearest `frac·n` points (at least 2), followed by bisquare robustness iterations scaled by 6 × the median absolute residual (Cleveland 1979, matching statsmodels and R without R's delta speedup). Inputs with fewer than three present points return unchanged.
- `find_peaks(values, { height, distance, prominence })` (FINDPEAKS) matches `scipy.signal.find_peaks`: it finds strict local maxima (counting a flat plateau once at its midpoint), then filters by minimum height, minimum prominence, and greedy minimum distance from highest peak downward. A peak's prominence is its height above the higher of its two base minima, each measured between the peak and the nearest higher point (or signal end) on that side. Blank and error cells break the signal. Positions are 1-based, and the formula returns the positions.

**Exponential smoothing (`run_hw`).** Solenoid implements additive Holt–Winters (ETS AAN without seasonality, AAA with seasonality, matching statsmodels `ExponentialSmoothing` add/add). The seasonal component updates against the previous level plus previous trend (`s = γ(y − ℓₜ₋₁ − bₜ₋₁) + (1 − γ)sₜ₋ₘ`), matching statsmodels rather than R's `HoltWinters` (which uses the updated level). Excel's FORECAST.ETS belongs to the same family with Microsoft's own parameter search, so results are close without exact parity (`parity: false`).

- `fit_ets(y, season)` fits an equally spaced series (where season 1 means trend-only Holt) and returns `null` when given fewer than 3 values or fewer than 2 full seasons for seasonal data. With seasonality, initial level is the first season's mean, initial trend is the difference of the first two seasons' means divided by the season length, and initial seasonal terms are the first season's deviations; without seasonality, initial level is the first value and initial trend is the first step. Parameters α, β, and γ are selected by a coarse grid search (α and γ over 0.05, 0.15, 0.3, 0.5, 0.7, 0.9; β over 0, 0.05, 0.15, 0.3, 0.6) followed by coordinate refinement halving step sizes from 0.05 down to 10⁻⁴ to minimize one-step squared error after the initialization window. The fit stores one-step fitted values and σ, the residual standard deviation of those one-step errors.
- `ets_forecast(fit, h)` projects level + k × trend (+ the seasonal term) for k = 1 to h.
- FORECAST.ETS.CONFINT's `(fit, h, confidence)` returns the half-width `z · σ · √h`, where z is the two-sided normal quantile for `confidence` (default 0.95).
- `detect_season(y)` (FORECAST.ETS.SEASONALITY) selects the lag from 2 to min(n/2, 24) with the highest autocorrelation of the differenced series when that autocorrelation exceeds 0.3 and is at least as large as its neighbors; otherwise it returns 1 (no season). Series with fewer than 6 values or a flat differenced series return 1.
- **Formula wrappers:** FORECAST.ETS(target, values, timeline, [seasonality]) requires an equally spaced timeline and sets the horizon to the step count from the timeline's last point to the target (at least 1). A horizon above 1,000,000 steps returns `#DOMAIN!` because the forecast steps once per period ([[engineering#Performance]]). Seasonality 1 (default) auto-detects, 0 disables seasonality, and n sets the period; a failed seasonal fit falls back to non-seasonal. Excel's data-completion and aggregation arguments are accepted and ignored (blanks drop and each step is one value). FORECAST.ETS.CONFINT adds `confidence` (default 0.95; values outside (0, 1) return `#DOMAIN!`). Unfittable series return `#VALUE!`, and FORECAST.ETS.SEASONALITY returns 0 when no season is found.

**Decomposition.** DECOMPOSE(list, period, component, [model]) returns one of the Decompose node's three components (`trend`, `seasonal`, or `residual`) using `model` set to `additive` (default), `multiplicative`, or `stl`.

- `seasonal_decompose(y, period, model)` implements classical decomposition (matching statsmodels `seasonal_decompose` and R's `decompose`). The trend is a centered moving average over the period (a 2 × MA for even periods), leaving blanks for the half-window at each end. The seasonal term is the per-position mean of the detrended series centered to zero (additive) or one (multiplicative) and tiled, and the residual is the remainder. Input blanks propagate into any window touching them. The kernel requires a period of at least 2 and two full periods, returning `null` otherwise.
- `stl_decompose(y, period)` implements STL with a periodic seasonal component (matching R's `stl(s.window = "periodic")`). The seasonal component is strictly periodic, with each phase equal to its cycle-subseries mean centered to zero, and the trend is a LOWESS fit of the deseasonalized series with frac `min(1, 1.5 · period / n)` refined across 15 inner passes (keeping clean-signal residuals well below 10⁻⁴). Because LOWESS is locally linear, smooth trends recover cleanly, linear trends recover exactly, and the trend has no blank ends. It requires a gap-free series and at least two full periods, returning `null` otherwise.

Tests:

- `nodes/signalFormulas.test.ts` verifies that Savitzky–Golay, Gaussian smoothing, and FINDPEAKS match scipy (`savgol_filter` with `mode="interp"`, `gaussian_filter1d`, `find_peaks`), that blanks are excluded from neighboring fits and even windows are refused, and that LOWESS reproduces a straight line and downweights an outlier (with slight noise keeping the median absolute deviation above 0, matching R's `lowess`).
- `nodes/stlDecompose.test.ts` verifies that STL recovers a near-zero residual, a strictly periodic zero-sum seasonal component, and a gap-free linear trend, and returns blank for too few periods, invalid periods, or gappy series.
- `coreLimits.test.ts` verifies that the Forecast (ETS) node caps its horizon at the generated-values limit and that FINDPEAKS with distance walks only nearby peaks rather than all peaks.

### Distribution fitting

Code: `fns_lists.rs`.

FITDIST and the Fit Distribution node share `fit_distribution(data, family)`, following `scipy.stats.<dist>.fit` and R's fitdistrplus. The kernel fits one family to finite values using the Distribution node's parameterization (`DIST_SPECS`) so fitted parameters plug directly into the Distribution node. It returns parameter names and values, log-likelihood, AIC (`2k − 2·logLik`), the one-sample Kolmogorov–Smirnov statistic against the fitted CDF (smaller is closer), and sample size n, or `null` when the data cannot support the family (fewer than 3 values or values outside the family's support).

| Family | Parameters | Fit |
|---|---|---|
| `normal` | mean, stdev | maximum likelihood (the variance divides by n) |
| `lognorm` | mean, stdev of ln x | maximum likelihood on ln x; every value above 0 |
| `expon` | lambda | 1 / mean; no negative values |
| `gamma` | alpha, beta (scale) | Newton on `ln a − ψ(a) = ln(mean) − mean(ln x)` from Minka's starting value; every value above 0 |
| `weibull` | alpha (shape k), beta (scale) | Newton on the profile likelihood for k from 1.2, scale from k; every value above 0 |
| `uniform` | min, max | the sample's range |
| `beta` | alpha, beta | method of moments; every value strictly inside (0, 1) |
| `poisson` | lambda | the mean; non-negative whole numbers only |

The Fit Distribution node's all-families mode (`nodes/frames.rs`) fits every supported family and sorts results by AIC, lowest first.

### Unit conversion

Code: `nodes/convertUnits.ts`.

`CONVERT_UNIT_DEFS` defines the Convert node's unit table, keyed by the dropdown's unit ID (matching the Format Controller's ID wherever shared, such as `kmh`, `degC`, and `L`), with each unit's label, Excel code, and category (angle, length, mass, temperature, time, area, volume, speed, energy, pressure). Every conversion factor is relative to its category's local base unit (radian, meter, gram, second, square meter, liter, m/s, joule, pascal), and a unit's SI scale equals that factor times the base's SI scale (`CATEGORY_DIM`: 0.001 for gram and liter, 1 otherwise). Temperature is affine, with its `dim` unit operating in kelvin with an offset. The core's `convert_value` (`convert_units.rs`) converts through base SI and returns `null` for an unknown key or incompatible dimensions, which CONVERT reports as `#N/A`; `convert_unit_key` resolves CONVERT's unit argument by Excel code first and unit ID second.

Tests: `excelFunctions.test.ts` verifies that CONVERT runs the unit table (including °C to °F) and accepts only its own table entries, never `Object.prototype` properties.

### Index access

Code: `index_into` (`excel_functions.rs` and `nodes/list.rs`).

The INDEX node and the INDEX formula share `index_into` for scalars, lists, and matrices; the INDEX node adds Frame and Cube slicing and unit tagging on top.

- **Axis resolution:** An axis (`IndexAxis`) is a 1-based position, `undefined` for an omitted axis, or `null` for a blank axis. `resolve_axes` truncates fractional positions (`INDEX(x, 1.9)` selects row 1), interprets 0 or `undefined` as the entire axis (matching Excel's omitted `row_num`), and returns blank if either axis is blank; because the node and formula already map a blank setting to omitted ([[D86]]), only direct kernel callers see a blank position. A blank container returns blank.
- **Scalars:** A scalar behaves as a 1 × 1 table: position 1 or the whole axis returns the scalar, and any other index returns `#REF!`.
- **Single-index matrix access:** Given one index and no column argument, a one-row or one-column matrix traverses its items directly (matching Excel): `INDEX(m, 2)` on a one-row table `m` and `INDEX(TOCOL(x), 2)` both return the second value. Any multi-row, multi-column matrix treats a single index as a row selection.
- **Two-axis matrix access:** Selecting both whole axes passes the matrix through; selecting a whole column returns a list (with short ragged rows contributing blank); selecting a whole row returns a list; selecting a single cell returns that cell. On the INDEX node, a homogeneous matrix unit propagates onto each extracted number, whereas the unit-blind formula surface carries no unit.
- **Flat lists ([[D85]] columnsStayColumns):** A flat list is a single row, matching ROWS and COLUMNS. With one index, INDEX walks along the list (`INDEX(x, 2)` returns the second item and 0 returns the entire list). With two indices, the row must be 1 or 0 and the column picks the item: `INDEX(x, 1, 2)` and `INDEX(x, 0, 2)` return the second item, `INDEX(x, 1, 0)` returns the entire list, and `INDEX(x, 2, 1)` returns `#REF!` (just as `CHOOSEROWS(x, 2)` returns `#VALUE!`). Column-shaped outputs (TOCOL, BYROW, single-column MAKEARRAY) are one-column tables, so `INDEX(TOCOL(x), 2, 1)` returns the second cell.
- **Node sockets:** The INDEX node's position sockets are number lists (`numlist`), so wired position lists behave identically to formulas while typed positions act as single numbers. When a list connects, the node swaps its Row and Column sockets for a single Position socket, swapping back when a table connects (pruning cables first per [[B11]] maximalMerge); a typed number carries across between Position and Row. A blank, error, or empty array leaves the sockets unchanged (just as Filter's Column socket stays unchanged on an empty array) so a temporarily empty table keeps its cables. `indexAxes` in the saved graph records which socket layout is active.
- **Array positions:** A position argument may be a list or table of positions, matching Excel's array arguments: INDEX evaluates once per position and matches the positions' shape (`INDEX(x, p)` with `p` = 1, 3 returns a list of the 1st and 3rd items). When both axes are provided, they pair via Excel broadcasting (a list against a column expands into a table, and size mismatches pad with `#N/A`), and any pair selecting a whole row returns `#VALUE!`. A list of positions paired with a whole table axis selects those rows or columns, matching CHOOSEROWS and CHOOSECOLS. A blank inside a flat list of positions is skipped, and a list with no positions remaining selects the whole axis ([[D86]]); a blank inside a table of positions (including a blank row) returns `#SYNTAX!` at those cells because argument roles process it before the kernel (`input-roles`), whereas the kernel alone would return blank. A Frame or Cube accepts only one position per axis (`#VALUE!` otherwise).
- **Out-of-range wording:** Out-of-range indices return `#REF!` via `index_ref_error` (for example, "Row 5 is outside 1…3"), keeping wording identical on both surfaces.

Tests:

- `indexPosition.test.ts` verifies INDEX on a single row or column, multi-position array arguments, and the INDEX node swapping Row and Column for Position on a list with `numlist` position sockets.
- `formulaMatrix.test.ts` verifies that INDEX matches the INDEX node across whole-axis and rank-2 cases and returns `#SYNTAX!` for a blank row in a table of positions.
- `excelFormula.test.ts` and `blankArgIsExcelBlank.test.ts` verify that 0 or a blank position selects the whole axis and out-of-range indices return `#REF!`.

## Parity measurement

`formulaNodeParity.ts` measures mutual coverage between the node catalog and the formula registry. Both the report script and the ratchet test in `formulaNodeParity.test.ts` execute this single implementation ([[engineering#A gating metric has one implementation]]).

`measureParity()` inspects every visible catalog leaf (skipping hidden leaves, flattening pairs, and joining categories with " › ") against `formulaFunctionNames()` and emits one `ParityRow` per leaf:

- `excel`: the uppercase Excel function names the leaf represents, taken from the leaf's `excel` field or `NODE_EXCEL` (empty for Solenoid-native nodes).
- `excelCovered`: true when every name in `excel` dispatches (`excelCoverage`). An empty `excel` list is never marked covered because vacuous truth does not prove completeness ([[engineering#Completeness checks use every]]).
- `inFormula`: true when the leaf is reachable from a formula by name. This holds when any Excel name dispatches, when the despaced label dispatches (`despace` strips whitespace and uppercases, matching [[C51]] formulaNaming), when every name in the leaf's `fx` dispatches, when the language syntax itself covers the leaf (`LANGUAGE_LEAVES`: the four arithmetic operators, Comparison, Expression, and Equation), when the leaf creates a locked preset Expression node with a non-empty formula (detected by instantiating the node rather than listing it, per [[engineering#Lists of names are generated]]), or when it is an op family whose every op dispatches under `fx ?? despace(label)`. Argument families are excluded from `NODE_OPS` ([[C26]] opArgDistinct), so an aggregator option like GROUPBY's SUM does not count as coverage for SUM.

The measurement reports seven fields:

| Field | Meaning |
|---|---|
| `rows` | every visible leaf |
| `covered` | leaves with `inFormula` |
| `excelNamedGap` (gap A) | leaves with Excel names that are not all dispatchable: typing the name returns `#NAME?` even though the node appears in the Add menu |
| `nativeGap` (gap B) | Solenoid-native leaves with no formula name; not ratcheted because visual and input/output nodes have no formula counterpart |
| `inScope` | leaves with `inFormula` or Excel names, the exact complement of `nativeGap`; coverage claims use this denominator because `rows` includes non-function leaves like Slider and Note |
| `noNode` | dispatchable names claimed by no `NODE_EXCEL` entry |
| `untracked` (gap C) | `noNode` names that are neither in `EXCEL_GAP` nor marked `known` in the call table: the uncurated surface inherited from Formula.js; deliberately registered names count as tracked so the ratchet never fights the registry |

`excelNamedGapNames(m)` flattens gap A into a sorted, deduplicated list of undispatchable names, serving as the ratchet unit so closing even one name on a multi-name node is visible.

**The ratchet** pins gaps A and C in one direction only ([[C51]] formulaNaming, [[B16]] oneFormulaSurface):

- Checks enforce both subset directions: a new gap fails (live ⊆ pinned), and a closed gap still listed in the pin also fails (pinned ⊆ live), preventing stale pins.
- Failures are never resolved by widening a pin; instead, the gap is closed (register the function, add the node, or curate the name) or explicitly recorded as deliberate in `EXCEL_GAP` (`nodeExcel.ts`).
- Gap A stays empty so every Excel name claimed by a node dispatches; any entry there flags a node shipped without its shared-kernel formula registration ([[C17]] shareImpl).
- Gap C targets empty as well, containing only uncurated Formula.js names that survived curation (retired names are already blocked outright).
- Formula.js's internal helper namespace (`utils.symbols.ADD`, `utils.date.serialToDate`) is excluded from the Excel surface and never advertised as a function.
- `inScope` and `nativeGap` partition the catalog without overlap or omission so coverage denominators remain accurate.

**Reverse coverage: every curated function has a node ([[B11]] maximalMerge).** Every function with a declared arity in `FUNCTION_ARITY` must be reachable as a node via a catalog leaf's label, Excel name, or a documented alias pointing to the node or mode that performs the same job. Any new function without a node fails until it receives one or a documented alias. Pack functions are audited per pack via `auditFormulaPack`, and legacy Formula.js functions without a declared arity are excluded from this check.

Tests:

- `formulaNodeParity.test.ts` verifies that gap A and gap C neither gain new entries nor retain closed ones, that Formula.js internals are never advertised, that `inScope` and `nativeGap` partition the catalog, and that `excelCovered` requires every name (tested with a synthetic partially covered row since gap A is empty).
- `formulaNodeCoverage.test.ts` verifies that every function with a declared arity in `FUNCTION_ARITY` is reachable as a node.
