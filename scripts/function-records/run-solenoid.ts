// Runs Solenoid's Rust WASM core over function records to populate `ours`, compute verdicts, and write
// `fixtures/functions/index.json`:
//   node scripts/vite-run.mjs scripts/function-records/run-solenoid.ts [FN_OR_FAMILY]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadWasmEngineSync, wasmUrl } from "../../src/graph/engineWasm";
import { evaluateOnCore } from "../../src/graph/coreValues";
import { ExpressionNode } from "../../src/graph/nodes/expression";
import { isSolError, solError, type SolErrorCode } from "../../src/graph/errorValue";
import { isSolDate, solDate } from "../../src/graph/dateValue";
import { isCx, cx } from "../../src/graph/cxValue";
import { isLambdaValue } from "../../src/graph/lambdaValue";
import { isUnitCell, tagDim, type UnitCell } from "../../src/graph/unitValue";
import { fcUnitToUnit, formatDim, DIMENSIONLESS } from "../../src/graph/dimension";
import { checkOurs, parseOurs, printOurs, type Item, type Ours } from "./forms.ts";
import { computeVerdict, purposeOf, summarizeRecord, type RecordSummary } from "./compare.ts";
import { explain, explainUnanswered, isOwnCite, type Explanation } from "./explain.ts";
import { buildWorkbook, excelStorage } from "./workbook.ts";
import { familyFunctions, families } from "./families.ts";
import { readRecord, recordText, RECORDS, type Case, type Group } from "./records.ts";

const DAY_MS = 864e5;
const EPOCH_1899 = Date.UTC(1899, 11, 30) / DAY_MS;

/** Functions whose non-error outputs depend on wall-clock time or RNG (function-records.md § Getting Excel's answers). */
const VOLATILE_FNS = new Set(["TODAY", "NOW", "RAND", "RANDARRAY", "RANDBETWEEN", "UUID"]);

/** Convert a YYYY-MM-DD (+ optional HH:MM:SS.mmm) into Solenoid's proleptic Gregorian serial (day 0 = 30-Dec-1899). */
function solenoidSerial(day: string, time?: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(0);
  dt.setUTCFullYear(y, m - 1, d);
  dt.setUTCHours(0, 0, 0, 0);
  const serial = Math.round(dt.getTime() / DAY_MS) - EPOCH_1899;
  if (!time) return serial;
  const [h, mi, s] = time.split(":");
  return serial + (Number(h) * 3600e3 + Number(mi) * 60e3 + Number(s) * 1e3) / DAY_MS;
}

/** Convert a Solenoid serial back to `{ day, time? }` in UTC. */
function serialToDayTime(serial: number): { day: string; time?: string } {
  const whole = Math.floor(serial);
  const ms = Math.round((serial - whole) * DAY_MS);
  const carry = ms >= DAY_MS ? 1 : 0;
  const fracMs = carry ? 0 : ms;
  const d = new Date((whole + carry + EPOCH_1899) * DAY_MS);
  const yr = d.getUTCFullYear();
  const y = yr < 0 ? `-${String(-yr).padStart(4, "0")}` : String(yr).padStart(4, "0");
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  const day = `${y}-${mo}-${da}`;
  if (fracMs === 0) return { day };
  const hh = String(Math.floor(fracMs / 3600e3)).padStart(2, "0");
  const mm = String(Math.floor((fracMs % 3600e3) / 60e3)).padStart(2, "0");
  const ss = String(Math.floor((fracMs % 60e3) / 1e3)).padStart(2, "0");
  const mmm = String(fracMs % 1e3).padStart(3, "0");
  return { day, time: `${hh}:${mm}:${ss}.${mmm}` };
}

function itemToRuntime(it: Item): unknown {
  switch (it.k) {
    case "num": return it.v;
    case "text": return it.v;
    case "bool": return it.v;
    case "blank": return null;
    case "date": return solDate(solenoidSerial(it.day, it.time));
    case "cx": return cx(it.re, it.im);
    case "err": return solError((EXCEL_ONLY_ERRORS[it.code] ?? it.code) as SolErrorCode, it.msg ?? "");
  }
}

/** Excel's error codes Solenoid has no twin for, read as the app's workbook reader reads them (`xlsx.rs`
 *  `excel_error`): an input cell holding `#NUM!` reaches a formula as `#DOMAIN!`. */
const EXCEL_ONLY_ERRORS: Record<string, string> = { "#NUM!": "#DOMAIN!", "#NULL!": "#VALUE!" };

function oursToRuntime(v: Ours): unknown {
  switch (v.k) {
    case "list": return v.items.map(itemToRuntime);
    case "table": return v.rows.map((r) => r.map(itemToRuntime));
    case "mixed": return v.items.map(oursToRuntime);
    case "unit": {
      if (v.ratio) return { __unitCell: true, value: v.v, dim: DIMENSIONLESS, ratio: true } satisfies UnitCell;
      const u = fcUnitToUnit(v.as ?? v.dim) ?? fcUnitToUnit(v.dim);
      if (!u) throw new Error(`unknown unit dim=${v.dim} as=${v.as ?? ""}`);
      return tagDim(v.v, u.dim, v.as ?? v.dim);
    }
    case "undef": return undefined;
    case "lambda": throw new Error(`lambda env binding not supported: ${v.src}`);
    default: return itemToRuntime(v);
  }
}

function runtimeToItem(v: unknown): Item | null {
  if (v === null) return { k: "blank" };
  if (typeof v === "number") return { k: "num", v };
  if (typeof v === "string") return { k: "text", v };
  if (typeof v === "boolean") return { k: "bool", v };
  if (isSolDate(v)) return { k: "date", ...serialToDayTime(v.__date) };
  if (isCx(v)) return { k: "cx", re: v.re, im: v.im };
  if (isSolError(v)) return v.message ? { k: "err", code: v.code, msg: v.message } : { k: "err", code: v.code };
  return null;
}

function runtimeToOurs(v: unknown): Ours {
  if (v === undefined) return { k: "undef" };
  if (isUnitCell(v)) {
    if (v.ratio) return { k: "unit", v: v.value, dim: "", ratio: true };
    const dim = formatDim(v.dim);
    return v.display && v.display !== dim ? { k: "unit", v: v.value, dim, as: v.display } : { k: "unit", v: v.value, dim };
  }
  if (isLambdaValue(v)) return { k: "lambda", src: v.expr ?? "" };
  if (Array.isArray(v)) {
    if (v.length > 0 && Array.isArray(v[0])) {
      const rows: Item[][] = [];
      let allItems = true;
      for (const r of v) {
        if (!Array.isArray(r)) { allItems = false; break; }
        const row: Item[] = [];
        for (const c of r) {
          const it = runtimeToItem(c);
          if (!it) { allItems = false; break; }
          row.push(it);
        }
        if (!allItems) break;
        rows.push(row);
      }
      if (allItems) return { k: "table", rows };
      return { k: "mixed", items: v.map(runtimeToOurs) };
    }
    const items: Item[] = [];
    let allItems = true;
    for (const x of v) {
      const it = runtimeToItem(x);
      if (!it) { allItems = false; break; }
      items.push(it);
    }
    return allItems ? { k: "list", items } : { k: "mixed", items: v.map(runtimeToOurs) };
  }
  const it = runtimeToItem(v);
  if (it) return it;
  return { k: "err", code: "#VALUE!", msg: `unhandled value: ${typeof v}` };
}

/** Evaluate a single function-record case on Solenoid's real Rust WASM engine. */
export function evaluateCase(c: Case): unknown {
  const env: Record<string, unknown> = {};
  let hasUnit = false;
  for (const e of c.env) {
    const eq = e.indexOf("=");
    if (eq < 1) throw new Error(`malformed env binding: ${e}`);
    const name = e.slice(0, eq);
    const parsed = parseOurs(e.slice(eq + 1));
    if (parsed.k === "unit") hasUnit = true;
    env[name] = oursToRuntime(parsed);
  }
  try {
    if (hasUnit) {
      const node = new ExpressionNode({ expr: c.formula });
      const inputs: Record<string, unknown[]> = {};
      for (const [k, v] of Object.entries(env)) inputs[k] = [v];
      return node.data(inputs).result;
    }
    return evaluateOnCore(c.formula, env);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = (/^#[A-Z0-9/]+[!?A]/.exec(msg)?.[0] ?? "#VALUE!") as SolErrorCode;
    return solError(code, msg);
  }
}

let storage: Map<string, string> | undefined;
/** Why the workbook generator leaves a case out of Excel's workbooks, or null where it would send it. */
function whyLeftOut(fn: string, c: Case): string | null {
  storage ??= excelStorage(process.cwd());
  return buildWorkbook(new Map([[fn, [{ formula: c.formula, env: c.env }]]]), storage).left[0]?.why ?? null;
}

/** A case Excel has no answer for, explained by why it has none. */
function settleUnanswered(fn: string, c: Case): void {
  settle(c, explainUnanswered(fn, c, whyLeftOut(fn, c)));
}

/** An explanation onto its case: a difference on purpose takes the reason its rule gives. */
function settle(c: Case, why: Explanation): void {
  c.cite = why.cite;
  c.verdict = why.verdict === "deliberate" ? (purposeOf(why.cite) ?? "unexplained") : why.verdict;
}

/** Evaluate every case of one function record, updating `ours` and `verdict` in place. */
export function runFunctionRecord(fn: string, groups: Group[]): { evaluated: number; skippedVolatile: number } {
  const isVolatile = VOLATILE_FNS.has(fn.toUpperCase());
  let evaluated = 0;
  let skippedVolatile = 0;
  for (const g of groups) {
    for (const c of g.cases) {
      const raw = evaluateCase(c);
      // Volatile functions keep `ours` blank for non-deterministic non-error values unless the result is a deterministic boolean check.
      if (isVolatile && !isSolError(raw) && typeof raw !== "boolean") {
        c.ours = "";
        if (isOwnCite(c.cite)) c.cite = "";
        c.verdict = computeVerdict(c);
        if (!c.excel && !c.cite) settleUnanswered(fn, c);
        skippedVolatile++;
        continue;
      }
      const printed = printOurs(runtimeToOurs(raw));
      checkOurs(printed);
      c.ours = printed;
      if (isOwnCite(c.cite)) c.cite = "";
      c.verdict = computeVerdict(c);
      if (c.verdict === "same" && c.truth === "excel") c.cite = "";
      if (c.verdict === "pending" && !c.excel && !c.cite) settleUnanswered(fn, c);
      if (c.verdict === "unexplained") {
        const why = explain(fn, c, evaluateCase, (v) => printOurs(runtimeToOurs(v)), variedArgument(g.group));
        if (why) settle(c, why);
      }
      evaluated++;
    }
  }
  return { evaluated, skippedVolatile };
}

/** The zero-based argument a grid group varies (group "4. ignore_empty" is 3); examples vary none. */
function variedArgument(group: string): number | undefined {
  const m = /^(\d+)\. /.exec(group);
  return m ? Number(m[1]) - 1 : undefined;
}

/** Rebuild `fixtures/functions/index.json` across every record file on disk. */
export function writeRecordIndex(root: string): Record<string, RecordSummary> {
  const dir = join(root, RECORDS);
  const index: Record<string, RecordSummary> = {};
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith(".json") || file === "harvest.json" || file === "index.json") continue;
    const fn = file.slice(0, -".json".length);
    const summary = summarizeRecord(readRecord(root, fn) ?? []);
    if (summary.cases > 0) index[fn] = summary;
  }
  const lines = Object.entries(index).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  writeFileSync(join(dir, "index.json"), `{\n${lines.join(",\n")}\n}\n`);
  return index;
}

if (process.argv[1]?.endsWith("run-solenoid.ts")) {
  loadWasmEngineSync(readFileSync(wasmUrl));
  const root = process.cwd();
  const arg = process.argv[2];
  const allFamilies = new Set(families());
  let targets: string[];
  if (!arg) {
    targets = readdirSync(join(root, RECORDS))
      .filter((f) => f.endsWith(".json") && f !== "harvest.json" && f !== "index.json")
      .map((f) => f.slice(0, -".json".length))
      .sort();
  } else if (allFamilies.has(arg)) {
    targets = familyFunctions(arg);
  } else {
    targets = [arg.toUpperCase()];
  }

  let filesUpdated = 0;
  let totalCases = 0;
  let totalVolatile = 0;
  const verdicts: Record<string, number> = {};
  for (const fn of targets) {
    const groups = readRecord(root, fn);
    if (!groups || groups.length === 0) continue;
    const { evaluated, skippedVolatile } = runFunctionRecord(fn, groups);
    writeFileSync(join(root, RECORDS, `${fn}.json`), recordText(groups));
    filesUpdated++;
    totalCases += evaluated;
    totalVolatile += skippedVolatile;
    for (const g of groups) for (const c of g.cases) verdicts[c.verdict || "(blank)"] = (verdicts[c.verdict || "(blank)"] ?? 0) + 1;
  }
  const index = writeRecordIndex(root);
  console.log(`Updated ${filesUpdated} records (${totalCases} cases evaluated, ${totalVolatile} volatile skipped). Index has ${Object.keys(index).length} non-empty records.`);
  console.log("Verdicts:", verdicts);
}
