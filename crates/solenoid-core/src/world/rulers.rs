//! [[worldbuilding-pack]], [[B15]] leanCore.
//! Who ruled each realm, one after another from its founding to its fall: heirs, regents and usurpers, the houses they came
//! of, the names they earned, and how each reign ended.

use super::chance::Dice;
use super::history::Sim;
use super::names::{roman, Kind, Namer};
use super::Ruler;

/// The dice and names of every court, so that who is crowned never shifts what else happens.
pub struct Heralds {
    dice: Dice,
    namer: Namer,
}

impl Heralds {
    pub fn new(seed: u32) -> Heralds {
        Heralds { dice: Dice::of(seed, "rulers"), namer: Namer::new(seed, "rulers") }
    }
}

/// A realm's court as it stands: the house on the throne and what its ruler has done.
#[derive(Default)]
pub struct Court {
    house: String,
    /// The tile of the town it is called by, which a rename doesn't move; none for one from nowhere.
    from: Option<u32>,
    /// The first names of all who ruled it, in order.
    crowned: Vec<String>,
    /// The name of a child whose regent rules.
    heir: Option<String>,
    epithets: Vec<&'static str>,
    pub deeds: Deeds,
}

/// What a reign is remembered for.
#[derive(Default)]
pub struct Deeds {
    pub towns: u32,
    pub conquests: u32,
    pub won: u32,
    pub lost: u32,
    pub fought: bool,
    pub seat_lost: bool,
    pub provinces_lost: u32,
    pub plague: bool,
    usurped: bool,
    founded: bool,
}

/// How a reign comes to its end.
pub enum Fate {
    Time,
    KilledAt(String),
    Plague,
    OverthrownFor(String),
}

/// A ruler as the chronicle calls them: "Aalrik II of Troneheim, the Bold" is Aalrik II the Bold.
pub fn short(name: &str) -> String {
    let (base, title) = name.split_once(", ").unwrap_or((name, ""));
    let first = base.split_once(" of ").map_or(base, |b| b.0);
    if title.starts_with("the ") {
        format!("{first} {title}")
    } else {
        first.to_string()
    }
}

/// The one ruling in a year, or the last before it.
pub fn at(rulers: &[Ruler], year: u32) -> Option<&Ruler> {
    rulers.iter().rfind(|r| r.from <= year)
}

impl Sim<'_> {
    /// Whoever rules a realm now, or ruled it last.
    pub(super) fn lord(&self, r: u32) -> String {
        let realm = self.out.realms.get((r as usize).wrapping_sub(1));
        realm.and_then(|r| r.rulers.last()).map_or(String::new(), |l| short(&l.name))
    }

    pub(super) fn deeds(&mut self, r: u32) -> &mut Deeds {
        &mut self.courts[r as usize - 1].deeds
    }

    /// Crowns a new realm's first ruler, who takes the name of the town it begins at.
    pub(super) fn open_court(&mut self, r: u32) {
        let seat = self.realm(r).seat;
        self.courts.push(Court { house: self.town(seat).to_string(), from: Some(seat), ..Court::default() });
        self.deeds(r).founded = true;
        self.crown(r, None, false);
    }

    /// Adds a ruler to a realm; `first` is a name already settled on.
    fn crown(&mut self, r: u32, first: Option<String>, regent: bool) {
        let people = self.out.realms[r as usize - 1].people;
        let h = &mut self.heralds;
        let court = &mut self.courts[r as usize - 1];
        // A house gives its names again, but not from parent to child.
        let before = &court.crowned[..court.crowned.len().saturating_sub(1)];
        let again = !before.is_empty() && !regent && !court.deeds.usurped && h.dice.chance(0.4);
        let first = first.unwrap_or_else(|| if again { h.dice.pick(before).clone() } else { h.namer.person(people) });
        // A regent is not counted among those who bore the name.
        let nth = court.crowned.iter().filter(|c| **c == first).count() as u32 + 1;
        let mut name = if nth > 1 { format!("{first} {}", roman(nth)) } else { first.clone() };
        if !court.house.is_empty() {
            name = format!("{name} of {}", court.house);
        }
        if regent {
            name.push_str(", regent");
        } else {
            court.crowned.push(first);
        }
        let (from, realm) = (self.year, &mut self.out.realms[r as usize - 1]);
        realm.rulers.push(Ruler { name, from, to: None, end: String::new() });
        let mut years = 4 + h.dice.below(18) + h.dice.below(18);
        years += if h.dice.chance(0.1) { 14 } else { 0 };
        let years = if regent { 3 + h.dice.below(9) } else { years };
        self.of(r).reign_ends = from + years as u32;
    }

    /// Ends the reign of a realm's ruler this year, with the name it earned.
    pub(super) fn end_reign(&mut self, r: u32, end: String) {
        let year = self.year;
        let court = &mut self.courts[r as usize - 1];
        let deeds = std::mem::take(&mut court.deeds);
        let Some(ruler) = self.out.realms[r as usize - 1].rulers.last_mut() else { return };
        (ruler.to, ruler.end) = (Some(year), end);
        let long = year - ruler.from;
        let titles = [
            (deeds.conquests > 0, "the Conqueror"),
            (deeds.seat_lost, "the Luckless"),
            (deeds.lost > 1, "the Unready"),
            (deeds.usurped, "the Usurper"),
            (deeds.provinces_lost > 0, "the Forsaken"),
            (deeds.won > 1, "the Bold"),
            (deeds.towns > 4, "the Builder"),
            (deeds.plague, "the Mourner"),
            (long > 34, "the Old"),
            (long < 2, "the Brief"),
            (deeds.founded, "the Founder"),
            (long > 20 && !deeds.fought, "the Peaceful"),
        ];
        let earned = titles.into_iter().find(|t| t.0 && !court.epithets.contains(&t.1));
        if let Some((_, title)) = earned.filter(|_| court.heir.is_none() && self.heralds.dice.chance(0.6)) {
            ruler.name.push_str(", ");
            ruler.name.push_str(title);
            court.epithets.push(title);
        }
    }

    /// One ruler follows another: an heir, a regent for one too young, or somebody of another house.
    pub(super) fn succeed(&mut self, r: u32, fate: Fate) {
        let year = self.year;
        let Some(from) = self.out.realms[r as usize - 1].rulers.last().map(|l| l.from).filter(|f| *f < year) else {
            return;
        };
        if let Some(heir) = self.courts[r as usize - 1].heir.clone() {
            let end = match fate {
                Fate::KilledAt(town) => format!("Killed at {town}"),
                Fate::Plague => format!("Died of the plague of {year}"),
                _ => "Gave up the seals when the heir came of age".to_string(),
            };
            self.end_reign(r, end);
            self.courts[r as usize - 1].heir = None;
            self.crown(r, Some(heir), false);
        } else {
            let foe = self.wars.iter().find(|w| w.by == r || w.on == r).map(|w| w.by + w.on - r);
            let foe = foe.map(|f| self.out.realms[f as usize - 1].name.clone());
            let roll = self.heralds.dice.roll();
            let house = self.courts[r as usize - 1].house.clone();
            let old = year - from > 24;
            // How it ended, and whether the house goes on.
            let (end, lasts, usurped) = match fate {
                Fate::KilledAt(town) => (format!("Killed at {town}"), roll < 0.8, false),
                Fate::Plague => (format!("Died of the plague of {year}"), roll < 0.8, false),
                Fate::OverthrownFor(why) => (format!("Overthrown {why}"), false, true),
                Fate::Time if roll < 0.1 => (format!("Died childless, the last of the house of {house}"), false, false),
                Fate::Time if roll < 0.17 => ("Overthrown by one of the great lords".to_string(), false, true),
                Fate::Time if roll < 0.24 => ("Stepped down for an heir".to_string(), true, false),
                Fate::Time if roll < 0.32 && !old => ("Died with the heir still a child".to_string(), true, false),
                Fate::Time => match foe {
                    Some(foe) if roll < 0.62 => (format!("Killed in the war with {foe}"), true, false),
                    _ => (self.heralds.dice.pick(if old { &ENDS_OLD[..] } else { &ENDS }).to_string(), true, false),
                },
            };
            let child = end.ends_with("a child");
            self.end_reign(r, end);
            if !lasts {
                self.new_house(r);
                self.deeds(r).usurped = usurped;
            }
            if child {
                let people = self.out.realms[r as usize - 1].people;
                self.courts[r as usize - 1].heir = Some(self.heralds.namer.person(people));
            }
            self.crown(r, None, child);
        }
        let decline = (f64::from(year - self.out.realms[r as usize - 1].founded) / 1500.0).min(0.2);
        let great = if self.dice.chance(0.14) { 0.8 } else { 0.0 };
        let heir = self.dice.between(0.55, 1.45) + great - decline;
        let s = self.of(r);
        s.vigor = 0.4 * s.vigor + 0.6 * heir;
    }

    /// Where the next house comes from: another town of the realm, or somewhere nobody had heard of.
    fn new_house(&mut self, r: u32) {
        let people = self.out.realms[r as usize - 1].people;
        let old = self.courts[r as usize - 1].from;
        let towns: Vec<u32> = self.towns_of(r).into_iter().map(|t| t.1).filter(|t| Some(*t) != old).collect();
        let (house, from) = if towns.is_empty() {
            (self.heralds.namer.name(people, Kind::Town), None)
        } else {
            let tile = *self.heralds.dice.pick(&towns);
            (self.town(tile).to_string(), Some(tile))
        };
        let court = &mut self.courts[r as usize - 1];
        (court.house, court.from) = (house, from);
    }

    /// Whether something with this chance befalls a ruler.
    pub(super) fn befalls(&mut self, chance: f64) -> bool {
        self.heralds.dice.chance(chance)
    }
}

/// The plain ends more than once, since most were.
const ENDS: [&str; 15] = [
    "Died of a fever",
    "Died of a fever",
    "Died of a fever",
    "Died in bed",
    "Died in bed",
    "Died after a short illness",
    "Fell from a horse",
    "Killed hunting boar",
    "Drowned on a calm day",
    "Choked at a feast",
    "Poisoned, nobody proved by whom",
    "Died in bed",
    "Died of an old wound",
    "Went into the hills to pray and did not come back",
    "Struck by lightning",
];
const ENDS_OLD: [&str; 5] = [
    "Died in bed",
    "Died in old age",
    "Did not wake one winter morning",
    "Died after a long illness",
    "Died at table among grandchildren",
];

#[cfg(test)]
mod tests {
    use super::super::history::simulate;
    use super::super::land::{make, Making, Shape};
    use super::super::*;
    use super::*;

    fn lived(seed: u32) -> History {
        let grid = Grid { cols: 90, rows: 60 };
        let (land, north, south, warmth, wetness) = (0.35, 65.0, 5.0, 0.0, 1.0);
        let (shape, names) = (Shape::Continents, Default::default());
        let w = make(
            &Making { seed, grid, tile_km: 30.0, shape, land, north, south, warmth, wetness, names, relief: None },
            &[],
        );
        simulate(&w, &Settings { seed, years: 1000, realms: 12, conflict: 0.5 }, &[], &Author::default())
    }

    #[test]
    fn houses_last_and_fail_and_reigns_are_as_long_as_lives() {
        let h = lived(1);
        let all: Vec<&Ruler> = h.realms.iter().flat_map(|r| &r.rulers).collect();
        let mut long: Vec<u32> = all.iter().filter_map(|r| Some(r.to? - r.from)).collect();
        long.sort_unstable();
        assert!((12..=28).contains(&long[long.len() / 2]) && long[long.len() - 1] <= 60, "{long:?}");
        let house = |r: &Ruler| r.name.split_once(" of ").map(|b| b.1.split(", ").next().unwrap_or("").to_string());
        let pairs = || h.realms.iter().flat_map(|r| r.rulers.windows(2)).map(|p| house(&p[0]) == house(&p[1]));
        let kept = pairs().filter(|same| *same).count();
        assert!(kept * 2 > pairs().count() && kept < pairs().count());
        for title in ["the Conqueror", "the Peaceful", "regent"] {
            assert!(all.iter().any(|r| r.name.ends_with(title)), "nobody was {title}");
        }
    }

    #[test]
    fn the_chronicle_names_whoever_ruled_that_year() {
        let mut named = 0;
        for h in [lived(2), lived(3)] {
            for e in &h.events {
                for r in [e.realm, e.other].into_iter().filter(|r| *r != 0) {
                    let realm = &h.realms[r as usize - 1];
                    // "Aalrik II of Tarsk went to war": the name before its realm is one who reigned then.
                    for (at, _) in e.text.match_indices(&format!(" of {}", realm.name)) {
                        let reigned =
                            realm.rulers.iter().filter(|l| l.from <= e.year && l.to.is_none_or(|t| t >= e.year));
                        let known =
                            |l: &Ruler| short(&l.name.split(", the ").next().unwrap_or("").replace(", regent", ""));
                        let mut then = reigned.map(known);
                        let others = realm.rulers.iter().filter(|l| l.to.is_some_and(|t| t < e.year)).map(known);
                        let before = &e.text[..at];
                        if then.any(|l| before.ends_with(&l)) {
                            named += 1;
                        } else {
                            let ended = |l: String| before.ends_with(&format!(" {l}")) || before == l;
                            assert!(!others.into_iter().any(ended), "{}: {}", e.year, e.text);
                        }
                    }
                }
            }
        }
        assert!(named > 40, "{named}");
    }

    #[test]
    fn a_ruler_is_called_by_name_and_title() {
        assert_eq!(short("Aalrik II of Troneheim, the Bold"), "Aalrik II the Bold");
        assert_eq!(short("Wyna of Isle of Glass, regent"), "Wyna");
        assert_eq!(short("Wyna"), "Wyna");
    }
}
