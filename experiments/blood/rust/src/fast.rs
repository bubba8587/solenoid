//! `../../blood/fast.blood` in Rust: the same radix sort, lanes and threads, so the languages are timed and not the
//! algorithms.
use solenoid_core::excel_functions::V;
use solenoid_core::grid_filters::Grid;
use solenoid_core::sort::num_order;
use std::cmp::Ordering;
use std::rc::Rc;

/// `num_order` as an unsigned key: both zeros alike, every NaN alike and last.
#[inline(always)]
fn key(x: f64) -> u64 {
    let bits = (x + 0.0).to_bits();
    let ordered = bits ^ ((bits as i64 >> 63) as u64 | 1 << 63);
    if x.is_nan() { u64::MAX } else { ordered }
}

/// A stable byte-at-a-time radix sort, a byte every key shares skipped, as Blood's `sort_f64_stable` is.
fn radix(xs: &mut [f64]) {
    let n = xs.len();
    if n < 256 {
        return xs.sort_by(|a, b| num_order(*a, *b));
    }
    let mut counts = vec![[0u32; 256]; 8];
    for &x in xs.iter() {
        let k = key(x);
        for (b, c) in counts.iter_mut().enumerate() {
            c[(k >> (8 * b)) as u8 as usize] += 1;
        }
    }
    let mut spare = vec![0.0; n];
    let (mut from, mut to) = (&mut xs[..], &mut spare[..]);
    let mut flipped = false;
    for (b, c) in counts.iter_mut().enumerate() {
        if c.iter().any(|&c| c as usize == n) {
            continue;
        }
        let mut at = 0;
        for c in c.iter_mut() {
            at += std::mem::replace(c, at);
        }
        for &x in from.iter() {
            let slot = &mut c[(key(x) >> (8 * b)) as u8 as usize];
            to[*slot as usize] = x;
            *slot += 1;
        }
        std::mem::swap(&mut from, &mut to);
        flipped = !flipped;
    }
    if flipped {
        to.copy_from_slice(from);
    }
}

fn merge(a: &[f64], b: &[f64], out: &mut [f64]) {
    let (mut i, mut j) = (0, 0);
    for o in out {
        if i < a.len() && (j >= b.len() || num_order(b[j], a[i]) != Ordering::Less) {
            *o = a[i];
            i += 1;
        } else {
            *o = b[j];
            j += 1;
        }
    }
}

pub fn sort_fast(xs: &mut [f64], parts: usize) {
    if parts < 2 || xs.len() < 4096 {
        return radix(xs);
    }
    let n = xs.len();
    let piece = n.div_ceil(4);
    let mut quarters = xs.to_vec();
    std::thread::scope(|s| quarters.chunks_mut(piece).for_each(|c| drop(s.spawn(|| radix(c)))));
    let mut halves = xs.to_vec();
    std::thread::scope(|s| {
        for (from, c) in quarters.chunks(2 * piece).zip(halves.chunks_mut(2 * piece)) {
            s.spawn(move || merge(&from[..piece.min(from.len())], &from[piece.min(from.len())..], c));
        }
    });
    let (a, b) = halves.split_at((2 * piece).min(n));
    merge(a, b, xs);
}

fn blend(src: &[f64], starts: &[usize], k: &[f64], dst: &mut [f64]) {
    let mut lanes = dst.chunks_exact_mut(16);
    let mut j = 0;
    for out in &mut lanes {
        let mut acc = [0.0; 16];
        for (&s, &w) in starts.iter().zip(k) {
            let near: &[f64; 16] = src[s + j..s + j + 16].try_into().unwrap();
            for (a, x) in acc.iter_mut().zip(near) {
                *a += w * x;
            }
        }
        out.copy_from_slice(&acc);
        j += 16;
    }
    for out in lanes.into_remainder() {
        *out = starts.iter().zip(k).fold(0.0, |s, (&at, &w)| s + w * src[at + j]);
        j += 1;
    }
}

fn reflect(j: i64, n: usize) -> usize {
    let n = n as i64;
    let t = j.rem_euclid(2 * n);
    (if t >= n { 2 * n - 1 - t } else { t }) as usize
}

fn finite(v: &V) -> Option<f64> {
    if let V::Num(n) = v { n.is_finite().then_some(*n) } else { None }
}

/// The numbers and a 1 for each, padded either side, all a thread needs of a row: `V` holds an `Rc`, so the cells
/// themselves can't be shared across threads.
fn padded(g: &Grid, r: usize) -> Vec<f64> {
    let at: Vec<usize> = (0..g.cols + 2 * r).map(|j| reflect(j as i64 - r as i64, g.cols)).collect();
    let mut out = Vec::with_capacity(2 * at.len() * g.rows);
    for row in g.cells.chunks(g.cols) {
        out.extend(at.iter().map(|&j| finite(&row[j]).unwrap_or(0.0)));
        out.extend(at.iter().map(|&j| f64::from(u8::from(finite(&row[j]).is_some()))));
    }
    out
}

pub fn gaussian_fast(g: &Grid, sigma: f64, parts: usize) -> V {
    let ri = (4.0 * sigma).ceil() as i64;
    let k: Vec<f64> = (-ri..=ri).map(|d| libm::exp(-((d * d) as f64) / (2.0 * sigma * sigma))).collect();
    let (r, wide) = (ri as usize, 2 * g.cols);
    let pad = g.cols + 2 * r;
    let near = padded(g, r);
    let taps: Vec<usize> = (0..k.len()).collect();
    let across = |first: usize, out: &mut [f64]| {
        for (i, row) in out.chunks_mut(wide).enumerate() {
            let near = &near[(first + i) * 2 * pad..][..2 * pad];
            let (sums, weights) = row.split_at_mut(wide / 2);
            blend(&near[..pad], &taps, &k, sums);
            blend(&near[pad..], &taps, &k, weights);
        }
    };
    let rows = g.rows;
    let mut one = vec![0.0; rows * wide];
    let each = rows.div_ceil(parts.max(1));
    spread(&mut one, each, wide, &across);
    if rows > 1 {
        let src = one;
        let down = |first: usize, out: &mut [f64]| {
            for (i, row) in out.chunks_mut(wide).enumerate() {
                let starts: Vec<usize> = (-ri..=ri).map(|o| reflect((first + i) as i64 + o, rows) * wide).collect();
                blend(&src, &starts, &k, row);
            }
        };
        one = vec![0.0; rows * wide];
        spread(&mut one, each, wide, &down);
    }
    let mut shaped = g.cells.chunks(g.cols).zip(one.chunks(wide)).map(|(cells, sums)| {
        let (sums, weights) = sums.split_at(g.cols);
        let row = cells.iter().zip(sums.iter().zip(weights)).map(|(v, (&n, &d))| match v {
            V::Err(_) => v.clone(),
            _ if finite(v).is_some() && d > 0.0 => V::Num(n / d),
            _ => V::Null,
        });
        V::List(Rc::new(row.collect()))
    });
    if g.is_grid { V::List(Rc::new(shaped.collect())) } else { shaped.next().unwrap_or(V::Null) }
}

fn spread(out: &mut [f64], each: usize, wide: usize, work: &(impl Fn(usize, &mut [f64]) + Sync)) {
    if out.len() <= each * wide {
        return work(0, out);
    }
    std::thread::scope(|s| {
        for (i, c) in out.chunks_mut(each * wide).enumerate() {
            s.spawn(move || work(i * each, c));
        }
    });
}
