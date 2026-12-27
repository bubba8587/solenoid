//! [[worldbuilding-pack]], [[B15]] leanCore.
//! What the ground gives, where it would be found: in veins and pastures of a few tiles, never two on one.

use super::chance::Dice;
use super::*;

pub const SALT: u8 = 1;
pub const IRON: u8 = 2;
pub const COPPER: u8 = 3;
pub const SILVER: u8 = 4;
pub const GOLD: u8 = 5;
pub const GEMS: u8 = 6;
pub const MARBLE: u8 = 7;
pub const TIMBER: u8 = 8;
pub const FURS: u8 = 9;
pub const HORSES: u8 = 10;
pub const WOOL: u8 = 11;
pub const WINE: u8 = 12;
pub const SPICES: u8 = 13;
pub const DYES: u8 = 14;
pub const AMBER: u8 = 15;
pub const FISH: u8 = 16;
pub const IVORY: u8 = 17;
pub const INCENSE: u8 = 18;

/// How much each is wanted, from 0 to 1.
pub const WORTH: [f64; GOODS.len()] =
    [0.0, 0.6, 0.6, 0.5, 0.85, 1.0, 0.95, 0.4, 0.3, 0.45, 0.55, 0.35, 0.5, 0.8, 0.6, 0.55, 0.2, 0.7, 0.7];
/// Land tiles to a tile that gives something.
const LAND_PER_GOOD: usize = 12;
/// How common each is where it can be, against the others.
const SHARE: [f64; GOODS.len()] =
    [0.0, 1.3, 1.3, 0.9, 0.5, 0.4, 0.3, 0.6, 1.3, 1.0, 1.2, 1.2, 1.0, 0.7, 0.7, 0.5, 0.0, 0.6, 0.6];
/// Fishing grounds are in the water, so they are counted apart: shore and lake tiles to one of them.
const WATER_PER_FISH: usize = 14;

/// What a tile's own ground and its neighbors' say of it.
struct Lie {
    warm: f64,
    rain: f64,
    high: f64,
    /// The most it stands above or below a neighbor.
    rise: f64,
    river: bool,
    sea: bool,
    lake: bool,
}

/// How likely a good is on a tile, 0 for never.
fn suits(good: u8, biome: u8, l: &Lie) -> f64 {
    let hills = l.rise > 130.0 && l.high > 250.0;
    let when = |yes: bool, much: f64| if yes { much } else { 0.0 };
    match good {
        SALT => when(l.rain < 520.0 && l.warm > 4.0 && l.high < 400.0, if l.sea || l.lake { 1.0 } else { 0.35 }),
        IRON => when(hills, 0.8),
        COPPER => when(hills, if l.rain < 600.0 { 0.9 } else { 0.5 }),
        SILVER => when(l.high > 850.0 && l.rise > 200.0, 0.9),
        GOLD => when(l.high > 500.0 && l.rise > 200.0, if l.river { 1.0 } else { 0.6 }),
        GEMS => when(l.high > 700.0 && l.rise > 250.0, if l.warm > 12.0 { 1.0 } else { 0.5 }),
        MARBLE => when(hills && l.warm > 7.0 && l.high < 1300.0, 0.8),
        TIMBER => when(matches!(biome, FOREST | TAIGA | RAINFOREST), if l.river || l.sea { 1.0 } else { 0.5 }),
        FURS => when(matches!(biome, TAIGA | TUNDRA), if biome == TAIGA { 1.0 } else { 0.5 }),
        HORSES => when(
            matches!(biome, STEPPE | GRASSLAND | SAVANNA) && l.rise < 250.0,
            if biome == STEPPE { 1.0 } else { 0.5 },
        ),
        WOOL => {
            when(matches!(biome, GRASSLAND | STEPPE | FOREST) && l.warm < 14.0, if l.rise > 60.0 { 1.0 } else { 0.5 })
        }
        WINE => when((10.0..19.0).contains(&l.warm) && (300.0..1000.0).contains(&l.rain) && l.rise > 40.0, 1.0),
        SPICES => when(l.warm > 20.0 && l.rain > 1100.0, 1.0),
        DYES => when(l.warm > 16.0 && l.rain > 450.0, if l.sea { 1.0 } else { 0.5 }),
        AMBER => when(l.sea && (-3.0..9.0).contains(&l.warm), 1.0),
        IVORY => when(matches!(biome, SAVANNA | JUNGLE), if biome == SAVANNA { 0.9 } else { 0.6 }),
        INCENSE => when(biome == DESERT && l.warm > 17.0, if l.sea || l.rise > 80.0 { 1.0 } else { 0.4 }),
        _ => 0.0,
    }
}

pub fn goods(w: &World) -> Vec<u8> {
    let grid = w.grid;
    let mut goods = vec![0; grid.len()];
    let mut dice = Dice::of(w.seed, "goods");
    let mut wanted: Vec<Vec<(f64, u32)>> = vec![Vec::new(); GOODS.len()];
    let (mut land, mut shallows) = (0, 0);
    for t in 0..grid.len() {
        if w.is_water(t) {
            if w.biome[t] != OCEAN {
                shallows += 1;
                wanted[usize::from(FISH)].push((dice.roll(), t as u32));
            }
            continue;
        }
        land += 1;
        let mut l = Lie {
            warm: w.temperature[t],
            rain: w.rainfall[t],
            high: w.elevation[t],
            rise: 0.0,
            river: w.river[t] != 0,
            sea: false,
            lake: false,
        };
        for n in grid.around(t) {
            l.sea |= w.is_sea(n);
            l.lake |= w.biome[n] == LAKE;
            l.rise = l.rise.max((l.high - w.elevation[n].max(0.0)).abs());
        }
        for good in 1..GOODS.len() as u8 {
            let much = suits(good, w.biome[t], &l);
            if much > 0.0 {
                wanted[usize::from(good)].push((much * dice.roll(), t as u32));
            }
        }
    }
    let most = land / LAND_PER_GOOD;
    let common = |good: usize| if wanted[good].is_empty() { 0.0 } else { SHARE[good] };
    let all: f64 = (1..GOODS.len()).map(common).sum::<f64>().max(1e-9);
    // The rarest choose first, so the common ones don't crowd them out.
    let mut order: Vec<usize> = (1..GOODS.len()).filter(|g| !wanted[*g].is_empty()).collect();
    order.sort_by(|a, b| SHARE[*a].total_cmp(&SHARE[*b]));
    for good in order {
        let spots = &mut wanted[good];
        let fish = good == usize::from(FISH);
        let count =
            if fish { shallows / WATER_PER_FISH } else { (most as f64 * SHARE[good] / all + dice.roll()) as usize };
        // No more than one place in three that could have it does.
        let count = count.min(spots.len().div_ceil(3));
        spots.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let fits: std::collections::HashSet<u32> = spots.iter().map(|s| s.1).collect();
        let mut left = count;
        for &(_, t) in spots.iter() {
            if left == 0 {
                break;
            }
            let near = grid.within(t as usize, 3);
            if goods[t as usize] != 0 || near.iter().any(|n| goods[*n] == good as u8) {
                continue;
            }
            // A vein or a pasture: the tile and up to three beside it that would have it too.
            let size = if fish { 1 } else { left.min(1 + dice.below(4)) };
            let vein = near.into_iter().take(7).filter(|n| goods[*n] == 0 && fits.contains(&(*n as u32)));
            for n in vein.take(size).collect::<Vec<_>>() {
                goods[n] = good as u8;
                left -= 1;
            }
        }
    }
    goods
}

/// How much what lies on a tile and beside it is wanted, 0 where nothing does and 1 or more where fortunes are made.
pub fn wealth(w: &World, tile: usize) -> f64 {
    let worth = |t: usize| w.goods.get(t).map_or(0.0, |g| WORTH[usize::from(*g)]);
    worth(tile) + w.grid.around(tile).map(worth).sum::<f64>()
}

/// The good most wanted on a tile or beside it.
pub fn best(w: &World, tile: usize) -> Option<&'static str> {
    let here = std::iter::once(tile).chain(w.grid.around(tile)).filter_map(|t| w.goods.get(t).copied());
    let good = here.filter(|g| *g != 0).max_by(|a, b| WORTH[usize::from(*a)].total_cmp(&WORTH[usize::from(*b)]))?;
    Some(GOODS[usize::from(good)])
}

#[cfg(test)]
mod tests {
    use super::super::land::{make, Making, Paint, Shape};
    use super::*;

    fn making(seed: u32, cols: usize, rows: usize) -> Making {
        Making {
            seed,
            grid: Grid { cols, rows },
            tile_km: 30.0,
            shape: Shape::Continents,
            land: 0.35,
            north: 65.0,
            south: 5.0,
            warmth: 0.0,
            wetness: 1.0,
            names: Default::default(),
            relief: None,
        }
    }

    #[test]
    fn goods_lie_where_they_would_and_not_too_thick() {
        let mut found = [0; GOODS.len()];
        for seed in 1..=6 {
            let w = make(&making(seed, 120, 80), &[]);
            assert_eq!(w.goods, goods(&w));
            let land = (0..w.grid.len()).filter(|t| !w.is_water(*t)).count();
            let on_land = (0..w.grid.len()).filter(|t| !w.is_water(*t) && w.goods[*t] != 0).count();
            assert!((land / 17..=land / 10).contains(&on_land), "{on_land} on {land}");
            for (t, good) in w.goods.iter().enumerate().filter(|g| *g.1 != 0) {
                found[usize::from(*good)] += 1;
                assert_eq!(w.is_water(t), *good == FISH, "{} at {t}", GOODS[usize::from(*good)]);
                assert!(w.biome[t] != OCEAN);
                assert!(*good != FURS || matches!(w.biome[t], TAIGA | TUNDRA));
                assert!(*good != SPICES || w.temperature[t] > 20.0);
                assert!(*good != AMBER || w.grid.around(t).any(|n| w.is_sea(n)));
            }
        }
        assert!(found[1..].iter().all(|n| *n > 0), "{found:?}");
    }

    #[test]
    fn a_painted_world_answers_and_a_drowned_one_has_none() {
        let m = making(3, 60, 40);
        let bare = make(&m, &[]);
        let icy: Vec<Paint> =
            (0..bare.grid.len()).map(|tile| Paint { tile, raise: 0.0, biome: Some(DESERT) }).collect();
        let w = make(&m, &icy);
        assert!(w.goods.iter().all(|g| !matches!(*g, FURS | TIMBER | HORSES)));
        assert_ne!(w.goods, bare.goods);
        let sunk: Vec<Paint> = (0..bare.grid.len()).map(|tile| Paint { tile, raise: -9000.0, biome: None }).collect();
        assert!(make(&m, &sunk).goods.iter().all(|g| matches!(*g, 0 | FISH)));
    }
}
