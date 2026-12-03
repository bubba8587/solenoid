// [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[composite-nodes#Packs]], [[C51]] formulaNaming, [[C17]] shareImpl
// SI units throughout: volts, amps, ohms, farads, henries, hertz, seconds.

import { ParallelCombineNode, ESeriesNode, AwgNode, ResistorCodeNode } from "../nodeClasses";
import { placeFormulas, type Pack, type FormulaPackEntry } from "./packShared";
import { ELECTRICITY_PACK_FORMULAS } from "./electricityFormulas";

const ELECTRICITY_BASE: FormulaPackEntry[] = [
  { type: "elec-ohms-law", label: "Ohm's Law", expr: "v = i * r", equation: true,
    description: "Solves V = I·R for whichever variable is left open. When all three are provided, Check outputs TRUE or FALSE.",
    keywords: "ohm ohms law volts amps resistance triangle",
    varDescriptions: { v: "Voltage (V)", i: "Current (A)", r: "Resistance (Ω)" }, units: { v: "W/A", i: "A", r: "W/A^2" } },
  { type: "elec-power-vi", label: "Power (V·I)", expr: "v*i",
    description: "Electrical power P = V·I from voltage and current.",
    keywords: "watts",
    varDescriptions: { v: "Voltage (V)", i: "Current (A)" }, units: { v: "W/A", i: "A" } },
  { type: "elec-power-i2r", label: "Power (I²R)", expr: "i^2*r",
    description: "Power dissipated in a resistance, P = I²·R, from current.",
    keywords: "watts dissipation joule heating",
    varDescriptions: { i: "Current (A)", r: "Resistance (Ω)" }, units: { i: "A", r: "W/A^2" } },
  { type: "elec-power-v2r", label: "Power (V²/R)", expr: "v^2/r",
    description: "Power dissipated in a resistance, P = V²/R, from voltage.",
    keywords: "watts dissipation",
    varDescriptions: { v: "Voltage (V)", r: "Resistance (Ω)" }, units: { v: "W/A", r: "W/A^2" } },
  { type: "elec-energy", label: "Electrical Energy", expr: "p*t",
    description: "Energy E = P·t: watts × seconds give joules, and kW × hours give kWh.",
    keywords: "joules kwh",
    varDescriptions: { p: "Power", t: "Time" } },
  { type: "elec-voltage-divider", label: "Voltage Divider", expr: "vin*r2/(r1+r2)",
    description: "Output Vout = Vin·R2/(R1 + R2) of a two-resistor divider across r1 + r2 tapped over r2.",
    varDescriptions: { vin: "Input voltage (V)", r1: "Top resistance (Ω)", r2: "Bottom resistance (Ω)" }, units: { vin: "W/A", r1: "W/A^2", r2: "W/A^2" } },
  { type: "elec-led-resistor", label: "LED Series Resistor", expr: "(vs-vf)/i",
    description: "Series resistor R = (Vs − Vf)/I for an LED from supply voltage vs, forward voltage vf, and target current i.",
    keywords: "diode current limiting",
    varDescriptions: { vs: "Supply voltage (V)", vf: "LED forward voltage (V)", i: "Target LED current (A)" }, units: { vs: "W/A", vf: "W/A", i: "A" } },
  { type: "elec-wire-resistance", label: "Conductor Resistance", expr: "rho*len/a",
    description: "Resistance R = ρL/A from resistivity rho (Ω·m; copper 1.724e-8), length len (m), and cross-section a (m²).",
    keywords: "resistivity wire",
    varDescriptions: { rho: "Resistivity (Ω·m)", len: "Conductor length (m)", a: "Cross-section area (m²)" }, units: { rho: "W·m/A^2", len: "m", a: "m2" } },
  { type: "elec-battery-life", label: "Battery Life", expr: "mah/ma",
    description: "Runtime in hours: battery capacity mah (mAh) divided by load current ma (mA).",
    keywords: "capacity runtime",
    varDescriptions: { mah: "Battery capacity (mAh)", ma: "Load current (mA)" }, units: { ma: "mA" } },
  { type: "elec-cap-energy", label: "Capacitor Energy", expr: "c*v^2/2",
    description: "Energy E = ½CV² stored in a capacitor from capacitance c (F) and voltage v.",
    keywords: "joules stored",
    varDescriptions: { c: "Capacitance (F)", v: "Voltage (V)" }, units: { v: "W/A" } },
  { type: "elec-ind-energy", label: "Inductor Energy", expr: "l*i^2/2",
    description: "Energy E = ½LI² stored in an inductor from inductance l (H) and current i.",
    keywords: "joules stored",
    varDescriptions: { l: "Inductance (H)", i: "Current (A)" }, units: { i: "A" } },
];

const ELECTRICITY_AC: FormulaPackEntry[] = [
  { type: "elec-cap-reactance", label: "Capacitive Reactance", expr: "1/(2*PI()*f*c)",
    description: "Capacitive reactance Xc = 1/(2πfC) at frequency f and capacitance c.",
    keywords: "impedance ac",
    varDescriptions: { f: "Frequency (Hz)", c: "Capacitance (F)" }, units: { f: "Hz" } },
  { type: "elec-ind-reactance", label: "Inductive Reactance", expr: "2*PI()*f*l",
    description: "Inductive reactance Xl = 2πfL at frequency f and inductance l.",
    keywords: "impedance ac",
    varDescriptions: { f: "Frequency (Hz)", l: "Inductance (H)" }, units: { f: "Hz" } },
  { type: "elec-rlc-impedance", label: "Series RLC Impedance", expr: "SQRT(r^2+(xl-xc)^2)",
    description: "Impedance magnitude |Z| = √(R² + (Xl − Xc)²) of a series RLC circuit from resistance r and reactances xl and xc.",
    varDescriptions: { r: "Resistance (Ω)", xl: "Inductive reactance (Ω)", xc: "Capacitive reactance (Ω)" }, units: { r: "W/A^2", xl: "W/A^2", xc: "W/A^2" } },
  { type: "elec-resonance", label: "Resonant Frequency", expr: "1/(2*PI()*SQRT(l*c))",
    description: "Resonant frequency f = 1/(2π√(LC)) of an LC circuit from inductance l (H) and capacitance c (F).",
    keywords: "tank tuned lc",
    varDescriptions: { l: "Inductance (H)", c: "Capacitance (F)" } },
];

const ELECTRICITY_TRANSIENTS: FormulaPackEntry[] = [
  { type: "elec-rc-tau", label: "RC Time Constant", expr: "r*c",
    description: "First-order RC time constant τ = R·C: 63% of a step in one τ, nearly settled in 5τ.",
    varDescriptions: { r: "Resistance (Ω)", c: "Capacitance (F)" }, units: { r: "W/A^2" } },
  { type: "elec-rl-tau", label: "RL Time Constant", expr: "l/r",
    description: "First-order RL time constant τ = L/R.",
    varDescriptions: { l: "Inductance (H)", r: "Resistance (Ω)" }, units: { r: "W/A^2" } },
  { type: "elec-cap-charge", label: "Capacitor Charging", expr: "v0*(1-EXP(-t/(r*c)))",
    description: "Charging capacitor voltage V = V₀(1 − e^(−t/RC)) at time t from source v0 through resistance r into capacitance c.",
    keywords: "step response exponential",
    varDescriptions: { v0: "Source voltage (V)", t: "Time (s)", r: "Series resistance (Ω)", c: "Capacitance (F)" }, units: { v0: "W/A", t: "s", r: "W/A^2" } },
  { type: "elec-cap-discharge", label: "Capacitor Discharging", expr: "v0*EXP(-t/(r*c))",
    description: "Discharging capacitor voltage V = V₀·e^(−t/RC) at time t from initial voltage v0 through resistance r.",
    keywords: "decay exponential",
    varDescriptions: { v0: "Initial voltage (V)", t: "Time (s)", r: "Discharge resistance (Ω)", c: "Capacitance (F)" }, units: { v0: "W/A", t: "s", r: "W/A^2" } },
  { type: "elec-555-astable", label: "555 Timer (Astable)", expr: "1.44/((r1+2*r2)*c)",
    description: "Output frequency f ≈ 1.44/((R1 + 2R2)C) of a 555 astable oscillator from resistors r1, r2 and capacitor c.",
    keywords: "oscillator ne555",
    varDescriptions: { r1: "Timing resistor R1 (Ω)", r2: "Timing resistor R2 (Ω)", c: "Timing capacitor (F)" }, units: { r1: "W/A^2", r2: "W/A^2" } },
];

const ELECTRICITY_DB: FormulaPackEntry[] = [
  { type: "elec-db-power", label: "Decibels (Power Ratio)", expr: "10*LOG10(p2/p1)",
    description: "Power ratio in decibels: 10·log₁₀(P₂/P₁).",
    keywords: "gain attenuation",
    varDescriptions: { p2: "Measured power (W)", p1: "Reference power (W)" }, units: { p1: "W", p2: "W" } },
  { type: "elec-db-voltage", label: "Decibels (Voltage Ratio)", expr: "20*LOG10(v2/v1)",
    description: "Voltage or amplitude ratio in decibels: 20·log₁₀(V₂/V₁).",
    keywords: "gain attenuation",
    varDescriptions: { v2: "Measured voltage (V)", v1: "Reference voltage (V)" }, units: { v1: "W/A", v2: "W/A" } },
  { type: "elec-dbm-w", label: "dBm ↔ Watts", expr: "dbm = 10*LOG10(w)+30", equation: true,
    description: "Converts absolute power between dBm and watts in either direction. 0 dBm equals 1 mW.",
    keywords: "dbm watts milliwatt level convert",
    varDescriptions: { dbm: "Power level (dBm)", w: "Power (W)" }, units: { w: "W" } },
];

export const ELECTRICITY_FORMULAS: FormulaPackEntry[] = [
  ...ELECTRICITY_BASE, ...ELECTRICITY_AC, ...ELECTRICITY_TRANSIENTS, ...ELECTRICITY_DB,
];

// Engineering/SI-prefix display at 3 significant figures: 4700 → "4.7k".
function toSiPrefix(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (n === 0) return "0";
  // Round first so 999.96 picks the k step and reads "1k", not "1000".
  n = Number(n.toPrecision(3));
  const steps: Array<[number, string]> = [
    [1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""],
    [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"],
  ];
  const abs = Math.abs(n);
  for (const [factor, prefix] of steps) {
    if (abs >= factor) {
      return `${Number((n / factor).toPrecision(3))}${prefix}`;
    }
  }
  return `${Number((n / 1e-12).toPrecision(3))}p`;
}

export const ELECTRICITY_PACK: Pack = {
  formulas: ELECTRICITY_PACK_FORMULAS,
  id: "electricity",
  seed: "pack-electricity",
  group: "Science & Engineering",
  name: "Electricity & Circuits",
  description: "Ohm's law and power, dividers, reactance and resonance, RC and RL transients, decibels, resistor color codes, E-series values, and AWG wire properties in SI units.",
  builtin: true,
  defaultActive: false,
  nodes: [
    ...placeFormulas(["Packs", "Electricity"], ELECTRICITY_BASE),
    {
      path: ["Packs", "Electricity"],
      entry: {
        type: "elec-parallel",
        label: "Parallel Combine",
        description: "Combines a list as reciprocals, 1/Σ(1/xᵢ): resistors in parallel, capacitors in series, or springs in series.",
        keywords: "parallel resistors reciprocal harmonic",
        create: () => new ParallelCombineNode(),
      },
    },
    ...placeFormulas(["Packs", "Electricity", "AC & Reactance"], ELECTRICITY_AC),
    ...placeFormulas(["Packs", "Electricity", "Transients & Timing"], ELECTRICITY_TRANSIENTS),
    ...placeFormulas(["Packs", "Electricity", "Signal Levels"], ELECTRICITY_DB),
    {
      path: ["Packs", "Electricity"],
      entry: {
        type: "elec-resistor-code",
        label: "Resistor Color Code",
        description: "Decodes 4- and 5-band IEC 60062 resistor color bands on a live diagram to resistance (Ω) and tolerance (±%).",
        keywords: "resistor bands color color code ohms decode",
        create: () => new ResistorCodeNode(),
      },
    },
    {
      path: ["Packs", "Electricity", "Components & Wire"],
      entry: {
        type: "elec-eseries",
        label: "E-Series Value",
        fx: ["ESERIESVALUE"],
        description: "Snaps a value to the nearest IEC 60063 standard component value (E12 for 10% resistors, E24 for 5%, E96 for 1%) and returns the percent error.",
        keywords: "resistor standard preferred value iec 60063",
        create: () => new ESeriesNode(),
      },
    },
    {
      path: ["Packs", "Electricity", "Components & Wire"],
      entry: {
        type: "elec-awg",
        label: "AWG Wire",
        description: "Returns diameter, cross-section, copper Ω/km (20 °C), and NEC 75 °C ampacity for an American Wire Gauge. Use 0 to −3 for 1/0–4/0.",
        keywords: "wire gauge awg ampacity copper",
        create: () => new AwgNode(),
      },
    },
  ],
  units: [
    { id: "V", label: " V", group: "electrical", groupLabel: "Electrical" },
    { id: "mV", label: " mV", group: "electrical" },
    { id: "kV", label: " kV", group: "electrical" },
    { id: "A", label: " A", group: "electrical" },
    { id: "mA", label: " mA", group: "electrical" },
    { id: "ohm", label: " Ω", group: "electrical" },
    { id: "kohm", label: " kΩ", group: "electrical" },
    { id: "Mohm", label: " MΩ", group: "electrical" },
    { id: "W", label: " W", group: "electrical" },
    { id: "kW", label: " kW", group: "electrical" },
    { id: "Hz", label: " Hz", group: "electrical" },
    { id: "kHz", label: " kHz", group: "electrical" },
    { id: "MHz", label: " MHz", group: "electrical" },
    { id: "uF", label: " µF", group: "electrical" },
    { id: "nF", label: " nF", group: "electrical" },
    { id: "mH", label: " mH", group: "electrical" },
    { id: "uH", label: " µH", group: "electrical" },
    { id: "dB", label: " dB", group: "electrical" },
    { id: "dBm", label: " dBm", group: "electrical" },
    { id: "mAh", label: " mAh", group: "electrical" },
  ],
  formats: [
    { id: "siprefix", label: "SI prefix (4.7k, 2.2µ)", group: "Engineering", apply: toSiPrefix },
  ],
};
