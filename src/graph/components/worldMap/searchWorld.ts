// [[A1]] visualGraphCalculator: Find on the World surface: everything on a map that has a name, by any part of it, accents
// and case ignored.
import type { HexMapPayload } from "../../chartValue";
import { oneOfEach, seatAt } from "./hexMapData";
import { wordsOf } from "./worldLevels";

export interface Named {
  kind: "settlement" | "realm" | "ruler" | "faith" | "founder" | "river" | "landmass" | "place" | "find" | "quest";
  name: string;
  /** What it is, as the list says it. */
  what: string;
  tile: number | null;
  /** The years it is there, null open. */
  from: number | null;
  to: number | null;
  /** Its place in the payload's own list; a ruler's is the realm's and a founder's the faith's. */
  at: number;
}

const APART: Record<string, string> = { ø: "o", æ: "ae", œ: "oe", ł: "l", ß: "ss", đ: "d", ð: "d", þ: "th", ı: "i" };
/** A name as it is searched: no accents, no case. */
export const plain = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[øæœłßđðþı]/g, (c) => APART[c] ?? c);

export function everyName(p: HexMapPayload): Named[] {
  const words = wordsOf(p), dated = p.years > 0 && !p.plan, out: Named[] = [];
  p.realms.forEach((r, i) => {
    const seat = seatAt(r, r.fallen ?? p.years) ?? r.seats[0]?.[1] ?? null;
    out.push({ kind: "realm", name: r.name, what: words.realm, tile: seat, from: dated ? r.founded : null, to: !dated || r.fallen === null ? null : r.fallen - 1, at: i });
    for (const x of r.rulers) out.push({ kind: "ruler", name: x.name, what: `Ruler of ${r.name}`, tile: seatAt(r, x.from) ?? seat, from: x.from, to: x.to, at: i });
  });
  p.settlements.forEach((s, i) => out.push({ kind: "settlement", name: s.name, what: s.harbor ? "Harbor" : "Settlement", tile: s.tile, from: s.founded, to: s.abandoned === null ? null : s.abandoned - 1, at: i }));
  p.faiths?.forEach((f, i) => {
    const to = f.faded === null ? null : f.faded - 1;
    out.push({ kind: "faith", name: f.name, what: "Faith", tile: f.tile, from: f.founded, to, at: i });
    if (f.founder) out.push({ kind: "founder", name: f.founder, what: `Founder of ${f.name}`, tile: f.tile, from: f.founded, to: f.founded, at: i });
  });
  if (!p.town && !p.plan) p.quests?.forEach((q, i) => out.push({ kind: "quest", name: q.name, what: "Quest", tile: q.tile < p.cols * p.rows ? q.tile : null, from: q.from, to: q.to === null ? null : q.to - 1, at: i }));
  p.places.forEach((x, i) => out.push({ kind: "place", name: x.name, what: p.town ? "Landmark" : "Your place", tile: x.tile, from: x.from, to: x.to, at: i }));
  // What is in a building may be a secret, and its rooms are named already.
  if (!p.plan) p.finds.forEach((x, i) => out.push({ kind: "find", name: x.name, what: x.kind, tile: x.tile, from: dated ? x.since : null, to: null, at: i }));
  p.rivers.forEach((r, i) => out.push({ kind: "river", name: r.name, what: "River", tile: r.path[Math.floor(r.path.length / 2)] ?? null, from: null, to: null, at: i }));
  oneOfEach(p.lands).forEach((l, i) => out.push({ kind: "landmass", name: l.name, what: "Landmass", tile: l.tile, from: null, to: null, at: i }));
  return out;
}

const RANK: Record<Named["kind"], number> = { realm: 0, faith: 1, settlement: 2, place: 3, ruler: 4, founder: 5, find: 6, quest: 7, river: 8, landmass: 9 };

/** The names with every word asked for in them: a name that starts with it first, then a word that does, then the rest,
 *  and what is there in the year before what isn't. */
export function searchNames<N extends Named>(names: readonly N[], query: string, year: number, most = 10): N[] {
  const q = plain(query).trim(), words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: { n: N; score: number }[] = [];
  for (const n of names) {
    const name = plain(n.name);
    if (!words.every((w) => name.includes(w))) continue;
    // Whoever types a ruler's name is as likely after the grave or the town that has it.
    const start = name === q ? 0 : name.startsWith(q) ? 1 : name.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(words[0])) ? 2 : 3;
    hits.push({ n, score: ((n.kind === "ruler" || n.kind === "founder") && start > 0 ? Math.max(start, 2) + 0.5 : start) * 100 + (yearFor(n, year) === year ? 0 : 20) + RANK[n.kind] });
  }
  return hits.sort((a, b) => a.score - b.score || a.n.name.localeCompare(b.n.name)).slice(0, most).map((h) => h.n);
}

/** The year nearest to this one that a thing is there. */
export const yearFor = (n: Pick<Named, "from" | "to">, year: number): number => (n.from !== null && year < n.from ? n.from : n.to !== null && year > n.to ? n.to : year);

/** Its years, in words; nothing for what was always there. */
export const yearsText = (n: Pick<Named, "from" | "to">): string => (n.from === null && n.to === null ? "" : n.to === null ? `From ${n.from}` : `${n.from ?? 0} to ${n.to}`);
