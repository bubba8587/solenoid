use rustc_hash::FxHashMap;
use solenoid_core::csv::{CsvOptions, normalize_newlines, rows_of};
use solenoid_core::jsnum::number_to_string;
use solenoid_core::value_kinds::decimal_from_text;
use std::slice::{from_raw_parts, from_raw_parts_mut};
use std::str::from_utf8;

fn push_number(out: &mut Vec<u8>, x: f64) {
    if x == 0.0 {
        out.push(b'0');
    } else if x.abs() < 9_007_199_254_740_992.0 && x.trunc() == x {
        out.extend_from_slice(itoa::Buffer::new().format(x as i64).as_bytes());
    } else {
        out.extend_from_slice(ryu_js::Buffer::new().format(x).as_bytes());
    }
}

/// `decimal_from_text`, with the common shape (digits, one dot) settled in the pass that reads it.
fn decimal(t: &str) -> f64 {
    let b = t.as_bytes();
    let minus = b.first() == Some(&b'-');
    let (mut whole, mut dot, mut digits) = (0u64, None, 0);
    for (i, &c) in b.iter().enumerate().skip(usize::from(minus)) {
        match c {
            b'0'..=b'9' if digits < 19 => (whole, digits) = (whole * 10 + u64::from(c - b'0'), digits + 1),
            b'.' if dot.is_none() => dot = Some(i),
            _ => return decimal_from_text(t),
        }
    }
    let places = dot.map_or(0, |d| b.len() - 1 - d);
    if digits == 0 { return f64::NAN }
    // Both exact, so the one division is the nearest double.
    if whole > 1 << 53 || places > 22 { return t.parse().unwrap_or(f64::NAN) }
    const TENS: [f64; 23] = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22];
    let x = whole as f64 / TENS[places];
    if minus { -x } else { x }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_num_text(p: *const f64, n: usize, how: u64, out: *mut u8, out_n: usize) -> u64 {
    let (xs, out) = unsafe { (from_raw_parts(p, n), from_raw_parts_mut(out, out_n)) };
    let mut text = Vec::with_capacity(out.len());
    for &x in xs {
        if how == 0 { text.extend_from_slice(number_to_string(x).as_bytes()) } else { push_number(&mut text, x) }
        text.push(b'\n');
    }
    out[..text.len()].copy_from_slice(&text);
    text.len() as u64
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_text_num(t: *const u8, t_n: usize, e: *const u32, e_n: usize, how: u64, out: *mut f64, out_n: usize) {
    let (text, ends, out) = unsafe { (from_utf8(from_raw_parts(t, t_n)).unwrap_or(""), from_raw_parts(e, e_n), from_raw_parts_mut(out, out_n)) };
    let mut from = 0;
    for (o, &end) in out.iter_mut().zip(ends) {
        let t = &text[from..end as usize];
        *o = if how == 0 { decimal_from_text(t) } else { decimal(t) };
        from = end as usize;
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_csv(p: *const u8, n: usize, out: *mut u8, out_n: usize) -> u64 {
    let (data, out) = unsafe { (from_utf8(from_raw_parts(p, n)).unwrap_or(""), from_raw_parts_mut(out, out_n)) };
    let rows = rows_of(&normalize_newlines(data), CsvOptions { detect_delimiter: false, keep_blank_lines: false });
    if !out.is_empty() {
        let mut shown = Vec::with_capacity(out.len());
        for row in rows.to_vecs() {
            for field in row {
                shown.extend_from_slice(field.as_bytes());
                shown.push(31);
            }
            shown.push(b'\n');
        }
        out[..shown.len()].copy_from_slice(&shown);
    }
    rows.len() as u64
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_totals(t: *const u8, t_n: usize, e: *const u32, e_n: usize, v: *const f64, v_n: usize, out: *mut f64, out_n: usize) -> u64 {
    let (text, ends) = unsafe { (from_utf8(from_raw_parts(t, t_n)).unwrap_or(""), from_raw_parts(e, e_n)) };
    let (values, out) = unsafe { (from_raw_parts(v, v_n), from_raw_parts_mut(out, out_n)) };
    let mut seen: FxHashMap<&str, usize> = FxHashMap::default();
    let mut sums: Vec<f64> = vec![];
    let mut from = 0;
    for (&end, &x) in ends.iter().zip(values) {
        let group = *seen.entry(&text[from..end as usize]).or_insert(sums.len());
        if group == sums.len() { sums.push(x) } else { sums[group] += x }
        from = end as usize;
    }
    out[..sums.len()].copy_from_slice(&sums);
    sums.len() as u64
}
