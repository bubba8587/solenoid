---
aliases: ["Reports and Notes"]
tags: [spec, documents]
---
<!-- [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, [[B18]] safeToShare -->

# Spec: Reports, Notes, and the Knap template layer

Serves [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, and [[B18]] safeToShare. This spec defines Markdown document nodes, the Knap templating pipeline, vault writing, webpage export, and sanitization boundaries. Dashboards and data-bound HTML Pages live in [[dashboards-and-html-pages]].

- **Document nodes:** A **Note** (`NoteNode`, `nodes/annotation.ts`) is a pure source whose frontmatter keys become typed output sockets with no inputs. A **Report** (`ReportNode`, `nodes/report.ts`) is a sink for values whose template variables become dynamic inputs and emits one rendered document. Both emit a **DocumentValue** on their `document` output, consumed by Write to Obsidian, Document chips, and other Reports.
- **Template engine:** Both Note and Report bodies use **Knap** (Obsidian's template syntax, `knap` npm package v0.6.0). `knapTemplate.ts` is the sole rendering wrapper (the overlay's Filters catalog reads `standardFilterMetadata` from the package).
- **Visual siblings:** A **Dashboard** ([[dashboards-and-html-pages#Dashboards]]) shares dynamic inputs, the value renderer, and full-window chrome with Reports, arranging wired objects in a grid of boxes without surrounding prose. An **HTML Page** ([[dashboards-and-html-pages#HTML pages]]) combines Knap templates with custom HTML and CSS.

## The DocumentValue

`documentValue.ts` defines the object carried on every `document` cable. `makeDocument` is the sole constructor that stamps `__document: true`, and `isDocumentValue` checks that brand rather than structural shape because `DocumentValue` objects cross React roots. Consumers handle Markdown serialization because each reference resolves by value kind and charts require live DOM measurement.

| Field | Meaning |
|---|---|
| `body` | Rendered Markdown containing internal `` `=name` `` spans that consumers resolve against `refs`. |
| `refs` | Map of `name → value` for every internal span the body may contain (always `{}` on a Note). |
| `frontmatter` | Optional YAML fields prepended at write time. No producer populates this field today, because a Note's frontmatter travels inside `body` as text. |
| `sourceId` | Producing node's id so clicking a Document chip opens it. Runtime-only: documents recompute rather than persisting on cables. |
| `source` | Unrendered Knap template text. A Note sets this to its raw body so a Report can wire the Note as a template. |
| `pages` | Array of `{ name, body }` entries (one per record), present only on mail-merge documents. |
| `total` | Total record count, present only when records exceed `pages.length` (the mail-merge page cap). |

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

- For single-document consumers, a batch document's `body` joins its page bodies with `PAGE_SEPARATOR` (`"\n\n---\n\n"`).
- **Tests:** `documentValue.test.ts` checks the `DocumentValue` shape (including Reports carrying no `frontmatter` key); `socketReference.test.ts` covers `document` socket connection rules.

## What an author types

A document body contains Markdown mixed with Knap tags. `hasKnapSyntax` flags a body as templated whenever it contains `{{`, `{%`, or `{#` anywhere; bodies without those markers bypass the Knap engine so `data()` stays synchronous.

| Syntax | Meaning |
|---|---|
| `{{ expr }}` | Prints a value. `expr` may be an identifier, dotted path (`record.Name`), literal, comparison or boolean logic (`a > 1 and b`), or `??` fallback (for undefined values), followed by any number of `\| filter` or `\| filter:arg` stages. Arithmetic uses the `calc` filter rather than infix operators. |
| `{% if c %}` … `{% elseif c %}` … `{% else %}` … `{% endif %}` | Conditional block. |
| `{% for x in list %}` … `{% endfor %}` | Loop block binding `x` and `loop` inside its body. |
| `{% set n = expr %}` | Binds a template-local variable. |
| `{# … #}` | Single-line or multi-line comment stripped from rendered output. |

- **Filters and engine limits:** Available filters come from Knap's `standardFilters` (`date`, `table`, `join`, `number_format`, `sort`, `slice`, `where`, `map`, `unique`, `sum`, `list`, `wikilink`, `yaml_property`, `highlight`, `calc`, and others). Whitespace trim markers (`{{-`, `-}}`) are parse errors in Knap 0.6.0. Undefined variable names render as empty strings.
- **Internal spans:** Authors never write `` `=name` `` directly; it is an internal placeholder generated during bare-tag rewriting ([[#The bare tag and the internal span]]).

### Root variables

`extractKnapVariables(body)` returns the deduplicated list of root variable names a template reads from its host node, ordered by first-use offset. For dotted paths such as `author.name`, the root variable is `author`. Template-bound names are excluded: a `for` iterator and `loop` are local inside their loop body, and a `set` variable is excluded globally once set (even if referenced earlier). When a template has a syntax error, `extractKnapVariables` still returns all names parsed before the error so sockets do not disappear mid-edit.

## The bare tag and the internal span

In a Report node, a **bare tag** is strictly `{{ name }}` (with optional inner whitespace) or `{{ name | highlight }}`, where `name` matches `[A-Za-z_][A-Za-z0-9_]*`. Before Knap runs, `embedBareVariables(body, inputs)` rewrites every bare tag whose name matches a Report input into an internal code span:

- `{{ name }}` rewrites to `` `=name` ``.
- `{{ name | highlight }}` rewrites to `` `=name!` ``. The trailing `!` enables inline tinting without altering the variable name, so `=rate` and `=rate!` share one input.
- **Scope tracking:** The rewriter scans tags left to right. `{# … #}` comments pass through verbatim first so commented tags never alter scope. `{% for x in … %}` pushes `x` onto a shadow stack and `{% endfor %}` pops it; `{% set n = … %}` adds `n` to the shadowed set from that point onward. Bare tags whose names are shadowed or absent from `inputs` are left for Knap, and tags containing paths, expressions, or other filters never qualify as bare tags. `inputs` includes all variable inputs plus `template` when wired and `records` when wired.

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

- **Downstream resolution:** Because Knap passes backtick code spans through untouched, internal spans survive rendering and are resolved per kind by `inlineRefDisplay.tsx` on screen, `obsidianMarkdown.ts` on vault write, and `reportExport.ts` on webpage export. The span grammar is `` /`=([A-Za-z_][A-Za-z0-9_]*)!?`/ ``: `obsidianMarkdown.ts` matches it in raw Markdown, `substituteRefCodes` (`noteInlineRefs.ts`) matches rendered `<code>` elements for screen and HTML export, and `inlineRefDisplay.tsx` mirrors the identifier pattern locally (checked for agreement by `obsidianMarkdown.test.ts`).
- **Bare tags versus expressions:** A bare tag embeds the object visually as shown on the canvas, whereas any other tag expression operates on the object's **data form**.
- **Tests:** `noteInlineRefs.test.ts` verifies that `substituteRefCodes` finds spans in source order while ignoring ordinary code spans and bare `=`; `obsidianMarkdown.test.ts` verifies span grammar parity.

### The data form

`toTemplateValue(value, sourceType)` (`templateValue.ts`, kept separate from `knapTemplate.ts` so the Obsidian plugin can bundle Knap without value modules) converts wired objects into plain values for Knap expressions. `sourceType` carries the upstream socket's data type so `trueany` inputs can distinguish date serials from ordinary numbers.

| Value | Data form |
|---|---|
| `null` or `undefined` | `null` |
| Error value | Error code string (`"#DIV/0!"`) |
| Frame | Array of `{ column: value }` row objects via `frameToTemplateRows`, with date columns as ISO strings, error cells as code strings, and missing cells as `null`. |
| Cube | Row objects via `cubeToTemplateRows`, where cells may contain nested row arrays (sub-Cubes or sub-Frames), lists, or a unit cell's display magnitude. |
| `DocumentValue` | Its `body` string. |
| Mermaid | Fenced `mermaid` code block. |
| LAMBDA | Display math Markdown via `lambdaToMarkdown` ([[#Write to Obsidian]]). |
| Unit cell | Numeric magnitude in its display unit. |
| Array | Recursively converted items, formatting elements as ISO dates when `sourceType` is a date type. |
| Number | Numeric value, or ISO date string when `sourceType` is a date type and the number is finite. |
| Text, logical | Passed through unchanged. |
| Chart, picture, SVG | `null` (visual objects have no data form and must be embedded via bare tags). |

- Date serials serialize as `YYYY-MM-DD` when whole and `YYYY-MM-DDTHH:mm:ss` when carrying a time component so Knap's `date` filter can parse them; Format Controller display formats do not apply to data forms.

## Rendering

- **Error handling (`renderKnap`):** `renderKnap(body, variables, { keepUnknown })` never throws; it returns `{ output, errors }`, setting `output` to `""` when any error occurs. Each error carries a line and column, formatted by `knapErrorText` as one `line:column message` line per error. Render errors emit `#SYNTAX!` with that text on the node's `document` output and replace card and overlay previews with the same error lines.
- **Preserving unknown tags (`keepUnknown`):**
  - Notes render with `keepUnknown` enabled, while Reports render without it.
  - Before rendering, every `{{ … }}` tag whose leading identifier is neither a known variable nor a template-local name (`for` iterators, `loop`, or `set` names collected across the entire body regardless of scope) is swapped for an index sentinel and restored verbatim afterward. Bare, dotted, and filtered tags referencing unknown names survive intact so a template Note displays as a template on the canvas and exports to the vault with tags preserved.
  - Knap's parser identifies the leading variable so unary operators (`{{ not done }}` leads with `done`), boolean keywords (`{{ true }}`), and literal keywords are never taken for a variable, and a tag that reads no variable (`{{ "{" }}`) is not parked. Because block regions cannot be parked without evaluation, `if` and `for` blocks on unknown names still render empty.
- **Async boundary:** Knap rendering is the sole asynchronous `data()` path in the document node family, awaited by both the graph engine and the input boundary.
- **Tests:** `knapEngine.test.ts` tests async Note rendering, bare-tag span preservation, and embedded Notes through the real engine; `knapTemplate.test.ts` pins Knap language semantics (`>=`/`<=` equality, newline dropping after block tags) and documented gotchas across `knap` upgrades; `knapTemplateScope.test.ts` tests loop iterators, `loop`/`set` scoping, shadowed bare tags, and mail-merge page name deduplication.

## Notes

### Fields and persistence

- A Note node persists `label`, `body`, `color` (a palette slot id, default `amber`), `width` (default 345), `height` (default 150), `collapsed`, and `fieldTypes`; all other state derives from `body`.
- `columnPicks` (per-Frame-key column types recorded by the Solenoid Properties plugin) load with imported vault notes and are not persisted on the node.
- `ImportObsidianNode` extends `NoteNode`, reusing all frontmatter parsing and reconciliation while reserving an additional `path` output.

### Frontmatter becomes output sockets

`parseNoteFrontmatter(text)` in `noteFrontmatter.ts` is the pure frontmatter parser:

- A frontmatter block exists only when the first line trims to `---` and a subsequent line trims to `---`. Without a closing fence, no frontmatter block exists and the entire text is treated as the body.
- The render body consists of everything after the closing fence with leading blank lines stripped.
- YAML between the fences parses via the `yaml` package (core schema, duplicate keys allowed) after stripping trailing carriage returns so Windows line endings match Obsidian. Where the core schema and Obsidian's js-yaml disagree, Obsidian takes precedence: signed dot-floats (`-.5`) parse as text, and signed or binary radix literals (`+0x1F`, `0b101`, `-0o17`) parse as numbers. Duplicate keys retain their first occurrence. A YAML parse failure yields no fields while still stripping the frontmatter block.
- Keys are trimmed, and empty keys are skipped.

Field types share identical names with a subset of socket data types, so the Note node maps each field directly to its socket (`FIELD_SOCKETS` in `nodes/annotation.ts`):

| YAML value | Emitted value | Guessed type |
|---|---|---|
| Plain number | The number (non-finite values become `null`). | `number` |
| `true` / `false` | Logical boolean. | `logical` |
| Plain `YYYY-MM-DD` | Rounded date serial. | `date` |
| Plain `YYYY-MM-DDTHH:mm` (optional seconds and fractional seconds, no timezone; Obsidian Date & time) | Date-time serial. | `date` |
| Plain complex text with an imaginary part (`3+4i`, `-2i`) | Raw complex text. | `complex` |
| Any quoted scalar | Always plain text. | `string` |
| Other text, `null`, or empty | Text or `null`. | `string` |
| Sequence of scalars | A typed list: all non-null dates yield `datelist`; any complex (numbers allowed alongside) yields `complexlist`; all logicals yield `logicallist`; all numbers or dates yield `list`; any other mix yields `strlist` (never inferred from only the first item); empty or all-null yields `list`. | List types |
| Sequence of scalar sequences | A rectangular matrix (short rows padded with `null`), typed like a list over all cells and promoted to rank 2. | `table`, `strtable`, `datetable`, `logicaltable`, `complextable` |
| Sequence of maps (scalars, scalar lists, or nested row lists) | Row records. | `frame`, or `cube` if any row value is a list |
| Bare `{{ … }}` or `{% … %}` (parsed by YAML as a flow map with a map key; flagged `knapUnquoted`) | `#SYNTAX!` (`"Knap vars in frontmatter require quoted \"{{var}}\" syntax"`) on a `string` socket. | `string` |
| Any other map | `null`. | `string` |

- **Non-scalars and dates:** Any non-scalar item inside an otherwise scalar sequence stays as its YAML text. Inside row records, plain ISO dates and date-times stay as raw text until column typing resolves them. `noteDateSerial` (`nodes/dateSerial.ts`) parses date strings and `noteDateText` formats them back (date only, or date and time when a time component is present); the Obsidian plugin shares the same pair.
- **Frames and Cubes from frontmatter:**
  - A `frame` field builds a Frame via `rowsToFrame`. Columns follow first-appearance key order across rows; missing keys become `null` cells, list cells keep their first scalar, and nested table cells become `null`. Column types use the plugin's pick when present, else `date` if every non-null cell parses as an ISO date (`dateColumns`), else `logical` or `number` when all non-null cells agree, else `string` (`guessNoteColumnType` in `frame.ts`, shared with the Obsidian plugin). Every cell passes through `coerceFrameCell` preserving its source text as `raw` so unparseable cells display `NaN` over their raw text ([[C58]] tableInputRawText).
  - A `cube` field builds a Cube via `recordsToCube`, preserving list values as list cells. The `{ name: value }` row shape matches Script nodes for interoperability.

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

- **Body-derived outputs on Import Obsidian Note:** The Import Obsidian Note node also creates `note-tasks` (a Cube with one row per checklist item) when the note contains checklist items and `note-tables` (a Frame stacking the note's Markdown tables) when the note contains tables, matching Vault Folder's columns of the same names ([[vault-read#The body as data]]). These outputs appear and disappear as note content changes, dropping stranded cables when removed. Frontmatter keys named `note-tasks` or `note-tables` take precedence. Native Note nodes authored inside Solenoid never create these outputs (`bodyFields`, `nodes/annotation.ts` and `nodes/obsidian.ts`).
- **Tests:** `noteFrontmatter.test.ts` covers every YAML shape, Obsidian Properties round-trips, column typing, and YAML infinity parsing as `∞`; `noteFrontmatterCube.test.ts` verifies that row sequences containing lists become Cubes; `noteNodeRanks.test.ts` covers sockets across all ranks including matrices and complex values; `noteBody.test.ts` tests `note-tasks` and `note-tables` creation, removal, and frontmatter precedence.

### Type pins

- `fieldTypes[key]` stores a user's explicit type pin selected via the field row's type glyph, recording only the element family (number, text, date, logical, or complex).
- On every sync, `typeAtRank` reshapes the pin onto the field's guessed rank (for example, applying a scalar pin to a list value yields the matching list type). Pins are dropped if either side is a Frame or Cube, and pins for deleted keys are pruned; Frame and Cube rows display no type picker.
- When a pin overrides the guessed type, `coerceScalar` converts each element: to number via `Number()` (logicals map to `1` or `0`, non-finite values map to `null`), to text via `String()`, to logical (`true` for `1`, `"1"`, or case-insensitive `"true"`), or to date by parsing text into a rounded date serial.

### Reconcile

- `syncFields()` reconciles output sockets against parsed fields and returns `{ removed, retyped }`: vanished keys remove their outputs, keys whose socket type changed remove and re-add their output under the same key, and new keys add outputs. The `document` output (plus reserved subclass outputs such as `path`) is never touched.
- Because `NoteNode` holds no editor handle, the caller cleans up cables: `dropStrandedFrontmatterCables` deletes cables from removed keys and keeps a retyped key's cable only when `canConnect(newType, targetInputType)` still holds. After a retype, the caller calls `reconcileFcTypes` to adapt downstream Format Controllers, since an in-place socket retype fires no connection event.
- While the Note textarea has focus, edits remain in a local draft and commit to the node on blur; the card reconciles on blur (only when the body differs from the last reconciled body) and on type-pin changes, never per keystroke ([[B19]] spreadsheetHabits).
- **Tests:** `noteFrontmatterSync.test.ts` verifies that retyping evaluates cables against each input's declared rung (preserving cables into adoptive inputs); `noteFcPropagation.test.ts` verifies downstream Format Controller adaptation ([[type-propagation-on-in-place-socket-retype]]); `noteNodeRanks.test.ts` verifies rank-preserving type pins.

### Knap in a Note

- A Note node exposes its own frontmatter fields as template variables: `templateVariables()` converts each field via `toTemplateValue` using its socket type so dates become ISO text.
- `data()` returns all field outputs plus `document`:
  - Without Knap syntax, `data()` returns `makeDocument(body, {}, …, { source: body })` synchronously.
  - With Knap syntax, the entire text (including the frontmatter block) renders with `keepUnknown`. On success, `document` carries the rendered text; on failure, `document` emits `#SYNTAX!` while frontmatter field outputs still emit normally.
- **Quoted Knap fields:** A frontmatter field holding a quoted Knap tag (such as `total: "{{ price | round }}"`) emits its rendered value on its output socket. After a successful render, `renderedFields` re-parses the rendered frontmatter and infers each quoted Knap field's value and type like an unquoted scalar (`guessScalarText`: blank, `~`, or `null` yields `null`; then `true`/`false`, numbers, ISO dates as serials, complex text, else string). Rendered values are cached by raw tag text and reused across syncs while unchanged. If the rendered type differs from the current socket type and no type pin is set, the Note node runs `syncFields` in a microtask, drops stranded cables, re-renders itself, and reconciles Format Controllers.

### The Note card

- **Chrome and field strip (`NoteNode.tsx`):** The card displays a title bar (collapse chevron, editable title, color swatch), a strip of field rows, the `document` socket, and the body. Each field row shows a type glyph, the key, a preview (formatted by an attached Format Controller for numeric fields), and the output socket. Frames preview as `rows×cols Frame`, Cubes as `rows×cols×depth Cube`, tables as `rows×cols Table`, lists as their first four items, and dates as `DD-MMM-YYYY` ([[C44]] dateSerials). The field strip stays mounted when collapsed so sockets and cables survive.
- **Resizing:** Minimum card size is 160 by 80 px, plus 22 px per field row and 6 px of padding when any field row exists. Resizing writes no undo entry and autosaves on pointer release. When standoffs exist, release settles them one frame later (after measuring painted size) with the resized Note pinned so partners align to it.
- **Read view and interactive checkboxes:** The read view renders the Knap output (using variables from the last committed sync with `keepUnknown`) with frontmatter stripped and without resolving `` `=name` `` spans (since Notes have no inputs). When Knap rendering leaves the body unchanged, GFM task checkboxes are interactive: ticking the Nth rendered checkbox calls `toggleTaskMarker` (`noteMarkdown.ts`), which probes each `[ ]`/`[x]` marker in source through the renderer and commits the one that flips only the Nth rendered checkbox, ensuring ordered lists, blockquotes, callouts, code blocks, comments, and frontmatter count identically to the read view. Clicking anywhere else switches the Note card into edit mode.

## Reports

### Fields and inputs

A Report node persists `label`, `body` (empty by default), `width` (200), `height` (96), `collapsed`, `sideVars`, and `pageName`. It defines three fixed sockets:

| Socket | Kind | Role |
|---|---|---|
| `template` (Template) | document input | A wired Note object supplying the template text. |
| `records` (Records) | cube input, uncoerced (`rawInputs`) | Mail-merge rows. A Frame arrives intact as a Frame, preserving typed date columns. |
| `document` (Document) | document output | The rendered report document. |

- **Variable inputs:** Every root variable of the active source creates one `trueany` input in first-use order. The fixed names `template` and `records` are never created as variable inputs, and `record` and `index` are omitted while `records` is wired.
- **Active source:** `activeSource()` returns the wired template's `source` (falling back to its `body`) when `template` is wired, or the Report node's own `body` otherwise.

### Socket reconcile

- `syncRefs()` runs whenever the overlay commits a body. Without a wired template, required inputs match the root variables of `body`; with a wired template, they match the persisted `sideVars`. Before the first compute, all `sideVars` names are preserved so saved cables reconnect before the template object resolves. Departing variable inputs are removed and returned in `removedInputs`, and the overlay drops their cables.
- During `data()`, if the active source's variables differ from the current sockets, `reconcileInputs` updates the key list immediately and reconciles sockets in a microtask: it adds new inputs, drops cables on departing inputs via `dropInputCables` before removing them ([[input-cable-pruning#The ordering rule]]), and re-renders the card. `sideVars` stores the active variable names while a template is wired and clears otherwise.

### Compute

`data(inputs)` executes in order:

1. **Read fixed inputs:** Read `template` (kept only when it is a `DocumentValue`) and `records` (any non-null object).
2. **Reconcile variable inputs:** Align variable sockets with the active source.
3. **Extract template defaults:** When `template` is wired, construct a throwaway `NoteNode` from the template source to read its frontmatter fields as **defaults**. Any unwired variable falls back to the template field of the same name and adopts that field's socket type as its source type.
4. **Resolve variable values:** Record each variable's value as its wired object, else its default, else `null`. Card rows and on-screen spans read these via `refValue`, which also returns the wired Note for `refValue("template")` and the wired records (collected if lazy) for `refValue("records")`, returning `undefined` when unwired. A variable counts as **present** only when wired or defaulted; absent variables are omitted from template variables rather than set to `null` so bare filter arguments like `list:numbered` fall back to the literal word and `{{ x ?? "none" }}` triggers its fallback.
5. **Build `refs`:** Populate `refs` from the variables, adding `template` (the wired `DocumentValue`) and `records` (the wired object) when present.
6. **Rewrite bare tags:** Run bare-tag rewriting (`templateSource`). When `records` is unwired and no Knap syntax remains, return `makeDocument(src, refs)` synchronously.
7. **Prepare async render:** Otherwise execute asynchronously. If the template source contains Knap syntax, render the throwaway Note first so unwired variables default to rendered field values rather than raw tag text. Convert each present variable with `toTemplateValue` (reading any lazy Frame reference in full first). When a template is wired, the `template` variable holds the raw source text.
8. **Render output:** When `records` is wired, convert it to rows (Frames and Cubes expand to row arrays; values that are not arrays of plain objects contribute no rows), bind the rows to `records`, and run the mail merge. Otherwise render once.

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

- Any render or page-name error emits `#SYNTAX!` on `document`.
- The Report node caches `templateVars` (the data forms from the last compute) and `pages` for the overlay and webpage export. `renderedBody()` re-renders the current source against the last compute's variables for webpage export, treating errors as empty output.

### Mail merge

`renderKnapPages(body, variables, records, nameTemplate)` generates one page per record:

- Up to `MAX_PAGES` (500) records are rendered; additional records are dropped and `total` records the full count.
- Each page renders the body with the host variables plus `record` (the current row) and `index` (1-based).
- Each page's name renders `nameTemplate` (the Report node's `pageName`) with the same variables and trims whitespace; a blank result defaults to the 1-based index.
- Page names are deduplicated case-insensitively by appending ` (2)`, ` (3)`, and so on so a batch never writes two pages to the same note.
- The first page whose body or page name fails to render aborts the batch and emits its errors as the document's `#SYNTAX!`.
- The resulting `DocumentValue` stores `pages`, the joined `body`, and `total` when truncated. `batchTruncation(total)` returns `{ truncated, shown, total }` for UI callers displaying `"500 of N"` (the overlay pager and Write to Obsidian).
- **Tests:** `mailMergeSeed.test.ts` exercises the Mail Merge seed end to end: a template Note wired into `template` (supplying variable inputs and frontmatter defaults), a ledger wired into `records` producing one named page per row with frontmatter intact, and the resulting batch reaching Write to Obsidian.

### The Report card

- The Report card (`ReportNode.tsx`) acts as a canvas anchor and preview surface (template editing happens in the overlay).
- It renders the Template row, the Records row, a divider, one row per variable input (showing the label and its `refPreview` formatted by any attached Format Controller), a second divider, and a hero box.
- The hero box displays the Document chip (which opens the overlay) or the error code when `document` is an error; clicking an error with a known origin navigates to the producing node.
- When collapsed, all inputs converge onto one `CollapsedInputPill` so cables stay intact.

## On-screen rendering of the span

- **Portal architecture (`InlineRefBody`):** `InlineRefBody` injects sanitized HTML imperatively, locates every `<code>` element matching `^=name!?$`, swaps it for an empty `<span>`, and portals an `InlineRefValue` component into each slot. Because React never owns the parsed HTML tree, re-renders never orphan portals. Each `InlineRefValue` subscribes to the cable-value store and re-renders only when its own `refValue(name)` changes.
- **Shared renderer (`InlineRefValue`):** Both Report previews and Dashboard boxes ([[dashboards-and-html-pages#A box]]) render values through `InlineRefValue`, with Dashboards enabling `rich` (25 scrolling rows for Frames) and `fill` (uncapped container sizing for charts). Because `InlineRefValue` tracks the feeding node, interactive figures such as Record pagers and Choice Ladder buttons update their source node directly, KPI cards use their Value input's `valueFormat`, and embedded document spans resolve formatting through the producing Report's `sourceId`.
- **Format resolution:** Span formatting uses the Format Controller docked on the Report input, or the first one reachable upstream through passthrough nodes (`resolveRefAnnotation`). Embedded Frames read per-column formats from the node feeding the input rather than from the Report node.

| Value kind | Rendered output |
|---|---|
| number | Formats with `formatNumberWithAnnotation` when an annotation exists, or `formatScalar` otherwise. |
| date | Formats the serial with `formatNumberWithAnnotation` when an annotation exists, or `DD-MMM-YYYY` otherwise; card rows and webpage export follow the same rule. |
| text | Applies the annotation's text case if present, or displays unchanged. |
| logical | Applies the annotation's logical style. |
| complex | Formats as a complex number using the annotation when present. |
| unit cell | Extracts the magnitude in the annotation's display unit and formats it as a number. |
| list | Formats the first four items in brackets, appending `…` when longer. |
| null or missing | Displays `—`. |
| error | Displays its error code with error styling and tooltip. |
| LAMBDA | Renders KaTeX display math `f(p1,\,p2) = <body as LaTeX>` (`formulaToLatex`), falling back to plain `λ(params) = expr` while KaTeX loads or if conversion fails, plus a "where" legend for parameter descriptions. The annotation's `lambdaView` can select `signature` (`λ(params)`), `mono` (monospace plain text), or `syntax` (syntax-highlighted formula) instead of the default `katex`. |
| chart | Renders at the container's width (capped at 640 px, or 320 px before measurement) by 200 px tall with the annotation's font scale; KPI and scale cards render immediately without waiting for width measurement. |
| Mermaid | Renders the diagram via `MermaidView`. |
| picture | Renders an `<img>` at the object's height, or `"no image attached"`. |
| SVG | Renders sanitized markup via `SvgFigure` with the selected layer highlighted, or `"no SVG loaded"`. |
| Frame | Renders a scrollable `FrameDisplay` grid (25 rows by 12 columns in the Report overlay). |
| Cube | Renders the compact cube display. |
| DocumentValue | Renders its Markdown body with frontmatter stripped, substituting inner spans from its `refs` as preview text and leaving unknown names as literal spans. |

- **Collapsible figure bars and units:** In the Report overlay, every figure kind (chart, Mermaid, picture, SVG, Frame, Cube, document) renders inside an open-by-default collapsible bar titled with the object's title or input name. The `!` highlight flag tints inline text forms only. Because Report nodes are not unit-aware ([[unit-flow]]), united values arrive with their unit tag stripped and display units only via a resolved annotation.

### The view of a Frame embed

- In the Report overlay, every Frame embed includes a Show as Cards button beside its title bar (toggling to Show as Table once active). Switching displays the Table popup's Cards view (`FrameCards.tsx`, shared with Dashboard boxes) laid out as a grid across the preview width so it flows with surrounding text instead of scrolling in its own column.
- View choices persist per input on the Report node (`refViews`, mapping input name to `"cards"`), applying to all pages of a mail merge as well as the `records` input. `keepRefViews` prunes entries when their inputs leave the card.
- Switching to Cards overrides any specialized Frame view (such as Pivot or Profile), matching Dashboard boxes. Report card rows, embedded document spans, and Write to Obsidian are unaffected (vault writes always emit a GFM pipe table).
- **Short previews (`refPreview`):** Card rows and webpage export use `refPreview`, which outputs the inline text forms above and, for figures, the object's title, selected SVG layer, or kind label (`chart`, `diagram`, `image`, `svg`, `frame`, `cube`, `document`).
- **Tests:** `reportRefViews.test.ts` tests per-input persistence, pruning on removal, and support for `records`. `reportShowcaseSeed.test.ts` tests the Report Showcase seed end to end across bare-tag embeds (scalar, inline Frame, chart, KaTeX LAMBDA, Mermaid diagram, embedded Note) and multi-page mail merge output.

## The markdown renderer

`renderNoteMarkdown` (`noteMarkdown.ts`) renders all Note-shaped Markdown: Note cards, the overlay, embedded documents, and webpage exports. It uses an isolated `marked` instance configured for GFM with single newlines treated as line breaks, keeping help prose and catalog descriptions (`Markdown.tsx`, `descriptionMd.ts`) unaffected so error codes in documentation are never parsed as tags. It returns unsanitized HTML that every caller sanitizes. Outside fenced code blocks, it strips `%% comments %%` (removing the whole line when a comment stands alone) and trailing ` ^block-id` markers before parsing.

| Form | Rendered output |
|---|---|
| `[[target#heading\|alias]]`, `![[…]]` | Renders as a `sol-md__wikilink` span (using the embed variant for `!`), displaying the alias if present or the target and heading otherwise. |
| `#tag` at a word boundary (start of text, after whitespace, or after an opening bracket) | Renders as a `sol-md__tag` span. A valid tag starts with `#` followed by letters, digits, `_`, `-`, or `/` and cannot be all digits, matching Obsidian and Vault Folder's `tags` column (`TAG_BODY` in `vaultCube.ts`). Error codes (`#NAME?`, `#DIV/0!`, `#N/A`) and all-digit tokens are not tags. |
| `==text==` | Renders as `<mark class="sol-md__hl">`. |
| `$tex$` (no whitespace adjacent to inner delimiters, no trailing digit) and `$$tex$$` | Renders via KaTeX once loaded, or shows the raw source in a pending span beforehand; KaTeX parse errors display the escaped TeX. |
| `> [!kind]± Title` | Renders as a callout with an icon chosen by kind; `failure`, `fail`, `missing`, `danger`, `error`, and `bug` use danger styling. Unknown kinds default to `note`, and a blank title uses the capitalized kind. |

- **KaTeX loading (`katexLoader.ts`):** KaTeX loads lazily. `useKatexRender` initiates loading, `useKatexReady` subscribes to readiness, and consumers re-render once the chunk loads. In-app KaTeX renders HTML only (without MathML), while webpage export renders MathML only.
- **Tests:** `noteMarkdown.test.ts` covers Obsidian inline syntax (wikilinks with aliases, headings, embeds, and valid versus non-tag `#` forms); `noteTaskToggle.test.ts` verifies that toggling the Nth rendered checkbox updates its exact source line; `knapHighlight.test.ts` confirms that editor highlighting preserves every character while marking Knap and Markdown tokens.

## The overlay

`ReportOverlay.tsx` provides the full editing and reading surface, with open and docked state stored in `reportStore`. When open and docked, the root element carries `html.sol-report-docked` ([[layout-chrome]]), and closing clears the dock state. Clicking a Document chip opens whichever Report or Note node produced that document across any graph including composite subgraphs (`documentSource.ts`); if no matching node exists, the overlay renders nothing and leaves Escape unhandled.

- **Opened on a Note:** The overlay displays a read-only panel with the title, dock and close buttons, and the Note's raw body rendered with frontmatter stripped, without executing Knap rendering.
- **Opened on a Report:**
  - **Source pane:** A transparent textarea overlays a syntax-highlighted backdrop (`knapHighlight.ts`), which HTML-escapes all characters before highlighting Markdown and Knap tokens. Edits stay in a local draft ([[B19]] spreadsheetHabits) and commit to `node.body` (triggering autosave and socket reconciliation) on blur, close (Escape, close button, or backdrop click), or switching to the Preview tab; inserting an embed commits immediately. When a template Note is wired, the pane displays the template source read-only under `"Template from the wired Note. Edit it there."`
  - **Preview pane:** The pane renders `templateSource(draft)` against the latest `templateVars` 250 ms after the last keystroke. Debouncing avoids remounting embeds and jumping scroll on every keystroke, keeping the prior render visible until the new render completes. Render errors replace the preview with their `line:column` messages.
  - **Embed Note:** A picker lists every Note in the graph. Selecting one inserts `{{ <name> }}` as its own paragraph at the caret (minting an addressable name if needed), creates the variable input, and wires the Note's `document` output to it.
  - **Filters:** A searchable catalog lists every standard Knap filter with an example; clicking an entry inserts ` | <example>` at the caret.
  - **Export:** The Export button triggers webpage export when enabled by site chrome.
  - **Dock:** On desktop only (narrow screens are already full-screen), Dock toggles a 440 px right-side panel (`--report-dock-w`) with no backdrop. While docked, a compact Draft/Preview toggle replaces the side-by-side split, the canvas narrows by the dock width, and viewport-fixed chrome (navigation pill, HUD column, socket legend, and command palette) shifts left accordingly.
- **Responsive layout and embeds:** On desktop, the overlay fills the height beneath the Header. At viewport widths of 760 px or less, layout switches to Draft and Preview tabs based solely on width rather than device detection. Empty image or SVG embeds display muted inline hints (`"no image attached"`, `"no SVG loaded"`) rather than errors. Frame embeds scroll horizontally when wide and never scroll vertically so their chip stays visible.
- **Template and mail-merge controls:** Embed Note and Filters are disabled while a template Note is wired. When `records` is wired, the preview displays one page at a time under a header bar containing a pager (`‹`, `name.md`, `i / N`, `›`), a `"first N of M"` notice when capped, and the **Page name** field, which commits on blur or Enter and triggers a graph recompute.

## Write to Obsidian

The Write to Obsidian node's Note target accepts a `DocumentValue` on `in` and writes native Obsidian Markdown (never HTML). It executes only when the Run button is clicked and loads disarmed ([[B18]] safeToShare). Clicking Run refuses with a status message if the node is disarmed, the vault is the read-only demo vault, the app lacks filesystem access (web), no vault folder is configured, the note has no name, the input object is an error (reporting its code), or the input object is not a document. The Properties target (writing rows to frontmatter) is a separate mode of the same sink.

- **Target path and preview:** The `path` input or literal names the target note; a leading `folder/` prepends to the node's subfolder and a trailing `.md` is stripped. A blank name falls back to the node's label and then to `note`. Empty, `.`, and `..` path segments are discarded so writes cannot escape the vault, and file names pass through `sanitizeName` (stripping `<>:"|?*` and control characters from the final segment). Preview reports the planned action (Create, Overwrite, Append to, or Rewrite the block in) along with the character count.
- **Pages:** A document carrying `pages` writes one note per page named after that page; if a page name sanitizes to empty, it falls back to `<target>-<position>` (for example, `Report-2`). Collisions within a run (ignoring case, whether from sanitization or numbered fallbacks) append ` (2)`, ` (3)`, and so on to prevent overwrites on case-insensitive filesystems. An empty `pages` array writes nothing and reports that in the status. A single document without `pages` writes one note under the target name. Status text reports `Wrote N notes` (or `N of total` when capped) plus any asset count.
- **Markdown assembly:** For each page, `assembleDocumentMarkdown` resolves every distinct span name once via a callback resolver (keeping DOM rendering and file I/O out of the pure assembly module), substitutes each span, and prepends YAML frontmatter when `frontmatter` is set. A highlighted span (`` `=name!` ``) whose resolved output is a single non-empty line becomes `==result==`; multi-line block outputs stay unmarked, and empty outputs remove the span.

| Value | Written Markdown |
|---|---|
| Frame | Renders as a GFM pipe table with cells formatted by column type (`formatFrameCell`), `\|` escaped, and newlines replaced by spaces; a Frame with no columns writes nothing. |
| Mermaid | Renders as a fenced `mermaid` code block. |
| LAMBDA | Renders as `$$` display math (`f(params) = body`) followed by a "where" list (`- *param* — description`); bodies that cannot convert fall back to `` `λ(params) = expr` ``. |
| DocumentValue | Writes its body with its own frontmatter stripped. |
| picture | Writes web URLs as `![alt](url)` (escaping brackets and backslashes in alt text, replacing line breaks with spaces, and percent-encoding spaces, parentheses, and angle brackets in the URL), saves attached `data:` URLs as vault assets embedded via `![[file]]`, and omits any other source. |
| chart | Rasterizes the source node's live SVG (or a provider-supplied SVG such as Gantt) to PNG at 2× to 4× scale (targeting at least 640 px wide), saves it as an asset, and embeds `![[file]]`; writes nothing if the chart is not mounted on the live canvas or is under 8 px. Computed styles are baked into the SVG because the vault lacks app CSS. Live elements measure their rendered bounding box (since Recharts roots lack reliable intrinsic dimensions before paint), while provider SVGs use root `width`/`height` (units stripped) or `viewBox`. Because live DOM measurement is required, charts only export on Run. |
| null | Writes nothing. |
| anything else (number, text, logical, error, list, unit value, complex, Cube) | Writes the same text shown on screen via `refPreview` with the source Report's resolved annotation (`resolveRefAnnotation`). |

- **Assets:** Exported assets are named `<note name>-<ref name>.<ext>` with wikilink metacharacters (`#`, `^`, `[`, `]`, `|`) stripped, and are saved to the configured asset subfolder or alongside the note. Embeds use Obsidian's shortest-path link (`assetLinkTarget`): a bare file name when unique across the vault ignoring case, or the full vault path otherwise. The vault is scanned once per write up to six folders deep skipping hidden folders (`listVaultFiles`), falling back to bare names if listing fails. Duplicate asset names within a run (ignoring case) append ` (2)`, ` (3)`, and so on, while reruns overwrite previous assets under the same names. Chart source nodes are located by following the cable into the producing node's input of the same name.
- **Write modes (`mergeNoteText(existing, md, mode, blockName)`):**
  - `overwrite` replaces the entire note with the generated Markdown.
  - `append` appends the Markdown after existing content with trailing whitespace trimmed and one blank line between.
  - `block` owns the region between `%% solenoid:begin <label> %%` and `%% solenoid:end %%` (`managedBlock.ts`), keyed by the writer node's addressable name so multiple writers can target one note independently while keeping markers hidden as Obsidian comments in reading view. An existing marker pair outside code fences is replaced in place; otherwise a new pair is appended after one blank line. Orphan begin markers are left untouched, and each end marker closes the nearest preceding begin marker of any name so rewrites never swallow intermediate text. Content containing `%%` outside code fences is refused.
  - When the target note does not yet exist, it is created with the generated Markdown (wrapped in markers for `block` mode). Unclosed code fences extend to the end of the note.
- **Frontmatter patching (`frontmatterPatch.ts`, [[vault-bridge#What every VaultBridgeFx holds to]]):**
  - `frontmatterPatch.ts` is the sole writer for existing notes' YAML (used by Write Properties, stamping, and all other note writes). It patches raw text line by line without parsing and reserializing, leaving all untouched bytes identical and writing new values in Obsidian block style (`frontmatterPatch.test.ts` verifies byte preservation and Cube round-trips).
  - Keys whose existing note text already parses to the target value (`readsAs`, such as an unquoted `url: https://x`) are left untouched. Error cells are refused during planning (`cellError`, recorded as the row's `held` reason) and never written. Numbers with units write as formatted in their own unit, and dates write as their calendar day. Reading remains permissive across all Obsidian and hand-authored YAML spellings (`noteFrontmatter.ts`).
- **Frontmatter YAML serialization (`frontmatterToYaml` in `obsidianMarkdown.ts`, sharing `yamlScalar` with `frontmatterPatch.ts`):**
  - Blocks are fenced with `---` and end with a trailing newline, preserving key insertion order and omitting output when no keys exist. Lists serialize as block sequences (or `key: []` when empty).
  - Scalars serialize bare unless YAML would misinterpret them: `null` is empty, finite numbers are bare, `∞` and `−∞` write as `.inf` and `-.inf` (parsed back as `∞` by the note reader, while `.nan` parses blank; [[C24]] arraySemantics), `NaN` is quoted, and logicals write as `true` or `false`.
  - Text is double-quoted whenever it is empty, has leading or trailing whitespace, contains any of `:#[]{}",`, a newline, or a tab, matches `true`, `false`, `null`, `yes`, `no`, `on`, or `off` in any case, starts like a YAML number (optional sign followed by a digit or `.` and digit, such as `+1` or `-.5`), starts with a YAML indicator (`*&!|>%@'`, backtick, or `~`), is a bare or space-followed `-` or `?`, or matches an infinity or NaN keyword (`.inf`, `-.inf`, `.nan` in any case). Tests verify every case round-trips through the `yaml` package.
  - Double-quoted strings escape backslashes, quotes, newlines, carriage returns, and tabs so multi-line values stay valid on one line; C0/C1 control characters outside tab and line breaks are escaped as `\xNN` because js-yaml rejects raw non-printable characters.
  - Keys follow the same quoting rules so keys like `007`, `1.50`, `null`, `~`, or `yes` survive unchanged, and `<<` is always quoted so js-yaml never interprets it as a merge key.
- **Protecting body-derived columns:** Property writes never copy body-derived columns back into frontmatter. Built-in file columns, `note-tasks`, `note-tables`, and `backlinks` (`BUILTIN_READONLY`) are skipped. Columns originating from inline body fields (`Owner:: Ada` from Vault Folder's Fields option) when absent from frontmatter are marked `unchanged` if equal and `refused` with `"an inline field in the note's body, edit it there"` if modified (`resolveKeyOrField`), ensuring a read-then-write pass makes zero unintended edits.
- **Tasks target:**
  - **Create notes** (`createNotes`, off by default) makes a note of its properties for a row whose path has none, folders included, and Preview counts them. Off, such a row is reported unreadable. A note that is there and can't be read is never written over, and a path outside the vault is refused (`obsidianCreatesNotes.test.ts`).
  - When set to Tasks (always chosen explicitly; Auto never selects it), Write to Obsidian reads only `rows`, where each row updates one checklist mark in one note using three required columns: `path` (the note), `line` (1-based line number), and `done` (TRUE or FALSE). These match the output of Unnest applied to Vault Folder's `note-tasks`. Rows missing any required column are excluded from the plan.
  - `planTaskMark` and `setTaskMarks` (`noteBody.ts`, [[vault-bridge#What every VaultBridgeFx holds to]]) modify only the single character inside the brackets: `done` TRUE sets the mark to `x` (leaving existing `x` or `X` untouched), and `done` FALSE clears `x` or `X` to a space while preserving custom status marks (`/` in progress, `-` canceled). Every other byte and line ending in the file stays untouched.
  - A row targeting a non-checklist line, a line inside a code fence, or a line past EOF is refused with `"line N is not a checklist item"`. When `rows` includes a `task` column, the text on that line must still match or the row is refused with `"the item at line N has changed"`, preventing stale writes to edited notes.
  - The plan lists one row per task with `path`, `key` (`line N`), `before` and `after` (bracketed marks populated by Preview), and `action` (`update`, `unchanged`, `refused` with reason, or `unreadable`).
  - Run writes each affected note once with all its updates and reports changed items, written notes, and refused or failed rows without stamping or adding completion dates. The same safety guards apply: Run-only execution, disarmed on load, and demo vault refusal.
- **Stamping:** When `stamp` is enabled and exactly one note was written, `patchFrontmatter` adds a `solenoid:` link pointing to a `Solenoid/<doc>` stub note ([[vault-bridge#What every VaultBridgeFx holds to]]) and merges the stub note. Stamping errors never fail the main write. This is the only frontmatter write on the document path, because a Note's own frontmatter travels inside its body text.
- **Tests:** `noteBody.test.ts` covers task mark updates, custom mark preservation, line and text refusal rules, byte-preserving rewrites, and skipping or refusing body-derived columns during property writes; `run-graph-vault.test.ts` tests the Tasks target end to end against a sample vault copy; `frontmatterPatch.test.ts` tests untouched byte preservation and Cube round-trips; `managedBlock.test.ts` tests managed block insertion, replacement, and isolation; `obsidianMarkdown.test.ts` tests YAML scalar quoting and single-line escaping.

## Webpage export

Clicking Export in the Report overlay saves a single self-contained `.html` file (`reportExport.ts`) through the native save dialog on desktop or a browser download on web. The overlay provides neither PDF nor Markdown export (Write to Obsidian is the Markdown path).

1. **Collect body:** The exporter reads `renderedBody()` (mail merges join pages with the page rule; an empty merge exports an empty body under the title).
2. **Load math:** If the body or any wired document body contains `$`, the exporter loads KaTeX via `loadKatexRenderer` and renders math as MathML (`renderNoteMarkdown(md, { math: "mathml" })`) with TeX annotations stripped so equations display cleanly without external KaTeX stylesheets or fonts.
3. **Capture canvas:** The exporter captures a canvas snapshot via `captureCanvasImage`.
4. **Expand document embeds:** `exportBodyHtml` splits the body at every span referencing a wired document input, rendering each as a `report-export__embed` block titled with the escaped input name, frontmatter stripped, and nested spans substituted with escaped `refPreview` values from its `refs` (leaving unknown names as literal spans).
5. **Render and freeze spans:** Remaining segments render to sanitized HTML, and `substituteRefCodes` / `frozenRefHtml` freeze every rendered `<code>=name</code>` span naming a variable input, `template`, or `records` (leaving unwired fixed inputs and spans inside fenced code blocks untouched). Frozen values are escaped after rendering so text never parses as HTML or Markdown:
   - A Frame converts to an HTML table (replacing a standalone paragraph) with cells formatted via `fmtCell` using `FrameColumn.format` (carrying the producing card's `frameFormatStore` picks), or to a card grid via `frameToHtmlCards` when switched to Cards view ([[#The view of a Frame embed]]), using `planCards` for image, title, and subtitle and `frameCardText` for remaining filled cells.
   - An SVG object with markup re-sanitizes through `sanitizeSvg` and renders at its configured height (replacing a standalone paragraph, omitting the selected-layer glow).
   - An image with an `http(s)` or `data:image` source renders as an `<img>`.
   - A chart freezes to its title while its graphic appears in the Charts section.
   - Any other object freezes to its `refPreview` text with its resolved annotation, wrapped in a highlight when using `=name!`.
6. **Append Charts and Canvas snapshot:** A **Charts** section collects the largest SVG (over 40 by 40 px) from every node wired directly into the Report or into an embedded Note, serializing it from the live canvas with computed styles baked in and labeled with the node's display name. Multi-series chart legends (drawn in DOM beside plots on screen) are rendered directly into the exported SVG beneath the plot as swatches and labels (`nodeChartSvgString`) for both HTML export and vault PNG export. This section includes charts, Mermaid diagrams, and SVG Picker figures. A **Canvas snapshot** section follows with the captured image.
7. **Assemble HTML shell:** The page displays the escaped label (defaulting to `"Report"`) and an `"Exported from Solenoid"` timestamp using an inline dark stylesheet. The `sky` accent tints the title and section rules only when the document declares a report palette, whereas wikilinks, highlights, callouts, and tags always use the accent.

- **File naming and errors:** The export filename strips everything except word characters, spaces, and hyphens from the label and appends `.html` (defaulting to `report.html` if empty). Any failure shows an error notice.
- **Tests:** `reportExport.test.ts` verifies Frame format picks, Cards view export, Charts section scoping to wired Report and embedded Note sources, and report palette stylesheet branding (tested in the stylesheet builder because DOMPurify requires a real DOM).


## What is sanitized, and where

Because document bodies arrive in shared `.json` files, rendered content is never trusted. Each sanitization guard operates at a single boundary ([[engineering#Untrusted content]]):

| Surface | Guard |
|---|---|
| Note card read view and Markdown text values | Every render passes through `sanitizeNoteHtml` (`noteHtml.ts`), which applies DOMPurify and the network gate: without permission, external images, video, audio, SVG `href` attributes, `background` attributes, and any style or attribute that would fetch are blocked ([[live-connections#The network gate]], [[#What CSS may load]]). A `<style>` block is always dropped, granted or not: it would restyle the whole app, the prompt asking for that grant included. Checkboxes are re-enabled after sanitization on marked's own `<input>` elements only. |
| Report preview, Note panel, embedded document, Import Obsidian Note | Rendered HTML passes through `sanitizeNoteHtml`. |
| HTML Page | Rendered HTML passes through `sanitizeNoteHtml`, every non-slot Knap output is HTML-escaped by `renderKnapHtml`, CSS is scoped by `scopeCss`, which leaves nothing in it that fetches ([[#What CSS may load]]), and local images or fonts are restricted to the data folder and inlined (`localAssetPath`, [[dashboards-and-html-pages#HTML pages]]). |
| Webpage export | Each Markdown segment passes through DOMPurify, without its `<style>` blocks; titles, embed headers, chart labels, and frozen values pass through `escapeHtml` after rendering; image sources must use `http(s)` or `data:image`; SVG markup passes through `sanitizeSvg`. Palette accent overrides loaded from files must match `#rrggbb` hex (`palette.ts`). Chart SVGs serialize from the live canvas where each source was already sanitized at intake (Pele with links and images disabled, and SVG Picker at intake). |
| Source highlight | Source text is HTML-escaped before highlight spans are inserted. |
| Links in rendered Markdown | A capture-phase click guard (`installExternalLinkGuard`, installed by `App.tsx`) opens cross-origin `http(s)` and `mailto:` links in the system browser (or a new tab on web) and never navigates the app webview. Same-origin, hash, and relative links are left untouched. |
| File links | Opening a file path in the OS (`fileBridge.openFilePath`) requires confirmation whenever the target is executable, came from a foreign document, or was pasted from one (`writtenElsewhere`). |
| SVG | SVG Picker sanitizes markup once at intake inside its `source` getter, scrubbing `stringLiterals.source` and writing the clean text back before `data()` emits it (`svgSanitize.ts`) so typed, fetched, file-picked, loaded, and pasted SVGs share one guard. Upstream sanitization guarantees safety everywhere downstream `SvgFigure` inlines SVG into the live DOM for hit-testing and persistence. A headless text pass removes script elements, `on*` handlers (quoted or bare), external `href` and `xlink:href` references (`use`, `image`, and anchors) while preserving local `#fragment` references, any `javascript:` or `data:text/html` values, and any attribute that would fetch as CSS (`fill`, `mask`, `clip-path`, `style`; [[#What CSS may load]]), while keeping ids, names, classes, paths, and fills. Where a DOM exists, DOMPurify's SVG profile runs next with `inkscape:label` allowed for layer names and the same check on every attribute as the browser parsed it. A picture never fetches, whatever its document may. SVGs embedded in Reports arrive pre-sanitized, and webpage export sanitizes them again before writing out of the app. |
| KaTeX and lambda syntax view | KaTeX output and `highlightFormula` output are the only unsanitized HTML inserted, as both are generated from parsed values rather than copied from user input. |
| Vault write | Outputs Markdown only; drops `..` segments; sanitizes and deduplicates file names; strips wikilink metacharacters from asset names; escapes web image alt text and URLs; rejects `%%` content in managed blocks; escapes pipes and newlines in Frame cells. |

- **Tests:** `svgSanitize.test.ts` verifies that SVG Picker's intake runs headless, strips scripts, handlers, `foreignObject`, external `image` and `use` references, `javascript:` URLs, and web addresses in `fill`, `mask` and `style`, and preserves ids, names, classes, paths, fills, and local `use` references.
- **Related boundaries:** The remaining two boundaries under [[engineering#Untrusted content]] live in sibling specs: CSV formula-injection escaping on every export (`csvSafety.ts`, covered in [[table-popup]]), and the per-document network gate (`docMetaStore.networkAllowed`, covered in [[live-connections]]).

### What CSS may load

One function decides whether CSS, or an attribute a browser reads as CSS, can reach the network: `withoutFetches` (`cssFetch.ts`), behind `noteHtml.ts`, `scopeCss` and `svgSanitize.ts` ([[B18]] safeToShare).

- **It allows, never lists what is forbidden.** The text is read as a browser reads it (escapes decoded, strings and comments whole), and only functions known to load nothing stay (`HARMLESS`). Any other becomes `none`: `src()`, `image-set()`, `cross-fade()`, one a browser ships next year. A `url()` stays only when its address is in the text itself (`data:`) or on the same page (`#gradient`), written plainly. `@import` goes.
- **Spelling is no way past it.** `\75 rl(…)`, `u\rl(…)` and `@\69mport` are the names they decode to.
- **Attributes.** SVG reads many attributes as CSS, so each one is checked unless it is known to be words or an address with a check of its own (`NOT_CSS`; `isWebUrl` for those).
- **Adding to the list.** A harmless function missing from `HARMLESS` shows as `none` in a page that uses it; add it there.
- **Tests:** `cssFetch.test.ts` holds every spelling that once got through.
