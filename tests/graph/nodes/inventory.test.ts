// [[B15]] leanCore, [[inventory-pack#Inventory Simulator]]
import { describe, it, expect } from "vitest";
import { InventorySimulatorNode } from "../../../src/graph/nodes/inventory";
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
    expect(col("You Ordered").values).toEqual([0, 30, 0, 0]);
    expect(col("You Received").values).toEqual([0, 0, 0, 30]);
    expect(col("Stock Left").values).toEqual([10, 0, -10, 10]);
    expect(col("Ran Short By").values).toEqual([0, 0, 10, 0]);
    expect(col("On the Way").values).toEqual([0, 30, 30, 0]);
    const lost = card([10, 10, 10, 10], { lead: 2, amount: 30, point: 10, start: 20 }, { how: "lost" });
    expect(lost.col("Stock Left").values).toEqual([10, 0, 0, 20]);
    expect(lost.out.filled).toBe(0.75);
  });

  it("fills to a level, and orders only on the periods it checks", () => {
    const { col } = card(Array(9).fill(5), { lead: 1, amount: 50, point: 50, review: 4 }, { mode: "upto" });
    expect(col("You Ordered").values).toEqual([0, 0, 0, 0, 20, 0, 0, 0, 20]);
  });

  it("takes a list of past lead times in turn", () => {
    const { col } = card(Array(12).fill(10), { amount: 20, point: 20, start: 20 }, {}, { lead: [1, 3] });
    const at = (name: string) => col(name).values.flatMap((v, i) => (v ? [i] : []));
    expect(at("You Ordered").slice(0, 2)).toEqual([0, 2]);
    expect(at("You Received").slice(0, 2)).toEqual([1, 5]);
  });

  it("adds up the costs, and leaves the total blank until one is set", () => {
    expect(card(steady, { lead: 7, amount: 100, point: 70 }).out.cost).toBeNull();
    const { out, col } = card(steady, { lead: 7, amount: 100, point: 50, order_cost: 25, holding: 0.5, shortage: 3 });
    const sum = (name: string, f = (x: number) => x) => (col(name).values as number[]).reduce((a, v) => a + f(v), 0);
    expect(out.cost).toBeCloseTo(25 * (sum("You Ordered") / 100) + 0.5 * sum("Stock Left", (v) => Math.max(0, v)) + 3 * sum("Ran Short By"), 9);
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
    expect(code(card(steady, { amount: 100 }, {}, { lead: qty(7, "day") }).out.reorder)).toBe("#UNIT!");
  });

  it("says why it can't answer", () => {
    expect(why(card([5, null, 5], { lead: 1, amount: 10 }).out.days)).toContain("Number 2 in \"Units sold per day\" is blank");
    expect(code(card([5, -1], { lead: 1, amount: 10 }).out.days)).toBe("#DOMAIN!");
    expect(code(card([solDate(45000)], { lead: 1, amount: 10 }).out.days)).toBe("#VALUE!");
    expect(code(card(steady, { lead: 1, amount: 0 }).out.days)).toBe("#DOMAIN!");
    expect(code(card(steady, { lead: 1, amount: 20, review: 1.5 }).out.days)).toBe("#DOMAIN!");
    expect(code(card(steady, { lead: 1, amount: 20, target: 95 }).out.days)).toBe("#DOMAIN!");
    // Filling to one week's demand can't cover a two-week wait.
    const short = card(steady, { lead: 14, amount: 70 }, { mode: "upto" }).out.reorder;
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
    expect(n.inputs.amount!.label).toBe("Max stock");
    const back = new InventorySimulatorNode(extractInit(n) as never);
    expect([back.mode, back.how, back.goal, back.salesPer, back.inputs.amount!.label]).toEqual(["upto", "lost", "cycles", "week", "Max stock"]);
    expect(["demand", "lead", "holding", "shortage", "review"].map((k) => back.inputs[k]!.label)).toEqual([
      "Units sold per week", "Delivery time (weeks)", "Cost to store a unit per week", "Cost per unit you're short", "Check stock every (weeks)"]);
    expect(back.outputs.days!.label).toBe("Stock week by week");
    const { days } = Object.assign(back, { literals: { lead: 1, amount: 40 } }).data({ demand: [steady] });
    expect((days as unknown as { columns: { name: string }[] }).columns.map((c) => c.name)).toEqual(back.frameShape("days")!.columns.map((c) => c.name));
    n.literals.amount = 900;
    n.literals.target = 0.99;
    const said = (wired: string[] = []) => inventoryRuleSteps(n, new Set(wired)).map((s) => `${s.name}: ${s.value}`);
    expect(said()).toEqual(["Order size: fill up to 900", "Stock checks: every week", "When you run out: customers leave", "How often to be in stock: 99% of deliveries"]);
    expect(said(["point"])).toHaveLength(3);
  });
});

describe("the Inventory formulas carry units", () => {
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
});
