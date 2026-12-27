//! [[worldbuilding-pack]], [[B15]] leanCore.
//! A history told: every event is written down here, in the names its places and realms go by, and what the author wishes
//! for is made to happen or refused with the reason (`Sim::grant`).

use super::chance::Dice;
use super::goods;
use super::ground::is_harbor;
use super::history::{kin_of, Seed, Siege, Sim, War};
use super::{Event, Happening, Wish, NONE};
use std::collections::VecDeque;

/// Picks the words, on dice of its own so that no wording changes what happens.
pub struct Words {
    dice: Dice,
    /// The phrases used last.
    said: VecDeque<&'static str>,
}

impl Words {
    pub fn of(seed: u32, part: &str) -> Words {
        Words { dice: Dice::of(seed, part), said: VecDeque::new() }
    }

    pub fn chance(&mut self, p: f64) -> bool {
        self.dice.chance(p)
    }

    /// One of `phrases`, passing over those used lately.
    pub fn pick(&mut self, phrases: &[&'static str]) -> &'static str {
        let at = self.dice.below(phrases.len());
        let fresh = (0..phrases.len()).map(|i| phrases[(at + i) % phrases.len()]).find(|p| !self.said.contains(p));
        let phrase = fresh.unwrap_or(phrases[at]);
        if self.said.len() > 12 {
            self.said.pop_front();
        }
        self.said.push_back(phrase);
        phrase
    }
}

impl Sim<'_> {
    pub(super) fn town(&self, tile: u32) -> &str {
        let standing = self.out.settlements.get(self.town_at[tile as usize] as usize);
        let last = || self.out.settlements.iter().rev().find(|s| s.tile == tile);
        standing.or_else(last).map_or("the border", |s| s.name.as_str())
    }

    fn river(&self, tile: u32) -> Option<&str> {
        let r = self.world.river[tile as usize] as usize;
        self.world.rivers.get(r.checked_sub(1)?).map(|r| r.name.as_str())
    }

    fn named(&self, r: u32) -> &str {
        self.out.realms.get((r as usize).wrapping_sub(1)).map_or("", |r| r.name.as_str())
    }

    /// Writes an event down in one of `phrases`: {us} is the realm, {them} the other, {town} and {river} those of the
    /// tile, {lord} and {foe} the two realms' rulers, {more} whatever else the phrases say. A realm's fall is followed by the wars it leaves unfinished.
    pub(super) fn tell(
        &mut self,
        kind: Happening,
        realm: u32,
        other: u32,
        tile: u32,
        phrases: &[&'static str],
        more: &str,
    ) {
        let phrase = self.words.pick(phrases);
        let (lord, foe) = (self.lord(realm), self.lord(other));
        let text = fill(phrase, |what| match what {
            "us" => self.named(realm),
            "them" => self.named(other),
            "town" => self.town(tile),
            "river" => self.river(tile).unwrap_or("river"),
            "lord" => &lord,
            "foe" => &foe,
            _ => more,
        });
        self.out.events.push(Event { year: self.year, kind, realm, other, tile, text, own: false });
        if matches!(kind, Happening::Conquest | Happening::Union | Happening::Collapse) {
            for (left, gone, goal) in std::mem::take(&mut self.cut_short) {
                // The two of them ending their own war is what was just told.
                if (left, gone) != (realm, other) {
                    self.tell_cut_short(left, gone, goal);
                }
            }
        }
    }

    pub(super) fn tell_cut_short(&mut self, left: u32, gone: u32, goal: u32) {
        let phrases: &[&str] = if self.lives(left) {
            &CUT_SHORT
        } else {
            &["Neither {us} nor {them} was left to finish the war over {town}."]
        };
        self.tell(Happening::Peace, left, gone, goal, phrases, "");
    }

    pub(super) fn tell_founding(&mut self, r: u32, seat: u32) {
        let phrases: &[&str] = match () {
            _ if self.river(seat).is_some() && self.words.chance(0.5) => &FOUNDED_ON_RIVER,
            _ if is_harbor(self.world, seat as usize) && self.words.chance(0.6) => &FOUNDED_ON_COAST,
            _ => &FOUNDED,
        };
        self.tell(Happening::Founding, r, 0, seat, phrases, "");
    }

    pub(super) fn tell_settlement(&mut self, r: u32, tile: u32) {
        let harbor = is_harbor(self.world, tile as usize);
        let river = self.river(tile).is_some() && self.words.chance(0.7);
        let good = goods::best(self.world, tile as usize);
        let phrases: &[&str] = match () {
            _ if r == 0 => &TOWN_OF_NOBODY,
            _ if good.is_some() && self.words.chance(0.6) => &TOWN_FOR_GOODS,
            _ if river && harbor => &PORT_ON_RIVER,
            _ if river => &TOWN_ON_RIVER,
            _ if harbor && self.words.chance(0.7) => &PORT,
            _ => &TOWN,
        };
        self.tell(Happening::Settlement, r, 0, tile, phrases, &good.unwrap_or_default().to_lowercase());
    }

    pub(super) fn tell_war(&mut self, r: u32, on: u32, goal: u32) {
        let river = self.river(goal).is_some() && self.words.chance(0.35);
        let good = goods::best(self.world, goal as usize);
        let phrases: &[&str] = match () {
            _ if good.is_some() && self.words.chance(0.45) => &WAR_FOR_GOODS,
            _ if kin_of(&self.out.realms, on, r) && self.words.chance(0.6) => &WAR_TO_RETAKE,
            _ if kin_of(&self.out.realms, r, on) && self.words.chance(0.6) => &WAR_ON_PARENT,
            _ if river => &["{us} and {them} went to war over the crossings of the {river} at {town}."],
            _ => &WAR,
        };
        self.tell(Happening::War, r, on, goal, phrases, &good.unwrap_or_default().to_lowercase());
    }

    // ---- the author's wishes ----

    /// Makes a wish happen at the end of its year. What it brings about draws from dice of its own, and what follows from
    /// it in later years from the history's.
    pub(super) fn grant(&mut self, wish: &Wish) -> Result<(), Refusal> {
        let before = self.out.events.len();
        std::mem::swap(&mut self.dice, &mut self.wish_dice);
        let done = self.make_happen(wish);
        std::mem::swap(&mut self.dice, &mut self.wish_dice);
        done?;
        // A siege may end in a conquest, and a war begun for it is told first.
        let new = &mut self.out.events[before..];
        let at = new.iter().rposition(|e| Some(e.kind) == wish.kind).unwrap_or(new.len().saturating_sub(1));
        if let Some(event) = new.get_mut(at) {
            event.own = true;
            if !wish.text.trim().is_empty() {
                event.text = wish.text.trim().to_string();
            }
        }
        Ok(())
    }

    fn make_happen(&mut self, wish: &Wish) -> Result<(), Refusal> {
        let year = self.year;
        if let Some(t) = wish.tile.filter(|t| *t as usize >= self.world.grid.len()) {
            return no(format!("Tile {} is off the map.", u64::from(t) + 1));
        }
        match wish.kind {
            None | Some(Happening::Note) => return self.note(wish),
            // `faith.rs` hears these once the history is done.
            Some(Happening::Revelation | Happening::Schism | Happening::Conversion) => {}
            Some(Happening::War) => {
                let by = self.need_realm(&wish.realm, "go to war")?;
                let (on, goal) = self.other_side(by, wish, "be attacked")?;
                if self.at_war(by, on) {
                    let (us, them) = (self.named(by), self.named(on));
                    return no(format!("{us} and {them} were already at war in {year}."));
                }
                let front = self.open_front(by, on)?;
                self.start_war(by, on, front, goal);
            }
            Some(Happening::Siege) => {
                let by = self.need_realm(&wish.realm, "besiege anyone")?;
                let (on, goal) = self.other_side(by, wish, "be besieged")?;
                self.besiege(by, on, goal.unwrap_or(self.realm(on).seat))?;
            }
            Some(Happening::Conquest) => {
                let by = self.need_realm(&wish.realm, "conquer anyone")?;
                let (on, _) = self.other_side(by, wish, "be conquered")?;
                self.open_front(by, on)?;
                let seat = self.realm(on).seat;
                let war = self.take_war(by, on);
                self.conquer(by, on, war.as_ref());
                self.hold(by, seat);
            }
            Some(Happening::Peace) => {
                let by = self.need_realm(&wish.realm, "make peace")?;
                let on = if wish.other.trim().is_empty() && wish.tile.is_none() {
                    let foe = self.wars.iter().find(|w| w.by == by || w.on == by).map(|w| w.by + w.on - by);
                    foe.ok_or_else(|| {
                        format!("{} wasn't at war in {year}, so there was no peace to make.", self.named(by))
                    })?
                } else {
                    self.other_side(by, wish, "make peace")?.0
                };
                let Some(war) = self.take_war(by, on) else {
                    return no(format!("{} and {} weren't at war in {year}.", self.named(by), self.named(on)));
                };
                self.make_peace(&war);
            }
            Some(Happening::Union) => {
                let r = self.need_realm(&wish.realm, "join another")?;
                let (to, _) = self.other_side(r, wish, "take in another")?;
                let seat = self.realm(r).seat;
                self.absorb(r, to);
                self.end_union(r, to);
                self.hold(to, seat);
                self.tell(Happening::Union, to, r, seat, &JOINED, "");
            }
            Some(Happening::Collapse) => {
                let r = self.need_realm(&wish.realm, "collapse")?;
                self.survey(r);
                self.collapse(r);
            }
            Some(Happening::Rebellion) => self.revolt(wish)?,
            Some(Happening::Plague) => {
                let place = self.place_of(wish, "fall sick")?;
                let port = match place {
                    Some(t) => Some(t),
                    None if wish.realm.trim().is_empty() => self.largest(|_| true),
                    None => {
                        let r = self.need_realm(&wish.realm, "fall sick")?;
                        self.largest(|t| self.owner[t as usize] == r)
                    }
                };
                let port =
                    port.ok_or_else(|| format!("There was no settlement left in {year} for a plague to begin in."))?;
                self.sicken(port);
            }
            Some(Happening::Settlement) => self.settle_where_asked(wish)?,
            Some(Happening::Founding) => self.found_where_asked(wish)?,
            Some(Happening::Abandonment) => {
                let tile = self.place_of(wish, "be abandoned")?;
                let tile = tile.ok_or_else(|| "An abandonment needs the settlement that is left empty.".to_string())?;
                let r = self.owner[tile as usize];
                if r != 0 && self.realm(r).seat == tile && self.move_seat(r).is_none() {
                    let (town, land) = (self.town(tile), self.named(r));
                    return no(format!("{town} was the only settlement of {land} in {year}, so it can't be left empty while {land} stands. Let {land} collapse first."));
                }
                self.abandon(tile, true, &ABANDONED);
            }
        }
        Ok(())
    }

    /// A line of the author's, about whoever and wherever they say.
    fn note(&mut self, wish: &Wish) -> Result<(), Refusal> {
        let anyone = |s: &Self, name: &str| s.find(name).or_else(|| s.fallen(name));
        let mut realm = 0;
        if !wish.realm.trim().is_empty() {
            realm = anyone(self, &wish.realm).ok_or_else(|| self.unknown_realm(&wish.realm, "be in a note"))?;
        }
        let (mut other, mut tile) = (0, wish.tile);
        if !wish.other.trim().is_empty() {
            let ruin = || self.out.settlements.iter().rev().find(|s| same(&s.name, &wish.other)).map(|s| s.tile);
            if let Some(town) = self.standing_town(&wish.other).or_else(ruin) {
                tile = tile.or(Some(town));
            } else {
                other = anyone(self, &wish.other).ok_or_else(|| self.unknown_town(&wish.other, "be in a note"))?;
            }
        }
        let about = [realm, other].into_iter().find(|r| *r != 0);
        let tile = tile.or(about.map(|r| self.realm(r).seat)).unwrap_or(NONE);
        let text = wish.text.trim().to_string();
        self.out.events.push(Event { year: self.year, kind: Happening::Note, realm, other, tile, text, own: true });
        Ok(())
    }

    /// Tiles for a war to be fought along. Realms that don't meet get a landing on the nearest land that can be reached.
    fn open_front(&mut self, by: u32, on: u32) -> Result<Vec<u32>, Refusal> {
        let front = self.line(by, on);
        if !front.is_empty() {
            return Ok(front);
        }
        let (owner, seat) = (&self.owner, self.realm(on).seat);
        let mut landing = None;
        self.flood.run(
            &self.ground.ways,
            &self.standing[by as usize - 1].tiles,
            |_| true,
            |t, _, _| {
                if owner[t as usize] == on && (t != seat || landing.is_none()) {
                    landing = Some(t);
                }
                landing.is_none_or(|t| t == seat)
            },
        );
        let Some(landing) = landing else {
            let (us, them) = (self.named(by), self.named(on));
            return no(format!(
                "There is no way over land or a short crossing from {us} to {them}, so their armies never met in {}.",
                self.year
            ));
        };
        if landing == seat {
            return Ok(vec![seat]);
        }
        self.give(landing, by);
        self.hold(by, landing);
        let mut front: Vec<u32> = self.ground.ways.from(landing).iter().map(|s| s.0).collect();
        front.push(landing);
        Ok(front)
    }

    /// Lets a realm govern from a tile of its own that may lie apart from the rest.
    pub(super) fn hold(&mut self, r: u32, tile: u32) {
        let far = 0.5 * self.reach(r);
        if self.owner[tile as usize] == r {
            self.of(r).outposts.push(tile);
            self.far[tile as usize] = self.far[tile as usize].min(far);
            self.survey_soon(r);
        }
    }

    /// Takes a war between two realms out of those being fought, seen as `by`'s.
    fn take_war(&mut self, by: u32, on: u32) -> Option<War> {
        let at = self.wars.iter().position(|w| (w.by, w.on) == (by, on) || (w.by, w.on) == (on, by))?;
        let mut war = self.wars.remove(at);
        if war.by != by {
            (war.by, war.on, war.gained) = (by, on, -war.gained);
            war.goal = self.realm(on).seat;
        }
        Some(war)
    }

    /// Decides a siege this year, starting the war it belongs to if there is none.
    fn besiege(&mut self, by: u32, on: u32, goal: u32) -> Result<(), Refusal> {
        if !self.at_war(by, on) {
            let front = self.open_front(by, on)?;
            self.start_war(by, on, front, Some(goal));
        }
        let Some(mut war) = self.take_war(by, on) else { return Ok(()) };
        (war.goal, war.siege) = (goal, Siege::Over);
        war.until = war.until.max(self.year + 2);
        let odds = self.power(by) / (self.power(by) + self.power(on));
        let over = self.end_siege(&mut war, odds);
        self.hold(by, goal);
        if !over {
            self.wars.push(war);
        }
        Ok(())
    }

    fn revolt(&mut self, wish: &Wish) -> Result<(), Refusal> {
        let year = self.year;
        let town = wish.tile.or_else(|| self.standing_town(&wish.other));
        let r = match town.map(|t| self.owner[t as usize]) {
            Some(owner) if wish.realm.trim().is_empty() => owner,
            _ => self.need_realm(&wish.realm, "lose a province")?,
        };
        if r == 0 {
            return no(format!("No realm held that place in {year}, so there was nobody to rise against."));
        }
        let (land, seat) = (self.named(r).to_string(), self.realm(r).seat);
        if self.size(r) < 4 {
            return no(format!("{land} was too small in {year} to lose a province."));
        }
        let lead = match town {
            Some(t) if self.owner[t as usize] != r => {
                let whose = match self.owner[t as usize] {
                    0 => "to no realm".to_string(),
                    o => format!("to {}", self.named(o)),
                };
                return no(format!("{} belonged {whose} in {year}, so it can't rise against {land}.", self.spot(t)));
            }
            Some(t) if t == seat => {
                return no(format!(
                    "{} was the seat of {land} in {year}, so it can't rise against it. Name another settlement.",
                    self.town(t)
                ));
            }
            Some(t) => t,
            None => {
                self.survey(r);
                let far = |t: &u32| if self.far[*t as usize].is_finite() { self.far[*t as usize] } else { 0.0 };
                let towns = self.towns_of(r).into_iter().map(|t| t.1).filter(|t| *t != seat);
                let farthest = towns.max_by(|a, b| far(a).total_cmp(&far(b)));
                let tiles = self.realm(r).tiles.iter().copied().filter(|t| *t != seat);
                let Some(t) = farthest.or_else(|| tiles.max_by(|a, b| far(a).total_cmp(&far(b)))) else {
                    return no(format!("{land} was too small in {year} to lose a province."));
                };
                t
            }
        };
        let name = Some(wish.other.trim()).filter(|n| town.is_none() && !n.is_empty()).map(str::to_string);
        self.free_name(name.as_deref())?;
        self.rebellion(r, Some(lead), name);
        Ok(())
    }

    fn settle_where_asked(&mut self, wish: &Wish) -> Result<(), Refusal> {
        let year = self.year;
        let r = if wish.realm.trim().is_empty() { 0 } else { self.need_realm(&wish.realm, "build a settlement")? };
        let name = Some(wish.other.trim()).filter(|n| !n.is_empty()).map(str::to_string);
        if let Some(t) = name.as_deref().and_then(|n| self.standing_town(n)) {
            return no(format!("{} already stood in {year}. Give the new settlement another name.", self.town(t)));
        }
        let tile = match wish.tile {
            Some(t) => {
                let by = self.owner[t as usize];
                self.dry(t)?;
                if self.town_at[t as usize] != NONE {
                    return no(format!("{} already stood at {} in {year}.", self.town(t), self.at(t)));
                }
                if r != 0 && by != 0 && by != r {
                    let (us, them) = (self.named(r), self.named(by));
                    return no(format!("{} belonged to {them} in {year}, so {us} can't build there.", self.spot(t)));
                }
                t
            }
            None => {
                let open = |t: &u32| self.town_at[*t as usize] == NONE && !self.world.is_water(*t as usize);
                let apart = |t: &u32| self.world.grid.within(*t as usize, 1).iter().all(|n| self.town_at[*n] == NONE);
                let site =
                    self.ground.sites.iter().copied().filter(open).find(|t| r == 0 || self.owner[*t as usize] == r);
                let spare = || self.realm(r).tiles.iter().copied().filter(open).find(apart);
                let site = site.or_else(|| if r == 0 { None } else { spare() });
                site.ok_or_else(|| match r {
                    0 => format!("There was no good place left for a settlement in {year}."),
                    r => format!("{} had no room left for a settlement in {year}.", self.named(r)),
                })?
            }
        };
        if r != 0 && self.owner[tile as usize] == 0 {
            self.give(tile, r);
            self.hold(r, tile);
        }
        if let Some(n) = &name {
            self.namer.take(n);
        }
        self.build(tile, name);
        self.tell_settlement(self.owner[tile as usize], tile);
        Ok(())
    }

    fn found_where_asked(&mut self, wish: &Wish) -> Result<(), Refusal> {
        let year = self.year;
        let name = Some(wish.realm.trim()).filter(|n| !n.is_empty()).map(str::to_string);
        self.free_name(name.as_deref())?;
        let tile = match wish.tile.or_else(|| self.standing_town(&wish.other)) {
            Some(t) => {
                self.dry(t)?;
                let by = self.owner[t as usize];
                if by != 0 && self.realm(by).seat == t {
                    let (town, them) = (self.town(t), self.named(by));
                    return no(format!("{town} was the seat of {them} in {year}, so no other realm can begin there."));
                }
                t
            }
            None if !wish.other.trim().is_empty() => return Err(self.unknown_town(&wish.other, "be a seat")),
            None => {
                let free = || self.ground.sites.iter().copied().filter(|t| self.owner[*t as usize] == 0);
                let site = free().find(|t| self.has_room(*t)).or_else(|| free().next());
                site.ok_or_else(|| {
                    format!("No good land was free in {year}. Give the new realm a column and a row to begin at.")
                })?
            }
        };
        self.found_first(&Seed { tile, year, name, pin: None, at: None, start: None });
        Ok(())
    }

    // ---- who and where a wish means ----

    fn find(&self, name: &str) -> Option<u32> {
        self.alive.iter().copied().find(|r| same(self.named(*r), name))
    }

    fn fallen(&self, name: &str) -> Option<u32> {
        (1..=self.out.realms.len() as u32).rev().find(|r| same(self.named(*r), name))
    }

    /// The tile of a settlement standing now.
    fn standing_town(&self, name: &str) -> Option<u32> {
        let towns = self.towns.iter().map(|t| &self.out.settlements[t.0]);
        towns.filter(|s| same(&s.name, name)).map(|s| s.tile).next()
    }

    fn largest(&self, among: impl Fn(u32) -> bool) -> Option<u32> {
        let towns = self.towns.iter().map(|&(t, people)| (people, self.out.settlements[t].tile));
        towns.filter(|t| among(t.1)).max_by(|a, b| a.0.total_cmp(&b.0)).map(|t| t.1)
    }

    fn need_realm(&self, name: &str, act: &'static str) -> Result<u32, Refusal> {
        if name.trim().is_empty() {
            return no(format!("Name the realm that is to {act}."));
        }
        self.find(name).ok_or_else(|| self.unknown_realm(name, act))
    }

    /// Why no realm answers to a name this year.
    fn unknown_realm(&self, name: &str, act: &'static str) -> Refusal {
        if let Some(r) = self.fallen(name) {
            let fell = self.out.realms[r as usize - 1].fallen.unwrap_or(self.year);
            return format!("{} fell in {fell}, so it can't {act} in {}.", self.named(r), self.year).into();
        }
        let known = self.alive.iter().map(|r| self.named(*r));
        let why = format!("No realm called {} stood in {}.{}", name.trim(), self.year, did_you_mean(name, known));
        Refusal { why, missing: Some((name.trim().to_string(), act)) }
    }

    fn unknown_town(&self, name: &str, act: &'static str) -> Refusal {
        let gone = self.out.settlements.iter().rev().find(|s| same(&s.name, name));
        if let Some((s, left)) = gone.and_then(|s| Some((s, s.abandoned?))) {
            return format!("{} was abandoned in {left}, so it can't {act} in {}.", s.name, self.year).into();
        }
        let known = self.towns.iter().map(|t| self.out.settlements[t.0].name.as_str());
        let why = format!("No settlement called {} stood in {}.{}", name.trim(), self.year, did_you_mean(name, known));
        Refusal { why, missing: Some((name.trim().to_string(), act)) }
    }

    /// The realm on the other side of `r`, and the settlement it is named by, if it is: a realm, a settlement or tile of
    /// one, or the neighbor `r` has the longest border with where nobody is named.
    fn other_side(&self, r: u32, wish: &Wish, act: &'static str) -> Result<(u32, Option<u32>), Refusal> {
        let (name, year) = (wish.other.trim(), self.year);
        let (other, town) = if let Some(o) = self.find(name) {
            (o, None)
        } else if let Some(t) = wish.tile.or_else(|| self.standing_town(name)) {
            let o = self.owner[t as usize];
            if o == 0 {
                return no(format!("{} belonged to no realm in {year}.", self.spot(t)));
            }
            (o, Some(t).filter(|t| self.town_at[*t as usize] != NONE))
        } else if name.is_empty() {
            let beside = self.beside(r).into_iter().max_by_key(|b| (b.1, std::cmp::Reverse(b.0)));
            let Some((o, _)) = beside else {
                return no(format!("{} had no neighbor in {year}. Name the other realm.", self.named(r)));
            };
            (o, None)
        } else {
            let known = self.alive.iter().map(|r| self.named(*r));
            let towns = self.towns.iter().map(|t| self.out.settlements[t.0].name.as_str());
            let mut refusal = self.unknown_realm(name, act);
            if refusal.missing.is_some() {
                let mean = did_you_mean(name, known.chain(towns));
                refusal.why = format!("No realm or settlement called {name} stood in {year}.{mean}");
            }
            return Err(refusal);
        };
        if other == r {
            return match town {
                Some(t) => no(format!("{} already belonged to {} in {year}.", self.town(t), self.named(r))),
                None => no(format!("The other side can't be {} too.", self.named(r))),
            };
        }
        Ok((other, town))
    }

    /// The settlement a wish is about, by its name or its tile; `None` where it says neither.
    fn place_of(&self, wish: &Wish, act: &'static str) -> Result<Option<u32>, Refusal> {
        if let Some(t) = wish.tile {
            if self.town_at[t as usize] == NONE {
                return no(format!("No settlement stood at {} in {}.", self.at(t), self.year));
            }
            return Ok(Some(t));
        }
        if wish.other.trim().is_empty() {
            return Ok(None);
        }
        self.standing_town(&wish.other).map(Some).ok_or_else(|| self.unknown_town(&wish.other, act))
    }

    fn free_name(&mut self, name: Option<&str>) -> Result<(), Refusal> {
        let Some(name) = name else { return Ok(()) };
        if let Some(r) = self.find(name) {
            let (land, year) = (self.named(r), self.year);
            return no(format!("{land} already stood in {year}. Give the new realm another name."));
        }
        self.namer.take(name);
        Ok(())
    }

    fn dry(&self, tile: u32) -> Result<(), Refusal> {
        if self.world.is_water(tile as usize) {
            return no(format!("There is water at {}.", self.at(tile)));
        }
        Ok(())
    }

    fn at(&self, tile: u32) -> String {
        let (col, row) = self.world.grid.at(tile as usize);
        format!("column {}, row {}", col + 1, row + 1)
    }

    /// A settlement's name, or where a tile without one is; begins a sentence.
    fn spot(&self, tile: u32) -> String {
        if self.town_at[tile as usize] != NONE {
            return self.town(tile).to_string();
        }
        self.at(tile).replacen('c', "C", 1)
    }

    /// The sentence for a refusal, once the whole history is known: a name nobody bore yet may be borne later.
    pub(super) fn explain(&self, refusal: Refusal, year: u32) -> String {
        let Some((name, act)) = refusal.missing else { return refusal.why };
        let realms = self.out.realms.iter().map(|r| (&r.name, r.founded));
        let towns = self.out.settlements.iter().map(|s| (&s.name, s.founded));
        match realms.chain(towns).find(|(n, founded)| *founded > year && same(n, &name)) {
            Some((n, founded)) => format!("{n} wasn't founded until {founded}, so it can't {act} in {year}."),
            None => refusal.why,
        }
    }
}

/// A phrase with each {word} in it replaced by what `named` says it stands for.
pub fn fill<'a>(phrase: &str, named: impl Fn(&str) -> &'a str) -> String {
    let mut text = String::new();
    for piece in phrase.split('{') {
        match piece.split_once('}') {
            Some((what, rest)) => text.extend([named(what), rest]),
            None => text.push_str(piece),
        }
    }
    text
}

/// Why a wish can't happen.
pub struct Refusal {
    why: String,
    /// The name nobody bore that year, and what it was to do.
    missing: Option<(String, &'static str)>,
}

impl From<String> for Refusal {
    fn from(why: String) -> Refusal {
        Refusal { why, missing: None }
    }
}

fn no<T>(why: String) -> Result<T, Refusal> {
    Err(why.into())
}

pub fn same(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}

/// " Did you mean Tarsk?" where a known name is a slip or two away, and nothing where none is.
pub fn did_you_mean<'a>(name: &str, known: impl Iterator<Item = &'a str>) -> String {
    let name = name.trim().to_lowercase();
    let far = known.map(|k| (strsim::osa_distance(&name, &k.to_lowercase()), k)).min_by_key(|k| k.0);
    let slips = if name.chars().count() > 4 { 2 } else { 1 };
    far.filter(|f| f.0 <= slips).map_or(String::new(), |f| format!(" Did you mean {}?", f.1))
}

pub fn years(n: u32) -> String {
    if n < 2 {
        "a year".to_string()
    } else {
        format!("{n} years")
    }
}

/// "A", "A and B" or "A, B and C".
pub fn listed(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

// ---- the phrases (`Sim::tell`) ----

pub const FOUNDED: [&str; 5] = [
    "{lord} founded {us} at {town}.",
    "The clans around {town} chose a common ruler and called their country {us}.",
    "A hall was raised at {town}, the first seat of {us}.",
    "Herders and farmers around {town} swore to defend one another, and {us} began.",
    "{lord}, a captain with no title, took {town} and called the land {us}.",
];
pub const FOUNDED_ON_RIVER: [&str; 3] = [
    "The villages along the {river} joined under {lord} at {town}, and {us} began.",
    "{us} grew up around {town}, where the {river} could be crossed.",
    "The families who shared the water of the {river} made {town} the seat of {us}.",
];
pub const FOUNDED_ON_COAST: [&str; 3] = [
    "The fishing towns around {town} joined together as {us}.",
    "Ships landed settlers at {town}, and {us} was founded.",
    "Traders at the harbor of {town} raised a fleet and a flag, and {us} began.",
];
pub const TOWN: [&str; 5] = [
    "Settlers from {us} founded {town}.",
    "{town} was founded where two roads of {us} met.",
    "A market town, {town}, was given its charter by {us}.",
    "{us} cleared the land around {town} and gave it to old soldiers.",
    "Pilgrims in {us} built a shrine at {town}, and a town grew around it.",
];
pub const TOWN_FOR_GOODS: [&str; 5] = [
    "{us} founded {town} for its {more}.",
    "{town} grew up around its {more}, and {us} was quick to tax it.",
    "Traders in {more} from {us} built {town}.",
    "{lord} of {us} gave a charter to {town} in return for a tenth of its {more}.",
    "The {more} at {town} drew people from all over {us}, and the camp became a town.",
];
pub const TOWN_ON_RIVER: [&str; 4] = [
    "A bridge over the {river} grew into the town of {town}.",
    "Farmers from {us} settled {town} on the {river}.",
    "Mills on the {river} drew people to {town}.",
    "{us} built {town} to guard a ford on the {river}.",
];
pub const PORT: [&str; 4] = [
    "{us} opened a harbor at {town}.",
    "Fishermen from {us} made their winter camp at {town} a town.",
    "{us} built {town} to have a port of its own on that coast.",
    "A lighthouse went up at {town}, and ships from {us} began to call there.",
];
pub const PORT_ON_RIVER: [&str; 3] = [
    "{us} built the port of {town} on the {river}.",
    "Boats from the {river} met ships from the sea at {town}, the newest port of {us}.",
    "Merchants from {us} founded {town} where the {river} meets the sea.",
];
pub const WAR: [&str; 10] = [
    "{us} went to war with {them} over {town}.",
    "Riders from {us} raided {town}, and {them} answered with an army.",
    "{lord} of {us} claimed {town} by an old marriage and invaded {them}.",
    "The murder of an envoy from {us} at {town} brought war with {them}.",
    "{us} crossed the border of {them} at harvest and made for {town}.",
    "A quarrel between {lord} of {us} and {foe} of {them} over tolls at {town} became a war.",
    "{lord} of {us} declared war on {them} and marched on {town}.",
    "{them} refused to hand back {town}, and {us} came to take it.",
    "Exiles from {town} talked {us} into a war with {them}.",
    "{us} wanted the fields around {town}, and sent an army into {them} to get them.",
];
pub const WAR_FOR_GOODS: [&str; 6] = [
    "{us} and {them} went to war over the {more} of {town}.",
    "{lord} of {us} wanted the {more} of {town}, and {foe} of {them} would not sell.",
    "{them} shut its {more} at {town} to buyers from {us}, and {lord} sent an army to open the trade.",
    "The price of {more} from {town} doubled in a year, and {us} marched on {them} over it.",
    "{lord} promised the soldiers of {us} a share in the {more} of {town}, and led them into {them}.",
    "Traders in {more} from {us} were killed at {town}, and {lord} went to war with {them}.",
];
pub const WAR_TO_RETAKE: [&str; 3] = [
    "{lord} of {us} marched to take back {them}, which {us} had never stopped calling its own.",
    "{us} sent an army to {town} to end the independence of {them}.",
    "{us} demanded that {them} return to its old obedience, and went to war when it would not.",
];
pub const WAR_ON_PARENT: [&str; 3] = [
    "{lord} led {us} to war with {them}, its old master.",
    "{us} invaded {them}, saying that {town} should have been its own from the start.",
    "Old grudges sent {us} to war against {them}, the realm it came from.",
];
pub const SIEGE_FAILED: [&str; 5] = [
    "{town} held out behind its walls until the army of {us} ran out of bread.",
    "{us} besieged {town}, but fever in the camp broke the siege.",
    "A relief army from {them} drove {us} from the walls of {town}.",
    "{town} would not open its gates, and {us} went home empty-handed.",
    "Winter came before {town} gave in, and {us} burned its siege engines and left.",
];
pub const TOWN_TAKEN: [&str; 5] = [
    "{town} fell to {us} after a long siege.",
    "{lord} of {us} starved {town} into surrender.",
    "The walls of {town} were breached, and {us} took the town from {them}.",
    "{town} opened its gates to {us} and was spared.",
    "{us} cut off the water of {town} and took it from {them} within a month.",
];
pub const CAPITAL_TAKEN: [&str; 3] = [
    "{town} fell to {us}, and the court of {them} fled to {more}.",
    "{us} took {town}, the capital of {them}, and {foe} ruled from {more} from then on.",
    "The gates of {town} were opened at night, and {them} lost its capital to {us} and moved it to {more}.",
];
pub const CONQUEST: [&str; 6] = [
    "{them} fell to {us} after {more} of war.",
    "{us} took {town}, and {them} was no more.",
    "{foe}, the last ruler of {them}, gave up the keys of {town}, and the land passed to {us}.",
    "{us} conquered {them} and sent its own governor to {town}.",
    "With {town} taken, the lords of {them} knelt to {lord} of {us}.",
    "{us} pulled down the walls of {town}, and {them} was divided among its officers.",
];
/// As `CAPITAL_TAKEN` and `CONQUEST`, where the ruler died of it.
pub const CAPITAL_TAKEN_AND_RULER: [&str; 3] = [
    "{foe} of {them} died on the walls of {town} when {us} took it, and the court fled to {more}.",
    "{town} fell to {us}, {foe} was found among the dead, and {them} was ruled from {more} from then on.",
    "{lord} of {us} took {town} and killed {foe}, but {them} fought on from {more}.",
];
pub const CONQUEST_AND_RULER: [&str; 4] = [
    "{foe}, the last ruler of {them}, was killed when {us} took {town}.",
    "{them} ended with {foe}, who died at {town} rather than kneel to {lord} of {us}.",
    "{lord} of {us} took {town}, and {them} died with {foe}.",
    "{us} hung the arms of {foe} over the gate of {town}, and {them} was no more.",
];
pub const PEACE_AS_BEFORE: [&str; 5] = [
    "{us} and {them} made peace after {more}, with the border where it had been.",
    "Neither {us} nor {them} could win, and they agreed to stop.",
    "{lord} of {us} and {foe} of {them} swore peace, with nothing to show for {more} of war.",
    "Worn out, {us} and {them} went back to their old border.",
    "{us} and {them} traded prisoners at {town} and called the war over.",
];
pub const PEACE_FOR_TOWN: [&str; 4] = [
    "{them} gave up {town} to {us} for peace.",
    "Peace left {town} and the country around it to {us}.",
    "{us} and {them} made peace after {more}, and {us} kept {town}.",
    "{foe} of {them} signed a treaty that gave {town} to {us}.",
];
pub const PEACE_FOR_LAND: [&str; 5] = [
    "{us} and {them} made peace, and the new border favored {more}.",
    "The war over {town} ended with {more} the stronger.",
    "{us} and {them} made peace, and the loser's border country went to {more}.",
    "{us} and {them} laid down their arms, with {more} holding most of what had been fought over.",
    "Envoys from {us} and {them} drew a new border, much of it where {more} wanted it.",
];
pub const REBELLION: [&str; 7] = [
    "{town} rose against {them}, and the country around it became {us}.",
    "The governors at {town} stopped sending their taxes to {them} and called their province {us}.",
    "{lord} broke {us} away from {them} at {town}.",
    "After three bad harvests {town} threw out the officers of {them}, and {us} was born.",
    "A disputed succession in {them} left {town} to crown {lord}, the first ruler of {us}.",
    "The far provinces of {them} swore a new oath at {town} and took the name {us}.",
    "A new tax was read out at {town}, and by winter {us} was free of {them}.",
];
pub const CUT_OFF: [&str; 2] = [
    "Cut off from the rest of {them}, {us} chose {lord} to rule it from {town}.",
    "With the road to {them} lost, the people around {town} founded {us}.",
];
pub const DIVIDED: [&str; 4] = [
    "{us} broke into {more}.",
    "{lord} was driven out of {town}, and {us} was divided into {more}.",
    "Years of quarreling at {town} ended {us}, and its generals set up {more}.",
    "The army of {us} went unpaid and marched home, and {more} rose in its place.",
];
pub const WITHERED: [&str; 3] = [
    "The court at {town} stood empty after {lord}, and {us} was no more.",
    "{us} faded away as its people drifted off or stopped answering to {town}.",
    "No one came to be crowned at {town}, and the lands of {us} went back to their villages.",
];
pub const JOINED: [&str; 4] = [
    "The heirs of {them} and {us} married, and the two were ruled as one.",
    "{foe} of {them} swore loyalty to {lord} of {us} in return for protection.",
    "The council at {town} voted to join {us}, and {them} came to an end.",
    "{foe}, the last ruler of {them}, left the crown to {lord} of {us}.",
];
pub const PLAGUE: [&str; 4] = [
    "A sickness came ashore at {town} and killed {more} of the people it reached.",
    "The spotted fever broke out in {town} and spread along every road for three summers.",
    "The gray death began at {town}, and {more} of the people there died of it.",
    "Plague struck {town} and the lands around it, and fields went unplowed for a generation.",
];
pub const ABANDONED: [&str; 5] = [
    "The last families left {town}, {more} after it was founded.",
    "The wells at {town} went bad, and the town was abandoned.",
    "{town} burned and was not rebuilt.",
    "Trade found another road, and {town} was given up to the weeds.",
    "The young people of {town} moved away, and after {more} nobody was left.",
];
pub const TOWN_OF_NOBODY: [&str; 3] = [
    "Families from many places settled {town}, which answered to no realm.",
    "{town} was built on land no realm held.",
    "Traders and runaways made a town of their own at {town}.",
];
pub const CUT_SHORT: [&str; 4] = [
    "With {them} gone, the war over {town} ended and {us} called its soldiers home.",
    "Nobody was left to sign for {them}, and {us} simply stopped fighting over {town}.",
    "The end of {them} was also the end of its war with {us}.",
    "{us} had no enemy left at {town} once {them} was gone, and put away its banners.",
];
pub const TREATY_FOR_TOWN: [&str; 5] = [
    "{town} went to {us} from {them} as part of a wedding.",
    "{them} sold {town} and the land around it to {us} to pay its debts.",
    "The people of {town} asked to be ruled by {us}, and {them} let them go.",
    "{us} and {them} asked a judge from abroad who should have {town}, and it went to {us}.",
    "{them} gave {town} to {us} in thanks for grain sent in a hungry year.",
];
pub const TREATY_FOR_LAND: [&str; 4] = [
    "{us} and {them} met near {town} to settle their border, and most of the disputed land went to {us}.",
    "A marriage between their houses brought {lord} of {us} the country of {them} toward {town}.",
    "{them} let {us} have pastures toward {town} that nobody had farmed for years.",
    "Surveyors from {us} and {them} marked out a new border toward {town}, to the good of {us}.",
];
