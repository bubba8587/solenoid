// [[B19]] spreadsheetHabits: the Solver's constraints as Excel's Solver writes them (frame-analysis-verbs.md § Solver).
// A saved constraint reads as one finished line over the Options table, `SUMPRODUCT(Wood, Units) <= 300`, named by
// the card's variable, and is edited in a form like Excel's Add Constraint dialog: a measure, what it's of, a relation
// and a limit. A draft that isn't complete can't be saved.
import type { SolverLimit, SolverMeasure, SolverSign, SolverWhereOp } from "./nodes/optimize";

export const MEASURE_OPTIONS: { value: SolverMeasure; label: string }[] = [
  { value: "total", label: "Total" },
  { value: "each", label: "Each row" },
  { value: "average", label: "Weighted average" },
  { value: "share", label: "% of total" },
  { value: "used", label: "# rows chosen" },
  { value: "row", label: "Specific row" },
];
/** Whether a measure has an Of column: # rows chosen counts rows, so it has none. */
export const measureHasOf = (m: SolverMeasure): boolean => m !== "used" && m !== "row";
/** Whether a measure narrows by For each and Where: a Specific row is already one option. */
export const measureHasScope = (m: SolverMeasure): boolean => m !== "row";
/** A Specific row's name, its cells as the form keys them: `Site = S-123, Operator = OP-09`. */
export const rowText = (row: Record<string, string | number> | undefined | null): string =>
  row ? Object.entries(row).map(([k, v]) => `${k} = ${v}`).join(", ") : "";
/** An average is of a column, weighted by the variable: its Of is required. */
export const measureNeedsOf = (m: SolverMeasure): boolean => m === "average";

const RELATIONS: Record<SolverSign, string> = { le: "<=", eq: "=", ge: ">=", lt: "<", gt: ">", ne: "<>", semi: "0 or >=" };
/** Whether `<`, `>` and `<>` hold exactly: a count does, a total or each option's measure when the variable is a whole
 *  number (the engine refuses a column that isn't). */
const strictExact = (m: SolverMeasure, wholeVar: boolean): boolean => m === "used" || (wholeVar && (m === "total" || m === "each" || m === "row"));
export function relationOptions(m: SolverMeasure, of: string, wholeVar: boolean) {
  const signs: SolverSign[] = ["le", "eq", "ge"];
  if (strictExact(m, wholeVar)) signs.push("lt", "gt", "ne");
  if (m === "each" && !of) signs.push("semi");
  return signs.map((value) => ({ value, label: RELATIONS[value] }));
}
/** A limit from a column: per group (For each) or per option. */
export const limitFromColumnAllowed = (m: SolverMeasure, by: string | null): boolean => m === "each" || (m !== "row" && by !== null);

const pct = (n: number) => `${Math.round(n * 1e6) / 1e4}%`;

/** The measure as a formula writes it: `SUMPRODUCT(Wood, Units)`, `Units`, `COUNTIF(Units, ">0")`. A Boolean `v` sums as
 *  1 and 0 ([[D108]] aggregatesCountLogicals), but COUNTIF's `">0"` skips it, so it is counted where TRUE. */
function constraintLeft(l: SolverLimit, v: string, boolean: boolean): string {
  const raw = l.of.trim();
  const c = raw.toLowerCase() === v.trim().toLowerCase() ? "" : raw;
  const m = l.measure ?? "total";
  if (boolean && m === "used") return `COUNTIF(${v}, TRUE)`;
  switch (m) {
    case "total": return c ? `SUMPRODUCT(${c}, ${v})` : `SUM(${v})`;
    case "each": return c ? `${c} * ${v}` : v;
    case "average": return `WAVG(${c}, ${v})`;
    case "share": return c ? `% of total of SUMPRODUCT(${c}, ${v})` : `% of total of SUM(${v})`;
    case "used": return `COUNTIF(${v}, ">0")`;
    case "row": return `${v} for ${rowText(l.row) || "?"}`;
  }
}

/** The relation and its limit: `<= 300`, `<= Capacity`, `= 0 or >= 50`, `<= 30%`. */
function constraintRule(l: SolverLimit): string {
  const value = l.limitColumn?.trim() || (l.limit == null ? "?" : l.measure === "share" ? pct(l.limit) : String(l.limit));
  return l.sign === "semi" ? `= 0 or >= ${value}` : `${RELATIONS[l.sign] ?? "?"} ${value}`;
}

/** One constraint as one line, in the variable `v`'s name: what is measured, per For each, where Where, then what it
 *  must be: `% of total of SUM(Kg) per Blend, where Bean = Brazil must be <= 50%`. */
export function constraintText(l: SolverLimit, v: string, boolean = false): string {
  const per = l.by?.trim() && (l.measure ?? "total") !== "each" ? ` per ${l.by.trim()}` : "";
  const where = l.where?.trim() ? `${per ? "," : ""} where ${l.where.trim()} ${WHERE_OP_TEXT[l.isOp ?? "eq"]} ${String(l.is ?? "").trim() || "[blank]"}` : "";
  return `${constraintLeft(l, v, boolean)}${per}${where} must be ${constraintRule(l)}`;
}

const WHERE_OP_TEXT: Record<SolverWhereOp, string> = { eq: "=", neq: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" };

/** Where's relations: `=` and `<>` on any column; the orders on a column of numbers. */
export function whereOpOptions(numericColumn: boolean): { value: SolverWhereOp; label: string }[] {
  const ops: SolverWhereOp[] = numericColumn ? ["eq", "neq", "lt", "lte", "gt", "gte"] : ["eq", "neq"];
  return ops.map((value) => ({ value, label: WHERE_OP_TEXT[value] }));
}

/** The constraint form's fields. Text fields hold what is keyed; `null` For each or Where is left out; an empty Of
 *  measures the variable itself. */
export interface ConstraintDraft {
  measure: SolverMeasure;
  of: string;
  relation: SolverSign;
  valueFrom: "number" | "column";
  number: string;
  valueColumn: string;
  by: string | null;
  where: string | null;
  is: string;
  isOp: SolverWhereOp;
  /** Specific row: the conditions that name the option, a column and the value keyed for it each. */
  rowKeys: { column: string; value: string }[];
}

export const newDraft = (): ConstraintDraft => ({
  measure: "total", of: "", relation: "le", valueFrom: "number", number: "", valueColumn: "", by: null, where: null, is: "", isOp: "eq", rowKeys: [{ column: "", value: "" }],
});

export function draftOf(l: SolverLimit, variable?: string): ConstraintDraft {
  const measure = l.measure ?? "total";
  const rawOf = measureHasOf(measure) ? l.of.trim() : "";
  const of = variable && rawOf.toLowerCase() === variable.trim().toLowerCase() ? "" : rawOf;
  return {
    measure,
    of,
    relation: l.sign,
    valueFrom: l.limitColumn?.trim() ? "column" : "number",
    number: l.limit == null ? "" : measure === "share" ? String(Math.round(l.limit * 1e8) / 1e6) : String(l.limit),
    valueColumn: l.limitColumn?.trim() ?? "",
    by: l.by !== undefined && measure !== "each" ? l.by : null,
    where: l.where ?? null,
    is: l.is == null ? "" : String(l.is),
    isOp: l.isOp ?? "eq",
    rowKeys: measure === "row" && l.row && Object.keys(l.row).length ? Object.entries(l.row).map(([column, value]) => ({ column, value: String(value) })) : [{ column: "", value: "" }],
  };
}

/** The keyed number, commas allowed, a share's as a percent; null when it isn't one. */
function parsedNumber(d: ConstraintDraft): number | null {
  const t = d.number.replace(/,/g, "").replace(/%$/, "").trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return d.measure === "share" ? n / 100 : n;
}

/** Whether an Options column holds numbers, as the form knows its columns. */
export type NumericColumn = (name: string) => boolean;

/** Where's value as it's saved: a number for a column of numbers ("" matching a blank), else the text keyed. Undefined
 *  when the column holds numbers and the text isn't one, which could match no option. */
function whereValue(d: ConstraintDraft, numeric: NumericColumn): string | number | undefined {
  const t = d.is.trim();
  if (!d.where || !numeric(d.where) || t === "") return t;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

/** What a draft still needs, for the form to show beside its disabled Add or Save; null when it's complete. */
export function draftMissing(d: ConstraintDraft, numeric: NumericColumn = () => false): string | null {
  if (d.measure === "row") {
    if (d.rowKeys.length === 0) return "No row column";
    const seen = new Set<string>();
    for (const k of d.rowKeys) {
      if (!k.column) return "No row column";
      if (seen.has(k.column.toLowerCase())) return `${k.column} is named twice`;
      seen.add(k.column.toLowerCase());
      if (k.value.trim() === "") return `No value for ${k.column}`;
      if (numeric(k.column) && !Number.isFinite(Number(k.value.replace(/,/g, "")))) return `${k.column} holds numbers`;
    }
  }
  if (measureNeedsOf(d.measure) && !d.of) return "No column";
  if (d.by !== null && !d.by) return "No For each column";
  if (d.where !== null && !d.where) return "No Where column";
  if (d.where !== null && whereValue(d, numeric) === undefined) return `${d.where} holds numbers`;
  if (d.where !== null && d.isOp !== "eq" && d.isOp !== "neq") {
    if (!numeric(d.where)) return `${WHERE_OP_TEXT[d.isOp]} needs a column of numbers`;
    if (d.is.trim() === "") return "No Where value";
  }
  if (d.valueFrom === "column" && limitFromColumnAllowed(d.measure, d.by)) {
    if (!d.valueColumn) return "No bound column";
  } else if (parsedNumber(d) === null) return "No bound";
  if (d.measure === "share" && d.where === null && d.by === null) return "% of total needs Where or For each";
  return null;
}

/** A Specific row's conditions as saved: each column's value, a number on a column of numbers. */
function rowOf(d: ConstraintDraft, numeric: NumericColumn): Record<string, string | number> {
  return Object.fromEntries(d.rowKeys.map((k) => [k.column, numeric(k.column) ? Number(k.value.replace(/,/g, "")) : k.value.trim()]));
}

/** The saved constraint a complete draft stands for; null while it's incomplete. */
export function limitOf(d: ConstraintDraft, numeric: NumericColumn = () => false): SolverLimit | null {
  if (draftMissing(d, numeric) !== null) return null;
  const fromColumn = d.valueFrom === "column" && limitFromColumnAllowed(d.measure, d.by);
  return {
    ...(d.measure === "total" ? {} : { measure: d.measure }),
    of: measureHasOf(d.measure) ? d.of : "",
    ...(d.by !== null && d.measure !== "each" ? { by: d.by } : {}),
    ...(d.where !== null ? { where: d.where, is: whereValue(d, numeric), ...(d.isOp === "eq" ? {} : { isOp: d.isOp }) } : {}),
    sign: d.relation,
    limit: fromColumn ? null : parsedNumber(d),
    ...(fromColumn ? { limitColumn: d.valueColumn } : {}),
    ...(d.measure === "row" ? { row: rowOf(d, numeric) } : {}),
  };
}
