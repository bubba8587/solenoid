//! [[C100]] chartIsAValue; the numbers on a Controls card ([[controls#Numbers]]): a table of names and numbers as a slider
//! or dial per row, and the ones added by hand.

use super::backend_verbs::ControlSpec;
use super::distribution_plan::{check, Layout, NUMBER, TEXT};
use super::verbs::nullish;
use super::{err, Call, Column, Cv, Frame};
use crate::error_value::ErrorCode;
use crate::excel_functions::{value_text, V};
use crate::frame::FrameColType;
use crate::jsnum::trim_space;
use serde_json::{json, Value as Json};
use std::collections::HashSet;
use std::rc::Rc;

const NUMBERS: Layout = Layout { takes: "a name and its number, in that order", types: &[TEXT, NUMBER], must: 2 };

/// The most rows a panel draws: past this a table is data, not settings.
const MOST: usize = 200;

/// The panel's id for a table's row (`NUMBER_ROW`, control.ts).
const ROW_ID: &str = "row:";

/// The numbers' part of the card: a panel row each, the Values table, and each hand-made number's own output.
pub(super) struct Numbers {
    pub rows: Vec<Json>,
    pub values: Cv,
    pub outs: Vec<(String, Cv)>,
}

/// A round number at or above `x`: 1, 2 or 5 times a power of ten, or the largest number there is.
fn round_up(x: f64) -> f64 {
    if x >= 1e308 {
        return f64::MAX;
    }
    if x <= 0.0 {
        return 0.0;
    }
    let mut p = 1.0;
    while p > x {
        p /= 10.0;
    }
    while p * 10.0 <= x {
        p *= 10.0;
    }
    [1.0, 2.0, 5.0].into_iter().map(|m| m * p).find(|v| *v >= x).unwrap_or(p * 10.0).min(f64::MAX)
}

/// The range and step a number moves in: what the popup set, and for the rest a range around the number the table gives,
/// so it stays put while the slider moves. A range from the popup typed backward is read forward.
fn range(spec: Option<&ControlSpec>, own: Option<f64>) -> (f64, f64, f64) {
    let at = own.unwrap_or(0.0);
    let size = at.abs();
    // A share of something goes up to the whole of it; a small one, an interest rate say, to a range it can be set in.
    let share = (0.25..1.0).contains(&size);
    let reach = if size == 0.0 {
        100.0
    } else if share {
        1.0
    } else {
        round_up(2.0 * size)
    };
    let (mut lo, mut hi) = if at < 0.0 { (-reach, 0.0) } else { (0.0, reach) };
    let (set_lo, set_hi) = (spec.and_then(|s| s.min), spec.and_then(|s| s.max));
    if let Some(m) = set_lo {
        lo = m;
        if set_hi.is_none() && hi <= lo {
            hi = lo + reach;
        }
    }
    if let Some(m) = set_hi {
        hi = m;
        if set_lo.is_none() && lo >= hi {
            lo = hi - reach;
        }
    }
    if lo > hi {
        (lo, hi) = (hi, lo);
    }
    let step = spec.and_then(|s| s.step).filter(|s| *s > 0.0).unwrap_or_else(|| {
        let fine = if hi > lo { round_up(hi / 200.0 - lo / 200.0) } else { 1.0 };
        let whole = [lo, hi, at].iter().all(|v| v.fract() == 0.0) && hi - lo > 1.0;
        if whole {
            fine.max(1.0)
        } else {
            fine
        }
    });
    if hi <= lo {
        hi = lo + step;
    }
    (lo, hi, step)
}

/// A number typed past a range nobody set widens it.
fn widened((mut min, mut max, step): (f64, f64, f64), spec: Option<&ControlSpec>, now: Option<f64>) -> (f64, f64, f64) {
    if let Some(n) = now {
        if n > max && spec.is_none_or(|s| s.max.is_none()) {
            max = round_up(n);
        }
        if n < min && spec.is_none_or(|s| s.min.is_none()) {
            min = -round_up(-n);
        }
    }
    (min, max, step)
}

fn style(spec: Option<&ControlSpec>) -> &'static str {
    if spec.is_some_and(|s| s.style == "dial") {
        "dial"
    } else {
        "slider"
    }
}

fn number(v: Option<f64>) -> V {
    v.map_or(V::Null, V::Num)
}

/// The table's panel rows and the table as it's set, or why it can't be numbers.
fn table(c: &Call, specs: &[ControlSpec], f: &Frame) -> Result<(Vec<Json>, Cv), V> {
    check(c, f, "numbers", &NUMBERS)?;
    let (names, column) = (&f.columns[0], &f.columns[1]);
    let count = names.values.len().max(column.values.len());
    if count > MOST {
        return Err(err(
            ErrorCode::Value,
            format!(
                "\"Numbers\" has {count} rows, and the panel holds {MOST}. Filter the table to the ones you change"
            ),
        ));
    }
    let mut seen = HashSet::new();
    let mut rows = Vec::with_capacity(count);
    let mut values = Vec::with_capacity(count);
    for i in 0..count {
        let cell = column.values.get(i).cloned().unwrap_or(V::Null);
        let name = names.values.get(i).filter(|v| !nullish(v)).map(value_text).unwrap_or_default();
        let name = trim_space(&name).to_string();
        if name.is_empty() && nullish(&cell) {
            values.push(V::Null);
            continue;
        }
        if name.is_empty() {
            return Err(err(ErrorCode::Value, format!("Row {} of \"Numbers\" has a number but no name", i + 1)));
        }
        if !seen.insert(name.clone()) {
            return Err(err(
                ErrorCode::Value,
                format!("Two rows of \"Numbers\" are named \"{name}\", so the panel can't tell them apart"),
            ));
        }
        let own = match &cell {
            V::Num(n) if n.is_finite() => Some(*n),
            V::Err(_) => {
                values.push(cell);
                continue;
            }
            _ => None,
        };
        let spec = specs.iter().find(|s| s.kind == "number" && s.row.as_deref() == Some(&name));
        let moved = spec.and_then(|s| s.value);
        let now = moved.or(own);
        let (min, max, step) = widened(range(spec, own), spec, now);
        let mut row = json!({
            "id": format!("{ROW_ID}{name}"), "kind": "number", "style": style(spec), "label": name, "multi": false,
            "value": now, "min": min, "max": max, "step": step, "moved": moved.is_some(),
        });
        if let Some(j) = &column.format {
            row["format"] = j.clone();
        }
        if let Some(u) = &column.unit {
            row["unit"] = u.clone();
        }
        rows.push(row);
        values.push(number(now));
    }
    // Every column the table came with leaves with it, the numbers alone changed: their unit and format are the column's.
    let mut out = f.clone();
    out.columns[1].values = values;
    out.columns[1].ty = NUMBER;
    out.columns[1].raw = None;
    out.source = None;
    out.layout = None;
    Ok((rows, Cv::Frame(Rc::new(out))))
}

pub(super) fn numbers(c: &Call, specs: &[ControlSpec]) -> Numbers {
    let mut rows = Vec::new();
    let mut outs = Vec::new();
    let (mut names, mut set) = (Vec::new(), Vec::new());
    for spec in specs.iter().filter(|s| s.kind == "number" && s.row.is_none()) {
        let label = if spec.label.is_empty() {
            format!("Number {}", spec.id.parse::<f64>().map_or(1.0, |n| n + 1.0))
        } else {
            spec.label.clone()
        };
        let (min, max, step) = widened(range(Some(spec), None), Some(spec), spec.value);
        rows.push(json!({
            "id": spec.id, "kind": "number", "style": style(Some(spec)), "label": label, "multi": false,
            "value": spec.value, "min": min, "max": max, "step": step, "moved": false,
        }));
        outs.push((format!("number{}", spec.id), Cv::V(number(spec.value))));
        names.push(V::str(&label));
        set.push(number(spec.value));
    }
    let wired = match super::frames::card(c, "numbers") {
        Cv::Frame(f) => Some(f),
        Cv::Ref(r) => match super::refs::collect(&r) {
            Cv::Frame(f) => Some(f),
            Cv::V(e) if matches!(e, V::Err(_)) => return Numbers { rows, values: Cv::V(e), outs },
            _ => None,
        },
        _ => None,
    };
    let values = match wired {
        Some(f) => match table(c, specs, &f) {
            Ok((more, values)) => {
                rows.extend(more);
                values
            }
            Err(e) => Cv::V(e),
        },
        None if names.is_empty() => Cv::NULL,
        None => {
            let column = |name: &str, ty: FrameColType, values: Vec<V>| Column {
                name: name.into(),
                ty,
                values,
                unit: None,
                format: None,
                raw: None,
            };
            Cv::Frame(Rc::new(Frame {
                columns: vec![column("Name", TEXT, names), column("Value", NUMBER, set)],
                ..Frame::default()
            }))
        }
    };
    Numbers { rows, values, outs }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_range_is_round_and_holds_its_number() {
        assert_eq!(range(None, None), (0.0, 100.0, 1.0));
        assert_eq!(range(None, Some(1450.0)), (0.0, 5000.0, 50.0));
        assert_eq!(range(None, Some(0.065)), (0.0, 0.2, 0.001));
        assert_eq!(range(None, Some(0.4)), (0.0, 1.0, 0.005));
        assert_eq!(range(None, Some(-3.0)), (-10.0, 0.0, 1.0));
        assert_eq!(range(None, Some(2.5)), (0.0, 5.0, 0.05));
        for n in [4e307, 6e307, 9.99e307, f64::MAX, -f64::MAX] {
            let (lo, hi, step) = range(None, Some(n));
            assert!(
                lo <= n && n <= hi && hi.is_finite() && lo.is_finite() && step.is_finite(),
                "{n}: {lo} {hi} {step}"
            );
        }
        // One added by hand has no number but its own: dragging it never moves its range.
        let bare = |n: f64| widened(range(None, None), None, Some(n));
        assert_eq!((bare(51.0), bare(102.0).1), ((0.0, 100.0, 1.0), 200.0));
        for n in [1.0, 7.0, 99.0, 1e9, 3e-7, -12.5, 0.9999] {
            let (lo, hi, step) = range(None, Some(n));
            assert!(lo <= n && n <= hi && step > 0.0 && (hi - lo) / step <= 1000.0, "{n}: {lo} {hi} {step}");
        }
    }
}
