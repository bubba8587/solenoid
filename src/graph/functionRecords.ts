// [[A5]] excelParity, [[function-records]]
// A function's parity record opened read-only in the Cube popup. Individual records load lazily on click;
// `index.json` carries counts so empty placeholder files do not render broken clickable buttons.
import { cubeFromColumns, type CubeCell, type CubeValue } from "./frame";
import { cubePopup } from "./cubePopupStore";
import recordIndex from "../../fixtures/functions/index.json";

export interface FunctionRecordSummary {
  groups: number;
  cases: number;
  ours: number;
  excel: number;
  same: number;
  /** Cases Solenoid answers otherwise on purpose, all reasons together, and by reason ("text", "blank", …). */
  different: number;
  purposes: Record<string, number>;
  bug: number;
  extends: number;
  untestable: number;
  pending: number;
  unexplained: number;
}

/** One case of a record file, a row; `group` names its group where the record has more than one. */
export interface RawRecordRow {
  group?: string;
  formula: string;
  env?: string[] | string;
  excel?: string;
  ours?: string;
  expect?: string;
  truth?: string;
  verdict?: string;
  cite?: string;
}

const INDEX = recordIndex as Record<string, FunctionRecordSummary>;
const FILES = import.meta.glob<string>(
  ["../../fixtures/functions/*.json", "!../../fixtures/functions/harvest.json", "!../../fixtures/functions/index.json"],
  { query: "?raw", import: "default" },
);

const RECORDS = new Map<string, () => Promise<string>>();
for (const [path, load] of Object.entries(FILES)) {
  const name = path.slice(path.lastIndexOf("/") + 1, -".json".length);
  RECORDS.set(name, load);
}

/** Preserve non-empty lists as compressed Cube list cells (`[N× List]` chips) and turn empty lists into blank cells. */
const listOrNull = (v: string[] | string | undefined): CubeCell => {
  if (Array.isArray(v)) return v.length ? v : null;
  return v ? [v] : null;
};

/** True only when the function has a populated parity record (non-empty cases). */
export const hasFunctionRecord = (name: string): boolean => {
  const key = name.toUpperCase();
  return RECORDS.has(key) && (INDEX[key]?.cases ?? 0) > 0;
};

/** Summary counts for a function's parity record, or null when empty/missing. */
export const functionRecordSummary = (name: string): FunctionRecordSummary | null => {
  const s = INDEX[name.toUpperCase()];
  return s && s.cases > 0 ? s : null;
};

/** Tooltip summarizing a function's parity record status for the Excel Coverage panel. */
export function functionRecordTooltip(name: string): string {
  const s = functionRecordSummary(name);
  if (!s) return "No parity cases recorded yet";
  const noun = s.cases === 1 ? "case" : "cases";
  const parts: string[] = [];
  if (s.same > 0) parts.push(`${s.same} same`);
  if (s.extends > 0) parts.push(`${s.extends} beyond Excel`);
  // Each reason by its verdict's name, most cases first: "12 text, 9 blank".
  for (const [why, n] of Object.entries(s.purposes ?? {}).sort((a, b) => b[1] - a[1])) parts.push(`${n} ${why}`);
  if (s.bug > 0) parts.push(`${s.bug} bug`);
  if (s.unexplained > 0) parts.push(`${s.unexplained} unexplained`);
  if (s.untestable > 0) parts.push(`${s.untestable} Excel can't test`);
  if (s.pending > 0) parts.push(`${s.pending} not yet asked of Excel`);
  return parts.length ? `${s.cases} ${noun}: ${parts.join(", ")}` : `${s.cases} ${noun}`;
}

/** Build the display Cube for a function record: a row per case, a `group` column only where the record has more
 *  than one group, `truth` and `expect` only where a rule settles a case, and non-empty `env` arrays as compressed
 *  Cube list cells (`[N× List]` chips). */
export function buildRecordCube(rows: readonly RawRecordRow[]): CubeValue {
  const grouped = rows.some((r) => r.group);
  // A case settled by a written rule carries its truth and expected answer; where none is, Excel's answer is the truth.
  const ruled = rows.some((r) => r.expect || (r.truth && r.truth !== "excel"));
  return cubeFromColumns([
    ...(grouped ? [{ name: "group", type: "string" as const, cells: rows.map((r) => r.group ?? "") }] : []),
    { name: "formula", type: "string", cells: rows.map((r) => r.formula ?? "") },
    { name: "env", cells: rows.map((r) => listOrNull(r.env)) },
    { name: "ours", type: "string", cells: rows.map((r) => r.ours ?? "") },
    { name: "excel", type: "string", cells: rows.map((r) => r.excel ?? "") },
    { name: "verdict", type: "string", cells: rows.map((r) => r.verdict ?? "") },
    ...(ruled
      ? [
          { name: "truth", type: "string" as const, cells: rows.map((r) => r.truth ?? "") },
          { name: "expect", type: "string" as const, cells: rows.map((r) => r.expect ?? "") },
        ]
      : []),
    { name: "cite", type: "string", cells: rows.map((r) => r.cite ?? "") },
  ]);
}

export async function openFunctionRecord(name: string): Promise<void> {
  const key = name.toUpperCase();
  const load = RECORDS.get(key);
  if (!load) return;
  const rows = JSON.parse(await load()) as RawRecordRow[];
  if (!rows.length) return;
  cubePopup.open({ kind: "cube", label: key, cube: buildRecordCube(rows) });
}
