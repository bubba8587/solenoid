// [[C100]] chartIsAValue; tree/specs/computation/chart-figures.md § Combined pieces: the pieces of a whole too small to see, as one.

export interface Part { i: number; v: number }
/** Several of a whole's pieces drawn as one: `rows` in their own order, `i` below zero. */
export interface Combined extends Part { name: string; rows: Part[] }
export const isCombined = (p: Part): p is Combined => p.i < 0;

/** The most of a whole one combined piece holds before it splits, and what each piece of the split then holds. */
const HALF = 0.5, SPLIT = 0.125;

/** `parts` with the ones `small` by their share of the whole combined, last. One alone stays as it is, since combining it
 *  would only hide its name. Past half the whole they are split by rank into eighths, so that opening one always shows
 *  fewer than were there. */
export function combineSmall(parts: readonly Part[], small: (share: number) => boolean): { drawn: Part[]; combined: number } {
  const total = parts.reduce((sum, p) => sum + p.v, 0);
  if (!(total > 0)) return { drawn: [...parts], combined: 0 };
  const tiny = parts.filter((p) => small(p.v / total));
  if (tiny.length < 2) return { drawn: [...parts], combined: 0 };
  const kept = parts.filter((p) => !small(p.v / total));
  const sum = (rows: readonly Part[]) => rows.reduce((s, p) => s + p.v, 0);
  const make = (rows: Part[], k: number, name: string): Combined => ({ i: -1 - k, v: sum(rows), name, rows: rows.sort((a, b) => a.i - b.i) });
  if (sum(tiny) <= total * HALF) return { drawn: [...kept, make(tiny, 0, `${tiny.length} smaller`)], combined: tiny.length };
  const ranked = [...tiny].sort((a, b) => b.v - a.v || a.i - b.i);
  const groups: Part[][] = [[]];
  let held = 0;
  for (const p of ranked) {
    if (held >= total * SPLIT && groups[groups.length - 1].length > 1) { groups.push([]); held = 0; }
    groups[groups.length - 1].push(p);
    held += p.v;
  }
  const last = groups[groups.length - 1];
  if (groups.length > 1 && last.length < 2) groups[groups.length - 2].push(...groups.pop()!);
  let rank = kept.length;
  const drawn: Part[] = [...kept];
  groups.forEach((rows, k) => {
    const from = rank + 1;
    rank += rows.length;
    drawn.push(make(rows, k, `Ranked ${from} to ${rank}`));
  });
  return { drawn, combined: tiny.length };
}
