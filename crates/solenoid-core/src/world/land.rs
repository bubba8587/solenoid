//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The ground a world stands on: a land shape cut at sea level, worn by water, painted over, then drained into lakes and
//! rivers. `make` runs every step in order.

use super::chance::{noise, Dice};
use super::climate;
use super::goods;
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
    /// A picture of the land, in place of a shape.
    pub relief: Option<Relief>,
}

/// A picture the land is made from, light where it is high: a heightmap, or a coast drawn in two shades.
#[derive(Clone, Debug, PartialEq)]
pub struct Relief {
    pub wide: usize,
    pub tall: usize,
    /// A row after another, 0 black to 255 white.
    pub gray: Vec<u8>,
}

impl Relief {
    /// `200x120|` and a byte a pixel, or `None` where it isn't one.
    pub fn read(size: &str, gray: Vec<u8>) -> Option<Relief> {
        let (w, h) = size.split_once('x')?;
        let (wide, tall) = (w.parse().ok()?, h.parse().ok()?);
        (wide > 1 && tall > 1 && gray.len() == wide * tall).then_some(Relief { wide, tall, gray })
    }

    /// The gray under a tile: every pixel its hex covers, or between the nearest where they are larger than it.
    fn under(&self, g: Grid, t: usize) -> f64 {
        let (cx, cy) = g.center(t);
        // The first and last tiles' middles stand half a tile in from the edge.
        let (u, v) = ((cx + 0.5) / (g.cols as f64 + 0.5), (cy + 0.5 * ROW) / (g.rows as f64 * ROW));
        // A map of another shape has the picture whole in its middle and the sea round it, and never stretched.
        let shape = (g.cols as f64 + 0.5) / (g.rows as f64 * ROW) / (self.wide as f64 / self.tall as f64);
        let (su, sv) = if (shape - 1.0).abs() < 0.04 { (1.0, 1.0) } else { (shape.max(1.0), (1.0 / shape).max(1.0)) };
        let (u, v) = ((u - 0.5) * su + 0.5, (v - 0.5) * sv + 0.5);
        if !(0.0..=1.0).contains(&u) || !(0.0..=1.0).contains(&v) {
            return f64::from(self.gray.iter().copied().min().unwrap_or(0));
        }
        let (x, y) = (u * self.wide as f64 - 0.5, v * self.tall as f64 - 0.5);
        let reach = |pixels: usize, tiles: f64| (pixels as f64 / tiles * 0.5).max(1.0);
        let (rx, ry) = (reach(self.wide, g.cols as f64 / su), reach(self.tall, g.rows as f64 * ROW / sv));
        let span = |at: f64, r: f64, most: usize| {
            let low = (at - r).ceil().max(0.0) as usize;
            low.min(most - 1)..=((at + r).floor().max(0.0) as usize).min(most - 1)
        };
        let (mut sum, mut all) = (0.0, 0.0);
        for py in span(y, ry, self.tall) {
            for px in span(x, rx, self.wide) {
                let near = (1.0 - (px as f64 - x).abs() / rx).max(0.0) * (1.0 - (py as f64 - y).abs() / ry).max(0.0);
                sum += near * f64::from(self.gray[py * self.wide + px]);
                all += near;
            }
        }
        if all > 0.0 {
            sum / all
        } else {
            let (px, py) = (x.round().max(0.0) as usize, y.round().max(0.0) as usize);
            f64::from(self.gray[py.min(self.tall - 1) * self.wide + px.min(self.wide - 1)])
        }
    }

    /// Whether it is drawn in two shades, a coast and nothing about heights, and if so whether the light one is land: the sea is
    /// what runs round the edge.
    fn drawn(&self) -> Option<bool> {
        let n = self.gray.len();
        let (dark, light) = (|p: &&u8| **p < 48, |p: &&u8| **p > 207);
        let ends = self.gray.iter().filter(dark).count() + self.gray.iter().filter(light).count();
        let both = self.gray.iter().any(|p| *p < 48) && self.gray.iter().any(|p| *p > 207);
        // A heightmap over a flat black sea has every shade above it.
        let shades = self.gray.iter().copied().collect::<std::collections::BTreeSet<u8>>().len();
        if !both || (ends * 100 < n * 96 && shades > 4) {
            return None;
        }
        let edge = |i: usize| {
            let (x, y) = (i % self.wide, i / self.wide);
            x == 0 || y == 0 || x == self.wide - 1 || y == self.tall - 1
        };
        let rim: Vec<u8> = (0..n).filter(|i| edge(*i)).map(|i| self.gray[i]).collect();
        Some(rim.iter().filter(|p| **p > 127).count() * 2 <= rim.len())
    }

    /// The shade the sea comes up to: the flat dark of a heightmap that has one, or else what leaves `land` of the tiles dry.
    fn sea(&self, under: &[f64], land: f64) -> f64 {
        let low = self.gray.iter().copied().min().unwrap_or(0);
        let flat = self.gray.iter().filter(|p| **p <= low.saturating_add(1)).count();
        if flat * 100 >= self.gray.len() * 8 {
            return f64::from(low) + 1.5;
        }
        let mut order = under.to_vec();
        order.sort_unstable_by(f64::total_cmp);
        order[(((1.0 - land) * order.len() as f64) as usize).min(order.len() - 1)]
    }
}

/// How many tiles each is from the nearest that `is` says, 0 there.
fn steps_from(g: Grid, is: impl Fn(usize) -> bool) -> Vec<u32> {
    let mut far = vec![u32::MAX; g.len()];
    let mut next: VecDeque<usize> = (0..g.len()).filter(|t| is(*t)).collect();
    next.iter().for_each(|t| far[*t] = 0);
    while let Some(t) = next.pop_front() {
        for b in g.around(t) {
            if far[b] == u32::MAX {
                far[b] = far[t] + 1;
                next.push_back(b);
            }
        }
    }
    far
}

/// Depths off a coast that says nothing of them, by how far out they are.
fn deepen(g: Grid, height: &mut [f64], dry: &[bool]) {
    let out = steps_from(g, |t| dry[t]);
    for t in (0..g.len()).filter(|t| !dry[*t]) {
        let deep = (f64::from(out[t].min(10_000)) / (short_side(g) * 0.22)).min(1.0);
        height[t] = -(DEEPEST * (0.06 * deep + 0.94 * deep * deep)).max(1.0);
    }
}

/// A tile painted by hand: meters added to the height it was made with, a biome to have whatever the climate says, or both.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Paint {
    pub tile: usize,
    pub raise: f64,
    pub biome: Option<u8>,
}

const HIGHEST: f64 = 4600.0;
/// What one tile in 200 of the land stands above.
const HIGH: f64 = 3400.0;
/// Bays and headlands along the map's short side, at their largest.
const COAST_BUMPS: f64 = 3.6;
/// How fast land rises in an age of `wear`, and how fast a tile's own water cuts it.
const RISE: f64 = 100.0;
const CUT: f64 = 0.35;
const AGES: usize = 8;
const DEEPEST: f64 = 5200.0;
/// How high the folds are that a heightmap is too coarse to show, in meters.
const FOLDS: f64 = 190.0;
/// A hollow at least this deep fills into a lake; a shallower one silts up.
const LAKE_DEPTH: f64 = 110.0;
/// Below this much rain a hollow is a salt flat, unless it was dug under the sea.
const LAKE_RAIN: f64 = 420.0;
/// The share of the rain that reaches a river.
pub(super) const RUNOFF: f64 = 0.35;
pub(super) const SECONDS: f64 = 31_557_600.0;

pub fn make(m: &Making, paint: &[Paint]) -> World {
    let (mut height, lift) = heights(m);
    let surveyed = m.relief.as_ref().filter(|r| r.drawn().is_none()).map(|r| survey(m, r));
    let given = surveyed.is_some();
    if let Some(measured) = surveyed {
        height = measured;
    }
    let mut dice = Dice::of(m.seed, "stone");
    let soft: Vec<f64> = height.iter().map(|_| dice.between(0.6, 1.4)).collect();
    // Heights that were given are as they are: only a land of our own is worn by its rivers.
    for _ in 0..if given { 0 } else { AGES } {
        wear(m.grid, &mut height, &lift, &soft);
    }
    if !given {
        settle(m, &mut height);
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
        at_km: (0.0, 0.0),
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
        goods: Vec::new(),
        town: String::new(),
        part: false,
        walls: Vec::new(),
        plan: None,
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
    w.goods = goods::goods(&w);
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

/// Noise from about -1 to 1 with no grain to it: each layer is twice as fine as the one before, `keep` times as strong and
/// turned against it, so no coast or ridge runs along the lattice.
fn grainless(seed: u32, x: f64, y: f64, layers: u32, keep: f64) -> f64 {
    let (mut x, mut y, mut sum, mut most, mut strength) = (x, y, 0.0, 0.0, 1.0);
    for i in 0..layers {
        sum += strength * noise(seed.wrapping_add(i * 7919), x, y, 1);
        most += strength;
        strength *= keep;
        (x, y) = (1.6 * x - 1.2 * y + 5.3, 1.2 * x + 1.6 * y - 9.1);
    }
    sum / most
}

/// The heights a picture gives, its lightest the highest there are.
fn survey(m: &Making, r: &Relief) -> Vec<f64> {
    let g = m.grid;
    let under: Vec<f64> = (0..g.len()).map(|t| r.under(g, t)).collect();
    let sea = r.sea(&under, m.land);
    let top = under.iter().copied().fold(sea + 1.0, f64::max);
    let mut dice = Dice::of(m.seed, "relief");
    let dry: Vec<bool> = under.iter().map(|x| *x > sea).collect();
    // A shade is a step of many meters: where between two a tile stands is for the dice, so water finds a way down.
    let step = HIGHEST / (top - sea).max(1.0);
    // And a slope as smooth as a painted one has folds too small to have been painted, so its waters gather as they would.
    let (rough, short) = (m.seed ^ 0x3c71, short_side(g));
    let mut height: Vec<f64> = (under.iter().enumerate())
        .map(|(t, x)| {
            let (h, (cx, cy)) = ((x - sea) * step, g.center(t));
            let fold =
                grainless(rough, cx / short * 11.0, cy / short * 11.0, 4, 0.6) * FOLDS * (h / 500.0).clamp(0.15, 1.0);
            (h + fold + (dice.roll() - 0.5) * step * 0.5).clamp(1.0, HIGHEST)
        })
        .collect();
    deepen(g, &mut height, &dry);
    height
}

/// The land shape and what lifts it: lumps with coasts frayed at every size, and mountain ranges that wander, thin into
/// passes and spread foothills; cut so that `land` of the tiles stand above 0. Gives the heights before any wear and how
/// fast each tile rises.
fn heights(m: &Making) -> (Vec<f64>, Vec<f64>) {
    let g = m.grid;
    let mut dice = Dice::of(m.seed, "land");
    let lumps = lumps(m.shape, &mut dice);
    let s = dice.below(1 << 30) as u32;
    let (wide, tall) = (g.cols as f64, g.rows as f64 * ROW);
    // Features keep their size in shares of the map's short side, so a bigger map shows the same world in more detail.
    let short = short_side(g);
    // The coast is frayed down to bumps of three tiles, however many layers that takes.
    let layers = (2..9).take_while(|n| f64::from(1 << n) * COAST_BUMPS * 1.5 < short).count() as u32 + 2;
    let mut raw = Vec::with_capacity(g.len());
    let mut lift = Vec::with_capacity(g.len());
    for t in 0..g.len() {
        let (cx, cy) = g.center(t);
        let (x, y) = (cx / short * 3.0, cy / short * 3.0);
        let bend = (grainless(s, x * 1.1, y * 1.1, 3, 0.5), grainless(s ^ 77, x * 1.1, y * 1.1, 3, 0.5));
        let (u, v) = (cx / wide + bend.0 * 0.17, cy / tall + bend.1 * 0.17);
        let edge = (cx.min(wide - cx) / short).min(cy.min(tall - cy) / short).max(0.0)
            * (1.0 + 2.2 * (bend.0 - bend.1)).clamp(0.4, 1.8);
        let base = match m.shape {
            Shape::InlandSea => {
                let (dx, dy) = ((u - 0.5) / 0.46, (v - 0.5) / 0.44);
                (dx * dx + dy * dy).sqrt().min(1.6) * 0.9 - 0.4
            }
            Shape::Shattered => 0.35 + grainless(s ^ 5, x * 0.9, y * 0.9, 3, 0.5) * 0.9,
            _ => lumps.iter().fold(0.0_f64, |best, l| {
                let (dx, dy) = ((u - l.x) / l.rx, (v - l.y) / l.ry);
                best.max(l.high * (1.0 - (dx * dx + dy * dy) * 0.5))
            }),
        };
        // The sea closes round the map, but for an inland one.
        let rim = if m.shape == Shape::InlandSea { 0.0 } else { (1.0 - edge / 0.12).max(0.0) };
        // Some coasts are torn into inlets and islands and some run smooth.
        let torn = 0.62 + 0.5 * noise(s ^ 53, x * 0.8 + 3.7, y * 0.8, 1);
        let coast = grainless(s ^ 31, x * COAST_BUMPS / 3.0, y * COAST_BUMPS / 3.0, layers, 0.7) * torn;
        // Ranges are the crests of a noise read off its line, so they wander, and a finer one cuts passes in them.
        let (rx, ry) = (x * 0.8 + bend.1 * 0.55, y * 0.8 - bend.0 * 0.55);
        let crest = (1.0 - grainless(s ^ 13, rx, ry, 2, 0.45).abs() * 2.6).max(0.0);
        let high = (0.42 + noise(s ^ 99, x * 0.62, y * 0.62, 2) * 1.9).clamp(0.0, 1.0);
        let pass = (0.62 + grainless(s ^ 61, x * 3.1, y * 3.1, 2, 0.6) * 1.1).clamp(0.15, 1.0);
        let range = crest * crest * high * (0.25 + 0.75 * crest * pass);
        let rough = if m.shape == Shape::Archipelago { noise(s ^ 41, x * 3.4, y * 3.4, 2) * 1.1 } else { 0.0 };
        raw.push(base + rough + coast * 1.75 + range * 0.25 - rim * rim * 1.6);
        lift.push(range);
    }
    let ranges = lift.clone();
    let mut order = raw.clone();
    order.sort_unstable_by(f64::total_cmp);
    let (low, top) = (order[0], order[order.len() - 1]);
    let cut = ((1.0 - m.land) * order.len() as f64) as usize;
    let sea = order[cut.min(order.len() - 1)];
    for (h, lift) in raw.iter_mut().zip(&mut lift) {
        if *h >= sea {
            let up = (*h - sea) / (top - sea).max(1e-9);
            // Rough ground with no slope of its own: which way the rivers run is for them to find.
            *h = 1.0 + 40.0 * dice.roll();
            *lift = 0.035 + 0.10 * up + *lift * up.sqrt().min(0.6) / 0.6;
        } else {
            let deep = (sea - *h) / (sea - low).max(1e-9);
            *h = -(DEEPEST * (0.06 * deep + 0.94 * deep * deep)).max(1.0);
        }
    }
    if let Some((relief, light)) = m.relief.as_ref().and_then(|r| Some((r, r.drawn()?))) {
        // A coast that was drawn is the coast; what stands behind it is made up, higher the farther in.
        let dry: Vec<bool> = (0..g.len()).map(|t| (relief.under(g, t) > 127.0) == light).collect();
        let inland = steps_from(g, |t| !dry[t]);
        let far = f64::from(inland.iter().copied().filter(|d| *d < u32::MAX).max().unwrap_or(1).max(1));
        for t in 0..g.len() {
            let up = (f64::from(inland[t].min(10_000)) / far).min(1.0);
            raw[t] = 1.0 + 40.0 * dice.roll();
            lift[t] = 0.035 + 0.10 * up + ranges[t] * up.sqrt().min(0.6) / 0.6;
        }
        deepen(g, &mut raw, &dry);
    }
    (raw, lift)
}

fn short_side(g: Grid) -> f64 {
    (g.cols as f64).min(g.rows as f64 * ROW).max(1.0)
}

/// An age of the world: the land rises by `lift` while its rivers cut down toward the sea, the larger the faster, so
/// valleys gather into one another and leave ridges that branch between them. The answer is where the two come to rest
/// against each other, worked out from the sea up (Braun and Willett's implicit scheme).
fn wear(g: Grid, height: &mut [f64], lift: &[f64], soft: &[f64]) {
    let Downhill { down, order, .. } = downhill(g, height, |t| height[t] <= 0.0, 0.01);
    let mut water = vec![1.0_f64; g.len()];
    for t in order.iter().rev().map(|t| *t as usize) {
        if down[t] != NONE {
            water[down[t] as usize] += water[t];
        }
    }
    for t in order.iter().map(|t| *t as usize) {
        let d = down[t];
        if d != NONE {
            let cut = CUT * soft[t] * water[t].sqrt();
            height[t] = ((height[t] + RISE * lift[t] + cut * height[d as usize].max(0.0)) / (1.0 + cut)).max(1.0);
        }
    }
}

/// Stretches the worn land to a world's heights, most of it low and a little of it very high, and sinks the basins that
/// will hold lakes.
fn settle(m: &Making, height: &mut [f64]) {
    let g = m.grid;
    let mut land: Vec<f64> = height.iter().copied().filter(|h| *h > 0.0).collect();
    if land.is_empty() {
        return;
    }
    let at = land.len() * 199 / 200;
    let top = *land.select_nth_unstable_by(at, f64::total_cmp).1;
    let short = short_side(g);
    let before = height.to_vec();
    for t in 0..g.len() {
        if before[t] <= 0.0 {
            continue;
        }
        // Slopes slump a little toward their neighbors.
        let (mut sum, mut n) = (0.0, 0.0);
        for b in g.around(t) {
            sum += before[b].max(0.0);
            n += 1.0;
        }
        let h = if n > 0.0 { before[t] * 0.78 + sum / n * 0.22 } else { before[t] };
        let share = h / top.max(1e-9);
        let (x, y) = g.center(t);
        let basin = (grainless(m.seed ^ 0x1a2e, x / short * 9.0, y / short * 9.0, 3, 0.5) - 0.42).max(0.0);
        height[t] = (HIGH * share * (0.8 + 0.2 * share) - basin * 1500.0).clamp(1.0, HIGHEST);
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

/// Where every tile's water goes, and the tiles in the order the sea would climb them, so each comes after the one it runs
/// to; outlets no water reaches are left out.
pub(super) struct Downhill {
    down: Vec<u32>,
    order: Vec<u32>,
    /// The height water stands at: the ground, or the rim of the hollow the tile is in.
    level: Vec<f64>,
}

impl Downhill {
    pub(super) fn into_parts(self) -> (Vec<u32>, Vec<u32>) {
        (self.down, self.order)
    }
}

/// Floods upward from every outlet, lowest first, raising each hollow to its rim and a hair more a tile, so that all land
/// drains with no loop. With no outlet at all the map's edge is one.
pub(super) fn downhill(g: Grid, height: &[f64], outlet: impl Fn(usize) -> bool, hair: f64) -> Downhill {
    let n = g.len();
    let mut level = height.to_vec();
    let mut down = vec![NONE; n];
    let mut order = Vec::with_capacity(n);
    let mut done = vec![false; n];
    let mut from = vec![NONE; n];
    let mut dice = Dice::of(n as u32, "fill");
    let mut heap = BinaryHeap::new();
    // Heights as whole millimeters over the tile's number: they order as the numbers do, and a tie goes to the lower tile.
    let key = |h: f64, t: usize| (u64::from((h * 1000.0) as i32 as u32 ^ (1 << 31)) << 32) | t as u64;
    let any = (0..n).any(&outlet);
    let is_out: Vec<bool> = (0..n).map(|t| if any { outlet(t) } else { g.on_edge(t) }).collect();
    done.copy_from_slice(&is_out);
    // An outlet with only outlets round it, as most of the sea is, has nothing to pass on.
    for t in (0..n).filter(|t| is_out[*t] && g.around(*t).any(|b| !is_out[b])) {
        heap.push(Reverse(key(level[t], t)));
    }
    while let Some(Reverse(next)) = heap.pop() {
        let t = (next & u64::from(u32::MAX)) as usize;
        order.push(t as u32);
        for b in g.around(t) {
            if !done[b] {
                done[b] = true;
                // Uneven, so that water crossing a filled hollow wanders and gathers rather than running in rows.
                let rim = level[t] + hair * dice.between(0.2, 1.8);
                if rim > height[b] {
                    from[b] = t as u32;
                }
                level[b] = height[b].max(rim);
                heap.push(Reverse(key(level[b], b)));
            }
        }
    }
    let mut rank = vec![0u32; n];
    for (i, t) in order.iter().enumerate() {
        rank[*t as usize] = i as u32;
    }
    // Down the steepest way among the tiles the flood reached first; over a filled hollow, the way the flood came.
    for t in 0..n {
        if is_out[t] || from[t] != NONE {
            down[t] = from[t];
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
    // A tile carries a river once about seven tiles of ordinary rain (800 mm) drain through it, whatever the tile's size, and
    // more on a finer map, which would else be hatched with streams.
    let tiles = 7.0 * (short_side(g) / 69.0).max(1.0);
    let least = tiles * 800.0 * w.tile_area() * 1000.0 * RUNOFF / SECONDS;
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
pub(super) fn feeds(w: &World, t: usize) -> f64 {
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
            relief: None,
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

    /// A round island in a picture, `shade` giving a pixel's gray by how far it is from the middle, 0 to 1 at the short edge.
    fn picture(shade: impl Fn(f64) -> f64) -> Relief {
        let (wide, tall) = (160_usize, 100_usize);
        let far = |i: usize| ((i % wide) as f64 - 80.0).hypot((i / wide) as f64 - 50.0) / 50.0;
        Relief { wide, tall, gray: (0..wide * tall).map(|i| shade(far(i)).clamp(0.0, 255.0) as u8).collect() }
    }

    fn from_picture(relief: Relief) -> World {
        let grid = Grid { cols: 80, rows: 58 };
        make(&Making { grid, relief: Some(relief), ..making(3, Shape::Continents, 80, 58) }, &[])
    }

    #[test]
    fn a_heightmap_is_the_land_it_shows() {
        let w = from_picture(picture(|far| (1.0 - far / 0.8) * 255.0));
        let middle = w.grid.tile(40, 29).unwrap();
        assert!(w.elevation[middle] > 3800.0, "{}", w.elevation[middle]);
        // Down from the peak to a shore where the picture turns black, and no land past it.
        for t in 0..w.grid.len() {
            let (x, y) = w.grid.center(t);
            let far = ((x + 0.5) / 80.5 * 160.0 - 80.0).hypot((y + 0.43) / (58.0 * ROW) * 100.0 - 50.0) / 50.0;
            assert!(!(far > 0.86 && !w.is_water(t)), "land at {far}");
            assert!(!(far < 0.72 && w.is_sea(t)), "sea at {far}");
        }
        assert_eq!(w.lands.len(), 1);
    }

    #[test]
    fn a_drawn_coast_is_kept_and_the_land_behind_it_made_up() {
        for light in [true, false] {
            let w = from_picture(picture(|far| if (far < 0.7) == light { 255.0 } else { 0.0 }));
            assert!(!w.is_water(w.grid.tile(40, 29).unwrap()) && w.is_sea(0), "the sea is what runs round the edge");
            let land: Vec<f64> = (0..w.grid.len()).filter(|t| !w.is_sea(*t)).map(|t| w.elevation[t]).collect();
            assert!(land.iter().copied().fold(0.0, f64::max) > 1500.0 && !w.rivers.is_empty());
        }
    }

    #[test]
    fn a_map_of_another_shape_never_stretches_its_picture() {
        let grid = Grid { cols: 120, rows: 40 };
        let relief = Some(picture(|far| if far < 0.7 { 255.0 } else { 0.0 }));
        let w = make(&Making { grid, relief, ..making(3, Shape::Continents, 120, 40) }, &[]);
        let land: Vec<(f64, f64)> = (0..w.grid.len()).filter(|t| !w.is_sea(*t)).map(|t| w.grid.center(t)).collect();
        let span = |of: fn(&(f64, f64)) -> f64| {
            let all: Vec<f64> = land.iter().map(of).collect();
            all.iter().copied().fold(f64::MIN, f64::max) - all.iter().copied().fold(f64::MAX, f64::min)
        };
        let (wide, tall) = (span(|c| c.0), span(|c| c.1));
        assert!((wide / tall - 1.0).abs() < 0.12, "{wide} by {tall}");
    }

    #[test]
    fn a_heightmap_with_no_flat_sea_leaves_the_share_of_land_asked_for() {
        let w = from_picture(picture(|far| 230.0 - far * 90.0));
        let dry = (0..w.grid.len()).filter(|t| !w.is_sea(*t)).count() as f64 / w.grid.len() as f64;
        assert!((dry - 0.35).abs() < 0.06, "{dry}");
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
    fn coasts_are_ragged_and_streams_gather() {
        for seed in 1..=3 {
            let w = make(&making(seed, Shape::Pangaea, 200, 130), &[]);
            let land: Vec<usize> = (0..w.grid.len()).filter(|t| !w.is_sea(*t)).collect();
            let shore = land.iter().filter(|t| w.grid.around(**t).any(|b| w.is_sea(b))).count() as f64;
            // A disc of the same size has a shore of about 3.8 times the square root of its tiles.
            let round = 3.8 * (land.len() as f64).sqrt();
            assert!(shore > 1.8 * round, "{seed}: a shore of {shore} where a disc has {round}");
            let run = land.iter().filter(|t| w.river[**t] != 0).count() as f64 / land.len() as f64;
            assert!((0.04..0.13).contains(&run), "{seed}: rivers on {run} of the land");
            assert!(w.rivers.iter().any(|r| r.path.len() > 30), "{seed}: no long river");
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
