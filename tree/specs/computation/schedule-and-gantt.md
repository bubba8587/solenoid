---
aliases: ["Schedule and Gantt"]
tags: [spec, computation]
---
<!-- [[C70]] oneScheduleRule, [[C69]] ganttPackages, [[C71]] noBarEditing, [[C44]] dateSerials, [[E10]] pickVsAggregateErrors, [[C10]] socketLattice, [[B18]] safeToShare -->

# Spec: Schedule and Gantt

Serves [[C70]] oneScheduleRule and [[C69]] ganttPackages. This spec defines the task plan format, scheduling engine, plan importers, and Gantt chart rendering.

A plan in Solenoid is a Frame of tasks with one row per task (or a Cube when tasks nest), and the schedule is a pure function of that plan. The Schedule node evaluates the plan and appends computed schedule columns, while the Gantt node renders the scheduled plan. The figure never writes back to the plan ([[C71]] noBarEditing), leaving the plan as the single editable source.

- **Files and contracts:** Node classes live in `src/graph/nodes/schedule.ts` and `src/graph/nodes/gantt.ts`, Rust node bodies live in `crates/solenoid-core/src/nodes/sched.rs` (`schedule_card` translates the tasks cube into the engine model and appends computed columns; `gantt_payload` builds the chart payload) atop `crates/solenoid-schedule` (scheduling engine and file readers), and plan file importing lives in `src/graph/planImport.ts` via `crates/solenoid-core/src/plan_files.rs` (invoked by Local File in `nodes/connection.ts`). The three separately publishable packages from [[C69]] ganttPackages document their own contracts in `crates/solenoid-schedule/README.md` (passes, calendar, file formats), `packages/gantt-layout/README.md` (payload fields and layout), and `packages/gantt-react/README.md` (figure component and options). The Gantt node's figure integration, option defaults, popup, and export behavior are documented in [[chart-figures]].
- **Packaging and licensing:** The app imports these three packages through `tsconfig.json` paths and Vite/Vitest aliases with no extra install step, leaving `npm ci` and the desktop build unchanged. Each package carries its own `package.json` and LICENSE ([[C69]] ganttPackages), excludes GPL, EPL, and commercial code, and records studied references in its README. Isolating them keeps their licensing clean for standalone publication because no permissively licensed scheduling engine was available to adopt.

## The tasks cube

A plan is a Cube keyed by unique task names matched trimmed and case-insensitively. Numeric IDs are omitted because they collide with row numbers and break under Sort or Filter ([[#Link grammar stays at the border]]). A Frame wired into the `tasks` socket widens automatically to a Cube ([[socket-lattice]]).

Columns match case-insensitively by name, with the first matching alias in each row winning:

| Column (aliases) | Read as | Meaning |
|---|---|---|
| Task (`name`, `title`; else the first text column) | text | Task name. Required, unique, and never blank. |
| Duration (`days`; else, when no Work column exists, the first non-date numeric or unit-bearing column not listed elsewhere in this table) | number | Duration in working days, where blank or 0 marks a milestone. Time-unit values convert via the task's hours per day (its Hours cell or the project default); non-time units error. A parent row's Duration is ignored because it rolls up from children. |
| Predecessors (`predecessor`, `after`, `depends on`, `blockedby`, `blocked by`) | list, text, or nested Frame | Tasks that precede this task. See [Predecessors](#predecessors). |
| Tasks (`children`, `subtasks`, `steps`; else a column of nested Frames containing a Task column) | nested Frame | Child rows forming the task hierarchy. See [Hierarchy](#hierarchy). |
| Start | date, optional | Earliest allowed start date (floor). |
| Finish (`end`) | date, optional | Target finish ceiling that caps the late finish; an unreachable ceiling produces negative float without shifting dates. |
| Deadline (`due`) | date, optional | Advisory deadline that caps late dates and flags the task late without moving it. |
| Manual (`pinned`) | logical, optional | Pins Start and Finish (using Start plus Duration when Finish is blank) and ignores predecessors while still driving successors. |
| Complete (`% complete`, `percent complete`, `done`, `progress`) | number, optional | Completion percentage from 0 to 100 shown as bar fill and used with a status date to schedule remaining work. A boolean checkbox interprets TRUE as 100 and FALSE as 0; other non-numbers default to 0. |
| Project (`section`, `group`) | text, optional | Grouping label that emits one Mermaid `section` and one Gantt band per distinct value. |
| ALAP (`as late as possible`, `late as possible`) | logical, optional | Schedules the task at its late start. |
| Actual start (`started`, `started on`) | date, optional | Actual start date that pins the early start. |
| Elapsed | logical, optional | Counts Duration in calendar days rather than working days. |
| Work (`effort`, `work (h)`, `hours of work`) and Units (`assignment`, `fte`) | number, optional | When Duration is blank, derives duration as Work ÷ (Units × the task's hours per day) days. Units defaults to 1 with a minimum of 0.01. |
| Weekend (`weekend code`), Hours (`hours per day`), Holidays (`days off`) | number, number, date list | Per-task calendar overrides layered over the project calendar. A Weekend code outside the `WORKDAY.INTL` table returns `#VALUE!` naming the task. |
| Active (`included`) | logical, optional | When explicitly false, excludes the row from scheduling and leaves its computed cells blank. |
| Repeat (`occurrences`, `times`) and Every (`every (days)`, `interval`, `period`) | number, optional | Expands a childless row with Repeat above 1 into a parent of `<Task> 1`, `<Task> 2`, and so on, spaced by Every calendar days (default 7). The first occurrence inherits the row's predecessors; Repeat above 1,000 returns `#OVERFLOW!` naming the cap. |
| Any other column (color, notes, url, resource names) | passthrough | Ignored by the scheduling engine and preserved in the output. |

Logical cells evaluate true for `true`, any nonzero number, or the text `true`, `yes`, `y`, `1`, or `on` (`read_logical` in `nodes/sched.rs`, also used by the Gantt node for Summary, Critical, Late, and Manual columns). Date cells accept serial numbers or unambiguous date text; ambiguous or unparseable text produces an error.

### Predecessors

A Predecessors cell accepts one of three shapes:

```mermaid
mindmap
  root(("a Predecessors cell"))
    ["a list of task names"]
      ["each a finish-to-start<br>(FS) link, lag 0"]
    ["text"]
      ["one task name, FS, lag 0"]
    ["a nested table"]
      ["Predecessor: the name"]
      ["Type: FS, SS, FF or SF"]
      ["Lag: working days,<br>negative for a lead"]
      ["Elapsed: count calendar days"]
```

1. **A list of task names:** Each entry creates a finish-to-start (`FS`) link with lag 0, matching the TaskNotes `blockedBy` shape.
2. **Text:** The entire string names a single predecessor task with `FS` and lag 0, supporting flat Frames that cannot hold list cells.
3. **A nested Frame:** The nested Frame contains a Predecessor (or Task) column plus optional Type (`link`, `kind`), Lag (`lead`, `offset`), and Elapsed columns. Type is `FS`, `SS`, `FF`, or `SF` (default `FS`); Lag counts working days on the successor's calendar (negative for a lead) or calendar days when Elapsed is true. An unknown type or non-numeric lag returns an error naming the task.

- **No in-cell link grammar:** Predecessor cells never parse shorthand strings like `3FS+2d`. Shorthand link syntax exists only at the import boundary where row numbers resolve to task names ([[#Link grammar stays at the border]]).
- **Flat `links` socket:** The Schedule node's `links` socket accepts dependencies as a flat Frame with one link per row: Successor (`task`, `to`), Predecessor (`predecessors`, `from`, `after`, `depends on`), and optional Type (`link`, `kind`) and Lag (`lead`, `offset`) columns. Rows with a blank successor or predecessor are skipped. These links merge into each task's Predecessors in the output Cube (adding a Predecessors column if absent) so downstream Gantt nodes draw them. A missing Successor or Predecessor column, unknown successor name, unknown link type, or non-numeric lag produces an error.
- **Uniform Predecessors column shape:** The flat link shape matches both `Unnest` on Predecessors and external import/export formats. To keep `Unnest` consistent across rows, the Schedule node writes each Predecessors column in a single uniform type (`predecessor_column` in `nodes/sched.rs`, mirrored by `predecessorColumn` in `planImport.ts`): lists of names when every link is plain `FS` with lag 0, or a nested Frame in every row otherwise, using `Predecessor` as the column name so unnesting yields `Task`, `Predecessor`, `Type`, and `Lag`.

### Hierarchy

Hierarchy is represented purely by nesting. A parent row holds its children in a nested Frame to any depth, edited directly in Cube Input via breadcrumb drill-in and `Add Column`.

```mermaid
flowchart LR
    plan["the plan: a Cube"] --> row["a parent row"]
    row --> kids["its Tasks cell:<br>a nested table of children"]
    kids --> grand["a child's own Tasks cell:<br>any depth"]
    grand -.->|"dates roll up"| row
    link["a link to the parent"] -.->|"applies to every<br>leaf beneath it"| grand
```

- **Flattening and rollup:** The scheduling engine flattens the Cube to build the dependency graph. A parent's dates roll up from its children, a link targeting a parent applies to every leaf beneath it, and globally unique names allow cross-subtree dependencies.
- **No flat hierarchy metadata:** Plans omit `parent_id`, indent level, `1.2.3` WBS, and `order` columns. Import formats such as MSPDI `OutlineLevel` and XER PROJWBS convert into nesting in one pass, and row order itself defines display order (reordered with Sort).
- **Portfolios:** A portfolio is a Cube of projects with one row per project and nested task Frames. Because By-Row Composite mode iterates Cube rows (`byRowValues`), a portfolio can be scheduled one project at a time.

**Tests:** `scheduleCpm.test.ts` verifies single-name text predecessors (unsplit, trimmed, case-insensitive, blank as none), nested typed/lagged predecessor Frames and WBS nesting, uniform Frame promotion when mixing plain and typed links so Unnest succeeds, flat Links Frame merging and unknown-successor `#VALUE!` errors, and round-tripping through Unnest back into `links`.

## The Schedule node

The Schedule node appears in the Add menu's Plan category.

| Input | Type | Default and meaning |
|---|---|---|
| `tasks` | cube | Input tasks Cube. Any input object that is not a Cube after coercion sets every output to null. |
| `links` | frame | Optional flat Frame of dependencies merged into Predecessors. |
| `start` | date | Project start date. When unwired, defaults to today's local date (`TODAY` on the call's clock); a wired non-finite value sets every output to null. |
| `holidays` | date list | Non-working dates skipped alongside weekends in Working days mode (typically fed by the Holidays node). |
| `weekend_code` | setting, no socket | Excel `WORKDAY.INTL` code (`1` for Saturday and Sunday by default, `2` for Sunday and Monday, `11`–`17` for single days off). Picked by name from `WeekendPick.tsx` ("Sat and Sun", "Sun only", …) and persisted in `literals`; weekends are a node setting rather than a wired input ([[C26]] opArgDistinct), listed in `savedFields` on Schedule, Gantt, and Earned Value. |
| `status` | date | Status date after which remaining work on started tasks is scheduled. When unwired, Complete only fills progress bars. |
| `hours` | number | Working hours per day (default `8`; values of `0` or less fall back to `8`). Converts hour durations and Work, and sets the daily working window in Minutes mode starting at 08:00 (shifting earlier for days longer than 16 hours so the day ends at midnight). |

```mermaid
flowchart LR
    tasks["tasks: the plan cube"] --> s["Schedule"]
    links["links: flat<br>dependencies"] --> s
    cal["start, holidays,<br>weekend_code, hours"] --> s
    st["status: the status date"] --> s
    s --> cube["cube: the plan plus<br>computed columns"]
    s --> fin["finish: the project finish"]
    s --> diag["diagnostics: one<br>row per finding"]
    s --> gantt["gantt: Mermaid source"]
    s --> mspdi["mspdi: Microsoft Project XML"]
```

- **Shared calendar convention:** Calendars are neither a separate socket type nor a separate node. The Schedule node uses the same `weekend_code` and `holidays` convention as the Workdays node; Workdays keeps a socket for its code to match the Excel formula, while Schedule, Gantt, and Earned Value select theirs by name. The standalone scheduling crate carries a matching copy of the code table (`weekend_days` in `crates/solenoid-schedule/src/calendar.rs`) alongside the core's `date_ops.rs`. Schedule, Gantt, and Earned Value reject invalid codes with Workdays' `#VALUE!` before invoking the scheduler, so the engine's Saturday-and-Sunday fallback is never triggered from a node.
- **AI palette contracts:** Because Cube inputs lack a `frameHints` mechanism, the `tasks` socket documentation carries the column contract for the AI palette, while the `links` socket provides a `frameHints` example.

The Schedule node persists four configuration options:

| Option | Values | Meaning |
|---|---|---|
| Mode | Working days (default), Calendar days | Controls whether durations skip weekends and holidays or count every calendar day. |
| Precision | Days (default), Minutes | Selects day-level or minute-level scheduling. See [Dates and precision](#dates-and-precision). |
| Critical | One path (default), Every path, Longest path | One path measures float against project finish; Every path treats every successorless task as its own endpoint (Microsoft Project's multiple critical paths); Longest path marks the driving chain ending at project finish regardless of float (Primavera's definition). |
| Progress | Split the rest (default), Move the whole | With a status date, either keeps completed work in place and schedules remaining work as a second segment after the status date, or moves the entire task. |

The Schedule node produces five outputs:

| Output | Type | Meaning |
|---|---|---|
| `cube` | cube | Input Cube augmented with computed schedule columns. |
| `finish` | date | Computed project finish date. |
| `diagnostics` | frame | One row per finding with columns Check, Task, and Detail (shape declared statically via `frameShape`). |
| `gantt` | string | Mermaid `gantt` source for native rendering in Obsidian. |
| `mspdi` | string | Microsoft Project XML output suitable for a writer node. |

### The one rule

```mermaid
mindmap
  root(("one rule per column"))
    ["Start: a floor,<br>no earlier than"]
    ["Finish: a ceiling,<br>caps the late finish"]
    ["Deadline: a flag,<br>never moves the task"]
    ["Manual: a pin,<br>ignores predecessors"]
```

Every evaluation recomputes the entire schedule from the plan, and four visible columns carry one rule each ([[C70]] oneScheduleRule): Start acts as a floor, Finish acts as a ceiling, Deadline acts as a flag, and Manual acts as a pin. Gaps between tasks are modeled as lags on dependency links. There are no constraint-type columns, per-task scheduling modes, or project-wide shift switches; the exact scheduling passes are documented in the scheduling crate's README.

### Computed columns

The Schedule node always outputs a Cube even when the input object is a Frame ([[C10]] socketLattice). Computed columns append after input columns at every nesting level:

| Column | Type | Meaning |
|---|---|---|
| Start, Finish | date | Scheduled dates replacing input Start and Finish columns. A typed Start that took effect matches the typed value, and Finish is inclusive. |
| Float | number | Total float in working days indicating slip that preserves project finish; negative when predecessors cannot satisfy a Finish ceiling or Deadline. |
| Critical | logical | Indicates whether the task lies on the critical path under the selected Critical option. |
| Free Float | number | Slip in working days that delays no successor. |
| Early Start, Early Finish, Late Start, Late Finish | date | Forward-pass and backward-pass schedule dates. |
| Driving | text | Predecessor task name that determined this task's start, or blank when none drove it. |
| Late | logical | True when the task's Finish exceeds its Deadline. |
| Segments | nested Frame | Included only when at least one task splits around the status date, listing each segment's Start and Finish. |
| WBS, Level, Summary | text, number, logical | Included only for nested plans: outline number (`1.2.3`), nesting depth, and whether the row is a parent summary task. |

- **Derived structural updates:** Each parent's Duration cell is replaced with its rolled-up duration (adding a leading Duration column on levels that have parents but lacked one). Rows expanded by Repeat gain a Tasks column holding their generated occurrences. In Minutes mode, all date columns attach a date-time display format.
- **Downstream pickers:** Because `frameShape.ts` does not declare static shapes for Cubes, downstream Computed Column and Get Column pickers populate only after values flow. Running Get Column on a nested Predecessors column returns `#SHAPE!`.

### Errors

Every error raised by the Schedule node writes `#VALUE!` to every output—including `diagnostics`—with a message naming the offending task or row ([[E10]] pickVsAggregateErrors):

- **Structural failures:** Dependency cycles, unknown predecessor names, duplicate task names, unnamed rows, and Links Frames referencing tasks absent from the plan all trigger `#VALUE!`.
- **Row faults:** Negative, non-numeric, or non-time-unit Durations, ambiguous or unparseable dates, unknown link types, and non-numeric lags all trigger `#VALUE!`.
- **Missing required columns:** Plans lacking a Task column (`"Schedule needs a Task column (text) naming each task"`) or lacking all of Duration, Work, and child Tasks columns trigger `#VALUE!`.

Because tasks inside a dependency cycle have no defined start, downstream tasks cannot be scheduled either. Constraint conflicts are never errors; they surface through negative float, the Negative float diagnostic, and the Late flag.

### Diagnostics

Schedule diagnostics implement the DCMA schedule-assessment checks applicable to a task plan under plain names, evaluated across leaf tasks and links:

| Check | When |
|---|---|
| Manual | The task is pinned and ignores its predecessors. |
| No predecessor, No successor | The task (and its ancestors) has no incoming or outgoing link in a multi-leaf plan; excluded for Manual tasks. |
| Held by a typed start | A typed Start constrained the task later than its predecessors required. |
| Negative float | Total float is below 0. |
| High float | Total float exceeds 44 working days. |
| Past deadline | Scheduled Finish exceeds Deadline. |
| Long task | Duration exceeds 44 working days. |
| Should have started, Should have finished, Finished early | With a status date: zero progress on a task starting on or before the status date; an incomplete task finishing before the status date; or a completed task scheduled to finish after the status date. |
| Lead, Lag | A dependency carries a negative or positive lag. |
| Link type | A dependency uses a link type other than `FS`. |
| Broken link | A start floor or manual pin overrode the link so the successor violates it. |

### What is not a node

- **Diagnostics output:** Schedule checks live on the Schedule node's `diagnostics` output rather than a separate node ([[engineering#One declaration per fact]]).
- **Baselines:** A baseline is a second scheduled plan (such as a pasted Frame or Cube Input, or a pinned value) wired into the Gantt node's `baseline` socket, rather than a node stamping wall-clock state inside `data()`.
- **Calendars:** Work calendars are configured through `weekend_code` and `holidays` rather than a dedicated calendar socket type.
- **Predecessors:** Dependencies live directly in the plan's Predecessors column or flat `links` Frame rather than a separate Predecessors node.
- **Plan file I/O:** Reading plan files is a format inside Local File rather than a separate Import Project node, and writing MSPDI XML routes the `mspdi` output into a writer node that runs only when triggered by its Run button ([[B18]] safeToShare).

**Tests:**

- `scheduleCpm.test.ts` tests CPM passes over Cubes (diamonds, mid-task holidays, parallel branch float, closing milestones, concurrent roots, calendar mode, weekend start rollover, blank-duration milestones, named task errors for cycles/unknown predecessors/bad durations/duplicates, Work and Units derivation, inactive rows, `Repeat` cap `#OVERFLOW!`, invalid weekend codes, boolean checkboxes, empty plans, non-duration known columns, Active faults, and per-task Hours).
- `nodes/schedule.test.ts` tests Cube inputs, wired/unwired/blank starts, output consistency, calendar mode, precision, critical path modes, weekend codes, status dates, and serialization round-trips.
- `scheduleCards.test.ts` tests Schedule, Gantt, and Earned Value nodes across their supported column shapes and frozen fixtures.
- `src/tests.rs` (solenoid-schedule) tests the core engine, scheduling rules, Minutes mode, and regressions.

## Import at the border

- **Plan file formats:** Local File reads Microsoft Project XML (MSPDI), GanttProject `.gan`, and Primavera XER files via `planFileToPlan` and emits a tasks Cube on its `plan` socket (`planToCube`). The `frame` output remains blank because a flat Frame cannot represent task nesting or structured links without resorting to link grammar strings ([[#Link grammar stays at the border]]).
- **Smartsheet-style CSVs:** A CSV whose Predecessors column (`predecessor`, `depends on`, `after`) uses row-number link grammar in every populated cell is also converted to a tasks Cube via `csvPlanToCube`, resolving row numbers to task names. Plain CSVs emit a null `plan` and remain ordinary Frames.
- **Cube output conventions:** Tasks whose dependencies are all `FS` with lag 0 receive a list of names, while any typed, lagged, or elapsed link produces a nested Frame of Task, Type, Lag (and Elapsed). Optional columns (Start, Finish, Deadline, Manual, Complete, Actual start, ALAP, Elapsed, Weekend, Hours, Holidays, Project, Tasks) appear only when used by at least one task.
- **Unsupported features:** When an imported file contains features Solenoid does not model, import still succeeds and lists omitted items in `unsupported`, displayed on the card as `"Not carried over: …"`. Nothing is dropped silently or turned into synthetic columns. Per-format mapping rules live in the scheduling crate's README, and the required reporting checklist lives in `docs/v2.0/25-gantt.md` § 3.2.

### Link grammar stays at the border

Inside the scheduling engine, every predecessor is a structured record keyed by task name (`{task, type, lag}`). Shorthand grammar (`3FS+2d`), vendor-specific integer link codes (which differ across MSPDI, `.gan`, and XER), and row numbers or UIDs are parsed at the importer boundary and never stored internally. Each importer parses into that single record shape, and each exporter renders from it. Names survive sorting and filtering whereas row numbers break immediately, and string-encoded cell lists are avoided ([[C70]] oneScheduleRule).

**Reopen if:** Plans ever need dependencies targeting unnamed tasks, which would require minted stable IDs rather than row numbers.

**Tests:**

- `planImport.test.ts` verifies MSPDI import into nested Cubes reproducing the file's scheduled dates, Smartsheet CSV detection vs plain CSVs, and sparse optional columns.
- `files.rs` (solenoid-schedule) tests importers across `tests/corpus/` plus GanttProject and XER fixtures, verifying date reproduction.
- `corePlanReaders.test.ts` pins Rust plan readers against frozen TypeScript outputs (`fixtures/core/plan-readers.json.gz`).

## The Gantt figure

The Gantt node takes a scheduled plan and emits a `chart` object of kind `gantt`. Its sockets (`schedule`, `baseline`, `holidays`, `status`, `options`), column resolution, and title behavior are documented in [[chart-figure-catalog#Gantt]], and its Weekend setting defaults to `1` (Saturday and Sunday). Because the Gantt node performs no date calculations and matches computed columns by name, inserting Filter or Sort between Schedule and Gantt continues to render properly.

### The payload is data

The chart payload carries pure schedule data rather than precomputed pixel geometry: scheduled rows as date serials, links, non-working spans, critical/violated/late flags, hierarchy metadata, and view options. Because a single chart object can render across four different widths (the 240-pixel card, a resizable Display, the expand popup, and a Report column), `gantt-layout` runs inside `ChartFigure` against the measured container width, and headless export runs the same layout at an explicit width.

`gantt_payload` applies the following rules when building the payload:

- **Baselines:** A baseline is a second scheduled plan joined by task name; a baseline input that is not a valid plan draws no ghost bars.
- **Critical and violated links:** A link is marked critical when it is the successor's Driving link and both tasks are Critical. A link is marked violated only when the break is visible on the scheduled dates: on whole-day serials, an `FS` successor starting on its predecessor's finish day violates the link, except for milestones and in Minutes mode; leads are never violated.
- **Calendar shading:** Non-working spans and holidays pad 14 days beyond both ends of the plan so zoomed or padded windows shade accurately, driven by the Gantt node's own `weekend_code` and `holidays`.
- **Precision detection:** The view activates Minutes mode automatically whenever any start or finish serial includes a fractional time of day.
- **View window fallback:** An ambiguous or unparseable `window` bound disables window clipping because `window` is a view option rather than a computed value.

### Where it draws

- **Card preview:** The Gantt card renders only a `[Chart]` chip (matching Record) because a full timeline would be illegible at card width ([[C100]] chartIsAValue).
- **Display, Report, and popup rendering:** The full Gantt figure renders in resizable Display nodes, Report embeds, and the expand popup. Outside the popup, rendering caps at 60 rows (`CANVAS_CAP`) because HTML-in-Canvas rasterization ([[html-in-canvas]]) cannot clone scrolled virtualized children cleanly; the expand popup enables virtualization to scroll thousands of rows smoothly.

### How it draws

- **Layered DOM and SVG structure:** The task tree grid and labels render in HTML with ARIA `treegrid` roles and full keyboard navigation. The timeline layers three SVGs over the content—non-working shading, schedule graphics (bars, milestone diamonds, summary brackets, progress fills, and baseline ghosts), and dependency arrows with wide invisible pointer hit paths. When enabled, a fourth SVG below renders the resource histogram by stacking resource units on working days while excluding non-working days (`payload.nonWorking`) so weekends never appear over-allocated.
- **Canvas input isolation:** The figure root carries `nowheel`, `nodrag`, and `nokeys` so wheel, drag, and keyboard events stay within the figure ([[react-flow-surface-contract]]). `canvasKeyboard.ts` ignores keystrokes originating inside `.nokeys` elements (except F9) so grid navigation never nudges nodes or opens the Add menu.
- **Visual accessibility and code splitting:** Colors follow DESIGN.md, critical bars add a hatch pattern, violated and late bars add dashed or solid outlines alongside color (WCAG 1.4.1), and weekend/holiday shading uses the neutral ramp. The figure ships as a single lazy-loaded chunk (`@solenoid/gantt-react`) loaded via dynamic import.

### Options

View options pass through the `options` string and Chart Builder's `gantt` target using matplotlib-style keys (`zoom`, `tiers`, `fit`, `window`, `collapse`, `critical`, `baseline`, `arrows`, `today`, `status`, `weekends`, `group_by`, `labels`, `week`, `fiscal_start`, and related keys documented in [[chart-figures]] and the `gantt-react` README). These keys are the only persisted view state; interactive zoom, scroll, and expand/collapse adjustments live in ephemeral React state.

### Export

Webpage export and Write to Obsidian serialize charts through registered SVG renderers. Gantt registers `ganttSvg`, a pure payload-to-standalone-SVG renderer at fixed width that also powers the popup's Copy SVG action ([[chart-figures]] § Exports). PDF output relies on browser printing of the exported webpage rather than a custom PDF pipeline.

**Tests:**

- `ganttPayload.test.ts` tests WBS flattening, flags, links, calendar shading, view key parsing, milestone non-violation on predecessor finish days, name-joined baselines, `#VALUE!` errors on dateless plans, invalid weekend codes, and skipping excluded Schedule rows with their subtrees.
- `nodes/gantt.test.ts` tests `gantt` chart object creation, Options title and view key propagation, weekend shading literals, and wired Status lines.
- `ganttBuilder.test.ts` verifies that Chart Builder exposes and round-trips every supported Gantt view key and narrows keys for calendar layout.
- `ganttFilter.test.ts` verifies that popup filtering retains matching tasks along with ancestor summaries and connecting links.
- `packages/gantt-layout/src/*.test.ts` tests layout geometry, calendars, fit calculations, resource histograms, feature flags, serials, and SVG export.
- Frozen Gantt cases live in `fixtures/core/nodes/GanttNode.json.gz` ([[node-bodies#Checks]]).

## The figure never writes

Bar dragging and direct chart editing are omitted by design: all edits happen in the plan ([[C71]] noBarEditing).

- **Architectural boundary:** A chart object is flat JSON traveling over a cable, rendered by a separate node from the plan source, carrying no provenance back to an editable literal—and plans arriving through Filter or Join have no backing literal at all.
- **Editing workflow:** Users edit plans in the Cube Input popup (which supports drill-in levels, commits on Enter or blur, and integrates with snapshot undo), with the Predecessors column replacing bar-to-bar drag linking.
- **Future selection model:** If chart interaction is added later, it will follow the Record node's selection pattern—emitting a selected task name for downstream nodes to consume—without mutating the plan.

## Dates and precision

Dates are zone-less Excel serial numbers with optional fractional days. The engine converts serials to integer working-day or working-minute indices once at the boundary, never compares floating-point serials directly, and never constructs a JavaScript `Date` ([[#Integer serials, never a Date]]), eliminating daylight-saving bugs. MSPDI ISO date-times and `xsd:duration` strings are parsed manually without requiring Temporal.

### Integer serials, never a Date

Both the scheduling engine and Gantt layout operate exclusively on integer day or minute indices derived from serials, converting only at import and display boundaries and never constructing a JavaScript `Date` or comparing raw floating-point serials. Minutes mode uses whole minutes within each day while staying on the serial representation. Unlike Gantt libraries that schedule on `Date` objects and suffer off-by-one-hour daylight-saving defects, integer serial arithmetic eliminates that entire bug class ([[C44]] dateSerials).

**Reopen if:** Time-zone-aware scheduling is required in the future; time zones would then be normalized at the boundary while keeping the engine's integer core intact.

Precision is a whole-schedule engine mode selected on the Schedule node rather than a display-only rounding pass ([[C70]] oneScheduleRule), because rounding only at display time would collapse consecutive tasks onto the same day and look like an overlap. It applies schedule-wide rather than per task ([[#The one rule]]), and any future granularity would be added as another engine mode:

- **Days (default):** Days mode schedules in whole working days. An `FS` link with lag 0 starts the successor on the next working day, and Finish is the task's last inclusive working day so `Finish − Start + 1 = Duration` holds directly on cells (matching `WORKDAY(Start, Duration − 1)` in standard Excel templates).
- **Minutes:** Minutes mode schedules in working intervals of `hours` per day starting at 08:00 (with a lunch hour for days longer than 4 and at most 8 hours), allowing fractional-day durations and same-afternoon `FS` successors.

Finish dates are stored inclusively in cells in both modes, so Get Column returns the exact engine value with no internal-versus-display mismatch. In Minutes mode, a finish at midnight displays on the preceding day so a `00:00` finish on a 24-hour calendar lands on the expected day, and the Gantt figure adds one day when drawing a bar's right edge.

**Tests:** `nodes/schedule.test.ts` verifies that Minutes mode schedules `FS` successors on the same afternoon and attaches datetime formats to date columns, while Days mode formats date columns as date-only.
