// [[C100]] chartIsAValue
// The US Map's projection and view box.
import { describe, it, expect } from "vitest";
import { albersUsa } from "../../../src/graph/geo/albersUsa";
import { usMapGeometry, placePins, zoomBox, panBox, greatCircle, groundCircle, inState, fitBox, clusterPins, delaunay, regionShape } from "../../../src/graph/geo/usMapLayout";

describe("Albers USA", () => {
  // d3-geo 3.1.1's geoAlbersUsa().scale(1300).translate([487.5, 305]) on the same points.
  it("puts a place where d3's projection does, Alaska and Hawaii in their insets", () => {
    const p = albersUsa();
    const cases: [number, number, number, number][] = [
      [-97.74, 30.27, 463.98, 497.39],
      [-149.9, 61.2, 112.29, 544.42],
      [-157.8, 21.3, 268.2, 549.35],
      [-176.6, 51.9, -12.49, 600.08],
    ];
    for (const [lon, lat, x, y] of cases) {
      const at = p.point(lon, lat)!;
      expect(at[0]).toBeCloseTo(x, 1);
      expect(at[1]).toBeCloseTo(y, 1);
    }
    expect(p.point(-99, 19.4)).toBeNull(); // Mexico City
    expect(p.point(0, 0)).toBeNull();
  });
});

describe("US Map layout", () => {
  it("draws the 48 and DC on Lower 48, and adds Alaska and Hawaii on All 50", () => {
    expect(usMapGeometry("lower48").paths).toHaveLength(49);
    expect(usMapGeometry("all50").paths).toHaveLength(51);
  });

  it("counts a place the scope can't hold as off the map", () => {
    const pins = { lat: [30.27, 61.2, 21.3, 19.4], lon: [-97.74, -149.9, -157.8, -99] };
    expect(placePins(pins, "lower48")).toMatchObject({ off: 3 });
    expect(placePins(pins, "all50").off).toBe(1);
    expect(placePins(pins, "all50").pins.map((p) => p.i)).toEqual([0, 1, 2]);
  });

  it("zooms about a point and never past the whole map or off its edge", () => {
    const home = { x: 0, y: 0, w: 100, h: 50 };
    const z = zoomBox(home, home, 2, 0.5, 0.5);
    expect(z).toEqual({ x: 25, y: 12.5, w: 50, h: 25 });
    expect(zoomBox(z, home, 0.1, 0, 0)).toEqual(home);
    expect(panBox(z, home, 1000, -1000)).toEqual({ x: 50, y: 0, w: 50, h: 25 });
  });
});

describe("US Map layers' geometry", () => {
  it("runs a great circle end to end, bowing north between two places on one parallel", () => {
    const run = greatCircle([-120, 40], [-75, 40], 10);
    expect(run[0][0]).toBeCloseTo(-120, 6);
    expect(run[10][1]).toBeCloseTo(40, 6);
    expect(run[5][1]).toBeGreaterThan(41);
  });

  it("puts a ground circle's places its radius from the middle", () => {
    const hav = (a: [number, number], b: [number, number]) => {
      const r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r;
      const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2;
      return 2 * 3958.8 * Math.asin(Math.sqrt(h));
    };
    for (const p of groundCircle(-97.74, 30.27, 300, 12)) expect(hav([-97.74, 30.27], p)).toBeCloseTo(300, 3);
  });

  it("knows which state holds a place", () => {
    expect(inState("48", -97.74, 30.27)).toBe(true);
    expect(inState("08", -97.74, 30.27)).toBe(false);
    expect(inState("08", -104.99, 39.74)).toBe(true);
  });

  it("frames points at the map's aspect, and gathers near pins", () => {
    const { box: home } = usMapGeometry("lower48");
    const b = fitBox([[400, 300], [500, 320]], home);
    expect(b.w).toBeLessThan(home.w);
    expect(b.h / b.w).toBeCloseTo(home.h / home.w, 6);
    expect(fitBox([], home)).toEqual(home);
    expect(fitBox([[400, 300]], home, undefined, 6).w).toBeCloseTo(home.w / 6, 6);
    // A square box frames a tall state by its height, not at the whole map's wide aspect.
    const tall = fitBox([[600, 300], [640, 400]], home, 1);
    expect(tall.h).toBeCloseTo(100 * 1.16, 6);
    expect(tall.w).toBeCloseTo(tall.h, 6);
    const groups = clusterPins([{ x: 1, y: 1, i: 0 }, { x: 2, y: 2, i: 1 }, { x: 50, y: 50, i: 2 }], 10);
    expect(groups.map((g) => g.members)).toEqual([[0, 1], [2]]);
  });
});

describe("a region's tight shape", () => {
  it("triangulates a square's four corners into two triangles", () => {
    expect(delaunay([[0, 0], [10, 0], [10, 10], [0, 10]])).toHaveLength(2);
    expect(delaunay([[0, 0], [1, 1]])).toEqual([]);
  });

  it("fills a dense cluster, bridges a near neighbor and leaves a far place alone", () => {
    const cluster: [number, number][] = [[0, 0], [10, 0], [0, 10], [10, 10], [5, 5]];
    const shape = regionShape([...cluster, [20, 5], [400, 400]], 5);
    expect(shape.triangles.length).toBeGreaterThanOrEqual(4);
    expect(shape.links.some(([a, b]) => [a, b].some((p) => p[0] === 20))).toBe(true);
    expect(shape.links.some(([a, b]) => [a, b].some((p) => p[0] === 400))).toBe(false);
    expect(shape.triangles.every((t) => t.every((p) => p[0] !== 400))).toBe(true);
    expect(shape.dots).toHaveLength(7);
  });

  it("a tight clump doesn't cut off the rest of a spread-out group", () => {
    const clump: [number, number][] = [[0, 0], [2, 0], [0, 2], [2, 2], [1, 1]], spread: [number, number][] = [[30, 0], [60, 10], [90, 0], [75, 40], [40, 45]];
    const alone = (pts: [number, number][], [x, y]: [number, number]) => !regionShape(pts, 5).links.some(([a, b]) => [a, b].some((p) => p[0] === x && p[1] === y));
    for (const p of spread) expect(alone([...clump, ...spread], p)).toBe(false);
    expect(alone([...clump, ...spread, [600, 0]], [600, 0])).toBe(true);
  });
});
