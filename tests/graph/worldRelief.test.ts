// [[A1]] visualGraphCalculator, [[worldbuilding-pack#A land of your own]]: a picture kept on Hex World and the land made from it.
import { describe, expect, it } from "vitest";
import { drawnLand, keptSize, reliefGrays, reliefText, rowsFor, seaInName } from "../../src/graph/worldRelief";
import { HexWorldNode } from "../../src/graph/nodes/world";
import { extractInit } from "../../src/graph/nodeInit";
import type { FrameValue } from "../../src/graph/frame";

const col = (f: unknown, name: string) => (f as FrameValue).columns.find((c) => c.name === name)!.values;

describe("a picture as the land", () => {
  it("is kept small, in its own shape, as gray", () => {
    expect(keptSize(4000, 2000)).toEqual([256, 128]);
    expect(keptSize(90, 60)).toEqual([90, 60]);
    expect(rowsFor(120, 300, 200)).toBe(92);
  });
  it("makes high ground where it is light and sea where it is black, and is saved with the card", () => {
    const wide = 60, tall = 40, gray = new Uint8Array(wide * tall);
    for (let y = 8; y < 32; y++) for (let x = 6; x < 54; x++) gray[y * wide + x] = 20 + (x - 6) * 4;
    const node = new HexWorldNode({ relief: reliefText(gray, wide, tall), reliefName: "east.png" });
    const { tiles } = node.data({ cols: [60], rows: [46] });
    const at = (c: number, r: number) => col(tiles, "Elevation")[(r - 1) * 60 + c - 1] as number;
    expect(at(2, 2)).toBeLessThan(0);
    expect(at(50, 23)).toBeGreaterThan(at(12, 23) + 2000);
    expect(new HexWorldNode(extractInit(node) as never)).toMatchObject({ relief: node.relief, reliefName: "east.png" });
    // Another seed is another people on the same land.
    const other = col(node.data({ cols: [60], rows: [46], seed: [9] }).tiles, "Elevation") as number[];
    expect(other.map((e) => e > 0)).toEqual((col(tiles, "Elevation") as number[]).map((e) => e > 0));
  });

  // A round island in a picture 60 by 40, by the color of each pixel at its distance from the middle.
  type Color = [number, number, number, number?];
  const painted = (of: (far: number, x: number, y: number) => Color) => new Uint8ClampedArray(Array.from({ length: 2400 }, (_, i) => { const x = i % 60, y = Math.floor(i / 60), [r, g, b, a = 255] = of(Math.hypot(x - 30, y - 20) / 20, x, y); return [r, g, b, a]; }).flat());
  const middle = 20 * 60 + 30, share = (d: Uint8ClampedArray) => drawnLand(d, 60, 40)!.filter(Boolean).length / 2400;
  const CIRCLE = Math.PI * 14 * 14 / 2400;

  it.each<[string, (far: number, x: number, y: number) => Color]>([
    ["black and white", (f) => (f < 0.7 ? [255, 255, 255] : [0, 0, 0])],
    ["dark land on pale paper", (f) => (f < 0.7 ? [70, 60, 50] : [236, 228, 210])],
    ["a green island in a blue sea", (f) => (f < 0.7 ? [123, 182, 97] : [74, 127, 181])],
    ["a map in many colors", (f, x) => (f > 0.7 ? [74, 127, 181] : f < 0.2 ? [250, 250, 250] : x > 30 ? [200, 170, 90] : [60, 130, 60])],
    ["black land on nothing", (f) => (f < 0.7 ? [0, 0, 0] : [0, 0, 0, 0])],
    ["soft edges", (f) => { const v = Math.max(0, Math.min(255, (0.8 - f) * 1275)); return [v, v, v]; }],
  ])("a coast drawn as %s is that coast", (_, of) => {
    const d = painted(of);
    expect(drawnLand(d, 60, 40)![middle]).toBe(true);
    expect(drawnLand(d, 60, 40)![0]).toBe(false);
    expect(Math.abs(share(d) - CIRCLE)).toBeLessThan(0.05);
    expect(new Set(reliefGrays(d, 60, 40))).toEqual(new Set([0, 255]));
  });

  it("a heightmap stays one, however much of it is sea, and its name may say how high that is", () => {
    const island = (wide: number) => painted((f) => { const v = Math.max(0, (wide - f) / wide * 255); return [v, v, v]; });
    for (const wide of [0.4, 0.8, 1.6]) expect(drawnLand(island(wide), 60, 40)).toBeNull();
    // Low country round a ridge: most of the land within a few dozen shades of itself.
    const ridge = painted((f, _, y) => { const v = f > 0.95 ? 0 : 40 + (0.95 - f) * 70 + Math.max(0, 1 - Math.abs(y - 16) / 4) * 130; return [v, v, v]; });
    expect(drawnLand(ridge, 60, 40)).toBeNull();
    const cut = painted((f) => (f < 0.8 ? [255 - f * 300, 255 - f * 300, 255 - f * 300] : [0, 0, 0, 0]));
    expect(drawnLand(cut, 60, 40)).toBeNull();
    expect(seaInName("Aurenne heightmap, sea at 54%.png")).toBe(0.54);
    const grays = reliefGrays(island(1.6), 60, 40, 0.5);
    expect(grays.filter((g) => g > 0).length / 2400).toBeCloseTo(Math.PI * 16 * 16 / 2400, 1);
  });
});
