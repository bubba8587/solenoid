// [[B15]] leanCore, [[distribution-pack#Distribution Plan]]
import { describe, it, expect } from "vitest";
import { DistributionPlanNode, LocationBoardNode, LocationNeedsNode } from "../../../src/graph/nodes/distributionPlan";
import { isSolError, type SolError } from "../../../src/graph/errorValue";
import type { FrameColType, FrameValue } from "../../../src/graph/frame";
import type { LocationBoardPayload, ChartValue } from "../../../src/graph/chartValue";
import { isSolDate, solDate } from "../../../src/graph/dateValue";
import { hasVolatileDates } from "../../../src/graph/volatileDates";

type Cells = unknown[];
const DATES = new Set(["Need By", "Arrived"]);
const table = (cols: Record<string, Cells>): FrameValue => ({
  __frame: true,
  columns: Object.entries(cols).map(([name, values]) => ({
    name, values, type: (DATES.has(name) ? "date" : values.every((v) => v === null || typeof v === "number") ? "number" : "string") as FrameColType,
  })),
}) as FrameValue;
const TODAY = 46000;
/** A table from rows, a column per name. */
const from = (names: string[], rows: Cells[]) => table(Object.fromEntries(names.map((n, i) => [n, rows.map((r) => r[i])])));
const needsOf = (...rows: [string, number | null, string, number | null][]) => from(["Location", "Need By", "Item", "Quantity"], rows);
const stockOf = (...rows: [string, number | null, number | null, number | null][]) => from(["Item", "In Stock", "Coming", "Lead"], rows);
const shipped = (...rows: [string, string, number, number | null][]) => from(["Location", "Item", "Quantity", "Arrived"], rows);

/** Runs a plan with 3 days' shipping and 10 days' cushion, so a send by date is 13 days before the need. */
function plan(needs: FrameValue, set: { stock?: FrameValue; shipments?: FrameValue; str?: Record<string, string>; lit?: Record<string, number>; today?: number } = {}) {
  const node = new DistributionPlanNode();
  Object.assign(node.literals, { shipping: 3, cushion: 10 }, set.lit);
  Object.assign(node.stringLiterals, set.stock ? { onOrder: "Coming", lead: "Lead" } : {}, set.shipments ? { arrived: "Arrived" } : {}, set.str);
  const out = node.data({
    needs: [needs], today: [solDate(set.today ?? TODAY)],
    ...(set.stock ? { stock: [set.stock] } : {}), ...(set.shipments ? { shipments: [set.shipments] } : {}),
  });
  return { node, ...out };
}
/** A table's rows, dates as days from TODAY. */
function rows(v: unknown): Record<string, unknown>[] {
  if (isSolError(v)) throw new Error(`${v.code}: ${v.message}`);
  const f = v as FrameValue;
  return (f.columns[0]?.values ?? []).map((_, i) => Object.fromEntries(f.columns.map((c) => {
    const x = c.values[i] as unknown;
    return [c.name, c.type === "date" && x !== null ? (isSolDate(x) ? x.__date : Number(x)) - TODAY : x];
  })));
}
const why = (v: unknown) => (isSolError(v) ? `${v.code} ${(v as SolError).message}` : `no error: ${JSON.stringify(v)?.slice(0, 200)}`);
const far = TODAY + 100;

describe("Location Needs", () => {
  const places = from(["Location", "Need By", "Type"], [["Oak", far, "Large"], ["Elm", far, "Small"]]);
  const make = (kit: FrameValue, str: Record<string, string> = { type: "Type", goesTo: "Goes To" }, locations = places) => {
    const node = new LocationNeedsNode();
    Object.assign(node.stringLiterals, str);
    return { node, ...node.data({ locations: [locations], kit: [kit] }) };
  };

  it("gives every location the kit, a type its own items, and a named location its extras, added up", () => {
    const kit = from(["Item", "Quantity", "Goes To", "Supplier"], [
      ["Fork", 100, "", "Ace"], ["Oven", 1, "large", "Hot"], ["Fork", 20, "Elm", "Ace"], ["Sign", 1, "", "Bo"], ["Sign", -1, "Oak", "Bo"],
    ]);
    const { needs, node } = make(kit);
    expect(rows(needs).map((r) => [r.Location, r.Item, r.Quantity, r.Supplier, r.Type, r["Need By"]])).toEqual([
      ["Oak", "Fork", 100, "Ace", "Large", 100], ["Oak", "Oven", 1, "Hot", "Large", 100],
      ["Elm", "Fork", 120, "Ace", "Small", 100], ["Elm", "Sign", 1, "Bo", "Small", 100],
    ]);
    expect((needs as FrameValue).columns.map((c) => c.name)).toEqual(["Location", "Need By", "Type", "Item", "Quantity", "Supplier"]);
    expect(node.cachedUnmatched).toBe(0);
  });

  it("counts kit rows that go to nobody, and refuses what it can't read", () => {
    expect(make(from(["Item", "Quantity", "Goes To"], [["Fork", 1, "Larg"]])).node.cachedUnmatched).toBe(1);
    expect(why(make(from(["Item", "Quantity"], [["Fork", null]]), {}).needs)).toMatch(/#VALUE! Fork has no Quantity/);
    expect(why(make(from(["Item", "Quantity"], [["Fork", 1]]), {}, from(["Location"], [["Oak"], ["oak "]])).needs)).toMatch(/#VALUE! oak {2}is in "Locations" twice/);
    expect(why(make(from(["Item", "Quantity"], [["Fork", 1]]), { goesTo: "Who" }).needs)).toMatch(/#REF!.*no "Who" column/);
  });
});

describe("Distribution Plan", () => {
  it("splits a need by where it is: on site, on the way, in stock, on order, still to order", () => {
    const { plan: p } = plan(needsOf(["Oak", far, "Chair", 20]), {
      stock: stockOf(["Chair", 4, 5, 12]), shipments: shipped(["Oak", "Chair", 6, TODAY - 1], ["Oak", "Chair", 3, TODAY + 2]),
    });
    expect(rows(p)).toEqual([{
      Location: "Oak", "Need By": 100, Item: "Chair", Quantity: 20, Status: "To order",
      "On Site": 6, "On the Way": 3, "To Send": 4, "On Order": 5, "To Order": 2, "Send By": 87, "Order By": 75,
    }]);
  });

  it("gives short stock to the location that needs it first, whatever the row order", () => {
    const { plan: p, orders } = plan(needsOf(["Late Lane", TODAY + 90, "Fork", 50], ["Soon St", TODAY + 40, "Fork", 50], ["Undated", null, "Fork", 10]), {
      stock: stockOf(["Fork", 60, 0, 5]),
    });
    expect(rows(p).map((r) => [r.Location, r["To Send"], r["To Order"]])).toEqual([["Soon St", 50, 0], ["Late Lane", 10, 40], ["Undated", 0, 10]]);
    expect(rows(orders)).toEqual([{ Item: "Fork", "In Stock": 60, Coming: 0, Lead: 5, "Order Quantity": 50, "Order By": 72, Locations: 2 }]);
  });

  it("is at risk once it's into the cushion, and late once it can't arrive in time", () => {
    const at = (due: number, more: Parameters<typeof plan>[1]) => rows(plan(needsOf(["Oak", TODAY + due, "Fork", 1]), more).plan)[0]!.Status;
    const send = { stock: stockOf(["Fork", 1, 0, 0]) };
    // Shipping takes 3 days and the cushion is 10.
    expect([13, 12, 3, 2].map((d) => at(d, send))).toEqual(["To send", "At risk", "At risk", "Late"]);
    const buy = { stock: stockOf(["Fork", 0, 0, 5]) };
    expect([18, 17, 8, 7].map((d) => at(d, buy))).toEqual(["To order", "At risk", "At risk", "Late"]);
    // On the way: its arrival date decides, or the need-by date while it has none.
    const moving = (eta: number | null) => ({ shipments: shipped(["Oak", "Fork", 1, eta]) });
    expect([at(5, moving(TODAY + 5)), at(5, moving(TODAY + 6))]).toEqual(["On the way", "Late"]);
    expect([10, 9, 0, -1].map((d) => at(d, moving(null)))).toEqual(["On the way", "At risk", "At risk", "Late"]);
    // What's on site is never late.
    expect(at(-50, { shipments: shipped(["Oak", "Fork", 1, TODAY - 60]) })).toBe("On site");
  });

  it("a location is as ready as its worst item", () => {
    const { locations, complete, atRisk, late, node } = plan(needsOf(["Oak", far, "Fork", 1], ["Oak", far, "Oven", 1], ["Elm", TODAY + 5, "Fork", 1], ["Ash", TODAY + 1, "Fork", 2]), {
      shipments: shipped(["Oak", "Fork", 1, TODAY], ["Ash", "Fork", 2, TODAY - 3]),
    });
    expect(rows(locations).map((r) => [r.Location, r.Status, r["Share On Site"], r.Items, r["On Site"], r["To Order"], r["At Risk"], r["Order By"]])).toEqual([
      ["Ash", "On site", 1, 1, 1, 0, 0, null], ["Elm", "At risk", 0, 1, 0, 0, 1, -8], ["Oak", "To order", 0.5, 2, 1, 1, 0, 87],
    ]);
    expect([complete, atRisk, late]).toEqual([1, 1, 0]);
    // The card draws the ones still missing something.
    expect(node.plotNames).toEqual(["Elm", "Oak"]);
    expect(node.plotCounts).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it("reads a blank or 0 need as none, spare shipments as nothing more, and names what it left out", () => {
    const { plan: p, node } = plan(needsOf(["Oak", far, "Fork", 2], ["Oak", far, "Oven", 0], ["Elm", far, "Fork", null]), {
      stock: stockOf(["Spoon", 5, 0, 0]), shipments: shipped(["Oak", "Fork", 9, TODAY], ["Oak", "Frok", 1, TODAY], ["Elmm", "Fork", 1, TODAY]),
    });
    expect(rows(p).map((r) => [r.Location, r.Item, r["On Site"], r.Status])).toEqual([["Oak", "Fork", 2, "On site"]]);
    expect([node.cachedUnmatched, node.cachedUnstocked]).toEqual([2, 1]);
  });

  it("counts every shipment as arrived without an arrival date column, and plans from needs alone", () => {
    const needs = needsOf(["Oak", far, "Fork", 2]);
    expect(rows(plan(needs, { shipments: shipped(["Oak", "Fork", 2, null]), str: { arrived: "" } }).plan)[0]!.Status).toBe("On site");
    const { orders } = plan(needs);
    expect(rows(orders)).toEqual([{ Item: "Fork", "Order Quantity": 2, "Order By": 87, Locations: 1 }]);
    expect(new DistributionPlanNode().data({})).toEqual({ plan: null, locations: null, orders: null, complete: null, atRisk: null, late: null });
  });

  it("refuses what it can't read, naming it", () => {
    const needs = needsOf(["Oak", far, "Fork", 2]);
    expect(why(plan(needs, { stock: stockOf(["Fork", 1, 0, 0], ["fork", 2, 0, 0]) }).plan)).toMatch(/#VALUE! fork is in "Warehouse Stock" twice/);
    expect(why(plan(needsOf(["", far, "Fork", 2])).plan)).toMatch(/#VALUE! Row 1 has a quantity but no Location/);
    expect(why(plan(needsOf(["Oak", far, "Fork", -2])).plan)).toMatch(/#DOMAIN! Quantity for Fork at Oak is below 0/);
    expect(why(plan(needs, { lit: { cushion: -1 } }).plan)).toMatch(/#DOMAIN! "Early arrival \(days\)"/);
    expect(why(plan(needs, { str: { needBy: "Open" } }).plan)).toMatch(/#REF! "Location Needs" has no "Open" column/);
  });

  it("plans from today until a date is set, and recomputes at midnight", () => {
    expect(hasVolatileDates([new DistributionPlanNode()])).toBe(true);
  });

  // What the cushion is for: suppliers and trucks run late, and a location without its items can't open.
  it("the cushion absorbs late suppliers and trucks", () => {
    let seed = 7;
    const r = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const slip = (days: number) => Math.round(-Math.log(1 - r()) * days);
    /** The share of locations with everything on the day, acting on the plan's own dates. */
    const ready = (cushion: number) => {
      let ok = 0;
      const n = 400, items = 8;
      for (let i = 0; i < n; i++) {
        const [row] = rows(plan(needsOf(["Oak", far, "Fork", 1]), { stock: stockOf(["Fork", 0, 0, 5]), lit: { cushion } }).orders);
        // Every item is ordered on its Order By date; each delivery slips 3 days on average and each truck 1.
        const last = Math.max(...Array.from({ length: items }, () => (row!["Order By"] as number) + 5 + slip(3) + 3 + slip(1)));
        if (last <= 100) ok++;
      }
      return ok / n;
    };
    expect(ready(0)).toBeLessThan(0.1);
    expect(ready(14)).toBeGreaterThan(0.9);
  });
});

describe("Location Board", () => {
  const board = (p: unknown, str: Record<string, string> = {}) => {
    const node = new LocationBoardNode();
    Object.assign(node.stringLiterals, str);
    return node.data({ plan: [p] }).chart;
  };

  it("draws the plan as a grid, soonest location first", () => {
    const { plan: p } = plan(needsOf(["Oak", far, "Fork", 5], ["Oak", far, "Oven", 1], ["Elm", TODAY + 40, "Fork", 3]), { shipments: shipped(["Oak", "Fork", 2, TODAY], ["Elm", "Fork", 3, TODAY]) });
    const c = board(p) as ChartValue;
    expect([c.op, c.title]).toEqual(["locboard", "Location Board"]);
    expect(c.payload as LocationBoardPayload).toEqual({
      kind: "locboard", locations: ["Elm", "Oak"], due: [TODAY + 40, far], items: ["Fork", "Oven"],
      status: [[6, null], [2, 2]], need: [[3, null], [5, 1]], have: [[3, null], [2, 0]],
    });
  });

  it("names a status it doesn't know", () => {
    const f = from(["Location", "Need By", "Item", "Quantity", "Status", "On Site"], [["Oak", far, "Fork", 1, "Done", 0]]);
    expect(why(board(f))).toMatch(/#VALUE! Status for Fork at Oak is "Done"\. It takes "Late", "At risk"/);
  });
});
