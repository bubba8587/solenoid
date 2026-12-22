// [[C130]] rustCore, [[frame-verbs#join]]
//! Joins on several key columns: a row matches where every pair of keys does.

use serde_json::{json, Value as Json};
use solenoid_core::frame::{ColumnUnit, FrameCell, FrameColumn, FrameValue};
use solenoid_core::frame_verbs::{join_frames, JoinOpts};
use std::rc::Rc;

fn frame(columns: Json) -> FrameValue {
    let cell = |v: &Json| match v {
        Json::Number(n) => FrameCell::Num(n.as_f64().unwrap()),
        Json::String(s) => FrameCell::str(s),
        _ => FrameCell::Null,
    };
    let column = |c: &Json| {
        let values = c["values"].as_array().unwrap().iter().map(cell).collect();
        let unit = c.get("unit").map(|u| Rc::new(ColumnUnit::from_json(u).unwrap()));
        FrameColumn::new(c["name"].as_str().unwrap(), c["type"].as_str().unwrap().parse().unwrap(), values)
            .with_unit(unit)
    };
    FrameValue { columns: columns.as_array().unwrap().iter().map(column).collect() }
}

fn sales() -> FrameValue {
    frame(json!([
        { "name": "Region", "type": "string", "values": ["N", "N", "S", null, "S"] },
        { "name": "Month", "type": "number", "values": [1, 2, 1, 1, null] },
        { "name": "Sold", "type": "number", "values": [10, 20, 30, 40, 50] }
    ]))
}

fn targets() -> FrameValue {
    frame(json!([
        { "name": "Mo", "type": "number", "values": [1, 1, 3, 1, 1] },
        { "name": "Area", "type": "string", "values": ["N", "S", "N", null, "N"] },
        { "name": "Goal", "type": "number", "values": [100, 200, 300, 400, 500] }
    ]))
}

fn join(left: &FrameValue, right: &FrameValue, opts: Json) -> Result<FrameValue, String> {
    let opts: JoinOpts = serde_json::from_value(opts).unwrap();
    join_frames(left, right, &opts).map_err(|e| format!("{} {}", e.code.as_str(), e.message))
}

fn on(how: &str) -> Result<FrameValue, String> {
    join(&sales(), &targets(), json!({ "leftKeys": ["Region", "Month"], "rightKeys": ["Area", "Mo"], "how": how }))
}

fn cells(f: &FrameValue, name: &str) -> Vec<String> {
    let show = |c: &FrameCell| match c {
        FrameCell::Null => "-".to_string(),
        FrameCell::Num(n) => n.to_string(),
        FrameCell::Str(s) => s.to_string(),
        other => format!("{other:?}"),
    };
    f.columns.iter().find(|c| c.name == name).unwrap().values.iter().map(show).collect()
}

#[test]
fn a_row_matches_where_every_key_does() {
    let inner = on("inner").unwrap();
    assert_eq!(inner.columns.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Region", "Month", "Sold", "Goal"]);
    assert_eq!(cells(&inner, "Sold"), ["10", "10", "30"]);
    assert_eq!(cells(&inner, "Goal"), ["100", "500", "200"]);
}

#[test]
fn a_blank_in_any_key_never_matches() {
    assert_eq!(cells(&on("semi").unwrap(), "Sold"), ["10", "30"]);
    assert_eq!(cells(&on("anti").unwrap(), "Sold"), ["20", "40", "50"]);
    let left = on("left").unwrap();
    assert_eq!(cells(&left, "Sold"), ["10", "10", "20", "30", "40", "50"]);
    assert_eq!(cells(&left, "Goal"), ["100", "500", "-", "200", "-", "-"]);
}

#[test]
fn a_right_only_row_fills_each_key_from_the_right() {
    let outer = on("outer").unwrap();
    assert_eq!(cells(&outer, "Region")[6..], ["N", "-"]);
    assert_eq!(cells(&outer, "Month")[6..], ["3", "1"]);
    assert_eq!(cells(&outer, "Goal")[6..], ["300", "400"]);
    assert_eq!(cells(&on("right").unwrap(), "Sold"), ["10", "30", "-", "-", "10"]);
}

#[test]
fn an_as_of_join_takes_the_nearest_last_key_within_the_others() {
    let trades = frame(json!([
        { "name": "Ticker", "type": "string", "values": ["A", "B", "A", "C", null] },
        { "name": "T", "type": "number", "values": [5, 5, 1, 5, 5] }
    ]));
    let quotes = frame(json!([
        { "name": "Ticker", "type": "string", "values": ["A", "B", "A", "B", null] },
        { "name": "T", "type": "number", "values": [4, 1, 2, 6, 5] },
        { "name": "Bid", "type": "number", "values": [40, 10, 20, 60, 90] }
    ]));
    let keys = json!(["Ticker", "T"]);
    let bids = |direction: &str| {
        let opts = json!({ "leftKeys": keys, "rightKeys": keys, "how": "asof", "asofDirection": direction });
        cells(&join(&trades, &quotes, opts).unwrap(), "Bid")
    };
    assert_eq!(bids("backward"), ["40", "10", "-", "-", "-"]);
    assert_eq!(bids("forward"), ["-", "60", "20", "-", "-"]);
    assert_eq!(bids("nearest"), ["40", "60", "20", "-", "-"]);
}

#[test]
fn each_pair_converts_its_own_unit() {
    let side = |name: &str, unit: &str, d: Json| {
        frame(json!([
            { "name": "Leg", "type": "string", "values": ["x", "y"] },
            { "name": "D", "type": "number", "values": d, "unit": { "dim": { "length": 1 }, "display": unit } },
            { "name": name, "type": "number", "values": [1, 2] }
        ]))
    };
    let opts = json!({ "leftKeys": ["Leg", "D"], "rightKeys": ["Leg", "D"], "how": "inner" });
    let out = join(&side("a", "km", json!([1, 2])), &side("b", "m", json!([1000, 500])), opts).unwrap();
    assert_eq!(cells(&out, "b"), ["1"]);
}

#[test]
fn keys_that_do_not_pair_up_are_refused() {
    let refused = |l: Json, r: Json| {
        join(&sales(), &targets(), json!({ "leftKeys": l, "rightKeys": r, "how": "inner" })).unwrap_err()
    };
    let short = refused(json!(["Region", "Month"]), json!(["Area"]));
    assert_eq!(short, "#VALUE! Each left key matches the right key in its place, and there are 2 left and 1 right");
    assert_eq!(
        refused(json!(["Region", "Month"]), json!(["Mo", "Area"])),
        "#TYPE! Join keys must share a type (\"Region\" is string, \"Mo\" is number)"
    );
    assert_eq!(
        refused(json!(["Region", "Region"]), json!(["Area", "Mo"])),
        "#VALUE! \"Region\" is named twice in the left keys"
    );
    assert!(refused(json!(["Region", "Nope"]), json!(["Area", "Mo"])).starts_with("#REF!"));
}
