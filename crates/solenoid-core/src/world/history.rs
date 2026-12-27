//! [[B15]] leanCore: who held each tile of a world, year by year, and what happened. Realms spread by the cost of the way
//! from their seat, as cultures and states do in Azgaar's generator; here every later border comes of what went before.

use super::chance::Dice;
use super::hex::Grid;
use super::land::people_at;
use super::names::{Kind, Namer};
use super::{Change, Count, Event, Happening, History, Realm, Settings, Settlement, Start, World, ICE, NONE};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

/// How many water tiles a ship crosses between two landings.
const SEA_HOP: usize = 5;
/// Years between two steps of the people on the land, and between two looks a realm takes at its borders.
const DECADE: u32 = 10;
/// Years over which the first realms are founded.
const DAWN: u32 = 36;

type Heap = BinaryHeap<Reverse<(u64, u32, u32)>>;

/// The ways over land and short crossings of water: each tile's neighbors and what the step costs, the same both ways.
struct Ways {
    first: Vec<u32>,
    steps: Vec<(u32, f64)>,
}

impl Ways {
    fn new(world: &World) -> Ways {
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

    fn from(&self, tile: u32) -> &[(u32, f64)] {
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
    ground + climb + ford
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
struct Flood {
    cost: Vec<f64>,
    heap: Heap,
    reached: Vec<u32>,
}

impl Flood {
    fn new(tiles: usize) -> Flood {
        Flood { cost: vec![f64::INFINITY; tiles], heap: Heap::new(), reached: Vec::new() }
    }

    /// Visits the tiles `inside` allows in order of cost from the nearest of `starts`, telling which start that was. It
    /// ends when `visit` answers false.
    fn run(
        &mut self,
        ways: &Ways,
        starts: &[u32],
        inside: impl Fn(u32) -> bool,
        mut visit: impl FnMut(u32, f64, usize) -> bool,
    ) {
        for (i, &s) in starts.iter().enumerate() {
            self.cost[s as usize] = 0.0;
            self.reached.push(s);
            self.heap.push(Reverse((0, s, i as u32)));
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
                let there = so_far + step;
                let known = &mut self.cost[n as usize];
                if there < *known && inside(n) {
                    if known.is_infinite() {
                        self.reached.push(n);
                    }
                    *known = there;
                    self.heap.push(Reverse((there.to_bits(), n, start)));
                }
            }
        }
        self.heap.clear();
        for t in self.reached.drain(..) {
            self.cost[t as usize] = f64::INFINITY;
        }
    }
}

/// What the land offers, before anyone lives there.
struct Ground {
    ways: Ways,
    barren: Vec<bool>,
    /// Where settlements can stand, best first, apart from one another.
    sites: Vec<u32>,
    /// How good each site is, from 0 to 1.
    worth: Vec<f64>,
    good_land: usize,
    /// What an ordinary step over good land costs.
    pace: f64,
}

fn is_harbor(world: &World, tile: usize) -> bool {
    world.grid.around(tile).any(|n| world.is_sea(n))
}

impl Ground {
    fn new(world: &World, seed: u32, pinned: &[u32]) -> Ground {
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
    if is_harbor(world, t) {
        score += if world.river[t] != 0 { 0.8 } else { 0.4 };
    }
    score
}

/// The one of `sites` farthest from every one of `chosen`; the first when none is.
fn farthest(grid: Grid, chosen: &[u32], sites: &[u32]) -> Option<u32> {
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

/// How a living realm stands. A fallen one keeps an empty record, so a realm's number stays its place.
struct Standing {
    tiles: Vec<u32>,
    seat: u32,
    /// Free tiles beside it, by their cost from the seat.
    frontier: BinaryHeap<Reverse<(u64, u32)>>,
    /// The realms it meets, and along how many steps.
    meets: Vec<(u32, u32)>,
    /// How well it is ruled, about 1.
    vigor: f64,
    reign_ends: u32,
    calm_until: u32,
    /// Realms it won't fight, and until when.
    truces: Vec<(u32, u32)>,
    wars: u32,
    people: f64,
    changed: bool,
    /// The year of its last survey; 0 asks for one now.
    seen: u32,
}

#[derive(Clone, Copy, PartialEq)]
enum Siege {
    NotYet,
    Until(u32),
    Over,
}

struct War {
    by: u32,
    on: u32,
    since: u32,
    until: u32,
    /// The settlement it is fought for.
    goal: u32,
    /// Tiles along the line, on both sides.
    front: Vec<u32>,
    /// Tiles the attacker is up.
    gained: i64,
    size: usize,
    siege: Siege,
}

struct Sim<'a> {
    world: &'a World,
    ground: Ground,
    dice: Dice,
    words: Dice,
    /// The phrases used last.
    said: VecDeque<&'static str>,
    namer: Namer,
    flood: Flood,
    conflict: f64,
    /// How many realms the land carries comfortably, and the tiles each then has.
    wanted: f64,
    fair: f64,
    year: u32,
    owner: Vec<u32>,
    /// The owner at the end of last year.
    was: Vec<u32>,
    touched: Vec<u32>,
    /// The tile's place in its owner's `tiles`.
    place: Vec<u32>,
    /// The cost of the way from its owner's seat, as of the last survey.
    far: Vec<f64>,
    people: Vec<f64>,
    town_at: Vec<u32>,
    /// Living settlements, by their place in the history's, with their size now.
    towns: Vec<(usize, f64)>,
    /// Sites whose first settlement has been told of.
    told: Vec<bool>,
    alive: Vec<u32>,
    standing: Vec<Standing>,
    wars: Vec<War>,
    next_plague: u32,
    out: History,
}

pub fn simulate(world: &World, settings: &Settings, starts: &[Start]) -> History {
    let every = census_every(settings.years);
    let empty = History { years: settings.years, census_every: every, ..History::default() };
    let pinned = pin(world, starts);
    let ground = Ground::new(world, settings.seed, &pinned.iter().flatten().copied().collect::<Vec<_>>());
    if ground.sites.is_empty() {
        return empty;
    }
    let n = world.grid.len();
    let mut dice = Dice::of(settings.seed, "history");
    let plan = first_realms(world, &ground, settings, starts, &pinned, &mut dice);
    let wanted = plan.len().max(1) as f64;
    let mut namer = Namer::new(settings.seed, "history");
    for name in starts.iter().map(|s| s.name.trim()).chain(world.lands.iter().map(|l| l.name.as_str())) {
        namer.take(name);
    }
    let mut sim = Sim {
        world,
        flood: Flood::new(n),
        words: Dice::of(settings.seed, "chronicle"),
        said: VecDeque::new(),
        namer,
        conflict: if settings.conflict.is_finite() { settings.conflict.clamp(0.0, 1.0) } else { 0.5 },
        wanted,
        fair: (ground.good_land as f64 / wanted).max(8.0),
        year: 0,
        owner: vec![0; n],
        was: vec![0; n],
        touched: Vec::new(),
        place: vec![0; n],
        far: vec![f64::INFINITY; n],
        people: (0..n).map(|t| world.feeds[t].max(0.0) * dice.between(0.03, 0.08)).collect(),
        town_at: vec![NONE; n],
        towns: Vec::new(),
        told: vec![false; ground.sites.len()],
        alive: Vec::new(),
        standing: Vec::new(),
        wars: Vec::new(),
        next_plague: 110 + dice.below(160) as u32,
        dice,
        ground,
        out: empty,
    };
    for year in 0..=settings.years {
        sim.live(year, &plan);
        if year % every == 0 {
            sim.take_census((year / every) as usize);
        }
    }
    for (t, _) in std::mem::take(&mut sim.towns) {
        sim.out.settlements[t].people.resize((settings.years / every) as usize + 1, 0.0);
    }
    sim.out
}

fn census_every(years: u32) -> u32 {
    [10, 20, 25, 50, 100].into_iter().find(|e| years / e <= 200).unwrap_or(years / 200 + 1)
}

/// The land tile each of the author's realms starts on: its own, or the nearest land no other has; `None` where it has no
/// tile, or no land is left.
fn pin(world: &World, starts: &[Start]) -> Vec<Option<u32>> {
    let mut taken: Vec<usize> = Vec::new();
    let mut pinned = Vec::new();
    for s in starts {
        let asked = s.tile.map(|t| t as usize).filter(|t| *t < world.grid.len());
        let spot = asked.and_then(|t| {
            let free = |x: &usize| !world.is_water(*x) && !taken.contains(x);
            if free(&t) {
                return Some(t);
            }
            (0..world.grid.len()).filter(free).min_by_key(|x| world.grid.distance(t, *x))
        });
        taken.extend(spot);
        pinned.push(spot.map(|t| t as u32));
    }
    pinned
}

/// Where a first realm starts and in what year; the name is the author's, if they gave one.
struct Seed {
    tile: u32,
    year: u32,
    name: Option<String>,
}

fn first_realms(
    world: &World,
    ground: &Ground,
    settings: &Settings,
    starts: &[Start],
    pinned: &[Option<u32>],
    dice: &mut Dice,
) -> Vec<Seed> {
    let grid = world.grid;
    let count = settings.realms.max(starts.len()).min(ground.sites.len());
    let mut chosen: Vec<u32> = pinned.iter().flatten().copied().collect();
    let apart = (0.75 * (ground.good_land as f64 / count.max(1) as f64).sqrt()).max(3.0);
    // The best sites come first; one is taken when it stands far enough from those chosen, and the distance asked
    // shrinks until there are enough.
    let mut ask = apart;
    while chosen.len() < count && ask >= 2.0 {
        for &s in &ground.sites {
            if chosen.len() >= count {
                break;
            }
            let near = |c: &u32| (grid.distance(*c as usize, s as usize) as f64) < ask;
            if !chosen.iter().any(near) && dice.chance(0.7) {
                chosen.push(s);
            }
        }
        ask *= 0.85;
    }
    let mut rest = chosen.split_off(pinned.iter().flatten().count()).into_iter();
    let span = DAWN.min(settings.years / 2);
    let mut plan: Vec<Seed> = Vec::new();
    for i in 0..count.max(starts.len()) {
        let Some(tile) = pinned.get(i).copied().flatten().or_else(|| rest.next()) else { continue };
        let year = if plan.is_empty() { 0 } else { dice.below(span as usize + 1) as u32 };
        let name = starts.get(i).map(|s| s.name.trim().to_string()).filter(|s| !s.is_empty());
        plan.push(Seed { tile, year, name });
    }
    plan
}

impl Sim<'_> {
    fn live(&mut self, year: u32, plan: &[Seed]) {
        self.year = year;
        for seed in plan.iter().filter(|s| s.year == year) {
            self.found_first(seed);
        }
        if year.is_multiple_of(DECADE) {
            self.people_grow();
        }
        for r in self.alive.clone() {
            if self.lives(r) {
                self.spread(r);
                self.rule(r);
            }
        }
        self.fight_wars();
        self.settle();
        if year > 2 * DAWN && year.is_multiple_of(4) {
            self.rise();
        }
        if year >= self.next_plague {
            self.plague();
        }
        self.close_year();
    }

    fn close_year(&mut self) {
        for t in std::mem::take(&mut self.touched) {
            let i = t as usize;
            if self.was[i] != self.owner[i] {
                self.was[i] = self.owner[i];
                self.out.territory.push(Change { year: self.year, tile: t, realm: self.owner[i] });
            }
        }
    }

    fn take_census(&mut self, index: usize) {
        let mut settlements = vec![0; self.standing.len() + 1];
        for &(t, size) in &self.towns {
            let town = &mut self.out.settlements[t];
            settlements[self.owner[town.tile as usize] as usize] += 1;
            town.people.resize(index, 0.0);
            town.people.push((size + 0.5).floor());
        }
        for &r in &self.alive {
            let tiles = &self.realm(r).tiles;
            let people = tiles.iter().map(|t| self.people[*t as usize]).sum::<f64>();
            self.out.census.push(Count {
                year: self.year,
                realm: r,
                tiles: tiles.len() as u32,
                people: (people + 0.5).floor(),
                settlements: settlements[r as usize],
            });
        }
    }

    fn realm(&self, r: u32) -> &Standing {
        &self.standing[r as usize - 1]
    }

    fn of(&mut self, r: u32) -> &mut Standing {
        &mut self.standing[r as usize - 1]
    }

    fn size(&self, r: u32) -> usize {
        self.realm(r).tiles.len()
    }

    fn lives(&self, r: u32) -> bool {
        self.out.realms[r as usize - 1].fallen.is_none()
    }

    /// The settlements a realm holds, as (people, tile).
    fn towns_of(&self, r: u32) -> Vec<(f64, u32)> {
        let all = self.towns.iter().map(|&(t, people)| (people, self.out.settlements[t].tile));
        all.filter(|t| self.owner[t.1 as usize] == r).collect()
    }

    /// How full the world is of realms, 1 when there are as many as it carries.
    fn crowd(&self) -> f64 {
        (1.25 * self.alive.len() as f64 / self.wanted).max(0.2)
    }

    /// The fewest tiles a realm breaks away with.
    fn least(&self) -> usize {
        (0.12 * self.fair).max(5.0) as usize
    }

    fn power(&self, r: u32) -> f64 {
        let s = self.realm(r);
        libm::pow(s.people.max(1.0), 0.8) * s.vigor / (1.0 + 0.4 * f64::from(s.wars.max(1) - 1))
    }

    /// How far from its seat a realm can govern, as a cost of the way: it grows with the realm's age and the world's.
    fn reach(&self, r: u32) -> f64 {
        let age = f64::from(self.year - self.out.realms[r as usize - 1].founded);
        let grown = 0.3 + 0.7 * (1.0 - libm::exp(-age / 90.0));
        let craft = 1.25 - 0.45 * libm::exp(-f64::from(self.year) / 700.0);
        let ruled = 0.6 + 0.4 * self.realm(r).vigor;
        1.35 * self.fair.sqrt() * self.ground.pace * grown * craft * ruled
    }

    // ---- land changing hands ----

    /// Gives a tile to a realm, or with 0 to nobody.
    fn give(&mut self, tile: u32, to: u32) {
        let t = tile as usize;
        let from = self.owner[t];
        if from == to {
            return;
        }
        if from != 0 {
            let place = self.place[t] as usize;
            let s = self.of(from);
            s.changed = true;
            s.tiles.swap_remove(place);
            if let Some(&moved) = s.tiles.get(place) {
                self.place[moved as usize] = place as u32;
            }
        }
        self.owner[t] = to;
        self.touched.push(tile);
        let ways = &self.ground.ways;
        if to == 0 {
            self.far[t] = f64::INFINITY;
            for &(n, step) in ways.from(tile) {
                let by = self.owner[n as usize];
                if by != 0 {
                    let cost = self.far[n as usize] + step;
                    self.standing[by as usize - 1].frontier.push(Reverse((cost.to_bits(), tile)));
                }
            }
            return;
        }
        let owned = ways.from(tile).iter().filter(|(n, _)| self.owner[*n as usize] == to);
        self.far[t] = owned.map(|(n, step)| self.far[*n as usize] + step).fold(f64::INFINITY, f64::min);
        self.place[t] = self.size(to) as u32;
        let s = self.of(to);
        s.changed = true;
        s.tiles.push(tile);
    }

    /// Takes up the free land beside a realm, nearest first, as far as it can govern.
    fn spread(&mut self, r: u32) {
        let reach = self.reach(r);
        let mut left = 1 + self.size(r) / 22;
        while left > 0 {
            let Some(&Reverse((cost, tile))) = self.of(r).frontier.peek() else { return };
            if f64::from_bits(cost) > reach {
                return;
            }
            self.of(r).frontier.pop();
            if self.owner[tile as usize] != 0 {
                continue;
            }
            let (mut beside, mut nearest) = (0, f64::INFINITY);
            for &(n, step) in self.ground.ways.from(tile) {
                if self.owner[n as usize] == r {
                    beside += 1;
                    nearest = nearest.min(self.far[n as usize] + step);
                }
            }
            let hemmed = beside >= 3 || (beside > 0 && self.size(r) < 5);
            if nearest > reach || (self.ground.barren[tile as usize] && !hemmed) {
                continue;
            }
            self.give(tile, r);
            for &(n, step) in self.ground.ways.from(tile) {
                if self.owner[n as usize] == 0 {
                    self.standing[r as usize - 1].frontier.push(Reverse(((nearest + step).to_bits(), n)));
                }
            }
            left -= 1;
        }
    }

    /// Measures a realm's land from its seat again: whom it meets, what is free beside it, and what it can't hold.
    fn survey(&mut self, r: u32) {
        let year = self.year;
        let s = &mut self.standing[r as usize - 1];
        (s.changed, s.seen) = (false, year);
        let tiles = s.tiles.clone();
        let mut frontier = std::mem::take(&mut s.frontier).into_vec();
        frontier.clear();
        let mut meets: Vec<(u32, u32)> = Vec::new();
        for &t in &tiles {
            self.far[t as usize] = f64::INFINITY;
        }
        let (owner, far, ways) = (&self.owner, &mut self.far, &self.ground.ways);
        let mut farthest = 0.0;
        self.flood.run(
            ways,
            &[s.seat],
            |n| owner[n as usize] == r,
            |t, cost, _| {
                far[t as usize] = cost;
                farthest = cost;
                for &(n, step) in ways.from(t) {
                    let by = owner[n as usize];
                    if by == 0 {
                        frontier.push(Reverse(((cost + step).to_bits(), n)));
                    } else if by != r {
                        tally(&mut meets, by);
                    }
                }
                true
            },
        );
        s.frontier = frontier.into();
        s.meets = meets;
        s.people = tiles.iter().map(|t| self.people[*t as usize]).sum();
        let hold = (1.45 * self.reach(r)).max(0.88 * farthest);
        for t in tiles {
            if self.owner[t as usize] != r {
                continue;
            }
            if self.far[t as usize].is_infinite() {
                self.cut_off(t, r);
            } else if self.far[t as usize] > hold {
                self.give(t, 0);
            }
        }
    }

    /// Land with no way left to its realm's seat goes to whoever surrounds it, or its own way.
    fn cut_off(&mut self, tile: u32, r: u32) {
        let (owner, far, ways) = (&self.owner, &self.far, &self.ground.ways);
        let mut part = Vec::new();
        let mut around: Vec<(u32, u32)> = Vec::new();
        let stranded = |n: u32| owner[n as usize] == r && far[n as usize].is_infinite();
        self.flood.run(ways, &[tile], stranded, |t, _, _| {
            part.push(t);
            for &(n, _) in ways.from(t) {
                let by = owner[n as usize];
                if by != 0 && by != r {
                    tally(&mut around, by);
                }
            }
            true
        });
        let town = part.iter().copied().find(|t| self.town_at[*t as usize] != NONE);
        if let Some(seat) = town.filter(|_| part.len() >= self.least() && self.crowd() < 1.15) {
            let new = self.found(None, seat, r);
            self.hand_over(&part, new);
            self.tell(Happening::Rebellion, new, r, seat, &CUT_OFF, "");
            return;
        }
        let to = around.iter().max_by_key(|a| (a.1, Reverse(a.0))).map_or(0, |a| a.0);
        self.hand_over(&part, to);
    }

    fn hand_over(&mut self, tiles: &[u32], to: u32) {
        for &t in tiles {
            self.give(t, to);
        }
        if to != 0 {
            self.survey_soon(to);
        }
    }

    fn survey_soon(&mut self, r: u32) {
        let s = self.of(r);
        (s.changed, s.seen) = (true, 0);
    }

    // ---- realms ----

    fn found_first(&mut self, seed: &Seed) {
        let r = self.found(seed.name.clone(), seed.tile, 0);
        for n in self.world.grid.around(seed.tile as usize) {
            let held = self.owner[n];
            let seat = held != 0 && self.standing[held as usize - 1].seat == n as u32;
            if !self.world.is_water(n) && !seat && !self.ground.barren[n] {
                self.give(n as u32, r);
            }
        }
        self.survey(r);
        self.tell_founding(r, seed.tile);
    }

    /// A new realm holding its seat alone. Taking the seat from another realm that rules from it is the caller's to avoid.
    fn found(&mut self, name: Option<String>, seat: u32, parent: u32) -> u32 {
        let people = people_at(self.world, seat as usize);
        let name = name.unwrap_or_else(|| self.namer.name(people, Kind::Realm));
        if self.town_at[seat as usize] == NONE {
            self.build(seat);
        }
        let color = self.color(seat, parent);
        self.out.realms.push(Realm {
            name,
            founded: self.year,
            fallen: None,
            capital: self.town_at[seat as usize] as usize,
            people,
            parent,
            color,
        });
        let r = self.out.realms.len() as u32;
        self.standing.push(Standing {
            tiles: Vec::new(),
            seat,
            frontier: BinaryHeap::new(),
            meets: Vec::new(),
            vigor: self.dice.between(0.9, 1.4),
            reign_ends: self.year + 15 + self.dice.below(25) as u32,
            calm_until: self.year + 40,
            truces: Vec::new(),
            wars: 0,
            people: 0.0,
            changed: true,
            seen: 0,
        });
        self.alive.push(r);
        self.give(seat, r);
        self.far[seat as usize] = 0.0;
        r
    }

    /// The color of 24 around a wheel that stands best apart from the living realms', the nearest counting most.
    fn color(&self, seat: u32, parent: u32) -> u8 {
        let mut clash = [0.0; 24];
        for &r in &self.alive {
            let other = self.realm(r).seat as usize;
            let near = self.world.grid.distance(seat as usize, other) as f64 / self.fair.sqrt();
            let weight = if r == parent { 12.0 } else { 0.4 + 6.0 / (1.0 + near * near) };
            for (c, sum) in clash.iter_mut().enumerate() {
                let gap = c.abs_diff(usize::from(self.out.realms[r as usize - 1].color));
                let gap = gap.min(24 - gap) as f64;
                *sum += weight / (0.15 + gap * gap);
            }
        }
        // With nobody to differ from, the seat picks, so the first realms of two worlds aren't all one color.
        let turn = seat as usize * 7;
        let best = (0..24).map(|i| (i + turn) % 24).min_by(|a, b| clash[*a].total_cmp(&clash[*b]));
        best.unwrap_or(0) as u8
    }

    fn fall(&mut self, r: u32) {
        self.out.realms[r as usize - 1].fallen = Some(self.year);
        self.alive.retain(|a| *a != r);
        let ended: Vec<(u32, u32)> =
            self.wars.iter().filter(|w| w.by == r || w.on == r).map(|w| (w.by, w.on)).collect();
        for (by, on) in ended {
            self.of(by).wars -= 1;
            self.of(on).wars -= 1;
        }
        self.wars.retain(|w| w.by != r && w.on != r);
        let s = self.of(r);
        (s.frontier, s.meets, s.truces) = Default::default();
    }

    /// The year's business of a realm: who rules it, its borders, and whether it goes to war or comes apart.
    fn rule(&mut self, r: u32) {
        let (year, founded) = (self.year, self.out.realms[r as usize - 1].founded);
        let age = year - founded;
        if year >= self.of(r).reign_ends {
            let decline = (f64::from(age) / 1500.0).min(0.2);
            let great = if self.dice.chance(0.14) { 0.8 } else { 0.0 };
            let heir = self.dice.between(0.55, 1.45) + great - decline;
            let ends = year + 12 + self.dice.below(28) as u32;
            let s = self.of(r);
            (s.vigor, s.reign_ends) = (0.4 * s.vigor + 0.6 * heir, ends);
        }
        let s = self.of(r);
        let turn = (year + 3 * r).is_multiple_of(DECADE);
        if s.changed && (turn || s.seen == 0) || turn && year - s.seen >= 40 {
            self.survey(r);
        }
        if (year + r).is_multiple_of(DECADE) && self.joins_a_neighbor(r) {
            return;
        }
        if year >= self.of(r).calm_until && self.dice.chance(self.strain(r, age)) {
            return self.crisis(r);
        }
        let vigor = self.realm(r).vigor;
        let warlike = self.conflict * (0.007 + 0.016 * self.conflict) * vigor * vigor;
        if age > 15 && self.of(r).wars == 0 && year > DAWN && self.dice.chance(warlike) {
            self.declare_war(r);
        }
    }

    /// The chance a year that a realm comes apart: with size most of all, with age, and more where realms are few.
    fn strain(&self, r: u32, age: u32) -> f64 {
        let size = self.size(r) as f64;
        let large = size / self.fair;
        let share = size / self.ground.good_land.max(1) as f64;
        let vigor = self.realm(r).vigor.max(0.4);
        let old = 0.0006 * (f64::from(age) / 200.0).min(3.0);
        (0.0008 * large * large + old) / (vigor * vigor * self.crowd()) + 0.08 * (share - 0.35).max(0.0)
    }

    fn crisis(&mut self, r: u32) {
        let (year, size) = (self.year, self.size(r));
        self.of(r).calm_until = year + 25;
        let large = size as f64 / self.fair;
        let weak = 1.3 - self.of(r).vigor;
        if large < 0.35 {
            if self.dice.chance(0.4) {
                self.wither(r);
            }
        } else if size >= 3 * self.least() && large > 0.8 && self.dice.chance(0.2 + 0.5 * weak + 0.08 * large) {
            self.collapse(r);
        } else {
            self.rebellion(r);
        }
    }

    /// A province far from the seat breaks away with the land nearer to its own chief town.
    fn rebellion(&mut self, r: u32) {
        let size = self.size(r);
        let home = self.out.realms[r as usize - 1].people;
        let mut chief: Option<(f64, u32)> = None;
        for (_, t) in self.towns_of(r) {
            if t == self.of(r).seat || self.far[t as usize].is_infinite() {
                continue;
            }
            let foreign = people_at(self.world, t as usize) != home;
            let pull = self.far[t as usize] * if foreign { 1.6 } else { 1.0 } * self.dice.between(0.5, 1.0);
            if chief.is_none_or(|c| pull > c.0) {
                chief = Some((pull, t));
            }
        }
        let Some((_, seat)) = chief else { return };
        let most = (size as f64 * self.dice.between(0.2, 0.45)) as usize;
        let mut part = Vec::new();
        let (owner, far) = (&self.owner, &self.far);
        self.flood.run(
            &self.ground.ways,
            &[seat],
            |t| owner[t as usize] == r && far[t as usize] > 0.0,
            |t, cost, _| {
                if cost <= far[t as usize] {
                    part.push(t);
                }
                part.len() < most
            },
        );
        if part.len() < self.least() {
            return;
        }
        let new = self.found(None, seat, r);
        self.hand_over(&part, new);
        self.survey_soon(r);
        for (a, b) in [(r, new), (new, r)] {
            let until = self.year + 6;
            self.of(a).truces.push((b, until));
        }
        self.tell(Happening::Rebellion, new, r, seat, &REBELLION, "");
    }

    /// A realm goes to pieces: its chief towns each keep the land nearest them, and the edges go back to nobody.
    fn collapse(&mut self, r: u32) {
        let (size, old_seat) = (self.size(r), self.of(r).seat);
        let most = (2 + self.dice.below(3)).min(size / self.least());
        let mut held = self.towns_of(r);
        held.sort_by(|a, b| b.0.total_cmp(&a.0));
        held.truncate(held.len() / 2 + 2);
        let held: Vec<u32> = held.into_iter().map(|h| h.1).collect();
        let mut seats = Vec::new();
        for _ in 0..most {
            seats.extend(farthest(self.world.grid, &seats, &held));
        }
        let mut parts: Vec<Vec<u32>> = vec![Vec::new(); seats.len()];
        let owner = &self.owner;
        let edge = self.realm(r).tiles.iter().map(|t| self.far[*t as usize]);
        let edge = 0.8 * edge.filter(|f| f.is_finite()).fold(0.0, f64::max);
        let far = &self.far;
        self.flood.run(
            &self.ground.ways,
            &seats,
            |t| owner[t as usize] == r,
            |t, cost, which| {
                if far[t as usize] <= edge || cost < 0.35 * edge {
                    parts[which].push(t);
                }
                true
            },
        );
        let mut born = Vec::new();
        for (seat, part) in seats.into_iter().zip(parts) {
            if part.len() >= self.least() {
                let new = self.found(None, seat, r);
                self.hand_over(&part, new);
                born.push(self.out.realms[new as usize - 1].name.clone());
            }
        }
        self.scatter(r);
        let phrases: &[&str] = match born.len() {
            0 => &["{us} fell apart, and no one took its place at {town}."],
            1 => &["{us} fell apart, and only {more} was left standing in its lands."],
            _ => &DIVIDED,
        };
        self.tell(Happening::Collapse, r, 0, old_seat, phrases, &listed(&born));
    }

    /// A realm ends with nobody to follow it.
    fn wither(&mut self, r: u32) {
        let seat = self.of(r).seat;
        self.scatter(r);
        self.tell(Happening::Collapse, r, 0, seat, &WITHERED, "");
    }

    fn scatter(&mut self, r: u32) {
        for t in self.of(r).tiles.clone() {
            self.give(t, 0);
        }
        self.fall(r);
    }

    /// A small realm may join a neighbor without a fight; answers whether it did.
    fn joins_a_neighbor(&mut self, r: u32) -> bool {
        let small = self.size(r) as f64 / self.fair;
        if small > 0.3 || self.year < self.of(r).calm_until || self.of(r).wars > 0 {
            return false;
        }
        let crowd = self.crowd();
        if !self.dice.chance(0.1 * crowd * crowd * (1.0 - 2.0 * small)) {
            return false;
        }
        let mut meets = self.of(r).meets.clone();
        meets.retain(|m| self.lives(m.0) && (self.size(m.0) as f64) < 1.6 * self.fair);
        let Some(&(to, _)) = meets.iter().max_by_key(|m| (m.1, Reverse(m.0))) else { return false };
        let seat = self.of(r).seat;
        self.absorb(r, to);
        self.tell(Happening::Union, to, r, seat, &JOINED, "");
        true
    }

    fn absorb(&mut self, r: u32, to: u32) {
        let tiles = self.of(r).tiles.clone();
        self.hand_over(&tiles, to);
        self.fall(r);
        for s in &mut self.standing {
            for m in s.meets.iter_mut().filter(|m| m.0 == r) {
                m.0 = to;
            }
        }
    }

    /// Someone settles good land that no realm holds.
    fn rise(&mut self) {
        let empty: Vec<u32> = self.ground.sites.iter().copied().filter(|s| self.owner[*s as usize] == 0).collect();
        let crowd = self.crowd();
        if empty.is_empty() || crowd > 1.35 || !self.dice.chance((0.012 * empty.len() as f64 / crowd).min(0.35)) {
            return;
        }
        let reach = (0.15 * self.fair.sqrt()) as usize + 1;
        for _ in 0..3 {
            let seat = empty[self.dice.below(empty.len()).min(self.dice.below(empty.len()))];
            let near = self.world.grid.within(seat as usize, reach.min(6));
            let free = near.iter().filter(|t| self.owner[**t] == 0 && !self.ground.barren[**t]).count();
            if 5 * free >= 3 * near.len() || free >= 3 * self.least() {
                let r = self.found(None, seat, 0);
                self.survey(r);
                self.tell_founding(r, seat);
                return;
            }
        }
    }

    // ---- war ----

    fn declare_war(&mut self, r: u32) {
        let year = self.year;
        self.of(r).truces.retain(|t| t.1 > year);
        let mine = self.power(r);
        let s = self.realm(r);
        let mut foes: Vec<(f64, u32)> = Vec::new();
        for &(on, along) in &s.meets {
            if !self.lives(on) || self.realm(on).wars > 1 || s.truces.iter().any(|t| t.0 == on) {
                continue;
            }
            let odds = mine / self.power(on);
            if odds > 0.7 {
                let claim = if kin_of(&self.out.realms, on, r) || kin_of(&self.out.realms, r, on) { 2.5 } else { 1.0 };
                foes.push((claim * odds.min(2.5) * f64::from(along).sqrt(), on));
            }
        }
        let mut at = self.dice.roll() * foes.iter().map(|f| f.0).sum::<f64>();
        let Some(&(_, on)) = foes.iter().find(|f| {
            at -= f.0;
            at <= 0.0
        }) else {
            return;
        };
        let ways = &self.ground.ways;
        let on_line = |t: &u32| ways.from(*t).iter().any(|(n, _)| self.owner[*n as usize] == r);
        let front: Vec<u32> = self.realm(on).tiles.iter().copied().filter(on_line).collect();
        if front.is_empty() {
            return;
        }
        let odds = mine / self.power(on);
        let goal = self.war_goal(on, &front, odds);
        let until = year + 3 + self.dice.below(10) as u32;
        let size = self.size(on);
        self.wars.push(War { by: r, on, since: year, until, goal, front, gained: 0, size, siege: Siege::NotYet });
        self.of(r).wars += 1;
        self.of(on).wars += 1;
        let river = self.river(goal).is_some() && self.words.chance(0.35);
        let phrases: &[&str] = match () {
            _ if kin_of(&self.out.realms, on, r) && self.words.chance(0.6) => &WAR_TO_RETAKE,
            _ if kin_of(&self.out.realms, r, on) && self.words.chance(0.6) => &WAR_ON_PARENT,
            _ if river => &["{us} and {them} went to war over the crossings of the {river} at {town}."],
            _ => &WAR,
        };
        self.tell(Happening::War, r, on, goal, phrases, "");
    }

    /// What a war is fought for: the seat, when the odds are good and it lies near enough; else a town near the border.
    fn war_goal(&mut self, on: u32, front: &[u32], odds: f64) -> u32 {
        let grid = self.world.grid;
        let line: Vec<usize> = front.iter().step_by(front.len() / 12 + 1).map(|t| *t as usize).collect();
        let gap = |t: u32| line.iter().map(|f| grid.distance(*f, t as usize)).min().unwrap_or(0) as f64;
        let seat = self.realm(on).seat;
        let near = 0.45 * self.fair.sqrt();
        if odds > 1.15 && gap(seat) < near * odds {
            return seat;
        }
        let towns = self.towns_of(on).into_iter().filter(|t| t.1 != seat);
        let ranked = towns.map(|(_, t)| (gap(t) + self.dice.between(0.0, 3.0), t));
        ranked.min_by(|a, b| a.0.total_cmp(&b.0)).map_or(seat, |t| t.1)
    }

    fn fight_wars(&mut self) {
        for mut war in std::mem::take(&mut self.wars) {
            // A conquest earlier in the year ends the loser's other wars, those not yet fought this year included.
            if !self.lives(war.by) || !self.lives(war.on) {
                let left = if self.lives(war.by) { war.by } else { war.on };
                if self.lives(left) {
                    self.of(left).wars -= 1;
                }
                continue;
            }
            if self.fight(&mut war) {
                self.wars.push(war);
            }
        }
    }

    /// A year of a war; answers whether it goes on.
    fn fight(&mut self, war: &mut War) -> bool {
        let (by, on) = (war.by, war.on);
        let (a, d) = (self.power(by), 1.15 * self.power(on));
        let odds = a / (a + d);
        let luck = odds + self.dice.between(-0.22, 0.22);
        if let Siege::Until(end) = war.siege
            && self.year >= end
        {
            war.siege = Siege::Over;
            if self.end_siege(war, luck) {
                return false;
            }
        }
        if self.year > war.since && !matches!(war.siege, Siege::Until(_)) {
            let pace = |loser: usize| 1 + (loser as f64 * 0.3 * (luck - 0.5).abs()) as usize;
            if luck > 0.52 {
                war.gained += self.advance(war, by, on, pace(self.size(on)));
            } else if luck < 0.44 {
                war.gained -= self.advance(war, on, by, pace(self.size(by)));
            }
            let ways = &self.ground.ways;
            let at_the_gates = ways.from(war.goal).iter().any(|(n, _)| self.owner[*n as usize] == by);
            if war.siege == Siege::NotYet && at_the_gates && self.owner[war.goal as usize] == on {
                war.siege = Siege::Until(self.year + 1 + self.dice.below(3) as u32);
                war.until = war.until.max(self.year + 4);
            }
        }
        for (won, lost) in [(by, on), (on, by)] {
            if self.size(lost) < 4 {
                self.conquer(won, lost, war);
                return false;
            }
        }
        let spent = war.gained.unsigned_abs() as usize * 3 > war.size;
        if self.year >= war.until || spent && war.siege != Siege::NotYet && !matches!(war.siege, Siege::Until(_)) {
            self.make_peace(war);
            return false;
        }
        true
    }

    /// Moves the line by up to `most` tiles, toward the war's goal or, driven back, home; answers how many.
    fn advance(&mut self, war: &mut War, won: u32, lost: u32, most: usize) -> i64 {
        let grid = self.world.grid;
        let ways = &self.ground.ways;
        let toward = if won == war.by { war.goal } else { self.realm(won).seat };
        let seat = self.realm(lost).seat;
        let mut open: Vec<(f64, u32)> = Vec::new();
        war.front.sort_unstable();
        war.front.dedup();
        war.front.retain(|&t| {
            let by = self.owner[t as usize];
            let facing = if by == lost { won } else { lost };
            let (mut beside, mut easiest) = (0.0, f64::INFINITY);
            for &(n, step) in ways.from(t) {
                if self.owner[n as usize] == facing {
                    beside += 1.0;
                    easiest = easiest.min(step);
                }
            }
            let besieged = t == seat || (t == war.goal && won == war.by && war.siege == Siege::NotYet);
            if by == lost && beside > 0.0 && !besieged {
                let way = grid.distance(t as usize, toward as usize) as f64;
                open.push((0.7 * way + easiest - 1.3 * beside + 2.0 * self.dice.roll(), t));
            }
            (by == won || by == lost) && beside > 0.0
        });
        open.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        open.truncate(most);
        for &(_, t) in &open {
            self.give(t, won);
            war.front.extend(self.ground.ways.from(t).iter().map(|s| s.0));
            war.front.push(t);
        }
        open.len() as i64
    }

    /// A siege is decided; answers whether it ended the whole war.
    fn end_siege(&mut self, war: &mut War, luck: f64) -> bool {
        let (by, on, goal) = (war.by, war.on, war.goal);
        if self.owner[goal as usize] != on {
            return false;
        }
        if !self.dice.chance(0.15 + luck) {
            self.tell(Happening::Siege, by, on, goal, &SIEGE_FAILED, "");
            return false;
        }
        let seat = self.of(on).seat;
        let ring: Vec<u32> = self.ground.ways.from(goal).iter().map(|s| s.0).collect();
        self.give(goal, by);
        war.gained += 1;
        war.front.push(goal);
        for t in ring {
            if self.owner[t as usize] == on && t != seat {
                self.give(t, by);
                war.gained += 1;
            }
            war.front.push(t);
            war.front.extend(self.ground.ways.from(t).iter().map(|s| s.0));
        }
        self.sack(goal);
        if goal == seat {
            let left = self.size(on) as f64 / self.fair;
            let ratio = self.power(by) / self.power(on);
            let yields = 0.25 + 0.5 * (ratio - 1.0) + 0.6 * (self.crowd() - 1.0) + 0.5 * (0.6 - left);
            let Some((_, refuge)) = self
                .towns_of(on)
                .into_iter()
                .max_by(|a, b| a.0.total_cmp(&b.0))
                .filter(|_| !self.dice.chance(yields.clamp(0.05, 0.95)))
            else {
                self.conquer(by, on, war);
                return true;
            };
            self.of(on).seat = refuge;
            self.out.realms[on as usize - 1].capital = self.town_at[refuge as usize] as usize;
            self.survey(on);
            let haven = self.town(refuge).to_string();
            self.tell(Happening::Siege, by, on, goal, &CAPITAL_TAKEN, &haven);
            return false;
        }
        self.tell(Happening::Siege, by, on, goal, &TOWN_TAKEN, "");
        false
    }

    fn conquer(&mut self, won: u32, lost: u32, war: &War) {
        let seat = self.of(lost).seat;
        // `fall` ends the wars still listed; this one was taken out to be fought.
        self.of(won).wars -= 1;
        self.absorb(lost, won);
        let own = years(self.year - self.out.realms[lost as usize - 1].founded);
        let (phrases, more): (&[&str], _) = if kin_of(&self.out.realms, lost, won) {
            (&["After {more} on its own, {them} was brought back under {us}."], own)
        } else if kin_of(&self.out.realms, won, lost) {
            (&["{us} conquered {them}, the realm it had once broken away from."], own)
        } else if won == war.on {
            (&["{them} had started the war and lost everything by it: {us} took {town} and all its lands."], own)
        } else {
            (&CONQUEST, years(self.year - war.since))
        };
        self.tell(Happening::Conquest, won, lost, seat, phrases, &more);
    }

    fn make_peace(&mut self, war: &War) {
        let (by, on) = (war.by, war.on);
        let until = self.year + 14 + self.dice.below(24) as u32;
        for (a, b) in [(by, on), (on, by)] {
            let s = self.of(a);
            s.wars -= 1;
            s.truces.push((b, until));
            self.survey(a);
        }
        // {more} is how long it lasted, but for a border given up, where it is the side that gained.
        let long = years(self.year - war.since);
        let up = self.out.realms[if war.gained > 0 { by } else { on } as usize - 1].name.clone();
        let (phrases, more): (&[&str], _) = if war.gained.abs() < 3 {
            (&PEACE_AS_BEFORE, long)
        } else if self.owner[war.goal as usize] == by && war.gained > 0 {
            (&PEACE_FOR_TOWN, long)
        } else {
            (&PEACE_FOR_LAND, up)
        };
        self.tell(Happening::Peace, by, on, war.goal, phrases, &more);
    }

    // ---- people and settlements ----

    fn people_grow(&mut self) {
        let year = f64::from(self.year);
        let craft = 1.0 - 0.7 * libm::exp(-year / 600.0);
        for (t, people) in self.people.iter_mut().enumerate().filter(|p| *p.1 > 0.0) {
            let most = self.world.feeds[t] * if self.owner[t] == 0 { 0.2 * craft } else { craft };
            *people += *people * 0.12 * (1.0 - *people / most.max(1e-6)).max(-1.0);
        }
        for &r in &self.alive {
            let s = &mut self.standing[r as usize - 1];
            s.people = s.tiles.iter().map(|t| self.people[*t as usize]).sum();
        }
        let grid = self.world.grid;
        for (t, size) in &mut self.towns {
            let town = &self.out.settlements[*t];
            let tile = town.tile as usize;
            let mut around = self.people[tile];
            for n in grid.around(tile) {
                around += self.people[n];
                around += grid.around(n).map(|m| self.people[m]).sum::<f64>() / 3.0;
            }
            let mut room = 0.05 * around;
            room *= if town.harbor { 1.4 } else { 1.0 };
            room *= if self.world.river[tile] != 0 { 1.25 } else { 1.0 };
            let by = self.owner[tile];
            if by == 0 {
                room *= 0.6;
            } else if self.standing[by as usize - 1].seat == town.tile {
                room = 2.0 * room + 0.012 * self.standing[by as usize - 1].people;
            }
            *size += (room.max(25.0) - *size) * 0.3;
        }
    }

    /// Builds a settlement on a tile with none.
    fn build(&mut self, tile: u32) {
        let t = tile as usize;
        let name = self.namer.name(people_at(self.world, t), Kind::Town);
        self.town_at[t] = self.out.settlements.len() as u32;
        self.towns.push((self.out.settlements.len(), 60.0 + self.dice.below(200) as f64));
        self.out.settlements.push(Settlement {
            name,
            tile,
            founded: self.year,
            abandoned: None,
            harbor: is_harbor(self.world, t),
            people: Vec::new(),
        });
    }

    /// Good sites fill in realms' land, and a few settlements are left behind.
    fn settle(&mut self) {
        for i in ((self.year as usize) % 4..self.ground.sites.len()).step_by(4) {
            let (site, worth) = (self.ground.sites[i], self.ground.worth[i]);
            let r = self.owner[site as usize];
            if r == 0 || self.town_at[site as usize] != NONE || !self.dice.chance(0.03 + 0.09 * worth) {
                continue;
            }
            self.build(site);
            let first = !std::mem::replace(&mut self.told[i], true);
            if first && (i < 45 || i % 4 == 0 && i < 160) {
                self.tell_settlement(r, site);
            }
        }
        let mut left = Vec::new();
        for i in 0..self.towns.len() {
            let tile = self.out.settlements[self.towns[i].0].tile;
            let r = self.owner[tile as usize];
            let risk = if r == 0 { 0.004 } else { 0.0003 };
            if self.dice.chance(risk) && (r == 0 || self.realm(r).seat != tile) {
                left.push(tile);
            }
        }
        for tile in left {
            self.abandon(tile, false);
        }
    }

    /// A settlement taken by force loses people, and now and then never recovers.
    fn sack(&mut self, tile: u32) {
        let t = self.town_at[tile as usize] as usize;
        if let Some(town) = self.towns.iter_mut().find(|x| x.0 == t) {
            town.1 *= 0.6;
        }
        self.people[tile as usize] *= 0.6;
    }

    fn abandon(&mut self, tile: u32, plague: bool) {
        let t = self.town_at[tile as usize] as usize;
        let Some(at) = self.towns.iter().position(|x| x.0 == t) else { return };
        self.towns.remove(at);
        self.town_at[tile as usize] = NONE;
        let censuses = (self.out.years / self.out.census_every) as usize + 1;
        self.out.settlements[t].abandoned = Some(self.year);
        self.out.settlements[t].people.resize(censuses, 0.0);
        let lived = self.year - self.out.settlements[t].founded;
        let worth_telling = lived >= 60 && self.words.chance(60.0 / self.ground.sites.len() as f64);
        if !plague && !worth_telling {
            return;
        }
        let phrases: &[&str] = if plague { &["{town} was left empty by the plague."] } else { &ABANDONED };
        self.tell(Happening::Abandonment, self.owner[tile as usize], 0, tile, phrases, &years(lived));
    }

    fn plague(&mut self) {
        self.next_plague = self.year + 140 + self.dice.below(260) as u32;
        let harbors: Vec<u32> =
            self.towns.iter().map(|t| &self.out.settlements[t.0]).filter(|s| s.harbor).map(|s| s.tile).collect();
        let all: Vec<u32> = self.towns.iter().map(|t| self.out.settlements[t.0].tile).collect();
        let from = if harbors.is_empty() { &all } else { &harbors };
        if from.is_empty() {
            return;
        }
        let port = *self.dice.pick(from);
        let range = self.fair.sqrt() * self.ground.pace * self.dice.between(0.8, 2.2);
        let toll = self.dice.between(0.25, 0.5);
        let (people, town_at) = (&mut self.people, &self.town_at);
        let mut hit = Vec::new();
        self.flood.run(
            &self.ground.ways,
            &[port],
            |_| true,
            |t, cost, _| {
                let lost = toll * (1.0 - 0.6 * cost / range).max(0.0);
                people[t as usize] *= 1.0 - lost;
                if town_at[t as usize] != NONE {
                    hit.push((town_at[t as usize] as usize, t, lost));
                }
                cost < range
            },
        );
        hit.sort_unstable_by_key(|h| h.0);
        let mut emptied = Vec::new();
        for (t, size) in &mut self.towns {
            if let Ok(i) = hit.binary_search_by_key(t, |h| h.0) {
                *size *= 1.0 - hit[i].2;
                let (tile, by) = (hit[i].1, self.owner[hit[i].1 as usize]);
                let seat = by != 0 && self.standing[by as usize - 1].seat == tile;
                if !seat && *size < 1500.0 && self.dice.chance(0.06) {
                    emptied.push(tile);
                }
            }
        }
        let share = ["one in five", "a quarter", "a third", "nearly half"][(((toll - 0.2) / 0.08) as usize).min(3)];
        // The first of them comes by sea.
        let phrases = if harbors.is_empty() { &PLAGUE[1..] } else { &PLAGUE[..] };
        self.tell(Happening::Plague, self.owner[port as usize], 0, port, phrases, share);
        for tile in emptied.into_iter().take(2) {
            self.abandon(tile, true);
        }
    }

    // ---- the chronicle ----

    fn town(&self, tile: u32) -> &str {
        let standing = self.out.settlements.get(self.town_at[tile as usize] as usize);
        let last = || self.out.settlements.iter().rev().find(|s| s.tile == tile);
        standing.or_else(last).map_or("the border", |s| s.name.as_str())
    }

    fn river(&self, tile: u32) -> Option<&str> {
        let r = self.world.river[tile as usize] as usize;
        self.world.rivers.get(r.checked_sub(1)?).map(|r| r.name.as_str())
    }

    /// Writes an event down in one of `phrases`, passing over those used lately: {us} is the realm, {them} the other,
    /// {town} and {river} those of the tile, {more} whatever else the phrases say.
    fn tell(&mut self, kind: Happening, realm: u32, other: u32, tile: u32, phrases: &[&'static str], more: &str) {
        let at = self.words.below(phrases.len());
        let fresh = (0..phrases.len()).map(|i| phrases[(at + i) % phrases.len()]).find(|p| !self.said.contains(p));
        let phrase = fresh.unwrap_or(phrases[at]);
        if self.said.len() > 12 {
            self.said.pop_front();
        }
        self.said.push_back(phrase);
        let named = |r: u32| self.out.realms.get((r as usize).wrapping_sub(1)).map_or("", |r| r.name.as_str());
        let mut text = String::new();
        for piece in phrase.split('{') {
            let Some((what, rest)) = piece.split_once('}') else {
                text.push_str(piece);
                continue;
            };
            text.push_str(match what {
                "us" => named(realm),
                "them" => named(other),
                "town" => self.town(tile),
                "river" => self.river(tile).unwrap_or("river"),
                _ => more,
            });
            text.push_str(rest);
        }
        self.out.events.push(Event { year: self.year, kind, realm, other, tile, text });
    }

    fn tell_founding(&mut self, r: u32, seat: u32) {
        let phrases: &[&str] = match () {
            _ if self.river(seat).is_some() && self.words.chance(0.5) => &FOUNDED_ON_RIVER,
            _ if is_harbor(self.world, seat as usize) && self.words.chance(0.6) => &FOUNDED_ON_COAST,
            _ => &FOUNDED,
        };
        self.tell(Happening::Founding, r, 0, seat, phrases, "");
    }

    fn tell_settlement(&mut self, r: u32, tile: u32) {
        let harbor = is_harbor(self.world, tile as usize);
        let phrases: &[&str] = match self.river(tile).is_some() {
            true if self.words.chance(0.7) => {
                if harbor {
                    &PORT_ON_RIVER
                } else {
                    &TOWN_ON_RIVER
                }
            }
            _ if harbor && self.words.chance(0.7) => &PORT,
            _ => &TOWN,
        };
        self.tell(Happening::Settlement, r, 0, tile, phrases, "");
    }
}

/// Counts one more of `what`.
fn tally(counts: &mut Vec<(u32, u32)>, what: u32) {
    match counts.iter_mut().find(|c| c.0 == what) {
        Some(c) => c.1 += 1,
        None => counts.push((what, 1)),
    }
}

/// Whether `child` broke away from `parent`.
fn kin_of(realms: &[Realm], child: u32, parent: u32) -> bool {
    realms[child as usize - 1].parent == parent
}

fn years(n: u32) -> String {
    if n < 2 {
        "a year".to_string()
    } else {
        format!("{n} years")
    }
}

/// "A", "A and B" or "A, B and C".
fn listed(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

// ---- the chronicle's phrases (`Sim::tell`) ----

const FOUNDED: [&str; 5] = [
    "{us} was founded at {town}.",
    "The clans around {town} chose a common ruler and called their country {us}.",
    "A hall was raised at {town}, the first seat of {us}.",
    "Herders and farmers around {town} swore to defend one another, and {us} began.",
    "A captain named by no king took {town} for his own and called the land {us}.",
];
const FOUNDED_ON_RIVER: [&str; 3] = [
    "The villages along the {river} joined under one ruler at {town}, and {us} began.",
    "{us} grew up around {town}, where the {river} could be crossed.",
    "The families who shared the water of the {river} made {town} the seat of {us}.",
];
const FOUNDED_ON_COAST: [&str; 3] = [
    "The fishing towns around {town} joined together as {us}.",
    "Ships landed settlers at {town}, and {us} was founded.",
    "Traders at the harbor of {town} raised a fleet and a flag, and {us} began.",
];
const TOWN: [&str; 5] = [
    "Settlers from {us} founded {town}.",
    "{town} was founded where two roads of {us} met.",
    "A market town, {town}, was given its charter by {us}.",
    "{us} cleared the land around {town} and gave it to old soldiers.",
    "Pilgrims in {us} built a shrine at {town}, and a town grew around it.",
];
const TOWN_ON_RIVER: [&str; 4] = [
    "A bridge over the {river} grew into the town of {town}.",
    "Farmers from {us} settled {town} on the {river}.",
    "Mills on the {river} drew people to {town}.",
    "{us} built {town} to guard a ford on the {river}.",
];
const PORT: [&str; 4] = [
    "{us} opened a harbor at {town}.",
    "Fishermen from {us} made their winter camp at {town} a town.",
    "{us} built {town} to have a port of its own on that coast.",
    "A lighthouse went up at {town}, and ships from {us} began to call there.",
];
const PORT_ON_RIVER: [&str; 3] = [
    "{us} built the port of {town} on the {river}.",
    "Boats from the {river} met ships from the sea at {town}, the newest port of {us}.",
    "Merchants from {us} founded {town} where the {river} meets the sea.",
];
const WAR: [&str; 10] = [
    "{us} went to war with {them} over {town}.",
    "Riders from {us} raided {town}, and {them} answered with an army.",
    "{us} claimed {town} by an old marriage and invaded {them}.",
    "The murder of an envoy from {us} at {town} brought war with {them}.",
    "{us} crossed the border of {them} at harvest and made for {town}.",
    "A quarrel over tolls at {town} became a war between {us} and {them}.",
    "{us} declared war on {them} and marched on {town}.",
    "{them} refused to hand back {town}, and {us} came to take it.",
    "Exiles from {town} talked {us} into a war with {them}.",
    "{us} wanted the fields around {town}, and sent an army into {them} to get them.",
];
const WAR_TO_RETAKE: [&str; 3] = [
    "{us} marched to take back {them}, which it had never stopped calling its own.",
    "{us} sent an army to {town} to end the independence of {them}.",
    "{us} demanded that {them} return to its old obedience, and went to war when it would not.",
];
const WAR_ON_PARENT: [&str; 3] = [
    "{us} went to war with {them}, its old master.",
    "{us} invaded {them}, saying that {town} should have been its own from the start.",
    "Old grudges sent {us} to war against {them}, the realm it came from.",
];
const SIEGE_FAILED: [&str; 5] = [
    "{town} held out behind its walls until the army of {us} ran out of bread.",
    "{us} besieged {town}, but fever in the camp broke the siege.",
    "A relief army from {them} drove {us} from the walls of {town}.",
    "{town} would not open its gates, and {us} went home empty-handed.",
    "Winter came before {town} gave in, and {us} burned its siege engines and left.",
];
const TOWN_TAKEN: [&str; 5] = [
    "{town} fell to {us} after a long siege.",
    "{us} starved {town} into surrender.",
    "The walls of {town} were breached, and {us} took the town from {them}.",
    "{town} opened its gates to {us} and was spared.",
    "{us} cut off the water of {town} and took it from {them} within a month.",
];
const CAPITAL_TAKEN: [&str; 3] = [
    "{town} fell to {us}, and the court of {them} fled to {more}.",
    "{us} took {town}, the capital of {them}, which ruled from {more} from then on.",
    "The gates of {town} were opened at night, and {them} lost its capital to {us} and moved it to {more}.",
];
const CONQUEST: [&str; 6] = [
    "{us} took {town}, and {them} was no more.",
    "{them} fell to {us} after {more} of war.",
    "The last ruler of {them} gave up the keys of {town}, and the land passed to {us}.",
    "{us} conquered {them} and sent its own governor to {town}.",
    "With {town} taken, the lords of {them} knelt to {us}.",
    "{us} pulled down the walls of {town}, and {them} was divided among its officers.",
];
const PEACE_AS_BEFORE: [&str; 5] = [
    "{us} and {them} made peace after {more}, with the border where it had been.",
    "Neither {us} nor {them} could win, and they agreed to stop.",
    "{us} and {them} swore peace, with nothing to show for {more} of war.",
    "Worn out, {us} and {them} went back to their old border.",
    "{us} and {them} traded prisoners at {town} and called the war over.",
];
const PEACE_FOR_TOWN: [&str; 4] = [
    "{them} gave up {town} to {us} for peace.",
    "Peace left {town} and the country around it to {us}.",
    "{us} and {them} made peace after {more}, and {us} kept {town}.",
    "{them} signed a treaty that gave {town} to {us}.",
];
const PEACE_FOR_LAND: [&str; 5] = [
    "{us} and {them} made peace, and the new border favored {more}.",
    "The war over {town} ended with {more} the stronger.",
    "{us} and {them} made peace, and the loser's border country went to {more}.",
    "{us} and {them} laid down their arms, with {more} holding most of what had been fought over.",
    "Envoys from {us} and {them} drew a new border, much of it where {more} wanted it.",
];
const REBELLION: [&str; 7] = [
    "{town} rose against {them}, and the country around it became {us}.",
    "The governors at {town} stopped sending their taxes to {them} and called their province {us}.",
    "{us} broke away from {them} under the lords of {town}.",
    "After three bad harvests {town} threw out the officers of {them}, and {us} was born.",
    "A disputed succession in {them} left {town} to crown its own heir, the first ruler of {us}.",
    "The far provinces of {them} swore a new oath at {town} and took the name {us}.",
    "A new tax was read out at {town}, and by winter {us} was free of {them}.",
];
const CUT_OFF: [&str; 2] = [
    "Cut off from the rest of {them}, {us} chose a ruler of its own at {town}.",
    "With the road to {them} lost, the people around {town} founded {us}.",
];
const DIVIDED: [&str; 4] = [
    "{us} broke into {more}.",
    "The last ruler at {town} died without an heir, and {us} was divided into {more}.",
    "Years of quarreling at {town} ended {us}, and its generals set up {more}.",
    "The army of {us} went unpaid and marched home, and {more} rose in its place.",
];
const WITHERED: [&str; 3] = [
    "The court at {town} stood empty, and {us} was no more.",
    "{us} faded away as its people drifted off or stopped answering to {town}.",
    "No one came to be crowned at {town}, and the lands of {us} went back to their villages.",
];
const JOINED: [&str; 4] = [
    "The heirs of {them} and {us} married, and the two were ruled as one.",
    "{them} swore loyalty to {us} in return for its protection.",
    "The council at {town} voted to join {us}, and {them} came to an end.",
    "The last ruler of {them} left the crown to {us}.",
];
const PLAGUE: [&str; 4] = [
    "A sickness came ashore at {town} and killed {more} of the people it reached.",
    "The spotted fever broke out in {town} and spread along every road for three summers.",
    "The gray death began at {town}, and {more} of the people there died of it.",
    "Plague struck {town} and the lands around it, and fields went unplowed for a generation.",
];
const ABANDONED: [&str; 5] = [
    "The last families left {town}, {more} after it was founded.",
    "The wells at {town} went bad, and the town was abandoned.",
    "{town} burned and was not rebuilt.",
    "Trade found another road, and {town} was given up to the weeds.",
    "The young people of {town} moved away, and after {more} nobody was left.",
];

#[cfg(test)]
mod tests {
    use super::super::land::{make, Making, Shape};
    use super::*;

    fn world(seed: u32, shape: Shape, cols: usize, rows: usize) -> World {
        let grid = Grid { cols, rows };
        let (land, north, south, warmth, wetness) = (0.35, 65.0, 5.0, 0.0, 1.0);
        make(&Making { seed, grid, tile_km: 30.0, shape, land, north, south, warmth, wetness }, &[])
    }

    fn settings(seed: u32, years: u32, realms: usize, conflict: f64) -> Settings {
        Settings { seed, years, realms, conflict }
    }

    /// Everything a history promises of itself, replayed against its world.
    fn check(w: &World, h: &History) {
        let number = |r: u32| (r as usize) <= h.realms.len();
        let mut owner = vec![0u32; w.grid.len()];
        let mut held = vec![0u32; h.realms.len() + 1];
        held[0] = w.grid.len() as u32;
        let mut changes = h.territory.iter().peekable();
        let mut counts = h.census.iter().peekable();
        let mut moved = vec![NONE; w.grid.len()];
        for year in 0..=h.years {
            while let Some(c) = changes.next_if(|c| c.year == year) {
                let t = c.tile as usize;
                assert!(!w.is_water(t) && number(c.realm));
                assert!(owner[t] != c.realm && moved[t] != year, "tile {t} twice in {year}");
                moved[t] = year;
                held[owner[t] as usize] -= 1;
                held[c.realm as usize] += 1;
                owner[t] = c.realm;
            }
            let alive = |r: &Realm| r.founded <= year && r.fallen.is_none_or(|f| f > year);
            for (i, r) in h.realms.iter().enumerate() {
                assert_eq!(held[i + 1] > 0, alive(r), "{} in {year}", r.name);
            }
            if year % h.census_every == 0 {
                let mut counted = 0;
                while let Some(c) = counts.next_if(|c| c.year == year) {
                    assert_eq!(c.tiles, held[c.realm as usize]);
                    assert!(c.people.is_finite() && c.people >= 0.0);
                    counted += 1;
                }
                assert_eq!(counted, h.realms.iter().filter(|r| alive(r)).count());
            }
        }
        assert!(changes.next().is_none() && counts.next().is_none());

        assert!(h.events.is_sorted_by_key(|e| e.year));
        for e in &h.events {
            assert!(e.year <= h.years && number(e.realm) && number(e.other) && (e.tile as usize) < w.grid.len());
            assert!(e.text.ends_with('.') && !e.text.contains(['{', '}', '!', '\u{2014}']), "{}", e.text);
        }
        for (i, r) in h.realms.iter().enumerate() {
            let id = i as u32 + 1;
            assert!(r.capital < h.settlements.len() && r.color < 24 && r.parent < id);
            let of = |e: &&Event| e.realm == id || e.other == id;
            assert!(h.events.iter().filter(of).any(|e| e.year == r.founded) || r.parent != 0, "{} began", r.name);
            if let Some(fallen) = r.fallen {
                let end = [Happening::Conquest, Happening::Collapse, Happening::Union];
                assert!(h.events.iter().filter(of).any(|e| e.year == fallen && end.contains(&e.kind)), "{}", r.name);
            }
        }
        for s in &h.settlements {
            assert_eq!(s.people.len(), (h.years / h.census_every) as usize + 1);
            for (i, people) in s.people.iter().enumerate() {
                let year = i as u32 * h.census_every;
                let stands = s.founded <= year && s.abandoned.is_none_or(|a| a > year);
                assert_eq!(*people > 0.0, stands, "{} in {year}", s.name);
            }
        }
    }

    #[test]
    fn a_history_replays_to_its_own_census() {
        let shapes = [Shape::Continents, Shape::Archipelago, Shape::InlandSea];
        for (seed, shape) in (1..).zip(shapes) {
            let w = world(seed, shape, 60, 40);
            check(&w, &simulate(&w, &settings(seed, 1000, 9, 0.5), &[]));
        }
    }

    #[test]
    fn the_seed_decides_it() {
        let w = world(5, Shape::Continents, 60, 40);
        let run = |seed| simulate(&w, &settings(seed, 300, 8, 0.5), &[]);
        assert_eq!(run(1), run(1));
        assert_ne!(run(1).territory, run(2).territory);
    }

    #[test]
    fn realms_rise_and_fall_without_one_taking_everything() {
        for seed in 1..=4 {
            let w = world(seed, Shape::Continents, 90, 60);
            let h = simulate(&w, &settings(seed, 1000, 12, 0.5), &[]);
            let land = (0..w.grid.len()).filter(|t| !w.is_water(*t)).count() as f64;
            let mut long = 0;
            for year in (100..=1000).step_by(10) {
                let counts: Vec<u32> = h.census.iter().filter(|c| c.year == year).map(|c| c.tiles).collect();
                assert!((4..=24).contains(&counts.len()), "{} realms in {year}", counts.len());
                long = if f64::from(*counts.iter().max().unwrap()) > 0.6 * land { long + 1 } else { 0 };
                assert!(long <= 10, "one realm held the world for a century");
            }
            assert!((100..=600).contains(&h.events.len()), "{} events", h.events.len());
            assert!(h.realms.iter().filter(|r| r.fallen.is_some()).count() > 10);
        }
    }

    #[test]
    fn the_authors_realms_start_where_they_were_put() {
        let w = world(2, Shape::Continents, 60, 40);
        let sea = (0..w.grid.len()).find(|t| w.is_water(*t)).unwrap() as u32;
        let shore = (0..w.grid.len()).filter(|t| !w.is_water(*t));
        let shore = shore.min_by_key(|t| w.grid.distance(*t, sea as usize)).unwrap() as u32;
        let start = |name: &str, tile| Start { name: name.to_string(), tile };
        let starts =
            [start("Sunken Court", Some(sea)), start("Hollow", None), start("", Some(shore)), start("Far", Some(NONE))];
        let h = simulate(&w, &settings(2, 200, 6, 0.5), &starts);
        check(&w, &h);
        let realm = |name: &str| h.realms.iter().find(|r| r.name == name).unwrap();
        assert_eq!(
            w.grid.distance(h.settlements[0].tile as usize, sea as usize),
            w.grid.distance(shore as usize, sea as usize)
        );
        assert_eq!((h.realms[0].name.as_str(), h.realms[0].founded), ("Sunken Court", 0));
        assert!(realm("Hollow").founded <= DAWN && realm("Far").founded <= DAWN);
        assert!(h.realms.iter().filter(|r| r.founded <= DAWN && r.parent == 0).count() >= 6);
        assert!(h.realms.iter().all(|r| !r.name.is_empty()));
    }

    #[test]
    fn odd_settings_still_make_a_history() {
        let w = world(3, Shape::Shattered, 40, 30);
        let start = simulate(&w, &settings(3, 0, 6, 0.5), &[]);
        check(&w, &start);
        assert!(start.realms.len() == 6 && start.realms.iter().all(|r| r.founded == 0));
        assert_eq!(start.census.len(), 6);
        for (years, realms, conflict) in [
            (1, 3, 0.5),
            (400, 1, 0.5),
            (400, 0, 0.5),
            (300, 5000, 1.0),
            (600, 8, 0.0),
            (600, 8, 1.0),
            (300, 8, f64::NAN),
        ] {
            check(&w, &simulate(&w, &settings(3, years, realms, conflict), &[]));
        }
        let long = simulate(&w, &settings(3, 5000, 6, 0.5), &[]);
        check(&w, &long);
        assert!(long.years / long.census_every <= 200);
        let calm = simulate(&w, &settings(3, 600, 8, 0.0), &[]);
        assert!(!calm.events.iter().any(|e| matches!(e.kind, Happening::War | Happening::Siege | Happening::Conquest)));
        for (cols, rows) in [(1, 1), (2, 1), (1, 9), (4, 4)] {
            let w = world(1, Shape::Island, cols, rows);
            check(&w, &simulate(&w, &settings(1, 200, 5, 1.0), &[]));
        }
    }

    #[test]
    fn land_that_feeds_nobody_has_no_history() {
        let mut w = world(4, Shape::Continents, 30, 20);
        w.feeds.fill(0.0);
        let h = simulate(&w, &settings(4, 500, 12, 0.5), &[]);
        assert_eq!(h, History { years: 500, census_every: 10, ..History::default() });
        w.biome.fill(super::super::OCEAN);
        let drowned = Start { name: "Atlantis".to_string(), tile: Some(7) };
        assert!(simulate(&w, &settings(4, 500, 12, 0.5), &[drowned]).realms.is_empty());
    }
}
