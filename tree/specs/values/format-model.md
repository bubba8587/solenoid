---
aliases: ["Format model"]
tags: [spec, values]
---
<!-- [[C118]] formatTravelsWithValue, [[C25]] firstClassUnits, [[C44]] dateSerials, [[C79]] packActivationIsPresentation -->

# Spec: Format model

Serves [[C118]] formatTravelsWithValue and the unit rules in [[C25]] firstClassUnits. This spec defines the display formatting model shared by Format Controllers, Frame and Cube columns, and all display surfaces.

A **Format Controller** (FC) is a compact card that docks onto a socket and controls how the value there is displayed—its style, precision, negative formatting, scale, text attributes, and unit:

- `formatModel.ts` defines which controls apply to each value family and style.
- `formatAnnotationStore.ts` stores each Format Controller's settings and formats numbers through the core formatter (`card_helpers.rs`).
- `nodes/formatController.ts` implements the Format Controller node.

The Format Controller popup shows and hides controls using this same model so rendered output and popup options always stay aligned. Format propagation along cables is defined in [[unit-flow]].

## The controls follow the value

A Format Controller exposes only the controls that apply to the kind of value it formats:

- **Relevant controls only:** Controls outside the current value family are hidden rather than disabled and are never applied silently. The sole visible disabled control is the unit dropdown under a lock state (described below), which stays visible so users can see where the value's unit originates ([[C25]] firstClassUnits).
- **Single precision rule:** Every number style shares one decimal-precision rule ([[#The precision rule]]) rather than per-style rules, ensuring the popup and renderer never drift apart when new styles are added.
- **Units:** Any number or complex style can carry a unit, whereas dates, text, and logical values never carry units.
- **Frames:** Format Controllers expose no controls for Frames because each Frame column manages its own unit and format ([[C25]] firstClassUnits).
- **Preserved selections:** A saved style selection survives changes in the incoming value type and remains inert until a compatible value returns ([[#The FC card]]).

This model would reopen if another control needed a visible disabled state besides unit locks, or if one value kind required two separate precision rules.

## The pipeline

A displayed value passes through four ordered stages, each driven by part of its `FormatAnnotation`:

```mermaid
flowchart LR
    v["value"] --> g["1 type gate:<br>the family picks<br>the controls"]
    g --> st["2 style: scale-divide,<br>then precision<br>and grouping"]
    st --> u["3 unit affix"]
    u --> neg["3b negative wrap"]
    neg --> tx["4 text attributes"]
```

1. **Type gate:** The Format Controller's adopted socket type maps to a **format family** (`familyOf`), which determines which controls exist (see the truth table below). Controls outside that family are hidden in the popup and ignored during resolution—never shown disabled and never applied silently. The one sanctioned disabled-but-visible control is inside a family: the unit dropdown under a lock state (below), because a locked unit is active information worth displaying.
2. **Style:** Numbers render in the chosen style using the shared precision rule (below) with no private per-style precision logic. Dates render using their date pattern instead, while text and logical values skip this stage.
3. **Unit affix:** The unit label wraps the formatted string—as a prefix for currencies and as a suffix for all other units. Only the number and complex families accept a unit; dates, text, and logical values never do. Units are orthogonal to styles, so every number style accepts a unit.
   - **3b. Negative wrap:** A parenthesized negative style wraps outside the unit.
4. **Text attributes:** Case, bold, italic, and size apply exclusively to text as display transforms without altering the underlying value.

Three special values short-circuit before stage 2 and take precedence over any annotation: a `SolError` renders as the red error badge, `null` renders as its placeholder, and a non-finite number renders as `String(n)`.

### The unit is value-level; the format is display-level

Units modify the underlying value, whereas all other Format Controller settings remain pure display annotations:

- **Value-level units:** A Format Controller tags the value's `UnitCell` (`tag_fc_unit`, invoked through `applyFcUnit`) ([[C25]] firstClassUnits). A Format Controller can assign a unit only to a unitless value; converting or re-displaying a value that already has a dimension is the Convert node's role. Because units travel inside the value, they persist across passthroughs and selectors and drop automatically at unit-clearing transforms. The branches of `applyFcUnit` and the three lock states are detailed in [[unit-flow]]:

| Lock state | Marker | Meaning |
|---|---|---|
| authored | `← →` | this FC set the unit |
| `forwarding` | `→ →` | the incoming value already has a unit, which the dropdown mirrors |
| `lockedByConvert` | `← ←` | a Convert this FC feeds dictates the unit |

- **Locked unit dropdown:** `unitLocked = lockedByConvert || forwarding`. When locked, the popup displays the unit dropdown in a disabled state (`disabled={node.unitLocked}`) so the value's existing unit remains visible without allowing edits on this Format Controller.
- **Display-level formatting:** Style, precision, negative formatting, and scaling (`K` / `M` / `B`) stay purely presentational. They propagate downstream through meaning-preserving transforms (such as addition, subtraction, mean, and rounding—excluding multiplication, counts, and rates), stripped of the unit, until a nearer Format Controller overrides them ([[C118]] formatTravelsWithValue). Units therefore participate in dimensional arithmetic and clash detection while number formatting stays inherited and overridable.

## Format families

`familyOf(socketDataType)` maps every socket type to a format family:

| Family | Socket types |
|---|---|
| `number` | `number`, `list`, `numlist`, `table`, plus `anytable` (numeric cells) |
| `date` | `date`, `datelist`, `datecombo`, `datetable` |
| `text` | `string`, `strlist`, `strcombo`, `strtable` |
| `logical` | `logical`, `logicallist`, `logicalcombo`, `logicaltable` |
| `complex` | `complex`, `complexlist`, `complexcombo`, `complextable` |
| `lambda` | `lambda`: a display-only view-as for a flowing `LambdaValue` |
| `chart` | `chart`: a display-only text scale for a flowing chart figure |
| `number`, provisionally | the wildcard rungs (below) |
| `none` | everything else: `frame`, `cube`, `document`, resolved types that carry no element family and therefore expose no controls |

- **Wildcard rungs:** A Format Controller attached to an unresolved passthrough provisionally shows number controls until a concrete type arrives and `fcReconcile` adapts it. `trueany` is the Format Controller's default and reset type, and adoption resolves against any family-less rung via `isWildcardRung`, so a Format Controller never settles onto a family-less rung. The `familyOf` map itself is narrower: it returns `number` only for `any`, `trueany`, and `anytable` (pinned in `formatModel.test.ts`) and returns `none` for `anylist`, `anycombo`, and `anydata`, which Format Controllers never pass to it because adoption rejects them first.
- **Lists and matrices:** Lists and matrices format each cell with the single annotation, while `null` and `SolError` cells short-circuit per cell ([[C24]] arraySemantics).
- **Frames and Cubes:** Frames map to `none` in this model because per-column units and formats use a dedicated column representation rather than a scalar annotation stretched across a Frame:
  - **Column units:** Each Frame column stores its unit as a `ColumnUnit` on `FrameColumn.unit` (`unitValue.ts`), authored through a header spec or the table popup's per-column format and unit row. On an editable Frame Input, the unit lives directly in its source definition. On any other node (such as Local File or a Frame verb), a unit chosen in the popup is saved alongside the column's format (`frameFormats`) and stamped onto an incoming unitless number column just as a Format Controller authors a unit onto a unitless value (`picked_unit` in `frame_verbs.rs`, `stampFrameFormats` in `nodeBoundary.ts`). An incoming unit is never overwritten, and its popup row shows it locked ([[C25]] firstClassUnits). A computed column inherits its source column's unit in the same way (the core's `nodes/columns.rs`) only when its derived cells infer as `number`; if the derived cells infer as non-numeric, the unit drops silently.
  - **Column formats:** Column formats propagate downstream on `FrameColumn.format` just like units ([[C118]] formatTravelsWithValue). The input boundary's output step (`nodeBoundary.ts` `stamp`, [[compute-pass]] § Arrival coercion) stamps each emitted Frame with that node's `frameFormatStore` selections so a nearer node's pick overrides upstream formats. Lazy nodes emit a plan instead of a materialized Frame, adding a `formats` operation to the plan (frame-verbs.md § formats). `frameFormatStore` is the single persisted store, keyed by the node that chose the format; `format` itself is derived on every compute pass and never saved.
  - **Verb-derived columns:** A column built by a verb inherits a source column's format only when that verb also carries its unit (such as nest and Allocator's Allocation); all other derived columns start unformatted.
  - **Popup inheritance:** In the popup, a column with no local override displays `—` (inherit) alongside the incoming format as a muted hint. Every concrete style, including `auto`, acts as a local override that can be cleared back to `—` (`columnFormatRow`, `frameFormatStore.ts`).
  - **Cube columns:** Each Cube column carries an optional `format` (`CubeColumn.format`) read by Cube renderers using the same Frame path (`formatFrameCell`'s `format` argument, passed through `cubeCell.tsx` from `CubeDisplay` and `CubePopup`). Producing verbs can author column formats directly: the Schedule verb stamps the datetime pattern (`DD-MMM-YYYY HH:mm`) on its Start, Finish, Early, and Late date columns in Minutes mode so clock times like `13:00` appear, while Days mode leaves them unformatted.

## Inheriting the format (`—`)

Every family's primary style dropdown includes a `—` option (`inheritFormat`): the number, complex, and date format dropdowns, the text case dropdown, and the logical show-as dropdown. When `—` is selected, the Format Controller passes the display format arriving at `in` through unchanged (style, precision, and advanced tier; or text case; or logical show-as) and authors only its unit, so docking a second Format Controller to add a unit does not reset the style to `auto` ([[C118]] formatTravelsWithValue).

- **Inherited style hint:** While inheriting, the Format Controller collapses its dependent rows into a muted hint matching the Frame column row (such as `← Decimal · 3 places` for numbers, `← UPPER` for text, or `← Yes / No` for logicals, produced per family by `describeInheritedStyle`). Both the Frame column-format row and `FormatControllerNode.describeInheritedStyle` delegate to a single helper, `describeAnnotation(ann, type)` in `frameFormatStore.ts`, so their wording never diverges. That helper outputs the logical show-as label for logical columns, `Chip` or the text-case label for string columns, the style label plus `· <n> place(s)` or `· <n> sig fig(s)` when precision applies (default 2) for numbers, and `Custom · <pattern>` for Custom number or date styles.
- **Merging annotations:** `FormatControllerNode.resolveAnnotation(inherited)` merges the Format Controller's own `unit` and `customUnit` with all display axes from upstream. The core's annotation walk (`resolve`, `annotate.rs`) performs the identical merge so carried-downstream annotations and the box-behind display stay consistent.
- **Storage:** The node's `format` field always retains a concrete `FormatStyleId`. Inheritance is stored as a separate `inheritFormat` flag (represented by `""` in the dropdown), and `inheritedAnnotation` is recomputed on every `refreshAnnotation` without being saved.

## The control truth table

`controlsFor(family, style)` determines which controls appear in the popup and participate in resolution for each family:

| Control | number | date | text | logical | complex |
|---|---|---|---|---|---|
| number style dropdown | ✔ all styles | — | — | — | ✔ reduced: `auto`, `decimal`, `scientific` |
| precision row (digits, and places or sig figs) | per style, see the rule | — | — | — | per style, both components |
| unit dropdown | ✔ (disabled under a lock state) | — | — | — | ✔ (the same) |
| date style dropdown | — | ✔ | — | — | — |
| custom pattern field | when style is `custom` | when style is `date_custom` | — | — | — |
| case (Aa) | — | — | ✔ | — | — |
| bold, italic, size | — | — | ✔ | — | — |
| show-as | — | — | — | ✔ | — |
| mark: Bar or Tint (a column's values drawn beside their text) | ✔ (a Frame column's format) | — | — | — | — |
| **advanced tier** (behind the chip's expander): | | | | | |
| · 1,000 separator toggle | `decimal`, `integer`, `percent` | — | — | — | — |
| · negative style (−1,234 · (1,234) · red · red parens) | every style but `custom`, whose pattern owns its negative form | — | — | — | — |
| · scale (K / M / B) | `decimal` and `integer` only; scaling a percent or a mantissa is nonsense | — | — | — | — |
| · alignment (L / C / R) | — | — | ✔ (the box is right-aligned by default) | — | — |
| · render as markdown | — | — | ✔ (inline markdown, sanitized) | — | — |
| · monospace | — | — | ✔ (text is sans by default) | — | — |

Text **Chip** formatting and number **Mark** formatting add visual encodings to Frame columns without modifying data:

- **Chip (text columns):** Selecting **Chip** in the text style dropdown renders each distinct string as a colored `CategoryChip` pill using the shared chart palette, assigning colors by first appearance in source row order. Each chip uses an opaque fill blended at `--header-tint` toward `--surface`, text blended at `--mix-ink` toward `--text`, and no border (reserving borders for interactive button chips). Because Chip shares the text style dropdown, it is mutually exclusive with letter-case selections. The on-canvas grid, read-only popups, and editable popup cells all display the pill; editable cells show the pill when unfocused and switch to raw text on focus, while Source mode always shows raw text.
- **Mark (number columns):** A number column's **Mark** dropdown (stored as `mark` on the annotation: None, Bar, or Tint) draws a visual indicator behind each cell's formatted text without altering the underlying value. Its column summary appends `· Bar` or `· Tint`, and the setting saves with the column's format.
  - **Tint:** Tint implements a color scale (`tintScale`, `tintOf`) that shades each cell up to 45% of the palette's first color based on its position within the column's range. When a column spans both sides of zero, Tint scales outward from zero with the farthest magnitude at full strength and negative values shaded in the palette's second color. Columns with zero spread apply no tint.
  - **Bar:** Bar draws a horizontal bar behind each cell's text on a single column-wide scale (`barScale`, `dataBar.ts`) covering the column's minimum and maximum widened to include zero. Each bar extends from the shared zero line to its value (`barSpan`), placing negative values to the left of zero and positive values to the right. Positive bars use the palette's first slot and negative bars use the second slot, blended at 38% toward transparent (DESIGN.md § Quiet Accent), while cell text keeps the column's number format. Blank and non-numeric cells render text only, and columns with zero spread draw no bars.
  - **Surfaces and Pivot:** Marks render in the card grid and Dashboard Frame displays (`FrameDisplay`), read-only popup grids (`TablePopup`), and Pivot views (`PivotTableView`'s `cellMark`, both in the popup and in figure boxes), while editable popup cells display plain text. In the Pivot view, a value field's mark is selected beside its Number format in the ribbon, scales against its own leaf column (the Pivot's underlying Frame without totals), and marks leaf cells only so subtotals and grand totals stay plain and never distort the scale.

The two object families each expose exactly one display-only control:

| Family | Control | Values |
|---|---|---|
| `lambda` | view-as dropdown (`lambdaView`) | `signature` (default, λ(params)) · `katex` (the f(params) = … equation) · `syntax` (the highlighted formula) · `mono` (monospace source) |
| `chart` | text scale dropdown (`chartFontScale`) | ×0.8 · ×1 (default) · ×1.25 · ×1.5 · ×2; multiplies every text size in the figure (axis ticks, title, labels, KPI digits), composing with the value's own `fontsize` option (matplotlib points, 10 = built-in) |

Both object controls travel on the annotation like `logicalStyle`. A lambda's source node always keeps its compact signature box, while `lambdaView` applies to downstream surfaces (Display boxes and Report embeds, where the default remains KaTeX). Because every flowing `LambdaValue` already carries `expr`, `params`, and `descriptions`, each view derives directly from the value without sending extra fields along cables.

Tests:

- `fcTextStylePick.test.ts` verifies that selecting Chip clears any letter case, and selecting a letter case clears Chip and the `—` inherit selection.
- `dataBar.test.ts` verifies column-wide scales including zero, bidirectional bars from the zero line, range and diverging tints, and mark labels in column summaries.
- `fcLambdaChart.test.ts` verifies that `lambdaView` and `chartFontScale` selections reach a downstream Display node through its resolution chain using real node classes.

## Styles

`FormatStyle` defines the built-in styles, and `FormatStyleId` extends it with pack-registered format ids:

| Style | Renders | Notes |
|---|---|---|
| `auto` | canonical trim | `formatScalar` (`format.ts`), the single display formatter for unformatted numbers ([[C118]] formatTravelsWithValue): integers print as is; non-integers round to the "Decimal places" setting (0–10 slider; default 4) with trailing zeros stripped; `sci_from` (`card_helpers.rs`) switches to scientific notation at or above the "Scientific from" setting (10³, 10⁶, 10⁹, 10¹², or never; default 10⁹) and below the smallest displayed decimal so small nonzero numbers never display as 0 |
| `decimal` | `d` places or `d` significant figures, grouped | |
| `integer` | `1,235` | rounded, grouped |
| `percent` | ×100, then `d` places or significant figures, then `%` | |
| `fraction` | `1/3`, `2 1/4` | best rational with denominator at most 99 via continued-fraction convergents; shown only when within 1e-9, otherwise falls back to `auto` |
| `fraction_adv` | `π/2`, `3π/2`, `e/4` | rational multiple (denominator at most 36) of π, e, √2, √3, √5, φ, or π² within relative tolerance 1e-6 (so `1.570796` displays as π/2); smallest denominator wins; otherwise falls back to `fraction` |
| `scientific` | `1.23e+4` | uses the shared precision rule |
| `custom` | minimal Excel-style pattern | `0`, `#`, `.`, and `,`: digits after `.` set fraction digits and `,` enables grouping; default pattern is `0.00` |
| `date_dmy` | `03-Jun-2026` | `DD-MMM-YYYY`, the app default ([[C44]] dateSerials) |
| `date_iso` | `2026-06-03` | `YYYY-MM-DD` |
| `date_us` | `6/3/2026` | `M/D/YYYY` |
| `date_long` | `June 3, 2026` | `MMMM D, YYYY` |
| `date_med` | `Jun 3, 2026` | `MMM D, YYYY` |
| `date_dow` | `Wed, Jun 3, 2026` | `DDD, MMM D, YYYY` |
| `time_24` | `14:30` | `HH:mm` |
| `time_12` | `2:30 PM` | `h:mm A` |
| `datetime` | `2026-06-03 14:30` | `YYYY-MM-DD HH:mm` |
| `date_custom` | the FC's `customPattern` | `DD-MMM-YYYY` when blank |

Unformatted numbers, style grouping, currency grouping, and pack styles follow these rules:

- **One display for every unformatted number** ([[C118]] formatTravelsWithValue): Every display surface showing a number without an explicit format calls `formatScalar` (the `auto` style), including value boxes, Frame and Table cards, Table and Cube popups, complex components, unit suffixes, Alert messages, and formula steps. Decimal precision is configurable rather than hardcoded because suitable precision depends on the data, and stripping trailing zeros prevents values like 1.5 from displaying as 1.5000. `settingsStore`'s `numberDecimals` and `sciAbove` sync to the core formatter on load and on every change (`format.ts`), and `formatAnnotationStore` and `frameFormatStore` trigger redraws when either changes ([[stores]]), while already-open popups refresh when reopened. Three outputs keep separate rules: numbers converted to text as data (Cast to text, complex values in text formulas), the Constant and Physics Constant nodes (which exist to show full constant precision), and chart axis ticks (laid out by the figure). Any surface needing a different default must use a Format Controller rather than a private formatting constant.
- **Dropdown grouping and currency grouping:** The number dropdown groups styles into General (`auto`), Number (`decimal`, `integer`, `fraction`, `fraction_adv`, `scientific`), Percent, and Custom. Currency is modeled as a unit rather than a style ([[C25]] firstClassUnits). Under `auto`, a pure currency value (`is_pure_currency`) groups thousands by default (rendering `$839,795.75` rather than `$839795.75`) unless grouping is disabled; grouping applies only to plain digits so scientific exponents stay untouched (`group_plain_digits`, `card_helpers.rs`).
- **Date styles:** A date style formats a value as a date serial with no unit. The core's `date_annotation_pattern` (`card_helpers.rs`) supplies the pattern, and Frame and Cube cell renderers format through `formatFrameCell` so column formats govern date cells.
- **Pack formats:** Any non-built-in style id is resolved against registered **pack formats**, whose `apply` callback owns rendering; unknown ids fall back to `auto`. Pack units and formats register for all known packs regardless of activation state ([[C79]] packActivationIsPresentation), and `fcExtensions.ts` filters dropdown menus to active packs. `registerPackFormats` accepts an id, a label, an optional dropdown group (default `"Pack"`), and `apply`.

### Rendering order

`formatNumberWithAnnotation(n, ann)` is the single formatting entry point for numbers. Together with `formatScalar` and `applyFormatStyle`, it wraps the core's unified formatter (`card_helpers.rs`, invoked via `fmt_annotated` and `fmt_scalar`, which hold the two display settings synced from the app):

1. A non-finite number returns `String(n)`, and a date style formats the value as a date and returns immediately.
2. When `scaleApplies` is true, the scale divides the magnitude; when `negativeApplies` is true for a parenthesized negative style, the formatter takes the absolute value.
3. The chosen style formats the magnitude with thousands grouping enabled unless `groupingApplies` is true and `grouping` is `false`, appending any scale suffix (`K`, `M`, `B`) inside the number (`1.2M`).
4. The unit wraps the formatted number: a prefix unit appears before the digits (`$1.2M`) and inside any leading minus (`-$1.2M`, matching Excel currency notation), while all other units and custom unit text append as a suffix.
5. A parenthesized negative style wraps outside the unit in Excel accounting style (`($1.2M)`).

For example, −1,234,567 formatted with parenthesized negatives, the M scale, and a `$` unit produces `($1.2M)`:

```mermaid
flowchart LR
    n["−1234567"] -->|"2: scale ÷ 1M,<br>take the absolute value"| a["1.234567"]
    a -->|"3: the style, 1 place,<br>then the suffix"| b["1.2M"]
    b -->|"4: a prefix unit"| c["$1.2M"]
    c -->|"5: the negative wrap"| d["($1.2M)"]
```

Red negative styles still retain the minus sign or parentheses in the formatted string; red color is applied by annotation-aware render layers (`annotationRendersNegativeRed`, such as value boxes), while plain-text surfaces (clipboard and text outputs) receive only the string. Percent accepts units in the same fixed order—prefix unit, percentage value with `%`, suffix unit—so combinations like `$12.3%` are allowed without special-casing.

Tests:

- `coreCardHelpers.test.ts` verifies that the TypeScript entry points match every frozen case of the core formatter (`card_helpers.rs` in solenoid-core) and that date styles past JavaScript's date range emit no day name.
- `formatAnnotationStore.test.ts` ("formatNumberWithAnnotation") verifies all built-in styles, spot-checks the advanced tier, and checks fraction fallback to General when no low-denominator match fits.

### Logical and text

- **Show-as (`logicalStyle`, `applyLogicalStyle`):** Boolean values rendered through an annotation support `TRUE/FALSE` (the Excel default), `1/0`, `Yes/No`, and `✓/✗`.
- **Case and scale (`applyTextCase`, `textScale`):** Text values support as-is, UPPER, lower, and Proper casing, and `textScale` multiplies the display font size (with `1` as normal).

### Complex

`formatCxWithAnnotation` handles complex rendering, and `controlsFor` paired with `COMPLEX_FORMAT_STYLES` controls popup visibility. Because a complex number has two components and a shared sign structure, three rules apply:

- **Shared precision:** Precision applies equally to both real and imaginary components (`3.14 + 2.72i` at 2 places) rather than trimming one component differently. Under `auto`, both components format like any unformatted number ([[C118]] formatTravelsWithValue) so the Format Controller annotates without overriding.
- **Reduced style list:** Percent, fraction, integer, custom, and date styles do not apply to complex numbers and are omitted from the popup; any saved annotation still holding one (for example, after a socket retype) falls back to `auto`.
- **Whole-value unit wrapping:** Units wrap the entire parenthesized complex value (`(3 + 2i) V`) rather than attaching to individual terms (`3 V + 2i V` or ambiguous `3 + 2i V`). Prefix units lead the value just as on the number path.

Additional complex formatting details:

- The advanced tier is ignored for complex values because a complex number has neither a single sign to parenthesize nor a single magnitude to scale.
- A `Cx` object reaches the value box unformatted so the display layer can apply the active annotation.
- `assembleCx` (`cxValue.ts`) produces two string forms controlled by its `bothParts` flag. The **display form** (used by `formatCxDisplay` and `formatCxWithAnnotation` in value boxes, chips, readouts, and the clipboard) always prints both parts (`0 + 4i`, `23 + 0i`) so units consistently wrap a two-term value. The **Excel and coercion form** (used by `format_cx`, `&`, Cast to text, and `IM*` functions) omits zero components (`23`, `4i`) for Excel parity and round-trips through `parseCx`.

Tests: `formatAnnotationStore.test.ts` ("formatCxWithAnnotation") verifies matching precision on both components, preservation of zero or whole components, fallback to `auto` for unsupported styles, and unit wrapping around the parenthesized two-term value.

## The precision rule

Every style that accepts precision delegates to one shared implementation—the private `format_precise` helper in the core's `card_helpers.rs`—except `scientific`, which computes its mantissa digits inline with identical semantics. Precision is governed by `decimalDigits` (`d`) and `decimalMode` (`places` or `sigfigs`):

| Style | `places` | `sigfigs` | Precision row shown? |
|---|---|---|---|
| `auto` | the canonical trim, no knobs | — | no |
| `decimal` | exactly `d` fraction digits, grouped | exactly `d` significant digits, grouped | yes |
| `integer` | fixed: 0 fraction digits, grouped | — (the mode is inert) | no |
| `percent` | ×100, then exactly `d` fraction digits, `%` | ×100, then `d` significant digits, `%` | yes |
| `scientific` | a mantissa with `d` fraction digits (`toExponential(d)`) | `d` significant mantissa digits (`toExponential(d − 1)`) | yes |
| `fraction`, `fraction_adv` | their own tolerance and denominator caps | — | no |
| `custom` | the pattern owns precision | — | no |
| pack formats | the pack's `apply` owns everything | — | no |

The resolver clamps `places` to `0–20` and `sigfigs` to `1–21`, while the Format Controller popup caps the digits input at `20` in both modes (making 21 significant figures unreachable from the UI). Switching from `places` to `sigfigs` raises `0` to `1`. The default is `d = 2` places, so `scientific` renders `1.23e+4`.

## Units on the FC

- **Unit registry:** `UNIT_ANNOTATIONS` lists all Format Controller units, each with an id, display label (such as `" km"`, `"°"`, `"$"`), group, and optional `prefix` flag for currencies. Built-in groups are angle (°, rad, grad), length (m, km, cm, mm, in `"`, ft `'`, mi), mass (kg, g, mg, lb, oz), temperature (°C, °F, K), time (s, ms, min, hr, day), area (m², km², ha, ft², ac), volume (m³, L, mL, gal), speed (m/s, km/h, mph), data (B, KB, MB, GB, TB), currency ($, €, £, ¥), and custom, plus `none`. Packs can register additional units via `registerPackUnits` into an existing group or a new group with its own `groupLabel`.
- **Lookup and compatibility:** `unitById` falls back to `none` for unknown ids, and `isFcUnit` checks whether an id belongs to the Format Controller registry when mapping Convert units onto Format Controller units. `unitsCompatible(a, b)` returns true when either side is `none` or custom, or when both belong to the same group. `formatMismatchStore` tracks Format Controllers cabled to a socket carrying an incompatible unit group, updated by the canvas connection pipe.

Tests: `formatAnnotationStore.test.ts` verifies `unitsCompatible`, `unitById`, and `formatMismatchStore`.

## The annotation store

`formatAnnotationStore` stores each Format Controller's annotation keyed by `nodeId::socketKey` and maintains a per-node index because every value box queries `getForNode` on render. Since a node has at most one Format Controller per socket lookup, `getForNode` returns the annotation attached to any of its sockets. `clearNodes` clears node-specific state while keeping pack unit and format registrations intact because those are global extensions. The store registers its cleanup callbacks with the node-store registry ([[stores#The rules]]).

Tests: `formatAnnotationStore.test.ts` ("formatAnnotationStore") verifies key resolution and ensures that a node id sharing a prefix with another node id never collides with it.

## The FC card

Code: `nodes/formatController.ts`

- **Type resolution:** Format Controller reconciliation (`fc.rs`, `reconcileFcs`) assigns each Format Controller the concrete type of its attachment point: for a docked Format Controller, the host's output type resolved upstream through wildcard passthroughs (with cycle guards) or the host input's own type; for a free Format Controller, the first concrete type on the cable into `in` or the socket fed by `out`; otherwise `trueany`. `settle` mirrors that type onto both of the Format Controller's own sockets (which it owns per [[socket-lattice#Each port owns its socket instance]]) and returns `false` when nothing changed.
- **Surviving retypes:** Changing socket types never resets `format`. `effectiveFormat()` computes the active style: wildcards honor the saved pick, a date socket with a non-date pick displays `date_dmy` (avoiding raw serials), and a non-date socket with a date pick displays `auto`. Saved picks outside the current family remain inert rather than being wiped ([[C118]] formatTravelsWithValue), preventing values typed only at runtime (such as Script outputs transitioning through wildcards on load) from losing a saved date style.
- **Annotation target:** `refreshAnnotation` writes the annotation exclusively to the box feeding `in` and only while `in` is connected, so disconnecting the cable reverts the upstream display. Docking is purely positional; wiring determines behavior. The Format Controller tracks every socket it has annotated, deletes stale entries when wiring changes, and exposes the first annotated socket through `annotatedSocket()` for mismatch checks.
- **Lookahead for Convert:** Reconciliation walks up to 32 hops forward from the Format Controller through pure passthroughs to detect a downstream Convert node, and `settle` stores that Convert's from-unit in `dictatedFromUnit` (the one graph topology fact unavailable to `data()`).
- **Computation (`data()`):** `data()` calls the core's `format_controller` (`nodes/docs.rs`), which inspects the first `UnitCell` in the input value (scalar or 1-D list cell) or falls back to a matrix's table unit. The inherited unit is that cell's `display` unit, or the Format Controller unit id matching its base unit. A dictated unit populates the dropdown only when the Format Controller's unit is `none`, allowing an authored unit to stand so genuine unit clashes surface as Convert errors ([[C25]] firstClassUnits). `lockedByConvert` is true when a dictated unit matches the Format Controller's unit, and `forwarding` is true when a unit-bearing value arrives without a Convert lock. While forwarding, the Format Controller unconditionally mirrors the inherited unit so a stale selection under a locked dropdown is never treated as a re-authored unit in `applyFcUnit`. The node outputs the value tagged via `tag_fc_unit` and marks itself `unitAware` because it re-displays and clash-checks incoming tags.
- **Docking lifecycle:** `dockSelf` runs once after `editor.addNode` (once the saved host exists in the editor) and only records the dock; callers run reconciliation once after loading the full graph. `undock` removes both the annotations and the dock. `releaseDock` clears docking identity while preserving the annotation and must clear `hostNodeId` so a subsequent load does not resurrect the dock from a stale id. `width` and `height` initialize to `116 × 64` estimates corrected by the card's resize observer after first paint.
- **Card UI (`FormatControllerNode.tsx`):** The Format Controller card has no header and renders its own single-stroke accent ring (`frameless`), showing a `!` corner badge on unit mismatches. When docked, the connecting socket aligns directly over the host socket so only the host dot appears. Every style row keeps fixed back and forward arrows indicating backward application and forward propagation, and selecting `—` displays the muted upstream-style hint below the dropdown. The advanced tier appears inside the format cluster above the unit row—closed by the expander row—so freely re-formattable display controls never interleave with lockable units. Empty or invalid digits inputs fall back to `1`, and switching to sig figs bumps `0` to `1`. Any selection that changes card height (style row count, chip or inherit mode, advanced tier toggle, or a view change resizing the host) re-centers a docked Format Controller on its host after layout.

Tests:

- `fcDockReload.test.ts` ("a docked FC keeps its saved date style through load-time type hops") verifies that a saved pick survives resolution through `trueany` and that a date pick on a number socket stays inert with `effectiveFormat()` returning `auto` until a date socket returns.
- `fcSeedFormat.test.ts` replays the personal-finance seed's load sequence (all nodes, each cable in file order with FC reconciliation after each, then docking) and verifies that every money Format Controller's selection and written annotation resolve to dollars.
- `coreFcReconcile.test.ts` checks frozen reconciliation outputs across every seed graph three ways and across 300 seeded graphs of Format Controllers, Displays, and Converts, validating each Format Controller's type, dictated Convert from-unit, and Convert arrows.

## Where the model is enforced

- **Single source of truth (`formatModel.ts`):** `familyOf`, `controlsFor(family, style)`, and `precisionApplies(style)` serve as the sole source for both popup controls and format resolution. The advanced-tier predicates (`groupingApplies`, `scaleApplies`, `negativeApplies`) are spot-checked rather than exhaustively enforced as a table.
- **Shared precision delegation:** `applyFormatStyle` delegates precision to the shared resolver for every style except `scientific`'s inline digit clamp.
- **Strict popup gating (`FormatControllerNode.tsx`):** The Format Controller card renders every row—including the `customPattern` field—strictly from `controlsFor`, without inline `isDate`, text-type, or `format === "decimal"` checks. The unit dropdown's `disabled` flag under a unit lock is the only modifier outside `controlsFor`, leaving presence controlled by the family and editability controlled by the lock.
- **Unified display lookup (`resolveDisplayAnnotation`):** Every display surface resolves its format through `resolveDisplayAnnotation(nodeId, socketKey?)` (`valueDisplayFormat.ts`), checking the direct Format Controller first, then the carried `outAnnotation`, then any trailing Format Controller's `downstreamAnnotation` on the owning editor. This covers `ValueDisplay` (cards, scalars, and list cells), `InlineOutputRows` (per socket), `DisplayNode` and `TableDisplay` (matrix cells), `inlineRefDisplay` (Note and Report refs), `CableInspector`, `PinLayer`, and collapsed-group readouts. Booleans format via `applyLogicalStyle`, text via `applyTextCase`, and numbers via `formatNumberWithAnnotation`. A `UnitCell` under an annotation whose `unit` is `none` retains the cell's own display unit (`annotationForValue`) so the annotation controls style while the value owns its unit. Frames, Cubes, and the table popup grid format per column.
- **Multi-output resolution and date typing:** `resolveDisplayAnnotation`'s optional `socketKey` targets a specific output on multi-box nodes; when omitted, outputs are checked in declaration order. Values render as dates only when the producing output socket declares a date type (`nodeOutputElemFamily`), never by inspecting cell shapes.
- **Unannotated date display (`dateFormatDisplay`):** When no Format Controller is attached, `dateFormatDisplay` converts date serials to text. Serials with a fractional time component (such as `46000.5` or `NOW()`) render with date and time (`09-Dec-2025 12:00`), whereas whole serials render as dates only. `dateFormatDisplay` processes lists cell by cell: error cells keep `#CODE!`, blank cells stay blank, non-finite serials display `NaN` (matching Frame date columns; [[C58]] tableInputRawText), and text or logical cells pass through unchanged. When a Format Controller is docked, `dateFormatDisplay` does nothing because the Format Controller owns date formatting.
- **List previews and unannotated units:** In text list displays, missing cells print `null` and error cells print their code. Inline output rows display at most three cells followed by `…`, and missing values display `—`. Without a Format Controller, a `UnitCell` displays as `"magnitude unit"` in its authored display unit; with a Format Controller, it displays in the Format Controller's unit whenever the two units are commensurable.

Tests:

- `formatModel.test.ts` enforces the control truth table across an exhaustive `Record` over `SocketDataType` (so adding a socket type triggers a compile error until classified) and sweeps `familyOf` and `precisionApplies` exhaustively.
- `valueDisplayAnnotation.test.ts` verifies the three-step `resolveDisplayAnnotation` lookup (walk specified in [[unit-flow#The format annotation]]), unnamed multi-output fallback order, and `annotationForValue` behavior for dimensioned cells, carried `none`-unit formats, and authored units.

## Out of scope

- **Visual design of the Format Controller card:** This spec defines the control matrix and formatting rules rather than pixel layout.
- **Number styles on logical or text values:** Logical and text values cannot use number styles directly (such as formatting `TRUE` coerced to `1/0`); the type gate is strict and requires an explicit Cast node first.
- **Locale switching:** All formatting uses a single fixed locale, `APP_LOCALE` (`locale.ts`, `en-US`), rather than the browser locale, matching `toLocaleString("en-US")`.
