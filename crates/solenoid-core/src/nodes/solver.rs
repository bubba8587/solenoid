//! [[A1]] visualGraphCalculator. The Solver card: a linear or whole-number program (`tree/specs/computation/frame-analysis-verbs.md`
//! § Solver). Options holds a row per option and the column to maximize or minimize; the Solver adds the variable
//! column (its Variable name, a Number, Integer or Boolean per option). The card's constraints (its `limitList`) each
//! measure the variable (a total, a weighted average, a share, how many options use it, or each option on its own),
//! optionally where a column is a value, once or for each group of a column, against a limit. Constraints on each
//! option's own variable are its bounds; no Options column is read by its name alone. The engine is `crate::lp`.

use super::frames::{frame_in, frame_v, num_column, str_input, trimmed};
use super::matrix::wired_lambda;
use super::measure::{meet, Measure};
use super::queue::{key, keys, position, taken};
use super::{err, Answer, Call, Column, Cv, Frame};
use crate::error_value::{sol_error, ErrorCode};
use crate::eval::Eval;
use crate::excel_criteria::{card_criterion, Op};
use crate::excel_functions::{value_text, V};
use crate::frame::FrameColType;
use crate::lp::{solve, solve_scaled, Outcome, Program, Sign};
use serde_json::Value as Json;
use std::rc::Rc;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    match kind {
        "SolverNode" => Some(solver(c)),
        "AssignmentNode" => Some(assignment(c)),
        "ShortestPathNode" => Some(shortest_path(c)),
        "ParetoNode" => Some(pareto(c)),
        "StaffingNode" => Some(staffing(c)),
        _ => None,
    }
}

/// The dense engine is for tables, not models: at most this many options and limits, and a tableau of at most this many
/// cells (25 million, 200 MB).
const MAX_OPTIONS: usize = 5000;
const MAX_LIMITS: usize = 2000;
const MAX_CELLS: usize = 25_000_000;
/// Assignment's grid, and Pareto's options, at most this many a side.
const MAX_SIZE: usize = 1500;
/// The variable column's name when Variable name is empty.
const VARIABLE: &str = "Amount";

fn num(v: Option<&V>) -> Option<f64> {
    match v {
        Some(V::Num(n) | V::Date(n)) if n.is_finite() => Some(*n),
        Some(V::Bool(b)) => Some(f64::from(u8::from(*b))),
        _ => None,
    }
}

/// What a cell that isn't a number answers with: its own error where it holds one ([[E10]] pickVsAggregateErrors), else `#VALUE!`.
fn unusable(v: Option<&V>, message: String) -> V {
    match v {
        Some(e @ V::Err(_)) => e.clone(),
        _ => err(ErrorCode::Value, message),
    }
}

fn blank(v: Option<&V>) -> bool {
    match v {
        None | Some(V::Null | V::Undef) => true,
        Some(V::Num(n)) => n.is_nan(),
        Some(V::Str(s)) => s.trim().is_empty(),
        _ => false,
    }
}

/// Whether an Options cell is the Is value a limit names: numbers by value, text ignoring case.
fn same(a: Option<&V>, b: Option<&V>) -> bool {
    match (num(a), num(b)) {
        (Some(x), Some(y)) => x == y,
        _ => key(&a.map(value_text).unwrap_or_default()) == key(&b.map(value_text).unwrap_or_default()),
    }
}

/// What a limit measures over its options ([[A1]] visualGraphCalculator; `frame-analysis-verbs.md` § Solver).
#[derive(Clone, Copy, PartialEq)]
enum Measured {
    /// Σ column × amount.
    Total,
    /// Σ column × amount ÷ Σ amount: the column's average, weighted by the amounts (a blend's fat).
    Average,
    /// Σ column × amount over the options counted ÷ the same over every option.
    Share,
    /// How many options get any amount.
    Used,
    /// Column × amount, for each option on its own.
    Each,
    /// One option, named by its cells: the Solver holds it to the bound, and reports what holding it costs.
    Row,
}

/// The relation a constraint holds its measure to its limit by. `<`, `>` and `≠` hold exactly only a whole-number
/// measure (`<` 5 is `<=` 4); 0 or at least is each option's own variable alone.
#[derive(Clone, Copy, PartialEq)]
enum Rule {
    Cmp(Sign),
    Less,
    Greater,
    NotEqual,
    ZeroOrAtLeast,
    Unknown,
}

impl Rule {
    fn text(self) -> &'static str {
        match self {
            Rule::Cmp(Sign::Le) => "<=",
            Rule::Cmp(Sign::Ge) => ">=",
            Rule::Cmp(Sign::Eq) => "=",
            Rule::Less => "<",
            Rule::Greater => ">",
            Rule::NotEqual => "<>",
            Rule::ZeroOrAtLeast => "0 or >=",
            Rule::Unknown => "?",
        }
    }
    fn strict(self) -> bool {
        matches!(self, Rule::Less | Rule::Greater | Rule::NotEqual)
    }
}

/// A saved limit: `{ measure, of, by, where, is, sign, limit, limitColumn }`.
struct LimitSpec {
    measure: Measured,
    of: String,
    by: String,
    filter: String,
    /// For each and Only where were added and their column not yet chosen: the limit can't be read.
    by_unchosen: bool,
    filter_unchosen: bool,
    is: V,
    /// How Where's column is held to `is`: `=` unless the constraint says otherwise (the SUMIFS card's names).
    is_op: Op,
    rule: Rule,
    bound: f64,
    bound_col: String,
    /// Specific row: the option's cells by column, as the rule was set; every one must match.
    row: Vec<(String, V)>,
}

impl LimitSpec {
    /// Each option's own variable: the constraint is a bound on each option it counts, not a row of the program.
    fn on_amount(&self) -> bool {
        self.measure == Measured::Each && self.of.is_empty()
    }
}

fn limit_specs(c: &Call) -> Vec<LimitSpec> {
    let Some(Json::Array(list)) = c.field("limitList") else { return Vec::new() };
    let text = |e: &Json, k: &str| e.get(k).and_then(Json::as_str).map(|s| s.trim().to_string()).unwrap_or_default();
    list.iter()
        .map(|e| LimitSpec {
            measure: match e.get("measure").and_then(Json::as_str) {
                Some("average") => Measured::Average,
                Some("share") => Measured::Share,
                Some("used") => Measured::Used,
                Some("each") => Measured::Each,
                Some("row") => Measured::Row,
                _ => Measured::Total,
            },
            of: text(e, "of"),
            by: text(e, "by"),
            filter: text(e, "where"),
            by_unchosen: e.get("by").is_some_and(|v| v.is_string()) && text(e, "by").is_empty(),
            filter_unchosen: e.get("where").is_some_and(|v| v.is_string()) && text(e, "where").is_empty(),
            is: match e.get("is") {
                Some(Json::String(s)) if !s.trim().is_empty() => V::str(s.trim()),
                Some(Json::Number(n)) => V::Num(n.as_f64().unwrap_or(f64::NAN)),
                _ => V::Null,
            },
            is_op: e.get("isOp").and_then(Json::as_str).and_then(Op::of_card).unwrap_or(Op::Eq),
            rule: match e.get("sign").and_then(Json::as_str) {
                None | Some("le") => Rule::Cmp(Sign::Le),
                Some("ge") => Rule::Cmp(Sign::Ge),
                Some("eq") => Rule::Cmp(Sign::Eq),
                Some("lt") => Rule::Less,
                Some("gt") => Rule::Greater,
                Some("ne") => Rule::NotEqual,
                Some("semi") => Rule::ZeroOrAtLeast,
                Some(_) => Rule::Unknown,
            },
            bound: match e.get("limit") {
                Some(Json::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
                _ => f64::NAN,
            },
            bound_col: text(e, "limitColumn"),
            row: match e.get("row") {
                Some(Json::Object(cells)) => cells
                    .iter()
                    .map(|(k, v)| {
                        let v = match v {
                            Json::Number(n) => V::Num(n.as_f64().unwrap_or(f64::NAN)),
                            Json::String(s) => V::str(s),
                            Json::Bool(b) => V::Bool(*b),
                            _ => V::Null,
                        };
                        (k.clone(), v)
                    })
                    .collect(),
                _ => Vec::new(),
            },
        })
        .collect()
}

fn text_column(name: &str, values: Vec<V>) -> Column {
    Column { name: name.to_string(), ty: FrameColType::String, values, unit: None, format: None, raw: None }
}

/// How a built limit reports what the plan uses of it.
enum Report {
    /// Σ a × amount.
    Linear(Vec<f64>),
    /// Σ top × amount ÷ Σ bottom × amount.
    Ratio(Vec<f64>, Vec<f64>),
    /// How many of these options get any amount.
    Count(Vec<usize>),
    /// One option's amount, held by its bounds rather than a row of the program.
    Bound(usize),
}

/// One constraint of the program, as the Constraints output lists it: `sign` and `bound` as the program holds it
/// (`<` 5 held as `<=` 4), `rule` and `limit` as the constraint says it.
struct Built {
    label: String,
    sign: Sign,
    bound: f64,
    rule: Rule,
    limit: f64,
    report: Report,
    unit: Measure,
    /// The row's dual is the goal's change for one more of `bound` (a Total or Each limit); not for a ratio or a count.
    priced: bool,
    /// A Specific row rule: the Constraints table reports the goal's cost of holding it, solved again without it.
    pin: bool,
}

fn cell(fr: &Frame, j: usize, r: usize) -> Option<&V> {
    fr.columns[j].values.get(r)
}

/// Points a goal formula is first read at across each option's range, and the rounds that each read more points near
/// the last answer, at half the spacing of the round before.
const CURVE_STEPS: usize = 16;
const CURVE_ROUNDS: usize = 14;

/// An option's pieces of the curve: the option, each piece's variable and width, and the kinks (below).
type Pieces = (usize, Vec<(usize, f64)>, Vec<usize>);

/// A kink's switch: its variable, the pieces it fills and their width, the pieces it opens and their width.
type Switch = (usize, Vec<usize>, f64, Vec<usize>, f64);

struct Curved {
    x: Vec<f64>,
    duals: Option<Vec<f64>>,
    stopped: bool,
    /// Some option's curve isn't the shape a plain LP fills in order, so whole-number switches chose its pieces.
    bumpy: bool,
}

/// The Solver with a goal formula: separable programming. Each option's formula, read at points across its range, is
/// a line through them; one variable per piece, in order, carries the amount (Dantzig 1960). Where the pieces' slopes
/// fall (rise, minimizing) the LP fills them in order by itself; elsewhere a whole-number switch per piece makes it,
/// and branch and bound picks the pieces. Each later round reads more points near the last answer. `program` is the
/// linear Solver (its goal column, already signed for maximizing); `value` is the formula's answer for option i at an
/// amount.
fn curved(
    program: &Program,
    scale: &[f64],
    n_opt: usize,
    value: &dyn Fn(usize, f64) -> Result<f64, V>,
    sense: f64,
    unbounded: &dyn Fn(usize, &str) -> V,
) -> Result<Curved, V> {
    let n = program.c.len();
    // Each option's range: its bounds, or to the most the limits let it reach.
    let mut lo = program.lo.clone();
    let mut hi = program.hi.clone();
    for i in 0..n_opt {
        if hi[i].is_finite() {
            continue;
        }
        let mut c = vec![0.0; n];
        c[i] = 1.0;
        let reach =
            Program { c, rows: program.rows.clone(), lo: lo.clone(), hi: program.hi.clone(), whole: vec![false; n] };
        hi[i] = match solve(&reach) {
            Outcome::Best { x, .. } => x[i],
            Outcome::Unfinished => return Err(unfinished()),
            Outcome::Infeasible => return Err(err(ErrorCode::Solve, "No plan meets every constraint")),
            Outcome::Unbounded => return Err(unbounded(i, "so the formula has a range")),
        };
    }
    for i in 0..n {
        if program.whole[i] {
            lo[i] = lo[i].ceil();
            hi[i] = hi[i].floor();
        }
    }
    let points = |i: usize, near: &[f64]| -> Vec<f64> {
        let (a, b) = (lo[i], hi[i]);
        let mut p: Vec<f64> = if program.whole[i] && b - a <= (2 * CURVE_STEPS) as f64 {
            (0..=(b - a) as usize).map(|k| a + k as f64).collect()
        } else {
            (0..=CURVE_STEPS).map(|k| a + (b - a) * k as f64 / CURVE_STEPS as f64).collect()
        };
        p.extend(near.iter().map(|&t| t.clamp(a, b)));
        if program.whole[i] {
            p.iter_mut().for_each(|t| *t = t.round());
        }
        p.sort_by(f64::total_cmp);
        p.dedup_by(|x, y| (*x - *y).abs() <= 1e-9 * (1.0 + y.abs()));
        p
    };
    let mut near: Vec<Vec<f64>> = vec![Vec::new(); n_opt];
    let mut last = None;
    for round in 0..CURVE_ROUNDS {
        // Variables: the amounts, then each option's pieces, then the switches of the options that need them.
        let mut c = program.c.clone();
        let (mut vlo, mut vhi, mut whole) = (lo.clone(), hi.clone(), program.whole.clone());
        let mut vscale = scale.to_vec();
        let mut rows: Vec<(Vec<f64>, Sign, f64)> = Vec::new();
        // Each option's pieces (variable, width) and its kinks: the k where piece k+1 is steeper than piece k.
        let mut pieces: Vec<Pieces> = Vec::new();
        let mut bumpy = false;
        for i in 0..n_opt {
            let p = points(i, &near[i]);
            let ys = p.iter().map(|&t| value(i, t)).collect::<Result<Vec<f64>, V>>()?;
            let first = c.len();
            let mut list = Vec::new();
            let mut slopes = Vec::new();
            for k in 1..p.len() {
                let w = p[k] - p[k - 1];
                let slope = (ys[k] - ys[k - 1]) / w * sense;
                c.push(slope);
                vlo.push(0.0);
                vhi.push(w);
                whole.push(false);
                vscale.push(1.0);
                list.push((first + k - 1, w));
                slopes.push(slope);
            }
            let kinks: Vec<usize> = (0..slopes.len().saturating_sub(1))
                .filter(|&k| slopes[k + 1] > slopes[k] + 1e-9 * (1.0 + slopes[k].abs()))
                .collect();
            bumpy |= !kinks.is_empty();
            pieces.push((i, list, kinks));
        }
        // A switch only at a kink (a setup fee, a price break): there piece k must be full before piece k+1 starts,
        // which the LP won't do by itself since k+1 pays better. Between kinks the slopes fall, so the LP fills those
        // pieces in order unprompted. Switch k on: pieces 0 to k all full (piece k alone would let the plan skip dearer ones before it); off: every piece after k empty (any of them may pay
        // better than k, so gating only k+1 would let the plan skip past the kink).
        let mut switches: Vec<Switch> = Vec::new();
        for (_, list, kinks) in &pieces {
            for &k in kinks {
                let z = c.len();
                c.push(0.0);
                vlo.push(0.0);
                vhi.push(1.0);
                whole.push(true);
                let later: Vec<usize> = list[k + 1..].iter().map(|&(v, _)| v).collect();
                let room: f64 = list[k + 1..].iter().map(|&(_, w)| w).sum();
                let filled: Vec<usize> = list[..=k].iter().map(|&(v, _)| v).collect();
                let wide: f64 = list[..=k].iter().map(|&(_, w)| w).sum();
                vscale.push(wide.max(room));
                switches.push((z, filled, wide, later, room));
            }
        }
        let width = c.len();
        let pad = |mut r: Vec<f64>| {
            r.resize(width, 0.0);
            r
        };
        for (a, s, b) in &program.rows {
            rows.push((pad(a.clone()), *s, *b));
        }
        let limits = rows.len();
        for (i, list, _) in &pieces {
            let mut r = vec![0.0; width];
            r[*i] = 1.0;
            for (j, _) in list {
                r[*j] = -1.0;
            }
            rows.push((r, Sign::Eq, lo[*i]));
        }
        for (z, filled, w, later, room) in &switches {
            let mut r = vec![0.0; width];
            for &j in filled {
                r[j] = -1.0;
            }
            r[*z] = *w;
            rows.push((r, Sign::Le, 0.0));
            let mut r = vec![0.0; width];
            for &j in later {
                r[j] = 1.0;
            }
            r[*z] = -room;
            rows.push((r, Sign::Le, 0.0));
        }
        // The tableau's rows: these, and one for each variable with an upper bound (every piece and switch has one).
        let tableau = rows.len() + vhi.iter().filter(|h| h.is_finite()).count();
        if tableau.saturating_mul(width + 2 * tableau) > MAX_CELLS {
            return Err(err(
                ErrorCode::Domain,
                "Too large for the Solver with a goal formula: fewer options or constraints",
            ));
        }
        match solve_scaled(&Program { c, rows, lo: vlo, hi: vhi, whole }, Some(&vscale)) {
            Outcome::Best { x, duals, stopped, .. } => {
                // Only the points around this answer are kept for the next round, so a round's work stays the same.
                for (i, nr) in near.iter_mut().enumerate() {
                    let step = (hi[i] - lo[i]) / CURVE_STEPS as f64 / f64::from(2u32 << round.min(30));
                    let step = if program.whole[i] { step.max(1.0).round() } else { step };
                    nr.clear();
                    nr.extend((1..=2).flat_map(|j| [x[i] - step * j as f64, x[i] + step * j as f64]));
                    nr.push(x[i]);
                }
                last = Some(Curved { x: x[..n].to_vec(), duals: duals.map(|d| d[..limits].to_vec()), stopped, bumpy });
            }
            Outcome::Unfinished => return Err(unfinished()),
            Outcome::Infeasible => return Err(err(ErrorCode::Solve, "No plan meets every constraint")),
            Outcome::Unbounded => {
                return Err(err(ErrorCode::Solve, "The goal grows without end: a constraint is missing"))
            }
        }
    }
    Ok(last.expect("one round"))
}

/// Starting plans the nonlinear search runs from, and its steps from each.
const SEARCH_STARTS: usize = 6;
const SEARCH_STEPS: usize = 200;

/// The Solver with a goal formula that reads the plan's totals, so an option's worth depends on the others: sequential
/// linear programming in a trust region (Griffith & Stewart 1961; Fletcher's box). From a plan meeting every limit,
/// the goal's slope in each amount (central differences) is maximized by the LP within a box around the plan; a step
/// that improves the goal is taken and the box doubles, one that doesn't quarters it, until the box is too small to
/// matter. It runs from the LP's own best plan and from corners the limits allow in fixed pseudo-random directions,
/// keeping the best: a local best each, not proven best overall. Returns the plan, its goal, the starts run, and
/// whether branch and bound stopped short in some step.
fn search(
    program: &Program,
    scale: &[f64],
    n_opt: usize,
    goal: &dyn Fn(&[f64]) -> Result<f64, V>,
    sense: f64,
    unbounded: &dyn Fn(usize, &str) -> V,
) -> Result<(Vec<f64>, f64, usize, bool), V> {
    let n = program.c.len();
    // Each option's range, for the box's size: its bounds, or to the most the limits let it reach.
    let mut span = vec![1.0; n];
    for i in 0..n {
        let top = if program.hi[i].is_finite() {
            program.hi[i]
        } else {
            let mut c = vec![0.0; n];
            c[i] = 1.0;
            match solve(&Program { c, whole: vec![false; n], ..program.clone() }) {
                Outcome::Best { x, .. } => x[i],
                Outcome::Unfinished => return Err(unfinished()),
                Outcome::Infeasible => return Err(err(ErrorCode::Solve, "No plan meets every constraint")),
                Outcome::Unbounded if i < n_opt => return Err(unbounded(i, "so the search has a range")),
                Outcome::Unbounded => program.lo[i] + 1.0,
            }
        };
        span[i] = (top - program.lo[i]).max(1e-9);
    }
    // Starting plans: the LP's best for the goal column, then corners in fixed directions (a xorshift, seeded).
    let mut seed: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut rand = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed >> 11) as f64 / (1u64 << 53) as f64
    };
    let mut starts = Vec::new();
    for k in 0..SEARCH_STARTS {
        let c: Vec<f64> = if k == 0 { program.c.clone() } else { (0..n).map(|_| rand() * 2.0 - 1.0).collect() };
        if let Outcome::Best { x, .. } = solve_scaled(&Program { c, ..program.clone() }, Some(scale)) {
            starts.push(x);
        }
    }
    if starts.is_empty() {
        return Err(err(ErrorCode::Solve, "No plan meets every constraint"));
    }
    let ran = starts.len();
    let mut best: Option<(Vec<f64>, f64)> = None;
    let mut stopped = false;
    for mut x in starts {
        let mut fx = goal(&x)? * sense;
        let mut radius = 0.25;
        for _ in 0..SEARCH_STEPS {
            if radius < 1e-7 {
                break;
            }
            // The slope in each option's amount, by central differences inside its range.
            let mut grad = vec![0.0; n];
            // Read inside the option's range only, one-sided at a bound: a formula may not exist past it (SQRT at -h).
            for i in 0..n_opt {
                let h = 1e-6 * span[i];
                let mut up = x.clone();
                let mut down = x.clone();
                up[i] = (x[i] + h).min(program.hi[i]);
                down[i] = (x[i] - h).max(program.lo[i]);
                let width = up[i] - down[i];
                grad[i] = if width > 0.0 { (goal(&up)? - goal(&down)?) / width * sense } else { 0.0 };
            }
            let lo: Vec<f64> = (0..n)
                .map(|i| if i < n_opt { (x[i] - radius * span[i]).max(program.lo[i]) } else { program.lo[i] })
                .collect();
            let hi: Vec<f64> = (0..n)
                .map(|i| if i < n_opt { (x[i] + radius * span[i]).min(program.hi[i]) } else { program.hi[i] })
                .collect();
            let (lo, hi): (Vec<f64>, Vec<f64>) =
                (0..n).map(|i| if program.whole[i] { (lo[i].ceil(), hi[i].floor()) } else { (lo[i], hi[i]) }).unzip();
            let step = Program { c: grad, rows: program.rows.clone(), lo, hi, whole: program.whole.clone() };
            match solve_scaled(&step, Some(scale)) {
                Outcome::Best { x: next, stopped: s, .. } => {
                    stopped |= s;
                    let fnext = goal(&next)? * sense;
                    if fnext > fx + 1e-12 * (1.0 + fx.abs()) {
                        x = next;
                        fx = fnext;
                        radius = (radius * 2.0).min(1.0);
                    } else {
                        radius /= 4.0;
                    }
                }
                _ => radius /= 4.0,
            }
        }
        if best.as_ref().is_none_or(|(_, b)| fx > *b) {
            best = Some((x, fx));
        }
    }
    let (x, fx) = best.expect("a start");
    Ok((x, fx * sense, ran, stopped))
}

fn solver(c: &mut Call) -> Answer {
    let out = |c: &mut Call, plan: Cv, best: V, limits: Cv, status: V| {
        c.show("cachedResult", plan.clone());
        c.show("cachedBest", best.clone());
        c.show("cachedLimits", limits.clone());
        c.show("cachedStatus", status);
        Ok(vec![("plan".into(), plan), ("best".into(), Cv::from(best)), ("limits".into(), limits)])
    };
    let fail = |c: &mut Call, e: V| out(c, Cv::V(e.clone()), e.clone(), Cv::V(e), V::Null);
    let Some(f) = frame_in(c, "options") else { return out(c, Cv::NULL, V::Null, Cv::NULL, V::Null) };
    let mut specs = limit_specs(c);
    let goal = match trimmed(&str_input(c, "objective", ""), "The goal column") {
        Ok(g) => g,
        Err(e) => return fail(c, e),
    };
    let balance = match trimmed(&str_input(c, "balance", ""), "The balancing column") {
        Ok(g) => g,
        Err(e) => return fail(c, e),
    };
    let var = match trimmed(&str_input(c, "variable", ""), "The By changing column") {
        Ok(v) if v.is_empty() => VARIABLE.to_string(),
        Ok(v) => v,
        Err(e) => return fail(c, e),
    };
    // An Options column of the changing column's name is the one the Solver fills: its values are set aside, the name
    // means the plan everywhere (Of included), and the Plan fills it where it stands.
    let filled = position(&f, &var);
    let f = match filled {
        Some(j) => {
            let mut rest = (*f).clone();
            rest.columns.remove(j);
            Rc::new(rest)
        }
        None => f,
    };
    let is_var = |name: &str| !name.is_empty() && key(name) == key(&var);
    for (what, name) in [("The goal column", &goal), ("The balancing column", &balance)] {
        if is_var(name) {
            return fail(c, err(ErrorCode::Value, format!("{what} can't be {var}, the column the Solver fills")));
        }
    }
    for (k, s) in specs.iter_mut().enumerate() {
        if is_var(&s.of) {
            s.of.clear();
        }
        for (field, name) in [("For each", &s.by), ("Where", &s.filter), ("The bound", &s.bound_col)] {
            if is_var(name) {
                let msg = format!("Constraint {}: {field} can't read {var}, the column the Solver fills", k + 1);
                return fail(c, err(ErrorCode::Value, msg));
            }
        }
    }
    // Integer and Boolean variables are whole numbers; a Boolean one from 0 to 1, written TRUE or FALSE.
    let var_type = c.field_str("varType", "number");
    let boolean = var_type == "boolean";
    let whole_all = boolean || var_type == "integer";
    let minimize = c.field_str("goal", "max") == "min";
    let rows = f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0);
    if rows > MAX_OPTIONS {
        return fail(c, err(ErrorCode::Domain, format!("The Solver takes at most {MAX_OPTIONS} options")));
    }
    let col = |name: &str| position(&f, name);
    let named = |name: &str, what: &str| -> Result<usize, V> {
        col(name).ok_or_else(|| err(ErrorCode::Ref, format!("{what}: Options has no column \"{name}\"")))
    };
    // A column's number per option, blank 0.
    let numbers = |j: usize| -> Result<Vec<f64>, V> {
        (0..rows)
            .map(|r| match cell(&f, j, r) {
                v if blank(v) => Ok(0.0),
                v => num(v).ok_or_else(|| {
                    unusable(v, format!("{} in option row {} isn't a number", f.columns[j].name, r + 1))
                }),
            })
            .collect()
    };
    // An option's name in a message or a label: its first text cell, else its row.
    let label_col = f.columns.iter().position(|c| c.ty == FrameColType::String);
    let option_name = |r: usize| match label_col.and_then(|j| cell(&f, j, r)).filter(|v| !blank(Some(*v))) {
        Some(v) => value_text(v),
        None => format!("option row {}", r + 1),
    };
    // The goal's formula, run per option over its columns and its variable, each by name. With the plan's totals,
    // `total_<variable>` and `total_<column>` (Σ column × variable), it can price an option by the whole plan, which
    // the nonlinear search handles.
    let mut vars: Vec<String> = f.columns.iter().map(|c| c.name.clone()).collect();
    vars.push(var.clone());
    vars.push(format!("total_{var}"));
    vars.extend(f.columns.iter().map(|c| format!("total_{}", c.name)));
    let var_refs: Vec<&str> = vars.iter().map(String::as_str).collect();
    let formula = match wired_lambda(c, "goalFormula", &var_refs) {
        Ok(b) => b,
        Err(e) => return fail(c, V::Err(e.into())),
    };
    // Balance across reads the goal column alone; the card shows it as not used while a goal formula is wired.
    let balance = if formula.is_some() { String::new() } else { balance };
    // The objective: the goal column's number per option, blank 0, and the formula's; with neither there is no goal.
    if goal.is_empty() && formula.is_none() {
        return fail(c, err(ErrorCode::Value, "Choose a goal column or wire a goal formula"));
    }
    let mut obj = vec![0.0; rows];
    let mut goal_m = Measure::none();
    if !goal.is_empty() {
        let g = match named(&goal, "The goal column") {
            Ok(g) => g,
            Err(e) => return fail(c, e),
        };
        // A date is a point in time, not an amount ([[E20]] pointError): a sum of them measures nothing.
        if f.columns[g].ty == FrameColType::Date {
            let msg = format!(
                "The goal column \"{goal}\" holds dates, which don't add. Use a column of days, such as {goal} − a start date"
            );
            return fail(c, err(ErrorCode::Point, msg));
        }
        goal_m = Measure::of_column(&f.columns[g]);
        obj = match numbers(g) {
            Ok(o) => o,
            Err(e) => return fail(c, e),
        };
    }
    let (lo, hi, whole, if_used) = match option_bounds(&f, &specs, rows, &var, whole_all, &option_name) {
        Ok((mut lo, mut hi, mut whole, if_used)) => {
            if whole_all {
                whole.iter_mut().for_each(|w| *w = true);
            }
            if boolean {
                lo.iter_mut().for_each(|l| *l = l.max(0.0));
                hi.iter_mut().for_each(|h| *h = h.min(1.0));
            }
            (lo, hi, whole, if_used)
        }
        Err(e) => return fail(c, e),
    };
    // Nothing bounds an option's variable: the message names what to add.
    let unbounded = |r: usize, why: &str| {
        err(
            ErrorCode::Solve,
            format!("Nothing bounds {var} for {}: add a constraint such as {var} <= 1, {why}", option_name(r)),
        )
    };

    // The limits, each spec built into one or more rows: per group with For each, per option with Each.
    let built = match build_limits(&f, &specs, rows, &lo, &var, boolean, whole_all, &numbers, &option_name) {
        Ok(b) => b,
        Err(e) => return fail(c, e),
    };
    // The cap is the program's rows: an option's bound costs the program nothing.
    if built.iter().filter(|b| !matches!(b.report, Report::Bound(_))).count() > MAX_LIMITS {
        return fail(c, err(ErrorCode::Domain, format!("The Solver takes at most {MAX_LIMITS} constraints")));
    }
    let sense = if minimize { -1.0 } else { 1.0 };

    // Variables: the amounts; a used switch for each option a # rows chosen limit counts or a 0-or-at-least limit holds; with
    // Balance across, the balanced total as a positive part less a negative one.
    let mut switched: Vec<usize> = (0..rows).filter(|&r| if_used[r] > 0.0).collect();
    for b in &built {
        if let Report::Count(m) = &b.report {
            switched.extend(m.iter().copied());
        }
    }
    switched.sort_unstable();
    switched.dedup();
    // A switch counts an option as used or not from 0 up, so an option it counts can't go below 0.
    if let Some(&r) = switched.iter().find(|&&r| lo[r] < 0.0) {
        return fail(
            c,
            err(
                ErrorCode::Value,
                format!("{var} for {} can go below 0, and COUNTIF and 0 or >= count it from 0", option_name(r)),
            ),
        );
    }
    // An option held to 0 or at least a number may go unused, whatever its floor; used, it keeps the higher floor.
    let mut lo = lo;
    let mut if_used = if_used;
    for &r in &switched {
        if if_used[r] > 0.0 {
            if_used[r] = if_used[r].max(lo[r]);
            lo[r] = 0.0;
        }
    }
    let linear_rows: Vec<(Vec<f64>, Sign, f64)> = built
        .iter()
        .filter_map(|b| match &b.report {
            Report::Linear(a) if b.rule != Rule::NotEqual => Some((a.clone(), b.sign, b.bound)),
            _ => None,
        })
        .collect();
    // How far a switched option can go: its upper bound, else the most the plain limits let it reach.
    let mut reach = Vec::new();
    for &r in &switched {
        if hi[r].is_finite() {
            reach.push(hi[r]);
            continue;
        }
        let mut cr = vec![0.0; rows];
        cr[r] = 1.0;
        let p = Program { c: cr, rows: linear_rows.clone(), lo: lo.clone(), hi: hi.clone(), whole: vec![false; rows] };
        match solve(&p) {
            Outcome::Best { x, .. } => reach.push(x[r]),
            Outcome::Unfinished => return fail(c, unfinished()),
            Outcome::Infeasible => return fail(c, err(ErrorCode::Solve, "No plan meets every constraint")),
            Outcome::Unbounded => return fail(c, unbounded(r, "so it can count as used or not")),
        }
    }
    let balance_groups = if balance.is_empty() {
        Vec::new()
    } else {
        match named(&balance, "The balancing column") {
            Ok(j) => groups_of(&f, j, &(0..rows).collect::<Vec<_>>()),
            Err(e) => return fail(c, e),
        }
    };
    // `<>` on a whole-number measure: either at most one under its limit or at least one over, a switch choosing which,
    // each side held loose by the measure's range. A limit that isn't a whole number never equals it: no row.
    let not_equal: Vec<usize> =
        (0..built.len()).filter(|&i| built[i].rule == Rule::NotEqual && built[i].bound.fract() == 0.0).collect();
    let mut ne_range = Vec::with_capacity(not_equal.len());
    for &i in &not_equal {
        let (mut low, mut high) = (0.0, 0.0);
        match &built[i].report {
            Report::Linear(a) => {
                for (r, &ar) in a.iter().enumerate() {
                    if ar == 0.0 {
                        continue;
                    }
                    let (p, q) = if ar > 0.0 { (lo[r], hi[r]) } else { (hi[r], lo[r]) };
                    low += ar * p;
                    high += ar * q;
                }
            }
            Report::Count(m) => high = m.len() as f64,
            _ => {}
        }
        // Past the variable's own bounds, the measure's range under the other constraints.
        if let (Report::Linear(a), false) = (&built[i].report, low.is_finite() && high.is_finite()) {
            let reach = |dir: f64| -> Result<f64, V> {
                let p = Program {
                    c: a.iter().map(|v| v * dir).collect(),
                    rows: linear_rows.clone(),
                    lo: lo.clone(),
                    hi: hi.clone(),
                    whole: vec![false; rows],
                };
                match solve(&p) {
                    Outcome::Best { total, .. } => Ok(total * dir),
                    Outcome::Unfinished => Err(unfinished()),
                    Outcome::Infeasible => Err(err(ErrorCode::Solve, "No plan meets every constraint")),
                    Outcome::Unbounded => Ok(dir * f64::INFINITY),
                }
            };
            low = match reach(-1.0) {
                Ok(v) => v,
                Err(e) => return fail(c, e),
            };
            high = match reach(1.0) {
                Ok(v) => v,
                Err(e) => return fail(c, e),
            };
        }
        if !low.is_finite() || !high.is_finite() {
            return fail(
                c,
                err(
                    ErrorCode::Solve,
                    format!(
                        "{}: <> needs {var} bounded, such as {var} <= 1, so it can be held either side",
                        built[i].label
                    ),
                ),
            );
        }
        ne_range.push((low, high));
    }
    let ne_base = rows + switched.len();
    let width = ne_base + not_equal.len() + if balance_groups.is_empty() { 0 } else { 2 };
    let pad = |a: &[f64]| {
        let mut r = a.to_vec();
        r.resize(width, 0.0);
        r
    };
    let switch_of = |r: usize| rows + switched.binary_search(&r).expect("switched");
    let mut prog_rows: Vec<(Vec<f64>, Sign, f64)> = Vec::new();
    // Each built limit's row of the program, for its dual; a bound has none.
    let mut row_of: Vec<Option<usize>> = Vec::with_capacity(built.len());
    for b in &built {
        row_of.push((!matches!(b.report, Report::Bound(_)) && b.rule != Rule::NotEqual).then_some(prog_rows.len()));
        if b.rule == Rule::NotEqual {
            continue;
        }
        match &b.report {
            Report::Bound(_) => {}
            Report::Linear(a) => prog_rows.push((pad(a), b.sign, b.bound)),
            Report::Ratio(top, bottom) => {
                let a: Vec<f64> = top.iter().zip(bottom).map(|(t, u)| t - b.bound * u).collect();
                prog_rows.push((pad(&a), b.sign, 0.0));
            }
            Report::Count(m) => {
                let mut a = vec![0.0; width];
                for &r in m {
                    a[switch_of(r)] = 1.0;
                }
                prog_rows.push((a, b.sign, b.bound));
            }
        }
    }
    // A switch on means the option is used: some amount, at least its 0-or-at-least number, at most its reach.
    for (k, &r) in switched.iter().enumerate() {
        let z = rows + k;
        let mut a = vec![0.0; width];
        a[r] = 1.0;
        a[z] = -reach[k];
        prog_rows.push((a, Sign::Le, 0.0));
        let least = if if_used[r] > 0.0 {
            if_used[r]
        } else if whole[r] {
            1.0
        } else {
            // A sliver, absolute: a share of the reach would make "used" mean 10 of a reach of 10 million.
            1e-6
        };
        let mut a = vec![0.0; width];
        a[r] = 1.0;
        a[z] = -least;
        prog_rows.push((a, Sign::Ge, 0.0));
    }
    // A `<>` limit's two rows, so a pin's cost can free them; one with a limit that isn't whole has none.
    let mut ne_rows: Vec<Vec<usize>> = vec![Vec::new(); built.len()];
    for (k, &i) in not_equal.iter().enumerate() {
        ne_rows[i] = vec![prog_rows.len(), prog_rows.len() + 1];
        let b = &built[i];
        let z = ne_base + k;
        let (low, high) = ne_range[k];
        let mut a = vec![0.0; width];
        match &b.report {
            Report::Linear(coef) => a[..rows].copy_from_slice(coef),
            Report::Count(m) => m.iter().for_each(|&r| a[switch_of(r)] = 1.0),
            _ => {}
        }
        // Switch off: at most one under; on: at least one over.
        let (under, over) = (b.bound - 1.0, b.bound + 1.0);
        let mut up = a.clone();
        up[z] = -(high - under).max(0.0);
        prog_rows.push((up, Sign::Le, under));
        let loose = (over - low).max(0.0);
        let mut down = a;
        down[z] = -loose;
        prog_rows.push((down, Sign::Ge, over - loose));
    }
    let mut cvec: Vec<f64> = obj.iter().map(|v| v * sense).collect();
    cvec.resize(width, 0.0);
    let mut plo = lo.clone();
    let mut phi = hi.clone();
    let mut pwhole = whole.clone();
    let switches = switched.len() + not_equal.len();
    plo.extend((0..switches).map(|_| 0.0));
    phi.extend((0..switches).map(|_| 1.0));
    pwhole.extend((0..switches).map(|_| true));
    if !balance_groups.is_empty() {
        // Minimizing, every group's total stays under t and t is made small; maximizing, over it and t made large.
        let (tp, tm) = (width - 2, width - 1);
        cvec.iter_mut().for_each(|v| *v = 0.0);
        cvec[tp] = sense;
        cvec[tm] = -sense;
        for (_, m) in &balance_groups {
            let mut a = vec![0.0; width];
            for &r in m {
                a[r] = obj[r];
            }
            a[tp] = -1.0;
            a[tm] = 1.0;
            prog_rows.push((a, if minimize { Sign::Le } else { Sign::Ge }, 0.0));
        }
        plo.extend([0.0, 0.0]);
        phi.extend([f64::INFINITY, f64::INFINITY]);
        pwhole.extend([false, false]);
    }
    // The dense tableau: a row per limit and per bounded variable, a column per variable and per row.
    let tableau_rows = prog_rows.len() + phi.iter().filter(|h| h.is_finite()).count();
    if tableau_rows.saturating_mul(width + 2 * tableau_rows) > MAX_CELLS {
        return fail(
            c,
            err(ErrorCode::Domain, "Too large for the Solver: fewer options, fewer constraints, or fewer upper bounds"),
        );
    }
    // Each switch is whole only when what it lets through is negligible, its reach being its scale.
    let mut scale = vec![1.0; width];
    for (k, &r) in reach.iter().enumerate() {
        scale[rows + k] = r.max(1.0);
    }
    for (k, &i) in not_equal.iter().enumerate() {
        let (low, high) = ne_range[k];
        let (under, over) = (built[i].bound - 1.0, built[i].bound + 1.0);
        scale[ne_base + k] = (high - under).max(over - low).max(1.0);
    }
    let program = Program { c: cvec, rows: prog_rows, lo: plo, hi: phi, whole: pwhole };
    let mut sampled = false;
    let mut searched: Option<usize> = None;
    let (x, total, duals, stopped) = match &formula {
        None => match solve_scaled(&program, Some(&scale)) {
            Outcome::Best { x, total, duals, stopped } => (x, total * sense, duals, stopped),
            Outcome::Unfinished => return fail(c, unfinished()),
            Outcome::Infeasible => return fail(c, err(ErrorCode::Solve, "No plan meets every constraint")),
            Outcome::Unbounded => {
                return fail(c, err(ErrorCode::Solve, "The goal grows without end: a constraint is missing"))
            }
        },
        Some(body) => {
            let ev = Eval::default();
            let ncols = f.columns.len();
            // Each column's number per option, text and blanks 0, for the plan's totals.
            let col_nums: Vec<Vec<f64>> =
                (0..ncols).map(|j| (0..rows).map(|r| num(cell(&f, j, r)).unwrap_or(0.0)).collect()).collect();
            let totals_of = |x: &[f64]| -> Vec<f64> {
                let mut t = vec![x[..rows].iter().sum()];
                t.extend(col_nums.iter().map(|cn| cn.iter().zip(x).map(|(a, b)| a * b).sum::<f64>()));
                t
            };
            let at = |i: usize, t: f64, totals: &[f64]| -> Result<f64, V> {
                let args = |j: usize| match j {
                    _ if j < ncols => cell(&f, j, i).cloned().unwrap_or(V::Null),
                    _ if j == ncols => V::Num(t),
                    _ => V::Num(totals[j - ncols - 1]),
                };
                let k = keys(Some(body), &ev, &args, "goal formula", i)?;
                Ok(k.iter().sum())
            };
            let reads_totals = (ncols + 1..vars.len()).any(|j| body.reads(j));
            if reads_totals {
                // The goal of a whole plan: the goal column's total plus the formula for every option.
                let whole_goal = |x: &[f64]| -> Result<f64, V> {
                    let totals = totals_of(x);
                    let mut g: f64 = obj.iter().zip(x).map(|(o, v)| o * v).sum();
                    for (i, &xi) in x.iter().take(rows).enumerate() {
                        g += at(i, xi, &totals)?;
                    }
                    Ok(g)
                };
                match search(&program, &scale, rows, &whole_goal, sense, &unbounded) {
                    Ok((x, total, starts, stopped)) => {
                        searched = Some(starts);
                        (x, total, None, stopped)
                    }
                    Err(e) => return fail(c, e),
                }
            } else {
                let zero = vec![0.0; ncols + 1];
                let value = |i: usize, t: f64| at(i, t, &zero);
                match curved(&program, &scale, rows, &value, sense, &unbounded) {
                    Ok(Curved { x, duals, stopped, bumpy }) => {
                        sampled = bumpy;
                        let mut total: f64 = obj.iter().zip(&x).map(|(o, v)| o * v).sum();
                        for (i, &xi) in x.iter().take(rows).enumerate() {
                            match value(i, xi) {
                                Ok(v) => total += v,
                                Err(e) => return fail(c, e),
                            }
                        }
                        (x, total, duals, stopped)
                    }
                    Err(e) => return fail(c, e),
                }
            }
        }
    };

    let clean = |v: f64| if v.abs() < 1e-9 { 0.0 } else { (v * 1e9).round() / 1e9 };
    let amounts = &x[..rows];
    let mut plan_cols = taken(&f, &(0..rows).collect::<Vec<_>>());
    plan_cols.insert(
        filled.unwrap_or(plan_cols.len()),
        if boolean {
            Column {
                name: var.clone(),
                ty: FrameColType::Logical,
                values: amounts.iter().map(|&v| V::Bool(v > 0.5)).collect(),
                unit: None,
                format: None,
                raw: None,
            }
        } else {
            num_column(&var, amounts.iter().map(|&v| V::Num(clean(v))).collect())
        },
    );
    let limits = if built.is_empty() {
        Cv::NULL
    } else {
        let used: Vec<Option<f64>> = built
            .iter()
            .map(|b| match &b.report {
                Report::Linear(a) => Some(a.iter().zip(amounts).map(|(p, q)| p * q).sum()),
                Report::Ratio(top, bottom) => {
                    let d: f64 = bottom.iter().zip(amounts).map(|(p, q)| p * q).sum();
                    (d.abs() > 1e-12).then(|| top.iter().zip(amounts).map(|(p, q)| p * q).sum::<f64>() / d)
                }
                Report::Count(m) => Some(m.iter().filter(|&&r| amounts[r] > 1e-9).count() as f64),
                Report::Bound(r) => Some(amounts[*r]),
            })
            .collect();
        // One unit down a column only when every constraint shares it; else each row's numbers in its own unit.
        let shared = built
            .first()
            .map(|b| b.unit.clone())
            .filter(|m| built.iter().all(|o| o.unit.same(m) && o.unit.name() == m.name()));
        let col_m = shared.clone().unwrap_or_else(Measure::none);
        let slack: Vec<Option<f64>> = built
            .iter()
            .zip(&used)
            .map(|(b, u)| {
                u.map(|u| match b.rule {
                    Rule::Cmp(Sign::Le) | Rule::Less => b.limit - u,
                    Rule::Cmp(Sign::Ge) | Rule::Greater => u - b.limit,
                    Rule::NotEqual => (u - b.limit).abs(),
                    _ => 0.0,
                })
            })
            .collect();
        let mut cols = vec![text_column("Constraint", built.iter().map(|b| V::str(&b.label)).collect())];
        cols.push(col_m.column("Value", used.iter().map(|u| u.map(|u| col_m.base(clean(u))))));
        cols.push(text_column("Relation", built.iter().map(|b| V::str(b.rule.text())).collect()));
        cols.push(col_m.column("Bound", built.iter().map(|b| Some(col_m.base(clean(b.limit))))));
        cols.push(col_m.column("Slack", slack.iter().map(|u| u.map(|u| col_m.base(clean(u))))));
        // A shadow price is the goal's unit per the constraint's: dollars a kg.
        let price_m = shared.as_ref().map_or_else(Measure::none, |m| goal_m.per(m));
        let prices = built.iter().enumerate().map(|(i, b)| {
            duals.as_ref().filter(|_| b.priced && balance_groups.is_empty()).and_then(|d| row_of[i].map(|k| d[k])).map(
                |d| {
                    let per_shown = clean(d * sense);
                    if shared.is_some() {
                        goal_m.base(per_shown) / col_m.base(1.0)
                    } else {
                        per_shown
                    }
                },
            )
        });
        cols.push(price_m.column("Shadow Price", prices));
        // A Specific row's cost: the goal with the row held, against the goal solved again without it, so a pin's price
        // is exact even where a whole-number plan has no shadow price.
        if built.iter().any(|b| b.pin) {
            let costs: Vec<V> = built
                .iter()
                .enumerate()
                .map(|(i, b)| {
                    if !b.pin {
                        return V::Null;
                    }
                    if formula.is_some() {
                        return err(ErrorCode::NotAvailable, "A pin's cost needs a goal column, not a goal formula");
                    }
                    let held: Vec<usize> = row_of[i].map_or_else(|| ne_rows[i].clone(), |k| vec![k]);
                    if held.is_empty() && b.rule != Rule::NotEqual {
                        return V::Null;
                    }
                    let mut freed = program.clone();
                    for &k in held.iter().rev() {
                        freed.rows.remove(k);
                    }
                    match solve_scaled(&freed, Some(&scale)) {
                        // Both totals in the program's sense, which maximizes: holding the row can only cost.
                        Outcome::Best { total: free_total, .. } => {
                            V::Num(goal_m.base(clean((free_total - total * sense).max(0.0))))
                        }
                        Outcome::Unfinished => unfinished(),
                        _ => err(ErrorCode::Solve, "Without this rule the Solver found no plan"),
                    }
                })
                .collect();
            let mut cost = goal_m.column("Cost of Rule", std::iter::empty());
            cost.values = costs;
            cols.push(cost);
        }
        frame_v(cols)
    };
    let status = if stopped {
        // The continuous best bounds every whole-number plan, so a stopped search says how far it can be from the best.
        let gap = formula
            .is_none()
            .then(|| match solve_scaled(&Program { whole: vec![false; program.c.len()], ..program.clone() }, None) {
                Outcome::Best { total: relaxed, .. } => {
                    Some(((relaxed - total * sense).max(0.0) * 100.0 - 1e-6).ceil().max(0.0) / 100.0)
                }
                _ => None,
            })
            .flatten();
        match gap {
            Some(g) => format!(
                "Best found: at most {} from the best possible; the search stopped before it could prove more",
                value_text(&goal_m.value(goal_m.base(g)))
            ),
            None => "Best found: the search stopped before it could prove no plan is better".to_string(),
        }
    } else if let Some(n) = searched {
        format!("Best found: the best of {n} searches from different starting plans, each to a plan no small change improves")
    } else if sampled {
        "Best found: the goal formula rises and falls, so it was searched in steps".into()
    } else {
        "Optimal".into()
    };
    out(c, frame_v(plan_cols), goal_m.value(goal_m.base(clean(total))), limits, V::str(&status))
}

/// Branch and bound spent its budget (`lp::WORK_BUDGET`) without finding a whole-number plan: said as that, never as
/// no plan existing, with what makes the search smaller.
fn unfinished() -> V {
    err(
        ErrorCode::Solve,
        "The search for a whole-number plan grew too large to finish: try fewer options or constraints, a Balancing column \
         left empty, or Number in place of Integer or Boolean",
    )
}

/// The options split by a column's value, in first-seen order, each with its label ("From is A"); a blank is a group.
fn groups_of(f: &Frame, j: usize, members: &[usize]) -> Vec<(String, Vec<usize>)> {
    let mut out: Vec<(String, Vec<usize>)> = Vec::new();
    let mut at: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for &r in members {
        let v = cell(f, j, r);
        let text = if blank(v) { String::new() } else { v.map(value_text).unwrap_or_default() };
        let k = *at.entry(key(&text)).or_insert_with(|| {
            out.push((text.clone(), Vec::new()));
            out.len() - 1
        });
        out[k].1.push(r);
    }
    out
}

/// A constraint's measure as Excel writes it over the Options table: `SUMPRODUCT(Wood, Amount)`, `COUNTIF(Amount,
/// ">0")`; the same words the constraint list shows (`solverConstraints.ts`).
fn left_side(measure: Measured, of: &str, var: &str, boolean: bool) -> String {
    // A Boolean plan sums as 1 and 0 ([[D108]] aggregatesCountLogicals), but COUNTIF's ">0" skips it: counted where TRUE.
    match (measure, of.is_empty()) {
        (Measured::Used, _) if boolean => format!("COUNTIF({var}, TRUE)"),
        (Measured::Total, true) => format!("SUM({var})"),
        (Measured::Total, false) => format!("SUMPRODUCT({of}, {var})"),
        (Measured::Average, _) => format!("WAVG({of}, {var})"),
        (Measured::Share, true) => format!("% of total of SUM({var})"),
        (Measured::Share, false) => format!("% of total of SUMPRODUCT({of}, {var})"),
        (Measured::Used, _) => format!("COUNTIF({var}, \">0\")"),
        (Measured::Each, true) => var.to_string(),
        (Measured::Each, false) => format!("{of} * {var}"),
        (Measured::Row, _) => var.to_string(),
    }
}

/// How a constraint's relation is held: `<=`, `>=` and `=` as they are; `<` and `>` one whole step inside their limit,
/// and `<>` as written (its rows are built with the program), all three only on a whole-number measure.
fn held(rule: Rule, limit: f64, whole: Result<(), String>, what: &str) -> Result<(Sign, f64), V> {
    if let (true, Err(why)) = (rule.strict(), whole) {
        return Err(err(ErrorCode::Value, format!("{what}: {} needs whole numbers, {why}", rule.text())));
    }
    Ok(match rule {
        Rule::Cmp(sign) => (sign, limit),
        Rule::Less => (Sign::Le, limit.ceil() - 1.0),
        Rule::Greater => (Sign::Ge, limit.floor() + 1.0),
        _ => (Sign::Eq, limit),
    })
}

/// Each saved constraint as the rows it stands for, in order: one, one per group of For each, or one per option of
/// Each option.
#[allow(clippy::too_many_arguments)]
fn build_limits(
    f: &Frame,
    specs: &[LimitSpec],
    rows: usize,
    lo: &[f64],
    var: &str,
    boolean: bool,
    whole_all: bool,
    numbers: &dyn Fn(usize) -> Result<Vec<f64>, V>,
    option_name: &dyn Fn(usize) -> String,
) -> Result<Vec<Built>, V> {
    let mut out = Vec::new();
    for (k, s) in specs.iter().enumerate() {
        let what = format!("Constraint {}", k + 1);
        match s.rule {
            Rule::Unknown => {
                return Err(err(ErrorCode::Value, format!("{what} has a relation the Solver doesn't know")))
            }
            // 0 or at least is each option's bound alone (`option_bounds`), never a row.
            Rule::ZeroOrAtLeast => continue,
            _ => {}
        }
        if s.measure == Measured::Row {
            out.push(pinned_row(f, s, rows, var, whole_all, option_name, &what)?);
            continue;
        }
        if s.by_unchosen && s.measure != Measured::Each {
            return Err(err(ErrorCode::Value, format!("{what}: choose the column for For each")));
        }
        let column = |name: &str| {
            position(f, name).ok_or_else(|| err(ErrorCode::Ref, format!("{what}: Options has no column \"{name}\"")))
        };
        // The column measured: blank, the variable itself.
        let (coef, unit) = if s.of.is_empty() {
            (vec![1.0; rows], Measure::none())
        } else {
            let j = column(&s.of)?;
            (numbers(j)?, Measure::of_column(&f.columns[j]))
        };
        let of_name = if s.of.is_empty() { var.to_string() } else { s.of.clone() };
        let left = left_side(s.measure, &s.of, var, boolean);
        if s.measure == Measured::Average && s.of.is_empty() {
            return Err(err(ErrorCode::Value, format!("{what}: an average needs a column")));
        }
        let (counted, where_text) = counted_of(f, s, rows, &what)?;
        if s.measure == Measured::Share && s.filter.is_empty() && s.by.is_empty() {
            return Err(err(ErrorCode::Value, format!("{what}: % of total needs Where or For each")));
        }
        // Whether the measure takes only whole numbers, for `<`, `>` and `<>`: a count does; a total or each option's
        // measure does when the variable is Integer or Boolean and its column holds integers.
        let whole = |members: &[usize]| -> Result<(), String> {
            match s.measure {
                Measured::Used => Ok(()),
                Measured::Average | Measured::Share => Err("and a weighted average or a % of total isn't one".into()),
                _ if !whole_all => Err(format!("so {var} needs to be Integer or Boolean")),
                _ => match members.iter().find(|&&r| coef[r].fract() != 0.0) {
                    Some(&r) => Err(format!("and {of_name} is {} for {}", coef[r], option_name(r))),
                    None => Ok(()),
                },
            }
        };
        // An average or a share is held as a sum against 0, which keeps its sense only while what it divides by can't
        // go below 0: amounts from 0 up, and for a share a column that isn't negative.
        if matches!(s.measure, Measured::Average | Measured::Share) {
            let all_rows: Vec<usize>;
            let denom = if s.measure == Measured::Share {
                all_rows = (0..rows).collect();
                all_rows.as_slice()
            } else {
                counted.as_slice()
            };
            if let Some(&r) = denom.iter().find(|&&r| lo[r] < 0.0) {
                return Err(err(
                    ErrorCode::Value,
                    format!(
                        "{what}: {var} for {} can go below 0, and a weighted average or a % of total needs it from 0",
                        option_name(r)
                    ),
                ));
            }
            if let Some(r) = (0..rows).find(|&r| s.measure == Measured::Share && coef[r] < 0.0) {
                return Err(err(
                    ErrorCode::Value,
                    format!(
                        "{what}: % of total of {of_name} needs it 0 or more, and {} has {}",
                        option_name(r),
                        coef[r]
                    ),
                ));
            }
        }
        // Without For each, one group of every option: a share's whole is then the plan, the rest count `counted`.
        let groups: Vec<(String, Vec<usize>)> = if s.by.is_empty() || s.measure == Measured::Each {
            vec![(String::new(), (0..rows).collect())]
        } else {
            let j = column(&s.by)?;
            groups_of(f, j, &(0..rows).collect::<Vec<_>>())
                .into_iter()
                .map(|(g, m)| (format!(" for {} {}", f.columns[j].name, if g.is_empty() { "[blank]" } else { &g }), m))
                .collect()
        };
        let bound_col = if s.bound_col.is_empty() { None } else { Some(column(&s.bound_col)?) };
        let bound_for = |members: &[usize], label: &str| -> Result<f64, V> {
            bound_of(f, s, bound_col, members, label, &what)?.ok_or_else(|| {
                err(ErrorCode::Value, format!("{what}: {} is blank{label}", f.columns[bound_col.unwrap_or(0)].name))
            })
        };
        let in_set = |m: &[usize]| {
            let mut v = vec![false; rows];
            m.iter().for_each(|&r| v[r] = true);
            v
        };
        let counted_set = in_set(&counted);
        let rule_unit = match s.measure {
            Measured::Total | Measured::Average | Measured::Each => unit.clone(),
            Measured::Share | Measured::Used | Measured::Row => Measure::none(),
        };
        if s.measure == Measured::Each {
            for &r in &counted {
                // An option whose limit column is blank has no limit.
                let Some(bound) = bound_of(f, s, bound_col, &[r], &format!(" for {}", option_name(r)), &what)? else {
                    continue;
                };
                let (sign, held_bound) = held(s.rule, bound, whole(&[r]), &what)?;
                // `<>` is rows of the program even on the variable itself; the rest there are its bounds.
                let bounds = s.on_amount() && s.rule != Rule::NotEqual;
                let report = if bounds {
                    Report::Bound(r)
                } else {
                    let mut a = vec![0.0; rows];
                    a[r] = coef[r];
                    Report::Linear(a)
                };
                out.push(Built {
                    label: format!(
                        "{left}{where_text}{} for {}",
                        if where_text.is_empty() { "" } else { "," },
                        option_name(r)
                    ),
                    sign,
                    bound: held_bound,
                    rule: s.rule,
                    limit: bound,
                    priced: !bounds && !s.rule.strict(),
                    report,
                    unit: rule_unit.clone(),
                    pin: false,
                });
            }
            continue;
        }
        for (g, members) in &groups {
            let group_set = in_set(members);
            // The options this row measures: counted and in the group.
            let both: Vec<usize> = (0..rows).filter(|&r| counted_set[r] && group_set[r]).collect();
            let mask = |set: &dyn Fn(usize) -> bool| (0..rows).map(|r| if set(r) { coef[r] } else { 0.0 }).collect();
            let (report, priced) = match s.measure {
                Measured::Total => (Report::Linear(mask(&|r| counted_set[r] && group_set[r])), true),
                Measured::Average => (
                    Report::Ratio(
                        mask(&|r| counted_set[r] && group_set[r]),
                        (0..rows).map(|r| if counted_set[r] && group_set[r] { 1.0 } else { 0.0 }).collect(),
                    ),
                    false,
                ),
                // The share counted of the whole: within its group when Only where narrows it, else of all.
                Measured::Share => (
                    Report::Ratio(
                        mask(&|r| counted_set[r] && group_set[r]),
                        mask(&|r| if s.filter.is_empty() { true } else { group_set[r] }),
                    ),
                    false,
                ),
                Measured::Used => (Report::Count(both.clone()), false),
                Measured::Each | Measured::Row => unreachable!(),
            };
            let limit = bound_for(members, g)?;
            let (sign, bound) = held(s.rule, limit, whole(&both), &what)?;
            out.push(Built {
                label: format!("{left}{where_text}{}{g}", if where_text.is_empty() || g.is_empty() { "" } else { "," }),
                sign,
                bound,
                rule: s.rule,
                limit,
                report,
                unit: rule_unit.clone(),
                priced: priced && !s.rule.strict(),
                pin: false,
            });
        }
    }
    Ok(out)
}

/// A Specific row rule: the one option whose cells match every saved one, held to the bound as a row of the program, so
/// the Solver can price it and solve again without it. No option matching, or several, is an error naming the cells.
fn pinned_row(
    f: &Frame,
    s: &LimitSpec,
    rows: usize,
    var: &str,
    whole_all: bool,
    option_name: &dyn Fn(usize) -> String,
    what: &str,
) -> Result<Built, V> {
    if s.row.is_empty() {
        return Err(err(ErrorCode::Value, format!("{what}: choose the row for Specific row")));
    }
    let named = s.row.iter().map(|(k, v)| format!("{k} = {}", value_text(v))).collect::<Vec<_>>().join(", ");
    let mut cols = Vec::with_capacity(s.row.len());
    for (k, _) in &s.row {
        cols.push(position(f, k).ok_or_else(|| err(ErrorCode::Ref, format!("{what}: Options has no column \"{k}\"")))?);
    }
    let hits: Vec<usize> =
        (0..rows).filter(|&r| s.row.iter().zip(&cols).all(|((_, v), &j)| same(cell(f, j, r), Some(v)))).collect();
    let r = match hits.as_slice() {
        [r] => *r,
        [] => return Err(err(ErrorCode::Ref, format!("{what}: no option is {named}"))),
        many => {
            return Err(err(
                ErrorCode::Ambiguous,
                format!("{what}: {} options are {named}; a Specific row names one", many.len()),
            ))
        }
    };
    let (sign, bound) = held(
        s.rule,
        s.bound,
        if whole_all { Ok(()) } else { Err(format!("so {var} needs to be Integer or Boolean")) },
        what,
    )?;
    let mut a = vec![0.0; rows];
    a[r] = 1.0;
    Ok(Built {
        label: format!("{var} for {}", option_name(r)),
        sign,
        bound,
        rule: s.rule,
        limit: s.bound,
        report: Report::Linear(a),
        unit: Measure::none(),
        priced: !s.rule.strict(),
        pin: true,
    })
}

/// The options a limit counts, those where its column is the value it names (else all), and the words that say so.
fn counted_of(f: &Frame, s: &LimitSpec, rows: usize, what: &str) -> Result<(Vec<usize>, String), V> {
    if s.filter_unchosen {
        return Err(err(ErrorCode::Value, format!("{what}: choose the column for Where")));
    }
    if s.filter.is_empty() {
        return Ok(((0..rows).collect(), String::new()));
    }
    let j = position(f, &s.filter)
        .ok_or_else(|| err(ErrorCode::Ref, format!("{what}: Options has no column \"{}\"", s.filter)))?;
    // Text never matches a number ([[D123]] typedCriteria): a Where that could count nothing (a typo) says so.
    if matches!(s.is, V::Str(_)) && !blank(Some(&s.is)) && f.columns[j].ty == FrameColType::Number {
        return Err(err(
            ErrorCode::Type,
            format!(
                "{what}: {} holds numbers, and \"{}\" is text, so Where matches no option",
                f.columns[j].name,
                value_text(&s.is)
            ),
        ));
    }
    let shown = if blank(Some(&s.is)) { "[blank]".into() } else { value_text(&s.is) };
    let text = format!(" where {} {} {shown}", f.columns[j].name, s.is_op.prefix());
    let counted = match s.is_op {
        Op::Eq => (0..rows).filter(|&r| same(cell(f, j, r), Some(&s.is))).collect(),
        Op::Neq => (0..rows).filter(|&r| !same(cell(f, j, r), Some(&s.is))).collect(),
        // An order reads as a SUMIFS condition row does ([[D123]] typedCriteria): the relation and a typed value.
        op => {
            if blank(Some(&s.is)) {
                return Err(err(ErrorCode::Value, format!("{what}: Where {} needs a value", op.prefix())));
            }
            let test = card_criterion(op, &s.is, &f.columns[j].values, false).map_err(|e| match e {
                V::Err(x) => V::Err(Rc::new(sol_error(x.code, format!("{what}: {}", x.message)))),
                other => other,
            })?;
            (0..rows).filter(|&r| cell(f, j, r).is_some_and(&test)).collect()
        }
    };
    Ok((counted, text))
}

/// The number a group (or an option) is held to: typed, or its column's value, the same down the group; `None` when
/// that column is blank for every member.
fn bound_of(
    f: &Frame,
    s: &LimitSpec,
    bound_col: Option<usize>,
    members: &[usize],
    label: &str,
    what: &str,
) -> Result<Option<f64>, V> {
    let Some(j) = bound_col else {
        return if s.bound.is_finite() {
            Ok(Some(s.bound))
        } else {
            Err(err(ErrorCode::Value, format!("{what} has no bound")))
        };
    };
    let mut seen: Option<f64> = None;
    for &r in members {
        let v = cell(f, j, r);
        if blank(v) {
            continue;
        }
        let n = num(v)
            .ok_or_else(|| unusable(v, format!("{} in option row {} isn't a number", f.columns[j].name, r + 1)))?;
        match seen {
            Some(p) if (p - n).abs() > 1e-9 * (1.0 + p.abs()) => {
                return Err(err(
                    ErrorCode::Value,
                    format!("{what}: {} differs within{label}, so it can't be one bound", f.columns[j].name),
                ))
            }
            _ => seen = Some(n),
        }
    }
    Ok(seen)
}

/// Each option's bounds from the constraints on its own variable: `<=` (its upper bound), `>=` (its floor, 0 when no
/// constraint gives one, so a variable goes below 0 only where a constraint says how far), `=` (both), `<` and `>`
/// (a whole step inside), and 0 or at least a number. An option a constraint's limit column leaves blank isn't held
/// by it; `<>` is rows of the program (`build_limits`).
#[allow(clippy::type_complexity)]
fn option_bounds(
    f: &Frame,
    specs: &[LimitSpec],
    rows: usize,
    var: &str,
    whole_all: bool,
    option_name: &dyn Fn(usize) -> String,
) -> Result<(Vec<f64>, Vec<f64>, Vec<bool>, Vec<f64>), V> {
    let mut floor: Vec<Option<f64>> = vec![None; rows];
    let mut hi = vec![f64::INFINITY; rows];
    let whole = vec![false; rows];
    let mut if_used: Vec<f64> = vec![0.0; rows];
    for (k, s) in specs.iter().enumerate() {
        let what = format!("Constraint {}", k + 1);
        if !s.on_amount() {
            if s.rule == Rule::ZeroOrAtLeast {
                return Err(err(ErrorCode::Value, format!("{what}: 0 or >= applies only to each option's own {var}")));
            }
            continue;
        }
        if matches!(s.rule, Rule::NotEqual | Rule::Unknown) {
            continue;
        }
        let (counted, _) = counted_of(f, s, rows, &what)?;
        let bound_col = if s.bound_col.is_empty() {
            None
        } else {
            Some(
                position(f, &s.bound_col)
                    .ok_or_else(|| err(ErrorCode::Ref, format!("{what}: Options has no column \"{}\"", s.bound_col)))?,
            )
        };
        let whole_ok = if whole_all { Ok(()) } else { Err(format!("so {var} needs to be Integer or Boolean")) };
        for &r in &counted {
            let Some(b) = bound_of(f, s, bound_col, &[r], &format!(" for {}", option_name(r)), &what)? else {
                continue;
            };
            if s.rule == Rule::ZeroOrAtLeast {
                if_used[r] = if_used[r].max(b);
                continue;
            }
            let (sign, b) = held(s.rule, b, whole_ok.clone(), &what)?;
            if sign != Sign::Ge {
                hi[r] = hi[r].min(b);
            }
            if sign != Sign::Le {
                floor[r] = Some(floor[r].map_or(b, |x: f64| x.max(b)));
            }
        }
    }
    Ok((floor.into_iter().map(|x| x.unwrap_or(0.0)).collect(), hi, whole, if_used))
}

/// The Assignment card: a cost grid, a row per person or crew and a column per job, a blank cell where the pair can't
/// be made; each row gets at most one column and each column at most one row, the total least (or greatest). Exact,
/// by `crate::lp::assign`.
fn assignment(c: &mut Call) -> Answer {
    let out = |c: &mut Call, pairs: Cv, total: V| {
        c.show("cachedResult", pairs.clone());
        c.show("cachedTotal", total.clone());
        Ok(vec![("pairs".into(), pairs), ("total".into(), Cv::from(total))])
    };
    let fail = |c: &mut Call, e: V| out(c, Cv::V(e.clone()), e);
    let Some(f) = frame_in(c, "costs") else { return out(c, Cv::NULL, V::Null) };
    let maximize = c.field_str("goal", "min") == "max";
    let rows = f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0);
    // The first column names the rows when it holds text; every column holding a number is a job.
    let named = f.columns.first().is_some_and(|c| c.values.iter().any(|v| matches!(v, V::Str(_))));
    let jobs: Vec<usize> = (usize::from(named)..f.columns.len())
        .filter(|&j| f.columns[j].values.iter().any(|v| num(Some(v)).is_some()))
        .collect();
    if rows == 0 || jobs.is_empty() {
        return fail(c, err(ErrorCode::Value, "Costs needs a row per person and a number column per job"));
    }
    if rows > MAX_SIZE || jobs.len() > MAX_SIZE {
        return fail(c, err(ErrorCode::Domain, format!("Assignment takes at most {MAX_SIZE} rows and columns")));
    }
    // Every job column in one unit (plain ones read in it); each cell in that unit.
    let mut cell_m = Measure::none();
    for &j in &jobs {
        match meet(&cell_m, &Measure::of_column(&f.columns[j]), "Costs") {
            Ok(m) => cell_m = m,
            Err(e) => return fail(c, e),
        }
    }
    let mut grid: Vec<Vec<Option<f64>>> = Vec::with_capacity(rows);
    for r in 0..rows {
        let mut row = Vec::with_capacity(jobs.len());
        for &j in &jobs {
            row.push(match cell(&f, j, r) {
                v if blank(v) => None,
                v => match num(v) {
                    Some(x) => {
                        let jm = Measure::of_column(&f.columns[j]);
                        Some(if jm.plain() { x } else { cell_m.shown(jm.base(x)) })
                    }
                    None => {
                        return fail(c, unusable(v, format!("{} in row {} isn't a number", f.columns[j].name, r + 1)))
                    }
                },
            });
        }
        grid.push(row);
    }
    // A pair that can't be made costs more than every possible plan, so it is taken only where nothing else fits.
    let span = grid.iter().flatten().flatten().fold(0.0_f64, |a, x| a.max(x.abs()));
    let forbid = (span + 1.0) * (rows + jobs.len()) as f64 * 4.0;
    let sense = if maximize { -1.0 } else { 1.0 };
    let price = |v: &Option<f64>| v.map_or(forbid, |x| x * sense);
    let mut taken: Vec<Option<usize>> = vec![None; rows];
    if rows <= jobs.len() {
        let m: Vec<Vec<f64>> = grid.iter().map(|r| r.iter().map(price).collect()).collect();
        for (r, j) in crate::lp::assign(&m).into_iter().enumerate() {
            taken[r] = Some(j);
        }
    } else {
        let m: Vec<Vec<f64>> = (0..jobs.len()).map(|j| grid.iter().map(|r| price(&r[j])).collect()).collect();
        for (j, r) in crate::lp::assign(&m).into_iter().enumerate() {
            taken[r] = Some(j);
        }
    }
    for (r, t) in taken.iter_mut().enumerate() {
        if t.is_some_and(|j| grid[r][j].is_none()) {
            *t = None;
        }
    }
    let mut cols = Vec::new();
    if named {
        let mut first = f.columns[0].clone();
        first.values.truncate(rows);
        cols.push(first);
    }
    cols.push(Column {
        name: "Assigned".into(),
        ty: FrameColType::String,
        values: taken.iter().map(|t| t.map_or(V::Null, |j| V::str(&f.columns[jobs[j]].name))).collect(),
        unit: None,
        format: None,
        raw: None,
    });
    cols.push(
        cell_m
            .column("Cost", taken.iter().enumerate().map(|(r, t)| t.and_then(|j| grid[r][j]).map(|x| cell_m.base(x)))),
    );
    let total: f64 = taken.iter().enumerate().filter_map(|(r, t)| t.and_then(|j| grid[r][j])).sum();
    out(c, frame_v(cols), cell_m.value(cell_m.base(total)))
}

/// The Shortest Path card: a table of links (From, To, and a cost column, blank counting 1 a link), each both ways
/// or one way; Dijkstra from the start. With an end, the path step by step and its total; without, every place
/// reached with its distance and the place before it on the way.
fn shortest_path(c: &mut Call) -> Answer {
    use std::cmp::Reverse;
    use std::collections::{BinaryHeap, HashMap};
    let out = |c: &mut Call, path: Cv, total: V| {
        c.show("cachedResult", path.clone());
        c.show("cachedTotal", total.clone());
        Ok(vec![("path".into(), path), ("total".into(), Cv::from(total))])
    };
    let fail = |c: &mut Call, e: V| out(c, Cv::V(e.clone()), e);
    let Some(f) = frame_in(c, "links") else { return out(c, Cv::NULL, V::Null) };
    let names = (|| -> Result<[String; 3], V> {
        Ok([
            trimmed(&str_input(c, "cost", ""), "The cost column")?,
            trimmed(&str_input(c, "from", ""), "From")?,
            trimmed(&str_input(c, "to", ""), "To")?,
        ])
    })();
    let [cost_name, start, end] = match names {
        Ok(n) => n,
        Err(e) => return fail(c, e),
    };
    let one_way = c.field_str("direction", "both") == "one";
    let (Some(fc), Some(tc)) = (position(&f, "From"), position(&f, "To")) else {
        return fail(c, err(ErrorCode::Ref, "Links needs a From column and a To column"));
    };
    let cc = if cost_name.is_empty() {
        None
    } else {
        match position(&f, &cost_name) {
            Some(j) => Some(j),
            None => return fail(c, err(ErrorCode::Ref, format!("Links has no column \"{cost_name}\""))),
        }
    };
    // A path's legs and totals carry the cost column's unit; counted links are plain.
    let cost_m = cc.map_or_else(Measure::none, |j| Measure::of_column(&f.columns[j]));
    if start.is_empty() {
        return out(c, Cv::NULL, V::Null);
    }
    // Places by name, ignoring case; the first spelling names a place.
    let mut place: Vec<String> = Vec::new();
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut id = |s: String, place: &mut Vec<String>| -> usize {
        *at.entry(key(&s)).or_insert_with(|| {
            place.push(s);
            place.len() - 1
        })
    };
    let rows = f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0);
    let mut adj: Vec<Vec<(usize, f64)>> = Vec::new();
    for r in 0..rows {
        let (a, b) = (cell(&f, fc, r), cell(&f, tc, r));
        if blank(a) || blank(b) {
            continue;
        }
        if let Some(e) = [a, b].into_iter().flatten().find(|v| v.is_sol_error()) {
            let e = e.clone();
            return fail(c, e);
        }
        let w = match cc.map(|j| cell(&f, j, r)) {
            None => 1.0,
            // A blank read as 1, or as free, would win the route: say so instead, as Transitions does.
            Some(v) if blank(v) => {
                return fail(c, err(ErrorCode::Value, format!("{cost_name} in link row {} is blank", r + 1)))
            }
            Some(v) => match num(v) {
                Some(x) if x >= 0.0 => x,
                _ => {
                    return fail(
                        c,
                        unusable(v, format!("{cost_name} in link row {} isn't a number of 0 or more", r + 1)),
                    )
                }
            },
        };
        let (i, j) = (id(value_text(a.unwrap()), &mut place), id(value_text(b.unwrap()), &mut place));
        adj.resize(place.len(), Vec::new());
        adj[i].push((j, w));
        if !one_way {
            adj[j].push((i, w));
        }
    }
    let Some(&s) = at.get(&key(&start)) else {
        return fail(c, err(ErrorCode::Ref, format!("No link starts or ends at \"{start}\"")));
    };
    let n = place.len();
    let (mut dist, mut prev) = (vec![f64::INFINITY; n], vec![None::<usize>; n]);
    dist[s] = 0.0;
    let mut heap = BinaryHeap::new();
    heap.push(Reverse((0u64, s)));
    let mut done = vec![false; n];
    while let Some(Reverse((_, u))) = heap.pop() {
        if done[u] {
            continue;
        }
        done[u] = true;
        for &(v, w) in &adj[u] {
            let d = dist[u] + w;
            // A tie keeps the first way found, so the answer doesn't depend on the heap.
            if d < dist[v] - 1e-12 {
                dist[v] = d;
                prev[v] = Some(u);
                heap.push(Reverse((d.to_bits(), v)));
            }
        }
    }
    let text_col = |name: &str, vals: Vec<V>| Column {
        name: name.into(),
        ty: FrameColType::String,
        values: vals,
        unit: None,
        format: None,
        raw: None,
    };
    if end.is_empty() {
        let mut order: Vec<usize> = (0..n).filter(|&i| dist[i].is_finite()).collect();
        order.sort_by(|&a, &b| dist[a].total_cmp(&dist[b]).then(a.cmp(&b)));
        // Each place's way there, written out: "Depot → Downtown → Sequoyah".
        let route = |i: usize| {
            let mut way = vec![i];
            while let Some(p) = prev[*way.last().expect("a place")] {
                way.push(p);
            }
            way.iter().rev().map(|&j| place[j].as_str()).collect::<Vec<_>>().join(" → ")
        };
        let cols = vec![
            text_col("Place", order.iter().map(|&i| V::str(&place[i])).collect()),
            cost_m.column("Distance", order.iter().map(|&i| Some(cost_m.base(dist[i])))),
            text_col("Route", order.iter().map(|&i| V::str(&route(i))).collect()),
        ];
        // Total: every place's distance added up, the figure that compares one start (a depot, a hub) with another.
        let sum: f64 = order.iter().map(|&i| dist[i]).sum();
        return out(c, frame_v(cols), cost_m.value(cost_m.base(sum)));
    }
    let Some(&e) = at.get(&key(&end)) else {
        return fail(c, err(ErrorCode::Ref, format!("No link starts or ends at \"{end}\"")));
    };
    if !dist[e].is_finite() {
        return fail(c, err(ErrorCode::Solve, format!("No path from {start} to {end}")));
    }
    let mut way = vec![e];
    while let Some(p) = prev[*way.last().expect("a place")] {
        way.push(p);
    }
    way.reverse();
    let cols = vec![
        num_column("Step", (0..way.len()).map(|i| V::Num(i as f64)).collect()),
        text_col("Place", way.iter().map(|&i| V::str(&place[i])).collect()),
        cost_m.column(
            "Leg",
            way.iter()
                .enumerate()
                .map(|(k, &i)| Some(cost_m.base(if k == 0 { 0.0 } else { dist[i] - dist[way[k - 1]] }))),
        ),
        cost_m.column("So Far", way.iter().map(|&i| Some(cost_m.base(dist[i])))),
    ];
    out(c, frame_v(cols), cost_m.value(cost_m.base(dist[e])))
}

/// The Pareto Front card: the options no other option beats, at least as good on every measure and better on one.
/// Measures are the columns where lower is better and those where higher is better. O(options² × measures).
fn pareto(c: &mut Call) -> Answer {
    let out = |c: &mut Call, front: Cv, all: Cv| {
        c.show("cachedResult", front.clone());
        c.show("cachedAll", all.clone());
        Ok(vec![("front".into(), front), ("all".into(), all)])
    };
    let fail = |c: &mut Call, e: V| out(c, Cv::V(e.clone()), Cv::V(e));
    let Some(f) = frame_in(c, "options") else { return out(c, Cv::NULL, Cv::NULL) };
    let mut measures: Vec<(usize, f64)> = Vec::new();
    for (k, sense) in [("lower", 1.0), ("higher", -1.0)] {
        let names = match c.wired(k) {
            Some([_, ..]) => super::frames::column_list(c, k).unwrap_or_default(),
            _ => c.csv_text(k).map(|t| t.split(',').map(str::to_string).collect()).unwrap_or_default(),
        };
        for name in names {
            let name = name.trim().to_string();
            if name.is_empty() {
                continue;
            }
            match position(&f, &name) {
                Some(j) => measures.push((j, sense)),
                None => return fail(c, err(ErrorCode::Ref, format!("Options has no column \"{name}\""))),
            }
        }
    }
    if measures.is_empty() {
        return out(c, Cv::NULL, Cv::NULL);
    }
    let rows = f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0);
    if rows > 5000 {
        return fail(c, err(ErrorCode::Domain, "Pareto Front takes at most 5000 options"));
    }
    // Every measure as a cost: lower better, a higher-is-better column negated.
    let mut m = vec![vec![0.0; measures.len()]; rows];
    for (r, row) in m.iter_mut().enumerate() {
        for (k, &(j, sense)) in measures.iter().enumerate() {
            row[k] = match num(cell(&f, j, r)) {
                Some(x) => x * sense,
                None => {
                    return fail(
                        c,
                        unusable(
                            cell(&f, j, r),
                            format!("{} in option row {} isn't a number", f.columns[j].name, r + 1),
                        ),
                    )
                }
            };
        }
    }
    let beats = |a: &[f64], b: &[f64]| a.iter().zip(b).all(|(x, y)| x <= y) && a.iter().zip(b).any(|(x, y)| x < y);
    let beaten: Vec<usize> = (0..rows).map(|r| (0..rows).filter(|&o| o != r && beats(&m[o], &m[r])).count()).collect();
    let front_rows: Vec<usize> = (0..rows).filter(|&r| beaten[r] == 0).collect();
    let base = Frame {
        columns: f
            .columns
            .iter()
            .filter(|c| !["on front", "beaten by"].contains(&key(&c.name).as_str()))
            .cloned()
            .collect(),
        ..Frame::default()
    };
    let mut all = taken(&base, &(0..rows).collect::<Vec<_>>());
    all.push(Column {
        name: "On Front".into(),
        ty: FrameColType::Logical,
        values: beaten.iter().map(|&b| V::Bool(b == 0)).collect(),
        unit: None,
        format: None,
        raw: None,
    });
    all.push(num_column("Beaten By", beaten.iter().map(|&b| V::Num(b as f64)).collect()));
    out(c, frame_v(taken(&f, &front_rows)), frame_v(all))
}

/// The Staffing card: Erlang C, the M/M/c queue (Erlang 1917). Jobs arrive at random at a steady rate and each takes a
/// random time with a steady mean; with c servers, the chance a job waits, the mean wait, and the share started within
/// the target wait. Answers a row per server count from the fewest that keep up, and the fewest that meet the share.
fn staffing(c: &mut Call) -> Answer {
    let out = |c: &mut Call, table: Cv, needed: V| {
        c.show("cachedResult", table.clone());
        c.show("cachedNeeded", needed.clone());
        Ok(vec![("options".into(), table), ("needed".into(), Cv::from(needed))])
    };
    let fail = |c: &mut Call, e: V| out(c, Cv::V(e.clone()), e);
    // A time with a unit reads in minutes and a rate with one in an hour's worth; a plain number is in the unit its label names.
    let minute = Measure::named("min");
    let read = |c: &Call, k: &str, per_time: bool| -> Result<Option<f64>, V> {
        let v = c.read_input(k, c.unwired(k));
        if matches!(v, V::Null | V::Undef) {
            return Ok(None);
        }
        if v.is_sol_error() {
            return Err(v);
        }
        let Some((n, m)) = Measure::of_value(&v).filter(|(n, _)| n.is_finite()) else {
            return Err(err(ErrorCode::Value, format!("{} takes a number", c.label(k))));
        };
        if m.plain() {
            return Ok(Some(n));
        }
        let want = if per_time { Measure::none().per(&minute) } else { minute.clone() };
        if !m.same(&want) {
            let kind = if per_time { "a rate, such as 40 /h" } else { "a time, such as 6 min" };
            return Err(err(ErrorCode::Unit, format!("{} takes {kind}, not {}", c.label(k), m.name())));
        }
        // n is in base SI: seconds, or a count a second.
        Ok(Some(if per_time { n * 3600.0 } else { n / 60.0 }))
    };
    let vals = (|| -> Result<_, V> {
        Ok((
            read(c, "arrivals", true)?,
            read(c, "minutes", false)?,
            read(c, "target", false)?,
            read(c, "share", false)?,
        ))
    })();
    let (arrivals, minutes, target, share) = match vals {
        Ok(v) => v,
        Err(e) => return fail(c, e),
    };
    let (Some(rate), Some(mins)) = (arrivals, minutes) else { return out(c, Cv::NULL, V::Null) };
    if rate <= 0.0 || mins <= 0.0 {
        return fail(
            c,
            err(ErrorCode::Domain, format!("{} and {} take numbers above 0", c.label("arrivals"), c.label("minutes"))),
        );
    }
    let target = target.unwrap_or(0.0).max(0.0);
    let share = share.unwrap_or(0.8);
    if !(0.0..1.0).contains(&share) {
        return fail(c, err(ErrorCode::Domain, format!("{} is a fraction below 1, such as 0.8", c.label("share"))));
    }
    // The load in servers' worth of work; c servers keep up only while c > load.
    let load = rate * mins / 60.0;
    if load > 10_000.0 {
        return fail(c, err(ErrorCode::Domain, "Staffing takes a load of at most 10,000 servers"));
    }
    let first = load.floor() as usize + 1;
    // Erlang B by its recursion, then C from B: stable for large counts where the factorial form overflows.
    let mut b = 1.0;
    for k in 1..first {
        b = load * b / (k as f64 + load * b);
    }
    let mut rows: Vec<[f64; 5]> = Vec::new();
    let mut needed = None;
    let mut k = first;
    loop {
        b = load * b / (k as f64 + load * b);
        let cf = k as f64;
        let wait_chance = cf * b / (cf - load * (1.0 - b));
        let mean_wait = wait_chance * mins / (cf - load);
        let within = 1.0 - wait_chance * libm::exp(-(cf - load) * target / mins);
        if rows.len() < 200 {
            rows.push([cf, load / cf, wait_chance, mean_wait, within]);
        }
        if needed.is_none() && within >= share {
            needed = Some(cf);
        }
        // Three rows past the answer, so the table shows what one more server buys.
        if needed.is_some_and(|n| cf >= n + 3.0) || k > first + 20_000 {
            break;
        }
        k += 1;
    }
    let col = |i: usize, name: &str| num_column(name, rows.iter().map(|r| V::Num(r[i])).collect());
    // Shares read as percents and a wait to a tenth of a minute: display formats, the numbers kept whole.
    let shown = |c: Column, fmt: Json| Column { format: Some(fmt), ..c };
    let pct = || serde_json::json!({ "format": "percent", "decimalDigits": 1 });
    let table = vec![
        col(0, "Staff"),
        shown(col(1, "Busy"), pct()),
        shown(col(2, "Chance to Wait"), pct()),
        shown(
            minute.column("Mean Wait", rows.iter().map(|r| Some(minute.base(r[3])))),
            serde_json::json!({ "format": "decimal", "decimalDigits": 1 }),
        ),
        shown(col(4, "In Time"), pct()),
    ];
    out(c, frame_v(table), needed.map_or(V::Null, V::Num))
}

#[cfg(test)]
mod tests {
    use crate::error_value::ErrorCode;
    use crate::excel_functions::V;
    use crate::nodes::{reply, Cv};
    use serde_json::{json, Value as Json};

    fn solver_call(names: &[&str], profits: &[f64], var_type: &str, limits: Json) -> crate::nodes::NodeReply {
        reply(&json!({
            "kind": "SolverNode",
            "init": { "goal": "max", "varType": var_type, "limitList": limits },
            "stringLiterals": { "objective": "Profit", "variable": "Amt" },
            "sockets": [
                ["options", "frame", "Options"],
                ["objective", "string", "Goal column"],
                ["goalFormula", "lambda", "Goal formula"],
                ["balance", "string", "Balancing column"],
                ["variable", "string", "Column"]
            ],
            "inputs": [["options", [{
                "__frame": {
                    "columns": [
                        { "name": "Name", "type": "string", "values": names },
                        { "name": "Profit", "type": "number", "values": profits }
                    ]
                }
            }]]]
        }))
    }

    #[test]
    fn share_rejects_negative_uncounted_denominator_row() {
        let r = solver_call(
            &["A", "B"],
            &[10.0, 1.0],
            "number",
            json!([
                { "measure": "each", "of": "", "where": "Name", "is": "B", "sign": "ge", "limit": -5.0 },
                { "measure": "share", "of": "", "where": "Name", "is": "A", "sign": "le", "limit": 0.5 }
            ]),
        );
        let outs = r.answer.unwrap().unwrap();
        let (_, Cv::V(V::Err(e))) = outs.iter().find(|(k, _)| k == "best").unwrap() else {
            panic!("expected Value error on negative denominator row: {outs:?}");
        };
        assert_eq!(e.code, ErrorCode::Value);
    }

    #[test]
    fn infeasible_ne_program_reports_infeasible_not_unbounded() {
        let r = solver_call(
            &["A"],
            &[10.0],
            "integer",
            json!([
                { "measure": "each", "of": "", "sign": "ge", "limit": 5.0 },
                { "measure": "each", "of": "", "sign": "le", "limit": 3.0 },
                { "measure": "each", "of": "", "sign": "ne", "limit": 4.0 }
            ]),
        );
        let outs = r.answer.unwrap().unwrap();
        let (_, Cv::V(V::Err(e))) = outs.iter().find(|(k, _)| k == "best").unwrap() else {
            panic!("expected Solve error: {outs:?}");
        };
        assert_eq!(e.code, ErrorCode::Solve);
        assert!(e.message.contains("No plan meets every constraint"), "got: {}", e.message);
    }

    #[test]
    fn ne_switch_scale_prevents_large_bound_leakage() {
        let r = solver_call(
            &["A"],
            &[1.0],
            "integer",
            json!([
                { "measure": "each", "of": "", "sign": "le", "limit": 1_000_000.0 },
                { "measure": "total", "of": "", "sign": "le", "limit": 500_000.0 },
                { "measure": "total", "of": "", "sign": "ne", "limit": 500_000.0 }
            ]),
        );
        let outs = r.answer.unwrap().unwrap();
        let (_, Cv::V(V::Num(best))) = outs.iter().find(|(k, _)| k == "best").unwrap() else {
            panic!("expected numeric best: {outs:?}");
        };
        assert_eq!(*best, 499_999.0);
    }

    #[test]
    fn zero_or_at_least_used_keeps_the_higher_floor() {
        let r = solver_call(
            &["A"],
            &[-1.0],
            "number",
            json!([
                { "measure": "each", "of": "", "sign": "ge", "limit": 10.0 },
                { "measure": "each", "of": "", "sign": "semi", "limit": 5.0 },
                { "measure": "each", "of": "", "sign": "le", "limit": 100.0 },
                { "measure": "total", "of": "", "sign": "ge", "limit": 1.0 }
            ]),
        );
        let outs = r.answer.unwrap().unwrap();
        let (_, Cv::V(V::Num(best))) = outs.iter().find(|(k, _)| k == "best").unwrap() else {
            panic!("expected numeric best: {outs:?}");
        };
        assert_eq!(*best, -10.0);
    }
}
