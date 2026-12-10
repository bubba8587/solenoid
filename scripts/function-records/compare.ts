// Comparison and verdict rules for function records (tree/specs/computation/function-records.md § Comparing the two answers, § Verdicts).
import { parseExcel, parseOurs, type Excel, type Item, type Ours } from "./forms.ts";
import { excelSerial } from "./workbook.ts";
import type { Case, Group } from "./records.ts";

/** Solenoid error refinements that match Excel's broader error codes (tree/specs/values/error-values.md). */
const EXCEL_ERR_EQUIV: Record<string, string> = {
  "#DOMAIN!": "#NUM!",
  "#CONV!": "#NUM!",
  "#OVERFLOW!": "#NUM!",
  "#SYNTAX!": "#VALUE!",
  "#TYPE!": "#VALUE!",
};

const LEAF_CITE = /\[\[(?:[A-E]\d+|[a-z][a-z-]*#[^\]]+)\]\]/;

/** Two finite numbers agree to 15 significant digits (matching Excel display precision): they round alike, or they
 *  differ by less than a unit in the 15th digit, so two answers either side of a rounding boundary still agree. */
export function sameNum15(a: number, b: number): boolean {
  if (Object.is(a, b)) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a === 0 && b === 0) return true;
  if (Number(a.toPrecision(15)) === Number(b.toPrecision(15))) return true;
  return Math.abs(a - b) < 1e-15 * Math.max(Math.abs(a), Math.abs(b));
}

/** Parse an Excel complex-number text string like "3+4i", "5", "-i", "1.5-2.25j" into real and imaginary parts. */
export function parseExcelComplex(s: string): { re: number; im: number } | null {
  const t = s.trim();
  if (!t) return null;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return { re: Number(t), im: 0 };
  if (!/[ij]$/.test(t)) return null;
  const body = t.slice(0, -1);
  if (body === "" || body === "+") return { re: 0, im: 1 };
  if (body === "-") return { re: 0, im: -1 };
  let split = -1;
  for (let i = body.length - 1; i > 0; i--) {
    if ((body[i] === "+" || body[i] === "-") && body[i - 1] !== "e" && body[i - 1] !== "E") { split = i; break; }
  }
  if (split < 0) {
    const im = Number(body);
    return Number.isFinite(im) ? { re: 0, im } : null;
  }
  const reStr = body.slice(0, split);
  const imStr = body.slice(split);
  const re = Number(reStr);
  const im = imStr === "+" ? 1 : imStr === "-" ? -1 : Number(imStr);
  return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null;
}

function sameErrorCode(oursCode: string, excelCode: string): boolean {
  return oursCode === excelCode || EXCEL_ERR_EQUIV[oursCode] === excelCode;
}

function itemMatchesExcel(ours: Item, ex: Excel): boolean {
  if (ex.k === "array") return false;
  switch (ours.k) {
    case "num": return ex.k === "num" && sameNum15(ours.v, Number(ex.raw));
    // The workbook's text comes back with Windows line breaks: CHAR(10) reads as "\r\n".
    case "text": return ex.k === "text" && ours.v === ex.v.replace(/\r\n/g, "\n");
    case "bool": return ex.k === "bool" && ours.v === ex.v;
    case "err": return ex.k === "err" && sameErrorCode(ours.code, ex.code);
    case "blank": return ex.k === "blank"; // A Solenoid blank never matches Excel's 0, only Excel's own blank.
    case "date": {
      if (ex.k !== "num") return false;
      const serial = excelSerial(ours.day, ours.time);
      if (serial === null) return false;
      // Match to the millisecond for times of day (1 ms ≈ 1.157e-8 days).
      return Math.abs(serial - Number(ex.raw)) <= 1e-7;
    }
    case "cx": {
      if (ex.k === "num") return sameNum15(ours.re, Number(ex.raw)) && sameNum15(ours.im, 0);
      if (ex.k !== "text") return false;
      const parsed = parseExcelComplex(ex.v);
      return parsed !== null && sameNum15(ours.re, parsed.re) && sameNum15(ours.im, parsed.im);
    }
  }
}

/** Compare Solenoid's recorded value against Excel's recorded constant notation. */
export function compareOursToExcel(oursText: string, excelText: string): boolean {
  let ours: Ours, ex: Excel;
  try { ours = parseOurs(oursText); ex = parseExcel(excelText); } catch { return false; }
  switch (ours.k) {
    case "mixed":
    case "undef":
    case "unit":
    case "lambda":
      return false;
    case "list": {
      if (ex.k !== "array") return ours.items.length === 1 && itemMatchesExcel(ours.items[0], ex);
      const isSingleRow = ex.rows.length === 1;
      const isSingleCol = ex.rows.length > 0 && ex.rows.every((r) => r.length === 1);
      if (!isSingleRow && !isSingleCol) return false;
      const flat = isSingleRow ? ex.rows[0] : ex.rows.map((r) => r[0]);
      return flat.length === ours.items.length && ours.items.every((it, i) => itemMatchesExcel(it, flat[i]));
    }
    case "table": {
      if (ex.k !== "array") return ours.rows.length === 1 && ours.rows[0].length === 1 && itemMatchesExcel(ours.rows[0][0], ex);
      return ex.rows.length === ours.rows.length
        && ours.rows.every((row, r) => row.length === ex.rows[r].length && row.every((it, c) => itemMatchesExcel(it, ex.rows[r][c])));
    }
    default:
      return itemMatchesExcel(ours, ex);
  }
}

function itemMatchesOurs(a: Item, b: Item): boolean {
  if (a.k !== b.k) return false;
  switch (a.k) {
    case "num": return sameNum15(a.v, (b as { k: "num"; v: number }).v);
    case "text": return a.v === (b as { k: "text"; v: string }).v;
    case "bool": return a.v === (b as { k: "bool"; v: boolean }).v;
    case "blank": return true;
    case "date": {
      const bd = b as { k: "date"; day: string; time?: string };
      return a.day === bd.day && (a.time ?? "") === (bd.time ?? "");
    }
    case "cx": {
      const bc = b as { k: "cx"; re: number; im: number };
      return sameNum15(a.re, bc.re) && sameNum15(a.im, bc.im);
    }
    case "err": return a.code === (b as { k: "err"; code: string }).code;
  }
}

/** Compare Solenoid's recorded value against an expected Solenoid value (`rule` or `reference` truth). */
export function compareOursToOurs(oursText: string, expectText: string): boolean {
  if (oursText === expectText) return true;
  let a: Ours, b: Ours;
  try { a = parseOurs(oursText); b = parseOurs(expectText); } catch { return false; }
  if (a.k !== b.k) return false;
  switch (a.k) {
    case "mixed":
    case "undef":
      return false;
    case "lambda": return a.src === (b as { k: "lambda"; src: string }).src;
    case "unit": {
      const bu = b as { k: "unit"; v: number; dim: string; as?: string; ratio?: boolean };
      return sameNum15(a.v, bu.v) && a.dim === bu.dim && (a.as ?? "") === (bu.as ?? "") && !!a.ratio === !!bu.ratio;
    }
    case "list": {
      const bl = b as { k: "list"; items: Item[] };
      return a.items.length === bl.items.length && a.items.every((it, i) => itemMatchesOurs(it, bl.items[i]));
    }
    case "table": {
      const bt = b as { k: "table"; rows: Item[][] };
      return a.rows.length === bt.rows.length
        && a.rows.every((row, r) => row.length === bt.rows[r].length && row.every((it, c) => itemMatchesOurs(it, bt.rows[r][c])));
    }
    default:
      return itemMatchesOurs(a, b as Item);
  }
}

/** Why Solenoid answers otherwise than Excel on purpose, read off the rule a case cites; a difference with none of
 *  these reasons is unexplained (function-records.md § Verdicts). */
export const PURPOSES = ["blank", "text", "date", "logical", "type", "error", "shape", "scope", "convention"] as const;
export type Purpose = (typeof PURPOSES)[number];

/** Each reason by the rules that give it, checked in order: a case's cite names the rule. */
const PURPOSE_OF: ReadonlyArray<[RegExp, Purpose]> = [
  [/^An error argument/, "error"],
  [/^\[\[(D86|C24|D125)\]\]/, "blank"],
  [/^\[\[(C10)\]\]|^\[\[excel-divergences#Text and number parsing\]\]/, "text"],
  [/^\[\[(E20|C137|C44)\]\]|^\[\[excel-divergences#Dates\]\]|^A day before 1 March 1900|^Excel counts a fictional 29 February/, "date"],
  [/^\[\[(C133|D108)\]\]/, "logical"],
  [/^\[\[(B17)\]\]|^\[\[value-semantics#The kinds\]\]/, "type"],
  [/^\[\[(D85)\]\]|^\[\[formula-language#(Broadcasting|Argument routing|The dispatch ladder)\]\]|^A ported function takes values and 1-D/, "shape"],
  [/^\[\[(B16|C50)\]\]|^\[\[excel-divergences#Names\]\]|^\[\[formula-language#Syntax and evaluation\]\]|^A count of periods past 1,000,000|^Solenoid has no #NULL!/, "scope"],
  [/^Solved:|^Floating point:|^BESSEL|^NPV reads a blank|^CONVERT's millimetre|^CHAR and CODE read full Unicode|^The workbook stores a line break|^\[\[excel-divergences#(Finance|Scalar math)\]\]|^\[\[shared-kernels#/, "convention"],
];

/** The reason a cited difference is on purpose, or null where the cite names none of them. */
export function purposeOf(cite: string): Purpose | null {
  return PURPOSE_OF.find(([re]) => re.test(cite))?.[1] ?? null;
}

/** same: Excel's answer, or both refuse. extends: Solenoid goes past Excel (Excel has no answer to give, or refuses
 *  where Solenoid's answer means something). A Purpose: Excel answers and Solenoid answers otherwise on purpose, for
 *  that reason. untestable: Excel's engine can't run the case. bug: wrong, citing its backlog line. pending: Excel
 *  hasn't been asked yet. unexplained: none of these. */
export type Verdict = "same" | "extends" | Purpose | "untestable" | "bug" | "pending" | "unexplained" | "";

/** Compute a case's verdict from its current fields per function-records.md § Verdicts. */
export function computeVerdict(c: Case): Verdict {
  if (!c.ours) return c.excel || c.expect ? "pending" : "";
  if (c.ours === "undef:") return "unexplained";
  // A mixed list is a finding (value-semantics § The kinds): flagged once its case cites the backlog line that takes it up.
  if (c.ours.startsWith("list:MIXED:")) return /\bbacklog\b/i.test(c.cite) ? "bug" : "unexplained";
  if (c.truth === "rule" || c.truth === "reference") {
    if (!c.expect) return "pending";
    if (compareOursToOurs(c.ours, c.expect)) return "same";
    return /\bbacklog\b/i.test(c.cite) ? "bug" : "unexplained";
  }
  if (c.excel) {
    if (compareOursToExcel(c.ours, c.excel)) return "same";
    if (LEAF_CITE.test(c.cite)) return purposeOf(c.cite) ?? "unexplained";
    if (/\bbacklog\b/i.test(c.cite)) return "bug";
    return "unexplained";
  }
  // Solenoid computed an answer and Excel has none yet; explain.ts says why (`explainUnanswered`).
  return "pending";
}

export interface RecordSummary {
  groups: number;
  cases: number;
  ours: number;
  excel: number;
  same: number;
  /** Cases Solenoid answers otherwise on purpose, all reasons together, and by reason. */
  different: number;
  purposes: Partial<Record<Purpose, number>>;
  bug: number;
  extends: number;
  untestable: number;
  pending: number;
  unexplained: number;
}

/** Summarize a function record's counts for fixtures/functions/index.json and Function Reference tooltips. */
export function summarizeRecord(groups: readonly Group[]): RecordSummary {
  const s: RecordSummary = { groups: groups.length, cases: 0, ours: 0, excel: 0, same: 0, different: 0, purposes: {}, bug: 0, extends: 0, untestable: 0, pending: 0, unexplained: 0 };
  for (const g of groups) {
    for (const c of g.cases) {
      s.cases++;
      if (c.ours) s.ours++;
      if (c.excel) s.excel++;
      if (c.verdict === "same") s.same++;
      else if ((PURPOSES as readonly string[]).includes(c.verdict)) {
        s.different++;
        s.purposes[c.verdict as Purpose] = (s.purposes[c.verdict as Purpose] ?? 0) + 1;
      }
      else if (c.verdict === "bug") s.bug++;
      else if (c.verdict === "extends") s.extends++;
      else if (c.verdict === "untestable") s.untestable++;
      else if (c.verdict === "pending") s.pending++;
      else if (c.verdict === "unexplained") s.unexplained++;
    }
  }
  return s;
}
