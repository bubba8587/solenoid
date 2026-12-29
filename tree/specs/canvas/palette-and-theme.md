---
aliases: ["Palette and theme"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator, [[C3]] brandGoldChrome -->

# Spec: Palette and theme

Serves [[A1]] visualGraphCalculator. This spec defines how Solenoid stores, resolves, and applies palette colors, socket shades, neutral workbench chrome ramps, and theme CSS variables so the entire application presents one cohesive visual theme at a time.

Every color painted by the app comes from two layers. A **palette** is a named set of twelve accent colors plus an optional neutral chrome ramp for the workbench around the graph. The **theme** is the active accent choice and light or dark mode, which `appTheme.ts` writes onto `<html>` as CSS custom properties. The visual design of each built-in palette and the structural rules for neutral ramps live in `DESIGN.md` §2 Colors.

- **Files:** `palette.ts` defines palettes, neutral ramps, and color helpers; `appTheme.ts` and `themeVars.ts` manage the theme store and CSS variable output; `categoryColor.ts` assigns deterministic color indices for categorical chips.

```mermaid
flowchart LR
    pal["the palette in effect:<br>12 accent slots,<br>maybe a neutral ramp"] --> tv["themeVars"]
    th["the theme: the accent slot,<br>light or dark mode"] --> tv
    tv -->|"apply() writes CSS custom<br>properties onto html"| css["--accent, every --sock-*,<br>the status and chrome tokens"]
    css --> paint["everything the app paints"]
    card["a card, group, note or<br>drawn cable: stores a slot id"] -->|"resolveColor at render"| pal
```

## Slots: how a color is stored

Cards, groups, notes, and drawn cables never store raw hex strings or numeric indices; each stores an opaque **slot id** (one of the twelve keys of `PALETTE`) that resolves to a hex color at render time. Using opaque names decouples saved data from swatch ordering, and a slot such as `green` does not have to be green in every palette.

The twelve slots, their Default hex values, and the socket variables they drive are listed below:

| Slot | Default | Socket color it drives |
|---|---|---|
| `gray` | `#8a8f98` | `--sock-any` |
| `amber` | `#ee7a1f` | none (the input node kind) |
| `blue` | `#3173e0` | the logical sockets (and the math node kind) |
| `teal` | `#4fc89a` | none (the convert node kind) |
| `purple` | `#c05dd1` | none (the logic node kind) |
| `green` | `#00b862` | `--sock-lambda`, `--sock-chart` |
| `gold` | `#f5b914` | `--sock-number`, `--sock-list`, `--sock-table` |
| `lime` | `#c8e040` | the string sockets |
| `pink` | `#de7cb0` | the date sockets |
| `sky` | `#56b4e9` | the complex sockets |
| `vermilion` | `#e0473a` | the semantic error red, `--sol-error` |
| `violet` | `#7b64ed` | `--sock-frame`, `--sock-cube` |

`COLOR_PALETTE` defines both the swatch picker order and the categorical chart series order: gold, green, amber, blue, lime, purple, gray, vermilion, violet, pink, sky, teal. Placing gray seventh keeps the first six chart series vivid.

### Resolving a slot

`resolveColor(slot)` is the single entry point that turns a slot id into a hex string. It checks the two neutral sentinel shades first, looks up the slot in the effective palette next, and falls back to the palette's `gray` slot for any unknown or malformed string. This total lookup prevents bad stored values from crashing a render; it is a safety guard rather than a legacy compatibility path.

### The gray swatch's neutral cycle

The gray swatch cycles through three values: `neutral-white` (default `#f3f4f6`, slightly off pure white so it stays visible as a swatch), `gray` (the real slot), and `neutral-dark` (default `#3a3d42`). The two extremes are fixed sentinel ids that cards save and restore like ordinary slots.

- **Chrome-derived neutrals:** `neutralHex(slot)` derives all three shades from the active palette's chrome ramp so tinted palettes use harmonious neutrals instead of foreign grays ([[components#The design system]]).
  - Each shade borrows one token from the palette's dark-mode chrome ramp: `neutral-white` borrows `text`, `gray` borrows `textMuted`, and `neutral-dark` borrows `borderStrong`.
  - A borrowed color is accepted only when its OKLCh lightness stays inside its target band: 0.85 to 1 for white, 0.45 to 0.8 for gray, or 0.2 to 0.55 for dark. For example, Solarized's dim `text` is too dark to serve as white.
  - When the borrowed token falls outside its band, the shade reverts to its default (`#f3f4f6` for white, the palette's `gray` slot for gray, `#3a3d42` for dark) and tints it toward the hue of the ramp's `appBg` at a chroma of at most 0.05 while keeping the default's lightness. Palettes with no chrome ramp keep the plain defaults.
  - `resolveColor` routes `neutral-white` and `neutral-dark` through `neutralHex`, and `resolveAccent` routes the app accent's `gray` through it, so groups, notes, and cables using neutral shades track the active palette. Gray nodes and sockets continue using the palette's own `gray` slot.
  - **Reopen if:** A palette's chrome text or border looks poor as an accent, in which case that palette should declare explicit neutral overrides.
- **Cycle and safety:**
  - `nextNeutral` advances `gray` to `neutral-dark`, `neutral-dark` to `neutral-white`, and `neutral-white` back to `gray`; any chromatic slot (or missing value) steps to `gray`.
  - `NEUTRAL_CYCLE` lists the shades in the order drawn on the split disc: upper left white, middle gray, lower right dark. The two extreme sentinels are reachable only through the gray swatch and never appear as separate swatches.
  - `NEUTRAL_HEX` uses a null prototype so a stored string like `"constructor"` resolves as undefined rather than a prototype function.

Tests: `palette.test.ts` checks the cycle and its homing to gray, plain neutrals under Default versus chrome-derived neutrals under tinted palettes (including Solarized's dim text falling back to a background-hue-tinted white), that only the two extremes count as neutral shades, and that neither extreme appears in the swatch grid.

## Socket colors

`SOCKET_VARS` maps every `--sock-*` custom property to a palette slot and a kind (`scalar`, `array`, or `matrix`). `App.css` defines no `--sock-*` values; `themeVars` writes all of them on each theme apply so palette or mode switches retint socket dots, cables, and the legend together. Shared slots are distinguished by glyph: `--sock-table` (a numeric matrix) shares gold with number sockets and displays a grid glyph, Cube shares Frame's violet and displays a hexagon glyph, and Chart shares lambda's green.

Each socket color is derived in four steps:

1. Resolve the socket's slot through the effective palette.
2. Apply the light-mode accent drop (`themeAccent`) first so the drop compounds once instead of stacking onto kind shading.
3. Apply kind shading: scalar sockets stay unchanged; `socketArrayShade` multiplies HSV value by 0.85 (using HSV as the default space per `DESIGN.md` §Tertiary); `socketMatrixShade` runs in OKLCh (`oklchShade`, used for large perceptual shifts) by multiplying lightness by 0.91 and turning hue by −12° while preserving chroma (clamping out-of-gamut colors by reducing chroma via `oklchToHex`). That hue shift separates 2-D matrix sockets from scalar sockets with the median perceptual effect of the older HSV formula (−11° hue, saturation × 1.18, value × 0.92), avoiding the 25° orange shift on gold and the negligible shift on sky.
4. Emit the result as `--sock-X` and compute its border ring `--sock-X-ring` via `socketRingShade` (a fixed HSV value drop of 0.23 off that fill) so every glyph border maintains consistent contrast across fill lightnesses.

```mermaid
flowchart LR
    slot["the socket's slot"] --> r["1. resolve it through<br>the effective palette"]
    r --> drop["2. the light-mode<br>accent drop"]
    drop --> kind{"3. its kind"}
    kind -->|scalar| as["as is"]
    kind -->|"array: a list"| arr["HSV value × 0.85"]
    kind -->|matrix| mat["OKLCh lightness × 0.91,<br>hue −12°"]
    as --> out["4. --sock-X, and its ring<br>(value − 0.23)"]
    arr --> out
    mat --> out
```

The light-mode drop, list shade, and ring run in HSV, while the matrix shade runs in OKLCh (`DESIGN.md` §Tertiary). Because canvas renderers (the minimap and the HTML-in-Canvas snapshot) cannot read CSS custom properties, `socketVarHex(expr, mode)` runs the exact same derivation without the DOM. It accepts either a bare `--sock-*` name or a `var(--sock-*)` expression, passes a bare hex through unchanged, and falls back to gray for unrecognized inputs.

## Card colors

A card's default accent comes from its node kind's slot (`NODE_KIND_SLOTS` in `nodes/shared.ts`). `nodeKindOf` in `nodes/kind.ts` assigns each node class to its family and falls back to math for unlisted classes. `nodeAccent` is the single function that every consumer (card headers, the Navigator, the minimap, and canvas snapshots) calls to read a card's color, preventing surfaces from drifting out of sync. It always returns a concrete, theme-resolved hex rather than a CSS variable so `<canvas>` renderers can paint it directly.

`nodeAccent` departs from the node kind's slot in two cases:

- **Socket-driven cards:** List Input, Table Input, Sets, and the Format Controller adopt their first output socket's color so retyping the card updates its color automatically.
- **Unfiled cards ([[components#The design system]]):** When `explicitKindOf` returns no kind for a node and the node has exactly one output whose type is neither a number, list, numeric matrix, nor wildcard, the card takes that output socket's color. Unfiled cards with numeric outputs keep math blue, which serves as the default fallback color so text or date outputs do not appear numeric. **Reopen if:** Unfiled cards receive a dedicated family of their own.

`nodeAccentSlot` returns the slot id behind the card's resolved accent so a group of unfiled text cards inherits their lime slot instead of math blue.

Tests: `nodes/kind.test.ts` checks plain card theme-resolved kind colors (always concrete hexes), List Input and Table Input tracking their element socket across retypes, chart cards using chart green, unfiled cards adopting a single non-numeric output's color while numeric ones keep math blue, and `nodeAccentSlot`.

## Accent helpers

- `themeAccent(hex, mode)` drops HSV value by 0.045 in light mode and returns the hex unchanged in dark mode. Callers pass `mode` explicitly because `palette.ts` cannot import the theme store without creating a circular import.
- `darkenAccent(hex)` reduces HSV value by 0.07 for light-mode outside borders on cards, groups, and popups.
- `hexToRgba(hex, alpha)` converts a hex string to an `rgba(...)` string and falls back to `rgba(139,124,246,alpha)` for invalid hex input.
- `contrastInk(hex)` picks the foreground text or icon color for a solid fill: it returns `#fff` when white clears 3:1 WCAG contrast against the fill (`1.05 / (L + 0.05) ≥ 3`, where `L` is WCAG relative luminance, so `L ≤ 0.3`), `#1a1a1a` otherwise, and `#fff` for an invalid hex.
  - This matches Android Chrome's `theme-color` toolbar rule (`ColorUtils.shouldUseLightForegroundOnBackground`), keeping Solenoid's accent ink aligned with the browser's tinted toolbar icons. The older gamma-encoded luma rule (`0.299 R + 0.587 G + 0.114 B > 0.62`) overweighted greens and blues and placed white ink on fills (Default green and sky, Neon green) where Chrome chose dark icons.
  - Results are cached per hex because cards query their ink on every render. Every palette change precomputes inks (`bakeInks`) for all slots of the effective palette in raw form and in both theme modes, since the light-mode drop can shift a color across the contrast threshold.

Tests: `palette.test.ts` verifies that every slot in both modes receives one of the two inks, matches Android Chrome's rule, and returns cached values identical to fresh computations.

- `tint(hex, surface, strength, mode)` is a Tint (DESIGN.md § Tints): the hex's OKLCH hue, `TINT[strength][mode].l` of the way from the surface's lightness to its own, and `.c` of its chroma, clamped into sRGB by `oklchToHex` and memoized per hex, surface, strength and mode. `themeVars` publishes every slot's `--wash-<slot>` (raw slot) and `--header-<slot>` (theme-resolved slot) on the effective chrome ramp's `--surface` (the Default ramp's own when the palette authors none) and records that surface (`lastSurface`); `headerBand(hex)` (`appTheme.ts`) tints any color onto it, and the card, popup, note, chip and element components publish theirs as `--node-header` and kin, which their header-band rules read before falling back to the old mix. `veil(hex, ground, mode, under = ground)` is the Wash as a see-through fill: the rgba at `VEIL_ALPHA` (0.6) that, laid over `under`, lands on `tint(hex, ground, "wash", mode)`, so the canvas's dots show through. `themeVars` records the effective canvas too (`lastCanvas`); `canvasVeil(hex)` is a Group's body: that veil at `GROUP_ALPHA` (0.42) through `groupVeil`, so it is fainter than the Wash and `cardVeil(hex)` tints at the surface's brightness laid over the canvas (a Note's or a Presentation's body). Tints and veils share one memo, cleared past 4,096 entries so a palette edit dragging a color can't grow it without end. The palette editor's sample tints against the draft's own `surface` and `canvasBg` (the live ones where the draft leaves a slot unset), not the live theme's.

## The built-in palettes

`BUILTIN_PALETTES` defines nine palettes, each setting hex values for all twelve slots. Slots may share a color only where color-vision accessibility requires a smaller proven set (Colorblind-safe) or where monochrome design is the point (Equinox); every other built-in palette gives all twelve slots distinct colors. `PALETTE_NAMES` lists them in this order:

- **Default:** The Default palette uses `PALETTE` directly.
- **Muted:** The Muted palette reduces the Default hues to roughly 0.62 of their saturation and nudges lightness toward the middle.
- **Colorblind-safe:** The Colorblind-safe palette uses the Okabe-Ito color set. The eight socket-driving slots (`gray`, `gold`, `lime`, `pink`, `sky`, `vermilion`, `violet`, `green`) each take a distinct Okabe-Ito color so socket types remain distinguishable, with `gray` set to `#999999` because Okabe-Ito has no gray. The four slots used only for node kinds reuse matching colors: `amber` takes number's orange, `blue` takes Frame's blue, `teal` takes complex's sky, and `purple` takes date's reddish purple.
- **Solarized:** The Solarized palette uses Solarized's eight accents plus base1 gray (`#93a1a1`), three hues blended into its gaps (a leafy green, a light azure, and a muted purple), and a gold brightened from Solarized yellow so all twelve slots remain distinct.
- **Equinox:** The Equinox palette strips hue and saturation from Default (`equinoxPalette`). Each slot becomes a gray at its Default color's OKLab lightness, linearly stretched onto `0.42` to `0.9` (`EQUINOX_BAND`) for contrast. Blue and violet render as dark grays while gold and lime render near white, leaving socket shape and lightness to distinguish types and intentionally neutralizing error red.
- **Orchard:** The Orchard palette pairs earth-tone slots with a warm cream ground. Its base slots (`EARTH_TONES`) are hand-picked roughly 10% darker than Default, keeping warm hues (honey, burnt orange, olive, rust, blossom) rich while muting cool hues (teal, sky, blue, violet, purple) to a shared band of saturation around 0.40 to 0.56 and value around 0.62 to 0.71. Every chromatic slot then leans 10% in OKLab `a`/`b` toward Orchard's own lime while keeping its lightness (`pulledToward`, `ANCHOR_PULL`), and `gray` leans 3% (`ANCHOR_GRAY_PULL`) so it stays neutral enough for accent-adaptive chrome to ignore. (A procedural derivation from Default—darkening 10%, keeping chroma in a warm band and 65% outside it, drifting nearby hues 35% toward ochre, and warming gray—came close but darkened lime too far, so the hand-picked set stands.)
- **Blueprint:** The Blueprint palette evokes a cyanotype drafting table, using chalky mid-value pencil colors (`BLUEPRINT_BASE`) legible on both deep blue and light whiteprint grounds, with `blue` and `sky` clearly separated from the ground by value. Every slot then leans 10% in OKLab `a`/`b` toward Blueprint's own blue (and `gray` leans 3%), using the same pull rule as Orchard.
- **Neon:** The Neon palette is derived procedurally from Default (`neonPalette`). `gray` stays at Default's gray, and every other slot runs four steps:
  1. **Push:** HSV saturation and value move 65% of the way to full (`1 − (1 − x) × 0.35`, `NEON_STEP`).
  2. **Floor:** Any color below 4.5:1 contrast on black (relative luminance `0.175`, `NEON_MIN_LUM`) bisects its saturation downward while holding value fixed until it clears the floor (`neonAt`).
  3. **Nudge toward brightness:** Each slot may slide its HSV hue toward brighter nearby hues with reach `45° × (1 − L(hue) / L(yellow))`, where `L` is the pure hue's luminance at full saturation and value. Darker hues (violet, blue) can move far while hues already near a luminance peak (lime) barely move. Reach is capped at one third of the hue gap to each neighbor on the hue ring so slots never cross or collide.
  4. **Spacing guard:** Across 81 samples in that window (each passed through steps 1 and 2), the slot selects the brightest candidate whose OKLab distance to every other slot is at least Default's closest socket-slot pair (gold and lime); if none qualifies, it selects the candidate with the largest minimum clearance. Slots choose in descending order of reach (darkest hue first) across three full rounds so earlier picks account for later ones. Without this guard, brightening crowds neighbors into the yellow, cyan, and magenta luminance peaks, collapsing gold into lime and pink into purple.
- **Dawn and Dusk:** The Dawn and Dusk palette is derived procedurally from Default (`dawnDuskPalette`). Each slot keeps its Default OKLab lightness, scales its chroma to 65% (`DD_SATURATION`), and moves 10% in OKLab `a`/`b` (`DD_TINT`, via `tintedToward`, shared with Orchard and Blueprint) toward the dusk hue (the heatmap's `plasma` colormap at `0.4`, the same purplish burgundy used for the dark ground), while `gray` takes 3% of that tint. Plasma supplies only this tint and the chrome's two hues. Socket slots remain at least 60% of Default's closest socket-pair distance apart, and no pair falls below 60% of the smaller of that floor and its own Default distance (`palette.test.ts`); gold and lime (Number and String) are the closest pair at roughly 68%, prioritizing harmony with the grounds.

Tests: `palette.test.ts` checks that every palette defines twelve hex slots (distinct outside Colorblind-safe and Equinox); verifies Neon keeps Default's gray, clears readability on black, preserves hue order with at least one third of each Default gap, and keeps all slot pairs at least Default's closest socket-pair distance apart; and verifies Dawn and Dusk maintains its socket spacing floor and Default's lightness steps across every chrome key.

### Each palette, drawn

`scripts/palette-diagrams.ts` generates reference SVG diagrams directly from `palette.ts` so the visuals always match the implementation:

- Each diagram displays Default's slots above the palette's slots with plain-word captions explaining how one transforms into the other (`PALETTE_RECIPES`).
- Each slot's trajectory from its Default color (ring) to its final color (dot) appears on the OKLab `a`/`b` plane and on a lightness scale, with one arrow per step in order and anchor targets marked.
- Each diagram also displays the palette's workbench ramp in both modes beside a sample card, plots each key's lightness against Default's ramp, and—for Orchard and Blueprint—shows the adaptive ramp under every accent above its tint band with dots marking where each accent's ground lands.
- After any palette rule changes, regenerate the light and dark SVGs with `node scripts/vite-run.mjs scripts/palette-diagrams.ts`. `paletteDiagrams.test.ts` fails whenever any checked-in diagram differs from what the code generates.

<picture><source media="(prefers-color-scheme: dark)" srcset="palettes/default-dark.svg"><img alt="Default" src="palettes/default.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/muted-dark.svg"><img alt="Muted" src="palettes/muted.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/colorblind-safe-dark.svg"><img alt="Colorblind-safe" src="palettes/colorblind-safe.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/solarized-dark.svg"><img alt="Solarized" src="palettes/solarized.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/equinox-dark.svg"><img alt="Equinox" src="palettes/equinox.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/orchard-dark.svg"><img alt="Orchard" src="palettes/orchard.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/blueprint-dark.svg"><img alt="Blueprint" src="palettes/blueprint.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/neon-dark.svg"><img alt="Neon" src="palettes/neon.svg"></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="palettes/dawn-and-dusk-dark.svg"><img alt="Dawn and Dusk" src="palettes/dawn-and-dusk.svg"></picture>

## The neutral chrome ramp

Alongside its accent slots, a palette may declare a **chrome ramp** defining the neutral workbench around the graph for both theme modes. Ramps live in `BUILTIN_CHROME` (keyed by palette name) separate from the twelve accent slots so cards can never point at chrome keys. The thirteen keys (`ChromeKey`) and the `App.css` tokens they write (`CHROME_VARS`) are:

| Key | Token | Key | Token |
|---|---|---|---|
| `appBg` | `--app-bg` | `borderStrong` | `--border-strong` |
| `canvasBg` | `--canvas-bg` | `borderSubtle` | `--border-subtle` |
| `canvasDot` | `--canvas-dot` | `text` | `--text` |
| `surface` | `--surface` | `textBright` | `--text-bright` |
| `surfaceSunken` | `--surface-sunken` | `textDim` | `--text-dim` |
| `surfaceRaised` | `--surface-raised` | `textMuted` | `--text-muted` |
| `border` | `--border` | | |

- **All-or-nothing completeness ([[components#The design system]]):** A palette either sets all thirteen keys in both modes or sets none (`NO_CHROME`) and inherits `App.css`'s ramp, preventing half-themed workbenches. All remaining neutral tokens derive from this single set so updating the ramp moves the entire chrome coherently. **Reopen if:** The workbench requires non-flat styling such as textures, vignettes, or per-document workbenches.
- **Adaptive and pinned workbenches:** Adaptive tinted palettes adjust their workbench to the active accent ([[#Accent-adaptive ramps]]), and a document pinned to a palette adopts that palette's workbench as well ([[#Which palette is in effect]]).
- **Structural invariants:** Palettes may recolor the workbench without breaking the `DESIGN.md` §2 hierarchy: the canvas stays darker than cards, grid dots stay legible, input fields are the brightest layer in light mode and recessed in dark mode, hover fills step toward ink, three border tiers step outward, and four ink tiers step down in contrast. `palette.test.ts` checks every ramp against these rules, including Default's.
- **WCAG AA scope:** The 4.5:1 contrast requirement binds Default (the unchosen fallback) and Colorblind-safe (built for legibility), listed in `AA_PALETTES` in `palette.test.ts`. Any palette that becomes a default joins `AA_PALETTES` immediately. Opt-in aesthetic palettes prioritize fidelity to their visual design (for example, Solarized stays near 3:1 by design). The 4.5:1 threshold applies to every ink tier on cards and fields plus body text on the canvas; secondary ink tiers are excluded on the canvas because nothing renders them there and `App.css`'s own light ramp measures 4.35 there.
- **Default and propagation:** Default declares `NO_CHROME` because `App.css` defines its ramp directly; every other built-in palette defines all thirteen keys in both modes. Secondary neutral chrome tokens follow the ramp through both `App.css`'s `var()` chains (`--btn-bg` from `--surface-sunken`, `--panel-border` from `--border`, `--panel-bg` and `--overlay-bg` from `--surface`) and the derived tokens below.
- **`DEFAULT_CHROME`:** `DEFAULT_CHROME` is a hand-maintained copy of `App.css`'s two `:root` ramps. It is never written directly to the DOM; instead, it seeds the Custom palette's ramp and the custom palette editor's chrome wells so edits start from the visible defaults. Because no test reads the stylesheet, `DEFAULT_CHROME` must be kept in sync with `App.css` manually.

Tests: `palette.test.ts` checks that every declared chrome key is recognized and hex-formatted, that every palette declares either no ramp or a complete ramp in both modes, that switching the app base swaps the ramp, that a document pin overrides the app base's chrome, that every ramp (including `App.css`'s own) preserves the `DESIGN.md` §2 structure (with tinted canvases clearly below their cards), and that every ink tier in `AA_PALETTES` clears 4.5:1.

### App.css: the fallback tokens and the ramp's roles

`App.css` holds fallback values for theme tokens. Because `appThemeStore` overwrites the accent at runtime and `appTheme.ts` writes every `--sock-*` variable from the active palette, `App.css` keeps only the default ramp, selection-ring tokens, selected-cable tokens, and chrome literals.

- **Ramp roles:** `--surface` fills raised chrome (node bodies, menus, popovers), `--surface-sunken` fills recessed fields (inputs, value boxes, result boxes), and `--surface-raised` fills hover or selected states inside chrome.
- **Opaque chrome fills:** Bars, panels, and floating overlays use opaque surface fills so the graph never bleeds through behind them.
- **Floating overlay chrome:** Floating overlays (socket legend, minimap, pins, alerts) pair the opaque surface fill with a stronger always-on border (`--overlay-border`, 2 px via `--overlay-border-width`) and a light, tight layered shadow so they stand clear of busy graphs without casting heavy shadows around large panels like the socket legend. The border width is theme-agnostic, and the light ramp softens only the shadow tint.
- **Dock edge:** Right-hand docks (Inspector, Report) add a minimal leftward shadow (`--dock-shadow`) beneath the top bars so cards scrolling under the edge separate cleanly instead of looking flat.
- **`--text-muted`:** The muted text token (`#80868e` dark, `#6a717b` light) clears WCAG AA 4.5:1 on card and sunken surfaces while staying one step dimmer than `--text-dim`.
- **Light theme hierarchy:** Card bodies are slightly off-white, input fields use pure white as the brightest layer so number boxes and dropdowns look immediately recognizable as inputs, and the canvas is a shade darker gray so cards lift off it. The light header tint uses `--header-tint` at 52% (versus 22% in dark mode) because pale tints on white need greater strength.
- **Selection ring:** The selection ring mixes the accent toward a contrast pole (`color-mix(accent var(--mix-ring), var(--ring-into))`): 70% accent toward white in dark mode, and 80% accent toward black in light mode (a 70% mix toward black looks harshly near-black against a pale card).
- **Selected cables and wordmark:** `--cable-selected` uses white on the dark canvas and a dark neutral in light mode. The wordmark is accent-tinted in dark mode and a dark neutral in light mode so neither washes out on near-white surfaces.

### Mapping a lifted system onto the ramp

- **Orchard:** Orchard uses hand-picked earth-tone neutrals with a warm olive-brown dark ramp and a cream light ramp. In light mode, fields (`surfaceSunken`) are the brightest layer per `DESIGN.md` §2, cards are a warm off-white, and `surfaceRaised` steps deeper into the cream.
- **Solarized:** Solarized maps its base03-to-base3 ladder onto the canonical roles (background, background highlight, then content tones in Solarized's own order) and blends its border tiers between base02 and base01. Its body text intentionally stays near 3:1 contrast to remain faithful to Solarized (the 4.5:1 requirement binds only Default and Colorblind-safe).
- **Muted:** Muted lifts dark surfaces off near-black into a soft, barely warm charcoal and narrows light-mode contrast by one step.
- **Colorblind-safe:** Colorblind-safe uses a fully achromatic ramp that is one step crisper than Default.
- **Equinox:** Equinox uses an authored achromatic ramp (Default with its blue cast removed) polarized at strength `0.3` (`EQUINOX_POLARIZE`) via the same mechanism as Neon for a crisper workbench.
- **Blueprint:** Blueprint uses Prussian blue in dark mode and cool whiteprint paper in light mode across the full ramp.
- **Dawn and Dusk:** Dawn and Dusk pairs the two ends of the `plasma` colormap (`tintRamp`), keeping every key's Default OKLab lightness to preserve hierarchy while assigning hue and chroma. In dark mode, grounds and borders take the dusk hue (plasma at `0.4`, purplish burgundy) at chroma `0.03` with lightness lifted by `0.06` (`DD_DUSK_LIFT`) so the ground looks burgundy rather than black, while inks take the dawn hue (plasma at `0.92`, yellow) at chroma `0.025` for a warm cream. Light mode swaps the roles with plum ink and a pale apricot dawn ground at chroma `0.016` (`DD_GROUND_CHROMA`) using plasma's sunrise orange (`0.8`, `PLASMA_SUNRISE`) instead of its yellow end (which looks lime near white). This ramp does not adapt to the accent.
- **Neon:** Neon derives both ramps procedurally from Default (`polarizeRamp`) at strength `0.5`: the five ground keys mix halfway toward the mode's ground pole (black in dark mode, white in light mode), the four ink keys mix halfway toward the opposite pole, and the three border keys mix half as far using `mixHex`, while `canvasDot` keeps Default's value. Uniform mixing across each tier preserves the tier ordering verified on Default.

### The canvas step on tinted ramps

- On tinted ramps, cards and canvas share one hue so lightness alone separates them, and Default's smaller step makes them merge into one surface.
- Solarized, Orchard, Blueprint, and Dawn and Dusk therefore pass through `deepenCanvas`: whenever `canvasBg` is less than `0.1` (dark mode) or `0.05` (light mode) OKLab lightness below `surface` (`CANVAS_STEP`, compared to Default's `0.085` and `0.034`), `deepenCanvas` drops it to exactly that step while keeping its hue.
- In dark mode, `canvasBg` scales its chroma by the same factor as its lightness (matching how darker paint holds less color and keeping adaptive rotations in gamut). In light mode, chroma stays fixed because desaturating a pale tint turns it muddy (for example, turning Dawn's yellow khaki).
- `canvasDot` keeps its hue and the same chroma treatment, moving on its side of the canvas to the lightness that preserves its original WCAG contrast against the deepened canvas so the dot grid maintains identical legibility. No other key changes.
- Groups render as translucent tints over the canvas, so they deepen along with it and cards stand out both inside and outside groups. The step was calibrated against ungrouped and grouped cards together because a group's tint already adds lift. `palette.test.ts` pins this step.

### Derived chrome tokens

`chromeCssVars(ramp, mode)` builds the CSS variable map for a ramp, emitting each of the thirteen keys holding a valid `#rrggbb` hex plus derived versions of the literal tokens from `App.css`. When `surface` or `text` is missing, it emits only the valid authored keys and derives nothing. `mixHex(a, b, t)` blends per sRGB channel with `t = 0` returning `a`.

| Token (`DERIVED_CHROME_VARS`) | Value | Needs |
|---|---|---|
| `--overlay-border` | `mixHex(borderStrong, text, 0.08)`: one step past the strong border toward the ink, since overlays rely on their edge rather than a heavy shadow | `borderStrong` |
| `--btn-hover` | `mixHex(surfaceSunken, text, 0.08)`, identical in both modes because mixing toward ink already flips with the theme | `surfaceSunken` |
| `--gauge-track` | `mixHex(borderStrong, textMuted, 0.35)`: stronger than a border so the gauge's unfilled arc separates from the card, but softer than a muted label | both |
| `--cable-selected` | dark: `textBright` (falling back to `text`); light: `text` | |
| `--wordmark-color` | light only: `text`. Dark mode leaves `App.css`'s accent-tinted wordmark unchanged | |
| `--shadow-card` | light only: `0 1px 2px` in `text` at alpha 0.1 | |
| `--shadow-pop` | light only: `0 4px 14px` in `text` at alpha 0.07 | |
| `--overlay-shadow` | light only: `0 4px 14px` at 0.1 plus `0 1px 4px` at 0.06, both in `text` | |

Light-mode shadows take the ink's hue so warm ramps cast warm shadows, while dark mode retains `App.css`'s black shadows. The mix weights were calibrated by running `DEFAULT_CHROME` through these formulas to match `App.css`'s hand-tuned literals; any retuning must repeat that comparison against Default rather than adjusting for one palette.

Tests: `palette.test.ts` checks that an unauthored ramp produces nothing, a partial ramp writes its authored keys and derives nothing, a full ramp writes all thirteen tokens plus all derived tokens (five fewer in dark mode), and the Default ramp derives every token as well.

### Accent-adaptive ramps

`CHROME_HOME` identifies the slot each adaptive tinted ramp was authored against: `green` for Orchard and `blue` for Blueprint. Every other palette, including Custom, stays fixed. `adaptChrome(ramp, homeHex, accentHex)` retints an adaptive ramp for the live accent in four steps:

1. If either hex is invalid, `adaptChrome` returns the ramp unchanged.
2. If the accent's OKLCh chroma is below `0.05` (`ADAPT_MIN_CHROMA`), `adaptChrome` returns the ramp unchanged because neutral accents have no hue to follow. That floor falls in the measured gap between the most chromatic gray (Orchard's gray at ~0.038 chroma) and the least chromatic real accent (Orchard's teal at ~0.072).
3. `adaptChrome` computes the 0°–360° hue difference from `homeHex` to `accentHex` and returns the ramp unchanged when the difference is within 0.5° of zero.
4. Otherwise, `adaptChrome` rotates every valid key's OKLCh hue by that difference (`rotateHueKeepLum`) while holding chroma fixed, then bisects OK lightness over 22 steps until WCAG relative luminance matches the authored value (luminance rises monotonically with OK lightness at fixed chroma and hue). Out-of-gamut colors are brought back into sRGB by bisecting chroma toward gray over 16 steps at fixed lightness and hue, so chroma can only decrease and never increase.

- **The tint band:** A palette may assign a mode a `CHROME_TINT_BAND` (`TintBand` specifying `center` hue, `flat` half-width, `fall` falloff width, and `floor`), causing `adaptChrome` to scale every key's chroma by `bandChroma` at the destination hue relative to its home hue: full chroma within `flat` degrees of `center`, easing along a raised cosine over `fall` additional degrees down to `floor`.
  - Near white, strong tints look like paper only in cream, tan, and ochre hues and look pastel in blue, pink, or violet. Orchard's light ramp therefore uses a tint band (`center` 85, `flat` 10, `fall` 50, `floor` 0.45) so lime and green retain their warmth while cooler accents soften to Blueprint's quieter chroma in the accent's own hue.
  - Deep grounds have the mirror problem: Blueprint's strong dark tint looks like ink in blue, violet, magenta, and red, but turns muddy in yellow. Blueprint's dark ramp therefore uses a tint band (`center` 250, `flat` 100, `fall` 60, `floor` 0.4), turning gold and amber into quiet umber while pink keeps its burgundy red-line print.
  - Orchard dark and Blueprint light are already quiet and define no tint band. Expressing chroma attenuation as a four-parameter rule rather than a per-accent lookup table ensures any edited slot or new palette derives its ground consistently.
- **Invariants and color space:**
  - Returning the original ramp object at home guarantees byte-identical hexes with no drift, and every palette's own gray stays below `ADAPT_MIN_CHROMA` so picking a neutral accent never retints the workbench.
  - Rotation changes hue without changing brightness: every key retains its WCAG luminance within 8-bit rounding, chroma never increases (dropping only where the sRGB gamut narrows, such as near-white creams carried to pink or dark teals), and every chrome structural rule holds for every adaptive palette under every pickable accent.
  - Solarized, Colorblind-safe, Equinox, Muted, and Custom do not rotate. Using OKLCh for ramp rotation leaves the HSV socket-sibling rule (`DESIGN.md` §Tertiary) intact because socket steps stay near their own hue. HSL is avoided because HSL saturation varies across hues and washed Orchard's dark ground in up to twice its authored perceived chroma.

Tests: `palette.test.ts` checks that only palettes authoring chrome declare a home referencing one of their own slots, that `adaptChrome` returns the same object at home and for gray accents, that every key rotates with luminance and chroma preserved under every accent, that chrome structure holds under every accent, and that `chromeHomeHex` follows the effective base (including document pins) while Custom never adapts.

## Which palette is in effect

Three layers determine the active palette:

- **The app base:** The user's picker choice (a built-in name or `"Custom"`), persisted in `localStorage` under `solenoid.palette`.
- **The document pin:** An optional `palette: { base?, overrides? }` declaration in the document ([[save-format]]), where `base` must be a built-in name and `overrides` maps slot ids to `#rrggbb` hex values. Any unknown base, unknown slot, or non-hex value is dropped so shared files cannot inject markup into exported stylesheets ([[engineering#Untrusted content]]). A document pin overrides the app base for that document without altering the user's app base.
- **The site's pages:** A site path (`isSitePath`, `siteMeta.ts`: /about, /obsidian, /download, /examples, /packs) starts the theme in site mode (`initAppTheme({ site })`): the app base stays Default and the accent gold, and neither the saved palette nor the saved accent is read. Only light or dark is shared with the app; a mode toggle on the site saves the mode and keeps the app's saved accent. The site is the product's face, the same in every visitor's browser.
- **The report palette:** An optional `reportPalette` declaration in the same shape that colors only report and export surfaces, keeping export branding from retinting the live canvas ([[reports-and-notes]]).

```mermaid
flowchart TD
    app["the app base:<br>the user's switcher pick"] --> eff
    pin["a document pin:<br>base and overrides"] -->|"wins for that document"| eff["the effective palette:<br>the canvas"]
    rep["a document's reportPalette"] --> repm["the report palette:<br>report and export surfaces only"]
    eff -.->|"falls back through"| repm
```

- `recompute` computes the effective slot map (the pinned document base's slots, or the app base's slots if unpinned, with document overrides applied on top) and the effective chrome ramp (the pinned document base's ramp, or the app base's ramp if unpinned). A document pin selects the chrome ramp too so a pinned document looks consistent wherever it opens, while document overrides modify slots only.
- `recomputeReport` builds the report slot map from the report base—falling back through the document base and then the app base—with report overrides applied on top. `reportPaletteStore.resolve` resolves slots through that map with the same neutral-shade and gray fallbacks as `resolveColor`.
- `paletteStore` and `reportPaletteStore` maintain separate notifiers so report-only edits never trigger canvas subscribers and vice versa. Changing the app base or document pin updates and notifies both stores because the report map falls back through them.
- `setDocPalette` and `setReportPalette` accept `null` to clear a declaration. `docPalette()` and `reportPalette()` return `undefined` when nothing is declared so the field stays out of saved files.
- `paletteStore.chromeHomeHex()` reads the home slot's hex directly from the built-in palette (never through document overrides) because the ramp was tuned against the palette's authored colors. It returns `null` for Custom and for palettes without a home.

Tests: `palette.test.ts` checks that an undeclared report palette mirrors the canvas, that a report override or base pin leaves the canvas unchanged, that non-hex overrides are dropped from both document pins and report palettes, and that report declarations serialize only declared fields, round-trip, clear with `null`, and ignore unknown bases or slots.

### The Custom palette

Custom is the user's editable palette and is allowed only as the app base. Its slot map (`solenoid.palette.custom`) starts from `PALETTE`, and its chrome ramp (`solenoid.palette.custom.chrome`) is always complete and seeded from `DEFAULT_CHROME`, so selecting Custom always pins a complete ramp that begins identical to `App.css`.

- `setCustomSlot` edits a single slot.
- `setCustomMap(map, chrome?)` commits an entire draft at once, applying valid hexes over the current map and ramp so the editor retints the app once on Save rather than on every drag tick.
- `loadCustomTemplate(name)` copies a built-in palette's slots and lays its ramp over `DEFAULT_CHROME`, resetting the custom ramp back to neutral whenever the chosen template authors no ramp.

Each edit persists immediately, and recomputes and notifies both stores only when Custom is actually active on screen (the app base is Custom and no document pin overrides it). `paletteEditorPanel` tracks whether the custom palette editor is open, and the Settings dialog's palette picker lists the built-ins plus Custom. The group member-dot store keeps each member's slot id, resolves it when read, and notifies on every palette change so palette switches never need to rebuild group membership.

`initPalette()` runs once at startup. It reads the custom map and ramp (ignoring malformed entries and keeping only valid hexes over the defaults), reads the app base, recomputes, and notifies subscribers so they pick up persisted palettes. Every `localStorage` read and write is wrapped in `try`/`catch` so private browsing windows continue working.

Tests:

- `palette.test.ts` checks editing a live Custom app base, seeding every slot from a template, editing Custom while a built-in is active without affecting the canvas, ignoring invalid hexes in `setCustomSlot` and `setCustomMap`, `customMap()` returning a copy, atomic map commits, the custom ramp starting neutral and staying complete on Save, and templates reseeding the ramp (including chromeless templates resetting it to neutral).
- `groupMembership.test.ts` checks that group member dots follow palette switches without rebuilding membership and notify subscribers.

## The theme

`appThemeStore` holds the active accent slot id (defaulting to `gold`, the brand coil's `#f5b914`) and theme mode (defaulting to `dark`), persisted together as one JSON object under `solenoid.theme`. Setters are no-ops when the new value matches the current value. `initAppTheme()` calls `initPalette()` first so the accent resolves through the persisted palette, then reads and applies the saved theme.

`themeVars(accentSlot, mode)` is a pure function in its own module that computes every CSS custom property to write, using `null` to indicate that a property should be removed. Keeping it pure lets hosts without an `<html>` root of their own (such as the Obsidian plugin, [[obsidian-plugin]]) apply identical scoped variables without touching the store:

- `--accent` holds the resolved accent hex, `--accent-soft` and `--accent-mid` hold it at alphas `0.14` and `0.4`, and `--accent-ink` holds its `contrastInk`.
- Every `--sock-*` and `--sock-*-ring` property is generated as specified in [[#Socket colors]].
- Status tokens resolve from palette slots through `themeAccent` so every palette retints them: `--sol-error` from `vermilion`, `--sol-ok` from `green`, and `--sol-warn` from `gold`, with static first-paint fallbacks in `errorChip.css`.
- All core and derived chrome tokens are included. Adaptive palettes pass their ramp through `adaptChrome` using the accent resolved from the live palette so the workbench tracks the displayed accent dot. Ramp hexes bypass `themeAccent` because that drop tunes accents against the chrome rather than tuning the chrome itself. Any chrome token absent from the ramp is set to `null` so inline styles are cleared and cannot strand a previous palette's workbench over `App.css` when switching back to Default.

`apply()` writes those properties onto `document.documentElement`, sets `data-theme` and `color-scheme` to the active mode, updates (or creates) the `theme-color` meta tag to the accent hex for mobile browser chrome, and calls `syncNativeAccent`. It does nothing when `document` is absent. `apply()` runs on every accent change, mode change, and palette notification; palette notifications also trigger `appThemeStore`'s own notifier so visual components only need to subscribe to the theme store.

`syncNativeAccent(hex)` sets the Windows 11 window border to the accent via the Tauri command `set_window_border` (`{ r, g, b }`). It does nothing on web, the Rust command does nothing off Windows 11, and failed calls are ignored.

Marketing pages wrap content in `.sol-landing`, overriding `--accent`, `--accent-soft`, `--accent-mid`, and `--accent-ink` with brand coil gold regardless of the visitor's chosen accent ([[C3]] brandGoldChrome). On a site page the theme starts in site mode (`_site`, `appTheme.ts`): the Default palette and the gold accent, for the chrome and the scenes' node and socket colors alike, whatever palette and accent the app saved. Only light or dark is shared with the app.

## Palette-derived color for charts and chips

- **Height and diverging ramps:** `heightRampColor(t)` (used by Surface, Contour, Vector Field, the default Heatmap, Calendar Heatmap's colormap, and an XY figure's `c` channel) takes the active palette's `blue`, `green`, `teal`, and `gold` slots unaltered and sorts them darkest to lightest by relative luminance so every stop is a palette color and climbs monotonically across every built-in palette (only green and teal trade places). `divergingRampColor` (used by a Heatmap with a `center`) uses `blue`, `gray`, and `vermilion` unaltered. Both clamp `t` to `[0, 1]`, interpolate linearly between stops, and cache their stops per palette version because draws invoke them thousands of times.
- **Category chips:** `categoryColorIndex(values)` in `categoryColor.ts` assigns each distinct string an index by order of first appearance, skipping `null` and `undefined`. Because the mapping is pure and driven by source order, a chip retains its color even when rows are reordered for display. At render time, indices map into `useSeriesColors` modulo the series color count.

Tests: `categoryColor.test.ts` checks first-appearance indexing, deduplication, and skipping `null` and `undefined`.
