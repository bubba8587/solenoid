//! The core's own functions behind the C ABI Blood's half exports (`../blood/root.blood`).
use solenoid_core::date_serial::format_date_serial;
use solenoid_core::exact_sum::ExactSum;
use solenoid_core::excel_functions::V;
use solenoid_core::finance_ops::{Fin, xirr};
use solenoid_core::grid_filters::{Grid, gaussian};
use solenoid_core::sort::{num_order, stable_sort_by};
use std::hint::black_box;
use std::slice::{from_raw_parts, from_raw_parts_mut};

mod fast;
mod tables;
pub use tables::*;
mod tuned;

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_sum(p: *const f64, n: usize) -> f64 {
    let mut s = ExactSum::default();
    unsafe { from_raw_parts(p, n) }.iter().for_each(|&x| s.add(x));
    s.value()
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_sort(p: *const f64, n: usize, out: *mut f64, out_n: usize) {
    let mut v = unsafe { from_raw_parts(p, n) }.to_vec();
    stable_sort_by(&mut v, |a, b| num_order(*a, *b));
    unsafe { from_raw_parts_mut(out, out_n) }.copy_from_slice(&v);
}

/// `parts` 0 is Rust's own `sort_by`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_sort_fast(p: *const f64, n: usize, parts: u64, out: *mut f64, out_n: usize) {
    let out = unsafe { from_raw_parts_mut(out, out_n) };
    out.copy_from_slice(unsafe { from_raw_parts(p, n) });
    if parts == 0 { out.sort_by(|a, b| num_order(*a, *b)) } else { fast::sort_fast(out, parts as usize) }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_smooth(p: *const f64, n: usize, cols: u64, sigma: f64, iters: u64, parts: u64, out: *mut f64, out_n: usize) {
    let (xs, out) = unsafe { (from_raw_parts(p, n), from_raw_parts_mut(out, out_n)) };
    let cols = cols as usize;
    let cells = xs.iter().map(|&x| if x.is_nan() { V::Null } else { V::Num(x) }).collect();
    let g = Grid { rows: n / cols, cols, cells, is_grid: true };
    for _ in 0..iters {
        let g = black_box(&g);
        let answer = if parts == 0 { gaussian(g, sigma) } else { fast::gaussian_fast(g, sigma, parts as usize) };
        let V::List(rows) = answer else { return };
        let cells = rows.iter().flat_map(|r| if let V::List(cells) = r { &cells[..] } else { &[] });
        for (o, c) in out.iter_mut().zip(cells) {
            *o = if let V::Num(x) = c { *x } else { f64::NAN };
        }
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_dates(p: *const f64, n: usize, pat: *const u8, pat_n: usize, out: *mut u8, out_n: usize) -> u64 {
    let (xs, out) = unsafe { (from_raw_parts(p, n), from_raw_parts_mut(out, out_n)) };
    let pattern = std::str::from_utf8(unsafe { from_raw_parts(pat, pat_n) }).unwrap_or("");
    let mut at = 0;
    for &x in xs {
        let text = format_date_serial(x, pattern);
        out[at..at + text.len()].copy_from_slice(text.as_bytes());
        at += text.len();
    }
    at as u64
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_dates_tuned(p: *const f64, n: usize, pat: *const u8, pat_n: usize, out: *mut u8, out_n: usize) -> u64 {
    let (xs, out) = unsafe { (from_raw_parts(p, n), from_raw_parts_mut(out, out_n)) };
    let pattern = unsafe { from_raw_parts(pat, pat_n) };
    let (mut text, mut at) = (Vec::new(), 0);
    for &x in xs {
        text.clear();
        tuned::push_date_serial(&mut text, x, pattern);
        out[at..at + text.len()].copy_from_slice(&text);
        at += text.len();
    }
    at as u64
}

/// `_std_pow` is Blood's switch; the core always raises with `libm`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_xirr(v: *const f64, n: usize, d: *const f64, d_n: usize, per: u64, _std_pow: u64, out: *mut f64, out_n: usize) {
    let (v, d, out) = unsafe { (from_raw_parts(v, n), from_raw_parts(d, d_n), from_raw_parts_mut(out, out_n)) };
    let per = per as usize;
    for (i, o) in out.iter_mut().enumerate() {
        let at = i * per..(i + 1) * per;
        *o = if let Fin::Num(r) = xirr(&v[at.clone()], &d[at], false) { r } else { f64::NAN };
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_alloc(n: usize) -> *mut u8 {
    Box::leak(vec![0f64; n.div_ceil(8)].into_boxed_slice()).as_mut_ptr().cast()
}
