# Deferrals — the parked set (no plan attached)

Everything the author has parked, ruled reopen-only, or left waiting on a trigger, in ONE
place — with the notes needed to reopen it without re-deriving. **Planned items are not
here:** the 2026-09-01 planning pass scored every deferred idea and moved the ones with a
plan into [`archive/1.4-plan.md`](archive/1.4-plan.md) (the workbench release) or [`2.0-plan.md`](2.0-plan.md)
+ [`v2.0/`](v2.0/README.md) (the structural arcs). An item the author rejects from those plans
comes back here with a one-line reason; an item promoted from here gets a plan section there
and its entry deleted. Ruled-out-forever ideas: `out-of-scope.md`; settled rationale:
the decision tree (`dte.md`).

## Needs an author decision before any build

- **Architecture map v2 — WAIT FOR THE AUTHOR'S SPEC.** The old map (Subsystem cards +
  import cables, generator chain, coverage guards) is deleted. The author will describe the
  replacement precisely; build nothing toward it until then.
- **Feature/value copy doc** for landing/marketing — author will initiate; ranked candidate
  copy lines per feature, author ranks value.
- **Table/cube popup virtualization for wide EDITABLE frames** (author 2026-08-30: "don't
  really care" — parked; `archive/1.4-plan.md` B9 HOLD). The Table and Cube popups' rows are windowed
  since 2026-12-14 (Path A below: TanStack Virtual over the `<tr>`s, `VirtualRows.tsx`, ported from the `tan` branch); the notes below stay for wide editable frames' columns. Read-only cells already render plain text
  (~50% off every read-only popup, landed 2026-08-24; `scripts/table-popup-probe.mjs` has the
  measurements). The open call is Path A (keep the `<table>`, window the `<tr>`s ourselves,
  ~60 lines) vs Path B (div-grid rewrite on `react-window` — settled: react-window CANNOT wrap
  the existing `<table>`, its rows are hardcoded divs). Either path: sort order, an open edit
  scrolling out, Copy CSV / Export staying whole-dataset, and the form-view pager all need
  checking. 1.4's frozen-header lift (B3) is `position: sticky` and does not prejudge this.
- **INDEX — marked for later (2026-07-01, `archive/cube-node-scope.md`)**: output socket
  should express Cube (today singular `any`); Excel range forms (`row=0`/`col=0` whole
  row/col, the reference form) — Solenoid INDEX is cell-only. (`archive/1.4-plan.md` D6 HOLD.)
- **The stack merge (author 2026-09-23: deferred).** Append and Bind Columns (Frames) sit beside
  XSTACK (lists and tables). `../tree/specs/computation/formula-language.md` § Excel names on nodes says the Frame pair becomes VSTACK and
  HSTACK when the merge lands; [[C48]] appendLadder keeps one append node per rank. Reopening it
  means picking one of the two and rewording the other.

## Reopen only if the trigger returns

- **Reading an Excel sheet or range, not a Table** (author 2026-11-12: "only enable it on named Tables… just note that
  in case people really need sheet-wide reading / typed range"). Local File and Web Source read only a workbook's
  named Tables (`tree/specs/computation/live-connections.md` § Excel workbooks). Reopen when a real workbook's data
  can't be made a Table (a protected file, a report someone else owns). calamine's `worksheet_range` and
  `Range::range` already give both; the open questions are the header row and where the data ends.

- **Drawn cables in the composite drill-in** (author 2026-09-06: drop if overly complex — it is).
  The drawn-cable store is one module-global singleton wired main-only; a drill-in layer needs it
  instanced per surface, a store seam through the layer / capture / inspector, per-composite
  commit routing, and storage in `CompositeInternalSnapshot`. Reopen only on the author's word.
- **H7 Common free time** (author 2026-09-06: wait until Solenoid can connect to a person's calendar;
  TaskNotes might be the bridge — "could be good"). Spec stays in `archive/1.4-plan.md` § H7.
- **1.4 walk deferrals, 2026-09-06** (the author: "defer for later" / "defer"; plan sections in
  `archive/1.4-plan.md` stay the spec): **D9** AI palette re-enable + verification tail; **D10**
  document-level FC defaults; **E1** composite aliasing / hidden-port promotion UI (the model
  half is what the 2.0 pack-node shape needs — build it there); **E3** Materials & Mechanical pack
  content; **F1** obstacle-avoiding
  "routed" cable shape (LGPL question still open); **F2** traveling-cable flow pulse as meaning;
  **F3** moveable / hideable toolbar chrome; **F4** top-bar art slot (needs art). Reopen on the
  author's word only.
- **Per-card CSS conversion, step 2** (1.4-plan D8; author 2026-09-04c: "don't touch sockets,
  otherwise defer"). The socket-dot ring stays a DOM element; the badge / lock / divider steps are
  parked with it. Census in `scripts/card-css-census.mjs`.
- **Cube popup format + unit row** (1.4-plan D7; author 2026-09-04c: defer — "questioning whether cube
  columns should actually be typed"). Open call for the author: typed `CubeColumn` stays or goes;
  nothing builds on it until then.
- **iFrame / embed node** (1.4-plan C4; author 2026-09-04c: deferred, not ruled out). Needs a CSP
  loosening; with 2.0's shared documents an embedded page is a phishing surface — that is the
  question to answer before any build.
- **λ view-as on the Computed Column card** (1.4-plan B4; author 2026-09-04c: "defer, I may need that
  later"). A declared result kind for an inline formula; today the popup's column format row
  covers the date-serial case.
- **Dependency-cone hover brush** (1.4-plan A4; author 2026-09-04c: out). The isolate cone walk
  is the mechanism if it returns.
- **Mute / bypass a node** (1.4-plan A2; author 2026-09-04c: out). Pass-through needs the
  lattice rules for mismatched in/out types; the plan section stays the spec.
- **Pin a node's output** (1.4-plan A1; author 2026-09-04c: "out for now, defer"). The plan section
  stays the spec if it returns; the engine hook (`invalidate` stops at pins, both passes agree) is
  the one real change.
- **Image as a real FrameColType** (author proposal with the Record node, 2026-08-18;
  evaluated and deferred). A first-class `image` column touches every layer that switches on
  `FrameColType` — the core's verbs and the verb corpus, CSV read/write, coercion,
  socket coloring, the popup editor — for a payload no verb can compute on. What the
  proposal was FOR (a picture rendering inside a Record box) shipped without it:
  `recordImageSrc` detects `data:image/` and image-extension URLs in plain STRING cells at
  the display layer. Reopen only if images need to behave differently from strings inside
  the ENGINE (e.g. an attachment store bundling frame images the way the Image node bundles
  its file — 2.0's cloud assets, `v2.0/21-collaboration.md`, would be that trigger); the
  next cheap slice would be the same detection in `TablePopup` cells. The same blast-radius
  argument is why 1.4's categorical columns (B2) ship as sugar, not a type.
- **Data Feed widening** — real symbol-search picker + more providers (shipped baseline:
  FRED keyless / Alpha Vantage keyed). Stays Excel STOCKHISTORY scope — no crypto/FX/
  real-time/options/fundamentals (FX itself is the widget-node call, `archive/1.4-plan.md` C1).
  Reopen on a user ask. (`archive/1.4-plan.md` C3 HOLD.)
- **Distribution accuracy widening** — representative-point validation only today; widen if
  accuracy is ever in doubt.
- **Pack variant-switch reconciles the socket set** — a variant dropdown would add/remove
  sockets like Cast/read-as do. (The existing custom nodes all keep fixed sockets across
  their dropdowns, deliberately — nothing waits on this; the Materials & Mechanical pack,
  `archive/1.4-plan.md` E3, uses fixed sockets.)
- **MMULT dimension algebra** — only if a dimensioned-linear-algebra use case ever appears;
  documented-strip is the deliberate stance (unitGranularity).
- **Provenance Tier 2 — on-demand "why is this?" walk** — backward-derivation trace for any
  value (Tier 1, error origin + fly-to-source, shipped in `errorValue.ts`). Idea salvaged
  from the archived provenance bundle. 1.4's pin (A1, "a pinned value is a labeled literal")
  and the dependency-cone brush (A4) are the closest planned relatives.
- **Inside-solve stale dot is uniform** — after an INSIDE Solve the dot reads green though
  the held result is seed-based; distinguishing needs a drill-state signal in the compute
  layer (couples `data()` to `compositeEditorStore`). Left simple on purpose; revisit only
  if it reads as misleading (1.4's A0 badge vocabulary is where a "held" state would go).
- **Obsidian follow-ups**: auto-reload on file change and the `![[Note]]` transclusion-vs-
  inline write switch are items E and "Not doing" of `v2.0/24-obsidian-vault.md` (the vault
  bundle); they stay parked until that bundle gets an author pick.
- **Group-by-into-nesting / a top-edge "grid" Build Cube** — considered-and-dropped ideas
  the cube doc keeps on the table; add only on demand.
- **Two-axis board (swimlanes)** — Airtable's kanban lacks it; a differentiator if the board
  ever grows. The one-axis lanes landed (a Record Board's `lanes` and `wrap`, 2026-12-01); a second axis reopens on a
  real board that needs it.

- **Loan / annuity term solver** — Allocator-family (parked same sweep). principal + rate +
  payment → months to payoff (closed-form log), the inverse of an amortization; or the payment
  for a given term. Small — likely a formula or a composite run mode (A6), not its own node;
  its amortization kernel overlaps Track H's **H1 Payoff Planner**, so build it there if at all.
- **Choppy zoom BAND (parked by the author 2026-08-25: "something we've been chasing our
  tail on massively").** An interior range of camera scales zooms choppier than both
  extremes; not pinned to a `k` range. The full record — what is ruled out (gesture-exit
  settle, element count, the HIC mip curve) and the untried T1–T8 plan — moved verbatim to
  `archive/dev-notes-history.md` (sweep 2026-08-25). Reopens only on the author's say-so,
  and then starts at T1/T2 (pin `k`, trace inside vs outside the band), nothing built before.

- **AppImage (author 2026-11-11: "drop AppImage support unless requested").** Releases ship the Windows exe and the
  .deb; the AppImage (92 MB to the .deb's 18, as it carries WebKitGTK) is out of `desktop-build.yml`. Reopens when a
  user asks: add `appimage` back to `--bundles`, the upload and the release files. The catalog listing it would then
  allow (AppImage/appimage.github.io#9072) waits on Tauri's AppRun mode fix (tauri-apps/tauri#16155) and an asset
  named `solenoid-<v>-x86_64.AppImage` (the catalog rejects "linux" in the name).

## Parked features (revisit only if the trigger returns)

- **`IMDIV("1","0")` is no error** (author 2026-12-30: "mark it for later in the backlog. those seem minor and not important at the moment"). (run 2026-12-30, off IronCalc 0.10's fixes): IMDIV by 0, IMCSC, IMCSCH and IMCOT of 0,
  `IMEXP("800")`, `IMTAN("1000i")`, `IMPOWER("1E200",2)` and `IMPRODUCT("1E200","1E200")` answer a complex number of
  infinities or NaN, so ISERROR is FALSE and IFERROR passes it on; `IMPOWER("0",-1)` answers 0. IronCalc reports Excel's `#NUM!` for the
  three at 0. Lean: `#DIV/0!` for a division by 0, else `#OVERFLOW!` or `#DOMAIN!`, as `EXP(1000)` and IMLN of 0 already do (`fns_complex.rs`).
- **PMT, PV, FV, NPER, IPMT and PPMT lose digits near a rate of 0** (author 2026-12-30: "mark it for later in the backlog. those seem minor and not important at the moment"). (run 2026-12-30): over 360 periods on 100,000, PMT at a rate of
  1E-9 is right to 7 digits, at 1E-13 it is -277.99998 for -277.77778, at 1E-15 it is -250.2, and at 1E-16 it is
  `#DOMAIN!`. No real loan has such a rate; a solver or a rate worked out by subtraction can. `log1p` and `expm1` in `fx_pmt` and
  its kin (`excel_functions.rs`) fix it and move ordinary answers only past the 10th digit or so (not measured).
- **Functions for visual and sample tables** (author 2026-12-29: "all decent ideas ... backlog these for later"; brainstormed, none
  signed off, every name but BADGE a placeholder). Reopen when the author picks some. The start was the crew sample's Photo
  column (`demo-vault/Data/crew.csv`, `products.csv`): 600 characters of base64 a row for initials on a color. A picture
  function returns a `data:image/svg+xml` string as `SPARKLINE` does ([[formula-functions#Lists]]), which a table cell and a
  card's Image slot already draw. Each one also needs its card ([[D73]] nodeCoversFormula).
  - *Settled so far:* `BADGE(x, [color])` is "probably the route": initials of a name, or an emoji, on a colored tile, the
    color grown from the text when left out, from the active palette. No icon set is bundled; emoji and Unicode do that job. The
    author wants functions, not automatic card behavior (an emoji column read as the picture, initials drawn unasked) or a
    sample-table maker.
  - *Pictures in a cell:* `BULLET(value, target, [max])`, a bar with a target tick; `STACKBAR(list)`, one bar split into shares;
    `SPAN(start, end, from, to)`, a row's dates in the whole range; `STRIP(list, x)`, where this row falls among all of them;
    `CHANGE(now, before)`, an arrow and percent, green or red (TREND is taken); `RING(share)`; `HEATSTRIP(list)`; `QR(text)`;
    `BARCODE(text)`; `PATTERN(text)`, a pattern grown from any text.
  - *Colors:* `COLORFOR(text)`, one color per text, to feed the rest; `INKFOR(color)`, black or white, whichever reads on it;
    `COLORMIX(a, b, share)`.
  - *Words:* `PLURAL(n, word)`, "1 order" and "3 orders"; `AGO(date)`, "3 days ago".
  - *Sample data, the same answer for the same seed:* `FAKE(kind, seed)`, a name, city, company, product or email from small
    bundled lists; `RANDFOR(seed, low, high)`; `RANDWALK(count, seed)`, a believable series to chart; `LOREM(words, seed)`.
  - *The first picks offered:* BADGE, COLORFOR, BULLET, STACKBAR, FAKE. The number column's Bar and Tint marks already cover
    much of HEATSTRIP and COLORMIX. Keep the word lists small: engine size is what took the Worldbuilding pack out.

- **A Software Factory pack:** Toroid's areas and process chains ([the playbook](../playbook/README.md)) as cards, so a chain is laid
  out on the canvas and a broken one (a Decide with no Search before it) is an error. The author, 2026-12-28: "might be nice
  for the future". Reopen on the author's word.

- **Known leads parked by the author (2026-10-05):**
  - *Desktop window close:* Linux verified 2026-11-06 (develop `2d1eeaa83`): the app's own close button closes the window
    and a draft typed but not committed survives the relaunch. Windows (overlay title bar, Alt+F4) still unverified.
  - *Sketch sample aliasing:* the stride sample `floor(i × total / n)` (frame-model.md § Sketch mode, the core's
    `sample_frame`) aliases on periodic data; a fixed-seed well-mixed sample would fix it. *Sketch Run*
    (`withExactPass`) leaves the canvas on exact values until the next edit, and the table popup's Copy/Export CSV
    export the sampled table it shows.
  - *Pack follow-ups:* inputs in units with no unit id (coulomb, farad, henry, tesla, weber, mAh, years, bpm) stay
    undeclared and results come back bare (`docs/queue/engine.md` § Units and formatting, preset units); Forecast (ETS) needs a confidence
    socket (D73); FORECAST.ETS ignores `data_completion` and `aggregation`; DECOMPOSE, FUZZYMATCH, RANDDIST,
    SHARPE/SORTINO and REGEX case options unchecked against their cards; Antoine has no per-substance range check.
  - *Node showcase* (`flow/StaticFlowStage.tsx`): a hand-built React Flow surface beside `FlowSurface`'s `locked` +
    `staticView` mode ([[B3]] sameNodeEverywhere), unverified that the showcase runs on FlowSurface unchanged; its type
    switch may race (`NodeShowcase.tsx`: a cancelled run's `addNode` landing after the next `clear()`).
- **Matrix format precedence** (author 2026-10-05: deferred). The matrix popup's own format pick wins over a
  Format Controller wired to the same card, as a Frame column's own pick does (`resolveMatrixAnnotation`, pinned in
  `valueDisplayAnnotation.test.ts`); the reverse is defensible.
- **Vault Folder vs Write Properties collection lookup** (author 2026-10-05: no call yet). Vault Folder finds mdbase
  collections only at or below the folder it reads, while Write Properties walks up to the vault root; one rule should
  serve both.
- **TYPE with Solenoid's own answers** (author 2026-10-05: keep TYPE, deferred). TYPE answers Excel's codes (16 for an
  error, 64 for a list); what is parked is a code for each kind Excel has no number for (blank, LAMBDA, complex, unit
  value, frame), after which N, T and ERROR.TYPE leave `EXCEL_GAP`'s `oos` rows.
- **Array constants and nested arrays in formulas** (author 2026-09-26: "let's defer in-array constants indefinitely
  until Excel nested syntax reaches stable channel"; author 2026-09-24: take Excel's syntax). Excel's Beta
  Channel (Insider post 2026-09-24) lets a cell hold an array: braces nest (`={{1,2,3};{4,5,6}}`),
  TEXTSPLIT over a column answers one array per row, and FLATTEN, HAS, HASANY and HASALL arrive.
  Flat constants included: `{1,2,3}` a list, `{1;2;3}` a one-column table ([[D85]]), `{1,2;3,4}`
  a matrix, literal-only as Excel, ragged rows and `{}` errors. Nesting needs [[C15]]
  matricesInFormulas and `tree/specs/values/value-semantics.md` revised first (a new nesting
  scheme reopens the bare-array ambiguity) and a ruling on how a nested value meets a Cube's
  list cells. The functions go onto existing kernels ([[C17]] shareImpl): FLATTEN on Unnest's
  list path (`unnestCube`), HAS on Is In, HASANY/HASALL on Sets (`applySetOp`). The braces syntax
  hint in `excelFormula.ts` stays until then.
  It comes as Excel's Compatibility Version 3 (2026-12-29: Beta only, "behavior may change", no date), so
  [[B16]] oneFormulaSurface asks for its answers once it is in the stable channel. What Microsoft says will move: a formula
  that made an array of arrays answered `#CALC!` or a cut-down result and will answer the whole thing. Here that is every
  `#SHAPE!` for a list where one value was due: TEXTSPLIT over a list, and MAP, BYROW, BYCOL, SCAN and MAKEARRAY whose
  LAMBDA answers a list. Signatures: `FLATTEN(array, [pad_value], [levels])`, `HAS(array, value)`, `HASANY(array, values)`,
  `HASALL(array, values)`. Microsoft lists no other function that changes, but says "some existing formulas return
  different results", so reread its Compatibility Versions page (it stops at Version 2 today) before building.
- **UI-scale toggle (Default / Larger)** — subsumes all per-panel resize asks; don't build
  per-panel resize. **Moveable / resizable / hideable toolbar chrome** is the same
  customization slice (`archive/1.4-plan.md` F3 HOLD; `tree/specs/canvas/layout-chrome.md` shows the cost).
- **Cable collision avoidance** — two toggles on top of the chosen cable shape: **avoid nodes**
  (cables route around card boxes instead of cutting through; ELK or a smart-edge router) and
  **avoid cables** (cables sharing a direction run parallel and split late; an unavoidable crossing
  draws a small bridge hop, the schematic convention). Straight + avoid nodes reads as a circuit
  board, spline + avoid cables as data flowing side by side. Follow-up: per-cable shape and
  avoidance overrides (shape is graph-wide today). Superseded by the obstacle-router shape if the
  author accepts its license (`archive/1.4-plan.md` F1); delete this entry when F1 lands.
- **Grid system** — spec: `archive/grid-system.md`.
- **Floor-plan bridge (author 2026-09-03, "chew on it"; ruled: don't build a plan editor, in
  Solenoid or standalone).** The editing experience is the hard part and it is solved and
  free: openPlan3D (github.com/laanlabs/openPlan3D — MIT, three.js, client-side, walls with
  thickness + snapping, doors/windows, ~140 furniture items, plain-JSON save) is the modern
  Sweet Home 3D; SH3D itself (GPL, Java Swing + Java3D, handed to Space Mushrooms 2024-08,
  its JS port is a JSweet transpile) is worth borrowing the DATA MODEL from (walls as
  segments with thickness/height/arc, rooms as polygons, furniture as catalog refs +
  placement, levels), never the code. Two things worth building if the trigger returns:
  (1) an IMPORT node reading an openPlan3D JSON (or an `.sh3d` zip's `Home.xml`) into
  `walls` / `objects` frames — wall length, paint area, flooring cost then fall out as
  ordinary downstream nodes; (2) a **Floor Plan figure** on the chart socket — `walls`
  (x1,y1,x2,y2,thickness,height) + `objects` (type,x,y,w,d,h,rotation,label) frames in,
  an isometric extrusion out, reusing Surface's yaw/pitch camera + painter's algorithm
  (`SurfaceView.tsx`); NO openings, NO drawing on the canvas — each of those turns the node
  into a project. Trigger: the author has an actual plan to quantify.
- **`content-visibility: auto` on node roots — ruled out** while socket positions are
  measured from live DOM geometry (off-screen subtrees don't compute descendant layout →
  cable endpoints jump at the viewport edge). Headless card metrics (`v2.0/22`, step 1)
  would lift that objection — re-evaluate after it, before virtualization.
- **Arranging, what is left** (author 2026-12-01: "fine for now"). Snapped boxes show nothing at rest; a mark on a
  shared edge would say which neighbors move together. The board-edge band (14 px into each item of the board) wins over
  a stack drop aimed at a box's bottom edge in that item. A slow height drag on snapped boxes flashed its handle; the
  fix (no hover lighting mid-drag, smooth per-frame edge scrolling) is unconfirmed with a real mouse.
  *Parked: the author, 2026-12-01, "fine for now". Reopen on the author's word (`Chain: triage`, 2026-12-28).*
- **The formula highlighter paints a called λ socket (`λ1(`) as an unknown function** (`identClass`,
  formulaSyntax.ts). No surface shows it today (the popup's formula field is a plain input); fix it the day a
  highlighted editor edits a Frame Input column formula.
  *Parked by its own trigger: the day a highlighted editor edits a Frame Input column formula (`Chain: triage`, 2026-12-28).*
- **Array literals** (`{1, 2, 3}`, Excel's) don't parse in a formula, so a list argument's empty slot can't fall back to a typed list (`p7-walk.md` § Open).
  *Parked: the author, 2026-09-26, "let's defer in-array constants indefinitely until Excel nested syntax reaches stable channel". Same as Array constants and nested arrays, above (`Chain: triage`, 2026-12-28).*
- **A list read as a column** (the author, 2026-09-26): if TAKE/DROP ever need to count a list's items as rows,
  that is a toggle on the card plus a formula argument, never an exception in [[D85]] columnsStayColumns.
  *Parked by its own trigger: TAKE or DROP needing to count a list's items as rows (`Chain: triage`, 2026-12-28).*
- **Probe a first-time-empty answer for its type** (parked; reopen if wildcards staying untyped until a result arrives feels bad): when an output that has never carried a value answers empty, run the card once on one sample value per wired input's family and type the socket from that, in place of the source's declared type ([[socket-lattice#Requirements]]).
  *Parked by its own words (`Chain: triage`, 2026-12-28).*
- **Knap for dynamic write paths / content** (author, parked): use Knap to template a Write to
  Obsidian `path` or the written body from wired values — the successor to the removed `{{date}}`
  grammar, now that `path` is a plain wireable string.
  *Parked by the author, as the item says. Reopen on the author's word (`Chain: triage`, 2026-12-28).*
- **Solver balancing wastes below the peak** (offered 2026-12-14, author: not now). Minimax gives no credit under the peak: the service seed balanced by Operator cut the busiest from 738 to 680 drive hours but raised the total 36% (4,193.6 → 5,691.9; OP-07 97 → 577). Two pieces: list each group's total in Constraints (the rows balancing already adds, hidden today), and a second pass holding the peak and minimizing the goal's total.
  *Parked: the author said not now (2026-12-14). Reopen on the author's word (`Chain: triage`, 2026-12-28).*
- **Type Check's ISNULL duplicates its ISBLANK** since ISBLANK tests per cell (2026-11-02); the author kept ISNULL for now. Dropping it breaks saves that use `isnull` ([[B7]] preAlphaBreakFreely) and renames the error table's "detect missing" (`tree/specs/values/error-values.md`).
  *Parked: the author kept ISNULL for now (2026-11-02). Reopen on the author's word (`Chain: triage`, 2026-12-28).*
- **Formal proofs for small kernels with Anneal** (google/anneal, read 2026-12-10; alpha, "a useful oracle for program bugginess" but not yet for correctness): Lean 4 specs and proofs checked against the Rust, `cargo anneal verify` printing what's proven and what's assumed. Its main target, `unsafe`, doesn't apply (every crate is `#![forbid(unsafe_code)]`); its other use, proving a function right for every input, does. Not for the formula core at large (hand-written proofs out of line, rebroken by every body change; the conformance suite covers that ground far cheaper). Worth trying on a small, stable kernel whose silent bug would poison many answers: the date affine math first (`date_serial.rs`, serial ↔ civil date across 01-Jan-0001 onward, without Excel's fictitious 29-Feb-1900; `tree/specs/values/date-values.md`), then unit conversion and rounding. An experiment for `bleeding-edge` once Anneal leaves alpha (author agreed 2026-12-10), and behind the outside references: the author would rather the project be proven by others' answers (Excel's own outputs, the function workbooks' round trip, reference calendars) than by proofs it writes for itself, since a Lean spec is still Solenoid's own claim.
  *Parked by its own trigger, Anneal leaving alpha, which the author agreed to on 2026-12-10 (`Chain: triage`, 2026-12-28).*
- **Updates carry no signature of our own** (`../tree/specs/platform/desktop-updates.md` § Putting it in place): a signing key once the app has users beyond the author.
  *Parked by its own trigger: the first users beyond the author (`Chain: triage`, 2026-12-28).*
- **Public changelog page (parked, author wants it later).** Would live at `/changelog` off
  `docs/release-notes-features.md` + the What's New slides. Deferred so it does not just mirror
  GitHub Releases; revisit when there is a reason it earns its own surface.
  *Parked by the author, as the item says. Reopen when the page has a reason of its own (`Chain: triage`, 2026-12-28).*
