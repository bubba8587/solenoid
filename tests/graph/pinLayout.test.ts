// [[A1]] visualGraphCalculator, [[pinned-cards#The layout]]
import { describe, expect, it } from "vitest";
import { layoutPins, readingOrder, tileToward, type PinCard } from "../../src/graph/pinLayout";

/** A seeded roll, so a failure repeats. */
const roller = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const W = 1500, H = 900;
const random = (n: number, r: () => number): PinCard[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, cx: r() * 9000, cy: r() * 4000, w: 120 + r() * 300, h: 60 + r() * 400 }));

describe("layoutPins", () => {
  it("draws every card once, on the screen, none over another", () => {
    const r = roller(7);
    for (let n = 1; n <= 40; n++) for (const [w, h] of [[W, H], [360, 700]]) {
      const cards = random(n, r), tiles = layoutPins(cards, w, h);
      expect(tiles.map((t) => t.id).sort()).toEqual(cards.map((c) => c.id).sort());
      for (const t of tiles) {
        expect(Math.min(t.x, t.y, w - t.x - t.w, h - t.y - t.h), `${n} cards on ${w}`).toBeGreaterThan(-0.01);
        for (const u of tiles) if (u !== t) {
          const apart = Math.max(u.x - t.x - t.w, t.x - u.x - u.w, u.y - t.y - t.h, t.y - u.y - u.h);
          expect(apart, `${n} cards on ${w}`).toBeGreaterThan(-0.01);
        }
      }
    }
  });

  it("keeps the corners of a square, and cards stacked on one spot apart", () => {
    const at = (id: string, cx: number, cy: number): PinCard => ({ id, cx, cy, w: 200, h: 120 });
    const t = Object.fromEntries(layoutPins([at("br", 900, 900), at("tl", 0, 0), at("tr", 900, 0), at("bl", 0, 900)], W, H).map((x) => [x.id, x]));
    expect(t.tl.x).toBeLessThan(t.tr.x);
    expect(t.bl.x).toBeLessThan(t.br.x);
    expect(t.tl.y).toBeLessThan(t.bl.y);
    expect(t.tr.y).toBeLessThan(t.br.y);
    expect(layoutPins([at("a", 5, 5), at("b", 5, 5)], W, H)).toHaveLength(2);
    expect(layoutPins([], W, H)).toEqual([]);
  });
});

describe("moving between tiles", () => {
  it("an arrow never moves against itself, and the number keys cover every tile once", () => {
    const r = roller(11);
    for (let k = 0; k < 40; k++) {
      const tiles = layoutPins(random(2 + (k % 14), r), W, H);
      expect(new Set(readingOrder(tiles)).size).toBe(tiles.length);
      for (const t of tiles) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const to = tiles.find((u) => u.id === tileToward(tiles, t.id, dx, dy));
        if (to) expect((to.x + to.w / 2 - t.x - t.w / 2) * dx + (to.y + to.h / 2 - t.y - t.h / 2) * dy).toBeGreaterThan(0);
      }
    }
  });
});
