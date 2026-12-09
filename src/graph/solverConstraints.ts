// [[B19]] spreadsheetHabits: the Solver's constraints as Excel's Solver writes them (frame-analysis-verbs.md § Solver).
// A saved constraint reads as one finished line over the Options table, `SUMPRODUCT(Wood, Units) <= 300`, named by
// the card's variable, and is edited in a form like Excel's Add Constraint dialog: a measure, what it's of, a relation
// and a limit. A draft that isn't complete can't be saved.
import type { SolverLimit, SolverMeasure, SolverSign } from "./nodes/optimize";

export const MEASURE_OPTIONS: { value: SolverMeasure; label: string }[] = [
  { value: "total", label: "Total" },
  { value: "each", label: "Each row" },
  { value: "average", label: "Weighted average" },
  { value: "share", label: "Share" },
  { value: "used", label: "Number used" },
];
/** Whether a measure has an Of column: Number used counts options, so it has none. */
export const measureHasOf = (m: SolverMeasure): boolean => m !== "used";
/** An average is of a column, weighted by the variable: its Of is required. */
export const measureNeedsOf = (m: SolverMeasure): boolean => m === "average";

const RELATIONS: Record<SolverSign, string> = { le: "<=", eq: "=", ge: ">=", lt: "<", gt: ">", ne: "<>", semi: "0 or >=" };
/** Whether `<`, `>` and `<>` hold exactly: a count does, a total or each option's measure when the variable is a whole
 *  number (the engine refuses a column that isn't). */
const strictExact = (m: SolverMeasure, wholeVar: boolean): boolean => m === "used" || (wholeVar && (m === "total" || m === "each"));
export function relationOptions(m: SolverMeasure, of: string, wholeVar: boolean) {
  const signs: SolverSign[] = ["le", "eq", "ge"];
  if (strictExact(m, wholeVar)) signs.push("lt", "gt", "ne");
  if (m === "each" && !of) signs.push("semi");
  return signs.map((value) => ({ value, label: RELATIONS[value] }));
}
/** A limit from a column: per group (For each) or per option. */
export const limitFromColumnAllowed = (m: SolverMeasure, by: string | null): boolean => m === "each" || by !== null;

const pct = (n: number) => `${Math.round(n * 1e6) / 1e4}%`;

/** The measure as Excel writes it: `SUMPRODUCT(Wood, Units)`, `Units`, `COUNTIF(Units, ">0")`. */
function constraintLeft(l: SolverLimit, v: string): string {
  const c = l.of.trim();
  switch (l.measure ?? "total") {
    case "total": return c ? `SUMPRODUCT(${c}, ${v})` : `SUM(${v})`;
    case "each": return c ? `${c} * ${v}` : v;
    case "average": return `SUMPRODUCT(${c}, ${v}) / SUM(${v})`;
    case "share": return c ? `Share of SUMPRODUCT(${c}, ${v})` : `Share of SUM(${v})`;
    case "used": return `COUNTIF(${v}, ">0")`;
  }
}

/** The relation and its limit: `<= 300`, `<= Capacity`, `= 0 or >= 50`, `<= 30%`. */
function constraintRule(l: SolverLimit): string {
  const value = l.limitColumn?.trim() || (l.limit == null ? "?" : l.measure === "share" ? pct(l.limit) : String(l.limit));
  return l.sign === "semi" ? `= 0 or >= ${value}` : `${RELATIONS[l.sign] ?? "?"} ${value}`;
}

/** For each and Where: `for each Site`, `where Blend = Espresso`. */
function constraintScope(l: SolverLimit): string {
  const parts: string[] = [];
  if (l.by?.trim() && (l.measure ?? "total") !== "each") parts.push(`for each ${l.by.trim()}`);
  if (l.where?.trim()) parts.push(`where ${l.where.trim()} = ${l.is?.trim() || "[blank]"}`);
  return parts.join(", ");
}

/** One constraint as one line, in the variable `v`'s name. */
export function constraintText(l: SolverLimit, v: string): string {
  const scope = constraintScope(l);
  return `${constraintLeft(l, v)} ${constraintRule(l)}${scope ? `, ${scope}` : ""}`;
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
}

export const newDraft = (): ConstraintDraft => ({
  measure: "total", of: "", relation: "le", valueFrom: "number", number: "", valueColumn: "", by: null, where: null, is: "",
});

export function draftOf(l: SolverLimit): ConstraintDraft {
  const measure = l.measure ?? "total";
  return {
    measure,
    of: measureHasOf(measure) ? l.of.trim() : "",
    relation: l.sign,
    valueFrom: l.limitColumn?.trim() ? "column" : "number",
    number: l.limit == null ? "" : measure === "share" ? String(Math.round(l.limit * 1e8) / 1e6) : String(l.limit),
    valueColumn: l.limitColumn?.trim() ?? "",
    by: l.by !== undefined && measure !== "each" ? l.by : null,
    where: l.where ?? null,
    is: l.is ?? "",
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

/** What a draft still needs, for the form to show beside its disabled Add or Save; null when it's complete. */
export function draftMissing(d: ConstraintDraft): string | null {
  if (measureNeedsOf(d.measure) && !d.of) return "No column";
  if (d.by !== null && !d.by) return "No For each column";
  if (d.where !== null && !d.where) return "No Where column";
  if (d.valueFrom === "column" && limitFromColumnAllowed(d.measure, d.by)) {
    if (!d.valueColumn) return "No limit column";
  } else if (parsedNumber(d) === null) return "No limit";
  if (d.measure === "share" && d.where === null && d.by === null) return "A share needs Where or For each";
  return null;
}

/** The saved constraint a complete draft stands for; null while it's incomplete. */
export function limitOf(d: ConstraintDraft): SolverLimit | null {
  if (draftMissing(d) !== null) return null;
  const fromColumn = d.valueFrom === "column" && limitFromColumnAllowed(d.measure, d.by);
  return {
    ...(d.measure === "total" ? {} : { measure: d.measure }),
    of: measureHasOf(d.measure) ? d.of : "",
    ...(d.by !== null && d.measure !== "each" ? { by: d.by } : {}),
    ...(d.where !== null ? { where: d.where, is: d.is.trim() } : {}),
    sign: d.relation,
    limit: fromColumn ? null : parsedNumber(d),
    ...(fromColumn ? { limitColumn: d.valueColumn } : {}),
  };
}
