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
| `Religions` | religion there has ever been | World History |
| `Religion Growth` | religion and census | World History |
| `Beliefs` | tile changing faith, in year order | World History |
| `Quests` | quest there has ever been | World History |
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
2. **Wear.** Eight rounds of water cutting downhill, more where more passes, and slopes slumping.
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
- **A town** is built outward from its market over the easiest ground, along its roads, river and shore, a tile of houses to 47 people, so it grows, shrinks and is left as the history counted it. Its districts stand where a world's realms do, so everything that shows, scrubs and tables a world does so for a town. It walls itself at 4,000 people and again when it has outgrown them. A realm ruled from it has its palace there for those years. What stands on each tile is drawn, not kept: streets, blocks, lots and houses are worked out from the map (`worldMap/townPlan.ts`), the same every time, and come and go with their tile. The bar is Watabou's generators; the look is ours. But **people build square** (the author, 2026-12-27, of those: "the amount of triangular buildings. people don't build like that normally"): a house is a rectangle or a few of them, true to its street, and a wedge of ground is left as yard, not built to its point.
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

- **They really happen.** War, Collapse, Rebellion, Union, Plague, Settlement, Founding, Abandonment, Conquest, Siege and Peace are carried out in that year, and the years after follow from them. The years before are the same, tile for tile, as without them. Revelation, Schism and Conversion are carried out too, on the world's religions, and leave its realms as they were ([[#Religions and quests]]).
- **Note**, or any word that isn't one of those, is only written in the chronicle, though a religion may begin from it, and has to come with words. A word a letter or two off one of them is refused with the one it looks like: taken for a note it would do nothing and look as if it had.
- **One that can't happen** (a realm that has fallen, a name nobody has) is said on the card with its row and the reason, and the rest go on. It is not an error of the card, since moving one year in a long table must not blank the map.
- In the `Events` table they are `Yours`, and the map tells them apart.

### Their own places

`Your Places` reads a name, a column and a row, then the first and last year it is there. They touch nothing in the history. They travel in the Cube as `Places`, so World Map marks them and Journey goes to one by name.

## World Map

A figure ([[chart-figures]], op `hexmap`) of a world and its history, with seven layers: Realms, Faiths, Terrain, Elevation, Temperature, Rainfall and Farmland.

- **The scrubber** moves the map without recalculating. The figure holds every change and steps between years by applying them forward or back (`hexMapData.ts`), painting only the tiles that changed. The card's `Year` is set, and everything after it recalculates, once: on release, on pause, or on a year typed.
- **Year** is the last year while it is empty. A year from another card, such as a slider on Controls, is followed. The scrubber then looks around and sets nothing. A year past the history is its last one, and the Year output says which was drawn.
- **Tables that year:** every tile with its realm, the realms standing with their tiles and people, and the settlements with whose they are. People come from the last census at or before the year.
- **Wherever it is drawn:** as with a Controls panel ([[controls#A pick wherever it is drawn]]), a scrub on a Display, a Dashboard or a Report sets the World Map it came from.
- **The payload** (`HexMapPayload`) packs its long lists as base64, since a list a tile long is most of what a figure this size costs to send.

## The World surface

Open World on Hex World or World Map opens the map over the whole window, as a Dashboard opens its board ([[user-surfaces]]): the map to pan and zoom, the layers, the scrubber along the foot, the chronicle following the year, and what is known of a pressed tile. Where a Hex World is upstream (`worldMaker`), brushes raise, lower, flood and plant the land, a stroke being one step to undo.

## A land of your own

A picture can be the land in place of a shape (`relief` on Hex World, `worldRelief.ts`, `land::Relief`): **Use a Picture** on the card and in the World's Paint panel. It is kept with the graph as gray, at most 256 pixels on its longer side, and the map takes its shape.

- **A heightmap** is light where it is high. Its flat dark is the sea, and so is what is clear in it; one with neither leaves `Land (%)` of the tiles dry, unless its name says ("sea at 38%", as one saved from a map does). Its heights are kept, but for folds too small for it to show, which let rivers gather; hollows fill.
- **A drawing** is told from a heightmap by its colors (`drawnLand`): two shades, whichever two; anything in color; ink on nothing. What runs round the edge is the sea. The coast is kept to the tile, and the land behind it is made up and worn by its rivers as any land is.
- A map of another shape has the picture whole in its middle and sea round it, and never stretches it.
- The seed still decides names, peoples and history, so one land can have any number of pasts. Paint goes on top.

## The vault and the map

**If the world has a name for something, it can be a note, both ways**, and a new kind of thing isn't done until its note is read, written, kept, renamed and opened (the author: "a religion should be able to have a vault page. it should be a seamless back and forth").

The author, 2026-12-27: "ideal situation is a vault <-> hexmap thing", and: "the target goal is to be able to world build somewhat in obsidian, come into solenoid, render and edit and generate more stuff, then go back to obsidian especially with the stuff you wanna keep / write down. this is vague on purpose". Two promises come of it:

- **What you wrote is true.** A note about a thing makes the thing, however little it says; what it doesn't say is made up.
- **What you keep stays.** A thing kept from the map is a note, and is there in every world made over it, whatever else changes.

Notes are read with Vault Folder and written with Write to Obsidian; the pack adds an input, an output and the surface's buttons (`nodes/world_notes.rs`, `worldKeep.ts`).

### In: what you wrote is true

`Notes` on Hex World reads rivers and landmasses, and on World History everything else.

- **What a note is about** is its `type` (or `kind`, `category`) in any everyday word or a few: kingdom, "ruined city", island, dungeon, battle. Without one, a tag says it, or else the folder it is in, so `Kingdoms/Veymar.md` with nothing in it is a realm. Words that are about other things too (power, state, history) count in a `type` and not in a tag or a folder; a template, an index and a folder's own note are nothing. The card says how many notes were read and how many were about something else.
- **Where** is a `column` and a `row`, `location: 45, 12`, or `near:` a town, a place or a find; a town may give its `realm`, a realm its `capital`. One that doesn't say goes somewhere that suits it, the same place every time. One written onto water stands on the shore beside it, and the card says so.
- **When** is `founded` (or `since`, `year`), and `ended`.
- **A name the world has already is that thing.** Someone opens a link in a kept story and starts writing: the note is about the town of that name, and nothing else moves. A river or landmass with no place and a new name is the greatest there is.
- **A realm or town is pinned** (`world::Pin`): it is in the history under that name, at that tile, from that year. Where the history makes it so already, nothing else moves, so forty kept towns change nothing in the world they were kept from. A realm with a place and no year was there first, exactly as a row of `Starting Realms` is.
- **What a place is called says what is inside it**: go into a castle and it is a castle, a tomb and it is a tomb (`property::inside_of`).
- `made` is what a thing was made as, in the notes the map writes. A note is matched by it and never by the name it goes by, so a town's note renamed or moved in Obsidian renames the town, and one given another town's name can't be written over that town's. A name another note has is refused with a line; one only a made thing has makes that thing step aside ("II").
- An event does what a row of `Your Events` does. One kept from a history (its `made` is the sentence) is never told twice, moves when its year is changed, and is a line of any other history. A find kept is there in any other history too, where it was, with a way in. A ruler is too: a `ruler` on a realm's note rules it last, and a note of their own (`type: queen`, with `realm`, `from`, `to`) says when.
- **A religion** is a note like any other: `founded`, `founder`, what it `holds sacred` (or `god`), its `holy place`, what it `broke from`, its `creed`. A realm or a town says what it believes with `religion`, and one nobody has written of begins there.
- **A quest** is too: `giver`, `goal`, `near`, `from`, `to`, `reward`, `against`, `otherwise`, `secret`, and its `text` or the note's own first paragraph where Vault Folder reads the body.
- **One note more moves as little as it can.** A religion's and a quest's name, people, place and years come from dice of their own cause and never from how many came before, so what a person has seen and written about is still there after the next note.
- **What can't be used** is listed on the card by the note's path with the reason, and the thing is made all the same with the rest of what it says. A vault is always half written, and nothing in it is passed by in silence.

### Back: what you keep stays

- **Keep**, on the World surface, on anything with a name: a realm, a town or village, a ruler, a religion, a find, a quest, an event, a river, a land, a place, a building with its key. It is saved on World Map (`kept`) with its story as it was seen.
- **A kept thing is known by what it was made as** (`keptAs`), not by what it is called: a building with its town, since every town has a market square, and an event by its sentence.
- **`Vault Notes`** on World Map has a row for each thing kept that has no note yet, and for each realm, town and religion whose note the map made; `Everything` gives every realm, settlement and religion up to that year. `path` is the note it has, or one in `Notes folder`.
- **A note starts with its story** (`note-start`: its rulers, what happened, what it left, the names in it as links) when Write to Obsidian makes it, and that text is the author's from then on: written once, never over.
- **A note the author wrote is never touched**, not a property. In one the map made, a realm's, a town's and a religion's own properties (`people`, `realm`, `ruler`, `column`, `creed` ...) are brought up to date at each Run, by name (`note-keys`), so a property the author adds is safe; every other kind is written once. A note found at a path nobody read is left alone, and the answer says so.
- **Writing changes nothing**: a vault read again after it is written makes the same world, to the letter (`obsidianCreatesNotes.test.ts`).
- Nothing is written but by Run or by Put in Vault, which runs the same armed card.
- Two names that come to one file (a file can't hold `: ? / "`, and many disks keep no case) get two files, the second numbered, and a name keeps the characters its file lost.
- **A name typed on the map** gives way to a note's: the map then says which note to rename.
- **Known** in the Cube holds what has a name or a note of the author's, so a note is found wherever in the vault it was moved to. A piece of a world writes no notes: they hold the whole world's places and counts.

## Religions and quests

Both are worked out over the finished history, as finds are, and nothing in it is changed by them: a world with neither has the same land, realms, wars and people to the letter.

- **Religions** (`world::faith`, words in `creeds.rs`): each begins at a place and a year for a cause in the history (a plague, a fall, a wonder, something the author wrote down), spreads from town to town by road, sea and ruler, splits and fades. `Beliefs` is a tile changing faith, as `Territory` is a tile changing hands. A Note of the author's about a sign in the sky always founds one, and nothing displaces it.
- **Quests** (`world::quests`): who asks, who is in the way and why, what happens if nobody goes, what they don't say. The giver and the goal are really there for as long as it is open, and what follows is what the history goes on to do. About 6 to 20 are open in a year.
- Neither may resemble a real religion or a stock errand: the author's bar for the pack is Watabou's.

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
