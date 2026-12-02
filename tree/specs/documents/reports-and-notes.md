---
aliases: ["Reports and Notes", "Dashboards"]
tags: [spec, documents]
---
<!-- [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, [[B18]] safeToShare -->

# Spec: Reports, Notes, Dashboards and the Knap template layer

Serves [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet and [[B18]] safeToShare. It covers what the system does and blocks, and the decision each behavior serves.

Two node classes hold markdown documents. A **Note** (`NoteNode`, `nodes/annotation.ts`) is a pure source: its frontmatter keys become typed output sockets and it mints no inputs. A **Report** (`ReportNode`, `nodes/report.ts`) is a pure sink for values: its template variables mint inputs, and it emits one rendered document. Both bodies are **Knap** templates. Knap is Obsidian's template language (the `knap` npm package, version 0.6.0), and `knapTemplate.ts` is the only module that renders with it (the overlay's Filters list reads the package's `standardFilterMetadata`). Both nodes emit a **DocumentValue** on a `document` output, which Write to Obsidian, the Document chip and a Report's own inputs consume. A **Dashboard** is the Report's sibling without the text: the same bones (inputs minted from what the author writes, values drawn by one shared renderer, a full-size window) laid out as a grid of boxes ([[#Dashboards]]).

## The DocumentValue

`documentValue.ts` defines the value every document cable carries. `makeDocument` is the one place the `__document: true` brand is stamped, and `isDocumentValue` checks the brand, never the structure, because a DocumentValue crosses React roots. Serializing it to markdown is the consumer's job, since each ref resolves by kind and a chart needs the DOM.

| Field | Meaning |
|---|---|
| `body` | The rendered markdown. Internal `` `=name` `` spans are still present; a consumer resolves them against `refs`. |
| `refs` | `name → value` for every span the body may contain. A Note's is always `{}`. |
| `frontmatter` | Optional YAML fields, serialized ahead of the body at write time. No producer sets it today: a Note's frontmatter travels inside `body` as text. |
| `sourceId` | The producing node's id, so the Document chip can open it. Runtime only: documents are recomputed, never persisted on cables. |
| `source` | The un-rendered Knap text. A Note sets it to its raw body so a Report can use the Note as its template. |
| `pages` | `[{ name, body }]`, one per record, present only on a mail merge. |
| `total` | The record count, present only when it exceeds `pages.length` (the merge hit the page cap). |

```mermaid
mindmap
  root(("a DocumentValue"))
    ["body: rendered markdown,<br>internal =name spans kept"]
    ["refs: name to value,<br>for those spans"]
    ["source: the raw Knap text"]
    ["sourceId: the producing node"]
    ["a mail merge only"]
      ["pages: name and body,<br>one per record"]
      ["total: the true count<br>past the page cap"]
    ["frontmatter: no producer sets it"]
```

A batch document's `body` is its page bodies joined by `PAGE_SEPARATOR` (`"\n\n---\n\n"`), for a consumer that reads one document.

Tests: `documentValue.test.ts`: the DocumentValue's shape (a Report carries no frontmatter key); the `document` socket's connection rules are in `socketReference.test.ts`.

## What an author types

A body is markdown with Knap tags. `hasKnapSyntax` treats a body as templated when it contains `{{`, `{%` or `{#` anywhere; a body without any of the three never touches the engine, and its node's `data()` stays synchronous.

| Syntax | Meaning |
|---|---|
| `{{ expr }}` | Print a value. `expr` is an identifier, a dotted path (`record.Name`), a literal, a comparison or logic (`a > 1 and b`), or `??` (fallback when undefined), followed by any number of `\| filter` or `\| filter:arg` stages. There are no arithmetic operators; the `calc` filter does arithmetic. |
| `{% if c %}` … `{% elseif c %}` … `{% else %}` … `{% endif %}` | Conditional section. |
| `{% for x in list %}` … `{% endfor %}` | Repeat. Inside, `x` and `loop` are bound. |
| `{% set n = expr %}` | Bind a template-local name. |
| `{# … #}` | Comment, may span lines, removed from the output. |

The filter set is Knap's `standardFilters` (`date`, `table`, `join`, `number_format`, `sort`, `slice`, `where`, `map`, `unique`, `sum`, `list`, `wikilink`, `yaml_property`, `highlight`, `calc` and the rest). Whitespace trim markers (`{{-`, `-}}`) are a parse error in this Knap version. Knap renders an undefined name as empty.

Nobody types the `` `=name` `` span. It is internal (see [[#The bare tag and the internal span]]).

### Root variables

`extractKnapVariables(body)` returns the names a template reads from its host: the ordered, de-duplicated root names, sorted by the offset of their first use. The root of `author.name` is `author`. A name is not a root variable when the template binds it itself: a `for` iterator and `loop` are local inside that loop's body, and a `set` name is local everywhere once the template sets it (it is removed from the result even when used before the `set`). A body with a syntax error still yields the names from what parsed, so sockets do not vanish mid-edit.

## The bare tag and the internal span

In a Report, a **bare tag** is exactly `{{ name }}` (optional inner spaces) or `{{ name | highlight }}`, where `name` matches `[A-Za-z_][A-Za-z0-9_]*`. Before the render, `embedBareVariables(body, inputs)` rewrites every bare tag whose name is one of the Report's inputs to the internal span:

- `{{ name }}` becomes `` `=name` ``.
- `{{ name | highlight }}` becomes `` `=name!` ``. The `!` is display-only tinting and is not part of the name, so `=rate` and `=rate!` share one input.

The rewrite walks tags left to right. A `{# … #}` comment is passed through verbatim before anything else matches, so a commented-out block never affects scope. A `{% for x in … %}` pushes `x` onto a shadow stack and `{% endfor %}` pops it; a `{% set n = … %}` adds `n` to a set of shadowed names from that point on. A bare tag is left for Knap when its name is shadowed or is not an input; a tag with any other filter, a path or an expression is never a bare tag. The input list is the Report's variable inputs, plus `template` when a template is wired and `records` when records are wired.

```mermaid
flowchart LR
    tag["a bare tag {{ name }}<br>naming a Report input"] -->|"embedBareVariables"| span["the internal span =name<br>(=name! with | highlight)"]
    span --> knap["Knap renders the body,<br>copying code spans as they are"]
    knap --> res{"each consumer resolves<br>the span by kind"}
    res --> screen["on screen:<br>inlineRefDisplay.tsx"]
    res --> write["Write to Obsidian:<br>obsidianMarkdown.ts"]
    res --> exp["the webpage export:<br>reportExport.ts"]
    other["any other use of a name:<br>a path, a filter, an expression"] --> data["Knap reads the<br>value's data form"]
```

After the rewrite the body goes through Knap. Knap copies a backtick code span through untouched, so the spans survive the render. Each consumer then resolves them by kind: `inlineRefDisplay.tsx` on screen, `obsidianMarkdown.ts` at write, `reportExport.ts` at export. The span grammar is `` /`=([A-Za-z_][A-Za-z0-9_]*)!?`/ ``: `obsidianMarkdown.ts` reads it in the markdown, and `noteInlineRefs.ts`'s `substituteRefCodes` reads the rendered `<code>` form for the screen and the export. `inlineRefDisplay.tsx` repeats the identifier grammar locally; `obsidianMarkdown.test.ts` checks that the write copy agrees.

A bare tag embeds the value as the canvas shows it. Any other use of a name reads the value's **data form**.

Tests: `noteInlineRefs.test.ts`: `substituteRefCodes` finds every span in source order and ignores a plain code span and a bare `=`; `obsidianMarkdown.test.ts`: the write copy of the span grammar agrees.

### The data form

`toTemplateValue(value, sourceType)` (`templateValue.ts`, apart from `knapTemplate.ts` so the Obsidian plugin can bundle the engine without the value modules) turns a wired value into what Knap reads. `sourceType` is the data type of the source socket feeding the input, because a `trueany` input cannot tell a date serial from a number.

| Value | Data form |
|---|---|
| null or undefined | `null` |
| error value | its code text (`"#DIV/0!"`) |
| Frame | rows: an array of `{ column: value }`, date columns as ISO text, error cells as their code, missing cells as `null` (`frameToTemplateRows`) |
| Cube | rows, where a cell may be nested rows (a sub-cube or sub-frame), a list, or a unit cell's display magnitude (`cubeToTemplateRows`) |
| DocumentValue | its `body` text |
| Mermaid | a fenced `mermaid` code block |
| LAMBDA | `lambdaToMarkdown` (display math, see [[#Write to Obsidian]]) |
| unit cell | its magnitude in the display unit |
| array | each item converted; items become ISO dates when the source type is a date type |
| number | the number, or ISO text when the source type is a date type and the number is finite |
| text, logical | unchanged |
| chart, picture, SVG | `null` (they have no data form; a bare tag embeds them) |

A date serial becomes `YYYY-MM-DD` when whole and `YYYY-MM-DDTHH:mm:ss` when it has a time part. This is the form Knap's `date` filter parses; the Format Controller's display format does not apply here.

## Rendering

`renderKnap(body, variables, { keepUnknown })` never throws. It returns `{ output, errors }`; when any error exists the output is `""`. Each error carries a line and column, and `knapErrorText` formats them as one `line:column message` line each. A render error makes the node's `document` output a `#SYNTAX!` error value whose message is that text; the card and overlay previews show the same lines in place of the rendered body.

**keepUnknown** is the Note's mode. Before the render, every `{{ … }}` tag whose leading identifier is neither a known variable nor a template-local (any `for` iterator, `loop` or `set` name anywhere in the body) is replaced by an index sentinel, and restored verbatim after. Bare, dotted and filtered tags on an unknown name all survive as literal text, so a template Note reads as a template on the canvas and writes to the vault with its tags intact. The leading identifier is the first variable the tag reads, found by Knap's own parser, so an operator (`{{ not done }}` leads with `done`) or a literal keyword (`{{ true }}`) is never taken for one, and a tag that reads no variable (`{{ "{" }}`) is not parked. The template-locals are collected over the whole body, ignoring scope, so a Note that loops over a frontmatter list never parks its own iterator. An `if` or `for` on an unknown name still renders empty, as Knap does, because a block region cannot be parked without evaluating it. A Report renders without keepUnknown.

The Knap render is the one asynchronous `data()` in the document family, and the engine and the input boundary await it.

Tests:

- `knapEngine.test.ts`: through the real engine and the input boundary, a Note's render is awaited, its bare tags arrive as spans and an embedded Note arrives rendered.
- `knapTemplate.test.ts`: the Knap language as the templates use it (`>=` and `<=` at equality, the newline after a block tag dropped), and the engine edges the help's Gotchas list, so a `knap` bump that fixes or breaks one fails and the help follows.
- `knapTemplateScope.test.ts`: a template's loop iterators, `loop` and `set` names render and are never parked as unknown tags, an iterator sharing a wired name is not rewritten inside its loop, and two records that render one page name get distinct names.

## Notes

### Fields and persistence

A Note persists `label`, `body`, `color` (a palette slot id, default `amber`), `width` (default 345), `height` (default 150), `collapsed` and `fieldTypes`. Everything else derives from `body`. `columnPicks` (per-frame-key column types recorded by the Solenoid Properties plugin) are read with an imported vault note and are not saved. `ImportObsidianNode` extends `NoteNode`, reusing all of the frontmatter machinery below and reserving an extra `path` output.

### Frontmatter becomes output sockets

`parseNoteFrontmatter(text)` in `noteFrontmatter.ts` is the pure parser.

- The block exists only when the first line trims to `---` and a later line trims to `---`. Without a closing fence there is no block and the whole text is the body.
- The render body is everything after the closing fence, with leading blank lines removed.
- The YAML between the fences is parsed with the `yaml` package (core schema, duplicate keys allowed). A line's trailing carriage return is dropped first, so a note saved with Windows line endings reads as Obsidian reads it. Where the core schema and Obsidian's js-yaml type a plain spelling differently, Obsidian wins: a signed dot-float (`-.5`) is text, and a signed or binary radix literal (`+0x1F`, `0b101`, `-0o17`) is a number. A key that repeats keeps its first occurrence. A parse failure yields no fields but still strips the block.
- Keys are trimmed; an empty key is skipped.

The field types are a subset of the socket data types with identical names, so the node maps a field to its socket by identity (`FIELD_SOCKETS` in `nodes/annotation.ts`). Each key's value is guessed into one:

| YAML value | Emitted value | Guessed type |
|---|---|---|
| number (plain) | the number (non-finite becomes null) | `number` |
| `true` / `false` | logical | `logical` |
| plain `YYYY-MM-DD` | rounded date serial | `date` |
| plain `YYYY-MM-DDTHH:mm`, with optional seconds and fraction and no zone (Obsidian's Date & time) | the date-time serial | `date` |
| plain complex text with an imaginary part (`3+4i`, `-2i`) | the text | `complex` |
| any quoted scalar | the text, always | `string` |
| other text, null or empty | the text or null | `string` |
| sequence of scalars | a list. All present items dates gives `datelist`; any complex (numbers allowed beside them) gives `complexlist`; all logical gives `logicallist`; all numbers or dates gives `list`; any other mix gives `strlist`, never typed by its first item; empty or all null gives `list` | list types |
| sequence whose every item is a sequence of scalars | a rectangular matrix (short rows padded with null), typed like a list of all its cells, lifted to rank 2 | `table`, `strtable`, `datetable`, `logicaltable`, `complextable` |
| sequence whose every item is a map of scalars, scalar lists or nested row lists | rows | `frame`, or `cube` when any row value is a list |
| a bare `{{ … }}` or `{% … %}` (YAML reads it as a flow map whose key is a map; the field is flagged `knapUnquoted`) | `#SYNTAX!` "Knap vars in frontmatter require quoted "{{var}}" syntax" on a `string` socket | `string` |
| any other map | null | `string` |

A non-scalar item inside an otherwise scalar sequence is kept as its YAML text. In a row, a plain ISO date or date-time stays as the text written; the column's type decides what it becomes. The date shapes are `noteDateSerial` in `nodes/dateSerial.ts`, and dates are written back by `noteDateText` (the day, or the day and time when it has one); the plugin reads and writes with the same pair.

A **frame** field builds a Frame (`rowsToFrame`). Columns are the row keys in first-appearance order, a missing key is a null cell, a list cell keeps its first scalar and a nested table cell becomes null. A column's type is the plugin's pick when present, else `date` when every present cell in that column read as an ISO date (`dateColumns`), else `logical` or `number` when every present cell is one, else `string` (`guessNoteColumnType` in `frame.ts`, which the Obsidian plugin also guesses with). Every cell passes through `coerceFrameCell` with its source text kept as `raw`, so a cell the type cannot read shows NaN over its text ([[C58]] tableInputRawText). A **cube** field is built by `recordsToCube`, which keeps a list value as a list cell. The row shape, `{ name: value }`, is the Script node's, so what one emits the other reads.

```mermaid
flowchart TD
    txt["the Note's text"] --> fence{"a --- block at the top,<br>with a closing ---?"}
    fence -->|no| body1["all of it is the body"]
    fence -->|yes| yaml["parse the YAML between"]
    fence -->|yes| body2["the body: after the<br>closing fence"]
    yaml --> key["each key"]
    key --> guess["its type guessed from the value<br>(or a type pin, reshaped<br>onto that rank)"]
    guess --> sock["an output socket of that type<br>(syncFields adds, retypes, removes)"]
```

Tests:

- `noteFrontmatter.test.ts`: each YAML shape and the socket it makes, what Obsidian's Properties editor writes back, a column's type deciding what its text becomes, and YAML's infinity reading as ∞.
- `noteFrontmatterCube.test.ts`: a row list whose values include a list is a Cube, so a list is never a string inside a cell.
- `noteNodeRanks.test.ts`: the socket for every rank, a matrix and complex text included.


**An imported note's body gives two more outputs.** The Import Obsidian Note node also mints `note-tasks` (a Cube, a row per checklist item) when the note has a checklist item and `note-tables` (a Frame, the note's tables stacked) when it has a table, holding what the Vault Folder node's columns of those names hold for one note ([[vault-read#The body as data]]). They come and go with the note's content as a frontmatter output does: a note that loses its last table loses the output, and the cables on it are dropped. A frontmatter key named `note-tasks` or `note-tables` keeps the name for itself. A Note node written in Solenoid mints neither (`bodyFields`, `nodes/annotation.ts` and `nodes/obsidian.ts`).

Tests: `noteBody.test.ts`: the two outputs minted beside the frontmatter's when the note has tasks and a table, neither for a note of prose, both removed when they leave the note, and a frontmatter key of the same name kept.

### Type pins

`fieldTypes[key]` is the user's pick, made from the glyph on the field row. A pin holds only the element family (number, text, date, logical, complex). On every sync the pin is reshaped onto the guessed rank (`typeAtRank`), so a scalar pin on a list value becomes the matching list type. A pin is dropped when either side is a frame or cube, and a pin for a key that no longer exists is pruned. Frame and cube rows show no picker. When a pin disagrees with the guess, `coerceScalar` converts each element: to number with `Number()` (logical gives 1 or 0, non-finite gives null); to text with `String()`; to logical as `true` for `1`, `"1"` or case-insensitive `"true"`; to date by parsing the text to a rounded serial.

### Reconcile

`syncFields()` reconciles the output sockets to the parsed fields and returns `{ removed, retyped }`. A vanished key's output is removed; a key whose socket type changed has its output removed and re-added under the same key; new keys are added. The `document` output (and a subclass's reserved outputs) is never touched. The node has no editor handle, so the caller cleans up cables: `dropStrandedFrontmatterCables` removes every cable from a removed key, and keeps a retyped key's cable only when `canConnect(newType, targetInputType)` still holds. After a retype the caller re-adapts downstream Format Controllers (`reconcileFcTypes`), because a pure retype fires no connection event.

The body is a local draft while the textarea has focus and reaches the node on blur; the card reconciles then and after a type pick, never per keystroke ([[B19]] spreadsheetHabits). A blur whose body equals the last reconciled body does nothing.

Tests: `noteFrontmatterSync.test.ts`: a retype judges each cable by the input's declared rung, keeping one into an adoptive input that adopted the old type; `noteFcPropagation.test.ts`: a retype re-adapts the Format Controllers downstream ([[type-propagation-on-in-place-socket-retype]]); `noteNodeRanks.test.ts`: a pin reshaped onto the value's rank.

### Knap in a Note

A Note's variables are its own fields: `templateVariables()` maps each field value through `toTemplateValue` with the field's socket type, so date fields read as ISO text. `data()` returns the field values plus `document`:

- With no Knap syntax, the document is `makeDocument(body, {}, …, { source: body })`, synchronously.
- With Knap syntax, the whole body (frontmatter block included) renders with keepUnknown. On success the document body is the rendered text; on failure the document is `#SYNTAX!` and the field outputs still emit.

A **quoted Knap field** (`total: "{{ price | round }}"`) puts its rendered value on its socket. After a successful render, `renderedFields` re-parses the rendered frontmatter and reads each such field's text the way an unquoted scalar would read (`guessScalarText`: blank, `~` or `null` gives null; then `true`/`false`, numeric, ISO date as a serial, complex, else text). It stores the value and guessed type keyed by the raw tag text, and a later sync reuses that rendered value while the tag text is unchanged. When the rendered type differs from the socket's and no pin exists, the node re-runs `syncFields` in a microtask, drops stranded cables, re-renders itself and reconciles Format Controllers.

### The Note card

The card (`NoteNode.tsx`) shows a title bar (collapse chevron, editable title, color swatch), a strip of field rows, the `document` socket and the body. Each field row shows the type glyph, the key, a preview and the output socket; an attached Format Controller formats a numeric preview. Frames preview as `rows×cols Frame`, cubes as `rows×cols×depth Cube`, matrices as `rows×cols Table`, lists as their first four items, and dates in `DD-MMM-YYYY` ([[C44]] dateSerials). The field strip renders even when collapsed, so its sockets and cables survive. The resize floor is 160 by 80 px, plus 22 px per field row and 6 px of padding when any row exists. A resize writes no undo entry; it autosaves on release. When standoffs exist, the release settles them a frame later (the solver measures the painted size) with this note pinned, so its partner re-aligns to it, never the reverse.

The read view renders the Knap output (variables from the last committed sync, keepUnknown) with the frontmatter stripped. A Note renders no `` `=name` `` spans, since it has no inputs. When the Knap render left the body unchanged, the rendered GFM task checkboxes are enabled, and ticking the Nth one toggles the source marker behind it (`toggleTaskMarker` in `noteMarkdown.ts`). The toggle asks the renderer rather than scanning lines: it flips each `[ ]`/`[x]` in the source in turn and takes the one that flips the Nth rendered box and no other, so ordered lists, blockquotes, callouts, code, comments and the frontmatter all count exactly as the read view counts them. Any other click enters edit mode.

## Reports

### Fields and inputs

A Report persists `label`, `body` (default empty), `width` (200), `height` (96), `collapsed`, `sideVars` and `pageName`. It has three fixed sockets:

| Socket | Kind | Role |
|---|---|---|
| `template` (Template) | document input | A wired Note used as the template text. |
| `records` (Records) | cube input, uncoerced (`rawInputs`) | The mail-merge rows. A Frame arrives as a Frame, keeping typed date columns. |
| `document` (Document) | document output | The rendered report. |

Every other input is a **variable input**: one `trueany` input per root variable of the active source, in first-use order. The names `template` and `records` are never minted as variables, and `record` and `index` are not minted while records are wired.

`activeSource()` is the wired template's `source` (else its `body`) when a template is wired, and the Report's own `body` otherwise.

### Socket reconcile

`syncRefs()` runs when the overlay commits a body. Without a template, the wanted inputs are the root variables of `body`; with a template, they are the persisted `sideVars`. Before the first compute, every `sideVars` name is also kept, so cables restored at load find their sockets before the template's value is known. Departing variable inputs are removed and returned as `removedInputs`, and the overlay removes their cables.

During `data()`, when the active source's variables differ from the current ones, `reconcileInputs` updates the key list immediately and changes sockets in a microtask: it adds new inputs, drops the departing inputs' cables through `dropInputCables` before removing them ([[input-cable-pruning#The ordering rule]]), then re-renders the card. `sideVars` is set to the active variables while a template is wired and cleared otherwise.

### Compute

`data(inputs)` does the following, in order:

1. Read `template` (kept only if it is a DocumentValue) and `records` (any non-null value).
2. Reconcile the variable inputs to the active source.
3. With a template wired, build a throwaway `NoteNode` from the source to read its frontmatter as **defaults**. A variable left unwired takes the template's field of the same name, and that field's socket type stands in for the missing source type.
4. Record each variable's value: the wired value, else the default, else null. The card rows and the on-screen spans read these (`refValue`), which also answers the fixed inputs: `refValue("template")` is the wired Note and `refValue("records")` the wired records (collected when lazy), each undefined while unwired. A variable counts as **present** only when wired or defaulted. An absent variable is left out of the template variables entirely rather than set to null, so a bare filter argument like `list:numbered` falls back to the word and `{{ x ?? "none" }}` works.
5. Build `refs` from the variables, adding `template` (the wired DocumentValue) and `records` (the wired value) when present.
6. Rewrite bare tags (`templateSource`). When records are unwired and no Knap syntax remains, return `makeDocument(src, refs)` synchronously.
7. Otherwise go async. If the template source has Knap syntax, render the throwaway Note first, so an unwired variable defaults to the field's rendered value rather than its tag text. Convert every present variable with `toTemplateValue` (a lazy frame reference is read in full first). With a template wired, the `template` variable is the raw source text.
8. With records wired, convert them to rows (a Frame or Cube becomes rows; anything that is not an array of plain objects contributes nothing), bind them as the `records` variable, and run the mail merge. Without records, render once.

```mermaid
flowchart TD
    r["read template and records"] --> rec["reconcile the variable inputs<br>to the active source"]
    rec --> def["a template wired: its<br>frontmatter gives defaults"]
    def --> vars["each variable: wired value,<br>else default; absent ones left out"]
    vars --> bare["rewrite the bare tags"]
    bare --> knapq{"records wired, or<br>Knap syntax left?"}
    knapq -->|no| sync["the document, synchronously"]
    knapq -->|yes| conv["async: convert the variables<br>to template values"]
    conv --> merge{"records wired?"}
    merge -->|yes| pages["a mail merge:<br>one page per record, up to 500"]
    merge -->|no| once["render once"]
```

A render or page-name error yields `#SYNTAX!` on `document`. `templateVars` (the data form of every input as of the last compute) and `pages` stay on the node for the overlay and the export. `renderedBody()` re-renders the current source against the last compute's variables for the webpage export; errors render as empty.

### Mail merge

`renderKnapPages(body, variables, records, nameTemplate)` renders one page per record:

- The first `MAX_PAGES` (500) records render; the rest are dropped, and `total` reports the true count.
- Each page renders the body with the host variables plus `record` (that row) and `index` (1-based).
- The page name is `nameTemplate` (the Report's `pageName`) rendered with the same variables and trimmed; a blank result names the page by its index.
- Names are unique ignoring case: a repeat becomes `Name (2)`, then `Name (3)`, and so on, so a batch never writes two pages into one note.
- The first page whose body or name fails to render stops the batch, and its errors become the document's `#SYNTAX!`.

The document carries `pages`, the joined body, and `total` when truncated. `batchTruncation(total)` returns `{ truncated, shown, total }` for the callers that say "500 of N": the overlay's stepper and Write to Obsidian.

Tests: `mailMergeSeed.test.ts`: the Mail Merge seed, the worked example of the two fixed inputs (a template Note wired into Template, its tags the inputs and its frontmatter the defaults; a ledger wired into Records, one page per row named by the page name), each page keeping its frontmatter, and the batch reaching Write to Obsidian.

### The Report card

The card (`ReportNode.tsx`) is an anchor, not an editor. It shows the Template row, the Records row, a divider, one row per variable input (label plus the ref preview described below, formatted by an attached Format Controller), a divider, and a hero box. The hero is the Document chip, which opens the overlay, or the error code when `document` is an error; clicking an error with an origin flies to the node that minted it. Collapsed, every input converges on one pill (`CollapsedInputPill`) so cables survive.

## On-screen rendering of the span

`InlineRefBody` renders a Report preview. It sets the sanitized HTML imperatively, finds every `<code>` element whose text matches `^=name!?$`, replaces it with an empty `<span>`, and portals an `InlineRefValue` into each. React never owns the parsed HTML, so re-renders do not orphan the portals. Each `InlineRefValue` subscribes to the cable-value store and re-renders only when its own `refValue(name)` changes.

`InlineRefValue` is the one renderer both surfaces draw values with: the Report's preview places it in the text, a Dashboard places one per box ([[#A box]]) with `rich` (a Frame's 25 scrolling rows) and `fill` (a chart sized to its container, uncapped). Either way it knows the node feeding the ref, and through it: a Record's pager and a Choice Ladder's actions step that node, as a Display's do; a KPI card draws in its Value input's format (`valueFormat`); and a document's own spans resolve each value through the Report that made the document (its `sourceId`), so that Report's Format Controllers apply wherever the document is shown.

The formatting annotation for a span is the Format Controller docked on that Report input, else one reachable upstream through passthroughs (`resolveRefAnnotation`). A Frame embed reads per-column formats from the node feeding the input, not from the Report.

| Value kind | Rendered as |
|---|---|
| number | `formatNumberWithAnnotation` when an annotation exists, else `formatScalar` |
| date | `formatNumberWithAnnotation` on its serial when an annotation exists, else `DD-MMM-YYYY`; the card rows and the webpage export read the same |
| text | the annotation's text case, else as is |
| logical | the annotation's logical style |
| complex | complex formatting, with the annotation when there is one |
| unit cell | magnitude in the annotation's display unit, then formatted as a number |
| list | the first four items formatted, in brackets, with `…` when longer |
| null or missing | `—` |
| error | its code, error-styled, with the error tooltip |
| LAMBDA | KaTeX display math `f(p1,\,p2) = <body as LaTeX>` (`formulaToLatex`). It falls back to `λ(params) = expr` plain text while KaTeX loads or when the body does not convert. Parameter descriptions add a "where" legend. The annotation's `lambdaView` can pick `signature` (`λ(params)`), `mono` (plain text in monospace) or `syntax` (formula-highlighted) instead of the default `katex`. |
| chart | the chart figure at the container's width (at most 640 px, 320 when unmeasured) and 200 px high, with the annotation's font scale; KPI and scale cards render without waiting for a width |
| Mermaid | the diagram (`MermaidView`) |
| picture | an `<img>` at the value's height, or "no image attached" |
| SVG | the sanitized figure (`SvgFigure`) with the selected layer highlighted, or "no SVG loaded" |
| Frame | a grid (`FrameDisplay`), 25 rows by 12 columns and scrollable in the Report overlay |
| Cube | the compact cube display |
| DocumentValue | its body as markdown with the frontmatter stripped; its own spans substitute from its `refs` as preview text, and a name its `refs` lack stays a literal span |

In the Report overlay every figure kind (chart, Mermaid, picture, SVG, Frame, Cube, document) folds under a titled collapsible bar, open by default; the title is the value's title or the input name. The `!` flag tints only the inline text forms. A united value reaches a Report input with its unit tag stripped (a Report is not unit-aware; see [[unit-flow]]), so a unit shows only through a resolved annotation.

### The view of a Frame embed

A Frame embed in the Report overlay carries a Show as Cards button beside its bar (Show as Table once switched): the Table popup's Cards view (`FrameCards.tsx`, the component a Dashboard box's Show as Cards draws), laid out as a grid across the preview's width and running with the text rather than scrolling in its own column. The choice is kept per input on the Report (`refViews`, name → `"cards"`, saved with the document), so it holds for every page of a mail merge and for the Records input too; a view whose input leaves the card is dropped (`keepRefViews`). It overrides a frame's own view (a Pivot, a Profile) as a Dashboard box's does. The Report card's rows, an embedded document's spans and Write to Obsidian are unaffected: the vault still gets a markdown table.

Tests: `reportRefViews.test.ts`: the view saved per input and loaded back, dropped when its input leaves and kept on Records.

`refPreview` is the short text form that the card rows and the webpage export use: the inline text forms above, and for a figure the value's title, the selected layer (SVG) or the kind word (`chart`, `diagram`, `image`, `svg`, `frame`, `cube`, `document`).

Tests: `reportShowcaseSeed.test.ts`: the Report Showcase seed renders each embed path end to end through a bare tag (a scalar, an inline Frame table, a chart, a LAMBDA as a KaTeX equation, a Mermaid diagram, an embedded Note), and the mail-merge Report renders one page per record.

## The markdown renderer

`renderNoteMarkdown` (`noteMarkdown.ts`) renders all Note-shaped text: Note cards, the overlay, a document embed and the webpage export. It is its own `marked` instance (GFM, single newlines as line breaks), so help prose and catalog descriptions (`Markdown.tsx`, `descriptionMd.ts`) are unaffected, and an error code in a description is never a tag. It returns unsanitized HTML, and every caller sanitizes. Before parsing, outside fenced code, it removes `%% comments %%` (a comment alone on its line takes the line with it) and trailing ` ^block-id` markers. Extensions:

| Form | Rendered as |
|---|---|
| `[[target#heading\|alias]]`, `![[…]]` | a `sol-md__wikilink` span (the embed variant for `!`); its text is the alias, else the target plus heading |
| `#tag` at a word start (the start of the text, or after whitespace or an opening bracket) | a `sol-md__tag` span. A tag is `#`, then letters, digits, `_`, `-` or `/`, not all digits, as Obsidian reads one; Vault Folder's `tags` column reads inline tags by the same rule (`TAG_BODY` in `vaultCube.ts`). An error code (`#NAME?`, `#DIV/0!`, `#N/A`) and an all-digit tag (a heading count) are not tags. |
| `==text==` | `<mark class="sol-md__hl">` |
| `$tex$` (no space just inside the dollars, no digit after) and `$$tex$$` | KaTeX once its chunk has loaded, else the source in a pending span; a KaTeX failure shows the TeX escaped |
| `> [!kind]± Title` | a callout. The kind picks an icon and, for failure, fail, missing, danger, error and bug, the danger ink. An unknown kind reads as `note`, and a blank title uses the capitalized kind. |

KaTeX loads lazily (`katexLoader.ts`): `useKatexRender` starts the load, `useKatexReady` only listens, and a site re-renders when the chunk lands. In the app KaTeX renders HTML output only, with no MathML copy; the webpage export renders MathML only.

Tests: `noteMarkdown.test.ts`: Obsidian's inline forms (wikilinks with their alias, heading and embed forms, tags and what isn't one); `noteTaskToggle.test.ts`: the Nth rendered checkbox ticks its own line; `knapHighlight.test.ts`: the editor's highlighting keeps every character and marks the tag and markdown tokens.

## The overlay

`ReportOverlay.tsx` is the editing surface. `reportStore` holds which node is open and whether the panel is docked. While one is open and docked, the root element carries `html.sol-report-docked` (see [[layout-chrome]]). Closing clears the dock. The Document chip opens whichever Report or Note produced a document, in whichever graph holds it (`documentSource.ts`), a composite's inside included; the overlay resolves the open id the same way and shows nothing, with Esc idle, when it finds no such node.

Opened on a **Note**, the panel is read-only: the title, the dock and close buttons, and the note's raw body rendered with its frontmatter stripped. This panel does not run the Knap render.

Opened on a **Report**:

- **Source pane.** A transparent textarea over a highlighted backdrop (`knapHighlight.ts`: markdown structure plus Knap tokens inside every tag, every character preserved and escaped first). Typing keeps a local draft ([[B19]] spreadsheetHabits). The draft reaches `node.body`, with an autosave and a socket reconcile, on blur, on close (Escape, the close button, a backdrop click) and on switching to the Preview tab; inserting an embed commits it at once. With a template wired, the pane shows the template's highlighted source read-only, under "Template from the wired Note. Edit it there."
- **Preview pane.** Renders `templateSource(draft)` against the last compute's `templateVars`, 250 ms after the last keystroke. It renders from a debounced copy of the draft because re-parsing on every keystroke would remount the whole pane, jumping the scroll and remounting embeds. The previous render stays up while the next one settles. Errors replace the preview with their `line:column` lines.
- **Embed Note.** Lists every Note in the graph. Picking one inserts `{{ <name> }}` as its own paragraph at the caret (the Note's addressable name, minted if missing), mints the input, and wires the Note's `document` output to it.
- **Filters.** A searchable list of every standard filter with its example; a click inserts ` | <example>` at the caret.
- **Export.** The webpage export, when the site chrome allows it.
- **Dock.** Toggles a right-side docked panel (440 px, `--report-dock-w`) with no backdrop. Docked, a small Draft/Preview toggle replaces the side-by-side split; on mobile, a full-width tab bar does the same. The Dock button shows on desktop only, since on a narrow screen the report is already full-screen. Docked, the canvas area narrows by the dock width, and the viewport-fixed nav pill, HUD column, socket legend and command palette shift left with it.

**Layout.** On desktop, the overlay is positioned beneath the Header and fills the remaining height of the canvas. At a viewport width of 760 px or less the side-by-side split becomes Draft and Preview tabs, decided by width alone, never by device detection. An image or SVG embed with nothing loaded shows a quiet inline hint ("no image attached", "no SVG loaded"), not an error. A Frame embed never scrolls vertically, so its chip stays in view; a wide one scrolls sideways.

Embed Note and Filters are disabled while a template is wired. With records wired, the preview shows one page at a time. A header row holds a stepper (`‹`, `name.md`, `i / N`, `›`), "first N of M" when the merge was capped, and the **Page name** field, which commits on blur or Enter and recomputes the graph.

## Write to Obsidian

Write to Obsidian's Note target takes a DocumentValue on `in` and writes markdown that Obsidian renders natively, never HTML. It acts only from its Run button and loads disarmed ([[B18]] safeToShare). Run refuses, with a status message, when the node is disarmed, the vault is the read-only demo vault, the app has no filesystem (web), no vault folder is set, the note has no name, the input is an error (the message is its code) or the input is not a document. The Properties target (rows to frontmatter) is a separate behavior of the same sink and is not covered here.

**Target.** The `path` input or literal names the note; a leading `folder/` prepends to the node's subfolder and a trailing `.md` is dropped. A blank name falls back to the node's label, then `note`. Path segments that are empty, `.` or `..` are dropped, so a write cannot leave the vault. File names pass through `sanitizeName` (the last path segment, with `<>:"|?*` and control characters removed). Preview reports the action it would take (Create, Overwrite, Append to, Rewrite the block in) with a character count.

**Pages.** A document with `pages` writes one note per page, named by the page; a page whose name sanitizes to nothing takes the target name numbered by its position (`Report-2`). A name already taken in this run, ignoring case (two pages that sanitize alike, or a page named like a numbered fallback), gains ` (2)`, ` (3)` and so on, so pages never overwrite each other even on a case-insensitive filesystem. A merge with no rows (`pages` empty) writes nothing, and the status says so. A document without `pages` writes one note under the target name. The status reads `Wrote N notes` (or `N of total` when capped), plus any asset count.

**Markdown assembly.** For each page, `assembleDocumentMarkdown` resolves every distinct span name once through the resolver, replaces each span with the result, and prepends the frontmatter YAML when the document carries `frontmatter`. A `` `=name!` `` span whose result is one non-empty line becomes `==result==`; a block result is left unmarked, since an embed cannot sit in a mark. An empty result removes the span. The resolver is a callback, which keeps the DOM render and the file writes out of the pure module. It maps values as follows:

| Value | Written as |
|---|---|
| Frame | a GFM pipe table, cells formatted by column type (`formatFrameCell`), `\|` escaped and newlines turned into spaces; a frame with no columns writes nothing |
| Mermaid | a fenced `mermaid` block |
| LAMBDA | `$$` display math `f(params) = body` plus a "where" list (`- *param* — description`); a body that does not convert writes `` `λ(params) = expr` `` |
| DocumentValue | its body without its own frontmatter |
| picture | a web URL as `![alt](url)`, the alt's brackets and backslashes escaped, its line breaks spaced, and the URL's spaces, parentheses and angle brackets percent-encoded; an attached file (a `data:` URL) written as an asset and embedded as `![[file]]`; any other source writes nothing |
| chart | the source node's live SVG (or the SVG a provider supplies, such as the Gantt figure) rasterized to PNG at 2 to 4 times scale (targeting at least 640 px wide), written as an asset and embedded as `![[file]]`; nothing when the chart is not on the live canvas or is under 8 px. The vault has none of the app's CSS, so computed styles are baked into the SVG first. A live element is sized from its measured box, since a recharts root has no reliable intrinsic size until drawn; a provider's SVG from its root `width`/`height` (unit stripped), else its `viewBox`. This is why charts write only from the Run click. |
| null | nothing |
| anything else (a number, text, a logical, an error, a list, a unit value, a complex, a Cube) | the text the screen shows: `refPreview` with the source Report's format pick for that ref (`resolveRefAnnotation`) |

Assets are named `<note name>-<ref name>.<ext>` with `#`, `^`, `[`, `]` and `|` removed (each would break the wikilink), and go to the asset subfolder setting, else beside the note. The embed takes Obsidian's shortest-path link (`assetLinkTarget`): the bare file name when no other file in the vault shares it, ignoring case, else the asset's vault path, so a same-named file in another folder never takes the embed. The vault is listed once per write, six folders deep with hidden folders skipped (`listVaultFiles`); a failed listing links by bare name. An asset name already written in this run, ignoring case, gains ` (2)`, ` (3)` and so on. A rerun writes the same names, overwriting the previous run's assets. A chart's source node is found by following the cable into the producer's input of the same name.

**Modes.** `mergeNoteText(existing, md, mode, blockName)`:

- `overwrite`: the note becomes the markdown.
- `append`: the markdown is added after the existing text, with trailing whitespace trimmed and one blank line between.
- `block`: the writer owns the span between `%% solenoid:begin <label> %%` and `%% solenoid:end %%` (`managedBlock.ts`). An existing pair outside code fences has its span replaced; otherwise a new pair is appended after one blank line, and an orphan begin marker is left alone. An end marker closes the nearest begin marker of any name before it, so an orphan never pairs with a later block's end and a rewrite never swallows the text between them. Content carrying `%%` outside a fence is refused, since Obsidian would hide it.

A note that does not exist yet is written as the markdown (wrapped in markers for `block`). In `block` mode the writer's addressable name keys the pair, so two writers own two blocks; the markers are Obsidian comments, hidden in reading view. An unclosed code fence runs to the end of the note.

**Patching an existing note's frontmatter** ([[vault-bridge#What every VaultBridgeFx holds to]]). `frontmatterPatch.ts` is the one writer of a note's YAML: it patches the raw text line by line and never parses and reserializes, so every byte the write did not target stays identical, and what it writes uses Obsidian's block style. Write Properties, the stamp and every other note write go through it. `frontmatterPatch.test.ts` proves untouched bytes identical and a cube round-trip unchanged. A key whose note text already reads back as the value (`url: https://x`, which the writer would quote) is unchanged and is not rewritten (`readsAs`). A cell holding an error is refused at planning (`cellError`, the row's `held` reason) and never written; a number with a unit writes as it shows, in its own unit, and a date anywhere in a cell as its day. Reading stays permissive: any spelling Obsidian or a person writes still parses (`noteFrontmatter.ts`).

**Frontmatter YAML** (`frontmatterToYaml` in `obsidianMarkdown.ts`; `yamlScalar` is shared with `frontmatterPatch.ts`). The block is `---`-fenced with a trailing newline, keys in insertion order, and empty when there are no keys. A list is a block sequence (`key: []` when empty). A scalar is written bare unless YAML would misread it:

- null is empty, a finite number is bare, ∞ and −∞ are YAML's `.inf` and `-.inf`, which the note reader reads back as ∞ ([[C24]] arraySemantics; `.nan` reads blank), NaN is quoted, and a logical is `true` or `false`;
- text is quoted when it is empty, has surrounding whitespace, contains any of `:#[]{}",` or a newline or tab, reads as `true`, `false`, `null`, `yes`, `no`, `on` or `off` in any case, starts like a YAML number (an optional sign, then a digit or a dot and a digit: `+1`, `-.5`), starts with a YAML indicator (`*&!|>%@'` or a backtick, or `~`), is a bare or space-followed `-` or `?`, or is an infinity or NaN word (`.inf`, `-.inf`, `.nan`, any case); a test reads every such value back through the `yaml` package;
- quoted text is a double-quoted scalar with backslash, quote, newline, carriage return and tab escaped, so a multi-line value stays valid on one line; text holding a character YAML calls non-printable (a C0 or C1 control other than tab and line breaks) is quoted with it escaped as `\xNN`, since js-yaml refuses a block that holds one raw.

A key is quoted by the same rules as text, so a key YAML would read as anything but itself (`007`, `1.50`, `null`, `~`, `yes`) reads back as typed, and `<<` is always quoted, since js-yaml takes a bare one as a merge key and refuses the block.

**A property write never copies the body's data into the frontmatter.** The columns the Vault Folder node reads for a note without their being its properties are never written back: the file columns, `note-tasks`, `note-tables` and `backlinks` (`BUILTIN_READONLY`). A column that came from an inline field in the note's body (`Owner:: Ada`, read by Vault Folder's Fields box) is treated the same way when the note's frontmatter has no such key: the same value is `unchanged`, and a different one is `refused` with "an inline field in the note's body, edit it there" (`resolveKeyOrField`). So reading a folder and writing it straight back changes nothing.

**The Tasks target ticks checklist items.** Set to Tasks, the Write to Obsidian node reads only its `rows`, and each row sets one checklist item's mark in one note. A row needs three columns: `path` (the note), `line` (the item's line in the note's file, a whole number from 1) and `done` (TRUE or FALSE). These are the columns an Unnest node gives from the Vault Folder node's `note-tasks`, so the usual chain is Vault Folder with Tasks ticked, Unnest, whatever decides `done`, then the write. A row missing any of the three is left out of the plan. Auto never picks this target: it is chosen by name.

- **Only the character between the brackets changes** ([[vault-bridge#What every VaultBridgeFx holds to]]; `planTaskMark` and `setTaskMarks`, `noteBody.ts`). `done` TRUE makes the mark `x`, leaving an `x` or `X` already there as it is. `done` FALSE clears an `x` or `X` to a space, and leaves any other mark (`/` in progress, `-` cancelled) alone, so a custom status is never wiped. Every other character of the note, its line endings included, is written back as it was.
- **A row is refused when its line is not the item it named.** A line that is no checklist item, is inside a code fence or is past the end of the note is refused with "line N is not a checklist item". When the rows carry a `task` column, the item's text on that line must still read as that text, or the row is refused with "the item at line N has changed": a note edited since it was read is never ticked on the wrong line.
- **The plan** has a row per task row: `path`, `key` (`line N`), `before` and `after` (the mark with its brackets, filled by Preview) and `action` (`update`, `unchanged`, `refused` with its reason, or `unreadable` for a note that cannot be read).
- **Run** writes each note once, with every mark its rows update, and reports the items changed, the notes written, and the rows refused or failed. It stamps nothing and adds no completion date. The guards are the Note target's: only Run writes, the node loads disarmed, and the demo vault refuses.

**Stamp.** When `stamp` is on and exactly one note was written, the note's frontmatter gains a `solenoid:` link to a `Solenoid/<doc>` stub note through `patchFrontmatter` ([[vault-bridge#What every VaultBridgeFx holds to]]), and the stub note is merged. Stamping never fails the write. This is the only frontmatter write on the document path; a Note's own frontmatter reaches the vault as the text of its body.

Tests: `noteBody.test.ts`: a mark set, cleared and left alone by what it holds; a line refused for being no checklist item, in a fence, past the end or no longer the item read; the note written back with only the marks changed; the body-derived columns left out of a property write, and an inline field unchanged when equal and refused when not. `run-graph-vault.test.ts`: the Tasks target over a copy of the sample vault refuses while disarmed, previews, changes one character of the note per item ticked, and finds nothing to change on a second Run. `frontmatterPatch.test.ts`: untouched bytes stay identical, and a cube round-trips through a note unchanged; `managedBlock.test.ts`: a block between markers is appended once and replaced in place after, each name owning its own; `obsidianMarkdown.test.ts`: values written as YAML, quoted where a plain scalar would misread and never splitting a line.

## Webpage export

The overlay's Export button writes one self-contained `.html` file (`reportExport.ts`), through the native save dialog on desktop or a download on web. There is no PDF export, and no markdown export from the overlay; the vault write is the markdown path.

1. Take `renderedBody()` (a mail merge joins its pages with the page rule; a merge with no rows exports an empty body under the title).
2. Load KaTeX through the loader (`loadKatexRenderer`, which fills the cache the renderer reads) when that body or a wired document's body contains `$`, so a template's or an embed's math renders rather than exporting as pending source. The export renders math as MathML (`renderNoteMarkdown(md, { math: "mathml" })`) with the TeX annotation removed, so it lays out with no KaTeX stylesheet or fonts and the file stays self-contained.
3. Capture a canvas snapshot image (`captureCanvasImage`).
4. Split the body at each span whose name is an input and whose value is a document (`exportBodyHtml`). Each embedded document renders as a `report-export__embed` block headed by the escaped input name, with its frontmatter stripped and its own spans replaced by the escaped `refPreview` of its `refs` (a name its `refs` lack stays a span), as on screen.
5. Render each other segment to sanitized HTML, then **freeze** every rendered span (`<code>=name</code>`, `substituteRefCodes`) whose name is a variable input, `template` or `records` (`frozenRefHtml`). The value is escaped after the render, so its text never reads as markdown or HTML. A span whose value is unknown (an unwired fixed input) is left as a span. A Frame becomes an HTML table (replacing its paragraph when it stands alone), each cell written as on screen (`fmtCell`) under the format the column carries (`FrameColumn.format`), which already holds the pick on the card that produced it, since that card's output is stamped with its `frameFormatStore` picks. An SVG value with markup becomes its figure, sanitized again (`sanitizeSvg`) and sized to the value's height, replacing its paragraph when it stands alone; the selected layer's glow is not exported. A Frame shown as cards ([[#The view of a Frame embed]]) becomes a grid of cards instead (`frameToHtmlCards`): a card per row, its image, title and subtitle the columns the Cards view's plan picks (`planCards`), and every other filled cell under its column's name, each written as a card shows it (`frameCardText`). An image with a web or attached (`data:image`) source becomes an `<img>`, and any other value its `refPreview` text with the resolved annotation; a highlighted span (`=name!`) wraps the text in a highlight. A chart freezes to its title; its figure appears in the export's Charts section. A span inside a fenced code block is not a rendered span and stays literal, as on screen.
6. Append a **Charts** section with the largest SVG (over 40 by 40 px) on every node wired directly into the Report or into a Note wired into it, serialized from the live canvas with computed styles baked in, each labeled with its node's display name; a multi-series chart's legend, which the card draws as DOM beside the plot, is drawn into the exported SVG as a row of swatches and names under it (`nodeChartSvgString`), so the series stay apart in the export and in a vault PNG. That is a chart's figure, and also a Mermaid diagram or an SVG Picker's figure. Then a **Canvas snapshot** section with the image.
7. Title the page with the escaped label (default "Report") and an "Exported from Solenoid" timestamp. The stylesheet is inline and dark. The accent (the `sky` slot) tints the title and section rules only when the document declares a report palette; wikilinks, highlights, callouts and tags always take the accent.

The file name is the label with every character other than word characters, spaces and hyphens removed, plus `.html`; `report.html` when nothing survives. A failure raises an error notice.

Tests: `reportExport.test.ts`: a Frame's format picks in the export, a Frame shown as cards exported as a card per row, the Charts section taking only the sources wired into the Report (and into its embedded Notes), and the stylesheet identical when no report palette is declared, taking the brand accent once one is. The page assembly itself runs DOMPurify, which needs a real DOM the test environment doesn't have, so the branding is tested in the stylesheet builder.

## Dashboards

A **Dashboard** (`DashboardNode`, `nodes/dashboard.ts`) is a pure sink that shows its inputs as boxes on a full-canvas grid. It persists `label`, `board`, `collapsed`, `boardLocked`, `boxColors`, `boxViews` and `boxStyles` (the board and the box maps through `extractInit`), and has no outputs. What it shares with the Report: its card rows (`ReportRefRow`), its window header, and every value drawn through [[#On-screen rendering of the span]].

### The layout

The board is a tree of groups (`dashboardLayout.ts`). A group lays its items side by side (a row) or stacked (a
column), and is **snapped** or **loose**. Snapped side by side, its items share their top and bottom edges, so they are
one height, always, and keep their own widths; snapped stacked, they share their left and right edges, so they are one
width, always, and keep their own heights. Loose, each item sizes on its own, and one nobody sized fills its place, so a
loose group looks like a snapped one until a person sizes an item (author 2026-12-01: boxes that touch on a side are
snapped together on that side, and a box can be unsnapped in place and then sized on its own). Groups nest: a box
snapped to one neighbor and loose beside another is a loose row holding a snapped row and the other box. The board
itself is a loose column. It replaced rows of columns of stacks, which could not say which neighbors were snapped, and
before that a text grammar of equal grid cells (author 2026-12-01: the text and the grid editor were both clumsier than
the layout people know from documents and notebooks), so there is no layout field on the card and no layout text
anywhere.

It is saved as `board`: the board's group `{dir: "col", items}`, an item a box `{box}` (the input it draws) or a group
`{dir, snap, items}` (`dir` `row` or `col`, `snap` true when snapped). An item may carry `w` and `h`, read by the group
it sits in: in a row, `w` is its width as a weight against its neighbors, and `h` its own height in px, held only in a
loose row (a snapped row's items take the row's); in a column, `h` is its height in px, and `w` its own share of the
column's width, held only in a loose column (a snapped column's items take the column's).

```mermaid
flowchart LR
    board["board: snapped and loose groups"] --> inputs["one trueany input<br>per box, in reading order"]
    board --> draw["the board drawn live"]
    draw -->|"a grip, an edge:<br>a draft while held"| commit["commitDashboardLayout"]
    card["the card's Add Box"] --> commit
    menu["a box's Rename and Remove"] --> commit
    commit --> board
```

Every change, from the card or the board, is one call to `commitDashboardLayout` and one undo step. The operations
(`appendBox`, `removeBox`, `renameBox`, `moveBox`, `setHeight`, `setWeights`, `setShare`) return a new layout and never
change the one they were given. Each ends in `tidy`: an empty group goes; a group of one is its item, which takes the
group's place and sizes; a group inside one of the same direction and kind joins it, a row's weights scaled to keep
every width; a size its group doesn't read goes. A save that isn't a layout reads as an empty board, and an item that
isn't one, a width that isn't positive or a height under the floor (80 px) is dropped (`readBoard`).

Tests: `dashboardLayout.test.ts`: reading order, a bad save, tidying, each kind of drop, loosening, whose bottom edge a
box's is, sizes.

### Inputs

Every box is one `trueany` input named exactly as the box is, spaces included, in reading order (down the board, across a row, down a column). The constructor mints them from the saved layout, so a saved cable finds its socket at load. `setBoard` drops the cables of departing names before removing their sockets ([[input-cable-pruning#The ordering rule]]), adds the new names, carries a renamed box's cable, color and view to its new name (a rename map, new name → old), and drops a removed box's. `DashboardNode` is in the graph core's `SEES_ERRORS`, so an error reaches its box as a value. `refValue(name)` is the wired value, `null` for a wired blank, and `undefined` while unwired.

### The card

`DashboardNode.tsx`: an Open Dashboard button, an **Add Box** button (a new box, `Box 1`, `Box 2`…, loose at the board's end, its input ready to wire), and one row per box with the Report card's preview. A row whose figure is titled like the row shows the figure's kind instead (`chart`), so no row reads its name twice; this holds on the Report card too. Collapsed, every input converges on one pill and the card ends on a Dashboard chip that opens the board (the Document chip's look, `DocumentChip` with its own label and opener), as a collapsed Report ends on its Document chip; the Open Dashboard button is the expanded card's.

### The board

`DashboardOverlay.tsx`, with its open state in `dashboardStore.ts`. It covers the canvas between `--chrome-top` and `--chrome-bottom` (on mobile, everything under the accent bar, measured into `--dash-top` since the bar holds the notch inset; the bar keeps its logo and hides its document switcher, which would open under the board), and the canvas under it stops painting while it is open (`useCoversCanvas`, `html.sol-canvas-covered`, [[html-in-canvas#The GPU texture budget]]), a drill-in's included. In dark mode its ground sits 65% of the way from the canvas color to the box surface, so boxes do not stand out as hard as cards on the canvas. The header carries the board's title (and the expanded box's name after it), Refresh All Connections (`refreshAllConnections`, the top bar's command), Edit Layout, and Close. Esc closes, after first closing an open menu, rename, expanded box or edit.

**Heights come from content unless a person sized an item.** Every item sits in a cell that carries its size. An
unsized item takes its content's height, stretches across a row's height, and, last in a column, fills down to the
column's bottom, so a group has no holes; a group is as tall as its contents. A sized item keeps its height (at the top
of a loose row), never under what its contents need. A box held to a set height (sized itself, or stretched to fill a
sized group) may shrink to the 80 px floor; any other box is at least its kind's least height. A box's kind (`boxKind`) sets its least height: a **tile** (a number, a short text, an error, a KPI card or a gauge) 150 px, its figure scaled to the box; a **figure** (a chart, a diagram, a picture) 320 px, which it fills; a **stack** of records (a Record in Gallery, Board or List, Cards) 420 px, scrolling; a **bar** (a Controls panel) takes its content's height, since a filter strip is the point; and a **flow** box (a table, a document, long text, a Frame shown as cards) takes its content's height between a tile's 150 px and 480 px, past which it scrolls, so a short one is never smaller than the tiles beside it. A bar or flow box has no size containment unless a person sized it. At 640 px wide or less the groups and cells dissolve (`display: contents`) and the boxes stack in reading order, sized to their content, except that two compact neighbors (a number, a blank, short text of 24 characters or less, or a widget figure: a KPI card or a gauge) share a row, sized to their content, each value scaled by its length to fill the box's width; a lone compact box keeps its row; the gaps and the box padding tighten; a box holding a chart other than a KPI card is at least 300 px high. A document, table or cards box grows with its content up to 480 px (or 65% of the screen), so one that still scrolls inside has room for a thumb, and a diagram stops at 360 px high. The arranging handles are hidden. A box scrolled to its end hands the rest of the scroll to the board: a new wheel turn or swipe does so by itself, and a swipe already under way does through `installTouchScrollChain` (`touchScrollChain.ts`), since the browser keeps a swipe on the scroller it began in.

### A box

A box is a grid placement, its name as the label, its value drawn by the shared renderer (`InlineRefValue`) with `rich` (a Frame's 25 rows, scrolling, with no chip under them, since the box's menu opens the table) and `fill` (a chart measures the box's width and height, uncapped). A chart's own Title shows under the label, the chart's other options as the chart draws them anywhere; a Title that repeats the box's name, ignoring case, is left out (`figureFor`).

- **A lone value** is the box's figure, centered and scaled to the box (container query units): a number, a KPI card's number, an error code or a date in the UI face at weight 750, 28 to 84 px; text, a list and a hint smaller, 18 to 40 px. Numbers take their format from a Format Controller, as everywhere; the box adds none.
- **A frame whose popup opens on a view of its own** draws in that view (`specialFrameView`, `SpecialFrameView.tsx`), so a surface shows the frame the way its popup does: a PIVOTBY output as the Pivot view (`PivotFigure`, [[table-popup#The Pivot view]]) in the Pivot node's saved options, without the ribbon, a fold made here being the node's, as in the popup; Describe's profile as its Profile tiles (the popup's Profile view). A Report's expanded embed and an open Display card on the canvas draw it the same way; a card's three-row preview and a collapsed Display stay a table. A view a popup newly opens on joins `specialFrameView`, so every surface follows.
- **A chart, diagram or picture** fits the box, a diagram scaled keeping its shape. Cards, and a Record in Gallery, Board or List, are a stack taller than the box, not a drawing that scales: the box scrolls it from its top, as the popup does (`stacksRecords`). Its scrollbar's room is kept whether the bar shows or not (`scrollbar-gutter: stable`, as a sized Display keeps it, and a Frame's Cards view in a box too): a bar taking width as it appears re-lays the masonry narrower and shorter, the bar goes, and it flashes on and off. **A document, a table, a cube or a Frame's cards** keep their own height and the box scrolls them; a table (a Frame's grid, a Cube's, a Pivot) runs to the box's edges on its own sunken ground under a hairline from the name (right under a tint's name bar), its grid kept, its header row held at the top as it scrolls, its first and last columns inset to line up with the name; its ground stays neutral under a tint, as a chart's does. A Pivot keeps its own grid under the Markdown table styles a box carries (its rules sit under `.pivot-view`, out-ranking `.sol-md table`, `th` and `td`): separate borders, so its frozen first column scrolls without a seam, right-aligned numbers, and a header on the neutral ground.
- **A table's row opens whole**: a click on a row of a Frame drawn as a table (`FrameDisplay`'s `openRows`, which every rich embed sets, so a Report and a page's slot too) opens it as a record (`RecordPeek.tsx`): every column the Frame holds, those past the twelve a box draws included, as a label over its value in the column's format, titled by the row's first text cell, in the app's popup (portalled to the page, since a box's size containment would hold it), sized to its fields rather than the popups' 440 px floor. A card's preview stays still.
- **An error** shows its code, its message (else its explanation) and, when it knows its origin, a Caused by button that closes the board and flies to that node.
- **Nothing wired** shows a muted dash, or the box's hint.
- **Interactive figures** work as on a Display: a Record pages with its ‹ › buttons and a Choice Ladder takes its actions, both stepping the node feeding the box; a KPI card draws in its Value input's format.

### The box's Filter

A box whose value's popup carries a Filter carries the same one in its label row (`SearchField`, `boxFilter.ts`), narrowing the box as the popup narrows its view: a table's rows hold every word of it, read as the box shows each cell, across the whole table rather than the 25 rows drawn, the field trailing `n of N`; a Frame shown as Cards narrows its cards; a Pivot and a Profile narrow themselves; a Gantt keeps its matching tasks, and a Record or Cards figure its matching records, both trailing `n matches`. A Record's filter is the popup's, on the core (`setRecordQuery`), so it narrows that card's output while it holds, and clears when its box leaves the board (the board closing, another box expanded). Each box filters on its own, the board opens unfiltered, and Escape with text clears it before it closes anything. A box 380 px wide or less, and every box on a narrow screen, shows the Filter as its magnifier until tapped. A value whose popup has no Filter (a number, a chart, a cube, a document) shows none.

### Motion

A box's content animates in the board's intro window: the board opening, a box expanded or returned from. Every box moves at once, within about 900 ms, each kind in its own way (`DashboardOverlay.css` § Motion), under the overlay's `dashboard-overlay--intro` class, held for 1150 ms. Outside the window nothing replays: a chart rebuilt by a later recompute (a Record paged elsewhere on the board) just shows its shapes, while a number whose value changes still counts to the new one. It is the content that moves; the boxes themselves never fly in.

| Content | Motion |
|---|---|
| A number | Counts up to its value (`CountUp`, ease-out), formatted every frame as the box shows it; a later change counts from the old value to the new. A date does not count. |
| Text, a list, a hint, a document, a Record card, a KPI's value | Rises into place; a KPI's change follows a beat behind. |
| A line or area chart | Draws from the left. |
| Bars | Grow from their baseline. |
| Funnel bands | Grow out from their middle. |
| Pie slices, treemap cells | Pop out of their centers. |
| The gauge | Its arc sweeps from the left end. |
| Table rows, Frame cards | Cascade in, the cascade held inside the window. |
| A diagram | Fades in. |
| An error | Settles in. |

Under reduced motion everything shows at rest, and a number shows its value at once.

### The box menu

A ⋯ menu on each label, shown on hover (always on a touch screen), rendered outside the box (on the page, above the board) so a box's clipping never cuts it:

| Item | Does |
|---|---|
| Expand, Back to Board | Shows the box alone across the board; Back to Board (the same item there), Esc, the header's back button or a double-click on the label returns. A double-click on a label also expands. |
| Show on Canvas | Closes the board and flies to the node feeding the box. |
| Show as Cards / Table | On a box holding a Frame: the Table popup's Cards view, laid out as a grid across the box (`boxViews`). |
| Color swatches, No Color | Tints the box as a Group is colored: a solid header bar in the palette slot's color with contrast ink, a 2 px border (darkened in light mode) and the Group's body wash, 8% dark and 14% light (`boxColors`, name → slot). A box holding a chart (a KPI card, a gauge and a Record or Cards figure among them) keeps a neutral body: the wash would shift every color the chart means something by. |
| Hide Label, Show Label | Drops the name bar (`boxStyles`, `label: false`); its grip, Filter and ⋯ float over the box's top edge, shown on hover (always on a touch screen), so the box can still be moved, filtered and reached. |
| Hide Frame, Show Frame | Sets the box straight on the board, with no border or background (`frame: false`). |
| Align Left, Align Center | Sets a lone value or a KPI card at the box's left, as a written report's stat sits (`align: "left"`); centered by default. |
| Rename | Edits the name in the label; Enter or a click away commits, Esc cancels. Refused when blank, another box's name ignoring case, or holding the grammar's marks (`\|`, `*`, `:`, a leading `#`, a lone `.`). |
| Remove | Writes the layout without the box. |

### Arranging the board

The board is arranged where it is read, live: every box keeps drawing its value while it moves (`DashboardEditing.tsx`).

- **Moving a box.** A grip at the left of each label (shown on hover, always on a touch screen) picks the box up once
  the pointer has moved 6 px, so a click moves nothing; a chip with its name follows the pointer and the box dims. Where
  it lands (`dropAt`), an accent bar marking the place:
  - **Beside a box** (that box's outer fifths): snapped beside it. In a snapped row it joins the row, taking half the
    box's width; otherwise the two become a snapped row in the box's place, taking its size, so the moved box takes the
    other's height.
  - **Above or below a box** (its upper or lower half): snapped into a column with it, the same way: one width.
  - **On the board** (an item of the board's top or bottom edge, 14 px into it, or the gap beyond, so a new place
    needn't be aimed at the thin gap): loose there, full width.
  - **Over its own place**, carried 24 px or more from where it was picked up, a snapped box is **loosened** where it
    is, an outline marking it: it leaves its group, the boxes before and after it staying snapped to each other (at the
    height they shared), and lets go of the size it shared, so it fills its place until sized. Carried on to a
    neighbor's side, it snaps to that neighbor instead.

  Letting go commits; Escape or a cancelled pointer drops the move.
- **Widths.** The gap after each item of a row but the last is a handle: dragging it shares the width of that item and
  the next, never under 120 px each, the boundary snapping to a twelfth of the row within 10 px. An item of a loose
  column (the board's included) has a handle on its right edge setting its own share of the column's width, snapping to
  twelfths; a double-click lets it fill again.
- **Heights.** A box's bottom edge is a handle. It sets the height of whatever that edge belongs to (`heightOwner`): a
  box snapped beside others ends on its row's bottom, and a column's last box, unsized, on its column's bottom when a row
  stretches the column or the column is sized, so the drag sizes that row or column and every box ending on that line
  moves with it, all their edges lit; otherwise it sizes the box. Never under 80 px; a double-click clears it.
- **The lock.** A lock in the board's header (saved as `boardLocked`) hides every handle, for a board that is read
  rather than arranged. Arranging is off while one box is shown alone, and on a phone, where the boxes stack.

Each change shows as a draft while the pointer is down and lands as one commit and one undo step when it lets go, if it
changed the layout: a box dropped back where it was, or a click on a grip or an edge, leaves no undo step. Every drag
scrolls the board smoothly near its top or bottom edge, faster the nearer, the drag following the scroll, and only the
way the pointer has gone since the drag began, so a handle that starts near an edge (the lowest box's bottom) doesn't
set it scrolling. A height drag holds the board's scroll height while it lasts (a hidden spacer), so a box shrinking at
the end of a board scrolled to its end doesn't shorten it, pull the scroll back and slide under a still pointer; held
past the bottom, it makes room as it goes and the box grows with the scroll. While one is
under way the page holds its cursor and no handle lights on hover: only the edges a height drag moves stay lit, and a
box being carried shows no handles, since it can't be resized mid-move.

### Undo

Each change on the board is one undo step. Layout changes are recorded when the graph recomputes, and color and view changes are recorded through `notifyGraphChanged`. Ctrl+Z works with the board open and the board stays open: an undo reloads the graph under new node ids, so `dashboardStore` keeps the board's addressable name beside its id, resolves the name again (`openNodeId`), and skips the closes a rebuild sends.

### The showcase

`dashboard-showcase.json` (Charts & reports, beside the Report showcase) is a live model: monthly sales, channel shares, pipeline stages and an annual target feed formulas for the total, the margin, the last two months, the share of target and a status read from the margin. Its board shows formatted numbers, a KPI card, text, a line chart, a target gauge, a channel treemap, a deal funnel, the monthly table, a paged Record and a live Report.

## HTML pages

An **HTML Page** (`HtmlPageNode`, `nodes/htmlPage.ts`) is a page a person designs in HTML and CSS, filled from the graph
and shown full screen as a Dashboard is. It is a sink, as a Dashboard is: no outputs, its card ending on a Page chip
that opens it. What it shares with the Report: Knap ([[C68]] knapIsTheDocumentSyntax) and its variable inputs; with the
Dashboard: its board's chrome and its boxes.

**What it is for** (the author, 2026-11-18): the page is only the last layer. The usual way an agent makes a report is a
pipeline from source data to an HTML wrapper, in a script nobody audits; here the agent builds that pipeline in the
graph, where every step (an import, a filter, a join, a chart) is a card a person can see and change directly, and the
page only lays out what the graph already answered. So a page keeps no logic a card could hold: it formats, loops and
places, and the numbers, filters and figures stay on the canvas.

```mermaid
flowchart LR
    files["page.html + page.css<br>in the data folder"] --> parts["the body, its style blocks<br>(pageParts)"]
    parts --> vars["one input per variable,<br>first-use order"]
    vars --> knap["Knap, each tag's print<br>escaped (renderKnapHtml)"]
    knap --> slots["a bare tag: a slot"]
    parts --> css["CSS scoped to the page,<br>no fetches (scopeCss)"]
    slots --> view["the overlay: sanitized,<br>a slot per value"]
    css --> view
```

**Files.** It persists `label`, `fileName` (the page's `.html`), `styleFile` (its `.css`, optional), `sideVars` and
`collapsed`. Both files are named relative to the data folder (Settings ▸ Data), as Local File's are, and read through
the same file bridge: the desktop app's folder, the headless runner's, or on the web the demo vault, whose `.html` and
`.css` files the build bundles (`demoVaultData.ts`). The card picks each with the data folder's file picker, which lists
only that kind. The files are read once per name, folder and Refresh (the window coming back into focus while the page is open, or Refresh All
Connections), not every compute. A file that can't be read is `#REF!` naming it; the inputs stay. On the desktop a card with no
page offers **New page**: it writes a starter `.html` and `.css` (`STARTER_HTML`, `STARTER_CSS`) under the data folder's
`pages/` at the first free name (`starterName`: `page`, `page-2`…), never over a file that's there, and picks both. The
starter shows each kind of tag (a value, a filtered value, a figure, a loop), so the card has an input of each at once.

**The page.** A whole document gives its `<body>` and every `<style>` block in it; a fragment is its own body. Scripts,
event handlers and anything else the note sanitizer refuses never reach the screen ([[#What is sanitized, and where]]),
so a page can't run code: it is a document, not an app.

**Inputs.** Every root variable of the body's Knap is one `trueany` input named as the page spells it, in first-use
order; departing inputs lose their cables first ([[input-cable-pruning#The ordering rule]]), and `sideVars` keeps the
names so a saved cable finds its socket before the files are read. `HtmlPageNode` is in the graph core's `SEES_ERRORS`,
so an error reaches its slot as a value.

**The render.** A bare `{{ name }}` on a wired input becomes a slot (`embedBareVariables`, then `slotsFor`: a
`<span data-sol-ref="name">`), drawn on screen by the shared renderer (`InlineRefValue`) in the input's format, so a
Format Controller formats it here as in a Report. One inside a tag's attributes (`style="width: {{ pct }}%"`), where no
value can draw, prints as text instead (`attributeSlotsAsText`), escaped. Every other tag prints through Knap, with what it prints escaped as
HTML after its own filters (`renderKnapHtml` appends an escape filter to each tag's chain), so `{{ title | upper }}` of
`Q<3` reads `Q<3`, never markup, and `{% for r in sales %}{{ r.Region }}{% endfor %}` loops over a Frame's rows. A tag
naming an input left unwired stays as written, so the page shows what it still needs. A Knap error is `#SYNTAX!` with its
lines.

**The stylesheet.** The style blocks and the CSS file are one stylesheet, scoped to the page (`scopeCss`): every rule's
selectors under `.sol-htmlpage__doc`, `html`, `body` and `:root` naming the page itself, rules in `@media`, `@supports`,
`@container` and `@layer` scoped the same, `@keyframes` and `@font-face` left as they are. So a page styles nothing else
on screen, and the app's look reaches the page only where the page leaves it unset. Nothing in it fetches: `@import`
goes, and so does every `url()` that isn't an inline image or font (it reads `none`). A selector list splits only on its own commas (`:is(h1, h2)`, `[title="a,b"]` stay whole); a statement
(`@charset`, `@layer a, b;`) ends at its semicolon, so the rule after it is still scoped; and every at-rule that holds
rules, known or not (`@media`, `@scope`, `@starting-style`…), has them scoped, only the ones that hold declarations
(`@font-face`, `@keyframes`, `@page`, `@property`…) passing through as written. The page's scroller is its own stacking
context, so a page's z-index never covers the way back. A `<form>` is dropped by the sanitizer (its fields stay), since
submitting one would move the app's own page; that holds for Notes and Reports too.

**Pictures and fonts from the data folder.** A page names its own files as a web page would: `<img src="images/logo.svg">`,
`style="background: url(images/grain.png)"`, `@font-face { src: url(fonts/Fraunces.woff2) }`. A path is relative to the
file it's written in (`localAssetPath`; a leading `/` starts at the data folder), and the card reads each file and puts it
inline as a `data:` URI (`assetRefs`, `withAssets`), so the page still fetches nothing and the sanitizer stays as it is.
The stylesheet's files resolve when it is read; the page's after its Knap render, so a path that comes from the data
(`<img src="{{ p.Photo }}">` over a Photo column of `photos/ada.png`) draws too. Only pictures (png, jpg, gif, webp,
avif, svg) and fonts (woff2, woff, ttf, otf) are read (`ASSET_TYPES`), only inside the data folder (a `..` that climbs out
names nothing), at most 8 MB each (`MAX_ASSET_BYTES`). In the page's HTML only a tag names a file: a `src` or `url()`
shown as text (`<code>&lt;img src="a.png"&gt;</code>`) stays as written. Each file is read once a Refresh, with the page. A file the card
can't read stays as written and is named on the card ("pages/img/gone.png isn't in the data folder"); the page still
draws. The demo vault's pictures and fonts ship in the web build beside its workbooks (`DEMO_VAULT_BINARY`), so the
examples show on the web.

**On screen** (`HtmlPageOverlay.tsx`, open state in `htmlPageStore.ts`): the page has the whole window, none of the
app's chrome (menu, toolbar, status bar, a header) over it, the canvas under it not painting (`useCoversCanvas`). The one
control is a way back: a button in the top-left corner with the Solenoid mark (`sol-htmlpage__back`), neutral in the
app's light or dark whatever the page's colors, clear of a phone's notch. It hides while the page scrolls down and
returns on a scroll up, at the top, on a pointer near it or on keyboard focus; it and Esc close the page. **Back**
(the browser's, or Android's gesture, `androidBack.ts`) steps one page at a time: a page a link opened returns to the page
that linked it, the first page to the canvas, never out of the app. The store (`htmlPageStore.ts`) keeps the trail and
pushes a history entry for each page opened, so a browser's Back pops it; a close unwinds the entries it pushed. A page
never pans sideways as a whole (the scroller's `overflow-x` is hidden); a wide thing that should scroll, a code sample
or a big table, scrolls in its own box. The files are
read again when the app's window comes back into focus, so an edit made in another editor shows on return. The page's
doc pads its top clear of the button. The keyboard reads the page while it's open: its scroller takes focus on open, so arrows,
space and Page Down scroll it and the canvas's shortcuts can't act on the cards behind; a close gives focus back to
where it was. The page is sanitized (`sanitizeNoteHtml`, with the document's network gate) and set imperatively, as a
Report's preview is, with each slot's value portalled in. A number, text, a date, a list or an error draws inline in
the page's text. A **figure** (a chart, a Frame, a Cube, a diagram, a picture, an SVG or a document) draws as a Dashboard
box (`dashboard-box`): its name as the label, its value `rich` and `fill`. A chart, diagram or picture's box is 320 px
high and fills it; a table, cube, document or Controls panel keeps its own height up to 480 px and scrolls. A table, cube or matrix
shows without its size chip (`[6×2 Frame]`): on a page it is content, not a value to open; a Dashboard and a Report keep it. A page sizes or hides a box
by its slot (`[data-sol-ref="sales"] .dashboard-box { height: 200px }`), its rule scoped like the rest. A value in the
page's text takes the page's font and ink, an error keeping its red.

**The page's palette and type.** The app's colors and faces are CSS variables, so a page that sets them (`:root {
--surface: #fff; --text: #1f2430; --border: #e7e1d6; --font-sans: Georgia, serif }`, scoped to the page like every rule)
dresses its boxes, tables and charts in its own palette and type; a page that doesn't gets the app's, light or dark. A
figure reads its styling from where it draws, not from the app's root: each slot is the figure's scope (`FigureScope`,
`chartCore.ts`), so an SVG chart's axis, grid and series colors (`--text-dim`, `--border-strong`, `--chart-1` to
`--chart-12` over the palette's series colors; a one-series chart takes `--chart-1`), the US Map's land, borders and ink (`--surface-raised`, `--border-strong`,
`--text-dim`), a Waterfall's or Candlestick's rise, fall and total (`--chart-up`, `--chart-down`, `--chart-neutral`, unset
in the app, so the palette's green, vermilion and blue), a Gauge's track (`--gauge-track`) and a canvas chart's face (read from its own canvas) follow the page, or one
box's own rule (`[data-sol-ref="trend"] { --chart-1: #c2410c }`). `--chart-font-scale` multiplies a chart's text over its
Format Controller's scale. A page's `@media (prefers-color-scheme: …)` follows the app's light or dark, not the system's
(its rules scoped under `:where(html[data-theme="…"])`, no extra specificity), so a page can carry both themes. A page's raised surface (a chart's tooltip, a map's land) follows its own ground and ink when it sets those two but not
`--surface-raised` (`HtmlPageOverlay.css`, at no specificity), so a light page in the dark app never pairs its dark ink
with the app's dark tooltip. Outside a page nothing sets a scope, so every other surface reads the app's as before.

**Names a page styles.** A figure's box is `.sol-box`, its name bar `.sol-box__label`, its value `.sol-box__value` and a
figure's own title `.sol-box__title`, so a page that heads a figure itself hides the label and title
(`.sol-box__label, .sol-box__title { display: none }`). These names stay; the app's own classes beside them may change.

**Print.** While a page is open, Print (Ctrl+P or ⌘P, which the page answers itself since the desktop webview has no
shortcut, or the browser's menu) prints the page alone (`sol-printing-page` on the root for the dialog, an `@media
print` block in `HtmlPageOverlay.css`): the app and the back button hidden, the page across as many sheets as it needs
with its backgrounds kept (`print-color-adjust: exact`), and a box never split between sheets. A page's own `@media
print` rules apply too. Saving as PDF is the print dialog's.

**Links.** A link goes where `pageLink` says, and the app's own address never changes. A link to an id in the page
(`<a href="#chairs">`) scrolls the page to it, smoothly. A link to another `.html` in the data folder, relative to the
page's file (`team.html`, `../q3.html#east`), opens the HTML Page in the same graph that shows that file, at the id it names;
when none does, a notice says so. An `http(s):` or `mailto:` link opens outside the app (`openExternal`). Anything else
(another scheme, a path out of the data folder, a file that isn't a page) does nothing. So a graph's pages make a
site: the showcase's Contents page links the rest, each under a cover, a picture of the page's top
(`pages/images/thumbs/`). The covers are screenshots: after a page changes, `node scripts/page-covers.mjs [seed]
[page…]` opens each page with its group's cards in the running app and writes them again. A section a link names carries the `id` (`<section id="{{ c | lower }}">`, Knap fills it). On a phone a page's own `@media` rules answer the screen's width.

Tests: `tests/graph/nodes/htmlPage.test.ts`: the CSS scoped (page selectors, lists, `@media`, `@keyframes` left alone) and
kept from fetching; a document split into its body and styles; a bare tag's slot; the card's inputs in first-use order;
a render over its inputs (a slot per bare tag, a filtered tag escaped, a loop over a Frame's rows); an unwired tag left as
written; a missing file named; the save round-trip with its sockets; a local file's path (relative, from the root, none
that climbs out or has a scheme or another kind), found in a src and a url() and put inline, a path from the data drawn,
a missing picture named on the card; a quoted inline font kept while a quoted web url() goes. The demo pages render in the HTML Showcase example.

## What is sanitized, and where

A body arrives in shared documents (`.json` files), so no rendered body is trusted. Each guard sits at one seam ([[engineering#Untrusted content]]).

| Surface | Guard |
|---|---|
| Note card read view, and a text value shown as markdown | `sanitizeNoteHtml` (`noteHtml.ts`, DOMPurify plus the network gate: without a grant, a foreign document's web pictures, video and audio, an SVG picture's `href`, a `background`, and any style or `<style>` that can fetch are held back, since loading one is a fetch; which addresses count is [[live-connections#The network gate]]) on every render. Checkboxes are re-enabled after sanitizing, on marked's own `<input>` elements only. |
| Report preview, Note panel, embedded document, Import Obsidian Note | `sanitizeNoteHtml` on the rendered HTML. |
| HTML Page | `sanitizeNoteHtml` on the rendered page; each tag's print HTML-escaped first (`renderKnapHtml`); its CSS scoped to the page with `@import` and every `url()` that isn't an inline picture or font removed (`scopeCss`); a local picture or font only from inside the data folder, inline (`localAssetPath`, [[#HTML pages]]). An inline `data:` URL never counts as a fetch for the network gate (`CSS_FETCH`, `webUrl.ts`). |
| Webpage export | each markdown segment passes DOMPurify; the title, embed names, chart labels and every frozen value pass `escapeHtml` after the render; an image source must be `http(s)` or `data:image`; an SVG value's markup passes `sanitizeSvg`. The palette accent is written into the stylesheet, so a palette override loaded from a file must be a `#rrggbb` hex (`palette.ts`). Chart SVG is serialized from the live canvas, where every SVG source was already sanitized at its seam (Pele with links and images off, the SVG Picker's class at intake). |
| Source highlight | the source is HTML-escaped before any span is added. |
| Links in rendered markdown | one capture-phase document click guard (`installExternalLinkGuard`, installed by `App.tsx`) opens `http(s)` links to another origin, and `mailto:` links, in the system browser (a new tab on web), and never navigates the app's webview. Same-origin, hash and relative links are left alone. |
| File links | a file link opens in the OS only after a confirm when it would run a program or came with a foreign document or was pasted out of one (`fileBridge.openFilePath`, `writtenElsewhere`), since a shared file can carry any path. |
| SVG | markup is sanitized once at intake, in the SVG Picker's class: its `source` getter scrubs whatever sits in `stringLiterals.source` and writes the clean text back, so typed, fetched, file-picked, loaded and pasted markup all pass the same guard before `data()` sends it down a cable (`svgSanitize.ts`). It must be clean everywhere it lands, because the picker and every `SvgFigure` downstream inline it into the live DOM (hit-testing needs real elements) and it persists in the document. A text pass, which works headless and is what the tests pin, removes scripting elements, `on*` handlers (quoted or bare), every external `href` or `xlink:href` (a `use` or `image` beacon, an anchor) while keeping a local `#fragment`, and `javascript:` or `data:text/html` in any value; ids, names, classes, paths and fills stay. DOMPurify's SVG profile then runs wherever a DOM exists, with `inkscape:label` added to its allowed attributes because it is inert text and the layer name the picker shows. An SVG embedded in a Report is already clean; the webpage export sanitizes it again, since the file leaves the app. |
| KaTeX and the lambda syntax view | KaTeX output and `highlightFormula` output are the only unsanitized HTML inserted, both generated from the value rather than copied from it. |
| Vault write | markdown only; `..` segments dropped; file names sanitized and made unique; asset names stripped of wikilink metacharacters; web image alt and URL escaped; a managed block refuses `%%` content; frame cells escape pipes and newlines. |

Tests: `svgSanitize.test.ts`: the SVG Picker's intake strips scripts, handlers, `foreignObject`, external image and `use` references and `javascript:` URLs, keeps what the picker needs (ids, names, classes, paths, fills, a local `use`), and runs headless.

The other two seams under [[engineering#Untrusted content]] live elsewhere: CSV formula-injection escaping on every export (`csvSafety.ts`, the popup's Copy and Export and the Write File sink; [[table-popup]]), and the per-document network gate (`docMetaStore.networkAllowed`, asked once per foreign document, which every fetch path asks; [[live-connections]]).
