// [[C130]] rustCore, [[D99]] rustIsSpec
//! The frame computations a node runs that no formula shares, reached through `engine_frame_fn`: each takes frames
//! and plain arguments and answers a frame, a value or both (`tree/specs/computation/rust-core.md`).

use crate::excel_formula::cell_to_v;
use std::collections::HashSet;
use std::rc::Rc;

use crate::decision::{self, Normalize};
use crate::error_value::{sol_error, ErrorCode, SolError};
use crate::excel_functions::{Stat, V};
use crate::frame::{frame_row_count, make_headers, FrameCell, FrameColType, FrameColumn, FrameValue};
use crate::frame_verbs::{cell_key, unmatchable_key, CellKey};
use crate::jsnum::{js_string, lower_text, trim_space};
use crate::planners;
use rustc_hash::FxHashMap;

pub enum FrameOut {
    Frame(FrameValue),
    Value(V),
    /// A frame and a value beside it (Reconcile's summary, Add Column's placement).
    FrameAnd(FrameValue, V),
    /// An error the caller throws too.
    Error(SolError),
}

/// An argument of a shape the function doesn't take.
fn bad() -> FrameOut {
    FrameOut::Error(sol_error(ErrorCode::Error, "This frame function got an argument it doesn't take"))
}

type Res<T> = Result<T, FrameOut>;

impl From<Result<FrameValue, SolError>> for FrameOut {
    fn from(r: Result<FrameValue, SolError>) -> FrameOut {
        r.map_or_else(FrameOut::Error, FrameOut::Frame)
    }
}

fn frame_or_null(f: Option<FrameValue>) -> FrameOut {
    f.map_or(FrameOut::Value(V::Null), FrameOut::Frame)
}

pub fn call(name: &str, frames: &[&FrameValue], args: &[V]) -> FrameOut {
    let second = frames.get(1).copied();
    let normalize = || str_arg(args, 0).ok().and_then(|t| Normalize::from_tag(&t));
    let out = (|| match (name, frames.first()) {
        ("promoteHeaders", Some(f)) => Ok(FrameOut::Frame(promote_headers(f))),
        ("demoteHeaders", Some(f)) => Ok(FrameOut::Frame(demote_headers(f))),
        ("transposeFrame", Some(f)) => Ok(transpose_frame(f).into()),
        ("describeFrame", Some(f)) => Ok(FrameOut::Frame(describe_frame(f))),
        ("columnProfiles", Some(f)) => Ok(FrameOut::Value(column_profiles(f))),
        ("correlationMatrix", Some(f)) => str_arg(args, 0).map(|m| FrameOut::Frame(correlation_matrix(f, &m))),
        ("reconcileFrames", Some(l)) => match second {
            Some(r) => reconcile_frames(l, r, args),
            None => Err(bad()),
        },
        ("nestGroups", Some(f)) => nest_groups(f, args),
        ("lookupRowIndex", Some(f)) => {
            let plan = std::cell::RefCell::new(None);
            each(args, 1, |a| lookup_row_index(f, a, &plan).map(|i| V::Num(i.map_or(-1.0, |i| i as f64))))
        }
        ("lookupCell", Some(f)) => {
            let plan = std::cell::RefCell::new(None);
            each(args, 2, |a| lookup_cell(f, a, &plan))
        }
        ("frameRowAt", Some(f)) => num_arg(args, 0).and_then(|i| frame_row_at(f, i)),
        ("getColumn", Some(f)) => str_arg(args, 0).map(|n| {
            FrameOut::Value(
                crate::frame::get_column(f, &n)
                    .map_or(V::Null, |c| V::Num(f.columns.iter().position(|x| std::ptr::eq(x, c)).unwrap_or(0) as f64)),
            )
        }),
        ("addColumn", Some(f)) => add_column(f, args),
        ("splitFrame", Some(f)) => Ok(FrameOut::Value(split_frame(f))),
        // The data providers' replies (`providers.rs`). args: the reply's text, then the card's picks.
        ("weatherFrame", _) => {
            let (text, unit) = (str_arg(args, 0)?, str_arg(args, 1)?);
            let (daily, now, condition, utc_offset) = crate::providers::weather(&text, &unit);
            Ok(FrameOut::FrameAnd(daily, V::List(Rc::new(vec![now, condition, utc_offset]))))
        }
        ("holidaysFrame", _) => {
            let (text, region, today) = (str_arg(args, 0)?, str_arg(args, 1)?, num_arg(args, 2)?);
            let (frame, next) = crate::providers::holidays(&text, &region, today);
            Ok(FrameOut::FrameAnd(frame, next))
        }
        ("fxRate", _) => {
            let (date, serial, rate) = crate::providers::fx_rate(&str_arg(args, 0)?, &str_arg(args, 1)?);
            Ok(FrameOut::Value(V::List(Rc::new(vec![V::str(&date), V::Num(serial), rate]))))
        }
        ("geocode", _) => Ok(FrameOut::Value(V::List(Rc::new(
            crate::providers::geocode(&str_arg(args, 0)?)
                .into_iter()
                .map(|(label, lat, lon, tz)| {
                    V::List(Rc::new(vec![V::str(&label), V::Num(lat), V::Num(lon), V::str(&tz)]))
                })
                .collect(),
        )))),
        // Road Routes: one route-server reply read, and the routes table from the replies merged.
        // A place table's latitudes and longitudes (Road Routes' From and To, Weather's Place). args: its name in a message.
        ("places", Some(f)) => {
            let places = crate::providers::places(f, &str_arg(args, 0)?).map_err(FrameOut::Error)?;
            Ok(FrameOut::Value(V::List(Rc::new(
                places.into_iter().flat_map(|(a, b)| [V::Num(a), V::Num(b)]).collect(),
            ))))
        }
        ("osrmTable", _) => {
            let (miles, minutes, from_snap, to_snap) =
                crate::providers::osrm_table(&str_arg(args, 0)?).map_err(FrameOut::Error)?;
            let grid = |g: Vec<Vec<Option<f64>>>| {
                V::List(Rc::new(
                    g.into_iter()
                        .map(|r| V::List(Rc::new(r.into_iter().map(|x| x.map_or(V::Null, V::Num)).collect())))
                        .collect(),
                ))
            };
            let list = |l: Vec<f64>| V::List(Rc::new(l.into_iter().map(V::Num).collect()));
            Ok(FrameOut::Value(V::List(Rc::new(vec![grid(miles), grid(minutes), list(from_snap), list(to_snap)]))))
        }
        ("roadRoutes", Some(from)) => {
            let to = second.ok_or_else(bad)?;
            let opt = |i: usize| -> Res<Vec<Option<f64>>> {
                Ok(list_arg(args, i)?.iter().map(|v| if let V::Num(n) = v { Some(*n) } else { None }).collect())
            };
            let nums = |i: usize| -> Res<Vec<f64>> { Ok(opt(i)?.into_iter().map(|x| x.unwrap_or(0.0)).collect()) };
            Ok(FrameOut::Frame(crate::providers::road_routes(from, to, &opt(0)?, &opt(1)?, &nums(2)?, &nums(3)?)))
        }
        ("fxSeries", _) => Ok(FrameOut::Frame(crate::providers::fx_series(&str_arg(args, 0)?, &str_arg(args, 1)?))),
        // A Format Controller's tagging (`tag_fc_unit`). args: the value, the unit id, the custom unit, and the unit a
        // grid holds as `{dim, display}` JSON or null. Answers the value beside its grid's unit: that JSON, "pass" for
        // the held one, or null.
        ("tagFcUnit", _) => {
            let (id, custom) = (str_arg(args, 1)?, opt_str_arg(args, 2)?.unwrap_or_default());
            let held = match args.get(3) {
                Some(V::Str(j)) => {
                    serde_json::from_str::<serde_json::Value>(j).ok().map(|u| crate::nodes::column_unit_parts(&u))
                }
                _ => None,
            };
            let value = args.first().cloned().unwrap_or(V::Null);
            let (out, table) = crate::nodes::tag_fc_unit(value, &id, &custom, held);
            let unit = match table {
                crate::nodes::TableUnit::None => V::Null,
                crate::nodes::TableUnit::PassOn => V::str("pass"),
                crate::nodes::TableUnit::Put(dim, display) => {
                    let mut u = serde_json::json!({ "dim": dim });
                    if let Some(d) = display {
                        u["display"] = d.into();
                    }
                    V::str(&u.to_string())
                }
            };
            Ok(FrameOut::Value(V::List(Rc::new(vec![out, unit]))))
        }
        ("buildFrame", _) => build_frame(args, false),
        ("buildFrameTyped", _) => build_frame(args, true),
        ("frameFromLists", _) => frame_from_lists(args),
        // args: rate, nper, pv, fv, type (0 or 1).
        ("amortizationSchedule", _) => {
            (0..5).map(|i| num_arg(args, i)).collect::<Res<Vec<f64>>>().and_then(|n| match n[..] {
                [rate, nper, pv, fv, ty] if ty == 0.0 || ty == 1.0 => {
                    Ok(frame_or_null(planners::amortization_frame(rate, nper, pv, fv, ty)))
                }
                _ => Err(bad()),
            })
        }
        // frames: options, then the Weights if wired; args: normalize, breakdown.
        ("decisionMatrix", Some(f)) => match (normalize(), args.get(1)) {
            (Some(n), Some(V::Bool(b))) => Ok(decision::decision_matrix(f, second, n, *b).into()),
            _ => Err(bad()),
        },
        // frames: options, then the Weights and Limits where wired; args: normalize, close, choices, has weights, has limits.
        ("choiceLadder", Some(f)) => {
            let (Some(n), close) = (normalize(), num_arg(args, 1)?) else { return Err(bad()) };
            let choices = list_arg(args, 2)?.iter().map(|v| match v {
                V::Str(s) => Ok(s.to_string()),
                _ => Err(bad()),
            });
            let choices = choices.collect::<Res<Vec<_>>>()?;
            let (Some(V::Bool(has_w)), Some(V::Bool(has_l))) = (args.get(3), args.get(4)) else { return Err(bad()) };
            let mut rest = frames[1..].iter().copied();
            let w = if *has_w { rest.next() } else { None };
            let l = if *has_l { rest.next() } else { None };
            match crate::ladder::choice_ladder(f, w, l, n, close, &choices) {
                Some(Ok((plan, wire))) => Ok(FrameOut::FrameAnd(plan, wire)),
                Some(Err(e)) => Ok(FrameOut::Error(e)),
                None => Err(bad()),
            }
        }
        ("flipPoints", Some(f)) => normalize().map(|n| decision::flip_points(f, second, n).into()).ok_or_else(bad),
        // args: mode, amount.
        ("allocateFrame", Some(f)) => {
            let (mode, amount) = (str_arg(args, 0)?, num_arg(args, 1)?);
            decision::allocate_frame(f, &mode, amount).map(FrameOut::from).ok_or_else(bad)
        }
        // args: extra, order, view, the start month's serial (or null).
        ("payoffFrame", Some(f)) => {
            let (extra, order, view) = (num_arg(args, 0)?, str_arg(args, 1)?, str_arg(args, 2)?);
            let start = match args.get(3) {
                Some(V::Null) => None,
                Some(V::Num(s)) => Some(*s),
                _ => return Err(bad()),
            };
            Ok(planners::payoff_frame(f, extra, &order, &view, start).into())
        }
        ("settleFrame", Some(f)) => str_arg(args, 0).map(|split| planners::settle_frame(f, &split).into()),
        // args: the columns that held unit cells.
        ("settleLedger", Some(f)) => {
            let units = list_arg(args, 0)?.iter().map(|v| match v {
                V::Str(s) => Ok(s.to_string()),
                _ => Err(bad()),
            });
            Ok(planners::settle_ledger(f, &units.collect::<Res<Vec<_>>>()?).into())
        }
        ("kmeans", Some(f)) => match num_arg(args, 0)? {
            k if !k.is_nan() => Ok(match planners::kmeans_frame(f, k) {
                Ok(r) => frame_or_null(r),
                Err(msg) => FrameOut::Error(sol_error(ErrorCode::Value, msg)),
            }),
            _ => Err(bad()),
        },
        ("pca", Some(f)) => match args.first() {
            Some(V::Bool(s)) => Ok(frame_or_null(planners::pca_frame(f, *s))),
            _ => Err(bad()),
        },
        ("logisticFit", Some(f)) => match planners::logistic_frame(f, &str_arg(args, 0)?) {
            Some(out) => Ok(frame_or_null(out)),
            None => Err(bad()),
        },
        _ => Err(bad()),
    })();
    out.unwrap_or_else(|o| o)
}

// ─── Arguments ──────────────────────────────────────────────────────────────────

fn str_arg(args: &[V], i: usize) -> Res<String> {
    match args.get(i) {
        Some(V::Str(s)) => Ok(s.to_string()),
        _ => Err(bad()),
    }
}

/// An optional text argument: left out reads as None.
fn opt_str_arg(args: &[V], i: usize) -> Res<Option<String>> {
    match args.get(i) {
        None | Some(V::Undef) | Some(V::Null) => Ok(None),
        Some(V::Str(s)) => Ok(Some(s.to_string())),
        _ => Err(bad()),
    }
}

fn num_arg(args: &[V], i: usize) -> Res<f64> {
    match args.get(i) {
        Some(V::Num(n)) => Ok(*n),
        _ => Err(bad()),
    }
}

fn list_arg(args: &[V], i: usize) -> Res<&[V]> {
    match args.get(i) {
        Some(V::List(items)) => Ok(items),
        _ => Err(bad()),
    }
}

/// A call per item where the argument at `at` is a list (one upload for a list of lookups), else the one call.
fn each(args: &[V], at: usize, run: impl Fn(&[V]) -> Res<V>) -> Res<FrameOut> {
    let Some(V::List(items)) = args.get(at) else { return run(args).map(FrameOut::Value) };
    let mut a = args.to_vec();
    let out = items
        .iter()
        .map(|item| {
            a[at] = item.clone();
            run(&a)
        })
        .collect::<Res<Vec<_>>>()?;
    Ok(FrameOut::Value(V::List(Rc::new(out))))
}

/// A value as a frame cell; one that isn't a cell (a list, a LAMBDA) is an argument the function doesn't take, and so
/// is a date, which only a column typed Date holds (its builder types it first, [[C137]] datesNeverSerials).
fn v_cell(v: &V) -> Res<FrameCell> {
    Ok(match v {
        V::Undef | V::Null => FrameCell::Null,
        V::Num(n) => FrameCell::Num(*n),
        V::Str(s) => FrameCell::Str(s.clone()),
        V::Bool(b) => FrameCell::Bool(*b),
        V::Err(e) => FrameCell::Err(e.clone()),
        _ => return Err(bad()),
    })
}

fn str_list(xs: impl IntoIterator<Item = String>) -> V {
    V::List(Rc::new(xs.into_iter().map(|s| V::str(&s)).collect()))
}

fn require_column<'a>(f: &'a FrameValue, name: &str) -> Res<&'a FrameColumn> {
    f.columns.iter().find(|c| c.name == name).ok_or_else(|| {
        FrameOut::Error(sol_error(
            ErrorCode::Ref,
            crate::frame::column_not_found(name, f.columns.iter().map(|c| c.name.as_str())),
        ))
    })
}

// ─── Headers ────────────────────────────────────────────────────────────────────

/// The first row becomes the names, made unique, as text the way the cell reads.
fn promote_headers(f: &FrameValue) -> FrameValue {
    if frame_row_count(f) == 0 {
        return f.clone();
    }
    let names: Vec<String> = f
        .columns
        .iter()
        .map(|c| match c.values.first() {
            None | Some(FrameCell::Null) | Some(FrameCell::Err(_)) => String::new(),
            Some(v) => trim_space(&crate::frame_verbs::format_frame_cell(c.ty, v)).to_string(),
        })
        .collect();
    let unique = make_headers(&names, f.columns.len());
    FrameValue {
        columns: f
            .columns
            .iter()
            .zip(unique)
            .map(|(c, name)| FrameColumn::new(name, c.ty, c.values.iter().skip(1).cloned().collect()))
            .collect(),
    }
}

/// Rows become columns, as Excel's `TRANSPOSE` turns a range with its header row: column 0's cells name the new
/// columns (as Promote Headers reads them), its own name stays the first column's, and that column holds the old
/// headers. The other columns' cells change places, so they must share a type, as Unpivot's value columns must.
fn transpose_frame(f: &FrameValue) -> Result<FrameValue, SolError> {
    let Some((label, cols)) = f.columns.split_first() else { return Ok(f.clone()) };
    if let Some(mixed) = cols.iter().find(|c| c.ty != cols[0].ty) {
        return Err(sol_error(
            ErrorCode::Type,
            format!(
                "Transposed columns must share a type (\"{}\" is {}, \"{}\" is {}): keep only one kind with Keep Columns first",
                cols[0].name,
                cols[0].ty.as_str(),
                mixed.name,
                mixed.ty.as_str()
            ),
        ));
    }
    let rows = frame_row_count(f);
    let mut proposed = vec![label.name.clone()];
    proposed.extend((0..rows).map(|r| match label.cell_at(r) {
        FrameCell::Null | FrameCell::Err(_) => String::new(),
        v => trim_space(&crate::frame_verbs::format_frame_cell(label.ty, v)).to_string(),
    }));
    let names = make_headers(&proposed, rows + 1);
    let ty = cols.first().map_or(FrameColType::Number, |c| c.ty);
    let unit = cols.first().and_then(|c| c.unit.clone());
    let shared = cols.iter().all(|c| crate::frame::same_column_unit(c.unit.as_deref(), unit.as_deref()));
    let mut out = vec![FrameColumn::new(
        names[0].clone(),
        FrameColType::String,
        cols.iter().map(|c| FrameCell::str(&c.name)).collect(),
    )];
    out.extend((0..rows).map(|r| {
        FrameColumn::new(names[r + 1].clone(), ty, cols.iter().map(|c| c.cell_at(r).clone()).collect())
            .with_unit(if shared { unit.clone() } else { None })
    }));
    Ok(FrameValue { columns: out })
}

/// The names become the first row, and every cell text, but blanks and errors.
fn demote_headers(f: &FrameValue) -> FrameValue {
    FrameValue {
        columns: f
            .columns
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let mut values = vec![FrameCell::str(&c.name)];
                values.extend(c.values.iter().map(|v| match v {
                    FrameCell::Null | FrameCell::Err(_) => v.clone(),
                    other => FrameCell::str(&crate::frame_verbs::format_frame_cell(c.ty, other)),
                }));
                FrameColumn::new(format!("Col{}", i + 1), FrameColType::String, values)
            })
            .collect(),
    }
}

// ─── Describe / correlation ─────────────────────────────────────────────────────

/// A number as a Set holds it: SameValueZero, so every NaN is one and 0 is -0.
fn same_value_zero(n: f64) -> u64 {
    if n.is_nan() {
        f64::NAN.to_bits()
    } else if n == 0.0 {
        0
    } else {
        n.to_bits()
    }
}

fn num_or_none(v: V) -> Option<f64> {
    match v {
        V::Num(n) => Some(n),
        _ => None,
    }
}

/// A column's profile: count, blank, error, distinct and, for number and date columns, the summary statistics.
fn describe_column(values: &[FrameCell], ty: FrameColType) -> (f64, f64, f64, f64, [Option<f64>; 7]) {
    let (mut count, mut error) = (0usize, 0usize);
    let (mut nums, mut bools, mut text) = (HashSet::new(), HashSet::new(), HashSet::new());
    for v in values {
        match v {
            FrameCell::Null => continue,
            FrameCell::Err(_) => error += 1,
            FrameCell::Num(n) => {
                nums.insert(same_value_zero(*n));
            }
            FrameCell::Bool(b) => {
                bools.insert(*b);
            }
            FrameCell::Str(s) => {
                text.insert(s.clone());
            }
        }
        count += 1;
    }
    let mut stats = [None; 7];
    if matches!(ty, FrameColType::Number | FrameColType::Date) {
        let finite: Vec<f64> = values
            .iter()
            .filter_map(|v| if let FrameCell::Num(n) = v { n.is_finite().then_some(*n) } else { None })
            .collect();
        let stat = |op: Stat| num_or_none(crate::excel_functions::aggregate(op, &finite));
        let number = ty == FrameColType::Number;
        let mut sorted = if number { finite.clone() } else { Vec::new() };
        crate::sort::stable_sort_by(&mut sorted, |a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let pct = |p: f64| {
            if sorted.is_empty() {
                return None;
            }
            crate::excel_functions::percentile_of(&sorted, p, false).filter(|r| r.is_finite())
        };
        stats = [
            if number { stat(Stat::Avg) } else { None },
            if number { stat(Stat::Stdev) } else { None },
            stat(Stat::Min),
            if number { pct(0.25) } else { None },
            if number { pct(0.5) } else { None },
            if number { pct(0.75) } else { None },
            stat(Stat::Max),
        ];
    }
    (count as f64, (values.len() - count) as f64, error as f64, (nums.len() + bools.len() + text.len()) as f64, stats)
}

/// The table popups' summary footer, one list per column: count, blank, error, distinct, the seven statistics, then
/// the sum of a number column's finite cells and a logical column's TRUE and FALSE counts (null where the type has none).
fn column_profiles(f: &FrameValue) -> V {
    let num = |v: Option<f64>| v.map_or(V::Null, V::Num);
    let cols = f.columns.iter().map(|c| {
        let (count, blank, error, distinct, stats) = describe_column(&c.values, c.ty);
        let mut row: Vec<V> = [count, blank, error, distinct].into_iter().map(V::Num).collect();
        row.extend(stats.into_iter().map(num));
        let sum = (c.ty == FrameColType::Number).then(|| {
            let finite: Vec<f64> = c
                .values
                .iter()
                .filter_map(|v| if let FrameCell::Num(n) = v { n.is_finite().then_some(*n) } else { None })
                .collect();
            crate::excel_functions::sum(&finite)
        });
        row.push(num(sum.filter(|s| s.is_finite())));
        let logical = c.ty == FrameColType::Logical;
        let tally = |b: bool| {
            logical.then(|| c.values.iter().filter(|v| matches!(v, FrameCell::Bool(x) if *x == b)).count() as f64)
        };
        row.push(num(tally(true)));
        row.push(num(tally(false)));
        V::List(Rc::new(row))
    });
    V::List(Rc::new(cols.collect()))
}

/// The statistics a column's type offers, as the table footer and Get Column's Summary pick them, its default first.
pub(crate) fn stats_for(ty: FrameColType) -> &'static [&'static str] {
    match ty {
        FrameColType::Number => {
            &["sum", "avg", "min", "max", "median", "range", "stddev", "count", "distinct", "blank", "error"]
        }
        FrameColType::Date => &["count", "earliest", "latest", "distinct", "blank", "error"],
        FrameColType::Logical => &["count", "checked", "unchecked", "distinct", "blank", "error"],
        FrameColType::String => &["count", "distinct", "blank", "error"],
    }
}

/// One statistic of a column, from the same profile the table footer reads (`column_profiles`): `None` where it has
/// none (an empty column's mean). `stat` must be one `stats_for` offers the column's type.
pub(crate) fn column_stat(values: &[FrameCell], ty: FrameColType, stat: &str) -> Option<f64> {
    let (count, blank, error, distinct, [mean, std, min, _, median, _, max]) = describe_column(values, ty);
    let tally = |b: bool| values.iter().filter(|v| matches!(v, FrameCell::Bool(x) if *x == b)).count() as f64;
    match stat {
        "sum" => {
            let finite: Vec<f64> = values
                .iter()
                .filter_map(|v| if let FrameCell::Num(n) = v { n.is_finite().then_some(*n) } else { None })
                .collect();
            Some(crate::excel_functions::sum(&finite)).filter(|s| s.is_finite())
        }
        "avg" => mean,
        "min" | "earliest" => min,
        "max" | "latest" => max,
        "median" => median,
        "range" => min.zip(max).map(|(a, b)| b - a),
        "stddev" => std,
        "checked" => Some(tally(true)),
        "unchecked" => Some(tally(false)),
        "count" => Some(count),
        "distinct" => Some(distinct),
        "blank" => Some(blank),
        "error" => Some(error),
        _ => None,
    }
}

/// One row per column.
fn describe_frame(f: &FrameValue) -> FrameValue {
    let n = f.columns.len();
    let mut names = Vec::with_capacity(n);
    let mut types = Vec::with_capacity(n);
    let mut counts: [Vec<FrameCell>; 3] = Default::default();
    let mut stats: [Vec<FrameCell>; 7] = Default::default();
    for c in &f.columns {
        names.push(FrameCell::str(&c.name));
        types.push(FrameCell::str(c.ty.as_str()));
        let (count, blank, _, distinct, s) = describe_column(&c.values, c.ty);
        for (col, v) in counts.iter_mut().zip([count, blank, distinct]) {
            col.push(FrameCell::Num(v));
        }
        for (col, v) in stats.iter_mut().zip(s) {
            col.push(v.map_or(FrameCell::Null, FrameCell::Num));
        }
    }
    let mut columns = vec![
        FrameColumn::new("column", FrameColType::String, names),
        FrameColumn::new("type", FrameColType::String, types),
    ];
    for (name, values) in ["count", "blank", "distinct"].into_iter().zip(counts) {
        columns.push(FrameColumn::new(name, FrameColType::Number, values));
    }
    // Min and max hold a date column's dates beside other columns' numbers: one column can't be both, so where a date
    // column is described they read as each column shows its own, never a date as its serial ([[C137]]).
    let dated = f.columns.iter().any(|c| c.ty == FrameColType::Date);
    for (name, values) in ["mean", "std", "min", "25%", "50%", "75%", "max"].into_iter().zip(stats) {
        if dated && matches!(name, "min" | "max") {
            let shown = values
                .iter()
                .zip(&f.columns)
                .map(|(v, c)| {
                    if v.is_null() {
                        FrameCell::Null
                    } else {
                        FrameCell::str(&crate::frame_verbs::format_frame_cell(c.ty, v))
                    }
                })
                .collect();
            columns.push(FrameColumn::new(name, FrameColType::String, shown));
        } else {
            columns.push(FrameColumn::new(name, FrameColType::Number, values));
        }
    }
    FrameValue { columns }
}

/// Every pair of number columns, over the rows where both are present.
fn correlation_matrix(f: &FrameValue, method: &str) -> FrameValue {
    use crate::excel_functions::{average_ranks, covariance, kendall_tau, pearson, spearman};
    let cols: Vec<&FrameColumn> = f.columns.iter().filter(|c| c.ty == FrameColType::Number).collect();
    let vals: Vec<Vec<Option<f64>>> = cols
        .iter()
        .map(|c| {
            c.values
                .iter()
                .map(|v| if let FrameCell::Num(n) = v { n.is_finite().then_some(*n) } else { None })
                .collect()
        })
        .collect();
    let whole: Vec<bool> = vals.iter().map(|v| v.iter().all(Option::is_some)).collect();
    let mut ranks: Vec<Option<Vec<f64>>> = vec![None; cols.len()];
    let mut rank_of = |i: usize| -> Vec<f64> {
        ranks[i]
            .get_or_insert_with(|| average_ranks(&vals[i].iter().map(|x| x.unwrap_or(f64::NAN)).collect::<Vec<_>>()))
            .clone()
    };
    let n = cols.len();
    let mut grid = vec![vec![None; n]; n];
    for i in 0..n {
        for j in i..n {
            let v = if method == "spearman" && whole[i] && whole[j] && vals[i].len() == vals[j].len() {
                if vals[i].len() < 2 {
                    V::Null
                } else {
                    pearson(&rank_of(i), &rank_of(j), false)
                }
            } else {
                let (mut xs, mut ys) = (Vec::new(), Vec::new());
                for (a, b) in vals[i].iter().zip(&vals[j]) {
                    if let (Some(a), Some(b)) = (*a, *b) {
                        xs.push(a);
                        ys.push(b);
                    }
                }
                match method {
                    "pearson" => pearson(&xs, &ys, false),
                    "spearman" => spearman(&xs, &ys),
                    "kendall" => kendall_tau(&xs, &ys),
                    _ => covariance(&xs, &ys, true),
                }
            };
            let cell = num_or_none(v);
            grid[i][j] = cell;
            grid[j][i] = cell;
        }
    }
    let header: Vec<String> =
        std::iter::once("column".to_string()).chain(cols.iter().map(|c| c.name.clone())).collect();
    let names = make_headers(&header, n + 1);
    let mut out = vec![FrameColumn::new(
        names[0].clone(),
        FrameColType::String,
        cols.iter().map(|c| FrameCell::str(&c.name)).collect(),
    )];
    for j in 0..n {
        out.push(FrameColumn::new(
            names[j + 1].clone(),
            FrameColType::Number,
            Vec::from_fn(n, |i| grid[i][j].map_or(FrameCell::Null, FrameCell::Num)),
        ));
    }
    FrameValue { columns: out }
}

// ─── Reconcile ──────────────────────────────────────────────────────────────────

/// The matchable keys in first-seen order, each with its rows.
fn ordered_key_index(col: &FrameColumn, n: usize) -> (Vec<CellKey<'_>>, FxHashMap<CellKey<'_>, Vec<usize>>) {
    let mut order = Vec::new();
    let mut idx: FxHashMap<CellKey, Vec<usize>> = FxHashMap::default();
    for i in 0..n {
        let cell = col.cell_at(i);
        if unmatchable_key(cell) {
            continue;
        }
        let k = cell_key(cell);
        idx.entry(k)
            .or_insert_with(|| {
                order.push(k);
                Vec::new()
            })
            .push(i);
    }
    (order, idx)
}

/// Blanks match, errors never, the rest by `===`.
fn cells_equal(a: &FrameCell, b: &FrameCell) -> bool {
    match (a, b) {
        (FrameCell::Null, FrameCell::Null) => true,
        (FrameCell::Num(x), FrameCell::Num(y)) => x == y,
        (FrameCell::Str(x), FrameCell::Str(y)) => x == y,
        (FrameCell::Bool(x), FrameCell::Bool(y)) => x == y,
        _ => false,
    }
}

/// The frame, and its summary as a list: added, removed, changed, unchanged, skipped, the added and
/// removed column names, and the price-volume-mix breakdown (total before, total after, delta, price, volume, mix,
/// excluded) or blank.
fn reconcile_frames(left: &FrameValue, right: &FrameValue, args: &[V]) -> Res<FrameOut> {
    let (left_key, right_key) = (str_arg(args, 0)?, str_arg(args, 1)?);
    let price_column = opt_str_arg(args, 2)?.filter(|s| !s.is_empty());
    let qty_column = opt_str_arg(args, 3)?.filter(|s| !s.is_empty());
    let lk = require_column(left, &left_key)?;
    let rk = require_column(right, &right_key)?;
    let (ln, rn) = (frame_row_count(left), frame_row_count(right));
    let (l_order, l_idx) = ordered_key_index(lk, ln);
    let (r_order, r_idx) = ordered_key_index(rk, rn);
    let mut all_keys = l_order.clone();
    all_keys.extend(r_order.iter().filter(|k| !l_idx.contains_key(*k)).copied());

    let shared: Vec<(&FrameColumn, &FrameColumn)> = left
        .columns
        .iter()
        .filter(|c| c.name != left_key)
        .filter_map(|c| right.columns.iter().find(|rc| rc.name == c.name).map(|rc| (c, rc)))
        .collect();
    let right_names: HashSet<&str> = right.columns.iter().map(|c| c.name.as_str()).collect();
    let left_names: HashSet<&str> = left.columns.iter().map(|c| c.name.as_str()).collect();
    let removed_cols: Vec<&FrameColumn> =
        left.columns.iter().filter(|c| c.name != left_key && !right_names.contains(c.name.as_str())).collect();
    let added_cols: Vec<&FrameColumn> =
        right.columns.iter().filter(|c| c.name != right_key && !left_names.contains(c.name.as_str())).collect();

    let (mut price_idx, mut qty_idx) = (None, None);
    for (i, (l, r)) in shared.iter().enumerate() {
        let numbers = l.ty == FrameColType::Number && r.ty == FrameColType::Number;
        if numbers && price_column.as_deref() == Some(l.name.as_str()) {
            price_idx = Some(i);
        }
        if numbers && qty_column.as_deref() == Some(l.name.as_str()) {
            qty_idx = Some(i);
        }
    }
    let pvm_cols = price_idx.zip(qty_idx);

    let mut key_values = Vec::new();
    let mut statuses = Vec::new();
    let mut before: Vec<Vec<FrameCell>> = vec![Vec::new(); shared.len()];
    let mut after: Vec<Vec<FrameCell>> = vec![Vec::new(); shared.len()];
    let mut delta: Vec<Vec<FrameCell>> = vec![Vec::new(); shared.len()];
    let mut removed_vals: Vec<Vec<FrameCell>> = vec![Vec::new(); removed_cols.len()];
    let mut added_vals: Vec<Vec<FrameCell>> = vec![Vec::new(); added_cols.len()];
    let mut push_row = |key: &FrameCell, status: &str, li: Option<usize>, ri: Option<usize>| {
        key_values.push(key.clone());
        statuses.push(FrameCell::str(status));
        for (ci, (l, r)) in shared.iter().enumerate() {
            let bv = li.map_or(FrameCell::Null, |i| l.cell_at(i).clone());
            let av = ri.map_or(FrameCell::Null, |i| r.cell_at(i).clone());
            let d = match (&bv, &av) {
                (FrameCell::Num(b), FrameCell::Num(a)) if l.ty == FrameColType::Number => FrameCell::Num(a - b),
                _ => FrameCell::Null,
            };
            before[ci].push(bv);
            after[ci].push(av);
            delta[ci].push(d);
        }
        for (ci, c) in removed_cols.iter().enumerate() {
            removed_vals[ci].push(li.map_or(FrameCell::Null, |i| c.cell_at(i).clone()));
        }
        for (ci, c) in added_cols.iter().enumerate() {
            added_vals[ci].push(ri.map_or(FrameCell::Null, |i| c.cell_at(i).clone()));
        }
    };

    let factor = |present: bool, raw: &FrameCell| -> Option<f64> {
        if !present {
            return Some(0.0);
        }
        if let FrameCell::Num(n) = raw {
            Some(*n)
        } else {
            None
        }
    };
    let (mut added, mut removed, mut changed, mut unchanged, mut skipped) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut total_before, mut total_after, mut pvm_price, mut pvm_volume, mut pvm_mix, mut pvm_excluded) =
        (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    let empty: Vec<usize> = Vec::new();
    for k in &all_keys {
        let l_rows = l_idx.get(k).unwrap_or(&empty);
        let r_rows = r_idx.get(k).unwrap_or(&empty);
        for p in 0..l_rows.len().max(r_rows.len()) {
            let (li, ri) = (l_rows.get(p).copied(), r_rows.get(p).copied());
            let status = match (li, ri) {
                (None, _) => {
                    added += 1.0;
                    "added"
                }
                (Some(_), None) => {
                    removed += 1.0;
                    "removed"
                }
                (Some(li), Some(ri)) => {
                    if shared.iter().any(|(l, r)| !cells_equal(l.cell_at(li), r.cell_at(ri))) {
                        changed += 1.0;
                        "changed"
                    } else {
                        unchanged += 1.0;
                        "unchanged"
                    }
                }
            };
            let key = match li {
                Some(i) => lk.cell_at(i),
                None => rk.cell_at(ri.unwrap_or(0)),
            };
            push_row(key, status, li, ri);
            if let Some((pi, qi)) = pvm_cols {
                let at = |c: &FrameColumn, i: Option<usize>| i.map_or(FrameCell::Null, |i| c.cell_at(i).clone());
                let p0 = factor(li.is_some(), &at(shared[pi].0, li));
                let p1 = factor(ri.is_some(), &at(shared[pi].1, ri));
                let q0 = factor(li.is_some(), &at(shared[qi].0, li));
                let q1 = factor(ri.is_some(), &at(shared[qi].1, ri));
                match (p0, p1, q0, q1) {
                    (Some(p0), Some(p1), Some(q0), Some(q1)) => {
                        total_before += p0 * q0;
                        total_after += p1 * q1;
                        pvm_price += (p1 - p0) * q0;
                        pvm_volume += (q1 - q0) * p0;
                        pvm_mix += (p1 - p0) * (q1 - q0);
                    }
                    _ => pvm_excluded += 1.0,
                }
            }
        }
    }
    for i in 0..ln {
        let kc = lk.cell_at(i);
        if unmatchable_key(kc) {
            push_row(kc, "skipped", Some(i), None);
            skipped += 1.0;
        }
    }
    for i in 0..rn {
        let kc = rk.cell_at(i);
        if unmatchable_key(kc) {
            push_row(kc, "skipped", None, Some(i));
            skipped += 1.0;
        }
    }

    let mut out = vec![
        FrameColumn::new(left_key.clone(), lk.ty, key_values),
        FrameColumn::new("Status", FrameColType::String, statuses),
    ];
    for ((l, r), ((b, a), d)) in shared.iter().zip(before.into_iter().zip(after).zip(delta)) {
        out.push(FrameColumn::new(format!("{} (before)", l.name), l.ty, b));
        out.push(FrameColumn::new(format!("{} (after)", l.name), r.ty, a));
        if l.ty == FrameColType::Number {
            out.push(FrameColumn::new(format!("{} Δ", l.name), FrameColType::Number, d));
        }
    }
    for (c, v) in removed_cols.iter().zip(removed_vals) {
        out.push(FrameColumn::new(format!("{} (removed)", c.name), c.ty, v));
    }
    for (c, v) in added_cols.iter().zip(added_vals) {
        out.push(FrameColumn::new(format!("{} (added)", c.name), c.ty, v));
    }
    let names = make_headers(&out.iter().map(|c| c.name.clone()).collect::<Vec<_>>(), out.len());
    for (c, name) in out.iter_mut().zip(names) {
        c.name = name;
    }
    let pvm = match pvm_cols {
        Some(_) => V::List(Rc::new(
            [total_before, total_after, total_after - total_before, pvm_price, pvm_volume, pvm_mix, pvm_excluded]
                .into_iter()
                .map(V::Num)
                .collect(),
        )),
        None => V::Null,
    };
    let summary = V::List(Rc::new(vec![
        V::Num(added),
        V::Num(removed),
        V::Num(changed),
        V::Num(unchanged),
        V::Num(skipped),
        str_list(added_cols.iter().map(|c| c.name.clone())),
        str_list(removed_cols.iter().map(|c| c.name.clone())),
        pvm,
    ]));
    Ok(FrameOut::FrameAnd(FrameValue { columns: out }, summary))
}

// ─── Nest ───────────────────────────────────────────────────────────────────────

/// The output names (the keys', then the nested column's) and each key tuple's rows, in first-seen order.
fn nest_groups(f: &FrameValue, args: &[V]) -> Res<FrameOut> {
    let keys: Vec<String> = list_arg(args, 0)?
        .iter()
        .map(|v| if let V::Str(s) = v { Ok(s.to_string()) } else { Err(bad()) })
        .collect::<Res<_>>()?;
    let nested = str_arg(args, 1)?;
    let key_cols: Vec<&FrameColumn> = keys.iter().map(|k| require_column(f, k)).collect::<Res<_>>()?;
    let mut index: FxHashMap<Vec<CellKey>, usize> = FxHashMap::default();
    let mut groups: Vec<Vec<usize>> = Vec::new();
    for i in 0..frame_row_count(f) {
        let key: Vec<CellKey> = key_cols.iter().map(|c| cell_key(c.cell_at(i))).collect();
        match index.get(&key) {
            Some(&g) => groups[g].push(i),
            None => {
                index.insert(key, groups.len());
                groups.push(vec![i]);
            }
        }
    }
    let nested = trim_space(&nested);
    let mut header = keys.clone();
    header.push(if nested.is_empty() { "items".to_string() } else { nested.to_string() });
    let names = make_headers(&header, keys.len() + 1);
    let groups =
        groups.into_iter().map(|g| V::List(Rc::new(g.into_iter().map(|i| V::Num(i as f64)).collect()))).collect();
    Ok(FrameOut::Value(V::List(Rc::new(vec![str_list(names), V::List(Rc::new(groups))]))))
}

// ─── Lookup ─────────────────────────────────────────────────────────────────────

/// `/^-?\d+(\.\d+)?$/`
fn plain_decimal(t: &str) -> bool {
    let body = t.trim_prefix('-');
    let (int, frac) = match body.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (body, None),
    };
    !int.is_empty()
        && int.bytes().all(|b| b.is_ascii_digit())
        && frac.is_none_or(|f| !f.is_empty() && f.bytes().all(|b| b.is_ascii_digit()))
}

/// The lookup text read as the key column's type.
fn lookup_needle(lookup: &str, ty: FrameColType) -> Res<V> {
    Ok(match ty {
        FrameColType::Logical => match crate::value_kinds::logical_or_type_error(&FrameCell::str(lookup), "Lookup") {
            Ok(Some(b)) => V::Bool(b),
            Ok(None) => V::Null,
            Err(e) => return Err(FrameOut::Error(e)),
        },
        FrameColType::Date => {
            let t = trim_space(lookup);
            if plain_decimal(t) {
                V::Num(t.parse::<f64>().unwrap_or(f64::NAN))
            } else {
                match crate::excel_criteria::parse_date(t) {
                    crate::excel_criteria::DateReading::Serial(s) => V::Num(s),
                    crate::excel_criteria::DateReading::NotADate | crate::excel_criteria::DateReading::Ambiguous(_) => {
                        V::Num(f64::NAN)
                    }
                }
            }
        }
        FrameColType::Number => V::Num(crate::value_kinds::decimal_from_text(lookup)),
        FrameColType::String => V::str(lookup),
    })
}

/// How a lookup matches, Filter's ops ([[C10]] socketLattice keeps a text test on text): `eq` exactly, `lte` / `gte`
/// the closest key at most / at least (XLOOKUP's -1 and 1), `lt` / `gt` the closest strictly below / above, and
/// the rest the first (or last) row Filter's test passes.
enum LookupHow {
    Match(crate::excel_functions::Matcher<Vec<V>>),
    Strict { below: bool, nums: Vec<(f64, usize)>, texts: Vec<(String, usize)> },
    Test(crate::frame_verbs::FilterOp),
}

/// What a frame lookup reads once for every lookup value in a list of them: the In column, its type and its keys.
struct LookupPlan {
    ty: FrameColType,
    last: bool,
    how: LookupHow,
}

/// Distinct number keys and distinct text keys, each with the row the search meets first.
type Steps = (Vec<(f64, usize)>, Vec<(String, usize)>);

/// Each distinct key (numbers, and text lowercased in character-code order, [[C59]] byteStringOrder) with the row
/// the search meets first.
fn lookup_steps(keys: &[V], last: bool) -> Steps {
    let mut nums: Vec<(f64, usize)> = Vec::new();
    let mut texts: Vec<(String, usize)> = Vec::new();
    for (i, k) in keys.iter().enumerate() {
        match k {
            V::Num(x) if x.is_finite() => nums.push((x + 0.0, i)),
            V::Str(t) => texts.push((lower_text(t).into_owned(), i)),
            _ => {}
        }
    }
    let by_row = |a: usize, b: usize| if last { b.cmp(&a) } else { a.cmp(&b) };
    nums.sort_by(|a, b| a.0.total_cmp(&b.0).then(by_row(a.1, b.1)));
    nums.dedup_by(|later, first| later.0 == first.0);
    texts.sort_by(|a, b| a.0.cmp(&b.0).then(by_row(a.1, b.1)));
    texts.dedup_by(|later, first| later.0 == first.0);
    (nums, texts)
}

/// Row indices over a frame (the cube its node reads, made from it): args are the In column, the lookup text,
/// the mode (a Filter op) and the search mode. None where nothing matched. `plan` holds the column's keys across the
/// lookups of one call.
fn lookup_row_index(f: &FrameValue, args: &[V], plan: &std::cell::RefCell<Option<LookupPlan>>) -> Res<Option<usize>> {
    use crate::excel_functions::{MatchMode, Matcher};
    use crate::frame_verbs::FilterOp;
    let (column, lookup) = (str_arg(args, 0)?, str_arg(args, 1)?);
    let key = require_column(f, &column)?;
    if plan.borrow().is_none() {
        let op: FilterOp = opt_str_arg(args, 2)?.as_deref().unwrap_or("eq").parse().map_err(|_| bad())?;
        let last = opt_str_arg(args, 3)?.as_deref() == Some("last");
        let keys = || key.values.iter().map(cell_to_v).collect::<Vec<V>>();
        let approximate = |mm| {
            if key.ty == FrameColType::Logical {
                return Err(FrameOut::Error(sol_error(
                    ErrorCode::Value,
                    "A closest-match lookup needs a number, date or text column",
                )));
            }
            Ok(mm)
        };
        // The column is read whole either way, so even one lookup indexes it.
        let how = match op {
            FilterOp::Eq => LookupHow::Match(Matcher::new(keys(), MatchMode::Exact, last, usize::MAX)),
            FilterOp::Lte => {
                LookupHow::Match(Matcher::new(keys(), approximate(MatchMode::NextSmaller)?, last, usize::MAX))
            }
            FilterOp::Gte => {
                LookupHow::Match(Matcher::new(keys(), approximate(MatchMode::NextLarger)?, last, usize::MAX))
            }
            FilterOp::Lt | FilterOp::Gt => {
                approximate(MatchMode::Exact)?;
                let (nums, texts) = lookup_steps(&keys(), last);
                LookupHow::Strict { below: op == FilterOp::Lt, nums, texts }
            }
            FilterOp::Neq
            | FilterOp::Contains
            | FilterOp::StartsWith
            | FilterOp::EndsWith
            | FilterOp::IsBlank
            | FilterOp::NotBlank => {
                crate::frame_verbs::require_text_column(op, key.ty, &column).map_err(FrameOut::Error)?;
                LookupHow::Test(op)
            }
            _ => return Err(bad()),
        };
        *plan.borrow_mut() = Some(LookupPlan { ty: key.ty, last, how });
    }
    let plan = plan.borrow();
    let plan = plan.as_ref().expect("planned above");
    match &plan.how {
        LookupHow::Match(m) => {
            let needle = lookup_needle(&lookup, plan.ty)?;
            let exact = matches!(m.mode(), MatchMode::Exact);
            if !exact && !matches!(needle, V::Str(_)) && !matches!(needle, V::Num(n) if n.is_finite()) {
                return Ok(None);
            }
            Ok(m.find(&needle).unwrap_or(None))
        }
        LookupHow::Strict { below, nums, texts } => {
            let at = match lookup_needle(&lookup, plan.ty)? {
                V::Num(x) if x.is_finite() => {
                    let k = if *below {
                        nums.partition_point(|&(v, _)| v < x)
                    } else {
                        nums.partition_point(|&(v, _)| v <= x)
                    };
                    if *below {
                        k.checked_sub(1).map(|j| nums[j].1)
                    } else {
                        nums.get(k).map(|s| s.1)
                    }
                }
                V::Str(t) => {
                    let want = lower_text(&t);
                    let k = if *below {
                        texts.partition_point(|(v, _)| v.as_str() < want.as_ref())
                    } else {
                        texts.partition_point(|(v, _)| v.as_str() <= want.as_ref())
                    };
                    if *below {
                        k.checked_sub(1).map(|j| texts[j].1)
                    } else {
                        texts.get(k).map(|s| s.1)
                    }
                }
                _ => None,
            };
            Ok(at)
        }
        LookupHow::Test(op) => {
            let value = FrameCell::str(&lookup);
            let mut pass = crate::frame_verbs::compile_filter(*op, &value, plan.ty, false).map_err(FrameOut::Error)?;
            let n = key.values.len();
            for s in 0..n {
                let i = if plan.last { n - 1 - s } else { s };
                if pass(key.cell_at(i)).map_err(FrameOut::Error)? {
                    return Ok(Some(i));
                }
            }
            Ok(None)
        }
    }
}

/// The Return column's cell on the matched row, or `undefined` where nothing matched.
fn lookup_cell(f: &FrameValue, args: &[V], plan: &std::cell::RefCell<Option<LookupPlan>>) -> Res<V> {
    let ret_name = str_arg(args, 1)?;
    let mut idx_args = vec![args[0].clone()];
    idx_args.extend(args.iter().skip(2).cloned());
    let idx = lookup_row_index(f, &idx_args, plan)?;
    let ret = require_column(f, &ret_name)?;
    Ok(idx.map_or(V::Undef, |i| cell_to_v(ret.cell_at(i))))
}

/// The row at a 0-based index as a one-row frame (blank past the end).
fn frame_row_at(f: &FrameValue, i: f64) -> Res<FrameOut> {
    if !(i >= 0.0 && i.fract() == 0.0) {
        return Err(bad());
    }
    Ok(FrameOut::Frame(crate::frame_verbs::reorder_rows(f, &[i as usize])))
}

// ─── Columns ────────────────────────────────────────────────────────────────────

/// Add Column with the header's unit already parsed off (the caller tags it): args are the name, the cells and the
/// type. Beside the frame, the index the column landed at.
fn add_column(f: &FrameValue, args: &[V]) -> Res<FrameOut> {
    let name = str_arg(args, 0)?;
    let values: Vec<FrameCell> = list_arg(args, 1)?.iter().map(v_cell).collect::<Res<_>>()?;
    let ty: FrameColType = str_arg(args, 2)?.parse().map_err(|_| bad())?;
    let clean = trim_space(&name);
    let mut columns = f.columns.clone();
    let at = match f.columns.iter().position(|c| c.name == clean) {
        Some(i) => {
            columns[i] = FrameColumn::new(columns[i].name.clone(), ty, values);
            i
        }
        None => {
            let mut names: Vec<String> = f.columns.iter().map(|c| c.name.clone()).collect();
            names.push(clean.to_string());
            let last = make_headers(&names, names.len()).pop().unwrap_or_default();
            columns.push(FrameColumn::new(last, ty, values));
            f.columns.len()
        }
    };
    Ok(FrameOut::FrameAnd(FrameValue { columns }, V::Num(at as f64)))
}

/// The matrix (blank where a column is text) and the headers.
fn split_frame(f: &FrameValue) -> V {
    let headers = str_list(f.columns.iter().map(|c| c.name.clone()));
    if f.columns.iter().any(|c| c.ty == FrameColType::String) {
        return V::List(Rc::new(vec![V::Null, headers]));
    }
    let rows = Vec::from_fn(frame_row_count(f), |i| {
        V::List(Rc::new(
            f.columns
                .iter()
                .map(|c| match c.values.get(i) {
                    Some(FrameCell::Num(n)) => V::Num(*n),
                    Some(FrameCell::Bool(b)) => V::Num(if *b { 1.0 } else { 0.0 }),
                    _ => V::Num(f64::NAN),
                })
                .collect(),
        ))
    });
    V::List(Rc::new(vec![V::List(Rc::new(rows)), headers]))
}

/// A number the cell reads as, over the cells that cross (a unit cell doesn't).
fn cell_to_number(c: &FrameCell) -> Option<f64> {
    match c {
        FrameCell::Num(n) => n.is_finite().then_some(*n),
        FrameCell::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        FrameCell::Str(s) => Some(crate::value_kinds::decimal_from_text(s)).filter(|n| n.is_finite()),
        _ => None,
    }
}

/// The cells as the known type, or the one every present cell shares (text otherwise).
pub(crate) fn typed_column(
    name: String,
    cells: &[FrameCell],
    length: usize,
    known: Option<FrameColType>,
) -> FrameColumn {
    let present = || cells.iter().filter(|c| !matches!(c, FrameCell::Null | FrameCell::Err(_)));
    let any = present().next().is_some();
    let ty = known.unwrap_or(if any && present().all(|c| matches!(c, FrameCell::Num(_))) {
        FrameColType::Number
    } else if any && present().all(|c| matches!(c, FrameCell::Bool(_))) {
        FrameColType::Logical
    } else {
        FrameColType::String
    });
    let values = Vec::from_fn(length, |i| match cells.get(i).unwrap_or(&FrameCell::Null) {
        c @ (FrameCell::Null | FrameCell::Err(_)) => c.clone(),
        c => match ty {
            FrameColType::String => match c {
                FrameCell::Str(_) => c.clone(),
                other => FrameCell::str(&js_string(other)),
            },
            FrameColType::Logical => match c {
                FrameCell::Bool(_) => c.clone(),
                other => FrameCell::Bool(lower_text(trim_space(&js_string(other))) == "true"),
            },
            _ => match c {
                FrameCell::Num(_) => c.clone(),
                other => FrameCell::Num(cell_to_number(other).unwrap_or(f64::NAN)),
            },
        },
    });
    FrameColumn::new(name, ty, values)
}

fn names_arg(args: &[V], i: usize) -> Res<Vec<String>> {
    match args.get(i) {
        None | Some(V::Undef) | Some(V::Null) => Ok(Vec::new()),
        Some(V::List(items)) => {
            Ok(items.iter().map(|v| if let V::Str(s) = v { s.to_string() } else { String::new() }).collect())
        }
        _ => Err(bad()),
    }
}

fn matrix_arg(args: &[V], i: usize) -> Res<Vec<Vec<FrameCell>>> {
    list_arg(args, i)?
        .iter()
        .map(|row| match row {
            V::List(cells) => cells.iter().map(v_cell).collect::<Res<Vec<_>>>(),
            _ => Err(bad()),
        })
        .collect()
}

/// Every column a number column, the cells as they come, or with `typed` each column typed by its cells, over names
/// whose units the caller parsed off.
fn build_frame(args: &[V], typed: bool) -> Res<FrameOut> {
    let matrix = matrix_arg(args, 0)?;
    let names = names_arg(args, 1)?;
    let known = if typed {
        match args.get(2) {
            Some(V::Str(t)) => Some(t.parse().map_err(|_| bad())?),
            None | Some(V::Undef) | Some(V::Null) => None,
            _ => return Err(bad()),
        }
    } else {
        None
    };
    let ncols = matrix.iter().map(Vec::len).max().unwrap_or(0);
    let headers = make_headers(&names, ncols);
    let columns = headers
        .into_iter()
        .enumerate()
        .map(|(j, name)| {
            let cells: Vec<FrameCell> =
                matrix.iter().map(|row| row.get(j).cloned().unwrap_or(FrameCell::Null)).collect();
            if typed {
                typed_column(name, &cells, matrix.len(), known)
            } else {
                FrameColumn::new(name, FrameColType::Number, cells)
            }
        })
        .collect();
    Ok(FrameOut::Frame(FrameValue { columns }))
}

/// Named lists as typed columns, as long as the longest; args are the names, the lists (a bare
/// value is a one-item list) and each list's known type or blank.
fn frame_from_lists(args: &[V]) -> Res<FrameOut> {
    let names = names_arg(args, 0)?;
    let lists: Vec<Vec<FrameCell>> = list_arg(args, 1)?
        .iter()
        .map(|v| match v {
            V::List(items) => items.iter().map(v_cell).collect::<Res<Vec<_>>>(),
            other => Ok(vec![v_cell(other)?]),
        })
        .collect::<Res<_>>()?;
    let known: Vec<Option<FrameColType>> = list_arg(args, 2)?
        .iter()
        .map(|v| match v {
            V::Str(t) => t.parse().map(Some).map_err(|_| bad()),
            _ => Ok(None),
        })
        .collect::<Res<_>>()?;
    let length = lists.iter().map(Vec::len).max().unwrap_or(0);
    let headers = make_headers(&names, lists.len());
    let columns = headers
        .into_iter()
        .zip(&lists)
        .enumerate()
        .map(|(i, (name, cells))| typed_column(name, cells, length, known.get(i).copied().flatten()))
        .collect();
    Ok(FrameOut::Frame(FrameValue { columns }))
}
