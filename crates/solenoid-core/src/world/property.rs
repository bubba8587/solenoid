//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The plan of one building or dungeon on hexes, floor by floor: its rooms are a history's realms, what they hold is its
//! finds, and the same site is always the same place.

use super::chance::{noise, Dice};
use super::hex::{Grid, ROW};
use super::land::people_at;
use super::names::Namer;
use super::*;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap, HashMap, HashSet, VecDeque};

/// What a plan is asked for of.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Site {
    /// One of `KINDS`, in any case; anything else is a House.
    pub kind: String,
    pub name: String,
    /// On the map above.
    pub tile: u32,
    /// The year it was built, or for what a history left, the year that happened.
    pub since: u32,
    /// The year it fell to ruin.
    pub until: Option<u32>,
    /// Of the town at its height, as the plan is as large as the town; 0 in the wild.
    pub people: f64,
    pub harbor: bool,
    /// Blank for none, as is `ruler`.
    pub realm: String,
    pub ruler: String,
    /// A find's own sentence, blank for none.
    pub text: String,
    /// The year it is come into. All that is told is true then, and nothing is from after it.
    pub now: u32,
    /// The year `realm` ended, where it has by then.
    pub ended: Option<u32>,
}

pub const KINDS: [&str; 20] = [
    "Castle",
    "Palace",
    "Temple",
    "Inn",
    "Shop",
    "House",
    "Manor",
    "Warehouse",
    "Guildhall",
    "Mill",
    "Farm",
    "Gatehouse",
    "Academy",
    "Tomb",
    "Ruin",
    "Lair",
    "Relic",
    "Plague grave",
    "Old capital",
    "Battlefield",
];

fn kind_of(asked: &str) -> &'static str {
    let asked = asked.trim().to_lowercase();
    match asked.as_str() {
        "grave" => "Plague grave",
        "capital" => "Old capital",
        "tavern" => "Inn",
        _ => KINDS.iter().find(|k| k.to_lowercase() == asked).unwrap_or(&"House"),
    }
}

/// What is inside something people call by this word: a kind of building, or `None` where the word says nothing of it.
pub fn inside_of(word: &str) -> Option<&'static str> {
    let word = word.trim().to_lowercase();
    Some(match word.as_str() {
        "keep" | "fort" | "fortress" | "stronghold" | "tower" | "citadel" => "Castle",
        "shrine" | "church" | "abbey" | "monastery" | "cathedral" => "Temple",
        "cave" | "den" | "mine" => "Lair",
        "dungeon" | "ruins" => "Ruin",
        "crypt" | "barrow" | "burial" => "Tomb",
        "tavern" | "pub" => "Inn",
        "library" | "school" | "university" => "Academy",
        "estate" => "Manor",
        _ => return KINDS.iter().find(|k| k.to_lowercase() == word).copied(),
    })
}

/// The floor a kind is come into by, among its `Plan::floors`.
pub fn ground_floor(kind: &str) -> usize {
    match kind_of(kind) {
        "Temple" | "Farm" | "Tomb" | "Ruin" | "Lair" | "Relic" | "Plague grave" | "Battlefield" => 0,
        _ => 1,
    }
}

// ---- ground, by its place in `FLOORS` ----

const OUTSIDE: u8 = 0;
const WALL: u8 = 1;
const WATER: u8 = 2;
const STONE: u8 = 3;
const WOOD: u8 = 4;
const EARTH: u8 = 5;
const CAVE: u8 = 6;
const YARD: u8 = 7;
const GARDEN: u8 = 8;
const DOOR: u8 = 9;
const STAIRS: u8 = 10;
const RUBBLE: u8 = 11;
const PIT: u8 = 12;
const SECRET: u8 = 13;

fn walkable(ground: u8) -> bool {
    ground >= STONE
}

/// A floor that is no room's: a street, a passage cut through rock.
const PATH: u16 = u16::MAX;

// ---- what rooms there are ----

/// Leads on to other rooms.
const T: u16 = 1;
/// Wants an outer wall, for its chimney, its drain or its light.
const O: u16 = 2;
/// Faces whoever comes in.
const F: u16 = 4;
const B: u16 = 8;
/// Has no walls of its own.
const OPEN: u16 = 16;
const PILLARS: u16 = 32;
/// Found only by a secret door.
const H: u16 = 64;
/// Under the sky.
const SKY: u16 = 128;
const WELL: u16 = 256;
const POOL: u16 = 512;

struct Sort {
    key: &'static str,
    ground: u8,
    flags: u16,
    /// The rooms it is entered from, best first.
    by: &'static [&'static str],
    says: &'static [&'static str],
}

impl Sort {
    fn is(&self, flag: u16) -> bool {
        self.flags & flag != 0
    }
}

const fn s(
    key: &'static str,
    ground: u8,
    flags: u16,
    by: &'static [&'static str],
    says: &'static [&'static str],
) -> Sort {
    Sort { key, ground, flags, by, says }
}

fn sort(key: &str) -> &'static Sort {
    SORTS.iter().find(|s| s.key == key).unwrap_or(&SORTS[0])
}

/// How odd a door from one room to another would be.
fn oddness(from: &Sort, to: &Sort) -> f64 {
    let listed = |a: &Sort, b: &Sort| b.by.iter().position(|k| *k == a.key).map(|i| 1.0 + 0.3 * i as f64);
    if let Some(c) = listed(from, to) {
        return if from.is(T) { c } else { c + 3.0 };
    }
    let outdoors = if from.is(SKY) && !to.is(T) { 6.0 } else { 0.0 };
    match (from.is(T), to.is(T)) {
        (true, _) if listed(to, from).is_some() => 1.6,
        (true, true) => 4.0 + outdoors,
        (true, false) => 5.0 + outdoors,
        _ => 14.0 + outdoors,
    }
}

// ---- rectangles, and a block of rooms cut out of one ----

/// Columns and rows, both ends in.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    c0: i32,
    r0: i32,
    c1: i32,
    r1: i32,
}

fn rect(c0: i32, r0: i32, w: i32, h: i32) -> Rect {
    Rect { c0, r0, c1: c0 + w - 1, r1: r0 + h - 1 }
}

impl Rect {
    fn w(&self) -> i32 {
        self.c1 - self.c0 + 1
    }

    fn h(&self) -> i32 {
        self.r1 - self.r0 + 1
    }

    fn area(&self) -> f64 {
        f64::from(self.w() * self.h())
    }

    fn grow(&self, by: i32) -> Rect {
        Rect { c0: self.c0 - by, r0: self.r0 - by, c1: self.c1 + by, r1: self.r1 + by }
    }

    fn holds(&self, (c, r): (i32, i32)) -> bool {
        (self.c0..=self.c1).contains(&c) && (self.r0..=self.r1).contains(&r)
    }

    fn meets(&self, o: &Rect) -> bool {
        self.c0 <= o.c1 && o.c0 <= self.c1 && self.r0 <= o.r1 && o.r0 <= self.r1
    }

    fn middle(&self) -> (i32, i32) {
        ((self.c0 + self.c1) / 2, (self.r0 + self.r1) / 2)
    }

    /// Whether a door fits in the wall between the two.
    fn beside(&self, o: &Rect) -> bool {
        let rows = self.r1.min(o.r1) - self.r0.max(o.r0);
        let cols = self.c1.min(o.c1) - self.c0.max(o.c0);
        ((self.c1 + 2 == o.c0 || o.c1 + 2 == self.c0) && rows >= 1)
            || ((self.r1 + 2 == o.r0 || o.r1 + 2 == self.r0) && cols >= 1)
    }

    fn tiles(self) -> impl Iterator<Item = (i32, i32)> {
        (self.r0..=self.r1).flat_map(move |r| (self.c0..=self.c1).map(move |c| (c, r)))
    }
}

/// Which side of a block the way in is on.
#[derive(Clone, Copy, PartialEq)]
enum Side {
    South,
    East,
    West,
    North,
}

type Want = (&'static Sort, f64);

/// Cuts a rectangle in two again and again until each room has a piece about as large as it asks; false where one won't fit.
fn slice(r: Rect, wants: &mut [Want], d: &mut Dice, out: &mut Vec<(Rect, &'static Sort)>) -> bool {
    if let [one] = wants {
        out.push((r, one.0));
        return r.w() >= 2 && r.h() >= 2;
    }
    let all: f64 = wants.iter().map(|w| w.1).sum();
    let goal = all * d.between(0.25, 0.75);
    let (mut sum, mut k) = (0.0, 0);
    while k + 1 < wants.len() && (k == 0 || sum + wants[k].1 * 0.5 < goal) {
        sum += wants[k].1;
        k += 1;
    }
    let (one, two) = wants.split_at_mut(k);
    let wide = f64::from(r.w()) > f64::from(r.h()) * ROW;
    let across = if d.chance(0.85) { wide } else { !wide };
    let long = if across { r.w() } else { r.h() };
    if long < 5 {
        return false;
    }
    let (first, second, share) = if d.chance(0.5) { (one, two, sum / all) } else { (two, one, 1.0 - sum / all) };
    let cut = ((f64::from(long - 1) * share).round() as i32).clamp(2, long - 3);
    let (mut a, mut b) = (r, r);
    if across {
        a.c1 = r.c0 + cut - 1;
        b.c0 = r.c0 + cut + 1;
    } else {
        a.r1 = r.r0 + cut - 1;
        b.r0 = r.r0 + cut + 1;
    }
    slice(a, first, d, out) && slice(b, second, d, out)
}

/// Rooms along both sides of a passage down the middle.
fn strip(r: Rect, wants: &mut Vec<Want>, passage: &'static Sort, d: &mut Dice) -> Option<Vec<(Rect, &'static Sort)>> {
    let lying = f64::from(r.w()) >= f64::from(r.h()) * ROW;
    let turn = |r: Rect| if lying { r } else { Rect { c0: r.r0, r0: r.c0, c1: r.r1, r1: r.c1 } };
    let r = turn(r);
    let band = if r.h() >= 10 { 1 } else { 0 };
    let mid = (r.r0 + r.r1) / 2;
    let mut out = vec![(turn(Rect { r0: mid, r1: mid + band, ..r }), passage)];
    let sides = [Rect { r1: mid - 2, ..r }, Rect { r0: mid + band + 2, ..r }];
    let half: f64 = wants.iter().map(|w| w.1).sum::<f64>() / 2.0;
    let mut sum = 0.0;
    let k = wants.iter().take_while(|w| {
        sum += w.1;
        sum - w.1 * 0.5 < half
    });
    let k = k.count().clamp(1, wants.len().max(2) - 1);
    if wants.len() < 2 || sides.iter().any(|s| s.h() < 2) {
        return None;
    }
    let (one, two) = wants.split_at_mut(k);
    for (side, group) in sides.iter().zip([one, two]) {
        let all: f64 = group.iter().map(|w| w.1).sum();
        let free = side.w() - (group.len() as i32 - 1);
        if free < 2 * group.len() as i32 {
            return None;
        }
        let (mut at, mut spent) = (side.c0, 0.0);
        for (i, want) in group.iter().enumerate() {
            spent += want.1;
            let left = (group.len() - 1 - i) as i32;
            let end = side.c0 + (f64::from(free) * spent / all).round() as i32 + i as i32 - 1;
            let end = if left == 0 { side.c1 } else { end.clamp(at + 1, side.c1 - 3 * left) };
            out.push((turn(Rect { c0: at, c1: end, ..*side }), want.0));
            at = end + 2;
        }
    }
    d.roll();
    Some(out)
}

/// How far a layout is from what its rooms ask, 0 the best.
fn faults(rooms: &[(Rect, &'static Sort)], wants: &[Want], all: Rect, front: Side, wells: &[(i32, i32)]) -> f64 {
    let mut bad = 0.0;
    let fair = rooms.iter().map(|r| r.0.area()).sum::<f64>() / wants.iter().map(|w| w.1).sum::<f64>().max(1.0);
    let touches = |r: &Rect, side: Side| match side {
        Side::South => r.r1 == all.r1,
        Side::North => r.r0 == all.r0,
        Side::East => r.c1 == all.c1,
        Side::West => r.c0 == all.c0,
    };
    let behind = match front {
        Side::South => Side::North,
        Side::North => Side::South,
        Side::East => Side::West,
        Side::West => Side::East,
    };
    for (r, sort) in rooms {
        let long = (f64::from(r.w()) / (f64::from(r.h()) * ROW)).max(f64::from(r.h()) * ROW / f64::from(r.w()));
        if let Some(w) = wants.iter().find(|w| std::ptr::eq(w.0, *sort)) {
            let size = r.area() / (w.1 * fair);
            bad += 2.0 * (long - 1.7).max(0.0) + 1.5 * (size.max(1.0 / size.max(0.01)) - 1.3).max(0.0);
        }
        if sort.is(F) && !touches(r, front) {
            bad += 14.0;
        }
        if sort.is(B) && !touches(r, behind) {
            bad += 3.0;
        }
        if sort.is(O) && ![Side::South, Side::North, Side::East, Side::West].iter().any(|s| touches(r, *s)) {
            bad += 6.0;
        }
    }
    for at in wells {
        bad += match rooms.iter().find(|r| r.0.holds(*at)) {
            Some((_, sort)) if sort.is(T) => 0.0,
            Some(_) => 18.0,
            None => 60.0,
        };
    }
    // The doors it would have, from the way in or the stairs.
    let faced = rooms.iter().any(|r| r.1.is(F));
    let first = |r: &(Rect, &Sort)| if faced { r.1.is(F) } else { wells.iter().any(|w| r.0.holds(*w)) };
    let mut inside: Vec<bool> = rooms.iter().map(first).collect();
    if !inside.contains(&true) {
        inside[0] = true;
    }
    loop {
        let mut best: Option<(f64, usize)> = None;
        for (i, a) in rooms.iter().enumerate().filter(|(i, a)| inside[*i] && !a.1.is(H)) {
            for (j, b) in rooms.iter().enumerate().filter(|(j, _)| !inside[*j]) {
                if a.0.beside(&b.0) {
                    let c = oddness(a.1, b.1);
                    if best.is_none_or(|x| c < x.0) && i != j {
                        best = Some((c, j));
                    }
                }
            }
        }
        let Some((c, j)) = best else { break };
        inside[j] = true;
        bad += 2.0 * (c - 1.0);
    }
    bad + 40.0 * inside.iter().filter(|i| !**i).count() as f64
}

/// The best of many cuts.
fn cut(
    r: Rect,
    wants: &[Want],
    front: Side,
    wells: &[(i32, i32)],
    along: Option<&'static Sort>,
    d: &mut Dice,
) -> Vec<(Rect, &'static Sort)> {
    let mut wants = wants.to_vec();
    // Later rooms are the ones to do without in a small place.
    while wants.len() > 1 && wants.iter().map(|w| w.1).sum::<f64>() * 0.62 > r.area() - 2.5 * wants.len() as f64 {
        wants.pop();
    }
    while !wants.is_empty() {
        let mut best: Option<(f64, Vec<(Rect, &'static Sort)>)> = None;
        for _ in 0..200 {
            let mut order = wants.clone();
            for i in (1..order.len()).rev() {
                order.swap(i, d.below(i + 1));
            }
            let made = match along {
                Some(passage) => strip(r, &mut order, passage, d),
                None => {
                    let mut out = Vec::with_capacity(order.len());
                    slice(r, &mut order, d, &mut out).then_some(out)
                }
            };
            let Some(made) = made else { continue };
            let bad = faults(&made, &wants, r, front, wells);
            if best.as_ref().is_none_or(|b| bad < b.0) {
                best = Some((bad, made));
            }
        }
        match best {
            Some((bad, rooms)) if bad < if along.is_some() { 200.0 } else { 55.0 } || wants.len() == 1 => return rooms,
            _ if along.is_some() && wants.len() <= 3 => return cut(r, &wants, front, wells, None, d),
            _ => drop(wants.pop()),
        }
    }
    Vec::new()
}

// ---- the place being made ----

struct Level {
    ground: Vec<u8>,
    /// Its room, 1 the first; 0 for none, or `PATH`.
    room: Vec<u16>,
}

struct Room {
    sort: &'static Sort,
    name: String,
    level: usize,
    built: u32,
    fallen: Option<u32>,
    /// Steps from the way in.
    deep: u32,
}

/// A door that is shut, and the room where the key to it is, or whatever does for one.
#[derive(Clone, Copy, Debug)]
struct Lock {
    level: usize,
    door: usize,
    behind: u16,
    key: u16,
}

/// Every floor of a place at once, as each has to fit the next.
struct Draft<'a> {
    site: &'a Site,
    kind: &'static str,
    g: Grid,
    names: Vec<&'static str>,
    levels: Vec<Level>,
    rooms: Vec<Room>,
    /// The upper of the two floors a stair joins, and its tile on both.
    stairs: Vec<(usize, usize)>,
    dice: Dice,
    seed: u32,
    ground: usize,
    /// The tile outside the way in.
    start: usize,
    way_in: usize,
    grand: f64,
    tile_km: f64,
    since: u32,
    /// The year it was given up, or the last there is.
    end: u32,
    fell: Option<u32>,
    now: u32,
    /// Tiles no building may be put on, before a tower's door.
    kept: HashSet<usize>,
    log: Vec<(u32, u16, String)>,
    locks: Vec<Lock>,
}

impl<'a> Draft<'a> {
    fn size(&mut self, cols: i32, rows: i32, floors: &[&'static str]) {
        self.g = Grid { cols: cols.clamp(16, 96) as usize, rows: rows.clamp(14, 72) as usize };
        let n = self.g.len();
        self.names = floors.to_vec();
        self.levels = floors.iter().map(|_| Level { ground: vec![OUTSIDE; n], room: vec![0; n] }).collect();
    }

    fn cols(&self) -> i32 {
        self.g.cols as i32
    }

    fn rows(&self) -> i32 {
        self.g.rows as i32
    }

    /// A year a share of the way from its building to its end, or to two hundred years on.
    fn year(&self, share: f64) -> u32 {
        (self.since + (share * 200.0) as u32).min(self.end)
    }

    fn add(&mut self, level: usize, key: &str, built: u32) -> u16 {
        let sort = sort(key);
        self.rooms.push(Room { sort, name: key.into(), level, built, fallen: None, deep: u32::MAX });
        self.rooms.len() as u16
    }

    fn of(&self, id: u16) -> &Room {
        &self.rooms[id as usize - 1]
    }

    fn find(&self, level: usize, key: &str) -> Option<u16> {
        self.rooms.iter().position(|r| r.level == level && r.sort.key == key).map(|i| i as u16 + 1)
    }

    fn spots(&self, tiles: impl IntoIterator<Item = (i32, i32)>) -> Vec<usize> {
        tiles.into_iter().filter_map(|(c, r)| self.g.tile(c, r)).filter(|t| !self.g.on_edge(*t)).collect()
    }

    fn solid(&mut self, level: usize, tiles: &[usize]) {
        for t in tiles {
            self.levels[level].ground[*t] = WALL;
            self.levels[level].room[*t] = 0;
        }
    }

    fn stamp(&mut self, level: usize, id: u16, tiles: &[usize]) {
        let ground = if id == PATH { CAVE } else { self.of(id).sort.ground };
        for t in tiles {
            self.levels[level].ground[*t] = ground;
            self.levels[level].room[*t] = id;
        }
    }

    fn put(&mut self, level: usize, key: &str, r: Rect, built: u32) -> u16 {
        let id = self.add(level, key, built);
        self.put_as(level, id, r);
        id
    }

    fn put_as(&mut self, level: usize, id: u16, r: Rect) {
        let (outer, inner) = (self.spots(r.grow(1).tiles()), self.spots(r.tiles()));
        self.solid(level, &outer);
        self.stamp(level, id, &inner);
        let sort = self.of(id).sort;
        if sort.is(PILLARS) && r.w().min(r.h()) >= 5 && r.w().max(r.h()) >= 7 {
            let step = |lo: i32, hi: i32, by: i32| {
                let spare = (hi - lo) % by;
                (lo + spare / 2..=hi).step_by(by as usize).collect::<Vec<_>>()
            };
            let deep = if r.w().min(r.h()) >= 9 { 2 } else { 1 };
            let at: Vec<(i32, i32)> = if r.w() >= r.h() {
                step(r.c0 + 2, r.c1 - 2, 3).into_iter().flat_map(|c| [(c, r.r0 + deep), (c, r.r1 - deep)]).collect()
            } else {
                step(r.r0 + 2, r.r1 - 2, 2).into_iter().flat_map(|w| [(r.c0 + deep, w), (r.c1 - deep, w)]).collect()
            };
            for t in self.spots(at) {
                self.sink(level, id, t, 0, WALL);
            }
        }
        let (c, w) = r.middle();
        if let Some(t) = self.g.tile(c, w) {
            if sort.is(WELL) {
                self.sink(level, id, t, 0, WATER);
            }
            if sort.is(POOL) {
                let reach = ((r.w().min(r.h()) - 3) / 2).max(0) as usize;
                (0..=reach.min(3)).rev().any(|n| self.sink(level, id, t, n, WATER));
            }
        }
    }

    fn disc(&mut self, level: usize, key: &str, tile: usize, reach: usize, built: u32) -> u16 {
        let id = self.add(level, key, built);
        let ring = self.g.within(tile, reach + 1);
        self.solid(level, &ring);
        let inner = self.g.within(tile, reach);
        self.stamp(level, id, &inner);
        if self.of(id).sort.is(POOL) {
            (0..reach).rev().any(|n| self.sink(level, id, tile, n, WATER));
        }
        id
    }

    /// Something not to be walked on in the middle of a room, only where there is a way all round it.
    fn sink(&mut self, level: usize, id: u16, tile: usize, reach: usize, ground: u8) -> bool {
        let l = &self.levels[level];
        let round = self.g.within(tile, reach + 1);
        let whole = round.len() == 1 + 3 * (reach + 1) * (reach + 2);
        if !whole || round.iter().any(|t| l.room[*t] != id || !walkable(l.ground[*t]) || l.ground[*t] == STAIRS) {
            return false;
        }
        for t in self.g.within(tile, reach) {
            self.levels[level].ground[t] = ground;
        }
        true
    }

    /// Rooms cut out of a rectangle; their numbers.
    fn block(
        &mut self,
        level: usize,
        r: Rect,
        wants: &[(&str, f64)],
        front: Side,
        wells: &[(i32, i32)],
        built: u32,
    ) -> Vec<u16> {
        self.block_along(level, r, wants, front, wells, built, None)
    }

    #[allow(clippy::too_many_arguments)]
    fn block_along(
        &mut self,
        level: usize,
        r: Rect,
        wants: &[(&str, f64)],
        front: Side,
        wells: &[(i32, i32)],
        built: u32,
        along: Option<&str>,
    ) -> Vec<u16> {
        let wants: Vec<Want> = wants.iter().map(|w| (sort(w.0), w.1)).collect();
        let made = cut(r, &wants, front, wells, along.map(sort), &mut self.dice);
        made.into_iter().map(|(r, sort)| self.put(level, sort.key, r, built)).collect()
    }

    /// Where a stair goes in a block so that a passage down its middle has it too.
    fn stairwell(&mut self, r: Rect) -> (i32, i32) {
        let (c, w) = r.middle();
        let share = self.dice.between(0.2, 0.8);
        if f64::from(r.w()) >= f64::from(r.h()) * ROW {
            (r.c0 + (share * f64::from(r.w())) as i32, w)
        } else {
            (c, r.r0 + (share * f64::from(r.h())) as i32)
        }
    }

    fn stair(&mut self, upper: usize, at: (i32, i32)) -> bool {
        let Some(t) = self.g.tile(at.0, at.1).filter(|_| upper + 1 < self.levels.len()) else { return false };
        let held = |l: &Level| l.room[t] != 0 && l.room[t] != PATH && !matches!(l.ground[t], DOOR | SECRET);
        if !held(&self.levels[upper]) || !held(&self.levels[upper + 1]) || self.stairs.contains(&(upper, t)) {
            return false;
        }
        self.levels[upper].ground[t] = STAIRS;
        self.levels[upper + 1].ground[t] = STAIRS;
        self.stairs.push((upper, t));
        true
    }

    /// Walls round every floor that has none, but for those under the sky.
    fn walls(&mut self, level: usize) {
        let below = level > self.ground || matches!(self.kind, "Tomb" | "Lair" | "Relic");
        for t in 0..self.g.len() {
            let l = &self.levels[level];
            if l.room[t] != 0 || l.ground[t] != OUTSIDE {
                continue;
            }
            let shut = |id: u16| if id == PATH { below } else { id != 0 && !self.of(id).sort.is(OPEN) };
            if self.g.around(t).any(|n| shut(l.room[n])) {
                self.levels[level].ground[t] = WALL;
            }
        }
    }

    fn doors(&self, level: usize) -> BTreeMap<(u16, u16), (Vec<usize>, Vec<usize>)> {
        let l = &self.levels[level];
        let mut out: BTreeMap<(u16, u16), (Vec<usize>, Vec<usize>)> = BTreeMap::new();
        for t in (0..self.g.len()).filter(|t| l.ground[*t] == WALL && !self.g.on_edge(*t)) {
            let mut near = [0u16; 6];
            let mut taken = false;
            for (i, n) in self.g.around(t).enumerate() {
                taken |= matches!(l.ground[n], DOOR | SECRET);
                near[i] = if walkable(l.ground[n]) && l.room[n] != PATH { l.room[n] } else { 0 };
            }
            if taken {
                continue;
            }
            for i in 0..3 {
                let (a, b) = (near[i].min(near[i + 3]), near[i].max(near[i + 3]));
                if a == 0 || a == b {
                    continue;
                }
                let spots = out.entry((a, b)).or_default();
                let clean = near.iter().all(|r| *r == 0 || *r == a || *r == b);
                let list = if clean { &mut spots.0 } else { &mut spots.1 };
                if list.last() != Some(&t) {
                    list.push(t);
                }
            }
        }
        out
    }

    /// A door in the wall between two rooms, near the middle of it.
    fn door(&mut self, level: usize, spots: &(Vec<usize>, Vec<usize>), ground: u8) -> bool {
        let share = self.dice.between(0.35, 0.65);
        let lists = if ground == SECRET { [&spots.0, &spots.0] } else { [&spots.0, &spots.1] };
        for list in lists {
            let at = (share * list.len() as f64) as usize;
            let mut order: Vec<usize> = (0..list.len()).collect();
            order.sort_by_key(|i| i.abs_diff(at));
            for i in order {
                let l = &self.levels[level];
                if self.g.around(list[i]).all(|n| !matches!(l.ground[n], DOOR | SECRET)) {
                    self.levels[level].ground[list[i]] = ground;
                    return true;
                }
            }
        }
        false
    }

    /// Doors from the rooms given to every other they can reach, the least odd first, and a few more to walk round by.
    fn connect(&mut self, level: usize, roots: &[u16]) {
        let spots = self.doors(level);
        let mut inside = vec![false; self.rooms.len() + 1];
        roots.iter().for_each(|r| inside[*r as usize] = true);
        // Rooms open to each other need no door.
        let l = &self.levels[level];
        let mut open: HashSet<(u16, u16)> = HashSet::new();
        for t in (0..self.g.len()).filter(|t| l.room[*t] != 0 && l.room[*t] != PATH) {
            for n in self.g.around(t).filter(|n| l.room[*n] > l.room[t] && l.room[*n] != PATH) {
                open.insert((l.room[t], l.room[n]));
            }
        }
        let mut open: Vec<(u16, u16)> = open.into_iter().collect();
        open.sort_unstable();
        let mut joined: HashSet<(u16, u16)> = open.iter().copied().collect();
        let mut dead: HashSet<(u16, u16)> = HashSet::new();
        for hidden in [false, true] {
            loop {
                let spread = open.iter().find(|(a, b)| inside[*a as usize] != inside[*b as usize]);
                if let Some((a, b)) = spread {
                    (inside[*a as usize], inside[*b as usize]) = (true, true);
                    continue;
                }
                let mut best: Option<(f64, (u16, u16), u16)> = None;
                for pair in spots.keys().filter(|p| !dead.contains(p)) {
                    let (a, b) = *pair;
                    let (from, to) = match (inside[a as usize], inside[b as usize]) {
                        (true, false) => (a, b),
                        (false, true) => (b, a),
                        _ => continue,
                    };
                    let (x, y) = (self.of(from).sort, self.of(to).sort);
                    if (y.is(H) || x.is(H)) && !hidden {
                        continue;
                    }
                    let c = oddness(x, y);
                    if best.is_none_or(|v| c < v.0) {
                        best = Some((c, *pair, to));
                    }
                }
                let Some((_, pair, to)) = best else { break };
                let both = self.of(pair.0).sort.is(H) && self.of(pair.1).sort.is(H);
                let ground = if hidden && !both { SECRET } else { DOOR };
                if self.door(level, &spots[&pair], ground) {
                    inside[to as usize] = true;
                    joined.insert(pair);
                } else {
                    dead.insert(pair);
                }
            }
        }
        for (pair, at) in &spots {
            let (x, y) = (self.of(pair.0).sort, self.of(pair.1).sort);
            if joined.contains(pair) || x.is(H) || y.is(H) || !x.is(T) || !y.is(T) {
                continue;
            }
            let listed = x.by.contains(&y.key) || y.by.contains(&x.key);
            if self.dice.chance(if listed { 0.85 } else { 0.12 }) && inside[pair.0 as usize] {
                self.door(level, &(at.0.clone(), Vec::new()), DOOR);
            }
        }
    }

    /// The way in from the south, and the path to it from the foot of the map.
    fn entry(&mut self, room: u16, door: bool) {
        let level = self.ground;
        let l = &self.levels[level];
        let free = |t: usize| l.ground[t] == OUTSIDE || l.room[t] == PATH;
        let mut spots: Vec<(usize, usize)> = Vec::new();
        for t in (0..self.g.len()).filter(|t| l.ground[*t] == WALL && !self.g.on_edge(*t)) {
            let near: Vec<usize> = self.g.around(t).collect();
            if (l.room[near[1]] == room || l.room[near[2]] == room) && (free(near[4]) || free(near[5])) {
                spots.push((self.g.at(t).1, t));
            }
        }
        let ends = |t: usize| l.room[t] == room && self.g.around(t).any(|n| l.ground[n] == OUTSIDE);
        if self.of(room).sort.is(OPEN) && (0..self.g.len()).any(ends) {
            // Open ground is walked onto anywhere, so from the foot of it, near the middle.
            let half = self.g.cols / 2;
            let foot = (0..self.g.len()).filter(|t| l.room[*t] == room && walkable(l.ground[*t])).max_by_key(|t| {
                let (c, r) = self.g.at(*t);
                (3 * r as i32 - c.abs_diff(half) as i32, Reverse(*t))
            });
            self.way_in = foot.unwrap_or(0);
            self.start = self.way_in;
            self.trail(self.way_in);
            return;
        }
        let low = spots.iter().map(|s| s.0).max().unwrap_or(0);
        let sky = self.of(room).sort.is(SKY);
        spots.retain(|s| if sky { s.0 + 2 >= low } else { s.0 == low });
        if sky {
            // A gate in a ragged fence is as near the middle as the fence allows.
            spots.sort_by_key(|s| self.g.at(s.1).0.abs_diff(self.g.cols / 2));
            spots.truncate(1);
        }
        let Some(&(_, t)) = spots.get(spots.len() / 2) else {
            self.start = l.room.iter().position(|r| *r == room).unwrap_or(0);
            self.way_in = self.start;
            return;
        };
        self.levels[level].ground[t] = if door { DOOR } else { STONE };
        self.levels[level].room[t] = PATH;
        (self.start, self.way_in) = (t, t);
        self.trail(t);
    }

    /// The path from a tile down to the street or the foot of the map, where whoever comes in starts.
    fn trail(&mut self, from: usize) {
        let level = self.ground;
        let street = self.levels[level].room.iter().skip(self.g.len() - self.g.cols).any(|r| *r == PATH);
        let (c, r) = self.g.at(from);
        for r in r + 1..self.g.rows {
            let t = r * self.g.cols + c;
            if self.levels[level].room[t] == PATH {
                self.start = t;
                break;
            }
            if self.levels[level].room[t] == 0 {
                self.levels[level].room[t] = PATH;
                self.levels[level].ground[t] = if street { YARD } else { EARTH };
                self.start = t;
            }
        }
    }

    /// Paving along the foot of the map, for a place in a town.
    fn street(&mut self) {
        let (rows, level) = (self.rows(), self.ground);
        for (c, r) in (Rect { c0: 0, r0: rows - 3, c1: self.cols() - 1, r1: rows - 1 }).tiles() {
            if let Some(t) = self.g.tile(c, r) {
                self.levels[level].ground[t] = YARD;
                self.levels[level].room[t] = PATH;
            }
        }
    }

    /// Clears up a yard that buildings were put in: what is too narrow to stand in goes, and a part they cut off from the rest is
    /// a room of its own where it is large enough for one.
    fn tidy(&mut self, level: usize, id: u16, cut_off: &[&str]) {
        let mine = |l: &Level, t: usize| l.room[t] == id && walkable(l.ground[t]);
        let l = &self.levels[level];
        let mut keep = vec![false; self.g.len()];
        for t in (0..self.g.len()).filter(|t| mine(l, *t) && !self.g.on_edge(*t)) {
            let near: Vec<usize> = self.g.around(t).collect();
            keep[t] = (0..6).any(|i| mine(l, near[i]) && mine(l, near[(i + 1) % 6]));
        }
        let mut seen = vec![false; self.g.len()];
        let mut parts: Vec<Vec<usize>> = Vec::new();
        for t in 0..self.g.len() {
            if !keep[t] || seen[t] {
                continue;
            }
            seen[t] = true;
            let mut body = vec![t];
            let mut i = 0;
            while i < body.len() {
                for n in self.g.around(body[i]) {
                    if keep[n] && !std::mem::replace(&mut seen[n], true) {
                        body.push(n);
                    }
                }
                i += 1;
            }
            parts.push(body);
        }
        parts.sort_by_key(|b| Reverse(b.len()));
        let (sort, built) = (self.of(id).sort, self.of(id).built);
        let gone = if sort.is(OPEN) && level == self.ground && self.kind != "Farm" { OUTSIDE } else { WALL };
        let main: HashSet<usize> = parts.first().into_iter().flatten().copied().collect();
        for t in 0..self.g.len() {
            if self.levels[level].room[t] == id && !main.contains(&t) {
                self.levels[level].room[t] = 0;
                self.levels[level].ground[t] = gone;
            }
        }
        for (i, body) in parts.iter().enumerate().skip(1) {
            if body.len() >= 8 && !cut_off.is_empty() {
                let nook = self.add(level, cut_off[(i - 1) % cut_off.len()], built);
                self.stamp(level, nook, body);
            }
        }
    }

    /// The best place in a yard for a building this large: near a point, its back to a wall.
    fn fit(&self, level: usize, yard: u16, (w, h): (i32, i32), near: (f64, f64), lean: f64) -> Option<Rect> {
        let (cols, rows) = (self.g.cols, self.g.rows);
        let l = &self.levels[level];
        // Sums of free and of walled tiles above and left of each corner.
        let mut free = vec![0i32; (cols + 1) * (rows + 1)];
        let mut wall = free.clone();
        for r in 0..rows {
            for c in 0..cols {
                let t = r * cols + c;
                let at = (r + 1) * (cols + 1) + c + 1;
                let sum = |of: &[i32], v: bool| of[at - 1] + of[at - cols - 1] - of[at - cols - 2] + i32::from(v);
                free[at] = sum(&free, l.room[t] == yard && walkable(l.ground[t]) && !self.kept.contains(&t));
                wall[at] = sum(&wall, l.ground[t] == WALL);
            }
        }
        let count = |of: &[i32], b: Rect| {
            let at =
                |c: i32, r: i32| of[(r.clamp(0, rows as i32) as usize) * (cols + 1) + c.clamp(0, cols as i32) as usize];
            at(b.c1 + 1, b.r1 + 1) - at(b.c0, b.r1 + 1) - at(b.c1 + 1, b.r0) + at(b.c0, b.r0)
        };
        let mut best: Option<(f64, Rect)> = None;
        for r0 in 1..rows as i32 - h - 1 {
            for c0 in 1..cols as i32 - w - 1 {
                let b = rect(c0, r0, w, h);
                if count(&free, b) < w * h {
                    continue;
                }
                let round = b.grow(1);
                // All of its own walls are in the yard or on a wall there already.
                if count(&free, round) + count(&wall, round) < round.w() * round.h() - 2 {
                    continue;
                }
                let (x, y) = b.middle();
                let (dx, dy) = (f64::from(x) - near.0, (f64::from(y) - near.1) * ROW);
                let far = (dx * dx + dy * dy).sqrt() - lean * f64::from(count(&wall, round));
                if best.is_none_or(|v| far < v.0) {
                    best = Some((far, b));
                }
            }
        }
        best.map(|b| b.1)
    }

    /// Cuts a passage through rock from one room to another, or to a tile; its tiles, the doors at its ends left out.
    fn dig(&mut self, level: usize, from: u16, to: Result<u16, usize>, how: Dig) -> Option<Vec<usize>> {
        let g = self.g;
        let l = &self.levels[level];
        let is_room = |t: usize| l.room[t] != 0 && l.room[t] != PATH;
        // Whose wall each tile is, where it is one room's and rock lies past it; and whether it touches a room or a passage.
        let mut ends = vec![0u16; g.len()];
        let mut by_room = vec![false; g.len()];
        let mut by_path = vec![false; g.len()];
        for t in (0..g.len()).filter(|t| l.room[*t] != 0 || matches!(l.ground[*t], DOOR | SECRET)) {
            let by = if is_room(t) { &mut by_room } else { &mut by_path };
            g.around(t).for_each(|n| by[n] = true);
        }
        for t in (0..g.len()).filter(|t| by_room[*t] && l.room[*t] == 0 && !g.on_edge(*t)) {
            let near = ring(g, t);
            let owner = near.iter().map(|n| l.room[*n]).find(|r| *r != 0 && *r != PATH).unwrap_or(0);
            let one = near.iter().all(|n| !is_room(*n) || l.room[*n] == owner);
            let past = (0..6).any(|i| is_room(near[i]) && walkable(l.ground[near[i]]) && !is_room(near[(i + 3) % 6]));
            if one && past {
                ends[t] = owner;
            }
        }
        let door = |t: usize| matches!(l.ground[t], DOOR | SECRET);
        let mut cost = vec![f64::INFINITY; g.len()];
        let mut came = vec![usize::MAX; g.len()];
        let mut heap = BinaryHeap::new();
        for t in 0..g.len() {
            if ends[t] == from && l.ground[t] != SECRET && !(how.apart && door(t)) {
                let c = if door(t) { 1.0 } else { 3.0 + if by_path[t] { 6.0 } else { 0.0 } };
                cost[t] = c;
                heap.push(Reverse(((c * 1e4) as u64, t)));
            }
        }
        let mut last = None;
        while let Some(Reverse((c, t))) = heap.pop() {
            if (cost[t] * 1e4) as u64 != c {
                continue;
            }
            let there = match to {
                Ok(room) => ends[t] == room,
                Err(tile) => t == tile,
            };
            if there {
                last = Some(t);
                break;
            }
            let near = ring(g, t);
            for (i, n) in near.into_iter().enumerate() {
                let (c, r) = g.at(n);
                if c < 2 || r < 2 || c + 2 >= g.cols || r + 2 >= g.rows || is_room(n) {
                    continue;
                }
                let path = l.room[n] == PATH;
                let beside_path = by_path[n];
                if how.apart && (path || beside_path) {
                    continue;
                }
                let goal = to == Ok(ends[n]) && ends[n] != 0;
                if by_room[n] && !goal {
                    continue;
                }
                if goal && how.apart && door(n) {
                    continue;
                }
                let turned = came[t] != usize::MAX && near[(i + 3) % 6] != came[t];
                let step = match () {
                    _ if goal && door(n) => 1.0,
                    _ if goal => 3.0,
                    _ if path => how.old,
                    _ if beside_path => 2.5,
                    _ => 1.0,
                } + if turned { 0.45 } else { 0.0 };
                let wind = match how.winding {
                    0.0 => 0.0,
                    winding => winding * (noise(self.seed, c as f64 * 0.3, r as f64 * 0.3, 2) + 1.0),
                };
                if cost[t] + step + wind < cost[n] - 1e-9 {
                    cost[n] = cost[t] + step + wind;
                    came[n] = t;
                    heap.push(Reverse(((cost[n] * 1e4) as u64, n)));
                }
            }
        }
        let mut way = vec![last?];
        while came[way[way.len() - 1]] != usize::MAX {
            way.push(came[way[way.len() - 1]]);
        }
        let first = way.pop()?;
        let to_room = to.is_ok() && !way.is_empty();
        let finish = if to_room { Some(way.remove(0)) } else { None };
        for t in &way {
            self.levels[level].room[*t] = PATH;
            self.levels[level].ground[*t] = how.floor;
        }
        for (t, ground) in [(Some(first), how.doors.0), (finish, how.doors.1)] {
            let Some(t) = t else { continue };
            if !matches!(self.levels[level].ground[t], DOOR | SECRET) {
                self.levels[level].ground[t] = ground;
                self.levels[level].room[t] = if matches!(ground, DOOR | SECRET) { 0 } else { PATH };
            }
        }
        Some(way)
    }

    /// Rooms set apart in the rock and joined by passages, with ways round as well as dead ends. Each is (what, tiles, how deep
    /// from 0 to 1).
    fn delve(&mut self, level: usize, bounds: Rect, wants: &[(&str, f64, f64)], floor: u8, built: u32) {
        let mut placed: Vec<(u16, Rect)> = Vec::new();
        for (i, r) in self.rooms.iter().enumerate().filter(|(_, r)| r.level == level && !r.sort.is(H)) {
            let id = i as u16 + 1;
            let mine = (0..self.g.len()).filter(|t| self.levels[level].room[*t] == id).map(|t| self.g.at(t));
            let b = mine.fold(rect(i32::MAX / 2, i32::MAX / 2, i32::MIN / 2, i32::MIN / 2), |b, (c, r)| Rect {
                c0: b.c0.min(c as i32),
                r0: b.r0.min(r as i32),
                c1: b.c1.max(c as i32),
                r1: b.r1.max(r as i32),
            });
            if b.w() > 0 && !r.name.is_empty() {
                placed.push((id, b));
            }
        }
        let hidden = |w: &&(&str, f64, f64)| sort(w.0).is(H);
        for want in wants.iter().filter(|w| !hidden(w)) {
            if let Some(b) = self.settle(level, bounds, want, &placed, None, floor, built) {
                placed.push(b);
            }
        }
        // The shortest passages that join them all, then some that needn't be there.
        let far = |a: &Rect, b: &Rect| {
            let ((ac, ar), (bc, br)) = (a.middle(), b.middle());
            let (x, y) = (f64::from(ac - bc), f64::from(ar - br) * ROW);
            (x * x + y * y).sqrt()
        };
        let mut inside = vec![false; placed.len()];
        let mut ways: Vec<(usize, usize)> = Vec::new();
        if !inside.is_empty() {
            inside[0] = true;
        }
        while let Some((_, a, b)) = (0..placed.len())
            .flat_map(|a| (0..placed.len()).map(move |b| (a, b)))
            .filter(|(a, b)| inside[*a] && !inside[*b])
            .map(|(a, b)| (far(&placed[a].1, &placed[b].1), a, b))
            .min_by(|x, y| x.0.total_cmp(&y.0))
        {
            inside[b] = true;
            ways.push((a, b));
        }
        let tree = ways.len();
        for a in 0..placed.len() {
            for b in a + 1..placed.len() {
                let d = far(&placed[a].1, &placed[b].1);
                let shorter = |c: usize| {
                    c != a && c != b && far(&placed[a].1, &placed[c].1).max(far(&placed[b].1, &placed[c].1)) < d * 0.9
                };
                if ways.contains(&(a, b)) || ways.contains(&(b, a)) || (0..placed.len()).any(shorter) {
                    continue;
                }
                if self.dice.chance(0.6) {
                    ways.push((a, b));
                }
            }
        }
        if ways.len() == tree && placed.len() > 3 {
            // One way round at the least, by the shortest there could be.
            let pairs = (0..placed.len()).flat_map(|a| (a + 1..placed.len()).map(move |b| (a, b)));
            let new = pairs.filter(|(a, b)| !ways.contains(&(*a, *b)) && !ways.contains(&(*b, *a)));
            let short = |p: &(usize, usize)| (far(&placed[p.0].1, &placed[p.1].1) * 100.0) as u64;
            ways.extend(new.min_by_key(short));
        }
        for (i, (a, b)) in ways.iter().enumerate() {
            let ends = [*a, *b].map(|x| {
                let sort = self.of(placed[x].0).sort;
                if sort.ground == CAVE || self.dice.chance(0.3) {
                    floor
                } else {
                    DOOR
                }
            });
            let how = Dig {
                doors: (ends[0], ends[1]),
                floor,
                old: if i < tree { 0.5 } else { 1.6 },
                winding: if floor == CAVE { 0.8 } else { 0.0 },
                apart: false,
            };
            self.dig(level, placed[*a].0, Ok(placed[*b].0), how);
        }
        for want in wants.iter().filter(hidden) {
            let by = sort(want.0).by.iter().find_map(|k| placed.iter().find(|p| self.of(p.0).sort.key == *k));
            let by = by.or(placed.last()).copied();
            let Some(by) = by else { continue };
            let Some(b) = self.settle(level, bounds, want, &placed, Some(by.1), floor, built) else { continue };
            let how = Dig { doors: (SECRET, DOOR), floor, old: 1.0, winding: 0.0, apart: true };
            self.dig(level, by.0, Ok(b.0), how);
            placed.push(b);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn settle(
        &mut self,
        level: usize,
        bounds: Rect,
        &(key, area, deep): &(&str, f64, f64),
        placed: &[(u16, Rect)],
        by: Option<Rect>,
        floor: u8,
        built: u32,
    ) -> Option<(u16, Rect)> {
        let mut best: Option<(f64, Rect, Option<usize>)> = None;
        for _ in 0..90 {
            let shape = self.dice.between(0.7, 1.7);
            let round = self.dice.chance(0.35);
            let reach = if area >= 32.0 {
                3
            } else if area >= 15.0 {
                2
            } else {
                1
            };
            let (w, h) = if round {
                (2 * reach + 1, 2 * reach + 1)
            } else {
                let w = (area * shape).sqrt().round().max(2.0);
                (w as i32, (area / w).round().max(2.0) as i32)
            };
            let (spare_c, spare_r) = (bounds.w() - w, bounds.h() - h);
            if spare_c < 1 || spare_r < 1 {
                continue;
            }
            let c = bounds.c0 + self.dice.below(spare_c as usize) as i32;
            let line = (1.0 - deep + self.dice.between(-0.18, 0.18)).clamp(0.0, 1.0);
            let r = match by {
                Some(_) => bounds.r0 + self.dice.below(spare_r as usize) as i32,
                None => bounds.r0 + (line * f64::from(spare_r)) as i32,
            };
            let b = rect(c, r, w, h);
            let gap = b.grow(3);
            let clear = !placed.iter().any(|p| p.1.meets(&gap));
            let solid = |t: usize| self.levels[level].room[t] == 0 && self.levels[level].ground[t] == OUTSIDE;
            if !clear || (by.is_some() && !self.spots(b.grow(2).tiles()).into_iter().all(solid)) {
                continue;
            }
            let (mc, mr) = b.middle();
            let near = |o: &Rect| {
                let (oc, or) = o.middle();
                f64::from((mc - oc).abs() + (mr - or).abs()) - f64::from(o.w() + o.h()) / 4.0
            };
            let far = match by {
                Some(o) => near(&o),
                None => placed.iter().map(|p| near(&p.1)).fold(f64::INFINITY, f64::min).min(99.0),
            };
            if best.is_none_or(|v| far < v.0) {
                best = Some((far, b, round.then_some(reach as usize)));
            }
        }
        let (_, b, reach) = best?;
        let (mc, mr) = b.middle();
        let id = match (reach, self.g.tile(mc, mr)) {
            (Some(reach), Some(t)) => self.disc(level, key, t, reach, built),
            _ => self.put(level, key, b, built),
        };
        if floor == CAVE && !matches!(self.of(id).sort.ground, WOOD) {
            self.crumble(level, id);
        }
        Some((id, b))
    }

    /// Takes the corners off a room cut in rough rock.
    fn crumble(&mut self, level: usize, id: u16) {
        let l = &self.levels[level];
        let lone = |t: &usize| l.room[*t] == id && self.g.around(*t).filter(|n| l.room[*n] == id).count() <= 3;
        let corners: Vec<usize> = (0..self.g.len()).filter(lone).collect();
        for t in corners {
            if self.dice.chance(0.6) {
                self.solid(level, &[t]);
            }
        }
    }

    // ---- time, and what it does ----

    /// Roofs fall in and walls come down, never so that a hidden room lies open.
    fn decay(&mut self, level: usize, share: f64, rooms: usize) {
        let Some(fell) = self.fell else { return };
        // Nine years let the rain in; six hundred leave little above the ground.
        let worn = (0.15 + f64::from(self.age()) / 140.0).min(1.25);
        let share = (share * worn).min(0.8);
        let rooms = (rooms as f64 * worn).round() as usize;
        if level < self.ground && self.age() > 150 {
            let kept: HashSet<u16> =
                self.stairs.iter().filter(|s| s.0 == level).map(|(l, t)| self.levels[*l].room[*t]).collect();
            for id in (1..=self.rooms.len() as u16)
                .filter(|i| self.of(*i).level == level && !kept.contains(i))
                .collect::<Vec<_>>()
            {
                if self.dice.chance(0.65) {
                    for t in 0..self.g.len() {
                        if self.levels[level].room[t] == id {
                            self.levels[level].room[t] = 0;
                            self.levels[level].ground[t] = OUTSIDE;
                        }
                    }
                }
            }
        }
        let stair_rooms: HashSet<u16> =
            self.stairs.iter().flat_map(|(u, t)| [self.levels[*u].room[*t], self.levels[u + 1].room[*t]]).collect();
        let mut can: Vec<u16> = (1..=self.rooms.len() as u16)
            .filter(|i| {
                let r = self.of(*i);
                r.level == level && !r.sort.is(H) && !r.sort.is(SKY) && !stair_rooms.contains(i)
            })
            .collect();
        for _ in 0..rooms.min(can.len().saturating_sub(1)) {
            let id = can.swap_remove(self.dice.below(can.len()));
            self.rooms[id as usize - 1].fallen = Some(fell);
        }
        let salt = self.seed ^ (level as u32 * 977);
        for t in 0..self.g.len() {
            if self.g.on_edge(t) {
                continue;
            }
            let (x, y) = self.g.center(t);
            let rot = (noise(salt, x * 0.16, y * 0.16, 2) + 1.0) / 2.0;
            let l = &self.levels[level];
            let id = l.room[t];
            let ground = l.ground[t];
            if id != 0 && id != PATH && walkable(ground) && !matches!(ground, STAIRS | PIT) {
                let gone = self.of(id).fallen.is_some();
                let odds = if gone { 0.62 } else { ((rot - (1.0 - share)) * 3.0).clamp(0.0, 0.5) };
                if self.dice.chance(odds) {
                    self.levels[level].ground[t] = RUBBLE;
                } else if self.of(id).sort.is(SKY) && ground == YARD && self.dice.chance(share * 0.6) {
                    self.levels[level].ground[t] = EARTH;
                }
            } else if ground == WALL && level <= self.ground {
                let near: Vec<u16> = self.g.around(t).map(|n| l.room[n]).collect();
                let hid = near.iter().any(|n| *n != 0 && *n != PATH && self.of(*n).sort.is(H));
                let door = self.g.around(t).any(|n| matches!(l.ground[n], DOOR | SECRET));
                let gone = near.iter().any(|n| *n != 0 && *n != PATH && self.of(*n).fallen.is_some());
                let odds = (rot - (1.0 - share)).max(0.0) * 1.2 + if gone { 0.16 } else { 0.0 };
                if !hid && !door && near.iter().any(|n| *n != 0) && self.dice.chance(odds) {
                    self.levels[level].ground[t] = RUBBLE;
                    self.levels[level].room[t] = PATH;
                }
            }
        }
    }

    /// Stones that have come loose in a place left shut a long time.
    fn wear(&mut self) {
        let share = (f64::from(self.age().min(900)) - 120.0) / 5000.0;
        for l in 0..self.levels.len() {
            for t in 0..self.g.len() {
                let level = &self.levels[l];
                let roofed = !matches!(level.room[t], 0 | PATH) && !self.of(level.room[t]).sort.is(SKY);
                let loose = roofed && matches!(level.ground[t], STONE | EARTH);
                if loose && self.dice.chance(share) {
                    self.levels[l].ground[t] = RUBBLE;
                }
            }
        }
    }

    /// Steps from the way in to each tile of each floor.
    fn walk(&self, secret: bool, shut: &[(usize, usize)]) -> Vec<Vec<u32>> {
        let mut steps = vec![vec![u32::MAX; self.g.len()]; self.levels.len()];
        let mut queue = VecDeque::new();
        if walkable(self.levels[self.ground].ground[self.start]) {
            steps[self.ground][self.start] = 0;
            queue.push_back((self.ground, self.start));
        }
        let joins: HashSet<(usize, usize)> = self.stairs.iter().copied().collect();
        while let Some((l, t)) = queue.pop_front() {
            let next = steps[l][t] + 1;
            let mut go = |l: usize, t: usize| {
                let ground = self.levels[l].ground[t];
                if walkable(ground)
                    && (secret || ground != SECRET)
                    && steps[l][t] == u32::MAX
                    && !shut.contains(&(l, t))
                {
                    steps[l][t] = next;
                    queue.push_back((l, t));
                }
            };
            self.g.around(t).for_each(|n| go(l, n));
            if joins.contains(&(l, t)) {
                go(l + 1, t);
            }
            if l > 0 && joins.contains(&(l - 1, t)) {
                go(l - 1, t);
            }
        }
        steps
    }

    /// Walls up whatever can't be reached, and a hidden room that can be without its secret door stops being one.
    fn prune(&mut self) {
        let (plain, all) = (self.walk(false, &[]), self.walk(true, &[]));
        for l in 0..self.levels.len() {
            for t in 0..self.g.len() {
                let id = self.levels[l].room[t];
                let ground = self.levels[l].ground[t];
                if !walkable(ground) {
                    continue;
                }
                let hidden = id != 0 && id != PATH && self.of(id).sort.is(H);
                let lost = all[l][t] == u32::MAX || (plain[l][t] == u32::MAX && !hidden && id != 0 && id != PATH);
                if lost {
                    self.solid(l, &[t]);
                } else if id != 0 && id != PATH {
                    let room = &mut self.rooms[id as usize - 1];
                    room.deep = room.deep.min(all[l][t]);
                }
            }
        }
        // A door onto nothing is a wall.
        for l in 0..self.levels.len() {
            for t in 0..self.g.len() {
                let level = &self.levels[l];
                if matches!(level.ground[t], DOOR | SECRET) && t != self.way_in && !self.joins_two(l, t) {
                    self.solid(l, &[t]);
                }
            }
        }
        self.stairs.retain(|(u, t)| self.levels[*u].ground[*t] == STAIRS && self.levels[u + 1].ground[*t] == STAIRS);
    }

    /// The rooms, by number, that a walk came to.
    fn reached(&self, steps: &[Vec<u32>]) -> Vec<bool> {
        let mut out = vec![false; self.rooms.len() + 1];
        for (l, steps) in self.levels.iter().zip(steps) {
            for (room, _) in l.room.iter().zip(steps).filter(|(r, s)| **r != PATH && **s != u32::MAX) {
                out[*room as usize] = true;
            }
        }
        out
    }

    /// Whether whoever comes in with nothing can open every lock, one key after another.
    fn opens(&self, locks: &[Lock]) -> bool {
        let mut shut: Vec<Lock> = locks.to_vec();
        while !shut.is_empty() {
            let doors: Vec<(usize, usize)> = shut.iter().map(|x| (x.level, x.door)).collect();
            let had = self.reached(&self.walk(false, &doors));
            let before = shut.len();
            shut.retain(|x| !had[x.key as usize]);
            if shut.len() == before {
                return false;
            }
        }
        true
    }

    /// Shuts a door or two that something lies behind and there is no way round, each with its key somewhere that can be got
    /// to first.
    fn lock_up(&mut self) {
        let (many, worth): (usize, &[&str]) = match self.kind {
            _ if self.fell.is_some() && !matches!(self.kind, "Ruin" | "Old capital") => return,
            "Castle" => {
                (2, &["Armory", "Storeroom", "Tower", "Great chamber", "Bishop's vault", "Grain store", "Tower room"])
            }
            "Palace" => (1, &["Armory", "Map room", "Records room", "Secretary's office", "Old records", "Library"]),
            "Gatehouse" => (1, &["Watch store", "Watch captain's room", "Holding room", "Storeroom"]),
            // A tent has nothing to lock.
            "Battlefield" => (
                2,
                &[
                    "Barrow mouth",
                    "Hall of the dead",
                    "Captains' chamber",
                    "Enemy pit",
                    "Sappers' gallery",
                    "Weapon store",
                    "Banner room",
                ],
            ),
            "Tomb" | "Ruin" | "Relic" | "Plague grave" | "Old capital" => (2, &[]),
            _ => return,
        };
        let all = self.walk(true, &[]);
        let mut doors: Vec<(bool, u32, usize, usize)> = Vec::new();
        for (l, level) in self.levels.iter().enumerate() {
            for t in (0..self.g.len()).filter(|t| level.ground[*t] == DOOR && *t != self.way_in) {
                let good = |r: u16| r != 0 && r != PATH && worth.contains(&self.of(r).sort.key);
                let worthy = worth.is_empty() || self.g.around(t).any(|n| good(level.room[n]));
                doors.push((!worthy, (self.dice.roll() * 1e6) as u32, l, t));
            }
        }
        doors.sort_unstable();
        let standing = (1..=self.rooms.len() as u16).filter(|i| self.of(*i).deep != u32::MAX).count();
        for (_, _, level, door) in doors.into_iter().filter(|d| !d.0).take(12) {
            if self.locks.len() >= many {
                break;
            }
            let past = self.reached(&self.walk(true, &[(level, door)]));
            let cut: Vec<u16> =
                (1..=self.rooms.len() as u16).filter(|i| self.of(*i).deep != u32::MAX && !past[*i as usize]).collect();
            // The first room past the door is the one it is the door of.
            let near = cut.iter().copied().filter(|i| !self.of(*i).sort.is(H)).min_by_key(|i| self.of(*i).deep);
            let Some(behind) = near.filter(|_| cut.len() * 2 <= standing) else { continue };
            let dull = ["Privy", "Pantry", "Horse pit"].contains(&self.of(behind).sort.key);
            if dull
                || !(worth.is_empty() || worth.contains(&self.of(behind).sort.key))
                || self.locks.iter().any(|x| x.behind == behind)
            {
                continue;
            }
            let had = self.reached(&self.walk(false, &[(level, door)]));
            let beside: Vec<u16> = self.g.around(door).map(|n| self.levels[level].room[n]).collect();
            let hold = |i: &u16| {
                let r = self.of(*i);
                let wrong = ["Privy", "Cell", "Holding room", "Cistern", "Ice room"].contains(&r.sort.key);
                let plain =
                    !wrong && !r.sort.key.ends_with(" tent") && !r.sort.is(H | SKY | OPEN) && r.fallen.is_none();
                let fresh = self.locks.iter().all(|x| x.key != *i && x.behind != *i || (x.behind == *i && x.key != *i));
                had[*i as usize] && plain && fresh && r.deep != u32::MAX && !beside.contains(i)
            };
            let can: Vec<u16> = (1..=self.rooms.len() as u16).filter(hold).collect();
            for _ in 0..4 {
                if can.is_empty() {
                    break;
                }
                // As much of a walk as there is, rather than the next room.
                let throws = [self.dice.below(can.len()), self.dice.below(can.len())].map(|i| can[i]);
                let far = |i: u16| self.of(i).deep.abs_diff(all[level][door]);
                let key = if far(throws[0]) >= far(throws[1]) { throws[0] } else { throws[1] };
                let lock = Lock { level, door, behind, key };
                let locks: Vec<Lock> = self.locks.iter().copied().chain([lock]).collect();
                if self.opens(&locks) {
                    self.locks = locks;
                    break;
                }
            }
        }
    }

    /// A room as somebody on another floor, or the same one, would say where it is.
    fn whereabouts(&self, room: u16, from: usize) -> String {
        let r = self.of(room);
        let floor = match self.names.get(r.level).copied().unwrap_or("") {
            _ if r.level == from => return format!("the {}", said(&r.name)),
            "Tomb" => "in the upper tomb".to_string(),
            "Field" => "on the field".to_string(),
            f if f.ends_with(" floor") => format!("on the {}", lower(f)),
            f => format!("in the {}", lower(f)),
        };
        format!("the {} {floor}", said(&r.name))
    }

    /// Whether there is floor on two sides of a tile with wall between.
    fn joins_two(&self, level: usize, tile: usize) -> bool {
        let near: Vec<bool> = self.g.around(tile).map(|n| walkable(self.levels[level].ground[n])).collect();
        (0..near.len()).filter(|i| near[*i] && !near[(i + 1) % near.len()]).count() >= 2
    }

    /// First, second, third: rooms of one name on a floor told apart.
    fn number(&mut self) {
        let mut many: HashMap<(usize, String), usize> = HashMap::new();
        for r in self.rooms.iter().filter(|r| r.deep != u32::MAX) {
            *many.entry((r.level, r.name.clone())).or_default() += 1;
        }
        let mut seen: HashMap<(usize, String), usize> = HashMap::new();
        for r in self.rooms.iter_mut().filter(|r| r.deep != u32::MAX) {
            let key = (r.level, r.name.clone());
            if many[&key] > 1 {
                let n = seen.entry(key).or_default();
                r.name = match NTH.get(*n) {
                    Some(nth) => format!("{nth} {}", said(&r.name)),
                    None => format!("{} {}", r.name, *n + 1),
                };
                *n += 1;
            }
        }
    }
}

const NTH: [&str; 12] = [
    "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh",
    "Twelfth",
];

/// A room's name in the middle of a sentence, after "the": proper names keep their capitals.
fn said(name: &str) -> String {
    if let Some(sign) = name.strip_prefix("The ") {
        return sign.to_string();
    }
    if name.chars().skip(1).any(char::is_uppercase) {
        name.to_string()
    } else {
        lower(name)
    }
}

fn lower(name: &str) -> String {
    let mut c = name.chars();
    c.next().map_or(String::new(), |f| f.to_lowercase().chain(c).collect())
}

/// The six tiles round one that isn't on the map's edge, each opposite the one three on.
fn ring(g: Grid, tile: usize) -> [usize; 6] {
    let mut out = [tile; 6];
    g.around(tile).zip(&mut out).for_each(|(n, o)| *o = n);
    out
}

/// How a passage is cut.
#[derive(Clone, Copy)]
struct Dig {
    /// What stands at each end.
    doors: (u8, u8),
    floor: u8,
    /// What a step along a passage already there costs, against 1 through rock.
    old: f64,
    winding: f64,
    /// Kept clear of every other passage, as one nobody is to find.
    apart: bool,
}

// ---- the kinds of place ----

/// A curtain wall's corners, clockwise, in tile widths.
type Corners = Vec<(f64, f64)>;

/// How far inside a wall's line a point is, below 0 outside.
fn inset(corners: &[(f64, f64)], x: f64, y: f64) -> f64 {
    let mut least = f64::INFINITY;
    for (i, a) in corners.iter().enumerate() {
        let b = corners[(i + 1) % corners.len()];
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let long = (dx * dx + dy * dy).sqrt().max(1e-9);
        least = least.min((dx * (y - a.1) - dy * (x - a.0)) / long);
    }
    least
}

/// Which way a point lies from the middle, to a quarter of the compass.
fn way(dx: f64, dy: f64) -> &'static str {
    match (dx.abs() > dy.abs(), dx > 0.0, dy > 0.0) {
        (true, true, _) => "East",
        (true, false, _) => "West",
        (_, _, true) => "South",
        _ => "North",
    }
}

impl Draft<'_> {
    fn raise(&mut self) {
        match self.kind {
            "Castle" => self.castle(),
            "Palace" | "Old capital" => self.palace(),
            "Temple" => self.temple(),
            "Inn" => self.inn(),
            "Shop" => self.shop(),
            "Manor" => self.manor(),
            "Warehouse" => self.warehouse(),
            "Guildhall" => self.guildhall(),
            "Mill" => self.mill(),
            "Farm" => self.farm(),
            "Gatehouse" => self.gatehouse(),
            "Academy" => self.academy(),
            "Tomb" => self.tomb(),
            "Ruin" => self.ruin(),
            "Lair" => self.lair(),
            "Relic" => self.relic(),
            "Plague grave" => self.grave(),
            "Battlefield" => self.battlefield(),
            _ => self.house(),
        }
        for l in 0..self.levels.len() {
            self.walls(l);
        }
    }

    fn in_town(&self) -> bool {
        self.site.people > 0.0
    }

    /// `least` and up to `more` with the town.
    fn scaled(&mut self, least: i32, more: f64, luck: usize) -> i32 {
        least + (self.grand * more).round() as i32 + self.dice.below(luck + 1) as i32
    }

    /// Doors on every floor: from the way in on the ground, and from the stairs on the others.
    fn open_up(&mut self, first: u16) {
        for l in 0..self.levels.len() {
            let mut roots: Vec<u16> = Vec::new();
            if l == self.ground {
                roots.push(first);
            } else {
                for (u, t) in &self.stairs {
                    if *u == l || u + 1 == l {
                        roots.push(self.levels[l].room[*t]);
                    }
                }
            }
            self.connect(l, &roots);
        }
    }

    /// The floor above and the floor below a block, joined to it by one stair.
    #[allow(clippy::too_many_arguments)]
    fn storeys(
        &mut self,
        r: Rect,
        ground: &[(&str, f64)],
        above: (&[(&str, f64)], Option<&str>),
        below: (Option<Rect>, &[(&str, f64)]),
        built: u32,
    ) -> Vec<u16> {
        let mut at = self.stairwell(r);
        if let (Some(b), _) = below {
            at = (at.0.clamp(b.c0 + 1, b.c1 - 1), at.1.clamp(b.r0, b.r1));
        }
        let level = self.ground;
        let made = self.block(level, r, ground, Side::South, &[at], built);
        if level > 0 && !above.0.is_empty() {
            self.block_along(level - 1, r, above.0, Side::South, &[at], built, above.1);
            self.stair(level - 1, at);
        }
        if let (Some(b), true) = (below.0, level + 1 < self.levels.len()) {
            self.block(level + 1, b, below.1, Side::North, &[at], built);
            self.stair(level, at);
        }
        made
    }

    fn house(&mut self) {
        let (w, h) = (self.scaled(9, 5.0, 2), self.scaled(7, 3.0, 1));
        let garden = self.scaled(4, 3.0, 2);
        let cellar = self.grand > 0.3 || self.dice.chance(0.6);
        let floors: &[&str] =
            if cellar { &["Upper floor", "Ground floor", "Cellar"] } else { &["Upper floor", "Ground floor"] };
        self.size(w + 12, h + garden + 10, floors);
        let r = rect(6, self.rows() - 4 - h, w, h);
        if self.in_town() {
            self.street();
        }
        let back = self.put(1, "Garden", rect(6, r.r0 - 1 - garden, w, garden), self.since);
        self.levels[1].room[self.g.tile(7, r.r0 - 1 - garden).unwrap_or(0)] = back;
        let ground =
            [("Hall", 26.0), ("Kitchen", 15.0), ("Pantry", 6.0), ("Privy", 4.0), ("Workroom", 13.0), ("Parlor", 14.0)];
        let above = [
            ("Landing", 9.0),
            ("Bedchamber", 18.0),
            ("Children's room", 12.0),
            ("Loft", 10.0),
            ("Servant's room", 8.0),
        ];
        let below = [("Cellar", 20.0), ("Hidden closet", 5.0)];
        let rooms = if self.grand > 0.35 { 6 } else { 4 };
        let under = Rect { c1: r.c0 + (w * 3 / 4).max(6) - 1, r1: r.r0 + (h * 3 / 4).max(4) - 1, ..r };
        self.storeys(
            r,
            &ground[..rooms],
            (&above[..rooms.min(5)], None),
            (cellar.then_some(under), &below),
            self.since,
        );
        self.finish_house("Hall");
    }

    fn finish_house(&mut self, first: &str) {
        let id = self.find(self.ground, first).unwrap_or(1);
        self.entry(id, true);
        self.open_up(id);
    }

    fn shop(&mut self) {
        let (w, h) = (self.scaled(9, 5.0, 2), self.scaled(8, 3.0, 1));
        let yard = self.scaled(3, 2.0, 1);
        self.size(w + 12, h + yard + 10, &["Upper floor", "Ground floor", "Cellar"]);
        let r = rect(6, self.rows() - 4 - h, w, h);
        self.street();
        self.put(1, "Back yard", rect(6, r.r0 - 1 - yard, w, yard), self.since);
        let ground =
            [("Shop floor", 28.0), ("Workshop", 22.0), ("Storeroom", 10.0), ("Privy", 4.0), ("Counting closet", 7.0)];
        let above = [("Family room", 24.0), ("Bedchamber", 16.0), ("Apprentices' loft", 12.0), ("Pantry", 6.0)];
        let below = [("Stock cellar", 22.0), ("Walled-up room", 7.0), ("Coal hole", 6.0)];
        let under = Rect { r1: r.r0 + (h * 3 / 4).max(5) - 1, ..r };
        self.storeys(r, &ground, (&above, None), (Some(under), &below), self.since);
        self.finish_house("Shop floor");
    }

    fn inn(&mut self) {
        let (w, h) = (self.scaled(16, 10.0, 2), self.scaled(10, 3.0, 1));
        let yard = self.scaled(8, 4.0, 1);
        self.size(w + 10, h + yard + 10, &["Upper floor", "Ground floor", "Cellar"]);
        let r = rect(5, self.rows() - 4 - h, w, h);
        if self.in_town() {
            self.street();
        }
        let since = self.since;
        self.put(1, "Inn yard", rect(5, r.r0 - 1 - yard, w, yard), since);
        // The stable is in a corner of the yard, on the side away from the kitchen's smoke.
        let sw = w * 2 / 5;
        let left = self.dice.chance(0.5);
        let c = if left { 5 } else { 5 + w - sw };
        let later = self.year(0.2);
        let (top, tall) = (r.r0 - 1 - yard, (yard / 2).max(4));
        self.block(1, rect(c, top, sw, tall), &[("Stable", 24.0), ("Tack room", 7.0)], Side::South, &[], later);
        let ground = [
            ("Taproom", 62.0),
            ("Kitchen", 26.0),
            ("Buttery", 10.0),
            ("Innkeeper's room", 14.0),
            ("Privy", 5.0),
            ("Private parlor", 18.0),
            ("Pantry", 7.0),
        ];
        let mut above = vec![("Dormitory", 26.0), ("Linen closet", 6.0)];
        above.extend(vec![("Guest room", 13.0); (4.0 + 5.0 * self.grand).round() as usize]);
        let below = [("Beer cellar", 30.0), ("Storeroom", 14.0), ("Bricked-off cellar", 12.0)];
        let under = Rect { c0: r.c0 + 1, c1: r.c0 + (w * 2 / 3).max(9), r1: r.r0 + h * 3 / 4, ..r };
        self.storeys(r, &ground, (&above, Some("Upper passage")), (Some(under), &below), since);
        self.finish_house("Taproom");
        let mut signs = INN_ROOMS.to_vec();
        for room in self.rooms.iter_mut().filter(|r| r.sort.key == "Guest room") {
            if !signs.is_empty() {
                room.name = format!("The {}", signs.swap_remove(self.dice.below(signs.len())));
            }
        }
    }

    fn manor(&mut self) {
        let (w, h) = (self.scaled(22, 10.0, 2), self.scaled(12, 3.0, 0));
        let yard = self.scaled(9, 4.0, 1);
        self.size(w + 10, h + yard + 10, &["Upper floor", "Ground floor", "Cellar"]);
        let r = rect(5, self.rows() - 4 - h, w, h);
        if self.in_town() {
            self.street();
        }
        let (since, later) = (self.since, self.year(0.35));
        let half = w * 3 / 5;
        let top = r.r0 - 1 - yard;
        let flip = self.dice.chance(0.5);
        let (gc, yc) = if flip { (5 + w - half, 5) } else { (5, 5 + half + 1) };
        self.put(1, "Walled garden", rect(gc, top, half, yard), since);
        let rest = w - half - 1;
        self.put(1, "Kitchen yard", rect(yc, top, rest, yard), since);
        self.block(
            1,
            rect(yc, top, rest, (yard / 2).max(4)),
            &[("Stable", 24.0), ("Wash house", 9.0)],
            Side::South,
            &[],
            later,
        );
        let ground = [
            ("Great hall", 58.0),
            ("Kitchen", 26.0),
            ("Parlor", 22.0),
            ("Study", 14.0),
            ("Buttery", 8.0),
            ("Servants' hall", 20.0),
            ("Pantry", 8.0),
            ("Privy", 5.0),
            ("House chapel", 15.0),
        ];
        let above = [
            ("Great chamber", 28.0),
            ("Second chamber", 20.0),
            ("Nursery", 16.0),
            ("Guest chamber", 16.0),
            ("Wardrobe", 9.0),
            ("Maids' room", 11.0),
            ("Privy", 6.0),
            ("Guest chamber", 14.0),
        ];
        let below = [("Wine cellar", 26.0), ("Storeroom", 16.0), ("Cold room", 10.0), ("Narrow room", 7.0)];
        let under = Rect { c0: r.c0 + 2, c1: r.c0 + w * 3 / 5, r1: r.r0 + h * 2 / 3, ..r };
        self.storeys(r, &ground, (&above, Some("Gallery")), (Some(under), &below), since);
        self.finish_house("Great hall");
    }

    fn warehouse(&mut self) {
        let (w, h) = (self.scaled(20, 12.0, 3), self.scaled(12, 4.0, 1));
        let quay = if self.site.harbor { 5 } else { 0 };
        self.size(w + 10, h + quay + 11, &["Loft", "Ground floor", "Cellar"]);
        let r = rect(5, self.rows() - 4 - h, w, h);
        self.street();
        if quay > 0 {
            let id = self.put(1, "Quay", rect(5, r.r0 - 4, w, 3), self.since);
            for (c, w) in (Rect { c0: 0, r0: 0, c1: self.cols() - 1, r1: r.r0 - 5 }).tiles() {
                if let Some(t) = self.g.tile(c, w) {
                    self.levels[1].ground[t] = WATER;
                    self.levels[1].room[t] = 0;
                }
            }
            debug_assert!(id > 0);
        }
        let ground = [
            ("Loading hall", 40.0),
            ("Main floor", 95.0),
            ("Tally room", 14.0),
            ("Strongroom", 9.0),
            ("Watchman's room", 9.0),
            ("Cooperage", 16.0),
            ("Privy", 5.0),
        ];
        let above = [("Hoist loft", 60.0), ("Dry loft", 50.0), ("Clerks' room", 18.0), ("Sail loft", 24.0)];
        let below = [("Cold store", 34.0), ("Bonded cellar", 24.0), ("False bay", 12.0)];
        let under = Rect { c0: r.c0 + 2, c1: r.c0 + w * 3 / 5, r1: r.r0 + h * 3 / 4, ..r };
        self.storeys(r, &ground, (&above, None), (Some(under), &below), self.since);
        self.finish_house("Loading hall");
    }

    fn guildhall(&mut self) {
        let (w, h) = (self.scaled(20, 10.0, 2), self.scaled(13, 4.0, 1));
        let court = self.scaled(5, 3.0, 1);
        self.size(w + 10, h + court + 10, &["Upper floor", "Ground floor", "Cellar"]);
        let r = rect(5, self.rows() - 4 - h, w, h);
        self.street();
        self.put(1, "Guild court", rect(5 + w / 6, r.r0 - 1 - court, w * 2 / 3, court), self.year(0.1));
        let ground = [
            ("Entrance hall", 26.0),
            ("Assembly hall", 84.0),
            ("Treasurer's office", 14.0),
            ("Porter's lodge", 9.0),
            ("Kitchen", 18.0),
            ("Waiting room", 13.0),
            ("Privy", 5.0),
            ("Pantry", 7.0),
        ];
        let above = [
            ("Council room", 32.0),
            ("Guildmaster's room", 20.0),
            ("Records room", 20.0),
            ("Library", 18.0),
            ("Banquet room", 34.0),
            ("Clerks' room", 14.0),
            ("Silver closet", 6.0),
        ];
        let below = [("Wine cellar", 22.0), ("Strongroom", 12.0), ("Storeroom", 16.0), ("Quiet room", 11.0)];
        let under = Rect { c0: r.c0 + 2, c1: r.c0 + w * 3 / 5, r1: r.r0 + h * 2 / 3, ..r };
        self.storeys(r, &ground, (&above, Some("Gallery")), (Some(under), &below), self.since);
        self.finish_house("Entrance hall");
    }

    /// A gate in a town's wall: the wall runs across the whole map, the road goes under it.
    fn gatehouse(&mut self) {
        let (w, h) = (self.scaled(23, 6.0, 0) | 1, self.scaled(8, 2.0, 0));
        let (cols, rows) = (w + 22, h + 19);
        self.size(cols, rows, &["Upper floor", "Ground floor", "Cellar"]);
        let since = self.since;
        let mid = cols / 2;
        let r = rect(mid - w / 2, 7, w, h);
        // Four tiles of road before the gate and the town's side of it behind.
        let wall = rect(0, r.r0 + 2, cols, 3);
        let mut across: Vec<usize> = wall.tiles().filter_map(|(c, r)| self.g.tile(c, r)).collect();
        across.retain(|t| self.levels[1].room[*t] == 0);
        self.solid(1, &across);
        let toll = self.put(1, "Toll square", rect(2, 2, cols - 4, r.r0 - 3), since);
        let ragged: Vec<usize> = self.spots(rect(1, 1, cols - 2, r.r0 - 2).tiles());
        for t in ragged {
            if self.levels[1].room[t] != toll {
                self.levels[1].ground[t] = OUTSIDE;
            }
        }
        self.solid(1, &across);
        let foot = self.spots(rect(1, r.r0 - 1, cols - 2, 1).tiles());
        self.solid(1, &foot);
        let solid = self.spots(r.grow(1).tiles());
        self.solid(1, &solid);
        self.put(1, "Gate passage", rect(mid - 1, r.r0, 3, h), since);
        let west = Rect { c1: mid - 3, ..r };
        let east = Rect { c0: mid + 3, ..r };
        let (one, two) = if self.dice.chance(0.5) { (west, east) } else { (east, west) };
        let at = self.stairwell(one);
        let faces = |b: Rect| if b == west { Side::East } else { Side::West };
        self.block(1, one, &[("Guardroom", 40.0), ("Watch store", 14.0), ("Privy", 5.0)], faces(one), &[at], since);
        self.block(
            1,
            two,
            &[("Toll room", 26.0), ("Porter's lodge", 14.0), ("Holding room", 10.0)],
            faces(two),
            &[],
            since,
        );
        // A tower at each end stands forward of the wall, to shoot along it.
        let built = self.year(0.25);
        let mut names = TOWERS.to_vec();
        for (c, end) in [(r.c0 - 3, one == west), (r.c1 + 3, one == east)] {
            let Some(t) = self.g.tile(c, r.r1) else { continue };
            let name = names.swap_remove(self.dice.below(names.len()));
            let low = self.disc(1, "Tower", t, 2, built);
            let high = self.disc(0, "Tower room", t, 2, built);
            self.rooms[low as usize - 1].name = format!("{name} Tower");
            self.rooms[high as usize - 1].name = format!("{name} Tower loft");
            if !end {
                self.stair(0, (c, r.r1));
            }
        }
        let over =
            [("Portcullis room", 60.0), ("Watch beds", 40.0), ("Watch captain's room", 24.0), ("Stone store", 18.0)];
        self.block(0, r, &over, Side::South, &[at], since);
        self.stair(0, at);
        for (i, walk) in
            [rect(1, r.r0 + 2, r.c0 - 2, 3), rect(r.c1 + 2, r.r0 + 2, cols - r.c1 - 4, 3)].into_iter().enumerate()
        {
            let id = self.add(0, "Wall walk", since);
            let path: Vec<usize> = self.spots(Rect { r1: walk.r0 + 1, ..walk }.tiles());
            let path: Vec<usize> = path.into_iter().filter(|t| self.levels[0].ground[*t] == OUTSIDE).collect();
            self.stamp(0, id, &path);
            let edge: Vec<usize> = self.spots(Rect { r0: walk.r1, ..walk }.tiles());
            let edge: Vec<usize> = edge.into_iter().filter(|t| self.levels[0].ground[*t] == OUTSIDE).collect();
            self.solid(0, &edge);
            self.rooms[id as usize - 1].name = format!("{} wall walk", if i == 0 { "West" } else { "East" });
        }
        let under = Rect { c0: one.c0.max(at.0 - 7), c1: one.c1.min(at.0 + 7), ..one };
        let mut below =
            vec![("Jailer's room", 20.0), ("Cell", 6.0), ("Cell", 6.0), ("Sally port", 7.0), ("Storeroom", 10.0)];
        if self.grand > 0.5 {
            below.insert(2, ("Cell", 6.0));
        }
        self.block(2, under, &below, Side::North, &[at], since);
        self.stair(1, at);
        let gate = self.find(1, "Gate passage").unwrap_or(1);
        self.entry(gate, true);
        self.open_up(gate);
    }

    fn academy(&mut self) {
        let (w, h) = (self.scaled(38, 14.0, 2), self.scaled(31, 7.0, 1));
        self.size(w + 14, h + 9, &["Upper floor", "Ground floor", "Cellar"]);
        let (since, later) = (self.since, self.year(0.35));
        if self.in_town() {
            self.street();
        }
        let r = rect(4, self.rows() - 4 - h, w, h);
        let (deep, side, front) = (9, 8, 6);
        let quad = Rect { c0: r.c0 + side + 1, c1: r.c1 - side - 1, r0: r.r0 + deep + 1, r1: r.r1 - front - 1 };
        self.put(1, "Quadrangle", quad, since);
        let lawn = self.add(1, "Physic garden", later);
        let inner = self.spots(quad.grow(-2).tiles());
        self.stamp(1, lawn, &inner);
        let mid = quad.middle().0;
        if let Some(t) = self.g.tile(mid, quad.middle().1) {
            self.sink(1, lawn, t, 0, WATER);
        }
        let flip = self.dice.chance(0.5);
        let north = Rect { r1: r.r0 + deep - 1, ..r };
        let ns = self.stairwell(north);
        self.block(
            1,
            north,
            &[("Lecture hall", 110.0), ("Academy library", 90.0), ("Stair hall", 34.0), ("Robing room", 16.0)],
            Side::South,
            &[ns],
            since,
        );
        let west = Rect { c1: r.c0 + side - 1, r0: quad.r0, r1: quad.r1, ..r };
        let east = Rect { c0: r.c1 - side + 1, r0: quad.r0, r1: quad.r1, ..r };
        let (kitchens, study) = if flip { (east, west) } else { (west, east) };
        let inward = |b: Rect| if b == east { Side::West } else { Side::East };
        self.block(
            1,
            kitchens,
            &[("Commons", 56.0), ("Kitchen", 26.0), ("Buttery", 10.0), ("Privy", 5.0)],
            inward(kitchens),
            &[],
            since,
        );
        let ss = self.stairwell(study);
        self.block(
            1,
            study,
            &[("Instrument room", 34.0), ("Classroom", 30.0), ("Classroom", 26.0)],
            inward(study),
            &[ss],
            later,
        );
        let row = r.r1 - front + 1;
        self.put(1, "Gate passage", rect(mid - 1, row, 3, front), since);
        self.block(
            1,
            Rect { c1: mid - 3, r0: row, ..r },
            &[("Porter's lodge", 16.0), ("Bursar's office", 22.0), ("Waiting room", 16.0)],
            Side::East,
            &[],
            since,
        );
        self.block(
            1,
            Rect { c0: mid + 3, r0: row, ..r },
            &[("Disputation room", 40.0), ("Copyists' room", 26.0)],
            Side::West,
            &[],
            later,
        );

        let mut scholars = vec![("Rector's room", 26.0), ("Rare books", 26.0)];
        scholars.extend(vec![("Scholar's room", 15.0); 5 + (self.grand * 3.0).round() as usize]);
        self.block_along(0, north, &scholars, Side::South, &[ns], since, Some("Upper passage"));
        self.stair(0, ns);
        self.block(
            0,
            study,
            &[("Observatory", 44.0), ("Star tables", 18.0), ("Rooftop store", 10.0)],
            inward(study),
            &[ss],
            later,
        );
        self.stair(0, ss);
        let under = Rect { c0: north.c0.max(ns.0 - 9), c1: north.c1.min(ns.0 + 9), ..north };
        self.block(
            2,
            under,
            &[
                ("Old stacks", 44.0),
                ("Anatomy room", 30.0),
                ("Specimen store", 18.0),
                ("Sealed study", 11.0),
                ("Coal cellar", 14.0),
            ],
            Side::North,
            &[ns],
            since,
        );
        self.stair(1, ns);
        let gate = self.find(1, "Gate passage").unwrap_or(1);
        self.entry(gate, true);
        self.open_up(gate);
    }

    fn mill(&mut self) {
        let (w, h) = (self.scaled(11, 4.0, 1), self.scaled(9, 2.0, 1));
        self.size(w + 18, h + 12, &["Bin loft", "Ground floor", "Gear pit"]);
        let r = rect(9, self.rows() - 5 - h, w, h);
        // The race runs down the wheel's side of the house, wider above it where the pond is.
        for (c, y) in (Rect { c0: 2, r0: 0, c1: 7, r1: self.rows() - 1 }).tiles() {
            let pond = y < 5 || (y < 7 && c > 3);
            let bend = ((f64::from(y) * 0.45).floor() as i32 - 3).clamp(0, 2);
            let race = (6 - bend.min(1)..=7).contains(&c) || (y > r.r1 && c >= 5);
            if let Some(t) = self.g.tile(c, y).filter(|_| pond || race) {
                self.levels[1].ground[t] = WATER;
            }
        }
        let under = Rect { c1: r.c0 + (w * 2 / 3).max(7) - 1, r1: r.r0 + (h * 3 / 4).max(5), ..r };
        // The wheel is on the west wall, so the wheel's own room is always there.
        let wheel = rect(r.c0, r.r0 + 1, 2, h - 2);
        let house = Rect { c0: r.c0 + 3, ..r };
        let ground = [
            ("Grinding floor", 34.0),
            ("Miller's kitchen", 18.0),
            ("Meal store", 13.0),
            ("Pantry", 6.0),
            ("Privy", 4.0),
        ];
        let above = [("Bin floor", 28.0), ("Bedchamber", 15.0), ("Miller's boy's bed", 7.0)];
        let below = [("Gear room", 20.0), ("Dry culvert", 7.0)];
        let since = self.since;
        self.put(1, "Wheelhouse", wheel, since);
        self.storeys(house, &ground, (&above, None), (Some(Rect { c0: r.c0 + 3, ..under }), &below), since);
        self.put(1, "Sack yard", rect(r.c1 + 2, r.r0 + 2, 4, h - 2), since);
        self.finish_house("Grinding floor");
    }

    fn farm(&mut self) {
        let grand = self.grand;
        let (cols, rows) = (self.scaled(40, 14.0, 4), self.scaled(32, 10.0, 2));
        self.size(cols, rows, &["Farmstead", "Root cellar"]);
        let since = self.since;
        let yard = self.add(0, "Farmyard", since);
        let (mx, my) = (f64::from(cols) / 2.0, f64::from(rows) * ROW / 2.0);
        let salt = self.seed;
        let ragged = move |x: f64, y: f64| 1.0 + 0.09 * noise(salt, x * 0.13, y * 0.13, 2);
        let inside: Vec<usize> = (0..self.g.len())
            .filter(|t| {
                let (x, y) = self.g.center(*t);
                let (dx, dy) = ((x - mx) / (mx - 3.5), (y - my) / (my - 3.0));
                let most = dx.abs().max(dy.abs()).max((dx.abs() + dy.abs()) * 0.68);
                most < ragged(x, y) && !self.g.on_edge(*t)
            })
            .collect();
        self.stamp(0, yard, &inside);
        self.fence(0, yard);
        let place = |me: &mut Self,
                     w: i32,
                     h: i32,
                     at: (f64, f64),
                     wants: &[(&str, f64)],
                     front: Side,
                     year: f64,
                     well: bool| {
            let near = (at.0 * f64::from(cols), at.1 * f64::from(rows));
            let r = me.fit(0, yard, (w, h), near, 0.15)?;
            let at = me.stairwell(r);
            let wells: Vec<(i32, i32)> = if well { vec![at] } else { Vec::new() };
            let built = me.year(year);
            me.block(0, r, wants, front, &wells, built);
            Some((r, at))
        };
        let more = |n: f64| (n * grand).round() as i32;
        let house = [
            ("Farm kitchen", 30.0),
            ("Parlor", 16.0),
            ("Bedchamber", 16.0),
            ("Dairy", 12.0),
            ("Children's room", 11.0),
            ("Pantry", 6.0),
            ("Privy", 4.0),
        ];
        let home = place(self, 14 + more(4.0), 8 + more(2.0), (0.42, 0.18), &house, Side::South, 0.0, true);
        place(
            self,
            8 + more(2.0),
            14 + more(3.0),
            (0.92, 0.5),
            &[("Barn", 80.0), ("Cart shed", 24.0)],
            Side::West,
            0.1,
            false,
        );
        place(
            self,
            7 + more(2.0),
            11 + more(2.0),
            (0.08, 0.6),
            &[("Byre", 44.0), ("Stable", 26.0)],
            Side::East,
            0.2,
            false,
        );
        place(self, 5, 4, (0.4, 0.92), &[("Pigsty", 20.0)], Side::North, 0.3, false);
        place(self, 4, 3, (0.7, 0.9), &[("Henhouse", 12.0)], Side::North, 0.45, false);
        self.tidy(0, yard, &["Orchard", "Calf pen", "Nettle patch"]);
        if let Some(t) = self.g.tile(cols / 2, rows / 2 + 2) {
            (0..6).any(|i| self.sink(0, yard, t + i, 0, WATER));
        }
        if let Some((r, at)) = home {
            let under = Rect {
                c0: (at.0 - 4).max(r.c0),
                c1: (at.0 + 5).min(r.c1),
                r0: (at.1 - 3).max(r.r0),
                r1: (at.1 + 3).min(r.r1),
            };
            self.block(
                1,
                under,
                &[("Root cellar", 26.0), ("Old cellar", 14.0), ("Dry well", 6.0)],
                Side::North,
                &[at],
                since,
            );
            self.stair(0, at);
        }
        self.entry(yard, false);
        self.open_up(yard);
    }

    /// A wall round the outside of a yard already stamped.
    fn fence(&mut self, level: usize, yard: u16) {
        for t in 0..self.g.len() {
            let l = &self.levels[level];
            if l.room[t] == 0 && l.ground[t] == OUTSIDE && self.g.around(t).any(|n| l.room[n] == yard) {
                self.levels[level].ground[t] = WALL;
            }
        }
    }

    fn temple(&mut self) {
        let (nw, nh) = (self.scaled(4, 2.0, 0) * 2 + 1, self.scaled(15, 9.0, 1));
        let cloister = self.grand > 0.4;
        let flip = self.dice.chance(0.5);
        let wing = if cloister { 21 + (self.grand * 6.0) as i32 } else { 0 };
        self.size(nw + 22 + wing, nh + 20, &["Temple", "Crypt"]);
        let (since, later) = (self.since, self.year(0.4));
        if self.in_town() {
            self.street();
        }
        let (cols, rows) = (self.cols(), self.rows());
        let mid = if flip { cols - 11 - nw / 2 } else { 11 + nw / 2 };
        let left = mid - nw / 2;
        let nave = rect(left, rows - 9 - nh, nw, nh);
        self.put(0, "Nave", nave, since);
        self.put(0, "Porch", rect(mid - 2, nave.r1 + 2, 5, 3), since);
        let reach = (nw / 2 - 1).clamp(2, 4) as usize;
        let holy = self.g.tile(mid, nave.r0 - 2 - reach as i32).unwrap_or(0);
        self.disc(0, "Sanctuary", holy, reach, since);
        // Chapels down both sides, as many as there were families to pay for them.
        let tall = 4;
        let many = ((nh - 5) / (tall + 1)).min(2 + (self.grand * 3.0) as i32);
        for i in 0..many {
            let r = nave.r0 + 1 + i * (tall + 1);
            let built = self.year(0.15 + 0.12 * f64::from(i));
            for c in [left - 5, left + nw + 1] {
                // The cloister's door takes the place of a chapel.
                if !(cloister && i == 1 && (c < left) == flip) {
                    self.put(0, "Side chapel", rect(c, r, 4, tall), built);
                }
            }
        }
        let tower = self.g.tile(if flip { left + nw + 2 } else { left - 3 }, nave.r1 - 1).unwrap_or(0);
        self.disc(0, "Bell tower", tower, 2, self.year(0.3));
        let vestry = if flip { left + nw - 1 } else { left - 5 };
        let (vw, vr) = (6, nave.r0 - 6);
        let vc = if flip { vestry.max(mid + reach as i32 + 2) } else { vestry.min(mid - reach as i32 - 1 - vw) };
        self.put(0, "Vestry", rect(vc, vr, vw, 5), since);
        if cloister {
            let c0 = if flip { left - 6 - wing + 5 } else { left + nw + 6 };
            let c = if flip { c0.max(3) } else { c0 };
            let w = if flip { left - 6 - 1 - c } else { cols - 4 - c };
            let garden = rect(c, nave.r0 + 3, w, (nh - 6).max(8));
            self.put(0, "Cloister", garden, later);
            let inner = self.spots(garden.grow(-2).tiles());
            let lawn = self.add(0, "Cloister garden", later);
            self.stamp(0, lawn, &inner);
            let (mc, mr) = garden.middle();
            if let Some(t) = self.g.tile(mc, mr) {
                self.sink(0, lawn, t, 0, WATER);
            }
            // The covered walk reaches the nave where a chapel would be.
            let walk = if flip {
                rect(garden.c1 + 2, nave.r0 + 6, left - garden.c1 - 3, 3)
            } else {
                rect(left + nw + 1, nave.r0 + 6, garden.c0 - left - nw - 2, 3)
            };
            if walk.w() >= 2 {
                self.put(0, "Covered walk", walk, later);
            }
            let north = rect(garden.c0, garden.r0 - 7, w, 6);
            self.block(
                0,
                north,
                &[("Priests' dormitory", 34.0), ("Library", 24.0), ("Infirmary", 16.0)],
                Side::South,
                &[],
                later,
            );
            let south = rect(garden.c0, garden.r1 + 2, w, 6);
            self.block(
                0,
                south,
                &[("Refectory", 34.0), ("Kitchen", 20.0), ("Pantry", 8.0), ("Privy", 5.0)],
                Side::North,
                &[],
                later,
            );
        }
        let at = (mid + if self.dice.chance(0.5) { 1 } else { -1 }, nave.r0 + 2);
        let hall = Rect { c0: left, r0: nave.r0 - 1, c1: left + nw - 1, r1: nave.r0 + 5 };
        self.put(1, "Crypt hall", hall, since);
        let bones = self.year(0.5);
        self.put(1, "Founder's tomb", rect(mid - 2, hall.r0 - 6, 5, 5), since);
        self.put(1, "Priests' tombs", rect(left - 7, hall.r0, 6, 6), self.year(0.2));
        self.put(1, "Ossuary", rect(left + nw + 1, hall.r0, 6, 6), bones);
        self.put(1, "Mason's room", rect(left - 7, hall.r1 + 1, 6, 4), bones);
        self.put(1, "Reliquary", rect(mid + 4, hall.r0 - 6, 4, 4), since);
        if self.grand > 0.3 {
            self.put(1, "Flooded vault", rect(left + 1, hall.r1 + 2, nw - 2, 5), since);
        }
        self.stair(0, at);
        let porch = self.find(0, "Porch").unwrap_or(1);
        self.entry(porch, true);
        self.open_up(porch);
    }

    fn palace(&mut self) {
        let fallen = self.kind == "Old capital";
        let (w, h) = (self.scaled(54, 12.0, 4), self.scaled(40, 8.0, 2));
        self.size(w + 8, h + 9, &["Upper floor", "Ground floor", "Cellars"]);
        let (since, wings, south) = (self.since, self.year(0.3), self.year(0.55));
        if self.in_town() {
            self.street();
        }
        let r = rect(4, self.rows() - 4 - h, w, h);
        let (deep, side) = (11, 9);
        let front = 9;
        let court = Rect { c0: r.c0 + side + 1, c1: r.c1 - side - 1, r0: r.r0 + deep + 1, r1: r.r1 - front - 1 };
        self.put(1, "Palace court", court, since);
        let lawn = self.add(1, "Fountain garden", wings);
        let inner = self.spots(court.grow(-3).tiles());
        self.stamp(1, lawn, &inner);
        let (mc, mr) = court.middle();
        if let Some(t) = self.g.tile(mc, mr) {
            self.sink(1, lawn, t, 1, WATER);
        }
        // The north range: the throne room, with public business to one side of it and the ruler's to the other.
        let tw = (w * 2 / 5) | 1;
        let throne = rect(mc - tw / 2, r.r0, tw, deep);
        self.put(1, "Throne room", throne, since);
        let nw = Rect { c1: throne.c0 - 2, r1: throne.r1, ..r };
        let ne = Rect { c0: throne.c1 + 2, r1: throne.r1, ..r };
        let flip = self.dice.chance(0.5);
        let (business, own) = if flip { (ne, nw) } else { (nw, ne) };
        let (bs, os) = (self.stairwell(business), self.stairwell(own));
        let faces = |r: Rect| if r == ne { Side::West } else { Side::East };
        self.block(
            1,
            business,
            &[("Antechamber", 34.0), ("Council chamber", 36.0), ("Secretary's office", 18.0), ("Map room", 16.0)],
            faces(business),
            &[bs],
            since,
        );
        self.block(
            1,
            own,
            &[("Private stair hall", 26.0), ("Library", 30.0), ("Palace chapel", 32.0), ("Privy", 5.0)],
            faces(own),
            &[os],
            since,
        );
        // The kitchens are down the side the servants come in by.
        let west = Rect { c1: r.c0 + side - 1, r0: court.r0, r1: court.r1, ..r };
        let east = Rect { c0: r.c1 - side + 1, r0: court.r0, r1: court.r1, ..r };
        let (kitchens, hall) = if flip { (east, west) } else { (west, east) };
        let ks = self.stairwell(kitchens);
        let inward = |r: Rect| if r == east { Side::West } else { Side::East };
        self.block(
            1,
            kitchens,
            &[
                ("Servants' hall", 34.0),
                ("Great kitchen", 50.0),
                ("Scullery", 14.0),
                ("Pantry", 12.0),
                ("Steward's office", 14.0),
            ],
            inward(kitchens),
            &[ks],
            wings,
        );
        self.block(
            1,
            hall,
            &[("Banquet hall", 100.0), ("Buttery", 14.0), ("Music room", 24.0)],
            inward(hall),
            &[],
            wings,
        );
        let south_row = r.r1 - front + 1;
        self.put(1, "Gate passage", rect(mc - 1, south_row, 3, front), south);
        let sw = Rect { c1: mc - 3, r0: south_row, ..r };
        let se = Rect { c0: mc + 3, r0: south_row, ..r };
        let gs = self.stairwell(sw);
        self.block(1, sw, &[("Guardroom", 36.0), ("Barracks", 44.0), ("Armory", 16.0)], Side::East, &[gs], south);
        self.block(
            1,
            se,
            &[("Porter's lodge", 16.0), ("Stable", 50.0), ("Coach house", 30.0), ("Tack room", 12.0)],
            Side::West,
            &[],
            south,
        );

        // Upstairs, the throne room and the banquet hall are open to the roof.
        self.block(
            0,
            business,
            &[
                ("Landing", 18.0),
                ("Records room", 26.0),
                ("Clerks' room", 18.0),
                ("Guest chamber", 22.0),
                ("Guest chamber", 20.0),
            ],
            Side::East,
            &[bs],
            since,
        );
        self.block(
            0,
            own,
            &[
                ("Royal antechamber", 22.0),
                ("Royal bedchamber", 32.0),
                ("Second bedchamber", 22.0),
                ("Wardrobe", 12.0),
                ("Bathing room", 12.0),
                ("Privy", 5.0),
            ],
            Side::East,
            &[os],
            since,
        );
        self.block(
            0,
            kitchens,
            &[
                ("Landing", 16.0),
                ("Maids' room", 26.0),
                ("Servants' beds", 26.0),
                ("Linen closet", 10.0),
                ("Nursery", 26.0),
                ("Governor's room", 14.0),
            ],
            Side::East,
            &[ks],
            wings,
        );
        let range = Rect { r0: south_row, ..r };
        self.block_along(
            0,
            range,
            &[
                ("Portrait room", 30.0),
                ("Ladies' rooms", 30.0),
                ("Officers' mess", 26.0),
                ("Captain's room", 18.0),
                ("Guest chamber", 22.0),
                ("Envoys' rooms", 30.0),
                ("Privy", 6.0),
                ("Sewing room", 16.0),
                ("Guest chamber", 24.0),
                ("Linen closet", 8.0),
            ],
            Side::North,
            &[gs],
            south,
            Some("Long gallery"),
        );
        self.stair(0, bs);
        self.stair(0, os);
        self.stair(0, ks);
        self.stair(0, gs);

        let under = |r: Rect, at: (i32, i32)| Rect {
            c0: r.c0.max(at.0 - 7),
            c1: r.c1.min(at.0 + 7),
            r0: r.r0.max(at.1 - 6),
            r1: r.r1.min(at.1 + 6),
        };
        self.block(
            2,
            under(kitchens, ks),
            &[("Wine cellar", 34.0), ("Storeroom", 20.0), ("Ice room", 12.0)],
            Side::North,
            &[ks],
            wings,
        );
        self.block(
            2,
            under(business, bs),
            &[("Old records", 26.0), ("Cell", 7.0), ("Jailer's room", 16.0), ("Cell", 7.0)],
            Side::North,
            &[bs],
            since,
        );
        self.stair(1, ks);
        self.stair(1, bs);
        if let Some(t) = self.g.tile(mc, throne.r0 + 5) {
            self.disc(2, "Cistern", t, 3, since);
        }
        let vault = under(own, os);
        self.block(2, vault, &[("Wardrobe cellar", 24.0), ("Treasury", 18.0)], Side::North, &[os], since);
        self.stair(1, os);

        let gate = self.find(1, "Gate passage").unwrap_or(1);
        self.entry(gate, true);
        self.open_up(gate);
        let cut = Dig { doors: (DOOR, DOOR), floor: STONE, old: 0.5, winding: 0.0, apart: false };
        for (a, b) in [("Old records", "Cistern"), ("Cistern", "Wine cellar"), ("Jailer's room", "Wine cellar")] {
            if let (Some(a), Some(b)) = (self.find(2, a), self.find(2, b)) {
                self.dig(2, a, Ok(b), cut);
            }
        }
        let secret = Dig { doors: (SECRET, SECRET), apart: true, ..cut };
        if let (Some(a), Some(b)) = (self.find(2, "Treasury"), self.find(2, "Cistern")) {
            self.dig(2, a, Ok(b), secret);
        }
        if fallen {
            self.decay(0, 0.62, 6);
            self.decay(1, 0.45, 5);
            self.decay(2, 0.25, 1);
        }
    }

    fn castle(&mut self) {
        let g = self.grand;
        let (w, h) = (self.scaled(46, 24.0, 4), self.scaled(38, 14.0, 3));
        self.size(w + 14, h + 15, &["Upper floor", "Ground floor", "Cellars"]);
        self.tile_km = if g > 0.5 { 0.0018 } else { 0.0015 };
        let (cols, rows) = (self.cols(), self.rows());
        let (cx, cy) = (f64::from(cols) / 2.0, f64::from(rows - 1) * ROW / 2.0 - 1.0);
        let (hw, hh) = (f64::from(w) / 2.0, f64::from(h) * ROW / 2.0);
        // The south wall is always straight, for the gate.
        let j = |d: &mut Dice, a: f64, b: f64| d.between(a, b);
        let d = &mut self.dice;
        let corners: Corners = match d.below(4) {
            0 => vec![(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)],
            1 => {
                let (a, b) = (j(d, 0.6, 0.8), j(d, 0.62, 0.8));
                let (l, r) = (j(d, -0.25, 0.2), j(d, -0.25, 0.2));
                vec![(-a, -1.0), (a, -1.0), (1.0, r), (b, 1.0), (-b, 1.0), (-1.0, l)]
            }
            2 => {
                let (a, b) = (j(d, -0.95, -0.6), j(d, 0.6, 0.95));
                vec![(a, -1.0), (b, -1.0), (1.0, 1.0), (-1.0, 1.0)]
            }
            _ => {
                let (a, l, r) = (j(d, -0.25, 0.25), j(d, -0.55, -0.3), j(d, -0.55, -0.3));
                vec![(a, -1.0), (1.0, r), (0.92, 1.0), (-0.92, 1.0), (-1.0, l)]
            }
        };
        let corners: Corners = corners.into_iter().map(|(x, y)| (cx + x * hw, cy + y * hh)).collect();
        let since = self.since;
        let deep: Vec<f64> = (0..self.g.len()).map(|t| self.g.center(t)).map(|(x, y)| inset(&corners, x, y)).collect();
        let yard = self.add(1, "Courtyard", since);
        for (t, deep) in deep.iter().enumerate() {
            if *deep >= 1.9 {
                self.stamp(1, yard, &[t]);
            } else if *deep >= 0.0 {
                self.solid(1, &[t]);
            }
        }
        // The walk along the top of the wall, inside its parapet.
        let walk = self.add(0, "Wall walk", since);
        for (t, deep) in deep.iter().enumerate() {
            if (0.95..1.95).contains(deep) {
                self.stamp(0, walk, &[t]);
            } else if (0.0..0.95).contains(deep) {
                self.solid(0, &[t]);
            }
        }
        let mut names = TOWERS.to_vec();
        let reach = if g > 0.25 { 2 } else { 1 };
        let mut posts: Vec<(f64, f64)> = corners.clone();
        if g > 0.55 {
            for (i, a) in corners.iter().enumerate() {
                let b = corners[(i + 1) % corners.len()];
                let level = (a.1 - b.1).abs() < 2.0;
                let long = ((a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1)).sqrt();
                if long > 28.0 && !(level && a.1 > cy) {
                    posts.push(((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0));
                }
            }
        }
        let mut towers = Vec::new();
        for (i, (x, y)) in posts.iter().enumerate() {
            let (dx, dy) = (cx - x, cy - y);
            let long = (dx * dx + dy * dy).sqrt().max(1.0);
            let (x, y) = (x + dx / long * 1.2, y + dy / long * 1.2);
            let r = (y / ROW).round() as i32;
            let c = (x - 0.5 * f64::from(r.rem_euclid(2))).round() as i32;
            let Some(t) = self.g.tile(c, r) else { continue };
            let built = self.year(0.08 * i as f64);
            let name = names.swap_remove(self.dice.below(names.len().max(1)));
            let low = self.disc(1, "Tower", t, reach, built);
            let high = self.disc(0, "Tower room", t, reach, built);
            self.rooms[low as usize - 1].name = format!("{name} Tower");
            self.rooms[high as usize - 1].name = format!("{name} Tower loft");
            self.kept.extend(self.g.within(t, reach + 3));
            towers.push((c, r));
        }
        // The gate, off the middle of the south wall by a few steps.
        let foot =
            (0..rows).rev().find(|r| self.g.tile(cols / 2, *r).is_some_and(|t| deep[t] >= 0.0)).unwrap_or(rows - 4);
        let gc = cols / 2 + self.dice.below(7) as i32 - 3;
        let gate_year = self.year(0.3);
        let house = Rect { c0: gc - 7, r0: foot - 4, c1: gc + 7, r1: foot + 1 };
        for l in [0, 1] {
            let solid = self.spots(house.grow(1).tiles());
            self.solid(l, &solid);
        }
        let gate = self.put(1, "Gate passage", rect(gc - 1, house.r0, 3, 6), gate_year);
        self.put(1, "Guardroom", Rect { c1: gc - 3, ..house }, gate_year);
        self.put(1, "Porter's lodge", Rect { c0: gc + 3, ..house }, gate_year);
        self.put(0, "Portcullis room", house, gate_year);
        let gs = (gc - 6, house.r0 + 3);

        let big = |a: i32, more: f64| a + (more * g).round() as i32;
        let near = |x: f64, y: f64| (cx + x * hw, (cy + y * hh) / ROW);
        let flip = if self.dice.chance(0.5) { 1.0 } else { -1.0 };
        let keep = self.fit(1, yard, (big(13, 4.0), big(10, 3.0)), near(0.1 * flip, -0.62), 0.05);
        let mut under: Option<Rect> = None;
        if let Some(r) = keep {
            let at = self.stairwell(r);
            self.block(
                1,
                r,
                &[
                    ("Keep hall", 40.0),
                    ("Armory", 16.0),
                    ("Constable's room", 18.0),
                    ("Keep guardroom", 18.0),
                    ("Privy", 5.0),
                ],
                Side::South,
                &[at],
                since,
            );
            self.block(
                0,
                r,
                &[
                    ("Solar", 28.0),
                    ("Great chamber", 30.0),
                    ("Second chamber", 18.0),
                    ("Wardrobe", 9.0),
                    ("Privy", 5.0),
                    ("Page's room", 9.0),
                ],
                Side::South,
                &[at],
                since,
            );
            let mut below = vec![("Jailer's room", 26.0), ("Well room", 18.0), ("Storeroom", 18.0), ("Treasury", 12.0)];
            below.extend(vec![("Cell", 6.0); 2 + (g * 3.0).round() as usize]);
            self.block(2, r, &below, Side::South, &[at], since);
            self.stair(0, at);
            self.stair(1, at);
            under = Some(r);
        }
        let (hall_year, chapel_year, barrack_year) = (self.year(0.12), self.year(0.22), self.year(0.45));
        let faces = |s: f64| if s < 0.0 { Side::East } else { Side::West };
        let hall = self.fit(1, yard, (big(9, 2.0), big(18, 4.0)), near(-0.85 * flip, 0.1), 0.35);
        if let Some(r) = hall {
            let at = self.stairwell(r);
            self.block(
                1,
                r,
                &[("Great hall", 88.0), ("Kitchen", 28.0), ("Buttery", 9.0), ("Pantry", 8.0), ("Privy", 5.0)],
                faces(-flip),
                &[at],
                hall_year,
            );
            let r = Rect { r0: r.r0.max(at.1 - 5), r1: r.r1.min(at.1 + 5), ..r };
            self.block(
                2,
                r,
                &[("Wine cellar", 34.0), ("Grain store", 22.0), ("Ice room", 9.0)],
                faces(-flip),
                &[at],
                hall_year,
            );
            self.stair(1, at);
        }
        let chapel = self.fit(1, yard, (big(7, 1.0), big(11, 3.0)), near(0.85 * flip, -0.25), 0.35);
        if let Some(r) = chapel {
            let at = self.stairwell(r);
            self.block(1, r, &[("Castle chapel", 52.0), ("Chaplain's room", 12.0)], faces(flip), &[at], chapel_year);
            self.block(2, r, &[("Castle crypt", 40.0), ("Bishop's vault", 12.0)], faces(flip), &[at], chapel_year);
            self.stair(1, at);
        }
        type Shed = (i32, i32, f64, f64, &'static [(&'static str, f64)], u32);
        let mut rest: Vec<Shed> = vec![
            (big(8, 2.0), big(9, 3.0), 0.85, 0.6, &[("Stable", 48.0), ("Tack room", 9.0)], self.year(0.05)),
            (big(6, 1.0), 6, -0.75, 0.75, &[("Smithy", 30.0)], self.year(0.1)),
        ];
        if g > 0.2 {
            rest.push((8, 11, 0.7, 0.3, &[("Barracks", 52.0), ("Sergeants' room", 14.0)], barrack_year));
        }
        if g > 0.5 {
            rest.push((8, 7, -0.6, -0.7, &[("Garrison kitchen", 26.0), ("Bakehouse", 20.0)], barrack_year));
            rest.push((9, 6, 0.65, -0.75, &[("Herb garden", 54.0)], barrack_year));
        }
        for (w, h, x, y, wants, built) in rest {
            if let Some(r) = self.fit(1, yard, (w, h), near(x * flip, y), 0.35) {
                self.block(1, r, wants, faces(x * flip), &[], built);
            }
        }
        self.tidy(1, yard, &["Wood yard", "Kennel yard", "Midden yard"]);
        // The well where there is most room for it.
        let mut open: Vec<(usize, usize)> = Vec::new();
        for t in 0..self.g.len() {
            if self.levels[1].room[t] == yard {
                let round = self.g.within(t, 3);
                open.push((round.iter().filter(|n| self.levels[1].room[**n] == yard).count(), t));
            }
        }
        let far = |t: usize| self.g.distance(t, self.g.tile(gc, rows / 2).unwrap_or(0));
        if let Some(t) = open.iter().max_by_key(|(n, t)| (*n, Reverse(far(*t)))).map(|o| o.1) {
            self.sink(1, yard, t, 0, WATER);
        }
        for (i, at) in towers.iter().enumerate() {
            // Two towers in three have a stair; the rest are come at along the wall.
            if i % 3 != 2 {
                self.stair(0, *at);
            }
        }
        self.stair(0, gs);
        self.split_walk(walk, (cx, cy), (hw, hh));
        // A moat, bridged at the gate.
        if self.site.harbor || g > 0.4 || self.dice.chance(0.35) {
            let mut far = vec![u8::MAX; self.g.len()];
            let mut queue: VecDeque<usize> =
                (0..self.g.len()).filter(|t| self.levels[1].ground[*t] != OUTSIDE).collect();
            queue.iter().for_each(|t| far[*t] = 0);
            while let Some(t) = queue.pop_front() {
                for n in self.g.around(t) {
                    if far[t] < 3 && far[n] == u8::MAX {
                        far[n] = far[t] + 1;
                        self.levels[1].ground[n] = WATER;
                        queue.push_back(n);
                    }
                }
            }
            let bridge = self.add(1, "Bridge", gate_year);
            let planks = self.spots(rect(gc - 1, house.r1 + 2, 3, 3).tiles());
            self.stamp(1, bridge, &planks);
            self.log.push((
                self.year(0.35),
                bridge,
                "The moat was dug, and the ditch-diggers were paid in beer.".into(),
            ));
        }
        self.entry_through(gate, gc);
        self.open_up(gate);
        let cut = Dig { doors: (SECRET, SECRET), floor: EARTH, old: 1.0, winding: 0.2, apart: true };
        let ends = [
            ("Treasury", "Castle crypt"),
            ("Storeroom", "Castle crypt"),
            ("Well room", "Wine cellar"),
            ("Wine cellar", "Castle crypt"),
        ];
        for (a, b) in ends {
            let (Some(a), Some(b), Some(_)) = (self.find(2, a), self.find(2, b), under) else { continue };
            if let Some(way) = self.dig(2, a, Ok(b), cut) {
                self.own(2, "Hidden passage", &way, self.year(0.5));
                break;
            }
        }
    }

    /// Makes a passage already cut a room, with a name and a story.
    fn own(&mut self, level: usize, key: &str, tiles: &[usize], built: u32) {
        if !tiles.is_empty() {
            let id = self.add(level, key, built);
            self.stamp(level, id, tiles);
        }
    }

    /// The gate and the way over the bridge to it.
    fn entry_through(&mut self, gate: u16, col: i32) {
        self.entry(gate, true);
        let level = self.ground;
        let mut last = self.start;
        for r in 0..self.rows() {
            if let Some(t) = self.g.tile(col, r).filter(|t| self.levels[level].room[*t] == PATH) {
                last = t;
            }
        }
        self.start = last;
    }

    /// Each stretch of a wall walk is its own, named for its side.
    fn split_walk(&mut self, walk: u16, (cx, cy): (f64, f64), (hw, hh): (f64, f64)) {
        let mut first = true;
        let mut seen = vec![false; self.g.len()];
        let built = self.of(walk).built;
        for t in 0..self.g.len() {
            if seen[t] || self.levels[0].room[t] != walk {
                continue;
            }
            let mut body = vec![t];
            seen[t] = true;
            let mut i = 0;
            while i < body.len() {
                for n in self.g.around(body[i]) {
                    if self.levels[0].room[n] == walk && !std::mem::replace(&mut seen[n], true) {
                        body.push(n);
                    }
                }
                i += 1;
            }
            let id = if first { walk } else { self.add(0, "Wall walk", built) };
            first = false;
            self.stamp(0, id, &body);
            let (x, y) = self.g.center(body[body.len() / 2]);
            self.rooms[id as usize - 1].name = format!("{} wall walk", way((x - cx) / hw, (y - cy) / hh));
        }
    }

    // ---- what a history leaves ----

    fn tomb(&mut self) {
        let (cols, rows) = (self.scaled(48, 8.0, 0), self.scaled(48, 8.0, 0));
        self.size(cols, rows, &["Tomb", "Lower tomb"]);
        let since = self.since;
        let mid = cols / 2 + self.dice.below(5) as i32 - 2;
        let mut foot = rows - 4;
        let mut up = |me: &mut Self, key: &str, w: i32, h: i32| {
            let r = Rect { c0: mid - w / 2, r0: foot - h, c1: mid - w / 2 + w - 1, r1: foot - 1 };
            foot -= h + 1;
            me.put(0, key, r, since);
            r
        };
        up(self, "Forecourt", 9, 3);
        let long = 4 + self.dice.below(4) as i32;
        up(self, "Entrance passage", 2, long);
        let ante = up(self, "Outer chamber", 9, 5);
        let hall_w = self.scaled(6, 2.0, 0) * 2 + 1;
        let hall = up(self, "Pillared hall", hall_w, 8);
        let sham = up(self, "False tomb", 7, 4);
        let reach = 3;
        let deep = self.g.tile(mid, foot - 1 - reach).unwrap_or(0);
        self.disc(0, "Burial chamber", deep, reach as usize, since);
        let flip = if self.dice.chance(0.5) { 1 } else { -1 };
        let beside = |r: Rect, side: i32, w: i32, h: i32, down: i32| {
            let c0 = if side > 0 { r.c1 + 2 } else { r.c0 - 1 - w };
            rect(c0, r.r0 + down, w, h)
        };
        self.put(0, "Offering room", beside(ante, flip, 5, 4, 0), since);
        self.put(0, "Painters' room", beside(ante, -flip, 5, 4, 1), since);
        self.put(0, "Guardians' room", beside(hall, flip, 6, 5, 2), since);
        let store = beside(hall, -flip, 6, 4, 0);
        self.put(0, "Goods chamber", store, since);
        self.put(0, "Horse pit", beside(hall, -flip, 5, 3, 5), since);
        self.put(0, "Treasure chamber", beside(sham, flip, 5, 4, -1), since);
        let at = (beside(hall, flip, 6, 5, 2).middle().0, hall.r0 + 4);

        let below = self.year(0.0);
        self.put(1, "Lower landing", rect(at.0 - 2, at.1 - 1, 5, 4), below);
        self.stair(0, at);
        let court = self.find(0, "Forecourt").unwrap_or(1);
        self.entry(court, true);
        self.open_up(court);
        let bounds = Rect { c0: 5, r0: 5, c1: cols - 6, r1: rows - 7 };
        let mut wants = vec![
            ("Household graves", 26.0, 0.2),
            ("Flooded chamber", 34.0, 0.75),
            ("Unfinished chamber", 20.0, 0.95),
            ("Lower shrine", 34.0, 0.5),
            ("Embalmers' room", 16.0, 0.35),
            ("Boat chamber", 28.0, 0.9),
            ("Second grave", 14.0, 1.0),
        ];
        if self.grand < 0.35 {
            wants.remove(4);
        }
        self.delve(1, bounds, &wants, STONE, below);
        // Whoever robbed it came in through the back.
        let goal = if flip > 0 { rect(4, 4, 4, 4) } else { rect(cols - 9, 4, 4, 4) };
        let from = self.find(0, "Goods chamber");
        let dug = self.later();
        if let (Some(from), Some(t), true) = (from, self.g.tile(goal.middle().0, goal.middle().1), dug <= self.now) {
            let how = Dig { doors: (EARTH, EARTH), floor: EARTH, old: 1.0, winding: 1.0, apart: true };
            if let Some(way) = self.dig(0, from, Err(t), how) {
                for t in way.iter().take(3) {
                    self.levels[0].ground[*t] = RUBBLE;
                }
                self.own(0, "Robbers' tunnel", &way, dug);
            }
        }
    }

    /// The year after what happened here that somebody came back, which may not have come yet.
    fn later(&self) -> u32 {
        self.fell.unwrap_or(self.since) + 22 + self.seed % 57
    }

    /// Years since it was built, or since it was left.
    fn age(&self) -> u32 {
        match self.kind {
            "Lair" => u32::MAX,
            _ => self.now.saturating_sub(self.fell.unwrap_or(self.since)),
        }
    }

    fn ruin(&mut self) {
        let (cols, rows) = (self.scaled(52, 16.0, 4), self.scaled(42, 12.0, 2));
        self.size(cols, rows, &["Ruins", "Cellars"]);
        let since = self.since;
        let square = self.add(0, "Square", since);
        let (mx, my) = (f64::from(cols) / 2.0, f64::from(rows) * ROW / 2.0);
        let salt = self.seed;
        let inside: Vec<usize> = (0..self.g.len())
            .filter(|t| {
                let (x, y) = self.g.center(*t);
                let (dx, dy) = ((x - mx) / (mx - 3.5), (y - my) / (my - 3.0));
                (dx * dx + dy * dy).sqrt().max(dx.abs().max(dy.abs()) * 0.97)
                    < 1.0 + 0.16 * noise(salt, x * 0.11, y * 0.11, 3)
                    && !self.g.on_edge(*t)
            })
            .collect();
        self.stamp(0, square, &inside);
        let mut trades = RUIN_HOUSES.to_vec();
        let near = |x: f64, y: f64| (x * f64::from(cols), y * f64::from(rows));
        let mut stairs: Vec<(i32, i32)> = Vec::new();
        let hall = [("Market hall", 60.0), ("Weigh room", 14.0)];
        if let Some(r) = self.fit(0, square, (14, 8), near(0.5, 0.2), 0.0) {
            let at = self.stairwell(r);
            self.block(0, r, &hall, Side::South, &[at], self.year(0.3));
            stairs.push(at);
        }
        if let Some(r) = self.fit(0, square, (6, 7), near(0.78, 0.3), 0.0) {
            self.block(0, r, &[("Shrine", 42.0)], Side::South, &[], since);
        }
        let many = 6 + (self.grand * 5.0) as usize;
        for i in 0..many {
            let turn = (i as f64 + 0.3) / many as f64 * std::f64::consts::TAU;
            let (x, y) = (0.5 + 0.36 * libm::sin(turn), 0.5 + 0.36 * libm::cos(turn));
            let (w, h) = (6 + self.dice.below(5) as i32, 5 + self.dice.below(4) as i32);
            let Some(r) = self.fit(0, square, (w, h), near(x, y), 0.0) else { continue };
            let name = trades.swap_remove(self.dice.below(trades.len().max(1)));
            let at = self.stairwell(r);
            let cellar = stairs.len() < 3 && i % 2 == 0;
            let wells: &[(i32, i32)] = if cellar { &[at] } else { &[] };
            let built = self.year(0.1 * i as f64);
            let front = match way(x - 0.5, y - 0.5) {
                "East" => Side::West,
                "West" => Side::East,
                "South" => Side::North,
                _ => Side::South,
            };
            let size = f64::from(w * h);
            let from = self.rooms.len();
            self.block(0, r, &[(name, size * 0.6), ("Back room", size * 0.35)], front, wells, built);

            for room in self.rooms[from..].iter_mut().filter(|r| r.sort.key == "Back room") {
                room.name = format!("{} back room", name.trim_end_matches(" house").trim_end_matches("house"));
            }
            if cellar {
                stairs.push(at);
            }
        }
        self.tidy(0, square, &["Overgrown plot", "Old orchard", "Family graves"]);
        if let Some(t) = self.g.tile(cols / 2, rows / 2) {
            (0..8).any(|i| self.sink(0, square, t + i, 0, WATER));
        }
        for at in &stairs {
            self.put(1, "House cellar", rect(at.0 - 2, at.1 - 1, 5, 4), self.year(0.1));
            self.stair(0, *at);
        }
        self.entry(square, false);
        self.open_up(square);
        let bounds = Rect { c0: 4, r0: 4, c1: cols - 5, r1: rows - 5 };
        let wants = [
            ("Cistern", 36.0, 0.5),
            ("Grain pit", 18.0, 0.8),
            ("Drain", 12.0, 0.2),
            ("Digging", 20.0, 0.9),
            ("Tannery vats", 24.0, 0.3),
            ("Cache", 9.0, 0.7),
            ("Refuge", 24.0, 0.5),
        ];
        self.delve(1, bounds, &wants, STONE, self.year(0.4));
        self.decay(0, 0.5, 3 + (self.grand * 2.0) as usize);
        self.decay(1, 0.25, 1);
        // Weeds have the streets.
        let salt = self.seed ^ 77;
        for t in 0..self.g.len() {
            let (x, y) = self.g.center(t);
            let l = &mut self.levels[0];
            if l.room[t] == square && l.ground[t] == YARD && noise(salt, x * 0.14, y * 0.14, 2) > 0.05 {
                l.ground[t] = GARDEN;
            }
        }
    }

    fn relic(&mut self) {
        let (cols, rows) = (self.scaled(50, 14.0, 4), self.scaled(40, 12.0, 2));
        self.size(cols, rows, &["Vault"]);
        let since = self.since;
        let mid = cols / 2 + self.dice.below(9) as i32 - 4;
        let mouth = self.put(0, "Old way in", rect(mid - 2, rows - 8, 5, 4), since);
        self.entry(mouth, true);
        let bounds = Rect { c0: 4, r0: 4, c1: cols - 5, r1: rows - 9 };
        let mut wants = vec![
            ("Empty store", 20.0, 0.05),
            ("Wardens' room", 20.0, 0.2),
            ("Hall of six doors", 48.0, 0.4),
            ("Wardens' shrine", 22.0, 0.55),
            ("False vault", 24.0, 1.0),
            ("Flooded chamber", 34.0, 0.7),
            ("Wardens' graves", 16.0, 0.85),
            ("Masons' yard", 22.0, 0.35),
            ("Well chamber", 18.0, 0.6),
            ("Weighing room", 14.0, 0.9),
            ("Vault", 26.0, 0.9),
        ];
        if self.grand < 0.4 {
            wants.remove(8);
        }
        self.delve(0, bounds, &wants, STONE, since);
        self.pits(0, 2);
    }

    /// Holes in the floor of passages, where nobody would step round them in the dark.
    fn pits(&mut self, level: usize, many: usize) {
        let l = &self.levels[level];
        let lone = |t: usize| {
            l.room[t] == PATH
                && l.ground[t] == STONE
                && self.g.around(t).filter(|n| walkable(l.ground[*n])).count() == 2
        };
        let mut can: Vec<usize> =
            (0..self.g.len()).filter(|t| lone(*t) && self.g.around(*t).all(|n| l.ground[n] != DOOR)).collect();
        for _ in 0..many {
            if can.is_empty() {
                return;
            }
            let t = can.swap_remove(self.dice.below(can.len()));
            self.levels[level].ground[t] = PIT;
            can.retain(|o| self.g.distance(*o, t) > 8);
        }
    }

    fn grave(&mut self) {
        let (cols, rows) = (self.scaled(50, 14.0, 4), self.scaled(38, 12.0, 2));
        self.size(cols, rows, &["Burial ground", "Charnel vaults"]);
        let since = self.since;
        let yard = self.add(0, "Burial ground", since);
        let area = Rect { c0: 4, r0: 3, c1: cols - 5, r1: rows - 6 };
        let cut = self.dice.between(4.0, 9.0);
        let inside: Vec<usize> = self
            .spots(area.tiles())
            .into_iter()
            .filter(|t| {
                let (c, r) = self.g.at(*t);
                let (c, r) = (c as i32, r as i32);
                let corner = (c - area.c0).min(area.c1 - c) + (r - area.r0).min(area.r1 - r);
                f64::from(corner) >= cut
            })
            .collect();
        self.stamp(0, yard, &inside);
        self.fence(0, yard);
        let near = |x: f64, y: f64| (x * f64::from(cols), y * f64::from(rows));
        let flip = self.dice.chance(0.5);
        let side = |x: f64| if flip { 1.0 - x } else { x };
        let mut stairs = Vec::new();
        if let Some(r) = self.fit(0, yard, (9, 11), near(0.5, 0.1), 0.0) {
            let at = self.stairwell(r);
            self.block(0, r, &[("Mortuary chapel", 66.0), ("Bearers' room", 16.0)], Side::South, &[at], since);
            stairs.push(at);
        }
        if let Some(r) = self.fit(0, yard, (9, 6), near(side(0.12), 0.85), 0.2) {
            self.block(0, r, &[("Gravedigger's house", 30.0), ("Tool room", 14.0)], Side::North, &[], since);
        }
        if let Some(r) = self.fit(0, yard, (6, 5), near(side(0.9), 0.4), 0.2) {
            let at = self.stairwell(r);
            self.block(0, r, &[("Lime house", 30.0)], Side::West, &[at], since);
            stairs.push(at);
        }
        self.tidy(0, yard, &[]);
        // The pits lie in rows, the last one short.
        let mut rows_dug = 0;
        for r in (area.r0 + 3..area.r1 - 3).step_by(5) {
            for (a, b) in [(area.c0 + 5, cols / 2 - 3), (cols / 2 + 3, area.c1 - 5)] {
                let line = self.spots(rect(a, r, b - a, 2).tiles());
                let clear = |t: &usize| {
                    self.levels[0].room[*t] == yard && self.g.around(*t).all(|n| self.levels[0].room[n] == yard)
                };
                let good: Vec<usize> = line.into_iter().filter(clear).collect();
                if good.len() < 10 {
                    continue;
                }
                if rows_dug == 11 {
                    continue;
                }
                rows_dug += 1;
                let row = self.add(0, "Long grave", since);
                self.stamp(0, row, &good);
            }
        }
        if rows_dug > 0 {
            let open = self.rooms.len();
            self.rooms[open - 1].sort = sort("Unfilled grave");
            self.rooms[open - 1].name = "Unfilled grave".into();
            let id = open as u16;
            for t in 0..self.g.len() {
                if self.levels[0].room[t] == id {
                    self.levels[0].ground[t] = PIT;
                }
            }
        }
        let below = since;
        for (i, at) in stairs.iter().enumerate() {
            let key = if i == 0 { "Chapel undercroft" } else { "Lime cellar" };
            self.put(1, key, rect(at.0 - 3, at.1 - 2, 7, 5), below);
            self.stair(0, *at);
        }
        self.entry(yard, false);
        self.open_up(yard);
        let bounds = Rect { c0: 4, r0: 4, c1: cols - 5, r1: rows - 5 };
        let wants = [
            ("Bone hall", 44.0, 0.5),
            ("Physicians' room", 22.0, 0.3),
            ("Closed ward", 34.0, 0.15),
            ("Room of names", 18.0, 0.6),
            ("Cart tunnel", 16.0, 0.0),
            ("Skull room", 18.0, 0.9),
            ("Collapsed vault", 22.0, 0.8),
            ("Unmarked room", 14.0, 0.2),
        ];
        self.delve(1, bounds, &wants, STONE, below);
        self.weather(0, yard);
    }

    /// Bare earth showing through the grass of open ground.
    fn weather(&mut self, level: usize, id: u16) {
        let salt = self.seed ^ 31;
        for t in 0..self.g.len() {
            let (x, y) = self.g.center(t);
            let l = &mut self.levels[level];
            if l.room[t] == id && l.ground[t] == GARDEN && noise(salt, x * 0.17, y * 0.17, 2) > 0.22 {
                l.ground[t] = EARTH;
            }
        }
    }

    fn battlefield(&mut self) {
        let (cols, rows) = (self.scaled(58, 12.0, 4), self.scaled(44, 10.0, 2));
        self.size(cols, rows, &["Field", "Barrow"]);
        let since = self.since;
        let field = self.add(0, "The field", since);
        let (mx, my) = (f64::from(cols) / 2.0, f64::from(rows) * ROW / 2.0);
        let salt = self.seed;
        let all: Vec<usize> = (0..self.g.len())
            .filter(|t| {
                let (x, y) = self.g.center(*t);
                let (dx, dy) = ((x - mx) / (mx - 2.0), (y - my) / (my - 2.0));
                dx.abs().max(dy.abs()).max((dx.abs() + dy.abs()) * 0.66) < 1.0 + 0.1 * noise(salt, x * 0.1, y * 0.1, 2)
                    && !self.g.on_edge(*t)
            })
            .collect();
        self.stamp(0, field, &all);
        // The camp: a bank with a ditch outside it and two gaps to come in by.
        let flip = self.dice.chance(0.5);
        let (cx, cy) = (mx * if flip { 1.36 } else { 0.64 }, my * 1.02);
        let (hw, hh) = (mx * 0.5, my * 0.72);
        let j = |d: &mut Dice| d.between(0.85, 1.05);
        let shape = [(-0.7, -1.0), (0.7, -1.0), (1.0, 0.0), (0.7, 1.0), (-0.7, 1.0), (-1.0, 0.0)];
        let mut corners: Corners = Vec::new();
        for (x, y) in shape {
            let (a, b) = (j(&mut self.dice), j(&mut self.dice));
            corners.push((cx + x * hw * a, cy + y * hh * b));
        }
        let camp = self.add(0, "Camp", since);
        for t in 0..self.g.len() {
            let (x, y) = self.g.center(t);
            let deep = inset(&corners, x, y);
            let gap = (x - cx).abs() < 1.6 || (y - cy).abs() < 1.4 && (x > cx) != flip;
            if self.levels[0].room[t] != field {
                continue;
            }
            if deep >= 1.0 {
                self.stamp(0, camp, &[t]);
            } else if deep >= 0.0 && !gap {
                self.solid(0, &[t]);
            } else if (-2.0..0.0).contains(&deep) && !gap {
                self.levels[0].ground[t] = PIT;
            }
        }
        let tent = |me: &mut Self, key: &str, x: f64, y: f64, reach: usize| {
            let r = ((cy + y * hh) / ROW).round() as i32;
            let c = (cx + x * hw - 0.5 * f64::from(r.rem_euclid(2))).round() as i32;
            let Some(t) = me.g.tile(c, r) else { return };
            let round = me.g.within(t, reach + 2);
            if round.len() == 1 + 3 * (reach + 2) * (reach + 3) && round.iter().all(|t| me.levels[0].room[*t] == camp) {
                me.disc(0, key, t, reach, since);
            }
        };
        let s = if flip { -1.0 } else { 1.0 };
        tent(self, "Commander's tent", 0.02, 0.0, 2);
        tent(self, "Surgeons' tent", 0.42 * s, 0.4, 2);
        tent(self, "Cook tent", -0.42 * s, 0.38, 1);
        tent(self, "Paymaster's tent", 0.42 * s, -0.4, 1);
        tent(self, "Soldiers' tent", -0.36 * s, -0.5, 1);
        tent(self, "Soldiers' tent", -0.56 * s, -0.04, 1);
        tent(self, "Soldiers' tent", 0.0, 0.64, 1);

        self.tidy(0, camp, &[]);
        self.tidy(0, field, &[]);
        // The barrow stands on the other side of the field.
        let bx = if flip { mx * 0.42 } else { mx * 1.6 };
        let br = rows * 2 / 5;
        let bc = bx.round() as i32;
        let mut stairs = Vec::new();
        if let Some(t) = self.g.tile(bc, br) {
            let mound: Vec<usize> =
                self.g.within(t, 6).into_iter().filter(|n| self.levels[0].room[*n] == field).collect();
            self.solid(0, &mound);
            let r = rect(bc - 1, br - 1, 3, 4);
            let id = self.put(0, "Barrow mouth", r, since);
            let door = self.spots(rect(bc, br + 3, 1, 5).tiles());
            for t in door {
                if self.levels[0].room[t] == 0 {
                    self.levels[0].room[t] = PATH;
                    self.levels[0].ground[t] = EARTH;
                }
            }
            if let Some(t) = self.g.tile(bc, br + 3) {
                self.levels[0].ground[t] = DOOR;
            }
            debug_assert!(id > 0);
            stairs.push((bc, br));
        }
        // What was too heavy to carry off lies where it fell apart.
        for _ in 0..5 {
            let (c, r) = (self.dice.below(cols as usize) as i32, self.dice.below(rows as usize) as i32);
            let Some(t) = self.g.tile(c, r) else { continue };
            let open: Vec<usize> =
                self.g.within(t, 1).into_iter().filter(|n| self.levels[0].room[*n] == field).collect();
            if open.len() == 7 {
                for t in open {
                    if self.levels[0].ground[t] != PIT && self.dice.chance(0.6) {
                        self.levels[0].ground[t] = RUBBLE;
                    }
                }
            }
        }
        let below = since;
        for at in &stairs {
            self.put(1, "Barrow steps", rect(at.0 - 2, at.1 - 2, 5, 5), below);
            self.stair(0, *at);
        }
        self.entry(field, false);
        self.open_up(field);
        let reach = 34.min(cols - 10);
        let c0 = (bc - reach / 2).clamp(4, cols - 5 - reach);
        let bounds = Rect { c0, r0: 4, c1: c0 + reach, r1: rows - 5 };
        let wants = [
            ("Hall of the dead", 48.0, 0.75),
            ("Captains' chamber", 22.0, 1.0),
            ("Enemy pit", 26.0, 0.35),
            ("Sappers' gallery", 14.0, 0.0),
            ("Weapon store", 16.0, 0.6),
            ("Banner room", 14.0, 0.9),
            ("War chest", 8.0, 0.8),
        ];
        self.delve(1, bounds, &wants, EARTH, below);
        self.weather(0, field);
    }

    fn lair(&mut self) {
        let (cols, rows) = (self.scaled(52, 14.0, 6), self.scaled(40, 12.0, 4));
        self.size(cols, rows, &["Cave", "Deep cave"]);
        let upper = self.cave(0, 0.445);
        let lower = self.cave(1, 0.465);
        // Down where both have floor, as far in as may be.
        let mut both: Vec<usize> = upper.iter().copied().filter(|t| lower.binary_search(t).is_ok()).collect();
        let roomy = |l: &Level, t: usize| self.g.around(t).all(|n| walkable(l.ground[n]));
        both.retain(|t| roomy(&self.levels[0], *t) && roomy(&self.levels[1], *t));
        let first = both.iter().copied().min_by_key(|t| self.g.at(*t).1);
        // The mouth, at the south, and the way out of it to the edge of the map.
        let mouth =
            upper.iter().copied().max_by_key(|t| (self.g.at(*t).1, Reverse(self.g.at(*t).0.abs_diff(self.g.cols / 2))));
        let mouth = mouth.unwrap_or(0);
        let (c, r) = self.g.at(mouth);
        self.start = mouth;
        for r in r + 1..self.g.rows {
            for c in c..=c + usize::from(r % 2 == 0) {
                if let Some(t) = self.g.tile(c as i32, r as i32).filter(|t| self.levels[0].room[*t] == 0) {
                    self.levels[0].room[t] = PATH;
                    self.levels[0].ground[t] = EARTH;
                    self.start = t;
                }
            }
        }
        self.way_in = mouth;
        self.chambers(0, &upper, mouth, &LAIR_ABOVE);
        let down = first.unwrap_or(mouth);
        self.chambers(1, &lower, down, &LAIR_BELOW);
        let wide = self.cols();
        let spot = |t: usize| (t as i32 % wide, t as i32 / wide);
        self.stair(0, spot(down));
        let quiet = |t: &usize| self.of(self.levels[1].room[*t]).sort.key != "Den";
        let second = both.iter().copied().filter(quiet).max_by_key(|t| (self.g.distance(*t, down), *t));
        if let Some(t) = second.filter(|t| self.g.distance(*t, down) > 14) {
            self.stair(0, spot(t));
        }
        let den = self.rooms.iter().rposition(|r| r.level == 1).map(|i| i as u16 + 1);
        let bounds = Rect { c0: 4, r0: 4, c1: cols - 5, r1: rows - 5 };
        if den.is_some() {
            // A dry pocket behind a fall of stones that anyone would take for the end of the cave.
            self.pocket(1, bounds);
        }
    }
}

const LAIR_ABOVE: [&str; 12] = [
    "Cave mouth",
    "Outer cave",
    "Old camp",
    "Bone slope",
    "Narrows",
    "Pool cave",
    "Swallow hole",
    "Larder",
    "Echo chamber",
    "Chimney",
    "Twisting way",
    "Sleeping cave",
];
const LAIR_BELOW: [&str; 10] = [
    "Foot of the shaft",
    "Wet gallery",
    "Painted cave",
    "Dripstone hall",
    "Underground pool",
    "Fallen gallery",
    "Clay floor",
    "Bat roost",
    "Low crawl",
    "Den",
];

impl Draft<'_> {
    /// The largest open part of a cave worn at random, in tile order; `fill` is the share that starts as rock.
    fn cave(&mut self, level: usize, fill: f64) -> Vec<usize> {
        let g = self.g;
        let mut best: Vec<usize> = Vec::new();
        for _ in 0..5 {
            let deep = |t: usize| {
                let (c, r) = g.at(t);
                c.min(g.cols - 1 - c).min(r).min(g.rows - 1 - r)
            };
            let mut rock: Vec<bool> = (0..g.len())
                .map(|t| {
                    let edge = deep(t);
                    edge < 3 || self.dice.chance(fill + if edge < 6 { 0.08 } else { 0.0 })
                })
                .collect();
            for round in 0..5 {
                let next = (0..g.len()).map(|t| {
                    let near = g.around(t).filter(|n| rock[*n]).count() + usize::from(rock[t]);
                    deep(t) < 3 || near >= 4 || (round < 2 && near == 0)
                });
                rock = next.collect();
            }
            let mut seen = rock.clone();
            for t in 0..g.len() {
                if seen[t] {
                    continue;
                }
                seen[t] = true;
                let mut body = vec![t];
                let mut i = 0;
                while i < body.len() {
                    for n in g.around(body[i]) {
                        if !std::mem::replace(&mut seen[n], true) {
                            body.push(n);
                        }
                    }
                    i += 1;
                }
                if body.len() > best.len() {
                    best = body;
                }
            }
            if best.len() * 100 > g.len() * 34 {
                break;
            }
        }
        if best.len() < 30 {
            let (c, r) = (g.cols / 2, g.rows / 2);
            best = g.within(r * g.cols + c, 5);
        }
        for _ in 0..2 {
            self.squeeze(&mut best);
        }
        let id = self.add(level, "Cave", self.since);
        self.stamp(level, id, &best);
        best.sort_unstable();
        best
    }

    /// Opens a crack between two parts of a cave that are near each other and a long way round, so there is another way back.
    fn squeeze(&mut self, cave: &mut Vec<usize>) {
        let g = self.g;
        let mut inside = vec![false; g.len()];
        cave.iter().for_each(|t| inside[*t] = true);
        for _ in 0..12 {
            let from = cave[self.dice.below(cave.len())];
            if g.around(from).all(|n| inside[n]) {
                continue;
            }
            let mut steps = vec![u32::MAX; g.len()];
            steps[from] = 0;
            let mut queue = VecDeque::from([from]);
            while let Some(t) = queue.pop_front() {
                for n in g.around(t) {
                    if inside[n] && steps[n] == u32::MAX {
                        steps[n] = steps[t] + 1;
                        queue.push_back(n);
                    }
                }
            }
            let near = g.within(from, 6);
            let Some(to) =
                near.into_iter().filter(|t| inside[*t] && steps[*t] > 24).min_by_key(|t| (g.distance(from, *t), *t))
            else {
                continue;
            };
            let (x, y) = g.center(to);
            let mut at = from;
            while at != to {
                let off = |t: &usize| {
                    let (cx, cy) = g.center(*t);
                    (((cx - x) * (cx - x) + (cy - y) * (cy - y)) * 1e6) as u64
                };
                at = g.around(at).min_by_key(off).unwrap_or(to);
                if !std::mem::replace(&mut inside[at], true) {
                    cave.push(at);
                }
            }
            return;
        }
    }

    /// Parts a cave where it narrows, and says what each part is by how far in it lies.
    fn chambers(&mut self, level: usize, tiles: &[usize], from: usize, keys: &[&str]) {
        let g = self.g;
        let whole = self.levels[level].room[tiles[0]];
        let mut wide = vec![0u32; g.len()];
        let mut queue: VecDeque<usize> = VecDeque::new();
        let inside: HashSet<usize> = tiles.iter().copied().collect();
        for t in tiles {
            wide[*t] = u32::MAX;
        }
        for t in tiles {
            if g.around(*t).any(|n| !inside.contains(&n)) {
                wide[*t] = 1;
                queue.push_back(*t);
            }
        }
        while let Some(t) = queue.pop_front() {
            for n in g.around(t) {
                if wide[n] == u32::MAX {
                    wide[n] = wide[t] + 1;
                    queue.push_back(n);
                }
            }
        }
        let mut order = tiles.to_vec();
        order.sort_by_key(|t| (Reverse(wide[*t]), *t));
        let mut seeds: Vec<usize> = vec![from];
        for t in order {
            if seeds.len() >= keys.len() {
                break;
            }
            if wide[t] >= 2 && seeds.iter().all(|s| g.distance(*s, t) >= 9) {
                seeds.push(t);
            }
        }
        let mut part = vec![usize::MAX; g.len()];
        let mut queue: VecDeque<usize> = seeds.iter().copied().collect();
        seeds.iter().enumerate().for_each(|(i, s)| part[*s] = i);
        while let Some(t) = queue.pop_front() {
            for n in g.around(t) {
                if part[n] == usize::MAX && inside.contains(&n) {
                    part[n] = part[t];
                    queue.push_back(n);
                }
            }
        }
        // How far in each part is, by the tiles walked.
        let mut steps = vec![u32::MAX; g.len()];
        steps[from] = 0;
        let mut queue = VecDeque::from([from]);
        let mut deep = vec![u32::MAX; seeds.len()];
        while let Some(t) = queue.pop_front() {
            deep[part[t]] = deep[part[t]].min(steps[t]);
            for n in g.around(t).filter(|n| inside.contains(n)) {
                if steps[n] == u32::MAX {
                    steps[n] = steps[t] + 1;
                    queue.push_back(n);
                }
            }
        }
        let mut by_depth: Vec<usize> = (0..seeds.len()).collect();
        by_depth.sort_by_key(|i| (deep[*i], *i));
        let last = by_depth.len() - 1;
        let span = |i: usize| tiles.iter().filter(|t| part[**t] == i).map(|t| wide[*t]).max().unwrap_or(0);
        let mut named: Vec<&str> = (0..=last)
            .map(|place| match place {
                0 => keys[0],
                _ if place == last => keys[keys.len() - 1],
                _ => keys[(1 + (place - 1) * (keys.len() - 2) / (last - 1).max(1)).min(keys.len() - 2)],
            })
            .collect();
        // A narrow place is called one, and a pool is where there is room for it.
        for (tight, wanted) in
            [(true, "Narrows"), (true, "Low crawl"), (false, "Pool cave"), (false, "Underground pool")]
        {
            let Some(at) = named.iter().position(|n| *n == wanted) else { continue };
            let fixed =
                |i: &usize| *i != at && (named[*i].contains("pool") || matches!(named[*i], "Narrows" | "Low crawl"));
            let middle = (1..last).filter(|i| !fixed(i)).min_by_key(|i| {
                let s = span(by_depth[*i]) as i64;
                (if tight { s } else { -s }, *i)
            });
            if let Some(m) = middle {
                named.swap(at, m);
            }
        }
        for (place, i) in by_depth.iter().enumerate() {
            let mine: Vec<usize> = tiles.iter().copied().filter(|t| part[*t] == *i).collect();
            let key = named[place];
            let id = if place == 0 {
                self.rooms[whole as usize - 1] =
                    Room { sort: sort(key), name: key.into(), level, built: self.since, fallen: None, deep: u32::MAX };
                whole
            } else {
                self.add(level, key, self.since)
            };
            self.stamp(level, id, &mine);
            let middle = mine.iter().copied().max_by_key(|t| (wide[*t], *t)).unwrap_or(from);
            if self.of(id).sort.is(POOL) {
                (0..3).rev().any(|n| self.sink(level, id, middle, n, WATER));
            } else if wide[middle] >= 4 && key != "Den" {
                self.sink(level, id, middle, 0, WALL);
            }
        }
    }

    /// A small room off by itself, past what looks like the end.
    fn pocket(&mut self, level: usize, bounds: Rect) {
        let mut best: Option<(u32, usize)> = None;
        let mut far = vec![u32::MAX; self.g.len()];
        let mut queue: VecDeque<usize> = (0..self.g.len()).filter(|t| self.levels[level].room[*t] != 0).collect();
        queue.iter().for_each(|t| far[*t] = 0);
        while let Some(t) = queue.pop_front() {
            for n in self.g.around(t) {
                if far[n] == u32::MAX {
                    far[n] = far[t] + 1;
                    queue.push_back(n);
                }
            }
        }
        for _ in 0..200 {
            let c = bounds.c0 + self.dice.below(bounds.w().max(1) as usize) as i32;
            let r = bounds.r0 + self.dice.below(bounds.h().max(1) as usize) as i32;
            let Some(t) = self.g.tile(c, r) else { continue };
            if (5..99).contains(&far[t]) && best.is_none_or(|b| far[t] < b.0) {
                best = Some((far[t], t));
            }
        }
        let Some((_, t)) = best else { return };
        let id = self.disc(level, "Dry pocket", t, 1, self.since);
        let mut rooms: Vec<(usize, u16)> = Vec::new();
        for (n, r) in self.levels[level].room.iter().enumerate().filter(|(_, r)| **r != 0 && **r != id && **r != PATH) {
            rooms.push((self.g.distance(n, t), *r));
        }
        let Some((_, near)) = rooms.into_iter().min() else { return };
        let how = Dig { doors: (SECRET, CAVE), floor: CAVE, old: 1.0, winding: 0.5, apart: true };
        if self.dig(level, near, Ok(id), how).is_none() {
            let mine: Vec<usize> = self.g.within(t, 2);
            self.solid(level, &mine);
        }
    }
}

const TOWERS: [&str; 12] = [
    "Heron",
    "Bell",
    "Salt",
    "Widow's",
    "Owl",
    "Old",
    "Leaning",
    "Archers'",
    "Beacon",
    "Apple",
    "Prisoners'",
    "King's",
];
const INN_ROOMS: [&str; 14] = [
    "Swan",
    "Heron",
    "Plow",
    "Badger",
    "Pear Tree",
    "Magpie",
    "Three Eels",
    "Lantern",
    "Old Goat",
    "Hare",
    "Trout",
    "Bellows",
    "Walnut",
    "Thistle",
];
const RUIN_HOUSES: [&str; 12] = [
    "Baker's house",
    "Cooper's house",
    "Dyer's house",
    "Smith's house",
    "Weaver's house",
    "Carter's house",
    "Potter's house",
    "Midwife's house",
    "Brewer's house",
    "Schoolhouse",
    "Tanner's house",
    "Magistrate's house",
];

// ---- the words ----

/// The first stands in for one that isn't here.
static SORTS: &[Sort] = &[
    s("Room", WOOD, T, &[], &["Nobody can say what this room was for."]),
    s("Cave", CAVE, T, &[], &["The rock is wet and the floor slopes."]),
    // A house.
    s("Hall", WOOD, T | F, &[], &[
        "[20+] The hearth is on the long wall, and the pot over it has been kept warm since {elder} was alive.",
        "One long table, two benches and a chair with arms that only {owner} sits in.",
        "The family eats, quarrels and does its accounts in here, all at the one table.",
        "Boots stand in a row by the door, one pair more than there are people living here.",
    ]),
    s("Kitchen", STONE, T | O, &["Hall", "Great hall", "Taproom", "Refectory", "Entrance hall", "Courtyard", "Kitchen yard", "Inn yard", "Garden"], &[
        "{cook} runs this kitchen with a ladle, and the ladle has dents in it.",
        "The fire is never let out, so {hand} sleeps beside it from the first frost to the last.",
        "Onions, two hams and a brace of hares hang from the beam, and everyone taller than {cook} has hit their head on them.",
        "The bread oven is big enough to hide in, and {kin} did so once, for a bet.",
        "The knives are counted at night, ever since one of them went missing.",
    ]),
    s("Pantry", STONE, 0, &["Kitchen", "Buttery", "Farm kitchen", "Great kitchen", "Servants' hall", "Family room", "Miller's kitchen"], &[
        "Flour in one bin, oats in the other, and a cat paid in fish to look after both.",
        "The shelf paper is old letters turned face down, and some of them can still be read.",
        "Six cheeses are on the shelf and seven on the list.",
        "[5+] Crocks of pickled things stand three deep, and nobody has seen the back row in years.",
        "The door has a lock on it now, and {cook} wears the key.",
    ]),
    s("Privy", STONE, O, &["Kitchen", "Hall", "Landing", "Upper passage", "Taproom", "Gallery", "Great chamber", "Keep hall", "Workshop", "Great hall", "Royal bedchamber", "Long gallery", "Refectory"], &[
        "A plank with one hole in it, over a drop. The draft is considerable.",
        "Somebody has scratched a very good likeness of {steward} into the plaster.",
        "The bolt is on the inside and the hinge is loose, so visitors sing.",
        "The shaft comes out above the ditch, and it is wide enough for a thin person who minds nothing.",
        "A bunch of lavender hangs on the door, doing what it can.",
    ]),
    s("Workroom", WOOD, T, &["Hall"], &[
        "{kin} mends nets, boots and clocks in here for half the street.",
        "The loom takes up most of the floor, with a red cloth on it that nobody has ordered.",
        "Tools hang on the wall, each over its own painted outline. One outline is empty.",
    ]),
    s("Parlor", WOOD, T, &["Hall", "Great hall", "Farm kitchen"], &[
        "The good chairs are in here, under sheets, waiting for a visitor worth uncovering them for.",
        "This room is kept for weddings, funerals and {rival}, who is never asked to sit.",
        "A painted {elder} looks down from over the mantel, having paid the painter to leave out the scar.",
        "The clock was a wedding present and strikes one more than the hour.",
    ]),
    s("Landing", WOOD, T, &[], &[
        "The third stair from the top creaks, and everyone who lives here steps over it.",
        "A chest of blankets stands under the window, with a view of whoever is at the door.",
        "A lamp is left burning here at night, turned low, for somebody who comes in late.",
        "[60+] The banister has been polished by three generations of children.",
    ]),
    s("Bedchamber", WOOD, 0, &["Landing", "Hall", "Parlor", "Family room", "Bin floor"], &[
        "The bed was built in here and will have to be burned or buried in here.",
        "{owner} sleeps on the side by the door, with a cudgel under it.",
        "A chest at the foot of the bed holds winter clothes and, under them, {elder}'s letters.",
        "The mattress is new and the bed is not, and between them is a purse for emergencies.",
    ]),
    s("Children's room", WOOD, 0, &["Landing", "Hall", "Parlor", "Farm kitchen"], &[
        "Three children share a bed, and the smallest one hears everything that is said downstairs.",
        "The floor is a battlefield of wooden horses. The horses are winning.",
        "[15+] Heights are notched on the doorpost, and one of the names stops at seven years old.",
    ]),
    s("Loft", WOOD, 0, &["Landing"], &[
        "Apples are laid out on straw, none touching the next.",
        "Everything the family can't use and won't sell is up here, with a path through it.",
        "Pigeons get in under the eaves, and {hand} is paid by the bird.",
    ]),
    s("Servant's room", WOOD, 0, &["Landing", "Kitchen"], &[
        "{hand} has a bed, a hook and a candle a week, and has asked for a second hook.",
        "{hand} is saving to leave, and keeps the money in a boot.",
    ]),
    s("Cellar", EARTH, T, &[], &[
        "Turnips in sand, small beer in barrels, and a puddle that comes back however often it is mopped.",
        "The walls are older than the house, and nobody knows what stood here before.",
        "Firewood for one winter is stacked to the ceiling, which was not how much there was yesterday.",
    ]),
    s("Hidden closet", STONE, H, &["Cellar"], &[
        "A space the size of a wardrobe behind the shelves, with a stool in it, a jug and a blanket. The water in the jug is fresh.",
        "{elder} kept two sets of accounts, and this is where the true ones are.",
        "A child's coat, a silver cup and a dagger are laid out on a shelf here, dusted.",
    ]),
    s("Garden", GARDEN, T | SKY, &["Kitchen", "Hall"], &[
        "Beans, leeks and a pear tree that hangs over the neighbor's wall and is discussed in court.",
        "The earth in one corner has been dug over twice this year, and nothing is planted there.",
        "Bees are kept against the south wall, and are told the news before anyone else is.",
    ]),
    // A shop.
    s("Shop floor", WOOD, T | F, &[], &[
        "The counter runs the width of the room, with {goods} behind it and {owner} in front, talking.",
        "The shutters let down to make a stall, and the best {goods} are chained to it.",
        "A bell on the door, a stool for customers, and {goods} on every shelf a hand can reach.",
        "A list of those who may not have credit is nailed up where all of them can read it.",
    ]),
    s("Workshop", STONE, T, &["Shop floor"], &[
        "The bench is under the window, and {hand}, apprenticed in the trade, is under the bench, looking for something.",
        "Half the work here is mending what {rival} sold to somebody cheaper.",
        "An order for {realm} lies finished on the bench, and has not been collected or paid for.",
        "The tools are {elder}'s and are worn to the shape of a larger hand.",
    ]),
    s("Counting closet", WOOD, 0, &["Shop floor", "Workshop"], &[
        "A desk, a scale and a strongbox bolted to the joist, with the key in the first place anyone would look.",
        "The ledger balances to the penny, which in this trade is the suspicious part.",
    ]),
    s("Back yard", YARD, T | SKY, &["Workshop", "Storeroom", "Shop floor"], &[
        "Crates, a rain butt and a dog on a chain long enough to reach everything but the gate.",
        "Deliveries come in by the lane, some of them after dark.",
        "A lean-to of old signboards shelters the coal, each with a different owner's name on it.",
    ]),
    s("Family room", WOOD, T, &["Landing"], &[
        "The family lives over the shop, in one room, with the sound of the shop coming up through the boards.",
        "{kin} keeps the real accounts up here, in a hand nobody else can read.",
        "A knot has been pushed out of the floorboards, and whoever lies down by it can watch the counter.",
    ]),
    s("Apprentices' loft", WOOD, 0, &["Family room", "Landing"], &[
        "Two pallets, one apprentice. {owner} says that the other went home.",
        "The window opens onto the roofs, and the sill is worn.",
    ]),
    s("Stock cellar", STONE, T, &[], &[
        "The stock down here is {goods}, crated, with a better grade at the back than ever goes on the shelf.",
        "Crates to the ceiling, chalked with the names of ships and dates.",
        "It is dry, cool and larger than the shop above it, since it runs under the neighbor's floor as well.",
    ]),
    s("Walled-up room", STONE, H, &["Stock cellar"], &[
        "A bench, a lamp and a second set of tools, for the work that {owner} doesn't put a mark on.",
        "[30+] The last owner of the shop is still here, sitting against the wall with the ledger in his lap.",
        "Twelve crates, dry and nailed shut, of something that {realm} has forbidden anyone to sell.",
    ]),
    s("Coal hole", EARTH, 0, &["Stock cellar"], &[
        "Coal comes in by a chute from the street, and once a year so does a boy, on purpose, to clean it.",
        "The heap has been moved to the other wall lately, and nobody moves coal for pleasure.",
    ]),
    // An inn.
    s("Taproom", WOOD, T | F | PILLARS, &[], &[
        "Six tables, a fire at each end, and a third of the room that goes quiet when a stranger sits by the left-hand one.",
        "[3+] The bar is the side of a ship. {owner} gives a different name for the ship every year.",
        "{guest} has the corner table and has had it for nine days, paying each night for one more.",
        "The floor is sanded in the morning and fought on by evening, and the tables are bolted down.",
    ]),
    s("Buttery", STONE, 0, &["Taproom", "Great hall", "Banquet hall", "Kitchen"], &[
        "Barrels on trestles and a slate with everyone's debts on it, {rival}'s the longest.",
        "The jugs are pewter below and leather above, and guests are poured for according to how they came in.",
        "The best barrel has a false label, and {steward} knows who has been told.",
        "Three barrels have been tapped. One of them gives a hollow sound a hand higher than it should.",
    ]),
    s("Private parlor", WOOD, 0, &["Taproom"], &[
        "For hire by the evening, with a door that bolts and walls that are thinner than they look.",
        "People come here to sign things. The ink on the table is never the same color twice.",
    ]),
    s("Innkeeper's room", WOOD, 0, &["Kitchen", "Taproom", "Buttery"], &[
        "{owner} sleeps within hearing of the till, and {kin} within hearing of {owner}.",
        "A crossbow is under the bed and a register of guests on it, with two pages cut out.",
    ]),
    s("Inn yard", YARD, T | SKY | WELL, &["Kitchen", "Taproom", "Stable"], &[
        "The well is good, the cobbles are slick, and the gate to the lane is shut at the ninth hour whoever is still out.",
        "Carters sleep under their carts to save the penny, and see everyone who comes and goes.",
        "A coach has stood here since the thaw with its curtains drawn, and its rent is paid up.",
    ]),
    s("Stable", EARTH, T, &["Inn yard", "Courtyard", "Kitchen yard", "Palace court", "Farmyard", "Barracks", "Byre"], &[
        "Eight stalls, five horses, and one of the five is far too good for whoever is supposed to own it.",
        "{hand} sleeps over the stalls and will say who rode out last night for the price of a drink.",
        "Warm, dark and smelling of what stables smell of, with a loose board at the back that a child could get through.",
        "The gray in the end stall bites, and its rider has gone up to bed without saying so.",
    ]),
    s("Tack room", WOOD, 0, &["Stable", "Coach house", "Inn yard"], &[
        "Saddles on pegs, and one with a cut girth that has been stitched to look whole.",
        "Harness, grease and a dice game that has been going on since spring.",
    ]),
    s("Upper passage", WOOD, T, &[], &[
        "The boards complain at every step, which {owner} considers cheaper than a dog.",
        "Doors on both sides, with a boot outside most of them.",
        "The far window gives onto the stable roof, and more than one guest has left without paying by it.",
    ]),
    s("Guest room", WOOD, O, &["Upper passage"], &[
        "The best bed in the house, let tonight to a couple who have not said a word to each other.",
        "{guest} is staying here under another name, and has pushed the washstand against the door.",
        "Empty, and swept, with a stain under the rug that {hand} has stopped trying to shift.",
        "A seller of eels has this one, and his samples.",
        "A notary's clerk is asleep here with his boots on and a sealed box for a pillow.",
        "Two sisters going to a funeral. They have the dead man's strongbox and not his key.",
        "The occupant paid for a week, went out on the first evening and has left everything behind.",
        "A tooth-puller keeps his chair in here, and his successes in a jar.",
        "The roof leaks onto the pillow end, so the bed has been turned round and the price has not.",
        "Someone has been counting days in chalk behind the shutter, and has got to forty.",
        "A cardplayer sleeps here by day, and asks who is downstairs before she comes down.",
        "The bed is made, the fire is laid, and {owner} says that this room is not to be let.",
    ]),
    s("Dormitory", WOOD, O, &["Upper passage", "Landing"], &[
        "Ten straw beds at a penny each, and advice about each other from everyone in them.",
        "A pilgrim, two drovers and a boy traveling alone who won't say where to.",
    ]),
    s("Linen closet", WOOD, 0, &["Upper passage", "Landing"], &[
        "Sheets, and behind them a shaft for the laundry that comes out in the kitchen.",
        "{hand} comes here to read, by a candle end, a book from a room that is kept locked.",
    ]),
    s("Beer cellar", STONE, T, &[], &[
        "Forty barrels and a ramp to the lane, with fresh ruts on it.",
        "It is cold enough to keep butter in, and quiet enough to keep a secret in.",
        "The barrels are turned a quarter on the first of the month. The one in the corner is never turned.",
    ]),
    s("Storeroom", STONE, 0, &["Beer cellar", "Workshop", "Jailer's room", "Servants' hall", "Wine cellar", "Shop floor", "Kitchen", "Well room"], &[
        "Candles, rope, lamp oil and a coffin that was ordered and never fetched.",
        "Sacks of dried peas, a broken cradle and the good silver, wrapped in a flour bag.",
        "Everything in here is on a list, and {steward} has the list.",
        "Spare chairs, spare shutters and a door that fits no doorway here.",
        "Salt fish in tubs. Whoever has to come in here comes in quickly.",
        "Lamp oil, tallow and pitch, all in one room, against advice.",
    ]),
    s("Bricked-off cellar", STONE, H, &["Beer cellar", "Storeroom"], &[
        "[20+] A second cellar behind the first, with a tide of old straw, manacles on one wall and a drain. {owner} found it this way and has told no one.",
        "Casks that have paid no duty are stacked here to the vault, and a tally of them is on the wall in {steward}'s hand.",
        "A bed, a brazier and a month of food, ready for someone who hasn't arrived.",
    ]),
    // A manor.
    s("Great hall", WOOD, T | F | PILLARS, &["Courtyard"], &[
        "{ruler} eats here at the high table with the doors open, so that people can see that there is meat.",
        "The hall is hung with the arms of everyone {owner} is descended from, and of a few that sounded well.",
        "Two hearths, long tables and a gallery for musicians, who are paid extra for deafness.",
        "Judgment is given here on the first day of the month, and the benches are full by dawn.",
        "Dogs have the end nearest the fire and guests have the rest.",
    ]),
    s("Study", WOOD, 0, &["Parlor", "Great hall"], &[
        "{owner} writes here at night, and burns most of it.",
        "Maps, a globe with a dent in the south, and a desk with one drawer more on the inside than on the outside.",
    ]),
    s("Servants' hall", STONE, T, &["Kitchen", "Great kitchen", "Great hall"], &[
        "Everything that happens in the house is known at this table an hour before it happens.",
        "{steward} sits at the head, {hand} at the foot, and nobody mentions the empty place between.",
        "A row of bells on springs, each with a room's name, and one with the name scratched off that still rings.",
    ]),
    s("House chapel", STONE, 0, &["Great hall", "Parlor", "Gallery"], &[
        "[40+] Seats for twelve, and the family's dead under the floor in the order that they went.",
        "The candle is lit every morning by {kin}, who believes, for {owner}, who does not.",
    ]),
    s("Gallery", WOOD, T, &[], &[
        "Portraits down one side and windows down the other. {elder} has been turned to the wall.",
        "[20+] It is long enough to walk in on wet days, and there is a track worn down the middle.",
        "[5+] Something was hung at the far end until lately, and has left a clean square.",
    ]),
    s("Great chamber", WOOD, 0, &["Gallery", "Solar", "Landing"], &[
        "The bed has curtains thick enough to stop a draft, or a knife if it was a small one.",
        "{owner} receives here in the mornings, in a robe, and grants more before breakfast than after.",
        "[50+] The hangings show a hunt, and behind the third huntsman is a door to nowhere, walled up long ago.",
    ]),
    s("Second chamber", WOOD, 0, &["Gallery", "Solar", "Landing", "Great chamber"], &[
        "{kin} sleeps here, with the door locked, and has done since the quarrel.",
        "Books in three languages, a harp with no strings and a very comfortable chair.",
        "Everything here is packed for a journey, neatly, and has been for a year.",
    ]),
    s("Nursery", WOOD, 0, &["Gallery", "Landing"], &[
        "The nurse has been with the family for fifty years and calls {owner} by a name nobody else would dare to.",
        "A rocking horse, barred windows and a shelf of dolls, all of them facing the wall.",
        "[12+] There has been no child here for eleven years, and the toys are dusted every day.",
    ]),
    s("Guest chamber", WOOD, 0, &["Gallery", "Landing", "Long gallery"], &[
        "{guest} came for a week in the autumn, and is now consulted about the menus.",
        "The best sheets, the worst mirror, and a bell that rings in the kitchen where nobody listens for it.",
        "Kept for envoys, with a chair a finger's width lower than it should be.",
        "The fire smokes, by design, so that nobody stays past the third night.",
        "The last guest carved a name in the bedpost, and it wasn't the name that was given at the door.",
        "Two beds, two basins and a line of chalk down the middle of the floor.",
    ]),
    s("Wardrobe", WOOD, 0, &["Great chamber", "Solar", "Royal bedchamber", "Royal antechamber"], &[
        "Furs, cloaks and the clothes of {elder}, which nobody will wear or give away.",
        "Cedar chests, and in the bottom of one a set of plain clothes, worn, that would let {owner} pass for a carter.",
        "The moths have reached the coronation robes, and {hand} has been told to say nothing.",
    ]),
    s("Maids' room", WOOD, 0, &["Gallery", "Landing"], &[
        "Four beds and one good pair of shoes, lent in turn.",
        "The window looks down on the yard, and the maids know who visits whom.",
    ]),
    s("Wine cellar", STONE, T, &["Storeroom", "Cistern"], &[
        "The racks are numbered, and the numbers go from forty to forty-two.",
        "{steward} tastes everything that is laid down here, some of it several times.",
        "[10+] Good wine to the left, wine for guests to the right, and a rat of great age and experience.",
        "[10+] The oldest bottles were laid down by {elder} for an occasion that has not come.",
    ]),
    s("Cold room", STONE, 0, &["Wine cellar", "Storeroom"], &[
        "Game hangs here, and once, for three days in a hot summer, {elder} did.",
        "Ice from the winter is packed in straw, with something wrapped in oilcloth frozen into the middle of it.",
    ]),
    s("Narrow room", STONE, H, &["Wine cellar", "Storeroom", "Cold room"], &[
        "[5+] Built to hide one person sitting down. The last to use it left a tally of nineteen days.",
        "Papers in a tin box: a marriage, a birth, and a will that gives the house to {rival}'s family.",
        "[20+] Plate, hidden from the tax collectors of {realm} and then, it seems, forgotten.",
    ]),
    s("Walled garden", GARDEN, T | SKY | WELL, &["Parlor", "Great hall", "Kitchen"], &[
        "Roses round a pool, and a bench where people sit to be seen not talking to each other.",
        "[2+] The gardener is owed two years' wages, and the hedges are being cut, slowly, into something rude.",
        "Everything along the north wall is poisonous and neatly labeled.",
    ]),
    s("Kitchen yard", YARD, T | SKY, &["Kitchen", "Great hall", "Servants' hall"], &[
        "Hens, washing and a pump. Tradesmen come this far and no farther.",
        "Bread is given out here at noon, and the line has been getting longer.",
    ]),
    s("Wash house", STONE, 0, &["Kitchen yard", "Stable"], &[
        "Coppers, lye and steam. A shirt with blood on it is soaking in the smaller tub.",
        "The laundress knows who has slept in which sheets, and is well paid.",
    ]),
    // A warehouse.
    s("Loading hall", STONE, T | F, &[], &[
        "Carts back in here to be weighed, and the weights on the scale are the right weights when anyone is looking.",
        "The doors are wide enough for a wagon and are barred with a ship's spar.",
        "Porters wait on the bench by the wall to be called, and they know what came in and for whom.",
    ]),
    s("Main floor", WOOD, T | PILLARS, &["Loading hall", "Quay"], &[
        "Bales and barrels in aisles, chalked by owner, with room between them for one thin man and a lantern.",
        "Wool to the left, grain to the right, and one bay marked not to be opened, in a hand nobody owns to.",
        "It is stacked to the beams, and in the middle of the stacks is a space about the size of a bed, with a bed in it.",
    ]),
    s("Tally room", WOOD, 0, &["Loading hall", "Main floor"], &[
        "{steward} counts everything in and everything out, and the two have not agreed since spring.",
        "The book is chained to the desk, which is bolted to the floor, which has been sawn round.",
    ]),
    s("Strongroom", STONE, 0, &["Tally room", "Main floor", "Loading hall", "Wine cellar", "Storeroom"], &[
        "Iron door, two locks, two keys and two people who have to agree.",
        "Coin in sealed bags, each with the name of someone who does not trust the others.",
        "The shelves are full of boxes, and one of the boxes is full of sand.",
    ]),
    s("Watchman's room", WOOD, 0, &["Loading hall", "Main floor"], &[
        "The watchman has a brazier, a rattle and a cousin who tells people when he sleeps.",
        "Two chairs by the stove, though only one man is paid to sit here.",
    ]),
    s("Cooperage", STONE, T, &["Main floor", "Loading hall"], &[
        "Barrels are mended here, and a few are made with a space between the bottom and the bottom.",
        "Staves, hoops and a cooper who whistles when somebody is coming.",
    ]),
    s("Quay", WOOD, T | SKY, &["Main floor", "Loading hall"], &[
        "Boats tie up right at the doors, at any hour, and the lamp here is put out more often than the wind can account for.",
        "A crane worked by two men in a wheel, who have a view of the whole harbor.",
    ]),
    s("Hoist loft", WOOD, T, &[], &[
        "[5+] A beam runs out over the street with a hook on it, and a trapdoor under that has a history.",
        "Sacks come up by the hoist, and so, for a bet, did {hand}.",
    ]),
    s("Dry loft", WOOD, 0, &["Hoist loft", "Clerks' room"], &[
        "Spices and dyes are kept up here out of the damp. The dust alone would pay a man's rent.",
        "Hides, stacked flat, that smell of every place they have been.",
    ]),
    s("Clerks' room", WOOD, 0, &["Hoist loft", "Gallery", "Landing", "Council room"], &[
        "Four desks, one window and a stove, in order of seniority from it.",
        "The clerks copy everything twice, and one of them copies it a third time, for {rival}.",
        "A pigeon is kept in a basket under the end desk, and it is not a pet.",
    ]),
    s("Sail loft", WOOD, 0, &["Hoist loft", "Dry loft"], &[
        "Canvas is cut on the floor here, and two of the sails are black.",
        "Rope, tar, needles and a sailmaker who has not been to sea since he saw something.",
    ]),
    s("Cold store", STONE, T, &[], &[
        "Butter, cheese and fish under wet sacking, and a door that sticks.",
        "The water in the drain rises and falls with the tide or with the river, and brings things in.",
    ]),
    s("Bonded cellar", STONE, 0, &["Cold store"], &[
        "Goods wait here under seal until their duty is paid. The seals are new and the dust under them is not.",
        "Wine, silk and pepper, all of it owed for to {realm}.",
    ]),
    s("False bay", STONE, H, &["Cold store", "Bonded cellar"], &[
        "The cellar is one bay longer than it measures from outside. This is the bay, and it holds spears packed in salt.",
        "[2+] People have been kept here, to go out with the cargo. There are nine names on the wall.",
    ]),
    // A guildhall.
    s("Entrance hall", STONE, T | F, &[], &[
        "[30+] The names of every guildmaster are cut into the wall, and one has been filled in with plaster.",
        "Boards list the price of bread, the fines for short weight and the members who have paid them.",
        "A stone staircase wide enough for a procession, and a porter who makes people wait at the foot of it.",
    ]),
    s("Assembly hall", WOOD, T | PILLARS, &["Entrance hall"], &[
        "The guild votes here by dropping beans in a jar, black or white, and somebody once counted more beans than members.",
        "[12+] Banners of the crafts hang from the beams, in an order that took eleven years to agree.",
        "Benches for two hundred, and a chair for the master that was made a little too large on purpose.",
    ]),
    s("Treasurer's office", WOOD, 0, &["Entrance hall", "Assembly hall"], &[
        "{steward} pays widows here on the first of the month, and has begun paying one who does not exist.",
        "Pigeonholes to the ceiling, a brass grille and a very small chair for borrowers.",
    ]),
    s("Porter's lodge", WOOD, F, &["Entrance hall", "Gate passage", "Courtyard"], &[
        "The porter writes down who comes in, and what he thinks of them.",
        "Keys on numbered hooks. Number nine has had a different key on it since the spring.",
        "Bread, a dog and a grated window that looks straight along the way in.",
    ]),
    s("Waiting room", WOOD, 0, &["Entrance hall"], &[
        "[40+] A bench, and forty years of names cut into it by people who were told that it would not be long.",
        "{guest} has been waiting here since the doors opened, and has a grievance and all the papers for it.",
    ]),
    s("Guild court", YARD, T | SKY | WELL, &["Assembly hall", "Kitchen", "Entrance hall"], &[
        "Masterpieces are judged here in daylight, and the failed ones are broken on the step.",
        "Apprentices settle things in this court on feast days, with staves.",
    ]),
    s("Council room", WOOD, T, &["Gallery", "Landing"], &[
        "A round table, so that nobody has the head of it, and nine chairs, so that somebody always wins.",
        "The windows were painted shut after a member left by one.",
        "The nine who sit here set the price of nearly everything, and two of them are not speaking.",
    ]),
    s("Guildmaster's room", WOOD, 0, &["Council room", "Gallery"], &[
        "{owner} has a couch, a decanter and a chain of office that is heavier than it was, being lead now under the gilt.",
        "The desk has been cleared, thoroughly, by someone who was looking for something.",
    ]),
    s("Records room", WOOD, 0, &["Gallery", "Council room", "Landing"], &[
        "[15+] Every contract since {since} is here, tied in tape, and mice have had the first ten years.",
        "Deeds in drawers by street. The drawer for the street outside is empty.",
        "The clerk who keeps this room can find anything in it, and is the only one who can.",
    ]),
    s("Library", WOOD, 0, &["Gallery", "Private stair hall", "Cloister", "Council room"], &[
        "The books are chained, but the chains are longer than they need to be.",
        "Two hundred books and a ladder. A book on the top shelf is the only one without dust.",
        "Someone has been cutting the maps out, carefully, with a very sharp blade.",
        "A reader is asleep at the end table, or has been for longer than is likely.",
    ]),
    s("Banquet room", WOOD, 0, &["Gallery", "Council room"], &[
        "The yearly dinner has nineteen courses, and is where the real business is done.",
        "Paneled, gilded and paid for by a fine on {rival}.",
    ]),
    s("Silver closet", STONE, 0, &["Banquet room", "Guildmaster's room", "Gallery"], &[
        "Cups, salts and a silver ship that rolls down the table on wheels.",
        "Each piece has a wool bag with its name on it, and three of the bags are stuffed with wool.",
    ]),
    s("Quiet room", STONE, H, &["Wine cellar", "Storeroom"], &[
        "Seven chairs in a ring, seven masks on pegs, and minutes of meetings that the council knows nothing about.",
        "The guild's true measures are kept here, with a note of how far those upstairs differ from them.",
    ]),
    // A mill.
    s("Grinding floor", WOOD, T | F, &[], &[
        "The stones turn day and night in the autumn, and {owner} can tell by the sound what is being ground.",
        "Everything is white, including the cat, and the floor shakes.",
        "Customers wait on the bench by the hopper and watch the scale, all of them, always.",
    ]),
    s("Wheelhouse", STONE, 0, &["Grinding floor", "Meal store", "Miller's kitchen"], &[
        "The wheel comes past the opening one wet paddle after another. There is a pole here for freeing it, and a scratched place where somebody held on.",
        "The sluice is worked from here. Whoever shuts it stops the mill and floods the field of {rival}.",
    ]),
    s("Miller's kitchen", STONE, T, &["Grinding floor"], &[
        "{cook} bakes with the sweepings and has never paid for flour.",
        "The talk here has to be loud, because of the wheel, and can be heard from the bank.",
    ]),
    s("Meal store", WOOD, 0, &["Grinding floor", "Miller's kitchen"], &[
        "Sacks tied with colored string, a color to a farm. One color belongs to no farm.",
        "The miller's share is one sack in sixteen, or as {rival} puts it, one in twelve.",
    ]),
    s("Sack yard", YARD, T | SKY, &["Grinding floor", "Meal store"], &[
        "Carts wait here in the order that they came, and the order is argued over.",
        "Old millstones are set in the ground for steps, and under the third is where the key is kept.",
    ]),
    s("Bin floor", WOOD, T, &[], &[
        "Grain runs down from the bins through leather sleeves, and it would hold a child under if one fell in.",
        "Hoist, bins and owls. The owls are encouraged.",
    ]),
    s("Miller's boy's bed", WOOD, 0, &["Bin floor"], &[
        "{hand} sleeps up here to be woken by the bell when the hopper runs low.",
        "A bed among the sacks, with a window over the weir. {hand} has seen what goes over it at night.",
    ]),
    s("Gear room", STONE, T, &[], &[
        "Oak teeth on oak teeth, all of it turning. A sleeve is caught in the smaller wheel.",
        "The great spindle comes down through the ceiling here, greased with mutton fat.",
    ]),
    s("Dry culvert", STONE, H, &["Gear room"], &[
        "[5+] Water runs overhead. A dry shelf cut in the bank holds a purse for every year that the mill has had a good harvest.",
        "[10+] The skeleton here has a sack over its head and flour in the weave.",
    ]),
    // A farm.
    // A gate in a town's wall.
    s("Toll square", YARD, T | SKY, &["Gate passage"], &[
        "Carts wait here to be let through, and a pie seller has worked out how long they wait.",
        "Everything that comes into the town is stopped here, and looked at, and has something taken off it.",
        "A post with rings in it, for tying up horses and, on market days, liars.",
    ]),
    s("Toll room", WOOD, F, &["Gate passage"], &[
        "The table of tolls is painted on the wall: so much for a cart, so much for a corpse, and players go free if they perform.",
        "Coins go in at a slot, and the box they fall into is emptied by two people who don't like each other.",
        "Seized goods are piled in the corner: a bearskin, a drum and forty left-hand gloves.",
    ]),
    s("Holding room", STONE, 0, &["Toll room", "Porter's lodge", "Gate passage"], &[
        "Those whose papers are wrong wait in here, and the bench is no wider than it has to be.",
        "A window looks onto the gate, so that people being held can be shown to people who might know them.",
    ]),
    s("Watch store", STONE, 0, &["Guardroom"], &[
        "Lanterns, rattles, quilted coats and a ladder that is longer than the room.",
        "A shelf of things found on drunks, with labels. The oldest label is about a glass eye.",
    ]),
    s("Watch beds", WOOD, T, &["Portcullis room"], &[
        "Eight beds for sixteen men, who sleep in turns and argue about the warm patch.",
        "Boots stand under each bed, toes out. One pair is a decoy, and {hand} is over the wall.",
    ]),
    s("Watch captain's room", WOOD, 0, &["Watch beds", "Portcullis room"], &[
        "{steward} has the watch, a bad knee and a list of everyone who has come through after dark this year.",
        "A desk, a cot and a peephole over the arch. The chair has been drawn up to the peephole for some time.",
    ]),
    s("Stone store", STONE, 0, &["Portcullis room", "Watch beds"], &[
        "Rocks for dropping, sorted into large and very large.",
        "Sand, buckets and a small cannonball that came in by the roof in the year {elder} died.",
    ]),
    s("Sally port", STONE, H, &["Jailer's room", "Storeroom"], &[
        "A low door out through the foot of the wall, bolted, with the bolts well greased and a bundle of peddler's clothes beside it.",
        "The way out is a crawl under the ditch. Someone has been bringing in lace by it.",
    ]),
    // An academy.
    s("Quadrangle", STONE, T | SKY, &["Gate passage"], &[
        "Scholars walk round it one way before noon and the other way after, and nobody can say who decided that.",
        "[40+] The grass is for doctors. The flags round it are for everyone else, and are worn into a gutter.",
    ]),
    s("Physic garden", GARDEN, T | SKY | OPEN, &["Quadrangle"], &[
        "Every plant has a label, and some of the labels have a second label correcting the first.",
        "Four beds: what heals, what kills, what does both, and what {rival} put in without asking.",
    ]),
    s("Lecture hall", WOOD, T | F | PILLARS, &["Quadrangle"], &[
        "Benches in steps, a lectern and a skeleton that has been given a hat.",
        "The cheapest seats are nearest the speaker, since he spits.",
        "It holds three hundred. Forty came for {owner} last week, and six of those were asleep already.",
    ]),
    s("Academy library", WOOD, T, &["Quadrangle", "Stair hall", "Lecture hall"], &[
        "Nine thousand books, a cat, and a librarian who would be happier without readers.",
        "The catalog lists a book that is not here, under a title that changes from one edition of the catalog to the next.",
        "The reading desks face the wall, by order of {elder}, who found that windows led to thinking.",
    ]),
    s("Stair hall", STONE, T, &["Quadrangle", "Lecture hall"], &[
        "[40+] Busts of past rectors go up the stair in order, each looking away from the next.",
        "Notices cover the wall: a lost lute, a room to share, and a challenge to {rival} on eleven points.",
    ]),
    s("Robing room", WOOD, 0, &["Lecture hall", "Stair hall"], &[
        "Gowns by rank, on pegs. The scarlet one has a pie in its pocket.",
        "Hoods, chains and a mirror that shows a person as somewhat taller.",
    ]),
    s("Commons", WOOD, T | F, &["Quadrangle"], &[
        "Everyone eats here at one sitting, and food may not be thrown before the grace.",
        "[3+] Dinner is boiled. Whatever it is, it is boiled, and has been since {since}.",
        "The portraits over the high table have bread stuck to them at a height only the first-years can explain.",
    ]),
    s("Classroom", WOOD, F, &["Quadrangle", "Instrument room"], &[
        "A proof covers the whole of the board, and at the bottom of it somebody has written that this can't be right.",
        "[60+] Desks carved with three generations of initials, a stove, and a birch rod used now as a pointer.",
        "Grammar is taught in here from dawn, in the cold, to those whose fathers insisted.",
    ]),
    s("Instrument room", WOOD, T | F, &["Quadrangle"], &[
        "Brass circles, lenses and a clock with no hands that is said to be exact.",
        "A model of the heavens takes up the middle, and one of the moons has been made from a radish.",
    ]),
    s("Bursar's office", WOOD, 0, &["Gate passage", "Porter's lodge", "Waiting room"], &[
        "{steward} can say what each scholar owes without looking it up, and does so in the street.",
        "The academy's money is in here, in a chest with nine locks, of which one works.",
    ]),
    s("Disputation room", WOOD, F, &["Gate passage", "Quadrangle"], &[
        "Two desks face each other across a strip of floor, and there is a line on it that neither side may cross.",
        "The question for this week is chalked up: whether a thing can be known that nobody knows.",
    ]),
    s("Copyists' room", WOOD, 0, &["Disputation room", "Gate passage", "Quadrangle"], &[
        "Twelve sloped desks, and twelve copyists who have agreed to make the same mistake on purpose, to see who notices.",
        "Pages hang on strings to dry. One of them is a letter in {owner}'s hand, which {owner} did not write.",
    ]),
    s("Rector's room", WOOD, 0, &["Upper passage"], &[
        "{owner} has the only carpet in the building, and calls people in to stand on it.",
        "Sherry, two chairs and a pile of petitions with a stuffed owl on top to keep them down.",
    ]),
    s("Rare books", WOOD, 0, &["Upper passage"], &[
        "The books in here are read standing up, with gloves on, with somebody watching.",
        "[9+] One case is empty but for the marks of a chain. The register says that the book in it is out, to {rival}, and has been for nine years.",
    ]),
    s("Scholar's room", WOOD, 0, &["Upper passage"], &[
        "A bed under books, and a path from it to the door.",
        "{guest} has not come out for four days, and passes notes under the door, in numbers.",
        "Two scholars share it, one who works by night and one by day, and they have never met.",
        "Everything is packed but the bones on the table, which are not from the academy's collection.",
        "Bottles, a bagpipe and a letter from home that begins with the word finally.",
        "The walls are covered with one long family tree, and pins mark who is still alive.",
        "It is let to a nobleman's son, whose servant attends the lectures.",
        "A telescope points out of the window, down, at the bakery.",
        "Bare floor, bare desk, and on the wall a list of eleven names with nine crossed out.",
    ]),
    s("Observatory", WOOD, T, &["Star tables"], &[
        "The roof slides back on wheels. The great brass quadrant has a stool, a blanket and a bottle to go with it.",
        "[20+] {owner} has charted the sky from here for twenty years, and has found one star too few.",
    ]),
    s("Star tables", WOOD, 0, &["Observatory"], &[
        "Shelves of tables that say where everything in the sky will be. The last volume stops on a day next spring.",
        "Slates, compasses and an almanac made for {ruler}, with the bad news in pencil.",
    ]),
    s("Rooftop store", WOOD, 0, &["Observatory", "Star tables"], &[
        "Lens cloths, spare wheels and a door to the leads, where scholars go to be alone in groups.",
        "A flying machine, in parts, with a note from the rector on it.",
    ]),
    s("Old stacks", STONE, T, &[], &[
        "[20+] Books that nobody has asked for since {elder}'s time, in an order that only {elder} knew.",
        "[15+] Theses, bound, by the hundred. Mice have read more of them than anyone.",
    ]),
    s("Anatomy room", STONE, T, &["Old stacks"], &[
        "A marble table, a ring of standing places and a drain. The subject for Thursday is under a sheet.",
        "[1+] The academy is allowed four bodies a year, and the book here records seven.",
    ]),
    s("Specimen store", STONE, 0, &["Anatomy room", "Old stacks"], &[
        "Jars, floor to ceiling. The labels at the back are in a cipher, and the jars there are larger.",
        "A two-headed calf, a mermaid sewn together from a monkey and a cod, and something nobody had to sew.",
    ]),
    s("Coal cellar", EARTH, 0, &["Old stacks", "Anatomy room"], &[
        "Coal, a chute and a bed made up behind the heap for a scholar who can't pay for a room.",
        "The chute comes up in the lane, which is how the bodies come in as well.",
    ]),
    s("Sealed study", STONE, H, &["Old stacks", "Anatomy room"], &[
        "[10+] {elder} worked in here for the last nine years and told no one. The desk is as it was left, and the last page of the work is missing.",
        "The books that the academy says that it burned are here, in order, with a chair and a good lamp.",
    ]),
    s("Farmyard", YARD, T | F | SKY | OPEN, &[], &[
        "Geese hold the gate, a dog holds the door, and the well is sweet.",
        "The mud is kept off the step by a grave slab, laid face down. The family knows whose.",
        "A cart stands loaded for market, and has done for two market days.",
    ]),
    s("Farm kitchen", STONE, T | F, &["Farmyard"], &[
        "A table for fourteen, a fire that could roast a calf, and lambs in a basket beside it when the year is cold.",
        "{cook} feeds whoever is here at noon and asks them their business afterward.",
        "The door is in two halves, and the top one is open in all weathers.",
    ]),
    s("Dairy", STONE, 0, &["Farm kitchen", "Farmyard"], &[
        "Slate shelves and scalded pans. The milk has turned three mornings running, and everyone has a theory.",
        "Cheeses ripen here under cloths, and are turned and talked to.",
    ]),
    s("Barn", EARTH, T | PILLARS, &["Farmyard"], &[
        "Hay to the roof on one side, and a threshing floor where the whole valley dances in the autumn.",
        "Someone has been sleeping in the hay, and has left the place tidier than it was.",
        "A pattern of nails is on the inside of the door against bad luck, with one nail pulled.",
    ]),
    s("Cart shed", EARTH, 0, &["Barn", "Farmyard"], &[
        "A wagon, a plow and half of another wagon.",
        "The hearse for the whole parish is kept here, since {owner} has the only quiet horse.",
    ]),
    s("Byre", EARTH, T, &["Farmyard", "Stable"], &[
        "Twelve cows, each with a name, and {hand}, who is spoken of as if there were thirteen.",
        "One stall has been scrubbed with lye and is not used.",
    ]),
    s("Pigsty", EARTH, 0, &["Farmyard"], &[
        "A sow the size of a sofa, who has eaten a boot, a hat and part of a tax collector.",
        "Six pigs in the mud. {rival} says that two of them are his.",
    ]),
    s("Henhouse", EARTH, 0, &["Farmyard"], &[
        "Twenty hens and a cockerel with a grudge. The third nest box has a false back.",
        "The fox has been, and so has somebody with a key.",
    ]),
    s("Root cellar", EARTH, T, &[], &[
        "Turnips, carrots and apples in sand, and the cool smell of all of them.",
        "Shelves of jars with dates on them, the oldest from the year {elder} died.",
    ]),
    s("Old cellar", STONE, 0, &["Root cellar"], &[
        "Better stonework than a farm has any right to, with half a carved arch in the end wall.",
        "[60+] The floor is mosaic under the dirt. A family has kept potatoes on it for generations.",
    ]),
    s("Dry well", STONE, H, &["Root cellar", "Old cellar"], &[
        "The bottom of a well that was capped before the house was built, with footholds up it and a bundle on the ledge.",
        "Seed corn for two years, sealed in jars, for a famine that {elder} was sure of.",
    ]),
    // A temple.
    s("Porch", STONE, T | F, &["Nave"], &[
        "Beggars have their places here by right and leave them by will.",
        "Banns, debts and lost animals are nailed to the door, and the oldest is about a dog.",
        "Weapons are left here on a rack, and there is always one more than there should be.",
    ]),
    s("Nave", STONE, T | PILLARS, &["Porch"], &[
"[-79] The stone is sharp at every edge, and people touch the pillars as they go by, as if to find out whether they are dry.",

        "[80+] Everyone stands but the old, and the pillars are worn smooth at the height of a tired shoulder.",
        "[5+] A crack runs down the third pillar on the left. It was the width of a hair when {owner} came here.",
        "The roof was paid for by a robber who asked only that nobody say so. It is carved over the door.",
        "Light comes in high up, and moves along the floor stones by which the priests tell the hour.",
    ]),
    s("Sanctuary", STONE, 0, &["Nave"], &[
        "The altar is an unworked stone, older than the walls, and rain is let in on it by a hole in the roof.",
        "[2+] A lamp has burned here since {since}, but for one night that is not talked about.",
        "[40+] Only {owner} may pass the rail. The steps past it are worn by more feet than that.",
    ]),
    s("Side chapel", STONE, 0, &["Nave"], &[
"[-20] Bought and not yet furnished. The family's name is up, and their money is promised.",

        "Paid for by a widow, on terms, and the terms are cut into the wall.",
        "Hung with small wax legs, hands and hearts, left by people who got better.",
        "[60+] The figure here has had its nose replaced twice, and it is said to be a good likeness now.",
        "Sailors leave model ships in this one, some of them for ships that did not come back.",
        "The bakers keep it, and it is the only chapel that is warm.",
        "A tomb with no name on it, and fresh flowers every week from nobody.",
        "The painting shows the end of the world, with several local people in it.",
        "The lock on this one is new, and the family that owns it says that it is the damp.",
        "A soldiers' chapel, with a list of names and a space left at the bottom.",
        "Women come here to swear oaths, and the men who swore them are not told which.",
    ]),
    s("Vestry", WOOD, 0, &["Sanctuary", "Nave"], &[
        "Robes for each season, a jug, and a small door for clergy who are late.",
        "The register of births is kept here, with one page that has been pasted to the next.",
        "{owner} changes in here, and rehearses, and can be heard doing it.",
    ]),
    s("Bell tower", STONE, 0, &["Nave", "Porch"], &[
        "Five ropes, five ringers and a ladder up. The largest bell is rung only for a death or a fire.",
        "The ringers brew their own beer in here, for the exercise.",
        "[5+] The fourth bell is cracked, and there is a story that it cracked by itself on the night that {elder} died.",
    ]),
    s("Cloister", STONE, T | SKY, &["Covered walk", "Nave"], &[
        "A covered walk round four sides, where talking is forbidden and signs are not.",
        "[40+] The paving is gravestones, and the priests know which not to step on.",
    ]),
    s("Cloister garden", GARDEN, T | SKY | OPEN, &["Cloister"], &[
        "Herbs in beds round a basin: sage, rue, comfrey, and one bed with a fence round it.",
        "[20+] A very old tortoise lives here, and is in the records as a member of the house.",
    ]),
    s("Covered walk", STONE, T, &["Nave"], &[
        "Priests file through here before dawn, and one of them limps.",
        "A squint in the wall lets the sick watch the altar without being seen.",
    ]),
    s("Priests' dormitory", WOOD, 0, &["Cloister"], &[
        "Sixteen beds, twelve priests, and a stove that the youngest has to see to.",
        "Each has a bed, a box and a hook, and may not look in another's box.",
    ]),
    s("Infirmary", WOOD, 0, &["Cloister", "Priests' dormitory"], &[
        "Six cots. The man in the last one has been here since the winter and has given three different names.",
        "Clean, quiet and stocked with things that cure and things that only look alike.",
    ]),
    s("Refectory", WOOD, T, &["Cloister"], &[
        "Meals are eaten in silence while one of them reads aloud, usually about torments.",
        "Two long tables, and a hatch to the kitchen that voices carry through.",
    ]),
    s("Crypt hall", STONE, T | PILLARS, &[], &[
"[-15] The stone is still white from the chisel, and the lamps have not had time to blacken the roof.",

        "Low vaults on fat pillars, and a cold that comes up through the feet.",
        "The builders' marks are still on the stones, and one of them is on the inside of the door.",
        "[15+] Services were held down here in the bad years, and the soot of the lamps is on the ceiling.",
    ]),
    s("Founder's tomb", STONE, 0, &["Crypt hall"], &[
        "[60+] {elder}, who built the first temple here, lies in stone with a dog at the feet and the nose worn off by kissing.",
        "[1+] The lid has been moved, a finger's width, and moved back.",
    ]),
    s("Priests' tombs", STONE, 0, &["Crypt hall"], &[
"[-79] Shelves for forty, nearly all of them empty, and {owner} has already picked one out.",

        "[80+] Shelves for forty, thirty-one of them taken, and {owner} has already picked one out.",
        "[20+] Each lies under a line about his virtues. One says only that he was tall.",
    ]),
    s("Ossuary", STONE, 0, &["Crypt hall"], &[
"[-59] Empty shelves to the ceiling. The priests have begun to argue about who goes on the top row.",

        "[60+] When the yard filled up the old bones were brought in here, and somebody took trouble over the arranging.",
        "[60+] Skulls along the top, long bones below, and in one corner some that are neither the right size nor the right shape.",
    ]),
    s("Mason's room", STONE, 0, &["Priests' tombs", "Crypt hall"], &[
        "Half-cut slabs lean here with the names of people who are still alive.",
        "Chisels, sand and a drawing on the wall of the crypt, with one room more than there is.",
    ]),
    s("Reliquary", STONE, H, &["Founder's tomb", "Crypt hall"], &[
        "[5+] The bones carried in procession every spring are from a deer. The real ones are here, with a note that explains why.",
        "Gold vessels from before {since}, wrapped in altar cloths, and a list of the priests who have known.",
    ]),
    s("Flooded vault", STONE, POOL, &["Crypt hall"], &[
        "Water stands here in every season, clear and very cold, with steps going down into it.",
        "[10+] The water rises before a hard winter, and the priests keep a record of the marks.",
    ]),
    // A palace.
    s("Palace court", YARD, T | SKY, &["Gate passage"], &[
        "Paved in two colors, so that the guards can say exactly who stood where.",
        "Petitioners wait on the shady side, and are looked at from the windows on the other.",
        "[10+] Coronations come out onto these steps, and so, once, did a mob.",
    ]),
    s("Fountain garden", GARDEN, T | SKY | OPEN, &["Palace court"], &[
        "Clipped hedges, white gravel and a fountain that drowns out whatever is said beside it.",
        "The orange trees are wheeled in for the winter by six men with nothing else to do.",
        "The fish in the basin were a gift from {rival}, and nobody has liked to eat one.",
    ]),
    s("Gate passage", STONE, T | F, &[], &[
        "Doors at both ends, never open together, and holes in the vault above for asking questions through.",
        "[25+] Wheel ruts are worn into the threshold, and strangers are stopped with a foot in each.",
        "[15+] The gate has been shut in earnest three times since {since}, and once it was locked from the wrong side.",
    ]),
    s("Guardroom", STONE, T | F, &["Gate passage", "Courtyard", "Palace court"], &[
        "Six on watch, two asleep and one at the window. The one at the window is new.",
        "Halberds in a rack, dice in a boot and a list of faces not to let in, badly drawn.",
        "The brazier is lit in summer too, since the walls here never dry out.",
        "The night's password is chalked behind the door, for those who have trouble with it.",
    ]),
    s("Throne room", STONE, T | PILLARS, &["Palace court"], &[
        "The throne of {realm} stands on nine steps, and {ruler} is said to be counting on everyone counting them.",
        "The floor is polished so that nobody can cross it with dignity at any speed.",
        "A curtain behind the throne hides a chair, an ink stand and whoever is really listening.",
    ]),
    s("Antechamber", STONE, T, &["Throne room", "Palace court"], &[
        "Those who wait here to see {ruler} are ranked by which bench they are shown to.",
        "Gilt, mirrors and {guest}, who has come every day for a month with a gift that is still alive.",
        "The usher can be bribed, but only by the hour.",
    ]),
    s("Council chamber", WOOD, T, &["Antechamber", "Throne room"], &[
        "War is decided here, on a table with a map of {realm} let into it that is two provinces out of date.",
        "Eleven chairs and a stool. The stool is for whoever speaks for {rival}.",
    ]),
    s("Secretary's office", WOOD, 0, &["Antechamber", "Council chamber"], &[
        "{steward} opens every letter that comes for {ruler}, and delivers most of them.",
        "Wax in nine colors and a drawer of other people's seals.",
    ]),
    s("Map room", WOOD, 0, &["Council chamber", "Antechamber"], &[
        "Every border of {realm}, on rollers, with the pinholes of old campaigns.",
        "One map shows a road that is not there. Three men have been sent to look for it.",
    ]),
    s("Private stair hall", WOOD, T, &["Throne room"], &[
        "Only the household comes past here, and a guard who has learned not to notice who else does.",
        "The stair is narrow, turns to the right and was built to be held by one person.",
    ]),
    s("Palace chapel", STONE, 0, &["Private stair hall", "Throne room", "Palace court"], &[
        "{ruler} prays here behind a screen, or somebody in the same slippers does.",
        "Every ruler of {realm} is crowned next door and forgiven in here.",
    ]),
    s("Great kitchen", STONE, T | O, &["Servants' hall", "Palace court"], &[
        "[25+] Four hearths, thirty cooks and {cook}, who has outlasted three rulers and says that none of them was poisoned.",
        "An ox can be turned whole at the end hearth, by a dog in a wheel.",
        "The food for the high table goes out by one door and the taster comes back by it.",
    ]),
    s("Scullery", STONE, 0, &["Great kitchen", "Kitchen"], &[
        "Copper pans to the ceiling, and children washing them who hear everything and are never asked.",
        "The drain here is large, and runs under the wall to the river.",
    ]),
    s("Steward's office", WOOD, 0, &["Servants' hall", "Great kitchen", "Palace court"], &[
        "{steward} knows the price of every candle in the building, and the price of most of the people.",
        "Accounts on one wall, keys on the other, and between them a cat called Treasury.",
    ]),
    s("Banquet hall", WOOD, T | PILLARS, &["Palace court"], &[
        "Three hundred can sit down here, in an order that takes two clerks a week to work out.",
        "The ceiling is painted with a feast better than any that has been held under it.",
        "[5+] One chair is always laid and never filled. Asking about it is how newcomers are known.",
    ]),
    s("Music room", WOOD, 0, &["Banquet hall", "Palace court"], &[
        "A lute, a small organ and a composer who is owed for eight marches.",
        "The walls are lined with cork, so it is useful for things besides music.",
    ]),
    s("Barracks", WOOD, T, &["Guardroom", "Courtyard", "Palace court"], &[
        "Bunks for forty, boots under all of them, and a money box for the widows that is not to be touched.",
        "Smoke, wet wool and an argument about pay that has gone on for a year.",
        "[15+] The best bunk is by the stove and has belonged to the same old soldier under five captains.",
    ]),
    s("Armory", STONE, 0, &["Guardroom", "Keep guardroom", "Barracks", "Keep hall"], &[
        "Two hundred spears, sixty bows, and a book that says eighty.",
        "Everything is oiled and hung by size. The armorer weeps when it is taken out in the rain.",
        "The mail is good. The helmets were bought cheaply from {rival}, and a thumb will dent them.",
    ]),
    s("Coach house", STONE, 0, &["Stable", "Palace court"], &[
        "The state coach takes eight horses and turns over on corners.",
        "Three carriages, and a plain black one with no arms on the door that has mud on its wheels.",
    ]),
    s("Royal antechamber", WOOD, T, &[], &[
        "Two pages, one door and a clock that is kept slow, to give {ruler} longer in bed.",
        "Whoever sleeps across this doorway has the most trusted place in {realm}, and the coldest.",
    ]),
    s("Royal bedchamber", WOOD, 0, &["Royal antechamber"], &[
        "{ruler} does not sleep in the great bed, which is for show, but in the small one behind it.",
        "[2+] The windows are painted on. The real ones were blocked after the last attempt.",
        "A bell rope hangs by the bed, cut off a little above where a hand would reach.",
    ]),
    s("Second bedchamber", WOOD, 0, &["Royal antechamber", "Royal bedchamber"], &[
        "{kin} writes home from here every week, and {steward} improves the letters.",
        "Silk on the walls, dogs on the bed and a door to the wardrobe that is never locked.",
    ]),
    s("Bathing room", STONE, 0, &["Royal bedchamber", "Royal antechamber"], &[
        "A copper bath, filled by a line of boys with buckets on the first of the month whether it is needed or not.",
        "Tiled in blue, with a drain that a ring went down once, and four men after it.",
    ]),
    s("Servants' beds", WOOD, 0, &["Landing", "Maids' room"], &[
        "Eighteen beds and a rule about talking.",
        "Those who serve at table sleep here, in shifts, and dream about falling.",
    ]),
    s("Governor's room", WOOD, 0, &["Nursery", "Landing"], &[
        "The heir's tutor has a cane, a globe and an offer from {rival}.",
        "Slates, a birch rod, and a drawing of the tutor as a heron.",
    ]),
    s("Long gallery", WOOD, T, &[], &[
        "Every ruler of {realm} hangs here in order, with a hook ready for {ruler}.",
        "Courtiers walk up and down it in the rain, in twos, never the same twos.",
        "[30+] It is a hundred steps from end to end, and somebody has fought a duel at each.",
    ]),
    s("Portrait room", WOOD, 0, &["Long gallery"], &[
        "[15+] The faces that have fallen out of favor are kept in here, and dusted, in case.",
        "The eyes of the third portrait are holes, and there is a stool behind it.",
    ]),
    s("Ladies' rooms", WOOD, 0, &["Long gallery"], &[
        "Embroidery, gossip and the best intelligence service in {realm}.",
        "Four ladies-in-waiting, two of whom are waiting for something in particular.",
    ]),
    s("Officers' mess", WOOD, 0, &["Long gallery"], &[
        "The regiment's silver, the regiment's debts and a goat that outranks two lieutenants.",
        "Nobody may draw a sword in here or mention the campaign of last year.",
    ]),
    s("Captain's room", WOOD, 0, &["Long gallery", "Officers' mess"], &[
        "The captain of the guard keeps a packed bag and a fast horse, and says that everyone should.",
        "A cot, a boar's head with one eye, and a duty list with one name underlined.",
    ]),
    s("Envoys' rooms", WOOD, 0, &["Long gallery"], &[
        "Envoys are put here because of the view, and because of the space behind the paneling.",
        "{guest} speaks for {rival}, and has unpacked as if for a long stay.",
    ]),
    s("Sewing room", WOOD, 0, &["Long gallery"], &[
        "Forty uniforms are being let out, and one shroud is being taken in.",
        "Flags are mended here. A new one is on the table, of a realm that does not exist yet.",
    ]),
    s("Old records", STONE, T, &[], &[
        "Treaties, on shelves, by who broke them.",
        "[30+] Damp has got into the oldest rolls, and a clerk with a candle is copying what can still be read.",
    ]),
    s("Cistern", STONE, T | POOL, &["Old records", "Wine cellar"], &[
        "Black water under a vault, fed from the roofs. The ledge round it is two feet wide.",
        "A boat no bigger than a door is tied up here, and its rope is new.",
        "A coin dropped here is heard to land a good while later.",
    ]),
    s("Wardrobe cellar", STONE, T, &[], &[
        "Robes, thrones and state beds that went out of fashion, under sheets.",
        "[10+] Trunks marked with the names of people who left in a hurry.",
    ]),
    s("Ice room", STONE, 0, &["Wine cellar"], &[
        "Blocks of river ice in sawdust, cut in the winter and nearly gone.",
        "It is cold enough to see breath, and there is a second set of footprints in the sawdust.",
    ]),
    s("Treasury", STONE, H, &["Wardrobe cellar", "Storeroom", "Jailer's room", "Well room"], &[
        "Three chests. The first is full, the second is half full, and the third is full of the sort of iron that weighs what silver does.",
        "Gold plate, tax money in sacks and an old crown that is too small for anyone living.",
        "The hoard of {realm} is smaller than people think, and only four people know what they would think.",
    ]),
    // A castle.
    s("Courtyard", YARD, T | SKY, &["Gate passage"], &[
        "Hens, washing, recruits and a well that was here before the walls were.",
        "The mud is worst in front of the stables, and straw is thrown on it when {ruler} is expected.",
        "A block stands by the wall, used for splitting wood, mostly.",
        "Everyone who lives here crosses it twenty times a day, and the watch on the wall could name them by their walk.",
    ]),
    s("Wood yard", YARD, T | SKY, &["Courtyard", "Stable", "Kitchen", "Barracks", "Keep hall", "Smithy", "Castle chapel", "Tower"], &[
        "Cordwood, a chopping block and a corner that can't be seen from any window, as everyone here knows.",
        "Barrels, ladders and the old gallows, folded.",
        "The kitchen's pigs are kept back here out of the lord's sight, though not upwind of him.",
        "It is where recruits are sent to be sick.",
    ]),
    s("Orchard", GARDEN, T | SKY, &["Farmyard", "Barn", "Farm kitchen", "Byre", "Stable"], &[
        "Six old apple trees and a beehive, with a ladder left up against the best of them.",
        "Washing dries between the trees, and a goat is tied to the one that no longer bears.",
        "[15+] The family buries its dogs here. There are nine stones, and one of them is too long.",
    ]),
    s("Overgrown plot", GARDEN, T | SKY | OPEN, &["Square", "Back room"], &[
        "[3+] Somebody's vegetable garden. The rhubarb has won.",
        "[8+] Brambles to the shoulder, with a path worn through them by something low.",
        "Gooseberries, a gatepost and no gate.",
        "A scarecrow is still on duty, in what must have been the owner's second-best coat.",
    ]),
    s("Kennel yard", YARD, T | SKY, &["Courtyard", "Stable", "Kitchen", "Barracks", "Keep hall", "Smithy", "Castle chapel", "Tower"], &[
        "Fourteen hounds and a boy who sleeps among them for the warmth.",
        "The hounds are quiet by day. At night they are let out into the yard, and they know everyone who lives here by smell.",
    ]),
    s("Midden yard", YARD, T | SKY, &["Courtyard", "Stable", "Kitchen", "Barracks", "Keep hall", "Smithy", "Castle chapel", "Tower"], &[
        "Oyster shells, ash and broken pots, as high as the sills. Anything that was ever lost here is in it.",
        "The heap reaches most of the way up the wall, which has been pointed out to the constable.",
    ]),
    s("Calf pen", EARTH, T | SKY, &["Farmyard", "Barn", "Byre", "Stable"], &[
        "Two calves and a bucket. One of the calves has a white star, and has been promised to three buyers.",
        "Empty, with the gate tied shut with a very complicated knot.",
    ]),
    s("Nettle patch", GARDEN, T | SKY, &["Farmyard", "Barn", "Byre", "Stable"], &[
        "Nettles to the chest, a rusted harrow and the hens' secret eggs.",
        "[15+] The old privy stood here, and nothing has done so well since.",
    ]),
    s("Old orchard", GARDEN, T | SKY | OPEN, &["Square", "Back room"], &[
        "[15+] Apple trees in what were once rows. The fruit is small, sour and all taken by something in one night each autumn.",
        "[15+] Beehives in the grass, tipped over long ago, and the bees are in the trees and doing well.",
    ]),
    s("Family graves", GARDEN, T | SKY | OPEN, &["Square", "Back room"], &[
        "Seven small stones and two large, all with one surname, and a tenth place dug and not used.",
        "[15+] Headstones lean together under a yew. Someone has come back to clean one of them.",
    ]),
    s("Swallow hole", CAVE, T, &[], &[
        "The floor funnels down to a hole a foot across. Things that are dropped in it are not heard to land.",
        "Water leaves by a crack in the floor, and in a wet month it comes back.",
    ]),
    s("Echo chamber", CAVE, T, &[], &[
        "A whisper here is heard at the mouth, and the other way about.",
        "Whoever speaks in here is answered three times, the last time from the left.",
    ]),
    s("Twisting way", CAVE, T, &[], &[
        "It doubles back on itself twice, and a line of chalk that somebody left along the wall goes round in a ring.",
        "The passage bends, so that a light coming the other way is seen long before whoever carries it.",
    ]),
    s("Clay floor", CAVE, T, &[], &[
        "Red clay to the ankle, that keeps boots. There are two pairs in it.",
        "The clay has been dug out in handfuls and shaped, on a ledge, into a row of small animals.",
    ]),
    s("Low crawl", CAVE, T, &[], &[
        "Hands and knees, for thirty feet, with cold air coming from ahead.",
        "It is just high enough for someone who has left the pack behind. Three packs have been.",
    ]),
    s("Bridge", WOOD, T | F | SKY | OPEN, &[], &[
        "The planks are loose by design, and can be heard from the gatehouse.",
        "The last three yards of it lift, on chains that are greased every feast day.",
    ]),
    s("Tower", STONE, T | O, &["Courtyard", "Kitchen", "Great hall", "Barracks", "Stable", "Keep hall"], &[
        "Arrow loops on three sides and a stack of firewood that has taken over the fourth.",
        "The stair turns to the right, so that whoever holds it has a sword arm free and whoever climbs it has not.",
        "The falconer has moved in with nine birds, and nobody has found the courage to discuss it.",
        "Stones for throwing down are piled here, whitewashed, with a tally.",
        "[15+] It leans, by about a hand, and has been about to fall for as long as anyone remembers.",
        "[10+] Salted beef for a siege, laid down in the year {elder} died, and not improved by it.",
        "[60+] The old gate was here before the new one was built, and its outline is still in the wall.",
        "An archer sleeps here, with his wife, two children and a stove he has not told anyone about.",
    ]),
    s("Tower room", WOOD, T, &["Tower"], &[
        "The view takes in the whole of the road, and there is always somebody looking at it.",
        "A brazier on a chain, to be lit if riders are seen, and pitch-soaked wood under a hide.",
        "[25+] A cot, a chessboard with a game half played, and a window seat worn into the shape of two people.",
        "[8+] Owls got in some years ago and were allowed to stay, for the mice.",
        "A bed, a barred window and a very good carpet, as for a prisoner somebody would like to be on terms with later.",
        "[8+] Sheaves of arrows hang from the roof out of the wet, and the lead on it has been stripped in one corner.",
        "The bell here is rung for fires. The rope has been cut, and tied again.",
        "[10+] Names of the men who stood the siege are scratched round the window, and the days beside them.",
    ]),
    s("Wall walk", STONE, T | OPEN, &["Tower room", "Portcullis room", "Tower"], &[
        "Two can pass here if one of them turns sideways, and in frost nobody hurries.",
        "The third merlon is loose and has been reported.",
        "The sentry on this side has a regular visitor, and coughs when anyone comes.",
        "Wooden hoardings are stacked along the parapet, ready to be hung out over the ditch.",
        "It is a long drop to the yard and a longer one the other way.",
        "Ravens are fed here, for luck, out of the garrison's biscuit.",
        "A stone on the parapet has a face scratched into it, and is saluted by those who are superstitious.",
        "Buckets of sand stand every ten paces, and a cat sits in one of them.",
        "The new recruit has been told that a ghost walks this stretch, and walks it himself at a very good pace.",
        "From here the smoke of nine villages can be counted, and it is somebody's job to count it.",
    ]),
    s("Portcullis room", WOOD, T, &["Guardroom"], &[
        "The windlass takes four men to raise and one kick to drop.",
        "Holes in the floor look down on whoever is standing in the gate, and a cauldron hangs beside them, full of old rope.",
    ]),
    s("Keep hall", STONE, T | F, &["Courtyard"], &[
        "The oldest room in the castle, with walls as thick as a man is tall and one window.",
        "Rents are paid here, in coin or in geese.",
        "{steward} commands from this table while {ruler} is away, which is most of the year.",
    ]),
    s("Keep guardroom", STONE, T, &["Keep hall"], &[
        "The guard here answers to {ruler} alone, and does not eat with the others.",
        "Four men, a bench and a door that can be barred from this side.",
    ]),
    s("Constable's room", WOOD, 0, &["Keep hall", "Keep guardroom"], &[
        "{steward} sleeps here in his boots, or says so.",
        "A roll of the garrison, with a cross by those who can be relied on. There are not many.",
    ]),
    s("Solar", WOOD, T, &["Landing"], &[
        "The one warm room in the castle, with a south window and the only glass.",
        "{kin} runs the household from here, over embroidery that has not grown in a year.",
        "A chest under the window holds the charters, and the key is on a ribbon round somebody's neck.",
    ]),
    s("Page's room", WOOD, 0, &["Solar", "Great chamber"], &[
        "The page sleeps against this door, and knows more than he should about what is said behind it.",
        "A pallet, a wooden sword and a letter home that says everything is fine.",
    ]),
    s("Castle chapel", STONE, T | F | PILLARS, &["Courtyard"], &[
        "Swords are blessed here before a war and hung on the wall after it, those that come back.",
        "The windows are high and narrow, since the chapel was built to be shot from if need be.",
        "{ruler} has a private seat in the wall, with a curtain, and is sometimes in it.",
    ]),
    s("Castle crypt", STONE, T, &[], &[
"[-119] Room for five generations, and one stone coffin in it so far, set well to the side.",

        "[120+] Five generations lie here in stone armor, and a sixth in a plain box, for reasons.",
        "One tomb is finished but for the date, and {ruler} visits it.",
    ]),
    s("Chaplain's room", WOOD, 0, &["Castle chapel"], &[
        "The chaplain writes letters home for the garrison, and so knows what they all owe.",
        "Robes, a jug and a crossbow. The chaplain was something else before.",
        "The register of the castle's births and deaths is kept here, and one page has been pasted to the next.",
    ]),
    s("Bishop's vault", STONE, 0, &["Castle crypt"], &[
        "[12+] A bishop was buried here with his staff while on a visit. His own cathedral has written about it eleven times.",
        "The floor slab has a ring in it, and it takes three to lift.",
    ]),
    s("Smithy", STONE, 0, &["Courtyard"], &[
        "Horseshoes by day, and arrowheads by night when it can be afforded.",
        "The smith is deaf and reads lips, which people forget.",
    ]),
    s("Sergeants' room", WOOD, 0, &["Barracks", "Courtyard"], &[
        "Three sergeants and one good bottle, marked at the level.",
        "Pay is given out through the hatch, less whatever is owed, and it is always owed.",
    ]),
    s("Garrison kitchen", STONE, T, &["Courtyard"], &[
        "Porridge in a pot that a man could sit in, and has.",
        "The bones go to the dogs and the soup made from them to the garrison.",
    ]),
    s("Bakehouse", STONE, 0, &["Garrison kitchen", "Courtyard"], &[
        "The oven is lit at midnight, and anyone who can't sleep ends up here.",
        "Two hundred loaves a day and a mark on each, so that they can't be sold in the town.",
    ]),
    s("Herb garden", GARDEN, T | SKY, &["Courtyard"], &[
        "Yarrow and comfrey for wounds, and a bed of something dark that {kin} lets nobody else water.",
        "It is the only quiet place inside the walls, and is used for proposals.",
    ]),
    s("Jailer's room", STONE, T, &["Old records"], &[
        "The jailer has a table, a stove, a ring of keys and a chess partner in the end cell.",
        "Prisoners' boots are lined up along the wall with their names in them.",
        "A register of who came in and who went out. There are more of the first.",
    ]),
    s("Cell", STONE, 0, &["Jailer's room"], &[
        "[5+] The prisoner here has been forgotten by everyone but the cook, and remembers what the charge was, and laughs.",
        "Empty. The straw is fresh, and somebody expects it to be needed.",
        "A poacher, two weeks into a month, with a great many opinions about the west wall.",
        "[2+] Verses cover the wall as high as a man can reach on his toes, and break off in the middle of a line.",
        "The bars have been filed through and stuck together again with bread and soot.",
        "A clerk of {rival} is held here, politely, until somebody pays for him.",
        "It is too low to stand up in and too short to lie down in, and was built that way by {elder}.",
        "[5+] An old woman who was locked up for a debt, and who has been running the kitchens from here ever since.",
    ]),
    s("Well room", STONE, WELL | T, &["Jailer's room", "Storeroom"], &[
        "The well goes down eighty feet, and a second opening can be made out halfway, on the far side.",
        "Whoever holds this room holds the castle, so the bucket is chained and the chain is locked.",
        "The water has tasted of iron since the summer.",
    ]),
    s("Grain store", STONE, 0, &["Wine cellar"], &[
        "Corn for four hundred people for ninety days, or by the look of the bottom sacks, for sixty.",
        "Cats are on the garrison's roll here, at a farthing a week.",
    ]),
    s("Hidden passage", EARTH, H, &["Treasury", "Castle crypt"], &[
        "It is dry, shored with ships' timber and just high enough to run in, bent over. The dust has been walked in.",
        "Dug by {elder} against the day when the front gate would not do. The diggers are said to have been well paid, and were not seen again.",
    ]),
    // A tomb.
    s("Forecourt", YARD, T | F | SKY, &[], &[
"[-15] The grass is still flat from the crowd, and the ribbons on the posts have only begun to fade.",
"[200+] Two weathered lumps flank the door. They were guards once, and one of them still has a knee.",

        "[40+] The offering stone in the middle has a groove worn in it for the blood and, later, for rainwater.",
        "[10+] Two carved guards flank the door. Somebody has knocked off both their right hands.",
        "[-30] Mourners stood here in {year} for a day and a night. Their cups are still in the grass.",
    ]),
    s("Entrance passage", STONE, T, &["Forecourt"], &[
"[-10] It was packed with rubble to the roof when the tomb was shut, and the mortar is still soft. A way over the top has been cleared, lately, by somebody small.",

        "The walls are cut with the reign of {dead}, one year to a step, and the good years are nearest the door.",
        "[10+] It was packed with rubble to the roof when the tomb was shut, and somebody has dug it out again by hand.",
        "The floor slopes down, and the last slab rocks a little underfoot.",
    ]),
    s("Outer chamber", STONE, T, &["Entrance passage", "Pillared hall"], &[
"[-15] The workmen's names are chalked by the door, eleven of them, with what each is owed.",

        "The dead lay here for a night before the last door was shut, on a stone table with a hollow for the head.",
        "Lamps stand in a row on the step. They were left burning when the door was shut, and all went out within the hour.",
        "The mourners' benches are carved from the rock, the back row lower than the front.",
    ]),
    s("Offering room", STONE, 0, &["Outer chamber"], &[
"[-10] Loaves, wine and a roast goose were laid out here for the journey. The goose has gone.",

        "Bowls stand in rows, for food for the dead. The ones at the front were filled this year.",
        "[40+] Loaves baked in {year}, hard as brick, are stacked under a cloth that falls apart when touched.",
    ]),
    s("Painters' room", STONE, 0, &["Outer chamber"], &[
        "The painters left their pots here, and a rude picture of the overseer.",
        "The wall shows {dead} hunting, but the last panel was never colored in.",
    ]),
    s("Pillared hall", STONE, T | PILLARS, &["Outer chamber"], &[
"[1-59] It was made to hold everyone who would come back each year to remember {dead}. There is still wax on the floor from the last time.",
"Each pillar is carved as somebody who swore to {dead}, and each face has been given a different expression.",
        "The reign of {dead} goes round the walls in paint, and stops at the door with a figure whose face is scratched out.",
        "[60+] It was made to hold everyone who would come back each year to remember {dead}. They came for a generation or so.",
    ]),
    s("Guardians' room", STONE, T, &["Pillared hall"], &[
"[alive outlived] Men of {us} take turns to live in here and keep watch, and are paid for it every quarter day.",
"[-40 before] Three of the old household keep watch in here without pay, as there is nobody left to pay them.",

        "Nine of the household guard stand along the wall in their armor. They were alive when the door was shut.",
        "[40+ over outlived] Men took turns to live in here and keep watch, for as long as {us} went on paying them.",
    ]),
    s("Goods chamber", STONE, T, &["Pillared hall"], &[
"[-59] A chariot, oiled and in pieces, and forty jars of wine with the seals on. There is a gap in the row of jars.",

        "[60+] A chariot in pieces, forty jars of wine gone to tar, and the marks in the dust of what stood between them.",
        "[1+] Chests for clothes and weapons and for games to pass the time. The lids are all up.",
    ]),
    s("Horse pit", EARTH, 0, &["Pillared hall", "Goods chamber"], &[
        "Four horses were led in here, and lie with their harness on, facing the way that {dead} was to go.",
        "The horse here was very old, and was given a blanket.",
    ]),
    s("False tomb", STONE, T, &["Pillared hall"], &[
"[-39] It smells of new plaster, since the wall behind the coffin was only finished on the day of the burial.",

        "A stone coffin with the name of {dead} on it and nobody inside. The lid was made to be easy to lift.",
        "[40+] Everything here is what a thief would expect: a coffin, a curse and a little gold leaf. It has been robbed twice.",
    ]),
    s("Burial chamber", STONE, T | H, &["False tomb"], &[
        "{dead} is here, under a plain slab, with a sword of ordinary length and very little else.",
        "{dead} lies on a stone bed under a ceiling painted with the stars as they stood on one night of {year}.",
        "The coffin is cut from one block, and must have been in place before the walls were. Inside is {dead}, who was not a tall person.",
    ]),
    s("Treasure chamber", STONE, H, &["False tomb", "Burial chamber"], &[
        "What {dead} could not leave to anyone: the plate, the rings and a chest of letters asking for money.",
        "[before] The regalia of {us} stands on a shelf cut to fit it, and one of the places on the shelf is empty.",
    ]),
    s("Robbers' tunnel", EARTH, 0, &["Goods chamber"], &[
        "{robber} and {second} dug this from the hillside in {later}, and shored it with coffin boards. It fell in behind them.",
        "It is two feet high and thirty paces long. The one who dug it was thin, patient and, by the marks, left-handed.",
    ]),
    s("Lower landing", STONE, T, &[], &[
        "The stair ends in a room with one lamp niche for each of the masons, and their names.",
        "Handprints in ocher go down the wall beside the steps, all of them pointing down.",
    ]),
    s("Household graves", STONE, T, &[], &[
"[-20] Twelve shelves, cut narrow, and three of them filled so far. The other nine have names on them already.",

        "[20+] Cooks, clerks and grooms of {dead}, each with the tools of the work. They did not all go in the same year.",
        "Twelve narrow shelves. The names are of people who are thanked upstairs, on the wall.",
    ]),
    s("Flooded chamber", STONE, T | POOL, &[], &[
"[-29] A pump stands here, and two buckets. The masons struck water in the last week, and built a rim round it and called it a pool.",

        "[30+] Water has come up through the floor. Something pale lies at the bottom, too regular to be a stone.",
        "The water is as clear as glass, and deeper than the room is high.",
        "The spring here was struck by accident. A line of buckets still stands by it.",
    ]),
    s("Unfinished chamber", STONE, T, &[], &[
"[-29] A lamp, a mallet and a bench. The masons mean to come back to it when somebody pays them.",

        "The work stops in the middle of a chisel stroke. The chisel is on the floor below it.",
        "[30+] This was to be the tomb of whoever came after {dead}. Nobody did, or they were buried elsewhere.",
    ]),
    s("Lower shrine", STONE, T, &[], &[
        "A stone basin, a drain and a figure with its back to the room.",
        "[250+] The altar was used again long after the tomb was shut. The candle ends are from three different centuries.",
    ]),
    s("Embalmers' room", STONE, 0, &[], &[
"[-19] Hooks, a drain and a smell of cedar and vinegar that gets into the clothes.",

        "[20+] A sloping table, hooks, and salt in sacks that have set like stone.",
        "The jars are labeled. One is labeled with a question.",
    ]),
    s("Boat chamber", STONE, T, &[], &[
        "A boat of black oak that has never been wet, with eight oars and eight oarsmen.",
        "A river barge was taken apart, carried down here and put together again. Four pegs were left over.",
    ]),
    s("Second grave", STONE, 0, &[], &[
        "[5+] Somebody else was laid here later, in a hurry, under a borrowed name.",
        "A child's grave. Nothing upstairs mentions a child.",
    ]),
    // A ruined settlement.
    s("Square", YARD, T | F | SKY | OPEN, &[], &[
"[-15] Weeds are starting between the cobbles, and a shutter bangs. It can be heard from the road.",
"[250+] A level place among humps, with a stone in the middle of it that cattle rub against.",

        "[25+] The market cross still stands, and a birch tree has come up through the well-head.",
        "[15+] Grass has the paving, but the ruts of the carts can still be followed to every door.",
        "The well is choked with roof tiles, thrown in on purpose by the last to leave in {fall}.",
        "[2-100] A row of posts marks where the stalls were. Swallows have taken over the rest of the trade.",
    ]),
    s("Market hall", STONE, T | PILLARS, &["Square"], &[
"[150+] Four stumps of pillars in a row, and a fifth lying in the brook a field away.",

        "[10-120] The roof came down in one piece and lies across the pillars like a hat.",
        "The measures of {town} are cut into the wall, a yard and a bushel. The yard is short.",
        "[-40] The last council of {town} met here in {fall} and voted to go. The count is still chalked up.",
    ]),
    s("Weigh room", STONE, 0, &["Market hall", "Square"], &[
"[-20] The scale is still level and the weights are in their box. Whoever locked up took the key and left the window.",
"[150+] A stone with a ring in it, that the great scale hung from. It is bedded in ivy.",

        "[2-80] The great scale is still level, with a wren's nest in one pan.",
        "[20+] A clerk's desk, rotted through, with a ledger under it that ends on an ordinary day.",
    ]),
    s("Shrine", STONE, T, &["Square"], &[
        "[-150] The figure was carried off when the people went, and the scrape marks go down the steps.",
        "Somebody still sweeps in here. There is a broom.",
        "Every family left something behind on the altar: a spoon, a shoe, a key to a door that has gone.",
    ]),
    s("Baker's house", STONE, T | F, &["Square"], &[
"[150+] The dome of the oven is the only roof left in {town}, and a goat has it.",

        "[3-150] The oven is whole and could be lit tomorrow. Bees have it.",
        "[-30] The paddles hang where the baker hung them, and there is a loaf in the oven that will never be eaten.",
    ]),
    s("Cooper's house", WOOD, T | F, &["Square"], &[
"[100+] Rings of rust lie in the ground by the dozen, one inside another.",

        "[5-100] Hoops lie about like the bones of barrels, with nettles growing up through each.",
        "[-25] One barrel was finished before {fall}, and has kept its beer. It is not good beer.",
    ]),
    s("Dyer's house", STONE, T | F, &["Square"], &[
        "The vats have stained the floor blue, red and yellow, and rain brings the colors up again.",
        "[3+] Nothing grows by the back door, where the dye was tipped out.",
    ]),
    s("Smith's house", STONE, T | F, &["Square"], &[
"[-20] The forge is cold, and the bellows sigh when a foot is put on them.",

        "The anvil was too heavy to take. Everything that was lighter than the anvil has gone.",
        "[20+] Iron has bled down the walls, and the ash in the forge still has nails in it.",
    ]),
    s("Weaver's house", WOOD, T | F, &["Square"], &[
"[100+] Loom weights, forty of them, in two rows where they dropped.",

        "[15-100] The loom fell through the floor, and moths had the rest.",
        "[-20] A strip of cloth is still on the frame, patterned with a border that stops halfway along.",
    ]),
    s("Carter's house", EARTH, T | F, &["Square"], &[
"[150+] The ruts have outlasted the house. They turn in at a doorway that isn't there.",

        "[-80] One wheel leans by the door. The carter made four journeys in {fall} and did not come back from the last.",
        "[-150] Harness for six horses and stalls for four, and a calendar of trips cut into the lintel.",
    ]),
    s("Potter's house", STONE, T | F, &["Square"], &[
        "The kiln is full. Nobody waited to see how the last firing came out, and it came out well.",
        "The floor is broken pots to the ankle, and it can't be crossed quietly.",
    ]),
    s("Midwife's house", WOOD, T | F, &["Square"], &[
"[150+] A doorpost of stone stands by itself in the grass, with forty years of notches on it.",

        "[-150] Everyone in {town} for forty years has a notch on this doorpost. The last notch was never named.",
        "[2-40] Dried herbs hang in the roof, gone to lace, and the cat's bowl has been set outside.",
    ]),
    s("Brewer's house", STONE, T | F, &["Square"], &[
"[-10] The copper was sold to pay for the move, and has left a hole in the floor the shape of a bell.",

        "[3+] The copper was sold to pay for the move, and the hole where it stood is a pond with newts in it.",
        "[5+] Hops have gone up the walls and over, and hold the gable up.",
    ]),
    s("Schoolhouse", WOOD, T | F, &["Square"], &[
"[120+] Slate pencils turn up here after rain, and marbles.",

        "[-40] The slate has a sum on it, and somebody has come in since and put the right answer.",
        "[-120] Eleven small benches, and under one of them a hoard of marbles.",
    ]),
    s("Tanner's house", EARTH, T | F, &["Square"], &[
"[-5] The pits were never emptied. What is in them has not improved.",

        "[3+] The pits are full of leaves, and of a smell that has outlived {town}.",
        "[-60] Hooks along the beam, and one hide left, as stiff as a door.",
    ]),
    s("Magistrate's house", STONE, T | F, &["Square"], &[
"[-20] Somebody has thrown a stone through each window in turn, now that it can be done.",
"[150+] The step is dished by the feet of people who came here to be fined, and there is nothing past the step.",

        "[20+] It had two floors, once, and a staircase goes up to a view.",
        "[-150] The stocks are still by the door, and the last to sit in them scratched up his side of it.",
    ]),
    s("Back room", WOOD, 0, &["Baker's house", "Cooper's house", "Dyer's house", "Smith's house", "Weaver's house", "Carter's house", "Potter's house", "Midwife's house", "Brewer's house", "Schoolhouse", "Tanner's house", "Magistrate's house"], &[
"[-15] The bed has been left, and the bedding, and the dog's bowl.",
"[-15] A row of nails at three heights, for three sizes of coat.",
"[-10] The fire was laid and never lit. It would still take.",
"[-15] A calendar is on the wall with a day ringed, and it isn't the day that they went.",
"[-20] Everything has been taken but the smell of the family.",
"[-20] A swing hangs from the beam, and moves in the draft.",
"[120+] Four courses of stone, and a good deal of sky.",
"[120+] A hearth, a step and a hawthorn.",
"[100+] The wall is standing on one side only, and sheep shelter behind it.",
"[150+] A quern stone lies face down by what was the door.",
"[200+] Nothing shows but a flat place, and the nettles that grow where people have lived.",
"[150+] A pear tree gone wild has the whole of it, and still bears.",
"[150+] The floor is packed clay, and has the print of a bare foot in it that was made when it was laid.",

        "[1-100] A bed frame, a hearthstone and a hole where something was dug up in a hurry.",
        "[3+] Foxes have raised cubs in here, and left the best parts of several chickens.",
        "[-60] The shutters are nailed up from the inside, and whoever did it left by the chimney.",
        "[2-60] Wallpaper of old letters, all from the same person, all asking when.",
        "[10-80] The roof beam has come down across the cradle and missed it.",
        "[1-30] Someone wintered here not long ago and burned the furniture, one leg at a time.",
        "[-40] A trunk stands packed by the wall. It was the one thing too many.",
        "[15+] Ferns grow from the chimney breast, in the shape of the warmth that was there.",
        "[-30] A table laid for four. Mice have cleared it.",
        "[15-80] The floor has gone, and the joists are safe to walk on if somebody goes first.",
        "Names of the family, cut in the mantel, with a line through each that went early.",
    ]),
    s("House cellar", EARTH, T, &[], &[
"[-15] Onions have sprouted in the rack, all leaning toward the grating.",
"[200+] A hole in the turf with a stair in it. The vault is sound, which is more than can be said for the town.",

        "[10+] Shelves with the jars still on them, and what is in the jars has gone black.",
        "Steps, a drain and a cask that somebody has lived in.",
        "The wall has been knocked through to next door, from this side.",
    ]),
    s("Grain pit", STONE, T, &[], &[
"[80+] Seeds lie on the floor in a black crust. The rats that came for them have been bones for a long time.",

        "[3-80] The town's grain for a bad year. It was not touched in {fall}, and it has sprouted, died and sprouted.",
        "Bell-shaped, smooth and hard to climb out of. The ladder is at the top.",
    ]),
    s("Drain", STONE, T, &[], &[
        "Every gutter in {town} came down to this. It is dry now but for rain, and rain comes down it fast.",
        "Tall enough to walk in, stooping, with a ledge on one side that has been used by more than rats.",
    ]),
    s("Digging", EARTH, 0, &[], &[
"A deeper cellar was begun here in the last year of {town}. The spade marks stop at a wall that nobody expected.",

        "{robber} dug here in {later}, for the savings of {town}, and dug well past the point of good sense.",
        "Spades, a lantern and a list of houses with most of them crossed out.",
    ]),
    s("Tannery vats", STONE, T | POOL, &[], &[
        "[2+] Brown water in stone vats. Leather that fell in when the tannery shut has come out very well.",
        "The vats join underneath, as a dog found out.",
    ]),
    s("Cache", EARTH, 0, &[], &[
        "Pots buried in a row, each with a family's mark. All but two were dug up again by the right people.",
        "A dozen cartwheels, greased and wrapped, by somebody who meant to come back.",
    ]),
    s("Refuge", STONE, H, &["House cellar", "Drain", "Cistern"], &[
        "Benches for thirty, a stove and a door that bars from the inside. {town} was attacked more often than it wrote down.",
        "[2+] Those who would not leave in {fall} stayed in here. There are five beds, and five graves under the floor, the last not filled in.",
    ]),
    // A hidden vault.
    s("Old way in", STONE, T | F, &[], &[
"[-10] The door is behind a turf bank, and the turf has not quite knitted.",

        "[10+] The door was hidden behind a turf bank, and the bank has slipped.",
        "[2+] A stair, a landing and a door that has been opened with an axe by someone in a hurry to get out.",
        "[3+] Names are scratched by the door of those who carried the {what} in. There are eight of them, and seven are crossed out.",
    ]),
    s("Empty store", STONE, 0, &[], &[
        "[5+] Shelves for a garrison's food, bare. The mice left when it was gone.",
        "Broken crates with the mark of {us} burned into the lids.",
    ]),
    s("Wardens' room", STONE, T, &[], &[
"[-14] Six bunks, six bowls and a duty list for the year after next.",

        "[1+] Six men lived here to guard the {what}. The bunks are still made.",
        "[15+] A duty list on the wall runs for eleven years after {us} was gone.",
    ]),
    s("Wardens' shrine", STONE, T, &[], &[
        "The wardens kept a shrine to {us} itself, with a map of it for an altarpiece.",
        "[15+] Six lamps, and one place swept clear where somebody knelt for a great many years.",
    ]),
    s("Hall of six doors", STONE, T | PILLARS, &[], &[
        "Six doors, all alike, and an inscription that says one of them is honest.",
        "It was built to confuse, and it confused the builders, who left arrows in chalk.",
    ]),
    s("False vault", STONE, T, &[], &[
        "[5+] A plinth, a cloth and a {what} made of painted wood. It has fooled at least two people, who are here.",
        "The {what} on the stand is a copy, and quite a good one. The back of it is not finished.",
    ]),
    s("Wardens' graves", STONE, 0, &[], &[
"[-29] Six graves, cut and numbered, with nobody in them yet. The wardens were asked to dig their own.",

        "[30+] Five of the wardens lie here in a row, and the sixth had nobody to bury him.",
        "[10+] Each grave has a helmet on it. One of the helmets is more recent than the rest.",
    ]),
    s("Masons' yard", STONE, T, &[], &[
        "Blocks cut to size and numbered, for a wall that was never closed up.",
        "The masons' sledge is here, with marks on its runners from something that weighed a great deal more than a {what}.",
    ]),
    s("Well chamber", STONE, T | WELL, &[], &[
        "A well, and a bucket that comes up with a boot in it.",
        "The water is good. It is also the only light, when the sun is straight above the shaft at noon.",
    ]),
    s("Weighing room", STONE, 0, &[], &[
        "What went into the vault was weighed here, and what came out. The last entry has no weight.",
        "Scales and lead seals, and a receipt for the {what} signed by somebody from {them}.",
    ]),
    s("Vault", STONE, H, &["False vault", "Weighing room", "Wardens' shrine", "Wardens' graves"], &[
        "The {what} of {us} is here, under a cloth, on a stone that was cut to fit it.",
        "[1+] Nobody has been in here since {year}. The {what} of {us} stands in the middle of the floor in its traveling case, still corded.",
    ]),
    // A plague grave.
    s("Burial ground", GARDEN, T | F | SKY | OPEN, &[], &[
"[-5] The earth is still heaped in rows, and crows walk along the tops of them.",

        "The grass is greener in rows. Sheep will not come in, whatever the shepherd does.",
        "[10+] A wall, a gate that was only ever wide enough for a cart, and a yew planted too late.",
        "There are no headstones. After the first week of {year} there was nobody free to cut them.",
    ]),
    s("Long grave", EARTH, T | SKY | OPEN, &["Burial ground"], &[
"[-10] The earth is still heaped, and has not had time to sink.",
"[200+] A long dip in the turf, that holds water in the winter.",

        "Laid side by side, wrapped, with a pebble on each pair of eyes.",
        "The upper layer went in without shrouds. The linen had run out.",
        "This row was dug by the town's masons, and is very straight.",
        "The people of one street lie here in the order of their houses.",
        "[2+] Lime shows white where rabbits have dug.",
        "The first of the dead of {year} are in this one, with their rings still on. After that somebody thought of it.",
        "Priests and thieves in one row, by the calendar and not by merit.",
        "Small ones, mostly. Someone has put a fence round it.",
        "The bearers are in this row, on top of those they carried.",
        "Whoever dug this could count, and scratched the count on the spade, which is here too.",
    ]),
    s(
        "Unfilled grave",
        EARTH,
        T | SKY | OPEN,
        &["Burial ground"],
        &[
"[-14] It was dug for the week after. There was no need of it by then, and the spades are still standing in it.",

            "[1+] It was dug for the week after, when it turned out that nobody was left to die. Rain has rounded the edges.",
            "[15+] The last row stands open, a spade's depth short. The sides are steep, and the ladder has rotted.",
        ],
    ),
    s("Mortuary chapel", STONE, T, &["Burial ground"], &[
        "One service was said here each evening, for everyone since the last.",
        "The floor was scrubbed with vinegar so often that the stone has gone soft.",
        "The bell was taken down, since it had begun to be answered by coughing.",
    ]),
    s("Bearers' room", STONE, 0, &["Mortuary chapel"], &[
"[-4] Waxed coats and long hooks, and masks with herbs in the nose that still smell of rosemary.",

        "[5+] Waxed coats, long hooks and masks with herbs in the nose. Moths have eaten the herbs.",
        "The bearers were paid by the cart, and the last tally is not finished.",
    ]),
    s("Gravedigger's house", WOOD, T, &["Burial ground"], &[
        "[-40] {digger} buried four hundred people in {year} and then a wife, and stayed on, there being nothing else to do.",
        "[20+] {digger} left a pot on the hook and a spade by the door, sharpened, and a chair looking out at the rows.",
    ]),
    s("Tool room", EARTH, 0, &["Gravedigger's house", "Burial ground"], &[
        "Eleven spades, and ten of them have been worn down to the width of a hand.",
        "A handcart with iron wheels, muffled in rag so as not to wake people.",
    ]),
    s("Lime house", STONE, T, &["Burial ground"], &[
"[-1] Quicklime in sacks, stacked to the door, and a shovel left standing in the open one.",

        "[2+] Quicklime in sacks. The ones by the door have been wet, and have burst and set.",
        "White dust on everything, and in it the prints of somebody who came barefoot.",
    ]),
    s("Chapel undercroft", STONE, T, &[], &[
        "The coffins were let down through the floor by rope, until the coffins ran out, and then without.",
        "Biers are stacked by the stair, and one of them has straps on it.",
    ]),
    s("Lime cellar", STONE, T, &[], &[
        "More lime, and a line on the wall for how much would be needed. The line was moved up four times.",
        "It burns the eyes. A way through has been swept, and kept swept.",
    ]),
    s("Bone hall", STONE, T | PILLARS, &[], &[
"[-9] Racks for bones, freshly limed and still empty. Somebody was planning ahead.",

        "[10+] When the rows were full the oldest were taken up again and stacked in here, sorted, by people who had time on their hands.",
        "[10+] Long bones make the walls and skulls the cornice. It is well built. Nobody has signed it.",
    ]),
    s("Physicians' room", STONE, 0, &[], &[
        "Three physicians worked here to find the cause. Their notes agree for nine pages, and then the handwriting changes.",
        "A table with a gutter, a shelf of eyes and livers in spirits, and a prescription for more windows.",
    ]),
    s("Closed ward", STONE, T, &[], &[
        "They were brought down here alive, to keep it from the others. The door was barred on the outside, and the food came by a hatch.",
        "Thirty beds. A game is scratched on the floor between two of them, and was won.",
    ]),
    s("Room of names", STONE, 0, &[], &[
        "Someone went back afterward and cut in the wall every name that could be remembered. There are gaps, and the gaps are cut too.",
        "The names run from floor to roof. One of them has been struck out, and written in again by a different hand.",
    ]),
    s("Cart tunnel", EARTH, T, &[], &[
        "The carts came in from {town} underground, by night, so that the streets would not have to watch.",
        "[15+] Ruts, a rusted lamp and a shoe. The end toward {town} was filled in from the other side.",
    ]),
    s("Skull room", STONE, 0, &[], &[
        "One skull to a niche. Somebody has turned one of them to face the wall, more than once.",
        "Four of these have been trepanned, neatly, and one of the four had healed.",
    ]),
    s("Collapsed vault", RUBBLE, T, &[], &[
        "The roof was only ever meant to hold up grass. What is under the fall is mostly boards.",
        "[20+] The far wall has come in, with roots, and some of what the roots had hold of.",
    ]),
    s("Unmarked room", STONE, H, &["Closed ward", "Chapel undercroft", "Lime cellar", "Physicians' room"], &[
        "Not everyone brought here in {year} had died of plague. There are nine in this room, and each was struck once from behind.",
        "The valuables of the dead of {town}, sorted into trays by kind, by somebody who did not live to sell them.",
    ]),
    // A battlefield.
    s("The field", GARDEN, T | F | SKY | OPEN, &[], &[
"[-3] Crows. Nobody has come yet for the ones in the long grass.",
"[4-60] The grass is thicker where they fell, and the farmers have not put a plow to it yet.",

        "[5+] The grass is thick where they fell. A plow still brings up buckles, and the farmer has a jar of them.",
        "The line of {them} broke along the dip in the ground, and the dip is a good deal shallower than it was.",
        "Two armies stood here in {year} from first light until noon, waiting for each other to do something foolish.",
        "[30+] Larks, thistles and, after rain, a ridge of old iron like a spine.",
    ]),
    s("Camp", EARTH, T | SKY | OPEN, &["The field"], &[
"[250+] The bank is no higher than a knee now, and a hare could clear the ditch. From the hill it still makes a perfect ring.",

        "[1-250] {us} dug this bank in one night. The side facing {town} is twice as high as the rest.",
        "[1-200] The tent rings are plain to see, and so are the hearths, one to every eight.",
        "Post holes, latrines and a paved place for the horses. Whoever laid it out had done it before.",
    ]),
    s("Commander's tent", WOOD, 0, &["Camp"], &[
"[41+] Four post holes and a floor of beaten chalk, larger than all the others. The view of the field is very good.",

        "[-40] The boards of the floor are still here. A map table stood in the middle, and the pinholes went right through.",
        "The order that lost the day, or won it, was written here in {year}, and was sent twice, with a difference.",
    ]),
    s("Surgeons' tent", EARTH, 0, &["Camp"], &[
"[41+] A pit of small bones, saw-cut, and a whetstone worn hollow.",

        "The ground is black a hand deep. Small bones, saw-cut, are in a neat pit behind.",
        "[-40] Eleven hooks, a brazier and a drain. The surgeon's own name is on the list of those treated.",
    ]),
    s("Cook tent", EARTH, 0, &["Camp"], &[
        "Clay ovens, cracked, and the ox bones of the last good dinner.",
        "[1+] The pots were left on the fire that morning. They have been stolen since, but the rings remain.",
    ]),
    s("Paymaster's tent", WOOD, 0, &["Camp"], &[
        "The men were to be paid after the battle, which was thought to be cheaper.",
        "The lead seals of the pay sacks are trodden into the floor, all of them cut.",
    ]),
    s("Soldiers' tent", EARTH, 0, &["Camp"], &[
        "Eight slept here with their feet to the pole. Dice, a comb and a whistle made from a goose bone.",
        "A trench round it to keep the rain out, dug by somebody careful, and seven others who had not bothered.",
        "Three spoons and a string of teeth, not all from one animal.",
        "Someone buried a letter here the night before. It asks to be excused.",
        "They had kept a dog. It was buried with a spear beside it, like the rest.",
        "The peg holes have been moved over by a yard, to get away from somebody's snoring or a spring.",
    ]),
    s("Barrow mouth", STONE, T | SKY, &["The field"], &[
        "The stones round the door came from the walls of {town}, which nobody living asked for.",
        "The dead were carried in here for nine days after the battle, by their own side and then by the other.",
    ]),
    s("Barrow steps", STONE, T, &[], &[
"[-9] Shields were laid on the stairs so that the bearers would not slip, and nobody has taken them up.",

        "[10+] Shields were laid on the stairs so that the bearers would not slip, and they have rusted into the treads.",
        "Every one of the bearers left a thumbprint in the clay by the door.",
    ]),
    s("Hall of the dead", EARTH, T | PILLARS, &[], &[
        "They lie in ranks, as they stood, with gaps where they ran.",
        "Four hundred or so, in their cloaks. Whoever laid them out put the drummers in front.",
    ]),
    s("Captains' chamber", STONE, 0, &[], &[
        "Seven captains on seven biers, and one of them is not dressed like any of the others.",
        "The captains of {us} are here with their swords across them. {dead} has the middle place.",
    ]),
    s("Enemy pit", EARTH, T, &[], &[
        "The dead of {them} are in here, face down, but somebody has come in and turned a few of them over.",
        "Stacked, not laid. There was an argument about it, and the argument has been cut into the doorpost.",
    ]),
    s("Sappers' gallery", EARTH, 0, &[], &[
        "A tunnel toward {town} that was begun before the battle and is older than the barrow. The props are sound.",
        "The sappers were still in here when the roof was let down, by which side it is hard to say.",
    ]),
    s("Weapon store", STONE, 0, &[], &[
        "Spears tied in bundles of ten, blades to the floor. The third bundle is of nine.",
        "The broken weapons were put in here too, and labeled with whose they were.",
    ]),
    s("Banner room", STONE, 0, &[], &[
"[-29] Silk on poles, still bright, with the mud of that morning on the fringes.",

        "The banner of {them} lies folded on a stone with a great many boot prints on it.",
        "[30+] Rotten silk on poles. One of them has kept its color, and was never flown on this field.",
    ]),
    s("War chest", STONE, H, &["Captains' chamber", "Weapon store", "Banner room"], &[
        "The army's pay for {year}, in silver, was reported lost in the river. Here it is, dry.",
        "Four iron-bound boxes, and the paymaster sitting on the last of them.",
    ]),
    // A lair.
    s("Cave mouth", CAVE, T | F, &[], &[
        "The rock at the entrance is rubbed smooth, up to about the height of a man's chest.",
        "Warm air comes out of it in the morning and goes back in at night, like something breathing.",
        "No birds nest within a stone's throw of it, on a hill full of birds.",
    ]),
    s("Outer cave", CAVE, T, &[], &[
        "Leaves have blown in as far as this, and past them the floor is swept.",
        "Daylight ends at a line on the floor, and there are droppings on the far side of it.",
    ]),
    s("Old camp", CAVE, T, &[], &[
        "A fire ring, four bedrolls and three pairs of boots.",
        "Hunters slept here and hung up their coats, which are still hanging.",
    ]),
    s("Bone slope", CAVE, T, &[], &[
        "Bones have been rolling down here for a very long time, and anyone who walks on them will be heard.",
        "Sheep, deer and dog, for the most part, and one good belt.",
    ]),
    s("Narrows", CAVE, T, &[], &[
        "A grown person has to turn sideways and breathe out. Whatever lives here has another way round.",
        "The walls are scratched on both sides, about a hand's width apart, all the way through.",
    ]),
    s("Pool cave", CAVE, T | POOL, &[], &[
        "The pool is cold and clean, and the prints round it are of everything on the hill, never two kinds at once.",
        "Blind white fish come up to a light. Some of them are missing pieces.",
    ]),
    s("Larder", CAVE, T, &[], &[
        "What was killed this week is on the left, and what has been left to ripen is on the right.",
        "A sheep, a saddle and half of the horse it was on.",
    ]),
    s("Chimney", CAVE, T, &[], &[
        "A shaft goes up to a coin of daylight. It can be climbed by someone with good shoes and a reason.",
        "Rain comes down here, and frogs, and once a surveyor.",
    ]),
    s("Sleeping cave", CAVE, T, &[], &[
        "Bracken, wool and hair, trodden into a bed with a dip in the middle. It is still warm.",
        "The floor is dry, the draft is good and nothing can come at it from behind. It was chosen with care.",
    ]),
    s("Foot of the shaft", CAVE, T, &[], &[
        "The climb down ends on a heap of stones, and not all of the heap is stones.",
        "A rope hangs here, chewed off a little above head height.",
    ]),
    s("Wet gallery", CAVE, T, &[], &[
        "Water runs down one wall and away through a crack, talking the whole time. It covers other noises.",
        "The clay takes a print very well, and has taken several.",
    ]),
    s("Painted cave", CAVE, T, &[], &[
        "Deer, bulls and small running people, in red. The largest figure has no people near it.",
        "Hands were held to the rock here and painted round, hundreds of them, most missing a finger.",
    ]),
    s("Dripstone hall", CAVE, T, &[], &[
        "Pillars of dripstone, some snapped off short at the same height.",
        "A drip falls somewhere every nine heartbeats, and has built a spike as tall as a child.",
    ]),
    s("Underground pool", CAVE, T | POOL, &[], &[
        "The far side of the water can't be seen, and something on it answers an echo a beat late.",
        "It is still, black and warmer than it should be.",
    ]),
    s("Fallen gallery", CAVE, T, &[], &[
        "The roof has come down here more than once, and is thinking about it.",
        "Someone got as far as this with a pick, and is under the last slab but one.",
    ]),
    s("Bat roost", CAVE, T, &[], &[
        "Ten thousand bats, and what is under ten thousand bats. A lamp sends them all out at once.",
        "The floor moves. It is beetles.",
    ]),
    s("Den", CAVE, T, &[], &[
        "This is as far in as it goes, and everything about it says that it is somebody's.",
    ]),
    s("Dry pocket", CAVE, H, &["Den"], &[
        "Whoever hid in here stayed. The pack is under the head, with a week of food in it, uneaten.",
        "A dry shelf, a tin box and a candle burned halfway. The last line of the note is that it has gone quiet out there.",
    ]),
];

/// What is left of a room whose roof is gone. The first list is for any.
static RUINED: &[(&str, &[&str])] = &[
    ("", &[
"[20-200] Elder has come up through the boards, and is in flower or in berry for half the year.",
"[30-200] The doors and the shelves went for firewood, and the nails are in a heap in the middle.",
"[20-150] Owls have the far end. The near end is all pellets.",
"[30-250] The paint has come off in curls, and lies along the foot of the wall like shavings.",
"[40-300] Fern has the damp side and wallflowers have the dry.",
"[20-150 ground] Cattle get in here out of the sun, and the walls are polished to the height of a cow.",
"[25-200] The lintel has cracked, and has been propped with a gatepost by somebody who cared enough to do it once.",
"[30-200] Lead, glass, hinges and handles have gone, in that order by the look of it.",
"[20-100 ground] Children have a den here, with a password and a stock of apples.",
"[40-300] The wall bulges. A plumb line hangs from a nail beside it, and somebody has been marking where it comes to.",
"[30-300] Someone has carved a very good horse into the window seat.",
"[50-400] An older painting shows through the whitewash in patches: a hand, a dog, half of a face.",

"[-10] Dust sheets are over everything, and something small has moved in under one of them.",
"[-10] A half-packed crate stands in the middle of the {room}, with the straw round it and the lid beside it.",
"[-12] The candles were snuffed, not burned out. Someone meant to be back by evening.",
"[-15] Drawers hang open. Whoever went through the {room} knew what they were looking for, and it wasn't the spoons.",
"[-12] The clock went on for a week after everyone had left, people say, and stopped at ten past four.",
"[-15] A list is pinned to the door of what was to go and what was to stay. Most of what was to stay has gone.",
"[-20] Pale squares on the wall show where things hung. There are a good many of them.",
"[-10] Crumbs, a cup and a chair pushed back. Mice have had the crumbs.",
"[-15] One pane is broken, and the rain has got as far as the carpet.",
"[-20] It is locked, and the key is in it.",
"[-12] Boot prints go once round the {room} in the dust, close to the walls, and out again.",
"[-20] The curtains were taken down and left in a heap, as too heavy for whoever wanted them.",
"[-15] Somebody has been sleeping here, and has folded the blanket.",
"[-25] The damp has come up a hand's breadth since {fall}, and has drawn a line to show it.",
"[-10] Swept and shut up, as if for the summer.",
"[-20] A bird got in and could not get out.",
"[-15] The paint still smells. The {room} was being done up when the news came.",
"[-30] A bucket stands under the leak. It filled some time ago.",
"[150+ ground] A rectangle of lower walls, knee high, with a sheep path through it.",
"[120+ ground] An oak as thick as a man stands in the doorway, and has moved the jamb out of its way.",
"[150+ ground] Only the hearthstone shows, cracked across, in the turf.",
"[200+ ground] The {room} is a hollow in the grass. It is known to have been a room because there is a step down into it.",
"[150+ ground] Dressed stone has been carted off for barns, all but the pieces with faces on them.",
"[100+] Roots have the walls in a grip that is now the only thing holding them up.",
"[200+ ground] A skin of earth has washed in over the floor, deep enough to plow. Somebody has.",
"[120+ ground] What was overhead came down so long ago that the heap has flowers on it.",
"[150+ ground] A shepherd's hut was built in the corner out of the rest of it, and has fallen down as well.",
"[200+] Rain has worn the carving back to lumps. One of the lumps is smiling.",
"[300+ ground] Nothing here is higher than the thistles, but the lines of the walls show brown in a dry summer.",
"[250+ ground] A badger's spoil heap has tiles in it, and a bone hairpin.",
"[150+] Lichen has grown across the floor in rings as wide as cartwheels.",
"[100+ ground] Every joint in the paving has a line of grass in it, so that it looks like a ruled page.",
"[200+ ground] One pier stands by itself, the height of a house, with a nest on top. Nobody local will stand under it.",
"[300+ ground] The people who live near say that giants built it, and point out the giants' sink.",
"[120+ up] A corner of floor is left, held up by one beam, with a thorn bush growing on it.",
"[120+ up] The stairs still come up this far, to a ledge and the sky.",
"[200+ up] Two walls and a window, with a hawk on the sill.",
"[100+ up] Enough floor is left to stand on, for people who don't shift their weight.",
"[150+ up] The beam ends are still in the wall like teeth, and there is a way across on the ledge for those who must.",
"[100+ under] Dry, cold and whole. The vault was built better than what stood on it.",
"[100+ under] Roots have come down through the crown of the vault, and drip.",
"[150+ under] Silt has come in to the height of a knee, and is cracked like a dry pond.",
"[100+ under] Bats hang here in numbers, and the floor is soft.",
"[100+ under] Shelves of slate, still level, with nothing on them but the rings of what stood there.",

        "[15+] Ivy has come in by the windows and is leaving by the roof.",
        "[5-200] Everything that could be carried went in {fall}, and later on, so did the hinges.",
        "[20+] The floor is sound along the walls and nowhere else.",
        "[2-150] Somebody has lit a fire in the middle of the {room}, more than once, with the paneling.",
        "[15+] Plaster has come down in sheets, and under it is an older painting of the same wall.",
        "[30-400] A thorn tree stands where the {room} was warmest.",
        "[3-150] Pigeons have the beams, and what is under them has to be waded through.",
        "[30+] The door is still locked. The wall beside it is not there.",
        "[-60] Broken glass and a single shoe, a good one.",
        "[25+] The rain has been coming in for so long that there is moss in the shape of the furniture.",
        "[1-200] Looters pulled up half the floor of the {room}, and then something made them stop.",
        "[10+] Names have been cut in the wall by visitors, with dates, the latest of them recent.",
        "[5-150] The hearth is full of jackdaws' sticks, right up the chimney.",
        "[1-40] A chair faces the window. Someone put it back on its legs not long ago.",
        "[-60] There are scorch marks to the height of a man, and above them the paint is as bright as it was in {fall}.",
        "[10-90] The ceiling hangs by its lath, and a loud voice would do it.",
        "[10-70] Nettles, tiles and the ribs of a harpsichord.",
        "[-150] Swept bare. Whoever stripped the {room} had time, a cart and a list.",
        "[15+] One wall leans in, and has been propped with a door from somewhere else.",
        "[3+] A fox looks up, and doesn't go.",
        "[1-60] The boards have been taken up and stacked, neatly, and never fetched.",
        "[15+] Snow lies in here until May.",
        "[20+] Under the leaves is a mosaic, and in the mosaic is a hole the size of a spade.",
        "[5-70] The wallpaper has let go, and there are sums on the back of it.",
        "[5+] Bees are in the wall. The whole of the {room} hums.",
        "[20-90] A ladder leads up to a floor that has gone.",
    ]),
    ("Servants' hall", &[
"[-25] The bells on the wall still work. One of them rings now and then, when the wind gets at the wire upstairs.",
]),
("Stable", &[
"[-25] Empty stalls, with the names still over them. The hay is good, and somebody's pony has found that out.",
]),
("Nursery", &[
"[-25] The toys were left in a line by the door, to be packed last.",
]),
("Secretary's office", &[
"[-25] The grate is choked with burned letters, and a corner here and there can be read.",
]),
("Scullery", &[
"[-25] A week's dishes, stacked, by somebody who had been told not to bother.",
]),
("Wardrobe", &[
"[-25] Hooks, lavender and one shoe from each of thirty pairs.",
]),
("Antechamber", &[
"[-25] The benches are still in their ranks, and a petitioner's hat is on the last of them.",
]),
("Music room", &[
"[-25] A lute with its strings let down, by somebody who meant it to last.",
]),
("Officers' mess", &[
"[-25] The regiment's silver went with the regiment. The regiment's debts are on a slate.",
]),
("Porter's lodge", &[
"[-25] The visitors' book is open at the last page. Nobody signed it on the way out.",
]),
("Coach house", &[
"[-25] One coach is left, the one that turns over on corners.",
]),
("Sewing room", &[
"[-25] A flag of {us} lies half hemmed on the table, with the needle in it.",
]),
("Ladies' rooms", &[
"[-25] Eleven trunks were packed and strapped, and there was room on the carts for four.",
]),
("Captain's room", &[
"[-25] The packed bag and the fast horse are gone, as the captain always said that they would be.",
]),
("Portrait room", &[
"[-25] The faces in here were out of favor already, and were left behind with some satisfaction.",
]),
("Steward's office", &[
"[-25] The keys are on their hooks, every one, with a receipt for them made out to nobody.",
]),
("Linen closet", &[
"[-25] Sheets, starched and folded, with bags of lavender between them. Nobody loots sheets.",
]),
("Pantry", &[
"[-25] Jam, in quantity. The looters had come for other things and were sorry afterward.",
]),
("Throne room", &[
"[-25] The throne of {us} is under a sheet, and somebody has pinned a price to the sheet.",

        "[10+] The steps are here, and the holes where the throne was bolted down. {us} was ruled from this spot until {fall}.",
        "[2+] The throne of {us} was too heavy to steal and has been hacked at instead, for the gilt.",
    ]),
    ("Palace court", &[
"[-25] Carts were loaded here day and night for a week. What fell off them is still lying where it fell.",

        "[20+] Saplings have lifted the paving in lines, along the drains.",
        "[2-60] Bonfires were lit here in {fall}, of papers mostly, and the ash has set like slate.",
    ]),
    ("Fountain garden", &[
"[-25] The hedges are a season past clipping, and the fountain has stopped, with its basin full of leaves and one live carp.",
"[15+] The hedges have closed over the paths, and the fountain is a pond with an opinion about where it ends."]),
    ("Gate passage", &["[-80] The gate was opened from the inside in {fall}. The bar is still leaning where somebody stood it."]),
    ("Guardroom", &[
"[-25] Nine breastplates hang in a row, and the tenth peg has a note of resignation on it.",
"[10-200] The guard went off duty in {fall} and hung the keys up. They are rusted together on the hook."]),
    ("Library", &[
"[-25] The shelves have gaps in them, all at eye level. Whoever took the books was tall and in a hurry.",
"[10-120] Mice have eaten {us} from the first ruler to the ninth, and are partway through the laws."]),
    ("Banquet hall", &[
"[-25] The table is laid for sixty, with a mouse at the head of it.",
"[1-60] The great table was sawn up to get it out, and the sawdust is still in the cracks of the floor."]),
    ("Great kitchen", &[
"[-25] The fires are out, the pans are hung, and a pot of something was left to soak that nobody should look into.",
"[3-150] A spit long enough for an ox lies across the hearth, with a wren's nest on the handle."]),
    ("Council chamber", &["[-60] The last council of {us} sat here in {fall}. One chair is pushed back farther than the others."]),
    ("Palace chapel", &[
"[-25] The candles were taken and the altar was not, and the last hymn is still up on the board.",
"[1-400] The rulers of {us} are still listed on the wall, in gold as far as somebody could reach."]),
    ("Wine cellar", &[
"[-25] The good wine went first, in {fall}, and in carts. The rest went on the spot, and the cups are still here.",
"[-90] They drank what they could in {fall} and broke the rest. The floor is still purple."]),
    ("Cistern", &[
"[-25] The pipes still run, and the water is as clean as it ever was. A crown would be easy to lose in it, and people say that one was.",
"[10+] The cistern has gone on filling. The water is up to the third step, with a hat on it."]),
    ("Old records", &["[15+] Rolls of treaties, turned to one gray block by the damp."]),
    ("Royal bedchamber", &[
"[-25] The bed is made, and an empty jewel case is open on it.",
"[2-50] The bed was cut open by people looking for money, and has been slept in since by people without any."]),
    ("Long gallery", &["[-60] Paler squares on the wall show where the rulers of {us} hung. One portrait was left behind."]),
    ("Treasury", &[
"[-25] It is open, and that is all there is to see. The dust shows where eleven chests stood.",
"[5-200] What {us} had left in {fall} is here: a chest of coin with a face on it that nobody will take, the great seal, and a wig."]),
    ("Map room", &["[-100] A map of {us} covers one wall, with borders it had for about a year."]),
    ("Armory", &["[-150] Racks for two hundred spears, and one spear."]),
    ("Barracks", &[
"[-25] The bunks are stripped, and a hand of cards was left face down on a drum, as if to be finished.",
"[1+] The bunks were burned for warmth in the winter after {fall}, by the last of the garrison."]),
    ("Records room", &["[-80] Petitions to the last ruler of {us}, in bundles, none of them opened."]),
    ("Jailer's room", &["[-150] The register's last page says that everyone was let go. The keys to the end cell are still on the ring."]),
];

/// How a hidden way is found.
const HIDDEN: [&str; 12] = [
    "The mortar round four of these stones is painted on.",
    "A candle held here leans toward the wall.",
    "The floor is worn in a curve, by a door that isn't there.",
    "This stretch of wall gives back a different sound when it is knocked on.",
    "Lifting the lamp bracket a finger's width lets the wall swing in.",
    "One stone in the bottom row is cleaner than its neighbors, and it slides.",
    "The panel opens if it is pushed low down on the left, where the grain is dark from hands.",
    "Dust lies everywhere along this wall but here.",
    "A drip runs down the wall and goes in at a crack that is too straight.",
    "The seam can be felt with a thumbnail, and the catch is at the height of a child.",
    "It is held shut by a wedge, tapped in from this side. Somebody meant whatever is in there to stay in.",
    "Two of the shelves are nailed up and the third is hinged.",
];
const HIDDEN_WILD: [&str; 4] = [
    "What looks like the end of the cave is a slab stood on edge, and there is air behind it.",
    "Stones have been piled here by hand, by somebody on the other side.",
    "The water's old channel goes on under the rock, at the height of a crawling man.",
    "Soot on the roof runs straight into the wall.",
];

const HELD: &[&str] = &["Castle", "Palace", "Gatehouse"];
const BURIED: &[&str] = &["Tomb", "Relic", "Battlefield"];
const EMPTY: &[&str] = &["Ruin", "Old capital", "Plague grave"];

/// How a door is shut, and where: its name, what is said at it, in the room behind it and in the room that opens it.
type Shut = (&'static [&'static str], &'static str, &'static str, &'static str, &'static str);

static LOCKS: &[Shut] = &[
    (
        HELD,
        "Locked door",
        "Iron, with a good lock. {steward} wears one key to it, and the other hangs in {where}.",
        "The door is kept locked, and the spare key is in {where}.",
        "The spare key to {behind} hangs behind the door here, under a hat.",
    ),
    (
        HELD,
        "Barred door",
        "There is no lock and no handle. It is barred from inside, and the bar is lifted by a chain that comes out in {where}.",
        "The bar on the door is worked from {where}, so that nobody in here can be made to open it.",
        "A chain comes out of the wall at the height of a hand. Pulling it lifts the bar on the door of {behind}.",
    ),
    (
        HELD,
        "Guarded door",
        "Two guards stand here and let nobody by without the word. It is changed each night, and written down in {where} for the officers who forget it.",
        "The guards on the door want the night's word, which is written down in {where}.",
        "Tonight's word for the guards at {behind} is written on a slate here: it is {elder}, crossed out, and then {kin}.",
    ),
    (
        BURIED,
        "Sealed door",
        "A slab with no handle and five birds carved on it, each of which sinks when it is pressed. The order is painted on the wall of {where}, and any other lets go of a stone overhead.",
        "The slab at the door moves only for the five birds, in the order that is painted in {where}.",
        "Five birds are painted here one behind another, each of a different kind. It is the order that opens {behind}.",
    ),
    (
        BURIED,
        "Bronze door",
        "[20+] Bronze, green, and locked. The keyhole takes three teeth, and the key went with the one who last used it, as far as {where}.",
        "The bronze door has one key, and that is in {where}.",
        "Someone who came later than the rest sits against the wall here with a three-toothed bronze key in one hand. It is the key to {behind}.",
    ),
    (
        BURIED,
        "Counterweight door",
        "A stone block fills the doorway, on two chains that go up into the roof. It rises when the counterweight comes down, and that is in {where}.",
        "A block shuts the way in, and is raised from {where}.",
        "A stone hangs here in a net, wedged with a beam. When the beam is knocked out the stone drops, and the door of {behind} goes up.",
    ),
    (
        EMPTY,
        "Locked door",
        "Oak, and still locked. Whoever left it so meant to come back, and hid the key in {where}.",
        "The door was locked by the last to leave, who hid the key in {where}.",
        "A key is under the loose stone by the wall, wrapped in a stocking. It fits the door of {behind}.",
    ),
    (
        EMPTY,
        "Wedged door",
        "[10+] A beam has come down across the door, and no two people could shift it. A cart jack would, and there is one in {where}.",
        "A fallen beam holds the door shut, and it wants the cart jack from {where}.",
        "A cart jack stands in the corner, rusted but sound, strong enough to lift the beam off the door of {behind}.",
    ),
    (
        EMPTY,
        "Chained door",
        "Someone has put a new chain on it, with a padlock, and keeps the key in {where}.",
        "The chain on the door is new, and the key to it is in {where}.",
        "A small bright key hangs on a nail here, by itself. It is for the chain on the door of {behind}.",
    ),
];

/// One thing more to be found, and where: in the first of these rooms there is, or for none named, somewhere about as far
/// in as `deep`, from 0 to 1.
struct Beat {
    kind: Trace,
    rooms: &'static [&'static str],
    deep: f64,
    name: &'static str,
    says: &'static str,
}

const fn b(kind: Trace, rooms: &'static [&'static str], name: &'static str, says: &'static str) -> Beat {
    Beat { kind, rooms, deep: 0.5, name, says }
}

const fn at(kind: Trace, deep: f64, name: &'static str, says: &'static str) -> Beat {
    Beat { kind, rooms: &[], deep, name, says }
}

/// Something going on in a place, told in the order it might be found out.
type Plot = (&'static [&'static str], &'static [Beat]);

use Trace::{Danger, Secret, Treasure};

static PLOTS: &[Plot] = &[
    (&["Castle"], &[
        b(Secret, &["Kitchen", "Garrison kitchen"], "One supper too many", "{cook} sends up one more supper than there are names on the garrison's roll, and has been told to say it is for the dogs."),
        b(Danger, &["Barracks", "Guardroom", "Stable"], "Two paymasters", "Half the garrison takes {rival}'s silver as well as its own, and each of them believes that he is the only one."),
        b(Secret, &["Second chamber", "Great chamber", "Solar"], "The guest upstairs", "[4+] {guest} has been kept here under another name for four years. The door locks from outside, and the one who has the key can be talked to."),
        b(Treasure, &["Storeroom", "Well room", "Jailer's room"], "The ransom", "{rival} has paid already. The money came by night, was never mentioned to {ruler}, and is under the third flagstone."),
    ]),
    (&["Castle"], &[
        b(Danger, &["Portcullis room"], "The frayed rope", "One strand of the portcullis rope has been cut and tarred over. The next time it is dropped it will not come up."),
        b(Secret, &["Castle chapel", "Chaplain's room"], "A list in the hymnal", "Eleven names, a date nine days off and the word 'postern', in the priest's hand."),
        b(Danger, &["Well room", "Wine cellar", "Storeroom"], "Barrels of pitch", "Six barrels marked as herring stand against the one wall that holds the rest up."),
        b(Treasure, &["Wardrobe", "Great chamber", "Solar"], "A traveling chest", "Jewels, deeds and a carter's coat, packed by {kin}, who has been told about the nine days."),
    ]),
    (&["Castle", "Manor"], &[
        b(Secret, &["Great hall"], "The wrong portrait", "The {elder} in the picture has brown eyes. The oldest servants remember them as gray."),
        b(Secret, &["Study", "House chapel", "Castle crypt", "Chaplain's room"], "The page put back", "A marriage was cut out of the register and later sewn in again. By it, everything here belongs to {hand}."),
        b(Danger, &["Kitchen", "Servants' hall"], "Something in the salt", "{cook} was paid by {rival} to season one plate at one dinner, and has lost sleep over it but has not sent the money back."),
        b(Treasure, &["Great chamber", "Wardrobe"], "{elder}'s ring", "It is sewn into the hem of a coat that is about to be given to the poor."),
    ]),
    (&["Palace"], &[
        b(Secret, &["Secretary's office", "Clerks' room"], "Two hands", "The last three decrees of {ruler} were signed by somebody who holds a pen differently."),
        b(Secret, &["Royal bedchamber", "Palace chapel"], "The one in the slippers", "{ruler} has not been seen up close since the winter. The physician comes twice a day, and leaves by the kitchen."),
        b(Danger, &["Portrait room", "Guardroom"], "The new guard", "He holds his halberd like a man who learned on something shorter. {rival} got him the place."),
        b(Treasure, &["Wardrobe", "Secretary's office"], "The real seal", "It is inside a hollow bed knob, and until it turns up nothing signed this year is law."),
    ]),
    (&["Palace"], &[
        b(Treasure, &["Library", "Map room"], "A treaty, uncut", "{rival} gave up two provinces by it, sixty years ago. No one has read it because it was shelved under poetry."),
        b(Danger, &["Great kitchen", "Scullery"], "The taster's cough", "The taster has been ill since Tuesday and has told only {cook}, who has told only everybody."),
        b(Secret, &["Music room", "Banquet hall"], "The march with a wrong note", "The same wrong note is in every copy, and a man at the back of the hall writes something down each time it is played."),
        b(Danger, &["Cistern", "Wine cellar"], "A raft of powder", "Kegs on a raft, moored under the throne room, with a slow match in oilcloth. The boatman comes on the night of the ball."),
    ]),
    (&["Temple"], &[
        b(Secret, &["Vestry"], "The offerings book", "The plate takes in half of what it did, and the crowd is no smaller. {steward} carries it from the nave to here alone."),
        b(Danger, &["Bell tower"], "The sawn beam", "The beam under the great bell is cut nearly through. It will be rung for {owner}'s feast day, by six men standing under it."),
        b(Treasure, &["Mason's room", "Priests' tombs"], "The plate money", "[1+] Forty purses, one for each week, in a coffin with {steward}'s own name on the lid."),
    ]),
    (&["Temple"], &[
        b(Secret, &["Infirmary", "Side chapel"], "The man who asked for a bed", "{guest} came in with a wound and a story. The wound is from the inside of a shield, so he was holding the other end."),
        b(Danger, &["Porch"], "Three patient beggars", "They have not looked at the plate once. They are waiting for {guest} to come out, and the law of the place says that they may wait."),
        b(Treasure, &["Ossuary", "Crypt hall", "Founder's tomb"], "What he brought with him", "A regiment's pay in gold leaf, rolled in altar candles. He has told {owner} about it in confession, and {owner} has not slept."),
    ]),
    (&["Inn"], &[
        b(Secret, &["Taproom"], "The left-hand table", "Drinks at this table are never paid for, only noted. The regulars turn their chairs when somebody new sits down."),
        b(Danger, &["Beer cellar", "Storeroom"], "The ramp trap", "The lowest rung of the cellar ladder rings a bell in {owner}'s room, and {owner} sleeps with a crossbow."),
        b(Treasure, &["Buttery", "Innkeeper's room"], "A barrel that sloshes wrong", "It has a hand of beer on top, and under that, wrapped in wax, silk that {rival} reported stolen and was paid for."),
    ]),
    (&["Inn"], &[
        b(Danger, &["Private parlor"], "Poured for two", "One of the two cups on the table has not been touched, and the wasps that tried it are lying beside it."),
        b(Secret, &["Stable", "Tack room"], "The dead man's horse", "The horse belongs to a king's messenger who by every account rode on two days ago."),
        b(Treasure, &["Linen closet", "Dormitory"], "The messenger's bag", "{hand} found it in the laundry shaft, cannot read, and would like somebody to say what it is worth."),
        b(Danger, &["Inn yard"], "Something down the well", "The bucket has come up light since then. Nobody has said why the inn has gone over to beer."),
    ]),
    (&["Shop", "Warehouse", "Guildhall"], &[
        b(Secret, &["Counting closet", "Tally room", "Treasurer's office"], "A second column", "Beside each sum is another in pencil, always a tenth of it, and the initial of {rival}."),
        b(Danger, &["Workshop", "Cooperage", "Porter's lodge"], "The collector", "{rival}'s man comes on the last night of the month, and this time {owner} doesn't have it."),
        b(Treasure, &["Storeroom", "Strongroom", "Stock cellar"], "The other tenth", "{hand} has been taking a tenth as well, out of the same box, and keeps it in a paint pot."),
    ]),
    (&["Shop", "House"], &[
        b(Secret, &["Bedchamber", "Family room"], "The packed bag", "{kin} means to leave on the first dry morning and has told one person, who is not {owner}."),
        b(Danger, &["Stock cellar", "Cellar"], "The bad stair", "The fourth stair has been sawn from below. It would bear a child but not {owner}."),
        b(Treasure, &["Workshop", "Kitchen", "Hall"], "Behind the loose brick", "Rings, all of them too small for {owner}, with a pawnbroker's ticket for each."),
    ]),
    (&["House"], &[
        b(Secret, &["Garden"], "The patch dug twice", "A dog, a box or {elder}, depending on which of the family is asked."),
        b(Treasure, &["Loft", "Bedchamber", "Children's room"], "The rag doll", "It is heavy because it is full of coins. The child knows, and has been buying sweets with foreign gold."),
        b(Danger, &["Kitchen", "Hall"], "The smell of almonds", "{rival} brought the cake round as a peace offering, and nobody has cut it yet."),
    ]),
    (&["Warehouse", "Guildhall"], &[
        b(Danger, &["Hoist loft", "Assembly hall"], "The slack chain", "The pin of the great hoist has been swapped for a wooden one, painted black."),
        b(Secret, &["Main floor", "Records room", "Council room"], "Bay eleven", "[1+] By the book it has been empty for a year. The rent on it is paid each quarter in coins from a realm that no longer exists."),
        b(Treasure, &["Bonded cellar", "Cold store", "Storeroom"], "Pepper", "One sack in the salt pile is pepper, and worth more than the building."),
    ]),
    (&["Mill"], &[
        b(Danger, &["Gear room"], "The catch that slips", "The brake on the great wheel holds until somebody leans on it. It took {elder}'s arm."),
        b(Secret, &["Meal store", "Grinding floor"], "Chalk in the flour", "The sacks for the garrison are one part in ten chalk. {steward} up at the castle knows, and takes a share."),
        b(Treasure, &["Wheelhouse", "Sack yard"], "Under the paddle", "A chain runs down into the race. On the end of it is a box, and in the box is the share that {steward} hasn't been sent."),
    ]),
    (&["Farm"], &[
        b(Secret, &["Barn"], "The hired man's hands", "{guest} came for the harvest and stayed. Those hands have held a sword for longer than a scythe."),
        b(Danger, &["Byre", "Stable"], "The scrubbed stall", "Whatever killed the last two cows was here again. The boards are broken outward."),
        b(Treasure, &["Old cellar", "Root cellar", "Parlor"], "The plow's find", "A bronze horse as long as a hand, turned up in the low field. {owner} uses it as a doorstop, and {rival} has offered too much for it."),
    ]),
    (&["Manor"], &[
        b(Secret, &["Gallery", "Nursery"], "Footsteps at two", "It is only {kin}, walking. But {kin} walks to the same door every night, stands there, and goes back to bed."),
        b(Danger, &["Walled garden"], "The north bed", "One plant has been dug up, roots and all, since Sunday. The label is still there and it has a skull on it."),
        b(Treasure, &["Study", "Wine cellar"], "The last bottle", "The cork is wax, and inside it is a deed to the whole of the valley, signed, sealed and older than {rival}'s."),
    ]),
    (&["Gatehouse"], &[
        b(Secret, &["Toll room"], "The short entry", "One wagon a week is written down as hay and pays for hay. It is very low on its axles for hay."),
        b(Danger, &["Portcullis room"], "Greased on one side", "Only one of the portcullis grooves has been greased. Dropped in a hurry it will jam halfway, with whoever is under it."),
        b(Treasure, &["Storeroom", "Watch store", "Stone store"], "What the hay was", "Two crates of new mail shirts, in {rival}'s size and enough for forty of {rival}'s friends."),
    ]),
    (&["Gatehouse"], &[
        b(Secret, &["Holding room", "Porter's lodge"], "The traveler with no papers", "{guest} has been held here since morning, asks every hour what the time is, and has paid someone to be let go at dusk."),
        b(Danger, &["Watch beds", "Guardroom"], "A generous barrel", "It was sent to the watch by a well-wisher, and the four who have drunk from it can't be woken."),
        b(Treasure, &["Watch captain's room"], "The price of the gate", "It is in {steward}'s boot: half of a cut gold piece of {rival}'s, with the other half to come when the gate is opened."),
    ]),
    (&["Academy"], &[
        b(Secret, &["Academy library", "Rare books"], "The borrowed page", "The same page has been cut from every copy of one book. The cuts are fresh, and made by someone left-handed."),
        b(Secret, &["Copyists' room", "Classroom"], "A left-handed copyist", "{guest} has been paid to make the page again with one line changed. It concerns who owns the ground that the academy stands on."),
        b(Danger, &["Specimen store", "Instrument room"], "The jar that was moved", "It holds spirit, not water, and stands now where a lamp is lit every evening at six."),
        b(Treasure, &["Old stacks", "Robing room"], "The first copy", "[40+] It was misfiled forty years ago under sermons, page and all, and would settle it."),
    ]),
    (&["Academy"], &[
        b(Danger, &["Anatomy room"], "Thursday's subject", "Under the sheet is a man who was seen in the commons on Tuesday. The marks on his neck were made by a gown cord."),
        b(Secret, &["Scholar's room", "Commons"], "The empty place at table", "Nobody will say who used to sit here. {hand} will, for a meal somewhere else."),
        b(Treasure, &["Bursar's office", "Star tables"], "What he had found", "A paper in the dead man's hand that proves that {owner}'s great work was written by {elder}, a page at a time."),
    ]),
];

/// What goes on in a place while what happened there is still fresh.
static FRESH: &[Plot] = &[
    (&["Tomb"], &[
        b(Secret, &["Forecourt"], "This morning's flowers", "[-20] Cut flowers, and wine poured on the stone. {second} comes every day, and would rather not be asked about it."),
        b(Danger, &["Entrance passage"], "The last block", "[-20] It was set in a hurry and has not bonded. It weighs as much as four horses, and it moves when it is leaned on."),
        b(Treasure, &["Painters' room", "Offering room"], "Unpaid", "[-20] {robber}, who cut the letters on the door, was never paid for them, and has put a gold plate by in a paint pot until the matter is settled."),
    ]),
    (&["Relic"], &[
        b(Secret, &["Old way in"], "New turf", "[-20] The bank over the door was cut and laid back lately, and the seams still show in a dry week."),
        b(Danger, &["Wardens' room"], "Six wardens", "[-20] {digger} and five others were told in {year} to let nobody by, and nobody has come to tell them anything else. They would like some news, and will ask for it over a drawn bow."),
        b(Treasure, &["Weighing room", "Masons' yard"], "What it was wrapped in", "[-20] The {what} came here in cloth of gold, and the wrapping was thrown behind a stack of stone as being of no use."),
    ]),
    (&["Ruin"], &[
        b(Secret, &["Market hall", "Shrine"], "The one who came back", "[-20] {second} has returned for something, sleeps here, and asks whoever comes in whether they were followed."),
        b(Danger, &["House cellar"], "Props gone for firewood", "[-20] The cellar props were burned on the last cold night. The floor over it is holding for want of a reason not to."),
        b(Treasure, &["Shrine", "Back room"], "Left in trust", "[-20] A box of {town}'s silver, with a receipt. The family who were to fetch it have not come yet."),
    ]),
    (&["Old capital"], &[
        b(Secret, &["Guardroom", "Gate passage"], "Still on the strength", "[-20] {digger} of the old guard has stayed on, keeps the keys polished and will show people round, all but one door."),
        b(Danger, &["Throne room", "Banquet hall"], "The chandelier", "[-20] Its rope was cut halfway through by somebody who was then called away."),
        b(Treasure, &["Secretary's office", "Library", "Old records"], "The drawer nobody forced", "[-20] It holds the letters that show who in {us} sold the rest, and for how much. Several of them are alive."),
    ]),
    (&["Plague grave"], &[
        b(Secret, &["Gravedigger's house"], "One who was not on the list", "[-20] {digger} buried a man who hadn't died of anything, for money, and has been drinking the money."),
        b(Danger, &["Lime house"], "Live lime", "[-20] The sacks are new and the roof leaks. The next hard rain will set the whole of it boiling."),
        b(Treasure, &["Bearers' room", "Tool room"], "The boot under the bench", "[-20] It is full of rings, and each has a paper tied to it with a street and a door."),
    ]),
    (&["Battlefield"], &[
        b(Secret, &["Surgeons' tent"], "One who lived", "[-10] {guest} was left here for dead, was not, and has been living on the stores ever since."),
        b(Danger, &["Camp"], "Wound and set", "[-20] A great crossbow still stands by the gap with its bolt in, and bindweed has begun to take up the slack."),
        b(Treasure, &["Commander's tent"], "The field desk", "[-20] It was buried under the boards in a hurry, with the captains' pay in it, counted into bags with their names on. Most of the names are in the barrow."),
    ]),
];

/// What came after, in a place that a history left: who broke in, and what of them is here yet.
static RAIDS: &[Plot] = &[
    (&["Tomb"], &[
        b(Secret, &["Entrance passage", "Outer chamber"], "Two names in soot", "{robber} and {second}, {later}. Under it, in the same hand and shakier, is {second} on its own."),
        b(Danger, &["False tomb", "Pillared hall"], "The lid", "The false coffin's lid is hung to fall back on whoever lifts it. It has done so once, and {robber}'s boots are still sticking out."),
        b(Treasure, &["Goods chamber", "Robbers' tunnel"], "A sack by the wall", "{second} got as far as this with two gold cups and a mirror, put them down to rest, and thought better of it."),
        b(Danger, &["Robbers' tunnel"], "The bad props", "Three of the coffin boards are carrying the whole hill, and creak when a hand is laid on them."),
    ]),
    (&["Tomb"], &[
        b(Secret, &["Forecourt"], "Fresh flowers", "[30+ over] Someone has left them on the step, this week, tied in the colors of {us}, which nobody has had a reason to wear for a long time."),
        b(Danger, &["Entrance passage", "Outer chamber"], "The bell cord", "A cord across the passage at knee height runs to a bell far inside. It is not old, and somebody is there to hear it."),
        b(Treasure, &["Guardians' room", "Lower shrine"], "What the keepers keep", "[over 40+] A box of offerings, a roll of names going back to {year}, and enough silver to bury a ruler of {us} properly, when there is one."),
        b(Danger, &["Household graves", "Lower landing"], "The last three guards", "[20+] Three old people live down here and still keep the watch for {dead}. They have pikes, and are not used to being asked anything."),
    ]),
    (&["Relic"], &[
        b(Secret, &["Old way in", "Wardens' room"], "The seventh warden", "[2+] The duty list has six names, but there are seven cups. The seventh wrote to {them} every month, and copies of the letters are under a bunk."),
        b(Danger, &["Hall of six doors", "False vault"], "The honest door", "Five of the doors are painted on solid rock, and to pull their handles lets the ceiling down a little. It has been pulled down a good way already."),
        b(Treasure, &["Wardens' graves", "Weighing room"], "The wardens' wages", "[12+] Eleven years of pay from a realm that wasn't there any more. They seem to have paid themselves, and then not known where to spend it."),
        b(Danger, &["Flooded chamber", "Well chamber"], "The slippery ledge", "[20+] The ledge round the water has been greased, long ago and thoroughly. {robber} is at the bottom, with a lantern."),
    ]),
    (&["Relic"], &[
        b(Secret, &["Old way in"], "A camp by the stair", "{robber}'s party was here in {later}: five plates, a good rope and a plan of the place with the true vault marked in the wrong corner."),
        b(Danger, &["False vault", "Wardens' shrine"], "Whoever came out last", "Four people died around this plinth, of each other. The fifth took the copy, and presumably found out when trying to sell it."),
        b(Treasure, &["Wardens' room", "Masons' yard"], "The fifth pack", "Climbing irons, a purse, and the bill of sale for the {what} of {us}, made out in advance to {them}."),
    ]),
    (&["Ruin"], &[
        b(Secret, &["Market hall", "Weigh room"], "The last vote", "The count chalked on the wall says that they voted to stay. Somebody rang the bell and loaded the carts anyway."),
        b(Danger, &["Drain", "Cistern", "House cellar"], "The next hard rain", "The drains are dammed with rubbish above here. When it goes, the cellars will fill to the roof in the time it takes to say so."),
        b(Treasure, &["Grain pit", "Cache", "Digging"], "The town chest", "It holds the savings of {town}, sealed, with a note from the clerk that says where to forward it."),
    ]),
    (&["Old capital"], &[
        b(Secret, &["Guardroom", "Porter's lodge"], "Someone else's bar", "The bar of the gate was lifted in {fall} by a person of about {robber}'s height. The mark of a ring is in the grease."),
        b(Danger, &["Throne room"], "The painted ceiling", "Nine tons of plaster rulers are held up by one beam, and the beam is held up by habit."),
        b(Treasure, &["Portrait room", "Library", "Secretary's office"], "The hollow frame", "The last ruler of {us} hid a crown's worth of stones in a picture frame. The picture is so bad that nobody has stolen it."),
        b(Danger, &["Wine cellar", "Cistern"], "The soft floor", "The flags here float on mud. The hole is hat-shaped where somebody found out."),
    ]),
    (&["Plague grave"], &[
        b(Secret, &["Long grave", "Burial ground"], "One grave too deep", "It was opened in {later} by {robber}, from the look of the spade, and filled in again far too carefully."),
        b(Danger, &["Closed ward", "Physicians' room"], "The sealed jars", "Whatever the physicians drew from the sick in {year} is still in here under wax. One of the seals is weeping."),
        b(Treasure, &["Bearers' room", "Gravedigger's house", "Tool room"], "The bearers' share", "Rings and buttons, a boot full. They took one from each and wrote down whose, meaning to give them back."),
        b(Danger, &["Collapsed vault", "Bone hall"], "A roof of boards", "[2+] The grass above is held up by coffin lids. A person on it, or a loud noise under it, is about what it can bear."),
    ]),
    (&["Battlefield"], &[
        b(Secret, &["Commander's tent"], "The second order", "Two copies of the same command lie under the boards, and one says to hold where the other says to fall back. Both have the commander's seal."),
        b(Danger, &["Sappers' gallery", "Barrow steps"], "The charge that did not go", "Pitch, straw and forty old props with an axe cut in each. It wants only one good blow, and somebody has left the axe."),
        b(Treasure, &["Captains' chamber", "Hall of the dead"], "The odd one out", "The seventh captain wears the ring of {them} under his glove. He seems to have been on both sides, and to have done well out of each."),
        b(Danger, &["The field"], "Caltrops", "[1-100] Four-pointed iron spikes lie all through the long grass by the bank, as sharp as in {year}."),
    ]),
];

/// Who has the place now.
static DWELLERS: &[Plot] = &[
    (&["Ruin", "Old capital", "Tomb", "Relic"], &[
        at(Secret, 0.05, "Snares", "[3+] Rabbit wires, set by somebody who knows how, and checked this morning."),
        at(Danger, 0.45, "Deserters", "[3+] Seven soldiers who left {crown} without asking live here under {digger}, a corporal. They are hungry, ashamed and better armed than they look."),
        at(Treasure, 0.65, "Company property", "[3+] A drum, a pay box they have sworn not to open, and the colors of the regiment, folded."),
    ]),
    (&["Ruin", "Tomb", "Relic", "Plague grave", "Battlefield"], &[
        at(Secret, 0.1, "Muddy paws", "[25+] Tracks as broad as a spread hand come out in the evening and go in before light, always by the same side."),
        at(Danger, 0.6, "The sow badger", "[25+] She is as big as a sheepdog, has five cubs behind her and has dug the floor away under three rooms."),
        at(Treasure, 0.75, "Bedding", "[25+] She has lined the nest with whatever was soft: moss, a cloak and a purse with the money still in it."),
    ]),
    (&["Ruin", "Tomb", "Relic", "Old capital", "Battlefield"], &[
        at(Secret, 0.15, "A lamp still warm", "[20+] The oil in it is good, and the wick has been trimmed by somebody with one hand steadier than the other."),
        at(Danger, 0.5, "{digger}, who lives here", "[20+] {digger} has been digging here alone for nineteen years, has moved all the marker stones to mislead others, and no longer remembers which ones."),
        at(Treasure, 0.7, "{digger}'s notes", "[20+] Every room is drawn to scale in forty small books, with its hiding places. The last six books are all of one room, over and over."),
    ]),
    (&["Old capital", "Ruin", "Plague grave", "Battlefield"], &[
        at(Secret, 0.2, "Fresh wheel marks", "[2+] A handcart comes and goes by night, light on the way in and heavy on the way out."),
        at(Danger, 0.5, "The bone buyers", "[2+] {second} and four cousins dig up the dead and sell them by weight for the fields. They would rather not be known for it at home, and have shovels."),
        at(Treasure, 0.6, "The sorted heap", "[2+] Buckles, rings and teeth, put aside from the bones and shared out in five piles, one smaller than the rest."),
    ]),
];

/// What lairs in a cave, told by what its find says of it.
struct Beast {
    words: &'static [&'static str],
    den: &'static str,
    larder: &'static str,
    signs: Beat,
    danger: Beat,
    hoard: Beat,
}

static BEASTS: &[Beast] = &[
    Beast {
        words: &["White bears"],
        den: "Thirty of them winter here, packed like loaves, and the breath of thirty bears has iced the roof. The one by the way in is not asleep.",
        larder: "Seals under snow, stacked, and a sledge with the traces bitten through.",
        signs: b(
            Secret,
            &["Cave mouth", "Outer cave"],
            "White hairs",
            "They are caught on the rock at the height of a rider's knee, and at the height of a rider's hat.",
        ),
        danger: b(
            Danger,
            &["Narrows", "Low crawl", "Bone slope"],
            "The cub",
            "It is alone, friendly and the size of a sheep. Its mother is close enough to have heard it squeal.",
        ),
        hoard: b(
            Treasure,
            &["Den", "Old camp"],
            "The hunters' furs",
            "Forty pelts, scraped and baled, worth a ship. The hunters who baled them did not wait for the ship.",
        ),
    },
    Beast {
        words: &["outlaws", "wanted"],
        den: "Bunks for twenty, a table and a chair that was once in a church. {digger} runs the place and settles quarrels with a coin, which has two heads.",
        larder: "Eleven kinds of cheese, all stolen, and a cow that nobody has had the heart to deal with.",
        signs: b(Secret, &["Outer cave", "Cave mouth"], "The whistle", "Three pebbles on a ledge mean come in, and two mean soldiers. There are two."),
        danger: b(Danger, &["Narrows", "Chimney", "Bone slope"], "The boulder", "It is propped with a stick over the only way through, and the string goes to a boy with nothing else to do."),
        hoard: b(Treasure, &["Den", "Sleeping cave"], "Shares", "Each has a box with a name on it. The dead men's boxes are kept for their children, and are full."),
    },
    Beast {
        words: &["wings", "Birds", "Eyrie", "Roost"],
        den: "The nest is ship's rope and whole young trees, and the two eggs in it are the size of a bucket.",
        larder: "Sheep, dropped from a height, and a bell wether with its bell still on.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "A feather", "It is as long as an arm, and the shaft has been chewed by something that was not afraid to come this close."),
        danger: b(Danger, &["Dripstone hall", "Foot of the shaft", "Chimney"], "The way they come in", "There is a hole in the roof here that is dark for as long as it takes something to fold its wings."),
        hoard: b(Treasure, &["Den"], "What shines", "They line the nest with whatever catches the light: harness brass, a sword and a gilt weathercock."),
    },
    Beast {
        words: &["Giants", "footprints"],
        den: "One bed, eighteen feet long, made up neatly with sails. There is a second, smaller, that has been empty for some time.",
        larder: "Oxen hang from hooks made of anchors. The salt is kept in a font.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "Tally marks", "Someone counts days on the rock, in strokes a yard high, and stops at each new moon."),
        danger: b(Danger, &["Bone slope", "Narrows"], "The doorstop", "A round stone, taller than two men, is rolled across here at night from the inside."),
        hoard: b(Treasure, &["Den", "Dripstone hall"], "A shelf of small things", "Cartwheels, a rowboat and a church bell, set out in a row by somebody who thinks that they are pretty."),
    },
    Beast {
        words: &["sand", "pit in the dunes", "Scorpions", "Glass", "glass"],
        den: "The floor is glass, dark green, and has run in ripples away from the middle. Something heavy has curled up there while it was soft.",
        larder: "Camels, dry as paper, with one neat hole in each.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "Lines in the sand", "Rows of small pits, in pairs, the pairs a cart's width apart."),
        danger: b(Danger, &["Fallen gallery", "Wet gallery", "Narrows"], "The slope that runs", "The sand here pours if it is stepped on, down a funnel with something waiting at the bottom that has only to be patient."),
        hoard: b(Treasure, &["Den", "Foot of the shaft"], "A caravan's worth", "Six packs of saffron and lapis, good as new. Whatever lives here has no use for them."),
    },
    Beast {
        words: &["Wolves", "pack that runs", "Howl"],
        den: "Forty hollows in the dust, one apart from the rest and larger. The pups are kept in the middle, and one of them is not a wolf but a boy.",
        larder: "Elk, brought in from miles off, cracked for the marrow by jaws that would go round a fence post.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "The scent post", "Every wolf that comes in stops here, and at the same height a scrap of cloth has been tied, again and again, by small hands."),
        danger: b(Danger, &["Narrows", "Bone slope"], "The watcher", "One always stays behind when the pack hunts. It is old, has one ear, and makes no noise at all."),
        hoard: b(Treasure, &["Den", "Dry pocket"], "A silver collar", "It was made for the largest neck in the pack by someone who got close enough to put it on."),
    },
    Beast {
        words: &["snake", "Coils"],
        den: "The coils fill it like rope in a locker. It is asleep, and has been since the leaves turned, and there is moss on it.",
        larder: "Pellets of hair and antler, each as big as a barrel.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "A shed skin", "It hangs across the rock like washing. It is forty paces long, and it is last year's."),
        danger: b(Danger, &["Wet gallery", "Narrows"], "The middle of it", "What looks like a bank of wet stone across the passage has a pulse, about once a minute."),
        hoard: b(Treasure, &["Den"], "Old offerings", "People brought it gold plates once, and children on them. The plates were left."),
    },
    Beast {
        words: &["webs"],
        den: "The web goes from wall to wall in sheets, white and thick as felt, with a round door in it.",
        larder: "Bundles, hung by size. Some of the small ones are still moving.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "One thread", "A line as thick as a bootlace runs in from the entrance along the wall. It hums when it is touched, a long way in."),
        danger: b(Danger, &["Dripstone hall", "Chimney", "Wet gallery"], "Overhead", "She does not come along the floor. The roof here is higher than a lantern reaches."),
        hoard: b(Treasure, &["Larder", "Den"], "The third bundle", "It has a sword sticking out of it, and a hand on the sword, and rings on the hand."),
    },
    Beast {
        words: &["Apes"],
        den: "A fire is kept here, and has been for longer than most realms have lasted. The oldest of them feeds it, and slaps the young ones who come too close.",
        larder: "Fruit, sorted by how soon it will spoil, and a stack of dry wood under a hide.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "Being watched", "Every branch outside has a stone sitting in its fork, ready to throw."),
        danger: b(Danger, &["Narrows", "Chimney"], "The drop stones", "Rocks the size of a head are piled over the way through, and there is somebody up there who has practiced."),
        hoard: b(Treasure, &["Painted cave", "Den"], "Things they were given", "Mirrors, a clock and a lens. Traders came here once and were treated fairly, and it was not the apes who broke it off."),
    },
    Beast {
        words: &["rowboats", "wrecks", "singing", "Seals", "lake", "nets"],
        den: "It is half in the water. The dry half has a bed of sailcloth and weed, with a hollow in it as long as a boat.",
        larder: "Fish by the hundred, all with the heads off, laid out like spoons, and one oar.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "Folded clothes", "Coats, boots and a wedding dress, folded square on a dry ledge. Whoever does it takes care."),
        danger: b(Danger, &["Pool cave", "Underground pool"], "The second set of ripples", "Something in the pool moves off when a light comes near, goes round, and comes back closer to the edge."),
        hoard: b(Treasure, &["Den", "Dripstone hall"], "Ships' names", "Boards with names on them stand along the wall in order of size, with the captain's box from each set under it, unopened."),
    },
    Beast {
        words: &["old woman", "Lights move", "Hag"],
        den: "A chair, a kettle, two hundred candles and an old woman who says that this is the wrong day, and to sit down.",
        larder: "Jars, thousands, each with a slip of paper in it and nothing else. The papers are questions.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "A swept step", "The step has been swept, and a cup of something hot stands on it. There is one cup for each person who has come."),
        danger: b(Danger, &["Wet gallery", "Fallen gallery"], "The lights", "They keep to the deep side of the path. Those who followed them are down there, with their lanterns still lit."),
        hoard: b(Treasure, &["Painted cave", "Den"], "Payment", "She takes the thing a person is proudest of. They are on a shelf: medals, a braid, a fiddle, a small jar of somebody's voice."),
    },
    Beast {
        words: &["burrows", "under the ice", "knocks"],
        den: "Tunnels come in from every side, all of the same width, and the middle of the floor has been polished by something long.",
        larder: "Turnips, seals or sheep, whatever the country has, packed in clay and still fresh.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "Knocking", "It comes through the rock: two, then three. If it is answered it stops, and starts again from nearer by."),
        danger: b(Danger, &["Fallen gallery", "Narrows", "Bone slope"], "The thin floor", "It is a hand's breadth of rock over a burrow, and whatever dug the burrow comes to see what has dropped in."),
        hoard: b(Treasure, &["Den", "Wet gallery"], "Spoil", "What it digs out it leaves in heaps, and there is raw silver in this one."),
    },
    Beast {
        words: &[],
        den: "The bear is here, and the spear is still in its shoulder, with a name on the shaft. It sleeps badly and wakes well.",
        larder: "Half a deer, some honeycomb and a fisherman's basket. The fisherman is accounted for.",
        signs: b(Secret, &["Cave mouth", "Outer cave"], "Claw marks", "They are higher up the rock than a man on another man's shoulders, and there is a fresh set over the old."),
        danger: b(Danger, &["Narrows", "Bone slope", "Wet gallery"], "The other way round", "A second passage comes in here from behind, trodden flat. It hears somebody in the narrows and goes to meet them from the back."),
        hoard: b(Treasure, &["Den", "Old camp"], "The spear", "The head of it is broken off in the bone. The shaft that is left is banded with gold, and somebody's family has been looking for it."),
    },
];

/// A tradesman and what he sells, for a shop whose name doesn't say.
const TRADES: [(&str, &str); 22] = [
    ("weaver", "blankets and plain cloth"),
    ("dyer", "dyed wool, in every color but blue"),
    ("potter", "pots, jugs and tiles"),
    ("cooper", "barrels, buckets and tubs"),
    ("tanner", "saddles and good leather"),
    ("smith", "knives, hinges and nails"),
    ("butcher", "sausages and smoked meat"),
    ("brewer", "ale, by the jug"),
    ("scribe", "ink, paper and letters written to order"),
    ("glazier", "window glass and beads"),
    ("mason", "carved stone, mostly saints"),
    ("rope", "rope, twine and nets"),
    ("apothecary", "dried roots and bottled things"),
    ("chandler", "candles and lamp oil"),
    ("cloth", "bolts of cloth"),
    ("lock", "locks, each with a clever key"),
    ("book", "books and blank paper"),
    ("glass", "glass, blue and green"),
    ("cobbler", "boots and slippers"),
    ("spice", "spices in small drawers"),
    ("instrument", "fiddles and flutes"),
    ("clock", "clocks, none of them agreeing"),
];

// ---- telling it ----

/// How things stand in the year a place is come into.
///
/// A phrase may open with when it holds, in brackets: years since it was built or left (`20+`, `-15`, `3-80`); whose realm it
/// was, which still stands (`alive`), has ended (`over`), had ended already when this happened (`before`) or went on for a time
/// after (`outlived`); and which floor it is on (`up`, `ground`, `under`).
#[derive(Clone, Copy, Debug, Default)]
struct When {
    age: u32,
    since: u32,
    /// Whether there was a realm.
    realm: bool,
    ended: Option<u32>,
    level: usize,
    ground: usize,
}

impl When {
    /// The phrase without its conditions, where they are met.
    fn holds<'p>(&self, phrase: &'p str) -> Option<&'p str> {
        let Some((all, rest)) = phrase.strip_prefix('[').and_then(|p| p.split_once("] ")) else { return Some(phrase) };
        all.split(' ').all(|c| self.is(c)).then_some(rest)
    }

    fn is(&self, condition: &str) -> bool {
        let before = self.ended.is_some_and(|e| e <= self.since + 1);
        match condition {
            "alive" => self.realm && self.ended.is_none(),
            "over" => self.ended.is_some(),
            "before" => before,
            "outlived" => self.realm && !before && self.ended.is_none_or(|e| e > self.since + 15),
            "up" => self.level < self.ground,
            "ground" => self.level == self.ground,
            "under" => self.level > self.ground,
            _ => {
                if let Some(least) = condition.strip_suffix('+') {
                    return least.parse().is_ok_and(|n: u32| self.age >= n);
                }
                let Some((least, most)) = condition.split_once('-') else { return false };
                let least = if least.is_empty() { Ok(0) } else { least.parse() };
                matches!((least, most.parse()), (Ok(a), Ok(b)) if (a..=b).contains(&self.age))
            }
        }
    }
}

/// What a phrase's {words} stand for here. One that stands for nothing keeps its phrase from being used.
struct Teller {
    slots: HashMap<&'static str, String>,
    /// What a phrase's own conditions are asked of.
    when: When,
    used: HashSet<&'static str>,
    dice: Dice,
}

impl Teller {
    fn tell(&self, phrase: &str, room: &str) -> Option<String> {
        let phrase = self.when.holds(phrase)?;
        let mut text = String::with_capacity(phrase.len() + 16);
        for piece in phrase.split('{') {
            match piece.split_once('}') {
                Some(("room", rest)) => text.extend([said(room).as_str(), rest]),
                Some((what, rest)) => {
                    let named = self.slots.get(what).filter(|n| !n.is_empty())?;
                    text.extend([named, rest]);
                }
                None => text.push_str(piece),
            }
        }
        let mut c = text.chars();
        c.next().map(|f| f.to_uppercase().chain(c).collect())
    }

    /// One of the phrases not told yet that can be told.
    fn pick(&mut self, phrases: &[&'static str], room: &str) -> Option<String> {
        if phrases.is_empty() {
            return None;
        }
        let from = self.dice.below(phrases.len());
        for i in 0..phrases.len() {
            let phrase = phrases[(from + i) % phrases.len()];
            if self.used.contains(phrase) {
                continue;
            }
            if let Some(text) = self.tell(phrase, room) {
                self.used.insert(phrase);
                return Some(text);
            }
        }
        None
    }
}

/// Whether a name stands in a sentence as a word of its own.
fn mentions(text: &str, name: &str) -> bool {
    !name.is_empty()
        && text.match_indices(name).any(|(i, _)| {
            let ends = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric());
            ends(text[..i].chars().next_back()) && ends(text[i + name.len()..].chars().next())
        })
}

/// Who a grave is of, from what it is called.
fn buried(name: &str) -> Option<String> {
    let name = match name.rsplit_once(", ") {
        Some((n, year)) if year.chars().all(|c| c.is_ascii_digit()) => n,
        _ => name,
    };
    let of = ["Tomb of ", "Mound of ", "Grave of ", "Barrow of "].iter().find_map(|p| name.strip_prefix(p));
    of.or_else(|| name.split_once("'s ").map(|n| n.0)).map(str::to_string).filter(|n| !n.is_empty())
}

/// What the history says of a site: the realms and town it is about, and the years behind it.
struct Past {
    us: String,
    them: String,
    town: String,
    /// The year `us` ended, where it has.
    ended: Option<u32>,
    /// A realm that stands in the year it is come into, not `us`.
    crown: String,
    /// When what fell to ruin was first built.
    built: Option<u32>,
}

fn past(above: &World, h: &History, site: &Site) -> Past {
    // On a town's own map the realms are its districts.
    let realms: &[Realm] = if above.town.is_empty() { &h.realms } else { &[] };
    let said = |name: &str| mentions(&site.text, name) || mentions(&site.name, name);
    let mut us = site.realm.trim().to_string();
    if us.is_empty() {
        us = realms.iter().find(|r| said(&r.name)).map_or(String::new(), |r| r.name.clone());
    }
    let named = realms.iter().find(|r| r.name != us && r.founded <= site.since && said(&r.name));
    let stood = |r: &&Realm| r.name != us && r.founded <= site.since && r.fallen.is_none_or(|f| f >= site.since);
    let now = site.now.min(h.years);
    let after = |r: &&Realm| r.name != us && r.founded <= now && r.fallen.is_none_or(|f| f > site.since);
    let them = named.or_else(|| realms.iter().rfind(stood)).or_else(|| realms.iter().find(after));
    // Whoever ended on a battlefield is the other side of it.
    let ended = |name: &str| realms.iter().any(|r| r.name == name && r.fallen == Some(site.since));
    let mut them = them.map_or(String::new(), |r| r.name.clone());
    if kind_of(&site.kind) == "Battlefield" && !them.is_empty() && ended(&us) && !ended(&them) {
        std::mem::swap(&mut us, &mut them);
    }
    let there =
        h.settlements.iter().filter(|s| said(&s.name)).max_by_key(|s| (s.abandoned == Some(site.since), s.name.len()));
    let near = || {
        let on = |s: &&Settlement| (s.tile as usize) < above.grid.len();
        let tile = (site.tile as usize).min(above.grid.len().saturating_sub(1));
        h.settlements.iter().filter(on).min_by_key(|s| above.grid.distance(s.tile as usize, tile))
    };
    let town = match above.town.as_str() {
        "" => there.or_else(near).map_or(String::new(), |s| s.name.clone()),
        town => town.to_string(),
    };
    let built = match kind_of(&site.kind) {
        "Old capital" => realms.iter().find(|r| r.name == us).map(|r| r.founded),
        _ => there.filter(|s| s.abandoned == Some(site.since)).map(|s| s.founded),
    };
    let ended =
        site.ended.or_else(|| realms.iter().find(|r| r.name == us).and_then(|r| r.fallen)).filter(|e| *e <= now);
    let stands = |r: &&Realm| r.name != us && r.founded <= now && r.fallen.is_none_or(|f| f > now);
    let crown = realms.iter().filter(stands).max_by_key(|r| (r.name == them, r.founded));
    let crown = crown.map_or(String::new(), |r| r.name.clone());
    Past { ended, crown, us, them, town, built: built.filter(|b| *b < site.since) }
}

/// "Thornstan II of Troneheim, the Peaceful" as those who wrote on walls had room for.
fn plainly(ruler: &str) -> String {
    let short = super::rulers::short(ruler.trim());
    short.split_once(" the ").map_or(short.clone(), |n| n.0.to_string())
}

fn teller(d: &mut Draft, above: &World, past: &Past, now: u32) -> Teller {
    let people = if above.grid.is_empty() { 0 } else { people_at(above, d.site.tile as usize % above.grid.len()) };
    let mut namer = Namer::new(d.seed, "household");
    let mut met: HashSet<String> = HashSet::new();
    let mut someone = || {
        for _ in 0..40 {
            let name = namer.person(people);
            // Two people whose names begin alike are hard to keep apart at a table.
            if met.iter().all(|m| m.chars().take(3).ne(name.chars().take(3))) {
                met.insert(name.clone());
                return name;
            }
        }
        namer.person(people)
    };
    let mut slots: HashMap<&'static str, String> = HashMap::new();
    let site = d.site;
    let ruler = plainly(&site.ruler);
    let theirs = site.name.split_once("'s ").map(|n| n.0.to_string()).filter(|n| !n.starts_with("The "));
    let over = past.ended.is_some();
    let court = matches!(d.kind, "Castle" | "Palace") && !ruler.is_empty() && !over;
    slots.insert("owner", if court { ruler.clone() } else { theirs.unwrap_or_else(&mut someone) });
    for who in ["kin", "steward", "cook", "hand", "guest", "elder", "rival", "robber", "second", "digger"] {
        slots.insert(who, someone());
    }
    let dead =
        buried(&site.name).filter(|_| d.kind == "Tomb").or_else(|| Some(ruler.clone()).filter(|r| !r.is_empty()));
    slots.insert("dead", dead.map_or_else(&mut someone, |n| plainly(&n)));
    slots.insert(
        "ruler",
        if (over || ruler.is_empty()) && matches!(d.kind, "Castle" | "Palace" | "Manor") {
            slots["owner"].clone()
        } else {
            ruler
        },
    );
    slots.insert("realm", if over { String::new() } else { past.us.clone() });
    slots.insert("crown", past.crown.clone());
    slots.insert("us", past.us.clone());
    slots.insert("them", past.them.clone());
    slots.insert("town", past.town.clone());
    let year = |y: u32| if y > 0 { y.to_string() } else { String::new() };
    slots.insert("since", year(d.since));
    slots.insert("year", year(d.since));
    slots.insert("fall", d.fell.map_or(String::new(), year));
    let late = d.later();
    slots.insert(
        "later",
        if late > d.fell.unwrap_or(d.since) + 1 && late <= now { late.to_string() } else { String::new() },
    );
    let what = match site.name.split_once(" of ").map_or("", |n| n.0).to_lowercase().as_str() {
        "" => "treasure".to_string(),
        "treasury" => "strongbox".to_string(),
        "laws" => "book of laws".to_string(),
        what => what.to_string(),
    };
    slots.insert("what", what);
    let sells = TRADES.iter().find(|t| site.name.to_lowercase().contains(t.0));
    let picked = d.dice.below(TRADES.len());
    slots.insert("goods", sells.unwrap_or(&TRADES[picked]).1.to_string());
    let from = d.fell.unwrap_or(d.since);
    let realm = !past.us.is_empty();
    let when = When { age: d.age(), since: from, realm, ended: past.ended, level: d.ground, ground: d.ground };
    Teller { slots, when, used: HashSet::new(), dice: Dice::of(d.seed, "told") }
}

/// A find before it is known which others are on its floor.
struct Told {
    level: usize,
    find: Find,
    /// The one it leads to, by its place among them all.
    next: Option<usize>,
}

impl Draft<'_> {
    /// A tile of a room for something to lie on, as far as may be from what lies there already.
    fn nook(&self, id: u16, taken: &HashSet<(usize, usize)>) -> Option<usize> {
        let level = self.of(id).level;
        let l = &self.levels[level];
        let free = |t: &usize| {
            l.room[*t] == id && walkable(l.ground[*t]) && l.ground[*t] != STAIRS && !taken.contains(&(level, *t))
        };
        let mine: Vec<usize> = (0..self.g.len()).filter(|t| l.room[*t] == id).collect();
        let n = mine.len().max(1) as f64;
        let (x, y) = mine.iter().map(|t| self.g.center(*t)).fold((0.0, 0.0), |a, b| (a.0 + b.0 / n, a.1 + b.1 / n));
        let here: Vec<usize> = mine.iter().copied().filter(|t| taken.contains(&(level, *t))).collect();
        mine.into_iter().filter(free).min_by_key(|t| {
            let (cx, cy) = self.g.center(*t);
            let off = (cx - x) * (cx - x) + (cy - y) * (cy - y);
            let near = here.iter().map(|o| self.g.distance(*o, *t)).min().unwrap_or(0);
            (Reverse(near.min(4)), (off * 100.0) as u64, *t)
        })
    }

    fn tell(&mut self, told: &mut Teller, now: u32) -> Vec<Told> {
        let mut out: Vec<Told> = Vec::new();
        let mut taken: HashSet<(usize, usize)> = HashSet::new();
        let standing: Vec<u16> = (1..=self.rooms.len() as u16).filter(|i| self.of(*i).deep != u32::MAX).collect();
        let ruined = self.fell.is_some() && self.kind != "Ruin";
        let beast = BEASTS.iter().find(|b| {
            b.words.is_empty() || b.words.iter().any(|w| self.site.text.contains(w) || self.site.name.contains(w))
        });
        let generic: &[&'static str] = RUINED[0].1;
        let late = told.slots["later"].parse().unwrap_or(self.fell.unwrap_or(self.since));
        for id in &standing {
            let (sort, name, level, built) = {
                let r = self.of(*id);
                (r.sort, r.name.clone(), r.level, r.built)
            };
            let Some(tile) = self.nook(*id, &taken) else { continue };
            told.when.level = level;
            let own = RUINED.iter().find(|r| r.0 == sort.key).map_or(generic, |r| r.1);
            let text = match (self.kind, sort.key) {
                ("Lair", "Den") => beast.and_then(|b| told.tell(b.den, &name)),
                ("Lair", "Larder") => beast.and_then(|b| told.tell(b.larder, &name)),
                _ if ruined => told.pick(own, &name).or_else(|| told.pick(generic, &name)),
                _ => told.pick(sort.says, &name),
            };
            let text = text.unwrap_or_else(|| {
                let lived_in = self.fell.is_none() && PLOTS.iter().any(|p| p.0.contains(&self.kind));
                plain(&name, self.levels[level].ground[tile], lived_in, told)
            });
            taken.insert((level, tile));
            let since = self.fell.map_or(built, |f| f.max(built));
            // A room that tells of whoever came later does so from then on.
            let later = &told.slots["later"];
            let since = if !later.is_empty() && text.contains(later.as_str()) { late.max(since) } else { since };
            out.push(Told {
                level,
                find: Find { kind: Trace::Room, name, tile: tile as u32, since, text, leads: 0 },
                next: None,
            });
        }
        let mut ways: Vec<usize> = (0..LOCKS.len()).filter(|i| LOCKS[*i].0.contains(&self.kind)).collect();
        for lock in &self.locks {
            if ways.is_empty() {
                break;
            }
            let holds =
                |i: &usize| [LOCKS[*i].2, LOCKS[*i].3, LOCKS[*i].4].iter().all(|p| told.when.holds(p).is_some());
            let can: Vec<usize> = (0..ways.len()).filter(|i| holds(&ways[*i])).collect();
            if can.is_empty() {
                break;
            }
            let (_, name, door, behind, key) = LOCKS[ways.swap_remove(can[told.dice.below(can.len())])];
            let at = |id: u16| standing.iter().position(|s| *s == id);
            let (Some(b), Some(k)) = (at(lock.behind), at(lock.key)) else { continue };
            for (phrase, from) in [(door, None), (behind, Some(b)), (key, Some(k))] {
                let seen_from = from.map_or(lock.level, |i| out[i].level);
                told.slots.insert("behind", self.whereabouts(lock.behind, seen_from));
                told.slots.insert("where", self.whereabouts(lock.key, seen_from));
                let Some(text) = told.tell(phrase, "") else { continue };
                if let Some(i) = from {
                    out[i].find.text = format!("{} {text}", out[i].find.text);
                } else {
                    let since = out[b].find.since.max(out[k].find.since);
                    let find = Find { kind: Secret, name: name.into(), tile: lock.door as u32, since, text, leads: 0 };
                    taken.insert((lock.level, lock.door));
                    out.push(Told { level: lock.level, find, next: Some(k) });
                }
            }
        }
        for level in 0..self.levels.len() {
            for t in 0..self.g.len() {
                let ground = self.levels[level].ground[t];
                let lone = ground == PIT && self.levels[level].room[t] == PATH;
                if ground != SECRET && !lone {
                    continue;
                }
                let (kind, name, phrases): (Trace, &str, &[&'static str]) = match () {
                    _ if lone => (Danger, "Pit", &PITS),
                    _ if self.kind == "Lair" => (Secret, "Hidden way", &HIDDEN_WILD),
                    _ => (Secret, "Hidden door", &HIDDEN),
                };
                let text = told.pick(phrases, name).unwrap_or_else(|| phrases[0].to_string());
                let hidden = self.g.around(t).map(|n| self.levels[level].room[n]).filter(|r| *r != 0 && *r != PATH);
                let since = hidden.map(|r| self.of(r).built).max().unwrap_or(self.since);
                taken.insert((level, t));
                out.push(Told {
                    level,
                    find: Find { kind, name: name.into(), tile: t as u32, since, text, leads: 0 },
                    next: None,
                });
            }
        }
        let lately = now.saturating_sub(3).max(self.fell.unwrap_or(self.since)).min(now);
        match (self.kind, self.fell) {
            ("Lair", _) => {
                if let Some(b) = beast {
                    self.happen(&[&b.signs, &b.danger, &b.hoard], self.since, told, &mut taken, &mut out);
                }
            }
            (kind, None) if PLOTS.iter().any(|p| p.0.contains(&kind)) => {
                let many =
                    if self.grand > 0.5 && matches!(kind, "Castle" | "Palace" | "Temple" | "Inn") { 2 } else { 1 };
                self.plots(PLOTS, many, lately, told, &mut taken, &mut out);
            }
            _ => {
                let first = self.fell.unwrap_or(self.since);
                self.plots(FRESH, 1, first.max(lately), told, &mut taken, &mut out);
                if self.age() > 20 {
                    if self.later() <= now {
                        self.plots(RAIDS, 1, late, told, &mut taken, &mut out);
                    }
                    self.plots(DWELLERS, 1, lately, told, &mut taken, &mut out);
                }
            }
        }
        out
    }

    /// The stories that this place has the rooms for, drawn from those written for its kind.
    fn plots(
        &self,
        from: &'static [Plot],
        many: usize,
        since: u32,
        told: &mut Teller,
        taken: &mut HashSet<(usize, usize)>,
        out: &mut Vec<Told>,
    ) {
        let has = |b: &&Beat| b.rooms.is_empty() || b.rooms.iter().any(|k| self.where_is(k).is_some());
        let fits = |b: &&Beat| has(b) && told.tell(b.says, "").is_some() && told.tell(b.name, "").is_some();
        let kind = if self.fell.is_some() && self.kind != "Old capital" { "Ruin" } else { self.kind };
        let mut can: Vec<(usize, &'static Plot)> = from
            .iter()
            .filter(|p| p.0.contains(&kind))
            .map(|p| (p.1.len() - p.1.iter().filter(fits).count(), p))
            .filter(|p| p.0 + 2 <= p.1 .1.len())
            .collect();
        for _ in 0..many {
            let Some(least) = can.iter().map(|c| c.0).min() else { return };
            let best: Vec<usize> = (0..can.len()).filter(|i| can[*i].0 == least).collect();
            let (_, plot) = can.remove(best[told.dice.below(best.len())]);
            let beats: Vec<&Beat> = plot.1.iter().collect();
            self.happen(&beats, since, told, taken, out);
        }
    }

    fn where_is(&self, key: &str) -> Option<u16> {
        let at = self.rooms.iter().position(|r| r.sort.key == key && r.deep != u32::MAX && r.fallen.is_none());
        at.map(|i| i as u16 + 1)
    }

    fn happen(
        &self,
        beats: &[&Beat],
        since: u32,
        told: &mut Teller,
        taken: &mut HashSet<(usize, usize)>,
        out: &mut Vec<Told>,
    ) {
        let mut open: Vec<u16> = (1..=self.rooms.len() as u16)
            .filter(|i| self.of(*i).deep != u32::MAX && !self.of(*i).sort.is(H) && !self.of(*i).sort.is(SKY))
            .collect();
        open.sort_by_key(|i| (self.of(*i).deep, *i));
        let mut last: Option<usize> = None;
        for beat in beats {
            let room = match beat.rooms {
                [] => open.get(((open.len().max(1) - 1) as f64 * beat.deep).round() as usize).copied(),
                some => some.iter().find_map(|k| self.where_is(k)),
            };
            let Some(room) = room else { continue };
            let (Some(text), Some(name)) = (told.tell(beat.says, ""), told.tell(beat.name, "")) else { continue };
            let Some(tile) = self.nook(room, taken) else { continue };
            let r = self.of(room);
            taken.insert((r.level, tile));
            let since = since.max(r.built);
            if let Some(last) = last.filter(|l| out[*l].level == r.level) {
                out[last].next = Some(out.len());
            }
            last = Some(out.len());
            let find = Find { kind: beat.kind, name, tile: tile as u32, since, text, leads: 0 };
            out.push(Told { level: r.level, find, next: None });
        }
    }

    /// What changed on a floor and when, by the years its rooms were built and lost.
    fn chronicle(&self, level: usize, number: &HashMap<u16, u32>, told: &Teller, now: u32) -> Vec<Event> {
        let mut years: BTreeMap<u32, Vec<u16>> = BTreeMap::new();
        for (i, r) in
            self.rooms.iter().enumerate().filter(|(i, r)| number.contains_key(&(*i as u16 + 1)) && !r.sort.is(H))
        {
            if r.built <= now && self.kind != "Lair" && r.sort.key != "Robbers' tunnel" {
                years.entry(r.built).or_default().push(i as u16 + 1);
            }
        }
        let first = |id: u16| self.levels[level].room.iter().position(|r| *r == id).unwrap_or(0) as u32;
        let event = |year: u32, id: u16, text: String| Event {
            year,
            kind: Happening::Note,
            realm: number.get(&id).copied().unwrap_or(0),
            other: 0,
            tile: first(id),
            text,
            own: false,
        };
        let mut out = Vec::new();
        let size = |id: &u16| Reverse(self.levels[level].room.iter().filter(|r| *r == id).count());
        for (year, mut ids) in years {
            ids.sort_by_cached_key(|id| (size(id), *id));
            let named: Vec<String> = ids.iter().map(|i| self.of(*i)).map(|r| said(&r.name)).collect();
            let text = match named.as_slice() {
                _ if year <= self.since => match self.kind {
                    "Tomb" => "The door was shut on the dead and what they were given.".into(),
                    "Relic" => "The vault was cut, and the way in was hidden.".into(),
                    "Plague grave" => "The first carts came in with the dead.".into(),
                    "Battlefield" => "The battle was fought here, and the dead were carried to the barrow.".into(),
                    "Ruin" => told
                        .tell("The first houses of {town} went up.", "")
                        .unwrap_or("The first houses went up.".into()),
                    "Old capital" => "The palace was built.".into(),
                    kind => format!("The {} was built.", lower(kind)),
                },
                [] => continue,
                [one] => format!("The {one} was added."),
                many if many.len() < 5 => format!("The {} were added.", super::chronicle::listed(many)),
                many => format!("The {} were added, with the rooms around them.", super::chronicle::listed(&many[..2])),
            };
            out.push(event(year, ids[0], text));
        }
        for (year, id, text) in &self.log {
            if number.contains_key(id) && *year <= now {
                out.push(event(*year, *id, text.clone()));
            }
        }
        if let Some(fell) = self.fell {
            let lost = self.rooms.iter().position(|r| r.level == level && r.fallen.is_some() && r.deep != u32::MAX);
            let id = lost.map_or(1, |i| i as u16 + 1);
            out.push(event(fell, id, "The last people left, and the roofs began to go.".into()));
        }
        if let (true, Some(text)) = (
            self.rooms.iter().any(|r| r.sort.key == "Robbers' tunnel" && r.level == level && r.deep != u32::MAX),
            told.tell("{robber} and {second} dug their way in.", ""),
        ) {
            let id = self.find(level, "Robbers' tunnel").unwrap_or(1);
            out.push(event(self.of(id).built, id, text));
        }
        out.retain(|e| e.year <= now);
        out.sort_by_key(|e| e.year);
        out
    }

    fn plan(&mut self, above: &World, past: &Past, h: &History, floor: usize) -> (World, History) {
        let now = self.now;
        let mut told = teller(self, above, past, now);
        let all = self.tell(&mut told, now);
        let floor = floor.min(self.levels.len() - 1);
        let mut number: HashMap<u16, u32> = HashMap::new();
        for (i, r) in self.rooms.iter().enumerate() {
            if r.level == floor && r.deep != u32::MAX {
                let n = number.len() as u32 + 1;
                number.insert(i as u16 + 1, n);
            }
        }
        let mut out = History { years: h.years, census_every: h.census_every, ..History::default() };
        out.realms = self.realms(floor, &number);
        for (t, id) in self.levels[floor].room.iter().enumerate() {
            let (Some(n), true) = (number.get(id), walkable(self.levels[floor].ground[t])) else { continue };
            let r = self.of(*id);
            out.territory.push(Change { year: r.built.min(now), tile: t as u32, realm: *n });
            if let Some(year) = r.fallen.filter(|y| *y > r.built && *y <= now) {
                out.territory.push(Change { year, tile: t as u32, realm: 0 });
            }
        }
        out.territory.sort_by_key(|c| (c.year, c.tile));
        let mut place: HashMap<usize, u32> = HashMap::new();
        for (i, t) in all.iter().enumerate().filter(|(_, t)| t.level == floor && t.find.since <= now) {
            place.insert(i, place.len() as u32 + 1);
            out.finds.push(t.find.clone());
        }
        for (i, at) in &place {
            let leads = all[*i].next.and_then(|n| place.get(&n)).copied().unwrap_or(0);
            out.finds[*at as usize - 1].leads = leads;
        }
        out.events = self.chronicle(floor, &number, &told, now);
        let mut mark = |name: &str, tile: usize| {
            out.places.push(Place { name: name.into(), tile: tile as u32, from: None, to: None, kind: String::new() });
        };
        if floor == self.ground {
            mark("Way in", self.way_in);
        }
        for (u, t) in &self.stairs {
            if *u == floor {
                mark("Stairs down", *t);
            } else if u + 1 == floor {
                mark("Stairs up", *t);
            }
        }
        (self.world(above, floor), out)
    }

    /// The rooms of a floor, each in a color none of its neighbors has.
    fn realms(&self, floor: usize, number: &HashMap<u16, u32>) -> Vec<Realm> {
        let mut beside: Vec<HashSet<u32>> = vec![HashSet::new(); number.len() + 1];
        let of = |t: usize| number.get(&self.levels[floor].room[t]).copied().unwrap_or(0);
        for t in 0..self.g.len() {
            // Two rooms with one wall between them both touch some tile of it.
            let near: Vec<u32> = self.g.around(t).map(of).chain([of(t)]).filter(|r| *r != 0).collect();
            for a in &near {
                beside[*a as usize].extend(near.iter().filter(|b| *b != a));
            }
        }
        let mut ids: Vec<(u32, u16)> = number.iter().map(|(id, n)| (*n, *id)).collect();
        ids.sort_unstable();
        let mut colors = vec![u8::MAX; ids.len() + 1];
        let mut out = Vec::with_capacity(ids.len());
        for (n, id) in ids {
            let r = self.of(id);
            let used: HashSet<u8> = beside[n as usize].iter().map(|b| colors[*b as usize]).collect();
            let color = (0..24).map(|i| ((n * 7 + 3 + i * 5) % 24) as u8).find(|c| !used.contains(c)).unwrap_or(0);
            colors[n as usize] = color;
            out.push(Realm {
                name: r.name.clone(),
                founded: r.built,
                fallen: r.fallen,
                capital: usize::MAX,
                seats: Vec::new(),
                people: 0,
                parent: 0,
                rulers: Vec::new(),
                color,
            });
        }
        out
    }

    fn world(&self, above: &World, floor: usize) -> World {
        let n = self.g.len();
        let ground = &self.levels[floor].ground;
        let tile = if above.grid.is_empty() { 0 } else { self.site.tile as usize % above.grid.len() };
        let (x, y) = if above.grid.is_empty() { (0.0, 0.0) } else { above.grid.center(tile) };
        let half = (self.g.cols as f64 / 2.0 * self.tile_km, self.g.rows as f64 / 2.0 * ROW * self.tile_km);
        World {
            seed: above.seed,
            grid: self.g,
            at_km: (above.at_km.0 + x * above.tile_km - half.0, above.at_km.1 + y * above.tile_km - half.1),
            tile_km: self.tile_km,
            elevation: ground
                .iter()
                .map(|g| {
                    if walkable(*g) {
                        1.0
                    } else if *g == WATER {
                        -1.0
                    } else {
                        0.0
                    }
                })
                .collect(),
            temperature: vec![0.0; n],
            rainfall: vec![0.0; n],
            biome: ground.clone(),
            flow: vec![0.0; n],
            down: vec![NONE; n],
            river: vec![0; n],
            land: vec![0; n],
            feeds: vec![0.0; n],
            rivers: Vec::new(),
            lands: Vec::new(),
            known: Vec::new(),
            goods: vec![0; n],
            town: String::new(),
            part: true,
            walls: Vec::new(),
            plan: Some(Plan {
                kind: self.kind.into(),
                name: self.site.name.clone(),
                floor,
                floors: self.names.iter().map(|n| n.to_string()).collect(),
            }),
        }
    }
}

const PITS: [&str; 4] = [
    "The slabs here are laid on rotten planks over a drop of twice a man's height, and there are stakes at the bottom, or were.",
    "A pit as wide as the passage. The plank that used to cross it is on the far side.",
    "The floor stops. The masons left a gap on purpose, and painted the bottom of it to look like more floor.",
    "Someone has already fallen in, and helpfully left the lid open.",
];

/// What can be said of any room, in rock or earth and in a building.
const SPARE: [&[&str]; 2] = [
    &[
        "Low, dry and empty, with room for a dozen people to sit down.",
        "The walls sweat, and the footing is bad on the left.",
        "[20+] Nothing has been in here for a long while but the draft.",
        "A side chamber, with a heap of stones that somebody was going to do something with.",
        "The floor is higher here, and a voice carries oddly far.",
    ],
    &[
        "Swept, shut up and kept for when it is needed.",
        "Stacked with benches. Someone has cleared just enough floor to sit on.",
        "Bare but for a stool, a lamp and a nail with nothing on it.",
        "The plaster is new, and the smell of it is stronger than there is any need for.",
        "It is used for whatever has no other place, and today that is a goat.",
        "The shutters are closed, and a line of light comes in at the hinge.",
    ],
];

/// What can be said of a room when everything written for it has been said already, or isn't so yet.
fn plain(name: &str, ground: u8, lived_in: bool, told: &mut Teller) -> String {
    let spare = if lived_in && !matches!(ground, CAVE | EARTH) { SPARE[1] } else { SPARE[0] };
    told.pick(spare, name).unwrap_or_else(|| format!("The {} is much like the others, and quieter.", said(name)))
}

fn blank<'a>(site: &'a Site, kind: &'static str, seed: u32, since: u32, fell: Option<u32>, now: u32) -> Draft<'a> {
    Draft {
        site,
        kind,
        g: Grid { cols: 16, rows: 14 },
        names: Vec::new(),
        levels: Vec::new(),
        rooms: Vec::new(),
        stairs: Vec::new(),
        dice: Dice::of(seed, "plan"),
        seed,
        ground: ground_floor(kind),
        start: 0,
        way_in: 0,
        grand: 0.0,
        tile_km: 0.0015,
        since,
        end: fell.unwrap_or(now),
        fell,
        now,
        kept: HashSet::new(),
        log: Vec::new(),
        locks: Vec::new(),
    }
}

/// One floor of a site as a map, and its rooms, what is in them and the years they were built as its history. The same
/// site is always the same place. A floor past the last is the last.
pub fn property(above: &World, h: &History, site: &Site, floor: usize) -> (World, History) {
    let (mut d, past) = draft(above, h, site);
    d.plan(above, &past, h, floor)
}

fn draft<'a>(above: &World, h: &History, site: &'a Site) -> (Draft<'a>, Past) {
    let kind = kind_of(&site.kind);
    let past = past(above, h, site);
    let now = site.now.min(h.years);
    let (mut since, mut fell) = (site.since.min(now), site.until.filter(|y| *y <= now && *y > site.since));
    let left = matches!(kind, "Tomb" | "Lair" | "Relic" | "Plague grave" | "Battlefield");
    if left {
        fell = None;
    }
    if matches!(kind, "Ruin" | "Old capital") && fell.is_none() {
        fell = Some(since);
        since = past.built.unwrap_or(since.saturating_sub(160)).min(since);
    }
    let seed = above.seed ^ site.tile.wrapping_mul(0x9e37_79b1);
    let mut dice = Dice::of(seed, &format!("{kind} {}", site.name));
    let seed = seed ^ (dice.roll() * f64::from(u32::MAX)) as u32;
    // As large as its town, or in the wild as its realm was old.
    let town = (libm::log10(site.people.clamp(0.0, 1e6) + 10.0) - 2.2) / 2.5;
    let old = h
        .realms
        .iter()
        .find(|r| r.name == past.us)
        .map_or(0.0, |r| f64::from(site.since.saturating_sub(r.founded).min(500)) / 1000.0);
    let luck = dice.between(-0.08, 0.08);
    let grand = if site.people > 0.0 { town + luck } else { 0.25 + old + luck * 3.0 };
    let mut d = blank(site, kind, seed, since, fell, now);
    d.dice = dice;
    d.grand = if grand.is_finite() { grand.clamp(0.0, 1.0) } else { 0.0 };
    d.raise();
    if d.fell.is_some() && !matches!(kind, "Ruin" | "Old capital") {
        (0..d.levels.len()).for_each(|l| d.decay(l, 0.45, 2));
    }
    if left && kind != "Lair" {
        d.wear();
    }
    d.prune();
    d.number();
    d.lock_up();

    (d, past)
}

#[cfg(test)]
mod tests {
    use super::super::land::{make, Making, Shape};
    use super::*;

    fn lived_in(seed: u32) -> (World, History) {
        let grid = Grid { cols: 50, rows: 36 };
        let (land, north, south, warmth, wetness) = (0.4, 60.0, 10.0, 0.0, 1.0);
        let names = Default::default();
        let shape = Shape::Continents;
        let w = make(
            &Making { seed, grid, tile_km: 30.0, shape, land, north, south, warmth, wetness, names, relief: None },
            &[],
        );
        let settings = Settings { seed, years: 500, realms: 8, conflict: 0.6 };
        let mut h = history::simulate(&w, &settings, &[], &Author::default());
        h.finds = finds::finds(&w, &h);
        (w, h)
    }

    /// Each kind as its card would ask for it: a building in a town of each size, and each find there is a kind for.
    fn sites(h: &History, seed: u32) -> Vec<Site> {
        let mut out = Vec::new();
        let realm = &h.realms[seed as usize % h.realms.len()];
        for (i, kind) in
            KINDS.iter().enumerate().filter(|(_, k)| ground_floor(k) == 1 || matches!(**k, "Temple" | "Farm"))
        {
            for (j, people) in [0.0, 60.0, 90_000.0].into_iter().enumerate() {
                out.push(Site {
                    kind: kind.to_string(),
                    name: format!("{kind} {j}"),
                    tile: (i * 31 + j) as u32,
                    since: 40 * j as u32,
                    until: (j == 1).then_some(300),
                    now: h.years,
                    ended: None,
                    people,
                    harbor: j % 2 == 0,
                    realm: if j == 2 { String::new() } else { realm.name.clone() },
                    ruler: if j == 0 {
                        String::new()
                    } else {
                        realm.rulers.last().map_or(String::new(), |r| r.name.clone())
                    },
                    text: String::new(),
                });
            }
        }
        for f in &h.finds {
            let kind = match f.kind {
                Trace::Wonder => continue,
                Trace::Grave => "Plague grave".to_string(),
                Trace::Capital => "Old capital".to_string(),
                kind => format!("{kind:?}"),
            };
            if out.iter().filter(|s| s.kind == kind).count() < 3 {
                let (name, text) = (f.name.clone(), f.text.clone());
                out.push(Site { kind, name, tile: f.tile, since: f.since, text, now: h.years, ..Site::default() });
            }
        }
        out
    }

    fn reach(floors: &[(World, History)], ground: usize, secret: bool) -> Vec<Vec<bool>> {
        let mark = |f: &History, name: &str| -> HashSet<usize> {
            f.places.iter().filter(|p| p.name == name).map(|p| p.tile as usize).collect()
        };
        let down: Vec<HashSet<usize>> = floors.iter().map(|f| mark(&f.1, "Stairs down")).collect();
        let mut seen: Vec<Vec<bool>> = floors.iter().map(|f| vec![false; f.0.grid.len()]).collect();
        let first = *mark(&floors[ground].1, "Way in").iter().next().expect("a way in");
        seen[ground][first] = true;
        let mut open = vec![(ground, first)];
        while let Some((l, t)) = open.pop() {
            let mut next: Vec<(usize, usize)> = floors[l].0.grid.around(t).map(|n| (l, n)).collect();
            if down[l].contains(&t) {
                next.push((l + 1, t));
            }
            if l > 0 && down[l - 1].contains(&t) {
                next.push((l - 1, t));
            }
            for (l, t) in next {
                let ground = floors[l].0.biome[t];
                if walkable(ground) && (secret || ground != SECRET) && !std::mem::replace(&mut seen[l][t], true) {
                    open.push((l, t));
                }
            }
        }
        seen
    }

    fn check(w: &World, h: &History, site: &Site) {
        let ground = ground_floor(&site.kind);
        let (first, _) = property(w, h, site, 0);
        let plan = first.plan.expect("a plan");
        let floors: Vec<(World, History)> = (0..plan.floors.len()).map(|f| property(w, h, site, f)).collect();
        assert_eq!(floors[ground], property(w, h, site, ground), "{}", site.name);
        assert_eq!(property(w, h, site, 99), floors[floors.len() - 1]);
        let (plain, all) = (reach(&floors, ground, false), reach(&floors, ground, true));
        let hidden = |name: &str| {
            SORTS
                .iter()
                .any(|s| s.is(H) && (name == s.key || NTH.iter().any(|n| *name == format!("{n} {}", lower(s.key)))))
        };
        for (l, (p, lived)) in floors.iter().enumerate() {
            let at = format!("{} ({}), {}", site.kind, site.name, plan.floors[l]);
            let n = p.grid.len();
            assert!(p.grid.cols <= 96 && p.grid.rows <= 72 && (0.0015..=0.002).contains(&p.tile_km), "{at}");
            for len in
                [p.elevation.len(), p.temperature.len(), p.biome.len(), p.down.len(), p.land.len(), p.goods.len()]
            {
                assert_eq!(len, n);
            }
            assert!(!lived.realms.is_empty(), "{at} has no rooms");
            let stairs = |w: &World| (0..n).filter(|t| w.biome[*t] == STAIRS).collect::<HashSet<_>>();
            let marks = |name: &str| {
                lived.places.iter().filter(|p| p.name == name).map(|p| p.tile as usize).collect::<HashSet<_>>()
            };
            assert_eq!(stairs(p), &marks("Stairs down") | &marks("Stairs up"), "{at}");
            if l > 0 {
                let above = floors[l - 1].1.places.iter().filter(|p| p.name == "Stairs down");
                assert_eq!(above.map(|p| p.tile as usize).collect::<HashSet<_>>(), marks("Stairs up"), "{at}");
                assert!(!marks("Stairs up").is_empty(), "{at} can't be got to");
            }
            let mut room = vec![0u32; n];
            for c in &lived.territory {
                let t = c.tile as usize;
                assert!(walkable(p.biome[t]) && c.year <= lived.years, "{at}");
                // A tile is taken once, and given up at most once after.
                assert_eq!(room[t] == 0, c.realm != 0, "{at}: two rooms on a tile");
                room[t] = if c.realm != 0 { c.realm } else { u32::MAX };
                if c.realm != 0 {
                    let name = &lived.realms[c.realm as usize - 1].name;
                    assert!(all[l][t], "{at}: {name} is walled up");
                    assert!(plain[l][t] || hidden(name), "{at}: {name} needs a secret door");
                    assert!(!plain[l][t] || !hidden(name), "{at}: {name} lies open");
                }
            }
            assert!(lived.territory.windows(2).all(|c| c[0].year <= c[1].year));
            for t in (0..n).filter(|t| matches!(p.biome[*t], DOOR | SECRET)) {
                let near: Vec<bool> = p.grid.around(t).map(|n| walkable(p.biome[n])).collect();
                let sides = (0..near.len()).filter(|i| near[*i] && !near[(i + 1) % near.len()]).count();
                assert!(sides >= 2, "{at}: a door at {:?} onto nothing", p.grid.at(t));
            }
            let names: HashSet<&String> = lived.realms.iter().map(|r| &r.name).collect();
            assert_eq!(names.len(), lived.realms.len(), "{at}");
            assert!(!names.contains(&"Room".to_string()), "{at}: a room of no known kind");
            let tiles: HashSet<u32> = lived.finds.iter().map(|f| f.tile).collect();
            assert_eq!(tiles.len(), lived.finds.len(), "{at}: two finds on a tile");
            let told: HashSet<&String> = lived.finds.iter().map(|f| &f.text).collect();
            assert_eq!(told.len(), lived.finds.len(), "{at}: a sentence twice");
            for f in &lived.finds {
                assert!(
                    walkable(p.biome[f.tile as usize])
                        && f.since <= lived.years
                        && f.leads as usize <= lived.finds.len()
                );
                assert!(
                    f.text.ends_with('.') && !f.text.contains(['{', '}', '!', '\u{2014}']) && !f.text.contains("  "),
                    "{}",
                    f.text
                );
            }
            let rooms = lived.finds.iter().filter(|f| f.kind == Trace::Room).count();
            assert_eq!(rooms, lived.realms.len(), "{at}: a room with nothing to say");
        }
    }

    #[test]
    fn every_kind_makes_a_place_that_can_be_walked_round() {
        for seed in 1..=2 {
            let (w, h) = lived_in(seed);
            for site in sites(&h, seed) {
                check(&w, &h, &site);
            }
        }
    }

    /// Closed bodies of rock with floor all round them, which are the ways there are to walk in a ring.
    fn rings(d: &Draft, level: usize) -> usize {
        let ground = &d.levels[level].ground;
        let mut seen: Vec<bool> = ground.iter().map(|g| walkable(*g)).collect();
        let mut out = 0;
        for t in 0..d.g.len() {
            if std::mem::replace(&mut seen[t], true) {
                continue;
            }
            let (mut body, mut i) = (vec![t], 0);
            while i < body.len() {
                for n in d.g.around(body[i]) {
                    if !std::mem::replace(&mut seen[n], true) {
                        body.push(n);
                    }
                }
                i += 1;
            }
            // A pillar or a pool is no way round.
            out += usize::from(body.len() > 7 && !body.iter().any(|t| d.g.on_edge(*t) || ground[*t] == WATER));
        }
        out
    }

    #[test]
    fn every_lock_can_be_opened_and_none_walked_round() {
        let mut shut: HashMap<String, (usize, usize)> = HashMap::new();
        for seed in 1..=3 {
            let (w, h) = lived_in(seed);
            for site in sites(&h, seed).iter().filter(|s| s.people != 60.0) {
                let (d, _) = draft(&w, &h, site);
                assert!(d.opens(&d.locks), "{}: a key behind its own door", site.name);
                let made = shut.entry(d.kind.to_string()).or_default();
                made.0 += 1;
                made.1 += d.locks.len().min(1);
                for lock in &d.locks {
                    assert_eq!(d.levels[lock.level].ground[lock.door], DOOR);
                    let past = d.reached(&d.walk(true, &[(lock.level, lock.door)]));
                    assert!(
                        !past[lock.behind as usize] && past[lock.key as usize],
                        "{}: a way round a lock",
                        site.name
                    );
                    let find = |id: u16| {
                        let r = d.of(id);
                        let (_, lived) = property(&w, &h, site, r.level);
                        let found = lived.finds.into_iter().find(|f| f.kind == Trace::Room && f.name == r.name);
                        found.map_or(String::new(), |f| f.text)
                    };
                    assert!(find(lock.behind).contains(&said(&d.of(lock.key).name)), "{}", find(lock.behind));
                    assert!(find(lock.key).contains(&said(&d.of(lock.behind).name)), "{}", find(lock.key));
                }
            }
        }
        for kind in ["Castle", "Tomb", "Relic", "Ruin", "Plague grave", "Battlefield", "Old capital"] {
            let (made, locked) = shut[kind];
            assert!(locked * 3 >= made * 2, "{kind}: {locked} of {made} have a lock");
        }
    }

    #[test]
    fn caves_and_cellars_have_ways_round() {
        for seed in 1..=3 {
            let (w, h) = lived_in(seed);
            for site in sites(&h, seed) {
                let (d, _) = draft(&w, &h, &site);
                let levels: &[usize] = match d.kind {
                    "Lair" => &[0, 1],
                    "Ruin" | "Plague grave" | "Tomb" => &[1],
                    "Relic" => &[0],
                    _ => continue,
                };
                assert!(levels.iter().map(|l| rings(&d, *l)).sum::<usize>() > 0, "{} has no way round", site.name);
            }
        }
    }

    #[test]
    fn all_that_is_told_is_true_in_the_year_it_is_entered() {
        const SINCE: u32 = 1000;
        const WORN: [&str; 12] = [
            "generation",
            "centur",
            "rotted",
            "gone to tar",
            " moss",
            "so long ago",
            "a long time",
            "Roots ",
            "rusted",
            "robbed",
            "knee high",
            "years after",
        ];
        const NEW: [&str; 9] = [
            "still soft",
            "have only begun",
            "still warm",
            "still smell",
            "carpet",
            "This week",
            "Crows",
            "new plaster",
            "week after everyone",
        ];
        let (w, lived) = lived_in(7);
        let realm =
            |name: &str, founded, fallen| Realm { name: name.into(), founded, fallen, ..lived.realms[0].clone() };
        for age in [0, 9, 60, 300, 900] {
            let now = SINCE + age;
            for fallen in [None, Some(SINCE - 1), Some(SINCE + 40)] {
                let realms = vec![
                    realm("Avenmoor", 700, fallen),
                    realm("Tronvold", 600, None),
                    realm("Later", SINCE + 500, None),
                ];
                let town = Settlement {
                    name: "Kesford".into(),
                    tile: 400,
                    founded: 800,
                    abandoned: Some(SINCE),
                    harbor: false,
                    people: Vec::new(),
                };
                // The history goes on for years that nobody who comes in now has seen.
                let h =
                    History { years: 2500, census_every: 10, realms, settlements: vec![town], ..History::default() };
                for (kind, name) in KINDS.iter().zip([
                    "Castle",
                    "Palace",
                    "Temple",
                    "Inn",
                    "Shop",
                    "House",
                    "Manor",
                    "Warehouse",
                    "Guildhall",
                    "Mill",
                    "Farm",
                    "Gatehouse",
                    "Academy",
                    "Tomb of Saldino",
                    "Ruins of Kesford",
                    "Lair",
                    "Crown of Avenmoor",
                    "Kesford Plague Pits",
                    "Kesford Palace",
                    "Kesford Field",
                ]) {
                    let left =
                        matches!(*kind, "Tomb" | "Ruin" | "Relic" | "Plague grave" | "Old capital" | "Battlefield");
                    let site = Site {
                        kind: kind.to_string(),
                        name: name.into(),
                        tile: 400,
                        since: if *kind == "Lair" { 0 } else { SINCE },
                        until: None,
                        people: if left { 0.0 } else { 20_000.0 },
                        harbor: false,
                        realm: "Avenmoor".into(),
                        ruler: "Saldino of Kesford, the Mourner".into(),
                        text: String::new(),
                        now,
                        ended: fallen.filter(|f| *f <= now),
                    };
                    if fallen.is_none() && (age == 0 || age == 900) {
                        check(&w, &h, &site);
                    }
                    let over = site.ended.is_some();
                    let (mut rooms, mut dull) = (0, 0);
                    for floor in 0..property(&w, &h, &site, 0).0.plan.map_or(0, |p| p.floors.len()) {
                        let (_, told) = property(&w, &h, &site, floor);
                        let events = told.events.iter().map(|e| (e.year, &e.text));
                        for (year, text) in told.finds.iter().map(|f| (f.since, &f.text)).chain(events) {
                            let at = format!("{kind} after {age}, realm ended {fallen:?}: {text}");
                            assert!(year <= now, "{at}");
                            for n in text.split(|c: char| !c.is_ascii_digit()).filter(|n| n.len() == 4) {
                                assert!(n.parse::<u32>().is_ok_and(|n| n <= now), "{at}");
                            }
                            assert!(!text.contains("Later"), "{at}");
                            assert!(!(age <= 9 && left && WORN.iter().any(|x| text.contains(x))), "{at}");
                            assert!(!(age >= 300 && left && NEW.iter().any(|x| text.contains(x))), "{at}");
                            assert!(!(over && !left && text.contains("Avenmoor")), "{at}");
                            assert!(!(fallen == Some(SINCE - 1) && text.contains("paid for it")), "{at}");
                        }
                        let room = told.finds.iter().filter(|f| f.kind == Trace::Room);
                        rooms += room.clone().count();
                        dull += room
                            .filter(|f| {
                                f.text.contains("much like the others")
                                    || SPARE.iter().any(|s| s.contains(&f.text.as_str()))
                            })
                            .count();
                    }
                    assert!(
                        dull * 6 <= rooms,
                        "{kind} after {age}: {dull} of {rooms} rooms have nothing of their own to say"
                    );
                }
            }
        }
    }

    #[test]
    fn a_larger_town_has_larger_places() {
        let (w, h) = lived_in(5);
        for kind in ["Castle", "Palace", "Temple", "Inn", "House", "Guildhall"] {
            let rooms = |people: f64| {
                let site =
                    Site { kind: kind.into(), name: kind.into(), tile: 9, people, now: h.years, ..Site::default() };
                let floors = property(&w, &h, &site, 0).0.plan.map_or(0, |p| p.floors.len());
                (0..floors).map(|f| property(&w, &h, &site, f).1.territory.len()).sum::<usize>()
            };
            assert!(rooms(80_000.0) * 10 > rooms(200.0) * 12, "{kind}");
        }
    }

    #[test]
    fn whatever_is_asked_for_is_answered() {
        let (w, h) = lived_in(6);
        let nowhere = World { grid: Grid { cols: 0, rows: 0 }, ..w.clone() };
        let nothing = History::default();
        for kind in KINDS.iter().copied().chain(["", "observatory", "TAVERN"]) {
            for (since, until, people) in
                [(0, Some(0), f64::NAN), (900, Some(20), f64::INFINITY), (u32::MAX, None, -5.0)]
            {
                let (kind, name) = (kind.to_string(), "Tomb of , \u{e9}'s of 12".to_string());
                let site = Site {
                    kind,
                    name,
                    tile: u32::MAX,
                    since,
                    until,
                    people,
                    text: "\u{e9} {who}".into(),
                    now: since / 2,
                    ..Site::default()
                };
                for (w, h) in [(&w, &h), (&nowhere, &nothing)] {
                    assert!(property(w, h, &site, 0).0.plan.is_some());
                }
            }
        }
    }

    #[test]
    fn every_room_and_word_a_phrase_uses_is_known() {
        let known: HashSet<&str> = SORTS.iter().map(|s| s.key).collect();
        assert_eq!(known.len(), SORTS.len());
        let plots = [PLOTS, FRESH, RAIDS, DWELLERS].into_iter().flatten();
        let beasts = BEASTS.iter().flat_map(|b| [&b.signs, &b.danger, &b.hoard]);
        let beats: Vec<&Beat> = plots.clone().flat_map(|p| p.1).chain(beasts).collect();
        let named = SORTS.iter().flat_map(|s| s.by).chain(beats.iter().flat_map(|b| b.rooms));
        for key in named.chain(LAIR_ABOVE.iter()).chain(LAIR_BELOW.iter()).chain(RUINED[1..].iter().map(|r| &r.0)) {
            assert!(known.contains(key), "no room is called {key}");
        }
        assert!(plots.flat_map(|p| p.0).all(|k| KINDS.contains(k)));
        let (w, h) = lived_in(1);
        let site = Site {
            kind: "Castle".into(),
            name: "Crown of Us".into(),
            since: 100,
            ruler: "Us".into(),
            ..Site::default()
        };
        let mut d = blank(&site, "Castle", 7, 100, Some(200), 500);
        let past = Past {
            us: "Us".into(),
            them: "Them".into(),
            town: "Town".into(),
            ended: None,
            crown: "Third".into(),
            built: None,
        };
        let told = teller(&mut d, &w, &past, h.years);
        let phrases = SORTS.iter().flat_map(|s| s.says).chain(RUINED.iter().flat_map(|r| r.1));
        for phrase in phrases.copied().chain(beats.iter().flat_map(|b| [b.says, b.name])) {
            let (when, words) = phrase.strip_prefix('[').and_then(|p| p.split_once("] ")).unwrap_or(("", phrase));
            assert!(told.tell(words, "Hall").is_some(), "a word nothing stands for: {phrase}");
            for c in when.split(' ').filter(|c| !c.is_empty()) {
                let years = c.strip_suffix('+').is_some_and(|n| n.parse::<u32>().is_ok())
                    || c.split_once('-')
                        .is_some_and(|(a, b)| (a.is_empty() || a.parse::<u32>().is_ok()) && b.parse::<u32>().is_ok());
                let known = ["alive", "over", "before", "outlived", "up", "ground", "under"];
                assert!(years || known.contains(&c), "{phrase}");
            }
            // Nobody works for a realm that may be gone.
            let theirs = ["{us}", "{them}", "{realm}"].iter().any(|r| words.contains(r));
            let working =
                [" pay ", "paid", "paying", "orders", "sworn", "take turns"].iter().any(|w| words.contains(w));
            assert!(!(theirs && working) || !when.is_empty() || words.contains("{realm}"), "{phrase}");
        }
        assert!(LOCKS.iter().flat_map(|l| l.0).all(|k| KINDS.contains(k)));
        assert_eq!(said("Apple Tower loft"), "Apple Tower loft");
        assert_eq!(said("Dyer's back room"), "dyer's back room");
    }

    #[test]
    #[ignore = "a timing, run by hand"]
    fn how_long_a_plan_takes() {
        let (w, h) = lived_in(2);
        for site in sites(&h, 2) {
            let t = std::time::Instant::now();
            (0..10).for_each(|_| drop(property(&w, &h, &site, 0)));
            println!("{} for {}: {:?}", site.kind, site.people, t.elapsed() / 10);
        }
    }
}
