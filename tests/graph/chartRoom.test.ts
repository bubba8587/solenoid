// [[C100]] chartIsAValue, [[chart-figures#What a figure shows at its size]], [[chart-figures#Combined pieces]]
// How much a figure draws in the room it has: its bars, its legend, its names, and the parts too small to see.
import { beforeEach, describe, expect, it } from "vitest";
import { barRows, barsFit, ringsFit, stagesFit, thinBars } from "../../src/graph/components/chartCore";
import { drawsNames, legendFit, legendMaxRows, moreText, roomyFontsize } from "../../src/graph/components/figureRoom";
import { combineSmall, isCombined, type Combined, type Part } from "../../src/graph/components/combineSmall";
import { mapLegendFit } from "../../src/graph/geo/usMapLegend";
import { drillBack, drillFigure } from "../../src/graph/components/expandFigure";
import { chartPopup } from "../../src/graph/chartPopupStore";
import type { ChartValue } from "../../src/graph/chartValue";
import { mulberry32 } from "../../src/graph/monteCarlo";

const rnd = mulberry32(20261230);
const noise = (n: number) => Array.from({ length: n }, () => (rnd() - 0.5) * 1000);

describe("bars at their least width", () => {
  const N = 21_000, ROOM = 260;
  it("one series past its room keeps every span's lowest and highest; one that fits keeps all", () => {
    const vs = noise(N), out = thinBars(vs.map((v, i) => ({ v, i })), ROOM);
    expect(out).toHaveLength(130);
    for (let b = 0; b < 65; b++) {
      const span = vs.slice(Math.floor((b * N) / 65), Math.floor(((b + 1) * N) / 65));
      expect([out[2 * b].v, out[2 * b + 1].v].sort((x, y) => x - y), `span ${b}`).toEqual([Math.min(...span), Math.max(...span)]);
    }
    const fits = noise(130).map((v) => ({ v }));
    expect(thinBars(fits, ROOM)).toEqual(fits);
    expect([barsFit(130, ROOM), barsFit(131, ROOM), barsFit(44, ROOM, 3), barsFit(43, ROOM, 3)]).toEqual([true, false, false, true]);
  });

  it("three series keep a third as many rows, each one's peaks among them; a pile as many as one series", () => {
    const tracks = [noise(N), noise(N), noise(N)];
    const three = barRows(tracks, N, ROOM, 3)!, pile = barRows([tracks[0]], N, ROOM, 1)!;
    expect([three.length, pile.length]).toEqual([42, 130]);
    expect(three.length * 3 * 2).toBeLessThanOrEqual(ROOM);
    for (const rows of [three, pile]) expect(rows).toEqual([...new Set(rows)].sort((a, b) => a - b));
    for (const t of tracks) for (const peak of [Math.min(...t), Math.max(...t)]) expect(three).toContain(t.indexOf(peak));
    expect(barRows(tracks, 43, ROOM, 3)).toBeNull();
  });

  it("rings and stages keep 4 and 12 px each, and one always draws", () => {
    for (const r of [20, 55, 100, 400]) expect((r * 0.74) / ringsFit(r)).toBeGreaterThanOrEqual(4);
    for (const h of [30, 100, 700]) expect(h / stagesFit(h)).toBeGreaterThanOrEqual(12);
    expect([ringsFit(100), stagesFit(120), ringsFit(1), stagesFit(1)]).toEqual([18, 10, 1, 1]);
  });
});

describe("a legend in the rows it is given", () => {
  const SIZE = { width: (s: string) => s.length * 6, pad: 14, gap: 8 };
  /** The rows entries of these widths wrap onto. */
  const lines = (widths: number[], width: number) => {
    let n = 1, x = 0;
    for (const w of widths) { if (x > 0 && x + SIZE.gap + w > width) { n++; x = w; } else x += (x ? SIZE.gap : 0) + w; }
    return n;
  };
  const px = (s: string) => SIZE.width(s) + SIZE.pad;

  it("never passes its rows, the count included, and shows as many names as fit", () => {
    for (let i = 0; i < 2000; i++) {
      const names = Array.from({ length: 1 + Math.floor(rnd() * 40) }, () => "n".repeat(1 + Math.floor(rnd() * 20)));
      const width = 10 + Math.floor(rnd() * 600), max = 1 + Math.floor(rnd() * 5);
      const { rows, shown } = legendFit(names, width, SIZE, max);
      const at = (k: number) => lines([...names.slice(0, k).map(px), ...(k < names.length ? [px(moreText(names.length - k)) + 6] : [])], width);
      const why = `${names.length} names, ${width} px, ${max} rows`;
      expect([rows, rows <= max], why).toEqual([at(shown), true]);
      if (shown < names.length) expect(at(shown + 1), why).toBeGreaterThan(max);
    }
  });

  it("shows every name when they fit, and at one row of 10 px none, all still counted", () => {
    const names = ["North", "South", "East"];
    expect(legendFit(names, 400, SIZE, 1)).toEqual({ rows: 1, shown: 3 });
    expect(legendFit(names, 10, SIZE)).toEqual({ rows: 3, shown: 3 });
    expect(legendFit(names, 10, SIZE, 1)).toEqual({ rows: 1, shown: 0 });
  });

  it("a map's color scale takes one of its lines", () => {
    const cCats = undefined, symbolCats = Array.from({ length: 30 }, (_, i) => `Kind ${i}`);
    const plain = mapLegendFit({ cCats, symbolCats }, 300, 1, 3), scaled = mapLegendFit({ cCats, symbolCats, cRange: [0, 1] }, 300, 1, 3);
    expect([plain.lines, scaled.lines]).toEqual([3, 3]);
    expect(scaled.shown).toBeLessThan(plain.shown);
    expect(scaled.shown).toBe(mapLegendFit({ symbolCats }, 300, 1, 2).shown);
    expect(mapLegendFit({ cRange: [0, 1] }, 300)).toEqual({ lines: 1, shown: 0 });
    expect(mapLegendFit({}, 300)).toEqual({ lines: 0, shown: 0 });
  });

  it("gets a quarter of the figure's height under 480 px wide, half from there, one row at the least", () => {
    expect([legendMaxRows(479, 200, 10), legendMaxRows(480, 200, 10), legendMaxRows(479, 20, 10), legendMaxRows(900, 5, 10)]).toEqual([5, 10, 1, 1]);
  });
});

it("type and names follow the figure's width", () => {
  expect([undefined, 8, 10].map((f) => roomyFontsize(f, 200))).toEqual([undefined, 8, 10]);
  expect([roomyFontsize(16, 340), roomyFontsize(16, 480), roomyFontsize(16, 100)]).toEqual([13.6, 16, 10]);
  expect([drawsNames(20, 300), drawsNames(21, 300), drawsNames(5000, 480)]).toEqual([true, false, true]);
});

describe("parts of a whole too small to see", () => {
  const parts = (vs: number[]): Part[] => vs.map((v, i) => ({ i, v }));
  const text = (v: number) => String(Number(v.toPrecision(2)));
  const under = (least: number) => (share: number) => share < least;

  it("one stays itself; two are one last piece, named by its values and count, its rows in their own order", () => {
    const one = parts([50, 1, 49]);
    expect(combineSmall(one, under(0.05), text)).toEqual({ drawn: one, combined: 0 });
    expect(combineSmall(parts([3, 60, 1, 40]), under(0.05), text)).toEqual({
      drawn: [{ i: 1, v: 60 }, { i: 3, v: 40 }, { i: -1, v: 4, name: "1 to 3 (2)", rows: [{ i: 0, v: 3 }, { i: 2, v: 1 }] }], combined: 2,
    });
    expect(combineSmall(parts([60, 2, 2, 40]), under(0.05), text).drawn[2]).toMatchObject({ name: "2 (2)" });
  });

  it("no total, or all of it zero, answers the parts as they are", () => {
    for (const p of [parts([]), parts([0, 0, 0])]) expect(combineSmall(p, under(0.5), text)).toEqual({ drawn: p, combined: 0 });
  });

  it("whatever the values: nothing lost or doubled, the total kept, no two names alike, and drilling ends", () => {
    const SHAPES: Array<() => number> = [() => rnd(), () => rnd() ** 8, () => Math.floor(rnd() * 4), () => 7, () => (rnd() < 0.02 ? 1000 : 1), () => 10 ** Math.floor(rnd() * 6)];
    let split = 0;
    const check = (all: readonly Part[], small: (s: number) => boolean, why: string, depth = 0): void => {
      const { drawn, combined } = combineSmall(all, small, text), pieces = drawn.filter(isCombined);
      const total = all.reduce((s, p) => s + p.v, 0), tiny = all.filter((p) => total > 0 && small(p.v / total));
      const inside = pieces.flatMap((p) => p.rows), seen = [...drawn.filter((p) => !isCombined(p)), ...inside];
      expect(seen.map((p) => p.i).sort((a, b) => a - b), why).toEqual(all.map((p) => p.i).sort((a, b) => a - b));
      expect(Math.abs(drawn.reduce((s, p) => s + p.v, 0) - total) <= 1e-9 * total, why).toBe(true);
      expect(combined, why).toBe(tiny.length < 2 ? 0 : tiny.length);
      expect(new Set(pieces.map((p) => p.name)).size, why).toBe(pieces.length);
      expect(drawn.slice(drawn.length - pieces.length), why).toEqual(pieces);
      if (pieces.length > 1) {
        split++;
        // By size: no value in a later piece is above one in an earlier.
        for (let k = 1; k < pieces.length; k++) expect(Math.max(...pieces[k].rows.map((r) => r.v)) <= Math.min(...pieces[k - 1].rows.map((r) => r.v)), why).toBe(true);
      }
      for (const p of pieces as Combined[]) {
        expect(p.rows.length >= 2 && p.rows.length < all.length, `${why}: a piece of ${p.rows.length} of ${all.length}`).toBe(true);
        if (depth < 40) check(p.rows, small, `${why} > ${p.name}`, depth + 1);
      }
    };
    for (const shape of SHAPES) for (const least of [0.002, 0.01, 0.05]) for (const n of [2, 3, 9, 60, 400, 1500]) check(parts(Array.from({ length: n }, shape)), under(least), `${SHAPES.indexOf(shape)} ${least} ${n}`);
    expect(split).toBeGreaterThan(30);
  });
});

describe("drilling into a piece", () => {
  beforeEach(() => { chartPopup.close(); });
  it("goes a level down each time; going back gives that level's figure, and the first drops the trail", () => {
    const [whole, a, b] = ["Sales", "0.5 to 4 (30)", "1 (9)"].map((title) => ({ op: "pie", title, values: [1, 2], labels: [] }) as unknown as ChartValue);
    drillFigure(whole, a, "0.5 to 4 (30)", false, null, null);
    drillFigure(a, b, "1 (9)", true, null, null);
    const at = () => [chartPopup.get()!.value, chartPopup.get()!.trail?.map((l) => l.label)];
    expect(at()).toEqual([b, ["Sales", "0.5 to 4 (30)", "1 (9)"]]);
    drillBack(9);
    expect(at()[0]).toBe(b);
    drillBack(1);
    expect(at()).toEqual([a, ["Sales", "0.5 to 4 (30)"]]);
    drillBack(0);
    expect(at()).toEqual([whole, undefined]);
  });
});
