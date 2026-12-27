//! [[worldbuilding-pack]], [[B15]] leanCore.
//! Names for places and peoples. Each people has its own sounds, so a map's names go together where one people lives and
//! change where another does.

use super::chance::Dice;
use std::collections::{BTreeMap, HashSet};

/// The sounds of one language: how a name opens, what may come between, and how names of each kind close. A person's has nothing between.
struct Tongue {
    open: &'static [&'static str],
    middle: &'static [&'static str],
    town: &'static [&'static str],
    realm: &'static [&'static str],
    river: &'static [&'static str],
    person: &'static [&'static str],
}

const TONGUES: [Tongue; 9] = [
    // Broad and stony.
    Tongue {
        open: &[
            "Ash", "Bram", "Cal", "Dun", "El", "Fen", "Gar", "Hal", "Har", "Kes", "Lang", "Mar", "Nor", "Oak", "Raven",
            "Stan", "Thorn", "Wick", "Wul", "Wyn",
        ],
        middle: &["", "", "", "en", "er", "ing", "s"],
        town: &[
            "bridge", "burg", "bury", "by", "combe", "dale", "ford", "ham", "holm", "ley", "mere", "mouth", "stead",
            "stow", "ton", "wick", "worth",
        ],
        realm: &["land", "mark", "wold", "mere", "ia", "march", "shire", "gard"],
        river: &["bourne", "brook", "water", "le", "wen", "beck"],
        person: &["a", "bert", "da", "fric", "gyth", "mund", "ric", "stan", "win", "wyn"],
    },
    // Soft and southern.
    Tongue {
        open: &[
            "Al", "Bel", "Cor", "Cala", "Dor", "Fior", "Gal", "Isa", "Lor", "Mira", "Monte", "Nar", "Oro", "Pala",
            "Ros", "Sal", "Tor", "Vala", "Vero",
        ],
        middle: &["", "", "de", "la", "lo", "ma", "ra", "ri", "ve"],
        town: &["bella", "cino", "dora", "letto", "mare", "na", "nza", "rino", "sso", "tella", "vento", "zano"],
        realm: &["donia", "lia", "mora", "ria", "tania", "vera", "zia", "ndia"],
        river: &["no", "ro", "via", "delo", "mia", "senna"],
        person: &["bella", "dino", "etta", "fredo", "lina", "mondo", "nardo", "ssa", "vina", "zio"],
    },
    // Long and cold.
    Tongue {
        open: &[
            "Aal", "Bjor", "Dram", "Ei", "Fjel", "Grim", "Hjal", "Hol", "Jarl", "Kval", "Lof", "Nar", "Rog", "Skar",
            "Stav", "Sund", "Tron", "Ul", "Vest",
        ],
        middle: &["", "", "a", "da", "en", "ma", "ne"],
        town: &["anger", "dal", "fjord", "gard", "havn", "heim", "nes", "sund", "vag", "vik", "borg", "strand"],
        realm: &["heim", "mark", "rike", "land", "gard", "vold", "ness"],
        river: &["elv", "a", "strom", "foss", "vatn"],
        person: &["bjorn", "dis", "frid", "gerd", "hild", "leif", "rik", "stein", "unn", "var"],
    },
    // Dry and open.
    Tongue {
        open: &["Ab", "Ba", "Dha", "Fa", "Ha", "Ja", "Kha", "Ma", "Na", "Qa", "Ra", "Sa", "Sha", "Ta", "Ya", "Za"],
        middle: &["", "b", "dir", "fir", "har", "kir", "li", "mar", "rab", "sir", "wa", "zi"],
        town: &["abad", "ah", "an", "ara", "esh", "id", "iya", "oun", "ra", "rat", "ut", "far"],
        realm: &["istan", "ar", "arah", "iyah", "madan", "wan", "bad", "hran"],
        river: &["ud", "ab", "ir", "hrin", "wadi", "rat"],
        person: &["bir", "d", "dun", "iq", "ira", "mal", "mina", "rid", "ya", "zim"],
    },
    // Woodland, with doubled letters.
    Tongue {
        open: &[
            "Aen", "Bryn", "Caer", "Cym", "Dol", "Eri", "Gwyn", "Llan", "Mael", "Nant", "Pen", "Rhos", "Tal", "Tre",
            "Wen", "Ys",
        ],
        middle: &["", "", "a", "ddu", "e", "ga", "ly", "wy"],
        town: &["dwr", "fan", "fryn", "goch", "lyn", "mawr", "noc", "ryd", "veth", "wen", "wyth", "gor"],
        realm: &["wyn", "edd", "ion", "eth", "wy", "thwyn", "ydd"],
        river: &["fon", "wy", "dyfi", "taf", "nan"],
        person: &["dwen", "eira", "gan", "nedd", "ric", "ron", "wen", "wenna", "wyn", "yth"],
    },
    // Hard and eastern.
    Tongue {
        open: &[
            "Bor", "Chern", "Dob", "Gor", "Kras", "Kol", "Mir", "Nov", "Ost", "Pol", "Rad", "Sev", "Smol", "Tver",
            "Vel", "Vlad", "Yar", "Zel",
        ],
        middle: &["", "", "a", "en", "i", "o", "ov"],
        town: &["dar", "gorod", "grad", "ich", "insk", "itsa", "ka", "nitz", "pol", "sk", "slav", "yets"],
        realm: &["avia", "enia", "ovia", "rus", "gora", "ynia", "eslav"],
        river: &["ava", "ina", "oga", "ets", "nitsa", "ura"],
        person: &["ana", "gost", "imir", "islav", "ka", "milo", "mira", "ran", "voj", "yna"],
    },
    // Even and light.
    Tongue {
        open: &[
            "Aka", "Chi", "Fuka", "Haru", "Hi", "Iwa", "Kawa", "Ki", "Mina", "Mori", "Naga", "Oka", "Saka", "Shi",
            "Taka", "Tsu", "Yama", "Yuki",
        ],
        middle: &["", "", "ka", "ma", "mi", "no", "ra", "ta"],
        town: &["da", "hama", "hara", "ji", "kawa", "machi", "moto", "saki", "shima", "sho", "ta", "zawa"],
        realm: &["shu", "koku", "kuni", "wara", "matsu", "sato"],
        river: &["gawa", "kawa", "zu", "mi", "sawa"],
        person: &["ichi", "jiro", "ko", "maru", "mi", "nobu", "ro", "suke", "to", "yo"],
    },
    // Highland, with stops.
    Tongue {
        open: &[
            "Ata", "Chaka", "Cuz", "Huan", "Iqa", "Kala", "Lla", "Maca", "Nazca", "Oca", "Pacha", "Qori", "Tamba",
            "Tiwa", "Uru", "Willka",
        ],
        middle: &["", "", "ca", "hua", "lla", "ma", "pa", "ta"],
        town: &["bamba", "cancha", "cocha", "marca", "naku", "pampa", "pata", "rani", "tambo", "wasi", "yoc", "tal"],
        realm: &["suyu", "tlan", "naku", "chan", "yan", "marka"],
        river: &["mayu", "yaku", "puri", "llo", "rimac"],
        person: &["cta", "hua", "ima", "ka", "lco", "nqa", "poma", "qta", "ri", "yu"],
    },
    // Old and worn down.
    Tongue {
        open: &[
            "Ae", "Cyr", "Del", "Ere", "Hel", "Ka", "Kor", "Lyc", "Me", "Myr", "Ny", "Ophi", "Pel", "Phal", "Sy",
            "The", "Tro", "Xan",
        ],
        middle: &["", "", "do", "la", "me", "na", "ra", "ro", "ti"],
        town: &["candra", "cles", "don", "gara", "nos", "phos", "polis", "ra", "rene", "ssos", "thos", "xis"],
        realm: &["caea", "donia", "lia", "ssia", "thrace", "ntis", "nea", "reon"],
        river: &["ros", "nthe", "leus", "mander", "phos"],
        person: &["andra", "as", "cles", "don", "ippe", "mene", "nike", "phon", "rate", "tor"],
    },
];

pub const PEOPLES: usize = TONGUES.len();

#[derive(Clone, Copy)]
pub enum Kind {
    Town,
    Realm,
    River,
    Person,
}

/// The author's names, by the names they stand in for.
pub type Renames = BTreeMap<String, String>;

/// Hands out names, none twice.
pub struct Namer {
    dice: Dice,
    /// The names made so far, whatever the author calls them, so a rename never changes what comes after.
    used: HashSet<String>,
    renames: Renames,
    /// The names the author gave, in lower case.
    taken: HashSet<String>,
}

fn is_vowel(c: char) -> bool {
    matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o' | 'u' | 'y')
}

/// Two parts said as one: the same vowel twice across the seam is said once, and three consonants of the same kind are
/// thinned.
fn join(a: &str, b: &str) -> String {
    let (last, first) = (a.chars().last(), b.chars().next());
    match (last, first) {
        (Some(x), Some(y)) if x.eq_ignore_ascii_case(&y) => format!("{a}{}", &b[y.len_utf8()..]),
        (Some(x), Some(y)) if is_vowel(x) && is_vowel(y) => format!("{}{b}", &a[..a.len() - x.len_utf8()]),
        _ => format!("{a}{b}"),
    }
}

/// What a made name is told as: the author's name for it, or else its own, which steps aside with a numeral where the author
/// has given it to something else. Two that differ only in case are one name, as they are one file.
pub fn tell(renames: &Renames, made: &str) -> String {
    tell_past(renames, &folded(renames), made)
}

fn folded(renames: &Renames) -> HashSet<String> {
    renames.values().map(|v| v.to_lowercase()).collect()
}

fn tell_past(renames: &Renames, taken: &HashSet<String>, made: &str) -> String {
    if let Some(theirs) = renames.get(made) {
        return theirs.clone();
    }
    let mut told = made.to_string();
    let mut n = 2;
    while taken.contains(&told.to_lowercase()) {
        told = format!("{made} {}", roman(n));
        n += 1;
    }
    told
}

impl Namer {
    pub fn new(seed: u32, part: &str) -> Namer {
        Namer { dice: Dice::of(seed, part), used: HashSet::new(), renames: Renames::new(), taken: HashSet::new() }
    }

    /// The same names as ever, those the author changed told their way.
    pub fn renaming(mut self, renames: &Renames) -> Namer {
        self.renames = renames.clone();
        self.taken = folded(renames);
        self
    }

    /// What a name that was made, or given, is told as.
    pub fn told(&self, made: &str) -> String {
        tell_past(&self.renames, &self.taken, made)
    }

    /// Takes a name out of the running, as one the author gave.
    pub fn take(&mut self, name: &str) {
        self.used.insert(name.to_string());
    }

    /// A person's first name, which others may bear too.
    pub fn person(&mut self, people: usize) -> String {
        let t = &TONGUES[people % TONGUES.len()];
        loop {
            let name = join(self.dice.pick(t.open), self.dice.pick(t.person));
            if name.chars().count() >= 4 {
                return name;
            }
        }
    }

    pub fn name(&mut self, people: usize, kind: Kind) -> String {
        let made = self.make(people, kind);
        self.told(&made)
    }

    /// A new name as it is made, whatever the author calls it.
    pub fn make(&mut self, people: usize, kind: Kind) -> String {
        let t = &TONGUES[people % TONGUES.len()];
        let close = match kind {
            Kind::Town => t.town,
            Kind::Realm => t.realm,
            Kind::River => t.river,
            Kind::Person => t.person,
        };
        let mut last = String::new();
        for _ in 0..40 {
            let middle = if matches!(kind, Kind::Person) { "" } else { self.dice.pick(t.middle) };
            let stem = join(self.dice.pick(t.open), middle);
            last = join(&stem, self.dice.pick(close));
            if (4..=14).contains(&last.chars().count()) && !self.used.contains(&last) {
                break;
            }
        }
        let mut n = 2;
        let plain = last.clone();
        while !self.used.insert(last.clone()) {
            last = format!("{plain} {}", roman(n));
            n += 1;
        }
        last
    }
}

/// Small counts as a second town of one name wears them: II, III, IV.
pub fn roman(mut n: u32) -> String {
    let mut out = String::new();
    for (v, s) in [(100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")] {
        while n >= v {
            out.push_str(s);
            n -= v;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_never_repeat_and_read_as_words() {
        let mut n = Namer::new(11, "t");
        let mut seen = HashSet::new();
        for i in 0..6000 {
            let name = n.name(i % PEOPLES, [Kind::Town, Kind::Realm, Kind::River, Kind::Person][i % 4]);
            assert!(name.chars().next().is_some_and(char::is_uppercase) && name.len() > 2, "{name}");
            assert!(seen.insert(name));
        }
        assert_eq!(roman(14), "XIV");
    }

    #[test]
    fn a_rename_changes_one_name_and_none_after_it() {
        let run = |renames: &Renames| {
            let mut n = Namer::new(3, "t").renaming(renames);
            (0..200).map(|i| n.name(i % PEOPLES, Kind::Town)).collect::<Vec<_>>()
        };
        let made = run(&Renames::new());
        let told = run(&Renames::from([(made[5].clone(), "Ashport".into()), (made[9].clone(), made[40].clone())]));
        for (i, (m, t)) in made.iter().zip(&told).enumerate() {
            let want = match i {
                5 => "Ashport".to_string(),
                9 => made[40].clone(),
                40 => format!("{m} II"),
                _ => m.clone(),
            };
            assert_eq!(*t, want);
        }
    }
}
