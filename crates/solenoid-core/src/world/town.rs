//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The map of a town: the ground a country map shows round it, finer still, and the town on it street by street, growing and
//! shrinking with the people the history counted. Its districts are a history's realms, so all that shows and scrubs a world
//! shows and scrubs a town.

use super::chance::{noise, Dice};
use super::region::{region, Window};
use super::{Change, Count, Happening, History, Place, Realm, Settlement, Wall, World, NONE};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};

/// Kilometers across a tile of a town, and tiles across its map: wide enough for the most it ever was, by the sea.
const TILE_KM: f64 = 0.06;
const COLS: (usize, usize) = (72, 148);
/// The coarsest country a town is found on.
const COUNTRY_KM: f64 = 4.0;
/// People to a tile of houses.
const TO_A_TILE: f64 = 47.0;
/// Tiles of houses to a district.
const TO_A_DISTRICT: usize = 95;
const MOST_DISTRICTS: usize = 14;
/// A town this large walls itself in, and again when it has outgrown them.
const WALLED: f64 = 4000.0;

const TRADES: [&str; 14] = [
    "Weavers' Ward",
    "Smiths' Ward",
    "Tanners' Row",
    "Potters' Field",
    "Coopers' Ward",
    "Dyers' Bank",
    "Masons' Yard",
    "Butchers' Row",
    "Chandlers' Ward",
    "Carters' End",
    "Brewers' Ward",
    "Scribes' Ward",
    "Glaziers' Hill",
    "Ropewalk",
];

/// The map of a settlement and its own history; `None` where it isn't on the map.
pub fn town(of: &World, h: &History, settlement: usize) -> Option<(World, History)> {
    let s = &h.settlements[settlement];
    // Down to the country first, so the town stands where the country map puts it, on the same shore and river.
    if of.tile_km > COUNTRY_KM {
        let (w, lived) = region(of, Some(h), Window::country(s.tile as usize, 8.0, 72));
        let lived = lived?;
        let i = lived.settlements.iter().position(|x| x.name == s.name && x.founded == s.founded)?;
        return town(&w, &lived, i);
    }
    let peak = s.people.iter().copied().fold(0.0, f64::max);
    let cols = ((tiles_for(peak) as f64).sqrt() * 2.4) as usize;
    let cols = (cols / 4 * 4).clamp(COLS.0, COLS.1);
    let across = cols as f64 * TILE_KM / of.tile_km;
    let win =
        Window { tile: s.tile as usize, across, cols, rows: cols * 3 / 4, margin: 1.0, villages: false, on_town: true };
    let (mut w, lived) = region(of, Some(h), win);
    let lived = lived?;
    let middle = lived.settlements.iter().find(|x| x.name == s.name && x.founded == s.founded)?.tile;
    let plan = Plan::new(&w, &lived, s, middle);
    let mut out = plan.grow(&w, h, s);
    out.places = plan.landmarks(&w, h, s, &lived);
    w.walls = plan.walls(&w, s, h);
    out.places.extend(gates(&w, middle, &lived));
    out.places.extend(lived.places);
    out.finds = lived.finds;
    out.roads = lived.roads;
    out.events = lived.events;
    for e in &mut out.events {
        (e.realm, e.other) = (0, 0);
    }
    w.town = s.name.clone();
    w.known.clear();
    Some((w, out))
}

/// The order a town's ground is built on, best first, and which district each tile of it is in.
struct Plan {
    middle: u32,
    order: Vec<u32>,
    /// By place in `order`, as far as it was ever built.
    ward: Vec<usize>,
    names: Vec<String>,
}

fn tiles_for(people: f64) -> usize {
    if people > 0.0 {
        ((people / TO_A_TILE).round() as usize).max(1)
    } else {
        0
    }
}

impl Plan {
    fn new(w: &World, lived: &History, s: &Settlement, middle: u32) -> Plan {
        let g = w.grid;
        let mut road = vec![false; g.len()];
        lived.roads.iter().flat_map(|r| &r.path).for_each(|t| road[*t as usize] = true);
        let shore = |t: usize| g.around(t).any(|b| w.is_water(b) || w.river[b] > 0);
        // Out from the middle over the easiest ground: along the roads and the water, up a hill last, across a river by a
        // bridge.
        let mut spent = vec![f64::INFINITY; g.len()];
        let mut heap = BinaryHeap::from([Reverse((0u64, middle))]);
        spent[middle as usize] = 0.0;
        let mut order = Vec::new();
        let mut done = vec![false; g.len()];
        while let Some(Reverse((_, t))) = heap.pop() {
            let t = t as usize;
            if std::mem::replace(&mut done[t], true) {
                continue;
            }
            if w.river[t] == 0 || t == middle as usize {
                order.push(t as u32);
            }
            for b in g.around(t).filter(|b| !w.is_water(*b)) {
                let (x, y) = g.center(b);
                let rough = 0.8 * noise(w.seed ^ middle, x * 0.21, y * 0.21, 3);
                let climb = (w.elevation[b] - w.elevation[t]).abs() / 6.0;
                let ease = if road[b] { 0.45 } else { 0.0 } + if shore(b) { 0.2 } else { 0.0 };
                let step = (1.0 + rough + climb.min(3.0) - ease).max(0.2) + if w.river[b] > 0 { 2.5 } else { 0.0 };
                let c = spent[t] + step;
                if c < spent[b] - 1e-9 {
                    spent[b] = c;
                    heap.push(Reverse(((c * 1e6) as u64, b as u32)));
                }
            }
        }
        let peak = s.people.iter().copied().fold(0.0, f64::max);
        let built = tiles_for(peak).min(order.len());
        let (ward, seeds) = wards(w, &order[..built], s);
        let names = names(w, lived, s, &order[..built], &ward, seeds);
        Plan { middle, order, ward, names }
    }

    /// The years houses go up and come down, district by district.
    fn grow(&self, w: &World, h: &History, s: &Settlement) -> History {
        let every = h.census_every.max(1);
        let mut out = History { years: h.years, census_every: every, ..History::default() };
        let end = s.abandoned.unwrap_or(u32::MAX);
        let mut d = Dice::of(w.seed ^ self.middle, "houses");
        let mut founded = vec![u32::MAX; self.names.len()];
        for (i, ward) in self.ward.iter().enumerate() {
            let tile = self.order[i];
            let wait = d.below(every as usize) as u32;
            let (mut up, mut before) = (false, false);
            for (c, people) in s.people.iter().enumerate() {
                let stands = tiles_for(*people) > i;
                if stands == up {
                    continue;
                }
                up = stands;
                // Between one count and the next, but for the first houses and the last.
                let year = (c as u32 * every).saturating_sub(wait).max(s.founded).min(end).min(h.years);
                let first = up && !before && i < 6 && c as u32 * every < s.founded + 2 * every;
                before = true;
                let year = if first { s.founded } else { year };
                out.territory.push(Change { year, tile, realm: if up { *ward as u32 + 1 } else { 0 } });
                if up {
                    founded[*ward] = founded[*ward].min(year);
                }
            }
            if up && end <= h.years {
                out.territory.push(Change { year: end, tile, realm: 0 });
            }
        }
        // One tile's own changes stay in their order where two fall in a year.
        out.territory.sort_by_key(|c| c.year);
        for (i, name) in self.names.iter().enumerate() {
            out.realms.push(Realm {
                name: name.clone(),
                founded: founded[i].min(h.years),
                fallen: s.abandoned.filter(|y| *y <= h.years),
                capital: usize::MAX,
                seats: Vec::new(),
                people: 0,
                parent: 0,
                rulers: Vec::new(),
                color: ((i * 7 + 3) % 24) as u8,
            });
        }
        for (c, people) in s.people.iter().enumerate().filter(|(_, p)| **p > 0.0) {
            let all = tiles_for(*people).min(self.ward.len());
            let mut tiles = vec![0u32; self.names.len()];
            self.ward[..all].iter().for_each(|w| tiles[*w] += 1);
            for (i, n) in tiles.iter().enumerate().filter(|(_, n)| **n > 0) {
                let people = (people * f64::from(*n) / all.max(1) as f64).round();
                out.census.push(Count {
                    year: c as u32 * every,
                    realm: i as u32 + 1,
                    tiles: *n,
                    people,
                    settlements: 0,
                });
            }
        }
        out
    }

    fn walls(&self, w: &World, s: &Settlement, h: &History) -> Vec<Wall> {
        let mut out: Vec<Wall> = Vec::new();
        let mut next = WALLED;
        for (c, people) in s.people.iter().enumerate() {
            if *people < next || out.len() >= 3 {
                continue;
            }
            let round = (tiles_for(*people) * 23 / 20).min(self.order.len());
            let mut inside: HashSet<u32> = self.order[..round].iter().copied().collect();
            // The river inside is inside, and so is a gap with the town on most sides of it.
            for _ in 0..2 {
                let add: Vec<u32> = (0..w.grid.len())
                    .filter(|t| !w.is_water(*t) && !inside.contains(&(*t as u32)))
                    .filter(|t| w.grid.around(*t).filter(|b| inside.contains(&(*b as u32))).count() >= 4)
                    .map(|t| t as u32)
                    .collect();
                inside.extend(add);
            }
            let mut tiles: Vec<u32> = inside.into_iter().collect();
            tiles.sort_unstable();
            out.push(Wall { built: (c as u32 * h.census_every).max(s.founded), tiles });
            next = people * 2.8;
        }
        out
    }

    /// What everyone in it could point to, and the years it was there.
    fn landmarks(&self, w: &World, h: &History, s: &Settlement, lived: &History) -> Vec<Place> {
        let mut out: Vec<Place> = Vec::new();
        let mut taken = HashSet::from([self.middle]);
        let to = s.abandoned;
        let every = h.census_every.max(1);
        let when = |least: f64| s.people.iter().position(|p| *p >= least).map(|c| (c as u32 * every).max(s.founded));
        out.push(Place {
            name: "Market Square".into(),
            tile: self.middle,
            from: Some(s.founded),
            to,
            kind: String::new(),
        });
        let mut put = |name: String,
                       from: u32,
                       to: Option<u32>,
                       out: &mut Vec<Place>,
                       best: &dyn Fn(u32) -> f64,
                       among: usize| {
            let near = &self.order[..among.min(self.ward.len()).max(1)];
            let free = near.iter().copied().filter(|t| !taken.contains(t));
            if let Some(tile) = free.min_by(|a, b| best(*a).total_cmp(&best(*b))) {
                taken.insert(tile);
                out.push(Place { name, tile, from: Some(from), to, kind: String::new() });
            }
        };
        let far = |t: u32, steps: f64| (w.grid.distance(t as usize, self.middle as usize) as f64 - steps).abs();
        // A palace for each realm that was ever ruled from here, on the highest ground near the middle.
        for r in &lived.realms {
            let mut here: Option<u32> = None;
            for (i, (year, tile)) in r.seats.iter().enumerate() {
                if *tile == self.middle && here.is_none() {
                    here = Some(*year);
                }
                let left = r.seats.get(i + 1).map(|(y, _)| *y).or(r.fallen);
                let moves = r.seats.get(i + 1).is_none_or(|(_, t)| *t != self.middle);
                if let Some(from) = here.filter(|_| moves) {
                    let high = |t: u32| -w.elevation[t as usize];
                    put(format!("Palace of {}", r.name), from, left, &mut out, &high, 70);
                    here = None;
                }
            }
        }
        if let Some(y) = when(600.0) {
            put("Great Temple".into(), y + 7, to, &mut out, &|t| far(t, 3.0), 120);
        }
        if s.harbor {
            let wet = |t: u32| w.grid.around(t as usize).filter(|b| w.is_sea(*b)).count() as f64;
            put("The Quays".into(), s.founded, to, &mut out, &|t| -wet(t) + far(t, 0.0) / 50.0, 400);
        }
        if let Some(y) = when(9000.0) {
            put("Grain Hall".into(), y, to, &mut out, &|t| far(t, 6.0), 250);
        }
        if let Some(y) = when(25_000.0) {
            put("The Academy".into(), y, to, &mut out, &|t| far(t, 10.0), 500);
        }
        let plague = lived.events.iter().find(|e| e.kind == Happening::Plague && e.tile == self.middle);
        if let Some(e) = plague {
            // Outside the houses there were then.
            let edge = self.order.len().min(self.ward.len() + 30).saturating_sub(1);
            out.push(Place {
                name: format!("Plague Pits of {}", e.year),
                tile: self.order[edge],
                from: Some(e.year),
                to: None,
                kind: String::new(),
            });
        }
        out
    }
}

/// Which district each built tile is in, and how many there are: about the same size each, the first in the middle.
fn wards(w: &World, built: &[u32], s: &Settlement) -> (Vec<usize>, usize) {
    let many = (built.len() / TO_A_DISTRICT + 1).min(MOST_DISTRICTS);
    if many == 1 || built.is_empty() {
        return (vec![0; built.len()], 1);
    }
    let mut d = Dice::of(w.seed ^ s.tile, "wards");
    let at: Vec<(f64, f64)> = built.iter().map(|t| w.grid.center(*t as usize)).collect();
    let off = |a: (f64, f64), b: (f64, f64)| (a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1);
    let mut seeds = vec![at[0]];
    while seeds.len() < many {
        // The best of a few throws: far from the ones there are.
        let throws: Vec<(f64, f64)> = (0..12).map(|_| at[d.below(at.len())]).collect();
        let lonely = |p: &(f64, f64)| seeds.iter().map(|s| off(*p, *s)).fold(f64::INFINITY, f64::min);
        let best = throws.into_iter().max_by(|a, b| lonely(a).total_cmp(&lonely(b))).unwrap_or(at[0]);
        seeds.push(best);
    }
    let mut ward = vec![0; at.len()];
    for round in 0..4 {
        for (i, p) in at.iter().enumerate() {
            ward[i] = (0..many).min_by(|a, b| off(*p, seeds[*a]).total_cmp(&off(*p, seeds[*b]))).unwrap_or(0);
        }
        if round < 3 {
            for (k, seed) in seeds.iter_mut().enumerate().skip(1) {
                let mine: Vec<&(f64, f64)> = at.iter().zip(&ward).filter(|(_, w)| **w == k).map(|(p, _)| p).collect();
                if !mine.is_empty() {
                    let n = mine.len() as f64;
                    *seed = (mine.iter().map(|p| p.0).sum::<f64>() / n, mine.iter().map(|p| p.1).sum::<f64>() / n);
                }
            }
        }
    }
    // Numbered by when they are first built on, with none left empty.
    let mut number: HashMap<usize, usize> = HashMap::new();
    for k in &mut ward {
        let next = number.len();
        *k = *number.entry(*k).or_insert(next);
    }
    (ward, number.len())
}

fn names(w: &World, lived: &History, s: &Settlement, built: &[u32], ward: &[usize], many: usize) -> Vec<String> {
    let mut out: Vec<String> = vec![String::new(); many];
    out[0] = if many == 1 { s.name.clone() } else { "Old Town".into() };
    let mean = |k: usize, of: &dyn Fn(usize) -> f64| {
        let mine: Vec<f64> = built.iter().zip(ward).filter(|(_, x)| **x == k).map(|(t, _)| of(*t as usize)).collect();
        mine.iter().sum::<f64>() / mine.len().max(1) as f64
    };
    let best = |name: &str, of: &dyn Fn(usize) -> f64, out: &mut Vec<String>| {
        let free = (0..many).filter(|k| out[*k].is_empty());
        if let Some(k) = free.max_by(|a, b| mean(*a, of).total_cmp(&mean(*b, of))) {
            out[k] = name.into();
        }
    };
    let near = |t: usize| -(w.grid.distance(t, built[0] as usize) as f64) / 40.0;
    if s.harbor {
        best("Harbor Ward", &|t| f64::from(w.grid.around(t).any(|b| w.is_sea(b))) * 2.0 + near(t), &mut out);
    }
    if lived.realms.iter().any(|r| r.seats.iter().any(|(_, t)| Some(t) == built.first())) {
        best("Castle Ward", &|t| near(t) + w.elevation[t] / 400.0, &mut out);
    }
    if built.iter().any(|t| w.grid.around(*t as usize).any(|b| w.river[b] > 0)) {
        best("Bridge Ward", &|t| f64::from(w.grid.around(t).any(|b| w.river[b] > 0)) * 2.0 + near(t), &mut out);
    }
    let mut d = Dice::of(w.seed ^ s.tile, "trades");
    let mut trades: Vec<&str> = TRADES.to_vec();
    for name in out.iter_mut().filter(|n| n.is_empty()) {
        *name = trades.swap_remove(d.below(trades.len())).into();
    }
    out
}

/// A gate where each road goes through the outer wall, named for the way it looks.
fn gates(w: &World, middle: u32, lived: &History) -> Vec<Place> {
    let Some(wall) = w.walls.last() else { return Vec::new() };
    let inside: HashSet<u32> = wall.tiles.iter().copied().collect();
    let (mx, my) = w.grid.center(middle as usize);
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for p in lived.roads.iter().flat_map(|r| r.path.windows(2)) {
        if p.contains(&NONE) || inside.contains(&p[0]) == inside.contains(&p[1]) {
            continue;
        }
        let gate = if inside.contains(&p[0]) { p[0] } else { p[1] };
        let (x, y) = w.grid.center(gate as usize);
        let (dx, dy) = (x - mx, y - my);
        let way = if dx.abs() > dy.abs() {
            if dx > 0.0 {
                "East Gate"
            } else {
                "West Gate"
            }
        } else if dy > 0.0 {
            "South Gate"
        } else {
            "North Gate"
        };
        if seen.insert(way) {
            out.push(Place { name: way.into(), tile: gate, from: Some(wall.built), to: None, kind: String::new() });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::super::hex::Grid;
    use super::super::land::{make, Making, Shape};
    use super::super::{history::simulate, Author, Settings};
    use super::*;

    fn lived_in(seed: u32) -> (World, History) {
        let making = Making {
            seed,
            grid: Grid { cols: 60, rows: 40 },
            tile_km: 30.0,
            shape: Shape::Continents,
            land: 0.4,
            north: 60.0,
            south: 10.0,
            warmth: 0.0,
            wetness: 1.0,
            names: Default::default(),
            relief: None,
        };
        let w = make(&making, &[]);
        let h = simulate(&w, &Settings { seed, years: 400, realms: 8, conflict: 0.5 }, &[], &Author::default());
        (w, h)
    }

    #[test]
    fn a_town_grows_with_its_people_on_dry_ground() {
        for seed in 1..4 {
            let (w, h) = lived_in(seed);
            for (i, s) in h.settlements.iter().enumerate().step_by(5) {
                let (t, lived) = town(&w, &h, i).expect("it is on the map");
                assert_eq!(t.town, s.name);
                let mut holds = vec![0u32; t.grid.len()];
                let mut at = 0;
                for (c, people) in s.people.iter().enumerate() {
                    let year = c as u32 * h.census_every;
                    while at < lived.territory.len() && lived.territory[at].year <= year {
                        let x = lived.territory[at];
                        assert!(!t.is_water(x.tile as usize), "{} builds in the water", s.name);
                        assert!(x.year >= s.founded && x.realm as usize <= lived.realms.len());
                        holds[x.tile as usize] = x.realm;
                        at += 1;
                    }
                    let built = holds.iter().filter(|r| **r > 0).count();
                    let want = tiles_for(*people);
                    // Houses for the next count may be up already, and those for this one stand.
                    let next = s.people.get(c + 1).map_or(want, |p| tiles_for(*p));
                    let (lo, hi) = (want.min(next), want.max(next).max(6));
                    assert!(
                        built >= lo.min(1000) && built <= hi,
                        "{} in {year}: {built} tiles for {want} to {next}",
                        s.name
                    );
                }
                assert!(lived.territory.windows(2).all(|c| c[0].year <= c[1].year));
                let names: HashSet<&String> = lived.realms.iter().map(|r| &r.name).collect();
                assert_eq!(names.len(), lived.realms.len());
                assert_eq!(t.walls.is_empty(), !s.people.iter().any(|p| *p >= WALLED), "{}", s.name);
                assert!(lived.places.iter().any(|p| p.name == "Market Square"));
            }
        }
    }

    #[test]
    #[ignore = "a timing, run by hand"]
    fn how_long_a_town_takes() {
        let (w, h) = lived_in(2);
        let t = std::time::Instant::now();
        (0..10).for_each(|i| drop(town(&w, &h, i)));
        println!("{:?} a town", t.elapsed() / 10);
    }
}
