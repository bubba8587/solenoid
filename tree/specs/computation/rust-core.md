---
aliases: ["Rust core"]
tags: [spec, computation]
---
<!-- [[C130]] rustCore, [[D99]] rustIsSpec -->

# Spec: the Rust core

Serves [[C130]] rustCore and [[D99]] rustIsSpec. `crates/solenoid-core` is Solenoid's headless computation core, compiled to two targets: WebAssembly for the app (linked with `crates/solenoid-graph` into `src/graph/engineWasm/` via `npm run build:wasm`, [[graph-core]] § The module) and native Rust for fast tests (`npm run test:core`). The fixture-driven porting workflow follows [tsrs](https://github.com/oxc-project/tsrs).

## The Rust is the spec

- Rust is the single source of truth for computation. Any behavioral change is made in Rust and its fixtures updated in the same commit.
- Because the core originated as a port of TypeScript, Rust modules retain the original names (in `snake_case`) and evaluation order wherever frozen fixtures depend on them.
- Workflow for migrating any remaining TypeScript logic to Rust:
  1. **Freeze:** record the TypeScript implementation's outputs across its test inputs into `fixtures/core/`.
  2. **Cover:** implement the behavior in Rust until every recorded case passes.
  3. **Delete:** remove the TypeScript implementation and differential harness, keeping the frozen fixtures as the conformance suite. To update fixtures after an intentional behavior change, run `FREEZE_CORE=1 npx vitest run tests/graph` (or `FREEZE_CORE=frame-fns,columns` for specific suites) to re-record via WASM, or `FREEZE_NATIVE=function-bodies,expressions cargo test --release --test conformance` (or `=1`) to update native-loaded suites (`check_or_freeze` in `tests/conformance.rs`) directly without a WASM rebuild. Card fixtures still refreeze via `FREEZE_CORE=nodes`. `cargo test --release --test conformance` then verifies native parity against the updated fixtures.

```mermaid
flowchart LR
    ts["a TypeScript copy<br>and its tests"] -->|"1. freeze"| fx["its answers written<br>to fixtures/core/"]
    fx -->|"2. cover"| rust["the core answers<br>every caller's case"]
    rust -->|"3. delete"| gone["the TS copy and its differential<br>test go; the fixtures stay"]
    gone --> change["later changes: edit the Rust,<br>FREEZE_CORE re-answers its fixtures,<br>one commit"]
```

- **What remains in TypeScript:** UI components, React Flow canvas code, formula-editor AST walkers (variables, LaTeX, step display), op metadata modules read by UI controls, and host I/O (HTTP fetch, file dialogs, Obsidian vault I/O). All graph state, computation, parsing, formatting, frame verbs, node bodies, and scheduling now run in Rust (`crates/solenoid-core`, `crates/solenoid-graph`, `crates/solenoid-schedule`).
- **Preserved JavaScript semantics** (retained where frozen behavior depends on them):
  - `String(x)`, `Number(x)`, `trim`, and UTF-16 code-unit string ordering in `jsnum.rs`.
  - Stable sorting that never panics on non-transitive comparators in `sort.rs`.
  - `toPrecision` in `unit_value.rs` (17 correctly rounded digits decide the cut unless they sit at a possible tie, which the exact expansion settles; Clinger's fast path turns them back into a number) and `toFixed`/`toExponential` (ties rounded away from zero) in `jsnum.rs`.
  - Transcendentals (`exp`, `log`, `pow`, trig, and hyperbolic functions) call `libm` directly so native and WASM builds produce bit-identical results regardless of platform libc; `pow` follows IEEE 754 (`1^y = 1`, `0^0 = 1`), and `clippy.toml` bans standard `f64` transcendental methods in shipped code. `hypot_all` uses Kahan-compensated summation over arbitrary argument counts.
  - A thrown exception aborts evaluation for the current row.
- **Shared metadata.** Function dispatch traits, argument roles, and empty-slot defaults live in `data/call_traits.json` (read by tests via `tests/graph/callTraits.ts`). The editor gets its function list from Rust (`engine_function_names`), while TypeScript keeps only arity and signature hints (`excelFunctions.ts`, `formulaSignatureTable.ts`).
- **Relocatable fixture paths.** Rust tests locate `fixtures/` from the runtime manifest directory provided by `cargo test`, never from compile-time paths, because `scripts/check-rust.sh` shares one Cargo target directory across checkouts and worktrees.

Tests:

- `conformance.rs` (solenoid-core): replays all frozen suites in `fixtures/core/` natively through the same command entrypoints used by WASM (function bodies, 18k formulas, 15k computed columns, 12k verb pipelines, 26k frame functions, 6k parser trees, 3k pack calls, unit dimensions/weights/wrappers/folds, typed date text, and dimension labels). Use `SUITE=columns,verbs cargo test --release --test conformance` to filter suites.
- `coreConformance.test.ts`: replays every 50th case through WASM to verify native-vs-WASM agreement (or every case when freezing), plus JS-only suites for card/verb shapes, FC tagging, column inference, and boundary handling.
- `nodes/pythonRGap.test.ts`: pins custom transliterations in `UNACCENT` (`ß`, `æ`, `ø`, `œ`, `đ`, `ł`, `ð`, `þ`, `ı`, `ŋ` and capitals), while standard Unicode decomposition comes from `unicode-normalization`.
- `properties.rs` (solenoid-core): seeded property-based tests of algebraic invariants (`PROP_CASES`, `PROP_SEED`).
- `rustTestPaths.test.ts`: asserts no Rust test hardcodes fixture paths at compile time.
- Every TypeScript test file loads the WASM core via `tests/setup/graphEngine.ts`, and `npm run test:core` runs the frame-verb corpus (`fixtures/frame-verbs`) natively.

## What runs on the core

| Surface | Implementation | Evidence |
| --- | --- | --- |
| Frame verbs, joins, appends, binds, `PIVOTBY` | WASM core on both web and desktop, preserving column units and formats | Native corpus, frozen verb pipelines, `tests/graph/coreVerbs.ts` |
| Cube row verbs (sort, filter, distinct, head, window) | `nodes/verbs.rs` runs scalar columns through frame verbs and carries nested cells by row index; list conditions inspect nested cells | Frozen node fixtures (`fixtures/core/nodes/`) |
| Formula parser (`parseFormula`, `engine_formula_parse`) | `excel_formula.rs` | 6k frozen ASTs (`formula-trees`) |
| Formula evaluator (`Eval`) | `eval.rs`: operators, broadcasting, argument roles, `IFERROR` family, `route_call`, `LAMBDA` values, `MAP`/`BYROW`/`BYCOL`/`REDUCE`/`SCAN`/`MAKEARRAY`/`GROUPBY` | 18k frozen formulas + full TS suite |
| Function registry | `excel_functions.rs` and `fns_*.rs`; timezone handling via `zone.rs` using `jiff`'s bundled tzdb (with ICU alias mapping) and host local zone | Frozen function-body fixtures |
| Computed columns | `eval::column`, `engine_compute_column` (whole columns as 1-column tables, `@name`, side inputs, wired `LAMBDA`s and captures) | 15k frozen columns |
| `Expression` card and `compileEvaluator` | `evaluateOnCore` (`coreValues.ts`) | Same as evaluator |
| Dataflow engine and compute pass | `crates/solenoid-graph` on `netcore-rs` in the same WASM module ([[C130]] rustCore, [[graph-core]]) | `dataflowEngine.test.ts`, native session tests, full suite |
| Input boundary (error guard and arrival coercion) | `boundary_core.rs` for Rust node bodies ([[graph-core]] § Direct calls); `boundary.rs` for JS-hosted cards ([[compute-pass]] § The per-node wrappers) | `boundary-*` fixtures, `coreBoundary.test.ts` |
| Node `data()` bodies | Rust node bodies ([[node-bodies]]); list-mapped bodies loop inside Rust | `fixtures/core/nodes/` + family test suites |
| Frame-only nodes (Describe, Correlation Matrix, Reconcile, Nest, frame XLOOKUP, Get Row/Column, Build/Split Frame, Frame from Lists, Decision Matrix, Allocator, Payoff Planner, Choice Ladder via `ladder_from_wire`, Group Cost Settle, Amortization, K-Means, PCA, Logistic Regression) | `frame_fns.rs`, `decision.rs`, `planners.rs`, `ladder.rs`, `engine_frame_fn`, `frameFnOnCore` (`frameBackend.ts`) | Frozen frame-function fixtures |
| Pack formula functions (`ELEMENT`, `SUNRISE`, `ESERIESVALUE`, etc.) | `fns_packs.rs` over `nodes/packs.rs` (always callable; advertised only when pack is enabled; TS declares arity/hints in `packs/*Formulas.ts`) | 3k frozen pack calls (`pack-calls`) |
| Formula unit analysis ([[unit-flow]] § Formula dimensions, § Expression) | `unit_dims.rs` (finance money via `finance_units.rs`, [[C25]] firstClassUnits), `dim_eval_with_code`, `affine_weight`, `plan_column_units`, `Ast::from_json` (`engine_dim_eval`, `engine_affine_weight`) | `unit-dims` (18k), `unit-dims-fns` (6k), `affine-weights` (17k) |
| `Expression` unit wrapper ([[unit-flow]] § Expression) | `unit_expression.rs` via `nodes/formula.rs` (dimension check, shared display unit, `displayMagnitudeOf`, `displayDim`) | `expression-units` (6k) |
| `REDUCE`/`BYROW`/`BYCOL` unit wrapper ([[unit-flow]] § LAMBDA hosts) | `unit_fold.rs` via `nodes/matrix.rs` | `fold-units` (5k) |
| Unit-aware list bodies (`UNIT_READY`: passthrough, `SORT`/`SORTBY`/`UNIQUE`/`TAKE`/`DROP`, `FILTER`, `RUNNING`) | `V::Unit`, `unit_lists.rs`, `coreValue(v, true)`, `readReply` (`coreValues.ts`) | `unit-lists` (4k), `unit-shapers` (5k), `unit-filters` (4k), `unit-running` (6k) |
| Derived graph state (socket lattice, Type Settle, Conduit lanes, format annotations, FC reconcile, text save form) | `crates/solenoid-graph` (`lattice.rs`, `settle.rs`, `annotate.rs`, `fc.rs`, `conduit.rs`, `text_form.rs`; [[graph-core]] § Phase D, § Phase E) | Frozen graph-state fixtures (`fixtures/core/*.json.gz`) |
| Display formatting and typed-text parsing | `card_helpers.rs`, `value_kinds.rs` (`fmt_scalar`, `fmt_annotated`, `fmt_date`, `read_decimal`, `read_logical`; [[C118]] formatTravelsWithValue, [[C58]] tableInputRawText, [[format-model]]) | `number-format`, `coreCardHelpers.test.ts` |
| Data-provider parsers (Open-Meteo, Nager.Date, Frankfurter) | `providers.rs` (cards handle network fetch and caching) | `providers`, `coreProviders.test.ts` |
| Project scheduler (CPM, calendars, XML/GAN/XER formats) | `crates/solenoid-schedule` ([[schedule-and-gantt]]) | Native schedule test suite |
| CSV parsing and writing ([[frame-model#Reading CSV text]]) | `csv.rs` (`engine_csv_frame`, `engine_csv_rows`, `engine_csv_source`, `engine_csv_text`, `csvToFrame`) | `csv-*` fixtures (~17k cases) |

## Nothing falls back

The Rust core is the sole evaluator — there is no fallback path to JavaScript:

- Unrecognized date strings never fall back to `Date.parse`: `DATEVALUE` returns an error and criteria treat them as plain text.
- Iteration caps, nesting limits, and regex bounds return explicit errors; unknown function names return `#NAME?`.
- Text is always valid UTF-8/UTF-16: string slicing never splits a surrogate pair (`from_utf16` in `excel_functions.rs` and `text_ops.rs`, matching Excel's `LEFT`, so `LEFT("a😀b", 2) & RIGHT("a😀b", 2)` returns `"a😀😀b"`), and lone surrogates crossing into WASM become `U+FFFD` via `toWellFormed` (`coreValues.ts`), so `Distinct` collapses distinct lone surrogates to one `U+FFFD`.
- Formulas receiving unsupported unit values return `#VALUE!` (unit-aware cards run their wrappers in `unit_expression.rs` and `unit_fold.rs`).
- Wired `LAMBDA`s cross the boundary with both numeric captures (`readValues`) and unit-tagged captures (`capturedValues`) for computed-column unit planning (`nodes/columns.rs`).

Tests: `coreSurrogates.test.ts` verifies surrogate-safe slicing and `U+FFFD` replacement in formula text, values, and Frame cells.

## Where it runs

```mermaid
flowchart LR
    subgraph web["a browser"]
        wa["the app"]
    end
    subgraph desk["desktop (Tauri)"]
        wv["the app in a webview"]
        shell["the native shell:<br>what a browser can't do"]
    end
    mod["one wasm module:<br>formulas, verbs, pivots,<br>nodes, the graph"]
    wa --> mod
    wv -->|"fetched from the app's origin"| mod
    shell -->|"a Parquet file, as one buffer<br>of the columnar hand-off"| wv
```

- **Unified WASM runtime.** Formulas, computed columns, frame verbs, pivots, nodes, and the graph engine run in one WASM module on both web and desktop: one build, identical results ([[C130]] rustCore). App chrome renders immediately while the canvas awaits WASM initialization (`useCoreReady`, [[graph-core]], [[node-bodies]]). The HTML intentionally omits `<link rel="preload">` for the WASM binary because preloading competes with entry JS scripts on slow links and delays initial chrome paint. The Tauri desktop shell adds only browser-impossible capabilities such as native Parquet reading (`crates/solenoid-parquet`, [[frame-model#Reading Parquet]]), and the webview fetches WASM from its own origin (`connect-src 'self'` in `tauri.conf.json`).
- **Throughput.** A 1-million-row Frame pipeline (filter, computed column, group with sum/mean/median, join to a 1,000-row lookup, sort) completes in well under a second in WASM. Reopen [[C130]] rustCore if real user Frames become slow in WASM.
- **Memory ceiling.** Because the module targets `wasm32`, resident Frames, cable values, and verb scratch space share a 4 GiB linear address space on both web and desktop. At 16 bytes per cell plus string storage, tens of millions of cells fit comfortably while ~100 million approaches the limit. Parquet transfers from the Tauri shell use a single binary columnar buffer (`Columnar::to_bytes`, `binaryFromBytes`) rather than JSON. Reopen [[C130]] rustCore if real user Frames hit the 4 GiB cap.
- **Trap recovery.** Any WASM trap (abort, stack overflow, OOM) corrupts the linear stack pointer, so the host drops the instance, re-instantiates the compiled module and graph ([[graph-core#Traps]]), and advances handle IDs past the dead instance (`engine_handle_base`). The trapping call returns `#ERROR!` (`onCore`), and any lazy Frame handle held by the dead instance returns `#REF!` until reloaded. Tests trigger traps via `engine_trap`.

Tests:

- `desktopCsp.test.ts`: confirms Tauri CSP allows `connect-src 'self'` for WASM loading.
- `coreTrap.test.ts`: confirms trap recovery returns `#ERROR!`, restores subsequent calls, and returns `#REF!` on orphaned lazy Frames.
- `coreLimits.test.ts`: confirms hostile inputs (deep nesting, runaway recursion, ragged-row bounds, unbounded allocations) return prompt errors without trapping or going quadratic.

## Performance

Code: `tests/graph/wasmEngineBench.test.ts`.

Running `BENCH=1 npx vitest run tests/graph/wasmEngineBench.test.ts` benchmarks frame verbs and formula columns in WASM over 200k rows × 5 columns (best of 3 runs; skipped in default test runs). The last recorded numbers (2026-10-23) are in `docs/archive/dev-notes-history.md`; search it for `wasmEngineBench`.

- Verb timings measure the operation plus a 100-row preview on an already-resident Frame; formula-column (`fx`) timings include columnar upload and download (tens of milliseconds for 200k rows).
- **Dispatch.** A name dispatches as text below `call_function`, and stays so: a cheap function answers in tens of nanoseconds natively, lookups included, and a body's own work is most of a slower function's time. Function names resolve once via `route` (`excel_functions.rs`) into a compiled dispatch arm (`F`) and precomputed per-name flags (`Traits.fast`), avoiding per-row string matching; card options parse into enums once per call ([[engineering#Performance]]).
- Wall-clock timings vary by ~20% on shared hosts; `examples/colbench.rs` measures deterministic instruction counts natively under `callgrind` (~490 instructions/row for scalar operators like `@value * 1.2`; ~1,140–2,000 instructions/row for function calls like `ABS`, `PROPER`, `ROUND`).
- **List-mapped cards and capture caching.** List-mapped card loops execute inside Rust ([[engineering#Performance]]). Wired `LAMBDA` captures of 64+ items cross once and stay pinned by ID in `HELD` (`eval.rs`, `envValue` in `coreValues.ts`). `engine_eval` caches the last 16 parsed formulas with their range memos (`eval::formula`) so per-row expressions like `x - AVERAGE(vals)` compute `AVERAGE(vals)` once. End-to-end pass benchmarks live in `passBench.test.ts` ([[graph-core#Performance]]).

## Follow-ups

- **Build size and optimization.** Release WASM builds use `opt-level = 2` (same runtime speed as `3` with a smaller binary; `"z"` and `"s"` hurt formula-column throughput by 30%–3×) and `wasm-opt -O3` (`scripts/build-wasm.mjs`). The module loads as a single file because no single subsystem exceeds ~7% of total bytes. Key crate dependencies: `md-5`, `sha1`, `sha2`, `crc32fast`, `base64` (`hash_ops.rs` keeps FNV-1a and base64 whitespace/URL-safe/BOM handling), `rustc-hash`, `fancy-regex` (PCRE2 semantics, [[shared-kernels#Text kernels]]), `unicode-normalization`, `unicode-general-category`, `strsim` (keeping Solenoid's Jaro–Winkler without `strsim`'s 0.7 cutoff), and `uuid`. Operations deserialize as externally tagged `TaggedOp` to avoid the code bloat of serde's internally tagged enum derive.
- **Obsidian plugin WASM build.** Building with `--features plugin` (`build-wasm.mjs --plugin`, [[obsidian-plugin#Requirements]]) produces a minimal module containing only popup commands with the graph engine stripped out by whole-program optimization.
- **CI and stamp check.** `engine-test.yml` runs native tests for `core`, `graph`, `schedule`, and `parquet`. `wasmStamp.test.ts` fails if Rust sources change without rebuilding WASM (`source-stamp.txt`, [[graph-core#The module]]).
- **Standalone function library crate.** Solenoid's formula library (`SUM`, `XLOOKUP`, etc.) is intended to be published as a standalone open-source Rust crate with its frozen fixtures as tests, pending core layering (`docs/queue/engine.md` § Engine and tooling).
