//! [[worldbuilding-pack]], [[B15]] leanCore.
//! Seeded chance, the same natively and in wasm: the core's `mulberry32`, and smooth noise built on whole-number hashing
//! and plain arithmetic.

/// A run of seeded draws. Each part of the world takes its own (`Dice::of`), so a change to one never shifts another.
pub struct Dice(Box<dyn FnMut() -> f64>);

impl Dice {
    pub fn of(seed: u32, part: &str) -> Dice {
        let mixed = part.bytes().fold(seed ^ 0x9e37_79b9, |h, b| (h ^ u32::from(b)).wrapping_mul(0x0100_0193));
        Dice(Box::new(crate::planners::mulberry32(mixed)))
    }

    /// From 0 up to 1.
    pub fn roll(&mut self) -> f64 {
        (self.0)()
    }

    pub fn between(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.roll()
    }

    pub fn chance(&mut self, p: f64) -> bool {
        self.roll() < p
    }

    /// Below `n`, which is at least 1.
    pub fn below(&mut self, n: usize) -> usize {
        ((self.roll() * n as f64) as usize).min(n.saturating_sub(1))
    }

    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len())]
    }
}

fn corner(seed: u32, x: i32, y: i32) -> f64 {
    let mut h = seed ^ (x as u32).wrapping_mul(0x27d4_eb2d) ^ (y as u32).wrapping_mul(0x1656_67b1);
    h = (h ^ (h >> 15)).wrapping_mul(0x85eb_ca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2_ae35);
    f64::from(h ^ (h >> 16)) / 4_294_967_295.0
}

/// Smooth noise from 0 to 1, a bump about every whole number.
fn smooth(seed: u32, x: f64, y: f64) -> f64 {
    let (fx, fy) = (x.floor(), y.floor());
    let (ix, iy) = (fx as i32, fy as i32);
    let ease = |t: f64| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    let (u, v) = (ease(x - fx), ease(y - fy));
    let top = corner(seed, ix, iy) * (1.0 - u) + corner(seed, ix + 1, iy) * u;
    let low = corner(seed, ix, iy + 1) * (1.0 - u) + corner(seed, ix + 1, iy + 1) * u;
    top * (1.0 - v) + low * v
}

/// Noise from -1 to 1 in `layers`, each twice as fine and half as strong as the one before.
pub fn noise(seed: u32, x: f64, y: f64, layers: u32) -> f64 {
    let (mut sum, mut most, mut strength, mut fine) = (0.0, 0.0, 1.0, 1.0);
    for i in 0..layers {
        // Each layer is slid off the others, so their grids don't line up.
        let slide = f64::from(i) * 17.31;
        sum += strength * (smooth(seed.wrapping_add(i * 101), x * fine + slide, y * fine - slide) * 2.0 - 1.0);
        most += strength;
        strength *= 0.5;
        fine *= 2.0;
    }
    sum / most
}

/// Ridges from 0 to 1: sharp crests where the noise crosses its middle.
pub fn ridge(seed: u32, x: f64, y: f64, layers: u32) -> f64 {
    let r = 1.0 - noise(seed, x, y, layers).abs() * 2.2;
    r.max(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_seed_draws_the_same_and_each_part_its_own() {
        let draw = |seed, part| {
            let mut d = Dice::of(seed, part);
            (0..5).map(|_| d.below(1000)).collect::<Vec<_>>()
        };
        assert_eq!(draw(7, "land"), draw(7, "land"));
        assert_ne!(draw(7, "land"), draw(7, "names"));
        assert_ne!(draw(7, "land"), draw(8, "land"));
    }

    #[test]
    fn noise_is_smooth_and_stays_in_bounds() {
        let mut last = noise(3, 0.0, 0.5, 4);
        for i in 1..4000 {
            let n = noise(3, f64::from(i) * 0.01, 0.5, 4);
            assert!((-1.0..=1.0).contains(&n) && (n - last).abs() < 0.25);
            last = n;
        }
    }
}
