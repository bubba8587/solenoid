// Reads Excel's answers back: `node scripts/vite-run.mjs scripts/function-records/from-excel.ts`, after the author
// opened each fixtures/functions/excel/functions.to-excel.*.xlsx in Excel and saved it under the same name. The only code that writes an `excel` answer
// (tree/specs/computation/function-records.md § Getting Excel's answers); it changes nothing unless every check passes.
import { readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readZip } from "./zip.ts";
import { readBook, type Book, type Cell } from "./xlsx.ts";
import { checkExcel, parseExcel, printExcel, quote } from "./forms.ts";
import { CALIBRATION } from "./workbook.ts";
import { keyOf, readRecord, recordText, RECORDS, type Case } from "./records.ts";
import { computeVerdict } from "./compare.ts";
import { writeRecordIndex } from "./run-solenoid.ts";

/** The shape cell's dimensions. An error answer leaves it empty: the formula's whole value is that one error, so
 *  nothing spills beside it, and its shape is 1x1. */
function shapeOf(answer: Cell | undefined, shape: Cell | undefined): string {
  return shape?.v || (answer?.t === "e" ? "1x1" : "");
}

/** Excel's answer in its constant notation, from the answer cell and the shape cell beside it. */
export function excelAnswer(answer: Cell | undefined, shape: Cell | undefined): string {
  if (!answer || answer.v === undefined) throw new Error("an answer cell Excel left empty");
  const dims = shapeOf(answer, shape);
  if (!/^\d+x\d+$/.test(dims)) throw new Error(`a shape cell reading ${JSON.stringify(dims)}`);
  switch (answer.t) {
    case "b": return answer.v === "1" ? "TRUE" : "FALSE";
    case "e": return answer.v;
    case "s": case "str": case "inlineStr": {
      if (dims === "1x1") return quote(answer.v);
      const a = parseExcel(answer.v);
      if (a.k !== "array") throw new Error(`a ${dims} answer that isn't an array: ${answer.v}`);
      const [r, c] = dims.split("x").map(Number);
      if (a.rows.length !== r || a.rows.some((row) => row.length !== c)) throw new Error(`an array that isn't ${dims}: ${answer.v}`);
      return printExcel(a);
    }
    default: {
      if (dims !== "1x1") throw new Error(`a ${dims} answer stored as a number`);
      return answer.v;
    }
  }
}

function sheet(book: Book, name: string) {
  const s = book.sheets.find((x) => x.name === name);
  if (!s) throw new Error(`the workbook has no sheet ${name}`);
  return s;
}

/** The one workbook every function's cases go to Excel in, a sheet per function. */
export const BOOK = "functions";

/** The program that last saved a workbook, as its docProps/app.xml names it. */
function savedBy(buf: Buffer): string {
  return /<Application>([^<]*)<\/Application>/.exec(readZip(buf).get("docProps/app.xml")?.toString("utf8") ?? "")?.[1] ?? "";
}
const isExcelSave = (app: string) => /Excel/.test(app) && !/Solenoid/.test(app);

/** Every workbook the author saved, in order: functions.xlsx, then functions.2.xlsx and on. */
export function savedWorkbooks(root: string): string[] {
  const dir = join(root, RECORDS, "excel");
  const round = (f: string) => Number(/\.(\d+)\.xlsx$/i.exec(f)?.[1] ?? 1);
  return readdirSync(dir)
    .filter((f) => new RegExp(`^${BOOK}(\\.\\d+)?\\.xlsx$`, "i").test(f))
    .sort((a, b) => round(a) - round(b))
    .map((f) => join(dir, f));
}

/** Files the author saved in Excel under the name they were handed (functions.to-excel.part1.xlsx, or a browser's
 *  "functions.to-excel.part1 (1).xlsx"), moved to the next round, functions.xlsx then functions.2.xlsx and on, so nobody
 *  renames a file by hand. A file Excel never saved is left where it is. Returns the new paths. */
export function adoptSaved(root: string): string[] {
  const dir = join(root, RECORDS, "excel");
  const handed = readdirSync(dir).filter((f) => new RegExp(`^${BOOK}\\.to-excel.*\\.xlsx$`, "i").test(f)).sort();
  const moved: string[] = [];
  for (const f of handed) {
    const from = join(dir, f);
    if (!isExcelSave(savedBy(readFileSync(from)))) continue;
    const n = savedWorkbooks(root).length + 1;
    const to = join(dir, n === 1 ? `${BOOK}.xlsx` : `${BOOK}.${n}.xlsx`);
    renameSync(from, to);
    moved.push(to);
  }
  return moved;
}

/** One saved workbook's answers into the records; throws, changing nothing, on any check that fails. */
function importWorkbook(root: string, path: string): { written: number; unchanged: number; refused: string[] } {
  const buf = readFileSync(path);
  const app = savedBy(buf);
  if (!isExcelSave(app)) throw new Error(`${path}: last saved by ${JSON.stringify(app || "nothing that says")}, not Excel`);
  const book = readBook(buf);
  const cal = sheet(book, "Calibration");
  CALIBRATION.forEach((c, i) => {
    const got = excelAnswer(cal.cells.get(`B${i + 2}`), cal.cells.get(`C${i + 2}`));
    const shape = shapeOf(cal.cells.get(`B${i + 2}`), cal.cells.get(`C${i + 2}`));
    if (got !== c.answer || shape !== c.shape) throw new Error(`${path}: calibration: ${c.key} reads ${got} (${shape}), expected ${c.answer} (${c.shape}); nothing imported`);
  });
  const cases = sheet(book, "Cases");
  const records = new Map<string, { record: NonNullable<ReturnType<typeof readRecord>>; byKey: Map<string, Case> }>();
  let written = 0, unchanged = 0;
  const refused: string[] = [];
  for (let r = 2; cases.cells.has(`A${r}`); r++) {
    const fn = cases.cells.get(`A${r}`)!.v!;
    if (!records.has(fn)) {
      const record = readRecord(root, fn);
      if (!record) throw new Error(`${fn} has no record`);
      records.set(fn, { record, byKey: new Map(record.flatMap((g) => g.cases).map((c) => [keyOf(c.formula, c.env), c])) });
    }
    const key = cases.cells.get(`B${r}`)?.v ?? "";
    const c = records.get(fn)!.byKey.get(key);
    if (!c) throw new Error(`${path}: row ${r}: a ${fn} case the record no longer has (${key})`);
    // A formula Excel couldn't read is gone after its repair on opening: that case has no answer, the rest do.
    if (cases.cells.get(`C${r}`)?.f === undefined) { refused.push(`${fn} ${c.formula}`); continue; }
    const ans = excelAnswer(cases.cells.get(`C${r}`), cases.cells.get(`D${r}`));
    checkExcel(ans);
    if (c.excel === ans) {
      c.verdict = computeVerdict(c);
      unchanged++;
      continue;
    }
    if (c.excel) throw new Error(`${path}: row ${r}: ${fn}: Excel answered ${ans}, where an earlier round answered ${c.excel}`);
    c.excel = ans;
    if (!c.truth) c.truth = "excel";
    c.verdict = computeVerdict(c);
    written++;
  }
  const updates = [...records].map(([fn, { record }]) => [fn, record] as const);
  for (const [fn, record] of updates) writeFileSync(join(root, RECORDS, `${fn}.json`), recordText(record));
  writeRecordIndex(root);
  return { written, unchanged, refused };
}

export function importAll(root: string): { written: number; unchanged: number; refused: string[] } {
  adoptSaved(root);
  const files = savedWorkbooks(root);
  if (!files.length) throw new Error(`no Excel-saved ${BOOK}.xlsx or ${BOOK}.to-excel.*.xlsx in ${RECORDS}/excel`);
  let written = 0, unchanged = 0;
  const refused: string[] = [];
  for (const f of files) { const r = importWorkbook(root, f); written += r.written; unchanged += r.unchanged; refused.push(...r.refused); }
  return { written, unchanged, refused };
}

if (process.argv[1]?.endsWith("from-excel.ts")) {
  const { written, unchanged, refused } = importAll(process.cwd());
  console.log(`${written} Excel answers written, ${unchanged} unchanged`);
  if (refused.length) console.log(`${refused.length} formulas Excel refused on opening, left unanswered:\n  ${refused.join("\n  ")}`);
}
