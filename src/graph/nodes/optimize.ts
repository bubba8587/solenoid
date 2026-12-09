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

/** Whether the Solver makes the goal column's total as large or as small as the limits allow. */
export type SolverGoal = "max" | "min";
export const SOLVER_GOAL_OPTIONS: { value: SolverGoal; label: string }[] = [
  { value: "max", label: "Maximize" },
  { value: "min", label: "Minimize" },
];

const added = (shape: Shape, cols: { name: string; type: "number" | "logical" }[]): Shape => {
  const taken = new Set(cols.map((c) => c.name.toLowerCase()));
  return { ...shape, columns: [...shape.columns.filter((c) => !taken.has(c.name.trim().toLowerCase())), ...cols] };
};

/** What a Solver limit measures over its options: the total of a column, its average weighted by the amounts, the
 *  counted options' share of it, how many options are used, or each option's on its own. */
export type SolverMeasure = "total" | "average" | "share" | "used" | "each";
export const SOLVER_MEASURE_OPTIONS: { value: SolverMeasure; label: string }[] = [
  { value: "total", label: "Total" },
  { value: "average", label: "Average" },
  { value: "share", label: "Share of" },
  { value: "used", label: "Number used" },
  { value: "each", label: "Each option's" },
];

/** A Solver limit: a measure of an Options column (blank: of the amounts), optionally only where a column is a value
 *  and once for each value of `by`, at most, at least or exactly `limit` or the group's `limitColumn`. A share's
 *  limit is a fraction. Each option's own Amount can also be held to integer (`int`), or to 0 or at least
 *  `limit` (`semi`); limits on each option's Amount are its bounds. */
export interface SolverLimit {
  measure?: SolverMeasure;
  of: string;
  by?: string;
  where?: string;
  is?: string;
  sign: SolverSign;
  limit: number | null;
  limitColumn?: string;
}
export type SolverSign = "le" | "ge" | "eq" | "int" | "semi";
export const SOLVER_SIGN_OPTIONS: { value: SolverSign; label: string }[] = [
  { value: "le", label: "at most" },
  { value: "ge", label: "at least" },
  { value: "eq", label: "exactly" },
];
/** The rules only each option's own Amount takes: integer, and 0 or at least a number (used or not). */
export const SOLVER_AMOUNT_SIGN_OPTIONS: { value: SolverSign; label: string }[] = [
  ...SOLVER_SIGN_OPTIONS,
  { value: "int", label: "integer" },
  { value: "semi", label: "0 or at least" },
];
/** Whether a limit is on each option's own Amount, the one place integer or 0-or-at-least applies. */
export const onEachAmount = (l: SolverLimit): boolean => l.measure === "each" && !l.of.trim();

export class SolverNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    options: "One row per decision variable.",
    objective: "Numeric column to maximize or minimize (summed as Column * Amount across all rows).",
    goalFormula: "Optional LAMBDA evaluated per option at its chosen amount (reads option columns by name plus amount). Can also read total_amount or total_<column> for nonlinear objectives.",
    balance: "Balances the goal across groups in this column: Minimize lowers the highest group total; Maximize raises the lowest.",
    plan: "Input Options table with the solved Amount column added.",
    best: "Optimal objective value found.",
    limits: "Constraint report showing Used, Slack, and Shadow Price for each limit.",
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
  limitList: SolverLimit[] = [];
  stringLiterals: Record<string, string> = { objective: "" };
  cachedResult: FrameValue | SolError | null = null;
  cachedBest: number | SolError | null = null;
  cachedLimits: FrameValue | SolError | null = null;
  cachedStatus: string | null = null;
  width = 260; height = 260;

  constructor(init?: { label?: string; goal?: SolverGoal; limitList?: SolverLimit[] }) {
    super("Solver");
    this.label = init?.label ?? "Solver";
    if (init?.goal === "min") this.goal = "min";
    if (Array.isArray(init?.limitList)) this.limitList = init.limitList.map((l) => ({ ...l }));
    this.addInput("options", frameIn("Options"));
    this.addInput("objective", strIn("Goal"));
    this.addInput("goalFormula", lambdaIn("Goal formula"));
    this.addInput("balance", strIn("Balancing column"));
    this.addOutput("plan", frameOut("Plan"));
    this.addOutput("best", numOut("Best"));
    this.addOutput("limits", frameOut("Limits"));
  }

  columnPickers(): ColumnPickerSpec[] { return [{ key: "objective", frameInput: "options" }, { key: "balance", frameInput: "options" }]; }

  /** The plan is Options with Amount after; the limits table is the saved limits with Used, Slack and Shadow Price. */
  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    if (outKey === "plan") {
      const s = ctx.inputShape("options");
      return s && added(s, [{ name: "Amount", type: "number" }]);
    }
    if (!this.limitList.length) return null;
    return { columns: [
      { name: "Limit", type: "string" }, { name: "Must Be", type: "string" }, { name: "Bound", type: "number" },
      { name: "Used", type: "number" }, { name: "Slack", type: "number" }, { name: "Shadow Price", type: "number" },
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
