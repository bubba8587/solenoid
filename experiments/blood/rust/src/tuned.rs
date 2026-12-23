//! `../../blood/date_text_tuned.blood` in Rust, so the tuned date text is timed like for like.
use solenoid_core::date_serial::{format_date_serial, serial_to_utc_parts};

const MONTHS: [&str; 12] = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
    "December",
];
const DAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

fn push_padded(out: &mut Vec<u8>, mut n: u64, width: usize) {
    let mut buf = [b'0'; 20];
    let mut at = 20;
    while n > 0 {
        at -= 1;
        buf[at] = b'0' + (n % 10) as u8;
        n /= 10;
    }
    out.extend_from_slice(&buf[at.min(20 - width)..]);
}

/// The longest token that starts here, as its length; 0 for a plain character.
fn token_len(p: &[u8], at: usize) -> usize {
    let c = p[at];
    let run = p[at..].iter().take(4).take_while(|x| **x == c).count();
    match c {
        b'M' | b'D' => run,
        b'Y' if run == 4 => 4,
        b'Y' | b'H' | b'm' | b's' => run.min(2) / 2 * 2,
        b'h' => run.min(2),
        b'A' | b'a' => 1,
        _ => 0,
    }
}

pub fn push_date_serial(out: &mut Vec<u8>, serial: f64, p: &[u8]) {
    let Some(d) = serial_to_utc_parts(serial) else {
        return out.extend_from_slice(format_date_serial(serial, "").as_bytes());
    };
    let h12 = if d.hours % 12 == 0 { 12 } else { d.hours % 12 };
    let (month, weekday) = (MONTHS[d.month as usize - 1], DAYS[d.weekday]);
    let mut at = 0;
    while at < p.len() {
        let (c, n) = (p[at], token_len(p, at));
        if n == 0 {
            out.push(c);
            at += 1;
            continue;
        }
        match (c, n) {
            (b'M', 4) => out.extend_from_slice(month.as_bytes()),
            (b'M', 3) => out.extend_from_slice(&month.as_bytes()[..3]),
            (b'M', _) => push_padded(out, u64::from(d.month), n),
            (b'D', 4) => out.extend_from_slice(weekday.as_bytes()),
            (b'D', 3) => out.extend_from_slice(&weekday.as_bytes()[..3]),
            (b'D', _) => push_padded(out, u64::from(d.day), n),
            (b'Y', 4) => {
                if d.year < 0 {
                    out.push(b'-');
                }
                push_padded(out, d.year.unsigned_abs(), 4);
            }
            (b'Y', _) => push_padded(out, d.year.unsigned_abs() % 100, 2),
            (b'H', _) => push_padded(out, d.hours as u64, 2),
            (b'h', _) => push_padded(out, h12 as u64, n),
            (b'm', _) => push_padded(out, d.minutes as u64, 2),
            (b's', _) => push_padded(out, d.seconds as u64, 2),
            (b'A', _) => out.extend_from_slice(if d.hours < 12 { b"AM" } else { b"PM" }),
            _ => out.extend_from_slice(if d.hours < 12 { b"am" } else { b"pm" }),
        }
        at += n;
    }
}
