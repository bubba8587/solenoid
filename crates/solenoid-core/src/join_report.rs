// [[A1]] visualGraphCalculator, [[C130]] rustCore
//! What a join did with each side's rows, and which rows found no match or several, for the Join card's note and its
//! panel (`tree/specs/computation/frame-verbs.md` § join, Row counts).

use crate::frame::{frame_row_count, FrameCell, FrameColType, FrameColumn, FrameValue};
use crate::frame_verbs::{cell_key, key_text, unmatchable_key, CellKey, JoinHow};
use crate::jsnum::{lower_text, trim_space};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

/// The most values one reason lists; `more` counts the rest.
const LISTED: usize = 8;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Reason {
    /// The key cell is blank.
    Blank,
    /// The key cell is an error or a number that isn't finite.
    Error,
    /// The other table's column has no such value.
    Missing,
    /// Every key's value is in the other table, never in one row.
    Apart,
    /// An as-of join found no row on the side it looks, within the tolerance.
    Far,
    /// Several rows match.
    Repeated,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Item {
    pub text: String,
    /// This side's rows holding the value.
    pub rows: usize,
    /// The other table's value that differs only in capitals or outer spaces.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub twin: Option<String>,
    /// How many rows it matched, when it matched several.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matches: Option<u32>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Group {
    pub reason: Reason,
    /// The key column at fault, for a reason one key decides.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<String>,
    pub rows: usize,
    /// The commonest values first, empty where the rows have nothing to tell them by.
    pub items: Vec<Item>,
    /// Values past the listed ones.
    pub more: usize,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct SideReport {
    pub unmatched: usize,
    pub repeated: usize,
    pub groups: Vec<Group>,
}

/// The sides worth reporting: `None` where a count would say nothing.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct JoinReport {
    pub left: Option<SideReport>,
    pub right: Option<SideReport>,
}

/// One side of a join: its key columns, and each row's number of matches.
struct Side<'a> {
    keys: Vec<&'a FrameColumn>,
    matches: Vec<u32>,
}

impl<'a> Side<'a> {
    fn new(f: &'a FrameValue, names: impl Iterator<Item = &'a str>, matched: impl Iterator<Item = usize>) -> Self {
        let keys = names.filter_map(|n| f.columns.iter().find(|c| c.name == n)).collect();
        let mut matches = vec![0u32; frame_row_count(f)];
        for i in matched {
            matches[i] += 1;
        }
        Side { keys, matches }
    }
}

/// The report of a join's pairs. `whole_rows` is a join with no keys named, where a blank matches a blank.
pub fn join_report(
    left: &FrameValue,
    right: &FrameValue,
    keys: &[(&str, &str)],
    pairs: &[(Option<usize>, Option<usize>)],
    how: JoinHow,
    whole_rows: bool,
) -> JoinReport {
    let matched = || pairs.iter().filter_map(|&(l, r)| l.zip(r));
    let l = Side::new(left, keys.iter().map(|k| k.0), matched().map(|p| p.0));
    let r = Side::new(right, keys.iter().map(|k| k.1), matched().map(|p| p.1));
    let side = |own: &Side, other: &Side, repeats: bool| side_report(own, other, repeats, how, whole_rows);
    let keeps_right = how == JoinHow::Right;
    JoinReport {
        left: (!keeps_right).then(|| side(&l, &r, true)),
        right: matches!(how, JoinHow::Right | JoinHow::Inner | JoinHow::Outer).then(|| side(&r, &l, keeps_right)),
    }
}

fn side_report(own: &Side, other: &Side, repeats: bool, how: JoinHow, whole_rows: bool) -> SideReport {
    let unmatched = own.matches.iter().filter(|&&n| n == 0).count();
    let repeated = if repeats { own.matches.iter().filter(|&&n| n > 1).count() } else { 0 };
    if unmatched + repeated == 0 {
        return SideReport::default();
    }
    let all: Vec<usize> = (0..own.keys.len()).collect();
    // An as-of join's last key is a nearest match, so its value needn't be in the other table.
    let exact = if how == JoinHow::Asof { all.len().saturating_sub(1) } else { all.len() };
    let others: Vec<FxHashSet<CellKey>> = if unmatched == 0 {
        Vec::new()
    } else {
        other.keys[..exact].iter().map(|c| c.values.iter().map(cell_key).collect()).collect()
    };
    let mut told: FxHashMap<(Reason, Option<usize>), Tally> = FxHashMap::default();
    for (i, &n) in own.matches.iter().enumerate() {
        let cell = |k: usize| own.keys[k].cell_at(i);
        let (reason, column, shown): (Reason, Option<usize>, Vec<usize>) = if n > 1 && repeats {
            (Reason::Repeated, None, all.clone())
        } else if n > 0 {
            continue;
        } else if let Some(k) = all.iter().copied().find(|&k| !whole_rows && unmatchable_key(cell(k))) {
            let reason = if cell(k).is_null() { Reason::Blank } else { Reason::Error };
            (reason, Some(k), all.iter().copied().filter(|&j| j != k).collect())
        } else if let Some(k) = (0..exact).find(|&k| !others[k].contains(&cell_key(cell(k)))) {
            (Reason::Missing, Some(k), vec![k])
        } else {
            (if how == JoinHow::Asof { Reason::Far } else { Reason::Apart }, None, all.clone())
        };
        told.entry((reason, column)).or_default().add(own, shown, i, n);
    }
    let mut groups: Vec<_> = told.into_iter().collect();
    groups.sort_by_key(|((reason, column), _)| (*reason as usize, *column));
    let groups = groups
        .into_iter()
        .map(|((reason, column), tally)| {
            let twins = column.filter(|_| reason == Reason::Missing).map(|k| other.keys[k]);
            tally.group(own, reason, column, twins)
        })
        .collect();
    SideReport { unmatched, repeated, groups }
}

/// One reason's rows by the values they show, in first-seen order.
#[derive(Default)]
struct Tally<'a> {
    shown: Vec<usize>,
    index: FxHashMap<Vec<CellKey<'a>>, usize>,
    /// The value's first row, its rows, and that row's matches.
    seen: Vec<(usize, usize, u32)>,
    rows: usize,
}

impl<'a> Tally<'a> {
    fn add(&mut self, own: &Side<'a>, shown: Vec<usize>, row: usize, matches: u32) {
        let key = shown.iter().map(|&k| cell_key(own.keys[k].cell_at(row))).collect();
        self.shown = shown;
        self.rows += 1;
        let at = *self.index.entry(key).or_insert(self.seen.len());
        match self.seen.get_mut(at) {
            Some(slot) => slot.1 += 1,
            None => self.seen.push((row, 1, matches)),
        }
    }

    fn group(mut self, own: &Side, reason: Reason, column: Option<usize>, twins: Option<&FrameColumn>) -> Group {
        // Rows blank on their only key have nothing to be told by.
        if self.shown.is_empty() {
            self.seen.clear();
        }
        let more = self.seen.len().saturating_sub(LISTED);
        self.seen.sort_by_key(|&(row, rows, _)| (std::cmp::Reverse(rows), row));
        self.seen.truncate(LISTED);
        let text = |k: usize, row: usize| match own.keys[k].cell_at(row) {
            FrameCell::Null => "(blank)".to_string(),
            v => key_text(own.keys[k], v),
        };
        let mut items: Vec<Item> = self
            .seen
            .iter()
            .map(|&(row, rows, matches)| Item {
                text: self.shown.iter().map(|&k| text(k, row)).collect::<Vec<_>>().join(", "),
                rows,
                twin: None,
                matches: (reason == Reason::Repeated).then_some(matches),
            })
            .collect();
        if let Some(col) = twins.filter(|c| c.ty == FrameColType::String) {
            find_twins(&mut items, col);
        }
        Group { reason, column: column.map(|k| own.keys[k].name.clone()), rows: self.rows, items, more }
    }
}

fn find_twins(items: &mut [Item], col: &FrameColumn) {
    let lowered: Vec<String> = items.iter().map(|i| lower_text(trim_space(&i.text)).into_owned()).collect();
    for v in col.values.iter() {
        let FrameCell::Str(s) = v else { continue };
        let t = trim_space(s);
        for (item, low) in items.iter_mut().zip(&lowered).filter(|(i, _)| i.twin.is_none()) {
            if t.eq_ignore_ascii_case(low) || (!low.is_ascii() && !t.is_ascii() && lower_text(t) == *low) {
                item.twin = Some(s.to_string());
            }
        }
    }
}
