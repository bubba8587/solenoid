// Writes the workbooks for Excel: `node scripts/vite-run.mjs scripts/function-records/to-excel.ts`. They hold every
// function's cases Excel hasn't answered yet, a sheet per function, split into parts of at most PART cases so no one
// file stalls Excel, plus the few HEAVY cases that ask Excel to build a huge array or string in a file of their own
// that can be skipped. The author opens each fixtures/functions/excel/functions.to-excel.*.xlsx in Excel, lets it
// recalculate and saves it under the same name; from-excel.ts moves each to the next round, functions.xlsx then
// functions.2.xlsx and on, every one kept. A save not yet imported is moved there first, never written over.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { familyOf } from "./families.ts";
import { buildWorkbook, excelStorage, type RecordCase } from "./workbook.ts";
import { RECORDS } from "./records.ts";
import { adoptSaved, BOOK } from "./from-excel.ts";

/** The most cases one part holds: the whole set in one workbook never finished opening in Excel (author 2026-12-10). */
const PART = 13_000;
/** A case that sizes an array or a text with a number of five digits or more. */
const SIZES = /\b(SEQUENCE|MUNIT|MAKEARRAY|EXPAND|REPT|RANDARRAY|ENCODEURL|WRAPROWS|WRAPCOLS|LINSPACE|TOCOL|TOROW)\s*\(/i;
const heavy = (c: RecordCase) => SIZES.test(c.formula) && /(?<![\d.])\d{5,}/.test(`${c.formula} ${c.env.join(" ")}`);

const ROOT = process.cwd();
const storage = excelStorage(ROOT);
const out = join(ROOT, RECORDS, "excel");
mkdirSync(out, { recursive: true });
for (const p of adoptSaved(ROOT)) console.log(`kept Excel's save as ${p}; import it with from-excel.ts`);
// What's left under the handed-out names is an earlier generation Excel never saved.
for (const f of readdirSync(out)) if (new RegExp(`^${BOOK}\\.to-excel.*\\.xlsx$`, "i").test(f)) rmSync(join(out, f));

const family = familyOf();
const light: Array<[string, RecordCase]> = [];
const heavyCases = new Map<string, RecordCase[]>();
for (const fn of [...family.keys()].sort()) {
  const p = join(ROOT, RECORDS, `${fn}.json`);
  if (!existsSync(p)) continue;
  const groups = JSON.parse(readFileSync(p, "utf8")) as Array<{ cases: Array<RecordCase & { excel: string }> }>;
  for (const g of groups) for (const c of g.cases) {
    if (c.excel) continue;
    const rc = { formula: c.formula, env: c.env };
    if (heavy(rc)) heavyCases.set(fn, [...(heavyCases.get(fn) ?? []), rc]);
    else light.push([fn, rc]);
  }
}
const parts: Array<[string, Map<string, RecordCase[]>]> = [];
const size = Math.ceil(light.length / Math.ceil(light.length / PART));
for (let i = 0; i < light.length; i += size) {
  const m = new Map<string, RecordCase[]>();
  for (const [fn, c] of light.slice(i, i + size)) m.set(fn, [...(m.get(fn) ?? []), c]);
  parts.push([`part${parts.length + 1}`, m]);
}
if (heavyCases.size) parts.push(["heavy", heavyCases]);

const unknown = new Map<string, number>();
const byFamily = new Map<string, { asked: number; left: Map<string, number> }>();
const tally = (fn: string) => {
  const f = family.get(fn)!;
  if (!byFamily.has(f)) byFamily.set(f, { asked: 0, left: new Map() });
  return byFamily.get(f)!;
};
let total = 0, leftOut = 0;
for (const [name, records] of parts) {
  const { xlsx, written, left } = buildWorkbook(records, storage);
  const file = `${BOOK}.to-excel.${name}.xlsx`;
  if (written) writeFileSync(join(out, file), xlsx);
  console.log(`${file}: ${written} cases${name === "heavy" ? " that build a huge array or text; skip it if Excel stalls" : ""}`);
  total += written;
  leftOut += left.length;
  for (const [fn, cases] of records) tally(fn).asked += cases.length;
  for (const l of left) {
    const m = /^calls (\S+), which no Excel-saved workbook shows$/.exec(l.why);
    if (m) unknown.set(m[1], (unknown.get(m[1]) ?? 0) + 1);
    const w = m ? "calls a function no Excel-saved workbook shows" : l.why;
    const t = tally(l.fn);
    t.asked--;
    t.left.set(w, (t.left.get(w) ?? 0) + 1);
  }
}
for (const [f, t] of [...byFamily].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`${f}: ${t.asked} cases for Excel, ${[...t.left.values()].reduce((a, b) => a + b, 0)} left out`);
  for (const [w, n] of t.left) console.log(`  ${n} ${w}`);
}
console.log(`${total} cases for Excel in ${parts.length} workbooks, ${leftOut} left out`);
if (unknown.size) console.log(`functions no Excel-saved workbook shows: ${[...unknown.keys()].sort().join(" ")}`);
