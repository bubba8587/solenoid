//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The religions of a finished history: where each began and why, how it went from town to town along roads and over the
//! sea, who took it up, where it broke in two and when nobody kept it any more. Nothing here changes who held what.
//!
//! Who a religion is (whether something founds one, its name, founder, god and creed) comes of dice of that one beginning,
//! its place and its year, and of no other. So one the author adds changes how far its neighbors spread and not who they
//! are, and takes the place of one other at most, never of one founded by something the author wrote. What they wrote is put into a second telling, and what was kept from a history only where that lacks it.

use super::chance::Dice;
use super::chronicle::{did_you_mean, fill, same, Words};
use super::creeds::*;
use super::goods;
use super::ground::{is_harbor, Flood, Ways};
use super::land::people_at;
use super::names::{roman, Namer, Renames};
use super::rulers;
use super::*;
use std::collections::{HashMap, HashSet};

/// Years between two looks a town takes at what its neighbors believe.
const DECADE: u32 = 10;
/// How far from where the author puts a holy place dry land may be, and a town that is near something.
const NEAR: usize = 10;
/// How many the author can add before one that begins by itself gives way to the next.
const ROOM: usize = 2;
/// Fewest towns a religion has before it can break in two.
const SPLITS_AT: usize = 8;
const COLORS: usize = 24;
/// How far off a town can be and still be the one an empty place looks to.
const COUNTRY: usize = 12;

// ---- the ground they spread over ----

/// Somewhere settlements have stood, and the country nearer to it than to any other.
struct Post {
    tile: u32,
    /// What stood there: from and until when, and its place in the history's settlements.
    stood: Vec<(u32, u32, usize)>,
    country: Vec<u32>,
    people: usize,
    ways: Vec<Way>,
}

struct Way {
    to: usize,
    /// How easily one hears of the other, about 1 for neighbors on good land.
    near: f64,
    /// The years a road joined them.
    road: (u32, u32),
}

fn lay(w: &World, h: &History) -> Vec<Post> {
    let mut at: HashMap<u32, usize> = HashMap::new();
    let mut posts: Vec<Post> = Vec::new();
    for (i, s) in h.settlements.iter().enumerate() {
        let p = *at.entry(s.tile).or_insert_with(|| {
            let people = people_at(w, s.tile as usize);
            posts.push(Post { tile: s.tile, stood: Vec::new(), country: Vec::new(), people, ways: Vec::new() });
            posts.len() - 1
        });
        posts[p].stood.push((s.founded, s.abandoned.unwrap_or(u32::MAX), i));
    }
    let ways = Ways::new(w);
    let n = w.grid.len();
    let (mut region, mut cost) = (vec![usize::MAX; n], vec![0.0; n]);
    let starts: Vec<u32> = posts.iter().map(|p| p.tile).collect();
    Flood::new(n).run(
        &ways,
        &starts,
        |_| true,
        |t, c, start| {
            (region[t as usize], cost[t as usize]) = (start, c);
            posts[start].country.push(t);
            true
        },
    );
    // The cheapest way between two countries that touch, and when a road crossed there.
    let mut links: HashMap<(usize, usize), (f64, (u32, u32))> = HashMap::new();
    let mut all = Vec::new();
    for t in 0..n as u32 {
        for &(to, step) in ways.from(t) {
            let (a, b) = (region[t as usize], region[to as usize]);
            if a < b && b != usize::MAX {
                let c = cost[t as usize] + step + cost[to as usize];
                let link = links.entry((a, b)).or_insert((c, (u32::MAX, 0)));
                link.0 = link.0.min(c);
                all.push(step);
            }
        }
    }
    all.sort_unstable_by(f64::total_cmp);
    let pace = all.get(all.len() / 2).copied().unwrap_or(1.5).max(0.1);
    for road in &h.roads {
        for pair in road.path.windows(2) {
            let (a, b) = (region[pair[0] as usize], region[pair[1] as usize]);
            if let Some(link) = links.get_mut(&(a.min(b), a.max(b))) {
                link.1 = (link.1 .0.min(road.built), link.1 .1.max(road.lost.unwrap_or(u32::MAX)));
            }
        }
    }
    let mut links: Vec<_> =
        links.into_iter().map(|(k, (c, road))| (k, (4.5 * pace / c.max(0.1)).min(1.6), road)).collect();
    links.extend(crossings(w, &posts));
    links.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(b.1.total_cmp(&a.1)));
    links.dedup_by_key(|l| l.0);
    for ((a, b), near, road) in links {
        posts[a].ways.push(Way { to: b, near, road });
        posts[b].ways.push(Way { to: a, near, road });
    }
    posts
}

/// The posts within a day or two of each, the nearest first.
fn near_each(w: &World, posts: &[Post]) -> Vec<Vec<u32>> {
    let near = |a: &Post| {
        let row = |p: &Post| p.tile as usize / w.grid.cols;
        let far = |b: &Post| w.grid.distance(a.tile as usize, b.tile as usize);
        let others = posts.iter().enumerate().filter(|b| b.1.tile != a.tile && row(b.1).abs_diff(row(a)) <= COUNTRY);
        let mut all: Vec<(usize, u32)> = others.map(|(i, b)| (far(b), i as u32)).filter(|b| b.0 <= COUNTRY).collect();
        all.sort_unstable();
        all.into_iter().map(|b| b.1).collect()
    };
    posts.iter().map(near).collect()
}

/// Two posts, how near they are as `Way::near` says it, and the years of a road.
type Link = ((usize, usize), f64, (u32, u32));

/// Each harbor and the three nearest it on the same water, by ship.
fn crossings(w: &World, posts: &[Post]) -> Vec<Link> {
    let mut water = vec![0u32; w.grid.len()];
    let (mut seas, mut open) = (0, Vec::new());
    for t in 0..w.grid.len() {
        if water[t] == 0 && w.is_sea(t) {
            seas += 1;
            water[t] = seas;
            open.push(t);
            while let Some(x) = open.pop() {
                for n in w.grid.around(x) {
                    if water[n] == 0 && w.is_sea(n) {
                        water[n] = seas;
                        open.push(n);
                    }
                }
            }
        }
    }
    let shore = |p: &Post| w.grid.around(p.tile as usize).map(|n| water[n]).max().unwrap_or(0);
    let ports: Vec<(usize, u32)> = posts.iter().enumerate().map(|(i, p)| (i, shore(p))).filter(|p| p.1 != 0).collect();
    let mut out = Vec::new();
    for &(a, sea) in &ports {
        let far = |b: usize| w.grid.distance(posts[a].tile as usize, posts[b].tile as usize);
        let others = ports.iter().filter(|b| b.0 != a && b.1 == sea).map(|b| (far(b.0), b.0));
        let mut others: Vec<(usize, usize)> = others.filter(|b| b.0 <= 20).collect();
        others.sort_unstable();
        out.extend(
            others
                .iter()
                .take(3)
                .map(|&(d, b)| ((a.min(b), a.max(b)), (3.0 / d.max(1) as f64).min(0.8), (u32::MAX, 0))),
        );
    }
    out
}

// ---- where they begin ----

/// Why a religion could begin somewhere.
#[derive(Clone, Debug)]
struct Spark {
    year: u32,
    tile: u32,
    cause: Cause,
    more: String,
    weight: f64,
    /// The author wrote what happened.
    own: bool,
}

/// A number from 0 to 1 for who, where and when.
fn chance_of(seed: u32, a: u32, b: u32, part: u32) -> f64 {
    let mut h = seed ^ a.wrapping_mul(0x9e37_79b1) ^ b.wrapping_mul(0x85eb_ca77) ^ part.wrapping_mul(0xc2b2_ae3d);
    for (shift, by) in [(16, 0x7feb_352d_u32), (15, 0x2c1b_3c6d), (14, 0x297a_2d39)] {
        h = (h ^ (h >> shift)).wrapping_mul(by);
    }
    f64::from(h ^ (h >> 16)) / 4_294_967_296.0
}

fn cause_of_good(good: &str) -> Option<Cause> {
    Some(match good {
        "Salt" => Cause::Salt,
        "Iron" | "Copper" | "Silver" | "Gold" | "Gems" => Cause::Metal,
        "Marble" => Cause::Height,
        "Timber" | "Furs" => Cause::Wood,
        "Horses" | "Wool" => Cause::Herd,
        "Wine" => Cause::Table,
        "Spices" | "Dyes" | "Ivory" | "Incense" => Cause::Market,
        "Amber" | "Fish" => Cause::Sea,
        _ => return None,
    })
}

/// What the ground around a town would make of a religion, its strongest reason first.
fn ground_cause(w: &World, tile: u32, roll: f64) -> (Cause, f64) {
    let t = tile as usize;
    let high = w.grid.around(t).any(|n| w.biome[n] == MOUNTAIN);
    let mut all = Vec::new();
    all.extend(goods::best(w, t).and_then(cause_of_good).map(|c| (c, 0.9)));
    all.extend((w.river[t] != 0).then_some((Cause::River, 0.85)));
    all.extend(high.then_some((Cause::Height, 0.9)));
    all.extend(is_harbor(w, t).then_some((Cause::Sea, 0.85)));
    all.push((Cause::Table, 0.8));
    all[((roll * all.len() as f64) as usize).min(all.len() - 1)]
}

fn sparks(w: &World, h: &History, seed: u32) -> Vec<Spark> {
    let mut out = Vec::new();
    let mut add = |own, year, tile, cause, more: &str, weight| {
        out.push(Spark { year, tile, cause, more: more.to_string(), weight, own });
    };
    let biggest = |year: u32| {
        let size = |s: &Settlement| s.people.get((year / h.census_every.max(1)) as usize).copied().unwrap_or(0.0);
        let standing = h.settlements.iter().filter(|s| s.founded <= year && s.abandoned.is_none_or(|a| a > year));
        standing.max_by(|a, b| size(a).total_cmp(&size(b))).map(|s| s.tile)
    };
    for e in &h.events {
        let town = || h.settlements.iter().rev().find(|s| s.tile == e.tile && s.founded <= e.year);
        let land = |r: u32| h.realms.get((r as usize).wrapping_sub(1));
        let moved = || {
            land(e.other).is_some_and(|r| r.seats.iter().any(|s| s.0 == e.year && s.1 != e.tile && e.year > r.founded))
        };
        match e.kind {
            Happening::Note if e.own => {
                if let Some(tile) = Some(e.tile).filter(|t| *t != NONE).or_else(|| biggest(e.year)) {
                    add(e.own, e.year, tile, Cause::Sign, &e.text, 4.0);
                }
            }
            Happening::Plague => add(e.own, e.year, e.tile, Cause::Plague, "", 1.2),
            Happening::Conquest => add(e.own, e.year, e.tile, Cause::Fallen, "", 1.1),
            Happening::Siege if moved() => add(e.own, e.year, e.tile, Cause::Fallen, "", 1.1),
            Happening::Siege => add(e.own, e.year, e.tile, Cause::Battle, "", 0.8),
            Happening::War => add(e.own, e.year, e.tile, Cause::Battle, "", 0.35),
            Happening::Collapse => {
                add(e.own, e.year, e.tile, Cause::Broken, land(e.realm).map_or("", |r| &r.name), 1.0)
            }
            Happening::Abandonment => {
                // Its people take what they believe to the nearest town.
                let far = |s: &&Settlement| (w.grid.distance(s.tile as usize, e.tile as usize), s.tile);
                let stands =
                    |s: &&Settlement| s.tile != e.tile && s.founded <= e.year && s.abandoned.is_none_or(|a| a > e.year);
                if let (Some(left), Some(to)) = (town(), h.settlements.iter().filter(stands).min_by_key(far)) {
                    add(e.own, e.year, to.tile, Cause::Emptied, &left.name, 0.9);
                }
            }
            Happening::Settlement if e.text.contains("built a shrine at") => {
                add(e.own, e.year + 3, e.tile, Cause::Well, "", 1.0)
            }
            _ => {}
        }
    }
    for s in &h.settlements {
        let year = s.founded + 8 + (60.0 * chance_of(seed, s.tile, s.founded, 1)) as u32;
        let (cause, weight) = ground_cause(w, s.tile, chance_of(seed, s.tile, s.founded, 2));
        add(false, year, s.tile, cause, "", weight);
    }
    out.retain(|s| s.year <= h.years);
    out
}

/// A religion that is to begin, with whatever is already known of it.
#[derive(Clone, Debug, Default)]
struct Birth {
    year: u32,
    /// Nobody said the year, so it can give way.
    loose: bool,
    /// Its holy place; none where it is to be chosen when the time comes.
    tile: Option<u32>,
    cause: Option<(Cause, String)>,
    made: Option<String>,
    /// The name is the author's, who says it as they do.
    theirs: bool,
    founder: Option<String>,
    god: Option<String>,
    faded: Option<u32>,
    /// The religion it broke from, by the name it is made with.
    parent: Option<String>,
    wish: Option<usize>,
    /// The author's, so it is kept from dying out by chance.
    held: bool,
    /// Founded by something the author wrote.
    own: bool,
}

/// The ones that begin by themselves, spread over the years and the map.
fn natural(w: &World, h: &History, sparks: &[Spark], seed: u32) -> Vec<Birth> {
    let years = f64::from(h.years);
    let towns = h.settlements.len() as f64;
    let count =
        ((years / 260.0 + towns / 90.0) * (0.8 + 0.4 * chance_of(seed, 0, 0, 3)) + 0.5).clamp(1.0, 9.0) as usize;
    let mut out: Vec<(Birth, Cause)> = Vec::new();
    if h.years < 12 {
        return Vec::new();
    }
    for k in 0..count {
        let middle = years * (0.06 + 0.72 * (k as f64 + 0.5 * chance_of(seed, k as u32, 0, 4)) / count as f64);
        let window = (middle - 0.05 * years, middle + (0.8 * years / count as f64).min(140.0));
        let score = |s: &Spark| {
            let far = |b: &(Birth, Cause)| b.0.tile.is_none_or(|t| w.grid.distance(t as usize, s.tile as usize) >= 14);
            let alone = if out.iter().all(far) { 1.0 } else { 0.4 };
            s.weight * (0.4 + chance_of(seed, s.tile, s.year, 5)) * alone
        };
        // What it is about is chosen first, or the wars, being many, would begin them all.
        let within = || sparks.iter().filter(|s| !s.own && (window.0..=window.1).contains(&f64::from(s.year)));
        let wants = |s: &Spark| {
            s.weight.sqrt()
                * (0.1 + chance_of(seed, k as u32, s.cause as u32, 9))
                * if out.iter().any(|b| b.1 == s.cause) { 0.25 } else { 1.0 }
        };
        let about = within().max_by(|a, b| wants(a).total_cmp(&wants(b))).map(|s| s.cause);
        let best = within().filter(|s| Some(s.cause) == about).map(|s| (score(s), s));
        let best = best.max_by(|a, b| a.0.total_cmp(&b.0).then(b.1.tile.cmp(&a.1.tile)));
        let Some((_, s)) = best else { continue };
        if out.iter().any(|b| b.0.tile == Some(s.tile)) {
            continue;
        }
        let cause = Some((s.cause, s.more.clone()));
        out.push((Birth { year: s.year, tile: Some(s.tile), cause, ..Birth::default() }, s.cause));
    }
    let mut out: Vec<Birth> = out.into_iter().map(|b| b.0).collect();
    out.sort_by_key(|b| (b.year, b.tile));
    out
}

/// The words of a note that something out of the ordinary happened.
const WONDERS: [&str; 34] = [
    "angel",
    "apparition",
    "bled",
    "burning",
    "comet",
    "dream",
    "eclipse",
    "ghost",
    "god",
    "holy",
    "light",
    "lights",
    "lightning",
    "meteor",
    "miracle",
    "moon",
    "omen",
    "oracle",
    "prophecy",
    "prophet",
    "sacred",
    "saint",
    "shrine",
    "sign",
    "sky",
    "spirit",
    "star",
    "stars",
    "statue",
    "strange",
    "sun",
    "vision",
    "voice",
    "wonder",
];

/// Those something the author wrote founds, each by itself: a wonder always, and anything else as its own dice say.
fn written(sparks: &[Spark], seed: u32) -> Vec<Birth> {
    let mut out: Vec<Birth> = Vec::new();
    for s in sparks.iter().filter(|s| s.own) {
        let text = s.more.to_lowercase();
        let chance = match s.cause {
            Cause::Sign if text.split(|c: char| !c.is_alphabetic()).any(|w| WONDERS.contains(&w)) => 1.0,
            Cause::Sign => 0.3,
            Cause::Plague | Cause::Well => 0.5,
            Cause::Fallen | Cause::Broken | Cause::Emptied => 0.35,
            _ => 0.15,
        };
        let there = out.iter().any(|b| (b.year, b.tile) == (s.year, Some(s.tile)));
        if !there && chance_of(seed, s.tile, s.year, 50 + s.cause as u32) < chance {
            let cause = Some((s.cause, s.more.clone()));
            out.push(Birth { year: s.year, tile: Some(s.tile), cause, own: true, ..Birth::default() });
        }
    }
    out
}

// ---- who they are ----

/// Who a religion is, apart from what becomes of it.
struct Who {
    made: String,
    founder: String,
    god: String,
    theme: usize,
    more: String,
    says: [usize; 4],
    zeal: f64,
    count: usize,
}

struct Caster<'a> {
    w: &'a World,
    h: &'a History,
    seed: u32,
    sparks: &'a [Spark],
}

/// Names there are already, in lower case: those no other may be, and those none is to sound like either.
struct Names<'a> {
    taken: &'a HashSet<String>,
    near: &'a [String],
    gods: &'a [String],
}

impl Caster<'_> {
    /// Each part from dice of its own for this place and year, so that what is written of one part changes no other.
    fn who(&self, b: &Birth, tile: u32, year: u32, kin: Option<&Creed>, names: &Names) -> Who {
        let part =
            |part: &str| Dice::of(self.seed ^ tile.wrapping_mul(0x9e37_79b1) ^ year.wrapping_mul(0x01f3_5a2b), part);
        let people = people_at(self.w, tile as usize);
        let mut persons = Namer::new(self.seed ^ tile.wrapping_mul(77_777) ^ year.wrapping_mul(1_299_709), "faith");
        let (cause, more) = b.cause.clone().unwrap_or_else(|| {
            let here = self.sparks.iter().filter(|s| s.tile == tile && s.year <= year && s.year + 25 > year);
            let best = here.max_by(|a, b| a.weight.total_cmp(&b.weight));
            best.map_or_else(
                || (ground_cause(self.w, tile, part("faith cause").roll()).0, String::new()),
                |s| (s.cause, s.more.clone()),
            )
        });
        // One that breaks away keeps what the other holds sacred.
        let theme = kin.map_or_else(|| THEMES.iter().position(|t| t.cause == cause).unwrap_or(0), |k| k.theme);
        let t = &THEMES[theme];
        let holy = persons.person(people);
        let other = (0..20).map(|_| persons.person(people)).find(|n| *n != holy);
        let founder = b.founder.clone().or(other).unwrap_or_else(|| holy.clone());
        let god = b.god.clone().or_else(|| kin.map(|k| k.god.clone())).unwrap_or_else(|| {
            let all: Vec<String> = t.gods.iter().map(|g| fill(g, |_| &holy)).collect();
            let one = part("faith god").pick(&all).clone();
            let named = || all.iter().find(|g| g.contains(&holy)).cloned();
            if names.gods.contains(&one) {
                named().unwrap_or(one)
            } else {
                one
            }
        });
        // What it asks is not what the one it left asks.
        let mut dice = part("faith creed");
        let mut choose = |n: usize, not: Option<usize>| {
            let i = dice.below(n);
            if Some(i) == not {
                (i + 1) % n
            } else {
                i
            }
        };
        let was = kin.map(|k| k.says);
        let says = [
            choose(if kin.is_none() { t.sacred.len() } else { SACRED_AGAIN.len() }, was.map(|s| s[0])),
            choose(t.duty.len(), was.map(|s| s[1])),
            choose(t.forbid.len(), was.map(|s| s[2])),
            choose(t.day.len(), was.map(|s| s[3])),
        ];
        let made = b.made.clone().unwrap_or_else(|| {
            let town = self.h.settlements.iter().rfind(|s| s.tile == tile && s.founded <= year);
            let town = town.map_or(founder.as_str(), |s| s.name.as_str());
            self.name_it(t, [&founder, &holy, town], kin, names, &mut part("faith name"))
        });
        let mut dice = part("faith zeal");
        let zeal = 0.35 + 1.75 * dice.roll() * dice.roll() + 0.45 * dice.roll();
        Who { made, founder, god, theme, more, says, zeal, count: 3 + dice.below(9) }
    }

    fn name_it(&self, t: &Theme, after: [&str; 3], kin: Option<&Creed>, names: &Names, dice: &mut Dice) -> String {
        let [founder, holy, _] = after;
        let taken = |name: &str| {
            let lower = name.to_lowercase();
            let is = |n: &String| n.to_lowercase() == lower;
            names.taken.contains(&lower)
                || self.h.realms.iter().any(|r| is(&r.name))
                || self.h.settlements.iter().any(|s| is(&s.name))
        };
        // Those of one world are not to sound alike, so a mark or a thing is used once.
        let alike = |name: &str| {
            let of =
                |n: &str| n.to_lowercase().split(' ').filter(|w| w.len() > 3).map(str::to_string).collect::<Vec<_>>();
            let words = of(name);
            names.near.iter().any(|u| of(u).iter().any(|w| words.contains(w)))
        };
        let mut last = String::new();
        for i in 0..60 {
            let mark = *dice.pick(t.marks);
            last = match dice.roll() {
                x if x < 0.22 && kin.is_some() => {
                    let (which, of) = (*dice.pick(&OFFSHOOTS), kin.map_or("", |k| k.made.as_str()));
                    if OFFSHOOTS.iter().any(|o| of.starts_with(o)) {
                        continue;
                    }
                    format!("{which} {of}")
                }
                x if x < 0.5 => {
                    let order = *dice.pick(&ORDERS);
                    if mark.split(' ').count() > 2 || mark.contains(order) {
                        continue;
                    }
                    format!("{mark} {order}")
                }
                x if x < 0.72 => {
                    let of = after[dice.below(3)];
                    format!("{} of {of}", dice.pick(t.things))
                }
                x if x < 0.86 => {
                    format!("{} of {}", dice.pick(&["Way", "Children", "Word", "Friends"]), dice.pick(&[founder, holy]))
                }
                _ => mark.to_string(),
            };
            if !taken(&last)
                && (i > 40 || (kin.is_some() && last.ends_with(&kin.map_or("", |k| k.made.as_str()))) || !alike(&last))
            {
                return last;
            }
        }
        let plain = last.clone();
        (2..).map(|n| format!("{plain} {}", roman(n))).find(|n| !taken(n)).unwrap_or(last)
    }
}

/// Those that begin by themselves, each with its name and all that goes with it, though it should give way to another.
fn cast(caster: &Caster, births: &mut [Birth], known: &[Birth]) {
    let mut taken: HashSet<String> = HashSet::new();
    let (mut near, mut gods): (Vec<String>, Vec<String>) = (Vec::new(), Vec::new());
    for b in known {
        taken.extend(b.made.iter().map(|m| m.to_lowercase()));
        near.extend(b.made.clone());
        gods.extend(b.god.clone());
    }
    // The author's own are each named without a look at one another, and the rest in order.
    let alone = !known.is_empty();
    for b in births {
        let Some(tile) = b.tile else { continue };
        let who = caster.who(b, tile, b.year, None, &Names { taken: &taken, near: &near, gods: &gods });
        taken.insert(who.made.to_lowercase());
        if !alone {
            near.push(who.made.clone());
            gods.push(who.god.clone());
        }
        (b.made, b.founder, b.god) = (Some(who.made), Some(who.founder), Some(who.god));
    }
}

// ---- how they spread ----

/// A religion while it lives, and all that will be told of it.
#[derive(Clone, Debug)]
struct Creed {
    made: String,
    theirs: bool,
    year: u32,
    tile: u32,
    founder: String,
    god: String,
    parent: usize,
    faded: Option<u32>,
    fades: Option<u32>,
    held: bool,
    zeal: f64,
    theme: usize,
    more: String,
    realm: u32,
    /// Which of its theme's sentences are its own: sacred, duty, forbid, day.
    says: [usize; 4],
    towns: usize,
    most: usize,
    /// The post its keepers never leave, if the author would have it live.
    home: Option<usize>,
    people: Vec<f64>,
    scenes: u8,
    talked: u32,
}

/// Something to tell, told once every name is known.
#[derive(Clone, Debug)]
struct Scene {
    year: u32,
    kind: Happening,
    realm: u32,
    /// Another realm the telling needs.
    them: u32,
    tile: u32,
    phrases: Telling,
    faith: usize,
    /// The one it broke from or was taken up instead of; 0 is none.
    from: usize,
    more: String,
    count: usize,
    wish: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Telling {
    Began,
    SplitByBorder,
    SplitByDistance,
    Split,
    Converted,
    Burned,
    Pilgrims,
    Council,
    HolyLost,
    Death,
    Faded,
}

/// What came of one telling.
#[derive(Default)]
struct Told {
    creeds: Vec<Creed>,
    scenes: Vec<Scene>,
    belief: Vec<Change>,
    refused: Vec<(usize, String)>,
    unheard: Vec<(String, String)>,
}

/// Who is to hold what, by the author: a town's or a realm's place, and the religion as they call it.
struct Holder {
    realm: bool,
    at: usize,
    name: String,
    of: String,
}

struct Tale<'a> {
    w: &'a World,
    h: &'a History,
    seed: u32,
    posts: &'a [Post],
    /// The other posts near each, the nearest first.
    near: &'a [Vec<u32>],
    sparks: &'a [Spark],
    /// The post at a tile, `usize::MAX` for none.
    post_at: &'a [usize],
    namer: Namer,
    holders: &'a [Holder],
    wishes: &'a [(usize, Wish)],
    year: u32,
    /// Religions are numbered from 1; 0 is the old ways.
    faith: Vec<usize>,
    since: Vec<u32>,
    standing: Vec<Option<usize>>,
    /// The standing post whose faith the country of an empty one shares.
    guide: Vec<usize>,
    owner: Vec<u32>,
    state: Vec<usize>,
    /// The year until which a realm presses the faith it has taken up on its towns.
    pressed: Vec<u32>,
    wars: Vec<(u32, u32)>,
    parents: HashSet<String>,
    used: HashSet<String>,
    /// The names and gods of all that begin by themselves in this history, those that gave way too.
    cast: &'a (Vec<String>, Vec<String>),
    out: Told,
}

fn told_in(namer: &Namer, creeds: &[Creed], f: usize) -> String {
    namer.told(&creeds[f - 1].made)
}

impl<'a> Tale<'a> {
    fn town(&self, p: usize) -> Option<&'a Settlement> {
        self.standing[p].map(|i| &self.h.settlements[i])
    }

    fn size(&self, p: usize) -> f64 {
        let at = (self.year / self.h.census_every.max(1)) as usize;
        self.town(p).and_then(|s| s.people.get(at)).map_or(100.0, |x| x.max(60.0))
    }

    fn realm_at(&self, p: usize) -> u32 {
        self.owner[self.posts[p].tile as usize]
    }

    fn roll(&self, a: usize, part: u32) -> f64 {
        chance_of(self.seed, a as u32, self.year, part)
    }

    fn seat(&self, r: u32) -> Option<usize> {
        let realm = self.h.realms.get((r as usize).wrapping_sub(1))?;
        let tile = realm.seats.iter().rfind(|s| s.0 <= self.year)?.1;
        self.post_on(tile)
    }

    /// The post at a tile, if a settlement stands there.
    fn post_on(&self, tile: u32) -> Option<usize> {
        let p = self.post_at.get(tile as usize).copied().filter(|p| *p != usize::MAX)?;
        self.standing[p].map(|_| p)
    }

    fn turn(&mut self, p: usize, f: usize) {
        if self.standing[p].is_some() && self.faith[p] != f {
            let was = self.faith[p];
            if was != 0 {
                self.out.creeds[was - 1].towns -= 1;
            }
            if f != 0 {
                let c = &mut self.out.creeds[f - 1];
                c.towns += 1;
                c.most = c.most.max(c.towns);
            }
            (self.faith[p], self.since[p]) = (f, self.year);
        }
    }

    fn lives(&self, f: usize) -> bool {
        f != 0 && self.out.creeds[f - 1].faded.is_none()
    }

    /// The religion that answers to a name.
    fn called(&self, name: &str) -> Option<usize> {
        let is = |c: &Creed| same(&self.namer.told(&c.made), name) || same(&c.made, name);
        self.out.creeds.iter().position(is).map(|f| f + 1)
    }

    /// The religion the author holds a town to, by its own note or its realm's.
    fn bound(&self, p: usize) -> Option<usize> {
        let r = self.realm_at(p) as usize;
        let town = self.standing[p];
        let of = |realm: bool, at: usize| self.holders.iter().rfind(|h| h.realm == realm && h.at == at);
        let by = town.and_then(|t| of(false, t)).or_else(|| if r > 0 { of(true, r - 1) } else { None })?;
        self.called(&by.of).filter(|f| self.lives(*f))
    }

    fn state_bound(&self, r: usize) -> Option<usize> {
        let by = self.holders.iter().rfind(|h| h.realm && h.at == r - 1)?;
        self.called(&by.of).filter(|f| self.lives(*f))
    }

    // ---- a year ----

    fn live(&mut self, births: &[Birth], every: u32) {
        let (h, posts) = (self.h, self.posts);
        let n = self.w.grid.len();
        let mut changes = h.territory.iter().peekable();
        let mut counts = h.census.iter().peekable();
        let mut events = h.events.iter().peekable();
        let mut births: Vec<&Birth> = births.iter().collect();
        births.sort_by_key(|b| b.year);
        let mut births = births.into_iter().peekable();
        let mut wishes = self.wishes.iter().peekable();
        // Towns built and left, in order; one left in a year goes before one built there.
        let mut towns: Vec<(u32, bool, usize, usize)> = Vec::new();
        for (p, post) in posts.iter().enumerate() {
            for &(from, to, i) in post.stood.iter().filter(|s| s.0 < s.1) {
                towns.push((from, true, p, i));
                if to != u32::MAX {
                    towns.push((to, false, p, i));
                }
            }
        }
        towns.sort_unstable();
        let mut towns = towns.into_iter().peekable();
        let mut holds = vec![0u32; n];
        let mut believes = vec![0usize; n];
        let weigh: Vec<u64> = (0..n).map(|t| self.w.feeds[t].max(0.0) as u64 + 1).collect();
        let mut weight: Vec<Vec<u64>> = vec![Vec::new(); h.realms.len() + 1];
        let mut told_faith = vec![0usize; posts.len()];
        let mut region = vec![usize::MAX; n];
        for (p, post) in posts.iter().enumerate() {
            post.country.iter().for_each(|t| region[*t as usize] = p);
        }
        let mut touched: Vec<u32> = Vec::new();
        for year in 0..=h.years {
            self.year = year;
            touched.clear();
            while let Some(c) = changes.next_if(|c| c.year == year) {
                self.owner[c.tile as usize] = c.realm;
                touched.push(c.tile);
            }
            let mut stirred: Vec<usize> = Vec::new();
            while let Some((_, built, p, i)) = towns.next_if(|t| t.0 == year) {
                stirred.push(p);
                if built {
                    self.standing[p] = Some(i);
                    self.settled(p);
                } else if self.standing[p] == Some(i) {
                    self.turn(p, 0);
                    self.standing[p] = None;
                }
            }
            // Whoever is near an empty place may have changed.
            let mut around: Vec<usize> =
                stirred.iter().flat_map(|p| self.near[*p].iter().map(|q| *q as usize)).collect();
            around.extend(stirred);
            around.sort_unstable();
            around.dedup();
            around
                .into_iter()
                .filter(|p| self.standing[*p].is_none())
                .collect::<Vec<_>>()
                .into_iter()
                .for_each(|p| self.find_guide(p));
            for r in (0..h.realms.len()).filter(|r| h.realms[*r].founded == year) {
                let seat = self.seat(r as u32 + 1).map_or(0, |p| self.faith[p]);
                let parent = h.realms[r].parent as usize;
                self.state[r + 1] = if seat != 0 || parent == 0 { seat } else { self.state[parent] };
            }
            while let Some(b) = births.next_if(|b| b.year <= year) {
                self.begin(b);
            }
            while let Some((i, wish)) = wishes.next_if(|w| w.1.year == year) {
                if let Err(why) = self.grant(*i, wish) {
                    self.out.refused.push((*i, why));
                }
            }
            self.keep_the_bound();
            for p in (0..posts.len()).filter(|p| (year + 7 * *p as u32).is_multiple_of(DECADE)) {
                self.listen(p);
            }
            for r in (1..=h.realms.len()).filter(|r| (year + 3 * *r as u32).is_multiple_of(DECADE)) {
                self.court(r);
            }
            self.split();
            while let Some(e) = events.next_if(|e| e.year == year) {
                self.look_at(e);
            }
            self.scenes();
            self.fade();
            // What changed on the ground.
            for p in 0..posts.len() {
                let f = match self.standing[p] {
                    Some(_) => self.faith[p],
                    None => self.faith.get(self.guide[p]).copied().unwrap_or(0),
                };
                if f != told_faith[p] {
                    told_faith[p] = f;
                    touched.extend(&posts[p].country);
                }
            }
            for &tile in &touched {
                let t = tile as usize;
                let r = self.owner[t];
                let f = if r == 0 || region[t] == usize::MAX { 0 } else { told_faith[region[t]] };
                if (holds[t], believes[t]) == (r, f) {
                    continue;
                }
                let (had, has) = ((holds[t] as usize, believes[t]), (r as usize, f));
                if let Some(x) = weight[had.0].get_mut(had.1) {
                    *x = x.saturating_sub(weigh[t]);
                }
                if weight[has.0].len() <= has.1 {
                    weight[has.0].resize(has.1 + 1, 0);
                }
                weight[has.0][has.1] += weigh[t];
                if believes[t] != f {
                    self.out.belief.push(Change { year, tile, realm: f as u32 });
                }
                (holds[t], believes[t]) = (r, f);
            }
            if year.is_multiple_of(every) {
                for c in &mut self.out.creeds {
                    c.people.resize((year / every) as usize + 1, 0.0);
                }
                while let Some(c) = counts.next_if(|c| c.year == year) {
                    let of = &weight[c.realm as usize];
                    let all = of.iter().sum::<u64>().max(1) as f64;
                    for (f, x) in of.iter().enumerate().skip(1) {
                        if let Some(last) = self.out.creeds[f - 1].people.last_mut() {
                            *last += (c.people * *x as f64 / all).floor();
                        }
                    }
                }
            }
        }
    }

    /// The nearest standing town to an empty place, if one is near.
    fn find_guide(&mut self, p: usize) {
        let near = self.near[p].iter().find(|q| self.standing[**q as usize].is_some());
        self.guide[p] = near.map_or(usize::MAX, |q| *q as usize);
    }

    /// The faith a new town brings with it: its realm's, or a neighbor's.
    fn settled(&mut self, p: usize) {
        let r = self.realm_at(p);
        let state = self.state[r as usize];
        let mut near: Vec<(f64, usize)> = self.posts[p]
            .ways
            .iter()
            .filter(|w| self.standing[w.to].is_some() && self.realm_at(w.to) == r)
            .map(|w| (w.near, self.faith[w.to]))
            .collect();
        near.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let from = near.first().map_or(0, |n| n.1);
        let f = if self.roll(p, 11) < 0.6 && state != 0 { state } else { from };
        if self.lives(f) {
            self.turn(p, f);
        }
    }

    fn at_war(&self, a: u32, b: u32) -> bool {
        self.wars.contains(&(a.min(b), a.max(b)))
    }

    /// Those the author holds to a religion turn to it, a realm's seat first and its other towns within a generation.
    fn keep_the_bound(&mut self) {
        if self.holders.is_empty() {
            return;
        }
        for r in 1..self.state.len() {
            let realm = &self.h.realms[r - 1];
            let there = realm.founded <= self.year && realm.fallen.is_none_or(|f| f > self.year);
            if let Some(f) = self.state_bound(r).filter(|_| there) {
                self.state[r] = f;
            }
        }
        for p in 0..self.posts.len() {
            if self.standing[p].is_none() {
                continue;
            }
            let Some(f) = self.bound(p).filter(|f| *f != self.faith[p]) else { continue };
            if self.must(p) {
                // Whoever kept another there goes elsewhere.
                self.out.creeds.iter_mut().filter(|c| c.home == Some(p)).for_each(|c| c.home = None);
                self.turn(p, f);
            } else if self.roll(p, 12) < 0.05 && !self.is_home(p, f) {
                self.turn(p, f);
            }
        }
    }

    /// Whether a town is held by its own note, or is the seat of a realm that is, and so can be nothing else.
    fn must(&self, p: usize) -> bool {
        let itself = self.holders.iter().any(|h| !h.realm && Some(h.at) == self.standing[p]);
        self.bound(p).is_some() && (itself || self.seat(self.realm_at(p)) == Some(p))
    }

    /// Whether another religion's keepers will not leave a post.
    fn is_home(&self, p: usize, but: usize) -> bool {
        self.out.creeds.iter().enumerate().any(|(i, c)| i + 1 != but && c.home == Some(p) && c.faded.is_none())
    }

    /// A town looks at what its neighbors believe, and may come over to it.
    fn listen(&mut self, p: usize) {
        if self.standing[p].is_none() || self.bound(p) == Some(self.faith[p]) || self.is_home(p, 0) {
            return;
        }
        let (r, own) = (self.realm_at(p), self.faith[p]);
        let state = self.state[r as usize];
        let size = self.size(p);
        let mut pull: Vec<(usize, f64)> = Vec::new();
        for way in &self.posts[p].ways {
            let (q, g) = (way.to, self.faith[way.to]);
            if g == own || g == 0 || self.standing[q].is_none() {
                continue;
            }
            let from = self.realm_at(q);
            let border = match () {
                _ if from == r && r != 0 => 1.7,
                _ if self.at_war(from, r) => 0.12,
                _ if state != 0 && self.state[from as usize] != state => 0.4,
                _ => 0.8,
            };
            let kin = if self.posts[q].people == self.posts[p].people { 1.0 } else { 0.45 };
            let road = if way.road.0 <= self.year && self.year < way.road.1 { 1.8 } else { 0.8 };
            let heard = way.near * border * kin * road * (self.size(q) / size).sqrt().clamp(0.5, 2.0);
            match pull.iter_mut().find(|x| x.0 == g) {
                Some(x) => x.1 += heard,
                None => pull.push((g, heard)),
            }
        }
        if state != 0 && state != own {
            let pressed = if self.pressed[r as usize] > self.year { 6.0 } else { 1.2 };
            match pull.iter_mut().find(|x| x.0 == state) {
                Some(x) => x.1 = 2.2 * x.1 + pressed,
                None => pull.push((state, pressed)),
            }
        }
        // What a town has it keeps, the more so when its ruler has it too.
        let hold = match own {
            0 => 1.0,
            _ if own == state => 0.06,
            _ if self.out.creeds[own - 1].tile == self.posts[p].tile => 0.04,
            _ => 0.16,
        };
        let mut roll = self.roll(p, 13);
        for (g, heard) in pull {
            let c = &self.out.creeds[g - 1];
            let age = f64::from(self.year - c.year);
            let zeal = c.zeal * (0.35 + 1.5 / (1.0 + age / 220.0));
            let against = if state != 0 && state != g { 0.35 } else { 1.0 };
            let come = (1.0 - libm::exp(-0.085 * heard * zeal)) * hold * against;
            if roll < come {
                self.turn(p, g);
                return;
            }
            roll -= come;
        }
        // One of the few left to a dwindling faith lets it go.
        if own != 0 && own != state {
            let c = &self.out.creeds[own - 1];
            let few = c.towns <= 3 && self.year - c.year > 80 && !(c.held && c.towns == 1);
            if few && self.roll(p, 14) < 0.12 + 0.1 * f64::from(self.year - c.year).min(500.0) / 500.0 {
                self.turn(p, state);
            }
        }
    }

    /// The towns of a realm by faith, as (share of its townspeople, faith), the most first; and how many towns.
    fn shares(&self, r: usize) -> (Vec<(f64, usize)>, usize) {
        let mut all: Vec<(f64, usize)> = Vec::new();
        let (mut sum, mut towns) = (0.0, 0);
        for p in (0..self.posts.len()).filter(|p| self.standing[*p].is_some() && self.realm_at(*p) as usize == r) {
            let size = self.size(p).sqrt();
            sum += size;
            towns += 1;
            match all.iter_mut().find(|x| x.1 == self.faith[p]) {
                Some(x) => x.0 += size,
                None => all.push((size, self.faith[p])),
            }
        }
        all.iter_mut().for_each(|x| x.0 /= sum);
        all.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        (all, towns)
    }

    /// A ruler takes up what most of the realm has come to believe, or sometimes before it has.
    fn court(&mut self, r: usize) {
        let realm = &self.h.realms[r - 1];
        if realm.founded >= self.year || realm.fallen.is_some_and(|f| f <= self.year) || self.state_bound(r).is_some() {
            return;
        }
        let (shares, towns) = self.shares(r);
        let own = self.state[r];
        let mine = shares.iter().find(|s| s.1 == own).map_or(0.0, |s| s.0);
        let Some(&(share, f)) = shares.iter().find(|s| s.1 != 0 && s.1 != own) else { return };
        let ready = if own == 0 { 0.7 * share } else { 0.5 * (share - 1.3 * mine).max(0.0) };
        if share > 0.2 && self.roll(r, 15) < ready {
            self.convert(r as u32, f, towns >= 3 || own != 0, None);
        }
    }

    fn convert(&mut self, r: u32, f: usize, tell: bool, wish: Option<usize>) {
        let own = std::mem::replace(&mut self.state[r as usize], f);
        self.pressed[r as usize] = self.year + 60;
        let seat = self.seat(r);
        if let Some(p) = seat.filter(|p| !self.is_home(*p, f) && self.bound(*p).is_none()) {
            self.turn(p, f);
        }
        let tile = seat.map_or(NONE, |p| self.posts[p].tile);
        if tell || wish.is_some() {
            let count = 3 + (9.0 * self.roll(r as usize, 16)) as usize;
            self.scene(Happening::Conversion, Telling::Converted, r, tile, f, own, String::new(), count, wish);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn scene(
        &mut self,
        kind: Happening,
        phrases: Telling,
        realm: u32,
        tile: u32,
        faith: usize,
        from: usize,
        more: String,
        count: usize,
        wish: Option<usize>,
    ) {
        let year = self.year;
        self.out.scenes.push(Scene { year, kind, realm, them: 0, tile, phrases, faith, from, more, count, wish });
    }

    // ---- beginnings and ends ----

    /// The standing post nearest a tile, on its own land if any is.
    fn post_near(&self, tile: u32, free: impl Fn(usize) -> bool) -> Option<usize> {
        let key = |p: &usize| {
            let t = self.posts[*p].tile as usize;
            (self.w.land[t] != self.w.land[tile as usize], self.w.grid.distance(t, tile as usize), *p)
        };
        (0..self.posts.len()).filter(|p| self.standing[*p].is_some() && free(*p)).min_by_key(key)
    }

    /// A place for one that says only when: where something just happened, or far from the holy place of the one it leaves.
    fn place(&self, parent: usize) -> Option<u32> {
        let standing = || (0..self.posts.len()).filter(|p| self.standing[*p].is_some() && !self.is_home(*p, 0));
        if parent != 0 {
            let holy = self.out.creeds[parent - 1].tile as usize;
            let of = standing().filter(|p| self.faith[*p] == parent && self.posts[*p].tile as usize != holy);
            let far = |p: &usize| (self.w.grid.distance(self.posts[*p].tile as usize, holy), std::cmp::Reverse(*p));
            if let Some(p) = of.max_by_key(far) {
                return Some(self.posts[p].tile);
            }
        }
        let holy = |t: u32| self.out.creeds.iter().any(|c| c.tile == t);
        let lately = self.sparks.iter().filter(|s| s.year <= self.year && s.year + 25 > self.year && !holy(s.tile));
        let there = |s: &&Spark| self.post_on(s.tile).is_some();
        let score = |s: &Spark| s.weight * (0.4 + chance_of(self.seed, s.tile, s.year, 5));
        let best = lately.filter(there).max_by(|a, b| score(a).total_cmp(&score(b)));
        let largest = || standing().max_by(|a, b| self.size(*a).total_cmp(&self.size(*b)).then(b.cmp(a)));
        best.map(|s| s.tile).or_else(|| largest().map(|p| self.posts[p].tile))
    }

    fn begin(&mut self, b: &Birth) {
        let parent = b.parent.as_ref().and_then(|name| self.called(name)).unwrap_or(0);
        let Some(tile) = b.tile.or_else(|| self.place(parent)) else {
            // Nobody is settled anywhere yet, so the best the land offers will have to do.
            let first = self.h.settlements.iter().min_by_key(|s| s.founded).map(|s| s.tile);
            return self.begin(&Birth { tile: first, ..b.clone() });
        };
        let why = if parent == 0 { Telling::Began } else { Telling::Split };
        self.found(b, tile, parent, why, 0);
    }

    fn found(&mut self, b: &Birth, tile: u32, parent: usize, why: Telling, them: u32) -> usize {
        let year = self.year;
        let kin = parent.checked_sub(1).map(|p| self.out.creeds[p].clone());
        let caster = Caster { w: self.w, h: self.h, seed: self.seed, sparks: self.sparks };
        // Not like those that begin by themselves, nor like any that came of the same one.
        let mut near = self.cast.0.to_vec();
        let root = |mut f: usize| {
            while self.out.creeds[f - 1].parent != 0 {
                f = self.out.creeds[f - 1].parent;
            }
            f
        };
        if parent != 0 {
            let all = 1..=self.out.creeds.len();
            near.extend(all.filter(|f| root(*f) == root(parent)).map(|f| self.out.creeds[f - 1].made.clone()));
        }
        let names = Names { taken: &self.used, near: &near, gods: &self.cast.1 };
        let Who { made, founder, god, theme, more, says, zeal, count } =
            caster.who(b, tile, year, kin.as_ref(), &names);
        self.used.insert(made.to_lowercase());
        let zeal = if b.held || b.own { zeal.max(0.8) } else { zeal };
        let referred = self.parents.contains(&self.namer.told(&made).to_lowercase())
            || self.parents.contains(&made.to_lowercase());
        let held = b.held || referred;
        let realm = self.owner[tile as usize];
        self.out.creeds.push(Creed {
            made,
            theirs: b.theirs,
            year,
            tile,
            founder,
            god,
            parent,
            faded: None,
            fades: b.faded,
            held,
            zeal,
            theme,
            more: more.clone(),
            realm,
            says,
            towns: 0,
            most: 0,
            home: None,
            people: Vec::new(),
            scenes: 0,
            talked: year,
        });
        let f = self.out.creeds.len();
        let kind = if parent == 0 { Happening::Revelation } else { Happening::Schism };
        self.scene(kind, why, realm, tile, f, parent, more, count, b.wish);
        if let Some(s) = self.out.scenes.last_mut() {
            s.them = them;
        }
        self.gather(f);
        f
    }

    /// Its first town: the one at its holy place, or the nearest that is free.
    fn gather(&mut self, f: usize) {
        let (tile, held) = (self.out.creeds[f - 1].tile, self.out.creeds[f - 1].held);
        let free = |p: usize| !self.is_home(p, f) && (self.bound(p) == Some(f) || !self.must(p));
        if let Some(p) = self.post_near(tile, free) {
            self.turn(p, f);
            self.out.creeds[f - 1].home = held.then_some(p);
        }
    }

    /// A religion breaks in two: in a realm that has lately broken away, or at a far end that seldom hears from its holy
    /// place. How often, when and at which town are in its own dice from the start, for as long as it holds the town.
    fn split(&mut self) {
        for f in 1..=self.out.creeds.len() {
            let c = &self.out.creeds[f - 1];
            let (old, holy) = (self.year - c.year, c.tile);
            let dice = |a: u32, part: u32| chance_of(self.seed ^ holy.wrapping_mul(0x9e37_79b1), a, c.year, part);
            // What broke away seldom breaks again.
            let nature = dice(0, 25) - if c.parent == 0 { 0.0 } else { 0.4 };
            let most = [0.12, 0.55].iter().filter(|x| nature > **x).count();
            let due = |k: usize| 90 + 110 * k as u32 + (260.0 * dice(k as u32, 22)) as u32;
            let branches = self.out.creeds.iter().filter(|c| c.parent == f).count();
            // It waits a few generations for enough towns, and then the moment is gone.
            let now = |k: usize| k < most && (due(k)..due(k) + 120).contains(&old);
            if c.towns < SPLITS_AT || c.faded.is_some() || !now(branches) {
                continue;
            }
            let lately = |r: u32| {
                let realm = &self.h.realms[r as usize - 1];
                realm.parent != 0 && realm.founded + 50 > self.year && self.state[r as usize] == f
            };
            let taken = |t: u32| self.out.creeds.iter().any(|c| c.tile == t);
            let mut best: Option<(f64, usize, bool)> = None;
            for p in (0..self.posts.len()).filter(|p| self.standing[*p].is_some() && self.faith[*p] == f) {
                let (tile, r) = (self.posts[p].tile, self.realm_at(p));
                let far = self.w.grid.distance(tile as usize, holy as usize);
                let free = r != 0 && r != self.owner[holy as usize] && lately(r) && self.seat(r) == Some(p);
                let apart = r != self.owner[holy as usize] && far >= 14;
                if !(free || apart) || taken(tile) || self.is_home(p, 0) || self.bound(p).is_some() {
                    continue;
                }
                let rank = dice(tile, 24) * if free { 1.6 } else { 0.5 + far.min(40) as f64 / 40.0 };
                if best.is_none_or(|b| rank > b.0) {
                    best = Some((rank, p, free));
                }
            }
            if let Some((_, p, free)) = best {
                let them = if free { self.h.realms[self.realm_at(p) as usize - 1].parent } else { 0 };
                let why = if free { Telling::SplitByBorder } else { Telling::SplitByDistance };
                self.break_off(&Birth { year: self.year, ..Birth::default() }, p, f, why, them);
            }
        }
    }

    /// A new religion leaves an old one at a post, taking with it what is near and under the same rule.
    fn break_off(&mut self, b: &Birth, p: usize, from: usize, why: Telling, them: u32) -> usize {
        let f = self.found(b, self.posts[p].tile, from, why, them);
        self.turn(p, f);
        let r = self.realm_at(p);
        let border = why == Telling::SplitByBorder;
        let mut edge = vec![p];
        for _ in 0..if border { 6 } else { 2 } {
            let near: Vec<usize> = edge.iter().flat_map(|p| self.posts[*p].ways.iter().map(|w| w.to)).collect();
            edge.clear();
            for q in near {
                let same_side = self.realm_at(q) == r && self.faith[q] == from && self.standing[q].is_some();
                let kin = self.posts[q].people == self.posts[p].people;
                let come = if border {
                    0.8
                } else if kin {
                    0.6
                } else {
                    0.25
                };
                if same_side && self.roll(q, 23) < come && !self.is_home(q, f) && self.bound(q).is_none() {
                    self.turn(q, f);
                    edge.push(q);
                }
            }
        }
        if r != 0 && self.state[r as usize] == from && self.seat(r) == Some(p) {
            (self.state[r as usize], self.pressed[r as usize]) = (f, self.year + 60);
        }
        f
    }

    /// Ends each religion nobody keeps any longer, or whose year the author has written.
    fn fade(&mut self) {
        for f in 1..=self.out.creeds.len() {
            let (year, c) = (self.year, &self.out.creeds[f - 1]);
            if c.faded.is_some() {
                continue;
            }
            if c.fades == Some(year) {
                let (state, posts) = (&self.state, 0..self.posts.len());
                let all: Vec<(usize, usize)> = posts
                    .filter(|p| self.faith[*p] == f)
                    .map(|p| {
                        let own = state[self.realm_at(p) as usize];
                        let ways = self.posts[p].ways.iter().map(|w| self.faith[w.to]);
                        (p, std::iter::once(own).chain(ways).find(|g| *g != f && self.lives(*g)).unwrap_or(0))
                    })
                    .collect();
                let last = all.first().map_or(c.tile, |p| self.posts[p.0].tile);
                all.into_iter().for_each(|(p, g)| self.turn(p, g));
                self.end(f, last);
            } else if c.towns == 0 {
                if c.held || c.home.is_some() {
                    // Its last town is gone, or none had been built: whoever keeps it moves to the next.
                    self.gather(f);
                } else {
                    self.end(f, c.tile);
                }
            }
        }
    }

    fn end(&mut self, f: usize, tile: u32) {
        let c = &mut self.out.creeds[f - 1];
        (c.faded, c.home) = (Some(self.year), None);
        let tell = c.most >= 3 || c.held || c.fades.is_some();
        for s in self.state.iter_mut().filter(|s| **s == f) {
            *s = 0;
        }
        if tell {
            let realm = self.owner[tile as usize];
            self.scene(Happening::Note, Telling::Faded, realm, tile, f, 0, String::new(), 3, None);
        }
    }

    // ---- what happens to them ----

    /// The wars being fought, and holy houses in towns that fell.
    fn look_at(&mut self, e: &Event) {
        let pair = (e.realm.min(e.other), e.realm.max(e.other));
        match e.kind {
            Happening::War => self.wars.push(pair),
            Happening::Peace | Happening::Union | Happening::Conquest => self.wars.retain(|w| *w != pair),
            Happening::Collapse => self.wars.retain(|w| w.0 != e.realm && w.1 != e.realm),
            _ => {}
        }
        let taken = matches!(e.kind, Happening::Siege | Happening::Conquest) && e.realm != 0 && e.tile != NONE;
        if !taken || self.owner[e.tile as usize] != e.realm {
            return;
        }
        let Some(p) = self.post_on(e.tile) else { return };
        let (f, theirs) = (self.faith[p], self.state[e.realm as usize]);
        if f == 0 || f == theirs || !self.lives(f) || self.out.creeds[f - 1].year == self.year {
            return;
        }
        let c = &mut self.out.creeds[f - 1];
        if c.tile == e.tile && c.scenes & 4 == 0 && c.towns >= 4 {
            c.scenes |= 4;
            c.talked = self.year;
            self.scene(Happening::Note, Telling::HolyLost, e.realm, e.tile, f, 0, String::new(), 3, None);
        } else if c.talked + 50 < self.year && self.roll(p, 31) < 0.6 {
            self.out.creeds[f - 1].talked = self.year;
            self.scene(Happening::Note, Telling::Burned, e.realm, e.tile, f, 0, String::new(), 3, None);
        }
    }

    /// What is worth telling of a religion between its beginning and its end, now and then.
    fn scenes(&mut self) {
        for f in 1..=self.out.creeds.len() {
            let c = &self.out.creeds[f - 1];
            let old = self.year - c.year;
            if c.faded.is_some() || c.towns == 0 {
                continue;
            }
            let (tile, theme) = (c.tile, &THEMES[c.theme]);
            let realm = self.owner[tile as usize];
            let lives = 14 + (26.0 * chance_of(self.seed, tile, c.year, 32)) as u32;
            let there = self.post_on(tile).is_some();
            let mut said = 0;
            if c.scenes & 1 == 0 && old == lives && there && chance_of(self.seed, tile, c.year, 33) < 0.6 {
                said = 1;
                let count = 3 + (9.0 * chance_of(self.seed, c.tile ^ (c.year << 16), self.year, 34)) as usize;
                self.scene(Happening::Note, Telling::Death, realm, tile, f, 0, theme.grave.to_string(), count, None);
            } else if c.scenes & 2 == 0
                && old > 50
                && c.towns >= 6
                && there
                && chance_of(self.seed, c.tile ^ (c.year << 16), self.year, 35) < 0.02
            {
                let far = |p: usize| self.w.grid.distance(self.posts[p].tile as usize, tile as usize);
                let of = (0..self.posts.len()).filter(|p| self.standing[*p].is_some() && self.faith[*p] == f);
                let end = of.max_by_key(|p| (far(*p), std::cmp::Reverse(*p)));
                if let Some((p, town)) = end.and_then(|p| Some((p, self.town(p)?))) {
                    said = 2;
                    let days = (far(p) as f64 * self.w.tile_km * 1.25 / 25.0 + 0.5).max(2.0) as usize;
                    self.scene(Happening::Note, Telling::Pilgrims, realm, tile, f, 0, town.name.clone(), days, None);
                }
            } else if c.scenes & 8 == 0
                && old > 110
                && c.towns >= 12
                && chance_of(self.seed, c.tile ^ (c.year << 16), self.year, 36) < 0.008
            {
                said = 8;
                let of = (0..self.posts.len()).filter(|p| self.standing[*p].is_some() && self.faith[*p] == f);
                let at = of.max_by(|a, b| self.size(*a).total_cmp(&self.size(*b)).then(b.cmp(a)));
                let at = at.map_or(tile, |p| self.posts[p].tile);
                let more = theme.forbid[c.says[2]].1.to_string();
                let (realm, count) = (self.owner[at as usize], c.towns);
                self.scene(Happening::Note, Telling::Council, realm, at, f, 0, more, count, None);
            }
            if said != 0 {
                let c = &mut self.out.creeds[f - 1];
                c.scenes |= said;
                c.talked = self.year;
            }
        }
    }

    // ---- the author's wishes ----

    /// The realm a wish names, standing this year.
    fn wished_realm(&self, name: &str) -> Result<u32, String> {
        let of = |r: &&Realm| same(&r.name, name) && r.founded <= self.year;
        let mut all = self.h.realms.iter().enumerate().filter(|r| of(&r.1));
        let stands = |r: &Realm| r.fallen.is_none_or(|f| f > self.year);
        let last = all.clone().next_back();
        if let Some((r, _)) = all.find(|r| stands(r.1)) {
            return Ok(r as u32 + 1);
        }
        let year = self.year;
        Err(match last {
            Some((_, r)) => {
                format!("{} fell in {}, so nothing can change in it in {year}.", r.name, r.fallen.unwrap_or(year))
            }
            None => match self.h.realms.iter().find(|r| same(&r.name, name)) {
                Some(r) => {
                    format!("{} wasn't founded until {}, so nothing can change in it in {year}.", r.name, r.founded)
                }
                None => {
                    let mean = did_you_mean(name, self.h.realms.iter().map(|r| r.name.as_str()));
                    format!("No realm called {} stood in {year}.{mean}", name.trim())
                }
            },
        })
    }

    /// The post a wish names by its tile or its town; none where it names no town there ever was.
    fn wished_post(&self, wish: &Wish) -> Result<Option<usize>, String> {
        let year = self.year;
        if let Some(t) = wish.tile {
            if t as usize >= self.w.grid.len() {
                return Err(format!("Tile {} is off the map.", u64::from(t) + 1));
            }
            let at = self.post_on(t);
            let (col, row) = self.w.grid.at(t as usize);
            return at
                .map(Some)
                .ok_or_else(|| format!("No settlement stood at column {}, row {} in {year}.", col + 1, row + 1));
        }
        let named = |i: usize| same(&self.h.settlements[i].name, &wish.other);
        if let Some(p) = (0..self.posts.len()).find(|p| self.standing[*p].is_some_and(named)) {
            return Ok(Some(p));
        }
        match self.h.settlements.iter().rfind(|s| same(&s.name, &wish.other)) {
            Some(s) if s.founded > year => {
                Err(format!("{} wasn't founded until {}, so no faith can begin there in {year}.", s.name, s.founded))
            }
            Some(s) => Err(format!(
                "{} was abandoned in {}, so no faith can begin there in {year}.",
                s.name,
                s.abandoned.unwrap_or(year)
            )),
            None => Ok(None),
        }
    }

    /// The name a wish gives a religion, where a word of it is nobody's: not a slip in a name that is known.
    fn wished_name(&self, name: &str) -> Result<Option<String>, String> {
        let name = name.trim();
        if name.is_empty() {
            return Ok(None);
        }
        let known =
            self.h.realms.iter().map(|r| r.name.as_str()).chain(self.h.settlements.iter().map(|s| s.name.as_str()));
        let mean = did_you_mean(name, known);
        if !mean.is_empty() {
            return Err(format!("There was no {name} in {}.{mean}", self.year));
        }
        match self.called(name) {
            Some(f) => Err(format!("{name} had begun already, in {}.", self.out.creeds[f - 1].year)),
            None => Ok(Some(name.to_string())),
        }
    }

    fn grant(&mut self, i: usize, wish: &Wish) -> Result<(), String> {
        let year = self.year;
        let none = |s: &str| s.trim().is_empty();
        match wish.kind {
            Some(Happening::Revelation) => {
                let at = self.wished_post(wish)?;
                let realm = if none(&wish.realm) { None } else { Some(self.wished_realm(&wish.realm)) };
                // A word that is nobody's is what the religion is called.
                let spare = match (&realm, at) {
                    (Some(Err(why)), _) => match self.wished_name(&wish.realm) {
                        Ok(name) if !self.h.realms.iter().any(|r| same(&r.name, &wish.realm)) => name,
                        _ => return Err(why.clone()),
                    },
                    (_, None) => self.wished_name(&wish.other)?,
                    _ => None,
                };
                let seat = realm.and_then(Result::ok).and_then(|r| self.seat(r));
                let tile = at.or(seat).map(|p| self.posts[p].tile);
                let tile =
                    tile.or_else(|| self.place(0)).ok_or_else(|| format!("Nobody was settled anywhere in {year}."))?;
                if let Some(c) = self.out.creeds.iter().find(|c| c.tile == tile && c.year == year) {
                    return Err(format!(
                        "{} began there that very year.",
                        capital(&with_the(&self.namer.told(&c.made), true))
                    ));
                }
                self.found(
                    &Birth {
                        year,
                        theirs: spare.is_some(),
                        made: spare,
                        wish: Some(i),
                        held: true,
                        ..Birth::default()
                    },
                    tile,
                    0,
                    Telling::Began,
                    0,
                );
            }
            Some(Happening::Schism) => {
                if none(&wish.realm) {
                    return Err("Name the realm whose faith is to break in two.".into());
                }
                let r = self.wished_realm(&wish.realm)?;
                let at = self.wished_post(wish)?;
                let made = if at.is_none() { self.wished_name(&wish.other)? } else { None };
                let land = &self.h.realms[r as usize - 1].name;
                let p = at.or_else(|| self.seat(r)).ok_or_else(|| format!("{land} had no settlement in {year}."))?;
                let f = Some(self.state[r as usize]).filter(|f| self.lives(*f)).unwrap_or(self.faith[p]);
                if !self.lives(f) {
                    return Err(format!("{land} held to no religion in {year}, so there was none to break in two."));
                }
                if self.out.creeds[f - 1].year == year {
                    return Err(format!(
                        "{} only began in {year}.",
                        capital(&with_the(&told_in(&self.namer, &self.out.creeds, f), true))
                    ));
                }
                if let Some(g) = self.bound(p) {
                    let town = self.town(p).map_or("", |s| s.name.as_str());
                    let name = with_the(&told_in(&self.namer, &self.out.creeds, g), true);
                    return Err(format!("{town} is written to hold to {name}, so it can't leave it in {year}."));
                }
                let p = if self.is_home(p, 0) {
                    let of = |q: &usize| self.standing[*q].is_some() && self.realm_at(*q) == r && !self.is_home(*q, 0);
                    (0..self.posts.len())
                        .find(of)
                        .ok_or_else(|| format!("{land} had no other settlement for it to break away at in {year}."))?
                } else {
                    p
                };
                let b = Birth { year, theirs: made.is_some(), made, wish: Some(i), held: true, ..Birth::default() };
                self.break_off(&b, p, f, Telling::Split, 0);
            }
            Some(Happening::Conversion) => {
                if none(&wish.realm) {
                    return Err("Name the realm that is to take up another religion.".into());
                }
                let r = self.wished_realm(&wish.realm)?;
                if none(&wish.other) {
                    return Err(format!("Name the religion {} is to take up.", wish.realm.trim()));
                }
                let name = wish.other.trim();
                let Some(f) = self.called(name) else {
                    let known: Vec<String> = self.out.creeds.iter().map(|c| self.namer.told(&c.made)).collect();
                    let mean = did_you_mean(name, known.iter().map(String::as_str));
                    return Err(format!("No religion called {name} was known in {year}.{mean}"));
                };
                let the = with_the(&told_in(&self.namer, &self.out.creeds, f), true);
                let land = self.h.realms[r as usize - 1].name.clone();
                if let Some(faded) = self.out.creeds[f - 1].faded {
                    return Err(format!("Nobody kept {the} after {faded}, so {land} can't take it up in {year}."));
                }
                if self.state[r as usize] == f {
                    return Err(format!("{land} held to {the} already in {year}."));
                }
                if let Some(g) = self.state_bound(r as usize) {
                    let other = with_the(&told_in(&self.namer, &self.out.creeds, g), true);
                    return Err(format!("{land} is written to hold to {other}, so it can't take up {the}."));
                }
                self.convert(r, f, true, Some(i));
            }
            _ => {}
        }
        Ok(())
    }
}

// ---- names said and texts told ----

/// A religion's name inside a sentence: "the Salt Vigil", but "Orvanism" as it is.
fn with_the(name: &str, made: bool) -> String {
    let lower = name.to_lowercase();
    if let Some(rest) = lower.starts_with("the ").then(|| &name[4..]) {
        return format!("the {rest}");
    }
    let mut words = lower.split(' ');
    let (many, last) = (words.clone().count() > 1, words.next_back().unwrap_or(""));
    let common = SAID_WITH_THE.contains(&last) || ORDERS.iter().any(|o| o.eq_ignore_ascii_case(last));
    if made || lower.contains(" of ") || (many && common) {
        format!("the {name}")
    } else {
        name.to_string()
    }
}

/// Whether a name as it is said is of many: "the Children of Orvane".
fn is_many(name: &str) -> bool {
    let head = name.split(" of ").next().unwrap_or(name).to_lowercase();
    let several = head.contains(' ') || name.contains(" of ");
    let ends = |e: &str| head.ends_with(e);
    ends("children")
        || ends("brethren")
        || ends("people")
        || (several && ends("s") && !["ss", "us", "is"].iter().any(|e| ends(e)))
}

fn capital(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map_or(String::new(), |c| c.to_uppercase().chain(chars).collect())
}

/// The name of whoever keeps the place of a missing one.
fn or<'a>(name: &'a str, other: &'a str) -> &'a str {
    if name.is_empty() {
        other
    } else {
        name
    }
}

struct Teller<'a> {
    w: &'a World,
    h: &'a History,
    creeds: &'a [Creed],
    /// As they are said inside a sentence.
    names: Vec<String>,
}

impl Teller<'_> {
    fn town(&self, tile: u32, year: u32) -> &str {
        let there = |s: &&Settlement| s.tile == tile && s.founded <= year;
        let near = || {
            let far = |s: &&Settlement| self.w.grid.distance(s.tile as usize, tile as usize);
            self.h.settlements.iter().filter(|s| s.founded <= year).min_by_key(far)
        };
        let at = self.h.settlements.iter().rev().find(there);
        at.or_else(|| if tile == NONE { None } else { near() }).or(self.h.settlements.first()).map_or("", |s| &s.name)
    }

    fn realm(&self, r: u32) -> &str {
        self.h.realms.get((r as usize).wrapping_sub(1)).map_or("that country", |r| &r.name)
    }

    /// Fills a phrase about a religion, and about the one it left or was taken up `from`, 0 for the one it broke from.
    fn say(&self, f: usize, from: usize, phrase: &str, what_of: impl Fn(&str) -> Option<String>) -> String {
        let c = &self.creeds[f - 1];
        let t = c.tile as usize;
        let good = goods::best(self.w, t).unwrap_or("copper").to_lowercase();
        let rivers = std::iter::once(t).chain(self.w.grid.around(t)).map(|t| self.w.river[t] as usize);
        let river =
            rivers.filter(|r| *r != 0).find_map(|r| self.w.rivers.get(r - 1)).map_or("river", |r| r.name.as_str());
        let parent = c.parent.checked_sub(1);
        let count = names_of_numbers(3 + (9.0 * chance_of(self.w.seed, c.tile, c.year, 41)) as usize);
        let mut out = String::new();
        for piece in phrase.split('{') {
            let Some((what, rest)) = piece.split_once('}') else {
                out.push_str(piece);
                continue;
            };
            if let Some((about, (one, many))) = what.split_once(':').and_then(|w| Some((w.0, w.1.split_once('|')?))) {
                let of = if about == "is" { Some(f - 1) } else { from.checked_sub(1).or(parent) };
                out.push_str(if of.is_some_and(|f| is_many(&self.names[f])) { many } else { one });
                out.push_str(rest);
                continue;
            }
            let word = what_of(what).unwrap_or_else(|| match what {
                "town" => self.town(c.tile, c.year).to_string(),
                "year" => c.year.to_string(),
                "founder" => c.founder.clone(),
                "god" => c.god.clone(),
                "the" => self.names[f - 1].clone(),
                "us" => self.realm(c.realm).to_string(),
                "river" => river.to_string(),
                "good" => good.clone(),
                "count" => count.clone(),
                "parent" => parent.map_or(String::new(), |p| self.names[p].clone()),
                "elder" => parent.map_or(String::new(), |p| self.creeds[p].founder.clone()),
                "holy" => {
                    parent.map_or(String::new(), |p| self.town(self.creeds[p].tile, self.creeds[p].year).to_string())
                }
                _ => or(&c.more, "the old town").to_string(),
            });
            // What stands first in a sentence, or after one that is quoted, begins it.
            let first = out.is_empty() || out.ends_with(". ") || out.ends_with(".\" ");
            out.push_str(&if first { capital(&word) } else { word });
            out.push_str(rest);
        }
        out
    }

    /// What it asks of people and what sets it apart, a sentence or two each.
    fn creed(&self, f: usize) -> Vec<String> {
        let c = &self.creeds[f - 1];
        let t = &THEMES[c.theme];
        let say = |phrase: &str| self.say(f, 0, phrase, |_| None);
        let (duty, forbid, day) = (say(t.duty[c.says[1]].0), say(t.forbid[c.says[2]].0), say(t.day[c.says[3]]));
        let Some(p) = c.parent.checked_sub(1) else {
            return vec![say(t.sacred[c.says[0]]), duty, forbid, day];
        };
        let was = &self.creeds[p];
        let theirs = &THEMES[was.theme];
        // What they fell out over is a rule of the other's that they don't keep.
        let rule = if chance_of(self.w.seed, c.tile, c.year, 42) < 0.5 {
            &theirs.duty[was.says[1]]
        } else {
            &theirs.forbid[was.says[2]]
        };
        let at = (chance_of(self.w.seed, c.tile, c.year, 43) * QUARREL.len() as f64) as usize;
        let quarrel = self.say(f, 0, QUARREL[at], |what| (what == "more").then(|| rule.1.to_string()));
        let kept = if chance_of(self.w.seed, c.tile, c.year, 44) < 0.5 { duty } else { day };
        vec![say(SACRED_AGAIN[c.says[0] % SACRED_AGAIN.len()]), kept, forbid, quarrel]
    }

    fn event(&self, s: &Scene, words: &mut Words) -> Event {
        let c = &self.creeds[s.faith - 1];
        let lord = self.h.realms.get((s.realm as usize).wrapping_sub(1)).and_then(|r| rulers::at(&r.rulers, s.year));
        let lord = lord.map(|l| rulers::short(&l.name)).unwrap_or_default();
        let own = |p: &&&'static str| {
            (s.realm != 0 || !(p.contains("{us}") || p.contains("{lord}")))
                && (!lord.is_empty() || !p.contains("{lord}"))
        };
        let of: &[&'static str] = match s.phrases {
            Telling::Began if words.chance(0.65) => &[THEMES[c.theme].began],
            Telling::Began => &REVELATION,
            Telling::SplitByBorder => &SPLIT_BY_BORDER,
            Telling::SplitByDistance => &SPLIT_BY_DISTANCE,
            Telling::Split => &SPLIT,
            Telling::Converted if s.from != 0 => &CONVERSION_FROM,
            Telling::Converted => &CONVERSION,
            Telling::Burned => &BURNED,
            Telling::Pilgrims => &PILGRIMAGE,
            Telling::Council => &COUNCIL,
            Telling::HolyLost => &HOLY_LOST,
            Telling::Death => &DEATH,
            Telling::Faded => &FADED,
        };
        let can: Vec<&'static str> = of.iter().filter(own).copied().collect();
        let phrase = words.pick(if can.is_empty() { of } else { &can });
        let parent = c.parent.checked_sub(1).map(|p| &self.creeds[p]);
        let count = names_of_numbers(s.count);
        let more = match (s.phrases, parent) {
            (Telling::Split | Telling::SplitByBorder | Telling::SplitByDistance, Some(p)) => {
                THEMES[p.theme].forbid[p.says[2]].1.to_string()
            }
            (Telling::Death, _) => self.say(s.faith, 0, &s.more, |w| (w == "count").then(|| count.clone())),
            _ => s.more.clone(),
        };
        let text = self.say(s.faith, s.from, phrase, |what| {
            Some(match what {
                "town" if s.phrases != Telling::Began || s.tile != c.tile => self.town(s.tile, s.year).to_string(),
                "us" => self.realm(s.realm).to_string(),
                "them" => self.realm(s.them).to_string(),
                "lord" => lord.clone(),
                "count" => count.clone(),
                "parent" if s.from != 0 => self.names[s.from - 1].clone(),
                "more" => or(&more, "the old town").to_string(),
                _ => return None,
            })
        });
        Event { year: s.year, kind: s.kind, realm: s.realm, other: 0, tile: s.tile, text, own: false }
    }
}

fn names_of_numbers(n: usize) -> String {
    const WORDS: [&str; 13] =
        ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
    WORDS.get(n).map_or_else(|| n.to_string(), |w| (*w).to_string())
}

// ---- the author's hand ----

/// Whether a religion is all that was written of it.
fn stands(pin: &FaithPin, c: &Creed, told: &Told, namer: &Namer, near: Option<u32>) -> bool {
    let parent = c.parent.checked_sub(1).map(|p| &told.creeds[p].made);
    let of = |name: &String| parent.is_some_and(|p| same(p, name) || same(&namer.told(p), name));
    pin.year.is_none_or(|y| y == c.year)
        && pin.faded.is_none_or(|y| Some(y) == c.faded)
        && pin.tile.or(near).is_none_or(|t| t == c.tile)
        && pin.founder.as_ref().is_none_or(|n| *n == c.founder)
        && pin.god.as_ref().is_none_or(|n| *n == c.god)
        && pin.parent.as_ref().is_none_or(of)
}

struct Maker<'a> {
    w: &'a World,
    h: &'a History,
    seed: u32,
    posts: Vec<Post>,
    near: Vec<Vec<u32>>,
    post_at: Vec<usize>,
    sparks: Vec<Spark>,
    /// Those that begin by themselves, and those something the author wrote founds.
    natural: Vec<Birth>,
    written: Vec<Birth>,
    cast: (Vec<String>, Vec<String>),
    /// All there were before any pin, by the name each was made with, its place and its year.
    plain: Vec<(String, u32, u32)>,
    names: Renames,
    holders: Vec<Holder>,
    wishes: Vec<(usize, Wish)>,
}

impl Maker<'_> {
    fn namer(&self) -> Namer {
        Namer::new(self.seed, "faiths").renaming(&self.names)
    }

    fn tell(&self, births: &[Birth]) -> Told {
        let n = self.posts.len();
        let parents = births.iter().filter_map(|b| b.parent.as_ref()).chain(self.holders.iter().map(|h| &h.of));
        let mut tale = Tale {
            w: self.w,
            h: self.h,
            seed: self.seed,
            posts: &self.posts,
            near: &self.near,
            sparks: &self.sparks,
            post_at: &self.post_at,
            namer: self.namer(),
            holders: &self.holders,
            wishes: &self.wishes,
            year: 0,
            faith: vec![0; n],
            since: vec![0; n],
            standing: vec![None; n],
            guide: vec![usize::MAX; n],
            owner: vec![0; self.w.grid.len()],
            state: vec![0; self.h.realms.len() + 1],
            pressed: vec![0; self.h.realms.len() + 1],
            wars: Vec::new(),
            parents: parents.map(|p| p.trim().to_lowercase()).collect(),
            used: births.iter().filter_map(|b| b.made.as_ref()).chain(&self.cast.0).map(|m| m.to_lowercase()).collect(),
            cast: &self.cast,
            out: Told::default(),
        };
        tale.live(births, self.h.census_every.max(1));
        tale.out
    }

    /// The tile a pin puts its holy place at, and why if it can't.
    fn holy(&self, pin: &FaithPin) -> Result<Option<u32>, String> {
        let (w, name) = (self.w, &pin.name);
        if let Some(t) = pin.tile {
            let n = w.grid.len();
            if t as usize >= n {
                return Err(format!("Tile {}, where {name} is written to begin, is off the map.", u64::from(t) + 1));
            }
            let dry = (0..n).filter(|x| !w.is_water(*x) && w.grid.distance(*x, t as usize) <= NEAR);
            let best = dry.min_by_key(|x| (w.grid.distance(*x, t as usize), *x));
            let (col, row) = w.grid.at(t as usize);
            return best.map(|t| Some(t as u32)).ok_or_else(|| {
                format!("There is no land near column {}, row {}, where {name} is written to begin.", col + 1, row + 1)
            });
        }
        let Some(near) = &pin.near else { return Ok(None) };
        let year = pin.year.unwrap_or(self.h.years);
        let mut towns = self.h.settlements.iter().filter(|s| same(&s.name, near));
        let town = towns.clone().rfind(|s| s.founded <= year).or_else(|| towns.next()).map(|s| s.tile);
        let realm = || self.h.realms.iter().find(|r| same(&r.name, near)).map(|r| r.seats[0].1);
        match town.or_else(realm) {
            Some(t) => Ok(Some(t)),
            None => {
                let known = self
                    .h
                    .settlements
                    .iter()
                    .map(|s| s.name.as_str())
                    .chain(self.h.realms.iter().map(|r| r.name.as_str()));
                Err(format!(
                    "{name} is written to begin at {near}, and there is no {near}.{}",
                    did_you_mean(near, known)
                ))
            }
        }
    }

    /// The history of religions with these pins in it, from one told without them. What can't be is told of and taken off
    /// the pin, so that the rest of it holds.
    fn with_pins(&self, pins: &mut Vec<FaithPin>, was: Told, unheard: &mut Vec<(String, String)>) -> Told {
        let namer = self.namer();
        let years = self.h.years;
        let find = |pin: &FaithPin| {
            let made = pin.made.as_deref().unwrap_or(&pin.name);
            let is = |c: &Creed| same(&c.made, made) || (pin.made.is_none() && same(&namer.told(&c.made), &pin.name));
            // One named after a town is made with another name once the town has one.
            let there = |c: &Creed| pin.made.is_some() && (pin.tile, pin.year) == (Some(c.tile), Some(c.year));
            was.creeds.iter().position(is).or_else(|| was.creeds.iter().position(there))
        };
        let mut births: Vec<Birth> = Vec::new();
        let mut all_stand = true;
        let mut bound: Vec<usize> = Vec::new();
        for pin in std::mem::take(pins) {
            let mut pin = pin;
            let name = &pin.name.clone();
            let mut no = |why: String| unheard.push((name.clone(), why));
            let here = find(&pin);
            let holy = self.holy(&pin).unwrap_or_else(|why| {
                no(why);
                (pin.tile, pin.near) = (None, None);
                None
            });
            pin.faded = pin.faded.filter(|y| *y <= years);
            if let Some(c) = here.map(|i| &was.creeds[i]) {
                bound.extend(here);
                // Dry land beside water the pin names is where it is.
                let as_put = FaithPin { tile: holy.filter(|_| pin.tile.is_some()), ..pin.clone() };
                let made = pin.made.as_ref().is_none_or(|m| same(m, &c.made));
                if made && stands(&as_put, c, &was, &namer, holy) {
                    pins.push(pin);
                    births.push(self.as_it_was(c, &was));
                    continue;
                }
            }
            if let Some(y) = pin.year.filter(|y| *y > years) {
                no(format!("The history ends in {years}, before {name} is written to begin in {y}."));
                continue;
            }
            if let (Some(a), Some(b)) = (pin.year, pin.faded)
                && b <= a
            {
                no(format!("{name} can't have faded in {b} when it began in {a}."));
                pin.faded = None;
            }
            let c = here.map(|i| &was.creeds[i]);
            if pin.faded == Some(0) {
                no(format!("{name} can't have faded in 0, the first year there is."));
                pin.faded = None;
            }
            // One whose place or year is changed is no longer about what happened there and then.
            let moved = pin.year.is_some_and(|y| c.is_none_or(|c| c.year.abs_diff(y) > 25))
                || holy.is_some_and(|t| c.is_none_or(|c| c.tile != t));
            let as_it_was = c.map(|c| self.as_it_was(c, &was)).unwrap_or_default();
            all_stand = false;
            let mut b = Birth {
                year: pin.year.unwrap_or(as_it_was.year),
                loose: pin.year.is_none(),
                tile: holy.or(as_it_was.tile),
                cause: as_it_was.cause.filter(|_| !moved),
                made: Some(pin.made.clone().unwrap_or_else(|| as_it_was.made.unwrap_or_else(|| name.clone()))),
                theirs: if here.is_some() { as_it_was.theirs } else { pin.made.is_none() },
                founder: pin.founder.clone().or(as_it_was.founder),
                god: pin.god.clone().or(as_it_was.god),
                faded: pin.faded.filter(|y| *y <= years),
                parent: pin.parent.clone().or(as_it_was.parent),
                wish: None,
                held: true,
                own: false,
            };
            if pin.year.is_none() && c.is_none() {
                b.year = self.when(&pin, b.tile, &births);
            }
            if let Some(end) = b.faded.filter(|f| b.loose && *f <= b.year) {
                let lived = 30 + (90.0 * chance_of(self.seed, end, 0, 11)) as u32;
                (b.year, b.cause) = (end.saturating_sub(lived), None);
            }
            births.push(b);
            pins.push(pin);
        }
        if all_stand {
            return was;
        }
        self.set_parents(&mut births, pins, &was, &mut bound, unheard);
        // Those that begin by themselves stay, but for as many as the author has added.
        let begun =
            |b: &Birth| bound.iter().any(|i| (Some(was.creeds[*i].tile), was.creeds[*i].year) == (b.tile, b.year));
        let plain = |b: &&Birth| {
            let made = b.made.as_deref().unwrap_or_default();
            self.plain.iter().any(|p| same(&p.0, made) || (b.tile, b.year) == (Some(p.1), p.2))
        };
        let new = births.iter().filter(|b| !plain(b)).count();
        let taken: Vec<u32> = births.iter().filter(|b| !begun(b)).filter_map(|b| b.tile).collect();
        let mut rest = self.standing(new, &taken);
        rest.retain(|b| !begun(b));
        births.extend(rest);
        births.sort_by_key(|b| (b.year, b.tile));
        self.tell(&births)
    }

    /// Those that begin without a pin, one of those that do so by themselves giving way for each past the first few the
    /// author has added, the one of least zeal first; half of them stay whatever is written.
    fn standing(&self, new: usize, taken: &[u32]) -> Vec<Birth> {
        let caster = Caster { w: self.w, h: self.h, seed: self.seed, sparks: &self.sparks };
        let zeal = |b: &Birth| {
            let names = Names { taken: &HashSet::new(), near: &[], gods: &[] };
            b.tile.map_or(0.0, |t| caster.who(b, t, b.year, None, &names).zeal)
        };
        let theirs =
            |b: &Birth| b.tile.is_some_and(|t| taken.contains(&t) || self.written.iter().any(|w| w.tile == b.tile));
        let mut all: Vec<(bool, f64, &Birth)> = self.natural.iter().map(|b| (theirs(b), zeal(b), b)).collect();
        all.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.total_cmp(&a.1)).then(a.2.year.cmp(&b.2.year)));
        let added = (new + self.written.len()).saturating_sub(ROOM);
        let keep = all.len().saturating_sub(added).max(all.len().div_ceil(2));
        let mut out: Vec<Birth> = all.into_iter().take(keep).map(|b| b.2.clone()).collect();
        out.extend(self.written.iter().cloned());
        out.sort_by_key(|b| (b.year, b.tile));
        out
    }

    /// A religion as it was, to be told of again.
    fn as_it_was(&self, c: &Creed, told: &Told) -> Birth {
        Birth {
            year: c.year,
            loose: false,
            tile: Some(c.tile),
            cause: Some((THEMES[c.theme].cause, c.more.clone())),
            made: Some(c.made.clone()),
            theirs: c.theirs,
            founder: Some(c.founder.clone()),
            god: Some(c.god.clone()),
            faded: c.faded,
            parent: c.parent.checked_sub(1).map(|p| told.creeds[p].made.clone()),
            wish: None,
            held: true,
            own: false,
        }
    }

    /// The year of one that has none: soon after something that happened at its place, or in a quiet stretch.
    fn when(&self, pin: &FaithPin, tile: Option<u32>, others: &[Birth]) -> u32 {
        let last = pin.faded.map_or(self.h.years, |f| f.min(self.h.years + 1).saturating_sub(1));
        let before = |y: u32| y <= last;
        if let Some(t) = tile {
            let here = self.sparks.iter().filter(|s| s.tile == t && before(s.year));
            if let Some(s) = here.max_by(|a, b| a.weight.total_cmp(&b.weight).then(b.year.cmp(&a.year))) {
                return s.year;
            }
            let near = self.h.settlements.iter().filter(|s| self.w.grid.distance(s.tile as usize, t as usize) <= NEAR);
            if let Some(y) = near.map(|s| s.founded + 10).filter(|y| before(*y)).min() {
                return y;
            }
        }
        let holy = |s: &Spark| {
            let is = |b: &Birth| b.tile == Some(s.tile) || b.year == s.year;
            others.iter().chain(&self.natural).any(is)
        };
        let dice = |s: &Spark| s.weight * (0.4 + chance_of(self.seed, s.tile, s.year, 7));
        let early = |s: &&Spark| before(s.year) && s.year <= self.h.years * 2 / 3;
        let best = self.sparks.iter().filter(early).filter(|s| !holy(s)).max_by(|a, b| dice(a).total_cmp(&dice(b)));
        best.map_or(last / 3, |s| s.year)
    }

    /// Settles who broke from whom, each after the one it left.
    fn set_parents(
        &self,
        births: &mut Vec<Birth>,
        pins: &mut [FaithPin],
        was: &Told,
        bound: &mut Vec<usize>,
        unheard: &mut Vec<(String, String)>,
    ) {
        let namer = self.namer();
        let told = |b: &Birth| b.made.as_ref().map_or(String::new(), |m| namer.told(m));
        let is = |b: &Birth, name: &str| same(&told(b), name) || b.made.as_ref().is_some_and(|m| same(m, name));
        // One that is left, or held by somebody, has to be there to leave.
        let mut wanted: Vec<String> = births.iter().filter_map(|b| b.parent.clone()).collect();
        wanted.extend(self.holders.iter().map(|h| h.of.clone()));
        while let Some(name) = wanted.pop() {
            if births.iter().any(|b| is(b, &name)) {
                continue;
            }
            let there = was.creeds.iter().position(|c| same(&c.made, &name) || same(&namer.told(&c.made), &name));
            if let Some(i) = there {
                bound.push(i);
                births.push(self.as_it_was(&was.creeds[i], was));
                wanted.extend(births.last().and_then(|b| b.parent.clone()));
            }
        }
        // A year nobody wrote gives way, the one that broke away coming a few generations after the one it left.
        for _ in 0..births.len().min(12) {
            for i in 0..births.len() {
                let of = births[i].parent.clone().and_then(|name| births.iter().position(|b| is(b, &name)));
                let Some(p) = of.filter(|p| *p != i && births[*p].year >= births[i].year) else { continue };
                let apart = 40 + (80.0 * chance_of(self.seed, i as u32, p as u32, 10)) as u32;
                let last = |b: &Birth| b.faded.map_or(self.h.years, |f| f.saturating_sub(1));
                if births[i].loose {
                    births[i].year = (births[p].year + apart).min(last(&births[i])).min(last(&births[p]));
                } else if births[p].loose {
                    births[p].year = births[i].year.saturating_sub(apart);
                }
            }
        }
        for i in 0..births.len() {
            let Some(name) = births[i].parent.clone() else { continue };
            let child = told(&births[i]);
            let at = births.iter().position(|b| is(b, &name));
            let mut round = vec![i];
            let mut up = at;
            while let Some(p) = up.filter(|p| !round.contains(p)) {
                round.push(p);
                up = births[p].parent.as_ref().and_then(|n| births.iter().position(|b| is(b, n)));
            }
            let why = match at {
                None => {
                    let known: Vec<String> = births.iter().map(&told).collect();
                    let mean = did_you_mean(&name, known.iter().map(String::as_str));
                    Some(format!(
                        "{child} is written to have broken from {name}, and there is no religion called that.{mean}"
                    ))
                }
                Some(_) if up.is_some() => Some(format!("{child} and {name} can't each have broken from the other.")),
                Some(p) if births[p].year >= births[i].year => Some(format!(
                    "{child} began in {}, and {name} not before {}, so the one can't have broken from the other.",
                    births[i].year, births[p].year
                )),
                Some(p) if births[p].faded.is_some_and(|f| f <= births[i].year) => {
                    Some(format!("Nobody kept {name} any longer when {child} began in {}.", births[i].year))
                }
                _ => None,
            };
            if let Some(why) = why {
                births[i].parent = None;
                // Of one the author only gave believers, the history's own say of where it came from may go.
                if !pins.iter().any(|p| same(&p.name, &child) && p.parent.is_some()) {
                    continue;
                }
                unheard.push((child, why));
                pins.iter_mut().filter(|p| same(&p.name, &unheard[unheard.len() - 1].0)).for_each(|p| p.parent = None);
            }
        }
    }
}

/// Fills in a history's religions, what each tile believes and when, and what is told of them.
pub fn faiths(world: &World, history: &mut History, settings: &Settings, author: &Author) {
    let mut unheard: Vec<(String, String)> = Vec::new();
    let clean = |s: &Option<String>| s.as_ref().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let mut pins: Vec<FaithPin> = Vec::new();
    for p in &author.faiths {
        let name = p.name.trim().to_string();
        if name.is_empty() {
            continue;
        }
        if pins.iter().any(|o| same(&o.name, &name)) {
            unheard.push((
                name.clone(),
                format!("There are two notes of a religion called {name}, and the first is used."),
            ));
            continue;
        }
        let (made, near) = (clean(&p.made), clean(&p.near));
        let (founder, god) = (clean(&p.founder), clean(&p.god));
        let mut parent = clean(&p.parent);
        if parent.as_ref().is_some_and(|q| same(q, &name)) {
            unheard.push((name.clone(), format!("{name} can't have broken from itself.")));
            parent = None;
        }
        pins.push(FaithPin { name, made, near, founder, god, parent, ..p.clone() });
    }
    if history.settlements.is_empty() {
        let why = "Nobody ever settled in this world, so nobody believed anything in it.";
        unheard.extend(pins.iter().map(|p| (p.name.clone(), why.to_string())));
        unheard.extend(author.believers.iter().map(|b| (b.1.clone(), why.to_string())));
        history.unheard.extend(unheard);
        let ours = [Happening::Revelation, Happening::Schism, Happening::Conversion];
        let wishes = author.wishes.iter().enumerate().filter(|w| w.1.kind.is_some_and(|k| ours.contains(&k)));
        let known: HashSet<usize> = history.refused.iter().map(|r| r.0).collect();
        history.refused.extend(wishes.filter(|w| !known.contains(&w.0)).map(|w| (w.0, why.to_string())));
        history.refused.sort_by_key(|r| r.0);
        return;
    }
    let mut names = author.names.clone();
    names.extend(pins.iter().filter_map(|p| Some((p.made.clone()?, p.name.clone()))));
    let holders = holders(history, author, &mut unheard);
    let posts = lay(world, history);
    let mut post_at = vec![usize::MAX; world.grid.len()];
    posts.iter().enumerate().for_each(|(p, post)| post_at[post.tile as usize] = p);
    let near = near_each(world, &posts);
    let seed = settings.seed;
    let sparks = sparks(world, history, seed);
    let caster = Caster { w: world, h: history, seed, sparks: &sparks };
    let (mut natural, mut written) = (natural(world, history, &sparks, seed), written(&sparks, seed));
    cast(&caster, &mut natural, &[]);
    cast(&caster, &mut written, &natural);
    let gods = natural.iter().filter_map(|b| b.god.clone()).collect();
    let cast = (natural.iter().filter_map(|b| b.made.clone()).collect(), gods);
    let plain = Vec::new();
    let ours = |w: &&(usize, Wish)| {
        matches!(w.1.kind, Some(Happening::Revelation | Happening::Schism | Happening::Conversion))
    };
    let wishes: Vec<(usize, Wish)> = author.wishes.iter().cloned().enumerate().collect();
    let mut wishes: Vec<(usize, Wish)> = wishes.iter().filter(ours).cloned().collect();
    wishes.sort_by_key(|w| w.1.year);
    let mut maker = Maker {
        w: world,
        h: history,
        seed,
        posts,
        near,
        post_at,
        sparks,
        natural,
        written,
        cast,
        plain,
        names,
        holders,
        wishes,
    };

    // As it comes, then with what the author wrote, then with what was kept where that isn't there already.
    let mut told = maker.tell(&maker.standing(0, &[]));
    maker.plain = told.creeds.iter().map(|c| (c.made.clone(), c.tile, c.year)).collect();
    let (mut own, kept): (Vec<FaithPin>, Vec<FaithPin>) = pins.iter().cloned().partition(|p| p.made.is_none());
    if !own.is_empty() {
        told = maker.with_pins(&mut own, told, &mut unheard);
    }
    if !kept.is_empty() {
        let theirs = |p: &FaithPin| own.iter().any(|o| p.made.as_ref().is_some_and(|m| same(m, &o.name)));
        let mut all: Vec<FaithPin> = kept.into_iter().filter(|p| !theirs(p)).collect();
        all.extend(own);
        told = maker.with_pins(&mut all, told, &mut unheard);
    }
    let namer = maker.namer();
    check_holders(&maker, &told, &namer, &mut unheard);
    unheard.append(&mut told.unheard);
    let shown: Vec<String> = told.creeds.iter().map(|c| namer.told(&c.made)).collect();
    let said = told.creeds.iter().zip(&shown).map(|(c, n)| with_the(n, !c.theirs && *n == c.made)).collect();
    let teller = Teller { w: world, h: history, creeds: &told.creeds, names: said };
    let mut words = Words::of(seed, "faiths");
    let events: Vec<Event> = told
        .scenes
        .iter()
        .map(|s| {
            let e = teller.event(s, &mut words);
            let Some(wish) = s.wish.map(|i| &author.wishes[i]) else { return e };
            let theirs = wish.text.trim();
            Event { own: true, text: if theirs.is_empty() { e.text } else { theirs.to_string() }, ..e }
        })
        .collect();
    let every = history.census_every.max(1);
    let censuses = (history.years / every) as usize + 1;
    let first = (chance_of(seed, 0, 0, 8) * COLORS as f64) as usize;
    let faiths: Vec<Faith> = (0..told.creeds.len())
        .map(|i| {
            let c = &told.creeds[i];
            // A list that starts with the religion's first census has the ones before it to make up.
            let mut people = vec![0.0; censuses.saturating_sub(c.people.len())];
            people.extend(&c.people);
            Faith {
                name: shown[i].clone(),
                founded: c.year,
                faded: c.faded,
                tile: c.tile,
                founder: c.founder.clone(),
                god: c.god.clone(),
                parent: c.parent as u32,
                color: ((first + 7 * i) % COLORS) as u8,
                creed: teller.creed(i + 1),
                people,
            }
        })
        .collect();
    let (belief, refused) = (std::mem::take(&mut told.belief), std::mem::take(&mut told.refused));
    history.faiths = faiths;
    history.belief = belief;
    history.refused.extend(refused);
    history.refused.sort_by_key(|r| r.0);
    history.unheard.extend(unheard);
    // Each after whatever else that year held.
    history.events.extend(events);
    history.events.sort_by_key(|e| e.year);
}

/// The towns and realms the author gives a religion.
fn holders(h: &History, author: &Author, unheard: &mut Vec<(String, String)>) -> Vec<Holder> {
    let mut out: Vec<Holder> = Vec::new();
    for (kind, name, of) in &author.believers {
        let (name, of) = (name.trim(), of.trim());
        if name.is_empty() || of.is_empty() {
            continue;
        }
        let realm = *kind == Pinned::Realm;
        let known: Vec<&str> = if realm {
            h.realms.iter().map(|r| r.name.as_str()).collect()
        } else {
            h.settlements.iter().map(|s| s.name.as_str()).collect()
        };
        let Some(at) = known.iter().position(|n| same(n, name)) else {
            let mean = did_you_mean(name, known.into_iter());
            unheard.push((name.to_string(), format!("There is no {name} to hold to {of}.{mean}")));
            continue;
        };
        if let Some(o) = out.iter().find(|o| (o.realm, o.at) == (realm, at)) {
            if !same(&o.of, of) {
                unheard.push((
                    name.to_string(),
                    format!("{name} can't hold to {} and to {of}, and the first is used.", o.of),
                ));
            }
            continue;
        }
        out.push(Holder { realm, at, name: name.to_string(), of: of.to_string() });
    }
    out
}

/// Why a town or a realm never held what it was given.
fn check_holders(m: &Maker, told: &Told, namer: &Namer, unheard: &mut Vec<(String, String)>) {
    for holder in &m.holders {
        let (name, of) = (&holder.name, &holder.of);
        let (from, to) = if holder.realm {
            (m.h.realms[holder.at].founded, m.h.realms[holder.at].fallen)
        } else {
            (m.h.settlements[holder.at].founded, m.h.settlements[holder.at].abandoned)
        };
        let is = |c: &&Creed| same(&c.made, of) || same(&namer.told(&c.made), of);
        let why = match told.creeds.iter().find(is) {
            None => {
                let known: Vec<String> = told.creeds.iter().map(|c| namer.told(&c.made)).collect();
                format!(
                    "{name} can't hold to {of}: there is no religion called that.{}",
                    did_you_mean(of, known.iter().map(String::as_str))
                )
            }
            Some(c) if to.is_some_and(|t| t <= c.year) => {
                format!("{name} was gone by {}, before {of} began in {}.", to.unwrap_or(0), c.year)
            }
            Some(c) if c.faded.is_some_and(|f| f <= from) => {
                format!("Nobody kept {of} after {}, and {name} wasn't founded until {from}.", c.faded.unwrap_or(0))
            }
            _ => continue,
        };
        unheard.push((name.clone(), why));
    }
}

#[cfg(test)]
mod tests {
    use super::super::history::simulate;
    use super::super::history::tests::{settings, world};
    use super::super::land::Shape;
    use super::*;

    fn run(w: &World, set: &Settings, author: &Author) -> (History, History) {
        let before = simulate(w, set, &[], author);
        let mut h = before.clone();
        faiths(w, &mut h, set, author);
        (h, before)
    }

    /// Every law of the religions of a history, `before` being it without them.
    fn check(w: &World, h: &History, before: &History, author: &Author) {
        // Nothing else moved.
        assert!(h.territory == before.territory && h.census == before.census && h.roads == before.roads);
        assert!(h.realms == before.realms && h.settlements == before.settlements && h.unmet == before.unmet);
        let kinds = [Happening::Revelation, Happening::Schism, Happening::Conversion];
        let mut old = before.events.iter().peekable();
        let mut new: Vec<&Event> = Vec::new();
        for e in &h.events {
            if old.peek() == Some(&e) {
                old.next();
            } else {
                new.push(e);
            }
        }
        assert!(old.peek().is_none(), "an event is gone or changed");
        assert!(h.events.windows(2).all(|p| p[0].year <= p[1].year));
        for e in new {
            assert!(kinds.contains(&e.kind) || e.kind == Happening::Note);
            assert!((e.realm as usize) <= h.realms.len() && ((e.tile as usize) < w.grid.len() || e.tile == NONE));
            if author.wishes.iter().all(|x| x.text.trim() != e.text) {
                let ends = [".", ".\"", "?"].iter().any(|x| e.text.ends_with(x));
                assert!(ends && !e.text.contains(['{', '}', '|']) && !e.text.contains("  "), "{}", e.text);
                assert!(e.text.chars().next().is_some_and(|c| !c.is_lowercase()), "{}", e.text);
            }
        }
        let censuses = (h.years / h.census_every) as usize + 1;
        let mut names = HashSet::new();
        for (i, f) in h.faiths.iter().enumerate() {
            assert!(names.insert(f.name.to_lowercase()), "two called {}", f.name);
            assert!(
                (f.parent as usize) <= i
                    && f.founded <= h.years
                    && f.faded.is_none_or(|y| y >= f.founded && y <= h.years),
                "{f:?}"
            );
            assert!(i == 0 || h.faiths[i - 1].founded <= f.founded);
            assert!(
                !w.is_water(f.tile as usize)
                    && f.people.len() == censuses
                    && !f.founder.is_empty()
                    && !f.god.is_empty()
            );
            assert!((2..=4).contains(&f.creed.len()), "{:?}", f.creed);
            for line in &f.creed {
                assert!(line.ends_with('.') && !line.contains(['{', '}', '|']) && !line.contains("  "), "{line}");
                assert!(
                    !line.contains('\u{2014}') && !line.contains('!')
                        || author.wishes.iter().any(|x| line.contains(&x.text))
                );
            }
            for (k, people) in f.people.iter().enumerate() {
                let year = k as u32 * h.census_every;
                let stands = year >= f.founded && f.faded.is_none_or(|y| y > year);
                assert!(*people >= 0.0 && (stands || *people == 0.0), "{} in {year}", f.name);
            }
        }
        for k in 0..censuses {
            let year = k as u32 * h.census_every;
            let all: f64 = h.census.iter().filter(|c| c.year == year).map(|c| c.people).sum();
            assert!(h.faiths.iter().map(|f| f.people[k]).sum::<f64>() <= all, "{year}");
        }
        // Belief is only where somebody holds the land, in a faith there is that year, a tile once a year.
        let own = author.faiths.len() + author.wishes.len() + author.believers.len();
        assert!(own > 0 || h.belief.len() * 4 <= h.territory.len() * 5 + 100);
        let n = w.grid.len();
        let (mut held, mut faith, mut last) = (vec![0u32; n], vec![0u32; n], vec![u32::MAX; n]);
        let (mut land, mut belief) = (h.territory.iter().peekable(), h.belief.iter().peekable());
        for year in 0..=h.years {
            while let Some(c) = land.next_if(|c| c.year == year) {
                held[c.tile as usize] = c.realm;
            }
            while let Some(c) = belief.next_if(|c| c.year == year) {
                let t = c.tile as usize;
                assert!(faith[t] != c.realm && last[t] != year, "tile {t} in {year}");
                (faith[t], last[t]) = (c.realm, year);
            }
            if year % 10 == 0 || year == h.years {
                for t in 0..n {
                    let f = faith[t] as usize;
                    assert!(f == 0 || held[t] != 0, "belief on nobody's land in {year}");
                    let lives = |f: &Faith| f.founded <= year && f.faded.is_none_or(|y| y > year);
                    assert!(f == 0 || lives(&h.faiths[f - 1]), "{} in {year}", h.faiths[f - 1].name);
                }
            }
        }
        assert!(land.next().is_none() && belief.next().is_none());
        for (name, why) in &h.unheard {
            assert!(!name.is_empty() && (why.ends_with('.') || why.ends_with('?')) && why.len() > 12, "{why}");
        }
        check_pins(w, h, author);
    }

    fn check_pins(w: &World, h: &History, author: &Author) {
        let told = |name: &str| h.unheard.iter().any(|u| same(&u.0, name));
        for pin in &author.faiths {
            let Some(f) = h.faiths.iter().find(|f| same(&f.name, &pin.name)) else {
                assert!(told(&pin.name), "{pin:?} is nowhere");
                continue;
            };
            assert!(pin.year.is_none_or(|y| y == f.founded || y > h.years), "{pin:?} {f:?}");
            if pin.year.is_some_and(|y| y > h.years) {
                continue;
            }
            assert!(
                pin.founder.as_ref().is_none_or(|x| *x == f.founder) && pin.god.as_ref().is_none_or(|x| *x == f.god)
            );
            assert!(
                pin.faded.is_none_or(|y| f.faded == Some(y) || y > h.years || y <= pin.year.unwrap_or(0)),
                "{pin:?} {f:?}"
            );
            if told(&pin.name) {
                continue;
            }
            assert!(pin.tile.is_none_or(|t| w.grid.distance(t as usize, f.tile as usize) <= NEAR), "{pin:?}");
            let by = pin
                .parent
                .as_ref()
                .map(|p| h.faiths.get((f.parent as usize).wrapping_sub(1)).is_some_and(|x| same(&x.name, p)));
            assert!(by != Some(false), "{pin:?} {f:?}");
        }
        // A town or a realm's seat has the faith it was given, for as long as both last.
        for (kind, name, of) in &author.believers {
            let Some(f) = h.faiths.iter().position(|f| same(&f.name, of)).filter(|_| !told(name)) else {
                assert!(told(name), "{name} {of}");
                continue;
            };
            let end = h.faiths[f].faded.unwrap_or(h.years + 1).min(h.years + 1);
            let (tile, from, to) = if *kind == Pinned::Realm {
                let r = h.realms.iter().find(|r| same(&r.name, name)).unwrap();
                let seat = r.seats.last().unwrap();
                (seat.1, seat.0, r.fallen.unwrap_or(h.years + 1))
            } else {
                let s = h.settlements.iter().find(|s| same(&s.name, name)).unwrap();
                (s.tile, s.founded, s.abandoned.unwrap_or(h.years + 1))
            };
            let (from, to) = (from.max(h.faiths[f].founded) + 1, to.min(end));
            if from >= to || author.believers.len() > 1 {
                continue;
            }
            let replay =
                |list: &[Change], y: u32| list.iter().rfind(|c| c.tile == tile && c.year <= y).map_or(0, |c| c.realm);
            for y in [from, (from + to) / 2, to - 1] {
                assert!(replay(&h.territory, y) == 0 || replay(&h.belief, y) as usize == f + 1, "{name} {of} in {y}");
            }
        }
    }

    fn kept(h: &History, which: impl Iterator<Item = usize>) -> Vec<FaithPin> {
        which
            .map(|i| {
                let f = &h.faiths[i];
                FaithPin {
                    name: f.name.clone(),
                    made: Some(f.name.clone()),
                    year: Some(f.founded),
                    faded: f.faded,
                    tile: Some(f.tile),
                    near: None,
                    founder: Some(f.founder.clone()),
                    parent: (f.parent != 0).then(|| h.faiths[f.parent as usize - 1].name.clone()),
                    god: Some(f.god.clone()),
                }
            })
            .collect()
    }

    fn pin(name: &str) -> FaithPin {
        FaithPin { name: name.into(), ..FaithPin::default() }
    }

    fn with(faiths: Vec<FaithPin>) -> Author {
        Author { faiths, ..Author::default() }
    }

    #[test]
    fn religions_begin_spread_and_fade_and_nothing_else_moves() {
        let (mut faiths, mut gone, mut great, mut split) = (0, 0, 0, 0);
        for seed in 1..=6 {
            let w = world(seed, Shape::Continents, 90, 60);
            let (h, before) = run(&w, &settings(seed, 1000, 12, 0.5), &Author::default());
            check(&w, &h, &before, &Author::default());
            assert!((3..=14).contains(&h.faiths.len()), "{}", h.faiths.len());
            assert!(h.belief.len() * 2 < h.territory.len() * 3 / 2, "{} {}", h.belief.len(), h.territory.len());
            let last = h.years / h.census_every * h.census_every;
            let all: f64 = h.census.iter().filter(|c| c.year == last).map(|c| c.people).sum();
            faiths += h.faiths.len();
            gone += h.faiths.iter().filter(|f| f.faded.is_some()).count();
            great += h.faiths.iter().filter(|f| f.people.last().unwrap() / all > 0.25).count();
            split += h.faiths.iter().filter(|f| f.parent != 0).count();
        }
        assert!(gone * 4 > faiths && great >= 6 && split >= 6, "{faiths} {gone} {great} {split}");
    }

    #[test]
    fn a_religion_kept_from_a_history_changes_nothing() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 1000, 12, 0.5);
        let (plain, _) = run(&w, &set, &Author::default());
        for step in [1, 2, 5] {
            let pins = kept(&plain, (0..plain.faiths.len()).step_by(step));
            assert_eq!(run(&w, &set, &with(pins)).0, plain);
        }
        for f in &plain.faiths {
            assert_eq!(run(&w, &set, &with(vec![pin(&f.name.to_uppercase())])).0.belief, plain.belief);
        }
        // A new name is only a new name.
        let mut pins = kept(&plain, 0..1);
        pins[0].name = "Ashlar Creed".into();
        let (h, _) = run(&w, &set, &with(pins));
        assert_eq!((h.faiths[0].name.as_str(), &h.belief), ("Ashlar Creed", &plain.belief));
        let said = |h: &History, name: &str| {
            h.events.iter().filter(|e| e.text.to_lowercase().contains(&name.to_lowercase())).count()
        };
        assert!(
            said(&h, "the Ashlar Creed") > 0
                && said(&h, "the Ashlar Creed") == said(&plain, &format!("the {}", plain.faiths[0].name))
        );
    }

    #[test]
    fn what_the_author_writes_of_a_religion_is_so() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 1000, 12, 0.5);
        let (plain, _) = run(&w, &set, &Author::default());
        let town = &plain.settlements[20];
        let realm = plain.realms.iter().find(|r| r.fallen.is_none()).unwrap();
        let parted = FaithPin { parent: Some("orvanism".into()), year: Some(500), ..pin("Low Orvanism") };
        let author = Author {
            faiths: vec![
                FaithPin {
                    year: Some(300),
                    near: Some(town.name.clone()),
                    founder: Some("Orvane".into()),
                    god: Some("the Lamp Below".into()),
                    ..pin("Orvanism")
                },
                parted,
                FaithPin { year: Some(400), faded: Some(430), ..pin("Brief Candle") },
                pin("Just a Name"),
            ],
            believers: vec![(Pinned::Realm, realm.name.clone(), "Low Orvanism".into())],
            ..Author::default()
        };
        let (h, before) = run(&w, &set, &author);
        check(&w, &h, &before, &author);
        assert_eq!(h.unheard, []);
        let one = h.faiths.iter().find(|f| f.name == "Orvanism").unwrap();
        assert!(one.tile == town.tile && one.creed[0].contains("Lamp Below"), "{one:?}");
        assert!(h
            .events
            .iter()
            .any(|e| e.year == 300 && e.kind == Happening::Revelation && e.text.contains("Orvanism")));

        let author = Author {
            faiths: vec![
                FaithPin { year: Some(4000), ..pin("Too Late") },
                FaithPin { near: Some("Nowhere at All".into()), ..pin("Lost") },
                FaithPin { parent: Some("Nothing Known".into()), ..pin("Orphan") },
                FaithPin { parent: Some("Two".into()), ..pin("One") },
                FaithPin { parent: Some("One".into()), ..pin("Two") },
                FaithPin { year: Some(300), faded: Some(200), ..pin("Backward") },
            ],
            believers: vec![(Pinned::Settlement, town.name.clone(), "Unheard Of".into())],
            ..Author::default()
        };
        let (h, before) = run(&w, &set, &author);
        check(&w, &h, &before, &author);
        let about: Vec<&str> = h.unheard.iter().map(|u| u.0.as_str()).collect();
        for name in ["Too Late", "Lost", "Orphan", "Backward", town.name.as_str()] {
            assert!(about.contains(&name), "{name} {:?}", h.unheard);
        }
    }

    #[test]
    fn a_wish_for_a_religion_is_granted_or_says_why() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 1000, 12, 0.5);
        let (plain, _) = run(&w, &set, &Author::default());
        let realm = plain.realms.iter().find(|r| r.fallen.is_none() && r.founded < 300).unwrap().name.clone();
        let town = plain.settlements.iter().find(|s| s.abandoned.is_none() && s.founded < 300).unwrap().name.clone();
        let wish = |year, kind, realm: &str, other: &str, text: &str| Wish {
            year,
            kind: Some(kind),
            realm: realm.into(),
            other: other.into(),
            tile: None,
            text: text.into(),
        };
        let wishes = vec![
            wish(400, Happening::Revelation, "Lantern Creed", &town, "A child at the ferry would not stop talking."),
            wish(600, Happening::Conversion, &realm, "lantern creed", ""),
            wish(700, Happening::Schism, &realm, "", ""),
            wish(710, Happening::Conversion, &realm, "Unheard Of", ""),
            wish(720, Happening::Schism, "Nowhere", "", ""),
        ];
        let author = Author { wishes, ..Author::default() };
        let (h, before) = run(&w, &set, &author);
        check(&w, &h, &before, &author);
        assert_eq!(h.refused.iter().map(|r| r.0).collect::<Vec<_>>(), [3, 4], "{:?}", h.refused);
        let own: Vec<&Event> = h.events.iter().filter(|e| e.own).collect();
        assert_eq!(own.iter().map(|e| e.year).collect::<Vec<_>>(), [400, 600, 700]);
        assert_eq!(own[0].text, "A child at the ferry would not stop talking.");
        assert!(own[1].text.contains("the Lantern Creed"), "{}", own[1].text);
        let lantern = h.faiths.iter().position(|f| f.name == "Lantern Creed").unwrap() as u32 + 1;
        assert!(h.faiths.iter().any(|f| f.founded == 700 && f.parent == lantern));
    }

    /// How many of a history's religions are the same ones in another, as (all that began by themselves, those the same, all
    /// that broke away, those the same).
    fn the_same(a: &History, b: &History) -> [usize; 4] {
        let is = |f: &&Faith| {
            b.faiths.iter().any(|g| {
                (&g.name, &g.founder, &g.god, g.tile, g.founded, &g.creed)
                    == (&f.name, &f.founder, &f.god, f.tile, f.founded, &f.creed)
            })
        };
        // One that broke away counts where the one it left has much the same following until then.
        let alike = |f: &&Faith| {
            let Some(p) = a.faiths.get((f.parent as usize).wrapping_sub(1)) else { return true };
            let Some(q) = b.faiths.iter().find(|q| q.name == p.name) else { return false };
            let until = (f.founded / a.census_every) as usize;
            (0..=until).all(|i| (p.people[i] - q.people[i]).abs() <= 0.1 * p.people[i].max(q.people[i]))
        };
        let of = |broke: bool| a.faiths.iter().filter(move |f| (f.parent != 0) == broke).filter(alike);
        [of(false).count(), of(false).filter(is).count(), of(true).count(), of(true).filter(is).count()]
    }

    #[test]
    fn one_thing_the_author_adds_leaves_the_other_religions_who_they_are() {
        let mut sum = [0; 4];
        for seed in 1..=6 {
            let w = world(seed, Shape::Continents, 80, 54);
            let set = settings(seed, 900, 11, 0.5);
            let (plain, base) = run(&w, &set, &Author::default());
            let mut d = Dice::of(seed, "one thing");
            let town = d.pick(&base.settlements);
            let year = (town.founded + d.below(200) as u32).min(set.years - 1);
            let note = |text: &str, realm: &str| Wish {
                year,
                kind: Some(Happening::Note),
                realm: realm.into(),
                other: String::new(),
                tile: Some(town.tile),
                text: text.into(),
            };
            let realm = d.pick(&base.realms);
            let reign = Reign { name: "Mira".into(), realm: realm.name.clone(), from: Some(realm.founded), to: None };
            let mut last = plain.clone();
            for author in [
                with(vec![FaithPin { year: Some(year), tile: Some(town.tile), ..pin("The Tower") }]),
                Author { wishes: vec![note("A comet hung over the harbor for a month.", "")], ..Author::default() },
                Author { reigns: vec![reign], ..Author::default() },
            ] {
                let (h, before) = run(&w, &set, &author);
                check(&w, &h, &before, &author);
                let same = the_same(&plain, &h);
                assert!(same[1] + 1 >= same[0], "{same:?} {author:?}");
                (0..4).for_each(|i| sum[i] += same[i]);
                last = h;
            }
            assert_eq!(last.belief, plain.belief);
            // What one of the author's events founds, a later note of theirs leaves alone.
            let comet =
                Author { wishes: vec![note("A comet hung over the harbor for a month.", "")], ..Author::default() };
            let (h, _) = run(&w, &set, &comet);
            let theirs = h.faiths.iter().find(|f| (f.founded, f.tile) == (year, town.tile)).unwrap();
            let all = Author { faiths: kept(&h, 0..h.faiths.len()), ..comet.clone() };
            assert_eq!(run(&w, &set, &all).0, h);
            let more = Author { faiths: vec![FaithPin { year: Some(300), ..pin("The Tower") }], ..comet };
            let (h, _) = run(&w, &set, &more);
            let there =
                h.faiths.iter().any(|f| (&f.name, &f.god, &f.creed) == (&theirs.name, &theirs.god, &theirs.creed));
            assert!(there, "{theirs:?}");
        }
        println!("LAW {sum:?}");
        assert!(sum[1] * 10 >= sum[0] * 9 && sum[3] * 10 >= sum[2] * 9, "{sum:?}");
    }
}
