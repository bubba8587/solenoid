//! [[C130]] rustCore. The Distribution Planning pack (`tree/specs/computation/distribution-pack.md`): what each location
//! needs, where every piece of it is, and what to send and order by when.

use super::frames::{card, frame_v, num_column};
use super::inventory::{setting, Period};
use super::kit::{cell_day, core_call, day};
use super::measure::{meet, Measure};
use super::queue::{key, position, taken, text};
use super::reorder::{cell, column, needed, LAST_DAY};
use super::scalar::{read_role, Role};
use super::visual::{figure, read_options};
use super::{err, list, Answer, Call, Column, Cv, Frame};
use crate::error_value::ErrorCode;
use crate::excel_functions::V;
use crate::frame::FrameColType;
use serde_json::{json, Value as Json};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    match kind {
        "LocationNeedsNode" => Some(location_needs(c)),
        "DistributionPlanNode" => Some(distribution_plan(c)),
        "LocationBoardNode" => Some(location_board(c)),
        _ => None,
    }
}

const EPS: f64 = 1e-9;
/// The most locations the plan card draws, and the most rows or columns a board keeps.
const DRAWN: usize = 10;
const BOARD_MAX: usize = 400;

/// Where the pieces of one item for one location are, the furthest from done first; a line takes its worst.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Status {
    Late,
    AtRisk,
    ToOrder,
    OnOrder,
    ToSend,
    OnTheWay,
    OnSite,
}

const STATUSES: [Status; 7] =
    [Status::Late, Status::AtRisk, Status::ToOrder, Status::OnOrder, Status::ToSend, Status::OnTheWay, Status::OnSite];
/// The last status' place in `STATUSES`.
const DONE: usize = STATUSES.len() - 1;

impl Status {
    fn name(self) -> &'static str {
        match self {
            Status::Late => "Late",
            Status::AtRisk => "At risk",
            Status::ToOrder => "To order",
            Status::OnOrder => "On order",
            Status::ToSend => "To send",
            Status::OnTheWay => "On the way",
            Status::OnSite => "On site",
        }
    }
}

fn table(c: &Call, k: &str) -> Result<Option<Rc<Frame>>, V> {
    match card(c, k) {
        Cv::Frame(f) => Ok(Some(f)),
        Cv::V(v) if v.is_sol_error() => Err(v),
        _ => Ok(None),
    }
}

fn rows(f: &Frame) -> usize {
    f.columns.iter().map(|c| c.values.len()).max().unwrap_or(0)
}

fn plain(name: &str, ty: FrameColType, values: Vec<V>) -> Column {
    Column { name: name.into(), ty, values, unit: None, format: None, raw: None }
}

fn date_column(name: &str, days: impl Iterator<Item = Option<f64>>) -> Column {
    let cells = days.map(|d| d.filter(|d| (0.0..=LAST_DAY).contains(d)).map_or(V::Null, V::Date)).collect();
    plain(name, FrameColType::Date, cells)
}

/// A name cell that has to be filled where its row has a quantity.
fn named(f: &Frame, col: usize, row: usize) -> Result<String, V> {
    let name = text(f.columns[col].values.get(row));
    if name.trim().is_empty() {
        return Err(err(ErrorCode::Value, format!("Row {} has a quantity but no {}", row + 1, f.columns[col].name)));
    }
    Ok(name)
}

/// A cell's day, blank as `None`.
fn day_cell(f: &Frame, col: usize, row: usize, who: &str) -> Result<Option<f64>, V> {
    match f.columns[col].values.get(row) {
        None | Some(V::Null | V::Undef) => Ok(None),
        Some(e @ V::Err(_)) => Err(e.clone()),
        Some(v) => match cell_day(v) {
            Some(d) => Ok(Some(d.floor())),
            None => Err(err(ErrorCode::Value, format!("{} for {who} isn't a date", f.columns[col].name))),
        },
    }
}

// ─── Location Needs ─────────────────────────────────────────────────────────────

fn location_needs(c: &mut Call) -> Answer {
    let (needs, unmatched) = match kits(c) {
        Ok(Some((f, n))) => (f, V::Num(n as f64)),
        Ok(None) => (Cv::V(V::Null), V::Null),
        Err(e) => (Cv::V(e), V::Null),
    };
    c.show("cachedResult", needs.clone());
    c.show("cachedUnmatched", unmatched);
    Ok(vec![("needs".into(), needs)])
}

/// Every location's items, and how many kit rows name a location or type that isn't there.
fn kits(c: &Call) -> Result<Option<(Cv, usize)>, V> {
    let (Some(places), Some(kit)) = (table(c, "locations")?, table(c, "kit")?) else { return Ok(None) };
    let name_col = needed(column(c, &places, "locations", "location")?, c, "location")?;
    let type_col = column(c, &places, "locations", "type")?;
    let of = |k: &str| column(c, &kit, "kit", k);
    let item_col = needed(of("item")?, c, "item")?;
    let qty_col = needed(of("quantity")?, c, "quantity")?;
    let goes_col = of("goesTo")?;

    let mut lines: Vec<(usize, String, f64, String)> = Vec::new();
    for row in 0..rows(&kit) {
        let item = text(kit.columns[item_col].values.get(row));
        let Some(n) = cell(&kit, qty_col, row, &item)? else {
            if item.trim().is_empty() {
                continue;
            }
            let why = format!("{item} has no {} in \"{}\"", kit.columns[qty_col].name, c.label("kit"));
            return Err(err(ErrorCode::Value, why));
        };
        let item = named(&kit, item_col, row)?;
        lines.push((
            row,
            key(&item),
            n,
            goes_col.map_or(String::new(), |g| key(&text(kit.columns[g].values.get(row)))),
        ));
    }

    let mut seen = HashSet::new();
    let mut matched = vec![false; lines.len()];
    let (mut from_place, mut from_kit, mut amounts) = (Vec::new(), Vec::new(), Vec::new());
    for row in 0..rows(&places) {
        let name = text(places.columns[name_col].values.get(row));
        if name.trim().is_empty() {
            continue;
        }
        if !seen.insert(key(&name)) {
            let why = format!("{name} is in \"{}\" twice. Give each location one row", c.label("locations"));
            return Err(err(ErrorCode::Value, why));
        }
        let kind = type_col.map_or(String::new(), |t| key(&text(places.columns[t].values.get(row))));
        // The kit's own order, an item's rows added together at its first.
        let mut own: Vec<(usize, f64)> = Vec::new();
        let mut at: HashMap<&str, usize> = HashMap::new();
        for (i, (kit_row, item, n, goes)) in lines.iter().enumerate() {
            if !(goes.is_empty() || *goes == kind || *goes == key(&name)) {
                continue;
            }
            matched[i] = true;
            match at.get(item.as_str()) {
                Some(&j) => own[j].1 += n,
                None => {
                    at.insert(item, own.len());
                    own.push((*kit_row, *n));
                }
            }
        }
        for (kit_row, n) in own.into_iter().filter(|(_, n)| *n > EPS) {
            from_place.push(row);
            from_kit.push(kit_row);
            amounts.push(V::Num(n));
        }
    }

    let mut columns = taken(&places, &from_place);
    for (i, mut col) in taken(&kit, &from_kit).into_iter().enumerate() {
        if Some(i) == goes_col {
            continue;
        }
        if i == qty_col {
            col.values = std::mem::take(&mut amounts);
        }
        while columns.iter().any(|o| key(&o.name) == key(&col.name)) {
            col.name = format!("{} (kit)", col.name);
        }
        columns.push(col);
    }
    Ok(Some((frame_v(columns), matched.iter().filter(|m| !**m).count())))
}

// ─── Distribution Plan ──────────────────────────────────────────────────────────

/// One item one location needs, and where its pieces are.
struct Line {
    row: usize,
    place: usize,
    item: String,
    due: Option<f64>,
    needed: f64,
    site: f64,
    way: f64,
    send: f64,
    ordered: f64,
    order: f64,
    send_by: Option<f64>,
    order_by: Option<f64>,
    status: Status,
}

/// What's on the way: the day each part is expected, and how many.
type Trucks = Vec<(Option<f64>, f64)>;

struct Place {
    name: String,
    due: Option<f64>,
    lines: Vec<usize>,
}

struct Plan {
    plan: Cv,
    locations: Cv,
    orders: Cv,
    complete: usize,
    at_risk: usize,
    late: usize,
    drawn: Vec<(String, Option<f64>, [usize; STATUSES.len()])>,
    strangers: usize,
    unstocked: usize,
}

/// The columns the plan and the order list add, replacing a column of the same name.
const PLAN_ADDED: [&str; 8] =
    ["Status", "On Site", "On the Way", "To Send", "On Order", "To Order", "Send By", "Order By"];
const ORDER_ADDED: [&str; 3] = ["Order Quantity", "Order By", "Locations"];

fn distribution_plan(c: &mut Call) -> Answer {
    let shown = ["plotNames", "plotDates", "plotCounts", "cachedUnmatched", "cachedUnstocked"];
    let answers = match plan(c) {
        Ok(Some(p)) => {
            c.show("plotNames", list(p.drawn.iter().map(|(n, ..)| V::str(n)).collect()));
            c.show("plotDates", list(p.drawn.iter().map(|(_, d, _)| d.map_or(V::Null, V::Num)).collect()));
            c.show(
                "plotCounts",
                list(p.drawn.iter().flat_map(|(.., n)| n.iter().map(|k| V::Num(*k as f64))).collect()),
            );
            c.show("cachedUnmatched", V::Num(p.strangers as f64));
            c.show("cachedUnstocked", V::Num(p.unstocked as f64));
            let count = |n: usize| Cv::V(V::Num(n as f64));
            [p.plan, p.locations, p.orders, count(p.complete), count(p.at_risk), count(p.late)]
        }
        other => {
            for f in shown {
                c.show(f, V::Null);
            }
            let v = other.err().unwrap_or(V::Null);
            [0; 6].map(|_| Cv::V(v.clone()))
        }
    };
    let keys = ["plan", "locations", "orders", "complete", "atRisk", "late"];
    let fields = ["cachedResult", "cachedLocations", "cachedOrders", "cachedComplete", "cachedAtRisk", "cachedLate"];
    for (f, v) in fields.iter().zip(&answers) {
        c.show(f, v.clone());
    }
    Ok(keys.iter().map(|k| k.to_string()).zip(answers).collect())
}

/// Takes up to `want` out of a pile, answering what it got.
fn take(pile: &mut f64, want: f64) -> f64 {
    let got = want.min(*pile).max(0.0);
    *pile -= got;
    got
}

fn earliest(days: impl Iterator<Item = Option<f64>>) -> Option<f64> {
    days.flatten().min_by(f64::total_cmp)
}

/// Soonest first, a blank date last.
fn by_date(a: Option<f64>, b: Option<f64>) -> std::cmp::Ordering {
    a.unwrap_or(f64::INFINITY).total_cmp(&b.unwrap_or(f64::INFINITY))
}

fn plan(c: &Call) -> Result<Option<Plan>, V> {
    let Some(needs) = table(c, "needs")? else { return Ok(None) };
    let (stock, shipments) = (table(c, "stock")?, table(c, "shipments")?);
    let days = |key: &str, given: Option<(f64, Measure)>, usual: f64| match given {
        Some((n, m)) => match Period::day().count(n, &m, &c.label(key))? {
            n if n < 0.0 => Err(err(ErrorCode::Domain, format!("\"{}\" takes a number of 0 or more", c.label(key)))),
            n => Ok(n.ceil()),
        },
        None => Ok(usual),
    };
    let shipping = days("shipping", setting(c, "shipping", V::Num(7.0))?, 7.0)?;
    let cushion = days("cushion", setting(c, "cushion", V::Num(14.0))?, 14.0)?;
    let today = match read_role(c, "today", &Role::Setting(V::Undef)) {
        V::Undef | V::Null => day(&core_call("TODAY", &[])),
        v if v.is_sol_error() => return Err(v),
        v => day(&v),
    };
    let Some(today) = today.map(f64::floor) else {
        return Err(err(ErrorCode::Value, format!("\"{}\" takes a date", c.label("today"))));
    };

    let of = |k: &str| column(c, &needs, "needs", k).and_then(|at| needed(at, c, k));
    let (loc_col, due_col, item_col, qty_col) = (of("location")?, of("needBy")?, of("item")?, of("quantity")?);
    let pick = |f: &Option<Rc<Frame>>, t: &str, k: &str| match f {
        Some(f) => column(c, f, t, k),
        None => Ok(None),
    };
    let must = |f: &Option<Rc<Frame>>, t: &str, k: &str| match f {
        Some(f) => column(c, f, t, k).and_then(|at| needed(at, c, k)).map(Some),
        None => Ok(None),
    };
    let (stock_item, in_stock) = (must(&stock, "stock", "stockItem")?, must(&stock, "stock", "inStock")?);
    let (on_order, lead) = (pick(&stock, "stock", "onOrder")?, pick(&stock, "stock", "lead")?);
    let (ship_loc, ship_item) = (must(&shipments, "shipments", "shipTo")?, must(&shipments, "shipments", "shipItem")?);
    let ship_qty = must(&shipments, "shipments", "shipQuantity")?;
    let arrived = pick(&shipments, "shipments", "arrived")?;

    // One unit for every quantity.
    let measure = |f: &Frame, col: usize| Measure::of_column(&f.columns[col]);
    let mut unit = measure(&needs, qty_col);
    for (f, col, k) in
        [(&stock, in_stock, "inStock"), (&stock, on_order, "onOrder"), (&shipments, ship_qty, "shipQuantity")]
    {
        if let (Some(f), Some(col)) = (f, col) {
            unit = meet(&unit, &measure(f, col), &c.label(k))?;
        }
    }
    let amount = |f: &Frame, col: usize, row: usize, who: &str| -> Result<Option<f64>, V> {
        let m = measure(f, col);
        Ok(cell(f, col, row, who)?.map(|n| if m.plain() { n } else { unit.shown(m.base(n)) }))
    };

    // What each location needs. A blank or 0 quantity is an item it doesn't need.
    let mut lines: Vec<Line> = Vec::new();
    let mut places: Vec<Place> = Vec::new();
    let mut place_at: HashMap<String, usize> = HashMap::new();
    let mut wanted: HashSet<(usize, String)> = HashSet::new();
    for row in 0..rows(&needs) {
        let who = text(needs.columns[item_col].values.get(row));
        let Some(n) = amount(&needs, qty_col, row, &who)?.filter(|n| n.abs() > EPS) else { continue };
        let (name, item) = (named(&needs, loc_col, row)?, named(&needs, item_col, row)?);
        if n < 0.0 {
            let why = format!("{} for {item} at {name} is below 0", needs.columns[qty_col].name);
            return Err(err(ErrorCode::Domain, why));
        }
        let due = day_cell(&needs, due_col, row, &name)?;
        let place = *place_at.entry(key(&name)).or_insert_with(|| {
            places.push(Place { name: name.trim().to_string(), due: None, lines: Vec::new() });
            places.len() - 1
        });
        wanted.insert((place, key(&item)));
        lines.push(Line {
            row,
            place,
            item: item.trim().to_string(),
            due,
            needed: n,
            site: 0.0,
            way: 0.0,
            send: 0.0,
            ordered: 0.0,
            order: 0.0,
            send_by: None,
            order_by: None,
            status: Status::OnSite,
        });
    }
    lines.sort_by(|a, b| by_date(a.due, b.due));
    for (i, l) in lines.iter().enumerate() {
        places[l.place].lines.push(i);
    }
    for p in &mut places {
        p.due = earliest(p.lines.iter().map(|&i| lines[i].due));
    }

    // The warehouse, each item once: in stock, on order, days to get more. A blank is none.
    let mut shelf: HashMap<String, (usize, f64, f64, f64)> = HashMap::new();
    if let (Some(f), Some(item), Some(have)) = (&stock, stock_item, in_stock) {
        for row in 0..rows(f) {
            let name = text(f.columns[item].values.get(row));
            if name.trim().is_empty() {
                continue;
            }
            let count = |col: Option<usize>| match col {
                Some(col) => Ok::<f64, V>(amount(f, col, row, &name)?.unwrap_or(0.0).max(0.0)),
                None => Ok(0.0),
            };
            let wait = match lead {
                Some(col) => match cell(f, col, row, &name)? {
                    Some(n) if n < 0.0 => {
                        let why = format!("{} for {name} is below 0", f.columns[col].name);
                        return Err(err(ErrorCode::Domain, why));
                    }
                    Some(n) => {
                        let m = measure(f, col);
                        Period::day().count(m.base(n), &m, &f.columns[col].name)?
                    }
                    None => 0.0,
                },
                None => 0.0,
            };
            if shelf.insert(key(&name), (row, count(Some(have))?, count(on_order)?, wait.ceil())).is_some() {
                let why = format!("{name} is in \"{}\" twice. Give each item one row", c.label("stock"));
                return Err(err(ErrorCode::Value, why));
            }
        }
    }

    // What has been sent: arrived, or on the way with the day it's expected.
    let mut landed: HashMap<(usize, String), f64> = HashMap::new();
    let mut moving: HashMap<(usize, String), Trucks> = HashMap::new();
    let mut strangers = 0;
    if let (Some(f), Some(to), Some(item), Some(qty)) = (&shipments, ship_loc, ship_item, ship_qty) {
        for row in 0..rows(f) {
            let who = text(f.columns[item].values.get(row));
            let Some(n) = amount(f, qty, row, &who)? else { continue };
            let (name, what) = (named(f, to, row)?, named(f, item, row)?);
            let at = place_at.get(&key(&name)).map(|p| (*p, key(&what))).filter(|k| wanted.contains(k));
            let Some(at) = at else {
                strangers += 1;
                continue;
            };
            let on = match arrived {
                Some(col) => day_cell(f, col, row, &format!("{what} sent to {name}"))?,
                None => Some(today),
            };
            if on.is_some_and(|d| d <= today) {
                *landed.entry(at).or_default() += n;
            } else {
                moving.entry(at).or_default().push((on, n));
            }
        }
    }
    for trucks in moving.values_mut() {
        trucks.sort_by(|a, b| by_date(a.0, b.0));
    }

    // Soonest need-by date first, so a short item goes where it's needed first.
    for l in &mut lines {
        let at = (l.place, key(&l.item));
        let mut left = l.needed;
        if let Some(pile) = landed.get_mut(&at) {
            l.site = take(pile, left);
            left -= l.site;
        }
        let (mut late, mut arrive_by) = (false, None);
        for (on, pile) in moving.get_mut(&at).into_iter().flatten() {
            let got = take(pile, left);
            if got > EPS {
                l.way += got;
                left -= got;
                match on {
                    // Arriving inside the cushion is what the cushion is for.
                    Some(on) => late |= l.due.is_some_and(|due| *on > due),
                    None => arrive_by = l.due.map(|d| d - cushion),
                }
            }
        }
        let mut wait = 0.0;
        if let Some((_, have, coming, days)) = shelf.get_mut(&at.1) {
            wait = *days;
            l.send = take(have, left);
            left -= l.send;
            l.ordered = take(coming, left);
            left -= l.ordered;
        }
        l.order = if left > EPS { left } else { 0.0 };
        let send_by = l.due.map(|d| d - cushion - shipping);
        if l.send + l.ordered + l.order > EPS {
            l.send_by = send_by;
        }
        if l.order > 0.0 {
            l.order_by = send_by.map(|d| d - wait);
        }
        // Past one of its dates it's into the cushion, and past the cushion it can't get there in time.
        let past = |spare: f64| [arrive_by, l.send_by, l.order_by].into_iter().flatten().any(|d| d + spare < today);
        late |= past(cushion);
        let at_risk = past(0.0);
        l.status = match () {
            _ if late => Status::Late,
            _ if at_risk => Status::AtRisk,
            _ if l.order > 0.0 => Status::ToOrder,
            _ if l.ordered > EPS => Status::OnOrder,
            _ if l.send > EPS => Status::ToSend,
            _ if l.way > EPS => Status::OnTheWay,
            _ => Status::OnSite,
        };
    }

    let statuses = |of: &mut dyn Iterator<Item = Status>| -> Column {
        plain("Status", FrameColType::String, of.map(|s| V::str(s.name())).collect())
    };
    let quantity =
        |name: &str, f: &dyn Fn(&Line) -> f64| unit.column(name, lines.iter().map(|l| Some(unit.base(f(l)))));
    let own = |f: &Frame, order: &[usize], added: &[&str]| -> Vec<Column> {
        taken(f, order).into_iter().filter(|col| !added.iter().any(|a| key(a) == key(&col.name))).collect()
    };
    let mut plan = own(&needs, &lines.iter().map(|l| l.row).collect::<Vec<_>>(), &PLAN_ADDED);
    plan.push(statuses(&mut lines.iter().map(|l| l.status)));
    plan.push(quantity("On Site", &|l| l.site));
    plan.push(quantity("On the Way", &|l| l.way));
    plan.push(quantity("To Send", &|l| l.send));
    plan.push(quantity("On Order", &|l| l.ordered));
    plan.push(quantity("To Order", &|l| l.order));
    plan.push(date_column("Send By", lines.iter().map(|l| l.send_by)));
    plan.push(date_column("Order By", lines.iter().map(|l| l.order_by)));

    // A location takes its worst item's status. Its counts are of items, since a box of screws and a fridge don't add up.
    places.sort_by(|a, b| by_date(a.due, b.due));
    let counts: Vec<[usize; STATUSES.len()]> =
        places.iter().map(|p| STATUSES.map(|s| p.lines.iter().filter(|&&i| lines[i].status == s).count())).collect();
    let worst = |n: &[usize; STATUSES.len()]| STATUSES[n.iter().position(|k| *k > 0).unwrap_or(DONE)];
    let items = |name: &str, f: &dyn Fn(usize) -> usize| {
        num_column(name, (0..places.len()).map(|i| V::Num(f(i) as f64)).collect())
    };
    let percent = json!({ "format": "percent", "decimalDigits": 0 });
    let share = |i: usize| V::Num(counts[i][DONE] as f64 / places[i].lines.len() as f64);
    let first = |f: &dyn Fn(&Line) -> Option<f64>| -> Vec<Option<f64>> {
        places.iter().map(|p| earliest(p.lines.iter().map(|&i| f(&lines[i])))).collect()
    };
    let locations = vec![
        plain(&needs.columns[loc_col].name, FrameColType::String, places.iter().map(|p| V::str(&p.name)).collect()),
        date_column(&needs.columns[due_col].name, places.iter().map(|p| p.due)),
        statuses(&mut counts.iter().map(worst)),
        Column { format: Some(percent), ..num_column("Share On Site", (0..places.len()).map(share).collect()) },
        items("Items", &|i| places[i].lines.len()),
        items("On Site", &|i| counts[i][DONE]),
        items("On the Way", &|i| counts[i][5]),
        items("To Send", &|i| counts[i][4]),
        items("On Order", &|i| counts[i][3]),
        items("To Order", &|i| counts[i][2]),
        items("At Risk", &|i| counts[i][1]),
        items("Late", &|i| counts[i][0]),
        date_column("Send By", first(&|l| l.send_by).into_iter()),
        date_column("Order By", first(&|l| l.order_by).into_iter()),
    ];

    // One line per item to buy, with the stock table's own columns, such as its supplier.
    let mut buys: Vec<(String, f64, Option<f64>, HashSet<usize>)> = Vec::new();
    let mut buy_at: HashMap<String, usize> = HashMap::new();
    for l in lines.iter().filter(|l| l.order > 0.0) {
        let i = *buy_at.entry(key(&l.item)).or_insert_with(|| {
            buys.push((l.item.clone(), 0.0, None, HashSet::new()));
            buys.len() - 1
        });
        buys[i].1 += l.order;
        buys[i].2 = earliest([buys[i].2, l.order_by].into_iter());
        buys[i].3.insert(l.place);
    }
    buys.sort_by(|a, b| by_date(a.2, b.2));
    let names = || buys.iter().map(|b| V::str(&b.0)).collect::<Vec<_>>();
    let mut orders = match (&stock, stock_item) {
        (Some(f), Some(item)) => {
            // A row past the table's end reads blank, for an item the stock table doesn't list.
            let order: Vec<usize> = buys.iter().map(|b| shelf.get(&key(&b.0)).map_or(usize::MAX, |s| s.0)).collect();
            let mut own_cols = own(f, &order, &ORDER_ADDED);
            if let Some(i) = position(&Frame { columns: own_cols.clone(), ..Default::default() }, &f.columns[item].name)
            {
                own_cols[i].values = names();
            }
            own_cols
        }
        _ => vec![plain(&needs.columns[item_col].name, FrameColType::String, names())],
    };
    orders.push(unit.column("Order Quantity", buys.iter().map(|b| Some(unit.base(b.1)))));
    orders.push(date_column("Order By", buys.iter().map(|b| b.2)));
    orders.push(num_column("Locations", buys.iter().map(|b| V::Num(b.3.len() as f64)).collect()));

    let unstocked = if stock.is_some() {
        lines.iter().map(|l| key(&l.item)).filter(|k| !shelf.contains_key(k)).collect::<HashSet<_>>().len()
    } else {
        0
    };
    // The card draws the soonest locations still missing something.
    let open = (0..places.len()).filter(|&i| worst(&counts[i]) != Status::OnSite);
    let drawn = open.take(DRAWN).map(|i| (places[i].name.clone(), places[i].due, counts[i])).collect();
    Ok(Some(Plan {
        plan: frame_v(plan),
        locations: frame_v(locations),
        orders: frame_v(orders),
        complete: counts.iter().filter(|n| worst(n) == Status::OnSite).count(),
        at_risk: counts.iter().filter(|n| worst(n) == Status::AtRisk).count(),
        late: counts.iter().filter(|n| worst(n) == Status::Late).count(),
        drawn,
        strangers,
        unstocked,
    }))
}

// ─── Location Board ─────────────────────────────────────────────────────────────

fn location_board(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    match board(c) {
        Ok(payload) => figure(c, "locboard", Json::Null, payload, opts, "Location Board"),
        Err(e) => {
            c.show("cachedChart", e.clone());
            Ok(vec![("chart".into(), Cv::V(e))])
        }
    }
}

/// A location by item grid: the item's worst status there, how many it needs, and how many are on site.
fn board(c: &Call) -> Result<Json, V> {
    let empty =
        json!({ "kind": "locboard", "locations": [], "due": [], "items": [], "status": [], "need": [], "have": [] });
    let Some(f) = table(c, "plan")? else { return Ok(empty) };
    let of = |k: &str| column(c, &f, "plan", k).and_then(|at| needed(at, c, k));
    let (loc_col, due_col, item_col) = (of("location")?, of("needBy")?, of("item")?);
    let (qty_col, status_col, site_col) = (of("quantity")?, of("status")?, of("onSite")?);

    let mut places: Vec<(String, Option<f64>)> = Vec::new();
    let mut items: Vec<String> = Vec::new();
    let (mut place_at, mut item_at) = (HashMap::new(), HashMap::new());
    let mut cells: HashMap<(usize, usize), (Status, f64, f64)> = HashMap::new();
    for row in 0..rows(&f) {
        let who = text(f.columns[item_col].values.get(row));
        let Some(n) = cell(&f, qty_col, row, &who)?.filter(|n| *n > EPS) else { continue };
        let (name, item) = (named(&f, loc_col, row)?, named(&f, item_col, row)?);
        let said = text(f.columns[status_col].values.get(row));
        let Some(status) = STATUSES.into_iter().find(|s| key(s.name()) == key(&said)) else {
            let names = STATUSES.map(|s| format!("\"{}\"", s.name())).join(", ");
            let why = format!("{} for {item} at {name} is \"{said}\". It takes {names}", f.columns[status_col].name);
            return Err(err(ErrorCode::Value, why));
        };
        let due = day_cell(&f, due_col, row, &name)?;
        let have = cell(&f, site_col, row, &item)?.unwrap_or(0.0).clamp(0.0, n);
        let p = *place_at.entry(key(&name)).or_insert_with(|| {
            places.push((name.trim().to_string(), None));
            places.len() - 1
        });
        places[p].1 = earliest([places[p].1, due].into_iter());
        let i = *item_at.entry(key(&item)).or_insert_with(|| {
            items.push(item.trim().to_string());
            items.len() - 1
        });
        let at = cells.entry((p, i)).or_insert((status, 0.0, 0.0));
        *at = (at.0.min(status), at.1 + n, at.2 + have);
    }
    let mut order: Vec<usize> = (0..places.len()).collect();
    order.sort_by(|&a, &b| by_date(places[a].1, places[b].1));
    let (all_places, all_items) = (order.len(), items.len());
    order.truncate(BOARD_MAX);
    items.truncate(BOARD_MAX);
    let grid = |f: &dyn Fn(&(Status, f64, f64)) -> Json| -> Json {
        let row =
            |&p: &usize| Json::Array((0..items.len()).map(|i| cells.get(&(p, i)).map_or(Json::Null, f)).collect());
        Json::Array(order.iter().map(row).collect())
    };
    let mut payload = json!({
        "kind": "locboard",
        "locations": order.iter().map(|&p| places[p].0.clone()).collect::<Vec<_>>(),
        "due": order.iter().map(|&p| places[p].1).collect::<Vec<_>>(),
        "items": items,
        "status": grid(&|x| json!(STATUSES.iter().position(|s| *s == x.0))),
        "need": grid(&|x| super::frames::json_num(x.1)),
        "have": grid(&|x| super::frames::json_num(x.2)),
    });
    if all_places > order.len() {
        payload["totalLocations"] = json!(all_places);
    }
    if all_items > items.len() {
        payload["totalItems"] = json!(all_items);
    }
    Ok(payload)
}
