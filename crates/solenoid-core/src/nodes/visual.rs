//! [[B11]] maximalMerge, [[C96]] chartOptionsAreMatplotlib, [[C100]] chartIsAValue.
//! The figure cards, each answering its chart whole as `Cv::Json` (tagged as `nodeWire.ts` `jsonEnc` writes it), with
//! the option reader, the XY reader and the frame-column readers they share.

use super::scalar::{read_role, Role};
use super::Cv;
use super::{err, list, Answer, Call, Column, Cube, Frame};
use crate::date_serial::{format_date_serial, DEFAULT_DATE_FORMAT};
use crate::error_value::ErrorCode;
use crate::excel_functions::{value_text, V};
use crate::frame::FrameColType;
use crate::jsnum::{lower_text, number_to_string, round_half_up, trim_space};
use serde_json::{json, Map, Value as Json};
use std::collections::HashMap;
use std::rc::Rc;

type Obj = Map<String, Json>;

pub fn run(kind: &str, c: &mut Call) -> Option<Answer> {
    Some(match kind {
        "SparklineNode" => sparkline(c),
        "ChartNode" => chart(c),
        "MermaidNode" => mermaid(c),
        "GaugeNode" => gauge(c),
        "CandlestickNode" => candlestick(c),
        "MergePlotsNode" => merge_plots(c),
        "HistogramNode" => histogram(c),
        "KpiNode" => kpi(c),
        "ProportionNode" => proportion(c),
        "SankeyNode" => sankey(c),
        "HeatmapNode" => heatmap(c),
        "SurfaceNode" => surface(c),
        "WaterfallNode" => waterfall(c),
        "BoxplotNode" => boxplot(c),
        "CalendarHeatmapNode" => calendar_heatmap(c),
        "QuiverNode" => quiver(c),
        "UsMapNode" => us_map(c),
        "ChartBuilderNode" => chart_builder(c),
        "ConditionalRegionsNode" => conditional_regions(c),
        _ => return None,
    })
}

// ─── The wire's JSON ────────────────────────────────────────────────────────────

/// A number as `jsonEnc` writes it and a JSON reader takes it back: an integer as an integer, what JSON can't hold
/// tagged.
pub(crate) fn jn(n: f64) -> Json {
    if n.is_nan() {
        return json!({ "__nf": "nan" });
    }
    if n.is_infinite() {
        return json!({ "__nf": if n > 0.0 { "inf" } else { "-inf" } });
    }
    if n == 0.0 && n.is_sign_negative() {
        return json!({ "__nf": "-0" });
    }
    if n.fract() == 0.0 && n.abs() < 1e21 {
        if (0.0..18446744073709551616.0).contains(&n) {
            return Json::from(n as u64);
        }
        if (-9223372036854775808.0..0.0).contains(&n) {
            return Json::from(n as i64);
        }
    }
    Json::from(n)
}

pub(crate) fn jopt(n: Option<f64>) -> Json {
    n.map_or(Json::Null, jn)
}

fn undef() -> Json {
    json!({ "__undef": 1 })
}

/// `jsonEnc` of a value a figure carries as it came.
fn jv(v: &V) -> Json {
    match v {
        V::Undef => undef(),
        V::Null => Json::Null,
        V::Num(n) | V::Date(n) => jn(*n),
        V::Str(s) => Json::String(s.to_string()),
        V::Bool(b) => Json::Bool(*b),
        V::Err(e) => json!({ "__solError": true, "code": e.code, "message": e.message }),
        V::List(items) => Json::Array(items.iter().map(jv).collect()),
        V::Cx(re, im) => json!({ "__cx": true, "re": jn(*re), "im": jn(*im) }),
        V::Unit(u) => {
            let mut o = Obj::new();
            o.insert("__unitCell".into(), Json::Bool(true));
            o.insert("value".into(), jn(u.value));
            o.insert("dim".into(), Json::Object(u.dim.iter().map(|(k, x)| (k.clone(), jn(*x))).collect()));
            if let Some(d) = &u.display {
                o.insert("display".into(), Json::String(d.clone()));
            }
            if u.ratio {
                o.insert("ratio".into(), Json::Bool(true));
            }
            Json::Object(o)
        }
        _ => Json::Null,
    }
}

fn whole(j: Json) -> Cv {
    Cv::Json(Rc::new(j))
}

fn strs(items: &[String]) -> Json {
    Json::Array(items.iter().map(|s| Json::String(s.clone())).collect())
}

fn opt_nums(items: &[Option<f64>]) -> Json {
    Json::Array(items.iter().map(|n| jopt(*n)).collect())
}

// ─── Reading the card ───────────────────────────────────────────────────────────

/// `inputs[key]?.[0] ?? null`.
fn first(c: &Call, key: &str) -> Cv {
    c.read_card(key)
}

/// `inputs[key]?.[0] ?? null` on a socket that takes values.
fn first_v(c: &Call, key: &str) -> V {
    c.value_of(key, &c.read_card(key))
}

/// `this.literals[key] ?? dflt`.
fn literal_or(c: &Call, key: &str, dflt: V) -> V {
    match c.unwired(key) {
        V::Undef | V::Null => dflt,
        v => v,
    }
}

fn label(c: &Call) -> &str {
    c.field_str("label", "")
}

/// `opts.title || this.label || dflt`.
fn title(opts: &Obj, c: &Call, dflt: &str) -> String {
    match opts.get("title") {
        Some(Json::String(t)) if !t.is_empty() => t.clone(),
        _ if label(c).is_empty() => dflt.to_string(),
        _ => label(c).to_string(),
    }
}

/// The options input, parsed: wired, anything but text or a blank is the crash `input.split` throws.
pub(super) fn read_options(c: &Call) -> Result<Obj, V> {
    let lit = match c.unwired("options") {
        V::Undef => V::Null,
        v => v,
    };
    match c.read_input("options", lit) {
        V::Str(s) => Ok(parse_chart_options(&s)),
        V::Null | V::Undef => Ok(Obj::new()),
        _ => Err(super::err(crate::error_value::ErrorCode::Type, "Chart options take text")),
    }
}

// ─── Chart options ──────────────────────────────────────────────────────────────

fn to_bool(v: &str) -> Option<bool> {
    match lower_text(trim_space(v)).as_ref() {
        "on" | "true" | "1" | "yes" | "y" => Some(true),
        "off" | "false" | "0" | "no" | "n" => Some(false),
        _ => None,
    }
}

fn to_num(v: &str) -> Option<f64> {
    let t = trim_space(v);
    if t.is_empty() {
        return None;
    }
    let n = crate::value_kinds::decimal_from_text(t);
    n.is_finite().then_some(n)
}

fn to_pie_labels(v: &str) -> Option<&'static str> {
    let s = lower_text(trim_space(v));
    match s.as_ref() {
        "inside" | "center" | "on-chart" => Some("inside"),
        "outside" | "leader" => Some("outside"),
        _ => to_bool(&s).map(|b| if b { "outside" } else { "off" }),
    }
}

fn to_radar_scale(v: &str) -> Option<&'static str> {
    match lower_text(trim_space(v)).as_ref() {
        "axis" | "normalize" | "normalized" | "independent" => Some("axis"),
        "shared" | "raw" | "absolute" => Some("shared"),
        _ => None,
    }
}

/// Excel's `PlotBy`: the series run down the columns or across the rows.
fn to_plot_by(v: &str) -> Option<&'static str> {
    match lower_text(trim_space(v)).as_ref() {
        "columns" | "column" | "cols" => Some("columns"),
        "rows" | "row" => Some("rows"),
        _ => None,
    }
}

/// `stacked=True` as pandas writes it piles the series; `percent` (Excel's 100% Stacked) piles each category's share.
fn to_stacked(v: &str) -> Option<&'static str> {
    match lower_text(trim_space(v)).as_ref() {
        "percent" | "100%" | "expand" => Some("percent"),
        "stacked" | "stack" => Some("stacked"),
        other => to_bool(other).and_then(|b| b.then_some("stacked")),
    }
}

/// matplotlib's marker codes (case matters: `p` is its pentagon, `P` its filled plus) or the shape's name; a code for a
/// shape recharts lacks takes the nearest one it has.
fn to_marker_shape(v: &str) -> Option<&'static str> {
    match trim_space(v) {
        "o" => return Some("circle"),
        "s" => return Some("square"),
        "D" | "d" => return Some("diamond"),
        "^" => return Some("triangle"),
        "+" | "P" | "x" | "X" => return Some("cross"),
        "*" => return Some("star"),
        "Y" => return Some("wye"),
        // matplotlib's shapes recharts lacks draw as the nearest one it has, so the markers still show.
        "." | "," | "p" | "h" | "H" | "8" => return Some("circle"),
        "v" | "<" | ">" => return Some("triangle"),
        _ => {}
    }
    match lower_text(trim_space(v)).as_ref() {
        "circle" => Some("circle"),
        "square" => Some("square"),
        "diamond" => Some("diamond"),
        "triangle" => Some("triangle"),
        "cross" | "plus" => Some("cross"),
        "star" => Some("star"),
        "wye" => Some("wye"),
        _ => None,
    }
}

fn to_line_style(v: &str) -> Option<&'static str> {
    match lower_text(trim_space(v)).as_ref() {
        "-" | "solid" => Some("solid"),
        "--" | "dashed" => Some("dashed"),
        ":" | "dotted" => Some("dotted"),
        "-." | "dashdot" => Some("dashdot"),
        "none" => Some("none"),
        _ => None,
    }
}

const CMAPS: [&str; 21] = [
    "viridis", "plasma", "inferno", "magma", "cividis", "turbo", "Blues", "Greens", "Reds", "Oranges", "Purples",
    "Greys", "YlOrRd", "YlGnBu", "coolwarm", "RdBu", "RdYlBu", "RdYlGn", "PiYG", "BrBG", "Spectral",
];

/// A map's own spelling, `_r` kept for a reversed one.
fn normalize_cmap(text: &str) -> Option<String> {
    let s = trim_space(text);
    // The theme's own palette: a figure's points cycle its colors where no Color column sets them.
    if s.eq_ignore_ascii_case("palette") {
        return Some("palette".to_string());
    }
    let reversed = s.len() >= 2 && s.is_char_boundary(s.len() - 2) && s[s.len() - 2..].eq_ignore_ascii_case("_r");
    let stem = if reversed { &s[..s.len() - 2] } else { s };
    let lower = lower_text(stem);
    let base = CMAPS.iter().find(|m| lower_text(m) == lower)?;
    Some(if reversed { format!("{base}_r") } else { base.to_string() })
}

/// `^(\+)?(,)?(?:\.(\d{1,2}))?([fFeEgGd%])?$` on the trimmed text.
fn is_number_spec(spec: &str) -> bool {
    let s = trim_space(spec);
    if s.is_empty() {
        return false;
    }
    let mut rest = s.trim_prefix('+');
    rest = rest.trim_prefix(',');
    if let Some(after) = rest.strip_prefix('.') {
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        if !(1..=2).contains(&digits) {
            return false;
        }
        rest = &after[digits..];
    }
    rest.is_empty() || (rest.len() == 1 && "fFeEgGd%".contains(rest))
}

/// `key=value` pairs by matplotlib's names; an unknown key or an unreadable value is skipped.
pub(crate) fn parse_chart_options(input: &str) -> Obj {
    let mut o = Obj::new();
    let put_num = |o: &mut Obj, k: &str, n: Option<f64>| {
        if let Some(n) = n {
            o.insert(k.into(), jn(n));
        }
    };
    for part in input.split(';') {
        let Some(eq) = part.find('=') else { continue };
        let key = lower_text(trim_space(&part[..eq])).into_owned();
        let val = trim_space(&part[eq + 1..]);
        let text = |o: &mut Obj, k: &str| {
            if !val.is_empty() {
                o.insert(k.into(), Json::String(val.to_string()));
            }
        };
        let word = |o: &mut Obj, k: &str, w: Option<&str>| {
            if let Some(w) = w {
                o.insert(k.into(), Json::String(w.to_string()));
            }
        };
        let flag = |o: &mut Obj, k: &str| {
            if let Some(b) = to_bool(val) {
                o.insert(k.into(), Json::Bool(b));
            }
        };
        match key.as_str() {
            "title" | "xlabel" | "ylabel" | "color" | "x" | "s" | "c" | "annotate" | "by" | "lat" | "lon"
            | "sync_id" | "order" | "symbol" | "ring" | "to_lat" | "to_lon" | "region" => text(&mut o, &key),
            "grid" | "annot" | "cbar" | "brush" | "connect_nulls" | "reversed" | "cluster" | "geodesic" | "autofit"
            | "statelabels" | "regionlabels" => flag(&mut o, &key),
            "size_min" | "size_max" => put_num(&mut o, &key, to_num(val).filter(|n| *n > 0.0).map(|n| n.min(80.0))),
            "curve" => word(
                &mut o,
                "curve",
                match lower_text(trim_space(val)).as_ref() {
                    "linear" => Some("linear"),
                    "monotone" => Some("monotone"),
                    "natural" => Some("natural"),
                    "basis" => Some("basis"),
                    "step" => Some("step"),
                    "stepbefore" | "step_before" => Some("stepBefore"),
                    "stepafter" | "step_after" => Some("stepAfter"),
                    _ => None,
                },
            ),
            "legend_pos" => word(
                &mut o,
                "legend_pos",
                match lower_text(trim_space(val)).as_ref() {
                    "top" => Some("top"),
                    "bottom" => Some("bottom"),
                    "left" => Some("left"),
                    "right" => Some("right"),
                    _ => None,
                },
            ),
            "xscale" => word(
                &mut o,
                "xscale",
                match lower_text(trim_space(val)).as_ref() {
                    "linear" => Some("linear"),
                    "log" => Some("log"),
                    _ => None,
                },
            ),
            "bar_radius" => put_num(&mut o, "bar_radius", to_num(val).filter(|n| *n >= 0.0).map(|n| n.min(32.0))),
            "inner_radius" => put_num(&mut o, "inner_radius", to_num(val).filter(|n| *n >= 0.0).map(|n| n.min(90.0))),
            "start_angle" | "end_angle" => put_num(&mut o, &key, to_num(val).map(|n| n.clamp(-360.0, 360.0))),
            "pad_angle" => put_num(&mut o, "pad_angle", to_num(val).filter(|n| *n >= 0.0).map(|n| n.min(30.0))),
            "tick_angle" => put_num(&mut o, "tick_angle", to_num(val).map(|n| n.clamp(-90.0, 90.0))),
            "marker" => match to_marker_shape(val) {
                Some(shape) => word(&mut o, "marker", Some(shape)),
                None => flag(&mut o, &key),
            },
            "pielabels" => word(&mut o, "pielabels", to_pie_labels(val)),
            "radarscale" => word(&mut o, "radarscale", to_radar_scale(val)),
            "plotby" => word(&mut o, "plotby", to_plot_by(val)),
            "facet" => text(&mut o, &key),
            "wrap" => put_num(&mut o, "wrap", to_num(val).filter(|n| *n >= 1.0).map(|n| n.floor().min(12.0))),
            "stacked" => word(&mut o, "stacked", to_stacked(val)),
            "linewidth" | "lw" => put_num(&mut o, "linewidth", to_num(val)),
            "markersize" | "ms" => put_num(&mut o, "markersize", to_num(val).filter(|n| *n > 0.0)),
            "alpha" => put_num(&mut o, "alpha", to_num(val)),
            "fontsize" => put_num(&mut o, "fontsize", to_num(val).filter(|n| *n > 0.0)),
            "ylim" | "xlim" => {
                let mut ends = val.split(',');
                let (lo, hi) = (ends.next().unwrap_or(""), ends.next().unwrap_or(""));
                let axis = &key[..1];
                put_num(&mut o, &format!("{axis}min"), to_num(lo));
                put_num(&mut o, &format!("{axis}max"), to_num(hi));
            }
            "ymin" | "ymax" | "xmin" | "xmax" | "vmin" | "vmax" | "center" => put_num(&mut o, &key, to_num(val)),
            "aspect" => {
                let s = lower_text(trim_space(val));
                word(
                    &mut o,
                    "aspect",
                    match s.as_ref() {
                        "equal" => Some("equal"),
                        "auto" => Some("auto"),
                        _ => None,
                    },
                );
            }
            "maxgap" => put_num(&mut o, "maxgap", to_num(val).filter(|n| *n > 0.0)),
            "period" => word(
                &mut o,
                "period",
                match lower_text(trim_space(val)).as_ref() {
                    "day" => Some("day"),
                    "week" => Some("week"),
                    "month" => Some("month"),
                    "year" => Some("year"),
                    _ => None,
                },
            ),
            "yscale" => word(
                &mut o,
                "yscale",
                match lower_text(val).as_ref() {
                    "linear" => Some("linear"),
                    "log" => Some("log"),
                    _ => None,
                },
            ),
            "linestyle" | "ls" => word(&mut o, "linestyle", to_line_style(val)),
            // Only pandas' True and False are flags here: `y`, `n`, `on` or `1` may be a column's name.
            "secondary_y" => match lower_text(val).as_ref() {
                "true" => {
                    o.insert(key, Json::Bool(true));
                }
                "false" => {
                    o.remove(&key);
                }
                _ => {
                    let names: Vec<Json> = val
                        .split(',')
                        .map(trim_space)
                        .filter(|t| !t.is_empty())
                        .map(|t| Json::String(t.to_string()))
                        .collect();
                    if !names.is_empty() {
                        o.insert(key, Json::Array(names));
                    }
                }
            },
            "y" | "hover" => {
                let names: Vec<Json> = val
                    .split(',')
                    .map(trim_space)
                    .filter(|t| !t.is_empty())
                    .map(|t| Json::String(t.to_string()))
                    .collect();
                if !names.is_empty() {
                    o.insert(key, Json::Array(names));
                }
            }
            // seaborn's dict, written out: `palette=Late:red, On site:green`.
            "palette" => {
                let pairs = val.split(',').filter_map(|p| p.rsplit_once(':'));
                let named: Obj = pairs
                    .map(|(name, color)| (lower_text(trim_space(name)).into_owned(), trim_space(color)))
                    .filter(|(name, color)| !name.is_empty() && !color.is_empty())
                    .map(|(name, color)| (name, Json::String(color.to_string())))
                    .collect();
                if !named.is_empty() {
                    o.insert(key, Json::Object(named));
                }
            }
            "cmap" => {
                if let Some(m) = normalize_cmap(val) {
                    o.insert("cmap".into(), Json::String(m));
                }
            }
            "fmt" => {
                if is_number_spec(val) {
                    o.insert("fmt".into(), Json::String(val.to_string()));
                }
            }
            "origin" => word(
                &mut o,
                "origin",
                match lower_text(val).as_ref() {
                    "upper" => Some("upper"),
                    "lower" => Some("lower"),
                    _ => None,
                },
            ),
            _ => {}
        }
    }
    o
}

// ─── Frame columns ──────────────────────────────────────────────────────────────

/// The format's date pattern, else `DEFAULT_DATE_FORMAT`.
fn date_pattern(format: Option<&Json>) -> String {
    let style = format.and_then(|f| f.get("format")).and_then(Json::as_str).unwrap_or("");
    if !(style.starts_with("date_") || style.starts_with("time_") || style == "datetime") {
        return DEFAULT_DATE_FORMAT.into();
    }
    let pattern = match style {
        "date_custom" => format.and_then(|f| f.get("customPattern")).and_then(Json::as_str).unwrap_or(""),
        "date_dmy" => "DD-MMM-YYYY",
        "date_iso" => "YYYY-MM-DD",
        "date_us" => "M/D/YYYY",
        "date_long" => "MMMM D, YYYY",
        "date_med" => "MMM D, YYYY",
        "date_dow" => "DDD, MMM D, YYYY",
        "time_24" => "HH:mm",
        "time_12" => "h:mm A",
        "datetime" => "YYYY-MM-DD HH:mm",
        _ => "",
    };
    if pattern.is_empty() {
        DEFAULT_DATE_FORMAT.into()
    } else {
        pattern.into()
    }
}

/// An error as its code, a logical as TRUE or FALSE, a date as its text, the rest as it is.
fn format_cell(ty: FrameColType, v: &V, format: Option<&Json>) -> V {
    match v {
        V::Undef => V::Null,
        V::Err(e) => V::str(e.code.as_str()),
        V::Bool(b) => V::str(if *b { "TRUE" } else { "FALSE" }),
        V::Num(n) if ty == FrameColType::Date && n.is_finite() => {
            V::str(&format_date_serial(*n, &date_pattern(format)))
        }
        other => other.clone(),
    }
}

/// `col.values[r] ?? null`.
fn cell(col: &Column, r: usize) -> V {
    match col.values.get(r) {
        None | Some(V::Undef) => V::Null,
        Some(v) => v.clone(),
    }
}

/// A shown cell as `String(...)` reads it, or `None` for a blank.
fn shown_text(col: &Column, r: usize, format: Option<&Json>) -> Option<String> {
    match format_cell(col.ty, &cell(col, r), format) {
        V::Null => None,
        v => Some(value_text(&v)),
    }
}

fn finite(v: &V) -> Option<f64> {
    match v {
        V::Num(n) | V::Date(n) if n.is_finite() => Some(*n),
        V::Unit(_) => shown_number(v).filter(|n| n.is_finite()),
        _ => None,
    }
}

/// The unit a list's amounts share, by its display id; none where any item is a plain number or two units differ.
fn list_unit(items: &[V]) -> Option<String> {
    let mut shared: Option<&str> = None;
    for v in items.iter().filter(|v| !matches!(v, V::Null)) {
        let V::Unit(u) = v else { return None };
        let id = u.display.as_deref()?;
        match shared {
            Some(s) if s != id => return None,
            _ => shared = Some(id),
        }
    }
    shared.map(str::to_string)
}

/// Each cell as shown, a blank as "".
fn col_strings(col: Option<&Column>) -> Vec<String> {
    col.map_or_else(Vec::new, |col| Vec::from_fn(col.values.len(), |r| shown_text(col, r, None).unwrap_or_default()))
}

/// Each cell as a number, read from its shown text where that is text.
fn col_numbers(col: Option<&Column>) -> Vec<Option<f64>> {
    let Some(col) = col else { return Vec::new() };
    col.values
        .iter()
        .map(|v| match format_cell(col.ty, v, None) {
            V::Num(n) if n.is_finite() => Some(n),
            V::Str(s) if !trim_space(&s).is_empty() => {
                Some(crate::value_kinds::decimal_from_text(&s)).filter(|n| n.is_finite())
            }
            _ => None,
        })
        .collect()
}

/// A frame's columns, anything else none.
fn frame_columns(v: &Cv) -> &[Column] {
    match v {
        Cv::Frame(f) => &f.columns,
        _ => &[],
    }
}

/// The cells as one column of its known type, else the type every present cell shares.
fn typed_column(name: &str, cells: &[V], rows: usize, known: Option<FrameColType>) -> Column {
    let present: Vec<&V> = cells.iter().filter(|c| !matches!(c, V::Null | V::Undef | V::Err(_))).collect();
    let ty = known.unwrap_or_else(|| {
        let all = |f: fn(&V) -> bool| !present.is_empty() && present.iter().all(|c| f(c));
        if all(|c| matches!(c, V::Num(_))) {
            FrameColType::Number
        } else if all(|c| matches!(c, V::Bool(_))) {
            FrameColType::Logical
        } else {
            FrameColType::String
        }
    });
    let values = Vec::from_fn(rows, |i| match cells.get(i) {
        None | Some(V::Null | V::Undef) => V::Null,
        Some(e @ V::Err(_)) => e.clone(),
        Some(c) => match ty {
            FrameColType::String => match c {
                V::Str(_) => c.clone(),
                _ => V::str(&value_text(c)),
            },
            FrameColType::Logical => match c {
                V::Bool(_) => c.clone(),
                V::Num(n) => V::Bool(*n != 0.0),
                V::Str(s) => V::Bool(lower_text(trim_space(s)) == "true"),
                _ => V::Bool(false),
            },
            FrameColType::Number | FrameColType::Date => match c {
                V::Num(_) => c.clone(),
                V::Bool(b) => V::Num(f64::from(u8::from(*b))),
                V::Str(s) => V::Num(crate::value_kinds::decimal_from_text(s)),
                _ => V::Num(f64::NAN),
            },
        },
    });
    Column { name: name.to_string(), ty, values, unit: None, format: None, raw: None }
}

/// The cube's flat columns as a frame, a value with a unit read as its number.
fn flat_cube(cube: &Cube) -> Frame {
    let nested = |cells: &[Cv]| cells.iter().any(|v| !matches!(v, Cv::V(x) if !matches!(x, V::List(_))));
    let rows = cube.columns.iter().map(|c| c.cells.len()).max().unwrap_or(0);
    let columns = cube
        .columns
        .iter()
        .filter(|col| !nested(&col.cells))
        .map(|col| {
            let cells: Vec<V> = super::frames::cube_values(&col.cells)
                .into_iter()
                .map(|v| if let V::Unit(u) = v { V::Num(u.value) } else { v })
                .collect();
            Column { format: col.format.clone(), ..typed_column(&col.name, &cells, rows, col.ty) }
        })
        .collect();
    Frame { columns, ..Frame::default() }
}

// ─── Sparkline ──────────────────────────────────────────────────────────────────

fn sparkline(c: &mut Call) -> Answer {
    let raw = first(c, "values");
    c.show("cachedResult", raw.clone());
    let op = match c.field_str("op", "line") {
        "bar" => "column",
        "area" => "line",
        o => o,
    }
    .to_string();
    let cells: Vec<Option<f64>> = match &raw {
        Cv::V(V::List(items)) => items.iter().map(finite).collect(),
        Cv::V(V::Null) => Vec::new(),
        Cv::V(v) => vec![finite(v)],
        _ => vec![None],
    };
    let sign = |n: f64| {
        if n > 0.0 {
            1.0
        } else if n < 0.0 {
            -1.0
        } else {
            n
        }
    };
    let signed: Vec<Option<f64>> = if op == "winloss" { cells.iter().map(|n| n.map(sign)).collect() } else { cells };
    let name = if label(c).is_empty() { "Sparkline".to_string() } else { label(c).to_string() };
    let chart = json!({
        "__chart": true,
        "op": if op == "winloss" { "column" } else { op.as_str() },
        "values": signed.iter().flatten().map(|n| jn(*n)).collect::<Vec<_>>(),
        "series": [{ "name": name, "values": opt_nums(&signed) }],
        "options": {},
        "title": name,
    });
    Ok(vec![("chart".into(), whole(chart))])
}

// ─── Chart ──────────────────────────────────────────────────────────────────────

/// A References table's rows as reference marks, its columns found by name.
fn read_chart_refs(f: &Cv) -> Vec<Json> {
    let Cv::Frame(f) = f else { return Vec::new() };
    let col = |name: &str| f.columns.iter().find(|c| lower_text(trim_space(&c.name)) == name);
    let n = |v: &V| finite(v).map(jn);
    let t = |v: &V| match v {
        V::Str(s) if !trim_space(s).is_empty() => Some(Json::String(trim_space(s).to_string())),
        _ => None,
    };
    let nx = |v: &V| n(v).or_else(|| t(v));
    type Read<'a> = &'a dyn Fn(&V) -> Option<Json>;
    let fields: [(&str, Option<&Column>, Read); 6] = [
        ("x", col("x"), &nx),
        ("x2", col("x2"), &nx),
        ("y", col("y"), &n),
        ("y2", col("y2"), &n),
        ("label", col("label"), &t),
        ("color", col("color"), &t),
    ];
    let rows = f.columns.first().map_or_default(|c| c.values.len());
    let mut out = Vec::new();
    for r in 0..rows {
        let mut o = Obj::new();
        for (k, col, read) in &fields {
            if let Some(v) = col.and_then(|col| read(&cell(col, r))) {
                o.insert((*k).into(), v);
            }
        }
        if ["x", "x2", "y", "y2"].iter().any(|k| o.contains_key(*k)) {
            out.push(Json::Object(o));
        }
    }
    out
}

fn line_for(op: &str, opts: &Obj) -> Json {
    opts.get("linestyle").cloned().unwrap_or_else(|| Json::from(if op == "xyline" { "solid" } else { "none" }))
}

/// On, off or a shape: a set `marker` holds on every XY figure, else Scatter and Bubble mark and XY Line marks one series.
fn marker_for(op: &str, opts: &Obj, series: usize) -> Json {
    match opts.get("marker") {
        Some(m @ (Json::Bool(_) | Json::String(_))) => m.clone(),
        _ => Json::Bool(op != "xyline" || series == 1),
    }
}

/// A list plots at x = 1, 2, 3, …; a number is one point at x = 1.
fn list_xy(op: &str, raw: &V, opts: &Obj) -> Option<Obj> {
    let ys: Vec<V> = match raw {
        V::List(items) => items.to_vec(),
        V::Num(_) => vec![raw.clone()],
        _ => return None,
    };
    let points: Vec<Json> = ys
        .iter()
        .enumerate()
        .map(|(i, v)| finite(v).map_or(Json::Null, |y| json!({ "x": jn((i + 1) as f64), "y": jn(y) })))
        .collect();
    let series =
        json!([{ "name": "", "points": points, "line": line_for(op, opts), "marker": marker_for(op, opts, 1) }]);
    Some(json!({ "kind": "xy", "names": {}, "series": series }).as_object().cloned().unwrap_or_default())
}

/// A frame, a list or a number as XY series, the columns picked by the options' names. A named column the
/// frame lacks is `#REF!`, a text column in a number role `#TYPE!`; `None` is nothing to plot.
fn build_xy(op: &str, raw: &Cv, opts: &Obj) -> Result<Option<Obj>, V> {
    let Cv::Frame(f) = raw else { return Ok(raw.v().and_then(|raw| list_xy(op, raw, opts))) };
    let cols = &f.columns;
    if cols.is_empty() {
        return Ok(None);
    }
    let find = |name: &str, role: &str| -> Result<usize, V> {
        let key = lower_text(trim_space(name)).into_owned();
        cols.iter().position(|c| lower_text(trim_space(&c.name)) == key).ok_or_else(|| {
            err(ErrorCode::Ref, format!("The options name a {role} column \"{name}\", which the data doesn't have"))
        })
    };
    let named = |k: &str, role: &str| opts.get(k).and_then(Json::as_str).map(|n| find(n, role)).transpose();
    let x_named = named("x", "x");
    let s_named = named("s", "size");
    let c_named = named("c", "color");
    let t_named = named("annotate", "annotate");
    let by_named = named("by", "by");
    let y_named: Option<Result<Vec<usize>, V>> = opts
        .get("y")
        .and_then(Json::as_array)
        .map(|names| names.iter().filter_map(Json::as_str).map(|n| find(n, "y")).collect());
    let (xn, sn, cn, tn, byn) = (x_named?, s_named?, c_named?, t_named?, by_named?);
    let yn = y_named.transpose()?;
    let mut taken: Vec<usize> =
        [xn, sn, cn, tn, byn].into_iter().flatten().chain(yn.iter().flatten().copied()).collect();
    let mut pool: Vec<usize> =
        (0..cols.len()).filter(|i| cols[*i].ty == FrameColType::Number && !taken.contains(i)).collect();
    let take = |pool: &mut Vec<usize>, taken: &mut Vec<usize>| {
        if pool.is_empty() {
            return None;
        }
        let c = pool.remove(0);
        taken.push(c);
        Some(c)
    };
    let bubble = op == "bubble";
    let mut x_col = xn;
    if x_col.is_none() {
        if bubble {
            x_col = take(&mut pool, &mut taken);
        } else if cols.len() >= 2 {
            x_col = (0..cols.len()).find(|i| !taken.contains(i));
            if let Some(x) = x_col {
                taken.push(x);
                pool.retain(|p| *p != x);
            }
        }
    }
    let mut y_cols: Vec<usize> = yn.clone().unwrap_or_default();
    if yn.is_none() {
        y_cols = if bubble { take(&mut pool, &mut taken).into_iter().collect() } else { std::mem::take(&mut pool) };
    }
    let mut s_col = sn;
    if s_col.is_none() && bubble {
        s_col = take(&mut pool, &mut taken);
    }
    if bubble
        && yn.is_none()
        && y_cols.is_empty()
        && let Some(x) = x_col
    {
        y_cols = vec![x];
    }
    for (i, role) in y_cols.iter().map(|i| (*i, "y")).chain(s_col.map(|i| (i, "size"))) {
        if cols[i].ty != FrameColType::Number {
            return Err(err(
                ErrorCode::Type,
                format!("Column \"{}\" is the {role} column but holds {}, not numbers", cols[i].name, cols[i].ty),
            ));
        }
    }
    if y_cols.is_empty() {
        return Ok(None);
    }
    let rows = cols.iter().map(|c| c.values.len()).max().unwrap_or(0);
    let text = |i: usize, r: usize| shown_text(&cols[i], r, cols[i].format.as_ref());
    let mut xcats: Option<Vec<String>> = None;
    let x_at: Vec<Option<f64>> = match x_col {
        None => Vec::from_fn(rows, |r| Some((r + 1) as f64)),
        Some(x) if cols[x].ty == FrameColType::Number || cols[x].ty == FrameColType::Date => {
            Vec::from_fn(rows, |r| finite(&cell(&cols[x], r)))
        }
        Some(x) => {
            let (mut cats, mut idx) = (Vec::new(), HashMap::new());
            let out = Vec::from_fn(rows, |r| {
                let t = text(x, r)?;
                Some(*idx.entry(t.clone()).or_insert_with(|| {
                    cats.push(t);
                    cats.len() - 1
                }) as f64)
            });
            xcats = Some(cats);
            out
        }
    };
    let c_at = |r: usize| -> Option<Json> {
        let ci = cn?;
        if cols[ci].ty == FrameColType::Number {
            finite(&cell(&cols[ci], r)).map(jn)
        } else {
            text(ci, r).map(Json::String)
        }
    };
    let mut groups: Vec<(Option<String>, Vec<usize>)> = Vec::new();
    match byn {
        Some(b) => {
            let mut at: HashMap<String, usize> = HashMap::new();
            for r in 0..rows {
                let k = text(b, r).unwrap_or_else(|| "—".into());
                let g = *at.entry(k.clone()).or_insert_with(|| {
                    groups.push((Some(k), Vec::new()));
                    groups.len() - 1
                });
                groups[g].1.push(r);
            }
        }
        None => groups.push((None, (0..rows).collect())),
    }
    let (mut s_vals, mut c_nums, mut c_cats) = (Vec::new(), Vec::new(), Vec::<String>::new());
    let mut c_seen = std::collections::HashSet::<String>::new();
    let mut series: Vec<Obj> = Vec::new();
    for &y in &y_cols {
        for (key, rs) in &groups {
            let points: Vec<Json> = rs
                .iter()
                .map(|&r| {
                    let (Some(xv), Some(yv)) = (x_at[r], finite(&cell(&cols[y], r))) else { return Json::Null };
                    let mut p = Obj::new();
                    p.insert("x".into(), jn(xv));
                    p.insert("y".into(), jn(yv));
                    if let Some(sv) = s_col.and_then(|s| finite(&cell(&cols[s], r))) {
                        s_vals.push(sv);
                        p.insert("s".into(), jn(sv));
                    }
                    if let Some(cv) = c_at(r) {
                        match &cv {
                            Json::String(s) if !c_seen.contains(s) => {
                                c_seen.insert(s.clone());
                                c_cats.push(s.clone());
                            }
                            Json::String(_) => {}
                            n => c_nums.push(json_num(n)),
                        }
                        p.insert("c".into(), cv);
                    }
                    if let Some(tv) = tn.and_then(|t| text(t, r)).filter(|t| !t.is_empty()) {
                        p.insert("text".into(), Json::String(tv));
                    }
                    Json::Object(p)
                })
                .collect();
            let name = match key {
                None => cols[y].name.clone(),
                Some(k) if y_cols.len() > 1 => format!("{} · {k}", cols[y].name),
                Some(k) => k.clone(),
            };
            let mut s = Obj::new();
            s.insert("name".into(), Json::String(name));
            s.insert("points".into(), Json::Array(points));
            s.insert("line".into(), line_for(op, opts));
            series.push(s);
        }
    }
    let range = |vals: &[f64]| {
        let (lo, hi) = vals.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
            (if *v < lo { *v } else { lo }, if *v > hi { *v } else { hi })
        });
        (lo <= hi).then(|| json!([jn(lo), jn(hi)]))
    };
    let (s_range, c_range) = (range(&s_vals), range(&c_nums));
    let marker = marker_for(op, opts, series.len());
    let series: Vec<Json> = series
        .into_iter()
        .map(|mut s| {
            s.insert("marker".into(), marker.clone());
            if let Some(r) = &s_range {
                s.insert("sRange".into(), r.clone());
            }
            if let Some(r) = &c_range {
                s.insert("cRange".into(), r.clone());
            }
            if !c_cats.is_empty() {
                s.insert("cCats".into(), strs(&c_cats));
            }
            Json::Object(s)
        })
        .collect();
    let mut names = Obj::new();
    let mut name = |k: &str, col: Option<usize>| {
        if let Some(i) = col {
            names.insert(k.into(), Json::String(cols[i].name.clone()));
        }
    };
    name("x", x_col);
    name("y", (y_cols.len() == 1).then(|| y_cols[0]));
    name("s", s_col);
    name("c", cn);
    name("text", tn);
    let mut p = Obj::new();
    p.insert("kind".into(), json!("xy"));
    p.insert("series".into(), Json::Array(series));
    if let Some(cats) = xcats {
        p.insert("xcats".into(), strs(&cats));
    }
    if x_col.is_some_and(|x| cols[x].ty == FrameColType::Date) {
        p.insert("xDate".into(), Json::Bool(true));
    }
    p.insert("names".into(), Json::Object(names));
    Ok(Some(p))
}

/// A number the wire carries, its tags read back.
fn json_num(j: &Json) -> f64 {
    match j {
        Json::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Json::Object(o) => match o.get("__nf").and_then(Json::as_str) {
            Some("inf") => f64::INFINITY,
            Some("-inf") => f64::NEG_INFINITY,
            Some("-0") => -0.0,
            _ => f64::NAN,
        },
        _ => f64::NAN,
    }
}

const XY_OPS: [&str; 3] = ["scatter", "xyline", "bubble"];

/// `secondary_y`'s names respelled as the series they match, or the refusal naming one no series has; a list on a
/// one-series chart that names its series is `True`. Only Column, Line and Area draw a right axis.
fn right_axis_names(op: &str, opts: &mut Obj, series: &[&str]) -> Option<V> {
    if !matches!(op, "column" | "line" | "area") {
        // A Bar draws no right axis, so a Merge Plots it joins mustn't move its series to one.
        opts.remove("secondary_y");
        return None;
    }
    let names: Vec<String> =
        opts.get("secondary_y")?.as_array()?.iter().filter_map(Json::as_str).map(String::from).collect();
    let mut found: Vec<Json> = Vec::new();
    for name in &names {
        let key = lower_text(trim_space(name));
        let Some(s) = series.iter().find(|s| lower_text(trim_space(s)) == key) else {
            let why = if series.is_empty() {
                format!("The options put \"{name}\" on the right axis, but a list has no named series: use secondary_y=True")
            } else {
                format!("The options put \"{name}\" on the right axis, but the data has no number column of that name")
            };
            return Some(err(ErrorCode::Ref, why));
        };
        found.push(Json::String((*s).to_string()));
    }
    let all = if series.len() == 1 { Json::Bool(true) } else { Json::Array(found) };
    opts.insert("secondary_y".into(), all);
    None
}

/// The series figures that split by a column into small multiples (`facet`); XY plots and Waterfall split on their own.
const FACET_OPS: [&str; 8] = ["column", "bar", "line", "area", "pie", "radar", "radialbar", "funnel"];

/// A series chart read from a Frame's columns: its labels, its named series (two or more), its first series' values,
/// and a right-axis name the data lacks.
#[allow(clippy::type_complexity)]
fn frame_series(op: &str, cols: &[Column], opts: &mut Obj) -> (Option<Vec<V>>, Option<Json>, V, Option<V>) {
    let (mut labels, mut series, mut refused_names): (Option<Vec<V>>, Option<Json>, Option<V>) = (None, None, None);
    let v: V;
    let num_col = |col: &Column| -> Vec<V> { col.values.iter().map(|v| finite(v).map_or(V::Null, V::Num)).collect() };
    let op = op.to_string();

    let many = |s: &Vec<(String, Vec<V>)>| {
        (s.len() >= 2).then(|| {
            Json::Array(
                s.iter().map(|(n, vs)| json!({ "name": n, "values": vs.iter().map(jv).collect::<Vec<_>>() })).collect(),
            )
        })
    };
    let by_rows = match opts.get("plotby").and_then(Json::as_str) {
        Some("rows") => true,
        Some(_) => false,
        None => op == "radar",
    };
    // Read by rows, a text first column names the rows, as a Heatmap's does; a number first column is data like the rest.
    let named = cols.first().is_some_and(|c| c.ty != FrameColType::Number);
    let num_cols: Vec<&Column> =
        cols.iter().skip(if by_rows && !named { 0 } else { 1 }).filter(|c| c.ty == FrameColType::Number).collect();
    if by_rows && (cols.len() >= 2 || !named) {
        let rows: Vec<(String, Vec<V>)> = Vec::from_fn(cols.iter().map(|c| c.values.len()).max().unwrap_or(0), |r| {
            let name = if named { shown_text(&cols[0], r, cols[0].format.as_ref()) } else { None };
            (
                name.unwrap_or_else(|| format!("Row {}", r + 1)),
                num_cols.iter().map(|c| finite(&cell(c, r)).map_or(V::Null, V::Num)).collect(),
            )
        });
        labels = Some(num_cols.iter().map(|c| V::str(&c.name)).collect());
        v = rows.first().map_or(V::Null, |(_, vs)| list(vs.clone()));
        series = many(&rows);
        // A pie draws only its first row, so it names that row unless a title is set.
        if op == "pie"
            && named
            && !matches!(opts.get("title"), Some(Json::String(t)) if !t.is_empty())
            && let Some((name, _)) = rows.first()
        {
            opts.insert("title".into(), Json::String(name.clone()));
        }
        if op != "radar" {
            refused_names = right_axis_names(&op, opts, &rows.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>());
        }
    } else if cols.len() >= 2 {
        labels = Some(Vec::from_fn(cols[0].values.len(), |r| {
            match format_cell(cols[0].ty, &cell(&cols[0], r), cols[0].format.as_ref()) {
                V::Null => V::str(""),
                x => x,
            }
        }));
        let rows: Vec<(String, Vec<V>)> =
            cols[1..].iter().filter(|c| c.ty == FrameColType::Number).map(|c| (c.name.clone(), num_col(c))).collect();
        v = rows.first().map_or(V::Null, |(_, vs)| list(vs.clone()));
        series = many(&rows);
        refused_names = right_axis_names(&op, opts, &rows.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>());
    } else {
        v = list(num_col(&cols[0]));
        refused_names = right_axis_names(&op, opts, &[cols[0].name.as_str()]);
    }
    // A pie draws one series: more is data it would leave out, so it says so rather than drawing the first.
    if op == "pie"
        && refused_names.is_none()
        && let Some(Json::Array(ss)) = &series
    {
        let what = if by_rows { "rows" } else { "number columns" };
        refused_names = Some(err(
            ErrorCode::Value,
            format!(
                "A pie draws one series, but the data has {} {what}: keep one, or draw a pie for each with facet",
                ss.len()
            ),
        ));
    }
    (labels, series, v, refused_names)
}

/// The most panels a chart draws.
const FACET_CAP: usize = 60;

/// The facet column's place and its groups: each shown value, in first-seen order, with the rows holding it.
type FacetGroups = (usize, Vec<(String, Vec<usize>)>);
fn facet_groups(cols: &[Column], by: &str) -> Result<FacetGroups, V> {
    let Some(fi) = cols.iter().position(|k| k.name == by) else {
        let names: Vec<&str> = cols.iter().map(|k| k.name.as_str()).collect();
        return Err(err(ErrorCode::Ref, format!("The facet {}", crate::frame::column_not_found(by, names))));
    };
    let key_col = &cols[fi];
    let rows = cols.iter().map(|k| k.values.len()).max().unwrap_or(0);
    let mut groups: Vec<(String, Vec<usize>)> = Vec::new();
    for r in 0..rows {
        let key = shown_text(key_col, r, key_col.format.as_ref()).unwrap_or_else(|| "—".to_string());
        match groups.iter().position(|(k, _)| *k == key) {
            Some(g) => groups[g].1.push(r),
            None if groups.len() == FACET_CAP => {
                return Err(err(
                    ErrorCode::Value,
                    format!(
                        "The facet column \"{by}\" has more than {FACET_CAP} different values, and a chart draws at most {FACET_CAP} panels. Pick a column with fewer, or filter the table first"
                    ),
                ));
            }
            None => groups.push((key, vec![r])),
        }
    }
    Ok((fi, groups))
}

/// An XY plot in small multiples: each group's rows plotted as the whole Frame would be (`build_xy`), the facet column
/// left out, every panel on one x range and one y range, and a bubble's size and color scales shared, so the panels
/// compare. Answers the facet payload and the first panel's plot.
fn xy_facet(op: &str, f: &Frame, by: &str, opts: &Obj) -> Result<(Obj, Option<Obj>), V> {
    let (fi, groups) = facet_groups(&f.columns, by)?;
    let mut plots: Vec<(String, Obj)> = Vec::with_capacity(groups.len());
    for (key, rs) in &groups {
        let cols: Vec<Column> = f
            .columns
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != fi)
            .map(|(_, k)| Column { values: rs.iter().map(|&r| cell(k, r)).collect(), raw: None, ..k.clone() })
            .collect();
        let sub = Cv::Frame(Rc::new(Frame { columns: cols, ..f.clone() }));
        if let Some(xy) = build_xy(op, &sub, opts)? {
            plots.push((key.clone(), xy));
        }
    }
    let span = |acc: &mut Option<(f64, f64)>, r: &Json| {
        if let (Some(lo), Some(hi)) = (r.get(0).and_then(Json::as_f64), r.get(1).and_then(Json::as_f64)) {
            *acc = Some(acc.map_or((lo, hi), |(a, b)| (a.min(lo), b.max(hi))));
        }
    };
    let (mut xs, mut ys, mut sr, mut cr) = (None, None, None, None);
    let categorical = plots.iter().any(|(_, xy)| xy.contains_key("xcats"));
    for (_, xy) in &plots {
        for s in xy["series"].as_array().into_iter().flatten() {
            for p in s["points"].as_array().into_iter().flatten() {
                if let (Some(x), false) = (p.get("x").and_then(Json::as_f64), categorical) {
                    span(&mut xs, &json!([x, x]));
                }
                if let Some(y) = p.get("y").and_then(Json::as_f64) {
                    span(&mut ys, &json!([y, y]));
                }
            }
            if let Some(r) = s.get("sRange") {
                span(&mut sr, r);
            }
            if let Some(r) = s.get("cRange") {
                span(&mut cr, r);
            }
        }
    }
    let first = plots.first().map(|(_, xy)| xy.clone());
    let panels: Vec<Json> = plots
        .into_iter()
        .map(|(title, mut xy)| {
            if let Some(Json::Array(ss)) = xy.get_mut("series") {
                for s in ss.iter_mut() {
                    if let (Some(o), Some((lo, hi))) = (s.as_object_mut(), sr) {
                        o.insert("sRange".into(), json!([jn(lo), jn(hi)]));
                    }
                    if let (Some(o), Some((lo, hi))) = (s.as_object_mut(), cr) {
                        o.insert("cRange".into(), json!([jn(lo), jn(hi)]));
                    }
                }
            }
            json!({ "title": title, "payload": Json::Object(xy) })
        })
        .collect();
    let mut facet = Obj::new();
    facet.insert("kind".into(), Json::String("facet".into()));
    facet.insert("by".into(), Json::String(by.to_string()));
    facet.insert("panels".into(), Json::Array(panels));
    if let Some((lo, hi)) = xs.filter(|(lo, hi)| hi > lo) {
        facet.insert("xrange".into(), json!([jn(lo), jn(hi)]));
    }
    if let Some((lo, hi)) = ys.filter(|(lo, hi)| hi > lo) {
        facet.insert("range".into(), json!([jn(lo), jn(hi)]));
    }
    Ok((facet, first))
}

/// A panel's labels, series and values, as `frame_series` reads them.
type PanelRead = (Option<Vec<V>>, Option<Json>, V);

/// The value range panels share: each value, or with stacking each category's piled sums, and zero.
#[derive(Default)]
struct SharedRange {
    lo: f64,
    hi: f64,
}

impl SharedRange {
    fn take(&mut self, lists: &[&Vec<Option<f64>>], stacked: bool) {
        if !stacked {
            for x in lists.iter().flat_map(|l| l.iter().flatten()) {
                self.hi = self.hi.max(*x);
                self.lo = self.lo.min(*x);
            }
            return;
        }
        for i in 0..lists.iter().map(|l| l.len()).max().unwrap_or(0) {
            let (up, down) = lists.iter().filter_map(|l| *l.get(i)?).fold((0.0f64, 0.0f64), |(up, down), x| {
                if x > 0.0 {
                    (up + x, down)
                } else {
                    (up, down + x)
                }
            });
            self.hi = self.hi.max(up);
            self.lo = self.lo.min(down);
        }
    }

    fn json(&self) -> Option<Json> {
        (self.hi > self.lo).then(|| json!([jn(self.lo), jn(self.hi)]))
    }
}

/// Small multiples: the Frame split by `by` in first-seen order, each group read as the whole chart reads a Frame,
/// less the facet column, under one shared value range (`range`, and `range2` for the series on a right axis) so the
/// panels compare. The first panel's reading stands for the figure's own values, and `opts` takes its spelling of the
/// right axis's series.
fn facet_panels(op: &str, cols: &[Column], by: &str, opts: &mut Obj) -> Result<(Obj, PanelRead), V> {
    let (fi, groups) = facet_groups(cols, by)?;
    // The facet column leaves the panels: within one it holds a single value, which the panel's title says.
    let rest: Vec<&Column> = cols.iter().enumerate().filter(|(i, _)| *i != fi).map(|(_, k)| k).collect();
    let stacked = opts.get("stacked").and_then(Json::as_str).is_some();
    let (mut left, mut right) = (SharedRange::default(), SharedRange::default());
    let mut axes = None;
    let mut panels = Vec::with_capacity(groups.len());
    let mut first = None;
    for (key, rs) in &groups {
        let sub: Vec<Column> = rest
            .iter()
            .map(|k| Column { values: rs.iter().map(|&r| cell(k, r)).collect(), raw: None, ..(*k).clone() })
            .collect();
        let mut o = opts.clone();
        let (l, s, val, refused) = frame_series(op, &sub, &mut o);
        if let Some(e) = refused {
            return Err(e);
        }
        let lists: Vec<(Option<&str>, Vec<Option<f64>>)> = match &s {
            Some(Json::Array(ss)) => ss
                .iter()
                .map(|x| {
                    let vs = x["values"].as_array().map(|a| a.iter().map(Json::as_f64).collect()).unwrap_or_default();
                    (x["name"].as_str(), vs)
                })
                .collect(),
            _ => match &val {
                V::List(xs) => {
                    vec![(None, xs.iter().map(|x| if let V::Num(n) = x { Some(*n) } else { None }).collect())]
                }
                _ => Vec::new(),
            },
        };
        // Every series on the right leaves one axis, which `range` covers.
        let named: Vec<&str> =
            o.get("secondary_y").and_then(Json::as_array).into_iter().flatten().filter_map(Json::as_str).collect();
        let on_right = |n: Option<&str>| n.is_some_and(|n| named.contains(&n));
        let dual = !lists.iter().all(|(n, _)| on_right(*n));
        let side = |r: bool| -> Vec<&Vec<Option<f64>>> {
            lists.iter().filter(|(n, _)| (dual && on_right(*n)) == r).map(|(_, l)| l).collect()
        };
        left.take(&side(false), stacked);
        right.take(&side(true), stacked);
        axes.get_or_insert_with(|| o.get("secondary_y").cloned());
        let mut panel = Obj::new();
        panel.insert("title".into(), Json::String(key.clone()));
        panel.insert("values".into(), jv(&val));
        if let Some(l) = &l {
            panel.insert("labels".into(), Json::Array(l.iter().map(jv).collect()));
        }
        if let Some(s) = &s {
            panel.insert("series".into(), s.clone());
        }
        panels.push(Json::Object(panel));
        first.get_or_insert((l, s, val));
    }
    let mut facet = Obj::new();
    facet.insert("kind".into(), Json::String("facet".into()));
    facet.insert("by".into(), Json::String(by.to_string()));
    facet.insert("panels".into(), Json::Array(panels));
    if let Some(r) = left.json() {
        facet.insert("range".into(), r);
    }
    if let Some(r) = right.json() {
        facet.insert("range2".into(), r);
    }
    match axes.flatten() {
        Some(a) => opts.insert("secondary_y".into(), a),
        None => opts.remove("secondary_y"),
    };
    Ok((facet, first.unwrap_or((None, None, V::Null))))
}

fn chart(c: &mut Call) -> Answer {
    let op = c.field_str("op", "column").to_string();
    let raw = match first(c, "values") {
        Cv::Cube(cube) => Cv::Frame(Rc::new(flat_cube(&cube))),
        Cv::V(V::Err(_)) => Cv::NULL,
        // A table plots as the frame of its columns; one row is a list.
        Cv::V(V::List(rows)) if matches!(rows.first(), Some(V::List(_))) => {
            let rows: Vec<Vec<V>> =
                rows.iter().map(|r| if let V::List(r) = r { r.to_vec() } else { vec![r.clone()] }).collect();
            match <[Vec<V>; 1]>::try_from(rows) {
                Ok([row]) => Cv::V(list(row)),
                Err(rows) => Cv::Frame(Rc::new(super::frames::frame_from_rows(&rows))),
            }
        }
        v => v,
    };
    let refs = read_chart_refs(&first(c, "references"));
    let lit = match c.unwired("options") {
        V::Undef => V::Null,
        v => v,
    };
    let opt_str = match c.read_input("options", lit.clone()) {
        V::Str(s) => Some(s),
        V::Null => None,
        _ => match lit {
            V::Str(s) => Some(s),
            _ => None,
        },
    };
    let mut opts = opt_str.map(|s| parse_chart_options(&s)).unwrap_or_default();
    let (mut labels, mut series, mut payload): (Option<Vec<V>>, Option<Json>, Option<Obj>) = (None, None, None);
    let refs_shown = if refs.is_empty() { Cv::NULL } else { whole(Json::Array(refs.clone())) };
    let mut v = V::Null;
    let mut refused_names: Option<V> = None;
    let mut value_unit: Option<String> = None;
    let mut value_axis_format: Option<&'static str> = None;
    // A date has no height: plotted by position it would draw its serial ([[C137]] datesNeverSerials), refused until a chart draws a date axis for values ([[chart-figure-catalog#Chart]] chartDatesHeld).
    let lone_dates = match &raw {
        Cv::V(v @ (V::List(_) | V::Date(_))) => crate::date_values::holds_date(v),
        Cv::Frame(f) => f.columns.len() == 1 && f.columns[0].ty == FrameColType::Date,
        _ => false,
    };
    let refused = lone_dates.then(|| {
        err(
            ErrorCode::Type,
            "Dates have no height to plot. Put them in a table's first column, where they run along the x axis",
        )
    });
    if XY_OPS.contains(&op.as_str()) || refused.is_some() {
        let facet_by = opts.get("facet").and_then(Json::as_str).map(str::to_string);
        let mut facet_payload: Option<Obj> = None;
        let plot = || match (&facet_by, &raw) {
            (Some(by), Cv::Frame(f)) => xy_facet(&op, f, by, &opts).map(|(facet, first)| {
                facet_payload = Some(facet);
                first
            }),
            _ => build_xy(&op, &raw, &opts),
        };
        let xy = match refused.map_or_else(plot, Err) {
            Ok(xy) => xy,
            Err(e) => {
                for f in ["cachedLabels", "cachedSeries", "cachedPayload", "cachedResult"] {
                    c.show(f, V::Null);
                }
                c.show("cachedError", e.clone());
                c.show("cachedRefs", refs_shown);
                c.show("cachedUnit", V::Null);
                c.show("chartOptions", whole(Json::Object(opts)));
                return Ok(vec![("chart".into(), Cv::from(e))]);
            }
        };
        if let Some(xy) = &xy {
            let Some(s0) = xy["series"].as_array().and_then(|s| s.first()) else {
                return Err(super::err(crate::error_value::ErrorCode::Value, "This chart has no series to draw"));
            };
            let ys = s0["points"]
                .as_array()
                .map(|ps| ps.iter().map(|p| p.get("y").map_or(V::Null, |y| V::Num(json_num(y)))).collect())
                .unwrap_or_default();
            v = list(ys);
            let explicit = op == "bubble" || opts.contains_key("x");
            let axis_name = |k: &str| {
                xy["names"].get(k).and_then(Json::as_str).filter(|n| !n.is_empty()).map(|n| Json::String(n.into()))
            };
            if explicit
                && !opts.contains_key("xlabel")
                && let Some(n) = axis_name("x")
            {
                opts.insert("xlabel".into(), n);
            }
            if (explicit || opts.contains_key("y"))
                && !opts.contains_key("ylabel")
                && let Some(n) = axis_name("y")
            {
                opts.insert("ylabel".into(), n);
            }
        }
        payload = facet_payload.or(xy);
    } else if matches!(&raw, Cv::Frame(f) if !f.columns.is_empty()) {
        let Cv::Frame(f) = &raw else { unreachable!() };
        value_unit = shared_unit(&f.columns);
        value_axis_format = if value_unit.is_none() { shared_axis_format(&f.columns) } else { None };
        match opts.get("facet").and_then(Json::as_str).map(str::to_string) {
            Some(by) if FACET_OPS.contains(&op.as_str()) => match facet_panels(&op, &f.columns, &by, &mut opts) {
                Ok((facet, first)) => {
                    (labels, series, v) = (first.0, first.1, first.2);
                    payload = Some(facet);
                }
                Err(e) => refused_names = Some(e),
            },
            _ => {
                let (l, s, val, refused) = frame_series(&op, &f.columns, &mut opts);
                (labels, series, v, refused_names) = (l, s, val, refused);
            }
        }
    } else if let Cv::V(V::List(items)) = &raw {
        value_unit = list_unit(items);
        v = list(items.iter().map(|x| finite(x).map_or(V::Null, V::Num)).collect());
        refused_names = right_axis_names(&op, &mut opts, &[]);
    } else if let Cv::V(V::Num(_)) = raw {
        v = raw.v().and_then(finite).map_or(V::Null, V::Num);
        refused_names = right_axis_names(&op, &mut opts, &[]);
    }
    if let Some(e) = refused_names {
        for f in ["cachedLabels", "cachedSeries", "cachedPayload", "cachedResult"] {
            c.show(f, V::Null);
        }
        c.show("cachedError", e.clone());
        c.show("cachedRefs", refs_shown);
        c.show("cachedUnit", V::Null);
        c.show("cachedAxisFormat", V::Null);
        c.show("chartOptions", whole(Json::Object(opts)));
        return Ok(vec![("chart".into(), Cv::from(e))]);
    }
    let options = Json::Object(opts.clone());
    let payload_j = payload.map(Json::Object);
    let labels_v = labels.map(list);
    let mut chart = Obj::new();
    chart.insert("__chart".into(), Json::Bool(true));
    chart.insert("op".into(), Json::String(op));
    chart.insert("values".into(), jv(&v));
    chart.insert("series".into(), series.clone().unwrap_or_else(undef));
    chart.insert("labels".into(), labels_v.as_ref().map_or_else(undef, jv));
    chart.insert("payload".into(), payload_j.clone().unwrap_or_else(undef));
    chart.insert("options".into(), options.clone());
    chart.insert("title".into(), Json::String(title(&opts, c, "Chart")));
    if !refs.is_empty() {
        chart.insert("refs".into(), Json::Array(refs));
    }
    c.show("cachedUnit", value_unit.as_deref().map_or(V::Null, V::str));
    if let Some(u) = value_unit {
        chart.insert("unit".into(), Json::String(u));
    }
    c.show("cachedAxisFormat", value_axis_format.map_or(V::Null, V::str));
    if let Some(af) = value_axis_format {
        chart.insert("axisFormat".into(), Json::String(af.to_string()));
    }
    c.show("cachedLabels", labels_v.unwrap_or(V::Null));
    c.show("cachedSeries", series.map_or(Cv::NULL, whole));
    c.show("cachedPayload", payload_j.map_or(Cv::NULL, whole));
    c.show("cachedError", V::Null);
    c.show("cachedRefs", refs_shown);
    c.show("chartOptions", whole(options));
    c.show("cachedResult", v);
    Ok(vec![("chart".into(), whole(Json::Object(chart)))])
}

/// The unit every number column of a chart's table shares, by its display id; none where one has none or two differ.
fn shared_unit(cols: &[Column]) -> Option<String> {
    let mut shared: Option<String> = None;
    for col in cols.iter().filter(|c| c.ty == FrameColType::Number) {
        let id = col.unit.as_ref().and_then(|u| u.get("display")).and_then(Json::as_str)?.to_string();
        match &shared {
            Some(s) if *s != id => return None,
            _ => shared = Some(id),
        }
    }
    shared
}

/// The sensible axis display format every number column of a chart's table shares (currently percent only).
fn shared_axis_format(cols: &[Column]) -> Option<&'static str> {
    let mut saw = false;
    for col in cols.iter().filter(|c| c.ty == FrameColType::Number) {
        let fmt = col.format.as_ref().and_then(|f| f.get("format")).and_then(Json::as_str);
        if fmt != Some("percent") {
            return None;
        }
        saw = true;
    }
    saw.then_some("percent")
}

// ─── Mermaid ────────────────────────────────────────────────────────────────────

fn mermaid(c: &mut Call) -> Answer {
    let lit = match c.unwired("source") {
        V::Undef | V::Null => V::str(""),
        v => v,
    };
    let src = match c.read_input("source", lit) {
        V::Null => V::str(""),
        v => v,
    };
    c.show("cachedSource", src.clone());
    let name = if label(c).is_empty() { "Diagram" } else { label(c) };
    let diagram = json!({ "__mermaid": true, "source": jv(&src), "title": name });
    Ok(vec![("diagram".into(), whole(diagram))])
}

// ─── Gauge ──────────────────────────────────────────────────────────────────────

fn gauge(c: &mut Call) -> Answer {
    let value = c.read_input("value", literal_or(c, "value", V::Null));
    let opts = read_options(c)?;
    let payload = if c.field_str("mode", "dial") == "bar" {
        let target = c.read_input("target", literal_or(c, "target", V::Null));
        let max = match c.read_input("max", literal_or(c, "max", V::Num(100.0))) {
            V::Null => literal_or(c, "max", V::Num(100.0)),
            m => m,
        };
        // A value with a unit shows in it, and a plain Target or Max reads in it, as the KPI reads a plain Prior.
        let ((shown, target, unit), (_, max, _)) = match (kpi_units(&value, &target), kpi_units(&value, &max)) {
            (Ok(t), Ok(m)) => (t, m),
            (Err(e), _) | (_, Err(e)) => return Ok(vec![("chart".into(), Cv::from(e))]),
        };
        let mut p = json!({ "kind": "scale", "style": "bar", "value": jv(&shown), "target": jv(&target), "min": 0, "max": jv(&max) });
        if let Some(u) = unit {
            p["valueUnit"] = Json::String(u);
        }
        p
    } else {
        // A dial reads a fraction of one, so a value's unit has nothing to show on it.
        let shown = match &value {
            V::Unit(_) => shown_number(&value).map_or(V::Null, V::Num),
            v => v.clone(),
        };
        json!({ "kind": "scale", "style": "dial", "value": jv(&shown), "target": null, "min": 0, "max": 1 })
    };
    let title = title(&opts, c, "Gauge");
    c.show("chartOptions", whole(Json::Object(opts.clone())));
    c.show("cachedPayload", whole(payload.clone()));
    let chart = json!({ "__chart": true, "op": "scale", "values": jv(&value), "payload": payload, "options": opts, "title": title });
    Ok(vec![("chart".into(), whole(chart))])
}

// ─── Candlestick ────────────────────────────────────────────────────────────────

fn candlestick(c: &mut Call) -> Answer {
    let frame = first(c, "frame");
    let cols = frame_columns(&frame);
    if cols.is_empty() {
        c.show("cachedChart", V::Null);
        return Ok(vec![("chart".into(), Cv::from(V::Null))]);
    }
    if cols.len() < 4 {
        let e = err(
            ErrorCode::Shape,
            "Candlestick needs Open, High, Low and Close columns (a date column first is optional)",
        );
        c.show("cachedChart", e.clone());
        return Ok(vec![("chart".into(), Cv::from(e))]);
    }
    let at = usize::from(cols.len() >= 5);
    let open = col_numbers(cols.get(at));
    let labels = if at == 1 { col_strings(cols.first()) } else { (1..=open.len()).map(|i| i.to_string()).collect() };
    let close = col_numbers(cols.get(at + 3));
    let payload = json!({
        "kind": "candle",
        "labels": strs(&labels),
        "open": opt_nums(&open),
        "high": opt_nums(&col_numbers(cols.get(at + 1))),
        "low": opt_nums(&col_numbers(cols.get(at + 2))),
        "close": opt_nums(&close),
    });
    let opts = read_options(c)?;
    let chart = json!({
        "__chart": true, "op": "candle", "values": close.iter().flatten().map(|n| jn(*n)).collect::<Vec<_>>(), "payload": payload,
        "options": opts, "title": title(&opts, c, "Candlestick"),
    });
    c.show("chartOptions", whole(Json::Object(opts)));
    c.show("cachedChart", whole(chart.clone()));
    Ok(vec![("chart".into(), whole(chart))])
}

// ─── Merge Plots ────────────────────────────────────────────────────────────────

/// A field of plain data, `None` where it is missing or `undefined`.
fn field<'a>(o: &'a Json, k: &str) -> Option<&'a Json> {
    o.get(k).filter(|v| v.get("__undef").is_none())
}

/// `typeof v === "number"`: a JSON number or a tagged one.
fn is_number(j: &Json) -> bool {
    j.is_number() || j.get("__nf").is_some()
}

fn json_truthy(j: &Json) -> bool {
    match j {
        Json::Null => false,
        Json::Bool(b) => *b,
        Json::String(s) => !s.is_empty(),
        Json::Number(n) => n.as_f64() != Some(0.0),
        Json::Object(o) if o.contains_key("__undef") => false,
        Json::Object(o) => !matches!(o.get("__nf").and_then(Json::as_str), Some("nan" | "-0")),
        Json::Array(_) => true,
    }
}

/// `String(v)` of a field of plain data.
fn json_text(j: Option<&Json>) -> String {
    match j {
        None => "undefined".into(),
        Some(Json::String(s)) => s.clone(),
        Some(Json::Null) => "null".into(),
        Some(n) if is_number(n) => number_to_string(json_num(n)),
        Some(Json::Bool(b)) => b.to_string(),
        Some(Json::Array(a)) => {
            a.iter().map(|x| if x.is_null() { String::new() } else { json_text(Some(x)) }).collect::<Vec<_>>().join(",")
        }
        Some(_) => "[object Object]".into(),
    }
}

fn or_undef(j: Option<&Json>) -> Json {
    j.cloned().unwrap_or_else(undef)
}

const PLANAR_OPS: [&str; 7] = ["line", "area", "column", "bar", "scatter", "xyline", "bubble"];
const OVERLAY_KEYS: [&str; 14] = [
    "title",
    "xlabel",
    "ylabel",
    "grid",
    "aspect",
    "yscale",
    "xmin",
    "xmax",
    "ymin",
    "ymax",
    "maxgap",
    "linewidth",
    "fontsize",
    "legend_pos",
];

fn merge_plots(c: &mut Call) -> Answer {
    let mut opts = read_options(c)?;
    opts.retain(|k, _| OVERLAY_KEYS.contains(&k.as_str()));
    let keys: Vec<String> = c
        .sockets
        .iter()
        .map(|s| s.key.clone())
        .filter(|k| k.len() > 1 && k.starts_with('p') && k[1..].bytes().all(|b| b.is_ascii_digit()))
        .collect();
    let mut sources: Vec<(Rc<Json>, usize)> = Vec::new();
    let mut refusal: Option<V> = None;
    for (i, key) in keys.iter().enumerate() {
        let Cv::Json(cv) = first(c, key) else { continue };
        if cv.get("__chart") != Some(&Json::Bool(true)) {
            continue;
        }
        let op = field(&cv, "op");
        if !op.and_then(Json::as_str).is_some_and(|o| PLANAR_OPS.contains(&o)) {
            refusal.get_or_insert_with(|| {
                err(
                    ErrorCode::Type,
                    format!("Plot {} is a {} chart, which has no x/y plane to overlay", i + 1, json_text(op)),
                )
            });
            continue;
        }
        if field(&cv, "payload").and_then(|p| p.get("kind")) == Some(&json!("facet")) {
            refusal.get_or_insert_with(|| {
                err(
                    ErrorCode::Type,
                    format!("Plot {} is split into panels by facet, which has no one x/y plane to overlay", i + 1),
                )
            });
            continue;
        }
        sources.push((cv, i + 1));
    }
    let payload = match refusal {
        Some(e) => Err(e),
        None if sources.iter().any(|(cv, _)| is_xy(cv)) => merge_xy(&sources),
        None => Ok(merge_overlay(&sources)),
    };
    let payload = match payload {
        Ok(p) => p,
        Err(e) => {
            c.show("chartOptions", whole(Json::Object(opts)));
            c.show("cachedChart", e.clone());
            return Ok(vec![("chart".into(), Cv::from(e))]);
        }
    };
    let refs: Vec<Json> = sources
        .iter()
        .flat_map(|(cv, _)| field(cv, "refs").and_then(Json::as_array).cloned().unwrap_or_default())
        .collect();
    let mut chart = Obj::new();
    chart.insert("__chart".into(), Json::Bool(true));
    chart.insert("op".into(), json!("overlay"));
    chart.insert("values".into(), Json::Null);
    chart.insert("payload".into(), payload);
    chart.insert("options".into(), Json::Object(opts.clone()));
    chart.insert("title".into(), Json::String(title(&opts, c, "Merged Plot")));
    if !refs.is_empty() {
        chart.insert("refs".into(), Json::Array(refs));
    }
    let chart = whole(Json::Object(chart));
    c.show("chartOptions", whole(Json::Object(opts)));
    c.show("cachedChart", chart.clone());
    Ok(vec![("chart".into(), chart)])
}

fn is_xy(cv: &Json) -> bool {
    field(cv, "payload").and_then(|p| p.get("kind")) == Some(&json!("xy"))
}

/// Labelled series move onto the union of every source's labels (a label repeated within one source keeps a slot
/// per repeat); an unlabelled one stays by position.
fn merge_overlay(sources: &[(Rc<Json>, usize)]) -> Json {
    let mut labels: Vec<Json> = Vec::new();
    let mut slots: HashMap<String, Vec<usize>> = HashMap::new();
    let slot_maps: Vec<Option<Vec<usize>>> = sources
        .iter()
        .map(|(cv, _)| {
            let ls = field(cv, "labels").and_then(Json::as_array).filter(|l| !l.is_empty())?;
            let mut seen: HashMap<String, usize> = HashMap::new();
            Some(
                ls.iter()
                    .map(|l| {
                        let key = l.to_string();
                        let k = seen.get(&key).copied().unwrap_or(0);
                        seen.insert(key.clone(), k + 1);
                        let at = slots.entry(key).or_default();
                        if at.len() <= k {
                            at.push(labels.len());
                            labels.push(l.clone());
                        }
                        at[k]
                    })
                    .collect(),
            )
        })
        .collect();
    let mut series: Vec<Json> = Vec::new();
    for (i, (cv, _)) in sources.iter().enumerate() {
        let o = field(cv, "options");
        let opt = |k: &str| o.and_then(|o| field(o, k));
        let mut style = Obj::new();
        style.insert("color".into(), opt("color").filter(|c| json_truthy(c)).cloned().unwrap_or_else(undef));
        for k in ["markersize", "linewidth", "alpha", "marker"] {
            style.insert(k.into(), or_undef(opt(k)));
        }
        let place = |values: Option<&Json>| -> Json {
            let Some(to) = &slot_maps[i] else { return or_undef(values) };
            let mut out = vec![Json::Null; labels.len()];
            for (j, v) in values.and_then(Json::as_array).into_iter().flatten().enumerate() {
                if j < to.len() {
                    out[to[j]] = v.clone();
                }
            }
            Json::Array(out)
        };
        let right = opt("secondary_y");
        let mut push = |name: Json, values: Json| {
            let on_right = match right {
                Some(Json::Bool(b)) => *b,
                Some(Json::Array(names)) => names.contains(&name),
                _ => false,
            };
            let mut s = Obj::new();
            s.insert("name".into(), name);
            s.insert("kind".into(), or_undef(field(cv, "op")));
            s.insert("values".into(), values);
            s.extend(style.clone());
            if on_right {
                s.insert("secondary".into(), Json::Bool(true));
            }
            series.push(Json::Object(s));
        };
        let title_or_blank = || field(cv, "title").filter(|t| !t.is_null()).cloned().unwrap_or_else(|| json!(""));
        let values = field(cv, "values");
        match field(cv, "series").and_then(Json::as_array).filter(|s| !s.is_empty()) {
            Some(ss) => {
                for s in ss {
                    push(or_undef(field(s, "name")), place(field(s, "values")));
                }
            }
            None if values.is_some_and(Json::is_array) => push(title_or_blank(), place(values)),
            None if values.is_some_and(is_number) => push(title_or_blank(), place(Some(&json!([values.cloned()])))),
            None => {}
        }
    }
    json!({ "kind": "overlay", "series": series, "labels": if labels.is_empty() { undef() } else { Json::Array(labels) } })
}

/// One plot's series on the shared plane: `(series, xcats, xDate)`.
type XySource = (Vec<Json>, Option<Json>, Option<Json>);

/// One Merge Plots source as XY series on a shared numeric plane, its own options as each series' style.
fn source_as_xy(cv: &Json, plot_no: usize) -> Result<XySource, V> {
    let empty = json!({});
    let o = field(cv, "options").unwrap_or(&empty);
    let style = |many: bool| {
        let mut st = Obj::new();
        if let Some(col) = field(o, "color").filter(|c| json_truthy(c) && !many) {
            st.insert("color".into(), col.clone());
        }
        for k in ["markersize", "linewidth", "alpha"] {
            if let Some(v) = field(o, k) {
                st.insert(k.into(), v.clone());
            }
        }
        st
    };
    if is_xy(cv) {
        let p = field(cv, "payload").unwrap_or(&empty);
        let ss = field(p, "series").and_then(Json::as_array).cloned().unwrap_or_default();
        let many = ss.len() > 1;
        let st = style(many);
        let title = field(cv, "title").filter(|t| json_truthy(t));
        let series = ss
            .into_iter()
            .map(|s| {
                let mut s = s.as_object().cloned().unwrap_or_default();
                let own = s.get("name").filter(|v| v.get("__undef").is_none()).cloned();
                let name = if many { own } else { title.cloned().or(own) };
                s.extend(st.clone());
                s.insert("name".into(), name.filter(|n| !n.is_null()).unwrap_or_else(|| json!("")));
                Json::Object(s)
            })
            .collect();
        return Ok((series, field(p, "xcats").cloned(), field(p, "xDate").cloned()));
    }
    let op = field(cv, "op");
    if let Some(o @ ("column" | "bar")) = op.and_then(Json::as_str) {
        return Err(err(
            ErrorCode::Type,
            format!("Plot {plot_no} is a {o} chart; bars can't share an x/y plane with a scatter or XY line"),
        ));
    }
    if field(o, "secondary_y").is_some_and(|r| r.as_bool() != Some(false)) {
        return Err(err(
            ErrorCode::Value,
            format!("Plot {plot_no} puts series on a right axis, which an x/y plane with a scatter or XY line has no room for; take secondary_y off it"),
        ));
    }
    let labels = field(cv, "labels").and_then(Json::as_array).filter(|l| !l.is_empty());
    if labels.is_some_and(|l| !l.iter().all(Json::is_number)) {
        return Err(err(
            ErrorCode::Type,
            format!(
                "Plot {plot_no} plots against text labels, so it can't share an x/y plane with a scatter or XY line"
            ),
        ));
    }
    let x_at = |i: usize| match labels {
        Some(l) => l.get(i).cloned().unwrap_or_else(undef),
        None => jn((i + 1) as f64),
    };
    let to_points = |vals: Option<&Json>| -> Json {
        Json::Array(
            vals.and_then(Json::as_array)
                .into_iter()
                .flatten()
                .enumerate()
                .map(|(i, v)| if v.is_number() { json!({ "x": x_at(i), "y": v }) } else { Json::Null })
                .collect(),
        )
    };
    let title_or_blank = || field(cv, "title").filter(|t| !t.is_null()).cloned().unwrap_or_else(|| json!(""));
    let values = field(cv, "values");
    let raw: Vec<(Json, Json)> = match field(cv, "series").and_then(Json::as_array).filter(|s| !s.is_empty()) {
        Some(ss) => ss.iter().map(|s| (or_undef(field(s, "name")), to_points(field(s, "values")))).collect(),
        None if values.is_some_and(Json::is_array) => vec![(title_or_blank(), to_points(values))],
        None if values.is_some_and(is_number) => vec![(title_or_blank(), to_points(Some(&json!([values.cloned()]))))],
        None => Vec::new(),
    };
    let st = style(raw.len() > 1);
    let marker = field(o, "marker").filter(|m| !m.is_null()).cloned().unwrap_or(Json::Bool(false));
    let series = raw
        .into_iter()
        .map(|(name, points)| {
            let mut s = Obj::new();
            s.insert("name".into(), name);
            s.insert("points".into(), points);
            s.insert("line".into(), json!("solid"));
            s.insert("marker".into(), marker.clone());
            s.extend(st.clone());
            Json::Object(s)
        })
        .collect();
    Ok((series, None, None))
}

/// Text x values are indices into their own plot's categories, so they move onto one shared list; text beside
/// numbers has no one x axis.
fn merge_xy(sources: &[(Rc<Json>, usize)]) -> Result<Json, V> {
    let mut got: Vec<(usize, XySource)> = Vec::new();
    for (cv, plot_no) in sources {
        let g = source_as_xy(cv, *plot_no)?;
        let drawn =
            g.0.iter()
                .any(|s| s.get("points").and_then(Json::as_array).is_some_and(|ps| ps.iter().any(|p| !p.is_null())));
        if drawn {
            got.push((*plot_no, g));
        }
    }
    let has_cats = |g: &XySource| g.1.as_ref().is_some_and(json_truthy);
    let text_x = got.iter().find(|(_, g)| has_cats(g));
    let num_x = got.iter().find(|(_, g)| !has_cats(g));
    if let (Some((t, _)), Some((n, _))) = (text_x, num_x) {
        return Err(err(
            ErrorCode::Type,
            format!("Plot {t} plots against text x values and plot {n} against numbers, so they have no one x axis"),
        ));
    }
    let mut xcats: Vec<Json> = Vec::new();
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut series: Vec<Json> = Vec::new();
    for (_, (ss, cats, _)) in &got {
        let Some(cats) = cats.as_ref().filter(|c| json_truthy(c)) else {
            series.extend(ss.iter().cloned());
            continue;
        };
        let to: Vec<usize> = cats
            .as_array()
            .into_iter()
            .flatten()
            .map(|c| {
                *at.entry(c.to_string()).or_insert_with(|| {
                    xcats.push(c.clone());
                    xcats.len() - 1
                })
            })
            .collect();
        for s in ss {
            let mut s = s.as_object().cloned().unwrap_or_default();
            let points: Vec<Json> = s
                .get("points")
                .and_then(Json::as_array)
                .into_iter()
                .flatten()
                .map(|p| {
                    if p.is_null() {
                        return Json::Null;
                    }
                    let mut p = p.as_object().cloned().unwrap_or_default();
                    let x = p.get("x").map_or(f64::NAN, json_num);
                    if x >= 0.0 && x.fract() == 0.0 && (x as usize) < to.len() {
                        p.insert("x".into(), jn(to[x as usize] as f64));
                    }
                    Json::Object(p)
                })
                .collect();
            s.insert("points".into(), Json::Array(points));
            series.push(Json::Object(s));
        }
    }
    let axis_name = |k: &str| {
        let all: Vec<Option<&Json>> = sources
            .iter()
            .map(|(cv, _)| {
                if is_xy(cv) {
                    field(cv, "payload").and_then(|p| p.get("names")).and_then(|n| field(n, k))
                } else {
                    None
                }
            })
            .collect();
        all[0].filter(|a| all.iter().all(|n| *n == Some(*a)) && json_truthy(a)).cloned()
    };
    let mut names = Obj::new();
    for k in ["x", "y"] {
        if let Some(n) = axis_name(k) {
            names.insert(k.into(), n);
        }
    }
    let mut p = Obj::new();
    p.insert("kind".into(), json!("xy"));
    p.insert("series".into(), Json::Array(series));
    if text_x.is_some() {
        p.insert("xcats".into(), Json::Array(xcats));
    }
    p.insert("names".into(), Json::Object(names));
    if !got.is_empty() && got.iter().all(|(_, g)| g.2.as_ref().is_some_and(json_truthy)) {
        p.insert("xDate".into(), Json::Bool(true));
    }
    Ok(Json::Object(p))
}

// ─── Histogram ──────────────────────────────────────────────────────────────────

/// A bin count below 1, or not a number, has no histogram.
fn bin_count(k: &V) -> Result<f64, V> {
    match k {
        V::Num(n) if n.is_finite() && n.floor() >= 1.0 => Ok(*n),
        _ => Err(err(ErrorCode::Domain, "Bins must be 1 or more")),
    }
}

/// The lower edges over `[min, max]` (min < max), and each value's bin by them, the last closed.
pub(crate) fn equal_width_bins(min: f64, max: f64, bins: usize) -> (Vec<f64>, impl Fn(f64) -> usize) {
    let w = (max - min) / bins as f64;
    let edges: Vec<f64> = Vec::from_fn(bins, |i| min + i as f64 * w);
    let e = edges.clone();
    let idx = move |v: f64| {
        let f = ((v - min) / w).floor();
        let top = (bins - 1) as f64;
        let mut i = (if f < 0.0 {
            0.0
        } else if f > top {
            top
        } else {
            f
        }) as usize;
        if i > 0 && v < e[i] {
            i -= 1;
        } else if i + 1 < bins && v >= e[i + 1] {
            i += 1;
        }
        i
    };
    (edges, idx)
}

fn bins_of(k: f64) -> usize {
    k.floor().clamp(1.0, 100.0) as usize
}

fn extent(nums: &[f64]) -> (f64, f64) {
    nums.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
        (if *v < lo { *v } else { lo }, if *v > hi { *v } else { hi })
    })
}

fn histogram_bins(vals: &[V], k: &V) -> Result<Vec<f64>, V> {
    let nums: Vec<f64> = vals.iter().filter_map(finite).collect();
    let bins = bins_of(bin_count(k)?);
    if nums.is_empty() {
        return Ok(Vec::new());
    }
    let (min, max) = extent(&nums);
    let mut counts = vec![0.0; bins];
    if min == max {
        counts[0] = nums.len() as f64;
        return Ok(counts);
    }
    let (_, idx) = equal_width_bins(min, max, bins);
    for x in nums {
        counts[idx(x)] += 1.0;
    }
    Ok(counts)
}

/// `counts[yBin][xBin]` and each axis' lower edges.
type Histogram2d = (Vec<Vec<f64>>, Vec<f64>, Vec<f64>);

/// A bin edge as a value axis writes it: three significant figures, with K, M, B, T above a thousand (`compactTick`).
fn compact_edge(n: f64) -> String {
    let r = crate::unit_value::to_precision(n, 3);
    let (scale, suffix) =
        [(1e12, "T"), (1e9, "B"), (1e6, "M"), (1e3, "K")].into_iter().find(|(s, _)| r.abs() >= *s).unwrap_or((1.0, ""));
    format!("{}{suffix}", number_to_string(crate::unit_value::to_precision(r / scale, 3)))
}

/// Each bin's range under its column (`4.5K–88K`), in the values' unit when they share one: a prefix unit on both ends
/// (`$4.5K–$88K`), any other after the range (`1–2 km`). One value in every bin labels the first bin with it.
fn histogram_labels(vals: &[V], bins: usize, unit: Option<&str>) -> Vec<String> {
    let nums: Vec<f64> = vals.iter().filter_map(finite).collect();
    if nums.is_empty() {
        return Vec::new();
    }
    let (label, prefix) = unit.map_or(("", false), crate::card_helpers::unit_label);
    let end = |n: f64| {
        let t = compact_edge(n);
        match t.strip_prefix('-') {
            Some(rest) if prefix => format!("-{label}{rest}"),
            _ if prefix => format!("{label}{t}"),
            _ => t,
        }
    };
    let tail = if prefix { "" } else { label };
    let (min, max) = extent(&nums);
    if min == max {
        return Vec::from_fn(bins, |i| if i == 0 { format!("{}{tail}", end(min)) } else { String::new() });
    }
    let (edges, _) = equal_width_bins(min, max, bins);
    Vec::from_fn(bins, |i| {
        let hi = edges.get(i + 1).copied().unwrap_or(max);
        format!("{}–{}{tail}", end(edges[i]), end(hi))
    })
}

fn histogram2d(xs: &[V], ys: &[V], kx: &V, ky: &V) -> Result<Option<Histogram2d>, V> {
    let (kx, ky) = (bin_count(kx)?, bin_count(ky)?);
    let (px, py): (Vec<f64>, Vec<f64>) = xs.iter().zip(ys).filter_map(|(x, y)| Some((finite(x)?, finite(y)?))).unzip();
    if px.is_empty() {
        return Ok(None);
    }
    type Axis = (Vec<f64>, Box<dyn Fn(f64) -> usize>);
    let axis = |nums: &[f64], k: f64| -> Axis {
        let (min, max) = extent(nums);
        if min == max {
            return (vec![min], Box::new(|_| 0));
        }
        let (edges, idx) = equal_width_bins(min, max, bins_of(k));
        (edges, Box::new(idx))
    };
    let ((xe, xi), (ye, yi)) = (axis(&px, kx), axis(&py, ky));
    let mut counts = vec![vec![0.0; xe.len()]; ye.len()];
    for (x, y) in px.iter().zip(&py) {
        counts[yi(*y)][xi(*x)] += 1.0;
    }
    Ok(Some((counts, xe, ye)))
}

fn list_of(v: V) -> Vec<V> {
    match v {
        V::List(items) => items.to_vec(),
        V::Null => Vec::new(),
        v => vec![v],
    }
}

fn histogram(c: &mut Call) -> Answer {
    let xs = list_of(first_v(c, "values"));
    let kx = read_role(c, "bins", &Role::Setting(V::Num(10.0)));
    let mut opts = read_options(c)?;
    // One series of bin counts: no second axis to put it on, and no rows to slide over.
    opts.remove("secondary_y");
    opts.remove("brush");
    let title = title(&opts, c, "Histogram");
    c.show("chartOptions", whole(Json::Object(opts.clone())));
    if c.field_str("mode", "1d") == "2d" {
        let ys = list_of(first_v(c, "y"));
        let ky = read_role(c, "ybins", &Role::Setting(V::Num(10.0)));
        c.show("cachedResult", V::Null);
        let h = match histogram2d(&xs, &ys, &kx, &ky) {
            Ok(h) => h,
            Err(e) => {
                c.show("cachedChart", V::Null);
                return Ok(vec![("chart".into(), Cv::from(e))]);
            }
        };
        let edge = |v: &f64| Json::String(number_to_string(crate::unit_value::to_precision(*v, 3)));
        let (z, rows, cols) = match &h {
            Some((counts, xe, ye)) => (
                counts.iter().map(|r| Json::Array(r.iter().map(|n| jn(*n)).collect())).collect(),
                ye.iter().map(edge).collect(),
                xe.iter().map(edge).collect(),
            ),
            None => (Vec::new(), Vec::new(), Vec::new()),
        };
        let mut options = Obj::new();
        options.insert("origin".into(), json!("lower"));
        options.insert("aspect".into(), json!("auto"));
        options.extend(opts);
        let chart = json!({
            "__chart": true, "op": "heatmap", "values": null, "payload": { "kind": "heatmap", "z": z, "rows": rows, "cols": cols },
            "options": options, "title": title,
        });
        c.show("cachedChart", if h.is_some() { whole(chart.clone()) } else { Cv::NULL });
        return Ok(vec![("chart".into(), whole(chart))]);
    }
    let counts = match histogram_bins(&xs, &kx) {
        Ok(counts) => counts,
        Err(e) => {
            c.show("cachedResult", V::Null);
            c.show("cachedChart", V::Null);
            return Ok(vec![("chart".into(), Cv::from(e))]);
        }
    };
    c.show("cachedResult", list(counts.iter().map(|n| V::Num(*n)).collect()));
    let labels = histogram_labels(&xs, counts.len(), list_unit(&xs).as_deref());
    let mut chart = json!({
        "__chart": true, "op": "column", "values": counts.iter().map(|n| jn(*n)).collect::<Vec<_>>(), "options": opts, "title": title,
    });
    if !labels.is_empty() {
        chart["labels"] = json!(labels);
    }
    let chart = whole(chart);
    c.show("cachedChart", chart.clone());
    Ok(vec![("chart".into(), chart)])
}

// ─── KPI ────────────────────────────────────────────────────────────────────────

fn kpi(c: &mut Call) -> Answer {
    let value = c.read_input("value", literal_or(c, "value", V::Null));
    let prev = c.read_input("prev", literal_or(c, "prev", V::Null));
    let opts = read_options(c)?;
    let unit = match c.unwired("unit") {
        V::Undef | V::Null => V::str(""),
        u => u,
    };
    let good_up = !matches!(literal_or(c, "goodUp", V::Num(1.0)), V::Num(n) if n == 0.0);
    // The card is unit-aware: the value shows in its own unit, a plain Prior is read in it, and a Prior with a unit
    // converts into it (a Prior of another dimension is #UNIT!, never a change between a cost and a count).
    let (value, prev, value_unit) = match kpi_units(&value, &prev) {
        Ok(x) => x,
        Err(e) => {
            c.show("cachedPayload", V::Null);
            c.show("cachedError", e.clone());
            return Ok(vec![("chart".into(), Cv::from(e))]);
        }
    };
    c.show("cachedError", V::Null);
    let mut payload =
        json!({ "kind": "kpi", "value": jv(&value), "prev": jv(&prev), "unit": jv(&unit), "goodUp": good_up });
    if let Some(u) = value_unit {
        payload["valueUnit"] = Json::String(u);
    }
    c.show("chartOptions", whole(Json::Object(opts.clone())));
    c.show("cachedPayload", whole(payload.clone()));
    let chart = json!({ "__chart": true, "op": "kpi", "values": jv(&value), "payload": payload, "options": opts, "title": title(&opts, c, "KPI") });
    Ok(vec![("chart".into(), whole(chart))])
}

/// The KPI's value and Prior as numbers in the value's display unit, with that unit's id. A value with no unit
/// takes a Prior's, as 5 + 2 km is 7 km.
/// A unit value's number as its own unit reads it (`0.75 km` is 0.75, not its 750 base metres).
fn shown_number(v: &V) -> Option<f64> {
    super::measure::Measure::of_value(v).map(|(base, m)| m.shown(base))
}

fn kpi_units(value: &V, prev: &V) -> Result<(V, V, Option<String>), V> {
    use super::measure::{meet, Measure};
    let read = |v: &V| match v {
        V::Unit(_) => Measure::of_value(v),
        _ => None,
    };
    let (vm, pm) = (read(value), read(prev));
    if vm.is_none() && pm.is_none() {
        return Ok((value.clone(), prev.clone(), None));
    }
    let none = Measure::none();
    let m = meet(vm.as_ref().map_or(&none, |x| &x.1), pm.as_ref().map_or(&none, |x| &x.1), "Prior")?;
    let id = match value {
        V::Unit(u) => u.display.clone(),
        _ => match prev {
            V::Unit(u) => u.display.clone(),
            _ => None,
        },
    };
    let shown = |v: &V, read: &Option<(f64, Measure)>| match read {
        Some((base, _)) => V::Num(m.shown(*base)),
        None => v.clone(),
    };
    Ok((shown(value, &vm), shown(prev, &pm), id))
}

// ─── The frame-fed figures ──────────────────────────────────────────────────────

/// A figure's chart, shown on the card and answered.
pub(super) fn figure(c: &mut Call, op: &str, values: Json, payload: Json, opts: Obj, dflt: &str) -> Answer {
    let chart = json!({ "__chart": true, "op": op, "values": values, "payload": payload, "options": opts, "title": title(&opts, c, dflt) });
    c.show("chartOptions", whole(Json::Object(opts)));
    let chart = whole(chart);
    c.show("cachedChart", chart.clone());
    Ok(vec![("chart".into(), chart)])
}

fn known(xs: &[Option<f64>]) -> Json {
    Json::Array(xs.iter().flatten().map(|n| jn(*n)).collect())
}

fn proportion(c: &mut Call) -> Answer {
    let frame = first(c, "frame");
    let cols = frame_columns(&frame);
    let names = col_strings(cols.first());
    let values: Vec<f64> = col_numbers(cols.get(1).or(cols.first())).into_iter().map(|x| x.unwrap_or(0.0)).collect();
    let opts = read_options(c)?;
    let layout = if c.field_str("op", "treemap") == "waffle" { "waffle" } else { "treemap" };
    let values = Json::Array(values.iter().map(|n| jn(*n)).collect());
    let payload = json!({ "kind": "proportion", "layout": layout, "names": strs(&names), "values": values });
    figure(c, "proportion", values, payload, opts, "Proportion")
}

/// Repeated from-to pairs summed into one flow.
fn merge_flows(sources: &[String], targets: &[String], values: &[f64]) -> (Vec<String>, Vec<String>, Vec<f64>) {
    let mut at: HashMap<(String, String), usize> = HashMap::new();
    let (mut s, mut t, mut v) = (Vec::new(), Vec::new(), Vec::new());
    for (i, src) in sources.iter().enumerate() {
        let tgt = targets.get(i).cloned().unwrap_or_default();
        let val = values.get(i).copied().unwrap_or(0.0);
        if let Some(&j) = at.get(&(src.clone(), tgt.clone())) {
            v[j] += val;
            continue;
        }
        at.insert((src.clone(), tgt.clone()), v.len());
        s.push(src.clone());
        t.push(tgt);
        v.push(val);
    }
    (s, t, v)
}

type Flows = (Vec<String>, Vec<String>, Vec<f64>);

/// A flow that would close a loop is dropped and counted.
fn acyclic_flows((sources, targets, values): Flows) -> (Flows, usize) {
    // Names as indices and one stamped visit list, and no walk where nothing can reach the source ([[engineering#Performance]] linearWork).
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut adj: Vec<Vec<usize>> = Vec::new();
    let mut fed: Vec<bool> = Vec::new();
    let mut edges: std::collections::HashSet<(usize, usize)> = std::collections::HashSet::new();
    let (mut seen, mut walk): (Vec<u32>, u32) = (Vec::new(), 0);
    let (mut s, mut t, mut v, mut dropped) = (Vec::new(), Vec::new(), Vec::new(), 0);
    for ((src, tgt), val) in sources.into_iter().zip(targets).zip(values) {
        if src.is_empty() || tgt.is_empty() || src == tgt || val.is_nan() || val <= 0.0 {
            s.push(src);
            t.push(tgt);
            v.push(val);
            continue;
        }
        let mut id = |name: &str| {
            let next = ids.len();
            let k = *ids.entry(name.to_owned()).or_insert(next);
            if k == adj.len() {
                adj.push(Vec::new());
                fed.push(false);
                seen.push(0);
            }
            k
        };
        let (a, b) = (id(&src), id(&tgt));
        let closes = fed[a] && !adj[b].is_empty() && !edges.contains(&(a, b)) && {
            walk += 1;
            let mut stack = vec![b];
            let mut hit = false;
            while let Some(n) = stack.pop() {
                if n == a {
                    hit = true;
                    break;
                }
                if seen[n] != walk {
                    seen[n] = walk;
                    stack.extend(&adj[n]);
                }
            }
            hit
        };
        if closes {
            dropped += 1;
            continue;
        }
        if edges.insert((a, b)) {
            adj[a].push(b);
        }
        fed[b] = true;
        s.push(src);
        t.push(tgt);
        v.push(val);
    }
    ((s, t, v), dropped)
}

fn sankey(c: &mut Call) -> Answer {
    let frame = first(c, "frame");
    let cols = frame_columns(&frame);
    let amounts: Vec<f64> = col_numbers(cols.get(2)).into_iter().map(|x| x.unwrap_or(0.0)).collect();
    let flows = merge_flows(&col_strings(cols.first()), &col_strings(cols.get(1)), &amounts);
    let opts = read_options(c)?;
    let ((sources, targets, values), dropped) = acyclic_flows(flows);
    c.show("droppedLoops", V::Num(dropped as f64));
    c.show("chartOptions", whole(Json::Object(opts.clone())));
    let drawable = sources
        .iter()
        .zip(&targets)
        .zip(&values)
        .any(|((s, t), v)| !s.is_empty() && !t.is_empty() && s != t && *v > 0.0);
    if dropped > 0 && !drawable {
        c.show("cachedPayload", V::Null);
        return Ok(vec![(
            "chart".into(),
            Cv::from(err(ErrorCode::Shape, "The flows form a loop; a Sankey needs a direction")),
        )]);
    }
    let values = Json::Array(values.iter().map(|n| jn(*n)).collect());
    let payload = json!({ "kind": "sankey", "sources": strs(&sources), "targets": strs(&targets), "values": values });
    c.show("cachedPayload", whole(payload.clone()));
    let chart = json!({ "__chart": true, "op": "sankey", "values": values, "payload": payload, "options": opts, "title": title(&opts, c, "Sankey") });
    Ok(vec![("chart".into(), whole(chart))])
}

/// The most rows, and the most columns, a Heatmap draws.
const HEATMAP_MAX: usize = 400;

/// A heatmap's grid: `z[r][c]`, the row names and the column names.
type Grid = (Vec<Vec<Option<f64>>>, Vec<String>, Vec<String>);

fn index_names(n: usize) -> Vec<String> {
    (1..=n).map(|i| i.to_string()).collect()
}

/// The number columns are the heat columns; a first column that is not numbers names the rows.
fn heatmap_from_columns(cols: &[Column]) -> Grid {
    let named = cols.len() >= 2 && cols[0].ty != FrameColType::Number;
    let data: Vec<&Column> = cols[usize::from(named)..].iter().filter(|c| c.ty == FrameColType::Number).collect();
    let n_rows = data.iter().map(|c| c.values.len()).max().unwrap_or(0);
    let z = Vec::from_fn(n_rows, |r| data.iter().map(|col| col.values.get(r).and_then(finite)).collect());
    let mut rows: Vec<String> =
        if named { col_strings(cols.first()).into_iter().take(n_rows).collect() } else { index_names(n_rows) };
    rows.resize(n_rows, String::new());
    (z, rows, data.iter().map(|c| c.name.clone()).collect())
}

/// A plain table plots as it stands, rows and columns numbered; a list is one row.
fn heatmap_from_table(t: &[V]) -> Grid {
    let rows: Vec<Vec<V>> = if !t.is_empty() && t.iter().all(|r| matches!(r, V::List(_))) {
        t.iter().map(|r| if let V::List(r) = r { r.to_vec() } else { Vec::new() }).collect()
    } else {
        vec![t.to_vec()]
    };
    let n_cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    let z = rows.iter().map(|r| Vec::from_fn(n_cols, |c| r.get(c).and_then(finite))).collect();
    (z, index_names(rows.len()), index_names(n_cols))
}

fn clip_heatmap((z, rows, cols): Grid) -> Json {
    let (n_r, n_c) = (z.len(), cols.len());
    let cut = n_r > HEATMAP_MAX || n_c > HEATMAP_MAX;
    let z: Vec<Json> = if cut {
        z.iter().take(HEATMAP_MAX).map(|r| opt_nums(&r[..r.len().min(HEATMAP_MAX)])).collect()
    } else {
        z.iter().map(|r| opt_nums(r)).collect()
    };
    let mut p = Obj::new();
    p.insert("kind".into(), json!("heatmap"));
    p.insert("z".into(), Json::Array(z));
    p.insert("rows".into(), strs(&rows[..rows.len().min(HEATMAP_MAX)]));
    p.insert("cols".into(), strs(&cols[..n_c.min(HEATMAP_MAX)]));
    if n_r > HEATMAP_MAX {
        p.insert("totalRows".into(), jn(n_r as f64));
    }
    if n_c > HEATMAP_MAX {
        p.insert("totalCols".into(), jn(n_c as f64));
    }
    Json::Object(p)
}

fn heatmap(c: &mut Call) -> Answer {
    let grid = match first(c, "values") {
        Cv::V(V::List(t)) => heatmap_from_table(&t),
        Cv::Cube(cube) => heatmap_from_columns(&flat_cube(&cube).columns),
        v => heatmap_from_columns(frame_columns(&v)),
    };
    let opts = read_options(c)?;
    figure(c, "heatmap", Json::Null, clip_heatmap(grid), opts, "Heatmap")
}

/// A table of heights with its axes: the coordinates per column, per row, and the heights.
type Axes = (Vec<f64>, Vec<f64>, Vec<Vec<Option<f64>>>);

/// A table of heights with a coordinate per column and per row, 1, 2, 3… where unwired; `None` for a
/// table with no cells, a blank axis, or an axis that doesn't fit it.
fn grid_axes(z: &V, xs: Option<&V>, ys: Option<&V>) -> Option<Axes> {
    let V::List(z) = z else { return None };
    let cols = z.iter().map(|r| if let V::List(r) = r { r.len() } else { 0 }).max()?;
    if cols == 0 {
        return None;
    }
    let zg = z
        .iter()
        .map(|r| Vec::from_fn(cols, |j| if let V::List(r) = r { r.get(j).and_then(finite) } else { None }))
        .collect();
    let axis = |raw: Option<&V>, n: usize| -> Option<Vec<f64>> {
        let items = match raw {
            None => return Some((1..=n).map(|i| i as f64).collect()),
            Some(V::Null) => return None,
            Some(V::List(l)) => l.to_vec(),
            Some(v) => vec![v.clone()],
        };
        if items.len() != n {
            return None;
        }
        items.iter().map(finite).collect()
    };
    Some((axis(xs, cols)?, axis(ys, z.len())?, zg))
}

/// `Number(v)` as `Math.round` reads its argument.
fn to_number(v: &V) -> f64 {
    match v {
        V::List(_) => crate::value_kinds::decimal_from_text(&value_text(v)),
        v => super::kit::num(v),
    }
}

fn surface(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    let axis_in = |k: &str| {
        c.wired(k).map(|w| match w.first() {
            None | Some(V::Undef) => V::Null,
            Some(v) => v.clone(),
        })
    };
    let (xs_raw, ys_raw) = (axis_in("xs"), axis_in("ys"));
    let (xs, ys, z) = grid_axes(&first_v(c, "z"), xs_raw.as_ref(), ys_raw.as_ref()).unwrap_or_default();
    let nums = |v: &[f64]| Json::Array(v.iter().map(|n| jn(*n)).collect());
    let z = Json::Array(z.iter().map(|r| opt_nums(r)).collect());
    if c.field_str("op", "surface") == "contour" {
        let levels = match c.read_input("levels", literal_or(c, "levels", V::Num(8.0))) {
            V::Null => 0.0,
            v => round_half_up(to_number(&v)).clamp(2.0, 24.0),
        };
        let payload = json!({ "kind": "contour", "xs": nums(&xs), "ys": nums(&ys), "z": z, "levels": jn(levels) });
        return figure(c, "contour", Json::Null, payload, opts, "Contour");
    }
    let yaw = jv(&literal_or(c, "yaw", V::Num(45.0)));
    let pitch = jv(&literal_or(c, "pitch", V::Num(45.0)));
    let payload = json!({ "kind": "surface", "xs": nums(&xs), "ys": nums(&ys), "z": z, "yaw": yaw, "pitch": pitch });
    figure(c, "surface", Json::Null, payload, opts, "Surface")
}

fn waterfall(c: &mut Call) -> Answer {
    let frame = first(c, "frame");
    let cols = frame_columns(&frame);
    let opts = read_options(c)?;
    if let Some(by) = opts.get("facet").and_then(Json::as_str).map(str::to_string) {
        return match waterfall_facet(cols, &by) {
            Ok((facet, values)) => figure(c, "waterfall", values, Json::Object(facet), opts, "Waterfall"),
            Err(e) => {
                c.show("chartOptions", whole(Json::Object(opts)));
                c.show("cachedChart", e.clone());
                Ok(vec![("chart".into(), Cv::from(e))])
            }
        };
    }
    let names = col_strings(cols.first());
    let values = col_numbers(cols.get(1));
    let mut payload = json!({ "kind": "waterfall", "names": strs(&names), "values": opt_nums(&values), "total": true });
    if let Some(u) = cols.get(1).and_then(|v| shared_unit(std::slice::from_ref(v))) {
        payload["unit"] = Json::String(u);
    }
    figure(c, "waterfall", known(&values), payload, opts, "Waterfall")
}

/// A bridge per group of the facet column: each group's rows read as the whole table would be (its first other
/// column the steps, its second the amounts), every panel on the span of all their running totals so the bridges
/// compare. Answers the facet payload and the first panel's amounts.
fn waterfall_facet(cols: &[Column], by: &str) -> Result<(Obj, Json), V> {
    let (fi, groups) = facet_groups(cols, by)?;
    let rest: Vec<&Column> = cols.iter().enumerate().filter(|(i, _)| *i != fi).map(|(_, k)| k).collect();
    let (mut lo, mut hi) = (0.0f64, 0.0f64);
    let mut panels = Vec::with_capacity(groups.len());
    let mut first = None;
    for (key, rs) in &groups {
        let sub = |k: Option<&&Column>| {
            k.map(|k| Column { values: rs.iter().map(|&r| cell(k, r)).collect(), raw: None, ..(*k).clone() })
        };
        let (n, v) = (sub(rest.first()), sub(rest.get(1)));
        let names = col_strings(n.as_ref());
        let values = col_numbers(v.as_ref());
        let mut cum = 0.0;
        for x in values.iter().flatten() {
            cum += x;
            lo = lo.min(cum);
            hi = hi.max(cum);
        }
        first.get_or_insert_with(|| known(&values));
        let mut payload =
            json!({ "kind": "waterfall", "names": strs(&names), "values": opt_nums(&values), "total": true });
        if let Some(u) = v.as_ref().and_then(|v| shared_unit(std::slice::from_ref(v))) {
            payload["unit"] = Json::String(u);
        }
        panels.push(json!({ "title": key, "payload": payload }));
    }
    let mut facet = Obj::new();
    facet.insert("kind".into(), Json::String("facet".into()));
    facet.insert("by".into(), Json::String(by.to_string()));
    facet.insert("panels".into(), Json::Array(panels));
    if hi > lo {
        facet.insert("range".into(), json!([jn(lo), jn(hi)]));
    }
    Ok((facet, first.unwrap_or_else(|| Json::Array(Vec::new()))))
}

/// The `p` quantile of sorted numbers, interpolated linearly.
fn quantile_sorted(sorted: &[f64], p: f64) -> f64 {
    let idx = (sorted.len() - 1) as f64 * p;
    let (lo, hi) = (idx.floor() as usize, idx.ceil() as usize);
    sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo as f64)
}

/// The quartiles, the whiskers at the farthest values inside 1.5 IQR, and the outliers past them.
fn boxplot_stats(sample: &[Option<f64>]) -> Option<Obj> {
    let mut nums: Vec<f64> = sample.iter().flatten().copied().filter(|v| v.is_finite()).collect();
    if nums.is_empty() {
        return None;
    }
    nums.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let (q1, med, q3) = (quantile_sorted(&nums, 0.25), quantile_sorted(&nums, 0.5), quantile_sorted(&nums, 0.75));
    let iqr = q3 - q1;
    let (lo_fence, hi_fence) = (q1 - 1.5 * iqr, q3 + 1.5 * iqr);
    let inliers: Vec<f64> = nums.iter().copied().filter(|v| *v >= lo_fence && *v <= hi_fence).collect();
    let mut o = Obj::new();
    o.insert("lo".into(), jn(*inliers.first().unwrap_or(&nums[0])));
    o.insert("q1".into(), jn(q1));
    o.insert("med".into(), jn(med));
    o.insert("q3".into(), jn(q3));
    o.insert("hi".into(), jn(*inliers.last().unwrap_or(&nums[nums.len() - 1])));
    o.insert(
        "outliers".into(),
        Json::Array(nums.iter().filter(|v| **v < lo_fence || **v > hi_fence).map(|v| jn(*v)).collect()),
    );
    Some(o)
}

fn boxplot(c: &mut Call) -> Answer {
    let mut boxes: Vec<Json> = Vec::new();
    let mut unit: Option<String> = None;
    let mut add = |name: &str, sample: Vec<Option<f64>>| {
        if let Some(mut s) = boxplot_stats(&sample) {
            s.insert("name".into(), Json::String(name.into()));
            boxes.push(Json::Object(s));
        }
    };
    match first(c, "values") {
        Cv::Frame(f) => {
            unit = shared_unit(&f.columns);
            for col in f.columns.iter().filter(|c| c.ty == FrameColType::Number) {
                add(&col.name, col.values.iter().map(finite).collect());
            }
        }
        Cv::V(V::List(items)) => {
            // A list of amounts in one unit plots in it; a mix of units has no shared axis, so it reads as numbers.
            unit = list_unit(&items[..]);
            add("", items.iter().map(|v| if matches!(v, V::Num(_) | V::Unit(_)) { finite(v) } else { None }).collect())
        }
        _ => {}
    }
    let opts = read_options(c)?;
    let mut payload = json!({ "kind": "boxplot", "boxes": boxes });
    if let Some(u) = unit {
        payload["unit"] = Json::String(u);
    }
    figure(c, "boxplot", Json::Null, payload, opts, "Boxplot")
}

/// The first day of the period `day` falls in: itself, its ISO week's Monday, its month's 1st or its year's 1 January.
fn calendar_period_start(day: i64, period: &str) -> i64 {
    use crate::date_serial::{civil_from_days, days_from_civil};
    // Serial 25569 is 01-Jan-1970, a Thursday.
    let epoch = day - 25569;
    match period {
        "week" => day - (epoch + 3).rem_euclid(7),
        "month" | "year" => {
            let (y, m, _) = civil_from_days(epoch);
            days_from_civil(y, if period == "month" { m } else { 1 }, 1) + 25569
        }
        _ => day,
    }
}

/// Each day in column 0 with the sum of its rows' values: a number from column 1, or 1 for a row without one (a blank
/// cell, or a second column that isn't numbers), so a frame of dated entries counts them per day. The options' `period`
/// sums the days into ISO weeks, months or years instead, each keyed by its first day.
fn calendar_heatmap(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    let period = match opts.get("period").and_then(Json::as_str) {
        Some("week") => "week",
        Some("month") => "month",
        Some("year") => "year",
        _ => "day",
    };
    let frame = first(c, "frame");
    let cols = frame_columns(&frame);
    let serials: Vec<Option<f64>> = cols.first().map_or_else(Vec::new, |col| col.values.iter().map(finite).collect());
    let amounts = cols.get(1).filter(|col| col.ty == FrameColType::Number);
    let mut by_day: std::collections::BTreeMap<i64, f64> = std::collections::BTreeMap::new();
    for (i, d) in serials.iter().enumerate() {
        let Some(d) = d else { continue };
        let v = amounts.and_then(|col| col.values.get(i)).and_then(finite).unwrap_or(1.0);
        *by_day.entry(calendar_period_start(d.floor() as i64, period)).or_insert(0.0) += v;
    }
    let days: Vec<Json> = by_day.keys().map(|&d| jn(d as f64)).collect();
    let values: Vec<Json> = by_day.values().map(|&v| jn(v)).collect();
    let payload = json!({ "kind": "calheat", "period": period, "days": days, "values": values });
    figure(c, "calheat", Json::Array(values), payload, opts, "Calendar Heatmap")
}

fn quiver(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    let norm = |m: V| -> Json {
        let V::List(rows) = m else { return json!([]) };
        Json::Array(
            rows.iter()
                .map(|r| match r {
                    V::List(r) => Json::Array(r.iter().map(|x| jopt(finite(x))).collect()),
                    r => json!([jopt(finite(r))]),
                })
                .collect(),
        )
    };
    let payload = json!({ "kind": "quiver", "u": norm(first_v(c, "u")), "v": norm(first_v(c, "v")) });
    figure(c, "quiver", Json::Null, payload, opts, "Vector Field")
}

// ─── US Map ─────────────────────────────────────────────────────────────────────

const LAT_NAMES: [&str; 2] = ["lat", "latitude"];
const LON_NAMES: [&str; 4] = ["lon", "lng", "long", "longitude"];

/// The pins of a frame with a latitude and a longitude column, each found by the options' `lat` and `lon` or else by its
/// usual name. A named column the frame lacks is `#REF!`, and so is a frame with neither name; a row whose place isn't a
/// pair of finite degrees in range is counted in `skipped` rather than drawn somewhere wrong.
fn us_map(c: &mut Call) -> Answer {
    let opts = read_options(c)?;
    match us_map_figure(c, opts) {
        Err(V::Err(e)) => {
            let e = V::Err(e);
            c.show("cachedChart", e.clone());
            Ok(vec![("chart".into(), Cv::from(e))])
        }
        answer => answer,
    }
}

/// The map's figure, or the error the card shows in its place.
fn us_map_figure(c: &mut Call, opts: Obj) -> Answer {
    let scope = if c.field_str("scope", "lower48") == "all50" { "all50" } else { "lower48" };
    let frame = first(c, "frame");
    let cols = frame_columns(&frame);
    let key = |s: &str| lower_text(trim_space(s)).into_owned();
    let find = |k: &str, role: &str, usual: &[&str]| -> Result<Option<usize>, V> {
        if let Some(name) = opts.get(k).and_then(Json::as_str) {
            let want = key(name);
            return cols.iter().position(|c| key(&c.name) == want).map(Some).ok_or_else(|| {
                err(ErrorCode::Ref, format!("The options name a {role} column \"{name}\", which the data doesn't have"))
            });
        }
        Ok(usual.iter().find_map(|u| cols.iter().position(|c| key(&c.name) == *u)))
    };
    let lat_col = find("lat", "latitude", &LAT_NAMES)?;
    let lon_col = find("lon", "longitude", &LON_NAMES)?;
    let c_col = find("c", "color", &[])?;
    let s_col = find("s", "size", &[])?;
    let t_col = find("annotate", "annotate", &[])?;
    let sym_col = find("symbol", "symbol", &[])?;
    let region_col = find("region", "region", &[])?;
    let to_lat_col = find("to_lat", "destination latitude", &[])?;
    let to_lon_col = find("to_lon", "destination longitude", &[])?;
    if to_lat_col.is_some() != to_lon_col.is_some() {
        return Err(err(ErrorCode::Value, "to_lat and to_lon go together: name both to draw a line from each pin"));
    }
    // `ring=` is a radius in miles for every pin, or the column that holds each pin's.
    let ring_all = opts.get("ring").and_then(Json::as_str).and_then(to_num).filter(|m| *m > 0.0);
    let ring_col = if ring_all.is_some() { None } else { find("ring", "ring", &[])? };
    let mut hover_cols: Option<Vec<usize>> = None;
    if let Some(names) = opts.get("hover").and_then(Json::as_array) {
        let mut at = Vec::new();
        for name in names.iter().filter_map(Json::as_str) {
            let want = key(name);
            let i = cols.iter().position(|c| key(&c.name) == want).ok_or_else(|| {
                err(ErrorCode::Ref, format!("The options name a hover column \"{name}\", which the data doesn't have"))
            })?;
            at.push(i);
        }
        hover_cols = Some(at);
    }
    let mut payload = json!({ "kind": "usmap", "scope": scope, "lat": [], "lon": [], "skipped": 0, "names": {} });
    let (mut cats, mut cat_at): (Vec<String>, HashMap<String, usize>) = (vec![], HashMap::new());
    // `order=` fixes the colors' order, so two maps of parts of one table color each category alike.
    for t in opts.get("order").and_then(Json::as_str).unwrap_or("").split(',').map(trim_space).filter(|t| !t.is_empty())
    {
        if !cat_at.contains_key(t) {
            cat_at.insert(t.to_string(), cats.len());
            cats.push(t.to_string());
        }
    }
    let mut skipped = 0usize;
    let mut names = Obj::new();
    let c_numeric = c_col.is_some_and(|i| cols[i].ty == FrameColType::Number);
    // A region or a line group shares the pins' colors where the pins are colored by category, so a group and its pins match.
    let shared = c_col.is_some() && !c_numeric;
    let (mut groups, mut group_at): (Vec<String>, HashMap<String, usize>) = (vec![], HashMap::new());
    if !cols.is_empty() {
        let (Some(lat_col), Some(lon_col)) = (lat_col, lon_col) else {
            return Err(err(
                ErrorCode::Ref,
                "The data has no Latitude and Longitude columns; name them with lat= and lon= in the options",
            ));
        };
        if let Some(i) = s_col.filter(|i| cols[*i].ty != FrameColType::Number) {
            return Err(err(
                ErrorCode::Type,
                format!("Column \"{}\" is the size column but holds {}, not numbers", cols[i].name, cols[i].ty),
            ));
        }
        let lats = col_numbers(cols.get(lat_col));
        let lons = col_numbers(cols.get(lon_col));
        let per_mile = match ring_col {
            Some(i) => miles_per(&cols[i], "The ring")?,
            None => 1.0,
        };
        let rings = ring_col.map(|i| col_numbers(cols.get(i))).unwrap_or_default();
        let to_lats = to_lat_col.map(|i| col_numbers(cols.get(i))).unwrap_or_default();
        let to_lons = to_lon_col.map(|i| col_numbers(cols.get(i))).unwrap_or_default();
        // With no annotate column, the first text column that isn't the color names each pin.
        let t_col = t_col.or_else(|| {
            (0..cols.len())
                .find(|i| cols[*i].ty == FrameColType::String && Some(*i) != c_col && *i != lat_col && *i != lon_col)
        });
        // The hover card shows the row: every column but the place and the pin's name, the first eight, unless named.
        let hover_cols = hover_cols.unwrap_or_else(|| {
            (0..cols.len()).filter(|i| *i != lat_col && *i != lon_col && Some(*i) != t_col).take(8).collect()
        });
        let rows = cols.iter().map(|c| c.values.len()).max().unwrap_or(0);
        let (mut lat, mut lon, mut text, mut color, mut size, mut sym, mut hover) =
            (vec![], vec![], vec![], vec![], vec![], vec![], vec![]);
        let (mut ring, mut to_lat, mut to_lon, mut region) = (vec![], vec![], vec![], vec![]);
        let (mut sym_cats, mut sym_at): (Vec<String>, HashMap<String, usize>) = (vec![], HashMap::new());
        let (mut c_lo, mut c_hi, mut s_lo, mut s_hi) =
            (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
        for r in 0..rows {
            let (Some(y), Some(x)) = (lats.get(r).copied().flatten(), lons.get(r).copied().flatten()) else {
                skipped += 1;
                continue;
            };
            if y.abs() > 90.0 || x.abs() > 180.0 {
                skipped += 1;
                continue;
            }
            lat.push(jn(y));
            lon.push(jn(x));
            if let Some(t) = t_col {
                text.push(Json::String(shown_text(&cols[t], r, cols[t].format.as_ref()).unwrap_or_default()));
            }
            if let Some(ci) = c_col {
                if c_numeric {
                    let v = finite(&cell(&cols[ci], r));
                    if let Some(v) = v {
                        c_lo = c_lo.min(v);
                        c_hi = c_hi.max(v);
                    }
                    color.push(jopt(v));
                } else {
                    let t = shown_text(&cols[ci], r, cols[ci].format.as_ref()).unwrap_or_default();
                    color.push(jn(category(&mut cats, &mut cat_at, t) as f64));
                }
            }
            if let Some(si) = s_col {
                let v = finite(&cell(&cols[si], r));
                if let Some(v) = v {
                    s_lo = s_lo.min(v);
                    s_hi = s_hi.max(v);
                }
                size.push(jopt(v));
            }
            if let Some(mi) = sym_col {
                let t = shown_text(&cols[mi], r, cols[mi].format.as_ref()).unwrap_or_default();
                sym.push(jn(category(&mut sym_cats, &mut sym_at, t) as f64));
            }
            if ring_all.is_some() || ring_col.is_some() {
                let m = ring_all.or_else(|| rings.get(r).copied().flatten().map(|m| m * per_mile)).filter(|m| *m > 0.0);
                ring.push(jopt(m));
            }
            if to_lat_col.is_some() {
                // A destination out of range draws no line from its pin, like a blank one.
                let ty = to_lats.get(r).copied().flatten().filter(|y| y.abs() <= 90.0);
                let tx = to_lons.get(r).copied().flatten().filter(|x| x.abs() <= 180.0);
                let both = ty.is_some() && tx.is_some();
                to_lat.push(jopt(ty.filter(|_| both)));
                to_lon.push(jopt(tx.filter(|_| both)));
            }
            if let Some(gi) = region_col {
                let t = shown_text(&cols[gi], r, cols[gi].format.as_ref()).unwrap_or_default();
                let at =
                    if shared { category(&mut cats, &mut cat_at, t) } else { category(&mut groups, &mut group_at, t) };
                region.push(jn(at as f64));
            }
            if !hover_cols.is_empty() {
                hover.push(Json::Array(
                    hover_cols
                        .iter()
                        .map(|h| Json::String(shown_text(&cols[*h], r, cols[*h].format.as_ref()).unwrap_or_default()))
                        .collect(),
                ));
            }
        }
        let p = payload.as_object_mut().expect("an object");
        p.insert("lat".into(), Json::Array(lat));
        p.insert("lon".into(), Json::Array(lon));
        if let Some(t) = t_col {
            p.insert("text".into(), Json::Array(text));
            names.insert("text".into(), Json::String(cols[t].name.clone()));
        }
        if let Some(ci) = c_col {
            p.insert("c".into(), Json::Array(color));
            names.insert("c".into(), Json::String(cols[ci].name.clone()));
            if c_numeric && c_lo <= c_hi {
                p.insert("cRange".into(), json!([jn(c_lo), jn(c_hi)]));
            }
        }
        if let Some(si) = s_col {
            p.insert("s".into(), Json::Array(size));
            names.insert("s".into(), Json::String(cols[si].name.clone()));
            if s_lo <= s_hi {
                p.insert("sRange".into(), json!([jn(s_lo), jn(s_hi)]));
            }
        }
        if let Some(mi) = sym_col {
            p.insert("symbol".into(), Json::Array(sym));
            p.insert("symbolCats".into(), strs(&sym_cats));
            names.insert("symbol".into(), Json::String(cols[mi].name.clone()));
        }
        if ring_all.is_some() || ring_col.is_some() {
            p.insert("ring".into(), Json::Array(ring));
        }
        if to_lat_col.is_some() {
            p.insert("toLat".into(), Json::Array(to_lat));
            p.insert("toLon".into(), Json::Array(to_lon));
        }
        if let Some(gi) = region_col {
            p.insert("region".into(), Json::Array(region));
            names.insert("region".into(), Json::String(cols[gi].name.clone()));
        }
        if !hover_cols.is_empty() {
            p.insert("hover".into(), Json::Array(hover));
            names.insert("hover".into(), strs(&hover_cols.iter().map(|h| cols[*h].name.clone()).collect::<Vec<_>>()));
        }
    }
    let lines = {
        let (cats, at) = if shared { (&mut cats, &mut cat_at) } else { (&mut groups, &mut group_at) };
        let refusal = "Lines need a name, a latitude and a longitude per row, in that order (a group fourth)";
        map_places(&first(c, "lines"), refusal, Some((cats, at)))?
    };
    let refusal = "Labels need a text, a latitude and a longitude per row, in that order";
    let labels = map_places(&first(c, "labels"), refusal, None)?;
    let p = payload.as_object_mut().expect("an object");
    if shared {
        p.insert("cCats".into(), strs(&cats));
    } else if !groups.is_empty() {
        p.insert("groups".into(), strs(&groups));
    }
    if let Some((layer, off)) = lines {
        skipped += off;
        p.insert("lines".into(), layer);
    }
    if let Some((layer, off)) = labels {
        skipped += off;
        p.insert("labels".into(), layer);
    }
    p.insert("skipped".into(), jn(skipped as f64));
    p.insert("names".into(), Json::Object(names));
    figure(c, "usmap", Json::Null, payload, opts, "US Map")
}

/// The category's index, a new one appended the first time it's seen.
fn category(cats: &mut Vec<String>, at: &mut HashMap<String, usize>, t: String) -> usize {
    *at.entry(t.clone()).or_insert_with(|| {
        cats.push(t);
        cats.len() - 1
    })
}

/// How many miles one of the column's numbers is: 1 for plain numbers, its length unit's worth otherwise.
fn miles_per(col: &Column, what: &str) -> Result<f64, V> {
    if col.ty != FrameColType::Number {
        return Err(err(ErrorCode::Type, format!("{what} column \"{}\" holds {}, not numbers", col.name, col.ty)));
    }
    let Some(u) = col.unit.as_ref() else { return Ok(1.0) };
    let shown = u.get("display").and_then(Json::as_str).unwrap_or("");
    let mile = crate::unit_catalog::parse_unit("mi").expect("miles");
    match crate::unit_catalog::parse_unit(shown) {
        Some(u) if crate::unit_dims::dim_equal(&u.dim, &mile.dim) => Ok(u.scale / mile.scale),
        _ => Err(err(ErrorCode::Unit, format!("{what} column \"{}\" is in {shown}, not a length", col.name))),
    }
}

/// The map's Lines or Labels, a table of places in row order read by position like every table of places: `[name], [lat],
/// [lon]`, and for Lines a group fourth, a line per group. Its rows without a place on the globe are counted, not drawn; an unwired or
/// empty socket draws none.
fn map_places(
    v: &Cv,
    refusal: &str,
    mut groups: Option<(&mut Vec<String>, &mut HashMap<String, usize>)>,
) -> Result<Option<(Json, usize)>, V> {
    let cols = frame_columns(v);
    let group_col = cols.get(3).filter(|_| groups.is_some());
    if cols.is_empty() {
        return Ok(None);
    }
    if cols.len() < 3 {
        return Err(err(ErrorCode::Shape, refusal));
    }
    let lats = col_numbers(cols.get(1));
    let lons = col_numbers(cols.get(2));
    let rows = cols.iter().map(|c| c.values.len()).max().unwrap_or(0);
    let (mut lat, mut lon, mut name, mut group) = (vec![], vec![], vec![], vec![]);
    let mut off = 0usize;
    for r in 0..rows {
        let (Some(y), Some(x)) = (lats.get(r).copied().flatten(), lons.get(r).copied().flatten()) else {
            off += 1;
            continue;
        };
        if y.abs() > 90.0 || x.abs() > 180.0 {
            off += 1;
            continue;
        }
        if let (Some(g), Some((cats, at))) = (group_col, groups.as_mut()) {
            let t = shown_text(g, r, g.format.as_ref()).unwrap_or_default();
            group.push(jn(category(cats, at, t) as f64));
        }
        lat.push(jn(y));
        lon.push(jn(x));
        name.push(Json::String(shown_text(&cols[0], r, cols[0].format.as_ref()).unwrap_or_default()));
    }
    let mut layer = json!({ "lat": lat, "lon": lon, "name": name });
    if let Some(g) = group_col {
        let o = layer.as_object_mut().expect("an object");
        o.insert("group".into(), Json::Array(group));
        o.insert("groupName".into(), Json::String(g.name.clone()));
    }
    Ok(Some((layer, off)))
}

// ─── Chart Builder ──────────────────────────────────────────────────────────────

const CB_STR_KEYS: [&str; 71] = [
    "title",
    "xlabel",
    "ylabel",
    "color",
    "grid",
    "marker",
    "pielabels",
    "radarscale",
    "plotby",
    "stacked",
    "secondary_y",
    "brush",
    "curve",
    "connect_nulls",
    "reversed",
    "xscale",
    "legend_pos",
    "sync_id",
    "zoom",
    "layout",
    "tiers",
    "fit",
    "critical",
    "baseline",
    "arrows",
    "today",
    "weekends",
    "labels",
    "histogram",
    "minutes",
    "window",
    "columns",
    "collapse",
    "week",
    "fiscal_start",
    "status",
    "group_by",
    "cardsize",
    "cardstyle",
    "clamp",
    "show",
    "lanes",
    "facet",
    "x",
    "y",
    "s",
    "c",
    "annotate",
    "by",
    "linestyle",
    "aspect",
    "yscale",
    "cmap",
    "annot",
    "fmt",
    "cbar",
    "origin",
    "period",
    "lat",
    "lon",
    "symbol",
    "hover",
    "cluster",
    "geodesic",
    "ring",
    "to_lat",
    "to_lon",
    "region",
    "statelabels",
    "regionlabels",
    "autofit",
];
const CB_NUM_KEYS: [&str; 17] = [
    "linewidth",
    "markersize",
    "alpha",
    "fontsize",
    "vmin",
    "vmax",
    "center",
    "maxgap",
    "wrap",
    "bar_radius",
    "inner_radius",
    "start_angle",
    "end_angle",
    "pad_angle",
    "tick_angle",
    "size_min",
    "size_max",
];

/// The chart options over the card's fields: each one given a value, as `key=value` joined by semicolons.
fn chart_builder(c: &mut Call) -> Answer {
    let text = |k: &str| match c.read(k) {
        V::Null | V::Undef => None,
        v => Some(v),
    };
    let num = |k: &str| match c.read(k) {
        V::Num(n) if n.is_finite() => Some(n),
        _ => None,
    };
    let mut parts: Vec<String> = Vec::new();
    for k in CB_STR_KEYS {
        match text(k) {
            None => {}
            Some(V::Str(s)) => {
                if !trim_space(&s).is_empty() {
                    parts.push(format!("{k}={}", trim_space(&s)));
                }
            }
            Some(_) => {
                return Err(super::err(crate::error_value::ErrorCode::Type, format!("The {k} setting takes text")))
            }
        }
    }
    let shown = |n: Option<f64>| n.map(number_to_string).unwrap_or_default();
    for axis in ["x", "y"] {
        let (lo, hi) = (num(&format!("{axis}min")), num(&format!("{axis}max")));
        if lo.is_some() || hi.is_some() {
            parts.push(format!("{axis}lim={},{}", shown(lo), shown(hi)));
        }
    }
    for k in CB_NUM_KEYS {
        if let Some(n) = num(k) {
            parts.push(format!("{k}={}", number_to_string(n)));
        }
    }
    let out = V::str(&parts.join(";"));
    c.show("cachedString", out.clone());
    Ok(vec![("result".into(), Cv::from(out))])
}

// ─── Conditional Regions ────────────────────────────────────────────────────────

/// What cuts a chart's plane into regions: each series as a line (x1, y1, x2, y2 runs), an open line's two ends carried
/// straight on out of the plot (`tails`, the same runs), the x of every vertical reference line and the y of every
/// horizontal one, sorted.
#[derive(serde::Deserialize, Default)]
pub(crate) struct Cuts {
    curves: Vec<Vec<f64>>,
    #[serde(default)]
    tails: Vec<Vec<f64>>,
    xs: Vec<f64>,
    ys: Vec<f64>,
    #[serde(skip)]
    index: std::cell::OnceCell<SegIndex>,
}

impl Cuts {
    /// The largest coordinate any cut has, which sets how close to a line counts as on it.
    fn scale(&self) -> f64 {
        self.curves.iter().flatten().chain(&self.xs).chain(&self.ys).fold(0.0, |m, v| m.max(v.abs()))
    }

    fn index(&self) -> &SegIndex {
        self.index.get_or_init(|| SegIndex::build(self))
    }
}

/// An XY Line's series is the line it draws, gaps and all; a scatter's points join in order of x.
fn chart_cuts(chart: &Json, by_x: bool) -> Json {
    let num = |o: &Json, k: &str| field(o, k).filter(|v| is_number(v)).map(json_num).filter(|n| n.is_finite());
    let series = field(chart, "payload").and_then(|p| field(p, "series")).and_then(Json::as_array);
    let curves: Vec<Vec<[f64; 4]>> = series.map_or_else(Vec::new, |series| {
        series
            .iter()
            .map(|s| {
                let mut pts: Vec<Option<(f64, f64)>> = field(s, "points")
                    .and_then(Json::as_array)
                    .map_or_else(Vec::new, |ps| ps.iter().map(|p| Some((num(p, "x")?, num(p, "y")?))).collect());
                if by_x {
                    pts.retain(Option::is_some);
                    pts.sort_by(|a, b| a.map(|p| p.0).unwrap_or(0.0).total_cmp(&b.map(|p| p.0).unwrap_or(0.0)));
                }
                pts.windows(2).filter_map(|w| Some([w[0]?.0, w[0]?.1, w[1]?.0, w[1]?.1])).collect::<Vec<_>>()
            })
            .collect()
    });
    let reach = 1e4 * (1.0 + curves.iter().flatten().flatten().fold(0.0_f64, |m, v| m.max(v.abs())));
    let tails: Vec<Json> = curves
        .iter()
        .map(|segs| {
            let (Some(a), Some(b)) = (segs.first(), segs.last()) else { return Json::Array(Vec::new()) };
            if a[0] == b[2] && a[1] == b[3] {
                return Json::Array(Vec::new());
            }
            // Each end runs on along its own segment's direction.
            let out = |(x, y): (f64, f64), (dx, dy): (f64, f64)| {
                let len = crate::excel_functions::hypot_all(&[dx, dy]);
                if len > 0.0 {
                    (x + dx / len * reach, y + dy / len * reach)
                } else {
                    (x, y)
                }
            };
            let start = out((a[0], a[1]), (a[0] - a[2], a[1] - a[3]));
            let end = out((b[2], b[3]), (b[2] - b[0], b[3] - b[1]));
            Json::Array([start.0, start.1, a[0], a[1], b[2], b[3], end.0, end.1].into_iter().map(jn).collect())
        })
        .collect();
    let curves: Vec<Json> =
        curves.iter().map(|segs| Json::Array(segs.iter().flatten().map(|n| jn(*n)).collect())).collect();
    let (mut xs, mut ys) = (Vec::new(), Vec::new());
    for r in field(chart, "refs").and_then(Json::as_array).into_iter().flatten() {
        let has = |k: &str| field(r, k).is_some();
        if has("x2") || has("y2") {
            continue;
        }
        match (num(r, "x"), num(r, "y")) {
            (Some(x), None) if !has("y") => xs.push(x),
            (None, Some(y)) if !has("x") => ys.push(y),
            _ => {}
        }
    }
    for cuts in [&mut xs, &mut ys] {
        cuts.sort_by(f64::total_cmp);
        cuts.dedup();
    }
    let nums = |v: &[f64]| Json::Array(v.iter().map(|n| jn(*n)).collect());
    json!({ "curves": curves, "tails": tails, "xs": nums(&xs), "ys": nums(&ys) })
}

/// The curves' segments, and their carried-on ends, bucketed by the stretch of x each spans, so a point looks only at
/// the segments above or near it ([[engineering#Performance]] linearWork). A segment too wide to bucket (an end running out of the plot)
/// is looked at always.
#[derive(Default)]
struct SegIndex {
    /// Each segment with the curve it belongs to.
    segs: Vec<(usize, [f64; 4])>,
    x0: f64,
    width: f64,
    buckets: Vec<Vec<u32>>,
    wide: Vec<u32>,
}

/// A segment spanning more buckets than this is looked at always.
const WIDE_SPAN: usize = 16;

impl SegIndex {
    fn build(c: &Cuts) -> SegIndex {
        let runs = |cvs: &[Vec<f64>]| -> Vec<(usize, [f64; 4])> {
            cvs.iter().enumerate().flat_map(|(k, cv)| cv.as_chunks::<4>().0.iter().map(move |&s| (k, s))).collect()
        };
        let mut segs = runs(&c.curves);
        segs.extend(runs(&c.tails));
        let (lo, hi) = c
            .curves
            .iter()
            .flat_map(|cv| cv.as_chunks::<4>().0)
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), s| (lo.min(s[0].min(s[2])), hi.max(s[0].max(s[2]))));
        let mut index = SegIndex { x0: lo, width: 1.0, ..SegIndex::default() };
        if !(hi > lo) {
            index.wide = (0..segs.len() as u32).collect();
            index.segs = segs;
            return index;
        }
        let k = (segs.len() / 2).clamp(1, 1 << 16);
        index.width = (hi - lo) / k as f64;
        index.buckets = vec![Vec::new(); k];
        for (i, (_, s)) in segs.iter().enumerate() {
            let (a, b) = (s[0].min(s[2]), s[0].max(s[2]));
            if a < lo || b > hi || index.bucket(b) - index.bucket(a) > WIDE_SPAN {
                index.wide.push(i as u32);
            } else {
                for j in index.bucket(a)..=index.bucket(b) {
                    index.buckets[j].push(i as u32);
                }
            }
        }
        index.segs = segs;
        index
    }

    fn bucket(&self, x: f64) -> usize {
        (((x - self.x0) / self.width).floor().max(0.0) as usize).min(self.buckets.len().saturating_sub(1))
    }

    /// Each segment whose stretch of x may reach into `xa..=xb`, some more than once.
    fn each_near(&self, xa: f64, xb: f64, mut f: impl FnMut(usize, &(usize, [f64; 4]))) {
        for &i in &self.wide {
            f(i as usize, &self.segs[i as usize]);
        }
        let end = self.x0 + self.width * self.buckets.len() as f64;
        if self.buckets.is_empty() || xb < self.x0 || xa > end {
            return;
        }
        for j in self.bucket(xa)..=self.bucket(xb) {
            for &i in &self.buckets[j] {
                f(i as usize, &self.segs[i as usize]);
            }
        }
    }
}

/// The region a point is in: its band between the vertical lines, its band between the horizontal ones, then per
/// curve whether a ray straight up from it crosses that curve an odd number of times (below it, or inside a loop).
fn region_key(c: &Cuts, x: f64, y: f64) -> String {
    let band = |cuts: &[f64], v: f64| cuts.partition_point(|&k| k <= v);
    let mut odd = vec![false; c.curves.len()];
    c.index().each_near(x, x, |_, (k, s)| {
        if (s[0] <= x) != (s[2] <= x) && s[1] + (x - s[0]) * (s[3] - s[1]) / (s[2] - s[0]) > y {
            odd[*k] = !odd[*k];
        }
    });
    let mut key = format!("{}.{}.", band(&c.xs, x), band(&c.ys, y));
    key.extend(odd.iter().map(|&o| if o { '1' } else { '0' }));
    key
}

fn segment_distance(s: &[f64], x: f64, y: f64) -> f64 {
    let (dx, dy) = (s[2] - s[0], s[3] - s[1]);
    let len2 = dx * dx + dy * dy;
    let t = if len2 > 0.0 { (((x - s[0]) * dx + (y - s[1]) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
    crate::excel_functions::hypot_all(&[x - s[0] - t * dx, y - s[1] - t * dy])
}

/// The keys of the regions a point on a line touches, found a hair away from it on every side; none off the lines.
fn touched_regions(c: &Cuts, scale: f64, x: f64, y: f64) -> Option<Vec<String>> {
    let near = 1e-9 * scale.max(x.abs()).max(y.abs());
    let mut on = c.xs.iter().any(|k| (k - x).abs() <= near) || c.ys.iter().any(|k| (k - y).abs() <= near);
    if !on {
        c.index().each_near(x - near, x + near, |_, (_, s)| {
            on = on
                || ((s[1].min(s[3]) - near..=s[1].max(s[3]) + near).contains(&y) && segment_distance(s, x, y) <= near);
        });
    }
    if !on {
        return None;
    }
    let step = 1000.0 * near.max(f64::MIN_POSITIVE);
    let mut keys: Vec<String> =
        [(-1.0, -1.0), (0.0, -1.0), (1.0, -1.0), (-1.0, 0.0), (1.0, 0.0), (-1.0, 1.0), (0.0, 1.0), (1.0, 1.0)]
            .iter()
            .map(|(dx, dy)| region_key(c, x + dx * step, y + dy * step))
            .collect();
    keys.sort();
    keys.dedup();
    Some(keys)
}

/// Where segment `a` meets segment `b`, as a fraction of the way along `a`.
fn crossing(a: &[f64; 4], b: &[f64; 4]) -> Option<f64> {
    let (dx, dy, ex, ey) = (a[2] - a[0], a[3] - a[1], b[2] - b[0], b[3] - b[1]);
    let den = dx * ey - dy * ex;
    if den == 0.0 {
        return None;
    }
    let (fx, fy) = (b[0] - a[0], b[1] - a[1]);
    let t = (fx * ey - fy * ex) / den;
    let u = (fx * dy - fy * dx) / den;
    ((0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u)).then_some(t)
}

/// A stretch of line with a different answer on each side; `long` for one on a reference line or a carried-on end,
/// which can run far out of the plot.
struct Piece {
    seg: [f64; 4],
    long: bool,
}

/// The stretches of line with a different answer on each side: every line cut where another crosses it, and a piece
/// kept when a hair to one side reads differently from a hair to the other. A curve's segment meets only the
/// segments its stretch of x reaches, and every reference line.
fn flip_pieces(c: &Cuts, read: ReadMark, reach: f64, hair: f64) -> Vec<Piece> {
    let index = c.index();
    let tail_from = index.segs.len() - c.tails.iter().map(|t| t.len() / 4).sum::<usize>();
    let refs: Vec<[f64; 4]> =
        c.xs.iter().map(|&k| [k, -reach, k, reach]).chain(c.ys.iter().map(|&k| [-reach, k, reach, k])).collect();
    let mut out = Vec::new();
    let mut ts: Vec<f64> = Vec::new();
    let mut cut = |a: &[f64; 4], long: bool, ts: &mut Vec<f64>| {
        let (dx, dy) = (a[2] - a[0], a[3] - a[1]);
        let len = crate::excel_functions::hypot_all(&[dx, dy]);
        if len == 0.0 {
            return;
        }
        ts.extend([0.0, 1.0]);
        ts.sort_by(f64::total_cmp);
        ts.dedup();
        let (nx, ny) = (-dy / len * hair, dx / len * hair);
        for w in ts.windows(2) {
            let m = (w[0] + w[1]) / 2.0;
            let (mx, my) = (a[0] + dx * m, a[1] + dy * m);
            if read(&region_key(c, mx + nx, my + ny)) != read(&region_key(c, mx - nx, my - ny)) {
                out.push(Piece { seg: [a[0] + dx * w[0], a[1] + dy * w[0], a[0] + dx * w[1], a[1] + dy * w[1]], long });
            }
        }
    };
    for (i, (_, a)) in index.segs.iter().enumerate() {
        ts.clear();
        index.each_near(a[0].min(a[2]), a[0].max(a[2]), |j, (_, b)| {
            if j != i {
                ts.extend(crossing(a, b));
            }
        });
        ts.extend(refs.iter().filter_map(|b| crossing(a, b)));
        cut(a, i >= tail_from, &mut ts);
    }
    for (i, a) in refs.iter().enumerate() {
        ts.clear();
        // A vertical line meets only the segments at its x; a horizontal one may meet any.
        if a[0] == a[2] {
            index.each_near(a[0], a[0], |_, (_, b)| ts.extend(crossing(a, b)));
        } else {
            ts.extend(index.segs.iter().filter_map(|(_, b)| crossing(a, b)));
        }
        ts.extend(refs.iter().enumerate().filter(|(j, _)| *j != i).filter_map(|(_, b)| crossing(a, b)));
        cut(a, true, &mut ts);
    }
    out
}

/// The flipping pieces in a grid over the points and the curves, so each point searches outward only until no
/// farther cell could hold a nearer piece; the long pieces are measured from every point.
struct PieceGrid<'a> {
    pieces: &'a [Piece],
    long: Vec<usize>,
    x0: f64,
    y0: f64,
    cell: f64,
    nx: usize,
    ny: usize,
    cells: Vec<Vec<u32>>,
}

impl<'a> PieceGrid<'a> {
    fn build(pieces: &'a [Piece], points: &[(f64, f64)]) -> PieceGrid<'a> {
        let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        let mut grow = |x: f64, y: f64| {
            x0 = x0.min(x);
            y0 = y0.min(y);
            x1 = x1.max(x);
            y1 = y1.max(y);
        };
        points.iter().for_each(|&(x, y)| grow(x, y));
        for p in pieces.iter().filter(|p| !p.long) {
            grow(p.seg[0], p.seg[1]);
            grow(p.seg[2], p.seg[3]);
        }
        let short = pieces.iter().filter(|p| !p.long).count();
        let span = (x1 - x0).max(y1 - y0).max(f64::MIN_POSITIVE);
        let cells_wanted = short.clamp(16, 1 << 18) as f64;
        let cell = (((x1 - x0).max(span * 1e-3) * (y1 - y0).max(span * 1e-3)) / cells_wanted).sqrt().max(span * 1e-6);
        let (nx, ny) = (((x1 - x0) / cell).floor() as usize + 1, ((y1 - y0) / cell).floor() as usize + 1);
        let mut grid = PieceGrid { pieces, long: Vec::new(), x0, y0, cell, nx, ny, cells: vec![Vec::new(); nx * ny] };
        for (i, p) in pieces.iter().enumerate() {
            if p.long {
                grid.long.push(i);
                continue;
            }
            let (ia, ja) = grid.at(p.seg[0].min(p.seg[2]), p.seg[1].min(p.seg[3]));
            let (ib, jb) = grid.at(p.seg[0].max(p.seg[2]), p.seg[1].max(p.seg[3]));
            for j in ja..=jb {
                for ic in ia..=ib {
                    grid.cells[j * nx + ic].push(i as u32);
                }
            }
        }
        grid
    }

    fn at(&self, x: f64, y: f64) -> (usize, usize) {
        let i = (((x - self.x0) / self.cell).floor().max(0.0) as usize).min(self.nx - 1);
        let j = (((y - self.y0) / self.cell).floor().max(0.0) as usize).min(self.ny - 1);
        (i, j)
    }

    /// The distance from a point to the nearest piece; infinite with none.
    fn nearest(&self, x: f64, y: f64) -> f64 {
        let mut best =
            self.long.iter().map(|&i| segment_distance(&self.pieces[i].seg, x, y)).fold(f64::INFINITY, f64::min);
        let (ci, cj) = self.at(x, y);
        for r in 0..=self.nx.max(self.ny) {
            // Every cell on ring r lies at least r - 1 cells away.
            if r >= 1 && best <= (r - 1) as f64 * self.cell {
                break;
            }
            let (ia, ib) = (ci.saturating_sub(r), (ci + r).min(self.nx - 1));
            let (ja, jb) = (cj.saturating_sub(r), (cj + r).min(self.ny - 1));
            for j in ja..=jb {
                for i in ia..=ib {
                    if i.abs_diff(ci) != r && j.abs_diff(cj) != r {
                        continue;
                    }
                    for &p in &self.cells[j * self.nx + i] {
                        best = best.min(segment_distance(&self.pieces[p as usize].seg, x, y));
                    }
                }
            }
        }
        best
    }
}

/// Each point's region by the cuts a Conditional Regions card shows, one key per line.
#[cfg(any(target_arch = "wasm32", test))]
#[cfg_attr(feature = "plugin", allow(dead_code))]
pub(crate) fn region_keys(cuts: &str, xs: &[f64], ys: &[f64]) -> String {
    let cuts: Cuts = serde_json::from_str(cuts).unwrap_or_default();
    xs.iter().zip(ys).map(|(&x, &y)| region_key(&cuts, x, y)).collect::<Vec<_>>().join("\n")
}

/// A region's answer by its key: a Bool card's TRUE as 1 and FALSE as 0, a Text card's label by its place in the list.
type ReadMark<'a> = &'a dyn Fn(&str) -> Option<i64>;

/// A point on a line counts under ≤, taking what the regions it touches say (`tie` settles a disagreement), and
/// doesn't under <, so it is blank.
fn point_mark(
    c: &Cuts,
    scale: f64,
    read: ReadMark,
    tie: fn(i64, i64) -> i64,
    inclusive: bool,
    x: f64,
    y: f64,
) -> (Option<i64>, bool) {
    let Some(touched) = touched_regions(c, scale, x, y) else {
        return (read(&region_key(c, x, y)), false);
    };
    if !inclusive {
        return (None, true);
    }
    (touched.iter().filter_map(|k| read(k)).reduce(tie), true)
}

fn conditional_regions(c: &mut Call) -> Answer {
    let fail = |c: &mut Call, e: V| {
        c.show("cachedChart", Cv::NULL);
        c.show("cachedError", e.clone());
        Ok(vec![("result".into(), Cv::from(e))])
    };
    let chart = match first(c, "chart") {
        v if v.is_nullish() => {
            c.show("cachedChart", Cv::NULL);
            c.show("cachedError", V::Null);
            return Ok(vec![("result".into(), Cv::NULL)]);
        }
        Cv::Json(j) if j.get("__chart") == Some(&Json::Bool(true)) => j,
        _ => return fail(c, err(ErrorCode::Type, "Conditional Regions takes a Scatter, XY Line or Bubble chart")),
    };
    let op = json_text(field(&chart, "op"));
    if !XY_OPS.contains(&op.as_str()) {
        let e = err(
            ErrorCode::Type,
            format!("Conditional Regions takes a Scatter, XY Line or Bubble chart, not a {op} chart"),
        );
        return fail(c, e);
    }
    let cuts_json = chart_cuts(&chart, op != "xyline");
    let cuts: Cuts = serde_json::from_value(cuts_json.clone()).unwrap_or_default();
    c.show("cachedChart", Cv::Json(chart));
    c.show("cachedCuts", whole(cuts_json));
    let points = first(c, "points");
    if points.is_nullish() {
        c.show("cachedError", V::Null);
        c.show("cachedPoints", Cv::NULL);
        return Ok(vec![("result".into(), Cv::NULL)]);
    }
    let cols = frame_columns(&points);
    if cols.len() < 2 {
        let e = err(ErrorCode::Value, "Points needs an x column and a y column");
        c.show("cachedError", e.clone());
        c.show("cachedPoints", Cv::NULL);
        return Ok(vec![("result".into(), Cv::from(e))]);
    }
    // A Labels or Values card answers an item of its list, by the item's place in it.
    let op = c.field_str("op", "bool").to_string();
    let (list_key, marks_key, third) = match op.as_str() {
        "text" => (Some("labels"), "regionLabels", "label"),
        "num" => (Some("values"), "regionValues", "value"),
        _ => (None, "regionMarks", "in"),
    };
    let items: Vec<V> =
        list_key.map_or_else(Vec::new, |k| super::stats::items(&c.read_input(k, list(Vec::new()))).to_vec());
    c.show("cachedLabels", list(items.iter().map(|v| V::str(&value_text(v))).collect()));
    let marks = c.field(marks_key).and_then(Json::as_object).cloned().unwrap_or_default();
    let listed = list_key.is_some();
    let read = |k: &str| -> Option<i64> {
        let m = marks.get(k)?;
        if listed {
            m.as_f64().filter(|i| *i >= 0.0 && (*i as usize) < items.len()).map(|i| i as i64)
        } else {
            m.as_bool().map(i64::from)
        }
    };
    // A disagreement on a line goes to TRUE, or to the item earliest in the list.
    let tie: fn(i64, i64) -> i64 = if listed { i64::min } else { i64::max };
    let inclusive = c.field_str("mode", "inclusive") != "strict";
    let scale = cuts.scale();
    let flips = c.field("margin").and_then(Json::as_bool).unwrap_or(false).then(|| {
        let reach = 1e4 * (1.0 + scale);
        flip_pieces(&cuts, &read, reach, 1e-6 * if scale > 0.0 { scale } else { 1.0 })
    });
    let rows = cols[0].values.len().max(cols[1].values.len());
    let at: Vec<Option<(f64, f64)>> =
        Vec::from_fn(rows, |r| Some((finite(&cell(&cols[0], r))?, finite(&cell(&cols[1], r))?)));
    let present: Vec<(f64, f64)> = at.iter().flatten().copied().collect();
    let grid = flips.as_deref().map(|pieces| PieceGrid::build(pieces, &present));
    let (mut answers, mut margins, mut shown) = (Vec::with_capacity(rows), Vec::with_capacity(rows), Vec::new());
    for &point in &at {
        let Some((x, y)) = point else {
            answers.push(V::Null);
            margins.push(V::Null);
            continue;
        };
        let (mark, on_line) = point_mark(&cuts, scale, &read, tie, inclusive, x, y);
        answers.push(match mark {
            None => V::Null,
            Some(i) if op == "num" => V::Num(super::kit::num(&items[i as usize])),
            Some(i) if listed => V::str(&value_text(&items[i as usize])),
            Some(i) => V::Bool(i == 1),
        });
        if let Some(grid) = &grid {
            let d = grid.nearest(x, y);
            // As close as counts as on a line is on it: 0, not what rounding leaves.
            let near = 1e-9 * scale.max(x.abs()).max(y.abs());
            margins.push(if !d.is_finite() { V::Null } else { V::Num(if d <= near { 0.0 } else { d }) });
        }
        let shown_mark = match mark {
            None => Json::Null,
            Some(i) if listed => jn(i as f64),
            Some(i) => Json::Bool(i == 1),
        };
        shown.push(json!([jn(x), jn(y), shown_mark, on_line]));
    }
    let mut proposed = vec![cols[0].name.clone(), cols[1].name.clone(), third.to_string()];
    if flips.is_some() {
        proposed.push("margin".into());
    }
    let names = crate::frame::make_headers(&proposed, proposed.len());
    let axis = |k: usize| {
        let mut col = cols[k].clone();
        col.name = names[k].clone();
        col.values = Vec::from_fn(rows, |r| cell(&cols[k], r));
        col
    };
    let plain = |name: &str, ty: FrameColType, values: Vec<V>| Column {
        name: name.to_string(),
        ty,
        values,
        unit: None,
        format: None,
        raw: None,
    };
    let ty = match op.as_str() {
        "text" => FrameColType::String,
        "num" => FrameColType::Number,
        _ => FrameColType::Logical,
    };
    let mut columns = vec![axis(0), axis(1), plain(&names[2], ty, answers)];
    if flips.is_some() {
        columns.push(plain(&names[3], FrameColType::Number, margins));
    }
    let out = Cv::Frame(Rc::new(Frame { columns, total_rows: None, approx: None, source: None, layout: None }));
    c.show("cachedError", V::Null);
    c.show("cachedPoints", whole(Json::Array(shown)));
    Ok(vec![("result".into(), out)])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_reads_on_off_or_a_shape() {
        let read = |v: &str| parse_chart_options(&format!("marker={v}")).get("marker").cloned();
        assert_eq!(read("on"), Some(json!(true)));
        assert_eq!(read("off"), Some(json!(false)));
        assert_eq!(read("s"), Some(json!("square")));
        assert_eq!(read("D"), Some(json!("diamond")));
        assert_eq!(read("*"), Some(json!("star")));
        assert_eq!(read("Triangle"), Some(json!("triangle")));
        assert_eq!(read("x"), Some(json!("cross")));
        assert_eq!(read("v"), Some(json!("triangle")));
        assert_eq!(read("."), Some(json!("circle")));
        assert_eq!(read("p"), Some(json!("circle")));
        assert_eq!(read("pentagon"), None);
        let o = parse_chart_options("marker=^");
        assert_eq!(marker_for("scatter", &o, 2), json!("triangle"));
        assert_eq!(marker_for("scatter", &parse_chart_options("marker=off"), 1), json!(false));
        assert_eq!(marker_for("xyline", &Obj::new(), 2), json!(false));
        assert_eq!(marker_for("scatter", &Obj::new(), 2), json!(true));
    }

    #[test]
    fn an_xy_merge_refuses_a_line_on_the_right_axis_rather_than_drop_it() {
        let line = |o: Json| json!({ "__chart": true, "op": "line", "values": [1, 2, 3], "options": o });
        assert!(source_as_xy(&line(json!({})), 1).is_ok());
        assert!(source_as_xy(&line(json!({ "secondary_y": true })), 2).is_err());
    }

    #[test]
    fn secondary_y_reads_true_or_names_and_never_a_name_as_a_flag() {
        let read = |v: &str| parse_chart_options(&format!("secondary_y={v}")).get("secondary_y").cloned();
        assert_eq!(read("True"), Some(json!(true)));
        assert_eq!(read("false"), None);
        assert_eq!(read(" Margin , Cost ,"), Some(json!(["Margin", "Cost"])));
        assert_eq!(read("y"), Some(json!(["y"])));
    }

    #[test]
    fn secondary_y_names_take_the_series_spelling_or_are_refused() {
        let mut o = parse_chart_options("secondary_y=margin");
        assert!(right_axis_names("line", &mut o, &["Sales", "Margin"]).is_none());
        assert_eq!(o["secondary_y"], json!(["Margin"]));
        let mut one = parse_chart_options("secondary_y=Margin");
        assert!(right_axis_names("column", &mut one, &["Margin"]).is_none());
        assert_eq!(one["secondary_y"], json!(true));
        let mut typo = parse_chart_options("secondary_y=Marign");
        assert!(matches!(right_axis_names("area", &mut typo, &["Sales", "Margin"]), Some(V::Err(_))));
        let mut list = parse_chart_options("secondary_y=Margin");
        assert!(matches!(right_axis_names("line", &mut list, &[]), Some(V::Err(_))));
        let mut bar = parse_chart_options("secondary_y=Sales");
        assert!(right_axis_names("bar", &mut bar, &["Sales"]).is_none());
        assert!(!bar.contains_key("secondary_y"), "a Bar keeps no right axis for a Merge Plots to read");
    }

    #[test]
    fn calendar_periods_start_on_monday_the_first_and_new_year() {
        // 46023 is 01-Jan-2026, a Thursday; 45658 is Wednesday 01-Jan-2025, whose ISO week opens Monday 30-Dec-2024.
        assert_eq!(calendar_period_start(46023, "week"), 46020);
        assert_eq!(calendar_period_start(46020, "week"), 46020);
        assert_eq!(calendar_period_start(46026, "week"), 46020);
        assert_eq!(calendar_period_start(46027, "week"), 46027);
        assert_eq!(calendar_period_start(45658, "week"), 45656);
        // 15-Mar-2026 is 46096; 01-Mar-2026 is 46082.
        assert_eq!(calendar_period_start(46096, "month"), 46082);
        assert_eq!(calendar_period_start(46096, "year"), 46023);
        assert_eq!(calendar_period_start(46096, "day"), 46096);
        // A leap day and a day before 1900 bucket as any other.
        assert_eq!(calendar_period_start(45351, "month"), 45323);
        assert_eq!(calendar_period_start(-100, "year"), crate::date_serial::days_from_civil(1899, 1, 1) + 25569);
    }

    /// The walk before the indices: every flow that would close a loop, in order, from string sets.
    fn by_names((sources, targets, values): Flows) -> (Flows, usize) {
        let mut adj: HashMap<String, Vec<String>> = HashMap::new();
        let reaches = |adj: &HashMap<String, Vec<String>>, from: &str, to: &str| {
            let mut seen = std::collections::HashSet::new();
            let mut stack = vec![from.to_string()];
            while let Some(n) = stack.pop() {
                if n == to {
                    return true;
                }
                if seen.insert(n.clone()) {
                    stack.extend(adj.get(&n).into_iter().flatten().cloned());
                }
            }
            false
        };
        let (mut s, mut t, mut v, mut dropped) = (Vec::new(), Vec::new(), Vec::new(), 0);
        for ((src, tgt), val) in sources.into_iter().zip(targets).zip(values) {
            let plain = src.is_empty() || tgt.is_empty() || src == tgt || val.is_nan() || val <= 0.0;
            if !plain && reaches(&adj, &tgt, &src) {
                dropped += 1;
                continue;
            }
            if !plain {
                let out = adj.entry(src.clone()).or_default();
                if !out.contains(&tgt) {
                    out.push(tgt.clone());
                }
            }
            s.push(src);
            t.push(tgt);
            v.push(val);
        }
        ((s, t, v), dropped)
    }

    fn keys(chart: Json, by_x: bool, xs: &[f64], ys: &[f64]) -> Vec<String> {
        region_keys(&chart_cuts(&chart, by_x).to_string(), xs, ys).split('\n').map(String::from).collect()
    }

    #[test]
    fn regions_split_by_reference_lines_and_by_each_curve() {
        // y = x from 0 to 10, a vertical line at x = 5 and a horizontal one at y = 8; a point and a band cut nothing.
        let chart = json!({
            "payload": { "series": [{ "points": [{ "x": 0, "y": 0 }, { "x": 10, "y": 10 }] }] },
            "refs": [{ "x": 5 }, { "y": 8 }, { "x": 1, "y": 1 }, { "x": 2, "x2": 3 }],
        });
        let got = keys(chart, false, &[2.0, 2.0, 7.0, 7.0, 9.0], &[1.0, 3.0, 1.0, 9.0, 9.5]);
        assert_eq!(got, ["0.0.1", "0.0.0", "1.0.1", "1.1.0", "1.1.0"]);
    }

    #[test]
    fn a_closed_curve_has_an_inside() {
        let sq: Vec<Json> =
            [(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)].iter().map(|(x, y)| json!({ "x": x, "y": y })).collect();
        let got =
            keys(json!({ "payload": { "series": [{ "points": sq }] } }), false, &[2.0, 6.0, 2.0], &[2.0, 2.0, 6.0]);
        assert_eq!(got, ["0.0.1", "0.0.0", "0.0.0"]);
    }

    #[test]
    fn a_gap_in_a_line_joins_nothing_across_it() {
        let pts = json!([{ "x": 0, "y": 5 }, { "x": 2, "y": 5 }, null, { "x": 8, "y": 5 }, { "x": 10, "y": 5 }]);
        let got =
            keys(json!({ "payload": { "series": [{ "points": pts }] } }), false, &[1.0, 5.0, 9.0], &[0.0, 0.0, 0.0]);
        assert_eq!(got, ["0.0.1", "0.0.0", "0.0.1"]);
    }

    #[test]
    fn an_open_line_carries_on_past_its_ends() {
        // y = x from 2 to 8: past either end the line still divides above from below.
        let pts = json!([{ "x": 2, "y": 2 }, { "x": 8, "y": 8 }]);
        let got = keys(
            json!({ "payload": { "series": [{ "points": pts }] } }),
            false,
            &[12.0, 12.0, -3.0, -3.0],
            &[0.0, 20.0, -9.0, 0.0],
        );
        assert_eq!(got, ["0.0.1", "0.0.0", "0.0.1", "0.0.0"]);
    }

    #[test]
    fn margin_is_the_distance_to_where_the_answer_flips() {
        // x = 5 and y = 5; every quarter TRUE but the lower right, so only two half-lines flip.
        let chart = json!({ "payload": { "series": [] }, "refs": [{ "x": 5 }, { "y": 5 }] });
        let cuts: Cuts = serde_json::from_value(chart_cuts(&chart, false)).unwrap();
        let marks = [("0.0.", 1), ("0.1.", 1), ("1.0.", 0), ("1.1.", 1)];
        let read = |k: &str| marks.iter().find(|(m, _)| *m == k).map(|(_, v)| *v);
        let pieces = flip_pieces(&cuts, &read, 1e4, 1e-6);
        let grid = PieceGrid::build(&pieces, &[(2.0, 1.0), (2.0, 8.0)]);
        let margin = |x: f64, y: f64| grid.nearest(x, y);
        assert!((margin(2.0, 1.0) - 3.0).abs() < 1e-9);
        // Above y = 5 the line x = 5 has TRUE on both sides, so the nearest flip is the corner.
        assert!((margin(2.0, 8.0) - 18f64.sqrt()).abs() < 1e-9);
        let all_true = |_: &str| Some(1);
        assert!(flip_pieces(&cuts, &all_true, 1e4, 1e-6).is_empty());
    }

    #[test]
    fn the_index_answers_as_checking_every_segment_does() {
        // A wiggly open line, a closed loop and reference lines, against the plain all-segments reading.
        let wave: Vec<Json> = (0..400)
            .map(|i| {
                let t = f64::from(i) / 399.0 * 10.0;
                json!({ "x": t, "y": 5.0 + 3.0 * (3.0 * t).sin() })
            })
            .collect();
        let ring: Vec<Json> = (0..=60)
            .map(|i| {
                let a = f64::from(i) / 60.0 * std::f64::consts::TAU;
                json!({ "x": 5.0 + 2.0 * a.cos(), "y": 5.0 + 2.0 * a.sin() })
            })
            .collect();
        let chart = json!({ "payload": { "series": [{ "points": wave }, { "points": ring }] }, "refs": [{ "x": 3 }, { "x": 7.5 }, { "y": 4 }] });
        let cuts: Cuts = serde_json::from_value(chart_cuts(&chart, false)).unwrap();
        let plain_key = |x: f64, y: f64| {
            let mut key = format!(
                "{}.{}.",
                cuts.xs.iter().filter(|&&k| k <= x).count(),
                cuts.ys.iter().filter(|&&k| k <= y).count()
            );
            for (k, curve) in cuts.curves.iter().enumerate() {
                let n = curve
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .chain(cuts.tails.get(k).into_iter().flat_map(|t| t.as_chunks::<4>().0))
                    .filter(|s| (s[0] <= x) != (s[2] <= x) && s[1] + (x - s[0]) * (s[3] - s[1]) / (s[2] - s[0]) > y)
                    .count();
                key.push(if n % 2 == 1 { '1' } else { '0' });
            }
            key
        };
        let mut seed = 11u64;
        let mut r = || {
            seed = seed * 48271 % 2147483647;
            seed as f64 / 2147483647.0 * 14.0 - 2.0
        };
        let pts: Vec<(f64, f64)> = Vec::from_fn(3000, |_| (r(), r()));
        for &(x, y) in &pts {
            assert_eq!(region_key(&cuts, x, y), plain_key(x, y), "at ({x}, {y})");
        }
        // Points on the lines are found on them.
        assert!(touched_regions(&cuts, cuts.scale(), 3.0, 1.0).is_some());
        assert!(touched_regions(&cuts, cuts.scale(), 7.0, 5.0).is_some());
        let read = |k: &str| Some(i64::from(k.as_bytes()[k.len() - 2] == b'1') + 2 * i64::from(k.ends_with('1')));
        let pieces = flip_pieces(&cuts, &read, 1e4 * (1.0 + cuts.scale()), 1e-6 * cuts.scale());
        let grid = PieceGrid::build(&pieces, &pts);
        for &(x, y) in &pts {
            let plain = pieces.iter().map(|p| segment_distance(&p.seg, x, y)).fold(f64::INFINITY, f64::min);
            assert!((grid.nearest(x, y) - plain).abs() < 1e-12, "at ({x}, {y})");
        }
    }

    #[test]
    fn scatter_points_join_in_order_of_x() {
        // Out of order, (0,0) (10,0) (5,10) would zigzag; by x it is a tent peaking at x = 5.
        let pts = json!([{ "x": 0, "y": 0 }, { "x": 10, "y": 0 }, { "x": 5, "y": 10 }]);
        let got =
            keys(json!({ "payload": { "series": [{ "points": pts }] } }), true, &[5.0, 5.0, 2.0], &[9.0, 11.0, 5.0]);
        assert_eq!(got, ["0.0.1", "0.0.0", "0.0.0"]);
    }

    #[test]
    fn a_point_on_a_line_counts_only_under_le() {
        let chart = json!({ "payload": { "series": [] }, "refs": [{ "x": 5 }] });
        let cuts: Cuts = serde_json::from_value(chart_cuts(&chart, false)).unwrap();
        let at = |marks: &[(&str, i64)], tie: fn(i64, i64) -> i64, inclusive: bool, x: f64| {
            let read = |k: &str| marks.iter().find(|(m, _)| *m == k).map(|(_, v)| *v);
            point_mark(&cuts, cuts.scale(), &read, tie, inclusive, x, 3.0)
        };
        // Bool: TRUE is 1 and wins a disagreement.
        assert_eq!(at(&[("0.0.", 1)], i64::max, true, 5.0), (Some(1), true));
        assert_eq!(at(&[("0.0.", 1)], i64::max, false, 5.0), (None, true));
        assert_eq!(at(&[("0.0.", 0), ("1.0.", 1)], i64::max, true, 5.0), (Some(1), true));
        assert_eq!(at(&[("0.0.", 0), ("1.0.", 0)], i64::max, true, 5.0), (Some(0), true));
        assert_eq!(at(&[], i64::max, true, 5.0), (None, true));
        assert_eq!(at(&[("0.0.", 1)], i64::max, false, 4.0), (Some(1), false));
        // Text: the label earliest in the list wins.
        assert_eq!(at(&[("0.0.", 2), ("1.0.", 1)], i64::min, true, 5.0), (Some(1), true));
    }

    #[test]
    fn acyclic_flows_drops_what_the_name_walk_dropped() {
        let mut seed = 7u64;
        let mut next = |m: u64| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) % m
        };
        let mut drops = 0;
        for _ in 0..300 {
            let nodes = 2 + next(9);
            let flows = 1 + next(40);
            let mut f: Flows = (Vec::new(), Vec::new(), Vec::new());
            for _ in 0..flows {
                let name = |k: u64| if k == nodes { String::new() } else { format!("n{k}") };
                f.0.push(name(next(nodes + 1)));
                f.1.push(name(next(nodes + 1)));
                f.2.push([1.0, 2.0, 0.0, -1.0, f64::NAN][next(5) as usize]);
            }
            let (got, want) = (acyclic_flows(f.clone()), by_names(f));
            assert_eq!(format!("{got:?}"), format!("{want:?}"));
            drops += got.1;
        }
        assert!(drops > 100, "{drops}");
    }
}
