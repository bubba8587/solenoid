// [[A1]] visualGraphCalculator: the Solver card, a linear or integer program from an Options table and its constraints.
import { describe, it, expect } from "vitest";
import { SolverNode, type SolverLimit, type SolverVarType } from "../../../src/graph/nodes/optimize";
import { extractInit } from "../../../src/graph/nodeInit";
import { LambdaNode } from "../../../src/graph/nodes/lambda";
import { isSolError } from "../../../src/graph/errorValue";
import { processGraph, requestRecalc, setEditorRefs } from "../../../src/graph/process";
import { GraphEditor } from "../../../src/graph/graphEditor";
import { GraphConnection } from "../../../src/graph/graphModel";
import { DataflowEngine } from "../../../src/graph/dataflowEngine";
import { FrameInputNode } from "../../../src/graph/nodes/frame";
import type { Schemes } from "../../../src/graph/schemes";
import type { View } from "../../../src/graph/view";


type Row = Record<string, unknown>;
const frame = (rows: Row[]) => {
  const names = Object.keys(rows[0]);
  return { __frame: true, columns: names.map((name) => ({
    name, type: rows.some((r) => typeof r[name] === "number") ? "number" : typeof rows[0][name] === "boolean" ? "logical" : "string",
    values: rows.map((r) => r[name] ?? null),
  })) } as never;
};
const rows = (f: unknown): Row[] => {
  const cols = (f as { columns: { name: string; values: unknown[] }[] }).columns;
  return (cols[0]?.values ?? []).map((_, i) => Object.fromEntries(cols.map((c) => [c.name, c.values[i]])));
};
type Out = { plan: unknown; best: unknown; limits: unknown };
const lambda = (params: string, expr: string) => new LambdaNode({ params, expr }).data({}).result;
const solve = (options: unknown, limitList: SolverLimit[], goalColumn: string, goal: "max" | "min" = "max", goalFormula?: unknown, varType?: SolverVarType) => {
  const n = new SolverNode({ goal, limitList, varType });
  const inputs = goalFormula ? { options, goalFormula } : { options };
  n.stringLiterals.objective = goalColumn;
  return { n, out: n.data(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, [v]]))) as Out };
};

// Each option's own variable, held by a column of Options: the constraints that bound an option.
const atMost = (column: string): SolverLimit => ({ measure: "each", of: "", sign: "le", limit: null, limitColumn: column });
const atLeast = (column: string): SolverLimit => ({ measure: "each", of: "", sign: "ge", limit: null, limitColumn: column });
const zeroOrAtLeast = (column: string): SolverLimit => ({ measure: "each", of: "", sign: "semi", limit: null, limitColumn: column });

describe("Solver", () => {
  it("a budget in the millions leaves the other constraints as strict", () => {
    // Six yes-or-no projects: $1.86M, ten staff, at least two picked. Trying all 64 plans, the best is 19 (P1 is out on
    // staff with any partner worth more), where one project at 32 or more would break "at least two".
    const projects = [["P0", 38, 960000, 6], ["P1", 1, 1020000, 8], ["P2", 5, 480000, 9], ["P3", 10, 720000, 9], ["P4", 16, 780000, 5], ["P5", 14, 1200000, 1]] as const;
    const options = frame(projects.map(([Project, Value, Cost, Staff]) => ({ Project, Value, Cost, Staff })));
    const limits: SolverLimit[] = [
      { of: "Cost", sign: "le", limit: 1860000 }, { of: "Staff", sign: "le", limit: 10 }, { of: "", sign: "ge", limit: 2 },
    ];
    let best: number | null = null;
    for (let code = 0; code < 64; code++) {
      const on = projects.filter((_, i) => code >> i & 1);
      const sum = (k: 1 | 2 | 3) => on.reduce((a, p) => a + p[k], 0);
      if (on.length >= 2 && sum(2) <= 1860000 && sum(3) <= 10) best = Math.max(best ?? -Infinity, sum(1));
    }
    const { out } = solve(options, limits, "Value", "max", undefined, "boolean");
    expect(out.best).toBeCloseTo(best!, 6);
    expect(rows(out.limits).every((r) => (r.Slack as number) >= 0)).toBe(true);
  });

  it("a price break counts the dear units before it", () => {
    // Exactly 20 units: A costs 12 each, or 5 each from 20; B a $20 fee and 12 each, or 5 from 15. All from A is 100.
    const options = frame([{ From: "A", Fee: 0, Break: 20 }, { From: "B", Fee: 20, Break: 15 }]);
    const limits: SolverLimit[] = [
      { of: "", sign: "eq", limit: 20 }, { measure: "each", of: "", sign: "le", limit: 30 },
    ];
    const cost = lambda("Amount, Fee, Break", "IF(Amount=0, 0, Fee + Amount*IF(Amount>=Break, 5, 12))");
    expect(solve(options, limits, "Fee", "min", cost, "integer").out.best).toBeCloseTo(100, 6);
  });

  it("finds a product mix and each constraint's slack and shadow price", () => {
    // Hillier & Lieberman's Wyndor: 3 doors, 5 windows a batch; plant hours 4, 12, 18.
    const options = frame([{ Product: "Doors", Profit: 3, P1: 1, P2: 0, P3: 3 }, { Product: "Windows", Profit: 5, P1: 0, P2: 2, P3: 2 }]);
    const limits: SolverLimit[] = [{ of: "P1", sign: "le", limit: 4 }, { of: "P2", sign: "le", limit: 12 }, { of: "P3", sign: "le", limit: 18 }];
    const { n, out } = solve(options, limits, "Profit");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([2, 6]);
    expect(out.best).toBe(36);
    expect(rows(out.limits).map((r) => [r.Value, r.Slack, r["Shadow Price"]])).toEqual([[2, 2, 0], [12, 0, 1.5], [18, 0, 1]]);
    expect(n.cachedStatus).toBe("Optimal");
  });

  it("counts only the options where a column is a value, as SUMIFS does: a transport plan at least cost", () => {
    const routes = [["A", "X", 4], ["A", "Y", 6], ["B", "X", 5], ["B", "Y", 3]].map(([From, To, Cost]) => ({ From, To, Cost }));
    const limits: SolverLimit[] = [
      { of: "", where: "From", is: "A", sign: "le", limit: 30 },
      { of: "", where: "From", is: "B", sign: "le", limit: 30 },
      { of: "", where: "To", is: "X", sign: "ge", limit: 25 },
      { of: "", where: "To", is: "Y", sign: "ge", limit: 20 },
    ];
    const { out } = solve(frame(routes), limits, "Cost", "min");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([25, 0, 0, 20]);
    expect(out.best).toBe(160);
  });

  it("keeps each amount integer, a column bounding each: the best set of projects in a budget", () => {
    const projects = frame([
      { Project: "A", Value: 10, Cost: 5, Max: 1, Whole: true }, { Project: "B", Value: 13, Cost: 7, Max: 1, Whole: true },
      { Project: "C", Value: 7, Cost: 4, Max: 1, Whole: true }, { Project: "D", Value: 8, Cost: 3, Max: 1, Whole: true },
    ]);
    const { out } = solve(projects, [{ of: "Cost", sign: "le", limit: 10 }, atMost("Max")], "Value", "max", undefined, "integer");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([0, 1, 0, 1]);
    // A column is only a name: without the limits that read them, Max and Whole bound nothing.
    const unread = solve(projects, [{ of: "Cost", sign: "le", limit: 10 }], "Value");
    expect(rows(unread.out.plan).map((r) => r.Amount)).toEqual([0, 0, 0, 3.333333333]);
    expect(out.best).toBe(21);
    expect(rows(out.limits)[0]["Shadow Price"]).toBe(null);
  });

  it("totals a goal formula over each option's amount: diminishing returns share the beans", () => {
    // Revenue Price × amount − 0.05 × amount²: the best split of 100 kg makes each blend's next kg earn the same.
    const options = frame([{ Blend: "A", Price: 10, Beans: 1 }, { Blend: "B", Price: 12, Beans: 1 }]);
    const curve = lambda("Price, Amount", "Price * Amount - 0.05 * Amount ^ 2");
    const even = solve(frame([{ Blend: "A", Price: 10, Beans: 1 }, { Blend: "B", Price: 10, Beans: 1 }]), [{ of: "Beans", sign: "le", limit: 100 }], "", "max", curve);
    expect(rows(even.out.plan).map((r) => r.Amount)).toEqual([50, 50]);
    expect(even.out.best).toBe(750);
    expect(even.n.cachedStatus).toBe("Optimal");
    const { out } = solve(options, [{ of: "Beans", sign: "le", limit: 100 }], "", "max", curve);
    const [a, b] = rows(out.plan).map((r) => r.Amount as number);
    expect(a + b).toBeCloseTo(100, 6);
    expect(Math.abs(a - 40)).toBeLessThan(0.1);
    expect(out.best as number).toBeCloseTo(860, 3);
  });

  it("finds the best plan when the formula jumps: a setup cost and a bulk discount", () => {
    // B earns 9 a kg less a 200 setup once it runs at all; A earns 5 a kg. All 100 kg go to B.
    const options = frame([{ Blend: "A", Profit: 5, Beans: 1 }, { Blend: "B", Profit: 0, Beans: 1 }]);
    const setup = lambda("Blend, Amount", 'IF(AND(Blend = "B", Amount > 0), 9 * Amount - 200, 0)');
    const made = solve(options, [{ of: "Beans", sign: "le", limit: 100 }], "Profit", "max", setup);
    expect(rows(made.out.plan).map((r) => r.Amount)).toEqual([0, 100]);
    expect(made.out.best).toBe(700);
    expect(made.n.cachedStatus).toMatch(/searched in steps/);
    // 10 a unit, 8 past the first 50: buying 80 from one supplier beats splitting it, 740 against 800.
    const suppliers = frame([{ Supplier: "North", Units: 1 }, { Supplier: "South", Units: 1 }]);
    const tiered = lambda("Amount", "IF(Amount <= 50, 10 * Amount, 500 + 8 * (Amount - 50))");
    const bought = solve(suppliers, [{ of: "Units", sign: "ge", limit: 80 }, { of: "Units", sign: "le", limit: 200 }], "", "min", tiered);
    expect(rows(bought.out.plan).map((r) => r.Amount).sort()).toEqual([0, 80]);
    expect(bought.out.best).toBe(740);
  });

  it("asks for a range when nothing limits an option a goal formula reads", () => {
    const { out } = solve(frame([{ Item: "x", Gain: 1 }]), [], "", "max", lambda("Amount", "Amount"));
    expect(isSolError(out.best)).toBe(true);
    expect(JSON.stringify(out.best)).toMatch(/add a constraint such as Amount <= 1/);
  });

  it("searches when the formula reads the plan's totals: a price that falls as total output rises", () => {
    // Each unit sells at its Price less 0.01 for every unit made in all: the best is 500 of the dearer one, 2500.
    const goods = frame([{ Good: "A", Price: 10 }, { Good: "B", Price: 8 }]);
    const market = lambda("Price, Amount, total_Amount", "Price * Amount - 0.01 * Amount * total_Amount");
    const { n, out } = solve(goods, [{ of: "", sign: "le", limit: 1000 }], "", "max", market);
    const [a, b] = rows(out.plan).map((r) => r.Amount as number);
    expect(a).toBeCloseTo(500, 2);
    expect(b).toBeCloseTo(0, 4);
    expect(out.best as number).toBeCloseTo(2500, 4);
    expect(n.cachedStatus).toMatch(/starting plans/);
  });

  it("holds a blend's weighted average and a share of it", () => {
    // Two beans, 12% and 4% fat, 3 and 5 a kg: the cheapest 100 kg averaging at most 6% fat is 25 kg and 75 kg.
    const beans = frame([{ Bean: "Rich", Fat: 0.12, Cost: 3 }, { Bean: "Lean", Fat: 0.04, Cost: 5 }]);
    const avg: SolverLimit[] = [{ of: "", sign: "eq", limit: 100 }, { measure: "average", of: "Fat", sign: "le", limit: 0.06 }];
    const blend = solve(beans, avg, "Cost", "min");
    expect(rows(blend.out.plan).map((r) => r.Amount)).toEqual([25, 75]);
    expect(rows(blend.out.limits)[1]).toMatchObject({ Constraint: "WAVG(Fat, Amount)", Relation: "<=", Bound: 0.06, Value: 0.06, Slack: 0, "Shadow Price": null });
    // Rich must be at least 40% of the kilos: 40 and 60.
    const share = solve(beans, [{ of: "", sign: "eq", limit: 100 }, { measure: "share", of: "", where: "Bean", is: "Rich", sign: "ge", limit: 0.4 }], "Cost", "max");
    expect(rows(share.out.plan).map((r) => r.Amount)).toEqual([40, 60]);
    expect(rows(share.out.limits)[1]).toMatchObject({ Value: 0.4, Slack: 0 });
    const least = solve(beans, [{ of: "", sign: "eq", limit: 100 }, { measure: "share", of: "", where: "Bean", is: "Rich", sign: "ge", limit: 0.4 }], "Cost", "min");
    expect(rows(least.out.plan).map((r) => r.Amount)).toEqual([100, 0]);
    expect(rows(least.out.limits)[1]).toMatchObject({ Constraint: "% of total of SUM(Amount) where Bean = Rich", Value: 1 });
  });

  it("repeats a constraint for each group, its limit from a column: a transport plan by supply and demand", () => {
    const routes = [["A", "X", 4, 30, 25], ["A", "Y", 6, 30, 20], ["B", "X", 5, 30, 25], ["B", "Y", 3, 30, 20]]
      .map(([From, To, Cost, Supply, Demand]) => ({ From, To, Cost, Supply, Demand }));
    const limits: SolverLimit[] = [
      { of: "", by: "From", sign: "le", limit: null, limitColumn: "Supply" },
      { of: "", by: "To", sign: "ge", limit: null, limitColumn: "Demand" },
    ];
    const { out } = solve(frame(routes), limits, "Cost", "min");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([25, 0, 0, 20]);
    expect(out.best).toBe(160);
    expect(rows(out.limits).map((r) => r.Constraint)).toEqual(["SUM(Amount) for From A", "SUM(Amount) for From B", "SUM(Amount) for To X", "SUM(Amount) for To Y"]);
    // A column that differs within a group can't be one limit.
    const mixed = routes.map((r, i) => ({ ...r, Supply: 30 + i }));
    expect(isSolError(solve(frame(mixed), limits, "Cost", "min").out.best)).toBe(true);
  });

  it("counts the options used, holds each option to its own column, and balances a goal across groups", () => {
    const suppliers = frame([
      { Name: "P", Price: 3, Cap: 40 }, { Name: "Q", Price: 4, Cap: 60 }, { Name: "R", Price: 5, Cap: 80 },
    ]);
    const need: SolverLimit = { of: "", sign: "ge", limit: 100 };
    const own: SolverLimit = { measure: "each", of: "", sign: "le", limit: null, limitColumn: "Cap" };
    const free = solve(suppliers, [need, own], "Price", "min");
    expect(rows(free.out.plan).map((r) => r.Amount)).toEqual([40, 60, 0]);
    expect(rows(free.out.limits).map((r) => r.Constraint)).toEqual(["SUM(Amount)", "Amount for P", "Amount for Q", "Amount for R"]);
    // At most one supplier, none of which can carry 100 alone: no plan.
    expect(isSolError(solve(suppliers, [need, own, { measure: "used", of: "", sign: "le", limit: 1 }], "Price", "min").out.best)).toBe(true);
    // R can, once its Max allows it.
    const capped = solve(frame([{ Name: "P", Price: 3, Max: 40 }, { Name: "Q", Price: 4, Max: 60 }, { Name: "R", Price: 5, Max: 120 }]),
      [need, { measure: "used", of: "", sign: "le", limit: 1 }, atMost("Max")], "Price", "min");
    expect(rows(capped.out.plan).map((r) => r.Amount)).toEqual([0, 0, 100]);
    expect(rows(capped.out.limits)[1]).toMatchObject({ Constraint: 'COUNTIF(Amount, ">0")', Value: 1 });
    // Six jobs on two machines, hours 5 4 3 3 2 1: balanced, each machine runs 9.
    const jobs = frame(["5", "4", "3", "3b", "2", "1"].flatMap((j) => ["M1", "M2"].map((m) => ({ Job: j, Machine: m, Hours: Number.parseFloat(j), Max: 1, Whole: true }))));
    const n = new SolverNode({ goal: "min", varType: "boolean", limitList: [{ of: "", by: "Job", sign: "eq", limit: 1 }] });
    n.stringLiterals.objective = "Hours";
    n.stringLiterals.balance = "Machine";
    const balanced = n.data({ options: [jobs] }) as Out;
    expect(balanced.best).toBe(9);
  });

  it("keeps an option at 0 or at least a number", () => {
    const lots = frame([{ Lot: "A", Cost: 2, "Min If Used": 50, Max: 200 }, { Lot: "B", Cost: 3, "Min If Used": 0, Max: 200 }]);
    const held = [zeroOrAtLeast("Min If Used"), atMost("Max")];
    const { out } = solve(lots, [{ of: "", sign: "ge", limit: 30 }, ...held], "Cost", "min");
    // 30 from A would break its minimum of 50; 50 from A costs 100, 30 from B 90.
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([0, 30]);
    const more = solve(lots, [{ of: "", sign: "ge", limit: 48 }, ...held], "Cost", "min");
    expect(rows(more.out.plan).map((r) => r.Amount)).toEqual([50, 0]);
  });

  it("a switch that counts an option unused leaves it at 0, however far the option could reach", () => {
    // The relaxation can set a switch to 1e-7 and pass a whole number's check while a reach of 10 million lets 1
    // through: Number used must still hold.
    const opts = frame([
      { Name: "A", Gain: 1, Fat: 10, G: 1, Max: null }, { Name: "B", Gain: 1, Fat: 10, G: 2, Max: null },
      { Name: "C1", Gain: 0, Fat: 0, G: 1, Max: 1 }, { Name: "C2", Gain: 0, Fat: 0, G: 2, Max: 1 },
    ]);
    const limits: SolverLimit[] = [
      { of: "", sign: "le", limit: 1e7 },
      { measure: "average", of: "Fat", where: "G", is: 1, sign: "le", limit: 5 },
      { measure: "average", of: "Fat", where: "G", is: 2, sign: "le", limit: 5 },
      { measure: "used", of: "", where: "Fat", is: 10, sign: "le", limit: 1 },
      atMost("Max"),
    ];
    const { out } = solve(opts, limits, "Gain");
    expect(out.best).toBe(1);
    expect(rows(out.limits)[3]).toMatchObject({ Value: 1 });
    // 0 or at least 50: 1 of A can't slip under its minimum the same way.
    const lots = frame([{ Name: "A", Gain: 1, Fat: 10, "Min If Used": 50, Max: null }, { Name: "B", Gain: 0, Fat: 0, "Min If Used": 0, Max: 1 }]);
    const min = solve(lots, [{ of: "", sign: "le", limit: 1e7 }, { measure: "average", of: "Fat", sign: "le", limit: 5 }, zeroOrAtLeast("Min If Used"), atMost("Max")], "Gain");
    expect(rows(min.out.plan).map((r) => r.Amount)).toEqual([0, 0]);
  });

  it("a setup fee is paid only where a supplier is used, found exactly and quickly", () => {
    // 1,000 parts: X $2 + $300 setup up to 700, Y $2.40 up to 800, Z $1.80 + $500 setup, 400 to 600. Best: 700 X, 300 Y.
    // A switch on every piece once any formula kinked took 20,000 branches and 29 s to stop short at $2,437.50.
    const suppliers = frame([
      { Supplier: "X", Price: 2, Setup: 300, Max: 700, "Min If Used": 0 },
      { Supplier: "Y", Price: 2.4, Setup: 0, Max: 800, "Min If Used": 0 },
      { Supplier: "Z", Price: 1.8, Setup: 500, Max: 600, "Min If Used": 400 },
    ]);
    const fee = lambda("Price, Setup, Amount", "IF(Amount > 0, Setup, 0) + Price * Amount");
    const { n, out } = solve(suppliers, [{ of: "", sign: "ge", limit: 1000 }, atMost("Max"), zeroOrAtLeast("Min If Used")], "", "min", fee);
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([700, 300, 0]);
    expect(out.best).toBe(2420);
    expect(n.cachedStatus).not.toMatch(/stopped/);
  });

  it("an option held to 0 or at least a number has a floor of 0 for every other option's reach too", () => {
    const opts = frame([{ Name: "A", Gain: 1, Min: 10, "Min If Used": 10 }, { Name: "B", Gain: 2, "Min If Used": 1 }]);
    const held = [atLeast("Min"), zeroOrAtLeast("Min If Used")];
    const { out } = solve(opts, [{ of: "", sign: "le", limit: 20 }, ...held], "Gain");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([0, 20]);
    expect(out.best).toBe(40);
    const alone = solve(frame([{ Name: "A", Gain: 1, Min: 10, "Min If Used": 10 }]), [{ of: "", sign: "le", limit: 5 }, ...held], "Gain");
    expect(rows(alone.out.plan).map((r) => r.Amount)).toEqual([0]);
  });

  it("refuses a negative amount where a count, an average or a share needs amounts from 0", () => {
    const opts = frame([{ Name: "A", Gain: -1, Min: -10, Max: 10, Fat: 1 }]);
    const range = [atLeast("Min"), atMost("Max")];
    expect(solve(opts, range, "Gain").out.best).toBe(10);
    const used = solve(opts, [{ measure: "used", of: "", sign: "le", limit: 2 }, ...range], "Gain");
    expect(JSON.stringify(used.out.best)).toMatch(/can go below 0/);
    const avg = solve(opts, [{ measure: "average", of: "Fat", sign: "le", limit: 2 }, ...range], "Gain");
    expect(JSON.stringify(avg.out.best)).toMatch(/can go below 0/);
  });

  it("solves an assignment whose options repeat, taking the cheaper copy, at the size where every yes-or-no's bound would overflow it", () => {
    // 200 sites by 10 operators, five of the operators listed twice at slightly different miles: 3,000 options.
    const opts: Row[] = [];
    for (let s = 0; s < 200; s++) for (let o = 0; o < 10; o++) for (let copy = 0; copy < (o < 5 ? 2 : 1); copy++) {
      opts.push({ Site: `S${s}`, Operator: `O${o}`, Miles: 10 + ((s * 7 + o * 13) % 50) + copy });
    }
    const limits: SolverLimit[] = [{ of: "", by: "Site", sign: "eq", limit: 1 }, { of: "", by: "Operator", sign: "le", limit: 40 }];
    const clean = solve(frame(opts.filter((r, i) => i === 0 || r.Operator !== opts[i - 1].Operator)), limits, "Miles", "min", undefined, "boolean").out;
    const { out } = solve(frame(opts), limits, "Miles", "min", undefined, "boolean");
    expect(out.best).toBe(clean.best);
    expect(rows(out.plan).filter((r) => r.Amount)).toHaveLength(200);
  });

  it("says how many options were too many when no constraint holds them", () => {
    const { out } = solve(frame(Array.from({ length: 4000 }, (_, i) => ({ Item: `I${i}`, Value: 1 + (i % 9) }))), [{ of: "", sign: "le", limit: 500 }], "Value", "max", undefined, "boolean");
    expect(out.best).toMatchObject({ code: "#DOMAIN!", message: "4000 options are too many under these constraints: filter some out first, or drop a constraint" });
  });

  it("refuses a goal formula too large for the engine instead of stopping it", () => {
    // A thousand options each read at 17 points: tens of thousands of bounded pieces, past the tableau's limit.
    const many = frame(Array.from({ length: 1000 }, (_, i) => ({ Item: `I${i}`, P: 1 + (i % 7), Max: 10 })));
    const { out } = solve(many, [{ of: "", sign: "le", limit: 500 }, atMost("Max")], "", "max", lambda("P, Amount", "P * Amount - 0.05 * Amount ^ 2"));
    expect(JSON.stringify(out.best)).toMatch(/Too large/);
  });

  it("searches without reading a formula past an option's range", () => {
    // SQRT exists only from 0: the search's slopes are read one-sided at a bound.
    const goods = frame([{ Good: "A", Max: 100 }, { Good: "B", Max: 100 }]);
    const f = lambda("Amount, total_Amount", "SQRT(Amount) * (20 - 0.01 * total_Amount)");
    const { out } = solve(goods, [atMost("Max")], "", "max", f);
    expect(isSolError(out.best)).toBe(false);
    expect(out.best as number).toBeGreaterThan(0);
  });

  it("bounds each option by limits on its own Amount: typed, from a column, only where a column is a value", () => {
    const options = frame([
      { Item: "a", Gain: 3, Cap: 4, Kind: "x" }, { Item: "b", Gain: 2, Cap: null, Kind: "y" }, { Item: "c", Gain: 1, Cap: 2.5, Kind: "x" },
    ]);
    // A blank Cap holds b to nothing; the typed limit on y holds it to 6; exactly 1.5 of c.
    const limits: SolverLimit[] = [
      atMost("Cap"),
      { measure: "each", of: "", where: "Kind", is: "y", sign: "le", limit: 6 },
      { measure: "each", of: "", where: "Item", is: "c", sign: "eq", limit: 1.5 },
    ];
    const { out } = solve(options, limits, "Gain");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([4, 6, 1.5]);
    expect(rows(out.limits).map((r) => [r.Constraint, r.Relation, r.Bound, r.Value, r.Slack])).toEqual([
      ["Amount for a", "<=", 4, 4, 0], ["Amount for c", "<=", 2.5, 1.5, 1],
      ["Amount where Kind = y, for b", "<=", 6, 6, 0], ["Amount where Item = c, for c", "=", 1.5, 1.5, 0],
    ]);
    // Integer: c's 2.5 becomes 2.
    const whole = solve(options, limits.slice(0, 2), "Gain", "max", undefined, "integer");
    expect(rows(whole.out.plan).map((r) => r.Amount)).toEqual([4, 6, 2]);
    // Boolean: TRUE or FALSE, an integer from 0 to 1.
    const bool = solve(options, [], "Gain", "max", undefined, "boolean");
    expect(rows(bool.out.plan).map((r) => r.Amount)).toEqual([true, true, true]);
    // Below 0 only when a limit says how far.
    const down = solve(frame([{ Item: "a", Gain: -1 }]), [{ measure: "each", of: "", sign: "ge", limit: -3 }], "Gain");
    expect(rows(down.out.plan).map((r) => r.Amount)).toEqual([-3]);
    // 0 or >= is each option's own variable's alone.
    const misplacedSemi = solve(options, [{ measure: "each", of: "Gain", sign: "semi", limit: 2 }], "Gain");
    expect(JSON.stringify(misplacedSemi.out.best)).toMatch(/0 or >= applies only to each option's own Amount/);
  });

  it("refuses a condition whose column isn't chosen yet instead of counting every option", () => {
    const options = frame([{ Item: "a", Gain: 1, Kind: "x" }, { Item: "b", Gain: 2, Kind: "y" }]);
    const where = solve(options, [{ of: "", where: "", is: "", sign: "le", limit: 5 }], "Gain");
    expect(JSON.stringify(where.out.best)).toMatch(/choose the column for Where/);
    const bounds = solve(options, [{ of: "", sign: "le", limit: 5 }, { measure: "each", of: "", where: "", is: "", sign: "le", limit: 1 }], "Gain");
    expect(JSON.stringify(bounds.out.best)).toMatch(/choose the column for Where/);
    const each = solve(options, [{ of: "", by: "", sign: "le", limit: 5 }], "Gain");
    expect(JSON.stringify(each.out.best)).toMatch(/choose the column for For each/);
  });

  it("says when no plan fits, when the goal is unbounded, and when a constraint is misread", () => {
    const options = frame([{ Item: "x", Gain: 1 }]);
    const err = (o: Out) => isSolError(o.best);
    expect(err(solve(options, [{ of: "", sign: "ge", limit: 2 }, { of: "", sign: "le", limit: 1 }], "Gain").out)).toBe(true);
    expect(err(solve(options, [], "Gain").out)).toBe(true);
    expect(err(solve(options, [{ of: "Nope", sign: "le", limit: 1 }], "Gain").out)).toBe(true);
    expect(err(solve(options, [{ of: "", sign: "le", limit: null }], "Gain").out)).toBe(true);
    expect(err(solve(options, [], "Missing").out)).toBe(true);
  });

  it("holds <, > and <> exactly on a whole-number measure, and refuses them elsewhere", () => {
    const options = frame([{ Item: "a", Gain: 3, Size: 2 }, { Item: "b", Gain: 2, Size: 1 }, { Item: "c", Gain: 1, Size: 1 }]);
    const int = (limits: SolverLimit[]) => solve(options, limits, "Gain", "max", undefined, "integer").out;
    // < 4 is <= 3, > 1 on b is >= 2.
    const less = int([{ of: "", sign: "lt", limit: 4 }]);
    expect(less.best).toBe(9);
    expect(rows(less.limits)[0]).toMatchObject({ Constraint: "SUM(Amount)", Relation: "<", Bound: 4, Value: 3, Slack: 1 });
    expect(rows(int([{ of: "", sign: "le", limit: 4 }, { measure: "each", of: "", where: "Item", is: "b", sign: "gt", limit: 1 }]).plan).map((r) => r.Amount)).toEqual([2, 2, 0]);
    // <> 4 on a total of at most 4: 3.
    const ne = int([{ of: "", sign: "le", limit: 4 }, { of: "", sign: "ne", limit: 4 }]);
    expect(ne.best).toBe(9);
    // A count is always whole: at most 3 used and not 2.
    const count = int([{ of: "", sign: "le", limit: 3 }, { measure: "used", of: "", sign: "ne", limit: 2 }]);
    expect(rows(count.plan).map((r) => r.Amount)).toEqual([3, 0, 0]);
    // Refused on a Number variable, an average, or a column that isn't whole.
    expect(JSON.stringify(solve(options, [{ of: "", sign: "lt", limit: 4 }], "Gain").out.best)).toMatch(/< needs whole numbers, so Amount needs to be Integer or Boolean/);
    expect(JSON.stringify(int([{ of: "", sign: "le", limit: 4 }, { measure: "average", of: "Size", sign: "lt", limit: 2 }]).best)).toMatch(/a weighted average or a % of total isn't one/);
    const half = frame([{ Item: "a", Gain: 1, Size: 0.5 }]);
    expect(JSON.stringify(solve(half, [{ of: "Size", sign: "gt", limit: 1 }, { of: "", sign: "le", limit: 9 }], "Gain", "max", undefined, "integer").out.best)).toMatch(/Size is 0.5 for a/);
  });

  it("names its variable, and writes a Boolean one TRUE or FALSE", () => {
    const options = frame([{ Item: "a", Gain: 2 }, { Item: "b", Gain: -1 }]);
    const n = new SolverNode({ varType: "boolean" });
    n.stringLiterals.objective = "Gain";
    n.stringLiterals.variable = "Funded";
    const out = n.data({ options: [options] }) as Out;
    expect(rows(out.plan)).toEqual([{ Item: "a", Gain: 2, Funded: true }, { Item: "b", Gain: -1, Funded: false }]);
    const counted = new SolverNode({ varType: "boolean", limitList: [{ measure: "used", of: "", sign: "le", limit: 1 }] });
    counted.stringLiterals.objective = "Gain";
    counted.stringLiterals.variable = "Funded";
    expect(rows((counted.data({ options: [options] }) as Out).limits)[0].Constraint).toBe("COUNTIF(Funded, TRUE)");
    const unbounded = new SolverNode({ limitList: [{ measure: "used", of: "", sign: "le", limit: 1 }] });
    unbounded.stringLiterals.objective = "Gain";
    unbounded.stringLiterals.variable = "Units";
    expect(JSON.stringify((unbounded.data({ options: [options] }) as Out).best)).toMatch(/Nothing bounds Units for a: add a constraint such as Units <= 1/);
  });

  it("fills an Options column of its name where it stands, the name meaning the plan, not the column's values", () => {
    // Wyndor with a stale Amount column in the middle: the answer is Wyndor's, the plan fills that column in place.
    const options = frame([{ Product: "Doors", Profit: 3, Amount: 99, P1: 1, P2: 0, P3: 3 }, { Product: "Windows", Profit: 5, Amount: 99, P1: 0, P2: 2, P3: 2 }]);
    const limits: SolverLimit[] = [{ of: "P1", sign: "le", limit: 4 }, { of: "P2", sign: "le", limit: 12 }, { of: "P3", sign: "le", limit: 18 }, { of: "Amount", sign: "le", limit: 100 }];
    const { out } = solve(options, limits, "Profit");
    expect(out.best).toBe(36);
    expect((out.plan as { columns: { name: string }[] }).columns.map((c) => c.name)).toEqual(["Product", "Profit", "Amount", "P1", "P2", "P3"]);
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([2, 6]);
    expect(rows(out.limits)[3].Value).toBe(8);
    expect(JSON.stringify(solve(options, limits.slice(0, 3), "Amount").out.best)).toMatch(/The goal column can't be Amount, the column the Solver fills/);
    expect(JSON.stringify(solve(options, [{ of: "", where: "Amount", is: "99", sign: "le", limit: 4 }], "Profit").out.best)).toMatch(/Constraint 1: Where can't read Amount/);
    expect(JSON.stringify(solve(options, limits.slice(0, 3), "").out.best)).toMatch(/Choose a goal column or wire a goal formula/);
  });

  it("saves its goal, variable type and constraints, each a copy", () => {
    const limitList: SolverLimit[] = [{ of: "Cost", sign: "le", limit: 10 }];
    const init = extractInit(new SolverNode({ goal: "min", varType: "integer", limitList }));
    expect(init).toMatchObject({ goal: "min", varType: "integer", limitList });
    expect((init.limitList as SolverLimit[])[0]).not.toBe(limitList[0]);
  });

  it("matches a Where number on a column of numbers, and refuses text there, which could match no option", () => {
    const options = frame([{ Site: "a", Miles: 100, Gain: 1 }, { Site: "b", Miles: 350, Gain: 5 }]);
    const { out } = solve(options, [{ measure: "each", of: "", where: "Miles", is: ">300", sign: "eq", limit: 0 }], "Gain", "max", undefined, "boolean");
    expect(isSolError(out.best) && out.best.code).toBe("#TYPE!");
    expect(isSolError(out.best) && out.best.message).toBe('Constraint 1: Miles holds numbers, and ">300" is text, so Where matches no option');
    // The form saves a number for a column of numbers, which matches.
    const typed = solve(options, [{ measure: "each", of: "", where: "Miles", is: 350, sign: "eq", limit: 0 }], "Gain", "max", undefined, "boolean");
    expect(rows(typed.out.plan).map((r) => r.Amount)).toEqual([true, false]);
  });

  it("holds Where to a relation: an option past a value held to 0", () => {
    const options = frame([{ Site: "a", Miles: 100, Gain: 1 }, { Site: "b", Miles: 350, Gain: 5 }, { Site: "c", Miles: 300, Gain: 2 }]);
    const far: SolverLimit = { measure: "each", of: "", where: "Miles", is: 300, isOp: "gt", sign: "eq", limit: 0 };
    const { out } = solve(options, [far], "Gain", "max", undefined, "boolean");
    expect(rows(out.plan).map((r) => r.Amount)).toEqual([true, false, true]);
    expect(rows(out.limits).map((r) => r.Constraint)).toEqual(["Amount where Miles > 300, for b"]);
    // <> keeps every option but the one, and <= the near ones.
    const near = solve(options, [{ of: "", where: "Miles", is: 300, isOp: "lte", sign: "le", limit: 1 }], "Gain", "max", undefined, "boolean");
    expect(rows(near.out.limits)[0].Constraint).toBe("SUM(Amount) where Miles <= 300");
    expect(near.out.best).toBe(5 + 2);
  });

  it("refuses a goal column of dates, which don't add", () => {
    const options = { __frame: true, columns: [
      { name: "Task", type: "string", values: ["a", "b"] },
      { name: "Due", type: "date", values: [46027, 46054] },
    ] } as never;
    const { out } = solve(options, [{ of: "", sign: "le", limit: 1 }], "Due");
    expect(isSolError(out.best) && out.best.code).toBe("#POINT!");
    expect(isSolError(out.best) && out.best.message).toContain("holds dates, which don't add");
  });

  it("gives its last plan until a recalculation, saying what it reads has changed", async () => {
    const editor = new GraphEditor<Schemes>();
    const engine = new DataflowEngine<Schemes>();
    editor.use(engine);
    setEditorRefs(editor, engine, { rerenderNode: async () => {} } as unknown as View);
    const mix = (profit: number) => JSON.stringify([
      { name: "Product", type: "string", values: ["Doors", "Windows"] },
      { name: "Profit", type: "number", values: [profit, 5] },
      { name: "P1", type: "number", values: [1, 1] },
    ]);
    const table = new FrameInputNode({ frameText: mix(3) });
    const n = new SolverNode({ limitList: [{ of: "P1", sign: "le", limit: 4 }] });
    n.stringLiterals.objective = "Profit";
    await editor.addNode(table as unknown as Schemes["Node"]);
    await editor.addNode(n as unknown as Schemes["Node"]);
    await editor.addConnection(new GraphConnection(table, "frame", n, "options") as unknown as Schemes["Connection"]);
    const amounts = async () => rows((await engine.fetch(n.id)).plan).map((r) => r.Amount);
    expect(await amounts()).toEqual([0, 4]);
    expect(n.cachedStale).toBe(false);
    // Doors now pay more, but the plan holds until Recalculate.
    table.frameText = mix(9);
    table.edited();
    await processGraph(table.id);
    expect(await amounts()).toEqual([0, 4]);
    expect(n.cachedStale).toBe(true);
    await requestRecalc();
    expect(await amounts()).toEqual([4, 0]);
    expect(n.cachedStale).toBe(false);
  });


  it("solves again on the next change after a refusal, holding only a plan", () => {
    const n = new SolverNode({ limitList: [{ of: "", sign: "le", limit: 1 }] });
    const options = frame([{ Product: "A", Profit: 2 }, { Product: "B", Profit: 3 }]);
    n.stringLiterals.objective = "Gain";
    expect(isSolError((n.data({ options: [options] }) as Out).best)).toBe(true);
    n.stringLiterals.objective = "Profit";
    n.edited?.();
    expect((n.data({ options: [options] }) as Out).best).toBe(3);
  });
});

describe("Solver Specific row", () => {
  const sites = frame([
    { Site: "A", Op: "X", Hours: 10, Jobs: 3 }, { Site: "A", Op: "Y", Hours: 12, Jobs: 3 },
    { Site: "B", Op: "X", Hours: 20, Jobs: 2 }, { Site: "B", Op: "Y", Hours: 15, Jobs: 2 },
  ]);
  const onePerSite: SolverLimit = { of: "", by: "Site", sign: "eq", limit: 1 };
  const assign = (limitList: SolverLimit[]) => {
    const n = new SolverNode({ goal: "min", limitList, varType: "boolean" });
    n.stringLiterals.objective = "Hours";
    return n.data({ options: [sites] }) as Out;
  };

  it("pins a Specific row, reporting the goal it gives up, and names a row it can't find", () => {
    const pin: SolverLimit = { measure: "row", of: "", sign: "eq", limit: 1, row: { Site: "A", Op: "Y" } };
    const out = assign([onePerSite, pin]);
    expect(rows(out.plan).filter((r) => r.Amount).map((r) => `${r.Site}${r.Op}`)).toEqual(["AY", "BY"]);
    const lines = rows(out.limits);
    expect(lines[lines.length - 1]).toMatchObject({ Constraint: "Amount for A", "Cost of Rule": 2 });
    expect(lines[0]["Cost of Rule"]).toBeNull();
    const missing = assign([onePerSite, { ...pin, row: { Site: "C", Op: "Y" } }]);
    expect(isSolError(missing.best) && missing.best.code).toBe("#REF!");
    expect(isSolError(missing.best) && missing.best.message).toMatch(/no option is Site = C, Op = Y/);
  });

  it("prices a pin exactly where capacity makes the rest of the plan move to make room", () => {
    // X takes at most 3 jobs. Forcing B onto X pushes A to Y: the pin costs B's move and A's both.
    const cap: SolverLimit = { of: "Jobs", by: "Op", sign: "le", limit: 3 };
    const pin: SolverLimit = { measure: "row", of: "", sign: "eq", limit: 1, row: { Site: "B", Op: "X" } };
    const free = assign([onePerSite, cap]);
    const held = assign([onePerSite, cap, pin]);
    expect(rows(held.plan).filter((r) => r.Amount).map((r) => `${r.Site}${r.Op}`)).toEqual(["AY", "BX"]);
    const lines = rows(held.limits);
    expect(lines[lines.length - 1]["Cost of Rule"]).toBe((held.best as number) - (free.best as number));
    expect(lines[lines.length - 1]["Cost of Rule"]).toBe(7);
  });

  it("prices a <> pin by freeing both of its rows", () => {
    // Refusing A on X sends A to Y: 12 hours against 10.
    const pin: SolverLimit = { measure: "row", of: "", sign: "ne", limit: 1, row: { Site: "A", Op: "X" } };
    const held = assign([onePerSite, pin]);
    expect(rows(held.plan).filter((r) => r.Amount).map((r) => `${r.Site}${r.Op}`)).toEqual(["AY", "BY"]);
    const lines = rows(held.limits);
    expect(lines[lines.length - 1]["Cost of Rule"]).toBe(2);
  });
});

describe("Solver: a shadow price's unit", () => {
  it("is the goal's own per a plain number, miles in miles, and the goal's per the limit's where that has one", () => {
    const options = (unit?: object) => ({ __frame: true, columns: [
      { name: "Route", type: "string", values: ["a", "b"] },
      { name: "Drive", type: "number", values: [10, 20], unit: { dim: { length: 1 }, display: "mi" } },
      { name: "Need", type: "number", values: [1, 3], ...(unit ? { unit } : {}) },
    ] });
    const price = (unit?: object) => {
      const { out } = solve(options(unit), [{ of: "Need", sign: "ge", limit: 8 }], "Drive", "min");
      return (out.limits as { columns: { name: string; values: number[]; unit?: { display?: string; dim: object } }[] }).columns.find((c) => c.name === "Shadow Price")!;
    };
    // The cheapest need costs 20 miles for 3.
    expect(price().unit?.display).toBe("mi");
    expect(price().values[0]).toBeCloseTo(20 / 3, 6);
    expect(price({ dim: { mass: 1 }, display: "kg" }).unit?.dim).toEqual({ length: 1, mass: -1 });
  });
});
