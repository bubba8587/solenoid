//! [[B17]] typedValueModel, [[C48]] appendLadder.
//! The frame cards whose verb reads whole frames or a ref's columns: Join, Append, Bind Columns, Table Size, Slicer and
//! PIVOTBY (`tree/specs/computation/node-bodies.md` § What has moved, Backend frame verbs).

use super::frames::{card as first, core_cell, from_core, json_num, str_input, to_core, trimmed};
use super::list::literal_items;
use super::refs;
use super::stats::first_raw;
use super::verbs::{column_list, drop_nothing, flat_column, nullish, pass, plan, shown};
use super::Cv;
use super::{err, kit, list, Answer, Call, Column, Cube, CubeColumn, Frame};
use crate::error_value::{sol_error, ErrorCode};
use crate::excel_functions::{value_text, V};
use crate::frame::{case_twin, column_not_found, FrameCell, FrameColType, FrameValue};
use crate::frame_ref::FrameRef;
use crate::frame_verbs::{
    append_frames, bind_columns, compile_filter, join_frames_reported, pivot_frame_calc, split_pivot_totals, FilterOp,
    JoinOpts, PivotCalc, PivotSpec,
};
use crate::join_report::JoinReport;
use crate::jsnum::{number_to_string, trim_space};
use crate::string_order::compare_strings;
use serde_json::{json, Map, Value as Json};
use std::collections::HashSet;
use std::rc::Rc;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    let answer = match kind {
        "JoinNode" => join(c),
        "AppendNode" | "BindColumnsNode" => stack(c, kind == "AppendNode"),
        "TableInfoNode" => return Some(table_info(c)),
        "SlicerNode" => slicer(c),
        "TimelineNode" => timeline(c),
        "ControlsNode" => controls(c),
        "PivotNode" => pivot(c),
        _ => return None,
    };
    Some(answer.and_then(|outs| shown(c, outs)))
}

fn one(key: &str, v: impl Into<Cv>) -> Answer {
    Ok(vec![(key.into(), v.into())])
}

fn texts(names: &[String]) -> V {
    list(names.iter().map(|s| V::str(s)).collect())
}

fn row_count(f: &Frame) -> usize {
    f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0)
}

/// An input's frame as a verb reads it whole: a ref's plan run, a value taken once.
fn whole(v: &Cv) -> Result<Rc<FrameValue>, V> {
    match v {
        Cv::Ref(r) => r.flush().map(|f| f.frame.clone()).map_err(V::err),
        v => match refs::planned(v) {
            Some(r) => Ok(r.base().clone()),
            None => Err(super::frames::thrown("the input isn't a frame")),
        },
    }
}

/// The columns a join adds to carry each side's row number, so a Cube's lists and tables find their rows again.
const ROW_LEFT: &str = "\u{1}left row";
const ROW_RIGHT: &str = "\u{1}right row";

/// A join's input as the verb reads it: its flat rows, and, for a Cube (a vault folder's notes, say), the columns
/// holding lists or tables, which ride along by a row-number column added under `tag`.
fn join_side(v: &Cv, tag: &str) -> Result<(Rc<FrameValue>, Vec<CubeColumn>), V> {
    let Cv::Cube(k) = v else { return Ok((whole(v)?, Vec::new())) };
    let mut flat = flat_cube(k);
    let nested: Vec<CubeColumn> =
        k.columns.iter().filter(|col| !flat.columns.iter().any(|f| f.name == col.name)).cloned().collect();
    if !nested.is_empty() {
        let rows = k.columns.iter().map(|col| col.cells.len()).max().unwrap_or(0);
        flat.columns.push(Column {
            name: tag.to_string(),
            ty: FrameColType::Number,
            values: Vec::from_fn(rows, |i| V::Num(i as f64)),
            unit: None,
            format: None,
            raw: None,
        });
    }
    Ok((Rc::new(to_core(&flat)), nested))
}

/// The joined rows as a Cube with each side's lists and tables beside them, read back by the row-number columns; a
/// row the join gave no partner is blank there.
fn with_nested(joined: &Frame, left: &[CubeColumn], right: &[CubeColumn]) -> Cv {
    let carried = |name: &str| name == ROW_LEFT || name == ROW_RIGHT;
    let mut cols: Vec<CubeColumn> = joined
        .columns
        .iter()
        .filter(|col| !carried(&col.name))
        .map(|col| CubeColumn {
            name: col.name.clone(),
            cells: col
                .values
                .iter()
                .map(|v| match &col.unit {
                    Some(u) => Cv::V(super::frames::tag_cell_unit(v, u)),
                    None => Cv::V(v.clone()),
                })
                .collect(),
            ty: Some(col.ty),
            format: col.format.clone(),
        })
        .collect();
    for (tag, nested) in [(ROW_LEFT, left), (ROW_RIGHT, right)] {
        let Some(at) = joined.columns.iter().find(|col| col.name == tag) else { continue };
        for n in nested {
            let cells = at
                .values
                .iter()
                .map(|v| match v {
                    V::Num(i) => n.cells.get(*i as usize).cloned().unwrap_or(Cv::NULL),
                    _ => Cv::NULL,
                })
                .collect();
            cols.push(CubeColumn { cells, ..n.clone() });
        }
    }
    super::frames::cube_from_columns(cols)
}

/// A verb's frame as a ref planning nothing yet; its error as the answer.
fn answered(r: Result<FrameValue, crate::error_value::SolError>) -> Cv {
    match r {
        Ok(f) => Cv::Ref(FrameRef::source(Rc::new(f))),
        Err(e) => Cv::V(V::err(e)),
    }
}

// ─── Join, Append, Bind Columns ─────────────────────────────────────────────────

/// A key field's column names; `None` where a wired one is blank.
fn key_names(c: &Call, key: &str, label: &str) -> Result<Option<Vec<String>>, V> {
    let read = c.read_input(key, list(Vec::new()));
    if matches!(read, V::Null) {
        return Ok(None);
    }
    let cells = if let V::List(l) = &read { l.as_slice() } else { std::slice::from_ref(&read) };
    let mut names = Vec::new();
    for v in cells {
        if matches!(v, V::Null) {
            return Ok(None);
        }
        names.push(trimmed(v, label)?);
    }
    if names.iter().all(String::is_empty) {
        return Ok(Some(Vec::new()));
    }
    if names.iter().any(String::is_empty) {
        return Err(V::err(sol_error(ErrorCode::Value, format!("{label} has a blank among its names"))));
    }
    Ok(Some(names))
}

/// Join, and the report its card's note and panel read.
fn join(c: &mut Call) -> Answer {
    let mut report = None;
    let answer = joined(c, &mut report);
    c.show("cachedReport", report.map_or(Cv::NULL, |r| Cv::Json(Rc::new(json!(r)))));
    answer
}

fn joined(c: &Call, report: &mut Option<JoinReport>) -> Answer {
    let left = first(c, "left");
    let right = first(c, "right");
    let lk = key_names(c, "leftKey", "The left key")?;
    let rk = key_names(c, "rightKey", "The right key")?;
    let how = c.field_str("how", "inner").to_string();
    // Only the as-of join reads `tolerance`, so a wired blank must not blank the other joins.
    let tolerance = if how == "asof" { c.read("tolerance") } else { V::Undef };
    let (Some(lk), Some(rk), false) = (lk, rk, matches!(tolerance, V::Null)) else {
        return one("frame", V::Null);
    };
    // An as-of join reads a sorted key, so it waits for one; every join waits for both tables.
    if left.is_nullish() || right.is_nullish() || (lk.is_empty() && how == "asof") {
        return one("frame", V::Null);
    }
    // Both keys blank match whole rows (`join_whole_rows`); a right key alone names nothing to match it to.
    if lk.is_empty() && !rk.is_empty() && how != "cross" {
        return Err(V::err(sol_error(
            ErrorCode::Value,
            "Name the left key too, or leave both keys blank to match whole rows".to_string(),
        )));
    }
    let rk = if rk.is_empty() { lk.clone() } else { rk };
    let direction = c.field_str("asofDirection", "backward").to_string();
    let mut opts = json!({ "leftKeys": lk, "rightKeys": rk, "how": how, "asofDirection": direction });
    match &tolerance {
        V::Num(n) if n.is_finite() => opts["asofTolerance"] = json_num(*n),
        V::Num(_) | V::Undef => {}
        v => opts["asofTolerance"] = super::frames::to_json(v),
    }
    let out = (|| {
        let ((l, l_nested), (r, r_nested)) = (join_side(&left, ROW_LEFT)?, join_side(&right, ROW_RIGHT)?);
        let opts: JoinOpts = serde_json::from_value(opts)
            .map_err(|e| V::err(sol_error(ErrorCode::Error, format!("bad argument \"opts\": {e}"))))?;
        let made = join_frames_reported(&l, &r, &opts);

        if l_nested.is_empty() && r_nested.is_empty() {
            return Ok(answered(made.map(|(joined, r)| {
                *report = r;
                joined
            })));
        }
        let (joined, r) = made.map_err(V::err)?;
        *report = r;
        Ok(with_nested(&from_core(&joined), &l_nested, &r_nested))
    })();
    one("frame", out.unwrap_or_else(Cv::V))
}

/// Append and Bind Columns: the wired frames in socket order; one passes on, more combine.
fn stack(c: &mut Call, append: bool) -> Answer {
    let frames: Vec<Cv> = c
        .sockets
        .iter()
        .filter(|s| s.key.starts_with('f'))
        .map(|s| first(c, &s.key))
        .filter(|f| !f.is_nullish())
        .collect();
    match frames.as_slice() {
        [] => one("frame", V::Null),
        [f] => one("frame", pass(f)),
        _ => {
            let out = (|| {
                let whole = frames.iter().map(whole).collect::<Result<Vec<_>, V>>()?;
                let refs: Vec<&FrameValue> = whole.iter().map(Rc::as_ref).collect();
                Ok(answered(if append { append_frames(&refs) } else { Ok(bind_columns(&refs)) }))
            })();
            one("frame", out.unwrap_or_else(Cv::V))
        }
    }
}

// ─── Table Size ─────────────────────────────────────────────────────────────────

fn table_info(c: &mut Call) -> Answer {
    // A frame is counted by its columns and its row count; a ref's rows are never read.
    let counted = |f: &Frame| (V::Num(f.total_rows.unwrap_or(row_count(f) as f64)), V::Num(f.columns.len() as f64));
    let (rows, cols) = match first(c, "matrix") {
        Cv::Frame(f) => counted(&f),
        Cv::Ref(r) => match refs::schema(&r) {
            Ok(f) => counted(&f),
            Err(e) => {
                c.show("cachedRows", V::Null);
                c.show("cachedCols", V::Null);
                return Ok(vec![("rows".into(), Cv::V(e.clone())), ("cols".into(), Cv::V(e))]);
            }
        },
        _ => {
            let input = first_raw(c, "matrix");
            (kit::core_call("ROWS", std::slice::from_ref(&input)), kit::core_call("COLUMNS", &[input]))
        }
    };
    c.show("cachedRows", rows.clone());
    c.show("cachedCols", cols.clone());
    Ok(vec![("rows".into(), Cv::from(rows)), ("cols".into(), Cv::from(cols))])
}

// ─── Slicer ─────────────────────────────────────────────────────────────────────

/// `includes`: SameValueZero, so a NaN finds a NaN and a number never finds its text.
fn same_value_zero(a: &V, b: &V) -> bool {
    match (a, b) {
        (V::Num(x), V::Num(y)) => x == y || (x.is_nan() && y.is_nan()),
        (V::Str(x), V::Str(y)) => x == y,
        (V::Bool(x), V::Bool(y)) => x == y,
        (V::Null, V::Null) | (V::Undef, V::Undef) => true,
        _ => false,
    }
}

/// `same_value_zero`'s classes as a hash key; `None` for a value that equals nothing, itself included.
#[derive(PartialEq, Eq, Hash)]
enum SameValueKey<'a> {
    Num(u64),
    Str(&'a str),
    Bool(bool),
    Undef,
}

fn same_value_key(v: &V) -> Option<SameValueKey<'_>> {
    Some(match v {
        V::Num(x) if x.is_nan() => SameValueKey::Num(f64::NAN.to_bits()),
        V::Num(x) => SameValueKey::Num((x + 0.0).to_bits()),
        V::Str(s) => SameValueKey::Str(s),
        V::Bool(b) => SameValueKey::Bool(*b),
        V::Undef => SameValueKey::Undef,
        _ => return None,
    })
}

/// A column's distinct filled values, numbers by value and anything else by its text. An error is nothing to pick.
fn slicer_uniques(values: &[V]) -> Vec<V> {
    let mut seen = HashSet::new();
    let mut out: Vec<V> = Vec::new();
    for v in values {
        if matches!(v, V::Null | V::Err(_)) || matches!(v, V::Str(s) if s.is_empty()) {
            continue;
        }
        if same_value_key(v).is_some_and(|k| !seen.insert(k)) {
            continue;
        }
        out.push(v.clone());
    }
    crate::decision::sort_by_num(&mut out, |a, b| match (a, b) {
        (V::Num(x), V::Num(y)) => x - y,
        _ => compare_strings(&value_text(a), &value_text(b)) as i32 as f64,
    });
    out
}

/// How many of the values are errors and the first one's code, for a control to say why it doesn't offer them.
fn error_count(values: &[V]) -> Option<Json> {
    let mut errors = values.iter().filter_map(|v| if let V::Err(e) = v { Some(e.code.as_str()) } else { None });
    let code = errors.next()?;
    Some(json!({ "count": errors.count() + 1, "code": code }))
}

/// The picks the column still holds, as themselves: a date or number pick reaches the filter as its number, never as its
/// text, which a Date column would read as typed date text.
fn slicer_picks(picked: &[V], values: &[V]) -> Vec<V> {
    picked.iter().filter(|p| values.iter().any(|v| !nullish(v) && same_value_zero(p, v))).cloned().collect()
}

fn slicer(c: &mut Call) -> Answer {
    let raw = first(c, "frame");
    let picked: Vec<V> = c
        .field("selectedValues")
        .and_then(Json::as_array)
        .map(|a| a.iter().map(super::decode).collect())
        .unwrap_or_default();
    let selected = c.field_str("selectedColumn", "").to_string();
    if let Cv::Ref(r) = &raw {
        let names: Vec<String> = match refs::schema(r) {
            Ok(f) => f.columns.iter().map(|k| k.name.clone()).collect(),
            Err(_) => Vec::new(),
        };
        let name = if names.contains(&selected) { selected } else { names.first().cloned().unwrap_or_default() };
        let col = if name.is_empty() {
            None
        } else {
            match refs::column(r, &name) {
                Ok(k) => k.map(Ok),
                Err(e) => Some(Err(e)),
            }
        };
        c.show("cachedColumns", texts(&names));
        match &col {
            Some(Ok(k)) => {
                c.show("cachedColumnType", V::str(k.ty.as_str()));
                c.show("cachedUniqueValues", list(slicer_uniques(&k.values)));
            }
            _ => c.show("cachedUniqueValues", list(Vec::new())),
        }
        if let Some(Err(e)) = col {
            return one("result", e);
        }
        if name.is_empty() || picked.is_empty() {
            return one("result", plan(&raw, drop_nothing()));
        }
        let kept = match &col {
            Some(Ok(k)) => slicer_picks(&picked, &k.values),
            _ => Vec::new(),
        };
        if kept.is_empty() {
            return one("result", plan(&raw, json!({ "kind": "head", "n": 0 })));
        }
        let conditions: Vec<Json> = kept
            .iter()
            .map(|t| json!({ "column": name, "op": "eq", "value": super::frames::to_json(t), "matchCase": true }))
            .collect();
        return one("result", plan(&raw, json!({ "kind": "filterMulti", "combine": "or", "conditions": conditions })));
    }
    let frame = match &raw {
        Cv::Frame(f) => Some(f.clone()),
        _ => None,
    };
    let names: Vec<String> =
        frame.as_ref().map(|f| f.columns.iter().map(|k| k.name.clone()).collect()).unwrap_or_default();
    c.show("cachedColumns", texts(&names));
    let Some(f) = frame.filter(|f| !f.columns.is_empty()) else {
        c.show("cachedUniqueValues", list(Vec::new()));
        return one("result", if matches!(raw, Cv::Frame(_)) { raw } else { Cv::NULL });
    };
    let col = f.columns.iter().find(|k| k.name == selected).unwrap_or(&f.columns[0]).clone();
    c.show("cachedColumnType", V::str(col.ty.as_str()));
    c.show("cachedUniqueValues", list(slicer_uniques(&col.values)));
    if picked.is_empty() {
        return one("result", raw);
    }
    let needles: Vec<FrameCell> = slicer_picks(&picked, &col.values).iter().map(core_cell).collect();
    let mut preds = Vec::with_capacity(needles.len());
    for n in &needles {
        preds.push(compile_filter(FilterOp::Eq, n, col.ty, true).map_err(V::err)?);
    }
    let mut keep = Vec::new();
    for i in 0..row_count(&f) {
        let cell = col.values.get(i).map(core_cell).unwrap_or(FrameCell::Null);
        for p in preds.iter_mut() {
            if p(&cell).map_err(V::err)? {
                keep.push(i);
                break;
            }
        }
    }
    let columns = f
        .columns
        .iter()
        .map(|k| Column {
            values: keep
                .iter()
                .map(|&i| match k.values.get(i) {
                    Some(V::Undef) | None => V::Null,
                    Some(v) => v.clone(),
                })
                .collect(),
            raw: k.raw.as_ref().and_then(Json::as_array).map(|r| {
                Json::Array(
                    keep.iter().map(|&i| r.get(i).cloned().unwrap_or_else(|| Json::String(String::new()))).collect(),
                )
            }),
            ..k.clone()
        })
        .collect();
    one("result", Cv::Frame(Rc::new(Frame { columns, total_rows: None, approx: None, source: None, layout: None })))
}

// ─── Timeline ───────────────────────────────────────────────────────────────────

/// Filters a Frame to rows whose date column falls within `[startDate, endDate]`, outputting both the filtered Frame
/// and a per-row logical mask for PIVOTBY's Filter input.
fn timeline(c: &mut Call) -> Answer {
    let raw = first(c, "frame");
    let selected = c.field_str("selectedColumn", "").to_string();
    let start = c.field("startDate").and_then(Json::as_f64).filter(|n| n.is_finite());
    let end = c.field("endDate").and_then(Json::as_f64).filter(|n| n.is_finite());

    let materialized = match &raw {
        Cv::Ref(r) => refs::collect(r),
        _ => raw.clone(),
    };
    let frame = match &materialized {
        Cv::Frame(f) => Some(f.clone()),
        Cv::V(v) if v.is_sol_error() => {
            c.show("cachedDateColumns", list(Vec::new()));
            c.show("cachedMinDate", V::Null);
            c.show("cachedMaxDate", V::Null);
            return Ok(vec![("result".into(), Cv::from(v.clone())), ("mask".into(), Cv::from(v.clone()))]);
        }
        _ => None,
    };

    let Some(f) = frame else {
        c.show("cachedDateColumns", list(Vec::new()));
        c.show("cachedMinDate", V::Null);
        c.show("cachedMaxDate", V::Null);
        return Ok(vec![("result".into(), Cv::NULL), ("mask".into(), Cv::NULL)]);
    };

    let date_cols: Vec<String> =
        f.columns.iter().filter(|k| k.ty == FrameColType::Date).map(|k| k.name.clone()).collect();
    c.show("cachedDateColumns", texts(&date_cols));
    let name = if date_cols.contains(&selected) { selected } else { date_cols.first().cloned().unwrap_or_default() };
    let col = f.columns.iter().find(|k| k.name == name);
    let nrows = f.columns.first().map_or(0, |k| k.values.len());

    let serial_of = |v: &V| match v {
        V::Date(d) if d.is_finite() => Some(*d),
        V::Num(n) if n.is_finite() => Some(*n),
        _ => None,
    };

    let (mut min_d, mut max_d) = (f64::INFINITY, f64::NEG_INFINITY);
    if let Some(k) = col {
        for v in &k.values {
            if let Some(d) = serial_of(v) {
                if d < min_d {
                    min_d = d;
                }
                if d > max_d {
                    max_d = d;
                }
            }
        }
    }
    c.show("cachedMinDate", if min_d.is_finite() { V::Num(min_d) } else { V::Null });
    c.show("cachedMaxDate", if max_d.is_finite() { V::Num(max_d) } else { V::Null });

    let (mask_bools, out): (Vec<bool>, Cv) = match col {
        Some(k) if start.is_some() || end.is_some() => {
            let mask_bools: Vec<bool> = (0..nrows)
                .map(|i| {
                    k.values
                        .get(i)
                        .and_then(serial_of)
                        .is_some_and(|d| start.is_none_or(|s| d >= s) && end.is_none_or(|e| d < e.floor() + 1.0))
                })
                .collect();
            let keep: Vec<usize> = mask_bools.iter().enumerate().filter_map(|(i, &ok)| ok.then_some(i)).collect();
            let columns = f
                .columns
                .iter()
                .map(|c| Column {
                    values: keep
                        .iter()
                        .map(|&i| match c.values.get(i) {
                            Some(V::Undef) | None => V::Null,
                            Some(v) => v.clone(),
                        })
                        .collect(),
                    raw: c.raw.as_ref().and_then(Json::as_array).map(|r| {
                        Json::Array(
                            keep.iter()
                                .map(|&i| r.get(i).cloned().unwrap_or_else(|| Json::String(String::new())))
                                .collect(),
                        )
                    }),
                    ..c.clone()
                })
                .collect();
            (
                mask_bools,
                Cv::Frame(Rc::new(Frame { columns, total_rows: None, approx: None, source: None, layout: None })),
            )
        }
        _ => (vec![true; nrows], Cv::Frame(f)),
    };
    let mask = Cv::from(list(mask_bools.into_iter().map(V::Bool).collect()));
    Ok(vec![("result".into(), out), ("mask".into(), mask)])
}

// ─── Controls ───────────────────────────────────────────────────────────────────

/// One control of a Controls card, as its popup saves it in `controlList`.
pub(super) struct ControlSpec {
    pub id: String,
    pub kind: String,
    pub style: String,
    column: String,
    pub label: String,
    multi: bool,
    picked: Vec<V>,
    query: String,
    /// A range filter's ends, a date's as its serial; either open.
    from: Option<f64>,
    to: Option<f64>,
    /// A number's setting, range and step, and the row of the Numbers table it is for ([[controls#Numbers]]).
    pub value: Option<f64>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub step: Option<f64>,
    pub row: Option<String>,
}

fn control_specs(c: &Call) -> Vec<ControlSpec> {
    let Some(Json::Array(list)) = c.field("controlList") else { return Vec::new() };
    let text = |j: &Json, k: &str| j.get(k).and_then(Json::as_str).unwrap_or("").to_string();
    let num = |j: &Json, k: &str| j.get(k).and_then(Json::as_f64).filter(|n| n.is_finite());
    list.iter()
        .filter_map(|j| {
            let id = match j.get("id")? {
                Json::Number(n) => number_to_string(n.as_f64()?),
                Json::String(s) => s.clone(),
                _ => return None,
            };
            Some(ControlSpec {
                kind: match text(j, "kind").as_str() {
                    k @ ("pick" | "number") => k.to_string(),
                    _ => "filter".into(),
                },
                style: match text(j, "style").as_str() {
                    s @ ("dropdown" | "search" | "range" | "dial") => s.to_string(),
                    _ => "pills".into(),
                },
                column: trim_space(&text(j, "column")).to_string(),
                label: trim_space(&text(j, "label")).to_string(),
                multi: j.get("multi").and_then(Json::as_bool).unwrap_or(false),
                picked: j
                    .get("picked")
                    .and_then(Json::as_array)
                    .map(|a| a.iter().map(super::decode).collect())
                    .unwrap_or_default(),
                query: text(j, "query"),
                from: num(j, "from"),
                to: num(j, "to"),
                value: num(j, "value"),
                min: num(j, "min"),
                max: num(j, "max"),
                step: num(j, "step"),
                row: j.get("row").and_then(Json::as_str).map(String::from),
                id,
            })
        })
        .collect()
}

/// A Controls card ([[controls]]): each filter control narrows the data by one column, all of them together, and each
/// pick control hands on one of its wired options. The panel itself leaves as a figure, so a Dashboard draws the same
/// controls and a click there is a click on the card.
fn controls(c: &mut Call) -> Answer {
    // One filter bar narrows every table wired in: Data and each Data 2, 3… beside it, each with its own Filtered.
    let keys: Vec<String> = c
        .sockets
        .iter()
        .map(|s| s.key.clone())
        .filter(|k| k == "data" || (k.starts_with("data") && k[4..].chars().all(|ch| ch.is_ascii_digit())))
        .collect();
    let mut tables: Vec<Table> = Vec::new();
    for key in &keys {
        let raw = first(c, key);
        let source = if raw.is_nullish() { None } else { refs::planned(&raw) };
        let schema = match &source {
            Some(r) => match refs::schema(r) {
                Ok(f) => Some(f),
                Err(e) => return Ok(keys.iter().map(|k| (k.clone(), Cv::V(e.clone()))).collect()),
            },
            None => None,
        };
        let names: Vec<String> =
            schema.as_ref().map(|f| f.columns.iter().map(|k| k.name.clone()).collect()).unwrap_or_default();
        let kept = source.as_ref().map(|r| Cv::Ref(r.clone()));
        tables.push(Table { key: key.clone(), source, schema, names, kept });
    }
    // The popup offers every table's columns, the first table's first.
    let mut names: Vec<String> = Vec::new();
    for t in &tables {
        for n in &t.names {
            if !names.contains(n) {
                names.push(n.clone());
            }
        }
    }
    c.show("cachedColumns", texts(&names));
    let any_schema = tables.iter().any(|t| t.schema.is_some());
    let mut failed: Option<V> = None;
    let mut rows: Vec<Json> = Vec::new();
    let mut outs: Vec<(String, Cv)> = Vec::new();
    let specs = control_specs(c);
    let numbers = super::control_numbers::numbers(c, &specs);
    for (i, spec) in specs.into_iter().enumerate() {
        if spec.kind == "number" {
            continue;
        }
        let shown = if spec.label.is_empty() {
            match (spec.column.is_empty(), spec.kind == "pick", spec.style == "search") {
                (false, _, _) => spec.column.clone(),
                (true, true, _) => format!("Choice {}", i + 1),
                (true, false, true) => "Search".to_string(),
                (true, false, false) => format!("Control {}", i + 1),
            }
        } else {
            spec.label.clone()
        };
        let mut row =
            json!({ "id": spec.id, "kind": spec.kind, "style": spec.style, "label": shown, "multi": spec.multi });
        if spec.kind == "pick" {
            // A list is its own options; a table's first column names them and its second is what they hand on.
            let text = |k: &Column, v: &V| match v {
                V::Num(n) | V::Date(n) if k.ty == FrameColType::Date => {
                    crate::date_serial::format_date_serial(*n, crate::date_serial::DEFAULT_DATE_FORMAT)
                }
                other => value_text(other),
            };
            let (options, labels): (Vec<V>, Option<Vec<String>>) = match first(c, &format!("options{}", spec.id)) {
                Cv::V(V::List(items)) => (items.iter().filter(|v| !nullish(v)).cloned().collect(), None),
                Cv::Frame(f) if f.columns.len() >= 2 => {
                    let (names, vals) = (&f.columns[0], &f.columns[1]);
                    let kept: Vec<usize> = (0..vals.values.len()).filter(|&i| !nullish(&vals.values[i])).collect();
                    (
                        kept.iter().map(|&i| vals.values[i].clone()).collect(),
                        Some(
                            kept.iter()
                                .map(|&i| names.values.get(i).map_or_else(String::new, |v| text(names, v)))
                                .collect(),
                        ),
                    )
                }
                Cv::Frame(f) if f.columns.len() == 1 => {
                    (f.columns[0].values.iter().filter(|v| !nullish(v)).cloned().collect(), None)
                }
                Cv::V(v) if !nullish(&v) => (vec![v], None),
                _ => (Vec::new(), None),
            };
            // An error can't be picked; where there is nothing else, it is what the pick answers.
            let (errors, options_and_labels): (Vec<V>, Vec<(V, Option<String>)>) = {
                let mut names = labels.map(Vec::into_iter);
                let rows = options.into_iter().map(|v| (v, names.as_mut().and_then(Iterator::next)));
                let (bad, good): (Vec<_>, Vec<_>) = rows.partition(|(v, _)| matches!(v, V::Err(_)));
                (bad.into_iter().map(|(v, _)| v).collect(), good)
            };
            let (options, labels): (Vec<V>, Vec<Option<String>>) = options_and_labels.into_iter().unzip();
            let labels: Option<Vec<String>> = labels.into_iter().collect::<Option<Vec<_>>>().filter(|l| !l.is_empty());
            if let Some(n) = error_count(&errors) {
                row["errors"] = n;
            }
            // A pick always holds one option: the one picked while it is still offered, else the first.
            let chosen = spec
                .picked
                .first()
                .and_then(|p| options.iter().find(|o| same_value_zero(p, o)))
                .or(options.first())
                .or(errors.first())
                .cloned()
                .unwrap_or(V::Null);
            row["options"] = Json::Array(options.iter().map(super::frames::to_json).collect());
            if let Some(l) = labels {
                row["labels"] = Json::Array(l.into_iter().map(Json::String).collect());
            }
            row["picked"] = Json::Array(if nullish(&chosen) || matches!(chosen, V::Err(_)) {
                Vec::new()
            } else {
                vec![super::frames::to_json(&chosen)]
            });
            outs.push((format!("pick{}", spec.id), Cv::V(chosen)));
            rows.push(row);
            continue;
        }
        row["column"] = Json::String(spec.column.clone());
        // A table without the column passes the filter by; a column no table has is a misspelling, never every row.
        if !spec.column.is_empty() && any_schema && !names.contains(&spec.column) {
            failed.get_or_insert_with(|| {
                err(
                    ErrorCode::Ref,
                    format!(
                        "The {shown} control's {}",
                        column_not_found(&spec.column, names.iter().map(String::as_str))
                    ),
                )
            });
        }
        if spec.style == "search" {
            row["query"] = Json::String(spec.query.clone());
            let needle = trim_space(&spec.query);
            for t in tables.iter_mut() {
                let searched: Vec<&str> = match &t.schema {
                    Some(f) if !spec.column.is_empty() => {
                        f.columns.iter().filter(|k| k.name == spec.column).map(|k| k.name.as_str()).collect()
                    }
                    Some(f) => {
                        f.columns.iter().filter(|k| k.ty == FrameColType::String).map(|k| k.name.as_str()).collect()
                    }
                    None => Vec::new(),
                };
                if let (Some(k), false, false) = (&t.kept, needle.is_empty(), searched.is_empty()) {
                    let conditions: Vec<Json> = searched
                        .iter()
                        .map(|n| json!({ "column": n, "op": "contains", "value": needle, "matchCase": false }))
                        .collect();
                    t.kept = Some(plan(k, json!({ "kind": "filterMulti", "combine": "or", "conditions": conditions })));
                }
            }
            rows.push(row);
            continue;
        }
        // Each table's own column; the options, bounds and picks read them all, the first table's type and format.
        let mut cols: Vec<Option<Column>> = Vec::new();
        for t in &tables {
            cols.push(match (&t.source, spec.column.is_empty() || !t.names.contains(&spec.column)) {
                (Some(r), false) => match refs::column(r, &spec.column) {
                    Ok(k) => k,
                    Err(e) => return Ok(keys.iter().map(|k| (k.clone(), Cv::V(e.clone()))).collect()),
                },
                _ => None,
            });
        }
        let col = cols.iter().flatten().next().cloned();
        let values: Vec<V> = cols.iter().flatten().flat_map(|k| k.values.iter().cloned()).collect();
        if let Some(n) = error_count(&values) {
            row["errors"] = n;
        }
        row["type"] = Json::String(col.as_ref().map_or("string", |k| k.ty.as_str()).to_string());
        // The column's own format and unit ride along, so the panel writes its values as a table cell or a chart's
        // labels do ([[C118]] formatTravelsWithValue).
        if let Some(k) = &col {
            if let Some(f) = &k.format {
                row["format"] = f.clone();
            }
            if let Some(u) = &k.unit {
                row["unit"] = u.clone();
            }
        }
        if spec.style == "range" {
            // A range keeps the rows whose number or date lies between its ends, each end kept and either open; the
            // column's own span rides along for the fields to show while blank.
            let date = col.as_ref().is_some_and(|k| k.ty == FrameColType::Date);
            let nums: Vec<f64> = values
                .iter()
                .filter_map(|v| match v {
                    V::Num(n) | V::Date(n) if n.is_finite() => Some(*n),
                    _ => None,
                })
                .collect();
            if let (Some(lo), Some(hi)) = (nums.iter().copied().reduce(f64::min), nums.iter().copied().reduce(f64::max))
            {
                row["bounds"] = json!([lo, hi]);
            }
            row["from"] = spec.from.map_or(Json::Null, |n| json!(n));
            row["to"] = spec.to.map_or(Json::Null, |n| json!(n));
            rows.push(row);
            let end = |n: f64| super::frames::to_json(&if date { V::Date(n) } else { V::Num(n) });
            let conditions: Vec<Json> = [("gte", spec.from), ("lte", spec.to)]
                .into_iter()
                .filter_map(|(op, n)| n.map(|n| json!({ "column": spec.column, "op": op, "value": end(n) })))
                .collect();
            if conditions.is_empty() {
                continue;
            }
            // Text compares with a number in no order anyone means, so an end on such a column is refused.
            // A logical is 0 or 1, so a range over one stands ([[C133]] logicalIsZeroOrOne).
            if cols.iter().flatten().any(|k| k.ty == FrameColType::String && filled(k)) {
                failed.get_or_insert_with(|| {
                    err(
                        ErrorCode::Type,
                        format!(
                            "The {shown} control is a range, and \"{}\" holds text. Pick a number or date column, or cast it first.",
                            spec.column
                        ),
                    )
                });
                continue;
            }
            for (t, own) in tables.iter_mut().zip(&cols) {
                if let (Some(k), Some(_)) = (&t.kept, own) {
                    t.kept =
                        Some(plan(k, json!({ "kind": "filterMulti", "combine": "and", "conditions": conditions })));
                }
            }
            continue;
        }
        row["options"] = Json::Array(slicer_uniques(&values).iter().map(super::frames::to_json).collect());
        let picks = slicer_picks(&spec.picked, &values);
        row["picked"] = Json::Array(picks.iter().map(super::frames::to_json).collect());
        // A pick the data no longer holds still narrows it, to nothing when it is the only one, so the panel shows it.
        if col.is_some() {
            let missing: Vec<Json> = spec
                .picked
                .iter()
                .filter(|p| !picks.iter().any(|q| same_value_zero(p, q)))
                .map(super::frames::to_json)
                .collect();
            if !missing.is_empty() {
                row["missing"] = Json::Array(missing);
            }
        }
        rows.push(row);
        if spec.picked.is_empty() {
            continue;
        }
        for (t, own) in tables.iter_mut().zip(&cols) {
            let (Some(k), Some(_)) = (&t.kept, own) else { continue };
            t.kept = Some(if picks.is_empty() {
                plan(k, json!({ "kind": "head", "n": 0 }))
            } else {
                let conditions: Vec<Json> = picks
                    .iter()
                    .map(|v| json!({ "column": spec.column, "op": "eq", "value": super::frames::to_json(v), "matchCase": true }))
                    .collect();
                plan(k, json!({ "kind": "filterMulti", "combine": "or", "conditions": conditions }))
            });
        }
    }
    rows.extend(numbers.rows);
    let mut payload = json!({ "kind": "controls", "rows": rows });
    if let Cv::V(V::Err(e)) = &numbers.values {
        payload["numbersError"] = Json::String(e.message.to_string());
    }
    if let Cv::Frame(f) = &numbers.values {
        let in_error = f.columns[1].values.iter().zip(&f.columns[0].values).filter(|(v, _)| matches!(v, V::Err(_)));
        let held: Vec<Json> =
            in_error.map(|(_, n)| json!(crate::jsnum::trim_space(&crate::excel_functions::value_text(n)))).collect();
        if !held.is_empty() {
            payload["numbersHeld"] = Json::Array(held);
        }
    }
    let label = c.field_str("label", "");
    let title = if label.is_empty() { "Controls" } else { label };
    let chart =
        json!({ "__chart": true, "op": "controls", "values": null, "payload": payload, "options": {}, "title": title });
    let filtered: Vec<(String, Cv)> = tables
        .into_iter()
        .map(|t| {
            let out = match (&failed, t.kept) {
                (Some(e), _) => Cv::V(e.clone()),
                (None, Some(k)) => k,
                (None, None) => Cv::NULL,
            };
            (t.key, out)
        })
        .collect();
    if let Some((_, data)) = filtered.iter().find(|(k, _)| k == "data") {
        c.show("cachedResult", data.clone());
    }
    let chart = Cv::Json(Rc::new(chart));
    c.show("cachedChart", chart.clone());
    let mut answer = filtered;
    answer.push(("controls".to_string(), chart));
    answer.extend(outs);
    answer.push(("values".to_string(), numbers.values));
    answer.extend(numbers.outs);
    Ok(answer)
}

/// Whether a column holds anything: one with no values yet reads as text for want of any other type.
fn filled(k: &Column) -> bool {
    k.values.iter().any(|v| !nullish(v) && !matches!(v, V::Str(s) if s.is_empty()))
}

/// A table the Controls narrow: its socket, its planned source and schema, and what its filters have kept so far.
struct Table {
    key: String,
    source: Option<Rc<crate::frame_ref::FrameRef>>,
    schema: Option<Rc<Frame>>,
    names: Vec<String>,
    kept: Option<Cv>,
}

// ─── PIVOTBY ────────────────────────────────────────────────────────────────────

const AXES: [&str; 3] = ["rowFields", "colFields", "values"];

/// The text a field-value filter keys a cell by.
fn pivot_cell_key(v: &V) -> String {
    match v {
        V::Null | V::Undef => String::new(),
        V::Err(e) => e.code.to_string(),
        V::Bool(b) => (if *b { "TRUE" } else { "FALSE" }).into(),
        V::Num(n) => number_to_string(*n),
        v => value_text(v),
    }
}

/// How many of a filter field's values the editor lists, as Excel's filter list does.
const FILTER_LIST_MAX: usize = 10_000;
/// How many values a field not yet filtering lists: enough to start, read no further than it needs.
const FIELD_PEEK: usize = 200;

/// A field's distinct keys for the editor's checklist: a filtering field's all of them, sorted (numbers and dates by
/// value, text by character code, the blank last) and capped at `FILTER_LIST_MAX`, with how many there are; any
/// other field's first `FIELD_PEEK`, as found.
fn distinct_keys(values: &[V], filtering: bool) -> (Vec<String>, usize) {
    let mut seen = HashSet::new();
    let mut out: Vec<(&V, String)> = Vec::new();
    for v in values {
        let k = pivot_cell_key(v);
        if seen.insert(k.clone()) {
            out.push((v, k));
            if !filtering && out.len() >= FIELD_PEEK {
                break;
            }
        }
    }
    let total = out.len();
    if filtering {
        let rank = |v: &V| match v {
            V::Num(_) | V::Date(_) => 0,
            V::Null | V::Undef => 3,
            V::Err(_) => 2,
            _ => 1,
        };
        let num = |v: &V| match v {
            V::Num(n) | V::Date(n) => *n,
            _ => 0.0,
        };
        out.sort_by(|(a, ka), (b, kb)| {
            rank(a).cmp(&rank(b)).then_with(|| match rank(a) {
                0 => num(a).total_cmp(&num(b)),
                _ => compare_strings(ka, kb),
            })
        });
        out.truncate(FILTER_LIST_MAX);
    }
    (out.into_iter().map(|(_, k)| k).collect(), total)
}

fn source_column(k: &Column, (distinct, total): (Vec<String>, usize)) -> Json {
    json!({ "name": k.name, "type": k.ty.as_str(), "distinct": distinct, "distinctTotal": total })
}

/// The editor's field list, which crosses as a list where it is empty.
fn show_sources(c: &mut Call, sources: Vec<Json>) {
    let v = if sources.is_empty() { Cv::V(list(Vec::new())) } else { Cv::Json(Rc::new(Json::Array(sources))) };
    c.show("sourceColumns", v);
}

/// A list literal's items.
fn csv_list(c: &Call, key: &str) -> Vec<String> {
    match c.unwired(key) {
        V::Str(s) if !s.is_empty() => literal_items(&s),
        _ => Vec::new(),
    }
}

fn names_of(j: Option<&Json>) -> Vec<String> {
    j.and_then(Json::as_array)
        .map(|a| a.iter().filter_map(|s| s.as_str().map(String::from)).collect())
        .unwrap_or_default()
}

/// The saved fields the pivot reads, field names the input lacks skipped (the saved ones stay).
struct Fields {
    funcs: Map<String, Json>,
    exclude: Map<String, Json>,
    details: Vec<String>,
}

fn kept(c: &Call, valid: &HashSet<String>) -> Fields {
    let map = |field: &str| -> Map<String, Json> {
        c.field(field)
            .and_then(Json::as_object)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|(k, _)| valid.contains(k))
            .collect()
    };
    Fields {
        funcs: map("funcs"),
        exclude: map("filterExclude"),
        details: names_of(c.field("detailFields")).into_iter().filter(|n| valid.contains(n)).collect(),
    }
}

/// The hidden value keys as a row mask, ANDed with the wired one.
fn combine_filter(f: &Frame, exclude: &Map<String, Json>, wired: &V) -> Option<Vec<Option<bool>>> {
    let active: Vec<(HashSet<String>, Option<&Column>)> = exclude
        .iter()
        .map(|(name, ks)| {
            (names_of(Some(ks)).into_iter().collect::<HashSet<_>>(), f.columns.iter().find(|k| &k.name == name))
        })
        .filter(|(ks, _)| !ks.is_empty())
        .collect();
    let wired = match wired {
        V::List(items) => Some(items),
        _ => None,
    };
    if active.is_empty() {
        return wired.map(|items| items.iter().map(|v| if let V::Bool(b) = v { Some(*b) } else { None }).collect());
    }
    Some(Vec::from_fn(row_count(f), |i| {
        let hidden = active
            .iter()
            .any(|(ks, col)| col.is_some_and(|k| ks.contains(&pivot_cell_key(k.values.get(i).unwrap_or(&V::Null)))));
        Some(!hidden && wired.is_none_or(|w| matches!(w.get(i), Some(V::Bool(true)))))
    }))
}

/// The cube's flat columns, cells in one unit read in it.
fn flat_cube(k: &Cube) -> Frame {
    let nested =
        |cells: &[Cv]| cells.iter().any(|v| matches!(v, Cv::V(V::List(_)) | Cv::Frame(_) | Cv::Cube(_) | Cv::Cells(_)));
    let columns = k
        .columns
        .iter()
        .filter(|col| !nested(&col.cells))
        .map(|col| {
            let (fc, unit) = flat_column(k, col);
            Column { unit, format: col.format.clone(), ..super::frames::core_column(&fc) }
        })
        .collect();
    Frame { columns, total_rows: None, approx: None, source: None, layout: None }
}

/// Where a calculated field sits (`calcPlace`): before the value of a name, after the values, or off the pivot (dragged
/// out, its cable kept).
#[derive(Clone, PartialEq)]
enum CalcPlace {
    Before(String),
    After,
    Off,
}

/// One of the card's calculated value fields with a LAMBDA wired to its λ.
struct CalcField {
    id: String,
    /// Typed or wired; blank is `Calculated N`, N its row on the card.
    name: String,
    /// Its parameters name the columns it reads ([[C50]] lambdaBindsByName).
    lam: Rc<crate::eval::LambdaV>,
    place: CalcPlace,
}

/// The card's calculated fields, in the order the card places them: `calcPlace` lists `[id, place]` pairs in the
/// Values zone's order (a place the name of the value the field sits before, null for after the values, false for
/// off the pivot), and a field it doesn't list follows them, after the values, in socket order. The places are by
/// name, so they hold whatever happens to the values list.
fn calc_fields_all(c: &Call) -> Vec<CalcField> {
    let ids: Vec<String> = c.sockets.iter().filter_map(|s| s.key.strip_prefix("calcFn").map(String::from)).collect();
    let listed: Vec<(String, CalcPlace)> = c
        .field("calcPlace")
        .and_then(Json::as_array)
        .map(|pairs| {
            pairs
                .iter()
                .filter_map(|p| {
                    let id = p.get(0)?.as_str()?.to_string();
                    let place = match p.get(1) {
                        Some(Json::String(v)) => CalcPlace::Before(v.clone()),
                        Some(Json::Bool(false)) => CalcPlace::Off,
                        _ => CalcPlace::After,
                    };
                    Some((id, place))
                })
                .collect()
        })
        .unwrap_or_default();
    let mut out = Vec::new();
    for (n, id) in ids.iter().enumerate() {
        let V::Lambda(lam) = super::stats::first(c, &format!("calcFn{id}")) else { continue };
        let name = match str_input(c, &format!("calcName{id}"), "") {
            V::Str(s) if !trim_space(&s).is_empty() => trim_space(&s).to_string(),
            _ => format!("Calculated {}", n + 1),
        };
        let place = listed.iter().find(|(k, _)| k == id).map_or(CalcPlace::After, |(_, p)| p.clone());
        out.push(CalcField { id: id.clone(), name, lam, place });
    }
    // Stable: the listed fields in the list's order, then the rest as their sockets stand.
    out.sort_by_key(|f| listed.iter().position(|(k, _)| *k == f.id).unwrap_or(usize::MAX));
    out
}

/// The calculated fields on the pivot: those not dragged out.
fn calc_fields(c: &Call) -> Vec<CalcField> {
    calc_fields_all(c).into_iter().filter(|f| f.place != CalcPlace::Off).collect()
}

/// A saved sort (`rowSort`, `colSort`) as PIVOTBY's signed position into the axis's fields, then the values, then the
/// calculated fields on the pivot. The card saves what it sorts by (`{"by": "field" | "value" | "calc", "name": …}`, a
/// calculated field by its id, with `"desc": true` for largest first), never a position, so the sort stays on its
/// field however the fields around it change; while that field is away the order is the default one, 0.
fn sort_position(saved: Option<&Json>, fields: &[String], values: &[String], calcs: &[CalcField]) -> f64 {
    let Some(o) = saved.and_then(Json::as_object) else { return 0.0 };
    let (Some(by), Some(name)) = (o.get("by").and_then(Json::as_str), o.get("name").and_then(Json::as_str)) else {
        return 0.0;
    };
    let at = match by {
        "field" => fields.iter().position(|f| f == name),
        "value" => values.iter().position(|v| v == name).map(|i| fields.len() + i),
        "calc" => calcs.iter().position(|f| f.id == name).map(|k| fields.len() + values.len() + k),
        _ => None,
    };
    let desc = o.get("desc").and_then(Json::as_bool).unwrap_or(false);
    at.map_or(0.0, |i| if desc { -(i as f64 + 1.0) } else { i as f64 + 1.0 })
}

/// Every name a LAMBDA body could read as a column: its `[brackets]`, its `@` names and its bare names.
fn body_names(a: &crate::excel_formula::Ast, out: &mut Vec<String>) {
    use crate::excel_formula::Ast;
    match a {
        Ast::Name(n) | Ast::WholeCol(n) | Ast::AtCol(n) => out.push(n.clone()),
        Ast::Call { args, .. } => args.iter().for_each(|x| body_names(x, out)),
        Ast::Apply { func, args } => {
            body_names(func, out);
            args.iter().for_each(|x| body_names(x, out));
        }
        Ast::Unary { arg, .. } | Ast::Percent(arg) => body_names(arg, out),
        Ast::Bin { l, r, .. } => {
            body_names(l, out);
            body_names(r, out);
        }
        Ast::Num(..) | Ast::Str(_) | Ast::Bool(_) | Ast::Blank => {}
    }
}

/// Every name a wired LAMBDA could read as a column: its parameters, its captures and its body's names, and the same
/// of each LAMBDA wired into it, whose body runs over the same rows.
fn lambda_names(lam: &crate::eval::LambdaV, out: &mut Vec<String>) {
    out.extend(lam.params.iter().cloned());
    out.extend(lam.captured.iter().flatten().cloned());
    if let Some(body) = &lam.body {
        body_names(body, out);
    }
    for v in lam.env.values() {
        if let V::Lambda(inner) = v {
            lambda_names(inner, out);
        }
    }
}

/// A calculated field's answer over a cell's rows: each parameter is its column's values in those rows, a date
/// column's as dates. `@` names this row, and a pivot cell is many rows, so the LAMBDA reads whole lists.
fn calc_cell(f: &Frame, lam: &crate::eval::LambdaV, rows: &[usize]) -> (FrameCell, bool) {
    // A column over this cell's rows, a Date column as dates; a name no column has is #NAME?, with a case hint.
    let slice = |p: &str| -> V {
        let Some(col) = f.columns.iter().find(|k| k.name == p) else {
            let mut msg = format!("The calculated field reads {p}, which is no column of the table");
            if let Some(h) = case_twin(p, f.columns.iter().map(|k| k.name.as_str())) {
                msg.push_str(&format!(". Column names are case sensitive: the table has \"{h}\""));
            }
            return V::err(sol_error(ErrorCode::Name, msg));
        };
        // A column a lazy read left out holds no cells: an error, where a blank would compute quietly.
        if rows.iter().any(|&i| i >= col.values.len()) {
            let msg = format!("The calculated field reads {p}, which this read of the table left out");
            return V::err(sol_error(ErrorCode::Ref, msg));
        }
        let items = V::List(rows.iter().map(|&i| col.values[i].clone()).collect::<Vec<_>>().into());
        if col.ty == FrameColType::Date {
            crate::date_values::wrap(&items)
        } else {
            items
        }
    };
    let mut args = Vec::with_capacity(lam.params.len());
    for p in &lam.params {
        match slice(p) {
            V::Err(e) => return (FrameCell::Err(e), false),
            v => args.push(v),
        }
    }
    // A LAMBDA card's capture naming a column reads its slice (`lambda_body`). One that names no column reads its
    // card's own value, wired or typed; with neither it would read the empty slot, a 0, and a misspelled column would
    // compute quietly, so it is #NAME? (as is one off a column only by letter case, with the hint).
    for name in lam.captured.iter().flatten() {
        if f.columns.iter().any(|k| &k.name == name) {
            continue;
        }
        if case_twin(name, f.columns.iter().map(|k| k.name.as_str())).is_some()
            && let V::Err(e) = slice(name)
        {
            return (FrameCell::Err(e), false);
        }
        if lam.empty.contains(name) {
            let msg = format!(
                "The calculated field reads {name}, which is no column of the table and has no value on its LAMBDA card"
            );
            return (FrameCell::Err(Rc::new(sol_error(ErrorCode::Name, msg))), false);
        }
    }
    // `[Column]` in the body that no parameter names reads the same slice, so a field needs no parameters at all.
    let v = crate::eval::Eval::with_slices(&slice).call_lambda(lam, &args);
    match v {
        V::List(_) => {
            let e = sol_error(
                ErrorCode::Shape,
                "A calculated field answers one value for each cell, not a list: aggregate it, as SUM(Miles) does",
            );
            (FrameCell::Err(Rc::new(e)), false)
        }
        V::Date(_) => (core_cell(&v), true),
        other => (core_cell(&other), false),
    }
}

/// Excel's grouped date fields: `Months (When)` is the date column `When` by month, and so for the others.
const DATE_GROUPS: [&str; 5] = ["Years", "Quarters", "Months", "Weeks", "Days"];

/// A grouped date field's grouping and source column: `Months (When)` is `("Months", "When")`.
fn date_group_of(name: &str) -> Option<(&str, &str)> {
    let open = name.find(" (")?;
    let unit = &name[..open];
    (DATE_GROUPS.contains(&unit) && name.ends_with(')') && name.len() > open + 3)
        .then(|| (unit, &name[open + 2..name.len() - 1]))
}

/// A date column grouped: Years as the year's number, Quarters as `2026 Q1` (which sorts as text in time order),
/// Months as the month's first day shown `Jan 2026`, Weeks as their Monday, Days as the day without its time. A
/// blank stays blank and an error stays itself.
fn date_group_column(unit: &str, src: &Column, name: &str) -> Column {
    use crate::date_serial::{days_from_civil, serial_to_utc_parts};
    let values = src
        .values
        .iter()
        .map(|v| {
            let serial = match v {
                V::Num(n) | V::Date(n) => *n,
                V::Err(_) => return v.clone(),
                _ => return V::Null,
            };
            let Some(p) = serial_to_utc_parts(serial) else { return V::Null };
            match unit {
                "Years" => V::Num(p.year as f64),
                "Quarters" => V::str(&format!("{} Q{}", p.year, (p.month - 1) / 3 + 1)),
                "Months" => V::Num(days_from_civil(p.year, p.month, 1) as f64 + 25569.0),
                "Weeks" => V::Num(serial.floor() - ((p.weekday + 6) % 7) as f64),
                _ => V::Num(serial.floor()),
            }
        })
        .collect();
    let (ty, format) = match unit {
        "Years" => (FrameColType::Number, None),
        "Quarters" => (FrameColType::String, None),
        "Months" => {
            (FrameColType::Date, Some(json!({ "format": "date_custom", "customPattern": "MMM YYYY", "unit": "none" })))
        }
        _ => (FrameColType::Date, None),
    };
    Column { name: name.to_string(), ty, values, unit: None, format, raw: None }
}

/// The grouped date fields the pivot names (its rows, columns, values and filters), each added to the frame from its
/// date column; a real column of the same name stays, and a source that is no date column groups nothing.
fn with_date_groups(f: &Frame, names: &[String]) -> Frame {
    let mut out = f.clone();
    for n in names {
        if out.columns.iter().any(|k| &k.name == n) {
            continue;
        }
        let Some((unit, from)) = date_group_of(n) else { continue };
        let Some(src) = f.columns.iter().find(|k| k.name == from && k.ty == FrameColType::Date) else { continue };
        out.columns.push(date_group_column(unit, src, n));
    }
    out
}

/// Every field name the pivot reads: its rows, columns and values and its filters.
fn named_fields(c: &Call) -> Result<Vec<String>, V> {
    let mut names = Vec::new();
    for key in AXES {
        names.extend(column_list(c, key)?.unwrap_or_default());
    }
    if let Some(m) = c.field("filterExclude").and_then(Json::as_object) {
        names.extend(m.keys().cloned());
    }
    Ok(names)
}

fn pivot(c: &mut Call) -> Answer {
    let raw = first(c, "frame");
    let filters: HashSet<String> =
        c.field("filterExclude").and_then(Json::as_object).map(|m| m.keys().cloned().collect()).unwrap_or_default();
    let filtering = |name: &str| filters.contains(name);
    if let Cv::Ref(r) = &raw {
        let schema = match refs::schema(r) {
            Ok(s) => s,
            Err(e) => {
                c.show("cachedResult", e.clone());
                show_sources(c, Vec::new());
                return one("frame", e);
            }
        };
        let wanted = {
            let have: HashSet<&str> = schema.columns.iter().map(|k| k.name.as_str()).collect();
            let mut wanted: Vec<String> = Vec::new();
            let mut want = |n: String| {
                // A grouped date field reads its date column.
                let n = match date_group_of(&n) {
                    Some((_, from)) if !have.contains(n.as_str()) => from.to_string(),
                    _ => n,
                };
                if have.contains(n.as_str()) && !wanted.contains(&n) {
                    wanted.push(n);
                }
            };
            for key in AXES {
                for n in column_list(c, key)?.unwrap_or_default() {
                    want(n);
                }
            }
            for key in AXES {
                for n in csv_list(c, key) {
                    want(n);
                }
            }
            for n in c
                .field("filterExclude")
                .and_then(Json::as_object)
                .map(|m| m.keys().cloned().collect::<Vec<_>>())
                .unwrap_or_default()
            {
                want(n);
            }
            for n in names_of(c.field("detailFields")) {
                want(n);
            }
            // A calculated field reads its parameters' columns, and the columns its body names with no parameter: a
            // `[Column]`, or a bare name its card captured. Left out, they'd read as the card's empty slot, a 0.
            for field in calc_fields(c) {
                let mut names = Vec::new();
                lambda_names(&field.lam, &mut names);
                for n in names {
                    want(n);
                }
            }
            wanted
        };
        let mut columns = Vec::new();
        for n in &wanted {
            match refs::column(r, n) {
                Ok(Some(k)) => columns.push(k),
                Ok(None) => {}
                Err(e) => {
                    c.show("cachedResult", e.clone());
                    return one("frame", e);
                }
            }
        }
        let read = Frame { columns, ..Frame::default() };
        let by_name = |name: &str| read.columns.iter().rev().find(|k| k.name == name);
        let grouped = with_date_groups(&read, &named_fields(c)?);
        let derived = &grouped.columns[read.columns.len()..];
        let sources = schema
            .columns
            .iter()
            .chain(derived)
            .map(|k| {
                let keys = by_name(&k.name)
                    .or_else(|| derived.iter().find(|d| d.name == k.name))
                    .map(|r| distinct_keys(&r.values, filtering(&k.name)))
                    .unwrap_or_default();
                source_column(k, keys)
            })
            .collect();
        show_sources(c, sources);
        let columns = schema
            .columns
            .iter()
            .map(|k| {
                by_name(&k.name).cloned().unwrap_or_else(|| Column {
                    name: k.name.clone(),
                    ty: k.ty,
                    values: Vec::new(),
                    unit: None,
                    format: None,
                    raw: None,
                })
            })
            .collect();
        let mut columns: Vec<Column> = columns;
        columns.extend(derived.iter().cloned());
        let slice = Rc::new(Frame { columns, ..Frame::default() });
        return pivot_over(c, Cv::Frame(slice), Some(&raw));
    }
    let f = match &raw {
        Cv::Cube(k) => Cv::Frame(Rc::new(flat_cube(k))),
        Cv::Frame(_) => raw.clone(),
        _ => {
            c.show("cachedResult", V::Null);
            show_sources(c, Vec::new());
            return one("frame", V::Null);
        }
    };
    let Cv::Frame(fr) = &f else { unreachable!() };
    let names = named_fields(c)?;
    let f = if names.iter().any(|n| date_group_of(n).is_some()) {
        Cv::Frame(Rc::new(with_date_groups(fr, &names)))
    } else {
        f
    };
    let Cv::Frame(fr) = &f else { unreachable!() };
    let sources = fr.columns.iter().map(|k| source_column(k, distinct_keys(&k.values, filtering(&k.name)))).collect();
    show_sources(c, sources);
    pivot_over(c, f, None)
}

/// The pivot of `fv` (a frame), or `source` (a ref) passed on where no value field names a column.
fn pivot_over(c: &mut Call, fv: Cv, source: Option<&Cv>) -> Answer {
    let Cv::Frame(f) = &fv else { unreachable!() };
    let mut names: Vec<String> = Vec::new();
    for k in &f.columns {
        if !names.contains(&k.name) {
            names.push(k.name.clone());
        }
    }
    let valid: HashSet<String> = names.iter().cloned().collect();
    let names_all: Vec<&str> = names.iter().map(String::as_str).collect();
    let fields = kept(c, &valid);
    let answer = |frame: Cv| -> Answer { Ok(vec![("frame".into(), frame)]) };
    let mut lists = Vec::new();
    for key in AXES {
        match column_list(c, key)? {
            Some(names) => {
                // A field kept while its column is away stays quiet; one only letter case keeps from its column is a slip.
                if let Some(n) =
                    names.iter().find(|n| !valid.contains(*n) && case_twin(n, names_all.iter().copied()).is_some())
                {
                    let e = V::err(sol_error(ErrorCode::Ref, column_not_found(n, names_all.iter().copied())));
                    c.show("cachedResult", e.clone());
                    return answer(Cv::V(e));
                }
                lists.push(names.into_iter().filter(|n| valid.contains(n)).collect::<Vec<_>>())
            }
            None => {
                c.show("cachedResult", V::Null);
                return answer(Cv::NULL);
            }
        }
    }
    let [row_fields, col_fields, values] = <[Vec<String>; 3]>::try_from(lists).unwrap_or_default();
    let calcs = calc_fields(c);
    if values.is_empty() && calcs.is_empty() {
        if let Some(r) = source {
            return answer(plan(r, drop_nothing()));
        }
        c.show("cachedResult", fv.clone());
        return answer(fv);
    }
    let agg = c.field_str("agg", "sum").to_string();
    let funcs: Vec<String> =
        values.iter().map(|n| fields.funcs.get(n).and_then(Json::as_str).unwrap_or(&agg).to_string()).collect();
    let num = |key: &str| json_num(c.field(key).and_then(Json::as_f64).unwrap_or(0.0));
    let filter = combine_filter(f, &fields.exclude, &first_raw(c, "filter"));
    let mut spec = json!({
        "rowFields": row_fields, "colFields": col_fields, "values": values, "funcs": funcs,
        "rowTotalDepth": num("rowTotalDepth"), "colTotalDepth": num("colTotalDepth"),
        "rowSort": json_num(sort_position(c.field("rowSort"), &row_fields, &values, &calcs)),
        "colSort": json_num(sort_position(c.field("colSort"), &col_fields, &values, &calcs)),
        "relativeTo": num("relativeTo"),
        "details": fields.details,
    });
    if let Some(m) = filter {
        spec["filter"] = Json::Array(m.into_iter().map(|b| b.map_or(Json::Null, Json::Bool)).collect());
    }
    let spec: PivotSpec = match serde_json::from_value(spec) {
        Ok(s) => s,
        Err(e) => return Err(super::frames::thrown(&e.to_string())),
    };
    let calcs: Vec<PivotCalc> = calcs
        .iter()
        .map(|field| PivotCalc {
            name: field.name.clone(),
            eval: Box::new(move |rows: &[usize]| calc_cell(f, &field.lam, rows)),
            // A place before a value that is away now is after the values, until the value is back.
            at: match &field.place {
                CalcPlace::Before(v) => values.iter().position(|x| x == v),
                _ => None,
            },
        })
        .collect();
    let (out, layout) = match pivot_frame_calc(&to_core(f), &spec, &calcs) {
        Ok(r) => r,
        Err(e) => {
            let e = V::err(e);
            c.show("cachedResult", e.clone());
            return answer(Cv::V(e));
        }
    };
    // The totals are the Pivot view's, never the Frame's ([[table-popup#The Pivot view]] pivotView): the output is the leaf rows by the leaf
    // columns, the totals ride on its layout, and Export totals hands them on as their own Frames.
    let split = split_pivot_totals(&to_core(f), &out, &layout);
    // A row key keeps its column's unit and format, as a month grouping's `MMM YYYY` ([[frame-verbs#pivot]]).
    let wire = |core: &crate::frame::FrameValue| {
        let mut w = from_core(core);
        w.columns = core.columns.iter().map(refs::card_column).collect();
        w
    };
    let mut layout = layout;
    layout["totals"] = split.totals;
    // Every wired field's name by id, on the pivot or dragged out, for Configure Fields and the card's summary.
    layout["calcNames"] = Json::Object(calc_fields_all(c).into_iter().map(|f| (f.id, Json::String(f.name))).collect());
    let mut plain = wire(&split.plain);
    plain.layout = Some(Rc::new(layout));
    let plain = Cv::Frame(Rc::new(plain));
    c.show("cachedResult", plain.clone());
    let mut outs = vec![("frame".to_string(), plain)];
    if c.field("exportTotals").and_then(Json::as_bool).unwrap_or(false) {
        outs.push(("rowTotals".into(), Cv::Frame(Rc::new(wire(&split.row_totals)))));
        outs.push(("colTotals".into(), Cv::Frame(Rc::new(wire(&split.col_totals)))));
    }
    Ok(outs)
}
