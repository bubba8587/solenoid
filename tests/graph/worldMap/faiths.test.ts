// [[A1]] visualGraphCalculator, [[B1]] obsidianBet: a world's faiths by year, and its heights as a picture.
import { describe, it, expect } from "vitest";
import { inflateSync } from "node:zlib";
import type { HexMapFaith, HexMapPayload } from "../../../src/graph/chartValue";
import { center, hexWorld, neighbor } from "../../../src/graph/components/worldMap/hexMapData";
import { layersOf } from "../../../src/graph/components/worldMap/hexMapPalette";
import { grayPng, heightField, heightmapOf } from "../../../src/graph/components/worldMap/heightmap";
import { signOf } from "../../../src/graph/components/worldMap/FaithSign";
import { everyName, searchNames } from "../../../src/graph/components/worldMap/searchWorld";
import { branches, eventsOfFaith, faithAt, faithStands, heldBy, realmFaiths, rootOf } from "../../../src/graph/components/worldMap/worldFaiths";
import { frameOf } from "../../../src/graph/components/worldMap/hexMapShapes";

const COLS = 24, ROWS = 14, TILES = COLS * ROWS, at = (c: number, r: number) => r * COLS + c;
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64"), zero = (unit: number) => Buffer.alloc(TILES * unit).toString("base64");
const faith = (name: string, founded: number, over: Partial<HexMapFaith> = {}): HexMapFaith => ({ name, founded, faded: null, tile: at(3, 3), founder: `Founder of ${name}`, god: "", parent: 0, color: 1, creed: [], people: [], ...over });

/** Two realms, west and east. The Flame is everyone's in the west from 10; in 50 its Reform takes the west's top half. */
function made(over: Partial<HexMapPayload> = {}): HexMapPayload {
  const tiles = Array.from({ length: TILES }, (_, t) => t), west = tiles.filter((t) => t % COLS < 12), top = west.filter((t) => t < 6 * COLS);
  const heights = Int16Array.from({ length: TILES }, (_, t) => (t % COLS < 4 ? -600 - (t % 7) * 100 : 20 + ((t * 37) % 1400)));
  return {
    kind: "hexmap", cols: COLS, rows: ROWS, tileKm: 20, years: 100, year: 0, yearWired: false, layer: "terrain", elevation: b64(heights), temperature: zero(1), rainfall: zero(2), feeds: zero(4), flow: zero(4), down: zero(4),
    biomes: [], biome: b64(new Uint8Array(TILES).fill(6)), goods: "", goodNames: [], rivers: [], lands: [], places: [], finds: [], roads: [], censusEvery: 10,
    realms: ["West", "East"].map((name) => ({ name, founded: 0, fallen: null, color: 1, seats: [], rulers: [] })),
    settlements: [{ name: "Alb", tile: at(3, 3), founded: 0, abandoned: null, harbor: false, people: Array(11).fill(50) }, { name: "Cor", tile: at(5, 9), founded: 0, abandoned: null, harbor: false, people: Array(11).fill(90) }],
    changeYear: b64(new Uint16Array(TILES)), changeTile: b64(Uint32Array.from(tiles)), changeRealm: b64(Uint16Array.from(tiles, (t) => (t % COLS < 12 ? 1 : 2))),
    faiths: [faith("The Flame", 10, { faded: 90 }), faith("The Reform", 50, { parent: 1 }), faith("The Bells", 60)],
    beliefYear: b64(Uint16Array.from([...west.map(() => 10), ...top.map(() => 50)])), beliefTile: b64(Uint32Array.from([...west, ...top])), beliefFaith: b64(Uint16Array.from([...west.map(() => 1), ...top.map(() => 2)])),
    events: [{ year: 50, kind: "Schism", realm: 1, other: 0, tile: at(3, 3), text: "The Reform broke from The Flame at Alb." }, { year: 60, kind: "War", realm: 1, other: 2, tile: null, text: "Flames took the barns." }], ...over,
  };
}
const p = made();

describe("faiths", () => {
  it("are kept tile by tile, forward and back through the years", () => {
    expect([5, 10, 50, 20, 99].map((y) => faithAt(p, at(3, 3), y))).toEqual([0, 1, 2, 1, 2]);
    expect(faithAt(p, at(20, 3), 99)).toBe(0);
    expect(faithAt(made({ faiths: undefined, beliefYear: undefined, beliefTile: undefined, beliefFaith: undefined }), 0, 50)).toBe(0);
  });
  it("divide a realm by its land, the most kept first", () => {
    const [, west, east] = realmFaiths(p, 60);
    expect(west.map((s) => s.faith)).toEqual([1, 2]);
    expect(west[0].share).toBeCloseTo(8 / 14, 9);
    expect(east).toEqual([]);
  });
  it("are held by realms and towns, the larger town first", () => {
    expect(heldBy(p, 1, 20)).toEqual({ realms: [{ realm: 1, share: 1 }], towns: [1, 0] });
    expect(heldBy(p, 1, 60).towns).toEqual([1]);
    expect(heldBy(p, 2, 60)).toEqual({ realms: [], towns: [0] });
  });
  it("know what they broke from and what broke from them, and stand for their years", () => {
    expect([branches(p.faiths!, 1), rootOf(p.faiths!, 2), rootOf(p.faiths!, 3)]).toEqual([[2], 1, 3]);
    expect([5, 10, 89, 90].map((y) => faithStands(p.faiths![0], y))).toEqual([false, true, true, false]);
    expect(rootOf([faith("A", 0, { parent: 2 }), faith("B", 0, { parent: 1 })], 1)).toBeGreaterThan(0);
  });
  it("are told of by whole names, and keep a parent's sign but no stranger's", () => {
    expect([eventsOfFaith(p, 1).length, eventsOfFaith(p, 3).length]).toEqual([1, 0]);
    expect(signOf(p.faiths!, 2)).toBe(signOf(p.faiths!, 1));
    expect(signOf(p.faiths!, 3)).not.toBe(signOf(p.faiths!, 1));
  });
  it("have a layer and are found by name, their founders too, only where there are any", () => {
    expect(layersOf(p).map((l) => l.value)).toContain("faiths");
    expect(layersOf(made({ faiths: [] })).map((l) => l.value)).not.toContain("faiths");
    const names = everyName(p);
    expect(searchNames(names, "reform", 60).map((n) => n.kind)).toEqual(["faith", "founder"]);
    expect(names.find((n) => n.name === "The Flame")).toMatchObject({ from: 10, to: 89 });
  });
});

describe("a heightmap", () => {
  const w = hexWorld(p), field = heightField(w);
  it("has each hex's own height at its middle, and nothing past its corners' between", () => {
    for (let t = 0; t < TILES; t++) expect(field(...center(w, t))).toBeCloseTo(w.elevation[t], 3);
    for (const t of [at(8, 4), at(9, 5), at(15, 8)]) {
      const [a, b] = [t, neighbor(w, t, 0)], [x, y] = center(w, t), mid = field(x + 0.5, y);
      expect(mid).toBeGreaterThanOrEqual(Math.min(w.elevation[a], w.elevation[b]) - 1e-6);
      expect(mid).toBeLessThanOrEqual(Math.max(w.elevation[a], w.elevation[b]) + 1e-6);
    }
  });
  it("runs on without a step from one place to the next", () => {
    for (let y = 1; y < 10; y += 0.37) for (let x = 5; x < 20; x += 0.01) expect(Math.abs(field(x + 0.01, y) - field(x, y))).toBeLessThan(90);
  });
  const map = heightmapOf(w, 512);
  it("keeps the map's shape, and the sea on the percent it says: land above it, water below", () => {
    const f = frameOf(w);
    expect([map.width, map.height]).toEqual([512, Math.round((512 * (f.y1 - f.y0)) / (f.x1 - f.x0))]);
    for (let t = 0; t < TILES; t++) {
      const [x, y] = center(w, t), i = Math.floor(((x - f.x0) / (f.x1 - f.x0)) * 512), j = Math.floor(((y - f.y0) / (f.y1 - f.y0)) * map.height), share = map.gray[j * 512 + i] / 65535;
      if (w.elevation[t] > 100) expect(share).toBeGreaterThan(map.sea / 100);
      if (w.elevation[t] < 0) expect(share).toBeLessThan(map.sea / 100);
    }
    expect(heightmapOf(hexWorld(made({ elevation: b64(new Int16Array(TILES).fill(300)) })), 64).sea).toBe(0);
  });
  it("is a 16-bit PNG that unpacks to the same heights", async () => {
    const file = Buffer.from(await (await grayPng(map)).arrayBuffer());
    expect([file.toString("latin1", 1, 4), file.readUInt32BE(16), file.readUInt32BE(20), file[24], file[25]]).toEqual(["PNG", map.width, map.height, 16, 0]);
    const raw = inflateSync(file.subarray(41, 41 + file.readUInt32BE(33))), line = 1 + 2 * map.width;
    const row = Math.floor(map.height / 2), back: number[] = [];
    for (let c = 0, hi = 0, lo = 0; c < map.width; c++) { hi = (hi + raw[row * line + 1 + 2 * c]) & 255; lo = (lo + raw[row * line + 2 + 2 * c]) & 255; back.push(hi * 256 + lo); }
    expect(back).toEqual([...map.gray.subarray(row * map.width, (row + 1) * map.width)]);
  });
});
