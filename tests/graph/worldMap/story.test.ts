// [[A1]] visualGraphCalculator: what the World surface tells of a realm or a town, finds by name, and draws for them.
import { describe, it, expect } from "vitest";
import type { HexMapPayload } from "../../../src/graph/chartValue";
import { CHARGES, arms } from "../../../src/graph/components/worldMap/arms";
import { hexWorld, holdCounts, oneOfEach } from "../../../src/graph/components/worldMap/hexMapData";
import { floorsOf, hiddenRooms, playersPlan, wallThrough } from "../../../src/graph/components/worldMap/hexMapPlan";
import { contour } from "../../../src/graph/components/worldMap/hexMapShapes";
import { fieldTiles } from "../../../src/graph/components/worldMap/hexMapWorks";
import { everyName, plain, searchNames, yearFor, yearsText } from "../../../src/graph/components/worldMap/searchWorld";
import { wayText } from "../../../src/graph/components/worldMap/wayText";
import { eventsOfTown, findsOfRealm, rulerIn, tells, townsOf, worldStory } from "../../../src/graph/components/worldMap/worldStory";

const COLS = 20, ROWS = 12, TILES = COLS * ROWS;
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
const zero = (unit: number) => Buffer.alloc(TILES * unit).toString("base64");
const at = (c: number, r: number) => r * COLS + c;

/** Two realms: Ost holds everything west, and takes Umgor's town in 50. */
function made(over: Partial<HexMapPayload> = {}): HexMapPayload {
  const years: number[] = [], tiles: number[] = [], realms: number[] = [];
  for (let t = 0; t < TILES; t++) { years.push(0); tiles.push(t); realms.push(t % COLS < 10 ? 1 : 2); }
  years.push(50); tiles.push(at(15, 6)); realms.push(1);
  return {
    kind: "hexmap", cols: COLS, rows: ROWS, tileKm: 2, atKm: [0, 0], years: 100, year: 0, yearWired: false, layer: "terrain",
    elevation: zero(2), temperature: zero(1), rainfall: zero(2), feeds: b64(new Uint32Array(TILES).fill(500)), flow: zero(4), down: b64(new Uint32Array(TILES).fill(0xffffffff)),
    biomes: ["Ocean", "Coast", "Lake", "Ice", "Tundra", "Taiga", "Grassland", "Forest"], biome: b64(new Uint8Array(TILES).fill(6)),
    rivers: [{ name: "River Lysil", path: [at(2, 2), at(3, 2), at(4, 2)] }], lands: [],
    realms: [
      { name: "Ost", founded: 0, fallen: null, color: 2, seats: [[0, at(5, 6)]], rulers: [{ name: "Óttar", from: 0, to: 40, end: "Died in bed" }, { name: "Sigrún", from: 40, to: null, end: "" }] },
      { name: "Umgor", founded: 0, fallen: 80, color: 9, seats: [[0, at(15, 6)]], rulers: [] },
    ],
    settlements: [
      { name: "Østmark", tile: at(5, 6), founded: 0, abandoned: null, harbor: false, people: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100] },
      { name: "Gor", tile: at(15, 6), founded: 0, abandoned: 90, harbor: true, people: [50, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0] },
    ],
    censusEvery: 10, changeYear: b64(new Uint16Array(years)), changeTile: b64(new Uint32Array(tiles)), changeRealm: b64(new Uint16Array(realms)),
    events: [{ year: 50, kind: "Conquest", realm: 1, other: 2, tile: at(15, 6), text: "Ost took Gor from Umgor." }, { year: 60, kind: "Plague", realm: 1, other: 0, tile: null, text: "Fever in Gorost." }],
    roads: [], places: [], finds: [{ kind: "Relic", name: "Crown of Umgor", tile: 7, since: 80, text: "Lost with the last of them.", leads: null }], goods: "", goodNames: [], ...over,
  };
}
const p = made(), world = hexWorld(p);

describe("a realm's story", () => {
  const story = worldStory(p);
  it("counts its people and its tiles at each census, by who held each town then", () => {
    expect([...story.people[1]].slice(3, 6)).toEqual([400, 500, 650]);
  });
  it("follows a town from hand to hand", () => {
    expect([49, 50].map((y) => story.holder(at(15, 6), y))).toEqual([2, 1]);
    expect(townsOf(p, 1, 60).map((s) => s.name)).toEqual(["Østmark", "Gor"]);
    expect(townsOf(p, 1, 95).map((s) => s.name)).toEqual(["Østmark"]);
    expect([...holdCounts(world, 50, 2)]).toEqual([0, 121, 119]);
  });
  it("knows who ruled, and names only whole words", () => {
    expect([10, 40, 99].map((y) => rulerIn(p.realms[0].rulers, y)?.name)).toEqual(["Óttar", "Sigrún", "Sigrún"]);
    expect([tells("Gorost burned", "Gor"), tells("They took Gor.", "Gor"), tells("anything", "")]).toEqual([false, true, false]);
    expect(eventsOfTown(p, p.settlements[1]).map((e) => e.year)).toEqual([50]);
    expect([1, 2].map((r) => findsOfRealm(p, r).length)).toEqual([0, 1]);
  });
});

describe("Find", () => {
  const names = everyName(p);
  it("reads a name by any part of it, accents and case aside", () => {
    expect(plain("Ørsted Þór")).toBe("orsted thor");
    expect(searchNames(names, "ostm", 50)[0].name).toBe("Østmark");
    expect(searchNames(names, "SIGRUN", 50)[0]).toMatchObject({ kind: "ruler", what: "Ruler of Ost" });
    expect(searchNames(names, "  ", 50)).toEqual([]);
  });
  it("puts what is there this year first, and says the year nearest for what isn't", () => {
    expect(searchNames(names, "umgor", 90).map((n) => n.name)).toEqual(["Umgor", "Crown of Umgor"]);
    const umgor = names.find((n) => n.name === "Umgor")!;
    expect([yearFor(umgor, 20), yearFor(umgor, 95)]).toEqual([20, 79]);
    expect(yearsText(umgor)).toBe("0 to 79");
  });
  it("puts a find or a place with a word in its name before a ruler who has it, and a town that starts with it before both", () => {
    const list = everyName(made({
      finds: [{ kind: "Tomb", name: "Grave of Saldino the Mourner", tile: 7, since: 0, text: "", leads: null }],
      realms: [{ ...p.realms[0], rulers: [{ name: "Saldino the Mourner", from: 0, to: null, end: "" }] }],
      settlements: [{ ...p.settlements[0], name: "Saldinova" }],
    }));
    expect(searchNames(list, "saldino", 50).map((n) => n.kind)).toEqual(["settlement", "find", "ruler"]);
    expect(searchNames(list, "saldino the mourner", 50)[0].kind).toBe("ruler");
  });
  it("tells two pieces of one landmass once", () => {
    const lands = [{ name: "Chinokoku", tile: 3, tiles: 40 }, { name: "Holm", tile: 9, tiles: 50 }, { name: "Chinokoku", tile: 5, tiles: 90 }];
    expect(oneOfEach(lands)).toEqual([{ name: "Chinokoku", tile: 5, tiles: 130 }, { name: "Holm", tile: 9, tiles: 50 }]);
  });
  it("keeps what is hidden in a building to itself", () => {
    expect(everyName(made({ plan: { kind: "tomb", name: "Barrow", floor: 0, floors: ["Tomb"] } })).some((n) => n.kind === "find")).toBe(false);
  });
});

describe("a coat of arms", () => {
  it("is the same for a name each time, and another for another", () => {
    expect(arms("Ost", 2)).toEqual(arms("Ost", 2));
    const many = Array.from({ length: 40 }, (_, i) => JSON.stringify(arms(`Realm ${i}`, i % 24)));
    expect(new Set(many).size).toBeGreaterThan(34);
  });
  it("is one color and one metal, with a charge it can draw", () => {
    for (let i = 0; i < 60; i++) {
      const { charge, color, metal, words } = arms(`Realm ${i}`, i % 24);
      expect(color).not.toBe(metal);
      expect(words).toMatch(/gold|silver/i);
      if (charge) expect(CHARGES[charge]).toBeDefined();
    }
  });
});

describe("what people made of the ground", () => {
  it("is fields round where they live, more with more people, and none on the water", () => {
    const few = fieldTiles(world, p, 0), many = fieldTiles(world, p, 100);
    expect(few.size).toBeGreaterThan(0);
    expect(many.size).toBeGreaterThanOrEqual(few.size);
    const wet = made({ biome: b64(new Uint8Array(TILES).fill(0)) });
    expect(fieldTiles(hexWorld(wet), wet, 100).size).toBe(0);
  });
});

describe("a floor plan", () => {
  const B = ["Outside", "Wall", "Stone floor", "Door", "Moss"], biome = new Uint8Array(TILES);
  for (let r = 3; r <= 7; r++) for (let c = 3; c <= 12; c++) biome[at(c, r)] = r === 3 || r === 7 || c === 3 || c === 12 || c === 7 ? 1 : 2;
  biome[at(7, 5)] = 3;
  biome[at(4, 4)] = 4;
  const plan = made({ biomes: B, biome: b64(biome) }), w = hexWorld(plan), floor = floorsOf(plan, w);
  it("reads its ground by name, one it doesn't know as stone", () => {
    expect([at(0, 0), at(3, 3), at(7, 5), at(4, 4)].map((t) => floor[t])).toEqual(["outside", "wall", "door", "stone"]);
  });
  it("sets a door across the way through", () => {
    const side = wallThrough(w, floor, at(7, 5));
    expect([1, 2]).toContain(side);
  });
  it("shows the players no secret door, nor the room behind it", () => {
    const names = ["Outside", "Wall", "Stone floor", "Secret door"], g = biome.map((b) => (b === 4 ? 2 : b));
    const years: number[] = [], tiles: number[] = [], realms: number[] = [];
    g.forEach((b, t) => { if (b === 2) { years.push(0); tiles.push(t); realms.push(t % COLS < 7 ? 1 : 2); } });
    const q = made({
      biomes: names, biome: b64(g), plan: { kind: "Castle", name: "Keep", floor: 0, floors: ["Hall"] }, places: [{ name: "Way in", tile: at(4, 5), from: null, to: null }],
      changeYear: b64(new Uint16Array(years)), changeTile: b64(new Uint32Array(tiles)), changeRealm: b64(new Uint16Array(realms)),
    });
    const shown = playersPlan(q, hexWorld(q));
    expect([at(7, 5), at(9, 5), at(5, 5)].map((t) => shown[t])).toEqual(["wall", "wall", "stone"]);
    expect([...hiddenRooms(q, hexWorld(q))]).toEqual([2]);
  });
  it("is drawn round in closed loops, a hole in it as one more", () => {
    const loops = contour(w, (t) => floor[t] === "wall" || floor[t] === "door", 0);
    expect(loops.length).toBe(3);
    expect(contour(w, () => false, 2)).toEqual([]);
  });
});

describe("a way", () => {
  it("is told as a traveler would", () => {
    expect(wayText({ km: 212.4, days: 9, ships: false })).toBe("212 km, 9 days on foot, 5.5 days on horseback");
    expect(wayText({ km: 6.24, days: 0.25, ships: true })).toBe("6.2 km, a few hours on foot and by ship");
  });
});
