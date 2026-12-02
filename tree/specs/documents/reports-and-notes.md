---
aliases: ["Reports and Notes", "Dashboards"]
tags: [spec, documents]
---
<!-- [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, [[B18]] safeToShare -->

# Spec: Reports, Notes, Dashboards and the Knap template layer

Serves [[C68]] knapIsTheDocumentSyntax, [[B1]] obsidianBet, and [[B18]] safeToShare. This spec defines Markdown document nodes, the Knap templating pipeline, Dashboards, HTML Pages, vault writing, webpage export, and sanitization boundaries.

- **Document nodes:** A **Note** (`NoteNode`, `nodes/annotation.ts`) is a pure source whose frontmatter keys become typed output sockets with no inputs. A **Report** (`ReportNode`, `nodes/report.ts`) is a sink for values whose template variables become dynamic inputs and emits one rendered document. Both emit a **DocumentValue** on their `document` output, consumed by Write to Obsidian, Document chips, and other Reports.
- **Template engine:** Both Note and Report bodies use **Knap** (Obsidian's template syntax, `knap` npm package v0.6.0). `knapTemplate.ts` is the sole rendering wrapper (the overlay's Filters catalog reads `standardFilterMetadata` from the package).
- **Visual siblings:** A **Dashboard** ([[#Dashboards]]) shares dynamic inputs, the value renderer, and full-window chrome with Reports, arranging wired objects in a grid of boxes without surrounding prose. An **HTML Page** ([[#HTML pages]]) combines Knap templates with custom HTML and CSS.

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
  - Knap's parser identifies the leading variable so unary operators (`{{ not done }}` leads with `done`), boolean keywords (`{{ true }}`), and variable-free literals (`{{ "{" }}`) are handled accurately. Because block regions cannot be parked without evaluation, `if` and `for` blocks on unknown names still render empty.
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
- **Shared renderer (`InlineRefValue`):** Both Report previews and Dashboard boxes ([[#A box]]) render values through `InlineRefValue`, with Dashboards enabling `rich` (25 scrolling rows for Frames) and `fill` (uncapped container sizing for charts). Because `InlineRefValue` tracks the feeding node, interactive figures such as Record pagers and Choice Ladder buttons update their source node directly, KPI cards use their Value input's `valueFormat`, and embedded document spans resolve formatting through the producing Report's `sourceId`.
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

## Dashboards

A **Dashboard** (`DashboardNode`, `nodes/dashboard.ts`) is a pure sink that displays its wired objects as boxes on a full-canvas layout. It persists `label`, `board`, `collapsed`, `boardLocked`, `boxColors`, `boxViews`, and `boxStyles` (the board and box maps via `extractInit`) and has no outputs. Dashboards share card rows (`ReportRefRow`), window header controls, and value rendering ([[#On-screen rendering of the span]]) with Reports.

### The layout

- **Group tree (`dashboardLayout.ts`):**
  - The board is a nested tree of groups whose root is a loose column. Each group arranges its items either side by side (a row) or stacked vertically (a column), and each group is either **snapped** or **loose**.
  - Items in a snapped row share top and bottom edges so they always keep one uniform height while retaining independent widths. Items in a snapped column share left and right edges so they always keep one uniform width while retaining independent heights.
  - Items in a loose group size independently, and any unsized item fills its available space; a loose group therefore aligns like a snapped one until an item is explicitly resized. Groups nest freely: a box snapped to one neighbor and loose beside another is stored as a loose row containing a snapped row and the other box.
  - Layout is manipulated directly on the board and through card controls; there is no layout text field on the card and no layout text syntax.
- **Persistence format:**
  - The layout is saved as `board`: the root group `{dir: "col", items}`, where each item is either a box `{box}` (referencing its input name) or a nested group `{dir, snap, items}` (`dir` is `row` or `col`, and `snap` is `true` when snapped).
  - Items may store `w` and `h`, interpreted by their parent group: inside a row, `w` is a relative width weight against siblings and `h` is an explicit height in px (honored only in a loose row, since a snapped row's items inherit the row's height); inside a column, `h` is an explicit height in px and `w` is a width share of the column (honored only in a loose column, since a snapped column's items inherit the column's width).

```mermaid
flowchart LR
    board["board: snapped and loose groups"] --> inputs["one trueany input<br>per box, in reading order"]
    board --> draw["the board drawn live"]
    draw -->|"a grip, an edge:<br>a draft while held"| commit["commitDashboardLayout"]
    card["the card's Add Box"] --> commit
    menu["a box's Rename and Remove"] --> commit
    commit --> board
```

- **Immutable edits and tidying:**
  - Every layout change from either the card or the board runs through one `commitDashboardLayout` call and creates one undo step.
  - Layout operations (`appendBox`, `removeBox`, `renameBox`, `moveBox`, `setHeight`, `setWeights`, `setShare`) return a new tree without mutating the input and finish by running `tidy`.
  - `tidy` removes empty groups, unwraps single-item groups (promoting the item into the group's slot and dimensions), merges a child group into a parent of the same direction and snap mode (rescaling row weights to preserve widths), and drops any `w` or `h` ignored by its parent group.
  - `readBoard` treats invalid saved data as an empty board and discards malformed items, non-positive widths, and heights below the 80 px floor.
- **Tests:** `dashboardLayout.test.ts` covers reading order, malformed saves, tidying, all drop targets, loosening, bottom-edge ownership, and sizing.

### Inputs

- Every box creates one `trueany` input with the box's exact name (including spaces) in reading order (top to bottom down the board, left to right across a row, top to bottom down a column).
- The `DashboardNode` constructor creates these inputs from the saved layout so saved cables reconnect on load.
- `setBoard` drops cables on departing inputs before removing their sockets ([[input-cable-pruning#The ordering rule]]), adds sockets for new names, transfers cables, colors, and views across renames using a new-to-old rename map, and clears metadata for removed boxes.
- `DashboardNode` belongs to the graph core's `SEES_ERRORS`, so error objects reach boxes as displayable values. `refValue(name)` returns the wired object, `null` for a wired blank, or `undefined` when unwired.

### The card

- The Dashboard card (`DashboardNode.tsx`) displays an Open Dashboard button, an **Add Box** button (which appends `Box 1`, `Box 2`, and so on as a loose box at the bottom of the board with a ready-to-wire input), and one preview row per box matching the Report card.
- When a figure's own title matches the row name, the row displays the figure's kind (such as `chart`) instead of repeating the name; Report cards follow the same rule.
- When collapsed, all inputs converge onto one pill and the card displays a Dashboard chip (`DocumentChip` with its own label and opener) instead of the expanded card's Open Dashboard button.

### The board

- **Overlay chrome (`DashboardOverlay.tsx`, `dashboardStore.ts`):**
  - The board covers the canvas between `--chrome-top` and `--chrome-bottom`. On mobile, it covers everything below the accent bar (measured into `--dash-top` to account for the notch inset), while the accent bar keeps its logo and hides the document switcher.
  - While the board is open (including inside a drill-in), `useCoversCanvas` applies `html.sol-canvas-covered` to pause canvas painting underneath ([[html-in-canvas#The GPU texture budget]]).
  - In dark mode, the board background blends 65% from the canvas color toward the box surface so boxes have softer contrast than canvas cards.
  - The board header shows the Dashboard title (followed by the expanded box name when one is expanded), Refresh All Connections (`refreshAllConnections`), Edit Layout, and Close. Pressing Escape dismisses an open menu, inline rename, expanded box, or edit state before closing the board.
- **Sizing and responsive stacking:**
  - Every item lives inside a cell that carries its size. Unsized items take their content height, stretch across their row's height, and (when last in a column) extend to the column's bottom so groups never leave gaps; a group's height matches its contents.
  - Explicitly sized items retain their height (aligned to the top in a loose row) while never shrinking below what their content requires. A box constrained to a fixed height (explicitly sized or stretched inside a sized group) can shrink down to the 80 px floor; all other boxes respect their kind's minimum height.
  - `boxKind` sets each kind's minimum height and flow behavior: **tile** boxes (numbers, short text, errors, KPI cards, gauges) have a 150 px minimum with scaled figures; **figure** boxes (charts, diagrams, pictures) have a 320 px minimum and fill the box; **stack** boxes (Record in Gallery, Board, or List view, and Cards) have a 420 px minimum and scroll; **bar** boxes (Controls panels) size to their content height; and **flow** boxes (Frames, tables, Cubes, documents, long text, Frames shown as cards) size to their content between 150 px and 480 px before scrolling. Bar and flow boxes disable size containment unless explicitly sized.
  - At 640 px width or less, groups and cells dissolve (`display: contents`) and boxes stack in reading order sized to their content, with tighter gaps and padding and arranging handles hidden. Two adjacent compact boxes (numbers, blanks, text of 24 characters or fewer, KPI cards, or gauges) share a row with each value scaled by length to fit, while a lone compact box occupies its own row. Non-KPI charts keep a 300 px minimum height, documents, tables, and cards cap at 480 px (or 65% of the screen), and diagrams cap at 360 px.
  - When a scrollable box reaches its scroll limit, wheel and touch gestures hand remaining scroll to the board: new gestures chain naturally, and an in-progress touch swipe hands off through `installTouchScrollChain` (`touchScrollChain.ts`).

### A box

Each box renders its name as a label and displays its wired object through `InlineRefValue` with `rich` (a Frame's 25 scrolling rows with no trailing chip, since the box menu opens the popup) and `fill` (charts measure the box width and height without a cap). A chart's own Title appears beneath the box label unless it duplicates the box name ignoring case (`figureFor`), while all other chart options render normally.

- **Lone values:** Numbers, KPI card numbers, error codes, and dates render centered and scaled via container query units in the UI font at weight 750 (28 to 84 px). Text, lists, and hints render smaller (18 to 40 px). Numbers inherit Format Controller formatting with no extra box override.
- **Specialized Frame views:** Frames whose popup opens on a custom view render in that view (`specialFrameView`, `SpecialFrameView.tsx`): PIVOTBY outputs draw as `PivotFigure` ([[table-popup#The Pivot view]]) using the Pivot node's saved options without the ribbon (folds made in the box persist on the Pivot node), and Describe outputs draw as Profile tiles. Expanded Report embeds and expanded Display cards use the same rule, while compact card previews and collapsed Displays stay plain tables. Any future popup view added to `specialFrameView` propagates to all surfaces automatically.
- **Charts, diagrams, pictures, stacks, and tables:**
  - Charts, diagrams, and pictures fit the box (diagrams preserve aspect ratio).
  - Cards and Record Gallery, Board, or List views stack taller than the box and scroll from the top (`stacksRecords`). Their containers reserve scrollbar space (`scrollbar-gutter: stable`, matching sized Displays and Frame Cards views) so appearing scrollbars do not trigger reflow loops in masonry layouts.
  - Documents, Frames, Cubes, and Frame Cards views keep their natural height and scroll within the box. Tables (Frame grids, Cubes, and Pivots) span edge to edge on a sunken neutral ground beneath a hairline under the label (or directly under a tinted header bar), keeping gridlines, a sticky header row, and first/last column padding aligned with the label. Pivot tables override Markdown table rules via `.pivot-view` (outranking `.sol-md table`, `th`, and `td`) to keep separate borders for seamless frozen first-column scrolling, right-aligned numbers, and a neutral header ground.
- **Row peek:** Clicking any row in a Frame rendered as a table (`FrameDisplay` with `openRows`, enabled on every rich embed including Dashboards, Reports, and HTML Pages) opens `RecordPeek.tsx` showing every column (including columns past the 12-column preview cap) formatted by column type, titled by the row's first text cell. The peek is portaled to the page to escape box size containment and sizes to its fields without enforcing the 440 px popup floor. Compact card previews do not open row peeks.
- **Errors, unwired boxes, and interactive figures:**
  - An error box displays its error code, its message (or standard explanation), and, when an origin node is known, a Caused by button that closes the board and navigates to that node.
  - An unwired box displays a muted dash or the box's hint.
  - Interactive figures behave just as they do on a Display: Record ‹ › buttons and Choice Ladder actions update the upstream node, and KPI cards apply their Value input's format.

### The box's Filter

- Any box holding an object whose popup supports filtering displays the same Filter input in its label bar (`SearchField`, `boxFilter.ts`).
- Filtering matches all typed words across formatted cell text across the entire Frame (beyond the 25 rendered rows, displaying `n of N`), narrows Frame Cards, Pivots, and Profiles, filters Gantt tasks, and filters Record or Cards figures (displaying `n matches`).
- A Record box's filter updates the core query (`setRecordQuery`) while active and clears automatically when the box leaves the board (when closing the board or expanding another box).
- Each box filters independently, the board opens unfiltered, and pressing Escape while the Filter contains text clears the filter before closing anything else. Boxes 380 px wide or narrower (and all boxes on narrow screens) collapse the Filter to a magnifier icon until tapped. Boxes holding objects without popup filters (numbers, charts, Cubes, documents) omit the Filter.

### Motion

Content inside boxes animates during the board's intro window whenever the board opens, a box expands, or an expanded box returns to the board. All boxes animate together within roughly 900 ms (`DashboardOverlay.css` § Motion) while the overlay holds the `dashboard-overlay--intro` class for 1150 ms. Outside that window, recomputed charts appear immediately without replaying intro animations, while changing numbers still count smoothly to their new values. Only content animates; box containers never fly in.

| Content | Motion |
|---|---|
| Number | Counts up to its value (`CountUp`, ease-out), formatted on every frame; subsequent updates count from the previous value to the new one. Dates do not count. |
| Text, list, hint, document, Record card, KPI value | Rises into place; a KPI change value follows a beat behind. |
| Line or area chart | Draws from left to right. |
| Bars | Grow from their baseline. |
| Funnel bands | Expand outward from their center. |
| Pie slices, treemap cells | Pop outward from their centers. |
| Gauge | Arc sweeps from the left end. |
| Table rows, Frame cards | Cascade in within the intro window. |
| Diagram | Fades in. |
| Error | Settles in. |

Under reduced motion, all content renders immediately at rest and numbers show their final values with no counting animation.

### The box menu

Each box label includes a ⋯ menu shown on hover (and always visible on touch screens), rendered on the page outside the box so box clipping never cuts it off:

| Item | Behavior |
|---|---|
| Expand, Back to Board | Expands the box to fill the board alone; choosing Back to Board, pressing Escape, clicking the header back button, or double-clicking the label returns to the board. Double-clicking a label on the board also expands the box. |
| Show on Canvas | Closes the board and navigates to the node feeding the box. |
| Show as Cards / Table | Toggles a Frame box between grid view and the Table popup's Cards view laid out across the box (`boxViews`). |
| Color swatches, No Color | Tints the box like a canvas Group (`boxColors`, mapping name to palette slot): a solid header bar with contrast ink, a 2 px border (darkened in light mode), and a body wash at 8% opacity in dark mode or 14% in light mode. Chart boxes (including KPI cards, gauges, Records, and Cards figures) keep a neutral body so the wash never distorts data colors. |
| Hide Label, Show Label | Hides the name bar (`boxStyles`, `label: false`) and floats the drag grip, Filter, and ⋯ button over the box's top edge on hover (always on touch screens) so the box remains movable and configurable. |
| Hide Frame, Show Frame | Places the box directly on the board without a border or background (`frame: false`). |
| Align Left, Align Center | Aligns a lone value or KPI card to the left edge (`align: "left"`); centered by default. |
| Rename | Edits the box name inline in the label (Enter or clicking away commits; Escape cancels). Rejects blank names, case-insensitive duplicates, and names containing reserved characters (`\|`, `*`, `:`, a leading `#`, or a lone `.`). |
| Remove | Commits the layout without the box. |

### Arranging the board

The board is arranged live in place while every box continues rendering its current object (`DashboardEditing.tsx`):

- **Moving a box:** Dragging the grip at the left of a label (visible on hover, always on touch screens) starts a move after 6 px of pointer travel so plain clicks do nothing. The box dims, a floating chip carrying its name follows the pointer, and an accent bar indicates the drop target (`dropAt`):
  - **Beside a box** (within its outer fifths): The moved box snaps beside that box. If the target is already in a snapped row, the moved box joins that row taking half of the target's width; otherwise the pair forms a new snapped row taking the target's slot and height.
  - **Above or below a box** (within its upper or lower half): The moved box snaps into a column with that box, sharing one width.
  - **On the board** (within 14 px of a top-level item's top or bottom edge, or in the open gap beyond): The moved box drops loose at full width.
  - **Over its own slot** (after dragging at least 24 px from the start point): A snapped box loosens in place, marked by an outline. The box leaves its group while remaining neighbors stay snapped at their shared height, and the box clears its shared dimension so it fills its space until resized. Continuing onto a neighbor's edge snaps it to that neighbor instead.
  - Releasing the pointer commits the move; pressing Escape or canceling the pointer aborts it.
- **Resizing widths:** Each gap between adjacent items in a row acts as a drag handle that redistributes width between the two items (never below 120 px each), snapping to twelfths of the row width within 10 px. Items in a loose column (including the root board) have a right-edge handle setting their width share (snapping to twelfths), and double-clicking the handle resets the item to full width.
- **Resizing heights:** A box's bottom edge acts as a drag handle targeting `heightOwner`: when a box belongs to a snapped row, its bottom edge resizes the row; when an unsized box is last in a column stretched by a row or sized column, its bottom edge resizes that column, moving and lighting the edges of every box ending on that line; otherwise it resizes the box itself. Heights never shrink below 80 px, and double-clicking clears the explicit height.
- **Locking:** The header lock toggle (saved as `boardLocked`) hides all drag and resize handles for read-only viewing. Arranging is also disabled while a single box is expanded and on mobile layouts where boxes stack.
- **Drag polish:** Active drags preview as a live draft and commit a single undo step on release only if the layout actually changed (returning a box to its original spot or clicking a handle adds no undo entry). Dragging near the top or bottom edge smoothly auto-scrolls the board at a speed proportional to proximity, strictly in the direction of pointer travel so starting near an edge does not trigger unwanted scrolling. During a height drag, a hidden spacer preserves total scroll height so shrinking the bottom box does not collapse the scroll position under the pointer, while dragging past the bottom extends scroll space smoothly. While any drag is active, the page holds the drag cursor, unrelated hover handles stay hidden, and a dragged box hides its own resize handles.

### Undo

Every board edit creates one undo step: layout changes record on graph recompute, while color and view changes record through `notifyGraphChanged`. Pressing Ctrl+Z works while the board is open without closing it: because undo rebuilds the graph with new node ids, `dashboardStore` tracks the Dashboard's addressable name alongside its id, resolves it again via `openNodeId`, and ignores close signals triggered by graph rebuilds.

### The showcase

`dashboard-showcase.json` (in Charts & reports beside the Report showcase) provides a live end-to-end model: monthly sales, channel shares, pipeline stages, and an annual target feed formulas for total revenue, margin, the last two months, share of target, and a margin-derived status. Its board displays formatted numbers, a KPI card, text, a line chart, a target gauge, a channel treemap, a deal funnel, the monthly Frame, a paged Record, and a live Report.

## HTML pages

An **HTML Page** (`HtmlPageNode`, `nodes/htmlPage.ts`) renders user-authored HTML and CSS populated with graph objects in a full-screen view. Like a Dashboard, an HTML Page node is a sink with no outputs, and its card ends with a Page chip that opens the view. It shares Knap templates ([[C68]] knapIsTheDocumentSyntax) and dynamic variable inputs with Reports, and shares full-screen chrome and value boxes with Dashboards.

- **Role in the graph:** An HTML Page serves strictly as the final presentation layer. Data retrieval, filtering, joining, and charting live in graph nodes where each step can be inspected and modified directly, while the HTML Page only formats, loops over, and lays out the resulting objects.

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

- **Files and persistence:**
  - An HTML Page node persists `label`, `fileName` (its `.html` file), `styleFile` (an optional `.css` file), `sideVars`, and `collapsed`.
  - Both file paths are relative to the data folder (Settings ▸ Data), matching Local File, and are read through the same file bridge: the desktop app's folder, the headless runner, or on the web the bundled demo vault (`demoVaultData.ts`). The card uses the data folder's file picker filtered to each file type.
  - The node reads its files once per file name, folder, or Refresh (when the window regains focus while the page is open, or on Refresh All Connections) rather than on every compute. An unreadable file emits `#REF!` naming the file while keeping existing inputs intact.
  - On desktop, an HTML Page card with no page selected offers **New page**, which writes starter `.html` and `.css` files (`STARTER_HTML`, `STARTER_CSS`) under `pages/` in the data folder at the first unused name (`starterName`: `page`, `page-2`, and so on) without overwriting existing files and selects both. The starter template includes a value, a filtered value, a figure, and a loop so the card exposes one input of each kind immediately.
- **Document structure:** A full HTML document contributes its `<body>` and all `<style>` blocks, while an HTML fragment serves as its own body. Scripts, event handlers, and any other elements rejected by the note sanitizer never reach the screen ([[#What is sanitized, and where]]), preventing embedded pages from executing code.
- **Inputs:** Every root variable in the body's Knap template creates one `trueany` input with that exact spelling in first-use order. Departing inputs drop their cables before socket removal ([[input-cable-pruning#The ordering rule]]), and `sideVars` preserves the names so saved cables reconnect before the files are loaded. `HtmlPageNode` belongs to the graph core's `SEES_ERRORS`, allowing error objects to flow into slots as values.
- **Rendering:**
  - A bare `{{ name }}` tag referencing a wired input becomes a slot (`embedBareVariables`, then `slotsFor`: `<span data-sol-ref="name">`) rendered by `InlineRefValue` with the input's resolved Format Controller annotation.
  - A bare tag inside an HTML attribute (such as `style="width: {{ pct }}%"`) cannot host a portaled component, so `attributeSlotsAsText` prints it as escaped text instead.
  - Every other tag renders through `renderKnapHtml`, which appends an HTML-escape filter after the tag's own filters so `{{ title | upper }}` for `Q<3` outputs `Q<3` rather than raw markup, and `{% for r in sales %}{{ r.Region }}{% endfor %}` iterates over a Frame's rows.
  - A tag referencing an unwired input remains verbatim in the output so missing bindings stay visible. Any Knap error produces `#SYNTAX!` with its line and column messages.
- **Stylesheet scoping:**
  - `scopeCss` combines inline `<style>` blocks and the external CSS file into one stylesheet scoped under `.sol-htmlpage__doc`, rewriting `html`, `body`, and `:root` to target the page container itself. Styles therefore never leak to the rest of the app, and app styles apply only where the page leaves them unset.
  - `@import` rules are stripped, and any `url()` other than an inline image or font is replaced with `none` so the stylesheet never performs network fetches.
  - Selector lists split only on top-level commas (leaving `:is(h1, h2)` and `[title="a,b"]` intact). Statement at-rules (`@charset`, `@layer a, b;`) terminate at their semicolon so following rules are still scoped. Every nested rule-bearing at-rule (`@media`, `@supports`, `@container`, `@layer`, `@scope`, `@starting-style`, and any unknown block at-rule) scopes its inner rules, while declaration-only at-rules (`@font-face`, `@keyframes`, `@page`, `@property`, and similar) pass through verbatim.
  - The page's scroll container forms its own stacking context so page `z-index` values never cover the back button. The sanitizer strips `<form>` elements while keeping their inner fields so form submission cannot navigate the app; Notes and Reports enforce the same rule.
- **Local pictures and fonts:**
  - A page can reference local assets with standard web paths such as `<img src="images/logo.svg">`, `style="background: url(images/grain.png)"`, or `@font-face { src: url(fonts/Fraunces.woff2) }`.
  - `localAssetPath` resolves each path relative to the file containing it (a leading `/` resolves from the data folder root). The node reads matching files and inlines them as `data:` URIs (`assetRefs`, `withAssets`), preserving zero network fetches and unchanged sanitizer rules.
  - Stylesheet assets resolve when the stylesheet is read; HTML assets resolve after Knap renders so data-driven paths (such as `<img src="{{ p.Photo }}">` reading `photos/ada.png`) work as well.
  - Only supported image formats (png, jpg, gif, webp, avif, svg) and font formats (woff2, woff, ttf, otf) in `ASSET_TYPES` are loaded, strictly inside the data folder (paths climbing out with `..` resolve to nothing), up to `MAX_ASSET_BYTES` (8 MB) per file.
  - Within HTML, only actual tag attributes trigger asset resolution, so literal `src` or `url()` text inside code (`<code>&lt;img src="a.png"&gt;</code>`) stays untouched. Assets reload once per Refresh with the page. Unreadable asset paths remain as written and are listed on the card (`"pages/img/gone.png isn't in the data folder"`) while the rest of the page still renders. Demo vault images and fonts ship in the web build via `DEMO_VAULT_BINARY`.
- **On-screen display (`HtmlPageOverlay.tsx`, `htmlPageStore.ts`):**
  - The overlay fills the entire window with no app chrome (menu, toolbar, status bar, or Header) above it, and `useCoversCanvas` pauses canvas painting underneath.
  - A top-left back button with the Solenoid mark (`sol-htmlpage__back`) uses neutral light or dark app styling regardless of page colors and clears mobile notches. It hides while scrolling down and reappears on upward scroll, at the top, when the pointer approaches it, or on keyboard focus; clicking it or pressing Escape closes the page.
  - Browser Back and Android back gestures (`androidBack.ts`) step backward one page at a time: a page opened via link returns to the linking page, and the first page returns to the canvas without leaving the app. `htmlPageStore.ts` tracks this trail and pushes a browser history entry per opened page, unwinding those entries on close.
  - The outer page scroller disables horizontal panning (`overflow-x` hidden) so wide code blocks or tables scroll within their own containers, and the document pads its top clear of the back button. Returning window focus reloads the page's files so external edits appear immediately.
  - On open, the page scroller takes keyboard focus so arrow keys, Space, and Page Down scroll the page while blocking canvas shortcuts behind it; closing restores previous focus.
  - Rendered HTML passes through `sanitizeNoteHtml` (with the document's network gate) and is injected imperatively like a Report preview, with each slot's value portaled into place. Scalars, text, dates, lists, and errors render inline using the page's font and text color (errors keep their red styling).
  - Figures (charts, Frames, Cubes, diagrams, pictures, SVGs, and documents) render inside a Dashboard box (`dashboard-box`) with the input name as the label and `rich` and `fill` enabled. Chart, diagram, and picture boxes default to 320 px tall and fill their box; Frames, Cubes, documents, and Controls panels size to their content up to 480 px and then scroll. Frames, Cubes, and tables omit their size chip (`[6×2 Frame]`) on an HTML Page while keeping it on Dashboards and Reports. Pages can size or hide individual boxes via scoped slot selectors such as `[data-sol-ref="sales"] .dashboard-box { height: 200px }`.
- **Palette and typography:**
  - App colors and fonts are CSS variables, so a page setting them in `:root` (for example `:root { --surface: #fff; --text: #1f2430; --border: #e7e1d6; --font-sans: Georgia, serif }`) styles its boxes, Frames, and charts automatically; unset variables inherit the active light or dark app theme.
  - Each slot establishes a `FigureScope` (`chartCore.ts`) so figures read CSS variables from their local container rather than the app root. This lets page-wide or per-slot rules (such as `[data-sol-ref="trend"] { --chart-1: #c2410c }`) theme SVG chart axes, grids, and series (`--text-dim`, `--border-strong`, `--chart-1` through `--chart-12`, with single-series charts using `--chart-1`), US Map land, borders, and labels (`--surface-raised`, `--border-strong`, `--text-dim`), Waterfall and Candlestick colors (`--chart-up`, `--chart-down`, `--chart-neutral`, defaulting to the palette's green, vermilion, and blue), Gauge tracks (`--gauge-track`), and canvas chart fonts. `--chart-font-scale` multiplies a chart's text size on top of any Format Controller scale.
  - Page `@media (prefers-color-scheme: …)` rules are rewritten under `:where(html[data-theme="…"])` with zero extra specificity so pages follow the app's active theme rather than the OS preference. When a page sets its own ground and ink without setting `--surface-raised`, `HtmlPageOverlay.css` derives the raised surface (such as chart tooltips and map land) from the page's ground and ink at zero specificity so a light page inside the dark app never shows dark tooltips with dark text. Surfaces outside HTML Pages set no scope and read app variables as usual.
- **Stable CSS hook classes:** Figure containers expose `.sol-box`, `.sol-box__label`, `.sol-box__value`, and `.sol-box__title` so a page that supplies its own headings can hide built-in titles (`.sol-box__label, .sol-box__title { display: none }`). These class names are stable, whereas internal app classes alongside them may change.
- **Printing:** While an HTML Page is open, pressing Ctrl+P / ⌘P (handled directly by the overlay because the desktop webview has no built-in shortcut) or using the browser Print menu adds `sol-printing-page` to the root element and activates an `@media print` block in `HtmlPageOverlay.css`. Printing hides the app chrome and back button, paginates across as many sheets as needed with preserved backgrounds (`print-color-adjust: exact`), avoids splitting boxes across page breaks, and honors the page's own `@media print` rules. PDF export is handled through the system print dialog.
- **Links:**
  - `pageLink` handles clicks on links inside an HTML Page without changing the app's own URL.
  - Fragment links (`<a href="#chairs">`) smoothly scroll to the matching `id` (which Knap can populate, such as `<section id="{{ c | lower }}">`).
  - Relative links to another `.html` file inside the data folder (`team.html`, `../q3.html#east`) open the HTML Page node in the same graph targeting that file and scroll to any fragment `id`, showing a notice if no matching node exists.
  - `http(s):` and `mailto:` links open externally through `openExternal`. Any other scheme, path outside the data folder, or non-page file does nothing.
  - Graphs can link multiple HTML Pages into a multi-page site: the showcase's Contents page links to sibling pages under thumbnail covers in `pages/images/thumbs/`, regenerated after edits via `node scripts/page-covers.mjs [seed] [page…]`. Responsive layouts on mobile rely on the page's own `@media` rules.
- **Tests:** `tests/graph/nodes/htmlPage.test.ts` covers stylesheet scoping (selectors, lists, `@media`, untouched `@keyframes`, and blocked fetches), document splitting, bare-tag slots, first-use input ordering, Knap rendering and escaping, Frame row loops, unwired tags, missing file errors, save round-trips, local asset resolution and rejection of traversal or unsupported types, data-driven asset paths, missing asset notices, and quoted inline fonts versus stripped web `url()` values. The HTML Showcase example exercises the demo pages end to end.

## What is sanitized, and where

Because document bodies arrive in shared `.json` files, rendered content is never trusted. Each sanitization guard operates at a single boundary ([[engineering#Untrusted content]]):

| Surface | Guard |
|---|---|
| Note card read view and Markdown text values | Every render passes through `sanitizeNoteHtml` (`noteHtml.ts`), which applies DOMPurify and the network gate: without permission, external images, video, audio, SVG `href` attributes, `background` attributes, and fetching styles or `<style>` blocks are blocked ([[live-connections#The network gate]]). Checkboxes are re-enabled after sanitization on marked's own `<input>` elements only. |
| Report preview, Note panel, embedded document, Import Obsidian Note | Rendered HTML passes through `sanitizeNoteHtml`. |
| HTML Page | Rendered HTML passes through `sanitizeNoteHtml`, every non-slot Knap output is HTML-escaped by `renderKnapHtml`, CSS is scoped with `@import` and non-inline `url()` rules stripped by `scopeCss`, and local images or fonts are restricted to the data folder and inlined (`localAssetPath`, [[#HTML pages]]). Inline `data:` URLs are exempt from the network gate (`CSS_FETCH`, `webUrl.ts`). |
| Webpage export | Each Markdown segment passes through DOMPurify; titles, embed headers, chart labels, and frozen values pass through `escapeHtml` after rendering; image sources must use `http(s)` or `data:image`; SVG markup passes through `sanitizeSvg`. Palette accent overrides loaded from files must match `#rrggbb` hex (`palette.ts`). Chart SVGs serialize from the live canvas where each source was already sanitized at intake (Pele with links and images disabled, and SVG Picker at intake). |
| Source highlight | Source text is HTML-escaped before highlight spans are inserted. |
| Links in rendered Markdown | A capture-phase click guard (`installExternalLinkGuard`, installed by `App.tsx`) opens cross-origin `http(s)` and `mailto:` links in the system browser (or a new tab on web) and never navigates the app webview. Same-origin, hash, and relative links are left untouched. |
| File links | Opening a file path in the OS (`fileBridge.openFilePath`) requires confirmation whenever the target is executable, came from a foreign document, or was pasted from one (`writtenElsewhere`). |
| SVG | SVG Picker sanitizes markup once at intake inside its `source` getter, scrubbing `stringLiterals.source` and writing the clean text back before `data()` emits it (`svgSanitize.ts`) so typed, fetched, file-picked, loaded, and pasted SVGs share one guard. Upstream sanitization guarantees safety everywhere downstream `SvgFigure` inlines SVG into the live DOM for hit-testing and persistence. A headless text pass removes script elements, `on*` handlers (quoted or bare), external `href` and `xlink:href` references (`use`, `image`, and anchors) while preserving local `#fragment` references, and any `javascript:` or `data:text/html` values while keeping ids, names, classes, paths, and fills. Where a DOM exists, DOMPurify's SVG profile runs next with `inkscape:label` allowed for layer names. SVGs embedded in Reports arrive pre-sanitized, and webpage export sanitizes them again before writing out of the app. |
| KaTeX and lambda syntax view | KaTeX output and `highlightFormula` output are the only unsanitized HTML inserted, as both are generated from parsed values rather than copied from user input. |
| Vault write | Outputs Markdown only; drops `..` segments; sanitizes and deduplicates file names; strips wikilink metacharacters from asset names; escapes web image alt text and URLs; rejects `%%` content in managed blocks; escapes pipes and newlines in Frame cells. |

- **Tests:** `svgSanitize.test.ts` verifies that SVG Picker's intake runs headless, strips scripts, handlers, `foreignObject`, external `image` and `use` references, and `javascript:` URLs, and preserves ids, names, classes, paths, fills, and local `use` references.
- **Related boundaries:** The remaining two boundaries under [[engineering#Untrusted content]] live in sibling specs: CSV formula-injection escaping on every export (`csvSafety.ts`, covered in [[table-popup]]), and the per-document network gate (`docMetaStore.networkAllowed`, covered in [[live-connections]]).
