//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The quickest way across a world: by foot over land, easy ground faster than hard, and by ship where that is allowed and
//! saves time. A road is easy going whatever it crosses.

use super::{Road, World, BIOMES};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashSet};

/// Kilometers a ship makes in a day.
const SAIL: f64 = 130.0;
/// Days spent finding a ship and loading it.
const BOARD: f64 = 1.0;

/// How hard a road is to travel, against open grass at 1.
const ROAD: f64 = 0.8;

/// The steps from tile to tile that a road covers, both ways.
pub struct Paved(HashSet<(u32, u32)>);

impl Paved {
    pub fn of<'a>(roads: impl Iterator<Item = &'a Road>) -> Paved {
        Paved(roads.flat_map(|r| r.path.windows(2)).flat_map(|s| [(s[0], s[1]), (s[1], s[0])]).collect())
    }

    pub fn covers(&self, a: usize, b: usize) -> bool {
        self.0.contains(&(a as u32, b as u32))
    }
}

pub struct Journey {
    pub path: Vec<u32>,
    /// Days from the start to each tile of the path.
    pub days: Vec<f64>,
}

/// Days from a tile to the one beside it at `pace` kilometers a day on open grass; none where there is no way.
fn step(w: &World, roads: &Paved, a: usize, b: usize, pace: f64, ships: bool) -> Option<f64> {
    let (wet_a, wet_b) = (w.is_water(a), w.is_water(b));
    if wet_a || wet_b {
        if !ships {
            return None;
        }
        let half = |t: usize| {
            let km = w.tile_km / 2.0;
            if w.is_water(t) {
                km / SAIL
            } else {
                km * BIOMES[usize::from(w.biome[t])].crossing / pace
            }
        };
        return Some(half(a) + half(b) + if wet_a == wet_b { 0.0 } else { BOARD / 2.0 });
    }
    let climb = (w.elevation[b] - w.elevation[a]).abs() / 1000.0;
    if roads.covers(a, b) {
        // It winds round the worst of a climb.
        return Some(w.tile_km * ROAD * (1.0 + climb / 2.0) / pace);
    }
    let hard = (BIOMES[usize::from(w.biome[a])].crossing + BIOMES[usize::from(w.biome[b])].crossing) / 2.0;
    Some(w.tile_km * hard * (1.0 + climb) / pace)
}

/// Dijkstra, as Shortest Path's: a tie keeps the first way found.
pub fn journey(w: &World, roads: &Paved, from: usize, to: usize, pace: f64, ships: bool) -> Option<Journey> {
    let n = w.grid.len();
    let mut days = vec![f64::INFINITY; n];
    let mut prev = vec![usize::MAX; n];
    let mut done = vec![false; n];
    let mut heap = BinaryHeap::new();
    days[from] = 0.0;
    heap.push(Reverse((0u64, from)));
    while let Some(Reverse((_, t))) = heap.pop() {
        if t == to {
            break;
        }
        if std::mem::replace(&mut done[t], true) {
            continue;
        }
        for b in w.grid.around(t) {
            let Some(d) = step(w, roads, t, b, pace, ships) else { continue };
            let d = days[t] + d;
            if d < days[b] - 1e-12 {
                days[b] = d;
                prev[b] = t;
                heap.push(Reverse((d.to_bits(), b)));
            }
        }
    }
    if !days[to].is_finite() {
        return None;
    }
    let mut path = vec![to];
    while let Some(&t) = path.last().filter(|t| **t != from) {
        path.push(prev[t]);
    }
    path.reverse();
    Some(Journey { days: path.iter().map(|t| days[*t]).collect(), path: path.into_iter().map(|t| t as u32).collect() })
}

#[cfg(test)]
mod tests {
    use super::super::hex::Grid;
    use super::super::land::{make, Making, Shape};
    use super::*;

    #[test]
    fn a_way_is_unbroken_and_a_ship_only_helps() {
        let w = make(
            &Making {
                seed: 7,
                grid: Grid { cols: 80, rows: 50 },
                tile_km: 30.0,
                shape: Shape::Continents,
                land: 0.35,
                north: 65.0,
                south: 5.0,
                warmth: 0.0,
                wetness: 1.0,
                names: Default::default(),
                relief: None,
            },
            &[],
        );
        let none = Paved::of(std::iter::empty());
        let land: Vec<usize> = (0..w.grid.len()).filter(|t| w.land[*t] == 1).collect();
        let (a, b) = (land[0], land[land.len() - 1]);
        let walk = journey(&w, &none, a, b, 30.0, false).expect("one landmass, one way");
        assert_eq!((walk.path[0] as usize, walk.path[walk.path.len() - 1] as usize), (a, b));
        assert!(walk.path.windows(2).all(|p| w.grid.distance(p[0] as usize, p[1] as usize) == 1));
        assert!(walk.path.iter().all(|t| !w.is_water(*t as usize)));
        assert!(walk.days.windows(2).all(|d| d[1] > d[0]));
        let sail = journey(&w, &none, a, b, 30.0, true).expect("the walk is still there");
        assert!(sail.days[sail.days.len() - 1] <= walk.days[walk.days.len() - 1]);
        let far = (0..w.grid.len()).find(|t| w.land[*t] == 2).expect("a second landmass");
        assert!(journey(&w, &none, a, far, 30.0, false).is_none() && journey(&w, &none, a, far, 30.0, true).is_some());
        let roads = [Road { built: 0, lost: None, path: walk.path.clone() }];
        let paved = journey(&w, &Paved::of(roads.iter()), a, b, 30.0, false).expect("the road itself");
        assert!(paved.days[paved.days.len() - 1] < walk.days[walk.days.len() - 1]);
        assert_eq!(journey(&w, &none, a, a, 30.0, false).map(|j| j.path.len()), Some(1));
    }
}
