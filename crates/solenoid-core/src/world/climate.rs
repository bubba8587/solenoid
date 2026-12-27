//! [[worldbuilding-pack]], [[B15]] leanCore.
//! Warmth, rain, and what grows: by latitude and height, and by the winds, which carry the sea's water inland and drop it on
//! the first mountains they meet.

use super::chance::noise;
use super::hex::ROW;
use super::land::Making;
use super::{
    World, DESERT, FOREST, GRASSLAND, ICE, JUNGLE, MOUNTAIN, RAINFOREST, SAVANNA, STEPPE, TAIGA, TUNDRA, WETLAND,
};

/// °C lost a kilometer up.
const LAPSE: f64 = 6.0;

fn latitude(m: &Making, tile: usize) -> f64 {
    let row = (tile / m.grid.cols) as f64;
    let share = row / (m.grid.rows.max(2) - 1) as f64;
    m.north + (m.south - m.north) * share
}

pub fn temperature(m: &Making, height: &[f64], sea: &[bool]) -> Vec<f64> {
    let short = (m.grid.cols as f64).min(m.grid.rows as f64 * ROW).max(1.0);
    (0..m.grid.len())
        .map(|t| {
            let s = libm::sin(latitude(m, t).to_radians());
            let (x, y) = m.grid.center(t);
            let local = noise(m.seed ^ 0x7e3, x / short * 5.0, y / short * 5.0, 3) * 3.5;
            let up = if sea[t] { 0.0 } else { height[t].max(0.0) / 1000.0 };
            28.0 - 36.0 * s * s - 9.0 * s * s * s * s + m.warmth + local - LAPSE * up
        })
        .collect()
}

/// How wet a latitude is by nature, from 0 to about 1: the wet equator, the dry horse latitudes, the wet westerlies, the
/// dry poles.
fn belt(lat: f64) -> f64 {
    let a = lat.abs();
    let points = [
        (0.0, 1.25),
        (10.0, 1.05),
        (20.0, 0.45),
        (28.0, 0.3),
        (38.0, 0.6),
        (50.0, 0.85),
        (62.0, 0.65),
        (75.0, 0.35),
        (90.0, 0.2),
    ];
    let i = points.iter().rposition(|p| p.0 <= a).unwrap_or(0).min(points.len() - 2);
    let ((x0, y0), (x1, y1)) = (points[i], points[i + 1]);
    y0 + (y1 - y0) * ((a - x0) / (x1 - x0)).clamp(0.0, 1.0)
}

/// The share of a latitude's wind that blows from the west: the trades and the polar winds come from the east.
fn westerly(lat: f64) -> f64 {
    let a = lat.abs();
    ((a - 26.0) / 8.0).clamp(0.0, 1.0) * ((68.0 - a) / 8.0).clamp(0.0, 1.0)
}

pub fn rainfall(m: &Making, height: &[f64], sea: &[bool]) -> Vec<f64> {
    let g = m.grid;
    let short = (g.cols as f64).min(g.rows as f64 * ROW).max(1.0);
    let from_west = blow(m, height, sea, true);
    let from_east = blow(m, height, sea, false);
    let mut rain: Vec<f64> = (0..g.len())
        .map(|t| {
            // A wind is worked out along a row, but none keeps to one: the belts and what the winds bring both bend.
            let (x, y) = g.center(t);
            let bend = noise(m.seed ^ 0x5b7, x / short * 3.5, y / short * 3.5, 4);
            let lat = latitude(m, t) + bend * 9.0;
            let w = westerly(lat);
            let (col, row) = g.at(t);
            let row = (row as f64 + bend * 0.2 * short).clamp(0.0, (g.rows - 1) as f64) as usize;
            let from = row * g.cols + col;
            (from_west[from] * w + from_east[from] * (1.0 - w)) * (0.35 + belt(lat))
        })
        .collect();
    // Weather wanders: a few rounds of mixing take the wind's straight lines out.
    for _ in 0..3 {
        let before = rain.clone();
        for t in 0..g.len() {
            let (mut sum, mut n) = (before[t] * 2.0, 2.0);
            for b in g.around(t) {
                sum += before[b];
                n += 1.0;
            }
            rain[t] = sum / n;
        }
    }
    for (t, r) in rain.iter_mut().enumerate() {
        let (x, y) = g.center(t);
        let local = 1.0 + noise(m.seed ^ 0x4a1, x / short * 6.0, y / short * 6.0, 3) * 0.45;
        *r = (*r * local * 2150.0 * m.wetness).clamp(0.0, 9000.0);
    }
    rain
}

/// The rain one steady wind leaves, crossing the map a column at a time: it fills over the sea, gives some of its water to
/// every tile of land, more where the ground rises, and takes a little back from what it wetted.
fn blow(m: &Making, height: &[f64], sea: &[bool], from_west: bool) -> Vec<f64> {
    let g = m.grid;
    // A step of wind is a tile; how much falls in one is set by the map's size, so a finer map has the same deserts.
    let step = 60.0 / g.cols as f64;
    let mut air = vec![0.8_f64; g.rows];
    let mut rain = vec![0.0; g.len()];
    let ground = |t: usize| if sea[t] { 0.0 } else { height[t].max(0.0) };
    for i in 0..g.cols {
        let c = if from_west { i } else { g.cols - 1 - i };
        for (r, a) in air.iter_mut().enumerate() {
            let t = r * g.cols + c;
            if sea[t] {
                rain[t] = *a * 0.6;
                *a += (1.0 - *a) * (0.16 * step).min(1.0);
                continue;
            }
            let back = if i == 0 {
                ground(t)
            } else if from_west {
                ground(t - 1)
            } else {
                ground(t + 1)
            };
            let rise = ((ground(t) - back) / 1000.0).max(0.0);
            let falls = (*a * (0.045 * step + 0.38 * rise)).min(*a * 0.7);
            rain[t] = *a * 0.55 + falls * 1.6;
            *a = (*a - falls * 0.8).max(0.04);
        }
        let before = air.clone();
        for r in 0..g.rows {
            let (up, low) = (before[r.saturating_sub(1)], before[(r + 1).min(g.rows - 1)]);
            air[r] = before[r] * 0.7 + (up + low) * 0.15;
        }
    }
    rain
}

/// What grows on a land tile, by its warmth, its rain and its height.
pub fn biome(w: &World, t: usize) -> u8 {
    let (warm, rain, high) = (w.temperature[t], w.rainfall[t], w.elevation[t]);
    let rise = w.grid.around(t).map(|b| high - w.elevation[b].max(0.0)).fold(0.0, f64::max);
    if warm < -9.0 {
        return ICE;
    }
    if high > 2300.0 || (high > 1300.0 && rise > 750.0) {
        return MOUNTAIN;
    }
    if warm < -1.5 {
        return TUNDRA;
    }
    // Low flat wet ground with water standing beside it.
    let wet = w.flow[t] > 0.0 && rain > 900.0 && high < 60.0 && rise < 25.0;
    if wet && w.grid.around(t).filter(|b| w.is_water(*b) || w.elevation[*b] <= 0.0).count() >= 2 {
        return WETLAND;
    }
    if warm < 5.0 {
        return if rain < 260.0 { STEPPE } else { TAIGA };
    }
    // The warmer it is, the more rain the same plants need.
    let thirst = 90.0 + warm.max(0.0) * 11.0;
    if rain < thirst {
        return if warm < 12.0 { STEPPE } else { DESERT };
    }
    if warm >= 20.0 {
        return match rain {
            r if r < 1150.0 => SAVANNA,
            r if r < 1600.0 => FOREST,
            _ => JUNGLE,
        };
    }
    match rain {
        r if r < 1.35 * thirst => STEPPE,
        r if r < 640.0 => GRASSLAND,
        r if r < 1700.0 => FOREST,
        _ => RAINFOREST,
    }
}
