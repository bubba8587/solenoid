// [[C100]] chartIsAValue: a map's rivers as lines that wander instead of stepping from hex to hex, each with a width by the
// water it carries. Pure.
import { LAKE, NONE, center, pastEdge, type HexWorld } from "./hexMapData";
import { ease, walk, type Pt } from "./polygons";
import { hash } from "./hexMapShapes";

export interface Stream { line: Pt[]; /** In hex widths, and what it carries, by point. */ wide: number[]; flow: number[] }

const known = new WeakMap<HexWorld, Stream[]>();

/** A river's true width from the water it carries, in meters. */
const meters = (flow: number): number => 3.4 * Math.sqrt(flow);

/** Every river from its spring, or from where it is the lesser of two, down to the sea, a lake or the river it joins. */
export function streamsOf(world: HexWorld): Stream[] {
  const before = known.get(world);
  if (before) return before;
  const { tiles, flow, down, biome } = world, wet = (t: number) => biome[t] <= LAKE;
  const feeder = new Uint32Array(tiles).fill(NONE), order: number[] = [];
  for (let t = 0; t < tiles; t++) {
    if (flow[t] === 0 || wet(t)) continue;
    order.push(t);
    const n = down[t];
    if (n < tiles && !wet(n) && (feeder[n] === NONE || flow[t] > flow[feeder[n]])) feeder[n] = t;
  }
  // A mouth is a river tile that runs into water, off the map, or into another river it isn't the most of.
  const mouths = order.filter((t) => { const n = down[t]; return n >= tiles || wet(n) || flow[n] === 0 || feeder[n] !== t; }).sort((a, b) => flow[b] - flow[a] || a - b);
  const placed = new Map<number, Pt>(), out: Stream[] = [];
  for (const mouth of mouths) {
    const path: number[] = [];
    for (let t = mouth; t !== NONE && path.length < tiles; t = feeder[t]) path.push(t);
    path.reverse();
    const line: Pt[] = path.map((t) => { const [x, y] = center(world, t); return [x + (hash(t, 6) - 0.5) * 0.5, y + (hash(t, 7) - 0.5) * 0.5]; });
    const carried = path.map((t) => flow[t]), next = down[mouth];
    // On into the water it ends in, or to where the river it joins really runs.
    const end = next < tiles ? placed.get(next) ?? (center(world, next) as Pt) : undefined;
    if (end) { line.push(end); carried.push(flow[mouth]); }
    // One that comes from off the map, or leaves it, runs over the edge.
    const from = pastEdge(world, path[0]), to = next < tiles ? null : pastEdge(world, mouth);
    if (from && path.length > 1) { line.unshift(from); carried.unshift(carried[0]); }
    if (to) { line.push(to); carried.push(flow[mouth]); }
    const eased = ease(line, 5);
    path.forEach((t, i) => placed.set(t, eased[i + (from && path.length > 1 ? 1 : 0)]));
    if (eased.length < 2) continue;
    // Finer, for the curve; the width goes over from point to point.
    const fine = ease(walk(eased, 0.34), 2);
    let most = 0;
    const swell = carried.map((f) => (most = Math.max(most, f)));
    const along = (list: readonly number[]) => fine.map((_, i) => { const at = (i / Math.max(1, fine.length - 1)) * (list.length - 1), j = Math.min(list.length - 2, Math.floor(at)); return list[j] + (list[j + 1] - list[j]) * (at - j); });
    out.push({ line: fine, wide: along(swell.map((f) => Math.min(1.15, meters(f) / (world.tileKm * 1000)))), flow: along(swell) });
  }
  known.set(world, out);
  return out;
}

/** A line of one width after another as a few paths, one a width: a canvas strokes a path at a single one. */
export function byWidth(streams: readonly Stream[], width: (s: Stream, i: number) => number, sees: (a: Pt, b: Pt) => boolean): Map<number, Path2D> {
  const out = new Map<number, Path2D>();
  for (const s of streams) {
    let at = -1, last = -1;
    for (let i = 1; i < s.line.length; i++) {
      const w = width(s, i);
      if (w <= 0 || !sees(s.line[i - 1], s.line[i])) { at = -1; continue; }
      // Steps of a twelfth, no wider than an eye lets pass.
      const step = Math.round(Math.log2(w) * 12);
      let p = out.get(step);
      if (!p) out.set(step, (p = new Path2D()));
      if (step !== at || last !== i - 1) p.moveTo(s.line[i - 1][0], s.line[i - 1][1]);
      p.lineTo(s.line[i][0], s.line[i][1]);
      at = step; last = i;
    }
  }
  return new Map([...out].map(([step, p]) => [2 ** (step / 12), p]));
}
