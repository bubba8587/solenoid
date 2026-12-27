//! [[worldbuilding-pack]], [[B15]] leanCore.
//! What somebody wants done, and who minds, in every year of a finished history: each made of what happened, asked by who was
//! there to ask, and over when they or the thing they want are gone.

use super::chance::Dice;
use super::finds::{way, Past};
use super::goods;
use super::land::people_at;
use super::names::Namer;
use super::rulers::short;
use super::*;
use std::cell::OnceCell;
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

/// The most parts a world is in, each with one short quest at a time, and the land tiles it takes to have each.
const PARTS: usize = 18;
const LAND_TO_ONE: usize = 160;
/// The longest a person goes on asking.
const LIFE: u32 = 38;
/// Each telling is told once at the most in as many years as this, begun early enough in them to be over by the next; those
/// that last for lifetimes, in as many as the second.
const TURN: u32 = 50;
const LONG_TURN: u32 = 130;
/// Of a hundred turns, how many any one thing may be drawn for: where there are few of a kind, one more takes no more than that.
const CLAIM: u32 = 25;
/// Of the parts of a world, one quest to as many as this is few enough for some to have two.
const FEW: f64 = 0.42;
/// How near, in tiles, no more than two may be asked already when another is wanted only to make up the number.
const CROWD: usize = 9;
/// Before this there may be too little history to ask much about.
const EARLY: u32 = 100;
/// How far, in tiles, whoever asks may live from what they ask about.
const REACH: usize = 12;

/// What there is to ask about, and for how long somebody does.
struct Sort {
    tellings: &'static [Telling],
    years: (u32, u32),
    weight: f64,
}

const fn sort(tellings: &'static [Telling], least: u32, most: u32, weight: f64) -> Sort {
    Sort { tellings, years: (least, most), weight }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum K {
    Heir,
    Deposed,
    Tomb,
    Relic,
    Capital,
    Ruin,
    Battle,
    Grave,
    Plague,
    Lair,
    Wonder,
    War,
    Peace,
    Break,
    New,
    Fall,
    After,
    Regent,
    Death,
    Hills,
    Childless,
    Dying,
    Founded,
    Road,
    Goods,
    Faith,
    Harbor,
}

/// In `K`'s order.
static SORTS: [Sort; 27] = [
    sort(HEIR, 8, 30, 1.3),
    sort(DEPOSED, 5, 28, 2.2),
    sort(TOMB, 15, 36, 1.0),
    sort(RELIC, 14, 36, 1.3),
    sort(CAPITAL, 15, 36, 1.1),
    sort(RUIN, 14, 36, 1.0),
    sort(BATTLE, 14, 34, 0.9),
    sort(GRAVE, 14, 34, 1.2),
    sort(PLAGUE, 1, 3, 3.0),
    sort(LAIR, 16, 38, 1.0),
    sort(WONDER, 14, 36, 0.9),
    sort(WAR, 1, 9, 1.7),
    sort(PEACE, 14, 36, 1.0),
    sort(BREAK, 2, 9, 2.4),
    sort(NEW, 8, 28, 1.4),
    sort(FALL, 2, 9, 2.2),
    sort(AFTER, 14, 34, 1.1),
    sort(REGENT, 2, 12, 1.7),
    sort(DEATH, 8, 24, 1.0),
    sort(HILLS, 8, 22, 1.4),
    sort(CHILDLESS, 8, 24, 1.0),
    sort(DYING, 3, 11, 1.8),
    sort(FOUNDED, 5, 14, 0.8),
    sort(ROAD, 3, 12, 1.6),
    sort(GOODS, 13, 32, 0.6),
    sort(FAITH, 14, 36, 1.1),
    sort(HARBOR, 13, 32, 0.6),
];

/// Something in the history that somebody could want something done about.
#[derive(Clone)]
struct Lead {
    kind: K,
    /// The year it happened, which the words call {year}.
    year: u32,
    /// The first and last years it can be asked about first, and the last it can be asked at all.
    from: u32,
    by: u32,
    end: u32,
    /// Where it is about: a find or a settlement by its place in the history, or neither.
    find: Option<usize>,
    town: Option<usize>,
    goal: u32,
    /// The realm whose business it is, where it isn't simply whoever holds the giver's town.
    us: Option<u32>,
    them: Option<u32>,
    /// A realm that has ended.
    gone: Option<u32>,
    /// Two realms that met here, standing or not.
    sides: [u32; 2],
    /// Whoever it is about, by realm and reign.
    old: Option<(u32, usize)>,
    /// Who comes to have what `us` had.
    next: Option<u32>,
    tags: Vec<&'static str>,
    /// What sets it apart from every other, whatever else there is: its kind, its year and where it happened.
    id: u32,
}

impl Lead {
    fn new(kind: K, year: u32, from: u32, by: u32, end: u32, goal: u32) -> Lead {
        Lead {
            kind,
            year,
            from,
            by,
            end,
            find: None,
            town: None,
            goal,
            us: None,
            them: None,
            gone: None,
            sides: [0, 0],
            old: None,
            next: None,
            tags: Vec::new(),
            id: stir(stir(kind as u32, goal), year),
        }
    }
}

/// The history as those who ask know it.
struct Lore<'a> {
    w: &'a World,
    h: &'a History,
    past: Past<'a>,
    /// Who held each settlement's tile, by change.
    held: Vec<Option<Vec<(u32, u32)>>>,
    /// The years each two realms went to war, the lesser first.
    wars: HashMap<(u32, u32), Vec<u32>>,
    /// The settlements there ever are within reach of a tile, nearest first, once somebody has asked.
    round: Vec<OnceCell<Vec<usize>>>,
}

impl<'a> Lore<'a> {
    fn new(w: &'a World, h: &'a History) -> Lore<'a> {
        let mut held: Vec<Option<Vec<(u32, u32)>>> = vec![None; w.grid.len()];
        h.settlements.iter().for_each(|s| held[s.tile as usize] = Some(Vec::new()));
        for c in &h.territory {
            if let Some(list) = &mut held[c.tile as usize] {
                list.push((c.year, c.realm));
            }
        }
        let mut wars: HashMap<(u32, u32), Vec<u32>> = HashMap::new();
        for e in h.events.iter().filter(|e| e.kind == Happening::War) {
            wars.entry((e.realm.min(e.other), e.realm.max(e.other))).or_default().push(e.year);
        }
        Lore { w, h, past: Past::new(w, h), held, wars, round: vec![OnceCell::new(); w.grid.len()] }
    }

    fn realm(&self, r: u32) -> Option<&'a Realm> {
        self.h.realms.get((r as usize).wrapping_sub(1))
    }

    fn end_of(&self, r: u32) -> u32 {
        self.realm(r).and_then(|r| r.fallen).unwrap_or(u32::MAX)
    }

    fn stands(&self, r: u32, year: u32) -> bool {
        self.realm(r).is_some_and(|x| x.founded <= year) && self.end_of(r) > year
    }

    fn holder(&self, tile: u32, year: u32) -> u32 {
        match &self.held[tile as usize] {
            Some(list) => list[..list.partition_point(|c| c.0 <= year)].last().map_or(0, |c| c.1),
            None => self.past.holder(tile, year),
        }
    }

    /// The last year a settlement's tile stays with whoever holds it.
    fn held_until(&self, tile: u32, year: u32) -> u32 {
        let list = self.held[tile as usize].as_deref().unwrap_or(&[]);
        let now = self.holder(tile, year);
        let next = list[list.partition_point(|c| c.0 <= year)..].iter().find(|c| c.1 != now);
        next.map_or(u32::MAX, |c| c.0 - 1)
    }

    fn there(&self, town: usize, year: u32) -> bool {
        let s = &self.h.settlements[town];
        s.founded <= year && s.abandoned.is_none_or(|a| a > year)
    }

    fn town_at(&self, tile: u32, year: u32) -> Option<usize> {
        let s = self.past.town(tile, year)?;
        let i = self.h.settlements.iter().position(|x| std::ptr::eq(x, s))?;
        self.there(i, year).then_some(i)
    }

    fn gone_by(&self, town: usize) -> u32 {
        self.h.settlements[town].abandoned.unwrap_or(u32::MAX)
    }

    /// Where a realm is ruled from in a year, or was last.
    fn seat(&self, r: u32, year: u32) -> Option<usize> {
        let realm = self.realm(r)?;
        let seat = realm.seats.iter().rfind(|s| s.0 <= year)?;
        self.town_at(seat.1, year)
    }

    fn reign(&self, r: u32, year: u32) -> Option<&'a Ruler> {
        super::rulers::at(&self.realm(r)?.rulers, year).filter(|l| l.to.is_none_or(|t| t >= year))
    }

    /// The settlements nearest a tile that stand in a year and that `fits` lets through, no farther than `REACH`.
    fn near(&self, tile: u32, year: u32, many: usize, fits: impl Fn(usize) -> bool) -> Vec<usize> {
        let there = |i: &usize| self.there(*i, year) && fits(*i);
        self.round(tile).iter().copied().filter(there).take(many).collect()
    }

    fn round(&self, tile: u32) -> &[usize] {
        self.round[tile as usize].get_or_init(|| {
            let (x, y) = self.w.grid.center(tile as usize);
            let land = self.w.land[tile as usize];
            let mut out: Vec<(u64, usize)> = Vec::new();
            for (i, s) in self.h.settlements.iter().enumerate().filter(|(_, s)| s.tile != tile) {
                let (cx, cy) = self.w.grid.center(s.tile as usize);
                let off = (cx - x) * (cx - x) + (cy - y) * (cy - y);
                // Over water is farther than it looks.
                let far = off + if self.w.land[s.tile as usize] == land { 0.0 } else { 40.0 };
                if off <= (REACH * REACH) as f64 {
                    out.push(((far * 1e3) as u64, i));
                }
            }
            out.sort_unstable();
            out.into_iter().map(|o| o.1).collect()
        })
    }

    /// The realm nearest a tile that isn't `us`.
    fn rival(&self, tile: u32, us: u32, year: u32) -> Option<u32> {
        let other = |i: usize| ![0, us].contains(&self.holder(self.h.settlements[i].tile, year));
        self.near(tile, year, 1, other).first().map(|i| self.holder(self.h.settlements[*i].tile, year))
    }

    /// The first war between two realms after a year and by another.
    fn war(&self, a: u32, b: u32, after: u32, by: u32) -> bool {
        self.wars.get(&(a.min(b), a.max(b))).is_some_and(|y| y.iter().any(|y| *y > after && *y <= by))
    }
}

/// Two numbers made one that nobody would guess from either.
fn stir(a: u32, b: u32) -> u32 {
    let mut h = (a ^ b.wrapping_mul(0x9e37_79b1)).wrapping_add(0x7f4a_7c15);
    h = (h ^ (h >> 16)).wrapping_mul(0x85eb_ca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}

/// A ruler's name without what they came to be called: "Narfrid II of Holahavn".
fn styled(name: &str) -> &str {
    name.split_once(", ").map_or(name, |n| n.0)
}

fn first_name(name: &str) -> &str {
    styled(name).split_once(" of ").map_or(styled(name), |n| n.0)
}

fn house_of(name: &str) -> Option<&str> {
    styled(name).split_once(" of ").map(|n| n.1)
}

/// A find's name in the middle of a sentence: "the Mound of Vestdis", but "Old Kawarahama".
fn placed(f: &Find) -> String {
    let wild =
        matches!(f.kind, Trace::Lair | Trace::Wonder) && !f.name.starts_with("Mount ") && !f.name.contains(" at ");
    let common = f.name.contains(" of ") || f.name.ends_with(" Palace") || f.name.ends_with(" Pits");
    if (wild || common) && !f.name.starts_with("The ") && !f.name.contains("'s ") {
        format!("the {}", f.name)
    } else {
        f.name.clone()
    }
}

/// A religion's name in the middle of a sentence: "the Shut Door", but "Orvanism".
fn followed(name: &str) -> String {
    let name = name.strip_prefix("The ").or(name.strip_prefix("the ")).unwrap_or(name);
    let one = !name.contains(' ') && ["ism", "ity"].iter().any(|e| name.ends_with(e));
    if one {
        name.to_string()
    } else {
        format!("the {name}")
    }
}

/// What a relic is, from what it is called, as `property` says it too.
fn relic(name: &str) -> String {
    match name.split_once(" of ").map_or("", |n| n.0).to_lowercase().as_str() {
        "" => "treasure".into(),
        "treasury" => "strongbox".into(),
        "laws" => "book of laws".into(),
        what => what.into(),
    }
}

// ---- what there is to ask about ----

fn leads(l: &Lore, seed: u32) -> Vec<Lead> {
    let mut out = Vec::new();
    of_finds(l, &mut out);
    of_reigns(l, &mut out);
    of_events(l, &mut out);
    of_towns(l, &mut out);
    of_faiths(l, &mut out);
    out.retain(|x| x.from <= x.by.min(l.h.years) && x.end > x.from);
    let mut seen: HashMap<u32, u32> = HashMap::new();
    for x in &mut out {
        let n = seen.entry(x.id).or_default();
        x.id = stir(stir(x.id, *n), seed);
        *n += 1;
    }
    out
}

fn of_finds(l: &Lore, out: &mut Vec<Lead>) {
    let h = l.h;
    let mut by_name: Vec<(u32, &str)> =
        h.realms.iter().enumerate().map(|(i, r)| (i as u32 + 1, r.name.as_str())).collect();
    by_name.sort_by_key(|r| Reverse(r.1.len()));
    for (i, f) in h.finds.iter().enumerate() {
        // The realms its sentence names, in the order it names them.
        let mut told: Vec<(usize, u32)> = Vec::new();
        for (r, name) in &by_name {
            let Some(at) = whole(&f.text, name) else { continue };
            if l.realm(*r).is_some_and(|x| x.founded <= f.since) {
                told.push((at, *r));
            }
        }
        told.sort_unstable();
        let lead = |kind: K, after: u32, for_years: u32| {
            let mut x = Lead::new(kind, f.since, f.since + after, f.since.saturating_add(for_years), u32::MAX, f.tile);
            x.find = Some(i);
            x
        };
        match f.kind {
            Trace::Ruin => {
                let left = |s: &&Settlement| s.abandoned == Some(f.since);
                let town = h.settlements.iter().filter(left).filter(|s| whole(&f.text, &s.name).is_some());
                let Some(town) = town.min_by_key(|s| l.w.grid.distance(s.tile as usize, f.tile as usize)) else {
                    continue;
                };
                let mut x = lead(K::Ruin, 2, 260);
                x.town = h.settlements.iter().position(|s| std::ptr::eq(s, town));
                if f.text.contains("plague") || f.text.contains("the sick") {
                    x.tags.push("plague");
                }
                out.push(x);
            }
            Trace::Battlefield => {
                let mut x = lead(K::Battle, 2, 160);
                x.sides = [told.first().map_or(0, |t| t.1), told.get(1).map_or(0, |t| t.1)];
                let there = |e: &&Event| {
                    e.year == f.since && e.other != 0 && l.w.grid.distance(e.tile as usize, f.tile as usize) <= 3
                };
                let fought = [Happening::Conquest, Happening::Siege, Happening::War];
                let day = h.events.iter().filter(there).filter(|e| fought.contains(&e.kind));
                let Some(day) = day.min_by_key(|e| fought.iter().position(|k| *k == e.kind)) else { continue };
                x.sides = [day.realm, day.other];
                if day.kind == Happening::Conquest {
                    x.tags.push("conquest");
                }
                out.push(x);
            }
            Trace::Capital => {
                let seat = |r: &&(u32, &str)| {
                    whole(&f.text, r.1).is_some()
                        && l.realm(r.0)
                            .is_some_and(|x| x.fallen == Some(f.since) || x.seats.iter().any(|s| s.0 == f.since))
                };
                let Some((r, _)) = by_name.iter().find(seat) else { continue };
                let mut x = lead(K::Capital, 3, 300);
                x.gone = Some(*r).filter(|r| l.end_of(*r) <= f.since);
                x.old = l.realm(*r).and_then(|x| x.rulers.iter().rposition(|l| l.from < f.since)).map(|n| (*r, n));
                out.push(x);
            }
            Trace::Tomb => {
                let is = |r: &Ruler| whole(&f.text, &short(&r.name)).is_some() && r.from <= f.since;
                let of = told.iter().filter_map(|t| Some((t.1, l.realm(t.1)?.rulers.iter().rposition(is)?))).next();
                let Some(of) = of else { continue };
                let mut x = lead(K::Tomb, 4, 320);
                x.old = Some(of);
                out.push(x);
                // One who died long after losing the throne was somewhere in between.
                let reign = &h.realms[of.0 as usize - 1].rulers[of.1];
                if let Some(lost) = reign.to.filter(|t| *t + 5 < f.since && f.text.contains(" lost ")) {
                    let mut x = Lead::new(K::Deposed, lost, lost + 1, f.since - 4, f.since - 1, f.tile);
                    (x.us, x.old) = (Some(of.0), Some(of));
                    x.town = l.near(f.tile, lost + 1, 1, |i| l.gone_by(i) >= f.since).first().copied();
                    if let Some(t) = x.town {
                        x.goal = h.settlements[t].tile;
                        out.push(x);
                    }
                }
            }
            Trace::Grave => {
                let mut x = lead(K::Grave, 5, 220);
                let sick = |i: usize| whole(&f.text, &h.settlements[i].name).is_some();
                x.town = l.near(f.tile, f.since, 3, sick).first().copied();
                out.push(x);
            }
            Trace::Relic => {
                let Some(gone) =
                    told.iter().map(|t| t.1).find(|r| l.realm(*r).is_some_and(|x| x.fallen == Some(f.since)))
                else {
                    continue;
                };
                let mut x = lead(K::Relic, 3, 300);
                x.gone = Some(gone);
                let what = f.name.split(' ').next().unwrap_or("");
                if ["Banner", "Bell", "Sword"].contains(&what) {
                    x.tags.push("hangs");
                }
                if ["Crown", "Scepter", "Great", "Sword"].contains(&what) {
                    x.tags.push("gold");
                }
                out.push(x);
            }
            Trace::Lair | Trace::Wonder => {
                let mut x = lead(if f.kind == Trace::Lair { K::Lair } else { K::Wonder }, 0, u32::MAX);
                if f.text.contains("outlaws") || f.text.contains("wanted somewhere") {
                    x.tags.push("outlaws");
                }
                out.push(x);
            }
            _ => {}
        }
    }
}

/// Where a name stands in a sentence as words of its own.
fn whole(text: &str, name: &str) -> Option<usize> {
    if name.is_empty() {
        return None;
    }
    let ends = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric());
    let fits = |i: &usize| ends(text[..*i].chars().next_back()) && ends(text[i + name.len()..].chars().next());
    text.match_indices(name).map(|m| m.0).find(fits)
}

fn of_reigns(l: &Lore, out: &mut Vec<Lead>) {
    for (r, realm) in l.h.realms.iter().enumerate() {
        let r = r as u32 + 1;
        for (i, pair) in realm.rulers.windows(2).enumerate() {
            let (was, is) = (&pair[0], &pair[1]);
            let Some(year) = was.to else { continue };
            let Some(seat) = l.seat(r, year) else { continue };
            let lead = |kind: K, after: u32, for_years: u32| {
                let end = l.end_of(r);
                let mut x = Lead::new(kind, year, year + after, year + for_years, end, l.h.settlements[seat].tile);
                (x.us, x.old, x.town) = (Some(r), Some((r, i)), Some(seat));
                x
            };
            let end = was.end.as_str();
            if end.starts_with("Overthrown")
                && house_of(&was.name).is_some()
                && house_of(&was.name) != house_of(&is.name)
            {
                out.push(lead(K::Heir, 1, 14));
            } else if end.starts_with("Died childless") {
                out.push(lead(K::Childless, 1, 10));
            } else if end.starts_with("Went into the hills") {
                let mut x = lead(K::Hills, 1, 14);
                x.town = None;
                x.goal = high_ground(l, x.goal);
                out.push(x);
            } else if let Some(tag) = accident(end) {
                let mut x = lead(K::Death, 1, 12);
                x.tags.push(tag);
                out.push(x);
            }
            if is.name.ends_with(", regent") {
                let mut x = lead(K::Regent, 0, 6);
                (x.old, x.end) = (Some((r, i + 1)), is.to.unwrap_or(l.h.years).min(x.end));
                if is.end.starts_with("Gave up the seals") && realm.rulers.len() > i + 2 {
                    x.tags.push("honest");
                }
                if realm.rulers.len() > i + 2 {
                    out.push(x);
                }
            }
        }
    }
}

fn accident(end: &str) -> Option<&'static str> {
    let kinds = [("Poisoned", "poison"), ("Drowned", "accident"), ("Killed hunting", "accident")];
    let more = [("Fell from a horse", "accident"), ("Choked", "accident"), ("Struck by", "accident")];
    kinds.iter().chain(&more).find(|k| end.starts_with(k.0)).map(|k| k.1)
}

/// How they say a ruler died, as a title and in a sentence.
fn death(end: &str) -> Option<(&'static str, &'static str)> {
    Some(match end.split(' ').next()? {
        "Drowned" => ("A Calm Day", "drowned on a calm day"),
        "Killed" => ("Boar Spears", "was killed hunting boar"),
        "Fell" => ("The Quietest Horse in the Stable", "fell from a horse"),
        "Choked" => ("A Fishbone", "choked at a feast"),
        "Struck" => ("Out of a Clear Sky", "was struck by lightning"),
        "Poisoned," => ("The Second Course", "was poisoned"),
        _ => return None,
    })
}

/// The highest tile within a few days of a town, and not on top of it.
fn high_ground(l: &Lore, tile: u32) -> u32 {
    let near = l.w.grid.within(tile as usize, 6);
    let far = near.into_iter().filter(|t| !l.w.is_water(*t) && l.w.grid.distance(*t, tile as usize) >= 2);
    let empty = far.filter(|t| l.held[*t].is_none());
    empty.max_by(|a, b| l.w.elevation[*a].total_cmp(&l.w.elevation[*b])).map_or(tile, |t| t as u32)
}

fn of_events(l: &Lore, out: &mut Vec<Lead>) {
    let h = l.h;
    let ends = [Happening::Peace, Happening::Conquest, Happening::Collapse, Happening::Union];
    for (i, e) in h.events.iter().enumerate() {
        let town = l.town_at(e.tile.min(l.w.grid.len() as u32 - 1), e.year);
        let lead = |kind: K, from: u32, by: u32, end: u32| {
            let mut x = Lead::new(kind, e.year, from, by, end, e.tile);
            x.town = town;
            x
        };
        match e.kind {
            Happening::War if town.is_some() && e.other != 0 => {
                let of = |r: u32| r == e.realm || r == e.other;
                let over = h.events[i..].iter().find(|x| {
                    ends.contains(&x.kind)
                        && if x.kind == Happening::Peace {
                            of(x.realm) && of(x.other)
                        } else {
                            of(x.realm) && l.end_of(x.realm) == x.year || of(x.other) && l.end_of(x.other) == x.year
                        }
                });
                let end = over.map_or(h.years, |x| x.year);
                let mut x = lead(K::War, e.year, end, end);
                (x.us, x.them) = (Some(e.realm), Some(e.other));
                let taken = (e.year..=end).any(|y| l.holder(e.tile, y) == e.realm);
                let siege = |x: &&Event| x.kind == Happening::Siege && x.tile == e.tile && x.year <= end;
                if taken {
                    x.tags.push("taken");
                } else if h.events[i..].iter().take_while(|x| x.year <= end).any(|x| siege(&x)) {
                    x.tags.push("held");
                }
                out.push(x);
            }
            Happening::Peace if town.is_some() && e.other != 0 => {
                let end = l.end_of(e.realm).min(l.end_of(e.other));
                let mut x = lead(K::Peace, e.year + 1, e.year + 45, end);
                x.sides = [e.realm, e.other];
                out.push(x);
            }
            Happening::Rebellion if town.is_some() && e.other != 0 => {
                let mut x = lead(K::Break, e.year.saturating_sub(9), e.year.saturating_sub(2), e.year);
                x.us = Some(e.other);
                out.push(x);
                let mut x = lead(K::New, e.year + 1, e.year + 14, l.end_of(e.realm).min(l.end_of(e.other)));
                (x.us, x.them) = (Some(e.realm), Some(e.other));
                out.push(x);
            }
            Happening::Conquest | Happening::Collapse | Happening::Union => {
                let (lost, won) =
                    if e.kind == Happening::Collapse { (e.realm, None) } else { (e.other, Some(e.realm)) };
                let Some(realm) = l.realm(lost).filter(|r| r.fallen == Some(e.year)) else { continue };
                let begun = e.year.saturating_sub(9).max(realm.founded + 5);
                let mut x = lead(K::Fall, begun, e.year.saturating_sub(2), e.year);
                (x.us, x.next) = (Some(lost), won);
                let divided = h.realms.iter().any(|r| r.founded == e.year && r.parent == lost);
                match e.kind {
                    Happening::Conquest => x.tags.push("conquered"),
                    Happening::Union => x.tags.push("joined"),
                    _ if divided => x.tags.push("broken"),
                    _ => {}
                }
                out.push(x);
                if realm.founded + 40 <= e.year {
                    let mut x = lead(K::After, e.year + 2, e.year + 28, u32::MAX);
                    (x.gone, x.old) = (Some(lost), realm.rulers.len().checked_sub(1).map(|n| (lost, n)));
                    out.push(x);
                }
            }
            Happening::Plague if town.is_some() => out.push(lead(K::Plague, e.year, e.year + 1, e.year + 3)),
            _ => {}
        }
    }
}

fn of_towns(l: &Lore, out: &mut Vec<Lead>) {
    let h = l.h;
    for (i, s) in h.settlements.iter().enumerate() {
        let lead = |kind: K, year: u32, from: u32, by: u32, end: u32| {
            let mut x = Lead::new(kind, year, from, by, end, s.tile);
            x.town = Some(i);
            x
        };
        let end = l.gone_by(i);
        if s.founded > 0 {
            out.push(lead(K::Founded, s.founded, s.founded + 2, s.founded + 9, end.min(s.founded + 16)));
        }
        if let Some(left) = s.abandoned {
            let told = |e: &&Event| e.kind == Happening::Abandonment && e.tile == s.tile && e.year == left;
            let from = h.events.partition_point(|e| e.year < left);
            let text =
                h.events[from..].iter().take_while(|e| e.year == left).find(told).map_or("", |e| e.text.as_str());
            let mut x = lead(K::Dying, left, left.saturating_sub(12).max(s.founded + 8), left.saturating_sub(3), left);
            let why = [("wells", "wells"), ("another road", "trade"), ("burned", "fire"), ("young people", "young")];
            x.tags.extend(why.iter().find(|w| text.contains(w.0)).map(|w| w.1));
            // One the plague emptied had no years of dying first.
            if !text.contains("plague") {
                out.push(x);
            }
        }
        if let Some(good) = goods::best(l.w, s.tile as usize) {
            let mut x = lead(K::Goods, s.founded, s.founded + 12, u32::MAX, end);
            x.tags.push(match good {
                "Salt" => "salt",
                "Iron" | "Copper" | "Silver" | "Gold" => "metal",
                "Furs" | "Horses" | "Wool" | "Wine" | "Spices" | "Dyes" | "Fish" | "Incense" => "living",
                _ => "stone",
            });
            out.push(x);
        }
        if s.harbor {
            out.push(lead(K::Harbor, s.founded, s.founded + 10, u32::MAX, end));
        }
    }
    for r in &h.roads {
        let (Some(lost), Some(a), Some(b)) = (r.lost, r.path.first(), r.path.last()) else { continue };
        let year = lost.saturating_sub(12).max(r.built);
        let Some(town) = [b, a].into_iter().find_map(|t| l.town_at(*t, year)) else { continue };
        let mut x = Lead::new(K::Road, r.built, year, lost.saturating_sub(3), lost, h.settlements[town].tile);
        x.town = Some(town);
        out.push(x);
    }
}

fn of_faiths(l: &Lore, out: &mut Vec<Lead>) {
    let h = l.h;
    for (i, f) in h.faiths.iter().enumerate().filter(|(_, f)| (f.tile as usize) < l.w.grid.len()) {
        let end = f.faded.unwrap_or(u32::MAX);
        let mut x = Lead::new(K::Faith, f.founded, f.founded + 15, u32::MAX, end, f.tile);
        x.town = l.town_at(f.tile, f.founded + 15);
        // The faith goes where a realm's own number would.
        x.sides = [i as u32 + 1, f.parent];
        if f.parent > 0 {
            x.tags.push("split");
        }
        out.push(x.clone());
        if let Some(faded) = f.faded {
            (x.from, x.by, x.end) = (faded + 1, faded + 20, u32::MAX);
            x.tags = vec!["faded"];
            out.push(x);
        }
    }
}

// ---- choosing, and putting into words ----

/// A quest as it could be, and what the others need to know of it.
struct Asked {
    quest: Quest,
    end: u32,
    may: Chance,
    who: [String; 2],
    person: Option<String>,
    /// Its realms, to find what it has in common with another.
    realms: [Option<u32>; 3],
}

/// Everything a telling can speak of in one year.
struct Slots {
    words: Vec<(&'static str, String)>,
    /// What is so, for a telling's `needs` and for what comes of it.
    so: Vec<&'static str>,
    age: u32,
}

impl Slots {
    /// Whether every one of some conditions holds; one that says where the quest goes always does.
    fn meets(&self, needs: &str) -> bool {
        needs.split(' ').all(|n| is_so(n, &self.so, self.age))
    }

    fn word(&self, what: &str) -> Option<&str> {
        self.words.iter().find(|w| w.0 == what).map(|w| w.1.as_str())
    }

    fn tell(&self, phrase: &str) -> Option<String> {
        self.told(phrase, str::to_string)
    }

    fn told(&self, phrase: &str, put: impl Fn(&str) -> String) -> Option<String> {
        let mut text = String::with_capacity(phrase.len() + 40);
        for piece in phrase.split('{') {
            match piece.split_once('}') {
                Some((what, rest)) => text.extend([put(self.word(what)?).as_str(), rest]),
                None => text.push_str(piece),
            }
        }
        Some(capital(&text))
    }

    /// What comes of it: what the history knows will, where one of the endings says that, or else the plain one.
    fn fate(&self, endings: &str) -> Option<String> {
        endings.split('|').find_map(|e| match e.strip_prefix('[').and_then(|e| e.split_once("] ")) {
            Some((when, text)) if self.meets(when) => self.tell(text),
            Some(_) => None,
            None => self.tell(e),
        })
    }
}

fn is_so(condition: &str, so: &[&str], age: u32) -> bool {
    if ["", "flip", "toward", "here", "toseat", "abroad", "court", "long"].contains(&condition)
        || so.contains(&condition)
    {
        return true;
    }
    if let Some(least) = condition.strip_suffix('+') {
        return least.parse().is_ok_and(|x: u32| age >= x);
    }
    let Some((least, most)) = condition.split_once('-') else { return false };
    let least = if least.is_empty() { Ok(0) } else { least.parse() };
    matches!((least, most.parse()), (Ok(a), Ok(b)) if (a..=b).contains(&age))
}

fn capital(text: &str) -> String {
    match text.chars().next() {
        Some(f) if f.is_lowercase() => f.to_uppercase().chain(text.chars().skip(1)).collect(),
        _ => text.to_string(),
    }
}

/// Which of those who may be gone before the asking is over a telling speaks of.
#[derive(Clone)]
struct Says {
    /// Every word it needs filled but the names of strangers, and what comes of it, which may have another ending.
    words: Vec<&'static str>,
    us: bool,
    them: bool,
    foe: bool,
    lord: bool,
    home: bool,
    seat: bool,
    town: bool,
}

impl Says {
    fn of(t: &Telling) -> Says {
        let told = [t.giver, t.ask, t.against, t.otherwise, t.secret, t.reward];
        let has = |word: &str| told.iter().any(|t| t.contains(word));
        let sure = told.iter().filter(|x| !x.contains('|')).flat_map(|t| t.split('{').skip(1));
        let mut words: Vec<&'static str> =
            sure.filter_map(|p| p.split('}').next()).filter(|w| !matches!(*w, "p" | "q")).collect();
        words.sort_unstable();
        words.dedup();
        Says {
            words,
            us: has("{us}"),
            them: has("{them}") || has("{foe}"),
            foe: has("{foe}"),
            lord: has("{lord}"),
            home: has("{home}"),
            seat: has("{seat}"),
            town: has("{town}"),
        }
    }
}

/// One way and one time that something could be asked, all of it settled by what it is about.
#[derive(Clone, Copy)]
struct Chance {
    id: u32,
    kind: K,
    telling: usize,
    year: u32,
    /// When the telling's turn is over, and it goes to something else.
    until: u32,
}

impl Chance {
    fn turn(&self) -> (usize, usize, u32) {
        (self.kind as usize, self.telling, self.until)
    }
}

/// A chance that everything it speaks of is there for, not yet put into words.
struct Ready {
    may: Chance,
    end: u32,
    slots: Slots,
    us: Option<u32>,
    them: Option<u32>,
    gone: Option<u32>,
    /// Whose sounds the names of those in it have, and where it is asked and leads.
    people: u32,
    at: u32,
    goal: u32,
    about: String,
}

struct Teller<'a> {
    l: Lore<'a>,
    /// What no person is to be called, for being the name of a place.
    places: HashSet<&'a str>,
    names: HashSet<String>,
    texts: HashSet<String>,
    /// What each telling speaks of, in the same order.
    says: Vec<Vec<Says>>,
    asked: Vec<Asked>,
}

/// Whether what a telling needs could hold, by the lead's own marks and its age, before anything is looked up.
fn could(lead: &Lead, needs: &str, year: u32) -> bool {
    let age = year.saturating_sub(lead.year);
    needs.split(' ').all(|n| LATER.contains(&n) || is_so(n, &lead.tags, age))
}

/// What a telling can need that only looking tells.
const LATER: [&str; 10] =
    ["river", "birthplace", "newhouse", "us", "them", "ours", "stands", "fell", "lately", "home2"];

const SHIPS: [&str; 16] = [
    "Patient Goose",
    "Second Wife",
    "Good Intentions",
    "Harvest Home",
    "Three Brothers",
    "Quiet Margaret",
    "Saltwind",
    "Long Friday",
    "Blue Heron",
    "Widow's Mite",
    "Fair Copy",
    "Honest Trade",
    "Little Mercy",
    "Northern Light",
    "Drunken Bishop",
    "Plain Dealing",
];

impl Teller<'_> {
    /// A person whom nobody asking at the same time is called after, nor any place.
    fn someone(&self, namer: &mut Namer, people: usize, met: &[&str]) -> String {
        let known = |n: &String| met.contains(&n.as_str()) || self.places.contains(n.as_str());
        (0..30).map(|_| namer.person(people)).find(|n| !known(n)).unwrap_or_else(|| namer.person(people))
    }

    /// One lead told one way from a year on, if all that it speaks of is there and stays there long enough.
    fn ready(&self, lead: &Lead, may: Chance) -> Option<Ready> {
        let (n, year) = (may.telling, may.year);
        let mut dice = Dice::of(may.id, "quest");
        let sort = &SORTS[lead.kind as usize];
        let telling = &sort.tellings[n];
        let l = &self.l;
        let h = l.h;
        let says = &self.says[lead.kind as usize][n];
        let does = |word: &str| telling.needs.split(' ').any(|n| n == word);
        let mut end = lead.end;

        // Whose town the giver lives in, and whose business it is.
        let goal_town = lead.town.filter(|t| l.there(*t, year));
        let ours = |i: usize| match lead.us {
            Some(us) => l.holder(h.settlements[i].tile, year) == us,
            None if lead.sides != [0, 0] && lead.kind == K::Peace => {
                lead.sides.contains(&l.holder(h.settlements[i].tile, year))
            }
            None => true,
        };
        let near = l.near(lead.goal, year, 4, ours);
        let house = lead.old.and_then(|(r, i)| house_of(&l.realm(r)?.rulers[i].name));
        let born = house.and_then(|b| h.settlements.iter().position(|s| s.name == b));
        let born = born.filter(|b| Some(*b) != lead.town && l.there(*b, year) && ours(*b));
        let home = match lead.kind {
            K::Heir | K::Childless if born.is_some() => born,
            // Each town has its own claim on it, so another beside them takes it from none of the rest but by chance.
            _ => near.iter().copied().max_by_key(|i| stir(may.id, h.settlements[*i].tile)),
        };
        // Those that speak of no town of the giver's still have to be asked somewhere.
        let home = home?;
        let home_tile = h.settlements[home].tile;
        let us = lead.us.unwrap_or_else(|| l.holder(home_tile, year));
        let us = Some(us).filter(|us| *us != 0 && l.stands(*us, year));
        let them = lead.them.or_else(|| match lead.kind {
            K::Peace => lead.sides.into_iter().find(|r| Some(*r) != us),
            _ => l.rival(lead.goal, us?, year),
        });
        let them = them.filter(|t| Some(*t) != us && l.stands(*t, year));
        // Whoever fought there and still stands.
        let us = if lead.kind == K::Battle && says.us && telling.needs != "20+" {
            let side = lead.sides.into_iter().find(|r| l.stands(*r, year));
            if telling.giver.contains("{us}") {
                side
            } else {
                us
            }
        } else {
            us
        };

        if (says.us && us.is_none()) || (says.them && them.is_none()) {
            return None;
        }
        end = end.min(l.gone_by(home).saturating_sub(1));
        if lead.us.is_none() || says.home {
            end = end.min(l.held_until(home_tile, year));
        }
        if let Some(us) = us {
            end = end.min(l.end_of(us));
        }
        if let (Some(them), true) = (them, says.them) {
            end = end.min(l.end_of(them).saturating_sub(1));
        }
        let lord = us.and_then(|us| l.reign(us, year));
        let foe = them.and_then(|them| l.reign(them, year));
        for (ruler, said) in [(lord, says.lord), (foe, says.foe)] {
            if said {
                end = end.min(ruler?.to.unwrap_or(u32::MAX));
            }
        }
        // A ruler in their first year hasn't had time to want much, and one of a new house has no old grief.
        if telling.giver.starts_with("{lord}") && lord?.from + 1 > year {
            return None;
        }
        let throne = lead.gone.or(us);
        let seat = throne.and_then(|r| l.seat(r, year));
        let own_seat = us.and_then(|r| l.seat(r, year));
        if says.seat {
            end = end.min(l.gone_by(seat?).saturating_sub(1));
        }
        if let (Some(t), K::Dying) = (goal_town, lead.kind) {
            end = end.min(l.gone_by(t));
        } else if let Some(t) = goal_town.filter(|_| lead.find.is_none() || says.town) {
            end = end.min(l.gone_by(t).saturating_sub(1));
        }

        // Where they ask it, and where it leads.
        let of = |i: usize| h.settlements[i].tile;
        let at = if telling.giver.starts_with("{lord}") {
            own_seat?
        } else if telling.giver.contains("{seat}") || does("court") {
            seat?
        } else if telling.giver.contains("{town}") && lead.find.is_none() {
            goal_town?
        } else {
            home
        };
        let (at, to) = match () {
            _ if does("flip") => (own_seat?, Some(home)),
            _ if does("toward") => (at, Some(home)),
            _ if does("here") => (at, Some(at)),
            _ if does("toseat") => (at, Some(seat?)),
            _ if does("abroad") => (at, Some(l.seat(them?, year)?)),
            _ if lead.find.is_some() || lead.kind == K::Hills => (at, None),
            _ => (at, Some(goal_town?)),
        };
        if let Some(to) = to {
            end = end.min(if lead.kind == K::Dying { l.gone_by(to) } else { l.gone_by(to).saturating_sub(1) });
        }
        end = end.min(if at == home || lead.kind == K::Dying { u32::MAX } else { l.gone_by(at).saturating_sub(1) });

        // How long they go on asking.
        let (least, most) = if does("long") { (45, 110) } else { (sort.years.0, sort.years.1.min(LIFE)) };
        if end < year || (end - year < least && !(end == lead.end && end > year)) {
            return None;
        }
        let years = least + dice.below((most - least + 1) as usize) as u32;
        let end = end.min(year + years).min(may.until);

        let mut slots = self.slots(lead, year, end, home, us, them, seat);
        let ship = SHIPS[dice.below(SHIPS.len())];
        slots.words.push(("ship", ship.into()));
        if born == Some(home) {
            slots.so.push("birthplace");
        }
        if !slots.meets(telling.needs) || says.words.iter().any(|w| slots.word(w).is_none()) {
            return None;
        }
        let (about, goal) = match (lead.find, to) {
            (_, Some(to)) => (h.settlements[to].name.clone(), of(to)),
            (Some(f), None) => (h.finds[f].name.clone(), h.finds[f].tile),
            (None, None) => (String::new(), lead.goal),
        };
        Some(Ready { may, end, slots, us, them, gone: lead.gone, people: home_tile, at: of(at), goal, about })
    }

    /// Puts one into words, with a title nothing before it has and people whose names nobody then has.
    fn ask(&self, ready: Ready) -> Option<Asked> {
        let Ready { may, end, mut slots, us, them, gone, people, at, goal, about } = ready;
        let (h, year) = (self.l.h, may.year);
        let telling = &SORTS[may.kind as usize].tellings[may.telling];
        let first = stir(may.id, 5) as usize % telling.names.len();
        // None of them names a stranger, and in a title every word that stands for something is a name.
        let title = |phrase: &str| slots.told(phrase, titled);
        let mut names =
            (0..telling.names.len()).filter_map(|i| title(telling.names[(first + i) % telling.names.len()]));
        let name = names.find(|n| !self.names.contains(&n.to_lowercase()))?;
        let people = people_at(self.l.w, people as usize);
        let then = |a: &&Asked| a.quest.from < end && year < a.end;
        let mut met: Vec<&str> = self.asked.iter().filter(then).flat_map(|a| &a.who).map(String::as_str).collect();
        let mut namer = Namer::new(may.id, "who");
        let p = self.someone(&mut namer, people, &met);
        met.push(&p);
        let q = self.someone(&mut namer, people, &met);
        slots.words.extend([("p", p.clone()), ("q", q.clone())]);
        let ruler = us.and_then(|us| self.l.reign(us, year));
        let mut by = telling.giver.to_string();
        if let Some(r) = ruler.filter(|_| by.starts_with("{lord}")) {
            let name = if may.kind == K::Regent { first_name(&r.name) } else { styled(&r.name) };
            by = by.replace("{lord}", name);
        }
        let quest = Quest {
            name,
            from: year,
            to: Some(end).filter(|e| *e < h.years),
            giver: slots.tell(&by)?,
            tile: at,
            goal,
            about,
            text: slots.tell(telling.ask).filter(|t| !self.texts.contains(t))?,
            against: slots.tell(telling.against)?,
            otherwise: slots.fate(telling.otherwise)?,
            secret: slots.tell(telling.secret)?,
            reward: slots.tell(telling.reward)?,
            own: false,
        };
        let person = match telling.giver {
            g if g.contains("{p}") => Some(p.clone()),
            g if g.contains("{q}") => Some(q.clone()),
            _ => None,
        };
        Some(Asked { quest, end, may, who: [p, q], person, realms: [us, them, gone] })
    }

    #[allow(clippy::too_many_arguments)]
    fn slots(
        &self,
        lead: &Lead,
        year: u32,
        end: u32,
        home: usize,
        us: Option<u32>,
        them: Option<u32>,
        seat: Option<usize>,
    ) -> Slots {
        let l = &self.l;
        let h = l.h;
        let mut words: Vec<(&'static str, String)> = Vec::with_capacity(28);
        let mut so = lead.tags.clone();
        let name = |r: u32| l.realm(r).map(|r| r.name.clone());
        let mut put = |k: &'static str, v: Option<String>| {
            if let Some(v) = v.filter(|v| !v.is_empty()) {
                words.push((k, v));
            }
        };
        put("home", Some(h.settlements[home].name.clone()));
        put("us", us.and_then(name));
        put("them", them.and_then(name));
        put("gone", lead.gone.and_then(name));
        put("a", name(lead.sides[0]).filter(|_| lead.kind == K::Battle));
        put("b", name(lead.sides[1]).filter(|_| lead.kind == K::Battle));
        put("seat", seat.map(|s| h.settlements[s].name.clone()));
        let town = lead.town.map(|t| h.settlements[t].name.clone());
        put("town", town.filter(|_| lead.find.is_some() || lead.town.is_some_and(|t| l.there(t, year))));
        let lord = us.and_then(|us| l.reign(us, year));
        let foe = them.and_then(|t| l.reign(t, year));
        put("lord", lord.map(|r| first_name(&r.name).to_string()));
        put("foe", foe.map(|r| first_name(&r.name).to_string()));
        put("year", Some(lead.year).filter(|y| *y > 0).map(|y| y.to_string()));
        if let Some(f) = lead.find.map(|f| &h.finds[f]) {
            let near = || l.near(f.tile, year, 1, |i| Some(i) != lead.town).first().map(|i| &h.settlements[*i]);
            put(
                "goal",
                match lead.kind {
                    // A relic's name is the thing's own, and where it lies has none.
                    K::Relic => near().map(|s| format!("the vault {} of {}", way(l.w, s.tile, f.tile), s.name)),
                    _ => Some(placed(f)),
                },
            );
            put("what", (lead.kind == K::Relic).then(|| relic(&f.name)));
        }
        if let Some(t) = lead.town.filter(|_| lead.kind == K::Goods) {
            put("good", goods::best(l.w, h.settlements[t].tile as usize).map(str::to_lowercase));
        }
        put("next", lead.next.filter(|n| l.stands(*n, year)).and_then(name));
        let one = |(r, i): (u32, usize)| l.realm(r).and_then(|r| r.rulers.get(i));
        if let Some(old) = lead.old.and_then(one) {
            let living = lead.kind == K::Deposed || old.to.is_none_or(|t| t >= year);
            put("old", Some(if living { first_name(&old.name).to_string() } else { short(&old.name) }));
            put("house", house_of(&old.name).map(str::to_string));
            put("last", (lead.kind == K::After).then(|| first_name(&old.name).to_string()));
            put("how", death(&old.end).map(|d| d.0.to_string()));
            put("how2", death(&old.end).map(|d| d.1.to_string()));
            let same = lord.is_some_and(|l| house_of(&l.name) == house_of(&old.name));
            if !same {
                so.push("newhouse");
            }
        }
        if let (K::Regent, Some((r, i))) = (lead.kind, lead.old) {
            put("heir", one((r, i + 1)).map(|h| first_name(&h.name).split(' ').next().unwrap_or("").to_string()));
        }
        // What a realm sent away before its end is what was found, or would be.
        if lead.kind == K::Fall {
            let from = lead.us.and_then(name).unwrap_or_default();
            let of = |f: &&Find| f.name.strip_suffix(&from).is_some_and(|n| n.ends_with(" of "));
            let sent = h.finds.iter().filter(|f| f.kind == Trace::Relic).find(of);
            put("word", Some(sent.map_or("crown".to_string(), |f| relic(&f.name))));
        }
        if lead.kind == K::Faith {
            let f = h.faiths.get((lead.sides[0] as usize).wrapping_sub(1));
            put("faith", f.map(|f| followed(&f.name)));
            put("creed", f.and_then(|f| f.creed.get(1)).cloned());
            put("god", f.map(|f| f.god.clone()));
            put("founder", f.map(|f| f.founder.clone()));
            let goal = l.holder(lead.goal, year);
            if us == Some(goal) {
                so.push("holder");
            }
        }

        // What the history is about to do.
        if let Some(us) = us {
            so.push("us");
            let fall = l.end_of(us);
            if fall <= end.saturating_add(10) {
                so.push("falls");
            }
            if them.is_some_and(|t| l.war(us, t, year, end + 8)) {
                so.push("war");
            }
            if lord.is_some_and(|l| l.end.starts_with("Overthrown") && l.to.is_some_and(|t| t <= end + 2)) {
                so.push("usurped");
            }
            let place = lead.town.map_or(h.settlements[home].tile, |t| h.settlements[t].tile);
            if l.holder(place, year) == us && l.held_until(place, year) <= end + 10 {
                so.push("lost");
            }
            if lead.sides.contains(&us) {
                so.push("ours");
            }
        }
        let by_river = |t: usize| l.w.river[t] != 0;
        let tile = h.settlements[home].tile as usize;
        if by_river(tile) || l.w.grid.around(tile).any(by_river) {
            so.push("river");
        }
        if them.is_some() {
            so.push("them");
        }
        if let Some((r, _)) = lead.old {
            let end = l.end_of(r);
            so.push(if end > year { "stands" } else { "fell" });
            if (1..46).contains(&(year.saturating_sub(end))) {
                so.push("lately");
            }
        }
        if l.w.grid.distance(h.settlements[home].tile as usize, lead.goal as usize) <= 4 {
            so.push("home2");
        }
        Slots { words, so, age: year.saturating_sub(lead.year) }
    }

    /// Whose turn each telling is in each of its turns: of all it could be told of then, the one that comes first by a lot
    /// drawn between those two alone. So one thing more to tell of takes a turn now and then, and leaves the others.
    /// Only the turns that `wanted` lets through are looked at, and each time `again` is another number the lots are drawn anew.
    fn turns(&self, leads: &[Vec<&Lead>], seed: u32, again: u32, wanted: impl Fn(u32, u32) -> bool) -> Vec<Ready> {
        let years = self.l.h.years;
        let done: HashSet<_> = self.asked.iter().map(|a| a.may.turn()).collect();
        let mut out = Vec::new();
        for (kind, sort) in SORTS.iter().enumerate() {
            for (n, telling) in sort.tellings.iter().enumerate() {
                let long = telling.needs.contains("long");
                // The few things that were always there would else be asked about by every generation.
                let slow = [K::Lair as usize, K::Wonder as usize].contains(&kind);
                let claim = if slow {
                    CLAIM
                } else if kind == K::Faith as usize {
                    2 * CLAIM
                } else {
                    100
                };
                let turn = if long { LONG_TURN } else { TURN * if slow { 2 } else { 1 } };
                // What is drawn again is for gaps, and those may be late in a turn.
                let last = match (long, again) {
                    (true, _) => turn / 2,
                    (_, 0) => turn - TURN / 2,
                    _ => turn - TURN / 5,
                };
                let told = stir(stir(seed, kind as u32), n as u32);
                let early = told % turn;
                for round in 0..=(years + early) / turn {
                    let (first, until) = ((round * turn).saturating_sub(early).max(1), (round + 1) * turn - early);
                    let last = (round * turn + last).saturating_sub(early).min(years);
                    if first > last || !wanted(first, last) || done.contains(&(kind, n, until)) {
                        continue;
                    }
                    let lot = stir(stir(told, round), again);
                    let mut can: Vec<(u32, &Lead)> = Vec::new();
                    for x in &leads[kind] {
                        let id = stir(lot, x.id);
                        if x.from <= last && x.by >= first && x.end > first && stir(id, 6) % 100 < claim {
                            can.push((id, x));
                        }
                    }
                    can.sort_unstable_by_key(|c| (Reverse(c.0), c.1.id));
                    let mut fit = can.into_iter().filter_map(|(id, x)| {
                        let from = x.from.max(first);
                        let to = x.by.min(last).min(x.end - 1);
                        let year = from + stir(id, 1) % (to.checked_sub(from)? + 1);
                        if !could(x, telling.needs, year) {
                            return None;
                        }
                        self.ready(x, Chance { id, kind: x.kind, telling: n, year, until })
                    });
                    out.extend(fit.next());
                }
            }
        }
        out
    }

    /// Has each part of the world take what is to be asked there, one at a time, by the lots they drew; and then, for years
    /// when few did, more of the same.
    fn run(&mut self, leads: &[Lead], seed: u32) {
        let part = parts(self.l.w);
        let few = (f64::from(part.iter().copied().max().unwrap_or(0) + 1) * FEW).round() as usize;
        let mut of = vec![Vec::new(); SORTS.len()];
        for x in leads {
            of[x.kind as usize].push(x);
        }
        let mut ready = self.turns(&of, seed, 0, |_, _| true);
        let rank = |r: &Ready| f64::from(stir(r.may.id, 2)) * SORTS[r.may.kind as usize].weight;
        ready.sort_by(|a, b| rank(b).total_cmp(&rank(a)).then(a.may.id.cmp(&b.may.id)));
        let mut taken: Vec<Vec<(u32, u32)>> = vec![Vec::new(); PARTS + 1];
        let mut open = vec![0usize; self.l.h.years as usize + 2];
        let last = open.len() - 1;
        let years = |r: &Ready| r.may.year as usize..(r.end as usize).min(last);
        let mut left = Vec::new();
        for r in ready {
            let long = SORTS[r.may.kind as usize].tellings[r.may.telling].needs.contains("long");
            let there = &mut taken[usize::from(part[r.goal as usize])];
            if !long && there.iter().any(|t| t.0 < r.end && r.may.year < t.1) {
                left.push(r);
                continue;
            }
            let span = years(&r);
            let when = (r.may.year, r.end);
            if self.take(r) {
                open[span].iter_mut().for_each(|n| *n += 1);
                if !long {
                    there.push(when);
                }
            }
        }
        self.fill(left, &mut open, few);
        // Where that is not enough, lots are drawn again for the turns that nobody took, and longest for the barest years.
        for again in 1..=16 {
            let few = if again > 4 { few * 3 / 4 } else { few };
            // How many years up to each are low.
            let mut lows = vec![0u32];
            for n in &open {
                lows.push(lows[lows.len() - 1] + u32::from(*n < few));
            }
            let low = |a: u32, b: u32| lows[b as usize + 1] > lows[a as usize];
            if low(EARLY.min(last as u32), last as u32) {
                let mut more = self.turns(&of, seed, again, low);
                more.sort_by(|a, b| rank(b).total_cmp(&rank(a)).then(a.may.id.cmp(&b.may.id)));
                self.fill(more, &mut open, few);
            }
        }
    }

    /// Takes those that fall in years with few open, as long as no year comes to have more than its share.
    fn fill(&mut self, ready: Vec<Ready>, open: &mut [usize], few: usize) {
        let mut told: HashSet<_> = self.asked.iter().map(|a| a.may.turn()).collect();
        for r in ready {
            let last = open.len() - 1;
            let span = r.may.year as usize..(r.end as usize).min(last);
            let then = &open[span.clone()];
            let room = then.iter().any(|n| *n < few) && then.iter().all(|n| *n < PARTS);
            let this = r.may.turn();
            let near = |a: &&Asked| {
                a.quest.from < r.end
                    && r.may.year < a.end
                    && self.l.w.grid.distance(a.quest.tile as usize, r.at as usize) < CROWD
            };
            if room && !told.contains(&this) && self.asked.iter().filter(near).count() < 2 && self.take(r) {
                told.insert(this);
                open[span].iter_mut().for_each(|n| *n += 1);
            }
        }
    }

    /// Adds one, unless the same thing is being asked about already; only a relic has two after it at a time.
    fn take(&mut self, ready: Ready) -> bool {
        let same = |a: &Asked| a.may.kind == ready.may.kind && a.quest.goal == ready.goal;
        let then = |a: &Asked| a.quest.from < ready.end && ready.may.year < a.end;
        if ready.may.kind != K::Relic && self.asked.iter().any(|a| same(a) && then(a)) {
            return false;
        }
        let Some(asked) = self.ask(ready) else { return false };
        self.names.insert(asked.quest.name.to_lowercase());
        self.texts.insert(asked.quest.text.clone());
        self.asked.push(asked);
        true
    }

    /// Ties some to others open all the while they are: by a person, or by what is found.
    fn join(&mut self) {
        let mut more = Vec::new();
        for this in &self.asked {
            let id = stir(this.may.id, 4);
            if id.is_multiple_of(4) {
                continue;
            }
            let grid = self.l.w.grid;
            let fits = |o: &&Asked| {
                let shared = o.realms.iter().flatten().any(|r| this.realms.contains(&Some(*r)));
                let near = || grid.distance(o.quest.tile as usize, this.quest.goal as usize) <= REACH;
                o.may.id != this.may.id
                    && o.quest.from <= this.quest.from
                    && o.end >= this.end
                    && (shared || o.quest.goal == this.quest.goal)
                    && near()
            };
            let Some(other) = self.asked.iter().filter(fits).max_by_key(|o| stir(id, o.may.id)) else { continue };
            let town = self.l.town_at(other.quest.tile, this.quest.from).map(|t| self.l.h.settlements[t].name.clone());
            let mut words = vec![("other", other.quest.name.clone())];
            if let (Some(whom), Some(town)) = (&other.person, town) {
                words.extend([("whom", whom.clone()), ("at", town)]);
            }
            let slots = Slots { words, so: Vec::new(), age: 0 };
            let told = (0..JOINS.len()).find_map(|n| slots.tell(JOINS[(id as usize / 4 + n) % JOINS.len()]));
            more.extend(told.map(|t| (this.may.id, t)));
        }
        let more: HashMap<u32, String> = more.into_iter().collect();
        for a in &mut self.asked {
            if let Some(more) = more.get(&a.may.id) {
                a.quest.secret.push(' ');
                a.quest.secret.push_str(more);
            }
        }
    }
}

/// Which part of the world each tile is in: as many as its land has room for, each feeding about as many people.
fn parts(w: &World) -> Vec<u8> {
    let mut out = vec![0u8; w.grid.len()];
    let land: Vec<usize> = (0..w.grid.len()).filter(|t| !w.is_water(*t)).collect();
    let many = land.len().div_ceil(LAND_TO_ONE).clamp(1, PARTS);
    let mut whole = vec![(land, many)];
    let mut done = 0;
    while let Some((mut tiles, many)) = whole.pop() {
        if many < 2 || tiles.len() < 2 {
            tiles.iter().for_each(|t| out[*t] = done);
            done += 1;
            continue;
        }
        let at = |t: &usize| w.grid.at(*t);
        let span = |of: &dyn Fn(&usize) -> usize| {
            tiles.iter().map(of).max().unwrap_or(0) - tiles.iter().map(of).min().unwrap_or(0)
        };
        let wide = span(&|t| at(t).0) >= span(&|t| at(t).1);
        tiles.sort_unstable_by_key(|t| if wide { (at(t).0, at(t).1) } else { (at(t).1, at(t).0) });
        let worth = |t: &usize| w.feeds.get(*t).copied().unwrap_or(0.0) + 1.0;
        let half = tiles.iter().map(worth).sum::<f64>() * (many / 2) as f64 / many as f64;
        let mut sum = 0.0;
        let cut = tiles.iter().take_while(|t| {
            sum += worth(t);
            sum < half
        });
        let cut = cut.count().clamp(1, tiles.len() - 1);
        let rest = tiles.split_off(cut);
        whole.extend([(tiles, many / 2), (rest, many - many / 2)]);
    }
    out
}

/// "Great seal" in a title is "Great Seal".
fn titled(words: &str) -> String {
    let small = ["of", "the", "at", "a", "in", "and"];
    let each = words.split(' ').map(|w| if small.contains(&w) { w.to_string() } else { capital(w) });
    each.collect::<Vec<_>>().join(" ")
}

const JOINS: [&str; 7] = [
    "What is found here will mean something to {whom} at {at}, who has other business: {other}.",
    "{whom} at {at} has been asking about the same people, and is worth a visit first. See {other}.",
    "There is something in it with the name of {whom} of {at} on it, which bears on {other}.",
    "Whoever has seen to {other} will find this one half done.",
    "{whom} at {at} was told the same story by the other side, and has drawn other conclusions ({other}).",
    "It has a loose end, and the loose end is {other}.",
    "{whom} of {at} would pay for the answer, and has troubles that whoever brings it will hear about: {other}.",
];

/// What is wanted and by whom through a whole history, in the order it is first asked. Nothing in the history is changed by it.
///
/// Each is settled by what it is about and never by how many there are, so what an author adds to a history leaves the quests
/// of the rest of it as they were.
pub fn quests(world: &World, history: &History, seed: u32) -> Vec<Quest> {
    if world.grid.is_empty() || history.settlements.is_empty() {
        return Vec::new();
    }
    let l = Lore::new(world, history);
    let leads = leads(&l, seed);
    let towns = history.settlements.iter().map(|s| s.name.as_str());
    let places = history.realms.iter().map(|r| r.name.as_str()).chain(towns).collect();
    let mut t = Teller {
        l,
        places,
        names: HashSet::new(),
        texts: HashSet::new(),
        says: SORTS.iter().map(|s| s.tellings.iter().map(Says::of).collect()).collect(),
        asked: Vec::new(),
    };
    t.run(&leads, seed);
    t.join();
    let mut asked = t.asked;
    asked.sort_unstable_by_key(|a| (a.quest.from, a.may.id));
    asked.into_iter().map(|a| a.quest).collect()
}

// ---- what they say ----

/// One way a quest is told, all of a piece, in the words that `Slots` fills. `needs` says when it can be.
struct Telling {
    needs: &'static str,
    names: &'static [&'static str],
    giver: &'static str,
    ask: &'static str,
    against: &'static str,
    /// Those with a condition first, as `fate` answers it, and the plain one last.
    otherwise: &'static str,
    secret: &'static str,
    reward: &'static str,
}

#[allow(clippy::too_many_arguments)]
const fn t(
    needs: &'static str,
    names: &'static [&'static str],
    giver: &'static str,
    ask: &'static str,
    against: &'static str,
    otherwise: &'static str,
    secret: &'static str,
    reward: &'static str,
) -> Telling {
    Telling { needs, names, giver, ask, against, otherwise, secret, reward }
}

/// A house put off its throne.
static HEIR: &[Telling] = &[
    t("", &["The Other House", "The Chancery Box", "What {house} Is Owed"],
        "{p} of {house}, a grandchild of {old}",
        "My house ruled {us} until {year}. There is a tin box in the chancery at {seat} with our marriage papers in it, and without them I'm a liar with a good nose. {lord}'s clerks don't know what they have. Bring it to me before one of them learns to read our hand.",
        "{q}, who keeps the chancery at {seat}, has served two houses and means to die in bed. Nothing leaves without a signature, and {q} remembers signatures.",
        "The box goes for scrap when the shelves at {seat} are cleared, and in another generation nobody alive has met a ruler of the house of {house}.",
        "The papers show that {old} had the marriage set aside. {p} has been told that they are good, by somebody who has seen them.",
        "A ring that a dozen old families in {us} will still open their doors to, and a promise of land that is worth exactly what {p} is."),
    t("", &["The Dyer's Girl", "Under the Washing", "The Child from {seat}"],
        "{p}, nurse to the children of {old}",
        "I carried the youngest out of {seat} in {year}, under a load of washing, and left her with a dyer there when they shut the roads. She thinks that she's his. Now somebody is going round asking dyers how old their daughters are. Get her out of {seat} and bring her here to {home}. Don't tell her why until you're over the bridge.",
        "{q}, a clerk of {lord}'s, is asking politely and writing down the answers. {q} was told to find the girl and was not told what for, and has begun to wonder.",
        "{q} works through the list by the end of the year. There are nine dyers in {seat}.",
        "The girl has known for years. She has been waiting to see which side would come first, and has a price for each.",
        "{p}'s savings, sewn into a quilt, and the names of everybody at court who was kind in {year}."),
    t("flip", &["A Child with {old}'s Chin", "The Count at {home}", "No Such Child"],
        "{lord}, who rules {us}",
        "I'm told there's a child at {home} with {old}'s chin. I don't hurt children. I want that one at my table, fed and taught, where I can count it. Bring it here quietly and nobody at {home} needs to be counted at all.",
        "The whole of {home}, which has agreed that there is no such child and says so in the same six words.",
        "Soldiers are sent instead, and to be on the safe side they bring back three.",
        "The child belongs to the smith and only looks the part. The one {lord} should worry about is {q}, who is thirty, speaks for the town, and will be the one to show visitors round.",
        "A tax remitted, a pardon with the name left blank, and a room at {seat} for as long as {lord} has one."),
    t("", &["Forty on the Stair", "The Door at {seat}", "Door Money"],
        "{p}, once of the guard of {old}",
        "There were forty of us on the stair at {seat} in {year}, and we opened the door. We were paid for it. One of us wouldn't, and his widow still lives at {seat} on what she earns by sewing. I've kept my share in a jar. Take it to her. Don't say it's from me, and don't let the others know that anyone still has theirs.",
        "The other guards who are left. {q} speaks for them, has done well since, and doesn't want the story told in {seat} by anyone with money in his hand.",
        "{p} takes the jar in person, and is found on the road with the jar broken and nothing missing.",
        "The widow knows who opened the door, because her husband did. He was killed for asking to be paid more.",
        "A guardsman's sword from the old household and the password for the river gate at {seat}, which nobody has thought to change."),
    t("birthplace here", &["The Bed at {home}", "{old}'s Bed", "Lodging for {lord}"],
        "{p}, innkeeper at {home}",
        "{lord} is coming to {home} this season, to be seen in the town that the house of {house} came from. The best bed is mine. Since the letter came I've had four people offer me money for the night porter's job. I want somebody at the head of the stairs who hasn't got a grandfather in this.",
        "{q}, one of the four, had two brothers at {seat} in {year}. The other three are taking {lord}'s money to see what {q} does.",
        "The visit goes off without a drop of blood, {q} is not seen again, and nobody at {home} speaks to {p} from that day.",
        "{lord} isn't coming. The letter was sent to four towns, to see who would apply.",
        "Free board at {home} for life, and what the four would-be porters paid to be thought of."),
];

/// A ruler put off a throne who is living somewhere under another name.
static DEPOSED: &[Telling] = &[
    t("", &["The Beekeeper of {town}", "In Ink, with Witnesses", "{old}, Signed"],
        "{lord}, who rules {us}",
        "{old} is alive. I had that from three people who don't know each other: somewhere near {town}, keeping bees, under another name. I don't want a head. I want a sheet of paper that says the crown was given up freely, signed, with two witnesses who can write.",
        "{old}'s neighbors, who guessed long ago and have grown fond of the honey, and one old servant, {q}, who still tastes everything first.",
        "{old} dies in bed near {town} with nothing signed, and for years afterward there are people who claim to have been promised the crown.",
        "{old} would sign it tomorrow, and has written to say so twice. Somebody at {seat} has both letters.",
        "The rents of a mill for each witness, and for whoever brings the paper, any one thing out of {old}'s old wardrobe."),
    t("", &["A Jar of Honey for {old}", "The Steward's Errand", "Warn the Bees"],
        "{p}, once steward to {old}",
        "They know at {seat}. I've seen the order, and it only wants a name filled in. There's a cottage by {town}, blue door, bees. Say that the plums are early this year. Then help pack, because {old} never learned to.",
        "{q}, who was sent by {lord} with the order and a purse, and has been told that this is about unpaid taxes.",
        "{q} finds the blue door first, looks through the window at who lives there, and has to decide alone.",
        "{old} is tired of moving house, and will want to know what whoever comes thinks of the one who rules now. It is a real question.",
        "The silver that {p} walked out with in {year}, all of it marked, and two good horses."),
    t("", &["{old}'s Handwriting", "The Law Nobody Sealed", "One Page Short"],
        "{p}, a judge at {seat}",
        "I have a case that turns on a law of {old}'s, and the last page of the only copy is gone. {lord}'s people say that it was never written. I think that the one who wrote it is alive, near {town}, and I need four lines in that hand. I don't care which of them ought to be on the throne. I've got two families and a river.",
        "{q}, who has had the use of the river since {year} because the page is missing, and knows where it went.",
        "The case is decided for {q}, and the other family sells up and goes.",
        "The four lines give the river to the crown. Both families lose, and {old} remembers it perfectly well.",
        "{p}'s judgment, once, in any matter that isn't murder."),
];

/// A ruler's tomb.
static TOMB: &[Telling] = &[
    t("stands newhouse -45", &["The Ring in the Wall", "{old}'s Ring", "Opening {old}"],
        "{lord}, who rules {us}",
        "I want {goal} opened. {old}'s house is done and mine has the throne, but there's a ring that every ruler of {us} was crowned with, and I was crowned with a copy. I'd rather that you found it than that somebody else did. Do it at night and put the stones back.",
        "{q} keeps the grave, was paid for it in advance by {old}, and doesn't think that a bargain is over because one side of it is dead.",
        "The story of the copied ring is told in every tavern in {us} by the next harvest, with the jeweler's name.",
        "The first coffin is empty and was meant to be found so. Beyond it, with the rings, are letters to {old} from {lord}'s own family, asking for money.",
        "{lord}'s favor, and since that can't be spent, a purse, a horse from the royal stable and a very good reason to be somewhere else."),
    t("10+", &["Someone Leaves Flowers", "Flowers for {old}", "The Thursday Flowers"],
        "{p}, keeper of the temple at {home}",
        "Somebody leaves flowers at {goal}, every week, whatever the weather. I look after the dead of this district and it isn't me, and it isn't any family that I know of. {old} has been in there since {year}. I'd like to know who still cares, before the people who don't care for that find out.",
        "{q}, whose family lost its land under {old} and has never had it back, sits up there some nights with a dog.",
        "One week there are no flowers, and {q} stops going up, and {p} finds that the not knowing is worse.",
        "It is a girl of twelve, paid by a will. The money runs out this year, and the lawyer has been told to keep a list of anyone who asks.",
        "A bed at the temple whenever it is wanted, and the key to the bone house, where people have hidden things before."),
    t("79-115", &["One of Two", "The Hole behind {goal}", "Who Came Out"],
        "{p}, a widow of {home}",
        "Two of them went in behind {goal}. One came out, and he said that there was nobody with him, and he has a slate roof now. I don't want what's in there. I want to know what's on the wall by the way in, because my husband could write his name and he wrote it on everything.",
        "The one who came out is {q}, who is on the council at {home}, and has been good to {p}, and would like to go on being thought so.",
        "{q} has the hill behind {goal} filled in at his own expense, as a kindness to people with sheep.",
        "The names are there. So is a tally of days, and {q} waited at the mouth of the hole for four of them.",
        "The husband's tools, which are good ones, and half of a gold cup that came home in {q}'s coat."),
    t("fell lately", &["Moving {old}", "A Grave Too Far", "Bones for {seat}"],
        "{p}, who still keeps the birthdays of the rulers of {gone}",
        "There's no {gone} now and nobody to mind {goal}. The roof won't last. We want {old} brought to {seat}, where there are eleven of us left who'd stand by a grave. Bring all of it, and the sword. We've dug the place already, under a woodshed.",
        "{lord} of {us} has no wish to see {seat} with a grave in it that people take their hats off to, and {q}, who reports on such things, has counted the eleven.",
        "The roof comes down in a wet spring, and the eleven are nine, and then five.",
        "The coffin that anybody would find is empty. {p} knows it, and wants to see whether those who are sent will say so.",
        "The household book of {gone}, which says where three more things were put, and eleven people's silence."),
    t("40+", &["The Wrong Year", "Four Lines for {old}", "A Correction in Stone"],
        "{p}, who is writing a history at {home}",
        "Every book has {old} dying in {year}. I have a letter in {old}'s hand from the year after. Somebody read me the stone at {goal} once and said that the last figure looks newer than the others. Go and take a rubbing, and look behind it if it comes away. I've already told the publisher.",
        "{q}, whose family's title dates from {year} and would not date from the year after.",
        "The book comes out with {year} in it, and a sour footnote that makes {p} two enemies and no friends.",
        "The letter is a forgery, and a kind one: it was written to a child by somebody who hadn't the heart to say. The stone is right.",
        "{p}'s notes, which place several old graves that are on no map, and one's name spelled correctly in the acknowledgments."),
    t("stands", &["The Oath at {goal}", "Sworn on {old}", "Both Hands on the Stone"],
        "{p}, elder of {home}",
        "Two brothers here have been fighting over a farm for nine years and I've run out of things for them to swear on. They'll both swear on {old}, with a hand on the stone. I need them walked there and walked back, alive, with the same number of ears, and I need somebody who'll listen to exactly what each one says.",
        "The brothers, and {q}, who buys land in {home} cheaply when the owners are tired.",
        "One brother is found in a ditch at lambing time, and {q} makes the other a fair offer.",
        "There is a third share in the farm, their sister's. She walks a mile behind them the whole way, and each brother thinks that the other asked her.",
        "The use of a field at {home}, a barrel of cider and the goodwill of anybody who has had to live next to the brothers."),
];

/// What was carried off or hidden when a realm fell.
static RELIC: &[Telling] = &[
    t("them", &["The {what} of {gone}", "Two Claims on {gone}", "Before {them} Does"],
        "{lord}, who rules {us}",
        "The {what} of {gone} never got where it was going in {year}. It's in {goal}, and I'm sure of it because {foe} of {them} is sure of it too. I hold the land that {gone} was ruled from. {foe} has a great-aunt. Bring me the {what}, and let {foe} have the great-aunt.",
        "{foe} of {them}, whose claim is honestly the better one, has sent {q} with a map and a lawyer.",
        "[war] {us} and {them} are at war soon enough, and each side carries a picture of the {what} into it.|{q} goes home with a {what}, and {lord} has to call it a fake in public without ever having seen it.",
        "The {what} that stands where a thief would look is a copy. Whoever brings home the wrong one will be believed until somebody turns it over.",
        "A house in {us} with the taxes paid for a lifetime, and a place to stand at the next coronation."),
    t("them", &["A Great-Aunt's Portion", "{them} Asks Nicely", "The Better Claim"],
        "{q}, who goes about for {foe} of {them}",
        "My employer rules {them}, and is the nearest living relation of the last house of {gone}, on paper, stamped. The {what} is hers by blood as I would say to a judge, or his, I forget which I'm to call it. It's in {goal}. {lord}'s people have the shorter road. I have the longer purse and I've been told not to bring it home full.",
        "{lord} of {us}, who holds the country round {goal}, needs the {what} more than {foe} does and has told the farmers to report strangers.",
        "[war] {us} and {them} go to war, and the {what} is named in the declaration, third on the list.|The {what} stays where it is, {q} is recalled and explains it at length, and both rulers go on being painted with it.",
        "The claim is a good one, but there is a better: a schoolteacher at {home}, who knows it and has asked not to be mentioned.",
        "Whatever is left in the purse, which {q} will open and count out on the table."),
    t("gold 20-95", &["The Unfinished Side", "My Grandmother's {what}", "A Good Copy"],
        "{p}, a goldsmith of {home}",
        "My grandmother was paid to make a {what} like the one that {gone} had, in three weeks, for people who didn't give their names. She never got to finish the back. That copy is sitting in {goal} being taken for the real thing, with her mark on it, and I've just been made master of my guild. Bring me the copy. I don't want to hear about the other one.",
        "{q}, who sold a share in the {what} of {gone} to five different buyers and needs all of them to go on believing in it.",
        "{q} brings the copy out for a sale at {home}, and it is turned over in front of forty people.",
        "The mark isn't the grandmother's. It is {p}'s father's, who said that he had never been near the place.",
        "Any piece in the shop, or an exact copy of any small thing, with no questions and no mark."),
    t("-25", &["The Last Warden's Child", "Six Bunks", "Relieving the Guard"],
        "{p}, whose father was a warden of {goal}",
        "Six of them went in with the {what} when {gone} ended, to keep it until they were told to stop. Nobody was left to tell them. My father used to come out at midwinter and he doesn't now. I want somebody to go down there and say that it's over, in proper words. I've written the words out. And if he's past hearing it, read it anyway.",
        "Whoever is still on duty. The wardens' orders were to let nobody by, and they kept to orders when there was no pay, no bread and no {gone}. {q} was the youngest of them and the strictest.",
        "The lamp that shepherds see near {goal} is lit a little less often, and then not.",
        "The words that {p} wrote out are not quite right. The true ones are in the wardens' room, over the door, and they say who may relieve the guard: anybody who asks after the men first.",
        "The father's back pay, which {p} has been keeping an account of, and a whistle that somebody inside will know."),
    t("long hangs 60+", &["{seat} Wants Its {what}", "The Empty Hook at {seat}", "The Clean Square"],
        "The council of {seat}",
        "The {what} was ours before it was {gone}'s. It hung in the hall here at {seat}, and there's a clean square on the wall where it hung. Every year on the day we look at the square. We've voted money for this nine times, and each time the people we paid came back with a different story. We'd like it to stop being a story.",
        "The council's own clerk, {q}, whose family has drawn the search money for three generations and spent it carefully.",
        "The square is painted over in the end, by a council that was born after everybody who could describe it.",
        "The {what} was sold by the council itself, in a bad winter, and the minutes of that meeting are pasted together. It was hidden by the people who disagreed.",
        "The money voted, all nine sums of it on paper and about two in the box, and the freedom of {seat}."),
    t("45-78", &["Seventh on the List", "The Cart That {gone} Lost", "What the Boy Saw"],
        "{p}, who is very old, at {home}",
        "I was the boy with the sheep. I saw the cart come by in {year} and I saw it go back light. They gave me a button to forget it. I've told that story for bread all my life and never once told where, because the one who gave me the button had such a face. He'd be dead now. It's {goal}. I'd like to know what I was forgetting.",
        "{q}, who has bought {p} a great many suppers, writes down each version and is nearly sure of the place.",
        "{p} dies in the spring, and the last person to buy the supper was {q}.",
        "The button is the key: pressed into the wall past the false {what}, it fits. {p} doesn't know that, and has been offered good money for it twice.",
        "The button, and the story, which can be told for bread."),
];

/// Where a realm was ruled from, and isn't now.
static CAPITAL: &[Telling] = &[
    t("15+", &["One Door at {goal}", "{old}'s Keys", "The End of the Corridor"],
        "{p}, whose family kept the keys of {goal}",
        "We've had these keys since {year}. Forty-one of them, and I've tried forty. The last fits a door at the end of a corridor in {goal}, and my mother, who wasn't afraid of anything, told me to leave it. I've got children now and I don't want to be the one who tells them to leave it. Go and open the thing. I'll wait outside with the lamp.",
        "{q}, who sleeps in {goal} without leave and has reasons of his own to keep people out of that corridor.",
        "The roof over that end goes, and the door with it, and {p} never knows whether to be sorry.",
        "It is the room where {old} hid the court's letters. They show which families sold {gone}, and the family with the keys was paid the most.",
        "The keys, all of them, several of which fit doors that people are still living behind."),
    t("us -60", &["Rooms for a Governor", "{lord} Wants the Hall", "Nobody Sleeps There"],
        "{q}, governor for {lord} of {us}",
        "I'm supposed to govern from {goal}. It has a hall, a well and a roof over most of it, and I'm living over a chandler's shop, because no cook, groom or carpenter will stay past dark. I don't believe in it, whatever it is. I believe that somebody doesn't want {us} sitting where {gone} sat. Find out who, and don't be dramatic.",
        "{p}, the laundress, who does the haunting with a sheet, a bucket and two nephews. She was a scullery maid there under {old} and saw what the last people to move in did with the furniture.",
        "[lost] The governor is still over the chandler's when {us} loses the town, and is able to pack in an hour.|The governor sends to {lord} for soldiers, who move in, light fires in the wrong grates and burn down the east end.",
        "There really is something wrong with the place. The floor of the hall is held up by one beam, and {p} has been keeping people off it.",
        "A post in the governor's household with a salary, a uniform and very little to do."),
    t("8-50", &["Lights at {goal}", "The Lamp in the Long Gallery", "Oil for {goal}"],
        "{p}, who sells lamp oil at {home}",
        "Somebody buys a can of oil from me on the first of the month, pays in coin that was struck for {gone}, and goes off toward {goal}. Then there's a light in the upper windows for a week. I like the custom. What I don't like is that last month I was offered ten times the price to say when he comes.",
        "{q}, who made the offer, was one of those who carried furniture out of {goal} in {year}, and thinks that the lamp has something to do with what was carried.",
        "One month nobody comes for the oil, and there is a light in the windows all the same, moving fast from room to room.",
        "The buyer is copying the paintings before the damp has them, and is up to the last ruler but two.",
        "A year's oil, and the coins of {gone}, which certain people will pay for by weight and others by feeling."),
    t("long 10+", &["The Debt of {gone}", "Paper from {goal}", "What {gone} Borrowed"],
        "The council of {home}",
        "{gone} borrowed from this town. Grain, carts and forty young men, all written down, and the paper was signed at {goal} and kept there. We've been told by every ruler since that if we could show the paper it would be honored. We think that they say so because they know nobody will go in. Go in.",
        "Whoever happens to rule at the time, politely, through {q}, who would then owe {home} for forty young men with interest.",
        "The paper goes the way of the rest of the shelves, and {home} goes on being told that it had only to show it.",
        "The paper is there and has been receipted: {gone} did pay, in silver, to one councilor. The name is still on a street in {home}.",
        "A tenth of the debt if it is ever paid, and otherwise a cart, a team and the thanks of forty families."),
    t("25-85", &["The Unsealed Law", "{old}'s Last Morning", "Ink Still Wet"],
        "{p}, a clerk at {home}",
        "On the last morning {old} dictated a law and there was nobody to seal it. My grandfather held the pen. He said it was the only good thing that he ever wrote out, and that it's lying in the council chamber at {goal} under a paperweight, and that nobody who came after wanted to have found it. I'd like to read it. I'd like a few others to read it too.",
        "{q}, a landowner near {home}, whose father did find it and came home very quiet.",
        "The page is lost, and the grandfather's version, which grows with each telling, is recited at a meeting that is broken up with sticks.",
        "It frees the tenants of every crown farm. It isn't law, but there are three thousand people round {home} who would act as if it were.",
        "{p}'s hand, which is as good as any seal, on one document."),
];

/// A town that was given up.
static RUIN: &[Telling] = &[
    t("-45", &["What Was Left on the Stove", "Back to {town}", "The House with the Pear Tree"],
        "{p}, who was born at {town}",
        "We went in an hour. My mother put the bread in and said that we'd be back for it. That was {year}, and I've a mind to know what else she thought we'd be back for, because on her deathbed she asked me if I'd shut the cellar. It's the house by the pear tree at {goal}. I can't go. I've tried twice and I get as far as the gate.",
        "{q}, who lived next door, went back the same week, and has never said what for.",
        "The cellar falls in, {p} dreams about it all the same, and {q} comes to the funeral and stands at the back.",
        "She put a neighbor in the cellar, for his own good, on the night they left. {q} let him out and kept quiet. He is living at {home}.",
        "The deed to the house, a dozen of the pears each autumn and anything in the cellar but the one thing."),
    t("-60", &["The Receipt from {town}", "The Town Chest", "Eleven Households"],
        "{p}, who speaks for the families from {town}",
        "When {town} was given up there was a chest, and there's a receipt for it, and I have the receipt. Eleven households put in what they had. It was to be sent on after us. It's still down there under {goal}, with a list. We don't agree about much, the eleven of us, but we agree that it's not yours. Bring it out and we'll pay you out of it in front of everybody.",
        "The eleventh household. {q} says that they put in twice and were written down once, and is already on the road.",
        "{q} gets to the chest first, takes out exactly what was owed, by his own count, and leaves the lid open.",
        "The clerk who made the list left out a twelfth household, because the town had agreed to. There are people from it in {home}, and they know.",
        "A twelfth of the chest, which is what each household was going to say that the others had offered."),
    t("home2 12+", &["Whose Hill Is {goal}", "Grass on {town}", "Sheep at {goal}"],
        "{p}, reeve of {home}",
        "Our sheep have been on {goal} since {year}, when the last of {town} went. Now a man has come with a paper that says his people never sold. He wants rent, back to {year}. If there's a stone in the market hall there with the town's common rights cut in it, as my father said there was, then he can go and whistle. If there isn't, I'd like to know before he does.",
        "{q}, the man with the paper, who was brought up on stories of {town} in a rented room and has no other home to go to.",
        "The case goes to {lord}'s court, takes four years, and the hill is awarded to neither.",
        "The stone is there and says that the hill belongs to whoever is buried on it. Both sides have somebody.",
        "Forty sheep, or the wool of a hundred, or half of a hill with a view."),
    t("-50", &["The Bell of {town}", "Ringing for Nobody", "A Bell in the Well"],
        "{p}, keeper of the temple at {home}",
        "{town} had a bell, and they couldn't carry it, so they put it down the well at {goal} and swore to come back. None of them did. Our own bell cracked at the new year. I'm not asking you to rob a well. I'm asking you to ask whoever is left of them, get a yes, and then rob the well.",
        "{q}, the only one of the bell's old ringers still living, who has said no to three temples and an army.",
        "A captain passing through has the bell out in an afternoon and it is melted for spear butts.",
        "{q} will say yes to anybody who offers to ring it once at {goal} first. Nobody has thought to.",
        "The cracked bell, which is still four hundredweight of good bronze."),
    t("20+", &["Smoke at {goal}", "The New People of {town}", "Rent for a Ruin"],
        "{p}, a tax officer of {us}",
        "I'm paid to list hearths. {town} was struck off in {year}, and I've just counted nine smokes over {goal}. If I write that down, somebody has to go and collect. I'd like to know who they are first. I've got a bad feeling that I know, and I've got a cousin who deserted.",
        "The people at {goal}, who have run from {lord}'s army with their families. {q} was their sergeant, still is, and has set a watch.",
        "[war] {lord}'s army needs men again, and somebody else counts the smokes.|The next officer is keener. The nine hearths are put out in one night, and four of them were children's.",
        "There is no cousin. {p} deserted from the same company, a year before they did, and wants to know whether they would have him.",
        "Nine hearths left off a list, and any other mistake that {p} can be asked to make with a pen."),
    t("plague 15+", &["White Crosses", "The Doors at {goal}", "Who Shut {town}"],
        "{p}, a physician of {home}",
        "{town} was shut with the sick inside it in {year}. I have the order. I've also got a letter from the doctor there, sent out the day before, that says the sickness was over. Somebody had read that and shut the gate anyway. The doctor's daybook will be in the last house with a light, wherever that was. I don't expect to like it.",
        "{q}, whose grandfather signed the order, and whose family has given to hospitals ever since without saying why.",
        "{p} publishes without the daybook and is made to apologize.",
        "The daybook says that the sickness came back that same night, and that the doctor asked for the gate to be shut. The letter was sent before he knew.",
        "{p}'s skill, for life, and a chest of medicines that are not sold to the public."),
];

/// Where armies met.
static BATTLE: &[Telling] = &[
    t("conquest -40", &["My Half of a Spoon", "The Third Tent", "He Owed Me a Boat"],
        "{p}, who carried a spear for {b}",
        "I was on {goal} in {year}, on the side that lost it. We'd each a half of the same spoon, my friend and I, for a joke, so they'd know us. I ran and he didn't. They put them all down in the barrow, and nobody took names. He's the one with half a spoon. I'd like the other half to go in with him.",
        "{q}, a farmer who sells what the plow turns up, and has said that nobody goes down there without paying.",
        "{p} goes down alone on the day of the battle, as he does each year, and one year isn't seen to come back up.",
        "There is no man with half a spoon in the barrow. He was taken prisoner, stayed, and is married to {q}'s sister.",
        "A soldier's pension, which is small and three years behind, and a boat."),
    t("us ours 25-80", &["The Pay for {year}", "A River That Wasn't There", "The Paymaster's Silver"],
        "{p}, who keeps the army accounts of {us}",
        "The pay for {goal} was written off as lost in the river. I've been over that ground with a map. There isn't a river. Four chests, in silver, for an army that was mostly dead by noon. I should report it. I'm reporting it to you, because the last clerk who reported it was promoted a very long way off.",
        "{q}, whose family rose rather quickly after {year} and has always been vague about the war.",
        "[falls] {us} runs out of money first, and then out of soldiers, with four chests of silver a week's ride from the treasury.|{p} is promoted a very long way off.",
        "The paymaster is sitting on the last chest. He shut himself in with it to keep it from {q}'s grandfather, and left a statement.",
        "One chest in four, and an entry in the books to explain it."),
    t("30-85", &["Two Orders", "Hold and Fall Back", "What the Captain Read"],
        "{p}, whose grandfather commanded at {goal}",
        "He's in the songs as the fool who gave ground at {goal}. He always said that he had two orders, an hour apart, and that one said hold and the other said fall back, and that both had the seal on. Nobody believed it. They'll be under the floor of the command tent, he said, because where else would you put a thing like that. I'm the last who'll ask.",
        "{q}, who writes the songs, and whose best one would need another ending.",
        "The song is sung at {p}'s wedding by somebody who doesn't know any better.",
        "Both orders are there, and both are in the grandfather's own hand.",
        "The commander's horse armor, which has hung in a barn since {year}, and a verse, if {q} can be brought to it."),
    t("20-120", &["Bones and a Boundary", "Neither Field", "Their Dead and Ours"],
        "{p}, elder of {home}",
        "Every spring the frost lifts a few more of them at {goal}. We bury ours and the people over the hill bury theirs, and we used to tell them apart by the buckles. There's no buckles left. Last spring it came to shovels. I want somebody who isn't from here to stand on that field for a week and say which are whose, and I don't much care if it's true.",
        "{q}, who speaks for the other side of the hill, lost a son in the business with the shovels and doesn't want it settled cheaply.",
        "It is shovels again at the thaw, and then it isn't only shovels, and {home} has fresh ones to bury.",
        "A company of {a} and a company of {b} changed coats before the battle, on a bet. Every bone that either village has ever buried was the other's.",
        "A week's keep, a flock's worth of wool and a place in two sets of prayers."),
    t("15-90", &["The Seventh Captain", "A Ring under a Glove", "Both Sides of {goal}"],
        "{p}, who has married into money at {home}",
        "There are seven captains in the barrow at {goal}, and my husband's people are very proud of the seventh. I've got his letters. He was writing to {b} the whole of that year, and he was wearing their ring. The family is putting up a statue. I'd like the ring out of there before some schoolmaster with a lamp goes looking for a likeness.",
        "The schoolmaster, {q}, who has the lamp and has already been promised a view of the barrow.",
        "{q} finds the ring, thinks about the size of the family, and sends a very short letter naming a sum.",
        "He was writing to {b} on orders. The proof is another letter, which {p} has read and didn't think important enough to mention.",
        "Money, promptly, and the unspoken understanding of a family that puts up statues."),
    t("ours 8-45", &["The Last Prisoner", "Exchange at {goal}", "Owed One Man"],
        "{p}, a sergeant of {us}, long past service",
        "After {goal} they gave back two hundred of ours and wrote two hundred and one. I've been to every farm between here and there. He was sixteen, he'd a stammer, and I told his mother that I'd count. There's a stockman's hut past the field that I was turned away from. I'm too well known there now.",
        "{q}, who turned the sergeant away, bought the boy's labor from a drunk officer and has been good to him ever since in every way but the one.",
        "{p} dies with the number wrong, and has it put on the stone.",
        "He has known for years that he could go. He has a name there that he can say without stopping.",
        "A sword of honor, a coat with real silver on it and the right to say that the count is closed."),
];

/// Where a plague's dead were put.
static GRAVE: &[Telling] = &[
    t("30-85", &["Nine Who Were Not Sick", "The Room with No Name", "Struck Once"],
        "{p}, gravedigger at {home}",
        "My grandfather buried the dead of {town} in {year} and kept a count, and he was a careful man. There are nine down there at {goal} that he counted by themselves. He wouldn't say why, only that they hadn't been ill. The wall he put up is weeping. I've got to open it to mend it, and I'd as soon not be the only one looking.",
        "{q}, of a good family at {home} that became a good family in {year}, all at once.",
        "{q} pays to have the wall made twice as thick, and stands over the masons until it is done.",
        "All nine owned land beside the same road. The deeds that moved it are in {q}'s name and are witnessed by the grandfather.",
        "The count itself, in a careful hand, with names, and the loan of a very steady man with a shovel."),
    t("10+", &["By the Sackful", "The Bone Buyers", "Good for Barley"],
        "{p}, keeper of the temple at {home}",
        "Someone is selling bone meal at {home} market, cheap and very white. I've no quarrel with a trade. But a farmer brought me a sack with a ring in it, and there's only one place round here with that many people in it. {goal} was left in my charge. Follow the cart, will you, and don't eat any bread until you've done it.",
        "{q}, who runs the cart, has five children, and reasons that the dead of {town} never fed anybody while they were alive either.",
        "The barley round {home} comes up beautifully. Somebody asks what was put on it, and nobody will buy it.",
        "The first customer was the temple. The last keeper bought forty sacks for the garden, and it is in {p}'s own books.",
        "The rings, if nobody claims them in a year and a day, and vegetables."),
    t("15+", &["The Doctors' Third Notebook", "Nine Pages That Agree", "The Cause"],
        "{p}, a physician of {home}",
        "Three doctors worked under {goal} in {year} to find out how it spreads. I have two of the notebooks. They stop on the same day, in the middle of the same sentence. The third will be down there. If they'd found it, then the next time it comes to {home} I could do something besides ring a bell.",
        "{q}, who trades in cloth, has heard what the two notebooks were leading up to, and has a warehouse full of it.",
        "The next time it comes, {p} rings the bell.",
        "The handwriting changes because two of the doctors had fallen ill, and the third went on writing for them, in their hands, so that nobody would be frightened. The answer is in it.",
        "A cure for something else entirely, that the same notebooks mention in passing, and half of any fame."),
    t("12-55", &["Rings with Labels", "Street and Door", "The Bearers' List"],
        "{p}, whose mother was a bearer at {town}",
        "She took one thing off each of them, and wrote down whose, so it could go back to the family. A ring, mostly, or a button. Then there was nobody to give them to. It's in a boot, under a bench at {goal}. I've the list. There are families from {town} all over {us} by now who never had so much as a button. I'd like to be the one who knocks.",
        "{q}, who has offered to buy the list and can only have one use for it.",
        "{q} does the knocking, with the same rings and a price for each.",
        "One line on the list has been cut out with a knife. It is {q}'s family, and what was taken wasn't a ring.",
        "Any ring that nobody will open a door for, and a bed in a great many houses."),
];

/// A town with the plague in it.
static PLAGUE: &[Telling] = &[
    t("", &["Bread over the Wall", "The Rope at {town}", "Baskets"],
        "{p}, baker, on the clean side of {town}",
        "We send the bread up on a rope, and they send the basket down, and nobody touches anybody. Yesterday the basket came down with the bread still in it. There are four hundred people left in {town}, behind that gate. I'm not brave, I'm a baker. But I'll bake whatever anybody is willing to carry in.",
        "{q}, who commands the cordon, has a wife behind that same gate and shoots at anything that crosses either way, because he promised to.",
        "The gate of {town} is opened when the smoke stops, and the bread is still on the step.",
        "They aren't eating the bread because someone in there has told them that it is how the sickness gets in. He is wrong, but he has kept forty people alive by being strict, and they will do whatever he says.",
        "Bread for as long as there is a {p}, and a word from everybody who comes out."),
    t("us", &["The Ship's Cook", "First to Fall Ill", "Where It Came Ashore"],
        "{p}, sent to {town} by {lord} of {us}",
        "I've been told to stop it, by somebody who has never had to stop anything. What I need is the first one. The first person who fell ill at {town} had been somewhere, and slept somewhere, and that somewhere is next. They say it was a cook. They say that he's been buried, and they say that he's been seen.",
        "{q}, who hid the cook, being his brother, and will hide him again.",
        "It goes along every road out of {town}, about as fast as a cart.",
        "The cook isn't ill and never was. He carries it, has worked that out, and is walking into the hills by himself with a goat.",
        "{lord}'s seal on a pass that opens any gate in {us}, at a time when all of them are shut."),
    t("", &["The Price of Vinegar", "Whose Well", "A Rumor at {town}"],
        "{p}, who draws water at {town}",
        "At {town} they're saying it's the well by the tannery, and they're saying the tanners did it. There'll be a crowd by tomorrow night. The tanners drink from that well. Half of them are dead of it. Find me something else for people to believe by tomorrow night, and I'd like it best if it was true.",
        "{q}, who started the story, has buried three children this month and can't do anything else about it.",
        "The crowd goes to the tannery. By the end of the week it has gone to the glovers as well.",
        "{q} is right that it's a well. It is the one at the temple, where the sick are taken to be blessed.",
        "Clean water, which is worth more than money at {town}, and the tanners, who won't forget it."),
];

/// Where something lives that nobody has moved.
static LAIR: &[Telling] = &[
    t("", &["Only the Glass", "Eleven Carts", "Bills of Lading"],
        "{p}, road reeve at {home}",
        "Eleven carts gone below {goal} since I took this job. Everybody says that it's what lives up there. But it's always the carts with glass or wine in them, never the ones with turnips, and I never heard of a beast that could read a bill of lading. Go and look at {goal} for me. Then come back and look at my clerks.",
        "{q}, a clerk at {home}, sells the lists to people who leave the wrecks at the door of {goal} for something else to be blamed for.",
        "Someone at last goes up and kills whatever is at {goal}. The carts go on being lost, and {p} is asked to explain it.",
        "Whatever is up there has begun to expect the carts. The last two were not robbed by anybody.",
        "A share of what is recovered, by the bottle, and any goods in the pound that nobody has claimed."),
    t("long", &["The Tenth Goat", "What {home} Pays {goal}", "The Lottery at {home}"],
        "The elders of {home}",
        "We leave nine goats a year at {goal}. We've always left nine, and it's always left us alone. This year it was nine goats and a note. It wants ten, and it wants them earlier. The thing is that none of us had known that it could write.",
        "{q}, the goatherd, who has driven the nine up there since boyhood and sold most of them on the far side of the hill.",
        "{home} pays ten, and then twelve, and has a meeting about whether it has to be goats.",
        "Something does live at {goal}, and has been living on two goats a year. It is thin, and has started to come down to see where the rest went.",
        "Nine goats, every year, for as long as it was going to be nine goats anyway."),
    t("", &["My Brother's Boots", "A Coat at {goal}", "Four of Them Went Up"],
        "{p}, a hunter from {home}",
        "Four went up to {goal} for the bounty. I was to be the fifth and I had a tooth. That was three winters ago. Last week I saw my brother's boots go by in the market at {home}, with somebody in them. I didn't say a thing. I want you to go up there and count, and I want there to be four.",
        "{q}, who was in the boots, and who came down alone and told nobody, because of what he had to do to come down.",
        "{p} asks {q} about the boots, one evening, in front of a fire, and only one of them comes to market after that.",
        "There are three. {q} is the brother. {p} had taken in the boots and not looked at the face, and half knows it.",
        "Four men's traps and dogs, and what is left of a bounty that nobody has ever collected."),
    t("us", &["A Line on {lord}'s Map", "The Straight Road", "Round {goal} or Through It"],
        "{p}, surveyor to {lord} of {us}",
        "{lord} drew a road on a map with a ruler. It goes through {goal}. If it goes round, that's four more days and two bridges, and I've to be the one to say so. I need somebody to go up there and tell me honestly whether the thing can be got to move, and I need it in writing, by somebody who came back.",
        "{q}, whose inn at {home} is on the long way round, has been feeding it.",
        "[falls] The road is still a line on a map when there is no more {us} to build it.|The road is begun straight. The work gang's cook is the only one who comes back to say how it went.",
        "It could be moved in a week. It stays because of the food.",
        "A toll on the new road, one coin in the hundred, wherever it ends up going."),
    t("", &["The Keeper of {goal}", "Leave It Be", "Five Lances from {seat}"],
        "{p}, who lives by herself below {goal}",
        "There's five young people coming up from {seat} with lances, to make a name at {goal}. I'd like you to talk them out of it. It's old, up there, and it's got a bad shoulder, and it keeps the hill as I like it. If it goes, I'll have sheep to the door in a year and then I'll have shepherds. I'm not joking about the shoulder. I've seen to it twice.",
        "{q}, the eldest of the five, whose father has told him not to come home without a head, and who is hoping for somebody to stop him.",
        "The five go up. Two come back with a head, and {p} is seen going up after dark with a bag of ointment.",
        "It isn't the one with the bad shoulder that anybody needs to worry about. She has raised its young by hand, and they are not shy of people.",
        "The only safe way up to {goal} and past it, which is worth a good deal to anyone who is ever in a hurry."),
    t("outlaws", &["Twenty at Table", "A Pardon for {goal}", "The Two-Headed Coin"],
        "{p}, whose daughter is at {goal}",
        "She went up to them at {goal} of her own accord, with a kitchen knife and a clean apron. I don't blame her. But there's a pardon being talked about for any of them that walk in by the first snow, and somebody up there isn't passing it on. She'd come if she knew. Read it to them at supper, when they're all sitting down.",
        "{q}, who runs things at {goal}, isn't covered by the pardon and knows it.",
        "The snow comes, and the pardon runs out with nineteen names on it that never heard of it.",
        "The pardon is a list. Whoever walks in is to be hanged by name, and the daughter wrote home to say that they all know that.",
        "Whatever is in the mother's stocking, and one favor from twenty people who are good at things."),
];

/// Something that was always there.
static WONDER: &[Telling] = &[
    t("long", &["The Path to {goal}", "Toll on a Wonder", "Forty Beds at {home}"],
        "The guild of innkeepers at {home}",
        "People come to see {goal} and they sleep here, and that's {home}, really, that's all it is. This year the path is shut. A hermit has moved in at the top and is telling them that there's nothing to see. The awful part is that they believe him, and they go home looking better than when they came. Talk to him. Offer him a bed.",
        "{q}, the hermit, who used to own the largest inn in {home} and means every word.",
        "The path grows over, and within a few years {home} is a place with forty empty beds and a very good view of nothing.",
        "He is right. What people came for stopped some time ago, and the guild has known and said nothing.",
        "A bed and board in {home} at any season, for anyone who can say truthfully that they've been to {goal}."),
    t("", &["The Missing Stone", "One Short at {goal}", "A Doorstep in {home}"],
        "{p}, a schoolteacher at {home}",
        "I take the children up to {goal} every year and we count what's there and draw it. I've thirty years of drawings. There's a piece gone since last spring, about the size of a door, and nobody could have moved it. And this will sound odd. The dogs in {home} won't go down Mill Street any more.",
        "{q}, a builder in Mill Street, who wanted one good doorstep and had eight oxen.",
        "The rest of the piece's neighbors at {goal} begin to lean, a little more each year, all the same way: toward {home}.",
        "The doorstep is warm in the mornings. {q}'s wife was dying, and isn't now, and he will not give it back.",
        "Thirty years of drawings, which taken together show something moving that nobody has noticed."),
    t("", &["The Promise at {goal}", "Married at {goal}", "Before the Leaves Turn"],
        "{p}, who is to be married at {goal}",
        "We said we'd meet there. Both families hate it, so it has to be that day and it has to be there, or they'll have found a reason. Mine I can handle. Theirs have a cousin on the road and he isn't clever, but there's a lot of him. Get me up to {goal} by the day. Dance, if you like. There won't be many.",
        "{q}, the cousin, who has been told that there's an inheritance in it and nothing about love.",
        "The day goes by. They each believe for the rest of their lives that the other didn't come.",
        "The other one has written to say that it's off, and {q} has the letter and has been trying to deliver it.",
        "A place at a table with half of two families, and the inheritance, which turns out to be a very good horse."),
    t("us", &["{goal}, Property of {lord}", "Crating a Wonder", "To Be Delivered to {seat}"],
        "{q}, agent for {lord} of {us}",
        "{lord} saw a picture of {goal} and wants it at {seat}. I said that it was a hill. I was given a budget. I've got rope, sixty men and a month, and what I'd like is for somebody with an honest face to go up, come back, and tell me in front of witnesses that it can't be done.",
        "{p}, who looks after the place for nobody in particular and has begun taking the wheels off things in the night.",
        "[usurped] {lord} is put off the throne before the first crate arrives, and it sits by the road for years with a piece of the wonder in it.|It is done, badly. What gets to {seat} is a heap, and what is left at {goal} is another.",
        "{lord} is ill, and was told that it would help. {q} knows and hasn't said, because sixty men have been working for less.",
        "The budget, or what is left of it, which would be a great deal if somebody were to say that it can't be done soon."),
];

/// A war that is being fought.
static WAR: &[Telling] = &[
    t("", &["Salt Beef for {town}", "The Back Gate of {town}", "Six Weeks' Bread"],
        "{p}, elder of {town}",
        "It's our walls they want, and we've got walls. We haven't got bread. I've counted it three times and it's six weeks. There are carts at {home}, paid for, and nobody will drive them, because {us} has riders on the road. I've got a gate that isn't on any plan of the town. I need somebody who can drive a cart without lights.",
        "{q}, who leads the riders for {us}, grew up at {town} and knows about the gate, and hasn't told anyone yet.",
        "[taken] {town} is eating its horses when {us} takes it.|[held] {town} holds out on rats and boiled harness, and those who lived don't talk about what else.|{town} goes hungry and hates whoever could have come.",
        "{p} has sold a third of what there was. The other two thirds are in the temple and are being guarded from {p}.",
        "Silver from the town's own altar, and a door in {town} that will open at any hour for as long as there is a {town}."),
    t("", &["The Word for the Ferry", "A Captain Who Wants Out", "Two Hundred Going Home"],
        "{p}, a captain of {us}",
        "I've two hundred men and I'd like to take home as many as I can count. {lord} wants {town}. {lord} hasn't seen it. My men haven't been paid and there's a river behind us, and the ferryman won't take soldiers without a word that I haven't got. Get me the word. I'm not deserting. I'm going to be lost, in good order, on the wrong bank.",
        "{q}, the captain's own lieutenant, writes to {seat} every week and believes in all of it.",
        "[taken] They are sent at the wall of {town} on the day that it falls, first, and {us} puts up a plaque.|They are sent at the wall of {town}, and there are sixty of them after it.",
        "The ferryman is waiting for exactly this. He has been paid by {them} to take them halfway.",
        "The company's strongbox, which is light, and two hundred people who remember a face."),
    t("", &["The Third Rider", "Who Killed an Envoy", "The Letter That Didn't Arrive"],
        "{p}, secretary to {foe} of {them}",
        "We sent {us} an offer. It would've stopped this. Three riders took it, and two were found, and {lord} says that nothing came. I believe {lord}, and that's what frightens me. The third had the letter in his boot. He was last seen near {town}, going the wrong way.",
        "{q}, who sells boots to both armies and has never had a year like it.",
        "The war goes on until everyone is too tired, and the peace that they sign is the letter, near enough, with more names on the back.",
        "The third rider read it. It gives away the village that he was born in, and he is on his way there to tell them.",
        "A sealed pardon for any one thing done in the war, by either side."),
    t("", &["Leave the Mill", "The Miller between Armies", "Flour on the Sword"],
        "{p}, a miller near {town}",
        "I grind for {us} on odd days and for {them} on even. They know. They leave the mill be because everyone's got to eat, and it's the only thing that they've agreed on. Now some hero wants to burn it. I don't know whose hero. I want you to sit in my loft for a week, and I want you to be nice about whoever turns up.",
        "{q}, sixteen, the last of a family from {town}, who has worked out that without flour they'd all have to stop.",
        "The mill burns. The armies eat the seed corn, and then the country round {town} is hungry for a good deal longer than the war.",
        "{q} is right about the flour. Both quartermasters have come to the same conclusion, and each has decided that it would be better coming from the other.",
        "Bread for life and one-sixteenth of anything ground, and a loft that nobody will ever search."),
];

/// A peace that left something wrong.
static PEACE: &[Telling] = &[
    t("-45", &["The Stones of {year}", "Forty Paces", "A Border That Walks"],
        "{p}, elder of {home}",
        "They set the border stones after the peace of {year}, and I held one end of the rope. The third stone was on this side of the ash tree. It's on the other side now. The tree hasn't moved. That's forty paces, and there's a spring in the forty paces. I want it to walk back, in the night, just as it came.",
        "{q}, over in {them}, moved it because his well went dry, and has daughters who carry the water.",
        "[war] Forty paces is the reason that is given when {us} and {them} go to war again.|The stone moves again, and a barn goes up beside it, and after that it is easier to move the people.",
        "The spring runs under both sides. Two days' digging on {q}'s own land would reach it.",
        "Water rights, in perpetuity, and a very large quantity of cheese."),
    t("", &["The Blue Ink", "Two Maps of One River", "The Clerk's Thumb"],
        "{p}, a copyist at {seat}",
        "There were two copies of the map for the peace of {year}, one for {us} and one for {them}, and they were meant to be the same. I've been copying ours again. There's a thumbprint in the ink where a village ought to be. I think that there's a village on their map. I think that it's paying tax to both, and I think that somebody at {town} has always known.",
        "{q}, who collects for {us} there, and also for {them}, in a different hat.",
        "[war] The two maps are laid side by side at last, on a table in a tent, by officers.|The village burns down one winter with both its tax rolls, and no realm sends anything, each thinking that it was the other's.",
        "The village has known all along as well. It pays twice so as to be left out of every levy, and thinks that it has the best of it.",
        "An honest map, of which there aren't many, and the thanks of a village that would prefer not to be named."),
    t("abroad -40", &["The Hostage at {seat}", "Eleven Years a Guest", "A Bird from {them}"],
        "{p}, who is a guest of {lord}'s at {seat}",
        "I was sent here from {them} when they made the peace of {year}, to be looked after. If {them} breaks it, I'm to be looked after differently. I was supposed to be sent for. I think that they've forgotten. I don't want to be rescued, I've a garden. I want somebody to go home for me and ask, and tell me what their faces did.",
        "{q}, the hostage's brother, who has the lands now and a family on them, and has told everyone that {p} is dead.",
        "[war] {them} goes to war without a thought for who is at {seat}, and {lord} remembers.|{p} plants another tree, and is buried under it as a friend of the house.",
        "{lord} forgot too. There has been no guard on the gate for years.",
        "Cuttings from the garden, a language lesson and the lands, if anybody can get {q} out of them."),
    t("-25", &["Terms for Three", "What We Did after {year}", "Three Names on a Tree"],
        "{p}, who fought for {them}",
        "When the peace of {year} was cried, three of us were too far up to hear it. We heard nine days late. There was a farm in those nine days. {us} says that it was murder, and I'd say so too. I'll go in and stand for it. But the other two won't, and I'm not going in and leaving them sitting up there. Bring them down and we'll all go.",
        "{q}, one of the two, heard the peace cried on the very first day and never told the others.",
        "{p} goes in alone, tells it straight, and is hanged for three.",
        "There is somebody left from the farm. She works at the inn where {p} drinks, and has been deciding.",
        "Three good swords, and the place where the regiment's cook buried the regiment's plate."),
    t("long river", &["The Bridge Nobody Owns", "Half a Bridge", "{home} Pays Twice"],
        "The bridge wardens of {home}",
        "The peace of {year} drew the border down the middle of the river, and that's the middle of our bridge. {us} won't mend its half until {them} mends the other. We've a rope across the hole at present. We're not asking for a war. We're asking for somebody to steal two cartloads of oak from each of them and let us get on.",
        "{q}, the ferryman, who sees to it that each side hears what the other has said about the bridge.",
        "[war] The bridge is still in two halves when the armies want it, and neither can use it, and {home} gets the blame.|The rope goes in the spring floods, with a wedding on it.",
        "Neither ruler has ever been told that the bridge is broken. Both offices have been answering the letters themselves.",
        "A twentieth of the tolls, once there are any, from both ends."),
];

/// A province that will not be one for much longer.
static BREAK: &[Telling] = &[
    t("", &["A Letter from {town}", "What the Governor Isn't Saying", "Quiet at {town}"],
        "{lord}, who rules {us}",
        "My governor at {town} writes every month. Good harvests, content people, his respects. For the last three months it has been the same letter with another date on it. Go and see who's writing it. If it's him, tell him that I noticed. If it isn't, don't tell them anything, and come home by a different road.",
        "{q}, the governor's daughter, writes the letters, and is trying to keep an army from being sent while she talks people down.",
        "{town} throws out the officers of {us}, and the news reaches {seat} by way of a peddler.",
        "The governor has been dead since the first of the three. If that gets out, everyone at {town} will have to choose a side the same day.",
        "The governorship, to anybody who can still be sent to {town} by the time that this is over."),
    t("toseat", &["Three Bad Harvests", "The Tax Wagon to {seat}", "Seed Corn"],
        "{p}, tax collector at {town}",
        "I've collected here for twenty years and I've been asked in for supper. This year I'm told to take the seed corn. I've written to {seat} and they've written back the same order in bigger letters. I've loaded it. It's in the wagon outside. If it leaves, they'll kill me, and if it doesn't, {seat} will. I'd be very glad if I was robbed.",
        "{q}, who commands the wagon's escort, is honest, and would die for a wagonload of barley because he was told to.",
        "The wagon leaves for {seat} and gets as far as the edge of {town}. After that it isn't about corn, and {us} has lost a province.",
        "The order from {seat} is forged. Somebody at {town} wants the seed corn taken.",
        "The collector's own books, which list what every rich family in {us} has not been paying."),
    t("", &["The Oath under the Oak", "My Boy at {town}", "Before They Swear"],
        "{p}, whose son is an officer of {us} at {town}",
        "He's written me a letter saying that he won't be able to write. He was a terrible liar at five, too. They're all going to swear something out there at {town}, him and his friends, under some tree, and after that he can never come home. I don't care who's right. I want him to have a broken leg on the day. I'd do it myself, but he'd see me coming.",
        "{q}, the son's captain and friend, who will be holding the paper for the rest to sign and will notice who isn't there.",
        "The oath is sworn, and {town} is another country, and {p} is on the wrong side of a border from him.",
        "It is the son's idea. The others are doing it because of him, and without him they won't.",
        "A mother's gratitude, a very fine leg of ham and the son's old commission, signed and blank."),
];

/// A realm that has not been one for long.
static NEW: &[Telling] = &[
    t("toward", &["The Seal of {us}", "Something to Stamp With", "A Country without a Drawer"],
        "{lord}, who rules {us}",
        "We've been a country since {year}, and we still stamp things with {them}'s old customs seal turned upside down. Nobody abroad opens our letters. There's a man at {home} who cut the seal of {them} itself. I want him to cut mine. He says that he'll do it when he's paid for the last one. I'm not {them}. I'd like to be the first to pay him.",
        "{q}, envoy of {them}, has already paid him, on the understanding that the new seal will break the third time it is used.",
        "For years a letter from {us} is opened with a smile, and one of those letters is asking for help.",
        "He is nearly blind. His niece cuts the seals, and would like that known, and nobody has asked her price.",
        "The first patent that is ever sealed with it, with whoever's name on it."),
    t("", &["Both Sides of the Table", "A Wall through the Orchard", "The Cousins at {home}"],
        "{p}, who lives at {home}",
        "In {year} my sister went to bed in {them} and woke up in {us}, and all she did was live across the lane. Now there's a gate in the lane. She's getting married, and I've got the dress. It was our mother's. They want a stamp to let a dress through. I've got a stamp. They want a different one.",
        "{q}, the customs officer at the gate, is new, has been made a fool of twice, and has sworn that there won't be a third time.",
        "She is married in something borrowed, and after that the lane has grass in it.",
        "Half of the wedding guests are bringing something across in their coats that night, and the dress is meant to keep {q} busy. {p} knows.",
        "The run of a cellar with a door in two countries."),
    t("abroad", &["What {them} Kept", "The Rolls of {town}", "Born in {them}"],
        "{p}, clerk of births at {town}",
        "When we left {them} in {year} they kept the rolls. Every birth, every field, every debt. I can't prove that anyone in {town} exists. People have noticed. I've had a man in here saying that he's owned the bakery since he was a child. The rolls are in {them}, in a cellar, and I don't suppose that anybody has even dusted them.",
        "{q}, who says that he owns the bakery, and seven or eight others who have been doing well out of not being written down.",
        "Fields go to whoever swears loudest. In {town} it is called the year of the uncles.",
        "The rolls show that the leader of the rising was born in {them}, to a family that still lives at the court there.",
        "A birth, a field or a marriage, entered in the rolls on whatever date is wanted."),
    t("", &["The Garrison Nobody Told", "Twelve Men and a Flag", "Still {them}'s"],
        "{p}, officer of {us} at {home}",
        "There's a tower up the valley with twelve of {them}'s soldiers in it. They were there when we rose in {year} and nobody told them. Now they've been told and they think that it's a trick. They pay for their eggs. They salute. I've orders to storm it, and one of them is teaching my son to read. Get them out of there without anybody being brave.",
        "{q}, their sergeant, who has had his orders from somebody who has since died, and can't be given others by anyone in {us}.",
        "The tower is stormed on a wet morning. The books are still open on the table.",
        "{q} knows very well. He is waiting for somebody to bring him a written relief, in the right form, so that the other eleven can go home with a pension.",
        "The tower. Nobody else wants it, and the roof is good."),
];

/// The last years of a realm.
static FALL: &[Telling] = &[
    t("conquered toward", &["The Last Good Bridge", "What Can Still Be Held", "Four Hundred Spears for {us}"],
        "{lord}, who rules {us}",
        "I'll speak plainly, since nobody here will. {next} is coming, and we can't stop it. There's one place to make it dear for them, and that's the road at {home}, and the man who could hold it won't answer my letters. I hanged his father. Tell him that I was wrong. Tell him that I said so before, and not after.",
        "{q}, the man himself, who has been offered his father's lands back by {next}.",
        "Nobody holds the road. {seat} falls, and {us} with it.",
        "{q} would come for the apology alone. The council has decided to edit it.",
        "Anything in {us} that can be carried, since the rest will shortly belong to somebody else."),
    t("conquered toward", &["Three Wagons West", "Before the Gates Open", "What {next} Mustn't Have"],
        "{p}, chamberlain at {seat}",
        "I've packed three wagons. One's books, one's children and one's the plate, and I can find horses for two. I've to decide by tonight, and I've drivers who'll sell to {next} whichever I send. I want drivers that I don't know. I'd rather not tell you which wagon is which until you've said that you'll take any of them.",
        "{q}, the best of the drivers, who has a price from {next} for each wagon and hasn't told anyone that the prices are the same.",
        "{next} comes in, and the three wagons are still standing in the yard, loaded.",
        "There is a fourth, which {p} hasn't mentioned. {lord} is under the hay in it, and isn't meant to be found by {us} either.",
        "One spoon from the plate, one book and one very serious promise to write, from somebody of eight."),
    t("broken toseat", &["Unpaid", "The Army at {home}", "A Month behind with the Money"],
        "{p}, paymaster of {us}",
        "{us} has four generals, and I owe all four. They've stopped shouting about it, and they've begun having dinner together. If I could pay one, only one, the other three would have to watch him. There's enough in the mint at {seat} for one. I've the key. I haven't the legs. And I'd like advice on which.",
        "{q}, the cleverest of the four, who would rather have a quarter of {us} than all of his pay.",
        "Nobody is paid. The army goes home, and each general stops in the part of {us} that he likes best and calls it something.",
        "The mint has been empty since the spring. {p} knows, and wants to see whether anyone will come back and admit it.",
        "The mint's dies, with which a person could have as much money as there is metal for."),
    t("joined toseat", &["The Vote at {seat}", "Seven Hands", "A Marriage of Two Maps"],
        "{p}, who sits on the council of {us}",
        "They mean to vote us into {next}. It'll be done nicely. There'll be a wedding or a paper or a dinner, and afterward there won't be a {us}. It wants seven hands, and they've got six. The seventh is old, and he's had a visit, and now he can't be found. I don't say how he ought to vote. I say that he ought to be there.",
        "{q}, for {next}, who doesn't threaten people. {q} finds out what they owe, and pays it.",
        "Seven hands go up. The arms of {us} come down from over the gate at {seat} the same week, quite carefully.",
        "The old man is hiding from {p}. He means to vote for it, and has reasons that would do credit to anyone.",
        "A seat on the council of {us}, for what will be either a very long time or a very short one."),
    t("toward", &["The Crown in the Hay", "A Safe Place for the {word} of {us}", "Under a Load of Something"],
        "{p}, steward of the household at {seat}",
        "I'm not a clever man, but I've carried plates behind clever people, and they've stopped finishing their sentences. I'd say that {us} has a few years. There's things that oughtn't to be here when it goes. I want a place for them, dry, that isn't in anybody's memory. Find me one. Don't tell me where. Tell me that you've found it.",
        "{q}, also of the household, who has noticed the empty hooks and thinks that {p} is simply stealing.",
        "[conquered] {us} falls to {next}, and what was on the hooks goes out of {seat} in a hurry, by a road that nobody had looked at.|{us} ends, and what was on the hooks leaves {seat} in a hurry by a road that nobody had looked at.",
        "{lord} asked {q} for exactly the same thing a week earlier.",
        "One of the things, and it can't be shown to anyone while there is a {us} to ask about it."),
];

/// What a realm leaves in people's heads.
static AFTER: &[Telling] = &[
    t("toseat 8-45", &["Eleven Pensions", "{gone} Still Owes", "The Old Soldiers' Table"],
        "{p}, who was a drummer for {gone}",
        "We were promised a coin a month for life by {gone}, and then there wasn't a {gone}. {us} says that it's no debt of theirs. Fair enough. But they took the treasury, didn't they, and the pension money was in it in its own box with our names on. Eleven of us are left. I want the box shown to {lord}, open, with the lid the right way up.",
        "{q}, who counts for {us} at {seat}, has known about the box for years and has been putting off a very short conversation.",
        "It is nine, and then four, and then {q} moves the box to another shelf.",
        "There are twelve names in it. The twelfth is drawing the pension, and has been since {year}, and is a friend of everyone at the table.",
        "A drum, and eleven old soldiers who can still do one thing each extremely well."),
    t("toseat 20+", &["The Child of {seat}", "{last}'s Granddaughter", "A Name to Sign With"],
        "{p}, who says nothing about {last}",
        "All right. {last} was my grandfather. I keep a shop. I've never wanted anything from it but his handwriting, which I've got, and quiet, which I haven't, because every year or so some people come with a flag. They're here again. They've a date picked. I want them told that I'm dead. I want it to be believed, and I don't want to have to be.",
        "{q}, who has the flag, lost everything with {gone}, and will not be told to stop by a shopkeeper.",
        "On the day, there is a flag in the square at {seat}, for about an hour.",
        "{q} doesn't need {p} alive. A grandchild of {last} killed by {us} would do as well, and {q} has nearly brought himself to it.",
        "{last}'s signature, on a blank sheet, of which there are three."),
    t("us here", &["Say It in {us}'s Words", "The Schoolroom at {seat}", "Forbidden Songs"],
        "{q}, governor of {seat} for {us}",
        "I'm supposed to stop them singing. They've had a song here since {gone}, about a goose. It isn't about a goose. Every time I ban it there's another verse, and I'm in the last three, and they're rather good. Find me whoever writes them, and please don't tell my officers. I'd only like to ask how it ends.",
        "{p}, who teaches the school, writes them, and is in love with being the only one who knows.",
        "The governor's officers find the writer on their own, and there is one more verse, and it has no jokes in it.",
        "The last verse is the date and the gate. The goose is let out at midsummer.",
        "The governor's blind eye, which is worth a good deal at {seat}, until it is noticed at a higher level."),
    t("toseat -40", &["The Oath in the Drawer", "Sworn to {gone}", "Released"],
        "{p}, who was a judge under {gone}",
        "I swore to {gone} for life. Everybody did. When it ended everybody else shrugged, and I found that I couldn't, and I've not signed a thing since {year}. There was a form of words for letting a person off. {last} would have had it. It'll be among the papers at {seat}. I'd like to be let off. There's a boy who's going to lose his farm because I can't sign.",
        "{q}, who is after the farm, and was a clerk under {gone}, and burned that sort of paper to keep warm.",
        "The boy loses the farm, and {p} writes a beautiful letter about it and doesn't sign it.",
        "{q} kept one copy. It let {q} off.",
        "The judge's signature, which people all over {us} have been waiting for since {year}."),
];

/// A crown that is waiting for a child.
static REGENT: &[Telling] = &[
    t("toward", &["Until {heir} Is Grown", "The Taster's Turn", "Milk and Honey at {seat}"],
        "{p}, nurse to {heir} at {seat}",
        "{heir} is to have the crown when there's enough {heir} to put under it. That's a few years. In the last month I've had a bad egg, a loose stair and a dog that nobody owned. I'm not saying a name. I want {heir} at {home} for the summer, with my sister, who's got no conversation at all, and I want it thought that we've gone somewhere else.",
        "{q}, captain of the household, who is told to find them, isn't told why, and will have worked it out by the second day.",
        "{heir} grows up at {seat}, and learns to eat only what somebody else has bitten, and never really stops.",
        "It is {heir} who loosened the stair. The regent is strict about lessons.",
        "The friendship of somebody who'll be ruling {us} one day, and who has already begun a list."),
    t("honest here", &["The Regent's Accounts", "Giving It Back", "{lord} for the Time Being"],
        "{lord}, regent of {us}",
        "I've run {us} since {year}, and I mean to hand it over, with a list of what was spent. Nobody believes that. They're so sure I'll keep it that half of them are arming to stop me and the other half to help. I want one person to say in public that they've seen the seals packed. It has to be somebody who couldn't possibly like me.",
        "{q}, who leads the half that wants to help, has a very great deal to lose by an honest regent.",
        "The seals are given up on the day, and nobody who was sure of the opposite ever quite forgives it.",
        "{lord} did mean to keep it, until about a month ago. The other letter, to {q}, is still out there somewhere.",
        "Whatever the regent can sign before the day, and {lord} is a quick writer."),
];

/// A death with a question in it.
static DEATH: &[Telling] = &[
    t("poison", &["The Other Cup", "Who Poured for {old}", "What the Taster Knew"],
        "{p}, whose husband tasted for {old}",
        "{old} was poisoned in {year}, and they never proved by whom. My husband had tasted that dish. He was as well as you are. So it wasn't the dish, was it. He said that to three people, and then he fell down some stairs. I want the cup. There were two in the set, silver, with a swan on. One is at {seat}, under glass. I'd like to know who's got the other.",
        "{q}, who has the other, drinks from it, and got it as a wedding present from somebody at the very top.",
        "The cup goes on being drunk from. It is a handsome cup.",
        "The poison was on the rim, and meant for whoever had the second cup. {old} had swapped them, for a joke.",
        "The taster's trade secrets, which are few, short and extremely useful."),
    t("accident", &["{how}", "The Boatman's Second Story", "One Too Many Witnesses"],
        "{p}, who was there when {old} died",
        "They'll tell you that {old} {how2}. I'm one of those who told them so. There were four of us, and we all said it, and we'd all been given the words. The others have died of one thing and another. I don't want money. I want what I say now written down and left with somebody who can't be got at, and then I think that I'll be all right.",
        "{q}, who gave out the words in {year}, has a title now, and isn't a murderer by nature. It simply keeps being the next thing to do.",
        "{p} dies of one thing or another.",
        "It was just what they said that it was. The words were given out because of what {old} had been doing there, and with whom.",
        "The statement itself, which certain people would pay for every year for as long as they live."),
    t("here", &["A Reason for {old}", "The New Groom", "{lord} Asks Once"],
        "{lord}, who rules {us}",
        "I came to the throne when {old} {how2}. I've had a tooth out with more ceremony. People look at me and do sums. I didn't do it, and I've never asked who did, because I was afraid that they'd say that it was for me. I'm asking now. Find out. Tell me and nobody else, and don't soften it.",
        "{q}, who has served at {seat} under both of them, and did do it, and did do it for {lord}.",
        "Nobody asks again. It becomes one of the things that {lord} is known for.",
        "{lord} was told, once, in a letter, and burned it at the second line. The ash is what kept the question alive.",
        "The truth is worth more to {lord} than to anyone, and {lord} knows it: half the income of a crown farm, every year, as long as it is kept."),
];

/// A ruler who went into the hills to pray.
static HILLS: &[Telling] = &[
    t("", &["{old} Went Up", "The Hills Took Their Time", "Somebody Praying"],
        "{p}, child of {old}",
        "In {year} {old} got up from the table, said something about air, and went into the hills to pray. That was all. The guard waited at the last gate for eleven days. I've had two graves offered to me since, and I've paid for both. I'd like a real one, or else I'd like to know what was so wrong with the table.",
        "{q}, who holds a post at {seat} that depends on {old} being dead, and holds it by having sworn to one of the graves.",
        "A third grave is offered, and {p} pays for it, and stops looking.",
        "{old} is alive up there, keeping a fire for people who lose the path, and has had several good talks with searchers.",
        "The hat that {old} left on the peg, and with it the right to be told things in confidence by half of {us}."),
    t("us", &["If It's {old}, Say Nothing", "The Hermit with Good Boots", "Don't Bring Him Down"],
        "{lord}, who rules {us}",
        "There's a hermit up there giving people advice, and it's good. I've had it quoted at me. It's about grain and bridges, and it's very like listening to {old}, who went up to pray in {year}. If it's some old man, leave him a blanket. If it's {old}, leave a blanket, and ask what I'm supposed to do about the southern tolls.",
        "{q}, a preacher, has found the hermit first and is selling tickets.",
        "People begin to go up in numbers. By and by they come down with opinions about who ought to be on the throne.",
        "There are two up there: {old}, who doesn't say a word, and a former clerk who says it all.",
        "The southern tolls, for a year, once somebody has explained what is to be done about them."),
];

/// A house that ran out.
static CHILDLESS: &[Telling] = &[
    t("court toward", &["Two Cousins and a Crown", "The Page from {home}", "The Last of {house}"],
        "{p}, who is descended from the house of {house} on the wrong side",
        "{old} died in {year} with no child, and that was supposed to be the end of us. It isn't. There was a marriage at {home}, a real one, with a priest, and the page is still in the book. I'm not after the throne, I'd be awful. But there's a farm, and a name, and my son's been called something all his life that he needn't have been.",
        "{q}, keeper of that book, was asked by {lord}'s people to lose the page, and has not been able to bring himself to do it or to say no.",
        "The page is lost, tidily, in the course of rebinding.",
        "The marriage was good and there were two children. The other is on the council of {us} and has no idea.",
        "A third of the farm, or a place in the family prayer book, which has room."),
    t("toward", &["What the House of {house} Hid", "The Auction at {seat}", "Lot Forty"],
        "{p}, an auctioneer of {seat}",
        "I had the clearing of the house of {house}, after {old} died with nobody to leave it to in {year}. Beds, spoons, dogs. I sold a desk to somebody at {home}, and that night three different people broke into my yard looking for a desk. I'd very much like to buy it back. I'd like to look in it first.",
        "{q}, who has bought every other stick of that house's furniture, one piece at a time, and taken each one to bits.",
        "The desk goes on the fire in a hard winter, and whoever is warming their hands sees some paper curl up and thinks nothing of it.",
        "It is a will, and it leaves {us} to somebody by name: the first person who has the honesty to bring it in.",
        "Ten in the hundred of whatever it is, and first refusal on anything that comes into the yard."),
];

/// A town in its last years.
static DYING: &[Telling] = &[
    t("wells toward", &["The Third Well", "Sweet Water for {town}", "The Well-Digger's Bill"],
        "{p}, well-digger at {town}",
        "Two of our wells have gone bad and the third has started to. I've dug all my life and I know what a bad well is, and this isn't it. It's coming in sideways. There's an old working over toward {home} that somebody's let the water back into. If it was stopped inside the year I think that we'd be all right. If not I'm going to stop telling people that we'll be all right.",
        "{q}, who opened the old working, employs forty people in it, and has seen the water go down and not asked where.",
        "The third well goes. The last families load their carts, and {town} is given up.",
        "{p} knew about the old working and was paid to dig round it, long before the first well turned.",
        "A share in the town's water, which will be worth everything or nothing by this time next year."),
    t("trade toward", &["Bring Back the Carts", "The New Road round {town}", "Nobody Stops at {town}"],
        "{p}, who keeps the last inn at {town}",
        "They used to come through here. Now they go by {home}, and it's longer, and it's worse. I asked a carter why. He said that there was a toll at our bridge, a big man with a book. We haven't got a toll. We haven't had one in my life. So who's standing on my bridge with a book?",
        "{q}, whose brother has the inn at {home}.",
        "The carts get used to the other road. In {town} the shutters go up one after another, and the last families leave.",
        "The big man is {p}'s own son, who has debts at {home}, and thought that it would only be for a month.",
        "The inn itself, if it is ever worth having, and in the meantime the cellar."),
    t("fire here", &["Straw in the Tannery", "The Smell of Lamp Oil", "Who Wants {town} Burned"],
        "{p}, night watchman at {town}",
        "Third time this month, here at {town}, I've found straw where straw shouldn't be. Tannery, granary, back of the temple. Each time with a bit of oil. I put it out with my foot and I tell the council, and the council looks at the ceiling. It's going to be a dry summer. I've only got the two feet.",
        "{q}, of the council. They have insured the granary, one street at a time, with a house abroad that has never seen {town}.",
        "{town} burns in a dry week, end to end, and is not built again.",
        "The council only means to burn the granary. It is full of grain that they sold in the winter and reported as still there.",
        "The watch's silver whistle, a key to every street door in {town}, and the truth about who sleeps where."),
    t("young toward", &["Come Home for the Harvest", "Nine Children at {town}", "The Fiddler from Away"],
        "{p}, elder of {town}",
        "There were ninety at the school at {town} when I taught it. There are nine. They go off, and they mean to come back. I don't blame them. But I had a letter from one of mine that says that they've been told by somebody that the old place is shut. That we've all moved. Go and find them for me. I've a list. Tell them that there's a dance.",
        "{q}, who hires hands for the works near {home}, and finds that people without a home to go to work longer.",
        "There is a dance. It has four couples and a fiddler, and in the end {town} is left to the last nine, and then to nobody.",
        "Most of them know quite well that {town} is still there. They have each been too ashamed to be the first to say that it didn't go well.",
        "A house in {town}, any house, with the table and the beds in it."),
    t("here", &["The Last Vote at {town}", "Eleven Lit Windows", "Who Goes First"],
        "{p}, clerk of {town}",
        "Somebody's buying up {town}, one house at a time, for more than they're worth, from anyone who'll go by the end of the month. There are eleven windows lit at night. I count them. I can't find out who's buying. The name on the papers is a man that we buried. When it gets to six there won't be enough of us to keep the road open, and I'm one of the six.",
        "{q}, who signs with the dead man's name for a buyer at {seat}, and hasn't been told what is under the town.",
        "It gets to six, and then to none, and nobody ever comes to do whatever it was that they wanted the place for.",
        "There is nothing under the town. The buyer's daughter was born there, was treated badly, and is richer than all of it.",
        "Six months of the clerk's wages, a house at a fair price and any two pages out of the town records."),
];

/// A town in its first years.
static FOUNDED: &[Telling] = &[
    t("", &["Who Was Here before {town}", "Winter Grazing", "The Post in the Square"],
        "{p}, one of the first settlers of {town}",
        "We were told that the land was empty. We've been here since {year}, and every autumn some people come down out of the hills with cattle and stand at the edge of the houses and look at us. They don't do anything. Last autumn they left a post, carved, right in the middle of where we want the market. We can't read it and we don't like to move it. Ask them what it says. Take a present.",
        "{q}, who sold the settlers the land, knew about the cattle, and would sooner that nobody had a talk.",
        "The post is moved for the market. The next autumn, the people with the cattle don't stop at the edge of the houses.",
        "It says welcome, and gives the terms. The terms are a good deal better than {q}'s.",
        "A plot on the square, and the right to be called one of the founders, for whatever that comes to be worth."),
    t("toward", &["The Charter Cart", "A Market by Midsummer", "Wax and Ribbon for {town}"],
        "{p}, who holds the plow and the pen at {town}",
        "We can't hold a market without a charter. We've got a charter. It's been signed since {year}, and it's sitting at {home}, because the clerk there wants a fee that he's made up. We've paid it. He's made up another one. I want somebody to go and stand in his office, and just go on standing in it, looking as if they've nowhere to be.",
        "{q}, the clerk, who is paid by the market traders of {home} to go on thinking of fees.",
        "{town} holds its market without, and it is broken up by men with a paper, and a pig is killed, and so is a boy.",
        "The charter gives {town} the market day that {home} has now. Nobody there has dared to tell the traders.",
        "A stall at {town} rent-free forever, on what may turn out to be the best corner."),
    t("", &["The First Grave at {town}", "Somebody to Bury", "Consecrating {town}"],
        "{p}, midwife at {town}",
        "We've had six born at {town} and nobody dead, and it's worrying people. They won't call it home until there's a grave. It's an old idea, where we come from. Now we've a sick man, a stranger, and I've caught two of them measuring him. I can keep him alive if I'm let. But I need somebody to find us a grave from somewhere. A great-aunt. Anyone. Her family will be glad of the interest.",
        "{q}, a kind man and the best carpenter in {town}, who has made the box already.",
        "The stranger is buried with great respect. {town} is a town after that, and nobody there likes to be asked about it.",
        "The stranger isn't ill. He has worked out that people here will feed him very well for as long as they think that he's going to die.",
        "The care of a very good midwife, who can also keep a secret and has several."),
];

/// A road that is not kept up any more.
static ROAD: &[Telling] = &[
    t("", &["The Road to {town}", "Nine Fallen Trees", "One Winter from Gone"],
        "{p}, carter between {home} and {town}",
        "I've driven from {home} to {town} since I could hold a rein. It's going. There's trees down that nobody lifts and the ford's twice what it was. If I stop, then there's no reason for the next one to go, and there it is, you've lost a road. I'm asking for a week of somebody with an axe. I'd also like to know who's been taking the marker stones, because that isn't weather.",
        "{q}, whose land the road crosses, has been paying the toll for the public road since {year} and has worked out that a field doesn't pay one.",
        "The road to {town} is a line of darker grass, and within a few years it takes a guide to find that.",
        "{p} doesn't carry much worth the trouble. There is somebody at {town} whom {p} sees once a month, and has never said anything to.",
        "Free carriage for anything, anywhere the wheels will go."),
    t("", &["The Milestone Wall", "Markers from the {town} Road", "What the Stones Said"],
        "{p}, elder of {home}",
        "Someone's built himself a wall. It's a good wall. It's got the numbers on it, that's how I know: nine, eight, seven, six. That's our road to {town}, in his garden. I went to say something and there were men there, with dogs, for a garden wall. I'm wondering what's behind it. And I'm wondering who's told him that nobody was going to be needing the road.",
        "{q}, behind the wall, who was told by an officer at {seat} that the road would be let go, and has bought both sides of the only other one.",
        "The road to {town} is let go, as {q} was told that it would be, and everybody pays to use the other one.",
        "The officer at {seat} is a relation of the elder's, and got the idea from something that the elder said at a wedding.",
        "The stones, a hundredweight each, and the elder's vote."),
];

/// What a town digs, catches or grows.
static GOODS: &[Telling] = &[
    t("salt 90+", &["Salt for the Dead", "The White Room at {town}", "Kept in Salt"],
        "{p}, foreman of the salt works at {town}",
        "We broke through into an old gallery, and there's people in it. Nine or ten. The salt's kept them. They've got their lamps in their hands and they look as if you could tap them on the shoulder. My lads won't go down until it's been seen to properly. {q} owns {town}'s salt, and says to wall it up. One of them has got my nose. I mean it. I've put a lamp by him.",
        "{q}, who owns the works, and whose great-grandfather shut that gallery with the shift still in it.",
        "It is walled up on a feast day when nobody is working, and the salt of {town} doesn't sell so well after that, though people can't say why.",
        "They are holding the plan of a second bed, richer than the first, that runs under {q}'s house.",
        "Salt, as much as a horse can carry, once a year, forever."),
    t("metal", &["Short Weight at {town}", "The Assayer's Finger", "Dull {good}"],
        "{p}, assayer at {town}",
        "I test the {good} that comes up at {town}. It's my mark on the bar that makes it worth anything. For two months the bars have been light and the mark's been mine and I didn't make it. Someone's got my stamp, or they've got a very good one, and they've got my handwriting in the book. When it's found out it'll be my hands that they cut off. I'm quite attached to them.",
        "{q}, the assayer's own apprentice, who is supporting a sick father and three sisters and had thought of it as borrowing.",
        "It comes out at a foreign bank. {p} is taken away, and nobody buys {good} from {town} without cutting the bar in half.",
        "The apprentice's bars are light by a tenth. Somebody else's, under the same mark, are light by a half.",
        "An honest assay, now and always, of anything, with nobody told."),
    t("toward them", &["The Buyer from {them}", "All the {good} at {town}", "Who Needs So Much?"],
        "{p}, who trades in {good} at {town}",
        "A buyer from {them} has taken the whole year's {good}. All of it, at my price. Nobody pays my price. I've been a merchant for thirty years, and when a man doesn't haggle I count my fingers. It's going to a warehouse at {home}, and nothing's coming out again. I want to know what they're waiting for, before I find that I've sold it to them.",
        "{q}, the buyer, who hasn't been told what it's for either, and has written to ask and had a very friendly reply.",
        "[war] When {us} and {them} go to war, {them} has a year's {good} and {us} has none, and it is remembered who sold it.|The price goes to nothing the next spring, when the whole warehouse is sold in one morning, and half of {town} is out of work.",
        "There is no {them} in it. The money is from {seat}, and somebody close to {lord} means to be the only one who has any.",
        "A cut of next year's profit, or of next year's {good}, whichever there is."),
    t("living", &["The Year the {good} Stopped", "Bad Luck at {town}", "Three Seasons Thin"],
        "{p}, who has always worked in {good} at {town}",
        "It's three seasons now. Every year it's a smaller load of {good} that goes out of {town}, and it isn't right, what there is. The old people say that something wasn't paid. They won't say what, they just stop talking. My grandmother used to go out by herself one night in the year with a loaf and she came back without it. She died three years ago, and I never asked where she went.",
        "{q}, the grandmother's sister, who knows, disapproved for sixty years, and wants to see it proved to be nonsense.",
        "In a few years there is no {good} to speak of. {town} finds something else to do, or somewhere else to do it.",
        "She was feeding a man. He knew more about {good} than anybody, had been driven out for something that he didn't do, and used to leave her notes on what to do and when.",
        "The best of the {good}, when there is any, and a loaf."),
];

/// What people believe, and fall out over.
static FAITH: &[Telling] = &[
    t("", &["Half of {home}", "Whose Temple at {home}", "A Reasonable Keeper"],
        "{p}, elder of {home}",
        "Half of {home} has gone over to {faith}. I've nothing against them. I'll tell you how it is with them. {creed} That's all very well. But now they'd like the old temple to do it in, and there's those here who'd see it burned first, and I've been smelling lamp oil. Go to {town}, where it comes from. Find somebody there with sense enough to be embarrassed, and bring them to me.",
        "{q}, who was put out of the choir at the old temple and has found in {faith} a great many people who were put out of things.",
        "The temple burns. Each half of {home} knows that it was the other.",
        "The old temple's keeper would give it up gladly. The roof is about to go, and there is no money, and nobody has asked.",
        "The casting vote in {home}, which has been the elder's for years, on any one matter."),
    t("holder", &["Pilgrims to {town}", "The Road to {god}", "Feet of the Faithful"],
        "{p}, who leads pilgrims of {faith}",
        "{town} is where it started for us, and {town} is held by {us}, and {us} has put a tax on kneeling. I don't mind paying. I mind being counted. They've a list, and people on the list have had visits. I've sixty to bring there before the feast, some of them on sticks, and I'd like them to arrive without having been anybody.",
        "{q}, who keeps the list for {us}, was brought up in {faith}, and has left his own mother off it.",
        "The sixty are turned back at the gate and pray in the ditch, and next year there are six hundred.",
        "One of the sixty is going there to break something.",
        "A blessing, a staff that has been to {town} nine times, and sixty people who'd hide a stranger."),
    t("split", &["Before They Broke", "One Page between Two Faiths", "What {founder} Actually Said"],
        "{p}, a keeper of {faith}",
        "We broke from the old faith over one line. {founder} said one thing, and they say that it was the other, and people have been killed about the difference. There was somebody writing it down at the time. That page was sent away by both sides together, the only thing that they ever agreed on. I'd like to see it. I'd like to see it first.",
        "{q}, of the other side, is a scholar too, and has reached the same conclusion about where the page went, and would like to see it first.",
        "Another synod, another line, and in a hundred years there are three of them.",
        "It says neither. The writer had stopped to sharpen a pen.",
        "The answer to any one question about the next world, or, more usefully, about who has confessed to what in this one."),
    t("toward", &["The Hand of {founder}", "Three Left Hands", "A Relic Too Many"],
        "{p}, keeper of the temple at {town}",
        "We have the hand of {founder}. It's why people come. I've just had a letter, very civil, from a temple that also has it. I wrote back that ours is the left. So is theirs. I haven't told the congregation. I'm asking you to go and look at theirs, respectfully, and look particularly at the thumb.",
        "{q}, keeper of the other hand, who is as worried as {p} is and has hired somebody to come and look at this one.",
        "Both are shown on the same feast day, and a peddler who has been to each says so, loudly, in a full inn.",
        "There are four. They were made by the founder's sister, to feed the family, and the real one was buried with the rest.",
        "A finger bone of somebody or other, a year's candles, and absolution in advance for something of a reasonable size."),
    t("faded here", &["The Last Who Knows the Words", "One Candle for {god}", "Learning {faith} by Heart"],
        "{p}, who is the last of {faith}",
        "There were thousands of us. It takes two to say the evening office, one to ask and one to answer, and since my sister died I've been doing both voices. I don't need you to believe in {god}. I need you to learn the answers. It's eleven lines. Then find me one other person, anywhere, who already knew them.",
        "{q}, who collects dying things for a library at {seat} and has offered {p} a good price to be written down and stop.",
        "One evening nobody asks, and nobody answers.",
        "There is another. It is {q}'s cook, who has heard them being recited in the study, and has been answering under her breath in the kitchen.",
        "A set of vessels in a style that nobody makes, and eleven lines that do seem, now and then, to work."),
];

/// A port.
static HARBOR: &[Telling] = &[
    t("", &["The Light at {town}", "Lamp Out", "A Dark Night Off {town}"],
        "{p}, keeper of the light at {town}",
        "I lit it. I want that written down first. I lit it at dusk and I filled it, and at midnight it was out and there was a ship on the rocks off {town}. That's twice. The second time I sat up with it, and I woke up at dawn with a taste in my mouth. They'll hang me for the third one, and I'd hang me too. Sit up with me. Bring your own supper.",
        "{q}, whose family has always had the salvage of that beach, and who had had a very thin year.",
        "There is a third ship. {p} is hanged for it, and there is a fourth the week after.",
        "It isn't for the salvage. All three ships had the same passenger on the list, and he has missed the boat each time.",
        "A cask of something from the wreck, and a light in the window whatever the weather."),
    t("", &["The Drowned Cargo", "Bell Buoy", "What the {ship} Was Carrying"],
        "{p}, a diver at {town}",
        "The {ship} went down in the mouth of {town} harbor with all hands, on a flat calm, and the owner's had three of us sworn not to talk about the hold. So I'll talk about something else. I'll say that I've been diving for nineteen years, and that I never before saw a cargo that had been trying to get out. I'd like you to meet the owner and ask to see the list.",
        "{q}, the owner, who thought that they were buying cattle, and by the time that they knew better had borrowed against it.",
        "The {ship} is blown up as a danger to shipping, one night, and in {town} it is the custom not to swim after dark.",
        "Not all of it drowned. There is a girl of ten in {p}'s loft who doesn't speak any language that the port has ever heard.",
        "A diver's lungs and a diver's silence, and a chart of everything that is on the bottom off {town}."),
    t("", &["Short a Crew", "The Pilot of {town}", "Out on the Tide"],
        "{p}, master of the {ship}, in port at {town}",
        "I'm loaded and I'm late and I haven't got a crew. They were all here at supper. Nine men. They went to the same house afterward for a drink, on somebody else's money. There's another ship going out on the same tide as me with nine men more than she came in with. I'd go aboard her myself, only that she's flying {lord}'s flag.",
        "{q}, who fills {lord}'s ships, was a pressed man himself, and doesn't see what the fuss is about.",
        "The tide goes out, and the {ship} is sold at {town} to pay the harbor dues. Two of the nine are back within ten years.",
        "One of the nine is {q}'s own brother. Nobody checked the faces.",
        "Passage anywhere that the {ship} goes, for life, and a share in one cargo."),
];

#[cfg(test)]
mod tests {
    use super::super::hex::Grid;
    use super::super::land::{make, Making, Shape};
    use super::*;

    fn lived(seed: u32, shape: Shape, cols: usize, rows: usize, years: u32) -> (World, History) {
        let grid = Grid { cols, rows };
        let (land, north, south, warmth, wetness) = (0.35, 65.0, 5.0, 0.0, 1.0);
        let (names, tile_km) = (Default::default(), 30.0);
        let w =
            make(&Making { seed, grid, tile_km, shape, land, north, south, warmth, wetness, names, relief: None }, &[]);
        let settings = Settings { seed, years, realms: 12, conflict: 0.5 };
        let mut h = history::simulate(&w, &settings, &[], &Author::default());
        faith::faiths(&w, &mut h, &settings, &Author::default());
        h.finds = finds::finds(&w, &h);
        (w, h)
    }

    fn check(w: &World, h: &History, seed: u32) -> Vec<Quest> {
        let all = quests(w, h, seed);
        assert_eq!(all, quests(w, h, seed));
        assert!(all.windows(2).all(|q| q[0].from <= q[1].from));
        let distinct = |of: &dyn Fn(&Quest) -> String| all.iter().map(of).collect::<HashSet<_>>().len();
        assert_eq!(distinct(&|q| q.name.to_lowercase()), all.len(), "a name twice");
        assert_eq!(distinct(&|q| q.text.clone()), all.len(), "a text twice");
        // What wasn't there yet when a thing was asked: its name must not be one that something older had.
        let mut born: HashMap<&str, u32> = HashMap::new();
        let realms = h.realms.iter().map(|r| (r.name.as_str(), r.founded));
        let towns = h.settlements.iter().map(|s| (s.name.as_str(), s.founded));
        // A crown is a crown before it is lost.
        let named = h.finds.iter().filter(|f| f.kind != Trace::Relic).map(|f| (f.name.as_str(), f.since));
        for (name, year) in realms.chain(towns).chain(named) {
            let first = born.entry(name).or_insert(year);
            *first = year.min(*first);
        }
        // A town may be called what some ruler was called before it.
        for l in h.realms.iter().flat_map(|r| &r.rulers) {
            born.remove(first_name(&l.name).split(' ').next().unwrap_or(""));
        }
        for q in &all {
            let until = q.to.unwrap_or(h.years);
            assert!(q.from >= 1 && until <= h.years && !q.own, "{}: {} to {until}", q.name, q.from);
            assert!(q.to.is_none_or(|t| q.from < t && t < h.years));
            let last = q.to.map_or(h.years, |t| t - 1);
            let told = [&q.giver, &q.text, &q.against, &q.otherwise, &q.secret, &q.reward];
            for text in told.into_iter().chain([&q.name]) {
                let clean = !text.contains(['{', '}', '[', '|', '!', '\u{2014}']) && !text.contains("  ");
                assert!(!text.is_empty() && clean, "{}: {text}", q.name);
                assert!(!text.contains("the the ") && !text.contains("the The "), "{text}");
                let words: HashSet<&str> = text.split(|c: char| !c.is_alphanumeric()).collect();
                for (name, year) in born.iter().filter(|(_, y)| **y > q.from) {
                    let start = name.split(' ').next().unwrap_or("");
                    let known = words.contains(start) && whole(text, name).is_some();
                    assert!(!known, "{} in {}: {name} is not there until {year}: {text}", q.name, q.from);
                }
                for n in text.split(|c: char| !c.is_ascii_digit()).filter(|n| n.len() > 1) {
                    assert!(n.parse::<u32>().is_ok_and(|n| n <= q.from), "{} in {}: {text}", q.name, q.from);
                }
            }
            for text in &told[1..] {
                assert!(text.ends_with('.') || text.ends_with('?'), "{text}");
            }
            // Whoever is asked lives in a town for as long as they ask, and what it is about is there.
            let stood = |s: &Settlement, y: u32| s.founded <= y && s.abandoned.is_none_or(|a| a > y);
            let home = h.settlements.iter().find(|s| s.tile == q.tile && stood(s, q.from) && (stood(s, last)));
            assert!(home.is_some(), "{} ({} to {until}) is asked nowhere", q.name, q.from);
            let find = h.finds.iter().find(|f| f.name == q.about && f.tile == q.goal);
            let town = h.settlements.iter().find(|s| s.name == q.about && s.tile == q.goal);
            assert!((q.goal as usize) < w.grid.len());
            let there = match (find, town) {
                (Some(f), _) => f.since <= q.from,
                (_, Some(s)) => stood(s, q.from) && stood(s, last),
                _ => q.about.is_empty(),
            };
            assert!(there, "{} ({} to {until}) is about {}, which isn't there", q.name, q.from, q.about);
            // A ruler asks only while they rule.
            for (r, l) in h.realms.iter().flat_map(|r| r.rulers.iter().map(move |l| (r, l))) {
                let rules = q.giver == format!("{}, who rules {}", styled(&l.name), r.name);
                if rules && l.from <= q.from && l.to.is_none_or(|t| t >= q.from) {
                    assert!(l.to.is_none_or(|t| t >= until), "{} outlives {}", q.name, l.name);
                }
            }
            if let Some((_, realm)) = q.giver.split_once(", who rules ") {
                let r = h.realms.iter().find(|r| r.name == realm).expect("a realm");
                assert!(r.founded <= q.from && r.fallen.is_none_or(|f| f >= until));
                let by = |l: &Ruler| q.giver.starts_with(styled(&l.name)) && l.from <= q.from;
                assert!(r.rulers.iter().any(|l| by(l) && l.to.is_none_or(|t| t >= until)), "{}", q.giver);
            }
        }
        // Nothing is said twice within anyone's hearing.
        for (i, a) in all.iter().enumerate() {
            for b in all[i + 1..].iter().take_while(|b| b.from < a.to.unwrap_or(h.years)) {
                let same = a.against == b.against
                    || a.otherwise == b.otherwise
                    || a.secret == b.secret
                    || a.reward == b.reward;
                assert!(!same, "{} and {}", a.name, b.name);
            }
        }
        all
    }

    fn open(all: &[Quest], year: u32) -> impl Iterator<Item = &Quest> {
        all.iter().filter(move |q| q.from <= year && q.to.is_none_or(|t| t > year))
    }

    #[test]
    fn a_world_has_enough_to_do_in_every_year() {
        for seed in 1..=3 {
            let (w, h) = lived(seed, Shape::Continents, 120, 80, 1000);
            let all = check(&w, &h, seed);
            for year in 100..1000 {
                let many = open(&all, year).count();
                assert!((6..=20).contains(&many), "{many} in {year} of seed {seed}");
                let near = |q: &Quest, far: usize| {
                    open(&all, year).filter(|o| w.grid.distance(o.tile as usize, q.tile as usize) < far).count()
                };
                assert!(open(&all, year).all(|q| near(q, 8) * 2 <= many), "half in one place in {year} of {seed}");
                assert!(open(&all, year).any(|q| near(q, 24) < many), "all on one side in {year} of {seed}");
            }
            let mut spans: Vec<u32> = all.iter().filter_map(|q| Some(q.to? - q.from)).collect();
            spans.sort_unstable();
            assert!((12..=30).contains(&spans[spans.len() / 2]) && spans[spans.len() - 1] > 60, "{spans:?}");
            let leads = |q: &&Quest| all.iter().any(|o| o.name != q.name && q.secret.contains(&o.name));
            assert!(all.iter().filter(leads).count() * 8 > all.len(), "few lead anywhere");
            assert!(h.faiths.iter().any(|f| all.iter().any(|q| q.text.contains(&f.name))));
        }
    }

    /// Of all that is open in every year, how much is still there to the letter.
    fn kept(was: &[Quest], is: &[Quest], years: u32) -> f64 {
        let is: HashMap<(&str, u32), &Quest> = is.iter().map(|q| ((&*q.name, q.from), q)).collect();
        let (mut same, mut all) = (0u32, 0u32);
        for year in 0..years {
            for q in open(was, year) {
                all += 1;
                same += u32::from(is.get(&(&*q.name, q.from)).is_some_and(|o| *o == q));
            }
        }
        f64::from(same) / f64::from(all.max(1))
    }

    #[test]
    fn what_an_author_adds_leaves_the_rest_as_it_was() {
        for seed in 1..=3 {
            let (w, h) = lived(seed, Shape::Continents, 120, 80, 1000);
            let was = quests(&w, &h, seed);
            let check = |what: &str, h: &History, least: f64| {
                let share = kept(&was, &quests(&w, h, seed), 1000);
                assert!(share >= least, "{what} in {seed} leaves {:.1}% of the quests", share * 100.0);
            };
            for part in [3, 9, 14] {
                let r = h.realms.len() * part / 20;
                let tile = h.settlements[h.settlements.len() * part / 20].tile;
                let mut other = h.clone();
                let lord = other.realms[r].rulers.len() / 2;
                other.realms[r].rulers[lord].name = "Aldith of Nowhere, the Bold".into();
                check("a ruler renamed", &other, 0.97);
                let mut other = h.clone();
                let (name, kind) = ("The Tower".to_string(), String::new());
                other.places.push(Place { name, tile, from: None, to: None, kind });
                check("a place", &other, 1.0);
                let mut other = h.clone();
                let (name, text) = ("Black Kettle of Orm".to_string(), "Something lives here.".to_string());
                other.finds.push(Find { kind: Trace::Lair, name, tile, since: 0, text, leads: 0 });
                check("a find", &other, 0.9);
                let mut other = h.clone();
                let year = part as u32 * 60;
                let at = other.events.partition_point(|e| e.year <= year);
                let (kind, text) = (Happening::Plague, "The sweat came.".to_string());
                other.events.insert(at, Event { year, kind, realm: 0, other: 0, tile, text, own: true });
                check("an event", &other, 0.9);
                let mut other = h.clone();
                let mut faith = other.faiths[0].clone();
                (faith.name, faith.tile, faith.founded, faith.faded) = ("Tower Vigil".into(), tile, 300, None);
                other.faiths.push(faith);
                check("a religion", &other, 0.9);
            }
        }
    }

    #[test]
    fn whatever_the_world_and_however_long() {
        let shapes = [Shape::Pangaea, Shape::Archipelago, Shape::Island, Shape::InlandSea, Shape::Continents];
        for (i, shape) in shapes.into_iter().enumerate() {
            for (cols, rows, years) in
                [(60, 40, 600), (90, 30, 1500), (24, 20, 300), (3, 2, 80), (1, 1, 50), (30, 20, 0)]
            {
                let seed = 11 + i as u32 * 7;
                let (w, h) = lived(seed, shape, cols, rows, years);
                check(&w, &h, seed);
            }
        }
        let (w, _) = lived(4, Shape::Continents, 20, 15, 0);
        assert!(quests(&w, &History::default(), 1).is_empty());
    }

    #[test]
    fn every_word_and_need_of_a_telling_is_known() {
        const WORDS: [&str; 29] = [
            "p", "q", "home", "town", "goal", "year", "us", "them", "lord", "foe", "old", "house", "seat", "gone",
            "what", "good", "a", "b", "how", "how2", "heir", "god", "faith", "founder", "creed", "last", "next",
            "word", "ship",
        ];
        const NEEDS: [&str; 41] = [
            "",
            "flip",
            "toward",
            "here",
            "toseat",
            "abroad",
            "court",
            "long",
            "river",
            "birthplace",
            "newhouse",
            "us",
            "them",
            "ours",
            "stands",
            "fell",
            "lately",
            "home2",
            "gold",
            "hangs",
            "plague",
            "conquest",
            "outlaws",
            "conquered",
            "broken",
            "joined",
            "honest",
            "poison",
            "accident",
            "wells",
            "trade",
            "fire",
            "young",
            "salt",
            "metal",
            "living",
            "holder",
            "split",
            "faded",
            "taken",
            "held",
        ];
        let mut names = HashSet::new();
        for t in SORTS.iter().flat_map(|s| s.tellings) {
            let told = [t.giver, t.ask, t.against, t.otherwise, t.secret, t.reward];
            for text in told.into_iter().chain(t.names.iter().copied()) {
                for piece in text.split('{').skip(1) {
                    let word = piece.split('}').next().unwrap_or("");
                    assert!(WORDS.contains(&word), "{{{word}}} in {text}");
                }
            }
            assert!(t.names.iter().all(|n| names.insert(*n)), "{:?}", t.names);
            for need in t.needs.split(' ') {
                let digits = |n: &str| n.is_empty() || n.parse::<u32>().is_ok();
                let years = need.strip_suffix('+').is_some_and(|n| n.parse::<u32>().is_ok())
                    || need.split_once('-').is_some_and(|(a, b)| digits(a) && b.parse::<u32>().is_ok());
                assert!(years || NEEDS.contains(&need), "{need}");
            }
            let last = t.otherwise.rsplit('|').next().unwrap_or("");
            assert!(!last.starts_with('['), "nothing plain comes of {:?}", t.names);
        }
    }

    #[test]
    #[ignore = "a timing, run by hand"]
    fn how_long_the_quests_of_a_history_take() {
        let (w, h) = lived(1, Shape::Continents, 120, 80, 1000);
        let took = (0..20).map(|i| {
            let t = std::time::Instant::now();
            assert!(!quests(&w, &h, i).is_empty());
            t.elapsed()
        });
        println!("{:?} at best", took.min());
    }
}
