---
aliases: ["Worldbuilding pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[C100]] chartIsAValue, [[C130]] rustCore, [[C25]] firstClassUnits -->

# Spec: Worldbuilding pack

Serves [[B15]] leanCore. This spec covers hex-tile worlds for stories and games: the land, the history its peoples live out, the map that scrubs through it, and the way between two places. The author's ask (2026-12-27): "a whole optional Pack surface dedicated to hex-tile map worldbuilding", with Azgaar's Fantasy Map Generator as "a starting point", "ultrafast WASM", "storage in Cube objects as much as possible" and "time scrubbing".

- **Files:** The pack is registered in `packs/worldbuilding.ts`, off by default. The node classes are in `nodes/world.ts`, their Rust bodies in `crates/solenoid-core/src/nodes/world.rs`, and the generator, which knows nothing of cards, in `crates/solenoid-core/src/world/`. The cards draw in `components/WorldNodes.tsx`; the map, its scrubber and the World surface are in `components/worldMap/`; `worldNav.ts` leads a click on a map back to its card.
- **What came from Azgaar:** the order of the steps, lumps and ranges for a land shape, and a cost to cross each biome. His map is one moment with past wars rolled over it. A year to scrub to needs a history that happened, so here it is simulated.

## The world is a Cube

A world leaves Hex World as one Cube of one row ([[frame-model#The Cube value]]): `Seed`, `Width`, `Height`, `Tile Size (km)`, and a nested table for each kind of thing. World History hands on the same row with its own tables added, so one cable carries everything and any Cube or table card reads into it.

| Table | A row per | Added by |
|---|---|---|
| `Tiles` | tile, in reading order | Hex World |
| `Rivers`, `Landmasses` | river, landmass | Hex World |
| `Realms`, `Settlements` | realm or settlement there has ever been | World History |
| `Settlement Growth` | settlement and census | World History |
| `Territory` | tile changing hands, in year order | World History |
| `Census` | realm and census | World History |
| `Events` | thing worth telling | World History |

- **People count from 1.** `Tile`, `Column` and `Row` start at 1 in every table, a tile being its place in reading order. The Rust and the map's payload count from 0.
- **What a table shows is what the world is.** Heights are whole meters, warmth and river flow are to a tenth. They are rounded when the world is made, so one read back from its Cube is the same world to the bit.
- **Reading one back** goes by table and column name, since these are the pack's own tables and not a person's. A Cube with a table missing, a sorted or filtered `Tiles`, or a name that is nowhere else is `#VALUE!` saying which.
- **The last few worlds read are kept** (`LAST`, `nodes/world.rs`) by the Cube's identity, which can't go stale since a value on a cable never changes. So a new year on World Map reads nothing twice.
- **Size:** up to 60,000 tiles.

## Hex World

A world is a function of its settings and its seed, the same natively and in wasm: chance is seeded (`chance::Dice`), and past plain arithmetic only `libm` is used. `land::make` runs the steps in order:

1. **Shape.** Six land shapes, cut at the height that leaves the asked share of tiles above the sea, so `Land (%)` 35 is 35%. Mountains follow ridge lines rather than the middle of the land.
2. **Wear.** Five rounds of water cutting downhill, more where more passes, and slopes slumping.
3. **Paint** (below), so that everything after it answers to it.
4. **Climate.** Warmth by latitude and height. Rain by wind: the trades and the polar winds blow from the east and the westerlies from the west, each filling over the sea and dropping its water on land, most where the ground rises, so a range has a dry side.
5. **Water.** Every hollow is filled to its rim and all land drains to the sea with no loop. A deep hollow is a lake where enough rain falls, and a salt flat where it doesn't. A tile is on a river once about seven tiles of ordinary rain drain through it, whatever the tile's size.
6. **Biomes** by warmth and rain, then how many people each tile feeds (`People Fed`): its biome, less on slopes, more on a river or a shore.
7. **Names.** Nine sets of sounds, one to a broad region, so the names of one part of the map go together.

`Top latitude` and `Bottom latitude` place the map on its planet, so a map can be all tundra, straddle the equator or run south. Settings outside their range are refused rather than bent.

### Painted tiles

What is painted on the World surface is saved on Hex World as text (`paint`, `worldPaint.ts`): `120x80|512-530e300,531e-200b5`, the size it was painted at, then runs of tiles with the meters added and the biome. It belongs here and not to the map that draws it, so the rivers, the rain and the history all answer to it. Meters are added to the height the tile was made with, so a new seed keeps the raise and not the mountain. At another size paint stays at its column and row, and the card counts the tiles that fell off; the next stroke drops them. A biome painted across water leaves the water alone.

## World History

`history::simulate` lives the years one at a time over the tiles.

- **The first realms** settle good land spread apart, `Starting Realms` first: a name, and the column and row it starts at if given, read by position. They found over the first decades.
- **Spread** goes by the cost of the ground: along valleys, rivers and coasts, slowly over hills, over short stretches of sea, and hardly at all into ice or deep desert.
- **Rise and fall.** Neighbors fight as often as `Conflict (%)` says, borders move by the year, and a capital taken can end a realm. Large and old realms strain: a province breaks away, or the whole comes apart. Empty land is settled again. Plagues are rare.
- **Only changes are stored.** `Territory` is every tile changing hands. Replaying it to a year gives that year's map, and its last year agrees with the last census.
- **Census** every ten years, further apart past 1,000 years.
- **Events** are a sentence each, meant to be read as a chronicle.

## World Map

A figure ([[chart-figures]], op `hexmap`) of a world and its history, with six layers: Realms, Terrain, Elevation, Temperature, Rainfall and Farmland.

- **The scrubber** moves the map without recalculating. The figure holds every change and steps between years by applying them forward or back (`hexMapData.ts`), painting only the tiles that changed. The card's `Year` is set, and everything after it recalculates, once: on release, on pause, or on a year typed.
- **Year** is the last year while it is empty. A year from another card, such as a slider on Controls, is followed. The scrubber then looks around and sets nothing. A year past the history is its last one, and the Year output says which was drawn.
- **Tables that year:** every tile with its realm, the realms standing with their tiles and people, and the settlements with whose they are. People come from the last census at or before the year.
- **Wherever it is drawn:** as with a Controls panel ([[controls#A pick wherever it is drawn]]), a scrub on a Display, a Dashboard or a Report sets the World Map it came from.
- **The payload** (`HexMapPayload`) packs its long lists as base64, since a list a tile long is most of what a figure this size costs to send.

## The World surface

Open World on Hex World or World Map opens the map over the whole window, as a Dashboard opens its board ([[user-surfaces]]): the map to pan and zoom, the layers, the scrubber along the foot, the chronicle following the year, and what is known of a pressed tile. Where a Hex World is upstream (`worldMaker`), brushes raise, lower, flood and plant the land, a stroke being one step to undo.

## Journey

The quickest way between two places, each a settlement's name in any case or a column and row such as `45, 12`. A tile takes its size times how hard its ground is to cross (`BIOMES`, open grass 1), more for a climb, at `Pace (km a day)`: 30 is on foot. A ship makes 130 km a day and costs a day to find and leave, and is taken where that is faster unless the card says land only. With no way there it is `#SOLVE!`. World Map draws the `Route` it is given, reading only its first column.

## Tests

- `world::` in the Rust core: the grid's neighbors and distances, every shape's share of land, all water reaching the sea, paint, the history's own laws, and a journey's path.
- `nodes::world`: a world and its history read back from their Cube equal, and the paint text.
- `nodes/world.test.ts`: the four cards, their refusals and saves, and World Map's tables against the changes it draws from.
- `worldMap/`: scrubbing back and forth against a replay from the start, the paint text both ways, and labels.
