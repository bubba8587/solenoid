// [[C100]] chartIsAValue: the world map's lists, its years and its geometry.
import { describe, it, expect } from "vitest";
import type { HexMapPayload, HexMapSettlement } from "../../../src/graph/chartValue";
import {
  Room, Territory, center, countedPeople, dotPeople, eventsBy, hexWorld, holdings, labelSpots, landOf, neighbor, placeStands, seatAt, seats, tileAt, tilesBetween, tilesWithin,
} from "../../../src/graph/components/worldMap/hexMapData";
import { trackMarks } from "../../../src/graph/components/worldMap/YearScrubber";

const COLS = 60, ROWS = 40, TILES = COLS * ROWS, YEARS = 300;

let state = 11;
const chance = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");

/** A world of one land, its realms grown at random and then fought over. */
function made(): HexMapPayload {
  const grid = { cols: COLS, rows: ROWS };
  const biome = new Uint8Array(TILES).fill(6);
  for (let t = 0; t < TILES; t++) { const c = t % COLS, r = Math.floor(t / COLS); if (c < 4 || r < 4 || c > COLS - 5 || r > ROWS - 5) biome[t] = 0; }
  const owner = new Uint16Array(TILES);
  const years: number[] = [], tiles: number[] = [], realms: number[] = [];
  const put = (y: number, t: number, o: number) => { if (owner[t] === o || biome[t] <= 2) return; owner[t] = o; years.push(y); tiles.push(t); realms.push(o); };
  [[15, 10], [45, 10], [15, 30], [45, 30], [30, 20]].forEach(([c, r], i) => put(0, r * COLS + c, i + 1));
  for (let y = 1; y <= YEARS; y++) {
    const seen = new Set<number>();
    for (let k = 0; k < 900; k++) {
      const t = Math.floor(chance() * TILES), n = neighbor(grid, t, Math.floor(chance() * 6));
      if (owner[t] === 0 || n < 0 || seen.has(n)) continue;
      seen.add(n);
      put(y, n, chance() < 0.02 ? 0 : owner[t]);
    }
  }
  const zero = (unit: number) => Buffer.alloc(TILES * unit).toString("base64");
  return {
    kind: "hexmap", cols: COLS, rows: ROWS, tileKm: 20, years: YEARS, year: 0, yearWired: false, layer: "realms",
    elevation: b64(new Int16Array(TILES).map((_, t) => t - 1200)), temperature: b64(new Int8Array(TILES).fill(-7)), rainfall: zero(2), biome: b64(biome), biomes: [], feeds: zero(4), flow: zero(4), down: zero(4),
    rivers: [], lands: [], realms: [], settlements: [], censusEvery: 10,
    changeYear: b64(new Uint16Array(years)), changeTile: b64(new Uint32Array(tiles)), changeRealm: b64(new Uint16Array(realms)), events: [], roads: [], places: [], finds: [], goods: "", goodNames: [],
  };
}

const payload = made();
const world = hexWorld(payload);

describe("a payload's lists", () => {
  it("come out as they went in, signs and all", () => {
    expect(world.elevation[0]).toBe(-1200);
    expect(world.elevation[TILES - 1]).toBe(TILES - 1201);
    expect(world.temperature[5]).toBe(-7);
    expect(world.changeYear.length).toBeGreaterThan(1000);
  });
  it("are unpacked once for a payload, and once for payloads alike but for their year", () => {
    expect(hexWorld(payload)).toBe(world);
    expect(hexWorld({ ...payload, year: 40 })).toBe(world);
    expect(hexWorld({ ...payload, temperature: Buffer.alloc(TILES).toString("base64") })).not.toBe(world);
  });
});

describe("a world in use", () => {
  it("is known again from a new payload, however many other maps were drawn since", () => {
    const open = { ...payload }, mine = hexWorld(open);
    for (let i = 0; i < 12; i++) { hexWorld({ ...payload, temperature: b64(new Int8Array(TILES).fill(i)) }); hexWorld(open); }
    expect(hexWorld({ ...payload, year: 7 })).toBe(mine);
  });
});

describe("who holds what, by year", () => {
  const replay = (year: number) => {
    const owner = new Uint16Array(TILES);
    for (let i = 0; i < world.changeYear.length && world.changeYear[i] <= year; i++) owner[world.changeTile[i]] = world.changeRealm[i];
    return owner;
  };
  it("a move to any year, forward or back, is that year played from the start", () => {
    const at = new Territory(world);
    let before = new Uint16Array(TILES);
    for (let k = 0; k < 60; k++) {
      const year = Math.floor(chance() * (YEARS + 1));
      const changed = new Set(at.seek(year));
      const want = replay(year);
      expect(at.owner).toEqual(want);
      for (let t = 0; t < TILES; t++) if (want[t] !== before[t]) expect(changed.has(t)).toBe(true);
      before = want;
    }
    expect(at.seek(at.year)).toEqual([]);
  });
  it("a tile's holders follow one another, and agree with the map", () => {
    const at = new Territory(world);
    for (const year of [0, 77, 150, YEARS]) {
      at.seek(year);
      for (let t = 0; t < TILES; t += 7) {
        const h = holdings(world, t).filter((x) => x.from <= year && (x.to === null || x.to > year));
        expect(h[h.length - 1]?.realm ?? 0).toBe(at.owner[t]);
      }
    }
  });
});

describe("the hexes", () => {
  it("a point near a tile's center is that tile, and one off the map is none", () => {
    for (let t = 0; t < TILES; t++) {
      const [x, y] = center(world, t), a = chance() * 2 * Math.PI, d = chance() * 0.49;
      expect(tileAt(world, x + Math.cos(a) * d, y + Math.sin(a) * d)).toBe(t);
    }
    expect(tileAt(world, -3, 2)).toBe(-1);
    expect(tileAt(world, 5, ROWS + 4)).toBe(-1);
  });
  it("neighbors go both ways and sit one hex apart", () => {
    for (let t = 0; t < TILES; t++) for (let s = 0; s < 6; s++) {
      const n = neighbor(world, t, s);
      if (n < 0) continue;
      expect(neighbor(world, n, (s + 3) % 6)).toBe(t);
      const [ax, ay] = center(world, t), [bx, by] = center(world, n);
      expect(Math.hypot(ax - bx, ay - by)).toBeCloseTo(1, 9);
    }
  });
  it("a brush of reach r holds 1 + 3r(r + 1) tiles, and a stroke has no gaps", () => {
    const mid = 20 * COLS + 30;
    for (const r of [0, 1, 2, 3, 4]) expect(new Set(tilesWithin(world, mid, r)).size).toBe(1 + 3 * r * (r + 1));
    const line = tilesBetween(world, 5 * COLS + 5, 33 * COLS + 48);
    for (let i = 1; i < line.length; i++) expect([0, 1, 2, 3, 4, 5].map((s) => neighbor(world, line[i - 1], s))).toContain(line[i]);
  });
});

describe("the realms' names", () => {
  it("stand on their own realm's ground, one a realm, as long as it has any", () => {
    const at = new Territory(world);
    let keep: Map<number, ReturnType<typeof labelSpots>[number]> | undefined;
    for (const year of [0, 3, 40, 41, 42, 120, 300]) {
      at.seek(year);
      const spots = labelSpots(world, at.owner, 5, keep);
      expect(new Set(spots.map((s) => s.realm))).toEqual(new Set([...at.owner].filter((o) => o > 0)));
      for (const s of spots) {
        expect(at.owner[s.tile]).toBe(s.realm);
        expect(at.owner[tileAt(world, s.x, s.y)]).toBe(s.realm);
      }
      keep = new Map(spots.map((s) => [s.realm, s]));
    }
  });
  it("a place taken is not given twice", () => {
    const room = new Room();
    room.take({ x0: 0, y0: 0, x1: 200, y1: 20 });
    expect(room.free({ x0: 190, y0: 10, x1: 260, y1: 40 })).toBe(false);
    expect(room.free({ x0: 200, y0: 0, x1: 260, y1: 20 })).toBe(true);
  });
});

describe("what a tile is part of", () => {
  it("a landmass is every tile joined to its own, and water is none", () => {
    const biome = new Uint8Array(TILES).fill(0);
    for (const t of [130, 131, 191, 700, 701]) biome[t] = 6;
    const p = { ...payload, biome: b64(biome), lands: [{ name: "A", tile: 130, tiles: 3 }, { name: "B", tile: 701, tiles: 2 }] };
    const land = landOf(p);
    expect([130, 131, 191, 700, 701, 0, 132].map((t) => land[t])).toEqual([1, 1, 1, 2, 2, 0, 0]);
  });
});

describe("the years' lists", () => {
  it("a realm is ruled from the last seat it took by then, and from none once it has fallen", () => {
    const r = { name: "Ost", founded: 10, fallen: 90, color: 0, seats: [[10, 5], [40, 8], [60, 5]] as [number, number][], rulers: [] };
    expect([9, 10, 39, 40, 60, 200].map((y) => seatAt(r, y))).toEqual([null, 5, 5, 8, 5, 5]);
    expect([...seats([{ ...r, founded: 0, fallen: 5 }, r], 45)]).toEqual([[8, 2]]);
    expect(seats([r], 90).size).toBe(0);
  });
  it("a place is there from its first year through its last, and always in a world with no years", () => {
    const p = { name: "Tower", tile: 1, from: 20, to: 30 };
    expect([19, 20, 30, 31].map((y) => placeStands(p, y, 100))).toEqual([false, true, true, false]);
    expect(placeStands({ ...p, from: null, to: null }, 0, 100)).toBe(true);
    expect(placeStands(p, 0, 0)).toBe(true);
  });
  it("a town's people are its last census, as the table has them, and nothing until it has been counted", () => {
    const s: HexMapSettlement = { name: "Ost", tile: 0, founded: 12, abandoned: 45, harbor: false, people: [0, 0, 100, 300, 500, 0] };
    expect([5, 12, 19, 20, 29, 30, 44, 45].map((y) => countedPeople(s, y, 10))).toEqual([null, null, null, 100, 100, 300, 500, null]);
    // Founded in a census year, it is in that census; past the last census, the last one stands.
    expect(countedPeople({ ...s, founded: 20 }, 20, 10)).toBe(100);
    expect(countedPeople({ ...s, abandoned: null, people: [0, 0, 100] }, 57, 10)).toBe(100);
  });
  it("a dot's size runs between censuses, and is none outside the town's life", () => {
    const s: HexMapSettlement = { name: "Ost", tile: 0, founded: 12, abandoned: 35, harbor: false, people: [0, 0, 100, 300, 0] };
    expect([5, 12, 20, 25, 30, 34, 35].map((y) => dotPeople(s, y, 10))).toEqual([0, 100, 100, 200, 300, 300, 0]);
  });
  it("events are counted to the end of a year", () => {
    const e = [1, 4, 4, 9].map((year) => ({ year, kind: "War", realm: 1, other: 2, tile: 0, text: "" }));
    expect([0, 1, 4, 8, 9].map((y) => eventsBy(e, y))).toEqual([0, 1, 3, 3, 4]);
  });
  it("the track's marks never fill it in, and a collapse outranks a war in the same place", () => {
    const wars = Array.from({ length: 900 }, (_, year) => ({ year, kind: "War", realm: 1, other: 2, tile: 0, text: "" }));
    const marks = trackMarks([...wars, { ...wars[0], year: 450, kind: "Collapse" }], 1000, 300);
    expect(marks.get("Collapse")).toHaveLength(1);
    expect(marks.get("War")?.length ?? 0).toBeLessThan(30);
  });
});
