//! [[B15]] leanCore: who held each tile of a world, year by year, and what happened. Realms spread by the cost of the way
//! from their seat, as cultures and states do in Azgaar's generator; here every later border comes of what went before.

use super::chance::Dice;
use super::chronicle::*;
use super::goods::{wealth, GEMS, GOLD, SILVER, WORTH};
use super::ground::{farthest, is_harbor, Flood, Ground};
use super::land::people_at;
use super::names::Namer;
use super::pins::{runs, Holds, Kept};
use super::rulers::{Court, Fate, Heralds};
use super::{reigns, Author, Change, Count, Happening, History, Realm, Settings, Settlement, Start, World, NONE};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Years between two steps of the people on the land, and between two looks a realm takes at its borders.
const DECADE: u32 = 10;
/// Years over which the first realms are founded.
pub(super) const DAWN: u32 = 36;
/// A realm's color until its first year closes.
const UNPAINTED: u8 = u8::MAX;

/// How a living realm stands. A fallen one keeps an empty record, so a realm's number stays its place.
pub(super) struct Standing {
    pub(super) tiles: Vec<u32>,
    pub(super) seat: u32,
    /// Free tiles beside it, by their cost from the seat.
    pub(super) frontier: BinaryHeap<Reverse<(u64, u32)>>,
    /// The realms it meets, and along how many steps.
    pub(super) meets: Vec<(u32, u32)>,
    /// How well it is ruled, about 1.
    pub(super) vigor: f64,
    pub(super) reign_ends: u32,
    pub(super) calm_until: u32,
    /// Realms it won't fight, and until when.
    pub(super) truces: Vec<(u32, u32)>,
    /// Tiles it governs from as from its seat, though less well: landings of its armies, and seats that joined it from afar.
    pub(super) outposts: Vec<u32>,
    pub(super) wars: u32,
    pub(super) people: f64,
    /// The gold, silver and gems in its land, by what they are worth.
    pub(super) treasure: f64,
    pub(super) changed: bool,
    /// The year of its last survey; 0 asks for one now.
    pub(super) seen: u32,
}

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Siege {
    NotYet,
    Until(u32),
    Over,
}

pub(super) struct War {
    pub(super) by: u32,
    pub(super) on: u32,
    pub(super) since: u32,
    pub(super) until: u32,
    /// The settlement it is fought for.
    pub(super) goal: u32,
    /// Tiles along the line, on both sides.
    pub(super) front: Vec<u32>,
    /// Tiles the attacker is up.
    pub(super) gained: i64,
    pub(super) size: usize,
    pub(super) siege: Siege,
}

impl War {
    /// A war beginning, to last three years at least.
    fn over(goal: u32, by: u32, on: u32, since: u32, size: usize, front: Vec<u32>) -> War {
        War { by, on, since, until: since + 3, goal, front, gained: 0, size, siege: Siege::NotYet }
    }
}

pub(super) struct Sim<'a> {
    pub(super) world: &'a World,
    pub(super) ground: &'a Ground,
    pub(super) holds: &'a Holds,
    pub(super) kept: Kept,
    pub(super) dice: Dice,
    /// What the author's wishes draw from, so that the years before one never feel it.
    pub(super) wish_dice: Dice,
    pub(super) words: Words,
    pub(super) heralds: Heralds,
    pub(super) courts: Vec<Court>,
    pub(super) namer: Namer,
    pub(super) flood: Flood,
    pub(super) conflict: f64,
    /// How many realms the land carries comfortably, and the tiles each then has.
    pub(super) wanted: f64,
    pub(super) fair: f64,
    pub(super) year: u32,
    pub(super) owner: Vec<u32>,
    /// The owner at the end of last year.
    pub(super) was: Vec<u32>,
    pub(super) touched: Vec<u32>,
    /// The tile's place in its owner's `tiles`.
    pub(super) place: Vec<u32>,
    /// The cost of the way from its owner's seat, as of the last survey.
    pub(super) far: Vec<f64>,
    pub(super) people: Vec<f64>,
    pub(super) town_at: Vec<u32>,
    /// Living settlements, by their place in the history's, with their size now.
    pub(super) towns: Vec<(usize, f64)>,
    /// Sites whose first settlement has been told of.
    pub(super) told: Vec<bool>,
    pub(super) alive: Vec<u32>,
    pub(super) standing: Vec<Standing>,
    pub(super) wars: Vec<War>,
    /// Wars cut short by one side's fall and not yet told: who is left, who is gone and what it was over.
    pub(super) cut_short: Vec<(u32, u32, u32)>,
    /// Realms founded this year, whose colors wait for its borders.
    pub(super) unpainted: Vec<u32>,
    /// Settlements with no road yet, by tile.
    pub(super) unlinked: Vec<u32>,
    /// How many settlements, in the order they were founded, have stood fifty years.
    pub(super) ripened: usize,
    /// How many standing roads cross each tile.
    pub(super) roads_at: Vec<u16>,
    /// The settlements each road serves, by tile.
    pub(super) serves: Vec<[u32; 2]>,
    pub(super) next_plague: u32,
    pub(super) out: History,
}

pub fn simulate(world: &World, settings: &Settings, starts: &[Start], author: &Author) -> History {
    let mut history = live_out(world, settings, starts, author);
    reigns::keep(&mut history, author, settings.seed);
    history
}

fn live_out(world: &World, settings: &Settings, starts: &[Start], author: &Author) -> History {
    let mut holds = Holds::new(world, settings, starts, author);
    let starts = holds.starts.clone();
    let pinned = pin(world, &starts);
    let ground = Ground::new(world, settings.seed, &pinned.iter().flatten().copied().collect::<Vec<_>>());
    if ground.sites.is_empty() {
        let why = "No land in this world feeds anyone, so nothing can happen in it.";
        let all = |n: usize| (0..n).map(|i| (i, why.to_string())).collect();
        let (refused, unmet) = (all(author.wishes.len()), all(author.pins.len()));
        let (years, census_every) = (settings.years, census_every(settings.years));
        return History { years, census_every, refused, unmet, ..History::default() };
    }
    let again = |holds: &Holds| run(world, settings, author, &ground, &pinned, holds);
    let (mut history, mut kept, seeds) = again(&holds);
    if holds.is_empty() {
        return history;
    }
    holds.share(&history, &mut kept);
    for awake in [false, true] {
        if awake {
            if holds.kept_stands(world, &history, &kept) {
                break;
            }
            holds.wake();
        }
        for _ in 1..runs() {
            if !holds.settle(world, &ground, &history, &kept, seeds) {
                break;
            }
            (history, kept, _) = again(&holds);
            holds.share(&history, &mut kept);
        }
    }
    holds.share(&history, &mut kept);
    history.unmet = holds.unmet(world, &history, &kept);
    holds.count_people(&mut history, &kept);
    history
}

/// One run of a history from its first year to its last, with the pins as far as they are settled; and how many first
/// realms there were before any was pinned.
fn run(
    world: &World,
    settings: &Settings,
    author: &Author,
    ground: &Ground,
    pinned: &[Option<u32>],
    holds: &Holds,
) -> (History, Kept, usize) {
    let every = census_every(settings.years);
    let empty = History { years: settings.years, census_every: every, ..History::default() };
    let n = world.grid.len();
    let mut dice = Dice::of(settings.seed, "history");
    let mut plan = first_realms(world, ground, settings, &holds.starts, pinned, &mut dice);
    let seeds = plan.len();
    let wanted = seeds.max(1) as f64;
    holds.plan(&mut plan, settings.years);
    let mut namer = Namer::new(settings.seed, "history").renaming(&holds.names);
    // A land is known here by the name it was made with, so that renaming one shifts no name made after it.
    let made = |name: &'_ str| {
        let known = world.known.iter().find(|k| k.kind == "landmass" && k.name == name && !k.made.is_empty());
        known.map_or(name, |k| k.made.as_str()).to_string()
    };
    let lands: Vec<String> = world.lands.iter().map(|l| made(&l.name)).collect();
    for name in holds.starts.iter().map(|s| s.name.trim()).chain(lands.iter().map(String::as_str)) {
        namer.take(name);
    }
    let mut sim = Sim {
        world,
        flood: Flood::new(n),
        words: Words::of(settings.seed, "chronicle"),
        heralds: Heralds::new(settings.seed),
        courts: Vec::new(),
        wish_dice: Dice::of(settings.seed, "wishes"),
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
        cut_short: Vec::new(),
        unpainted: Vec::new(),
        unlinked: Vec::new(),
        ripened: 0,
        roads_at: vec![0; n],
        serves: Vec::new(),
        next_plague: 110 + dice.below(160) as u32,
        dice,
        ground,
        holds,
        kept: Kept::default(),
        out: empty,
    };
    sim.begin_pins();
    let mut wishes: Vec<usize> = (0..author.wishes.len()).collect();
    wishes.sort_by_key(|i| author.wishes[*i].year);
    let mut wishes = wishes.into_iter().peekable();
    let mut refused = Vec::new();
    for year in 0..=settings.years {
        sim.live(year, &plan);
        sim.keep_pins(false);
        while let Some(i) = wishes.next_if(|i| author.wishes[*i].year == year) {
            if let Err(why) = sim.grant(&author.wishes[i]) {
                refused.push((i, why));
            }
        }
        sim.keep_pins(true);
        sim.close_year();
        if year % every == 0 {
            sim.take_census((year / every) as usize);
        }
    }
    for (t, _) in std::mem::take(&mut sim.towns) {
        sim.out.settlements[t].people.resize((settings.years / every) as usize + 1, 0.0);
    }
    sim.out.refused = refused.into_iter().map(|(i, why)| (i, sim.explain(why, author.wishes[i].year))).collect();
    let late = |i: usize| format!("The history ends in {}, before {}.", settings.years, author.wishes[i].year);
    sim.out.refused.extend(wishes.map(|i| (i, late(i))));
    sim.out.refused.sort_by_key(|r| r.0);
    (sim.out, sim.kept, seeds)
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
pub(super) struct Seed {
    pub(super) tile: u32,
    pub(super) year: u32,
    pub(super) name: Option<String>,
    /// The pin it meets, its place in the plan, and in the author's table of starts.
    pub(super) pin: Option<usize>,
    pub(super) at: Option<usize>,
    pub(super) start: Option<usize>,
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
        plan.push(Seed { tile, year, name, pin: None, at: None, start: (i < starts.len()).then_some(i) });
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
    }

    fn close_year(&mut self) {
        self.paint();
        self.build_roads();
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

    pub(super) fn realm(&self, r: u32) -> &Standing {
        &self.standing[r as usize - 1]
    }

    pub(super) fn of(&mut self, r: u32) -> &mut Standing {
        &mut self.standing[r as usize - 1]
    }

    pub(super) fn size(&self, r: u32) -> usize {
        self.realm(r).tiles.len()
    }

    pub(super) fn lives(&self, r: u32) -> bool {
        self.out.realms[r as usize - 1].fallen.is_none()
    }

    /// The settlements a realm holds, as (people, tile).
    pub(super) fn towns_of(&self, r: u32) -> Vec<(f64, u32)> {
        let all = self.towns.iter().map(|&(t, people)| (people, self.out.settlements[t].tile));
        all.filter(|t| self.owner[t.1 as usize] == r).collect()
    }

    /// How full the world is of realms, 1 when there are as many as it carries.
    fn crowd(&self) -> f64 {
        (1.25 * self.alive.len() as f64 / self.wanted).max(0.2)
    }

    /// How far past ordinary the realms are given to peace, 0 at an ordinary readiness to fight and 1 where none fights:
    /// what they don't settle by war they settle by marriage, by agreement or by parting.
    fn calm(&self) -> f64 {
        (1.0 - 2.0 * self.conflict).max(0.0)
    }

    /// The fewest tiles a realm breaks away with.
    pub(super) fn least(&self) -> usize {
        (0.12 * self.fair).max(5.0) as usize
    }

    pub(super) fn power(&self, r: u32) -> f64 {
        let s = self.realm(r);
        // Gold hires soldiers, though never enough of them to do without a people.
        let hired = 1.0 + (0.05 * s.treasure).min(0.25);
        libm::pow(s.people.max(1.0), 0.8) * s.vigor * hired / (1.0 + 0.4 * f64::from(s.wars.max(1) - 1))
    }

    /// How far from its seat a realm can govern, as a cost of the way: it grows with the realm's age and the world's.
    pub(super) fn reach(&self, r: u32) -> f64 {
        let age = f64::from(self.year - self.out.realms[r as usize - 1].founded);
        let grown = 0.3 + 0.7 * (1.0 - libm::exp(-age / 90.0));
        let craft = 1.25 - 0.45 * libm::exp(-f64::from(self.year) / 700.0);
        let ruled = 0.6 + 0.4 * self.realm(r).vigor;
        1.35 * self.fair.sqrt() * self.ground.pace * grown * craft * ruled
    }

    // ---- land changing hands ----

    /// Gives a tile to a realm, or with 0 to nobody.
    pub(super) fn give(&mut self, tile: u32, to: u32) {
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
            if nearest > reach
                || (self.ground.barren[tile as usize] && !hemmed && self.world.goods.get(tile as usize) == Some(&0))
            {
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
    pub(super) fn survey(&mut self, r: u32) {
        let (year, reach) = (self.year, self.reach(r));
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
        s.outposts.retain(|t| owner[*t as usize] == r && *t != s.seat);
        let mut starts = vec![(s.seat, 0.0)];
        starts.extend(s.outposts.iter().map(|t| (*t, 0.5 * reach)));
        let mut farthest = 0.0;
        self.flood.run_by(
            ways,
            &starts,
            |_, n, step| if owner[n as usize] == r { step } else { f64::INFINITY },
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
        let precious =
            |t: &u32| self.world.goods.get(*t as usize).copied().filter(|g| matches!(*g, GOLD | SILVER | GEMS));
        s.treasure = tiles.iter().filter_map(precious).map(|g| WORTH[usize::from(g)]).sum();
        let hold = (1.45 * reach).max(0.88 * farthest);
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

    pub(super) fn survey_soon(&mut self, r: u32) {
        let s = self.of(r);
        (s.changed, s.seen) = (true, 0);
    }

    // ---- realms ----

    pub(super) fn is_seat(&self, tile: usize) -> bool {
        let by = self.owner[tile];
        by != 0 && self.realm(by).seat as usize == tile
    }

    pub(super) fn found_first(&mut self, seed: &Seed) {
        if seed.pin.is_some() {
            self.clear_seat(seed.tile);
        }
        let (world, asked) = (self.world, seed.tile as usize);
        let free = |t: &usize| !world.is_water(*t) && !self.is_seat(*t);
        // A realm the author wished for may already rule from the tile this one was to begin at.
        let nearest = || (0..world.grid.len()).filter(free).min_by_key(|t| world.grid.distance(asked, *t));
        let Some(seat) = Some(asked).filter(free).or_else(nearest) else { return };
        (self.kept.next_realm, self.kept.next_seed) = (seed.pin, seed.at);
        let r = self.found(seed.name.clone(), seat as u32, 0);
        for n in world.grid.around(seat) {
            if !world.is_water(n) && !self.is_seat(n) && !self.ground.barren[n] {
                self.give(n as u32, r);
            }
        }
        self.survey(r);
        self.tell_founding(r, seat as u32);
    }

    /// A new realm holding its seat alone. Taking the seat from another realm that rules from it is the caller's to avoid.
    fn found(&mut self, name: Option<String>, seat: u32, parent: u32) -> u32 {
        let people = people_at(self.world, seat as usize);
        let name = self.name_realm(seat, people, name);
        if self.town_at[seat as usize] == NONE {
            self.build(seat, None);
        }
        self.out.realms.push(Realm {
            name,
            founded: self.year,
            fallen: None,
            capital: self.town_at[seat as usize] as usize,
            seats: vec![(self.year, seat)],
            people,
            parent,
            rulers: Vec::new(),
            color: UNPAINTED,
        });
        let r = self.out.realms.len() as u32;
        self.standing.push(Standing {
            tiles: Vec::new(),
            seat,
            frontier: BinaryHeap::new(),
            meets: Vec::new(),
            vigor: self.dice.between(0.9, 1.4),
            reign_ends: 0,
            calm_until: self.year + 40,
            truces: Vec::new(),
            outposts: Vec::new(),
            wars: 0,
            people: 0.0,
            treasure: 0.0,
            changed: true,
            seen: 0,
        });
        self.alive.push(r);
        self.unpainted.push(r);
        self.give(seat, r);
        self.far[seat as usize] = 0.0;
        self.open_court(r);
        r
    }

    /// Colors the realms founded this year: of the 24 around a wheel, the one that stands best apart from the realms it
    /// borders, then from those they border, which it may come to meet, then from the rest.
    fn paint(&mut self) {
        for r in std::mem::take(&mut self.unpainted) {
            let mut clash = [0.0; 24];
            let beside = self.beside(r);
            let next: Vec<u32> = beside.iter().flat_map(|b| self.realm(b.0).meets.iter().map(|m| m.0)).collect();
            let seat = self.realm(r).seat as usize;
            for &o in &self.alive {
                let color = self.out.realms[o as usize - 1].color;
                if color == UNPAINTED {
                    continue;
                }
                let gone = self.world.grid.distance(seat, self.realm(o).seat as usize) as f64 / self.fair.sqrt();
                let near = 1.0 / (1.0 + gone * gone);
                let met = beside.iter().any(|b| b.0 == o);
                let weight = if met { 60.0 } else { 1.0 + near * if next.contains(&o) { 12.0 } else { 5.0 } };
                for (c, sum) in clash.iter_mut().enumerate() {
                    let gap = c.abs_diff(usize::from(color));
                    let gap = gap.min(24 - gap) as f64;
                    *sum += weight
                        * if gap < 1.0 {
                            12.0
                        } else if gap < 3.0 {
                            4.0 - gap
                        } else {
                            0.3 / gap
                        };
                }
            }
            // With nobody to differ from, the seat picks, so the first realms of two worlds aren't all one color.
            let best = (0..24).map(|i| (i + seat * 7) % 24).min_by(|a, b| clash[*a].total_cmp(&clash[*b]));
            self.out.realms[r as usize - 1].color = best.unwrap_or(0) as u8;
        }
    }

    /// The realms bordering one as its land lies now, and along how many steps.
    pub(super) fn beside(&self, r: u32) -> Vec<(u32, u32)> {
        let mut beside = Vec::new();
        for t in &self.realm(r).tiles {
            for (n, _) in self.ground.ways.from(*t) {
                let by = self.owner[*n as usize];
                if by != 0 && by != r {
                    tally(&mut beside, by);
                }
            }
        }
        beside
    }

    /// Moves a realm's seat to its largest other settlement, if it has one.
    pub(super) fn move_seat(&mut self, r: u32) -> Option<u32> {
        let old = self.realm(r).seat;
        let others = self.towns_of(r).into_iter().filter(|t| t.1 != old);
        let (_, seat) = others.max_by(|a, b| a.0.total_cmp(&b.0))?;
        self.of(r).seat = seat;
        let realm = &mut self.out.realms[r as usize - 1];
        realm.capital = self.town_at[seat as usize] as usize;
        realm.seats.push((self.year, seat));
        self.survey(r);
        Some(seat)
    }

    fn fall(&mut self, r: u32) {
        self.out.realms[r as usize - 1].fallen = Some(self.year);
        self.alive.retain(|a| *a != r);
        let ended: Vec<(u32, u32, u32)> =
            self.wars.iter().filter(|w| w.by == r || w.on == r).map(|w| (w.by + w.on - r, r, w.goal)).collect();
        for &(left, gone, _) in &ended {
            self.of(left).wars -= 1;
            self.of(gone).wars -= 1;
        }
        self.cut_short.extend(ended);
        self.wars.retain(|w| w.by != r && w.on != r);
        let s = self.of(r);
        (s.frontier, s.meets, s.truces) = Default::default();
    }

    /// The year's business of a realm: who rules it, its borders, and whether it goes to war or comes apart.
    fn rule(&mut self, r: u32) {
        let (year, founded) = (self.year, self.out.realms[r as usize - 1].founded);
        let age = year - founded;
        if year >= self.of(r).reign_ends {
            self.succeed(r, Fate::Time);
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
        if age > 15 && self.calm() > 0.0 && self.dice.chance(0.005 * self.calm()) {
            self.treaty(r);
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
        (0.0008 * large * large + old) * (1.0 + self.calm()) / (vigor * vigor * self.crowd())
            + 0.08 * (share - 0.35).max(0.0)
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
            self.rebellion(r, None, None);
        }
    }

    /// A province far from the seat breaks away with the land nearer to its own chief town. One the author asks for is led
    /// from `lead`, and comes about however small it is; answers whether it did.
    pub(super) fn rebellion(&mut self, r: u32, lead: Option<u32>, name: Option<String>) -> bool {
        let (size, wished) = (self.size(r), lead.is_some());
        let home = self.out.realms[r as usize - 1].people;
        let mut chief = lead.map(|t| (f64::INFINITY, t));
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
        let Some((_, seat)) = chief else { return false };
        let most = (size as f64 * self.dice.between(0.2, 0.45)) as usize;
        let few = self.least().min(size / 4).max(1);
        let mut part = Vec::new();
        let (owner, far) = (&self.owner, &self.far);
        let home_seat = self.realm(r).seat;
        self.flood.run(
            &self.ground.ways,
            &[seat],
            |t| owner[t as usize] == r && t != home_seat,
            |t, cost, _| {
                if cost <= far[t as usize] || (wished && part.len() < few) {
                    part.push(t);
                }
                part.len() < most.max(1)
            },
        );
        if part.len() < self.least() && !wished {
            return false;
        }
        let new = self.found(name, seat, r);
        self.hand_over(&part, new);
        self.survey_soon(r);
        for (a, b) in [(r, new), (new, r)] {
            let until = self.year + 6;
            self.of(a).truces.push((b, until));
        }
        self.deeds(r).provinces_lost += 1;
        self.tell(Happening::Rebellion, new, r, seat, &REBELLION, "");
        if self.befalls(0.15) {
            let why = format!("after {} was lost", self.out.realms[new as usize - 1].name);
            self.succeed(r, Fate::OverthrownFor(why));
        }
        true
    }

    /// A realm goes to pieces: its chief towns each keep the land nearest them, and the edges go back to nobody.
    pub(super) fn collapse(&mut self, r: u32) {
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
        self.end_reign(r, "Overthrown when the realm broke apart".to_string());
        let phrases: &[&str] = match born.len() {
            0 => &["{us} fell apart, and no one took its place at {town}."],
            1 => &["{us} fell apart, and only {more} was left standing in its lands."],
            _ => &DIVIDED,
        };
        self.tell(Happening::Collapse, r, 0, old_seat, phrases, &listed(&born));
    }

    /// A realm ends with nobody to follow it.
    pub(super) fn wither(&mut self, r: u32) {
        let seat = self.of(r).seat;
        self.scatter(r);
        self.end_reign(r, "Died with nobody to follow".to_string());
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
        let room = 0.3 + 0.7 * self.calm();
        if small > room || self.year < self.of(r).calm_until || self.of(r).wars > 0 {
            return false;
        }
        let crowd = self.crowd();
        if !self.dice.chance(0.1 * crowd * crowd * (1.0 - small / (room + 0.2))) {
            return false;
        }
        let mut meets = self.of(r).meets.clone();
        meets.retain(|m| self.lives(m.0) && (self.size(m.0) as f64) < 1.6 * self.fair);
        let Some(&(to, _)) = meets.iter().max_by_key(|m| (m.1, Reverse(m.0))) else { return false };
        let seat = self.of(r).seat;
        self.absorb(r, to);
        self.end_union(r, to);
        self.tell(Happening::Union, to, r, seat, &JOINED, "");
        true
    }

    /// A neighbor gives a realm some of its border country, by a marriage, a sale or a ruling both accept.
    fn treaty(&mut self, r: u32) {
        let mut meets = self.realm(r).meets.clone();
        meets.retain(|m| self.lives(m.0) && self.size(m.0) >= 3 * self.least());
        let Some(&(from, _)) = meets.get(self.dice.below(meets.len().max(1))) else { return };
        let front = self.line(r, from);
        if front.is_empty() || self.at_war(r, from) {
            return;
        }
        let goal = self.war_goal(from, &front, 0.0);
        let most = (self.size(from) as f64 * self.dice.between(0.08, 0.3)) as usize;
        let mut talks = War::over(goal, r, from, self.year, self.size(from), front);
        talks.siege = Siege::Over;
        let mut left = most.max(3);
        for _ in 0..8 {
            let moved = self.advance(&mut talks, r, from, left.min(most / 4 + 1)) as usize;
            left = left.saturating_sub(moved);
        }
        self.survey_soon(r);
        self.survey_soon(from);
        let phrases: &[&str] = if self.owner[goal as usize] == r { &TREATY_FOR_TOWN } else { &TREATY_FOR_LAND };
        self.tell(Happening::Peace, r, from, goal, phrases, "");
    }

    /// The last reign of a realm that joined another.
    pub(super) fn end_union(&mut self, r: u32, to: u32) {
        let end = format!("Gave the crown to {}", self.out.realms[to as usize - 1].name);
        self.end_reign(r, end);
    }

    pub(super) fn absorb(&mut self, r: u32, to: u32) {
        let tiles = self.of(r).tiles.clone();
        self.hand_over(&tiles, to);
        self.fall(r);
        for s in &mut self.standing {
            for m in s.meets.iter_mut().filter(|m| m.0 == r) {
                m.0 = to;
            }
        }
    }

    /// Whether the land around a site is free enough for a realm to begin there.
    pub(super) fn has_room(&self, seat: u32) -> bool {
        let reach = (0.15 * self.fair.sqrt()) as usize + 1;
        let near = self.world.grid.within(seat as usize, reach.min(6));
        let free = near.iter().filter(|t| self.owner[**t] == 0 && !self.ground.barren[**t]).count();
        5 * free >= 3 * near.len() || free >= 3 * self.least()
    }

    /// Someone settles good land that no realm holds.
    fn rise(&mut self) {
        let empty: Vec<u32> = self.ground.sites.iter().copied().filter(|s| self.owner[*s as usize] == 0).collect();
        let crowd = self.crowd();
        if empty.is_empty() || crowd > 1.35 || !self.dice.chance((0.012 * empty.len() as f64 / crowd).min(0.35)) {
            return;
        }
        for _ in 0..3 {
            let seat = empty[self.dice.below(empty.len()).min(self.dice.below(empty.len()))];
            if self.has_room(seat) {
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
                let envy = 1.0 + (0.2 * self.realm(on).treasure).min(0.8);
                foes.push((claim * envy * odds.min(2.5) * f64::from(along).sqrt(), on));
            }
        }
        let mut at = self.dice.roll() * foes.iter().map(|f| f.0).sum::<f64>();
        let Some(&(_, on)) = foes.iter().find(|f| {
            at -= f.0;
            at <= 0.0
        }) else {
            return;
        };
        let front = self.line(r, on);
        if !front.is_empty() {
            self.start_war(r, on, front, None);
        }
    }

    /// The tiles of `on` that lie against `r`'s.
    pub(super) fn line(&self, r: u32, on: u32) -> Vec<u32> {
        let faces = |t: &u32| self.ground.ways.from(*t).iter().any(|(n, _)| self.owner[*n as usize] == r);
        self.realm(on).tiles.iter().copied().filter(faces).collect()
    }

    pub(super) fn at_war(&self, a: u32, b: u32) -> bool {
        self.wars.iter().any(|w| (w.by, w.on) == (a, b) || (w.by, w.on) == (b, a))
    }

    pub(super) fn start_war(&mut self, r: u32, on: u32, front: Vec<u32>, goal: Option<u32>) {
        let odds = self.power(r) / self.power(on);
        let goal = goal.unwrap_or_else(|| self.war_goal(on, &front, odds));
        let mut war = War::over(goal, r, on, self.year, self.size(on), front);
        war.until += self.dice.below(10) as u32;
        self.wars.push(war);
        self.deeds(r).fought = true;
        self.deeds(on).fought = true;
        self.of(r).wars += 1;
        self.of(on).wars += 1;
        self.tell_war(r, on, goal);
    }

    /// What a war is fought for: the seat, when the odds are good and it lies near enough; else a town near the border,
    /// the likelier for what its ground gives.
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
        let ranked = towns
            .map(|(_, t)| (gap(t) - 2.5 * wealth(self.world, t as usize).min(1.5) + self.dice.between(0.0, 3.0), t));
        ranked.min_by(|a, b| a.0.total_cmp(&b.0)).map_or(seat, |t| t.1)
    }

    fn fight_wars(&mut self) {
        for mut war in std::mem::take(&mut self.wars) {
            // A conquest earlier in the year ends the loser's other wars, those not yet fought this year included.
            if !self.lives(war.by) || !self.lives(war.on) {
                let (left, gone) = if self.lives(war.by) { (war.by, war.on) } else { (war.on, war.by) };
                if self.lives(left) {
                    self.of(left).wars -= 1;
                }
                self.tell_cut_short(left, gone, war.goal);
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
                self.conquer(won, lost, Some(war));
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
    pub(super) fn end_siege(&mut self, war: &mut War, luck: f64) -> bool {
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
            let held = !self.dice.chance(yields.clamp(0.05, 0.95));
            let Some(refuge) = held.then(|| self.move_seat(on)).flatten() else {
                self.conquer(by, on, Some(war));
                return true;
            };
            let haven = self.town(refuge).to_string();
            self.deeds(on).seat_lost = true;
            if self.befalls(0.4) {
                self.tell(Happening::Siege, by, on, goal, &CAPITAL_TAKEN_AND_RULER, &haven);
                self.succeed(on, Fate::KilledAt(self.town(goal).to_string()));
            } else {
                self.tell(Happening::Siege, by, on, goal, &CAPITAL_TAKEN, &haven);
            }
            return false;
        }
        self.tell(Happening::Siege, by, on, goal, &TOWN_TAKEN, "");
        false
    }

    /// Takes all of a realm at the end of `war`, or at one stroke where there was none.
    pub(super) fn conquer(&mut self, won: u32, lost: u32, war: Option<&War>) {
        let seat = self.of(lost).seat;
        // `fall` ends the wars still listed; this one was taken out to be fought.
        if war.is_some() {
            self.of(won).wars -= 1;
        }
        self.absorb(lost, won);
        self.deeds(won).conquests += 1;
        let killed = self.befalls(0.5);
        let town = self.town(seat);
        let end = if killed { format!("Killed at {town}") } else { format!("Lost the realm with {town}") };
        self.end_reign(lost, end);
        let own = years(self.year - self.out.realms[lost as usize - 1].founded);
        let (phrases, more): (&[&str], _) = if killed && self.words.chance(0.7) {
            (&CONQUEST_AND_RULER, own)
        } else if kin_of(&self.out.realms, lost, won) {
            (&["After {more} on its own, {them} was brought back under {us}."], own)
        } else if kin_of(&self.out.realms, won, lost) {
            (&["{us} conquered {them}, the realm it had once broken away from."], own)
        } else if war.is_some_and(|w| won == w.on) {
            (&["{them} had started the war and lost everything by it: {us} took {town} and all its lands."], own)
        } else {
            // The first of them says how long the war was.
            war.map_or((&CONQUEST[1..], own), |w| (&CONQUEST[..], years(self.year - w.since)))
        };
        self.tell(Happening::Conquest, won, lost, seat, phrases, &more);
    }

    pub(super) fn make_peace(&mut self, war: &War) {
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
        if war.gained.abs() > 2 {
            let (won, lost) = if war.gained > 0 { (by, on) } else { (on, by) };
            self.deeds(won).won += 1;
            self.deeds(lost).lost += 1;
            if self.befalls(0.12) {
                let why = format!("after the war over {}", self.town(war.goal));
                self.succeed(lost, Fate::OverthrownFor(why));
            }
        }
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
            let mut room = 0.05 * around * (1.0 + 0.45 * wealth(self.world, tile).min(1.5));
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
    pub(super) fn build(&mut self, tile: u32, name: Option<String>) {
        let t = tile as usize;
        let (name, harbor) = self.name_town(tile, name);
        self.town_at[t] = self.out.settlements.len() as u32;
        self.towns.push((self.out.settlements.len(), 60.0 + self.dice.below(200) as f64));
        self.out.settlements.push(Settlement {
            name,
            tile,
            founded: self.year,
            abandoned: None,
            harbor,
            people: Vec::new(),
        });
        self.unlinked.push(tile);
    }

    /// Good sites fill in realms' land, and a few settlements are left behind.
    fn settle(&mut self) {
        for i in ((self.year as usize) % 4..self.ground.sites.len()).step_by(4) {
            let (site, worth) = (self.ground.sites[i], self.ground.worth[i]);
            let r = self.owner[site as usize];
            if r == 0 || self.town_at[site as usize] != NONE || !self.dice.chance(0.03 + 0.09 * worth) {
                continue;
            }
            if self.hushed(site) {
                continue;
            }
            self.build(site, None);
            self.deeds(r).towns += 1;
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
            if self.dice.chance(risk) && !self.kept.safe[self.towns[i].0] && (r == 0 || self.realm(r).seat != tile) {
                left.push(tile);
            }
        }
        for tile in left {
            let old = self.year - self.out.settlements[self.town_at[tile as usize] as usize].founded >= 60;
            let told = old && self.words.chance(60.0 / self.ground.sites.len() as f64);
            self.abandon(tile, told, &ABANDONED);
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

    /// Leaves a settlement empty, telling of it if `told`.
    pub(super) fn abandon(&mut self, tile: u32, told: bool, phrases: &[&'static str]) {
        let t = self.town_at[tile as usize] as usize;
        let Some(at) = self.towns.iter().position(|x| x.0 == t) else { return };
        self.towns.remove(at);
        self.town_at[tile as usize] = NONE;
        let censuses = (self.out.years / self.out.census_every) as usize + 1;
        self.out.settlements[t].abandoned = Some(self.year);
        self.out.settlements[t].people.resize(censuses, 0.0);
        let lived = self.year - self.out.settlements[t].founded;
        self.ruin_roads();
        if told {
            self.tell(Happening::Abandonment, self.owner[tile as usize], 0, tile, phrases, &years(lived));
        }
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
        self.sicken(port);
    }

    /// A plague breaks out in a settlement and spreads along the ways from it.
    pub(super) fn sicken(&mut self, port: u32) {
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
                if !seat && *size < 1500.0 && self.dice.chance(0.06) && !self.kept.safe[*t] {
                    emptied.push(tile);
                }
            }
        }
        let share = ["one in five", "a quarter", "a third", "nearly half"][(((toll - 0.2) / 0.08) as usize).min(3)];
        // The first of them comes by sea.
        let phrases = if is_harbor(self.world, port as usize) { &PLAGUE[..] } else { &PLAGUE[1..] };
        self.tell(Happening::Plague, self.owner[port as usize], 0, port, phrases, share);
        for &(_, tile, lost) in &hit {
            let r = self.owner[tile as usize];
            if self.is_seat(tile as usize) {
                self.deeds(r).plague = true;
                if lost > 0.15 && self.befalls(0.35) {
                    self.succeed(r, Fate::Plague);
                }
            }
        }
        for tile in emptied.into_iter().take(2) {
            self.abandon(tile, true, &["{town} was left empty by the plague."]);
        }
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
pub(super) fn kin_of(realms: &[Realm], child: u32, parent: u32) -> bool {
    realms[child as usize - 1].parent == parent
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::hex::Grid;
    use super::super::land::{make, Making, Shape};
    use super::super::{Event, Known, Wish};
    use super::*;

    pub fn world(seed: u32, shape: Shape, cols: usize, rows: usize) -> World {
        let grid = Grid { cols, rows };
        let (land, north, south, warmth, wetness) = (0.35, 65.0, 5.0, 0.0, 1.0);
        make(
            &Making {
                seed,
                grid,
                tile_km: 30.0,
                shape,
                land,
                north,
                south,
                warmth,
                wetness,
                names: Default::default(),
                relief: None,
            },
            &[],
        )
    }

    pub fn settings(seed: u32, years: u32, realms: usize, conflict: f64) -> Settings {
        Settings { seed, years, realms, conflict }
    }

    /// Everything a history promises of itself, replayed against its world.
    pub fn check(w: &World, h: &History) {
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
            assert!(e.year <= h.years && number(e.realm) && number(e.other));
            assert!((e.tile as usize) < w.grid.len() || (e.kind == Happening::Note && e.tile == NONE));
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
        check_seats(h);
        check_rulers(h);
        check_wars(h);
        check_roads(w, h);
        for s in &h.settlements {
            assert_eq!(s.people.len(), (h.years / h.census_every) as usize + 1);
            for (i, people) in s.people.iter().enumerate() {
                let year = i as u32 * h.census_every;
                let stands = s.founded <= year && s.abandoned.is_none_or(|a| a > year);
                assert_eq!(*people > 0.0, stands, "{} in {year}", s.name);
            }
        }
    }

    /// Somebody rules every realm from its founding to its fall, one after another.
    fn check_rulers(h: &History) {
        for r in &h.realms {
            let (first, last) = (&r.rulers[0], &r.rulers[r.rulers.len() - 1]);
            assert_eq!((first.from, last.to), (r.founded, r.fallen), "{}", r.name);
            assert!(r.rulers.windows(2).all(|p| p[0].to == Some(p[1].from) && p[0].from < p[1].from), "{}", r.name);
            for l in &r.rulers {
                assert!(!l.name.is_empty() && l.end.is_empty() == l.to.is_none(), "{l:?}");
            }
            let crowned = || r.rulers.iter().map(|l| l.name.as_str()).filter(|n| !n.ends_with(", regent"));
            let names: std::collections::HashSet<&str> = crowned().collect();
            assert_eq!(names.len(), crowned().count(), "two of one name in {}", r.name);
        }
    }

    #[test]
    fn towns_grow_and_wars_are_fought_over_what_the_ground_gives() {
        let (mut rich, mut poor, mut fought) = ((0.0, 0.0), (0.0, 0.0), 0);
        for seed in 1..=4 {
            let w = world(seed, Shape::Continents, 90, 60);
            let h = simulate(&w, &settings(seed, 1000, 12, 0.5), &[], &Author::default());
            for s in h.settlements.iter().filter(|s| s.abandoned.is_none()) {
                let of = if wealth(&w, s.tile as usize) > 0.4 { &mut rich } else { &mut poor };
                *of = (of.0 + s.people.last().unwrap(), of.1 + 1.0);
            }
            let wars = h.events.iter().filter(|e| e.kind == Happening::War);
            fought +=
                wars.filter(|e| super::super::GOODS[1..].iter().any(|g| e.text.contains(&g.to_lowercase()))).count();
        }
        assert!(rich.0 / rich.1 > 1.15 * poor.0 / poor.1, "{rich:?} {poor:?}");
        assert!(fought > 20, "{fought}");
    }

    fn check_seats(h: &History) {
        for r in &h.realms {
            assert_eq!(r.seats[0].0, r.founded);
            assert!(r.seats.is_sorted_by_key(|s| s.0) && r.seats.iter().all(|s| r.fallen.is_none_or(|f| s.0 <= f)));
            assert_eq!(r.seats.last().map(|s| s.1), Some(h.settlements[r.capital].tile), "{}", r.name);
        }
    }

    /// Every war told as begun is told as ended, or is still being fought at the end.
    fn check_wars(h: &History) {
        let pair = |e: &Event| (e.realm.min(e.other), e.realm.max(e.other));
        for (i, war) in h.events.iter().enumerate().filter(|e| e.1.kind == Happening::War) {
            let ends = |e: &&Event| {
                matches!(e.kind, Happening::Peace | Happening::Conquest | Happening::Union) && pair(e) == pair(war)
            };
            let both_stand = [war.realm, war.other].iter().all(|r| h.realms[*r as usize - 1].fallen.is_none());
            let ended = h.events[i + 1..].iter().find(ends);
            assert!(ended.is_some() || (both_stand && war.year + 25 > h.years), "{} in {}", war.text, war.year);
        }
    }

    /// A road is unbroken land from a settlement or an older road to a settlement or an older road.
    fn check_roads(w: &World, h: &History) {
        assert!(h.roads.is_sorted_by_key(|r| r.built));
        for (i, road) in h.roads.iter().enumerate() {
            assert!(road.path.len() > 1 && road.path.iter().all(|t| !w.is_water(*t as usize)));
            assert!(road.path.windows(2).all(|p| w.grid.distance(p[0] as usize, p[1] as usize) == 1));
            assert!(road.lost.is_none_or(|l| l >= road.built && l <= h.years));
            for end in [road.path[0], road.path[road.path.len() - 1]] {
                let town = h.settlements.iter().any(|s| s.tile == end && s.founded <= road.built);
                assert!(town || h.roads[..i].iter().any(|r| r.path.contains(&end)), "a road from nowhere at {end}");
            }
        }
    }

    #[test]
    fn a_history_replays_to_its_own_census() {
        let shapes = [Shape::Continents, Shape::Archipelago, Shape::InlandSea];
        for (seed, shape) in (1..).zip(shapes) {
            let w = world(seed, shape, 60, 40);
            check(&w, &simulate(&w, &settings(seed, 1000, 9, 0.5), &[], &Author::default()));
        }
    }

    #[test]
    fn the_seed_decides_it() {
        let w = world(5, Shape::Continents, 60, 40);
        let run = |seed| simulate(&w, &settings(seed, 300, 8, 0.5), &[], &Author::default());
        assert_eq!(run(1), run(1));
        assert_ne!(run(1).territory, run(2).territory);
    }

    #[test]
    fn realms_rise_and_fall_without_one_taking_everything() {
        for seed in 1..=4 {
            let w = world(seed, Shape::Continents, 90, 60);
            let h = simulate(&w, &settings(seed, 1000, 12, 0.5), &[], &Author::default());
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
        let h = simulate(&w, &settings(2, 200, 6, 0.5), &starts, &Author::default());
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
        let start = simulate(&w, &settings(3, 0, 6, 0.5), &[], &Author::default());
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
            check(&w, &simulate(&w, &settings(3, years, realms, conflict), &[], &Author::default()));
        }
        let long = simulate(&w, &settings(3, 5000, 6, 0.5), &[], &Author::default());
        check(&w, &long);
        assert!(long.years / long.census_every <= 200);
        let calm = simulate(&w, &settings(3, 600, 8, 0.0), &[], &Author::default());
        assert!(!calm.events.iter().any(|e| matches!(e.kind, Happening::War | Happening::Siege | Happening::Conquest)));
        for (cols, rows) in [(1, 1), (2, 1), (1, 9), (4, 4)] {
            let w = world(1, Shape::Island, cols, rows);
            check(&w, &simulate(&w, &settings(1, 200, 5, 1.0), &[], &Author::default()));
        }
    }

    #[test]
    fn land_that_feeds_nobody_has_no_history() {
        let mut w = world(4, Shape::Continents, 30, 20);
        w.feeds.fill(0.0);
        let h = simulate(&w, &settings(4, 500, 12, 0.5), &[], &Author::default());
        assert_eq!(h, History { years: 500, census_every: 10, ..History::default() });
        w.biome.fill(super::super::OCEAN);
        let drowned = Start { name: "Atlantis".to_string(), tile: Some(7) };
        assert!(simulate(&w, &settings(4, 500, 12, 0.5), &[drowned], &Author::default()).realms.is_empty());
    }

    fn wish(year: u32, kind: Happening, realm: &str, other: &str) -> Wish {
        Wish { year, kind: Some(kind), realm: realm.into(), other: other.into(), ..Wish::default() }
    }

    fn with(wishes: Vec<Wish>) -> Author {
        Author { wishes, ..Author::default() }
    }

    /// A world, its history with no wishes, and that history with them, checked and the same up to the first one's year.
    fn wished(wishes: Vec<Wish>) -> (World, History, History) {
        let w = world(1, Shape::Continents, 90, 60);
        let set = settings(1, 700, 12, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        let first = wishes.iter().map(|w| w.year).min().unwrap_or(0);
        let h = simulate(&w, &set, &[], &with(wishes));
        check(&w, &h);
        assert!(plain.territory.iter().filter(|c| c.year < first).eq(h.territory.iter().filter(|c| c.year < first)));
        assert!(plain.events.iter().filter(|e| e.year < first).eq(h.events.iter().filter(|e| e.year < first)));
        assert!(plain.census.iter().filter(|c| c.year < first).eq(h.census.iter().filter(|c| c.year < first)));
        (w, plain, h)
    }

    /// Names of the realms standing in the middle of the plain history's year 300, largest first.
    fn standing() -> Vec<String> {
        let (_, h, _) = wished(Vec::new());
        let mut counts: Vec<&Count> = h.census.iter().filter(|c| c.year == 300).collect();
        counts.sort_by_key(|c| std::cmp::Reverse(c.tiles));
        let lasting = counts.into_iter().map(|c| &h.realms[c.realm as usize - 1]);
        lasting.filter(|r| r.fallen.is_none_or(|f| f > 301)).map(|r| r.name.clone()).collect()
    }

    fn own(h: &History) -> Vec<&Event> {
        h.events.iter().filter(|e| e.own).collect()
    }

    fn id(h: &History, name: &str) -> u32 {
        h.realms.iter().rposition(|r| r.name == name).unwrap() as u32 + 1
    }

    #[test]
    fn a_wish_of_every_kind_happens_in_its_year() {
        let names = standing();
        let (a, b) = (names[0].as_str(), names[1].as_str());
        for kind in [
            Happening::War,
            Happening::Siege,
            Happening::Conquest,
            Happening::Union,
            Happening::Collapse,
            Happening::Rebellion,
            Happening::Plague,
            Happening::Settlement,
            Happening::Founding,
            Happening::Abandonment,
        ] {
            let (realm, other) = match kind {
                Happening::Rebellion | Happening::Settlement => (a, "Lastholm"),
                Happening::Founding => ("Lastholm", ""),
                Happening::Collapse | Happening::Plague => (a, ""),
                Happening::Abandonment => ("", ""),
                _ => (a, b),
            };
            let mut one = Wish { text: "It was so.".into(), ..wish(300, kind, &realm.to_uppercase(), other) };
            if kind == Happening::Rebellion || kind == Happening::Founding || kind == Happening::Settlement {
                one.realm = realm.into();
            }
            if kind == Happening::Abandonment {
                let (_, plain, _) = wished(Vec::new());
                let seat = plain.realms[id(&plain, a) as usize - 1].seats.iter().rfind(|s| s.0 < 300).unwrap().1;
                one.tile = Some(seat);
            }
            let (_, _, h) = wished(vec![one]);
            assert_eq!(h.refused, [], "{kind:?}");
            let told = own(&h);
            assert_eq!(told.len(), 1, "{kind:?}");
            assert_eq!((told[0].year, told[0].text.as_str()), (300, "It was so."));
            assert!(told[0].kind == kind || (kind == Happening::Siege && told[0].kind == Happening::Conquest));
            let fell = |n: &str| h.realms[id(&h, n) as usize - 1].fallen == Some(300);
            match kind {
                Happening::War => assert_eq!((told[0].realm, told[0].other), (id(&h, a), id(&h, b))),
                Happening::Conquest => assert!(fell(b) && !fell(a)),
                Happening::Union => assert!(fell(a) && !fell(b)),
                Happening::Collapse => assert!(fell(a)),
                Happening::Rebellion => {
                    let new = &h.realms[id(&h, "Lastholm") as usize - 1];
                    assert_eq!((new.founded, new.parent), (300, id(&h, a)));
                }
                Happening::Founding => assert_eq!(h.realms[id(&h, "Lastholm") as usize - 1].founded, 300),
                Happening::Settlement => {
                    assert!(h.settlements.iter().any(|s| s.name == "Lastholm" && s.founded == 300));
                }
                Happening::Abandonment => {
                    assert!(h.settlements.iter().any(|s| s.tile == told[0].tile && s.abandoned == Some(300)));
                }
                _ => {}
            }
        }
    }

    #[test]
    fn a_war_wished_for_is_ended_by_a_wish_and_a_note_changes_nothing() {
        let names = standing();
        // The two farthest down the list needn't meet, so this may take a landing.
        let (a, b) = (names[0].as_str(), names[names.len() - 1].as_str());
        let (_, _, h) = wished(vec![wish(301, Happening::Peace, b, a), wish(300, Happening::War, a, b)]);
        assert_eq!(h.refused, []);
        let told: Vec<_> = own(&h).iter().map(|e| (e.year, e.kind)).collect();
        assert_eq!(told, [(300, Happening::War), (301, Happening::Peace)]);

        let note = Wish { year: 300, realm: a.into(), text: "A comet was seen.".into(), ..Wish::default() };
        let nowhere = Wish { year: 310, text: "Winter lasted.".into(), ..Wish::default() };
        let (_, plain, h) = wished(vec![note, nowhere]);
        assert_eq!(plain.territory, h.territory);
        assert_eq!(h.events.iter().filter(|e| !e.own).cloned().collect::<Vec<_>>(), plain.events);
        assert_eq!((own(&h)[0].kind, own(&h)[0].realm), (Happening::Note, id(&h, a)));
        assert_eq!((own(&h)[1].realm, own(&h)[1].tile), (0, NONE));
    }

    #[test]
    fn a_wish_that_cannot_happen_says_why() {
        let names = standing();
        let (_, plain, _) = wished(Vec::new());
        let gone = plain.realms.iter().find(|r| r.fallen.is_some_and(|f| f < 300)).unwrap();
        let later = plain.realms.iter().find(|r| r.founded > 310 && r.parent != 0).unwrap();
        let slip: String = names[0].chars().rev().skip(1).collect::<Vec<_>>().into_iter().rev().collect();
        let sea = (0..5400).find(|t| world(1, Shape::Continents, 90, 60).is_water(*t)).unwrap() as u32;
        let (_, _, h) = wished(vec![
            wish(300, Happening::War, &gone.name, &names[0]),
            wish(300, Happening::Collapse, &slip, ""),
            wish(300, Happening::War, &names[0], &names[0]),
            wish(300, Happening::Peace, &names[0], "Nobodyland"),
            wish(900, Happening::Collapse, &names[0], ""),
            Wish { tile: Some(sea), ..wish(300, Happening::Founding, "Atlantis", "") },
            wish(300, Happening::Founding, &names[1], ""),
            wish(300, Happening::War, "", &names[1]),
        ]);
        let why: Vec<&str> = h.refused.iter().map(|r| r.1.as_str()).collect();
        let fell = gone.fallen.unwrap();
        assert_eq!(h.refused.iter().map(|r| r.0).collect::<Vec<_>>(), [0, 1, 2, 3, 4, 5, 6, 7]);
        assert_eq!(why[0], format!("{} fell in {fell}, so it can't go to war in 300.", gone.name));
        assert_eq!(why[1], format!("No realm called {slip} stood in 300. Did you mean {}?", names[0]));
        assert_eq!(why[2], format!("The other side can't be {} too.", names[0]));
        assert_eq!(why[3], "No realm or settlement called Nobodyland stood in 300.");
        assert_eq!(why[4], "The history ends in 700, before 900.");
        assert!(why[5].starts_with("There is water at column "));
        assert_eq!(why[6], format!("{} already stood in 300. Give the new realm another name.", names[1]));
        assert_eq!(why[7], "Name the realm that is to go to war.");
        assert!(own(&h).is_empty() && h.territory == plain.territory);

        let (_, _, h) = wished(vec![wish(305, Happening::Collapse, &later.name, "")]);
        let founded = later.founded;
        assert_eq!(
            h.refused[0].1,
            format!("{} wasn't founded until {founded}, so it can't collapse in 305.", later.name)
        );
    }

    #[test]
    fn a_rename_is_told_everywhere_and_changes_nothing() {
        let w = world(1, Shape::Continents, 90, 60);
        let set = settings(1, 700, 12, 0.5);
        let start = [Start { name: "Oldmark".into(), tile: None }];
        let plain = simulate(&w, &set, &start, &Author::default());
        let town = plain.settlements[3].name.clone();
        let names = [("Oldmark".to_string(), "Vale".to_string()), (town, "Harrow".to_string())].into();
        let author = Author { names, wishes: vec![wish(100, Happening::Union, "Oldmark", "")], ..Author::default() };
        let h = simulate(&w, &set, &start, &author);
        check(&w, &h);
        assert_eq!((h.realms[0].name.as_str(), h.settlements[3].name.as_str()), ("Vale", "Harrow"));
        assert_eq!(h.territory, plain.territory);
        assert!(h.events.iter().all(|e| !e.text.contains("Oldmark")));
        assert_eq!(h.refused[0].1, "No realm called Oldmark stood in 100.");
    }

    #[test]
    fn renaming_a_land_leaves_the_names_of_its_towns_and_realms() {
        let mut w = world(1, Shape::Continents, 90, 60);
        let set = settings(1, 700, 12, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        let town = plain.settlements[0].name.clone();
        let made = std::mem::replace(&mut w.lands[0].name, town.clone());
        w.known.push(Known { kind: "landmass".into(), name: town.clone(), made, path: String::new(), own: false });
        let h = simulate(&w, &set, &[], &Author::default());
        assert_eq!(h.territory, plain.territory);
        let same = |a: &str, b: &str| a == b || (b == town && *a == format!("{town} II"));
        assert!(h.settlements.iter().zip(&plain.settlements).all(|(a, b)| same(&a.name, &b.name)));
        assert!(h.realms.iter().zip(&plain.realms).all(|(a, b)| a.name == b.name));
    }

    #[test]
    fn a_world_at_peace_still_changes() {
        for seed in 1..=3 {
            let w = world(seed, Shape::Continents, 90, 60);
            let h = simulate(&w, &settings(seed, 900, 12, 0.0), &[], &Author::default());
            let at = |year| {
                let mut owner = vec![0; w.grid.len()];
                h.territory.iter().filter(|c| c.year <= year).for_each(|c| owner[c.tile as usize] = c.realm);
                owner
            };
            let (early, late) = (at(400), at(900));
            let held = late.iter().filter(|o| **o != 0).count();
            assert!(early.iter().zip(&late).filter(|(a, b)| a != b).count() * 2 > held);
        }
    }

    #[test]
    fn neighbors_seldom_look_alike() {
        let (mut alike, mut pairs) = (0, 0);
        for seed in 1..=6 {
            let w = world(seed, Shape::Continents, 90, 60);
            let h = simulate(&w, &settings(seed, 1000, 12, 0.5), &[], &Author::default());
            let mut owner = vec![0u32; w.grid.len()];
            let mut changes = h.territory.iter().peekable();
            for year in (0..=1000).step_by(50) {
                while let Some(c) = changes.next_if(|c| c.year <= year) {
                    owner[c.tile as usize] = c.realm;
                }
                let beside = |t: usize| w.grid.around(t).map(move |n| (t, n));
                let meets = (0..owner.len()).flat_map(beside).map(|(a, b)| (owner[a], owner[b]));
                for (a, b) in meets.filter(|(a, b)| 0 < *a && a < b).collect::<std::collections::BTreeSet<_>>() {
                    let gap = h.realms[a as usize - 1].color.abs_diff(h.realms[b as usize - 1].color);
                    alike += usize::from(gap.min(24 - gap) < 3);
                    pairs += 1;
                }
            }
        }
        assert!(alike * 25 < pairs, "{alike} of {pairs}");
    }
}
