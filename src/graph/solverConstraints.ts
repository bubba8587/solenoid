// [[B19]] spreadsheetHabits: the Solver's constraints as Excel's Solver writes them (frame-analysis-verbs.md § Solver).
// A saved limit reads as one finished line, `SUMPRODUCT(Wood, Amount) <= 300`, and is edited in a form like Excel's
// Add Constraint dialog: a measure of the options' Amount, a relation, a limit. A draft that isn't complete can't be saved.
import type { SolverLimit, SolverMeasure, SolverSign } from "./nodes/optimize";

/** The Solver's changing cells: the Plan's Amount column. */
export const CHANGING = "Amount";

/** What a constraint measures: the options' Amount, as an Excel formula over the Options table. */
export type Measure = "sum" | "sumproduct" | "each" | "eachcol" | "average" | "share" | "sharecol" | "used";

interface MeasureSpec { label: string; kind: SolverMeasure; column: boolean }
const MEASURES: Record<Measure, MeasureSpec> = {
  sum: { label: `SUM(${CHANGING})`, kind: "total", column: false },
  sumproduct: { label: `SUMPRODUCT(column, ${CHANGING})`, kind: "total", column: true },
  each: { label: `${CHANGING}, each option`, kind: "each", column: false },
  eachcol: { label: `column * ${CHANGING}, each option`, kind: "each", column: true },
  average: { label: `SUMPRODUCT(column, ${CHANGING}) / SUM(${CHANGING})`, kind: "average", column: true },
  share: { label: `Share of SUM(${CHANGING})`, kind: "share", column: false },
  sharecol: { label: `Share of SUMPRODUCT(column, ${CHANGING})`, kind: "share", column: true },
  used: { label: `COUNTIF(${CHANGING}, ">0")`, kind: "used", column: false },
};
export const MEASURE_OPTIONS = (Object.keys(MEASURES) as Measure[]).map((value) => ({ value, label: MEASURES[value].label }));
export const measureNeedsColumn = (r: Measure): boolean => MEASURES[r].column;

export function measureOf(l: SolverLimit): Measure {
  const col = !!l.of.trim();
  switch (l.measure ?? "total") {
    case "average": return "average";
    case "share": return col ? "sharecol" : "share";
    case "used": return "used";
    case "each": return col ? "eachcol" : "each";
    default: return col ? "sumproduct" : "sum";
  }
}

/** Excel's relations: `int` and `bin` hold each option's Amount only, as Excel's apply to changing cells. */
const RELATIONS: Record<SolverSign, string> = { le: "<=", eq: "=", ge: ">=", int: "int", bin: "bin", semi: "0 or >=" };
const AMOUNT_ONLY: ReadonlySet<SolverSign> = new Set(["int", "bin", "semi"]);
export const relationOptions = (r: Measure) =>
  (Object.keys(RELATIONS) as SolverSign[]).filter((s) => r === "each" || !AMOUNT_ONLY.has(s)).map((value) => ({ value, label: RELATIONS[value] }));
/** Whether a relation compares with a limit (not `int` or `bin`). */
export const relationTakesValue = (s: SolverSign): boolean => s !== "int" && s !== "bin";
/** A limit from a column: per group (For each) or per row. */
export const constraintFromColumnAllowed = (r: Measure, by: string | null): boolean => r === "each" || r === "eachcol" || by !== null;

const pct = (n: number) => `${Math.round(n * 1e6) / 1e4}%`;

/** The left side: `SUMPRODUCT(Wood, Amount)`, `Amount`, `COUNTIF(Amount, ">0")`. */
function constraintLeft(l: SolverLimit): string {
  const c = l.of.trim();
  switch (measureOf(l)) {
    case "sum": return `SUM(${CHANGING})`;
    case "sumproduct": return `SUMPRODUCT(${c}, ${CHANGING})`;
    case "each": return CHANGING;
    case "eachcol": return `${c} * ${CHANGING}`;
    case "average": return `SUMPRODUCT(${c}, ${CHANGING}) / SUM(${CHANGING})`;
    case "share": return `Share of SUM(${CHANGING})`;
    case "sharecol": return `Share of SUMPRODUCT(${c}, ${CHANGING})`;
    case "used": return `COUNTIF(${CHANGING}, ">0")`;
  }
}

/** The relation and its value: `<= 300`, `<= Capacity`, `= integer`, `= binary`, `= 0 or >= 50`, `<= 30%`. */
function constraintRule(l: SolverLimit): string {
  if (l.sign === "int") return "= integer";
  if (l.sign === "bin") return "= binary";
  const value = l.limitColumn?.trim() || (l.limit == null ? "?" : l.measure === "share" ? pct(l.limit) : String(l.limit));
  return l.sign === "semi" ? `= 0 or >= ${value}` : `${RELATIONS[l.sign]} ${value}`;
}

/** For each and Where: `for each Site`, `where Blend = Espresso`. */
function constraintScope(l: SolverLimit): string {
  const parts: string[] = [];
  if (l.by?.trim() && (l.measure ?? "total") !== "each") parts.push(`for each ${l.by.trim()}`);
  if (l.where?.trim()) parts.push(l.is?.trim() ? `where ${l.where.trim()} = ${l.is.trim()}` : `where ${l.where.trim()} is blank`);
  return parts.join(", ");
}

export function constraintText(l: SolverLimit): string {
  const scope = constraintScope(l);
  return `${constraintLeft(l)} ${constraintRule(l)}${scope ? `, ${scope}` : ""}`;
}

/** The Add Constraint form's fields. Text fields hold what is typed; `null` For each or Where is left out. */
export interface ConstraintDraft {
  measure: Measure;
  column: string;
  relation: SolverSign;
  valueFrom: "number" | "column";
  number: string;
  valueColumn: string;
  by: string | null;
  where: string | null;
  is: string;
}

export const newDraft = (): ConstraintDraft => ({
  measure: "sum", column: "", relation: "le", valueFrom: "number", number: "", valueColumn: "", by: null, where: null, is: "",
});

export function draftOf(l: SolverLimit): ConstraintDraft {
  const share = l.measure === "share";
  return {
    measure: measureOf(l),
    column: l.of.trim(),
    relation: l.sign,
    valueFrom: l.limitColumn?.trim() ? "column" : "number",
    number: l.limit == null ? "" : share ? String(Math.round(l.limit * 1e8) / 1e6) : String(l.limit),
    valueColumn: l.limitColumn?.trim() ?? "",
    by: l.by !== undefined && (l.measure ?? "total") !== "each" ? l.by : null,
    where: l.where ?? null,
    is: l.is ?? "",
  };
}

/** The typed number, commas allowed, a share's as a percent; null when it isn't one. */
function parsedNumber(d: ConstraintDraft): number | null {
  const t = d.number.replace(/,/g, "").replace(/%$/, "").trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return MEASURES[d.measure].kind === "share" ? n / 100 : n;
}

/** The saved limit a complete draft stands for; null while any field it needs is empty or isn't a number. */
export function limitOf(d: ConstraintDraft): SolverLimit | null {
  const spec = MEASURES[d.measure];
  if (spec.column && !d.column) return null;
  if (AMOUNT_ONLY.has(d.relation) && d.measure !== "each") return null;
  if (d.by !== null && !d.by) return null;
  if (d.where !== null && !d.where) return null;
  const fromColumn = d.valueFrom === "column" && constraintFromColumnAllowed(d.measure, d.by);
  let limit: number | null = null;
  let limitColumn: string | undefined;
  if (relationTakesValue(d.relation)) {
    if (fromColumn) {
      if (!d.valueColumn) return null;
      limitColumn = d.valueColumn;
    } else {
      limit = parsedNumber(d);
      if (limit === null) return null;
    }
  }
  if (spec.kind === "share" && d.where === null && d.by === null) return null;
  return {
    ...(spec.kind === "total" ? {} : { measure: spec.kind }),
    of: spec.column ? d.column : "",
    ...(d.by !== null && spec.kind !== "each" ? { by: d.by } : {}),
    ...(d.where !== null ? { where: d.where, is: d.is.trim() } : {}),
    sign: d.relation,
    limit,
    ...(limitColumn ? { limitColumn } : {}),
  };
}

/** What a draft still needs, for the form to say beside its disabled OK. */
export function draftMissing(d: ConstraintDraft): string | null {
  if (MEASURES[d.measure].column && !d.column) return "Choose the column";
  if (d.by !== null && !d.by) return "Choose the For each column";
  if (d.where !== null && !d.where) return "Choose the Where column";
  if (relationTakesValue(d.relation)) {
    if (d.valueFrom === "column" && constraintFromColumnAllowed(d.measure, d.by)) {
      if (!d.valueColumn) return "Choose the limit column";
    } else if (parsedNumber(d) === null) return "Type the limit";
  }
  if (MEASURES[d.measure].kind === "share" && d.where === null && d.by === null) return "A share needs Where or For each";
  return null;
}
