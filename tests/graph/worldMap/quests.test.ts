// [[A1]] visualGraphCalculator: a world's quests: which are open in a year, on which maps, and what the map marks.
import { describe, it, expect } from "vitest";
import type { HexMapPayload, HexMapQuest } from "../../../src/graph/chartValue";
import { byKind, keptMarks, locate, wayTo } from "../../../src/graph/components/worldMap/kept";
import { everyName, searchNames, yearFor } from "../../../src/graph/components/worldMap/searchWorld";
import { questMarks, questOpen, questWay, questsIn } from "../../../src/graph/components/worldMap/worldQuests";

const OFF = 4294967295;
const quest = (name: string, from: number, to: number | null, tile: number, goal: number, own = false): HexMapQuest => ({ name, from, to, giver: "Edda Voss, a miller", tile, goal, about: "", text: "", against: "", otherwise: "", secret: "", reward: "", own });
const map = (over: Partial<HexMapPayload>): HexMapPayload => ({
  kind: "hexmap", cols: 10, rows: 10, tileKm: 30, years: 1000, year: 620, yearWired: false, layer: "terrain", elevation: "", temperature: "", rainfall: "", feeds: "", flow: "", down: "",
  biomes: [], biome: "", goods: "", goodNames: [], rivers: [], lands: [], realms: [], settlements: [], censusEvery: 10, changeYear: "", changeTile: "", changeRealm: "", events: [], roads: [], places: [], finds: [], ...over,
});
const p = map({ quests: [quest("Old", 100, 200, 5, 6), quest("Sons", 600, 700, 12, 40), quest("Bell", 610, null, 12, 12), quest("Mine", 500, null, 33, 34, true)] });

describe("quests", () => {
  it("are open from their first year up to the one they are over in", () => {
    expect([99, 100, 199, 200].map((y) => questOpen(p.quests![0], y))).toEqual([false, true, true, false]);
    expect(questOpen(p.quests![2], 1000)).toBe(true);
  });
  it("list the author's own first and then the newest, on a map that has an end of them", () => {
    expect(questsIn(p, 620).map((q) => q.name)).toEqual(["Mine", "Bell", "Sons"]);
    expect(questsIn(map({ quests: [quest("Here", 0, null, OFF, 4), quest("Gone", 0, null, OFF, OFF)] }), 5).map((q) => q.name)).toEqual(["Here"]);
    expect([questsIn(map({ quests: p.quests, town: { name: "T", walls: [] } }), 620), questsIn(map({}), 620)]).toEqual([[], []]);
  });
  it("mark a tile once, the open one's told apart whichever comes first", () => {
    for (const open of ["Sons", "Bell"]) expect(questMarks(p, questsIn(p, 620), open)).toEqual([{ tile: 33, open: false }, { tile: 12, open: true }]);
    expect(questMarks(p, [quest("Here", 0, null, OFF, 4)], "Here")).toEqual([]);
  });
  it("draw a line only between two places on the map", () => {
    expect([p.quests![1], p.quests![2], quest("Off", 0, null, 3, OFF), undefined].map((q) => questWay(p, q))).toEqual([[12, 40], null, null, null]);
  });
  it("are found, kept and gone back to by name", () => {
    const [hit] = searchNames(everyName(p), "old", 620);
    expect([hit.kind, yearFor(hit, 620)]).toEqual(["quest", 199]);
    expect(locate(p, [], "quest", "Sons")).toEqual({ here: p, tile: 12 });
    const kept = { kind: "quest" as const, name: "Sons", tile: 12, text: "" };
    expect(byKind([kept])[0].label).toBe("Quests");
    expect(wayTo(p, kept)?.kind).toBe("quest");
    expect(keptMarks([kept], p, map({ quests: [quest("Sons", 600, 700, 7, OFF)] }))).toEqual([{ tile: 7, name: "Sons" }]);
  });
});
