// [[C100]] chartIsAValue, [[distribution-pack#Location Board]]
import { describe, it, expect } from "vitest";
import { boardLayout } from "../../src/graph/components/locationBoardLayout";

const names = (n: number, w: string) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}`);
const at = (locations: number, items: number, W: number, H: number) => boardLayout({
  locations: names(locations, "Location"), items: names(items, "Item number"), years: false,
  legend: ["Late", "At risk", "To order", "On order", "To send", "On the way", "On site"], W, H, fscale: 1,
});

describe("Location Board layout", () => {
  it("fits the grid, its header and its legend in any box", () => {
    for (const [l, i, W, H] of [[3, 4, 318, 200], [8, 10, 318, 260], [8, 10, 1400, 800], [40, 12, 700, 400], [5, 200, 700, 300], [300, 300, 318, 200]] as const) {
      const L = at(l, i, W, H);
      const tail = L.rows < l ? 1 : 0;
      expect(L.headerH + (L.rows + tail) * L.rowH + L.legendH, `${l}×${i} in ${W}×${H}`).toBeLessThanOrEqual(H + 0.01);
      expect(L.x0 + (L.bars ? L.cellW : L.cellW * i) + L.totalW, `${l}×${i} in ${W}×${H}`).toBeLessThanOrEqual(W + 0.01);
    }
  });
  it("draws bars when the items are too many for a cell each, and counts the locations that don't fit", () => {
    expect([at(5, 200, 700, 300).bars, at(5, 10, 700, 300).bars]).toEqual([true, false]);
    expect([at(100, 10, 700, 300).rows < 100, at(8, 10, 700, 300).rows]).toEqual([true, 8]);
  });
});
