---
aliases: ["Add menu"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[A1]] visualGraphCalculator, [[B16]] oneFormulaSurface -->

# Spec: Add menu

Serves [[A1]] visualGraphCalculator and [[B16]] oneFormulaSurface. This spec defines how the Add menu organizes the node catalog, generates search rows, scores queries, renders the menu panel, filters for quick-wiring, and names placed nodes so every node name has a single source ([[#Where each name comes from]]) while search terms reach wider than visible labels ([[#A row's name and its search words]]).

- **Files:** The catalog is defined in `nodeCatalog.ts`, assembled in `catalogUtils.ts`, extended with operation families in `nodeOps.ts`, searched via `catalogSearch.ts` and `fuzzy.ts`, and rendered by `AddNodeMenu.tsx`.
- **Complete reachability:** Every node in the app can be placed from the Add menu as its own leaf, as an op row under its host card, or as a search row. Any node present in the app but unreachable through the menu is a bug.
- **Curated layout and hidden cards:** The menu's categories, ordering, standalone rows, search-only entries, and row labels are the author's hand design, recorded here and nowhere else, never generated from code. Cards the author holds back, each until its own author pass, carry `hidden: true` in `nodeCatalog.ts` so they stay out of the menu and search while still loading and computing in saved documents. Currently hidden cards are Choice Ladder, Gantt (both its card and its Chart Builder target), Schedule, and Earned Value (`hidden: true` in `nodeCatalog.ts` and `chartOptions.ts`; tracked in `docs/backlog.md` § Gantt, Schedule and the cards hidden until their review).
- **Separated listing metadata:** A function's **listing** covers everything that makes it discoverable: its leaf, op entry, Excel names, search keywords, and Inspector notes. This metadata is declared separately from what the function computes (its call-table row and card, [[node-classes#A new function across the app]]), allowing one function to be exposed in multiple ways.
- **Browse vs. search modes:** With an empty search box, the Add menu shows the catalog as a tree of categories. As soon as text is entered, the panel switches to a single ranked list of matching rows.

## The catalog tree

`NODE_CATALOG` is a tree made of three entry types:

- **Category (`CatalogCategory`):** A labeled folder of child entries, with an optional hover description.
- **Pair (`CatalogPair`):** Two leaves displayed side by side in a single row, used for opposite operations.
- **Leaf (`NodeCatalogEntry`):** A single card type that can be placed on the canvas.

```mermaid
mindmap
  root(("what search lists"))
    ["the tree, NODE_CATALOG"]
      ["a category: a folder"]
      ["a pair: two opposite<br>leaves in one row"]
      ["a leaf: one card type"]
    ["rows generated at search time"]
      ["a hidden-op row: places the<br>host card set to that op"]
      ["an Excel-alias row:<br>NAME → its card"]
```

- **Hand-placed leaves and helpers:** Leaves are placed manually in the tree. Many are constructed with small helpers (`arithLeaf`, `mathLeaf`, `seriesLeaf`, and similar) that copy labels and descriptions from the family's `OP_META` table. Some leaf `type` keys differ from their op names (`nth-large`, `t-test-paired`, `date-value`) because `NODE_EXCEL` keys on those strings.
- **Top-level grouping:** The root level is arranged in four groups separated by thin dividers (marked by a category's `groupStart`): Input and Output; Numbers, Lists, Tables, and Frames; Text, Date & Time, Logic, and Finance; and Docs & Files and Packs. The panel's height cap matches the root level's exact height so the root list never scrolls.
- **Curated subcategories:**
  - General plotters stay at the top of Visuals while specialist charts cluster by what they display.
  - Frames and Tables live in separate folders because most operations apply to only one of them. Frames starts with Build & Read, followed by everyday verbs in workflow order (filter, sort, slice, dedupe, join, stack, group, sum, window), and then folders for column surgery, cleaning, reshaping, analysis, plans, and Cubes. Tables holds single-typed matrices and their matrix math.
  - Date & Time keeps its sources and working-day nodes at the top level and groups the rest into Parse, Parts, Difference, and Shift & Round. Date cards from packs join the folder of the core functions they extend, while Time Zone pack cards form a Time Zones folder.

Functions can be grouped and reached in several ways independently of how their cards and formulas are implemented ([[node-classes#A new function across the app]]):

```mermaid
mindmap
  root(("ways a function is reached"))
    ["a category: a folder of leaves<br>(a pack's placement lands in one)"]
    ["a pair: two opposite leaves in a row"]
    ["a leaf: one card type"]
      ["its own formula name:<br>fx, or the despaced label"]
    ["an op family: one card, an op dropdown"]
      ["each op its own formula name"]
      ["an op with a leaf of its own,<br>or a hidden-op row (Host: Op)"]
    ["an Excel name (NODE_EXCEL)"]
      ["on a card: NAME → Card"]
      ["on one op: NAME → Card: Op"]
    ["a retired name (LEGACY_ALIASES):<br>lands on its replacement's card"]
    ["keywords: other spellings,<br>searched, never shown"]
```

### Leaf fields

| Field | Meaning |
|---|---|
| `type` | The internal catalog key, which is never shown in the UI ([[#Where each name comes from]]). |
| `label` | The name shown in the menu and used as the default card title ([[#Naming a placed node]]). |
| `description` | Help text shown on hover in the menu, on the card header, and in the Inspector. |
| `create` | Factory function that instantiates a fresh node. |
| `accent` | The node kind (`"frame"`, `"input"`, etc.) whose color tints the row as a filled rounded rectangle, marking user-input nodes. The menu resolves the color at render time (`leafAccent`, using the active palette's kind color adjusted for light mode like a card) and redraws on palette or theme changes so no startup color is frozen; `catalogRegistry.test.ts` requires a valid kind. |
| `accents` | Socket types (`"number"`, `"strlist"`, etc.) whose colors tint the row. A single type tints the row like a kind accent in that socket's color. Multiple types—representing a type-toggle node's choices in toggle order—keep the row fill and text neutral and append a flag of narrow tiles slanted 60° from horizontal with gaps between them, brightening to full color on hover (`TypeBands`). An op row uses its op's `OpEntryDecl.accents` instead of the host's (for example, Value Input's "Text Entry" row uses the text accent). `accent` remains unchanged for code that reads a node kind. |
| `parity` | `true` (default) when the node fully matches its Excel equivalents, or `false` when it has known limitations. |
| `hidden` | Keeps the type registered so saved graphs still load, while omitting it from the Add menu and the Function Reference so new instances cannot be placed. |
| `packs` | The IDs of packs contributing the node, populated by the catalog builder; an empty list denotes a built-in node. |
| `hiddenOps` | The family's ops that lack standalone leaves, derived automatically from `NODE_OPS` and never set manually so the `{ }` mark stays accurate. |
| `hideOpsMark` | Hides the `{ }` indicator while keeping the ops in `hiddenOps` and in search results. |
| `excel` | The node's Excel equivalents (`ExcelEquiv`: `excel`, `syntax`, and optional per-function `parity` and `note` overrides). The Function Reference is generated from these entries; an empty list indicates a Solenoid-native node. |
| `added`, `updated` | The release (`Release`, `major.minor`) that introduced the card and the latest release that significantly reworked it. Cards without `added` shipped in 1.5 or earlier (`addedIn`); `catalogReleases.test.ts` verifies that no card has an `updated` version earlier than its `added` version. Neither field is rendered yet. |
| `keywords` | Space-separated alternate search terms matched during search and never displayed ([[#A row's name and its search words]]). |
| tags | Stored outside the leaf in `CARD_TAGS` (`catalogTags.ts`), which maps a card type to the common terms people use for it (such as `"mean"` for AVERAGE) and ranks them first once typed in full ([[#The levels]]). Each tag belongs to one card, never duplicates a card's label, and never duplicates a formula or Excel name (which already has a dedicated row); `catalogTags.test.ts` enforces all three rules and verifies that each tag ranks its target card first. |
| `fx` | Formula names that map to the leaf when removing spaces from `label` cannot produce the formula name—for example, because of punctuation or because one node splits into multiple functions. |

## Building the catalog

`buildCatalog(activeOnly)` assembles the runtime catalog tree in six steps:

1. Deep-clone `NODE_CATALOG`, including its leaves, so splicing children and writing `packs` does not mutate the static definition.
2. Tag each leaf listed in `NODE_PACK_TAGS` with its owning packs.
3. Append each leaf's `NODE_EXCEL` equivalents to any inline `excel` entries it already defines, preserving pack-defined Excel lists.
4. Insert each pack placement (`packPlacements`) at its target category path, creating intermediate categories as needed. Placements without a path default to Docs & Files, so packs never create new top-level categories. If a type already exists in the tree, the pack is added as another owner; a pack attempting to duplicate a core node is ignored with a console warning.
5. Apply op declarations via `applyNodeOps`.
6. When `activeOnly` is true, drop every leaf that is `hidden` or whose packs are all inactive, then remove empty categories. Any pair that loses one half collapses into a single leaf so the two-column grid stays balanced. When `activeOnly` is false, only empty categories are pruned.

```mermaid
flowchart LR
    t["NODE_CATALOG,<br>deep-cloned"] --> p["tag pack leaves"]
    p --> x["add each leaf's<br>Excel names"]
    x --> pl["insert pack placements<br>(Docs & Files by default)"]
    pl --> ops["apply the op<br>declarations"]
    ops --> act{"activeOnly?"}
    act -->|yes| drop["drop hidden and inactive-pack<br>leaves, then empty categories"]
    act -->|no| prune["prune empty<br>categories only"]
```

- **Packs and Docs & Files categories:** The Packs category is declared empty at the end of the core categories; `buildCatalog` populates it from active packs and prunes it when no active pack targets it. Docs & Files serves as the placement fallback and is therefore never empty. Disabling a pack removes its cards from the menu while keeping them registered so saved graphs still load ([[C79]] packActivationIsPresentation).
- **Full registry lookup (`FLAT_CATALOG`):** `FLAT_CATALOG` maps every catalog type to its leaf using `buildCatalog(false)`, including inactive packs and hidden entries so saved graphs always resolve every type. Composite Input and Composite Output markers exist as hidden leaves specifically so `hydrate()` can reconstruct them inside composites without exposing them on the main canvas. `classifyType` labels a type `matcher` when `CATALOG_TO_EXCEL` lists Excel names for it, `core` otherwise, or by its pack for pack nodes.
- **Programmatic placement:** `addNodeFrom(create, companions)` adds a card from outside the menu, hydrates any composite carrying a pending internal snapshot (such as Query), adds the node centered in the viewport (default size 180 by 160), recomputes the graph, and selects the new node.
- **Tests:**
  - `catalogSearch.test.ts` verifies that a pack's leaf appears in the tree only while that pack is active.
  - `catalogRegistry.test.ts` verifies that every `NODE_EXCEL` key resolves to a catalog entry and every registered node class can be constructed from some catalog entry, including hidden ones.

## Op families

An **op family** is a single card class whose string `op` field selects among multiple operations, each having its own Add-menu name and formula function. A card whose dropdown picks a parameter instead (such as a sort order or aggregator) is not an op family; that parameter uses its own field name (`side`, `order`, `agg`, `view`) ([[C26]] opArgDistinct, `DESIGN.md` § Op pickers). The `op` field name defines the classification completely: every node with a string `op` field must be declared in `NODE_OPS`, and every `NODE_OPS` family has one. Folding operations onto one card streamlines navigation without reducing discoverability because every op remains constructible and searchable.

`NODE_OPS` holds one `NodeOpsDecl` per family:

| Field | Meaning |
|---|---|
| `type` | The catalog type of the host leaf, which displays the `{ }` indicator when ops are folded inside it. |
| `ctor` | The node class, matched via `instanceof` rather than constructor name strings so minified builds stay safe. |
| `ops`, `create` | The op list and a factory function for constructing a specific op. Both must be provided together or omitted together because an op row without a builder cannot be placed. Families whose ops all have standalone leaves omit both and contribute only `ctor`. |
| `leafOps` | The ops that already have hand-written standalone leaves; `nodeOps.test.ts` checks this list against the catalog. |
| `expose` | Either `collapsed` (default) or `leaves`. |
| `mark` | Setting `false` suppresses the `{ }` indicator on the host leaf. |

- **Op entries (`OpEntryDecl`):** Each op declares an `op`, a `label`, and optional `fx` and `keywords`. `fromMeta` builds these entries from the family's `OP_META` table—the same table the card's dropdown renders, typed `satisfies Record<XOp, …>` so the compiler guarantees the menu and card stay in sync—using the op's display name rather than any operator glyph. `fx` declares the formula name ([[C51]] formulaNaming) only when removing spaces from the label would not produce it, such as with prose labels or bare labels whose family noun lives in the card title.
- **The Distribution family:** Its ops are the probability distributions, while the curve or inverse choice is the `form` argument rather than an op.
  - Each op's `fx` is its primary dotted Excel spelling and its `keywords` hold all of its Excel spellings, so queries like "norm.inv" or "weibull" find the right row. PHI and GAUSS remain bare as standard-normal forms. The dotted spelling prevents formula-name collisions with Math leaves (for example, the Gamma distribution op vs. GAMMA(x)).
  - Individual distribution forms (right tail, inverse, etc.) appear only as search rows rather than standalone leaves, even when Excel ships them as separate functions (such as CHISQ.DIST.RT), because giving every form a leaf would triple the Distributions section. The catalog tree therefore keeps one Distribution leaf while search exposes a row per distribution with its Excel names.
- **Hidden ops and primary op:** A family's **hidden ops** (`hiddenOps`) are all ops lacking standalone leaves: every op outside `leafOps`, or—when `leafOps` is omitted—every op other than the **primary op** created by the host leaf itself. `primaryOpOf` determines the primary op by instantiating the host once, reading its `op`, and caching the result per type so declarations cannot drift from code; a host that fails to construct has no primary op. The Rank & Percentile class is declared three times—on the PERCENTILE, PERCENTRANK, and QUARTILE leaves—each listing its `.INC` and `.EXC` pair while sharing one `leafOps` list, so each `.EXC` search row attaches to its matching host ("PERCENTILE: PERCENTILE.EXC").
- **Applying op declarations (`applyNodeOps`):** For every declaration that has hidden ops and a builder, `collapsed` mode records `hiddenOps` on the host leaf and displays the `{ }` mark unless `mark` is `false` (families with no hidden ops never show `{ }`). `leaves` mode splices a generated leaf for each hidden op immediately after the host leaf, searching inside pairs as well as categories.
- **Tests:** `nodeOps.test.ts` verifies that every declared host is a valid leaf, every op constructs with that op set, no two declarations share a host, `leafOps` matches actual standalone leaves, `ops` matches `OP_META` exactly, every op is searchable by its card label, every node with an `op` field is declared and vice versa, `{ }` appears only when ops are hidden, `leaves` exposure generates one preset leaf per hidden op, and the Distribution family maintains one leaf, unique non-clashing Excel `fx` names, a search row per distribution, and top-ranked natural queries.

## The search rows

`flattenLeaves` converts the catalog tree into the flat list scored by search, attaching each leaf's outermost-first category path. Beyond the tree's own leaves, it generates two synthetic row types at search time:

- **Hidden-op rows:** Each hidden op gets a row built by `opEntry` with type `` `${host}__op-${op}` ``. Selecting the row places the host card preset to that op, ensuring that folding a family never hides its operations.
- **Excel-alias rows ([[#Where each name comes from]]):** Alias rows are generated through `excelEntry` with type `` `${host}__excel-${name}` `` from two sources:
  - First, any op in the leaf's family whose formula name (`fx`) differs from its label gets a row that places the card set to that op, labeled `` `${name} → ${hostLabel}: ${opLabel}` `` (for example, "NORM.DIST → Distributions: Normal" or "SORTINO → Returns: Sortino ratio"). These are emitted first so they take precedence over card-level rows for the same name.
  - Second, each Excel name in `CATALOG_TO_EXCEL` mapped to the leaf gets a row labeled `` `${name} → ${hostLabel}` `` (for example, "ROWS → Table Size" or "COUNTA → COUNT").
  - Putting the Excel name first with an arrow distinguishes alias rows from op rows ("Host: Op"), avoiding confusion with the older "Table Size: ROWS" format.
  - Duplicate names are suppressed: no alias row is generated for a name already used by the leaf's own label, a hidden op's label, any other card's or op's label, or an earlier alias row (preventing "Group Lists: GROUPBY" from appearing beside the GROUPBY card). Each Excel name appears at most once per leaf in `NODE_EXCEL`. Name comparisons ignore case and trailing parentheticals, so "T.TEST (paired)" already covers T.TEST and "DATE (Build)" covers DATE. Because a family's primary op has no hidden-op row, an Excel name matching the primary op (such as Type Check's ISNUMBER) still receives its alias row.
- **Shared host-view rules:** Both synthetic row types are views of their host leaf ([[#The search rows]]): they spread the host and override only the fields that differ. Neither is inserted into the catalog tree, so tree walkers do not count them as extra nodes. Neither inherits the host's `keywords`, `hiddenOps`, or `{ }` mark, since a single-op row has nothing folded inside it. A hidden-op row does retain the op's own `keywords`.
- **MUST:** Hidden-op rows must be built from the host leaf plus the op's declaration (`opEntry` spreading `...host`), never as separate hand-written catalog entries, and any fields omitted from inheritance must be listed at that call site. Inheriting from the leaf keeps label stems, packs, accents, and descriptions automatically synchronized with the card ([[engineering#One declaration per fact]]), while keeping exceptions in one place. That exception list omits the host's `keywords` without blocking the op's own `keywords`, avoiding the bug where blocking all keywords forced Excel spellings into visible labels.
- **Tests:**
  - `nodeOps.test.ts` verifies that hidden ops are found by name and construct properly, op rows distinguish siblings ("symmetric" finds Symmetric difference rather than Union), op rows stay out of the tree, and generated rows omit `{ }` mark fields.
  - `catalogSearch.test.ts` verifies that no alias row duplicates another card or op name, and that GROUPBY and SCAN surface their own cards rather than Group Lists or Running.
  - `nameSurfaces.test.ts` verifies that searching any `NODE_EXCEL` name finds a row carrying that name.

## Scoring a row

`scoreLeaf(query, row)` returns the match's **level** ([[#The levels]]) and a score within it, or null when a row does not match. `searchLeaves` drops null entries, sorts by level and then score (equal scores keep the menu's order), and deduplicates by placement target: an alias row sets `places` to its host (or `host__op-op` for a non-primary op), every other row targets its own type, and any lower-ranked row that places the same target is dropped. As a result, "SORT" shows "SORT → List Sort" without a duplicate "List Sort" row beside it, and "NORM.S.DIST" shows its arrow row without the redundant "Distributions: Standard Normal" op row.

Two search corpora are constructed per row, both intentionally broader than the rendered label:

- **Haystack:** The haystack combines the label, Excel names, category path, `type` with `-` and `_` replaced by spaces, `keywords`, card tags, and the card's **family name** (`nodeTypeName`, matching the hover hint such as "Table Reshape" or "Bessel"), read once per host class. The `description` is excluded because prose lets almost any short query match stray letters in sequence.
- **Word list:** The word list combines words from the family name, label, label with any leading op glyph removed ("+ Add" becomes "Add"), type words, `keywords`, card tags, category path, Excel names, and the row's **retired names**—every `LEGACY_ALIASES` name whose replacement matches one of the row's Excel names, stripped label, or op name (such as MATCH on XMATCH, FLOOR.PRECISE on FLOOR, and DSUM on SUM). Because the formula bar rejects retired names with "Use X", the menu routes them to X's card. Words split on any character that is not a letter, digit, or dot, so hyphenated queries ("k-means") match word by word.
- **Dash normalization:** En and em dashes in both the search corpora and the query are normalized to plain hyphens, allowing "savitzky-golay" to match a keyword containing an en dash.

### The levels

A row's level is how it matched, and any match in one level beats every match in the next, so weak matches never add up past a good one (author 2026-12-30: first picks, then priority tags, then matching on names, then the metadata's keywords). Scores only order rows inside a level.

| Level | What matched | Order inside it |
|---|---|---|
| `wholeLabel` | A card's whole label, typed out ("char" is CHAR) | |
| `firstPick` | Any start of a first pick's name ([[#First picks]]) | The list's |
| `exact` | A whole tag, op name, alias, Excel, retired or family name ("mean" is AVERAGE) | Score: tags first |
| `starts` | The label starts with the query, or holds each query word whole ("sort" in Frame Sort) | Cards that start with it, cards that hold it, then op and alias rows the same way |
| `inName` | Every query word starts a word of the label, or of one of the card's tags | Cards by label, then by tag, then op and alias rows |
| `hidden` | Every query word starts a word nobody sees: a keyword, a category, a type key, an Excel name | Score |
| `loose` | A typo, or the letters in the middle of a word ("join" in SETDISJOINT) | Score, those in the label first |
| `scattered` | The letters in order, anywhere in the haystack | Score |

- **MUST: a tag jumps to `exact` only when it is typed in full.** Half typed it ranks behind card names, or "exp" lists POWER, through "exponent", above Expression.
- **MUST: letters inside a word and typos rank below keywords.** Above them, "tot" found VALUETOTEXT before SUM and "hist" read as a typo of List.
- **`scattered` rows list only when nothing matched better**, so "currency" lists Currency and not 54 cards that happen to hold its letters.
- **One letter** gets no credit for being a whole word, since the F in "F-distribution" is not what "f" means.
- **A query with no letters or digits** lists only rows that have it in a field: "+" is Add, by its tag.

### Scores inside a level

The query is split on the same word separators, and every query word must match the row independently or the row is excluded. Each query word matches in two ways:

1. **Subsequence match (`fuzzyScore`):** The word's letters appear in order inside the haystack, ignoring whitespace. Each matched letter scores 1, or 3 when it directly follows the previous match.
2. **Word hit (`tokenWordScore`):** Matches against the word list score 150 for an exact word, 100 for a word prefix, or 90 for a word within one Damerau-Levenshtein edit (one substitution, insertion, deletion, or adjacent transposition via `withinOneEdit`). One-edit typo matching applies only to query words of at least 4 characters so short words like "sun" do not match "sum".

If a query word earns a word hit of 90 or more, that score is used alone; otherwise, its subsequence score and any word score are added together. Per-word scores are then summed, making word order irrelevant ("input frame" finds Frame Input) and keeping single-letter typos ("frane input") ranked above incidental subsequence matches in longer haystacks.

Next, the row receives the highest **whole-query bonus** (`fieldScore`) across its fields: 1000 plus the subsequence score for an exact match, 400 for a prefix, 150 for a match at the start of a space-separated word, and the bare subsequence score otherwise. A multi-word query that starts a field ("date input" inside a longer label) adds 400 to any score below 400, matching a single-word prefix. Scored fields include:

- The label, the label plus category path, the type words, `keywords`, and the label with its leading op glyph stripped (preventing "Add Column" from outranking the Add card for "add").
- For a generated `Host: Name` row, the suffix after the colon, so exact op matches rank on par with exact leaf labels; for an alias row, the Excel name before the arrow with a +5 bonus so visible Excel-alias rows win ties over op rows that only mention the name in keywords.
- The family name with a −5 adjustment, so "table reshape" finds reshape ops and "bessel" finds Bessel functions without beating exact labels.
- Each Excel name with a −10 adjustment so exact labels win ties.
- Each retired name with a −20 adjustment so rows wearing the name directly ("Sparkline: Column" for COLUMN) stay first.
- Each **tag** (both as written and without spaces) with a +30 bonus so the canonical card for a concept outranks ops that share the word ("mean" ranks AVERAGE ahead of Fill: Mean). Tags also participate in one-edit matching. Because generated op and alias rows have distinct types, they never inherit their host's tags.

Finally, a **whole-query typo floor:** If the whole query has at least 4 characters and is within one edit of the label, stripped label, or an Excel name, the bonus is floored at 200, ensuring a name typo ("sunm" for SUM) outranks cards that contain the corrected word only inside a type key or keyword (such as IMSUM's `cx-binary-sum`).

```mermaid
flowchart TD
    q["the query, split into words"] --> w{"every word lands<br>on the row?"}
    w -->|no| out["the row is out"]
    w -->|yes| ws["each word: a word hit of 90+<br>counts alone; else its subsequence<br>score plus any word score"]
    ws --> sum["the words' scores add up"]
    sum --> bonus["+ the best whole-query bonus<br>over the row's fields<br>(exact 1000+, prefix 400, word start 150)"]
    bonus --> typo["a near-typo of the label or an<br>Excel name: at least 200"]
    typo --> level["the level: how it matched"]
    level --> dedupe["sorted by level, then score;<br>one row per thing it places"]
```

- **Tests:**
  - `catalogSearch.test.ts` checks against the live catalog that category names ("arithmetic") surface leaves, label plus category ("table input") ranks first, exact labels win, leading op glyphs do not demote exact matches ("add" finds + Add first), Excel names match, single-letter typos ("frane input"), reversed words ("input frame"), typo'd Excel names ("xlokup"), hyphenated queries against en-dash keywords, and "sunm" for SUM all rank as expected.
  - `fuzzy.test.ts` verifies that `withinOneEdit` accepts every single-edit operation and rejects two edits, and that `tokenWordScore` orders exact over prefix over typo with no typo tolerance below 4 letters.

### First picks

`FIRST_PICKS` (`catalogTags.ts`) lists the few cards people place most: Value, Frame, Table, List and Cube Input, then Display, Chart, Note, IF, XLOOKUP and GROUPBY, then basic arithmetic: SUM, Add, Subtract, Multiply and Divide. Each wins every start of its own name, from the first letter on, over any other row but a card whose whole label is typed ("char" is CHAR, "not" is NOT); where two share a start, the earlier in the list leads. It is a list of its own, apart from tags: a tag is another word for a card, a first pick is the card's own name winning (author 2026-12-30).

- **The search serves the person typing before it serves accuracy:** "our tags reflect user flow above 'accuracy'" (author 2026-12-30). An exact name is only a good guess at what someone wants, and tags and first picks are how that guess is overruled.
- **MUST: Value Input wins "v" and every longer start of its name**, over the VALUE function, VAR.S and anything else. A, V, Enter has to place it: "that kind of speed is going to matter infinitely more to users" (author 2026-12-30).
- **What loses stays close:** "value" lists the VALUE row second, and that row only leads to Cast in any case. "list" keeps Record: List second and "cube" keeps Solid: Cube.
- **Adding one** takes every start of its name from whatever held it (Expression would take "exp" from EXP), so the list stays short. `catalogTags.test.ts` checks every start of every first pick.

## Two search fields, two weights

- **Keywords vs. Excel names:** `keywords` is never rendered and ranks below every name in sight ([[#The levels]]), making it the home for alternate spellings. Excel names from `CATALOG_TO_EXCEL` score 10 points below the label.
- **Per-op keyword isolation:** A hidden-op row does not inherit its host's `keywords`, because host keywords describe the whole family and would cause sibling ops to match identically. Instead, each op row carries only the op's own `keywords`. Words describing card arguments belong on the host leaf's `keywords`, never on op rows.
- **Family-name coverage:** Every catalog leaf belonging to an op family includes the family's name in its label or `keywords`, so searching the card's name ("series") surfaces every op leaf. Families whose default title is already one of their op labels need no separate family keyword, and hidden-op rows are automatically found through their host's label prefix.
- **Tests:** `catalogSearch.test.ts` verifies that every op family's leaves carry the family name, and that TAKE and DROP (sharing one card class) each surface their own leaf and match family keywords ("list take", "table take").

## The menu panel

- **Positioning and focus:** The panel opens at a screen coordinate clamped inside the viewport with an 8px margin. Once visible, it only shifts upward or leftward—never back down or right—so changing search results do not make the menu jump. On desktop, opening the panel focuses the search field; on coarse touch pointers (`IS_COARSE`), focus is skipped so the on-screen keyboard does not obscure the category list.
- **Phone sheet layout:** On portrait phones (`isMobile()`), the menu opens as a centered sheet at a fixed narrow base width (232 px) rather than at the tap location. `useSheetFit` scales the sheet uniformly from at least 1× up to the largest scale where a full level (the 448 px height cap plus heading) fits within 92% of the height between bars and 86% of the width. Sizing to the full cap keeps drilling from moving or resizing the sheet, and its high starting position leaves the search input clear of the on-screen keyboard. The sheet shows one level at a time: tapping a category replaces the list with its children under a back row displaying the category name. Because touch screens have no hover state, nothing highlights until pressed and sticky `:hover` styles paint nothing, while search results keep the first row active so the keyboard's Go key picks it. The bottom bar's + button toggles the menu (`addMenuRequest.toggle`), and the outside-press listener ignores presses on +. Landscape phones use the tablet model with flyout submenus.
- **Tree interaction and pinning:** Pairs flatten into two half-rows for keyboard navigation while CSS Grid arranges them into two columns. Category submenus open to the right unless they would overflow the viewport, in which case they flip to the left (clamped with the same 8px margin); the root predicts its submenu side from its own screen position. Hovering a category opens its submenu, and clicking a category **pins** it so hover movement stays scoped to that subtree instead of collapsing it when the pointer wanders. Typing or pressing any tree arrow key clears the pin.
- **Keyboard navigation in the tree:** Up and Down move row by row while preserving column position within pairs. Left and Right move between a pair's two halves first; otherwise, the arrow pointing toward the submenu side enters a category and the opposite arrow backs out, automatically swapping directions when submenus open on the left. Enter enters a category or places a leaf.
- **Keyboard navigation in search:** Up and Down move through matches and scroll the active row into view, Enter places the active row, and Escape clears the query. Pressing Escape with an empty query—or pressing outside the panel and its submenus—closes the menu. The outside-press listener runs in the capture phase because React Flow handlers stop canvas mousedown events before they bubble.
- **Row marks:**
  - A leaf with hidden ops and without `hideOpsMark` displays a `{ }` mark (`▶` denotes a category, and parentheses would look like formula syntax). The mark is rendered separately from the label so search and card headers keep the clean name. It is hidden from screen readers, uses the tooltip `"Node contains multiple operations"`, and appears between the label and the pack dot in the label's ink and weight; hovering the mark lifts and outlines it to cue the tooltip.
  - A pack node displays a small dim dot at the trailing edge whose tooltip names its contributing packs.
  - A user-input node's accent highlight renders as an inset rounded-rectangle pseudo-element behind the label text in the same accent-tinted ink as the card header, suppressing the row-wide hover fill.
- **Panel styling:** The panel uses the shared overlay chrome (overlay background, thicker overlay border, modest overlay shadow). Its height cap matches the default root tree height (about 12 items plus the search bar), bounded by `min(…)` on short viewports so search results match the tree's footprint and the root tree fits without scrolling. The outer panel clips via border radius and `overflow: hidden` while `__scroll` scrolls inside. Submenu panels are positioned with inline `position: fixed` by script so they can clamp and flip against the viewport.
- **External opener (`addMenuRequest`):** Code outside the Canvas can open the Add menu at screen coordinates through `addMenuRequest`. Registrations nest so a composite drill-in overrides the main canvas opener and restores it upon unmount.

## Quick-wire filtering

- **Behavior:** Quick-wire is controlled by the `quickWire` setting (off by default). When enabled on an unlocked canvas, dropping a dragged cable onto empty canvas opens the Add menu at the drop point and automatically wires the chosen card to the cable's origin using the first compatible socket on the opposite side (`firstCompatibleSocketKey`): an input when dragging from an output, or an output when dragging from an input.
- **Compatibility caching and dimming:** `FlowSurface` computes `compatibleTypes` via `quickWireCompatibleTypes(buildCatalog(true), origin, side)`, collecting every row type (including generated rows) whose freshly constructed card exposes an opposite-side socket accepted by `canConnect` (`filterByCompatibleSocket`). Each type's initial socket signature is read from a single throwaway `create()` call and cached for the app's lifetime because initial sockets are invariant. The menu still displays the full catalog but dims incompatible rows (`--incompatible`, 30% opacity) and suppresses their hover fill. Every click or keyboard selection passes through one `select` gate that rejects dimmed rows.
- **Output-edge alignment:** When a card is created from a cable dragged out of an input socket, the new card shifts left by its rendered width after mount so its output edge meets the drop point.
- **Tests:** `catalogSearch.test.ts` verifies that each leaf is instantiated only once across repeated drops, dragging a Frame output narrows the catalog, and dragging a number cable enables Arithmetic while dimming UPPER.

## Why one long label widens the whole menu

- `.solenoid-add-menu__scroll` uses a two-column CSS Grid (`grid-template-columns: auto auto`) so pair halves share column tracks. Every non-pair row (`--half` excluded) spans both columns (`grid-column: 1 / -1`), distributing its natural width across both auto tracks.
- Because rows use `white-space: nowrap` and the panel sets no `max-width`, the widest rendered row dictates the width of the entire panel. The tree view masks outliers because it shows one category at a time, whereas search renders every matching row at once so a single wide row in the catalog widens the panel on the first keystroke.
- Previously, listing full dotted Excel spellings inside Distribution labels made one row nearly seven times the normal width and tripled the menu's width during search. Keeping alternate Excel spellings in `keywords` rather than labels avoids this blowout ([[#A row's name and its search words]]).
- **Tests:** `nodeOps.test.ts` verifies that no label contains a parenthesized Excel function spelling, whether dotted or slash-separated.

## Search samples

- `scripts/search-samples.ts` defines a regression suite with one sample query for each searchable row category: card labels and lowercase prefixes, function-named cards, family names, op labels, op formula names, card Excel names, Frame-verb Excel names, retired Excel names, keywords, pack-card keywords, single-edit typos, reordered words, and argument words. Each sample specifies its expected row and maximum allowed rank depth.
- Samples requiring packs run with all packs enabled. Running `npm run search-samples` (or `-- --misses` for failures only) prints a Markdown summary table.
- An op's `keywords` are declared on its family's `OP_META` entry beside its label (`fromMeta` propagates them), ensuring queries like "kanban" find "Record: Board".
- **Tests:** `searchSamples.test.ts` runs the sample suite against the live catalog and asserts every sample finds its target row within its rank budget.

## Catalog checks

- `validateCatalog()` runs in development and emits warnings without throwing, so a stale catalog entry cannot crash the app.
- It flags any `NODE_EXCEL` type missing a catalog entry and checks menu ergonomics across the catalog with all packs enabled, warning if any category exceeds 12 rows (counting a pair as one row) or nests deeper than 3 submenu levels. These shape thresholds are advisory because runtime packs can expand categories beyond them.

## Naming a placed node

A placed node is titled with the name chosen in the Add menu, and a node with an operation picker updates its title live to match its current operation. Any custom title typed by the user always overrides the default.

- **Lookup index:** A placed node stores only its class and its `op`. Catalog lookups index every leaf once on first use by constructing it under `` `${ctor.name}::${op}` `` and under `` `${ctor.name}::` `` as a fallback for unenumerated op values, skipping any leaf that fails to construct without breaking the index.
- **Name accessors:**
  - `describeNode` returns the catalog description.
  - `nodeName` returns the catalog label, skipping generated `__op-` rows. Clearing a card's custom title falls back to `nodeName` so the header never collapses to zero height.
  - `catalogTypeOf` returns the catalog type key used by `NODE_EXCEL` and pack metadata.
  - `nodeDisplayName` provides the canonical display title used across the entire UI. `catalogUtils` binds it into `nodeNamer` at module load so lower-level modules can call `displayNameOf` without circular imports.
- **Resolution order:** `nodeDisplayName` returns the user's custom label if non-empty, then `nodeName` (op-aware and skipping "Host: Op" search rows), and finally the class name. Every leaf therefore creates a card matching its menu row, and op-family cards display their current op (a placed ABS card displays ABS, never "Math"). Two node types derive specialized titles: a Conduit defaults to its sequence number ("Conduit N") so Conduits remain distinguishable in the Navigator, and composite boundary cards display Input and Output. No op-family class hardcodes a family title (`this.label = init?.label ?? ""`), and no component manually syncs labels on op change. Every surface—card header, Navigator, Inspector, cable inspector, history digest, and popup titles—reads `nodeDisplayName`.
- **Label hygiene:** Leaf names are clean titles with no leading glyph prefixes ("+ Add") and no inline hints ("ROUND to N digits"). Any "X / Y" entry that constructs only X must be split into two leaves (`leafOps`).
- **Excel collision denylist:** Node names must not mimic core Excel functions that perform a different job ([[B16]] oneFormulaSurface). For example, the column-selection nodes are named "Keep Columns" and "Drop Columns" rather than "Columns", which conflicts with COLUMNS(). Matching a function's actual node counterpart (Sort and SORT) is permitted. A denylist check ensures no Frames or Tables leaf despaces to ROWS, COLUMNS, ROW, or COLUMN.
- **Hover type-hint exception:** The card hover type-hint (`.solenoid-node__type-hint`) intentionally displays the op-agnostic family name from `nodeTypeName`, derived by stripping the trailing `Node` suffix from the class name and inserting spaces ("Series", "Math FX"). This is the one surface that shows the family name instead of `nodeDisplayName`, because neither the card title nor the op picker names the family. If a family name looks awkward, the class itself is renamed (`MathFnNode` to `MathFXNode`) rather than adding an override map.
- **Tests:**
  - `cardTitle.test.ts` verifies that every catalog leaf produces a card whose title matches its row.
  - `nodeNames.test.ts` verifies that `nodeTypeName` strips `Node`, splits camelCase, and preserves all-caps abbreviations.
  - `frameSurfaceNames.test.ts` verifies that no Frames or Tables leaf despaces to a count function.

### Where each name comes from

Every visible name for a node has one canonical source and appears consistently across all surfaces ([[B16]] oneFormulaSurface): the Add menu, card title, Navigator, Inspector, Problems, and every other panel all read from that source rather than maintaining local copies. Internal code names are never displayed. Keeping one source per name prevents cross-surface drift—such as a node displaying "Table Size" in the menu and "Table Info" on hover, or searching ROWS and getting a row that never mentions ROWS. This rule would reopen only if a surface genuinely needed an exclusive display name not shown anywhere else.

| Name | Home | Shown on |
|---|---|---|
| **Name** | The catalog leaf label (`nodeCatalog.ts`), or the current op's label for an op family ([[#Naming a placed node]]) | Card title, Navigator, Inspector title, Problems, Pins, Comments, status bar, Isolate, cable inspector, history, and popup titles via `nodeDisplayName` (user-typed label takes precedence) |
| **Family name** | `nodeTypeName`, derived from the class name | Only the card's hover type-hint, per the exception in [[#Naming a placed node]] |
| **Excel names** | `NODE_EXCEL[type]` | Inspector Excel rows; the description's closing `"Excel: X."`; and Add-menu search alias rows (`"ROWS → Table Size"`, or `"NORM.DIST → Distributions: Normal"` for an op formula name, built by `excelEntry`) whenever the Excel name is not already the row's label or an op name |
| **Op names** | The family's `OP_META` label, read by `nodeOps` | The op dropdown, hidden-op search rows (`"Host: Op"`), and the card title when the op has its own leaf |
| **Formula name** | `fx ?? despace(label)` in `nodeOps` | The formula surface, with casing per [[B16]] oneFormulaSurface |
| **Socket labels** | `addInput` / `addOutput` | Card socket rows; bare nouns with no parentheticals (such as `"(1-based)"`), while explanations live in `socketDocs` (`socket-reference.md` §8) |
| **Description** | The catalog or `OP_META` description | Menu row hover, card header hover, and Inspector; voice per `DESIGN.md` §7 |

```mermaid
flowchart LR
    subgraph homes["one home each"]
        lbl["the leaf label<br>(nodeCatalog.ts)"]
        opm["the op label<br>(OP_META)"]
        fam["the family name<br>(nodeTypeName)"]
        xl["Excel names<br>(NODE_EXCEL)"]
        fx["the formula name<br>(fx, else the label)"]
        desc["the description"]
        kw["keywords"]
    end
    lbl --> title["card title, Navigator, Inspector,<br>Problems, Pins... (nodeDisplayName)"]
    opm --> title
    opm --> dd["the op dropdown;<br>hidden-op search rows"]
    fam --> hint["the hover type-hint only"]
    xl --> alias["search: NAME → Card rows"]
    xl --> ref["the Function Reference;<br>the Inspector's Excel rows"]
    fx --> bar["the formula bar"]
    desc --> ref
    desc --> hover["menu row, header hover"]
    kw --> search["search, never shown"]
```

The Inspector ([[layout-chrome#Push or overlay: how the pieces interact]]) builds a node's detail page from those sources and the node class:

```mermaid
flowchart LR
    n["the selected node"] --> t["its name<br>(nodeDisplayName)"]
    n --> fr["its Reference page:<br>each Excel name with its syntax and note,<br>the description; its Excel Coverage<br>rows with their parity mark"]
    n --> sk["each socket: its label, its type's<br>plain name (SOCKET_TYPE_LABELS),<br>its socketDocs sentence, and an<br>example table (frameHints) on a<br>frame input"]
```

- **Description Excel sign-offs:** When a description closes with `"Excel: X."` listing plain function names (`"VSTACK"`, `"COUNT / ROWS"`), every cited name must resolve to that leaf's own Excel or formula names. Explanatory tails containing parentheses, operators, or prose (`"MIN(MAX(x,min),max)"`, `"XLOOKUP or VLOOKUP"`) are treated as illustrations rather than equivalence claims and are not checked against `NODE_EXCEL`.
- **Internal names stay hidden:** Class names, `GraphNode` labels passed to `super()`, and registry type keys are internal and never rendered. `nodeTypeName` (`nodeNamer.ts`) acts only as a last-resort fallback for nodes without catalog entries (Placeholders and composite boundaries). Lower-level modules (`errorValue`, `groupCollapse`) access this naming through `displayNameOf`, bound by `catalogUtils` at load. No other module reads `constructor.name` for display; the test suite explicitly lists the two non-display uses that are allowed.
- **Tests:** `nameSurfaces.test.ts` verifies that every `"Excel: NAME"` sign-off resolves to the node's Excel or op names, and that only `nodeNamer.ts` formats class names for display.

## A row's name and its search words

- **Readability vs. discoverability:** An Add-menu row's visible label includes only what is needed to recognize and pick the card ([[B16]] oneFormulaSurface). Alternate spellings—especially Excel function names—belong in `keywords`, where search still finds them without cluttering the menu or widening the panel ([[#Why one long label widens the whole menu]]).
- **Allowed parentheticals:** Short parentheticals that disambiguate identically named entries (`"T.TEST (Welch)"`, `"DATE (Build)"`) and widely recognized acronyms (`"Growth Rate (CAGR)"`) are permitted in labels. Excel function spellings are never permitted in labels.
- **Reopen conditions:** Per-row label truncation would ease the width constraint, and lowering `keywords` weight below label weight would reopen the separation rule.

## Invariants

- Every rendered label contains only what is needed to identify the row; alternate spellings belong in `keywords` ([[#A row's name and its search words]]).
- Every hidden-op row's label is strictly `` `${hostLabel}: ${opLabel}` `` (`opSearchLabel`), so renaming a host card automatically updates its op rows.
- Every card's formula name (`fx`) is independent of its label and stays explicitly declared whenever removing spaces from the label would not produce it ([[engineering#An override lives on the declaration it overrides]], [[formula-language#Derived names are unique]]).
- Every op is reachable as a standalone row or as its family's primary op, and the primary op is always discovered by constructing the host leaf and reading `op` (`primaryOpOf`) rather than declared by hand.
