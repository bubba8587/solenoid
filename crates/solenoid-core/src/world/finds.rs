//! [[worldbuilding-pack]], [[B15]] leanCore.
//! What there is to find in a world: what its history left behind, and what lives and stands where nobody ever settled.
//! Each has the reason it is there and, for most, a clue to another.

use super::chance::Dice;
use super::chronicle::{fill, years, Words};
use super::land::people_at;
use super::names::{Kind, Namer};
use super::*;
use std::cmp::Reverse;
use std::collections::HashSet;

/// Land tiles to a find, and the most there can be.
const LAND_PER_FIND: usize = 25;
const MOST: usize = 1500;
/// The share of the finds each kind is held to before the others have had theirs, in `Trace`'s order.
const SHARES: [f64; 8] = [0.24, 0.18, 0.12, 0.13, 0.06, 0.11, 0.08, 0.08];
/// How far off, in tiles, a clue may point while there is something nearer to point at.
const NEAR: usize = 16;

/// A find that could be made: how it is named and told, and who and what it is about.
struct Lead {
    kind: Trace,
    /// The tile it goes by, and the fewest and most steps it may lie from it.
    by: u32,
    apart: (usize, usize),
    since: u32,
    weight: f64,
    /// {us} and {them}, 0 for none.
    realms: [u32; 2],
    people: usize,
    town: String,
    /// {who}, {what} or {count}, and the year or span the phrases call {from}.
    who: String,
    from: String,
    /// How a buried ruler's reign ended.
    more: String,
    names: &'static [&'static str],
    phrases: &'static [&'static str],
}

/// The history looked up by place: who held each tile when, and what stood there.
pub(super) struct Past<'a> {
    pub(super) w: &'a World,
    pub(super) h: &'a History,
    first: Vec<u32>,
    /// Each tile's changes together, in year order, from `first`.
    held: Vec<(u32, u32)>,
    /// Settlements by tile and then by year, as (tile, founded, place).
    stood: Vec<(u32, u32, usize)>,
}

impl<'a> Past<'a> {
    pub(super) fn new(w: &'a World, h: &'a History) -> Past<'a> {
        let mut first = vec![0u32; w.grid.len() + 1];
        for c in &h.territory {
            first[c.tile as usize + 1] += 1;
        }
        for t in 0..w.grid.len() {
            first[t + 1] += first[t];
        }
        let mut next = first.clone();
        let mut held = vec![(0, 0); h.territory.len()];
        for c in &h.territory {
            held[next[c.tile as usize] as usize] = (c.year, c.realm);
            next[c.tile as usize] += 1;
        }
        let mut stood: Vec<_> = h.settlements.iter().enumerate().map(|(i, s)| (s.tile, s.founded, i)).collect();
        stood.sort_unstable();
        Past { w, h, first, held, stood }
    }

    fn changes(&self, tile: usize) -> &[(u32, u32)] {
        &self.held[self.first[tile] as usize..self.first[tile + 1] as usize]
    }

    /// Who holds a tile at the end of a year; 0 is nobody.
    pub(super) fn holder(&self, tile: u32, year: u32) -> u32 {
        let changes = self.changes(tile as usize);
        changes[..changes.partition_point(|c| c.0 <= year)].last().map_or(0, |c| c.1)
    }

    pub(super) fn first_year_held(&self, tile: u32) -> Option<u32> {
        self.changes(tile as usize).iter().find(|c| c.1 != 0).map(|c| c.0)
    }

    /// The first year from one to another in which a realm holds a tile.
    pub(super) fn first_held(&self, tile: u32, r: u32, from: u32, to: u32) -> Option<u32> {
        if self.holder(tile, from) == r {
            return Some(from);
        }
        self.changes(tile as usize).iter().find(|c| c.1 == r && c.0 > from && c.0 <= to).map(|c| c.0)
    }

    /// The last realm to hold a tile before a year was out.
    fn last_holder(&self, tile: u32, year: u32) -> u32 {
        let past = self.changes(tile as usize).iter().rev().skip_while(|c| c.0 > year);
        past.map(|c| c.1).find(|r| *r != 0).unwrap_or(0)
    }

    /// The settlement on a tile that year, or the last one before it.
    pub(super) fn town(&self, tile: u32, year: u32) -> Option<&'a Settlement> {
        let after = self.stood.partition_point(|s| (s.0, s.1) <= (tile, year));
        let last = self.stood[..after].last().filter(|s| s.0 == tile)?;
        Some(&self.h.settlements[last.2])
    }

    fn realm(&self, r: u32) -> Option<&'a Realm> {
        self.h.realms.get((r as usize).wrapping_sub(1))
    }

    fn stands(&self, tile: u32) -> bool {
        self.town(tile, self.h.years).is_some_and(|s| s.abandoned.is_none())
    }
}

pub fn finds(w: &World, h: &History) -> Vec<Find> {
    let mut dice = Dice::of(w.seed, "finds");
    let mut namer = Namer::new(w.seed, "finds");
    let past = Past::new(w, h);
    let mut leads = Vec::new();
    ruins(&past, &mut leads);
    battlefields(&past, &mut leads);
    seats(&past, &mut leads);
    tombs(&past, &mut dice, &mut leads);
    graves(&past, &mut leads);
    relics(&past, &mut dice, &mut leads);
    wilds(&past, &mut dice, &mut namer, &mut leads);

    let land = (0..w.grid.len()).filter(|t| !w.is_water(*t)).count();
    let mut chosen = choose(&past, leads, land.div_ceil(LAND_PER_FIND).min(MOST), &mut dice);
    chosen.sort_by_key(|(lead, tile)| (lead.since, *tile));
    let points = point(w, &chosen, &mut dice);
    write(&past, &chosen, &points)
}

// ---- what history left ----

fn ruins(past: &Past, leads: &mut Vec<Lead>) {
    for s in &past.h.settlements {
        let Some(left) = s.abandoned else { continue };
        // Where people came back they built over the old place, and what is left of it lies beside the new one.
        let after = past.town(s.tile, past.h.years).filter(|t| t.founded > s.founded);
        let most = s.people.iter().copied().fold(0.0, f64::max);
        let holder = past.last_holder(s.tile, left);
        let told = |e: &&Event| e.kind == Happening::Abandonment && e.tile == s.tile;
        let from = past.h.events.partition_point(|e| e.year < left);
        let year = past.h.events[from..].iter().take_while(|e| e.year == left);
        let plague = year.clone().find(told).is_some_and(|e| !e.own && e.text.contains("plague"));
        let phrases: &[&str] = match () {
            _ if after.is_some() => &RUIN_BESIDE,
            _ if plague => &RUIN_OF_PLAGUE,
            _ if holder == 0 => &RUIN_OF_NOBODY,
            _ if most >= 3000.0 => &RUIN_LARGE,
            _ if s.harbor => &RUIN_HARBOR,
            _ => &RUIN,
        };
        let lived = f64::from(left - s.founded);
        leads.push(Lead {
            kind: Trace::Ruin,
            by: s.tile,
            apart: if after.is_some() { (1, 2) } else { (0, 0) },
            since: left,
            weight: if after.is_some() { 0.6 } else { 1.0 } + (most / 20_000.0).min(0.6) + (lived / 1000.0).min(0.4),
            realms: [holder, 0],
            people: people_at(past.w, s.tile as usize),
            town: s.name.clone(),
            who: thousands(most),
            from: after.map_or_else(|| years(left - s.founded), |t| t.name.clone()),
            more: String::new(),
            names: &["Ruins of {town}", "Old {town}", "Empty {town}"],
            phrases,
        });
    }
}

/// One field to a place fought over: its bloodiest day, a conquest before a siege and a siege before a march.
fn battlefields(past: &Past, leads: &mut Vec<Lead>) {
    let blood = |k: Happening| match k {
        Happening::Conquest => 3,
        Happening::Siege => 2,
        Happening::War => 1,
        _ => 0,
    };
    let mut fights: Vec<&Event> = past.h.events.iter().filter(|e| blood(e.kind) > 0 && e.other != 0).collect();
    fights.sort_by_key(|e| (e.tile, Reverse(blood(e.kind)), e.year));
    for here in fights.chunk_by(|a, b| a.tile == b.tile) {
        let worst = here[0];
        let (Some(town), Some(us)) = (past.town(worst.tile, worst.year), past.realm(worst.realm)) else { continue };
        let wars = here.iter().filter(|e| e.kind == Happening::War).count();
        let phrases: &[&str] = match worst.kind {
            _ if wars > 2 => &FIELD_OF_MANY,
            Happening::Conquest => &FIELD_OF_CONQUEST,
            Happening::Siege => &FIELD_OF_SIEGE,
            _ => &FIELD_OF_WAR,
        };
        leads.push(Lead {
            kind: Trace::Battlefield,
            by: worst.tile,
            apart: (1, 3),
            since: worst.year,
            weight: 0.3 + 0.2 * f64::from(blood(worst.kind)) + 0.05 * here.len().min(8) as f64,
            realms: [worst.realm, worst.other],
            people: us.people,
            town: town.name.clone(),
            who: in_words(wars),
            from: String::new(),
            more: String::new(),
            names: &["{town} Field", "Field of {town}", "Red Field of {town}", "{town} Bones"],
            phrases,
        });
    }
}

/// The seats of realms that have fallen, where no other realm is ruled from now.
fn seats(past: &Past, leads: &mut Vec<Lead>) {
    let living = past.h.realms.iter().filter(|r| r.fallen.is_none());
    let ruling: HashSet<u32> = living.filter_map(|r| r.seats.last()).map(|s| s.1).collect();
    for (i, r) in past.h.realms.iter().enumerate() {
        let Some(fallen) = r.fallen else { continue };
        for (k, &(from, tile)) in r.seats.iter().enumerate() {
            let until = r.seats.get(k + 1).map_or(fallen, |s| s.0);
            let Some(town) = past.town(tile, until).filter(|_| until >= from + 10 && !ruling.contains(&tile)) else {
                continue;
            };
            let phrases: &[&str] = match (past.stands(tile), until < fallen) {
                (true, false) => &SEAT_FALLEN,
                (true, true) => &SEAT_MOVED,
                (false, _) => &SEAT_EMPTY,
            };
            leads.push(Lead {
                kind: Trace::Capital,
                by: tile,
                apart: (0, 0),
                since: until,
                weight: 0.6 + (f64::from(until - from) / 400.0).min(0.8),
                realms: [i as u32 + 1, 0],
                people: r.people,
                town: town.name.clone(),
                who: String::new(),
                from: from.to_string(),
                more: String::new(),
                names: &["Old Court of {us}", "{town} Palace", "Empty Throne of {us}", "Hall of {us}"],
                phrases,
            });
        }
    }
}

/// One ruler of every realm: the founder or the last if they are worth it, or one who earned a name.
fn tombs(past: &Past, dice: &mut Dice, leads: &mut Vec<Lead>) {
    for (i, r) in past.h.realms.iter().enumerate() {
        let Some(&(_, tile)) = r.seats.first() else { continue };
        let Some(town) = past.town(tile, r.founded) else { continue };
        let dead: Vec<(usize, &Ruler)> = r.rulers.iter().enumerate().filter(|l| l.1.to.is_some()).collect();
        let named = |l: &(usize, &Ruler)| l.1.name.contains(", the ");
        let roll = dice.roll();
        let chosen = match () {
            _ if roll < 0.35 => dead.first(),
            _ if roll < 0.65 && r.fallen.is_some() => dead.last(),
            _ => dead.iter().find(|l| named(l)).or(dead.first()),
        };
        let Some(&(at, ruler)) = chosen else { continue };
        let ended = ruler.to.unwrap_or(past.h.years);
        let long = r.fallen.unwrap_or(past.h.years) - r.founded;
        if long < 25 || ruler.name.ends_with(", regent") {
            continue;
        }
        let last = r.fallen.is_some() && at + 1 == r.rulers.len();
        // One who lost a realm or gave it up lived on a while.
        let outlived = ["Lost", "Gave", "Stepped", "Overthrown"].iter().any(|e| ruler.end.starts_with(e));
        let phrases: &[&str] = match () {
            _ if last && !outlived => &TOMB_OF_LAST,
            _ if outlived => &TOMB_OF_DEPOSED,
            _ if at == 0 => &TOMB_OF_FOUNDER,
            _ => &TOMB,
        };
        let since = if outlived { ended + 1 + dice.below(12) as u32 } else { ended };
        leads.push(Lead {
            kind: Trace::Tomb,
            by: tile,
            apart: (1, 3),
            since: since.min(past.h.years),
            weight: 0.4 + (f64::from(long) / 500.0).min(0.8) + if named(&(at, ruler)) { 0.2 } else { 0.0 },
            realms: [i as u32 + 1, 0],
            people: r.people,
            town: town.name.clone(),
            // The phrases say who founded what.
            who: rulers::short(&ruler.name).trim_end_matches(" the Founder").to_string(),
            from: if outlived { ended } else { ruler.from }.to_string(),
            more: ruler.end.clone(),
            names: &["Tomb of {who}", "{who}'s Barrow", "Mound of {who}", "Grave of {who}"],
            phrases,
        });
    }
}

/// Where a plague began, and the two settlements near it that lost the most people to it.
fn graves(past: &Past, leads: &mut Vec<Lead>) {
    let every = past.h.census_every.max(1);
    for e in past.h.events.iter().filter(|e| e.kind == Happening::Plague && e.tile != NONE) {
        let before = (e.year.max(1) - 1) / every;
        let mut hit: Vec<(f64, &Settlement)> = Vec::new();
        for s in &past.h.settlements {
            let at = |i: u32| s.people.get(i as usize).copied().unwrap_or(0.0);
            let lost = 1.0 - at(before + 1) / at(before).max(1.0);
            let near = past.w.grid.distance(s.tile as usize, e.tile as usize) <= 12;
            if s.tile == e.tile && s.founded <= e.year && s.abandoned.is_none_or(|a| a >= e.year) {
                hit.push((2.0, s));
            } else if at(before) >= 300.0 && near && (0.15..1.0).contains(&lost) {
                hit.push((lost, s));
            }
        }
        hit.sort_by(|a, b| b.0.total_cmp(&a.0));
        for (lost, s) in hit.into_iter().take(3) {
            leads.push(Lead {
                kind: Trace::Grave,
                by: s.tile,
                apart: (1, 2),
                since: e.year,
                weight: 0.6 + 0.4 * lost.min(1.0),
                realms: [past.last_holder(s.tile, e.year), 0],
                people: people_at(past.w, s.tile as usize),
                town: s.name.clone(),
                who: String::new(),
                from: String::new(),
                more: String::new(),
                names: &["{town} Plague Pits", "Long Grave of {town}", "White Field of {town}"],
                phrases: &GRAVE,
            });
        }
    }
}

/// What was carried off or hidden when a realm fell.
fn relics(past: &Past, dice: &mut Dice, leads: &mut Vec<Lead>) {
    let grid = past.w.grid;
    let ends = [Happening::Conquest, Happening::Union, Happening::Collapse];
    for e in past.h.events.iter().filter(|e| ends.contains(&e.kind)) {
        let collapse = e.kind == Happening::Collapse;
        let (lost, won) = if collapse { (e.realm, 0) } else { (e.other, e.realm) };
        let Some(realm) = past.realm(lost).filter(|r| r.fallen == Some(e.year) && e.year >= r.founded + 40) else {
            continue;
        };
        let Some(&(_, seat)) = realm.seats.last() else { continue };
        let Some(town) = past.town(seat, e.year) else { continue };
        // What a conqueror takes is lost on the way to where the conqueror rules from.
        let rules = |r: &Realm| r.seats.iter().rfind(|s| s.0 <= e.year).map(|s| s.1 as usize);
        let home = past.realm(won).filter(|_| e.kind == Happening::Conquest).and_then(rules);
        let on_the_way = home.and_then(|home| {
            let ((c0, r0), (c1, r1)) = (grid.at(seat as usize), grid.at(home));
            grid.tile((c0 + c1) as i32 / 2, (r0 + r1) as i32 / 2).filter(|t| !past.w.is_water(*t))
        });
        let (names, phrases): (&'static [&str], &'static [&str]) = match e.kind {
            Happening::Conquest if on_the_way.is_some() => (RELICS[dice.below(RELICS.len())], &RELIC_CARRIED),
            Happening::Union => (RELICS[dice.below(RELICS.len())], &RELIC_OF_UNION),
            _ => (RELICS[dice.below(RELICS.len())], &RELIC_HIDDEN),
        };
        leads.push(Lead {
            kind: Trace::Relic,
            by: on_the_way.map_or(seat, |t| t as u32),
            apart: if on_the_way.is_some() { (0, 2) } else { (2, 5) },
            since: e.year,
            weight: 0.4 + (f64::from(e.year - realm.founded) / 500.0).min(0.8),
            realms: [lost, won],
            people: realm.people,
            town: town.name.clone(),
            who: names[1].to_string(),
            from: String::new(),
            more: String::new(),
            names: &names[..1],
            phrases,
        });
    }
}

// ---- what was always there ----

/// Lairs and wonders on land no realm ever held.
fn wilds(past: &Past, dice: &mut Dice, namer: &mut Namer, leads: &mut Vec<Lead>) {
    let w = past.w;
    let mut spots = Vec::new();
    for t in 0..w.grid.len() {
        if w.is_water(t) || past.changes(t).iter().any(|c| c.1 != 0) {
            continue;
        }
        let small = w.lands.get((w.land[t] as usize).wrapping_sub(1)).is_some_and(|l| l.tiles <= 12);
        let ground = match w.biome[t] {
            _ if small => ISLAND,
            _ if w.grid.around(t).any(|n| w.biome[n] == LAKE) => LAKESIDE,
            MOUNTAIN => PEAK,
            DESERT => SAND,
            ICE | TUNDRA => COLD,
            JUNGLE | RAINFOREST => GREEN,
            _ => OPEN,
        };
        let height = (w.elevation[t] / 4000.0).clamp(0.0, 0.5);
        spots.push((dice.roll() + height + if ground == OPEN { 0.0 } else { 0.3 }, t as u32, ground));
    }
    // Far more than can be chosen are never needed, and each takes a name.
    spots.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    spots.truncate(MOST.min(spots.len() / 6 + 8));
    for (weight, tile, ground) in spots {
        let lair = dice.chance(0.5);
        let among: Vec<&(&[&str], &[&str])> =
            if lair { LAIRS[ground].iter() } else { WONDERS[ground].iter() }.collect();
        let (names, phrases) = *among[dice.below(among.len())];
        let people = people_at(w, tile as usize);
        leads.push(Lead {
            kind: if lair { Trace::Lair } else { Trace::Wonder },
            by: tile,
            apart: (0, 0),
            since: 0,
            weight: 0.6 * weight,
            realms: [0, 0],
            people,
            town: String::new(),
            who: namer.name(people, Kind::River),
            from: String::new(),
            more: String::new(),
            names,
            phrases,
        });
    }
}

// ---- choosing, joining and telling ----

/// The best `most` of them, each on a tile of its own and, while there is room, two clear tiles from the next.
fn choose(past: &Past, leads: Vec<Lead>, most: usize, dice: &mut Dice) -> Vec<(Lead, u32)> {
    let (w, grid) = (past.w, past.w.grid);
    // A kind that has had its share gives way to the others, so the best of each comes before the dregs of any.
    let mut ranked: Vec<(f64, Lead)> = leads.into_iter().map(|l| (l.weight + dice.between(0.0, 0.2), l)).collect();
    ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut had = [0.0; 8];
    for (score, lead) in &mut ranked {
        let kind = lead.kind as usize;
        *score -= had[kind] / (SHARES[kind] * most as f64);
        had[kind] += 1.0;
    }
    ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut waiting: Vec<Lead> = ranked.into_iter().map(|r| r.1).collect();
    let mut near = vec![u8::MAX; grid.len()];
    let mut chosen = Vec::new();
    for room in [2u8, 1, 0] {
        let mut left = Vec::new();
        for lead in waiting {
            if chosen.len() >= most {
                return chosen;
            }
            let (by, (least, reach)) = (lead.by as usize, lead.apart);
            let mut spots = if reach == 0 { vec![by] } else { grid.within(by, reach) };
            spots.retain(|t| {
                near[*t] > room && !w.is_water(*t) && w.land[*t] == w.land[by] && grid.distance(by, *t) >= least
            });
            if reach > 0 {
                spots.retain(|t| !past.stands(*t as u32));
            }
            if spots.is_empty() {
                left.push(lead);
                continue;
            }
            let tile = *dice.pick(&spots);
            for t in grid.within(tile, 2) {
                near[t] = near[t].min(grid.distance(tile, t) as u8);
            }
            chosen.push((lead, tile as u32));
        }
        waiting = left;
    }
    chosen
}

/// The find each of them leads to, by its place in the list: one it has a realm, a war or a people in common with, else
/// one near, and rather a third than back to the one that led here.
fn point(w: &World, finds: &[(Lead, u32)], dice: &mut Dice) -> Vec<Option<usize>> {
    let mut points: Vec<Option<usize>> = vec![None; finds.len()];
    let mut led_to = vec![0.0; finds.len()];
    let at: Vec<(usize, usize)> = finds.iter().map(|f| w.grid.at(f.1 as usize)).collect();
    for i in 0..finds.len() {
        let (here, tile) = &finds[i];
        if dice.chance(0.1) {
            continue;
        }
        let mut best: Option<(f64, usize)> = None;
        for near in [true, false] {
            for (j, (there, other)) in finds.iter().enumerate() {
                let off = at[i].0.abs_diff(at[j].0).max(at[i].1.abs_diff(at[j].1));
                if j == i || (near && off > NEAR) {
                    continue;
                }
                let shared = here.realms.iter().filter(|r| **r != 0 && there.realms.contains(r)).count() as f64;
                let mut score = -0.25 * w.grid.distance(*tile as usize, *other as usize) as f64 - 1.5 * led_to[j];
                score += 3.0 * shared + if here.people == there.people { 0.7 } else { 0.0 };
                score += if there.since <= here.since { 1.0 } else { 0.0 };
                score -= if points[j] == Some(i) { 12.0 } else { 0.0 };
                if best.is_none_or(|b| score > b.0) {
                    best = Some((score, j));
                }
            }
            if best.is_some() {
                break;
            }
        }
        if let Some((_, j)) = best {
            points[i] = Some(j);
            led_to[j] += 1.0;
        }
    }
    points
}

fn write(past: &Past, chosen: &[(Lead, u32)], points: &[Option<usize>]) -> Vec<Find> {
    let mut words = Words::of(past.w.seed, "finds told");
    let mut taken: HashSet<String> = past.h.settlements.iter().map(|s| s.name.clone()).collect();
    let named = |r: u32| past.realm(r).map_or("", |r| r.name.as_str());
    let tell = |phrase: &str, lead: &Lead, more: &str| {
        let year = lead.since.to_string();
        let ruling =
            |r: u32| past.realm(r).and_then(|r| rulers::at(&r.rulers, lead.since)).map(|l| rulers::short(&l.name));
        let (lord, foe) = (ruling(lead.realms[0]).unwrap_or_default(), ruling(lead.realms[1]).unwrap_or_default());
        fill(phrase, |what| match what {
            "us" => named(lead.realms[0]),
            "them" => named(lead.realms[1]),
            "town" => &lead.town,
            "who" => &lead.who,
            "from" => &lead.from,
            "year" => &year,
            "lord" => &lord,
            "foe" => &foe,
            "end" => &lead.more,
            _ => more,
        })
    };
    let mut finds = Vec::with_capacity(chosen.len());
    for (lead, tile) in chosen {
        let mut name = tell(words.pick(lead.names), lead, "");
        if taken.contains(&name) {
            let other = lead.names.iter().map(|n| tell(n, lead, "")).find(|n| !taken.contains(n));
            name = other.unwrap_or_else(|| format!("{name}, {}", lead.since));
        }
        while !taken.insert(name.clone()) {
            name.push_str(" II");
        }
        let text = tell(words.pick(lead.phrases), lead, "");
        finds.push(Find { kind: lead.kind, name, tile: *tile, since: lead.since, text, leads: 0 });
    }
    for (i, to) in points.iter().enumerate() {
        let Some(to) = *to else { continue };
        let ((here, from), (there, onto)) = (&chosen[i], &chosen[to]);
        let shared = here.realms.iter().copied().find(|r| *r != 0 && there.realms.contains(r));
        let phrase = match here.kind {
            _ if there.since > here.since => words.pick(&CLUE_LATER),
            Trace::Lair | Trace::Wonder => words.pick(&CLUE_WILD),
            _ if shared.is_some() && words.chance(0.45) => words.pick(&CLUE_OF_REALM),
            Trace::Ruin | Trace::Capital => words.pick(&CLUE_HOUSE),
            Trace::Tomb => words.pick(&CLUE_GRAVE),
            // The first of them is over a door, and a plague pit has none.
            Trace::Grave => words.pick(&CLUE_GRAVE[1..]),
            _ => words.pick(&CLUE_FIELD),
        };
        let way = way(past.w, *from, *onto);
        let clue = fill(phrase, |what| match what {
            "us" => named(shared.unwrap_or(0)),
            "way" => way,
            _ => &finds[to].name,
        });
        finds[i].text.push(' ');
        finds[i].text.push_str(&clue);
        finds[i].leads = to as u32 + 1;
    }
    finds
}

/// Which way one tile lies from another, to an eighth of the compass.
pub(super) fn way(w: &World, from: u32, to: u32) -> &'static str {
    let ((x0, y0), (x1, y1)) = (w.grid.center(from as usize), w.grid.center(to as usize));
    let (east, south) = (x1 - x0, y1 - y0);
    // The tangent of 22.5 degrees: nearer an axis than that is that axis.
    let lean = |a: f64, b: f64| {
        if a.abs() < 0.414 * b.abs() {
            0
        } else if a > 0.0 {
            1
        } else {
            -1
        }
    };
    match (lean(east, south), lean(south, east)) {
        (0, -1) => "north",
        (1, -1) => "northeast",
        (1, 0) => "east",
        (1, 1) => "southeast",
        (0, 1) => "south",
        (-1, 1) => "southwest",
        (-1, 0) => "west",
        _ => "northwest",
    }
}

/// 12,300 people as "12,000", 840 as "800".
fn thousands(people: f64) -> String {
    let near = if people >= 2000.0 { 1000.0 } else { 100.0 };
    let n = ((people / near).floor() * near) as u64;
    if n >= 1000 {
        format!("{},{:03}", n / 1000, n % 1000)
    } else {
        n.to_string()
    }
}

fn in_words(n: usize) -> String {
    let words =
        ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
    words.get(n).map_or_else(|| n.to_string(), |w| w.to_string())
}

// ---- the phrases ----

const RUIN: [&str; 7] = [
    "{town} was a settlement of {us} until {year}, when the last families went.",
    "Roofless houses and a dry well are what is left of {town}, empty since {year}.",
    "Goats graze in the streets of {town}, which {us} let go in {year}.",
    "{town} lasted {from}, and its chimneys have stood alone since {year}.",
    "The gate of {town} is still barred from the inside, though nobody has lived here since {year}.",
    "People carried off the roofs of {town} when they left in {year}, and the rain did the rest.",
    "{town} paid its taxes to {us} to the end, which came in {year}.",
];
const RUIN_BESIDE: [&str; 5] = [
    "{town} stood here until {year}, and when people came back they built {from} beside it instead.",
    "The children of {from} are told not to play here, in what is left of {town}, empty since {year}.",
    "{from} was built from the stones of {town}, which was given up in {year}, and this is what nobody wanted.",
    "Before {from} there was {town}, whose last people left in {year}.",
    "The old wells of {town}, abandoned in {year}, are still open here, and {from} drinks from new ones.",
];
const RUIN_LARGE: [&str; 4] = [
    "{town} once held {who} people, and has held none since {year}.",
    "A market square for {who} people lies under the brambles at {town}, given up in {year}.",
    "It takes an hour to walk across what is left of {town}, a town of {who} in the days of {us}.",
    "{who} people lived in {town} at its height, and the last of them left in {year}.",
];
const RUIN_HARBOR: [&str; 3] = [
    "The quay of {town} still runs out into the water, though no ship has called since {year}.",
    "The boats of {town} rot in a row where they were pulled up in {year}.",
    "{town} was a harbor of {us} until {year}, and gulls have it now.",
];
const RUIN_OF_NOBODY: [&str; 3] = [
    "{town} answered to no realm, and none came to look when it emptied in {year}.",
    "Whoever lived at {town} was gone by {year}, and no realm kept a record of why.",
    "{town} was already outside every border when it was given up in {year}.",
];
const RUIN_OF_PLAGUE: [&str; 3] = [
    "The plague of {year} emptied {town}, and nobody dared to move back in.",
    "Every door in {town} has a white cross on it from the plague of {year}.",
    "{town} was shut up with the sick inside in {year}, and never opened again.",
];
const FIELD_OF_WAR: [&str; 5] = [
    "{us} and {them} met here in {year}, in their war over {town}, and the plow still turns up bones.",
    "A ditch full of broken spears marks where {us} came against {them} in {year}.",
    "Two armies camped on this ground in {year}, when {lord} of {us} marched on {town}.",
    "{them} buried its dead here in {year}, after a morning's fighting with {us}.",
    "Farmers from {town} won't cut the grass here, where {us} and {them} fought in {year}.",
];
const FIELD_OF_SIEGE: [&str; 5] = [
    "{lord} of {us} camped here to besiege {town} in {year}, and the earthworks are still plain to see.",
    "Round stones cut for the engines of {us} lie in the grass, left from the siege of {town} in {year}.",
    "The soldiers {us} lost before the walls of {town} in {year} lie in one long mound.",
    "A tunnel toward {town}, begun by {us} in {year}, stops halfway.",
    "Those who tried to slip out of {town} during the siege of {year} got as far as this.",
];
const FIELD_OF_CONQUEST: [&str; 5] = [
    "The last army of {them} died here in {year}, the day before {us} entered {town}.",
    "{them} ended on this field in {year}, beaten by {us}.",
    "The lords of {them} threw down their swords here when {us} took {town} in {year}, and some are still in the mud.",
    "{us} raised a pillar here in {year} to mark the end of {them}, and somebody has pushed it over.",
    "The guard of {foe}, the last ruler of {them}, was caught here in {year}, on the way out of {town}.",
];
const FIELD_OF_MANY: [&str; 4] = [
    "{town} was fought over in {who} wars, and the worst of it was here, between {us} and {them} in {year}.",
    "There have been {who} wars over {town}, and this ground has bones from all of them, the most from {year}.",
    "{us} and {them} fought here in {year}, on ground that {who} wars over {town} have crossed.",
    "So many armies have come this way to {town}, {who} wars of them, that the hill is half graves. The largest is from {year}.",
];
const SEAT_FALLEN: [&str; 5] = [
    "{us} was ruled from {town} from {from} to {year}, and the throne room has been locked since.",
    "Half of {town} is built from the stones of the palace that {us} was ruled from until {year}.",
    "The hall of the rulers of {us} stands open to the rain at {town}, as it has since the realm ended in {year}.",
    "Nobody in {town} will sleep in the old palace, where {lord}, the last ruler of {us}, sat until {year}.",
    "The arms of {us} are still over a gate in {town}, though the realm has been gone since {year}.",
];
const SEAT_MOVED: [&str; 4] = [
    "{us} was ruled from {town} until {year}, when the court moved away and left its hall to the pigeons.",
    "{lord} of {us} left {town} in {year}, in too much of a hurry to empty the cellars.",
    "{town} was the first city of {us} from {from} to {year}, and has kept the empty palace to show for it.",
    "A palace too large for {town} stands at the end of its main street, unused since {us} moved its court in {year}.",
];
const SEAT_EMPTY: [&str; 3] = [
    "{us} was ruled from {town} until {year}. Now the throne and the town around it are both gone.",
    "The steps of a palace climb to nothing here, where {town} was the capital of {us} from {from} to {year}.",
    "The rulers of {us} were crowned at {town} until {year}, in a hall that owls live in.",
];
const TOMB_OF_FOUNDER: [&str; 6] = [
    "{who}, who founded {us} in {from}, was buried here in {year} with a horse and a boat.",
    "The first ruler of {us}, {who}, lies under this mound, looking toward {town}.",
    "{who} began {us} at {town} in {from}, and asked to be buried outside its walls.",
    "Every ruler of {us} came here once to swear by {who}, who founded the realm in {from}.",
    "{who}, the founder of {us}, died in {year} and was walled up here with the masons still arguing about the bill.",
    "The door of this tomb names {who}, first of {us}, and curses whoever reads it aloud.",
];
const TOMB: [&str; 4] = [
    "{who} ruled {us} from {from} to {year}. The stone gives the end in a few words: {end}.",
    "Here lies {who} of {us}, crowned in {from}. Under the date, {year}, is cut: {end}.",
    "{who} was one of the rulers of {us}, and the only one people from {town} still bring flowers to. The stone says: {end}, {year}.",
    "Somebody has scratched a crown out of the stone over {who} of {us}. What is left reads: {end}, {year}.",
];
const TOMB_OF_DEPOSED: [&str; 4] = [
    "{who} lost {us} in {from}, and lived near {town} under another name until {year}.",
    "{who}, who ruled {us} until {from}, was buried here in {year} with nobody from the court present.",
    "The stone over {who} says ruler of {us}, though that had not been true since {from}.",
    "{who} kept bees here after {from}, having once ruled {us}, and died in {year}.",
];
const TOMB_OF_LAST: [&str; 5] = [
    "{who}, the last ruler of {us}, was buried here in secret when the realm ended in {year}.",
    "{us} ended with {who} in {year}, and a few who had served them both dug this grave by night.",
    "{who} ruled {us} until there was nothing left to rule, and was laid here in {year} without a crown.",
    "The tomb meant for all the rulers of {us} holds only one, {who}, who was its last in {year}.",
    "{who} died in {year}, the year {us} did, and somebody still leaves flowers.",
];
const GRAVE: [&str; 5] = [
    "The dead of the plague of {year} were brought out of {town} by the cartload and buried here.",
    "{town} buried so many here in {year} that nobody kept count.",
    "A wall with no gate closes off the ground where {town} laid its plague dead in {year}.",
    "The gravediggers of {town} are here too, under the last row of {year}.",
    "Lime from the plague of {year} still whitens the soil outside {town}, and nothing is planted in it.",
];
const RELICS: [&[&str]; 8] = [
    &["Crown of {us}", "crown"],
    &["Great Seal of {us}", "great seal"],
    &["Banner of {us}", "war banner"],
    &["Laws of {us}", "book of laws"],
    &["Bell of {us}", "bronze bell"],
    &["Sword of {us}", "sword of state"],
    &["Scepter of {us}", "scepter"],
    &["Treasury of {us}", "treasury"],
];
const RELIC_CARRIED: [&str; 4] = [
    "When {them} took {town} in {year}, the {who} of {us} was sent home by this road and never arrived.",
    "The wagon carrying the {who} of {us} to {them} went over the edge here in {year}.",
    "Soldiers of {them} buried the {who} of {us} here in {year}, meaning to come back for it.",
    "The {who} of {us} was stolen twice in {year}, by {them} from {town} and then from {them} on this road.",
];
const RELIC_HIDDEN: [&str; 4] = [
    "A steward of {us} hid its {who} here in {year}, the year the realm ended, and told nobody who lived.",
    "The {who} of {us} left {town} under a load of hay in {year} and got as far as this.",
    "When {us} ended in {year} its {who} was gone from {town}, and a shepherd's boy knew where.",
    "Three servants carried the {who} of {us} out of {town} in {year}, and one of them came back.",
];
const RELIC_OF_UNION: [&str; 3] = [
    "When {us} became part of {them} in {year}, some at {town} would not hand over its {who}, and hid it here.",
    "{them} asked for the {who} of {us} in {year} and was given a copy. This is the real one.",
    "The {who} of {us} had no use after {year}, when {them} took the realm in, and was buried with a small ceremony.",
];

/// The kinds of wild ground, as `LAIRS` and `WONDERS` are ordered.
const PEAK: usize = 0;
const SAND: usize = 1;
const COLD: usize = 2;
const GREEN: usize = 3;
const ISLAND: usize = 4;
const LAKESIDE: usize = 5;
const OPEN: usize = 6;

type Told = (&'static [&'static str], &'static [&'static str]);
const LAIRS: [&[Told]; 7] = [
    &[
        (&["{who} Eyrie", "Roost of {who}"], &[
            "Birds large enough to take a sheep nest on this ledge, which is why no realm ever ran a road below it.",
            "Something with wings has worn the rock smooth here, and the bones underneath are not all goats.",
        ]),
        (&["Giants' Stair of {who}", "{who} Kettle"], &[
            "Giants quarry this slope, by the look of it, and they have never let a realm hold the pass.",
            "Smoke comes from the cave mouth in winter, and the footprints outside are as long as a man.",
        ]),
    ],
    &[
        (&["{who} Sink", "Mouth of {who}"], &[
            "The sand here moves against the wind, and caravans that camped on it have not been seen again.",
            "A pit in the dunes swallows whatever steps on its edge, and something at the bottom is well fed.",
        ]),
        (&["{who} Nest", "Glass Den of {who}"], &[
            "Scorpions as long as a cart come out here at dusk, the reason every track across this desert bends.",
            "The sand around this den has been melted to glass, and it is still warm.",
        ]),
    ],
    &[
        (&["{who} Ice Den", "White Hollow of {who}"], &[
            "White bears winter here in numbers no hunter believes until he has seen them.",
            "Something under the ice knocks back when it is knocked on.",
        ]),
        (&["Howl of {who}", "{who} Run"], &[
            "Wolves the height of a pony keep this ground, and nobody has ever built on it.",
            "The pack that runs here has never met anyone who told it to stop.",
        ]),
    ],
    &[
        (&["{who} Coils", "Green Den of {who}"], &[
            "A snake old enough to have trees on its back sleeps across the only dry path.",
            "The trees here are hung with webs that would hold a horse, and one does.",
        ]),
        (&["{who} Thicket", "Court of {who}"], &[
            "Apes that use fire live here, and have watched every party that came to clear the land.",
            "Everything that hunts in this jungle goes around this thicket, and so should anyone else.",
        ]),
    ],
    &[
        (&["{who} Teeth", "Wreckers' Rock of {who}"], &[
            "Whatever lives in the sea cave here has a taste for rowboats, and nobody ever settled the island.",
            "A dozen wrecks lie around this island, and none of the crews was found.",
        ]),
        (&["{who} Haul-Out", "Singing Cove of {who}"], &[
            "Sailors hear singing from this cove and steer wide of it, and those who didn't are still here.",
            "Seals the size of boats hold this beach, and something larger comes ashore to eat them.",
        ]),
    ],
    &[
        (&["{who} Deep", "Drowned Den of {who}"], &[
            "Something in this lake takes swimmers and leaves their clothes folded on the bank.",
            "Fish nets set here come up cut, and once came up with a hand in them that had webbed fingers.",
        ]),
        (&["{who} Reeds", "Hag's House of {who}"], &[
            "An old woman has lived in these reeds longer than any record, and answers one question a visitor.",
            "Lights move in the reeds here on still nights, always a little farther off.",
        ]),
    ],
    &[
        (&["{who} Den", "Hollow of {who}"], &[
            "A bear with a broken spear in its shoulder has kept this valley empty for as long as anyone tells.",
            "The burrows here go down farther than a rope can, and nothing grazes near them.",
        ]),
        (&["{who} Camp", "Robbers' Rest at {who}"], &[
            "No realm ever held this ground, which suits the outlaws who have used it for generations.",
            "People who are wanted somewhere else meet here, and don't care to be joined.",
        ]),
    ],
];
const WONDERS: [&[Told]; 7] = [
    &[
        (&["Mount {who}", "{who} Horn"], &[
            "On a clear day three days' travel can be seen from this summit, and nobody has ever built on it.",
            "The mountain hums before a storm, loud enough to feel in the teeth.",
        ]),
        (&["{who} Window", "Eye of {who}"], &[
            "The wind has cut a hole through the ridge here, and on one morning of the year the sun comes up in it.",
            "The rock is pierced from side to side, and no two people agree on what they saw through it.",
        ]),
    ],
    &[
        (&["{who} Arch", "Gate of {who}"], &[
            "An arch of red rock stands alone in the sand, wide enough for an army to march through, though none has.",
            "Two pillars and a lintel of stone stand here, and no hand put them up.",
        ]),
        (&["Singing Sands of {who}", "{who} Wells"], &[
            "The dunes boom like drums at sunset, and nobody has found out why.",
            "Seven wells of sweet water lie in a ring here, a week from anywhere, dug by nobody.",
        ]),
    ],
    &[
        (&["Blue Cave of {who}", "{who} Lantern"], &[
            "The light inside this ice cave is blue at noon and green at midnight.",
            "A fire burns under the ice here, from gas or something older, and has never gone out.",
        ]),
        (&["{who} Stones", "Frozen Fleet of {who}"], &[
            "Shapes like ships stand locked in the ice, too large to have been built by anyone known.",
            "A field of round stones lies on the ice, and they are not where they were last year.",
        ]),
    ],
    &[
        (&["{who} Falls", "Thunder of {who}"], &[
            "A river drops out of the trees here into a pool nobody has found the bottom of.",
            "The roar of these falls can be heard a day away, and the way in takes three.",
        ]),
        (&["Great Tree of {who}", "{who} Pillar"], &[
            "Forty people could not join hands around this tree, and it is still growing.",
            "One tree stands over the whole forest here, with another forest in its branches.",
        ]),
    ],
    &[
        (&["{who} Rock", "Lone Tree of {who}"], &[
            "One tree grows on this island, and sailors have tied ribbons to it for longer than there have been realms.",
            "The island stands on a neck of stone, and at low water it looks about to walk.",
        ]),
        (&["{who} Smoke", "Warm Isle of {who}"], &[
            "Steam comes out of the ground here, and snow has never lain on it.",
            "The island smokes, a little more in some years than in others.",
        ]),
    ],
    &[
        (&["Mirror of {who}", "{who} Stillwater"], &[
            "The water by this shore never ripples, and shows the stars at noon.",
            "The lake is so clear here that people reach for stones forty feet down.",
        ]),
        (&["{who} Springs", "Bells of {who}"], &[
            "Hot springs run into the lake here, and the sick would come if there were a road.",
            "Bells are heard under the lake at dawn, though no town ever stood here to drown.",
        ]),
    ],
    &[
        (&["{who} Ring", "Dancers of {who}"], &[
            "A ring of standing stones is here, older than any people that has a name for it.",
            "Nineteen stones stand in a circle on the open ground, and counting them again gives twenty.",
        ]),
        (&["{who} Grove", "Bright Meadow of {who}"], &[
            "The flowers here open at night, all of them at once.",
            "White deer come to this grove and nowhere else, and have never been hunted.",
        ]),
    ],
];

/// Clues left when the place they point to was there already.
const CLUE_HOUSE: [&str; 5] = [
    "A map scratched in a cellar wall shows the way to {place}.",
    "Under a loose hearthstone is a letter that tells how to reach {place}.",
    "The one painting left on the walls is of {place}.",
    "A list of debts, still legible, ends with something owed at {place}, to the {way}.",
    "Somebody marked the {way} wall with an arrow and the words {place}.",
];
const CLUE_GRAVE: [&str; 5] = [
    "The carving over the entrance shows {place}, with a road running {way} to it.",
    "One of the dead was buried holding a clay tablet that describes {place}.",
    "The stones point {way}, toward {place}.",
    "A visitor cut his name into the rock, and under it that he was on his way to {place}.",
    "A cup left on the ground here has {place} drawn around its rim.",
];
const CLUE_FIELD: [&str; 5] = [
    "A dead courier's satchel holds orders to go on {way} to {place}.",
    "A knife found here has the way to {place} scratched along the blade.",
    "Old cart tracks run {way} from here to {place}.",
    "A coin dropped in the grass is from no mint, and has {place} on its back.",
    "Someone cut a map of the way to {place} into a shield and left it face down.",
];
const CLUE_OF_REALM: [&str; 5] = [
    "A box with the seal of {us} holds a drawing of {place}.",
    "A marker stone of {us} gives the distance to {place}, to the {way}.",
    "Those who still speak well of {us} go on from here to {place}.",
    "A verse in the old script of {us} names this place and {place} together.",
    "The rest of the story of {us} is {way} of here, at {place}.",
];
const CLUE_WILD: [&str; 4] = [
    "From the high ground here {place} can be made out to the {way}.",
    "Marks on the rock, made by nobody known, lead {way} to {place}.",
    "Birds leave here every evening for {place}, to the {way}.",
    "Old trail signs begin here and end at {place}.",
];
/// Clues left since, when the place they point to is the younger.
const CLUE_LATER: [&str; 6] = [
    "Someone has camped here since, and left a sketch of the way to {place}.",
    "Carved in a later hand is the name {place}, with an arrow pointing {way}.",
    "A traveler died here long after, with a letter in his coat about {place}.",
    "A newer path leaves here to the {way}, and comes out at {place}.",
    "The last visitor wrote a few lines in chalk about {place}, and went {way} to see it.",
    "Boot prints lead {way}, toward {place}.",
];

#[cfg(test)]
mod tests {
    use super::super::land::{make, Making, Shape};
    use super::*;

    fn made(seed: u32, shape: Shape, cols: usize, rows: usize, years: u32) -> (World, History) {
        let grid = Grid { cols, rows };
        let (land, north, south, warmth, wetness) = (0.35, 65.0, 5.0, 0.0, 1.0);
        let names = Default::default();
        let w = make(
            &Making { seed, grid, tile_km: 30.0, shape, land, north, south, warmth, wetness, names, relief: None },
            &[],
        );
        let settings = Settings { seed, years, realms: 12, conflict: 0.5 };
        let h = history::simulate(&w, &settings, &[], &Author::default());
        (w, h)
    }

    fn check(w: &World, h: &History) -> Vec<Find> {
        let found = finds(w, h);
        assert_eq!(found, finds(w, h));
        let land = (0..w.grid.len()).filter(|t| !w.is_water(*t)).count();
        assert!(found.len() <= land.div_ceil(LAND_PER_FIND).min(MOST));
        let tiles: HashSet<u32> = found.iter().map(|f| f.tile).collect();
        assert_eq!(tiles.len(), found.len());
        let towns = h.settlements.iter().map(|s| s.name.as_str());
        let names: HashSet<&str> = found.iter().map(|f| f.name.as_str()).chain(towns.clone()).collect();
        assert_eq!(names.len(), found.len() + towns.collect::<HashSet<_>>().len());
        for (i, f) in found.iter().enumerate() {
            assert!(!w.is_water(f.tile as usize) && f.since <= h.years, "{}", f.name);
            assert!(f.text.ends_with('.') && !f.text.contains(['{', '}', '!', '\u{2014}']) && !f.text.contains("  "));
            assert!(!f.name.is_empty() && !f.name.contains(['{', '}']));
            if f.leads != 0 {
                let to = &found[f.leads as usize - 1];
                assert!(f.leads as usize != i + 1 && f.text.contains(&to.name), "{}", f.text);
                assert!(
                    to.leads as usize != i + 1 || found.len() < 4,
                    "{} and {} only point at each other",
                    f.name,
                    to.name
                );
            }
            let wild = matches!(f.kind, Trace::Lair | Trace::Wonder);
            assert_eq!(wild, f.since == 0 && f.text.chars().all(|c| !c.is_ascii_digit()), "{}", f.text);
            if wild {
                assert!(!h.territory.iter().any(|c| c.tile == f.tile), "{} was held once", f.name);
            }
            if f.kind == Trace::Ruin {
                let left = |s: &&Settlement| s.abandoned == Some(f.since) && f.text.contains(&s.name);
                let old = h.settlements.iter().find(left).expect("a settlement left that year");
                assert!(w.grid.distance(old.tile as usize, f.tile as usize) <= 2);
            }
        }
        found
    }

    #[test]
    fn a_world_with_a_past_is_full_of_finds() {
        for (seed, shape) in (1..).zip([Shape::Continents, Shape::Pangaea, Shape::Archipelago, Shape::InlandSea]) {
            let (w, h) = made(seed, shape, 90, 60, 1000);
            let found = check(&w, &h);
            let land = (0..w.grid.len()).filter(|t| !w.is_water(*t)).count();
            assert!(found.len() * 30 > land, "{} on {land} tiles", found.len());
            for kind in [Trace::Ruin, Trace::Battlefield, Trace::Capital, Trace::Tomb, Trace::Grave, Trace::Relic] {
                assert!(found.iter().any(|f| f.kind == kind), "no {kind:?}");
            }
            assert!(found.iter().filter(|f| f.leads != 0).count() * 4 > found.len() * 3);
        }
    }

    #[test]
    fn small_and_empty_worlds_have_what_there_is() {
        for (cols, rows, years) in [(1, 1, 100), (3, 2, 50), (12, 9, 0), (20, 14, 300)] {
            let (w, h) = made(2, Shape::Island, cols, rows, years);
            check(&w, &h);
        }
        let (mut w, _) = made(4, Shape::Continents, 40, 30, 0);
        let nobody = History { years: 500, census_every: 10, ..History::default() };
        assert!(check(&w, &nobody).iter().all(|f| matches!(f.kind, Trace::Lair | Trace::Wonder)));
        w.biome.fill(OCEAN);
        assert!(check(&w, &nobody).is_empty());
    }

    #[test]
    fn a_way_is_named_by_the_compass() {
        let (w, _) = made(1, Shape::Continents, 21, 21, 0);
        let from = 10 * 21 + 10;
        let ways = [(1, "east"), (-1, "west"), (-42, "north"), (42, "south"), (-39, "northeast"), (39, "southwest")];
        for (step, name) in ways {
            assert_eq!(way(&w, from, (from as i32 + step) as u32), name);
        }
    }
}
