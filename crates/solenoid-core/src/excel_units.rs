// [[C130]] rustCore, [[C25]] firstClassUnits
//! CONVERT's Excel unit codes: every unit Excel's CONVERT takes, with the metric prefixes (and the binary ones on
//! bit and byte) where Excel accepts them. Each factor is the unit in SI, held to Excel's own answers by
//! `fixtures/functions/CONVERT.json`. A code Excel lacks falls back to the Convert card's unit keys (`convert_units`).

/// How a prefix applies to a unit: not at all, or raised to the unit's power (`Mm2` is 10^12 m², `Mm3` 10^18 m³).
#[derive(Clone, Copy, PartialEq)]
enum Prefix {
    No,
    Pow(i32),
}
use Prefix::{No, Pow};

const MASS: &str = "mass1";
const LENGTH: &str = "length1";
const TIME: &str = "time1";
const AREA: &str = "length2";
const VOLUME: &str = "length3";
const PRESSURE: &str = "length-1 mass1 time-2";
const FORCE: &str = "length1 mass1 time-2";
const ENERGY: &str = "length2 mass1 time-2";
const POWER: &str = "length2 mass1 time-3";
const SPEED: &str = "length1 time-1";
const TEMPERATURE: &str = "temperature1";
const MAGNETISM: &str = "current-1 mass1 time-2";
const INFORMATION: &str = "information1";

const IN: f64 = 0.0254;
const FT: f64 = 0.3048;
const YD: f64 = 0.9144;
const MI: f64 = 1609.344;
const NMI: f64 = 1852.0;
const LY: f64 = 9_460_730_472_580_800.0;
const PICAPT: f64 = IN / 72.0;
const GAL: f64 = 0.003_785_411_784;
const UK_GAL: f64 = 0.004_546_09;
const LB: f64 = 0.453_592_37;
/// A pound-force: a pound under standard gravity.
const LBF: f64 = LB * 9.806_65;
/// A mechanical horsepower: 550 foot-pounds a second.
const HP: f64 = 550.0 * FT * LBF;

/// Code, dimension, SI scale, offset (temperatures), and whether a prefix applies.
const UNITS: &[(&str, &str, f64, f64, Prefix)] = &[
    // Mass, in kilograms.
    ("g", MASS, 1e-3, 0.0, Pow(1)),
    ("sg", MASS, LBF / FT, 0.0, No),
    ("lbm", MASS, LB, 0.0, No),
    ("u", MASS, 1.660_538_782e-27, 0.0, Pow(1)),
    ("ozm", MASS, LB / 16.0, 0.0, No),
    ("grain", MASS, 6.479_891e-5, 0.0, No),
    ("cwt", MASS, 100.0 * LB, 0.0, No),
    ("shweight", MASS, 100.0 * LB, 0.0, No),
    ("uk_cwt", MASS, 112.0 * LB, 0.0, No),
    ("lcwt", MASS, 112.0 * LB, 0.0, No),
    ("stone", MASS, 14.0 * LB, 0.0, No),
    ("ton", MASS, 2000.0 * LB, 0.0, No),
    ("brton", MASS, 2240.0 * LB, 0.0, No),
    ("LTON", MASS, 2240.0 * LB, 0.0, No),
    ("uk_ton", MASS, 2240.0 * LB, 0.0, No),
    // Length, in metres.
    ("m", LENGTH, 1.0, 0.0, Pow(1)),
    ("mi", LENGTH, MI, 0.0, No),
    ("Nmi", LENGTH, NMI, 0.0, No),
    ("in", LENGTH, IN, 0.0, No),
    ("ft", LENGTH, FT, 0.0, No),
    ("yd", LENGTH, YD, 0.0, No),
    ("ang", LENGTH, 1e-10, 0.0, Pow(1)),
    ("ell", LENGTH, 45.0 * IN, 0.0, No),
    ("ly", LENGTH, LY, 0.0, Pow(1)),
    ("parsec", LENGTH, 3.085_677_581_281_553_2e16, 0.0, Pow(1)),
    ("pc", LENGTH, 3.085_677_581_281_553_2e16, 0.0, Pow(1)),
    ("Picapt", LENGTH, PICAPT, 0.0, No),
    ("Pica", LENGTH, PICAPT, 0.0, No),
    ("pica", LENGTH, IN / 6.0, 0.0, No),
    ("survey_mi", LENGTH, 6_336_000.0 / 3937.0, 0.0, No),
    // Time, in seconds.
    ("yr", TIME, 31_557_600.0, 0.0, No),
    ("day", TIME, 86_400.0, 0.0, No),
    ("d", TIME, 86_400.0, 0.0, No),
    ("hr", TIME, 3600.0, 0.0, No),
    ("mn", TIME, 60.0, 0.0, No),
    ("min", TIME, 60.0, 0.0, No),
    ("sec", TIME, 1.0, 0.0, Pow(1)),
    ("s", TIME, 1.0, 0.0, Pow(1)),
    // Pressure, in pascals.
    ("Pa", PRESSURE, 1.0, 0.0, Pow(1)),
    ("p", PRESSURE, 1.0, 0.0, Pow(1)),
    ("atm", PRESSURE, 101_325.0, 0.0, Pow(1)),
    ("at", PRESSURE, 101_325.0, 0.0, Pow(1)),
    // The conventional millimetre of mercury exactly, where Excel rounds it to 133.322 (excel-divergences § CONVERT).
    ("mmHg", PRESSURE, 133.322_387_415, 0.0, Pow(1)),
    ("psi", PRESSURE, LBF / (IN * IN), 0.0, No),
    ("Torr", PRESSURE, 101_325.0 / 760.0, 0.0, No),
    // Force, in newtons.
    ("N", FORCE, 1.0, 0.0, Pow(1)),
    ("dyn", FORCE, 1e-5, 0.0, Pow(1)),
    ("dy", FORCE, 1e-5, 0.0, Pow(1)),
    ("lbf", FORCE, LBF, 0.0, No),
    ("pond", FORCE, 9.806_65e-3, 0.0, Pow(1)),
    // Energy, in joules.
    ("J", ENERGY, 1.0, 0.0, Pow(1)),
    ("e", ENERGY, 1e-7, 0.0, Pow(1)),
    ("c", ENERGY, 4.184, 0.0, Pow(1)),
    ("cal", ENERGY, 4.1868, 0.0, Pow(1)),
    ("eV", ENERGY, 1.602_176_487e-19, 0.0, Pow(1)),
    ("ev", ENERGY, 1.602_176_487e-19, 0.0, Pow(1)),
    ("HPh", ENERGY, HP * 3600.0, 0.0, No),
    ("hh", ENERGY, HP * 3600.0, 0.0, No),
    ("Wh", ENERGY, 3600.0, 0.0, Pow(1)),
    ("wh", ENERGY, 3600.0, 0.0, Pow(1)),
    ("flb", ENERGY, FT * LBF, 0.0, No),
    ("BTU", ENERGY, 1_055.055_852_62, 0.0, No),
    ("btu", ENERGY, 1_055.055_852_62, 0.0, No),
    // Power, in watts.
    ("HP", POWER, HP, 0.0, No),
    ("h", POWER, HP, 0.0, No),
    ("PS", POWER, 75.0 * 9.806_65, 0.0, No),
    ("W", POWER, 1.0, 0.0, Pow(1)),
    ("w", POWER, 1.0, 0.0, Pow(1)),
    // Magnetism, in teslas.
    ("T", MAGNETISM, 1.0, 0.0, Pow(1)),
    ("ga", MAGNETISM, 1e-4, 0.0, Pow(1)),
    // Temperature, in kelvins: kelvins = value * scale + offset.
    ("C", TEMPERATURE, 1.0, 273.15, No),
    ("cel", TEMPERATURE, 1.0, 273.15, No),
    ("F", TEMPERATURE, 5.0 / 9.0, 273.15 - 32.0 * 5.0 / 9.0, No),
    ("fah", TEMPERATURE, 5.0 / 9.0, 273.15 - 32.0 * 5.0 / 9.0, No),
    ("K", TEMPERATURE, 1.0, 0.0, Pow(1)),
    ("kel", TEMPERATURE, 1.0, 0.0, Pow(1)),
    ("Rank", TEMPERATURE, 5.0 / 9.0, 0.0, No),
    ("Reau", TEMPERATURE, 1.25, 273.15, No),
    // Volume, in cubic metres.
    ("tsp", VOLUME, GAL / 768.0, 0.0, No),
    ("tspm", VOLUME, 5e-6, 0.0, No),
    ("tbs", VOLUME, GAL / 256.0, 0.0, No),
    ("oz", VOLUME, GAL / 128.0, 0.0, No),
    ("cup", VOLUME, GAL / 16.0, 0.0, No),
    ("pt", VOLUME, GAL / 8.0, 0.0, No),
    ("us_pt", VOLUME, GAL / 8.0, 0.0, No),
    ("uk_pt", VOLUME, UK_GAL / 8.0, 0.0, Pow(1)),
    ("qt", VOLUME, GAL / 4.0, 0.0, No),
    ("uk_qt", VOLUME, UK_GAL / 4.0, 0.0, No),
    ("gal", VOLUME, GAL, 0.0, No),
    ("uk_gal", VOLUME, UK_GAL, 0.0, No),
    ("l", VOLUME, 1e-3, 0.0, Pow(1)),
    ("L", VOLUME, 1e-3, 0.0, Pow(1)),
    ("lt", VOLUME, 1e-3, 0.0, Pow(1)),
    ("ang3", VOLUME, 1e-30, 0.0, Pow(3)),
    ("ang^3", VOLUME, 1e-30, 0.0, Pow(3)),
    ("barrel", VOLUME, 42.0 * GAL, 0.0, No),
    ("bushel", VOLUME, 0.035_239_070_166_88, 0.0, No),
    ("ft3", VOLUME, FT * FT * FT, 0.0, No),
    ("ft^3", VOLUME, FT * FT * FT, 0.0, No),
    ("in3", VOLUME, IN * IN * IN, 0.0, No),
    ("in^3", VOLUME, IN * IN * IN, 0.0, No),
    ("ly3", VOLUME, LY * LY * LY, 0.0, No),
    ("ly^3", VOLUME, LY * LY * LY, 0.0, No),
    ("m3", VOLUME, 1.0, 0.0, Pow(3)),
    ("m^3", VOLUME, 1.0, 0.0, Pow(3)),
    ("mi3", VOLUME, MI * MI * MI, 0.0, No),
    ("mi^3", VOLUME, MI * MI * MI, 0.0, No),
    ("yd3", VOLUME, YD * YD * YD, 0.0, No),
    ("yd^3", VOLUME, YD * YD * YD, 0.0, No),
    ("Nmi3", VOLUME, NMI * NMI * NMI, 0.0, No),
    ("Nmi^3", VOLUME, NMI * NMI * NMI, 0.0, No),
    ("Picapt3", VOLUME, PICAPT * PICAPT * PICAPT, 0.0, No),
    ("Picapt^3", VOLUME, PICAPT * PICAPT * PICAPT, 0.0, No),
    ("Pica3", VOLUME, PICAPT * PICAPT * PICAPT, 0.0, No),
    ("Pica^3", VOLUME, PICAPT * PICAPT * PICAPT, 0.0, No),
    ("GRT", VOLUME, 100.0 * FT * FT * FT, 0.0, No),
    ("regton", VOLUME, 100.0 * FT * FT * FT, 0.0, No),
    ("MTON", VOLUME, 40.0 * FT * FT * FT, 0.0, No),
    // Area, in square metres.
    ("uk_acre", AREA, 4_046.856_422_4, 0.0, No),
    ("us_acre", AREA, 4_046.872_609_874_252_2, 0.0, No),
    ("ang2", AREA, 1e-20, 0.0, Pow(2)),
    ("ang^2", AREA, 1e-20, 0.0, Pow(2)),
    ("ar", AREA, 100.0, 0.0, Pow(1)),
    ("ft2", AREA, FT * FT, 0.0, No),
    ("ft^2", AREA, FT * FT, 0.0, No),
    ("ha", AREA, 10_000.0, 0.0, No),
    ("in2", AREA, IN * IN, 0.0, No),
    ("in^2", AREA, IN * IN, 0.0, No),
    ("ly2", AREA, LY * LY, 0.0, No),
    ("ly^2", AREA, LY * LY, 0.0, No),
    ("m2", AREA, 1.0, 0.0, Pow(2)),
    ("m^2", AREA, 1.0, 0.0, Pow(2)),
    ("Morgen", AREA, 2500.0, 0.0, No),
    ("mi2", AREA, MI * MI, 0.0, No),
    ("mi^2", AREA, MI * MI, 0.0, No),
    ("Nmi2", AREA, NMI * NMI, 0.0, No),
    ("Nmi^2", AREA, NMI * NMI, 0.0, No),
    ("Picapt2", AREA, PICAPT * PICAPT, 0.0, No),
    ("Pica2", AREA, PICAPT * PICAPT, 0.0, No),
    ("Pica^2", AREA, PICAPT * PICAPT, 0.0, No),
    ("Picapt^2", AREA, PICAPT * PICAPT, 0.0, No),
    ("yd2", AREA, YD * YD, 0.0, No),
    ("yd^2", AREA, YD * YD, 0.0, No),
    // Speed, in metres a second.
    ("admkn", SPEED, 6080.0 * FT / 3600.0, 0.0, No),
    ("kn", SPEED, NMI / 3600.0, 0.0, No),
    ("m/h", SPEED, 1.0 / 3600.0, 0.0, Pow(1)),
    ("m/hr", SPEED, 1.0 / 3600.0, 0.0, Pow(1)),
    ("m/s", SPEED, 1.0, 0.0, Pow(1)),
    ("m/sec", SPEED, 1.0, 0.0, Pow(1)),
    ("mph", SPEED, MI / 3600.0, 0.0, Pow(1)),
    // Information, in bits.
    ("bit", INFORMATION, 1.0, 0.0, Pow(1)),
    ("byte", INFORMATION, 8.0, 0.0, Pow(1)),
];

const PREFIXES: &[(&str, f64)] = &[
    ("Y", 1e24),
    ("Z", 1e21),
    ("E", 1e18),
    ("P", 1e15),
    ("T", 1e12),
    ("G", 1e9),
    ("M", 1e6),
    ("k", 1e3),
    ("h", 1e2),
    ("da", 1e1),
    ("d", 1e-1),
    ("c", 1e-2),
    ("m", 1e-3),
    ("u", 1e-6),
    ("n", 1e-9),
    ("p", 1e-12),
    ("f", 1e-15),
    ("a", 1e-18),
    ("z", 1e-21),
    ("y", 1e-24),
];

/// The binary prefixes, which only bit and byte take.
const BINARY_PREFIXES: &[(&str, f64)] = &[
    ("Yi", 1_208_925_819_614_629_174_706_176.0),
    ("Zi", 1_180_591_620_717_411_303_424.0),
    ("Ei", 1_152_921_504_606_846_976.0),
    ("Pi", 1_125_899_906_842_624.0),
    ("Ti", 1_099_511_627_776.0),
    ("Gi", 1_073_741_824.0),
    ("Mi", 1_048_576.0),
    ("ki", 1024.0),
];

/// A unit's dimension, SI scale and offset.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Resolved {
    pub dim: &'static str,
    pub scale: f64,
    pub offset: f64,
}

fn exact(code: &str) -> Option<&'static (&'static str, &'static str, f64, f64, Prefix)> {
    UNITS.iter().find(|u| u.0 == code)
}

/// An Excel unit code, prefixed where Excel allows (`"km"`, `"MPa"`, `"Gibyte"`).
fn excel_unit(code: &str) -> Option<Resolved> {
    if let Some(&(_, dim, scale, offset, _)) = exact(code) {
        return Some(Resolved { dim, scale, offset });
    }
    let prefixed = |table: &[(&str, f64)], binary: bool| {
        table.iter().find_map(|&(p, factor)| {
            let &(_, dim, scale, offset, prefix) = exact(code.strip_prefix(p)?)?;
            let Pow(power) = prefix else { return None };
            if binary && dim != INFORMATION {
                return None;
            }
            Some(Resolved { dim, scale: scale * libm::pow(factor, f64::from(power)), offset })
        })
    };
    prefixed(BINARY_PREFIXES, true).or_else(|| prefixed(PREFIXES, false))
}

/// An Excel unit code, or else one of the Convert card's own codes or keys (`"t"`, `"degC"`).
pub fn resolve(code: &str) -> Option<Resolved> {
    excel_unit(code).or_else(|| {
        let card = crate::convert_units::UNITS.iter();
        card.clone()
            .find(|u| u.1 == code)
            .or_else(|| card.clone().find(|u| u.0 == code))
            .map(|&(_, _, dim, scale, offset)| Resolved { dim, scale, offset: offset.unwrap_or(0.0) })
    })
}

#[derive(Debug, PartialEq, Eq)]
pub enum ConvertError {
    BadUnit,
    Overflow,
}

/// CONVERT: preserves range when from/to have zero offset by dividing scales first.
pub fn convert_checked(x: f64, from: &str, to: &str) -> Result<f64, ConvertError> {
    let (Some(from), Some(to)) = (resolve(from), resolve(to)) else {
        return Err(ConvertError::BadUnit);
    };
    if from.dim != to.dim {
        return Err(ConvertError::BadUnit);
    }
    let out = if from.offset == 0.0 && to.offset == 0.0 {
        let ratio = from.scale / to.scale;
        if ratio.is_finite() && ratio != 0.0 {
            x * ratio
        } else {
            (x * from.scale) / to.scale
        }
    } else {
        (x * from.scale + from.offset - to.offset) / to.scale
    };
    if out.is_finite() {
        Ok(out)
    } else {
        Err(ConvertError::Overflow)
    }
}

/// CONVERT: None for an unknown unit, for units of different dimensions, or for a non-finite answer.
pub fn convert(x: f64, from: &str, to: &str) -> Option<f64> {
    convert_checked(x, from, to).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The Convert card and CONVERT never diverge: every card unit, named by its key or its code, is the card's factor.
    #[test]
    fn card_units_agree_with_excel_codes() {
        let mut off = Vec::new();
        let same = |a: f64, b: f64| (a - b).abs() <= 1e-15 * a.abs().max(b.abs());
        for &(key, code, dim, scale, offset) in crate::convert_units::UNITS.iter() {
            // A key Excel itself defines ("oz", the fluid ounce; "ac", an atto-calorie) is Excel's in a formula; the
            // card's code names the unit there.
            for name in [key, code] {
                if name == key && key != code && excel_unit(key).is_some() {
                    continue;
                }
                let Some(r) = resolve(name) else { continue };
                if r.dim != dim || !same(r.scale, scale) || !same(r.offset, offset.unwrap_or(0.0)) {
                    off.push(format!("{key} as {name:?}: card {scale} {offset:?}, CONVERT {} {}", r.scale, r.offset));
                }
            }
        }
        assert!(off.is_empty(), "{}", off.join("\n"));
    }

    #[test]
    fn prefixes_follow_excel() {
        let si = |c: &str| resolve(c).map(|r| r.scale);
        assert_eq!(si("km"), Some(1000.0));
        assert_eq!(si("Mm2"), Some(1e12));
        assert_eq!(si("kibyte"), Some(8192.0));
        assert_eq!(si("Mlbm"), None);
        assert_eq!(convert(1.0, "cal", "J"), Some(4.1868));
    }

    #[test]
    fn convert_checked_distinguishes_overflow_from_bad_unit() {
        assert!(matches!(convert_checked(1e290, "Ym", "Zm"), Ok(v) if ((v - 1e293) / 1e293).abs() < 1e-15));
        assert_eq!(convert_checked(1e308, "Ym", "pm"), Err(ConvertError::Overflow));
        assert_eq!(convert_checked(1.0, "nosuch", "m"), Err(ConvertError::BadUnit));
    }
}
