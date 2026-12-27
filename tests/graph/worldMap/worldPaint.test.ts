// [[worldbuilding-pack#Painted tiles]], [[B15]] leanCore: a world's paint as text, and what a stroke does to it.
import { describe, it, expect } from "vitest";
import { applyStroke, formatPaint, noPaint, parsePaint, resizePaint } from "../../../src/graph/components/worldMap/worldPaint";

const read = (t: string) => parsePaint(t)!;
const LAND = new Array<number>(9600).fill(300), SEA = new Array<number>(9600).fill(-900);

describe("the paint's text", () => {
  it("reads and writes the same", () => {
    const text = "120x80|512-530e300,531e-200b5,700b3";
    const p = read(text);
    expect([p.cols, p.rows, p.height.size, p.biome.size]).toEqual([120, 80, 20, 2]);
    expect(formatPaint(p)).toBe(text);
  });
  it("the same paint is the same text, however it was written", () => {
    expect(formatPaint(read("10x4|7e5,5e5,6e5,2e0,9b4,9e1"))).toBe("10x4|5-7e5,9e1b4");
    expect(formatPaint(read("10x4|3e+5"))).toBe("10x4|3e5");
  });
  it("no paint is no text, and a text that isn't paint is null", () => {
    expect(formatPaint(noPaint(10, 4))).toBe("");
    expect(read("").height.size).toBe(0);
    expect(parsePaint("hello")).toBeNull();
    expect(parsePaint("10x4|5q")).toBeNull();
  });
  it("holds only tiles on the map, a run past its end cut short", () => {
    expect(formatPaint(read("10x4|38-900000000e5"))).toBe("10x4|38-39e5");
  });
  it("round trips any strokes", () => {
    let state = 5;
    const chance = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    let p = noPaint(120, 80);
    for (let i = 0; i < 80; i++) {
      const tool = (["raise", "lower", "water", "clear", "biome"] as const)[Math.floor(chance() * 5)];
      const from = Math.floor(chance() * 9500), tiles = Array.from({ length: 30 }, (_, k) => from + k);
      p = applyStroke(p, tool === "biome" ? { tool, biome: 3 + Math.floor(chance() * 12), isWater: () => false } : { tool }, tiles, LAND);
      const back = read(formatPaint(p));
      if (p.height.size + p.biome.size > 0) expect(back).toEqual(p);
      expect(formatPaint(back)).toBe(formatPaint(p));
    }
  });
  it("another size keeps each tile's column and row, and drops the ones off it", () => {
    expect(formatPaint(resizePaint(read("10x4|12e5,19e6,32b4"), 6, 3))).toBe("6x3|8e5");
  });
});

describe("a stroke", () => {
  it("leaves the paint it was given alone, and takes a tile once", () => {
    const p = noPaint(120, 80), next = applyStroke(p, { tool: "raise" }, [4, 4, 5], LAND);
    expect(p.height.size).toBe(0);
    expect([...next.height]).toEqual([[4, 200], [5, 200]]);
  });
  it("Raise lifts the sea bed into land, and Water sinks land under it", () => {
    expect(SEA[0] + applyStroke(noPaint(120, 80), { tool: "raise" }, [0], SEA).height.get(0)!).toBeGreaterThan(0);
    const wet = applyStroke(read("120x80|0e100b6"), { tool: "water" }, [0], LAND);
    // 300 m as it stands has the 100 painted in it.
    expect(wet.height.get(0)).toBe(-260);
    expect(wet.biome.size).toBe(0);
    expect(formatPaint(applyStroke(noPaint(120, 80), { tool: "water" }, [0], SEA))).toBe("");
  });
  it("Biome plants the land it crosses and leaves the water", () => {
    const next = applyStroke(noPaint(120, 80), { tool: "biome", biome: 7, isWater: (t) => t !== 5 }, [4, 5, 6], LAND);
    expect(formatPaint(next)).toBe("120x80|5b7");
  });
  it("Clear takes the paint off, back to no text", () => {
    expect(formatPaint(applyStroke(read("120x80|3-5e200b4"), { tool: "clear" }, [3, 4, 5], LAND))).toBe("");
  });
});
