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
  deliberate: number;
  bug: number;
  gap: number;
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
  if (s.excel === 0) {
    const extras: string[] = [];
    if (s.same > 0) extras.push(`${s.same} rule pass`);
    if (s.unexplained > 0) extras.push(`${s.unexplained} unexplained`);
    const detail = extras.length ? `${extras.join(", ")}; awaiting Excel` : "Solenoid computed; awaiting Excel";
    return `${s.cases} ${noun} (${detail})`;
  }
  const parts: string[] = [];
  if (s.same > 0) parts.push(`${s.same} same`);
  if (s.deliberate > 0) parts.push(`${s.deliberate} deliberate`);
  if (s.bug > 0) parts.push(`${s.bug} bug`);
  if (s.unexplained > 0) parts.push(`${s.unexplained} unexplained`);
  if (s.gap > 0) parts.push(`${s.gap} gap`);
  return parts.length ? `${s.cases} ${noun}: ${parts.join(", ")}` : `${s.cases} ${noun}`;
}

/** Build the display Cube for a function record: a row per case, a `group` column only where the record has more
 *  than one group, and non-empty `env` arrays as compressed Cube list cells (`[N× List]` chips). */
export function buildRecordCube(rows: readonly RawRecordRow[]): CubeValue {
  const grouped = rows.some((r) => r.group);
  return cubeFromColumns([
    ...(grouped ? [{ name: "group", type: "string" as const, cells: rows.map((r) => r.group ?? "") }] : []),
    { name: "formula", type: "string", cells: rows.map((r) => r.formula ?? "") },
    { name: "env", cells: rows.map((r) => listOrNull(r.env)) },
    { name: "ours", type: "string", cells: rows.map((r) => r.ours ?? "") },
    { name: "excel", type: "string", cells: rows.map((r) => r.excel ?? "") },
    { name: "verdict", type: "string", cells: rows.map((r) => r.verdict ?? "") },
    { name: "truth", type: "string", cells: rows.map((r) => r.truth ?? "") },
    { name: "expect", type: "string", cells: rows.map((r) => r.expect ?? "") },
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
