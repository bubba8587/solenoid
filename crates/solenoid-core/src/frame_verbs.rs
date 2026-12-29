// [[C130]] rustCore, [[C25]] firstClassUnits, [[C118]] formatTravelsWithValue
//! The frame verbs the backend runs (every `FrameOp` but pivot, plus join, append, bindColumns and sampling); each
//! decides the unit and format its columns carry, noted verb by verb (`tree/specs/computation/frame-verbs.md`).

use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::hash::Hash;
use std::rc::Rc;

use serde::Deserialize;
use serde_json::{json, Value as Json};

use crate::date_serial::{format_date_serial, DEFAULT_DATE_FORMAT};
use crate::error_value::{sol_error, ErrorCode, SolError};
use crate::frame::{
    frame_row_count, make_headers, same_column_unit, ColumnUnit, FrameCell, FrameColType, FrameColumn, FrameValue,
};
use crate::jsnum::{
    compare_text, js_string, lower_text, number_to_string, round_half_up, to_number, trim_space, trunc_count, truthy,
};
use crate::sort::{ordered_bits, sort_by_bits, sort_numbers, stable_sort_by};
use crate::spelled::{spelled, Wire};
use crate::string_order::compare_strings;
use crate::unit_catalog::fc_unit_to_unit;
use crate::unit_dims::{dim_equal, dim_pow};
use crate::unit_lists::format_dim;
use crate::unit_value::{round_at_larger_term, READINGS_ADD, READINGS_SCALE};
use crate::value_kinds::{decimal_from_text, for_aggregate, guard_finite, logical_or_type_error, AggregatePrep};
use crate::wire::{de_cell, encode_cell};
use rustc_hash::{FxHashMap, FxHashSet};

type Res<T> = Result<T, SolError>;

// ─── Names the ops carry ──────────────────────────────────────────────────────────

spelled! {
    pub enum SortDir {
        Asc = "asc",
        Desc = "desc",
    }
}

spelled! {
    /// `AggOp`.
    pub enum AggOp {
        Sum = "sum",
        Avg = "avg",
        Min = "min",
        Max = "max",
        Count = "count",
        Product = "product",
        Median = "median",
        Mode = "mode",
        Stdev = "stdev",
        StdevP = "stdevp",
        Var = "var",
        VarP = "varp",
        TextJoin = "textjoin",
        /// Every value on a row of its own, in the pivot alone.
        Each = "each",
        PercentOf = "percentof",
    }
}

/// Excel's value field caption word, as the Pivot view's (`FUNC_CAPTION`, `pivotLayout.ts`): `Sum` of Revenue.
fn agg_caption(op: AggOp) -> &'static str {
    match op {
        AggOp::Sum => "Sum",
        AggOp::Avg => "Average",
        AggOp::Min => "Min",
        AggOp::Max => "Max",
        AggOp::Count => "Count",
        AggOp::Product => "Product",
        AggOp::Median => "Median",
        AggOp::Mode => "Mode",
        AggOp::Stdev => "StdDev",
        AggOp::StdevP => "StdDevp",
        AggOp::Var => "Var",
        AggOp::VarP => "Varp",
        AggOp::TextJoin => "List",
        AggOp::Each => "All",
        AggOp::PercentOf => "Share",
    }
}

/// A value field's header: `Sum of Cost`, or `Store` where the pivot lists its values as they are.
fn value_header(op: AggOp, name: &str) -> String {
    if op == AggOp::Each {
        name.to_string()
    } else {
        format!("{} of {name}", agg_caption(op))
    }
}

impl AggOp {
    /// Whether its answer over dates is still a date ([[C137]] datesNeverSerials, [[C118]] formatTravelsWithValue):
    /// the min, max, mean, median or mode of dates is a date; a sum, count, product or spread is not.
    pub fn keeps_dates(self) -> bool {
        matches!(self, AggOp::Min | AggOp::Max | AggOp::Avg | AggOp::Median | AggOp::Mode)
    }
}

spelled! {
    /// `FilterOp`: `ComparisonOp`, the text and blank tests, and the list conditions a cube's filter reads.
    pub enum FilterOp {
        Eq = "eq",
        Neq = "neq",
        Gt = "gt",
        Gte = "gte",
        Lt = "lt",
        Lte = "lte",
        Contains = "contains",
        StartsWith = "startsWith",
        EndsWith = "endsWith",
        IsBlank = "isblank",
        NotBlank = "notblank",
        IsError = "iserror",
        NotError = "noterror",
        ListContains = "listContains",
        ListContainsAny = "listContainsAny",
        ListContainsAll = "listContainsAll",
        ListEmpty = "listEmpty",
    }
}

impl WindowFn {
    /// Whether its answer over a date column is still a date ([[C137]] datesNeverSerials): a shifted or picked row, and
    /// a running or rolling min, max or mean; a sum, rank, count, difference or share is a number.
    pub fn keeps_dates(self) -> bool {
        matches!(
            self,
            WindowFn::Lag
                | WindowFn::Lead
                | WindowFn::First
                | WindowFn::Last
                | WindowFn::CumMin
                | WindowFn::CumMax
                | WindowFn::CumAvg
                | WindowFn::RollingMin
                | WindowFn::RollingMax
                | WindowFn::RollingAvg
                | WindowFn::GroupMin
                | WindowFn::GroupMax
                | WindowFn::GroupAvg
        )
    }
}

spelled! {
    pub enum FilterCombine {
        And = "and",
        Or = "or",
    }
}

spelled! {
    /// `WindowFn`.
    pub enum WindowFn {
        RowNumber = "row_number",
        Rank = "rank",
        DenseRank = "dense_rank",
        PercentRank = "percent_rank",
        Ntile = "ntile",
        CumSum = "cumsum",
        CumAvg = "cumavg",
        CumMin = "cummin",
        CumMax = "cummax",
        CumCount = "cumcount",
        Lag = "lag",
        Lead = "lead",
        Diff = "diff",
        PctChange = "pct_change",
        RollingSum = "rolling_sum",
        RollingAvg = "rolling_avg",
        RollingMin = "rolling_min",
        RollingMax = "rolling_max",
        GroupSum = "group_sum",
        GroupAvg = "group_avg",
        GroupMin = "group_min",
        GroupMax = "group_max",
        GroupCount = "group_count",
        Share = "share",
        First = "first",
        Last = "last",
    }
}

spelled! {
    pub enum FillDir {
        Down = "down",
        Up = "up",
    }
}

spelled! {
    pub enum ReplaceMode {
        Cell = "cell",
        Substring = "substring",
    }
}

spelled! {
    pub enum SliceMode {
        First = "first",
        Last = "last",
        Skip = "skip",
        Range = "range",
    }
}

spelled! {
    /// Which blank rows go: those blank in every column, or in any.
    pub enum BlankRows {
        All = "all",
        Any = "any",
    }
}

spelled! {
    /// `JoinHow`.
    pub enum JoinHow {
        Inner = "inner",
        Left = "left",
        Right = "right",
        Outer = "outer",
        Semi = "semi",
        Anti = "anti",
        Asof = "asof",
        Cross = "cross",
    }
}

spelled! {
    pub enum AsofDirection {
        Backward = "backward",
        Forward = "forward",
        Nearest = "nearest",
    }
}

/// An unknown aggregate refuses by name, as the corpus pins it.
fn known_agg(op: &Wire<AggOp>) -> Res<AggOp> {
    op.known().map_err(|name| sol_error(ErrorCode::Name, format!("Unknown aggregation \"{name}\"")))
}

// ─── Ops ────────────────────────────────────────────────────────────────────────

#[derive(Deserialize, Clone, Debug)]
pub struct AggSpec {
    pub column: String,
    pub op: Wire<AggOp>,
    #[serde(rename = "as")]
    pub as_: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct FilterCond {
    pub column: String,
    pub op: FilterOp,
    #[serde(deserialize_with = "de_cell", default = "null_cell")]
    pub value: FrameCell,
    #[serde(rename = "matchCase", default)]
    pub match_case: Option<bool>,
}

fn null_cell() -> FrameCell {
    FrameCell::Null
}

#[derive(Deserialize, Clone, Debug)]
pub struct WindowSpec {
    #[serde(rename = "partitionBy")]
    pub partition_by: Vec<String>,
    #[serde(rename = "orderBy", default)]
    pub order_by: Option<String>,
    #[serde(rename = "orderDir", default)]
    pub order_dir: Option<SortDir>,
    #[serde(rename = "fn")]
    pub fn_: Wire<WindowFn>,
    #[serde(default)]
    pub column: Option<String>,
    #[serde(rename = "as")]
    pub as_: String,
    #[serde(default)]
    pub n: Option<f64>,
}

/// Derived with serde's external tagging, `{ "select": { ... } }`; the TS writes `{ kind: "select", ... }`, which
/// `TaggedOp` reads.
#[derive(Deserialize, Clone, Debug)]
pub enum FrameOp {
    #[serde(rename = "select")]
    Select { columns: Vec<String> },
    #[serde(rename = "drop")]
    Drop { columns: Vec<String> },
    #[serde(rename = "rename")]
    Rename { map: HashMap<String, String> },
    #[serde(rename = "sort")]
    Sort { by: String, dir: SortDir },
    #[serde(rename = "distinct")]
    Distinct {
        #[serde(default)]
        columns: Option<Vec<String>>,
    },
    #[serde(rename = "head")]
    Head { n: f64 },
    #[serde(rename = "filter")]
    Filter {
        column: String,
        op: FilterOp,
        #[serde(deserialize_with = "de_cell", default = "null_cell")]
        value: FrameCell,
        #[serde(rename = "matchCase", default)]
        match_case: Option<bool>,
    },
    #[serde(rename = "filterMulti")]
    FilterMulti {
        combine: FilterCombine,
        conditions: Vec<FilterCond>,
        #[serde(default)]
        complement: Option<bool>,
    },
    #[serde(rename = "groupBy")]
    GroupBy { keys: Vec<String>, aggs: Vec<AggSpec> },
    #[serde(rename = "unpivot")]
    Unpivot {
        #[serde(rename = "idColumns")]
        id_columns: Vec<String>,
        #[serde(rename = "valueColumns")]
        value_columns: Vec<String>,
        #[serde(rename = "variableName", default)]
        variable_name: Option<String>,
        #[serde(rename = "valueName", default)]
        value_name: Option<String>,
    },
    #[serde(rename = "window")]
    Window(WindowSpec),
    #[serde(rename = "pivot")]
    Pivot(PivotSpec),
    #[serde(rename = "fillBlanks")]
    FillBlanks { columns: Vec<String>, dir: FillDir },
    #[serde(rename = "replaceValues")]
    ReplaceValues {
        column: String,
        find: String,
        #[serde(rename = "replaceWith")]
        replace_with: String,
        mode: ReplaceMode,
        /// Text matches case exactly; off, it ignores case as Filter's Aa does.
        #[serde(default, rename = "matchCase")]
        match_case: bool,
    },
    #[serde(rename = "sliceRows")]
    SliceRows {
        mode: SliceMode,
        n: f64,
        #[serde(default)]
        to: Option<f64>,
    },
    #[serde(rename = "dropBlankRows")]
    DropBlankRows { mode: BlankRows },
    #[serde(rename = "addIndex")]
    AddIndex { name: String, start: f64 },
    #[serde(rename = "splitColumn")]
    SplitColumn {
        column: String,
        delimiter: String,
        #[serde(default)]
        into: Option<Vec<String>>,
    },
    #[serde(rename = "mergeColumns")]
    MergeColumns { columns: Vec<String>, separator: String, name: String },
    /// Display formats laid on by name; the cells and units pass through.
    #[serde(rename = "formats")]
    Formats { formats: serde_json::Map<String, Json> },
}

// ─── Shared helpers ─────────────────────────────────────────────────────────────

fn frame(columns: Vec<FrameColumn>) -> FrameValue {
    FrameValue { columns }
}

fn require_column<'a>(f: &'a FrameValue, name: &str) -> Res<&'a FrameColumn> {
    f.columns.iter().find(|c| c.name == name).ok_or_else(|| {
        sol_error(ErrorCode::Ref, crate::frame::column_not_found(name, f.columns.iter().map(|c| c.name.as_str())))
    })
}

pub fn reorder_rows(f: &FrameValue, indices: &[usize]) -> FrameValue {
    frame(f.columns.iter().map(|c| c.with_values(indices.iter().map(|&i| c.cell_at(i).clone()).collect())).collect())
}

fn with_formats(f: &FrameValue, formats: &serde_json::Map<String, Json>) -> FrameValue {
    frame(
        f.columns
            .iter()
            .map(|c| match formats.get(&c.name) {
                Some(ann) => FrameColumn {
                    format: Some(Rc::new(ann.clone())),
                    unit: c.unit.clone().or_else(|| picked_unit(c.ty, ann)),
                    ..c.clone()
                },
                None => c.clone(),
            })
            .collect(),
    )
}

/// A unit picked in a column's format becomes the column's own on a number column that has none, as a Format
/// Controller authors one onto a unit-less value; an arriving unit is never replaced ([[C25]] firstClassUnits).
fn picked_unit(ty: FrameColType, ann: &Json) -> Option<Rc<ColumnUnit>> {
    if ty != FrameColType::Number {
        return None;
    }
    let id = ann.get("unit")?.as_str()?;
    if id == "custom" {
        let raw = trim_space(ann.get("customUnit")?.as_str()?);
        if raw.is_empty() {
            return None;
        }
        let dim = [(format!("custom:{}", lower_text(raw)), 1.0)].into_iter().collect();
        return Some(Rc::new(ColumnUnit { dim, display: Some(raw.to_string()) }));
    }
    let u = crate::unit_catalog::fc_unit_to_unit(id)?;
    Some(Rc::new(ColumnUnit { dim: u.dim, display: Some(id.to_string()) }))
}

// Not `a - b`, which is NaN for two equal infinities and splits their tie.
fn compare_numbers(a: f64, b: f64) -> Ordering {
    if a < b {
        Ordering::Less
    } else if a > b {
        Ordering::Greater
    } else {
        Ordering::Equal
    }
}

/// A cell's equality class: 0 and -0 one value, every NaN one value, errors by code.
#[derive(Hash, PartialEq, Eq, Clone, Copy, Debug)]
pub enum CellKey<'a> {
    Null,
    Bool(bool),
    Err(ErrorCode),
    Num(u64),
    Str(&'a str),
}

pub fn cell_key(v: &FrameCell) -> CellKey<'_> {
    match v {
        FrameCell::Null => CellKey::Null,
        FrameCell::Bool(b) => CellKey::Bool(*b),
        FrameCell::Err(e) => CellKey::Err(e.code),
        FrameCell::Num(n) if n.is_nan() => CellKey::Num(f64::NAN.to_bits()),
        FrameCell::Num(n) if *n == 0.0 => CellKey::Num(0f64.to_bits()),
        FrameCell::Num(n) => CellKey::Num(n.to_bits()),
        FrameCell::Str(s) => CellKey::Str(s),
    }
}

/// Rows by their cells in `cols`, groups in first-seen order. A lone column
/// keys on its cell alone, with no row vector to build.
fn buckets_of(n: usize, cols: &[&FrameColumn]) -> Vec<Vec<usize>> {
    match cols {
        [c] => bucket_by(n, |i| cell_key(c.cell_at(i))),
        _ => bucket_by(n, |i| cols.iter().map(|c| cell_key(c.cell_at(i))).collect::<Vec<_>>()),
    }
}

fn bucket_by<K: Hash + Eq>(n: usize, key_at: impl Fn(usize) -> K) -> Vec<Vec<usize>> {
    let mut index: FxHashMap<K, usize> = FxHashMap::default();
    let mut buckets: Vec<Vec<usize>> = Vec::new();
    for i in 0..n {
        match index.entry(key_at(i)) {
            Entry::Occupied(e) => buckets[*e.get()].push(i),
            Entry::Vacant(e) => {
                e.insert(buckets.len());
                buckets.push(vec![i]);
            }
        }
    }
    buckets
}

fn is_nan_cell(v: &FrameCell) -> bool {
    matches!(v, FrameCell::Num(n) if n.is_nan())
}

// ─── Sort / distinct / head / sample ────────────────────────────────────────────

enum SortKey {
    N(f64),
    S(Rc<str>),
}

fn sorted_index_order<'a>(
    len: usize,
    cell_at: impl Fn(usize) -> &'a FrameCell,
    ty: FrameColType,
    dir: SortDir,
) -> Vec<usize> {
    let mut keys: Vec<Option<SortKey>> = Vec::with_capacity(len);
    let mut heads: Vec<usize> = Vec::new();
    let mut tails: Vec<usize> = Vec::new();
    for i in 0..len {
        let v = cell_at(i);
        if v.is_null() || v.is_err() || is_nan_cell(v) {
            tails.push(i);
            keys.push(None);
            continue;
        }
        keys.push(Some(match ty {
            FrameColType::String => SortKey::S(match v {
                FrameCell::Str(s) => s.clone(),
                other => Rc::from(js_string(other).as_ref()),
            }),
            FrameColType::Logical => SortKey::N(if truthy(v) { 1.0 } else { 0.0 }),
            _ => SortKey::N(to_number(v)),
        }));
        heads.push(i);
    }
    let desc = dir == SortDir::Desc;
    // NaN is a tail, so the keys left are totally ordered. Sorting (key, row) pairs with the row breaking ties is the
    // stable sort's order, and the pairs sit together in memory where an index sort chases each key.
    let mut out: Vec<usize> = if ty == FrameColType::String {
        let mut pairs: Vec<(&str, usize)> = heads
            .iter()
            .map(|&i| match &keys[i] {
                Some(SortKey::S(s)) => (s.as_ref(), i),
                _ => ("", i),
            })
            .collect();
        pairs.sort_unstable_by(|a, b| {
            let c = compare_text(a.0, b.0);
            (if desc { c.reverse() } else { c }).then(a.1.cmp(&b.1))
        });
        pairs.into_iter().map(|(_, i)| i).collect()
    } else {
        let mut pairs: Vec<(u64, usize)> = heads
            .iter()
            .map(|&i| {
                let n = match &keys[i] {
                    Some(SortKey::N(n)) => *n,
                    _ => 0.0,
                };
                let k = ordered_bits(n);
                (if desc { !k } else { k }, i)
            })
            .collect();
        sort_by_bits(&mut pairs, |p| p.0);
        pairs.into_iter().map(|(_, i)| i).collect()
    };
    out.extend(tails);
    out
}

pub fn sort_by_column(f: &FrameValue, by: &str, dir: SortDir) -> Res<FrameValue> {
    let col = require_column(f, by)?;
    Ok(reorder_rows(f, &sorted_index_order(frame_row_count(f), |i| col.cell_at(i), col.ty, dir)))
}

fn distinct_index_order(len: usize, cols: &[&FrameColumn]) -> Vec<usize> {
    fn keep_first<K: Hash + Eq>(len: usize, key_at: impl Fn(usize) -> K) -> Vec<usize> {
        let mut seen: FxHashSet<K> = FxHashSet::default();
        (0..len).filter(|&i| seen.insert(key_at(i))).collect()
    }
    match cols {
        [c] => keep_first(len, |i| cell_key(c.cell_at(i))),
        _ => keep_first(len, |i| cols.iter().map(|c| cell_key(c.cell_at(i))).collect::<Vec<_>>()),
    }
}

pub fn distinct_rows(f: &FrameValue, columns: Option<&[String]>) -> Res<FrameValue> {
    let cols: Vec<&FrameColumn> = match columns {
        Some(names) => names.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?,
        None => f.columns.iter().collect(),
    };
    Ok(reorder_rows(f, &distinct_index_order(frame_row_count(f), &cols)))
}

pub fn head_rows(f: &FrameValue, n: f64) -> FrameValue {
    let take = trunc_count(n).min(frame_row_count(f));
    reorder_rows(f, &(0..take).collect::<Vec<_>>())
}

/// `None` when the frame comes back as itself (`total <= n || n <= 0`).
pub fn sample_frame(f: &FrameValue, n: usize) -> Option<FrameValue> {
    let total = frame_row_count(f);
    if total <= n || n == 0 {
        return None;
    }
    let stride = total as f64 / n as f64;
    let idx: Vec<usize> = Vec::from_fn(n, |i| ((i as f64 * stride).floor() as usize).min(total - 1));
    Some(reorder_rows(f, &idx))
}

// ─── Filter ─────────────────────────────────────────────────────────────────────

/// A value as text for a plan that takes its value as text (a lookup, a find, a list test): a date as its day's
/// exact number, which a Date column reads back as that day; an error as its code ([[D114]] dateIsAKind).
pub fn plan_text(v: &crate::excel_functions::V) -> String {
    use crate::excel_functions::V;
    match v {
        V::Date(n) => crate::jsnum::number_to_string(*n),
        V::Err(e) => e.code.to_string(),
        v => crate::excel_functions::value_text(v),
    }
}

/// A filter's value as the test reads it: a date its day, as a Date column packs its cells ([[D114]] dateIsAKind);
/// an error its code, which a text test reads.
pub fn filter_cell(v: &crate::excel_functions::V) -> FrameCell {
    match v {
        crate::excel_functions::V::Err(e) => FrameCell::str(e.code.as_str()),
        v => FrameCell::of_scalar(v).unwrap_or_else(|| FrameCell::str(&crate::excel_functions::value_text(v))),
    }
}

fn filter_value_to_number(value: &FrameCell, ty: FrameColType) -> Res<Option<f64>> {
    if ty == FrameColType::Logical {
        let b = logical_or_type_error(value, "Filter")?;
        return Ok(b.map(|b| if b { 1.0 } else { 0.0 }));
    }
    // A Date column reads a typed value as a date.
    if let (FrameColType::Date, FrameCell::Str(s)) = (ty, value) {
        return Ok(match crate::excel_criteria::parse_date(s) {
            crate::excel_criteria::DateReading::Serial(d) if d.is_finite() => Some(d),
            crate::excel_criteria::DateReading::Ambiguous(e) => return Err(e),
            _ => None,
        });
    }
    Ok(match value {
        FrameCell::Num(n) => n.is_finite().then_some(*n),
        FrameCell::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        FrameCell::Str(s) => {
            let n = decimal_from_text(s);
            n.is_finite().then_some(n)
        }
        _ => None,
    })
}

impl FilterOp {
    /// The tests that read a cell as text, by the name the filter's menu shows.
    pub fn text_label(self) -> Option<&'static str> {
        match self {
            FilterOp::Contains => Some("Contains"),
            FilterOp::StartsWith => Some("Starts with"),
            FilterOp::EndsWith => Some("Ends with"),
            _ => None,
        }
    }

    /// The tests that read no value (`VALUELESS_FILTER_OPS`).
    pub fn is_valueless(self) -> bool {
        matches!(
            self,
            FilterOp::IsBlank | FilterOp::NotBlank | FilterOp::IsError | FilterOp::NotError | FilterOp::ListEmpty
        )
    }
}

pub fn require_text_column(op: FilterOp, ty: FrameColType, column: &str) -> Res<()> {
    let Some(label) = op.text_label() else { return Ok(()) };
    if ty == FrameColType::String {
        return Ok(());
    }
    Err(sol_error(
        ErrorCode::Type,
        format!(
            "{label} needs text, but \"{column}\" is a {} column. Convert it first with a Computed Column like TEXT(@{column}, \"@\") or Cast to Text",
            ty.as_str()
        ),
    ))
}

/// A comparison's verdict; the tests that aren't comparisons keep nothing.
fn compare_op(op: FilterOp, x: f64, y: f64) -> bool {
    match op {
        FilterOp::Gt => x > y,
        FilterOp::Gte => x >= y,
        FilterOp::Lt => x < y,
        FilterOp::Lte => x <= y,
        FilterOp::Eq => x == y,
        FilterOp::Neq => x != y,
        _ => false,
    }
}

fn ordering_num(o: Ordering) -> f64 {
    match o {
        Ordering::Less => -1.0,
        Ordering::Equal => 0.0,
        Ordering::Greater => 1.0,
    }
}

type Pred<'a> = Box<dyn FnMut(&FrameCell) -> Res<bool> + 'a>;

/// Hoists the per-condition work (case folding, parsing the value) out of the row loop.
pub fn compile_filter<'a>(op: FilterOp, value: &'a FrameCell, ty: FrameColType, match_case: bool) -> Res<Pred<'a>> {
    match op {
        FilterOp::ListContains | FilterOp::ListContainsAny | FilterOp::ListContainsAll | FilterOp::ListEmpty => {
            return Ok(Box::new(|_| Ok(false)));
        }
        FilterOp::IsError => return Ok(Box::new(|c| Ok(c.is_err()))),
        FilterOp::NotError => return Ok(Box::new(|c| Ok(!c.is_err()))),
        FilterOp::IsBlank => return Ok(Box::new(|c| Ok(c.is_null()))),
        FilterOp::NotBlank => return Ok(Box::new(|c| Ok(!c.is_null()))),
        _ => {}
    }
    if value.is_null() {
        return Ok(Box::new(|_| Ok(false)));
    }
    // A wired error is the filter's answer, as an error argument is a formula's ([[C24]] arraySemantics).
    if let FrameCell::Err(e) = value {
        return Err(e.as_ref().clone());
    }
    let fold = move |s: &'_ str| -> String {
        if match_case {
            s.to_string()
        } else {
            lower_text(s).into_owned()
        }
    };
    let absent = |c: &FrameCell| c.is_null() || c.is_err();
    if let Some(label) = op.text_label() {
        let needle = fold(&js_string(value));
        let ascii_fold = !match_case && needle.is_ascii();
        return Ok(Box::new(move |c| {
            if absent(c) {
                return Ok(false);
            }
            // A text test reads text only; a number or logical in a text column is refused, never read as its
            // digits ([[C10]] socketLattice).
            if !matches!(c, FrameCell::Str(_)) {
                let kind = if matches!(c, FrameCell::Bool(_)) { "true/false value" } else { "number" };
                return Err(sol_error(
                    ErrorCode::Type,
                    format!("{label} reads text, and a cell holds a {kind}. Cast the column to Text first"),
                ));
            }
            let raw = js_string(c);
            if ascii_fold && raw.is_ascii() {
                let (h, n) = (raw.as_bytes(), needle.as_bytes());
                return Ok(match op {
                    FilterOp::Contains => n.is_empty() || h.windows(n.len()).any(|w| w.eq_ignore_ascii_case(n)),
                    FilterOp::StartsWith => h.len() >= n.len() && h[..n.len()].eq_ignore_ascii_case(n),
                    _ => h.len() >= n.len() && h[h.len() - n.len()..].eq_ignore_ascii_case(n),
                });
            }
            let hay: Cow<str> = if match_case { raw } else { Cow::Owned(lower_text(&raw).into_owned()) };
            Ok(match op {
                FilterOp::Contains => hay.contains(needle.as_str()),
                FilterOp::StartsWith => hay.starts_with(needle.as_str()),
                _ => hay.ends_with(needle.as_str()),
            })
        }));
    }
    if ty == FrameColType::String {
        let target = js_string(value).into_owned();
        let folded = fold(&target);
        let same = move |c: &FrameCell| -> bool {
            let raw = js_string(c);
            if match_case {
                raw == folded.as_str()
            } else if raw.is_ascii() && folded.is_ascii() {
                raw.as_bytes().eq_ignore_ascii_case(folded.as_bytes())
            } else {
                lower_text(&raw) == folded.as_str()
            }
        };
        return Ok(match op {
            FilterOp::Eq => Box::new(move |c| Ok(!absent(c) && same(c))),
            FilterOp::Neq => Box::new(move |c| Ok(!absent(c) && !same(c))),
            _ => Box::new(move |c| {
                Ok(!absent(c) && compare_op(op, ordering_num(compare_strings(&js_string(c), &target)), 0.0))
            }),
        });
    }
    // Read before any row: a value the column can't compare with is the filter's error, rows or none.
    let Some(y) = filter_value_to_number(value, ty)? else { return Ok(Box::new(|_| Ok(false))) };
    Ok(Box::new(move |c| {
        if absent(c) || (ty == FrameColType::Logical && !matches!(c, FrameCell::Bool(_))) {
            return Ok(false);
        }
        let x = if ty == FrameColType::Logical {
            if truthy(c) {
                1.0
            } else {
                0.0
            }
        } else {
            to_number(c)
        };
        Ok(compare_op(op, x, y))
    }))
}

pub fn filter_rows(f: &FrameValue, column: &str, op: FilterOp, value: &FrameCell, match_case: bool) -> Res<FrameValue> {
    let col = require_column(f, column)?;
    require_text_column(op, col.ty, column)?;
    let mut pass = compile_filter(op, value, col.ty, match_case)?;
    let mut keep = Vec::new();
    for i in 0..frame_row_count(f) {
        if pass(col.cell_at(i))? {
            keep.push(i);
        }
    }
    Ok(reorder_rows(f, &keep))
}

pub fn filter_rows_multi(
    f: &FrameValue,
    combine: FilterCombine,
    conditions: &[FilterCond],
    complement: bool,
) -> Res<FrameValue> {
    if conditions.is_empty() {
        return Ok(if complement { reorder_rows(f, &[]) } else { f.clone() });
    }
    let cols: Vec<&FrameColumn> = conditions.iter().map(|c| require_column(f, &c.column)).collect::<Res<_>>()?;
    for (j, c) in conditions.iter().enumerate() {
        require_text_column(c.op, cols[j].ty, &c.column)?;
    }
    let mut preds: Vec<Pred> = conditions
        .iter()
        .enumerate()
        .map(|(j, c)| compile_filter(c.op, &c.value, cols[j].ty, c.match_case.unwrap_or(false)))
        .collect::<Res<_>>()?;
    let mut keep = Vec::new();
    for i in 0..frame_row_count(f) {
        let mut kept = combine == FilterCombine::And;
        for (j, pred) in preds.iter_mut().enumerate() {
            if pred(cols[j].cell_at(i))? != kept {
                kept.toggle();
                break;
            }
        }
        if kept != complement {
            keep.push(i);
        }
    }
    Ok(reorder_rows(f, &keep))
}

// ─── Aggregates ─────────────────────────────────────────────────────────────────

fn mode_of(nums: &[f64]) -> f64 {
    let mut counts: FxHashMap<u64, usize> = FxHashMap::default();
    let mut best = nums[0];
    let mut best_count = 0;
    for &v in nums {
        let key = if v == 0.0 { 0f64.to_bits() } else { v.to_bits() };
        let c = counts.entry(key).or_insert(0);
        *c += 1;
        if *c > best_count {
            best_count = *c;
            best = v;
        }
    }
    best
}

fn sum_of(nums: &[f64]) -> f64 {
    crate::exact_sum::exact_sum(nums)
}

fn variance_of(nums: &[f64], sample: bool) -> Option<f64> {
    let n = nums.len();
    if sample && n < 2 {
        return None;
    }
    let mean = sum_of(nums) / n as f64;
    let ss = crate::excel_functions::ssd(nums, mean);
    Some(ss / (if sample { n - 1 } else { n }) as f64)
}

pub fn aggregate_group(values: &[FrameCell], op: AggOp, ty: Option<FrameColType>) -> FrameCell {
    if op == AggOp::Count {
        return FrameCell::Num(values.iter().filter(|v| !v.is_null()).count() as f64);
    }
    if matches!(op, AggOp::PercentOf | AggOp::Each) {
        return FrameCell::Null;
    }
    if op == AggOp::TextJoin {
        return text_joined(values, ty.unwrap_or(FrameColType::String));
    }
    if ty == Some(FrameColType::String) && matches!(op, AggOp::Min | AggOp::Max) {
        return text_extreme(values, op);
    }
    let as_nums: Vec<FrameCell> = values
        .iter()
        .map(|v| match v {
            FrameCell::Bool(b) => FrameCell::Num(if *b { 1.0 } else { 0.0 }),
            other => other.clone(),
        })
        .collect();
    let nums = match for_aggregate(&as_nums) {
        AggregatePrep::Error(e) => return e,
        AggregatePrep::Nums(n) => n,
    };
    if let Some(e) = text_refused(values, op) {
        return e;
    }
    if nums.is_empty() {
        return match op {
            AggOp::Sum => FrameCell::Num(0.0),
            AggOp::Product => FrameCell::Num(1.0),
            _ => FrameCell::Null,
        };
    }
    if nums.iter().any(|n| n.is_nan()) {
        return guard_finite(f64::NAN, &nums);
    }
    guard_agg(raw_aggregate(&nums, op), &nums)
}

/// Text among a group's cells, which hold no error, answers what the op's formula answers for it ([[C17]] shareImpl,
/// [[D109]] aggregatesRefuseText): `SUM(cells)`'s error. MODE leaves text out, as MODE.SNGL does.
fn text_refused(values: &[FrameCell], op: AggOp) -> Option<FrameCell> {
    let name = match op {
        AggOp::Sum => "SUM",
        AggOp::Avg => "AVERAGE",
        AggOp::Min => "MIN",
        AggOp::Max => "MAX",
        AggOp::Product => "PRODUCT",
        AggOp::Median => "MEDIAN",
        AggOp::Stdev => "STDEV.S",
        AggOp::StdevP => "STDEV.P",
        AggOp::Var => "VAR.S",
        AggOp::VarP => "VAR.P",
        AggOp::Mode | AggOp::Count | AggOp::TextJoin | AggOp::Each | AggOp::PercentOf => return None,
    };
    if !values.iter().any(|v| matches!(v, FrameCell::Str(s) if !s.is_empty())) {
        return None;
    }
    let cells = crate::excel_functions::V::List(Rc::new(values.iter().map(crate::excel_formula::cell_to_v).collect()));
    match crate::excel_functions::text_refusal(name, &[cells])? {
        crate::excel_functions::V::Err(e) => Some(FrameCell::Err(e)),
        _ => None,
    }
}

/// `TEXTJOIN(", ", TRUE, cells)`: a group's values in row order as one text, blanks left out.
fn text_joined(values: &[FrameCell], ty: FrameColType) -> FrameCell {
    let mut texts: Vec<String> = Vec::with_capacity(values.len());
    for v in values {
        if v.is_err() {
            return v.clone();
        }
        if !v.is_null() {
            texts.push(format_frame_cell(ty, v));
        }
    }
    texts.retain(|t| !t.is_empty());
    if texts.is_empty() {
        FrameCell::Null
    } else {
        FrameCell::str(&texts.join(", "))
    }
}

// [[C24]] arraySemantics: code-unit order ([[C59]] byteStringOrder), blanks and "" skipped.
fn text_extreme(values: &[FrameCell], op: AggOp) -> FrameCell {
    let mut best: Option<String> = None;
    for v in values {
        if v.is_err() {
            return v.clone();
        }
        if v.is_null() {
            continue;
        }
        let t = js_string(v);
        if t.is_empty() {
            continue;
        }
        let better = match &best {
            None => true,
            Some(b) => {
                let c = compare_strings(&t, b);
                if op == AggOp::Min {
                    c == Ordering::Less
                } else {
                    c == Ordering::Greater
                }
            }
        };
        if better {
            best = Some(t.into_owned());
        }
    }
    best.map_or(FrameCell::Null, |b| FrameCell::str(&b))
}

fn guard_agg(r: Option<f64>, inputs: &[f64]) -> FrameCell {
    match r {
        Some(r) => guard_finite(r, inputs),
        None => FrameCell::Null,
    }
}

/// The aggregate over non-empty numbers; `None` is the null an undefined variance answers (and count, text join and percent-of,
/// which `aggregate_group` answers before).
fn raw_aggregate(nums: &[f64], op: AggOp) -> Option<f64> {
    match op {
        AggOp::Sum => Some(sum_of(nums)),
        AggOp::Avg => Some(sum_of(nums) / nums.len() as f64),
        AggOp::Min => Some(nums[1..].iter().fold(nums[0], |a, &b| if b < a { b } else { a })),
        AggOp::Max => Some(nums[1..].iter().fold(nums[0], |a, &b| if b > a { b } else { a })),
        AggOp::Product => Some(crate::excel_functions::product_of(nums)),
        AggOp::Median => {
            let mut s = nums.to_vec();
            sort_numbers(&mut s);
            let m = s.len() >> 1;
            Some(if s.len() % 2 == 1 { s[m] } else { (s[m - 1] + s[m]) / 2.0 })
        }
        AggOp::Mode => Some(mode_of(nums)),
        AggOp::Stdev => variance_of(nums, true).map(f64::sqrt),
        AggOp::StdevP => variance_of(nums, false).map(f64::sqrt),
        AggOp::Var => variance_of(nums, true),
        AggOp::VarP => variance_of(nums, false),
        AggOp::Count | AggOp::TextJoin | AggOp::Each | AggOp::PercentOf => None,
    }
}

// ─── Units through an aggregate ([[C25]] firstClassUnits) ───
// As in a formula: a spread keeps a linear unit and a variance squares it, in base SI as VAR's is. Readings on an
// offset scale (°C, °F) have no sum, product or share (#UNIT!); a spread is a delta in kelvin (var a squared one); the
// averages and picks stay readings.

fn agg_readings_refused(op: AggOp) -> Option<&'static str> {
    match op {
        AggOp::Sum => Some(READINGS_ADD),
        AggOp::Product | AggOp::PercentOf => Some(READINGS_SCALE),
        _ => None,
    }
}

fn agg_readings_delta(op: AggOp) -> Option<u8> {
    match op {
        AggOp::Stdev | AggOp::StdevP => Some(1),
        AggOp::Var | AggOp::VarP => Some(2),
        _ => None,
    }
}

pub(crate) enum ReadingPlan {
    Identity,
    Scale(f64),
    Refuse(Rc<SolError>),
}

impl ReadingPlan {
    pub(crate) fn cell(&self, v: FrameCell) -> FrameCell {
        match self {
            ReadingPlan::Identity => v,
            ReadingPlan::Scale(k) => match v {
                FrameCell::Num(n) if n.is_finite() => FrameCell::Num(n * k),
                other => other,
            },
            ReadingPlan::Refuse(e) => FrameCell::Err(e.clone()),
        }
    }
}

fn reading_plan(unit: Option<&ColumnUnit>, refused: Option<&str>, delta: Option<u8>) -> ReadingPlan {
    match unit.and_then(ColumnUnit::reading_scale) {
        None => {
            if delta != Some(2) {
                return ReadingPlan::Identity;
            }
            let s = unit.and_then(ColumnUnit::linear_scale).unwrap_or(1.0);
            let k = s * s;
            if k == 1.0 {
                ReadingPlan::Identity
            } else {
                ReadingPlan::Scale(k)
            }
        }
        Some(scale) => {
            if let Some(r) = refused {
                return ReadingPlan::Refuse(Rc::new(crate::unit_value::point_error(r)));
            }
            match delta {
                None => ReadingPlan::Identity,
                Some(2) => ReadingPlan::Scale(scale * scale),
                Some(_) => ReadingPlan::Scale(scale),
            }
        }
    }
}

/// How an aggregate's cells answer over a column in `unit`, of type `ty`.
pub(crate) fn agg_unit_plan(op: AggOp, unit: Option<&ColumnUnit>, ty: Option<FrameColType>) -> ReadingPlan {
    dates_plan(ty, agg_readings_refused(op))
        .unwrap_or_else(|| reading_plan(unit, agg_readings_refused(op), agg_readings_delta(op)))
}

/// A date is a point in time, like a reading on an offset scale: what refuses a reading (a sum, a product, a share)
/// refuses dates, `#TYPE!`, rather than add their serials ([[C137]] datesNeverSerials).
fn dates_plan(ty: Option<FrameColType>, refused: Option<&str>) -> Option<ReadingPlan> {
    (ty == Some(FrameColType::Date) && refused.is_some()).then(|| {
        ReadingPlan::Refuse(Rc::new(sol_error(
            ErrorCode::Point,
            "Dates don't add up or scale. Average them, or subtract two for the days between",
        )))
    })
}

/// The unit an aggregate's or a window's column takes over a column in `unit`.
fn plan_unit(unit: Option<&Rc<ColumnUnit>>, refused: bool, delta: Option<u8>, keeps: bool) -> Option<Rc<ColumnUnit>> {
    let u = unit?;
    let kept = (keeps || delta == Some(1)).then(|| u.clone());
    let power = |k: u8| Some(Rc::new(ColumnUnit { dim: dim_pow(&u.dim, f64::from(k)), display: None }));
    if u.reading_scale().is_none() {
        return if delta == Some(2) { power(2) } else { kept };
    }
    if refused {
        return None;
    }
    match delta {
        None => kept,
        Some(d) => power(d),
    }
}

/// The unit an aggregate's column takes over a column in `unit`.
pub(crate) fn agg_unit(op: AggOp, unit: Option<&Rc<ColumnUnit>>) -> Option<Rc<ColumnUnit>> {
    let keeps =
        matches!(op, AggOp::Sum | AggOp::Avg | AggOp::Min | AggOp::Max | AggOp::Median | AggOp::Mode | AggOp::Each);
    plan_unit(unit, agg_readings_refused(op).is_some(), agg_readings_delta(op), keeps)
}

pub fn group_by_frame(f: &FrameValue, keys: &[String], aggs: &[AggSpec]) -> Res<FrameValue> {
    let key_cols: Vec<&FrameColumn> = keys.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?;
    let agg_cols: Vec<(&AggSpec, &FrameColumn)> =
        aggs.iter().map(|a| require_column(f, &a.column).map(|c| (a, c))).collect::<Res<_>>()?;
    let buckets = buckets_of(frame_row_count(f), &key_cols);
    let mut out: Vec<FrameColumn> = key_cols
        .iter()
        .map(|c| {
            FrameColumn::new(c.name.clone(), c.ty, buckets.iter().map(|rows| c.cell_at(rows[0]).clone()).collect())
                .with_unit(c.unit.clone())
        })
        .collect();
    for (spec, col) in agg_cols {
        let op = known_agg(&spec.op)?;
        let preserves = matches!(op, AggOp::Min | AggOp::Max);
        let plan = agg_unit_plan(op, col.unit.as_deref(), Some(col.ty));
        let mut values = Vec::with_capacity(buckets.len());
        for rows in &buckets {
            let cells: Vec<FrameCell> = rows.iter().map(|&i| col.cell_at(i).clone()).collect();
            values.push(plan.cell(aggregate_group(&cells, op, Some(col.ty))));
        }
        if preserves && col.ty == FrameColType::Logical {
            values = values
                .into_iter()
                .map(|v| if let FrameCell::Num(n) = v { FrameCell::Bool(n != 0.0) } else { v })
                .collect();
        }
        out.push(
            FrameColumn::new(
                spec.as_.clone(),
                if op == AggOp::TextJoin {
                    FrameColType::String
                } else if preserves || (col.ty == FrameColType::Date && op.keeps_dates()) {
                    col.ty
                } else {
                    FrameColType::Number
                },
                values,
            )
            .with_unit(agg_unit(op, col.unit.as_ref())),
        );
    }
    let names: Vec<String> = out.iter().map(|c| c.name.clone()).collect();
    let unique = make_headers(&names, out.len());
    for (c, name) in out.iter_mut().zip(unique) {
        c.name = name;
    }
    Ok(frame(out))
}

// ─── Columns ────────────────────────────────────────────────────────────────────

pub fn select_columns(f: &FrameValue, names: &[String]) -> Res<FrameValue> {
    let mut seen = HashSet::new();
    let wanted: Vec<&String> = names.iter().filter(|n| seen.insert(n.as_str())).collect();
    Ok(frame(wanted.into_iter().map(|n| require_column(f, n).cloned()).collect::<Res<_>>()?))
}

pub fn drop_columns(f: &FrameValue, names: &[String]) -> FrameValue {
    let remove: HashSet<&str> = names.iter().map(String::as_str).collect();
    frame(f.columns.iter().filter(|c| !remove.contains(c.name.as_str())).cloned().collect())
}

pub fn rename_columns(f: &FrameValue, map: &HashMap<String, String>) -> FrameValue {
    let proposed: Vec<String> =
        f.columns.iter().map(|c| map.get(&c.name).cloned().unwrap_or_else(|| c.name.clone())).collect();
    let unique = make_headers(&proposed, proposed.len());
    frame(f.columns.iter().zip(unique).map(|(c, name)| FrameColumn { name, ..c.clone() }).collect())
}

// ─── Join ───────────────────────────────────────────────────────────────────────

#[derive(Deserialize, Clone, Debug)]
pub struct JoinOpts {
    /// The key columns, each left one matched to the right one in its place; both empty match whole rows.
    #[serde(rename = "leftKeys", default)]
    pub left_keys: Vec<String>,
    #[serde(rename = "rightKeys", default)]
    pub right_keys: Vec<String>,
    pub how: Wire<JoinHow>,
    #[serde(rename = "asofDirection", default)]
    pub asof_direction: Option<AsofDirection>,
    #[serde(rename = "asofTolerance", default)]
    pub asof_tolerance: Option<f64>,
}

/// The scale and offset that read a right join key in the left key's unit; `None` where none is needed. Keys of
/// different dimensions, or money in different currencies, never match: #UNIT!.
fn join_key_transform(left: &FrameColumn, right: &FrameColumn) -> Res<Option<(f64, f64)>> {
    let (Some(lu), Some(ru)) = (left.unit.as_deref(), right.unit.as_deref()) else { return Ok(None) };
    if same_column_unit(Some(lu), Some(ru)) {
        return Ok(None);
    }
    let is_currency = |u: &ColumnUnit| dim_equal(&u.dim, &[("currency".to_string(), 1.0)].into());
    let display = |u: &ColumnUnit| u.display.clone().unwrap_or_default();
    if !dim_equal(&lu.dim, &ru.dim) || (is_currency(lu) && display(lu) != display(ru)) {
        let name = |u: &ColumnUnit| u.display.clone().unwrap_or_else(|| format_dim(&u.dim));
        return Err(sol_error(
            ErrorCode::Unit,
            format!("Join keys measure different things ({} and {}). Convert one key first", name(lu), name(ru)),
        ));
    }
    let affine = |u: &ColumnUnit| {
        let x = u.display.as_deref().and_then(fc_unit_to_unit);
        (x.as_ref().map_or(1.0, |x| x.scale), x.and_then(|x| x.offset).unwrap_or(0.0))
    };
    let ((la, lb), (ra, rb)) = (affine(lu), affine(ru));
    Ok(Some((ra / la, (rb - lb) / la)))
}

/// A right key read in the left key's unit, rounded at the 15th significant digit of the larger term.
fn convert_key(v: f64, scale: f64, offset: f64) -> f64 {
    round_at_larger_term(v * scale + offset, (v * scale).abs().max(offset.abs()))
}

pub(crate) fn unmatchable_key(cell: &FrameCell) -> bool {
    match cell {
        FrameCell::Null | FrameCell::Err(_) => true,
        FrameCell::Num(n) => !n.is_finite(),
        _ => false,
    }
}

/// Each row's join key over one key column: `None` for a key that never matches (blank, error, non-finite).
fn column_keys(col: &FrameColumn, n: usize) -> Vec<Option<CellKey<'_>>> {
    (0..n).map(|i| col.cell_at(i)).map(|c| (!unmatchable_key(c)).then(|| cell_key(c))).collect()
}

/// Each row's join key over several key columns: `None` where any of them never matches.
fn joined_keys<'a>(cols: &[&'a FrameColumn], n: usize) -> Vec<Option<Vec<CellKey<'a>>>> {
    (0..n)
        .map(|i| cols.iter().map(|c| c.cell_at(i)).map(|c| (!unmatchable_key(c)).then(|| cell_key(c))).collect())
        .collect()
}

/// Each row's identity over several columns, every cell by `cell_key` as Distinct reads it: a blank matches a blank
/// and an error the same error, so a row is always found in a copy of its own frame.
fn row_keys<'a>(cols: &[&'a FrameColumn], n: usize) -> Vec<Option<Vec<CellKey<'a>>>> {
    (0..n).map(|i| Some(cols.iter().map(|c| cell_key(c.cell_at(i))).collect())).collect()
}

fn key_index<K: std::hash::Hash + Eq>(keys: &[Option<K>]) -> FxHashMap<&K, Vec<usize>> {
    let mut idx: FxHashMap<&K, Vec<usize>> = FxHashMap::default();
    for (i, k) in keys.iter().enumerate() {
        if let Some(k) = k {
            idx.entry(k).or_default().push(i);
        }
    }
    idx
}

/// The left rows a semi join keeps (those with a match) or an anti join keeps (those without), in order.
fn semi_rows<K: std::hash::Hash + Eq>(semi: bool, lkeys: &[Option<K>], rkeys: &[Option<K>]) -> Vec<usize> {
    let r_idx = key_index(rkeys);
    (0..lkeys.len()).filter(|&i| lkeys[i].as_ref().is_some_and(|k| r_idx.contains_key(k)) == semi).collect()
}

/// The row pairs of an inner, left, right or outer join (the table in the spec's `join`).
fn equality_pairs<K: std::hash::Hash + Eq>(how: JoinHow, lkeys: &[Option<K>], rkeys: &[Option<K>]) -> Vec<Pair> {
    let mut pairs: Vec<Pair> = Vec::new();
    if how == JoinHow::Right {
        let l_idx = key_index(lkeys);
        for (j, k) in rkeys.iter().enumerate() {
            match k.as_ref().and_then(|k| l_idx.get(k)) {
                Some(ms) => pairs.extend(ms.iter().map(|&i| (Some(i), Some(j)))),
                None => pairs.push((None, Some(j))),
            }
        }
        return pairs;
    }
    let r_idx = key_index(rkeys);
    let mut matched_right = vec![false; rkeys.len()];
    let keeps_left = matches!(how, JoinHow::Left | JoinHow::Outer);
    for (i, k) in lkeys.iter().enumerate() {
        match k.as_ref().and_then(|k| r_idx.get(k)) {
            Some(ms) => {
                for &j in ms {
                    pairs.push((Some(i), Some(j)));
                    matched_right[j] = true;
                }
            }
            None if keeps_left => pairs.push((Some(i), None)),
            None => {}
        }
    }
    if how == JoinHow::Outer {
        pairs.extend((0..rkeys.len()).filter(|&j| !matched_right[j]).map(|j| (None, Some(j))));
    }
    pairs
}

/// The right key read in the left key's unit when the two differ (`join_key_transform`); `None` when it reads as is.
fn right_key_in_left_unit(lk: &FrameColumn, rk: &FrameColumn) -> Res<Option<FrameColumn>> {
    match join_key_transform(lk, rk)? {
        Some((scale, offset)) if (scale != 1.0 || offset != 0.0) && rk.ty == FrameColType::Number => {
            let values =
                rk.values
                    .iter()
                    .map(|v| {
                        if let FrameCell::Num(n) = v {
                            FrameCell::Num(convert_key(*n, scale, offset))
                        } else {
                            v.clone()
                        }
                    })
                    .collect();
            Ok(Some(FrameColumn::new(rk.name.clone(), rk.ty, values).with_unit(lk.unit.clone())))
        }
        _ => Ok(None),
    }
}

/// `right` with each named column replaced by its converted copy.
fn with_columns_replaced(right: &FrameValue, replaced: Vec<FrameColumn>) -> FrameValue {
    frame(right.columns.iter().map(|c| replaced.iter().find(|r| r.name == c.name).unwrap_or(c).clone()).collect())
}

type Pair = (Option<usize>, Option<usize>);

/// Every left column, then every right column but the keys; each key appears once, under the left name, filled from
/// whichever side has the row. `keys` pairs a left column with the right column it matched on.
fn assemble_join_output(
    left: &FrameValue,
    right: &FrameValue,
    keys: &[(&str, &str)],
    pairs: &[Pair],
) -> Res<FrameValue> {
    let right_key_of = |left_name: &str| keys.iter().find(|(l, _)| *l == left_name).map(|(_, r)| *r);
    let right_keys: Vec<&FrameColumn> = keys.iter().map(|(_, r)| require_column(right, r)).collect::<Res<_>>()?;
    let right_non_key: Vec<&FrameColumn> =
        right.columns.iter().filter(|c| !keys.iter().any(|(_, r)| *r == c.name)).collect();
    let all_names: Vec<String> =
        left.columns.iter().chain(right_non_key.iter().copied()).map(|c| c.name.clone()).collect();
    let names = make_headers(&all_names, all_names.len());
    let mut out = Vec::with_capacity(names.len());
    for (ci, c) in left.columns.iter().enumerate() {
        let rk = right_key_of(&c.name).and_then(|r| right_keys.iter().find(|k| k.name == r).copied());
        let values = pairs
            .iter()
            .map(|&(l, r)| match (l, r, rk) {
                (Some(l), _, _) => c.cell_at(l).clone(),
                (None, Some(r), Some(rk)) => rk.cell_at(r).clone(),
                _ => FrameCell::Null,
            })
            .collect();
        out.push(FrameColumn { name: names[ci].clone(), ..c.with_values(values) });
    }
    for (ri, c) in right_non_key.iter().enumerate() {
        let values = pairs.iter().map(|&(_, r)| r.map_or(FrameCell::Null, |r| c.cell_at(r).clone())).collect();
        out.push(FrameColumn { name: names[left.columns.len() + ri].clone(), ..c.with_values(values) });
    }
    Ok(frame(out))
}

fn is_orderable_key(ty: FrameColType) -> bool {
    ty == FrameColType::Number || ty == FrameColType::Date
}

#[derive(Clone)]
struct Keyed {
    key: f64,
    idx: usize,
}

fn asof_nearest(sorted_right: &[Keyed], key: f64, direction: AsofDirection, tolerance: Option<f64>) -> Option<usize> {
    let n = sorted_right.len();
    if n == 0 {
        return None;
    }
    let backward = sorted_right.partition_point(|k| k.key <= key).checked_sub(1);
    let lo2 = sorted_right.partition_point(|k| k.key < key);
    let forward = (lo2 < n).then_some(lo2);
    let pick = match direction {
        AsofDirection::Backward => backward,
        AsofDirection::Forward => forward,
        AsofDirection::Nearest => match (backward, forward) {
            (None, f) => f,
            (b, None) => b,
            (Some(b), Some(f)) => {
                let db = key - sorted_right[b].key;
                let df = sorted_right[f].key - key;
                Some(if df < db { f } else { b })
            }
        },
    }?;
    if let Some(t) = tolerance
        && (sorted_right[pick].key - key).abs() > t
    {
        return None;
    }
    Some(sorted_right[pick].idx)
}

fn asof_key(cell: &FrameCell) -> Option<f64> {
    if cell.is_null() || cell.is_err() {
        return None;
    }
    let n = to_number(cell);
    n.is_finite().then_some(n)
}

/// The as-of join's pairs: the last key column is the nearest one, and the ones before it match exactly.
fn asof_pairs(
    (lcols, ln): (&[&FrameColumn], usize),
    (rcols, rn): (&[&FrameColumn], usize),
    opts: &JoinOpts,
) -> Res<Vec<Pair>> {
    let (Some((lk, lexact)), Some((rk, rexact))) = (lcols.split_last(), rcols.split_last()) else {
        return Err(sol_error(ErrorCode::Value, "An as-of join needs a key column"));
    };
    if !is_orderable_key(lk.ty) || !is_orderable_key(rk.ty) {
        return Err(sol_error(ErrorCode::Value, "As-of join requires a numeric or date key"));
    }
    let (lgroups, rgroups) = (joined_keys(lexact, ln), joined_keys(rexact, rn));
    let mut sorted_right: FxHashMap<&Vec<CellKey<'_>>, Vec<Keyed>> = FxHashMap::default();
    for (j, group) in rgroups.iter().enumerate() {
        if let (Some(group), Some(key)) = (group, asof_key(rk.cell_at(j))) {
            sorted_right.entry(group).or_default().push(Keyed { key, idx: j });
        }
    }
    for rows in sorted_right.values_mut() {
        stable_sort_by(rows, |a, b| a.key.partial_cmp(&b.key).unwrap_or(Ordering::Equal).then(a.idx.cmp(&b.idx)));
    }
    let direction = opts.asof_direction.unwrap_or(AsofDirection::Backward);
    Ok(Vec::from_fn(ln, |i| {
        let rows = lgroups[i].as_ref().and_then(|g| sorted_right.get(g));
        let nearest =
            rows.zip(asof_key(lk.cell_at(i))).and_then(|(r, key)| asof_nearest(r, key, direction, opts.asof_tolerance));
        (Some(i), nearest)
    }))
}

pub fn cross_join_frames(left: &FrameValue, right: &FrameValue) -> FrameValue {
    let ln = frame_row_count(left);
    let rn = frame_row_count(right);
    let all: Vec<String> = left.columns.iter().chain(&right.columns).map(|c| c.name.clone()).collect();
    let names = make_headers(&all, all.len());
    let mut out = Vec::new();
    for (ci, c) in left.columns.iter().enumerate() {
        let mut values = Vec::with_capacity(ln * rn);
        for i in 0..ln {
            for _ in 0..rn {
                values.push(c.cell_at(i).clone());
            }
        }
        out.push(FrameColumn { name: names[ci].clone(), ..c.with_values(values) });
    }
    for (ri, c) in right.columns.iter().enumerate() {
        let mut values = Vec::with_capacity(ln * rn);
        for _ in 0..ln {
            for j in 0..rn {
                values.push(c.cell_at(j).clone());
            }
        }
        out.push(FrameColumn { name: names[left.columns.len() + ri].clone(), ..c.with_values(values) });
    }
    frame(out)
}

/// How one side's rows fared in a join: the rows with no match, and the rows with several, each in the output once per
/// match.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SideMatches {
    pub unmatched: usize,
    pub repeated: usize,
}

impl SideMatches {
    /// Over `rows` rows, given the row each matched pair holds on this side.
    fn of(rows: usize, matched: impl Iterator<Item = usize>) -> Self {
        let mut matches = vec![0u32; rows];
        for i in matched {
            matches[i] += 1;
        }
        SideMatches {
            unmatched: matches.iter().filter(|&&n| n == 0).count(),
            repeated: matches.iter().filter(|&&n| n > 1).count(),
        }
    }
}

/// Both sides' matches, left then right; `None` for a join whose output is one side's own rows (semi, anti) or every
/// pairing (cross).
pub type JoinMatches = Option<(SideMatches, SideMatches)>;

type Joined = Res<(FrameValue, JoinMatches)>;

pub fn join_frames(left: &FrameValue, right: &FrameValue, opts: &JoinOpts) -> Res<FrameValue> {
    join_frames_counted(left, right, opts).map(|(joined, _)| joined)
}

/// `join_frames`, with how many rows matched.
pub fn join_frames_counted(left: &FrameValue, right: &FrameValue, opts: &JoinOpts) -> Joined {
    let how = opts.how.known().map_err(|how| sol_error(ErrorCode::Value, format!("unknown join how \"{how}\"")))?;
    if how == JoinHow::Cross {
        return Ok((cross_join_frames(left, right), None));
    }
    if opts.left_keys.is_empty() && opts.right_keys.is_empty() {
        return join_whole_rows(left, right, how);
    }
    let (nl, nr) = (opts.left_keys.len(), opts.right_keys.len());
    if nl != nr {
        return Err(sol_error(
            ErrorCode::Value,
            format!("Each left key matches the right key in its place, and there are {nl} left and {nr} right"),
        ));
    }
    for (side, names) in [("left", &opts.left_keys), ("right", &opts.right_keys)] {
        if let Some(name) = names.iter().enumerate().find(|(i, n)| names[..*i].contains(n)).map(|(_, n)| n) {
            return Err(sol_error(ErrorCode::Value, format!("\"{name}\" is named twice in the {side} keys")));
        }
    }
    let named: Vec<(&str, &str)> =
        opts.left_keys.iter().map(String::as_str).zip(opts.right_keys.iter().map(String::as_str)).collect();
    let lcols: Vec<&FrameColumn> = named.iter().map(|(l, _)| require_column(left, l)).collect::<Res<_>>()?;
    let mut converted: Vec<FrameColumn> = Vec::new();
    for (lk, (_, r)) in lcols.iter().zip(&named) {
        let rk = require_column(right, r)?;
        if lk.ty != rk.ty {
            return Err(sol_error(
                ErrorCode::Type,
                format!(
                    "Join keys must share a type (\"{}\" is {}, \"{}\" is {})",
                    lk.name,
                    lk.ty.as_str(),
                    rk.name,
                    rk.ty.as_str()
                ),
            ));
        }
        converted.extend(right_key_in_left_unit(lk, rk)?);
    }
    let scaled_right;
    let right = if converted.is_empty() {
        right
    } else {
        scaled_right = with_columns_replaced(right, converted);
        &scaled_right
    };
    let rcols: Vec<&FrameColumn> = named.iter().map(|(_, r)| require_column(right, r)).collect::<Res<_>>()?;
    let (ln, rn) = (frame_row_count(left), frame_row_count(right));
    if how == JoinHow::Asof {
        return joined(left, right, &named, &asof_pairs((&lcols, ln), (&rcols, rn), opts)?);
    }
    // One key needs no list built per row.
    if let ([lk], [rk]) = (lcols.as_slice(), rcols.as_slice()) {
        return equality_join(left, right, how, &named, &column_keys(lk, ln), &column_keys(rk, rn));
    }
    equality_join(left, right, how, &named, &joined_keys(&lcols, ln), &joined_keys(&rcols, rn))
}

/// Every join but the as-of and the cross, once each side's rows have their keys.
fn equality_join<K: std::hash::Hash + Eq>(
    left: &FrameValue,
    right: &FrameValue,
    how: JoinHow,
    named: &[(&str, &str)],
    lkeys: &[Option<K>],
    rkeys: &[Option<K>],
) -> Joined {
    if matches!(how, JoinHow::Semi | JoinHow::Anti) {
        return Ok((reorder_rows(left, &semi_rows(how == JoinHow::Semi, lkeys, rkeys)), None));
    }
    joined(left, right, named, &equality_pairs(how, lkeys, rkeys))
}

/// The output of a join's pairs, and the matches they hold.
fn joined(left: &FrameValue, right: &FrameValue, keys: &[(&str, &str)], pairs: &[Pair]) -> Joined {
    let matched = || pairs.iter().filter_map(|&(l, r)| l.zip(r));
    let matches = (
        SideMatches::of(frame_row_count(left), matched().map(|(l, _)| l)),
        SideMatches::of(frame_row_count(right), matched().map(|(_, r)| r)),
    );
    Ok((assemble_join_output(left, right, keys, pairs)?, Some(matches)))
}

/// A join with no key matches whole rows: on every column the two frames share by name, so column order never matters,
/// each cell compared as Distinct compares it. A shared column's two sides must share a type, and units convert as a
/// key's do. Columns on one side only never decide a match and ride along as in a key join.
fn join_whole_rows(left: &FrameValue, right: &FrameValue, how: JoinHow) -> Joined {
    if how == JoinHow::Asof {
        return Err(sol_error(ErrorCode::Value, "An as-of join needs a key column".to_string()));
    }
    let shared: Vec<(&FrameColumn, &FrameColumn)> =
        left.columns.iter().filter_map(|l| right.columns.iter().find(|r| r.name == l.name).map(|r| (l, r))).collect();
    if shared.is_empty() {
        return Err(sol_error(
            ErrorCode::Value,
            "The tables share no column to match rows on. Name a key, or give them a column in common".to_string(),
        ));
    }
    if let Some((l, r)) = shared.iter().find(|(l, r)| l.ty != r.ty) {
        return Err(sol_error(
            ErrorCode::Type,
            format!(
                "Join columns must share a type (\"{}\" is {} on the left, {} on the right)",
                l.name,
                l.ty.as_str(),
                r.ty.as_str()
            ),
        ));
    }
    let converted: Vec<FrameColumn> =
        shared.iter().filter_map(|(l, r)| right_key_in_left_unit(l, r).transpose()).collect::<Res<_>>()?;
    let scaled_right;
    let right = if converted.is_empty() {
        right
    } else {
        scaled_right = with_columns_replaced(right, converted);
        &scaled_right
    };
    let names: Vec<&str> = shared.iter().map(|(l, _)| l.name.as_str()).collect();
    let lcols: Vec<&FrameColumn> = shared.iter().map(|(l, _)| *l).collect();
    let rcols: Vec<&FrameColumn> = names.iter().map(|n| require_column(right, n)).collect::<Res<_>>()?;
    let lkeys = row_keys(&lcols, frame_row_count(left));
    let rkeys = row_keys(&rcols, frame_row_count(right));
    let keys: Vec<(&str, &str)> = names.iter().map(|n| (*n, *n)).collect();
    equality_join(left, right, how, &keys, &lkeys, &rkeys)
}

// ─── Reshape ────────────────────────────────────────────────────────────────────

pub fn unpivot_frame(
    f: &FrameValue,
    id_columns: &[String],
    value_columns: &[String],
    variable_name: Option<&str>,
    value_name: Option<&str>,
) -> Res<FrameValue> {
    let id_cols: Vec<&FrameColumn> = id_columns.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?;
    let val_cols: Vec<&FrameColumn> = value_columns.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?;
    if let Some(mixed) = val_cols.iter().find(|c| c.ty != val_cols[0].ty) {
        return Err(sol_error(
            ErrorCode::Type,
            format!(
                "Unpivot value columns must share a type (\"{}\" is {}, \"{}\" is {})",
                val_cols[0].name,
                val_cols[0].ty.as_str(),
                mixed.name,
                mixed.ty.as_str()
            ),
        ));
    }
    let rows = frame_row_count(f);
    let mut id_vals: Vec<Vec<FrameCell>> = id_cols.iter().map(|_| Vec::with_capacity(rows * val_cols.len())).collect();
    let mut var_vals = Vec::with_capacity(rows * val_cols.len());
    let mut val_vals = Vec::with_capacity(rows * val_cols.len());
    let var_names: Vec<FrameCell> = val_cols.iter().map(|c| FrameCell::str(&c.name)).collect();
    for i in 0..rows {
        for (v, vc) in val_cols.iter().enumerate() {
            for (k, c) in id_cols.iter().enumerate() {
                id_vals[k].push(c.cell_at(i).clone());
            }
            var_vals.push(var_names[v].clone());
            val_vals.push(vc.cell_at(i).clone());
        }
    }
    let mut proposed: Vec<String> = id_cols.iter().map(|c| c.name.clone()).collect();
    proposed.push(variable_name.unwrap_or("variable").to_string());
    proposed.push(value_name.unwrap_or("value").to_string());
    let names = make_headers(&proposed, id_cols.len() + 2);
    let mut out: Vec<FrameColumn> = id_cols
        .iter()
        .zip(id_vals)
        .enumerate()
        .map(|(k, (c, values))| FrameColumn::new(names[k].clone(), c.ty, values).with_unit(c.unit.clone()))
        .collect();
    out.push(FrameColumn::new(names[id_cols.len()].clone(), FrameColType::String, var_vals));
    let first_unit = val_cols.first().and_then(|c| c.unit.clone());
    let shared = val_cols.iter().all(|c| same_column_unit(c.unit.as_deref(), first_unit.as_deref()));
    out.push(
        FrameColumn::new(
            names[id_cols.len() + 1].clone(),
            val_cols.first().map_or(FrameColType::Number, |c| c.ty),
            val_vals,
        )
        .with_unit(if shared { first_unit } else { None }),
    );
    Ok(frame(out))
}

#[derive(Deserialize, Clone, Debug)]
pub struct PivotSpec {
    #[serde(rename = "rowFields")]
    pub row_fields: Vec<String>,
    #[serde(rename = "colFields")]
    pub col_fields: Vec<String>,
    pub values: Vec<String>,
    pub funcs: Vec<Wire<AggOp>>,
    #[serde(rename = "rowTotalDepth", default)]
    pub row_total_depth: Option<f64>,
    #[serde(rename = "colTotalDepth", default)]
    pub col_total_depth: Option<f64>,
    #[serde(rename = "rowSort", default)]
    pub row_sort: Option<f64>,
    #[serde(rename = "colSort", default)]
    pub col_sort: Option<f64>,
    #[serde(rename = "relativeTo", default)]
    pub relative_to: Option<f64>,
    #[serde(default)]
    pub filter: Option<Vec<Option<bool>>>,
    /// The columns the Pivot view lists under each row group ([[table-popup#The Pivot view]] pivotView): the layout's leaf rows carry
    /// their source rows; the output never changes with them.
    #[serde(default)]
    pub details: Option<Vec<String>>,
}

type Tuple = Vec<FrameCell>;

fn tuple_key(t: &[FrameCell]) -> Vec<CellKey<'_>> {
    t.iter().map(cell_key).collect()
}

fn comparator_for(ty: FrameColType) -> impl Fn(&FrameCell, &FrameCell) -> Ordering {
    move |a, b| match ty {
        FrameColType::String => compare_strings(&js_string(a), &js_string(b)),
        FrameColType::Logical => (truthy(a) as i8).cmp(&(truthy(b) as i8)),
        _ => compare_numbers(to_number(a), to_number(b)),
    }
}

fn order_leaves(rows: &[usize], cols: &[&FrameColumn], sort_field: isize, desc: bool) -> Vec<Tuple> {
    if cols.is_empty() {
        return vec![vec![]];
    }
    let mut seen: FxHashSet<Vec<CellKey>> = FxHashSet::default();
    let mut first_seen: Vec<Tuple> = Vec::new();
    for &i in rows {
        if seen.insert(cols.iter().map(|c| cell_key(c.cell_at(i))).collect()) {
            first_seen.push(cols.iter().map(|c| c.cell_at(i).clone()).collect());
        }
    }
    let mut level_rank: Vec<FxHashMap<CellKey, usize>> = cols.iter().map(|_| FxHashMap::default()).collect();
    let mut cell_by_enc: Vec<Vec<(CellKey, &FrameCell)>> = cols.iter().map(|_| Vec::new()).collect();
    for t in &first_seen {
        for (lvl, cell) in t.iter().enumerate() {
            let vk = cell_key(cell);
            let n = level_rank[lvl].len();
            if let Entry::Vacant(e) = level_rank[lvl].entry(vk) {
                e.insert(n);
                cell_by_enc[lvl].push((vk, cell));
            }
        }
    }
    // Every level's items sort ascending by their own type (text by character code, numbers and dates by value, a
    // blank or an error last), as Excel's PIVOTBY lists them; the sort field's level runs descending when asked
    // (author 2026-11-11: the order the data first shows them in was no order a reader could follow).
    let sorted_rank: Vec<FxHashMap<CellKey, usize>> = Vec::from_fn(cols.len(), |lvl| {
        let cmp = comparator_for(cols[lvl].ty);
        let is_tail = |c: &FrameCell| c.is_null() || c.is_err();
        let mut ordered = cell_by_enc[lvl].clone();
        stable_sort_by(&mut ordered, |(_, a), (_, b)| match (is_tail(a), is_tail(b)) {
            (true, true) => Ordering::Equal,
            (true, false) => Ordering::Greater,
            (false, true) => Ordering::Less,
            _ => cmp(a, b),
        });
        if desc && lvl as isize == sort_field {
            ordered.reverse();
        }
        ordered.iter().enumerate().map(|(idx, (vk, _))| (*vk, idx)).collect()
    });
    let rank_at = |lvl: usize, vk: &CellKey| -> usize { sorted_rank[lvl][vk] };
    let ranks: Vec<Vec<usize>> =
        first_seen.iter().map(|t| t.iter().enumerate().map(|(lvl, c)| rank_at(lvl, &cell_key(c))).collect()).collect();
    let mut order: Vec<usize> = (0..first_seen.len()).collect();
    stable_sort_by(&mut order, |&a, &b| ranks[a].cmp(&ranks[b]));
    order.into_iter().map(|i| first_seen[i].clone()).collect()
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum AxisKind {
    Leaf,
    Sub,
    Grand,
}

impl AxisKind {
    fn tag(self) -> &'static str {
        match self {
            AxisKind::Leaf => "leaf",
            AxisKind::Sub => "sub",
            AxisKind::Grand => "grand",
        }
    }
}

#[derive(Clone, Debug)]
pub struct AxisOut {
    pub kind: AxisKind,
    pub span: Rc<Vec<usize>>,
    pub tuple: Tuple,
    pub fill: usize,
    /// A leaf row's place among the rows its leaf takes, past 0 only where a value lists every value (`AggOp::Each`).
    pub nth: usize,
}

fn expand_axis(leaves: &[Tuple], depth: f64, n_fields: usize) -> Vec<AxisOut> {
    let out: Vec<AxisOut> = leaves
        .iter()
        .enumerate()
        .map(|(i, t)| AxisOut {
            kind: AxisKind::Leaf,
            span: Rc::new(vec![i]),
            tuple: t.clone(),
            fill: n_fields,
            nth: 0,
        })
        .collect();
    if depth == 0.0 || n_fields == 0 {
        return out;
    }
    let top = depth < 0.0;
    let sub_levels = (depth.abs() - 1.0).min(n_fields.saturating_sub(1) as f64);
    let mut subs_at: FxHashMap<(usize, usize), Vec<AxisOut>> = FxHashMap::default();
    let mut p = 1usize;
    while p as f64 <= sub_levels {
        let mut start = 0;
        let prefix_at = |i: usize| tuple_key(&leaves[i][..p.min(leaves[i].len())]);
        for i in 1..=leaves.len() {
            if i == leaves.len() || prefix_at(i) != prefix_at(start) {
                let span: Vec<usize> = (start..i).collect();
                let anchor = if top { span[0] } else { span[span.len() - 1] };
                let tuple = leaves[start][..p.min(leaves[start].len())].to_vec();
                subs_at.entry((anchor, p)).or_default().push(AxisOut {
                    kind: AxisKind::Sub,
                    span: Rc::new(span),
                    tuple,
                    fill: p,
                    nth: 0,
                });
                start = i;
            }
        }
        p += 1;
    }
    let levels: Vec<usize> = (1..p).collect();
    let mut with_subs: Vec<AxisOut> = Vec::new();
    for (i, leaf) in out.iter().enumerate() {
        let mut here: Vec<AxisOut> = Vec::new();
        let order: Box<dyn Iterator<Item = &usize>> =
            if top { Box::new(levels.iter()) } else { Box::new(levels.iter().rev()) };
        for &lvl in order {
            if let Some(s) = subs_at.get(&(i, lvl)) {
                here.extend(s.iter().cloned());
            }
        }
        if top {
            with_subs.extend(here);
            with_subs.push(leaf.clone());
        } else {
            with_subs.push(leaf.clone());
            with_subs.extend(here);
        }
    }
    let grand =
        AxisOut { kind: AxisKind::Grand, span: Rc::new((0..out.len()).collect()), tuple: vec![], fill: 0, nth: 0 };
    if top {
        with_subs.insert(0, grand);
    } else {
        with_subs.push(grand);
    }
    with_subs
}

fn sum_group(values: &[FrameCell]) -> FrameCell {
    let as_nums: Vec<FrameCell> = values
        .iter()
        .map(|v| if let FrameCell::Bool(b) = v { FrameCell::Num(f64::from(u8::from(*b))) } else { v.clone() })
        .collect();
    match for_aggregate(&as_nums) {
        AggregatePrep::Error(e) => e,
        AggregatePrep::Nums(n) => {
            FrameCell::Num(sum_of(&n.iter().copied().filter(|x| x.is_finite()).collect::<Vec<_>>()))
        }
    }
}

/// A cell's shown text with no format annotation.
pub(crate) fn format_frame_cell(ty: FrameColType, v: &FrameCell) -> String {
    match v {
        FrameCell::Err(e) => e.code.to_string(),
        FrameCell::Bool(b) => (if *b { "TRUE" } else { "FALSE" }).to_string(),
        FrameCell::Num(n) if ty == FrameColType::Date && n.is_finite() => format_date_serial(*n, DEFAULT_DATE_FORMAT),
        other => js_string(other).into_owned(),
    }
}

/// A pivot key's text in its column's own date pattern where it has one (a month field's `Jan 2026`), else as
/// `format_frame_cell` writes it.
fn key_text(col: &FrameColumn, v: &FrameCell) -> String {
    let pattern = col
        .format
        .as_ref()
        .filter(|f| f.get("format").and_then(Json::as_str) == Some("date_custom"))
        .and_then(|f| f.get("customPattern").and_then(Json::as_str));
    match (col.ty, v, pattern) {
        (FrameColType::Date, FrameCell::Num(n), Some(p)) if n.is_finite() => format_date_serial(*n, p),
        _ => format_frame_cell(col.ty, v),
    }
}

enum Score {
    Null,
    N(f64),
    S(String),
}

/// How the pivot laid its frame out, `PivotLayout` in `pivotLayout.ts`, as wire JSON.
pub type PivotLayoutJson = Json;

/// A calculated value field: its name, and its answer over a cell's source rows (indices into the input), with
/// whether that answer is a date. Every cell asks it, totals included, so a ratio of sums is right at every level.
pub struct PivotCalc<'a> {
    pub name: String,
    pub eval: CalcEval<'a>,
    /// Where its column sits among the values: before the spec's value at this index; none, or past them, after.
    pub at: Option<usize>,
}
/// A calculated field's answer over a cell's source rows, and whether it is a date.
pub type CalcEval<'a> = Box<dyn Fn(&[usize]) -> (FrameCell, bool) + 'a>;

pub fn pivot_frame(f: &FrameValue, spec: &PivotSpec) -> Res<(FrameValue, PivotLayoutJson)> {
    pivot_frame_calc(f, spec, &[])
}

/// `pivot_frame` with calculated value fields after the spec's values.
pub fn pivot_frame_calc(f: &FrameValue, spec: &PivotSpec, calcs: &[PivotCalc]) -> Res<(FrameValue, PivotLayoutJson)> {
    let keep =
        |names: &[String]| -> Vec<String> { names.iter().filter(|s| !trim_space(s).is_empty()).cloned().collect() };
    let row_fields = keep(&spec.row_fields);
    let col_fields = keep(&spec.col_fields);
    let value_names = keep(&spec.values);
    if value_names.is_empty() && calcs.is_empty() {
        return Err(sol_error(ErrorCode::Value, "PIVOTBY needs at least one value field"));
    }
    let row_cols: Vec<&FrameColumn> = row_fields.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?;
    let col_cols: Vec<&FrameColumn> = col_fields.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?;
    let val_cols: Vec<&FrameColumn> = value_names.iter().map(|n| require_column(f, n)).collect::<Res<_>>()?;
    let funcs: Vec<AggOp> = (0..value_names.len())
        .map(|i| spec.funcs.get(i).or(spec.funcs.first()).map_or(Ok(AggOp::Sum), known_agg))
        .collect::<Res<_>>()?;
    let relative_to = spec.relative_to.unwrap_or(0.0);

    let rows: Vec<usize> = (0..frame_row_count(f))
        .filter(|&i| spec.filter.as_ref().is_none_or(|fl| fl.get(i).copied().flatten() == Some(true)))
        .collect();

    let (rs, cs) = (spec.row_sort.unwrap_or(0.0), spec.col_sort.unwrap_or(0.0));
    let sort_field = |s: f64, n: usize| -> isize {
        let k = s.abs() - 1.0;
        if k < n as f64 && k.fract() == 0.0 {
            k as isize
        } else {
            -1
        }
    };
    let mut row_leaves = order_leaves(&rows, &row_cols, sort_field(rs, row_cols.len()), rs < 0.0);
    let mut col_leaves = order_leaves(&rows, &col_cols, sort_field(cs, col_cols.len()), cs < 0.0);
    let (r_n, c_n, v_n) = (row_leaves.len(), col_leaves.len(), val_cols.len());

    let mut cells: Vec<Vec<Vec<Vec<FrameCell>>>> = vec![vec![vec![Vec::new(); c_n]; r_n]; v_n];
    // Each leaf pair's source rows, for the calculated fields; permuted with `cells` by a value sort.
    let mut srcs: Vec<Vec<Vec<usize>>> = vec![vec![Vec::new(); c_n]; if calcs.is_empty() { 0 } else { r_n }];
    {
        let row_index: FxHashMap<Vec<CellKey>, usize> =
            row_leaves.iter().enumerate().map(|(i, t)| (tuple_key(t), i)).collect();
        let col_index: FxHashMap<Vec<CellKey>, usize> =
            col_leaves.iter().enumerate().map(|(i, t)| (tuple_key(t), i)).collect();
        for &i in &rows {
            let r = row_index.get(&row_cols.iter().map(|c| cell_key(c.cell_at(i))).collect::<Vec<_>>());
            let c = col_index.get(&col_cols.iter().map(|c| cell_key(c.cell_at(i))).collect::<Vec<_>>());
            if let (Some(&r), Some(&c)) = (r, c) {
                for (v, vc) in val_cols.iter().enumerate() {
                    cells[v][r][c].push(vc.cell_at(i).clone());
                }
                if !calcs.is_empty() {
                    srcs[r][c].push(i);
                }
            }
        }
    }

    let sort_key = |list: &[FrameCell], v: usize| -> Score {
        let op = match funcs[v] {
            AggOp::PercentOf => AggOp::Sum,
            AggOp::Each => AggOp::Count,
            op => op,
        };
        match aggregate_group(list, op, Some(val_cols[v].ty)) {
            FrameCell::Num(n) if !n.is_nan() => Score::N(n),
            FrameCell::Str(s) => Score::S(s.to_string()),
            _ => Score::Null,
        }
    };
    // A mixed sort compares as text; each score is formatted once, before the sort.
    let order = |scores: &[Score], desc: bool| -> Vec<usize> {
        let texts: Vec<String> = if scores.iter().any(|s| matches!(s, Score::S(_))) {
            scores
                .iter()
                .map(|s| match s {
                    Score::N(n) => number_to_string(*n),
                    Score::S(t) => t.clone(),
                    Score::Null => String::new(),
                })
                .collect()
        } else {
            Vec::new()
        };
        let mut perm: Vec<usize> = (0..scores.len()).collect();
        stable_sort_by(&mut perm, |&x, &y| {
            let d = match (&scores[x], &scores[y]) {
                (Score::Null, Score::Null) => return Ordering::Equal,
                (Score::Null, _) => return Ordering::Greater,
                (_, Score::Null) => return Ordering::Less,
                (Score::N(a), Score::N(b)) => (a - b).partial_cmp(&0.0).unwrap_or(Ordering::Equal),
                _ => compare_strings(&texts[x], &texts[y]),
            };
            if desc {
                d.reverse()
            } else {
                d
            }
        });
        perm
    };
    // A calculated field sorts by its answer over the row's (or column's) rows: the sort's values are the spec's
    // values, then the calculated fields in their order.
    let calc_score = |k: usize, mut at: Vec<usize>| -> Score {
        if at.is_empty() {
            return Score::Null;
        }
        at.sort_unstable();
        match (calcs[k].eval)(&at).0 {
            FrameCell::Num(n) if !n.is_nan() => Score::N(n),
            FrameCell::Str(s) => Score::S(s.to_string()),
            _ => Score::Null,
        }
    };
    let sortable = (v_n + calcs.len()) as f64;
    let row_val_sort = rs.abs() - 1.0 - row_cols.len() as f64;
    if row_val_sort >= 0.0 && row_val_sort < sortable && row_val_sort.fract() == 0.0 && r_n > 1 {
        let vs = row_val_sort as usize;
        let scores: Vec<Score> = if vs < v_n {
            Vec::from_fn(r_n, |r| sort_key(&cells[vs][r].concat(), vs))
        } else {
            Vec::from_fn(r_n, |r| calc_score(vs - v_n, srcs[r].concat()))
        };
        let perm = order(&scores, rs < 0.0);
        row_leaves = perm.iter().map(|&r| row_leaves[r].clone()).collect();
        for plane in cells.iter_mut() {
            *plane = perm.iter().map(|&r| std::mem::take(&mut plane[r])).collect();
        }
        if !srcs.is_empty() {
            srcs = perm.iter().map(|&r| std::mem::take(&mut srcs[r])).collect();
        }
    }
    let col_val_sort = cs.abs() - 1.0 - col_cols.len() as f64;
    if col_val_sort >= 0.0 && col_val_sort < sortable && col_val_sort.fract() == 0.0 && c_n > 1 {
        let vs = col_val_sort as usize;
        let scores: Vec<Score> = if vs < v_n {
            Vec::from_fn(c_n, |c| {
                sort_key(&(0..r_n).flat_map(|r| cells[vs][r][c].iter().cloned()).collect::<Vec<_>>(), vs)
            })
        } else {
            Vec::from_fn(c_n, |c| calc_score(vs - v_n, (0..r_n).flat_map(|r| srcs[r][c].iter().copied()).collect()))
        };
        let perm = order(&scores, cs < 0.0);
        col_leaves = perm.iter().map(|&c| col_leaves[c].clone()).collect();
        for plane in cells.iter_mut() {
            for row in plane.iter_mut() {
                *row = perm.iter().map(|&c| std::mem::take(&mut row[c])).collect();
            }
        }
        for row in srcs.iter_mut() {
            *row = perm.iter().map(|&c| std::mem::take(&mut row[c])).collect();
        }
    }

    let collect = |v: usize, rset: &[usize], cset: &[usize]| -> Vec<FrameCell> {
        let mut acc = Vec::new();
        for &r in rset {
            for &c in cset {
                acc.extend(cells[v][r][c].iter().cloned());
            }
        }
        acc
    };
    let all_rows: Rc<Vec<usize>> = Rc::new((0..r_n).collect());
    let all_cols: Rc<Vec<usize>> = Rc::new((0..c_n).collect());
    let siblings_of = |leaves: &[Tuple], all: &Rc<Vec<usize>>| -> Vec<Rc<Vec<usize>>> {
        let parent_keys: Vec<Vec<CellKey>> =
            leaves.iter().map(|t| tuple_key(&t[..t.len().saturating_sub(1)])).collect();
        let mut groups: FxHashMap<&Vec<CellKey>, Vec<usize>> = FxHashMap::default();
        for (i, k) in parent_keys.iter().enumerate() {
            groups.entry(k).or_default().push(i);
        }
        let shared: FxHashMap<&Vec<CellKey>, Rc<Vec<usize>>> =
            groups.into_iter().map(|(k, g)| (k, Rc::new(g))).collect();
        leaves
            .iter()
            .enumerate()
            .map(|(i, t)| if t.len() <= 1 { all.clone() } else { shared[&parent_keys[i]].clone() })
            .collect()
    };
    let row_siblings = if relative_to == 4.0 { siblings_of(&row_leaves, &all_rows) } else { Vec::new() };
    let col_siblings = if relative_to == 3.0 { siblings_of(&col_leaves, &all_cols) } else { Vec::new() };
    let mut denominators: Vec<FxHashMap<(usize, usize, usize, usize), FrameCell>> = vec![FxHashMap::default(); v_n];

    // A listed value has no total. A leaf's row repeats to the length of its longest listed cell, and what summarizes
    // the cell stands on the first of those rows alone, so a sum downstream counts it once.
    let listed: Vec<usize> = (0..v_n).filter(|&v| funcs[v] == AggOp::Each).collect();
    let nothing_totals = calcs.is_empty() && listed.len() == v_n;
    let total_depth = |d: Option<f64>| if nothing_totals { 0.0 } else { d.unwrap_or(0.0) };
    let mut row_out = expand_axis(&row_leaves, total_depth(spec.row_total_depth), row_cols.len());
    if !listed.is_empty() {
        row_out = row_out
            .into_iter()
            .flat_map(|ro| {
                let longest = |r: usize| listed.iter().flat_map(|&v| cells[v][r].iter().map(Vec::len)).max();
                let tall = if ro.kind == AxisKind::Leaf { longest(ro.span[0]).unwrap_or(1).max(1) } else { 1 };
                (0..tall).map(move |nth| AxisOut { nth, ..ro.clone() })
            })
            .collect();
    }
    let details = if row_cols.is_empty() { Vec::new() } else { keep(spec.details.as_deref().unwrap_or(&[])) };
    for n in &details {
        require_column(f, n)?;
    }
    let mut leaf_sources: FxHashMap<Vec<CellKey>, Vec<usize>> = FxHashMap::default();
    if !details.is_empty() {
        for &i in &rows {
            leaf_sources.entry(row_cols.iter().map(|c| cell_key(c.cell_at(i))).collect()).or_default().push(i);
        }
    }
    let col_out = expand_axis(&col_leaves, total_depth(spec.col_total_depth), col_cols.len());

    let mut cell_value = |v: usize, rset: &Rc<Vec<usize>>, cset: &Rc<Vec<usize>>| -> FrameCell {
        let here = collect(v, rset, cset);
        if here.is_empty() {
            return FrameCell::Null;
        }
        if funcs[v] != AggOp::PercentOf {
            return aggregate_group(&here, funcs[v], Some(val_cols[v].ty));
        }
        let num = sum_group(&here);
        if num.is_err() {
            return num;
        }
        let (mut dr, mut dc) = (rset.clone(), cset.clone());
        if relative_to == 0.0 {
            dr = all_rows.clone();
        } else if relative_to == 1.0 {
            dc = all_cols.clone();
        } else if relative_to == 2.0 {
            dr = all_rows.clone();
            dc = all_cols.clone();
        } else if relative_to == 3.0 {
            dc = if cset.len() == 1 { col_siblings[cset[0]].clone() } else { all_cols.clone() };
        } else if relative_to == 4.0 {
            dr = if rset.len() == 1 { row_siblings[rset[0]].clone() } else { all_rows.clone() };
        }
        let key = (Rc::as_ptr(&dr) as usize, dr.len(), Rc::as_ptr(&dc) as usize, dc.len());
        let den = denominators[v].entry(key).or_insert_with(|| sum_group(&collect(v, &dr, &dc))).clone();
        match (num, den) {
            (_, d @ FrameCell::Err(_)) => d,
            (FrameCell::Num(n), FrameCell::Num(d)) => {
                if d == 0.0 {
                    FrameCell::Null
                } else {
                    FrameCell::Num(n / d)
                }
            }
            _ => FrameCell::Null,
        }
    };

    let key_names = make_headers(&row_fields, row_fields.len());
    let has_totals = row_out.iter().any(|ro| ro.kind != AxisKind::Leaf);
    let mut out_cols: Vec<FrameColumn> = Vec::new();
    for (k, c) in row_cols.iter().enumerate() {
        let marked = has_totals
            && row_out
                .iter()
                .any(|ro| (ro.kind == AxisKind::Grand && k == 0) || (ro.kind == AxisKind::Sub && k == ro.fill));
        let values: Vec<FrameCell> = row_out
            .iter()
            .map(|ro| match ro.kind {
                AxisKind::Grand => {
                    if k == 0 {
                        FrameCell::str("Grand Total")
                    } else {
                        FrameCell::Null
                    }
                }
                AxisKind::Sub => {
                    if k < ro.fill {
                        ro.tuple[k].clone()
                    } else if k == ro.fill {
                        FrameCell::str("Total")
                    } else {
                        FrameCell::Null
                    }
                }
                AxisKind::Leaf => ro.tuple[k].clone(),
            })
            .collect();
        if marked && c.ty != FrameColType::String {
            let values = values
                .iter()
                .map(|v| if v.is_null() { FrameCell::Null } else { FrameCell::str(&key_text(c, v)) })
                .collect();
            out_cols.push(FrameColumn::new(key_names[k].clone(), FrameColType::String, values));
        } else {
            out_cols.push(FrameColumn::new(key_names[k].clone(), c.ty, values));
        }
    }

    // Each calculated field sits where its `at` puts it among the spec's values (index `v_n + k` for the k-th), the
    // rest after them; its name heads its columns as a value's does.
    let slots: Vec<usize> = {
        let before = |i: usize| (0..calcs.len()).filter(move |&k| calcs[k].at == Some(i)).map(|k| v_n + k);
        let mut s: Vec<usize> = (0..v_n).flat_map(|i| before(i).chain(std::iter::once(i))).collect();
        s.extend((0..calcs.len()).filter(|&k| calcs[k].at.is_none_or(|a| a >= v_n)).map(|k| v_n + k));
        s
    };
    let named = |v: usize| if v < v_n { value_names[v].clone() } else { calcs[v - v_n].name.clone() };
    let all_values: Vec<String> = Vec::from_fn(v_n + calcs.len(), named);
    // A summarized value column is headed by its caption, `Sum of Cost`, as the Pivot view heads it: a group's total
    // is not one row's Cost, and a count of years is not a year. A calculated field keeps the name it was given.
    let header_names: Vec<String> = (0..all_values.len())
        .map(|v| if v < v_n { value_header(funcs[v], &all_values[v]) } else { all_values[v].clone() })
        .collect();
    let multi_val = all_values.len() > 1;
    let col_header = |co: &AxisOut, v: usize| -> String {
        // Each key as its column shows it, so a date field heads its columns with dates, never serials ([[C137]]).
        let join = |t: &[FrameCell]| {
            t.iter()
                .enumerate()
                .map(|(k, x)| match col_cols.get(k) {
                    Some(col) if col.ty == FrameColType::Date && !x.is_null() => key_text(col, x),
                    _ => js_string(x).into_owned(),
                })
                .collect::<Vec<_>>()
        };
        let base = match co.kind {
            AxisKind::Grand => "Grand Total".to_string(),
            AxisKind::Sub => {
                let mut parts = join(&co.tuple);
                parts.push("Total".to_string());
                parts.join(" | ")
            }
            AxisKind::Leaf => join(&co.tuple).join(" | "),
        };
        if multi_val {
            return if base.is_empty() { header_names[v].clone() } else { format!("{base} | {}", header_names[v]) };
        }
        if base.is_empty() {
            header_names[v].clone()
        } else {
            base
        }
    };
    let mut raw_headers = Vec::new();
    let mut body_specs: Vec<(&AxisOut, usize)> = Vec::new();
    for co in &col_out {
        for &v in &slots {
            if co.kind != AxisKind::Leaf && listed.contains(&v) {
                continue;
            }
            raw_headers.push(col_header(co, v));
            body_specs.push((co, v));
        }
    }
    let body_names = make_headers(&raw_headers, raw_headers.len());
    let plans: Vec<ReadingPlan> =
        Vec::from_fn(v_n, |v| agg_unit_plan(funcs[v], val_cols[v].unit.as_deref(), Some(val_cols[v].ty)));
    for (bi, (co, v)) in body_specs.iter().enumerate() {
        if *v >= v_n {
            let calc = &calcs[*v - v_n];
            let srcs = &srcs;
            let mut dates = true;
            let mut texts = true;
            let values: Vec<FrameCell> = row_out
                .iter()
                .map(|ro| {
                    if ro.nth > 0 {
                        return FrameCell::Null;
                    }
                    let mut at: Vec<usize> = ro
                        .span
                        .iter()
                        .flat_map(|&r| co.span.iter().flat_map(move |&c| srcs[r][c].iter().copied()))
                        .collect();
                    if at.is_empty() {
                        return FrameCell::Null;
                    }
                    at.sort_unstable();
                    let (cell, date) = (calc.eval)(&at);
                    if !cell.is_null() && !matches!(cell, FrameCell::Err(_)) {
                        dates &= date;
                        texts &= matches!(cell, FrameCell::Str(_));
                    }
                    cell
                })
                .collect();
            let any = values.iter().any(|x| !x.is_null() && !matches!(x, FrameCell::Err(_)));
            let ty = if any && dates {
                FrameColType::Date
            } else if any && texts {
                FrameColType::String
            } else {
                FrameColType::Number
            };
            out_cols.push(FrameColumn::new(body_names[bi].clone(), ty, values));
            continue;
        }
        if listed.contains(v) {
            let source = val_cols[*v];
            let values = row_out
                .iter()
                .map(|ro| match ro.kind {
                    AxisKind::Leaf => cells[*v][ro.span[0]][co.span[0]].get(ro.nth).cloned().unwrap_or(FrameCell::Null),
                    _ => FrameCell::Null,
                })
                .collect();
            let mut col = FrameColumn::new(body_names[bi].clone(), source.ty, values)
                .with_unit(agg_unit(AggOp::Each, source.unit.as_ref()));
            col.format = source.format.clone();
            out_cols.push(col);
            continue;
        }
        let ty = if funcs[*v] == AggOp::TextJoin
            || (val_cols[*v].ty == FrameColType::String && matches!(funcs[*v], AggOp::Min | AggOp::Max))
        {
            FrameColType::String
        } else if val_cols[*v].ty == FrameColType::Date && funcs[*v].keeps_dates() {
            FrameColType::Date
        } else {
            FrameColType::Number
        };
        let mut values = Vec::with_capacity(row_out.len());
        for ro in &row_out {
            values.push(if ro.nth > 0 { FrameCell::Null } else { plans[*v].cell(cell_value(*v, &ro.span, &co.span)) });
        }
        out_cols.push(
            FrameColumn::new(body_names[bi].clone(), ty, values)
                .with_unit(agg_unit(funcs[*v], val_cols[*v].unit.as_ref())),
        );
    }

    let tuple_json = |t: &[FrameCell]| Json::Array(t.iter().map(encode_cell).collect());
    let detail_json: Vec<Json> = details
        .iter()
        .map(|n| {
            let c = require_column(f, n)?;
            let mut d = json!({ "name": c.name, "type": c.ty.as_str(), "values": c.values.iter().map(encode_cell).collect::<Vec<_>>() });
            if let Some(format) = &c.format {
                d["format"] = format.as_ref().clone();
            }
            Ok(d)
        })
        .collect::<Res<_>>()?;
    let mut layout = json!({
        "rowFields": row_fields,
        "rowTypes": row_cols.iter().map(|c| c.ty.as_str()).collect::<Vec<_>>(),
        "rowFormats": row_cols.iter().map(|c| c.format.as_deref().cloned().unwrap_or(Json::Null)).collect::<Vec<_>>(),
        "colFields": col_fields,
        "colTypes": col_cols.iter().map(|c| c.ty.as_str()).collect::<Vec<_>>(),
        "colFormats": col_cols.iter().map(|c| c.format.as_deref().cloned().unwrap_or(Json::Null)).collect::<Vec<_>>(),
        "values": slots.iter().map(|&v| all_values[v].clone()).collect::<Vec<_>>(),
        "funcs": slots.iter().map(|&v| if v < v_n { serde_json::to_value(funcs[v]).unwrap_or(Json::Null) } else { json!("calc") }).collect::<Vec<_>>(),
        "rows": row_out
            .iter()
            .map(|ro| {
                let mut r = json!({ "kind": ro.kind.tag(), "tuple": tuple_json(&ro.tuple), "fill": ro.fill });
                if ro.nth > 0 {
                    r["nth"] = json!(ro.nth);
                } else if !details.is_empty() && ro.kind == AxisKind::Leaf {
                    r["sources"] = json!(leaf_sources.get(&tuple_key(&ro.tuple)).cloned().unwrap_or_default());
                }
                r
            })
            .collect::<Vec<_>>(),
        // A column's value is its place in `values` above, which a calculated field placed among them reorders.
        "cols": body_specs
            .iter()
            .map(|(co, v)| {
                let place = slots.iter().position(|s| s == v).unwrap_or(*v);
                let mut c = json!({ "kind": co.kind.tag(), "tuple": tuple_json(&co.tuple), "fill": co.fill, "value": place });
                let text = funcs.get(*v).is_some_and(|op| {
                    *op == AggOp::TextJoin || (*op == AggOp::Each && val_cols[*v].ty == FrameColType::String)
                });
                if text {
                    c["text"] = json!(true);
                }
                c
            })
            .collect::<Vec<_>>(),
    });
    if !detail_json.is_empty() {
        layout["details"] = Json::Array(detail_json);
    }
    Ok((frame(out_cols), layout))
}

/// A PIVOTBY card's pivot split by what reads it ([[table-popup#The Pivot view]] pivotView): the totals belong to the Pivot view, never to the
/// Frame every other card reads.
pub struct PivotSplit {
    /// The leaf rows by the leaf value columns, after the row keys.
    pub plain: FrameValue,
    /// The view's totals by position on the full layout: each total row's cells across every column, each total column's
    /// cells down every row (`rows`, `cols`), from which the view puts the full pivot back together.
    pub totals: Json,
    /// One row per leaf row: the row keys, then each total column (the grand total and the column subtotals).
    pub row_totals: FrameValue,
    /// One row per leaf column item (the column headers turned into rows): its column keys, its value where there are
    /// several, then each total row (the row subtotals and the grand total) as a column.
    pub col_totals: FrameValue,
}

/// `full` and `layout` as `pivot_frame_calc` answers them over `src`, split into the plain Frame, the view's totals and
/// the two totals Frames.
pub fn split_pivot_totals(src: &FrameValue, full: &FrameValue, layout: &Json) -> PivotSplit {
    let empty = Vec::new();
    let rows = layout["rows"].as_array().unwrap_or(&empty);
    let cols = layout["cols"].as_array().unwrap_or(&empty);
    let leaf = |it: &Json| it["kind"].as_str().is_none_or(|k| k == "leaf");
    let keys = layout["rowFields"].as_array().map_or(0, Vec::len);
    let leaf_rows: Vec<usize> = (0..rows.len()).filter(|&i| leaf(&rows[i])).collect();
    let total_rows: Vec<usize> = (0..rows.len()).filter(|&i| !leaf(&rows[i])).collect();
    let leaf_cols: Vec<usize> = (0..cols.len()).filter(|&j| leaf(&cols[j])).collect();
    let total_cols: Vec<usize> = (0..cols.len()).filter(|&j| !leaf(&cols[j])).map(|j| keys + j).collect();
    let at = |c: &FrameColumn, i: usize| c.values.get(i).cloned().unwrap_or(FrameCell::Null);
    let pick = |c: &FrameColumn, idx: &[usize]| FrameColumn {
        values: Rc::new(idx.iter().map(|&i| at(c, i)).collect()),
        ..c.clone()
    };
    // The row keys of the leaf rows, typed and formatted as their source columns: a total writes "Total" into a key
    // column, which turns a date or number field to text in the full pivot, and the leaves have no total among them.
    let row_fields_src: Vec<&str> =
        layout["rowFields"].as_array().map_or(Vec::new(), |a| a.iter().filter_map(Json::as_str).collect());
    let key_columns: Vec<FrameColumn> = Vec::from_fn(keys, |k| {
        let source = src.columns.iter().find(|c| Some(c.name.as_str()) == row_fields_src.get(k).copied());
        let cells = leaf_rows
            .iter()
            .map(|&i| {
                rows[i]["tuple"].as_array().and_then(|t| t.get(k)).map_or(FrameCell::Null, crate::wire::decode_cell)
            })
            .collect();
        let mut col =
            FrameColumn::new(full.columns[k].name.clone(), source.map_or(full.columns[k].ty, |c| c.ty), cells);
        col.format = source.and_then(|c| c.format.clone());
        col
    });
    let key_cols = || key_columns.iter().cloned();

    let plain = FrameValue {
        columns: key_cols().chain(leaf_cols.iter().map(|&j| pick(&full.columns[keys + j], &leaf_rows))).collect(),
    };
    let unit_json = |c: &FrameColumn| c.unit.as_ref().map_or(Json::Null, |u| u.to_json());
    let totals = json!({
        "rows": total_rows.iter().map(|&i| json!({
            "index": i,
            "cells": full.columns.iter().map(|c| encode_cell(&at(c, i))).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "cols": total_cols.iter().map(|&j| {
            let c = &full.columns[j];
            json!({
                "index": j, "name": c.name, "type": c.ty.as_str(), "unit": unit_json(c),
                "values": c.values.iter().map(encode_cell).collect::<Vec<_>>(),
            })
        }).collect::<Vec<_>>(),
    });
    // One row per leaf: a leaf whose values are listed takes several, its totals on the first.
    let firsts: Vec<usize> = (0..leaf_rows.len()).filter(|&k| rows[leaf_rows[k]]["nth"].is_null()).collect();
    let first_rows: Vec<usize> = firsts.iter().map(|&k| leaf_rows[k]).collect();
    let row_totals = FrameValue {
        columns: key_cols()
            .map(|c| pick(&c, &firsts))
            .chain(total_cols.iter().map(|&j| pick(&full.columns[j], &first_rows)))
            .collect(),
    };

    // Column Totals: the leaf column items as rows. A key column per column field, as its column types it; the value's
    // name where there are several; then one column per total row, named as the row reads ("East | Total", "Grand Total").
    let col_fields: Vec<&str> =
        layout["colFields"].as_array().map_or(Vec::new(), |a| a.iter().filter_map(Json::as_str).collect());
    let values: Vec<&str> =
        layout["values"].as_array().map_or(Vec::new(), |a| a.iter().filter_map(Json::as_str).collect());
    let src_col = |name: &str| src.columns.iter().find(|c| c.name == name);
    let mut ct: Vec<FrameColumn> = Vec::new();
    for (q, name) in col_fields.iter().enumerate() {
        let ty = src_col(name).map_or(FrameColType::String, |c| c.ty);
        let cells = leaf_cols
            .iter()
            .map(|&j| {
                cols[j]["tuple"].as_array().and_then(|t| t.get(q)).map_or(FrameCell::Null, crate::wire::decode_cell)
            })
            .collect();
        let mut col = FrameColumn::new(*name, ty, cells);
        col.format = src_col(name).and_then(|c| c.format.clone());
        ct.push(col);
    }
    if values.len() > 1 {
        let cells = leaf_cols
            .iter()
            .map(|&j| {
                let v = cols[j]["value"].as_u64().unwrap_or(0) as usize;
                // Captioned as the value's own columns are; a calculated field by its name.
                let func = layout["funcs"].get(v).and_then(|f| serde_json::from_value::<AggOp>(f.clone()).ok());
                values.get(v).map_or(FrameCell::Null, |n| match func {
                    Some(op) => FrameCell::str(&value_header(op, n)),
                    None => FrameCell::str(n),
                })
            })
            .collect();
        ct.push(FrameColumn::new("Value", FrameColType::String, cells));
    }
    let row_fields: Vec<&str> =
        layout["rowFields"].as_array().map_or(Vec::new(), |a| a.iter().filter_map(Json::as_str).collect());
    let mut names: Vec<String> = Vec::new();
    for &i in &total_rows {
        let r = &rows[i];
        let name = if r["kind"].as_str() == Some("grand") {
            "Grand Total".to_string()
        } else {
            let fill = r["fill"].as_u64().unwrap_or(0) as usize;
            let tuple = r["tuple"].as_array().cloned().unwrap_or_default();
            let mut parts: Vec<String> = tuple
                .iter()
                .take(fill)
                .enumerate()
                .map(|(k, x)| {
                    let cell = crate::wire::decode_cell(x);
                    match row_fields.get(k).and_then(|n| src_col(n)) {
                        Some(col) if col.ty == FrameColType::Date && !cell.is_null() => key_text(col, &cell),
                        _ => js_string(&cell).into_owned(),
                    }
                })
                .collect();
            parts.push("Total".to_string());
            parts.join(" | ")
        };
        names.push(name);
    }
    let names = make_headers(&names, names.len());
    for (n, &i) in total_rows.iter().enumerate() {
        let from: Vec<&FrameColumn> = leaf_cols.iter().map(|&j| &full.columns[keys + j]).collect();
        let ty = if !from.is_empty() && from.iter().all(|c| c.ty == FrameColType::Date) {
            FrameColType::Date
        } else if !from.is_empty() && from.iter().all(|c| c.ty == FrameColType::String) {
            FrameColType::String
        } else {
            FrameColType::Number
        };
        ct.push(FrameColumn::new(names[n].clone(), ty, from.iter().map(|c| at(c, i)).collect()));
    }
    PivotSplit { plain, totals, row_totals, col_totals: FrameValue { columns: ct } }
}

// ─── Append / bind ──────────────────────────────────────────────────────────────

pub fn append_frames(frames: &[&FrameValue]) -> Res<FrameValue> {
    let mut names: Vec<String> = Vec::new();
    let mut type_of: HashMap<String, FrameColType> = HashMap::new();
    for f in frames {
        for c in &f.columns {
            match type_of.get(&c.name) {
                None => {
                    type_of.insert(c.name.clone(), c.ty);
                    names.push(c.name.clone());
                }
                Some(&existing) if existing != c.ty => {
                    return Err(sol_error(
                        ErrorCode::Type,
                        format!(
                            "append: column \"{}\" is {} in one frame and {} in another",
                            c.name,
                            existing.as_str(),
                            c.ty.as_str()
                        ),
                    ));
                }
                _ => {}
            }
        }
    }
    Ok(frame(
        names
            .into_iter()
            .map(|name| {
                let mut values = Vec::new();
                for f in frames {
                    let col = f.columns.iter().find(|c| c.name == name);
                    let rows = frame_row_count(f);
                    for i in 0..rows {
                        values.push(col.map_or(FrameCell::Null, |c| c.cell_at(i).clone()));
                    }
                }
                let ty = type_of[&name];
                let held: Vec<&FrameColumn> =
                    frames.iter().filter_map(|f| f.columns.iter().find(|c| c.name == name)).collect();
                let unit =
                    held[0].unit.clone().filter(|u| held.iter().all(|c| same_column_unit(c.unit.as_deref(), Some(u))));
                let format = held[0].format.clone().filter(|_| held.iter().all(|c| c.format == held[0].format));
                FrameColumn { unit, format, ..FrameColumn::new(name, ty, values) }
            })
            .collect(),
    ))
}

pub fn bind_columns(frames: &[&FrameValue]) -> FrameValue {
    let rows = frames.iter().map(|f| frame_row_count(f)).max().unwrap_or(0);
    let all: Vec<&FrameColumn> = frames.iter().flat_map(|f| f.columns.iter()).collect();
    let names = make_headers(&all.iter().map(|c| c.name.clone()).collect::<Vec<_>>(), all.len());
    frame(
        all.iter()
            .zip(names)
            .map(|(c, name)| FrameColumn { name, ..c.with_values(Vec::from_fn(rows, |r| c.cell_at(r).clone())) })
            .collect(),
    )
}

/// An op as the TS writes it, its `kind` beside its fields. The derived internally tagged form buffers the whole op
/// before reading it; this moves `kind` out to the external tag instead.
pub struct TaggedOp(pub FrameOp);

impl<'de> Deserialize<'de> for TaggedOp {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        use serde::de::Error;
        let Json::Object(mut fields) = Json::deserialize(d)? else {
            return Err(D::Error::custom("an op is an object"));
        };
        let Some(Json::String(kind)) = fields.remove("kind") else {
            return Err(D::Error::custom("an op names its kind"));
        };
        let mut outer = serde_json::Map::new();
        outer.insert(kind, Json::Object(fields));
        serde_json::from_value(Json::Object(outer)).map(TaggedOp).map_err(D::Error::custom)
    }
}

pub fn apply_verb(f: &FrameValue, op: &FrameOp) -> Res<FrameValue> {
    match op {
        FrameOp::Select { columns } => select_columns(f, columns),
        FrameOp::Drop { columns } => Ok(drop_columns(f, columns)),
        FrameOp::Rename { map } => Ok(rename_columns(f, map)),
        FrameOp::Sort { by, dir } => sort_by_column(f, by, *dir),
        FrameOp::Distinct { columns } => distinct_rows(f, columns.as_deref()),
        FrameOp::Head { n } => Ok(head_rows(f, *n)),
        FrameOp::Filter { column, op, value, match_case } => {
            filter_rows(f, column, *op, value, match_case.unwrap_or(false))
        }
        FrameOp::FilterMulti { combine, conditions, complement } => {
            filter_rows_multi(f, *combine, conditions, complement.unwrap_or(false))
        }
        FrameOp::GroupBy { keys, aggs } => group_by_frame(f, keys, aggs),
        FrameOp::Unpivot { id_columns, value_columns, variable_name, value_name } => {
            unpivot_frame(f, id_columns, value_columns, variable_name.as_deref(), value_name.as_deref())
        }
        FrameOp::Window(spec) => window_frame(f, spec),
        FrameOp::Pivot(spec) => pivot_frame(f, spec).map(|(out, _)| out),
        FrameOp::FillBlanks { columns, dir } => fill_blanks(f, columns, *dir),
        FrameOp::ReplaceValues { column, find, replace_with, mode, match_case } => {
            replace_values(f, column, find, replace_with, *mode, *match_case)
        }
        FrameOp::SliceRows { mode, n, to } => Ok(slice_rows(f, *mode, *n, *to)),
        FrameOp::DropBlankRows { mode } => Ok(drop_blank_rows(f, *mode)),
        FrameOp::AddIndex { name, start } => Ok(add_index_column(f, name, *start)),
        FrameOp::SplitColumn { column, delimiter, into } => split_column(f, column, delimiter, into.as_deref()),
        FrameOp::MergeColumns { columns, separator, name } => merge_columns(f, columns, separator, name),
        FrameOp::Formats { formats } => Ok(with_formats(f, formats)),
    }
}

// ─── Cleaning ───────────────────────────────────────────────────────────────────

pub fn fill_blanks(f: &FrameValue, columns: &[String], dir: FillDir) -> Res<FrameValue> {
    let targets: HashSet<String> = if columns.is_empty() {
        f.columns.iter().map(|c| c.name.clone()).collect()
    } else {
        columns.iter().map(|c| require_column(f, c).map(|c| c.name.clone())).collect::<Res<_>>()?
    };
    let cols = f
        .columns
        .iter()
        .map(|col| {
            if !targets.contains(&col.name) {
                return col.clone();
            }
            let mut values: Vec<FrameCell> = col.values.as_ref().clone();
            let mut carry = FrameCell::Null;
            let mut step = |v: &mut FrameCell| {
                if v.is_null() {
                    *v = carry.clone();
                } else {
                    carry = v.clone();
                }
            };
            if dir == FillDir::Down {
                values.iter_mut().for_each(&mut step);
            } else {
                values.iter_mut().rev().for_each(&mut step);
            }
            col.with_values(values)
        })
        .collect();
    Ok(frame(cols))
}

/// `undefined` (the column stays as it is) is `None`.
/// A date typed as text (15-Jan-2026, 2026-01-15), as a date column's cells hold it; a bare number is taken as the serial
/// the user wrote ([[C137]] datesNeverSerials: the user types dates, never serials, but a serial typed is still read).
fn date_text_serial(s: &str) -> Option<f64> {
    let t = trim_space(s);
    let n = decimal_from_text(t);
    if n.is_finite() {
        return Some(n);
    }
    match crate::excel_criteria::parse_date(t) {
        crate::excel_criteria::DateReading::Serial(d) => Some(d),
        _ => None,
    }
}

/// The replacement as a cell of the column's type; text the type can't read is written as NaN, as Frame Input reads it
/// ([[C58]] tableInputRawText), never skipped.
fn coerce_replacement(t: FrameColType, text: &str) -> FrameCell {
    let s = trim_space(text);
    if s.is_empty() {
        return FrameCell::Null;
    }
    match t {
        FrameColType::Number => {
            let n = decimal_from_text(s);
            FrameCell::Num(if n.is_finite() { n } else { f64::NAN })
        }
        FrameColType::Date => FrameCell::Num(date_text_serial(s).unwrap_or(f64::NAN)),
        FrameColType::Logical => match s.to_lowercase().as_str() {
            "true" | "1" => FrameCell::Bool(true),
            "false" | "0" => FrameCell::Bool(false),
            _ => FrameCell::Num(f64::NAN),
        },
        FrameColType::String => FrameCell::str(text),
    }
}

pub fn replace_values(
    f: &FrameValue,
    column: &str,
    find: &str,
    replace_with: &str,
    mode: ReplaceMode,
    match_case: bool,
) -> Res<FrameValue> {
    if find.is_empty() {
        return Ok(f.clone());
    }
    let target = trim_space(column);
    let targets: HashSet<String> = if target.is_empty() {
        f.columns.iter().map(|c| c.name.clone()).collect()
    } else {
        HashSet::from([require_column(f, target)?.name.clone()])
    };
    let find_num = decimal_from_text(find);
    let numeric_find = find_num.is_finite();
    let find_date = date_text_serial(find);
    let find_upper = find.to_uppercase();
    let cols = f
        .columns
        .iter()
        .map(|col| {
            if !targets.contains(&col.name) {
                return col.clone();
            }
            if mode == ReplaceMode::Substring {
                if col.ty != FrameColType::String {
                    return col.clone();
                }
                let values = col
                    .values
                    .iter()
                    .map(|v| {
                        if let FrameCell::Str(s) = v {
                            FrameCell::str(&if match_case {
                                s.replace(find, replace_with)
                            } else {
                                replace_caseless(s, find, replace_with)
                            })
                        } else {
                            v.clone()
                        }
                    })
                    .collect();
                return col.with_values(values);
            }
            let replacement = coerce_replacement(col.ty, replace_with);
            let values = col
                .values
                .iter()
                .map(|v| {
                    let hit = match v {
                        FrameCell::Null | FrameCell::Err(_) => false,
                        FrameCell::Num(n) if col.ty == FrameColType::Date => find_date == Some(*n),
                        FrameCell::Num(n) => numeric_find && *n == find_num,
                        FrameCell::Bool(b) => (if *b { "TRUE" } else { "FALSE" }) == find_upper,
                        FrameCell::Str(s) => {
                            if match_case {
                                s.as_ref() == find
                            } else {
                                lower_text(s) == lower_text(find)
                            }
                        }
                    };
                    if hit {
                        replacement.clone()
                    } else {
                        v.clone()
                    }
                })
                .collect();
            col.with_values(values)
        })
        .collect();
    Ok(frame(cols))
}

/// Every occurrence of `find` in `s`, ignoring case, replaced with `with`; the rest of `s` is kept as written.
fn replace_caseless(s: &str, find: &str, with: &str) -> String {
    let want: Vec<char> = find.chars().flat_map(char::to_lowercase).collect();
    if want.is_empty() {
        return s.to_string();
    }
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        let (mut j, mut k) = (i, 0);
        while k < want.len() && j < chars.len() {
            let lower: Vec<char> = chars[j].to_lowercase().collect();
            if !want[k..].starts_with(&lower) {
                break;
            }
            k += lower.len();
            j += 1;
        }
        if k == want.len() {
            out.push_str(with);
            i = j;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}

pub fn slice_bounds(rows: usize, mode: SliceMode, n: f64, to: Option<f64>) -> (usize, usize) {
    let big_n = trunc_count(n);
    let (start, mut end) = match mode {
        SliceMode::First => (0, rows.min(big_n)),
        SliceMode::Last => (rows.saturating_sub(big_n), rows),
        SliceMode::Skip => (rows.min(big_n), rows),
        SliceMode::Range => {
            let start = if n.is_nan() { 0 } else { trunc_count(n.trunc() - 1.0) };
            (start, rows.min(trunc_count(to.unwrap_or(n))))
        }
    };
    if end < start {
        end = start;
    }
    (start, end)
}

pub fn slice_rows(f: &FrameValue, mode: SliceMode, n: f64, to: Option<f64>) -> FrameValue {
    let (start, end) = slice_bounds(frame_row_count(f), mode, n, to);
    frame(
        f.columns
            .iter()
            .map(|c| {
                let len = c.values.len();
                let (s, e) = (start.min(len), end.min(len));
                c.with_values(c.values[s..e].to_vec())
            })
            .collect(),
    )
}

pub fn drop_blank_rows(f: &FrameValue, mode: BlankRows) -> FrameValue {
    let keep: Vec<usize> = (0..frame_row_count(f))
        .filter(|&i| {
            let blanks = f.columns.iter().filter(|c| matches!(c.cell_at(i), FrameCell::Null)).count();
            !(if mode == BlankRows::All { blanks == f.columns.len() } else { blanks > 0 })
        })
        .collect();
    reorder_rows(f, &keep)
}

/// Renamed columns with their names run through `make_headers`, so a clash gets a suffix.
fn with_unique_names(mut out: Vec<FrameColumn>) -> FrameValue {
    let unique = make_headers(&out.iter().map(|c| c.name.clone()).collect::<Vec<_>>(), out.len());
    for (c, name) in out.iter_mut().zip(unique) {
        c.name = name;
    }
    frame(out)
}

pub fn add_index_column(f: &FrameValue, name: &str, start: f64) -> FrameValue {
    let nm = match trim_space(name) {
        "" => "Index",
        t => t,
    };
    let index = FrameColumn::new(
        nm,
        FrameColType::Number,
        Vec::from_fn(frame_row_count(f), |i| FrameCell::Num(start + i as f64)),
    );
    with_unique_names(std::iter::once(index).chain(f.columns.iter().cloned()).collect())
}

pub fn split_column(f: &FrameValue, column: &str, delimiter: &str, names: Option<&[String]>) -> Res<FrameValue> {
    let col = require_column(f, column)?;
    if delimiter.is_empty() {
        return Ok(f.clone());
    }
    let idx = f.columns.iter().position(|c| std::ptr::eq(c, col)).unwrap_or(0);
    // Each cell's display text; a blank or an error splits into nothing.
    let texts: Vec<Option<String>> =
        col.values
            .iter()
            .map(|v| {
                if matches!(v, FrameCell::Null | FrameCell::Err(_)) {
                    None
                } else {
                    Some(format_frame_cell(col.ty, v))
                }
            })
            .collect();
    let parts: Vec<Vec<&str>> =
        texts.iter().map(|t| t.as_deref().map_or_default(|t| t.split(delimiter).collect())).collect();
    let n = parts.iter().map(Vec::len).max().unwrap_or(0);
    let new_cols = (0..n).map(|k| {
        let name = match names.and_then(|ns| ns.get(k)).map(|s| trim_space(s)) {
            Some(t) if !t.is_empty() => t.to_string(),
            _ => format!("{column} {}", k + 1),
        };
        let values = parts.iter().map(|p| p.get(k).map_or(FrameCell::Null, |s| FrameCell::Str(Rc::from(*s)))).collect();
        FrameColumn::new(name, FrameColType::String, values)
    });
    let out = f.columns[..idx].iter().cloned().chain(new_cols).chain(f.columns[idx + 1..].iter().cloned()).collect();
    Ok(with_unique_names(out))
}

pub fn merge_columns(f: &FrameValue, columns: &[String], separator: &str, name: &str) -> Res<FrameValue> {
    let sources: Vec<&FrameColumn> = columns.iter().map(|c| require_column(f, c)).collect::<Res<_>>()?;
    if sources.len() < 2 {
        return Err(sol_error(ErrorCode::Value, "Merge needs at least two columns"));
    }
    let values = Vec::from_fn(frame_row_count(f), |i| {
        let texts: Vec<Cow<str>> = sources
            .iter()
            .map(|c| match c.cell_at(i) {
                FrameCell::Null => Cow::Borrowed(""),
                v => Cow::Owned(format_frame_cell(c.ty, v)),
            })
            .collect();
        FrameCell::Str(Rc::from(texts.join(separator)))
    });
    let drop: HashSet<&str> = sources.iter().map(|c| c.name.as_str()).collect();
    let at = f.columns.iter().position(|c| c.name == sources[0].name).unwrap_or(0);
    let kept: Vec<&FrameColumn> = f.columns.iter().filter(|c| !drop.contains(c.name.as_str())).collect();
    let kept_before = f.columns[..at].iter().filter(|c| !drop.contains(c.name.as_str())).count();
    let merged = FrameColumn::new(
        match trim_space(name) {
            "" => "Merged",
            t => t,
        },
        FrameColType::String,
        values,
    );
    let out = kept[..kept_before]
        .iter()
        .map(|c| (*c).clone())
        .chain(std::iter::once(merged))
        .chain(kept[kept_before..].iter().map(|c| (*c).clone()))
        .collect();
    Ok(with_unique_names(out))
}

// ─── Window functions by group ──────────────────────────────────────────────────

pub const PCT_CHANGE_FROM_ZERO: &str = "Percent change from zero is undefined";
pub const ZERO_GROUP_TOTAL: &str = "The group total is 0";

impl WindowFn {
    /// Whether it reads a value column; the ranks and counters read only the order.
    fn reads_column(self) -> bool {
        !matches!(
            self,
            WindowFn::RowNumber
                | WindowFn::Rank
                | WindowFn::DenseRank
                | WindowFn::PercentRank
                | WindowFn::Ntile
                | WindowFn::CumCount
        )
    }

    /// Whether its column takes the unit of the column it reads.
    fn keeps_unit(self) -> bool {
        use WindowFn::*;
        matches!(
            self,
            CumSum
                | CumAvg
                | CumMin
                | CumMax
                | Lag
                | Lead
                | Diff
                | RollingSum
                | RollingAvg
                | RollingMin
                | RollingMax
                | GroupSum
                | GroupAvg
                | GroupMin
                | GroupMax
                | First
                | Last
        )
    }

    fn readings_refused(self) -> Option<&'static str> {
        match self {
            WindowFn::CumSum | WindowFn::RollingSum | WindowFn::GroupSum => Some(READINGS_ADD),
            WindowFn::Share | WindowFn::PctChange => Some(READINGS_SCALE),
            _ => None,
        }
    }
}

/// The window's order comparison: like types compare as themselves, mixed ones as their text.
fn window_cmp(a: &FrameCell, b: &FrameCell) -> Ordering {
    match (a, b) {
        (FrameCell::Num(x), FrameCell::Num(y)) => compare_numbers(*x, *y),
        (FrameCell::Str(x), FrameCell::Str(y)) => compare_strings(x, y),
        (FrameCell::Bool(x), FrameCell::Bool(y)) => x.cmp(y),
        _ => compare_text(&js_string(a), &js_string(b)),
    }
}

fn blank_key(k: &FrameCell) -> bool {
    k.is_null() || k.is_err() || is_nan_cell(k)
}

fn div0(msg: &str) -> FrameCell {
    FrameCell::err(sol_error(ErrorCode::DivZero, msg))
}

pub fn window_frame(f: &FrameValue, spec: &WindowSpec) -> Res<FrameValue> {
    let func =
        spec.fn_.known().map_err(|name| sol_error(ErrorCode::Value, format!("unknown window function \"{name}\"")))?;
    let n = frame_row_count(f);
    let key_cols: Vec<&FrameColumn> = spec.partition_by.iter().map(|k| require_column(f, k)).collect::<Res<_>>()?;
    let order_col = match &spec.order_by {
        Some(o) if !o.is_empty() => Some(require_column(f, o)?),
        _ => None,
    };
    let val_col =
        if func.reads_column() { Some(require_column(f, spec.column.as_deref().unwrap_or(""))?) } else { None };
    let big_n = round_half_up(spec.n.unwrap_or(1.0)).max(1.0);
    let big_n = if spec.n.is_some_and(f64::is_nan) { f64::NAN } else { big_n };
    let parts = buckets_of(n, &key_cols);
    let mut out: Vec<FrameCell> = vec![FrameCell::Null; n];
    for rows in parts {
        let ordered: Vec<usize> = match order_col {
            Some(oc) => {
                let desc = spec.order_dir == Some(SortDir::Desc);
                let (mut keyed, blanks): (Vec<usize>, Vec<usize>) =
                    rows.iter().partition(|&&i| !blank_key(oc.cell_at(i)));
                stable_sort_by(&mut keyed, |&i, &j| {
                    let c = window_cmp(oc.cell_at(i), oc.cell_at(j));
                    if desc {
                        c.reverse()
                    } else {
                        c
                    }
                });
                keyed.extend(blanks);
                keyed
            }
            None => rows,
        };
        let vals: Vec<FrameCell> =
            val_col.map_or_else(Vec::new, |vc| ordered.iter().map(|&i| vc.cell_at(i).clone()).collect());
        let err: Option<FrameCell> = vals.iter().find(|v| v.is_err()).cloned();
        let nums: Vec<Option<f64>> = vals
            .iter()
            .map(|v| match v {
                FrameCell::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
                FrameCell::Num(x) if !x.is_nan() => Some(*x),
                _ => None,
            })
            .collect();
        let present: Vec<f64> = nums.iter().flatten().copied().collect();
        let order_vals: Vec<&FrameCell> =
            order_col.map_or_else(Vec::new, |oc| ordered.iter().map(|&i| oc.cell_at(i)).collect());
        let m = ordered.len();
        let group_value = || -> FrameCell {
            if !matches!(
                func,
                WindowFn::GroupSum
                    | WindowFn::GroupAvg
                    | WindowFn::GroupMin
                    | WindowFn::GroupMax
                    | WindowFn::GroupCount
            ) {
                return FrameCell::Null;
            }
            if let Some(e) = &err {
                return e.clone();
            }
            if present.is_empty() {
                return if func == WindowFn::GroupCount { FrameCell::Num(0.0) } else { FrameCell::Null };
            }
            FrameCell::Num(match func {
                WindowFn::GroupSum => sum_of(&present),
                WindowFn::GroupAvg => sum_of(&present) / present.len() as f64,
                WindowFn::GroupMin => present[1..].iter().fold(present[0], |a, &b| if b < a { b } else { a }),
                WindowFn::GroupMax => present[1..].iter().fold(present[0], |a, &b| if b > a { b } else { a }),
                _ => present.len() as f64,
            })
        };
        let group_value = group_value();
        let total = sum_of(&present);
        let ranked = order_vals.iter().filter(|k| !blank_key(k)).count();
        let (mut run_start, mut dense) = (0usize, 0usize);
        let (mut cum_sum, mut cum_count, mut cum_min, mut cum_max) =
            (crate::exact_sum::ExactSum::default(), 0usize, f64::INFINITY, f64::NEG_INFINITY);
        // The window a rolling function reads: its exact sum and count, slid a row at a time, and the rows that can
        // still be its least or greatest, so each row costs the same however wide the window ([[engineering#Performance]] linearWork).
        let width = if big_n.is_nan() || big_n < 1.0 { 0 } else { big_n as usize };
        let mut roll_sum = crate::exact_sum::ExactSum::default();
        let mut roll_count = 0usize;
        // The running and the rolling numbers as written, brought up to date only when a total asks (`Written`).
        let (mut cum_written, mut cum_upto) = (crate::exact_sum::Written::default(), 0usize);
        let (mut roll_written, mut roll_from, mut roll_upto) = (crate::exact_sum::Written::default(), 0usize, 0usize);
        let num_at = |q: usize| nums.get(q).copied().flatten();
        let (mut lows, mut highs) = (std::collections::VecDeque::new(), std::collections::VecDeque::new());
        for p in 0..m {
            let row = ordered[p];
            if order_col.is_some() && (p == 0 || window_cmp(order_vals[p], order_vals[p - 1]) != Ordering::Equal) {
                run_start = p;
                dense += 1;
            }
            let x = nums.get(p).copied().flatten();
            if width > 0 {
                if let Some(x) = x {
                    roll_sum.add(x);
                    roll_count += 1;
                    while lows.back().is_some_and(|&q: &usize| num_at(q).is_some_and(|y| y > x)) {
                        lows.pop_back();
                    }
                    lows.push_back(p);
                    while highs.back().is_some_and(|&q: &usize| num_at(q).is_some_and(|y| y < x)) {
                        highs.pop_back();
                    }
                    highs.push_back(p);
                }
                if p >= width {
                    if let Some(y) = num_at(p - width) {
                        roll_sum.remove(y);
                        roll_count -= 1;
                    }
                    while lows.front().is_some_and(|&q| q + width <= p) {
                        lows.pop_front();
                    }
                    while highs.front().is_some_and(|&q| q + width <= p) {
                        highs.pop_front();
                    }
                }
            }
            if let Some(x) = x {
                cum_sum.add(x);
                cum_count += 1;
                if x < cum_min {
                    cum_min = x;
                }
                if x > cum_max {
                    cum_max = x;
                }
            }
            let pf = p as f64;
            let v: FrameCell = match func {
                WindowFn::RowNumber | WindowFn::CumCount => FrameCell::Num(pf + 1.0),
                WindowFn::Rank | WindowFn::DenseRank | WindowFn::PercentRank => {
                    if order_col.is_none() {
                        FrameCell::Num(if func == WindowFn::PercentRank {
                            if m > 1 {
                                pf / (m - 1) as f64
                            } else {
                                0.0
                            }
                        } else {
                            pf + 1.0
                        })
                    } else if blank_key(order_vals[p]) {
                        FrameCell::Null
                    } else {
                        FrameCell::Num(match func {
                            WindowFn::DenseRank => dense as f64,
                            WindowFn::Rank => run_start as f64 + 1.0,
                            _ => {
                                if ranked > 1 {
                                    run_start as f64 / (ranked - 1) as f64
                                } else {
                                    0.0
                                }
                            }
                        })
                    }
                }
                WindowFn::Ntile => FrameCell::Num(((pf * big_n) / m as f64).floor() + 1.0),
                WindowFn::CumSum | WindowFn::CumAvg | WindowFn::CumMin | WindowFn::CumMax => match (&err, x) {
                    (Some(e), _) => e.clone(),
                    (None, None) => FrameCell::Null,
                    (None, Some(_)) => FrameCell::Num(match func {
                        WindowFn::CumSum | WindowFn::CumAvg => {
                            let total = cum_sum.total_by(|| {
                                nums[cum_upto..=p].iter().flatten().for_each(|&y| cum_written.add(y));
                                cum_upto = p + 1;
                                cum_written.cancels()
                            });
                            if func == WindowFn::CumSum {
                                total
                            } else {
                                total / cum_count as f64
                            }
                        }
                        WindowFn::CumMin => cum_min,
                        _ => cum_max,
                    }),
                },
                WindowFn::Lag => {
                    if pf - big_n >= 0.0 {
                        vals[p - big_n as usize].clone()
                    } else {
                        FrameCell::Null
                    }
                }
                WindowFn::Lead => {
                    if pf + big_n < m as f64 {
                        vals[p + big_n as usize].clone()
                    } else {
                        FrameCell::Null
                    }
                }
                WindowFn::Diff | WindowFn::PctChange => {
                    let prev = if p >= 1 { nums[p - 1] } else { None };
                    match (&err, x, prev) {
                        (Some(e), _, _) => e.clone(),
                        (None, Some(x), Some(prev)) => {
                            if func == WindowFn::Diff {
                                FrameCell::Num(x - prev)
                            } else if prev == 0.0 {
                                div0(PCT_CHANGE_FROM_ZERO)
                            } else {
                                FrameCell::Num((x - prev) / prev)
                            }
                        }
                        _ => FrameCell::Null,
                    }
                }
                WindowFn::RollingSum | WindowFn::RollingAvg | WindowFn::RollingMin | WindowFn::RollingMax => {
                    if let Some(e) = &err {
                        e.clone()
                    } else if pf < big_n - 1.0 || x.is_none() {
                        FrameCell::Null
                    } else {
                        let at = |q: Option<&usize>, empty: f64| q.and_then(|&q| num_at(q)).unwrap_or(empty);
                        let (lo, hi) = (at(lows.front(), f64::INFINITY), at(highs.front(), f64::NEG_INFINITY));
                        let from = p + 1 - width;
                        let sum = roll_sum.total_by(|| {
                            if roll_upto <= from {
                                roll_written = crate::exact_sum::Written::default();
                                (roll_from, roll_upto) = (from, from);
                            }
                            nums[roll_from..from].iter().flatten().for_each(|&y| roll_written.remove(y));
                            nums[roll_upto..=p].iter().flatten().for_each(|&y| roll_written.add(y));
                            (roll_from, roll_upto) = (from, p + 1);
                            roll_written.cancels()
                        });
                        let count = roll_count;
                        FrameCell::Num(match func {
                            WindowFn::RollingSum => sum,
                            WindowFn::RollingAvg => sum / count as f64,
                            WindowFn::RollingMin => lo,
                            _ => hi,
                        })
                    }
                }
                WindowFn::GroupSum
                | WindowFn::GroupAvg
                | WindowFn::GroupMin
                | WindowFn::GroupMax
                | WindowFn::GroupCount => group_value.clone(),
                WindowFn::Share => match (&err, x) {
                    (Some(e), _) => e.clone(),
                    (None, None) => FrameCell::Null,
                    (None, Some(x)) => {
                        if total == 0.0 {
                            div0(ZERO_GROUP_TOTAL)
                        } else {
                            FrameCell::Num(x / total)
                        }
                    }
                },
                WindowFn::First => err.clone().unwrap_or_else(|| vals.first().cloned().unwrap_or(FrameCell::Null)),
                WindowFn::Last => {
                    err.clone().unwrap_or_else(|| if vals.is_empty() { FrameCell::Null } else { vals[m - 1].clone() })
                }
            };
            out[row] = v;
        }
    }
    let out_type = match val_col {
        Some(vc) if matches!(func, WindowFn::Lag | WindowFn::Lead | WindowFn::First | WindowFn::Last) => vc.ty,
        Some(vc) if vc.ty == FrameColType::Date && func.keeps_dates() => FrameColType::Date,
        _ => FrameColType::Number,
    };
    let trimmed = trim_space(&spec.as_);
    let name = if trimmed.is_empty() { func.as_str().to_string() } else { trimmed.to_string() };
    let delta = if func == WindowFn::Diff { Some(1) } else { None };
    let plan = match val_col {
        Some(vc) => dates_plan(Some(vc.ty), func.readings_refused())
            .unwrap_or_else(|| reading_plan(vc.unit.as_deref(), func.readings_refused(), delta)),
        None => ReadingPlan::Identity,
    };
    let unit = spec
        .column
        .as_ref()
        .and_then(|n| f.columns.iter().find(|c| &c.name == n))
        .and_then(|c| plan_unit(c.unit.as_ref(), func.readings_refused().is_some(), delta, func.keeps_unit()));
    let mut columns: Vec<FrameColumn> = f.columns.iter().filter(|c| c.name != name).cloned().collect();
    columns.push(FrameColumn::new(name, out_type, out.into_iter().map(|v| plan.cell(v)).collect()).with_unit(unit));
    Ok(frame(columns))
}
