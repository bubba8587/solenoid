//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The ground a world stands on: a land shape cut at sea level, worn by water, painted over, then drained into lakes and
//! rivers. `make` runs every step in order.

use super::chance::{noise, ridge, Dice};
use super::climate;
use super::hex::{Grid, ROW};
use super::names::{Kind, Namer, Renames, PEOPLES};
use super::{Landmass, River, World, BIOMES, COAST, LAKE, NONE, OCEAN};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Continents,
    Pangaea,
    Archipelago,
    Island,
    InlandSea,
    Shattered,
}

impl Shape {
    pub fn named(s: &str) -> Shape {
        match s {
            "pangaea" => Shape::Pangaea,
            "archipelago" => Shape::Archipelago,
            "island" => Shape::Island,
            "inlandsea" => Shape::InlandSea,
            "shattered" => Shape::Shattered,
            _ => Shape::Continents,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Making {
    pub seed: u32,
    pub grid: Grid,
    pub tile_km: f64,
    pub shape: Shape,
    /// The share of tiles above the sea before anything is painted.
    pub land: f64,
    /// Latitudes of the top and bottom rows, in degrees, north positive.
    pub north: f64,
    pub south: f64,
    /// Added everywhere, °C.
    pub warmth: f64,
    /// A multiple of the ordinary rainfall.
    pub wetness: f64,
    /// The author's names for rivers and landmasses, by the names they are made with.
    pub names: Renames,
}

/// A tile painted by hand: meters added to the height it was made with, a biome to have whatever the climate says, or both.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Paint {
    pub tile: usize,
    pub raise: f64,
    pub biome: Option<u8>,
}

const HIGHEST: f64 = 4600.0;
const DEEPEST: f64 = 5200.0;
/// A hollow at least this deep fills into a lake; a shallower one silts up.
const LAKE_DEPTH: f64 = 110.0;
/// Below this much rain a hollow is a salt flat, unless it was dug under the sea.
const LAKE_RAIN: f64 = 420.0;
/// The share of the rain that reaches a river.
const RUNOFF: f64 = 0.35;
const SECONDS: f64 = 31_557_600.0;

pub fn make(m: &Making, paint: &[Paint]) -> World {
    let mut height = heights(m);
    for _ in 0..5 {
        wear(m.grid, &mut height);
    }
    for p in paint {
        height[p.tile] += p.raise;
    }
    let sea = seas(m.grid, &height);
    let temperature = climate::temperature(m, &height, &sea);
    let rainfall = climate::rainfall(m, &height, &sea);
    // Ground a brush put under water is a lake however shallow: whoever painted it meant water.
    let mut dug = vec![false; m.grid.len()];
    for p in paint.iter().filter(|p| p.raise < 0.0) {
        dug[p.tile] = height[p.tile] <= 0.0;
    }
    let water = drain(m, &mut height, &sea, &rainfall, &dug);

    let n = m.grid.len();
    let mut w = World {
        seed: m.seed,
        grid: m.grid,
        tile_km: m.tile_km,
        elevation: height,
        temperature,
        rainfall,
        biome: vec![OCEAN; n],
        flow: water.flow,
        down: water.down,
        river: vec![0; n],
        land: vec![0; n],
        feeds: vec![0.0; n],
        rivers: Vec::new(),
        lands: Vec::new(),
        known: Vec::new(),
    };
    for (t, is_sea) in sea.iter().enumerate() {
        w.biome[t] = if *is_sea {
            if m.grid.around(t).any(|b| !sea[b]) {
                COAST
            } else {
                OCEAN
            }
        } else if water.lake[t] {
            LAKE
        } else {
            climate::biome(&w, t)
        };
    }
    for p in paint {
        let b = p.biome.unwrap_or(0);
        if b > LAKE && usize::from(b) < BIOMES.len() && !w.is_water(p.tile) {
            w.biome[p.tile] = b;
        }
    }
    let mut namer = Namer::new(m.seed, "places").renaming(&m.names);
    for (i, body) in number_lands(&mut w).iter().enumerate() {
        if body.len() >= 4 {
            w.lands[i].name = namer.name(people_at(&w, body[0]), Kind::Realm);
        }
    }
    rivers(&mut w, &mut namer);
    for t in 0..n {
        w.feeds[t] = feeds(&w, t);
    }
    // As a table shows them, so a world read back from its table is the world that was made.
    let tidy = |xs: &mut [f64], per: f64| xs.iter_mut().for_each(|x| *x = rounded(*x, per));
    tidy(&mut w.elevation, 1.0);
    tidy(&mut w.temperature, 10.0);
    tidy(&mut w.rainfall, 1.0);
    tidy(&mut w.flow, 10.0);
    for r in &mut w.rivers {
        r.flow = rounded(r.flow, 10.0);
    }
    w
}

/// To a step of one in `per`; what would be nothing at that step keeps two figures, so a stream on a small map still flows.
pub fn rounded(x: f64, per: f64) -> f64 {
    let r = (x * per).round() / per;
    if r != 0.0 || x.abs() < 1e-9 {
        return r;
    }
    let fine = libm::pow(10.0, 1.0 - libm::log10(x.abs()).floor());
    (x * fine).round() / fine
}

/// One lump of land in a shape: where it is, in shares of the map, how far it reaches, and how high it stands.
struct Lump {
    x: f64,
    y: f64,
    rx: f64,
    ry: f64,
    high: f64,
}

fn lumps(shape: Shape, d: &mut Dice) -> Vec<Lump> {
    let mut out = Vec::new();
    let mut add = |x: f64, y: f64, rx: f64, ry: f64, high: f64| out.push(Lump { x, y, rx, ry, high });
    match shape {
        Shape::Continents => {
            // Two large lands to either side, one often split north and south, and a few islands between.
            let lean = d.between(-0.08, 0.08);
            add(d.between(0.22, 0.3), 0.45 + lean, d.between(0.2, 0.27), d.between(0.34, 0.46), 1.0);
            let (x, split) = (d.between(0.7, 0.78), d.chance(0.5));
            if split {
                add(x, d.between(0.24, 0.32), 0.2, 0.24, 1.0);
                add(x + d.between(-0.08, 0.08), d.between(0.7, 0.78), 0.17, 0.22, 0.95);
            } else {
                add(x, 0.52 - lean, d.between(0.18, 0.25), d.between(0.34, 0.44), 1.0);
            }
            for _ in 0..3 {
                add(d.between(0.42, 0.58), d.between(0.12, 0.88), 0.06, 0.09, 0.75);
            }
        }
        Shape::Pangaea => {
            add(0.5, 0.5, 0.36, 0.42, 1.0);
            for _ in 0..4 {
                add(d.between(0.25, 0.75), d.between(0.25, 0.75), 0.2, 0.24, 0.9);
            }
        }
        Shape::Archipelago => {
            for _ in 0..30 {
                let r = d.between(0.03, 0.09);
                add(d.between(0.1, 0.9), d.between(0.12, 0.88), r, r * 1.35, d.between(0.7, 1.0));
            }
        }
        Shape::Island => {
            add(0.5, 0.5, 0.3, 0.36, 1.1);
            for _ in 0..3 {
                add(d.between(0.35, 0.65), d.between(0.32, 0.68), 0.16, 0.2, 1.0);
            }
        }
        Shape::InlandSea | Shape::Shattered => {}
    }
    out
}

/// The land shape before water: lumps with frayed edges, hills everywhere, and mountain chains that follow ridges rather
/// than sit on the middle of the land; then cut so that `land` of the tiles stand above 0.
fn heights(m: &Making) -> Vec<f64> {
    let g = m.grid;
    let mut dice = Dice::of(m.seed, "land");
    let lumps = lumps(m.shape, &mut dice);
    let s = dice.below(1 << 30) as u32;
    let (wide, tall) = (g.cols as f64, g.rows as f64 * ROW);
    // Features keep their size in shares of the map's short side, so a bigger map shows the same world in more detail.
    let short = wide.min(tall).max(1.0);
    let mut raw = Vec::with_capacity(g.len());
    let mut peaks = Vec::with_capacity(g.len());
    for t in 0..g.len() {
        let (cx, cy) = g.center(t);
        let (x, y) = (cx / short * 3.0, cy / short * 3.0);
        let fray = (noise(s, x * 1.3, y * 1.3, 4) * 0.16, noise(s ^ 77, x * 1.3, y * 1.3, 4) * 0.16);
        let (u, v) = (cx / wide + fray.0, cy / tall + fray.1);
        let edge = (cx.min(wide - cx) / short).min(cy.min(tall - cy) / short).max(0.0);
        let base = match m.shape {
            Shape::InlandSea => {
                let (dx, dy) = ((u - 0.5) / 0.46, (v - 0.5) / 0.44);
                (dx * dx + dy * dy).sqrt().min(1.6) * 0.9 - 0.4
            }
            Shape::Shattered => 0.35 + noise(s ^ 5, x * 0.9, y * 0.9, 3) * 0.9,
            _ => lumps.iter().fold(0.0_f64, |best, l| {
                let (dx, dy) = ((u - l.x) / l.rx, (v - l.y) / l.ry);
                best.max(l.high * (1.0 - (dx * dx + dy * dy) * 0.5))
            }),
        };
        // The sea closes round the map, but for an inland one.
        let rim = if m.shape == Shape::InlandSea { 0.0 } else { (1.0 - edge / 0.12).max(0.0) };
        let hills = noise(s ^ 31, x * 2.2, y * 2.2, 5);
        let chain = ridge(s ^ 13, x * 0.75, y * 0.75, 3);
        let where_high = (0.5 + noise(s ^ 99, x * 0.5, y * 0.5, 2) * 1.6).clamp(0.0, 1.0);
        let chain = chain * chain * chain * where_high;
        let rough = if m.shape == Shape::Archipelago { noise(s ^ 41, x * 3.4, y * 3.4, 3) * 0.75 } else { 0.0 };
        raw.push(base + rough + hills * 0.42 + chain * 0.35 - rim * rim * 1.6);
        peaks.push(chain);
    }
    let mut order = raw.clone();
    order.sort_by(f64::total_cmp);
    let (low, high) = (order[0], order[order.len() - 1]);
    let cut = ((1.0 - m.land) * order.len() as f64) as usize;
    let sea = order[cut.min(order.len() - 1)];
    raw.iter()
        .zip(&peaks)
        .map(|(h, chain)| {
            if *h >= sea {
                let up = (h - sea) / (high - sea).max(1e-9);
                (HIGHEST * (0.10 * up + 0.24 * up * up + 0.66 * chain * up.sqrt())).max(1.0)
            } else {
                let deep = (sea - h) / (sea - low).max(1e-9);
                -(DEEPEST * (0.06 * deep + 0.94 * deep * deep)).max(1.0)
            }
        })
        .collect()
}

/// One season of a million years: each land tile drops toward the way its water leaves, more where more water passes, so
/// valleys deepen into one another, and slopes slump a little toward their neighbors.
fn wear(g: Grid, height: &mut [f64]) {
    let (down, order) = downhill(g, height, |t| height[t] <= 0.0, 0.5).into_parts();
    let mut water = vec![1.0_f64; g.len()];
    for t in order.iter().rev().map(|t| *t as usize) {
        if down[t] != NONE {
            water[down[t] as usize] += water[t];
        }
    }
    let before = height.to_vec();
    for t in 0..g.len() {
        if before[t] <= 0.0 {
            continue;
        }
        let d = down[t];
        if d != NONE {
            let fall = (before[t] - before[d as usize].max(0.0)).max(0.0);
            let cut = (0.06 * water[t].sqrt()).min(0.5);
            height[t] -= fall * cut;
        }
        let (mut sum, mut n) = (0.0, 0.0);
        for b in g.around(t).filter(|b| before[*b] > 0.0) {
            sum += before[b];
            n += 1.0;
        }
        if n > 0.0 {
            height[t] += (sum / n - before[t]) * 0.12;
        }
        height[t] = height[t].max(1.0);
    }
}

/// The tiles under the sea: below 0 and joined to the map's edge, or a body too large to be a lake.
fn seas(g: Grid, height: &[f64]) -> Vec<bool> {
    let mut sea = vec![false; g.len()];
    let mut seen = vec![false; g.len()];
    let large = (g.len() / 60).max(12);
    for start in 0..g.len() {
        if seen[start] || height[start] > 0.0 {
            continue;
        }
        let mut body = vec![start];
        seen[start] = true;
        let (mut i, mut open) = (0, false);
        while i < body.len() {
            let t = body[i];
            open |= g.on_edge(t);
            for b in g.around(t) {
                if !seen[b] && height[b] <= 0.0 {
                    seen[b] = true;
                    body.push(b);
                }
            }
            i += 1;
        }
        if open || body.len() >= large {
            for t in body {
                sea[t] = true;
            }
        }
    }
    sea
}

/// Where every tile's water goes, and the tiles in the order the sea would climb them, so each comes after the one it runs to.
struct Downhill {
    down: Vec<u32>,
    order: Vec<u32>,
    /// The height water stands at: the ground, or the rim of the hollow the tile is in.
    level: Vec<f64>,
}

impl Downhill {
    fn into_parts(self) -> (Vec<u32>, Vec<u32>) {
        (self.down, self.order)
    }
}

/// Floods upward from every outlet, lowest first, raising each hollow to its rim and a hair more a tile, so that all land
/// drains with no loop. With no outlet at all the map's edge is one.
fn downhill(g: Grid, height: &[f64], outlet: impl Fn(usize) -> bool, hair: f64) -> Downhill {
    let n = g.len();
    let mut level = height.to_vec();
    let mut down = vec![NONE; n];
    let mut order = Vec::with_capacity(n);
    let mut done = vec![false; n];
    let mut heap = BinaryHeap::new();
    // Heights as whole millimeters: they order as the numbers do, and a tie goes to the lower tile number.
    let key = |h: f64| (h * 1000.0) as i64;
    let any = (0..n).any(&outlet);
    for t in 0..n {
        if if any { outlet(t) } else { g.on_edge(t) } {
            done[t] = true;
            heap.push(Reverse((key(level[t]), t)));
        }
    }
    while let Some(Reverse((_, t))) = heap.pop() {
        order.push(t as u32);
        for b in g.around(t) {
            if !done[b] {
                done[b] = true;
                level[b] = height[b].max(level[t] + hair);
                heap.push(Reverse((key(level[b]), b)));
            }
        }
    }
    let mut rank = vec![0u32; n];
    for (i, t) in order.iter().enumerate() {
        rank[*t as usize] = i as u32;
    }
    // Down the steepest way among the tiles the flood reached first.
    for t in 0..n {
        if if any { outlet(t) } else { g.on_edge(t) } {
            continue;
        }
        let steepest = g.around(t).filter(|b| rank[*b] < rank[t]).min_by(|a, b| level[*a].total_cmp(&level[*b]));
        down[t] = steepest.map_or(NONE, |b| b as u32);
    }
    Downhill { down, order, level }
}

struct Water {
    down: Vec<u32>,
    flow: Vec<f64>,
    lake: Vec<bool>,
}

/// Fills the deep hollows into lakes, levels the shallow ones, and sends the rain down to the sea.
fn drain(m: &Making, height: &mut [f64], sea: &[bool], rain: &[f64], dug: &[bool]) -> Water {
    let g = m.grid;
    let way = downhill(g, height, |t| sea[t], 0.02);
    let mut lake = vec![false; g.len()];
    for t in 0..g.len() {
        if sea[t] {
            continue;
        }
        let hollow = way.level[t] - height[t] > LAKE_DEPTH && (rain[t] >= LAKE_RAIN || height[t] <= 0.0);
        lake[t] = hollow || dug[t];
        height[t] = way.level[t].max(1.0);
    }
    let area = ROW * m.tile_km * m.tile_km;
    let mut flow: Vec<f64> =
        (0..g.len()).map(|t| if sea[t] { 0.0 } else { rain[t] * area * 1000.0 * RUNOFF / SECONDS }).collect();
    for t in way.order.iter().rev().map(|t| *t as usize) {
        let d = way.down[t];
        if d != NONE && !sea[d as usize] {
            flow[d as usize] += flow[t];
        }
    }
    Water { down: way.down, flow, lake }
}

/// Numbers the lands, largest first, each with its tiles. A lake is part of the land round it, and has no number.
pub fn number_lands(w: &mut World) -> Vec<Vec<usize>> {
    let g = w.grid;
    let mut found: Vec<Vec<usize>> = Vec::new();
    let mut seen = vec![false; g.len()];
    for start in 0..g.len() {
        if seen[start] || w.is_sea(start) {
            continue;
        }
        let mut body = vec![start];
        seen[start] = true;
        let mut i = 0;
        while i < body.len() {
            for b in g.around(body[i]) {
                if !seen[b] && !w.is_sea(b) {
                    seen[b] = true;
                    body.push(b);
                }
            }
            i += 1;
        }
        found.push(body);
    }
    found.sort_by_key(|b| (Reverse(b.len()), b[0]));
    w.lands.clear();
    for (i, body) in found.iter().enumerate() {
        for &t in body {
            if !w.is_water(t) {
                w.land[t] = i as u32 + 1;
            }
        }
        w.lands.push(Landmass { name: String::new(), tiles: body.len() });
    }
    found
}

/// The people whose names a place takes, one sound to a broad region, wherever history later puts them.
pub fn people_at(w: &World, tile: usize) -> usize {
    let (x, y) = w.grid.center(tile);
    let short = (w.grid.cols as f64).min(w.grid.rows as f64 * ROW).max(1.0);
    // The nearest of a loose lattice of homelands.
    let (gx, gy) = (x / short * 2.6, y / short * 2.6);
    let mut best = (f64::INFINITY, 0);
    for iy in -1..=1 {
        for ix in -1..=1 {
            let (cx, cy) = (gx.floor() + f64::from(ix), gy.floor() + f64::from(iy));
            let id = (cx as i64 * 7349 + cy as i64 * 9151 + i64::from(w.seed)) as u32;
            let mut d = Dice::of(id, "homeland");
            let (hx, hy) = (cx + d.roll(), cy + d.roll());
            let far = (hx - gx) * (hx - gx) + (hy - gy) * (hy - gy);
            if far < best.0 {
                best = (far, d.below(PEOPLES));
            }
        }
    }
    best.1
}

/// Traces the rivers up from their mouths: the main stem takes the larger branch at every fork, and each branch left over
/// is a river of its own. Lakes are run through.
fn rivers(w: &mut World, namer: &mut Namer) {
    let g = w.grid;
    // A tile carries a river once about seven tiles of ordinary rain (800 mm) drain through it, whatever the tile's size.
    let least = 7.0 * 800.0 * w.tile_area() * 1000.0 * RUNOFF / SECONDS;
    let runs = |w: &World, t: usize| !w.is_sea(t) && w.flow[t] >= least;
    let mut feeders: Vec<Vec<u32>> = vec![Vec::new(); g.len()];
    let mut mouths: VecDeque<usize> = VecDeque::new();
    let mut ends = Vec::new();
    for t in 0..g.len() {
        if !runs(w, t) {
            continue;
        }
        let d = w.down[t];
        if d == NONE || w.is_sea(d as usize) {
            ends.push(t);
        } else {
            feeders[d as usize].push(t as u32);
        }
    }
    ends.sort_by(|a, b| w.flow[*b].total_cmp(&w.flow[*a]).then(a.cmp(b)));
    mouths.extend(ends);
    while let Some(mouth) = mouths.pop_front() {
        let mut path = vec![mouth as u32];
        let mut t = mouth;
        loop {
            let mut up = std::mem::take(&mut feeders[t]);
            up.sort_by(|a, b| w.flow[*b as usize].total_cmp(&w.flow[*a as usize]).then(a.cmp(b)));
            let Some((main, rest)) = up.split_first() else { break };
            mouths.extend(rest.iter().map(|b| *b as usize));
            t = *main as usize;
            path.push(*main);
        }
        // A stream too short to follow is left unnumbered: the flow is still in its tiles.
        if path.len() < 3 {
            continue;
        }
        path.reverse();
        let id = w.rivers.len() as u32 + 1;
        for p in &path {
            w.river[*p as usize] = id;
        }
        let name = namer.name(people_at(w, mouth), Kind::River);
        w.rivers.push(River { name, flow: w.flow[mouth], path });
    }
}

/// How many people the tile feeds: its biome, less where it is steep, more on a river, a lake or the sea.
fn feeds(w: &World, t: usize) -> f64 {
    if w.is_water(t) {
        return 0.0;
    }
    let b = &BIOMES[usize::from(w.biome[t])];
    let g = w.grid;
    let (mut lake, mut sea, mut rise) = (false, false, 0.0_f64);
    for n in g.around(t) {
        lake |= w.biome[n] == LAKE;
        sea |= w.is_sea(n);
        if !w.is_water(n) {
            rise = rise.max((w.elevation[n] - w.elevation[t]).abs());
        }
    }
    let level = 1.0 - (rise / 1800.0).min(0.7);
    let river = if w.river[t] > 0 { 1.45 } else { 1.0 };
    // A river through dry land makes a garden of it.
    let garden = if w.river[t] > 0 && b.feeds < 8.0 && w.temperature[t] > 6.0 { 12.0 } else { b.feeds };
    let shore = if sea || lake { 1.2 } else { 1.0 };
    let warm = (0.55 + w.temperature[t] / 26.0).clamp(0.3, 1.1);
    (garden * level * river * shore * warm * w.tile_area()).round()
}

#[cfg(test)]
mod tests {
    use super::super::*;
    use super::*;

    pub fn making(seed: u32, shape: Shape, cols: usize, rows: usize) -> Making {
        Making {
            seed,
            grid: Grid { cols, rows },
            tile_km: 30.0,
            shape,
            land: 0.35,
            north: 65.0,
            south: 5.0,
            warmth: 0.0,
            wetness: 1.0,
            names: Default::default(),
        }
    }

    const ALL: [Shape; 6] =
        [Shape::Continents, Shape::Pangaea, Shape::Archipelago, Shape::Island, Shape::InlandSea, Shape::Shattered];

    fn check(w: &World) {
        for t in 0..w.grid.len() {
            assert_eq!(w.is_sea(t), w.down[t] == NONE || (w.land[t] == 0 && w.biome[t] != LAKE), "tile {t}");
            if w.is_sea(t) {
                assert!(w.elevation[t] <= 0.0 && w.flow[t] == 0.0 && w.feeds[t] == 0.0);
                continue;
            }
            // All water reaches the sea, never uphill.
            let (mut at, mut steps) = (t, 0);
            while !w.is_sea(at) {
                let d = w.down[at] as usize;
                assert!(w.grid.around(at).any(|b| b == d));
                assert!(w.is_sea(d) || w.elevation[d] <= w.elevation[at], "uphill at {at}");
                assert!(w.is_sea(d) || w.flow[d] >= w.flow[at]);
                at = d;
                steps += 1;
                assert!(steps <= w.grid.len(), "a loop from {t}");
            }
        }
        for (i, r) in w.rivers.iter().enumerate() {
            assert!(r.path.windows(2).all(|p| w.down[p[0] as usize] == p[1]));
            assert!(r.path.iter().all(|t| w.river[*t as usize] == i as u32 + 1));
        }
    }

    #[test]
    fn every_shape_has_its_land_and_all_its_water_runs_to_the_sea() {
        for shape in ALL {
            for seed in [1, 2, 99] {
                let w = make(&making(seed, shape, 90, 60), &[]);
                check(&w);
                let land = (0..w.grid.len()).filter(|t| !w.is_sea(*t)).count() as f64 / w.grid.len() as f64;
                assert!((land - 0.35).abs() < 0.03, "{shape:?} {seed}: {land}");
                assert!(!w.rivers.is_empty(), "{shape:?} {seed} has no river");
            }
        }
    }

    #[test]
    fn a_seed_is_a_world() {
        let of = |s| make(&making(s, Shape::Continents, 60, 40), &[]);
        assert_eq!(of(5), of(5));
        assert_ne!(of(5).elevation, of(6).elevation);
    }

    #[test]
    fn the_smallest_maps_and_the_driest_and_fullest_hold() {
        for (cols, rows) in [(4, 4), (1, 9), (200, 5)] {
            for land in [0.0, 0.05, 1.0] {
                let mut m = making(3, Shape::Pangaea, cols, rows);
                m.land = land;
                let w = make(&m, &[]);
                assert_eq!(w.biome.len(), cols * rows);
            }
        }
    }

    #[test]
    fn paint_moves_the_ground_and_the_water_answers() {
        let m = making(4, Shape::Continents, 60, 40);
        let bare = make(&m, &[]);
        let inland = (0..bare.grid.len())
            .find(|t| bare.grid.within(*t, 3).iter().all(|b| !bare.is_water(*b)) && !bare.grid.on_edge(*t))
            .expect("some inland tile");
        let pit = |t: usize| Paint { tile: t, raise: -(bare.elevation[t] + 300.0), biome: None };
        let w = make(&m, &[pit(inland)]);
        check(&w);
        assert_eq!(w.biome[inland], LAKE);
        let ocean = (0..bare.grid.len()).find(|t| bare.biome[*t] == OCEAN).expect("some ocean");
        let w = make(
            &m,
            &[
                Paint { tile: ocean, raise: 200.0 - bare.elevation[ocean], biome: Some(DESERT) },
                Paint { tile: inland, raise: 0.0, biome: Some(JUNGLE) },
            ],
        );
        check(&w);
        assert_eq!((w.biome[ocean], w.biome[inland]), (DESERT, JUNGLE));
    }

    /// `cargo test --release --lib world::land -- --ignored --nocapture`: a look at the land, and what it costs.
    #[test]
    #[ignore]
    fn look() {
        for shape in ALL {
            let w = make(&making(7, shape, 110, 60), &[]);
            println!("{shape:?}: {} rivers, {} lands", w.rivers.len(), w.lands.len());
            for r in (0..w.grid.rows).step_by(2) {
                let line: String = (0..w.grid.cols)
                    .map(|c| {
                        let t = r * w.grid.cols + c;
                        if w.river[t] > 0 && w.biome[t] != LAKE {
                            '~'
                        } else {
                            b" .oITtgfRsJd-wM"[usize::from(w.biome[t])] as char
                        }
                    })
                    .collect();
                println!("{line}");
            }
            let mut count = [0; 15];
            (0..w.grid.len()).for_each(|t| count[usize::from(w.biome[t])] += 1);
            println!("{:?}", BIOMES.iter().zip(count).map(|(b, n)| format!("{} {n}", b.name)).collect::<Vec<_>>());
            println!("feeds {:.1}M", w.feeds.iter().sum::<f64>() / 1e6);
            println!(
                "{:?}",
                w.rivers.iter().take(8).map(|r| (&r.name, r.path.len(), r.flow as u32)).collect::<Vec<_>>()
            );
        }
        for (c, r) in [(120, 80), (300, 200)] {
            let t = std::time::Instant::now();
            let w = make(&making(7, Shape::Continents, c, r), &[]);
            println!("{c}x{r}: {:?}, {} rivers", t.elapsed(), w.rivers.len());
        }
    }
}
