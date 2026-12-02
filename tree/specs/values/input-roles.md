---
aliases: ["Input roles"]
tags: [spec, values]
---
<!-- [[D86]] blankRoles, [[C80]] blankArgIsExcelBlank, [[C24]] arraySemantics, [[C17]] shareImpl -->

# Spec: Input roles

Serves [[D86]] blankRoles (blank handling depends on an input's purpose), [[C80]] blankArgIsExcelBlank (formula empty slots), [[C24]] arraySemantics (data blanks), and [[C17]] shareImpl (cards and formulas share one declaration).

This spec defines what happens when a blank reaches an input: the four input roles, the shared role declaration, empty-slot evaluation, and placeholder display. How a blank arrives (unwired versus wired, `readInput`) lives in [[value-semantics#Reading an input]]; how blanks behave inside calculations (aggregates skip them, element-wise math propagates them) lives in [[value-semantics]]; error codes live in [[error-values]].

Rules that are decided but not yet implemented carry a `[decided <date>]` tag and a matching backlog item.

```mermaid
flowchart TD
    start["a blank where an argument<br>or input goes"] --> how{"what is it?"}
    how -->|"an empty slot:<br>a formula comma with<br>nothing typed (C80)"| ex{"Excel reads that slot its<br>own way (EXCEL_EMPTY_SLOT)?"}
    ex -->|yes| exv["that reading"]
    ex -->|no| dr{"a declared role?"}
    dr -->|yes| drv["the role's blank"]
    dr -->|no| ty["by the parameter's type:<br>0, FALSE or empty text"]
    how -->|"an omitted trailing<br>argument"| om["undefined: the<br>function's own default"]
    how -->|"a card input<br>with no cable"| lit["the typed literal on the card"]
    how -->|"a blank value: a cable or<br>variable holding blank"| role{"the input's role"}
    role -->|"data (undeclared)"| data["stays blank: value-semantics<br>says what the computation does"]
    role -->|setting| set["its declared blank, or<br>LEFT_OUT: the default"]
    role -->|required| req["#SYNTAX!: it is blank<br>and has no default"]
    role -->|picks| pk["dropped; none left is<br>the picks left out"]
```

## The roles

An input's role is chosen by purpose rather than socket type: a number socket can be data (`SUM` values), a setting (`ROUND` digits), or a pick (`INDEX` position).

| Role | Purpose | Blank behavior | Declaration |
|---|---|---|---|
| **data** | Values the node computes on | Genuine missing value: stays blank and follows [[value-semantics]] (aggregates skip it, element-wise math propagates it; all-blank data yields blank) | Undeclared (default for all inputs) |
| **setting** | Controls how the node behaves (count, size, mode, digits, bound, tolerance) | Treated as omitted, falling back to the node's default | `setting(blank)`: `blank` is the fallback value, or `LEFT_OUT` for the function's omitted-argument behavior |
| **required setting** | A setting with no sensible default | Returns `#SYNTAX!`: `"<label> is blank, and it has no default"` | `required` |
| **picks** | Positional selectors (which items, rows, or columns to take) | Blank picks are dropped; if none remain, treated as omitted | `picks()`, or `picks({ required: true })` when empty selection returns `#SYNTAX!` |

The goal ([[D86]] blankRoles) is to minimize silent blank outputs and surface missing required settings loudly as `#SYNTAX!`.

### By the shape of the value

Roles apply to scalar values and element-wise across lists and tables:

| Input shape | `setting` | `required` | `picks` |
|---|---|---|---|
| blank | Declared fallback | `#SYNTAX!` | Omitted (`#SYNTAX!` if required) |
| list with blank items | Each blank replaced in place by fallback | Each blank becomes `#SYNTAX!` in place | Blank items removed; empty result treated as omitted |
| table with blank cells | Each blank cell replaced by fallback | Each blank cell becomes `#SYNTAX!` | Each blank cell becomes `#SYNTAX!` in place (a blank row stays a row of errors so matrix shape is preserved) |
| error | Passes through unchanged ([[C24]] arraySemantics) | Passes through | Passes through |

For example, `ROUND` with digits `[1, blank]` rounds the second value to `0` decimal places, `INDEX` with positions `[3, blank, 1]` picks two items, and `INDEX(x, P)` with a blank cell inside table `P` produces `#SYNTAX!` in that cell and valid results elsewhere.

Tests: `inputRoles.test.ts` tests `applyRole` for every role across scalars, lists, tables, and errors, plus card, formula, and per-row cases (`ROUND` digits, `INDEX` positions, `CHOOSEROWS` indices, error settings, and blank data).

### Left out

`LEFT_OUT` is `undefined`, matching an omitted trailing formula argument ([[formula-language#Blank and omitted arguments]]). Formula kernels treat `undefined` as omitted (`TAKE` keeps the entire axis, `INDEX` takes the whole row or column), and cards map `undefined` to their default on read (such as `readRole(...) ?? 0` on `TAKE`, where `0` keeps all rows). An omitted size or position keeps the full axis where applicable. This intentionally diverges from Excel, where an empty cell in a size slot coerces to `0` (`TAKE(m, A1, 2)` with empty `A1` returns `#CALC!` in Excel, whereas Solenoid keeps every row).

Settings whose Excel blank is an explicit value rather than omission declare that value: `TEXTJOIN`'s `ignore_empty` defaults to `FALSE`, `XMATCH`'s modes default to `0`, and `ROUND`'s digits default to `0` ([[C80]] blankArgIsExcelBlank), so a blank variable behaves identically to an empty slot.

Tests:

- `blankArgIsExcelBlank.test.ts`: blank sizes keep their axis in `EXPAND`, `TAKE`, and `DROP`; blank `INDEX` positions take the whole axis; `XMATCH` and `XLOOKUP` blank modes default to `0`; undeclared data blanks still propagate as missing rather than coercing to `0`.
- `inputRoles.test.ts`: an empty list of `INDEX` positions behaves as omitted on both cards and formulas.

## The declaration

**MUST:** every role is declared once in `ARG_ROLES` (`src/graph/inputRoles.ts`), keyed by formula name and zero-based argument index, and shared by every surface:

```ts
TAKE: { 1: setting(LEFT_OUT), 2: setting(LEFT_OUT) },
ROUND: { 1: setting(0) },
CHOOSEROWS: { 1: picks({ required: true }), rest: picks({ required: true }) },
```

- `rest` applies to all variadic arguments past the highest numbered index (such as `CHOOSEROWS`'s `row_num2…`).
- Undeclared arguments are data; unlisted functions have only data arguments.
- Cards bind their sockets to formula arguments via `rolesFrom` so cards and formulas cannot drift ([[C17]] shareImpl):

  ```ts
  static inputRoles = rolesFrom("TAKE", { rows: 1, cols: 2 });
  static inputRoles = rolesFrom("INDEX", { index: 1, position: 1, column: 2 });
  ```

  One `ARG_ROLES` entry serves every operation sharing its signature (`TAKE` covers `DROP`; `ROUND` covers `ROUNDUP` and `ROUNDDOWN`; `CHOOSEROWS` covers `CHOOSECOLS`). Card-only inputs declare roles inline (`static inputRoles = { end: setting(LEFT_OUT) }`).

```mermaid
flowchart TD
    decl["ARG_ROLES (inputRoles.ts):<br>a role per formula argument"] --> f["a formula: apply_arg_roles,<br>at dispatch step 6"]
    decl -->|"rolesFrom: a card points<br>its sockets at the arguments"| c["a card: readRole,<br>then applyRole"]
    f --> k["the kernel gets the declared blank,<br>LEFT_OUT, or the picks with blanks dropped"]
    c --> k
```

The Rust core reads the mirrored `roles` and `blanks` tables from `crates/solenoid-core/data/call_traits.json`. Beyond the end of a function's `roles` array, the last two entries repeat periodically (`periodic` in `eval.rs`) to represent variadic `rest` parameters.

Tests: `inputRoles.test.ts` checks that every declared function exists, every argument index is within arity, `call_traits.json` matches `ARG_ROLES` argument by argument, and every card with declared roles reads them via `readRole` (TS) or `read_role`/`setting`/`required` (Rust).

## Reading

- **Cards.** TypeScript nodes read declared inputs through `readRole(this, key, inputs.key)` (`nodes/shared.ts`); Rust node bodies use `read_role`, `setting`, `required`, and `role_value` under `crates/solenoid-core/src/nodes/`. Unwired inputs use the typed literal (or blank if none, as with `CHOOSEROWS` indices); wired inputs use the cable value, where a blank cable overrides any typed literal ([[D86]] blankRoles). The card hides its inline literal field while wired so the override is visible. `applyRole` then resolves the value using the socket label for any `#SYNTAX!` message.
- **Formulas.** `apply_arg_roles` runs at evaluation step 6, after argument evaluation and before error propagation ([[formula-language#Calls]]). Empty syntax slots resolve via [[#Empty slots]], while runtime blank values resolve by role. Once settled by a role or empty-slot rule, the argument no longer triggers element-wise blank propagation. A required picks group (`CHOOSEROWS`) returns `#SYNTAX!` only when all picks are omitted, so `CHOOSEROWS(m, blank, 2)` returns row 2.
- **Computed columns.** Row evaluation applies the same rules per row: `ROUND(@Price, @Digits)` rounds rows with a blank `@Digits` cell to `0` decimal places, matching the `Round` card on a digits list containing a blank.
- **Shared kernels.** Kernels (`choose_axis`, `index_into`) never receive raw blank settings or picks — only resolved fallbacks, `LEFT_OUT`/`undefined`, or filtered pick lists.

## Empty slots

([[C80]] blankArgIsExcelBlank). An empty formula slot (a comma with nothing typed before the next comma or closing parenthesis) is an explicit syntax omission and resolves to Excel's empty-argument value for that parameter, regardless of role. A runtime blank value in the same position still follows its role above.

| Parameter type | Empty slot value | Displayed placeholder |
|---|---|---|
| number | `0` | `0` |
| logical | `FALSE` | `FALSE` |
| text | `""` | none |
| any (`IF` branches, `CHOOSE` values, `SWITCH` results) | `0` | `0` |
| setting Excel treats as omitted (`TAKE`, `DROP`, `EXPAND` sizes) | `LEFT_OUT` | bracketed behavior word |
| declared setting | declared fallback (`setting(blank)`) | fallback value, or bracketed word if `LEFT_OUT` |

- **Source of truth.** Empty-slot defaults derive from `ARG_ROLES` when declared, otherwise from parameter types in `FORMULA_SIGNATURES` ([[formula-language]]), with explicit per-function overrides where parameter names are ambiguous and repeating tails for variadic functions.
- **Excel-specific overrides.** Where Excel gives an empty slot a special value distinct from a blank cell, `EXCEL_EMPTY_SLOT` (`emptySlots.ts`) overrides the role: `TEXTJOIN`'s empty `ignore_empty` slot is `TRUE` (while a blank value is `FALSE`), and `XLOOKUP`'s empty `if_not_found` slot is omitted (returning `#N/A` on miss).
- **Blocked lookup functions.** `MATCH`, `VLOOKUP`, and `HLOOKUP` return `#NAME?` redirecting to `XMATCH` and `XLOOKUP`, so they need no empty-slot entries.

Tests:

- `emptySlots.test.ts`: evaluates every function with an empty slot in each position and verifies it matches typing the declared default explicitly, including `EXCEL_EMPTY_SLOT` overrides, while runtime blanks still follow their roles.
- `blankArgIsExcelBlank.test.ts`: verifies `TEXTJOIN`'s empty vs blank `ignore_empty` distinction and blocked lookup names.

## Placeholders

([[D96]] emptySlotShowsItsValue). Whenever an empty slot resolves to anything other than `""`, the UI displays it as muted upright placeholder text so implicit defaults are never invisible:

- **Formula editor.** `FormulaEditor` renders placeholders after the slot's whitespace via CSS generated content, taking layout space without modifying the underlying text so the caret steps cleanly past it.
- **Read-only formulas.** Card formula previews and the Function Reference display the raw typed formula without injected placeholders; placeholders appear only during editing.
- **Card setting fields.** Empty setting fields display their Fallback value upright (`10`, `1`, `FALSE`) or their `LEFT_OUT` Behavior label in brackets (`[all]` for full-axis sizes in `TAKE`/`EXPAND`, `[none]` in `DROP`), computed by `emptyFieldShown` (`emptySlots.ts`). Card settings bound via `rolesFrom` mirror their formula twin. Other empty fields follow [[inline-literal-maps#What an empty field is]]. Italics are reserved exclusively for Example placeholders.
- **Card–formula alignment.** A card's Fallback always matches its formula twin's empty-slot default. Where Excel's empty value is valid (`BESSELJ(0, n)`, `IMPOWER(z, 0)`, `ROMAN(0)`, rate `0`), the card uses that value as its Fallback; where Excel's empty value would error (such as degrees of freedom `0`, frequency `0`, or price `0`), the formula's empty slot adopts the card's Fallback instead (`CARD_FALLBACK_SLOT` in `emptySlots.ts`, mirrored in `data/call_traits.json` `blanks`).

Tests: `emptySlots.test.ts` checks placeholder strings, editor CSS content (and absence when read-only), and card empty-field display across `rolesFrom`, inline declarations, core traits, and required/undeclared fields.

## Choosing a role

1. Does the node compute on this value, or does the value configure how the node computes? Values computed on are **data**.
2. Does it select items, rows, or columns by position? **picks**.
3. Otherwise it is a **setting**: declare the node's existing unwired default (or Excel's omitted-argument behavior for a formula twin). Use **required** only when no sensible default exists.

## What each input kind does today

The role system replaced an older per-kind table where most non-data inputs propagated blanks. `docs/settings-audit.md` tracks the ~150 formula functions and cards covered in the initial audit; rows still tagged `[decided 2026-09-26]` are settings that still propagate until swept.

| Input kind | Role | Current wired-blank behavior | Example |
|---|---|---|---|
| operand (value computed on) | data | propagates per cell | `UPPER(blank)` → blank |
| reduction member | data | skipped, like `SUM` ([[C24]] arraySemantics) | `CONCAT(blank, "b")` → `"b"` |
| figure datum (chart values, KPI number) | data | renders an empty figure, never a `SolError` on a `chart` socket | Gauge, KPI |
| filter predicate (per row) | data | drops that row | Filter |
| distribution parameter (mean, shape, probability) | data | propagates | `NORM.DIST(x, blank, 1, TRUE)` → blank |
| mode selector (basis, type, method, delimiter, cumulative) | setting | default, or `#SYNTAX!` if required | `NORM.DIST(x, 0, 1, blank)` → density (`FALSE`); `TEXTSPLIT` blank delimiter → `#SYNTAX!` |
| shape or count (rows, columns, count, wrap width, window) | setting | default, or `#SYNTAX!` if required | `RUNNING("sum", x, blank)` → cumulative; `MAKEARRAY(blank, 3, f)` → `#SYNTAX!` |
| optional bound or tolerance | setting | unbounded or default tolerance | Clamp min, Is Close tolerance, Slice end |
| position | picks (or required setting when alignment matters) | dropped (`picks`) or `#SYNTAX!` | `INDEX` position, `CHOOSE` index, Get Row |
| check parameter (`Expect` bound or pattern) | setting | skips check and passes data through | Expect |
| presentation annotation (options, decimals, color) | setting | neutral default, never card styling | chart Options |
| filter condition column or comparison value | setting | omits condition (keeps all rows); unparseable value for column type matches no rows | List Filter, Frame Filter, `SUMIFS` |
| column reference (sort, group, or lookup column) | setting or required `[decided 2026-09-26]` | propagates (outputs blank Frame) | Frame Sort, Get Column |
| as-of Join tolerance | setting `[decided 2026-09-26]` | propagates | Join |
| control bound (Slider min, max, step) | setting `[decided 2026-09-26]` | falls back to card's own bound | Slider |

Two edge cases carry explicit constraints:

- **Reductions** skip blank data members rather than propagating them, matching Excel and SQL so one missing cell does not void an entire aggregate ([[C24]] arraySemantics).
- **Control bounds** must always resolve to finite working numbers (`±Infinity` breaks `<input type="range">`, playback wrap-around, and Tornado sweeps). Every consumer (`effectiveMin`, DOM attributes, external sweeps) must read the resolved bound rather than the raw input.

**Empty-string literals.** Many frame verbs ship with `""` as their default column literal ("no column chosen, pass Frame through"). Read raw input before calling `.trim()` (`const raw = readInput(inputs.column, this.stringLiterals.column ?? "")`) so a wired blank (`null`) stays distinguishable from an untouched card (`""`).

Worked examples:

- `RandBetween` bounds, `Color` A/B, and `COMPLEX` parts are data: a wired blank returns blank (not the `#VALUE!` an empty typed `Color` card produces).
- `Input Switch` is a relay with no literal: a blank on its active input passes through as blank.
- `Gauge` value and target are data (blanking the figure), while its scale bound is a setting (falling back to the card's bound so the gauge still renders).
- `Alert` range bounds are check parameters: a wired blank `High` leaves status unknown rather than falling back to the card's typed bound.
- Cards with formula twins match their twins on blank settings: `DDB`/`VDB` factor defaults to `2`, `DOLLAR`/`FIXED` decimals default to `2` element-wise, and `LOG` base / `GESTEP` step are settings while `B` remains data under other ops.

Tests:

- `wiredNull.test.ts`: verifies each worked case above alongside unwired literal defaults.
- `inputRoles.test.ts` (`"the settings sweep: formulas"`): tests blank modes, optional settings, and distribution parameters.
- `settingsAudit.test.ts`: verifies `docs/settings-audit.md` matches `ARG_ROLES` function by function.

## Where the check goes

Two guard-placement rules prevent silent bugs where the right role is checked at the wrong point:

- **Errors outrank blanks** ([[C24]] arraySemantics). Nodes that read settings and also scan a list for `SolError` must check errors first (`#DIV/0!` in `MIRR` cash flows with a blank `finrate` returns `#DIV/0!`).
- **Scope reads to the active op.** On multi-op nodes, read and validate only the inputs used by the active `op`. Hoisting an input guard above the `switch` turns a blank on an unused socket into a false error (for example, `TBILLYIELD` does not use `discount`).

## Writing a new node or function

1. Classify every input ([[#Choosing a role]]). Add settings and picks to `ARG_ROLES` and bind cards with `rolesFrom`.
2. Read data via `readInput` and declared roles via `readRole` — never `inputs.x?.[0] ?? this.literals.x` ([[value-semantics#Reading an input]]).
3. Ensure every downstream consumer outside `data()` reads resolved values rather than raw inputs.
4. Add tests covering blank settings (default), blank picks (dropped), required settings (`#SYNTAX!`), and unwired literals (see `inputRoles.test.ts` and `nodes/wiredNull.test.ts`).
