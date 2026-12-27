//! [[C130]] rustCore. The Distribution Planning pack (`tree/specs/computation/distribution-pack.md`): what each location
//! needs, where every piece of it is, and what to send and order by when.

use super::frames::{card, frame_v, num_column};
use super::inventory::{setting, Period};
use super::kit::{cell_day, core_call, day};
use super::measure::{meet, Measure};
use super::queue::{key, taken, text};
use super::reorder::{cell, LAST_DAY};
use super::scalar::read_role;
use super::visual::{figure, read_options};
use super::{err, list, Answer, Call, Column, Cv, Frame};
use crate::error_value::ErrorCode;
use crate::excel_functions::V;
use crate::frame::{make_headers, FrameColType};
use serde_json::{json, Value as Json};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    match kind {
        "DistributionPlanNode" => Some(distribution_plan(c)),
        "PlanChangesNode" => Some(plan_changes(c)),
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
    let cells = days.map(|d| d.filter(|d| (0.0..=LAST_DAY).contains(d)).map_or(V::Null, V::Num)).collect();
    plain(name, FrameColType::Date, cells)
}

/// A table an input takes, read by position whatever its headers ([[distribution-pack#The tables]]).
pub(super) struct Layout {
    /// Its columns in order, as an error says them.
    pub takes: &'static str,
    pub types: &'static [FrameColType],
    /// How many of them it can't do without.
    pub must: usize,
}

pub(super) const TEXT: FrameColType = FrameColType::String;
pub(super) const NUMBER: FrameColType = FrameColType::Number;
const DATE: FrameColType = FrameColType::Date;

/// Every column after these is an item.
const NEEDS: Layout = Layout {
    takes: "a location, the day it needs everything, then a column of numbers for each item, in that order",
    types: &[TEXT, DATE],
    must: 3,
};
const STOCK: Layout = Layout {
    takes: "an item, how many are in stock, its lead time in days and its safety stock, in that order",
    types: &[TEXT, NUMBER, NUMBER, NUMBER],
    must: 2,
};
const PURCHASES: Layout = Layout {
    takes: "an item, a quantity and the day it arrives, in that order",
    types: &[TEXT, NUMBER, DATE],
    must: 2,
};
const SHIPMENTS: Layout = Layout {
    takes: "a location, an item, a quantity and the day it arrives, in that order",
    types: &[TEXT, TEXT, NUMBER, DATE],
    must: 3,
};
const SHIP_TIMES: Layout = Layout {
    takes: "a location and how many days shipping there takes, in that order",
    types: &[TEXT, NUMBER],
    must: 2,
};
/// What Distribution Plan's "Plan" leads with, for Location Board and Plan Changes.
const PLAN: Layout = Layout {
    takes: "the \"Plan\" from \"Distribution Plan\", with its columns in the same order",
    types: &[TEXT, DATE, TEXT, NUMBER, TEXT, DATE, NUMBER],
    must: 7,
};

/// Refuses a table with a column missing, or with numbers or dates where they don't belong.
pub(super) fn check(c: &Call, f: &Frame, table: &str, layout: &Layout) -> Result<(), V> {
    let takes = format!("\"{}\" takes {}", c.label(table), layout.takes);
    if f.columns.len() < layout.must {
        return Err(err(ErrorCode::Shape, takes));
    }
    for (i, (col, ty)) in f.columns.iter().zip(layout.types).enumerate() {
        expect(col, i, *ty).map_err(|why| err(ErrorCode::Value, format!("{takes}. {why}")))?;
    }
    Ok(())
}

/// Why column `i` can't be the numbers or dates it should be, naming a cell that isn't. An empty column has no type to
/// be wrong.
fn expect(col: &Column, i: usize, ty: FrameColType) -> Result<(), String> {
    if ty == FrameColType::String || col.ty == ty {
        return Ok(());
    }
    let mut cells = col.values.iter().map(|v| text(Some(v)).trim().to_string()).filter(|w| !w.is_empty()).peekable();
    let Some(first) = cells.peek().cloned() else { return Ok(()) };
    let (kind, cell) = match ty {
        FrameColType::Date => ("dates", first),
        _ => ("numbers", cells.find(|w| w.parse::<f64>().is_err()).unwrap_or(first)),
    };
    Err(format!("Column {}, {}, should be {kind}, but it has \"{cell}\" in it", i + 1, col.name))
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

// ─── Distribution Plan ──────────────────────────────────────────────────────────

/// One item one location needs, and where its pieces are.
struct Line {
    place: usize,
    item: String,
    due: Option<f64>,
    needed: f64,
    /// Days from the warehouse to the location.
    ship: f64,
    site: f64,
    way: f64,
    send: f64,
    ordered: f64,
    order: f64,
    send_by: Option<f64>,
    order_by: Option<f64>,
    /// The soonest the last of it can be there, acting today.
    ready: Option<f64>,
    status: Status,
}

/// What's coming: the day each part is expected, and how many.
type Arrivals = Vec<(Option<f64>, f64)>;

/// An item in the warehouse.
struct Shelf {
    row: usize,
    have: f64,
    spare: f64,
    lead: f64,
}

struct Place {
    name: String,
    due: Option<f64>,
    lines: Vec<usize>,
}

struct Plan {
    plan: Cv,
    locations: Cv,
    orders: Cv,
    sends: Cv,
    complete: usize,
    at_risk: usize,
    late: usize,
    drawn: Vec<(String, Option<f64>, [usize; STATUSES.len()])>,
    strangers: usize,
    unstocked: usize,
    empty: usize,
    overdue: usize,
    undated: usize,
    untimed: usize,
    unasked: usize,
    oversent: usize,
}

/// Some of an item to buy: by when, and the location it's for, or none for safety stock.
struct Buy {
    order_by: Option<f64>,
    n: f64,
    place: Option<usize>,
}

/// One order for one item.
struct Order {
    item: String,
    buys: Vec<Buy>,
}

/// An item's buys as orders: each opens on the day its first one is due, or today if that has passed, and takes every
/// one due up to `window` days later. The ones with no day come last, together.
fn batches(mut buys: Vec<Buy>, today: f64, window: f64) -> Vec<Vec<Buy>> {
    let day = |b: &Buy| b.order_by.map(|d| d.max(today));
    buys.sort_by(|a, b| by_date(day(a), day(b)));
    let mut out: Vec<(Option<f64>, Vec<Buy>)> = Vec::new();
    for b in buys {
        let on = day(&b);
        match out.last_mut() {
            Some((Some(open), into)) if on.is_some_and(|d| d <= *open + window) => into.push(b),
            Some((None, into)) => into.push(b),
            _ => out.push((on, vec![b])),
        }
    }
    out.into_iter().map(|(_, buys)| buys).collect()
}

fn distribution_plan(c: &mut Call) -> Answer {
    let shown = [
        "plotNames",
        "plotDates",
        "plotCounts",
        "cachedUnmatched",
        "cachedUnstocked",
        "cachedEmpty",
        "cachedOverdue",
        "cachedUndated",
        "cachedUntimed",
        "cachedUnasked",
        "cachedOversent",
    ];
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
            c.show("cachedEmpty", V::Num(p.empty as f64));
            c.show("cachedOverdue", V::Num(p.overdue as f64));
            c.show("cachedUndated", V::Num(p.undated as f64));
            c.show("cachedUntimed", V::Num(p.untimed as f64));
            c.show("cachedUnasked", V::Num(p.unasked as f64));
            c.show("cachedOversent", V::Num(p.oversent as f64));
            let count = |n: usize| Cv::V(V::Num(n as f64));
            [p.plan, p.locations, p.sends, p.orders, count(p.complete), count(p.at_risk), count(p.late)]
        }
        other => {
            for f in shown {
                c.show(f, V::Null);
            }
            let v = other.err().unwrap_or(V::Null);
            [0; 7].map(|_| Cv::V(v.clone()))
        }
    };
    let keys = ["plan", "locations", "sends", "orders", "complete", "atRisk", "late"];
    let fields = [
        "cachedResult",
        "cachedLocations",
        "cachedSends",
        "cachedOrders",
        "cachedComplete",
        "cachedAtRisk",
        "cachedLate",
    ];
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

fn latest(days: impl Iterator<Item = Option<f64>>) -> Option<f64> {
    days.flatten().max_by(f64::total_cmp)
}

/// The first few of some names: "Fryers, Signs and 2 more".
fn some_of(names: &[&str]) -> String {
    const NAMED: usize = 3;
    match names.len() {
        0 => String::new(),
        1 => names[0].to_string(),
        n if n <= NAMED => format!("{} and {}", names[..n - 1].join(", "), names[n - 1]),
        n => format!("{} and {} more", names[..NAMED].join(", "), n - NAMED),
    }
}

/// The items holding a location at its status.
fn waiting<'a>(status: Status, items: impl Iterator<Item = (Status, &'a str)>) -> String {
    if status == Status::OnSite {
        return String::new();
    }
    some_of(&items.filter(|(s, _)| *s == status).map(|(_, name)| name).collect::<Vec<_>>())
}

/// Soonest first, a blank date last.
fn by_date(a: Option<f64>, b: Option<f64>) -> std::cmp::Ordering {
    a.unwrap_or(f64::INFINITY).total_cmp(&b.unwrap_or(f64::INFINITY))
}

fn plan(c: &Call) -> Result<Option<Plan>, V> {
    let Some(needs) = table(c, "needs")? else { return Ok(None) };
    let (stock, purchases, shipments) = (table(c, "stock")?, table(c, "purchases")?, table(c, "shipments")?);
    let times = table(c, "shipTimes")?;
    let days = |key: &str, given: Option<(f64, Measure)>, usual: f64| match given {
        Some((n, m)) => match Period::day().count(n, &m, &c.label(key))? {
            n if n < 0.0 => Err(err(ErrorCode::Domain, format!("\"{}\" takes a number of 0 or more", c.label(key)))),
            n => Ok(n.ceil()),
        },
        None => Ok(usual),
    };
    let shipping = days("shipping", setting(c, "shipping", V::Num(7.0))?, 7.0)?;
    let cushion = days("cushion", setting(c, "cushion", V::Num(14.0))?, 14.0)?;
    let window = days("window", setting(c, "window", V::Num(90.0))?, 90.0)?;
    let today = match read_role(c, "today", &super::scalar::Role::Setting(V::Undef)) {
        V::Undef | V::Null => day(&core_call("TODAY", &[])),
        v if v.is_sol_error() => return Err(v),
        v => day(&v),
    };
    let Some(today) = today.map(f64::floor) else {
        return Err(err(ErrorCode::Value, format!("\"{}\" takes a date", c.label("today"))));
    };

    // Every column after the first two is an item, with how many of it each location gets.
    let (loc_col, due_col, item_cols) = (0, 1, NEEDS.types.len()..needs.columns.len());
    check(c, &needs, "needs", &NEEDS)?;
    for i in item_cols.clone() {
        expect(&needs.columns[i], i, FrameColType::Number).map_err(|why| {
            let why = format!("Every column after the second in \"{}\" is an item. {why}", c.label("needs"));
            err(ErrorCode::Value, why)
        })?;
    }
    if let Some(f) = &stock {
        check(c, f, "stock", &STOCK)?;
    }
    if let Some(f) = &purchases {
        check(c, f, "purchases", &PURCHASES)?;
    }
    if let Some(f) = &shipments {
        check(c, f, "shipments", &SHIPMENTS)?;
    }
    if let Some(f) = &times {
        check(c, f, "shipTimes", &SHIP_TIMES)?;
    }

    // One unit for every quantity.
    let measure = |f: &Frame, col: usize| Measure::of_column(&f.columns[col]);
    let mut unit = measure(&needs, item_cols.start);
    for col in item_cols.clone().skip(1) {
        let (m, name) = (measure(&needs, col), &needs.columns[col].name);
        // Forks and litres of paint share the plan's quantity column, so one can't take the other's unit.
        if m.plain() != unit.plain() {
            let first = &needs.columns[item_cols.start].name;
            let why = format!("{first} and {name} aren't in the same unit. Put the unit in the item's name instead");
            return Err(err(ErrorCode::Unit, why));
        }
        unit = meet(&unit, &m, name)?;
    }
    for (f, col) in [(&stock, 1), (&stock, 3), (&purchases, 1), (&shipments, 2)] {
        if let Some(f) = f.as_ref().filter(|f| col < f.columns.len()) {
            unit = meet(&unit, &measure(f, col), &f.columns[col].name)?;
        }
    }
    let amount = |f: &Frame, col: usize, row: usize, who: &str| -> Result<Option<f64>, V> {
        let m = measure(f, col);
        Ok(cell(f, col, row, who)?.map(|n| if m.plain() { n } else { unit.shown(m.base(n)) }))
    };

    // A cell's number of days, whole days up.
    let span = |f: &Frame, col: usize, row: usize, who: &str| -> Result<Option<f64>, V> {
        let name = &f.columns[col].name;
        match cell(f, col, row, who)? {
            Some(n) if n < 0.0 => Err(err(ErrorCode::Domain, format!("{name} for {who} is below 0"))),
            Some(n) => {
                let m = measure(f, col);
                Ok(Some(Period::day().count(m.base(n), &m, name)?.ceil()))
            }
            None => Ok(None),
        }
    };

    // A location's own shipping time, where the table has one.
    let mut own_ship: HashMap<String, f64> = HashMap::new();
    if let Some(f) = &times {
        for row in 0..rows(f) {
            let name = text(f.columns[0].values.get(row)).trim().to_string();
            if let (false, Some(n)) = (name.is_empty(), span(f, 1, row, &name)?)
                && own_ship.insert(key(&name), n).is_some()
            {
                let why = format!("{name} is in \"{}\" twice. Give each location one row", c.label("shipTimes"));
                return Err(err(ErrorCode::Value, why));
            }
        }
    }

    // What each location needs. A blank or 0 is an item it doesn't need.
    let mut lines: Vec<Line> = Vec::new();
    let mut places: Vec<Place> = Vec::new();
    let mut place_at: HashMap<String, usize> = HashMap::new();
    let mut wanted: HashSet<(usize, String)> = HashSet::new();
    let (mut seen, mut empty) = (HashSet::new(), 0);
    for row in 0..rows(&needs) {
        let name = text(needs.columns[loc_col].values.get(row)).trim().to_string();
        if !name.is_empty() && !seen.insert(key(&name)) {
            let why = format!(
                "{name} is in \"{}\" twice. Give each location one row, with a column for each item",
                c.label("needs")
            );
            return Err(err(ErrorCode::Value, why));
        }
        let before = lines.len();
        let ship = own_ship.get(&key(&name)).copied().unwrap_or(shipping);
        for col in item_cols.clone() {
            let item = needs.columns[col].name.trim();
            let Some(n) = amount(&needs, col, row, &name)?.filter(|n| n.abs() > EPS) else { continue };
            named(&needs, loc_col, row)?;
            if n < 0.0 {
                return Err(err(ErrorCode::Domain, format!("{item} for {name} is below 0")));
            }
            let place = *place_at.entry(key(&name)).or_insert_with(|| {
                places.push(Place { name: name.clone(), due: None, lines: Vec::new() });
                places.len() - 1
            });
            wanted.insert((place, key(item)));
            lines.push(Line {
                place,
                item: item.to_string(),
                due: day_cell(&needs, due_col, row, &name)?,
                needed: n,
                ship,
                site: 0.0,
                way: 0.0,
                send: 0.0,
                ordered: 0.0,
                order: 0.0,
                send_by: None,
                order_by: None,
                ready: None,
                status: Status::OnSite,
            });
        }
        empty += usize::from(!name.is_empty() && lines.len() == before);
    }
    let untimed = own_ship.keys().filter(|k| !seen.contains(*k)).count();
    lines.sort_by(|a, b| by_date(a.due, b.due));
    for (i, l) in lines.iter().enumerate() {
        places[l.place].lines.push(i);
    }
    for p in &mut places {
        p.due = earliest(p.lines.iter().map(|&i| lines[i].due));
    }

    // The warehouse, each item once: in stock, how many to keep spare, days to get more. A blank is none.
    let mut shelf: HashMap<String, Shelf> = HashMap::new();
    if let Some(f) = &stock {
        for row in 0..rows(f) {
            let name = text(f.columns[0].values.get(row));
            if name.trim().is_empty() {
                continue;
            }
            let has = |col: usize| col < f.columns.len();
            let have = amount(f, 1, row, &name)?.unwrap_or(0.0).max(0.0);
            let wait = if has(2) { span(f, 2, row, &name)? } else { None };
            let spare = if has(3) { amount(f, 3, row, &name)? } else { None };
            let item = Shelf { row, have, spare: spare.unwrap_or(0.0).max(0.0), lead: wait.unwrap_or(0.0) };
            if shelf.insert(key(&name), item).is_some() {
                let why = format!("{name} is in \"{}\" twice. Give each item one row", c.label("stock"));
                return Err(err(ErrorCode::Value, why));
            }
        }
    }

    // What suppliers still owe, soonest first. One past its day hasn't come in, or it would be in stock.
    let mut coming: HashMap<String, Arrivals> = HashMap::new();
    let (mut overdue, mut undated, mut unasked) = (0, 0, 0);
    if let Some(f) = &purchases {
        let (item, qty) = (0, 1);
        let asked: HashSet<String> = needs.columns[item_cols.clone()].iter().map(|col| key(&col.name)).collect();
        for row in 0..rows(f) {
            let who = text(f.columns[item].values.get(row));
            let Some(n) = amount(f, qty, row, &who)?.filter(|n| n.abs() > EPS) else { continue };
            let what = named(f, item, row)?;
            let on = if f.columns.len() > 2 { day_cell(f, 2, row, &what)? } else { None };
            overdue += usize::from(on.is_some_and(|d| d < today));
            undated += usize::from(on.is_none());
            unasked += usize::from(!shelf.contains_key(&key(&what)) && !asked.contains(&key(&what)));
            coming.entry(key(&what)).or_default().push((on.map(|d| d.max(today)), n));
        }
    }
    for orders in coming.values_mut() {
        orders.sort_by(|a, b| by_date(a.0, b.0));
    }

    // What has been sent: arrived, or on the way with the day it's expected.
    let mut landed: HashMap<(usize, String), f64> = HashMap::new();
    let mut moving: HashMap<(usize, String), Arrivals> = HashMap::new();
    let mut strangers = 0;
    // A stock count from before the shipments has them all taken off, whoever they went to.
    let before = c.field_str("counted", "after") == "before";
    if let Some(f) = &shipments {
        let (to, item, qty) = (0, 1, 2);
        for row in 0..rows(f) {
            let who = text(f.columns[item].values.get(row));
            let Some(n) = amount(f, qty, row, &who)? else { continue };
            let (name, what) = (named(f, to, row)?, named(f, item, row)?);
            if let (true, Some(item)) = (before, shelf.get_mut(&key(&what))) {
                item.have -= n;
            }
            let at = place_at.get(&key(&name)).map(|p| (*p, key(&what))).filter(|k| wanted.contains(k));
            let Some(at) = at else {
                strangers += 1;
                continue;
            };
            let on =
                if f.columns.len() > 3 { day_cell(f, 3, row, &format!("{what} sent to {name}"))? } else { Some(today) };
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

    let oversent = shelf.values().filter(|item| item.have < -EPS).count();
    for item in shelf.values_mut() {
        item.have = item.have.max(0.0);
    }

    // Soonest need-by date first, so a short item goes where it's needed first.
    for l in &mut lines {
        let at = (l.place, key(&l.item));
        let mut left = l.needed;
        if let Some(pile) = landed.get_mut(&at) {
            l.site = take(pile, left);
            left -= l.site;
        }
        // The soonest each part can be there. A truck's own day inside the cushion is what the cushion is for, so it's
        // only ever late, where anything still to do is at risk.
        let (mut ready, mut open) = (None::<f64>, None::<f64>);
        let last = |a: Option<f64>, day: f64| Some(a.map_or(day, |a| a.max(day)));
        for (on, pile) in moving.get_mut(&at).into_iter().flatten() {
            let got = take(pile, left);
            if got > EPS {
                l.way += got;
                left -= got;
                ready = last(ready, on.unwrap_or(today));
                if on.is_none() {
                    open = last(open, today);
                }
            }
        }
        if let Some(item) = shelf.get_mut(&at.1) {
            l.send = take(&mut item.have, left);
            left -= l.send;
            if l.send > EPS {
                open = last(open, today + l.ship);
            }
        }
        for (on, pile) in coming.get_mut(&at.1).into_iter().flatten() {
            let got = take(pile, left);
            if got > EPS {
                l.ordered += got;
                left -= got;
                open = last(open, on.unwrap_or(today) + l.ship);
            }
        }
        let wait = shelf.get(&at.1).map_or(0.0, |item| item.lead);
        l.order = if left > EPS { left } else { 0.0 };
        if l.order > 0.0 {
            open = last(open, today + wait + l.ship);
        }
        l.ready = open.map_or(ready, |day| last(ready, day));
        let send_by = l.due.map(|d| d - cushion - l.ship);
        if l.send + l.ordered + l.order > EPS {
            l.send_by = send_by;
        }
        if l.order > 0.0 {
            l.order_by = send_by.map(|d| d - wait);
        }
        let after = |day: Option<f64>, by: f64| matches!((day, l.due), (Some(day), Some(due)) if day > due - by);
        let (late, at_risk) = (after(l.ready, 0.0), after(open, cushion));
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
    let place_names = lines.iter().map(|l| V::str(&places[l.place].name)).collect();
    // Location Board and Plan Changes read these by position (`PLAN`).
    let plan = vec![
        plain("Location", FrameColType::String, place_names),
        date_column("Need By", lines.iter().map(|l| l.due)),
        plain("Item", FrameColType::String, lines.iter().map(|l| V::str(&l.item)).collect()),
        quantity("Quantity", &|l| l.needed),
        statuses(&mut lines.iter().map(|l| l.status)),
        date_column("Earliest Arrival", lines.iter().map(|l| l.ready)),
        quantity("On Site", &|l| l.site),
        quantity("On the Way", &|l| l.way),
        quantity("To Send", &|l| l.send),
        quantity("On Order", &|l| l.ordered),
        quantity("To Order", &|l| l.order),
        date_column("Send By", lines.iter().map(|l| l.send_by)),
        date_column("Order By", lines.iter().map(|l| l.order_by)),
    ];

    // What to send and what to buy lead with the columns "Shipments" and "Supplier Orders" read, so a row added
    // there once it's done is right as it is: the day it arrives if it goes out when it should, or today if that has passed.
    let arrival = |on: Option<f64>, days: f64| on.map(|d| d.max(today) + days);
    let mut send: Vec<&Line> = lines.iter().filter(|l| l.send > EPS).collect();
    send.sort_by(|a, b| by_date(a.send_by, b.send_by));
    let sends = vec![
        plain("Location", FrameColType::String, send.iter().map(|l| V::str(&places[l.place].name)).collect()),
        plain("Item", FrameColType::String, send.iter().map(|l| V::str(&l.item)).collect()),
        unit.column("Quantity", send.iter().map(|l| Some(unit.base(l.send)))),
        date_column("Arrival", send.iter().map(|l| arrival(l.send_by, l.ship))),
        date_column("Send By", send.iter().map(|l| l.send_by)),
        date_column("Need By", send.iter().map(|l| l.due)),
    ];

    let place_name: Vec<String> = places.iter().map(|p| p.name.clone()).collect();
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
    let waits = (places.iter().zip(&counts))
        .map(|(p, n)| V::str(&waiting(worst(n), p.lines.iter().map(|&i| (lines[i].status, lines[i].item.as_str())))))
        .collect();
    let locations = vec![
        plain("Location", FrameColType::String, places.iter().map(|p| V::str(&p.name)).collect()),
        date_column("Need By", places.iter().map(|p| p.due)),
        statuses(&mut counts.iter().map(worst)),
        date_column("Earliest Ready", places.iter().map(|p| latest(p.lines.iter().map(|&i| lines[i].ready)))),
        plain("Waiting On", FrameColType::String, waits),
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

    // What to buy, item by item, then in orders.
    let mut wants: Vec<(String, Vec<Buy>)> = Vec::new();
    let mut want_at: HashMap<String, usize> = HashMap::new();
    let mut want = |item: &str, buy: Buy| {
        let i = *want_at.entry(key(item)).or_insert_with(|| {
            wants.push((item.trim().to_string(), Vec::new()));
            wants.len() - 1
        });
        wants[i].1.push(buy);
    };
    for l in lines.iter().filter(|l| l.order > 0.0) {
        want(&l.item, Buy { order_by: l.order_by, n: l.order, place: Some(l.place) });
    }
    // Safety stock is bought today: it's for the location nobody has told you about yet.
    if let Some(f) = &stock {
        let mut kept: Vec<(&String, &Shelf)> = shelf.iter().filter(|(_, x)| x.spare > EPS).collect();
        kept.sort_by_key(|(_, x)| x.row);
        for (id, x) in kept {
            let left = x.have + coming.get(id).map_or(0.0, |of| of.iter().map(|(_, n)| n.max(0.0)).sum());
            if x.spare - left > EPS {
                let name = text(f.columns[0].values.get(x.row));
                want(&name, Buy { order_by: Some(today), n: x.spare - left, place: None });
            }
        }
    }
    let mut buys: Vec<Order> = Vec::new();
    for (item, parts) in wants {
        buys.extend(batches(parts, today, window).into_iter().map(|buys| Order { item: item.clone(), buys }));
    }
    let order_by = |o: &Order| earliest(o.buys.iter().map(|b| b.order_by));
    buys.sort_by(|a, b| by_date(order_by(a), order_by(b)));
    let lead = |item: &str| shelf.get(&key(item)).map_or(0.0, |x| x.lead);
    let needed_for = |o: &Order| {
        // Safety stock leads, so it's never one of the "2 more".
        let spare = o.buys.iter().any(|b| b.place.is_none()).then_some("Safety stock");
        let places = o.buys.iter().filter_map(|b| b.place).map(|p| place_name[p].as_str());
        V::str(&some_of(&spare.into_iter().chain(places).collect::<Vec<_>>()))
    };
    let mut orders = vec![
        plain("Item", FrameColType::String, buys.iter().map(|b| V::str(&b.item)).collect()),
        unit.column("Order Quantity", buys.iter().map(|o| Some(unit.base(o.buys.iter().map(|b| b.n).sum())))),
        date_column("Arrival", buys.iter().map(|o| arrival(order_by(o), lead(&o.item)))),
        date_column("Order By", buys.iter().map(order_by)),
        plain("Needed For", FrameColType::String, buys.iter().map(needed_for).collect()),
    ];
    if let Some(f) = &stock {
        // A row past the table's end reads blank, for an item the stock table doesn't list.
        let order: Vec<usize> = buys.iter().map(|b| shelf.get(&key(&b.item)).map_or(usize::MAX, |s| s.row)).collect();
        orders.extend(taken(f, &order).into_iter().skip(STOCK.types.len()));
        let names: Vec<String> = orders.iter().map(|col| col.name.clone()).collect();
        for (col, name) in orders.iter_mut().zip(make_headers(&names, names.len())) {
            col.name = name;
        }
    }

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
        sends: frame_v(sends),
        complete: counts.iter().filter(|n| worst(n) == Status::OnSite).count(),
        at_risk: counts.iter().filter(|n| worst(n) == Status::AtRisk).count(),
        late: counts.iter().filter(|n| worst(n) == Status::Late).count(),
        drawn,
        strangers,
        unstocked,
        empty,
        overdue,
        undated,
        untimed,
        unasked,
        oversent,
    }))
}

// ─── Plan Changes ───────────────────────────────────────────────────────────────

/// A location as one plan has it.
struct Side {
    name: String,
    due: Option<f64>,
    items: Vec<(String, f64, Status)>,
    ready: Option<f64>,
}

impl Side {
    fn worst(&self) -> Status {
        self.items.iter().map(|x| x.2).min().unwrap_or(Status::OnSite)
    }

    fn waiting(&self) -> String {
        waiting(self.worst(), self.items.iter().map(|x| (x.2, x.0.as_str())))
    }

    fn amounts(&self) -> HashMap<String, f64> {
        self.items.iter().map(|x| (key(&x.0), x.1)).collect()
    }
}

/// One plan's locations in its own order, and each one's place by name.
type Sides = (Vec<Side>, HashMap<String, usize>);

/// A plan, checked, with its rows that need anything: the row, location, item, quantity and status.
struct PlanTable {
    f: Rc<Frame>,
    rows: Vec<(usize, String, String, f64, Status)>,
}

impl PlanTable {
    fn read(c: &Call, k: &str) -> Result<Option<Self>, V> {
        let Some(f) = table(c, k)? else { return Ok(None) };
        check(c, &f, k, &PLAN)?;
        let mut out = Vec::new();
        for row in 0..rows(&f) {
            let who = text(f.columns[2].values.get(row));
            let Some(n) = cell(&f, 3, row, &who)?.filter(|n| *n > EPS) else { continue };
            let (place, item) = (named(&f, 0, row)?.trim().to_string(), named(&f, 2, row)?.trim().to_string());
            let status = status_cell(&f, 4, row, &item, &place)?;
            out.push((row, place, item, n, status));
        }
        Ok(Some(PlanTable { f, rows: out }))
    }

    fn due(&self, row: usize, place: &str) -> Result<Option<f64>, V> {
        day_cell(&self.f, 1, row, place)
    }

    fn ready(&self, row: usize, place: &str) -> Result<Option<f64>, V> {
        day_cell(&self.f, 5, row, place)
    }

    fn on_site(&self, row: usize, item: &str) -> Result<f64, V> {
        Ok(cell(&self.f, 6, row, item)?.unwrap_or(0.0))
    }
}

fn side(c: &Call, k: &str) -> Result<Option<Sides>, V> {
    let Some(plan) = PlanTable::read(c, k)? else { return Ok(None) };
    let (mut sides, mut at): Sides = Default::default();
    for (row, name, item, n, status) in &plan.rows {
        let i = *at.entry(key(name)).or_insert_with(|| {
            sides.push(Side { name: name.clone(), due: None, items: Vec::new(), ready: None });
            sides.len() - 1
        });
        sides[i].due = earliest([sides[i].due, plan.due(*row, name)?].into_iter());
        sides[i].ready = latest([sides[i].ready, plan.ready(*row, name)?].into_iter());
        sides[i].items.push((item.clone(), *n, *status));
    }
    Ok(Some((sides, at)))
}

fn status_cell(f: &Frame, col: usize, row: usize, item: &str, place: &str) -> Result<Status, V> {
    let said = text(f.columns[col].values.get(row));
    STATUSES.into_iter().find(|s| key(s.name()) == key(&said)).ok_or_else(|| {
        let names = STATUSES.map(|s| format!("\"{}\"", s.name())).join(", ");
        let why = format!("{} for {item} at {place} is \"{said}\". It takes {names}", f.columns[col].name);
        err(ErrorCode::Value, why)
    })
}

fn days(n: f64) -> String {
    if n == 1.0 {
        "1 day".into()
    } else {
        format!("{n} days")
    }
}

fn on_day(d: f64) -> String {
    crate::date_serial::format_date_serial(d, crate::date_serial::DEFAULT_DATE_FORMAT)
}

/// A location the two plans don't agree on.
struct Change {
    change: String,
    line: String,
    before: Option<(Option<f64>, Status)>,
    after: Option<(Option<f64>, Status)>,
    ready: Option<f64>,
    waiting: String,
    name: String,
}

/// How a status reads at the end of a sentence about a location.
fn outlook(s: &Side) -> String {
    let on = match s.waiting() {
        w if w.is_empty() => w,
        w => format!(", waiting on {w}"),
    };
    match (s.worst(), s.ready, s.due) {
        (Status::Late, Some(ready), Some(due)) => {
            let over = days(ready - due);
            format!("can't make it. The earliest it can have everything is {}, {over} late{on}", on_day(ready))
        }
        (Status::Late, ..) => format!("can't make it{on}"),
        (Status::AtRisk, ..) => format!("is at risk{on}"),
        (Status::OnSite, ..) => "has everything".into(),
        _ => "is on track".into(),
    }
}

fn changed(old: Option<&Side>, new: Option<&Side>) -> Option<Change> {
    let seen = |s: Option<&Side>| s.map(|s| (s.due, s.worst()));
    let (change, line) = match (old, new) {
        (None, None) => return None,
        (Some(o), None) => ("Removed".to_string(), format!("{} is off the plan.", o.name)),
        (None, Some(n)) => {
            let due = n.due.map_or(String::new(), |d| format!(", needed by {}", on_day(d)));
            ("New location".to_string(), format!("{} is new{due}, and {}.", n.name, outlook(n)))
        }
        (Some(o), Some(n)) => {
            let amounts = o.amounts() != n.amounts();
            let moved = match (o.due, n.due) {
                (Some(a), Some(b)) if b < a => Some((format!("Moved up {}", days(a - b)), "moves up", a - b)),
                (Some(a), Some(b)) if b > a => Some((format!("Moved back {}", days(b - a)), "moves back", b - a)),
                (a, b) if a != b => Some(("New date".to_string(), "has a new date", 0.0)),
                _ => None,
            };
            let late = |s: &Side| s.worst() == Status::Late;
            match (moved, amounts) {
                (Some((tag, verb, by)), _) => {
                    let more = if amounts { ", new amounts" } else { "" };
                    let by = if by > 0.0 { format!(" {}", days(by)) } else { String::new() };
                    let to = n.due.map_or(String::new(), |d| format!(" to {}", on_day(d)));
                    (format!("{tag}{more}"), format!("{} {verb}{by}{to}, and {}.", n.name, outlook(n)))
                }
                (None, true) => {
                    ("New amounts".to_string(), format!("{} needs different amounts, and {}.", n.name, outlook(n)))
                }
                (None, false) if o.worst() != n.worst() || (late(n) && o.ready != n.ready) => {
                    let was = match o.worst() {
                        Status::Late => "couldn't make it before",
                        Status::AtRisk => "was at risk",
                        _ => "was on track",
                    };
                    // From one kind of on track to another, such as to send and to order, is nothing to tell anyone.
                    if o.worst() > Status::AtRisk && n.worst() > Status::AtRisk {
                        return None;
                    }
                    ("Side effect".to_string(), format!("{} {was}, and now {}.", n.name, outlook(n)))
                }
                _ => return None,
            }
        }
    };
    Some(Change {
        change,
        line,
        before: seen(old),
        after: seen(new),
        ready: new.and_then(|n| n.ready),
        waiting: new.map_or(String::new(), Side::waiting),
        name: new.or(old)?.name.clone(),
    })
}

fn plan_changes(c: &mut Call) -> Answer {
    let (before, after) = (side(c, "before"), side(c, "after"));
    let (old, new) = match (before, after) {
        (Err(e), _) | (_, Err(e)) => return changes_out(c, Cv::V(e.clone()), Cv::V(e), &[]),
        (Ok(Some(old)), Ok(Some(new))) => (old, new),
        _ => return changes_out(c, Cv::V(V::Null), Cv::V(V::Null), &[]),
    };
    let gone = old.0.iter().filter(|o| !new.1.contains_key(&key(&o.name))).map(|o| (Some(o), None));
    let here = new.0.iter().map(|n| (old.1.get(&key(&n.name)).map(|&i| &old.0[i]), Some(n)));
    let mut found: Vec<Change> = here.chain(gone).filter_map(|(o, n)| changed(o, n)).collect();
    // The worst news first, then the soonest.
    let rank = |x: &Change| x.after.map_or((Status::OnSite, None), |(due, s)| (s, due));
    found.sort_by(|a, b| rank(a).0.cmp(&rank(b).0).then(by_date(rank(a).1, rank(b).1)));

    let day_col = |name: &str, f: &dyn Fn(&Change) -> Option<f64>| date_column(name, found.iter().map(f));
    let text_col =
        |name: &str, f: &dyn Fn(&Change) -> V| plain(name, FrameColType::String, found.iter().map(f).collect());
    let status = |s: Option<(Option<f64>, Status)>| s.map_or(V::Null, |(_, s)| V::str(s.name()));
    let table = frame_v(vec![
        text_col("Location", &|x| V::str(&x.name)),
        text_col("Change", &|x| V::str(&x.change)),
        day_col("Old Need By", &|x| x.before.and_then(|b| b.0)),
        day_col("New Need By", &|x| x.after.and_then(|a| a.0)),
        text_col("Old Status", &|x| status(x.before)),
        text_col("New Status", &|x| status(x.after)),
        day_col("Earliest Ready", &|x| x.ready),
        text_col("Waiting On", &|x| V::str(&x.waiting)),
    ]);
    let count = |f: &dyn Fn(Status) -> bool| new.0.iter().filter(|n| f(n.worst())).count();
    let (late, risk) = (count(&|s| s == Status::Late), count(&|s| s == Status::AtRisk));
    let total = new.0.len();
    let mut lines: Vec<String> = found.iter().map(|x| x.line.clone()).collect();
    if lines.is_empty() {
        lines.push("Nothing changed for any location.".into());
    }
    let places = if total == 1 { "location" } else { "locations" };
    lines.push(format!("Of {total} {places}, {} on track, {risk} at risk and {late} late.", total - risk - late));
    changes_out(c, table, Cv::V(V::str(&lines.join("\n"))), &found)
}

fn changes_out(c: &mut Call, table: Cv, summary: Cv, found: &[Change]) -> Answer {
    let place = |s: Option<(Option<f64>, Status)>| {
        s.and_then(|(_, s)| STATUSES.iter().position(|x| *x == s)).map_or(V::Null, |i| V::Num(i as f64))
    };
    c.show("cachedResult", table.clone());
    c.show("cachedSummary", summary.clone());
    c.show("cachedLines", list(found.iter().map(|x| V::str(&x.line)).collect()));
    c.show("cachedOld", list(found.iter().map(|x| place(x.before)).collect()));
    c.show("cachedNew", list(found.iter().map(|x| place(x.after)).collect()));
    Ok(vec![("changes".into(), table), ("summary".into(), summary)])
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
    let Some(plan) = PlanTable::read(c, "plan")? else { return Ok(empty) };

    let mut places: Vec<(String, Option<f64>)> = Vec::new();
    let mut items: Vec<String> = Vec::new();
    let (mut place_at, mut item_at) = (HashMap::new(), HashMap::new());
    let mut cells: HashMap<(usize, usize), (Status, f64, f64)> = HashMap::new();
    for (row, name, item, n, status) in &plan.rows {
        let have = plan.on_site(*row, item)?.clamp(0.0, *n);
        let p = *place_at.entry(key(name)).or_insert_with(|| {
            places.push((name.clone(), None));
            places.len() - 1
        });
        places[p].1 = earliest([places[p].1, plan.due(*row, name)?].into_iter());
        let i = *item_at.entry(key(item)).or_insert_with(|| {
            items.push(item.clone());
            items.len() - 1
        });
        let at = cells.entry((p, i)).or_insert((*status, 0.0, 0.0));
        *at = (at.0.min(*status), at.1 + n, at.2 + have);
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
