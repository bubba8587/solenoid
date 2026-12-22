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
7. **Error handlers:** `IFERROR`, `IFNA`, `ISERROR`, `ISERR`, `ISNA`, `ERROR.TYPE`, and `TYPE` receive their arguments verbatim before error propagation (see *Error-handling functions*). The type tests `ISBLANK`, `ISNUMBER`, `ISTEXT`, `ISLOGICAL`, and `ISBOOLEAN` answer FALSE for an error, and `ISNONTEXT` TRUE, cell by cell in a list (respecting `too_deep` and 2-D matrix support rules so `type_test_on_error` never accepts shapes that non-error dispatch rejects), as Excel's do, so `ISNUMBER(SEARCH("z", t))` is FALSE where nothing matches rather than `#VALUE!` (`type_test_on_error`, `eval.rs`).
8. **Error propagation:** The first top-level error argument returns immediately, normalizing Formula.js errors (`NA()` or body `#VALUE!`) via `V::as_error` so `CONCAT(NA(), "a")` returns `#N/A` rather than `"#N/Aa"`. Errors inside lists are not hoisted here; each route handles them. Branching functions (`IF`, `IFS`, `CHOOSE`, `SWITCH`) propagate errors only from their selector (`branch_selector`: `IF`'s condition, `IFS`'s conditions up to the first true condition, `CHOOSE`'s index, or `SWITCH`'s selector and cases checked before matching), both scalar and cell-by-cell when broadcasting, so untaken branches never fail the call (`IF(@qty = 0, 0, @total / @qty)` yields 0 when qty is 0, and `SWITCH(1, 2, NA(), 9)` yields 9, matching Excel). `COUNT`, `COUNTA` and `COUNTBLANK` receive errors directly so `COUNT` skips them, `COUNTA` counts them and `COUNTBLANK` doesn't count them as blank (`COUNT(1, NA())` is 1, `COUNTA(1, NA())` is 2 and `COUNTBLANK(NA())` is 0, matching Excel). One `CHOOSE` index (or collapsed `1×1` selector in `CHOOSE` or `IF`) chooses its argument whole, preserving a selected 2-D matrix intact, however the others' lengths differ (`CHOOSE(2, a, b)` is all of `b`), and a list of indexes chooses cell by cell.
9. **Matrix containment:** When any argument is a matrix and the function omits `matrixArgs`, `positional` functions return `#SHAPE!`, range functions flatten matrices row-major and continue, whole-list natives and ported Formula.js bodies (`known` false in the call table) return a single `#SHAPE!` ("{NAME} works on values and 1-D lists, not a 2-D matrix"), and internally registered element-wise functions proceed to broadcasting ([[#The dispatch ladder]]).
10. **Complex containment:** When any argument is or contains a complex value and `checksCx` is enabled, the call returns `#TYPE!` ("{NAME} doesn't compute on complex numbers, use the IM* family").
11. **Route:** The call dispatches as a whole-list native, a range function, or an element-wise broadcast (see *Argument routing*).

**A Formula.js error says why.** When a function answers a Formula.js error itself, rather than passing on one an argument brought, `Eval::call` names it in the message (`fx_error_from`): `#VALUE!` reads "ABS needs a number, not text" when the function was handed non-empty text ("NOT needs TRUE, FALSE or a number, not text" for `NOT`) and "{name} can't use one of its arguments" otherwise; `#NUM!` (shown `#DOMAIN!`) reads "{name} has no answer for these arguments: one is out of its range"; `#DIV/0!` reads "{name} divided by zero"; and `#N/A` reads "{name} has no value here: an argument is missing or nothing matched" (`NA()` keeps its plain message). A function that reads text by design (ARABIC, REPLACE, the IM, HEX2, OCT2, BIN2 and REGEX families; `reads_text`) never says "not text". The code never changes, only the message. An error from a LAMBDA's body is named by that body's own call, and a card's call (`core_call`, `engine_call` with `scan`) is named the same way (`eval::named_call`); a bare body (`engine_call` without `scan`, the Formula.js conformance suite) answers the code alone.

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
- **Lists under Excel shapers:** `TAKE` and `DROP` count a list's items as columns and return a list ([[formula-functions#Matrices and dynamic arrays]]). `INDEX` accepts a list of positions on both surfaces and returns a list ([[shared-kernels#Index access]]). `CHOOSEROWS` and `CHOOSECOLS` explicitly address rows and columns and therefore always return tables (`CHOOSECOLS(x, 1, 3)` is a one-row table). `SORT` and `UNIQUE` operate on rows by default and follow Excel strictly, leaving a 1-row list unchanged unless `by_col` is `TRUE` (exposed on the Sort and UNIQUE nodes as a Rows / Columns toggle defaulting to Rows); any friendlier list-specific behavior belongs on a node toggle or a distinct function rather than as an exception inside `SORT` or `UNIQUE`.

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

A broadcast function that answers a list for one value (`TEXTSPLIT`, `WRAPTEXT`, `REGEXEXTRACT` returning every match) still broadcasts over a list given where it takes one value, but if any cell's answer is itself a list, the whole call is one `#SHAPE!` ("{NAME} answers a list for each value it's given, so it takes one value here, not a list") rather than lists inside a list (`broadcast_call`, `eval.rs`). Excel keeps each cell's first piece and drops the rest, which reads as an answer while losing data. Arguments a broadcast function reads whole (`whole_positions`: the holidays of `WORKDAY` and `NETWORKDAYS`, `TEXTSPLIT`'s delimiters) take a list as one value and don't count toward the check.

Tests: `rangeRouting.test.ts` verifies output shape for every whole-sample function (`GCD`, hypothesis tests, pairwise sums, `MODE.SNGL`, `PROB`, `SERIESSUM`, `FVSCHEDULE`, `SUM`, `CORREL`, `SUMPRODUCT`, `NPV`, and siblings) and confirms that element-wise functions like `SQRT` still broadcast.

### Whole-list natives

Functions with `kind` set to `whole` (and not blocked) receive all arguments unchanged—preserving nulls and cell errors in place (`REVERSE([1, null, 3])` returns `[3, null, 1]`). List-returning functions with scalar arguments (`SEQUENCE`, `QUADRATICROOTS`) also declare `whole` so they never broadcast.

- **Top-level scalar null rule:** Before dispatch, any top-level `null` scalar argument makes the call return `null` unless the parameter is a declared setting or pick ([[input-roles]]), an empty argument slot (`TRIANGLESOLVER(3, 4, , , , 90)` still reaches its body), or the function is marked `nullableOk`.
- **`nullableOk` functions:** These decide blank handling themselves: `FILLVALUE`, `COALESCE`, matrix/array shapers (`SEQUENCE`, `WRAPROWS`, `WRAPCOLS`, `MMULT`, `MDETERM`, `MINVERSE`, `TRANSPOSE`, `MUNIT`, `TOCOL`, `TOROW`, `UNIQUE`, `SORT`, `SORTBY`, `FILTER`, `TAKE`, `DROP`, `MODE.MULT`, `FREQUENCY`, `RANDARRAY`, `RANDDIST`, `INTERPOLATE`, `HSTACK`, `VSTACK`, `CHOOSECOLS`, `CHOOSEROWS`, `EXPAND`), lambda hosts (`MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, `MAKEARRAY`, `GROUPBY`), the regression quartet (`TREND`, `GROWTH`, `LINEST`, `LOGEST`), and the criteria family (`SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `MINIFS`, `MAXIFS`, `COUNTIF`, `AVERAGEIF`).
- **`INDEX` and matrix functions:** `INDEX` is `whole` with `positional` prep for its matrix check. Matrix functions combine `whole` with `matrixArgs` so 1-D arguments also arrive whole (`TRANSPOSE` of a list produces a column, and `COLUMNS`/`ROWS` count a list as one row).
- **Vector direction (`free` vs. `axis`, [[D85]] columnsStayColumns):**
  - Before the matrix guard, a `free` function passes arguments through `read_vectors`: a one-column table (multiple 1-cell rows) unwraps to its items, a one-row table unwraps to its row, and wider matrices stay tables so grid modes (`INTERPOLATE`, `DIAGONAL`) receive their grids.
  - When the first vector argument arrived as a column, any flat list output wraps back into a one-column table via `as_column`, so `SUM(price * REVERSE(price))` for `price` = 10, 20, 30 evaluates element-by-element (10·30 + 20·20 + 30·10 = 1000) rather than forming a 3×3 grid (3600).
  - An `axis` function (`SORT`, `UNIQUE`, `TAKE`, `DROP`, `INDEX`, `ROWS`, `COLUMNS`, `VSTACK`, `HSTACK`, `TRANSPOSE`, linear algebra, `LINEST`, `LOGEST`, and LAMBDA hosts) receives tables unchanged and inspects rows and columns directly. LINEST and LOGEST are axis functions because their answer is coefficients, not a value for each input item: it is Excel's row whatever direction the data came in, while their body reads a one-column or one-row table as the one series it is.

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

**A formula never coerces text into a number, date, or logical** ([[C10]] socketLattice). Only explicit converters (VALUE, NUMBERVALUE, DATEVALUE, TIMEVALUE) and base-conversion functions whose purpose is parsing text (BIN2DEC, HEX2DEC, OCT2DEC, DECIMAL, ARABIC) parse text inputs. Complex-number functions (IMSUM, IMABS, and the rest) also parse strings such as `"3+4i"` as a recorded exception because Excel represents complex numbers as text, and criterion strings are governed separately (see [[formula-functions#Criteria]]).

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

`LAMBDA(p1, …, pn, body)` is a special form whose arguments are not eagerly evaluated. Calling `LAMBDA()` with no arguments returns `#VALUE!` ("LAMBDA needs a body…"). Every argument except the final body must be a bare name (`#VALUE!` "LAMBDA parameters must be plain names" otherwise), parameter names must be unique (`#NAME?` "LAMBDA parameter x appears twice"), and constant names are forbidden (`#NAME?` "e is a constant, so it can't name a LAMBDA parameter", [[C50]] lambdaBindsByName). Evaluating a LAMBDA produces a closure (`LambdaV`) capturing its parameters, body, and full defining environment so bodies can reference outer formula variables and return other lambdas. Calling a closure (`call_lambda`) clones the defining environment, binds parameter `i` to argument `i` (with missing arguments bound to `undefined`), and evaluates the body. A call passes exactly as many arguments as the LAMBDA has parameters (`#VALUE!` "This LAMBDA takes 2 arguments, not 1" otherwise), so no parameter is optional and Excel's ISOMITTED isn't offered (the author, 2026-12-10, restating an earlier refusal); an empty slot passes a blank.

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
| `GROUPBY(keys, values, λ)` | `(the group's values as a list)` | Two-column matrix `[key, result]` in first-seen key order keyed by value (`set_key`) over the shorter list's length; keys and results of different kinds are `#TYPE!`, a matrix holding one kind ([[value-semantics#The kinds]]), where the Group Lists card answers a Key/Value Frame. |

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
| `fx-fn` | A name in call position (next non-space character is `(`) that is a function (`formulaFunctionNames()`), one of a switched-off pack included, since it still answers. |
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


## Companion specs

- **Per-function behavior:** Per-function notes not determined by argument routing live in [[formula-functions]].
- **Shared kernels ([[C17]] shareImpl):** The Rust kernels shared between formula functions and card nodes live in [[shared-kernels]].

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
