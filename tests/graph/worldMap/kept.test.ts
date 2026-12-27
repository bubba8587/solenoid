// [[B1]] obsidianBet: keeping what a world holds: what can be kept, where it lies on the whole world, the way back, the pins
// on a map and the story read again.
import { describe, it, expect } from "vitest";
import type { HexMapPayload } from "../../../src/graph/chartValue";
import type { KeptThing } from "../../../src/graph/nodes/world";
import { eventName, keepThing } from "../../../src/graph/worldKeep";
import { byKind, keptMarks, locate, storyOf, wayTo, worldTile } from "../../../src/graph/components/worldMap/kept";
import type { WorldStep } from "../../../src/graph/components/worldMap/worldLevels";

const map = (over: Partial<HexMapPayload>): HexMapPayload => ({
  kind: "hexmap", cols: 30, rows: 20, tileKm: 30, years: 1000, year: 620, yearWired: false, layer: "terrain", elevation: "", temperature: "", rainfall: "", feeds: "", flow: "", down: "",
  biomes: [], biome: "", goods: "", goodNames: [], rivers: [], lands: [], realms: [], settlements: [], censusEvery: 10, changeYear: "", changeTile: "", changeRealm: "", events: [], roads: [], places: [], finds: [], ...over,
});
const town = (name: string, tile: number) => ({ name, tile, founded: 100, abandoned: null, harbor: false, people: [] });
const battle = { year: 300, kind: "War", realm: 1, other: 0, tile: 65, text: "Ost and Umgor fought at the ford." };

const top = map({
  realms: [{ name: "Ost", founded: 0, fallen: null, color: 1, seats: [[0, 65]], rulers: [{ name: "Saldino", from: 200, to: 230, end: "Drowned" }] }],
  settlements: [town("Ostmark", 65)], events: [battle], finds: [{ kind: "Tomb", name: "Grave of Saldino", tile: 70, since: 230, text: "He lies here.", leads: null }],
  rivers: [{ name: "Lysil", path: [33, 34, 35] }], lands: [{ name: "Umgorland", tile: 40, tiles: 90 }], places: [{ name: "My Tower", tile: 80, from: null, to: null }],
});
// Three kilometers a hex, its middle on the world's hex 65.
const center = (t: number): [number, number] => [(t % 30 + (Math.floor(t / 30) & 1) / 2) * 30, Math.floor(t / 30) * Math.sqrt(3) / 2 * 30];
const [x, y] = center(65), province = map({ cols: 40, rows: 30, tileKm: 3, atKm: [x - 60, y - 15 * 0.866 * 3], settlements: [town("Ostmark", 15 * 40 + 20), town("Little Ost", 15 * 40 + 21)], events: [{ ...battle, tile: 620 }] });
const village = map({ cols: 72, rows: 54, tileKm: 0.06, town: { name: "Little Ost", walls: [] }, places: [{ name: "Great Temple", tile: 9, from: null, to: null }] });
const temple = map({ cols: 20, rows: 20, tileKm: 0.0015, years: 0, plan: { kind: "Temple", name: "Great Temple", floor: 0, floors: ["Temple"] } });
const under = (step: WorldStep, name: string, payload: HexMapPayload) => ({ step, name, payload });
const trail = [under({ kind: "province", tile: 65 }, "Ostmark", province), under({ kind: "town", tile: 15 * 40 + 21 }, "Little Ost", village), under({ kind: "property", tile: 9 }, "Great Temple", temple)];

describe("what can be kept", () => {
  it("is what the world itself tells of, by its name", () => {
    for (const [kind, name] of [["realm", "Ost"], ["ruler", "Saldino"], ["find", "Grave of Saldino"], ["event", eventName(battle)]] as const) expect(locate(top, trail.slice(0, 1), kind, name)).toEqual({ here: top });
    expect(locate(top, [], "settlement", "Ostmark")).toEqual({ here: top, tile: 65 });
    expect(locate(top, [], "river", "Lysil")).toEqual({ here: top, tile: 34 });
    expect([locate(top, [], "landmass", "Umgorland")?.tile, locate(top, [], "place", "My Tower")?.tile]).toEqual([40, 80]);
    expect(locate(top, [], "realm", "Nowhere")).toBeNull();
  });
  it("is a village of a province too, on the hex of the world it stands on, from its streets as well", () => {
    expect(locate(top, [], "settlement", "Little Ost")).toBeNull();
    for (const depth of [1, 2]) expect(locate(top, trail.slice(0, depth), "settlement", "Little Ost")).toEqual({ here: province, tile: 65 });
    const thing = keepThing("settlement", "Little Ost", top, 620, province, "", 65);
    expect(thing).toMatchObject({ kind: "settlement", name: "Little Ost", tile: 65, year: 100 });
  });
  it("is a building while in it, with its town, and no landmark of a town from outside", () => {
    expect(locate(top, trail, "building", "Great Temple")).toEqual({ here: temple, tile: 65, of: "Little Ost" });
    expect(locate(top, trail.slice(0, 2), "building", "Great Temple")).toBeNull();
    expect(locate(top, trail.slice(0, 2), "place", "Great Temple")).toBeNull();
    const grave = map({ plan: { kind: "Tomb", name: "Grave of Saldino", floor: 0, floors: ["Tomb"] } });
    expect(locate(top, [under({ kind: "property", tile: 70 }, "Grave of Saldino", grave)], "building", "Grave of Saldino")).toEqual({ here: grave, tile: 70, of: "" });
  });
  it("goes from a map to the world by where that map lies", () => {
    expect(worldTile(top, [], 0, 12)).toBe(12);
    expect(worldTile(top, trail, 1, 15 * 40 + 20)).toBe(65);
    expect(worldTile(top, trail, 1, 15 * 40 + 39)).toBe(67);
  });
});

const kept = (over: Partial<KeptThing> & Pick<KeptThing, "kind" | "name">): KeptThing => ({ text: "", ...over });

describe("the list", () => {
  it("goes by kind, names in order and events by year", () => {
    const list = [kept({ kind: "event", name: "300 b", year: 300 }), kept({ kind: "settlement", name: "Zed" }), kept({ kind: "event", name: "90 a", year: 90 }), kept({ kind: "settlement", name: "Ada" })];
    expect(byKind(list).map((g) => [g.label, g.things.map((k) => k.name)])).toEqual([["Settlements", ["Ada", "Zed"]], ["Events", ["90 a", "300 b"]]]);
  });
  it("leads back to the thing, to a building's town, or to the hex", () => {
    expect(wayTo(top, kept({ kind: "ruler", name: "Saldino" }))).toMatchObject({ kind: "ruler", from: 200 });
    expect(wayTo(top, kept({ kind: "building", name: "Great Temple", of: "Ostmark", tile: 65 }))).toMatchObject({ kind: "settlement", name: "Ostmark" });
    expect(wayTo(top, kept({ kind: "settlement", name: "Little Ost", tile: 65 }))).toMatchObject({ kind: "place", tile: 65 });
    expect(wayTo(top, kept({ kind: "settlement", name: "Gone" }))).toBeNull();
  });
});

describe("the pins", () => {
  const list = [kept({ kind: "settlement", name: "Ostmark", tile: 65 }), kept({ kind: "realm", name: "Ost", tile: 65 }), kept({ kind: "ruler", name: "Saldino" }), kept({ kind: "event", name: eventName(battle), tile: 65 }), kept({ kind: "building", name: "Great Temple", of: "Little Ost", tile: 65 })];
  it("are one to a hex on the world, and none for what has no place", () => expect(keptMarks(list, top, top)).toEqual([{ tile: 65, name: "Ostmark" }]));
  it("are where a map below names the thing, and none on a floor plan", () => {
    expect(keptMarks(list, top, province).map((m) => m.tile)).toEqual([620]);
    expect(keptMarks(list, top, village)).toEqual([{ tile: 9, name: "Great Temple" }]);
    expect(keptMarks(list, top, temple)).toEqual([]);
  });
});

describe("a story", () => {
  it("comes apart into its headings, items, bold words and links", () => {
    expect(storyOf("Ost began at [[Ostmark]].\n\n## Rulers\n\n- **200** [[Saldino]]\n")).toEqual([
      { is: "text", says: [{ text: "Ost began at " }, { text: "Ostmark", as: "link" }, { text: "." }] },
      { is: "heading", says: [{ text: "Rulers" }] },
      { is: "item", says: [{ text: "200", as: "bold" }, { text: " " }, { text: "Saldino", as: "link" }] },
    ]);
    expect(storyOf("")).toEqual([]);
  });
  it("is read whole from what a realm is kept with", () => {
    const text = keepThing("realm", "Ost", top, 620)!.text, said = storyOf(text).flatMap((b) => b.says.map((s) => s.text)).join(" ");
    expect(said).not.toMatch(/\[\[|\*\*|##/);
    expect(said).toContain("Saldino");
  });
});
