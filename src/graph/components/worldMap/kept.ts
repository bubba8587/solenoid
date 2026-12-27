// [[B1]] obsidianBet, [[worldbuilding-pack#The vault and the map]]: what the World surface works out about keeping: whether a
// thing can be kept and where it is on the whole world, the way back to it, its pin on a map, and its story taken apart to
// be read. Pure.
import type { HexMapEvent, HexMapPayload } from "../../chartValue";
import type { KeptThing } from "../../nodes/world";
import { eventName, type KeptKind } from "../../worldKeep";
import { tileAbove } from "../../worldLevels";
import { everyName, type Named } from "./searchWorld";
import type { WorldStep } from "./worldLevels";

/** What a card keeps from its map (`worldKept`, `worldNav.ts`). */
export interface WorldKeep {
  list: KeptThing[];
  /** `of` is the town a building is in. */
  has(kind: KeptKind, name: string, of?: string): boolean;
  /** Keeps a thing as it is in a year, or lets it go. `here` is the map it is on, `of` the town a building is in and `tile` its
   *  hex on the whole world. */
  toggle(kind: KeptKind, name: string, year: number, here?: HexMapPayload, of?: string, tile?: number): Promise<void>;
  /** Whether a card takes the notes to the vault already. */
  writes: boolean;
  /** Answers with a sentence about what came of it. */
  write(): Promise<string>;
}

interface Under { step: WorldStep; name: string; payload: HexMapPayload }

const named = new WeakMap<HexMapPayload, Map<string, HexMapEvent>>();
/** A world's events by the names their notes would have. */
function eventsByName(p: HexMapPayload): Map<string, HexMapEvent> {
  let known = named.get(p);
  if (!known) named.set(p, (known = new Map(p.events.map((e) => [eventName(e), e]))));
  return known;
}

/** A tile of the map so many steps down, as the hex of the whole world it lies in. A town or a building lies where the map
 *  above it says. */
export function worldTile(top: HexMapPayload, trail: readonly Under[], depth: number, tile: number): number {
  if (depth <= 0) return tile;
  const { payload, step } = trail[depth - 1];
  if (payload.town || payload.plan) return "tile" in step ? worldTile(top, trail, depth - 1, step.tile) : tile;
  return tileAbove(top, payload, tile);
}

/** Where a thing on the maps gone into is told of, and what its note needs to find it again; null for what can't be kept. */
export function locate(top: HexMapPayload, trail: readonly Under[], kind: KeptKind, name: string): { here: HexMapPayload; tile?: number; of?: string } | null {
  /** On the world if it is there, else on the nearest map that has it. */
  const nearest = (of: (p: HexMapPayload) => number | undefined): { here: HexMapPayload; tile: number } | null => {
    const there = of(top);
    if (there !== undefined) return { here: top, tile: there };
    for (let i = trail.length; i > 0; i--) {
      const { payload } = trail[i - 1], tile = payload.town || payload.plan ? undefined : of(payload);
      if (tile !== undefined) return { here: payload, tile: worldTile(top, trail, i, tile) };
    }
    return null;
  };
  switch (kind) {
    case "realm": return top.realms.some((r) => r.name === name) ? { here: top } : null;
    case "ruler": return top.realms.some((r) => r.rulers.some((x) => x.name === name)) ? { here: top } : null;
    case "faith": { const f = top.faiths?.find((x) => x.name === name); return f ? { here: top, ...(f.tile !== null ? { tile: f.tile } : {}) } : null; }
    case "quest": return nearest((p) => p.quests?.find((q) => q.name === name && q.tile < p.cols * p.rows)?.tile);
    case "find": return top.finds.some((f) => f.name === name) ? { here: top } : null;
    case "event": return eventsByName(top).has(name) ? { here: top } : null;
    case "settlement": return nearest((p) => p.settlements.find((s) => s.name === name)?.tile);
    case "river": return nearest((p) => { const r = p.rivers.find((x) => x.name === name); return r?.path[Math.floor(r.path.length / 2)]; });
    case "landmass": return nearest((p) => p.lands.find((l) => l.name === name)?.tile);
    case "place": return nearest((p) => p.places.find((x) => x.name === name)?.tile);
    case "building": {
      const last = trail[trail.length - 1];
      if (last?.payload.plan?.name !== name || last.step.kind !== "property") return null;
      const town = trail.find((l) => l.step.kind === "town");
      return { here: last.payload, tile: worldTile(top, trail, trail.length, 0), of: town?.name ?? "" };
    }
  }
}

const ORDER: readonly (readonly [KeptKind, string])[] = [
  ["realm", "Realms"], ["settlement", "Settlements"], ["ruler", "Rulers"], ["faith", "Faiths"], ["event", "Events"], ["find", "Finds"], ["quest", "Quests"], ["building", "Buildings"],
  ["place", "Places"], ["river", "Rivers"], ["landmass", "Landmasses"],
];

/** What is kept, a list a kind, by name; events by year. */
export function byKind(list: readonly KeptThing[]): { kind: KeptKind; label: string; things: KeptThing[] }[] {
  return ORDER.map(([kind, label]) => ({
    kind, label,
    things: list.filter((k) => k.kind === kind).sort((a, b) => (kind === "event" ? (a.year ?? 0) - (b.year ?? 0) : 0) || a.name.localeCompare(b.name)),
  })).filter((g) => g.things.length > 0);
}

/** The way back to a kept thing on the whole world's map: itself, or the hex it stands on where that map doesn't name it. */
export function wayTo(top: HexMapPayload, k: KeptThing): Named | null {
  const there = everyName(top).find((n) => n.kind === k.kind && n.name === k.name);
  if (there) return there;
  const town = k.kind === "building" && k.of ? everyName(top).find((n) => n.kind === "settlement" && n.name === k.of) : undefined;
  if (town) return town;
  const tile = k.tile !== undefined && k.tile < top.cols * top.rows ? k.tile : null;
  return tile === null ? null : { kind: "place", name: k.name, what: "", tile, from: null, to: null, at: 0 };
}

export interface KeptMark { tile: number; name: string }

/** Where a map wears a pin for something kept: on the world by its hex, on a map cut from it wherever that map names it. */
export function keptMarks(list: readonly KeptThing[], top: HexMapPayload, here: HexMapPayload): KeptMark[] {
  const out = new Map<number, KeptMark>(), tiles = here.cols * here.rows;
  const put = (tile: number | undefined, name: string) => { if (tile !== undefined && tile < tiles && !out.has(tile)) out.set(tile, { tile, name }); };
  if (here.plan) return [];
  for (const k of list) {
    if (here === top) { put(k.tile, k.name); continue; }
    if (k.kind === "settlement") put(here.settlements.find((s) => s.name === k.name)?.tile, k.name);
    else if (k.kind === "find") put(here.finds.find((f) => f.name === k.name)?.tile, k.name);
    else if (k.kind === "quest") put(here.quests?.find((q) => q.name === k.name)?.tile, k.name);
    else if (k.kind === "event") put(eventsByName(here).get(k.name)?.tile ?? undefined, k.name);
    else if (k.kind === "place" || (k.kind === "building" && here.town?.name === k.of)) put(here.places.find((x) => x.name === k.name)?.tile, k.name);
  }
  return [...out.values()];
}

export interface Said { text: string; as?: "bold" | "link" }
export interface Block { is: "text" | "heading" | "item"; says: Said[] }

/** A note's text as blocks: the headings, items, bold words and links `keepThing` writes. */
export function storyOf(text: string): Block[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
    const is = line.startsWith("## ") ? "heading" : line.startsWith("- ") ? "item" : "text";
    const says = (is === "heading" ? line.slice(3) : is === "item" ? line.slice(2) : line).split(/(\[\[[^\]]+\]\]|\*\*[^*]+\*\*)/).filter(Boolean);
    return { is, says: says.map((s): Said => (s.startsWith("[[") ? { text: s.slice(2, -2), as: "link" } : /^\*\*.+\*\*$/.test(s) ? { text: s.slice(2, -2), as: "bold" } : { text: s })) };
  });
}
