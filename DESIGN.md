---
name: Solenoid
description: A node-based computation graph tool, an Excel alternative for data tables.
colors:
  accent: "#f5b914"
  surface: "#1e1e1e"
  surface-sunken: "#141414"
  surface-raised: "#262626"
  border: "#2d2d2d"
  border-strong: "#3a3a3a"
  text: "#e8e8e8"
  text-bright: "#f3f4f5"
  text-dim: "#9aa0a6"
  text-muted: "#80868e"
  canvas-bg: "#0b0b0b"
  sock-number: "#f5b914"
  sock-string: "#c8e040"
  sock-date: "#de7cb0"
  sock-complex: "#56b4e9"
  sock-logical: "#3173e0"
  sock-table: "#e17c00"
  sock-frame: "#7b64ed"
  sock-lambda: "#00b862"
  sock-any: "#8a8f98"
  danger: "#e0473a"
  success: "#2fae7a"
  warning: "#d9a93b"
typography:
  display:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.2
  title:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.3
  value:
    fontFamily: "Atkinson Hyperlegible Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.3
rounded:
  xs: "3px"
  field: "4px"
  chip: "5px"
  card: "8px"
  lg: "12px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
components:
  node-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    width: "180px"
  value-input:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    typography: "{typography.value}"
    rounded: "{rounded.field}"
  button-icon:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    size: "28px"
  button-pill:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
---
<!-- [[components#The design system]] -->

# Design System: Solenoid

## 1. Overview

**Creative North Star: "The Instrument Panel"**

Solenoid is built around legibility before anything else. The typeface is the Braille Institute's Atkinson Hyperlegible family. The type runs small and dense because a working graph wants information per pixel, not whitespace theater. The accent color is user-swappable at runtime.

This system explicitly rejects three looks. It is not a generic SaaS or AI-startup dashboard: no purple gradients, no hero-metric cards, no glassmorphism, no rounded-everything template. It is not a childish or playful no-code toy: no bubbly cartoon blocks, no oversized friendly shapes. And it is not skeuomorphic or cluttered: no faux-3D bevels, no shadow overload, no chrome competing with the graph.

**Key Characteristics:**
- Dark-default workbench with a fully mirrored light theme.
- Small, dense, hyperlegible type. Information per pixel over whitespace.
- Flat at rest; elevation and glow appear only as a response to state.
- Fast, short, functional motion. The two choreographed moments (load reveal, AI-apply
  reveal) are deliberate showpieces, not a license.
- A popup opens the instant it is asked for: until its body is drawn it shows one neutral
  shimmering block, never a spinner or an empty box.

## 2. Colors

A neutral workbench carrying a typed, saturated socket palette and a single swappable accent.

### Primary
- **Gold Accent** (`#f5b914`): The single interactive accent — the brand coil's gold, shared with the number socket. Marks focus (input field borders), the brand wordmark, and selection glows. Overwritten at runtime by the theme store (the user can pick any palette slot), so treat it as a role, not a fixed hue.

### Neutral
- **Workbench** (`#1e1e1e`): The raised chrome surface. Node bodies, menus, popovers. In light theme this becomes a near-white off-white (`#fbfcfd`).
- **Recess** (`#141414`): Sunken fields. Inputs, value and result boxes, button backgrounds. The brightest layer in light theme (`#ffffff`), so fields read as familiar input boxes.
- **Raised Fill** (`#262626`): Hover and selected fills inside chrome.
- **Canvas Void** (`#0b0b0b`): The graph canvas, a shade darker than every card so nodes lift off it. Light theme uses `#eef1f5`.
- **Hairlines** (`#2d2d2d` border, `#3a3a3a` strong, `#2a2a2a` subtle): Borders and dividers. Thin and quiet.
- **Ink** (`#e8e8e8` text, `#f3f4f5` bright, `#9aa0a6` dim, `#80868e` muted): The text ramp, brightest reserved for emphasis, muted for secondary labels. The muted tier clears WCAG AA 4.5:1 on the card/sunken surfaces. Light theme inverts to dark inks (`#1b1e23` down to `#6a717b`).

**A palette replaces this whole neutral ramp** — canvas, window, the three surfaces, the three borders, the four inks, per theme mode (`BUILTIN_CHROME` in `palette.ts`). The rest of the neutral chrome (panels, overlays, button hover, the gauge track, the selected cable, light-theme shadows) DERIVES from those thirteen by fixed mixes, so a palette moves one ramp rather than forty tokens; the mix steps are calibrated against App.css's own literals, not eyeballed per palette. The hexes above are the **Default** palette, which authors no ramp of its own because it IS this section. The others each carry chrome their identity earns: Muted lifts off near-black onto a soft charcoal, Colorblind-safe goes fully achromatic and a step crisper so the Okabe–Ito hues carry the whole type signal, Solarized adopts its own canonical base03…base3 ladder, Equinox drops the last of the blue cast, Orchard trades the near-black workbench for an earth-tone cream, Blueprint puts the whole instrument on a cyanotype ground where the canvas dot grid reads as drafting paper, Dawn and Dusk takes the plasma colormap's two ends (a purplish-burgundy dusk under cream ink, a pale sunrise-apricot dawn under plum ink), and Neon pushes Default's ramp to near-black grounds and near-white inks (the reverse in light) so its hot slots glow off a stark workbench.

**The two tinted ramps follow the live accent** (`CHROME_HOME` / `adaptChrome` in `palette.ts`). A tinted ramp has a hue, and the accent is user-swappable, so Orchard and Blueprint declare the accent slot they were authored against (green and blue respectively) and the ramp rotates by the hue delta to the selected accent — a vermilion accent turns Blueprint into a red-line print, a pink accent turns Orchard's cream to blossom. The rotation runs in OKLCh and holds every key's chroma and relative luminance, so it may retint but never relight and never strengthen: the tint carries exactly the authored intensity, and the structure and contrast relationships below are exactly the authored ones under any accent; at the home accent the authored hexes pass through byte-identical. **OKLCh here is the allowed override** (§Tertiary): a chrome rotation crosses hue regions, and HSV/HSL saturation held across that trip reads as paper in Orchard's yellow band but as a heavy color wash in pink or blue — the failure the first cut shipped. Each tinted ramp may also carry a tint band: as it follows the accent its tint stays full only where it reads well. Orchard's light paper keeps its strength in cream, tan and ochre and quiets toward Blueprint's level at cool and pink hues; Blueprint's deep ground keeps its strength from teal round to red and quiets toward yellow, where a deep tint turns to mud. The ground stays in character and the accent stays the color you notice. The other palettes hold still on purpose — Solarized's ladder is a lifted identity, Colorblind-safe and Equinox are achromatic by brief, Muted is about glare rather than hue, Custom is exactly what its author picked — and an achromatic accent (the neutral cycle, the gray slot) leaves an adaptive ramp authored.

It is all or nothing per palette (paletteAllOrNone) — a partial ramp derives nothing — and it is **not** a license to renege on the STRUCTURE above. Machine-checked over every ramp, the Default baseline included: canvas darker than card, dots legible without shouting, the field brightest in light and a recess in dark, hover fill stepping toward the ink, three border tiers stepping outward, four ink tiers stepping down in contrast.

**The 4.5:1 ink contrast stated in this section is a promise of two palettes, not of the system** (paletteAllOrNone): `Default`, the experience nobody chose, and `Colorblind-safe`, whose brief is legibility. Those two are machine-checked. The rest are aesthetic opt-ins whose value is fidelity to a look, and a palette lifted from a low-contrast source is allowed to be low-contrast — Solarized sits near 3:1 by design, and an earlier pass that forced it up to AA ended up shipping something that was no longer Solarized. Do not "fix" an aesthetic palette's contrast upward; a reader who needs the guarantee has two palettes that make it.

### Tertiary (Typed Socket Palette)
The socket colors are the system's real palette: each data type owns a hue so a cable's color tells you what flows through it. They are tuned to stay distinguishable across common color-vision deficiencies, and array and matrix variants are systematic siblings of their scalar (a darker, desaturated shade for lists; a punchier, deeper, hue-shifted shade for tables/matrices).

**Color steps run in HSV by default** (`palette.ts`): the same space as `themeAccent` / `darkenAccent` / `socketRingShade`, so the family is tuned on one set of axes and each knob does exactly one thing. Do NOT reintroduce an RGB multiply or an HSL step. **OKLCh is the override where a step makes a large perceptual move** (author 2026-11-03), such as turning a hue or crossing hue regions, because HSV's hue angle and value aren't how eyes see color: the same HSV step reads strong in one family and faint in another. So the list sibling is an HSV step (value ×0.85: it only darkens, alike in every family), and the matrix sibling runs in OKLCh (`oklchShade`: lightness ×0.91, hue −12°), where HSV's −11° had turned gold's matrix 25° into orange and barely moved sky's. The socket RING is a fixed HSV value drop rather than one translucent black.

- **Number Amber** (`#f5b914`): scalar numbers. List sibling `#d09d11`; its table sibling `#e99900` is `--sock-table`, the number table.
- **String Lime** (`#c8e040`): scalar text. List sibling `#aabe36`.
- **Date Orchid** (`#de7cb0`): scalar dates. List sibling `#bd6996`.
- **Complex Sky** (`#56b4e9`): complex/scalar-or-list. Matrix sibling `#24a3ca`.
- **Logical Blue** (`#3173e0`): booleans (TRUE/FALSE), with list/matrix siblings `#2a62be` and `#006db5`. Purple until 2026-11-03.
- **Frame Violet** (`#7b64ed`): named-column frames and cubes.
- **Lambda Green** (`#00b862`): lambda values, charts, and documents.
- **Any Gray** (`#8a8f98`): untyped sockets (`trueany` is the same gray as a hollow,
  border-only ring).

### Status (semantic state)
A small reserved set for failure and state feedback. Each is a token drawn from a palette slot, so a palette restyles it with everything else; code never writes the hex.
- **Danger** (`--sol-error`, the `vermilion` slot; Default `#e0473a`): error values (the `#CODE!` badge, the error explanation panel), error text and status dots, destructive-action hover. A darker border or lighter text is a `color-mix` of the token, never a separate hex.
- **Success** (`--sol-ok`, the `green` slot): a true/ok state, e.g. a boolean input reading 1, a KPI moving the good way, a met target.
- **Warning** (`--sol-warn`, the `gold` slot): caution, out-of-range, stale and loading states.
- Status-colored **text** mixes the token 70% toward `--text` so it reads on a pale card as well as a dark one.

### Named Rules
**The Quiet Accent Rule.**
In the WORKING CHROME — panels, bars, buttons, menus, dialogs, section headers — color conveys
type or state: a socket, a cable, a focus ring, a selection glow, a status badge. Don't inject
accent or socket hues there for visual interest. But the app is not colorless by doctrine;
decoration is real and deliberate, in named homes: **brand marks** (the wordmark, the desktop
accent window border, the top-bar art slot), **user-authored color** (note and group tints,
theme palettes, report palettes, chart colors), and **opt-in flourishes** (cable flow beads,
the load reveal, the AI-apply reveal), and **card illustrations** (author 2026-10-26: Sunrise / Sunset's day arc,
as wide as the day is long, and Weather's sky icon for the current condition; `CardArt.tsx`, drawn
in `--art-sun` and `--art-rain`, which follow the palette's gold and sky slots). The rule's actual content for an agent: NEW decorative
color is an author call, never a default you reach for — when unsure whether a color is meaning
or mood, keep the chrome neutral and ask.

**The Opaque-Chrome Rule.** Bars, panels, popovers and floating overlays fill with `--surface`
(via `--panel-bg` / `--overlay-bg`) and never let the graph show through; a chrome surface that
needs a `backdrop-filter` to stay readable is the glassmorphism §1 rejects. Alpha stays where it
IS the effect: modal scrims and the compute curtain (they dim what's behind on purpose), tint
washes over an already-opaque surface, user-authored group and note fills (a group body must show
its members), and glows, shadows and rings.

**The Nearest-Accent Rule.** There are two accents in play — the app's (`--accent`, the user's theme pick) and the surface's (`--node-accent`, the type color tinting a node card's or a value popup's header). Inside a surface that carries its own accent, the surface's wins: its focus rings, drop targets, active states and filled actions all resolve `var(--node-accent, var(--accent))`, so the fallback hands app-level chrome — the command palette, Settings, the Navigator, the accentless dialogs — the app accent untouched. An app-accent ring inside an accent-tinted card puts two unrelated hues on one small surface and reads as a mistake. An accent FILL additionally needs its ink from the matching pair (`--node-accent-ink`, derived per surface); `--accent-ink` is computed for the app accent's hue and goes unreadable on any other.

**The Sibling Rule.** Array and matrix socket colors are never free choices. A list is a darker, desaturated shade of its scalar; a table/matrix is a punchier, deeper, slightly hue-shifted shade. Introduce a new typed color only as a systematic sibling, never an arbitrary new hue.

**The Tinted-Box Rule (author 2026-11-05).** A strong colored border is never drawn around an untinted inside. A box with
a full-strength border all the way round tints its whole inside to match, as a Note (`--note-bg`), a group body or a
colored dashboard box does. A block with a header and a body is drawn the way a node card is (`CardFrame`): the header
tinted at `--header-tint` and capped in the color on its top three sides, the body in a neutral 1px border
(`--border`, stepping to `--border-strong` on hover) with a neutral divider under the header (the color's dark shade in
light theme). A colored border around a neutral body, or a colored box of rows nested inside another surface, reads as
an alarm; one colored rule under a title is the light touch when a page only needs to say whose it is.

**The Accent-Mix Ladder.** Every accent-derived shade is a `color-mix` of the surface's accent at a NAMED rung — never an ad-hoc percentage. The rungs live as CSS vars in `App.css`; the mix target is chosen by role at the use site:
- `--mix-hairline` (30%) toward a border color — tinted hairlines (markdown table edges, strip separators).
- `--mix-edge` (45%) toward `--border` — a structural edge on a field or bar.
- `--mix-emphasis` (60%) toward `--border` — the quiet-emphasis edge: an operation selector at rest, an active step.
- `--mix-ink` (55%) toward `--text` — accent-tinted glyphs and labels (header titles, chevrons, swatches).
- No rung: accent TEXT that reads at full strength (a Constant's symbol, a unit beside a value, an active sort arrow) is `var(--node-accent, var(--accent))` itself. `--node-accent` is already themed (`themeAccent`: full on the dark canvas, dimmed in light), so a mix toward `--text` on top of it only washes it out.
- `--mix-glow` (28%) toward `transparent` — the selection glow alpha.
- `--mix-ring` toward `--ring-into` — the selection ring: 70% toward `#fff` in dark, 80% toward `#000` in light (the light nerf; a ~70% mix toward black reads as a harsh near-black frame over a pale card).
Tint FILLS stay separate: the header band uses `--header-tint` (22% dark / 52% light) toward `--surface`; translucent washes (active rows, count pills, chips) run loose at 12–22% toward `transparent` and are not yet rungs. A new accent shade picks the rung whose role matches; needing a new percentage means proposing a new rung here, not inlining a number.

## 3. Typography

**Display Font:** Atkinson Hyperlegible Next (with system-ui, sans-serif)
**Body Font:** Atkinson Hyperlegible Next (with system-ui, sans-serif)
**Value/Mono Font:** Atkinson Hyperlegible Mono (with ui-monospace, SFMono-Regular, Menlo, Monaco)

**Character:** One legibility-first family in multiple weights, paired with its monospaced sibling for values and code. Atkinson Hyperlegible was designed by the Braille Institute to keep easily-confused glyphs (I/l/1, O/0, b/d) distinct at small sizes, which is exactly the constraint a dense node graph imposes. The pairing contrasts on a single axis (proportional vs monospaced), not on competing personalities.

### Hierarchy
- **Display** (600, 20px, 1.2): Overlay and panel titles, e.g. the Function Reference. Rare; the system runs small.
- **Title** (600, 14px, 1.3): Node headers, menu and section headings.
- **Body** (400, 12px, 1.4): The base size. Node body text, menu items, descriptions.
- **Label** (400, 11px, 1.3): Field labels, the socket legend, secondary annotations.
- **Value** (mono, 12px, 1.3): Computed results, numeric literals, formula text. Monospace so digits align and values read as data.

### Named Rules
**The Hyperlegible Rule.** The UI face is Atkinson Hyperlegible Next and the value face is Atkinson Hyperlegible Mono. This is a fixed accessibility constraint, not a style choice. Never substitute a generic geometric sans for "polish"; the glyph disambiguation is the point.

**The Small-and-Dense Rule.** Body is 12px and labels are 11px. The graph wants information per pixel. Do not inflate type for breathing room; rhythm comes from spacing and grouping, not from large headings.

**The Wrap Rule.** Text that wraps to more than one line picks a wrap style; greedy wrapping is for text that never wraps. Two styles, and the choice is the block's job:
- `text-wrap-style: balance` — short blocks whose silhouette is read as a shape: headings, dialog messages, toasts, and the sentence-length empty states inside a narrow node card. Browsers cap balancing at a few lines, so this is wrong for body copy.
- `text-wrap-style: pretty` — running prose: help markdown, catalog and socket descriptions, settings notes, and the user's own writing in a Note or Report body. It keeps lines full and only rebreaks the tail to kill a one-word orphan.

`text-wrap-style` inherits, so a body of rendered markdown sets `pretty` once on its container rather than per block: it then reaches table cells and whatever bare text the renderer emitted, not just the `<p>`s. Two consequences of doing that. A block inside it that must stay greedy resets to `auto` (`.sol-md pre` — rebreaking a wrapped code line moves the break away from where the code reads), and the container must not be an ancestor of the editing textarea, or prose rebreaks under the caret as it is typed. The Note and Report both put the rendered view and the textarea side by side as siblings, which is what makes this safe.

Always the `text-wrap-style` longhand, never the `text-wrap` shorthand. The shorthand also sets `text-wrap-mode`, so it silently resets a `white-space: nowrap` on the same element into wrapping text (`.solenoid-alert__msg` is one ellipsis-clipped line by design and would have broken). `cssSyntax.test.ts` enforces the longhand and the two allowed values. Both degrade to greedy wrapping where unsupported, so no fallback is needed.

## 4. Elevation

The system is flat at rest and uses elevation only to communicate state. Cards sit on the canvas with no shadow at all; depth is the tonal step between the canvas and the slightly lighter card. (A 1px card seam was tried and dropped as imperceptible.) Real lift is reserved for two things: floating overlay chrome that must read above a busy graph, and state feedback (hover, selection).

### Shadow Vocabulary
- **Card seam** (`--shadow-card`, `0 1px 0 rgba(0,0,0,0.4)`; light `0 1px 2px rgba(20,30,50,0.08)`): NOT a card shadow any more. Survives only under small in-card popovers (the note's field picker, the formula editor).
- **Popover lift** (`--shadow-pop`, `0 4px 14px rgba(0,0,0,0.2)`): Menus, popovers and every popup window, the big ones (the table popup, the Report, the Function Reference) included; a popup is not lifted harder for being larger. Light theme softens to `rgba(20,30,50,0.06)`.
- **Overlay lift** (`--overlay-shadow`, `0 4px 14px rgba(0,0,0,0.3), 0 1px 4px rgba(0,0,0,0.2)`): Floating chrome that sits above the graph (socket legend, minimap, pins, alerts). Layered so it reads over busy content without pooling under the element. Light theme softens to `rgba(20,30,50,0.09)` / `rgba(20,30,50,0.05)`.
- **Dock edge** (`--dock-shadow`, `-4px 0 14px rgba(0,0,0,0.2)`; light `rgba(20,30,50,0.06)`): The right docks' (Inspector, docked Report) leftward lift, the top bar's popover lift turned sideways, since the docks and the bars are one layer of chrome; a palette derives both from its ink in light mode. Deliberately minimal — the dock pushes the canvas, but cards scroll off the page under its edge and a bare border reads flat there. Docks sit below the header's z, so this can never spill over the bars.
- **Selection glow** (`box-shadow: 0 4px 14px <node-accent>/28%`): An accent-tinted glow drawn from the selected node's own type color, not a neutral shadow.

### Named Rules
**The Flat-By-Default Rule.** Surfaces are flat at rest. Shadow is a response to state (hover, selection) or a job (an overlay floating above the graph), never a default decoration. A node at rest casts no shadow.

## 5. Components

### Buttons
- **Shape:** Two families. Round icon buttons (28px, `border-radius: 50%`) for canvas tools, and pills (`border-radius: 999px`) for grouped toolbar controls and segmented controls.
- **Default:** Sunken background (`--surface-sunken`), 1px neutral border (`--border`), body-color icon/text. Quiet and recessive.
- **Hover / Active:** Background lifts to `--btn-hover`, border steps to `--border-strong`. No color injection; the button stays neutral.
- **Confirming action** (one per dialog at most — Save, Done): the exception to the neutral rule. Filled with its surface's accent and its matching ink, so the button that commits a change reads as belonging to the thing being changed. Every other button in the same dialog stays neutral; two filled buttons in one footer is the misuse.
- **Label case (author 2026-09-16):** a button's visible text is Title Case ("Add Condition", "Form Layout", "Copy Details"; a callable function name stays ALL CAPS: "Add LAMBDA"). No `+` glyph and no "Add a …": the verb and the noun are the whole label, and "Add" itself goes when the noun alone names the action (the Frame Input's "Form Layout"). Tooltips and `aria-label`s stay sentence case ("Remove this step").
- **The input card's edit button (author 2026-09-29):** Frame Input and Table Input open the body with a centered button two thirds of the card wide, Edit Frame or Edit Table (`CardOpenButton`): the card's full accent as the fill, its ink (`--node-accent-ink`, which `NodeCard` publishes) as a semibold label, no icon. It opens the same editor as the chip at the foot of the card; the chip stays. An input card is where data is authored, so its front door reads first-class and never like a value. It is the one accent-filled control on a card body; a new one is an author call.
- **Icon-only buttons use EVEN-sized icons** (an even content box + an even icon = whole-pixel centering; odd sizes rasterize blurry and shift with browser zoom). Draw dividers with an inset `box-shadow`, never a layout border. Never a text `×`/`✕` for a close button — `components/CloseIcon.tsx`. A genuinely asymmetric glyph gets fixed in the path by ink centroid (an art call, not the parity rule).

### Inputs / Fields
- **Style:** Sunken background (`--surface-sunken`), 1px border (`--border`), 4px radius. Value text in the mono face. Reads as a familiar input box, especially in light theme where the field is the brightest (white) layer.
- **Focus:** Border shifts to the accent (`--accent`). No glow, no ring; a single colored border edge.
- **Edits commit on Enter / clickaway, never per keystroke** ([[B19]] spreadsheetHabits; like an Excel cell). Drafts stay local while typing; Escape reverts. `useDraftCommit` (`inlineInput.tsx`) is the mechanism; never call `processGraph()` from a text field's `onChange`. Discrete picks (dropdowns, checkboxes, sliders) apply immediately.

### Op pickers (the accent's one home on a card body)
A card body holds two kinds of pick, and they are different things all the way down ([[C26]] opArgDistinct):

| | **OP** | **ARG** |
|---|---|---|
| What it is | Which operation the card performs. Its values are ops: each a top-level formula function and an Add-menu name. | A parameter of the card's one function: a sort order, an aggregator, a pad side, a view. |
| Field | `op` | its own name (`order`, `agg`, `side`, `view`, `condition`) |
| Component | `OpSelect` (dropdown) / `OpToggle` (segmented) / `OpCycle` (the type button) | `ArgSelect` (dropdown) / `SegToggle` (segmented) |
| On the card | Hoisted to the top of the body, 2px accent edge at `--mix-emphasis`: the op reads before the inputs it shapes. | Neutral, sits in its row. |
| Add menu | Searchable per op ("Chart: Column"). | Not a row; its words ride the host leaf's `keywords`. |
| Formula surface | A function per op (`ISEVEN`, `NORM.DIST`). | A parameter of the host's function: `SORT(list, index, order)`, `RUNNING(op, list, [window])`, `PADTEXT(text, width, [side])`. |
| Declared in | `NODE_OPS` (`nodeOps.ts`) | nowhere |

A family has at most one OP; the op picker is the only body control that spends the accent (the input card's edit button, § Buttons, is the named exception), and it is the only control that hoists. `OpCycle` is the column type button in the accent, one press cycling the op; it rides the field it types instead of hoisting (Value Input's type, beside its entry). Everything else in the body stays neutral. There is no flag, `kind` or attribute that moves a control from one column to the other: the field name and the component are the whole classification, and the tests hold both directions (a string `op` field ⇔ a `NODE_OPS` family; `OpSelect`/`OpToggle` ⇔ bound to `op`; `ArgSelect`/`SegToggle` never bound to `op`).

**Type icons (author 2026-09-29).** A value type is drawn by one icon wherever a control picks or shows it: `#` Number, `Aa` Text, the date picker's calendar (`CalendarIcon`) for Date, a checkbox for Boolean, a double-struck C for Complex (`TypeIcon.tsx`). That covers the type segments (List Input, Table Input, Cast, Split Frame, Get Column, Add Column, a formula card's result type), the column type button, the (i) legend and the Pivot chips. A Cube column with no type stays `–`, Fx stays `Fx`, and a word option in the same row (`All`, `Auto`) stays a word. The tooltip names the type, and an icon segment takes its tooltip as its accessible name. A dropdown keeps the words.

The sorting question for a new pick: *would the user search the Add menu for this value by name, and call it as a function?* Yes → OP. No → ARG, whatever it looks like on the card. Chart's type is an OP (Column, Line, Scatter are things you search for), and so are Proportion's Treemap/Waffle, and Record's Card/Gallery/Board: "treemap" or "kanban" typed into the Add menu must land on a row that says so ("Proportion: Treemap"). A figure family has no formula surface, so its ops are search names only; that is still an OP. Running's aggregator is an ARG (`RUNNING(op, …)`), while Aggregate's is the OP (SUM *is* the card). Neither per-op names (`RUNNINGSUM`, …) nor zero names is the argument form; both were tried on 2026-08-10 and both were wrong.

### Card sections (author 2026-09-29)
A run of related rows on a card body can sit under a small uppercase caption (`CardSection`). Two uses, and only these:

- **A folding section** holds rows secondary to the card's job: Value Input's Format, Cast's Separators, Frame Input's Advanced (λ inputs, Form Layout, Card Layout), XLOOKUP's Options (If not found, match and search modes), the long connection cards' Options (Local File and Web Source: All matching, Dates; Weather: past and forecast days; Data Feed: the date range; Vault Folder: Date in name; each ending on Auto-refresh), and the Calendar of Schedule, Gantt and Earned Value (Holidays, Weekend, hours and day-counting), plus Schedule's Rules (critical paths, progress), and Chart Builder's secondary rows when its chart offers more than ten (Columns, Style, Axes, Color scale, and the Gantt's Timeline, Shown and Calendar; the title, axis labels and font size stay above). The caption wears a chevron, hung in the body's left margin so the caption text stays aligned with the rows. A section starts open when anything inside is set away from its default or wired, and folded otherwise. Folding a section with a wired socket tucks its sockets onto the caption row, several behind a pill and one as its own dot, exactly as a collapsed card does, so no cable ever loses its end. While a pill stands there it replaces the chevron, and the pill and the caption are both the button that reopens the section. The fold is liquid: the wired dots stretch as they run up into the caption and fuse into a swelling blob that wobbles and settles into the pill, and unfolding buds droplets off the pill that neck, snap and spring into their rows (skipped under reduced motion). The liquid keeps each socket's ring, its own darker shade, around every drop and neck, and each wired cable rides its drop. A hand fold or open is saved with the document (a node's `sections`); a section never touched keeps following that rule.
- **A plain caption** names a run of rows of a different kind from the rows above it: Join's Keys and Reconcile's Columns (column names under the frames they read), Decision Matrix's Normalize and Output, and Chart Builder's "Not used by …" over the options the picked chart ignores.

Not every card gets one. A small card (INDEX, a two-input verb) stays uncaptioned even when its inputs differ in kind, since a caption there is noise; a card's main inputs and its op never sit in a folding section.

### Cards / Containers (the Node Card, signature component)
- **Corner Style:** 8px radius.
- **Width:** Four fixed tiers so every node reads as a uniform unit: 180px default; 210px medium for the date cards and a Value Input keying a date, whose day-name and relative formats need the room (`nodeMedium` in `nodes/kind.ts`); 240px wide for nodes carrying 2D table/frame data or an inline plot, and for Chart Builder, whose option rows need the room (`nodeWide`); 340px extra wide for the cards that draw a chart, a deck of records, or an edit list in the card (Chart, Merge Plots, Conditional Regions, Histogram, Sankey, Proportion, Waterfall, Candlestick, Box Plot, Heatmap, Calendar Heatmap, Vector Field, US Map, Record, Cards, Element, Edit Frame, and the geometry pack's figure cards (Triangle Solver, Unit Circle, Circle Solver, Regular Polygon, Two Points, Polygon from Points, Solid): `nodeXWide`), whose figure or list fills the card. The widest tier that applies wins; a manual resize overrides any of them. Heights stay content-driven.
- **Background:** `--surface` body with a per-node accent-tinted header band. Each node type owns an accent; the header carries a tint of it (`--header-tint`, 22% dark / 52% light), so type is legible at a glance without coloring the whole card. The accent comes from the node's kind (`NODE_KIND_SLOTS` in `nodes/shared.ts`), its family of work rather than its socket type, and a kind names a palette slot, never a raw hex, so retuning a slot moves every card that uses it.
- **Shadow Strategy:** None at rest; the selection glow is the only shadow a card ever casts.
- **Border:** 1px neutral, stepping to `--border-strong` on hover. In light theme the border becomes a darker shade of the node's own accent rather than gray. **The frame paints as ONE SVG overlay** (`CardFrame` in `NodeCard.tsx`: body border + header accent cap + divider) so the strokes can't subpixel-crack under zoom. Never reintroduce painted CSS borders on the card or header (transparent borders there are layout-only); a new card-like surface reuses `CardFrame`.
- **Selected:** A 2px accent ring drawn as a pseudo-element overlay (so it sits above the header and group borders) plus the accent-tinted selection glow. Selection never changes the card's size.
- **Grouped:** Members take a 2px border in the group's color, with a small solid corner triangle marking membership.

### Navigation / Toolbars
- **Style:** Floating pill and icon clusters over the canvas, using the overlay chrome tokens (opaque `--surface` fill, always-on `--overlay-border`, deep overlay shadow) so they read above the graph. Controls are neutral; only their icons and state feedback carry weight.

### Signature: Typed Sockets & Cables
- **Sockets:** A deterministic 12x12 dot straddling the card edge, filled with the socket's type color and an inset ring (`--socket-ring`). Shape encodes type alongside color: circle = scalar, square = list, split square = scalar-or-list, grid = matrix, "F" in a square = frame, flat hexagon = cube, λ in a circle = function, three bars in a square = chart, two text lines in a square = document, hollow square = any data up to rank 2 (`anydata`), hollow ring = anything at all (`trueany`). The full table: `docs/socket-reference.md`.
- **Cables:** Colored by the type they carry, drawn at full curved fidelity at all times. Cables are never straightened, hidden, or shape-swapped during drag, pan, or zoom as a performance shortcut; the curve fidelity is part of the instrument's trustworthiness.


## 7. Voice & copy

Rules for shipped UI text — headings, dialog bodies, What's New slides, tooltips, empty states,
`src/graph/help/*.md`, every `nodeCatalog` description. The house voice is plain and declarative:
name the feature, say what it does, stop. These were distilled from a pass that rewrote the
What's New / About copy (before → after shown).

**Zero learning curve from Excel is a mandate for MECHANISMS, never for prose.** Every element is
self-documenting through hover tooltips (with Excel equivalents), the Socket Legend, the formula
editor's syntax highlighting, per-node descriptions from the catalog, and the Function Reference
overlay (Ctrl+/) — someone who knows Excel but has never seen a node graph needs zero Googling.
The app is visual and is NOT to be explained by elaborate text: the Reference tab docs exist
SOLELY for systems normal usage cannot make obvious (the socket lattice, unit flow). If a legend,
tooltip, glyph or on-screen control already carries it, the text must NOT restate it
(`data-types.md` once held a nine-row shape table rendered directly beneath the Socket Legend
that already draws and labels all nine).

**No "Captain Obvious" UI strings.** Never narrate the affordance ("Click to add", "Drag fields
between boxes"), no placeholder sentences, no redundant subtitles restating a name. Prefer a
single muted word over a sentence; nothing over a word; let the control carry the meaning. A
genuine STATE explanation is fine ("— connect a frame" on an empty list explains WHY it is empty).
Descriptions and tooltips never explain wiring (no sockets/cables/"typed or wired"/"flows out"):
wiring is the app. Tooltips are structural only — never dynamic data (names, values); visible
text carries the flexible part. UI copy only — docs and code comments can be as explicit as
needed. The rules below are about tone once the string earns its place.

`uiCopy.test.ts` enforces the machine-checkable subset of this section over the help markdown and
the node catalog: teased counts, the slogan phrases, conventional-affordance narration, chummy
asides, and the em-dash ban over every shipped string, seeds included. The rest stays a human
call. No-trailing-parenthetical is enforced over catalog descriptions, socket docs and Excel notes
only; help and seed prose need a sweep before it can cover them.
**Marketing copy is looser than UI copy** (author 2026-11-06). The What's New slides
(`src/graph/whatsNewSlides.ts`), release posts and the selling list in `docs/release-notes-features.md` may be
casual and funny: asides, second-person banter, a wink at the competition. The rules below are for the app's own
UI. What still holds for marketing: no em dashes, American spelling, and every claim true and checkable. The
UI-copy sweep skips `whatsNewSlides.ts`.

A card **label's** parenthetical is deliberate and stays (author 2026-11-05): "Chart (Recharts)", "DATE (Build)",
"Spectrum (FFT)", "Growth Rate (CAGR)" name the variant or the familiar term, so a review doesn't count them as jargon.

- **A control's own action is a verb, and that is not "imperative tone."** "Cycle Number / Text /
  Date / Boolean", "Open the Problems panel", "Drill in", "Rename" are correct on a button, chip
  or menu item: they name what the control does, the same register as its label. Only a GESTURE
  in front of the verb is wrong — "Click to cycle …" → "Cycle …". Strip the gesture, keep the
  verb. (The third-person rule below is about NODE DESCRIPTIONS, which describe a thing rather
  than offer an action; do not carry it onto controls.)
- **American spelling.** color, not colour. Also gray, center, behavior, labeled, neighbor, meter,
  analyze, normalize, catalog, dialog. Applies to every shipped string; code identifiers and CSS
  classes are a separate matter. `uiCopy.test.ts` enforces this one.
- **No em dashes.** Use a period, a colon, or restructure. The em dash is the tell of the machine-written
  aside. _"the whole app comes with you — toolbar, minimap, zoom"_ → _"…the whole editor. The minimap,
  zoom, right-click menu…"_
- **Name the feature; don't slogan it.** A heading is a label, not ad copy. Kill "and then some", "built in",
  "made simple", "…, meet …". _"Every chart Excel has, and then some"_ → _"More chart types"_. _"Make it
  yours"_ → _"Theming and shortcuts"_.
- **Don't tease a count.** No "three ways", "and more", "…, four ways". Say the thing. _"Ask 'what if' —
  four ways"_ → _"What-if analysis"_.
- **Define by what it is, not what it isn't.** Drop the "X, not Y" / "not a stripped-down Y" antithesis and
  its strawman. _"A real canvas, not a stripped-down popup."_ → (cut; the sentence before it already said
  the editor comes with you).
- **No knowing wink, no editorializing clause.** State the mechanism instead of the attitude; don't
  anthropomorphize or take a swipe at the alternative. _"so nothing recomputes behind your back"_ →
  _"recompute when you press Solve, and a marker shows when the result no longer matches its inputs"_.
  _"visible in a way a spreadsheet hides"_ → _"the steps of a calculation stay visible on the canvas"_.
- **Complete sentences, not headline fragments strung on dashes.** Subject, verb, period. A colon or "plus"
  for a genuine enumeration is fine; the dash as a rhythmic beat is not. _"…with your own API keys —
  refreshes on a timer, charts in a click, and never bakes the data into the file."_ → _"…with your own
  API keys. They refresh on a timer and are never saved into the file."_
- **A setting's label is a noun phrase, the noun last.** It names what is set, with its modifiers in front of the
  noun rather than a clause after it: no verb and no pronoun pointing back at the card or its table. The choices carry
  the verbs. _"Pairs it doesn't list"_ → _"Unlisted pairs"_ (Go through others, Not allowed); _"Who picks next"_ →
  _"Turn order"_; _"If an item won't fit"_ → _"Oversize items"_ (Stop, Skip it); _"Items may"_ → _"Item moves"_ (Move
  between groups, Stay in their group). Sentence case, as Settings' rows are. A sentence built of fields (a Solver
  limit: "Total Wood must be at most 300") is a sentence, not a label, and keeps its words (the author, 2026-11-18).
  The rule covers every label that names a setting, a tooltip standing in for one on a select included ("Card layout",
  not "How cards are laid out"; "QR content", not "What the QR encodes"). Two things are not setting labels and keep
  their verbs: a checkbox's label, which is the one choice it turns on ("Export totals"), and a control's own action
  ("Show in Files"). A function's argument keeps its Excel name ("If not found").
- **Representative, not exhaustive.** List a few concrete examples; don't inventory every feature (and never
  list the same one twice for cadence). One definition per noun — no stacked appositives. _"A node-based
  computation graph — an Excel alternative for data tables."_ → _"A node-graph alternative to Excel for data
  tables."_
- **Second person for instructions, not for asides.** "Pull … onto the canvas" is fine; "behind your back"
  is not. Address the user to tell them what to do, never to be chummy.
- **No trailing parenthetical.** A string that ends with "(…)" is a sentence that didn't commit. Fold the
  aside into the sentence, promote it to its own sentence, or delete it. _"Stores the series id, not the
  data (refresh to re-pull)."_ → _"Stores the series id, not the data; refresh to re-pull."_ A parenthesis
  mid-sentence for a genuinely optional gloss is fine, sparingly — never two in one string, and never as
  the string's sign-off. The Excel-equivalent note in a tooltip becomes a plain trailing sentence:
  _"Excel: XLOOKUP."_
