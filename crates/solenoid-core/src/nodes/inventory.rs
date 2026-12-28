//! [[C130]] rustCore. The Inventory pack (`tree/specs/computation/inventory-pack.md`): a demand history replayed period by
//! period against an ordering rule, the lowest reorder point that holds a target, and the stock formulas' cards.

use super::formula::{function_value, read_in_declared_unit};
use super::frames::{frame_v, num_column};
use super::measure::{meet, Measure};
use super::scalar::{read_role, Role};
use super::{err, list, Answer, Call, Cv};
use crate::error_value::ErrorCode;
use crate::excel_functions::V;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    Some(match kind {
        "InventorySimulatorNode" => simulator(c),
        "ReorderPointNode" => reorder_point(c),
        "OrderQuantityNode" => order_quantity(c),
        "OneTimeOrderNode" => one_time_order(c),
        _ => return None,
    })
}

/// The most periods a run takes, and the most levels one pass of the search tries.
const MAX_PERIODS: usize = 20_000;
const SCAN: f64 = 500.0;
/// Room for a sum of decimals: a level counts as reached, and an order as filled, within this share of the demand.
const EPS: f64 = 1e-9;

struct Rule<'a> {
    demand: &'a [f64],
    /// Each order's lead time in turn, the list starting over when it runs out.
    leads: &'a [usize],
    /// The order quantity; 0 where `max` is given, which leaves it unread.
    amount: f64,
    /// An order fills the stock back to its max, where otherwise it is whole order quantities.
    up_to: bool,
    /// The level a refill fills to; `None` is one order quantity above the reorder point.
    max: Option<f64>,
    /// Demand past the stock is lost, where otherwise it waits for a delivery.
    lost: bool,
    review: usize,
    start: Option<f64>,
}

#[derive(Default)]
struct Run {
    received: Vec<f64>,
    ordered: Vec<f64>,
    short: Vec<f64>,
    /// At the period's end; below zero is owed to customers.
    stock: Vec<f64>,
    on_order: Vec<f64>,
}

struct Tally {
    /// The share of demand met from stock in its own period; `None` with no demand.
    filled: Option<f64>,
    /// The share of runs between deliveries that never ran short.
    cycles: f64,
    average: f64,
    held: f64,
    orders: f64,
    short: f64,
}

impl Rule<'_> {
    fn full(&self, point: f64) -> f64 {
        self.max.unwrap_or(point + self.amount)
    }

    fn opening(&self, point: f64) -> f64 {
        self.start.unwrap_or(self.full(point))
    }

    /// Each period in the order a stockroom sees it: deliveries arrive, stock is reviewed and an order goes out, demand
    /// comes in. An order placed in period t with lead time L is on the shelf before period t + L's demand, so it
    /// covers L periods of demand, as the textbook reorder point has it.
    fn play(&self, point: f64, mut days: Option<&mut Run>) -> Tally {
        let n = self.demand.len();
        let mut due = vec![0.0; n];
        let total: f64 = self.demand.iter().sum();
        let tiny = EPS * (total / n as f64 + self.max.unwrap_or(self.amount));
        let mut net = self.opening(point);
        let (mut on_order, mut orders, mut placed) = (0.0, 0.0, 0usize);
        let (mut held, mut short_units) = (0.0, 0.0);
        let (mut cycles, mut good, mut clean) = (0usize, 0usize, true);
        for t in 0..n {
            let mut received = due[t];
            if received > 0.0 && t > 0 {
                cycles += 1;
                good += usize::from(clean);
                clean = true;
            }
            net += received;
            on_order -= received;
            let mut ordered = 0.0;
            let position = net + on_order;
            if t % self.review == 0 && position <= point + tiny {
                ordered = if self.up_to {
                    (self.full(point) - position).max(0.0)
                } else {
                    // As many order quantities as bring the position back above the reorder point.
                    self.amount * (((point - position) / self.amount + EPS).floor() + 1.0).max(1.0)
                };
                if ordered <= tiny {
                    ordered = 0.0;
                }
            }
            if ordered > 0.0 {
                orders += 1.0;
                let lead = self.leads[placed % self.leads.len()];
                placed += 1;
                if lead == 0 {
                    net += ordered;
                    received += ordered;
                } else {
                    on_order += ordered;
                    if let Some(slot) = due.get_mut(t + lead) {
                        *slot += ordered;
                    }
                }
            }
            let want = self.demand[t];
            let short = (want - net.max(0.0)).max(0.0);
            let short = if short <= tiny { 0.0 } else { short };
            clean &= short == 0.0;
            net -= if self.lost { want - short } else { want };
            if net.abs() <= tiny {
                net = 0.0;
            }
            held += net.max(0.0);
            short_units += short;
            if let Some(d) = days.as_deref_mut() {
                d.received.push(received);
                d.ordered.push(ordered);
                d.short.push(short);
                d.stock.push(net);
                d.on_order.push(if on_order.abs() <= tiny { 0.0 } else { on_order });
            }
        }
        cycles += 1;
        good += usize::from(clean);
        Tally {
            filled: (total > 0.0).then(|| 1.0 - short_units / total),
            cycles: good as f64 / cycles as f64,
            average: held / n as f64,
            held,
            orders,
            short: short_units,
        }
    }

    /// The most demand any stretch the stock must cover holds: with a reorder point here nothing runs short.
    fn ceiling(&self) -> f64 {
        let window = (self.leads.iter().max().unwrap_or(&0) + self.review).clamp(1, self.demand.len());
        let mut sum: f64 = self.demand[..window].iter().sum();
        let mut most = sum;
        for t in window..self.demand.len() {
            sum += self.demand[t] - self.demand[t - window];
            most = most.max(sum);
        }
        self.max.map_or(most, |max| most.min(max))
    }

    /// The lowest reorder point from which every higher one tried meets the target too. A replay's score can dip as the
    /// level climbs, so the scan comes down from the ceiling and stops at the first level that misses, never at a
    /// lower one that happens to pass.
    fn find(&self, meets: &dyn Fn(&Tally) -> bool) -> Result<f64, Tally> {
        let whole = |x: f64| x == x.trunc();
        let units = self.demand.iter().all(|&d| whole(d))
            && [Some(self.amount), self.max, self.start].into_iter().flatten().all(whole);
        let top = if units { self.ceiling().ceil() } else { self.ceiling() };
        let at_top = self.play(top, None);
        if !meets(&at_top) {
            return Err(at_top);
        }
        let mut step = top / SCAN;
        if units {
            step = step.ceil().max(1.0);
        }
        let mut best = top;
        while step > 0.0 {
            let mut missed = false;
            while best > 0.0 {
                let next = (best - step).max(0.0);
                if !meets(&self.play(next, None)) {
                    missed = true;
                    break;
                }
                best = next;
            }
            if !missed || (units && step <= 1.0) || step <= top * 1e-6 {
                break;
            }
            step = if units { (step / 20.0).ceil().max(1.0) } else { step / 20.0 };
        }
        // A fraction rounded up to six figures, which the scan showed to hold.
        if !units && best > 0.0 {
            let unit = libm::pow(10.0, libm::log10(best).floor() - 5.0);
            let round = (best / unit).ceil() * unit;
            if round <= top && meets(&self.play(round, None)) {
                best = round;
            }
        }
        Ok(best)
    }
}

const OUTS: [(&str, &str); 6] = [
    ("days", "cachedResult"),
    ("reorder", "cachedPoint"),
    ("filled", "cachedFilled"),
    ("cycles", "cachedCycles"),
    ("average", "cachedAverage"),
    ("cost", "cachedCost"),
];

fn simulator(c: &mut Call) -> Answer {
    let mut got = match replay(c) {
        Ok(Some(all)) => all,
        Ok(None) => std::array::from_fn(|_| Cv::NULL),
        Err(e) => std::array::from_fn(|_| Cv::V(e.clone())),
    };
    let drawn = matches!(got[0], Cv::Frame(_));
    if !drawn {
        for f in ["plotStock", "plotShort", "plotPoint"] {
            c.show(f, V::Null);
        }
    }
    Ok(OUTS
        .iter()
        .zip(got.iter_mut())
        .map(|((key, field), v)| {
            let v = std::mem::replace(v, Cv::NULL);
            c.show(field, v.clone());
            (key.to_string(), v)
        })
        .collect())
}

/// A number and its unit, blank as `None`.
fn quantity(c: &Call, key: &str) -> Result<Option<(f64, Measure)>, V> {
    measured(c, key, c.read(key))
}

/// A setting's number and unit, `None` when it is left out and has no default.
pub(super) fn setting(c: &Call, key: &str, blank: V) -> Result<Option<(f64, Measure)>, V> {
    measured(c, key, read_role(c, key, &Role::Setting(blank)))
}

fn measured(c: &Call, key: &str, v: V) -> Result<Option<(f64, Measure)>, V> {
    if matches!(v, V::Null | V::Undef) {
        return Ok(None);
    }
    if v.is_sol_error() {
        return Err(v);
    }
    match Measure::of_value(&v).filter(|(n, _)| n.is_finite() && !matches!(v, V::Date(_))) {
        Some(q) => Ok(Some(q)),
        None => Err(err(ErrorCode::Value, format!("\"{}\" takes a number", c.label(key)))),
    }
}

/// The sales period the card counts its times in. A month is a twelfth of a 365.25-day year.
pub(super) struct Period {
    name: String,
    seconds: f64,
}

impl Period {
    pub fn day() -> Period {
        Period { name: "day".into(), seconds: 86_400.0 }
    }

    fn of(c: &Call) -> Period {
        let name = c.field_str("salesPer", "day").to_string();
        let days = match name.as_str() {
            "week" => 7.0,
            "month" => 365.25 / 12.0,
            _ => 1.0,
        };
        Period { name, seconds: days * 86_400.0 }
    }

    /// A time as a count of periods: a plain number is one already, and a time with a unit converts.
    pub fn count(&self, n: f64, m: &Measure, label: &str) -> Result<f64, V> {
        if m.plain() {
            return Ok(n);
        }
        if !m.same(&Measure::named("day")) {
            return Err(err(ErrorCode::Unit, format!("\"{label}\" takes a time, such as 7 day, not {}", m.name())));
        }
        // A whole count stays whole past the division's last digit.
        let count = n / self.seconds;
        Ok(if (count - count.round()).abs() < EPS { count.round() } else { count })
    }
}

fn items(v: V) -> Result<Vec<V>, V> {
    let items = match v {
        V::List(l) => l.as_ref().clone(),
        V::Null | V::Undef => Vec::new(),
        v => vec![v],
    };
    match items.iter().find(|v| v.is_sol_error()) {
        Some(e) => Err(e.clone()),
        None => Ok(items),
    }
}

fn replay(c: &mut Call) -> Result<Option<[Cv; 6]>, V> {
    // Demand, in the one unit every quantity on the card shares.
    let mut unit = Measure::none();
    let mut raw = Vec::new();
    for (i, v) in items(c.read("demand"))?.iter().enumerate() {
        let read = Measure::of_value(v).filter(|(n, _)| n.is_finite() && !matches!(v, V::Date(_) | V::Bool(_)));
        let Some((n, m)) = read else {
            let why =
                if matches!(v, V::Null | V::Undef) { "is blank. Use 0 if nobody wanted any" } else { "isn't a number" };
            return Err(err(ErrorCode::Value, format!("Number {} in \"{}\" {why}", i + 1, c.label("demand"))));
        };
        if n < 0.0 {
            return Err(err(ErrorCode::Domain, format!("Number {} in \"{}\" is below 0", i + 1, c.label("demand"))));
        }
        unit = meet(&unit, &m, &c.label("demand"))?;
        raw.push((n, m));
    }
    let leads = items(c.read("lead"))?;
    let up_to = c.field_str("mode", "fixed") == "upto";
    let max = if up_to { setting(c, "max", V::Undef)? } else { None };
    // A max says how much to order by itself, so the order quantity goes unread.
    let amount = if max.is_some() { None } else { quantity(c, "amount")? };
    if raw.is_empty() || leads.is_empty() || (max.is_none() && amount.is_none()) {
        return Ok(None);
    }
    if raw.len() > MAX_PERIODS {
        return Err(err(ErrorCode::Domain, format!("\"{}\" takes at most {MAX_PERIODS} numbers", c.label("demand"))));
    }
    let period = Period::of(c);
    let mut waits = Vec::with_capacity(leads.len());
    for v in &leads {
        let label = c.label("lead");
        let Some((n, m)) = Measure::of_value(v).filter(|_| matches!(v, V::Num(_) | V::Unit(_))) else {
            return Err(err(ErrorCode::Value, format!("\"{label}\" takes numbers")));
        };
        let n = period.count(n, &m, &label)?;
        if !(0.0..=MAX_PERIODS as f64).contains(&n) {
            return Err(err(ErrorCode::Domain, format!("\"{label}\" takes numbers of 0 or more")));
        }
        // Part of a period: on the shelf when the next one opens.
        waits.push(n.ceil() as usize);
    }
    let point = setting(c, "point", V::Undef)?;
    let start = setting(c, "start", V::Undef)?;
    for (key, q) in [("amount", &amount), ("max", &max), ("point", &point), ("start", &start)] {
        if let Some((_, m)) = q {
            unit = meet(&unit, m, &c.label(key))?;
        }
    }
    // Every quantity as the shared unit shows it, a plain number already in it.
    let shown = |n: f64, m: &Measure| if m.plain() { n } else { unit.shown(n) };
    let demand: Vec<f64> = raw.iter().map(|(n, m)| shown(*n, m)).collect();
    let amount = amount.map(|(n, m)| shown(n, &m));
    let max = max.map(|(n, m)| shown(n, &m));
    let point = point.map(|(n, m)| shown(n, &m));
    let start = start.map(|(n, m)| shown(n, &m));
    for (key, v) in [("amount", amount), ("max", max)] {
        if v.is_some_and(|v| v <= 0.0) {
            return Err(err(ErrorCode::Domain, format!("\"{}\" takes a number above 0", c.label(key))));
        }
    }
    for (key, v) in [("point", point), ("start", start)] {
        if v.is_some_and(|v| v < 0.0) {
            return Err(err(ErrorCode::Domain, format!("\"{}\" takes a number of 0 or more", c.label(key))));
        }
    }
    if let (Some(p), Some(m)) = (point, max)
        && p > m
    {
        return Err(err(ErrorCode::Domain, format!("\"{}\" can't be above \"{}\"", c.label("point"), c.label("max"))));
    }
    let review = match setting(c, "review", V::Num(1.0))? {
        Some((n, m)) => period.count(n, &m, &c.label("review"))?,
        None => 1.0,
    };
    if review <= 0.0 || review != review.trunc() {
        let code = if review <= 0.0 { ErrorCode::Domain } else { ErrorCode::Value };
        return Err(err(code, format!("\"{}\" takes a whole number, 1 or more", c.label("review"))));
    }
    let rule = Rule {
        demand: &demand,
        leads: &waits,
        amount: amount.unwrap_or(0.0),
        up_to,
        max,
        lost: c.field_str("how", "wait") == "lost",
        review: (review as usize).min(demand.len()),
        start,
    };

    let level = match point {
        Some(p) => p,
        None => {
            let target = match setting(c, "target", V::Num(0.95))? {
                Some((n, m)) if m.plain() => n,
                Some((_, m)) => {
                    let why = format!("\"{}\" takes a fraction, such as 0.95, not {}", c.label("target"), m.name());
                    return Err(err(ErrorCode::Unit, why));
                }
                None => 0.95,
            };
            if !(target > 0.0 && target <= 1.0) {
                return Err(err(
                    ErrorCode::Domain,
                    format!("\"{}\" takes a fraction up to 1, such as 0.95 for 95%", c.label("target")),
                ));
            }
            let by_cycle = c.field_str("goal", "filled") == "cycles";
            let score = move |t: &Tally| if by_cycle { t.cycles } else { t.filled.unwrap_or(1.0) };
            rule.find(&|t| score(t) >= target - EPS).map_err(|t| {
                let lift = match (start.is_some(), max.is_some()) {
                    (true, _) => "Raise \"Starting stock\"",
                    (false, true) => "Raise \"Max stock\"",
                    (false, false) => "A shorter lead time would help",
                };
                let reach = (score(&t) * 1000.0).floor() / 10.0;
                err(
                    ErrorCode::Solve,
                    format!("No reorder point reaches your target. The best one gets to {reach}%. {lift}"),
                )
            })?
        }
    };

    // Costs: per order, per unit held each period, per unit short; a cost a unit may be plain money or money per
    // demand's unit.
    let mut money = Measure::none();
    let mut costs = [0.0; 3];
    let mut priced = false;
    for (i, key) in ["order_cost", "holding", "shortage"].into_iter().enumerate() {
        let Some((n, m)) = quantity(c, key)? else { continue };
        if n < 0.0 {
            return Err(err(ErrorCode::Domain, format!("\"{}\" takes a number of 0 or more", c.label(key))));
        }
        priced |= c.wired(key).is_some_and(|w| !w.is_empty()) || n != 0.0;
        let each = i > 0 && !unit.plain() && !m.plain() && m.dim.keys().any(|k| unit.dim.contains_key(k));
        if each {
            // $/kg in base SI times one of the shown unit is money.
            let one = unit.base(1.0);
            let paid = Measure::none().per(&unit.per(&m));
            money = meet(&money, &paid, &c.label(key))?;
            costs[i] = n * one;
        } else {
            money = meet(&money, &m, &c.label(key))?;
            costs[i] = n;
        }
    }

    let mut days = Run::default();
    let t = rule.play(level, Some(&mut days));
    let nums = |xs: &[f64]| list(xs.iter().map(|&x| V::Num(x)).collect());
    c.show("plotStock", nums(&days.stock));
    c.show("plotShort", nums(&days.short));
    c.show("plotPoint", V::Num(level));
    let column = |name: &str, xs: &[f64]| unit.column(name, xs.iter().map(|&x| Some(unit.base(x))));
    let table = frame_v(vec![
        num_column(
            match period.name.as_str() {
                "week" => "Week",
                "month" => "Month",
                _ => "Day",
            },
            (1..=demand.len()).map(|i| V::Num(i as f64)).collect(),
        ),
        column("Units Received", &days.received),
        column("Units Ordered", &days.ordered),
        column("Demand", &demand),
        column("Shortage", &days.short),
        column("Stock Left", &days.stock),
        column("Stock on the Way", &days.on_order),
    ]);
    let cost = costs[0] * t.orders + costs[1] * t.held + costs[2] * t.short;
    let value = |x: f64| Cv::from(unit.value(unit.base(x)));
    Ok(Some([
        table,
        value(level),
        Cv::from(t.filled.map_or(V::Null, V::Num)),
        Cv::from(V::Num(t.cycles)),
        value(t.average),
        if priced { Cv::from(money.value(cost)) } else { Cv::NULL },
    ]))
}

/// Reorder Point: `REORDERPOINT` and `SAFETYSTOCK` over the same inputs. A lead time with a unit reads in days.
fn reorder_point(c: &mut Call) -> Answer {
    let args = [
        ("average_demand", c.read("average_demand")),
        ("demand_stdev", c.read("demand_stdev")),
        ("lead_time", read_in_declared_unit(&c.read("lead_time"), "day")),
        ("in_stock_rate", read_role(c, "in_stock_rate", &Role::Setting(V::Num(0.95)))),
        (
            "lead_time_stdev",
            read_in_declared_unit(&read_role(c, "lead_time_stdev", &Role::Setting(V::Num(0.0))), "day"),
        ),
        ("demand_distribution", V::Str(c.field_str("demandDistribution", "normal").into())),
    ];
    let (reorder, safety) = (function_value("REORDERPOINT", &args), function_value("SAFETYSTOCK", &args));
    c.show("cachedReorder", reorder.clone());
    c.show("cachedSafety", safety.clone());
    Ok(vec![("reorder".into(), Cv::from(reorder)), ("safety".into(), Cv::from(safety))])
}

fn order_quantity(c: &mut Call) -> Answer {
    let v = function_value("ORDERQUANTITY", &["demand", "order_cost", "storage_cost"].map(|k| (k, c.read(k))));
    c.show("cachedResult", v.clone());
    Ok(vec![("result".into(), Cv::from(v))])
}

fn one_time_order(c: &mut Call) -> Answer {
    let mut args = ["expected_demand", "demand_stdev", "price", "cost", "leftover_value"].map(|k| (k, c.read(k)));
    args[4].1 = read_role(c, "leftover_value", &Role::Setting(V::Num(0.0)));
    let v = function_value("ONETIMEORDER", &args);
    c.show("cachedResult", v.clone());
    Ok(vec![("result".into(), Cv::from(v))])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule<'a>(demand: &'a [f64], leads: &'a [usize], amount: f64) -> Rule<'a> {
        Rule { demand, leads, amount, up_to: false, max: None, lost: false, review: 1, start: None }
    }

    /// Demand 10 a day, lead time 3, 40 at a time, reorder at 30: the order placed on the morning the shelf holds 30
    /// lands just as it empties.
    #[test]
    fn a_steady_item_lands_each_order_as_the_shelf_empties() {
        let mut days = Run::default();
        let t = rule(&[10.0; 12], &[3], 40.0).play(30.0, Some(&mut days));
        // Opens at 70; the order leaves in period 5 with 30 on hand, lands in period 8.
        assert_eq!(days.stock, [60.0, 50.0, 40.0, 30.0, 20.0, 10.0, 0.0, 30.0, 20.0, 10.0, 0.0, 30.0]);
        assert_eq!(days.ordered, [0.0, 0.0, 0.0, 0.0, 40.0, 0.0, 0.0, 0.0, 40.0, 0.0, 0.0, 0.0]);
        assert_eq!(days.received, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 40.0, 0.0, 0.0, 0.0, 40.0]);
        assert_eq!(days.on_order[4..8], [40.0, 40.0, 40.0, 0.0]);
        assert_eq!((t.filled, t.cycles, t.orders, t.short), (Some(1.0), 1.0, 2.0, 0.0));
        assert_eq!(t.held, days.stock.iter().sum::<f64>());
    }

    #[test]
    fn the_search_finds_the_lowest_level_that_never_runs_short() {
        for lost in [false, true] {
            let r = Rule { lost, ..rule(&[10.0; 40], &[3], 40.0) };
            let point = r.find(&|t| t.filled.unwrap() >= 1.0).ok().unwrap();
            assert_eq!(point, 30.0, "three days of demand, as the textbook has it for a steady item");
            assert!(r.play(29.0, None).filled.unwrap() < 1.0);
        }
    }

    /// The books balance in every period: stock moves by what came in and went out, and what was short is owed
    /// (waiting) or gone (lost).
    #[test]
    fn stock_moves_by_what_came_in_and_went_out() {
        let mut rng = crate::planners::mulberry32(7);
        for lost in [false, true] {
            for up_to in [false, true] {
                for review in [1, 5] {
                    let demand: Vec<f64> = Vec::from_fn(200, |_| (rng() * 20.0).floor());
                    let r = Rule { up_to, max: up_to.then_some(90.0), lost, review, ..rule(&demand, &[2, 6, 0], 90.0) };
                    let mut d = Run::default();
                    let t = r.play(35.0, Some(&mut d));
                    let mut stock = r.opening(35.0);
                    let mut coming = 0.0;
                    for i in 0..demand.len() {
                        let gone = if lost { demand[i] - d.short[i] } else { demand[i] };
                        assert_eq!(d.stock[i], stock + d.received[i] - gone);
                        coming += d.ordered[i] - d.received[i];
                        assert_eq!(d.on_order[i], coming);
                        assert!(!lost || d.stock[i] >= 0.0);
                        assert!(d.ordered[i] == 0.0 || i % review == 0);
                        stock = d.stock[i];
                    }
                    let short: f64 = d.short.iter().sum();
                    assert_eq!(t.short, short);
                    assert_eq!(t.filled, Some(1.0 - short / demand.iter().sum::<f64>()));
                }
            }
        }
    }

    /// Every level at and above the found one meets the target, and the one below doesn't.
    #[test]
    fn the_found_level_holds_from_there_up() {
        let mut rng = crate::planners::mulberry32(3);
        let ways = [(false, None), (true, None), (true, Some(400.0))];
        for ((up_to, max), review) in ways.into_iter().flat_map(|w| [(w, 1), (w, 7)]) {
            let demand: Vec<f64> = Vec::from_fn(365, |_| (rng() * 30.0).floor());
            let r = Rule { up_to, max, review, ..rule(&demand, &[5, 8], 400.0) };
            for cycles in [false, true] {
                let meets = |t: &Tally| (if cycles { t.cycles } else { t.filled.unwrap() }) >= 0.95;
                let point = r.find(&meets).ok().unwrap();
                let top = r.ceiling() as usize;
                assert!((point as usize..=top).all(|p| meets(&r.play(p as f64, None))));
                assert!(point == 0.0 || !meets(&r.play(point - 1.0, None)));
            }
        }
    }

    #[test]
    fn a_review_a_week_apart_orders_only_then() {
        let mut d = Run::default();
        let r = Rule { review: 7, up_to: true, max: Some(60.0), ..rule(&[4.0; 28], &[2], 0.0) };
        r.play(60.0, Some(&mut d));
        assert_eq!(
            d.ordered.iter().enumerate().filter(|&(_, &q)| q > 0.0).map(|(i, _)| i).collect::<Vec<_>>(),
            [7, 14, 21]
        );
    }
}
