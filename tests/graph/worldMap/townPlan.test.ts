// [[C100]] chartIsAValue: a town laid out from its map: the geometry it is cut with, and what always holds of the town.
import { describe, it, expect } from "vitest";
import type { HexMapPayload } from "../../../src/graph/chartValue";
import { center, hexWorld, neighbor, tileAt } from "../../../src/graph/components/worldMap/hexMapData";
import { Lines, area, cells, clip, contains, dist, ease, fromSegment, inset, lie, meets, middle, parts, simplify, slice, walk, type Cell, type Pt } from "../../../src/graph/components/worldMap/polygons";
import { townMore, townPlan, townSoFar } from "../../../src/graph/components/worldMap/townPlan";
import { streamsOf } from "../../../src/graph/components/worldMap/waterways";

const square = (x: number, y: number, s: number): Pt[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const cell = (at: Pt[]): Cell => ({ at, side: at.map(() => 0) });

describe("polygons", () => {
  it("are cut by a line, the new edge marked", () => {
    const half = clip(cell(square(0, 0, 2)), 1, 0, 0.5, 7)!;
    expect(area(half.at)).toBeCloseTo(1, 9);
    expect(half.side.filter((s) => s === 7)).toHaveLength(1);
    expect(clip(cell(square(0, 0, 1)), 1, 0, -1, 7)).toBeNull();
  });
  it("draw in from the edges asked, to nothing in the end", () => {
    expect(area(inset(cell(square(0, 0, 2)), () => 0.5)!.at)).toBeCloseTo(1, 9);
    expect(inset(cell(square(0, 0, 2)), () => 1.1)).toBeNull();
  });
  it("lose only the gaps when cut to pieces", () => {
    const all = parts(cell(square(0, 0, 4)), () => 1, () => 0.5, () => 0, 0, 1);
    expect(all.length).toBeGreaterThanOrEqual(16);
    expect(all.reduce((s, c) => s + area(c.at), 0)).toBeCloseTo(16, 6);
  });
  it("know when they share ground, and not when they only touch", () => {
    expect([meets(square(0, 0, 1), square(0.5, 0.5, 1)), meets(square(0, 0, 1), square(1, 0, 1)), meets(square(0, 0, 1), square(3, 3, 1))]).toEqual([true, false, false]);
    expect(lie([[0, 0], [4, 0], [4, 1], [0, 1]])).toMatchObject({ long: 4, broad: 1 });
  });
  it("are measured across at any angle", () => {
    expect(slice(square(0, 0, 2), [0, 0], 0, 1)).toEqual([0, 2]);
    const [lo, hi] = slice(square(0, 0, 2), [0, 0], Math.PI / 4, 0)!;
    expect([lo, hi].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 2.828427]);
    expect(slice(square(0, 0, 2), [0, 0], 0, 3)).toBeNull();
  });
  it("aren't cut where a sliver would be left", () => {
    expect(parts(cell([[0, 0], [4, 0], [4, 0.3], [0, 0.3]]), () => 0.01, () => 0.5, () => 0, 0, 1, undefined, 0.29).every((c) => lie(c.at).broad >= 0.29)).toBe(true);
  });
  it("divide the ground among points, each its own nearest", () => {
    const points: Pt[] = Array.from({ length: 40 }, (_, i) => [(i * 7.3) % 10, (i * 3.7) % 10]);
    const made = cells(points, 6);
    made.forEach((c, i) => { const m = middle(c!.at); expect(points.every((p) => dist(p, m) >= dist(points[i], m) - 1e-9)).toBe(true); });
  });
});

describe("lines", () => {
  const bent: Pt[] = [[0, 0], [2, 0.01], [4, 0], [4, 3]];
  it("keep their ends however eased, and lose the points they don't need", () => {
    const eased = ease(bent, 4);
    expect([eased[0], eased[eased.length - 1]]).toEqual([bent[0], bent[3]]);
    expect(simplify(bent, 0.1)).toEqual([[0, 0], [4, 0], [4, 3]]);
    walk(bent, 0.5).slice(1, -1).forEach((q, i, all) => { if (i > 0) expect(dist(q, all[i - 1])).toBeLessThanOrEqual(0.5 + 1e-9); });
  });
  it("say how much room there is beside them", () => {
    const l = new Lines(2);
    l.add([[0, 0], [10, 0]], 0.5);
    expect(l.room([5, 1])).toBeCloseTo(0.5, 9);
    expect(l.room([5, 0.2])).toBeCloseTo(-0.3, 9);
    expect(l.room([5, 9])).toBe(2);
  });
});

const COLS = 48, ROWS = 36, TILES = COLS * ROWS, NONE = 0xffffffff;
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
const at = (c: number, r: number) => r * COLS + c;

/** A town of so many tiles beside a river, the sea to its west, walled once past a size. */
function town(size: number, heartAt: readonly [number, number] = [16, 18]): HexMapPayload {
  const grid = { cols: COLS, rows: ROWS }, biome = new Uint8Array(TILES).fill(6), flow = new Uint32Array(TILES), down = new Uint32Array(TILES).fill(NONE), river: number[] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < 8; c++) biome[at(c, r)] = 0;
  for (let c = COLS - 1; c >= 7; c--) river.push(at(c, 14));
  river.forEach((t, i) => { if (biome[t] > 2) { flow[t] = 300; down[t] = river[i + 1] ?? NONE; } });
  const heart = at(...heartAt), order: number[] = [], seen = new Set([heart]), queue = [heart];
  for (let i = 0; order.length < size; i++) { const t = queue[i]; if (flow[t] === 0) order.push(t); for (let s = 0; s < 6; s++) { const n = neighbor(grid, t, s); if (n >= 0 && biome[n] > 2 && !seen.has(n)) { seen.add(n); queue.push(n); } } }
  const zero = (unit: number) => Buffer.alloc(TILES * unit).toString("base64"), inside = order.slice(0, Math.round(size * 0.7));
  return {
    kind: "hexmap", cols: COLS, rows: ROWS, tileKm: 0.06, atKm: [0, 0], years: 500, year: 500, yearWired: false, layer: "terrain",
    elevation: zero(2), temperature: zero(1), rainfall: zero(2), feeds: zero(4), flow: b64(flow), down: b64(down), biomes: [], biome: b64(biome), goods: "", goodNames: [],
    rivers: [{ name: "Lysil", path: river }], lands: [], realms: [{ name: "Old Town", founded: 0, fallen: null, color: 1, seats: [], rulers: [] }], settlements: [], censusEvery: 10,
    changeYear: b64(Uint16Array.from(order, (_, i) => Math.floor((400 * i) / size))), changeTile: b64(Uint32Array.from(order)), changeRealm: b64(new Uint16Array(size).fill(1)), events: [], finds: [],
    roads: [{ built: 0, lost: null, path: Array.from({ length: COLS - heartAt[0] }, (_, i) => at(heartAt[0] + i, heartAt[1])) }],
    places: [{ name: "Market Square", tile: heart, from: 0, to: null }, { name: "Great Temple", tile: order[Math.min(9, size - 1)], from: 100, to: null }, { name: "The Quays", tile: at(8, 18), from: 0, to: null }],
    town: { name: "Ost", walls: size > 100 ? [{ built: 200, tiles: inside }] : [] },
  };
}

for (const [name, size] of [["a town", 260], ["a village", 20]] as const) describe(name, () => {
  const p = town(size), plan = townPlan(p), w = hexWorld(p), built = new Set(w.changeTile);
  const houses = plan.lots.flatMap((l) => (l.house ? [{ ...l, house: l.house }] : []));
  it("comes out the same every time, and once for the same map at another year", () => {
    expect(townPlan(town(size)).lots).toEqual(plan.lots);
    expect(townPlan({ ...p, year: 3 })).toBe(plan);
  });
  it("has houses on built tiles alone, each on the tile it goes by", () => {
    expect(houses.length).toBeGreaterThan(size * (size > 100 ? 4 : 2));
    for (const l of plan.lots) { expect(built.has(l.tile)).toBe(true); if (l.house && size > 100) expect(tileAt(w, ...middle(l.ground))).toBe(l.tile); }
  });
  it("keeps its houses off the river, the sea and the streets", () => {
    const streets = new Lines(2), water = new Lines(2);
    for (const s of plan.streets) streets.add(s.line, s.half);
    for (const s of plan.streams) water.add(s.line, (i) => s.wide[i] / 2);
    for (const { house } of houses) for (const q of house) { expect(streets.room(q)).toBeGreaterThan(0); expect(water.room(q)).toBeGreaterThan(0); expect(w.biome[tileAt(w, q[0], q[1])]).toBeGreaterThan(2); }
  });
  it("has no two houses on the same ground", () => {
    const near = new Map<number, Pt[][]>();
    for (const { tile, house } of houses) for (const t of [tile, 0, 1, 2, 3, 4, 5].map((s, i) => (i === 0 ? tile : neighbor(w, tile, s)))) { for (const o of near.get(t) ?? []) expect(meets(o, house)).toBe(false); if (t === tile) near.set(t, [...(near.get(t) ?? []), house]); }
  });
  it("leaves its square open and stands its temple clear of the streets", () => {
    const open = plan.landmarks[0], temple = plan.landmarks[1];
    expect([open.kind, temple.kind]).toEqual(size > 100 ? ["market", "temple"] : ["green", "church"]);
    for (const { house } of houses) expect(contains(open.ground, middle(house))).toBe(false);
    for (const s of plan.streets) for (const q of s.line) expect(contains(temple.ground, q)).toBe(false);
  });
  it("plows where nobody ever built, or only until they did", () => {
    expect(plan.parcels.length).toBeGreaterThan(5);
    for (const f of plan.parcels) for (const s of plan.streets) for (const q of walk(s.line, 0.1)) expect(contains(f.shape, q)).toBe(false);
    if (size < 100) for (const f of plan.parcels) for (const l of plan.lots) expect(meets(f.shape, l.ground)).toBe(false);
  });
});

describe("a wall", () => {
  const plan = townPlan(town(260)), [wall] = plan.walls, w = hexWorld(town(260));
  it("has a gate where a road goes through, and none across water", () => {
    expect(wall.gates.length).toBeGreaterThan(0);
    for (const g of wall.gates) expect(Math.min(...plan.streets.flatMap((s) => s.line.slice(1).map((q, i) => fromSegment(g.at, s.line[i], q))))).toBeLessThan(1e-6);
    for (const r of wall.runs) for (const q of walk(r, 0.1)) for (const s of plan.streams) for (let i = 1; i < s.line.length; i++) expect(fromSegment(q, s.line[i - 1], s.line[i])).toBeGreaterThan(s.wide[i] / 2);
    for (const q of wall.towers) expect(w.biome[tileAt(w, q[0], q[1])]).toBeGreaterThan(2);
  });
});

describe("a house", () => {
  /** The corner at each point of a shape, in degrees. */
  const corners = (h: readonly Pt[]) => h.map((b, i) => { const a = h[(i + h.length - 1) % h.length], c = h[(i + 1) % h.length], x = Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]); return (Math.abs(Math.atan2(Math.sin(x), Math.cos(x))) * 180) / Math.PI; });
  const towns = [20, 38, 60, 140, 260, 420].flatMap((size, i) => [town(size), town(size, [20 + i, 22 + (i % 3)])]);
  it("is built square, and what is built on behind it: four corners, none under 78 degrees", () => {
    for (const p of towns) for (const l of townPlan(p).lots) for (const h of [l.house, l.wing]) if (h) {
      expect(h).toHaveLength(4);
      for (const c of corners(h)) { expect(c).toBeGreaterThan(78); expect(c).toBeLessThan(102); }
    }
  });
  it("keeps to its lot, wing and all, and is no narrower than people build", () => {
    for (const p of towns.slice(6)) for (const l of townPlan(p).lots) for (const h of [l.house, l.wing]) if (h) {
      const [x, y] = middle(l.ground);
      for (const q of h) expect(contains(l.ground, [x + (q[0] - x) * 0.999, y + (q[1] - y) * 0.999])).toBe(true);
      expect(lie(h).broad).toBeGreaterThan(0.05);
    }
  });
  it("leaves room for about as many as the town has: several to a tile", () => {
    for (const p of towns.slice(6)) { const built = townPlan(p).lots.filter((l) => l.house); expect(built.length / new Set(built.map((l) => l.tile)).size).toBeGreaterThan(5); }
  });
});

describe("a town laid out a little at a time", () => {
  it("has its streets, water and walls first, and in the end is the same town", () => {
    const p = town(200), some = townSoFar(p);
    expect([some.whole, some.lots.length, some.streets.length > 0, some.walls.length]).toEqual([false, 0, true, 1]);
    while (!townMore(p, 2)) expect(some.lots).toEqual([]);
    expect(some.whole).toBe(true);
    expect(some.lots).toEqual(townPlan(town(200)).lots);
  });
});

describe("a road and a river", () => {
  it("run on past the edge of the map", () => {
    const plan = townPlan(town(260)), beyond = (q: Pt) => q[0] < -0.3 || q[1] < -0.5 || q[0] > COLS - 0.2 || q[1] > (ROWS - 1) * 0.866 + 0.5;
    expect(beyond(plan.streams[0].line[0])).toBe(true);
    expect(plan.streets.filter((s) => beyond(s.line[0]) || beyond(s.line[s.line.length - 1])).length).toBeGreaterThan(1);
  });
});

describe("a river", () => {
  it("runs from its spring to the sea, no narrower as it goes, and is bridged where a street crosses", () => {
    const p = town(260), w = hexWorld(p), [s] = streamsOf(w);
    expect(Math.min(...s.line.map((q) => dist(q, center(w, at(COLS - 1, 14)))))).toBeLessThan(0.6);
    expect(w.biome[tileAt(w, ...s.line[s.line.length - 1])]).toBe(0);
    s.wide.forEach((x, i) => { if (i > 0) expect(x).toBeGreaterThanOrEqual(s.wide[i - 1] - 1e-9); });
    for (const b of townPlan(p).bridges) expect(Math.min(...s.line.slice(1).map((q, i) => fromSegment(b.at, s.line[i], q)))).toBeLessThan(1e-6);
  });
});
