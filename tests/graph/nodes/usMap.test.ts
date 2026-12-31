// [[C100]] chartIsAValue: the US Map card reads a frame's places into pins.
import { describe, it, expect } from "vitest";
import { UsMapNode } from "../../../src/graph/nodes/visual";
import type { ChartValue, UsMapPayload } from "../../../src/graph/chartValue";
import { extractInit } from "../../../src/graph/nodeInit";
import { isSolError, type SolError } from "../../../src/graph/errorValue";

const frame = (cols: { name: string; type: string; values: unknown[] }[]) => ({ __frame: true, columns: cols }) as never;
const PLACES = frame([
  { name: "Place", type: "string", values: ["Austin", "Little Rock", "Anchorage", "Nowhere", "Bad"] },
  { name: "Latitude", type: "number", values: [30.27, 34.75, 61.2, null, 95] },
  { name: "Lng", type: "number", values: [-97.74, -92.29, -149.9, -90, -90] },
  { name: "Team", type: "string", values: ["A", "B", "A", "B", "A"] },
  { name: "Calls", type: "number", values: [4, 10, 1, 2, 3] },
]);
const map = (n: UsMapNode, f: unknown, options?: string) =>
  n.data({ frame: [f], ...(options !== undefined ? { options: [options] } : {}) }).chart as ChartValue | SolError;
const payload = (v: ChartValue | SolError) => (v as ChartValue).payload as UsMapPayload;

describe("US Map", () => {
  it("finds Latitude and Lng by their usual names and counts a row with no place in range", () => {
    const p = payload(map(new UsMapNode(), PLACES));
    expect(p).toMatchObject({ kind: "usmap", scope: "lower48", lat: [30.27, 34.75, 61.2], lon: [-97.74, -92.29, -149.9], skipped: 2 });
    expect(p.text).toEqual(["Austin", "Little Rock", "Anchorage"]);
    expect(p.names.text).toBe("Place");
  });

  it("colors by a text column as categories and by a number column on a range, and sizes by a number column", () => {
    const cat = payload(map(new UsMapNode(), PLACES, "c=team; s=Calls"));
    expect(cat.c).toEqual([0, 1, 0]);
    expect(cat.cCats).toEqual(["A", "B"]);
    expect(cat.s).toEqual([4, 10, 1]);
    expect(cat.sRange).toEqual([1, 10]);
    const num = payload(map(new UsMapNode(), PLACES, "c=Calls"));
    expect(num.c).toEqual([4, 10, 1]);
    expect(num.cRange).toEqual([1, 10]);
    expect(num.cCats).toBeUndefined();
  });

  it("takes texts at places of their own, by position, and reads the switches for state and region names", () => {
    const n = new UsMapNode();
    const texts = (cols: number) => frame([{ name: "T", type: "string", values: ["Gulf", "Lost"] }, { name: "A", type: "number", values: [27.5, null] }, { name: "B", type: "number", values: [-91, -90] }].slice(0, cols));
    const run = (labels: unknown) => n.data({ frame: [PLACES], labels: [labels], options: ["statelabels=on; regionlabels=off"] }).chart as ChartValue | SolError;
    const out = run(texts(3));
    expect(payload(out).labels).toEqual({ name: ["Gulf"], lat: [27.5], lon: [-91] });
    expect(payload(out).skipped).toBe(3);
    expect((out as ChartValue).options).toMatchObject({ statelabels: true, regionlabels: false });
    expect(run(texts(2))).toMatchObject({ code: "#SHAPE!", message: expect.stringContaining("Labels need a text") });
    expect(payload(map(new UsMapNode(), PLACES)).labels).toBeUndefined();
  });

  it("refuses a named column the data lacks, data with no place columns, and a size column of text", () => {
    for (const [f, o, code] of [
      [PLACES, "c=Region", "#REF!"],
      [PLACES, "lat=Y", "#REF!"],
      [frame([{ name: "Y", type: "number", values: [1] }]), "", "#REF!"],
      [PLACES, "s=Team", "#TYPE!"],
    ] as const) {
      const out = map(new UsMapNode(), f, o);
      expect(isSolError(out) ? out.code : out).toBe(code);
    }
  });

  it("reads lat= and lon= over the usual names, and draws an empty map from no data", () => {
    const f = frame([{ name: "Y", type: "number", values: [35] }, { name: "X", type: "number", values: [-90] }]);
    expect(payload(map(new UsMapNode(), f, "lat=y; lon=x"))).toMatchObject({ lat: [35], lon: [-90] });
    expect(payload(map(new UsMapNode(), null))).toMatchObject({ lat: [], skipped: 0 });
  });

  it("keeps its scope through a save, and carries it on the payload", () => {
    const n = new UsMapNode({ scope: "all50" });
    expect(payload(map(n, PLACES)).scope).toBe("all50");
    expect(new UsMapNode(extractInit(n) as never).scope).toBe("all50");
    expect(new UsMapNode({ scope: "bogus" as never }).scope).toBe("lower48");
  });

  it("shows the row on hover, every column but the place and the name unless hover= names them, and reads a shape column", () => {
    const p = payload(map(new UsMapNode(), PLACES, "symbol=Team"));
    expect(p.names.hover).toEqual(["Team", "Calls"]);
    expect(p.hover?.[0]).toEqual(["A", "4"]);
    expect(p.symbol).toEqual([0, 1, 0]);
    expect(p.symbolCats).toEqual(["A", "B"]);
    expect(payload(map(new UsMapNode(), PLACES, "hover=Calls")).hover).toEqual([["4"], ["10"], ["1"]]);
    const bad = map(new UsMapNode(), PLACES, "hover=Nope");
    expect(isSolError(bad) && bad.code).toBe("#REF!");
  });
});

const layer = (n: UsMapNode, inputs: Record<string, unknown>, options?: string) =>
  n.data({ ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, [v]])), ...(options ? { options: [options] } : {}) }).chart as ChartValue | SolError;
const STOPS = frame([
  { name: "Stop", type: "string", values: ["Austin", "Dallas", "Denver", "Nowhere"] },
  { name: "Y", type: "number", values: [30.27, 32.78, 39.74, null] },
  { name: "X", type: "number", values: [-97.74, -96.8, -104.99, -90] },
  { name: "Team", type: "string", values: ["B", "B", "C", "C"] },
]);

describe("US Map layers", () => {
  it("reads Lines by position, whatever the headers, a line per group, and counts a row with no place", () => {
    const p = payload(layer(new UsMapNode(), { lines: STOPS }));
    expect(p.lines).toMatchObject({ lat: [30.27, 32.78, 39.74], lon: [-97.74, -96.8, -104.99], name: ["Austin", "Dallas", "Denver"], group: [0, 0, 1], groupName: "Team" });
    expect(p.groups).toEqual(["B", "C"]);
    expect(p.skipped).toBe(1);
    const short = layer(new UsMapNode(), { lines: frame([{ name: "Y", type: "number", values: [1] }]) });
    expect(isSolError(short) && short.code).toBe("#SHAPE!");
  });

  it("groups the pins into regions by a column, sharing the pins' colors where they're colored by the same names", () => {
    const own = payload(map(new UsMapNode(), PLACES, "region=Team"));
    expect(own.region).toEqual([0, 1, 0]);
    expect(own.groups).toEqual(["A", "B"]);
    expect(own.names.region).toBe("Team");
    const shared = payload(layer(new UsMapNode(), { frame: PLACES, lines: STOPS }, "c=Team; region=Team"));
    expect(shared.cCats).toEqual(["A", "B", "C"]);
    expect(shared.region).toEqual([0, 1, 0]);
    expect(shared.lines?.group).toEqual([1, 1, 2]);
    expect(shared.groups).toBeUndefined();
  });

  it("rings each pin by one radius or a column's, a length unit read in miles", () => {
    expect(payload(map(new UsMapNode(), PLACES, "ring=300")).ring).toEqual([300, 300, 300]);
    expect(payload(map(new UsMapNode(), PLACES, "ring=Calls")).ring).toEqual([4, 10, 1]);
    const km = frame([
      { name: "Lat", type: "number", values: [30.27] },
      { name: "Lon", type: "number", values: [-97.74] },
      { name: "R", type: "number", values: [100], unit: { dim: { length: 1 }, display: "km" } } as never,
    ]);
    expect(payload(map(new UsMapNode(), km, "ring=R")).ring?.[0]).toBeCloseTo(62.137, 2);
    const text = map(new UsMapNode(), PLACES, "ring=Team");
    expect(isSolError(text) && text.code).toBe("#TYPE!");
  });

  it("reads a color for each category, and skips a pair it can't read", () => {
    const { options } = map(new UsMapNode(), PLACES, "c=Team; palette=Late:red, On Site : #0a0, nothing, :blue") as ChartValue;
    expect(options.palette).toEqual({ late: "red", "on site": "#0a0" });
  });

  it("draws a line from each pin to its row's second place, and wants both of its columns", () => {
    const f = frame([
      { name: "Lat", type: "number", values: [30.27, 34.75] },
      { name: "Lon", type: "number", values: [-97.74, -92.29] },
      { name: "Base Lat", type: "number", values: [30.51, null] },
      { name: "Base Lon", type: "number", values: [-97.68, -90] },
    ]);
    const p = payload(map(new UsMapNode(), f, "to_lat=Base Lat; to_lon=Base Lon"));
    expect(p.toLat).toEqual([30.51, null]);
    expect(p.toLon).toEqual([-97.68, null]);
    const half = map(new UsMapNode(), f, "to_lat=Base Lat");
    expect(isSolError(half) && half.code).toBe("#VALUE!");
  });
});
