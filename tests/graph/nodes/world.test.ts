// [[B15]] leanCore, [[worldbuilding-pack]]
import { describe, expect, it } from "vitest";
import { HexWorldNode, JourneyNode, WorldHistoryNode, WorldMapNode } from "../../../src/graph/nodes/world";
import { extractInit } from "../../../src/graph/nodeInit";
import type { ChartValue, HexMapPayload } from "../../../src/graph/chartValue";
import type { CubeValue, FrameValue } from "../../../src/graph/frame";
import type { SolError } from "../../../src/graph/errorValue";

const small = { cols: [40], rows: [28] };
const col = (f: unknown, name: string): unknown[] => (f as FrameValue).columns.find((c) => c.name === name)!.values;
const names = (f: unknown) => (f as FrameValue).columns.map((c) => c.name);
const nested = (k: unknown, name: string) => (k as CubeValue).columns.find((c) => c.name === name)?.cells[0] as FrameValue;
const makeWorld = (inputs: Record<string, unknown[]> = {}, init = {}) => new HexWorldNode(init).data({ ...small, ...inputs });
const live = (world: unknown, inputs: Record<string, unknown[]> = {}) => new WorldHistoryNode().data({ world: [world], years: [300], realms: [5], ...inputs });
const base64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

describe("Hex World", () => {
  it("is one Cube with its tables inside, a row per tile", () => {
    const { world, tiles } = makeWorld();
    expect((world as CubeValue).columns.map((c) => c.name)).toEqual(["Seed", "Width", "Height", "Tile Size (km)", "East (km)", "South (km)", "Town", "Building", "Building Name", "Floor", "Part of a World", "Floors", "Tiles", "Rivers", "Landmasses", "Known", "Walls"]);
    expect(col(tiles, "Tile")).toHaveLength(40 * 28);
    expect(names(tiles)).toEqual(names({ columns: new HexWorldNode().frameShape("tiles")!.columns }));
    const lands = new Set(col(tiles, "Land"));
    expect(lands.has("Ocean") && lands.size > 5).toBe(true);
    const elevation = (tiles as FrameValue).columns.find((c) => c.name === "Elevation")!;
    expect(elevation.unit?.display).toBe("m");
  });

  it("answers the same world for a seed, and refuses what no map is", () => {
    const of = (seed: number) => col(makeWorld({ seed: [seed] }).tiles, "Elevation");
    expect(of(3)).toEqual(of(3));
    expect(of(3)).not.toEqual(of(4));
    for (const [bad, says] of [[{ land: [150] }, /Land \(%\).* from 2 to 98/], [{ cols: [400], rows: [400] }, /160000 tiles/], [{ cols: ["wide"] }, /number/]] as const) {
      expect(makeWorld(bad as never).world as SolError).toMatchObject({ __solError: true, message: expect.stringMatching(says) });
    }
  });

  it("keeps painted tiles, counts the ones off a smaller map, and saves them", () => {
    const bare = makeWorld();
    const at = col(bare.tiles, "Land").indexOf("Ocean");
    const n = new HexWorldNode({ paint: `40x28|${at}e9000b11,1119e10` });
    const t = n.data({ ...small }).tiles;
    expect([col(t, "Land")[at], n.cachedPainted, n.cachedOff]).toEqual(["Desert", 2, null]);
    n.data({ cols: [40], rows: [20] });
    expect(n.cachedOff).toBe(1);
    expect(new HexWorldNode(extractInit(n) as never).paint).toBe(n.paint);
  });
});

describe("World History", () => {
  it("adds the history to the world, and its tables agree with each other", () => {
    const out = live(makeWorld().world);
    for (const k of ["realms", "settlements", "events", "census"] as const) expect(names(out[k])).toEqual(new WorldHistoryNode().frameShape(k)!.columns.map((c) => c.name));
    const realms = new Set(col(out.realms, "Realm"));
    expect(realms.size).toBeGreaterThanOrEqual(5);
    const territory = nested(out.world, "Territory");
    const owner = new Map<unknown, unknown>();
    col(territory, "Tile").forEach((t, i) => owner.set(t, col(territory, "Realm")[i]));
    const last = Math.max(...(col(out.census, "Year") as number[]));
    expect(last).toBe(300);
    col(out.census, "Year").forEach((y, i) => {
      if (y !== last) return;
      const realm = col(out.census, "Realm")[i];
      expect([...owner.values()].filter((r) => r === realm)).toHaveLength(col(out.census, "Tiles")[i] as number);
      expect(realms.has(realm)).toBe(true);
    });
  });

  it("starts the realms it is given, where it is given them", () => {
    const { world, tiles } = makeWorld();
    const fed = col(tiles, "People Fed") as number[];
    const best = fed.indexOf(Math.max(...fed));
    const starts = { __frame: true, columns: [
      { name: "R", type: "string", values: ["Avenmoor", "Tarsk"] },
      { name: "C", type: "number", values: [col(tiles, "Column")[best], null] },
      { name: "W", type: "number", values: [col(tiles, "Row")[best], null] },
    ] };
    const out = live(world, { starts: [starts] });
    expect(col(out.realms, "Realm")).toEqual(expect.arrayContaining(["Avenmoor", "Tarsk"]));
    const twice = { ...starts, columns: [{ name: "R", type: "string", values: ["A", "A"] }] };
    expect(live(world, { starts: [twice] }).world).toMatchObject({ __solError: true, message: expect.stringMatching(/named "A"/) });
  });

  it("refuses a Cube that isn't a world, saying why", () => {
    const other = { __cube: true, depth: 1, columns: [{ name: "Width", cells: [3] }, { name: "Height", cells: [3] }] };
    expect(live(other).world).toMatchObject({ __solError: true, code: "#VALUE!", message: expect.stringMatching(/Hex World.*no Tiles table/) });
    expect(new WorldHistoryNode().data({}).world).toBeNull();
  });
});

describe("World Map", () => {
  const { world } = live(makeWorld().world);
  const draw = (inputs: Record<string, unknown[]> = {}) => {
    const n = new WorldMapNode();
    const out = n.data({ world: [world], ...inputs });
    return { n, out, p: (out.chart as ChartValue).payload as HexMapPayload };
  };

  it("draws the last year until one is set, and follows a year inside the history", () => {
    expect(draw().p).toMatchObject({ kind: "hexmap", cols: 40, rows: 28, years: 300, year: 300, yearWired: false, layer: "realms" });
    expect(draw({ year: [120] }).p).toMatchObject({ year: 120, yearWired: true });
    expect(draw({ year: [900] }).out.year).toBe(300);
  });

  it("its tables are the year's, and match the changes it draws from", () => {
    const { p, out } = draw({ year: [150] });
    const years = new Uint16Array(base64(p.changeYear)), tiles = new Uint32Array(base64(p.changeTile)), realms = new Uint16Array(base64(p.changeRealm));
    const own = new Uint16Array(40 * 28);
    years.forEach((y, i) => { if (y <= 150) own[tiles[i]] = realms[i]; });
    expect(col(out.tiles, "Realm")).toEqual([...own].map((r) => (r ? p.realms[r - 1].name : null)));
    col(out.realms, "Realm").forEach((name, i) => {
      const id = p.realms.findIndex((r) => r.name === name) + 1;
      expect([...own].filter((r) => r === id)).toHaveLength(col(out.realms, "Tiles")[i] as number);
    });
    expect((col(out.settlements, "Founded") as number[]).every((y) => y <= 150)).toBe(true);
  });

  it("draws a world with no history, and a route handed to it", () => {
    const bare = new WorldMapNode().data({ world: [makeWorld().world] });
    expect((bare.chart as ChartValue).payload).toMatchObject({ years: 0, year: 0, realms: [] });
    const route = (tile: number) => ({ __frame: true, columns: [{ name: "T", type: "number", values: [tile] }] });
    expect(draw({ route: [route(7)] }).p.route).toEqual([6]);
    expect(draw({ route: [route(9999)] }).out.chart).toMatchObject({ __solError: true, message: expect.stringMatching(/tile 9999/) });
  });
});

describe("what the cold review found", () => {
  it("one tile of Water is water, however low the ground round it", () => {
    const land = (paint: string) => new HexWorldNode({ paint }).data({ seed: [2], cols: [60], rows: [40] }).tiles;
    const plain = land("");
    const [kind, high] = [col(plain, "Land"), col(plain, "Elevation")] as [string[], number[]];
    const low = kind.map((_, t) => t).filter((t) => high[t] > 0 && high[t] < 60 && ![1, -1, 59, 60, 61, -59, -60, -61].some((d) => ["Ocean", "Coast"].includes(kind[t + d]))).slice(0, 6);
    expect(low.length).toBeGreaterThan(0);
    for (const t of low) expect(col(land(`60x40|${t}e${-60 - high[t]}`), "Land")[t]).toMatch(/Lake|Coast|Ocean/);
  });
  it("a starting realm with half a place is refused by name", () => {
    const starts = { __frame: true, columns: [{ name: "R", type: "string", values: ["Tarsk"] }, { name: "C", type: "number", values: [5] }, { name: "W", type: "number", values: [null] }] };
    expect(new WorldHistoryNode().data({ world: [makeWorld().world], starts: [starts] }).world).toMatchObject({ code: "#VALUE!", message: expect.stringMatching(/Tarsk.*a column and no row/) });
  });
  it("a settlement nobody has counted yet has a blank for its people", () => {
    const t = new WorldHistoryNode().data({ world: [makeWorld().world], years: [7] }).settlements;
    const people = col(t, "People") as (number | null)[], founded = col(t, "Founded") as number[];
    expect(founded.some((y) => y > 0)).toBe(true);
    people.forEach((n, i) => expect(n === null).toBe(founded[i] > 0));
  });
  it("a small map's rivers still flow", () => {
    const flow = col(nested(new HexWorldNode().data({ cols: [60], rows: [40], tileKm: [0.1] }).world, "Rivers"), "Flow") as number[];
    expect(flow.length && flow.every((f) => f > 0)).toBe(true);
  });
});

describe("Journey", () => {
  const { world, settlements } = live(makeWorld().world);
  const go = (from: string, to: string, inputs: Record<string, unknown[]> = {}, sea?: "land") =>
    new JourneyNode({ sea }).data({ world: [world], from: [from], to: [to], ...inputs });

  it("goes from town to town in any case, and faster at a faster pace", () => {
    const towns = col(settlements, "Settlement") as string[];
    const [a, b] = [towns[0], towns[towns.length - 1]];
    const walk = go(a, b.toUpperCase());
    expect(names(walk.route)).toEqual(new JourneyNode().frameShape("route")!.columns.map((c) => c.name));
    expect(walk.distance).toBe((col(walk.route, "Tile").length - 1) * 30);
    expect(col(walk.route, "Day").slice(-1)[0]).toBe(walk.days);
    expect(go(a, b, { pace: [60] }).days as number).toBeLessThan(walk.days as number);
  });

  it("takes a column and row, and says what it can't find or reach", () => {
    expect(go("1, 1", "2, 1").distance).toBe(30);
    expect(go("Nowhere", "1, 1").route).toMatchObject({ code: "#REF!", message: expect.stringMatching(/nothing called "Nowhere"/) });
    expect(go("1, 1", "2, 1", {}, "land").days).toMatchObject({ code: "#SOLVE!" });
    expect(go("", "1, 1").route).toBeNull();
  });
});
