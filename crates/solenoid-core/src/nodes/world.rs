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
use crate::world::chance::Dice;
use crate::world::finds::finds;
use crate::world::hex::Grid;
use crate::world::land::{make, number_lands, rounded, Making, Paint, Shape};
use crate::world::names::{tell, Renames};
use crate::world::property::{ground_floor, property, Site};
use crate::world::region::{region, Window};
use crate::world::town::town;
use crate::world::{
    history, journey, Author, Change, Count, Event, Find, Happening, History, Known, Landmass, Place, Plan, Realm,
    River, Road, Ruler, Settings, Settlement, Start, Trace, Wall, Wish, World, BIOMES, FLOORS, GOODS, NONE,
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
        "WorldPlaceNode" => Some(world_place(c)),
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

/// What the numbers in `biome` are the names of.
fn grounds(w: &World) -> Vec<&'static str> {
    if w.plan.is_some() {
        FLOORS.to_vec()
    } else {
        BIOMES.iter().map(|b| b.name).collect()
    }
}

fn tiles_table(w: &World) -> Rc<Frame> {
    let n = w.grid.len();
    let biomes = shared(grounds(w).iter().map(|b| b.to_string()));
    let goods = shared(GOODS.iter().skip(1).map(|g| g.to_string()));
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
        texts("Goods", w.goods.iter().map(|g| nth(&goods, u32::from(*g)))),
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
        measured("Length", "km", w.rivers.iter().map(|r| rounded(r.path.len() as f64 * w.tile_km, 1.0))),
        measured("Flow", "m3/s", w.rivers.iter().map(|r| r.flow)),
        numbers("Source Tile", w.rivers.iter().map(|r| end(r, false))),
        numbers("Mouth Tile", w.rivers.iter().map(|r| end(r, true))),
    ])
}

fn lands_table(w: &World) -> Rc<Frame> {
    frame(vec![
        texts("Landmass", shared(w.lands.iter().map(|l| l.name.clone())).into_iter()),
        numbers("Tiles", w.lands.iter().map(|l| l.tiles as f64)),
        measured("Area", "km2", w.lands.iter().map(|l| rounded(l.tiles as f64 * w.tile_area(), 1.0))),
    ])
}

const HAPPENINGS: [(Happening, &str); 12] = [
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
    (Happening::Note, "Note"),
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
        column("People", NUMBER, h.settlements.iter().map(|s| people_in(h, s, h.years)).collect()),
        column("Harbor", FrameColType::Logical, h.settlements.iter().map(|s| V::Bool(s.harbor)).collect()),
    ]);
    frame(columns)
}

/// A settlement's people at the last census by a year; blank where there has been none since it was founded.
fn people_in(h: &History, s: &Settlement, year: u32) -> V {
    let census = year / h.census_every.max(1);
    if s.founded > census * h.census_every.max(1) {
        return V::Null;
    }
    V::Num(s.people.get(census as usize).copied().unwrap_or(0.0))
}

/// Each capital a realm was ruled from, by the year it became that.
fn capitals_table(h: &History) -> Rc<Frame> {
    let seats = || h.realms.iter().flat_map(|r| r.seats.iter().map(move |s| (r, *s)));
    frame(vec![
        numbers("Year", seats().map(|(_, (year, _))| f64::from(year))),
        texts("Realm", seats().map(|(r, _)| V::str(&r.name))),
        numbers("Tile", seats().map(|(_, (_, tile))| f64::from(tile) + 1.0)),
    ])
}

fn places_table(w: &World, h: &History) -> Rc<Frame> {
    let mut columns = vec![texts("Place", h.places.iter().map(|p| V::str(&p.name)))];
    columns.extend(place(w.grid, h.places.iter().map(|p| p.tile)));
    columns.push(column("From", NUMBER, h.places.iter().map(|p| blank_or(p.from)).collect()));
    columns.push(column("To", NUMBER, h.places.iter().map(|p| blank_or(p.to)).collect()));
    frame(columns)
}

const TRACES: [(Trace, &str); 12] = [
    (Trace::Ruin, "Ruin"),
    (Trace::Battlefield, "Battlefield"),
    (Trace::Capital, "Old capital"),
    (Trace::Tomb, "Tomb"),
    (Trace::Grave, "Plague grave"),
    (Trace::Relic, "Relic"),
    (Trace::Lair, "Lair"),
    (Trace::Wonder, "Wonder"),
    (Trace::Room, "Room"),
    (Trace::Danger, "Danger"),
    (Trace::Treasure, "Treasure"),
    (Trace::Secret, "Secret"),
];

fn trace_name(k: Trace) -> &'static str {
    TRACES.iter().find(|(x, _)| *x == k).map_or("", |(_, n)| n)
}

fn finds_table(w: &World, h: &History) -> Rc<Frame> {
    let leads = |x: &Find| (x.leads as usize).checked_sub(1).map_or(V::Null, |i| V::str(&h.finds[i].name));
    let mut columns = vec![
        texts("Find", h.finds.iter().map(|x| V::str(&x.name))),
        texts("Kind", h.finds.iter().map(|x| V::str(trace_name(x.kind)))),
    ];
    // Inside a building, the number of the room it is in, as the plan has it.
    let mut room = vec![0u32; if w.plan.is_some() { w.grid.len() } else { 0 }];
    if w.plan.is_some() {
        h.territory.iter().filter(|c| c.realm > 0).for_each(|c| room[c.tile as usize] = c.realm);
    }
    let number = |x: &Find| room.get(x.tile as usize).filter(|r| **r > 0).map_or(V::Null, |r| V::Num(f64::from(*r)));
    columns.push(column("Room", NUMBER, h.finds.iter().map(number).collect()));
    columns.extend(place(w.grid, h.finds.iter().map(|x| x.tile)));
    columns.push(numbers("Since", h.finds.iter().map(|x| f64::from(x.since))));
    columns.push(texts("What It Is", h.finds.iter().map(|x| V::str(&x.text))));
    columns.push(texts("Leads To", h.finds.iter().map(leads)));
    frame(columns)
}

fn walls_table(w: &World) -> Rc<Frame> {
    let each = || w.walls.iter().enumerate().flat_map(|(i, x)| x.tiles.iter().map(move |t| (i, x.built, *t)));
    frame(vec![
        numbers("Wall", each().map(|(i, _, _)| i as f64 + 1.0)),
        numbers("Tile", each().map(|(_, _, t)| f64::from(t) + 1.0)),
        numbers("Built", each().map(|(_, y, _)| f64::from(y))),
    ])
}

fn rulers_table(h: &History) -> Rc<Frame> {
    let each = || h.realms.iter().flat_map(|r| r.rulers.iter().map(move |x| (r, x)));
    frame(vec![
        texts("Ruler", each().map(|(_, x)| V::str(&x.name))),
        texts("Realm", each().map(|(r, _)| V::str(&r.name))),
        numbers("From", each().map(|(_, x)| f64::from(x.from))),
        column("To", NUMBER, each().map(|(_, x)| blank_or(x.to)).collect()),
        texts("How It Ended", each().map(|(_, x)| if x.end.is_empty() { V::Null } else { V::str(&x.end) })),
    ])
}

fn known_table(w: &World) -> Rc<Frame> {
    let col = |name: &str, of: fn(&Known) -> &str| {
        texts(name, w.known.iter().map(|k| if of(k).is_empty() { V::Null } else { V::str(of(k)) }))
    };
    frame(vec![
        col("Kind", |k| &k.kind),
        col("Name", |k| &k.name),
        col("Made As", |k| &k.made),
        col("Note", |k| &k.path),
    ])
}

/// Every road's tiles, end to end, a road after another.
fn roads_table(h: &History) -> Rc<Frame> {
    let steps = || h.roads.iter().enumerate().flat_map(|(i, r)| r.path.iter().map(move |t| (i, r, *t)));
    frame(vec![
        numbers("Road", steps().map(|(i, _, _)| i as f64 + 1.0)),
        numbers("Tile", steps().map(|(_, _, t)| f64::from(t) + 1.0)),
        numbers("Built", steps().map(|(_, r, _)| f64::from(r.built))),
        column("Lost", NUMBER, steps().map(|(_, r, _)| blank_or(r.lost)).collect()),
    ])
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
        column("Tile", NUMBER, h.events.iter().map(|e| blank_or(e.tile.checked_add(1))).collect()),
        texts("What Happened", h.events.iter().map(|e| V::str(&e.text))),
        column("Yours", FrameColType::Logical, h.events.iter().map(|e| V::Bool(e.own)).collect()),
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
    let said = |name: &str, s: &str| cell(name, if s.is_empty() { V::Null } else { V::str(s) }, Some(TEXT));
    vec![
        n("Seed", f64::from(w.seed)),
        n("Width", w.grid.cols as f64),
        n("Height", w.grid.rows as f64),
        n("Tile Size (km)", w.tile_km),
        n("East (km)", w.at_km.0),
        n("South (km)", w.at_km.1),
        said("Town", &w.town),
        said("Building", w.plan.as_ref().map_or("", |p| &p.kind)),
        said("Building Name", w.plan.as_ref().map_or("", |p| &p.name)),
        cell("Floor", w.plan.as_ref().map_or(V::Null, |p| V::Num(p.floor as f64)), Some(NUMBER)),
        cell("Part of a World", V::Bool(w.part), Some(FrameColType::Logical)),
        table_cell("Floors", frame(vec![texts("Floor", w.plan.iter().flat_map(|p| &p.floors).map(|f| V::str(f)))])),
        table_cell("Tiles", tiles),
        table_cell("Rivers", rivers_table(w)),
        table_cell("Landmasses", lands_table(w)),
        table_cell("Known", known_table(w)),
        table_cell("Walls", walls_table(w)),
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
        table_cell("Capitals", capitals_table(h)),
        table_cell("Rulers", rulers_table(h)),
        table_cell("Roads", roads_table(h)),
        table_cell("Places", places_table(w, h)),
        table_cell("Finds", finds_table(w, h)),
    ]
}

/// A row per tile that opens: its plain columns, whose it is at the end, and the tables inside it. It is the same in every
/// year, so it is made with a history and never while a year is scrubbed.
fn tiles_cube(w: &World, h: &History, tiles: &Frame) -> Cv {
    let mut columns = super::frames::frame_to_cube(tiles).columns;
    let names = realm_names(h);
    let realm = owners(w, h, h.years).iter().map(|r| Cv::V(names[*r as usize].clone())).collect();
    columns.push(CubeColumn { name: "Realm".into(), cells: realm, ty: Some(TEXT), format: None });
    columns.extend(inside(w, h));
    Cv::Cube(Rc::new(Cube { columns }))
}

/// The tables inside each tile: who held it, what happened there, who lived there and what is there to find.
fn inside(w: &World, h: &History) -> Vec<CubeColumn> {
    let n = w.grid.len();
    let names = realm_names(h);
    let year = |y: u32| V::Num(f64::from(y));
    // The rows of each tile, by the order they come in; a tile with none stays blank.
    fn sorted<T>(n: usize, items: impl Iterator<Item = (u32, T)>) -> Vec<Vec<T>> {
        let mut out: Vec<Vec<T>> = (0..n).map(|_| Vec::new()).collect();
        for (t, x) in items.filter(|(t, _)| (*t as usize) < n) {
            out[t as usize].push(x);
        }
        out
    }
    fn nested<T>(name: &str, rows: Vec<Vec<T>>, table: impl Fn(&[T]) -> Cv) -> CubeColumn {
        let cells = rows.iter().map(|r| if r.is_empty() { Cv::NULL } else { table(r) }).collect();
        CubeColumn { name: name.into(), cells, ty: None, format: None }
    }
    let held = sorted(n, h.territory.iter().map(|c| (c.tile, *c)));
    let held = held.into_iter().map(|cs| {
        let ends: Vec<Option<u32>> = cs.iter().skip(1).map(|c| Some(c.year)).chain([None]).collect();
        cs.into_iter().zip(ends).filter(|(c, _)| c.realm > 0).collect::<Vec<_>>()
    });
    let towns = sorted(n, h.settlements.iter().map(|s| (s.tile, s)));
    let events = sorted(n, h.events.iter().map(|e| (e.tile, e)));
    let finds = sorted(n, h.finds.iter().map(|x| (x.tile, x)));
    let places = sorted(n, h.places.iter().map(|p| (p.tile, p)));
    let whole = |c: Column| CubeColumn {
        name: c.name,
        ty: Some(c.ty),
        format: c.format,
        cells: c.values.into_iter().map(Cv::V).collect(),
    };
    let counted = |s: &Settlement| {
        let every = h.census_every.max(1);
        let there = s.people.iter().enumerate().filter(|(_, p)| **p > 0.0).map(|(i, p)| (i as u32 * every, *p));
        Cv::Frame(frame(vec![
            numbers("Year", there.clone().map(|(y, _)| f64::from(y))),
            numbers("People", there.map(|(_, p)| p)),
        ]))
    };
    vec![
        nested("Settlements", towns, |r| {
            let mut columns: Vec<CubeColumn> = vec![
                whole(texts("Settlement", r.iter().map(|s| V::str(&s.name)))),
                whole(numbers("Founded", r.iter().map(|s| f64::from(s.founded)))),
                whole(column("Abandoned", NUMBER, r.iter().map(|s| blank_or(s.abandoned)).collect())),
                whole(column("Harbor", FrameColType::Logical, r.iter().map(|s| V::Bool(s.harbor)).collect())),
            ];
            let people = r.iter().map(|s| counted(s)).collect();
            columns.push(CubeColumn { name: "People by Year".into(), cells: people, ty: None, format: None });
            Cv::Cube(Rc::new(Cube { columns }))
        }),
        nested("Finds", finds, |r| {
            let leads = |x: &Find| (x.leads as usize).checked_sub(1).map_or(V::Null, |i| V::str(&h.finds[i].name));
            Cv::Frame(frame(vec![
                texts("Find", r.iter().map(|x| V::str(&x.name))),
                texts("Kind", r.iter().map(|x| V::str(trace_name(x.kind)))),
                numbers("Since", r.iter().map(|x| f64::from(x.since))),
                texts("What It Is", r.iter().map(|x| V::str(&x.text))),
                texts("Leads To", r.iter().map(|x| leads(x))),
            ]))
        }),
        nested("Places", places, |r| {
            Cv::Frame(frame(vec![
                texts("Place", r.iter().map(|p| V::str(&p.name))),
                column("From", NUMBER, r.iter().map(|p| blank_or(p.from)).collect()),
                column("To", NUMBER, r.iter().map(|p| blank_or(p.to)).collect()),
            ]))
        }),
        nested("Events", events, |r| {
            Cv::Frame(frame(vec![
                numbers("Year", r.iter().map(|e| f64::from(e.year))),
                texts("Event", r.iter().map(|e| V::str(happening_name(e.kind)))),
                texts("Realm", r.iter().map(|e| names[e.realm as usize].clone())),
                texts("What Happened", r.iter().map(|e| V::str(&e.text))),
            ]))
        }),
        nested("Held By", held.collect(), |r: &[(Change, Option<u32>)]| {
            Cv::Frame(frame(vec![
                texts("Realm", r.iter().map(|(c, _)| names[c.realm as usize].clone())),
                column("From", NUMBER, r.iter().map(|(c, _)| year(c.year)).collect()),
                column("To", NUMBER, r.iter().map(|(_, to)| blank_or(*to)).collect()),
            ]))
        }),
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
    let offset = |name: &str| match k.columns.iter().find(|c| c.name == name).and_then(|c| c.cells.first()) {
        Some(Cv::V(V::Num(n))) if n.is_finite() => Ok(*n),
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
    let word = |name: &str| match k.columns.iter().find(|c| c.name == name).and_then(|c| c.cells.first()) {
        Some(Cv::V(v)) if !nullish(v) => value_text(v),
        _ => String::new(),
    };
    let floors = Table::must(k, "Floors")?.words("Floor")?;
    let kind = word("Building");
    let plan = (!kind.is_empty()).then(|| Plan {
        kind,
        name: word("Building Name"),
        floor: (one("Floor").unwrap_or(0.0) as usize).min(floors.len().saturating_sub(1)),
        floors,
    });
    let names: Vec<String> =
        if plan.is_some() { FLOORS.map(String::from).to_vec() } else { BIOMES.map(|b| b.name.to_string()).to_vec() };
    let biomes = by_name(names.iter());
    let goods = by_name(GOODS.iter().skip(1).map(|g| g.to_string()).collect::<Vec<_>>().iter());
    let mut world = World {
        seed: one("Seed")? as u32,
        grid,
        tile_km: one("Tile Size (km)")?,
        at_km: (offset("East (km)")?, offset("South (km)")?),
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
        known: Vec::new(),
        goods: t.which("Goods", &goods)?.into_iter().map(|g| g as u8).collect(),
        town: word("Town"),
        part: k
            .columns
            .iter()
            .any(|c| c.name == "Part of a World" && matches!(c.cells.first(), Some(Cv::V(V::Bool(true))))),
        walls: Vec::new(),
        plan,
    };
    let x = Table::must(k, "Walls")?;
    for ((wall, tile), built) in
        x.numbers("Wall")?.into_iter().zip(x.places("Tile", n)?).zip(years(x.numbers("Built")?))
    {
        if world.walls.len() < wall as usize {
            world.walls.push(Wall { built, tiles: Vec::new() });
        }
        if let Some(w) = world.walls.last_mut() {
            w.tiles.push(tile);
        }
    }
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
    let t_known = Table::must(k, "Known")?;
    let [kinds, called, made, paths] = ["Kind", "Name", "Made As", "Note"].map(|n| t_known.words(n));
    for (((kind, name), made), path) in kinds?.into_iter().zip(called?).zip(made?).zip(paths?) {
        world.known.push(Known { kind, name, made, path });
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
    let mut rulers = vec![Vec::new(); realm_names.len()];
    let x = Table::must(k, "Rulers")?;
    let reigns = years(x.numbers("From")?).zip(until(x.optional("To")?)).zip(x.words("How It Ended")?);
    for ((name, realm), ((from, to), end)) in
        x.words("Ruler")?.into_iter().zip(x.which("Realm", &realms_at)?).zip(reigns)
    {
        if let Some(i) = realm.checked_sub(1) {
            rulers[i as usize].push(Ruler { name, from, to, end });
        }
    }
    let mut seats = vec![Vec::new(); realm_names.len()];
    let c = Table::must(k, "Capitals")?;
    for ((year, realm), tile) in
        years(c.numbers("Year")?).zip(c.which("Realm", &realms_at)?).zip(c.places("Tile", tiles)?)
    {
        if let Some(i) = realm.checked_sub(1) {
            seats[i as usize].push((year, tile));
        }
    }
    let realms = realm_names
        .iter()
        .zip(years(r.numbers("Founded")?).zip(until(r.optional("Fallen")?)))
        .enumerate()
        .map(|(i, (name, (founded, fallen)))| Realm {
            name: name.clone(),
            founded,
            fallen,
            capital: capitals[i].checked_sub(1).map_or(usize::MAX, |t| t as usize),
            seats: std::mem::take(&mut seats[i]),
            people: 0,
            parent: parents[i],
            rulers: std::mem::take(&mut rulers[i]),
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
    let own = e.cells("Yours")?;
    let events = years(e.numbers("Year")?)
        .zip(e.which("Realm", &realms_at)?.into_iter().zip(e.which("Other Realm", &realms_at)?))
        .zip(e.optional("Tile")?.into_iter().zip(e.words("What Happened")?))
        .zip(kinds.into_iter().zip(own))
        .map(|(((year, (realm, other)), (tile, text)), (kind, own))| Event {
            year,
            kind: HAPPENINGS.iter().find(|(_, n)| *n == kind).map_or(Happening::Founding, |(h, _)| *h),
            realm,
            other,
            // A note about nowhere in particular has none.
            tile: tile.filter(|t| *t >= 1.0 && *t <= tiles as f64).map_or(NONE, |t| t as u32 - 1),
            text,
            own: matches!(own, V::Bool(true)),
        })
        .collect();
    let r = Table::must(k, "Roads")?;
    let mut roads: Vec<Road> = Vec::new();
    let mut last_road = None;
    let spans = years(r.numbers("Built")?).zip(until(r.optional("Lost")?));
    for ((number, tile), (built, lost)) in r.numbers("Road")?.into_iter().zip(r.places("Tile", tiles)?).zip(spans) {
        if last_road != Some(number) {
            last_road = Some(number);
            roads.push(Road { built, lost, path: Vec::new() });
        }
        if let Some(road) = roads.last_mut() {
            road.path.push(tile);
        }
    }
    let p = Table::must(k, "Places")?;
    let spans = until(p.optional("From")?).zip(until(p.optional("To")?));
    let places = p
        .words("Place")?
        .into_iter()
        .zip(p.places("Tile", tiles)?)
        .zip(spans)
        .map(|((name, tile), (from, to))| Place { name, tile, from, to })
        .collect();
    let x = Table::must(k, "Finds")?;
    let names = x.words("Find")?;
    let leads = x.which("Leads To", &by_name(names.iter()))?;
    let finds = (x.words("Kind")?.into_iter().zip(x.places("Tile", tiles)?))
        .zip(years(x.numbers("Since")?).zip(x.words("What It Is")?))
        .zip(names.iter().zip(leads))
        .map(|(((kind, tile), (since, text)), (name, leads))| Find {
            kind: TRACES.iter().find(|(_, n)| *n == kind).map_or(Trace::Wonder, |(k, _)| *k),
            name: name.clone(),
            tile,
            since,
            text,
            leads,
        })
        .collect();
    Ok(History {
        years: last,
        census_every: every,
        realms,
        settlements,
        territory,
        census,
        events,
        roads,
        places,
        finds,
        refused: Vec::new(),
    })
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
        let (mut notes, mut lines) = notes_in(c, &["river", "landmass"])?;
        let names = renames(c, &mut notes, &mut lines)?;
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
            names: names.clone(),
        };
        let (paint, off) = paint_of(c.field_str("paint", ""), grid);
        let mut w = make(&making, &paint);
        let there: HashSet<(&str, &str)> = (w.rivers.iter().map(|r| ("river", r.name.as_str())))
            .chain(w.lands.iter().map(|l| ("landmass", l.name.as_str())))
            .collect();
        w.known = known(&notes, &names, &there, &mut lines);
        Ok((w, paint.len(), off, lines))
    })();
    let (world, painted, off, lines) = match made {
        Ok(m) => m,
        Err(e) => {
            c.show("cachedResult", e.clone());
            c.show("cachedChart", V::Null);
            c.show("cachedRefused", V::Null);
            return Ok(vec![("world".into(), Cv::V(e.clone())), ("tiles".into(), Cv::V(e))]);
        }
    };
    let tiles = tiles_table(&world);
    let cube = Rc::new(Cube { columns: world_columns(&world, tiles.clone()) });
    let chart = json!({ "__chart": true, "op": "hexmap", "values": null, "payload": payload(&world, None, &View::plain(c)), "options": {}, "title": c.field_str("label", "") });
    keep(&cube, Read { world, history: None, tiles: tiles.clone() });
    let count = |n: usize| if n > 0 { V::Num(n as f64) } else { V::Null };
    c.show("cachedPainted", count(painted));
    show_refused(c, lines);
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
            (None, None) => None,
            (col, _) => {
                let (has, lacks) = if col.is_some() { ("column", "row") } else { ("row", "column") };
                return Err(err(
                    ErrorCode::Value,
                    format!("{name}, in \"{}\", has a {has} and no {lacks}. Leave both blank to let it settle somewhere good", c.label("starts")),
                ));
            }
        };
        out.push(Start { name, tile });
    }
    Ok(out)
}

const WISHES: Layout = Layout {
    takes: "a year, what happens, the realm it happens to, then the other realm or place and your own words for it if you like, in that order",
    types: &[NUMBER, TEXT, TEXT, TEXT, TEXT],
    must: 2,
};

/// The rows of a table the author keeps, checked against what it takes; none while nothing is connected.
fn author_table(c: &Call, key: &str, layout: &Layout) -> Result<Option<Rc<Frame>>, V> {
    match card(c, key) {
        Cv::Frame(f) => check(c, &f, key, layout).map(|()| Some(f)),
        Cv::V(e @ V::Err(_)) => Err(e),
        _ => Ok(None),
    }
}

/// A cell's words, blank where there are none.
fn words_at(f: &Frame, col: usize, row: usize) -> String {
    match f.columns.get(col).and_then(|c| c.values.get(row)) {
        Some(v) if !nullish(v) => trim_space(&value_text(v)).to_string(),
        _ => String::new(),
    }
}

fn number_at(f: &Frame, col: usize, row: usize) -> Option<f64> {
    match f.columns.get(col).and_then(|c| c.values.get(row)) {
        Some(V::Num(n)) if n.is_finite() => Some(*n),
        _ => None,
    }
}

fn row_count(f: &Frame) -> usize {
    f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0)
}

/// `45, 12` as a tile, where the words are one; `Err` where they are and it is off the map.
fn tile_of(text: &str, g: Grid) -> Option<Result<u32, String>> {
    let (a, b) = text.split_once(',')?;
    let (col, row) = (a.trim().parse::<i32>().ok()?, b.trim().parse::<i32>().ok()?);
    let off = || format!("Column {col}, row {row} is off a map of {} by {}", g.cols, g.rows);
    Some(g.tile(col.saturating_sub(1), row.saturating_sub(1)).map(|t| t as u32).ok_or_else(off))
}

/// What the author wants to happen. A word no kind has is their own note, which needs words of its own; one a letter or two
/// off a kind is taken for a slip and refused, since as a note it would do nothing and look as if it had.
fn happening(word: &str) -> Option<Happening> {
    HAPPENINGS.iter().find(|(k, n)| *k != Happening::Note && n.eq_ignore_ascii_case(word)).map(|(k, _)| *k)
}

fn wish(g: Grid, year: Option<f64>, [word, realm, other, text]: [String; 4]) -> Result<Wish, String> {
    let bad = |why: String| why;
    let Some(year) = year.filter(|y| *y >= 0.0 && *y <= MOST_YEARS) else {
        return Err(bad(format!("it needs a year from 0 to {MOST_YEARS}")));
    };
    let folded = word.to_lowercase();
    let kinds = || HAPPENINGS.iter().filter(|(k, _)| *k != Happening::Note);
    let kind = happening(&word);
    if kind.is_none() && folded != "note" {
        let off = |n: &str| match super::kit::core_call("LEVENSHTEIN", &[V::str(&folded), V::str(&n.to_lowercase())]) {
            V::Num(d) => d,
            _ => f64::INFINITY,
        };
        if let Some((_, n)) = kinds().find(|(_, n)| off(n) <= if n.len() > 4 { 2.0 } else { 1.0 }) {
            return Err(bad(format!("\"{word}\" is close to \"{n}\". Did you mean that?")));
        }
    }
    if kind.is_none() && text.is_empty() {
        let known = kinds().map(|(_, n)| *n).collect::<Vec<_>>().join(", ");
        return Err(bad(format!("\"{word}\" is a note, so it needs words in the fifth column. The ones that happen by themselves are {known}")));
    }
    let tile = match tile_of(&other, g) {
        Some(Err(why)) => return Err(bad(why)),
        Some(Ok(t)) => Some(t),
        None => None,
    };
    let other = if tile.is_some() { String::new() } else { other };
    Ok(Wish { year: year as u32, kind, realm, other, tile, text })
}

/// The rows of `Your Events`, each with what to call it where it can't happen.
fn wishes(c: &Call, g: Grid) -> Result<Vec<(String, Wish)>, V> {
    let Some(f) = author_table(c, "events", &WISHES)? else { return Ok(Vec::new()) };
    let mut out = Vec::new();
    for i in 0..row_count(&f) {
        let words = [1, 2, 3, 4].map(|col| words_at(&f, col, i));
        let year = number_at(&f, 0, i);
        if year.is_none() && words.iter().all(|w| w.is_empty()) {
            continue;
        }
        let row = format!("Row {}", i + 1);
        let w = wish(g, year, words)
            .map_err(|why| err(ErrorCode::Value, format!("{row} of \"{}\": {why}", c.label("events"))))?;
        out.push((row, w));
    }
    Ok(out)
}

// ─── The author's vault ─────────────────────────────────────────────────────────

/// A note about something in a world: Vault Folder's row, read by the names its properties have there.
struct Note {
    kind: String,
    name: String,
    path: String,
    made: String,
    says_made: bool,
    cells: HashMap<String, Cv>,
}

impl Note {
    /// A property's words; one written as a link gives what it links to.
    fn words(&self, key: &str) -> String {
        let text = match self.cells.get(key) {
            Some(Cv::V(v)) if !nullish(v) && !matches!(v, V::Err(_)) => trim_space(&value_text(v)).to_string(),
            _ => return String::new(),
        };
        let Some(link) = text.strip_prefix("[[").and_then(|t| t.strip_suffix("]]")) else { return text };
        let to = link.split(['|', '#']).next().unwrap_or(link);
        to.rsplit('/').next().unwrap_or(to).trim_end_matches(".md").to_string()
    }

    fn number(&self, key: &str) -> Option<f64> {
        match self.cells.get(key) {
            Some(Cv::V(V::Num(n))) if n.is_finite() => Some(*n),
            // A property that is text in one note is text in the whole column.
            Some(Cv::V(V::Str(s))) => s.trim().parse().ok().filter(|n: &f64| n.is_finite()),
            _ => None,
        }
    }
}

/// The notes of these kinds, and a line for each that repeats another.
fn notes_in(c: &Call, kinds: &[&str]) -> Result<(Vec<Note>, Vec<String>), V> {
    let cube = match card(c, "notes") {
        Cv::Cube(k) => k,
        Cv::V(e @ V::Err(_)) => return Err(e),
        v if v.is_nullish() => return Ok(Default::default()),
        _ => return Err(not_notes(c)),
    };
    let at = |name: &str, i: usize| {
        cube.columns.iter().find(|x| x.name == name).and_then(|x| x.cells.get(i)).cloned().unwrap_or(Cv::NULL)
    };
    if !["name", "path"].iter().all(|n| cube.columns.iter().any(|x| x.name == *n)) {
        return Err(not_notes(c));
    }
    let (mut out, mut lines, mut seen) = (Vec::<Note>::new(), Vec::new(), HashSet::new());
    for i in 0..cube.columns.iter().map(|x| x.cells.len()).max().unwrap_or(0) {
        let keys =
            ["name", "path", "type", "made", "year", "event", "realm", "other", "text", "column", "row", "from", "to"];
        let cells = keys.iter().map(|k| (k.to_string(), at(k, i))).collect();
        let mut note = Note {
            kind: String::new(),
            name: String::new(),
            path: String::new(),
            made: String::new(),
            says_made: false,
            cells,
        };
        note.kind = note.words("type").to_lowercase();
        (note.name, note.path, note.made) = (note.words("name"), note.words("path"), note.words("made"));
        if !kinds.contains(&note.kind.as_str()) || note.name.is_empty() {
            continue;
        }
        note.says_made = !note.made.is_empty();
        if note.made.is_empty() {
            note.made = note.name.clone();
        }
        let same = if note.kind == "event" { note.path.clone() } else { note.made.clone() };
        if seen.insert((note.kind.clone(), same)) {
            out.push(note);
        } else {
            lines.push(format!("{}: another note is about the same {}", note.path, note.kind));
        }
    }
    Ok((out, lines))
}

fn not_notes(c: &Call) -> V {
    err(ErrorCode::Value, format!("\"{}\" takes the \"Cube\" from \"Vault Folder\"", c.label("notes")))
}

/// What the author knows things as, in the world as it was made; a note about nothing in it gets a line.
fn known(notes: &[Note], names: &Renames, there: &HashSet<(&str, &str)>, lines: &mut Vec<String>) -> Vec<Known> {
    let mut out: Vec<Known> = Vec::new();
    for n in notes {
        let name = tell(names, &n.made);
        if there.contains(&(n.kind.as_str(), name.as_str())) {
            out.push(Known { kind: n.kind.clone(), name, made: n.made.clone(), path: n.path.clone() });
        } else {
            lines.push(format!("{}: this world has no {} made as {}", n.path, n.kind, n.made));
        }
    }
    // What is told by another name than it was made with, renamed or standing aside for one that was.
    let mut others: Vec<(&str, &str, &str)> = Vec::new();
    for (kind, name) in there {
        if let Some((made, _)) = names.iter().find(|(_, n)| n.as_str() == *name) {
            others.push((kind, name, made));
        } else if let Some((made, _)) = name.rsplit_once(' ').filter(|(made, _)| tell(names, made) == **name) {
            others.push((kind, name, made));
        }
    }
    others.sort_unstable();
    for (kind, name, made) in others {
        if !out.iter().any(|k| k.made == made && k.kind == kind) {
            out.push(Known { kind: kind.into(), name: name.into(), made: made.into(), path: String::new() });
        }
    }
    out
}

fn show_refused(c: &mut Call, lines: Vec<String>) {
    let v = if lines.is_empty() { V::Null } else { super::list(lines.iter().map(|l| V::str(l)).collect()) };
    c.show("cachedRefused", v);
}

const PLACES: Layout = Layout {
    takes:
        "a place's name, its column and its row, then the first and last year it is there if you like, in that order",
    types: &[TEXT, NUMBER, NUMBER, NUMBER, NUMBER],
    must: 3,
};

fn places(c: &Call, g: Grid) -> Result<Vec<Place>, V> {
    let Some(f) = author_table(c, "places", &PLACES)? else { return Ok(Vec::new()) };
    let year = |col: usize, row: usize| number_at(&f, col, row).map(|y| y.clamp(0.0, MOST_YEARS) as u32);
    let mut out = Vec::new();
    for i in 0..row_count(&f) {
        let name = words_at(&f, 0, i);
        if name.is_empty() {
            continue;
        }
        let bad = |why: String| err(ErrorCode::Value, format!("{name}, in \"{}\", {why}", c.label("places")));
        let (Some(col), Some(row)) = (number_at(&f, 1, i), number_at(&f, 2, i)) else {
            return Err(bad("needs a column and a row".into()));
        };
        let Some(tile) = g.tile(col as i32 - 1, row as i32 - 1) else {
            return Err(bad(format!("is at column {col}, row {row}, off a map of {} by {}", g.cols, g.rows)));
        };
        let (from, to) = (year(3, i), year(4, i));
        if from.zip(to).is_some_and(|(from, to)| from > to) {
            return Err(bad("is there from a year after the one it is there to".into()));
        }
        out.push(Place { name, tile: tile as u32, from, to });
    }
    Ok(out)
}

/// The names the author changed, by the names they were made with.
/// A note's name wins over one typed on the map, and one already given to something else gets a line.
fn renames(c: &Call, notes: &mut [Note], lines: &mut Vec<String>) -> Result<Renames, V> {
    let mut out = saved_names(c)?;
    let named = |n: &Note| NAMED.contains(&n.kind.as_str());
    for n in notes.iter_mut().filter(|n| named(n) && !n.says_made) {
        // One that doesn't say is about the thing that goes by its name on the map.
        if let Some((made, _)) = out.iter().find(|(_, name)| same_file(name, &n.name)) {
            n.made = made.clone();
        }
    }
    for i in 0..notes.len() {
        let n = &notes[i];
        // A file can't hold every character a name can: its own name put into a file's is still its name.
        if !named(n) || out.get(&n.made).is_some_and(|saved| same_file(saved, &n.name)) {
            continue;
        }
        out.remove(&n.made);
        if n.name == n.made {
            continue;
        }
        let theirs = n.name.to_lowercase();
        let clash = notes.iter().enumerate().any(|(j, o)| {
            j != i && named(o) && (o.made.to_lowercase() == theirs || (j < i && o.name.to_lowercase() == theirs))
        });
        if clash || out.values().any(|v| v.to_lowercase() == theirs) {
            lines.push(format!("{}: something else is already called {}", n.path, n.name));
        } else {
            out.insert(n.made.clone(), n.name.clone());
        }
    }
    Ok(out)
}

/// A name as a file can be called.
fn file_name(name: &str) -> String {
    name.replace(['<', '>', ':', '"', '|', '?', '*', '/', '\\'], "-").trim_end_matches(['.', ' ']).to_string()
}

fn same_file(name: &str, file: &str) -> bool {
    // "Name (2)" is where a second one that comes to the same file was put (`notes_table`).
    let numbered = |f: &str| f.rsplit_once(" (").is_some_and(|(base, n)| base == file_name(name) && n.ends_with(')'));
    name == file || file_name(name) == file || numbered(file)
}

/// The kinds of note whose name is the thing's own.
const NAMED: [&str; 4] = ["realm", "settlement", "river", "landmass"];

fn saved_names(c: &Call) -> Result<Renames, V> {
    let Some(Json::Object(saved)) = c.field("renames") else { return Ok(Renames::new()) };
    let text = |v: &Json| v.as_str().map(|s| trim_space(s).to_string()).filter(|s| !s.is_empty());
    let out: Renames = saved.iter().filter_map(|(k, v)| Some((k.clone(), text(v)?))).collect();
    let mut seen = HashSet::new();
    match out.values().find(|v| !seen.insert(v.to_lowercase())) {
        Some(twice) => Err(err(
            ErrorCode::Value,
            format!("Two names are changed to \"{twice}\", so nothing could tell them apart"),
        )),
        None => Ok(out),
    }
}

const HISTORY_OUTS: [&str; 8] = ["world", "realms", "settlements", "rulers", "events", "finds", "census", "tiles"];

fn world_history(c: &mut Call) -> Answer {
    let lived = (|| {
        let Some(read) = world_in(c)? else { return Ok(None) };
        let starts = starts(c, read.world.grid)?;
        let g = read.world.grid;
        let (mut notes, mut lines) = notes_in(c, &["realm", "settlement", "place", "event"])?;
        let names = renames(c, &mut notes, &mut lines)?;
        let (mut wished, mut places) = (wishes(c, g)?, places(c, g)?);
        for n in &notes {
            if n.kind == "event" {
                // Its words are its `text`, or else what the note is called, but for a kind nobody knows: that is a slip.
                let (word, text) = (n.words("event"), n.words("text"));
                let plain = word.is_empty() || word.eq_ignore_ascii_case("note") || happening(&word).is_some();
                let text = if text.is_empty() && plain { n.name.clone() } else { text };
                match wish(g, n.number("year"), [n.words("event"), n.words("realm"), n.words("other"), text]) {
                    Ok(w) => wished.push((n.path.clone(), w)),
                    Err(why) => lines.push(format!("{}: {why}", n.path)),
                }
            } else if n.kind == "place" {
                let (col, row) = (n.number("column"), n.number("row"));
                let tile = col.zip(row).and_then(|(col, row)| g.tile(col as i32 - 1, row as i32 - 1));
                let year = |key: &str| n.number(key).map(|y| y.clamp(0.0, MOST_YEARS) as u32);
                if year("from").zip(year("to")).is_some_and(|(from, to)| from > to) {
                    lines.push(format!("{}: it is there from a year after the one it is there to", n.path));
                    continue;
                }
                match tile {
                    Some(t) => {
                        places.push(Place { name: n.name.clone(), tile: t as u32, from: year("from"), to: year("to") })
                    }
                    None => {
                        lines.push(format!("{}: it needs a column up to {} and a row up to {}", n.path, g.cols, g.rows))
                    }
                }
            }
        }
        let (called, wishes): (Vec<_>, Vec<_>) = wished.into_iter().unzip();
        let author = Author { names, wishes };
        let settings = Settings {
            seed: seed(c)?,
            years: rounded_setting(c, "years", 1000.0, 0.0, MOST_YEARS)? as u32,
            realms: rounded_setting(c, "realms", 12.0, 1.0, 60.0)?,
            conflict: setting(c, "conflict", 50.0, 0.0, 100.0)? / 100.0,
        };
        let mut history = history::simulate(&read.world, &settings, &starts, &author);
        history.finds = finds(&read.world, &history);
        history.places = places;
        lines.extend(history.refused.iter().map(|(i, why)| format!("{}: {why}", called[*i])));
        let there: HashSet<(&str, &str)> = (history.realms.iter().map(|r| ("realm", r.name.as_str())))
            .chain(history.settlements.iter().map(|s| ("settlement", s.name.as_str())))
            .collect();
        let named: Vec<Note> = notes.into_iter().filter(|n| NAMED.contains(&n.kind.as_str())).collect();
        let mut world = read.world.clone();
        world.known.extend(known(&named, &author.names, &there, &mut lines));
        Ok(Some((world, read.tiles.clone(), history, lines)))
    })();
    let fields = [
        "cachedResult",
        "cachedRealms",
        "cachedSettlements",
        "cachedRulers",
        "cachedEvents",
        "cachedFinds",
        "cachedCensus",
        "cachedTiles",
    ];
    let (world, tiles, h, lines) = match lived {
        Ok(Some(l)) => l,
        other => {
            let v = other.err().unwrap_or(V::Null);
            for f in fields {
                c.show(f, v.clone());
            }
            c.show("cachedCounts", V::Null);
            c.show("cachedRefused", V::Null);
            return Ok(HISTORY_OUTS.iter().map(|k| (k.to_string(), Cv::V(v.clone()))).collect());
        }
    };
    let mut columns = world_columns(&world, tiles.clone());
    columns.extend(history_columns(&world, &h));
    let tables = ["Realms", "Settlements", "Rulers", "Events", "Finds", "Census"]
        .map(|name| columns.iter().find(|c| c.name == name).map_or(Cv::NULL, |c| c.cells[0].clone()));
    let count = |k: Happening| h.events.iter().filter(|e| e.kind == k).count() as f64;
    let living = h.realms.iter().filter(|r| r.fallen.is_none()).count() as f64;
    let standing = h.settlements.iter().filter(|s| s.abandoned.is_none()).count() as f64;
    show_refused(c, lines);
    // Realms at the end and in all, settlements at the end, wars, for the card's lines.
    c.show(
        "cachedCounts",
        super::list([living, h.realms.len() as f64, standing, count(Happening::War)].map(V::Num).to_vec()),
    );
    let inside = tiles_cube(&world, &h, &tiles);
    let cube = Rc::new(Cube { columns });
    keep(&cube, Read { world, history: Some(h), tiles });
    let answers: Vec<Cv> = std::iter::once(Cv::Cube(cube)).chain(tables).chain([inside]).collect();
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
/// Cubic meters a second that make a stream.
const STREAM: f64 = 0.35;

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
    // On a map fine enough, water running to a river is worth a line of its own.
    let streams = w.part && w.plan.is_none();
    let mut out = json!({
        "kind": "hexmap", "cols": w.grid.cols, "rows": w.grid.rows, "tileKm": w.tile_km,
        "years": h.years, "year": view.year, "yearWired": view.wired, "layer": view.layer,
        "elevation": packed(w.elevation.iter().map(|x| (x.clamp(-32000.0, 32000.0) as i16).to_le_bytes())),
        "temperature": packed(w.temperature.iter().map(|x| (x.round().clamp(-128.0, 127.0) as i8).to_le_bytes())),
        "rainfall": packed(w.rainfall.iter().map(|x| (x.clamp(0.0, 65535.0) as u16).to_le_bytes())),
        "biome": packed(w.biome.iter().map(|b| [*b])),
        "biomes": grounds(w),
        "goods": packed(w.goods.iter().map(|g| [*g])),
        "goodNames": GOODS,
        "feeds": u32s(&w.feeds),
        "flow": packed(w.flow.iter().zip(&w.river).map(|(f, r)| (if *r > 0 || (streams && *f >= STREAM) { f.max(1.0) as u32 } else { 0 }).to_le_bytes())),
        "down": packed(w.down.iter().map(|d| d.to_le_bytes())),
        "rivers": w.rivers.iter().map(|r| json!({ "name": r.name, "path": r.path })).collect::<Vec<_>>(),
        "lands": w.lands.iter().zip(&nearest).filter_map(named).collect::<Vec<_>>(),
        "realms": h.realms.iter().map(|r| json!({
            "name": r.name, "founded": r.founded, "fallen": r.fallen, "color": r.color,
            "rulers": r.rulers.iter().map(|x| json!({ "name": x.name, "from": x.from, "to": x.to, "end": x.end })).collect::<Vec<_>>(),
            "seats": r.seats.iter().map(|(y, t)| json!([y, t])).collect::<Vec<_>>(),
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
            "year": e.year, "kind": happening_name(e.kind), "realm": e.realm, "other": e.other, "tile": (e.tile != NONE).then_some(e.tile), "text": e.text, "own": e.own,
        })).collect::<Vec<_>>(),
        "roads": h.roads.iter().map(|r| json!({ "built": r.built, "lost": r.lost, "path": r.path })).collect::<Vec<_>>(),
        "places": h.places.iter().map(|p| json!({ "name": p.name, "tile": p.tile, "from": p.from, "to": p.to })).collect::<Vec<_>>(),
    });
    out["finds"] = (h.finds.iter())
        .map(|x| {
            let leads = x.leads.checked_sub(1);
            json!({ "kind": trace_name(x.kind), "name": x.name, "tile": x.tile, "since": x.since, "text": x.text, "leads": leads })
        })
        .collect();
    if !w.town.is_empty() {
        let walls: Vec<Json> = w.walls.iter().map(|x| json!({ "built": x.built, "tiles": x.tiles })).collect();
        out["town"] = json!({ "name": w.town, "walls": walls });
    }
    let made: serde_json::Map<String, Json> =
        w.known.iter().filter(|k| k.name != k.made).map(|k| (k.name.clone(), json!(k.made))).collect();
    if !made.is_empty() {
        out["made"] = Json::Object(made);
    }
    if let Some(p) = &w.plan {
        out["plan"] = json!({ "kind": p.kind, "name": p.name, "floor": p.floor, "floors": p.floors });
    }
    if w.part {
        out["atKm"] = json!([w.at_km.0, w.at_km.1]);
    }
    if w.known.iter().any(|k| !k.path.is_empty()) {
        let noted = w.known.iter().filter(|k| !k.path.is_empty());
        out["notes"] = noted.map(|k| json!({ "kind": k.kind, "name": k.name, "path": k.path })).collect();
    }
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

const MAP_TABLES: [&str; 4] = ["tiles", "realms", "settlements", "notes"];

/// A row per realm and settlement there has been by a year, as the properties of its note: the one the author has, or the one
/// it would get in `folder`. "Write to Obsidian" takes it as it is.
fn notes_table(
    w: &World,
    h: &History,
    year: u32,
    folder: &str,
    held: &[f64],
    own: &[u32],
    size: &dyn Fn(&Settlement) -> V,
) -> Rc<Frame> {
    let link = |name: &str| if name.is_empty() { V::Null } else { V::str(&format!("[[{name}]]")) };
    let folder = folder.trim().trim_matches('/');
    let at = |sub: &str, name: &str| {
        let parts = [folder, sub, &file_name(name)];
        format!("{}.md", parts.iter().filter(|p| !p.is_empty()).copied().collect::<Vec<_>>().join("/"))
    };
    let known = |kind: &str, name: &str| w.known.iter().find(|k| k.kind == kind && k.name == name);
    let ended = |y: Option<u32>| blank_or(y.filter(|y| *y <= year));
    let mut taken: HashSet<String> = w.known.iter().map(|k| k.path.to_lowercase()).collect();
    let mut rows: Vec<[V; 11]> = Vec::new();
    let mut add = |kind: &str, sub: &str, name: &str, rest: [V; 8]| {
        let k = known(kind, name);
        // Two names can come to one file, on a disk that keeps no case more often.
        let path = k.map(|k| k.path.clone()).filter(|p| !p.is_empty()).unwrap_or_else(|| {
            let first = at(sub, name);
            let more = (2..).map(|n| first.replace(".md", &format!(" ({n}).md")));
            let mut all = std::iter::once(first.clone()).chain(more);
            all.find(|p| !taken.contains(&p.to_lowercase())).unwrap_or(first.clone())
        });
        taken.insert(path.to_lowercase());
        let [a, b, c, d, e, f, g, i] = rest;
        rows.push([V::str(&path), V::str(kind), V::str(k.map_or(name, |k| &k.made)), a, b, c, d, e, f, g, i]);
    };
    for (i, r) in h.realms.iter().enumerate().filter(|(_, r)| r.founded <= year) {
        let seat = r.seats.iter().rev().find(|(y, _)| *y <= year).map(|(_, t)| *t);
        let town = seat.and_then(|t| h.settlements.iter().find(|s| s.tile == t && s.founded <= year));
        let count = h.census.iter().rev().find(|x| x.realm == i as u32 + 1 && x.year <= year);
        let gone = r.fallen.is_some_and(|y| y <= year);
        let people = if gone { V::Num(0.0) } else { count.map_or(V::Null, |x| V::Num(x.people)) };
        let capital = if gone { V::Null } else { town.map_or(V::Null, |s| link(&s.name)) };
        let founded = V::Num(f64::from(r.founded));
        add(
            "realm",
            "Realms",
            &r.name,
            [V::Null, capital, people, V::Num(held[i + 1]), founded, ended(r.fallen), V::Null, V::Null],
        );
    }
    for s in h.settlements.iter().filter(|s| s.founded <= year) {
        let gone = s.abandoned.is_some_and(|y| y <= year);
        let realm = own[s.tile as usize] as usize;
        let realm = if gone || realm == 0 { V::Null } else { link(&h.realms[realm - 1].name) };
        let (col, row) = w.grid.at(s.tile as usize);
        let people = if gone { V::Num(0.0) } else { size(s) };
        let (col, row) = (V::Num(col as f64 + 1.0), V::Num(row as f64 + 1.0));
        let founded = V::Num(f64::from(s.founded));
        add(
            "settlement",
            "Settlements",
            &s.name,
            [realm, V::Null, people, V::Null, founded, ended(s.abandoned), col, row],
        );
    }
    let spec = [
        ("path", TEXT),
        ("type", TEXT),
        ("made", TEXT),
        ("realm", TEXT),
        ("capital", TEXT),
        ("people", NUMBER),
        ("tiles", NUMBER),
        ("founded", NUMBER),
        ("ended", NUMBER),
        ("column", NUMBER),
        ("row", NUMBER),
    ];
    frame(
        spec.iter().enumerate().map(|(i, (n, t))| column(n, *t, rows.iter().map(|r| r[i].clone()).collect())).collect(),
    )
}

/// The folder new notes go in.
fn vault_folder(c: &Call) -> Result<String, V> {
    match read_role(c, "folder", &Role::Setting(V::str("World"))) {
        e @ V::Err(_) => Err(e),
        v if nullish(&v) => Ok("World".into()),
        v => Ok(value_text(&v)),
    }
}

fn world_map(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    let folder = vault_folder(c);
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
    let folder = folder?;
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
    let mut held = vec![0.0_f64; h.realms.len() + 1];
    own.iter().for_each(|r| held[*r as usize] += 1.0);
    // On a piece of a world, the realms that hold some of it.
    let mut alive: Vec<usize> = (0..h.realms.len())
        .filter(|i| there(h.realms[*i].founded, h.realms[*i].fallen) && (!w.part || held[*i + 1] > 0.0))
        .collect();
    // The largest first; the settlements by their people.
    alive.sort_by(|a, b| held[*b + 1].total_cmp(&held[*a + 1]));
    let counted: HashMap<u32, f64> =
        h.census.iter().filter(|x| x.year / h.census_every.max(1) == census).map(|x| (x.realm, x.people)).collect();
    let mut towns: Vec<&Settlement> = h.settlements.iter().filter(|s| there(s.founded, s.abandoned)).collect();
    let size = |s: &Settlement| people_in(h, s, view.year);
    let most = |s: &Settlement| if let V::Num(n) = size(s) { n } else { 0.0 };
    towns.sort_by(|a, b| most(b).total_cmp(&most(a)));
    let mut seats = vec![0.0; h.realms.len() + 1];
    towns.iter().for_each(|s| seats[own[s.tile as usize] as usize] += 1.0);
    let realms = frame(vec![
        texts("Realm", alive.iter().map(|i| V::str(&h.realms[*i].name))),
        numbers("Tiles", alive.iter().map(|i| held[*i + 1])),
        measured("Area", "km2", alive.iter().map(|i| rounded(held[*i + 1] * w.tile_area(), 1.0))),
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
    columns.push(column("People", NUMBER, towns.iter().map(|s| size(s)).collect()));
    columns.extend(place(w.grid, towns.iter().map(|s| s.tile)));
    columns.push(column("Harbor", FrameColType::Logical, towns.iter().map(|s| V::Bool(s.harbor)).collect()));
    columns.push(numbers("Founded", towns.iter().map(|s| f64::from(s.founded))));
    answer.push(("settlements".into(), Cv::Frame(frame(columns))));
    // Notes hold the whole world's places and counts, so a piece of one has none to write.
    let notes = if w.part { Cv::NULL } else { Cv::Frame(notes_table(w, h, view.year, &folder, &held, &own, &size)) };
    answer.push(("notes".into(), notes));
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
    let folded = text.to_lowercase();
    if let Some(h) = &read.history {
        if let Some(p) = h.places.iter().find(|p| p.name.to_lowercase() == folded) {
            return Ok(Some(p.tile as usize));
        }
        if let Some(x) = h.finds.iter().find(|x| x.name.to_lowercase() == folded) {
            return Ok(Some(x.tile as usize));
        }
        // A name used again after a place was abandoned means the one still standing.
        let towns = h.settlements.iter().filter(|s| s.name.to_lowercase() == folded);
        if let Some(s) = towns.max_by_key(|s| s.abandoned.is_none()) {
            return Ok(Some(s.tile as usize));
        }
    }
    match tile_of(&text, read.world.grid) {
        Some(Ok(t)) => return Ok(Some(t as usize)),
        Some(Err(why)) => return Err(err(ErrorCode::Domain, why)),
        None => {}
    }
    Err(err(
        ErrorCode::Ref,
        format!(
            "\"{}\" takes a settlement or a place of yours, or a column and row such as 45, 12. There is nothing called \"{text}\"",
            c.label(key)
        ),
    ))
}

const PLACE_OUTS: [&str; 3] = ["world", "finds", "tiles"];

/// Finer than this a tile of land is a town's or a building's.
const FINEST_LAND: f64 = 1.0;

/// The map of one place: a country to its borders, the province round a tile, a town, or one floor of a building.
fn place_map(c: &Call, read: &Read) -> Result<Option<(World, Option<History>)>, V> {
    let (w, h) = (&read.world, read.history.as_ref());
    let text = match str_input(c, "place", "") {
        V::Str(s) => trim_space(&s).to_string(),
        e @ V::Err(_) => return Err(e),
        _ => return Ok(None),
    };
    if text.is_empty() {
        return Ok(None);
    }
    let folded = text.to_lowercase();
    let no = |code, why: String| Err(err(code, why));
    if w.plan.is_some() {
        return no(ErrorCode::Domain, "This is the map of a building, and nothing is finer".into());
    }
    match c.field_str("scale", "province") {
        "country" => {
            let realm = h.and_then(|h| h.realms.iter().position(|r| r.name.to_lowercase() == folded));
            let (Some(h), Some(realm)) = (h, realm) else {
                return no(ErrorCode::Ref, format!("There is no realm called \"{text}\""));
            };
            if !w.town.is_empty() {
                return no(ErrorCode::Domain, "A town has districts, not countries".into());
            }
            match country(w, h, realm as u32 + 1) {
                Some(win) => Ok(Some(region(w, Some(h), win))),
                None => no(ErrorCode::NotAvailable, format!("{} never held any land here", h.realms[realm].name)),
            }
        }
        "town" => {
            let Some(h) = h else { return no(ErrorCode::NotAvailable, "A world with no history has no towns".into()) };
            let named = (0..h.settlements.len()).filter(|i| h.settlements[*i].name.to_lowercase() == folded);
            let standing = |i: &usize| h.settlements[*i].abandoned.is_none();
            let here = named.max_by_key(standing).or_else(|| {
                let t = find_place(c, "place", read).ok().flatten()? as u32;
                (0..h.settlements.len()).filter(|i| h.settlements[*i].tile == t).max_by_key(standing)
            });
            let Some(i) = here else { return no(ErrorCode::Ref, format!("There is no settlement at \"{text}\"")) };
            match town(w, h, i) {
                Some((w, h)) => Ok(Some((w, Some(h)))),
                None => no(ErrorCode::NotAvailable, format!("{} isn't on this map", h.settlements[i].name)),
            }
        }
        "property" => {
            let Some(tile) = find_place(c, "place", read)? else { return Ok(None) };
            let none = History::default();
            let h = h.unwrap_or(&none);
            let now = match read_role(c, "year", &Role::Setting(V::Undef)) {
                V::Num(n) if n.is_finite() => n.round().clamp(0.0, f64::from(h.years)) as u32,
                e @ V::Err(_) => return Err(e),
                _ => h.years,
            };
            let Some(site) = site(w, h, tile as u32, &folded, now) else {
                return no(
                    ErrorCode::NotAvailable,
                    "There is no building there. Take one from the map of a town, or a find".into(),
                );
            };
            let floor = match read_role(c, "floor", &Role::Setting(V::Undef)) {
                V::Num(n) if n.is_finite() => (n.round().clamp(1.0, 20.0) as usize) - 1,
                e @ V::Err(_) => return Err(e),
                _ => ground_floor(&site.kind),
            };
            let (w, h) = property(w, h, &site, floor);
            Ok(Some((w, Some(h))))
        }
        _ => {
            let Some(tile) = find_place(c, "place", read)? else { return Ok(None) };
            let across = setting(c, "across", 8.0, 1.0, 400.0)?;
            let cols = rounded_setting(c, "cols", 72.0, 12.0, 240.0)?;
            let km = w.tile_km * across / cols as f64;
            if !w.town.is_empty() || km < FINEST_LAND {
                return no(
                    ErrorCode::Domain,
                    "Land is drawn no finer than a kilometer a tile. Past that, open a town or a building".into(),
                );
            }
            if km >= w.tile_km {
                return no(
                    ErrorCode::Domain,
                    format!("{cols} tiles across {across} of the world's is no finer than the world"),
                );
            }
            Ok(Some(region(w, h, Window::country(tile, across, cols))))
        }
    }
}

/// A window on everywhere a realm ever held, with a little round it.
fn country(w: &World, h: &History, realm: u32) -> Option<Window> {
    let g = w.grid;
    let (mut lo, mut hi) = ((f64::MAX, f64::MAX), (f64::MIN, f64::MIN));
    for (x, y) in h.territory.iter().filter(|c| c.realm == realm).map(|c| g.center(c.tile as usize)) {
        lo = (lo.0.min(x), lo.1.min(y));
        hi = (hi.0.max(x), hi.1.max(y));
    }
    if lo.0 > hi.0 {
        return None;
    }
    // The map is three rows for four columns, its rows closer together.
    let high = (hi.1 - lo.1 + 3.0) / crate::world::hex::ROW * 4.0 / 3.0;
    let across = (hi.0 - lo.0 + 3.0).max(high).max(10.0);
    let row = ((lo.1 + hi.1) / 2.0 / crate::world::hex::ROW).round() as i32;
    let tile = g.tile(((lo.0 + hi.0) / 2.0) as i32, row)?;
    let cols = ((across * 4.0) as usize).clamp(60, 104);
    Some(Window { villages: false, ..Window::country(tile, across, cols) })
}

/// What stands on a tile: a landmark, a find, or the houses of a district.
fn site(w: &World, h: &History, tile: u32, called: &str, now: u32) -> Option<Site> {
    // Its size goes by the most people the town ever had, so a building is the same one in every year.
    let mut counts: HashMap<u32, f64> = HashMap::new();
    h.census.iter().for_each(|c| *counts.entry(c.year).or_default() += c.people);
    let people = counts.into_values().fold(0.0, f64::max);
    let harbor = h.places.iter().any(|p| p.name == "The Quays");
    let base = Site {
        kind: String::new(),
        name: String::new(),
        tile,
        since: 0,
        until: None,
        people,
        harbor,
        realm: String::new(),
        ruler: String::new(),
        text: String::new(),
        now,
        ended: None,
    };
    let reign = |realm: &str, year: u32| {
        let r = h.realms.iter().find(|r| r.name == realm)?;
        r.rulers.iter().rfind(|x| x.from <= year).map(|x| x.name.clone())
    };
    let hit = |name: &str| name.to_lowercase() == called;
    let finds = || h.finds.iter().filter(|x| x.tile == tile && (x.kind as usize) < Trace::Room as usize);
    if let Some(x) = finds()
        .find(|x| hit(&x.name))
        .or_else(|| finds().next())
        .filter(|_| !h.places.iter().any(|p| p.tile == tile && hit(&p.name)))
    {
        // The realm its sentence is about.
        let realm = h.realms.iter().filter(|r| x.text.contains(&r.name)).max_by_key(|r| r.name.len());
        let realm = realm.map(|r| r.name.clone()).unwrap_or_default();
        let ruler = reign(&realm, x.since).unwrap_or_default();
        let ended = h.realms.iter().find(|r| r.name == realm).and_then(|r| r.fallen).filter(|y| *y <= now);
        return Some(Site {
            kind: trace_name(x.kind).into(),
            name: x.name.clone(),
            since: x.since,
            realm,
            ruler,
            text: x.text.clone(),
            ended,
            now: now.max(x.since),
            ..base
        });
    }
    let places = || h.places.iter().filter(|p| p.tile == tile);
    if let Some(p) = places().find(|p| hit(&p.name)).or_else(|| places().next()) {
        let realm = p.name.strip_prefix("Palace of ").unwrap_or("").to_string();
        let kind = match p.name.as_str() {
            "Great Temple" => "Temple",
            "Market Square" => "Guildhall",
            "Grain Hall" | "The Quays" => "Warehouse",
            "The Academy" => "Academy",
            n if n.ends_with(" Gate") => "Gatehouse",
            n if n.starts_with("Palace of ") => {
                if p.from.unwrap_or(0) % 2 == 0 {
                    "Castle"
                } else {
                    "Palace"
                }
            }
            n if n.starts_with("Plague Pits") => "Plague grave",
            _ if w.town.is_empty() => "Ruin",
            _ => "Manor",
        };
        return Some(Site {
            kind: kind.into(),
            name: p.name.clone(),
            since: p.from.unwrap_or(0),
            until: p.to,
            realm,
            ..base
        });
    }
    if w.town.is_empty() {
        return None;
    }
    let built = h.territory.iter().find(|c| c.tile == tile && c.realm > 0)?;
    let ward = &h.realms[built.realm as usize - 1].name;
    let mut d = Dice::of(w.seed ^ tile.wrapping_mul(0x9e37_79b1), "house");
    let kinds: &[&str] = match ward.as_str() {
        "Harbor Ward" => &["Warehouse", "Inn", "House", "Shop", "Warehouse"],
        "Castle Ward" => &["Manor", "Manor", "House", "Guildhall"],
        "Old Town" => &["House", "Inn", "Shop", "House", "Guildhall"],
        _ => &["House", "House", "Shop", "House", "Inn", "House"],
    };
    let kind = *d.pick(kinds);
    let until = h.territory.iter().rfind(|c| c.tile == tile).filter(|c| c.realm == 0).map(|c| c.year);
    Some(Site { kind: kind.into(), name: format!("{kind} in {ward}"), since: built.year, until, ..base })
}

fn world_place(c: &mut Call) -> Answer {
    let made = (|| match world_in(c)? {
        Some(read) => place_map(c, &read),
        None => Ok(None),
    })();
    let (world, history) = match made {
        Ok(Some(m)) => m,
        other => {
            let v = other.err().unwrap_or(V::Null);
            c.show("cachedResult", v.clone());
            c.show("cachedChart", V::Null);
            c.show("cachedTiles", v.clone());
            c.show("cachedFinds", v.clone());
            return Ok(PLACE_OUTS.iter().map(|k| (k.to_string(), Cv::V(v.clone()))).collect());
        }
    };
    let tiles = tiles_table(&world);
    let mut columns = world_columns(&world, tiles.clone());
    if let Some(h) = &history {
        columns.extend(history_columns(&world, h));
    }
    let cube = Rc::new(Cube { columns });
    let year = history.as_ref().map_or(0, |h| h.years);
    let view = View {
        year,
        wired: true,
        layer: if world.town.is_empty() && world.plan.is_none() { "terrain" } else { "realms" },
        route: Vec::new(),
    };
    let drawn = payload(&world, history.as_ref(), &view);
    let chart = json!({ "__chart": true, "op": "hexmap", "values": null, "payload": drawn, "options": {}, "title": c.field_str("label", "") });
    let inside = tiles_cube(&world, history.as_ref().unwrap_or(&History::default()), &tiles);
    let finds = Cv::Frame(finds_table(&world, history.as_ref().unwrap_or(&History::default())));
    keep(&cube, Read { world, history, tiles: tiles.clone() });
    c.show("cachedChart", Cv::Json(Rc::new(chart)));
    c.show("cachedResult", Cv::Cube(cube.clone()));
    c.show("cachedTiles", inside.clone());
    c.show("cachedFinds", finds.clone());
    Ok(vec![("world".into(), Cv::Cube(cube)), ("finds".into(), finds), ("tiles".into(), inside)])
}

fn journey_card(c: &mut Call) -> Answer {
    let gone = (|| {
        let Some(read) = world_in(c)? else { return Ok(None) };
        let (Some(from), Some(to)) = (find_place(c, "from", &read)?, find_place(c, "to", &read)?) else {
            return Ok(None);
        };
        let pace = setting(c, "pace", 30.0, 0.1, 100_000.0)?;
        let ships = c.field_str("sea", "ships") == "ships";
        // The roads there are at the end of the history, the present of whoever is traveling.
        let paved = journey::Paved::of(read.history.iter().flat_map(|h| &h.roads).filter(|r| r.lost.is_none()));
        match journey::journey(&read.world, &paved, from, to, pace, ships) {
            Some(j) => Ok(Some((read, paved, j))),
            None => Err(err(ErrorCode::Solve, "There is no way there over land. Ships may reach it")),
        }
    })();
    let (read, paved, j) = match gone {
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
    // How a tile is reached; the first, how it is left.
    let by = |i: usize| {
        let (a, b) = if i == 0 { (0, 1.min(j.path.len() - 1)) } else { (i - 1, i) };
        let (a, b) = (j.path[a] as usize, j.path[b] as usize);
        if w.is_water(j.path[i] as usize) {
            "Ship"
        } else if paved.covers(a, b) {
            "Road"
        } else {
            "Land"
        }
    };
    let mut columns = place(w.grid, j.path.iter().copied()).to_vec();
    columns.extend([
        texts("Land", j.path.iter().map(|t| biomes[usize::from(w.biome[*t as usize])].clone())),
        texts("Settlement", j.path.iter().map(|t| names.get(t).cloned().unwrap_or(V::Null))),
        texts("By", (0..j.path.len()).map(|i| V::str(by(i)))),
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
                names: Default::default(),
            };
            let w = make(&making, &[Paint { tile: 700, raise: 900.0, biome: Some(13) }]);
            let settings = Settings { seed: 3, years: 400, realms: 8, conflict: 0.6 };
            let mut h = history::simulate(&w, &settings, &[], &Author::default());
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
