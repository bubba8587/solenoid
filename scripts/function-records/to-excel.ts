// Writes the workbook for Excel: `node scripts/vite-run.mjs scripts/function-records/to-excel.ts`. It holds every
// function's cases Excel hasn't answered yet, a sheet per function; the author opens
// fixtures/functions/excel/functions.to-excel.xlsx in Excel, lets it recalculate and saves it under the same name;
// from-excel.ts moves it to functions.xlsx (a later round functions.2.xlsx, and on), every one kept. A save not yet
// imported is moved there first, never written over.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { familyOf } from "./families.ts";
import { buildWorkbook, excelStorage, type RecordCase } from "./workbook.ts";
import { RECORDS } from "./records.ts";
import { adoptSaved, BOOK } from "./from-excel.ts";

const ROOT = process.cwd();
const storage = excelStorage(ROOT);
const out = join(ROOT, RECORDS, "excel");
mkdirSync(out, { recursive: true });
for (const p of adoptSaved(ROOT)) console.log(`kept Excel's save as ${p}; import it with from-excel.ts`);
const family = familyOf();
const records = new Map<string, RecordCase[]>();
for (const fn of [...family.keys()].sort()) {
  const p = join(ROOT, RECORDS, `${fn}.json`);
  if (!existsSync(p)) continue;
  const groups = JSON.parse(readFileSync(p, "utf8")) as Array<{ cases: Array<RecordCase & { excel: string }> }>;
  records.set(fn, groups.flatMap((g) => g.cases.filter((c) => !c.excel).map((c) => ({ formula: c.formula, env: c.env }))));
}
const file = join(out, `${BOOK}.to-excel.xlsx`);
const { xlsx, written, left } = buildWorkbook(records, storage);
if (written) writeFileSync(file, xlsx);
else if (existsSync(file)) rmSync(file);
const unknown = new Map<string, number>();
const byFamily = new Map<string, { asked: number; left: Map<string, number> }>();
const tally = (fn: string) => {
  const f = family.get(fn)!;
  if (!byFamily.has(f)) byFamily.set(f, { asked: 0, left: new Map() });
  return byFamily.get(f)!;
};
for (const [fn, cases] of records) tally(fn).asked += cases.length;
for (const l of left) {
  const m = /^calls (\S+), which no Excel-saved workbook shows$/.exec(l.why);
  if (m) unknown.set(m[1], (unknown.get(m[1]) ?? 0) + 1);
  const w = m ? "calls a function no Excel-saved workbook shows" : l.why;
  const t = tally(l.fn);
  t.asked--;
  t.left.set(w, (t.left.get(w) ?? 0) + 1);
}
for (const [f, t] of [...byFamily].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`${f}: ${t.asked} cases for Excel, ${[...t.left.values()].reduce((a, b) => a + b, 0)} left out`);
  for (const [w, n] of t.left) console.log(`  ${n} ${w}`);
}
console.log(`${written} cases for Excel${written ? ` -> ${BOOK}.to-excel.xlsx` : ""}, ${left.length} left out`);
if (unknown.size) console.log(`functions no Excel-saved workbook shows: ${[...unknown.keys()].sort().join(" ")}`);
