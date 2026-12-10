// The workbook a family's cases travel to Excel in (tree/specs/computation/function-records.md § Getting Excel's
// answers). Every formula is a live dynamic-array formula Excel recalculates on opening; every bound value sits in
// cells on the Values sheet the formula reads directly; a calibration sheet comes first.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readZip, writeZip } from "./zip.ts";
import { parseOurs, type Item, type Ours } from "./forms.ts";
import { keyOf } from "./records.ts";

// ─── How Excel stores each function's name ───────────────────────────────────────

/** Each function name's storage prefix, read off IronCalc's Excel-saved workbooks: the prefixed form wherever Excel
 *  ever wrote one, `""` for a name Excel stores bare. */
export function excelStorage(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!e.endsWith(".xlsx")) continue;
      const z = readZip(readFileSync(p));
      if (!/Excel/.test(z.get("docProps/app.xml")?.toString("utf8") ?? "")) continue;
      for (const [n, buf] of z) {
        if (!n.startsWith("xl/worksheets/sheet")) continue;
        for (const f of buf.toString("utf8").matchAll(/<f\b[^>]*>([\s\S]*?)<\/f>/g)) {
          for (const m of f[1].matchAll(/((?:_xlfn\.|_xlws\.)*)([A-Z][A-Z0-9.]*)\(/g)) {
            const prior = out.get(m[2]);
            if (prior === undefined || m[1].length > prior.length) out.set(m[2], m[1]);
          }
        }
      }
    }
  };
  walk(join(root, "fixtures/functions/sources/ironcalc"));
  for (const [name, pre] of Object.entries(STORED_BY_HAND)) if (!out.has(name)) out.set(name, pre.prefix);
  if (!out.has("PRICEDISC")) out.set("PRICEDISC", "");
  return out;
}

/** Names no IronCalc workbook shows, with how Excel stores them; each is proved by a calibration case. */
export const STORED_BY_HAND: Record<string, { prefix: string; calibration: { f: string; answer: string } }> = {
  CODE: { prefix: "", calibration: { f: 'CODE("A")', answer: "65" } },
  DOLLAR: { prefix: "", calibration: { f: "DOLLAR(1,2)", answer: '"$1.00"' } },
  FIXED: { prefix: "", calibration: { f: "FIXED(1,2)", answer: '"1.00"' } },
  GEOMEAN: { prefix: "", calibration: { f: "GEOMEAN(2,8)", answer: "4" } },
  MODE: { prefix: "", calibration: { f: "MODE(1,2,2)", answer: "2" } },
  RANK: { prefix: "", calibration: { f: "RANK(2,_vcal3)", answer: "2" } },
  VDB: { prefix: "", calibration: { f: "VDB(2400,300,10,0,1)", answer: "480" } },
  RANDARRAY: { prefix: "_xlfn.", calibration: { f: "ROWS(_xlfn.RANDARRAY(2,3))", answer: "2" } },
};

// ─── Values Excel can be given ───────────────────────────────────────────────────

const DAY_MS = 864e5;

/** A Solenoid day as Excel's serial, through Excel's calendar and its 29 February 1900; null before 1900. */
export function excelSerial(day: string, time?: string): number | null {
  const [y, m, d] = day.split("-").map(Number);
  const days = Date.UTC(y, m - 1, d) / DAY_MS;
  const jan1 = Date.UTC(1900, 0, 1) / DAY_MS;
  // Excel's serial 0 (shown as 0 January 1900) is the day before its first, 31 December 1899.
  if (days < jan1 - 1) return null;
  const serial = days < Date.UTC(1900, 2, 1) / DAY_MS ? days - jan1 + 1 : days - Date.UTC(1899, 11, 30) / DAY_MS;
  if (!time) return serial;
  const [h, mi, s] = time.split(":");
  return serial + (Number(h) * 3600e3 + Number(mi) * 60e3 + Number(s) * 1e3) / DAY_MS;
}

type CellValue = { t: "n"; v: string; date?: boolean } | { t: "s"; v: string } | { t: "b"; v: boolean } | { t: "e"; v: string } | { t: "blank" };

function cellOf(i: Item): CellValue | string {
  switch (i.k) {
    case "num":
      if (!Number.isFinite(i.v) || Object.is(i.v, -0)) return `the number ${i.v}, which Excel has no form for`;
      return { t: "n", v: String(i.v) };
    case "text": return { t: "s", v: i.v };
    case "bool": return { t: "b", v: i.v };
    case "err": return { t: "e", v: i.code };
    case "blank": return { t: "blank" };
    case "date": {
      const s = excelSerial(i.day, i.time);
      return s === null ? `the day ${i.day}, before Excel's calendar starts` : { t: "n", v: String(s), date: true };
    }
    case "cx": {
      if (![i.re, i.im].every(Number.isFinite)) return "a complex number with a non-finite part";
      const neg = i.im < 0 || Object.is(i.im, -0);
      return { t: "s", v: `${i.re}${neg ? "-" : "+"}${Math.abs(i.im)}i` };
    }
  }
}

/** A bound value as rows of cells, or why Excel can't be given it. */
export function cellsOf(v: Ours): CellValue[][] | string {
  const rows: Item[][] =
    v.k === "list" ? [v.items] : v.k === "table" ? v.rows : v.k === "unit" ? [] : v.k === "mixed" || v.k === "lambda" || v.k === "undef" ? [] : [[v as Item]];
  if (v.k === "unit") return "a value with a unit, which Excel has no form for";
  if (v.k === "mixed" || v.k === "lambda" || v.k === "undef") return `a ${v.k} value, which can't be bound in Excel`;
  if (rows.length === 0 || rows.every((r) => r.length === 0)) return "an empty list, which Excel has no form for";
  const out: CellValue[][] = [];
  for (const r of rows) {
    const row: CellValue[] = [];
    for (const i of r) {
      const c = cellOf(i);
      if (typeof c === "string") return c;
      row.push(c);
    }
    out.push(row);
  }
  return out;
}

// ─── Formulas as Excel stores them ───────────────────────────────────────────────

/** Each function's arguments Excel takes only as a reference, by index; "ifs" the first and every (range, criteria)
 *  pair's range after it, "pairs" every pair's range, "rest" every argument after the first. Excel refuses a formula
 *  that passes a value there (a constant, an array, a function's result), so it can't answer the case at all. */
const REFERENCE_ONLY: Record<string, number[] | "ifs" | "pairs" | "rest"> = {
  COUNTIF: [0], SUMIF: [0, 2], AVERAGEIF: [0, 2], COUNTBLANK: [0], OFFSET: [0], RANK: [1], "RANK.EQ": [1], "RANK.AVG": [1],
  COUNTIFS: "pairs", SUMIFS: "ifs", AVERAGEIFS: "ifs", MAXIFS: "ifs", MINIFS: "ifs", AREAS: [0], CELL: [1], SUBTOTAL: "rest",
  AGGREGATE: [2], FORMULATEXT: [0], ISFORMULA: [0],
};
/** What can stand where a reference must: a bound value's cells, a parameter, or a function that can answer one. */
const REFERENCE = /^\(*\s*(Values!\$|_xlpm\.|(_xlfn\.)?(OFFSET|INDEX|INDIRECT|CHOOSE|IF|IFS|SWITCH|XLOOKUP|LET|_xlfn\.LET)\()/;

/** The first function in an Excel formula given a value where it takes only a reference, or null. */
/** Each call in an Excel formula: its name and its arguments' text (none for `F()`). */
function* callsIn(f: string): Generator<{ name: string; args: string[] }> {
  for (const m of f.matchAll(/(?<![A-Za-z0-9_.])(?:_xlfn\.)?(?:_xlws\.)?([A-Z][A-Z0-9.]*)\(/g)) {
    const args: string[] = [];
    let depth = 0, start = m.index! + m[0].length;
    for (let j = start - 1; j < f.length; j++) {
      const c = f[j];
      if (c === '"') {
        j++;
        while (j < f.length) {
          if (f[j] === '"') {
            if (f[j + 1] === '"') { j += 2; continue; }
            break;
          }
          j++;
        }
        continue;
      }
      if (c === "(" || c === "{") depth++;
      else if (c === ")" || c === "}") { if (--depth === 0) { args.push(f.slice(start, j)); break; } }
      else if (c === "," && depth === 1) { args.push(f.slice(start, j)); start = j + 1; }
    }
    yield { name: m[1], args: args.length === 1 && args[0].trim() === "" ? [] : args };
  }
}

/** The first function in an Excel formula given a value where it takes only a reference, or null. */
export function valueForReference(f: string): string | null {
  for (const { name, args } of callsIn(f)) {
    const spec = REFERENCE_ONLY[name];
    if (!spec) continue;
    const at = spec === "ifs" ? args.map((_, i) => i).filter((i) => i === 0 || i % 2 === 1)
      : spec === "pairs" ? args.map((_, i) => i).filter((i) => i % 2 === 0)
      : spec === "rest" ? args.map((_, i) => i).slice(1) : spec;
    if (at.some((i) => i < args.length && args[i].trim() !== "" && !REFERENCE.test(args[i].trim()))) return name;
  }
  return null;
}

/** Excel's argument counts where the core's call table doesn't give them: its maximum where Excel takes more (an
 *  optional basis, INDEX's area), its minimum where Excel takes fewer than one. */
const EXCEL_MOST_ARGS: Record<string, number> = { ODDFPRICE: 9, ODDFYIELD: 9, ODDLPRICE: 8, ODDLYIELD: 8, PRICE: 7, YIELD: 7, INDEX: 4, LINEST: 4, LOGEST: 4 };
const EXCEL_FEWEST_ARGS: Record<string, number> = { TEXTJOIN: 3 };
let traits: Record<string, { needsArg?: boolean; maxArgs?: number }> | null = null;

/** The first call in an Excel formula with more arguments than Excel takes, or none where it takes some, such as
 *  `ROUND(2.6, 1, 3)` or `SIN()`: Excel refuses the formula on opening, and repairing it hung Excel (2026-12-10). */
export function wrongArgumentCount(f: string): string | null {
  traits ??= JSON.parse(readFileSync("crates/solenoid-core/data/call_traits.json", "utf8"));
  for (const { name, args } of callsIn(f)) {
    const t = traits![name];
    if (!t || name === "LET" || name === "LAMBDA") continue;
    const max = EXCEL_MOST_ARGS[name] ?? t.maxArgs;
    const min = EXCEL_FEWEST_ARGS[name] ?? (t.needsArg ? 1 : 0);
    if ((max !== undefined && args.length > max) || args.length < min) return `${name} with ${args.length} argument${args.length === 1 ? "" : "s"}`;
  }
  return null;
}

/** The largest number Excel reads in a formula: one past it, such as `1e400`, makes the whole formula unreadable. */
const EXCEL_MAX = 9.99999999999999e307;

/** A name Excel refuses for a LET or LAMBDA parameter because it reads as a cell (`A1`, `xy12`) or an R1C1
 *  reference (`r`, `c`, `R2C3`); the Excel copy adds an underscore, which changes nothing the formula means. */
const CELL_LIKE = /^([rc]|r\d*c\d*|r\d+|c\d+|[a-z]{1,3}\d{1,7})$/i;

/** A case's formula as Excel stores it: bound names renamed, functions prefixed, LET and LAMBDA names `_xlpm.`. */
export function excelFormula(formula: string, rename: ReadonlyMap<string, string>, storage: ReadonlyMap<string, string>): string {
  const params = new Set<string>();
  for (const m of formula.matchAll(/\b(LAMBDA|LET)\s*\(/gi)) {
    let depth = 0, start = m.index! + m[0].length;
    const own = new Set<string>(), let_ = m[1].toUpperCase() === "LET";
    let slot = 0;
    for (let j = start; j < formula.length; j++) {
      const c = formula[j];
      if (c === '"') {
        j++;
        while (j < formula.length) {
          if (formula[j] === '"') {
            if (formula[j + 1] === '"') { j += 2; continue; }
            break;
          }
          j++;
        }
        continue;
      }
      if (c === "(") depth++;
      else if (c === ")") { if (depth === 0) break; depth--; }
      else if (c === "," && depth === 0) { const p = formula.slice(start, j).trim(); if (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(p)) {
        if ((!let_ || slot % 2 === 0) && own.has(p.toUpperCase())) throw new Error(`names ${p} twice in one ${m[1].toUpperCase()}, a formula Excel refuses`);
        if (!let_ || slot % 2 === 0) own.add(p.toUpperCase());
        params.add(p);
      } start = j + 1; slot++; }
    }
  }
  let out = "";
  let call = false; // just wrote a function's name: Excel refuses a space before its "(", as in `SUM (1)`
  for (const m of formula.matchAll(/"(?:""|[^"])*"|[A-Za-z_λ][A-Za-z0-9_λ]*(?:\.[A-Za-z0-9_λ]+)*|[0-9.]+[eE][+-]?\d+|[\s\S]/g)) {
    const tok = m[0];
    if (/^[0-9.]+[eE]/.test(tok) && Number(tok) > EXCEL_MAX) throw new Error(`writes ${tok}, past the largest number Excel reads`);
    if (call && /^\s$/.test(tok)) continue;
    call = false;
    if (!/^[A-Za-z_λ]/.test(tok)) { out += tok; continue; }
    const after = formula.slice(m.index! + tok.length).trimStart();
    if (after.startsWith("(")) {
      const up = tok.toUpperCase();
      const pre = storage.get(up);
      if (pre === undefined) throw new Error(`calls ${up}, which no Excel-saved workbook shows`);
      out += pre + up;
      call = true;
    } else if (rename.has(tok)) out += rename.get(tok);
    else if (/^(TRUE|FALSE)$/i.test(tok)) out += tok.toUpperCase();
    else if (params.has(tok)) out += `_xlpm.${tok}${CELL_LIKE.test(tok) ? "_" : ""}`;
    else if (/^(e|pi|tau|phi)$/i.test(tok)) throw new Error(`uses Solenoid's constant ${tok}, which Excel doesn't have`);
    else throw new Error(`${formula}: the name ${tok} is neither bound nor a parameter`);
  }
  return out;
}

// ─── The workbook ────────────────────────────────────────────────────────────────

export interface RecordCase { formula: string; env: string[] }

/** The functions whose answer changes on every recalculation: their cases record a property, never Excel's value. */
const VOLATILE = /\b(TODAY|NOW|RAND|RANDARRAY|RANDBETWEEN)\s*\(/i;
/** The functions whose answer depends on where the case sits: in the workbook a bound value lives on the Values sheet,
 *  not where the case's source had it, so ROW(c_A2) reads 19231 rather than 2. INDIRECT and OFFSET also recalculate
 *  on every change and reached whole rows of other cases; the last workbook with them hung Excel (2026-12-10). */
const POSITIONAL = /\b(INDIRECT|OFFSET|ANCHORARRAY|CELL|INFO|FORMULATEXT|ISFORMULA|SHEETS?|ROW|COLUMN)\s*\(/i;
/** A case that sizes an array or a text past what Excel finishes in reasonable time: a size function with any number
 *  of 10,000 or more, or two whose product reaches 250,000, such as `MUNIT(100000)`, `MAKEARRAY(1E9, …)` or
 *  `MAKEARRAY(2000, 2000, …)` (one hung Excel on opening, 2026-12-10). It tests Solenoid's own limits. */
/** Functions Excel answers by stepping once per period, day, term or coupon: given a count of ten million or more,
 *  such as `VDB(1, 0, 1e300, 0, 1e300)` or WORKDAY over 1e15 days, Excel never finishes (one hung it, 2026-12-10). */
const LOOPS = /\b(VDB|DDB|DB|SYD|AMORDEGRC|AMORLINC|WORKDAY(?:\.INTL)?|NETWORKDAYS(?:\.INTL)?|BINOM\.[A-Z.]+|CRITBINOM|POISSON(?:\.DIST)?|HYPGEOM\.DIST|NEGBINOM\.DIST|BESSEL[IJKY]|COUP\w+|DURATION|MDURATION|ODD[FL]\w+|PRICE\w*|YIELD\w*|ACCRINTM?|SERIESSUM|FACTDOUBLE|MULTINOMIAL)\s*\(/i;
const SIZES = /\b(SEQUENCE|MUNIT|MAKEARRAY|EXPAND|REPT|RANDARRAY|ENCODEURL|WRAPROWS|WRAPCOLS|LINSPACE|TOCOL|TOROW)\s*\(/i;
/** The longest case sent: a cell holds at most 32,767 characters, and the case key names the case in one. */
const LONGEST = 2000;
function huge(c: RecordCase): boolean {
  const text = `${c.formula.replace(/"(?:""|[^"])*"/g, '""')} ${c.env.map((e) => (/=num:/.test(e) ? e.slice(e.indexOf("num:") + 4) : "")).join(" ")}`;
  const nums = [...text.matchAll(/(?<![A-Za-z_$\d.])\d+\.?\d*(?:[eE][+-]?\d+)?/g)].map((m) => Math.abs(Number(m[0]))).sort((a, b) => b - a);
  if (LOOPS.test(c.formula) && (nums[0] ?? 0) >= 10_000_000) return true;
  return SIZES.test(c.formula) && ((nums[0] ?? 0) >= 10_000 || (nums[0] ?? 0) * (nums[1] ?? 0) >= 250_000);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Text as a cell's XML: control characters and a literal `_xHHHH_` written as Excel escapes them. */
const escText = (s: string) => esc(s.replace(/_(x[0-9A-Fa-f]{4}_)/g, "_x005F_$1").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`));
const space = (s: string) => (/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : "");

const colName = (n: number) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

function cellXml(ref: string, c: CellValue): string {
  switch (c.t) {
    case "n": return `<c r="${ref}"${c.date ? ' s="1"' : ""}><v>${c.v}</v></c>`;
    case "s": return `<c r="${ref}" t="inlineStr"><is><t${space(c.v)}>${escText(c.v)}</t></is></c>`;
    case "b": return `<c r="${ref}" t="b"><v>${c.v ? 1 : 0}</v></c>`;
    case "e": return `<c r="${ref}" t="e"><v>${esc(c.v)}</v></c>`;
    case "blank": return "";
  }
}

/** A case's one formula: it runs the case once and spills its answer into one cell and its shape into the next. Its
 *  name is `res`: Excel refuses `r` and `c`, which read as R1C1 references. */
const ANSWER = (f: string) => `_xlfn.LET(_xlpm.res,${f},_xlfn.HSTACK(IF(ISERROR(ROWS(_xlpm.res)),_xlpm.res,IF(ROWS(_xlpm.res)*COLUMNS(_xlpm.res)=1,_xlpm.res,_xlfn.ARRAYTOTEXT(_xlpm.res,1))),IFERROR(ROWS(_xlpm.res)&"x"&COLUMNS(_xlpm.res),"1x1")))`;

/** The calibration sheet's cases: a formula as Excel stores it and what Excel's documented rules make it answer. */
export const CALIBRATION: ReadonlyArray<{ key: string; f: string; shape: string; answer: string }> = [
  { key: "a number", f: "1/4", shape: "1x1", answer: "0.25" },
  { key: "a text", f: '"a"&"b"', shape: "1x1", answer: '"ab"' },
  { key: "a logical", f: "1=1", shape: "1x1", answer: "TRUE" },
  { key: "an error", f: "NA()", shape: "1x1", answer: "#N/A" },
  { key: "a date", f: "DATE(2024,3,5)", shape: "1x1", answer: "45356" },
  { key: "a 1x3 array", f: "_xlfn.SEQUENCE(1,3)", shape: "1x3", answer: "{1,2,3}" },
  { key: "a 2x2 array", f: "_xlfn.SEQUENCE(2,2)", shape: "2x2", answer: "{1,2;3,4}" },
  { key: "a bound cell holding the text 5, which SUM skips", f: "SUM(_vcal1)", shape: "1x1", answer: "0" },
  { key: "LEFT over a bound row, a dynamic array", f: "LEFT(_vcal2,1)", shape: "1x2", answer: '{"a","c"}' },
  ...Object.entries(STORED_BY_HAND).map(([name, s]) => ({ key: `${name}, stored as written by hand`, f: s.calibration.f, shape: "1x1", answer: s.calibration.answer })),
];
const CALIBRATION_VALUES: ReadonlyArray<[string, CellValue[][]]> = [
  ["_vcal1", [[{ t: "s", v: "5" }]]],
  ["_vcal2", [[{ t: "s", v: "ab" }, { t: "s", v: "cd" }]]],
  ["_vcal3", [[{ t: "n", v: "1" }, { t: "n", v: "2" }, { t: "n", v: "3" }]]],
];

export interface Built { xlsx: Buffer; written: number; left: Array<{ fn: string; formula: string; why: string }> }

/** The workbook. `records` maps each function to its cases; `storage` is how Excel stores each name. */
export function buildWorkbook(records: ReadonlyMap<string, RecordCase[]>, storage: ReadonlyMap<string, string>): Built {
  // A case reads its values straight off the Values sheet: tens of thousands of defined names slowed Excel's opening.
  // The calibration's three keep their names, which the calibration formulas spell.
  const refs = new Map<string, string>(); // binding text → its cells on the Values sheet
  const valueRows: string[] = [];
  const defined: Array<[string, string]> = [];
  let vRow = 1;
  const refAt = (top: number, rows: CellValue[][]) => {
    const width = Math.max(...rows.map((r) => r.length));
    return rows.length === 1 && width === 1 ? `Values!$A$${top}` : `Values!$A$${top}:$${colName(width)}$${top + rows.length - 1}`;
  };
  const place = (rows: CellValue[][]) => {
    const top = vRow;
    rows.forEach((r, i) => valueRows.push(`<row r="${top + i}">${r.map((c, j) => cellXml(`${colName(j + 1)}${top + i}`, c)).join("")}</row>`));
    vRow += rows.length + 1;
    return refAt(top, rows);
  };
  for (const [n, rows] of CALIBRATION_VALUES) defined.push([n, place(rows)]);
  // A row: its labels, then the case's formula, which spills its answer and its shape into the two cells after them.
  const text = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t${space(v)}>${escText(v)}</t></is></c>`;
  const row = (r: number, labels: string[], f: string) => {
    const at = colName(labels.length + 1);
    return `<row r="${r}">${labels.map((l, i) => text(`${colName(i + 1)}${r}`, l)).join("")}` +
      `<c r="${at}${r}" cm="1"><f t="array" ref="${at}${r}:${colName(labels.length + 2)}${r}">${esc(ANSWER(f))}</f></c></row>`;
  };
  const header = (labels: string[]) => `<row r="1">${[...labels, "answer", "shape"].map((l, i) => text(`${colName(i + 1)}1`, l)).join("")}</row>`;
  const calibration = header(["case"]) + CALIBRATION.map((c, i) => row(i + 2, [c.key], c.f)).join("");
  // Every case on one sheet, a row each: hundreds of sheets, one per function, slowed Excel's opening.
  const rows: string[] = [header(["function", "case"])];
  const left: Built["left"] = [];
  let written = 0;
  for (const [fn, cases] of records) {
    for (const c of cases) {
      // Check every binding and the formula first; only a case that will be written places its values.
      const rename = new Map<string, string>();
      const fresh: Array<[string, CellValue[][]]> = [];
      let why: string | null = null;
      let next = vRow;
      for (const e of c.env) {
        const name = e.slice(0, e.indexOf("="));
        if (refs.has(e)) { rename.set(name, refs.get(e)!); continue; }
        const cells = cellsOf(parseOurs(e.slice(e.indexOf("=") + 1)));
        if (typeof cells === "string") { why = cells; break; }
        fresh.push([e, cells]);
        rename.set(name, refAt(next, cells));
        next += cells.length + 1;
      }
      let f = "";
      const volatile = VOLATILE.exec(c.formula.replace(/"(?:""|[^"])*"/g, '""'));
      if (!why && volatile) why = `calls ${volatile[1].toUpperCase()}, which answers differently on every recalculation`;
      const positional = POSITIONAL.exec(c.formula.replace(/"(?:""|[^"])*"/g, '""'));
      if (!why && positional) why = `calls ${positional[1].toUpperCase()}, whose answer depends on where the case sits`;
      if (!why && huge(c)) why = "builds a huge array or text, which Excel may never finish";
      if (!why && keyOf(c.formula, c.env).length > LONGEST) why = `runs past ${LONGEST} characters, too long to send`;
      if (!why) try { f = excelFormula(c.formula, rename, storage); } catch (err) { why = (err as Error).message; }
      const count = why ? null : wrongArgumentCount(f);
      if (count) why = `calls ${count}, a count Excel refuses`;
      const refused = why ? null : valueForReference(f);
      if (refused) why = `gives ${refused} a value where Excel takes only a reference, a formula Excel refuses`;
      if (why) { left.push({ fn, formula: c.formula, why }); continue; }
      for (const [e, cells] of fresh) refs.set(e, place(cells));
      rows.push(row(rows.length + 1, [fn, keyOf(c.formula, c.env)], f));
      written++;
    }
  }
  const sheets: Array<[string, string]> = [["Calibration", calibration], ["Values", valueRows.join("")], ["Cases", rows.join("")]];
  return { xlsx: pack(sheets, defined), written, left };
}

const METADATA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xlrd="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>';

function pack(sheets: Array<[string, string]>, defined: Array<[string, string]>): Buffer {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const files: Array<[string, string]> = [
    ["[Content_Types].xml", `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`],
    ["docProps/app.xml", `${head}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Solenoid function records</Application></Properties>`],
    ["xl/workbook.xml", `${head}<workbook ${ns}><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${defined.map(([n, r]) => `<definedName name="${n}">${r}</definedName>`).join("")}</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata" Target="metadata.xml"/></Relationships>`],
    ["xl/styles.xml", `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ["xl/metadata.xml", METADATA],
    ...sheets.map(([, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, `${head}<worksheet ${ns}><sheetData>${rows}</sheetData></worksheet>`] as [string, string]),
  ];
  return writeZip(files.map(([n, s]) => [n, Buffer.from(s, "utf8")] as const));
}
