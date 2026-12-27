//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The rulers the author has written of, put among those a history gave its realms: names and years of rule change, and the
//! chronicle's names with them, and nothing else does.

use super::chronicle::{did_you_mean, fill, same, CAPITAL_TAKEN};
use super::names::{roman, Namer};
use super::rulers::short;
use super::*;

/// The fewest and most years a reign runs where nobody says and the history has no better answer.
const SHORT: u32 = 6;
const LONG: u32 = 36;

/// A reign as it will be, and whose it was in the history as it came, if anyone's.
#[derive(Clone)]
struct Piece {
    ruler: Ruler,
    was: Option<usize>,
    written: bool,
    /// Written to rule past the last year, so nobody can be crowned in it.
    beyond: bool,
}

pub(super) fn keep(h: &mut History, author: &Author, seed: u32) {
    if author.reigns.is_empty() {
        return;
    }
    let (ours, unheard) = share_out(h, &author.reigns);
    h.unheard.extend(unheard);
    let mut changed: Vec<(usize, Vec<Ruler>, Vec<Piece>)> = Vec::new();
    for (r, reigns) in ours.into_iter().enumerate().filter(|o| !o.1.is_empty()) {
        let realm = &h.realms[r];
        let (kept, why) = settle(realm, h.years, &reigns);
        h.unheard.extend(why);
        if kept.iter().all(|p| p.was.is_some_and(|w| realm.rulers[w] == p.ruler)) {
            continue;
        }
        let pieces = weave(realm, r, &kept, seed);
        let was = std::mem::replace(&mut h.realms[r].rulers, pieces.iter().map(|p| p.ruler.clone()).collect());
        changed.push((r, was, pieces));
    }
    if !changed.is_empty() {
        retell(h, author, &changed);
    }
}

/// Each realm's reigns, and why some have none.
fn share_out<'a>(h: &History, reigns: &'a [Reign]) -> (Vec<Vec<&'a Reign>>, Vec<(String, String)>) {
    let mut ours: Vec<Vec<&Reign>> = vec![Vec::new(); h.realms.len()];
    let mut unheard = Vec::new();
    for g in reigns.iter().filter(|g| !g.name.trim().is_empty()) {
        let (name, land) = (g.name.trim(), g.realm.trim());
        let stood = |r: &Realm| {
            let last = r.fallen.unwrap_or(h.years).max(1);
            g.from.is_none_or(|f| f < last) && g.to.is_none_or(|t| t > r.founded)
        };
        let named = || h.realms.iter().enumerate().filter(|r| same(&r.1.name, land));
        match named().find(|r| stood(r.1)).or_else(|| named().next()) {
            Some((r, _)) => ours[r].push(g),
            None if land.is_empty() => {
                unheard.push((name.to_string(), format!("{name} ruled no realm that is named.")));
            }
            None => {
                let mean = did_you_mean(land, h.realms.iter().map(|r| r.name.as_str()));
                unheard.push((name.to_string(), format!("There is no {land} for {name} to rule.{mean}")));
            }
        }
    }
    (ours, unheard)
}

/// The written reigns of one realm in order, none over another, and why some can't be or not as long as written.
fn settle(realm: &Realm, years: u32, reigns: &[&Reign]) -> (Vec<Piece>, Vec<(String, String)>) {
    let (first, land) = (realm.founded, &realm.name);
    let last = realm.fallen.unwrap_or(years);
    let (mut kept, mut unheard): (Vec<Piece>, Vec<(String, String)>) = (Vec::new(), Vec::new());
    let end = |l: &Ruler| l.to.unwrap_or(years);
    // Crowned in the year the realm fell.
    let brief = |from: Option<u32>| realm.rulers.last().is_some_and(|l| Some(l.from) == from && l.to == from);
    // Those that say most of when choose first.
    let mut order: Vec<&&Reign> = reigns.iter().collect();
    order.sort_by_key(|g| (g.from.is_none(), g.to.is_none()));
    for g in order {
        let name = g.name.trim().to_string();
        let mut no = |why: String| unheard.push((name.clone(), why));
        let (mut from, mut to) = (g.from, g.to);
        if let (Some(a), Some(b)) = (from, to)
            && a > b
        {
            no(format!("{name} can't have ruled {land} from {a} only to {b}."));
            continue;
        }
        if let Some(a) = from.filter(|a| *a > years) {
            no(format!("The history ends in {years}, before {name} ruled {land} in {a}."));
            continue;
        }
        if let (Some(a), Some(fell)) = (from, realm.fallen)
            && (a > fell || (a == fell && fell > first && !brief(from)))
        {
            no(format!("{land} fell in {fell}, so {name} can't have ruled it from {a}."));
            continue;
        }
        if let Some(b) = to.filter(|b| *b < first || (*b == first && last > first)) {
            no(format!("{land} wasn't founded until {first}, so {name} can't have ruled it until {b}."));
            continue;
        }
        if let Some(a) = from.filter(|a| *a < first) {
            no(format!("{land} wasn't founded until {first}, so {name} ruled it from then and not from {a}."));
            from = Some(first);
        }
        if let (Some(b), Some(fell)) = (to, realm.fallen)
            && b > fell
        {
            no(format!("{land} fell in {fell}, so {name} ruled it until then and not until {b}."));
            to = Some(fell);
        }
        // Somebody follows within the year, so a reign that ends in the year it began runs into the next.
        if from.is_some() && from == to && !brief(from) && !(from == Some(years) && realm.fallen.is_none()) {
            (from, to) =
                if from < Some(last) { (from, to.map(|b| b + 1)) } else { (from.map(|a| a.max(first + 1) - 1), to) };
        }
        let beyond = to.is_some_and(|b| b > years) && realm.fallen.is_none();
        let free = |a: u32, b: u32| {
            let over = |p: &&Piece| {
                let (c, d) = (p.ruler.from, end(&p.ruler));
                let (b, d) = (b + u32::from(beyond), d + u32::from(p.beyond));
                (a < d && c < b) || (a, b) == (c, d)
            };
            kept.iter().find(over).map(|p| p.ruler.name.clone())
        };
        // One the history has already: by any of the ways they are called, or by when they began.
        let bare = |l: &Ruler| l.name.split(", ").next().is_some_and(|b| same(b, &name));
        let is = |l: &Ruler| same(&l.name, &name) || same(&short(&l.name), &name) || bare(l);
        let fits = |l: &Ruler| {
            from.is_none_or(|a| a == l.from) && to.is_none_or(|b| if b > years { l.to.is_none() } else { b == end(l) })
        };
        let all = || realm.rulers.iter().enumerate();
        let known = all().find(|(_, l)| is(l) && fits(l)).map(|(w, l)| (w, l.clone()));
        let renamed = || all().find(|(_, l)| from.is_some() && fits(l));
        let known = known.or_else(|| renamed().map(|(w, l)| (w, Ruler { name: name.clone(), ..l.clone() })));
        if let Some((w, ruler)) = known {
            match free(ruler.from, end(&ruler)) {
                Some(other) => no(clash(&name, land, ruler.from, &other)),
                None => kept.push(Piece { ruler, was: Some(w), written: true, beyond }),
            }
            continue;
        }
        let before = |y: u32| kept.iter().map(|p| end(&p.ruler)).filter(|t| *t < y).max().unwrap_or(first);
        let (a, b) = match (from, to) {
            (Some(a), Some(b)) => (a, b.min(last)),
            (Some(a), None) => {
                // To the end of the reign it falls in, or of the next where that is near.
                let ends = realm.rulers.iter().map(end).find(|e| *e >= a + SHORT).unwrap_or(last);
                let next = kept.iter().map(|p| p.ruler.from).filter(|f| *f > a).min().unwrap_or(last);
                (a, ends.min(a + LONG).min(next).min(last))
            }
            (None, Some(b)) => {
                let b = b.min(last);
                let begins = realm.rulers.iter().rfind(|l| l.from <= b.saturating_sub(SHORT)).map_or(first, |l| l.from);
                (begins.max(b.saturating_sub(LONG)).max(before(b)), b)
            }
            (None, None) => (realm.rulers.last().map_or(first, |l| l.from).max(before(last)), last),
        };
        if let Some(other) = free(a, b) {
            no(clash(&name, land, a, &other));
            continue;
        }
        // One who ends in the last year is followed in it only if the history says so.
        let followed = to == Some(years) && b > a && realm.rulers.last().is_some_and(|l| l.from == years);
        let to = Some(b).filter(|b| realm.fallen.is_some() || followed || *b < years);
        kept.push(Piece { ruler: Ruler { name, from: a, to, end: String::new() }, was: None, written: true, beyond });
    }
    kept.sort_by_key(|p| (p.ruler.from, p.ruler.to.unwrap_or(u32::MAX)));
    // One still ruling in the last year has ruled until then if another is crowned in it.
    for i in 1..kept.len() {
        let (from, next) = (kept[i].ruler.from, short(&kept[i].ruler.name));
        let before = &mut kept[i - 1].ruler;
        if before.to.is_none() {
            (before.to, before.end) = (Some(from), format!("Stepped aside for {next}"));
        }
    }
    (kept, unheard)
}

fn clash(name: &str, land: &str, from: u32, other: &str) -> String {
    format!("{name} can't have ruled {land} from {from}, since {} is written to have ruled it then.", short(other))
}

/// A realm's rulers with the written ones among them, one after another as before.
fn weave(realm: &Realm, r: usize, kept: &[Piece], seed: u32) -> Vec<Piece> {
    let open = u32::MAX;
    let mut namer = Namer::new(seed.wrapping_add(7919 * r as u32), "reigns");
    let mut out: Vec<Piece> = Vec::new();
    let mut from = realm.founded;
    for next in kept.iter().map(Some).chain([None]) {
        let until = next.map_or(realm.fallen.unwrap_or(open), |n| n.ruler.from);
        for (w, l) in realm.rulers.iter().enumerate() {
            let (a, b) = (l.from.max(from), l.to.unwrap_or(open).min(until));
            if a >= b {
                continue;
            }
            let mut ruler = Ruler { from: a, to: Some(b).filter(|b| *b != open), ..l.clone() };
            let cut = ruler.to != l.to;
            let gone = out.iter().any(|p| p.was == Some(w)) || kept.iter().any(|p| same(&p.ruler.name, &l.name));
            if gone {
                // They have ruled already, or do elsewhere, so this is somebody else of the house.
                let house = l.name.split(", ").next().and_then(|n| n.split_once(" of ")).map(|n| n.1);
                let known = realm.rulers.iter().chain(kept.iter().chain(&out).map(|p| &p.ruler));
                let known: Vec<String> = known.map(|l| plain(&l.name)).collect();
                let new = (0..40).map(|_| namer.person(realm.people)).find(|p| !known.contains(p));
                let person = new.unwrap_or_else(|| namer.person(realm.people));
                ruler.name = house.map_or(person.clone(), |h| format!("{person} of {h}"));
            } else if cut || a != l.from {
                // What they are remembered for may be of the years they no longer have.
                if let Some((base, title)) = l.name.split_once(", the ")
                    && (title != "Founder" || a != l.from)
                {
                    ruler.name = base.to_string();
                }
            }
            if let Some(n) = next.filter(|_| cut) {
                let them = short(&n.ruler.name);
                ruler.end = match (seed as usize).wrapping_add(r + w) % 4 {
                    0 => format!("Stepped aside for {them}"),
                    1 => format!("Died in bed, and {them} was crowned"),
                    2 => format!("Gave up the crown to {them}"),
                    _ => format!("Set aside for {them}"),
                };
            }
            out.push(Piece { ruler, was: (!gone).then_some(w), written: false, beyond: false });
        }
        let Some(n) = next else { break };
        let mut n = n.clone();
        if let Some(to) = n.ruler.to.filter(|_| n.was.is_none()) {
            let there = realm.rulers.iter().find(|l| l.to == Some(to)).map(|l| l.end.as_str());
            n.ruler.end = match there {
                Some(end) if end.starts_with("Died childless") => "Died childless".into(),
                Some(end) if !end.starts_with("Gave up the seals") => end.into(),
                _ => ["Died in bed", "Died of a fever", "Died after a short illness", "Died of an old wound"]
                    [(to as usize + r) % 4]
                    .into(),
            };
        }
        from = n.ruler.to.unwrap_or(open);
        out.push(n);
    }
    // A regent is one only for the child of whoever ruled before.
    for i in 0..out.len() {
        let child = i > 0 && out[i - 1].ruler.end.ends_with("still a child");
        let name = out[i].ruler.name.strip_suffix(", regent").map(str::to_string);
        if let Some(name) = name.filter(|_| !child && !out[i].written) {
            // A regent isn't counted among those of the name, but a ruler is.
            let known: Vec<String> = out.iter().map(|p| plain(&p.ruler.name)).collect();
            let first = plain(&name);
            let numbered = (2..).map(|n| format!("{first} {}", roman(n))).find(|n| !known.contains(n));
            let twice = known.iter().filter(|k| **k == first).count() > 1;
            let here = &mut out[i].ruler;
            here.name = numbered.filter(|_| twice).map_or(name.clone(), |n| name.replacen(&first, &n, 1));
            if here.end.starts_with("Gave up the seals") {
                here.end = "Stepped down for an heir".into();
            }
        }
        let regent = out.get(i + 1).is_some_and(|n| n.ruler.name.ends_with(", regent"));
        let here = &mut out[i];
        let as_it_was = here.was.is_some_and(|w| realm.rulers[w].end == here.ruler.end && !here.written);
        if !regent && !as_it_was && here.ruler.end.ends_with("still a child") {
            here.ruler.end = "Died in bed".into();
        }
    }
    out
}

/// A ruler's name with no house or title, as the chronicle most often has it.
fn plain(name: &str) -> String {
    let base = name.split(", ").next().unwrap_or(name);
    base.split_once(" of ").map_or(base, |b| b.0).to_string()
}

/// Tells of the new rulers wherever the chronicle told of the old.
fn retell(h: &mut History, author: &Author, changed: &[(usize, Vec<Ruler>, Vec<Piece>)]) {
    let theirs =
        |e: &Event| e.own && author.wishes.iter().any(|w| !w.text.trim().is_empty() && w.text.trim() == e.text);
    for i in 0..h.events.len() {
        let e = &h.events[i];
        if theirs(e) {
            continue;
        }
        let (year, mut swaps, mut lived) = (e.year, Vec::<(String, String)>::new(), None);
        for (r, was, now) in changed.iter().filter(|c| [e.realm, e.other].contains(&(c.0 as u32 + 1))) {
            let reigns = |l: &Ruler| l.from <= year && l.to.is_none_or(|t| t >= year);
            for (w, old) in was.iter().enumerate().filter(|l| reigns(l.1) && says(&e.text, &plain(&l.1.name))) {
                let then = || now.iter().filter(|p| reigns(&p.ruler));
                let ended = old.to == Some(year);
                let alike = |p: &&Piece| (p.ruler.to == Some(year)) == ended;
                let new =
                    then().find(|p| p.was == Some(w)).or_else(|| then().find(alike)).or_else(|| then().next_back());
                let Some(new) = new else { continue };
                if new.was != Some(w) || new.ruler.name != old.name {
                    let theirs = short(&new.ruler.name);
                    let bare = if new.was == Some(w) { plain(&new.ruler.name) } else { theirs.clone() };
                    swaps.extend([(short(&old.name), theirs), (plain(&old.name), bare)]);
                }
                let killed = ended && e.kind == Happening::Siege && old.end.starts_with("Killed at");
                if killed && e.other as usize == r + 1 && new.ruler.to != Some(year) {
                    lived = Some(*r);
                }
            }
        }
        h.events[i].text = match lived {
            Some(r) => fled(h, r, &h.events[i]),
            None if swaps.is_empty() => continue,
            None => swap(&h.events[i].text, &mut swaps),
        };
    }
}

/// The fall of a capital whose ruler lived to rule from another.
fn fled(h: &History, r: usize, e: &Event) -> String {
    let town = |tile: u32| {
        let there = |s: &&Settlement| s.tile == tile && s.founded <= e.year;
        h.settlements.iter().rev().find(there).map_or("another town", |s| s.name.as_str())
    };
    let seat = h.realms[r].seats.iter().rfind(|s| s.0 <= e.year).map_or(e.tile, |s| s.1);
    fill(CAPITAL_TAKEN[0], |what| match what {
        "us" => h.realms.get((e.realm as usize).wrapping_sub(1)).map_or("Raiders", |r| r.name.as_str()),
        "them" => &h.realms[r].name,
        "town" => town(e.tile),
        _ => town(seat),
    })
}

/// Where a name stands by itself in a text, and not inside another word.
fn found(text: &str, name: &str) -> Option<usize> {
    let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
    let alone = |at: &usize| !word(text[..*at].chars().next_back()) && !word(text[at + name.len()..].chars().next());
    text.match_indices(name).map(|m| m.0).find(alone)
}

fn says(text: &str, name: &str) -> bool {
    !name.is_empty() && found(text, name).is_some()
}

/// Puts each name in its other's place, all at once, the longer of two that begin alike first.
fn swap(text: &str, swaps: &mut [(String, String)]) -> String {
    swaps.sort_by_key(|s| std::cmp::Reverse(s.0.len()));
    let (mut out, mut rest) = (String::new(), text);
    loop {
        let next = swaps.iter().filter_map(|s| found(rest, &s.0).map(|at| (at, s)));
        let Some((at, (old, new))) = next.min_by_key(|n| n.0) else { break };
        out.push_str(&rest[..at]);
        out.push_str(new);
        rest = &rest[at + old.len()..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::super::chance::Dice;
    use super::super::history::simulate;
    use super::super::history::tests::{check, settings, world};
    use super::super::land::Shape;
    use super::*;

    fn with(reigns: Vec<Reign>) -> Author {
        Author { reigns, ..Author::default() }
    }

    fn reign(name: &str, realm: &str, from: Option<u32>, to: Option<u32>) -> Reign {
        Reign { name: name.into(), realm: realm.into(), from, to }
    }

    /// Everything but names is as it was, and each written reign is so or its reason is told.
    fn check_reigns(w: &World, h: &History, was: &History, reigns: &[Reign]) {
        check(w, h);
        assert!(h.territory == was.territory && h.census == was.census && h.roads == was.roads);
        assert!(h.settlements == was.settlements && h.events.len() == was.events.len());
        for (e, o) in h.events.iter().zip(&was.events) {
            assert_eq!((e.year, e.kind, e.realm, e.other, e.tile), (o.year, o.kind, o.realm, o.other, o.tile));
        }
        for (r, o) in h.realms.iter().zip(&was.realms) {
            assert_eq!((r.founded, r.fallen, &r.seats, &r.name), (o.founded, o.fallen, &o.seats, &o.name));
            assert_eq!((r.rulers[0].from, r.rulers.last().unwrap().to), (r.founded, r.fallen), "{:?}", r.rulers);
            assert!(r.rulers.windows(2).all(|p| p[0].to == Some(p[1].from)), "{:?}", r.rulers);
            assert!(
                r.rulers.iter().all(|l| l.to.is_none() == l.end.is_empty() && !l.name.is_empty()),
                "{:?}",
                r.rulers
            );
        }
        for g in reigns.iter().filter(|g| g.from.is_none() || g.from != g.to) {
            if let Some((_, why)) = h.unheard.iter().find(|u| u.0 == g.name) {
                assert!(why.ends_with('.') || why.ends_with('?'), "{why}");
                continue;
            }
            let of = |r: &&Realm| same(&r.name, &g.realm);
            let mut all = h.realms.iter().filter(of).flat_map(|r| &r.rulers).filter(|l| same(&l.name, &g.name));
            let so = |l: &Ruler| {
                g.from.is_none_or(|a| a == l.from) && g.to.is_none_or(|b| l.to.map_or(b >= h.years, |t| t == b))
            };
            assert!(all.any(so), "{g:?}");
        }
    }

    #[test]
    fn a_reign_kept_from_a_history_changes_nothing() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 600, 10, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        for step in [1, 3, 7] {
            let of =
                |r: &Realm| r.rulers.iter().map(|l| reign(&l.name, &r.name, Some(l.from), l.to)).collect::<Vec<_>>();
            let all: Vec<Reign> = plain.realms.iter().flat_map(of).step_by(step).collect();
            assert_eq!(simulate(&w, &set, &[], &with(all.clone())), plain);
            // By the short name alone, or by the year it began.
            let short = all.iter().map(|g| Reign { name: short(&g.name), ..g.clone() }).collect();
            assert_eq!(simulate(&w, &set, &[], &with(short)), plain);
            let begun = all.iter().map(|g| Reign { to: None, ..g.clone() }).collect();
            assert_eq!(simulate(&w, &set, &[], &with(begun)), plain);
        }
    }

    #[test]
    fn a_written_reign_is_so() {
        let w = world(2, Shape::Continents, 90, 60);
        let set = settings(2, 600, 10, 0.5);
        let plain = simulate(&w, &set, &[], &Author::default());
        let r = plain.realms.iter().find(|r| r.fallen.is_none() && r.founded < 200).unwrap();
        let third = &r.rulers[2];
        let pins = vec![
            reign("Mira the Red", &r.name, Some(300), Some(340)),
            reign("Oswin", &r.name.to_uppercase(), None, None),
            reign("Halla", &r.name, Some(third.from), None),
        ];
        let h = simulate(&w, &set, &[], &with(pins.clone()));
        check_reigns(&w, &h, &plain, &pins);
        assert_eq!(h.unheard, []);
        let now = &h.realms[plain.realms.iter().position(|o| o.name == r.name).unwrap()].rulers;
        assert!(now.iter().any(|l| l.name == "Halla" && l.to == third.to && l.end == third.end));
        assert_eq!((now.last().unwrap().name.as_str(), now.last().unwrap().to), ("Oswin", None));

        let fallen = plain.realms.iter().find(|r| r.fallen.is_some_and(|f| f < 500)).unwrap();
        let (land, fell) = (&fallen.name, fallen.fallen.unwrap());
        let pins = vec![
            reign("Late", land, Some(fell + 20), Some(fell + 40)),
            reign("Nobody", "Nowhere", Some(20), None),
            reign("Backward", land, Some(90), Some(40)),
            reign("Beyond", land, Some(4000), None),
            reign("One", &r.name, Some(300), Some(340)),
            reign("Two", &r.name, Some(320), Some(360)),
        ];
        let h = simulate(&w, &set, &[], &with(pins.clone()));
        check_reigns(&w, &h, &plain, &pins);
        let about: Vec<&str> = h.unheard.iter().map(|u| u.0.as_str()).collect();
        assert_eq!(about.len(), 5, "{:?}", h.unheard);
        assert!(!about.contains(&"One"));
        assert!(h.unheard.contains(&(
            "Late".into(),
            format!("{land} fell in {fell}, so Late can't have ruled it from {}.", fell + 20)
        )));
    }

    #[test]
    fn any_reigns_leave_a_history_whole() {
        let mut d = Dice::of(5, "reigns fuzz");
        for seed in 1..=12 {
            let w = world(seed, Shape::Continents, 60, 40);
            let set = settings(seed, 150 + d.below(700) as u32, 3 + d.below(9), d.roll());
            let plain = simulate(&w, &set, &[], &Author::default());
            for _ in 0..4 {
                let mut pins = Vec::new();
                for i in 0..1 + d.below(12) {
                    let r = d.pick(&plain.realms);
                    let from =
                        d.chance(0.7).then(|| (r.founded + d.below(200) as u32).saturating_sub(d.below(20) as u32));
                    let to = d.chance(0.5).then(|| from.unwrap_or(r.founded) + d.below(60) as u32);
                    let mut pin = reign(&format!("Q{i}"), &r.name, from, to);
                    if d.chance(0.3) {
                        let l = d.pick(&r.rulers);
                        pin = reign(&l.name, &r.name, d.chance(0.7).then_some(l.from), l.to.filter(|_| d.chance(0.5)));
                    }
                    if !pins.iter().any(|p: &Reign| p.name == pin.name) {
                        pins.push(pin);
                    }
                }
                let h = simulate(&w, &set, &[], &with(pins.clone()));
                check_reigns(&w, &h, &plain, &pins);
                // What came of it, kept, is the same again.
                let of = |r: &Realm| {
                    r.rulers
                        .iter()
                        .map(|l| reign(&l.name, &r.name, Some(l.from), l.to.or(Some(h.years))))
                        .collect::<Vec<_>>()
                };
                let again = simulate(&w, &set, &[], &with(h.realms.iter().flat_map(of).collect()));
                let names = |h: &History| {
                    h.realms
                        .iter()
                        .map(|r| r.rulers.iter().map(|l| (l.name.clone(), l.from, l.to)).collect())
                        .collect::<Vec<Vec<_>>>()
                };
                // Two of one name, or one crowned in the last year, can't be told apart by what is kept.
                let one = |r: &Realm| plain.realms.iter().filter(|o| o.name == r.name).count() == 1;
                let late = |r: &Realm| r.rulers.iter().any(|l| l.from == h.years);
                if plain.realms.iter().all(|r| one(r) && !late(r)) {
                    for (a, b) in names(&again).iter().flatten().zip(names(&h).iter().flatten()) {
                        assert_eq!(a, b, "{pins:?} {:?}", again.unheard);
                    }
                }
            }
        }
    }
}
