// [[C100]] chartIsAValue; tree/specs/computation/chart-figures.md § Combined pieces: the pieces of a whole too small to see, as one.

export interface Part { i: number; v: number }
/** Several of a whole's pieces drawn as one: `rows` in their own order, `i` below zero. */
export interface Combined extends Part { name: string; rows: Part[] }
export const isCombined = (p: Part): p is Combined => p.i < 0;
/** What a piece goes by: a combined one of a single part by that part's name. */
export const pieceName = (p: Part, nameOf: (i: number) => string): string =>
  !isCombined(p) ? nameOf(p.i) : p.rows.length === 1 ? nameOf(p.rows[0].i) : p.name;

/** A part under this share of the whole is small: a waffle's one square. Never by its pixels, so a card and its popup
 *  combine the same parts. */
const SMALL = 0.01;
export const smallShare = (share: number): boolean => share < SMALL;

/** The most of a whole one combined piece holds before it splits, and what each piece of the split then holds. */
const HALF = 0.5, SPLIT = 0.125;

/** `parts` with the ones `small` by their share of the whole combined, last. One alone is a piece of its own kind,
 *  since it is as hard to see, and goes by its own name (`pieceName`). Past half the whole they are split by size into about eighths, each piece named by its values as
 *  `text` writes them and its count, so that opening one always shows fewer than were there. */
export function combineSmall(parts: readonly Part[], small: (share: number) => boolean, text: (v: number) => string): { drawn: Part[]; combined: number } {
  const total = parts.reduce((sum, p) => sum + p.v, 0);
  if (!(total > 0)) return { drawn: [...parts], combined: 0 };
  const tiny = parts.filter((p) => small(p.v / total));
  if (tiny.length === 0) return { drawn: [...parts], combined: 0 };
  const kept = parts.filter((p) => !small(p.v / total));
  const sum = (rows: readonly Part[]) => rows.reduce((s, p) => s + p.v, 0);
  const make = (rows: Part[], k: number, name: string): Combined => ({ i: -1 - k, v: sum(rows), name, rows: rows.sort((a, b) => a.i - b.i) });
  // "13 to 15 (35)": the values in it, the largest first in `rows`, and how many.
  const named = (rows: readonly Part[]) => {
    const low = text(rows[rows.length - 1].v), high = text(rows[0].v);
    return `${low === high ? high : `${low} to ${high}`} (${rows.length})`;
  };
  if (sum(tiny) <= total * HALF) return { drawn: [...kept, make(tiny, 0, named([...tiny].sort((a, b) => b.v - a.v)))], combined: tiny.length };
  const ranked = [...tiny].sort((a, b) => b.v - a.v || a.i - b.i);
  const groups: Part[][] = [[]];
  const runs = new Map<string, number>();
  for (const p of ranked) runs.set(text(p.v), (runs.get(text(p.v)) ?? 0) + p.v);
  let held = 0;
  for (const p of ranked) {
    const group = groups[groups.length - 1];
    // Equal values stay in one piece, since the names are the values, unless they alone are past half the whole.
    const cut = held >= total * SPLIT && group.length > 1 && (text(p.v) !== text(group[group.length - 1].v) || runs.get(text(p.v))! > total * HALF);
    if (cut) { groups.push([]); held = 0; }
    groups[groups.length - 1].push(p);
    held += p.v;
  }
  if (groups.length > 1 && groups[groups.length - 1].length < 2) groups[groups.length - 2].push(...groups.pop()!);
  const names = groups.map(named);
  const drawn: Part[] = [...kept];
  groups.forEach((rows, k) => {
    // Values too alike to tell the pieces apart are numbered.
    const alike = names.filter((n) => n === names[k]).length > 1;
    drawn.push(make(rows, k, alike ? `${names[k]} #${names.slice(0, k + 1).filter((n) => n === names[k]).length}` : names[k]));
  });
  return { drawn, combined: tiny.length };
}

/** What each of `drawn` is drawn as: its value, but a combined piece under `least` of the whole takes `least`, so it can
 *  be seen and pressed. The other pieces share what is left in their true proportions. */
export function drawnSizes(drawn: readonly Part[], least: number): number[] {
  const total = drawn.reduce((sum, p) => sum + p.v, 0);
  const thin = drawn.map((p) => isCombined(p) && p.v < least * total);
  const count = thin.filter(Boolean).length;
  if (count === 0) return drawn.map((p) => p.v);
  // A figure too small for its least sizes gives them half of it.
  least = Math.min(least, 0.5 / count);
  const rest = drawn.reduce((sum, p, k) => (thin[k] ? sum : sum + p.v), 0);
  // The others keep their values; the thin ones are sized so that each is `least` of the new whole.
  return drawn.map((p, k) => (thin[k] ? (least * rest) / (1 - count * least) : p.v));
}

/** A treemap's lone combined piece as a strip on the largest box's edge, `px` thick or more: which piece hosts it, and
 *  the strip's size beside the others' values; null when it is big enough for a box of its own, or no box can host it.
 *  The host is laid out with the strip's size on top of its own, so every box keeps its true proportion to the rest. */
export function edgeStrip(drawn: readonly Part[], width: number, height: number, px: number): { strip: Combined; host: Part; size: number } | null {
  const lone = drawn.filter(isCombined), boxes = drawn.filter((p) => !isCombined(p));
  if (lone.length !== 1 || boxes.length === 0) return null;
  const strip = lone[0], area = width * height, sum = boxes.reduce((s, p) => s + p.v, 0);
  const own = (strip.v / (sum + strip.v)) * area;
  // A box of its own is never longer than the figure, so with this much area it is never thinner than `px`.
  if (own >= px * Math.max(width, height)) return null;
  const host = boxes.reduce((big, p) => (p.v > big.v ? p : big));
  // A box's short side is at most the root of its area, so a strip of `px` times that root is `px` thick or more there.
  let need = own;
  for (let k = 0; k < 20; k++) need = Math.min(area / 2, Math.max(own, px * Math.sqrt(((area - need) * host.v) / sum + need)));
  return { strip, host, size: (need * sum) / (area - need) };
}

/** Every part of `drawn`, the largest first, with the piece it is drawn in: what a list of the whole names and colors. */
export function partsBySize(drawn: readonly Part[]): { i: number; v: number; piece: Part }[] {
  return drawn.flatMap((piece) => (isCombined(piece) ? piece.rows : [piece]).map(({ i, v }) => ({ i, v, piece })))
    .sort((a, b) => b.v - a.v || a.i - b.i);
}
