---
aliases: ["Save format and load path"]
tags: [spec, documents]
---
<!-- [[B12]] noForwardCompat, [[B28]] wysiwygValues, [[C28]] literalsIffEditable, [[C35]] unknownViaPlaceholder, [[C58]] tableInputRawText -->

# Spec: Save format and load path

Serves [[B12]] noForwardCompat and [[B28]] wysiwygValues, together with the save-path rules [[C28]] literalsIffEditable, [[C35]] unknownViaPlaceholder, and [[C58]] tableInputRawText. This spec defines the serialized graph schemas (`SavedGraph` JSON and the canonical text form), node `init` capture, the load and rollback path, the strict validator, and document storage.

## A save loses nothing quietly

- A saved document must reopen identically to how it was left, preserving every card, cable, value, and setting. When a save or load cannot guarantee that, it fails explicitly and leaves the existing good copy untouched so autosave never overwrites intact work with a degraded copy. This principle governs this spec, [[per-doc-autosave-persistence]], and the persistence test sweeps; the sole product policy choice—refusing newer save versions—lives in [[B12]] noForwardCompat.
- Every document exists in three representations: the live graph (editor plus side stores), the `SavedGraph` JSON object, and the text form (one node per line followed by a JSON sidecar).
- JSON saves are always produced by routing the live capture through the text form, making the text form the single canonical projection. Node naming rules live in [[addressable-model]], autosave slot rotation in [[per-doc-autosave-persistence]], and inline literal conventions in [[inline-literal-maps]].

## Where the code lives

| File | Role |
|---|---|
| `src/graph/persistence.ts` | `SavedGraph` types, `serializeGraph`, `loadGraph`, `rebuildGraph`, and the autosave debounce |
| `src/graph/persistenceCore.ts` | Pure helpers: `CURRENT_SAVE_VERSION`, `validateSavedGraph`, `deriveMissingNodeSockets`, and slot selection |
| `src/graph/textForm.ts`, `crates/solenoid-graph/src/text_form.rs` | `writeTextForm`, `readTextForm`, and `parseNodeLine`. The Rust core writes and parses text (`text_form.rs`), while the app assigns node names and passes the init field order. Values serialize as valid serde JSON preserving key order and numeric spellings. Every seed round-trips to identical text; hand-written edge cases (escapes, number spellings, key order, malformed lines) are frozen in `fixtures/core/text-form.json.gz` (`coreTextForm.test.ts`, `tests/text_form.rs`) |
| `src/graph/nodeInit.ts` | `extractInit`, `INIT_FIELD_ORDER`, and `INIT_EXTRA_FIELD_ORDER` (shared by paste, save, and `nodeOnCore`) |
| `src/graph/graphValidate.ts` | Strict validator (`validateGraph`, `validateText`) |
| `src/graph/documentStore.ts`, `documentStoreCore.ts` | Document library and `localStorage` persistence |
| `src/graph/fileSession.ts`, `fileBridge.ts` | Disk save and open (desktop dialogs, browser download and upload) |
| `src/graph/imageAssets.ts` | Writing image bytes beside the saved file instead of embedding them |
| `src/graph/saveTimeStore.ts` | Read seam node classes use to access save clocks |
| `src/graph/nodes/placeholder.ts` | `PlaceholderNode`, the stand-in for an unknown node type |
| `src/graph/nodeCtorRegistry.ts` | `ctorRegistry()`, mapping class names to constructors |

## The persisted type is the class name

- Each node persists its JavaScript `constructor.name` as its `type` (for example, `ValueInputNode`), and loading resolves `type` through `ctorRegistry()` ([[#The persisted type is the class name]]).
- `ctorRegistry()` builds lazily once by invoking every factory in `FLAT_CATALOG` and mapping each instance's `constructor.name` to its constructor. The first class registered under a name wins, and any throwing factory is skipped (so saves of that type load as a Placeholder). The class name also serves as a dispatch key for `SEES_ERRORS`, group collapse, and pins.
- **Required invariants (MUST):** Production builds must preserve class names, and no two catalog classes may share a name. Because Vite 8 defaults to the Oxc minifier (which lacks a keepNames option), `vite.config.ts` pins `build.minify: "esbuild"` with `esbuild.keepNames: true`.
- **Rationale:** Because the class name is the persisted identity ([[#A save loses nothing quietly]]), minifying class names breaks every load. Name collisions are even more dangerous: the registry retains the first class registered, causing saves of the second class to rebuild silently as the wrong node type with different sockets and wrong computation instead of triggering the Placeholder path.
- Every catalog constructor accepts an optional `init` object and rebuilds the node's full configuration from it. `PlaceholderNode` is omitted from the catalog and instantiated only by the loader.

## `SavedGraph`

`SavedGraph` is the top-level serialized object. Optional fields are omitted when empty rather than written as empty arrays or `null`.

| Field | Type | Meaning |
|---|---|---|
| `v` | number | Format version. `CURRENT_SAVE_VERSION` is `2`. Required. |
| `nodes` | `SavedNode[]` | Every node on the main canvas, including Groups, Format Controllers, and Notes. Required. |
| `connections` | `SavedConnection[]` | Every cable. Always written; the structural gate permits it to be absent. |
| `standoffs` | `SavedStandoff[]`? | Arrangement constraints between two nodes ([[standoffs]]). |
| `drawnCables` | `SavedDrawnCable[]`? | Free-drawn annotation curves ([[drawn-cables]]); these reference no nodes. |
| `pins` | `Pin[]`? | Pinned output values: `{ nodeId, outputKey }`. |
| `comments` | `SavedCommentData[]`? | Node-anchored comment threads: `{ id, nodeId, author, text, resolved, time? }`. `id` is the comment's own identifier (its digits seed the comment counter on load); `time` is epoch milliseconds, defaulting to load time when absent. |
| `frameFormats` | `FrameColumnFormat[]`? | Per-column display formats on a Frame: `{ nodeId, column, ann }`, where `ann` is a Format Controller annotation object ([[format-model]]). |
| `palette` | `{ base?, overrides? }`? | Document palette choice layered over the app palette; `overrides` maps slot id to hex color. |
| `reportPalette` | `{ base?, overrides? }`? | Same palette override shape, scoped to report and export surfaces. |
| `meta` | `{ author?, tags?, foreign?, networkAllowed? }`? | Document properties. `foreign` and `networkAllowed` track per-document network permission ([[engineering#Untrusted content]]). The document title lives on the library entry rather than here. |
| `savedAt` | number? | Epoch milliseconds of the disk write that produced the file. Stamped exclusively by the file-write path (never by `serializeGraph`) so autosaves, undo snapshots, and seeds remain deterministic. |
| `packs` | string[]? | Provenance list of pack ids active at save time; ignored on load. |

```mermaid
mindmap
  root(("a SavedGraph"))
    ["v: the format version, 2"]
    the graph
      ["nodes: SavedNode"]
        ["id, type, name, x, y"]
        ["init: the node's saved fields"]
        ["literals, stringLiterals"]
        ["size, collapsed, flipped, sections, foreign"]
      ["connections"]
    ["side tables: keyed to nodes"]
      standoffs
      pins
      comments
      frameFormats
    ["document state"]
      palette
      reportPalette
      ["meta: author, tags, network permission"]
    ["drawnCables: free-drawn curves"]
    ["savedAt: when the file was written to disk"]
    ["packs: the packs on at save time, never read on load"]
```

- Seed files in `src/graph/seedGraphs/*.json` are `SavedGraph` objects with additional menu metadata (`label`, `order`, `group`, `hidden`) that the loader ignores.

### `SavedNode`

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The node's id within this save. After a text-form round trip it equals `name`. Never persists as a live id across loads. |
| `type` | string | The JavaScript class name. |
| `name` | string? | Addressable name matching `^[A-Za-z_][A-Za-z0-9_]*$`, unique per document. Always written; optional only in the TypeScript type. |
| `x`, `y` | number | Canvas position of the node's top-left corner, rounded to integers on capture. Missing values default to `0`. |
| `init` | object | Plain-JSON constructor arguments produced by `extractInit`. |
| `literals` | `Record<string, number>`? | Inline numeric input values keyed by input socket key. |
| `stringLiterals` | `Record<string, string>`? | Inline text input values (raw text, CSV lists, column picks) keyed by input socket key. |
| `size` | `{ w, h }`? | Manual resize dimensions from `nodeSizeStore` (such as Display's resize grip, [[resizable-content-nodes]]), rounded. |
| `collapsed` | `true`? | Whether the card body is collapsed (`collapseStore`), distinct from a Group's own `init.collapsed`. |
| `flipped` | `true`? | Whether input and output sockets are mirrored left-to-right (`socketFlipStore`). |
| `sections` | `{ [label]: boolean }`? | Per-section manual fold overrides (`false` folded, `true` expanded) keyed by `CardSection` label (`sectionFoldStore`). Unlisted sections follow their default state. |
| `foreign` | `{ scripts?: true, network?: true, elsewhere?: true }`? | Trust metadata for a card copied from another person's document: pending user approval for scripts or fetches, plus permanent `elsewhere` provenance (`foreignCardStore`, [[B18]] safeToShare). Preserved through the text form like `sections` so undo, autosave, and reloads keep prompting until approved. |

### `SavedConnection`

- `{ source, sourceOutput, target, targetInput }`, where source and target are node ids within the save and the other two fields are socket keys.

### Side tables

- **`SavedStandoff`:** `{ a: { nodeId, anchor }, b: { nodeId, anchor }, min, max, locked? }`, where `anchor` is one of `n e s w ne nw se sw`, `min` and `max` are rounded on capture, and `locked` is written only when true.
- **`SavedDrawnCable`:** `{ points, shape, arrows, width, headScale, color }`. `points` contains at least two `{ x, y, angle? }` entries with integer `x` and `y` (`angle`, in degrees clockwise from +X, is included only when overridden). `shape` is `spline | straight | diagonal`; `arrows` is `none | start | end | both`; `color` is a palette slot id. On load, malformed entries and entries with fewer than two valid points are dropped, missing or invalid style fields fall back to defaults (`spline`, `end`, width `2.4`, head scale `1`, `gray`), out-of-range widths or head scales clamp to valid bounds, and drawn cable ids are regenerated.
- **Groups:** Groups are ordinary `GroupNode` instances rather than a side table. Their `init.members` array lists member node ids, from which live group membership is reconstructed on load.
- **Composites:** A Composite's internal subgraph is stored inside `init.internal` as `{ nodes: [{ id, type, init, literals?, stringLiterals?, size?, collapsed?, flipped?, sections?, x?, y? }], connections: [...], standoffs?, pins?, comments?, frameFormats? }` (main-canvas node fields minus `name`, plus the four node-keyed side tables scoped to its inner cards), alongside `init.inputPorts` and `init.outputPorts` (each naming its internal boundary marker via `internalNodeId`). Internal ids survive round trips without text-form rewriting ([[composite-nodes]]). Top-level `standoffs`, `pins`, `comments`, and `frameFormats` contain only main-canvas entries, so every entry lives exclusively on the graph that owns its node (`SideTables` in `savedNodeBody.ts`).

## Capturing a node's `init`

- `extractInit(node)` builds a node's `init` object from the live instance ([[#The capture is a fixed point, and plain JSON]]).
- Copy/paste routes every card through the same `savedNodeBody` helper used by save, ensuring paste and save preserve identical configuration, size, collapse, and flip state. A `PlaceholderNode` pastes as another Placeholder for the same missing type via `placeholderFor` (shared with the loader and composite hydration), retaining its sockets, type-derived name, and remapped node references inside its saved `init`. Among side tables, paste carries only `frameFormats` (`pastedSideTables` in `copyPaste.ts`); carrying pins, comments, and standoffs on paste is tracked in `docs/backlog.md`.
- `extractInit(node)` collects fields in three stages:
  1. Every key in `INIT_FIELD_ORDER` present on the node (own or inherited) whose value is neither `undefined` nor a function is copied directly. This whitelist covers scalar and simple settings (`label`, `op`, `value`, `expr`, `tableText`, `members`, `hostNodeId`, `width`, `height`, and similar fields).
  2. Object-valued extras are deep-copied, filtering several maps to live keys so undo leftovers never leak into saves:
     - `funcs` and `fieldTypes`: shallow copies.
     - `filterExclude`: each array copied.
     - `pivotView` (Pivot): only non-default options (`savedPivotView` in `pivotLayout.ts`), omitted when all options match defaults and restored with defaults for any missing or unknown option (`readPivotView`).
     - `detailFields` (Pivot): copied array of Details columns ([[table-popup#The Pivot view]]), omitted when empty.
     - `condConfig`: only rows `k` whose `value<k>` or `column<k>` input still exists.
     - `keyOrder` (List Sort): only rows `k` whose `key<k>` input still exists, omitted when empty.
     - `titles` and `selectedKeys`: only live input keys, omitted when empty.
     - `varDescriptions` (live `varNames` with non-blank text), `varUnits` (live variables with non-empty units), and `varRequired` (live variables).
     - `bindings`: live definition variables (`defVars`) with non-empty values, sorted by key.
     - `inputPorts` and `outputPorts` (each port copied), `scenarios` (`{ id, name, overrides }` each), `dataTableValues` (each array copied), and `goalSeek` / `monteCarlo` (copied when set; `null` is omitted).
     - `uncertainty`: included only when positive, with `distribution: "uniform"` included only when non-normal.
     - `internal`: the result of `snapshotInternal()` when defined on the node.
  3. For nodes with dynamically grown value rows (where `addValueInput` or `addValuePair` exists), `init.valueKeys` records every current input key so the constructor rebuilds the exact row set.
- Literal values never enter `init`; they persist solely in `SavedNode.literals` and `stringLiterals` and are restored after construction. Keeping namespaces separate prevents collisions when a literal key shares a name with an `init` field (such as Pad Text's `width` input beside card `width`, or a Script parameter named `label`). Constructors may still accept literal keys in `init` for catalog presets or hand-written text form, with saved literal maps taking precedence on load.

### The capture is a fixed point, and plain JSON

- **Required invariants (MUST):** For every catalog node, `extractInit(new Ctor(extractInit(n)))` equals `extractInit(n)`—including non-default booleans and modified literal maps—and every captured value survives `JSON.parse(JSON.stringify(v))`.
- **Rationale:** A field captured by `extractInit` but ignored by the constructor would vanish silently on reload ([[#A save loses nothing quietly]]). Checking JSON survival prevents non-JSON values (`Map`, `Set`, class instances, `NaN`, or `Infinity`, which serialize as `{}` or `null`) from passing in-memory tests while corrupting saved files.
- Constructors that normalize inputs (such as Group deriving `label` from `title`) list those exceptions explicitly with their rationale.

Tests: `persistenceSweep.test.ts` verifies across every catalog node that `extractInit` is a fixed point across construction, that flipped booleans and perturbed literals survive, that all captured values survive JSON serialization, that dynamically added rows preserve socket order across reload, that no literal-only key or literal value leaks into `init`, and that `varDescriptions` retains only live non-blank variables.

### Every field is persisted or deliberately transient

- Every own field on a catalog node must fall into one of three categories ([[#Every field is persisted or deliberately transient]]): captured by `extractInit`, transient by naming convention (`cached*` derived display state or `_*` private internals), or listed with a rationale in the `DELIBERATELY_TRANSIENT` table in `tests/graph/persistenceSweep.test.ts`.
- Typical deliberately transient fields include compiled `ast` and `evaluator` instances (rebuilt from `expr`), per-pass error and result caches, frozen random rolls, fetch handles, image `dataUrl` buffers (persisted via `assetPath`), and sink `enabled` arm flags (so every load starts disarmed per [[B18]] safeToShare).
- **Required invariant (MUST):** Any own field absent from all three categories fails the persistence sweep by name. Without this check, a field omitted from `INIT_FIELD_ORDER` would pass round-trip equality while silently resetting on every reload (as originally happened to `asofDirection` on as-of Join).
- Table Input and the paint grid persist raw keyed text (`tableText`) as the source of truth; the matrix is derived on compute and blank lines survive in every position ([[C58]] tableInputRawText).

Tests: `persistenceSweep.test.ts` verifies that every own field of every catalog node is classified, that no field is both persisted and listed as transient, that every transient entry still exists on its class, and that as-of Join's `asofDirection` round-trips.

## Capturing the graph: `serializeGraph()`

### Saving binds the main graph

- **Required invariant (MUST):** Composite drill-in overrides the active editor, area, and history through `activeGraph.ts` exclusively for interactive canvas operations (keyboard shortcuts, copy/paste, context menus, and per-card socket or row edits). `getEditor()`, serialization, autosave, and load always target the main graph so saving while drilled into a Composite saves the full document rather than overwriting it with the internal subgraph ([[#A save loses nothing quietly]]).

Tests: `activeGraph.test.ts` verifies that interactive actions route to the subgraph during drill-in while `getEditor()` remains on the main graph, that `getOwningEditor` and `getOwningView` return the graph owning any node (including closed Composites), and that a main-graph card retypes on its own surface while a drill-in is open.

### Every save passes through the text form

- `serializeGraph()` reads the main graph via `getEditor()` and `getView()` ([[#Saving binds the main graph]]), returning `null` if no editor exists. Otherwise it runs `readTextForm(writeTextForm(raw))` ([[#Every save passes through the text form]]), where `buildRawSavedGraph` builds `raw`:
  - **Nodes:** One `SavedNode` per editor node in editor order. `name` comes from `nodeNameStore.ensure` (assigning a default name if absent); `x` and `y` are rounded view coordinates; `literals` and `stringLiterals` are copied whenever declared on the class (even if empty); and `size`, `collapsed`, `flipped`, `sections`, and `foreign` come from their stores.
  - **Placeholders:** A `PlaceholderNode` serializes as the missing node it represents, restoring `missingType` as `type`, copying `savedInit` as `init`, and copying its saved literal maps back verbatim ([[C35]] unknownViaPlaceholder).
  - **Connections and side tables:** `connections` come from the editor; `standoffs`, `pins`, `comments`, and `frameFormats` are filtered to entries whose nodes all belong to the main editor via `savedSideTables` (which a Composite's `snapshotInternal` also runs on its internal editor); `drawnCables`, `palette`, `reportPalette`, and `meta` come from their stores; and `packs` comes from the active pack set. Empty lists are omitted.

```mermaid
flowchart LR
    main["the main graph<br>(never a drill-in)"] --> raw["buildRawSavedGraph:<br>nodes, cables, side tables,<br>palettes, meta, packs"]
    raw --> w["writeTextForm:<br>node lines + sidecar"]
    w --> r["readTextForm"]
    r --> sg["the SavedGraph that is stored:<br>ids renamed to names,<br>topological order"]
```

- Passing through the text form renames every `id` to its node `name`, orders nodes topologically, and canonicalizes field order.
- **Required invariant (MUST):** Every top-level `SavedGraph` field must be written by `writeTextForm` and read back by `readTextForm`. Omitting a field from either direction deletes it on every save and allows autosave to overwrite the intact copy ([[#A save loses nothing quietly]]), as once happened to `comments` and `reportPalette`.
- Ordering node lines by dependency rather than canvas position keeps git diffs focused on actual edits instead of reshuffling lines whenever a card is dragged.

Tests: `textFormCatalog.test.ts` verifies that every catalog node, literal, and socket cable survives the text-form round trip with identical rebuilt `init`, and that a user-emptied literal map remains empty.

## The text form

A document in the text form consists of a header of node lines, a separator line containing exactly `---`, and a JSON sidecar.

```
<node line>
<node line>
...
---
<sidecar JSON>
```

### Node lines

```
node-line   = name ": " type { " " field }
field       = init-field | num-literal | str-literal | empty-map | connection
init-field  = key "=" json
num-literal = "lit:" key "=" json-number
str-literal = "str:" key "=" json-string
empty-map   = "lit:{}" | "str:{}"
connection  = key "<-" source-name "." output
output      = bare-output | json-string
key         = bare-key | json-string
bare-key    = [A-Za-z_][A-Za-z0-9_:]*
bare-output = one or more characters, none of which is a space, `"` or `\`
```

Reading rules (`parseNodeLine`):

- The node name is everything before the first `": "` (colon followed by space); any line lacking `": "` is malformed. The node type is the text following `": "` up to the next space.
- The remainder of the line splits into tokens on spaces outside JSON strings. Inside a JSON string, a backslash escapes the following character. Multiple consecutive spaces are accepted, while tabs are not token separators.
- Each token must begin with a key followed by `=` or `<-`, or the line is malformed. Although the bare-key regex permits `:` anywhere, in practice bare keys use `:` only for `lit:` and `str:` prefixes. Quoted keys are treated literally without prefix interpretation (`"lit:x"=1` is an `init` field rather than a literal), and quoted keys on connections take no prefix.
- A `key=value` token parses `value` as JSON: `lit:` keys write to `literals`, `str:` keys write to `stringLiterals`, and all other keys write to `init`. Values must be valid JSON (`label=Months` fails; `label="Months"` succeeds).
- An `input<-Source.output` token splits on the first `.` after `<-`. Node names never contain dots, while output keys may. Output keys starting with `"` decode as JSON strings; otherwise they are taken verbatim. Input keys outside the bare pattern are JSON-quoted like any other key.
- Blank lines in the header are ignored. The header ends at the first line equal to `---`; a document missing that separator is rejected.
- Duplicate node names are rejected.
- Malformed input either throws a plain `Error` or produces a valid graph that `writeTextForm` can serialize again; the parser never hangs and never returns a half-parsed structure that fails downstream.

Writing rules (`writeTextForm`, `text_form::write`), guaranteeing byte-identical output for an unchanged graph:

- **Names:** Nodes receive names in array order. A node retains its saved `name` if it is a valid, unclaimed identifier; otherwise it receives the next unused `<Prefix>_<n>` default, where the prefix is the type without a trailing `Node` (`Filter_1`, `Filter_2`) and `n` increments from 1 per prefix, skipping taken names. This matches `nodeNameStore` (`nodeNaming.ts`) and runs in the app via `assignNames`, which passes the assigned names to the Rust core.
- **Line order:** Lines are emitted in topological order using Kahn's algorithm over connections, always choosing the ready node whose name sorts first by Unicode code point (uppercase before lowercase). Nodes remaining in cycles follow in code-point order by name. Connections referencing nodes absent from the save are ignored for ordering.
- **Field order:** Each line writes name, type, and `init` fields—ordered by `INIT_FIELD_ORDER`, then `INIT_EXTRA_FIELD_ORDER` (`funcs`, `filterExclude`, `condConfig`, `fieldTypes`, `titles`, `selectedKeys`, `varDescriptions`, `varUnits`, `varRequired`, `bindings`, `keyOrder`, `pivotView`, `detailFields`), and then remaining keys sorted by code point, dropping `undefined` values—followed by sorted `lit:` keys, sorted `str:` keys, and incoming connections sorted by target input key. A declared literal map that is currently empty is written explicitly as `lit:{}` or `str:{}` so loading preserves the empty map instead of restoring constructor defaults (which would turn a cleared slot on IF or SWITCH back into `0`, [[#A save loses nothing quietly]]). Omitting the map (as in a hand-written seed) allows constructor defaults to apply.
- **Values:** Values serialize as compact JSON with no whitespace outside strings, integers as plain digits, non-integers in shortest round-trip decimal form, newlines in strings escaped as `\n`, and object keys in original insertion order.
- **Name references:** Inside `init`, `hostNodeId` (Format Controller host), every entry in `members` (Group), and every entry in `steps[].nodeIds` (Presentation) is rewritten from saved id to node name. Any id not present in the save is left unchanged.
- **Keys:** `init`, `lit:`, `str:`, and target input keys serialize bare when matching `[A-Za-z_][A-Za-z0-9_]*` and JSON-quoted otherwise (`lit:"rate.annual"=2`, `"λ1"<-Rate.value`), supporting user-keyed socket names such as formula variables containing `.` or `λ` and Knap variables containing `-` ([[#A save loses nothing quietly]]).
- **Output keys:** Output keys serialize bare when they contain no spaces, `"`, or `\`, and JSON-quoted otherwise (supporting user-keyed Note frontmatter keys).
- **Empty graph:** An empty graph emits no node lines and begins directly with `---`.
- **Node ids on read:** Because the text form omits separate ids, `readTextForm` sets each node's `id` equal to its `name`.

Tests:

- `textForm.test.ts`: verifies that every seed round-trips to byte-identical text with unique names, preserved types, name-addressed connections, and topological line order (only true cycle edges pointing backward); unit cases cover drawn cables, empty graphs, default names, colliding names, `Object.prototype` property names, keys containing spaces/dots/quotes/backslashes, multiline string values, rewritten references, and deterministic cycle breaking.
- `textFormFuzz.test.ts`: verifies that seeded mutations of real seeds and pathological inputs either throw a clean `Error` or parse into a re-serializable graph.
- `coreTextForm.test.ts`: compares frozen text-form snapshots for every seed and hand-written edge case as raw text (preserving key order), while `text_form.rs` (solenoid-graph) asserts identical output in Rust.
- `textFormCatalog.test.ts`: verifies user-keyed socket keys (dotted and `λ` formula variables, Knap variables) and confirms that user-keyed input literals remain in their own maps.

### The sidecar

The sidecar is pretty-printed JSON with two-space indentation (serde's `to_string_pretty`) followed by a trailing newline. Keys appear in the following order and are omitted when absent or empty:

| Key | Content |
|---|---|
| `v` | Format version; defaults to `CURRENT_SAVE_VERSION` when absent. |
| `positions` | Object keyed by node name in canvas stacking order (the `SavedGraph` node order from bottom to top, independent of topological line order): `{ x, y, size?, collapsed?, flipped?, sections?, foreign? }`. On read, nodes restore in `positions` key order; if a node is missing from `positions`, it defaults to `(0, 0)` and line order is preserved. |
| `standoffs` | Saved standoffs with both `nodeId` values written as node names. |
| `drawnCables` | Saved drawn cables (no node references). |
| `pins` | `{ nodeId, outputKey }` entries with `nodeId` written as a node name. |
| `comments` | Saved comments with `nodeId` written as a node name. |
| `frameFormats` | Saved Frame column formats with `nodeId` written as a node name. |
| `palette`, `reportPalette`, `meta`, `savedAt` | Saved document metadata; `savedAt` is restored only if it is a number. |
| `packs` | Saved active pack ids. |

- An empty or whitespace-only sidecar parses as `{}`. Invalid JSON or a sidecar equal to `null` throws an error.

Tests: `textForm.test.ts` covers standoffs, pins, name-keyed frame formats, `savedAt` preservation (leaving unstamped graphs unstamped), flipped and folded section state (omitted rather than `false` when untouched), and stacking order with line-order fallback.

## Example

Two numeric Value Input nodes multiplied and displayed, enclosed in a Group, with one comment:

```
budget: ValueInputNode label="Monthly budget" value="50" width=180 height=76
grp: GroupNode label="Budget" members=["budget","months","annual","shown"] color="blue" collapsed=false width=560 height=282
months: ValueInputNode label="Months" value="12" width=180 height=76
annual: ArithmeticNode label="Annual total" op="mul" width=180 height=177 lit:a=0 lit:b=0 a<-budget.value b<-months.value
shown: DisplayNode label="Annual budget" unitSuffix="none" width=180 height=88 in<-annual.result
---
{
  "v": 2,
  "positions": {
    "budget": {
      "x": -150,
      "y": 1180
    },
    "grp": {
      "x": -177,
      "y": 1144
    },
    "months": {
      "x": -150,
      "y": 1290
    },
    "annual": {
      "x": 115,
      "y": 1211
    },
    "shown": {
      "x": 380,
      "y": 1242
    }
  },
  "comments": [
    {
      "id": "c1",
      "nodeId": "shown",
      "author": "You",
      "text": "Check against last year.",
      "resolved": false,
      "time": 1790000000000
    }
  ]
}
```

- `grp` sorts before `months` because both have zero unresolved incoming connections once `budget` is emitted. The corresponding JSON save contains `nodes` in the same order with `id` equal to `name`, `connections` in line order (`budget.value → annual.a`, `months.value → annual.b`, `annual.result → shown.in`), and the remaining sidecar keys at the top level.

## The version gate

- `CURRENT_SAVE_VERSION` is `2`, and only that exact version loads. Before modifying the canvas, `loadGraph` rejects any save with a different `v` and displays a sticky error notice:
  - **Newer version:** "This file was saved by a newer version of Solenoid (format v*N*) and can't be opened here. Update the app to load it."
  - **Older version:** "This file uses an old save format (v*N*) that this build no longer opens."
- Refusing newer files prevents opening a file while dropping unrecognized features that the next autosave would permanently erase ([[B12]] noForwardCompat). No forward or backward migrations exist ([[B7]] preAlphaBreakFreely), so older versions are rejected as well; format changes increment `CURRENT_SAVE_VERSION` and update seeds and tests in lockstep.

Tests: `persistenceCore.test.ts` ("validateSavedGraph") covers the structural gate; `documentStorePersist.test.ts` verifies that a rejected file creates no library entry.

## The load path: `loadGraph(g, { curtain? })`

`loadGraph` returns `true` on success and `false` when it rejects a graph or rolls back on error; in both failure cases, the previous graph remains on screen.

```mermaid
flowchart TD
    g["a SavedGraph"] --> sg{"structurally valid?"}
    sg -->|no| r1["refused: the current<br>work is unchanged"]
    sg -->|yes| vg{"v = 2?"}
    vg -->|no| r2["refused: newer or<br>older format"]
    vg -->|yes| snap["snapshot the live graph;<br>autosave off, rebuild scope open"]
    snap --> rb["rebuildGraph"]
    rb -->|throws| back["rebuild the snapshot:<br>previous work restored"]
    rb -->|ok| fin
    back --> fin["always: close the scope,<br>autosave back on,<br>undo history cleared"]
```

1. **Structural gate:** `validateSavedGraph(g)` runs before anything is torn down so a malformed file cannot fail partway through after destroying the current graph. It requires an object with a numeric `v`, a `nodes` array of objects having string `id` and `type` plus numeric or absent `x` and `y`, a `connections` array (when present) of objects with four string fields, and a `standoffs` array (when present). On failure, `loadGraph` shows the sticky notice "Couldn't open this graph: *reason*. Your current work is unchanged." Unknown node types and invalid cables are not structural failures.
2. **Version gate:** `loadGraph` rejects any `v` other than `CURRENT_SAVE_VERSION` as described above.
3. **Rollback snapshot:** `loadGraph` captures the current live graph with `serializeGraph()` before teardown.
4. **Rebuild mode:** `loadGraph` suspends autosave and calls `beginGraphRebuild()`, which sets `isGraphRebuilding()` to true and suppresses interactive creation behaviors such as group absorb.
5. **Rebuild:** `loadGraph` runs `rebuildGraph` (below). If any unknown types load as Placeholders, `loadGraph` posts a warning listing the count and distinct missing type names. A cable whose socket a card no longer has, or whose types no longer fit, can't be kept; a second warning, which stays until dismissed, counts and names those cables (`Geocode to Weather`), since the next autosave writes the file without them ([[#A save loses nothing quietly]]). There is no migration ([[B7]] preAlphaBreakFreely).
6. **Error recovery:** If `rebuildGraph` throws, `loadGraph` rebuilds the rollback snapshot and notifies "That graph couldn't be loaded, so your previous work was restored." If the rollback itself throws, `loadGraph` suspends autosave an extra time without a matching resume—preventing corrupted state from overwriting the saved copy—and prompts the user to reload.
7. **Cleanup (always):** `loadGraph` finishes the load reveal, calls `endGraphRebuild()`, resumes autosave, and clears undo history so the load itself cannot be undone.

### `rebuildGraph`

`rebuildGraph` assumes the input already passed `validateSavedGraph` and that its caller holds the autosave suspension and rebuild scope, allowing step 6's rollback to invoke it a second time inside the same scope.

```mermaid
flowchart TD
    t["tear down the old graph<br>(curtain over 300 items)"] --> doc["document state first:<br>palettes, meta"]
    doc --> build["construct every node, fresh ids;<br>an unknown type is a Placeholder"]
    build --> add["add and position them"]
    add --> remap["remap saved ids in<br>references to fresh ones"]
    remap --> wire["reconnect: a cable that<br>doesn't resolve is skipped"]
    wire --> side["side tables, then each<br>Composite's inside"]
    side --> dock["dock Format Controllers"]
    dock --> settle["settle wildcard types"]
    settle --> fc["then the FC reconcile:<br>types, annotations, Convert arrows"]
    fc --> rest["drawn cables, group membership"]
    rest --> pass["processGraph(): compute"]
    pass --> cam["fit the camera,<br>re-hide collapsed groups"]
```

1. **Loading curtain:** When `curtain` is allowed (the default) and combined old and new node plus connection counts exceed 300, the "Loading graph" overlay appears before teardown, and both teardown and build yield to a paint every 24 items to update its progress bar ([[graph-load-teardown-performance]]). Undo and redo pass `curtain: false` so restoring history feels like an edit rather than a document open.
2. **Teardown:** `rebuildGraph` removes every connection and then every node (each `noderemoved` event undocks attached Format Controllers automatically), then clears all per-node stores in one pass via `forgetAllNodes()`. It also closes the report overlay, stops any active presentation (preventing docked report chrome from persisting across document switches), and closes any Composite drill-in (unmounting its internal views and stopping their timers).
3. **Document-level state:** `rebuildGraph` applies the document palette, report palette, and `meta` first (setting each to `null` when absent) so node colors resolve under the incoming palette during construction.
4. **Placeholder socket derivation:** For every saved node whose `type` is absent from `ctorRegistry()`, `deriveMissingNodeSockets` collects referenced input and output socket keys from saved connections in first-seen order.
5. **Synchronous node construction:** `rebuildGraph` constructs every node in save order:
   - For a known type, it invokes `new Ctor({ ...init })`, then replaces `literals` and `stringLiterals` with copies of the saved maps only if the instance declares those fields ([[C28]] literalsIffEditable); undeclared maps are discarded.
   - For an unknown type, it instantiates `new PlaceholderNode({ missingType, savedInit, savedLiterals, savedStringLiterals, inputKeys, outputKeys, label })`, using `init.label` when it is a string or falling back to `type`.
   - It records `savedId → freshId`; every node receives a fresh random id so saved ids never persist across loads.
   - It calls `nodeNameStore.claim(freshId, name, type)`, preserving valid unclaimed saved names (and advancing that prefix's counter past them) or assigning a default name.
   - It restores `size`, `collapsed`, `flipped`, `sections`, and `foreign` into their stores.
6. **Batched add and position:** `rebuildGraph` adds and positions constructed nodes in the editor in concurrent batches of 24.
7. **Reference remapping:** `rebuildGraph` runs `remapNodeRefs` on every constructed node to rewrite `hostNodeId`, `members` (dropping unresolved ids), and each Presentation step's `nodeIds` (also filtered) through the id map. A Placeholder's `savedInit` (copied from the saved `init`) is remapped the same way so its references track renames to the next save. Remapping never mutates the source `SavedGraph`, which may belong to the document library or a reusable seed.
8. **Reconnection:** `rebuildGraph` reconnects cables in save order, silently skipping cables whose endpoints fail to resolve or that the editor rejects (incompatible sockets or duplicates). Each successful connection emits `connectioncreated`.
9. **Side tables and Composites:** `rebuildGraph` calls `restoreSideTables` to remap and filter standoffs (dropping entries with missing or identical endpoints), pins, comments (minting a fresh comment id on collision), and frame formats into their stores. Each `CompositeNode` then builds its internal editor from `init.internal` using the same constructor registry and literal-map gate, remaps internal node references (as in step 7) and port `internalNodeId` values, restores its internal side tables, and runs Format Controller docking and wildcard settling (as in step 10, [[composite-nodes]]). `snapshotInternal` maps both back to saved ids so Groups and Format Controllers inside a Composite preserve their links across loads. Unknown internal types load as Placeholders and re-save under their original type.
10. **Format Controllers, Type Settle, and Convert:** Every constructed Format Controller docks to its host (recording the dock relationship). A Format Controller whose saved `hostNodeId` matches no node in its graph loads as a free Format Controller: `dockSelf` clears its host and socket while preserving its cables and settings ([[#A save loses nothing quietly]]). Next, `reconcileFcTypes` runs the Type Settle (`settleWildcardTypes`, driving Conduit lanes and `trueany` adoption to a joint fixpoint in `settle.rs`, [[socket-lattice]], [[type-propagation-on-in-place-socket-retype]]) and only afterward runs `reconcileFcs` (`fc.rs`, updating every Format Controller's type and annotation and every Convert node's arrows). Any logic that caches a settled socket type must run after the Type Settle; running earlier would type a Format Controller on a projected wildcard output (such as INDEX over a Frame) as `frame`, hiding its controls across reloads with no visible error.
11. **Drawn cables:** `rebuildGraph` loads drawn cables directly into their store.
12. **Group membership:** `rebuildGroupMembership(editor)` reconstructs live membership from Group `members` arrays.
13. **Initial computation:** `processGraph()` evaluates every node.
14. **Camera and collapsed groups:** `rebuildGraph` fits the camera to the graph (skipped for empty graphs, where `zoomAt` would yield a `NaN` transform), then calls `syncGroupCollapse` to re-hide members of collapsed Groups.
15. **Docked Format Controller layout:** Two animation frames later, `rebuildGraph` repositions every docked Format Controller relative to its host once card heights settle (accounting for Decimal chips that lay out one frame late).

- The saved-id-to-live-id map from the most recent load remains accessible via `getLastLoadIdMap()`. `seedTune.ts` uses it to inspect seed geometry by saved id, and `aiReveal.ts` uses it to locate newly added AI nodes.

Tests: `fcDockReload.test.ts` verifies step 10's ordering; `fcSeedFormat.test.ts` verifies that seed load order preserves each Format Controller's saved configuration; `compositeInnerSideTables.test.ts` covers Composite internals and side tables.

### Unknown types: the Placeholder

- A `PlaceholderNode` ([[C35]] unknownViaPlaceholder) preserves the original `type` (`missingType`), `init` (`savedInit`), and literal maps verbatim.
- It creates one adoptive input per derived input key and one `trueany` output per derived output key, sized 200px wide by `104 + 24 × rows` high (where rows is the larger of the input and output counts).
- Every output evaluates to `#REF!` with a message explaining that the node is unavailable in this build or pack configuration and naming the fix (enabling its pack or opening the file in a build that includes it).
- Because a Placeholder re-serializes as the original node type, opening and saving a document with a pack disabled keeps those nodes intact so they restore as real nodes once the pack or build supports them. After such a load, the loader displays a warning naming the placeholder count and distinct missing types.

## What a save deliberately omits

- **Live node ids:** Every load mints fresh random ids; only node names are stable.
- **Adopted socket types:** Wildcard socket types are recomputed from wiring in step 10 on every load rather than persisted.
- **Derived and transient runtime state:** All `cached*` and `_*` fields plus the `DELIBERATELY_TRANSIENT` table are omitted.
- **Measured card size for non-size-owning classes:** Although `width` and `height` appear in `init`, only declared size-owning classes (annotation frames, Composite cards, Groups, and overlay hosts) restore them ([[react-flow-surface-contract#Node width and height]]). Other classes ignore saved dimensions and re-measure on render. Because resize observers write measured pixels into `width` and `height` at runtime, user-resizable classes either read those fields in their constructor or store dimensions in `nodeSizeStore` (persisted as `size`, as Display's resize grip does). Maintaining an explicit size-owning class list ensures changes to size ownership are intentional.
- **Embedded image bytes:** On desktop, `bundleLocalImages` runs before `serializeGraph`, writing each unsaved image into an `images/` folder beside the document (reusing matching content, otherwise appending `name (2).ext` through `(9)`, then falling back to a content-hash suffix) and storing a document-relative `assetPath`. The Image card reads `assetPath` on mount, covering loads, pastes, and Placeholder restores without per-path hooks. Paths escaping the document directory are rejected, and missing files are tolerated without error because users may move files. Until bundled, the Image card shows a "not saved" hint. On the web, attached images remain session-only.
- **Ephemeral session UI state:** Selection, camera transform, undo history, open overlays, Composite drill-in state, and sink arm flags are never persisted.
- **Library metadata:** The document's name, `filePath`, and save clocks belong to its library entry (`SolDoc`), not to `SavedGraph`.

## The strict validator

- `graphValidate.ts` is the strict counterpart to the forgiving loader: every defect the loader would silently drop or repair is reported as an issue. It gates AI palette rewrites (candidates must have zero hard issues before applying) and powers the CLI tools (`scripts/validate-graph.ts`, `scripts/run-graph.ts`). The interactive loader does not run it.
- **`validateText(text)`:** `validateText(text)` reports every grammar error in a document instead of stopping at the first: a missing `---` separator, each line rejected by `parseNodeLine`, duplicate node names (salvaging the first occurrence), and invalid sidecar JSON. Clean inputs parse via `readTextForm`; malformed inputs salvage parsable lines at `(0, 0)`. It then runs `validateGraph` and verifies that every sidecar reference (`positions` keys, standoff endpoints, pins, comments, and frame formats) names an existing node so typos cannot silently drop sidecar entries.
- **`validateGraph(g, lineOf?)`:** `validateGraph(g, lineOf?)` anchors each issue to the node's line number when known (`null` for sidecar, whole-graph, or direct JSON checks). Errors mark conditions the loader would repair or the editor would reject; warnings mark graphs that load and execute legally but are almost certainly unintended. Each node validates against its own freshly constructed headless instance rather than a per-class cache because `init` can alter the socket set (via op-selected or row-driven sockets).

| Check | Severity |
|---|---|
| `v` is not `CURRENT_SAVE_VERSION` | error |
| a `name` that is not an identifier | error |
| an unknown type, suggesting the closest registry names: first classes containing every word of the guess in any order (`FrameFilterNode` for `FilterFrameNode`, `ValueInput` for `ValueInputNode`), then nearest spellings | error |
| the constructor throws on this `init` | error |
| an `init` key the constructed instance does not carry (accepting the whitelists, instance fields, literal and input keys, `valueKeys` for row-growing nodes, and `internal` for Composites) | error |
| an `op` outside the class's op vocabulary when that vocabulary has two or more entries (an unknown op constructs silently and miscomputes; a single-entry vocabulary asserts too little) | error |
| an `init` value of the wrong type for its field compared against a default instance with no `init`: a number or boolean where the field holds text (`value=3` on Value Input, which stores text and would interpret the number as `0`), text where it holds a number, or text/number where it holds a boolean; the message includes the working syntax (`value="3"`) | error |
| a `lit:` or `str:` key on a class that does not declare that map, or a value of the wrong JSON type; when the key matches a node setting, the message explains how to write it as an `init` field with the expected type | error |
| a `lit:` or `str:` key that matches no input of the node and is not initialized by the constructor on a node that has inputs (otherwise the loader retains the unused key, so `str:column` instead of Get Column's `name` would compute from blank); the message lists valid inputs | error |
| a `lit:` or `str:` key targeting an input that has no inline field; the message advises wiring a Value Input | error |
| a connection to or from an unknown node, to a missing input (on a card with none, the message says where its inputs come from: a Dashboard's boxes, a Note's tags), or from a missing output (skipped when the instance has no outputs) | error |
| a connection refused by `canConnect`, phrased as the fix (the loader would drop it silently) | error |
| a single-cable input wired more than once | error |
| issues inside a Composite's `internal` subgraph, prefixed with "inside the composite" (skipping the user-name check for internal ids and checking `v` only on the outer graph) | inherited |
| a dependency cycle, listing the participating nodes (which evaluate to `#CIRC!`) | warning |

- **Suggestions and formatting:** Spelling suggestions use Levenshtein distance within `max(2, ceil(len / 4))` and return the two closest matches. `hardIssues` filters out warnings, and `formatIssues` formats entries as `line N [name]: message` (or `graph: message` when no line exists).
- **Zero false positives:** Every valid save must pass without hard issues. Every catalog leaf built by its factory and every shipped seed (both as JSON and after a text-form round trip) validates with zero hard issues (the Errors, Null & Logic seed's `#CIRC!` cycle is a warning).

Tests: `graphValidate.test.ts` covers multi-error grammar checking, every semantic check in the table, Composite internal subgraphs, unknown sidecar references, `formatIssues`, and full catalog and seed sweeps.

## Where documents are stored

The document library is the working store; disk files represent imports and exports of individual documents.

- **Library model (`DocLibrary`):** `DocLibrary` has the shape `{ v, documents, currentId }`, sorted most-recently-changed first. Each `SolDoc` is `{ id, name, graph, updatedAt, filePath?, fileSavedAt?, fileStamp?, folder? }`: `id` is a random UUID, `name` is unique in the library ("Untitled", "Untitled 2", ...), `graph` is a `SavedGraph`, `updatedAt` is the epoch millisecond timestamp of the last capture, `filePath` binds the document to a desktop file, `fileSavedAt` records the last disk write, and `fileStamp` what the file held then ([[workspace-tree#A file changed outside the app]]). Every transform in `documentStoreCore.ts` returns a new `SolDoc` for each changed document because `persist()` relies on object identity ([[per-doc-autosave-persistence#Change detection is object identity]]). Duplicating a document assigns a fresh `id` and `name` and clears `filePath` and `fileSavedAt`.
- **`localStorage` persistence:** Each document uses a rotating slot pair `solenoid.docs.doc.<id>.a` / `.b` (`{ seq, doc }`), alongside one index pair `solenoid.docs.index.a` / `.b` (`{ seq, currentId, docs: [{ id, name, updatedAt, filePath?, folder? }], folders? }`). Writes target the older slot, reads take the newer valid slot, and `seq` is a strictly increasing in-session counter placed as the first JSON key ([[per-doc-autosave-persistence#Two slots per pair]]). Failed writes raise a sticky notice until a persist succeeds. Startup restore reads the index and validates each document's slots through `validateDoc` (which runs `validateSavedGraph`), skipping missing or corrupt entries. Full mechanics are in [[per-doc-autosave-persistence]].
- **Autosave:** Settled edits call `scheduleAutosave()`, debouncing 700 ms before invoking `documentStore.captureCurrent()`, which serializes the main graph and—when it differs from the stored graph—updates the current document's `updatedAt`, moves it to the top, and persists ([[per-doc-autosave-persistence#Change detection is object identity]]). Captures are skipped while autosave is suspended or a rebuild is active. If serialization throws, nothing is written, one sticky notice appears (cleared on the next successful capture), and `documentStore.captureCurrent()` returns `false` ([[#A save loses nothing quietly]]). Pending autosaves flush synchronously on `pagehide` and desktop window close ([[per-doc-autosave-persistence]]). On the dev server, each capture also mirrors to `.dev/current-graph.json`.
- **Switching documents:** Every switching verb in `documentStore` (`newBlank`, `newFromTemplate`, `open`, `saveAs`, `duplicate`, `importAsDocument`) returns early during a rebuild, captures the outgoing document, and stays on it if capture fails ([[per-doc-autosave-persistence#Swapping documents]]). The sanctioned exceptions are `restore`, `remove`, and `reloadCurrent`. If the incoming document fails to load, the library reverts `currentId` to the document still on screen (or creates and opens a blank "Untitled" if none exists) so autosave never overwrites one document with another's graph. Deleting the last remaining document replaces it with a blank document; a fresh profile starts from the default seed.
- **Save clocks (`saveTimeStore`):** Node classes cannot import `documentStore`, so they read `autosavedAt` (the current document's `updatedAt`) and `fileSavedAt` through the `saveTimeStore` leaf module. `documentStore` registers itself as the provider on load and notifies it on every library change; in headless runs without registration, both clocks return `null`.
- **Undo:** Undo history records `serializeGraph()` after each settled mutation ([[canvas-interactions#Undo history]]). Undo and redo restore via `loadGraph(snapshot, { curtain: false })`, restore the camera, and schedule an autosave.

Tests: `documentStoreCore.test.ts` and `documentStorePersist.test.ts` ([[per-doc-autosave-persistence]]).

- **Files on disk:** Disk files contain `SavedGraph` JSON (never the text form), formatted with `JSON.stringify(g, null, 2)` and saved with a `.json` extension:
  - **Save (Ctrl+S, `saveNow`):** `saveNow` runs an immediate capture by flushing drafts, capturing the current document, and showing a "Saved" notice with no dialog. On an unkept example, it prompts "Save to your documents?" and moves the document into the Files tree with its name focused for editing (`requestTreeRename`); alongside the leave prompt's Keep action, this is the only way to keep an example (there is no separate Keep button). On desktop, every kept document is backed by a disk file ([[C132]] workspaceTree): `syncFiles` in `desktopDocs.ts` writes out any document whose library copy is newer than its file and creates a file for new documents in their folder after a short delay, so Save adds only the confirmation notice.
  - **Save As (Ctrl+Shift+S, `saveToDisk({ forceDialog })`):** `saveToDisk` exports to disk by capturing the current document, resolving the destination on desktop (via a save dialog, or the bound `filePath` when Save writes through), bundling images into `images/`, serializing, stamping `savedAt` with the write time, and writing atomically via a `<path>.tmp` sibling renamed over the target (falling back to a direct write when the temp file lies outside the granted filesystem scope). On desktop the dialog opens beside the document's own file, or in the Documents folder, and a file another document holds is refused with a notice; a file placed inside the Documents folder puts the document in the matching tree folder. Choosing a new destination binds `filePath` and renames the document to match the filename; it then captures again so the library stores the new `assetPath` references and sets `fileSavedAt` equal to `savedAt`. Binding and stamping target the document active when the save started: switching documents while the dialog is open or while images bundle aborts the save with a warning so one document never overwrites another's file. On the web, Save As triggers a browser download without image bundling.
  - **Open (`openFromDisk`):** On desktop the dialog opens in the Documents folder. `openFromDisk` parses JSON (showing an error notice on syntax failure), validates with `validateSavedGraph` (showing an error notice on structural failure), and adopts the graph via `importAsDocument(graph, fileName, path)`. Import marks `meta` with `foreign: true` and clears `networkAllowed` so shared files cannot pre-grant network access; it names the document after the file, binds `filePath` on desktop, and seeds both `updatedAt` and `fileSavedAt` from `savedAt` when present (because `saveToDisk` captures immediately before writing, the timestamps align and reflect when the content was actually saved rather than imported). `importAsDocument` runs the structural and version gates (`loadRefusal`) before adding a library entry so rejected files never pollute the library; if a load throws later, it rolls back to the previous document while leaving the new entry in the library.

Tests:

- `fileSession.test.ts`: verifies that switching documents while the Save dialog is open or images are bundling writes and binds nothing, and that an uninterrupted save binds and stamps the document it started on.
- `imageAssets.test.ts`: verifies that image bytes round-trip through the chunked encoder, that malformed data URLs are rejected without throwing, and that filenames are sanitized of path components and characters forbidden on Windows.
