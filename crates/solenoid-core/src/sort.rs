// [[C130]] rustCore
//! A stable sort that never panics: a comparator that isn't a strict weak order (a NaN, mixed kinds compared as
//! text) must not panic the engine, as `slice::sort_by` may.

use std::cmp::Ordering;

pub fn stable_sort_by<T: Clone>(v: &mut Vec<T>, mut cmp: impl FnMut(&T, &T) -> Ordering) {
    let n = v.len();
    if n < 2 {
        return;
    }
    // Insertion-sort runs of 16, then merge bottom-up; every step only asks "is b before a?".
    const RUN: usize = 16;
    for start in (0..n).step_by(RUN) {
        let end = (start + RUN).min(n);
        for i in start + 1..end {
            let mut j = i;
            while j > start && cmp(&v[j], &v[j - 1]) == Ordering::Less {
                v.swap(j, j - 1);
                j -= 1;
            }
        }
    }
    let mut buf: Vec<T> = Vec::with_capacity(n);
    let mut width = RUN;
    while width < n {
        buf.clear();
        let mut lo = 0;
        while lo < n {
            let mid = (lo + width).min(n);
            let hi = (lo + 2 * width).min(n);
            let (mut i, mut j) = (lo, mid);
            while i < mid && j < hi {
                if cmp(&v[j], &v[i]) == Ordering::Less {
                    buf.push(v[j].clone());
                    j += 1;
                } else {
                    buf.push(v[i].clone());
                    i += 1;
                }
            }
            buf.extend_from_slice(&v[i..mid]);
            buf.extend_from_slice(&v[j..hi]);
            lo = hi;
        }
        std::mem::swap(v, &mut buf);
        width *= 2;
    }
}

/// A number's bits as an unsigned key in the number's order, -0 with 0.
pub fn ordered_bits(n: f64) -> u64 {
    let bits = (n + 0.0).to_bits();
    bits ^ ((bits as i64 >> 63) as u64 | 1 << 63)
}

/// Below this a comparison sort is quicker than counting bytes.
const RADIX_FROM: usize = 512;

/// The stable sort by a whole-number key: a byte at a time from the lowest, skipping each byte every key shares
/// ([[engineering#Performance]] linearWork).
pub fn sort_by_bits<T: Copy>(v: &mut Vec<T>, key: impl Fn(&T) -> u64) {
    let n = v.len();
    if n < RADIX_FROM || u32::try_from(n).is_err() || v.is_sorted_by_key(&key) {
        return v.sort_by_key(key);
    }
    if v.is_sorted_by(|a, b| key(a) > key(b)) {
        return v.reverse();
    }
    let mut counts = [[0u32; 256]; 8];
    for x in v.iter() {
        for (count, byte) in counts.iter_mut().zip(key(x).to_le_bytes()) {
            count[byte as usize] += 1;
        }
    }
    let mut spare = v.clone();
    for (b, next) in counts.iter_mut().enumerate() {
        if next.iter().any(|&c| c as usize == n) {
            continue;
        }
        let mut at = 0;
        for slot in next.iter_mut() {
            at += std::mem::replace(slot, at);
        }
        for &x in v.iter() {
            let slot = &mut next[key(&x).to_le_bytes()[b] as usize];
            spare[*slot as usize] = x;
            *slot += 1;
        }
        std::mem::swap(v, &mut spare);
    }
}

/// Numbers smallest first, ties as they came. A NaN ties with everything, so it stays about where it was.
pub fn sort_numbers(v: &mut Vec<f64>) {
    if v.iter().any(|x| x.is_nan()) {
        return stable_sort_by(v, |a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
    }
    sort_by_bits(v, |&x| ordered_bits(x));
}

/// Numbers in order, NaN last: a total order to sort numbers by.
pub fn num_order(a: f64, b: f64) -> Ordering {
    match (a.is_nan(), b.is_nan()) {
        (false, false) => a.partial_cmp(&b).unwrap_or(Ordering::Equal),
        (x, y) => x.cmp(&y),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_and_total() {
        let mut v: Vec<(i32, usize)> = Vec::from_fn(1000, |i| ((i * 7919 % 13) as i32, i));
        stable_sort_by(&mut v, |a, b| a.0.cmp(&b.0));
        assert!(v.windows(2).all(|w| w[0].0 < w[1].0 || (w[0].0 == w[1].0 && w[0].1 < w[1].1)));
        let mut w: Vec<f64> = Vec::from_fn(500, |i| if i % 3 == 0 { f64::NAN } else { (i % 17) as f64 });
        stable_sort_by(&mut w, |a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
    }

    #[test]
    fn the_byte_sort_is_the_stable_sort() {
        let mut rng = fastrand::Rng::with_seed(7);
        let odd = [0.0, -0.0, f64::INFINITY, f64::NEG_INFINITY, f64::MAX, f64::MIN, 5e-324, -5e-324, f64::NAN];
        for n in [0, 1, 2, RADIX_FROM - 1, RADIX_FROM, 3000, 70_000] {
            for case in 0..6 {
                let mut xs = Vec::from_fn(n, |i| match case {
                    0 => (rng.f64() * 2e6).round() / 100.0 - 1e4,
                    1 => f64::from(rng.i32(-5..5)),
                    2 => f64::from_bits(rng.u64(..)),
                    3 => odd[rng.usize(..8)],
                    4 => i as f64,
                    _ => -(i as f64),
                });
                if case != 2 {
                    xs.retain(|x| !x.is_nan());
                }
                let mut want = xs.clone();
                stable_sort_by(&mut want, |a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
                let mut got = xs.clone();
                sort_numbers(&mut got);
                assert!(want.iter().map(|x| x.to_bits()).eq(got.iter().map(|x| x.to_bits())), "{n} {case}");
                let mut keyed: Vec<(u64, usize)> = xs.iter().enumerate().map(|(i, &x)| (ordered_bits(x), i)).collect();
                let mut plain = keyed.clone();
                plain.sort_unstable();
                sort_by_bits(&mut keyed, |k| k.0);
                assert_eq!(plain, keyed, "{n} {case}");
            }
        }
    }
}
