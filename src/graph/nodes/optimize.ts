// [[A1]] visualGraphCalculator: the optimization cards beside Greedy Queue and Local Search
// (tree/specs/computation/frame-analysis-verbs.md § Solver).
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { frameIn, frameOut, strIn, strListIn, numIn, numOut, lambdaIn } from "./shared";
import type { FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { FrameHint } from "../frameHint";
import type { Shape } from "../frameShape";
import type { FrameShapeContext } from "./frameShapeHook";
import type { ColumnPickerSpec } from "./columnPickerHook";

/** Whether the Solver makes the goal as large or as small as the constraints allow. */
export type SolverGoal = "max" | "min";
export const SOLVER_GOAL_OPTIONS: { value: SolverGoal; label: string }[] = [
  { value: "max", label: "Maximize" },
  { value: "min", label: "Minimize" },
];

/** The variable's type: any number, an integer, or a Boolean (an integer from 0 to 1, written TRUE or FALSE). */
export type SolverVarType = "number" | "integer" | "boolean";
export const SOLVER_VAR_TYPE_OPTIONS: { value: SolverVarType; label: string }[] = [
  { value: "number", label: "Number" },
  { value: "integer", label: "Integer" },
  { value: "boolean", label: "Boolean" },
];
/** The variable column's name when By changing's Column is empty (the engine's Fallback). */
export const SOLVER_VARIABLE = "Amount";

const added = (shape: Shape, cols: { name: string; type: "number" | "logical" }[]): Shape => {
  const taken = new Set(cols.map((c) => c.name.toLowerCase()));
  return { ...shape, columns: [...shape.columns.filter((c) => !taken.has(c.name.trim().toLowerCase())), ...cols] };
};

/** What a Solver constraint measures: the variable's total (or a column's, weighted by it), a column's average weighted
 *  by it, the counted options' share, how many options use it, or each option's on its own. */
export type SolverMeasure = "total" | "average" | "share" | "used" | "each" | "row";

/** A Solver constraint: a measure of an Options column (blank: of the variable), optionally where a column is a value
 *  and once for each value of `by`, against `limit` or the group's `limitColumn`. A share's limit is a fraction.
 *  Constraints on each option's own variable are its bounds. */
export interface SolverLimit {
  measure?: SolverMeasure;
  of: string;
  by?: string;
  where?: string;
  /** Where's value: a number on a column of numbers, else text. */
  is?: string | number;
  /** How Where's column is held to its value: `=` when absent (the SUMIFS card's names). */
  isOp?: SolverWhereOp;
  sign: SolverSign;
  limit: number | null;
  limitColumn?: string;
  /** Specific row: the option named by its cells, column = value, every one matched (a number column's as a number), so
   *  the rule survives a sort or new rows. */
  row?: Record<string, string | number>;
}
/** Where's relation, by the SUMIFS card's names: `=` (`eq`), `<>`, and on a column of numbers `<`, `<=`, `>`, `>=`. */
export type SolverWhereOp = "eq" | "neq" | "lt" | "lte" | "gt" | "gte";
/** `<=`, `>=`, `=`; `<`, `>` and `<>` on a whole-number measure only; and on each option's own variable only, 0 or at
 *  least a number (`semi`). */
export type SolverSign = "le" | "ge" | "eq" | "lt" | "gt" | "ne" | "semi";

export class SolverNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    options: "One row per option.",
    variable: "The column the Solver fills, one value per option. Excel: By Changing Variable Cells.",
    objective: "The goal is SUMPRODUCT of this column and the changing column.",
    goalFormula: "A LAMBDA of each option's columns, the changing one included, each by name, summed over the options. It can also read total_<column> for a nonlinear goal.",
    balance: "Balances the goal across this column's groups: Minimize lowers the highest group's goal; Maximize raises the lowest.",
    plan: "Options with the changing column filled in.",
    best: "The goal's best value.",
    limits: "Each constraint's Value, Slack and Shadow Price; a Specific row rule's Cost of Rule, the goal it gives up, solved again without it.",
  };
  static frameHints: Record<string, FrameHint> = {
    options: { columns: [
      { name: "Product", type: "string", cells: ["Chair", "Table", "Desk"] },
      { name: "Profit", type: "number", cells: [45, 80, 110] },
      { name: "Wood", type: "number", cells: [2, 5, 6] },
    ] },
  };

  label: string;
  goal: SolverGoal = "max";
  varType: SolverVarType = "number";
  limitList: SolverLimit[] = [];
  stringLiterals: Record<string, string> = { variable: "", objective: "" };
  cachedResult: FrameValue | SolError | null = null;
  cachedBest: number | SolError | null = null;
  cachedLimits: FrameValue | SolError | null = null;
  cachedStatus: string | null = null;
  /** The options, the inputs or the settings changed since the plan was solved: it solves again on Recalculate. */
  cachedStale = false;
  width = 260; height = 260;

  constructor(init?: { label?: string; goal?: SolverGoal; varType?: SolverVarType; limitList?: SolverLimit[] }) {
    super("Solver");
    this.label = init?.label ?? "Solver";
    if (init?.goal === "min") this.goal = "min";
    if (init?.varType === "integer" || init?.varType === "boolean") this.varType = init.varType;
    if (Array.isArray(init?.limitList)) this.limitList = init.limitList.map((l) => ({ ...l }));
    this.addInput("options", frameIn("Options"));
    this.addInput("objective", strIn("Goal column"));
    this.addInput("goalFormula", lambdaIn("Goal formula"));
    this.addInput("balance", strIn("Balancing column"));
    this.addInput("variable", strIn("Column"));
    this.addOutput("plan", frameOut("Plan"));
    this.addOutput("best", numOut("Best"));
    this.addOutput("limits", frameOut("Constraints"));
  }

  columnPickers(): ColumnPickerSpec[] {
    const exclude = this.variableName();
    return [{ key: "objective", frameInput: "options", exclude }, { key: "balance", frameInput: "options", exclude }];
  }

  /** The variable's column as the Plan names it: By changing's Column, else the Fallback. */
  variableName(): string { return this.stringLiterals.variable?.trim() || SOLVER_VARIABLE; }

  /** The plan is Options with the changing column filled where it stands, else after; the constraints table is a row per constraint with its Value, Slack
   *  and Shadow Price. */
  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    if (outKey === "plan") {
      const s = ctx.inputShape("options");
      if (!s) return null;
      const col = { name: this.variableName(), type: this.varType === "boolean" ? "logical" as const : "number" as const };
      const at = s.columns.findIndex((c) => c.name.trim().toLowerCase() === col.name.toLowerCase());
      return at < 0 ? added(s, [col]) : { ...s, columns: s.columns.map((c, i) => (i === at ? col : c)) };
    }
    if (!this.limitList.length) return null;
    return { columns: [
      { name: "Constraint", type: "string" }, { name: "Value", type: "number" }, { name: "Relation", type: "string" },
      { name: "Bound", type: "number" }, { name: "Slack", type: "number" }, { name: "Shadow Price", type: "number" },
      ...(this.limitList.some((l) => l.measure === "row") ? [{ name: "Cost of Rule", type: "number" as const }] : []),
    ] };
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { plan: FrameValue | SolError | null; best: number | SolError | null; limits: FrameValue | SolError | null };
  }
}

/** Whether Assignment makes the total of the chosen cells least (costs, distances) or greatest (scores, profit). */
export type AssignGoal = "min" | "max";
export const ASSIGN_GOAL_OPTIONS: { value: AssignGoal; label: string }[] = [
  { value: "min", label: "Minimize total" },
  { value: "max", label: "Maximize total" },
];

export class AssignmentNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    costs: "Matrix with one row per person/resource and one numeric column per job. Blank cells disallow that pairing.",
    pairs: "Optimal one-to-one matches with the chosen Assigned column and Cost.",
    total: "Sum of costs (or scores) across all matched pairs.",
  };
  static frameHints: Record<string, FrameHint> = {
    costs: { columns: [
      { name: "Crew", type: "string", cells: ["Ana", "Bo", "Cy"] },
      { name: "Job 1", type: "number", cells: [4, 2, 3] },
      { name: "Job 2", type: "number", cells: [1, 0, 2] },
    ] },
  };

  label: string;
  goal: AssignGoal = "min";
  cachedResult: FrameValue | SolError | null = null;
  cachedTotal: number | SolError | null = null;
  width = 230; height = 220;

  constructor(init?: { label?: string; goal?: AssignGoal }) {
    super("Assignment");
    this.label = init?.label ?? "Assignment";
    if (init?.goal === "max") this.goal = "max";
    this.addInput("costs", frameIn("Costs"));
    this.addOutput("pairs", frameOut("Pairs"));
    this.addOutput("total", numOut("Total"));
  }

  /** The row names (the first column, when it holds text), then Assigned and Cost. */
  frameShape(_outKey: string, ctx: FrameShapeContext): Shape | null {
    const s = ctx.inputShape("costs");
    if (!s) return null;
    const first = s.columns[0]?.type === "string" ? [s.columns[0]] : [];
    return { ...s, columns: [...first, { name: "Assigned", type: "string" }, { name: "Cost", type: "number" }] };
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { pairs: FrameValue | SolError | null; total: number | SolError | null };
  }
}

/** Whether each link can be taken both ways (roads) or only From to To (one-way streets, task order). */
export type PathDirection = "both" | "one";
export const PATH_DIRECTION_OPTIONS: { value: PathDirection; label: string }[] = [
  { value: "both", label: "Two-way" },
  { value: "one", label: "One-way (From → To)" },
];

export class ShortestPathNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    links: "One row per link, with From and To columns and an optional cost column.",
    cost: "Numeric column in Links used as each link's cost. Empty counts every link as 1.",
    from: "The place to start from.",
    to: "The place to reach. Empty: the distance to every place From reaches.",
    path: "Step-by-step route from From to To (or a distance to every place when To is empty).",
    total: "Total cost of the shortest path.",
  };
  static frameHints: Record<string, FrameHint> = {
    links: { columns: [
      { name: "From", type: "string", cells: ["Depot", "Depot", "A"] },
      { name: "To", type: "string", cells: ["A", "B", "B"] },
      { name: "Km", type: "number", cells: [4, 9, 3] },
    ] },
  };

  label: string;
  direction: PathDirection = "both";
  stringLiterals: Record<string, string> = { cost: "", from: "", to: "" };
  cachedResult: FrameValue | SolError | null = null;
  cachedTotal: number | SolError | null = null;
  width = 230; height = 240;

  constructor(init?: { label?: string; direction?: PathDirection }) {
    super("ShortestPath");
    this.label = init?.label ?? "Shortest Path";
    if (init?.direction === "one") this.direction = "one";
    this.addInput("links", frameIn("Links"));
    this.addInput("cost", strIn("Cost"));
    this.addInput("from", strIn("From"));
    this.addInput("to", strIn("To"));
    this.addOutput("path", frameOut("Path"));
    this.addOutput("total", numOut("Total"));
  }

  columnPickers(): ColumnPickerSpec[] { return [{ key: "cost", frameInput: "links" }]; }

  /** A path step by step; with no To, every place reached. */
  frameShape(): Shape | null {
    return (this.stringLiterals.to ?? "").trim()
      ? { columns: [{ name: "Step", type: "number" }, { name: "Place", type: "string" }, { name: "Leg", type: "number" }, { name: "So Far", type: "number" }] }
      : { columns: [{ name: "Place", type: "string" }, { name: "Distance", type: "number" }, { name: "Route", type: "string" }] };
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { path: FrameValue | SolError | null; total: number | SolError | null };
  }
}

export class ParetoNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    options: "Table of candidate options to compare across multiple numeric criteria.",
    lower: "Comma-separated columns where smaller values are better (e.g., Cost, Latency).",
    higher: "Comma-separated columns where larger values are better (e.g., Quality, Score).",
    front: "Non-dominated options that no other row beats on every criterion.",
    all: "All options annotated with On Front (TRUE/FALSE) and Beaten By (count of dominating options).",
  };
  static frameHints: Record<string, FrameHint> = {
    options: { columns: [
      { name: "Plan", type: "string", cells: ["A", "B", "C"] },
      { name: "Cost", type: "number", cells: [100, 120, 130] },
      { name: "Hours", type: "number", cells: [50, 40, 45] },
    ] },
  };

  label: string;
  stringLiterals: Record<string, string> = { lower: "", higher: "" };
  cachedResult: FrameValue | SolError | null = null;
  cachedAll: FrameValue | SolError | null = null;
  width = 230; height = 230;

  constructor(init?: { label?: string }) {
    super("Pareto");
    this.label = init?.label ?? "Pareto Front";
    this.addInput("options", frameIn("Options"));
    this.addInput("lower", strListIn("Lower-is-better columns"));
    this.addInput("higher", strListIn("Higher-is-better columns"));
    this.addOutput("front", frameOut("Front"));
    this.addOutput("all", frameOut("All"));
  }

  columnPickers(): ColumnPickerSpec[] { return [{ key: "lower", frameInput: "options" }, { key: "higher", frameInput: "options" }]; }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const s = ctx.inputShape("options");
    if (!s || outKey === "front") return s;
    return added(s, [{ name: "On Front", type: "logical" }, { name: "Beaten By", type: "number" }]);
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { front: FrameValue | SolError | null; all: FrameValue | SolError | null };
  }
}

export class StaffingNode extends GraphNode {
  /** Times and rates arrive with their units, read in minutes and an hour's worth ([[C25]] firstClassUnits). */
  unitAware = true;
  static socketDocs: Record<string, string> = {
    arrivals: "Average jobs arriving per hour (rates with units convert automatically, e.g., 2 /min).",
    minutes: "Average handle time per job in minutes (times with units convert automatically, e.g., 45 s).",
    target: "Target maximum wait time in minutes. Leave blank to measure immediate service (zero wait).",
    share: "Target service level as a decimal fraction (e.g., 0.8 for 80% started within the target wait).",
    options: "Table of staff counts starting from the minimum needed for stability, with utilization, wait probability, mean wait, and on-time share.",
    needed: "Minimum staff count that meets the Target wait and On-time share.",
  };

  label: string;
  literals: Record<string, number> = {};
  cachedResult: FrameValue | SolError | null = null;
  cachedNeeded: number | SolError | null = null;
  width = 240; height = 260;

  constructor(init?: { label?: string }) {
    super("Staffing");
    this.label = init?.label ?? "Staffing (Erlang C)";
    this.addInput("arrivals", numIn("Arrival rate"));
    this.addInput("minutes", numIn("Job time"));
    this.addInput("target", numIn("Target wait"));
    this.addInput("share", numIn("On-time share"));
    this.addOutput("options", frameOut("Staff levels"));
    this.addOutput("needed", numOut("Staff needed"));
  }

  frameShape(): Shape | null {
    return { columns: ["Staff", "Busy", "Chance to Wait", "Mean Wait", "In Time"].map((name) => ({ name, type: "number" as const })) };
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { options: FrameValue | SolError | null; needed: number | SolError | null };
  }
}
