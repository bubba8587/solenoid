// [[B15]] leanCore, [[worldbuilding-pack]]: the author's own names, events and places in a world.
import { beforeAll, describe, expect, it } from "vitest";
import { HexWorldNode, JourneyNode, WorldHistoryNode, WorldMapNode, WorldPlaceNode } from "../../../src/graph/nodes/world";
import { levelsOf, tileAbove } from "../../../src/graph/worldLevels";
import { extractInit } from "../../../src/graph/nodeInit";
import { eventName, keepThing } from "../../../src/graph/worldKeep";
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
    const map = new WorldMapNode({ notesOf: "all" }).data({ world: [out.world] });
    expect(((map.chart as ChartValue).payload as HexMapPayload).notes).toEqual([{ kind: "realm", name: "Avenmoor", path: "World/Realms/Avenmoor.md" }]);
    const at = col(map.notes, "made").indexOf(realm);
    expect([col(map.notes, "path")[at], col(map.notes, "type")[at]]).toEqual(["World/Realms/Avenmoor.md", "realm"]);
  });
  it("what the map writes reads back as the same world, and is written to the same notes", () => {
    const made = live().out;
    const first = new WorldMapNode({ notesOf: "all" }).data({ world: [made.world] }).notes as FrameValue;
    const paths = col(first, "path") as string[];
    expect(new Set(paths).size).toBe(paths.length);
    const back = vault(...paths.map((path, i) => Object.fromEntries(first.columns.map((c) => [c.name, c.values[i]]).concat([["path", path]]))));
    const { node, out } = live({ notes: [back] });
    expect(node.cachedRefused).toBeNull();
    expect(col(out.events, "What Happened")).toEqual(col(made.events, "What Happened"));
    const plain = (f: unknown) => (f as FrameValue).columns.filter((c) => c.name !== "note-keys");
    expect(plain(new WorldMapNode({ notesOf: "all" }).data({ world: [out.world] }).notes)).toEqual(plain(first));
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
    expect(node.cachedRefused!.map((l) => l.split(":")[0]).sort()).toEqual(["World/Old tale.md"]);
    // A town nobody made is made: what is written is true.
    expect(col(out.settlements, "Settlement")).toContain("Nowhere");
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
    const top = (new WorldMapNode({ notesOf: "all" }).data({ world: [out.world] }).chart as ChartValue).payload as HexMapPayload;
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
  const written = (world: unknown) => new WorldMapNode({ notesOf: "all" }).data({ world: [world] }).notes as FrameValue;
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
    expect(((new WorldMapNode({ notesOf: "all" }).data({ world: [out.world] }).chart as ChartValue).payload as HexMapPayload).made).toEqual({ [b]: a, [`${b} II`]: b });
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
    expect(new WorldMapNode({ notesOf: "all" }).data({ world: [region.world] }).notes).toBeNull();
  });
});

describe("there and back: what you wrote is true, and what you keep stays", () => {
  type Row = Record<string, unknown> & { path: string };
  const vault = (rows: Row[]) => {
    const keys = [...new Set(["path", "name", "folder", ...rows.flatMap((r) => Object.keys(r))])];
    const full = rows.map((r): Record<string, unknown> => ({ name: r.path.split("/").pop()!.replace(/\.md$/, ""), folder: r.path.split("/").slice(0, -1).join("/"), ...r }));
    return { __cube: true, columns: keys.map((k) => ({ name: k, cells: full.map((r) => r[k] ?? null) })) };
  };
  const has = (f: unknown, name: string, v: unknown) => col(f, name).includes(v);
  const at = (f: unknown, key: string, v: unknown) => { const i = col(f, key).indexOf(v); return i < 0 ? null : Object.fromEntries((f as FrameValue).columns.map((c) => [c.name, c.values[i]])); };

  it("a world written loosely in Obsidian is there, and the rest is made round it", () => {
    const tiles = nested(world, "Tiles"), dry = col(tiles, "Elevation").findIndex((v, i) => (v as number) > 20 && (col(tiles, "Column")[i] as number) > 12);
    const coast = col(tiles, "Elevation").findIndex((v, i, all) => (v as number) < 0 && (all[i + 1] as number) > 0);
    const [ford, wet] = [dry, coast].map((i) => [col(tiles, "Column")[i], col(tiles, "Row")[i]]);
    const { node, out } = live({ notes: [vault([
      { path: "My World/Kingdoms/Veymar.md", capital: "[[Ashport]]" },
      { path: "My World/Ashport.md", type: "city", realm: "[[Veymar]]" },
      { path: "My World/Low Ford.md", tags: ["village", "draft"], location: ford.join(", ") },
      { path: "My World/The Drowned Tower.md", type: "dungeon", near: "[[Ashport]]" },
      { path: "My World/Session 3.md", type: "session" },
    ])] });
    expect(node.cachedRefused).toBeNull();
    expect(at(out.realms, "Realm", "Veymar")).toMatchObject({ Capital: "Ashport" });
    expect(at(out.settlements, "Settlement", "Low Ford")).toMatchObject({ Column: ford[0], Row: ford[1] });
    const tower = at(nested(out.world, "Places"), "Place", "The Drowned Tower")!, port = at(out.settlements, "Settlement", "Ashport")!;
    expect(Math.abs((tower.Column as number) - (port.Column as number))).toBeLessThanOrEqual(3);
    expect(col(out.realms, "Realm").length).toBeGreaterThan(5);

    // One written onto the water stands on the shore beside it, and the card says so.
    const sea = live({ notes: [vault([{ path: "Low Ford.md", type: "village", location: wet.join(", ") }])] });
    expect(col(sea.out.settlements, "Settlement")).toContain("Low Ford");
    expect(sea.node.cachedRefused).toEqual([expect.stringMatching(new RegExp(`^Low Ford.md: column ${wet[0]}, row ${wet[1]} is water, so Low Ford stands at column \\d+, row \\d+$`))]);
  });

  it("a realm written as a note with a place is the same one a row of Starts is", () => {
    const tiles = nested(world, "Tiles"), dry = col(tiles, "Elevation").findIndex((v) => (v as number) > 20);
    const [c, r] = [col(tiles, "Column")[dry], col(tiles, "Row")[dry]] as number[];
    const typed = live({ starts: [table(["Realm", "string", ["Veymar"]], ["Column", "number", [c]], ["Row", "number", [r]])] }).out;
    const written = live({ notes: [vault([{ path: "W/Realms/Veymar.md", location: `${c}, ${r}` }])] }).out;
    expect(written.realms).toEqual(typed.realms);
    expect(written.settlements).toEqual(typed.settlements);
  });

  it("what a place is called says what is inside it", () => {
    const { out } = live({ notes: [vault([{ path: "W/High Watch.md", type: "castle" }, { path: "W/Old Hole.md", tags: ["dungeon/cave"] }, { path: "W/The Stone.md", type: "place" }])] });
    const places = nested(out.world, "Places");
    expect(col(places, "Place").map((n, i) => [n, col(places, "Inside")[i]])).toEqual(expect.arrayContaining([["High Watch", "Castle"], ["Old Hole", "Lair"], ["The Stone", null]]));
    const plan = new WorldPlaceNode({ scale: "property" });
    plan.data({ world: [out.world], place: ["High Watch"] });
    expect(((plan.cachedChart as ChartValue).payload as HexMapPayload).plan!.kind).toBe("Castle");
  });
  it("rivers and landmasses written without saying which take the greatest", () => {
    const made = land(), notes = vault([{ path: "W/Rivers/Long Water.md" }, { path: "W/Great Land.md", type: "continent" }]);
    const out = new HexWorldNode().data({ cols: [50], rows: [34], notes: [notes] });
    expect(col(nested(out.world, "Landmasses"), "Landmass")[0]).toBe("Great Land");
    const flow = col(nested(made.world, "Rivers"), "Flow") as number[];
    expect(col(nested(out.world, "Rivers"), "River")[flow.indexOf(Math.max(...flow))]).toBe("Long Water");
  });

  it("what is kept goes to the vault with its story, and is still there when the world has changed round it", () => {
    const past = new WorldHistoryNode();
    const first = past.data({ world: [world], years: [YEARS], realms: [7] });
    const map = new WorldMapNode();
    const seen = (map.data({ world: [first.world] }).chart as ChartValue).payload as HexMapPayload;
    expect(col(map.data({ world: [first.world] }).notes, "path")).toEqual([]);
    const realm = seen.realms.find((r) => r.fallen === null)!.name, town = seen.settlements.filter((s) => s.abandoned === null)[4].name, find = seen.finds[0].name;
    map.kept = [keepThing("realm", realm, seen, YEARS)!, keepThing("settlement", town, seen, YEARS)!, keepThing("find", find, seen, YEARS)!];
    const rows = map.data({ world: [first.world] }).notes as FrameValue;
    expect([...col(rows, "type")].sort()).toEqual(["find", "realm", "settlement"]);
    expect(at(rows, "type", "realm")!["note-start"]).toMatch(/## Rulers[^]*## What happened/);

    // The vault as it is after Run, read by a world of another seed.
    const back = vault((col(rows, "path") as string[]).map((path, i) => ({ ...Object.fromEntries(rows.columns.map((c) => [c.name, c.values[i]])), path })));
    const same = new WorldHistoryNode().data({ world: [world], years: [YEARS], realms: [7], notes: [back] });
    expect(same.settlements).toEqual(first.settlements);
    expect(same.realms).toEqual(first.realms);
    const other = new WorldHistoryNode().data({ world: [world], years: [YEARS], realms: [7], seed: [99], notes: [back] });
    expect(has(other.realms, "Realm", realm)).toBe(true);
    const was = at(first.settlements, "Settlement", town)!;
    expect(at(other.settlements, "Settlement", town)).toMatchObject({ Column: was.Column, Row: was.Row });
    // The find too, where it was, and there is a way into it.
    const grave = at(first.finds, "Find", find)!;
    expect(at(other.finds, "Find", find)).toMatchObject({ Column: grave.Column, Row: grave.Row, Kind: grave.Kind });
    const inside = new WorldPlaceNode({ scale: "property" }).data({ world: [other.world], place: [find] });
    expect(col(inside.finds, "Kind")).toContain("Room");
    expect(col(other.settlements, "Settlement")).not.toEqual(col(first.settlements, "Settlement"));
  });

  it("an event kept is never told twice, and is a line of any other history", () => {
    const first = live().out, i = col(first.events, "Event").indexOf("War");
    const text = col(first.events, "What Happened")[i], year = col(first.events, "Year")[i];
    const notes = [vault([{ path: "W/Events/War.md", type: "event", made: text, year }])];
    const count = (f: unknown) => col(f, "What Happened").filter((t) => t === text).length;
    expect(count(live({ notes }).out.events)).toBe(1);
    expect(count(live({ notes, seed: [99] }).out.events)).toBe(1);
  });

  it("a grave and its rooms get a note each, and a link by its name can only be the grave's", () => {
    const { out } = live(), map = new WorldMapNode();
    const seen = (map.data({ world: [out.world] }).chart as ChartValue).payload as HexMapPayload, name = seen.finds[0].name;
    map.kept = [keepThing("find", name, seen, YEARS)!, { kind: "building", name, made: `${name}, inside`, tile: seen.finds[0].tile, year: YEARS, text: "Rooms.\n" }];
    const paths = (f: unknown) => (col(f, "path") as string[]).map((p) => p.split("/").pop());
    const rows = map.data({ world: [out.world] }).notes as FrameValue;
    expect(new Set(paths(rows)).size).toBe(2);
    expect(paths(rows).filter((p) => p!.endsWith(", inside.md"))).toHaveLength(1);
    // Read back, neither is asked for again under another name.
    const back = vault((col(rows, "path") as string[]).map((path, i) => ({ ...Object.fromEntries(rows.columns.map((c) => [c.name, c.values[i]])), path })));
    const again = paths(map.data({ world: [live({ notes: [back] }).out.world] }).notes);
    expect(again.filter((p) => !paths(rows).includes(p))).toEqual([]);
  });

  // Everything a cold reading found that doubled a note, pushed something aside or passed one by.
  const rowsOf = (f: unknown) => (col(f, "path") as string[]).map((path, i) => ({ ...Object.fromEntries((f as FrameValue).columns.map((c) => [c.name, c.values[i]])), path }));
  const seenOn = (w: unknown) => (new WorldMapNode().data({ world: [w] }).chart as ChartValue).payload as HexMapPayload;
  const keeping = (w: unknown, ...things: ReturnType<typeof keepThing>[]) => { const map = new WorldMapNode(); map.kept = things.map((t) => t!); return map.data({ world: [w] }).notes as FrameValue; };

  it("an event kept in the app, links and all, is told once when read back, and moved when its year is", () => {
    const first = live().out, seen = seenOn(first.world), war = seen.events.find((e) => e.kind === "War")!;
    const rows = rowsOf(keeping(first.world, keepThing("event", eventName(war), seen, YEARS)));
    expect(rows[0]).toMatchObject({ made: war.text, event: "War", year: war.year });
    expect((rows[0] as Record<string, unknown>)["note-start"]).toContain("[[");
    const again = live({ notes: [vault(rows)] }).out;
    expect(again.events).toEqual(first.events);
    const moved = live({ notes: [vault([{ ...rows[0], year: war.year + 3 }])] }).out;
    expect(col(moved.events, "Year")[col(moved.events, "What Happened").indexOf(war.text)]).toBe(war.year + 3);
    expect(col(moved.events, "What Happened")).toHaveLength(col(first.events, "What Happened").length);
  });

  it("a kept thing renamed or moved in the vault, or renamed on the map, keeps its one note and its new name", () => {
    const first = live().out, seen = seenOn(first.world);
    const town = seen.settlements[3].name, realm = seen.realms[1].name, find = seen.finds[0].name, war = seen.events.find((e) => e.kind === "War")!;
    const things = [keepThing("settlement", town, seen, YEARS), keepThing("realm", realm, seen, YEARS), keepThing("find", find, seen, YEARS), keepThing("event", eventName(war), seen, YEARS)];
    const rows = rowsOf(keeping(first.world, ...things));
    const other = { [town]: "Lore/Ashport.md", [realm]: "Lore/Avalon.md", [find]: "Lore/The Howling.md", [war.text]: "Lore/The Long War.md" };
    const { node, out } = live({ notes: [vault(rows.map((r) => ({ ...r, path: other[(r as Record<string, unknown>).made as string] })))] });
    expect(node.cachedRefused).toBeNull();
    expect(col(out.finds, "Find")).toContain("The Howling");
    expect(col(keeping(out.world, ...things), "path")).toEqual(expect.arrayContaining(["Lore/Ashport.md", "Lore/Avalon.md"]));
    expect(col(keeping(out.world, ...things), "path")).toHaveLength(2);
    // On the map, after it was kept.
    const named = live({}, { renames: { [town]: "Ashport", [realm]: "Avalon" } }).out;
    expect(rowsOf(keeping(named.world, ...things)).filter((r) => /Ashport|Avalon/.test(r.path)).map((r) => (r as Record<string, unknown>).made).sort()).toEqual([town, realm].sort());
  });

  it("two towns' market squares are two things", () => {
    const { out } = live();
    const square = (of: string) => ({ kind: "building" as const, name: "Market Square", made: `Market Square, ${of}`, of, year: 300, text: `In ${of}.` });
    const rows = rowsOf(keeping(out.world, square("Ashport"), square("Lowford"))) as Record<string, unknown>[];
    expect(rows.map((r) => [r.path, r["note-start"]])).toEqual([["World/Buildings/Market Square, Ashport.md", "In Ashport."], ["World/Buildings/Market Square, Lowford.md", "In Lowford."]]);
  });

  it("says what it can't use of a note, and makes the thing all the same", () => {
    const { node, out } = live({ notes: [vault([
      { path: "Half.md", type: "village", column: 12 }, { path: "Words.md", type: "village", founded: "a long time ago" }, { path: "Before.md", type: "realm", founded: -300 },
      { path: "Tower.md", type: "tower", near: "Nosuch" }, { path: "About.md", type: "realm", founded: "around 120" },
      { path: "Late.md", type: "event", made: "It fell.", year: 9000 },
    ])] });
    const about = node.cachedRefused!.map((l) => l.split(":")[0]);
    for (const p of ["Half.md", "Words.md", "Before.md", "Tower.md", "Late.md"]) expect(about).toContain(p);
    expect(about).not.toContain("About.md");
    expect(node.cachedRead).toBe("6 notes read");
    for (const n of ["Half", "Words"]) expect(col(out.settlements, "Settlement")).toContain(n);
    expect(at(out.realms, "Realm", "About")).toMatchObject({ Founded: 120 });
  });

  it("a realm its note says ended, ended then", () => {
    const { out } = live({ notes: [vault([{ path: "Veymar.md", type: "realm", ended: 250 }])] });
    expect(at(out.realms, "Realm", "Veymar")).toMatchObject({ Fallen: 250 });
  });

  it("reads a type in a list or a few words, and leaves alone what isn't about the world", () => {
    const { node, out } = live({ notes: [vault([
      { path: "States/Lowford.md", type: ["city"] }, { path: "Highford.md", type: "Town (walled)" }, { path: "Farford.md", type: "ruined city" },
      { path: "Tax.md", tags: ["power"] }, { path: "States/Flow state.md" }, { path: "Towns/_index.md" }, { path: "Towns/Towns.md" }, { path: "Templates/Town.md", type: "town" }, { path: "Towns/Realford.md" },
    ])] });
    const towns = col(out.settlements, "Settlement");
    for (const n of ["Lowford", "Highford", "Farford", "Realford"]) expect(towns).toContain(n);
    for (const n of ["Tax", "Flow state", "_index", "Towns", "Town"]) { expect(towns).not.toContain(n); expect(col(out.realms, "Realm")).not.toContain(n); }
    expect(node.cachedRead).toBe("4 notes read, 5 about something else");
  });

  it("a river or a land written where there is none takes no other's name", () => {
    const made = land(), node = new HexWorldNode();
    const out = node.data({ cols: [50], rows: [34], notes: [vault([{ path: "Isle.md", type: "island", location: "1, 1" }, { path: "Brook.md", type: "river", location: "900, 1" }])] });
    expect(nested(out.world, "Landmasses")).toEqual(nested(made.world, "Landmasses"));
    expect(node.cachedRefused).toHaveLength(2);
  });

  it("a religion written loosely is there, believed where the notes say, and its note is never touched", () => {
    const { node, out } = live({ notes: [vault([
      { path: "W/Realms/Veymar.md", religion: "[[The Salt Vigil]]" }, { path: "W/Ashport.md", type: "port", realm: "[[Veymar]]" },
      { path: "W/Religions/The Salt Vigil.md", near: "[[Ashport]]", founder: "Orsa the Drowned", god: "the tide", founded: 60 },
      { path: "W/The Dry Rite.md", type: "cult", "broke from": "[[The Salt Vigil]]", founded: 150 },
    ])] });
    expect(node.cachedRefused).toBeNull();
    expect(at(out.religions, "Religion", "The Salt Vigil")).toMatchObject({ Founded: 60, Founder: "Orsa the Drowned", "Holds Sacred": "the tide" });
    expect(at(out.religions, "Religion", "The Dry Rite")).toMatchObject({ Founded: 150, "Broke From": "The Salt Vigil" });
    const rows = rowsOf(new WorldMapNode({ notesOf: "all" }).data({ world: [out.world] }).notes) as Record<string, unknown>[];
    expect(rows.some((r) => /Salt Vigil|Dry Rite|Veymar\.md|Ashport\.md/.test(r.path as string))).toBe(false);
    // Towns of hers say what they believe.
    expect(rows.some((r) => r.type === "settlement" && r.religion === "[[The Salt Vigil]]")).toBe(true);
  });

  it("a religion and a ruler kept are there in another history, and change nothing in their own", () => {
    const first = live().out, seen = seenOn(first.world), faith = seen.faiths![0].name;
    const realm = seen.realms.find((r) => r.rulers.length > 4)!, ruler = realm.rulers[2].name;
    const things = [keepThing("faith", faith, seen, YEARS), keepThing("ruler", ruler, seen, YEARS), keepThing("realm", realm.name, seen, YEARS)];
    const rows = rowsOf(keeping(first.world, ...things)) as (Record<string, unknown> & { path: string })[];
    expect(rows.map((r) => r.type).sort()).toEqual(["realm", "religion", "ruler"]);
    expect(rows.find((r) => r.type === "religion")!["note-start"]).toMatch(/## What it asks/);
    const same = live({ notes: [vault(rows)] }).out;
    for (const k of ["realms", "settlements", "rulers", "religions", "events", "finds"] as const) expect(same[k]).toEqual(first[k]);
    const other = live({ notes: [vault(rows)], seed: [99] }).out;
    expect(col(other.religions, "Religion")).toContain(faith);
    expect(at(other.religions, "Religion", faith)).toMatchObject({ Founded: at(first.religions, "Religion", faith)!.Founded });
    expect(col(other.rulers, "Ruler")).toContain(ruler);
    // Renamed in the vault, both go by it.
    const named = live({ notes: [vault(rows.map((r) => (r.type === "religion" ? { ...r, path: "Lore/The Long Lamp.md" } : r.type === "ruler" ? { ...r, path: "Lore/Ysolde.md" } : r)))] }).out;
    expect(col(named.religions, "Religion")).toContain("The Long Lamp");
    expect(col(named.religions, "Religion")).not.toContain(faith);
    expect(at(named.rulers, "Ruler", "Ysolde")).toMatchObject({ Realm: realm.name, From: realm.rulers[2].from });
  });

  it("a realm's own note says who rules it, and a queen's note when", () => {
    const { node, out } = live({ notes: [vault([
      { path: "Veymar.md", type: "realm", ruler: "[[Ysolde]]" }, { path: "Tarsk.md", type: "realm", founded: 0, ruler: "Old Hob" }, { path: "Ysolde.md", type: "queen", from: 120, to: 140 },
    ])] });
    expect(node.cachedRefused).toBeNull();
    expect(at(out.rulers, "Ruler", "Ysolde")).toMatchObject({ Realm: "Veymar", From: 120, To: 140 });
    expect(at(out.rulers, "Ruler", "Old Hob")).toMatchObject({ Realm: "Tarsk" });
  });

  it("a quest written is there, one kept is there in another history, and its giver's secret stays the author's", () => {
    const { node, out } = live({ notes: [vault([
      { path: "W/Ashport.md", type: "port" }, { path: "W/The Tower.md", type: "tower" },
      { path: "W/Quests/Light the Lamp.md", near: "[[Ashport]]", goal: "[[The Tower]]", giver: "Orsa", from: 200, reward: "a boat", text: "The lamp is out." },
    ])] });
    expect(node.cachedRefused).toBeNull();
    expect(at(out.quests, "Quest", "Light the Lamp")).toMatchObject({ "Asked By": "Orsa", About: "The Tower", From: 200, Yours: true });
    const first = live().out, seen = seenOn(first.world), quest = seen.quests![0].name;
    const rows = rowsOf(keeping(first.world, keepThing("quest", quest, seen, YEARS)));
    expect(rows[0]).toMatchObject({ type: "quest", made: quest });
    expect(live({ notes: [vault(rows)] }).out.quests).toEqual(first.quests);
    expect(col(live({ notes: [vault(rows)], seed: [99] }).out.quests, "Quest")).toContain(quest);
  });

  it("what was kept is written as it was seen, though the history has changed since and hasn't got it", () => {
    const seen = seenOn(live().out.world), faith = seen.faiths![0], quest = seen.quests![0];
    const other = live({ seed: [99] }).out;
    const rows = rowsOf(keeping(other.world, keepThing("faith", faith.name, seen, YEARS), keepThing("quest", quest.name, seen, YEARS))) as Record<string, unknown>[];
    expect(rows.find((r) => r.type === "religion")).toMatchObject({ made: faith.name, founder: faith.founder, "holds sacred": faith.god, founded: faith.founded });
    expect(rows.find((r) => r.type === "quest")).toMatchObject({ made: quest.name, giver: quest.giver, from: quest.from, reward: quest.reward });
  });

  it("a religion begins at a place of the author's", () => {
    const { node, out } = live({ notes: [vault([{ path: "W/The Tower.md", type: "tower" }, { path: "W/The Lamp Keepers.md", type: "religion", near: "[[The Tower]]" }])] });
    expect(node.cachedRefused).toBeNull();
    const tower = at(nested(out.world, "Places"), "Place", "The Tower")!;
    expect(at(out.religions, "Religion", "The Lamp Keepers")).toMatchObject({ Column: tower.Column, Row: tower.Row });
  });

  it("a kept religion asks in any history what its note says, and a kept quest says all it said", () => {
    const seen = seenOn(live().out.world), faith = seen.faiths![0], quest = seen.quests![0];
    const rows = rowsOf(keeping(live().out.world, keepThing("faith", faith.name, seen, YEARS), keepThing("quest", quest.name, seen, YEARS)));
    const other = live({ notes: [vault(rows)], seed: [99] }).out;
    expect(at(other.religions, "Religion", faith.name)!.Creed).toBe(faith.creed.join("\n"));
    expect(at(other.quests, "Quest", quest.name)).toMatchObject({ "What They Ask": quest.text, "In The Way": quest.against, "If Nobody Goes": quest.otherwise, "What They Don't Say": quest.secret });
  });

  it("reads lists, a reign in one, words from the note itself, and a religion nobody has written of yet", () => {
    const { node, out } = live({ notes: [vault([
      { path: "Veymar.md", type: "realm", ruler: ["Ysolde", "Hob"], religion: "[[The Salt Vigil]]" }, { path: "Hob.md", type: "king", realm: "[[Veymar]]", reign: "100-140" },
      { path: "Goat.md", type: "quest", from: 150, giver: ["Orsa"], "note-body": "Find my goat.\n\n## Notes\n\n- It bites." }, { path: "Late.md", type: "quest", from: 900, text: "Too late." }, { path: "Nobody.md", type: "king" },
    ])] });
    expect(node.cachedRefused!.map((l) => l.split(":")[0]).sort()).toEqual(["Late.md", "Nobody.md"]);
    expect(at(out.rulers, "Ruler", "Hob")).toMatchObject({ Realm: "Veymar", From: 100, To: 140 });
    expect(col(out.rulers, "Ruler")).toContain("Ysolde");
    expect(col(out.religions, "Religion")).toContain("The Salt Vigil");
    expect(at(out.quests, "Quest", "Goat")).toMatchObject({ "What They Ask": "Find my goat.", "Asked By": "Orsa" });
  });
});
