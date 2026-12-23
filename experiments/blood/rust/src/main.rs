//! Native: every answer compared bit for bit, then each kernel timed turn about, Rust and Blood in one process.
use sol_duel::*;
use std::time::Instant;

unsafe extern "C" {
    fn bl_sum(p: *const f64, n: usize) -> f64;
    fn bl_sort(p: *const f64, n: usize, out: *mut f64, out_n: usize);
    fn bl_sort_fast(p: *const f64, n: usize, out: *mut f64, out_n: usize);
    fn bl_sort_threads(p: *const f64, n: usize, out: *mut f64, out_n: usize);
    fn bl_smooth_fast(p: *const f64, n: usize, cols: u64, sigma: f64, iters: u64, out: *mut f64, out_n: usize);
    fn bl_smooth_threads(p: *const f64, n: usize, cols: u64, sigma: f64, iters: u64, parts: u64, out: *mut f64, out_n: usize);
    fn bl_smooth(p: *const f64, n: usize, cols: u64, sigma: f64, iters: u64, out: *mut f64, out_n: usize);
    fn bl_dates(p: *const f64, n: usize, pat: *const u8, pat_n: usize, out: *mut u8, out_n: usize) -> u64;
    fn bl_dates_tuned(p: *const f64, n: usize, pat: *const u8, pat_n: usize, out: *mut u8, out_n: usize) -> u64;
    fn bl_num_text(p: *const f64, n: usize, out: *mut u8, out_n: usize) -> u64;
    fn bl_text_num(t: *const u8, t_n: usize, e: *const u32, e_n: usize, out: *mut f64, out_n: usize);
    fn bl_csv(p: *const u8, n: usize, out: *mut u8, out_n: usize) -> u64;
    fn bl_totals(t: *const u8, t_n: usize, e: *const u32, e_n: usize, v: *const f64, v_n: usize, out: *mut f64, out_n: usize) -> u64;
    fn bl_xirr(v: *const f64, n: usize, d: *const f64, d_n: usize, per: u64, std_pow: u64, out: *mut f64, out_n: usize);
}

/// mulberry32, as `../wasm.mjs` has it, so both harnesses read the same inputs.
struct Rng(u32);
impl Rng {
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B79F5);
        let mut t = (self.0 ^ (self.0 >> 15)).wrapping_mul(1 | self.0);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4294967296.0
    }
}

fn sum(blood: bool, xs: &[f64]) -> Vec<f64> {
    vec![unsafe { if blood { bl_sum(xs.as_ptr(), xs.len()) } else { rs_sum(xs.as_ptr(), xs.len()) } }]
}
fn sort(blood: bool, xs: &[f64]) -> Vec<f64> {
    let mut out = vec![0.0; xs.len()];
    unsafe { (if blood { bl_sort } else { rs_sort })(xs.as_ptr(), xs.len(), out.as_mut_ptr(), out.len()) };
    out
}
/// `parts` 0 is Rust's own `sort_by`, or Blood's own radix sort.
fn sort_fast(blood: bool, xs: &[f64], parts: u64) -> Vec<f64> {
    let mut out = vec![0.0; xs.len()];
    let (p, n, o, on) = (xs.as_ptr(), xs.len(), out.as_mut_ptr(), out.len());
    unsafe {
        match (blood, parts) {
            (false, _) => rs_sort_fast(p, n, parts, o, on),
            (true, 0 | 1) => bl_sort_fast(p, n, o, on),
            (true, _) => bl_sort_threads(p, n, o, on),
        }
    }
    out
}
/// `parts` 0 is the core's own code, or the line-for-line port.
fn smooth(blood: bool, xs: &[f64], cols: u64, sigma: f64, iters: u64, parts: u64) -> Vec<f64> {
    let mut out = vec![0.0; xs.len()];
    let (p, n, o, on) = (xs.as_ptr(), xs.len(), out.as_mut_ptr(), out.len());
    unsafe {
        match (blood, parts) {
            (false, _) => rs_smooth(p, n, cols, sigma, iters, parts, o, on),
            (true, 0) => bl_smooth(p, n, cols, sigma, iters, o, on),
            (true, 1) => bl_smooth_fast(p, n, cols, sigma, iters, o, on),
            (true, _) => bl_smooth_threads(p, n, cols, sigma, iters, parts, o, on),
        }
    }
    out
}
fn dates(blood: bool, tuned: bool, xs: &[f64], pat: &str) -> Vec<u8> {
    let mut out = vec![0u8; xs.len() * 64];
    let n = unsafe { (match (blood, tuned) { (false, false) => rs_dates, (false, true) => rs_dates_tuned, (true, false) => bl_dates, _ => bl_dates_tuned })(xs.as_ptr(), xs.len(), pat.as_ptr(), pat.len(), out.as_mut_ptr(), out.len()) };
    out.truncate(n as usize);
    out
}
fn rates(blood: bool, v: &[f64], d: &[f64], per: u64, std_pow: u64) -> Vec<f64> {
    let mut out = vec![0.0; v.len() / per as usize];
    unsafe { (if blood { bl_xirr } else { rs_xirr })(v.as_ptr(), v.len(), d.as_ptr(), d.len(), per, std_pow, out.as_mut_ptr(), out.len()) };
    out
}

/// `how` 0 is the core's function, 1 a Rust one that writes to one buffer as Blood's does.
fn num_text(blood: bool, how: u64, xs: &[f64]) -> Vec<u8> {
    let mut out = vec![0; xs.len() * 26];
    let n = unsafe { if blood { bl_num_text(xs.as_ptr(), xs.len(), out.as_mut_ptr(), out.len()) } else { rs_num_text(xs.as_ptr(), xs.len(), how, out.as_mut_ptr(), out.len()) } };
    out.truncate(n as usize);
    out
}
struct Texts { text: Vec<u8>, ends: Vec<u32> }
fn texts<T: AsRef<str>>(all: &[T]) -> Texts {
    let mut t = Texts { text: vec![], ends: vec![] };
    for s in all {
        t.text.extend_from_slice(s.as_ref().as_bytes());
        t.ends.push(t.text.len() as u32);
    }
    t
}
fn text_num(blood: bool, how: u64, t: &Texts) -> Vec<f64> {
    let mut out = vec![0.0; t.ends.len()];
    let (text, ends, room) = (&t.text, &t.ends, out.len());
    unsafe { if blood { bl_text_num(text.as_ptr(), text.len(), ends.as_ptr(), ends.len(), out.as_mut_ptr(), room) } else { rs_text_num(text.as_ptr(), text.len(), ends.as_ptr(), ends.len(), how, out.as_mut_ptr(), room) } };
    out
}
fn csv(blood: bool, data: &[u8], room: usize) -> (u64, Vec<u8>) {
    let mut out = vec![0; room];
    let n = unsafe { (if blood { bl_csv } else { rs_csv })(data.as_ptr(), data.len(), out.as_mut_ptr(), out.len()) };
    (n, out)
}
fn totals(blood: bool, t: &Texts, v: &[f64]) -> Vec<f64> {
    let mut out = vec![0.0; v.len()];
    let n = unsafe { (if blood { bl_totals } else { rs_totals })(t.text.as_ptr(), t.text.len(), t.ends.as_ptr(), t.ends.len(), v.as_ptr(), v.len(), out.as_mut_ptr(), out.len()) };
    out.truncate(n as usize);
    out
}

/// How many answers differ, a NaN equal to a NaN, and the widest relative gap.
fn differ(a: &[f64], b: &[f64]) -> (usize, f64) {
    assert_eq!(a.len(), b.len());
    let off = a.iter().zip(b).filter(|(x, y)| x.to_bits() != y.to_bits() && !(x.is_nan() && y.is_nan()));
    off.fold((0, 0.0), |(n, w), (x, y)| {
        let gap = ((x - y) / x).abs();
        (n + 1, if gap.is_nan() { f64::INFINITY } else { gap.max(w) })
    })
}
fn same(name: &str, a: &[f64], b: &[f64]) {
    let (n, gap) = differ(a, b);
    println!("{name:<44} {}", if n == 0 { "same bits".into() } else { format!("{n} of {} differ, by up to {gap:.1e}", a.len()) });
}

fn time(name: &str, mut run: impl FnMut(bool)) {
    let mut ms = [vec![], vec![]];
    for i in 0..22 {
        for side in [i % 2, 1 - i % 2] {
            let t = Instant::now();
            run(side == 1);
            ms[side].push(t.elapsed().as_secs_f64() * 1e3);
        }
    }
    let [rust, blood] = ms.map(|mut m| {
        m.drain(..2);
        m.sort_by(f64::total_cmp);
        (m[m.len() / 2], m[0])
    });
    println!("{name:<30} rust {:8.2} ms (best {:8.2})   blood {:8.2} ms (best {:8.2})   blood/rust {:.2}x", rust.0, rust.1, blood.0, blood.1, blood.0 / rust.0);
}

fn main() {
    let mut r = Rng(7);
    let money: Vec<f64> = (0..800_000).map(|_| (r.f() * 2e6).round() / 100.0 - 1e4).collect();
    let mut grid: Vec<f64> = (0..512 * 512).map(|_| r.f() * 100.0).collect();
    grid.iter_mut().for_each(|x| if r.f() < 0.01 { *x = f64::NAN });
    let serials: Vec<f64> = (0..100_000).map(|_| 20_000.0 + (r.f() * 40_000.0 * 24.0).floor() / 24.0).collect();
    let (mut flows, mut days) = (vec![], vec![]);
    for _ in 0..2_000 {
        let start = 40_000.0 + (r.f() * 3000.0).floor();
        for k in 0..24 {
            flows.push(if k == 0 { -10_000.0 } else { (r.f() * 1000.0).round() });
            days.push(start + f64::from(k) * 30.0 + (r.f() * 5.0).floor());
        }
    }

    println!("answers");
    let wild: Vec<f64> = (0..50_000).map(|_| (r.f() - 0.5) * 10f64.powf(r.f() * 600.0 - 300.0)).collect();
    let odd = [f64::NAN, -0.0, 0.0, f64::INFINITY, f64::NEG_INFINITY, 1e308, 1e308, -1e308, 5e-324];
    let salted: Vec<f64> = (0..5_000).map(|i| if i % 7 == 0 { odd[i / 7 % 9] } else { (r.f() * 50.0).floor() }).collect();
    same("SUM, money", &sum(false, &money), &sum(true, &money));
    same("SUM, 1e-300 to 1e300", &sum(false, &wild), &sum(true, &wild));
    for n in 0..=odd.len() {
        assert_eq!(differ(&sum(false, &odd[n..]), &sum(true, &odd[n..])).0, 0, "odd sum {n}");
    }
    same("SORT, money", &sort(false, &money), &sort(true, &money));
    same("SORT, NaN, infinities, both zeros, ties", &sort(false, &salted), &sort(true, &salted));
    for sigma in [0.3, 1.0, 2.0, 7.7] {
        same(&format!("GAUSSIANSMOOTH, sigma {sigma}"), &smooth(false, &grid, 512, sigma, 1, 0), &smooth(true, &grid, 512, sigma, 1, 0));
        for (cols, parts) in [(512, 1), (512, 4), (8, 4), (262_144, 4)] {
            let want = smooth(false, &grid, cols, sigma, 1, 0);
            for blood in [false, true] {
                assert_eq!(differ(&want, &smooth(blood, &grid, cols, sigma, 1, parts)).0, 0, "fast {blood} {cols} {parts}");
            }
        }
    }
    println!("GAUSSIANSMOOTH, fast, both, 1 and 4 threads  same bits");
    for xs in [&money, &wild, &salted] {
        let want = sort(false, xs);
        for (blood, parts) in [(false, 0), (false, 1), (false, 4), (true, 1), (true, 4)] {
            assert_eq!(differ(&want, &sort_fast(blood, xs, parts)).0, 0, "fast sort {blood} {parts}");
        }
    }
    println!("SORT, fast, both, 1 and 4 threads            same bits");
    let far: Vec<f64> = (0..20_000).map(|_| (r.f() - 0.3) * 4e6).chain([1e9, -1e12, 1.0, 0.0, -693_593.0]).collect();
    for (xs, pat) in [(&serials, "DD-MMM-YYYY"), (&serials, "YYYY-MM-DD HH:mm"), (&far, "DDDD D MMMM YY, h:mm:ss a é日 hh A M/DDD")] {
        let want = dates(false, false, xs, pat);
        for tuned in [false, true] {
            let ok = dates(true, tuned, xs, pat) == want && dates(false, tuned, xs, pat) == want;
            println!("{:<44} {}", format!("date text, {pat}{}", if tuned { ", tuned" } else { "" }), if ok { "same bytes" } else { "DIFFERS" });
        }
    }
    let none: Vec<f64> = flows.iter().map(|x| x.abs()).collect();
    let deep: Vec<f64> = flows.iter().map(|x| if *x > 0.0 { x * 0.02 } else { *x }).collect();
    same("XIRR, libm's pow", &rates(false, &flows, &days, 24, 0), &rates(true, &flows, &days, 24, 0));
    same("XIRR, near-total losses", &rates(false, &deep, &days, 24, 0), &rates(true, &deep, &days, 24, 0));
    same("XIRR, no rate to find (first 50)", &rates(false, &none[..1200], &days[..1200], 24, 0), &rates(true, &none[..1200], &days[..1200], 24, 0));
    same("XIRR, Blood's pow", &rates(false, &flows, &days, 24, 0), &rates(true, &flows, &days, 24, 1));

    let prices: Vec<f64> = (0..200_000).map(|i| if i % 4 == 0 { (r.f() * 1e5).floor() } else { (r.f() * 1e6).round() / 100.0 }).collect();
    let ratios: Vec<f64> = (0..200_000).map(|_| r.f() / 3.0).collect();
    let edges = [1e15, 1e16, 1.5e16, 123456789012345680.0, 1e20, 1e21, 1.2e21, 9007199254740993.0, 1e-4, 1.5e-5, 1e-6, 1e-7, 1.25e-7, f64::MAX, f64::MIN_POSITIVE, 4e-324];
    let bits = (0..200_000).map(|_| f64::from_bits(((r.f() * 4294967296.0) as u64) << 32 | (r.f() * 4294967296.0) as u64));
    let every: Vec<f64> = bits.chain(odd).chain(edges.iter().flat_map(|x| [*x, -x])).chain(wild.iter().copied()).collect();
    for (name, xs) in [("prices", &prices), ("ratios", &ratios), ("any bits, edges", &every)] {
        let want = num_text(false, 0, xs);
        assert!(num_text(false, 1, xs) == want, "lean {name}");
        println!("{:<44} {}", format!("number to text, {name}"), if num_text(true, 0, xs) == want { "same bytes" } else { "DIFFERS" });
    }
    let shown = |xs: &[f64]| texts(&String::from_utf8(num_text(false, 0, xs)).unwrap().lines().collect::<Vec<_>>());
    let (price_text, ratio_text) = (shown(&prices), shown(&ratios));
    let mut typed: Vec<String> = ["", " ", "+", "-", ".", "5.", ".5", " 12 ", "+1", "--1", "1e5", "1e", "1e+", "1E-3", "inf", "nan", "NaN", "Infinity", "0x10", "1_000", "1,234", "1,234.5", "-1,234,567.", "12,34", "1234,567", ",123", "1,,234", "1,234e5", "1 2", "$5", "1.2.3", "9007199254740993", "1e400", "-0"].map(String::from).to_vec();
    for _ in 0..200_000 {
        typed.push((0..(r.f() * 9.0) as usize).map(|_| b"0123456789..,,+-eE "[(r.f() * 19.0) as usize] as char).collect());
    }
    for (name, t) in [("prices", &price_text), ("ratios", &ratio_text), ("any bits", &shown(&every)), ("200,034 odd typings", &texts(&typed))] {
        same(&format!("text to number, {name}"), &text_num(false, 0, t), &text_num(true, 0, t));
        assert_eq!(differ(&text_num(false, 0, t), &text_num(false, 1, t)).0, 0, "one look, {name}");
    }
    let mut table = String::from("id,name,city,amount,note\n");
    let cities = ["Oslo", "Lima", "São Paulo", "New York, NY", "Côte d'Ivoire"];
    for i in 0..100_000 {
        use std::fmt::Write;
        let city = cities[(r.f() * 5.0) as usize];
        let city = if city.contains(',') { format!("\"{city}\"") } else { city.into() };
        writeln!(table, "{i},customer {},{city},{},{}", (r.f() * 5000.0) as u32, (r.f() * 1e6).round() / 100.0, if i % 10 == 0 { "\"said \"\"hi\"\"\"" } else { "" }).unwrap();
    }
    let csv_same = |t: &str| csv(false, t.as_bytes(), t.len() * 2 + 64) == csv(true, t.as_bytes(), t.len() * 2 + 64);
    println!("{:<44} {}", "CSV, 100,001 rows", if csv_same(&table) { "same fields" } else { "DIFFERS" });
    let (mut off, mut refused) = (vec![], 0);
    for _ in 0..100_000 {
        let t: String = (0..(r.f() * 14.0) as usize).map(|_| b"ab1,,\"\"\n "[(r.f() * 9.0) as usize] as char).collect();
        if csv_same(&t) { continue }
        if t.matches('"').count() % 2 == 1 { refused += 1 } else { off.push(t) }
    }
    off.sort_by_key(String::len);
    println!("{:<44} {refused} with an odd quote, {} others of 100,000 differ {:?}", "CSV, random scraps", off.len(), &off[..off.len().min(8)]);
    let few: Vec<String> = (0..500_000).map(|_| format!("region {}", (r.f() * 50.0) as u32)).collect();
    let many: Vec<String> = (0..500_000).map(|_| format!("customer number {}", (r.f() * 100_000.0) as u32)).collect();
    let (few, many) = (texts(&few), texts(&many));
    let amounts = &money[..500_000];
    same("total per key, 50 keys", &totals(false, &few, amounts), &totals(true, &few, amounts));
    same("total per key, 100,000 keys", &totals(false, &many, amounts), &totals(true, &many, amounts));

    println!("\ntimes, the median of 20 runs each");
    time("SUM 800,000", |b| drop(sum(b, &money)));
    time("SORT 800,000", |b| drop(sort(b, &money)));
    time("  Rust's sort_by, Blood's radix", |b| drop(sort_fast(b, &money, 0)));
    time("  fast (radix), 1 thread", |b| drop(sort_fast(b, &money, 1)));
    time("  fast (radix), 4 threads", |b| drop(sort_fast(b, &money, 4)));
    time("GAUSSIANSMOOTH 512x512 (x3)", |b| drop(smooth(b, &grid, 512, 2.0, 3, 0)));
    time("  fast, 1 thread", |b| drop(smooth(b, &grid, 512, 2.0, 3, 1)));
    time("  fast, 4 threads", |b| drop(smooth(b, &grid, 512, 2.0, 3, 4)));
    time("date text 100,000", |b| drop(dates(b, false, &serials, "DD-MMM-YYYY")));
    time("date text 100,000, both tuned", |b| drop(dates(b, true, &serials, "DD-MMM-YYYY")));
    time("XIRR 2,000 x 24, libm's pow", |b| drop(rates(b, &flows, &days, 24, 0)));
    time("XIRR 2,000 x 24, Blood's pow", |b| drop(rates(b, &flows, &days, 24, 1)));
    for (name, xs) in [("prices", &prices), ("ratios", &ratios)] {
        time(&format!("number to text, {name}"), |b| drop(num_text(b, 0, xs)));
        time("  Rust into one buffer", |b| drop(num_text(b, 1, xs)));
    }
    time("text to number, prices", |b| drop(text_num(b, 0, &price_text)));
    time("  Rust, one look at each", |b| drop(text_num(b, 1, &price_text)));
    time("text to number, ratios", |b| drop(text_num(b, 0, &ratio_text)));
    time("  Rust, one look at each", |b| drop(text_num(b, 1, &ratio_text)));
    time("CSV, 100,001 rows", |b| drop(csv(b, table.as_bytes(), 0)));
    time("total per key, 50 keys", |b| drop(totals(b, &few, amounts)));
    time("total per key, 100,000 keys", |b| drop(totals(b, &many, amounts)));
}
