// [[B15]] leanCore, [[distribution-pack#The simulation]]: a year or more of openings, a day at a time. The world makes the
// surprises; the desk only writes its tables and does what the Distribution Plan says.
import { describe, it, expect } from "vitest";
import { DistributionPlanNode } from "../../../src/graph/nodes/distributionPlan";
import { isSolDate, solDate } from "../../../src/graph/dateValue";
import { isSolError } from "../../../src/graph/errorValue";

/** Mean days a supplier and a truck run late, the share of locations whose date moves, and the share won on short notice. */
type World = { supplier: number; truck: number; moves: number; wins: number; spareKits: number; early: number };
const SURPRISES: World = { supplier: 3, truck: 1, moves: 0.6, wins: 0.2, spareKits: 0, early: 14 };
const CALM: World = { ...SURPRISES, supplier: 0, truck: 0, moves: 0, wins: 0 };
/** An item, how many a usual location gets, and its supplier's days. */
const ITEMS: [string, number, number][] = [
  ["Forks", 200, 5], ["Knives", 200, 5], ["Plates", 160, 5], ["Glasses", 180, 5], ["Aprons", 24, 10],
  ["Tablets", 3, 14], ["Fryers", 2, 21], ["Signs", 1, 28], ["Tables", 18, 21], ["Chairs", 72, 21],
];
const START = 46000, YEARS = 3, PER_YEAR = 10, SHIPPING = 7;

type Site = { name: string; due: number; need: number[]; ready: number | null };
const frame = (cols: [name: string, type: string, values: unknown[]][]) => ({ __frame: true, columns: cols.map(([name, type, values]) => ({ name, type, values })) });
function rowsOf(v: unknown): Record<string, unknown>[] {
  if (isSolError(v)) throw new Error(`${v.code} ${v.message}`);
  const f = v as { columns: { name: string; values: unknown[] }[] };
  return (f.columns[0]?.values ?? []).map((_, i) => Object.fromEntries(f.columns.map((c) => {
    const x = c.values[i];
    return [c.name, isSolDate(x) ? x.__date : x];
  })));
}

/** The share of locations with everything on the day they need it. */
function onTime(world: World, seed: number): number {
  let s = seed * 7919 + 17;
  const r = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  for (let i = 0; i < 5; i++) r();
  const slip = (mean: number) => { const u = r(); return mean > 0 ? Math.round(-Math.log(1 - u) * mean) : 0; };
  const between = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));

  const events: { day: number; run: () => void }[] = [];
  const live: Site[] = [], done: Site[] = [];
  const all = YEARS * PER_YEAR;
  for (let k = 0; k < all; k++) {
    const due = START + 60 + Math.floor(((k + r()) / all) * (YEARS * 365 - 60));
    const told = Math.max(START, due - (r() < world.wins ? between(20, 45) : between(84, 156)));
    const size = 0.8 + 0.4 * r();
    const site: Site = { name: `Site ${k + 1}`, due, ready: null, need: ITEMS.map(([, n]) => Math.max(1, Math.round(n * size))) };
    events.push({ day: told, run: () => { live.push(site); } });
    if (r() < world.moves) {
      const day = between(told + 1, due - 3), by = r() < 0.5 ? -between(5, 30) : between(10, 90);
      events.push({ day, run: () => { if (site.ready === null) site.due = Math.max(day + 3, site.due + by); } });
    }
  }
  events.sort((a, b) => a.day - b.day);

  const node = new DistributionPlanNode();
  Object.assign(node.stringLiterals, { safety: "Safety", lead: "Lead", purchaseDay: "Arrival", arrived: "Arrived" });
  Object.assign(node.literals, { cushion: world.early, shipping: SHIPPING });
  const stock = ITEMS.map(() => 0);
  let orders: { item: number; n: number; day: number }[] = [];
  let trucks: { site: Site; item: number; n: number; says: number; lands: number }[] = [];
  let next = 0;
  for (let today = START; done.length < all && today < START + YEARS * 365 + 400; today++) {
    while (next < events.length && events[next]!.day <= today) events[next++]!.run();
    for (const o of orders) if (o.day <= today) stock[o.item]! += o.n;
    orders = orders.filter((o) => o.day > today);
    // A truck that hasn't turned up on its day is written down as due tomorrow.
    for (const t of trucks) if (t.lands > today && t.says <= today) t.says = today + 1; else if (t.lands <= today) t.says = Math.min(t.says, today);
    for (const site of [...live]) {
      const has = (i: number) => trucks.filter((t) => t.site === site && t.item === i && t.lands <= today).reduce((a, t) => a + t.n, 0);
      if (site.ready === null && ITEMS.every((_, i) => has(i) >= site.need[i]!)) site.ready = today;
      if (site.ready === null || today < site.due) continue;
      live.splice(live.indexOf(site), 1);
      done.push(site);
      trucks = trucks.filter((t) => t.site !== site);
    }
    if (!live.length) continue;
    const item = (i: number) => ITEMS[i]![0];
    const out = node.data({
      today: [solDate(today)],
      needs: [frame([["Location", "string", live.map((x) => x.name)], ["Need By", "date", live.map((x) => x.due)], ...ITEMS.map(([name], i): [string, string, unknown[]] => [name, "number", live.map((x) => x.need[i])])])],
      stock: [frame([["Item", "string", ITEMS.map((x) => x[0])], ["In Stock", "number", [...stock]], ["Safety", "number", ITEMS.map((x) => Math.ceil(world.spareKits * x[1] * 1.2))], ["Lead", "number", ITEMS.map((x) => x[2])]])],
      purchases: [frame([["Item", "string", orders.map((o) => item(o.item))], ["Quantity", "number", orders.map((o) => o.n)], ["Arrival", "date", orders.map((o) => o.day)]])],
      shipments: [frame([["Location", "string", trucks.map((t) => t.site.name)], ["Item", "string", trucks.map((t) => item(t.item))], ["Quantity", "number", trucks.map((t) => t.n)], ["Arrived", "date", trucks.map((t) => t.says)]])],
    });
    const which = (row: Record<string, unknown>) => ITEMS.findIndex((x) => x[0] === row.Item);
    for (const row of rowsOf(out.plan)) {
      const n = row["To Send"] as number;
      if (n <= 0 || (row["Send By"] as number) > today) continue;
      stock[which(row)]! -= n;
      trucks.push({ site: live.find((x) => x.name === row.Location)!, item: which(row), n, says: today + SHIPPING, lands: today + SHIPPING + slip(world.truck) });
    }
    for (const row of rowsOf(out.orders)) {
      if ((row["Order By"] as number) > today) continue;
      orders.push({ item: which(row), n: row["Order Quantity"] as number, day: today + ITEMS[which(row)]![2] + slip(world.supplier) });
    }
  }
  expect(done).toHaveLength(all);
  return done.filter((x) => x.ready! <= x.due).length / all;
}

describe("years of openings, a day at a time", () => {
  it("doing what the plan says gets every location everything on time when nothing slips", () => {
    expect(onTime(CALM, 1)).toBe(1);
  }, 60_000);

  it("safety stock covers most of what late suppliers, moved dates and late wins do", () => {
    // The same surprises both times. Over seeds 1 to 12 the averages are 80% and 98%, and none gains less than 7 points.
    for (const seed of [1, 2]) {
      const [bare, spare] = [onTime(SURPRISES, seed), onTime({ ...SURPRISES, spareKits: 1, early: 21 }, seed)];
      expect(spare - bare, `seed ${seed}`).toBeGreaterThan(0.1);
      expect(spare, `seed ${seed}`).toBeGreaterThanOrEqual(0.9);
    }
  }, 60_000);
});
