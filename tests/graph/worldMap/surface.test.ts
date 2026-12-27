// [[A1]] visualGraphCalculator: what the World surface works out: a thing's note in the vault, and the saved picture.
import { describe, it, expect } from "vitest";
import type { HexMapPayload } from "../../../src/graph/chartValue";
import { notePath } from "../../../src/graph/components/worldMap/EditableName";
import { pictureFrame, quietCorner, roundKm } from "../../../src/graph/components/worldMap/mapPicture";

const COLS = 60, ROWS = 40;
const zero = (unit: number) => Buffer.alloc(COLS * ROWS * unit).toString("base64");
const world = (land: (c: number, r: number) => boolean): HexMapPayload => ({
  kind: "hexmap", cols: COLS, rows: ROWS, tileKm: 20, years: 0, year: 0, yearWired: false, layer: "terrain",
  elevation: zero(2), temperature: zero(1), rainfall: zero(2), feeds: zero(4), flow: zero(4), down: zero(4), biomes: [],
  biome: Buffer.from(Uint8Array.from({ length: COLS * ROWS }, (_, t) => (land(t % COLS, Math.floor(t / COLS)) ? 6 : 0))).toString("base64"),
  rivers: [], lands: [], realms: [], settlements: [], censusEvery: 10, changeYear: "", changeTile: "", changeRealm: "", events: [], roads: [], places: [],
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
    expect([3, 74, 199, 200, 999, 0.4].map(roundKm)).toEqual([2, 50, 100, 200, 500, 1]);
  });
});
