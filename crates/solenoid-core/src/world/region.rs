//! [[worldbuilding-pack]], [[B15]] leanCore.
//! A piece of a world drawn finer. The world leads and the region follows: its coasts, rivers, borders and towns are the
//! world's, and what is added is worked out from where a tile is, never from which region is looking, so two that overlap
//! agree. A region is a world like any other, and has regions of its own.

use super::chance::{noise, ridge, Dice};
use super::climate;
use super::hex::{Grid, ROW};
use super::land::{downhill, feeds, number_lands, people_at, rounded, RUNOFF, SECONDS};
use super::names::{Kind, Namer};
use super::{
    Change, Count, Event, Faith, Find, History, Place, Quest, Realm, River, Road, Settlement, World, COAST, ICE, LAKE,
    MOUNTAIN, NONE, OCEAN, WETLAND,
};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};

/// How far a tile's say reaches, in tiles: past the corners it shares and just past its neighbors' centers.
const REACH: f64 = 1.15;
/// The share of what a tile feeds that lives in its villages.
const VILLAGERS: f64 = 0.05;
const FEEDS_A_VILLAGE: f64 = 3500.0;

/// Which piece: the tile in its middle, how many of the world's tiles across, and how many of its own.
#[derive(Clone, Copy, Debug)]
pub struct Window {
    pub tile: usize,
    pub across: f64,
    pub cols: usize,
    pub rows: usize,
    /// Tiles of the world kept round it while it is worked out, so what crosses its edge is whole.
    pub margin: f64,
    /// Whether to look for villages the world never counted.
    pub villages: bool,
    /// Set the town at `tile` in the middle, wherever in the tile it stands.
    pub on_town: bool,
}

impl Window {
    /// The country round a tile.
    pub fn country(tile: usize, across: f64, cols: usize) -> Window {
        // As wide for its height as a map is, rows being closer together than columns.
        Window { tile, across, cols, rows: (cols * 3 / 4).max(8), margin: 2.0, villages: true, on_town: false }
    }
}

/// The world's tiles within reach of a point, each with how far off its center is; the point in the world's tile widths.
fn near(g: Grid, x: f64, y: f64) -> Vec<(usize, f64)> {
    let row = (y / ROW).round() as i32;
    let mut out = Vec::with_capacity(7);
    for r in row - 1..=row + 1 {
        let col = (x - 0.5 * f64::from(r.rem_euclid(2))).round() as i32;
        for c in col - 1..=col + 1 {
            if let Some(t) = g.tile(c, r) {
                let (cx, cy) = g.center(t);
                let far = (cx - x) * (cx - x) + (cy - y) * (cy - y);
                if far < REACH * REACH {
                    out.push((t, far));
                }
            }
        }
    }
    out
}

/// The region's own ground before it is cut to its window, and which tile of the world each of its tiles is part of.
struct Fine<'a> {
    of: &'a World,
    grid: Grid,
    tile_km: f64,
    at_km: (f64, f64),
    /// The world's tile each belongs to; `NONE` off its map.
    from: Vec<u32>,
    parts: HashMap<u32, Vec<u32>>,
    seed: u32,
}

impl Fine<'_> {
    fn km(&self, t: usize) -> (f64, f64) {
        let (x, y) = self.grid.center(t);
        (self.at_km.0 + x * self.tile_km, self.at_km.1 + y * self.tile_km)
    }

    /// The tile of the region that stands for one of the world's: near its middle, in its own part, land for land.
    fn anchor(&self, tile: u32, part: &str, fits: impl Fn(usize) -> bool) -> Option<u32> {
        let mine = self.parts.get(&tile)?;
        let (cx, cy) = self.of.grid.center(tile as usize);
        let mut d = Dice::of(self.seed ^ self.root(tile), part);
        let (dx, dy) = (d.between(-0.22, 0.22), d.between(-0.22, 0.22));
        let x = self.of.at_km.0 + (cx + dx) * self.of.tile_km;
        let y = self.of.at_km.1 + (cy + dy) * self.of.tile_km;
        let far = |t: u32| {
            let (a, b) = self.km(t as usize);
            (a - x) * (a - x) + (b - y) * (b - y)
        };
        let best = |ts: &mut dyn Iterator<Item = u32>| ts.min_by(|a, b| far(*a).total_cmp(&far(*b)));
        best(&mut mine.iter().copied().filter(|t| fits(*t as usize)))
    }

    /// A number for a tile of the world that is the same whichever region asks.
    fn root(&self, tile: u32) -> u32 {
        // By where it is, since a tile's number is another on every map.
        let (x, y) = self.of.grid.center(tile as usize);
        let at = |origin: f64, v: f64| ((origin + v * self.of.tile_km) * 100.0).round() as i64 as u32;
        at(self.of.at_km.0, x).wrapping_mul(0x9e37_79b1) ^ at(self.of.at_km.1, y).wrapping_mul(0x85eb_ca6b) ^ 0x51ed
    }

    /// The easiest way between two tiles over ground that is open, up to a goal; easy is a cost of 1 a tile.
    fn wind(&self, from: u32, goal: impl Fn(usize) -> bool, cost: impl Fn(usize) -> Option<f64>) -> Option<Vec<u32>> {
        let n = self.grid.len();
        let mut spent: HashMap<u32, (f64, u32)> = HashMap::from([(from, (0.0, NONE))]);
        let mut done = HashSet::new();
        let mut heap = BinaryHeap::from([Reverse((0u64, from))]);
        while let Some(Reverse((_, t))) = heap.pop() {
            if t != from && goal(t as usize) {
                let mut path = vec![t];
                let mut at = t;
                while spent[&at].1 != NONE {
                    at = spent[&at].1;
                    path.push(at);
                }
                path.reverse();
                return Some(path);
            }
            if !done.insert(t) || done.len() > n {
                continue;
            }
            let so_far = spent[&t].0;
            for b in self.grid.around(t as usize) {
                let step = if goal(b) { Some(1.0) } else { cost(b) };
                let Some(step) = step else { continue };
                let c = so_far + step;
                if spent.get(&(b as u32)).is_none_or(|(had, _)| c < had - 1e-9) {
                    spent.insert(b as u32, (c, t));
                    heap.push(Reverse((c.to_bits(), b as u32)));
                }
            }
        }
        None
    }

    /// How rough a tile is to run over, by where it is: what bends a river or a road. Easy and hard ground are far apart, or
    /// the shortest way would be a straight one.
    fn rough(&self, t: usize) -> f64 {
        let (x, y) = self.km(t);
        let s = self.of.tile_km;
        let bends = noise(self.seed ^ 0x77, x / s * 2.3, y / s * 2.3, 2)
            + 0.7 * noise(self.seed ^ 0x78, x / s * 9.0, y / s * 9.0, 2);
        libm::exp(3.4 * bends)
    }
}

/// The piece of a world in a window, and of its history.
pub fn region(of: &World, history: Option<&History>, win: Window) -> (World, Option<History>) {
    let tile_km = of.tile_km * win.across / win.cols as f64;
    let (cx, cy) = of.grid.center(win.tile);
    // The window stays on the map, and its first tile sits on the one lattice every region this fine shares.
    let (wide, high) = (win.cols as f64 * tile_km, win.rows as f64 * ROW * tile_km);
    let held = |mid: f64, size: f64, whole: f64| {
        let lo = mid - size / 2.0;
        if whole <= size {
            (whole - size) / 2.0
        } else {
            lo.clamp(0.0, whole - size)
        }
    };
    let left = held((cx + 0.5) * of.tile_km, wide, (of.grid.cols as f64 + 0.5) * of.tile_km);
    let top = held((cy + 0.5) * of.tile_km, high, ((of.grid.rows - 1) as f64 * ROW + 1.0) * of.tile_km);
    let first = ((of.at_km.0 + left - 0.5 * of.tile_km) / tile_km).round() as i64;
    let line = ((of.at_km.1 + top - 0.5 * of.tile_km) / (2.0 * ROW * tile_km)).round() as i64 * 2;
    let edge = ((win.margin * of.tile_km / tile_km / 2.0).ceil() as i64 * 2).max(2);
    let grid = Grid { cols: win.cols + 2 * edge as usize, rows: win.rows + 2 * edge as usize };
    let mut fine = Fine {
        of,
        grid,
        tile_km,
        at_km: ((first - edge) as f64 * tile_km, (line - edge) as f64 * ROW * tile_km),
        from: vec![NONE; grid.len()],
        parts: HashMap::new(),
        seed: of.seed,
    };
    let mut w = ground(&mut fine);
    let spots = history.map_or_else(HashMap::new, |h| town_spots(&fine, &w, h));
    run_rivers(&fine, &mut w, &spots);
    let (down, order) = downhill(grid, &w.elevation, |t| w.is_sea(t) || w.river[t] > 0, 0.0).into_parts();
    // What falls here runs down to the rivers, whose own water is the world's: enough of it together is a stream.
    let area = w.tile_area() * 1000.0 * RUNOFF / SECONDS;
    for t in order.iter().rev().map(|t| *t as usize).filter(|t| !w.is_sea(*t) && w.river[*t] == 0).collect::<Vec<_>>() {
        w.down[t] = down[t];
        w.flow[t] += w.rainfall[t] * area;
        let d = down[t];
        if d != NONE && !w.is_sea(d as usize) && w.river[d as usize] == 0 {
            w.flow[d as usize] += w.flow[t];
        }
    }
    let mut cut =
        Cut { from: grid, to: Grid { cols: win.cols, rows: win.rows }, left: edge as usize, top: edge as usize };
    if let Some(spot) = spots.get(&(win.tile as u32)).filter(|_| win.on_town) {
        let (c, r) = grid.at(*spot as usize);
        cut.left = c.saturating_sub(win.cols / 2).min(grid.cols - win.cols);
        // An even row stays an even row, or every other one would shift.
        cut.top = r.saturating_sub(win.rows / 2).min(grid.rows - win.rows) / 2 * 2;
    }
    let lived = history.map(|h| lived(&fine, &w, h, &cut, &spots, win.villages));
    (cut.world(&fine, &w), lived)
}

/// Heights, water, weather and what grows, tile by tile from the world's tiles round each.
fn ground(f: &mut Fine) -> World {
    let (of, g) = (f.of, f.grid);
    let n = g.len();
    let mut w = World {
        seed: of.seed,
        grid: g,
        at_km: f.at_km,
        tile_km: f.tile_km,
        elevation: vec![-1.0; n],
        temperature: vec![0.0; n],
        rainfall: vec![0.0; n],
        biome: vec![OCEAN; n],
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
        plan: None,
    };
    for t in 0..n {
        let (kx, ky) = f.km(t);
        let (x, y) = ((kx - of.at_km.0) / of.tile_km, (ky - of.at_km.1) / of.tile_km);
        let by = near(of.grid, x, y);
        if by.is_empty() {
            continue;
        }
        // Noise by the kilometer, in bumps a good part of one of the world's tiles across.
        let (nx, ny) = (kx / of.tile_km, ky / of.tile_km);
        let weight = |far: f64| {
            let near = 1.0 - far / (REACH * REACH);
            near * near
        };
        let blend = |of: &dyn Fn(usize) -> Option<f64>| {
            let (mut sum, mut all) = (0.0, 0.0);
            for (b, far) in &by {
                if let Some(v) = of(*b) {
                    sum += v * weight(*far);
                    all += weight(*far);
                }
            }
            if all > 0.0 {
                sum / all
            } else {
                0.0
            }
        };
        // Every tile is part of one of the world's hexes, whose shape shows: only its edge is frayed, the same way for every
        // region, and never as far as its middle, so no island is lost, no bay filled and no border moved.
        let fray = |salt: u32| {
            let coarse = noise(f.seed ^ salt, nx * 1.7, ny * 1.7, 2);
            let fine = noise(f.seed ^ salt ^ 0x99, nx * 6.5, ny * 6.5, 3);
            (0.36 * coarse + 0.08 * fine).clamp(-0.3, 0.3)
        };
        let (sx, sy) = (fray(0x3f), fray(0x4a));
        let far = |b: usize| {
            let (cx, cy) = of.grid.center(b);
            let (dx, dy) = (cx - x - sx, cy - y - sy);
            dx * dx + dy * dy
        };
        let home = by.iter().map(|b| b.0).min_by(|a, b| far(*a).total_cmp(&far(*b))).unwrap_or(0);
        let (sea, lake) = (of.is_sea(home), of.biome[home] == LAKE);
        // How far in from the shore, about 1 a tile away from it: the ground slopes up from it and the sea floor down.
        let inland = blend(&|b| Some(if of.is_sea(b) { -1.0 } else { 1.0 }));
        let shore = if sea { inland.min(-0.06) } else { inland.max(0.06) };
        f.from[t] = home as u32;
        f.parts.entry(home as u32).or_default().push(t as u32);

        let heights = by.iter().filter(|(b, _)| !of.is_sea(*b)).map(|(b, _)| of.elevation[*b]);
        let (low, high) = heights.fold((f64::MAX, 0.0_f64), |(l, h), e| (l.min(e), h.max(e)));
        w.elevation[t] = if sea {
            (blend(&|b| of.is_sea(b).then(|| of.elevation[b])) * (-shore * 1.6).min(1.0)).min(-1.0)
        } else if lake {
            of.elevation[home].max(1.0)
        } else {
            let relief = (high - low).max(0.0) * 0.35 + 12.0;
            let peak =
                if of.biome[home] == MOUNTAIN { ridge(f.seed ^ 0x5c, nx * 2.4, ny * 2.4, 3) * 650.0 } else { 0.0 };
            let bump = relief * noise(f.seed ^ 0x6d, nx * 2.0, ny * 2.0, 4) + peak;
            ((blend(&|b| (!of.is_sea(b)).then(|| of.elevation[b])) + bump) * (shore * 1.6).min(1.0)).max(1.0)
        };
        let up = |h: f64| h.max(0.0) * 0.006;
        w.temperature[t] = blend(&|b| Some(of.temperature[b] + up(of.elevation[b]))) - up(w.elevation[t]);
        w.rainfall[t] = blend(&|b| Some(of.rainfall[b]));
        w.biome[t] = if sea {
            OCEAN
        } else if lake {
            LAKE
        } else {
            of.biome[home].max(LAKE + 1)
        };
    }
    patches(f, &mut w);
    for t in 0..n {
        if w.biome[t] == OCEAN && g.around(t).any(|b| !w.is_sea(b)) {
            w.biome[t] = COAST;
        }
    }
    w
}

/// A tile of the world has one kind of land; close to, the wetter and drier parts of it have what grows there. Land the
/// author painted, high ground and ice stay as they are.
fn patches(f: &Fine, w: &mut World) {
    let of = f.of;
    let mut soft: HashMap<u32, bool> = HashMap::new();
    let kept = |b: u8| matches!(b, OCEAN | COAST | LAKE | ICE | MOUNTAIN | WETLAND);
    let rain = w.rainfall.clone();
    for t in 0..w.grid.len() {
        let home = f.from[t];
        if home == NONE || kept(w.biome[t]) {
            continue;
        }
        let made = |b: u32| climate::biome(of, b as usize) == of.biome[b as usize];
        if !*soft.entry(home).or_insert_with(|| made(home)) {
            continue;
        }
        let (x, y) = f.km(t);
        let s = of.tile_km;
        w.rainfall[t] = rain[t] * (1.0 + 0.6 * noise(f.seed ^ 0x8e, x / s * 2.8, y / s * 2.8, 3));
        let grows = climate::biome(w, t);
        w.rainfall[t] = rain[t];
        if !kept(grows) {
            w.biome[t] = grows;
        }
    }
}

/// The world's rivers by the same names, each wound through the tiles it crosses and cut into the ground.
fn run_rivers(f: &Fine, w: &mut World, spots: &HashMap<u32, u32>) {
    let of = f.of;
    let mut order: Vec<usize> = (0..of.rivers.len()).collect();
    order.sort_by(|a, b| of.rivers[*b].flow.total_cmp(&of.rivers[*a].flow).then(a.cmp(b)));
    for r in order {
        let river = &of.rivers[r];
        let id = w.rivers.len() as u32 + 1;
        let mouth = of.down[river.path[river.path.len() - 1] as usize];
        let course: Vec<u32> = river.path.iter().copied().chain((mouth != NONE).then_some(mouth)).collect();
        let mut path: Vec<u32> = Vec::new();
        for (i, step) in course.windows(2).enumerate() {
            let dry = |t: usize| !w.is_sea(t);
            // A river through a town's hex goes through the town.
            let on = |tile: u32| spots.get(&tile).copied().or_else(|| f.anchor(tile, "water", dry));
            let Some(start) = path.last().copied().or_else(|| on(step[0])) else { continue };
            if path.is_empty() && w.river[start as usize] != 0 {
                continue;
            }
            let (to_sea, last) = (of.is_sea(step[1] as usize), i + 2 == course.len());
            let next = on(step[1]);
            let goal =
                |t: usize| (to_sea && w.is_sea(t)) || (last && w.river[t] != 0) || (!to_sea && next == Some(t as u32));
            let taken: HashSet<u32> = path.iter().copied().collect();
            // It keeps off its own bed, or it would come back along its bank; but it has to leave from it.
            let settled: HashSet<u32> = path.iter().rev().skip(3).copied().collect();
            let beside = |t: usize| w.grid.around(t).any(|b| settled.contains(&(b as u32)));
            let open = |t: usize| {
                let mine = f.from[t] == step[0] || f.from[t] == step[1];
                let free = !w.is_sea(t) && w.river[t] == 0 && !taken.contains(&(t as u32));
                free.then(|| f.rough(t) * if mine { 1.0 } else { 6.0 } * if beside(t) { 25.0 } else { 1.0 })
            };
            let Some(way) = f.wind(start, |t| goal(t) && !taken.contains(&(t as u32)), open) else { break };
            path.extend(if path.is_empty() { &way[..] } else { &way[1..] });
            let end = path[path.len() - 1] as usize;
            for t in &way {
                w.flow[*t as usize] = w.flow[*t as usize].max(of.flow[step[0] as usize]);
            }
            if w.is_sea(end) || w.river[end] != 0 {
                break;
            }
        }
        for s in path.windows(2) {
            w.down[s[0] as usize] = s[1];
        }
        // It ends on the last tile that is its own.
        while path.last().is_some_and(|t| w.is_sea(*t as usize) || w.river[*t as usize] != 0) {
            let out = path.pop().unwrap_or(0) as usize;
            if w.is_sea(out) {
                w.flow[out] = 0.0;
            }
        }
        if path.len() < 2 {
            continue;
        }
        // Water never climbs: each tile is at or under the one before.
        let mut level = f64::MAX;
        for t in &path {
            let t = *t as usize;
            w.river[t] = id;
            level = level.min(w.elevation[t]);
            w.elevation[t] = level;
        }
        w.rivers.push(River { name: river.name.clone(), path, flow: river.flow });
    }
    // Where one joins another already cut lower or higher, the lower stream gives way downstream.
    for r in 0..w.rivers.len() {
        let mut at = w.rivers[r].path[0] as usize;
        for _ in 0..w.grid.len() {
            let d = w.down[at];
            if d == NONE || w.is_sea(d as usize) {
                break;
            }
            w.elevation[d as usize] = w.elevation[d as usize].min(w.elevation[at]);
            at = d as usize;
        }
    }
}

/// Where each town stands, by its tile of the world: a harbor's on the water.
fn town_spots(f: &Fine, w: &World, h: &History) -> HashMap<u32, u32> {
    let dry = |t: usize| !w.is_water(t);
    let quay = |t: usize| dry(t) && w.grid.around(t).any(|b| w.is_sea(b));
    let mut spots = HashMap::new();
    let mut seen = HashSet::new();
    for s in h.settlements.iter().filter(|s| seen.insert(s.tile)) {
        let at = s.harbor.then(|| f.anchor(s.tile, "town", quay)).flatten();
        if let Some(t) = at.or_else(|| f.anchor(s.tile, "town", dry)) {
            spots.insert(s.tile, t);
        }
    }
    spots
}

/// The window cut out of the ground worked out for it.
struct Cut {
    from: Grid,
    to: Grid,
    left: usize,
    top: usize,
}

impl Cut {
    fn tile(&self, t: u32) -> Option<u32> {
        let (c, r) = self.from.at(t as usize);
        self.to.tile(c as i32 - self.left as i32, r as i32 - self.top as i32).map(|t| t as u32)
    }

    /// The stretches of a path that are inside.
    fn runs(&self, path: &[u32]) -> Vec<Vec<u32>> {
        let mut out = vec![Vec::new()];
        for t in path {
            match self.tile(*t) {
                Some(t) => out.last_mut().expect("one is always open").push(t),
                None => out.push(Vec::new()),
            }
        }
        out.retain(|r| r.len() > 1);
        out
    }

    /// What a tile of the world gives is found at one spot in it.
    fn goods(&self, f: &Fine, w: &World) -> Vec<u8> {
        let mut out = vec![0; self.to.len()];
        for (tile, good) in f.of.goods.iter().enumerate().filter(|(_, g)| **g > 0) {
            let wet = f.of.is_water(tile);
            let spot = f.anchor(tile as u32, "goods", |t| w.is_water(t) == wet);
            if let Some(t) = spot.and_then(|t| self.tile(t)) {
                out[t as usize] = *good;
            }
        }
        out
    }

    fn world(&self, f: &Fine, w: &World) -> World {
        let inside: Vec<usize> = (0..self.to.len())
            .map(|t| {
                let (c, r) = self.to.at(t);
                (r + self.top) * self.from.cols + c + self.left
            })
            .collect();
        let keep = |xs: &[f64], per: f64| inside.iter().map(|t| rounded(xs[*t], per)).collect::<Vec<f64>>();
        let mut out = World {
            seed: w.seed,
            grid: self.to,
            at_km: (w.at_km.0 + self.left as f64 * w.tile_km, w.at_km.1 + self.top as f64 * ROW * w.tile_km),
            tile_km: w.tile_km,
            elevation: keep(&w.elevation, 1.0),
            temperature: keep(&w.temperature, 10.0),
            rainfall: keep(&w.rainfall, 1.0),
            biome: inside.iter().map(|t| w.biome[*t]).collect(),
            flow: keep(&w.flow, 10.0),
            down: inside
                .iter()
                .map(|t| if w.down[*t] == NONE { NONE } else { self.tile(w.down[*t]).unwrap_or(NONE) })
                .collect(),
            river: vec![0; inside.len()],
            land: vec![0; inside.len()],
            feeds: vec![0.0; inside.len()],
            rivers: Vec::new(),
            lands: Vec::new(),
            known: f.of.known.clone(),
            goods: self.goods(f, w),
            town: String::new(),
            part: true,
            walls: Vec::new(),
            plan: None,
        };
        for r in &w.rivers {
            // One that leaves and comes back is one river still: its longest stretch carries the name.
            let Some(path) = self.runs(&r.path).into_iter().max_by_key(Vec::len) else { continue };
            let id = out.rivers.len() as u32 + 1;
            path.iter().for_each(|t| out.river[*t as usize] = id);
            out.rivers.push(River { name: r.name.clone(), path, flow: r.flow });
        }
        for (i, body) in number_lands(&mut out).iter().enumerate() {
            let home = f.from[inside[body[0]]] as usize;
            let land = f.of.land.get(home).copied().unwrap_or(0);
            if land > 0 {
                out.lands[i].name = f.of.lands[land as usize - 1].name.clone();
            }
        }
        for t in 0..out.grid.len() {
            out.feeds[t] = feeds(&out, t);
        }
        out
    }
}

/// The world's history as it was here, and the villages it never counted.
fn lived(f: &Fine, w: &World, h: &History, cut: &Cut, spots: &HashMap<u32, u32>, with_villages: bool) -> History {
    let dry = |t: usize| !w.is_water(t);
    let mut out = History { years: h.years, census_every: h.census_every, ..History::default() };

    // The realms that ever held a tile here or did something here, by their places in the world's list.
    let seen = |tile: u32| f.parts.get(&tile).is_some_and(|p| p.iter().any(|t| cut.tile(*t).is_some()));
    let mut here: Vec<bool> = vec![false; h.realms.len() + 1];
    h.territory.iter().filter(|c| seen(c.tile)).for_each(|c| here[c.realm as usize] = true);
    for e in h.events.iter().filter(|e| e.tile != NONE && seen(e.tile)) {
        here[e.realm as usize] = true;
        here[e.other as usize] = true;
    }
    let mut now = vec![0u32; here.len()];
    let mut count = 0;
    for r in 1..here.len() {
        if here[r] {
            count += 1;
            now[r] = count;
        }
    }

    // Each town keeps its years and its people; only its place is finer.
    let mut used: HashSet<u32> = spots.values().copied().collect();
    let mut towns = vec![usize::MAX; h.settlements.len()];
    let mut namers = HashSet::new();
    for (i, s) in h.settlements.iter().enumerate() {
        namers.insert(s.name.clone());
        let spot = spots.get(&s.tile).copied();
        if let Some(tile) = spot.and_then(|t| cut.tile(t)) {
            towns[i] = out.settlements.len();
            out.settlements.push(Settlement { tile, ..s.clone() });
        }
    }

    // Who held what: a tile of the world changes hands, and all of its part of the region with it.
    let mut first: HashMap<u32, (u32, u32)> = HashMap::new();
    for c in &h.territory {
        if c.realm > 0 {
            first.entry(c.tile).or_insert((c.year, c.realm));
        }
        let Some(part) = f.parts.get(&c.tile) else { continue };
        for t in part.iter().filter(|t| dry(**t as usize)).filter_map(|t| cut.tile(*t)) {
            out.territory.push(Change { year: c.year, tile: t, realm: now[c.realm as usize] });
        }
    }

    for c in &h.belief {
        let Some(part) = f.parts.get(&c.tile) else { continue };
        for t in part.iter().filter(|t| dry(**t as usize)).filter_map(|t| cut.tile(*t)) {
            out.belief.push(Change { tile: t, ..*c });
        }
    }

    if with_villages {
        villages(f, w, h, cut, &first, &mut used, &mut namers, &mut out);
    }

    for (i, r) in h.realms.iter().enumerate().filter(|(i, _)| here[i + 1]) {
        let seats = r.seats.iter().filter_map(|(y, t)| Some((*y, cut.tile(*spots.get(t)?)?))).collect();
        let capital = towns.get(r.capital).copied().unwrap_or(usize::MAX);
        out.realms.push(Realm { capital, seats, parent: now[r.parent as usize], ..h.realms[i].clone() });
    }
    let place = |tile: u32, part: &str| -> Option<u32> {
        let at =
            spots.get(&tile).copied().or_else(|| f.anchor(tile, part, dry)).or_else(|| f.anchor(tile, part, |_| true));
        cut.tile(at?)
    };
    for e in &h.events {
        let Some(tile) = place(e.tile, "event") else { continue };
        out.events.push(Event { tile, realm: now[e.realm as usize], other: now[e.other as usize], ..e.clone() });
    }
    // A quest is here when either end of it is; the other is then off the map.
    for q in &h.quests {
        let (tile, goal) = (place(q.tile, "asked"), place(q.goal, if q.goal == q.tile { "asked" } else { &q.about }));
        if tile.is_some() || goal.is_some() {
            out.quests.push(Quest { tile: tile.unwrap_or(NONE), goal: goal.unwrap_or(NONE), ..q.clone() });
        }
    }
    // Every faith of the world keeps its place in the list, so a tile's belief is the same number here.
    out.faiths =
        (h.faiths.iter()).map(|x| Faith { tile: place(x.tile, "holy").unwrap_or(NONE), ..x.clone() }).collect();
    // A realm is counted whole, however little of it is here.
    out.census = (h.census.iter().filter(|c| now[c.realm as usize] > 0))
        .map(|c| Count { realm: now[c.realm as usize], ..*c })
        .collect();
    out.places = (h.places.iter())
        .filter_map(|p| Some(Place { tile: cut.tile(f.anchor(p.tile, "place", |_| true)?)?, ..p.clone() }))
        .collect();

    let mut finds = vec![0u32; h.finds.len() + 1];
    for (i, x) in h.finds.iter().enumerate() {
        let free = |t: usize| !used.contains(&(t as u32)) && w.river[t] == 0;
        let spot = f.anchor(x.tile, &x.name, free).or_else(|| f.anchor(x.tile, &x.name, |_| true));
        if let Some(tile) = spot.and_then(|t| cut.tile(t)) {
            out.finds.push(Find { tile, ..x.clone() });
            finds[i + 1] = out.finds.len() as u32;
        }
    }
    out.finds.iter_mut().for_each(|x| x.leads = finds[x.leads as usize]);

    for r in &h.roads {
        for s in r.path.windows(2) {
            let end = |t: u32| spots.get(&t).copied().or_else(|| f.anchor(t, "road", dry));
            let (Some(a), Some(b)) = (end(s[0]), end(s[1])) else { continue };
            let open = |t: usize| {
                let mine = f.from[t] == s[0] || f.from[t] == s[1];
                dry(t).then(|| (f.rough(t) + if w.river[t] > 0 { 2.0 } else { 0.0 }) * if mine { 1.0 } else { 5.0 })
            };
            let Some(path) = f.wind(a, |t| t as u32 == b, open) else { continue };
            for path in cut.runs(&path) {
                match out.roads.last_mut() {
                    // A stretch that goes on from the last is the same road.
                    Some(l) if l.built == r.built && l.lost == r.lost && l.path.last() == path.first() => {
                        l.path.extend(&path[1..])
                    }
                    _ => out.roads.push(Road { built: r.built, lost: r.lost, path }),
                }
            }
        }
    }
    out
}

/// Villages where the land feeds them, from some years after it was first held.
#[allow(clippy::too_many_arguments)]
fn villages(
    f: &Fine,
    w: &World,
    h: &History,
    cut: &Cut,
    first: &HashMap<u32, (u32, u32)>,
    used: &mut HashSet<u32>,
    names: &mut HashSet<String>,
    out: &mut History,
) {
    let censuses = h.years / h.census_every.max(1) + 1;
    let mut held: Vec<(&u32, &(u32, u32))> = first.iter().collect();
    held.sort_unstable();
    // Every village in the world is named, near or far, so a name is the same one's whichever region is looking.
    let room = {
        let finer = f.of.tile_km / f.tile_km;
        (finer * finer) as usize / 6
    };
    for (tile, (year, _)) in held {
        let fed = f.of.feeds[*tile as usize];
        let mut d = Dice::of(f.seed ^ f.root(*tile), "villages");
        let many = ((fed / FEEDS_A_VILLAGE + d.roll()).floor() as usize).min(5).min(room);
        let mut namer = Namer::new(f.seed ^ f.root(*tile), "villages");
        for i in 0..many {
            let (spin, reach, wait) = (d.roll(), d.between(0.7, 1.3), d.below(120) as u32);
            let people = people_at(f.of, *tile as usize);
            let mut name = namer.name(people, Kind::Town);
            // Another of its people's names while there are any, before one that says which of two it is.
            for _ in 0..24 {
                if !names.contains(&name) {
                    break;
                }
                name = namer.name(people, Kind::Town);
            }
            while !names.insert(name.clone()) {
                name = format!("{} {name}", ["Nether", "Over", "Little", "Old"][i % 4]);
            }
            let Some(part) = f.parts.get(tile) else { continue };
            // Only its own part counts: one next door may be cut off by the edge, and must not move this one.
            let near = |b: usize| used.contains(&(b as u32)) && f.from[b] == *tile;
            let clear = |t: u32| !w.is_water(t as usize) && !near(t as usize) && !w.grid.around(t as usize).any(near);
            let from = (spin * part.len() as f64) as usize;
            let Some(spot) = (0..part.len()).map(|k| part[(from + k) % part.len()]).find(|t| clear(*t)) else {
                continue;
            };
            used.insert(spot);
            let founded = year + 5 + wait;
            let Some(at) = cut.tile(spot).filter(|_| founded <= h.years) else { continue };
            let most = fed * VILLAGERS / many as f64 * reach;
            let people = (0..censuses)
                .map(|c| c * h.census_every)
                .map(|year| {
                    let grown = |age: u32| most * (1.0 - 0.8 * libm::exp(-f64::from(age) / 70.0));
                    year.checked_sub(founded).map_or(0.0, |age| grown(age).round().max(5.0))
                })
                .collect();
            let harbor = w.grid.around(spot as usize).any(|b| w.is_sea(b));
            out.settlements.push(Settlement { name, tile: at, founded, abandoned: None, harbor, people });
        }
    }
}

#[cfg(test)]
mod tests {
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
        let h = simulate(&w, &Settings { seed, years: 300, realms: 8, conflict: 0.5 }, &[], &Author::default());
        (w, h)
    }

    fn at(tile: usize) -> Window {
        Window::country(tile, 8.0, 72)
    }

    fn check(w: &World, h: &History) {
        let n = w.grid.len();
        for t in 0..n {
            if w.is_sea(t) {
                assert!(w.elevation[t] <= 0.0 && w.flow[t] == 0.0 && w.river[t] == 0, "sea at {t}");
                continue;
            }
            let (mut spot, mut steps) = (t, 0);
            while w.down[spot] != NONE && !w.is_sea(spot) {
                let d = w.down[spot] as usize;
                assert!(w.grid.around(spot).any(|b| b == d));
                if w.river[spot] > 0 && !w.is_sea(d) {
                    assert!(w.elevation[d] <= w.elevation[spot], "a river climbs at {spot}");
                }
                spot = d;
                steps += 1;
                assert!(steps <= n, "a loop from {t}");
            }
        }
        for (i, r) in w.rivers.iter().enumerate() {
            assert!(r.path.windows(2).all(|p| w.down[p[0] as usize] == p[1]), "{}", r.name);
            assert!(r.path.iter().all(|t| w.river[*t as usize] == i as u32 + 1), "{}", r.name);
        }
        let mut names = HashSet::new();
        for s in &h.settlements {
            assert!(!w.is_water(s.tile as usize), "{} is in the water", s.name);
            assert!(names.insert(&s.name), "two called {}", s.name);
        }
        assert!(h.territory.windows(2).all(|c| c[0].year <= c[1].year));
        assert!(h.territory.iter().all(|c| !w.is_water(c.tile as usize) && c.realm as usize <= h.realms.len()));
        for r in &h.roads {
            assert!(r.path.windows(2).all(|p| w.grid.around(p[0] as usize).any(|b| b == p[1] as usize)));
        }
        assert!(h.realms.iter().all(|r| r.seats.iter().all(|(_, t)| h.settlements.iter().any(|s| s.tile == *t))));
    }

    #[test]
    fn a_region_keeps_the_worlds_laws_towns_and_rivers() {
        for seed in 1..4 {
            let (w, h) = lived_in(seed);
            for s in h.settlements.iter().step_by(7) {
                let (r, lived) = region(&w, Some(&h), at(s.tile as usize));
                let lived = lived.expect("it has a history");
                check(&r, &lived);
                let here = lived.settlements.iter().find(|x| x.name == s.name).expect("the town in its middle");
                assert_eq!((here.founded, &here.people), (s.founded, &s.people));
                // Whoever held the town in the world holds it here.
                let owner = |h: &History, t: u32| {
                    h.territory
                        .iter()
                        .rfind(|c| c.tile == t)
                        .filter(|c| c.realm > 0)
                        .map(|c| h.realms[c.realm as usize - 1].name.clone())
                };
                assert_eq!(owner(&lived, here.tile), owner(&h, s.tile), "{}", s.name);
                if w.river[s.tile as usize] > 0 {
                    assert!(r.rivers.iter().any(|x| x.name == w.rivers[w.river[s.tile as usize] as usize - 1].name));
                }
            }
        }
    }

    #[test]
    fn regions_that_overlap_agree_and_a_region_has_regions() {
        let (w, h) = lived_in(2);
        let mid = h.settlements[3].tile as usize;
        let (a, ha) = region(&w, Some(&h), at(mid));
        let (b, hb) = region(&w, Some(&h), at(mid + 2));
        let place = |w: &World, t: usize| {
            let (x, y) = w.grid.center(t);
            (((w.at_km.0 + x * w.tile_km) * 100.0).round() as i64, ((w.at_km.1 + y * w.tile_km) * 100.0).round() as i64)
        };
        let theirs: HashMap<_, usize> = (0..b.grid.len()).map(|t| (place(&b, t), t)).collect();
        let mut both = 0;
        for t in 0..a.grid.len() {
            let Some(u) = theirs.get(&place(&a, t)) else { continue };
            both += 1;
            assert_eq!((a.biome[t], a.temperature[t]), (b.biome[*u], b.temperature[*u]));
            assert_eq!(a.elevation[t], b.elevation[*u], "height at {t}");
        }
        assert!(both > 2000, "{both} tiles in both");
        let towns = |w: &World, h: &Option<History>| -> HashMap<String, (i64, i64)> {
            h.iter().flat_map(|h| &h.settlements).map(|s| (s.name.clone(), place(w, s.tile as usize))).collect()
        };
        let (ta, tb) = (towns(&a, &ha), towns(&b, &hb));
        let moved: Vec<_> =
            ta.iter().filter(|(n, at)| tb.get(*n).is_some_and(|b| b != *at)).map(|(n, at)| (n, at, tb[n])).collect();
        assert!(moved.is_empty(), "{moved:?} of {}", ta.len());

        let (ha, town) = (ha.expect("lived in"), 0);
        let spot = ha.settlements[town].tile as usize;
        let (deep, hd) = region(&a, Some(&ha), at(spot));
        check(&deep, &hd.expect("lived in"));
        assert!((deep.tile_km - a.tile_km / 9.0).abs() < 1e-9);
    }

    #[test]
    fn one_at_the_edge_or_wider_than_the_world_still_holds() {
        let (w, h) = lived_in(3);
        for tile in [0, 59, 60 * 40 - 1, 60 * 20] {
            for across in [1.0, 8.0, 90.0] {
                let (r, lived) = region(&w, Some(&h), Window::country(tile, across, 40));
                assert_eq!(r.biome.len(), 1200);
                check(&r, &lived.expect("it has a history"));
            }
        }
    }

    #[test]
    #[ignore = "a timing, run by hand"]
    fn how_long_a_region_takes() {
        let (w, h) = lived_in(2);
        let t = std::time::Instant::now();
        for s in h.settlements.iter().take(20) {
            region(&w, Some(&h), at(s.tile as usize));
        }
        println!("{:?} a region", t.elapsed() / 20);
    }
}
