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
| `Capitals` | seat a realm was ruled from | World History |
| `Roads` | tile of a road | World History |
| `Rulers` | reign | World History |
| `Places` | place of the author's | World History |
| `Finds` | thing to be found | World History |
| `Walls` | tile inside a town's walls | World Place |
| `Floors` | floor of a building | World Place |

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
- **Only changes are stored.** `Territory` is every tile changing hands. Replaying it to a year gives that year's map, and at a census year it agrees with that census.
- **Census** every ten years, further apart past 2,000 so there are at most about 200. A settlement founded since the last one has no people counted yet, and reads blank.
- **Events** are a sentence each, meant to be read as a chronicle.

### Roads

A settlement is joined to one or two near it as it is founded, along the easiest ground, following a road already there for as much of the way as it can. The `Roads` table has a row per tile, a road after another, with the years it was built and lost. They are drawn under the towns, and Journey takes them.

### Finds

What a history leaves behind, in about one land tile in twenty-five (`world/finds.rs`): the ruins of towns given up, battlefields, the halls of fallen realms, tombs, plague graves and lost relics, and lairs and wonders where nobody ever lived. **Each is there for a reason the history gives**, and says it in a sentence with the real names and years. It is there from the year it happened. Most lead to another find, one that already existed or is worded as left later, so following them is a trail through the history. They have dice of their own: adding them moves nothing that happens.

## Down into a tile

The author, 2026-12-27: "the reason I was suggesting cubes is so that you could drill down by hex tile", and, of a row that opens or a map inside a hex, "a little bit of both". So both, showing the same things.

### A tile is a row that opens

`Tiles` on World History and World Place is a Cube of a row per tile: its plain columns, whose it is at the end, and its own tables, blank where there is nothing.

| Column | Each row inside is a |
|---|---|
| `Settlements` | settlement there has been, with `People by Year` inside it |
| `Finds`, `Places`, `Events` | thing found, placed or that happened there |
| `Held By` | realm that held it, from a year to a year |

It is the same in every year, so it is made with the history. World Map's `Tiles that year` stays a flat table: nested, it cost ten times as much at every step of the scrubber. Open Row in the Tile panel opens the one tile's row, its tables first and its blank columns left out.

### Five levels, and nothing past them

The author, 2026-12-27: "it seems like there's an unlimited amount of drill down", "making sure like a coastal hex drill down has its right coastline", "cities should drill down too right? cohesion", "maybe one level closer than town. so that people can do individual properties, castles, dungeon type things".

| Level | What it is | A tile | Made by |
|---|---|---|---|
| World | everything | 30 km | Hex World, World History |
| Country | a realm, to the borders it ever had | about 8 km | `region.rs` |
| Province | the land round a hex, with its villages | 3 km, never under 1 | `region.rs` |
| Town | districts, walls, streets and landmarks | 60 m | `town.rs` |
| Property | a floor of a building or a dungeon | 1.5 m | `property.rs` |

**World Place** makes any of the four from a World and a place in it, and answers a World, so World Map shows it and Journey crosses it. On the World surface the same maps open with no card (`worldLevels.ts`): Go In on a hex, Open Country on a realm's page, Go Into on a town, Go Inside on a building or a find, with a trail back out.

- **The level above leads.** Every tile of a finer map is part of one hex of the world, and takes its land, its sea, its river and its owner from it. Only the hex's edge is frayed, never as far as its middle: its shape shows through, no island is lost and no bay filled. A river can't be placed on a local map without knowing where it runs on the whole one, so none is made up, but for the streams that feed them.
- **What is added is a function of where a tile is**, in kilometers from the whole world's first tile (`East (km)`, `South (km)`), never of which map is looking. A country and a province are both cut from the world, and a town from its province, so a place is in one spot by every way in.
- **Villages** stand where the land feeds them, some years after it is first held. They are not in the world's own tables, and are named for the whole world at once so a name is one village's.
- **A town** is built outward from its market over the easiest ground, along its roads, river and shore, a tile of houses to 47 people, so it grows, shrinks and is left as the history counted it. Its districts stand where a world's realms do, so everything that shows, scrubs and tables a world does so for a town. It walls itself at 4,000 people and again when it has outgrown them. A realm ruled from it has its palace there for those years. What stands on each tile is drawn, not kept: streets, blocks, lots and houses are worked out from the map (`worldMap/townPlan.ts`), the same every time, and come and go with their tile. The bar is Watabou's generators; the look is ours.
- **A property's** rooms stand where realms do too, and its finds are its key: what each room is, what is dangerous, worth having or hidden. It is told from the year it is gone into (`Year`): a tomb of nine years has flowers on the step and one of six hundred has robbers' names, and nothing is said of what hasn't happened yet or is paid for by a realm already gone. Its size and rooms are the same in every year.
- **A lock can always be opened.** Some doors in castles and dungeons are locked, sealed or barred, and the key, the word or the lever is in a room that can be reached first, told in both. The idea is the PCG wiki's ([puzzles and plot](https://pcg.wikidot.com/pcg-algorithm:procedural-puzzles-and-plot-generation)); a test opens every one from the way in.
- **A piece of a world is marked so** (`Part of a World`): its counts are a piece's, realms that hold nothing on it are left out, and World Map has no Vault Notes for it, since those hold the whole world's.
- A realm is counted whole in `Census`, however little of it is on the map. Names, paint and new notes are for the world itself.

## The author's hand

A world that is only watched is not much use to a story. Three things are the author's to say, and World History takes them (Hex World the names of rivers and landmasses), so everything after it agrees.

### Their own names

A name typed over one on the World surface is saved on the card that made the thing (`renames`, by the name it was made with), and is its name everywhere: tables, chronicle, map, Journey. **A rename changes how a history is told and never what happens.** The name maker still makes the name and draws on as before; only what it answers differs (`Namer::told`). A made name the author gave to something else becomes `Bazut II`. Two things renamed the same is `#VALUE!`, since the tables know things by name.

### Their own events

`Your Events` reads by position: a year, the event, the realm, the other realm or a settlement (or a tile, `45, 12`), and the author's words for it.

- **They really happen.** War, Collapse, Rebellion, Union, Plague, Settlement, Founding, Abandonment, Conquest, Siege and Peace are carried out in that year, and the years after follow from them. The years before are the same, tile for tile, as without them.
- **Note**, or any word that isn't one of those, is only written in the chronicle, and has to come with words. A word a letter or two off one of them is refused with the one it looks like: taken for a note it would do nothing and look as if it had.
- **One that can't happen** (a realm that has fallen, a name nobody has) is said on the card with its row and the reason, and the rest go on. It is not an error of the card, since moving one year in a long table must not blank the map.
- In the `Events` table they are `Yours`, and the map tells them apart.

### Their own places

`Your Places` reads a name, a column and a row, then the first and last year it is there. They touch nothing in the history. They travel in the Cube as `Places`, so World Map marks them and Journey goes to one by name.

## World Map

A figure ([[chart-figures]], op `hexmap`) of a world and its history, with six layers: Realms, Terrain, Elevation, Temperature, Rainfall and Farmland.

- **The scrubber** moves the map without recalculating. The figure holds every change and steps between years by applying them forward or back (`hexMapData.ts`), painting only the tiles that changed. The card's `Year` is set, and everything after it recalculates, once: on release, on pause, or on a year typed.
- **Year** is the last year while it is empty. A year from another card, such as a slider on Controls, is followed. The scrubber then looks around and sets nothing. A year past the history is its last one, and the Year output says which was drawn.
- **Tables that year:** every tile with its realm, the realms standing with their tiles and people, and the settlements with whose they are. People come from the last census at or before the year.
- **Wherever it is drawn:** as with a Controls panel ([[controls#A pick wherever it is drawn]]), a scrub on a Display, a Dashboard or a Report sets the World Map it came from.
- **The payload** (`HexMapPayload`) packs its long lists as base64, since a list a tile long is most of what a figure this size costs to send.

## The World surface

Open World on Hex World or World Map opens the map over the whole window, as a Dashboard opens its board ([[user-surfaces]]): the map to pan and zoom, the layers, the scrubber along the foot, the chronicle following the year, and what is known of a pressed tile. Where a Hex World is upstream (`worldMaker`), brushes raise, lower, flood and plant the land, a stroke being one step to undo.

## The vault and the map

The author, 2026-12-27: "we want tight obsidian integration using the existing surfaces. ideal situation is a vault <-> hexmap thing". A world's notes are read with Vault Folder and written with Write to Obsidian; the pack adds an input, an output and two buttons.

| Of a note | Whose | Goes |
|---|---|---|
| Its name, its text, an event's `year`, `event`, `realm`, `other` and `text`, a place's `column`, `row`, `from` and `to` | the author's | vault to map |
| `type`, and `made`, the name the thing was made with | the map's, once | both ways |
| `realm`, `capital`, `people`, `tiles`, `founded`, `ended`, and a settlement's `column` and `row` | the map's | map to vault |

Nothing is written by both sides, so nothing has to be reconciled.

- **Vault to map.** `Notes` on Hex World reads notes with `type: river` or `landmass`, and on World History `realm`, `settlement`, `event` and `place`. The properties are found by name, as Vault Folder and Write to Obsidian both do. A thing goes by its note's name, and `made` says which thing it is, so renaming the note in Obsidian renames the town. An event does what a row of `Your Events` does; its words are its `text`, or else the note's name. Notes of any other `type` are left alone.
- **A note that can't be used** is listed on the card by its path with the reason, and the rest go on. A vault is always half written.
- **A note is matched by `made`, never by the name it goes by**, so one renamed to what another thing is called can't be written over that thing's note. A name another note has is refused with a line; one only a made thing has makes that thing step aside ("II"), and it is still known by what it was made as.
- **Two names that come to one file** (a file can't hold `: ? / "`, and many disks keep no case) get two files, the second numbered, and a name keeps the characters its file lost.
- **A note wins over a name typed on the map**, and the map then refuses to rename that thing and says which note to rename.
- **Known** in the Cube holds what has a name or a note of the author's, so World Map finds a note wherever in the vault it was moved to.
- **Map to vault.** `Vault Notes` on World Map has a row per realm and settlement there has been up to that year, with `path` first: the note it has, or the one it would get in `Notes folder`. Realms and capitals are links, so Obsidian's graph draws the world. It goes into Rows on Write to Obsidian, which leaves the text alone and writes only on Run; its **Create notes** makes those that aren't there ([[reports-and-notes#Write to Obsidian]]).
- **From the surface.** The Tile panel opens a thing's note, or has Obsidian make one (`obsidian://new`) with its `type`, `made` and place filled in. Solenoid writes no file there.

## A gazetteer

There is no card for it, because the ordinary ones do it: `Settlements that year` and `Events` through Nest Join on `Tile` give each town its own events, a Report with that Cube on Records writes a page a town, and Write to Obsidian makes each page a note. Frontmatter in the Report's text becomes the note's properties. The pack's example has the Report.

## Journey

The quickest way between two places, each a settlement's or a place's name in any case, or a column and row such as `45, 12`. A tile takes its size times how hard its ground is to cross (`BIOMES`, open grass 1), more for a climb and little on a road, at `Pace (km a day)`: 30 is on foot. A ship makes 130 km a day and costs a day to find and leave, and is taken where that is faster unless the card says land only. With no way there it is `#SOLVE!`. World Map draws the `Route` it is given, reading only its first column.

## Tests

- `world::` in the Rust core: the grid's neighbors and distances, every shape's share of land, all water reaching the sea, paint, the history's own laws, and a journey's path.
- `nodes::world`: a world and its history read back from their Cube equal, and the paint text.
- `nodes/worldAuthor.test.ts`: names, events and places, each refusal, and the years before an event unchanged.
- `nodes/world.test.ts`: the four cards, their refusals and saves, and World Map's tables against the changes it draws from.
- `worldMap/`: scrubbing back and forth against a replay from the start, the paint text both ways, and labels.
