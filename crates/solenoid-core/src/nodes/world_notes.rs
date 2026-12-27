//! [[B1]] obsidianBet, [[worldbuilding-pack#The vault and the map]]: the author's notes read into a world, and what they keep
//! of it written back. What a note says is true, and what it doesn't say is made up.

use super::verbs::nullish;
use super::world::{blank_or, column, frame, happening, trace_name, wish, MOST_YEARS, TRACES};
use super::{err, Call, Cv, Frame};
use crate::error_value::ErrorCode;
use crate::excel_functions::{value_text, V};
use crate::frame::FrameColType;
use crate::jsnum::trim_space;
use crate::world::chance::Dice;
use crate::world::hex::Grid;
use crate::world::names::{tell, Renames};
use crate::world::property::inside_of;
use crate::world::{
    Event, FaithPin, Find, Happening, History, Known, Pin, Pinned, Place, Quest, Reign, Settlement, Trace, Wish, World,
    NONE,
};
use serde_json::Value as Json;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

const TEXT: FrameColType = FrameColType::String;
const NUMBER: FrameColType = FrameColType::Number;

/// What people call a thing in a note's `type`, a tag or a folder, by what it is here.
const WORDS: [(&str, &[&str]); 11] = [
    (
        "realm",
        &[
            "realm",
            "kingdom",
            "country",
            "nation",
            "state",
            "empire",
            "duchy",
            "republic",
            "queendom",
            "principality",
            "county",
            "land and people",
            "power",
        ],
    ),
    (
        "settlement",
        &[
            "settlement",
            "town",
            "city",
            "village",
            "hamlet",
            "port",
            "capital",
            "harbor",
            "harbour",
            "city-state",
            "colony",
        ],
    ),
    ("river", &["river", "stream"]),
    ("landmass", &["landmass", "continent", "island", "isle"]),
    (
        "place",
        &[
            "place",
            "location",
            "landmark",
            "site",
            "dungeon",
            "ruin",
            "tower",
            "castle",
            "cave",
            "temple",
            "tomb",
            "shrine",
            "keep",
            "fort",
            "point of interest",
            "poi",
            "lair",
            "camp",
        ],
    ),
    // What the map gives that a history makes and an author only keeps.
    ("find", &["find"]),
    (
        "ruler",
        &[
            "ruler",
            "king",
            "queen",
            "emperor",
            "empress",
            "monarch",
            "sovereign",
            "duke",
            "duchess",
            "regent",
            "sultan",
        ],
    ),
    ("quest", &["quest", "hook", "adventure", "plot hook", "mission", "job", "rumor", "rumour"]),
    ("faith", &["religion", "faith", "cult", "creed", "church of", "pantheon"]),
    ("building", &["building"]),
    ("event", &["event", "battle", "war", "history", "happening", "disaster"]),
];

/// Words that say what a thing is in its `type`, and too little in a tag or a folder, which are about other things too.
const VAGUE: [&str; 17] = [
    "power",
    "state",
    "site",
    "history",
    "keep",
    "war",
    "camp",
    "location",
    "stream",
    "land and people",
    "disaster",
    "job",
    "hook",
    "mission",
    "rumor",
    "rumour",
    "church of",
];

fn plain_word(word: &str) -> String {
    word.trim().trim_start_matches('#').rsplit('/').next().unwrap_or(word).to_lowercase()
}

fn one_of(word: &str) -> String {
    if let Some(w) = word.strip_suffix("ies") {
        return format!("{w}y");
    }
    word.strip_suffix('s').unwrap_or(word).to_string()
}

fn kind_of(word: &str) -> Option<&'static str> {
    let word = plain_word(word);
    let says = |w: &str| WORDS.iter().find(|(_, all)| all.contains(&w)).map(|(k, _)| *k);
    says(&word).or_else(|| says(&one_of(&word)))
}

/// What a `type` says in a few words: "ruined city", "Town (walled)". The last that says something is what it is.
fn kind_of_phrase(phrase: &str) -> Option<&'static str> {
    let words: Vec<&str> = phrase.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    let last = || words.iter().rev().find_map(|w| kind_of(w));
    kind_of(phrase).or_else(|| last().filter(|_| words.len() <= 3))
}

/// Whether a note is about how a vault is kept and not about a thing: a template, an index, a folder's own note.
fn is_furniture(n: &Note) -> bool {
    let (path, name) = (n.words("path").to_lowercase(), n.words("name").to_lowercase());
    path.rsplit_once('/').is_some_and(|(dir, _)| dir.split('/').any(|d| d.contains("template")))
        || name.starts_with('_')
}

/// A note about something in a world: Vault Folder's row, read by the names its properties have there.
pub(super) struct Note {
    pub kind: String,
    pub name: String,
    pub path: String,
    /// The name the thing was made with, or the note's own where it doesn't say.
    pub made: String,
    pub says_made: bool,
    cells: HashMap<String, Cv>,
}

impl Note {
    /// A property's words; one written as a link gives what it links to.
    pub fn words(&self, key: &str) -> String {
        let text = match self.cells.get(key) {
            // Of a list, the first that says something.
            Some(Cv::V(V::List(items))) => match items.iter().find(|v| !nullish(v)) {
                Some(v) => trim_space(&value_text(v)).to_string(),
                None => return String::new(),
            },
            Some(Cv::V(v)) if !nullish(v) && !matches!(v, V::Err(_)) => trim_space(&value_text(v)).to_string(),
            _ => return String::new(),
        };
        let Some(link) = text.strip_prefix("[[").and_then(|t| t.strip_suffix("]]")) else { return text };
        let to = link.split(['|', '#']).next().unwrap_or(link);
        to.rsplit('/').next().unwrap_or(to).trim_end_matches(".md").to_string()
    }

    /// The first of these properties that says something.
    fn first(&self, keys: &[&str]) -> String {
        keys.iter().map(|k| self.words(k)).find(|w| !w.is_empty()).unwrap_or_default()
    }

    pub fn number(&self, key: &str) -> Option<f64> {
        match self.cells.get(key) {
            Some(Cv::V(V::Num(n))) if n.is_finite() => Some(*n),
            // A property that is text in one note is text in the whole column.
            Some(Cv::V(V::Str(s))) => s.trim().parse().ok().filter(|n: &f64| n.is_finite()),
            _ => None,
        }
    }

    fn tags(&self) -> Vec<String> {
        match self.cells.get("tags") {
            Some(Cv::V(V::List(items))) => items.iter().filter(|v| !nullish(v)).map(value_text).collect(),
            Some(Cv::V(v)) if !nullish(v) => value_text(v).split([',', ' ']).map(String::from).collect(),
            _ => Vec::new(),
        }
    }

    /// Every word of a property, one or a list of them.
    fn each(&self, key: &str) -> Vec<String> {
        match self.cells.get(key) {
            Some(Cv::V(V::List(items))) => items.iter().filter(|v| !nullish(v)).map(value_text).collect(),
            _ => Some(self.words(key)).filter(|w| !w.is_empty()).into_iter().collect(),
        }
    }

    /// The words that say what it is: its `type`, or `kind` or `category`.
    fn types(&self) -> Vec<String> {
        ["type", "kind", "category"].iter().map(|k| self.each(k)).find(|w| !w.is_empty()).unwrap_or_default()
    }

    /// The first of these properties that says anything, as a year: `120`, `around 120`, `120 AC`. `Err` for one that can't be
    /// a year of a history.
    fn year_said(&self, keys: &[&str]) -> Option<Result<u32, String>> {
        let key = keys.iter().find(|k| self.cells.get(**k).is_some_and(|c| !c.is_nullish()))?;
        let text = self.words(key);
        let runs: Vec<&str> = text.split(|c: char| !c.is_ascii_digit()).filter(|d| !d.is_empty()).collect();
        let before = text.trim_start().starts_with('-');
        let year = match self.number(key) {
            Some(y) => Some(y).filter(|y| *y >= 0.0 && *y <= MOST_YEARS),
            None if runs.len() == 1 && !before => runs[0].parse().ok().filter(|y| *y <= MOST_YEARS),
            None => None,
        };
        let why = || format!("{key} is \"{text}\", which isn't a year from 0 to {MOST_YEARS}");
        Some(year.map(|y| y as u32).ok_or_else(why))
    }

    fn year(&self, keys: &[&str]) -> Option<u32> {
        self.year_said(keys).and_then(Result::ok)
    }

    /// The same, with a line for one that isn't a year.
    fn year_or_line(&self, keys: &[&str], lines: &mut Vec<String>) -> Option<u32> {
        self.year_said(keys).and_then(|y| y.map_err(|why| lines.push(format!("{}: {why}", self.path))).ok())
    }

    /// What it is written to be near, by name.
    fn near(&self) -> String {
        let place = Some(self.words("location")).filter(|l| l.chars().any(char::is_alphabetic));
        Some(self.words("near")).filter(|w| !w.is_empty()).or(place).unwrap_or_default()
    }

    /// The tile it says, with a line for one that can't be: the thing is there all the same, where it suits it.
    fn tile_or_line(&self, g: Grid, lines: &mut Vec<String>) -> Option<u32> {
        self.tile(g).and_then(|t| t.map_err(|why| lines.push(format!("{}: {why}", self.path))).ok())
    }

    /// The tile a note says it is on: a column and a row, or both in one as `location: 45, 12`; `Err` where it is off the map
    /// or says half, and `None` where it doesn't say.
    fn tile(&self, g: Grid) -> Option<Result<u32, String>> {
        let here = |col: f64, row: f64| {
            let off = || format!("column {col}, row {row} is off a map of {} by {}", g.cols, g.rows);
            Some(g.tile(col as i32 - 1, row as i32 - 1).map(|t| t as u32).ok_or_else(off))
        };
        let said = |k: &str| self.cells.get(k).is_some_and(|c| !c.is_nullish());
        match (self.number("column"), self.number("row")) {
            (Some(col), Some(row)) => return here(col, row),
            _ if said("column") || said("row") => return Some(Err("it needs a column and a row, both numbers".into())),
            _ => {}
        }
        let text = self.each("location").join(", ");
        let digits: Vec<f64> = text.split(|c: char| !c.is_ascii_digit()).filter_map(|d| d.parse().ok()).collect();
        match digits[..] {
            [col, row] => here(col, row),
            // The name of somewhere it is near.
            _ if text.chars().any(char::is_alphabetic) || text.is_empty() => None,
            _ => Some(Err(format!("location is \"{text}\", which isn't a column and a row"))),
        }
    }
}

const READ: [&str; 49] = [
    "name",
    "path",
    "folder",
    "tags",
    "type",
    "kind",
    "category",
    "made",
    "year",
    "event",
    "realm",
    "other",
    "text",
    "column",
    "row",
    "location",
    "near",
    "leads to",
    "from",
    "to",
    "founded",
    "capital",
    "since",
    "people",
    "harbor",
    "date",
    "summary",
    "ended",
    "ruler",
    "religion",
    "faith",
    "god",
    "deity",
    "holds sacred",
    "founder",
    "faded",
    "broke from",
    "holy place",
    "giver",
    "asked by",
    "goal",
    "about",
    "reward",
    "against",
    "otherwise",
    "secret",
    "creed",
    "reign",
    "note-body",
];

/// The notes of these kinds, and a line for each that repeats another.
pub(super) fn notes_in(c: &mut Call, kinds: &[&str]) -> Result<(Vec<Note>, Vec<String>), V> {
    let cube = match super::frames::card(c, "notes") {
        Cv::Cube(k) => k,
        Cv::V(e @ V::Err(_)) => return Err(e),
        v if v.is_nullish() => return Ok(Default::default()),
        _ => return Err(not_notes(c)),
    };
    // A property is one whatever case it is written in; a folder's own columns come first.
    let find = |name: &str| {
        let same = |x: &&super::CubeColumn| x.name.eq_ignore_ascii_case(name);
        cube.columns.iter().find(|x| x.name == name).or_else(|| cube.columns.iter().find(same))
    };
    let read: Vec<(&str, Option<&super::CubeColumn>)> = READ.iter().map(|k| (*k, find(k))).collect();
    if !["name", "path"].iter().all(|n| cube.columns.iter().any(|x| x.name == *n)) {
        return Err(not_notes(c));
    }
    let (mut out, mut lines, mut seen) = (Vec::<Note>::new(), Vec::new(), HashSet::new());
    let mut alone = 0;
    for i in 0..cube.columns.iter().map(|x| x.cells.len()).max().unwrap_or(0) {
        let cell = |x: &Option<&super::CubeColumn>| x.and_then(|x| x.cells.get(i)).cloned().unwrap_or(Cv::NULL);
        let cells: HashMap<String, Cv> = read.iter().map(|(k, x)| (k.to_string(), cell(x))).collect();
        let mut note = Note {
            kind: String::new(),
            name: String::new(),
            path: String::new(),
            made: String::new(),
            says_made: false,
            cells,
        };
        let Some(kind) = what(&note) else {
            alone += 1;
            continue;
        };
        note.kind = kind.into();
        (note.name, note.path, note.made) = (note.words("name"), note.words("path"), note.words("made"));
        if !kinds.contains(&kind) || note.name.is_empty() {
            continue;
        }
        note.says_made = !note.made.is_empty();
        if note.made.is_empty() {
            note.made = note.name.clone();
        }
        let own = kind == "place" || (kind == "event" && !note.says_made);
        let same = match own {
            true => note.path.clone(),
            // Two realms may each have had a Rogerd.
            _ if kind == "ruler" => format!("{}\n{}", note.made, note.words("realm")),
            _ => note.made.clone(),
        };
        if seen.insert((note.kind.clone(), same)) {
            out.push(note);
        } else {
            lines.push(format!("{}: another note is about the same {}", note.path, note.kind));
        }
    }
    let read = if out.len() == 1 { "1 note read".into() } else { format!("{} notes read", out.len()) };
    let rest = if alone > 0 { format!(", {alone} about something else") } else { String::new() };
    c.show("cachedRead", V::str(&(read + &rest)));
    Ok((out, lines))
}

/// What a note is about: its `type`, or `kind` or `category`; or else a tag; or else the folder it is in.
fn what(n: &Note) -> Option<&'static str> {
    if is_furniture(n) {
        return None;
    }
    let said = n.types();
    if !said.is_empty() {
        return said.iter().find_map(|w| kind_of_phrase(w));
    }
    let clear =
        |w: &String| !VAGUE.contains(&plain_word(w).as_str()) && !VAGUE.contains(&one_of(&plain_word(w)).as_str());
    let (folder, name) = (n.words("folder"), n.words("name").to_lowercase());
    // "Towns/Towns.md" and "Towns/Index.md" are about the folder.
    let its_own = ["index", "readme", "contents"].contains(&name.as_str()) || plain_word(&folder) == name;
    let of_folder = || Some(folder.clone()).filter(clear).filter(|_| !its_own).and_then(|f| kind_of(&f));
    n.tags().iter().filter(|t| clear(t)).find_map(|t| kind_of(t)).or_else(of_folder)
}

fn not_notes(c: &Call) -> V {
    err(ErrorCode::Value, format!("\"{}\" takes the \"Cube\" from \"Vault Folder\"", c.label("notes")))
}

/// The events notes ask for, each by its path; one that can't be read gets a line.
pub(super) fn events_of(notes: &[Note], g: Grid, lines: &mut Vec<String>) -> Vec<(String, Wish)> {
    let mut out = Vec::new();
    for n in notes.iter().filter(|n| n.kind == "event" && !n.says_made) {
        // Its words are its `text`, or else what the note is called, but for a kind nobody knows: that is a slip.
        let said = n.types().into_iter().next().unwrap_or_default();
        let word = Some(n.words("event")).filter(|w| !w.is_empty());
        let word = word.or_else(|| happening(&said).map(|_| said.clone())).unwrap_or_default();
        let text = n.first(&["text", "summary"]);
        let plain = word.is_empty() || word.eq_ignore_ascii_case("note") || happening(&word).is_some();
        let text = if text.is_empty() && plain { n.name.clone() } else { text };
        let year = n.year_or_line(&["year", "date", "since", "founded"], lines).map(f64::from);
        if year.is_none() && lines.last().is_some_and(|l| l.starts_with(&format!("{}: ", n.path))) {
            continue;
        }
        let other = Some(n.words("other")).filter(|w| !w.is_empty()).unwrap_or_else(|| n.first(&["near", "location"]));
        let word = if word.is_empty() { "Note".into() } else { word };
        match wish(g, year, [word, n.words("realm"), other, text]) {
            Ok(w) => out.push((n.path.clone(), w)),
            Err(why) => lines.push(format!("{}: {why}", n.path)),
        }
    }
    // A realm or a town its note says ended, did.
    for n in notes.iter().filter(|n| !n.says_made && ["realm", "settlement"].contains(&n.kind.as_str())) {
        let Some(year) = n.year_or_line(&["ended"], lines) else { continue };
        let (word, realm, other) = match n.kind.as_str() {
            "realm" => ("Collapse", n.name.clone(), String::new()),
            _ => ("Abandonment", String::new(), n.name.clone()),
        };
        match wish(g, Some(f64::from(year)), [word.into(), realm, other, String::new()]) {
            Ok(w) => out.push((n.path.clone(), w)),
            Err(why) => lines.push(format!("{}: {why}", n.path)),
        }
    }
    out
}

/// Events kept from a history: one this history has too is already told, and one it hasn't is a line of its chronicle, so
/// what was kept stays, and never happens twice.
pub(super) fn keep_events(notes: &[Note], g: Grid, h: &mut History, lines: &mut Vec<String>) {
    for n in notes.iter().filter(|n| n.kind == "event" && n.says_made) {
        let Some(year) = n.year_or_line(&["year"], lines) else { continue };
        if year > h.years {
            lines.push(format!("{}: the history ends in {}", n.path, h.years));
            continue;
        }
        let tile = n.tile(g).and_then(Result::ok).unwrap_or(NONE);
        let kind = happening(&n.words("event")).unwrap_or(Happening::Note);
        // The same thing, told in the names of today: its kind, its place and its year say so where its sentence can't.
        let same =
            |e: &Event| e.text == n.made || (kind != Happening::Note && (e.year, e.kind, e.tile) == (year, kind, tile));
        if let Some(i) = h.events.iter().position(same) {
            if h.events[i].year != year {
                // The author moved it.
                let e = h.events.remove(i);
                let at = h.events.partition_point(|x| x.year <= year);
                h.events.insert(at, Event { year, ..e });
            }
            continue;
        }
        let realm = n.words("realm").to_lowercase();
        let realm = h.realms.iter().position(|r| r.name.to_lowercase() == realm).map_or(0, |i| i as u32 + 1);
        let at = h.events.partition_point(|e| e.year <= year);
        let text = n.made.clone();
        h.events.insert(at, Event { year, kind: Happening::Note, realm, other: 0, tile, text, own: true });
    }
}

/// Finds kept from a history are there in any other, where they were: what one is and whose is in its note, and its story
/// stays there.
pub(super) fn keep_finds(notes: &[Note], w: &World, h: &mut History, lines: &mut Vec<String>) {
    let from = h.finds.len();
    for n in notes.iter().filter(|n| n.kind == "find") {
        if h.finds.iter().any(|x| x.name == n.name) {
            continue;
        }
        if let Some(i) = h.finds.iter().position(|x| x.name == n.made) {
            // Renamed in its note, and in what is told of it.
            h.finds.iter_mut().for_each(|x| x.text = x.text.replace(&n.made, &n.name));
            h.finds[i].name.clone_from(&n.name);
            continue;
        }
        let Some(tile) = n.tile(w.grid).and_then(Result::ok).filter(|t| !w.is_water(*t as usize)) else {
            lines.push(format!("{}: it needs a column and a row on land to be found here", n.path));
            continue;
        };
        let said = n.words("kind").to_lowercase();
        let kind = TRACES.iter().find(|(_, t)| t.to_lowercase() == said).map_or(Trace::Wonder, |(k, _)| *k);
        let (text, realm) = (n.first(&["text", "summary"]), n.words("realm"));
        let text = match (text.is_empty(), realm.is_empty()) {
            (false, _) => text,
            (_, false) => format!("Kept from another telling of {realm}. Its story is in its note."),
            _ => "Kept from another telling. Its story is in its note.".into(),
        };
        let since = n.year(&["from", "since", "year"]).unwrap_or(0);
        h.finds.push(Find { kind, name: n.name.clone(), tile, since, text, leads: 0 });
    }
    for i in from..h.finds.len() {
        let leads = notes.iter().find(|n| n.kind == "find" && n.name == h.finds[i].name).map(|n| n.words("leads to"));
        let to = leads.and_then(|l| {
            h.finds.iter().position(|x| x.name == l || notes.iter().any(|n| n.made == l && n.name == x.name))
        });
        h.finds[i].leads = to.map_or(0, |to| to as u32 + 1);
    }
}

/// What notes say there is: every realm and settlement one is about, each by its path.
pub(super) fn pins_of(notes: &[Note], names: &Renames, w: &World, lines: &mut Vec<String>) -> Vec<(String, Pin)> {
    let mut out = Vec::new();
    for n in notes {
        let kind = match n.kind.as_str() {
            "realm" => Pinned::Realm,
            "settlement" => Pinned::Settlement,
            _ => continue,
        };
        let tile = n.tile_or_line(w.grid, lines);
        let some = |s: String| Some(s).filter(|s| !s.is_empty());
        let harbor = match n.cells.get("harbor") {
            Some(Cv::V(V::Bool(b))) => Some(*b),
            // A port has a harbor, whoever forgets to say so.
            _ => {
                let port = |w: &str| ["port", "harbor", "harbour"].contains(&w.to_lowercase().as_str());
                n.types().iter().any(|t| t.split(' ').any(port)).then_some(true)
            }
        };
        // Told by what it is called on the map, which a file can't always hold and another note may have already.
        let known = n.says_made || n.made != n.name;
        // A note the map wrote says who held a town in the year it was written, which is the map's to say again.
        let written = n.says_made && tile.is_some();
        out.push((
            n.path.clone(),
            Pin {
                kind,
                name: if known { tell(names, &n.made) } else { n.name.clone() },
                made: known.then(|| n.made.clone()),
                tile,
                year: n.year_or_line(&["founded", "since", "year"], lines),
                realm: some(n.words("realm")).filter(|_| !written),
                near: some(n.near()).filter(|_| tile.is_none()),
                capital: some(n.words("capital")).filter(|_| !written),
                // In a note the map keeps, it is a count of some year; in the author's own, how many there are.
                people: n.number("people").filter(|p| !n.says_made && *p >= 0.0).map(|p| p as usize),
                harbor,
            },
        ));
    }
    out
}

/// Quests of the author's, and those kept from a history: there in any other, asked where they were or where they say.
pub(super) fn keep_quests(notes: &[Note], w: &World, h: &mut History, lines: &mut Vec<String>) {
    let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
    for n in notes.iter().filter(|n| n.kind == "quest") {
        if let Some(q) = h.quests.iter_mut().find(|q| q.name == n.made || q.name == n.name) {
            q.name.clone_from(&n.name);
            continue;
        }
        let used = HashSet::new();
        let Some(tile) = n.tile_or_line(w.grid, lines).or_else(|| somewhere(n, w, h, &used, lines)) else {
            lines.push(format!("{}: there is no land for it", n.path));
            continue;
        };
        let from = n.year_or_line(&["from", "since", "year"], lines).unwrap_or(0);
        let to = n.year_or_line(&["to", "ended"], lines);
        if from > h.years {
            lines.push(format!("{}: the history ends in {}, before anyone asks it", n.path, h.years));
        } else if to.is_some_and(|to| to < from) {
            lines.push(format!("{}: it is over before it is asked", n.path));
        }
        // Its words may be in the note itself, up to the first heading or list.
        let body = n.words("note-body");
        let told = body.split("\n\n").map(str::trim).find(|p| !p.is_empty() && !p.starts_with(['#', '-', '*', '>']));
        let text = Some(n.first(&["text", "summary"])).filter(|t| !t.is_empty()).or(told.map(String::from));
        if text.is_none() {
            lines.push(format!(
                "{}: what they ask is in the note itself. Tick Body on \"Vault Folder\" to see it here",
                n.path
            ));
        }
        let about = n.first(&["goal", "about"]);
        let find = h.finds.iter().find(|x| same(&x.name, &about)).map(|x| x.tile);
        let goal = find
            .or_else(|| h.places.iter().find(|p| same(&p.name, &about)).map(|p| p.tile))
            .or_else(|| h.settlements.iter().find(|s| same(&s.name, &about)).map(|s| s.tile));
        if goal.is_none() && !about.is_empty() {
            lines.push(format!("{}: there is no {about} here, so the map can't show where it leads", n.path));
        }
        h.quests.push(Quest {
            name: n.name.clone(),
            from,
            to,
            giver: n.first(&["giver", "asked by"]),
            tile,
            goal: goal.unwrap_or(tile),
            about,
            text: text.unwrap_or_default(),
            against: n.words("against"),
            otherwise: n.words("otherwise"),
            secret: n.words("secret"),
            reward: n.words("reward"),
            own: true,
        });
    }
}

/// The religions notes tell of.
pub(super) fn faiths_of(notes: &[Note], g: Grid, lines: &mut Vec<String>) -> Vec<FaithPin> {
    let some = |s: String| Some(s).filter(|s| !s.is_empty());
    let mut out = Vec::new();
    for n in notes.iter().filter(|n| n.kind == "faith") {
        let tile = n.tile_or_line(g, lines);
        out.push(FaithPin {
            name: n.name.clone(),
            made: n.says_made.then(|| n.made.clone()),
            year: n.year_or_line(&["founded", "since", "year"], lines),
            faded: n.year_or_line(&["faded", "ended"], lines),
            tile,
            near: some(n.first(&["holy place", "near", "realm"])).or_else(|| some(n.near())),
            founder: some(n.words("founder")),
            parent: some(n.words("broke from")),
            god: some(n.first(&["holds sacred", "god", "deity"])),
        });
    }
    out
}

/// What a religion's note says it asks: a list, or one after another between dots, as the map writes it.
pub(super) fn creeds_of(notes: &[Note], h: &mut History) {
    for n in notes.iter().filter(|n| n.kind == "faith") {
        let said: Vec<String> = (n.each("creed").iter())
            .flat_map(|c| c.split(" \u{b7} ").map(|t| t.trim().to_string()).collect::<Vec<_>>())
            .filter(|t| !t.is_empty())
            .collect();
        if let Some(x) = h.faiths.iter_mut().find(|x| x.name == n.name && !said.is_empty()) {
            x.creed = said;
        }
    }
}

/// Religions that a realm's or a town's note names and that have no note of their own: they begin there.
pub(super) fn unwritten_faiths(believers: &[(Pinned, String, String)], written: &[FaithPin]) -> Vec<FaithPin> {
    let mut out: Vec<FaithPin> = Vec::new();
    for (_, who, faith) in believers {
        let same = |f: &FaithPin| f.name.to_lowercase() == faith.to_lowercase();
        if !written.iter().any(same) && !out.iter().any(same) {
            out.push(FaithPin { name: faith.clone(), near: Some(who.clone()), ..FaithPin::default() });
        }
    }
    out
}

/// What the author's own notes say a realm or a town believes. In a note the map keeps, that is the map's to say again.
pub(super) fn believers_of(notes: &[Note]) -> Vec<(Pinned, String, String)> {
    let mut out = Vec::new();
    for n in notes.iter().filter(|n| !n.says_made) {
        let kind = match n.kind.as_str() {
            "realm" => Pinned::Realm,
            "settlement" => Pinned::Settlement,
            _ => continue,
        };
        let faith = n.first(&["religion", "faith"]);
        if !faith.is_empty() {
            out.push((kind, n.name.clone(), faith));
        }
    }
    out
}

/// Who ruled, by their own notes, or else by the realm's.
pub(super) fn reigns_of(notes: &[Note], lines: &mut Vec<String>) -> Vec<Reign> {
    let mut out: Vec<Reign> = Vec::new();
    for n in notes.iter().filter(|n| n.kind == "ruler") {
        let realm = Some(n.words("realm")).filter(|r| !r.is_empty());
        // A realm's note may say it for them.
        let of = |r: &&Note| r.kind == "realm" && r.words("ruler").to_lowercase() == n.name.to_lowercase();
        let Some(realm) = realm.or_else(|| notes.iter().find(of).map(|r| r.name.clone())) else {
            // One the history has already is about them; what isn't is said once there is a history (`nameless_rulers`).
            continue;
        };
        // Both in one: `reign: 100-140`.
        let both = n.words("reign");
        let ends: Vec<u32> = both.split(|c: char| !c.is_ascii_digit()).filter_map(|d| d.parse().ok()).collect();
        let (mut from, mut to) = (n.year_or_line(&["from", "since"], lines), n.year_or_line(&["to"], lines));
        match ends[..] {
            [a, b] if a <= b => (from, to) = (from.or(Some(a)), to.or(Some(b))),
            [a] => from = from.or(Some(a)),
            [] => {}
            _ => lines.push(format!("{}: reign is \"{both}\", which isn't a year to a year", n.path)),
        }
        out.push(Reign { name: n.name.clone(), realm, from, to });
    }
    for n in notes.iter().filter(|n| n.kind == "realm" && !n.says_made) {
        let name = n.words("ruler");
        if !name.is_empty() && !out.iter().any(|r| r.name.to_lowercase() == name.to_lowercase()) {
            out.push(Reign { name, realm: n.name.clone(), from: None, to: None });
        }
    }
    out
}

/// A line for each ruler written with no realm whom the history doesn't have either.
pub(super) fn nameless_rulers(notes: &[Note], h: &History, lines: &mut Vec<String>) {
    let there = |name: &str| h.realms.iter().any(|r| r.rulers.iter().any(|x| x.name.eq_ignore_ascii_case(name)));
    for n in notes.iter().filter(|n| n.kind == "ruler" && !there(&n.name) && !there(&n.made)) {
        if n.words("realm").is_empty() {
            lines.push(format!("{}: say which realm they ruled, with realm", n.path));
        }
    }
}

/// A line for each town or realm a note wrote onto water, or onto another's hex, and that stands beside it instead.
pub(super) fn moved(pins: &[Pin], paths: &[String], w: &World, h: &History, lines: &mut Vec<String>) {
    for (p, path) in pins.iter().zip(paths).filter(|(p, _)| p.made.is_none() && p.kind == Pinned::Settlement) {
        let Some(t) = p.tile else { continue };
        let Some(s) = h.settlements.iter().find(|s| s.name == p.name).filter(|s| s.tile != t) else { continue };
        let ((c, r), (sc, sr)) = (w.grid.at(t as usize), w.grid.at(s.tile as usize));
        let why = if w.is_water(t as usize) { "is water" } else { "is taken" };
        lines.push(format!(
            "{path}: column {}, row {} {why}, so {} stands at column {}, row {}",
            c + 1,
            r + 1,
            p.name,
            sc + 1,
            sr + 1
        ));
    }
}

/// The places notes put in a world: where they say, by the town or in the realm they say, or else somewhere on dry land.
pub(super) fn places_of(notes: &[Note], w: &World, h: &History, lines: &mut Vec<String>) -> Vec<Place> {
    let g = w.grid;
    let mut used: HashSet<u32> = h.settlements.iter().map(|s| s.tile).chain(h.places.iter().map(|p| p.tile)).collect();
    let mut out = Vec::new();
    for n in notes.iter().filter(|n| n.kind == "place") {
        let from = n.year_or_line(&["from", "since", "founded", "year"], lines);
        let to = n.year_or_line(&["to", "ended"], lines);
        if from.zip(to).is_some_and(|(from, to)| from > to) {
            lines.push(format!("{}: it is there from a year after the one it is there to", n.path));
            continue;
        }
        let tile = n.tile_or_line(g, lines).or_else(|| somewhere(n, w, h, &used, lines));
        let Some(tile) = tile else {
            lines.push(format!("{}: there is no land for it", n.path));
            continue;
        };
        used.insert(tile);
        // What it is called says what is inside: a castle, a tomb, a lair.
        let said = n.types().into_iter().chain(n.tags().into_iter().map(|t| plain_word(&t)));
        let mut words = said.flat_map(|t| {
            let each: Vec<String> = t.split(|c: char| !c.is_alphanumeric()).map(String::from).collect();
            std::iter::once(t).chain(each)
        });
        let kind = words.find_map(|w| inside_of(&w)).unwrap_or_default();
        out.push(Place { name: n.name.clone(), tile, from, to, kind: kind.into() });
    }
    out
}

/// A free tile that suits what a note says of where it is, the same one every time.
fn somewhere(n: &Note, w: &World, h: &History, used: &HashSet<u32>, lines: &mut Vec<String>) -> Option<u32> {
    let mut d = Dice::of(w.seed, &n.name);
    let free = |t: u32| !w.is_water(t as usize) && !used.contains(&t);
    let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
    let near = n.near();
    if !near.is_empty() {
        let town = h.settlements.iter().filter(|s| same(&s.name, &near)).max_by_key(|s| s.abandoned.is_none());
        let spot = town
            .map(|s| s.tile)
            .or_else(|| h.places.iter().find(|p| same(&p.name, &near)).map(|p| p.tile))
            .or_else(|| h.finds.iter().find(|x| same(&x.name, &near)).map(|x| x.tile));
        if let Some(t) = spot {
            let round: Vec<u32> =
                w.grid.within(t as usize, 3).into_iter().map(|t| t as u32).filter(|t| free(*t)).collect();
            return (!round.is_empty()).then(|| *d.pick(&round[..round.len().min(8)]));
        }
    }
    let realm = Some(n.words("realm")).filter(|r| !r.is_empty()).unwrap_or(near.clone());
    let nowhere = [&near, &realm].into_iter().find(|x| !x.is_empty() && !h.realms.iter().any(|r| same(&r.name, x)));
    if let Some(name) = nowhere {
        lines.push(format!("{}: there is no {name}, so it is somewhere else", n.path));
    }
    let held: Vec<u32> = match h.realms.iter().position(|r| same(&r.name, &realm)) {
        Some(r) => {
            // Its land at its largest: any tile it ever held.
            let mut all: Vec<u32> = h.territory.iter().filter(|c| c.realm == r as u32 + 1).map(|c| c.tile).collect();
            all.sort_unstable();
            all.dedup();
            all
        }
        None => (0..w.grid.len() as u32).collect(),
    };
    let held: Vec<u32> = held.into_iter().filter(|t| free(*t)).collect();
    (!held.is_empty()).then(|| *d.pick(&held))
}

/// Rivers and landmasses notes are about without saying which: the one where the note says, or else the greatest that no
/// other note has. Each is told by the note's name, and known by the one it was made with.
pub(super) fn name_waters_and_lands(w: &mut World, notes: &mut [Note], names: &mut Renames, lines: &mut Vec<String>) {
    for kind in ["river", "landmass"] {
        let made: Vec<String> = match kind {
            "river" => w.rivers.iter().map(|r| r.name.clone()).collect(),
            _ => w.lands.iter().map(|l| l.name.clone()).collect(),
        };
        let mut taken: HashSet<String> =
            notes.iter().filter(|n| n.kind == kind && n.says_made).map(|n| tell(names, &n.made)).collect();
        let mut greatest: Vec<usize> = (0..made.len()).filter(|i| !made[*i].is_empty()).collect();
        if kind == "river" {
            greatest.sort_by(|a, b| w.rivers[*b].flow.total_cmp(&w.rivers[*a].flow).then(a.cmp(b)));
        }
        for n in notes.iter_mut().filter(|n| n.kind == kind && !n.says_made) {
            if made.contains(&n.name) {
                taken.insert(n.name.clone());
                continue;
            }
            let free = |i: &usize| !made[*i].is_empty() && !taken.contains(&made[*i]);
            let i = match n.tile(w.grid) {
                Some(Err(why)) => Err(why),
                Some(Ok(t)) => {
                    let i = if kind == "river" { w.river[t as usize] } else { w.land[t as usize] };
                    (i as usize).checked_sub(1).filter(free).ok_or(format!("there is no {kind} there for it to be"))
                }
                None => {
                    greatest.iter().copied().find(free).ok_or(format!("every {kind} has a name of its own already"))
                }
            };
            let i = match i {
                Ok(i) => i,
                Err(why) => {
                    lines.push(format!("{}: {why}", n.path));
                    continue;
                }
            };
            taken.insert(made[i].clone());
            n.made.clone_from(&made[i]);
            names.insert(made[i].clone(), n.name.clone());
            match kind {
                "river" => w.rivers[i].name.clone_from(&n.name),
                _ => w.lands[i].name.clone_from(&n.name),
            }
        }
    }
}

/// What the author knows things as, in the world as it was made; a note about nothing in it gets a line.
pub(super) fn known(
    notes: &[Note],
    names: &Renames,
    there: &HashSet<(&str, &str)>,
    lines: &mut Vec<String>,
) -> Vec<Known> {
    let mut out: Vec<Known> = Vec::new();
    let said: HashSet<String> = lines.iter().filter_map(|l| l.split_once(": ").map(|(p, _)| p.to_string())).collect();
    for n in notes {
        if n.kind == "event" {
            if n.says_made {
                let (kind, made, path) = (n.kind.clone(), n.made.clone(), n.path.clone());
                out.push(Known { kind, name: made.clone(), made, path, own: false });
            }
            continue;
        }
        let told = tell(names, &n.made);
        // One the history didn't make is there by the note's own name.
        let name = [told, n.name.clone()].into_iter().find(|name| there.contains(&(n.kind.as_str(), name.as_str())));
        if let Some(name) = name {
            out.push(Known {
                kind: n.kind.clone(),
                name,
                made: n.made.clone(),
                path: n.path.clone(),
                own: !n.says_made,
            });
        } else if ["building", "find", "ruler", "faith", "quest"].contains(&n.kind.as_str()) {
            // Another history left other things, and nobody lists what is inside a building: the note is there all the same.
            out.push(Known {
                kind: n.kind.clone(),
                name: n.made.clone(),
                made: n.made.clone(),
                path: n.path.clone(),
                own: true,
            });
        } else if !said.contains(&n.path) {
            lines.push(format!("{}: this world has no {} made as {}", n.path, n.kind, n.made));
        }
    }
    // What is told by another name than it was made with, renamed or standing aside for one that was.
    let mut others: Vec<(&str, &str, &str)> = Vec::new();
    for (kind, name) in there {
        if let Some((made, _)) = names.iter().find(|(_, n)| n.as_str() == *name) {
            others.push((kind, name, made));
        } else if let Some((made, _)) = name.rsplit_once(' ').filter(|(made, _)| tell(names, made) == **name) {
            others.push((kind, name, made));
        }
    }
    others.sort_unstable();
    for (kind, name, made) in others {
        if !out.iter().any(|k| k.kind == kind && (k.made == made || k.name == name)) {
            out.push(Known {
                kind: kind.into(),
                name: name.into(),
                made: made.into(),
                path: String::new(),
                own: false,
            });
        }
    }
    out
}

/// The names the author changed, by the names they were made with.
/// A note's name wins over one typed on the map, and one already given to something else gets a line.
pub(super) fn renames(c: &Call, notes: &mut [Note], lines: &mut Vec<String>) -> Result<Renames, V> {
    let mut out = saved_names(c)?;
    let named = |n: &Note| NAMED.contains(&n.kind.as_str());
    for n in notes.iter_mut().filter(|n| named(n) && !n.says_made) {
        // One that doesn't say is about the thing that goes by its name on the map.
        if let Some((made, _)) = out.iter().find(|(_, name)| same_file(name, &n.name)) {
            n.made = made.clone();
        }
    }
    for i in 0..notes.len() {
        let n = &notes[i];
        // A file can't hold every character a name can: its own name put into a file's is still its name.
        if !named(n) || out.get(&n.made).is_some_and(|saved| same_file(saved, &n.name)) {
            continue;
        }
        out.remove(&n.made);
        if n.name == n.made {
            continue;
        }
        let theirs = n.name.to_lowercase();
        let clash = notes.iter().enumerate().any(|(j, o)| {
            j != i && named(o) && (o.made.to_lowercase() == theirs || (j < i && o.name.to_lowercase() == theirs))
        });
        if clash || out.values().any(|v| v.to_lowercase() == theirs) {
            lines.push(format!("{}: something else is already called {}", n.path, n.name));
        } else {
            out.insert(n.made.clone(), n.name.clone());
        }
    }
    Ok(out)
}

/// A name as a file can be called.
fn file_name(name: &str) -> String {
    name.replace(['<', '>', ':', '"', '|', '?', '*', '/', '\\', '#', '^', '[', ']'], "-")
        .trim_end_matches(['.', ' '])
        .to_string()
}

fn same_file(name: &str, file: &str) -> bool {
    // "Name (2)" is where a second one that comes to the same file was put (`notes_table`).
    let numbered = |f: &str| {
        f.rsplit_once(" (")
            .and_then(|(base, n)| Some((base, n.strip_suffix(')')?)))
            .is_some_and(|(base, n)| base == file_name(name) && !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
    };
    name == file || file_name(name) == file || numbered(file)
}

/// The kinds of note whose name is the thing's own.
const NAMED: [&str; 4] = ["realm", "settlement", "river", "landmass"];

fn saved_names(c: &Call) -> Result<Renames, V> {
    let Some(Json::Object(saved)) = c.field("renames") else { return Ok(Renames::new()) };
    let text = |v: &Json| v.as_str().map(|s| trim_space(s).to_string()).filter(|s| !s.is_empty());
    let out: Renames = saved.iter().filter_map(|(k, v)| Some((k.clone(), text(v)?))).collect();
    let mut seen = HashSet::new();
    match out.values().find(|v| !seen.insert(v.to_lowercase())) {
        Some(twice) => Err(err(
            ErrorCode::Value,
            format!("Two names are changed to \"{twice}\", so nothing could tell them apart"),
        )),
        None => Ok(out),
    }
}

/// Something the author kept from the map: what it is and its story as they saw it, which its note starts with.
struct Kept {
    kind: String,
    name: String,
    /// What it was made as, which it is known by whatever it is called since: a building by its town as well, and an event by
    /// its sentence.
    made: String,
    /// What kind of event it is.
    event: String,
    tile: Option<u32>,
    year: Option<f64>,
    /// The town a building is in, or the realm a ruler ruled.
    of: String,
    text: String,
    /// Its properties as they were seen, for what no later history may have.
    facts: HashMap<String, V>,
}

fn kept_things(c: &Call) -> Vec<Kept> {
    let Some(Json::Array(all)) = c.field("kept") else { return Vec::new() };
    let text = |x: &Json, key: &str| x.get(key).and_then(Json::as_str).unwrap_or_default().to_string();
    all.iter()
        .map(|x| Kept {
            kind: text(x, "kind"),
            name: text(x, "name"),
            made: Some(text(x, "made")).filter(|m| !m.is_empty()).unwrap_or_else(|| text(x, "name")),
            event: text(x, "event"),
            tile: x.get("tile").and_then(Json::as_u64).and_then(|t| u32::try_from(t).ok()),
            year: x.get("year").and_then(Json::as_f64),
            of: text(x, "of"),
            text: text(x, "text"),
            facts: (x.get("facts").and_then(Json::as_object).into_iter().flatten())
                .filter_map(|(key, v)| {
                    let v = v.as_f64().map(V::Num).or_else(|| v.as_str().filter(|t| !t.is_empty()).map(V::str));
                    Some((key.clone(), v?))
                })
                .collect(),
        })
        .filter(|k| !k.name.is_empty())
        .collect()
}

const FOLDERS: [(&str, &str); 11] = [
    ("realm", "Realms"),
    ("settlement", "Settlements"),
    ("ruler", "Rulers"),
    ("faith", "Religions"),
    ("quest", "Quests"),
    ("find", "Finds"),
    ("event", "Events"),
    ("river", "Rivers"),
    ("landmass", "Landmasses"),
    ("place", "Places"),
    ("building", "Buildings"),
];

const NOTE_COLUMNS: [(&str, FrameColType); 35] = [
    ("path", TEXT),
    ("type", TEXT),
    ("made", TEXT),
    ("realm", TEXT),
    ("capital", TEXT),
    ("ruler", TEXT),
    ("religion", TEXT),
    ("holds sacred", TEXT),
    ("founder", TEXT),
    ("broke from", TEXT),
    ("holy place", TEXT),
    ("giver", TEXT),
    ("goal", TEXT),
    ("reward", TEXT),
    ("text", TEXT),
    ("against", TEXT),
    ("otherwise", TEXT),
    ("secret", TEXT),
    ("creed", TEXT),
    ("town", TEXT),
    ("people", NUMBER),
    ("tiles", NUMBER),
    ("founded", NUMBER),
    ("ended", NUMBER),
    ("faded", NUMBER),
    ("year", NUMBER),
    ("event", TEXT),
    ("from", NUMBER),
    ("to", NUMBER),
    ("kind", TEXT),
    ("leads to", TEXT),
    ("column", NUMBER),
    ("row", NUMBER),
    // What a note starts with, for "Write to Obsidian" to put in one it makes and never in one that is there.
    ("note-start", TEXT),
    // What it may change in one that is there.
    ("note-keys", TEXT),
];

/// The rows of `Vault Notes`: a note's path and properties for everything kept and everything that has a note, or for every
/// realm and settlement by a year where all are asked for. "Write to Obsidian" takes it as it is.
#[allow(clippy::too_many_arguments)]
pub(super) fn notes_table(
    c: &Call,
    w: &World,
    h: &History,
    year: u32,
    folder: &str,
    held: &[f64],
    own: &[u32],
    size: &dyn Fn(&Settlement) -> V,
) -> Rc<Frame> {
    let all = c.field_str("notesOf", "kept") == "all";
    let kept = kept_things(c);
    let folder = folder.trim().trim_matches('/');
    let mut taken: HashSet<String> = w.known.iter().map(|k| k.path.to_lowercase()).collect();
    let mut rows: Vec<HashMap<&str, V>> = Vec::new();
    let known = |kind: &str, name: &str| w.known.iter().find(|k| k.kind == kind && k.name == name);
    let made_as = |kind: &str, name: &str| known(kind, name).map_or_else(|| name.to_string(), |k| k.made.clone());
    let noted =
        |kind: &str, made: &str| w.known.iter().find(|k| k.kind == kind && k.made == made && !k.path.is_empty());
    let kept_as = |kind: &str, made: &str| kept.iter().find(|k| k.kind == kind && k.made == made);
    let mut add = |kind: &str, name: &str, made: &str, cells: Vec<(&'static str, V)>| {
        let note = noted(kind, made);
        // A note the author wrote is never changed, and only a realm's and a town's have counts to bring up to date.
        if note.is_some_and(|k| k.own || !["realm", "settlement", "faith"].contains(&kind)) {
            return;
        }
        let mut row: HashMap<&str, V> = cells.into_iter().collect();
        let path = note.map(|k| k.path.clone()).unwrap_or_else(|| {
            let sub = FOLDERS.iter().find(|(k, _)| *k == kind).map_or("", |(_, f)| *f);
            let parts = [folder, sub, &file_name(name)];
            let first = parts.iter().filter(|p| !p.is_empty()).copied().collect::<Vec<_>>().join("/");
            // Two names can come to one file, on a disk that keeps no case more often.
            let mut every = std::iter::once(format!("{first}.md")).chain((2..).map(|n| format!("{first} ({n}).md")));
            every.find(|p| !taken.contains(&p.to_lowercase())).unwrap_or_default()
        });
        taken.insert(path.to_lowercase());
        // One the map made keeps what it says up to date there, and nothing else in it. A note nobody read is only made: one
        // that turns out to be there already could be anyone's.
        if note.is_some() {
            let mut keys: Vec<&str> = row.keys().copied().collect();
            keys.sort_unstable();
            row.insert("note-keys", V::str(&keys.join(", ")));
        }
        row.insert("path", V::str(&path));
        row.insert("type", V::str(if kind == "faith" { "religion" } else { kind }));
        if kind != "place" {
            row.insert("made", V::str(made));
        }
        if let Some(keep) = kept_as(kind, made).filter(|k| !k.text.is_empty()) {
            row.insert("note-start", V::str(&keep.text));
        }
        rows.push(row);
    };
    let wanted = |kind: &str, name: &str| {
        let made = made_as(kind, name);
        all || kept_as(kind, &made).is_some() || noted(kind, &made).is_some()
    };
    let whole = |y: u32| V::Num(f64::from(y));
    let ended = |y: Option<u32>| blank_or(y.filter(|y| *y <= year));
    let at = |t: u32| {
        let (col, row) = w.grid.at(t as usize);
        [("column", V::Num(col as f64 + 1.0)), ("row", V::Num(row as f64 + 1.0))]
    };
    // What is believed on each tile that year.
    let mut belief = vec![0_u32; w.grid.len()];
    h.belief.iter().take_while(|x| x.year <= year).for_each(|x| belief[x.tile as usize] = x.realm);
    let faith = |f: u32| (f as usize).checked_sub(1).map_or(V::Null, |i| link(&h.faiths[i].name));
    // A realm's is what most of its towns hold.
    let mut held_by: HashMap<(u32, u32), u32> = HashMap::new();
    for s in h.settlements.iter().filter(|s| s.founded <= year && s.abandoned.is_none_or(|y| y > year)) {
        let (r, f) = (own[s.tile as usize], belief[s.tile as usize]);
        if r > 0 && f > 0 {
            *held_by.entry((r, f)).or_default() += 1;
        }
    }
    let most =
        |r: u32| held_by.iter().filter(|((x, _), _)| *x == r).max_by_key(|((_, f), n)| (**n, std::cmp::Reverse(*f)));
    let ruler_at = |r: usize| h.realms[r].rulers.iter().find(|x| x.from <= year && x.to.is_none_or(|t| t > year));

    for (i, r) in h.realms.iter().enumerate().filter(|(_, r)| r.founded <= year && wanted("realm", &r.name)) {
        let seat = r.seats.iter().rev().find(|(y, _)| *y <= year).map(|(_, t)| *t);
        let town = seat.and_then(|t| h.settlements.iter().find(|s| s.tile == t && s.founded <= year));
        let count = h.census.iter().rev().find(|x| x.realm == i as u32 + 1 && x.year <= year);
        let gone = r.fallen.is_some_and(|y| y <= year);
        let mut cells = vec![
            ("people", if gone { V::Num(0.0) } else { count.map_or(V::Null, |x| V::Num(x.people)) }),
            ("capital", if gone { V::Null } else { town.map_or(V::Null, |s| link(&s.name)) }),
            ("ruler", if gone { V::Null } else { ruler_at(i).map_or(V::Null, |x| link(&x.name)) }),
            ("religion", if gone { V::Null } else { most(i as u32 + 1).map_or(V::Null, |((_, f), _)| faith(*f)) }),
            ("tiles", V::Num(held[i + 1])),
            ("founded", whole(r.founded)),
            ("ended", ended(r.fallen)),
        ];
        // Where it began, so it begins there in any world made over this note.
        cells.extend(r.seats.first().map(|(_, t)| at(*t)).into_iter().flatten());
        add("realm", &r.name, &made_as("realm", &r.name), cells);
    }
    for s in h.settlements.iter().filter(|s| s.founded <= year && wanted("settlement", &s.name)) {
        let gone = s.abandoned.is_some_and(|y| y <= year);
        let realm = own[s.tile as usize] as usize;
        let mut cells = vec![
            ("realm", if gone || realm == 0 { V::Null } else { link(&h.realms[realm - 1].name) }),
            ("religion", if gone { V::Null } else { faith(belief[s.tile as usize]) }),
            ("people", if gone { V::Num(0.0) } else { size(s) }),
            ("founded", whole(s.founded)),
            ("ended", ended(s.abandoned)),
        ];
        cells.extend(at(s.tile));
        add("settlement", &s.name, &made_as("settlement", &s.name), cells);
    }
    for x in h.faiths.iter().filter(|x| x.founded <= year && wanted("faith", &x.name)) {
        let count = x.people.get((year / h.census_every.max(1)) as usize).copied().unwrap_or(0.0);
        let text = |t: &str| if t.is_empty() { V::Null } else { V::str(t) };
        let town = h.settlements.iter().find(|s| s.tile == x.tile).map_or(V::Null, |s| link(&s.name));
        let mut cells = vec![
            ("holds sacred", text(&x.god)),
            ("founder", text(&x.founder)),
            ("broke from", faith(x.parent)),
            ("holy place", town),
            ("creed", text(&x.creed.join(" \u{b7} "))),
            ("people", V::Num(count)),
            ("founded", whole(x.founded)),
            ("faded", ended(x.faded)),
        ];
        cells.extend((x.tile != NONE).then(|| at(x.tile)).into_iter().flatten());
        add("faith", &x.name, &made_as("faith", &x.name), cells);
    }
    for p in h.places.iter().filter(|p| kept_as("place", &p.name).is_some()) {
        add("place", &p.name, &p.name, at(p.tile).to_vec());
    }
    for (kind, name) in
        (w.rivers.iter().map(|r| ("river", &r.name))).chain(w.lands.iter().map(|l| ("landmass", &l.name)))
    {
        let made = made_as(kind, name);
        if kept_as(kind, &made).is_some() {
            add(kind, name, &made, Vec::new());
        }
    }
    for k in &kept {
        let spot = || k.tile.filter(|t| (*t as usize) < w.grid.len()).map(at).into_iter().flatten();
        let in_year = || k.year.map_or(V::Null, V::Num);
        let mut cells: Vec<(&'static str, V)> = Vec::new();
        match k.kind.as_str() {
            // One of a map gone into, which the whole world's doesn't have, or one before its year.
            "realm" | "settlement" => {
                let told = |name: &String| made_as(&k.kind, name) == k.made;
                let there = if k.kind == "realm" {
                    h.realms.iter().any(|r| r.founded <= year && told(&r.name))
                } else {
                    h.settlements.iter().any(|s| s.founded <= year && told(&s.name))
                };
                if there || noted(&k.kind, &k.made).is_some() {
                    continue;
                }
                cells.push(("founded", in_year()));
                cells.extend(spot());
            }
            "find" => {
                let x = h.finds.iter().find(|x| x.name == k.made);
                let leads = x.and_then(|x| (x.leads as usize).checked_sub(1)).map(|i| h.finds[i].name.as_str());
                // The realm its sentence is about.
                let realm =
                    x.and_then(|x| h.realms.iter().filter(|r| x.text.contains(&r.name)).max_by_key(|r| r.name.len()));
                cells.push(("realm", realm.map_or(V::Null, |r| link(&r.name))));
                cells.push(("kind", x.map_or(V::Null, |x| V::str(trace_name(x.kind)))));
                cells.push(("from", x.map_or_else(in_year, |x| whole(x.since))));
                cells.push(("leads to", leads.map_or(V::Null, link)));
                cells.extend(spot());
            }
            // As it was seen: a quest of its name in another history may be somebody else's.
            "quest" => {
                for key in ["giver", "goal", "reward", "text", "against", "otherwise", "secret", "from", "to"] {
                    cells.push((key, k.facts.get(key).cloned().unwrap_or(V::Null)));
                }
                cells.extend(spot());
            }
            // One this history doesn't have.
            "faith" => {
                if h.faiths.iter().any(|x| x.founded <= year && made_as("faith", &x.name) == k.made) {
                    continue;
                }
                for key in ["holds sacred", "founder", "broke from", "holy place", "creed", "faded"] {
                    cells.push((key, k.facts.get(key).cloned().unwrap_or(V::Null)));
                }
                cells.push(("founded", in_year()));
                cells.extend(spot());
            }
            "ruler" => {
                let each = h.realms.iter().flat_map(|r| r.rulers.iter().map(move |x| (r, x)));
                let reign = each.into_iter().find(|(_, x)| x.name == k.made);
                cells.push(("realm", reign.map_or_else(|| link(&k.of), |(r, _)| link(&r.name))));
                cells.push(("from", reign.map_or_else(in_year, |(_, x)| whole(x.from))));
                cells.push(("to", reign.map_or(V::Null, |(_, x)| ended(x.to))));
            }
            "event" => {
                cells.push(("year", in_year()));
                cells.push(("event", if k.event.is_empty() { V::Null } else { V::str(&k.event) }));
                cells.push(("realm", link(&k.of)));
                cells.extend(spot());
            }
            "building" => {
                cells.push(("town", link(&k.of)));
                cells.push(("year", in_year()));
                cells.extend(spot());
            }
            _ => continue,
        }
        add(&k.kind, if k.kind == "building" { &k.made } else { &k.name }, &k.made, cells);
    }
    let cell = |r: &HashMap<&str, V>, n: &str| r.get(n).cloned().unwrap_or(V::Null);
    frame(NOTE_COLUMNS.iter().map(|(n, t)| column(n, *t, rows.iter().map(|r| cell(r, n)).collect())).collect())
}

fn link(name: &str) -> V {
    if name.is_empty() {
        V::Null
    } else {
        V::str(&format!("[[{name}]]"))
    }
}
