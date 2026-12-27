//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The land as a history finds it: the ways across it, where settlements can stand, and least-cost spreading over it.

use super::chance::Dice;
use super::goods::wealth;
use super::hex::Grid;
use super::{World, ICE, NONE};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// How many water tiles a ship crosses between two landings.
const SEA_HOP: usize = 5;

type Heap = BinaryHeap<Reverse<(u64, u32, u32)>>;

/// The ways over land and short crossings of water: each tile's neighbors and what the step costs, the same both ways.
pub(super) struct Ways {
    first: Vec<u32>,
    steps: Vec<(u32, f64)>,
}

impl Ways {
    pub(super) fn new(world: &World) -> Ways {
        let hops = sea_hops(world);
        let (mut first, mut steps, mut hop) = (Vec::with_capacity(world.grid.len() + 1), Vec::new(), 0);
        for t in 0..world.grid.len() {
            first.push(steps.len() as u32);
            if !world.is_water(t) {
                let near = world.grid.around(t).filter(|n| !world.is_water(*n));
                steps.extend(near.map(|n| (n as u32, step_cost(world, t, n))));
            }
            while let Some(&(from, to, water)) = hops.get(hop).filter(|h| h.0 as usize == t) {
                debug_assert_eq!(from as usize, t);
                steps.push((to, 2.5 + 0.8 * f64::from(water)));
                hop += 1;
            }
        }
        first.push(steps.len() as u32);
        Ways { first, steps }
    }

    pub(super) fn from(&self, tile: u32) -> &[(u32, f64)] {
        let t = tile as usize;
        &self.steps[self.first[t] as usize..self.first[t + 1] as usize]
    }
}

fn step_cost(world: &World, a: usize, b: usize) -> f64 {
    let crossing = |t: usize| world.biome[t].min(14) as usize;
    let ground = 0.5 * (super::BIOMES[crossing(a)].crossing + super::BIOMES[crossing(b)].crossing);
    let climb = ((world.elevation[a] - world.elevation[b]).abs() / 250.0).min(3.0);
    let (ra, rb) = (world.river[a], world.river[b]);
    if ra != 0 && rb != 0 && (world.down[a] as usize == b || world.down[b] as usize == a) {
        return 0.5 * (ground + climb);
    }
    let ford = if (ra == 0) == (rb == 0) { 0.0 } else { 0.4 * (world.flow[a].max(world.flow[b]) / 400.0).min(1.5) };
    // People make a way to what they want.
    let drawn = |t: usize| world.goods.get(t).is_some_and(|g| *g != 0);
    (ground + climb + ford) * if drawn(a) || drawn(b) { 0.75 } else { 1.0 }
}

/// From each shore, the nearest landing on every other landmass and one across a bay, as (from, to, water tiles), sorted.
fn sea_hops(world: &World) -> Vec<(u32, u32, u32)> {
    let grid = world.grid;
    let mut hops = Vec::new();
    let mut seen = vec![NONE; grid.len()];
    let (mut ring, mut next) = (Vec::new(), Vec::new());
    for t in (0..grid.len()).filter(|t| !world.is_water(*t)) {
        ring.clear();
        ring.extend(grid.around(t).filter(|n| world.is_water(*n)));
        let mut landings: Vec<u32> = Vec::new();
        for water in 1..=SEA_HOP as u32 {
            next.clear();
            for &w in &ring {
                for n in grid.around(w) {
                    if seen[n] == t as u32 {
                        continue;
                    }
                    seen[n] = t as u32;
                    if world.is_water(n) {
                        next.push(n);
                    } else if !landings.contains(&world.land[n])
                        && (world.land[n] != world.land[t] || grid.distance(t, n) > 3)
                    {
                        landings.push(world.land[n]);
                        hops.extend([(t as u32, n as u32, water), (n as u32, t as u32, water)]);
                    }
                }
            }
            std::mem::swap(&mut ring, &mut next);
        }
    }
    hops.sort_unstable();
    hops.dedup_by_key(|h| (h.0, h.1));
    hops
}

/// Least-cost spreading, with its working lists kept from one use to the next.
pub(super) struct Flood {
    cost: Vec<f64>,
    /// The tile each was reached from, as of the last run.
    came: Vec<u32>,
    heap: Heap,
    reached: Vec<u32>,
}

impl Flood {
    pub(super) fn new(tiles: usize) -> Flood {
        Flood { cost: vec![f64::INFINITY; tiles], came: vec![NONE; tiles], heap: Heap::new(), reached: Vec::new() }
    }

    /// Visits the tiles `inside` allows in order of cost from the nearest of `starts`, telling which start that was. It
    /// ends when `visit` answers false.
    pub(super) fn run(
        &mut self,
        ways: &Ways,
        starts: &[u32],
        inside: impl Fn(u32) -> bool,
        visit: impl FnMut(u32, f64, usize) -> bool,
    ) {
        let starts: Vec<(u32, f64)> = starts.iter().map(|s| (*s, 0.0)).collect();
        self.run_by(ways, &starts, |_, n, step| if inside(n) { step } else { f64::INFINITY }, visit);
    }

    /// As `run`, each start with a cost of its own and `way` saying what a step from one tile to another costs.
    pub(super) fn run_by(
        &mut self,
        ways: &Ways,
        starts: &[(u32, f64)],
        way: impl Fn(u32, u32, f64) -> f64,
        mut visit: impl FnMut(u32, f64, usize) -> bool,
    ) {
        for (i, &(s, cost)) in starts.iter().enumerate() {
            self.cost[s as usize] = cost;
            self.came[s as usize] = NONE;
            self.reached.push(s);
            self.heap.push(Reverse((cost.to_bits(), s, i as u32)));
        }
        while let Some(Reverse((bits, t, start))) = self.heap.pop() {
            let so_far = f64::from_bits(bits);
            if so_far > self.cost[t as usize] {
                continue;
            }
            if !visit(t, so_far, start as usize) {
                break;
            }
            for &(n, step) in ways.from(t) {
                let known = &mut self.cost[n as usize];
                if so_far >= *known {
                    continue;
                }
                let there = so_far + way(t, n, step);
                if there < *known {
                    if known.is_infinite() {
                        self.reached.push(n);
                    }
                    *known = there;
                    self.came[n as usize] = t;
                    self.heap.push(Reverse((there.to_bits(), n, start)));
                }
            }
        }
        self.heap.clear();
        for t in self.reached.drain(..) {
            self.cost[t as usize] = f64::INFINITY;
        }
    }

    /// The way the last run took to a tile, from its start.
    pub(super) fn way_to(&self, tile: u32) -> Vec<u32> {
        let mut way: Vec<u32> =
            std::iter::successors(Some(tile), |t| Some(self.came[*t as usize]).filter(|t| *t != NONE)).collect();
        way.reverse();
        way
    }
}

/// What the land offers, before anyone lives there.
pub(super) struct Ground {
    pub(super) ways: Ways,
    pub(super) barren: Vec<bool>,
    /// Where settlements can stand, best first, apart from one another.
    pub(super) sites: Vec<u32>,
    /// How good each site is, from 0 to 1.
    pub(super) worth: Vec<f64>,
    pub(super) good_land: usize,
    /// What an ordinary step over good land costs.
    pub(super) pace: f64,
}

pub(super) fn is_harbor(world: &World, tile: usize) -> bool {
    world.grid.around(tile).any(|n| world.is_sea(n))
}

impl Ground {
    pub(super) fn new(world: &World, seed: u32, pinned: &[u32]) -> Ground {
        let mut dice = Dice::of(seed, "ground");
        let ways = Ways::new(world);
        let area = world.tile_area().max(1e-9);
        let n = world.grid.len();
        let barren: Vec<bool> = (0..n).map(|t| world.biome[t] <= ICE || world.feeds[t] / area < 1.0).collect();
        let good: Vec<u32> = (0..n as u32).filter(|t| !barren[*t as usize]).collect();
        let mean = good.iter().map(|t| world.feeds[*t as usize]).sum::<f64>() / good.len().max(1) as f64;
        let mut paces: Vec<f64> = good.iter().flat_map(|t| ways.from(*t).iter().map(|s| s.1)).collect();
        paces.sort_unstable_by(f64::total_cmp);
        let pace = paces.get(paces.len() / 2).copied().unwrap_or(1.5);

        let mut scored: Vec<(f64, u32)> =
            good.iter().map(|&t| (site_score(world, t as usize, mean) + dice.between(0.0, 0.5), t)).collect();
        scored.extend(pinned.iter().map(|&t| (f64::INFINITY, t)));
        scored.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let mut taken = vec![false; n];
        let mut sites = Vec::new();
        for (score, t) in scored {
            if taken[t as usize] {
                continue;
            }
            let room = if score > 2.6 { 2 } else { 3 + usize::from(score < 0.9) };
            for near in world.grid.within(t as usize, room) {
                taken[near] = true;
            }
            sites.push(t);
        }
        let last = sites.len().max(2) as f64 - 1.0;
        let worth = (0..sites.len()).map(|i| 1.0 - i as f64 / last).collect();
        Ground { ways, barren, sites, worth, good_land: good.len(), pace }
    }
}

fn site_score(world: &World, t: usize, mean: f64) -> f64 {
    let grid = world.grid;
    let (mut fed, mut near, mut joins) = (world.feeds[t], 1.0, 0);
    for n in grid.around(t).filter(|n| !world.is_water(*n)) {
        fed += world.feeds[n];
        near += 1.0;
        joins += usize::from(world.river[n] != 0 && world.down[n] as usize == t);
    }
    let mut score = (fed / near / mean.max(1e-9)).min(2.0);
    if world.river[t] != 0 {
        score += 0.5 + 0.4 * (world.flow[t] / 500.0).min(1.0);
        score += if joins > 1 { 0.4 } else { 0.0 };
    }
    score += 0.6 * wealth(world, t).min(1.5);
    if is_harbor(world, t) {
        score += if world.river[t] != 0 { 0.8 } else { 0.4 };
    }
    score
}

/// The one of `sites` farthest from every one of `chosen`; the first when none is.
pub(super) fn farthest(grid: Grid, chosen: &[u32], sites: &[u32]) -> Option<u32> {
    let gap = |s: u32| chosen.iter().map(|c| grid.distance(*c as usize, s as usize)).min().unwrap_or(0);
    let mut best: Option<(usize, u32)> = None;
    for &s in sites {
        let g = gap(s);
        if best.is_none_or(|b| g > b.0) {
            best = Some((g, s));
        }
    }
    best.filter(|b| b.0 > 0 || chosen.is_empty()).map(|b| b.1)
}
