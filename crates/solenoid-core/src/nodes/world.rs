//! [[B15]] leanCore, [[frame-model#The Cube value]]; the Worldbuilding pack's cards over `crate::world`: a world is one Cube, a row whose cells
//! are its tables, and these write it and read it back (`tree/specs/computation/worldbuilding-pack.md`).

use super::distribution_plan::{check, Layout, NUMBER, TEXT};
use super::frames::{card, str_input};
use super::measure::Measure;
use super::scalar::{read_role, Role};
use super::verbs::nullish;
use super::visual::{figure, read_options};
use super::{err, Answer, Call, Column, Cube, CubeColumn, Cv, Frame};
use crate::error_value::ErrorCode;
use crate::excel_functions::{value_text, V};
use crate::frame::FrameColType;
use crate::jsnum::trim_space;
use crate::world::hex::Grid;
use crate::world::land::{make, number_lands, Making, Paint, Shape};
use crate::world::{
    history, journey, Change, Count, Event, Happening, History, Landmass, Realm, River, Settings, Settlement, Start,
    World, BIOMES, LAKE, NONE,
};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value as Json};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::{Rc, Weak};

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    match kind {
        "HexWorldNode" => Some(hex_world(c)),
        "WorldHistoryNode" => Some(world_history(c)),
        "WorldMapNode" => Some(world_map(c)),
        "JourneyNode" => Some(journey_card(c)),
        _ => None,
    }
}

/// The most tiles a world has: past this its tables are slow to open and its hexes too small to press.
const MOST_TILES: usize = 60_000;
const MOST_YEARS: f64 = 5000.0;

/// A number setting inside its bounds, or why it isn't.
fn setting(c: &Call, key: &str, dflt: f64, lo: f64, hi: f64) -> Result<f64, V> {
    match read_role(c, key, &Role::Setting(V::Num(dflt))) {
        V::Num(n) if n >= lo && n <= hi => Ok(n),
        e @ V::Err(_) => Err(e),
        V::Num(_) => Err(err(ErrorCode::Domain, format!("\"{}\" goes from {lo} to {hi}", c.label(key)))),
        _ => Err(err(ErrorCode::Value, format!("\"{}\" takes a number", c.label(key)))),
    }
}

fn rounded_setting(c: &Call, key: &str, dflt: f64, lo: f64, hi: f64) -> Result<usize, V> {
    setting(c, key, dflt, lo, hi).map(|n| n.round() as usize)
}

/// A seed is any number, or any word.
fn seed(c: &Call) -> Result<u32, V> {
    match read_role(c, "seed", &Role::Setting(V::Num(1.0))) {
        V::Num(n) if n.is_finite() => Ok((n.abs() % 4_294_967_296.0) as u32),
        e @ V::Err(_) => Err(e),
        _ => Err(err(ErrorCode::Value, format!("\"{}\" takes a number", c.label("seed")))),
    }
}

// ─── The tables ─────────────────────────────────────────────────────────────────

fn column(name: &str, ty: FrameColType, values: Vec<V>) -> Column {
    Column { name: name.into(), ty, values, unit: None, format: None, raw: None }
}

fn numbers(name: &str, values: impl Iterator<Item = f64>) -> Column {
    column(name, NUMBER, values.map(V::Num).collect())
}

/// Numbers in a catalog unit, as that unit shows them.
fn measured(name: &str, unit: &str, values: impl Iterator<Item = f64>) -> Column {
    Column { unit: Measure::named(unit).column(name, std::iter::empty()).unit, ..numbers(name, values) }
}

fn texts(name: &str, values: impl Iterator<Item = V>) -> Column {
    column(name, TEXT, values.collect())
}

fn frame(columns: Vec<Column>) -> Rc<Frame> {
    Rc::new(Frame { columns, ..Frame::default() })
}

/// One name shared by every cell that holds it.
fn shared(names: impl Iterator<Item = String>) -> Vec<V> {
    names.map(|n| if n.is_empty() { V::Null } else { V::str(&n) }).collect()
}

/// A tile's number, column and row as a person counts them, from 1.
fn place(g: Grid, tiles: impl Iterator<Item = u32> + Clone) -> [Column; 3] {
    [
        numbers("Tile", tiles.clone().map(|t| f64::from(t) + 1.0)),
        numbers("Column", tiles.clone().map(|t| g.at(t as usize).0 as f64 + 1.0)),
        numbers("Row", tiles.map(|t| g.at(t as usize).1 as f64 + 1.0)),
    ]
}

fn tiles_table(w: &World) -> Rc<Frame> {
    let n = w.grid.len();
    let biomes = shared(BIOMES.iter().map(|b| b.name.to_string()));
    let rivers = shared(w.rivers.iter().map(|r| r.name.clone()));
    let lands = shared(w.lands.iter().map(|l| l.name.clone()));
    let nth = |names: &[V], i: u32| if i == 0 { V::Null } else { names[i as usize - 1].clone() };
    let mut columns = place(w.grid, 0..n as u32).to_vec();
    columns.extend([
        texts("Land", w.biome.iter().map(|b| biomes[usize::from(*b)].clone())),
        measured("Elevation", "m", w.elevation.iter().copied()),
        measured("Temperature", "degC", w.temperature.iter().copied()),
        measured("Rainfall", "mm", w.rainfall.iter().copied()),
        numbers("People Fed", w.feeds.iter().copied()),
        texts("Landmass", w.land.iter().map(|l| nth(&lands, *l))),
        texts("River", w.river.iter().map(|r| nth(&rivers, *r))),
        measured("Flow", "m3/s", w.flow.iter().copied()),
        column(
            "Flows To",
            NUMBER,
            w.down.iter().map(|d| if *d == NONE { V::Null } else { V::Num(f64::from(*d) + 1.0) }).collect(),
        ),
    ]);
    frame(columns)
}

fn rivers_table(w: &World) -> Rc<Frame> {
    let end = |r: &River, last: bool| f64::from(if last { r.path[r.path.len() - 1] } else { r.path[0] }) + 1.0;
    frame(vec![
        texts("River", w.rivers.iter().map(|r| V::str(&r.name))),
        measured("Length", "km", w.rivers.iter().map(|r| (r.path.len() as f64 * w.tile_km).round())),
        measured("Flow", "m3/s", w.rivers.iter().map(|r| r.flow)),
        numbers("Source Tile", w.rivers.iter().map(|r| end(r, false))),
        numbers("Mouth Tile", w.rivers.iter().map(|r| end(r, true))),
    ])
}

fn lands_table(w: &World) -> Rc<Frame> {
    frame(vec![
        texts("Landmass", shared(w.lands.iter().map(|l| l.name.clone())).into_iter()),
        numbers("Tiles", w.lands.iter().map(|l| l.tiles as f64)),
        measured("Area", "km2", w.lands.iter().map(|l| (l.tiles as f64 * w.tile_area()).round())),
    ])
}

const HAPPENINGS: [(Happening, &str); 11] = [
    (Happening::Founding, "Founding"),
    (Happening::Settlement, "Settlement"),
    (Happening::War, "War"),
    (Happening::Peace, "Peace"),
    (Happening::Siege, "Siege"),
    (Happening::Conquest, "Conquest"),
    (Happening::Union, "Union"),
    (Happening::Rebellion, "Rebellion"),
    (Happening::Collapse, "Collapse"),
    (Happening::Plague, "Plague"),
    (Happening::Abandonment, "Abandonment"),
];

fn happening_name(k: Happening) -> &'static str {
    HAPPENINGS.iter().find(|(h, _)| *h == k).map_or("", |(_, n)| n)
}

/// The names a realm's number stands for, 0 being nobody.
fn realm_names(h: &History) -> Vec<V> {
    std::iter::once(V::Null).chain(h.realms.iter().map(|r| V::str(&r.name))).collect()
}

fn blank_or(n: Option<u32>) -> V {
    n.map_or(V::Null, |n| V::Num(f64::from(n)))
}

fn realms_table(h: &History) -> Rc<Frame> {
    let names = realm_names(h);
    let towns = |i: usize| h.settlements.get(i).map_or(V::Null, |s| V::str(&s.name));
    frame(vec![
        texts("Realm", h.realms.iter().map(|r| V::str(&r.name))),
        numbers("Founded", h.realms.iter().map(|r| f64::from(r.founded))),
        column("Fallen", NUMBER, h.realms.iter().map(|r| blank_or(r.fallen)).collect()),
        texts("Capital", h.realms.iter().map(|r| towns(r.capital))),
        texts("Broke From", h.realms.iter().map(|r| names[r.parent as usize].clone())),
        numbers("Map Color", h.realms.iter().map(|r| f64::from(r.color) + 1.0)),
    ])
}

fn settlements_table(w: &World, h: &History) -> Rc<Frame> {
    let mut columns = vec![texts("Settlement", h.settlements.iter().map(|s| V::str(&s.name)))];
    columns.extend(place(w.grid, h.settlements.iter().map(|s| s.tile)));
    columns.extend([
        numbers("Founded", h.settlements.iter().map(|s| f64::from(s.founded))),
        column("Abandoned", NUMBER, h.settlements.iter().map(|s| blank_or(s.abandoned)).collect()),
        numbers("People", h.settlements.iter().map(|s| s.people.last().copied().unwrap_or(0.0))),
        column("Harbor", FrameColType::Logical, h.settlements.iter().map(|s| V::Bool(s.harbor)).collect()),
    ]);
    frame(columns)
}

/// Every settlement at every census it was there for.
fn growth_table(h: &History) -> Rc<Frame> {
    let (mut years, mut names, mut people) = (Vec::new(), Vec::new(), Vec::new());
    for s in &h.settlements {
        let name = V::str(&s.name);
        for (i, n) in s.people.iter().enumerate().filter(|(_, n)| **n > 0.0) {
            years.push(V::Num(f64::from(i as u32 * h.census_every)));
            names.push(name.clone());
            people.push(V::Num(*n));
        }
    }
    frame(vec![column("Year", NUMBER, years), column("Settlement", TEXT, names), column("People", NUMBER, people)])
}

fn territory_table(h: &History) -> Rc<Frame> {
    let names = realm_names(h);
    frame(vec![
        numbers("Year", h.territory.iter().map(|x| f64::from(x.year))),
        numbers("Tile", h.territory.iter().map(|x| f64::from(x.tile) + 1.0)),
        texts("Realm", h.territory.iter().map(|x| names[x.realm as usize].clone())),
    ])
}

fn census_table(h: &History) -> Rc<Frame> {
    let names = realm_names(h);
    frame(vec![
        numbers("Year", h.census.iter().map(|x| f64::from(x.year))),
        texts("Realm", h.census.iter().map(|x| names[x.realm as usize].clone())),
        numbers("Tiles", h.census.iter().map(|x| f64::from(x.tiles))),
        numbers("People", h.census.iter().map(|x| x.people)),
        numbers("Settlements", h.census.iter().map(|x| f64::from(x.settlements))),
    ])
}

fn events_table(h: &History) -> Rc<Frame> {
    let names = realm_names(h);
    frame(vec![
        numbers("Year", h.events.iter().map(|e| f64::from(e.year))),
        texts("Event", h.events.iter().map(|e| V::str(happening_name(e.kind)))),
        texts("Realm", h.events.iter().map(|e| names[e.realm as usize].clone())),
        texts("Other Realm", h.events.iter().map(|e| names[e.other as usize].clone())),
        numbers("Tile", h.events.iter().map(|e| f64::from(e.tile) + 1.0)),
        texts("What Happened", h.events.iter().map(|e| V::str(&e.text))),
    ])
}

// ─── The Cube ───────────────────────────────────────────────────────────────────

fn cell(name: &str, v: impl Into<Cv>, ty: Option<FrameColType>) -> CubeColumn {
    CubeColumn { name: name.into(), cells: vec![v.into()], ty, format: None }
}

fn table_cell(name: &str, f: Rc<Frame>) -> CubeColumn {
    cell(name, Cv::Frame(f), None)
}

/// The columns a world has before anyone lives in it.
fn world_columns(w: &World, tiles: Rc<Frame>) -> Vec<CubeColumn> {
    let n = |name: &str, v: f64| cell(name, V::Num(v), Some(NUMBER));
    vec![
        n("Seed", f64::from(w.seed)),
        n("Width", w.grid.cols as f64),
        n("Height", w.grid.rows as f64),
        n("Tile Size (km)", w.tile_km),
        table_cell("Tiles", tiles),
        table_cell("Rivers", rivers_table(w)),
        table_cell("Landmasses", lands_table(w)),
    ]
}

/// What its history adds to a world.
fn history_columns(w: &World, h: &History) -> Vec<CubeColumn> {
    let n = |name: &str, v: u32| cell(name, V::Num(f64::from(v)), Some(NUMBER));
    vec![
        n("Years", h.years),
        n("Census Every", h.census_every),
        table_cell("Realms", realms_table(h)),
        table_cell("Settlements", settlements_table(w, h)),
        table_cell("Settlement Growth", growth_table(h)),
        table_cell("Territory", territory_table(h)),
        table_cell("Census", census_table(h)),
        table_cell("Events", events_table(h)),
    ]
}

/// What a card makes of the Cube on its World input: the world, its history if it has one, and its Tiles as they came.
struct Read {
    world: World,
    history: Option<History>,
    tiles: Rc<Frame>,
}

thread_local! {
    /// The last few Cubes read. A Cube never changes once it is on a cable, so the same one is the same world: a year moved
    /// on a map reads nothing twice.
    static LAST: RefCell<Vec<(Weak<Cube>, Rc<Read>)>> = const { RefCell::new(Vec::new()) };
}
const KEPT: usize = 4;

fn keep(cube: &Rc<Cube>, read: Read) -> Rc<Read> {
    let read = Rc::new(read);
    LAST.with_borrow_mut(|last| {
        last.retain(|(c, _)| c.strong_count() > 0);
        if last.len() >= KEPT {
            last.remove(0);
        }
        last.push((Rc::downgrade(cube), read.clone()));
    });
    read
}

/// The world on an input; `None` with nothing on it.
fn world_in(c: &Call) -> Result<Option<Rc<Read>>, V> {
    let cube = match card(c, "world") {
        Cv::Cube(k) => k,
        Cv::V(e @ V::Err(_)) => return Err(e),
        v if v.is_nullish() => return Ok(None),
        _ => return Err(not_a_world(c, "")),
    };
    if let Some(r) =
        LAST.with_borrow(|l| l.iter().find(|(k, _)| k.as_ptr() == Rc::as_ptr(&cube)).map(|(_, r)| r.clone()))
    {
        return Ok(Some(r));
    }
    let read = read_world(&cube).map_err(|why| not_a_world(c, &why))?;
    Ok(Some(keep(&cube, read)))
}

fn not_a_world(c: &Call, why: &str) -> V {
    let takes = format!("\"{}\" takes the \"World\" from \"Hex World\" or \"World History\"", c.label("world"));
    err(ErrorCode::Value, if why.is_empty() { takes } else { format!("{takes}. {why}") })
}

/// One of a world's tables, its columns read by name.
struct Table<'a> {
    name: &'static str,
    f: &'a Rc<Frame>,
}

impl<'a> Table<'a> {
    fn of(k: &'a Cube, name: &'static str) -> Option<Table<'a>> {
        match k.columns.iter().find(|c| c.name == name)?.cells.first()? {
            Cv::Frame(f) => Some(Table { name, f }),
            _ => None,
        }
    }

    fn must(k: &'a Cube, name: &'static str) -> Result<Table<'a>, String> {
        Table::of(k, name).ok_or_else(|| format!("This one has no {name} table"))
    }

    fn rows(&self) -> usize {
        self.f.columns.first().map_or(0, |c| c.values.len())
    }

    fn cells(&self, column: &str) -> Result<&'a [V], String> {
        let c = self.f.columns.iter().find(|c| c.name == column);
        let c = c.ok_or_else(|| format!("Its {} table has no {column} column", self.name))?;
        if c.values.len() == self.rows() {
            Ok(&c.values)
        } else {
            Err(format!("Its {} table has columns of different lengths", self.name))
        }
    }

    fn numbers(&self, column: &str) -> Result<Vec<f64>, String> {
        self.optional(column)?
            .into_iter()
            .enumerate()
            .map(|(i, n)| n.ok_or_else(|| format!("Row {} of its {} table has no {column}", i + 1, self.name)))
            .collect()
    }

    fn optional(&self, column: &str) -> Result<Vec<Option<f64>>, String> {
        self.cells(column)?
            .iter()
            .enumerate()
            .map(|(i, v)| match v {
                V::Num(n) if n.is_finite() => Ok(Some(*n)),
                v if nullish(v) => Ok(None),
                _ => Err(format!("Row {} of its {} table has a {column} that isn't a number", i + 1, self.name)),
            })
            .collect()
    }

    fn words(&self, column: &str) -> Result<Vec<String>, String> {
        Ok(self.cells(column)?.iter().map(|v| if nullish(v) { String::new() } else { value_text(v) }).collect())
    }

    /// Whole numbers from 1 to `most`, counted from 0.
    fn places(&self, column: &str, most: usize) -> Result<Vec<u32>, String> {
        self.numbers(column)?
            .into_iter()
            .map(|n| {
                if n >= 1.0 && n <= most as f64 && n.fract() == 0.0 {
                    Ok(n as u32 - 1)
                } else {
                    Err(format!("Its {} table has {n} for a {column}, and there are {most}", self.name))
                }
            })
            .collect()
    }

    /// Each cell's place in `names`, counted from 1, a blank 0.
    fn which(&self, column: &str, names: &HashMap<String, u32>) -> Result<Vec<u32>, String> {
        let mut last: Option<(*const u8, u32)> = None;
        self.cells(column)?
            .iter()
            .map(|v| match v {
                v if nullish(v) => Ok(0),
                V::Str(s) => {
                    // A run of one shared name is looked up once.
                    if let Some((_, n)) = last.filter(|(p, _)| std::ptr::eq(*p, s.as_ptr())) {
                        return Ok(n);
                    }
                    let n = *names
                        .get(&**s)
                        .ok_or_else(|| format!("Its {} table names \"{s}\", which is nowhere else", self.name))?;
                    last = Some((s.as_ptr(), n));
                    Ok(n)
                }
                _ => Err(format!("Its {} table has a {column} that isn't a name", self.name)),
            })
            .collect()
    }
}

fn by_name<'a>(names: impl Iterator<Item = &'a String>) -> HashMap<String, u32> {
    names.enumerate().filter(|(_, n)| !n.is_empty()).map(|(i, n)| (n.clone(), i as u32 + 1)).collect()
}

fn years(ns: Vec<f64>) -> impl Iterator<Item = u32> {
    ns.into_iter().map(|n| n.clamp(0.0, MOST_YEARS) as u32)
}

fn read_world(k: &Cube) -> Result<Read, String> {
    let one = |name: &str| match k.columns.iter().find(|c| c.name == name).and_then(|c| c.cells.first()) {
        Some(Cv::V(V::Num(n))) if n.is_finite() && *n >= 0.0 => Ok(*n),
        _ => Err(format!("This one has no {name}")),
    };
    let grid = Grid { cols: one("Width")? as usize, rows: one("Height")? as usize };
    let n = grid.len();
    let t = Table::must(k, "Tiles")?;
    if n == 0 || t.rows() != n {
        return Err(format!("It is {} by {} tiles, and its Tiles table has {} rows", grid.cols, grid.rows, t.rows()));
    }
    // The tiles have to be the whole map in order: a sorted or filtered table is not a world.
    if t.places("Tile", n)?.iter().enumerate().any(|(i, x)| *x as usize != i) {
        return Err("Its Tiles table is out of order".into());
    }
    let r = Table::must(k, "Rivers")?;
    let river_names = r.words("River")?;
    let biomes = by_name(BIOMES.map(|b| b.name.to_string()).iter());
    let mut world = World {
        seed: one("Seed")? as u32,
        grid,
        tile_km: one("Tile Size (km)")?,
        elevation: t.numbers("Elevation")?,
        temperature: t.numbers("Temperature")?,
        rainfall: t.numbers("Rainfall")?,
        biome: t.which("Land", &biomes)?.into_iter().map(|b| b.saturating_sub(1) as u8).collect(),
        flow: t.numbers("Flow")?,
        down: t
            .optional("Flows To")?
            .into_iter()
            .map(|d| d.filter(|d| *d >= 1.0 && *d <= n as f64).map_or(NONE, |d| d as u32 - 1))
            .collect(),
        river: t.which("River", &by_name(river_names.iter()))?,
        land: vec![0; n],
        feeds: t.numbers("People Fed")?,
        rivers: Vec::new(),
        lands: Vec::new(),
    };
    let (sources, flows) = (r.places("Source Tile", n)?, r.numbers("Flow")?);
    for (i, name) in river_names.into_iter().enumerate() {
        let mut path = vec![sources[i]];
        while path.len() <= n {
            let d = world.down[path[path.len() - 1] as usize];
            if d == NONE || world.river[d as usize] != i as u32 + 1 {
                break;
            }
            path.push(d);
        }
        world.rivers.push(River { name, path, flow: flows[i] });
    }
    number_lands(&mut world);
    let names = Table::must(k, "Landmasses")?.words("Landmass")?;
    for (l, name) in world.lands.iter_mut().zip(names) {
        l.name = name;
    }
    let history = if Table::of(k, "Territory").is_some() { Some(read_history(k, n)?) } else { None };
    Ok(Read { world, history, tiles: t.f.clone() })
}

fn read_history(k: &Cube, tiles: usize) -> Result<History, String> {
    let r = Table::must(k, "Realms")?;
    let s = Table::must(k, "Settlements")?;
    let (realm_names, town_names) = (r.words("Realm")?, s.words("Settlement")?);
    let (realms_at, towns_at) = (by_name(realm_names.iter()), by_name(town_names.iter()));
    let one = |name: &str| match k.columns.iter().find(|c| c.name == name).and_then(|c| c.cells.first()) {
        Some(Cv::V(V::Num(n))) if *n >= 0.0 && *n <= MOST_YEARS => Ok(*n as u32),
        _ => Err(format!("This one has no {name}")),
    };
    let (last, every) = (one("Years")?, one("Census Every")?.max(1));
    let until = |v: Vec<Option<f64>>| v.into_iter().map(|n| n.map(|n| n.clamp(0.0, MOST_YEARS) as u32));

    let mut people = vec![vec![0.0; (last / every) as usize + 1]; town_names.len()];
    let g = Table::must(k, "Settlement Growth")?;
    for ((y, town), n) in years(g.numbers("Year")?).zip(g.which("Settlement", &towns_at)?).zip(g.numbers("People")?) {
        if let Some(at) = town.checked_sub(1).and_then(|t| people[t as usize].get_mut((y / every) as usize)) {
            *at = n;
        }
    }
    let harbors = s.cells("Harbor")?;
    let settlements = town_names
        .iter()
        .zip(s.places("Tile", tiles)?)
        .zip(years(s.numbers("Founded")?).zip(until(s.optional("Abandoned")?)))
        .zip(people)
        .enumerate()
        .map(|(i, (((name, tile), (founded, abandoned)), people))| Settlement {
            name: name.clone(),
            tile,
            founded,
            abandoned,
            harbor: matches!(harbors[i], V::Bool(true)),
            people,
        })
        .collect();
    let capitals = r.which("Capital", &towns_at)?;
    let parents = r.which("Broke From", &realms_at)?;
    let colors = r.numbers("Map Color")?;
    let realms = realm_names
        .iter()
        .zip(years(r.numbers("Founded")?).zip(until(r.optional("Fallen")?)))
        .enumerate()
        .map(|(i, (name, (founded, fallen)))| Realm {
            name: name.clone(),
            founded,
            fallen,
            capital: capitals[i].saturating_sub(1) as usize,
            people: 0,
            parent: parents[i],
            color: (colors[i].clamp(1.0, 24.0) - 1.0) as u8,
        })
        .collect();
    let t = Table::must(k, "Territory")?;
    let territory: Vec<Change> = years(t.numbers("Year")?)
        .zip(t.places("Tile", tiles)?)
        .zip(t.which("Realm", &realms_at)?)
        .map(|((year, tile), realm)| Change { year, tile, realm })
        .collect();
    if territory.windows(2).any(|w| w[0].year > w[1].year) {
        return Err("Its Territory table is out of order".into());
    }
    let c = Table::must(k, "Census")?;
    let census = years(c.numbers("Year")?)
        .zip(c.which("Realm", &realms_at)?)
        .zip(c.numbers("Tiles")?.into_iter().zip(c.numbers("People")?).zip(c.numbers("Settlements")?))
        .map(|((year, realm), ((tiles, people), towns))| Count {
            year,
            realm,
            tiles: tiles as u32,
            people,
            settlements: towns as u32,
        })
        .collect();
    let e = Table::must(k, "Events")?;
    let kinds = e.words("Event")?;
    let events = years(e.numbers("Year")?)
        .zip(e.which("Realm", &realms_at)?.into_iter().zip(e.which("Other Realm", &realms_at)?))
        .zip(e.places("Tile", tiles)?.into_iter().zip(e.words("What Happened")?))
        .zip(kinds)
        .map(|(((year, (realm, other)), (tile, text)), kind)| Event {
            year,
            kind: HAPPENINGS.iter().find(|(_, n)| *n == kind).map_or(Happening::Founding, |(h, _)| *h),
            realm,
            other,
            tile,
            text,
        })
        .collect();
    Ok(History { years: last, census_every: every, realms, settlements, territory, census, events })
}

// ─── Hex World ──────────────────────────────────────────────────────────────────

/// The tiles painted by hand, `120x80|512-530e300,531b7` (`worldPaint.ts`): a tile or a run of them, then the meters added
/// and the biome. Paint made at another size stays at its column and row; what falls off the map is counted.
fn paint_of(text: &str, g: Grid) -> (Vec<Paint>, usize) {
    let mut out = Vec::new();
    let mut off = 0;
    let Some((size, entries)) = text.split_once('|') else { return (out, off) };
    let Some(cols) = size.split_once('x').and_then(|(c, _)| c.parse::<usize>().ok()).filter(|c| *c > 0) else {
        return (out, off);
    };
    for entry in entries.split(',').filter(|e| !e.is_empty()) {
        let split = entry.find(['e', 'b']).unwrap_or(entry.len());
        let (run, what) = entry.split_at(split);
        let (from, to) = run.split_once('-').unwrap_or((run, run));
        let (Ok(from), Ok(to)) = (from.parse::<usize>(), to.parse::<usize>()) else { continue };
        let (raise, biome) = what.split_once('b').map_or((what, None), |(e, b)| (e, b.parse::<u8>().ok()));
        let raise = raise.strip_prefix('e').and_then(|m| m.parse::<f64>().ok()).unwrap_or(0.0);
        for t in from..=to.min(from + MOST_TILES) {
            match g.tile((t % cols) as i32, (t / cols) as i32) {
                Some(tile) => out.push(Paint { tile, raise, biome }),
                None => off += 1,
            }
        }
    }
    (out, off)
}

fn hex_world(c: &mut Call) -> Answer {
    let made = (|| {
        let grid = Grid {
            cols: rounded_setting(c, "cols", 120.0, 8.0, 400.0)?,
            rows: rounded_setting(c, "rows", 80.0, 8.0, 400.0)?,
        };
        if grid.len() > MOST_TILES {
            return Err(err(
                ErrorCode::Domain,
                format!("{} by {} is {} tiles, and a world holds {MOST_TILES}", grid.cols, grid.rows, grid.len()),
            ));
        }
        let making = Making {
            seed: seed(c)?,
            grid,
            tile_km: setting(c, "tileKm", 30.0, 0.1, 1000.0)?,
            shape: Shape::named(c.field_str("shape", "continents")),
            land: setting(c, "land", 35.0, 2.0, 98.0)? / 100.0,
            north: setting(c, "north", 65.0, -90.0, 90.0)?,
            south: setting(c, "south", 5.0, -90.0, 90.0)?,
            warmth: setting(c, "warmth", 0.0, -40.0, 40.0)?,
            wetness: setting(c, "wetness", 100.0, 0.0, 400.0)? / 100.0,
        };
        let (paint, off) = paint_of(c.field_str("paint", ""), grid);
        Ok((make(&making, &paint), paint.len(), off))
    })();
    let (world, painted, off) = match made {
        Ok(m) => m,
        Err(e) => {
            c.show("cachedResult", e.clone());
            c.show("cachedChart", V::Null);
            return Ok(vec![("world".into(), Cv::V(e.clone())), ("tiles".into(), Cv::V(e))]);
        }
    };
    let tiles = tiles_table(&world);
    let cube = Rc::new(Cube { columns: world_columns(&world, tiles.clone()) });
    let chart = json!({ "__chart": true, "op": "hexmap", "values": null, "payload": payload(&world, None, &View::plain(c)), "options": {}, "title": c.field_str("label", "") });
    keep(&cube, Read { world, history: None, tiles: tiles.clone() });
    let count = |n: usize| if n > 0 { V::Num(n as f64) } else { V::Null };
    c.show("cachedPainted", count(painted));
    c.show("cachedOff", count(off));
    c.show("cachedChart", Cv::Json(Rc::new(chart)));
    c.show("cachedResult", Cv::Cube(cube.clone()));
    Ok(vec![("world".into(), Cv::Cube(cube)), ("tiles".into(), Cv::Frame(tiles))])
}

// ─── World History ──────────────────────────────────────────────────────────────

const STARTS: Layout = Layout {
    takes: "a realm's name, then the column and row it starts at, in that order",
    types: &[TEXT, NUMBER, NUMBER],
    must: 1,
};

fn starts(c: &Call, g: Grid) -> Result<Vec<Start>, V> {
    let f = match card(c, "starts") {
        Cv::Frame(f) => f,
        Cv::V(e @ V::Err(_)) => return Err(e),
        _ => return Ok(Vec::new()),
    };
    check(c, &f, "starts", &STARTS)?;
    let at = |col: usize, row: usize| match f.columns.get(col).and_then(|c| c.values.get(row)) {
        Some(V::Num(n)) => Some(*n as i32 - 1),
        _ => None,
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (i, v) in f.columns[0].values.iter().enumerate().filter(|(_, v)| !nullish(v)) {
        let name = trim_space(&value_text(v)).to_string();
        if name.is_empty() {
            continue;
        }
        if !seen.insert(name.clone()) {
            return Err(err(ErrorCode::Value, format!("Two rows of \"{}\" are named \"{name}\"", c.label("starts"))));
        }
        let tile = match (at(1, i), at(2, i)) {
            (Some(col), Some(row)) => match g.tile(col, row) {
                Some(t) => Some(t as u32),
                None => {
                    return Err(err(
                        ErrorCode::Domain,
                        format!(
                            "{name} starts at column {}, row {}, off a map of {} by {}",
                            col + 1,
                            row + 1,
                            g.cols,
                            g.rows
                        ),
                    ))
                }
            },
            _ => None,
        };
        out.push(Start { name, tile });
    }
    Ok(out)
}

const HISTORY_OUTS: [&str; 5] = ["world", "realms", "settlements", "events", "census"];

fn world_history(c: &mut Call) -> Answer {
    let lived = (|| {
        let Some(read) = world_in(c)? else { return Ok(None) };
        let starts = starts(c, read.world.grid)?;
        let settings = Settings {
            seed: seed(c)?,
            years: rounded_setting(c, "years", 1000.0, 0.0, MOST_YEARS)? as u32,
            realms: rounded_setting(c, "realms", 12.0, 1.0, 60.0)?,
            conflict: setting(c, "conflict", 50.0, 0.0, 100.0)? / 100.0,
        };
        let history = history::simulate(&read.world, &settings, &starts);
        Ok(Some((read, history)))
    })();
    let fields = ["cachedResult", "cachedRealms", "cachedSettlements", "cachedEvents", "cachedCensus"];
    let (read, h) = match lived {
        Ok(Some(l)) => l,
        other => {
            let v = other.err().unwrap_or(V::Null);
            for f in fields {
                c.show(f, v.clone());
            }
            c.show("cachedCounts", V::Null);
            return Ok(HISTORY_OUTS.iter().map(|k| (k.to_string(), Cv::V(v.clone()))).collect());
        }
    };
    let mut columns = world_columns(&read.world, read.tiles.clone());
    columns.extend(history_columns(&read.world, &h));
    let tables = ["Realms", "Settlements", "Events", "Census"]
        .map(|name| columns.iter().find(|c| c.name == name).map_or(Cv::NULL, |c| c.cells[0].clone()));
    let count = |k: Happening| h.events.iter().filter(|e| e.kind == k).count() as f64;
    let living = h.realms.iter().filter(|r| r.fallen.is_none()).count() as f64;
    let standing = h.settlements.iter().filter(|s| s.abandoned.is_none()).count() as f64;
    // Realms at the end and in all, settlements at the end, wars, for the card's lines.
    c.show(
        "cachedCounts",
        super::list([living, h.realms.len() as f64, standing, count(Happening::War)].map(V::Num).to_vec()),
    );
    let cube = Rc::new(Cube { columns });
    keep(&cube, Read { world: read.world.clone(), history: Some(h), tiles: read.tiles.clone() });
    let answers: Vec<Cv> = std::iter::once(Cv::Cube(cube)).chain(tables).collect();
    for (f, v) in fields.iter().zip(&answers) {
        c.show(f, v.clone());
    }
    Ok(HISTORY_OUTS.iter().map(|k| k.to_string()).zip(answers).collect())
}

// ─── World Map ──────────────────────────────────────────────────────────────────

const LAYERS: [&str; 6] = ["terrain", "realms", "elevation", "temperature", "rainfall", "farmland"];

/// What the card adds to the world it draws.
struct View {
    year: u32,
    wired: bool,
    layer: &'static str,
    route: Vec<u32>,
}

impl View {
    fn plain(_: &Call) -> View {
        View { year: 0, wired: false, layer: "terrain", route: Vec::new() }
    }
}

fn packed<const N: usize>(items: impl Iterator<Item = [u8; N]>) -> Json {
    let bytes: Vec<u8> = items.flatten().collect();
    Json::String(STANDARD.encode(bytes))
}

/// `HexMapPayload` (`chartValue.ts`).
fn payload(w: &World, h: Option<&History>, view: &View) -> Json {
    let none = History::default();
    let h = h.unwrap_or(&none);
    let u32s = |xs: &[f64]| packed(xs.iter().map(|x| (x.max(0.0) as u32).to_le_bytes()));
    let mut middles = vec![(0.0, 0.0); w.lands.len()];
    for (t, l) in w.land.iter().enumerate().filter(|(_, l)| **l > 0) {
        let ((x, y), m) = (w.grid.center(t), &mut middles[*l as usize - 1]);
        *m = (m.0 + x, m.1 + y);
    }
    // A landmass is labeled at its tile nearest its middle.
    let mut nearest = vec![(f64::INFINITY, 0u32); w.lands.len()];
    for (t, l) in w.land.iter().enumerate().filter(|(_, l)| **l > 0) {
        let i = *l as usize - 1;
        let n = w.lands[i].tiles.max(1) as f64;
        let ((x, y), (mx, my)) = (w.grid.center(t), (middles[i].0 / n, middles[i].1 / n));
        let far = (x - mx) * (x - mx) + (y - my) * (y - my);
        if far < nearest[i].0 {
            nearest[i] = (far, t as u32);
        }
    }
    let named = |(l, at): (&Landmass, &(f64, u32))| {
        (!l.name.is_empty()).then(|| json!({ "name": l.name, "tile": at.1, "tiles": l.tiles }))
    };
    let mut out = json!({
        "kind": "hexmap", "cols": w.grid.cols, "rows": w.grid.rows, "tileKm": w.tile_km,
        "years": h.years, "year": view.year, "yearWired": view.wired, "layer": view.layer,
        "elevation": packed(w.elevation.iter().map(|x| (x.clamp(-32000.0, 32000.0) as i16).to_le_bytes())),
        "temperature": packed(w.temperature.iter().map(|x| (x.round().clamp(-128.0, 127.0) as i8).to_le_bytes())),
        "rainfall": packed(w.rainfall.iter().map(|x| (x.clamp(0.0, 65535.0) as u16).to_le_bytes())),
        "biome": packed(w.biome.iter().map(|b| [*b])),
        "biomes": BIOMES.iter().map(|b| b.name).collect::<Vec<_>>(),
        "feeds": u32s(&w.feeds),
        "flow": packed(w.flow.iter().zip(&w.river).map(|(f, r)| (if *r > 0 { f.max(1.0) as u32 } else { 0 }).to_le_bytes())),
        "down": packed(w.down.iter().map(|d| d.to_le_bytes())),
        "rivers": w.rivers.iter().map(|r| json!({ "name": r.name, "path": r.path })).collect::<Vec<_>>(),
        "lands": w.lands.iter().zip(&nearest).filter_map(named).collect::<Vec<_>>(),
        "realms": h.realms.iter().map(|r| json!({
            "name": r.name, "founded": r.founded, "fallen": r.fallen, "color": r.color,
            "capital": h.settlements.get(r.capital).map_or(0, |s| s.tile),
        })).collect::<Vec<_>>(),
        "settlements": h.settlements.iter().map(|s| json!({
            "name": s.name, "tile": s.tile, "founded": s.founded, "abandoned": s.abandoned, "harbor": s.harbor,
            "people": s.people.iter().map(|n| *n as u32).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "censusEvery": h.census_every.max(1),
        "changeYear": packed(h.territory.iter().map(|x| (x.year as u16).to_le_bytes())),
        "changeTile": packed(h.territory.iter().map(|x| x.tile.to_le_bytes())),
        "changeRealm": packed(h.territory.iter().map(|x| (x.realm as u16).to_le_bytes())),
        "events": h.events.iter().map(|e| json!({
            "year": e.year, "kind": happening_name(e.kind), "realm": e.realm, "other": e.other, "tile": e.tile, "text": e.text,
        })).collect::<Vec<_>>(),
    });
    if !view.route.is_empty() {
        out["route"] = json!(view.route);
    }
    out
}

/// Who holds each tile once `year` is over.
fn owners(w: &World, h: &History, year: u32) -> Vec<u32> {
    let mut own = vec![0; w.grid.len()];
    for x in h.territory.iter().take_while(|x| x.year <= year) {
        own[x.tile as usize] = x.realm;
    }
    own
}

const ROUTE: Layout = Layout {
    takes: "a table that starts with the number of each tile on the way, such as the \"Route\" from \"Journey\"",
    types: &[NUMBER],
    must: 1,
};

fn route_in(c: &Call, g: Grid) -> Result<Vec<u32>, V> {
    let f = match card(c, "route") {
        Cv::Frame(f) => f,
        Cv::V(e @ V::Err(_)) => return Err(e),
        _ => return Ok(Vec::new()),
    };
    check(c, &f, "route", &ROUTE)?;
    let bad = |n: f64| {
        err(ErrorCode::Domain, format!("\"{}\" has tile {n}, and this world has {}", c.label("route"), g.len()))
    };
    let tile = |v: &V| match v {
        V::Num(n) if *n >= 1.0 && *n <= g.len() as f64 => Some(Ok(*n as u32 - 1)),
        V::Num(n) => Some(Err(bad(*n))),
        _ => None,
    };
    f.columns[0].values.iter().filter_map(tile).collect()
}

const MAP_TABLES: [&str; 3] = ["tiles", "realms", "settlements"];

fn world_map(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    let drawn = (|| {
        let Some(read) = world_in(c)? else { return Ok(None) };
        let last = read.history.as_ref().map_or(0, |h| h.years);
        let year = match read_role(c, "year", &Role::Setting(V::Undef)) {
            V::Undef | V::Null => last,
            V::Num(n) if n.is_finite() => n.round().clamp(0.0, f64::from(last)) as u32,
            e @ V::Err(_) => return Err(e),
            _ => return Err(err(ErrorCode::Value, format!("\"{}\" takes a number", c.label("year")))),
        };
        let layer = c.field_str("layer", if last > 0 { "realms" } else { "terrain" });
        let layer = LAYERS.iter().find(|l| **l == layer).copied().unwrap_or("terrain");
        let wired = c.wired_card("year").is_some_and(|v| !v.is_empty());
        let view = View { year, wired, layer, route: route_in(c, read.world.grid)? };
        Ok(Some((read, view)))
    })();
    let (read, view) = match drawn {
        Ok(Some(d)) => d,
        other => {
            let v = other.err().unwrap_or(V::Null);
            c.show("cachedChart", v.clone());
            c.show("cachedYear", V::Null);
            let keys = ["chart", "year"].iter().chain(&MAP_TABLES);
            return Ok(keys.map(|k| (k.to_string(), Cv::V(v.clone()))).collect());
        }
    };
    let (w, none) = (&read.world, History::default());
    let h = read.history.as_ref().unwrap_or(&none);
    let mut answer = figure(c, "hexmap", Json::Null, payload(w, read.history.as_ref(), &view), opts, "World Map")?;
    let own = owners(w, h, view.year);
    let names = realm_names(h);
    c.show("cachedYear", V::Num(f64::from(view.year)));
    answer.push(("year".into(), Cv::V(V::Num(f64::from(view.year)))));

    let mut tiles = (*read.tiles).clone();
    tiles.columns.push(texts("Realm", own.iter().map(|r| names[*r as usize].clone())));
    answer.push(("tiles".into(), Cv::Frame(Rc::new(tiles))));

    // People are counted at each census, so a year takes the last one before it.
    let census = view.year / h.census_every.max(1);
    let there = |from: u32, to: Option<u32>| from <= view.year && to.is_none_or(|t| t > view.year);
    let mut alive: Vec<usize> =
        (0..h.realms.len()).filter(|i| there(h.realms[*i].founded, h.realms[*i].fallen)).collect();
    let mut held = vec![0.0_f64; h.realms.len() + 1];
    own.iter().for_each(|r| held[*r as usize] += 1.0);
    // The largest first; the settlements by their people.
    alive.sort_by(|a, b| held[*b + 1].total_cmp(&held[*a + 1]));
    let counted: HashMap<u32, f64> =
        h.census.iter().filter(|x| x.year / h.census_every.max(1) == census).map(|x| (x.realm, x.people)).collect();
    let mut towns: Vec<&Settlement> = h.settlements.iter().filter(|s| there(s.founded, s.abandoned)).collect();
    let size = |s: &Settlement| s.people.get(census as usize).copied().unwrap_or(0.0);
    towns.sort_by(|a, b| size(b).total_cmp(&size(a)));
    let mut seats = vec![0.0; h.realms.len() + 1];
    towns.iter().for_each(|s| seats[own[s.tile as usize] as usize] += 1.0);
    let realms = frame(vec![
        texts("Realm", alive.iter().map(|i| V::str(&h.realms[*i].name))),
        numbers("Tiles", alive.iter().map(|i| held[*i + 1])),
        measured("Area", "km2", alive.iter().map(|i| (held[*i + 1] * w.tile_area()).round())),
        column(
            "People",
            NUMBER,
            alive.iter().map(|i| counted.get(&(*i as u32 + 1)).map_or(V::Null, |n| V::Num(*n))).collect(),
        ),
        numbers("Settlements", alive.iter().map(|i| seats[*i + 1])),
        numbers("Founded", alive.iter().map(|i| f64::from(h.realms[*i].founded))),
    ]);
    answer.push(("realms".into(), Cv::Frame(realms)));
    let mut columns = vec![texts("Settlement", towns.iter().map(|s| V::str(&s.name)))];
    columns.push(texts("Realm", towns.iter().map(|s| names[own[s.tile as usize] as usize].clone())));
    columns.push(numbers("People", towns.iter().map(|s| size(s))));
    columns.extend(place(w.grid, towns.iter().map(|s| s.tile)));
    columns.push(column("Harbor", FrameColType::Logical, towns.iter().map(|s| V::Bool(s.harbor)).collect()));
    columns.push(numbers("Founded", towns.iter().map(|s| f64::from(s.founded))));
    answer.push(("settlements".into(), Cv::Frame(frame(columns))));
    Ok(answer)
}

// ─── Journey ────────────────────────────────────────────────────────────────────

/// A place by a settlement's name in any case, or as `column, row`.
fn find_place(c: &Call, key: &str, read: &Read) -> Result<Option<usize>, V> {
    let text = match str_input(c, key, "") {
        V::Str(s) => trim_space(&s).to_string(),
        e @ V::Err(_) => return Err(e),
        _ => return Ok(None),
    };
    if text.is_empty() {
        return Ok(None);
    }
    let towns = read.history.as_ref().map_or(&[][..], |h| &h.settlements);
    let folded = text.to_lowercase();
    // A name used again after a place was abandoned means the one still standing.
    let found = towns.iter().filter(|s| s.name.to_lowercase() == folded).max_by_key(|s| s.abandoned.is_none());
    if let Some(s) = found {
        return Ok(Some(s.tile as usize));
    }
    let g = read.world.grid;
    let at =
        text.split_once(',').and_then(|(a, b)| Some((a.trim().parse::<i32>().ok()?, b.trim().parse::<i32>().ok()?)));
    if let Some((col, row)) = at {
        let off =
            || err(ErrorCode::Domain, format!("Column {col}, row {row} is off a map of {} by {}", g.cols, g.rows));
        return g.tile(col.saturating_sub(1), row.saturating_sub(1)).map(Some).ok_or_else(off);
    }
    Err(err(
        ErrorCode::Ref,
        format!(
            "\"{}\" takes a settlement, or a column and row such as 45, 12. There is no settlement called \"{text}\"",
            c.label(key)
        ),
    ))
}

fn journey_card(c: &mut Call) -> Answer {
    let gone = (|| {
        let Some(read) = world_in(c)? else { return Ok(None) };
        let (Some(from), Some(to)) = (find_place(c, "from", &read)?, find_place(c, "to", &read)?) else {
            return Ok(None);
        };
        let pace = setting(c, "pace", 30.0, 0.1, 100_000.0)?;
        let ships = c.field_str("sea", "ships") == "ships";
        match journey::journey(&read.world, from, to, pace, ships) {
            Some(j) => Ok(Some((read, j))),
            None => Err(err(ErrorCode::Solve, "There is no way there over land. Ships may reach it")),
        }
    })();
    let (read, j) = match gone {
        Ok(Some(g)) => g,
        other => {
            let v = other.err().unwrap_or(V::Null);
            for f in ["cachedResult", "cachedDistance", "cachedDays"] {
                c.show(f, v.clone());
            }
            return Ok(["route", "distance", "days"].iter().map(|k| (k.to_string(), Cv::V(v.clone()))).collect());
        }
    };
    let w = &read.world;
    let biomes = shared(BIOMES.iter().map(|b| b.name.to_string()));
    let mut names: HashMap<u32, V> = HashMap::new();
    for s in read.history.iter().flat_map(|h| &h.settlements).filter(|s| s.abandoned.is_none()) {
        names.insert(s.tile, V::str(&s.name));
    }
    let km = |i: usize| i as f64 * w.tile_km;
    let tidy = |d: f64| (d * 100.0).round() / 100.0;
    let mut columns = place(w.grid, j.path.iter().copied()).to_vec();
    columns.extend([
        texts("Land", j.path.iter().map(|t| biomes[usize::from(w.biome[*t as usize])].clone())),
        texts("Settlement", j.path.iter().map(|t| names.get(t).cloned().unwrap_or(V::Null))),
        texts("By", j.path.iter().map(|t| V::str(if w.biome[*t as usize] <= LAKE { "Ship" } else { "Land" }))),
        measured("Distance", "km", (0..j.path.len()).map(km)),
        numbers("Day", j.days.iter().map(|d| tidy(*d))),
    ]);
    let route = Cv::Frame(frame(columns));
    let distance = V::Num(km(j.path.len() - 1));
    let days = V::Num(tidy(j.days.last().copied().unwrap_or(0.0)));
    c.show("cachedResult", route.clone());
    c.show("cachedDistance", distance.clone());
    c.show("cachedDays", days.clone());
    Ok(vec![("route".into(), route), ("distance".into(), Cv::V(distance)), ("days".into(), Cv::V(days))])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_world_read_back_from_its_cube_is_the_world_that_was_written() {
        for (shape, seed) in [(Shape::Continents, 7), (Shape::Archipelago, 12)] {
            let making = Making {
                seed,
                grid: Grid { cols: 60, rows: 40 },
                tile_km: 24.0,
                shape,
                land: 0.4,
                north: 60.0,
                south: -10.0,
                warmth: 0.0,
                wetness: 1.0,
            };
            let w = make(&making, &[Paint { tile: 700, raise: 900.0, biome: Some(13) }]);
            let settings = Settings { seed: 3, years: 400, realms: 8, conflict: 0.6 };
            let mut h = history::simulate(&w, &settings, &[]);
            let mut columns = world_columns(&w, tiles_table(&w));
            columns.extend(history_columns(&w, &h));
            let read = read_world(&Cube { columns }).expect("its own cube");
            assert_eq!(read.world, w);
            // The sounds a realm names its places with are history's own business, and stay out of the tables.
            h.realms.iter_mut().for_each(|r| r.people = 0);
            assert_eq!(read.history, Some(h));
        }
    }

    #[test]
    fn paint_reads_runs_and_keeps_its_place_on_another_size() {
        let g = Grid { cols: 10, rows: 5 };
        let (p, off) = paint_of("10x5|3-5e-300,12b7,20e40b11", g);
        assert_eq!(
            p.iter().map(|p| (p.tile, p.raise, p.biome)).collect::<Vec<_>>(),
            [(3, -300.0, None), (4, -300.0, None), (5, -300.0, None), (12, 0.0, Some(7)), (20, 40.0, Some(11)),]
        );
        assert_eq!(off, 0);
        // Column 5, row 1 of a map 20 wide is off one 5 rows by 4.
        let (p, off) = paint_of("20x9|25e10,3e10,180e10", Grid { cols: 5, rows: 4 });
        assert_eq!((p.iter().map(|p| p.tile).collect::<Vec<_>>(), off), (vec![3], 2));
        for odd in ["", "x|", "10x5", "0x5|3e1", "10x5|zz,9-e4,-", "10x5|99999999999e1"] {
            assert!(paint_of(odd, g).0.is_empty(), "{odd}");
        }
    }
}
