// [[C130]] rustCore, [[C44]] dateSerials
//! A serial day formatted, read as UTC.

const FORMAT_MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const FORMAT_DAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
pub const DEFAULT_DATE_FORMAT: &str = "DD-MMM-YYYY";

/// The serial of 01-Jan-0001: the calendar's first day. Days before 1900 are dates as days after it are ([[date-values#Days before 1900]]
/// datesBefore1900), so a date function's range is the calendar's.
pub const FIRST_SERIAL: f64 = -693_593.0;
/// The serial of 01-Jan-10000, the first day past the calendar.
pub const END_SERIAL: f64 = 2_958_466.0;

/// Howard Hinnant's `civil_from_days`.
pub fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

// ─── A JS `Date` read as UTC: time values in ms, None for an Invalid Date ───────

pub const MS_PER_DAY: f64 = 86_400_000.0;

/// A serial as epoch milliseconds, `None` past a JS Date's range.
pub fn serial_to_ms(serial: f64) -> Option<f64> {
    time_clip(crate::jsnum::round_half_up((serial - 25569.0) * MS_PER_DAY))
}

/// ECMAScript TimeClip.
pub fn time_clip(ms: f64) -> Option<f64> {
    (ms.is_finite() && ms.abs() <= 8.64e15).then(|| ms.trunc() + 0.0)
}

/// `Date.UTC(y, m, d)` with the year as given (`Date.UTC` reads 0 to 99 as 1900 to 1999; a year read off a date in
/// the first century is that year, [[date-values#Days before 1900]] datesBefore1900), month and day carrying as MakeDay has it.
pub fn date_utc(y: f64, m: f64, d: f64) -> Option<f64> {
    if !(y.is_finite() && m.is_finite() && d.is_finite()) {
        return None;
    }
    let (y, m, d) = (y.trunc(), m.trunc(), d.trunc());
    let ym = y + (m / 12.0).floor();
    let mn = m.rem_euclid(12.0);
    if ym.abs() > 400_000.0 || d.abs() > 1e9 {
        return None;
    }
    let day = days_from_civil(ym as i64, mn as u32 + 1, 1) as f64 + d - 1.0;
    time_clip(day * MS_PER_DAY)
}

pub fn parts_of_ms(ms: f64) -> UtcParts {
    let ms = ms as i64;
    let days = ms.div_euclid(86_400_000);
    let in_day = ms.rem_euclid(86_400_000);
    let (year, month, day) = civil_from_days(days);
    UtcParts {
        year,
        month,
        day,
        hours: in_day / 3_600_000,
        minutes: in_day / 60_000 % 60,
        seconds: in_day / 1000 % 60,
        weekday: (days + 4).rem_euclid(7) as usize,
    }
}

/// Howard Hinnant's `days_from_civil`: days since 1970-01-01.
pub fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = (i64::from(m) + 9) % 12;
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Appends `n`'s digits, zero-padded to `width`.
fn push_padded(out: &mut String, n: u64, width: u32) {
    let digits = n.checked_ilog10().map_or(1, |d| d + 1);
    for place in (0..digits.max(width)).rev() {
        out.push(char::from(b'0' + (n / 10u64.pow(place) % 10) as u8));
    }
}

/// The length of the longest token `rest` starts with; 0 for a plain character.
fn token_len(rest: &[u8]) -> usize {
    let run = rest.iter().take(4).take_while(|c| **c == rest[0]).count();
    match (rest[0], run) {
        (b'M' | b'D', _) | (b'Y', 4) => run,
        (b'Y' | b'H' | b'm' | b's', 2..) => 2,
        (b'h', _) => run.min(2),
        (b'A' | b'a', _) => 1,
        _ => 0,
    }
}

/// A serial's UTC fields: `new Date(Math.round((serial - 25569) * 86400000))`, `None` for an Invalid Date.
pub struct UtcParts {
    pub year: i64,
    pub month: u32,
    pub day: u32,
    pub hours: i64,
    pub minutes: i64,
    pub seconds: i64,
    pub weekday: usize,
}

pub fn serial_to_utc_parts(serial: f64) -> Option<UtcParts> {
    let ms = crate::jsnum::round_half_up((serial - 25569.0) * 86_400_000.0);
    if !ms.is_finite() || ms.abs() > 8.64e15 {
        return None;
    }
    let ms = ms as i64;
    let days = ms.div_euclid(86_400_000);
    let in_day = ms.rem_euclid(86_400_000);
    let (year, month, day) = civil_from_days(days);
    Some(UtcParts {
        year,
        month,
        day,
        hours: in_day / 3_600_000,
        minutes: in_day / 60_000 % 60,
        seconds: in_day / 1000 % 60,
        weekday: (days + 4).rem_euclid(7) as usize,
    })
}

pub fn format_date_serial(serial: f64, pattern: &str) -> String {
    if !serial.is_finite() {
        return crate::jsnum::number_to_string(serial);
    }
    let Some(UtcParts { year, month, day, hours, minutes, seconds, weekday }) = serial_to_utc_parts(serial) else {
        return "Invalid Date".to_string();
    };
    let h12 = if hours % 12 == 0 { 12 } else { hours % 12 };
    let (month_name, day_name) = (FORMAT_MONTHS[month as usize - 1], FORMAT_DAYS[weekday]);
    let mut out = String::with_capacity(pattern.len() + 8);
    let mut rest = pattern;
    while let Some(c) = rest.chars().next() {
        let len = token_len(rest.as_bytes());
        match (c, len) {
            (_, 0) => out.push(c),
            ('M', 4) => out.push_str(month_name),
            ('M', 3) => out.push_str(&month_name[..3]),
            ('M', _) => push_padded(&mut out, u64::from(month), len as u32),
            ('D', 4) => out.push_str(day_name),
            ('D', 3) => out.push_str(&day_name[..3]),
            ('D', _) => push_padded(&mut out, u64::from(day), len as u32),
            ('Y', 4) => {
                if year < 0 {
                    out.push('-');
                }
                push_padded(&mut out, year.unsigned_abs(), 4);
            }
            ('Y', _) => push_padded(&mut out, year.unsigned_abs() % 100, 2),
            ('H', _) => push_padded(&mut out, hours.unsigned_abs(), 2),
            ('h', _) => push_padded(&mut out, h12.unsigned_abs(), len as u32),
            ('m', _) => push_padded(&mut out, minutes.unsigned_abs(), 2),
            ('s', _) => push_padded(&mut out, seconds.unsigned_abs(), 2),
            ('A', _) => out.push_str(if hours < 12 { "AM" } else { "PM" }),
            _ => out.push_str(if hours < 12 { "am" } else { "pm" }),
        }
        rest = &rest[len.max(c.len_utf8())..];
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats() {
        assert_eq!(format_date_serial(45000.0, DEFAULT_DATE_FORMAT), "15-Mar-2023");
        assert_eq!(format_date_serial(25569.5, "YYYY-MM-DD HH:mm A DDDD"), "1970-01-01 12:00 PM Thursday");
        assert_eq!(format_date_serial(1.0, "D/M/YY"), "31/12/99");
        assert_eq!(
            format_date_serial(45000.75, "DDDDD MMMMM YYY h:mm:ss a é Hs"),
            "Wednesday15 March3 23Y 6:00:00 pm é Hs"
        );
        assert_eq!(format_date_serial(-800_000.0, "YYYY YY"), "-0291 91");
        assert_eq!(format_date_serial(1e8, "YYYY YY"), "275690 90");
    }
}

/// A date as milliseconds of UTC read and set by its calendar fields, with no time zone: the date-only kernels of the
/// functions ported from Formula.js (EDATE, YEARFRAC, the coupon days, DATEDIF's days), so neither a daylight-saving
/// change nor the machine's zone moves a date-only answer.
pub mod civil {
    use crate::zone::{make_date, make_day, make_time, time_clip};

    const MS_PER_DAY: f64 = 86_400_000.0;

    /// A date's fields: year, month from 0, day of the month, and the milliseconds into the day.
    #[derive(Clone, Copy, Debug)]
    pub struct Fields {
        pub year: f64,
        pub month: f64,
        pub date: f64,
        pub in_day: f64,
    }

    /// The instant of a calendar date and time; months and days carry.
    pub fn new_date(y: f64, m: f64, d: f64, h: f64, mi: f64, s: f64, ms: f64) -> f64 {
        time_clip(make_date(make_day(y, m, d), make_time(h, mi, s, ms)))
    }

    /// The calendar fields of an instant, None for no date.
    pub fn fields(t: f64) -> Option<Fields> {
        if t.is_nan() {
            return None;
        }
        let days = (t / MS_PER_DAY).floor();
        let (y, m, d) = super::civil_from_days(days as i64);
        Some(Fields { year: y as f64, month: f64::from(m - 1), date: f64::from(d), in_day: t - days * MS_PER_DAY })
    }

    pub fn get_full_year(t: f64) -> f64 {
        fields(t).map_or(f64::NAN, |l| l.year)
    }

    pub fn get_month(t: f64) -> f64 {
        fields(t).map_or(f64::NAN, |l| l.month)
    }

    pub fn get_date(t: f64) -> f64 {
        fields(t).map_or(f64::NAN, |l| l.date)
    }

    pub fn set_date(t: f64, d: f64) -> f64 {
        fields(t).map_or(f64::NAN, |l| time_clip(make_date(make_day(l.year, l.month, d), l.in_day)))
    }

    pub fn set_month(t: f64, m: f64) -> f64 {
        fields(t).map_or(f64::NAN, |l| time_clip(make_date(make_day(l.year, m, l.date), l.in_day)))
    }

    pub fn start_of_day(t: f64) -> f64 {
        fields(t).map_or(f64::NAN, |l| time_clip(make_date(make_day(l.year, l.month, l.date), 0.0)))
    }
}
