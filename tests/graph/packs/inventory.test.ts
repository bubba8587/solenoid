// [[B15]] leanCore, [[inventory-pack#The stock nodes and their functions]]
import { describe, it, expect } from "vitest";
import { INVENTORY_PACK } from "../../../src/graph/packs/inventory";
import { auditPackNodes, evalPackFormula } from "../../../src/graph/packs/formulaTestKit";
import { isSolError } from "../../../src/graph/errorValue";
import { ExpressionNode } from "../../../src/graph/nodeClasses";

const num = (src: string) => evalPackFormula(src) as number;
const code = (src: string) => { const v = evalPackFormula(src); return isSolError(v) ? v.code : v; };

describe("the Inventory pack's formulas", () => {
  it("every card is a direct card, placeable and off by default", () => {
    expect(auditPackNodes(INVENTORY_PACK)).toEqual([]);
    expect((INVENTORY_PACK.nodes ?? []).filter((n) => n.entry.create() instanceof ExpressionNode)).toEqual([]);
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

  it("a gamma demand is the gamma quantile at the same mean and spread", () => {
    // Mean 900 and standard deviation 60: shape 225, scale 4.
    expect(num('REORDERPOINT(100, 20, 9, 0.95, 0, "gamma")')).toBeCloseTo(num("GAMMA.INV(0.95, 225, 4)"), 6);
    expect(num('REORDERPOINT(100, 20, 9, 0.95, 2, "Gamma") - SAFETYSTOCK(100, 20, 9, 0.95, 2, "Gamma")')).toBeCloseTo(900, 6);
    // Lumpy sales need more room at a high target.
    expect(num('REORDERPOINT(1.57, 3.45, 10, 0.99, 0, "gamma")')).toBeGreaterThan(num("REORDERPOINT(1.57, 3.45, 10, 0.99)") + 9);
    // A quantity in thousandths answers the same, however large.
    expect(num('REORDERPOINT(1.57e9, 3.45e9, 10, 0.99, 0, "gamma") / 1e9')).toBeCloseTo(num('REORDERPOINT(1.57, 3.45, 10, 0.99, 0, "gamma")'), 6);
    // Demand that never varies, or hardly does, is the normal answer.
    expect(num('REORDERPOINT(40, 0, 7, 0.95, 0, "gamma")')).toBe(280);
    for (const sd of [0.12, 0.13]) expect(num(`REORDERPOINT(40, ${sd}, 7, 0.95, 0, "gamma")`)).toBeCloseTo(num(`REORDERPOINT(40, ${sd}, 7, 0.95)`), 2);
    expect(num('REORDERPOINT(0, 3, 7, 0.95, 0, "gamma")')).toBe(0);
    expect(num('REORDERPOINT(100, 20, 9, 0.95, 0, "normal")')).toBe(num("REORDERPOINT(100, 20, 9, 0.95)"));
    expect(code('REORDERPOINT(100, 20, 9, 0.95, 0, "poisson")')).toBe("#VALUE!");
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
});
