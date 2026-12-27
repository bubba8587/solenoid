// [[A1]] visualGraphCalculator: what a world's history says about one realm or one town, worked out once a payload: who
// held each settlement when, how many people and tiles a realm had at each census, and which events and finds tell of it.
import type { HexMapEvent, HexMapFind, HexMapPayload, HexMapRuler, HexMapSettlement } from "../../chartValue";
import { hexWorld, townStands } from "./hexMapData";

export interface WorldStory {
  /** The realm holding a settlement's tile at the end of a year, by its place counted from 1; 0 nobody. */
  holder(tile: number, year: number): number;
  /** By realm (counted from 1) and census. */
  people: Float64Array[];
  tiles: Uint32Array[];
}

const told = new WeakMap<HexMapPayload, WorldStory>();

export function worldStory(p: HexMapPayload): WorldStory {
  const known = told.get(p);
  if (known) return known;
  const w = hexWorld(p), every = Math.max(1, p.censusEvery), censuses = Math.floor(p.years / every) + 1;
  const hands = new Map<number, { years: number[]; realms: number[] }>(p.settlements.map((s) => [s.tile, { years: [], realms: [] }]));
  const tiles = Array.from({ length: p.realms.length + 1 }, () => new Uint32Array(censuses));
  const now = new Uint32Array(p.realms.length + 1);
  let at = 0;
  for (let c = 0; c < censuses; c++) {
    for (; at < w.changeYear.length && w.changeYear[at] <= c * every; at++) {
      if (now[w.changeFrom[at]] > 0) now[w.changeFrom[at]]--;
      if (w.changeRealm[at] < now.length) now[w.changeRealm[at]]++;
    }
    for (let r = 1; r < now.length; r++) tiles[r][c] = now[r];
  }
  for (let i = 0; i < w.changeTile.length; i++) {
    const h = hands.get(w.changeTile[i]);
    if (h) { h.years.push(w.changeYear[i]); h.realms.push(w.changeRealm[i]); }
  }
  const holder = (tile: number, year: number): number => {
    const h = hands.get(tile);
    if (!h) return 0;
    let lo = 0, hi = h.years.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (h.years[mid] <= year) lo = mid + 1; else hi = mid; }
    return lo > 0 ? h.realms[lo - 1] : 0;
  };
  const people = Array.from({ length: p.realms.length + 1 }, () => new Float64Array(censuses));
  for (const s of p.settlements) for (let c = 0; c < censuses; c++) {
    const n = s.people[c] ?? 0;
    if (n > 0 && townStands(s, c * every)) { const r = holder(s.tile, c * every); if (people[r]) people[r][c] += n; }
  }
  const story = { holder, people, tiles };
  told.set(p, story);
  return story;
}

/** A realm's settlements in a year, the largest first. */
export function townsOf(p: HexMapPayload, realm: number, year: number): HexMapSettlement[] {
  const story = worldStory(p), c = Math.floor(year / Math.max(1, p.censusEvery));
  return p.settlements.filter((s) => townStands(s, year) && story.holder(s.tile, year) === realm).sort((a, b) => (b.people[c] ?? 0) - (a.people[c] ?? 0));
}

/** Who sat on the throne in a year. */
export const rulerIn = (rulers: readonly HexMapRuler[], year: number): HexMapRuler | undefined => rulers.filter((r) => r.from <= year && (r.to === null || r.to >= year)).pop();

/** Whether a text has a name in it as words of its own. */
export function tells(text: string, name: string): boolean {
  for (let at = name ? text.indexOf(name) : -1; at >= 0; at = text.indexOf(name, at + 1)) {
    const letter = (c: string | undefined) => c !== undefined && /\p{L}/u.test(c);
    if (!letter(text[at - 1]) && !letter(text[at + name.length])) return true;
  }
  return false;
}

export const eventsOfRealm = (p: HexMapPayload, realm: number): HexMapEvent[] => p.events.filter((e) => e.realm === realm || e.other === realm);
export const eventsOfTown = (p: HexMapPayload, s: HexMapSettlement): HexMapEvent[] => p.events.filter((e) => e.tile === s.tile || tells(e.text, s.name));

/** What a realm left to be found: what names it, or someone who ruled it. */
export function findsOfRealm(p: HexMapPayload, realm: number): HexMapFind[] {
  const r = p.realms[realm - 1];
  if (!r) return [];
  const names = [r.name, ...r.rulers.map((x) => x.name)];
  return p.finds.filter((f) => names.some((n) => tells(f.text, n) || tells(f.name, n)));
}
