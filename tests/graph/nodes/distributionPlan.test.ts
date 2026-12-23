// [[B15]] leanCore, [[distribution-pack#Distribution Plan]]
import { describe, it, expect } from "vitest";
import { DistributionPlanNode, LocationBoardNode, PlanChangesNode } from "../../../src/graph/nodes/distributionPlan";
import { isSolError, type SolError } from "../../../src/graph/errorValue";
import type { FrameColType, FrameValue } from "../../../src/graph/frame";
import type { LocationBoardPayload, ChartValue } from "../../../src/graph/chartValue";
import { solDate } from "../../../src/graph/dateValue";
import { hasVolatileDates } from "../../../src/graph/volatileDates";

type Cells = unknown[];
const DATES = new Set(["Need By", "Arrived", "Arrival", "Old Need By", "New Need By", "Earliest Ready"]);
const table = (cols: Record<string, Cells>): FrameValue => ({
  __frame: true,
  columns: Object.entries(cols).map(([name, values]) => ({
    name, values, type: (DATES.has(name) ? "date" : values.every((v) => v === null || typeof v === "number") ? "number" : "string") as FrameColType,
  })),
}) as FrameValue;
const TODAY = 46000;
/** A table from rows, a column per name. */
const from = (names: string[], rows: Cells[]) => table(Object.fromEntries(names.map((n, i) => [n, rows.map((r) => r[i])])));
/** The needs grid, a row per location and a column per item, from one entry per location and item. */
const needsOf = (...cells: [string, number | null, string, number | null][]) => {
  const places = [...new Map(cells.map(([name, due]) => [name, due]))];
  const items = [...new Set(cells.map((x) => x[2]))];
  const at = (place: string, item: string) => cells.find((x) => x[0] === place && x[2] === item)?.[3] ?? null;
  return from(["Location", "Need By", ...items], places.map(([name, due]) => [name, due, ...items.map((i) => at(name, i))]));
};
/** The warehouse: an item, how many are in stock, days to get more, and how many to keep spare. */
const stockOf = (...rows: [string, number | null, number | null, number?][]) => from(["Item", "In Stock", "Lead", "Safety"], rows.map((r) => [r[0], r[1], r[2], r[3] ?? null]));
const ordered = (...rows: [string, number, number | null][]) => from(["Item", "Quantity", "Arrival"], rows);
const shipped = (...rows: [string, string, number, number | null][]) => from(["Location", "Item", "Quantity", "Arrived"], rows);

/** Runs a plan with 3 days' shipping and 10 days' cushion, so a send by date is 13 days before the need. */
function plan(needs: FrameValue, set: { stock?: FrameValue; purchases?: FrameValue; shipments?: FrameValue; times?: FrameValue; lit?: Record<string, number>; today?: number; counted?: "before" } = {}) {
  const node = new DistributionPlanNode({ counted: set.counted });
  Object.assign(node.literals, { shipping: 3, cushion: 10 }, set.lit);
  const out = node.data({
    needs: [needs], today: [solDate(set.today ?? TODAY)], ...(set.times ? { shipTimes: [set.times] } : {}),
    ...(set.stock ? { stock: [set.stock] } : {}), ...(set.purchases ? { purchases: [set.purchases] } : {}), ...(set.shipments ? { shipments: [set.shipments] } : {}),
  });
  return { node, ...out };
}
/** A table's rows, dates as days from TODAY. */
function rows(v: unknown): Record<string, unknown>[] {
  if (isSolError(v)) throw new Error(`${v.code}: ${v.message}`);
  const f = v as FrameValue;
  return (f.columns[0]?.values ?? []).map((_, i) => Object.fromEntries(f.columns.map((c) => {
    const x = c.values[i] as unknown;
    // A date column's cells are plain day numbers; a table drawn from anything else reads "[object Object]".
    return [c.name, c.type === "date" && x !== null ? (x as number) - TODAY : x];
  })));
}
const why = (v: unknown) => (isSolError(v) ? `${v.code} ${(v as SolError).message}` : `no error: ${JSON.stringify(v)?.slice(0, 200)}`);
const far = TODAY + 100;

describe("Distribution Plan", () => {
  it("splits a need by where it is: on site, on the way, in stock, on order, still to order", () => {
    const { plan: p } = plan(needsOf(["Oak", far, "Chair", 20]), {
      stock: stockOf(["Chair", 4, 12]), purchases: ordered(["Chair", 5, TODAY + 6]), shipments: shipped(["Oak", "Chair", 6, TODAY - 1], ["Oak", "Chair", 3, TODAY + 2]),
    });
    expect(rows(p)).toEqual([{
      Location: "Oak", "Need By": 100, Item: "Chair", Quantity: 20, Status: "To order", "Earliest Arrival": 15,
      "On Site": 6, "On the Way": 3, "To Send": 4, "On Order": 5, "To Order": 2, "Send By": 87, "Order By": 75,
    }]);
  });

  it("gives short stock to the location that needs it first, whatever the row order", () => {
    const { plan: p, orders } = plan(needsOf(["Late Lane", TODAY + 90, "Fork", 50], ["Soon St", TODAY + 40, "Fork", 50], ["Undated", null, "Fork", 10]), {
      stock: stockOf(["Fork", 60, 5]),
    });
    expect(rows(p).map((r) => [r.Location, r["To Send"], r["To Order"]])).toEqual([["Soon St", 50, 0], ["Late Lane", 10, 40], ["Undated", 0, 10]]);
    expect(rows(orders)).toEqual([
      { Item: "Fork", "Order Quantity": 40, Arrival: 77, "Order By": 72, "Needed For": "Late Lane" },
      { Item: "Fork", "Order Quantity": 10, Arrival: null, "Order By": null, "Needed For": "Undated" },
    ]);
  });

  it("is at risk once it's into the cushion, and late once it can't arrive in time", () => {
    const at = (due: number, more: Parameters<typeof plan>[1]) => rows(plan(needsOf(["Oak", TODAY + due, "Fork", 1]), more).plan)[0]!.Status;
    const send = { stock: stockOf(["Fork", 1, 0]) };
    // Shipping takes 3 days and the cushion is 10.
    expect([13, 12, 3, 2].map((d) => at(d, send))).toEqual(["To send", "At risk", "At risk", "Late"]);
    const buy = { stock: stockOf(["Fork", 0, 5]) };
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
      stock: stockOf(["Spoon", 5, 0]), shipments: shipped(["Oak", "Fork", 9, TODAY], ["Oak", "Frok", 1, TODAY], ["Elmm", "Fork", 1, TODAY]),
    });
    expect(rows(p).map((r) => [r.Location, r.Item, r["On Site"], r.Status])).toEqual([["Oak", "Fork", 2, "On site"]]);
    expect([node.cachedUnmatched, node.cachedUnstocked]).toEqual([2, 1]);
  });

  it("counts every shipment as arrived without an arrival date column, and plans from needs alone", () => {
    const needs = needsOf(["Oak", far, "Fork", 2]);
    expect(rows(plan(needs, { shipments: from(["Location", "Item", "Quantity"], [["Oak", "Fork", 2]]) }).plan)[0]!.Status).toBe("On site");
    const { orders } = plan(needs);
    expect(rows(orders)).toEqual([{ Item: "Fork", "Order Quantity": 2, Arrival: 87, "Order By": 87, "Needed For": "Oak" }]);
    expect(new DistributionPlanNode().data({})).toEqual({ plan: null, locations: null, sends: null, orders: null, complete: null, atRisk: null, late: null });
  });

  it("refuses what it can't read, naming it", () => {
    const needs = needsOf(["Oak", far, "Fork", 2]);
    expect(why(plan(needs, { stock: stockOf(["Fork", 1, 0], ["fork", 2, 0]) }).plan)).toMatch(/#VALUE! fork is in "Warehouse Stock" twice/);
    expect(why(plan(needsOf(["", far, "Fork", 2])).plan)).toMatch(/#VALUE! Row 1 has a quantity but no Location/);
    expect(why(plan(needsOf(["Oak", far, "Fork", -2])).plan)).toMatch(/#DOMAIN! Fork for Oak is below 0/);
    expect(why(plan(needs, { lit: { cushion: -1 } }).plan)).toMatch(/#DOMAIN! "Early arrival \(days\)"/);
    expect(why(plan(from(["Location", "Fork"], [["Oak", 2]])).plan)).toMatch(/#SHAPE! "Location Needs" takes a location, the day it needs everything, then a column of numbers for each item, in that order/);
    expect(why(plan(needs, { shipments: from(["Location", "Quantity"], [["Oak", 2]]) }).plan)).toMatch(/#SHAPE! "Shipments" takes a location, an item, a quantity and the day it arrives, in that order/);
  });

  it("reads every column after the location and its day as an item, and never drops a location quietly", () => {
    const grid = from(["Store", "Arrival", "Fork", "Oven"], [["Oak", far, 220, 1], ["Elm", far, 200, null], ["New Site", far, null, null]]);
    const { plan: p, node } = plan(grid);
    expect(rows(p).map((r) => [r.Location, r["Need By"], r.Item, r.Quantity])).toEqual([["Oak", 100, "Fork", 220], ["Oak", 100, "Oven", 1], ["Elm", 100, "Fork", 200]]);
    expect(node.cachedEmpty).toBe(1);
    const long = from(["Location", "Need By", "Item", "Quantity"], [["Oak", far, "Fork", 2], ["Oak", far, "Oven", 1]]);
    expect(why(plan(long).plan)).toMatch(/#VALUE! Every column after the second in "Location Needs" is an item\. Column 3, Item, should be numbers, but it has "Fork" in it/);
    expect(why(plan(from(["Location", "Need By", "Fork"], [["Oak", far, 2], ["oak", far, 1]])).plan)).toMatch(/#VALUE! oak is in "Location Needs" twice\. Give each location one row, with a column for each item/);
  });

  it("reads its tables by position whatever their headers, and says what belongs where", () => {
    const needs = needsOf(["Oak", far, "Fork", 5]);
    const shelf = from(["Part", "On Hand", "Wait", "Keep", "Item", "Price"], [["Fork", 0, 7, 2, "F-1", 3], ["Oven", 9, 30, 0, "O-9", 400]]);
    // A column past the ones it reads goes along, under its own name or a numbered one.
    expect(rows(plan(needs, { stock: shelf, lit: { window: 30 } }).orders)).toEqual([
      { Item: "Fork", "Order Quantity": 2, Arrival: 7, "Order By": 0, "Needed For": "Safety stock", Item2: "F-1", Price: 3 },
      { Item: "Fork", "Order Quantity": 5, Arrival: 87, "Order By": 80, "Needed For": "Oak", Item2: "F-1", Price: 3 },
    ]);
    const supplier = from(["Item", "Supplier", "In Stock"], [["Fork", "Acme", 12]]);
    expect(why(plan(needs, { stock: supplier }).plan)).toMatch(/#VALUE! "Warehouse Stock" takes an item, how many are in stock, its lead time in days and its safety stock, in that order\. Column 2, Supplier, should be numbers, but it has "Acme" in it/);
    const typo = from(["Item", "In Stock"], [["Fork", "12"], ["Oven", "tbd"]]);
    expect(why(plan(needs, { stock: typo }).plan)).toMatch(/Column 2, In Stock, should be numbers, but it has "tbd" in it/);
    const slashes = from(["Location", "Needed", "Fork"], [["Oak", "3/20/2026", 2]]);
    expect(why(plan(slashes).plan)).toMatch(/Column 2, Needed, should be dates, but it has "3\/20\/2026" in it/);
    // A column with nothing in it yet has no type to be wrong.
    const empty = from(["Location", "Item", "Quantity", "Landed"], [["Oak", "Fork", 5, null]]);
    expect(rows(plan(needs, { shipments: empty }).plan)[0]!.Status).toBe("On the way");
  });

  it("orders what's due close together at once, and leaves the rest for later", () => {
    const needs = needsOf(["Oak", TODAY + 60, "Fork", 5], ["Elm", TODAY + 75, "Fork", 6], ["Ash", TODAY + 300, "Fork", 7]);
    const buy = (window: number, keep = 0) => rows(plan(needs, { stock: stockOf(["Fork", 0, 7, keep]), lit: { window } }).orders)
      .map((r) => [r["Order Quantity"], r["Order By"], r.Arrival, r["Needed For"]]);
    // 3 days' shipping, a 10-day cushion and a 7-day lead time: 20 days before.
    expect(buy(30)).toEqual([[11, 40, 47, "Oak and Elm"], [7, 280, 287, "Ash"]]);
    expect(buy(0)).toEqual([[5, 40, 47, "Oak"], [6, 55, 62, "Elm"], [7, 280, 287, "Ash"]]);
    expect(buy(400)).toEqual([[18, 40, 47, "Oak, Elm and Ash"]]);
    // Safety stock is due today, and no longer pulls the whole year's order to today with it.
    expect(buy(30, 4)).toEqual([[4, 0, 7, "Safety stock"], [11, 40, 47, "Oak and Elm"], [7, 280, 287, "Ash"]]);
  });

  it("lists what's ready to send in the columns Shipments takes", () => {
    const { sends } = plan(needsOf(["Oak", far, "Fork", 5], ["Elm", TODAY + 40, "Fork", 3]), { stock: stockOf(["Fork", 6, 0]) });
    expect(rows(sends)).toEqual([
      { Location: "Elm", Item: "Fork", Quantity: 3, Arrival: 30, "Send By": 27, "Need By": 40 }, { Location: "Oak", Item: "Fork", Quantity: 3, Arrival: 90, "Send By": 87, "Need By": 100 },
    ]);
  });

  it("plans from today until a date is set, and recomputes at midnight", () => {
    expect(hasVolatileDates([new DistributionPlanNode()])).toBe(true);
  });

  it("follows a supplier's own day, and flags the orders whose day it can't trust", () => {
    const needs = needsOf(["Oak", TODAY + 40, "Fork", 5]);
    const at = (day: number | null) => plan(needs, { stock: stockOf(["Fork", 0, 5]), purchases: ordered(["Fork", 5, day]) });
    // 3 days' shipping and a 10-day cushion: it has to reach the warehouse by day 27, and by day 37 at the very latest.
    expect([27, 28, 37, 38].map((d) => rows(at(TODAY + d).plan)[0]!.Status)).toEqual(["On order", "At risk", "At risk", "Late"]);
    const { locations } = at(TODAY + 38);
    expect(rows(locations).map((r) => [r["Earliest Ready"], r["Waiting On"]])).toEqual([[41, "Fork"]]);
    expect([at(TODAY - 1).node.cachedOverdue, at(null).node.cachedUndated, at(TODAY + 9).node.cachedOverdue]).toEqual([1, 1, 0]);
  });

  it("buys back the safety stock today, on top of what the locations need", () => {
    const needs = needsOf(["Oak", far, "Fork", 50]);
    const buy = (have: number, coming: number) => rows(plan(needs, { stock: stockOf(["Fork", have, 5, 20], ["Sign", 1, 9, 1]), lit: { window: 365 }, ...(coming ? { purchases: ordered(["Fork", coming, TODAY + 5]) } : {}) }).orders)
      .map((r) => [r.Item, r["Order Quantity"], r["Order By"], r["Needed For"]]);
    expect(buy(70, 0)).toEqual([]);
    expect(buy(60, 0)).toEqual([["Fork", 10, 0, "Safety stock"]]);
    expect(buy(30, 5)).toEqual([["Fork", 35, 0, "Safety stock and Oak"]]);
  });

  it("takes the shipments off a stock count from before them, whoever they went to", () => {
    const needs = needsOf(["Oak", far, "Fork", 5]);
    const at = (have: number, counted?: "before") => plan(needs, { counted, stock: stockOf(["Fork", have, 0]), shipments: shipped(["Oak", "Fork", 2, TODAY - 1], ["Closed", "Fork", 6, TODAY - 9]) });
    const split = (r: ReturnType<typeof at>) => ["On Site", "To Send", "To Order"].map((k) => rows(r.plan)[0]![k]);
    expect([split(at(10)), split(at(10, "before")), split(at(7, "before"))]).toEqual([[2, 3, 0], [2, 2, 1], [2, 0, 3]]);
    expect([at(10, "before"), at(7, "before"), at(7)].map((r) => r.node.cachedOversent)).toEqual([0, 1, 0]);
  });

  it("lists rows that go straight into the shipments and supplier orders once they're done", () => {
    const needs = needsOf(["Oak", TODAY + 5, "Fork", 5], ["Elm", TODAY + 60, "Fork", 40]);
    const stock = stockOf(["Fork", 9, 6]);
    const first = plan(needs, { counted: "before", stock });
    const top = (v: unknown, n: number): FrameValue => ({ __frame: true, columns: (v as FrameValue).columns.map((c) => ({ ...c, values: c.values.slice(0, n) })) }) as FrameValue;
    const next = plan(needs, { counted: "before", stock, shipments: top(first.sends, 1), purchases: top(first.orders, 1) });
    expect(rows(next.plan).map((r) => [r.Location, r.Status, r["Earliest Arrival"], r["To Order"]])).toEqual([["Oak", "On the way", 3, 0], ["Elm", "On order", 50, 0]]);
    expect([rows(next.sends).length, rows(next.orders).length]).toEqual([1, 0]);
  });

  it("counts a supplier order nothing else knows the item of, since it's most likely misspelled", () => {
    const order = (item: string) => plan(needsOf(["Oak", far, "Fork", 5]), { stock: stockOf(["Spoon", 0, 0]), purchases: ordered([item, 5, TODAY]) });
    expect(["Frok", "fork", "Spoon"].map((item) => order(item).node.cachedUnasked)).toEqual([1, 0, 0]);
    expect(rows(order("Frok").plan)[0]!["To Order"]).toBe(5);
  });

  it("ships to a location in its own number of days, and only that one", () => {
    const { plan: p, locations, node } = plan(needsOf(["Oak", TODAY + 2, "Fork", 5], ["Elm", TODAY + 2, "Fork", 5]), { stock: stockOf(["Fork", 10, 0]), times: from(["Location", "Days"], [["Oak", 1], ["Utah", 9]]) });
    expect(node.cachedUntimed).toBe(1);
    expect(rows(p).map((r) => [r.Location, r.Item, r.Status, r["Earliest Arrival"]])).toEqual([["Oak", "Fork", "At risk", 1], ["Elm", "Fork", "Late", 3]]);
    expect(rows(locations).map((r) => r["Earliest Ready"])).toEqual([1, 3]);
    const twice = plan(needsOf(["Oak", far, "Fork", 5]), { times: from(["Location", "Days"], [["Oak", 1], ["oak ", 9]]) });
    expect(twice.plan).toMatchObject({ code: "#VALUE!", message: 'oak is in "Shipping Times" twice. Give each location one row' });
  });
});

describe("Plan Changes", () => {
  const stock = stockOf(["Fork", 10, 20], ["Sign", 2, 0]);
  const changes = (old: FrameValue, now: FrameValue) => {
    const node = new PlanChangesNode();
    const out = node.data({ before: [plan(old, { stock }).plan], after: [plan(now, { stock }).plan] });
    return { node, table: rows(out.changes), lines: String(out.summary).split("\n"), out };
  };

  it("says what moved, what it did to that location, and who else it hurt", () => {
    const old = needsOf(["Oak", TODAY + 20, "Fork", 10], ["Elm", far, "Fork", 10], ["Ash", far, "Sign", 1]);
    const { table, lines, node } = changes(old, needsOf(["Oak", TODAY + 20, "Fork", 10], ["Elm", TODAY + 15, "Fork", 10], ["Ash", far, "Sign", 1]));
    expect(table.map((r) => [r.Location, r.Change, r["Old Need By"], r["New Need By"], r["Old Status"], r["New Status"], r["Earliest Ready"], r["Waiting On"]])).toEqual([
      ["Oak", "Side effect", 20, 20, "To send", "Late", 23, "Fork"], ["Elm", "Moved up 85 days", 100, 15, "To order", "To send", 3, "Fork"],
    ]);
    expect(lines).toEqual([
      "Oak was on track, and now can't make it. The earliest it can have everything is 01-Jan-2026, 3 days late, waiting on Fork.",
      "Elm moves up 85 days to 24-Dec-2025, and is on track.",
      "Of 3 locations, 2 on track, 0 at risk and 1 late.",
    ]);
    expect([node.cachedOld, node.cachedNew]).toEqual([[4, 2], [0, 4]]);
  });

  it("names new and removed locations and new amounts, and leaves out what didn't change", () => {
    const old = needsOf(["Oak", far, "Fork", 5], ["Elm", far, "Fork", 1], ["Ash", far, "Sign", 1]);
    const { table, lines } = changes(old, needsOf(["Oak", far, "Fork", 6], ["Ash", far, "Sign", 1], ["Pine", far, "Sign", 1]));
    expect(table.map((r) => [r.Location, r.Change])).toEqual([["Oak", "New amounts"], ["Pine", "New location"], ["Elm", "Removed"]]);
    expect(lines).toContain("Pine is new, needed by 19-Mar-2026, and is on track.");
    expect(changes(old, old).lines).toEqual(["Nothing changed for any location.", "Of 3 locations, 3 on track, 0 at risk and 0 late."]);
  });

  it("waits for both plans, and refuses a table that isn't one", () => {
    expect(new PlanChangesNode().data({})).toEqual({ changes: null, summary: null });
    const needs = needsOf(["Oak", far, "Fork", 5]);
    expect(why(new PlanChangesNode().data({ before: [needs], after: [needs] }).changes)).toMatch(/#SHAPE! "Old Plan" takes the "Plan" from "Distribution Plan", with its columns in the same order/);
  });
});

describe("Location Board", () => {
  const board = (p: unknown) => {
    const node = new LocationBoardNode();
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
    const f = from(["Location", "Need By", "Item", "Quantity", "Status", "Earliest Ready", "On Site"], [["Oak", far, "Fork", 1, "Done", far, 0]]);
    expect(why(board(f))).toMatch(/#VALUE! Status for Fork at Oak is "Done"\. It takes "Late", "At risk"/);
  });
});
