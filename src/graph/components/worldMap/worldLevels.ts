// [[A1]] visualGraphCalculator: the five levels a world opens through, and nothing past them (the author): the world, a
// country, a province, a town, a property.
import type { HexMapPayload } from "../../chartValue";
import { ROW, placeStands, townStands } from "./hexMapData";
import { found } from "./findMarks";

export type WorldLevel = "world" | "country" | "province" | "town" | "property";

/** A step down: which map it opens, and where on the map before it. `realm` is a realm's place in `payload.realms`,
 *  counted from 1. */
export type WorldStep =
  | { kind: "country"; realm: number }
  | { kind: "province"; tile: number }
  | { kind: "town"; tile: number }
  | { kind: "property"; tile: number; floor?: number };

/** Which level a map is, from the step that opened it, or from what it holds when it is a card's own. */
export const levelOf = (p: Pick<HexMapPayload, "town" | "atKm" | "plan">, step?: WorldStep): WorldLevel =>
  step?.kind ?? (p.plan ? "property" : p.town ? "town" : p.atKm ? "province" : "world");

export interface WayIn { step: WorldStep; /** What the button says, and what the map is called. */ label: string; name: string }

const at = (p: HexMapPayload, tile: number): string => `${(tile % p.cols) + 1}, ${Math.floor(tile / p.cols) + 1}`;

/** What a tile is called: by its town, a place or a find on it, else where it is. */
export function tileName(p: HexMapPayload, tile: number, year: number): string {
  const named = p.settlements.find((s) => s.tile === tile && townStands(s, year))
    ?? p.places.find((x) => x.tile === tile && placeStands(x, year, p.years))
    ?? p.finds.find((x) => x.tile === tile && found(x, year, p.years));
  return named?.name ?? at(p, tile);
}

/** The ways down from a tile in a year, the most natural first: that one a double click takes. `built` is whether anyone
 *  has built on it, on a town's map. */
export function waysIn(p: HexMapPayload, level: WorldLevel, tile: number, year: number, built: boolean): WayIn[] {
  const province: WayIn = { step: { kind: "province", tile }, label: "Go In", name: tileName(p, tile, year) };
  const s = p.settlements.find((x) => x.tile === tile && townStands(x, year));
  const town: WayIn[] = s ? [{ step: { kind: "town", tile }, label: `Go Into ${s.name}`, name: s.name }] : [];
  const property = (name: string | undefined): WayIn => ({ step: { kind: "property", tile }, label: name ? `Go Inside ${name}` : "Go Inside", name: name ?? at(p, tile) });
  const f = p.finds.find((x) => x.tile === tile && found(x, year, p.years)), find = f ? [property(f.name)] : [];
  switch (level) {
    case "world": return [province, ...town, ...find];
    case "country": return [...town, province, ...find];
    case "province": return [...town, ...find];
    case "town": {
      const mark = p.places.find((x) => x.tile === tile && placeStands(x, year, p.years));
      return mark || built ? [property(mark?.name)] : [];
    }
    default: return [];
  }
}

/** The hexes of the world, laid over a map cut from it: how large they are in its hex widths, where the first one's
 *  center falls, and the one gone into. */
export interface HexesAbove { cols: number; rows: number; tile: number | null; k: number; x: number; y: number }

export function hexesAbove(above: HexMapPayload, tile: number | null, here: HexMapPayload): HexesAbove {
  const [ax, ay] = above.atKm ?? [0, 0], [x, y] = here.atKm ?? [0, 0];
  return { cols: above.cols, rows: above.rows, tile, k: above.tileKm / here.tileKm, x: (ax - x) / here.tileKm, y: (ay - y) / here.tileKm };
}

/** Where one of the hexes above has its center, in this map's hex widths. */
export function hexAbove(h: HexesAbove, tile: number): [number, number] {
  const r = Math.floor(tile / h.cols), c = tile - r * h.cols;
  return [h.x + (c + (r & 1) * 0.5) * h.k, h.y + r * ROW * h.k];
}

/** What a map's divisions are called: a world's realms, a town's districts, a building's rooms. */
export interface MapWords { realm: string; realms: string; all: string; held: string; nobody: string }
export const wordsOf = (p: Pick<HexMapPayload, "town" | "plan">): MapWords => (p.plan
  ? { realm: "Room", realms: "Rooms", all: "All rooms", held: "Room", nobody: "" }
  : p.town ? { realm: "District", realms: "Districts", all: "All districts", held: "Built", nobody: "Never built on" }
  : { realm: "Realm", realms: "Realms", all: "All realms", held: "Held by", nobody: "Nobody yet" });
