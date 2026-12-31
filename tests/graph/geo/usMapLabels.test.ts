// [[C100]] chartIsAValue, [[chart-figure-catalog#US Map]]: where the map's permanent labels go.
import { describe, expect, it } from "vitest";
import { nameSpot, placeLabels, POSTAL, type LabelAsk, type LabelBox } from "../../../src/graph/geo/usMapLabels";
import { usMapGeometry } from "../../../src/graph/geo/usMapLayout";

const apart = (a: LabelBox, b: LabelBox) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const boxOf = ({ w, h }: LabelAsk, [x, y]: readonly [number, number]): LabelBox => ({ x: x - w / 2, y: y - h / 2, w, h });

describe("placeLabels", () => {
  it("over crowded pins no label covers a pin or another label, and one left out had no free place", () => {
    let seed = 3;
    const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pins = Array.from({ length: 300 }, () => ({ x: roll() * 900, y: roll() * 500, w: 6, h: 6 }));
    const asks = pins.map((p): LabelAsk => {
      const w = 20 + roll() * 60;
      return { w, h: 10, at: [[p.x + 9 + w / 2, p.y + 3], [p.x - 3 - w / 2, p.y + 3], [p.x + 3, p.y - 8], [p.x + 3, p.y + 14]] };
    });
    const placed = placeLabels(asks, pins), boxes = placed.flatMap((at, i) => (at ? [boxOf(asks[i], at)] : []));
    expect(boxes.length).toBeGreaterThan(50);
    expect(boxes.length).toBeLessThan(300);
    boxes.forEach((b, i) => { for (const o of [...pins, ...boxes.slice(0, i)]) expect(apart(b, o)).toBe(true); });
    placed.forEach((at, i) => { if (!at) for (const spot of asks[i].at) expect([...pins, ...boxes].every((o) => apart(boxOf(asks[i], spot), o))).toBe(false); });
  });

  it("with nothing to label asks nothing of the pins", () => {
    expect(placeLabels([], [{ x: 0, y: 0, w: 900, h: 500 }])).toEqual([]);
  });

  it("the first asked for wins the place both want", () => {
    const ask: LabelAsk = { w: 10, h: 10, at: [[0, 0]] };
    expect(placeLabels([ask, ask], [])).toEqual([[0, 0], null]);
  });
});

describe("a state's name", () => {
  it("has two letters for every state, and a spot inside its own box with room for them", () => {
    const { paths } = usMapGeometry("all50");
    expect(new Set(paths.map((s) => POSTAL[s.id])).size).toBe(paths.length);
    for (const { name, box, nameAt: at } of paths) {
      expect(at.x > box.x && at.x < box.x + box.w && at.y > box.y && at.y < box.y + box.h, name).toBe(true);
      expect(Math.min(at.w, at.h), name).toBeGreaterThan(0);
    }
  });

  it("goes in the wide part of an L", () => {
    const at = nameSpot([[0, 0], [10, 0], [10, 60], [100, 60], [100, 100], [0, 100]]);
    expect(at).toMatchObject({ w: 100, h: 40, y: 80 });
  });
});
