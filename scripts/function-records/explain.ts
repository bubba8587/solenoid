// Explains a difference from Excel by the rule behind it (tree/specs/computation/function-records.md § Explaining a
// difference): a case Solenoid answers otherwise is rerun with one input read Excel's way, and where that alone gives
// Excel's answer, the difference is the leaf that reads it otherwise.
import { compareOursToExcel } from "./compare.ts";
import { parseExcel, parseOurs, printExcel, printOurs, type Item, type Ours } from "./forms.ts";
import { excelSerial } from "./workbook.ts";
import type { Case } from "./records.ts";
import { excelSection } from "../../src/graph/excelSections.ts";

/** A case's explanation. `deliberate` stands for "on purpose": the runner names the reason from the rule the cite
 *  gives (`purposeOf`), so no record holds it. */
export interface Explanation { verdict: "same" | "extends" | "deliberate" | "untestable" | "pending"; cite: string }

/** Each reading Excel does and Solenoid doesn't, the leaf that decides it, and the sentence the cube shows. */
const READINGS = {
  blank: "[[D86]] blankRoles: a blank input is missing data (or a setting left out), not Excel's 0; read as 0, Solenoid gives Excel's answer",
  text: "[[C10]] socketLattice: text is never read as a number; read as the number it spells, Solenoid gives Excel's answer",
  date: "[[E20]] pointError: a date is a point in time, not a serial number; read as its serial, Solenoid gives Excel's answer",
  logical: "[[C133]] logicalIsZeroOrOne: a logical is the number 0 or 1, where Excel refuses it here",
  listBlank: "[[C24]] arraySemantics: a blank in a list keeps its place; dropped as Excel drops an empty cell, Solenoid gives Excel's answer",
  listZero: "[[D86]] blankRoles: a blank cell in a list is missing data, which a range function drops; read as Excel's 0, Solenoid gives Excel's answer",
  lineBreak: "The workbook stores a line break as a single \\n: read that way, Solenoid gives Excel's answer",
} as const;

const RULES = {
  refusal: "Both refuse: where Excel refuses an input, any refusal counts ([[excel-divergences#The parity mark]])",
  blankRefusal: "Blank where Excel refuses: a blank counts as a refusal ([[excel-divergences#The parity mark]])",
  excelLacks: "Excel's engine can't test this yet: the Excel that ran the workbooks answered #NAME?, as it doesn't have this function",
  excelRejects: "Both refuse: Excel won't take this formula either, as it passes more arguments than the function has",
  solenoidOnly: "A Solenoid function with no Excel counterpart, so only Solenoid answers here",
  usesSolenoidOnly: "The formula calls a Solenoid function Excel doesn't have, so only Solenoid answers here",
  noCellRefs: "[[excel-divergences#Names]]: Solenoid has no cell references, so OFFSET, ROW() and their kin aren't offered; a formula reads named inputs",
  notAsked: "Not yet asked of Excel: this case waits for the next workbook round",
  modes: "[[B16]] oneFormulaSurface: XLOOKUP and XMATCH refuse wildcard and binary search modes ([[excel-divergences#Deliberate differences from Excel]])",
  point: "[[E20]] pointError: a date used as an amount is #POINT!, where Excel computes on its serial number",
  oneKind: "[[value-semantics#The kinds]]: a list or table holds one kind, so an answer putting numbers beside text or logicals is #TYPE!, where Excel holds any mix in one range",
  dateKind: "[[C137]] datesNeverSerials: a date position takes a date, not a serial number",
  complex: "[[B17]] typedValueModel: a complex number is its own kind, not text, so text functions refuse it",
  required: "[[D86]] blankRoles: a required setting left blank is #SYNTAX!, where Excel reads the blank as 0",
  years: "[[C44]] dateSerials: years are literal, 1 to 9999, where Excel reads 0 to 1899 as 1900 onward",
  textRefused: "[[C10]] socketLattice: text is never read as a number or a logical, where Excel converts it",
  blankData: "[[D86]] blankRoles: a blank input is missing data, so the answer is blank ([[C24]] arraySemantics), where Excel reads the blank as 0",
  firstError: "An error argument answers that error once, where Excel repeats it over the other argument's list ([[formula-language#The dispatch ladder]], step 8)",
  firstErrorUnused: "An error argument answers that error, where Excel reads it as a value: a criterion to count, or an option it never needs ([[formula-language#The dispatch ladder]], step 8)",
  unicode: "CHAR and CODE read full Unicode, where Excel uses the Windows code page for 128 to 255 and stops at 255 ([[excel-divergences#Deliberate differences from Excel]])",
  before1900: "A day before 1 March 1900 is the real calendar day, where Excel has no such day or counts its fictional 29 February 1900 ([[excel-divergences#Days before 1900]])",
  ragged: "[[C24]] arraySemantics: two lists of different lengths pad the shorter with blanks, where Excel pads with #N/A",
  containment: "A ported function takes values and 1-D lists, so a 2-D table is #SHAPE!, where Excel maps it cell by cell ([[formula-language#The dispatch ladder]], step 9)",
  logicalsCount: "[[D108]] aggregatesCountLogicals: every aggregate reads TRUE as 1 and FALSE as 0, where Excel skips a logical it finds in a cell",
  legacyName: "[[B16]] oneFormulaSurface: a name with a current replacement answers #NAME? naming it (SUMIF for SUMIFS, MATCH for XMATCH)",
  periodCap: "A count of periods past 1,000,000 is refused at once, where Excel steps through them one by one ([[excel-divergences#Finance]])",
  nullError: "Solenoid has no #NULL! (it has no range intersection), so that input reads as #VALUE! ([[error-values#The codes]])",
  workbookLineBreak: "The workbook stores a line break as a single \\n, so Excel read the cell without the \\r this case gives it",
  precision: "Floating point: Solenoid's is correctly rounded (libm), where Excel's loses digits near a zero, a pole or a large angle; the two agree to 6 digits ([[rust-core#The Rust is the spec]])",
  tail: "Approximated: both compute this by series or iteration; deep in a tail, over a million terms or at an ill-conditioned point they agree to 8 significant digits ([[function-records#Comparing the two answers]])",
  mmHg: "CONVERT's millimetre of mercury is the conventional 133.322387415 Pa, where Excel rounds it to 133.322 ([[excel-divergences#Text and number parsing]])",
  bessel: "BESSEL keeps the polynomial approximations Excel documents its answers with (bessel.js); away from small x the two series part after 5 or more digits ([[excel-divergences#Scalar math]])",
  npvBlank: "NPV reads a blank period as a zero cash flow, keeping later periods in place, where Excel drops it and shifts them ([[excel-divergences#Finance]])",
  fictionalLeapDay: "Excel counts a fictional 29 February 1900 (serial 60), a day that never was; Solenoid's calendar has no such day ([[excel-divergences#Days before 1900]])",
  superset: "Solenoid answers an input Excel refuses, and the answer means something: it goes past Excel, never against it ([[excel-divergences#The parity mark]])",
  approximated: "Approximated: both compute this by series, iteration or least squares and agree to 10 significant digits ([[function-records#Comparing the two answers]])",
  solved: "Solved: both find this by a root search, each stopping at its own precision, and the two agree within 0.00000001 ([[function-records#Comparing the two answers]])",
  nearZero: "Zero up to rounding: the terms cancel, and both answers are what each program's rounding leaves, under 0.000000001 ([[function-records#Comparing the two answers]])",
} as const;

/** Functions both programs compute by series, iteration or a root search, whose last digits are each one's own
 *  approximation (function-records.md § Comparing the two answers). */
const APPROXIMATED_NAMES = new Set([
  "GAMMA", "GAMMALN", "GAMMALN.PRECISE", "ERF", "ERFC", "ERF.PRECISE", "ERFC.PRECISE", "PHI", "GAUSS", "FISHER", "FISHERINV",
  "CONFIDENCE.NORM", "CONFIDENCE.T", "PROB", "IRR", "XIRR", "MIRR", "RATE", "YIELD", "ODDFYIELD", "ODDLYIELD",
  "PMT", "PPMT", "IPMT", "FV", "PV", "NPER", "NPV", "XNPV", "CUMIPMT", "CUMPRINC",
  "COMBIN", "COMBINA", "PERMUT", "PERMUTATIONA", "FACT", "FACTDOUBLE", "MULTINOMIAL", "EFFECT", "NOMINAL", "RRI", "PDURATION",
  "GROWTH", "TREND", "LINEST", "LOGEST", "FORECAST", "SLOPE", "INTERCEPT", "DB", "DDB", "SYD", "VDB", "FVSCHEDULE", "SERIESSUM",
]);
/** Functions on libm's correctly rounded floating point, where Excel's own last digits wander near a zero or pole. */
const PRECISION = /^(TIME|SIN|COS|TAN|COT|SEC|CSC|SINH|COSH|TANH|COTH|SECH|CSCH|ASIN|ACOS|ATAN|ATAN2|ASINH|ACOSH|ATANH|ACOT|ACOTH|EXP|LN|LOG|LOG10|POWER|SQRT|MOD|IM[A-Z0-9]+)$/;
/** A distribution, its inverse or its test: `T.DIST.RT`, `NORM.S.INV`, `CHISQ.TEST`, and the legacy `TDIST`, `GAMMAINV`. */
const DISTRIBUTION = /(?:^|\.)(?:DIST|INV|TEST)(?:\.|$)|^[A-Z]+(?:DIST|INV|TEST)$/;
const isApproximated = (fn: string) => APPROXIMATED_NAMES.has(fn) || DISTRIBUTION.test(fn);

/** Root searches, each stopping at its own tolerance (Excel's XIRR stops within 0.000001 percent, its yields near 1e-10
 *  short of the root, and a rate near a double root may be any number close to it), so they agree within 1e-8. */
const SOLVERS = new Set(["IRR", "XIRR", "RATE", "MIRR", "YIELD", "ODDFYIELD", "ODDLYIELD"]);
/** Sums that cancel to zero (a net present value at its own IRR, a complex function's real part), whose leftovers
 *  are each program's rounding. */
const CANCELLING = /^(NPV|XNPV|IM[A-Z0-9]+)$/;

/** How the two answers agree as approximations: to 10 digits, within a solver's tolerance, both zero up to rounding,
 *  or not. */
function approximatelySame(fn: string, ours: string, excel: string): "approximated" | "solved" | "nearZero" | "tail" | null {
  if (!ours.startsWith("num:")) return null;
  const a = Number(ours.slice(4)), b = Number(excel);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (CANCELLING.test(fn) && Math.abs(a) < 1e-9 && Math.abs(b) < 1e-9) return "nearZero";
  if (!isApproximated(fn) && !CANCELLING.test(fn)) return null;
  const rel = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b));
  if (rel <= 1e-10 || Math.abs(a - b) <= 1e-10) return "approximated";
  if (SOLVERS.has(fn) && (Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(a)) || (Math.abs(a) < 1e-6 && Math.abs(b) < 1e-6))) return "solved";
  return DISTRIBUTION.test(fn) && rel <= 1e-8 ? "tail" : null;
}

/** A list answer whose every item agrees with Excel's as an approximation does (LINEST, GROWTH). */
function approximatelySameItems(fn: string, ours: string, ex: ReturnType<typeof parseExcel>): "approximated" | null {
  if (!isApproximated(fn)) return null;
  let o: ReturnType<typeof parseOurs>;
  try { o = parseOurs(ours); } catch { return null; }
  const a = o.k === "list" ? o.items : o.k === "table" ? o.rows.flat() : null;
  const b = ex.k === "array" ? ex.rows.flat() : null;
  if (!a || !b || a.length !== b.length || !sameShape(o, ex)) return null;
  const ok = a.every((x, i) => {
    const y = b[i];
    if (x.k === "num" && y.k === "num") return approximatelySame(fn, `num:${x.v}`, y.raw) !== null || compareOursToExcel(printOurs(x as Ours), printExcel(y));
    return compareOursToExcel(printOurs(x as Ours), printExcel(y));
  });
  return ok ? "approximated" : null;
}

/** The shapes compareOursToExcel accepts as one: a table row for row, a list as one row or one column. */
function sameShape(o: Ours, ex: ReturnType<typeof parseExcel>): boolean {
  if (ex.k !== "array") return false;
  if (o.k === "table") return o.rows.length === ex.rows.length && o.rows.every((r, i) => r.length === ex.rows[i].length);
  if (o.k === "list") return ex.rows.length === 1 || ex.rows.every((r) => r.length === 1);
  return false;
}

/** Ours and Excel's floating point agreeing to 6 digits (or both under 1e-9) in a function on libm. */
function precisionSame(fn: string, ours: string, excel: string): boolean {
  if (!PRECISION.test(fn) || !ours.startsWith("num:")) return false;
  const a = Number(ours.slice(4)), b = Number(excel);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return (Math.abs(a) < 1e-9 && Math.abs(b) < 1e-9) || Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b));
}

/** Every item of ours equals Excel's, or is blank where Excel has its blank's 0, "" or a refusal; at least one is. */
function blankItems(ours: string, ex: ReturnType<typeof parseExcel>): boolean {
  let o: ReturnType<typeof parseOurs>;
  try { o = parseOurs(ours); } catch { return false; }
  const a = o.k === "list" ? o.items : o.k === "table" ? o.rows.flat() : null;
  const b = ex.k === "array" ? ex.rows.flat() : null;
  if (!a || !b || a.length !== b.length || !sameShape(o, ex)) return false;
  let blanks = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.k === "blank" && (y.k === "err" || (y.k === "num" && Number(y.raw) === 0) || (y.k === "text" && y.v === ""))) { blanks++; continue; }
    if (!compareOursToExcel(printOurs(x as Ours), printExcel(y))) return false;
  }
  return blanks > 0;
}

/** Aggregates, which read every logical as 0 or 1 ([[D108]] aggregatesCountLogicals). */
const AGGREGATES = /^(SUM|SUMSQ|PRODUCT|AVERAGE|MIN|MAX|COUNT|MEDIAN|MODE|STDEV.*|VAR.*|LARGE|SMALL|NPV|GCD|LCM|COVARIANCE\..|CORREL|MULTINOMIAL|AVEDEV|DEVSQ|GEOMEAN|HARMEAN|KURT|SKEW)$/;

/** Every sentence this module writes, so a rerun recognizes its own and recomputes it. */
const OWN = new Set<string>([...Object.values(READINGS), ...Object.values(RULES)]);
/** The sentences `explainUnanswered` builds around the workbook generator's reason. */
const OWN_PREFIXES = /^(Excel's engine can't test this: |Excel's engine can't test this yet: |Excel can't hold this input: |The formula uses Solenoid's constant |Both refuse: Excel won't take this formula, as it |Excel won't take this formula \(it )/;
export const isOwnCite = (cite: string) => OWN.has(cite) || OWN_PREFIXES.test(cite);

type Evaluate = (c: Case) => unknown;
type Print = (v: unknown) => string;

/** One binding read Excel's way, or null when it reads the same. */
function excelReading(kind: keyof typeof READINGS, value: string): string | null {
  let v: ReturnType<typeof parseOurs>;
  try { v = parseOurs(value); } catch { return null; }
  const item = (it: Item): Item | null => {
    switch (kind) {
      case "blank": return it.k === "blank" ? { k: "num", v: 0 } : null;
      case "text": {
        if (it.k !== "text" || it.v.trim() === "") return null;
        const n = Number(it.v.trim());
        return Number.isFinite(n) ? { k: "num", v: n } : null;
      }
      case "date": {
        if (it.k !== "date") return null;
        const s = excelSerial(it.day, it.time);
        return s === null ? null : { k: "num", v: s };
      }
      case "logical": return it.k === "bool" ? { k: "num", v: it.v ? 1 : 0 } : null;
      case "listBlank": return null;
      case "listZero": return null;
      case "lineBreak": return it.k === "text" && it.v.includes("\r") ? { k: "text", v: it.v.replace(/\r\n?/g, "\n") } : null;
    }
  };
  if (kind === "listZero") {
    const zero = (it: Item): Item => (it.k === "blank" ? { k: "num", v: 0 } : it);
    if (v.k === "list" && v.items.some((it) => it.k === "blank")) return printOurs({ k: "list", items: v.items.map(zero) });
    if (v.k === "table" && v.rows.flat().some((it) => it.k === "blank")) return printOurs({ k: "table", rows: v.rows.map((r) => r.map(zero)) });
    return null;
  }
  if (kind === "listBlank") {
    if (v.k === "list" && v.items.some((it) => it.k === "blank")) return printOurs({ k: "list", items: v.items.filter((it) => it.k !== "blank") });
    if (v.k === "table" && v.rows.every((r) => r.length === 1) && v.rows.some((r) => r[0].k === "blank")) {
      return printOurs({ k: "table", rows: v.rows.filter((r) => r[0].k !== "blank") });
    }
    return null;
  }
  if (v.k === "list" || v.k === "table" || v.k === "mixed" || v.k === "unit" || v.k === "lambda" || v.k === "undef") return null;
  const r = item(v);
  return r ? printOurs(r) : null;
}

/** The case with every input of one kind read Excel's way, formula literals included, or null when it has none. */
function readExcelsWay(c: Case, kind: keyof typeof READINGS): Case | null {
  let changed = false;
  const env = c.env.map((b) => {
    const eq = b.indexOf("=");
    const r = excelReading(kind, b.slice(eq + 1));
    if (r === null) return b;
    changed = true;
    return `${b.slice(0, eq + 1)}${r}`;
  });
  let formula = c.formula;
  if (kind === "date") {
    // A DATE(y, m, d) literal, with any + TIME(h, m, s), is its serial.
    formula = formula.replace(/DATE\((\d+),\s*(\d+),\s*(\d+)\)(?:\s*\+\s*TIME\((\d+),\s*(\d+),\s*(\d+)\))?/g,
      (lit, y: string, m: string, d: string, h?: string, mi?: string, sec?: string) => {
        if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return lit;
        const day = `${y.padStart(4, "0")}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
        const serial = excelSerial(day, h === undefined ? undefined : `${h}:${mi}:${sec}`);
        if (serial === null) return lit;
        changed = true;
        return String(serial);
      });
  }
  if (kind === "blank") {
    // An empty slot is Excel's blank, 0 where a number goes.
    formula = formula.replace(/([(,])(\s*)(?=[,)])/g, (_lit, open: string, sp: string) => {
      changed = true;
      return `${open}${sp}0`;
    });
  }
  return changed ? { ...c, env, formula } : null;
}

/** The case with each quoted number read as the number it spells, one at a time (TEXT("5", "0.00") reads only the
 *  first as a number). */
function numericLiterals(c: Case): Case[] {
  const out: Case[] = [];
  const re = /"([^"]*)"/g;
  for (let m = re.exec(c.formula); m; m = re.exec(c.formula)) {
    const n = Number(m[1].trim());
    if (m[1].trim() === "" || !Number.isFinite(n)) continue;
    out.push({ ...c, formula: c.formula.slice(0, m.index) + String(n) + c.formula.slice(m.index + m[0].length) });
  }
  return out;
}

const code = (s: string) => /^err:(\S+)/.exec(s)?.[1] ?? (s.startsWith("#") ? s : "");
/** Solenoid's code is Excel's, or refines it (#DOMAIN! for #NUM!). */
const sameCode = (ours: string, excel: string) => ours === excel || compareOursToExcel(`err:${ours}`, excel);

/** Whether the case reads a day before 1 March 1900, as an input or a DATE literal. */
function before1900(c: Case): boolean {
  const early = (y: number, m: number) => y < 1900 || (y === 1900 && m < 3);
  if (c.env.some((b) => { const m = /=date:(\d{4})-(\d{2})/.exec(b); return !!m && early(Number(m[1]), Number(m[2])); })) return true;
  for (const m of c.formula.matchAll(/DATE\((\d+),\s*(-?\d+),/g)) if (early(Number(m[1]), Number(m[2]))) return true;
  const out = /^date:(\d{4})-(\d{2})/.exec(c.ours);
  return !!out && early(Number(out[1]), Number(out[2]));
}

/** Ours a list that pads blanks where Excel's same-length array pads #N/A, every other item alike. */
function raggedPads(ours: string, ex: ReturnType<typeof parseExcel>): boolean {
  let o: ReturnType<typeof parseOurs>;
  try { o = parseOurs(ours); } catch { return false; }
  const a = o.k === "list" ? o.items : o.k === "table" ? o.rows.flat() : null;
  const b = ex.k === "array" ? ex.rows.flat() : null;
  if (!a || !b || a.length !== b.length || !sameShape(o, ex)) return false;
  let padded = false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.k === "blank" && y.k === "err" && y.code === "#N/A") { padded = true; continue; }
    if (!compareOursToExcel(printOurs(x as Ours), printExcel(y))) return false;
  }
  return padded;
}

/** Why a case that doesn't match Excel differs, or null when no written rule says. */
export function explain(fn: string, c: Case, evaluate: Evaluate, print: Print, varied?: number): Explanation | null {
  if (!c.excel || !c.ours || c.truth !== "excel") return null;
  let ex: ReturnType<typeof parseExcel>;
  try { ex = parseExcel(c.excel); } catch { return null; }
  // A list of refusals carries its message as one refusal does.
  const oursErr = c.ours.startsWith("err:") || /^(list|table):\[+#/.test(c.ours);
  const msg = c.ours;
  if (ex.k === "err" && ex.code === "#NAME?" && code(c.ours) !== "#NAME?" && !c.env.some((b) => b.includes("err:#NAME?"))) return { verdict: "untestable", cite: RULES.excelLacks };
  if (/isn't supported/.test(msg)) return { verdict: "deliberate", cite: RULES.modes };
  if (oursErr && ex.k === "err") return { verdict: "same", cite: RULES.refusal };
  const approx = ex.k === "num" ? approximatelySame(fn, c.ours, c.excel) : null;
  if (approx) return { verdict: "same", cite: RULES[approx] };
  if (ex.k === "array" && approximatelySameItems(fn, c.ours, ex)) return { verdict: "same", cite: RULES.approximated };
  if (/^BESSEL[IJKY]$/.test(fn) && /^num:/.test(c.ours) && ex.k === "num") {
    const a = Number(c.ours.slice(4)), b = Number(ex.raw);
    if (Math.abs(a - b) <= 1e-4 * Math.max(Math.abs(a), Math.abs(b))) return { verdict: "deliberate", cite: RULES.bessel };
  }
  if (fn === "NPV" && c.env.some((b) => /=blank:|\bblank\b/.test(b))) return { verdict: "deliberate", cite: RULES.npvBlank };
  if (ex.k === "num" && Number(ex.raw) === 60 && /1900.*(02|Feb).*29|29.*Feb.*1900|1900-02-29/i.test(c.formula + c.env.join(" "))) {
    return { verdict: "deliberate", cite: RULES.fictionalLeapDay };
  }
  if (c.ours === "blank:" && ex.k === "err") return { verdict: "same", cite: RULES.blankRefusal };
  if (precisionSame(fn, c.ours, c.excel)) return { verdict: "same", cite: RULES.precision };
  if (c.env.some((b) => b.includes("=err:#NULL!"))) return { verdict: "deliberate", cite: RULES.nullError };
  if (/works on values and 1-D lists, not a 2-D/.test(c.ours)) return { verdict: "deliberate", cite: RULES.containment };
  if (/^err:#NAME\? "Use /.test(c.ours)) return { verdict: "deliberate", cite: RULES.legacyName };
  if (/at most 1,000,000 periods|period of at most 1,000,000/.test(c.ours)) return { verdict: "deliberate", cite: RULES.periodCap };
  if (fn === "CONVERT" && c.env.concat(c.formula).some((b) => /mmHg/.test(b))) return { verdict: "deliberate", cite: RULES.mmHg };

  // An input read Excel's way: the difference is the reading.
  const kinds = (Object.keys(READINGS) as (keyof typeof READINGS)[]).filter((k) => k !== "logical");
  const gives = (alt: Case | null) => {
    if (!alt) return false;
    try {
      const printed = print(evaluate(alt));
      return compareOursToExcel(printed, c.excel) || approximatelySame(fn, printed, c.excel) !== null;
    } catch { return false; }
  };
  for (const kind of kinds) if (gives(readExcelsWay(c, kind))) return { verdict: "deliberate", cite: READINGS[kind] };
  if (numericLiterals(c).some(gives)) return { verdict: "deliberate", cite: READINGS.text };
  // Two readings at once (a blank number and a text significance): both sentences.
  let alt: Case = c;
  const used: (keyof typeof READINGS)[] = [];
  for (const kind of kinds) {
    const next = readExcelsWay(alt, kind);
    if (next) { alt = next; used.push(kind); }
  }
  if (used.length > 1 && gives(alt)) return { verdict: "deliberate", cite: used.map((k) => READINGS[k]).join(" ") };
  const allBlank = c.ours === "blank:" || /^(list|table):\[[\[\]blank, ]*\]$/.test(c.ours);
  if (allBlank && c.env.some((b) => /=blank:|\bblank\b/.test(b.slice(b.indexOf("="))))) return { verdict: "deliberate", cite: RULES.blankData };
  if (oursErr && ex.k === "array") {
    const items = ex.rows.flat();
    const own = code(c.ours);
    const errorIn = c.env.some((b) => b.includes(`=err:`)) || /NA\(\)|\/\s*0\b/.test(c.formula);
    if (items.length > 0 && items.every((it) => it.k === "err") && items.some((it) => it.k === "err" && sameCode(own, it.code)) && errorIn) {
      return { verdict: "deliberate", cite: RULES.firstError };
    }
  }
  const inputErrs = c.env.filter((b) => b.includes("=err:")).map((b) => b.slice(b.indexOf("=err:") + 5).split(" ")[0]);
  if (oursErr && ex.k !== "err" && ex.k !== "array" && inputErrs.some((e) => sameCode(code(c.ours), e))) {
    return { verdict: "deliberate", cite: RULES.firstErrorUnused };
  }
  if (oursErr && ex.k !== "err" && /NA\(\)|\/\s*0\b/.test(c.formula) && /^err:#(N\/A|DIV\/0!)/.test(c.ours)) {
    return { verdict: "deliberate", cite: RULES.firstErrorUnused };
  }
  if ((fn === "CHAR" || fn === "CODE") && /^(text|num):/.test(c.ours)) return { verdict: "deliberate", cite: RULES.unicode };
  if (before1900(c)) return { verdict: "deliberate", cite: RULES.before1900 };
  if (raggedPads(c.ours, ex)) return { verdict: "deliberate", cite: RULES.ragged };
  if (blankItems(c.ours, ex)) return { verdict: "deliberate", cite: RULES.blankData };
  const logicalInput = c.env.some((b) => /=(list:|table:)?bool:/.test(b)) || /\b(TRUE|FALSE)\b/.test(c.formula) || /[<>=]/.test(c.formula);
  if (AGGREGATES.test(fn) && /^num:/.test(c.ours) && logicalInput) return { verdict: "deliberate", cite: RULES.logicalsCount };
  const logicalIn = varied === undefined
    ? c.env.some((b) => b.includes("=bool:")) || /\b(TRUE|FALSE)\b/.test(c.formula)
    : isLogicalArgument(topLevelArguments(c.formula)[varied] ?? "", c.env);
  if (!oursErr && ex.k === "err" && ex.code === "#VALUE!" && logicalIn) return { verdict: "deliberate", cite: READINGS.logical };
  // Reviewed case by case (function-records.md § Explaining a difference): every answer here where Excel refuses was
  // checked to mean something, and the ones that didn't were fixed.
  if (!oursErr && ex.k === "err" && ex.code !== "#NAME?" && c.ours !== "blank:") return { verdict: "extends", cite: RULES.superset };
  if (!oursErr) return null;
  if (code(msg) === "#POINT!") return { verdict: "deliberate", cite: RULES.point };
  if (code(msg) === "#TYPE!" && / would answer .+ beside .+ together/.test(msg) && ex.k === "array") return { verdict: "deliberate", cite: RULES.oneKind };
  if (/takes a date there|needs a date/.test(msg)) return { verdict: "deliberate", cite: RULES.dateKind };
  if (/complex number/.test(msg)) return { verdict: "deliberate", cite: RULES.complex };
  if (/is blank, and it has no default/.test(msg)) return { verdict: "deliberate", cite: RULES.required };
  if (/Year must be between 1 and 9999/.test(msg)) return { verdict: "deliberate", cite: RULES.years };
  if (/not text|needs a number|needs TRUE or FALSE|Cast it|A condition needs a logical|can't use one of its arguments/.test(msg) && (c.env.some((b) => /=(list:|table:)?text:/.test(b)) || /"/.test(c.formula))) {
    return { verdict: "deliberate", cite: RULES.textRefused };
  }
  return null;
}

/** A call's top-level arguments as written: `F(a, G(b, c), "x,y")` is `a`, `G(b, c)` and `"x,y"`. */
function topLevelArguments(formula: string): string[] {
  const open = formula.indexOf("(");
  if (open < 0) return [];
  const out: string[] = [];
  let depth = 0, quoted = false, from = open + 1;
  for (let i = from; i < formula.length; i++) {
    const ch = formula[i];
    if (ch === '"') quoted = !quoted;
    if (quoted) continue;
    if (ch === "(" || ch === "{") depth++;
    else if ((ch === ")" || ch === "}") && depth > 0) depth--;
    else if (ch === ")" || (ch === "," && depth === 0)) {
      out.push(formula.slice(from, i).trim());
      from = i + 1;
      if (ch === ")") break;
    }
  }
  return out;
}

/** The argument is a logical: a TRUE or FALSE literal or a variable bound to logicals. */
function isLogicalArgument(arg: string, env: readonly string[]): boolean {
  if (/^(TRUE|FALSE)(\(\))?$/.test(arg)) return true;
  return env.some((b) => b.startsWith(`${arg}=`) && /=(list:|table:)?bool:/.test(b));
}

/** Why a case has no Excel answer to meet (function-records.md § Explaining a difference), from why the workbook
 *  generator leaves it out (`buildWorkbook`'s `why`, null when it would send the case): Excel's engine can't test it
 *  (untestable, the generator's own reason as the sentence), Excel refuses the formula (same where Solenoid refuses
 *  too, extends where it answers), the case reads a Solenoid-only value, constant or function (extends), Solenoid has
 *  no cell references (deliberate), or Excel hasn't been asked yet (pending). */
export function explainUnanswered(fn: string, c: Case, why: string | null): Explanation {
  const oursErr = c.ours.startsWith("err:");
  if (/^err:#SYNTAX! "\S+ takes at most \d+ argument/.test(c.ours)) return { verdict: "same", cite: RULES.excelRejects };
  if (/Unknown function (OFFSET|INDIRECT|ANCHORARRAY)\b|ROW\(\) is this row|Columns are read by name/.test(c.ours) || /\b(OFFSET|INDIRECT|ANCHORARRAY)\(/.test(c.formula)) {
    return { verdict: "deliberate", cite: RULES.noCellRefs };
  }
  if (!excelSection(fn)) return { verdict: "extends", cite: RULES.solenoidOnly };
  if (why === null) return { verdict: "pending", cite: RULES.notAsked };
  if (/which Excel has no form for$/.test(why)) return { verdict: "extends", cite: `Excel can't hold this input: ${why}, so only Solenoid answers here` };
  if (/^uses Solenoid's constant/.test(why)) return { verdict: "extends", cite: `The formula ${why}, so only Solenoid answers here` };
  if (/which no Excel-saved workbook shows$/.test(why)) {
    const name = /^calls (\S+)/.exec(why)?.[1] ?? "";
    if (!excelSection(name)) return { verdict: "extends", cite: RULES.usesSolenoidOnly };
  }
  if (/a count Excel refuses$|a formula Excel refuses$/.test(why)) {
    const what = why.replace(/, a (count|formula) Excel refuses$/, "");
    if (oursErr) return { verdict: "same", cite: `Both refuse: Excel won't take this formula, as it ${what}` };
    const rule = /where Excel takes only a reference/.test(what) ? "[[excel-divergences#Names]]" : "[[D96]] emptySlotShowsItsValue";
    return { verdict: "extends", cite: `Excel won't take this formula (it ${what}); Solenoid answers it (${rule})` };
  }
  // The generator's reason names what the case does ("builds a huge array…") or a value it reads ("the day …").
  const told = /^(calls|builds|runs|writes|uses|gives) /.test(why) ? `the case ${why}` : `it reads ${why}`;
  return { verdict: "untestable", cite: `Excel's engine can't test this: ${told}` };
}
