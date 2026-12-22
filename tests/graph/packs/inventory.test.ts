// [[B15]] leanCore, [[inventory-pack#The formulas]]
import { describe, it, expect } from "vitest";
import { INVENTORY_PACK, INVENTORY_FORMULAS } from "../../../src/graph/packs/inventory";
import { auditFormulaPack, entryByType, evalFormula, evalPackFormula } from "../../../src/graph/packs/formulaTestKit";
import { isSolError } from "../../../src/graph/errorValue";

const num = (src: string) => evalPackFormula(src) as number;
const code = (src: string) => { const v = evalPackFormula(src); return isSolError(v) ? v.code : v; };

describe("the Inventory pack's formulas", () => {
  it("every formula card compiles and is well-formed", () => {
    expect(auditFormulaPack(INVENTORY_FORMULAS)).toEqual([]);
    expect(INVENTORY_PACK.defaultActive).toBe(false);
  });

  it("safety stock is z times the spread of demand over the lead time", () => {
    // z(0.95) = 1.644854; √(9 × 20²) = 60.
    expect(num("SAFETYSTOCK(100, 20, 9, 0.95)")).toBeCloseTo(98.6912, 4);
    // A lead time that varies by 2 periods: √(9 × 400 + 10000 × 4) = 208.806.
    expect(num("SAFETYSTOCK(100, 20, 9, 0.95, 2)")).toBeCloseTo(343.4557, 3);
    expect(num("SAFETYSTOCK(100, 20, 9, 0.5)")).toBeCloseTo(0, 9);
  });

  it("a reorder point is the lead time's demand plus that safety stock", () => {
    expect(num("REORDERPOINT(100, 20, 9, 0.95, 2) - SAFETYSTOCK(100, 20, 9, 0.95, 2)")).toBeCloseTo(900, 9);
    expect(num("REORDERPOINT(40, 0, 7, 0.95)")).toBe(280);
  });

  it("the order quantity balances ordering against holding", () => {
    expect(num("ORDERQUANTITY(1200, 50, 2)")).toBeCloseTo(244.949, 3);
    // At the best quantity the year's ordering and holding costs are equal.
    const q = num("ORDERQUANTITY(1200, 50, 2)");
    expect((1200 / q) * 50).toBeCloseTo((q / 2) * 2, 9);
  });

  it("a one-time order stocks to the share a missed sale outweighs a leftover", () => {
    // (10 − 4) ÷ (10 − 2) = 0.75, z = 0.67449.
    expect(num("ONETIMEORDER(100, 20, 10, 4, 2)")).toBeCloseTo(113.4898, 4);
    expect(num("ONETIMEORDER(100, 20, 10, 5)")).toBeCloseTo(100, 9);
    expect(num("ONETIMEORDER(1, 100, 10, 9)")).toBe(0);
  });

  it("answers a list one item at a time, and blanks as blanks", () => {
    expect(evalPackFormula("ROUND(REORDERPOINT(d, 0, l, 0.9), 0)", { d: [10, 20, null], l: [3, 4, 5] })).toEqual([30, 80, null]);
  });

  it("refuses what it can't answer, saying why", () => {
    expect(code("SAFETYSTOCK(100, 20, 9, 95)")).toBe("#DOMAIN!");
    expect(code("REORDERPOINT(100, -1, 9, 0.95)")).toBe("#DOMAIN!");
    expect(code("ORDERQUANTITY(1200, 50, 0)")).toBe("#DIV/0!");
    expect(code("ONETIMEORDER(100, 20, 10, 12)")).toBe("#DOMAIN!");
    expect(code('ORDERQUANTITY("many", 50, 2)')).toBe("#VALUE!");
  });

  it("each card answers as its function does", () => {
    const at = { average_units_sold: 14, units_sold_stdev: 6, delivery_time: 5, in_stock_rate: 0.95, delivery_stdev: 0 };
    expect(evalFormula(entryByType(INVENTORY_FORMULAS, "inv-reorder-point"), at)).toBe(num("REORDERPOINT(14, 6, 5, 0.95)"));
    expect(evalFormula(entryByType(INVENTORY_FORMULAS, "inv-order-quantity"), { units_sold: 900, order_cost: 30, storage_cost: 4 })).toBe(num("ORDERQUANTITY(900, 30, 4)"));
  });
});
