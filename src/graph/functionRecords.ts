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

export interface RawRecordCase {
  formula: string;
  env?: string[] | string;
  excel?: string;
  ours?: string;
  expect?: string;
  truth?: string;
  verdict?: string;
  cite?: string;
}

export interface RawRecordGroup {
  group: string;
  axis: string;
  cite?: string[] | string;
  cases: RawRecordCase[];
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

/** Build the display Cube for a function record: keeps non-empty `env` and group `cite` arrays as compressed Cube
 *  list cells (`[N× List]` chips) while rendering empty arrays as blank `—` and ordering columns for scanning. */
export function buildRecordCube(groups: readonly RawRecordGroup[]): { cube: CubeValue; caseCubes: CubeValue[] } {
  const caseCubes: CubeValue[] = groups.map((g) =>
    cubeFromColumns([
      { name: "formula", type: "string", cells: g.cases.map((c) => c.formula ?? "") },
      { name: "env", cells: g.cases.map((c) => listOrNull(c.env)) },
      { name: "ours", type: "string", cells: g.cases.map((c) => c.ours ?? "") },
      { name: "excel", type: "string", cells: g.cases.map((c) => c.excel ?? "") },
      { name: "verdict", type: "string", cells: g.cases.map((c) => c.verdict ?? "") },
      { name: "truth", type: "string", cells: g.cases.map((c) => c.truth ?? "") },
      { name: "expect", type: "string", cells: g.cases.map((c) => c.expect ?? "") },
      { name: "cite", type: "string", cells: g.cases.map((c) => c.cite ?? "") },
    ]),
  );
  const cube = cubeFromColumns([
    { name: "group", type: "string", cells: groups.map((g) => g.group) },
    { name: "axis", type: "string", cells: groups.map((g) => g.axis) },
    { name: "count", type: "number", cells: groups.map((g) => g.cases.length) },
    { name: "cases", cells: caseCubes },
    { name: "cite", cells: groups.map((g) => listOrNull(g.cite)) },
  ]);
  return { cube, caseCubes };
}

export async function openFunctionRecord(name: string): Promise<void> {
  const key = name.toUpperCase();
  const load = RECORDS.get(key);
  if (!load) return;
  const groups = JSON.parse(await load()) as RawRecordGroup[];
  if (!groups.length) return;
  const { cube, caseCubes } = buildRecordCube(groups);
  cubePopup.open({ kind: "cube", label: key, cube });
  // Single-group records (such as "Examples") open straight onto the cases Cube with the group Cube one breadcrumb up.
  if (groups.length === 1 && caseCubes[0]) {
    cubePopup.drill({ kind: "cube", label: groups[0].group, cube: caseCubes[0] }, { r: 0, c: 3 });
  }
}
