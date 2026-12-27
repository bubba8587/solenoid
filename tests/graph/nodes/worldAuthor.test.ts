// [[B15]] leanCore, [[worldbuilding-pack]]: the author's own names, events and places in a world.
import { beforeAll, describe, expect, it } from "vitest";
import { HexWorldNode, JourneyNode, WorldHistoryNode, WorldMapNode, WorldRegionNode } from "../../../src/graph/nodes/world";
import { regionsOf } from "../../../src/graph/worldRegion";
import { extractInit } from "../../../src/graph/nodeInit";
import { newWorldNote } from "../../../src/graph/components/worldNav";
import type { ChartValue, HexMapPayload } from "../../../src/graph/chartValue";
import type { CubeValue, FrameValue } from "../../../src/graph/frame";

const col = (f: unknown, name: string): unknown[] => (f as FrameValue).columns.find((c) => c.name === name)!.values;
const nested = (k: unknown, name: string) => (k as CubeValue).columns.find((c) => c.name === name)!.cells[0];
const table = (...columns: [string, "string" | "number", unknown[]][]) => ({ __frame: true, columns: columns.map(([name, type, values]) => ({ name, type, values })) });
type Wish = [year: number | null, event: string, realm?: string, other?: string, text?: string];
const events = (...rows: Wish[]) => table(
  ["Y", "number", rows.map((r) => r[0])], ["E", "string", rows.map((r) => r[1])], ["R", "string", rows.map((r) => r[2] ?? null)],
  ["O", "string", rows.map((r) => r[3] ?? null)], ["W", "string", rows.map((r) => r[4] ?? null)],
);
const YEARS = 400;
const land = (init = {}) => new HexWorldNode(init).data({ cols: [50], rows: [34] });
let world: unknown;
beforeAll(() => { world = land().world; });
const live = (inputs: Record<string, unknown[]> = {}, init = {}) => {
  const node = new WorldHistoryNode(init);
  return { node, out: node.data({ world: [world], years: [YEARS], realms: [7], ...inputs }) };
};

describe("the author's names", () => {
  it("tell the same history another way, everywhere it is told", () => {
    const made = live().out;
    const [realm, town] = [col(made.realms, "Realm")[0], col(made.settlements, "Settlement")[0]] as string[];
    const { node, out } = live({}, { renames: { [realm]: "Avenmoor", [town]: "Ashport" } });
    const told = (f: unknown, name: string) => (col(f, name) as (string | null)[]).map((v) => (v === realm ? "Avenmoor" : v === town ? "Ashport" : v));
    expect(col(out.realms, "Realm")).toEqual(told(made.realms, "Realm"));
    expect(col(out.settlements, "Settlement")).toEqual(told(made.settlements, "Settlement"));
    expect(col(nested(out.world, "Territory"), "Realm")).toEqual(told(nested(made.world, "Territory"), "Realm"));
    const text = col(out.events, "What Happened").join(" ");
    expect(text).toContain("Avenmoor");
    expect(text).not.toMatch(new RegExp(`\\b(${realm}|${town})\\b`));
    expect(new WorldHistoryNode(extractInit(node) as never).renames).toEqual(node.renames);
  });
  it("name rivers and landmasses too, and two things never the same", () => {
    const made = land();
    const river = col(nested(made.world, "Rivers"), "River")[0] as string;
    const out = land({ renames: { [river]: "Long Water" } });
    expect(col(nested(out.world, "Rivers"), "River")[0]).toBe("Long Water");
    expect(col(out.tiles, "River")).toContain("Long Water");
    expect(land({ renames: { a: "Same", b: "same" } }).world).toMatchObject({ code: "#VALUE!", message: expect.stringMatching(/Two names/) });
  });
});

describe("the author's events", () => {
  const standing = (f: unknown, year: number) => col(f, "Realm").filter((_, i) => (col(f, "Founded")[i] as number) <= year && ((col(f, "Fallen")[i] as number | null) ?? Infinity) > year) as string[];

  it("happen, and leave the years before them as they were", () => {
    const made = live().out;
    const realm = standing(made.realms, 205)[0];
    const { out } = live({ events: [events([200, "collapse", realm.toUpperCase(), undefined, "The crown broke."])] });
    const at = col(out.realms, "Realm").indexOf(realm);
    expect(col(out.realms, "Fallen")[at]).toBe(200);
    const i = col(out.events, "What Happened").indexOf("The crown broke.");
    expect([col(out.events, "Year")[i], col(out.events, "Event")[i], col(out.events, "Yours")[i]]).toEqual([200, "Collapse", true]);
    const before = (k: unknown) => { const t = nested(k, "Territory"); return col(t, "Year").map((y, j) => [y, col(t, "Tile")[j], col(t, "Realm")[j]]).filter((r) => (r[0] as number) < 200); };
    expect(before(out.world)).toEqual(before(made.world));
  });
  it("a note about nowhere has no tile, on the table and on the map", () => {
    const { out } = live({ events: [events([150, "Note", undefined, undefined, "The stars fell."])] });
    expect(col(out.events, "Tile")[col(out.events, "What Happened").indexOf("The stars fell.")]).toBeNull();
    const map = new WorldMapNode().data({ world: [out.world] });
    expect(((map.chart as ChartValue).payload as HexMapPayload).events.find((e) => e.text === "The stars fell.")!.tile).toBeNull();
  });
  it("a note is written down and changes nothing else", () => {
    const made = live().out;
    const { out } = live({ events: [events([150, "Comet", undefined, "10, 10", "A comet came."])] });
    expect(col(out.realms, "Realm")).toEqual(col(made.realms, "Realm"));
    expect(col(out.events, "Event")[col(out.events, "What Happened").indexOf("A comet came.")]).toBe("Note");
  });
  it("one that can't happen is said on the card, and the rest go on", () => {
    const { node, out } = live({ events: [events([100, "War", "Nobody", "Nowhere"], [120, "Note", undefined, undefined, "Still here."])] });
    expect(node.cachedRefused).toHaveLength(1);
    expect(node.cachedRefused![0]).toMatch(/^Row 1: .*Nobody/);
    expect(col(out.events, "What Happened")).toContain("Still here.");
  });
  it("a slip in the table is refused before it can pass for a note", () => {
    for (const [row, says] of [
      [[100, "Colapse", "X", undefined, "words"], /close to "Collapse"/], [[100, "Festival"], /needs words/], [[null, "War"], /needs a year/],
      [[100, "Note", undefined, "99, 99", "x"], /off a map of 50 by 34/],
    ] as [Wish, RegExp][]) expect(live({ events: [events(row)] }).out.world).toMatchObject({ __solError: true, message: expect.stringMatching(says) });
  });
});

describe("the author's places", () => {
  const spots = table(["P", "string", ["The Drowned Tower", "Old Ford"]], ["C", "number", [12, 20]], ["R", "number", [9, 14]], ["F", "number", [302, null]]);
  it("are on the map with their years, and Journey goes to them", () => {
    const { out } = live({ places: [spots] });
    const map = new WorldMapNode().data({ world: [out.world] });
    expect(((map.chart as ChartValue).payload as HexMapPayload).places).toEqual([{ name: "The Drowned Tower", tile: 8 * 50 + 11, from: 302, to: null }, { name: "Old Ford", tile: 13 * 50 + 19, from: null, to: null }]);
    const go = new JourneyNode().data({ world: [out.world], from: ["the drowned tower"], to: ["Old Ford"] });
    expect(col(go.route, "Tile")[0]).toBe(8 * 50 + 12);
  });
  it("one off the map says so", () => {
    const off = table(["P", "string", ["Far"]], ["C", "number", [99]], ["R", "number", [9]]);
    expect(live({ places: [off] }).out.world).toMatchObject({ message: expect.stringMatching(/Far.*off a map/) });
  });
});

describe("the author's vault", () => {
  /** What Vault Folder answers for these notes. */
  const vault = (...notes: Record<string, unknown>[]) => {
    const keys = [...new Set(["path", "name", ...notes.flatMap((n) => Object.keys(n))])];
    const row = notes.map((n): Record<string, unknown> => ({ name: String(n.path).split("/").pop()!.replace(/\.md$/, ""), ...n }));
    return { __cube: true, columns: keys.map((k) => ({ name: k, cells: row.map((r) => r[k] ?? null) })) };
  };

  it("a note renamed in Obsidian renames its realm, and the map knows the note", () => {
    const realm = col(live().out.realms, "Realm")[0] as string;
    const { node, out } = live({ notes: [vault({ path: "World/Realms/Avenmoor.md", type: "realm", made: realm })] });
    expect(col(out.realms, "Realm")[0]).toBe("Avenmoor");
    expect(node.cachedRefused).toBeNull();
    const map = new WorldMapNode().data({ world: [out.world] });
    expect(((map.chart as ChartValue).payload as HexMapPayload).notes).toEqual([{ kind: "realm", name: "Avenmoor", path: "World/Realms/Avenmoor.md" }]);
    const at = col(map.notes, "made").indexOf(realm);
    expect([col(map.notes, "path")[at], col(map.notes, "type")[at]]).toEqual(["World/Realms/Avenmoor.md", "realm"]);
  });
  it("what the map writes reads back as the same world, and is written to the same notes", () => {
    const made = live().out;
    const first = new WorldMapNode().data({ world: [made.world] }).notes as FrameValue;
    const paths = col(first, "path") as string[];
    expect(new Set(paths).size).toBe(paths.length);
    const back = vault(...paths.map((path, i) => Object.fromEntries(first.columns.map((c) => [c.name, c.values[i]]).concat([["path", path]]))));
    const { node, out } = live({ notes: [back] });
    expect(node.cachedRefused).toBeNull();
    expect(col(out.events, "What Happened")).toEqual(col(made.events, "What Happened"));
    expect(new WorldMapNode().data({ world: [out.world] }).notes).toEqual(first);
  });
  it("events and places are notes too; one that says too little is named and the rest go on", () => {
    const { node, out } = live({ notes: [vault(
      { path: "World/Comet.md", type: "event", year: 150, event: "Note", text: "A comet came." },
      { path: "World/Old tale.md", type: "event", event: "War" },
      { path: "World/The Drowned Tower.md", type: "place", column: 12, row: 9 },
      { path: "World/Nowhere.md", type: "settlement", made: "Nosuch" },
      { path: "Recipes.md", type: "recipe" },
    )] });
    expect(col(out.events, "What Happened")).toContain("A comet came.");
    expect(col(nested(out.world, "Places"), "Place")).toEqual(["The Drowned Tower"]);
    expect(node.cachedRefused!.map((l) => l.split(":")[0]).sort()).toEqual(["World/Nowhere.md", "World/Old tale.md"]);
  });
  it("a note made from the map is one the map reads", () => {
    expect(newWorldNote("/World/", "settlement", "Ash/port", "Korlanos", [12, 9])).toEqual({ path: "World/Settlements/Ash-port.md", text: '---\ntype: settlement\nmade: "Korlanos"\ncolumn: 12\nrow: 9\n---\n' });
    expect(newWorldNote("", "place", "", "", [12, 9]).path).toBe("Places/Place at 12, 9.md");
  });
});

describe("down into a hex", () => {
  const spot = (out: { settlements: unknown }) => { const s = out.settlements; return { name: col(s, "Settlement")[2] as string, tile: (col(s, "Tile")[2] as number) - 1 }; };

  it("a row opens into who held it, who lived there and what happened", () => {
    const { out } = live();
    const { name, tile } = spot(out);
    const row = (k: string) => (out.tiles as CubeValue).columns.find((c) => c.name === k)!.cells[tile];
    const towns = row("Settlements") as CubeValue;
    expect(towns.columns[0].cells).toContain(name);
    const people = towns.columns.find((c) => c.name === "People by Year")!.cells[0];
    expect((col(people, "People") as number[]).length).toBeGreaterThan(5);
    const held = row("Held By");
    expect(col(held, "Realm").length).toBeGreaterThan(0);
    // One holder after another, and the last is whose it is now.
    const [from, to] = [col(held, "From") as number[], col(held, "To") as (number | null)[]];
    from.slice(1).forEach((y, i) => expect(to[i]).toBeLessThanOrEqual(y));
    if (to[to.length - 1] === null) expect(row("Realm")).toBe(col(held, "Realm")[to.length - 1]);
  });

  it("a region is a world: its towns are the world's, Journey crosses it, and it has regions", () => {
    const { out } = live();
    const { name } = spot(out);
    const region = new WorldRegionNode().data({ world: [out.world], place: [name] });
    const towns = nested(region.world, "Settlements");
    expect(col(towns, "Settlement")).toContain(name);
    expect(col(towns, "Settlement").length).toBeGreaterThan(5);
    const other = col(towns, "Settlement").find((n) => n !== name) as string;
    expect(col(new JourneyNode().data({ world: [region.world], from: [name], to: [other] }).route, "Settlement")).toContain(other);
    const deeper = new WorldRegionNode().data({ world: [region.world], place: [name] });
    expect(nested(deeper.world, "Settlements")).toMatchObject({ __frame: true });
  });

  it("every find says what it is, and leads to another that is there", () => {
    const { out } = live();
    const finds = nested(out.world, "Finds");
    const names = col(finds, "Find") as string[];
    expect(names.length).toBeGreaterThan(5);
    expect(new Set(names).size).toBe(names.length);
    col(finds, "Leads To").forEach((l, i) => { if (l) { expect(names).toContain(l); expect(l).not.toBe(names[i]); } });
    expect(new JourneyNode().data({ world: [out.world], from: [names[0].toLowerCase()], to: ["10, 10"] }).route).not.toMatchObject({ code: "#REF!" });
  });

  it("the surface goes down with no card, and a tile's row on any level is its own", async () => {
    const { out } = live();
    const top = (new WorldMapNode().data({ world: [out.world] }).chart as ChartValue).payload as HexMapPayload;
    const regions = regionsOf(() => out.world, () => out.tiles, top);
    const { tile } = spot(out);
    const down = await regions.open([{ tile }], 120, "terrain");
    if (typeof down === "string") throw new Error(down);
    expect(down).toMatchObject({ year: 120, layer: "terrain", cols: 72 });
    expect(regions.row([], tile)!.columns.find((c) => c.name === "Tile")!.cells).toEqual([tile + 1]);
    expect(regions.row([{ tile }], 40)!.columns.find((c) => c.name === "Tile")!.cells).toEqual([41]);
    expect(regions.row([], tile)!.columns.slice(3, 5).map((c) => c.name)).toContain("Settlements");
    expect(regions.row([], tile)!.columns.every((c) => c.cells[0] !== null)).toBe(true);
    expect(await regionsOf(() => null, () => null, top).open([{ tile }], 1, "terrain")).toMatch(/isn't there/);
  });
});
