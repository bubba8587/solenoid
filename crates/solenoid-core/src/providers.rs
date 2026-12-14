// [[C23]] calcModes, [[C25]] firstClassUnits, [[D99]] rustIsSpec
//! The data providers' replies (Open-Meteo, Nager.Date, Frankfurter) read into what their cards output; the cards fetch
//! and cache the text (`tree/specs/computation/live-connections.md`).

use std::rc::Rc;

use serde_json::Value as Json;

use crate::error_value::{sol_error, ErrorCode, SolError};
use crate::excel_criteria::{parse_date, DateReading};
use crate::excel_functions::V;
use crate::frame::{ColumnUnit, FrameCell, FrameColType, FrameColumn, FrameValue};
use crate::jsnum::{number_to_string, round_half_up, trim_space};
use crate::unit_catalog::fc_unit_to_unit;

/// An ISO date as a serial; NaN for text that isn't one. The APIs write machine dates (YYYY-MM-DD), so none is
/// ambiguous.
fn date_serial(s: &str) -> f64 {
    match parse_date(trim_space(s)) {
        DateReading::Serial(d) => d,
        _ => f64::NAN,
    }
}

fn body(text: &str) -> Json {
    serde_json::from_str(text).unwrap_or(Json::Null)
}

fn num(v: &Json) -> FrameCell {
    v.as_f64().map_or(FrameCell::Null, FrameCell::Num)
}

fn column(name: &str, ty: FrameColType, values: Vec<FrameCell>) -> FrameColumn {
    FrameColumn::new(name, ty, values)
}

/// Open-Meteo's weather codes (WMO) and their short text.
const WMO: [(f64, &str); 28] = [
    (0.0, "Clear"),
    (1.0, "Mainly clear"),
    (2.0, "Partly cloudy"),
    (3.0, "Overcast"),
    (45.0, "Fog"),
    (48.0, "Rime fog"),
    (51.0, "Light drizzle"),
    (53.0, "Drizzle"),
    (55.0, "Dense drizzle"),
    (56.0, "Freezing drizzle"),
    (57.0, "Freezing drizzle"),
    (61.0, "Light rain"),
    (63.0, "Rain"),
    (65.0, "Heavy rain"),
    (66.0, "Freezing rain"),
    (67.0, "Freezing rain"),
    (71.0, "Light snow"),
    (73.0, "Snow"),
    (75.0, "Heavy snow"),
    (77.0, "Snow grains"),
    (80.0, "Light showers"),
    (81.0, "Showers"),
    (82.0, "Violent showers"),
    (85.0, "Snow showers"),
    (86.0, "Heavy snow showers"),
    (95.0, "Thunderstorm"),
    (96.0, "Thunderstorm, hail"),
    (99.0, "Thunderstorm, hail"),
];

/// A weather code's short text; "Code n" for one outside the table.
pub fn wmo_text(code: f64) -> String {
    WMO.iter().find(|w| w.0 == code).map_or_else(|| format!("Code {}", number_to_string(code)), |w| w.1.into())
}

/// The daily frame, a row per day of `time`; the temperatures carry the °C or °F `unit` picked. Beside it: the
/// temperature now (null when absent), the condition now ("" when absent), and the seconds the place's clock runs
/// ahead of UTC (null when absent), which say what day it is there.
pub fn weather(text: &str, unit: &str) -> (FrameValue, V, V, V) {
    let Ok(root) = serde_json::from_str::<Json>(text) else {
        return (FrameValue { columns: Vec::new() }, V::Null, V::str(""), V::Null);
    };
    let d = &root["daily"];
    let time = d["time"].as_array().map_or(&[][..], Vec::as_slice);
    let nums = |key: &str| -> Vec<FrameCell> {
        let a = d[key].as_array();
        Vec::from_fn(time.len(), |i| a.and_then(|a| a.get(i)).map_or(FrameCell::Null, num))
    };
    let id = if unit == "F" { "degF" } else { "degC" };
    let temp_unit = fc_unit_to_unit(id).map(|u| Rc::new(ColumnUnit { dim: u.dim, display: Some(id.into()) }));
    let temp = |name: &str, key: &str| FrameColumn {
        unit: temp_unit.clone(),
        ..column(name, FrameColType::Number, nums(key))
    };
    let codes = d["weather_code"].as_array();
    let columns = vec![
        column(
            "Date",
            FrameColType::Date,
            time.iter().map(|t| t.as_str().map_or(FrameCell::Null, |s| FrameCell::Num(date_serial(s)))).collect(),
        ),
        column("Rain mm", FrameColType::Number, nums("precipitation_sum")),
        column("Rain %", FrameColType::Number, nums("precipitation_probability_max")),
        temp("High", "temperature_2m_max"),
        temp("Low", "temperature_2m_min"),
        column("ET₀ mm", FrameColType::Number, nums("et0_fao_evapotranspiration")),
        column(
            "Condition",
            FrameColType::String,
            Vec::from_fn(time.len(), |i| match codes.and_then(|c| c.get(i)).and_then(Json::as_f64) {
                Some(c) => FrameCell::Str(wmo_text(c).into()),
                None => FrameCell::Null,
            }),
        ),
    ];
    let cur = &root["current"];
    let now = cur["temperature_2m"].as_f64().map_or(V::Null, V::Num);
    let condition = cur["weather_code"].as_f64().map_or_else(String::new, wmo_text);
    let utc_offset = root["utc_offset_seconds"].as_f64().map_or(V::Null, V::Num);
    (FrameValue { columns }, now, V::str(&condition), utc_offset)
}

/// The year's public holidays that apply in `region` (blank: all; else nationwide days and that subdivision's), a row
/// each in the API's order; and the whole days from `today` to the next, or null when none remain. An undated row is
/// dropped.
pub fn holidays(text: &str, region: &str, today: f64) -> (FrameValue, V) {
    let root = body(text);
    let region = trim_space(region);
    let mut rows: Vec<(f64, &str, &str)> = Vec::new();
    for o in root.as_array().into_iter().flatten() {
        let Some(serial) = o["date"].as_str().map(date_serial).filter(|s| s.is_finite()) else { continue };
        let counties: Vec<&str> = o["counties"].as_array().into_iter().flatten().filter_map(Json::as_str).collect();
        if !region.is_empty() && !counties.is_empty() && !counties.contains(&region) {
            continue;
        }
        rows.push((serial, o["name"].as_str().unwrap_or(""), o["localName"].as_str().unwrap_or("")));
    }
    let text = |s: &str| if s.is_empty() { FrameCell::Null } else { FrameCell::Str(s.into()) };
    let next = rows.iter().map(|r| round_half_up(r.0 - today)).filter(|d| *d >= 0.0).reduce(f64::min);
    let columns = vec![
        column("Date", FrameColType::Date, rows.iter().map(|r| FrameCell::Num(r.0)).collect()),
        column("Name", FrameColType::String, rows.iter().map(|r| text(r.1)).collect()),
        column("Local", FrameColType::String, rows.iter().map(|r| text(r.2)).collect()),
    ];
    (FrameValue { columns }, next.map_or(V::Null, V::Num))
}

/// Frankfurter's latest rate of `to`: its as-of date as text ("" when absent), that date as a serial (NaN when
/// absent) and the rate (null when absent).
pub fn fx_rate(text: &str, to: &str) -> (String, f64, V) {
    let root = body(text);
    let date = root["date"].as_str().unwrap_or("").to_string();
    let serial = if date.is_empty() { f64::NAN } else { date_serial(&date) };
    let rate = root["rates"][trim_space(to).to_uppercase()].as_f64().map_or(V::Null, V::Num);
    (date, serial, rate)
}

/// Frankfurter's rates of `to` over a range: a Date and a Rate column, by date; a day with no rate gives no row.
pub fn fx_series(text: &str, to: &str) -> FrameValue {
    let root = body(text);
    let sym = trim_space(to).to_uppercase();
    let mut pts: Vec<(f64, f64)> = match &root["rates"] {
        Json::Object(days) => {
            days.iter().filter_map(|(date, day)| Some((date_serial(date), day[&sym].as_f64()?))).collect()
        }
        Json::Array(days) => days
            .iter()
            .enumerate()
            .filter_map(|(i, day)| Some((date_serial(&i.to_string()), day[&sym].as_f64()?)))
            .collect(),
        _ => Vec::new(),
    };
    pts.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    FrameValue {
        columns: vec![
            column("Date", FrameColType::Date, pts.iter().map(|p| FrameCell::Num(p.0)).collect()),
            column("Rate", FrameColType::Number, pts.iter().map(|p| FrameCell::Num(p.1)).collect()),
        ],
    }
}

/// Open-Meteo's place matches, best first as the API ranks them: each one's "City, Region, Country" label, latitude,
/// longitude and IANA time zone ("" when absent). A match without coordinates is dropped.
pub fn geocode(text: &str) -> Vec<(String, f64, f64, String)> {
    let root = body(text);
    let text_of = |v: &Json| v.as_str().unwrap_or("").to_string();
    root["results"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|o| {
            let (lat, lon) = (o["latitude"].as_f64()?, o["longitude"].as_f64()?);
            let parts: Vec<String> =
                [&o["name"], &o["admin1"], &o["country"]].into_iter().map(text_of).filter(|s| !s.is_empty()).collect();
            let label = if parts.is_empty() { "(unknown place)".to_string() } else { parts.join(", ") };
            Some((label, lat, lon, text_of(&o["timezone"])))
        })
        .collect()
}

/// A place farther than this from its nearest road isn't routed: the server would route from that road instead.
pub const ROAD_SNAP_MILES: f64 = 5.0;
const METERS_PER_MILE: f64 = 1609.344;

/// A row's name in a message: its first text cell, else its row number.
fn row_name(f: &FrameValue, r: usize) -> String {
    f.columns
        .iter()
        .find(|c| c.ty == FrameColType::String)
        .and_then(|c| match c.cell_at(r) {
            FrameCell::Str(s) if !trim_space(s).is_empty() => Some(s.to_string()),
            _ => None,
        })
        .unwrap_or_else(|| format!("row {}", r + 1))
}

/// Each row's latitude and longitude, read from the columns the card names (Road Routes' From or To).
pub fn road_places(f: &FrameValue, lat: &str, lon: &str, side: &str) -> Result<Vec<(f64, f64)>, SolError> {
    let pick = |name: &str, what: &str| {
        let name = trim_space(name);
        if name.is_empty() {
            return Err(sol_error(ErrorCode::Value, format!("Choose {side}'s {what} column")));
        }
        crate::frame::get_column(f, name)
            .ok_or_else(|| sol_error(ErrorCode::Ref, format!("{side} has no column \"{name}\"")))
    };
    let (la, lo) = (pick(lat, "latitude")?, pick(lon, "longitude")?);
    (0..crate::frame::frame_row_count(f))
        .map(|r| {
            let read = |c: &FrameColumn, limit: f64| match c.cell_at(r) {
                FrameCell::Num(n) if n.is_finite() && n.abs() <= limit => Ok(*n),
                FrameCell::Err(e) => Err((**e).clone()),
                _ => Err(sol_error(
                    ErrorCode::Value,
                    format!("{side}: {} for {} isn't a number from -{limit} to {limit}", c.name, row_name(f, r)),
                )),
            };
            Ok((read(la, 90.0)?, read(lo, 180.0)?))
        })
        .collect()
}

/// One reply of OSRM's table service: miles and minutes from each source to each destination (None where no road joins
/// them), and how far each source and destination lies from the road the route starts or ends on, in miles.
#[allow(clippy::type_complexity)]
pub fn osrm_table(text: &str) -> Result<(Vec<Vec<Option<f64>>>, Vec<Vec<Option<f64>>>, Vec<f64>, Vec<f64>), SolError> {
    let root = body(text);
    if root["code"].as_str() != Some("Ok") {
        let why = root["message"].as_str().or(root["code"].as_str()).unwrap_or("the route server didn't answer");
        return Err(sol_error(ErrorCode::Error, format!("The route server: {why}")));
    }
    let grid = |key: &str, per: f64| -> Vec<Vec<Option<f64>>> {
        root[key].as_array().map_or_else(Vec::new, |rows| {
            rows.iter()
                .map(|r| {
                    r.as_array().map_or_else(Vec::new, |r| r.iter().map(|x| x.as_f64().map(|x| x / per)).collect())
                })
                .collect()
        })
    };
    let snaps = |key: &str| -> Vec<f64> {
        root[key].as_array().map_or_else(Vec::new, |a| {
            a.iter().map(|w| w["distance"].as_f64().unwrap_or(0.0) / METERS_PER_MILE).collect()
        })
    };
    Ok((grid("distances", METERS_PER_MILE), grid("durations", 60.0), snaps("sources"), snaps("destinations")))
}

/// Every From row with every To row, From's first, each with its road distance (mi) and drive time (min), one way.
/// `miles` and `minutes` run From by From; a pair no road joins, or a place too far from any road, is an error cell
/// saying so.
pub fn road_routes(
    from: &FrameValue,
    to: &FrameValue,
    miles: &[Option<f64>],
    minutes: &[Option<f64>],
    from_snap: &[f64],
    to_snap: &[f64],
) -> FrameValue {
    let joined = crate::frame_verbs::cross_join_frames(from, to);
    let (m, n) = (crate::frame::frame_row_count(from), crate::frame::frame_row_count(to));
    let cell = |vals: &[Option<f64>], k: usize| -> FrameCell {
        let (i, j) = (k / n.max(1), k % n.max(1));
        let far = |snap: &[f64], f: &FrameValue, r: usize| {
            snap.get(r).copied().filter(|d| *d > ROAD_SNAP_MILES).map(|d| {
                format!(
                    "{} is {} miles from the nearest road",
                    row_name(f, r),
                    number_to_string(round_half_up(d * 10.0) / 10.0)
                )
            })
        };
        if let Some(why) = far(from_snap, from, i).or_else(|| far(to_snap, to, j)) {
            return FrameCell::Err(Rc::new(sol_error(ErrorCode::NotAvailable, why)));
        }
        match vals.get(k).copied().flatten() {
            Some(v) => FrameCell::Num(round_half_up(v * 10.0) / 10.0),
            None => FrameCell::Err(Rc::new(sol_error(
                ErrorCode::NotAvailable,
                format!("No road joins {} and {}", row_name(from, i), row_name(to, j)),
            ))),
        }
    };
    let with_unit = |name: &str, id: &str, vals: &[Option<f64>]| FrameColumn {
        unit: fc_unit_to_unit(id).map(|u| Rc::new(ColumnUnit { dim: u.dim, display: Some(id.into()) })),
        ..column(name, FrameColType::Number, (0..m * n).map(|k| cell(vals, k)).collect())
    };
    let mut columns = joined.columns;
    let names: Vec<String> =
        columns.iter().map(|c| c.name.clone()).chain(["Road Distance".into(), "Drive Time".into()]).collect();
    let names = crate::frame::make_headers(&names, names.len());
    columns.push(FrameColumn { name: names[names.len() - 2].clone(), ..with_unit("", "mi", miles) });
    columns.push(FrameColumn { name: names[names.len() - 1].clone(), ..with_unit("", "min", minutes) });
    FrameValue { columns }
}
