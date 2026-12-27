// [[A1]] visualGraphCalculator, [[B1]] obsidianBet: what a world's history says of its religions: which one a tile, a town or a
// realm keeps in a year, where each is held, what broke from what, and which events tell of it. Pure.
import type { HexMapEvent, HexMapFaith, HexMapPayload } from "../../chartValue";
import { Territory, hexWorld, stands, townStands, type HexWorld } from "./hexMapData";
import { tells } from "./worldStory";

export const faithStands = (f: Pick<HexMapFaith, "founded" | "faded">, year: number): boolean => f.founded <= year && (f.faded === null || year < f.faded);

const kept = new WeakMap<HexWorld, { realms: Territory; faiths: Territory }>();
/** Who holds and what is believed on every tile at the end of a year; the lists are the next asker's too, so read at once. */
function lists(p: HexMapPayload, year: number): { owner: Uint16Array; belief: Uint16Array } | null {
  const world = hexWorld(p);
  if (!world.belief) return null;
  let at = kept.get(world);
  if (!at) kept.set(world, (at = { realms: new Territory(world), faiths: new Territory(world.belief) }));
  at.realms.seek(year);
  at.faiths.seek(year);
  return { owner: at.realms.owner, belief: at.faiths.owner };
}

/** The faith kept on a tile in a year, by its place counted from 1; 0 for none. */
export const faithAt = (p: HexMapPayload, tile: number, year: number): number => lists(p, year)?.belief[tile] ?? 0;

export interface Share { faith: number; /** Of the realm's tiles, 0 to 1. */ share: number }
/** Each realm's faiths in a year, the most kept first, by the realm's place counted from 1. */
export function realmFaiths(p: HexMapPayload, year: number): Share[][] {
  const at = lists(p, year), out: Share[][] = Array.from({ length: p.realms.length + 1 }, () => []);
  if (!at) return out;
  const faiths = p.faiths?.length ?? 0, count = new Uint32Array((p.realms.length + 1) * (faiths + 1)), all = new Uint32Array(p.realms.length + 1);
  for (let t = 0; t < at.owner.length; t++) { const r = at.owner[t]; if (r === 0 || r >= all.length) continue; all[r]++; count[r * (faiths + 1) + at.belief[t]]++; }
  for (let r = 1; r < all.length; r++) {
    for (let f = 1; f <= faiths; f++) { const n = count[r * (faiths + 1) + f]; if (n > 0) out[r].push({ faith: f, share: n / all[r] }); }
    out[r].sort((a, b) => b.share - a.share);
  }
  return out;
}

export interface FaithStory {
  /** By their places counted from 1: the realms where more of the land keeps it than any other, the greatest share first. */
  realms: { realm: number; share: number }[];
  /** Places in the payload's list, the largest first. */
  towns: number[];
}
/** Where a faith is held in a year. */
export function heldBy(p: HexMapPayload, faith: number, year: number): FaithStory {
  const realms = realmFaiths(p, year).flatMap((shares, realm) => (shares[0]?.faith === faith && stands(p.realms[realm - 1], year) ? [{ realm, share: shares[0].share }] : [])).sort((a, b) => b.share - a.share);
  const at = lists(p, year), census = Math.floor(year / Math.max(1, p.censusEvery)), people = (i: number) => p.settlements[i].people[census] ?? 0;
  const towns = at ? p.settlements.flatMap((s, i) => (townStands(s, year) && at.belief[s.tile] === faith ? [i] : [])).sort((a, b) => people(b) - people(a)) : [];
  return { realms, towns };
}

/** What broke from a faith, by place counted from 1, the oldest first. */
export const branches = (faiths: readonly HexMapFaith[], faith: number): number[] =>
  faiths.flatMap((f, i) => (f.parent === faith ? [i + 1] : [])).sort((a, b) => faiths[a - 1].founded - faiths[b - 1].founded);

/** The first faith a line of schisms goes back to. */
export function rootOf(faiths: readonly HexMapFaith[], faith: number): number {
  const seen = new Set<number>();
  let at = faith;
  while (!seen.has(at) && (faiths[at - 1]?.parent ?? 0) > 0) { seen.add(at); at = faiths[at - 1].parent; }
  return at;
}

export function eventsOfFaith(p: HexMapPayload, faith: number): HexMapEvent[] {
  const f = p.faiths?.[faith - 1];
  return f ? p.events.filter((e) => tells(e.text, f.name) || (e.year === f.founded && tells(e.text, f.founder))) : [];
}
