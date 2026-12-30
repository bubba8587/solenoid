# App

Items in the app's own TypeScript and styles that leave the Rust alone. Several runs at once, on different cards or surfaces. The lines are in [the playbook](../../playbook/README.md) § Lines; what waits on the
author is in [`needs-author.md`](../needs-author.md).

## Changes from outside the app (found 2026-12-30 by the `tests` chain; the code is a358fc79 and 218b6a95)

Each needs its test with the fix: none is written, since it would be red. A graph below is in the text form, filled in by `fullCard`.

- [ ] **A column's format changed from outside passes the trust check** (security; `changedCards`, `outsideTrust.ts`). It
  compares cards and cables, and a column's format sits in the graph's `frameFormats`, where a unit changes what every card
  after it computes. [[workspace-tree#Trust after a change]] says every card the change can reach asks again. See it: `F: FrameInputNode
  frameText="D,Km\nx,5\ny,6"`, `S: SortFrameNode frame<-F.frame str:column="Km"`, `C: GetColumnNode frame<-S.frame str:name="Km"`,
  `T: ExpressionNode expr="SUM(v)" v<-C.values`; the other version adds only `frameFormats: [{ nodeId: "S", column: "Km",
  ann: { unit: "km", format: "auto" } }]`. T goes from 11 to 11 km and `withTrustOf` marks no card, so a script or a fetch on T
  runs on it under the old permission.
- [ ] **After one Allow or Run, a card that must ask again raises no notice** (`_prompted` in `connectionStore.ts` and
  `scriptGate.ts`, cleared only when a graph loads whole; an outside change now lands by delta). The card does wait. A script shows
  its Run button; a network card says only "Waiting for permission", with Allow in Settings ▸ Data. See it: mark a card
  with `foreignCardStore.set`, `requestNetwork` it, press the notice's Allow, mark and request it again: no notice.
  [[workspace-tree#Trust after a change]] says it asks again; `tree/specs/computation/live-connections.md` § The network gate says the notice shows once per document, so
  one of the two specs changes too.
- [ ] **A merge loses the person's work on a card the other side removed** (`mergeGraphs`, `graphMerge.ts`;
  [[workspace-tree#Changes on both sides]]: "Those cards are kept as the person has them"). In the AI app's folder no one is asked,
  and the notice says "What you had changed yourself stays". From `A: ValueInputNode value="1"`, `B: ArithmeticNode`:
  - The person cables A into B and the other side removes A: the clash names A, and A and the cable are both gone.
  - With `a<-A.value` already on B, the person sets B's `lit:b=5` and the other side removes B: B is kept, its cable from A isn't.
- [ ] **A merge drops a change with no clash** (`graphMerge.ts`; the spec: "one graph with every change of both"):
  - A setting the other side cleared comes back when the person changed something else on the card, since a cleared one is
    left out of the save and `{ ...person.init, ...init }` puts it back: `E: ExpressionNode expr="a+1" varUnits={"a":"km"}`, the person
    sets `label`, the other side takes `varUnits` off.
  - A cable the person added to an input the other side's new operation doesn't have: `S: SeriesNode op="range"`, the person
    cables into `step`, the other side sets `op="linspace"`. The merge holds a cable to no input, which a load drops.
  - A comment or a column format both sides changed is there twice, the comment under one id; a palette both changed is the
    person's, and a comment put on a card the other side removed goes with it. Nothing is said of any.
  - A card only the other side folded, flipped or opened a section of stays as it was.
- [ ] **A Conduit in a file with no `seq` reads as changed by both sides** (`withDefaults` gives it a new number each time
  it is filled in). `save_graph` leaves `seq` out, so the first merge of such a file is a clash on every Conduit in it. See it: merge
  `C: ConduitNode` with itself, each side through `withDefaults`.
- [ ] **A file that can't load costs the oldest undo step when the history is full** (`flowHistory.take`): 80 steps, a
  load that fails, 79 left. [[canvas-interactions#Undo history]] says the step is dropped, nothing more. Small.

## Tidy

- [ ] **A second Tidy can move a group that has a Note on a standoff** (found 2026-12-29, Personal Finance). When the Note
  isn't centered on its group, the solve after the layout (`settleStandoffNetwork`, `FlowCanvas.tsx`) splits the correction
  and shifts the group off the place ELK gave it by half the offset; the next Tidy puts it back. [[auto-arrange-tidy#Cleanup]]
  says a second pass moves nothing. See it: `node scripts/tune-seeds.mjs personal-finance` twice from the committed seed
  moves four groups 1 to 6px on the second run. The cable-lane options didn't cause it: the old ones, started from the new
  layout, move three groups up to 8px. Not checked: why the solve after Autofit leaves the Note off center.

## The decision tree

### Where the code or a spec has moved past a leaf (found 2026-12-02, checking every spec against the tree)

- [ ] **[[D114]] dateIsAKind vs dates held as serials.** A Frame's date column holds numbers and its tag says they are
  dates (`tree/specs/computation/frame-model.md` § The Frame value); a display still decides a number is a date by its socket
  (`nodeOutputElemFamily`, `dateFormatDisplay`, `valueDisplayFormat.ts`, called by CableInspector, PinLayer and
  GroupNode); `tree/specs/values/socket-lattice.md` req. 7, `tree/specs/values/format-model.md` and
  `tree/specs/floors/components.md` still say so. The leaf is ahead of the code.
  *Ready: what's left here is how a display knows a date, which changes no answer; D114 (rank 4, `ratified_by:` empty) says how (`Chain: triage`, 2026-12-28).*
  *Its lookup and Schedule half is in [`needs-author.md`](../needs-author.md) § Answer, The decision tree.*
- [ ] **[[C24]] arraySemantics, errors a figure drops:** a Chart's top-level error draws nothing, Surface swallows `#SHAPE!`.
  *Ready: an error that shows changes no answer; C24 (rank 4, `ratified_by:` empty) says errors aren't dropped. The rest of the item is in [`needs-author.md`](../needs-author.md) § Answer, Formulas and functions (`Chain: triage`, 2026-12-28).*

## Dashboard

- [ ] **On a phone, a table in a row or column with a set height is cut to 140 px and can't scroll** (seen 2026-12-30 at 390x844: box 140, body 481). `.dashboard-box--held`'s `contain: size` (`DashboardOverlay.css`) still holds under 640 px, where the spec has boxes stack at their content's height.
- [ ] **Two boxes of one name in a board's saved text** give the raw "input with key" error on load (found 2026-12-22; the app itself can't make one). Wants the validator's message.
- [ ] **Does Slicer hide a pick its data lost?** Controls did until 2026-12-22 and Slicer matches the same way; not checked.
- [ ] **A chart box's settings gear opens a Chart Builder with no sockets.** Author's design: with a real Chart Builder wired into the chart's Options, the gear edits that builder and locks every slot wired into it; with nothing wired, the gear writes the options straight into the chart's Options field; Dashboards take exceptions to graph rules for this. Found so far: the builder's rows (`ChartBuilderNode.tsx`, `BuilderRows`, `InlineInputs`) edit the node's own literals and already show a wired slot as `↩ Source`, so rendering a real builder's rows in a panel locks for free; outside a canvas a socket is a plain dot (`useFlowSocket` is null), hideable by CSS. A standalone builder needs a commit seam, since every row ends in `processGraph(node.id)` on a node no graph holds: a context `InlineInputs`, `TogglePicks` and `SelectPickRow` read, defaulting to today's call. Its options text comes from the core (`chart_builder`, `nodes/visual.rs`: `k=v` joined by `;`, `xlim=lo,hi` for the axis bounds, no escaping, so a `;` in a title would split it), and the parse back into fields must keep pairs the builder has no field for. Open: what the gear does when Options is wired from something that is not a Chart Builder (read-only, most likely).
- [ ] **Found rebuilding a Development Costs board** (2026-12-01, a temporary rebuild since deleted: Controls,
  KPIs, By month, By phase, a stacked bar and a Top N table, from 480 stand-in transactions). What it took that it
  shouldn't have:
  - A KPI wears its value's unit now (`$13,637,312.17` from a dollar column), but a Millions scale is still a Format
    Controller per tile. A board or a Controls-style shared format would save five cards on a five-tile row.
  - UNIQUE over Get Column's list dedupes nothing unless By Columns is on ([[D85]] columnsStayColumns: a list is one
    row), so counting distinct IDs the obvious way answers the row count. The card now says `one row; repeats kept`
    when that happens. 
  - PIVOTBY's per-row total is a separate Row Totals output named `Grand Total`, joined back by hand to sort a project by
    its net. The obvious alternative, a computed `@[Dev. cost] + @[Land/LLR]`, now answers `#REF!` naming the column
    when a filter has removed Land/LLR, rather than a quiet Dev, but still needs the column to be there.
  *Whether UNIQUE dedupes a list is in [`needs-author.md`](../needs-author.md) § Answer, Formulas and functions (`Chain: triage`, 2026-12-28).*

## Charts

Checked against the code 2026-12-28, Recharts coverage included (`Chain: clear`): none left unproven.

- [ ] **Chart axis labels print raw numbers** (found building the pack posters, 2026-12-16): a log x axis (`xscale=log`) reads `100000000` where the y axis beside it reads `100M`, and a Line chart over a numeric x (the Spectrum's frequencies) labels each tick with its float, `1.953125`, `23.4375`. Both read through `axisTick` and the category path in `chartRender.tsx`.
- [ ] **Escape doesn't close a panel opened on a card** (tried 2026-12-30): a chart's combined-piece panel and `+12 more` list
  close on Escape only over a popup or a Dashboard, because `consumeEscape` runs only from
  `useEscapeToClose` and a bare canvas has none open. An outside press closes them. The (i) panel (`InfoButton.tsx`) never registers a layer.
- [ ] **An exported chart shows a cut legend's button as if it were a series** (read in the code 2026-12-30, not exported):
  `nodeChartSvgString` (`canvasCapture.ts`) copies each child of `.sol-chart-legend` as a swatch and a name. A legend past
  its room now ends in a `+12 more` button (`SeriesLegend.tsx`), which would come out as one more swatch, and the names
  behind it are missing. `tree/specs/documents/reports-and-notes.md` § Webpage export says the legend is rendered into the
  file, which has no button to press, so it should carry every name (on more than its one row).
- [ ] **Older cards still count what they left out as bare text** (found 2026-12-30). `DESIGN.md` § Buttons (author 2026-12-29):
  what a figure or card leaves out for room is counted on a button that opens all of it, never bare text. Still text:
  Join's breakdown (`JoinNote.tsx`, `3 more`; the core sends 8 values a reason, and `tree/specs/computation/frame-verbs.md`
  § join says it lists 8 and then how many more, so its spec changes with it), Edit Frame's list (`EDIT_LIST_CAP`,
  `FrameNodes.tsx`), the previews on Import XML and Vault Folder (`ConnectionNodes.tsx`,
  `sol-conn__preview-more`), Describe's samples (`DescribeProfile.tsx`), and in `chartCanvasViews.tsx` the Heatmap's
  `N of M rows` and Calendar Heatmap's `last N wk`.
- [ ] **Five chart cards have no Expand button** (found 2026-12-30): Histogram, KPI, Gauge, Sankey and Surface draw a bare
  `ChartFigure`. `tree/specs/computation/chart-figure-catalog.md` § The figure nodes says every card that draws a chart carries one, then lists
  cards these aren't among. Either wrap them in `ExpandableFigure`, as Chart is, or say there which go without and why.
- [ ] **A Bar gauge with a negative Max reads like a number line**: Max on the left, 0 on the right, the fill growing leftward from 0 (today Max -50 reads "0 … -50"). A Max of exactly 0 draws an empty track.

### Recharts coverage (author 2026-10-14: wire up everything recharts 3 offers that we skip)

- [ ] **Dense XY markers as one layer**: Scatter still draws one SVG element per point (`chartRender.tsx`), so the settle redraw of a 30k-dot scatter takes about 3 s; draw the dots as one canvas or path layer through the chart hooks Conditional Regions already uses (`usePlotArea`, `useXAxisScale`).
- [ ] **`Text`** (wrapping SVG text) for long titles and labels.
- Skipped on purpose, reopen if the reason goes: `ResponsiveContainer` (we size every figure), `RechartsThemeProvider` and its themes (the palette themes charts), animation (`AnimationControllerProvider` and the rest; charts draw static), the shape primitives (`Cross`, `Curve`, `Dot`, `Polygon`, `Rectangle`, `Sector`, `Trapezoid`, `Surface`, `Layer`, `ZIndexLayer`) except as building blocks for the items above.

## Tables, pivots and the Frame popup

### Pivot (`tree/specs/computation/frame-verbs.md` § pivot)

- [ ] **Conditional formatting, what is left** (author 2026-11-11: one layer every Frame and List view hooks into): the color scale and data bars landed 2026-12-01 as a number column's Mark (Tint, Bar), saved with the column's format and drawn by one component (`NumberMarkCell`) in the card grid, a Dashboard table, the popup's grid and the Pivot view, totals out of the range ([[format-model#The control truth table]]). Left: the Cards view and a List's popup, rules driven by a graph value (a logical column tinting its rows), and icon sets.

### The popup

- [ ] **A blank Frame's CSV view starts empty, and its header line looks like one** (author 2026-10-29): today it opens with an empty header line, so pasting `name,age` and rows makes `name,age` the first data row under blank names. Start empty, so a paste's first line becomes the column names, with a test of pasting into a blank Frame. In the CSV editor, set the first line apart as the header (a slightly darker band or similar, per DESIGN.md), so it's clear which line names the columns. Frames only: a table (matrix) has no header row.
- [ ] **The editing footer's Insert and Delete menus are pills**, matching the toggles beside them; Cancel and Save keep their dialog-button style.
- [ ] **Pivot view follow-ups** ([[table-popup#The Pivot view]], built 2026-10-20): fold column items as rows fold; sort an
  axis from its header (Configure Fields holds the sort today); Excel's "Merge and center cells with labels";
  drill-through from a value cell (Details lists a leaf's rows; a cell's rows also split by its column item), and
  Details on a subtotal or the grand total.

## Formulas and functions

- [ ] **A hint for a formula shaped like a date** (found 2026-11-04): `IF(TRUE, 01-Feb-1992)` is `01 − Feb − 1992`, `Feb` a variable socket read as 0, so -1991. Never guessed as a date ([[C10]] socketLattice), and no date literal syntax (no spreadsheet has one; the author 2026-11-05): when a formula has a number-month-number shape, the card says "for a date, write DATE(1992, 2, 1)".
- [ ] **Finish the settings sweep** ([[D86]] blankRoles): the inputs `docs/settings-audit.md` § Not swept yet lists (column choices on table cards, an as-of Join's tolerance, the Slider's bounds) get their roles the way the swept ones did.

## Units and formatting

- [ ] **Units in column headers are invisible** (author 2026-10-29): a number column named `Price (USD)` becomes `Price` tagged USD (`parseColumnUnitFromHeader`, `unitColumn.ts`; `../../tree/specs/computation/frame-model.md` § Units and formats), but nothing in the UI says so. Find every path that reads a header this way (`buildFrame`, Build Frame, `addColumn`, CSV and pasted headers?), then decide whether it stays and, if so, how the user learns it: a hint in the column-name field, the Reference docs, or a notice when a header turns into a unit.
  *Ready up to the finding: whether a header goes on turning into a unit changes a value, so that part goes to the author once every path is known (`Chain: triage`, 2026-12-28).*
- [ ] **A percent value typed on a card reads as a fraction**: Staffing's On-time share shows 0.8 where the rules popups
  type and show percents (80%). A socket whose value is a share could say so and show it as one.

## Obsidian and TaskNotes (author 2026-09-07: the adoption bet; correct, great, useful)

- [ ] **A daily-note source card**: outputs today's daily-note path from the user's Obsidian daily-notes settings, to wire into a vault-writing card. It replaces the removed `{{daily}}` shortcut, asked back as something wirable; its exact shape is open.
- [ ] **A Note card shows a list property as a chip** ([[obsidian-plugin#Knap notes]]): a bare `{{ items }}` holding a list or table prints raw text such as `[1,2,3]` on the card, where Obsidian with the plugin draws the chip.
- [ ] **Import Obsidian Note: every property as one Cube** (author 2026-11-09, for 1.7): an option that answers the note's properties as a single Cube, a column per property, in place of a socket each, to simplify the card.
- [ ] **The body as data, what's left** (built 2026-11-10 as Vault Folder's Tasks, Tables, Fields and Backlinks boxes; `tree/specs/integrations/vault-read.md` § The body as data): the boxes are off by default so no saved graph's Cube changed; Import Obsidian Note gives one note's tasks and tables as outputs whenever the note has them (its inline fields are not read yet); Write to Obsidian's Tasks target ticks an item back by its `path`, `line` and `done` (built 2026-11-10), on Run only, and Edit Frame is where a person ticks them by hand first (built 2026-11-10, `tree/specs/computation/edit-frame.md`); not built: an example graph chaining Vault Folder, Edit Frame and the Tasks write; a task's own extra inline fields (`[effort:: 3]`) stay in its text.
  *Tasks on by default, and the completion date, are in [`needs-author.md`](../needs-author.md) § Answer, Obsidian and TaskNotes (`Chain: triage`, 2026-12-28).*
- [ ] **Write mega-merge, phase 2** (author 2026-09-10, maximalMerge): the vault half LANDED
  2026-09-11 — Write Properties folded into Write to Obsidian (Auto / Note / Properties target).
  Remaining: fold **Write File** (disk CSV/JSON/MD) and **Write Tasks** (API) into the same sink as
  further targets. Original note: Write File + Write to Obsidian as
  ONE sink with a target selector (file / vault), formats as arguments (CSV, JSON, Markdown),
  and the merge-to-folder behavior (`ec715ed` built it on Write File: a document input, one
  `.md` per page into the path as a folder, a frame under MD as a pipe table; backed out
  pending the merge). Write Tasks / Write Properties are candidates for the same card.
- [ ] **Notes and Reports, a bare name:** a Note's bare `{{ name }}` prints a list or frame as data, not as the canvas shows it
  ([[C68]] knapIsTheDocumentSyntax).
  *Ready: C68 (rank 4, `ratified_by:` empty) says a bare name draws as the canvas shows it. The same work as the Note card's chip in this section. The rest of the item is in [`needs-author.md`](../needs-author.md) § Answer, Obsidian and TaskNotes (`Chain: triage`, 2026-12-28).*

## Sources

- [ ] **A whole folder as one table, what's left** ([[B11]] maximalMerge, built 2026-11-09 as a pattern in Local File's name): the desktop file dialog can't pick a pattern, only the `All matching` field types one; a folder of JSON files isn't read (CSV, Parquet and Excel files are).
  *The desktop try is in [`needs-author.md`](../needs-author.md) § Look, Sources (`Chain: triage`, 2026-12-28).*
- [ ] **Widget nodes Tier 2 (`docs/archive/16-widget-nodes.md`):** Air Quality/Pollen preset of Weather, Ticking Now timer.

## Cards, packs and seeds

- [ ] **Cards that only call a function:** Ordinal Suffix (Common Excel Timesavers) is a locked Expression whose whole formula is `ORDINAL(n)`, and Spell Number's ordinal mode is the direct card for the same answer. Drop Ordinal Suffix from the pack and its example, then empty the list in `packSeeds.test.ts`.
- [ ] **Custom pack format and loading**: write down the file format of a custom pack and load the folder Settings already shows, so a pack saved there shows its cards in the Add menu. Waits on file access.

## Canvas and chrome (author 2026-09-07: "not top priority")

- [ ] **The Value input's type switch is misaligned** (author 2026-12-15, screenshot): the `#` button beside the entry box is shorter than the box, so their tops line up but the button's bottom stops short of the box's. It should match the entry's height (or center on it), in both modes.
- [ ] **The Composite's run modes aren't Add menu keywords** (author 2026-12-09): "goal seek" finds nothing. Give the Composite row keywords for its modes (Goal seek, By Row, …), or a row per mode the way Proportion and Record expose theirs (`DESIGN.md` § the OP/ARG test).
- [ ] **Rename List Sort and List Filter to Sort and Filter**, beside Frame Sort and Frame Filter: both take tables now, so "List" no longer describes them. Update the seeds and the catalog.
- [ ] **Fix titles that come out of code names**: "IFError" → "If Error"; Mat Det (MDETERM, MINVERSE, TRACE, NORM, MATRIXRANK) and MRound (MROUND, CEILING, FLOOR) get family names; automatic naming learns acronyms and hyphens ("URL Encode", "E-Series"). A bad family name is fixed by renaming the class (`../../tree/specs/canvas/add-menu.md`).
- [ ] **Collapsed-card rules, the stragglers**: the solver cards (TVM, Compound Growth, Effective Rate, Ohm's Law, dBm/W, Wavelength/Frequency, Ideal Gas, Moles/Mass, pH) collapse to a row per variable instead of one pill, since each variable is both input and output; Expect, Grid Painter, Curve, Point Plotter, RANDARRAY, Color and Resistor keep settings visible when collapsed. A collapsed Slider and World Clock show their value and an input pill but no output socket (seen 2026-11-12, the same on 1.6.1), and `scripts/collapse-sweep.mjs` reports "output invisible" for a different handful of cards on each run (Constant, Date, KPI, Gauge), so its flags want a second run before they are believed.
- [ ] **Expanding a group never leaves an overlap** ([[group-expand-push#LayoutFx]]): with "Auto-arrange groups on expand" off, the setting also turns off the overlap cleanup, so an expanded group can sit on its neighbors. Off should skip the big push but still move a covered card just clear.
- [ ] **Hand-tidied groups then a canvas Tidy, twice, moved personal finance ~530 px** (2026-09-30). A canvas Tidy run twice from the seed is a fixed point now (`tidy-drift-probe.mjs personal-finance`, 2026-10-26); the path that tidies each group by hand first is still unchecked.
- [ ] **The app's own tooltip** in place of the 600-odd system ones (`title=`): on the Linux desktop app they're huge and instant, since WebKitGTK hands them to the system. Not urgent.
- [ ] **Softer canvas dots on the Linux desktop app**: WebKitGTK draws the tiny background circles with harsher edges than Chrome. Give that engine its own dot color or size, the way its zoom fixes are already set.
- [ ] **Custom logomarks on desktop** (author 2026-11-01): let a desktop user replace each of the app's logomarks (the wordmark, the mark in the menu bar and top bar, the app-menu trigger, the help dialogs' and the site nav's marks; `TopBar.tsx`, `MenuBar.tsx`, `HelpDialogs.tsx`, `siteNav.tsx`) with their own SVG of exactly the same size, refused when its box differs. Desktop only (it reads a local file); kept per install, with a way back to the default.
- [ ] **Wrap as Composite over cards a path leaves and comes back to makes a loop**: in the Fluids example, wrapping `ValueInput_3`, `Expression_4`, `Expression_5`, `Expression_1` and `Expression_2` leaves `Expression_3` outside between them, so the new card both feeds it and is fed by it and everything downstream reads `#CIRC!` (found by `graphEditReach.test.ts`). `tree/specs/computation/composite-nodes.md` § Make a composite from a selection says nothing of it. Refuse with a notice naming the card between, take the cards between in, or leave it.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed); the composite spec says nothing of it (`Chain: triage`, 2026-12-28).*
- [ ] **Two locked groups that overlap stay overlapped, silently** ([[group-expand-push#LayoutFx]] leaves them alone), and a layout action can make it (a locked group expanding onto another, Tidy inside one widening it onto a locked neighbour). Keep it silent; have `separateAll` return the leftover fixed pairs and raise an alert naming both; or clamp a locked group's growth into another locked box (an exception under D63).
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **Copy/paste card side-table parity** (`tree/specs/documents/save-format.md` § Capturing a node's `init`): pasting a composite preserves inner cards' pins, comments, and standoffs, while pasting top-level cards carries only `frameFormats`. Choice: carry pins, comments, and standoffs for both, carry comments and standoffs only (not pins), or drop all three for both.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **On a phone (needs the rig's mobile emulation):** the table popup footer's touch targets, and the keyboard covering the Save row.
  *Ready: B20 worksOnPhones (rank 1, `ratified_by: the author`) asks for it, and the rig's phone emulation can check it (`Chain: triage`, 2026-12-28).*
- [ ] **Sideways phone, the open asks:** Open asks: refit the
  camera on rotate; a service worker if Android Chrome still won't offer Install; the six-rung mark for the desktop icon.
  *Ready, the service worker only if the phone check says so. The check is in [`needs-author.md`](../needs-author.md) § Look, Canvas and chrome (`Chain: triage`, 2026-12-28).*

### Workspace tree (`docs/v2.0/26-navigator-tree.md`, [[C132]] workspaceTree)

- [ ] Desktop: the tree lists the library, so a file put in the Documents folder by hand doesn't show until it is opened ([[D103]] folderOnDisk). Renames, moves and changes made outside the app are on disk since 2026-12-22.
- [ ] Pages and page folders as rows once bundle 20's model lands; drop outline rows on a page row; This page search scope; drop the `?navpreview=1` mock (`workspacePreview.ts`).
- [ ] Row status beyond unsaved: a Problems count (needs problems kept per document).
- [ ] Drag on touch (long-press to lift); today touch moves through Move to….

## Performance

Checked against the code 2026-12-28: all four open, none unproven.

### Canvas frame cost (found 2026-10-08)

- [ ] **The desktop pan layer never starts** (found 2026-12-28 by a `clear` run, in headless Chrome): `isPressPan`
  (`src/graph/flow/panLayer.ts`) accepts `mousedown`, `pointerdown` and `touchstart`, and React Flow 13 starts a move with
  `mousemove`, so every pan frame repaints the cards. Letting `mousemove` through took raster over 60 pan frames at zoom 0.1
  from about 1,660 ms to 180 ms (one run each). `panLayer.test.ts` checks made-up events, so nothing noticed; test React
  Flow's own. Touch isn't checked.
- [ ] **`scripts/zoom-perf-probe.mjs` dies on React Flow 13** (found 2026-12-28): `store.getState` is gone, split into
  `nodesStore`, `viewportStore` and `optionsStore`.
- [ ] **A zoom step re-records every card on screen** (zoom snaps to 0.1, so each notch that crosses a step is one full repaint): personal-finance at 0.2, about 20 ms paint and 40 ms main per step in dev, 7 ms main at zoom 1. Priced by knockout, no card style dominates (shadow, filter, radius, text, opacity, clips, cables each within noise); the dot grid is about half the step's raster in headless CPU raster only; hidden group members cost about 1 ms of layout; keeping the pan layer through the zoom saved nothing. What's left scales with elements per card (about 3,000 on screen). The minimap re-lays out a rect per card whenever its viewBox follows the camera.
- [ ] **Layerize runs every pan frame** (~1.5 ms on personal-finance at zoom 0.1, more in dev): Chrome takes no direct-transform fast path for a style-driven transform; RF writes the viewport transform as inline style.
- [ ] **Cable beads on a canvas overlay (low priority, author 2026-11-03).** Every bead frame makes Blink rebuild and layerize the whole page's paint (personal-finance idle, beads on: ~826 ms/s main, ~1.6 s/s raster; `scripts/cable-flow-probe.mjs`). Plan: one canvas above the graph draws the beads, with card rects and socket glyphs cut out so beads still pass under them; prototype and measure before building. Needs a spec entry first (a new canvas layer), and care for isolate dimming, collapsed-group ribbons, the selected cable's lift, HTML-in-Canvas mode and the phone's GPU texture budget. A 30fps shared clock (~25% main, ~half raster, beads step ~1px) was offered as a stopgap and declined.

## Engine and tooling

- [ ] **Excel Coverage tells reasons, not case counts** (author 2026-12-10): a case count measures how hard the grid probed a function, not how it behaves, so a function's tooltip should name which reasons apply, once each in plain words ("Differs from Excel on purpose: a blank stays blank · text isn't read as a number"; "Goes beyond Excel: answers some inputs Excel refuses"; "Excel can't test: cases too large for Excel to finish"), with the cube keeping every case. The legend keeps counting functions, perhaps adding "N go beyond Excel" (functions with an `extends` case); ⚠ keeps its count, which is actionable. `functionRecordTooltip` (`functionRecords.ts`) and the legend in `ExcelCoverage.tsx`.
- [ ] **The function-wide notes beside a record** (argument roles, date class, unit class, the family lists naming it) aren't rendered yet; the Cube popup shows the record alone.
- [ ] **Scroll hands on at the edge, app-wide** (author 2026-10-28; the Dashboard is done: a box scrolls the board once at its end): canvas card scrollers (`src/graph/flow/flowWheel.ts`: a `.nowheel` area swallows the wheel while it *can* scroll in that direction, even at its end, so the canvas never gets it; test the edge, not the overflow), `overscroll-behavior: contain` on `.table-cards-wrap` (TableCards.css) and any popup body, `ladderView.tsx`'s wheel `stopPropagation`; a swipe already under way hands on only through `installTouchScrollChain` (`touchScrollChain.ts`, browser scroll latching), so install it on the other outer scrollers (popups, the Report, panels).
- [ ] **`validate-graph` passes a Frame Filter test the engine doesn't know** (found 2026-12-03 rebuilding the
  service-territory seed): `condConfig={"0":{"op":"le"}}` validates OK, then every card downstream answers `#ERROR!`
  "unknown name \"le\"" (the name is `lte`). `src/graph/graphValidate.ts` checks no `condConfig` op against the core's
  list; it should refuse it with the nearest name, as it does an unknown setting value.
  *Ready: it is a check in a tool, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
