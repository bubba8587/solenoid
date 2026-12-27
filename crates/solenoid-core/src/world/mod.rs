//! [[B15]] leanCore: the Worldbuilding pack's worlds, made with no card in sight (`nodes/world.rs` binds them): a hex grid
//! of land and water (`land.rs`), its climate and what grows there (`climate.rs`), names (`names.rs`) and the history its
//! peoples live out (`history.rs`). The order of steps, the hills and ranges of a land shape and the travel costs of a
//! biome follow Azgaar's Fantasy Map Generator (MIT, `THIRD-PARTY-NOTICES.md`); the code is this repository's own.
//!
//! Everything is a function of its settings and seed, the same natively and in wasm: chance is `chance::Dice`, and any
//! function past arithmetic and `sqrt` is `libm`'s.

pub mod chance;
mod chronicle;
pub mod climate;
mod creeds;
pub mod faith;
pub mod finds;
pub mod goods;
mod ground;
pub mod hex;
pub mod history;
pub mod journey;
pub mod land;
pub mod names;
mod pins;
pub mod property;
pub mod quests;
pub mod region;
mod reigns;
mod roads;
pub mod rulers;
pub mod town;

use hex::Grid;

/// No tile, where a tile's number is asked for.
pub const NONE: u32 = u32::MAX;

/// What a biome is to whoever lives on it or crosses it.
pub struct Biome {
    pub name: &'static str,
    /// How many people a square kilometer feeds, at its best, farmed by hand.
    pub feeds: f64,
    /// How hard a tile is to cross, against open grass at 1.
    pub crossing: f64,
}

pub const OCEAN: u8 = 0;
pub const COAST: u8 = 1;
pub const LAKE: u8 = 2;
pub const ICE: u8 = 3;
pub const TUNDRA: u8 = 4;
pub const TAIGA: u8 = 5;
pub const GRASSLAND: u8 = 6;
pub const FOREST: u8 = 7;
pub const RAINFOREST: u8 = 8;
pub const SAVANNA: u8 = 9;
pub const JUNGLE: u8 = 10;
pub const DESERT: u8 = 11;
pub const STEPPE: u8 = 12;
pub const WETLAND: u8 = 13;
pub const MOUNTAIN: u8 = 14;

const fn biome(name: &'static str, feeds: f64, crossing: f64) -> Biome {
    Biome { name, feeds, crossing }
}

/// By number, as `World::biome` holds them and the map draws them. Water comes first (`World::is_water`).
pub const BIOMES: [Biome; 15] = [
    biome("Ocean", 0.0, 10.0),
    biome("Coastal water", 0.0, 6.0),
    biome("Lake", 0.0, 6.0),
    biome("Ice", 0.0, 8.0),
    biome("Tundra", 0.4, 3.0),
    biome("Taiga", 2.0, 2.2),
    biome("Grassland", 22.0, 1.0),
    biome("Forest", 18.0, 1.6),
    biome("Rainforest", 9.0, 2.4),
    biome("Savanna", 11.0, 1.1),
    biome("Jungle", 6.0, 3.0),
    biome("Desert", 0.3, 2.0),
    biome("Steppe", 4.0, 1.1),
    biome("Wetland", 5.0, 2.8),
    biome("Mountain", 0.8, 4.5),
];

#[derive(Clone, Debug, PartialEq)]
pub struct River {
    pub name: String,
    /// From its spring to the last land tile before the water it runs into, or the tile where it joins another river.
    pub path: Vec<u32>,
    /// Cubic meters a second at the mouth.
    pub flow: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Landmass {
    pub name: String,
    pub tiles: usize,
}

/// A world with nobody in it. Each list has an entry per tile.
#[derive(Clone, Debug, PartialEq)]
pub struct World {
    pub seed: u32,
    pub grid: Grid,
    /// Kilometers east and south from the whole world's first tile to this one's: 0, 0 but in a region of one.
    pub at_km: (f64, f64),
    /// Kilometers from one tile's center to the next.
    pub tile_km: f64,
    /// Meters above the sea, below it negative; a lake's is its surface's.
    pub elevation: Vec<f64>,
    /// The year's mean, °C.
    pub temperature: Vec<f64>,
    /// Millimeters a year.
    pub rainfall: Vec<f64>,
    pub biome: Vec<u8>,
    /// Cubic meters a second through the tile, on land and lakes.
    pub flow: Vec<f64>,
    /// The tile its water runs to; `NONE` in the sea.
    pub down: Vec<u32>,
    /// Its river, 1 the first in `rivers`; 0 is none.
    pub river: Vec<u32>,
    /// Its landmass, 1 the first in `lands`, the largest; 0 is water.
    pub land: Vec<u32>,
    /// How many people it feeds at its best: its biome, its water and its coast.
    pub feeds: Vec<f64>,
    pub rivers: Vec<River>,
    pub lands: Vec<Landmass>,
    pub known: Vec<Known>,
    /// What the ground gives, by its place in `GOODS`; 0 for nothing.
    pub goods: Vec<u8>,
    /// The name of the town this is the map of; blank for a world or a region of one.
    pub town: String,
    /// A piece of a world and not the whole of one.
    pub part: bool,
    pub walls: Vec<Wall>,
    /// Set on one floor of a building or a dungeon, whose ground is of `FLOORS` and not `BIOMES`.
    pub plan: Option<Plan>,
}

/// Which floor of what.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    /// "Castle", "Inn", "Tomb" ...
    pub kind: String,
    pub name: String,
    /// By its place in `floors`, which run from the top down.
    pub floor: usize,
    pub floors: Vec<String>,
}

/// What a tile of a plan is. The first two are not to be stood on, as the sea isn't (`World::is_sea`), and the third is water.
pub const FLOORS: [&str; 14] = [
    "Outside",
    "Wall",
    "Water",
    "Stone floor",
    "Wood floor",
    "Earth floor",
    "Cave floor",
    "Courtyard",
    "Garden",
    "Door",
    "Stairs",
    "Rubble",
    "Pit",
    "Secret door",
];

/// What a tile can give; the first is nothing.
pub const GOODS: [&str; 19] = [
    "", "Salt", "Iron", "Copper", "Silver", "Gold", "Gems", "Marble", "Timber", "Furs", "Horses", "Wool", "Wine",
    "Spices", "Dyes", "Amber", "Fish", "Ivory", "Incense",
];

impl World {
    pub fn is_water(&self, tile: usize) -> bool {
        self.biome[tile] <= LAKE
    }

    pub fn is_sea(&self, tile: usize) -> bool {
        self.biome[tile] <= COAST
    }

    /// A tile's area in square kilometers.
    pub fn tile_area(&self) -> f64 {
        hex::ROW * self.tile_km * self.tile_km
    }
}

/// How a history runs.
#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub seed: u32,
    /// The last year; the first is 0.
    pub years: u32,
    /// How many realms there are at the start, `starts` among them.
    pub realms: usize,
    /// How ready realms are to fight, 0 never to 1 constantly; 0.5 is ordinary.
    pub conflict: f64,
}

/// A realm the author names, at a tile or wherever suits it.
#[derive(Clone, Debug, PartialEq)]
pub struct Start {
    pub name: String,
    pub tile: Option<u32>,
}

/// Something the author wants in the history, at a year of theirs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Wish {
    pub year: u32,
    /// What is to happen; `None` is a line of the chronicle and nothing more.
    pub kind: Option<Happening>,
    /// Who it happens to or who does it, as the author calls them; empty where nobody is named.
    pub realm: String,
    /// The other side, or the settlement it is about.
    pub other: String,
    /// The tile it is about, where the author gave one.
    pub tile: Option<u32>,
    /// How the author tells it; empty leaves the telling to the chronicle.
    pub text: String,
}

/// The author's hand on a history.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Author {
    /// Their name for a realm or settlement, by the name it is made with.
    pub names: names::Renames,
    /// In any order.
    pub wishes: Vec<Wish>,
    /// The realms and settlements they have written of, true in every history.
    pub pins: Vec<Pin>,
    pub faiths: Vec<FaithPin>,
    /// What a realm or a settlement believes, as the author calls all three, for as long as it stands.
    pub believers: Vec<(Pinned, String, String)>,
    pub reigns: Vec<Reign>,
}

/// A religion the author has written down.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FaithPin {
    pub name: String,
    /// The name it was made with, if it came from a history.
    pub made: Option<String>,
    pub year: Option<u32>,
    /// The year it was gone.
    pub faded: Option<u32>,
    /// Where it began: a tile, or a settlement or a realm by name.
    pub tile: Option<u32>,
    pub near: Option<String>,
    pub founder: Option<String>,
    /// The religion it broke from.
    pub parent: Option<String>,
    /// Whom or what it holds sacred.
    pub god: Option<String>,
}

/// A ruler the author has written down.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reign {
    pub name: String,
    pub realm: String,
    /// With neither year, the realm's last.
    pub from: Option<u32>,
    pub to: Option<u32>,
}

/// A religion, and what became of it.
#[derive(Clone, Debug, PartialEq)]
pub struct Faith {
    pub name: String,
    pub founded: u32,
    pub faded: Option<u32>,
    /// Its holy place; `NONE` where that is off a map cut from the world.
    pub tile: u32,
    pub founder: String,
    pub god: String,
    /// The one it broke from, 1 the first; 0 is none.
    pub parent: u32,
    pub color: u8,
    /// What it asks of people and what sets it apart, a sentence each.
    pub creed: Vec<String>,
    /// Believers at each census.
    pub people: Vec<f64>,
}

/// What a pin holds in place.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Pinned {
    Realm,
    #[default]
    Settlement,
}

/// A realm or settlement the author has written down: what they wrote is so, and the rest is the history's to fill in.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pin {
    pub kind: Pinned,
    /// What the author calls it.
    pub name: String,
    /// The name it was made with, if it came from a history.
    pub made: Option<String>,
    pub tile: Option<u32>,
    /// The year it was founded.
    pub year: Option<u32>,
    /// The realm a settlement belongs to, as the author calls it.
    pub realm: Option<String>,
    /// The settlement, or the realm whose first seat, a settlement is beside.
    pub near: Option<String>,
    /// The settlement a realm is first ruled from.
    pub capital: Option<String>,
    pub people: Option<usize>,
    pub harbor: Option<bool>,
}

/// A way between two settlements, easier to travel than the ground it crosses.
#[derive(Clone, Debug, PartialEq)]
pub struct Road {
    pub built: u32,
    /// The year it went to ruin.
    pub lost: Option<u32>,
    /// The tiles it was built over, unbroken land from a settlement or an older road to another: where roads already ran
    /// part of the way, only the stretch that was missing.
    pub path: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Realm {
    pub name: String,
    pub founded: u32,
    pub fallen: Option<u32>,
    /// The settlement it was ruled from last, by its place in `settlements`.
    pub capital: usize,
    /// Each seat it was ruled from, by the year it became that and its tile, the first at its founding.
    pub seats: Vec<(u32, u32)>,
    /// Its people, whose names it gives (`names::PEOPLES`).
    pub people: usize,
    /// The realm it broke from, 1 the first; 0 is none.
    pub parent: u32,
    /// One after another, without a gap from its founding to its fall.
    pub rulers: Vec<Ruler>,
    /// Which of the map's 24 colors, chosen apart from its neighbors' when it was founded.
    pub color: u8,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Settlement {
    pub name: String,
    pub tile: u32,
    pub founded: u32,
    pub abandoned: Option<u32>,
    pub harbor: bool,
    /// People at each census (`History::census_every`), from year 0 on; 0 before it is founded and after it is abandoned.
    pub people: Vec<f64>,
}

/// A tile changing hands: `realm` 0 is nobody's.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Change {
    pub year: u32,
    pub tile: u32,
    pub realm: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Happening {
    Founding,
    Settlement,
    War,
    Peace,
    Siege,
    Conquest,
    /// A realm that joins another without a war; `other` is the one that ends.
    Union,
    Rebellion,
    Collapse,
    Plague,
    Abandonment,
    /// A religion begins.
    Revelation,
    /// A religion breaks in two.
    Schism,
    /// A realm takes up another religion.
    Conversion,
    /// Something no other kind covers: the author's words, or a scene in the life of a religion.
    Note,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    pub year: u32,
    pub kind: Happening,
    /// The realm it happened to or that did it, 1 the first; 0 is none.
    pub realm: u32,
    /// The other side; 0 is none.
    pub other: u32,
    pub tile: u32,
    /// One plain sentence, ending in a period.
    pub text: String,
    /// The author asked for it.
    pub own: bool,
}

/// One realm at one census.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Count {
    pub year: u32,
    pub realm: u32,
    pub tiles: u32,
    pub people: f64,
    pub settlements: u32,
}

/// A thing the author has named or keeps a note about: what it is called, the name it was made with, and its note.
#[derive(Clone, Debug, PartialEq)]
pub struct Known {
    /// `realm`, `settlement`, `river`, `landmass`, `place` or `event`, a note's own `type`.
    pub kind: String,
    pub name: String,
    pub made: String,
    /// The note's path in the vault, blank with none.
    pub path: String,
    /// Whether the author wrote the note, and not the map: what a world reads of it is theirs, and never written.
    pub own: bool,
}

/// One reign.
#[derive(Clone, Debug, PartialEq)]
pub struct Ruler {
    pub name: String,
    pub from: u32,
    /// Its last year; none at the end of the history.
    pub to: Option<u32>,
    /// How it ended, a few words: "Died in bed", "Killed at Troneheim".
    pub end: String,
}

/// The walls of a town, round everything inside them.
#[derive(Clone, Debug, PartialEq)]
pub struct Wall {
    pub built: u32,
    pub tiles: Vec<u32>,
}

/// Something to be found in a tile, and why it is there.
#[derive(Clone, Debug, PartialEq)]
pub struct Find {
    pub kind: Trace,
    pub name: String,
    pub tile: u32,
    /// The year it has been there since; 0 for what was there before anyone.
    pub since: u32,
    pub text: String,
    /// The find it points to, 1 the first; 0 for none.
    pub leads: u32,
}

/// What a find is: six that history leaves and two that were always there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trace {
    Ruin,
    Battlefield,
    Capital,
    Tomb,
    Grave,
    Relic,
    Lair,
    Wonder,
    /// On a plan: what a room is and holds, what is dangerous there, what is worth having, and what is hidden.
    Room,
    Danger,
    Treasure,
    Secret,
}

/// Something somebody wants done, for as long as it is there to do.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Quest {
    pub name: String,
    pub from: u32,
    /// The year it is over, whoever did it; none while it lasts.
    pub to: Option<u32>,
    /// Who asks, by name and what they are.
    pub giver: String,
    /// Where they are to be asked, a settlement's tile where there is one.
    pub tile: u32,
    /// Where it leads.
    pub goal: u32,
    /// What is there, by the name of a find, a settlement or a place of the world; empty for open country.
    pub about: String,
    /// What they say they want, a sentence or two.
    pub text: String,
    /// Who or what is in the way.
    pub against: String,
    /// What happens if nobody goes.
    pub otherwise: String,
    /// What the giver doesn't say.
    pub secret: String,
    pub reward: String,
    /// The author's own.
    pub own: bool,
}

/// A place the author put in the world: a tower, a battlefield, where the party is.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub name: String,
    pub tile: u32,
    /// The years it is there, either end open.
    pub from: Option<u32>,
    pub to: Option<u32>,
    /// What it is inside, one of `property::KINDS`, where someone said.
    pub kind: String,
}

/// What happened, by change: replaying `territory` to any year gives that year's map.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct History {
    pub years: u32,
    pub census_every: u32,
    pub realms: Vec<Realm>,
    pub settlements: Vec<Settlement>,
    /// In year order; within a year, in the order it happened, a tile at most once.
    pub territory: Vec<Change>,
    pub census: Vec<Count>,
    /// In year order.
    pub events: Vec<Event>,
    /// In the order they were built.
    pub roads: Vec<Road>,
    pub finds: Vec<Find>,
    /// In the order they are first asked.
    pub quests: Vec<Quest>,
    /// The author's own, untouched by what happens.
    pub places: Vec<Place>,
    /// In the order they began.
    pub faiths: Vec<Faith>,
    /// What each held tile believes, by change, as `territory` is: `realm` is a faith here, 1 the first, 0 none.
    pub belief: Vec<Change>,
    /// The author's wishes that could not happen, by their place in `Author::wishes`, and why, as a sentence.
    pub refused: Vec<(usize, String)>,
    /// The author's pins that could not be met, by their place in `Author::pins`, and why, as a sentence.
    pub unmet: Vec<(usize, String)>,
    /// The same of `Author::faiths`, `believers` and `reigns`, by the name each is about.
    pub unheard: Vec<(String, String)>,
}
