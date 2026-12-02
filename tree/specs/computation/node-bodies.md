---
aliases: ["Node bodies"]
tags: [spec, computation]
---
<!-- [[C130]] rustCore, [[D99]] rustIsSpec -->

# Spec: Nodes on the core

Serves [[C130]] rustCore and [[D99]] rustIsSpec. This spec defines how node computation bodies (`data()`) migrate into the Rust core (`crates/solenoid-core/src/nodes/`) class by class, how values cross the TypeScript-to-Rust boundary, and how frozen fixtures guard the port.

Each class follows the same migration sequence used for formulas in [[rust-core]]: freeze existing TypeScript outputs into fixtures, verify the Rust body against those fixtures, and delete the TypeScript body.

## What moves and what stays

- **What moves to Rust:** A node's computation body (everything `data()` computes from inputs and saved fields) and its shared evaluation helpers (`readInput`, broadcasters, non-finite guards, and unit arithmetic) move into Rust.
- **What stays in TypeScript:** The node class itself (sockets, saved fields, socket swaps, `formatCarry`, and React card components) and nodes requiring browser APIs (files, network, vault) or canvas APIs stay in TypeScript.
- **TypeScript shells:** A class whose `data()` does more than `return nodeOnCore(this, inputs)` (causing the engine to call it through JavaScript) is allowed only for capabilities the core cannot perform: browser APIs (SVG Picker's scrub, files, network) and the frame backend (lazy and backend verbs, Record and Table Size collection, and SUMIFS or Get Column over a ref). Defaults, clamps, units, identity memos, random draws, and clocks belong to the Rust body or engine (`KEEPS_ANSWER`, per-recalc-generation draws, and the pass clock; [[graph-core]] § Direct calls). Post-run app effects such as raising alerts or moving sockets belong in `coreWatched()` rather than a shell. A body that must remember state across calls emits it in a display field that its class also lists in `static coreFields` so the next call receives it back (for example, Value Input's `lastRelativeText` and `lastRelativeSerial`).
- **Nodes that update their own sockets:** A node that dynamically changes its sockets computes the desired socket layout in its Rust body and emits it in a field listed in `static coreWatch`. Its `coreWatched()` hook performs the socket mutations in TypeScript, pruning departing cables first ([[input-cable-pruning]]): Expression and Series result retyping, FILTER's Column (`columnMove`), INDEX's axes (`axesMove`), and Template's placeholder inputs (`varsMove`). The field stays blank while sockets remain unchanged so the hook executes only when a socket change is needed.
- **Boundary wrappers:** Arrival coercion and the error guard run around the node body rather than inside it, enforced by the graph core's input boundary (`boundary_core.rs` for direct nodes, `boundary.rs` for JavaScript-shelled nodes; [[compute-pass]] § The per-node wrappers).

## The call

Code: `nodeOnCore.ts`, `engine_node`.

A ported node class implements `data()` as `return nodeOnCore(this, inputs)`. Inside an editor, the graph engine skips JavaScript altogether for direct nodes and executes their Rust bodies directly on values already resident in the core ([[graph-core]] § Direct calls). `nodeOnCore` serves TypeScript shells, unit tests calling `data()`, and the fixture recorder. It passes:

| Field | What |
|---|---|
| `kind` | the class name, which picks the body (`nodes::run`) |
| `init`, `literals`, `stringLiterals` | what a save holds: `extractInit` and the two literal maps; `init` also carries the run-time fields the class names in `static coreFields` (Math Function's resolved angle mode), which no save keeps (`coreInit`) |
| `sockets` | each input's key, declared type and label, in the card's order, and the type an adoptive input took up where it differs (`adopted`; `Call::input_type`) |
| `inputs` | each wired input's values on the card wire (`nodeWire.ts`), in order |
| `clock` | `engineClock()`: NOW's serial for a body that reads today, and the same moment as an instant (`ms`) for World Clock (`clock_instant`) |

The core returns the computed outputs (or a body error, rethrown for the error guard) alongside `display`: fields the Rust body sets on the node for its UI component (`cachedResult` and similar properties), which `nodeOnCore` assigns back onto the instance. `cardOutputsOnCore` makes the same call while keeping only outputs so a node's shape hook can probe sample inputs without mutating displayed card state.

```mermaid
flowchart TD
    shell["TS: the card's data() calls nodeOnCore"] -->|"kind, init, literals,<br>sockets, inputs, clock"| en["Rust: engine_node"]
    gc["Rust: the graph core,<br>for a direct card in an editor"] --> run
    en --> run["nodes::run<br>picks the body by kind"]
    run --> body["the body"]
    body -->|"outputs or a thrown error,<br>plus display fields"| back["TS: nodeOnCore sets the display fields,<br>answers the outputs"]
    body -->|"the same answer, no JavaScript between"| gc2["the graph core hands it on"]
```

**The card wire** (`nodeWire.ts`; `nodes/values.rs`) extends the formula value wire (`coreValue`, including units) with card-only object types so node bodies operate on card values (`Cv`) where formulas operate on formula values (`V`, which exclude Frames; [[C15]] matricesInFormulas). Besides a `V`, a card value is one of:

- A Frame (`Cv::Frame`), transferred cell by cell with each column's unit, format, and typed text.
- A Cube (`Cv::Cube`), whose cells are `Cv` values so Frames can nest inside it.
- A list holding card values including Frames (`Cv::Cells`).
- Plain structured card objects (charts, documents, images, SVGs, or diagrams) serialized as JSON with non-finite numbers, -0, and `undefined` tagged (`Cv::Json`).

Reading and returning values across the card wire:

- **Socket readers:** A body reads value sockets with `Call::wired` and `read_input` (returning `#VALUE!` "… takes a value or a list, not a table" if given a Frame), and reads Frame or wildcard sockets with `wired_card` and `read_card`.
- **Frame refs:** A lazy Frame ref (`{__frameRef, __plan}`) crosses unchanged because Rust bodies only append plan steps while async Frame uploads remain in TypeScript before the call.
- **Table units:** A table's hidden unit field (`matrixUnitOf`) travels alongside its cells as `{__munit, m}`. A body reads it via `Call::matrix_unit` and attaches output units via `set_matrix_unit`, which `nodeOnCore` restores with `withMatrixUnit`.
- **Incoming LAMBDAs:** A LAMBDA crosses as text via `coreValue`'s `{__lambda: {params, expr, captured, capturedValues, readValues, descriptions?}}`, pairing unit-bearing captures (`capturedValues`, used by computed columns and Frame Input) with unit-blind body values (`readValues`). A LAMBDA card also includes `empty` for unwired, untyped captures (which default to 0 while allowing name-binding consumers such as calculated fields to tell an unassigned capture apart from an authored value). Bare function names cross as `{__lambda: {eta}}`, while formula-created closures without source text cannot cross.
- **Outgoing LAMBDAs:** A body returns a textual λ as `{lambda: {…}}` (`values::serialize_lambda`), which `nodeWire.ts` rebuilds as a callable (`wiredLambda`: `fn` compiles on first call and reads column-named captures from the active row context, [[C22]] rowFormulaRefs). A λ without source text returns `{lambda: true}` and reads back as nothing.
- **Bare values and output references:** Reply values (outputs, list items, and Frame or Cube cells) cross bare whenever possible (finite numbers other than -0, text, and logicals). A display field mirroring one of the node's outputs crosses as that output's key so it returns the same JavaScript object identity.
- **Passthrough identity:** An output returning an unchanged input crosses back as `{input: [key, i]}` so the node forwards the exact input object, preserving identity for the backend's ref-keyed flush and collect cache.

Value size determines the wire encoding:

- **Columnar buffers (`nodes/columnar.rs`, `wireBinary` and `readBinary` in `nodeWire.ts`):** Any Frame or list containing at least `BINARY_MIN_CELLS` (64) flat cells (numbers, text, logicals, blanks, or errors carrying origin and input slot provenance, [[error-values#Producers and provenance]]) crosses via columnar buffers (`binary.rs`) instead of JSON. Each column's schema entry, trailing `raw` typed-text entry, row total, and sampling factor travel in one schema, and runs of a single repeated error serialize as one tag deserializing back to one value.
- **Staged replies:** A large output in a reply is set aside as `{staged: id}` and fetched by `readNodeReply` (`card_unstage`), with each call clearing any previous staging. Between direct Rust nodes and JavaScript-shelled nodes, host `toCore` passes buffers in and `fromCoreBin` reads them back, matching JSON serialization identically.
- **Cross-once caching (`heldValues.ts`, `columnar::keep`):** Once a large value crosses the boundary, the core retains it under an id linked to the JavaScript object so subsequent crossings send only `{__held: id}` into `engine_node` (registered on first crossing with `card_keep`) or the bare id from `toCore`. This depends on node outputs never mutating in place, so object identity implies identical content ([[compute-pass]] § The per-node wrappers).
- **Invalidation and cleanup:** A list that later receives a table unit crosses in full again because the core's held copy has no unit. Garbage-collected objects release their ids before the next core call via `forgetCollected` (`FinalizationRegistry`); a fresh WASM instance after a trap starts empty and returns `#ERROR!` for any missing id rather than a wrong value.
- **Small values, invalid strings, and traps:** Smaller or nested values cross as JSON. Values that cannot cross (such as text containing a lone surrogate) return `#VALUE!` on the node, and a WASM trap returns `#ERROR!` before the module recovers as specified in [[rust-core#Where it runs]].

```mermaid
flowchart LR
    Cv(["Cv<br>a card value:<br>what a cable holds"])
    Cv --> CvV["Cv::V"]
    Cv --> F["Cv::Frame<br>named, typed columns<br>whose cells are V"]
    Cv --> C["Cv::Cube<br>columns whose cells are Cv:<br>a table can nest here"]
    Cv --> L["Cv::Cells<br>a list of Cv,<br>a table among them"]
    Cv --> J["Cv::Json<br>a chart, document,<br>image, SVG, diagram"]
    CvV --> V(["V<br>a formula value:<br>never a table"])
    V --> s1["Num, Str, Bool:<br>a number, text, a logical"]
    V --> s0["Null, Undef:<br>a blank, a left-out argument"]
    V --> s2["Err: an error value<br>Fx: a Formula.js error"]
    V --> s3["List of V:<br>a list, or rows of one,<br>a matrix"]
    V --> s4["Cx: a complex number<br>Unit: a value with a unit<br>Lambda: a LAMBDA"]
```

Frames nest only inside a Cube (as its cells or inside a `Cv::Cells` list). Each body reads its inputs through one of two paths:

```mermaid
flowchart LR
    in["an input's cables:<br>a list of Cv"] --> how{"how the body<br>reads it"}
    how -->|"table or any socket:<br>wired_card, read_card"| as["the Cv as it came"]
    how -->|"value socket:<br>wired, read_input"| isv{"a Cv::V?"}
    isv -->|yes| v["its V"]
    isv -->|"no, a table"| e["#VALUE!<br>takes a value or a list, not a table"]
```

Values cross the card wire either in columnar buffers or in JSON ("flat" means numbers, text, logicals, blanks, or errors):

```mermaid
flowchart TD
    val["a frame or a list<br>crossing the card wire"] --> q{"64+ cells,<br>all flat?"}
    q -->|yes| bin["columnar buffers, binary.rs"]
    q -->|no| json["JSON, nodeWire.ts"]
    bin --> inq{"which way?"}
    inq -->|"into engine_node"| st["card_keep,<br>the call names it __held: id"]
    inq -->|"in the reply"| un["set aside as staged: id,<br>readNodeReply takes it, card_unstage"]
    inq -->|"direct card to JS card"| host["toCore hands the buffers over,<br>fromCoreBin takes them back"]
    st & un & host --> kept["kept under an id for the JS object:<br>it crosses again as the id alone"]
```

The Rust core is required at runtime: the app's chrome renders while it loads, graph-building surfaces wait on `useCoreReady` ([[graph-core]] § The module), and every test file loads it via `tests/setup/graphEngine.ts`.

Tests:

- `heldValues.test.ts`: verifies that a large value crosses into a node once and subsequently by id, returns held and forwards by id to the next node, re-transmits in full after receiving a table unit, returns an error if the core lost its id, and crosses once across passes from a JavaScript node to a direct node.
- `cardWireBinary.test.ts`: verifies columnar buffer round-tripping for Frames and lists, JSON fallback for small and nested values, error origin and input-slot preservation with single-value deduplication for repeated errors, and exact parity with JSON across direct and JavaScript-shelled nodes.

## Freezing

Code: `tests/setup/nodeRecorder.ts`, `scripts/freeze-nodes.mjs`.

```mermaid
flowchart LR
    rec["FREEZE_NODES=1 npx vitest run<br>records every body call"] --> fold["scripts/freeze-nodes.mjs<br>dedupe, at most 2,500 a class"]
    fold --> fx["fixtures/core/nodes/Class.json.gz"]
    fx --> nat["cargo test --test nodes<br>native replay"]
    fx --> wasm["coreNodes.test.ts<br>replay through wasm"]
    nat --> del["both agree: the TypeScript body is deleted;<br>the fixture changes only on purpose"]
    wasm --> del
```

- **Recording:** Running `FREEZE_NODES=1 npx vitest run` records every node body call in the suite (`tests/setup/nodeRecorder.ts` wraps each class's `data()`, or its `body()` when `data()` is an async shell around a ref-planning body). Each entry captures inputs after arrival coercion, outputs or thrown error, modified display fields, and prior display values so replay distinguishes an unchanged field from one explicitly overwritten with the same value. Workers append to `.dev/node-calls/<pid>.jsonl`. During recording, `tests/graph/nodeFuzz.test.ts` adds 150 random calls per catalog node matching its socket types (with units on unit-aware cards), and `FREEZE_NODES=ArithmeticNode,…` narrows recording to specific classes.
- **Folding fixtures:** Running `node scripts/freeze-nodes.mjs [Class …]` deduplicates recorded calls into `fixtures/core/nodes/<Class>.json.gz` (capped at 2,500 calls per class), logging unserializable values in `.dev/node-freeze-report.json` without keeping them. Calls producing differing results for identical inputs (random draws or clocks) are tagged `unstable` and skipped during replay. Thrown JS exceptions freeze as `thrownJs` and replay against the error guard's error (`from_thrown`: `#SHAPE!` for `ShapeError`, otherwise `#ERROR!` "This node failed to compute: …"). The recorder writes each call once per test per worker (tagged `at`) and writes a `capped` marker for tests exceeding the 2,500-call cap.
- **Pruning redundant answer tests:** Once a direct node's calls are frozen, `scripts/answer-tests.mjs` identifies tests whose sole subject is that node's output and removes them with `--apply`. It retains any test touching anything else directly or through helpers (formulas, verbs, other imported functions, sockets, engine, stores, or persistence) as well as any test with unrecorded, capped, unstable, or unserializable calls. Running `merge` merges a test's calls before deleting the test, reverting non-replayable random-card draws to keep the tests that produced them.
- **Refreezing on intentional behavior changes:** Running `FREEZE_CORE=nodes npx vitest run tests/graph/coreNodes.test.ts` replays every frozen case through the core and updates changed outputs and display fields in place, dropping removed display fields and recording newly exposed ones so native replay (which checks every display field) stays aligned.
- **Lifecycle:** A class is frozen while its TypeScript body still exists; once the TypeScript body is deleted, its fixture changes only intentionally in the commit that modifies behavior.

## Checks

Tests:

- `nodes.rs` (solenoid-core): replays every frozen case natively for every ported class (skipping unported classes; filterable via `NODES=ArithmeticNode,…`), checking outputs, display fields (including untouched prior values), and `thrownJs` error-guard conversions.
- `coreNodes.test.ts`: replays every 25th case per class (all cases for small classes, and all cases during refreezing) through WASM and TypeScript reply decoding to verify native/WASM parity.
- `timeZoneCards.test.ts`: keeps time-zone cases aligned between Node's `Intl` (used during freezing) and jiff's bundled tzdb (used in native replay) by probing future-volatile zones only through 2024 and excluding zones rewritten across tzdb releases (`EST5EDT` before 1967 in 2026e, Morocco, and western Canada from 2026).
- The full vitest suite exercises all ported nodes on the Rust core.

## What has moved

| Family | Classes | Rust |
|---|---|---|
| Scalar | Arithmetic, Math Function, Base Convert, Clamp, MROUND, ROUND, GCD, Two-Input Math, SUMPRODUCT, SERIESSUM, MULTINOMIAL, Bessel | `nodes/scalar.rs` |
| Logic | Comparison, Between, Is Close, IF, Boolean Op, NOT, CHOOSE, SWITCH, IFS, ISEVEN/ISODD | `nodes/logic.rs` |
| Complex | COMPLEX, Unpack, the unary and binary ops, Power, Poly Roots, Quadratic Roots | `nodes/complex.rs` |
| Packs | Parallel Combine, E-Series, AWG, Solar Position, Sunrise/Sunset, Moon Phase, ISA Atmosphere, Antoine, Colebrook, Pipe Roughness, HR Zones, EM Spectrum, Convert, Tornado | `nodes/packs.rs` |
| Text | Text Transform, Replace, Roman/Arabic, Pad, REPT, FIXED, Truncate, CHAR/CODE, DOLLAR, Wrap, TEXTJOIN, Reverse, LEN, Split, Spell Number, CONCAT, EXACT, Similarity, Slice, URL Encode, SUBSTITUTE, Find, Hash | `nodes/text.rs` |
| Date | Date and Time Construct, Date Part, Week Info, Date Diff, Date Add, Workdays, Epoch, Date Trunc, Time Zone Convert, World Clock (using the pass clock; zones come from jiff's bundled tzdb in every build, `zone.rs`) | `nodes/date.rs` |
| Stats | Rank & Percentile, Correlation, Standardize, Fisher, Forecast, MODE, Frequency, Confidence, Hypothesis Test, Interpolate, LINEST, Binomial Range, PROB, TRIMMEAN | `nodes/stats.rs` |
| Finance | Bitwise, Depreciation, NPV, IRR, MIRR, FVSCHEDULE, ISPMT, DOLLAR, Discount Security, Coupon, Accrued Interest, Payment Breakdown, Duration, Bond Pricing, Returns | `nodes/finance.rs` |
| Lists | 37 list nodes, including Aggregate, XMATCH, and Series | `nodes/list.rs` |
| Tables | MDETERM and related functions, Table Mult, Table Unit, Diag, Outer, Solve, Eigen, MAP over a table, BYROW/BYCOL, REDUCE, MAKEARRAY | `nodes/matrix.rs` |
| Figures | Sparkline, Chart, Mermaid, Gauge, Candlestick, Merge Plots, Histogram, KPI, Proportion, Sankey, Heatmap, Surface, Waterfall, Boxplot, Calendar Heatmap, Vector Field, Chart Builder | `nodes/visual.rs` |
| Frames and cubes | Amortization, Forecast (ETS), Fit Distribution, Decompose, K-Means, Logistic, Allocator, Payoff Planner, Choice Ladder, Decision Matrix, Add Column, Get Row, XLOOKUP, Nest, Unnest, Build Cube, Cube Columns, Nest Join, Cube Rollup | `nodes/frames.rs` |
| Leftovers | Table nodes that preserve a unit (Table Input, Transpose, Stack, Reshape, Select, Take/Drop, EXPAND, Set Cell), IFERROR, the IS tests, Fuzzy Match, Find Peaks, Triangle Solver | their families' modules |
| Formula cards | Expression, Equation, Time Value of Money; the RAND family joined the core for them (`fns_random.rs`: `Math.random` in wasm, a seeded generator natively) | `nodes/formula.rs` |
| Misc | Combinatorics, TEXTAFTER/TEXTBEFORE, INDEX, DATEVALUE/TIMEVALUE, Regex (all JS flags), Cast, Reconcile, Build Frame, Frame from Lists | their families' modules |
| Widgets and draws | Value Input (relative dates parsed at the pass clock by `relative_date.rs` under Settings ▸ Relative dates, passed via `static coreFields`; when the same phrase lands on a new day, it emits `alertKey` and `alertMessage` for `coreWatched()`), Slider, Color Picker, Color Blend, Angle Dial, XY Pad, Curve, Grid Painter, Point Plotter, Date Range, Constant, Input Switch, SVG Picker; RAND, Shuffle, UUID, Promo, and Distributions drawing through the call (`Call::rolls`, `drawn_text`) | `nodes/widgets.rs` and their families' modules |
| Pack and frame stragglers | Resistor Color Code, Element, Molar Mass, Physics Constant, NA, TODAY/NOW, Headers, Split Frame, Group Cost Settle, Describe, Correlation Matrix, PCA, Decision Sensitivity | their families' modules |
| Hand edits | Edit Frame (drops `settled` edits through `coreWatched()`, [[edit-frame]]) | `nodes/edit_frame.rs` |
| Plans | Schedule, Gantt, Earned Value on the scheduling crate (`crates/solenoid-schedule`); ODE Integrate; SCAN | `nodes/sched.rs` |
| Documents | Display, Alert, and Expect (emitting `alertKey` and `alertMessage` for `coreWatched()`), Format Controller, Template, Frame Input, Record; shared number formatting, card plans, and record layouts in `card_helpers.rs` | `nodes/docs.rs` |
| Lambda and draws | LAMBDA (its TypeScript shell caches the last λ while text and captures are unchanged because consumers memoize on identity), RANDARRAY, QR Code (symbol encoded by `qrcodegen` at medium level with one segment per text; payload and SVG built by Solenoid; verified by `tests/qr.rs` decoding back with `rqrr`) | `nodes/lambda.rs`, `list.rs`, `nodes/qr.rs` |
| Lazy frame verbs | Distinct, Head, Frame Sort, Frame Filter, Columns, GROUPBY (including totals and cube flattening), Unpivot, Rename, Split Column, Add Index, Fill Blanks, Replace Values, Merge Columns, Drop Blank Rows, Window, Get Column, SUMIFS: each body extends a Frame ref's plan or starts one on a Frame input; Get Column and SUMIFS read a ref's columns ([[frame-verbs#Lazy frames]]) | `nodes/verbs.rs`, `nodes/refs.rs`, `frame_ref.rs` |
| Computed columns | Computed Column (over a Frame value or a ref: evaluates on the ref's flushed Frame and outputs a new ref via `columns.rs` `on_ref`), Cube Input (parses source text into records preserving JavaScript key order in `nodes/cube_source.rs`, then runs formula columns); Frame Input's unit plan also lives here | `nodes/columns.rs` |
| Backend frame verbs | Join, Append, Bind Columns, Table Size, Slicer, PIVOTBY: Join, Append, and Bind Columns run on flushed input Frames and output an un-planned ref; Table Size reads a ref's schema; Slicer and PIVOTBY read a ref's schema and needed columns; PIVOTBY attaches its layout to its output Frame, skipping missing saved field columns without deleting them | `nodes/backend_verbs.rs` |
