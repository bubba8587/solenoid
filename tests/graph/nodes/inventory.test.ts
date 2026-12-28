// [[B15]] leanCore, [[inventory-pack#Inventory Simulator]]
import { describe, it, expect } from "vitest";
import { InventorySimulatorNode, OneTimeOrderNode, OrderQuantityNode, ReorderPointNode } from "../../../src/graph/nodes/inventory";
import { ExpressionNode } from "../../../src/graph/nodeClasses";
import { inventoryRuleSteps } from "../../../src/graph/components/InventoryRulesPopup";
import { isSolError } from "../../../src/graph/errorValue";
import { extractInit } from "../../../src/graph/nodeInit";
import { fromUnit, isUnitCell } from "../../../src/graph/unitValue";
import { fcUnitToUnit } from "../../../src/graph/dimension";
import { solDate } from "../../../src/graph/dateValue";

const qty = (n: number, id: string) => fromUnit(n, fcUnitToUnit(id)!, id);
const display = (v: unknown) => (isUnitCell(v) ? (v as { display?: string }).display : undefined);
const code = (v: unknown) => (isSolError(v) ? v.code : v);
const why = (v: unknown) => (isSolError(v) ? v.message : "");

/** A card with these numbers typed in, run on this demand. */
function card(demand: unknown[], typed: Record<string, number>, init: Record<string, unknown> = {}, wired: Record<string, unknown> = {}) {
  const n = new InventorySimulatorNode(init as never);
  Object.assign(n.literals, typed);
  const out = n.data({ demand: [demand], ...Object.fromEntries(Object.entries(wired).map(([k, v]) => [k, [v]])) });
  const col = (name: string) => (out.days as unknown as { columns: { name: string; values: unknown[]; unit?: { display?: string } }[] }).columns.find((c) => c.name === name)!;
  return { n, out, col };
}
const steady = Array<number>(60).fill(10);

describe("Inventory Simulator", () => {
  it("finds the textbook reorder point for a steady item: the lead time's demand", () => {
    const { out, n } = card(steady, { lead: 7, amount: 100 }, { goal: "cycles" });
    expect([out.reorder, out.filled, out.cycles]).toEqual([70, 1, 1]);
    expect(n.plotPoint).toBe(70);
    expect(n.plotStock).toHaveLength(60);
    expect(card(steady, { lead: 7, amount: 100, point: 60 }).out.filled).toBeLessThan(1);
  });

  it("shows each period: what came in, went out, was short and is still coming", () => {
    const { col } = card([10, 10, 10, 10], { lead: 2, amount: 30, point: 10, start: 20 });
    expect(col("Units Ordered").values).toEqual([0, 30, 0, 0]);
    expect(col("Units Received").values).toEqual([0, 0, 0, 30]);
    expect(col("Stock Left").values).toEqual([10, 0, -10, 10]);
    expect(col("Shortage").values).toEqual([0, 0, 10, 0]);
    expect(col("Stock on the Way").values).toEqual([0, 30, 30, 0]);
    const lost = card([10, 10, 10, 10], { lead: 2, amount: 30, point: 10, start: 20 }, { how: "lost" });
    expect(lost.col("Stock Left").values).toEqual([10, 0, 0, 20]);
    expect(lost.out.filled).toBe(0.75);
  });

  it("fills to a level, and orders only on the periods it checks", () => {
    const { col } = card(Array(9).fill(5), { lead: 1, max: 50, point: 50, review: 4 }, { mode: "upto" });
    expect(col("Units Ordered").values).toEqual([0, 0, 0, 0, 20, 0, 0, 0, 20]);
  });

  it("fills to one order quantity above the reorder point until it has a max", () => {
    const at = (typed: Record<string, number>, mode = "upto", wired = {}) => card(steady, { lead: 3, ...typed }, { mode }, wired).out;
    expect(at({ amount: 40, point: 30 })).toEqual(at({ max: 70, point: 30 }));
    // Finding the point too, the max moves with it.
    expect(card(steady, { lead: 3, amount: 40 }, { mode: "upto", goal: "cycles" }).out).toMatchObject({ reorder: 30, filled: 1 });
    expect(at({ amount: 40 }, "upto", { max: null })).toEqual(at({ amount: 40 }));
    // Each is unread where the other says how much to order.
    expect(at({ max: 70, amount: 0, point: 30 })).toEqual(at({ max: 70, point: 30 }));
    expect(at({ amount: 40, max: 5, point: 30 }, "fixed")).toEqual(at({ amount: 40, point: 30 }, "fixed"));
    expect(why(at({ max: 20, point: 30 }).reorder)).toBe("\"Reorder point\" can't be above \"Max stock\"");
    expect(code(at({ max: 0 }).reorder)).toBe("#DOMAIN!");
  });

  it("takes a list of past lead times in turn", () => {
    const { col } = card(Array(12).fill(10), { amount: 20, point: 20, start: 20 }, {}, { lead: [1, 3] });
    const at = (name: string) => col(name).values.flatMap((v, i) => (v ? [i] : []));
    expect(at("Units Ordered").slice(0, 2)).toEqual([0, 2]);
    expect(at("Units Received").slice(0, 2)).toEqual([1, 5]);
  });

  it("adds up the costs, and leaves the total blank until one is set", () => {
    expect(card(steady, { lead: 7, amount: 100, point: 70 }).out.cost).toBeNull();
    const { out, col } = card(steady, { lead: 7, amount: 100, point: 50, order_cost: 25, holding: 0.5, shortage: 3 });
    const sum = (name: string, f = (x: number) => x) => (col(name).values as number[]).reduce((a, v) => a + f(v), 0);
    expect(out.cost).toBeCloseTo(25 * (sum("Units Ordered") / 100) + 0.5 * sum("Stock Left", (v) => Math.max(0, v)) + 3 * sum("Shortage"), 9);
  });

  it("carries demand's unit and the costs' money, and refuses a mismatch", () => {
    const kg = steady.map((d) => qty(d, "kg"));
    const { out, col } = card(kg, { lead: 7, point: 70 }, {}, { amount: qty(100, "kg"), order_cost: qty(25, "usd"), holding: 0.5 });
    expect(display(out.average)).toBe("kg");
    expect(display(out.cost)).toBe("usd");
    expect(col("Stock Left").unit?.display).toBe("kg");
    expect(col("Stock Left").values).toEqual(card(steady, { lead: 7, point: 70, amount: 100 }).col("Stock Left").values);
    // A tonne is a thousand of demand's kilograms.
    expect(card(kg, { lead: 7, point: 70 }, {}, { amount: qty(0.1, "t") }).col("Stock Left").values).toEqual(col("Stock Left").values);
    expect(code(card(kg, { lead: 7 }, {}, { amount: qty(100, "km") }).out.reorder)).toBe("#UNIT!");
  });

  it("reads a time with a unit in the sales period", () => {
    const at = (salesPer: string, wired: Record<string, unknown>) => card(steady, { amount: 100 }, { salesPer }, wired).out;
    const same = (per: string, unit: unknown, plain: number) => expect(at(per, { lead: unit })).toEqual(at(per, { lead: plain }));
    same("day", qty(7, "day"), 7);
    same("day", qty(36, "h"), 2);
    same("week", qty(21, "day"), 3);
    same("month", qty(10, "day"), 1);
    expect(at("week", { lead: 1, review: qty(14, "day") }).reorder).toBe(at("week", { lead: 1, review: 2 }).reorder);
    expect(code(at("week", { lead: 1, review: qty(10, "day") }).reorder)).toBe("#VALUE!");
    expect(why(at("day", { lead: qty(7, "kg") }).reorder)).toContain("takes a time, such as 7 day, not kg");
  });

  it("a blank wired into a setting is the setting left out", () => {
    const typed = { lead: 7, amount: 100 };
    const bare = card(steady, typed).out;
    const blank = card(steady, { ...typed, point: 5, start: 5, review: 3, target: 0.2 }, {}, { point: null, start: null, review: null, target: null }).out;
    expect(blank).toEqual(bare);
  });

  it("says why it can't answer", () => {
    expect(why(card([5, null, 5], { lead: 1, amount: 10 }).out.days)).toContain("Number 2 in \"Daily demand\" is blank");
    expect(code(card([5, -1], { lead: 1, amount: 10 }).out.days)).toBe("#DOMAIN!");
    expect(code(card([solDate(45000)], { lead: 1, amount: 10 }).out.days)).toBe("#VALUE!");
    expect(code(card(steady, { lead: 1, amount: 0 }).out.days)).toBe("#DOMAIN!");
    expect(code(card(steady, { lead: 1, amount: 20, review: 1.5 }).out.days)).toBe("#VALUE!");
    expect(code(card(steady, { lead: 1, amount: 20, review: 0 }).out.days)).toBe("#DOMAIN!");
    expect(code(card(steady, { lead: 1, amount: 20, target: 95 }).out.days)).toBe("#DOMAIN!");
    // Filling to one week's demand can't cover a two-week wait.
    const short = card(steady, { lead: 14, max: 70 }, { mode: "upto" }).out.reorder;
    expect(code(short)).toBe("#SOLVE!");
    expect(why(short)).toContain("Raise \"Max stock\"");
  });

  it("is blank until it has a demand, a lead time and an order size", () => {
    const n = new InventorySimulatorNode();
    n.literals.lead = 7;
    expect(Object.values(n.data({ demand: [steady] }))).toEqual([null, null, null, null, null, null]);
    expect(n.plotStock).toBeNull();
  });

  it("keeps its rules through a save, and lists them in plain words", () => {
    const n = new InventorySimulatorNode({ how: "lost", goal: "cycles" });
    n.setRules({ mode: "upto", salesPer: "week" });
    const back = new InventorySimulatorNode(extractInit(n) as never);
    expect([back.mode, back.how, back.goal, back.salesPer]).toEqual(["upto", "lost", "cycles", "week"]);
    expect(["demand", "lead", "holding", "shortage", "review"].map((k) => back.inputs[k]!.label)).toEqual([
      "Weekly demand", "Lead time (weeks)", "Weekly storage cost per unit", "Shortage cost", "Check stock every [X] weeks"]);
    expect(back.outputs.days!.label).toBe("Weekly stock");
    const { days } = Object.assign(back, { literals: { lead: 1, amount: 40 } }).data({ demand: [steady] });
    expect((days as unknown as { columns: { name: string }[] }).columns.map((c) => c.name)).toEqual(back.frameShape("days")!.columns.map((c) => c.name));
    const said = (given: boolean) => inventoryRuleSteps(n, given).map((s) => `${s.name}: ${s.value}`);
    expect(said(false)).toEqual(["Sales period length: week", "Order size: refill to max stock", "Out-of-stock outcome: lost sale", "In-stock rate measure: on-time restocks"]);
    expect(said(true)).toHaveLength(3);
  });
});

describe("the Inventory formulas and cards carry units", () => {
  const run = (expr: string, inputs: Record<string, unknown>) =>
    (new ExpressionNode({ expr }) as unknown as { data: (i: Record<string, unknown[]>) => { result: unknown } })
      .data(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, [v]]))).result;

  it("a stock level comes back in demand's unit, and an order quantity from money per unit", () => {
    const d = qty(100, "kg"), s = qty(20, "kg");
    const point = run("REORDERPOINT(d, s, 9, 0.95)", { d, s }) as { value: number };
    expect(display(point)).toBe("kg");
    expect(point.value).toBeCloseTo(998.691, 2);
    const q = run("ORDERQUANTITY(d, k, h / one)", { d, k: qty(50, "usd"), h: qty(2, "usd"), one: qty(1, "kg") }) as { value: number; dim: unknown };
    expect(q.value).toBeCloseTo(70.7107, 4);
    expect(q.dim).toEqual((d as { dim: unknown }).dim);
    expect(code(run("SAFETYSTOCK(d, s, l, 0.95)", { d, s, l: qty(9, "day") }))).toBe("#UNIT!");
    expect(code(run("REORDERPOINT(d, s, 9, 0.95)", { d, s: qty(3, "km") }))).toBe("#UNIT!");
  });

  it("the cards carry them too, and read a lead time in days", () => {
    const at = (inputs: Record<string, unknown>) => new ReorderPointNode().data(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, [v]])));
    const stock = { average_demand: qty(100, "kg"), demand_stdev: qty(20, "kg"), lead_time: qty(216, "h") };
    const { reorder, safety } = at(stock) as unknown as Record<string, { value: number }>;
    expect([display(reorder), Number(reorder!.value.toFixed(3))]).toEqual(["kg", 998.691]);
    expect([display(safety), Number(safety!.value.toFixed(3))]).toEqual(["kg", 98.691]);
    expect(code(at({ ...stock, lead_time: qty(9, "kg") }).safety)).toBe("#UNIT!");
    expect(code(at({ ...stock, demand_stdev: qty(3, "km") }).reorder)).toBe("#UNIT!");
  });
});

describe("the stock formulas' cards", () => {
  const ask = (n: { literals: Record<string, number>; data: (i: Record<string, unknown[]>) => Record<string, unknown> }, typed: Record<string, number>, wired: Record<string, unknown> = {}) => {
    Object.assign(n.literals, typed);
    return n.data(Object.fromEntries(Object.entries(wired).map(([k, v]) => [k, [v]])));
  };

  it("Reorder Point answers with its safety stock, at 95% until told otherwise", () => {
    const out = ask(new ReorderPointNode() as never, { average_demand: 100, demand_stdev: 20, lead_time: 9 }) as Record<string, number>;
    expect(out.safety).toBeCloseTo(98.6912, 4);
    expect(out.reorder).toBeCloseTo(998.6912, 4);
    // z(0.95) × √(9 × 400 + 10000 × 4)
    expect((ask(new ReorderPointNode() as never, { average_demand: 100, demand_stdev: 20, lead_time: 9, lead_time_stdev: 2 }) as Record<string, number>).safety).toBeCloseTo(343.4555, 3);
  });

  it("Reorder Point's distribution answers as the formula's, saves, and keeps units", () => {
    const n = new ReorderPointNode({ demandDistribution: "gamma" });
    const typed = { average_demand: 100, demand_stdev: 20, lead_time: 9 };
    const formula = (new ExpressionNode({ expr: 'REORDERPOINT(100, 20, 9, 0.95, 0, "gamma")' }) as unknown as { data: (i: object) => { result: number } }).data({}).result;
    expect(ask(n as never, typed).reorder).toBe(formula);
    expect(new ReorderPointNode(extractInit(n) as never).demandDistribution).toBe("gamma");
    const kg = ask(new ReorderPointNode({ demandDistribution: "gamma" }) as never, { lead_time: 9 }, { average_demand: qty(100, "kg"), demand_stdev: qty(20, "kg") }).reorder as { value: number };
    expect(display(kg)).toBe("kg");
    expect(kg.value).toBeCloseTo(formula, 6);
  });

  it("a column of items answers an item at a time, a blank one blank", () => {
    const out = ask(new ReorderPointNode() as never, { demand_stdev: 0, in_stock_rate: 0.9 }, { average_demand: [10, 20, null], lead_time: [3, 4, 5] });
    expect(out.reorder).toEqual([30, 80, null]);
    expect(ask(new OrderQuantityNode() as never, { order_cost: 20, storage_cost: 30 }, { demand: [300, 1200] }).result).toEqual([20, 40]);
  });

  it("is blank until its numbers are in, and a blank setting is its default", () => {
    expect(ask(new ReorderPointNode() as never, { average_demand: 10 })).toEqual({ reorder: null, safety: null });
    expect(ask(new OrderQuantityNode() as never, {})).toEqual({ result: null });
    expect(ask(new OneTimeOrderNode() as never, {})).toEqual({ result: null });
    const typed = { average_demand: 100, demand_stdev: 20, lead_time: 9 };
    expect(ask(new ReorderPointNode() as never, typed, { in_stock_rate: null, lead_time_stdev: null })).toEqual(ask(new ReorderPointNode() as never, typed));
  });

  it("One-Time Order weighs a missed sale against a leftover", () => {
    // (10 − 4) ÷ (10 − 2) = 0.75
    expect(ask(new OneTimeOrderNode() as never, { expected_demand: 100, demand_stdev: 20, price: 10, cost: 4, leftover_value: 2 }).result as number).toBeCloseTo(113.4898, 4);
    expect(why(ask(new OneTimeOrderNode() as never, { expected_demand: 100, demand_stdev: 20, price: 10, cost: 12 }).result)).toContain("less than the price");
  });
});
