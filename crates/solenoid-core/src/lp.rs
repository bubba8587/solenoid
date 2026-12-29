// [[C130]] rustCore
//! Linear and integer programs: a dense two-phase simplex with each row's dual value, and branch and bound for whole
//! numbers. The Solver card's engine (`nodes/solver.rs`, `tree/specs/computation/frame-analysis-verbs.md` § Solver); sized for
//! the hundreds of variables a table holds, not for industrial models.

/// A constraint's direction: the row's sum at most, at least, or exactly its limit.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sign {
    Le,
    Ge,
    Eq,
}

/// Maximize `c · x` subject to `rows`, each variable between its `lo` and `hi` (`hi` infinite for none).
#[derive(Clone, Debug)]
pub struct Program {
    pub c: Vec<f64>,
    pub rows: Vec<(Vec<f64>, Sign, f64)>,
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    pub whole: Vec<bool>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Outcome {
    /// The best plan, its total, and each row's dual value (the total's change for one more unit of the row's limit);
    /// `stopped` when branch and bound hit its limit and the plan is the best found, not proven best.
    Best {
        x: Vec<f64>,
        total: f64,
        duals: Option<Vec<f64>>,
        stopped: bool,
    },
    Infeasible,
    Unbounded,
    /// Branch and bound spent its budget before it found a whole-number plan: not proof that none exists.
    Unfinished,
}

const EPS: f64 = 1e-9;

thread_local! {
    /// The simplex's work so far, in tableau cells updated: what branch and bound's budget counts.
    static WORK: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// The tableau cells updated since the thread began, for a caller to measure a solve by.
pub fn work_done() -> u64 {
    WORK.with(|w| w.get())
}
/// Branch and bound looks at this many sub-problems before it answers with the best plan found.
pub const MAX_NODES: usize = 20_000;
/// Branch and bound stops after this many tableau cells updated, about eight times what a 2,500-option assignment's
/// whole solve takes, so a search that would run for hours (balancing a big assignment's loads) answers in seconds,
/// with the best plan found, rather than freezing the app.
pub const WORK_BUDGET: u64 = 15_000_000_000;
const MAX_PIVOTS: usize = 50_000;
/// The solved programs kept hold at most this many cells between them (80 MB).
const MAX_KEPT: usize = 10_000_000;

/// Solves the program: the relaxation by simplex, then whole-number variables by depth-first branch and bound on the
/// most fractional one, pruning by the relaxation's bound.
pub fn solve(p: &Program) -> Outcome {
    solve_scaled(p, None)
}

fn slice_bits_eq(a: &[f64], b: &[f64]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits())
}

fn same_program(a: &Program, b: &Program) -> bool {
    a.whole == b.whole
        && slice_bits_eq(&a.c, &b.c)
        && slice_bits_eq(&a.lo, &b.lo)
        && slice_bits_eq(&a.hi, &b.hi)
        && a.rows.len() == b.rows.len()
        && a.rows
            .iter()
            .zip(&b.rows)
            .all(|((ra, rs, rb), (la, ls, lb))| rs == ls && rb.to_bits() == lb.to_bits() && slice_bits_eq(ra, la))
}

fn program_hash(p: &Program, scale: Option<&[f64]>) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = rustc_hash::FxHasher::default();
    p.c.len().hash(&mut h);
    for &x in &p.c {
        x.to_bits().hash(&mut h);
    }
    for &x in &p.lo {
        x.to_bits().hash(&mut h);
    }
    for &x in &p.hi {
        x.to_bits().hash(&mut h);
    }
    p.whole.hash(&mut h);
    p.rows.len().hash(&mut h);
    for (a, s, b) in &p.rows {
        (*s as u8).hash(&mut h);
        b.to_bits().hash(&mut h);
        a.len().hash(&mut h);
        for (j, &x) in a.iter().enumerate() {
            if x != 0.0 {
                j.hash(&mut h);
                x.to_bits().hash(&mut h);
            }
        }
    }
    if let Some(s) = scale {
        s.len().hash(&mut h);
        for &x in s {
            x.to_bits().hash(&mut h);
        }
    }
    h.finish()
}

/// `solve`, where a whole variable j counts as whole only when its distance from a whole number times `scale[j]` is
/// negligible too: a switch that bounds an amount (amount ≤ reach × switch) passes its reach, so a switch at 1e-7
/// holding 1 of a reach of 10 million isn't taken for off.
pub fn solve_scaled(p: &Program, scale: Option<&[f64]>) -> Outcome {
    type Entry = (u64, Program, Option<Vec<f64>>, Outcome);
    thread_local! {
        static CACHE: std::cell::RefCell<Vec<Entry>> = const { std::cell::RefCell::new(Vec::new()) };
    }
    let key = program_hash(p, scale);
    let hit = CACHE.with(|c| {
        let mut c = c.borrow_mut();
        let pos = c.iter().position(|(h, cp, cs, _)| {
            *h == key
                && same_program(cp, p)
                && match (cs.as_deref(), scale) {
                    (Some(a), Some(b)) => slice_bits_eq(a, b),
                    (None, None) => true,
                    _ => false,
                }
        })?;
        let entry = c.remove(pos);
        let out = entry.3.clone();
        c.push(entry);
        Some(out)
    });
    if let Some(out) = hit {
        return out;
    }
    let out = solve_scaled_uncached(p, scale);
    let cells = |p: &Program| p.rows.len() * p.c.len();
    if cells(p) > MAX_KEPT {
        return out;
    }
    CACHE.with(|c| {
        let mut c = c.borrow_mut();
        while c.len() >= 8 || c.iter().map(|e| cells(&e.1)).sum::<usize>() + cells(p) > MAX_KEPT {
            c.remove(0);
        }
        c.push((key, p.clone(), scale.map(ToOwned::to_owned), out.clone()));
    });
    out
}

fn solve_scaled_uncached(p: &Program, scale: Option<&[f64]>) -> Outcome {
    let out = match presolved(p, scale) {
        Some(out) => out,
        None => solve_whole(p, scale),
    };
    match &out {
        // Rounding can only spoil a plan a little; one that misses a row is no answer, however it came about.
        Outcome::Best { x, .. } if !fits(p, x, 1e-5) => Outcome::Unfinished,
        _ => out,
    }
}

/// Whether a plan meets every row, to `tol` of the row's own size (its largest term or its limit).
fn fits(p: &Program, x: &[f64], tol: f64) -> bool {
    p.rows.iter().all(|(a, s, b)| {
        let (mut sum, mut size) = (0.0, b.abs());
        for (&k, &v) in a.iter().zip(x) {
            sum += k * v;
            size = f64::max(size, (k * v).abs());
        }
        let over = sum - b;
        match s {
            Sign::Le => over <= tol * size,
            Sign::Ge => over >= -tol * size,
            Sign::Eq => over.abs() <= tol * size,
        }
    })
}

/// A relaxation's plan with its whole variables rounded onto their whole numbers. Where the rounding alone breaks a row
/// (1e-6 of a whole number times a cost in the millions), the rest of the plan is solved again around them.
fn rounded(p: &Program, x: &[f64]) -> Option<Vec<f64>> {
    let near: Vec<f64> = x.iter().enumerate().map(|(j, &v)| if p.whole[j] { v.round() } else { v }).collect();
    if fits(p, &near, 1e-9) {
        return Some(near);
    }
    let bound = |side: &[f64]| (0..x.len()).map(|j| if p.whole[j] { near[j] } else { side[j] }).collect::<Vec<f64>>();
    match simplex(p, &bound(&p.lo), &bound(&p.hi)) {
        Outcome::Best { x, .. } => Some(x),
        _ => None,
    }
}

/// A variable whose bounds meet is a constant, not a column: the program without it, its part of each row moved into
/// the row's limit and its part of the goal added back, has the same answer and the same duals (every row stays), and
/// solves much faster where many are pinned (a Solver option held to 0 where a column is past a value). None where
/// nothing is pinned.
fn presolved(p: &Program, scale: Option<&[f64]>) -> Option<Outcome> {
    let n = p.c.len();
    let pinned: Vec<bool> = (0..n).map(|i| p.lo[i].is_finite() && p.hi[i] == p.lo[i]).collect();
    let keep: Vec<usize> = (0..n).filter(|&i| !pinned[i]).collect();
    if keep.len() == n || keep.is_empty() || scale.is_some_and(|s| s.len() != n) {
        return None;
    }
    if (0..n).any(|i| pinned[i] && p.whole[i] && (p.lo[i] - p.lo[i].round()).abs() > 1e-6) {
        return Some(Outcome::Infeasible);
    }
    let pick = |v: &[f64]| keep.iter().map(|&i| v[i]).collect::<Vec<f64>>();
    let rows = p
        .rows
        .iter()
        .map(|(a, sign, b)| {
            let moved: f64 = (0..n).filter(|&i| pinned[i]).map(|i| a.get(i).copied().unwrap_or(0.0) * p.lo[i]).sum();
            (keep.iter().map(|&i| a.get(i).copied().unwrap_or(0.0)).collect(), *sign, b - moved)
        })
        .collect();
    let small = Program {
        c: pick(&p.c),
        rows,
        lo: pick(&p.lo),
        hi: pick(&p.hi),
        whole: keep.iter().map(|&i| p.whole[i]).collect(),
    };
    let constant: f64 = (0..n).filter(|&i| pinned[i]).map(|i| p.c[i] * p.lo[i]).sum();
    Some(match solve_whole(&small, scale.map(pick).as_deref()) {
        Outcome::Best { x, total, duals, stopped } => {
            let mut full = p.lo.clone();
            for (k, &i) in keep.iter().enumerate() {
                full[i] = x[k];
            }
            Outcome::Best { x: full, total: total + constant, duals, stopped }
        }
        other => other,
    })
}

/// The simplex, then branch and bound over the whole variables.
fn solve_whole(p: &Program, scale: Option<&[f64]>) -> Outcome {
    let first = simplex(p, &p.lo, &p.hi);
    if !p.whole.iter().any(|&w| w) {
        return first;
    }
    let Outcome::Best { x, total, .. } = first else { return first };
    let started = work_done();
    // A plan in hand from the start, so the search prunes from its first branch and a stopped search still answers.
    let mut best: Option<(Vec<f64>, f64)> = dive(p, &x, scale, started);
    let mut root = Some((x, total));
    let mut stack: Vec<(Vec<f64>, Vec<f64>)> = vec![(p.lo.clone(), p.hi.clone())];
    let mut nodes = 0;
    let mut stopped = false;
    while let Some((lo, hi)) = stack.pop() {
        nodes += 1;
        if nodes > MAX_NODES || work_done() - started > WORK_BUDGET {
            stopped = true;
            break;
        }
        let (x, total) = match root.take() {
            Some(r) => r,
            None => match simplex(p, &lo, &hi) {
                Outcome::Best { x, total, .. } => (x, total),
                _ => continue,
            },
        };
        if best.as_ref().is_some_and(|b| total <= b.1 + EPS * b.1.abs().max(1.0)) {
            continue;
        }
        let frac = (0..x.len())
            .filter(|&j| p.whole[j])
            .map(|j| (j, (x[j] - x[j].round()).abs()))
            .filter(|&(j, f)| f > 1e-6 || scale.is_some_and(|s| f * s[j] > 1e-7))
            .max_by(|a, b| a.1.total_cmp(&b.1));
        match frac {
            None => {
                if let Some(x) = rounded(p, &x) {
                    let total = x.iter().zip(&p.c).map(|(a, b)| a * b).sum();
                    if best.as_ref().is_none_or(|b| total > b.1) {
                        best = Some((x, total));
                    }
                }
            }
            Some((j, _)) => {
                let (down, up) = (x[j].floor(), x[j].ceil());
                let mut hi_down = hi.clone();
                hi_down[j] = down;
                let mut lo_up = lo.clone();
                lo_up[j] = up;
                // The branch nearer the relaxation's value goes last on the stack, so it is searched first.
                if x[j] - down < 0.5 {
                    stack.push((lo_up, hi));
                    stack.push((lo, hi_down));
                } else {
                    stack.push((lo, hi_down));
                    stack.push((lo_up, hi));
                }
            }
        }
    }
    match best {
        Some((x, total)) => Outcome::Best { x, total, duals: None, stopped },
        None if stopped => Outcome::Unfinished,
        None => Outcome::Infeasible,
    }
}

/// A whole-number plan found fast, before branch and bound: fix every whole variable the relaxation holds whole above
/// its floor (a chosen option; one left at its floor stays free, so the rest can make room), solve again, then fix the
/// most fractional one to its nearest whole, or the other way where that leaves no plan, and repeat. Each round fixes many
/// at once, so a 2,500-option assignment that a depth-first search reaches only some 250 solves deep is found in a few.
/// None if both roundings leave no plan, the rounds run out or the search's budget (counted from `started`) is spent:
/// branch and bound then searches without it.
fn dive(p: &Program, root: &[f64], scale: Option<&[f64]>, started: u64) -> Option<(Vec<f64>, f64)> {
    const ROUNDS: usize = 200;
    let fractional = |x: &[f64], j: usize| {
        let f = (x[j] - x[j].round()).abs();
        f > 1e-6 || scale.is_some_and(|s| f * s[j] > 1e-7)
    };
    let (mut lo, mut hi) = (p.lo.clone(), p.hi.clone());
    let mut x = root.to_vec();
    for _ in 0..ROUNDS {
        if work_done() - started > WORK_BUDGET {
            return None;
        }
        for j in 0..x.len() {
            if p.whole[j] && !fractional(&x, j) && x[j].round() > p.lo[j] {
                lo[j] = x[j].round();
                hi[j] = lo[j];
            }
        }
        let pick = (0..x.len())
            .filter(|&j| p.whole[j] && fractional(&x, j))
            .max_by(|&a, &b| (x[a] - x[a].round()).abs().total_cmp(&(x[b] - x[b].round()).abs()));
        let Some(j) = pick else {
            let x = rounded(p, &x)?;
            let total = x.iter().zip(&p.c).map(|(a, b)| a * b).sum();
            return Some((x, total));
        };
        let near = x[j].round();
        let far = if near > x[j] { x[j].floor() } else { x[j].ceil() };
        let mut next = None;
        for v in [near, far] {
            if v < p.lo[j] - EPS || v > p.hi[j] + EPS {
                continue;
            }
            let (mut l, mut h) = (lo.clone(), hi.clone());
            l[j] = v;
            h[j] = v;
            if let Outcome::Best { x: found, .. } = simplex(p, &l, &h) {
                (lo, hi, next) = (l, h, Some(found));
                break;
            }
        }
        x = next?;
    }
    None
}

/// Which upper bounds a row of the program already enforces, so they need no row of their own: with every amount at or
/// above its `lo` and no negative coefficient, a row Σ a·x ≤ b (or = b) leaves x_j at most `lo_j` plus what is left of b
/// over a_j. A choice of one operator per site holds each yes-or-no there to 1, which is most of an assignment's bounds.
fn held_by_a_row(p: &Program, lo: &[f64], hi: &[f64]) -> Vec<bool> {
    let mut held = vec![false; p.c.len()];
    for (a, s, b) in &p.rows {
        if *s == Sign::Ge || a.iter().zip(lo).any(|(&k, l)| k < 0.0 || (k > 0.0 && !l.is_finite())) {
            continue;
        }
        let left = b - a.iter().zip(lo).filter(|(k, _)| **k > 0.0).map(|(k, l)| k * l).sum::<f64>();
        for (j, &k) in a.iter().enumerate() {
            held[j] |= k > 0.0 && left <= (hi[j] - lo[j]) * k;
        }
    }
    held
}

/// The simplex tableau's size in cells for a program as `solve` runs it: its pinned variables out, a row for each limit
/// and each upper bound no limit holds, a column for each variable and up to two for each row.
pub fn tableau_cells(p: &Program) -> usize {
    let free = |j: usize| !(p.lo[j].is_finite() && p.hi[j] == p.lo[j]);
    let held = held_by_a_row(p, &p.lo, &p.hi);
    let bounds = (0..p.c.len()).filter(|&j| free(j) && p.hi[j].is_finite() && !held[j]).count();
    let rows = p.rows.len() + bounds;
    rows.saturating_mul((0..p.c.len()).filter(|&j| free(j)).count() + 2 * rows)
}

/// The relaxation: variables shifted to start at their `lo`, each finite `hi` no row holds a row of its own, every row's limit made
/// non-negative; slacks for ≤, surplus and artificials for ≥, artificials for =. Phase one drives the artificials out,
/// phase two maximizes. Each row is divided by its largest coefficient (its dual scaled back), so a budget in the
/// millions leaves the row beside it the same tolerance as ever. Dantzig's rule, falling back to Bland's after a run of degenerate pivots so it can't cycle.
fn simplex(p: &Program, lo: &[f64], hi: &[f64]) -> Outcome {
    enum Row<'a> {
        Dense(&'a [f64]),
        Upper(usize),
    }
    let n = p.c.len();
    if lo.iter().zip(hi).any(|(l, h)| l > h) {
        return Outcome::Infeasible;
    }
    let mut rows: Vec<(Row<'_>, Sign, f64, Option<usize>)> = Vec::with_capacity(p.rows.len() + n);
    let mut size: Vec<f64> = Vec::with_capacity(p.rows.len());
    for (i, (a, s, b)) in p.rows.iter().enumerate() {
        let shift: f64 = a.iter().zip(lo).map(|(x, l)| x * l).sum();
        let big = a.iter().fold(0.0_f64, |m, v| m.max(v.abs()));
        let k = if big > 0.0 { 1.0 / big } else { 1.0 };
        size.push(k);
        rows.push((Row::Dense(a), *s, (b - shift) * k, Some(i)));
    }
    for (j, held) in held_by_a_row(p, lo, hi).into_iter().enumerate() {
        if hi[j].is_finite() && !held {
            rows.push((Row::Upper(j), Sign::Le, hi[j] - lo[j], None));
        }
    }
    let m = rows.len();
    // Columns: the n variables, then one slack or surplus per inequality, then one artificial per ≥ or = row.
    let mut flipped = vec![false; m];
    for (i, r) in rows.iter_mut().enumerate() {
        if r.2 < 0.0 {
            r.2 = -r.2;
            r.1 = match r.1 {
                Sign::Le => Sign::Ge,
                Sign::Ge => Sign::Le,
                Sign::Eq => Sign::Eq,
            };
            flipped[i] = true;
        }
    }
    let slack_of: Vec<Option<usize>> = {
        let mut k = n;
        rows.iter()
            .map(|r| {
                (r.1 != Sign::Eq).then(|| {
                    k += 1;
                    k - 1
                })
            })
            .collect()
    };
    let n_slack = slack_of.iter().flatten().count();
    let art_of: Vec<Option<usize>> = {
        let mut k = n + n_slack;
        rows.iter()
            .map(|r| {
                (r.1 != Sign::Le).then(|| {
                    k += 1;
                    k - 1
                })
            })
            .collect()
    };
    let width = n + n_slack + art_of.iter().flatten().count();
    let mut t = vec![vec![0.0; width + 1]; m + 1];
    let mut basis = vec![0usize; m];
    for (i, r) in rows.iter().enumerate() {
        match r.0 {
            Row::Dense(a) => {
                let k = if flipped[i] { -size[i] } else { size[i] };
                for (dst, &v) in t[i][..n].iter_mut().zip(a) {
                    *dst = v * k;
                }
            }
            Row::Upper(j) => {
                t[i][j] = if flipped[i] { -1.0 } else { 1.0 };
            }
        }
        if let Some(s) = slack_of[i] {
            t[i][s] = if r.1 == Sign::Le { 1.0 } else { -1.0 };
        }
        if let Some(a) = art_of[i] {
            t[i][a] = 1.0;
        }
        t[i][width] = r.2;
        basis[i] = art_of[i].or(slack_of[i]).expect("a basic column");
    }
    let is_art = |j: usize| j >= n + n_slack && j < width;
    let mut nz = Vec::with_capacity(width + 1);
    // Phase one: maximize minus the artificials' sum; the objective row holds z_j - c_j.
    if art_of.iter().any(Option::is_some) {
        let mut obj = vec![0.0; width + 1];
        for (i, a) in art_of.iter().enumerate() {
            if a.is_some() {
                for (o, &v) in obj.iter_mut().zip(&t[i]) {
                    if v != 0.0 {
                        *o -= v;
                    }
                }
            }
        }
        for a in art_of.iter().flatten() {
            obj[*a] = 0.0;
        }
        t[m] = obj;
        if !run(&mut t, &mut basis, width, &|_| true, &mut nz) {
            return Outcome::Unbounded;
        }
        // An artificial left above zero is a row not met, judged by that row's own limit.
        let row_of = |j: usize| art_of.iter().position(|a| *a == Some(j)).expect("an artificial's row");
        if (0..m).any(|i| is_art(basis[i]) && t[i][width] > 1e-7 * (1.0 + rows[row_of(basis[i])].2)) {
            return Outcome::Infeasible;
        }
        // An artificial still basic at zero is pivoted out on any non-artificial column it touches.
        for i in 0..m {
            if is_art(basis[i])
                && let Some(j) = (0..n + n_slack).find(|&j| t[i][j].abs() > EPS)
            {
                pivot(&mut t, &mut basis, i, j, width, &mut nz);
            }
        }
    }
    let mut obj = vec![0.0; width + 1];
    for j in 0..n {
        obj[j] = -p.c[j];
    }
    for i in 0..m {
        let cb = if basis[i] < n { p.c[basis[i]] } else { 0.0 };
        if cb != 0.0 {
            for (o, &v) in obj.iter_mut().zip(&t[i]) {
                if v != 0.0 {
                    *o += cb * v;
                }
            }
        }
    }
    t[m] = obj;
    if !run(&mut t, &mut basis, width, &|j| !is_art(j), &mut nz) {
        return Outcome::Unbounded;
    }
    let mut x = lo.to_vec();
    for i in 0..m {
        if basis[i] < n {
            x[basis[i]] += t[i][width];
        }
    }
    for v in x.iter_mut() {
        if v.abs() < EPS {
            *v = 0.0;
        }
    }
    let total = x.iter().zip(&p.c).map(|(a, b)| a * b).sum();
    // Each original row's dual: z_j - c_j of its slack (≤), minus that of its surplus (≥), or that of its artificial (=),
    // the sign turned back where the row was flipped.
    let mut duals = vec![0.0; p.rows.len()];
    for (i, r) in rows.iter().enumerate() {
        let Some(orig) = r.3 else { continue };
        let y = match (r.1, slack_of[i], art_of[i]) {
            (Sign::Le, Some(s), _) => t[m][s],
            (Sign::Ge, Some(s), _) => -t[m][s],
            (_, _, Some(a)) => t[m][a],
            _ => 0.0,
        };
        let y = if flipped[i] { -y } else { y } * size[orig];
        duals[orig] = if y.abs() < EPS * size[orig].min(1.0) { 0.0 } else { y };
    }
    Outcome::Best { x, total, duals: Some(duals), stopped: false }
}

/// Pivots until no allowed column improves; false when a column improves without bound.
fn run(
    t: &mut [Vec<f64>],
    basis: &mut [usize],
    width: usize,
    allowed: &dyn Fn(usize) -> bool,
    nz: &mut Vec<(usize, f64)>,
) -> bool {
    let m = basis.len();
    let mut degenerate = 0;
    for _ in 0..MAX_PIVOTS {
        let bland = degenerate > 50;
        let enter = if bland {
            (0..width).find(|&j| allowed(j) && t[m][j] < -EPS)
        } else {
            (0..width).filter(|&j| allowed(j) && t[m][j] < -EPS).min_by(|&a, &b| t[m][a].total_cmp(&t[m][b]))
        };
        let Some(j) = enter else { return true };
        let mut leave: Option<(usize, f64)> = None;
        for i in 0..m {
            if t[i][j] > EPS {
                let ratio = t[i][width] / t[i][j];
                let better = match leave {
                    None => true,
                    Some((l, r)) => ratio < r - EPS || (ratio <= r + EPS && basis[i] < basis[l]),
                };
                if better {
                    leave = Some((i, ratio));
                }
            }
        }
        let Some((i, ratio)) = leave else { return false };
        degenerate = if ratio.abs() < EPS { degenerate + 1 } else { 0 };
        pivot(t, basis, i, j, width, nz);
    }
    true
}

fn pivot(t: &mut [Vec<f64>], basis: &mut [usize], i: usize, j: usize, width: usize, nz: &mut Vec<(usize, f64)>) {
    let d = t[i][j];
    nz.clear();
    for (col, v) in t[i][..=width].iter_mut().enumerate() {
        if *v != 0.0 {
            *v /= d;
            nz.push((col, *v));
        }
    }
    WORK.with(|w| w.set(w.get() + (t.len() * nz.len()) as u64));
    for (k, r) in t.iter_mut().enumerate() {
        if k != i && r[j] != 0.0 {
            let f = r[j];
            for &(col, w) in &*nz {
                r[col] -= f * w;
            }
            r[j] = 0.0;
        }
    }
    basis[i] = j;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prog(c: &[f64], rows: &[(&[f64], Sign, f64)]) -> Program {
        let n = c.len();
        Program {
            c: c.to_vec(),
            rows: rows.iter().map(|(a, s, b)| (a.to_vec(), *s, *b)).collect(),
            lo: vec![0.0; n],
            hi: vec![f64::INFINITY; n],
            whole: vec![false; n],
        }
    }

    #[test]
    fn a_whole_variable_pinned_between_whole_numbers_has_no_plan() {
        let mut p = prog(&[1.0, 1.0], &[(&[1.0, 1.0], Sign::Le, 10.0)]);
        p.whole = vec![true, true];
        (p.lo[0], p.hi[0]) = (1.5, 1.5);
        assert_eq!(solve(&p), Outcome::Infeasible);
        assert_eq!(solve_whole(&p, None), Outcome::Infeasible);
    }

    fn best(o: &Outcome) -> (Vec<f64>, f64) {
        match o {
            Outcome::Best { x, total, .. } => (x.clone(), *total),
            o => panic!("not solved: {o:?}"),
        }
    }

    #[test]
    fn a_product_mix_and_its_shadow_prices() {
        // max 3x + 5y, x ≤ 4, 2y ≤ 12, 3x + 2y ≤ 18: x = 2, y = 6, 36; duals 0, 1.5, 1 (Hillier & Lieberman's Wyndor).
        let p = prog(
            &[3.0, 5.0],
            &[(&[1.0, 0.0], Sign::Le, 4.0), (&[0.0, 2.0], Sign::Le, 12.0), (&[3.0, 2.0], Sign::Le, 18.0)],
        );
        let o = solve(&p);
        let (x, total) = best(&o);
        assert!((x[0] - 2.0).abs() < 1e-9 && (x[1] - 6.0).abs() < 1e-9 && (total - 36.0).abs() < 1e-9);
        let Outcome::Best { duals: Some(d), .. } = o else { panic!() };
        assert!((d[0]).abs() < 1e-9 && (d[1] - 1.5).abs() < 1e-9 && (d[2] - 1.0).abs() < 1e-9);
    }

    #[test]
    fn a_diet_minimized_with_at_least_rows() {
        // min 0.6a + 0.35b as max of the negative; 5a + 7b ≥ 8, 4a + 2b ≥ 15, 2a + b ≥ 3: a = 3.75, b = 0.
        let p = prog(
            &[-0.6, -0.35],
            &[(&[5.0, 7.0], Sign::Ge, 8.0), (&[4.0, 2.0], Sign::Ge, 15.0), (&[2.0, 1.0], Sign::Ge, 3.0)],
        );
        let (x, total) = best(&solve(&p));
        assert!((total + 2.25).abs() < 1e-9 && (x[0] - 3.75).abs() < 1e-9, "{x:?} {total}");
    }

    #[test]
    fn equalities_bounds_and_the_two_failures() {
        let mut p = prog(&[1.0, 1.0], &[(&[1.0, 1.0], Sign::Eq, 10.0)]);
        p.hi = vec![3.0, f64::INFINITY];
        p.lo = vec![1.0, 0.0];
        let (x, total) = best(&solve(&p));
        assert!((total - 10.0).abs() < 1e-9 && x[0] >= 1.0 - 1e-9 && x[0] <= 3.0 + 1e-9);
        assert_eq!(solve(&prog(&[1.0], &[(&[1.0], Sign::Le, 1.0), (&[1.0], Sign::Ge, 2.0)])), Outcome::Infeasible);
        assert_eq!(solve(&prog(&[1.0, 1.0], &[(&[1.0, -1.0], Sign::Le, 1.0)])), Outcome::Unbounded);
    }

    #[test]
    fn a_choice_of_one_per_group_holds_its_own_upper_bounds() {
        // Two sites, two operators each: the site rows hold every yes-or-no to 1, so no bound takes a row.
        let site = |s: usize| -> Vec<f64> { (0..4).map(|j| f64::from(u8::from(j / 2 == s))).collect() };
        let (a, b) = (site(0), site(1));
        let mut p = prog(
            &[-10.0, -12.0, -20.0, -15.0],
            &[(&a, Sign::Eq, 1.0), (&b, Sign::Eq, 1.0), (&[3.0, 0.0, 2.0, 0.0], Sign::Le, 3.0)],
        );
        p.hi = vec![1.0; 4];
        p.whole = vec![true; 4];
        assert_eq!(held_by_a_row(&p, &p.lo, &p.hi), vec![true; 4]);
        assert_eq!(tableau_cells(&p), 3 * (4 + 6));
        assert_eq!(best(&solve(&p)), (vec![1.0, 0.0, 0.0, 1.0], -25.0));
        // A row that leaves room past the bound, one with a negative coefficient and a >= hold nothing.
        for row in [
            (vec![1.0, 1.0, 1.0, 1.0], Sign::Le, 2.0),
            (vec![1.0, -1.0, 1.0, 1.0], Sign::Le, 1.0),
            (vec![1.0; 4], Sign::Ge, 1.0),
        ] {
            p.rows = vec![row];
            assert_eq!(held_by_a_row(&p, &p.lo, &p.hi), vec![false; 4]);
        }
        // Raised floors count: 1 of x taken leaves x + y ≤ 2 only 1 for y.
        p.rows = vec![(vec![1.0, 1.0, 0.0, 0.0], Sign::Le, 2.0)];
        p.lo[0] = 1.0;
        assert_eq!(held_by_a_row(&p, &p.lo, &p.hi), vec![false, true, false, false]);
    }

    #[test]
    fn whole_numbers_by_branch_and_bound() {
        // A knapsack: values 10, 13, 7, 8; weights 5, 7, 4, 3; capacity 10 → items 1 and 4 (18) vs 2 and 4 (21).
        let mut p = prog(&[10.0, 13.0, 7.0, 8.0], &[(&[5.0, 7.0, 4.0, 3.0], Sign::Le, 10.0)]);
        p.hi = vec![1.0; 4];
        p.whole = vec![true; 4];
        let (x, total) = best(&solve(&p));
        assert_eq!(x, vec![0.0, 1.0, 0.0, 1.0]);
        assert!((total - 21.0).abs() < 1e-9);
    }
}

/// The Hungarian method (Kuhn–Munkres, with row and column potentials): for `cost` with no more rows than columns, the
/// column each row takes so the total is least, each column taken at most once. O(rows² × columns).
pub fn assign(cost: &[Vec<f64>]) -> Vec<usize> {
    let n = cost.len();
    let m = cost.first().map_or(0, Vec::len);
    let (mut u, mut v) = (vec![0.0; n + 1], vec![0.0; m + 1]);
    let (mut p, mut way) = (vec![0usize; m + 1], vec![0usize; m + 1]);
    for i in 1..=n {
        p[0] = i;
        let mut j0 = 0;
        let mut minv = vec![f64::INFINITY; m + 1];
        let mut used = vec![false; m + 1];
        loop {
            used[j0] = true;
            let (i0, mut delta, mut j1) = (p[j0], f64::INFINITY, 0);
            for j in 1..=m {
                if !used[j] {
                    let cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
                    if cur < minv[j] {
                        minv[j] = cur;
                        way[j] = j0;
                    }
                    if minv[j] < delta {
                        delta = minv[j];
                        j1 = j;
                    }
                }
            }
            for j in 0..=m {
                if used[j] {
                    u[p[j]] += delta;
                    v[j] -= delta;
                } else {
                    minv[j] -= delta;
                }
            }
            j0 = j1;
            if p[j0] == 0 {
                break;
            }
        }
        loop {
            let j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
            if j0 == 0 {
                break;
            }
        }
    }
    let mut out = vec![0; n];
    for j in 1..=m {
        if p[j] != 0 {
            out[p[j] - 1] = j - 1;
        }
    }
    out
}

#[cfg(test)]
mod assign_tests {
    #[test]
    fn the_least_total_one_to_one() {
        // The best is 1 + 2 + 2 = 5: row 0 → column 1, row 1 → column 0, row 2 → column 2.
        let c = vec![vec![4.0, 1.0, 3.0], vec![2.0, 0.0, 5.0], vec![3.0, 2.0, 2.0]];
        let a = super::assign(&c);
        let total: f64 = a.iter().enumerate().map(|(i, &j)| c[i][j]).sum();
        assert_eq!(total, 5.0);
        let c = vec![vec![9.0, 2.0, 7.0, 8.0], vec![6.0, 4.0, 3.0, 7.0]];
        assert_eq!(super::assign(&c), vec![1, 2]);
    }
}

#[cfg(test)]
mod brute_force {
    use super::*;

    /// A small deterministic generator, so a failure names its case.
    struct Lcg(u64);
    impl Lcg {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            self.0 >> 33
        }
        fn int(&mut self, lo: i64, hi: i64) -> f64 {
            (lo + (self.next() % ((hi - lo + 1) as u64)) as i64) as f64
        }
    }

    #[test]
    fn whole_programs_match_every_point_tried() {
        let mut r = Lcg(7);
        for case in 0..300 {
            let n = 2 + (r.next() % 3) as usize;
            let m = 1 + (r.next() % 3) as usize;
            let c: Vec<f64> = (0..n).map(|_| r.int(-3, 9)).collect();
            let rows: Vec<(Vec<f64>, Sign, f64)> = (0..m)
                .map(|_| {
                    let a: Vec<f64> = (0..n).map(|_| r.int(0, 6)).collect();
                    let s = if r.next().is_multiple_of(4) { Sign::Ge } else { Sign::Le };
                    (a, s, r.int(2, 20))
                })
                .collect();
            let p =
                Program { c: c.clone(), rows: rows.clone(), lo: vec![0.0; n], hi: vec![4.0; n], whole: vec![true; n] };
            // Every point of {0..4}^n.
            let mut best: Option<f64> = None;
            for code in 0..5usize.pow(n as u32) {
                let x: Vec<f64> = (0..n).map(|j| ((code / 5usize.pow(j as u32)) % 5) as f64).collect();
                let ok = rows.iter().all(|(a, s, b)| {
                    let v: f64 = a.iter().zip(&x).map(|(p, q)| p * q).sum();
                    match s {
                        Sign::Le => v <= b + 1e-9,
                        Sign::Ge => v >= b - 1e-9,
                        Sign::Eq => (v - b).abs() < 1e-9,
                    }
                });
                if ok {
                    let v: f64 = c.iter().zip(&x).map(|(p, q)| p * q).sum();
                    best = Some(best.map_or(v, |b: f64| b.max(v)));
                }
            }
            match (solve(&p), best) {
                (Outcome::Best { total, stopped: false, .. }, Some(b)) => {
                    assert!((total - b).abs() < 1e-6, "case {case}: {total} vs {b}")
                }
                (Outcome::Infeasible, None) => {}
                (o, b) => panic!("case {case}: {o:?} vs {b:?}"),
            }
        }
    }

    #[test]
    fn pinned_variables_drop_out_with_the_same_answer_and_duals() {
        // Programs with some variables pinned (bounds that meet), solved with them dropped and with them kept.
        let mut r = Lcg(11);
        for case in 0..300 {
            let n = 3 + (r.next() % 4) as usize;
            let m = 1 + (r.next() % 3) as usize;
            let c: Vec<f64> = (0..n).map(|_| r.int(-3, 9)).collect();
            let rows: Vec<(Vec<f64>, Sign, f64)> = (0..m)
                .map(|_| {
                    let a: Vec<f64> = (0..n).map(|_| r.int(-2, 6)).collect();
                    let s = match r.next() % 5 {
                        0 => Sign::Ge,
                        1 => Sign::Eq,
                        _ => Sign::Le,
                    };
                    (a, s, r.int(2, 20))
                })
                .collect();
            let whole = r.next().is_multiple_of(2);
            let mut lo = vec![0.0; n];
            let mut hi = vec![4.0; n];
            for i in 0..n {
                if r.next().is_multiple_of(3) {
                    let at = r.int(0, 3);
                    (lo[i], hi[i]) = (at, at);
                }
            }
            let p = Program { c, rows, lo, hi, whole: vec![whole; n] };
            match (solve_scaled_uncached(&p, None), solve_whole(&p, None)) {
                (Outcome::Best { total: a, duals: da, .. }, Outcome::Best { total: b, duals: db, .. }) => {
                    assert!((a - b).abs() < 1e-6, "case {case}: {a} vs {b}");
                    if let (Some(da), Some(db)) = (da, db) {
                        assert_eq!(da.len(), db.len(), "case {case}");
                        for (x, y) in da.iter().zip(&db) {
                            assert!((x - y).abs() < 1e-6, "case {case}: duals {da:?} vs {db:?}");
                        }
                    }
                }
                (a, b) => assert_eq!(a, b, "case {case}"),
            }
        }
    }

    /// A yes-or-no choice of projects under a budget, a headcount and a least number to pick, at every cost scale: a
    /// budget in the millions must not loosen the rows beside it.
    #[test]
    fn a_budget_in_the_millions_leaves_the_other_rows_as_tight() {
        for scale in [1.0, 1e3, 1e6, 1e7, 1e8, 1e9] {
            let mut r = Lcg(5);
            for case in 0..200 {
                let n = 3 + (r.next() % 5) as usize;
                let c: Vec<f64> = (0..n).map(|_| r.int(1, 40)).collect();
                let cost: Vec<f64> = (0..n).map(|_| r.int(2, 60) * scale).collect();
                let staff: Vec<f64> = (0..n).map(|_| r.int(1, 9)).collect();
                let rows = vec![
                    (cost, Sign::Le, r.int(20, 110) * scale),
                    (staff, Sign::Le, r.int(5, 20)),
                    (vec![1.0; n], Sign::Ge, r.int(1, 3)),
                ];
                let p = Program {
                    c: c.clone(),
                    rows: rows.clone(),
                    lo: vec![0.0; n],
                    hi: vec![1.0; n],
                    whole: vec![true; n],
                };
                let mut best: Option<f64> = None;
                for code in 0..1usize << n {
                    let on = |j: usize| f64::from(u8::from(code >> j & 1 == 1));
                    let of = |a: &[f64]| (0..n).map(|j| a[j] * on(j)).sum::<f64>();
                    if of(&rows[0].0) <= rows[0].2 && of(&rows[1].0) <= rows[1].2 && of(&rows[2].0) >= rows[2].2 {
                        best = Some(best.map_or(of(&c), |b: f64| b.max(of(&c))));
                    }
                }
                match (solve(&p), best) {
                    (Outcome::Best { total, stopped: false, .. }, Some(b)) => {
                        assert!((total - b).abs() < 1e-6, "scale {scale} case {case}: {total} vs {b}")
                    }
                    (Outcome::Infeasible, None) => {}
                    (o, b) => panic!("scale {scale} case {case}: {o:?} vs {b:?}"),
                }
            }
        }
    }

    #[test]
    fn linear_programs_meet_their_duals() {
        // max c·x, A x ≤ b, x ≥ 0 with b > 0: the duals are feasible (yA ≥ c, y ≥ 0) and b·y equals the best total.
        let mut r = Lcg(11);
        for case in 0..300 {
            let n = 2 + (r.next() % 4) as usize;
            let m = 1 + (r.next() % 4) as usize;
            let c: Vec<f64> = (0..n).map(|_| r.int(1, 9)).collect();
            let rows: Vec<(Vec<f64>, Sign, f64)> =
                (0..m).map(|_| ((0..n).map(|_| r.int(1, 7)).collect(), Sign::Le, r.int(5, 40))).collect();
            let p = Program {
                c: c.clone(),
                rows: rows.clone(),
                lo: vec![0.0; n],
                hi: vec![f64::INFINITY; n],
                whole: vec![false; n],
            };
            let Outcome::Best { total, duals: Some(y), .. } = solve(&p) else { panic!("case {case}: not solved") };
            let dual: f64 = rows.iter().zip(&y).map(|((_, _, b), yi)| b * yi).sum();
            assert!((dual - total).abs() < 1e-6 * total.max(1.0), "case {case}: dual {dual} vs {total}");
            assert!(y.iter().all(|&v| v >= -1e-9), "case {case}: a negative dual");
            for j in 0..n {
                let reduced: f64 = rows.iter().zip(&y).map(|((a, _, _), yi)| a[j] * yi).sum::<f64>() - c[j];
                assert!(reduced >= -1e-6, "case {case}: column {j} prices below its gain");
            }
        }
    }

    #[test]
    fn assignment_matches_every_permutation() {
        let mut r = Lcg(3);
        for case in 0..200 {
            let n = 2 + (r.next() % 4) as usize;
            let cost: Vec<Vec<f64>> = (0..n).map(|_| (0..n).map(|_| r.int(0, 30)).collect()).collect();
            let got: f64 = assign(&cost).iter().enumerate().map(|(i, &j)| cost[i][j]).sum();
            let mut perm: Vec<usize> = (0..n).collect();
            let mut best = f64::INFINITY;
            // Heap's algorithm over every permutation.
            fn heap(k: usize, p: &mut Vec<usize>, cost: &[Vec<f64>], best: &mut f64) {
                if k == 1 {
                    *best = best.min(p.iter().enumerate().map(|(i, &j)| cost[i][j]).sum());
                    return;
                }
                for i in 0..k {
                    heap(k - 1, p, cost, best);
                    if k.is_multiple_of(2) {
                        p.swap(i, k - 1)
                    } else {
                        p.swap(0, k - 1)
                    }
                }
            }
            heap(n, &mut perm, &cost, &mut best);
            assert_eq!(got, best, "case {case}");
        }
    }
}
