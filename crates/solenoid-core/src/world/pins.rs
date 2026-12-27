//! [[worldbuilding-pack]], [[B15]] leanCore.
//! What the author wrote is true, and what they keep stays. A history is run as it would be and held against their pins;
//! where it agrees with one, that realm or settlement bears their name and nothing moves. Where it doesn't, it is run again
//! with that much put right, each in its year and at its place, until every pin is met or can't be. What the author wrote
//! is put right first, as if nothing had been kept: what was kept from a history came after what they had written for it, so
//! it is met by itself unless something else has changed.

use super::chance::Dice;
use super::chronicle::{same, years};
use super::finds::Past;
use super::ground::{is_harbor, Ground};
use super::history::{Seed, Sim, DAWN};
use super::*;
use std::cmp::Reverse;
use std::collections::{HashSet, VecDeque};

/// How many times a history is run at most: as it is, with the realms put right, with their towns, and what those moved.
const RUNS: usize = 6;
/// How far from what a settlement is written to be near it may lie.
const BESIDE: usize = 3;
/// How far from the tile a pin names its place may be moved to find land, or a hex of its own.
const NEAR: usize = 8;

/// Where and when a pin is to be met.
#[derive(Clone, Copy, Debug)]
struct Firm {
    tile: u32,
    year: u32,
    /// Whether it must be that year, or may come sooner.
    exact: bool,
    /// The history does this by itself, so nothing round it is held back for it.
    natural: bool,
    /// It was left empty in the history it agrees with, and may be again.
    may_end: bool,
    /// For a realm: the place in the plan of first realms it takes, or one more than there is.
    seed: Option<usize>,
    /// For a realm: it broke from another.
    broke: bool,
}

/// A pin, or the first seat of one.
#[derive(Clone, Debug)]
struct Held {
    pin: Pin,
    /// The tile it was written to be at, whether that is land or not.
    asked: Option<u32>,
    /// Its place in `Author::pins`.
    of: usize,
    /// Its place in the author's own table of starts.
    start: Option<usize>,
    firm: Option<Firm>,
    /// It is about something the history made by itself under that very name.
    known: bool,
    /// Only the first seat of a realm, which nobody wrote of by itself.
    seat: bool,
    /// Whether its realm must be given it.
    give: bool,
    /// Why it can't be at all.
    why: Option<String>,
    /// What of it can't be, though it stands.
    but: Option<String>,
}

impl Held {
    fn realm(&self) -> bool {
        self.pin.kind == Pinned::Realm
    }

    fn year_fits(&self, year: u32) -> bool {
        self.pin.year.is_none_or(|y| y == year)
    }

    /// Written with a name and nothing to say when or where, so that the name decides what it is about.
    fn by_name(&self) -> bool {
        self.pin.made.is_none()
            && self.pin.tile.is_none()
            && self.pin.year.is_none()
            && self.start.is_none()
            && !self.seat
    }

    /// Written with no place at all, so that any will do.
    fn anywhere(&self) -> bool {
        self.pin.made.is_none() && self.asked.is_none() && !self.seat && !self.known
    }

    /// Written to be somewhere it had to move from already.
    fn aside(&self) -> bool {
        let at = self.firm.map(|f| f.tile).or(self.pin.tile);
        self.pin.made.is_none() && !self.seat && !self.known && self.asked.is_some() && at != self.asked
    }

    /// Kept from a history, which says all of what, where and when.
    fn kept(&self) -> bool {
        self.pin.made.is_some() && self.pin.tile.is_some() && self.pin.year.is_some()
    }

    /// Written by hand rather than kept from a history, so that it stands for good.
    fn by_hand(&self) -> bool {
        self.pin.made.is_none() && self.pin.year.is_none() && !self.seat && !self.known
    }
}

/// The pins of a history, as far as they are settled.
pub(super) struct Holds {
    held: Vec<Held>,
    /// Whether what was kept from a history is being put right too, or only what was written.
    awake: bool,
    /// No settlement is built on a tile by itself until this year.
    hush: Vec<u32>,
    /// Those to be put right, by year.
    due: Vec<(u32, usize)>,
    /// The author's renames, and the pins' names, which nothing else may wear.
    pub(super) names: names::Renames,
    pub(super) starts: Vec<Start>,
}

/// How the pins fare while a history runs.
#[derive(Default)]
pub(super) struct Kept {
    /// The realm (1 the first) or settlement (0 the first) that meets each.
    met: Vec<Option<usize>>,
    /// Which settlements are not to be left empty but by a wish.
    pub(super) safe: Vec<bool>,
    town_made: Vec<String>,
    realm_made: Vec<String>,
    /// The plan's seed each realm came of.
    seed_of: Vec<Option<usize>>,
    /// The pin the next realm founded, or settlement built, is to meet.
    pub(super) next_realm: Option<usize>,
    next_town: Option<usize>,
    /// The seed the next realm founded comes of.
    pub(super) next_seed: Option<usize>,
    due: usize,
    given: HashSet<usize>,
}

fn dry(w: &World, tile: u32) -> bool {
    !w.is_water(tile as usize)
}

/// The nearest tile that will do, the lowest of equals.
fn nearest(w: &World, to: u32, reach: usize, fits: impl Fn(u32) -> bool) -> Option<u32> {
    if fits(to) {
        return Some(to);
    }
    let near = w.grid.within(to as usize, reach).into_iter().map(|t| t as u32).filter(|t| fits(*t));
    near.min_by_key(|t| (w.grid.distance(to as usize, *t as usize), *t))
}

impl Holds {
    pub(super) fn new(w: &World, settings: &Settings, starts: &[Start], author: &Author) -> Holds {
        let mut held: Vec<Held> = Vec::new();
        for (of, pin) in author.pins.iter().enumerate() {
            let mut pin = Pin { name: pin.name.trim().to_string(), ..pin.clone() };
            let blank = |s: &Option<String>| s.as_ref().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            (pin.made, pin.realm, pin.capital) = (blank(&pin.made), blank(&pin.realm), blank(&pin.capital));
            pin.near = blank(&pin.near);
            let asked = pin.tile;
            let mut why = None;
            if pin.name.is_empty() {
                why = Some("It has no name.".to_string());
            } else if held.iter().any(|h| h.pin.kind == pin.kind && same(&h.pin.name, &pin.name)) {
                let kind = if pin.kind == Pinned::Realm { "realm" } else { "settlement" };
                why = Some(format!("Another {kind} is called {} already.", pin.name));
            } else if let Some(y) = pin.year.filter(|y| *y > settings.years) {
                why = Some(format!("The history ends in {}, before {} was founded in {y}.", settings.years, pin.name));
            }
            if let Some(t) = pin.tile.filter(|_| why.is_none()) {
                pin.tile = (t as usize).lt(&w.grid.len()).then(|| nearest(w, t, NEAR, |t| dry(w, t))).flatten();
                if pin.tile.is_none() {
                    why = Some(match (t as usize) < w.grid.len() {
                        true => format!("There is no land within {NEAR} tiles of where {} is written to be.", pin.name),
                        false => format!("{} is written to be off the map.", pin.name),
                    });
                }
            }
            held.push(Held {
                asked,
                pin,
                of,
                start: None,
                firm: None,
                known: false,
                seat: false,
                give: false,
                why,
                but: None,
            });
        }
        for h in held.iter_mut().filter(|h| h.realm() && h.why.is_none()) {
            h.start = starts.iter().position(|s| same(&s.name, &h.pin.name));
        }
        // A pin says what a made name is told as, over an older rename of it.
        let made: HashSet<&str> = held.iter().filter_map(|h| h.pin.made.as_deref()).collect();
        let mut names: names::Renames =
            author.names.iter().filter(|n| !made.contains(n.0.as_str())).map(|(a, b)| (a.clone(), b.clone())).collect();
        for h in held.iter().filter(|h| h.why.is_none()) {
            // No made name holds a line break, so these only keep other names off theirs. One kept under the name it was made
            // with needs no such room while it is met by itself.
            if !h.kept() || h.pin.made.as_ref() != Some(&h.pin.name) {
                names.insert(format!("\n{}", h.of), h.pin.name.clone());
            }
            if let Some(capital) = h.pin.capital.as_ref().filter(|_| !h.kept()) {
                names.insert(format!("\n{} seat", h.of), capital.clone());
            }
        }
        let mut holds = Holds { held, awake: false, hush: Vec::new(), due: Vec::new(), names, starts: starts.to_vec() };
        holds.index(w);
        holds
    }

    pub(super) fn is_empty(&self) -> bool {
        self.held.is_empty()
    }

    /// Whether a pin has a say yet in what is put right.
    fn heard(&self, h: &Held) -> bool {
        self.awake || !h.kept()
    }

    /// Counts a pin as met by what stands there under its name for another reason, as a settlement that is kept and is a
    /// realm's first seat too.
    pub(super) fn share(&self, h: &History, kept: &mut Kept) {
        kept.met.resize(self.held.len(), None);
        for (p, held) in self.held.iter().enumerate().filter(|o| o.1.why.is_none()) {
            let written = held.pin.tile.zip(held.pin.year).filter(|_| held.kept());
            let at = held.firm.map(|f| (f.tile, f.year)).or(written);
            if let (None, Some(at)) = (kept.met[p], at) {
                let town = |s: &Settlement| (s.tile, s.founded) == at && s.name == held.pin.name;
                let realm = |r: &Realm| (r.seats[0].1, r.founded) == at && r.name == held.pin.name;
                kept.met[p] = match held.pin.kind {
                    Pinned::Settlement => h.settlements.iter().position(town),
                    Pinned::Realm => h.realms.iter().position(realm).map(|r| r + 1),
                };
            }
        }
    }

    /// Whether all that was kept is as it was.
    pub(super) fn kept_stands(&self, w: &World, h: &History, kept: &Kept) -> bool {
        let past = Past::new(w, h);
        self.held.iter().enumerate().filter(|o| o.1.kept() && o.1.why.is_none()).all(|(p, held)| {
            let Some(i) = kept.met[p] else { return false };
            if held.realm() {
                let (year, tile) = h.realms[i - 1].seats[0];
                let seat = past.town(tile, year).map(|t| t.name.as_str());
                return held.pin.capital.as_deref().is_none_or(|c| Some(c) == seat);
            }
            let Some(realm) = &held.pin.realm else { return true };
            let s = &h.settlements[i];
            let until = s.abandoned.unwrap_or(h.years);
            matches!(self.realm_called(realm, h, kept), Called::At(r) if past.first_held(s.tile, r, s.founded, until).is_some())
        })
    }

    pub(super) fn wake(&mut self) {
        self.awake = true;
        for h in self.held.iter().filter(|h| h.why.is_none() && h.kept()) {
            self.names.insert(format!("\n{}", h.of), h.pin.name.clone());
        }
    }

    fn index(&mut self, w: &World) {
        self.hush = vec![0; w.grid.len()];
        self.due.clear();
        for (i, h) in self.held.iter().enumerate() {
            let Some(f) = h.firm.filter(|_| h.why.is_none()) else { continue };
            if f.seed.is_none() {
                self.due.push((f.year, i));
            }
            if !h.realm() && !f.natural {
                self.hush[f.tile as usize] = self.hush[f.tile as usize].max(f.year);
                for n in w.grid.around(f.tile as usize) {
                    self.hush[n] = NONE;
                }
            }
        }
        // A realm that begins in a settlement's first year finds it standing.
        self.due.sort_by_key(|d| (d.0, self.held[d.1].realm(), d.1));
    }

    /// The plan of first realms with the pinned ones in it.
    pub(super) fn plan(&self, plan: &mut Vec<Seed>, last: u32) {
        for (i, seed) in plan.iter_mut().enumerate() {
            seed.at = Some(i);
        }
        let known = plan.len();
        for (p, h) in self.held.iter().enumerate().filter(|h| h.1.realm() && h.1.why.is_none() && self.heard(h.1)) {
            let asked = plan.iter().position(|s| s.start.is_some() && s.start == h.start);
            let taken = h.firm.and_then(|f| f.seed);
            if let Some(at) = asked.or(taken.filter(|at| *at < known)) {
                let seed = &mut plan[at];
                seed.pin = Some(p);
                seed.year = h.pin.year.unwrap_or(seed.year);
                seed.tile = h.firm.map(|f| f.tile).or(h.pin.tile).unwrap_or(seed.tile);
            } else if let (Some(f), Some(_)) = (h.firm, taken) {
                let (name, at) = (Some(h.pin.name.clone()), Some(plan.len()));
                plan.push(Seed { tile: f.tile, year: f.year.min(last), name, pin: Some(p), at, start: None });
            }
        }
    }

    /// Settles what the last run left open; answers whether another is needed.
    pub(super) fn settle(&mut self, w: &World, ground: &Ground, h: &History, kept: &Kept, seeds: usize) -> bool {
        let past = Past::new(w, h);
        for (p, held) in self.held.iter_mut().enumerate().filter(|o| o.1.firm.is_none() && o.1.by_name()) {
            held.known = kept.met[p].is_some();
        }
        let mut again = self.give_way();
        again |= self.settle_realms(&past, ground, kept, seeds);
        again |= self.make_room(w);
        again |= self.settle_towns(&past, ground, kept);
        if again {
            self.index(w);
        }
        again
    }

    /// Where the kept realms whose first seats have a name of their own begin.
    fn kept_seats(&self) -> HashSet<u32> {
        let named = |h: &&Held| h.realm() && h.kept() && h.why.is_none() && h.pin.capital.is_some() && self.heard(h);
        self.held.iter().filter(named).filter_map(|h| h.pin.tile).collect()
    }

    /// A realm that only had a name, and was given to one of the history's, leaves it to the one that was kept from it.
    fn give_way(&mut self) -> bool {
        if !self.awake {
            return false;
        }
        let kept: HashSet<(u32, u32)> = self
            .held
            .iter()
            .filter(|h| h.realm() && h.kept() && h.why.is_none())
            .filter_map(|h| h.pin.tile.zip(h.pin.year))
            .collect();
        let seats = self.kept_seats();
        let capitals: Vec<String> = self.held.iter().filter_map(|h| h.pin.capital.clone()).collect();
        let mut gave = false;
        for h in self.held.iter_mut().filter(|h| !h.realm() && h.anywhere()) {
            if h.firm.is_some_and(|f| seats.contains(&f.tile)) && !capitals.iter().any(|c| same(c, &h.pin.name)) {
                (h.firm, h.give) = (None, false);
                gave = true;
            }
        }
        for h in self.held.iter_mut().filter(|h| h.realm() && h.by_name() && !h.known) {
            if h.firm.is_some_and(|f| kept.contains(&(f.tile, f.year))) {
                h.firm = None;
                gave = true;
            }
        }
        gave
    }

    /// One hex holds one settlement at a time. Where one that stands for good shares its hex with one of a certain year, it
    /// is the one to move next door.
    fn make_room(&mut self, w: &World) -> bool {
        let awake = self.awake;
        let place = |h: &Held| {
            let at = h.firm.map(|f| f.tile).or(h.pin.tile);
            at.filter(|_| !h.realm() && h.why.is_none() && (awake || !h.kept()))
        };
        let is_seat = |h: &Held| {
            let of = |o: &Held| {
                o.realm()
                    && self.heard(o)
                    && o.why.is_none()
                    && o.pin.capital.as_ref().is_some_and(|c| same(c, &h.pin.name))
            };
            self.held.iter().any(of)
        };
        let seats: Vec<bool> = self.held.iter().map(is_seat).collect();
        let moves = |q: usize, h: &Held| (h.by_hand() || h.anywhere() || h.aside()) && !seats[q];
        let mut moved = false;
        for q in 0..self.held.len() {
            let Some(at) = place(&self.held[q]).filter(|_| moves(q, &self.held[q])) else { continue };
            let others: HashSet<u32> =
                self.held.iter().enumerate().filter(|o| o.0 != q).filter_map(|o| place(o.1)).collect();
            if !self.held.iter().enumerate().any(|(i, o)| i != q && (i < q || !moves(i, o)) && place(o) == Some(at)) {
                continue;
            }
            let here = &mut self.held[q];
            (here.firm, here.give) = (None, false);
            if let Some(asked) = here.asked {
                here.pin.tile = nearest(w, asked, NEAR, |t| dry(w, t) && !others.contains(&t));
                if here.pin.tile.is_none() {
                    here.why = Some(format!("There is no room left near where {} is written to be.", here.pin.name));
                }
            }
            moved = true;
        }
        moved
    }

    fn settle_realms(&mut self, past: &Past, ground: &Ground, kept: &Kept, seeds: usize) -> bool {
        let (w, h) = (past.w, past.h);
        let mut again = false;
        let mut taken: HashSet<usize> =
            kept.met.iter().zip(&self.held).filter(|m| m.1.realm() && self.heard(m.1)).filter_map(|m| *m.0).collect();
        let mut extra = seeds + self.held.iter().filter(|p| p.firm.is_some_and(|f| f.seed >= Some(seeds))).count();
        let natural = |r: usize| realm_as_it_is(h, kept, r);
        for p in 0..self.held.len() {
            let here = &self.held[p];
            if !here.realm() || here.why.is_some() || here.firm.is_some() || !self.heard(here) {
                continue;
            }
            // A realm's first seat may be a settlement written about by itself.
            let seat = self.held[p].pin.capital.clone().and_then(|c| self.town_called(&c));
            // Places others speak of are not to be had for the asking.
            let heard = self.held.iter().filter(|o| self.heard(o));
            let spoken: HashSet<u32> = heard.filter_map(|o| o.firm.map(|f| f.tile).or(o.pin.tile)).collect();
            let here = &self.held[p];
            let mut tile =
                here.pin.tile.or(seat.and_then(|s| self.held[s].pin.tile.or(self.held[s].firm.map(|f| f.tile))));
            // Which may be written to be near something.
            let near = seat.filter(|_| tile.is_none()).and_then(|s| Some((s, self.held[s].pin.near.clone()?)));
            match near.as_ref().map(|(s, n)| self.beside(*s, n, h, kept)) {
                Some(Beside::Later) => {
                    again = true;
                    continue;
                }
                Some(Beside::At(by)) => {
                    tile = next_to(w, by, |t| !spoken.contains(&t), |_| (false, false));
                    if let Some((s, n)) = near {
                        self.anchor(s, &n, h, kept);
                    }
                }
                _ => {}
            }
            let here = &self.held[p];
            let right = |r: &&Realm| here.year_fits(r.founded) && tile.is_none_or(|t| r.seats[0].1 == t);
            let met = kept.met[p].filter(|r| here.known || right(&&h.realms[*r - 1]));
            let mut firm = met.map(natural);
            if firm.is_none() {
                again = true;
                let made = here.pin.made.as_ref();
                let was_seat = |r: &Realm| tile.is_none_or(|t| r.seats.iter().any(|s| s.1 == t));
                let free = |r: &usize| !taken.contains(r);
                let all = (1..=h.realms.len()).filter(free);
                // The one it was kept from, though its seat has moved since; or, with no place or year of its own, the
                // largest of the first realms.
                let same_one = made.and_then(|made| {
                    all.clone().find(|r| {
                        let realm = &h.realms[*r - 1];
                        kept.realm_made[*r - 1] == *made && here.year_fits(realm.founded) && was_seat(realm)
                    })
                });
                let mut all = all.filter(|r| !spoken.contains(&h.realms[*r - 1].seats[0].1));
                let any = || {
                    if tile.is_some() || here.start.is_some() {
                        return None;
                    }
                    if here.pin.year.is_some_and(|y| y > 0) {
                        return all.find(|r| here.year_fits(h.realms[*r - 1].founded));
                    }
                    let mut size = vec![0u64; h.realms.len() + 1];
                    h.census.iter().for_each(|c| size[c.realm as usize] += u64::from(c.tiles));
                    let ours = |r: &usize| kept.seed_of[*r - 1].is_some_and(|s| s < seeds) && !self.is_start(kept, *r);
                    let first = all.filter(|r| ours(r) && here.year_fits(h.realms[*r - 1].founded));
                    first.max_by_key(|r| (size[*r], Reverse(*r)))
                };
                let found = same_one.or_else(any);
                taken.extend(found);
                firm = found.map(natural);
            }
            let here = &self.held[p];
            if firm.is_none() {
                let year = here.pin.year.unwrap_or(0);
                let others: Vec<u32> = h
                    .realms
                    .iter()
                    .filter(|r| r.founded <= year.max(DAWN) && r.fallen.is_none_or(|f| f > year))
                    .map(|r| r.seats[0].1)
                    .collect();
                let free = |s: &u32| past.holder(*s, year) == 0 && !spoken.contains(s);
                let away =
                    |s: &u32| others.iter().map(|o| w.grid.distance(*o as usize, *s as usize)).min().unwrap_or(0);
                let sites = || ground.sites.iter().copied().take(ground.sites.len() / 2 + 1);
                let spot = tile
                    .or_else(|| sites().filter(free).max_by_key(away))
                    .or_else(|| ground.sites.iter().copied().filter(|s| !spoken.contains(s)).max_by_key(away))
                    .or_else(|| {
                        (0..w.grid.len() as u32).filter(|t| dry(w, *t) && !spoken.contains(t)).max_by_key(away)
                    });
                let Some(tile) = spot else {
                    self.held[p].why = Some(format!("There is nowhere for {} to begin.", here.pin.name));
                    continue;
                };
                // It takes the place of the nearest first realm that nobody wrote of, so there are as many as there were.
                let (mut seed, mut year) = (None, year);
                if year == 0 && here.start.is_none() {
                    let spare = (1..=h.realms.len()).filter(|r| {
                        kept.seed_of[*r - 1].is_some_and(|s| {
                            s < seeds && !self.held.iter().any(|o| o.firm.is_some_and(|f| f.seed == Some(s)))
                        }) && !taken.contains(r)
                            && !self.is_start(kept, *r)
                    });
                    let near = |r: &usize| w.grid.distance(h.realms[*r - 1].seats[0].1 as usize, tile as usize);
                    let spare = spare.min_by_key(|r| (near(r), *r));
                    taken.extend(spare);
                    // In the year of the one it takes the place of, where it has none of its own.
                    year = here.pin.year.or(spare.map(|r| h.realms[r - 1].founded)).unwrap_or(0);
                    seed = spare.and_then(|r| kept.seed_of[r - 1]).or_else(|| {
                        extra += 1;
                        Some(extra - 1)
                    });
                }
                let clash = self.held.iter().enumerate().find(|(q, o)| {
                    let at = o.firm.filter(|_| o.realm() && *q != p && o.why.is_none());
                    at.is_some_and(|f| f.tile == tile && f.year == year)
                });
                if let Some((_, other)) = clash {
                    self.held[p].why = Some(format!("{} begins in the same place and year.", other.pin.name));
                    continue;
                }
                firm = Some(Firm { tile, year, exact: true, natural: false, may_end: true, seed, broke: false });
                again = true;
            }
            self.held[p].firm = firm;
        }
        // The names of their first seats: a pin of their own where the author wrote one.
        for p in 0..self.held.len() {
            let here = &self.held[p];
            let (Some(capital), Some(f)) = (here.pin.capital.clone().filter(|_| here.realm()), here.firm) else {
                continue;
            };
            if here.why.is_some() || !self.heard(here) {
                continue;
            }
            let stood = past.town(f.tile, f.year).filter(|t| f.natural && t.abandoned.is_none_or(|a| a >= f.year));
            // A settlement that already bears another of their names is not to be called this as well.
            let other = |year: u32| {
                let there = |(q, o): (usize, &Held)| {
                    let met = kept
                        .met
                        .get(q)
                        .copied()
                        .flatten()
                        .filter(|_| o.firm.is_none() && !o.anywhere())
                        .map(|i| &h.settlements[i]);
                    let written = o.pin.tile.zip(o.pin.year).filter(|_| o.firm.is_none());
                    let at = o.firm.map(|t| (t.tile, t.year)).or(met.map(|s| (s.tile, s.founded))).or(written);
                    at == Some((f.tile, year))
                };
                let named = |o: &Held| !o.realm() && o.why.is_none() && self.heard(o) && !same(&o.pin.name, &capital);
                self.held.iter().enumerate().any(|(q, o)| named(o) && there((q, o)))
            };
            let stood = stood.filter(|t| !other(t.founded));
            let year = stood.map_or(f.year, |t| t.founded);
            // Nor can two that stand for good share its hex.
            let for_good = |o: &Held| !o.realm() && o.why.is_none() && o.by_hand();
            let own = self.town_called(&capital);
            let seat_of_another = |o: &Held| {
                let names = |r: &Held| {
                    r.realm()
                        && self.heard(r)
                        && r.why.is_none()
                        && r.pin.capital.as_ref().is_some_and(|c| same(c, &o.pin.name))
                };
                self.held.iter().any(names)
            };
            let there = |(q, o): (usize, &Held)| {
                Some(q) != own && for_good(o) && o.firm.is_some_and(|t| t.tile == f.tile) && seat_of_another(o)
            };
            let settled = own.and_then(|s| self.held[s].firm).is_some_and(|t| t.tile == f.tile);
            let crowded = !settled && self.held.iter().enumerate().any(there);
            if other(year) || crowded {
                let but = format!("{} begins in a settlement with another name than {capital}.", here.pin.name);
                (self.held[p].but, self.held[p].pin.capital) = (Some(but), None);
                continue;
            }
            let (of, name) = (here.of, here.pin.name.clone());
            let town = Firm {
                tile: f.tile,
                year,
                exact: true,
                natural: stood.is_some(),
                may_end: stood.is_some(),
                seed: None,
                broke: false,
            };
            let rival = self.held.iter().enumerate().find(|(q, o)| {
                let seat = o.pin.capital.as_ref().is_some_and(|c| same(c, &capital));
                *q < p && o.realm() && o.why.is_none() && seat && o.firm.is_some_and(|t| t.tile != f.tile)
            });
            if let Some((_, rival)) = rival {
                let rival = &rival.pin.name;
                self.held[p].but =
                    Some(format!("{capital} is where {rival} begins, so {name} is ruled from another town at first."));
                self.held[p].pin.capital = None;
                continue;
            }
            match self.town_called(&capital) {
                Some(s) if self.held[s].firm.is_some_and(|t| t.tile == f.tile && t.year <= f.year) => {
                    // It has to stand until the realm that begins there does.
                    let gone = kept.met.get(s).copied().flatten().and_then(|i| h.settlements[i].abandoned);
                    if let Some(firm) =
                        self.held[s].firm.as_mut().filter(|t| t.may_end && gone.is_some_and(|g| g < f.year))
                    {
                        firm.may_end = false;
                        again = true;
                    }
                }
                Some(s) => {
                    let seat = &mut self.held[s];
                    if seat.pin.tile.is_some_and(|t| t != f.tile) {
                        self.held[p].but = Some(format!("{capital} is written to be somewhere else than where {name} begins, so {name} is ruled from another town at first."));
                        self.held[p].pin.capital = None;
                        continue;
                    }
                    if let Some(y) = seat.pin.year.filter(|y| *y > f.year) {
                        seat.pin.year = None;
                        let from = f.year;
                        seat.but = Some(format!(
                            "{name} was ruled from {capital} from {from}, so it can't have been founded in {y}."
                        ));
                    }
                    let own = seat.pin.year;
                    let fits = own.is_none_or(|y| y == year);
                    seat.firm = Some(if fits {
                        town
                    } else {
                        Firm { year: own.unwrap_or(year), natural: false, may_end: false, ..town }
                    });
                    let there = kept.met.get(s).copied().flatten().map(|i| &h.settlements[i]);
                    again |= !(fits && there.is_some_and(|t| (t.tile, t.founded) == (f.tile, year)));
                }
                None => {
                    let pin = Pin { name: capital.clone(), ..Pin::default() };
                    self.held.push(Held {
                        asked: pin.tile,
                        pin,
                        of,
                        start: None,
                        firm: Some(town),
                        known: false,
                        seat: true,
                        give: false,
                        why: None,
                        but: None,
                    });
                    if !stood.is_some_and(|t| t.name == capital) {
                        again = true;
                        self.names.insert(format!("\n{of} seat"), capital);
                    }
                }
            }
        }
        again
    }

    fn settle_towns(&mut self, past: &Past, ground: &Ground, kept: &Kept) -> bool {
        let (w, h) = (past.w, past.h);
        let mut dice = Dice::of(w.seed, "pins");
        let mut again = false;
        let met = |p: usize| kept.met.get(p).copied().flatten();
        let mut taken: HashSet<usize> = (0..self.held.len())
            .filter(|p| !self.held[*p].realm() && self.heard(&self.held[*p]))
            .filter_map(met)
            .collect();
        let firm: HashSet<(u32, u32)> =
            self.held.iter().filter(|p| !p.realm()).filter_map(|p| p.firm.map(|f| (f.tile, f.year))).collect();
        taken.extend(
            (0..h.settlements.len()).filter(|i| firm.contains(&(h.settlements[*i].tile, h.settlements[*i].founded))),
        );
        // Those that say most about where they are choose first.
        let mut order: Vec<usize> = (0..self.held.len())
            .filter(|p| !self.held[*p].realm() && self.held[*p].why.is_none() && self.heard(&self.held[*p]))
            .collect();
        order.sort_by_key(|p| {
            (met(*p).is_none(), self.held[*p].pin.tile.is_none(), self.held[*p].pin.realm.is_none(), *p)
        });
        // One beside another waits for it to have its place.
        let (mut order, mut waited) = (VecDeque::from(order), 0);
        while let Some(p) = order.pop_front() {
            let places = self.held.iter().filter(|o| !o.realm() && self.heard(o));
            let mut spoken = self.kept_seats();
            spoken.extend(places.filter_map(|o| o.firm.map(|f| f.tile).or(o.pin.tile)));
            let here = self.held[p].clone();
            let found = met(p).map(|i| &h.settlements[i]);
            let realm = here.pin.realm.as_ref().map(|name| self.realm_called(name, h, kept));
            let near = here.pin.near.as_ref().filter(|_| here.pin.tile.is_none()).map(|n| self.beside(p, n, h, kept));
            if matches!(near, Some(Beside::Later)) && here.firm.is_none() && found.is_none() && waited < order.len() {
                waited += 1;
                order.push_back(p);
                continue;
            }
            waited = 0;
            if let Some(firm) = &mut self.held[p].firm {
                // Left empty by the history though the author never said so.
                let lost = found.is_some_and(|s| s.abandoned.is_some() && !wished_empty(h, s));
                if firm.may_end && here.by_hand() && lost {
                    firm.may_end = false;
                    again = true;
                }
            } else {
                let of_realm = |s: &Settlement| match &realm {
                    Some(Called::At(r)) => {
                        past.first_held(s.tile, *r, s.founded, s.abandoned.unwrap_or(h.years)).is_some()
                    }
                    _ => true,
                };
                let harbor = |s: &Settlement| here.pin.harbor.is_none_or(|x| x == s.harbor);
                let mut own = found
                    .filter(|s| here.year_fits(s.founded) && here.pin.tile.is_none_or(|t| t == s.tile))
                    .filter(|s| {
                        here.pin.tile.is_some() || here.pin.made.is_some() || here.known || !spoken.contains(&s.tile)
                    })
                    .map(|s| (s, false));
                if own.is_none() && here.pin.tile.is_none() {
                    if matches!(realm, Some(Called::Later)) || matches!(near, Some(Beside::Later)) {
                        // Its realm isn't there yet: the next run has it.
                        again = true;
                        continue;
                    }
                    // One the history makes by itself will do: the largest there is.
                    let will_do = |(i, s): &(usize, &Settlement)| {
                        !taken.contains(i)
                            && !spoken.contains(&s.tile)
                            && here.year_fits(s.founded)
                            && s.abandoned.is_none()
                            && harbor(s)
                            && of_realm(s)
                            && match near {
                                Some(Beside::At(t)) => {
                                    (1..=BESIDE).contains(&w.grid.distance(t as usize, s.tile as usize))
                                }
                                _ => true,
                            }
                    };
                    let size = |s: &Settlement| s.people.last().copied().unwrap_or(0.0);
                    let all = h.settlements.iter().enumerate().filter(will_do);
                    if let Some((i, s)) = all.max_by(|a, b| size(a.1).total_cmp(&size(b.1)).then(b.0.cmp(&a.0))) {
                        taken.insert(i);
                        own = Some((s, true));
                    }
                }
                let firm = if let Some((s, unnamed)) = own {
                    let ended = s.abandoned.is_some() && !wished_empty(h, s);
                    again |= unnamed || (ended && here.by_hand());
                    let may_end = ended && !here.by_hand();
                    Some(Firm {
                        tile: s.tile,
                        year: s.founded,
                        exact: true,
                        natural: true,
                        may_end,
                        seed: None,
                        broke: false,
                    })
                } else {
                    again = true;
                    self.free_place(p, past, ground, &realm, &near, &mut dice)
                };
                if let (Some(Beside::At(_)), Some(name)) = (near, &here.pin.near) {
                    self.anchor(p, name, h, kept);
                }
                match firm {
                    Some(_) => self.held[p].firm = firm,
                    None => self.held[p].why = Some(format!("There is no room left for {}.", here.pin.name)),
                }
            }
            // Its realm has to have held it at some time.
            let (Some(realm), Some(f)) = (realm, self.held[p].firm) else { continue };
            match realm {
                Called::At(r) if !self.held[p].give => {
                    let until = found.and_then(|s| s.abandoned).unwrap_or(h.years);
                    if past.first_held(f.tile, r, f.year, until).is_none() {
                        self.held[p].give = true;
                        again = true;
                    }
                }
                _ => {}
            }
        }
        again
    }

    /// A tile and a year for a settlement the history has nothing for: its own tile, or the best place its realm comes to
    /// hold, or the best there is.
    fn free_place(
        &self,
        p: usize,
        past: &Past,
        ground: &Ground,
        realm: &Option<Called>,
        near: &Option<Beside>,
        dice: &mut Dice,
    ) -> Option<Firm> {
        let (w, h, pin) = (past.w, past.h, &self.held[p].pin);
        // Where the others are; and those kept from a history, when, since one hex may have held one after another.
        let when = |pin: &Pin| pin.year.filter(|_| pin.made.is_some());
        let place = |o: &Held| o.firm.map(|f| f.tile).or(o.pin.tile.filter(|_| when(&o.pin).is_some()));
        let others =
            self.held.iter().enumerate().filter(|(q, o)| *q != p && !o.realm() && o.why.is_none() && self.heard(o));
        let ours: Vec<(u32, Option<u32>)> = others.filter_map(|(_, o)| Some((place(o)?, when(&o.pin)))).collect();
        let made =
            |tile, year| Firm { tile, year, exact: true, natural: false, may_end: false, seed: None, broke: false };
        let century = |dice: &mut Dice| dice.below(h.years.min(100) as usize + 1) as u32;
        let r = if let Some(Called::At(r)) = realm { *r } else { 0 };
        // When the land came to its realm, or to anyone.
        let reached = |tile: u32| match r {
            0 => past.first_year_held(tile).filter(|y| *y <= 100),
            r => past.first_held(tile, r, 0, h.years),
        };
        if let Some(t) = pin.tile {
            let mine = when(pin);
            let shares = |o: Option<u32>| o.is_some() && mine.is_some() && o != mine;
            let clear = |t: u32| dry(w, t) && !ours.iter().any(|o| o.0 == t && !shares(o.1));
            let tile = nearest(w, self.held[p].asked.unwrap_or(t), NEAR, clear)?;
            return Some(made(tile, pin.year.unwrap_or_else(|| reached(tile).unwrap_or_else(|| century(dice)))));
        }
        let apart = |t: u32| !ours.iter().any(|o| w.grid.distance(o.0 as usize, t as usize) < 2);
        let empty = |t: u32| dry(w, t) && past.town(t, h.years).is_none();
        let shore = |t: u32| pin.harbor != Some(true) || is_harbor(w, t as usize);
        let held = |t: u32| match pin.year {
            Some(y) => past.holder(t, y) == r,
            None => reached(t).is_some(),
        };
        let all = || ground.sites.iter().copied().chain((0..w.grid.len() as u32).filter(|t| dry(w, *t)));
        let ask = |f: &dyn Fn(u32) -> bool| all().find(|t| f(*t));
        // Beside what it is written to be near: a free hex on the same land first.
        let by = near.as_ref().and_then(|n| if let Beside::At(t) = n { Some(*t) } else { None });
        let next_to = by.and_then(|by| {
            let free = |t: u32| !ours.iter().any(|o| o.0 == t);
            next_to(w, by, free, |t| (!empty(t) || !(r == 0 || held(t)), !shore(t)))
        });
        let tile = next_to
            .or_else(|| ask(&|t| held(t) && empty(t) && apart(t) && shore(t)))
            .or_else(|| ask(&|t| held(t) && empty(t) && apart(t)))
            .or_else(|| ask(&|t| empty(t) && apart(t) && shore(t)))
            .or_else(|| ask(&|t| empty(t) && !ours.iter().any(|o| o.0 == t)))
            .or_else(|| ask(&|t| !ours.iter().any(|o| o.0 == t)))?;
        Some(made(tile, pin.year.unwrap_or_else(|| reached(tile).unwrap_or_else(|| century(dice)))))
    }

    fn town_called(&self, name: &str) -> Option<usize> {
        self.held.iter().position(|h| !h.realm() && h.why.is_none() && self.heard(h) && same(&h.pin.name, name))
    }

    /// Where the thing a pin is written to be near is: another pin, or what the history has under that name.
    fn beside(&self, p: usize, name: &str, h: &History, kept: &Kept) -> Beside {
        let pin = |name: &str| {
            let there = |h: &&Held| h.why.is_none() && self.heard(h) && same(&h.pin.name, name);
            let towns_first = |realm: bool| self.held.iter().position(|h| h.realm() == realm && there(&h));
            towns_first(false).or_else(|| towns_first(true))
        };
        if let Some(q) = pin(name).filter(|q| *q != p) {
            if let Some(f) = self.held[q].firm {
                return Beside::At(f.tile);
            }
            // Two or more near one another begin with the first of them, which then goes where it will.
            let (mut at, mut round) = (q, vec![p]);
            while let Some(next) = self.held[at].pin.near.as_ref().filter(|_| !round.contains(&at)).and_then(|n| pin(n))
            {
                round.push(at);
                at = next;
            }
            return if at == p && round.iter().min() == Some(&p) { Beside::Nothing } else { Beside::Later };
        }
        let town = h.settlements.iter().rposition(|s| same(&s.name, name));
        let town = town.or_else(|| kept.town_made.iter().position(|m| same(m, name)));
        if let Some(i) = town.filter(|i| kept.met.get(p) != Some(&Some(*i))) {
            return Beside::At(h.settlements[i].tile);
        }
        let realm = h.realms.iter().position(|r| same(&r.name, name));
        let realm = realm.or_else(|| kept.realm_made.iter().position(|m| same(m, name)));
        realm.map_or(Beside::Nothing, |r| Beside::At(h.realms[r].seats[0].1))
    }

    /// Holds what a settlement was put beside where it is, though the runs to come should move everything else.
    fn anchor(&mut self, p: usize, name: &str, h: &History, kept: &Kept) {
        if self.held.iter().any(|o| o.why.is_none() && self.heard(o) && same(&o.pin.name, name)) {
            return;
        }
        let town = h.settlements.iter().rposition(|s| same(&s.name, name));
        let town = town.or_else(|| kept.town_made.iter().position(|m| same(m, name)));
        let (kind, name, firm) = if let Some(s) = town.map(|i| &h.settlements[i]) {
            let may_end = s.abandoned.is_some();
            let (tile, year) = (s.tile, s.founded);
            let firm = Firm { tile, year, exact: true, natural: true, may_end, seed: None, broke: false };
            (Pinned::Settlement, s.name.clone(), firm)
        } else {
            let realm = h.realms.iter().position(|r| same(&r.name, name));
            let Some(r) = realm.or_else(|| kept.realm_made.iter().position(|m| same(m, name))) else { return };
            (Pinned::Realm, h.realms[r].name.clone(), realm_as_it_is(h, kept, r + 1))
        };
        let of = self.held[p].of;
        self.names.insert(format!("\n{of} near"), name.clone());
        let pin = Pin { kind, name, ..Pin::default() };
        let (asked, start, firm) = (None, None, Some(firm));
        self.held.push(Held {
            pin,
            asked,
            of,
            start,
            firm,
            known: true,
            seat: true,
            give: false,
            why: None,
            but: None,
        });
    }

    fn realm_called(&self, name: &str, h: &History, kept: &Kept) -> Called {
        let named =
            |(_, h): &(usize, &Held)| h.realm() && h.firm.is_some() && h.why.is_none() && same(&h.pin.name, name);
        let mut pinned = self.held.iter().enumerate().filter(named).peekable();
        if pinned.peek().is_some() {
            let met = pinned.find_map(|(p, _)| kept.met.get(p).copied().flatten());
            return met.map_or(Called::Later, |r| Called::At(r as u32));
        }
        let told = h.realms.iter().position(|r| same(&r.name, name));
        told.or_else(|| kept.realm_made.iter().position(|m| same(m, name)))
            .map_or(Called::Never, |r| Called::At(r as u32 + 1))
    }

    /// Whether a first realm is one the author asked for in their table.
    fn is_start(&self, kept: &Kept, r: usize) -> bool {
        kept.seed_of[r - 1].is_some_and(|s| s < self.starts.len())
    }

    /// Whether a settlement stands further than it should from what it is written to be near.
    fn far_away(&self, p: usize, town: usize, w: &World, h: &History, kept: &Kept) -> bool {
        let held = &self.held[p];
        let near = held.pin.near.as_ref().filter(|_| !held.realm() && held.pin.tile.is_none());
        near.is_some_and(|n| match self.beside(p, n, h, kept) {
            Beside::At(t) => w.grid.distance(t as usize, h.settlements[town].tile as usize) > BESIDE,
            _ => false,
        })
    }

    /// Whether what a settlement is written to be near never was.
    fn nowhere_near(&self, p: usize, h: &History, kept: &Kept) -> bool {
        let held = &self.held[p];
        let near = held.pin.near.as_ref().filter(|_| !held.realm() && held.pin.tile.is_none());
        near.is_some_and(|n| {
            let itself = same(n, &held.pin.name);
            let pinned = self.held.iter().any(|o| o.why.is_none() && same(&o.pin.name, n));
            itself || (!pinned && matches!(self.beside(p, n, h, kept), Beside::Nothing))
        })
    }

    /// Why each pin that isn't met can't be.
    pub(super) fn unmet(&self, w: &World, h: &History, kept: &Kept) -> Vec<(usize, String)> {
        let past = Past::new(w, h);
        let mut out: Vec<(usize, String)> = Vec::new();
        for (p, held) in self.held.iter().enumerate() {
            let name = &held.pin.name;
            let met = kept.met.get(p).copied().flatten();
            let why = match (held.why.as_ref().or(held.but.as_ref()), met) {
                (Some(why), _) => Some(why.clone()),
                (None, None) => Some(format!("Nothing could be made of {name} without undoing another note.")),
                (None, Some(_)) if self.nowhere_near(p, h, kept) => {
                    let near = held.pin.near.as_deref().unwrap_or_default();
                    Some(format!("{name} is written to be near {near}, and there is no {near}."))
                }
                (None, Some(i)) if self.far_away(p, i, w, h, kept) => {
                    let near = held.pin.near.as_deref().unwrap_or_default();
                    Some(format!("{name} is written to be near {near}, but by its name or what else is written of it, it stands elsewhere."))
                }
                (None, Some(i)) if held.realm() => held.pin.capital.as_ref().and_then(|capital| {
                    let (year, tile) = h.realms[i - 1].seats[0];
                    let seat = past.town(tile, year).filter(|t| !same(&t.name, capital))?;
                    Some(format!(
                        "{name} begins at {}, not at {capital}, by what else is written of that place.",
                        seat.name
                    ))
                }),
                (None, Some(i)) => held.pin.realm.as_ref().and_then(|r| {
                    let s = &h.settlements[i];
                    let until = s.abandoned.unwrap_or(h.years);
                    match self.realm_called(r, h, kept) {
                        Called::At(at) if past.first_held(s.tile, at, s.founded, until).is_some() => None,
                        Called::At(at) => {
                            let realm = &h.realms[at as usize - 1];
                            let (from, to) = (realm.founded, realm.fallen.unwrap_or(h.years));
                            Some(format!(
                                "{name} stands, but was never held by {r}, which lasted {} from {from}.",
                                years(to - from)
                            ))
                        }
                        _ => Some(format!("{name} stands, but no realm called {r} ever did.")),
                    }
                }),
            };
            if let Some(why) = why.filter(|_| !out.iter().any(|o| o.0 == held.of)) {
                out.push((held.of, why));
            }
        }
        out.sort_by_key(|o| o.0);
        out
    }

    /// Brings the people of the settlements that say how many they are to that figure, unless they came to it already.
    pub(super) fn count_people(&self, h: &mut History, kept: &Kept) {
        for (p, held) in self.held.iter().enumerate().filter(|h| !h.1.realm()) {
            let Some(people) = held.pin.people.filter(|n| *n > 0).map(|n| n as f64) else { continue };
            let Some(i) = kept.met.get(p).copied().flatten() else { continue };
            let curve = &mut h.settlements[i].people;
            if curve.contains(&people) {
                continue;
            }
            let Some(last) = curve.iter().copied().rfind(|n| *n > 0.0) else { continue };
            for n in curve.iter_mut().filter(|n| **n > 0.0) {
                *n = (*n * people / last + 0.5).floor().max(1.0);
            }
        }
    }
}

/// The best land beside a tile: near, on the same land, and the least of what `faults` finds with it.
fn next_to(w: &World, by: u32, free: impl Fn(u32) -> bool, faults: impl Fn(u32) -> (bool, bool)) -> Option<u32> {
    let away = |t: u32| w.grid.distance(by as usize, t as usize);
    let other_land = |t: u32| w.land[t as usize] != w.land[by as usize];
    let all = (0..w.grid.len() as u32).filter(|t| *t != by && dry(w, *t) && free(*t));
    all.min_by_key(|t| (away(*t) > BESIDE, other_land(*t), faults(*t), away(*t), *t))
}

/// Where and when a realm (1 the first) begins in a history, to begin there again.
fn realm_as_it_is(h: &History, kept: &Kept, r: usize) -> Firm {
    let realm = &h.realms[r - 1];
    let (year, tile) = realm.seats[0];
    let (seed, broke) = (kept.seed_of[r - 1], realm.parent != 0);
    Firm { tile, year, exact: true, natural: true, may_end: true, seed, broke }
}

/// What a settlement is written to be near.
#[derive(Clone, Copy)]
enum Beside {
    At(u32),
    /// Another pin that has no place yet.
    Later,
    Nothing,
}

/// What a realm's name leads to in a history.
enum Called {
    At(u32),
    /// A pinned realm this run had not put right yet.
    Later,
    Never,
}

/// Whether the author asked for a settlement to be left empty.
fn wished_empty(h: &History, s: &Settlement) -> bool {
    let left = |e: &Event| e.own && e.kind == Happening::Abandonment && e.tile == s.tile && Some(e.year) == s.abandoned;
    h.events.iter().any(left)
}

pub(super) fn runs() -> usize {
    RUNS
}

impl Sim<'_> {
    /// The pin a settlement built now by itself meets, by its place and year or by the name it was made with.
    fn town_pin(&self, tile: u32, made: &str) -> Option<usize> {
        let year = self.year;
        let fits = |h: &Held| match h.firm {
            Some(f) => f.tile == tile && if f.exact { f.year == year } else { year <= f.year },
            None => match (h.pin.tile, &h.pin.made) {
                (Some(t), _) => t == tile && h.year_fits(year),
                (None, Some(m)) => m == made && h.year_fits(year),
                (None, None) => h.by_name() && same(&h.pin.name, made),
            },
        };
        self.first_pin(false, fits)
    }

    fn realm_pin(&self, seat: u32, made: &str) -> Option<usize> {
        let year = self.year;
        let fits = |h: &Held| match h.firm {
            Some(f) => f.seed.is_none() && f.tile == seat && f.year == year,
            None => {
                let named = h.pin.made.as_deref() == Some(made) && h.year_fits(year);
                let here = h.pin.tile.is_none_or(|t| t == seat);
                (named && here)
                    || (h.by_name() && same(&h.pin.name, made))
                    || (h.pin.tile == Some(seat) && h.pin.year.unwrap_or(0) == year)
            }
        };
        self.first_pin(true, fits)
    }

    /// The first open pin of a kind that fits, one the author wrote before one they kept.
    fn first_pin(&self, realms: bool, fits: impl Fn(&Held) -> bool) -> Option<usize> {
        let open = |p: usize, h: &Held| h.realm() == realms && h.why.is_none() && self.kept.met[p].is_none();
        let fit = |kept: bool| {
            let held = self.holds.held.iter().enumerate();
            held.into_iter().find(|(p, h)| h.kept() == kept && open(*p, h) && fits(h)).map(|h| h.0)
        };
        fit(false).or_else(|| fit(true))
    }

    /// Whether what is about to be made can be the one a pin means: under the name it was given, if any; and, until what was
    /// kept is being put right, the very one it was kept from, not another that happens to stand there.
    fn may_be(&self, p: usize, given: &Option<String>, made: &str, told: &str) -> bool {
        let held = &self.holds.held[p];
        let one = |name: &str| same(name, &held.pin.name) || held.pin.made.as_deref() == Some(name);
        given.as_ref().is_none_or(|g| one(g) || one(told)) && (self.holds.heard(held) || one(made) || one(told))
    }

    pub(super) fn begin_pins(&mut self) {
        self.kept.met = vec![None; self.holds.held.len()];
    }

    /// Names a settlement about to be built, and says whether it has a harbor and is to be kept from being left empty.
    pub(super) fn name_town(&mut self, tile: u32, given: Option<String>) -> (String, bool) {
        let made = match &given {
            Some(name) => name.clone(),
            None => self.namer.make(land::people_at(self.world, tile as usize), names::Kind::Town),
        };
        let mut name = given.clone().unwrap_or_else(|| self.namer.told(&made));
        let pin = self
            .kept
            .next_town
            .take()
            .or_else(|| self.town_pin(tile, &made).filter(|p| self.may_be(*p, &given, &made, &name)));
        let (mut harbor, mut safe) = (is_harbor(self.world, tile as usize), false);
        if let Some(p) = pin {
            let held = &self.holds.held[p];
            name.clone_from(&held.pin.name);
            harbor = held.pin.harbor.unwrap_or(harbor);
            safe = held.firm.is_some_and(|f| !f.may_end);
            self.kept.met[p] = Some(self.out.settlements.len());
        }
        self.kept.safe.push(safe);
        self.kept.town_made.push(made);
        (name, harbor)
    }

    pub(super) fn name_realm(&mut self, seat: u32, people: usize, given: Option<String>) -> String {
        let made = match &given {
            Some(name) => name.clone(),
            None => self.namer.make(people, names::Kind::Realm),
        };
        let mut name = self.namer.told(&made);
        let pin = self
            .kept
            .next_realm
            .take()
            .or_else(|| self.realm_pin(seat, &made).filter(|p| self.may_be(*p, &given, &made, &name)));
        if let Some(p) = pin {
            name.clone_from(&self.holds.held[p].pin.name);
            self.kept.met[p] = Some(self.out.realms.len() + 1);
        }
        self.kept.realm_made.push(made);
        let seed = self.kept.next_seed.take();
        self.kept.seed_of.push(seed);
        name
    }

    /// Whether a site is to be left alone for now, for a settlement the author has near it or on it later.
    pub(super) fn hushed(&self, tile: u32) -> bool {
        self.year < self.holds.hush[tile as usize]
    }

    /// Puts right, at the end of a year, what the author wrote of it and the year did not bring by itself; and, once their
    /// wishes have been `wished`, what was kept from a history, which may have come of one of those.
    pub(super) fn keep_pins(&mut self, wished: bool) {
        let from = self.kept.due;
        let these = self.holds.due[from..].iter().take_while(|d| d.0 <= self.year).count();
        for at in from..from + these {
            let (_, p) = self.holds.due[at];
            if self.kept.met[p].is_some() || self.holds.held[p].kept() != wished {
                continue;
            }
            std::mem::swap(&mut self.dice, &mut self.wish_dice);
            if self.holds.held[p].realm() {
                self.bring_realm(p);
            } else {
                self.bring_town(p);
            }
            std::mem::swap(&mut self.dice, &mut self.wish_dice);
        }
        if wished {
            self.kept.due += these;
        }
        for p in 0..self.holds.held.len() {
            if self.holds.held[p].give && !self.kept.given.contains(&p) {
                self.bring_under(p);
            }
        }
    }

    fn bring_town(&mut self, p: usize) {
        let Some(tile) = self.holds.held[p].firm.map(|f| f.tile) else { return };
        // It may stand there already, as the seat of a realm that is written of too.
        let at = self.town_at[tile as usize] as usize;
        let name = &self.holds.held[p].pin.name;
        if self.out.settlements.get(at).is_some_and(|s| s.founded == self.year && s.name == *name) {
            self.kept.met[p] = Some(at);
            return;
        }
        let seat = self.is_seat(tile as usize);
        if self.town_at[tile as usize] != NONE {
            self.abandon(tile, false, &[]);
        }
        self.kept.next_town = Some(p);
        self.build(tile, Some(self.holds.held[p].pin.name.clone()));
        let r = self.owner[tile as usize];
        if seat {
            self.out.realms[r as usize - 1].capital = self.town_at[tile as usize] as usize;
        }
        self.tell_settlement(r, tile);
    }

    fn bring_realm(&mut self, p: usize) {
        let held = &self.holds.held[p];
        let Some(f) = held.firm else { return };
        let name = Some(held.pin.name.clone());
        let r = self.owner[f.tile as usize];
        if f.broke && r != 0 && !self.is_seat(f.tile as usize) && self.size(r) > 3 {
            self.survey(r);
            if self.owner[f.tile as usize] == r {
                self.kept.next_realm = Some(p);
                self.rebellion(r, Some(f.tile), name);
                return;
            }
        }
        self.found_first(&Seed { tile: f.tile, year: self.year, name, pin: Some(p), at: None, start: None });
    }

    /// Frees a tile a realm rules from, for another that is written to begin there.
    pub(super) fn clear_seat(&mut self, tile: u32) {
        if self.is_seat(tile as usize) {
            let r = self.owner[tile as usize];
            if self.move_seat(r).is_none() {
                self.wither(r);
            }
        }
    }

    /// Gives a settlement to the realm it is written to belong to, once both stand.
    fn bring_under(&mut self, p: usize) {
        let held = &self.holds.held[p];
        let Some(tile) =
            self.kept.met[p].map(|i| &self.out.settlements[i]).filter(|s| s.abandoned.is_none()).map(|s| s.tile)
        else {
            return;
        };
        let Some(name) = &held.pin.realm else { return };
        let named =
            |(_, h): &(usize, &Held)| h.realm() && h.why.is_none() && self.holds.heard(h) && same(&h.pin.name, name);
        let mut pinned = self.holds.held.iter().enumerate().filter(named).peekable();
        let r = if pinned.peek().is_some() {
            pinned.find_map(|(q, _)| self.kept.met[q]).map(|r| r as u32)
        } else {
            self.alive.iter().copied().find(|r| same(&self.out.realms[*r as usize - 1].name, name))
        };
        let Some(r) = r.filter(|r| self.lives(*r)) else { return };
        if self.owner[tile as usize] != r {
            if self.is_seat(tile as usize) && self.move_seat(self.owner[tile as usize]).is_none() {
                return;
            }
            self.give(tile, r);
            for n in self.world.grid.around(tile as usize) {
                if self.owner[n] == 0 && !self.world.is_water(n) && !self.ground.barren[n] {
                    self.give(n as u32, r);
                }
            }
            self.hold(r, tile);
        }
        self.kept.given.insert(p);
    }
}

#[cfg(test)]
mod tests {
    use super::super::history::simulate;
    use super::super::history::tests::{check, settings, world};
    use super::super::land::Shape;
    use super::*;

    fn with(pins: Vec<Pin>) -> Author {
        Author { pins, ..Author::default() }
    }

    fn town(name: &str) -> Pin {
        Pin { name: name.into(), ..Pin::default() }
    }

    fn realm(name: &str) -> Pin {
        Pin { kind: Pinned::Realm, ..town(name) }
    }

    /// The pins a person who kept these from a history would have.
    fn kept_towns(h: &History, which: impl Iterator<Item = usize>) -> Vec<Pin> {
        let pin = |s: &Settlement| Pin {
            made: Some(s.name.clone()),
            tile: Some(s.tile),
            year: Some(s.founded),
            harbor: Some(s.harbor),
            people: s.people.last().map(|n| *n as usize),
            ..town(&s.name)
        };
        which.filter_map(|i| h.settlements.get(i)).map(pin).collect()
    }

    fn kept_realms(h: &History, which: impl Iterator<Item = usize>) -> Vec<Pin> {
        let pin = |r: &Realm| Pin {
            made: Some(r.name.clone()),
            tile: Some(r.seats[0].1),
            year: Some(r.founded),
            capital: h
                .settlements
                .iter()
                .rfind(|s| s.tile == r.seats[0].1 && s.founded <= r.founded)
                .map(|s| s.name.clone()),
            ..realm(&r.name)
        };
        which.filter_map(|i| h.realms.get(i)).map(pin).collect()
    }

    /// Every pin is met, or is in `unmet` with a reason.
    fn check_pins(w: &World, h: &History, pins: &[Pin]) {
        assert!(h.unmet.windows(2).all(|u| u[0].0 < u[1].0) && h.unmet.iter().all(|u| u.0 < pins.len()));
        let past = Past::new(w, h);
        for (i, pin) in pins.iter().enumerate() {
            if let Some((_, why)) = h.unmet.iter().find(|u| u.0 == i) {
                assert!(why.ends_with('.') && why.len() > 12, "{why}");
                continue;
            }
            let far = |t: u32| pin.tile.map_or(0, |p| w.grid.distance(p as usize, t as usize));
            if pin.kind == Pinned::Realm {
                let r = h.realms.iter().find(|r| r.name == pin.name).unwrap_or_else(|| panic!("no realm for {pin:?}"));
                assert!(pin.year.is_none_or(|y| y == r.founded), "{pin:?} {}", r.founded);
                assert!(r.seats.iter().any(|s| far(s.1) <= NEAR), "{pin:?}");
                let seat = past.town(r.seats[0].1, r.founded).map(|t| t.name.as_str());
                assert!(pin.capital.is_none() || pin.capital.as_deref() == seat, "{pin:?} {seat:?}");
            } else {
                let named = |s: &&Settlement| s.name == pin.name && pin.year.is_none_or(|y| y == s.founded);
                let s = h.settlements.iter().find(named).unwrap_or_else(|| panic!("no settlement for {pin:?}"));
                assert!(far(s.tile) <= NEAR && pin.harbor.is_none_or(|x| x == s.harbor), "{pin:?} {s:?}");
                let for_good = pin.made.is_none() && pin.year.is_none() && !names_made(h, pin);
                assert!(s.abandoned.is_none() || !for_good, "{pin:?} left empty");
                if let Some(near) = pin.near.as_ref().filter(|_| pin.tile.is_none()) {
                    let there = |s: &&Settlement| same(&s.name, near);
                    let towns = h.settlements.iter().filter(there).map(|s| s.tile);
                    let realms = h.realms.iter().filter(|r| same(&r.name, near)).map(|r| r.seats[0].1);
                    let by: Vec<u32> = towns.chain(realms).collect();
                    let away = |t: u32| w.grid.distance(t as usize, s.tile as usize);
                    assert!(by.is_empty() || by.iter().any(|t| away(*t) <= BESIDE), "{pin:?} {s:?}");
                }
                // One told under another name than it was made with is found by that.
                let realm = |name: &String| h.realms.iter().position(|r| same(&r.name, name)).map(|r| r as u32 + 1);
                if let Some(r) = pin.realm.as_ref().and_then(realm) {
                    assert!(past.first_held(s.tile, r, s.founded, s.abandoned.unwrap_or(h.years)).is_some(), "{pin:?}");
                }
            }
        }
    }

    /// Whether a town pin says nothing but a name the generator itself could have made, which decides what it is about.
    fn names_made(_: &History, pin: &Pin) -> bool {
        let given = |n: &str| ["Ashport", "Low", "High", "Gull", "Thorpe", "Lone"].iter().any(|g| n.starts_with(g));
        pin.made.is_none() && pin.year.is_none() && !given(&pin.name) && !pin.name.chars().any(|c| c.is_ascii_digit())
    }

    fn told_alike(a: &History, b: &History) {
        assert_eq!((&a.territory, &a.census, &a.roads), (&b.territory, &b.census, &b.roads));
        assert_eq!((&a.realms, &a.settlements, &a.events), (&b.realms, &b.settlements, &b.events));
    }

    #[test]
    fn what_is_kept_from_a_history_changes_nothing() {
        let w = world(1, Shape::Continents, 90, 60);
        let set = settings(1, 700, 12, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        let mut pins = kept_towns(&plain, (0..plain.settlements.len()).step_by(3));
        pins.extend(kept_realms(&plain, (0..plain.realms.len()).step_by(2)));
        let h = simulate(&w, &set, &[], &with(pins.clone()));
        assert_eq!(h.unmet, []);
        told_alike(&h, &plain);
        // Under names of their own the same things happen.
        for (i, pin) in pins.iter_mut().enumerate().filter(|p| p.1.kind == Pinned::Settlement) {
            pin.name = format!("Thorpe {i}");
        }
        pins.retain(|p| p.kind == Pinned::Settlement);
        let h = simulate(&w, &set, &[], &with(pins.clone()));
        check_pins(&w, &h, &pins);
        assert_eq!((&h.territory, &h.census), (&plain.territory, &plain.census));
    }

    #[test]
    fn what_is_kept_stays_in_another_history() {
        let w = world(1, Shape::Continents, 90, 60);
        let first = simulate(&w, &settings(1, 700, 12, 0.5), &[], &Author::default());
        let mut pins = kept_towns(&first, (0..first.settlements.len()).step_by(9));
        pins.extend(kept_realms(&first, (0..first.realms.len()).step_by(6)));
        for (seed, realms, conflict) in [(2, 12, 0.5), (1, 20, 0.5), (1, 12, 0.0)] {
            let h = simulate(&w, &settings(seed, 700, realms, conflict), &[], &with(pins.clone()));
            check(&w, &h);
            check_pins(&w, &h, &pins);
            assert_eq!(h.unmet, []);
        }
    }

    #[test]
    fn a_name_is_enough() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 600, 10, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        let pins = vec![
            Pin { realm: Some("Tarsk".into()), ..town("Ashport") },
            Pin { harbor: Some(true), ..town("Gull Harbor") },
            Pin { capital: Some("High Tarsk".into()), ..realm("Tarsk") },
            Pin { people: Some(4321), ..town("Highmoor") },
        ];
        let h = simulate(&w, &set, &[], &with(pins.clone()));
        check(&w, &h);
        check_pins(&w, &h, &pins);
        assert_eq!(h.unmet, []);
        // Names alone, so the history is the one there was.
        assert_eq!(h.territory, plain.territory);
        assert_eq!(h.settlements.iter().find(|s| s.name == "Highmoor").unwrap().people.last(), Some(&4321.0));
        assert_eq!(h.realms.iter().filter(|r| r.name == "Tarsk").count(), 1);
    }

    #[test]
    fn a_name_the_history_made_is_about_that_very_thing() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 600, 10, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        for i in [0, 7, 40, 90] {
            let s = &plain.settlements[i];
            let h = simulate(&w, &set, &[], &with(vec![town(&s.name)]));
            assert_eq!(h.unmet, []);
            told_alike(&h, &plain);
        }
        for i in [0, 5, 14, 22] {
            let r = &plain.realms[i];
            let seat = plain.settlements.iter().rfind(|s| s.tile == r.seats[0].1 && s.founded <= r.founded).unwrap();
            let h = simulate(&w, &set, &[], &with(vec![Pin { capital: Some(seat.name.clone()), ..realm(&r.name) }]));
            assert_eq!(h.unmet, []);
            told_alike(&h, &plain);
        }
    }

    #[test]
    fn a_town_is_built_beside_what_it_is_written_to_be_near() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 600, 10, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        let (there, land) = (plain.settlements[12].name.clone(), plain.realms[2].name.clone());
        let near = |name: &str, by: &str| Pin { near: Some(by.into()), ..town(name) };
        let pins = vec![
            near("Low Ford", "Ashport"),
            town("Ashport"),
            near("Lower Ford", "low ford"),
            near("Highgate", &there.to_uppercase()),
            near("Lone Hill", &land),
            near("Gull Rock", "Nowhere"),
            near("High One", "High Other"),
            near("High Other", "High One"),
        ];
        let h = simulate(&w, &set, &[], &with(pins.clone()));
        check(&w, &h);
        check_pins(&w, &h, &pins);
        let why = "Gull Rock is written to be near Nowhere, and there is no Nowhere.".to_string();
        assert_eq!(h.unmet, [(5, why)]);
        let at = |n: &str| h.settlements.iter().find(|s| s.name == n).unwrap().tile as usize;
        assert!(w.grid.distance(at("Low Ford"), at("Ashport")) <= BESIDE);
        assert!(w.grid.distance(at("High One"), at("High Other")) <= BESIDE);
        assert!(w.grid.distance(at("Highgate"), at(&there)) <= BESIDE);
        assert!(at("Gull Rock") > 0);
    }

    /// What the author wrote and what they kept of the history that came of it give that history again.
    #[test]
    fn what_is_kept_beside_what_was_written_changes_nothing() {
        let w = world(1, Shape::Continents, 50, 34);
        let set = settings(1, 300, 5, 0.5);
        let land = (0..w.grid.len()).filter(|t| !w.is_water(*t)).nth(300).map(|t| t as u32);
        let starts = [Start { name: "Veymar".into(), tile: land }];
        let written = [
            Pin { tile: land, ..realm("Veymar") },
            Pin { harbor: Some(true), realm: Some("Veymar".into()), ..town("Ashport") },
            Pin { near: Some("Ashport".into()), ..town("Low Ford") },
            Pin { year: Some(120), ..town("Highmoor") },
        ];
        for n in 0..=written.len() {
            let first = simulate(&w, &set, &starts, &with(written[..n].to_vec()));
            let theirs = |p: &Pin| !written[..n].iter().any(|o| o.name == p.name);
            for step in [1, 3] {
                let mut pins = written[..n].to_vec();
                pins.extend(kept_towns(&first, (0..first.settlements.len()).step_by(step)).into_iter().filter(theirs));
                pins.extend(kept_realms(&first, (0..first.realms.len()).step_by(step)).into_iter().filter(theirs));
                let h = simulate(&w, &set, &starts, &with(pins));
                assert_eq!(h.unmet, first.unmet);
                told_alike(&h, &first);
            }
        }
    }

    #[test]
    fn a_place_and_a_year_are_kept_to() {
        let w = world(3, Shape::Continents, 90, 60);
        let set = settings(3, 600, 10, 0.5);
        let inland = |skip: usize| {
            let dry = |t: &usize| w.grid.within(*t, 2).iter().all(|n| !w.is_water(*n));
            (0..w.grid.len()).filter(dry).nth(skip).unwrap() as u32
        };
        let pins = vec![
            Pin { tile: Some(inland(40)), year: Some(222), ..town("Ashport") },
            Pin { tile: Some(inland(300)), year: Some(340), capital: Some("Ulm".into()), ..realm("Tarsk") },
            Pin { tile: Some(inland(500)), realm: Some("tarsk".into()), ..town("Low Ulm") },
            Pin { tile: Some(inland(700)), ..realm("Oldmark") },
        ];
        let starts = [Start { name: "Oldmark".into(), tile: Some(inland(10)) }];
        let wishes =
            vec![Wish { year: 350, kind: Some(Happening::War), realm: "Tarsk".into(), tile: None, ..Wish::default() }];
        let h = simulate(&w, &set, &starts, &Author { pins: pins.clone(), wishes, ..Author::default() });
        check(&w, &h);
        check_pins(&w, &h, &pins);
        assert_eq!((h.unmet.as_slice(), h.refused.as_slice()), (&[][..], &[][..]));
        let named = |n: &str| h.realms.iter().filter(|r| r.name == n).collect::<Vec<_>>();
        assert_eq!((named("Oldmark").len(), named("Oldmark")[0].seats[0].1), (1, inland(700)));
        assert_eq!(named("Tarsk")[0].seats[0], (340, inland(300)));
        assert_eq!(
            h.settlements.iter().find(|s| s.name == "Ashport").map(|s| (s.tile, s.founded)),
            Some((inland(40), 222))
        );
    }

    #[test]
    fn a_pin_that_cannot_be_says_why() {
        let w = world(1, Shape::Continents, 90, 60);
        let far_out = (0..w.grid.len()).find(|t| w.grid.within(*t, NEAR).iter().all(|n| w.is_water(*n)));
        let pins = vec![
            Pin { year: Some(900), ..town("Lateby") },
            Pin { realm: Some("Nowhere".into()), ..town("Lonely") },
            town("Lonely"),
            town(" "),
            Pin { tile: Some(9_999_999), ..town("Offing") },
            Pin { tile: far_out.map(|t| t as u32), ..town("Deepton") },
        ];
        let h = simulate(&w, &settings(1, 500, 8, 0.5), &[], &with(pins));
        let why: Vec<&str> = h.unmet.iter().map(|u| u.1.as_str()).collect();
        assert_eq!(why[0], "The history ends in 500, before Lateby was founded in 900.");
        assert_eq!(why[1], "Lonely stands, but no realm called Nowhere ever did.");
        assert_eq!(why[2], "Another settlement is called Lonely already.");
        assert_eq!(why[3], "It has no name.");
        assert_eq!(why[4], "Offing is written to be off the map.");
        assert!(far_out.is_none() || why[5] == "There is no land within 8 tiles of where Deepton is written to be.");
    }
}
