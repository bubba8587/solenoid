// [[A1]] visualGraphCalculator: what the World surface works out: a thing's note in the vault, and the saved picture.
import { describe, it, expect } from "vitest";
import type { HexMapPayload } from "../../../src/graph/chartValue";
import { notePath } from "../../../src/graph/components/worldMap/EditableName";
import { pictureFrame, quietCorner } from "../../../src/graph/components/worldMap/mapPicture";
import { lengthText, roundKm } from "../../../src/graph/components/worldMap/mapScale";
import { found, leadOf } from "../../../src/graph/components/worldMap/findMarks";
import { regionBox } from "../../../src/graph/components/worldMap/regions";
import { hexAbove, hexesAbove, levelOf, tileName, waysIn } from "../../../src/graph/components/worldMap/worldLevels";

const COLS = 60, ROWS = 40;
const zero = (unit: number) => Buffer.alloc(COLS * ROWS * unit).toString("base64");
const world = (land: (c: number, r: number) => boolean): HexMapPayload => ({
  kind: "hexmap", cols: COLS, rows: ROWS, tileKm: 20, years: 0, year: 0, yearWired: false, layer: "terrain",
  elevation: zero(2), temperature: zero(1), rainfall: zero(2), feeds: zero(4), flow: zero(4), down: zero(4), biomes: [],
  biome: Buffer.from(Uint8Array.from({ length: COLS * ROWS }, (_, t) => (land(t % COLS, Math.floor(t / COLS)) ? 6 : 0))).toString("base64"),
  rivers: [], lands: [], realms: [], settlements: [], censusEvery: 10, changeYear: "", changeTile: "", changeRealm: "", events: [], roads: [], places: [], finds: [], goods: "", goodNames: [],
});

describe("a thing's note", () => {
  const notes = [{ kind: "realm", name: "Bazut", path: "Realms/Bazut.md" }, { kind: "settlement", name: "Bazut", path: "Towns/Bazut.md" }];
  it("is found by its kind and its name, whatever the case", () => {
    expect(notePath({ notes }, "settlement", "bazut ")).toBe("Towns/Bazut.md");
    expect(notePath({ notes }, "realm", "Bazut")).toBe("Realms/Bazut.md");
    expect(notePath({ notes }, "river", "Bazut")).toBeUndefined();
    expect(notePath({}, "realm", "Bazut")).toBeUndefined();
  });
});

describe("the picture", () => {
  const p = world(() => false);
  const seen = (whole: boolean) => ({ view: { x: 10, y: 10, k: 20 }, width: 800, height: 600, whole });
  it("is the whole map in its own shape, or the part of it on screen with nothing past its edge", () => {
    const all = pictureFrame({ payload: p, seen: seen(true) });
    expect(all.width).toBeCloseTo(COLS * all.view.k, 6);
    const part = pictureFrame({ payload: p, seen: seen(false) });
    expect(part.view.x - part.width / 2 / part.view.k).toBeCloseTo(-0.25, 6);
    expect(part.width).toBeLessThan(800);
    expect(part.view.k).toBe(20);
  });
  it("sets its cartouche where there is least land, low on the left when nowhere has any", () => {
    const box = { width: 300, height: 200 };
    const at = (q: HexMapPayload) => { const f = pictureFrame({ payload: q, seen: seen(true) }); return [quietCorner(q, f, box, 16), f] as const; };
    const [low, f] = at(p);
    expect(low).toEqual({ x: 16, y: f.height - 216 });
    expect(at(world((c, r) => !(c > 40 && r < 15)))[0]).toEqual({ x: f.width - 316, y: 16 });
  });
  it("measures in round lengths", () => {
    expect([3, 74, 199, 200, 999, 0.4].map(roundKm)).toEqual([2, 50, 100, 200, 500, 0.2]);
    expect([1200, 0.2].map(lengthText)).toEqual(["1,200 km", "200 m"]);
  });
});

describe("finds", () => {
  const finds = [{ kind: "Ruin", name: "Old Ost", tile: 5, since: 300, text: "", leads: 1 }, { kind: "Lair", name: "The Maw", tile: 9, since: 500, text: "", leads: null }];
  it("are there from their year on, and all of them in a world with no years", () => {
    expect([299, 300].map((y) => found(finds[0], y, 1000))).toEqual([false, true]);
    expect(found(finds[1], 0, 0)).toBe(true);
  });
  it("lead to another once that one is there too", () => {
    expect(leadOf(finds, finds[0], 400, 1000)).toBeUndefined();
    expect(leadOf(finds, finds[0], 500, 1000)?.name).toBe("The Maw");
    expect(leadOf(finds, finds[1], 900, 1000)).toBeUndefined();
  });
});

describe("a tile gone into", () => {
  const p: HexMapPayload = {
    ...world(() => true), years: 1000,
    settlements: [{ name: "Ost", tile: 5, founded: 100, abandoned: 300, harbor: false, people: [] }],
    places: [{ name: "Tower", tile: 6, from: null, to: null }],
    finds: [{ kind: "Ruin", name: "Old Ost", tile: 5, since: 300, text: "", leads: null }],
  };
  it("is called by its town, its place, its find, or where it is", () => {
    expect(tileName(p, 5, 200)).toBe("Ost");
    expect(tileName(p, 5, 300)).toBe("Old Ost");
    expect(tileName(p, 6, 0)).toBe("Tower");
    expect(tileName(p, 2 * COLS + 7, 0)).toBe("8, 3");
  });
  it("lies on the map above where its kilometers put it, a region of a region too", () => {
    const inner = { ...p, tileKm: 2, atKm: [100, 60] as [number, number] };
    const b = regionBox(p, inner);
    expect(b.x0).toBeCloseTo(5 - 0.025, 9);
    expect(b.x1 - b.x0).toBeCloseTo(COLS / 10, 9);
    const b2 = regionBox(inner, { ...p, tileKm: 0.2, atKm: [104, 62] });
    expect(b2.x0).toBeCloseTo(2 - 0.025, 9);
  });  it("opens the levels under it, the most natural first, and nothing past a property", () => {
    const labels = (level: Parameters<typeof waysIn>[1], tile: number, year = 200, built = false) => waysIn(p, level, tile, year, built).map((w) => w.label);
    expect(labels("world", 5)).toEqual(["Go In", "Go Into Ost"]);
    expect(labels("country", 5)).toEqual(["Go Into Ost", "Go In"]);
    expect(labels("country", 5, 400)).toEqual(["Go In", "Go Inside Old Ost"]);
    expect(labels("province", 5)).toEqual(["Go Into Ost"]);
    expect(labels("province", 5, 400)).toEqual(["Go Inside Old Ost"]);
    expect(labels("province", 9)).toEqual([]);
    expect(labels("town", 6)).toEqual(["Go Inside Tower"]);
    expect(labels("town", 9, 200, true)).toEqual(["Go Inside"]);
    expect(labels("town", 9)).toEqual([]);
    expect(labels("property", 5, 200, true)).toEqual([]);
  });
  it("is at the level its step says, or a card's own map at what it holds", () => {
    expect(levelOf(p, { kind: "country", realm: 1 })).toBe("country");
    expect([p, { ...p, atKm: [0, 0] as [number, number] }, { ...p, town: { name: "Ost", walls: [] } }].map((x) => levelOf(x))).toEqual(["world", "province", "town"]);
  });
  it("is outlined on its own map where it lies on the one above", () => {
    const inner = { ...p, tileKm: 2, atKm: [100, 60] as [number, number] }, h = hexesAbove(p, 5, inner);
    expect(h.k).toBe(10);
    expect(hexAbove(h, 5)).toEqual([0, -30]);
    expect(hexAbove(h, COLS + 5)[0]).toBeCloseTo(5, 9);
  });
});
