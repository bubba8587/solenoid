//! [[B17]] typedValueModel, [[C48]] appendLadder, [[C49]] filterOneJob.
//! The lazy frame verbs and SUMIFS: a verb extends its input's plan by one op rather than run on a frame, and runs on
//! a Cube's cells here (`tree/specs/computation/frame-model.md` § Lazy frames, `node-bodies.md` § What has moved).

use super::frames::{
    affine_display, card as first, card_cell, core_cell, cube_from_columns, cube_row_count, cube_values, from_core,
    matrix_cells_from_list, select_cube_rows, str_input, tag_cell_unit, thrown, to_core, to_json, trimmed,
    widen_to_frame, UnitTag,
};
use super::list::{frame_cell_ordered, infer_column, present};
use super::refs;
use super::scalar::{read_role, Role};
use super::Cv;
use super::{err, list, Answer, Call, Column, Cube, CubeColumn, Frame};
use crate::error_value::{sol_error, ErrorCode, SolError};
use crate::excel_functions::{value_text, V};
use crate::frame::{FrameCell, FrameColType, FrameColumn, FrameValue};
use crate::frame_verbs::{
    apply_verb, compile_filter, format_frame_cell, pivot_frame, require_text_column, slice_bounds, FilterOp, PivotSpec,
    SliceMode, TaggedOp,
};
use crate::jsnum::{lower_text, trim_space};
use serde_json::{json, Map, Value as Json};
use std::rc::Rc;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    let answer = match kind {
        "DistinctNode" => distinct(c),
        "HeadNode" => head(c),
        "SortFrameNode" => sort(c),
        "FilterFrameNode" => filter(c),
        "PickColumnsNode" => columns(c),
        "GroupByFrameNode" => group_by(c),
        "UnpivotNode" => unpivot(c),
        "RenameNode" => rename(c),
        "SplitColumnNode" => split_column(c),
        "AddIndexNode" => add_index(c),
        "FillBlanksNode" => fill_blanks(c),
        "ReplaceValuesNode" => replace_values(c),
        "MergeColumnsNode" => merge_columns(c),
        "DropBlankRowsNode" => drop_blank_rows(c),
        "WindowNode" => window(c),
        "GetColumnNode" => return Some(get_column(c)),
        "SumIfsNode" => return Some(sum_ifs(c)),
        _ => return None,
    };
    Some(answer.and_then(|outs| shown(c, outs)))
}

// ─── Plans ──────────────────────────────────────────────────────────────────────

/// The card shows its frame's first rows, unless the body showed its answer (a Cube's).
pub(crate) fn shown(c: &mut Call, outs: Vec<(String, Cv)>) -> Answer {
    if c.display.iter().any(|(k, _)| k == "cachedResult") {
        return Ok(outs);
    }
    let out = outs.iter().find(|(k, _)| k == "frame" || k == "result").map(|(_, v)| v.clone()).unwrap_or(Cv::NULL);
    let p = match &out {
        Cv::Ref(r) => refs::preview(r, refs::PREVIEW_ROWS)?,
        v => v.clone(),
    };
    c.show("cachedResult", p);
    Ok(outs)
}

fn one(v: impl Into<Cv>) -> Answer {
    Ok(vec![("frame".into(), v.into())])
}

pub(crate) fn nullish(v: &V) -> bool {
    matches!(v, V::Null | V::Undef)
}

/// The frame with `op` planned after its own: a value's plan starts with it.
pub(crate) fn plan(f: &Cv, op: Json) -> Cv {
    match refs::planned(f) {
        Some(r) => Cv::Ref(r.then(op)),
        None => Cv::V(super::err(crate::error_value::ErrorCode::Type, "This takes a table")),
    }
}

pub(crate) fn drop_nothing() -> Json {
    json!({ "kind": "drop", "columns": [] })
}

/// A frame passed on: a value as itself (a list widened to a frame), a ref as a new ref planning nothing more.
pub(crate) fn pass(f: &Cv) -> Cv {
    match f {
        Cv::Ref(_) => plan(f, drop_nothing()),
        Cv::V(v) if !nullish(v) => Cv::Frame(Rc::new(widen_to_frame(v))),
        _ => f.clone(),
    }
}

fn texts(names: &[String]) -> Json {
    Json::Array(names.iter().map(|s| Json::String(s.clone())).collect())
}

/// The text items of a wired list, none where the list is blank.
pub(crate) fn column_list(c: &Call, key: &str) -> Result<Option<Vec<String>>, V> {
    match c.read_input(key, V::List(Rc::new(Vec::new()))) {
        V::Null => Ok(None),
        V::List(items) => {
            Ok(Some(items.iter().filter_map(|v| if let V::Str(s) = v { Some(s.to_string()) } else { None }).collect()))
        }
        _ => Err(super::err(crate::error_value::ErrorCode::Type, "The columns take a list of names")),
    }
}

/// The names a list setting gives, each trimmed, the blank ones dropped.
fn trimmed_names(names: Vec<String>) -> Vec<String> {
    names.iter().map(|s| trim_space(s).to_string()).filter(|s| !s.is_empty()).collect()
}

/// A wired value as text, an error as its code; a blank wire is none.
/// A filter input's value, wired or typed in; none where it is blank.
fn filter_input(c: &Call, key: &str) -> Option<V> {
    let raw = match c.wired(key) {
        None | Some([]) => match c.unwired(key) {
            V::Undef | V::Null => V::str(""),
            v => v,
        },
        Some([first, ..]) => first.clone(),
    };
    (!matches!(raw, V::Null | V::Undef)).then_some(raw)
}

/// A filter input as text: a column name, a find, or a value a text plan reads (`plan_text`).
fn filter_value(c: &Call, key: &str) -> Option<String> {
    filter_input(c, key).map(|v| crate::frame_verbs::plan_text(&v))
}

/// A Cube verb's answer, which the card shows.
fn cube_answer(c: &mut Call, r: Result<Cv, SolError>) -> Answer {
    let r = r.unwrap_or_else(|e| Cv::V(V::err(e)));
    c.show("cachedResult", r.clone());
    one(r)
}

// ─── The verbs ──────────────────────────────────────────────────────────────────

fn distinct(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let cols = column_list(c, "columns")?;
    let Some(cols) = cols.map(trimmed_names).filter(|_| !f.is_nullish()) else { return one(V::Null) };
    if let Cv::Cube(k) = &f {
        return cube_answer(c, distinct_cube(k, &cols));
    }
    let op = if cols.is_empty() {
        json!({ "kind": "distinct" })
    } else {
        json!({ "kind": "distinct", "columns": texts(&cols) })
    };
    one(plan(&f, op))
}

fn head(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let op = c.field_str("op", "first").to_string();
    let n = read_role(c, "rows", &Role::Setting(V::Num(10.0)));
    // A blank To runs to the end of the Rows count, as an unset one does.
    let to = if op == "range" {
        match read_role(c, "to", &Role::Setting(V::Undef)) {
            V::Undef | V::Null => n.clone(),
            v => v,
        }
    } else {
        V::Num(0.0)
    };
    if f.is_nullish() {
        return one(V::Null);
    }
    if op == "top" || op == "bottom" {
        return top_rows(c, &f, &op, &n);
    }
    if let Cv::Cube(k) = &f {
        let mode: SliceMode = op.parse().unwrap_or(SliceMode::Range);
        let (start, end) = slice_bounds(cube_row_count(k), mode, js_num(&n), (op == "range").then(|| js_num(&to)));
        return cube_answer(c, Ok(select_cube_rows(k, &(start..end).collect::<Vec<_>>())));
    }
    if op == "first" {
        return one(plan(&f, json!({ "kind": "head", "n": to_json(&n) })));
    }
    let to = if op == "range" { to_json(&to) } else { to_json(&V::Undef) };
    one(plan(&f, json!({ "kind": "sliceRows", "mode": op, "n": to_json(&n), "to": to })))
}

/// Top N and Bottom N: the rows with the largest or smallest values in a column, in that order, ties keeping their
/// order and blanks last, as Frame Sort then First N gives them. No column passes the table on, as Frame Sort does.
fn top_rows(c: &mut Call, f: &Cv, op: &str, n: &V) -> Answer {
    let col = str_input(c, "column", "");
    if matches!(col, V::Null) {
        return one(V::Null);
    }
    let col = trimmed(&col, "The column")?;
    let dir = if op == "top" { "desc" } else { "asc" };
    if let Cv::Cube(k) = f {
        if col.is_empty() {
            return cube_answer(c, Ok(f.clone()));
        }
        let sorted = match sort_cube(k, &col, dir) {
            Ok(Cv::Cube(s)) => s,
            other => return cube_answer(c, other),
        };
        let (start, end) = slice_bounds(cube_row_count(&sorted), SliceMode::First, js_num(n), None);
        return cube_answer(c, Ok(select_cube_rows(&sorted, &(start..end).collect::<Vec<_>>())));
    }
    if col.is_empty() {
        return one(pass(f));
    }
    let sorted = plan(f, json!({ "kind": "sort", "by": col, "dir": dir }));
    one(plan(&sorted, json!({ "kind": "head", "n": to_json(n) })))
}

/// `Math.trunc`'s reading of a setting: a number as it is, a logical as 0 or 1, text parsed, a blank 0.
fn js_num(v: &V) -> f64 {
    super::kit::num(v)
}

fn sort(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let col = str_input(c, "column", "");
    if f.is_nullish() || matches!(col, V::Null) {
        return one(V::Null);
    }
    let col = trimmed(&col, "The column")?;
    let dir = c.field_str("dir", "asc").to_string();
    if let Cv::Cube(k) = &f {
        let r = if col.is_empty() { Ok(f.clone()) } else { sort_cube(k, &col, &dir) };
        return cube_answer(c, r);
    }
    one(if col.is_empty() { pass(&f) } else { plan(&f, json!({ "kind": "sort", "by": col, "dir": dir })) })
}

const VALUELESS: [&str; 5] = ["isblank", "notblank", "iserror", "noterror", "listEmpty"];
const LIST_OPS: [&str; 4] = ["listContains", "listContainsAny", "listContainsAll", "listEmpty"];

/// A filter condition as the card builds it: its column, test, value and case rule.
struct Cond {
    column: String,
    op: String,
    value: FrameCell,
    match_case: bool,
}

impl Cond {
    fn to_json(&self) -> Json {
        json!({ "column": self.column, "op": self.op, "value": crate::wire::encode_cell(&self.value), "matchCase": self.match_case })
    }
}

/// The conditions a complete pair makes, in the card's order: a pair missing its column, or the value its test
/// reads, keeps every row.
fn conditions(c: &Call, default_op: &str) -> Vec<Cond> {
    let config = c.field("condConfig").and_then(Json::as_object).cloned().unwrap_or_default();
    let mut out = Vec::new();
    for s in c.sockets.iter().filter(|s| s.key.starts_with("column")) {
        let id = &s.key["column".len()..];
        let col = filter_value(c, &s.key).unwrap_or_default();
        let cfg = config.get(id);
        let op = cfg.and_then(|o| o.get("op")).and_then(Json::as_str).unwrap_or(default_op).to_string();
        let val =
            filter_input(c, &format!("value{id}")).map_or(FrameCell::Null, |v| crate::frame_verbs::filter_cell(&v));
        let col = trim_space(&col).to_string();
        let blank = match &val {
            FrameCell::Null => true,
            FrameCell::Str(s) => trim_space(s).is_empty(),
            _ => false,
        };
        if col.is_empty() || (!VALUELESS.contains(&op.as_str()) && blank) {
            continue;
        }
        let match_case = cfg.and_then(|o| o.get("matchCase")).and_then(Json::as_bool).unwrap_or(false);
        out.push(Cond { column: col, op, value: val, match_case });
    }
    out
}

fn filter(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    if f.is_nullish() {
        return Ok(vec![("frame".into(), Cv::from(V::Null)), ("dropped".into(), Cv::from(V::Null))]);
    }
    let conds = conditions(c, "gt");
    let combine = c.field_str("combine", "and").to_string();
    if let Cv::Cube(k) = &f {
        let kept = filter_cube(k, &combine, &conds, false).unwrap_or_else(|e| Cv::V(V::err(e)));
        let dropped = filter_cube(k, &combine, &conds, true).unwrap_or_else(|e| Cv::V(V::err(e)));
        c.show("cachedResult", kept.clone());
        return Ok(vec![("frame".into(), kept), ("dropped".into(), dropped)]);
    }
    if let Some(l) = conds.iter().find(|d| LIST_OPS.contains(&d.op.as_str())) {
        let e = err(ErrorCode::Shape, format!("{} needs a list column. Connect a cube, not a frame", l.op));
        return Ok(vec![("frame".into(), Cv::from(e.clone())), ("dropped".into(), Cv::from(e))]);
    }
    if conds.is_empty() {
        return Ok(vec![("frame".into(), pass(&f)), ("dropped".into(), Cv::from(V::Null))]);
    }
    let list: Vec<Json> = conds.iter().map(Cond::to_json).collect();
    let kept = plan(&f, json!({ "kind": "filterMulti", "combine": combine, "conditions": list }));
    let dropped =
        plan(&f, json!({ "kind": "filterMulti", "combine": combine, "conditions": list, "complement": true }));
    Ok(vec![("frame".into(), kept), ("dropped".into(), dropped)])
}

fn columns(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let cols = column_list(c, "columns")?;
    let Some(cols) = cols.filter(|_| !f.is_nullish()) else { return one(V::Null) };
    let op = c.field_str("op", "keep").to_string();
    if let Cv::Cube(k) = &f {
        let r =
            if op == "keep" && cols.is_empty() { Ok(f.clone()) } else { select_cube_columns(k, &cols, op == "drop") };
        return cube_answer(c, r);
    }
    if op == "drop" {
        return one(plan(&f, json!({ "kind": "drop", "columns": texts(&cols) })));
    }
    one(if cols.is_empty() { pass(&f) } else { plan(&f, json!({ "kind": "select", "columns": texts(&cols) })) })
}

fn group_by(c: &mut Call) -> Answer {
    let raw = first(c, "frame");
    let keys = column_list(c, "keys")?;
    let col = str_input(c, "column", "");
    let Some(keys) = keys.filter(|_| !raw.is_nullish() && !matches!(col, V::Null)) else { return one(V::Null) };
    let col = trimmed(&col, "The column")?;
    let grouped = !keys.is_empty() && !col.is_empty();
    // A Cube groups its flat columns.
    let f = match &raw {
        Cv::Cube(k) => {
            let only: Option<Vec<String>> = grouped.then(|| keys.iter().chain([&col]).cloned().collect());
            match flat_cube_frame(k, only.as_deref()) {
                Ok(f) => Cv::Frame(Rc::new(f)),
                Err(e) => return one(e),
            }
        }
        f => f.clone(),
    };
    if !grouped {
        return one(pass(&f));
    }
    let agg = c.field_str("agg", "sum").to_string();
    let depth = c.field("totalDepth").and_then(Json::as_f64).unwrap_or(0.0);
    if depth != 0.0 {
        return one(group_totals(&f, &keys, &col, &agg, depth));
    }
    one(plan(&f, json!({ "kind": "groupBy", "keys": texts(&keys), "aggs": [{ "column": col, "op": agg, "as": col }] })))
}

/// GROUPBY with totals: the core's pivot over the whole frame, its layout kept beside the answer. A min or max of
/// dates stays a date, as the plain GROUPBY's does.
fn group_totals(f: &Cv, keys: &[String], col: &str, agg: &str, depth: f64) -> Cv {
    let whole = match f {
        Cv::Ref(r) => refs::collect(r),
        f => f.clone(),
    };
    let frame = match &whole {
        Cv::Frame(fr) => fr.clone(),
        Cv::V(V::Null | V::Undef) => return Cv::NULL,
        Cv::V(e @ V::Err(_)) => return Cv::V(e.clone()),
        Cv::V(v) => Rc::new(widen_to_frame(v)),
        _ => return Cv::NULL,
    };
    let spec = json!({
        "rowFields": keys, "colFields": [], "values": [col], "funcs": [agg], "rowTotalDepth": depth,
    });
    let spec: PivotSpec = match serde_json::from_value(spec) {
        Ok(s) => s,
        Err(e) => return Cv::V(err(ErrorCode::Error, e.to_string())),
    };
    let core = to_core(&frame);
    let (mut out, layout) = match pivot_frame(&core, &spec) {
        Ok(r) => r,
        Err(e) => return Cv::V(V::err(e)),
    };
    // GROUPBY heads its value column with the column's own name, as Excel's does and as it does with no totals.
    if let Some(last) = out.columns.last_mut() {
        last.name = col.to_string();
    }
    let mut answer = from_core(&out);
    for (k, c) in answer.columns.iter_mut().zip(&out.columns) {
        k.unit = c.unit.as_ref().map(|u| u.to_json());
        k.format = c.format.as_ref().map(|j| (**j).clone());
    }
    let dated = crate::frame::get_column(&core, col).is_some_and(|k| k.ty == FrameColType::Date);
    if (agg == "min" || agg == "max")
        && dated
        && let Some(last) = answer.columns.last_mut()
    {
        last.ty = FrameColType::Date;
    }
    answer.layout = Some(Rc::new(layout));
    Cv::Frame(Rc::new(answer))
}

/// A Cube's columns as a frame's (`flatCubeToFrame`): the named ones, or with none named its scalar ones; a nested
/// one named is `#SHAPE!`.
pub(crate) fn flat_cube_frame(k: &Cube, only: Option<&[String]>) -> Result<Frame, V> {
    let nested = |col: &CubeColumn| {
        col.cells.iter().any(|v| matches!(v, Cv::V(V::List(_)) | Cv::Frame(_) | Cv::Cube(_) | Cv::Cells(_)))
    };
    let cols: Vec<&CubeColumn> = match only {
        None => k.columns.iter().filter(|col| !nested(col)).collect(),
        Some(names) => {
            let mut cols: Vec<&CubeColumn> = Vec::new();
            for name in names {
                let Some(col) = k.columns.iter().find(|cc| &cc.name == name) else {
                    return Err(err(
                        ErrorCode::Ref,
                        crate::frame::column_not_found(name, k.columns.iter().map(|cc| cc.name.as_str())),
                    ));
                };
                if !cols.iter().any(|x| std::ptr::eq(*x, col)) {
                    cols.push(col);
                }
            }
            cols
        }
    };
    if let Some(col) = cols.iter().find(|col| nested(col)) {
        return Err(err(ErrorCode::Shape, format!("Column \"{}\" holds nested cells; this reads flat rows", col.name)));
    }
    let columns = cols
        .into_iter()
        .map(|col| {
            let (fc, unit) = flat_column(k, col);
            Column { unit, format: col.format.clone(), ..super::frames::core_column(&fc) }
        })
        .collect();
    Ok(Frame { columns, ..Frame::default() })
}

fn unpivot(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let ids = column_list(c, "idColumns")?;
    let vals = column_list(c, "valueColumns")?;
    let (Some(ids), Some(vals)) = (ids, vals) else { return one(V::Null) };
    if f.is_nullish() {
        return one(V::Null);
    }
    one(if vals.is_empty() {
        pass(&f)
    } else {
        plan(&f, json!({ "kind": "unpivot", "idColumns": texts(&ids), "valueColumns": texts(&vals) }))
    })
}

/// A wired list's items as JS indexes them: a list's own, text's UTF-16 units.
fn indexed(v: &V) -> Vec<V> {
    match v {
        V::List(items) => items.to_vec(),
        V::Str(s) => s.encode_utf16().map(|u| V::str(&String::from_utf16_lossy(&[u]))).collect(),
        _ => Vec::new(),
    }
}

fn rename(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    // Read raw, not as a column list: From and To pair by index, so dropping a cell shifts the pairing.
    let from = c.read_input("from", V::List(Rc::new(Vec::new())));
    let to = c.read_input("to", V::List(Rc::new(Vec::new())));
    if f.is_nullish() || matches!(from, V::Null) || matches!(to, V::Null) {
        return one(V::Null);
    }
    let (from, to) = (indexed(&from), indexed(&to));
    let mut map = Map::new();
    for (a, b) in from.iter().zip(to.iter()) {
        if present(a) && present(b) {
            map.insert(value_text(a), to_json(b));
        }
    }
    one(if map.is_empty() { pass(&f) } else { plan(&f, json!({ "kind": "rename", "map": map })) })
}

fn split_column(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let column = str_input(c, "column", "");
    let delimiter = str_input(c, "delimiter", "");
    let into = column_list(c, "into")?;
    let Some(into) = into.filter(|_| !f.is_nullish() && !matches!(column, V::Null) && !matches!(delimiter, V::Null))
    else {
        return one(V::Null);
    };
    let column = trimmed(&column, "The column")?;
    one(if column.is_empty() {
        pass(&f)
    } else {
        plan(
            &f,
            json!({ "kind": "splitColumn", "column": column, "delimiter": to_json(&delimiter), "into": texts(&into) }),
        )
    })
}

fn add_index(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let start = read_role(c, "start", &Role::Setting(V::Num(1.0)));
    let name = str_input(c, "name", "Index");
    if f.is_nullish() || matches!(name, V::Null) {
        return one(V::Null);
    }
    let name = trimmed(&name, "The name")?;
    let name = if name.is_empty() { "Index".to_string() } else { name };
    one(plan(&f, json!({ "kind": "addIndex", "name": name, "start": to_json(&start) })))
}

fn fill_blanks(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let cols = column_list(c, "columns")?;
    let Some(cols) = cols.filter(|_| !f.is_nullish()) else { return one(V::Null) };
    let dir = c.field_str("dir", "down").to_string();
    one(plan(&f, json!({ "kind": "fillBlanks", "columns": texts(&trimmed_names(cols)), "dir": dir })))
}

fn replace_values(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let column = str_input(c, "column", "");
    let find = filter_value(c, "find");
    let replace = filter_value(c, "replace");
    let (Some(find), Some(replace)) = (find, replace) else { return one(V::Null) };
    if f.is_nullish() || matches!(column, V::Null) {
        return one(V::Null);
    }
    let mode = c.field_str("mode", "cell").to_string();
    let match_case = c.field("matchCase").and_then(Json::as_bool).unwrap_or(false);
    one(plan(
        &f,
        json!({ "kind": "replaceValues", "column": to_json(&column), "find": find, "replaceWith": replace, "mode": mode, "matchCase": match_case }),
    ))
}

fn merge_columns(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let cols = column_list(c, "columns")?;
    let separator = str_input(c, "separator", "");
    let name = str_input(c, "name", "");
    let Some(cols) = cols.filter(|_| !f.is_nullish() && !matches!(separator, V::Null) && !matches!(name, V::Null))
    else {
        return one(V::Null);
    };
    let cols = trimmed_names(cols);
    one(if cols.len() < 2 {
        pass(&f)
    } else {
        plan(
            &f,
            json!({ "kind": "mergeColumns", "columns": texts(&cols), "separator": to_json(&separator), "name": to_json(&name) }),
        )
    })
}

fn drop_blank_rows(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    if f.is_nullish() {
        return one(V::Null);
    }
    let mode = c.field_str("mode", "all").to_string();
    one(plan(&f, json!({ "kind": "dropBlankRows", "mode": mode })))
}

/// `WINDOW_FN_META`'s labels, which name a new column left unnamed.
const WINDOW_LABELS: [(&str, &str); 26] = [
    ("row_number", "Row number"),
    ("rank", "Rank"),
    ("dense_rank", "Dense rank"),
    ("percent_rank", "Percent rank"),
    ("ntile", "N-tile"),
    ("cumsum", "Running sum"),
    ("cumavg", "Running average"),
    ("cummin", "Running min"),
    ("cummax", "Running max"),
    ("cumcount", "Running count"),
    ("lag", "Lag (previous)"),
    ("lead", "Lead (next)"),
    ("diff", "Difference"),
    ("pct_change", "Percent change"),
    ("rolling_sum", "Rolling sum (N)"),
    ("rolling_avg", "Rolling average (N)"),
    ("rolling_min", "Rolling min (N)"),
    ("rolling_max", "Rolling max (N)"),
    ("group_sum", "Group total"),
    ("group_avg", "Group average"),
    ("group_min", "Group min"),
    ("group_max", "Group max"),
    ("group_count", "Group count"),
    ("share", "Share of group"),
    ("first", "First in group"),
    ("last", "Last in group"),
];

const WINDOW_NEEDS_COLUMN: [&str; 20] = [
    "cumsum",
    "cumavg",
    "cummin",
    "cummax",
    "lag",
    "lead",
    "diff",
    "pct_change",
    "rolling_sum",
    "rolling_avg",
    "rolling_min",
    "rolling_max",
    "group_sum",
    "group_avg",
    "group_min",
    "group_max",
    "group_count",
    "share",
    "first",
    "last",
];
const WINDOW_NEEDS_N: [&str; 7] = ["lag", "lead", "rolling_sum", "rolling_avg", "rolling_min", "rolling_max", "ntile"];

/// The new column's name: as set, else the function's label as a slug, after the Value column's name.
fn window_column_name(agg: &str, name: &str, column: &str) -> Result<String, V> {
    let name = trim_space(name);
    if !name.is_empty() {
        return Ok(name.to_string());
    }
    let Some((_, label)) = WINDOW_LABELS.iter().find(|(k, _)| *k == agg) else {
        return Err(super::err(crate::error_value::ErrorCode::Value, format!("Unknown window function {agg}")));
    };
    let mut slug = String::new();
    for ch in lower_text(label).chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            slug.push(ch);
        } else if !slug.ends_with('_') {
            slug.push('_');
        }
    }
    if slug.ends_with('_') {
        slug.pop();
    }
    let column = trim_space(column);
    Ok(if column.is_empty() { slug } else { format!("{slug}_{column}") })
}

fn window(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let keys = column_list(c, "keys")?;
    let order_by = str_input(c, "orderBy", "");
    let column = str_input(c, "column", "");
    let name = str_input(c, "name", "");
    let n = read_role(c, "n", &Role::Setting(V::Num(3.0)));
    let Some(keys) = keys else { return one(V::Null) };
    if f.is_nullish() || [&order_by, &column, &name].iter().any(|v| matches!(v, V::Null)) {
        return one(V::Null);
    }
    let agg = c.field_str("agg", "cumsum").to_string();
    let column = trimmed(&column, "The column")?;
    if WINDOW_NEEDS_COLUMN.contains(&agg.as_str()) && column.is_empty() {
        if matches!(f, Cv::Cube(_)) {
            return cube_answer(c, Ok(f.clone()));
        }
        return one(pass(&f));
    }
    let V::Str(name) = &name else {
        return Err(super::err(crate::error_value::ErrorCode::Type, "The name takes text"));
    };
    let out_name = window_column_name(&agg, name, &column)?;
    let order_by = trimmed(&order_by, "The sort column")?;
    let n = WINDOW_NEEDS_N.contains(&agg.as_str()).then_some(n);
    if let Cv::Cube(k) = &f {
        return cube_answer(c, window_cube(k, &keys, &order_by, &agg, &column, &out_name, n.as_ref()));
    }
    let blank_undef = |s: &str| if s.is_empty() { to_json(&V::Undef) } else { Json::String(s.to_string()) };
    one(plan(
        &f,
        json!({
            "kind": "window", "partitionBy": texts(&keys), "orderBy": blank_undef(&order_by), "orderDir": "asc", "fn": agg,
            "column": blank_undef(&column), "as": out_name, "n": to_json(&n.unwrap_or(V::Undef)),
        }),
    ))
}

// ─── Get Column ─────────────────────────────────────────────────────────────────

/// By name, else by a 1-based position.
pub(crate) fn column_named<'a>(columns: &'a [Column], name: &str) -> Option<&'a Column> {
    let key = trim_space(name);
    if let Some(c) = columns.iter().find(|c| c.name == key) {
        return Some(c);
    }
    if key.is_empty() || !key.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let idx: usize = key.parse().ok()?;
    (1..=columns.len()).contains(&idx).then(|| &columns[idx - 1])
}

/// A name the table has no column for: `#REF!`, as the verbs answer, with the columns it does have.
fn no_such_column<'a>(c: &mut Call, name: &str, has: impl Iterator<Item = &'a str>) -> Answer {
    let has: Vec<&str> = has.collect();
    let e = match crate::frame::case_twin(name, has.iter().copied()) {
        Some(_) => err(ErrorCode::Ref, crate::frame::column_not_found(name, has.iter().copied())),
        None => {
            let shown: Vec<&str> = has.iter().copied().take(12).collect();
            err(ErrorCode::Ref, format!("column \"{name}\" not found; the table has {}", shown.join(", ")))
        }
    };
    values_answer(c, V::Null, e)
}

/// Get Column's answer, beside what the card shows.
fn values_answer(c: &mut Call, shown: V, values: V) -> Answer {
    c.show("cachedResult", shown);
    c.show("cachedFormat", Cv::NULL);
    // No column read, no summary of it: an error is the summary's too.
    let summary = if matches!(values, V::Err(_)) { values.clone() } else { V::Null };
    c.show("cachedSummary", summary.clone());
    Ok(vec![("values".into(), Cv::from(values)), ("summary".into(), Cv::from(summary))])
}

/// Get Column's Summary: one statistic of the values as Read as read them (`ty`, its type), the one its Summary names
/// (empty: the type's default, Sum or Count), from the profile the table footer reads, so the card and the footer
/// agree. Amounts keep the column's unit; Earliest and Latest are dates.
fn column_summary(c: &Call, col: &Column, ty: FrameColType, values: &[V], unit: Option<&Json>) -> V {
    // The table footer's rule: the pick while the read's type offers it, else the type's default (Sum, else Count).
    let offered = crate::frame_fns::stats_for(ty);
    let picked = c.field_str("stat", "");
    let stat = if offered.contains(&picked) { picked } else { offered[0] };
    // A read amount carries its unit in base SI: profiled as the column shows it, as the footer profiles the column.
    let shown = |v: &V| match v {
        V::Unit(u) => V::Num((u.value - u.offset.unwrap_or(0.0)) / u.scale.unwrap_or(1.0)),
        other => crate::date_values::unwrap(other),
    };
    // A blank cell stays blank whatever the read made of it (Text reads it as "").
    let cells: Vec<FrameCell> = values
        .iter()
        .zip(&col.values)
        .map(|(v, was)| if matches!(was, V::Null | V::Undef) { FrameCell::Null } else { core_cell(&shown(v)) })
        .collect();
    let Some(n) = crate::frame_fns::column_stat(&cells, ty, stat) else { return V::Null };
    let tag = unit.map(UnitTag::new);
    // On an offset scale (°C, °F) a sum of readings has no meaning and a spread is a kelvin delta, as GROUPBY answers
    // ([[unit-flow]] § Frame and Cube verbs).
    if let Some(UnitTag::Catalog(u, _)) = &tag
        && u.offset.is_some_and(|o| o != 0.0)
    {
        match stat {
            "sum" => return V::err(crate::unit_value::point_error(crate::unit_value::READINGS_ADD)),
            "range" | "stddev" => return super::units::tag(n * u.scale, u.dim.clone(), None),
            _ => {}
        }
    }
    match stat {
        "earliest" | "latest" => V::Date(n),
        "sum" | "avg" | "min" | "max" | "median" | "range" | "stddev" => match &tag {
            Some(t) => t.tag(&V::Num(n)),
            None => V::Num(n),
        },
        _ => V::Num(n),
    }
}

/// A column read as the card's Read as: text as it shows, logicals as Cast reads them, numbers and dates coerced
/// (text read as a Frame cell of the type, [[C58]] tableInputRawText), a number column keeping its unit.
fn read_column(c: &mut Call, col: &Column) -> Answer {
    // Auto reads the column as its own type, so dates come out as dates ([[C137]] datesNeverSerials).
    let read_as = match c.field_str("readAs", "auto") {
        "auto" => match col.ty {
            FrameColType::Date => "date",
            FrameColType::String => "text",
            FrameColType::Logical => "logical",
            FrameColType::Number => "number",
        },
        other => other,
    }
    .to_string();
    if read_as == "number" && col.ty == FrameColType::Date {
        let e = err(
            ErrorCode::Type,
            format!("\"{}\" holds dates. Read it as Auto or Date, or Cast to Number for the serials", col.name),
        );
        return values_answer(c, e.clone(), e);
    }
    let order = crate::excel_criteria::DateOrder::parse(c.field_str("dateOrder", "")).unwrap_or_default();
    let out: Vec<V> = match read_as.as_str() {
        "text" => col
            .values
            .iter()
            .map(|v| {
                if matches!(v, V::Null | V::Undef) {
                    V::str("")
                } else {
                    V::str(&format_frame_cell(col.ty, &core_cell(v)))
                }
            })
            .collect(),
        "logical" => {
            let place = format!("Get Column \"{}\"", col.name);
            col.values
                .iter()
                .map(|v| match v {
                    V::Null | V::Undef => V::Null,
                    V::Err(_) => v.clone(),
                    v => match crate::value_kinds::logical_or_type_error(&core_cell(v), &place) {
                        Ok(Some(b)) => V::Bool(b),
                        Ok(None) => V::Null,
                        Err(e) => V::err(e),
                    },
                })
                .collect()
        }
        _ => {
            let unit = col.unit.as_ref().filter(|_| read_as == "number").map(UnitTag::new);
            let tag = |v: V| if let Some(u) = &unit { u.tag(&v) } else { v };
            col.values
                .iter()
                .map(|v| match v {
                    V::Null | V::Undef => V::Null,
                    V::Num(_) => tag(v.clone()),
                    V::Bool(b) => V::Num(if *b { 1.0 } else { 0.0 }),
                    V::Err(_) => v.clone(),
                    V::Str(s) => {
                        match frame_cell_ordered(if read_as == "date" { "date" } else { "number" }, s, order) {
                            n @ (V::Null | V::Err(_)) => n,
                            n => tag(n),
                        }
                    }
                    _ => V::Num(f64::NAN),
                })
                .collect()
        }
    };
    let read_ty = match read_as.as_str() {
        "text" => FrameColType::String,
        "logical" => FrameColType::Logical,
        "date" => FrameColType::Date,
        _ => FrameColType::Number,
    };
    let unit = col.unit.as_ref().filter(|_| read_as == "number");
    let summary = column_summary(c, col, read_ty, &out, unit);
    let out = if read_as == "date" { crate::date_values::wrap(&list(out)) } else { list(out) };
    let answer = values_answer(c, out.clone(), out).map(|mut outs| {
        c.show("cachedSummary", summary.clone());
        if let Some(o) = outs.iter_mut().find(|(k, _)| k == "summary") {
            o.1 = Cv::from(summary);
        }
        outs
    });
    // A number or date read keeps its column's format, so the list's totals read as the column did ([[C118]]
    // formatTravelsWithValue); text and logical reads have made the column something else.
    if let Some(f) = col.format.as_ref().filter(|_| read_as == "number" || read_as == "date") {
        c.show("cachedFormat", Cv::Json(Rc::new(f.clone())));
    }
    answer
}

fn get_column(c: &mut Call) -> Answer {
    let f = first(c, "frame");
    let name = str_input(c, "name", "");
    if !f.v().is_none_or(present) || matches!(name, V::Null) || trimmed(&name, "The name")?.is_empty() {
        return values_answer(c, V::Null, V::Null);
    }
    let V::Str(name) = name else { return values_answer(c, V::Null, V::Null) };
    match &f {
        Cv::Cube(k) => {
            let Some(cc) = k.columns.iter().find(|col| *col.name == *name) else {
                return no_such_column(c, &name, k.columns.iter().map(|col| &*col.name));
            };
            if cc.cells.iter().any(|v| matches!(v, Cv::V(V::List(_)) | Cv::Frame(_) | Cv::Cube(_) | Cv::Cells(_))) {
                let e = err(
                    ErrorCode::Shape,
                    format!("\"{name}\" has list or table cells; Get Column reads a scalar column"),
                );
                return values_answer(c, V::Null, e);
            }
            // A typed Cube column keeps its type; only an untyped one is read from its cells.
            let mut col = infer_column(&name, &cube_values(&cc.cells));
            if cc.ty == Some(FrameColType::Date) && col.ty == FrameColType::Number {
                col.ty = FrameColType::Date;
            }
            read_column(c, &col)
        }
        Cv::Ref(r) => match refs::column(r, &name) {
            Ok(Some(col)) if col.name == trim_space(&name) => read_column(c, &col),
            Ok(_) => match refs::schema(r) {
                Ok(has) => no_such_column(c, &name, has.columns.iter().map(|col| &*col.name)),
                Err(e) => values_answer(c, V::Null, e),
            },
            Err(e) => values_answer(c, V::Null, e),
        },
        Cv::Json(_) => values_answer(c, V::Null, V::Null),
        Cv::Frame(fr) => match fr.columns.iter().find(|col| col.name == trim_space(&name)) {
            Some(col) => read_column(c, &col.clone()),
            None => no_such_column(c, &name, fr.columns.iter().map(|col| &*col.name)),
        },
        Cv::Cells(_) => values_answer(c, V::Null, V::Null),
        Cv::V(other) => {
            let fr = widen_to_frame(other);
            match fr.columns.iter().find(|col| col.name == trim_space(&name)) {
                Some(col) => read_column(c, &col.clone()),
                None => no_such_column(c, &name, fr.columns.iter().map(|col| &*col.name)),
            }
        }
    }
}

// ─── SUMIFS ─────────────────────────────────────────────────────────────────────

/// A condition row's test of one cell.
type Test<'a> = Box<dyn FnMut(&V) -> Result<bool, V> + 'a>;

/// A condition row's value as the criterion reads it: a wired value as it comes; typed text in the column's type, as a
/// typed input reads it, where it reads as one ([[C10]] socketLattice).
fn row_value(c: &Call, key: &str, ty: FrameColType) -> V {
    let Some(v) = filter_input(c, key) else { return V::Null };
    if c.wired(key).is_some_and(|w| !w.is_empty()) {
        return v;
    }
    let V::Str(t) = &v else { return v };
    let t = trim_space(t);
    match ty {
        FrameColType::Number => {
            let n = crate::value_kinds::decimal_from_text(t);
            if n.is_finite() {
                V::Num(n)
            } else {
                v
            }
        }
        FrameColType::Date => match crate::excel_criteria::read_date_text(t, crate::excel_criteria::DateOrder::Auto) {
            crate::excel_criteria::DateReading::Serial(d) if d.is_finite() => V::Date(d),
            crate::excel_criteria::DateReading::Ambiguous(e) => V::err(e),
            _ => v,
        },
        FrameColType::Logical if t.eq_ignore_ascii_case("true") => V::Bool(true),
        FrameColType::Logical if t.eq_ignore_ascii_case("false") => V::Bool(false),
        _ => v,
    }
}

/// The columns SUMIFS reads, and how a name finds one: as `column_named` does, or a ref's, read by the name it was
/// asked by.
struct Source {
    columns: Vec<Column>,
    by_position: bool,
}

impl Source {
    fn find(&self, name: &str) -> Option<&Column> {
        if self.by_position {
            column_named(&self.columns, name)
        } else {
            self.columns.iter().find(|c| c.name == name)
        }
    }

    fn rows(&self) -> usize {
        self.columns.iter().map(|c| c.values.len()).max().unwrap_or(0)
    }
}

fn sum_ifs(c: &mut Call) -> Answer {
    let source = match first(c, "frame") {
        Cv::Cube(k) => Some(Source {
            columns: k
                .columns
                .iter()
                .filter(|col| {
                    !col.cells
                        .iter()
                        .any(|v| matches!(v, Cv::V(V::List(_)) | Cv::Frame(_) | Cv::Cube(_) | Cv::Cells(_)))
                })
                .map(|col| {
                    let (fc, unit) = flat_column(&k, col);
                    Column {
                        name: fc.name.clone(),
                        ty: fc.ty,
                        values: fc.values.iter().map(card_cell).collect(),
                        unit,
                        format: col.format.clone(),
                        raw: None,
                    }
                })
                .collect(),
            by_position: true,
        }),
        // A ref's columns the criteria and the values name, each by the name it was asked by.
        Cv::Ref(r) => {
            let mut names: Vec<String> = Vec::new();
            let mut want = |n: &str| {
                if !n.is_empty() && !names.iter().any(|x| x == n) {
                    names.push(n.to_string());
                }
            };
            for s in c.sockets.iter().filter(|s| s.key.starts_with("column")) {
                want(trim_space(&filter_value(c, &s.key).unwrap_or_default()));
            }
            let vn = str_input(c, "values", "");
            if !matches!(vn, V::Null | V::Undef) {
                want(trim_space(&value_text(&vn)));
            }
            let mut columns = Vec::new();
            for n in &names {
                match refs::column(&r, n) {
                    Ok(Some(col)) => columns.push(Column { name: n.clone(), ..col }),
                    Ok(None) => {}
                    Err(e) => return sum_ifs_answer(c, e),
                }
            }
            Some(Source { columns, by_position: false })
        }
        Cv::Frame(f) => Some(Source { columns: f.columns.clone(), by_position: true }),
        _ => None,
    };
    // MIN, MAX and AVERAGE of dates are dates ([[C137]] datesNeverSerials, [[D114]] dateIsAKind).
    let dated = matches!(c.field_str("op", "sumifs"), "minifs" | "maxifs" | "averageifs")
        && source.as_ref().is_some_and(|s| {
            let name = value_text(&str_input(c, "values", ""));
            s.find(trim_space(&name)).is_some_and(|col| col.ty == FrameColType::Date)
        });
    // A total, an average, a least or a most keeps the Values column's meaning, so its format; a count does not
    // ([[C118]] formatTravelsWithValue).
    let format = (c.field_str("op", "sumifs") != "countifs")
        .then(|| {
            let name = value_text(&str_input(c, "values", ""));
            source.as_ref().and_then(|s| s.find(trim_space(&name)).and_then(|col| col.format.clone()))
        })
        .flatten();
    let r = match source {
        Some(s) => sum_ifs_over(c, &s)?,
        None => V::Null,
    };
    let answer = sum_ifs_answer(c, if dated { crate::date_values::wrap(&r) } else { r });
    if let Some(f) = format {
        c.show("cachedFormat", Cv::Json(Rc::new(f)));
    }
    answer
}

fn sum_ifs_answer(c: &mut Call, r: V) -> Answer {
    c.show("cachedResult", r.clone());
    c.show("cachedFormat", Cv::NULL);
    Ok(vec![("result".into(), Cv::from(r))])
}

/// The criteria rows' verdicts over the source, then the op over the Values column's passing cells, in its unit.
fn sum_ifs_over(c: &Call, src: &Source) -> Result<V, V> {
    let config = c.field("condConfig").and_then(Json::as_object).cloned().unwrap_or_default();
    let pairs: Vec<(String, String, String, bool)> = c
        .sockets
        .iter()
        .filter(|s| s.key.starts_with("column"))
        .map(|s| {
            let id = s.key["column".len()..].to_string();
            let cfg = config.get(&id);
            let op = cfg.and_then(|o| o.get("op")).and_then(Json::as_str).unwrap_or("eq").to_string();
            let match_case = cfg.and_then(|o| o.get("matchCase")).and_then(Json::as_bool).unwrap_or(false);
            (s.key.clone(), format!("value{id}"), op, match_case)
        })
        .collect();
    let values: Vec<FrameCell> = pairs
        .iter()
        .map(|(_, v, _, _)| filter_input(c, v).map_or(FrameCell::str(""), |v| crate::frame_verbs::filter_cell(&v)))
        .collect();
    let mut crits: Vec<(Vec<V>, Test)> = Vec::new();
    for ((col_key, value_key, op_name, match_case), val) in pairs.iter().zip(&values) {
        let name = filter_value(c, col_key).unwrap_or_default();
        let name = trim_space(&name);
        let valueless = op_name == "isblank" || op_name == "notblank";
        let blank_value = matches!(val, FrameCell::Str(v) if trim_space(v).is_empty());
        if name.is_empty() || (!valueless && blank_value) {
            continue;
        }
        let Some(col) = src.find(name) else {
            return Ok(err(ErrorCode::Ref, format!("No column \"{name}\" in the frame")));
        };
        let op: FilterOp = op_name.parse().map_err(|_| thrown(&format!("unknown filter op {op_name}")))?;
        if let Err(e) = require_text_column(op, col.ty, name) {
            return Ok(V::err(e));
        }
        // A Date column's cells are dates to the criterion ([[D114]] dateIsAKind).
        let cells: Vec<V> = if col.ty == FrameColType::Date {
            col.values.iter().map(|v| if let V::Num(n) = v { V::Date(*n) } else { v.clone() }).collect()
        } else {
            col.values.clone()
        };
        // The comparisons and the blank tests are the criteria family's, through its kernel, so the card answers as
        // SUMIFS does ([[D123]] typedCriteria); the text tests are the Filter's.
        let crit = match op {
            FilterOp::IsBlank => Some((crate::excel_criteria::Op::Eq, V::Null)),
            FilterOp::NotBlank => Some((crate::excel_criteria::Op::Neq, V::Null)),
            _ => crate::excel_criteria::Op::of_card(op_name).map(|o| (o, row_value(c, value_key, col.ty))),
        };
        let test: Test = match crit {
            Some((o, v)) => match crate::excel_criteria::card_criterion(o, &v, &cells, *match_case) {
                Ok(t) => Box::new(move |cell: &V| Ok(t(cell))),
                Err(e) => return Ok(e),
            },
            None => {
                let mut pass = compile_filter(op, val, col.ty, *match_case).map_err(V::err)?;
                Box::new(move |cell: &V| pass(&core_cell(cell)).map_err(V::err))
            }
        };
        crits.push((cells, test));
    }
    if crits.is_empty() {
        return Ok(V::Null);
    }
    let any = c.field_str("match", "all") == "any";
    let mut passing = Vec::new();
    for i in 0..src.rows() {
        // `some` and `every`: the first verdict that settles the row ends its tests.
        let mut kept = !any;
        for (cells, pass) in crits.iter_mut() {
            if pass(cells.get(i).unwrap_or(&V::Null))? == any {
                kept = any;
                break;
            }
        }
        if kept {
            passing.push(i);
        }
    }
    let op = c.field_str("op", "sumifs");
    if op == "countifs" {
        return Ok(V::Num(passing.len() as f64));
    }
    let vname = str_input(c, "values", "");
    if matches!(vname, V::Null) {
        return Ok(V::Null);
    }
    let vname = value_text(&vname);
    let vname = trim_space(&vname);
    if vname.is_empty() {
        return Ok(V::Null);
    }
    let Some(vcol) = src.find(vname) else {
        return Ok(err(ErrorCode::Ref, format!("No column \"{vname}\" in the frame")));
    };
    if op == "sumifs" && vcol.ty == FrameColType::Date {
        return Ok(err(
            ErrorCode::Type,
            format!("\"{vname}\" holds dates, which don't add. Cast to Number for the serials"),
        ));
    }
    let kept: Vec<&V> = passing.iter().map(|&i| vcol.values.get(i).unwrap_or(&V::Null)).collect();
    if let Some(e) = kept.iter().find(|v| matches!(v, V::Err(_))) {
        return Ok((*e).clone());
    }
    // The numbers SUMIFS in a formula reads (`excel_criteria`), ±∞ and NaN aside, totalled the same way ([[C17]] shareImpl).
    let nums: Vec<f64> =
        kept.iter().filter_map(|v| if let V::Num(n) = v { n.is_finite().then_some(*n) } else { None }).collect();
    // The cells are as typed in the column's unit; readings have no sum, as SUMIFS in a formula ([[C25]]).
    let unit = vcol.unit.as_ref();
    let reading =
        unit.and_then(|u| u.get("display")).and_then(Json::as_str).is_some_and(|d| !d.is_empty() && affine_display(d));
    if op == "sumifs" && reading {
        return Ok(V::err(crate::unit_value::point_error(crate::unit_value::READINGS_ADD)));
    }
    let tag = |n: f64| match unit {
        Some(u) => tag_cell_unit(&V::Num(n), u),
        None => V::Num(n),
    };
    let sum = || crate::exact_sum::exact_sum(&nums);
    Ok(match op {
        "sumifs" => tag(sum()),
        "averageifs" if nums.is_empty() => V::Null,
        "averageifs" => tag(sum() / nums.len() as f64),
        "minifs" => {
            tag(if nums.is_empty() { 0.0 } else { nums.iter().fold(f64::INFINITY, |m, &v| if v < m { v } else { m }) })
        }
        "maxifs" => tag(if nums.is_empty() {
            0.0
        } else {
            nums.iter().fold(f64::NEG_INFINITY, |m, &v| if v > m { v } else { m })
        }),
        _ => V::Undef,
    })
}

// ─── Cube verbs ──────────────────────────────────────────────────────────────────

/// The column that numbers a cube's rows in the frame a cube verb hands the core.
const CUBE_ROW: &str = "\u{0}row";

/// A Cube's column read as a frame reads it, its unit beside it, refused where it nests.
fn scalar_column(cube: &Cube, name: &str) -> Result<(FrameColumn, Option<Json>), SolError> {
    let Some(col) = cube.columns.iter().find(|c| c.name == name) else {
        return Err(sol_error(
            ErrorCode::Ref,
            crate::frame::column_not_found(name, cube.columns.iter().map(|c| c.name.as_str())),
        ));
    };
    if col.cells.iter().any(|v| matches!(v, Cv::V(V::List(_)) | Cv::Frame(_) | Cv::Cube(_) | Cv::Cells(_))) {
        return Err(sol_error(
            ErrorCode::Shape,
            format!("\"{name}\" has list or table cells; this needs a scalar column"),
        ));
    }
    Ok(flat_column(cube, col))
}

/// A Cube column as a frame's: cells in one unit read in it, cells that disagree as base SI with no unit.
pub(crate) fn flat_column(cube: &Cube, col: &CubeColumn) -> (FrameColumn, Option<Json>) {
    let vals = cube_values(&col.cells);
    let (mags, unit) =
        if vals.iter().any(|v| matches!(v, V::Unit(_))) { matrix_cells_from_list(&vals) } else { (vals.clone(), None) };
    let cells: Vec<FrameCell> = if unit.is_some() {
        mags
    } else {
        vals.iter().map(|v| if let V::Unit(u) = v { V::Num(u.value) } else { v.clone() }).collect()
    }
    .iter()
    .map(core_cell)
    .collect();
    let typed = crate::frame_fns::typed_column(col.name.clone(), &cells, cube_row_count(cube), col.ty);
    let unit = unit.filter(|_| typed.ty == crate::frame::FrameColType::Number);
    (typed, unit)
}

/// The frame verb `op` over `cols` beside the row numbers, on the core.
fn on_core(rows: usize, cols: Vec<FrameColumn>, op: Json) -> Result<FrameValue, SolError> {
    let numbers = FrameColumn::new(
        CUBE_ROW,
        crate::frame::FrameColType::Number,
        Vec::from_fn(rows, |i| FrameCell::Num(i as f64)),
    );
    let flat = FrameValue { columns: std::iter::once(numbers).chain(cols).collect() };
    let op: TaggedOp = serde_json::from_value(op).map_err(|e| sol_error(ErrorCode::Error, e.to_string()))?;
    apply_verb(&flat, &op.0)
}

/// The source rows the verb leaves, in its order.
fn rows_on_core(rows: usize, cols: Vec<FrameColumn>, op: Json) -> Result<Vec<usize>, SolError> {
    let out = on_core(rows, cols, op)?;
    let at = out.columns.iter().find(|c| c.name == CUBE_ROW);
    Ok(at
        .map(|c| c.values.iter().map(|v| if let FrameCell::Num(n) = v { *n as usize } else { usize::MAX }).collect())
        .unwrap_or_default())
}

fn sort_cube(cube: &Cube, by: &str, dir: &str) -> Result<Cv, SolError> {
    let (col, _) = scalar_column(cube, by)?;
    let rows = rows_on_core(cube_row_count(cube), vec![col], json!({ "kind": "sort", "by": by, "dir": dir }))?;
    Ok(select_cube_rows(cube, &rows))
}

/// A Cube cell as a key: two rows are the same row where every cell's key is.
fn cell_key(v: &Cv, out: &mut String) {
    use std::fmt::Write;
    match v {
        Cv::V(v) => value_key(v, out),
        Cv::Cells(items) => {
            out.push_str("[l");
            for x in items.iter() {
                out.push(',');
                cell_key(x, out);
            }
            out.push(']');
        }
        Cv::Json(j) => {
            let _ = write!(out, "o{j:?}");
        }
        Cv::Ref(r) => {
            let _ = write!(out, "r{:p}", Rc::as_ptr(r));
        }
        Cv::Cube(k) => {
            out.push_str("[c");
            for col in &k.columns {
                let _ = write!(out, ",{}", Json::String(col.name.clone()));
                for x in &col.cells {
                    out.push(',');
                    cell_key(x, out);
                }
                out.push(';');
            }
            out.push(']');
        }
        Cv::Frame(f) => {
            out.push_str("[f");
            for col in &f.columns {
                let _ = write!(out, ",{}", Json::String(col.name.clone()));
                for x in &col.values {
                    out.push(',');
                    value_key(x, out);
                }
                out.push(';');
            }
            out.push(']');
        }
    }
}

/// A plain cell's part of a row's key.
fn value_key(v: &V, out: &mut String) {
    use std::fmt::Write;
    match v {
        V::List(items) => {
            out.push_str("[l");
            for x in items.iter() {
                out.push(',');
                value_key(x, out);
            }
            out.push(']');
        }
        V::Err(e) => {
            let _ = write!(out, "e{}", e.code);
        }
        V::Null | V::Undef => out.push('n'),
        V::Bool(b) => out.push_str(if *b { "b1" } else { "b0" }),
        V::Num(n) if n.is_nan() => out.push_str("#nan"),
        V::Num(n) => {
            let _ = write!(out, "#{}", if *n == 0.0 { 0.0 } else { *n });
        }
        V::Str(s) => {
            let _ = write!(out, "s{}", Json::String(s.to_string()));
        }
        other => {
            let _ = write!(out, "o{other:?}");
        }
    }
}

/// The first row of each distinct set of values in the columns named, or in every column with none named.
fn distinct_cube(cube: &Cube, names: &[String]) -> Result<Cv, SolError> {
    let cols: Vec<&CubeColumn> = if names.is_empty() {
        cube.columns.iter().collect()
    } else {
        names.iter().map(|n| cube_column(cube, n)).collect::<Result<_, _>>()?
    };
    let mut seen = std::collections::HashSet::new();
    let mut rows = Vec::new();
    for i in 0..cube_row_count(cube) {
        let mut key = String::new();
        for col in &cols {
            cell_key(col.cells.get(i).unwrap_or(&Cv::NULL), &mut key);
            key.push('|');
        }
        if seen.insert(key) {
            rows.push(i);
        }
    }
    Ok(select_cube_rows(cube, &rows))
}

fn cube_column<'a>(cube: &'a Cube, name: &str) -> Result<&'a CubeColumn, SolError> {
    cube.columns.iter().find(|c| c.name == name).ok_or_else(|| {
        sol_error(ErrorCode::Ref, crate::frame::column_not_found(name, cube.columns.iter().map(|c| c.name.as_str())))
    })
}

fn select_cube_columns(cube: &Cube, names: &[String], drop: bool) -> Result<Cv, SolError> {
    if drop {
        return Ok(cube_from_columns(cube.columns.iter().filter(|c| !names.contains(&c.name)).cloned().collect()));
    }
    let cols = names.iter().map(|n| cube_column(cube, n).cloned()).collect::<Result<Vec<_>, _>>()?;
    Ok(cube_from_columns(cols))
}

/// A list condition read once for every row: its op and its needles, folded when it ignores case.
struct ListCond<'a> {
    op: &'a str,
    needles: Vec<String>,
    match_case: bool,
}

impl<'a> ListCond<'a> {
    fn new(op: &'a str, value: &str, match_case: bool) -> Self {
        let fold = |s: &str| if match_case { s.to_string() } else { lower_text(s).into_owned() };
        let needles = if op == "listContains" {
            vec![fold(trim_space(value))]
        } else {
            value.split(',').map(trim_space).filter(|s| !s.is_empty()).map(fold).collect()
        };
        ListCond { op, needles, match_case }
    }

    /// A cell's items, or the cell as one, against the condition.
    fn passes(&self, cell: &Cv) -> bool {
        let items: Vec<Cv> = match cell {
            Cv::V(V::List(l)) => l.iter().cloned().map(Cv::V).collect(),
            Cv::Cells(l) => l.as_ref().clone(),
            Cv::V(V::Null | V::Undef) => Vec::new(),
            v => vec![v.clone()],
        };
        if self.op == "listEmpty" {
            return items.is_empty();
        }
        let texts: Vec<String> = items
            .iter()
            .filter_map(|it| {
                let t = match it {
                    Cv::V(V::List(_) | V::Null | V::Undef) | Cv::Frame(_) | Cv::Cube(_) | Cv::Cells(_) => return None,
                    Cv::V(v) => crate::frame_verbs::plan_text(v),
                    Cv::Json(_) | Cv::Ref(_) => "[object Object]".to_string(),
                };
                Some(if self.match_case { t } else { lower_text(&t).into_owned() })
            })
            .collect();
        let has = |needle: &String| texts.iter().any(|t| t == needle);
        match self.op {
            "listContains" | "listContainsAny" => self.needles.iter().any(has),
            "listContainsAll" => self.needles.iter().all(has),
            _ => false,
        }
    }
}

type Pred<'a> = Box<dyn FnMut(&FrameCell) -> Result<bool, SolError> + 'a>;

fn filter_cube(cube: &Cube, combine: &str, conds: &[Cond], complement: bool) -> Result<Cv, SolError> {
    if conds.is_empty() {
        return Ok(if complement { select_cube_rows(cube, &[]) } else { Cv::Cube(Rc::new(cube.clone())) });
    }
    let parse = |op: &str| {
        op.parse::<FilterOp>().map_err(|_| sol_error(ErrorCode::Value, format!("unknown filter op \"{op}\"")))
    };
    // A list condition reads nested cells, which the core's frame doesn't hold.
    if !conds.iter().any(|d| LIST_OPS.contains(&d.op.as_str())) {
        let mut names: Vec<&str> = Vec::new();
        for d in conds {
            if !names.contains(&d.column.as_str()) {
                names.push(&d.column);
            }
        }
        let cols = names.iter().map(|n| scalar_column(cube, n).map(|(c, _)| c)).collect::<Result<Vec<_>, _>>()?;
        for d in conds {
            let at = names.iter().position(|n| *n == d.column).unwrap_or(0);
            require_text_column(parse(&d.op)?, cols[at].ty, &d.column)?;
        }
        let list: Vec<Json> = conds.iter().map(Cond::to_json).collect();
        let rows = rows_on_core(
            cube_row_count(cube),
            cols,
            json!({ "kind": "filterMulti", "combine": combine, "conditions": list, "complement": complement }),
        )?;
        return Ok(select_cube_rows(cube, &rows));
    }
    enum Test<'a> {
        List(&'a [Cv], ListCond<'a>),
        Scalar(FrameColumn, Pred<'a>),
    }
    let values: Vec<FrameCell> = conds.iter().map(|d| d.value.clone()).collect();
    let mut tests = Vec::new();
    for (d, value) in conds.iter().zip(&values) {
        if LIST_OPS.contains(&d.op.as_str()) {
            let Some(raw) = cube.columns.iter().find(|c| c.name == d.column) else {
                return Err(sol_error(
                    ErrorCode::Ref,
                    crate::frame::column_not_found(&d.column, cube.columns.iter().map(|c| c.name.as_str())),
                ));
            };
            let text = crate::jsnum::js_string(&d.value).into_owned();
            tests.push(Test::List(&raw.cells, ListCond::new(&d.op, &text, d.match_case)));
        } else {
            let (col, _) = scalar_column(cube, &d.column)?;
            let op = parse(&d.op)?;
            require_text_column(op, col.ty, &d.column)?;
            let pass = compile_filter(op, value, col.ty, d.match_case)?;
            tests.push(Test::Scalar(col, pass));
        }
    }
    let all = combine == "and";
    let mut keep = Vec::new();
    for i in 0..cube_row_count(cube) {
        // `every` and `some`: the first verdict that settles the row ends its tests.
        let mut kept = all;
        for t in tests.iter_mut() {
            let pass = match t {
                Test::List(cells, cond) => cond.passes(cells.get(i).unwrap_or(&Cv::NULL)),
                Test::Scalar(col, pass) => pass(col.cell_at(i))?,
            };
            if pass != all {
                kept = pass;
                break;
            }
        }
        if kept != complement {
            keep.push(i);
        }
    }
    Ok(select_cube_rows(cube, &keep))
}

fn window_cube(
    cube: &Cube,
    keys: &[String],
    order_by: &str,
    agg: &str,
    column: &str,
    out_name: &str,
    n: Option<&V>,
) -> Result<Cv, SolError> {
    let mut read: Vec<&str> = Vec::new();
    for k in keys.iter().map(String::as_str).chain([order_by, column]) {
        if !k.is_empty() && !read.contains(&k) {
            read.push(k);
        }
    }
    let mut cols = Vec::new();
    for name in &read {
        let (col, unit) = scalar_column(cube, name)?;
        let unit = unit.filter(|_| *name == column).as_ref().and_then(crate::frame::ColumnUnit::from_json);
        cols.push(col.with_unit(unit.map(Rc::new)));
    }
    let mut op = json!({ "kind": "window", "partitionBy": texts(keys), "orderDir": "asc", "fn": agg, "as": out_name });
    if !order_by.is_empty() {
        op["orderBy"] = json!(order_by);
    }
    if !column.is_empty() {
        op["column"] = json!(column);
    }
    if let Some(n) = n {
        op["n"] = match n {
            V::Num(x) => Json::from(*x),
            other => to_json(other),
        };
    }
    let out = on_core(cube_row_count(cube), cols, op)?;
    let Some(last) = out.columns.last() else { return Ok(Cv::Cube(Rc::new(cube.clone()))) };
    let mut kept: Vec<CubeColumn> = cube.columns.iter().filter(|c| c.name != last.name).cloned().collect();
    let unit = last.unit.as_ref().map(|u| UnitTag::new(&u.to_json()));
    let cells = last
        .values
        .iter()
        .map(card_cell)
        .map(|v| Cv::V(unit.as_ref().map_or_else(|| v.clone(), |u| u.tag(&v))))
        .collect();
    kept.push(CubeColumn { name: last.name.clone(), cells, ty: Some(last.ty), format: None });
    Ok(cube_from_columns(kept))
}
