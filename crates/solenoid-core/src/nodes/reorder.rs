//! [[C130]] rustCore. Reorder Planner (`tree/specs/computation/inventory-pack.md` § Reorder Planner): every product's
//! reorder point off its own sales history, and what to order today to stay above it.

use super::frames::{card, frame_v, num_column, str_input, trimmed};
use super::inventory::{setting, Period};
use super::kit::{cell_day, day};
use super::measure::{meet, Measure};
use super::queue::{key, position, text};
use super::scalar::{read_role, Role};
use super::{err, list, Answer, Call, Column, Cv, Frame};
use crate::error_value::ErrorCode;
use crate::excel_functions::{value_text, V};
use crate::frame::FrameColType;
use std::collections::{HashMap, HashSet};

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    match kind {
        "ReorderPlannerNode" => Some(planner(c)),
        _ => None,
    }
}

const EPS: f64 = 1e-9;
/// The longest sales history, in days, and the most products the card draws.
const MAX_DAYS: f64 = 20_000.0;
const DRAWN: usize = 10;
/// The last day a date names, 31-Dec-9999.
pub(super) const LAST_DAY: f64 = 2_958_465.0;
/// The columns the order list adds after the products' own, replacing a column of the same name.
const ADDED: [&str; 8] = [
    "Status",
    "Daily Demand",
    "Days Left",
    "Run-Out Date",
    "Reorder Point",
    "Order Date",
    "Order Quantity",
    "Order Cost",
];

/// In the order list's order, the most pressing first.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Status {
    Urgent,
    Now,
    Enough,
    ShortHistory,
    NoCount,
    NoLead,
    NoSales,
}

impl Status {
    fn name(self) -> &'static str {
        match self {
            Status::Urgent => "Urgent order",
            Status::Now => "Order today",
            Status::Enough => "Enough stock",
            Status::ShortHistory => "Short sales history",
            Status::NoCount => "Missing stock count",
            Status::NoLead => "Missing lead time",
            Status::NoSales => "No sales",
        }
    }
}

/// A product's line on the order list; `None` where its numbers can't be told.
struct Line {
    row: usize,
    status: Status,
    lead: Option<f64>,
    demand: Option<f64>,
    left: Option<f64>,
    point: Option<f64>,
    order_in: Option<f64>,
    quantity: Option<f64>,
}

/// A table's column named in the card's field `key`: an empty optional field is `None`, a name the table lacks an error.
pub(super) fn column(c: &Call, f: &Frame, table: &str, key: &str) -> Result<Option<usize>, V> {
    let name = trimmed(&str_input(c, key, ""), &c.label(key))?;
    if name.is_empty() {
        return Ok(None);
    }
    position(f, &name).map(Some).ok_or_else(|| {
        let why = format!("\"{}\" has no \"{name}\" column. Pick your \"{}\" column", c.label(table), c.label(key));
        err(ErrorCode::Ref, why)
    })
}

pub(super) fn needed(at: Option<usize>, c: &Call, key: &str) -> Result<usize, V> {
    at.ok_or_else(|| err(ErrorCode::Syntax, format!("\"{}\" is empty, and it has no default", c.label(key))))
}

/// A cell's number, blank as `None`; anything else is an error naming the column and `who`'s row.
pub(super) fn cell(f: &Frame, col: usize, row: usize, who: &str) -> Result<Option<f64>, V> {
    match f.columns[col].values.get(row) {
        None | Some(V::Null | V::Undef) => Ok(None),
        Some(V::Num(n)) if n.is_finite() => Ok(Some(*n)),
        Some(e @ V::Err(_)) => Err(e.clone()),
        Some(v) => {
            Err(err(ErrorCode::Value, format!("{} for {who} is {}, not a number", f.columns[col].name, value_text(v))))
        }
    }
}

/// The lowest level that covers demand in at least `target` of every run of `days` days in a row.
fn covering(sales: &[f64], days: usize, target: f64) -> f64 {
    let mut sum: f64 = sales[..days].iter().sum();
    let mut runs = vec![sum];
    for t in days..sales.len() {
        sum += sales[t] - sales[t - days];
        runs.push(sum);
    }
    runs.sort_by(f64::total_cmp);
    let at = (target * runs.len() as f64 - EPS).ceil().max(1.0) as usize - 1;
    let level = runs[at.min(runs.len() - 1)].max(0.0);
    // The running sum's own rounding.
    let whole = level.round();
    if (level - whole).abs() < EPS * (1.0 + whole) {
        whole
    } else {
        level
    }
}

struct Plan {
    orders: Cv,
    count: V,
    total: V,
    lines: Vec<(String, Line)>,
    unlisted: usize,
}

fn planner(c: &mut Call) -> Answer {
    let (orders, count, total) = match plan(c) {
        Ok(Some(p)) => {
            let drawn: Vec<_> = p.lines.iter().filter(|(_, l)| l.left.is_some()).take(DRAWN).collect();
            let nums = |f: &dyn Fn(&Line) -> Option<f64>| {
                list(drawn.iter().map(|(_, l)| f(l).map_or(V::Null, V::Num)).collect())
            };
            c.show("plotNames", list(drawn.iter().map(|(n, _)| V::str(n)).collect()));
            c.show("plotLeft", nums(&|l| l.left));
            c.show("plotLead", nums(&|l| l.lead));
            c.show("plotStatus", list(drawn.iter().map(|(_, l)| V::str(l.status.name())).collect()));
            c.show("cachedUnlisted", V::Num(p.unlisted as f64));
            (p.orders, Cv::V(p.count), Cv::V(p.total))
        }
        other => {
            for f in ["plotNames", "plotLeft", "plotLead", "plotStatus", "cachedUnlisted"] {
                c.show(f, V::Null);
            }
            let v = other.err().unwrap_or(V::Null);
            (Cv::V(v.clone()), Cv::V(v.clone()), Cv::V(v))
        }
    };
    c.show("cachedResult", orders.clone());
    c.show("cachedCount", count.clone());
    c.show("cachedTotal", total.clone());
    Ok(vec![("orders".into(), orders), ("count".into(), count), ("total".into(), total)])
}

/// A setting's count of days: a plain number, or a time with a unit.
fn days(c: &Call, key: &str, given: Option<(f64, Measure)>) -> Result<Option<f64>, V> {
    let Some((n, m)) = given else { return Ok(None) };
    let n = Period::day().count(n, &m, &c.label(key))?;
    if n <= 0.0 || n > MAX_DAYS {
        return Err(err(ErrorCode::Domain, format!("\"{}\" takes a number above 0, up to {MAX_DAYS}", c.label(key))));
    }
    Ok(Some(n))
}

fn plan(c: &Call) -> Result<Option<Plan>, V> {
    let table = |k: &str| match card(c, k) {
        Cv::Frame(f) => Ok(Some(f)),
        Cv::V(v) if v.is_sol_error() => Err(v),
        _ => Ok(None),
    };
    let (products, sales) = (table("products")?, table("sales")?);
    let (Some(products), Some(sales)) = (products, sales) else { return Ok(None) };
    let target = match setting(c, "target", V::Num(0.95))? {
        Some((n, m)) if m.plain() => n,
        Some((_, m)) => {
            let why = format!("\"{}\" takes a fraction, such as 0.95, not {}", c.label("target"), m.name());
            return Err(err(ErrorCode::Unit, why));
        }
        None => 0.95,
    };
    if !(target > 0.0 && target <= 1.0) {
        let why = format!("\"{}\" takes a fraction up to 1, such as 0.95 for 95%", c.label("target"));
        return Err(err(ErrorCode::Domain, why));
    }
    let cover = days(c, "cover", setting(c, "cover", V::Num(30.0))?)?.unwrap_or(30.0);
    let window = days(c, "history", setting(c, "history", V::Undef)?)?;
    let today = match read_role(c, "today", &Role::Setting(V::Undef)) {
        V::Undef | V::Null => None,
        v if v.is_sol_error() => return Err(v),
        v => match day(&v) {
            Some(d) => Some(d.floor()),
            None => return Err(err(ErrorCode::Value, format!("\"{}\" takes a date", c.label("today")))),
        },
    };

    // The products, each name once.
    let of = |k: &str| column(c, &products, "products", k);
    let name_col = needed(of("product")?, c, "product")?;
    let stock_col = needed(of("stock")?, c, "stock")?;
    let lead_col = needed(of("lead")?, c, "lead")?;
    let (incoming_col, cost_col, case_col) = (of("incoming")?, of("cost")?, of("case")?);
    let rows = products.columns.iter().map(|c| c.values.len()).max().unwrap_or(0);
    let mut listed: Vec<(usize, String)> = Vec::new();
    let mut at: HashMap<String, usize> = HashMap::new();
    for row in 0..rows {
        let name = text(products.columns[name_col].values.get(row));
        if name.trim().is_empty() {
            continue;
        }
        if at.insert(key(&name), listed.len()).is_some() {
            let why = format!("{name} is in \"{}\" twice. Give each product one row", c.label("products"));
            return Err(err(ErrorCode::Value, why));
        }
        listed.push((row, name));
    }

    // Sales by product, day and quantity.
    let of = |k: &str| column(c, &sales, "sales", k);
    let sold_col = needed(of("soldProduct")?, c, "soldProduct")?;
    let date_col = needed(of("soldDate")?, c, "soldDate")?;
    let units_col = needed(of("soldUnits")?, c, "soldUnits")?;
    let mut sold: Vec<Vec<(f64, f64)>> = vec![Vec::new(); listed.len()];
    let mut strangers: HashSet<String> = HashSet::new();
    let mut last = f64::NEG_INFINITY;
    for row in 0..sales.columns.iter().map(|c| c.values.len()).max().unwrap_or(0) {
        let name = text(sales.columns[sold_col].values.get(row));
        let who = format!("{} in row {}", if name.is_empty() { "the sale" } else { &name }, row + 1);
        let Some(units) = cell(&sales, units_col, row, &who)? else { continue };
        let Some(on) = sales.columns[date_col].values.get(row).and_then(cell_day) else {
            let why = format!("{} for {who} isn't a date", sales.columns[date_col].name);
            return Err(err(ErrorCode::Value, why));
        };
        let on = on.floor();
        if today.is_some_and(|t| on > t) {
            continue;
        }
        last = last.max(on);
        match at.get(&key(&name)) {
            Some(&i) => sold[i].push((on, units)),
            None => {
                strangers.insert(key(&name));
            }
        }
    }
    let today = today.unwrap_or(last);

    // One unit for every quantity: the stock's, which the sales, incoming stock and case size convert to.
    let measure = |f: &Frame, col: usize| Measure::of_column(&f.columns[col]);
    let mut unit = measure(&products, stock_col);
    unit = meet(&unit, &measure(&sales, units_col), &c.label("soldUnits"))?;
    for (k, col) in [("incoming", incoming_col), ("case", case_col)] {
        if let Some(col) = col {
            unit = meet(&unit, &measure(&products, col), &c.label(k))?;
        }
    }
    let shown = |n: f64, m: &Measure| if m.plain() { n } else { unit.shown(m.base(n)) };
    let (stock_m, sold_m) = (measure(&products, stock_col), measure(&sales, units_col));
    let amount = |col: Option<usize>, row: usize, who: &str| -> Result<Option<f64>, V> {
        let Some(col) = col else { return Ok(None) };
        Ok(cell(&products, col, row, who)?.map(|n| shown(n, &measure(&products, col))))
    };
    let lead_m = measure(&products, lead_col);
    let whole = |x: f64| x == x.trunc();

    let mut lines = Vec::with_capacity(listed.len());
    for (i, (row, name)) in listed.into_iter().enumerate() {
        let blank = |status, lead| Line {
            row,
            status,
            lead,
            demand: None,
            left: None,
            point: None,
            order_in: None,
            quantity: None,
        };
        let below = |n: Option<f64>, col: usize| match n {
            Some(n) if n < 0.0 => {
                let why = format!("{} for {name} is below 0", products.columns[col].name);
                Err(err(ErrorCode::Domain, why))
            }
            n => Ok(n),
        };
        let stock = cell(&products, stock_col, row, &name)?.map(|n| shown(n, &stock_m));
        let incoming = below(amount(incoming_col, row, &name)?, incoming_col.unwrap_or(0))?.unwrap_or(0.0);
        let case = below(amount(case_col, row, &name)?, case_col.unwrap_or(0))?.filter(|n| *n > 0.0);
        let lead = match below(cell(&products, lead_col, row, &name)?, lead_col)? {
            Some(n) => Some(Period::day().count(lead_m.base(n), &lead_m, &products.columns[lead_col].name)?),
            None => None,
        };
        let line = 'line: {
            let Some(stock) = stock else { break 'line blank(Status::NoCount, lead) };
            let Some(lead) = lead else { break 'line blank(Status::NoLead, lead) };
            // Its history opens with its first sale, or the setting's day if that is later.
            let first = sold[i].iter().map(|(d, _)| *d).fold(f64::INFINITY, f64::min);
            let open = window.map_or(first, |w| first.max(today - w.ceil() + 1.0));
            let kept = || sold[i].iter().filter(|(d, _)| *d >= open);
            if !kept().any(|(_, u)| *u != 0.0) {
                break 'line Line { quantity: Some(0.0), ..blank(Status::NoSales, Some(lead)) };
            }
            let span = today - open + 1.0;
            if span > MAX_DAYS {
                return Err(err(
                    ErrorCode::Domain,
                    format!(
                        "The sales of {name} cover more than {MAX_DAYS} days. Check the dates in \"{}\"",
                        c.label("sales")
                    ),
                ));
            }
            let mut daily = vec![0.0; span as usize];
            for (d, u) in kept() {
                daily[(d - open) as usize] += shown(*u, &sold_m);
            }
            let demand = daily.iter().sum::<f64>() / span;
            if demand <= 0.0 {
                break 'line Line { quantity: Some(0.0), ..blank(Status::NoSales, Some(lead)) };
            }
            // The wait, and the day before the count that shows the stock has dropped to the reorder point.
            let wait = lead.ceil() + 1.0;
            if wait > span {
                break 'line Line { demand: Some(demand), ..blank(Status::ShortHistory, Some(lead)) };
            }
            let point = covering(&daily, wait as usize, target);
            let have = stock + incoming;
            let left = have.max(0.0) / demand;
            let mut line = Line {
                row,
                status: Status::Enough,
                lead: Some(lead),
                demand: Some(demand),
                left: Some(left),
                point: Some(point),
                order_in: Some(((have - point) / demand - EPS).ceil().max(1.0)),
                quantity: Some(0.0),
            };
            if have <= point + EPS * (1.0 + point) {
                line.status = if left < lead { Status::Urgent } else { Status::Now };
                line.order_in = Some(0.0);
                let need = point + cover * demand - have;
                let units = whole(stock) && daily.iter().copied().all(whole);
                line.quantity = Some(match case.or(units.then_some(1.0)) {
                    Some(by) => (need / by - EPS).ceil().max(1.0) * by,
                    None => need,
                });
            }
            line
        };
        lines.push((name, line));
    }
    lines.sort_by(|(_, a), (_, b)| {
        let slack = |l: &Line| match l.status {
            Status::Enough => l.order_in.unwrap_or(0.0),
            _ => l.left.unwrap_or(0.0) - l.lead.unwrap_or(0.0),
        };
        a.status.cmp(&b.status).then(slack(a).total_cmp(&slack(b)))
    });

    // Order Cost: a unit cost is plain money, or money per the stock's unit.
    let cost_m = cost_col.map(|col| measure(&products, col));
    let each = cost_m.as_ref().is_some_and(|m| !unit.plain() && m.dim.keys().any(|k| unit.dim.contains_key(k)));
    let money = match &cost_m {
        Some(m) if each => Measure::none().per(&unit.per(m)),
        Some(m) => m.clone(),
        None => Measure::none(),
    };
    let mut costs = Vec::with_capacity(lines.len());
    for (name, l) in &lines {
        let price = match cost_col {
            Some(col) => cell(&products, col, l.row, name)?,
            None => None,
        };
        costs.push(match (price, l.quantity, &cost_m) {
            (Some(p), Some(q), Some(m)) => Some(m.base(p) * if each { unit.base(q) } else { q }),
            _ => None,
        });
    }

    let date = |ahead: &dyn Fn(&Line) -> Option<f64>, name: &str| Column {
        name: name.into(),
        ty: FrameColType::Date,
        values: lines
            .iter()
            .map(|(_, l)| ahead(l).map(|n| today + n).filter(|d| *d <= LAST_DAY).map_or(V::Null, V::Date))
            .collect(),
        unit: None,
        format: None,
        raw: None,
    };
    let quantity = |name: &str, f: &dyn Fn(&Line) -> Option<f64>| {
        unit.column(name, lines.iter().map(|(_, l)| f(l).map(|x| unit.base(x))))
    };
    let order: Vec<usize> = lines.iter().map(|(_, l)| l.row).collect();
    let mut columns: Vec<Column> = super::queue::taken(&products, &order)
        .into_iter()
        .filter(|col| !ADDED.iter().any(|a| key(a) == key(&col.name)))
        .collect();
    columns.push(Column {
        name: "Status".into(),
        ty: FrameColType::String,
        values: lines.iter().map(|(_, l)| V::str(l.status.name())).collect(),
        unit: None,
        format: None,
        raw: None,
    });
    // A display format, the number kept whole.
    let tenths = serde_json::json!({ "format": "decimal", "decimalDigits": 1 });
    columns.push(Column { format: Some(tenths), ..quantity("Daily Demand", &|l| l.demand) });
    columns.push(num_column(
        "Days Left",
        lines.iter().map(|(_, l)| l.left.map_or(V::Null, |d| V::Num((d + EPS).floor()))).collect(),
    ));
    columns.push(date(&|l| l.left.map(|d| (d + EPS).floor()), "Run-Out Date"));
    columns.push(quantity("Reorder Point", &|l| l.point));
    columns.push(date(&|l| l.order_in, "Order Date"));
    columns.push(quantity("Order Quantity", &|l| l.quantity));
    columns.push(money.column("Order Cost", costs.iter().copied()));

    let count = lines.iter().filter(|(_, l)| l.status <= Status::Now).count();
    let total = if cost_col.is_some() { money.value(costs.iter().flatten().sum()) } else { V::Null };
    Ok(Some(Plan { orders: frame_v(columns), count: V::Num(count as f64), total, lines, unlisted: strangers.len() }))
}
