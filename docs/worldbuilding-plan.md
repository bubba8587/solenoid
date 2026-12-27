<!-- [[A1]] visualGraphCalculator, [[B15]] leanCore -->
# Number controls and the Worldbuilding pack: work plan (2026-12-27)

The author's two asks, 2026-12-27: "a clean way of adding number sliders / dials to the Controls panel that integrates
cleanly with name-value column-column Frames", and "a whole optional Pack surface dedicated to hex-tile map
worldbuilding", starting from Azgaar's Fantasy Map Generator, with "ultrafast WASM", "storage in Cube objects as much as
possible" and "time scrubbing". A box is ticked only when the thing is built and checked. The specs carry what stands;
this file goes to the archive when the last box is ticked.

## Calls made up front (each can be overruled)

- **The table is the panel.** A Name | Value table wired into Controls is a slider per row, and the same table comes out
  with the live values. Only the first two columns are read; the rest pass through, since a Decision Matrix's weights
  table (criterion, weight, norm, at least, at most) is one of these and its third column is no minimum. A range comes
  from the value, or from the popup.
- **A moved number is kept by its row's name**, over the table's value, until it is reset. Changing the table's value
  under an unmoved slider moves the slider.
- **A number added by hand has its own output** as a Choice has, and with no table connected those numbers are the table that comes out.
- **The world is one Cube**: one row, a nested table per kind of thing (Tiles, Rivers, Realms, Settlements, Territory,
  Census, Events). Any table card can read what comes out of it.
- **History is simulated, not decorated.** Azgaar's map is one moment with past wars rolled over it. Here realms found,
  spread, fight, split and fall year by year, and only the changes are stored, so any year can be drawn.
- **Scrubbing never recalculates.** The figure holds the changes and moves between years by applying them; the graph
  recalculates once, on release.
- **Painting belongs to the generator**, not to the map drawing it, so rivers, climate and history answer to it.
- **Reimplemented in Rust from the ideas** (order of steps, templates, cost tables), with Azgaar's MIT notice in
  `THIRD-PARTY-NOTICES.md` for what is adapted.

## Before every box: prior art
"Everything you do you should be checking for prior art as you do it" (author, 2026-12-27). Before building a piece:
grep the specs, the decision tree, `docs/` (the archive too) and the code for it; reuse or extend what is there; where a
spec or a leaf already decided it, follow that; note what was found beside the box. A second copy of something the
repository has is a defect here.

## Phase 0: ground
- [x] 0.1 Dependencies in, Rust toolchain working, baseline tests green before any edit.
- [x] 0.2 Read in full: controls, config-popups, chart-figures, node-bodies, value-semantics (reading an input), frame-model § Cube, input-cable-pruning, components, engineering § Performance.
- [ ] 0.3 Measure how a Cube with large nested tables crosses to JavaScript, and when.

## Phase 1: numbers in Controls
- [x] 1.1 `ControlSpec` gains the kind `number` and the styles `slider` and `dial`, with `min`, `max`, `step`, `value`, and `row` (the table row it belongs to).
- [x] 1.2 Sockets: a Numbers input, a Values output, an output per number added by hand; cables pruned on removal.
- [x] 1.3 Rust: read the table by position; blank, text, duplicate and unnamed rows; the default range and step when the table gives none.
- [x] 1.4 Rust: Values out, with the extra columns, unit and format kept; hand-made numbers appended.
- [x] 1.5 Rust tests for each of those, and units, dates and an error on the cable.
- [x] 1.6 The slider: track, typed value, keyboard, unit and format, an out-of-range value from the table.
- [x] 1.7 The dial: a 270° knob; vertical and circular drag, wheel off, keyboard, `role="slider"`.
- [x] 1.8 Live while dragging: the latest value wins, never a queue; undo as Slider's.
- [x] 1.9 Reset on a moved number, and Reset Numbers for all.
- [x] 1.10 The popup's Numbers section: wired rows listed with style and range; Add Number; a kept row the table lost.
- [ ] 1.11 On a Dashboard, in the chart popup and in a Report, at phone width too.
- [x] 1.12 Catalog words, socket docs, example table, card reference, the spec.
- [x] 1.13 Look: 1, 6 and 40 numbers, long names, light and dark, beside Slicer and Slider.
- [ ] 1.14 Use it: a loan table and a budget table, changed upstream while sliders are moved.

## Phase 2: the world, in Rust
- [ ] 2.1 `world/` module: hex grid (odd-row offset), neighbors, distance, lines, rings; property tests.
- [ ] 2.2 Seeded random numbers and value noise in plain arithmetic, the same natively and in wasm.
- [ ] 2.3 Land shapes: Continents, Pangaea, Archipelago, High island, Inland sea, Fractured.
- [ ] 2.4 Sea level by share of land, so "30% land" is 30% land.
- [ ] 2.5 Fill depressions, lakes, flow, rivers with names, a gentle erosion pass.
- [ ] 2.6 Climate: latitude, height, distance to sea, prevailing winds, rain shadow.
- [ ] 2.7 Biomes from temperature and rain, wetlands and ice.
- [ ] 2.8 Landmasses, coast, harbors, and how well a tile feeds people.
- [ ] 2.9 A name maker with several languages' sounds: realms, settlements, rivers, landmasses.
- [ ] 2.10 Painted tiles laid over the heights before water and climate, and biomes after.
- [ ] 2.11 The Cube: tables, column names, units (m, °C, mm) and formats; reading a world back out of one.
- [ ] 2.12 Hex World card: class, body, component, empty fields, errors, kind and width.
- [ ] 2.13 Tests: land share, rivers run downhill to water, same seed same world, tiny and largest sizes, bad settings.

## Phase 3: history, in Rust
- [ ] 3.1 Where peoples start: good land, spread apart; or the author's own table of realms.
- [ ] 3.2 Spread by cost (terrain, rivers, crossings, distance from the capital).
- [ ] 3.3 Population on tiles; settlements founded, grown and abandoned.
- [ ] 3.4 Wars, sieges, peace, annexation.
- [ ] 3.5 Strain on large realms: rebellion, splitting, collapse; empty land settled again.
- [ ] 3.6 Plagues and good years, sparingly.
- [ ] 3.7 The chronicle: an event a row, in a sentence that reads well.
- [ ] 3.8 Territory as changes only; a census every ten years.
- [ ] 3.9 World History card: outputs World, Realms, Settlements, Events, Census.
- [ ] 3.10 Tests: replaying Territory gives the final map; no realm owns sea; every fall has a founding; the same seed the same history; 0 years, 1 realm, no land.

## Phase 4: the map figure and time
- [ ] 4.1 A `hexmap` figure with packed columns, small to send and quick to open.
- [ ] 4.2 Drawing: layers (Terrain, Realms, Elevation, Temperature, Rainfall, Population), coast, rivers, borders, settlements, labels.
- [ ] 4.3 Colors from the palette's ramps for data, a fixed land palette for terrain, light and dark.
- [ ] 4.4 Realm labels that fit inside the realm and don't collide.
- [ ] 4.5 The scrubber: drag, play, speed, step, keyboard, a mark for each big event, the year in large type.
- [ ] 4.6 Between years by changes alone; time it on the largest world.
- [ ] 4.7 World Map card: Year in and out, tables of the world at that year (Tiles, Realms, Settlements).
- [ ] 4.8 On a Dashboard, in the popup, in a Report; a wired Year followed.
- [ ] 4.9 The legend, and hover on a tile.

## Phase 5: the World surface
- [ ] 5.1 A full window opened from the cards, stacked and closed as the Dashboard is.
- [ ] 5.2 Pan and zoom, by wheel, pinch, keys and fit.
- [ ] 5.3 Layer picker, scrubber along the foot, chronicle beside it that follows the year and jumps when pressed.
- [ ] 5.4 A tile's panel: land, climate, owner through time, settlement.
- [ ] 5.5 Brushes: Raise, Lower, Water, Biome, Clear; brush size; one undo step a stroke.
- [ ] 5.6 Paint saved small on Hex World, and dropped tile by tile when the size changes, saying so.
- [ ] 5.7 A look at a phone and a tablet.

## Phase 6: what people do with a world
- [ ] 6.1 Journey: the way between two places, its length and days, on foot, by horse or by ship.
- [ ] 6.2 Its route drawn on World Map.
- [ ] 6.3 Census charted over time with the ordinary cards.

## Phase 7: the pack
- [ ] 7.1 Registration, off by default; group, description, keywords, tags, `NEXT_RELEASE`.
- [ ] 7.2 Example: a named person with a job to do, real cards, a Controls slider driving a world.
- [ ] 7.3 Thumbnails, refreezes, prerender.
- [ ] 7.4 Specs (the pack's own, Controls, user surfaces), routing table, architecture, glossary, third-party notice.

## Phase 8: prove it
- [ ] 8.1 Time: generating, a thousand years, opening the map, a scrub step; natively and through the app's own path.
- [ ] 8.2 The core's checks, the wasm build, types, the full test run, CI after the push.
- [ ] 8.3 Every card empty, wrong and at full size, light and dark, beside its siblings.
- [ ] 8.4 Play a game master's week on it; fix what annoys.
- [ ] 8.5 Read the whole diff cold; then the digest, backlog, this file.
