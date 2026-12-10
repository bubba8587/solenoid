// [[C130]] rustCore, [[D99]] rustIsSpec, [[C17]] shareImpl, [[C24]] arraySemantics, [[C44]] dateSerials
//! Coupon schedules and day counts, bond prices and yields, odd coupons, VDB, the accrual and discount securities, the
//! IRR / XIRR root finder and the scalar return-series ops; a JS `Date` is its time value, NaN for an Invalid Date.
use crate::date_serial::{date_utc, parts_of_ms, MS_PER_DAY};
use crate::error_value::{sol_error, ErrorCode, SolError};
use crate::jsnum::{nan_max, nan_min, round_half_up};
use libm::{exp, log};

/// A body's answer: a number, a SolError, null, or a JS exception (its message).
#[derive(Clone, Debug)]
pub enum Fin {
    Num(f64),
    Err(SolError),
    Null,
    Throw(String),
}

/// A cash-flow cell as the lists hand it over.
#[derive(Clone, Debug)]
pub enum Cell {
    Num(f64),
    Err(SolError),
    /// Text, which a cash flow never reads as a number ([[C10]] socketLattice).
    Text,
    /// Anything else: null, a logical.
    Other,
}

type Date = f64;

fn utc(y: f64, m: f64, d: f64) -> Date {
    date_utc(y, m, d).unwrap_or(f64::NAN)
}

/// `getUTCFullYear`, `getUTCMonth`, `getUTCDate`: NaN for an Invalid Date.
fn ymd(d: Date) -> (f64, f64, f64) {
    if d.is_nan() {
        return (f64::NAN, f64::NAN, f64::NAN);
    }
    let p = parts_of_ms(d);
    (p.year as f64, f64::from(p.month - 1), f64::from(p.day))
}

fn utc_date(d: Date) -> f64 {
    ymd(d).2
}

fn utc_month(d: Date) -> f64 {
    ymd(d).1
}

/// A serial as epoch milliseconds, NaN past a JS Date's range.
/// A serial's day, its time dropped, as Excel truncates a settlement or maturity date.
fn day_of_serial(serial: f64) -> Date {
    crate::date_serial::time_clip((serial.floor() - 25569.0) * MS_PER_DAY).unwrap_or(f64::NAN)
}

fn serial_of_day(d: Date) -> f64 {
    d / MS_PER_DAY + 25569.0
}

pub fn coup_add_months(d: Date, months: f64) -> Date {
    let (y, m0, day) = ymd(d);
    let m = m0 + months;
    let last = utc_date(utc(y, m + 1.0, 0.0));
    utc(y, m, nan_min(day, last))
}

fn is_month_end(d: Date) -> bool {
    let (y, m, day) = ymd(d);
    utc_date(utc(y, m, day + 1.0)) == 1.0
}

pub fn coupon_date(anchor: Date, months: f64) -> Date {
    if !is_month_end(anchor) {
        return coup_add_months(anchor, months);
    }
    let (y, m, _) = ymd(anchor);
    utc(y, m + months + 1.0, 0.0)
}

/// A count of coupons back from `maturity` that still lands after `after`, near the first that doesn't: walking from
/// there instead of from 0 keeps a maturity centuries out from costing a walk over every coupon in between.
fn coupons_back_start(after: Date, maturity: Date, step: f64) -> f64 {
    const MS_PER_MONTH: f64 = MS_PER_DAY * 365.2425 / 12.0;
    let guess = ((maturity - after) / MS_PER_MONTH / step).floor() - 2.0;
    let mut k = if guess.is_finite() { nan_max(0.0, guess) } else { 0.0 };
    while k > 0.0 && coupon_date(maturity, -k * step) <= after {
        k -= 1.0;
    }
    k
}

pub fn coup_dates(settle: Date, maturity: Date, freq: f64) -> (Date, Date) {
    let step = 12.0 / freq;
    let mut k = coupons_back_start(settle, maturity, step);
    while coupon_date(maturity, -k * step) > settle {
        k += 1.0;
    }
    (coupon_date(maturity, -k * step), coupon_date(maturity, -(k - 1.0) * step))
}

pub fn actual_days(d1: Date, d2: Date) -> f64 {
    round_half_up((d2 - d1) / 86_400_000.0)
}

pub fn basis_days(basis: f64) -> f64 {
    if basis == 3.0 {
        365.0
    } else if basis == 1.0 {
        365.25
    } else {
        360.0
    }
}

fn use30(basis: f64) -> bool {
    basis == 0.0 || basis == 4.0
}

/// Days from `a` to `b` under a basis: 30/360 US on basis 0, 30E/360 (European) on basis 4, actual days otherwise.
fn day_count(basis: f64, a: Date, b: Date) -> f64 {
    if basis == 4.0 {
        days360_eu(a, b)
    } else if basis == 0.0 {
        days360_us(a, b, false)
    } else {
        actual_days(a, b)
    }
}

/// `{ e, dsc, dsbs }`: the period's length is its actual days only on basis 1, as Excel's COUPDAYS; on 30/360 the
/// days to the next coupon count the whole period both ends adjusted, less the days already run.
pub fn coup_period_days(prev: Date, next: Date, settle: Date, freq: f64, basis: f64) -> (f64, f64, f64) {
    let e = match basis as u8 {
        1 => actual_days(prev, next),
        3 => 365.0 / freq,
        _ => 360.0 / freq,
    };
    if basis == 4.0 {
        // 30E/360 counts the days to the next coupon directly, as the reference does: never a period less days run, which
        // a month-end coupon can push below zero.
        return (e, days360_eu(settle, next), days360_eu(prev, settle));
    }
    if use30(basis) {
        let dsbs = day_count(basis, prev, settle);
        let whole = days360_us(prev, next, true);
        return (e, whole - dsbs, dsbs);
    }
    (e, actual_days(settle, next), actual_days(prev, settle))
}

fn valid_freq(f: f64) -> bool {
    f == 1.0 || f == 2.0 || f == 4.0
}

fn domain(op: &str, need: &str) -> SolError {
    sol_error(ErrorCode::Domain, format!("{} needs {need}", op.to_uppercase()))
}

fn trunc_freq(freq: f64) -> Option<f64> {
    (freq >= 1.0).then(|| freq.trunc()).filter(|f| valid_freq(*f))
}

fn trunc_basis(basis: f64) -> Option<f64> {
    Some(basis.trunc() + 0.0).filter(|b| (0.0..=4.0).contains(b))
}

/// Excel's `#NUM!` checks as a `#DOMAIN!`; a left-out frequency or basis goes unchecked.
fn args_error(
    op: &str,
    settle_serial: f64,
    maturity_serial: f64,
    freq: Option<f64>,
    basis: Option<f64>,
) -> Option<SolError> {
    if freq.is_some_and(|f| trunc_freq(f).is_none()) {
        return Some(domain(op, "a frequency of 1, 2 or 4"));
    }
    if basis.is_some_and(|b| trunc_basis(b).is_none()) {
        return Some(domain(op, "a basis from 0 to 4"));
    }
    if !(settle_serial < maturity_serial) {
        return Some(domain(op, "the settlement date before the maturity date"));
    }
    None
}

pub fn solve_yield(price_at: impl Fn(f64) -> f64, target: f64, coupon_rate: f64, min_yld: f64) -> Option<f64> {
    let low_lim = min_yld + 1e-12;
    let valid_residual = |y: f64| -> Option<f64> {
        if !y.is_finite() || y <= min_yld {
            return None;
        }
        let p = price_at(y);
        let err = (p - target).abs();
        (p.is_finite() && err <= 1e-7 * target.abs().max(1.0)).then_some(y)
    };
    let mut yld = (if coupon_rate > 0.0 { coupon_rate } else { 0.05 }).max(low_lim + 1e-6);
    for _ in 0..100 {
        if !yld.is_finite() || yld <= min_yld || yld > 1e6 {
            break;
        }
        let p = price_at(yld);
        let h = 1e-7 * (1.0 + yld.abs());
        let dp = (price_at(yld + h) - p) / h;
        if !p.is_finite() || !dp.is_finite() || dp.abs() < 1e-15 {
            break;
        }
        let delta = (p - target) / dp;
        let next = yld - delta;
        if !next.is_finite() || next <= min_yld || next > 1e6 {
            break;
        }
        yld = next;
        if delta.abs() < 1e-11 * (1.0 + yld.abs())
            && let Some(ok) = valid_residual(yld)
        {
            return Some(ok);
        }
    }
    // Newton wandered or left domain: bracket along monotonically decreasing price(y) and bisect.
    let mut pts = Vec::new();
    for &step in &[1e-10, 1e-7, 1e-4, 1e-2, 0.1, 0.25, 0.5] {
        pts.push(min_yld + step);
    }
    for &p in &[0.0, 0.02, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0, 5.0, 10.0, 25.0, 100.0, 1e3, 1e5, 1e6] {
        if p > min_yld {
            pts.push(p);
        }
    }
    pts.sort_by(|a, b| a.total_cmp(b));
    let mut bracket: Option<(f64, f64)> = None;
    for w in pts.windows(2) {
        let (fa, fb) = (price_at(w[0]) - target, price_at(w[1]) - target);
        if fa == 0.0 {
            return valid_residual(w[0]);
        }
        if fb == 0.0 {
            return valid_residual(w[1]);
        }
        if fa.is_finite() && fb.is_finite() && fa.signum() != fb.signum() {
            bracket = Some((w[0], w[1]));
            break;
        }
    }
    let (mut lo, mut hi) = bracket?;
    let mut flo = price_at(lo) - target;
    for _ in 0..100 {
        let mid = 0.5 * (lo + hi);
        let fmid = price_at(mid) - target;
        if !fmid.is_finite() {
            return None;
        }
        if fmid == 0.0 || (hi - lo) <= 1e-12 * (1.0 + mid.abs()) {
            return valid_residual(mid);
        }
        if flo.signum() == fmid.signum() {
            lo = mid;
            flo = fmid;
        } else {
            hi = mid;
        }
    }
    valid_residual(0.5 * (lo + hi))
}

pub fn bond_coupon_count(next: Date, maturity: Date, freq: f64) -> f64 {
    let step = 12.0 / freq;
    let mut n = coupons_back_start(next - 1.0, maturity, step);
    while coupon_date(maturity, -n * step) >= next {
        n += 1.0;
    }
    n
}

/// The days a basis counts from `a` to `b` for a bond's accrual: 30/360 (US) on 0, 30E/360 on 4, actual otherwise.
fn bond_days(basis: f64, a: Date, b: Date) -> f64 {
    match basis as u8 {
        0 => days360_us(a, b, false),
        4 => days360_eu(a, b),
        _ => actual_days(a, b),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn bond_price(
    settle: Date,
    maturity: Date,
    coupon_rate: f64,
    yld: f64,
    redemption: f64,
    freq: f64,
    basis: f64,
) -> f64 {
    let (prev, next) = coup_dates(settle, maturity, freq);
    let e = match basis as u8 {
        1 => actual_days(prev, next),
        3 => 365.0 / freq,
        _ => 360.0 / freq,
    };
    let a = bond_days(basis, prev, settle);
    let dsc = e - a;
    let n = bond_coupon_count(next, maturity, freq);
    let c = coupon_rate / freq * 100.0;
    let y = yld / freq;
    if n == 1.0 {
        return (redemption + c) / (1.0 + (dsc / e) * y) - c * a / e;
    }
    let mut dirty = redemption / libm::pow(1.0 + y, n - 1.0 + dsc / e);
    let mut k = 1.0;
    while k <= n {
        dirty += c / libm::pow(1.0 + y, k - 1.0 + dsc / e);
        k += 1.0;
    }
    dirty - c * a / e
}

#[allow(clippy::too_many_arguments)]
pub fn bond_yield(
    settle: Date,
    maturity: Date,
    coupon_rate: f64,
    pr: f64,
    redemption: f64,
    freq: f64,
    basis: f64,
) -> Option<f64> {
    let (prev, next) = coup_dates(settle, maturity, freq);
    let n = bond_coupon_count(next, maturity, freq);
    let min_yld = if n == 1.0 {
        let e = match basis as u8 {
            1 => actual_days(prev, next),
            3 => 365.0 / freq,
            _ => 360.0 / freq,
        };
        let dsc = e - bond_days(basis, prev, settle);
        if dsc > 0.0 {
            -freq * (e / dsc)
        } else {
            -freq
        }
    } else {
        -freq
    };
    solve_yield(|y| bond_price(settle, maturity, coupon_rate, y, redemption, freq, basis), pr, coupon_rate, min_yld)
}

// The odd-coupon prices walk Excel's coupon schedule a period at a time, each step from the last (so a 30th steps to
// 28 February and stays on the 28th), and count days by basis. Ported from ExcelFinancialFunctions (Apache 2.0,
// fsprojects/ExcelFinancialFunctions `oddbonds.fs`, `daycountbasis.fs`), every case checked against Excel's answers
// in fixtures/functions/ODD*.json.

/// `d` moved by `months`, on its month's last day when `month_end`.
fn step_month(d: Date, months: f64, month_end: bool) -> Date {
    to_month_end(coup_add_months(d, months), month_end)
}

/// The coupons around `settle` stepping back from `maturity`: (previous, next).
fn walked_coupons(settle: Date, maturity: Date, freq: f64) -> (Date, Date) {
    let (step, month_end) = (12.0 / freq, is_month_end(maturity));
    let (mut front, mut trail) = (maturity, settle);
    while front > settle {
        trail = front;
        front = step_month(front, -step, month_end);
    }
    (front, trail)
}

/// Excel's COUPNUM on the walked schedule: the months from the previous coupon to maturity, in periods.
fn walked_coupon_count(settle: Date, maturity: Date, freq: f64) -> f64 {
    let (prev, _) = walked_coupons(settle, maturity, freq);
    let ((py, pm, _), (my, mm, _)) = (ymd(prev), ymd(maturity));
    ((my - py) * 12.0 + (mm - pm)) * freq / 12.0
}

fn walked_period_days(settle: Date, maturity: Date, freq: f64, basis: f64) -> f64 {
    match basis as u8 {
        1 => {
            let (prev, next) = walked_coupons(settle, maturity, freq);
            actual_days(prev, next)
        }
        3 => 365.0 / freq,
        _ => 360.0 / freq,
    }
}

fn days_not_negative(basis: f64, a: Date, b: Date) -> f64 {
    nan_max(0.0, bond_days(basis, a, b))
}

/// 30/360 on basis 0 counts an odd last period with both ends adjusted.
fn period_days_not_negative(basis: f64, a: Date, b: Date) -> f64 {
    if basis == 0.0 {
        nan_max(0.0, days360_us(a, b, true))
    } else {
        days_not_negative(basis, a, b)
    }
}

/// The whole quasi-coupon periods from `settle` to `first_coupon` (ODDFPRICE's Nq).
fn quasi_coupons_to(first_coupon: Date, settle: Date, step: f64) -> f64 {
    let (fy, fm, fd) = ymd(first_coupon);
    let days_in = utc_date(utc(fy, fm + 1.0, 0.0));
    let month_end = if !is_month_end(first_coupon) && fm != 1.0 && fd > 28.0 && fd < days_in {
        is_month_end(settle)
    } else {
        is_month_end(first_coupon)
    };
    let start = to_month_end(settle, month_end);
    let mut count = if settle < start { 1.0 } else { 0.0 };
    let mut front = step_month(start, step, month_end);
    while front < first_coupon {
        front = step_month(front, step, month_end);
        count += 1.0;
    }
    count
}

#[allow(clippy::too_many_arguments)]
pub fn oddf_price(
    settle: Date,
    maturity: Date,
    issue: Date,
    first_coupon: Date,
    rate: f64,
    yld: f64,
    redemption: f64,
    freq: f64,
    basis: f64,
) -> f64 {
    let step = 12.0 / freq;
    let e = walked_period_days(settle, first_coupon, freq, basis);
    let coupon = 100.0 * rate / freq;
    let x = yld / freq + 1.0;
    let dfc = days_not_negative(basis, issue, first_coupon);
    if dfc < e {
        let n = walked_coupon_count(settle, maturity, freq);
        let dsc = days_not_negative(basis, settle, first_coupon);
        let a = days_not_negative(basis, issue, settle);
        let y = dsc / e;
        let mut price = redemption / libm::pow(x, n - 1.0 + y) + coupon * dfc / e / libm::pow(x, y);
        let mut k = 2.0;
        while k <= n {
            price += coupon / libm::pow(x, k - 1.0 + y);
            k += 1.0;
        }
        return price - a / e * coupon;
    }
    let nc = walked_coupon_count(issue, first_coupon, freq);
    let (mut late, mut dcnl, mut anl) = (first_coupon, 0.0, 0.0);
    let mut index = nc.trunc();
    while index >= 1.0 {
        let early = coup_add_months(late, -step);
        let nl = if basis == 1.0 { days_not_negative(basis, early, late) } else { e };
        let dci = if index > 1.0 { nl } else { days_not_negative(basis, issue, late) };
        let a = days_not_negative(basis, nan_max(issue, early), nan_min(settle, late));
        late = early;
        dcnl += dci / nl;
        anl += a / nl;
        index -= 1.0;
    }
    let dsc = if basis == 2.0 || basis == 3.0 {
        days_not_negative(basis, settle, walked_coupons(settle, first_coupon, freq).1)
    } else {
        e - bond_days(basis, walked_coupons(settle, first_coupon, freq).0, settle)
    };
    let nq = quasi_coupons_to(first_coupon, settle, step);
    let n = walked_coupon_count(first_coupon, maturity, freq);
    let y = dsc / e;
    let mut price = redemption / libm::pow(x, y + nq + n) + coupon * dcnl / libm::pow(x, nq + y);
    let mut k = 1.0;
    while k <= n {
        price += coupon / libm::pow(x, k + nq + y);
        k += 1.0;
    }
    price - coupon * anl
}

/// ODDLPRICE with `price` (`v` the yield), ODDLYIELD without (`v` the price): the odd last period summed over its
/// quasi-coupon periods.
#[allow(clippy::too_many_arguments)]
pub fn oddl_value(
    price: bool,
    settle: Date,
    maturity: Date,
    last_interest: Date,
    rate: f64,
    v: f64,
    redemption: f64,
    freq: f64,
    basis: f64,
) -> f64 {
    let step = 12.0 / freq;
    let nc = walked_coupon_count(last_interest, maturity, freq);
    let (mut early, mut dcnl, mut anl, mut dscnl) = (last_interest, 0.0, 0.0, 0.0);
    let mut index = 1.0;
    while index <= nc {
        let late = coup_add_months(early, step);
        let nl = period_days_not_negative(basis, early, late);
        let dci = if index < nc.trunc() { nl } else { period_days_not_negative(basis, early, maturity) };
        let a = if late < settle {
            dci
        } else if early < settle {
            days_not_negative(basis, early, settle)
        } else {
            0.0
        };
        let dsc = days_not_negative(basis, nan_max(settle, early), nan_min(maturity, late));
        early = late;
        dcnl += dci / nl;
        anl += a / nl;
        dscnl += dsc / nl;
        index += 1.0;
    }
    let x = 100.0 * rate / freq;
    let whole = dcnl * x + redemption;
    if price {
        whole / (dscnl * v / freq + 1.0) - anl * x
    } else {
        let paid = anl * x + v;
        (whole - paid) / paid * (freq / dscnl)
    }
}

/// With `no_switch` the depreciation stays declining-balance to the end, as Excel's VDB no_switch; otherwise it
/// switches to straight-line once that is larger.
pub fn vdb_book_value(cost: f64, salvage: f64, life: f64, period_end: f64, factor: f64, no_switch: bool) -> f64 {
    let mut book = cost;
    let n = nan_min(period_end.floor(), life);
    let frac = period_end - period_end.floor();
    let mut p = 0.0;
    while p < n && book > salvage {
        let rem_life = life - p;
        if rem_life <= 0.0 {
            break;
        }
        let ddb = (book * factor) / life;
        let sl = (book - salvage) / rem_life;
        let mut depr = if no_switch { ddb } else { nan_max(ddb, sl) };
        depr = nan_min(depr, nan_max(0.0, book - salvage));
        book -= depr;
        p += 1.0;
    }
    if frac > 0.0 && book > salvage {
        let rem_life = life - n;
        if rem_life > 0.0 {
            let ddb = (book * factor) / life;
            let sl = (book - salvage) / rem_life;
            let mut depr = (if no_switch { ddb } else { nan_max(ddb, sl) }) * frac;
            depr = nan_min(depr, nan_max(0.0, book - salvage));
            book -= depr;
        }
    }
    book
}

pub fn vdb(cost: f64, salvage: f64, life: f64, start: f64, end: f64, factor: f64, no_switch: bool) -> Fin {
    if !(cost >= 0.0 && salvage >= 0.0 && life > 0.0 && factor > 0.0) {
        return Fin::Err(domain("vdb", "a cost and salvage of 0 or more, and a life and factor above 0"));
    }
    if !(start >= 0.0 && end >= start && end <= life) {
        return Fin::Err(domain("vdb", "0 \u{2264} start \u{2264} end \u{2264} life"));
    }
    if end > MAX_PERIODS {
        return Fin::Err(domain("vdb", "an end period of at most 1,000,000"));
    }
    let result = nan_max(
        0.0,
        vdb_book_value(cost, salvage, life, start, factor, no_switch)
            - vdb_book_value(cost, salvage, life, end, factor, no_switch),
    );
    if result.is_finite() {
        Fin::Num(result)
    } else {
        Fin::Null
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum CouponOp {
    Coupdaybs,
    Coupdays,
    Coupdaysnc,
    Coupncd,
    Couppcd,
    Coupnum,
}

impl CouponOp {
    fn name(self) -> &'static str {
        match self {
            CouponOp::Coupdaybs => "coupdaybs",
            CouponOp::Coupdays => "coupdays",
            CouponOp::Coupdaysnc => "coupdaysnc",
            CouponOp::Coupncd => "coupncd",
            CouponOp::Couppcd => "couppcd",
            CouponOp::Coupnum => "coupnum",
        }
    }
}

pub fn coupon_value(op: CouponOp, settle_serial: f64, maturity_serial: f64, freq: f64, basis: f64) -> Fin {
    // Every argument truncates before it's checked, as Excel's do: a frequency of 1.5 is annual.
    if !settle_serial.is_finite() || !maturity_serial.is_finite() {
        return Fin::Null;
    }
    if let Some(e) = args_error(op.name(), settle_serial, maturity_serial, Some(freq), Some(basis)) {
        return Fin::Err(e);
    }
    let (f, b) = (freq.trunc(), basis.trunc());
    let settle = day_of_serial(settle_serial);
    let maturity = day_of_serial(maturity_serial);
    let (prev, next) = coup_dates(settle, maturity, f);
    let (e, dsc, dsbs) = coup_period_days(prev, next, settle, f, b);
    Fin::Num(match op {
        CouponOp::Coupdaybs => dsbs,
        CouponOp::Coupdays => e,
        CouponOp::Coupdaysnc => dsc,
        CouponOp::Coupncd => serial_of_day(next),
        CouponOp::Couppcd => serial_of_day(prev),
        CouponOp::Coupnum => bond_coupon_count(next, maturity, f),
    })
}

fn accrual_error(
    op: &str,
    issue_serial: f64,
    settle_serial: f64,
    rate: f64,
    par: f64,
    freq: Option<f64>,
    basis: f64,
) -> Option<SolError> {
    if freq.is_some_and(|f| trunc_freq(f).is_none()) {
        return Some(domain(op, "a frequency of 1, 2 or 4"));
    }
    if trunc_basis(basis).is_none() {
        return Some(domain(op, "a basis from 0 to 4"));
    }
    if !(issue_serial < settle_serial) {
        return Some(domain(op, "the issue date before the settlement date"));
    }
    if rate <= 0.0 || par <= 0.0 {
        return Some(domain(op, "a rate and par above 0"));
    }
    None
}

/// The last day of `d`'s month when `month_end`, else `d` itself.
fn to_month_end(d: Date, month_end: bool) -> Date {
    if !month_end {
        return d;
    }
    let (y, m, _) = ymd(d);
    utc(y, m + 1.0, 0.0)
}

fn last_of_feb(d: Date) -> bool {
    utc_month(d) == 1.0 && is_month_end(d)
}

/// 30/360 days between two dates, the US (NASD) rule; `both` also moves an end date on the last of February, as
/// Excel does for a whole coupon period.
fn days360_us(a: Date, b: Date, both: bool) -> f64 {
    let ((y1, m1, mut d1), (y2, m2, mut d2)) = (ymd(a), ymd(b));
    if last_of_feb(b) && (last_of_feb(a) || both) {
        d2 = 30.0;
    }
    if d2 == 31.0 && (d1 >= 30.0 || both) {
        d2 = 30.0;
    }
    if d1 == 31.0 || last_of_feb(a) {
        d1 = 30.0;
    }
    (y2 - y1) * 360.0 + (m2 - m1) * 30.0 + (d2 - d1)
}

/// 30E/360 days between two dates (basis 4).
fn days360_eu(a: Date, b: Date) -> f64 {
    let ((y1, m1, d1), (y2, m2, d2)) = (ymd(a), ymd(b));
    (y2 - y1) * 360.0 + (m2 - m1) * 30.0 + (nan_min(d2, 30.0) - nan_min(d1, 30.0))
}

/// The days a basis counts from `a` to `b`: actual days on bases 1 to 3, 30/360 on 0 and 4.
fn accrual_days(basis: f64, a: Date, b: Date) -> f64 {
    match basis as u8 {
        0 => days360_us(a, b, false),
        4 => days360_eu(a, b),
        _ => actual_days(a, b),
    }
}

/// ACCRINT, Excel's algorithm: interest accrues coupon period by coupon period on the schedule `first_interest`
/// anchors, each period's share its days over its length. From issue (`from_issue`, Excel's `calc_method` TRUE) a
/// settlement past the first coupon counts every whole period since issue; otherwise it accrues from the first coupon,
/// negative before it. The period walk and the day counts follow ExcelFinancialFunctions (Apache 2.0,
/// fsprojects/ExcelFinancialFunctions `bonds.fs`), corrected where Excel's answers disagree: past the first coupon the
/// last part period is over the first period's length. With no first coupon (the card), coupons fall a period apart
/// from issue.
#[allow(clippy::too_many_arguments)]
pub fn accrint(
    issue_serial: f64,
    first_serial: Option<f64>,
    settle_serial: f64,
    rate: f64,
    par: f64,
    frequency: f64,
    basis: f64,
    from_issue: bool,
) -> Fin {
    if !issue_serial.is_finite() || first_serial.is_some_and(|f| !f.is_finite()) || !settle_serial.is_finite() {
        return Fin::Null;
    }
    if let Some(e) = accrual_error("accrint", issue_serial, settle_serial, rate, par, Some(frequency), basis) {
        return Fin::Err(e);
    }
    let freq = frequency.trunc();
    let b = basis.trunc();
    let (issue, settle) = (day_of_serial(issue_serial), day_of_serial(settle_serial));
    let step = 12.0 / freq;
    let first = first_serial.map_or_else(|| coupon_date(issue, step), day_of_serial);
    let month_end = is_month_end(first);
    let shift = |d: Date, months: f64| to_month_end(coup_add_months(d, months), month_end);
    let first_start = shift(first, -step);
    let period_days = match b as u8 {
        1 => actual_days(first_start, first),
        3 => 365.0 / freq,
        _ => 360.0 / freq,
    };
    let mut pcd = first_start;
    if settle > first && from_issue {
        let mut k = 0.0;
        while shift(first, (k + 1.0) * step) < settle {
            k += 1.0;
        }
        pcd = shift(first, k * step);
    }
    let mut total = accrual_days(b, nan_max(issue, pcd), settle) / period_days;
    // The whole and part periods from `pcd` back to issue.
    let (mut front, mut walked) = (pcd, 0);
    while front > issue && walked < 1_000_000 {
        let next = front;
        front = shift(front, -step);
        walked += 1;
        total += if issue <= front {
            if from_issue {
                1.0
            } else {
                0.0
            }
        } else {
            let start = nan_max(issue, front);
            let (days, len) = match b as u8 {
                0 => (days360_us(start, next, issue <= front), days360_us(front, next, true)),
                1 => (actual_days(start, next), actual_days(front, next)),
                2 => (actual_days(start, next), days360_us(front, next, false)),
                3 => (actual_days(start, next), 365.0 / freq),
                _ => (days360_eu(start, next), days360_eu(front, next)),
            };
            days / len
        };
    }
    if front > issue {
        return Fin::Err(domain("accrint", "issue and settlement within 1,000,000 periods"));
    }
    Fin::Num(par * rate / freq * total)
}

pub fn accrint_m(issue_serial: f64, settle_serial: f64, rate: f64, par: f64, basis: f64) -> Fin {
    if !issue_serial.is_finite() || !settle_serial.is_finite() {
        return Fin::Null;
    }
    if let Some(e) = accrual_error("accrintm", issue_serial, settle_serial, rate, par, None, basis) {
        return Fin::Err(e);
    }
    let b = basis.trunc();
    let (issue, settle) = (day_of_serial(issue_serial), day_of_serial(settle_serial));
    let a = day_count(b, issue, settle);
    let d = if b == 3.0 {
        365.0
    } else if b == 1.0 {
        crate::date_ops::actual_year_days(issue_serial, settle_serial)
    } else {
        360.0
    };
    Fin::Num(par * rate * a / d)
}

#[derive(Clone, Copy, PartialEq)]
pub enum TBillOp {
    Tbilleq,
    Tbillprice,
    Tbillyield,
}

pub fn tbill(op: TBillOp, settle_serial: f64, maturity_serial: f64, x: f64) -> Fin {
    if !settle_serial.is_finite() || !maturity_serial.is_finite() {
        return Fin::Null;
    }
    let name = match op {
        TBillOp::Tbilleq => "tbilleq",
        TBillOp::Tbillprice => "tbillprice",
        TBillOp::Tbillyield => "tbillyield",
    };
    if let Some(e) = args_error(name, settle_serial, maturity_serial, None, None) {
        return Fin::Err(e);
    }
    if x <= 0.0 {
        return Fin::Err(domain(
            name,
            if op == TBillOp::Tbillyield { "a price above 0" } else { "a discount above 0" },
        ));
    }
    let (y, m, d) = ymd(day_of_serial(settle_serial));
    let last_day = utc_date(utc(y + 1.0, m + 1.0, 0.0));
    let year_on = serial_of_day(utc(y + 1.0, m, nan_min(d, last_day)));
    if maturity_serial > year_on {
        return Fin::Err(domain(name, "the maturity date within one year of settlement"));
    }
    let dsm = round_half_up(maturity_serial - settle_serial);
    Fin::Num(match op {
        TBillOp::Tbillprice => 100.0 * (1.0 - x * dsm / 360.0),
        TBillOp::Tbillyield => ((100.0 - x) / x) * (360.0 / dsm),
        TBillOp::Tbilleq => {
            if dsm <= 182.0 {
                (365.0 * x) / (360.0 - x * dsm)
            } else {
                let t = dsm / 365.0;
                let price = 1.0 - x * dsm / 360.0;
                (-t + (t * t - (2.0 * t - 1.0) * (1.0 - 1.0 / price)).sqrt()) / (t - 0.5)
            }
        }
    })
}

#[derive(Clone, Copy, PartialEq)]
pub enum SecurityDiscOp {
    Disc,
    Intrate,
    Received,
}

pub fn security_disc(op: SecurityDiscOp, settle_serial: f64, maturity_serial: f64, a: f64, b: f64, basis: f64) -> Fin {
    if !settle_serial.is_finite() || !maturity_serial.is_finite() {
        return Fin::Null;
    }
    let (name, positive) = match op {
        SecurityDiscOp::Disc => ("disc", "a price and redemption above 0"),
        SecurityDiscOp::Intrate => ("intrate", "an investment and redemption above 0"),
        SecurityDiscOp::Received => ("received", "an investment and discount above 0"),
    };
    if let Some(e) = args_error(name, settle_serial, maturity_serial, None, Some(basis)) {
        return Fin::Err(e);
    }
    let basis_code = basis.trunc();
    if !(a > 0.0 && b > 0.0) {
        return Fin::Err(domain(name, positive));
    }
    let settle = day_of_serial(settle_serial);
    let dsm = day_count(basis_code, settle, day_of_serial(maturity_serial));
    let bd = if basis_code == 1.0 {
        crate::date_ops::actual_year_days(settle_serial, maturity_serial)
    } else {
        basis_days(basis_code)
    };
    match op {
        SecurityDiscOp::Disc => Fin::Num(((b - a) / b) * (bd / dsm)),
        SecurityDiscOp::Intrate => Fin::Num(((b - a) / a) * (bd / dsm)),
        SecurityDiscOp::Received => {
            let denom = 1.0 - b * dsm / bd;
            if denom <= 0.0 {
                Fin::Err(domain(name, "a discount below 100% over the term"))
            } else {
                Fin::Num(a / denom)
            }
        }
    }
}

/// PRICEDISC with `pricedisc`, YIELDDISC otherwise.
pub fn price_disc(
    pricedisc: bool,
    settle_serial: f64,
    maturity_serial: f64,
    rate_or_price: f64,
    redemption: f64,
    basis: f64,
) -> Fin {
    if !settle_serial.is_finite() || !maturity_serial.is_finite() {
        return Fin::Null;
    }
    let name = if pricedisc { "pricedisc" } else { "yielddisc" };
    if let Some(e) = args_error(name, settle_serial, maturity_serial, None, Some(basis)) {
        return Fin::Err(e);
    }
    let b = basis.trunc();
    if !(rate_or_price > 0.0 && redemption > 0.0) {
        return Fin::Err(domain(
            name,
            if pricedisc { "a discount and redemption above 0" } else { "a price and redemption above 0" },
        ));
    }
    let (settle, maturity) = (day_of_serial(settle_serial), day_of_serial(maturity_serial));
    let dsm = day_count(b, settle, maturity);
    let bb = if b == 3.0 {
        365.0
    } else if b == 1.0 {
        crate::date_ops::actual_year_days(settle_serial, maturity_serial)
    } else {
        360.0
    };
    Fin::Num(if pricedisc {
        redemption * (1.0 - rate_or_price * dsm / bb)
    } else {
        (redemption - rate_or_price) / rate_or_price * bb / dsm
    })
}

/// PRICEMAT with `pricemat`, YIELDMAT otherwise.
pub fn price_mat(
    pricemat: bool,
    settle_serial: f64,
    maturity_serial: f64,
    issue_serial: f64,
    rate: f64,
    yld_or_price: f64,
    basis: f64,
) -> Fin {
    if ![settle_serial, maturity_serial, issue_serial].iter().all(|x| x.is_finite()) {
        return Fin::Null;
    }
    let name = if pricemat { "pricemat" } else { "yieldmat" };
    if let Some(e) = args_error(name, settle_serial, maturity_serial, None, Some(basis)) {
        return Fin::Err(e);
    }
    let b = basis.trunc();
    if rate < 0.0 {
        return Fin::Err(domain(name, "a rate of 0 or more"));
    }
    if if pricemat { yld_or_price < 0.0 } else { yld_or_price <= 0.0 } {
        return Fin::Err(domain(name, if pricemat { "a yield of 0 or more" } else { "a price above 0" }));
    }
    let settle = day_of_serial(settle_serial);
    let maturity = day_of_serial(maturity_serial);
    let issue = day_of_serial(issue_serial);
    let dim = day_count(b, issue, maturity);
    let dsm = day_count(b, settle, maturity);
    let a = day_count(b, issue, settle);
    let bb = if b == 3.0 {
        365.0
    } else if b == 1.0 {
        actual_days(issue, coup_add_months(issue, 12.0))
    } else {
        360.0
    };
    let total_interest = 100.0 * (1.0 + dim / bb * rate);
    let accrued = a / bb * rate * 100.0;
    Fin::Num(if pricemat {
        total_interest / (1.0 + dsm / bb * yld_or_price) - accrued
    } else {
        (total_interest / (yld_or_price + accrued) - 1.0) * bb / dsm
    })
}

/// DURATION, or MDURATION with `modified`.
pub fn duration_value(
    modified: bool,
    settle_serial: f64,
    maturity_serial: f64,
    coupon: f64,
    yld: f64,
    freq: f64,
    basis: f64,
) -> Fin {
    if !settle_serial.is_finite() || !maturity_serial.is_finite() {
        return Fin::Null;
    }
    let name = if modified { "mduration" } else { "duration" };
    if let Some(e) = args_error(name, settle_serial, maturity_serial, Some(freq), Some(basis)) {
        return Fin::Err(e);
    }
    let (f, b) = (freq.trunc(), basis.trunc());
    if coupon < 0.0 || yld < 0.0 {
        return Fin::Err(domain(name, "a coupon and yield of 0 or more"));
    }
    let (settle, maturity) = (day_of_serial(settle_serial), day_of_serial(maturity_serial));
    let (prev, next) = coup_dates(settle, maturity, f);
    // Excel's DSC here is the period less the days run (COUPDAYS - COUPDAYBS), not COUPDAYSNC.
    let (pe, _, dsbs) = coup_period_days(prev, next, settle, f, b);
    let dsc = (pe - dsbs) / pe;
    let n = bond_coupon_count(next, maturity, f);
    let c = coupon / f * 100.0;
    let y = yld / f;
    let (mut price, mut dur_num) = (0.0, 0.0);
    let mut k = 1.0;
    while k <= n {
        let t = k - 1.0 + dsc;
        let cf = if k == n { c + 100.0 } else { c };
        let pv = cf / libm::pow(1.0 + y, t);
        price += pv;
        dur_num += t * pv;
        k += 1.0;
    }
    let dur_years = dur_num / price / f;
    Fin::Num(if modified { dur_years / (1.0 + y) } else { dur_years })
}

fn price_args_error(op: &str, is_price: bool, rate: f64, yld_or_price: f64, redemption: f64) -> Option<SolError> {
    if rate < 0.0 {
        return Some(domain(op, "a coupon rate of 0 or more"));
    }
    if if is_price { yld_or_price < 0.0 } else { yld_or_price <= 0.0 } {
        return Some(domain(op, if is_price { "a yield of 0 or more" } else { "a price above 0" }));
    }
    if redemption <= 0.0 {
        return Some(domain(op, "a redemption above 0"));
    }
    None
}

/// PRICE with `price`, YIELD otherwise.
#[allow(clippy::too_many_arguments)]
pub fn bond_price_yield(
    price: bool,
    settle_serial: f64,
    maturity_serial: f64,
    rate: f64,
    yld_or_price: f64,
    redemption: f64,
    freq: f64,
    basis: f64,
) -> Fin {
    let (f, b) = (freq.trunc(), basis.trunc());
    if !settle_serial.is_finite() || !maturity_serial.is_finite() {
        return Fin::Null;
    }
    let name = if price { "price" } else { "yield" };
    if let Some(e) = args_error(name, settle_serial, maturity_serial, Some(f), Some(b))
        .or_else(|| price_args_error(name, price, rate, yld_or_price, redemption))
    {
        return Fin::Err(e);
    }
    let (settle, maturity) = (day_of_serial(settle_serial), day_of_serial(maturity_serial));
    let r = if price {
        Fin::Num(bond_price(settle, maturity, rate, yld_or_price, redemption, f, b))
    } else {
        match bond_yield(settle, maturity, rate, yld_or_price, redemption, f, b) {
            Some(y) => Fin::Num(y),
            None => return Fin::Err(sol_error(ErrorCode::Conv, "YIELD couldn't converge to a yield for this price")),
        }
    };
    match r {
        Fin::Num(n) if n.is_finite() => Fin::Num(n),
        Fin::Num(n) if n.is_nan() => Fin::Null,
        Fin::Num(_) => Fin::Err(sol_error(ErrorCode::Overflow, "Numeric result overflowed")),
        other => other,
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum OddCouponOp {
    Oddfprice,
    Oddfyield,
    Oddlprice,
    Oddlyield,
}

#[allow(clippy::too_many_arguments)]
pub fn odd_coupon(
    op: OddCouponOp,
    settle_serial: f64,
    maturity_serial: f64,
    issue_serial: f64,
    fl_serial: f64,
    rate: f64,
    yld_or_price: f64,
    redemption: f64,
    freq: f64,
    basis: f64,
) -> Fin {
    let name = match op {
        OddCouponOp::Oddfprice => "oddfprice",
        OddCouponOp::Oddfyield => "oddfyield",
        OddCouponOp::Oddlprice => "oddlprice",
        OddCouponOp::Oddlyield => "oddlyield",
    };
    if ![settle_serial, maturity_serial, fl_serial].iter().all(|x| x.is_finite()) {
        return Fin::Null;
    }
    let Some(f) = trunc_freq(freq) else {
        return Fin::Err(domain(name, "a frequency of 1, 2 or 4"));
    };
    let Some(b) = trunc_basis(basis) else {
        return Fin::Err(domain(name, "a basis from 0 to 4"));
    };
    let settle = day_of_serial(settle_serial);
    let maturity = day_of_serial(maturity_serial);
    let fl = day_of_serial(fl_serial);
    let is_first = matches!(op, OddCouponOp::Oddfprice | OddCouponOp::Oddfyield);
    let issue_at = if issue_serial.is_finite() { issue_serial } else { settle_serial };
    let ordered = if is_first {
        maturity_serial > fl_serial && fl_serial > settle_serial && settle_serial >= issue_at
    } else {
        maturity_serial > settle_serial && settle_serial > fl_serial
    };
    if !ordered {
        return Fin::Err(domain(
            name,
            if is_first {
                "maturity after the first coupon, the first coupon after settlement, and settlement on or after issue"
            } else {
                "maturity after settlement, and settlement after the last interest date"
            },
        ));
    }
    let is_price = matches!(op, OddCouponOp::Oddfprice | OddCouponOp::Oddlprice);
    if let Some(e) = price_args_error(name, is_price, rate, yld_or_price, redemption) {
        return Fin::Err(e);
    }
    let issue = if is_first { day_of_serial(issue_at) } else { settle };
    let price_at = |y: f64| {
        if is_first {
            oddf_price(settle, maturity, issue, fl, rate, y, redemption, f, b)
        } else {
            oddl_value(true, settle, maturity, fl, rate, y, redemption, f, b)
        }
    };
    let r = match op {
        OddCouponOp::Oddlyield => oddl_value(false, settle, maturity, fl, rate, yld_or_price, redemption, f, b),
        _ if is_price => price_at(yld_or_price),
        _ => match solve_yield(price_at, yld_or_price, rate, -f) {
            Some(y) => y,
            None => {
                return Fin::Err(sol_error(ErrorCode::Conv, "ODDFYIELD couldn't converge to a yield for this price"))
            }
        },
    };
    if r.is_finite() {
        Fin::Num(r)
    } else {
        Fin::Null
    }
}

// ─── Cash-flow prep + the IRR / XIRR solver ──────────────────────────────────

pub fn fv_schedule(pv: f64, rates: &[f64]) -> f64 {
    rates.iter().fold(pv, |fv, r| fv * (1.0 + r))
}

/// The first error, then `#VALUE!` for text, else each cell as a number (a blank or a logical as 0).
pub fn cash_prep(raw: &[Cell]) -> Result<Vec<f64>, SolError> {
    if let Some(Cell::Err(e)) = raw.iter().find(|v| matches!(v, Cell::Err(_))) {
        return Err(e.clone());
    }
    if raw.iter().any(|v| matches!(v, Cell::Text)) {
        return Err(sol_error(ErrorCode::Value, "Cash flows must be numbers, not text"));
    }
    Ok(raw.iter().map(|v| if let Cell::Num(n) = v { *n } else { 0.0 }).collect())
}

const RATE_FLOOR: f64 = -0.9999;

fn newton_discount_rate(values: &[f64], exponents: &[f64]) -> Option<f64> {
    let mut r = 0.1;
    for _ in 0..100 {
        let (mut f, mut df) = (0.0, 0.0);
        for k in 0..values.len() {
            let e = exponents[k];
            let disc = libm::pow(1.0 + r, e);
            f += values[k] / disc;
            df -= (values[k] * e) / (disc * (1.0 + r));
        }
        if df.abs() < 1e-15 {
            return None;
        }
        let raw = r - f / df;
        let next = nan_max(RATE_FLOOR, raw);
        if next == raw && (next - r).abs() < 1e-12 * (1.0 + r.abs()) {
            return next.is_finite().then_some(next);
        }
        r = next;
    }
    None
}

fn npv_at_rate(values: &[f64], exponents: &[f64], r: f64) -> f64 {
    let mut f = 0.0;
    let base = 1.0 + r;
    for k in 0..values.len() {
        f += values[k] / libm::pow(base, exponents[k]);
    }
    f
}

fn bracket_discount_rate(values: &[f64], exponents: &[f64]) -> Option<f64> {
    let (log_lo, log_hi) = (log(1.0 + RATE_FLOOR), log(1e7 + 1.0));
    const STEPS: f64 = 2000.0;
    let mut prev_r = RATE_FLOOR;
    let mut prev_f = npv_at_rate(values, exponents, prev_r);
    let mut i = 1.0;
    while i <= STEPS {
        let r = exp(log_lo + (log_hi - log_lo) * (i / STEPS)) - 1.0;
        let f = npv_at_rate(values, exponents, r);
        if prev_f.is_finite() && f.is_finite() && prev_f != 0.0 && (prev_f < 0.0) != (f < 0.0) {
            let (mut a, mut b, mut fa) = (prev_r, r, prev_f);
            for _ in 0..200 {
                let m = (a + b) / 2.0;
                let fm = npv_at_rate(values, exponents, m);
                if fm == 0.0 || (b - a) < 1e-13 * (1.0 + m.abs()) {
                    return Some(m);
                }
                if (fa < 0.0) == (fm < 0.0) {
                    a = m;
                    fa = fm;
                } else {
                    b = m;
                }
            }
            return Some((a + b) / 2.0);
        }
        prev_r = r;
        prev_f = f;
        i += 1.0;
    }
    None
}

pub fn solve_discount_rate(values: &[f64], exponents: &[f64]) -> Option<f64> {
    newton_discount_rate(values, exponents).or_else(|| bracket_discount_rate(values, exponents))
}

fn date_before_first() -> SolError {
    sol_error(ErrorCode::Domain, "A cash-flow date comes before the first date")
}

/// `before_first`: a date among the first `n` compares (JS `<`) below the first one.
pub fn xnpv(rate: f64, values: &[f64], dates: &[f64], before_first: bool) -> Fin {
    let n = values.len().min(dates.len());
    if n == 0 {
        return Fin::Null;
    }
    let d0 = dates[0];
    if before_first {
        return Fin::Err(date_before_first());
    }
    if !(rate > -1.0) {
        return Fin::Err(domain("xnpv", "a discount rate above -100%"));
    }
    let mut sum = 0.0;
    for i in 0..n {
        sum += values[i] / libm::pow(1.0 + rate, (dates[i] - d0) / 365.0);
    }
    if sum.is_finite() {
        Fin::Num(sum)
    } else {
        Fin::Err(sol_error(ErrorCode::Overflow, "Numeric result overflowed"))
    }
}

pub fn xirr(values: &[f64], dates: &[f64], before_first: bool) -> Fin {
    let n = values.len().min(dates.len());
    if n < 2 {
        return Fin::Null;
    }
    let d0 = dates[0];
    if before_first {
        return Fin::Err(date_before_first());
    }
    let exps: Vec<f64> = dates[..n].iter().map(|d| (d - d0) / 365.0).collect();
    match solve_discount_rate(&values[..n], &exps) {
        Some(r) => Fin::Num(r),
        None => Fin::Err(sol_error(
            ErrorCode::Conv,
            "XIRR couldn't converge. The dated cash flows may have no internal rate of return, for example they never change sign.",
        )),
    }
}

pub fn mirr(cashflows: &[f64], finrate: f64, reinrate: f64) -> Fin {
    let n = cashflows.len() as f64;
    let (mut pv_neg, mut fv_pos) = (0.0, 0.0);
    for (idx, &cf) in cashflows.iter().enumerate() {
        let i = idx as f64;
        if cf < 0.0 {
            if idx > 0 && finrate == -1.0 {
                return Fin::Err(sol_error(
                    ErrorCode::DivZero,
                    "MIRR divides by zero when the finance rate is -100% with a later outflow",
                ));
            }
            pv_neg += cf / libm::pow(1.0 + finrate, i);
        } else {
            fv_pos += cf * libm::pow(1.0 + reinrate, n - 1.0 - i);
        }
    }
    // Nothing invested has no return rate; nothing returned is the whole investment lost, -1, as Excel's MIRR answers.
    if pv_neg == 0.0 {
        return Fin::Err(sol_error(ErrorCode::DivZero, "MIRR needs a negative (investment) cash flow"));
    }
    let ratio = -fv_pos / pv_neg;
    if ratio < 0.0 {
        return Fin::Err(domain("mirr", "cash flows whose compounded total stays non-negative"));
    }
    let r = libm::pow(ratio, 1.0 / (n - 1.0)) - 1.0;
    if r.is_finite() {
        Fin::Num(r)
    } else {
        Fin::Err(sol_error(ErrorCode::Overflow, "MIRR overflowed: the cash flows or rates are extreme"))
    }
}

// ─── Return-series math, the ops that answer one value ───────────────────────

#[derive(Clone, Copy, PartialEq)]
pub enum ReturnsOp {
    Maxdrawdown,
    Cagr,
    Volatility,
    Sharpe,
    Sortino,
}

fn finite(v: &Cell) -> Option<f64> {
    match v {
        Cell::Num(n) if n.is_finite() => Some(*n),
        _ => None,
    }
}

/// `drawdowns`, stopping at its first error.
fn drawdowns(prices: &[Cell]) -> Result<Vec<Option<f64>>, SolError> {
    let mut peak = f64::NEG_INFINITY;
    let mut out = Vec::with_capacity(prices.len());
    for p in prices {
        if let Cell::Err(e) = p {
            return Err(e.clone());
        }
        out.push(finite(p).map(|p| {
            peak = nan_max(peak, p);
            if peak > 0.0 {
                p / peak - 1.0
            } else {
                0.0
            }
        }));
    }
    Ok(out)
}

pub fn max_drawdown(prices: &[Cell]) -> Fin {
    let ds = match drawdowns(prices) {
        Ok(ds) => ds,
        Err(e) => return Fin::Err(e),
    };
    let mut worst: Option<f64> = None;
    for d in ds.into_iter().flatten() {
        if worst.is_none_or(|w| d < w) {
            worst = Some(d);
        }
    }
    worst.map_or(Fin::Null, Fin::Num)
}

pub fn cagr(prices: &[Cell], periods_per_year: f64) -> Fin {
    let mut idx: Vec<usize> = Vec::new();
    for (i, v) in prices.iter().enumerate() {
        if let Cell::Err(e) = v {
            return Fin::Err(e.clone());
        }
        if finite(v).is_some() {
            idx.push(i);
        }
    }
    if idx.len() < 2 {
        return Fin::Null;
    }
    let (i0, i1) = (idx[0], idx[idx.len() - 1]);
    let (first, last) = (finite(&prices[i0]).unwrap_or(f64::NAN), finite(&prices[i1]).unwrap_or(f64::NAN));
    let elapsed = (i1 - i0) as f64;
    if first <= 0.0 || last <= 0.0 {
        return Fin::Err(sol_error(ErrorCode::Domain, "CAGR needs positive prices"));
    }
    Fin::Num(libm::pow(last / first, periods_per_year / elapsed) - 1.0)
}

/// `{ mean, sd, downside }` of the excess returns, None under two.
fn excess_stats(returns: &[Cell], rf: f64) -> Result<Option<(f64, f64, f64)>, SolError> {
    let mut xs: Vec<f64> = Vec::new();
    for r in returns {
        if let Cell::Err(e) = r {
            return Err(e.clone());
        }
        if let Some(x) = finite(r) {
            xs.push(x - rf);
        }
    }
    if xs.len() < 2 {
        return Ok(None);
    }
    let n = xs.len() as f64;
    let mean = xs.iter().fold(0.0, |a, b| a + b) / n;
    let sd = (xs.iter().fold(0.0, |a, b| a + libm::pow(b - mean, 2.0)) / (n - 1.0)).sqrt();
    let downside = (xs.iter().fold(0.0, |a, &b| a + libm::pow(nan_min(b, 0.0), 2.0)) / n).sqrt();
    Ok(Some((mean, sd, downside)))
}

pub fn returns_op(op: ReturnsOp, series: &[Cell], rf: f64, periods_per_year: f64) -> Fin {
    let stats = || match excess_stats(series, if op == ReturnsOp::Volatility { 0.0 } else { rf }) {
        Ok(Some(s)) => Ok(s),
        Ok(None) => Err(Fin::Null),
        Err(e) => Err(Fin::Err(e)),
    };
    match op {
        ReturnsOp::Maxdrawdown => max_drawdown(series),
        ReturnsOp::Cagr => cagr(series, periods_per_year),
        ReturnsOp::Volatility => match stats() {
            Ok((_, sd, _)) => Fin::Num(sd * periods_per_year.sqrt()),
            Err(f) => f,
        },
        ReturnsOp::Sharpe => match stats() {
            Ok((_, 0.0, _)) => Fin::Err(sol_error(ErrorCode::DivZero, "Sharpe: the returns have no spread")),
            Ok((mean, sd, _)) => Fin::Num((mean / sd) * periods_per_year.sqrt()),
            Err(f) => f,
        },
        ReturnsOp::Sortino => match stats() {
            Ok((_, _, 0.0)) => Fin::Err(sol_error(ErrorCode::DivZero, "Sortino: no return fell below the target")),
            Ok((mean, _, d)) => Fin::Num((mean / d) * periods_per_year.sqrt()),
            Err(f) => f,
        },
    }
}

/// CUMIPMT (`cumipmt`) and CUMPRINC: the interest or principal paid over periods start…end of a level-payment loan.
pub fn cumulative_payment(cumipmt: bool, rate: f64, nper: f64, pv: f64, start_raw: f64, end_raw: f64, ty: f64) -> Fin {
    // Excel starts at the first whole period on or after start and stops at the last on or before end: 5.1 to 5 is
    // no period at all.
    let start = start_raw.ceil();
    let end = end_raw.trunc();
    if !(rate > 0.0 && nper > 0.0 && pv > 0.0 && start >= 1.0 && end >= start && end <= nper) {
        return Fin::Err(sol_error(
            ErrorCode::Domain,
            "Rate, periods and PV must be above 0, and the range must run from period 1 or later to the loan's last period at most",
        ));
    }
    // Each period is a step of the loop below, and past 2^53 a step no longer moves.
    if end - start >= MAX_PERIODS || end > 9_007_199_254_740_991.0 {
        return Fin::Err(sol_error(
            ErrorCode::Domain,
            format!("{} sums at most 1,000,000 periods", if cumipmt { "CUMIPMT" } else { "CUMPRINC" }),
        ));
    }
    let ln_growth = libm::log1p(rate);
    let pmt = pv * rate / ((1.0 + rate * ty) * libm::expm1(-nper * ln_growth));
    if !pmt.is_finite() {
        return Fin::Err(sol_error(ErrorCode::Overflow, "Numeric result overflowed"));
    }
    // Period p's principal is the payment discounted from the loan's end, pmt v^m with v = 1/(1 + rate) and m the
    // periods left, n - p + 1, and its interest the rest, pmt (1 - v^m); written with log1p and expm1 neither cancels,
    // early in the loan (nearly all interest) or late (nearly all principal), so CUMPRINC(0.7, 36, 8000, 2, 10, 1) keeps
    // the digits Excel's does. Paid at each period's start (type 1), the first payment is all principal.
    let mut sum = 0.0;
    let mut per = start;
    while per <= end {
        let (principal, interest) = if ty != 0.0 && per == 1.0 {
            (pmt, 0.0)
        } else {
            let m = nper - per + 1.0;
            (pmt * libm::exp(-m * ln_growth), pmt * -libm::expm1(-m * ln_growth))
        };
        sum += if cumipmt { interest } else { principal };
        per += 1.0;
    }
    if sum.is_finite() {
        Fin::Num(sum)
    } else {
        Fin::Err(sol_error(ErrorCode::Overflow, "Numeric result overflowed"))
    }
}

/// The most periods VDB steps through and CUMIPMT / CUMPRINC sum: each is a step of a loop.
pub const MAX_PERIODS: f64 = 1e6;
