// [[B15]] leanCore, [[worldbuilding-pack]]: the author's own names, events and places in a world.
import { beforeAll, describe, expect, it } from "vitest";
import { HexWorldNode, JourneyNode, WorldHistoryNode, WorldMapNode, WorldPlaceNode } from "../../../src/graph/nodes/world";
import { levelsOf, tileAbove } from "../../../src/graph/worldLevels";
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
    const region = new WorldPlaceNode().data({ world: [out.world], place: [name] });
    const towns = nested(region.world, "Settlements");
    expect(col(towns, "Settlement")).toContain(name);
    expect(col(towns, "Settlement").length).toBeGreaterThan(5);
    const other = col(towns, "Settlement").find((n) => n !== name) as string;
    expect(col(new JourneyNode().data({ world: [region.world], from: [name], to: [other] }).route, "Settlement")).toContain(other);
    // Land has a bottom: past a kilometer a tile, a place is a town's or a building's.
    expect(new WorldPlaceNode().data({ world: [region.world], place: [name] }).world).toMatchObject({ code: "#DOMAIN!", message: expect.stringMatching(/no finer than a kilometer/) });
    const town = new WorldPlaceNode({ scale: "town" }).data({ world: [region.world], place: [name] });
    const hall = new WorldPlaceNode({ scale: "property" }).data({ world: [town.world], place: ["Market Square"] });
    expect(new WorldPlaceNode({ scale: "property" }).data({ world: [hall.world], place: ["1, 1"] }).world).toMatchObject({ message: expect.stringMatching(/nothing is finer/) });
  });

  it("a dungeon is told from the year it is gone into, and its key says which room", () => {
    const { out } = live();
    const finds = out.finds as FrameValue;
    const i = (col(finds, "Kind") as string[]).findIndex((k, n) => k === "Tomb" && (col(finds, "Since")[n] as number) < 300);
    expect(i).toBeGreaterThanOrEqual(0);
    const [name, since] = [col(finds, "Find")[i], col(finds, "Since")[i]] as [string, number];
    const key = (year: number) => new WorldPlaceNode({ scale: "property" }).data({ world: [out.world], place: [name], year: [year] }).finds;
    const rooms = key(since + 5);
    const at = (col(rooms, "Kind") as string[]).map((k, n) => (k === "Room" ? (col(rooms, "Room")[n] as number) : null)).filter((n) => n !== null);
    expect(at.length).toBeGreaterThan(3);
    expect(new Set(at).size).toBe(at.length);
    expect(col(rooms, "What It Is")).not.toEqual(col(key(YEARS), "What It Is"));
    expect(key(since + 5)).toEqual(rooms);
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

  it("the surface goes down five levels with no card, and a place is in one spot by every way in", async () => {
    const { out } = live();
    const top = (new WorldMapNode().data({ world: [out.world] }).chart as ChartValue).payload as HexMapPayload;
    const levels = levelsOf(out.world as CubeValue, out.tiles, top);
    const { name, tile } = spot(out);
    const go = async (...chain: Parameters<typeof levels.open>[0]) => {
      const map = await levels.open(chain, 120, "terrain");
      if (typeof map === "string") throw new Error(map);
      return map;
    };
    const province = await go({ kind: "province", tile });
    expect(province).toMatchObject({ year: 120, layer: "terrain", cols: 72 });
    const km = (p: HexMapPayload, t: number) => { const r = Math.floor(t / p.cols); return [p.atKm![0] + (t - r * p.cols + (r & 1) / 2) * p.tileKm, p.atKm![1] + r * Math.sqrt(3) / 2 * p.tileKm]; };
    const here = (p: HexMapPayload) => p.settlements.find((s) => s.name === name)!.tile;
    expect(tileAbove(top, province, here(province))).toBe(tile);

    const realm = top.realms.findIndex((r) => r.fallen === null) + 1;
    const country = await go({ kind: "country", realm });
    expect(country.tileKm).toBeLessThan(top.tileKm);
    const inside = country.settlements.find((s) => top.settlements.some((t) => t.name === s.name && t.abandoned === null))!;
    const through = await go({ kind: "country", realm }, { kind: "province", tile: inside.tile });
    const straight = await go({ kind: "province", tile: top.settlements.find((s) => s.name === inside.name && s.abandoned === null)!.tile });
    const at = (p: HexMapPayload) => km(p, p.settlements.find((s) => s.name === inside.name && s.abandoned === null)!.tile);
    at(through).forEach((v, i) => expect(v).toBeCloseTo(at(straight)[i], 3));

    const town = await go({ kind: "province", tile }, { kind: "town", tile: here(province) });
    expect(town.town!.name).toBe(name);
    expect(town.tileKm).toBeLessThan(0.1);
    const square = town.places.find((p) => p.name === "Market Square")!;
    const property = await go({ kind: "province", tile }, { kind: "town", tile: here(province) }, { kind: "property", tile: square.tile });
    expect(property.plan!.floors.length).toBeGreaterThan(0);
    expect(await levels.open([{ kind: "province", tile: 0 }, { kind: "town", tile: 0 }], 1, "terrain")).toMatch(/Nobody/);

    expect(levels.row([], tile)!.columns.find((c) => c.name === "Tile")!.cells).toEqual([tile + 1]);
    expect(levels.row([], tile)!.columns.slice(3, 5).map((c) => c.name)).toContain("Settlements");
    expect(levels.row([{ kind: "province", tile }], 40)!.columns.find((c) => c.name === "Tile")!.cells).toEqual([41]);
    expect(levels.row([], tile)!.columns.every((c) => c.cells[0] !== null)).toBe(true);
  });
});

describe("a vault is never damaged", () => {
  const note = (path: string, type: string, made: string | null) => ({ path, type, made });
  const vault = (rows: { path: string; type: string; made: string | null }[]) => ({ __cube: true, columns: [
    { name: "path", cells: rows.map((r) => r.path) }, { name: "name", cells: rows.map((r) => r.path.split("/").pop()!.replace(/\.md$/, "")) },
    { name: "type", cells: rows.map((r) => r.type) }, { name: "made", cells: rows.map((r) => r.made) },
  ] });
  const written = (world: unknown) => new WorldMapNode().data({ world: [world] }).notes as FrameValue;
  const row = (notes: FrameValue, made: string) => { const i = col(notes, "made").indexOf(made); return Object.fromEntries(notes.columns.map((c) => [c.name, c.values[i]])); };

  it("a town's note given another town's name is refused, and both keep their own", () => {
    const first = written(live().out.world);
    const towns = col(first, "made").filter((_, i) => col(first, "type")[i] === "settlement") as string[];
    const [a, b] = towns;
    const { node, out } = live({ notes: [vault([note(`Lore/${b}.md`, "settlement", a), note(`World/Settlements/${b}.md`, "settlement", b)])] });
    expect(node.cachedRefused).toEqual([expect.stringMatching(/^Lore\/.*already called/)]);
    const again = written(out.world);
    expect(row(again, b)).toMatchObject({ path: `World/Settlements/${b}.md`, people: row(first, b).people, founded: row(first, b).founded });
    expect(row(again, a)).toMatchObject({ path: `Lore/${b}.md`, people: row(first, a).people });
  });
  it("a thing that steps aside for another's new name is still known by what it was made as", () => {
    const first = written(live().out.world);
    const [a, b] = col(first, "made").filter((_, i) => col(first, "type")[i] === "settlement") as string[];
    const { out } = live({}, { renames: { [a]: b } });
    expect(col(out.settlements, "Settlement")).toContain(`${b} II`);
    expect(row(written(out.world), b)).toMatchObject({ people: row(first, b).people, path: `World/Settlements/${b} II.md` });
    expect(((new WorldMapNode().data({ world: [out.world] }).chart as ChartValue).payload as HexMapPayload).made).toEqual({ [b]: a, [`${b} II`]: b });
  });
  it("names a file can't hold, or that differ only in case, keep their own notes and themselves", () => {
    const first = written(live().out.world);
    const [a, b, c] = col(first, "made").filter((_, i) => col(first, "type")[i] === "settlement") as string[];
    const init = { renames: { [a]: "Ash: port", [b]: "Ash? port", [c]: "ash- port" } };
    const notes = written(live({}, init).out.world);
    const paths = (col(notes, "path") as string[]).map((p) => p.toLowerCase());
    expect(new Set(paths).size).toBe(paths.length);
    const back = vault([a, b, c].map((made) => note(row(notes, made).path as string, "settlement", made)));
    expect(col(live({ notes: [back] }, init).out.settlements, "Settlement")).toEqual(expect.arrayContaining(["Ash: port", "Ash? port", "ash- port"]));
  });
  it("a piece of a world writes no notes", () => {
    const { out } = live();
    const region = new WorldPlaceNode().data({ world: [out.world], place: ["25, 17"] });
    expect(new WorldMapNode().data({ world: [region.world] }).notes).toBeNull();
  });
});
