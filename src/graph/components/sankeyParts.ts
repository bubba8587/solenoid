// [[C100]] chartIsAValue; tree/specs/computation/chart-figures.md § Combined pieces: a Sankey's boxes and flows as drawn.
import { combineSmall, isCombined, smallShare, type Combined, type Part } from "./combineSmall";

export interface SankeyBox { name: string; piece?: Combined }
export interface SankeyFlowRow { source: number; target: number; value: number }

/** The boxes and flows to draw, the small ends combined. An end is a box with one flow and nothing past it: ends on the
 *  same box and the same side of it are one group, and those under 1% of all that flows are a piece of it, as a pie's
 *  slices are. A box in the middle of a path never combines, since each path through it would be lost. A piece's `rows`
 *  are flows by their place in the values, `endOf` naming each one's end. */
export function sankeyParts(sources: readonly string[], targets: readonly string[], values: readonly number[], text: (v: number) => string) {
  const flows = sources.flatMap((from, i) => {
    const to = targets[i] ?? "", v = values[i] ?? 0;
    return from && to && from !== to && v > 0 ? [{ i, from, to, v }] : [];
  });
  const count = (key: "from" | "to") => {
    const by = new Map<string, number>();
    for (const f of flows) by.set(f[key], (by.get(f[key]) ?? 0) + 1);
    return by;
  };
  const out = count("from"), into = count("to");
  // All that flows: what comes in at the start or goes out at the end, whichever is more where a table doesn't balance.
  const whole = Math.max(flows.reduce((s, f) => (into.has(f.from) ? s : s + f.v), 0), flows.reduce((s, f) => (out.has(f.to) ? s : s + f.v), 0));
  const isLast = (f: { from: string; to: string }) => into.get(f.to) === 1 && !out.has(f.to);
  const isFirst = (f: { from: string; to: string }) => out.get(f.from) === 1 && !into.has(f.from);
  const groups = new Map<string, { hub: string; last: boolean; parts: Part[] }>();
  for (const f of flows) {
    const last = isLast(f);
    // A flow alone between two boxes has no neighbor to combine with on either side.
    if (last === isFirst(f)) continue;
    const hub = last ? f.from : f.to, key = `${last ? ">" : "<"}${hub}`;
    const group = groups.get(key) ?? { hub, last, parts: [] };
    group.parts.push({ i: f.i, v: f.v });
    groups.set(key, group);
  }
  const nameOf = (i: number) => { const f = { from: sources[i], to: targets[i] }; return isLast(f) ? f.to : f.from; };
  const boxes: SankeyBox[] = [], rows: SankeyFlowRow[] = [], place = new Map<string, number>(), gone = new Set<number>();
  const at = (key: string, box: SankeyBox) => {
    let k = place.get(key);
    if (k === undefined) { k = boxes.length; place.set(key, k); boxes.push(box); }
    return k;
  };
  const pieces: { hub: string; last: boolean; key: string; piece: Combined }[] = [];
  for (const [key, { hub, last, parts }] of groups) {
    // The rest of the whole stands beside them as one part, so each share is of the whole; a rest too small to count is
    // left out, or it would combine with them.
    const rest = whole - parts.reduce((s, p) => s + p.v, 0);
    const { drawn } = combineSmall(!smallShare(rest / whole) ? [...parts, { i: sources.length, v: rest }] : parts, smallShare, text);
    for (const p of drawn) {
      // One small end alone keeps its own box: named, and never too thin to see, it has nothing to combine with.
      if (!isCombined(p) || p.rows.length < 2) continue;
      const piece = p;
      for (const row of piece.rows) gone.add(row.i);
      pieces.push({ hub, last, key: `${key} ${piece.i}`, piece });
    }
  }
  for (const f of flows) if (!gone.has(f.i)) rows.push({ source: at(`=${f.from}`, { name: f.from }), target: at(`=${f.to}`, { name: f.to }), value: f.v });
  for (const { hub, last, key, piece } of pieces) {
    const middle = at(`=${hub}`, { name: hub }), end = at(key, { name: piece.name, piece });
    rows.push(last ? { source: middle, target: end, value: piece.v } : { source: end, target: middle, value: piece.v });
  }
  return { boxes, rows, whole, combined: gone.size, nameOf };
}

/** The most boxes any column holds, laid out as recharts does: each as far along as its longest path, the last ones at the end. */
export function fullestColumn(boxes: number, rows: readonly SankeyFlowRow[]): number {
  const depth = Array<number>(boxes).fill(0), onward = new Set(rows.map((r) => r.source));
  for (let moved = true, pass = 0; moved && pass <= boxes; pass++) {
    moved = false;
    for (const r of rows) if (depth[r.target] <= depth[r.source]) { depth[r.target] = depth[r.source] + 1; moved = true; }
  }
  const end = Math.max(0, ...depth), held = new Map<number, number>();
  depth.forEach((d, k) => { const c = onward.has(k) ? d : end; held.set(c, (held.get(c) ?? 0) + 1); });
  return Math.max(0, ...held.values());
}
