---
aliases: ["Engineering rules"]
tags: [spec, floors]
---
<!-- [[B18]], [[B19]] -->
<!-- [[C17]] shareImpl, [[B2]] webTryDesktopFull, [[B19]] spreadsheetHabits, [[C139]] mathlibLaws -->

# Spec: Engineering rules

Serves [[C17]] shareImpl, [[B2]] webTryDesktopFull, [[B19]] spreadsheetHabits, and [[C139]] mathlibLaws.

This spec defines cross-cutting code-hygiene rules. Unlike the other floor specs, it carries no `covers:` glob because every rule applies to all source and test files across the repository whenever they perform the relevant work. A file that relies on a rule cites the parent leaf it serves, or omits a citation.

## Declarations

### One declaration per fact

**MUST:** Every user-visible fact (a label, a name, which operation a node performs, or how many inputs it takes) is declared in exactly one place, and every other consumer reads it from that declaration. Copying a fact into a second location is a defect even while both copies agree.

Duplicate declarations inevitably drift out of sync. For example, the IS.TEST node once displayed ISBOOLEAN while Add-menu search offered ISLOGICAL—making a label visible on the card unsearchable in the menu—because its operation list was duplicated between an `OPS` array in the component and `nodeOps.ts`.

### An override lives on the declaration it overrides

**MUST:** When a derived value cannot be computed uniformly for every case, the exception is declared as a field on the same entry (such as the `fx` field on an `OP_META` table) rather than in a separate lookup map keyed by the same identity.

A parallel lookup map creates a second source of truth separated from the entry it modifies ([[engineering#One declaration per fact]]). Under [[C51]] formulaNaming, a formula name is derived by removing spaces from the operation label. Because the bare labels for Sets and Fill operations ("Union", "Constant") despace to UNION and CONSTANT rather than SETUNION and FILLVALUE, `fx` overrides live directly on `SET_OP_META`, `SET_RELATION_META`, and `FILL_OP_META`.

### Lists of names are generated

**MUST:** Whenever code maintains a list of names sharing a trait (such as functions taking a whole range or operations offered by a card), that list must be generated from the declaration of the trait. When generation is genuinely impossible, a test must verify the behavior of every listed name rather than merely checking membership in the list.

Hand-typed lists break silently when a name is omitted. Ten functions (`T.TEST`, `F.TEST`, `Z.TEST`, `CHISQ.TEST`, `SUMX2MY2`, `SUMX2PY2`, `SUMXMY2`, `MODE.SNGL`, `PROB`, `SERIESSUM`) were once missing from the range-function list, causing each to run once per cell and return plausible wrong results. Comparing one hand-typed list against another proves nothing because both can omit the same entry; testing that `T.TEST` returns one number rather than four verifies real behavior.

*Exception:* Routing metadata for functions ported from Formula.js (`kind` and `scalar` in the core's `data/call_traits.json`) was authored by hand because Formula.js published no machine-readable signatures. `rangeRouting.test.ts` checks what each of those functions returns. **Removed by:** generating the call table directly from the function bodies' signatures.

*Exception:* `ShortcutsOverlay.tsx` keeps its own display copy of key bindings. **Removed by:** reading the overlay directly from the bindings table.

Tests: `rangeRouting.test.ts` verifies the behavior of each hand-routed function.

## Checks

### A gating metric has one implementation

**MUST:** Every metric that gates CI is computed in one module and measures exactly one property. Both the human-readable report and the ratchet test must call that same function without recomputing it. Any metric combining two questions must be split into separate fields—for example, "is this Excel name callable" is never derived from "is this node reachable somehow".

Divergent measurement logic breaks ratchets silently. Previously, the parity report matched cards by host label and flagged nine registered `FILL*` functions as gaps, while defining a gap as `!inFormula` let `SCAN` drop out of a gap it still belonged to. Folding two questions into one number also allows an improvement on one to hide a regression on the other ([[formula-language#Parity measurement]]).

Node-to-formula coverage divides by in-scope cards rather than the entire catalog. Sliders, notes, sinks, and chrome are never candidates for formula names, so dividing by the full catalog understates coverage and measures a different question; the excluded population is reported on its own line.

### Completeness checks use every

**MUST:** A test asserting that a node supports a set of names checks that set with `every`. Using `some` is permitted only where partial support is the explicit, documented contract.

Using `some` reports a node as covered even while most of its names fail. It previously hid ten broken names (the seven B-suffixed text functions, `ERF.PRECISE`, `ERFC.PRECISE`, and `VALUETOTEXT`), each declared on a real node while returning `#NAME?` in the formula surface.

### Laws come from mathlib, by name

Serves [[C139]] mathlibLaws.

When a computation obeys a mathematical law (such as a determinant scaling by cⁿ, a sum being independent of input order, or an equation's solutions surviving a common factor), the spec states the law in one line and cites the mathlib declaration that proves it, and the corresponding test cites the same declaration. Mathlib (`leanprover-community/mathlib4`) is Lean's machine-checked library, grounding each law in a verified proof rather than informal prose.

- **Citation format:** Cite the fully qualified declaration name and file path at mathlib commit `9c8f67d` (2026-11-06), such as `Matrix.det_smul` (`Mathlib/LinearAlgebra/Matrix/Determinant/Basic.lean`). Always include the namespace (`Matrix.`, `List.`, `Finset.`) so docsPointers recognizes it as an external symbol rather than a local code identifier; write bare class names (Preorder, AddTorsor) as plain words.
- **Property tests:** Every cited law is enforced by a sampled property test (`crates/solenoid-core/tests/properties.rs` or the graph crate's `tests/`) citing the same name in its doc comment. Laws over real numbers hold for floating-point doubles only within a stated tolerance, and laws broken by floating-point arithmetic (such as PRODUCT's evaluation order) are documented as exceptions rather than omitted.
- **Lean core laws:** Laws about Lean's built-in integers live in Lean core (`Int.fmod_add_fdiv_mul`, `src/Init/Data/Int/DivMod/Lemmas.lean` in `leanprover/lean4`) and are cited the same way at the toolchain version pinned by that mathlib commit (v4.36.0-rc2).
- **Scope boundary:** Mathlib is never a dependency, and its vocabulary stays out of user-facing strings (DESIGN.md §7). Citations borrow mathematical laws rather than proof-convenience junk values such as x/0 = 0.
- **Re-checking:** If mathlib renames or moves a cited name, locate it by grepping a fresh clone; the commit above is the baseline against which all citations were verified.

## Module boundaries

### The formula path is graph-free

**MUST:** No module imported by the formula path may pull in the graph model (`graphModel.ts`, `graphEditor.ts`), the socket lattice, or the Frame model. This constraint applies to every module in the [[C17]] shareImpl seam, including newly added ones. Each shared module declares this constraint in its header following `nodes/dateSerial.ts`, and `formulaPathIsGraphFree.test.ts` enforces it.

**MUST (what to extract):** Share only logic valid on both surfaces. Because formulas carry neither Frames nor Cubes ([[formula-language#The dispatch ladder]]), a node kernel handling them must not move wholesale into a shared module. The Frame and Cube branches remain on the node side and call the shared core, while any helper that would drag in the graph model is passed as an argument rather than imported. The reference pattern is the core's `index_into`, shared by INDEX and the INDEX card, with the card adding its Frame and Cube branch and unit tagging around it (`nodes/list.rs`).

The headless formula path (`run-graph` and the evaluator) must not load the editor. While this rule remained only a convention, it broke three times: `excelFunctions` reached the graph model through `nodes/date.ts` and `nodes/convert.ts` until serial helpers and the unit table were extracted, and the INDEX kernel initially copied the INDEX node's `data()` wholesale, pulling in `frame.ts`.

```mermaid
flowchart LR
    subgraph free["the formula path: graph-free"]
        ev["the evaluator,<br>run-graph"] --> shared["shared kernels<br>(the core; dateSerial.ts,<br>convertUnits.ts)"]
    end
    subgraph graph["the graph side"]
        card["a card's data()"] --> shared
        card --> fr["its Frame and Cube<br>branches"]
        gm["graphModel.ts, graphEditor.ts,<br>sockets, the Frame model"]
    end
    shared -.->|"never imports"| gm
```

Two common traps look like pure value code yet transitively import the graph model: `frame.ts` (through `sockets.ts`) and `unitColumn.ts` (through `formatAnnotationStore.ts` → `formatModel.ts` → `sockets.ts`).

Tests: `formulaPathIsGraphFree.test.ts` walks relative imports from the formula-path roots (`excelFormula.ts`, `excelFunctions.ts`, and every pack's `*Formulas.ts`) and fails if any value import reaches the graph model, editor, engine, or `sockets.ts`. Type-only imports are exempt because they do not load modules at runtime.

### Heavy libraries load lazily

recharts is isolated in one lazy chunk. Every renderer using recharts lives in `components/chartRender.tsx`, and no statically imported module may import it. `chartView.tsx`, which every card imports, stays free of recharts and loads the chunk behind `lazy` and `Suspense`. Other heavy visualization and layout libraries follow the same rule: `pele` (MermaidView) and `elkjs` (Tidy) are loaded exclusively via dynamic import, never via a static `from` import.

recharts is the largest optional dependency, and most documents never draw a chart. On the web ([[B2]] webTryDesktopFull), initial load performance is the product's first impression, and a single static import anywhere in the card tree pulls the entire library into the main bundle. Revisit this rule only if charts become ubiquitous across documents or canvas figure views replace recharts.

Tests: `sourceInvariants.test.ts` checks that `components/chartRender.tsx` is the only file under `src/` importing from `recharts` and that no file imports `pele` or `elkjs` statically.

## Untrusted content

**MUST:** Every untrusted payload entering or leaving the app is sanitized at the single boundary it crosses so new entry and exit points inherit the guard automatically. Shared `.json` documents can contain arbitrary content and are never trusted. The sanitization boundaries are listed in [[reports-and-notes#What is sanitized, and where]] (rendered Markdown, webpage export, SVG, links, file links, and vault writes), alongside CSV formula-injection escaping on every export ([[table-popup]]). Every outbound fetch checks the network gate before requesting external documents ([[live-connections#The network gate]]).

## Comments

Comments duplicate knowledge that belongs in a more durable home and drift out of date. Design rationales belong in cited decision leaves where `trace` and `blast` can locate them rather than hidden inside individual source files. During review, the default action for an existing comment is deletion, following DTE's B38 commentsMigrate split: decision leaves capture why, specs capture how, and code expresses what it does.

- **Hierarchy of homes (strongest first):**
  1. The code itself: improve names and types before adding comments.
  2. Automated checks: convert any enforceable "do not do X" warning into a test so CI blocks regressions mechanically rather than relying on a reader noticing a comment.
  3. Decision leaves and specs: place rules and rationale in documentation routed through `docs/README.md`.
  4. Commit messages: record all revision history in git commits.
  5. Inline comments: add a comment only for a line-level constraint that is invisible at all higher levels and likely to be broken by someone editing that exact line; both conditions must hold.
- **What to cut or relocate:** Move revision history ("the old code…", "previously…") to commit messages while retaining any present-tense constraint embedded in it. Promote dated rulings in comments into decision leaves and delete the comments. Place investigations, measurements, and negative results in `docs/dev-notes.md` or the relevant spec. Keep routed files free of prose beyond their `[[ID]]` line, promoting any comment-only knowledge before cutting it. Limit module headers to at most two lines stating scope and hard constraints, citing the spec rather than quoting it. Restrict doc comments to details the signature cannot convey (ordering, null semantics, units, side effects) and delete JSDoc comments that merely restate the symbol name. Never narrate code into English, move TODOs to `docs/backlog.md`, and delete commented-out code.
- **Blast-radius test:** A constraint earns a comment only when an edit mistake could happen at a single line, no spec or leaf lies on the path to that mistake, and no stronger mechanism is available. Module-level architectural prose belongs in a leaf or spec instead.
- **Compression:** Keep surviving comments to a single sentence stating the constraint (enumerated contracts and truth tables excepted). Use section banners only in files of roughly 400 lines or more. Omit Excel-equivalent notes or duplicate annotations already carried by the catalog or a spec. Test files (`*.test.ts`, `*.test.tsx`) are currently exempt.
- **When to reopen:** Revisit this policy if regressions repeatedly occur that inline comments would have prevented, after fixing documentation routing first.

## Performance

Operations on a Frame or list must run in linear time rather than quadratic time, and rendering cost must stay proportional to what fits on screen. Optimizations must never change computed results. Each rule below addresses a concrete scaling failure that passed 20-row tests.

### Nothing whole-table runs once per row

**MUST:** Inside a loop over rows or cells, never scan the entire Frame, table, or list again: avoid `filter`, `find`, `indexOf`, `includes`, `slice`, or whole-collection aggregates inside the loop, and never call `JSON.stringify` on a row to construct a key. Perform row-independent work once before the loop.

- **Hoist loop invariants:** Filter needles are folded and parsed once (`compile_filter`), formula call names, blank slots, and routing resolve once per call site (`Site`, `eval.rs`), and plain computed columns construct their environment once.
- **Memoize whole-column calls:** Evaluating `SUM(price)` inside a per-row formula previously re-summed 100k values on every row (roughly 20 minutes at 100k rows) until the range memo (`Memo`, `eval.rs`) returned cached results for repeat calls with identical arguments.
- **Sort and binary-search instead of scanning:** Rank normalization previously counted smaller values with a per-row `filter` (33 s at 20k rows) and now sorts once and binary-searches.
- **Compute shared totals once per span:** Percent-of pivots previously re-summed their denominators for every body cell (154 s at 100k rows); `denominators` (`frame_verbs.rs`) now maintains one sum per row span and column span.
- **Key rows on raw cells:** Single-column grouping, distinct, and partitioning key directly on the cell value (`CellKey`, matching SameValueZero semantics like `encode_cell`). Multi-column keys may still use a joined JSON key.

Tests: `rangeCallMemo.test.ts` verifies that whole-column range functions evaluate per row, refresh on the next pass, and stay linear in row count; `errorValue.test.ts` verifies that many distinct errors tag in linear time.

### Sorting compares precomputed keys

**MUST:** A sort comparator must only compare values. Derive each row's sort key into an array once before calling `sort`, and separate blanks and errors beforehand rather than testing them inside the comparator. Reuse one shared `Intl.Collator` instead of calling `localeCompare` with options on every comparison. `sorted_index_order`, window ORDER BY, and the Table popup's `sortedOrder` follow this rule, and pivot value sorting scores each row once.

### A cache names everything its answer depends on

**MUST:** Every cache keys either on the identity of immutable values or on a generation counter incremented by every dependency (the range memo compares arguments by identity via `same` in `eval.rs`, and `displaySettingsKey()` keys number formatting). If every input to a cached result cannot be named, do not cache it.

Values traveling on cables are never mutated in place once a node returns them, making identity a valid cache key. `WeakMap` caches keyed by a list, a column's `values`, or a call site hold date and unit display copies, the chip color index (`categoryColorIndexOf`), and the range-call memo. Two caches were intentionally omitted under this rule: the Table popup's filter depends on more display state than can be reliably listed, and sharing one capture between undo and autosave would require an edit counter incremented by every mutation so store-only edits between the two timers could not be dropped from the save.

One exception applies in the opposite direction: typed inputs arrive at nodes as fresh copies (`family_cells`) because a node may reorder or splice its input array. **Removed by:** auditing all nodes to confirm none mutates an input in place.

### Drawing stops at the screen

**MUST:** Views convert and draw only what fits on screen. The engine's preview slices its rows before converting them (`preview_of`); cards scan only the columns they draw; chart series denser than screen pixels emit only points that change the rendered picture; and figures with thousands of points stretch their last bitmap during a resize drag and redraw once resizing settles ([[chart-figure-catalog#The recharts figures]]). Undo and save structures share unchanged data instead of copying it (such as undo history's per-node strings, [[canvas-interactions#Undo history]]).

### No spread of a collection into a call

**MUST:** Never spread an unbounded list into a call (`Math.min(...xs)`, `Math.max(...xs)`, `push(...xs)`). JavaScript throws a `RangeError` above roughly 125,000 arguments, which user Frames and lists easily reach (deleting a selection of every row in the Table popup once threw this error). Use `iterMin`/`iterMax` (`nodes/mathUtils.ts`) or an explicit loop instead.

### A speed-up proves the answer didn't move

**MUST:** Any optimization must prove that old and new outputs match via the shared fixture corpus ([[frame-model#The corpus]]) or a test comparing the fast path against the baseline path, and its commit message must include a before-and-after measurement at a size that demonstrates the difference. Performance tests must set thresholds loose enough for slow CI machines yet tight enough that the quadratic version fails (for example, `rangeCallMemo.test.ts` requires 20k rows to finish under 2 s).

