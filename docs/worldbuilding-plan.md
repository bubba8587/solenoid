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

## What stands behind the first stretch's boxes (looked at one by one, 2026-12-27)

The boxes are left for the author to tick. Tests are the ones the pack's spec names; "seen" is a screenshot of the real app.

| Box | Evidence | Short of what it says |
|---|---|---|
| 0.3 | Timed: a default world's Cube is 26 ms to JavaScript, only when something reads it | |
| 1.11, 1.14 | Seen on a Dashboard, in a Report and at 390 px; a loan table changed under a moved rate | The panel in the chart popup was not looked at |
| 2.1 | `hex.rs` tests: neighbors, distance against a walk | Lines and rings were never needed, and are not there |
| 2.2 to 2.10 | `world::` tests over six shapes and several seeds, land share within 3 points | Wasm and native were not compared value for value |
| 2.11 | `nodes::world` test: written to a Cube and read back equal | |
| 2.12, 2.13 | `nodes/world.test.ts`; the sweeps for empty fields, rows and saves | |
| 3.1 to 3.5, 3.8 to 3.10 | `history.rs` tests, 5,900 random worlds, maps looked at for three seeds | |
| 3.6 | Plagues | No good years |
| 3.7 | Read through for one world | |
| 4.1 to 4.9 | `worldMap/` tests; seen in light and dark, 340 px to a full window, Dashboard, popup, Report | The sixth layer is Farmland, not Population |
| 5.1 to 5.6 | Seen; a stroke, its undo, and the history answering | Pinch was not tried |
| 5.7 | Seen at 390 by 844 and 820 by 1180 | The tablet leaves the map small (14.1) |
| 6.1 to 6.3 | `nodes/world.test.ts`; seen in the example | |
| 7.1 to 7.3 | `packSeeds.test.ts`, `packs.test.ts`; the example seen whole | Pack examples have no gallery thumbnail, so none was made |
| 7.4 | Specs, routing, coverage, notice | Glossary and architecture were left out, and were written in the second stretch |
| 8.1 | 63 ms for a default world, its history and map; 3.7 ms a scrub step at the median on the largest | Not on a real graphics card |
| 8.2 | 10,002 tests here; CI green on 588ae1a | |
| 8.3 | Every card empty, after an error and at full size, in light mode | |
| 8.4, 8.5 | Not done; 16.5 and 9.1 take their place | |

# The second stretch (2026-12-27): the author's hand on the world

The first stretch makes a world and lets a person watch it. This one lets them have a say in it. A generated world is a
start; a story needs the river to have the name in chapter one, the empire to fall when the plot says, and the ruined
tower to be on the map.

## Calls made up front (each can be overruled)

- **A name of theirs is the name everywhere.** Renaming changes how a thing is told, never what happens: the same
  history, in the tables, the chronicle, the map and Journey.
- **An event of theirs really happens.** It is not a line added to the chronicle: a war is fought, a realm breaks, and the
  years after it follow. Only an event the simulation has no word for is a line and nothing more.
- **What they add comes in as a table** where it is a list (events, places), read by position, and by hand on the World
  surface where it is one thing (a name). Both save on the card that makes that part of the world.
- **Roads are made by history**, since they join towns, and Journey takes them.
- **No new card** unless a job has nowhere to go.

## Phase 9: close out the first stretch honestly
- [ ] 9.1 A cold read of the whole diff by someone who didn't write it; every finding checked, then fixed or answered here.
- [ ] 9.2 Each open box above looked at by itself: the evidence named beside it, or the check done now, or left open.
- [ ] 9.3 `history.rs` at 1,800 lines: the chronicle's phrases in a file of their own.

## Phase 10: a history with fewer loose ends (backlog, from the first stretch)
- [ ] 10.1 A realm's capitals through the years: in the history, the Realms table's reader, the payload and the map's stars.
- [ ] 10.2 Colors: two living neighbors never within a few steps of each other on the wheel, held through the years.
- [ ] 10.3 Every war has an ending that is told, also when a third realm or a collapse ends it.
- [ ] 10.4 A quiet world (conflict 0) that still changes: more joining, parting and moving of borders by agreement.
- [ ] 10.5 The laws re-tested over many seeds; the same timings or better.

## Phase 11: their own names
- [ ] 11.1 Renames on Hex World (rivers, landmasses) and World History (realms, settlements), saved with the card.
- [ ] 11.2 Rust applies them as names are given, so the chronicle tells them; a name already taken is refused.
- [ ] 11.3 On the World surface: a name in the Tile panel is a field; a changed one shows what it was and goes back.
- [ ] 11.4 Tests: the same history under other names, tables that still agree, a save round trip.

## Phase 12: their own events
- [ ] 12.1 `Your Events` on World History: year, event, realm, other realm or place, and what happened, by position.
- [ ] 12.2 War, Collapse, Rebellion, Union, Plague and Settlement are made to happen; any other word is a note.
- [ ] 12.3 One that can't happen (a realm not there that year, a place nobody lives in) is counted and said, never dropped quietly.
- [ ] 12.4 In the chronicle and on the scrubber they are told apart from the made ones.
- [ ] 12.5 Tests for each kind, each refusal, and that the years before an event are the years without it.

## Phase 13: their own places, and roads
- [ ] 13.1 `Places` on World Map: a name, a column and a row, and the years it is there if given; drawn above the towns.
- [ ] 13.2 Journey goes to one of them by name.
- [ ] 13.3 Roads between towns, built as the towns are, along the easy ground; a table in the Cube.
- [ ] 13.4 Drawn under the towns, by the year; Journey is quicker on them.

## Phase 14: the map
- [ ] 14.1 An upright tablet: the chronicle under the map.
- [ ] 14.2 The map as a picture: saved at a size to print, in the layer and year on screen.
- [ ] 14.3 The slow scrub steps: placing labels only when the realms' shapes changed enough to matter.
- [ ] 14.4 Zoom, pan and pinch checked with touch events; keys for the layers.
- [ ] 14.5 The surface at 300 by 200, in light mode, on a phone, with everything on.

## Phase 15: the vault and the map are one thing
The author, 2026-12-27: "we want tight obsidian integration using the existing surfaces. ideal situation is a vault <-> hexmap
thing right?" So this comes before the example, and Obsidian is where the author's side of a world lives.

**Who owns what**, so nothing is ever fought over:

| In a note | Owned by | Going |
|---|---|---|
| the note's name; `type`; an event's `year`, `event`, `realm`, `other`; a place's `column`, `row`, `from`, `to`; the text | the author | vault to map |
| `made`: the name a thing was made with, which is how a renamed note is still known | the map, once | both |
| `realm`, `people`, `founded`, `capital`, `column`, `row` … of a realm or settlement | the map | map to vault |

- [ ] 15.1 **Vault to map.** A `Notes` input on Hex World and World History takes Vault Folder's Cube. A note says what it is with `type`: `realm`, `settlement`, `river`, `landmass`, `place` or `event`. Rename a town's note in Obsidian and the town is renamed on the map.
- [ ] 15.2 One note that can't be read (an event with no year) is said by its name and the rest go on.
- [ ] 15.3 **Map to vault.** World Map has a `Notes` output, a row a realm and settlement, with the path of the note it already has or the one it would get, and its properties; realms as wikilinks, so Obsidian's own graph draws the world. It goes into Write to Obsidian as it is, which patches properties, leaves the text alone and writes only when Run is pressed.
- [ ] 15.4 Round trip: written, renamed and moved in the vault, read, written again; no note doubled and no word of the author's lost.
- [ ] 15.5 **From the surface into Obsidian.** The Tile panel shows a thing's note and opens it. A tile with none offers New Note, a link that has Obsidian make it with its place filled in, so Solenoid itself still writes nothing without Run.
- [ ] 15.6 A gazetteer Report, and the map as a picture in a note, by the cards there are.
- [ ] 15.7 The demo vault gets an Aurenne folder, so all of it can be tried in the browser, and the example uses it.
- [ ] 15.8 The loop driven with the desktop's own file code against a real folder, and the notes opened in a real Obsidian if the rig runs here.

## Phase 16: finish
- [ ] 16.1 The example uses a name, an event and a place of Ines's; reshot.
- [ ] 16.2 Specs, socket docs, catalog words, coverage, glossary, digest, backlog.
- [ ] 16.3 Timings again, against the first stretch's.
- [ ] 16.4 Full checks, push, CI to the end.
- [ ] 16.5 A game master's evening, played through; what annoyed, fixed.

## What stands behind the second stretch's boxes (2026-12-27)

| Box | Evidence | Short of what it says |
|---|---|---|
| 9.1 | Ten defects found on 588ae1a, each reproduced, all fixed. Tests for Water, half a place, uncounted towns, small rivers and huge numbers; Controls tried in the app | The popup's "not in the table" fix was not looked at |
| 9.2, 9.3 | The table above; `chronicle.rs`, `ground.rs` and `roads.rs` split off, answers unchanged over 24 histories | |
| 10.1 to 10.5 | `history.rs` tests and 3,000 random worlds. Neighbors with like colors 7.9% to 1.5%, wars never ended 45 to 0 | Slower: 20 to 23 ms at 120 by 80, 102 to 130 at 300 by 200 |
| 11.1 to 11.4 | `worldAuthor.test.ts`; a realm renamed on the surface of the example | |
| 12.1 to 12.5 | `worldAuthor.test.ts`, `chronicle.rs` tests, 19,000 random wishes | |
| 13.1 to 13.4 | `worldAuthor.test.ts`, `journey.rs`; seen in the example | Places are an input of World History, not World Map, so Journey knows them too |
| 14.1, 14.2 | Seen at 820 by 1180; a 4000 px PNG saved in the browser | The desktop's save dialog was not tried |
| 14.3 | Median step 3.1 to 2.8 ms | The slowest steps did not measurably improve |
| 14.4 | Real touch events in Chromium | Not on a device |
| 14.5 | | A real 300 by 200 world was not looked at |
| 15.1 to 15.5 | `obsidianCreatesNotes.test.ts` goes round the loop: write, rename, move, read, write. The example reads the demo vault | Open Note and New Note were checked as links, never against Obsidian |
| 15.6 | The Report was run and read | It is not in the example, and the map as a picture in a note was not tried |
| 15.7 | `demo-vault/Aurenne`; seen | |
| 15.8 | Not done: no real folder and no real Obsidian | |
| 16.3, 16.5 | Not done, but for the history timings above | |

# The third stretch (2026-12-27): down into a hex

The author: "the reason I was suggesting cubes is so that you could drill down by hex tile", and, asked whether that is a row that
opens or a map inside a hex, "a little bit of both". So a hex is a row of a Cube that opens, and a place on the map that opens,
and both show the same things.

**What others do, and what is taken from it**
- Red Blob Games' mapgen4 and its notes on rivers: the hard part of terrain is mountains and rivers that agree. An arXiv paper on
  zooming (2504.08383) says it plainly: rivers can't be placed on a local map without the global one. So a local map is *led* by
  the world above it, never generated fresh.
- Dwarf Fortress: a world is worth exploring because its history left things in it. We have the history already.
- The Alexandrian on hexcrawls: a hex is keyed with places, and every place has a clue to another. So finds point at each other.
- Ours alone: it is all tables, so a hex can be filtered, charted, sent to a vault, or joined to anything.

## Phase 17: a hex is a row that opens
- [ ] 17.1 `Tiles that year` is a Cube: beside its plain columns, each hex holds tables of who held it, what happened there, its settlements and their people, its places and finds. Blank where there is nothing.
- [ ] 17.2 The nested tables are made once a world, so scrubbing costs no more than it did; timed.
- [ ] 17.3 Opened in the Cube popup, down a hex into its tables and back.
- [ ] 17.4 The Tile panel and the row say the same things.

## Phase 18: a hex has a map in it
- [ ] 18.1 `World Region`: a World in, a place and how wide, and a World out, finer. World Map, Journey and another World Region take it as they take any world.
- [ ] 18.2 Heights follow the world's, with detail that is a function of where it is, so two regions that overlap agree.
- [ ] 18.3 The same coast, lakes, rivers by name, land, borders through the years, towns, roads, places and finds.
- [ ] 18.4 What a finer map adds: villages where the land feeds people, and winding rivers and roads.
- [ ] 18.5 Tests: overlap agrees, towns stay on land and in their realm, a region of a region, one at the map's edge.
- [ ] 18.6 From the World surface: open a hex and go in, with a trail back out, the year and layer kept. No card needed.

## Phase 19: something in a hex
- [ ] 19.1 Finds, made from what happened: ruins of abandoned towns, battlefields, old capitals, tombs of fallen realms, plague graves; and natural wonders and lairs where nobody ever lived.
- [ ] 19.2 Each has a name, a year it dates from, a sentence that says why it is there, and another find it leads to.
- [ ] 19.3 On the map from their year on, in the Tile panel, in the Cube, and as places Journey can go to.

## Phase 20: used
- [ ] 20.1 The example goes down a level: the country round the first town, and what is there to find on the way.
- [ ] 20.2 A game master's evening played on it; what annoys fixed. Largest size looked at. Timings.
- [ ] 20.3 Specs, tests, notes, checks, push, CI.

**Later, not now:** goods and trade that move the history; people with names and lines; a hex's own page of play notes.

## What stands behind the third stretch's boxes (2026-12-27)

| Box | Evidence | Short of what it says |
|---|---|---|
| 17.1, 17.3, 17.4 | `Tiles` on World History and World Region; `worldAuthor.test.ts`; Open Row seen in the app | It is not `Tiles that year`: nested, that made a scrub step 55 ms against about 20, so it moved to the card a history is made on |
| 17.2 | A new year on the map, wasm, shared machine: 20 to 30 ms at 120 by 80 and 130 at 300 by 200, level with what was shipped before | The 5 ms in the first stretch's notes is the core's part alone |
| 18.1 to 18.5 | `region.rs` tests; seen in the example. 17 ms a region in the core | |
| 18.6 | Two levels down in the real app. 0.13 to 0.4 s the first time at 120 by 80, 0.5 to 0.7 at 300 by 200, about 2 ms again | |
| 19.1 to 19.3 | `finds.rs` tests, 25 read through | |
| 20.1 | The example hunts the crown of Avenmoor, a find its own history made | |
| 20.2 | The largest world looked at, and its coasts, rivers and ranges reworked for it | The evening was not played |

Beyond the plan: `land.rs` makes ragged coasts, rivers that gather and ranges that branch, at about 12% more time.

# The fourth stretch (2026-12-27): a world you can ask

The author: "keep working. read, make a plan, make the Worldgen pack amazing and tight and right and 100x better". Played as Ines on
the example first. What annoyed: no way to look a name up among 300 towns; a realm is a color with no story and no people in it;
"how far is it" needs a card; a new Hex World gives no hint that a history can follow; close to, there is nothing on the ground; and
going in takes a quarter of a second.

## Phase 21: quick
- [ ] 21.1 A Cube that has crossed to JavaScript comes back to the core by its id, as a table does, so a world is never parsed twice. Going in, and every card that takes a World, gains by it.
- [ ] 21.2 Timed before and after through the app's own path.

## Phase 22: people and goods
- [ ] 22.1 Every realm has rulers, one after another, with how each reign ended; houses that last and houses that fail. The chronicle, the tombs and the finds name them.
- [ ] 22.2 What the ground gives: salt, iron, horses, furs, wine, gold and the rest, where they would be. Towns grow on them, realms want them, and wars say so.
- [ ] 22.3 Tables, map, tile row and vault notes carry both.

## Phase 23: ask the map
- [ ] 23.1 Find: a name typed, any town, realm, river, land, place, find or ruler, and the map goes there.
- [ ] 23.2 A page for a realm and one for a town: arms, rulers, how it grew and shrank, its towns, its wars, what it left.
- [ ] 23.3 How far: from here to there on the map, the days and the way, with no card.
- [ ] 23.4 Arms for every realm, made from its name and people, the same everywhere.
- [ ] 23.5 A world with no history offers one, and adds the cards.

## Phase 24: the ground itself
- [ ] 24.1 Streams that feed the rivers, in a region.
- [ ] 24.2 Fields round the towns and villages, as large as their people that year.
- [ ] 24.6 **Five levels** (the author, 2026-12-27: "maybe one level closer than town. so that people can do individual properties, castles, dungeon type things", "maybe world country region/state/province, then city/town, then property?"): World, Country (a realm framed to its borders), Province (the land round a hex), Town, Property (a floor plan: castle, temple, inn, house; a tomb, ruin or lair as a dungeon), and nothing past that. A province is always cut from the world and a town from its province, so a place is in one spot by every way in.
- [ ] 24.3 ~~Three levels~~ A bottom, now 24.6 **Three levels and no more** (the author, 2026-12-27: "it seems like there's an unlimited amount of drill down"): the world, the country round a place, a town. A tile of land is never finer than a kilometer.
- [ ] 24.4 **The right coastline** ("making sure like a coastal hex drill down has its right coastline"): every tile of a region is part of one hex of the world, whose shape shows through with ragged edges; the hex gone into is outlined.
- [ ] 24.5 **Towns open too** ("cities should drill down too right? cohesion"): districts, walls, landmarks and the roads in, on the ground the country map shows there, growing and shrinking with its people through the years.

## Phase 25: right
- [ ] 25.1 A second cold review, every finding fixed or answered.
- [ ] 25.2 The example's story found again and played through; specs, checks, push, CI.

## What stands behind the fourth stretch's boxes so far (2026-12-27)

| Box | Evidence | Short of what it says |
|---|---|---|
| 21.1, 21.2 | A Cube with a big table comes back by id (`kept_cube`). At 120 by 80, wasm: province 270 to 133 ms, town 251, property 29, a way 10 | At 300 by 200 a province is 456 ms and a town 673 |
| 22.1 to 22.3 | `rulers.rs`, `goods.rs` and their tests; 3,000 random worlds; lists read | |
| 23.1 to 23.5 | `tests/graph/worldMap`; seen | Give It a History was seen, not pressed; a rename on the new pages was not tried |
| 24.1, 24.3, 24.4, 24.6 | `region.rs`, `town.rs` tests; provinces laid under the world's hexes and compared; `worldAuthor.test.ts` goes down all five | |
| 24.2, 24.5 | `townPlan.test.ts`; seen from 298 to 115,000 people. After Watabou's generators (https://watabou.github.io), which the author sent as the bar: the ideas, not the code or the look | A year step on the largest town is 11 to 15 ms, over the 3 it was |
| 24.6 | Buildings and dungeons told from the year entered, locks that can be opened (`property.rs` tests) | Three or four sentences a room, so many inns repeat |
| 20.2, 25.2 | The example played from the map to the tomb and onto a session sheet; what annoyed fixed | One evening, by its maker |
| 25.1 | Eleven defects found on 0a548fe, two of which damaged vault notes; all fixed, the vault's with tests | |

# The fifth stretch (2026-12-27): there and back

The author: "reminder that the target goal is to be able to world build somewhat in obsidian, come into solenoid, render and edit and
generate more stuff, then go back to obsidian especially with the stuff you wanna keep / write down. this is vague on purpose".
Held against that: a note could only rename what the generator had made, and what went back was every town or none.

**The two promises**
- **What you wrote is true.** A note about a thing makes the thing, however little it says; what it doesn't say is made up.
- **What you keep stays.** A thing kept from the map is a note, and from then on it is there in every world made over it, whatever else changes.

## Phase 26: written first
- [ ] 26.1 A realm, town, river, land or place written in Obsidian exists: where it says, or where it says it is near, or somewhere that suits it.
- [ ] 26.2 Loose notes read: `type` in any everyday word (kingdom, city, port, island, dungeon), or a tag, or the folder it is in; a place as `45, 12`, as a column and a row, or `near: Ashport`.
- [ ] 26.3 Pins: a note that says where and since when holds, though the seed, the settings or another note has changed the history round it; where it agrees with the history already, nothing moves.
## Phase 27: kept
- [ ] 27.1 Keep, on everything the map can show: a realm, a town, a ruler, a find, an event, a building with its key.
- [ ] 27.2 Its note starts as its story, with links, and is the author's from then on: written once, never over.
- [ ] 27.3 Vault Notes are what is kept and what has a note already; everything, only when asked.
- [ ] 27.4 One press from the map to the vault, by the Write to Obsidian card connected.
## Phase 28: round
- [ ] 28.1 The whole way there and back tested: notes first, a world round them, things kept, the world changed, and every note still true.
- [ ] 28.2 The example starts from Ines's notes and ends in them.

# The sixth stretch (2026-12-27): everything with a name is a page

The author: "do as you wish. just keep tight obsidian integration...eg a religion should be able to have a vault page. it should be a
seamless back and forth vault world build to solenoid worldbuild".

**The rule**: if the world has a name for something, it can be a note, both ways. Written first it is true; kept it stays; a link to it
in any note is a link to it on the map. A kind of thing isn't done until its note is read, written, kept, renamed and opened.

## Phase 29: no seam
- [ ] 29.1 Coming back to the app reads the vault again if a note changed: no Refresh to press.
- [ ] 29.2 What the map has just written is read back at once.
## Phase 30: rulers, the last thing that only goes one way
- [ ] 30.1 A ruler written, on a realm's note or their own, reigned; one kept reigns in any other history.
## Phase 31: religions
- [ ] 31.1 Faiths begin, spread along roads and by rulers, split and fade, told in the chronicle; a year moved moves them.
- [ ] 31.2 A Faiths layer, a faith's page, a town's and a realm's faith in the panel.
- [ ] 31.3 A religion's note, both ways; `religion:` on a realm's or a town's.
## Phase 32: your own land
- [ ] 32.1 A picture as a heightmap: a painted coast or real terrain, and the world made on it.
- [ ] 32.2 The heights out as a grayscale picture.
## Phase 33: quests
- [ ] 33.1 Who wants what, who is in the way, and what happens if nobody goes: made of the history, each a note both ways.
