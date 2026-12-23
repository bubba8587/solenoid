// [[B15]] leanCore, [[inventory-pack#Reorder Planner]]
import { describe, it, expect } from "vitest";
import { InventorySimulatorNode, ReorderPlannerNode } from "../../../src/graph/nodes/inventory";
import { isSolError, type SolError } from "../../../src/graph/errorValue";
import type { FrameColType, FrameValue } from "../../../src/graph/frame";
import { fromUnit } from "../../../src/graph/unitValue";
import { fcUnitToUnit } from "../../../src/graph/dimension";
import { isSolDate, solDate } from "../../../src/graph/dateValue";

type Cells = unknown[];
const table = (cols: Record<string, Cells>, types: Record<string, FrameColType> = {}): FrameValue => ({
  __frame: true,
  columns: Object.entries(cols).map(([name, values]) => ({
    name, values, type: types[name] ?? (values.every((v) => v === null || typeof v === "number") ? "number" : "string"),
  })),
}) as FrameValue;
const DAY0 = 46000;
/** One sale a day, the quantities in order. */
const salesOf = (by: Record<string, number[]>): FrameValue => {
  const rows = Object.entries(by).flatMap(([p, q]) => q.map((n, i) => ({ p, d: DAY0 + i, n })));
  return table({ Date: rows.map((r) => r.d), Product: rows.map((r) => r.p), Quantity: rows.map((r) => r.n) }, { Date: "date" });
};
const steady = (n: number, days = 100) => Array.from({ length: days }, () => n);

function run(products: FrameValue, sales: FrameValue, set: { lit?: Record<string, number>; str?: Record<string, string>; wired?: Record<string, unknown> } = {}) {
  const node = new ReorderPlannerNode();
  Object.assign(node.literals, set.lit);
  Object.assign(node.stringLiterals, set.str);
  const out = node.data({ products: [products], sales: [sales], ...Object.fromEntries(Object.entries(set.wired ?? {}).map(([k, v]) => [k, [v]])) });
  return { node, ...out };
}
/** The order list as rows by product, dates as days after the last sale. */
function rows(orders: unknown, last = DAY0 + 99): Record<string, Record<string, unknown>> {
  if (isSolError(orders)) throw new Error(`${orders.code}: ${orders.message}`);
  const f = orders as FrameValue;
  const at = f.columns.findIndex((c) => c.name === "Product");
  return Object.fromEntries(f.columns[at]!.values.map((p, i) => [String(p), Object.fromEntries(f.columns.map((c) => {
    const v = c.values[i] as unknown;
    return [c.name, c.type === "date" && v !== null ? (isSolDate(v) ? v.__date : Number(v)) - last : v];
  }))]));
}
const names = (orders: unknown) => (orders as FrameValue).columns.find((c) => c.name === "Product")!.values;
const why = (v: unknown) => (isSolError(v) ? `${v.code} ${(v as SolError).message}` : `no error: ${JSON.stringify(v)?.slice(0, 200)}`);

describe("Reorder Planner", () => {
  it("covers the wait plus a day, then a coverage of sales on top", () => {
    // 2 a day, 9 days' wait: 10 days hold 20. At 20, order 20 + 30 × 2 − 20 = 60.
    const { orders, count, total } = run(table({ Product: ["Bell"], "In Stock": [20], "Lead Time": [9], Cost: [5] }), salesOf({ Bell: steady(2) }), { str: { cost: "Cost" } });
    expect(rows(orders).Bell).toMatchObject({
      Status: "Order today", "Daily Demand": 2, "Days Left": 10, "Run-Out Date": 10, "Reorder Point": 20, "Order Date": 0, "Order Quantity": 60, "Order Cost": 300,
    });
    expect([count, total]).toEqual([1, 300]);
  });

  it("says when stock runs out before a delivery could arrive, and when the next order is due", () => {
    const { orders, count } = run(
      table({ Product: ["Fine", "Late"], "In Stock": [50, 10], "Lead Time": [9, 9] }), salesOf({ Fine: steady(2), Late: steady(2) }));
    expect(names(orders)).toEqual(["Late", "Fine"]);
    const r = rows(orders);
    expect(r.Late).toMatchObject({ Status: "Urgent order", "Days Left": 5, "Order Quantity": 70, "Order Cost": null });
    expect(r.Fine).toMatchObject({ Status: "Enough stock", "Days Left": 25, "Order Date": 15, "Order Quantity": 0 });
    expect(count).toBe(1);
  });

  it("counts what is on the way and rounds up to full cases", () => {
    const products = table({ Product: ["Bell", "Horn"], "In Stock": [5, 5], Coming: [30, 5], Box: [24, 24], "Lead Time": [9, 9] });
    const r = rows(run(products, salesOf({ Bell: steady(2), Horn: steady(2) }), { str: { incoming: "Coming", case: "Box" } }).orders);
    expect(r.Bell).toMatchObject({ Status: "Enough stock", "Days Left": 17 });
    expect(r.Horn!["Order Quantity"]).toBe(72);
  });

  it("learns from the product's own bursts, where an average would run short", () => {
    // Ten every tenth day: 1 a day on average, and any 5 days hold 0 or 10.
    const bursts = Array.from({ length: 100 }, (_, i) => (i % 10 === 0 ? 10 : 0));
    const r = rows(run(table({ Product: ["Helmet"], "In Stock": [40], "Lead Time": [4] }), salesOf({ Helmet: bursts })).orders);
    expect(r.Helmet!["Reorder Point"]).toBe(10);
  });

  it("starts a product's history at its first sale, or the days asked for", () => {
    // 1 a day for 90 days, then 5 a day for 10.
    const sales = salesOf({ Bell: [...steady(1, 90), ...steady(5, 10)] });
    const stock = table({ Product: ["Bell"], "In Stock": [500], "Lead Time": [2] });
    expect(rows(run(stock, sales).orders).Bell!["Daily Demand"]).toBeCloseTo(1.4, 9);
    expect(rows(run(stock, sales, { lit: { history: 10 } }).orders).Bell!["Daily Demand"]).toBe(5);
    const late = table({ Date: [DAY0, DAY0 + 90, DAY0 + 99], Product: ["Other", "New", "New"], Quantity: [1, 5, 5] }, { Date: "date" });
    expect(rows(run(table({ Product: ["New"], "In Stock": [9], "Lead Time": [2] }), late).orders).New!["Daily Demand"]).toBe(1);
  });

  it("names what it can't judge instead of guessing", () => {
    const products = table({ Product: ["NoStock", "NoLead", "Young", "Dead"], "In Stock": [null, 5, 5, 5], "Lead Time": [5, null, 200, 5] });
    const { orders, count, node } = run(products, salesOf({ NoStock: steady(1), NoLead: steady(1), Young: steady(1), Ghost: steady(1) }));
    const r = rows(orders);
    expect(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [v.Status, v["Order Quantity"]]]))).toEqual({
      NoStock: ["Missing stock count", null], NoLead: ["Missing lead time", null], Young: ["Short sales history", null], Dead: ["No sales", 0],
    });
    expect(count).toBe(0);
    expect(node.cachedUnlisted).toBe(1);
  });

  it("reads a return as a sale undone, and leaves out sales after the count", () => {
    const sales = table({ Date: [DAY0, DAY0 + 1, DAY0 + 9, DAY0 + 20], Product: ["Bell", "Bell", "Bell", "Bell"], Quantity: [10, -5, 5, 99] }, { Date: "date" });
    const r = rows(run(table({ Product: ["bell "], "In Stock": [9], "Lead Time": [2] }), sales, { wired: { today: solDate(DAY0 + 9) } }).orders);
    expect(r["bell "]!["Daily Demand"]).toBe(1);
  });

  it("carries the stock's unit and a price per unit, and reads a wait with a unit", () => {
    const products = table({ Product: ["Beans"], "In Stock": [20], "Lead Time": [1], Price: [4] });
    products.columns[1]!.unit = { display: "kg" } as never;
    products.columns[2]!.unit = { display: "wk" } as never;
    const { orders, total } = run(products, salesOf({ Beans: steady(2) }), { str: { cost: "Price" } });
    const f = orders as FrameValue;
    const at = (n: string) => f.columns.find((c) => c.name === n)!;
    expect([at("Reorder Point").values[0], (at("Reorder Point").unit as { display?: string }).display]).toEqual([16, "kg"]);
    expect(at("Status").values[0]).toBe("Enough stock");
    expect(total).toBe(0);
    expect(why(run(products, salesOf({ Beans: steady(2) }), { wired: { cover: fromUnit(3, fcUnitToUnit("kg")!, "kg") } }).orders)).toContain("#UNIT!");
  });

  it("refuses what it can't read, by name", () => {
    const ok = table({ Product: ["Bell"], "In Stock": [20], "Lead Time": [9] }), sales = salesOf({ Bell: steady(2) });
    expect(why(run(ok, sales, { str: { stock: "On Hand" } }).orders)).toContain('"Products" has no "On Hand" column. Pick your "In stock" column');
    expect(why(run(table({ Product: ["Bell", "bell"], "In Stock": [1, 2], "Lead Time": [9, 9] }), sales).orders)).toContain("twice");
    expect(why(run(table({ Product: ["Bell"], "In Stock": ["lots"], "Lead Time": [9] }), sales).orders)).toContain("In Stock for Bell is lots, not a number");
    expect(why(run(table({ Product: ["Bell"], "In Stock": [1], "Lead Time": [-1] }), sales).orders)).toContain("below 0");
    expect(why(run(ok, sales, { lit: { target: 95 } }).orders)).toContain("0.95 for 95%");
    expect(new ReorderPlannerNode().data({ products: [ok] })).toEqual({ orders: null, count: null, total: null });
  });

  it("holds up on years it hasn't seen, for steady and for bulk sellers", () => {
    const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const kinds: Record<string, (r: () => number) => number> = {
      steady: (r) => 8 + Math.floor(r() * 5),
      bulk: (r) => (r() < 0.2 ? [4, 6, 12][Math.floor(r() * 3)]! : 0),
    };
    for (const [kind, day] of Object.entries(kinds)) {
      let onTime = 0;
      const tries = 6;
      for (let t = 1; t <= tries; t++) {
        const r = rng(t * 7919);
        const year = Array.from({ length: 365 }, () => day(r)), later = Array.from({ length: 2000 }, () => day(r));
        const planned = rows(run(table({ Product: ["A"], "In Stock": [0], "Lead Time": [10] }), salesOf({ A: year })).orders, DAY0 + 364).A!;
        const sim = new InventorySimulatorNode();
        Object.assign(sim.literals, { point: planned["Reorder Point"], amount: Math.ceil((planned["Daily Demand"] as number) * 30) });
        onTime += (sim.data({ demand: [later], lead: [10] }).cycles as number) / tries;
      }
      expect(onTime, kind).toBeGreaterThan(0.9);
    }
  });
});
