// [[C130]] rustCore, [[D99]] rustIsSpec, [[C15]] matricesInFormulas
//! The array-aware evaluator: a formula over named values, the Expression card's
//! core. A value is a JS value: a list is an array, a matrix an array of arrays, a LAMBDA a `V::Lambda`.

use crate::excel_formula::cell_to_v;
use std::cell::{Cell, RefCell};
use std::mem::DropGuard;
use std::rc::Rc;

use crate::frame::FrameColumn;

use crate::error_value::{sol_error, ErrorCode};
use crate::excel_formula::{apply_op, call_caught, constant_value, guard, lowered, Refusal, Role};
use crate::excel_formula::{Ast, BinOp, UnaryOp};
use crate::excel_functions::{fx_error_to_sol, is_ported, V};
use rustc_hash::FxHashMap;

pub type Env = FxHashMap<String, V>;

/// A LAMBDA value: its parameters, body and the names it closed over; or a function named bare (`eta`).
#[derive(Debug, Default)]
pub struct LambdaV {
    pub params: Vec<String>,
    pub body: Option<Rc<Ast>>,
    pub env: Rc<Env>,
    pub eta: Option<String>,
    /// A wired LAMBDA (a LAMBDA card's value): its body runs over its parameters and these captures alone
    /// (`compilePositional`), whose values `env` holds; inside a computed column a capture naming a column reads it.
    pub captured: Option<Vec<String>>,
    /// A wired LAMBDA's body as written: what it crosses back to the TS as, which compiles its `fn` from it.
    pub src: Option<String>,
    /// A wired LAMBDA's captured values with their units (`capturedValues`), beside `captured`; `env` holds the values
    /// the body reads for them (`readValues`), unit-blind.
    pub units: Vec<V>,
    /// The LAMBDA card's notes on its variables (`descriptions`).
    pub descriptions: Option<Rc<serde_json::Value>>,
    /// The captures its card left empty, neither wired nor typed (`empty`): each reads 0, and a reader that binds a
    /// capture by name (a calculated field's column) can tell a name that found nothing from a value of its own.
    pub empty: Vec<String>,
}

use crate::value_kinds::MAX_GENERATED;

/// A function's dispatch facts, frozen into data/call_traits.json. Its per-position lists
/// hold only their head; past it they repeat with period two.
#[derive(serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Traits {
    pub kind: Kind,
    pub prep: Prep,
    pub inspects_null: bool,
    pub nullable_ok: bool,
    pub free: bool,
    pub matrix_args: bool,
    pub known: bool,
    pub checks_cx: bool,
    pub resolves: bool,
    #[serde(default)]
    pub refusal: Option<Refusal>,
    /// The function takes at least one argument, so empty parentheses read as an empty first argument ([[D96]]
    /// emptySlotShowsItsValue).
    #[serde(default)]
    pub needs_arg: bool,
    /// The most arguments the function takes, where it has a bound; past it the call is `#SYNTAX!`, as Excel refuses it.
    #[serde(default)]
    pub max_args: Option<usize>,
    roles: Vec<Option<Role>>,
    blanks: Vec<serde_json::Value>,
    scalar: Vec<bool>,
    /// The name's facts the call path reads on every row, resolved once as the table loads ([[engineering#Performance]] linearWork).
    #[serde(skip)]
    pub fast: Fast,
}

/// How a call reads its arguments.
#[derive(serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Broadcast,
    Whole,
    Range,
    Handler,
}

/// How a range call readies its lists before the body reads them (`prep_range_args`).
#[derive(serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Prep {
    /// Blanks drop.
    Default,
    /// Blanks read 0.
    Zero,
    /// A position blank in any list drops from every list.
    Paired,
    /// The lists as they come.
    Raw,
    /// As they come, and a matrix among them is refused.
    Positional,
}

/// A name's facts beside its traits: `ETA_HOSTS`, `LAMBDA_HOSTS`, `MEMO_SHAPERS`, `BRANCH_SELECTORS`, and whether the
/// core carries its body.
#[derive(Debug, Default)]
pub struct Fast {
    pub eta_host: bool,
    pub lambda_host: bool,
    pub memo_shaper: bool,
    pub ported: bool,
    pub selects: Option<fn(usize) -> bool>,
    /// A range body that takes each argument in its place (`reads_lists`).
    pub reads_lists: bool,
    /// A body that reads a matrix (`reads_matrices`).
    pub reads_matrices: bool,
}

fn periodic<T>(xs: &[T], i: usize) -> Option<&T> {
    let n = xs.len();
    if i < n || n < 2 {
        return xs.get(i);
    }
    xs.get(if (i - n).is_multiple_of(2) { n - 2 } else { n - 1 })
}

impl Traits {
    pub fn role(&self, i: usize) -> Option<&Role> {
        periodic(&self.roles, i).and_then(Option::as_ref)
    }
    fn has_roles(&self) -> bool {
        self.roles.iter().any(Option::is_some)
    }
    /// An empty slot's reading, where the blank-slot pass sets one.
    fn blank(&self, i: usize) -> Option<&serde_json::Value> {
        periodic(&self.blanks, i).filter(|v| !v.is_null())
    }
    fn scalar(&self, i: usize) -> bool {
        periodic(&self.scalar, i).copied().unwrap_or(false)
    }
}

thread_local! {
    static TRAITS: FxHashMap<String, Rc<Traits>> = serde_json::from_str::<FxHashMap<String, Traits>>(include_str!("../data/call_traits.json"))
        .expect("data/call_traits.json reads")
        .into_iter()
        .map(|(k, mut v)| {
            v.fast = Fast {
                eta_host: ETA_HOSTS.contains(&k.as_str()),
                lambda_host: LAMBDA_HOSTS.contains(&k.as_str()),
                memo_shaper: MEMO_SHAPERS.contains(&k.as_str()),
                ported: is_ported(&k),
                selects: branch_selector(&k),
                reads_lists: crate::excel_functions::reads_lists(&k),
                reads_matrices: crate::excel_functions::reads_matrices(&k),
            };
            (k, Rc::new(v))
        })
        .collect();
}

/// The names the call table resolves, sorted: with `callable`, only those no refusal blocks (a retired spelling
/// resolves, so a bare one is that function, but answers its #NAME? when called).
pub fn function_names(callable: bool) -> Vec<String> {
    let mut names: Vec<String> = TRAITS.with(|t| {
        t.iter().filter(|(_, v)| v.resolves && (!callable || v.refusal.is_none())).map(|(k, _)| k.clone()).collect()
    });
    names.sort();
    names
}

/// The facts of an uppercased function name, if it is one.
pub fn traits(name: &str) -> Option<Rc<Traits>> {
    TRAITS.with(|t| t.get(name).cloned())
}

fn is_arr(v: &V) -> bool {
    matches!(v, V::List(_))
}

fn is_matrix(v: &V) -> bool {
    matches!(v, V::List(l) if matches!(l.first(), Some(V::List(_))))
}

fn rank_of(v: &V) -> u8 {
    if is_matrix(v) {
        2
    } else if is_arr(v) {
        1
    } else {
        0
    }
}

fn is_missing(v: &V) -> bool {
    matches!(v, V::Null)
}

fn contains_cx(a: &V) -> bool {
    match a {
        V::Cx(..) => true,
        V::List(l) => l.iter().any(|v| match v {
            V::List(r) => r.iter().any(|x| matches!(x, V::Cx(..))),
            other => matches!(other, V::Cx(..)),
        }),
        _ => false,
    }
}

pub(crate) fn too_deep(v: &V) -> bool {
    match v {
        V::List(rows) if is_matrix(v) => rows.iter().any(|r| matches!(r, V::List(cells) if cells.iter().any(is_arr))),
        _ => false,
    }
}

fn collapse_singleton_rank(v: &V) -> V {
    match v {
        V::List(rows) if is_matrix(v) => match (rows.len(), &rows[0]) {
            (1, V::List(r)) if r.len() == 1 => r[0].clone(),
            _ => v.clone(),
        },
        V::List(l) if l.len() == 1 && !is_arr(&l[0]) => l[0].clone(),
        other => other.clone(),
    }
}

/// The length a JS row reports: a non-array row has none, which no index is below.
fn row_len(r: &V) -> Option<usize> {
    if let V::List(cells) = r {
        Some(cells.len())
    } else {
        None
    }
}

/// The arguments a broadcast function reads whole: a list there is one value, never mapped over.
fn whole_positions(name: &str) -> &'static [usize] {
    match name {
        "WORKDAY" | "NETWORKDAYS" => &[2],
        "WORKDAY.INTL" | "NETWORKDAYS.INTL" => &[3],
        "TEXTSPLIT" => &[1, 2],
        "TEXTAFTER" | "TEXTBEFORE" => &[1],
        _ => &[],
    }
}

/// The function over each cell of its arguments, by the broadcast-rules table.
pub fn map_cells(argv: &[V], cell: &mut dyn FnMut(&[V]) -> V) -> V {
    if argv.iter().any(too_deep) {
        return V::err(sol_error(
            ErrorCode::Shape,
            "A value nested deeper than a 2-D matrix isn't a thing formulas compute on",
        ));
    }
    let args: Vec<V> = argv.iter().map(collapse_singleton_rank).collect();
    let rank = args.iter().map(rank_of).max().unwrap_or(0);
    if rank == 0 {
        return cell(&args);
    }
    if rank == 1 {
        let len = args.iter().filter_map(|a| if let V::List(l) = a { Some(l.len()) } else { None }).max().unwrap_or(0);
        let mut out = Vec::with_capacity(len);
        let mut ops = Vec::with_capacity(args.len());
        for i in 0..len {
            if args.iter().any(|a| matches!(a, V::List(l) if i >= l.len())) {
                out.push(V::Null);
                continue;
            }
            ops.clear();
            ops.extend(args.iter().map(|a| if let V::List(l) = a { l[i].clone() } else { a.clone() }));
            out.push(cell(&ops));
        }
        return V::List(Rc::new(out));
    }
    let rows = args
        .iter()
        .filter(|a| is_matrix(a))
        .filter_map(|m| if let V::List(r) = m { Some(r.len()) } else { None })
        .max()
        .unwrap_or(0);
    let col_singleton: Vec<bool> = args
        .iter()
        .map(|a| is_matrix(a) && matches!(a, V::List(rs) if rs.iter().all(|r| row_len(r) == Some(1))))
        .collect();
    // `Math.max` over a row with no length is NaN, which no column index is below.
    let mut cols: Option<usize> = Some(1);
    for (k, a) in args.iter().enumerate() {
        let w = match a {
            V::List(rs) if is_matrix(a) => {
                if col_singleton[k] {
                    Some(1)
                } else {
                    rs.iter().try_fold(0usize, |n, r| row_len(r).map(|l| n.max(l)))
                }
            }
            V::List(l) => Some(l.len()),
            _ => Some(1),
        };
        cols = match (cols, w) {
            (Some(c), Some(w)) => Some(c.max(w)),
            _ => None,
        };
    }
    let cols = cols.unwrap_or(0);
    let cell_at = |k: usize, i: usize, j: usize| -> Option<V> {
        let a = &args[k];
        match a {
            V::List(rs) if is_matrix(a) => {
                let ri = if rs.len() == 1 { 0 } else { i };
                let row = rs.get(ri)?;
                let cj = if col_singleton[k] { 0 } else { j };
                if let V::List(cells) = row {
                    cells.get(cj).cloned()
                } else {
                    None
                }
            }
            V::List(l) => l.get(j).cloned(),
            other => Some(other.clone()),
        }
    };
    let mut out = Vec::with_capacity(rows);
    let mut ops = Vec::with_capacity(args.len());
    for i in 0..rows {
        let mut row = Vec::with_capacity(cols);
        for j in 0..cols {
            ops.clear();
            for k in 0..args.len() {
                match cell_at(k, i, j) {
                    Some(v) => ops.push(v),
                    None => break,
                }
            }
            row.push(if ops.len() == args.len() { cell(&ops) } else { V::Null });
        }
        out.push(V::List(Rc::new(row)));
    }
    V::List(Rc::new(out))
}

/// A complex number as text, at four digits.
pub(crate) fn format_cx(re: f64, im: f64) -> String {
    let fmt = |n: f64| {
        if n.fract() == 0.0 && n.is_finite() {
            crate::jsnum::number_to_string(n)
        } else {
            let s = crate::jsnum::fixed_text(n, 4.0).unwrap_or_default();
            // `.replace(/\.?0+$/, "")`
            let t = s.trim_end_matches('0');
            if t.len() < s.len() {
                t.trim_suffix('.').to_string()
            } else {
                s
            }
        }
    };
    if re.is_nan() || im.is_nan() {
        return "NaN".into();
    }
    let r = fmt(re);
    let ia = im.abs();
    let i = if ia == 1.0 { "i".to_string() } else { format!("{}i", fmt(ia)) };
    if im == 0.0 {
        return r;
    }
    if re == 0.0 {
        return if im < 0.0 { format!("-{i}") } else { i };
    }
    if im < 0.0 {
        format!("{r} - {i}")
    } else {
        format!("{r} + {i}")
    }
}

fn apply_cx_op(op: BinOp, a: &V, b: &V) -> V {
    match op {
        BinOp::Concat => {
            let s = |v: &V| match v {
                V::Cx(re, im) => format_cx(*re, *im),
                V::Bool(b) => (if *b { "TRUE" } else { "FALSE" }).to_string(),
                V::Num(n) => crate::excel_formula::number_to_text(*n),
                other => crate::excel_functions::value_text(other),
            };
            V::Str(Rc::from(s(a) + &s(b)))
        }
        BinOp::Eq | BinOp::Ne | BinOp::Lt | BinOp::Gt | BinOp::Le | BinOp::Ge => crate::compare::compare(op, a, b),
        BinOp::Add | BinOp::Sub | BinOp::Mul | BinOp::Div | BinOp::Pow => V::err(sol_error(
            ErrorCode::Type,
            "Operators don't work on complex numbers. Use IMSUM, IMSUB, IMPRODUCT or IMDIV",
        )),
    }
}

/// With complex and LAMBDA operands caught first.
fn op2(op: BinOp, a: &V, b: &V) -> V {
    if a.is_err() {
        return a.clone();
    }
    if b.is_err() {
        return b.clone();
    }
    if is_missing(a) || is_missing(b) {
        return V::Null;
    }
    if matches!(op, BinOp::Eq | BinOp::Ne | BinOp::Lt | BinOp::Gt | BinOp::Le | BinOp::Ge) {
        return crate::compare::compare(op, a, b);
    }
    if matches!(a, V::Cx(..)) || matches!(b, V::Cx(..)) {
        return apply_cx_op(op, a, b);
    }
    if matches!(a, V::Lambda(_)) || matches!(b, V::Lambda(_)) {
        return V::err(sol_error(
            ErrorCode::Type,
            "A LAMBDA isn't a value. Call it with (…) or pass it to MAP, REDUCE and the other helpers",
        ));
    }
    if let Some(r) = crate::date_values::date_op(op, a, b) {
        return r;
    }
    apply_op(op, a, b)
}

/// `-x`, `+x`: JavaScript's unary coercion, which never reads text ([[C10]] socketLattice).
fn js_unary(v: &V) -> f64 {
    crate::excel_functions::num_blank_zero(if matches!(v, V::Null) { &V::Undef } else { v })
}

/// The answer an operator gives text ([[C10]] socketLattice).
fn text_operand() -> V {
    V::err(sol_error(
        ErrorCode::Value,
        "Arithmetic needs numbers. Join text with &, or read a number from text with NUMBERVALUE",
    ))
}

const ETA_HOSTS: [&str; 6] = ["MAP", "BYROW", "BYCOL", "REDUCE", "SCAN", "GROUPBY"];
const LAMBDA_HOSTS: [&str; 7] = ["MAP", "BYROW", "BYCOL", "REDUCE", "SCAN", "MAKEARRAY", "GROUPBY"];

/// A column a row formula reads as values (`RowColumn`): a Cube's, whose rows may hold lists, each row's value and,
/// where it isn't simply its rows, its whole read ([[C22]] rowFormulaRefs).
#[derive(Clone, Debug)]
pub struct RowColumn {
    pub name: String,
    pub values: Vec<V>,
    pub whole: Option<V>,
}

/// The columns a computed column reads: a frame's cells, or columns read as values.
pub enum Table<'a> {
    Frame(&'a crate::frame::FrameValue),
    Rows(Vec<&'a RowColumn>),
}

#[derive(Clone, Copy)]
enum Col<'a> {
    Frame(&'a FrameColumn),
    Row(&'a RowColumn),
}

impl Col<'_> {
    /// `c.values[i] ?? null`.
    fn cell(&self, i: usize) -> V {
        match self {
            Col::Frame(c) => frame_cell_v(c, i),
            Col::Row(c) => match c.values.get(i) {
                None | Some(V::Undef) => V::Null,
                Some(v) => v.clone(),
            },
        }
    }

    fn name(&self) -> &str {
        match self {
            Col::Frame(c) => &c.name,
            Col::Row(c) => &c.name,
        }
    }
}

/// A frame cell as a formula reads it: a Date column's cell is a date ([[D114]] dateIsAKind).
fn frame_cell_v(c: &FrameColumn, i: usize) -> V {
    match (c.ty, c.cell_at(i)) {
        (crate::frame::FrameColType::Date, crate::frame::FrameCell::Num(n)) => V::Date(*n),
        (_, cell) => cell_to_v(cell),
    }
}

/// A computed column's row: what `@name`, `[name]` and ROW() read.
pub struct RowCtx<'a> {
    cols: FxHashMap<&'a str, Col<'a>>,
    alias: FxHashMap<String, String>,
    reserved: Vec<String>,
    rows: usize,
    cursor: Cell<usize>,
    wholes: RefCell<FxHashMap<String, V>>,
    /// `sideValue(name, "row")` for each name the formula reads by `@` that no column holds.
    row_sides: FxHashMap<String, V>,
    at_verdict: RefCell<FxHashMap<String, AtVerdict>>,
}

/// An `@name` list's verdict, held with the list itself: an address alone could name the next list allocated there.
struct AtVerdict {
    list: Rc<Vec<V>>,
    err: Option<V>,
}

impl<'a> RowCtx<'a> {
    fn column(&self, key: &str) -> Option<Col<'a>> {
        match self.alias.get(key) {
            Some(target) => self.cols.get(target.as_str()).copied(),
            None => self.cols.get(key).copied(),
        }
    }

    fn reserved_err(key: &str) -> V {
        V::err(sol_error(
            ErrorCode::Ref,
            format!("\"{key}\" is a reserved input name. Rename the variable or the column"),
        ))
    }

    /// A column as a one-column table, or its own whole read, built once.
    fn whole_of(&self, c: Col) -> V {
        self.wholes
            .borrow_mut()
            .entry(c.name().to_string())
            .or_insert_with(|| match c {
                Col::Frame(c) => list(Vec::from_fn(c.values.len(), |i| list(vec![frame_cell_v(c, i)]))),
                Col::Row(RowColumn { whole: Some(w), .. }) => w.clone(),
                Col::Row(c) => list(c.values.iter().map(|v| list(vec![v.clone()])).collect()),
            })
            .clone()
    }

    /// A wired list with one value per row reads as a column beside the table's ([[D85]] columnsStayColumns).
    fn aligned(&self, v: V) -> V {
        match &v {
            V::List(l) if l.len() == self.rows && self.rows > 1 && !l.iter().any(is_arr) => {
                list(l.iter().map(|x| list(vec![x.clone()])).collect())
            }
            _ => v,
        }
    }

    fn at(&self, key: &str, v: &V) -> V {
        let V::List(items) = v else { return v.clone() };
        let mut verdicts = self.at_verdict.borrow_mut();
        let fresh = !verdicts.get(key).is_some_and(|v| Rc::ptr_eq(&v.list, items));
        if fresh {
            let n = self.rows;
            let err = if items.iter().any(is_arr) {
                Some(V::err(sol_error(
                    ErrorCode::Shape,
                    format!("@{key} reads one value per row, and a matrix has no single this-row value"),
                )))
            } else if items.len() != n {
                let l = items.len();
                Some(V::err(sol_error(
                    ErrorCode::Shape,
                    format!(
                        "@{key}: {l} value{} for {n} row{}",
                        if l == 1 { "" } else { "s" },
                        if n == 1 { "" } else { "s" }
                    ),
                )))
            } else {
                None
            };
            verdicts.insert(key.to_string(), AtVerdict { list: items.clone(), err });
        }
        if let Some(AtVerdict { err: Some(e), .. }) = verdicts.get(key) {
            return e.clone();
        }
        match items.get(self.cursor.get()) {
            None | Some(V::Undef) => V::Null,
            Some(x) => x.clone(),
        }
    }

    fn side(&self, key: &str) -> V {
        if self.reserved.iter().any(|r| r == key) {
            return Self::reserved_err(key);
        }
        self.at(key, &self.row_sides.get(key).cloned().unwrap_or(V::Undef))
    }

    fn whole(&self, key: &str) -> V {
        if let Some(c) = self.column(key) {
            return self.whole_of(c);
        }
        if self.reserved.iter().any(|r| r == key) {
            return Self::reserved_err(key);
        }
        self.aligned(self.row_sides.get(key).cloned().unwrap_or(V::Undef))
    }
}

/// `Object.is` over the values a range call's memo compares: a list or error by identity, the rest by value.
fn same(a: &V, b: &V) -> bool {
    match (a, b) {
        (V::List(x), V::List(y)) => Rc::ptr_eq(x, y),
        (V::Err(x), V::Err(y)) => Rc::ptr_eq(x, y),
        (V::Lambda(x), V::Lambda(y)) => Rc::ptr_eq(x, y),
        (V::Num(x), V::Num(y)) | (V::Date(x), V::Date(y)) => x.to_bits() == y.to_bits() || (x.is_nan() && y.is_nan()),
        (V::Str(x), V::Str(y)) => x == y,
        (V::Bool(x), V::Bool(y)) => x == y,
        (V::Null, V::Null) | (V::Undef, V::Undef) => true,
        (V::Fx(x), V::Fx(y)) => x == y,
        (V::Cx(a, b), V::Cx(c, d)) => a.to_bits() == c.to_bits() && b.to_bits() == d.to_bits(),
        (V::Crit(x), V::Crit(y)) => x.op == y.op && same(&x.value, &y.value),
        _ => false,
    }
}

/// These answer a list built fresh from a whole column, so the memo keeps it, and the range function reading it hits
/// its own memo too ([[engineering#Performance]] linearWork).
const MEMO_SHAPERS: [&str; 6] = ["FILTER", "UNIQUE", "SORT", "SORTBY", "TAKE", "DROP"];

/// `BRANCH_SELECTORS`: the arguments that pick a branch. Only an error there is the call's answer; an error in a branch
/// not taken isn't, as in Excel, so `IF(@qty = 0, 0, @total / @qty)` guards its division. IFS's conditions and SWITCH's
/// cases are read by their bodies in order, which answer an error they reach before the match and nothing after it. COUNT, COUNTA
/// and COUNTBLANK take every error to their body, which skips it, counts it, or doesn't count it as blank, as Excel does.
fn branch_selector(name: &str) -> Option<fn(usize) -> bool> {
    match name {
        "IF" | "CHOOSE" | "SWITCH" => Some(|i| i == 0),
        "IFS" => Some(|i| i == 0),
        // COUNTBLANK counts blanks, and an error is none, as Excel's COUNTBLANK(NA()) is 0.
        "COUNT" | "COUNTA" | "COUNTBLANK" => Some(|_| false),
        _ => None,
    }
}

/// Calls nested in one evaluation, a LAMBDA calling itself included. Past `MAX_CALL_DEPTH` the call answers an error
/// rather than overflowing the stack, which in wasm traps the whole module.
struct CallDepth;

const MAX_CALL_DEPTH: u32 = 500;

thread_local! {
    static CALL_DEPTH: Cell<u32> = const { Cell::new(0) };
}

impl CallDepth {
    fn enter() -> Option<impl Sized> {
        (CALL_DEPTH.get() < MAX_CALL_DEPTH).then(|| {
            CALL_DEPTH.update(|d| d + 1);
            DropGuard::new((), |()| CALL_DEPTH.update(|d| d - 1))
        })
    }

    fn too_deep() -> V {
        V::err(sol_error(
            ErrorCode::Overflow,
            "This formula nests calls more than 500 deep, for example a LAMBDA that keeps calling itself",
        ))
    }
}

#[derive(Default)]
pub struct Eval<'a> {
    row: Option<&'a RowCtx<'a>>,
    /// Where `[name]` reads with no row: a PIVOTBY calculated field's cell hands each column over the cell's own rows.
    slices: Option<&'a dyn Fn(&str) -> V>,
    /// Keeps the range memo across calls outside a row too: a formula evaluated once per item (`formula`).
    memo_calls: bool,
    /// A range function called again with the very same arguments (a whole column, row after row).
    memo: RefCell<FxHashMap<*const Ast, Memo>>,
    /// Each call site's name, facts and empty slots, read once per site rather than once per row.
    sites: RefCell<FxHashMap<*const u8, Rc<Site>>>,
    /// A LAMBDA's body, cloned once and kept while this evaluator lives: the memo and the sites are keyed by node
    /// address, which a body cloned per call and dropped would hand to the next one. A wired LAMBDA's tree is parsed
    /// per call and dropped, so its address can come back holding another body: an entry answers only an equal one.
    bodies: RefCell<FxHashMap<*const Ast, Rc<Ast>>>,
    /// A whole column readied for a range call, kept by the list it came as: the column reaches the call row after row,
    /// and readying it there would copy and scan the whole column per row ([[engineering#Performance]] linearWork).
    readied: RefCell<Vec<Rc<Readied>>>,
    /// MIN or MAX of a whole column, kept by the column: `MAX(col, @x)` reads it beside a row's value every row
    /// ([[engineering#Performance]] linearWork).
    partials: RefCell<Vec<Partial>>,
    /// A computed column's row-free subtrees (`row_free`), each with its value once a row has computed it.
    hoisted: RefCell<FxHashMap<*const Ast, Option<V>>>,
    hoists: Cell<bool>,
    /// The address of the formula's root, whose `+` or `-` snaps a cancellation to zero as Excel's last operation does
    /// (`snapped_sum`); 0 where nothing snaps (a formula wholly in parentheses). `call_lambda` points it at a body.
    root: Cell<usize>,
    /// Reusable parameter environments for repeated `call_lambda` invocations ([[engineering#Performance]]).
    lam_envs: RefCell<Vec<CachedLamEnv>>,
}

struct CachedLamEnv {
    base_env: Rc<Env>,
    body: Rc<Ast>,
    params_ptr: usize,
    captured: bool,
    env: Rc<Env>,
}

fn holds_fx(v: &V) -> bool {
    match v {
        V::Fx(_) => true,
        V::List(items) => items.iter().any(holds_fx),
        _ => false,
    }
}

fn holds_text_arg(v: &V) -> bool {
    match v {
        V::Str(s) => !s.is_empty(),
        V::List(items) => items.iter().any(holds_text_arg),
        _ => false,
    }
}

/// `v`, a call of `name` over `argv`, with a Formula.js error it answered itself named for `name`, as `call` names one.
pub fn named_call(name: &str, argv: &[V], v: V) -> V {
    name_fx(name, v, || argv.iter().any(holds_fx), || argv.iter().any(holds_text_arg))
}

/// `v` with its Formula.js errors named: passed through as solenoid errors when an argument already carried a raw
/// Formula.js error (`passed_fx`), else named for `name` as the call's own, reading `text` for whether it was handed
/// text. Both are asked only once `v` holds such an error, so the arguments are walked on the error path alone.
fn name_fx(name: &str, v: V, passed_fx: impl FnOnce() -> bool, text: impl FnOnce() -> bool) -> V {
    if !holds_fx(&v) {
        return v;
    }
    if passed_fx() {
        return crate::excel_functions::solenoid_errors(v);
    }
    let text = text();
    crate::excel_functions::solenoid_errors_with(v, &|code| crate::excel_functions::fx_error_from(code, name, text))
}

/// A column's MIN or MAX: the function, the column, its answer where a number stands in for it.
type Partial = (&'static str, Rc<Vec<V>>, Option<f64>);

/// A list as a range call with `prep` reads it: flattened from a one-wide table, its first error, its blanks gone.
struct Readied {
    from: Rc<Vec<V>>,
    prep: Prep,
    flatten: bool,
    list: V,
    has_cx: bool,
    err: Option<V>,
    /// Whether the readied list still holds a blank: `Prep::Paired` drops it with its pairs after.
    blank: bool,
}

impl Readied {
    fn of(from: &Rc<Vec<V>>, prep: Prep, flatten: bool) -> Readied {
        let whole = V::List(from.clone());
        let flat = if flatten && is_matrix(&whole) { flat1(&whole) } else { whole };
        let has_cx = contains_cx(&flat);
        let (list, err) = match ready_list(prep, flat) {
            Ok(list) => (list, None),
            Err(e) => (V::Undef, Some(e)),
        };
        let blank = matches!(&list, V::List(l) if l.iter().any(is_missing));
        Readied { from: from.clone(), prep, flatten, list, has_cx, err, blank }
    }
}

/// A range call's last answer at its site.
struct Memo {
    name: String,
    args: Vec<V>,
    answer: V,
}

impl Memo {
    fn answers(&self, name: &str, argv: &[V]) -> Option<V> {
        (self.name == name && self.args.len() == argv.len() && self.args.iter().zip(argv).all(|(a, b)| same(a, b)))
            .then(|| self.answer.clone())
    }
}

struct Site {
    raw: String,
    name: String,
    traits: Option<Rc<Traits>>,
    empty: Vec<bool>,
    any_empty: bool,
}

impl<'a> Eval<'a> {
    /// An evaluator whose `[name]` reads `slice(name)`: a calculated field's columns over one cell's rows.
    pub fn with_slices(slice: &'a dyn Fn(&str) -> V) -> Self {
        Eval { slices: Some(slice), ..Eval::default() }
    }
}

/// A LAMBDA where a value belongs: one that takes no arguments is told how to be called.
pub(crate) fn uncalled(l: &LambdaV) -> V {
    let text = if l.params.is_empty() && l.eta.is_none() {
        "A LAMBDA is called to give its value, even with no arguments: write λ1(), not λ1"
    } else {
        "LAMBDA needs arguments. Use it inside MAP, REDUCE, BYROW, SCAN or MAKEARRAY"
    };
    V::err(sol_error(ErrorCode::Value, text))
}

impl Eval<'_> {
    fn site(&self, raw: &str, args: &[Ast]) -> Rc<Site> {
        let key = raw.as_ptr();
        if let Some(s) = self.sites.borrow().get(&key)
            && s.raw == raw
            && s.empty.len() == args.len()
            && s.empty.iter().zip(args).all(|(e, a)| *e == matches!(a, Ast::Blank))
        {
            return s.clone();
        }
        let name = raw.to_uppercase();
        let empty: Vec<bool> = args.iter().map(|a| matches!(a, Ast::Blank)).collect();
        let site = Rc::new(Site {
            raw: raw.to_string(),
            traits: traits(&name),
            any_empty: empty.contains(&true),
            empty,
            name,
        });
        self.sites.borrow_mut().insert(key, site.clone());
        site
    }

    /// A formula's answer: a LAMBDA left uncalled is an error, a Formula.js error reads as Solenoid's.
    /// `ast` is the formula's root, whose last `+` or `-` snaps (`snapped_sum`).
    pub fn snap_at(&self, ast: &Ast) {
        self.root.set(ast as *const Ast as usize);
    }

    pub fn run(&self, ast: &Ast, env: &Rc<Env>) -> V {
        match self.eval(ast, env) {
            V::Lambda(l) => uncalled(&l),
            V::Fx(code) => V::err(fx_error_to_sol(code)),
            list @ V::List(_) => crate::excel_functions::solenoid_errors(list),
            other => other,
        }
    }

    fn eta_or_eval(&self, a: &Ast, env: &Rc<Env>) -> V {
        if let Ast::Name(name) = a
            && !env.contains_key(name)
            && constant_value(name).is_none()
        {
            let up = name.to_uppercase();
            if traits(&up).is_some_and(|t| t.resolves) {
                return V::Lambda(Rc::new(LambdaV { env: env.clone(), eta: Some(up), ..Default::default() }));
            }
        }
        self.eval(a, env)
    }

    pub fn eval(&self, n: &Ast, env: &Rc<Env>) -> V {
        if self.hoists.get() {
            let key: *const Ast = n;
            let held = self.hoisted.borrow().get(&key).cloned();
            match held {
                Some(Some(v)) => return v,
                Some(None) => {
                    let v = self.eval_node(n, env);
                    self.hoisted.borrow_mut().insert(key, Some(v.clone()));
                    return v;
                }
                None => {}
            }
        }
        self.eval_node(n, env)
    }

    fn eval_node(&self, n: &Ast, env: &Rc<Env>) -> V {
        match n {
            Ast::Num(_, v) => V::Num(*v),
            Ast::Str(s) => V::Str(s.clone()),
            Ast::Bool(b) => V::Bool(*b),
            Ast::Blank => V::Null,
            Ast::AtCol(name) => match self.row {
                None => V::err(sol_error(
                    ErrorCode::Ref,
                    "@ reads the current row, so it only works inside a computed column",
                )),
                Some(row) => match row.column(name) {
                    Some(c) => c.cell(row.cursor.get()),
                    None => match env.get(name) {
                        Some(v) => row.at(name, v),
                        None => row.side(name),
                    },
                },
            },
            Ast::WholeCol(name) => match (self.row, self.slices) {
                (Some(row), _) => row.whole(name),
                (None, Some(slice)) => slice(name),
                (None, None) => V::err(sol_error(
                    ErrorCode::Ref,
                    "[column] reads a whole table column, so it only works inside a computed column",
                )),
            },
            // A name nothing binds reads its column where there are columns: a calculated field's `Gallons` is
            // `[Gallons]`, and a name no column has is #NAME?, not a blank that sums to 0.
            Ast::Name(name) => match (constant_value(name), env.get(name), self.slices) {
                (Some(c), ..) => V::Num(c),
                (None, Some(v), _) => v.clone(),
                (None, None, Some(slice)) => slice(name),
                (None, None, None) => V::Undef,
            },
            Ast::Unary { op, arg } => {
                let a = self.eval(arg, env);
                let neg = *op == UnaryOp::Neg;
                let f = |x: &V| match x {
                    V::Err(_) => x.clone(),
                    V::Null => V::Null,
                    V::Cx(..) => V::err(sol_error(
                        ErrorCode::Type,
                        "Operators don't work on complex numbers. Use IMSUB(0, z) to negate",
                    )),
                    V::Str(_) => text_operand(),
                    V::Date(_) if neg => crate::date_values::point_refused("-"),
                    V::Date(n) => V::Date(*n),
                    other => V::Num(if neg { -js_unary(other) } else { js_unary(other) }),
                };
                if is_arr(&a) {
                    map_cells(&[a], &mut |x| f(&x[0]))
                } else if a.is_err() {
                    a
                } else {
                    f(&a)
                }
            }
            Ast::Percent(arg) => {
                let a = self.eval(arg, env);
                let f = |x: &V| match x {
                    V::Err(_) => x.clone(),
                    V::Null => V::Null,
                    V::Cx(..) => V::err(sol_error(
                        ErrorCode::Type,
                        "Operators don't work on complex numbers. Use IMDIV(z, COMPLEX(100, 0))",
                    )),
                    V::Str(_) => text_operand(),
                    V::Date(_) => crate::date_values::point_refused("%"),
                    other => V::Num(js_unary(other) / 100.0),
                };
                if is_arr(&a) {
                    map_cells(&[a], &mut |x| f(&x[0]))
                } else if a.is_err() {
                    a
                } else {
                    f(&a)
                }
            }
            Ast::Bin { op, l, r } => {
                let (l, r) = (self.eval(l, env), self.eval(r, env));
                let snaps = matches!(op, BinOp::Add | BinOp::Sub) && std::ptr::eq(n, self.root.get() as *const Ast);
                let one = |a: &V, b: &V| match (snaps, a, b, op2(*op, a, b)) {
                    (true, V::Num(x), V::Num(y), V::Num(_)) => {
                        V::Num(crate::excel_formula::snapped_sum(*x, if *op == BinOp::Sub { -y } else { *y }))
                    }
                    (_, _, _, v) => v,
                };
                if is_arr(&l) || is_arr(&r) {
                    return map_cells(&[l, r], &mut |x| one(&x[0], &x[1]));
                }
                one(&l, &r)
            }
            Ast::Apply { func, args } => {
                let Some(_depth) = CallDepth::enter() else { return CallDepth::too_deep() };
                let f = self.eval(func, env);
                if f.is_err() {
                    return f;
                }
                let V::Lambda(lam) = f else {
                    return V::err(sol_error(ErrorCode::Value, "Only a LAMBDA can be called like a function"));
                };
                // An error argument is a value the body reads, so `LAMBDA(x, IFERROR(x, 0))(NA())` is 0.
                let argv: Vec<V> =
                    args.iter().map(|a| self.eta_or_eval(a, env)).map(|v| v.as_error().unwrap_or(v)).collect();
                let p = lam.params.len();
                if p > 0 && argv.len() != p {
                    return V::err(sol_error(
                        ErrorCode::Value,
                        format!("This LAMBDA takes {p} argument{}, not {}", if p == 1 { "" } else { "s" }, argv.len()),
                    ));
                }
                self.call_lambda(&lam, &argv)
            }
            Ast::Call { name: raw, args } => match CallDepth::enter() {
                Some(_depth) => self.call(raw, args, env),
                None => CallDepth::too_deep(),
            },
        }
    }

    /// `lam.fn(...args)`.
    pub fn call_lambda(&self, lam: &LambdaV, args: &[V]) -> V {
        if let Some(name) = &lam.eta {
            let Ok(v) = crate::date_values::call(name, args.to_vec(), |argv| {
                let raw = match self.dispatch(name, None, &argv) {
                    V::Num(r) => guard(r, &argv),
                    r => r,
                };
                Ok::<_, !>(named_call(name, &argv, raw))
            });
            return v;
        }
        let body = lam.body.as_ref().expect("a LAMBDA has a body");
        // A LAMBDA's body is a formula of its own: its last `+` or `-` snaps as a formula's does
        // (`LAMBDA(x, x-0.3)(0.1+0.2)` is 0).
        let outer = self.root.replace(&**body as *const Ast as usize);
        let _root = DropGuard::new(outer, |outer| self.root.set(outer));
        self.lambda_body(lam, body, args)
    }

    fn lambda_body(&self, lam: &LambdaV, body: &Rc<Ast>, args: &[V]) -> V {
        let params_ptr = lam.params.as_ptr() as usize;
        let is_captured = lam.captured.is_some();
        let cached = {
            let mut pool = self.lam_envs.borrow_mut();
            pool.iter()
                .position(|c| {
                    Rc::ptr_eq(&c.base_env, &lam.env)
                        && Rc::ptr_eq(&c.body, body)
                        && c.params_ptr == params_ptr
                        && c.captured == is_captured
                })
                .map(|idx| pool.swap_remove(idx))
                // Only a map nothing else holds can be refilled in place; any other is dropped and built afresh.
                .filter(|c| Rc::strong_count(&c.env) == 1 && Rc::weak_count(&c.env) == 0)
        };
        let mut env_rc = if let Some(mut c) = cached {
            if let Some(inner) = Rc::get_mut(&mut c.env) {
                for (i, p) in lam.params.iter().enumerate() {
                    let v = args.get(i).cloned().unwrap_or(V::Undef);
                    if let Some(slot) = inner.get_mut(p) {
                        *slot = v;
                    } else {
                        inner.insert(p.clone(), v);
                    }
                }
                if let Some(captured) = &lam.captured {
                    for cap in captured {
                        let column = match (self.row, self.slices) {
                            (Some(r), _) => r.column(cap).map(|col| r.whole_of(col)),
                            (None, Some(slice)) => Some(slice(cap)).filter(|v| !matches!(v, V::Err(_))),
                            (None, None) => None,
                        };
                        let v = match column {
                            Some(whole) => whole,
                            None => lam.env.get(cap).cloned().unwrap_or(V::Undef),
                        };
                        if let Some(slot) = inner.get_mut(cap) {
                            *slot = v;
                        } else {
                            inner.insert(cap.clone(), v);
                        }
                    }
                }
            }
            c.env
        } else if let Some(captured) = &lam.captured {
            // `compilePositional` over the parameters, then the captures; a column outranks a capture ([[C22]] rowFormulaRefs),
            // in a computed column and in a calculated field's slice alike.
            let mut inner: Env = FxHashMap::default();
            inner.reserve(lam.params.len() + captured.len());
            for (i, p) in lam.params.iter().enumerate() {
                inner.insert(p.clone(), args.get(i).cloned().unwrap_or(V::Undef));
            }
            for c in captured {
                let column = match (self.row, self.slices) {
                    (Some(r), _) => r.column(c).map(|col| r.whole_of(col)),
                    (None, Some(slice)) => Some(slice(c)).filter(|v| !matches!(v, V::Err(_))),
                    (None, None) => None,
                };
                let v = match column {
                    Some(whole) => whole,
                    None => lam.env.get(c).cloned().unwrap_or(V::Undef),
                };
                inner.insert(c.clone(), v);
            }
            Rc::new(inner)
        } else {
            let mut inner: Env = (*lam.env).clone();
            for (i, p) in lam.params.iter().enumerate() {
                inner.insert(p.clone(), args.get(i).cloned().unwrap_or(V::Undef));
            }
            Rc::new(inner)
        };
        let res = if is_captured { self.run(body, &env_rc) } else { self.eval(body, &env_rc) };
        if Rc::strong_count(&env_rc) == 1 {
            // Drop values held in parameter slots so big lists aren't pinned after the call, while keeping the map's keys & capacity.
            if let Some(inner) = Rc::get_mut(&mut env_rc) {
                for p in &lam.params {
                    if let Some(slot) = inner.get_mut(p) {
                        *slot = V::Undef;
                    }
                }
                if let Some(captured) = &lam.captured {
                    for c in captured {
                        if let Some(slot) = inner.get_mut(c) {
                            *slot = V::Undef;
                        }
                    }
                }
            }
            let mut pool = self.lam_envs.borrow_mut();
            if pool.len() < 8 {
                pool.push(CachedLamEnv {
                    base_env: lam.env.clone(),
                    body: body.clone(),
                    params_ptr,
                    captured: is_captured,
                    env: env_rc,
                });
            }
        }
        res
    }

    fn call(&self, raw: &str, args: &[Ast], env: &Rc<Env>) -> V {
        if let Some(V::Lambda(bound)) = env.get(raw) {
            let bound = bound.clone();
            let argv: Vec<V> = args.iter().map(|a| self.eval(a, env)).map(|v| v.as_error().unwrap_or(v)).collect();
            let p = bound.params.len();
            if p > 0 && argv.len() != p {
                return V::err(sol_error(
                    ErrorCode::Value,
                    format!("{raw} takes {p} argument{}, not {}", if p == 1 { "" } else { "s" }, argv.len()),
                ));
            }
            return self.call_lambda(&bound, &argv);
        }
        let site = self.site(raw, args);
        let name = &site.name;
        if name == "LAMBDA" {
            let Some((body, ps)) = args.split_last() else {
                return V::err(sol_error(ErrorCode::Value, "LAMBDA needs a body: LAMBDA(param…, body)"));
            };
            let mut params: Vec<String> = Vec::with_capacity(ps.len());
            for a in ps {
                let Ast::Name(p) = a else {
                    return V::err(sol_error(ErrorCode::Value, "LAMBDA parameters must be plain names"));
                };
                if params.contains(p) {
                    return V::err(sol_error(ErrorCode::Name, format!("LAMBDA parameter {p} appears twice")));
                }
                // [[C50]] lambdaBindsByName
                if constant_value(p).is_some() {
                    return V::err(sol_error(
                        ErrorCode::Name,
                        format!("{p} is a constant, so it can't name a LAMBDA parameter"),
                    ));
                }
                params.push(p.clone());
            }
            let kept = self.bodies.borrow().get(&(body as *const Ast)).filter(|b| ***b == *body).cloned();
            let body = kept.unwrap_or_else(|| {
                let b = Rc::new(body.clone());
                self.bodies.borrow_mut().insert(body as *const Ast, b.clone());
                b
            });
            return V::Lambda(Rc::new(LambdaV { params, body: Some(body), env: env.clone(), ..Default::default() }));
        }
        let Some(t) = site.traits.as_deref() else {
            return V::err(sol_error(ErrorCode::Name, format!("Unknown function {name}")));
        };
        if let Some(r) = &t.refusal {
            return V::err(sol_error(r.code, r.message.as_str()));
        }
        if let Some(most) = t.max_args
            && args.len() > most
        {
            let noun = if most == 1 { "argument" } else { "arguments" };
            return V::err(sol_error(ErrorCode::Syntax, format!("{name} takes at most {most} {noun}")));
        }
        let mut argv: Vec<V> = if t.fast.eta_host {
            args.iter().map(|a| self.eta_or_eval(a, env)).collect()
        } else if crate::excel_criteria::is_criteria(name) {
            let slot = |i| crate::excel_criteria::criterion_slot(name, i);
            args.iter()
                .enumerate()
                .map(|(i, a)| if slot(i) { self.criterion(a, env) } else { self.eval(a, env) })
                .collect()
        } else {
            args.iter().map(|a| self.eval(a, env)).collect()
        };
        // Empty parentheses on a function that needs an argument: one empty first argument, read as any empty slot is.
        let lone = args.is_empty() && t.needs_arg;
        if lone {
            argv.push(V::Null);
        }
        let empty: &[bool] = if lone { &[true] } else { &site.empty };
        let roled = apply_arg_roles(name, t, empty, &mut argv);
        let settled: &[bool] = roled.as_deref().unwrap_or(empty);
        if site.any_empty || lone {
            for (i, &e) in empty.iter().enumerate() {
                if e && let Some(v) = t.blank(i) {
                    argv[i] = lowered(v);
                }
            }
        }
        // What names an error the call answers: read only once one comes back, so a call over a long list per row
        // doesn't walk it each time ([[engineering#Performance]] linearWork). Keeping the lists costs a refcount each;
        // with none, the Vec never allocates.
        let lists: Vec<V> = argv.iter().filter(|a| matches!(a, V::List(_))).cloned().collect();
        let passed_fx = argv.iter().any(|a| matches!(a, V::Fx(_)));
        let text_scalar = argv.iter().any(|a| matches!(a, V::Str(s) if !s.is_empty()));
        let Ok(v) =
            crate::date_values::call(name, argv, |argv| Ok::<_, !>(self.call_with(name, t, args, argv, settled)));
        name_fx(name, v, || passed_fx || lists.iter().any(holds_fx), || text_scalar || lists.iter().any(holds_text_arg))
    }

    /// A criterion argument: `"<op>"&value` reads as the operator and the value as it is typed, a date staying a date,
    /// rather than as the text they join to ([[D123]] typedCriteria).
    fn criterion(&self, a: &Ast, env: &Rc<Env>) -> V {
        if let Ast::Bin { op: BinOp::Concat, l, r } = a
            && let Ast::Str(p) = &**l
            && let Some(op) = crate::excel_criteria::Op::of_prefix(p)
        {
            return crate::excel_criteria::joined(op, self.eval(r, env));
        }
        self.eval(a, env)
    }

    /// A call's body over its evaluated arguments: errors, broadcasting and the memo, then the route.
    fn call_with(&self, name: &str, t: &Traits, args: &[Ast], argv: Vec<V>, settled: &[bool]) -> V {
        if t.kind == Kind::Handler {
            return crate::excel_functions::error_handler(name, &argv);
        }
        // A type test answers for an error as Excel's do: an error is no number, text, logical or blank, so
        // ISNUMBER(SEARCH("z", "abc")) is FALSE, not #VALUE!, and only ISNONTEXT is TRUE. Cell by cell in a list.
        if let Some(on_error) = type_test_on_error(name)
            && argv.len() == 1
            && holds_error(&argv[0])
            && !too_deep(&argv[0])
            && (t.matrix_args
                || t.fast.reads_matrices
                || (t.kind == Kind::Broadcast && t.known)
                || !is_matrix(&argv[0]))
        {
            return map_leaves(&argv[0], &mut |cell| {
                if cell.is_err() {
                    V::Bool(on_error)
                } else {
                    self.call_with(name, t, args, vec![cell.clone()], settled)
                }
            });
        }
        let selects = t.fast.selects;
        if let Some(e) =
            argv.iter().enumerate().find_map(|(i, v)| selects.is_none_or(|s| s(i)).then(|| v.as_error()).flatten())
        {
            return e;
        }
        let any_arr = argv.iter().any(is_arr);
        let lifted: Vec<usize> =
            if any_arr { (0..argv.len()).filter(|&i| t.scalar(i) && is_arr(&argv[i])).collect() } else { Vec::new() };
        if lifted.is_empty() {
            if any_arr && (self.row.is_some() || self.memo_calls) && (t.kind == Kind::Range || t.fast.memo_shaper) {
                let key = args.as_ptr();
                if let Some(r) = self.memo.borrow().get(&key).and_then(|m| m.answers(name, &argv)) {
                    return r;
                }
                let r = self.route_call(name, t, argv.clone(), settled);
                let r = name_fx(name, r, || argv.iter().any(holds_fx), || argv.iter().any(holds_text_arg));
                if !is_arr(&r) || t.fast.memo_shaper {
                    self.memo.borrow_mut().insert(key, Memo { name: name.to_string(), args: argv, answer: r.clone() });
                }
                return r;
            }
            return self.route_call(name, t, argv, settled);
        }
        let cols: Vec<V> = lifted.iter().map(|&i| argv[i].clone()).collect();
        map_cells(&cols, &mut |cells| {
            if let Some(bad) =
                cells.iter().enumerate().find(|&(k, v)| selects.is_none_or(|s| s(lifted[k])) && v.is_err())
            {
                return bad.1.clone();
            }
            if cells.iter().any(is_missing) {
                return V::Null;
            }
            let mut one = argv.clone();
            for (k, &i) in lifted.iter().enumerate() {
                one[i] = cells[k].clone();
            }
            self.route_call(name, t, one, settled)
        })
    }

    /// Steps 9 to 11 of the dispatch ladder.
    fn route_call(&self, name: &str, t: &Traits, mut argv: Vec<V>, settled: &[bool]) -> V {
        let mut column = false;
        if t.free
            && let Some((read, col)) = read_vectors(&argv)
        {
            argv = read;
            column = col;
        }
        if t.kind == Kind::Range && (t.prep != Prep::Positional || t.matrix_args) {
            return match self.ready_range(name, t, argv) {
                Ok(args) => self.range_dispatch(name, t, args),
                Err(e) => e,
            };
        }
        if !t.matrix_args && argv.iter().any(is_matrix) {
            if t.prep == Prep::Positional {
                return V::err(sol_error(
                    ErrorCode::Shape,
                    format!("{name} over a matrix isn't supported yet. Wire the matrix through its node"),
                ));
            }
            if t.kind == Kind::Range {
                argv = argv.into_iter().map(|a| if is_matrix(&a) { flat1(&a) } else { a }).collect();
            } else if t.kind == Kind::Whole || !t.known {
                return V::err(sol_error(
                    ErrorCode::Shape,
                    format!("{name} works on values and 1-D lists, not a 2-D matrix"),
                ));
            }
        }
        if t.checks_cx && argv.iter().any(contains_cx) {
            return cx_refusal(name);
        }
        match t.kind {
            Kind::Whole => {
                if !t.nullable_ok
                    && argv.iter().enumerate().any(|(i, a)| is_missing(a) && !settled.get(i).copied().unwrap_or(false))
                {
                    return V::Null;
                }
                let r = self.dispatch(name, Some(t), &argv);
                if column {
                    as_column(r)
                } else {
                    r
                }
            }
            Kind::Range => match prep_range_args(t.prep, argv) {
                Ok(args) => self.range_dispatch(name, t, args),
                Err(e) => e,
            },
            _ => self.broadcast_call(name, t, &argv, settled),
        }
    }

    /// Each list through `Readied`, kept while this evaluator lives. A complex number anywhere answers first, then the
    /// first list's error, as the steps for the other preps in `route_call` do.
    fn ready_range(&self, name: &str, t: &Traits, argv: Vec<V>) -> Result<Vec<V>, V> {
        let flatten = !t.matrix_args;
        let (mut cx, mut err, mut blank) = (false, None, false);
        let mut out = Vec::with_capacity(argv.len());
        for a in argv {
            let V::List(l) = &a else {
                cx |= contains_cx(&a);
                out.push(a);
                continue;
            };
            let r = if l.len() < 64 {
                Rc::new(Readied::of(l, t.prep, flatten))
            } else {
                let mut cache = self.readied.borrow_mut();
                match cache.iter().find(|r| Rc::ptr_eq(&r.from, l) && r.prep == t.prep && r.flatten == flatten) {
                    Some(r) => r.clone(),
                    None => {
                        if cache.len() >= 8 {
                            cache.remove(0);
                        }
                        let r = Rc::new(Readied::of(l, t.prep, flatten));
                        cache.push(r.clone());
                        r
                    }
                }
            };
            cx |= r.has_cx;
            blank |= r.blank;
            if err.is_none() {
                err.clone_from(&r.err);
            }
            out.push(r.list.clone());
        }
        if t.checks_cx && cx {
            return Err(cx_refusal(name));
        }
        if let Some(e) = err {
            return Err(e);
        }
        if t.prep == Prep::Paired {
            // Term-by-term lists must be the same size, as Excel requires of each of these.
            let mut lens = out.iter().filter_map(|a| if let V::List(l) = a { Some(l.len()) } else { None });
            if let Some(n) = lens.next()
                && lens.any(|m| m != n)
            {
                let code = match name {
                    "SUMPRODUCT" => ErrorCode::Value,
                    "XNPV" => ErrorCode::Domain,
                    _ => ErrorCode::NotAvailable,
                };
                return Err(V::err(sol_error(code, format!("{name}'s lists must be the same size"))));
            }
        }
        Ok(if blank && t.prep == Prep::Paired { pair_blanks(out) } else { out })
    }

    fn range_dispatch(&self, name: &str, t: &Traits, args: Vec<V>) -> V {
        let flat_of = || -> Vec<V> {
            args.iter().flat_map(|a| if let V::List(l) = a { l.as_ref().clone() } else { vec![a.clone()] }).collect()
        };
        // The range bodies read their lists flat, but for those that read each list in place. A value nested past a
        // table would reach a flat reader as a list among its numbers.
        if t.fast.reads_lists {
            return match self.dispatch(name, Some(t), &args) {
                V::Num(r) if !r.is_finite() => guard(r, &flat_of()),
                r => r,
            };
        }
        if let Some(args) = self.column_extreme(name, t, &args) {
            return self.range_dispatch(name, t, args);
        }
        let flat_owned: Vec<V>;
        let flat: &[V] = match args.as_slice() {
            [V::List(l)] => l.as_slice(),
            _ if args.iter().any(|a| matches!(a, V::List(_))) => {
                flat_owned = flat_of();
                &flat_owned
            }
            _ => &args,
        };
        if flat.iter().any(is_arr) {
            return V::err(sol_error(
                ErrorCode::Value,
                format!("{name} reads values and tables, not lists nested inside a table"),
            ));
        }
        match self.dispatch(name, Some(t), flat) {
            V::Num(r) if !r.is_finite() => guard(r, flat),
            r => r,
        }
    }

    /// MIN or MAX over long lists beside other values, each list stood in for by its own MIN or MAX: the answer is
    /// the same, since the first extreme of a list is the one the scan keeps from it. None where a list has no number
    /// or logical, or its own answer isn't a finite number, so the scan answers (an error, a nested list).
    fn column_extreme(&self, name: &str, t: &Traits, args: &[V]) -> Option<Vec<V>> {
        let key: &'static str = match name {
            "MIN" => "MIN",
            "MAX" => "MAX",
            _ => return None,
        };
        let long = |a: &V| matches!(a, V::List(l) if l.len() >= 64);
        if !args.iter().any(long) || args.iter().all(|a| matches!(a, V::List(_))) {
            return None;
        }
        args.iter()
            .map(|a| {
                let V::List(l) = a else { return Some(a.clone()) };
                if l.len() < 64 {
                    return Some(a.clone());
                }
                let kept =
                    self.partials.borrow().iter().find(|(n, from, _)| *n == key && Rc::ptr_eq(from, l)).map(|e| e.2);
                let x = kept.unwrap_or_else(|| {
                    let counted = l.iter().any(|v| matches!(v, V::Num(_) | V::Bool(_)));
                    let x = match counted.then(|| self.range_dispatch(name, t, vec![a.clone()])) {
                        Some(V::Num(x)) if x.is_finite() => Some(x),
                        _ => None,
                    };
                    let mut p = self.partials.borrow_mut();
                    if p.len() >= 8 {
                        p.remove(0);
                    }
                    p.push((key, l.clone(), x));
                    x
                });
                x.map(V::Num)
            })
            .collect()
    }

    fn broadcast_call(&self, name: &str, t: &Traits, argv: &[V], blank_slots: &[bool]) -> V {
        let scalar_selector =
            matches!(name, "CHOOSE" | "IF") && argv.first().is_some_and(|i| rank_of(&collapse_singleton_rank(i)) == 0);
        let out = self.broadcast_cells(name, t, argv, blank_slots);
        if scalar_selector {
            return out;
        }
        let whole = whole_positions(name);
        let rank_in = argv
            .iter()
            .enumerate()
            .filter(|(i, _)| !whole.contains(i))
            .map(|(_, a)| rank_of(&collapse_singleton_rank(a)))
            .max()
            .unwrap_or(0);
        let nested = match &out {
            V::List(cells) if rank_in == 1 => cells.iter().any(is_arr),
            V::List(_) if rank_in == 2 => too_deep(&out),
            _ => false,
        };
        if nested {
            return V::err(sol_error(
                ErrorCode::Shape,
                format!("{name} answers a list for each value it's given, so it takes one value here, not a list"),
            ));
        }
        out
    }

    fn broadcast_cells(&self, name: &str, t: &Traits, argv: &[V], blank_slots: &[bool]) -> V {
        // One index chooses one argument whole: CHOOSE(2, a, b) is all of b, however long a is, and IF(FALSE, list) is
        // FALSE, never a list of them, as Excel's are. A list of indexes or conditions still chooses cell by cell.
        if matches!(name, "CHOOSE" | "IF")
            && let Some(first) = argv.first()
        {
            let sel = collapse_singleton_rank(first);
            if rank_of(&sel) == 0 {
                if matches!(first, V::List(_)) {
                    let mut collapsed = argv.to_vec();
                    collapsed[0] = sel;
                    return self.dispatch(name, Some(t), &collapsed);
                }
                return self.dispatch(name, Some(t), argv);
            }
        }
        let whole_at = whole_positions(name);
        if whole_at.iter().any(|&w| matches!(argv.get(w), Some(V::List(_)))) {
            let mut wholes: Vec<(usize, V)> = Vec::new();
            for &w in whole_at {
                let Some(list @ V::List(_)) = argv.get(w) else { continue };
                if too_deep(list) {
                    return V::err(sol_error(
                        ErrorCode::Shape,
                        "A value nested deeper than a 2-D matrix isn't a thing formulas compute on",
                    ));
                }
                let V::List(items) = flat1(list) else { unreachable!() };
                if let Some(e) = items.iter().find_map(V::as_error) {
                    return e;
                }
                wholes.push((
                    w,
                    V::List(Rc::new(items.iter().filter(|v| !matches!(v, V::Null | V::Undef)).cloned().collect())),
                ));
            }
            let taken = |i: usize| wholes.iter().any(|&(w, _)| w == i);
            let rest: Vec<V> = argv.iter().enumerate().filter(|&(i, _)| !taken(i)).map(|(_, v)| v.clone()).collect();
            let blanks: Vec<bool> =
                (0..argv.len()).filter(|&i| !taken(i)).map(|i| blank_slots.get(i).copied().unwrap_or(false)).collect();
            return self.broadcast_with(
                &rest,
                &blanks,
                t.inspects_null,
                &|args: &[V]| {
                    let mut full: Vec<V> = args.to_vec();
                    for (w, whole) in &wholes {
                        full.insert((*w).min(full.len()), whole.clone());
                    }
                    self.dispatch(name, Some(t), &full)
                },
                None,
            );
        }
        self.broadcast_with(
            argv,
            blank_slots,
            t.inspects_null,
            &|args: &[V]| self.dispatch(name, Some(t), args),
            t.fast.selects,
        )
    }

    fn broadcast_with(
        &self,
        argv: &[V],
        blank_slots: &[bool],
        inspects_null: bool,
        f: &dyn Fn(&[V]) -> V,
        selects: Option<fn(usize) -> bool>,
    ) -> V {
        let call = |args: &[V]| match f(args) {
            V::Num(r) => guard(r, args),
            r => r,
        };
        if !argv.iter().any(is_arr) {
            let blank =
                argv.iter().enumerate().any(|(i, v)| is_missing(v) && !blank_slots.get(i).copied().unwrap_or(false));
            return if !inspects_null && blank { V::Null } else { call(argv) };
        }
        let len = argv.iter().filter_map(|a| if let V::List(l) = a { Some(l.len()) } else { None }).max().unwrap_or(0);
        if len == 0 {
            return V::List(Rc::new(Vec::new()));
        }
        map_cells(argv, &mut |ops| {
            if let Some(e) =
                ops.iter().enumerate().find_map(|(i, v)| selects.is_none_or(|s| s(i)).then(|| v.as_error()).flatten())
            {
                return e;
            }
            if !inspects_null && ops.iter().any(is_missing) {
                return V::Null;
            }
            call(ops)
        })
    }

    /// The body itself, its JavaScript failure read as #VALUE!.
    fn dispatch(&self, name: &str, t: Option<&Traits>, argv: &[V]) -> V {
        let (lambda_host, ported, matrices) = match t {
            Some(t) => (t.fast.lambda_host, t.fast.ported, t.fast.reads_matrices),
            None => (LAMBDA_HOSTS.contains(&name), is_ported(name), crate::excel_functions::reads_matrices(name)),
        };
        if lambda_host {
            return self.host(name, argv);
        }
        if !ported {
            return V::err(sol_error(ErrorCode::Name, format!("Unknown function {name}")));
        }
        if !matrices && argv.iter().any(is_matrix) {
            return V::err(sol_error(
                ErrorCode::Shape,
                format!("{name} works on values and 1-D lists, not a 2-D matrix"),
            ));
        }
        call_caught(name, argv)
    }

    /// MAP, BYROW, BYCOL, REDUCE, SCAN and MAKEARRAY, which call their LAMBDA back.
    fn host(&self, name: &str, a: &[V]) -> V {
        let arg = |i: usize| a.get(i).cloned().unwrap_or(V::Undef);
        let last = if name == "MAP" {
            a.last().cloned().unwrap_or(V::Undef)
        } else {
            arg(if matches!(name, "MAKEARRAY" | "REDUCE" | "SCAN" | "GROUPBY") { 2 } else { 1 })
        };
        let V::Lambda(lam) = last else {
            return V::err(sol_error(ErrorCode::Value, format!("{name} needs a LAMBDA as its last argument")));
        };
        // A function named bare gets only the arguments that mean something to it.
        let call = |args: &[V], meaningful: usize| -> V {
            if lam.eta.is_some() {
                self.call_lambda(&lam, &args[..meaningful.min(args.len())])
            } else {
                self.call_lambda(&lam, args)
            }
        };
        let absent = |v: &V| matches!(v, V::Null | V::Undef);
        // The LAMBDA answers one value each time, as Excel's does; a list would nest past a table.
        // A list or table of one cell is that cell, as Excel reads a 1×1 array.
        let one = |each: &str, r: V| match r {
            V::List(l) => {
                let cell = match l.as_slice() {
                    [V::List(row)] => match row.as_slice() {
                        [c] if !matches!(c, V::List(_)) => Some(c.clone()),
                        _ => None,
                    },
                    [c] => Some(c.clone()),
                    _ => None,
                };
                cell.unwrap_or_else(|| {
                    V::err(sol_error(
                        ErrorCode::Shape,
                        format!("{name}'s LAMBDA answers one value for each {each}, not a list"),
                    ))
                })
            }
            other => other,
        };
        match name {
            "MAP" => {
                let arrays = &a[..a.len() - 1];
                if arrays.is_empty() || arrays.len() > 3 {
                    return V::err(sol_error(ErrorCode::Value, "MAP takes 1–3 arrays and a LAMBDA"));
                }
                if arrays.iter().any(absent) {
                    return V::Null;
                }
                let shaped: Vec<Vec<Vec<V>>> = arrays.iter().map(|v| as_rows(v).unwrap_or_default()).collect();
                let rows = shaped.iter().map(Vec::len).max().unwrap_or(0);
                let cols = shaped.iter().flatten().map(Vec::len).max().unwrap_or(0);
                let cell_at = |k: usize, i: usize, j: usize| {
                    shaped.get(k).and_then(|m| m.get(i)).and_then(|r| r.get(j)).cloned().unwrap_or(V::Null)
                };
                let out: Vec<Vec<V>> = Vec::from_fn(rows, |i| {
                    (0..cols)
                        .map(|j| {
                            one(
                                "cell",
                                call(
                                    &[
                                        cell_at(0, i, j),
                                        cell_at(1, i, j),
                                        cell_at(2, i, j),
                                        V::Num((i + 1) as f64),
                                        V::Num((j + 1) as f64),
                                    ],
                                    arrays.len(),
                                ),
                            )
                        })
                        .collect()
                });
                like_input(&arrays[0], out)
            }
            "BYROW" => match as_rows(&arg(0)) {
                None => V::Null,
                Some(m) => list(m.into_iter().map(|row| list(vec![one("row", call(&[list(row)], 1))])).collect()),
            },
            "BYCOL" => match as_rows(&arg(0)) {
                None => V::Null,
                Some(m) => {
                    let cols = m.iter().map(Vec::len).max().unwrap_or(0);
                    list(Vec::from_fn(cols, |j| {
                        one(
                            "column",
                            call(&[list(m.iter().map(|r| r.get(j).cloned().unwrap_or(V::Null)).collect())], 1),
                        )
                    }))
                }
            },
            "REDUCE" => {
                let Some(m) = as_rows(&arg(1)) else { return V::Null };
                let mut acc = if absent(&arg(0)) { V::Null } else { arg(0) };
                let mut step = 0.0;
                for cell in m.into_iter().flatten() {
                    if cell.is_sol_error() {
                        return cell;
                    }
                    step += 1.0;
                    acc = call(&[acc, cell, V::Num(step)], 2);
                    if acc.is_sol_error() {
                        return acc;
                    }
                }
                acc
            }
            "SCAN" => {
                let v = arg(1);
                let Some(m) = as_rows(&v) else { return V::Null };
                let mut acc = if absent(&arg(0)) { V::Null } else { arg(0) };
                let mut step = 0.0;
                let mut poisoned: Option<V> = None;
                let out: Vec<Vec<V>> = m
                    .into_iter()
                    .map(|row| {
                        row.into_iter()
                            .map(|cell| {
                                if let Some(p) = &poisoned {
                                    return p.clone();
                                }
                                if cell.is_sol_error() {
                                    poisoned = Some(cell.clone());
                                    return cell;
                                }
                                step += 1.0;
                                acc = one("step", call(&[acc.clone(), cell, V::Num(step)], 2));
                                if acc.is_sol_error() {
                                    poisoned = Some(acc.clone());
                                }
                                acc.clone()
                            })
                            .collect()
                    })
                    .collect();
                like_input(&v, out)
            }
            "MAKEARRAY" => {
                if absent(&arg(0)) || absent(&arg(1)) {
                    return V::Null;
                }
                // JS's Math.max: NaN stays NaN, so a NaN side builds nothing along it.
                let js_max = |a: f64, b: f64| if a.is_nan() { a } else { a.max(b) };
                if crate::excel_functions::holds_text(&arg(0)) || crate::excel_functions::holds_text(&arg(1)) {
                    return crate::excel_functions::value_err("MAKEARRAY");
                }
                let side = |v: &V| js_max(js_unary(v).floor(), 0.0);
                let (r, c) = (side(&arg(0)), side(&arg(1)));
                // Each side counts as at least one, so a zero or NaN side can't hide a huge other one.
                let at_least_one = |x: f64| if x.is_nan() { 1.0 } else { x.max(1.0) };
                let cells = at_least_one(r) * at_least_one(c);
                if cells > MAX_GENERATED {
                    return V::err(sol_error(
                        ErrorCode::Overflow,
                        format!(
                            "MAKEARRAY count {} exceeds the 1000000 element limit",
                            crate::jsnum::number_to_string(cells)
                        ),
                    ));
                }
                let (r, c) = (if r.is_nan() { 0.0 } else { r }, if c.is_nan() { 0.0 } else { c });
                list(Vec::from_fn(r as usize, |i| {
                    list(
                        (0..c as usize)
                            .map(|j| {
                                one("cell", self.call_lambda(&lam, &[V::Num((i + 1) as f64), V::Num((j + 1) as f64)]))
                            })
                            .collect(),
                    )
                }))
            }
            "GROUPBY" => {
                if absent(&arg(0)) || absent(&arg(1)) {
                    return V::Null;
                }
                let items = |v: V| match v {
                    V::List(l) => l.as_ref().clone(),
                    other => vec![other],
                };
                let (ks, vs) = (items(arg(0)), items(arg(1)));
                let mut index: std::collections::HashMap<crate::fns_matrix::Key, usize> =
                    std::collections::HashMap::new();
                let mut groups: Vec<(V, Vec<V>)> = Vec::new();
                for (k, v) in ks.iter().zip(&vs) {
                    match index.get(&crate::fns_matrix::set_key(k)) {
                        Some(&g) => groups[g].1.push(v.clone()),
                        None => {
                            index.insert(crate::fns_matrix::set_key(k), groups.len());
                            groups.push((k.clone(), vec![v.clone()]));
                        }
                    }
                }
                list(groups.into_iter().map(|(k, vals)| list(vec![k, call(&[list(vals)], 1)])).collect())
            }
            _ => V::err(sol_error(ErrorCode::Name, format!("Unknown function {name}"))),
        }
    }
}

fn list(items: Vec<V>) -> V {
    V::List(Rc::new(items))
}

/// A matrix's rows, a list as one row, a value as a one-cell grid.
fn as_rows(v: &V) -> Option<Vec<Vec<V>>> {
    match v {
        V::Null | V::Undef => None,
        V::List(rs) if is_matrix(v) => {
            Some(rs.iter().map(|r| if let V::List(c) = r { c.as_ref().clone() } else { Vec::new() }).collect())
        }
        V::List(l) => Some(vec![l.as_ref().clone()]),
        other => Some(vec![vec![other.clone()]]),
    }
}

/// A matrix in answers a matrix; a list in answers its one row.
fn like_input(v: &V, mut rows: Vec<Vec<V>>) -> V {
    if !is_matrix(v) && rows.len() == 1 {
        return list(rows.pop().unwrap_or_default());
    }
    list(rows.into_iter().map(list).collect())
}

/// `Array.prototype.flat()`, one level.
fn flat1(v: &V) -> V {
    match v {
        V::List(l) => list(
            l.iter()
                .flat_map(|x| if let V::List(inner) = x { inner.as_ref().clone() } else { vec![x.clone()] })
                .collect(),
        ),
        other => other.clone(),
    }
}

/// A one-column or one-row table reads as its items ([[D85]] columnsStayColumns).
fn read_vectors(argv: &[V]) -> Option<(Vec<V>, bool)> {
    let mut first: Option<bool> = None;
    let mut changed = false;
    let out: Vec<V> = argv
        .iter()
        .map(|a| {
            if !is_matrix(a) {
                if first.is_none() && is_arr(a) {
                    first = Some(false);
                }
                return a.clone();
            }
            let V::List(rows) = a else { unreachable!() };
            if rows.len() > 1 && rows.iter().all(|r| row_len(r) == Some(1)) {
                first.get_or_insert(true);
                changed = true;
                return list(rows.iter().map(|r| if let V::List(c) = r { c[0].clone() } else { V::Undef }).collect());
            }
            if rows.len() == 1 {
                first.get_or_insert(false);
                changed = true;
                return rows[0].clone();
            }
            a.clone()
        })
        .collect();
    changed.then_some((out, first == Some(true)))
}

/// A list answer back as the column its input came in as.
fn as_column(r: V) -> V {
    match &r {
        V::List(l) if !l.iter().any(is_arr) => list(l.iter().map(|x| list(vec![x.clone()])).collect()),
        _ => r,
    }
}

/// What a type test answers for an error, for the type tests (only ISNONTEXT's is TRUE).
fn type_test_on_error(name: &str) -> Option<bool> {
    match name {
        "ISBLANK" | "ISNUMBER" | "ISTEXT" | "ISLOGICAL" | "ISBOOLEAN" => Some(false),
        "ISNONTEXT" => Some(true),
        _ => None,
    }
}

/// Whether a value is an error or holds one, at any depth.
fn holds_error(v: &V) -> bool {
    match v {
        V::List(items) => items.iter().any(holds_error),
        v => v.is_err(),
    }
}

/// `f` over every cell of a value, keeping its shape.
fn map_leaves(v: &V, f: &mut dyn FnMut(&V) -> V) -> V {
    match v {
        V::List(items) => V::List(std::rc::Rc::new(items.iter().map(|x| map_leaves(x, f)).collect())),
        v => f(v),
    }
}

/// The error a body called by name answers before it runs, as a formula's call scans for one: an error argument,
/// or for a range function an error among a list's cells. None for the error
/// handlers, which read errors.
pub fn argument_error(name: &str, argv: &[V]) -> Option<V> {
    argument_error_by(traits(name).as_deref(), argv)
}

/// `argument_error` with the name's traits looked up already.
pub fn argument_error_by(t: Option<&Traits>, argv: &[V]) -> Option<V> {
    if t.as_ref().is_some_and(|t| t.kind == Kind::Handler) {
        return None;
    }
    if let Some(e) = argv.iter().find_map(V::as_error) {
        return Some(e);
    }
    let t = t?;
    if t.kind != Kind::Range {
        return None;
    }
    let flat = argv.iter().map(|a| if !t.matrix_args && is_matrix(a) { flat1(a) } else { a.clone() }).collect();
    prep_range_args(t.prep, flat).err()
}

fn cx_refusal(name: &str) -> V {
    V::err(sol_error(ErrorCode::Type, format!("{name} doesn't compute on complex numbers. Use the IM* family")))
}

/// A list's first error answers, then its blanks go as `prep` says.
fn prep_range_args(prep: Prep, argv: Vec<V>) -> Result<Vec<V>, V> {
    match prep {
        Prep::Raw | Prep::Positional => Ok(argv),
        Prep::Default | Prep::Zero => argv.into_iter().map(|a| ready_list(prep, a)).collect(),
        Prep::Paired => match argv.iter().find_map(first_error) {
            Some(e) => Err(e),
            None => Ok(pair_blanks(argv)),
        },
    }
}

/// A position blank in any list drops from every list.
fn pair_blanks(argv: Vec<V>) -> Vec<V> {
    let lens: Vec<usize> = argv.iter().filter_map(|a| if let V::List(l) = a { Some(l.len()) } else { None }).collect();
    let Some(&n) = lens.iter().min() else { return argv };
    let keep: Vec<usize> =
        (0..n).filter(|&i| !argv.iter().any(|a| matches!(a, V::List(l) if is_missing(&l[i])))).collect();
    if keep.len() == n {
        return argv;
    }
    argv.into_iter()
        .map(|a| match a {
            V::List(l) => list(keep.iter().map(|&i| l[i].clone()).collect()),
            other => other,
        })
        .collect()
}

fn first_error(a: &V) -> Option<V> {
    let V::List(l) = a else { return None };
    l.iter().find_map(|v| match v {
        V::Err(_) => Some(v.clone()),
        V::Fx(code) => Some(V::err(fx_error_to_sol(*code))),
        _ => None,
    })
}

/// One list as `prep` reads it, its pairs aside for `Prep::Paired`: the same list when it holds no blank.
fn ready_list(prep: Prep, a: V) -> Result<V, V> {
    if matches!(prep, Prep::Raw | Prep::Positional) {
        return Ok(a);
    }
    if let Some(e) = first_error(&a) {
        return Err(e);
    }
    if prep == Prep::Paired {
        return Ok(a);
    }
    Ok(match a {
        V::List(l) if l.iter().any(is_missing) => list(
            l.iter()
                .filter_map(|v| match (is_missing(v), prep) {
                    (false, _) => Some(v.clone()),
                    (true, Prep::Zero) => Some(V::Num(0.0)),
                    (true, _) => None,
                })
                .collect(),
        ),
        other => other,
    })
}

/// Each argument read by its role; the answer is which slots the null rule must not blank on.
/// The slots a role settled beside the empty ones, or None where no role applies.
fn apply_arg_roles(name: &str, t: &Traits, empty: &[bool], argv: &mut [V]) -> Option<Vec<bool>> {
    if !t.has_roles() {
        return None;
    }
    let mut settled = empty.to_vec();
    for (i, v) in argv.iter_mut().enumerate() {
        let Some(role) = t.role(i) else { continue };
        settled[i] = true;
        *v = apply_role(role, v, &|| format!("{name}: argument {}", i + 1), true);
    }
    let group: Vec<usize> =
        (0..argv.len()).filter(|&i| matches!(t.role(i), Some(Role::Picks { required: true }))).collect();
    if !group.is_empty() && group.iter().all(|&i| matches!(argv[i], V::Undef)) {
        argv[group[0]] =
            V::err(sol_error(ErrorCode::Syntax, format!("{name}: no positions given, and they have no default")));
    }
    Some(settled)
}

/// With `picks_optional`, a picks role is read with `required` off.
fn apply_role(role: &Role, v: &V, label: &dyn Fn() -> String, picks_optional: bool) -> V {
    if v.is_sol_error() {
        return v.clone();
    }
    fn fill(v: &V, blank: &V) -> V {
        match v {
            V::List(l) => list(l.iter().map(|x| fill(x, blank)).collect()),
            V::Null | V::Undef => blank.clone(),
            other => other.clone(),
        }
    }
    let no_default = || V::err(sol_error(ErrorCode::Syntax, format!("{} is blank, and it has no default", label())));
    match role {
        Role::Setting { blank } => fill(v, &lowered(blank)),
        Role::Required => match v {
            V::List(l) => list(l.iter().map(|x| apply_role(role, x, label, picks_optional)).collect()),
            V::Null | V::Undef => no_default(),
            other => other.clone(),
        },
        Role::Picks { required } => {
            let out = match v {
                V::List(rows) if is_matrix(v) => list(
                    rows.iter()
                        .map(|r| match r {
                            V::List(cells) => list(
                                cells
                                    .iter()
                                    .map(|x| {
                                        if matches!(x, V::Null | V::Undef) {
                                            V::err(sol_error(
                                                ErrorCode::Syntax,
                                                format!("A position in {} is blank", label()),
                                            ))
                                        } else {
                                            x.clone()
                                        }
                                    })
                                    .collect(),
                            ),
                            V::Null | V::Undef => {
                                V::err(sol_error(ErrorCode::Syntax, format!("A position in {} is blank", label())))
                            }
                            other => other.clone(),
                        })
                        .collect(),
                ),
                V::List(l) => {
                    let kept: Vec<V> = l.iter().filter(|x| !matches!(x, V::Null | V::Undef)).cloned().collect();
                    if kept.is_empty() {
                        V::Undef
                    } else {
                        list(kept)
                    }
                }
                V::Null | V::Undef => V::Undef,
                other => other.clone(),
            };
            if matches!(out, V::Undef) && *required && !picks_optional {
                no_default()
            } else {
                out
            }
        }
    }
}

// ─── Names a formula reads ──────────────────────────────────────────────────────

fn is_eta_name(a: &Ast) -> bool {
    matches!(a, Ast::Name(n) if constant_value(n).is_none() && traits(&n.to_uppercase()).is_some_and(|t| t.resolves))
}

fn lambda_scope(args: &[Ast], bound: &[String]) -> Vec<String> {
    let mut inner = bound.to_vec();
    inner.extend(
        args[..args.len() - 1].iter().filter_map(|a| if let Ast::Name(n) = a { Some(n.clone()) } else { None }),
    );
    inner
}

/// The bare names a formula reads, first-seen order, past constants, LAMBDA parameters and the
/// functions an eta host takes by name.
pub fn variables(ast: &Ast) -> Vec<String> {
    fn walk(n: &Ast, out: &mut Vec<String>, bound: &[String]) {
        match n {
            Ast::Name(name) => {
                if constant_value(name).is_none() && !bound.contains(name) && !out.contains(name) {
                    out.push(name.clone());
                }
            }
            Ast::Call { name, args } => {
                let up = name.to_uppercase();
                if up == "LAMBDA" && !args.is_empty() {
                    walk(&args[args.len() - 1], out, &lambda_scope(args, bound));
                    return;
                }
                let eta = ETA_HOSTS.contains(&up.as_str());
                for a in args {
                    if !(eta && is_eta_name(a)) {
                        walk(a, out, bound);
                    }
                }
            }
            Ast::Apply { func, args } => {
                walk(func, out, bound);
                for a in args {
                    if !is_eta_name(a) {
                        walk(a, out, bound);
                    }
                }
            }
            Ast::Unary { arg, .. } | Ast::Percent(arg) => walk(arg, out, bound),
            Ast::Bin { l, r, .. } => {
                walk(l, out, bound);
                walk(r, out, bound);
            }
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(ast, &mut out, &[]);
    out
}

/// The names read by `@name` or `[name]`, first-seen order, past LAMBDA parameters.
pub fn row_refs(ast: &Ast) -> Vec<String> {
    fn walk(n: &Ast, out: &mut Vec<String>, bound: &[String]) {
        match n {
            Ast::AtCol(name) | Ast::WholeCol(name) => {
                if !bound.contains(name) && !out.contains(name) {
                    out.push(name.clone());
                }
            }
            Ast::Call { name, args } => {
                if name.eq_ignore_ascii_case("LAMBDA") && !args.is_empty() {
                    walk(&args[args.len() - 1], out, &lambda_scope(args, bound));
                    return;
                }
                for a in args {
                    walk(a, out, bound);
                }
            }
            Ast::Apply { func, args } => {
                walk(func, out, bound);
                for a in args {
                    walk(a, out, bound);
                }
            }
            Ast::Unary { arg, .. } | Ast::Percent(arg) => walk(arg, out, bound),
            Ast::Bin { l, r, .. } => {
                walk(l, out, bound);
                walk(r, out, bound);
            }
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(ast, &mut out, &[]);
    out
}

// ─── Values across the boundary ─────────────────────────────────────────────────

thread_local! {
    /// Lists the TS sent once under an id (`{"__def": id, "v": …}`) and names again by it (`{"__ref": id}`), so a
    /// formula called once per item doesn't re-send its captures each time ([[engineering#Performance]] linearWork). The TS forgets an
    /// id when its list is collected (`engine_forget`).
    static HELD: RefCell<FxHashMap<u64, V>> = RefCell::new(FxHashMap::default());
    static MISSING: Cell<bool> = const { Cell::new(false) };
}

thread_local! {
    /// The formulas `engine_eval` ran last, parsed once, each with an evaluator whose range memo outlives the call:
    /// `x - AVERAGE(vals)` over each item of a held list reads `vals` once ([[engineering#Performance]] linearWork).
    static FORMULAS: RefCell<Vec<(String, Rc<Compiled>)>> = const { RefCell::new(Vec::new()) };
}

/// A formula parsed once, with the evaluator whose memo it keeps.
struct Compiled {
    ast: Ast,
    eval: Eval<'static>,
}

const FORMULAS_KEPT: usize = 16;

/// `src` evaluated over `env`; None where it doesn't parse.
pub fn formula(src: &str, env: Env) -> Option<V> {
    let hit = FORMULAS.with(|f| f.borrow().iter().find(|(s, _)| s == src).map(|(_, c)| c.clone()));
    let compiled = match hit {
        Some(c) => c,
        None => {
            let c = Rc::new(Compiled {
                ast: crate::excel_formula::parse_formula(src)?,
                eval: Eval { memo_calls: true, ..Eval::default() },
            });
            if !crate::excel_formula::wholly_parenthesized(src) {
                c.eval.root.set(&c.ast as *const Ast as usize);
            }
            FORMULAS.with(|f| {
                let mut f = f.borrow_mut();
                if f.len() == FORMULAS_KEPT {
                    f.remove(0);
                }
                f.push((src.to_string(), c.clone()));
            });
            c
        }
    };
    let out = compiled.eval.run(&compiled.ast, &Rc::new(env.clone()));
    if crate::date_values::refuses_a_point(&out)
        && let Some(by_weight) = crate::date_values::by_point_weight(&compiled.ast, &env)
    {
        return Some(by_weight);
    }
    Some(out)
}

/// The readied lists the kept formulas' evaluators hold, let go with the other kept lists.
pub(crate) fn forget_readied() {
    FORMULAS.with(|f| {
        for (_, c) in f.borrow().iter() {
            c.eval.readied.borrow_mut().clear();
        }
    });
}

pub fn forget_held(ids: &[u64]) {
    HELD.with(|h| {
        let mut h = h.borrow_mut();
        for id in ids {
            h.remove(id);
        }
    });
    crate::excel_functions::forget_kept_lists();
}

/// Whether a `__ref` named a list the core doesn't hold since the last call; the call then goes to the TS.
pub fn take_missing() -> bool {
    MISSING.with(|m| m.replace(false))
}

/// A value as the TS sends it: arrays nest, `{"__undef": 1}` is undefined, `{"__lambda": …}` a wired LAMBDA or a
/// function named bare, `{"__def"}` and `{"__ref"}` a held list, anything else a cell.
pub fn decode_value(j: &serde_json::Value) -> V {
    use serde_json::Value as Json;
    match j {
        Json::Array(items) => list(items.iter().map(decode_value).collect()),
        Json::Object(o) if o.contains_key("__ref") => {
            o["__ref"].as_u64().and_then(|id| HELD.with(|h| h.borrow().get(&id).cloned())).unwrap_or_else(|| {
                MISSING.with(|m| m.set(true));
                V::Undef
            })
        }
        Json::Object(o) if o.contains_key("__def") => {
            let v = decode_value(o.get("v").unwrap_or(&Json::Null));
            if let Some(id) = o["__def"].as_u64() {
                HELD.with(|h| h.borrow_mut().insert(id, v.clone()));
            }
            v
        }
        Json::Object(o) if o.contains_key("__undef") => V::Undef,
        Json::Object(o) if o.contains_key("__date") => match cell_to_v(&crate::wire::decode_cell(&o["__date"])) {
            V::Num(n) => V::Date(n),
            _ => V::Num(f64::NAN),
        },
        Json::Object(o) if o.contains_key("__cx") => {
            let part = |i: usize| match o["__cx"].get(i).map(|p| cell_to_v(&crate::wire::decode_cell(p))) {
                Some(V::Num(n)) => n,
                _ => f64::NAN,
            };
            V::Cx(part(0), part(1))
        }
        Json::Object(o) if o.contains_key("__unit") => {
            let w = &o["__unit"];
            let num = |j: Option<&Json>| match j.map(|p| cell_to_v(&crate::wire::decode_cell(p))) {
                Some(V::Num(n)) => n,
                _ => f64::NAN,
            };
            let dim = w
                .get("dim")
                .and_then(Json::as_object)
                .map(|d| d.iter().map(|(k, x)| (k.clone(), num(Some(x)))).collect())
                .unwrap_or_default();
            V::Unit(Rc::new(crate::unit_dims::UnitCell {
                value: num(w.get("value")),
                dim,
                display: w.get("display").and_then(Json::as_str).map(String::from),
                ratio: w.get("ratio").and_then(Json::as_bool).unwrap_or(false),
                scale: w.get("scale").filter(|j| !j.is_null()).map(|j| num(Some(j))),
                offset: w.get("offset").filter(|j| !j.is_null()).map(|j| num(Some(j))),
                unit_dim: w
                    .get("udim")
                    .and_then(Json::as_object)
                    .map(|d| d.iter().map(|(k, x)| (k.clone(), num(Some(x)))).collect()),
            }))
        }
        Json::Object(o) if o.contains_key("__lambda") => {
            let w = &o["__lambda"];
            if let Some(name) = w.get("eta").and_then(Json::as_str) {
                return V::Lambda(Rc::new(LambdaV { eta: Some(name.to_uppercase()), ..Default::default() }));
            }
            let strs = |k: &str| -> Vec<String> {
                w.get(k)
                    .and_then(Json::as_array)
                    .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                    .unwrap_or_default()
            };
            let values = |k: &str| -> Option<Vec<V>> {
                w.get(k).and_then(Json::as_array).map(|a| a.iter().map(decode_value).collect())
            };
            let (params, captured) = (strs("params"), strs("captured"));
            let units = values("capturedValues").unwrap_or_default();
            // A λ frozen before its values crossed with their units carries only the ones its body reads.
            let read = values("readValues").unwrap_or_else(|| units.clone());
            let Some(src) = w.get("expr").and_then(Json::as_str) else {
                return V::err(sol_error(ErrorCode::Value, "This LAMBDA has no formula text to run"));
            };
            let Some(body) = crate::excel_formula::parse_formula(src) else {
                return V::err(sol_error(ErrorCode::Syntax, "The lambda body has a syntax error"));
            };
            let env: Env = captured.iter().cloned().zip(read.into_iter().chain(std::iter::repeat(V::Undef))).collect();
            let descriptions = w.get("descriptions").filter(|d| d.is_object()).map(|d| Rc::new(d.clone()));
            V::Lambda(Rc::new(LambdaV {
                params,
                body: Some(Rc::new(body)),
                env: Rc::new(env),
                eta: None,
                captured: Some(captured),
                src: Some(src.to_string()),
                units,
                descriptions,
                empty: strs("empty"),
            }))
        }
        _ => cell_to_v(&crate::wire::decode_cell(j)),
    }
}

// ─── Computed columns ───────────────────────────────────────────────────────────

/// What a computed column computes (`ComputedSpec`): a formula, or a bare wired LAMBDA called with each row's cells.
#[derive(Clone, Copy)]
pub enum ColumnSpec<'s> {
    Expr { ast: &'s Ast, lambdas: &'s [String] },
    Lambda(&'s LambdaV),
}

pub struct ColumnInputs<'a> {
    pub table: Table<'a>,
    /// `sideValue(name, "var")` for the names the formula reads bare that no column holds.
    pub sides: FxHashMap<String, V>,
    pub row_sides: FxHashMap<String, V>,
    pub reserved: Vec<String>,
    pub alias: FxHashMap<String, String>,
    pub rows: usize,
}

pub struct ColumnOutcome<C = crate::frame::FrameCell> {
    pub cells: Vec<C>,
    pub side_vars: Vec<String>,
    /// Every value the column computed is a date, so it is a Date column ([[D114]] dateIsAKind).
    pub dates: bool,
}

/// Each row's cell and the side inputs the formula reads, or the error that stops it.
pub fn column(spec: ColumnSpec, inp: ColumnInputs) -> Result<ColumnOutcome, crate::error_value::SolError> {
    column_with(spec, inp, crate::excel_formula::tag_computed_cell)
}

/// As `column`, each row's answer tagged by `tag`: a frame's one value per row, or a Cube's row that may hold a list.
/// Whether `n` reads no row: no `@` cell, no ROW(), no random draw, no parameter of a LAMBDA around it (`bound`,
/// lowered) and no LAMBDA it can't see into. Such a subtree answers the same on every row, so a computed column
/// computes it once ([[engineering#Performance]] linearWork). The largest such subtrees under a row-reading one go in `free`.
fn row_free<'a>(n: &'a Ast, bound: &[String], env: &Env, free: &mut Vec<&'a Ast>) -> bool {
    let unseen = |name: &str| bound.contains(&name.to_lowercase()) || matches!(env.get(name), Some(V::Lambda(_)));
    let varies = |name: &str| {
        let up = name.to_uppercase();
        up == "ROW" || crate::fns_random::NAMES.contains(&up.as_str())
    };
    // Each child's verdict; when this node reads a row, its row-free children are kept.
    let mut kids: Vec<(&'a Ast, bool)> = Vec::new();
    let mut visit = |c: &'a Ast, bound: &[String], kids: &mut Vec<(&'a Ast, bool)>| {
        let f = row_free(c, bound, env, free);
        kids.push((c, f));
        f
    };
    let own = match n {
        Ast::Num(..) | Ast::Str(_) | Ast::Bool(_) | Ast::Blank | Ast::WholeCol(_) => true,
        Ast::AtCol(_) => false,
        Ast::Name(name) => !unseen(name) && !varies(name),
        Ast::Unary { arg, .. } | Ast::Percent(arg) => visit(arg, bound, &mut kids),
        Ast::Bin { l, r, .. } => visit(l, bound, &mut kids) & visit(r, bound, &mut kids),
        Ast::Apply { func, args } => {
            visit(func, bound, &mut kids);
            for a in args {
                visit(a, bound, &mut kids);
            }
            false
        }
        Ast::Call { name, args } => match name.to_uppercase().as_str() {
            "LAMBDA" if !args.is_empty() => {
                let mut params = Vec::new();
                for p in &args[..args.len() - 1] {
                    let Ast::Name(v) = p else { return false };
                    params.push(v.as_str());
                }
                let body = &args[args.len() - 1];
                let inner: Vec<String> = bound.iter().cloned().chain(params.iter().map(|p| p.to_lowercase())).collect();
                visit(body, &inner, &mut kids);
                // A parameter may hold a LAMBDA that reads the row, so a body that calls one isn't row-free.
                !invokes(body, &inner[bound.len()..]) && reads_none(body, bound, &params, env)
            }
            _ => {
                let mut ok = !unseen(name) && !varies(name);
                for a in args {
                    ok &= visit(a, bound, &mut kids);
                }
                ok
            }
        },
    };
    if !own {
        free.extend(kids.into_iter().filter(|&(c, f)| f && hoistable(c)).map(|(c, _)| c));
    }
    own
}

/// Whether `n` reads no row and no name bound past the first `outer` of `bound`: a LAMBDA body's verdict for the
/// LAMBDA.
fn reads_none(n: &Ast, bound: &[String], params: &[&str], env: &Env) -> bool {
    let mut scratch = Vec::new();
    // Its own parameters read as row-free here, since the LAMBDA answers for them; a name is looked up as written.
    let mut env = env.clone();
    for p in params {
        env.remove(*p);
    }
    row_free(n, bound, &env, &mut scratch)
}

/// Whether `n` calls one of `names` (lowered), passes one to a function that calls its LAMBDA, or applies one.
fn invokes(n: &Ast, names: &[String]) -> bool {
    let mentions = |a: &Ast| {
        fn any(a: &Ast, names: &[String]) -> bool {
            match a {
                Ast::Name(v) => names.contains(&v.to_lowercase()),
                Ast::Unary { arg, .. } | Ast::Percent(arg) => any(arg, names),
                Ast::Bin { l, r, .. } => any(l, names) || any(r, names),
                Ast::Call { args, .. } => args.iter().any(|x| any(x, names)),
                Ast::Apply { func, args } => any(func, names) || args.iter().any(|x| any(x, names)),
                _ => false,
            }
        }
        any(a, names)
    };
    match n {
        Ast::Call { name, args } => {
            names.contains(&name.to_lowercase())
                || (LAMBDA_HOSTS.contains(&name.to_uppercase().as_str()) && args.iter().any(mentions))
                || args.iter().any(|a| invokes(a, names))
        }
        Ast::Apply { func, args } => mentions(func) || args.iter().any(mentions),
        Ast::Unary { arg, .. } | Ast::Percent(arg) => invokes(arg, names),
        Ast::Bin { l, r, .. } => invokes(l, names) || invokes(r, names),
        _ => false,
    }
}

/// A node worth keeping: a call or an operator. A LAMBDA's value holds the scope it was made in, so it isn't kept.
fn hoistable(n: &Ast) -> bool {
    match n {
        Ast::Call { name, .. } => !name.eq_ignore_ascii_case("LAMBDA"),
        Ast::Bin { .. } | Ast::Unary { .. } | Ast::Percent(_) => true,
        _ => false,
    }
}

pub fn column_with<C>(
    spec: ColumnSpec,
    inp: ColumnInputs,
    tag: fn(V) -> C,
) -> Result<ColumnOutcome<C>, crate::error_value::SolError> {
    column_hoisting(spec, inp, tag, true)
}

/// `column_with`, keeping row-free subtrees or not: the tests check that keeping them changes no answer.
fn column_hoisting<C>(
    spec: ColumnSpec,
    inp: ColumnInputs,
    tag: fn(V) -> C,
    hoist: bool,
) -> Result<ColumnOutcome<C>, crate::error_value::SolError> {
    let mut kinds = Kinds::default();
    let cols: FxHashMap<&str, Col> = match &inp.table {
        Table::Frame(f) => f.columns.iter().map(|c| (c.name.as_str(), Col::Frame(c))).collect(),
        Table::Rows(cs) => cs.iter().map(|c| (c.name.as_str(), Col::Row(c))).collect(),
    };
    let ctx = RowCtx {
        cols,
        alias: inp.alias,
        reserved: inp.reserved,
        rows: inp.rows,
        cursor: Cell::new(0),
        wholes: RefCell::default(),
        row_sides: inp.row_sides,
        at_verdict: RefCell::default(),
    };
    let ev = Eval { row: Some(&ctx), ..Eval::default() };
    let has_col = |n: &str| ctx.cols.contains_key(n);
    let side = |p: &str| inp.sides.get(p).cloned().unwrap_or(V::Undef);
    let mut side_vars: Vec<String> = Vec::new();
    // One binding per parameter: a column (whole, or this row's cell for a LAMBDA) or a side value.
    enum Bind<'c> {
        Col(Col<'c>),
        Side(V),
    }
    let params: Vec<String> = match &spec {
        ColumnSpec::Expr { ast, lambdas } => {
            let mut vs = variables(ast);
            for l in lambdas.iter() {
                if !vs.contains(l) {
                    vs.push(l.clone());
                }
            }
            vs
        }
        ColumnSpec::Lambda(lam) => lam.params.clone(),
    };
    let mut binds: Vec<Bind> = Vec::with_capacity(params.len());
    for p in &params {
        if let Some(target) = ctx.alias.get(p) {
            match ctx.cols.get(target.as_str()) {
                Some(c) => binds.push(Bind::Col(*c)),
                None => return Err(sol_error(ErrorCode::Ref, format!("No column \"{target}\" to bind \"{p}\" to"))),
            }
            continue;
        }
        if let Some(c) = ctx.cols.get(p.as_str()) {
            binds.push(Bind::Col(*c));
            continue;
        }
        if ctx.reserved.contains(p) {
            return Err(sol_error(
                ErrorCode::Ref,
                format!("\"{p}\" is a reserved input name. Rename the variable or the column"),
            ));
        }
        side_vars.push(p.clone());
        binds.push(Bind::Side(ctx.aligned(side(p))));
    }
    let mut cells = Vec::with_capacity(inp.rows);
    // ROW()'s row while the column runs, cleared on every way out.
    let row_at = |i: usize| crate::excel_functions::set_row_number(Some(i as f64 + 1.0));
    let _rows = DropGuard::new((), |()| crate::excel_functions::set_row_number(None));
    match spec {
        ColumnSpec::Expr { ast, .. } => {
            // Each cell is a formula whose last `+` or `-` snaps; the column holds the tree, not the text, so a formula
            // wholly in parentheses snaps here too.
            ev.root.set(ast as *const Ast as usize);
            for p in row_refs(ast) {
                if ctx.reserved.contains(&p) {
                    continue;
                }
                if let Some(target) = ctx.alias.get(&p) {
                    if !has_col(target) {
                        return Err(sol_error(ErrorCode::Ref, format!("No column \"{target}\" to bind \"{p}\" to")));
                    }
                    continue;
                }
                if !has_col(&p) && !side_vars.contains(&p) {
                    side_vars.push(p);
                }
            }
            // Every binding is a whole column or a side value, so one env serves every row.
            let env: Env = params
                .iter()
                .zip(&binds)
                .map(|(p, b)| {
                    (
                        p.clone(),
                        match b {
                            Bind::Col(c) => ctx.whole_of(*c),
                            Bind::Side(v) => v.clone(),
                        },
                    )
                })
                .collect();
            let env = Rc::new(env);
            if hoist && inp.rows > 1 {
                let mut free = Vec::new();
                if row_free(ast, &[], &env, &mut free) && hoistable(ast) {
                    free.push(ast);
                }
                ev.hoisted.borrow_mut().extend(free.into_iter().map(|n| (n as *const Ast, None)));
                ev.hoists.set(!ev.hoisted.borrow().is_empty());
            }
            for i in 0..inp.rows {
                ctx.cursor.set(i);
                row_at(i);
                let v = ev.run(ast, &env);
                kinds.note(&v, cells.len());
                cells.push(tag(v));
            }
        }
        ColumnSpec::Lambda(lam) => {
            let mut argv: Vec<V> = Vec::with_capacity(binds.len());
            for i in 0..inp.rows {
                ctx.cursor.set(i);
                row_at(i);
                argv.clear();
                let mut err: Option<V> = None;
                for b in &binds {
                    let v = match b {
                        Bind::Col(c) => c.cell(i),
                        Bind::Side(v) => v.clone(),
                    };
                    // A parameter's error cell answers the row before the body runs.
                    if err.is_none() && matches!(b, Bind::Col(_)) && v.is_sol_error() {
                        err = Some(v.clone());
                    }
                    argv.push(v);
                }
                let v = match err {
                    Some(e) => e,
                    None => ev.call_lambda(lam, &argv),
                };
                kinds.note(&v, cells.len());
                cells.push(tag(v));
            }
        }
    }
    // A column of one kind can't show a date beside another kind: each date there is #TYPE! ([[C137]] datesNeverSerials).
    if kinds.census.beside_dates().is_some() {
        for &i in &kinds.at {
            cells[i] = tag(crate::date_values::column_mixed());
        }
    }
    Ok(ColumnOutcome { cells, side_vars, dates: kinds.census.only_dates() })
}

/// What a column's values hold (`Census`), and the rows of its dates.
#[derive(Default)]
struct Kinds {
    census: crate::value_kinds::Census,
    at: Vec<usize>,
}

impl Kinds {
    fn note(&mut self, v: &V, row: usize) {
        if matches!(v, V::Fx(_)) {
            return;
        }
        if matches!(v, V::Date(_)) {
            self.at.push(row);
        }
        self.census.note(v);
    }
}

#[cfg(test)]
mod hoist_tests {
    use super::*;
    use crate::frame::{FrameCell, FrameColType, FrameColumn, FrameValue};

    fn formula(next: &mut dyn FnMut(usize) -> usize, depth: usize) -> String {
        const LEAVES: [&str; 12] = ["@a", "@b", "@t", "a", "b", "t", "2", "0.5", "\"x\"", "ROW()", "TRUE", "-1"];
        if depth == 0 || next(4) == 0 {
            return LEAVES[next(LEAVES.len())].to_string();
        }
        let mut e = || formula(next, depth - 1);
        let (x, y, z) = (e(), e(), e());
        match next(24) {
            0 => format!("-({x})"),
            1..=6 => format!("({x} {} {y})", ["+", "-", "*", "/", "&", "=", "<"][next(7)]),
            7 => format!("SUM({x})"),
            8 => format!("AVERAGE({x})"),
            9 => format!("MAX({x}, {y})"),
            10 => format!("IF({x}, {y}, {z})"),
            11 => format!("IFERROR({x}, {y})"),
            12 => format!("LEN({x})"),
            13 => format!("COUNTIF(a, {x})"),
            14 => format!("SUMIFS(b, a, {x})"),
            15 => format!("XLOOKUP({x}, a, b, \"none\")"),
            16 => format!("INDEX(a, {x})"),
            17 => format!("LARGE(b, {x})"),
            18 => format!("RANK({x}, b)"),
            19 => format!("SUM(MAP(a, LAMBDA(v, v + {x})))"),
            20 => format!("TEXTJOIN(\",\", TRUE, {x})"),
            21 => format!("PERCENTRANK(b, {x})"),
            22 => format!("ROUND({x}, 1)"),
            _ => format!("COUNT({x})"),
        }
    }

    #[test]
    fn keeping_row_free_subtrees_changes_no_answer() {
        let n = 9;
        let num =
            |i: usize, m: usize| if i % 4 == 3 { FrameCell::Null } else { FrameCell::Num((i * m % 7) as f64 - 2.0) };
        let f = FrameValue {
            columns: vec![
                FrameColumn::new("a", FrameColType::Number, Vec::from_fn(n, |i| num(i, 3))),
                FrameColumn::new("b", FrameColType::Number, Vec::from_fn(n, |i| num(i, 5))),
                FrameColumn::new(
                    "t",
                    FrameColType::String,
                    Vec::from_fn(n, |i| FrameCell::Str(Rc::from(["x", "y", ""][i % 3]))),
                ),
            ],
        };
        let mut seed = 5u64;
        let mut next = |m: usize| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as usize % m
        };
        let mut hoisted = 0;
        for _ in 0..3000 {
            let src = formula(&mut next, 4);
            let Some(ast) = crate::excel_formula::parse_formula(&src) else { continue };
            let run = |hoist: bool| {
                let inp = ColumnInputs {
                    table: Table::Frame(&f),
                    sides: Default::default(),
                    row_sides: Default::default(),
                    reserved: vec![],
                    alias: Default::default(),
                    rows: n,
                };
                match column_hoisting(ColumnSpec::Expr { ast: &ast, lambdas: &[] }, inp, |v| v, hoist) {
                    Ok(o) => format!("{:?}", o.cells),
                    Err(e) => format!("{e:?}"),
                }
            };
            assert_eq!(run(true), run(false), "{src}");
            let mut free = Vec::new();
            hoisted += usize::from(row_free(&ast, &[], &Env::default(), &mut free) || !free.is_empty());
        }
        assert!(hoisted > 500, "{hoisted}");
    }
}

#[cfg(test)]
mod fx_error_attribution_tests {
    use super::*;

    fn eval_src(src: &str, env: Env) -> V {
        let ast = crate::excel_formula::parse_formula(src).expect(src);
        let ev = Eval::default();
        ev.snap_at(&ast);
        ev.run(&ast, &Rc::new(env))
    }

    fn err_msg(v: &V) -> String {
        match v {
            V::Err(e) => e.message.clone(),
            other => panic!("expected error, got {other:?}"),
        }
    }

    #[test]
    fn sibling_calls_keep_their_own_function_names() {
        // Binary ops evaluate both sides before picking the left error; SYD answers V::Fx(Num).
        assert_eq!(
            err_msg(&eval_src(r#"ABS("a") + SYD(100, 10, 0, 1)"#, Env::default())),
            "ABS needs a number, not text"
        );
        // LAMBDA and CHOOSE evaluate sibling error calls before returning the first.
        assert_eq!(
            err_msg(&eval_src(r#"LAMBDA(x, y, x)(ABS("a"), SYD(100, 10, 0, 1))"#, Env::default())),
            "ABS needs a number, not text"
        );
        assert_eq!(
            err_msg(&eval_src(r#"CHOOSE(1, ABS("a"), SYD(100, 10, 0, 1))"#, Env::default())),
            "ABS needs a number, not text"
        );
        // A list built from two failing calls keeps each call's own message.
        let mut ids = Env::default();
        ids.insert("ids".into(), V::List(Rc::new(vec![V::Num(1.0), V::Num(2.0)])));
        let V::List(items) = eval_src(r#"MAP(ids, LAMBDA(i, IF(i = 1, ABS("a"), SYD(100, 10, 0, 1))))"#, ids) else {
            panic!("expected list");
        };
        assert_eq!(err_msg(&items[0]), "ABS needs a number, not text");
        assert_eq!(err_msg(&items[1]), "SYD has no answer for these arguments: one is out of its range");
    }

    #[test]
    fn range_and_handler_wrappers_preserve_origin_message() {
        let mut env = Env::default();
        env.insert("xs".into(), V::List(Rc::new(vec![V::str("a"), V::Num(1.0)])));
        assert_eq!(err_msg(&eval_src("SUM(ABS(xs))", env)), "ABS needs a number, not text");
        assert_eq!(
            err_msg(&eval_src(r#"IFERROR(ABS("a"), SYD(100, 10, 0, 1))"#, Env::default())),
            "SYD has no answer for these arguments: one is out of its range"
        );
        let mut env_err = Env::default();
        env_err.insert("err_in".into(), V::err(sol_error(ErrorCode::DivZero, "upstream div zero")));
        assert_eq!(err_msg(&eval_src("ABS(err_in)", env_err)), "upstream div zero");
    }

    #[test]
    fn unrelated_errors_do_not_strip_function_names() {
        assert_eq!(err_msg(&eval_src(r#"NOT("a")"#, Env::default())), "NOT needs TRUE, FALSE or a number, not text");
        // Unselected branch error in SWITCH must not strip SWITCH's own #N/A name.
        assert_eq!(
            err_msg(&eval_src("SWITCH(1, 2, 1/0)", Env::default())),
            "SWITCH has no value here: an argument is missing or nothing matched"
        );
        // Broadcast over a list with an upstream error in one row keeps both the upstream error and the other row's name.
        let mut env = Env::default();
        let upstream = V::err(sol_error(ErrorCode::DivZero, "upstream div zero"));
        env.insert("xs".into(), V::List(Rc::new(vec![upstream.clone(), V::str("a")])));
        let V::List(abs_out) = eval_src("ABS(xs)", env.clone()) else { panic!("expected list") };
        assert_eq!(err_msg(&abs_out[0]), "upstream div zero");
        assert_eq!(err_msg(&abs_out[1]), "ABS needs a number, not text");
        let V::List(not_out) = eval_src("NOT(xs)", env) else { panic!("expected list") };
        assert_eq!(err_msg(&not_out[0]), "upstream div zero");
        assert_eq!(err_msg(&not_out[1]), "NOT needs TRUE, FALSE or a number, not text");
        let mut env_syd = Env::default();
        env_syd.insert("xs".into(), V::List(Rc::new(vec![upstream, V::Num(100.0)])));
        let V::List(syd_out) = eval_src("SYD(xs, 10, 0, 1)", env_syd) else { panic!("expected list") };
        assert_eq!(err_msg(&syd_out[0]), "upstream div zero");
        assert_eq!(err_msg(&syd_out[1]), "SYD has no answer for these arguments: one is out of its range");
    }
}
