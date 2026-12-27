// [[C100]] chartIsAValue: a town laid out as streets, blocks, lots and houses from what its map says: where its roads, its
// river, its shore and its walls run, which tiles were ever built on and since when, and what stood there. The same map
// always gives the same town, and a house keeps its place through the years: it stands while its tile is built on. Pure.
import type { HexMapPayload } from "../../chartValue";
import { LAKE, ROW, center, hexWorld, neighbor, pastEdge, tileAt, type HexWorld } from "./hexMapData";
import { contour, hash } from "./hexMapShapes";
import { Lines, area, cells, contains, crossing, dist, ease, fromSegment, inset, lerp, lie, meets, middle, parts, simplify, slice, walk, type Cell, type Pt } from "./polygons";
import { streamsOf, type Stream } from "./waterways";

/** A lot, its house if it has one, and the tile whose people live there. */
export interface Lot {
  ground: Pt[];
  house: Pt[] | null;
  /** Built on at the back of it, square to it as well. */
  wing: Pt[] | null;
  tile: number;
  /** Trodden earth between houses, a garden, or a yard. */
  kind: "street" | "garden" | "yard";
  tone: number;
  /** The landmarks whose ground this is while they stand. */
  under: number[];
}
export interface Parcel { shape: Pt[]; angle: number; crop: number; tiles: number[] }
/** A street or a road, each point there from its own year on. */
export interface Street {
  line: Pt[];
  from: number[];
  to: number | null;
  half: number;
  name: string | null;
  /** One the map says nothing of, out over the country. */
  path: boolean;
}
export interface Gate { at: Pt; angle: number }
export interface TownWall { built: number; /** The year a wider one took its place. */ until: number | null; runs: Pt[][]; towers: Pt[]; gates: Gate[] }
export type LandmarkKind = "market" | "green" | "temple" | "church" | "palace" | "quays" | "grain" | "academy" | "gate" | "pits";
export interface Landmark {
  /** Its place in the payload's `places`. */
  place: number;
  kind: LandmarkKind;
  at: Pt;
  angle: number;
  /** Half its length and half its breadth. */
  size: readonly [number, number];
  ground: Pt[];
  from: number;
  to: number | null;
}
export interface Bridge { at: Pt; angle: number; long: number; half: number; from: number }
export interface Trees { x: Float32Array; y: Float32Array; r: Float32Array; tile: Uint32Array; /** The field a tree stands on while it isn't plowed, or -1. */ parcel: Int32Array; fir: Uint8Array; count: number }

export interface TownPlan {
  /** False while only its streets, walls and great buildings are laid out: no lots, fields or trees yet. */
  whole: boolean;
  village: boolean;
  lots: Lot[];
  /** The nearest to the town first, as they are cleared. */
  parcels: Parcel[];
  streets: Street[];
  walls: TownWall[];
  landmarks: Landmark[];
  bridges: Bridge[];
  trees: Trees;
  streams: Stream[];
  /** The land's edge in closed loops, to fill, and the shore itself where it is on the map, to draw. */
  shore: Pt[][];
  coasts: Pt[][];
  /** What was ever built on, for a first look to take in. */
  extent: { x0: number; y0: number; x1: number; y1: number };
  lotsAt: Map<number, number[]>;
  parcelsAt: Map<number, number[]>;
  treesAt: Map<number, number[]>;
}

/** Fewer tiles of houses than this and a town is a village: houses along its lanes, and no blocks. */
const VILLAGE = 43;
/** Marks on an edge: a street the block was cut by, and a fence between two lots. */
const STREET = -2, FENCE = -3;
const SIDES = [0, 1, 2, 3, 4, 5];

interface Work { says: string; plan: TownPlan; left: Generator<TownPlan, void> | null }
const known = new WeakMap<HexMapPayload, Work>();
const byWorld = new WeakMap<HexWorld, Work>();

/** A town's map is laid out once: a year or a layer moved is the same town. */
function workOn(p: HexMapPayload): Work {
  const before = known.get(p);
  if (before) return before;
  const world = hexWorld(p), says = JSON.stringify([p.town, p.roads, p.places]);
  let work = byWorld.get(world);
  if (work?.says !== says) { const left = lay(p, world); work = { says, plan: left.next().value as TownPlan, left }; }
  byWorld.set(world, work);
  known.set(p, work);
  return work;
}

/** The plan as far as it is laid out: its streets, water, walls and great buildings at the least. */
export const townSoFar = (p: HexMapPayload): TownPlan => workOn(p).plan;

/** Lays out more of a town for about so many milliseconds; true once it is whole. */
export function townMore(p: HexMapPayload, ms: number): boolean {
  const work = workOn(p), until = performance.now() + ms;
  while (work.left && performance.now() < until) if (work.left.next().done) work.left = null;
  return !work.left;
}

/** The whole plan of a town's map. */
export function townPlan(p: HexMapPayload): TownPlan {
  townMore(p, Infinity);
  return workOn(p).plan;
}

/** Throws that come out the same for the same seed. */
function dice(seed: number) {
  let n = 0;
  const next = () => hash(seed, 1000 + n++);
  return { next, of: (lo: number, hi: number) => lo + next() * (hi - lo), one: (share: number) => next() < share };
}
type Dice = ReturnType<typeof dice>;

/** Slow hills between 0 and 1, `wide` hexes from one to the next. */
function hills([x, y]: Pt, wide: number, salt: number): number {
  const u = x / wide, v = y / wide, c = Math.floor(u), r = Math.floor(v), s = (t: number) => t * t * (3 - 2 * t);
  const at = (a: number, b: number) => hash((b + 700) * 2048 + a + 700, salt), fx = s(u - c), fy = s(v - r);
  return (at(c, r) * (1 - fx) + at(c + 1, r) * fx) * (1 - fy) + (at(c, r + 1) * (1 - fx) + at(c + 1, r + 1) * fx) * fy;
}

const box = (at: Pt, angle: number, u: number, v: number): Pt[] => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return ([[-u, -v], [u, -v], [u, v], [-u, v]] as const).map(([a, b]) => [at[0] + a * c - b * s, at[1] + a * s + b * c]);
};

/** Lays a town out: its bones first, then the rest a little at a time. */
function* lay(p: HexMapPayload, world: HexWorld): Generator<TownPlan, void> {
  const { cols, tiles, biome } = world, wet = (t: number) => t < 0 || biome[t] <= LAKE;
  const at = (t: number): Pt => center(world, t);
  // What was ever built on, and first when.
  const first = new Map<number, number>();
  let now = 0, peak = 0;
  world.changeTile.forEach((t, i) => {
    const up = world.changeRealm[i] > 0;
    if (up && !first.has(t)) first.set(t, world.changeYear[i]);
    now += Number(up) - Number(world.changeFrom[i] > 0);
    peak = Math.max(peak, now);
  });
  const village = peak < VILLAGE, [oldest] = first.keys();
  const heart = p.places.find((x) => x.name === "Market Square")?.tile ?? oldest ?? Math.floor(tiles / 2);
  const founded = first.get(oldest) ?? 0;
  // How far in from the edge of the town a tile is.
  const depth = new Map<number, number>();
  let rim = [...first.keys()].filter((t) => SIDES.some((s) => { const n = neighbor(world, t, s); return n >= 0 && !wet(n) && !first.has(n); }));
  for (const t of rim) depth.set(t, 1);
  for (let d = 2; rim.length > 0; d++) {
    const next: number[] = [];
    for (const t of rim) for (const s of SIDES) { const n = neighbor(world, t, s); if (n >= 0 && first.has(n) && !depth.has(n)) { depth.set(n, d); next.push(n); } }
    rim = next;
  }

  const streams = streamsOf(world), shore = contour(world, (t) => !wet(t), 4);
  const onMap = (q: Pt) => q[0] > 0.05 && q[1] > -0.2 && q[0] < cols - 0.42 && q[1] < (world.rows - 1) * ROW + 0.2;
  const water = new Lines(2), coast = new Lines(2), roads = new Lines(2), stone = new Lines(2);
  streams.forEach((s) => water.add(s.line, (i) => Math.max(0.05, s.wide[i] / 2) + 0.06));
  const coasts = shore.flatMap((loop) => cutWhere([...loop, loop[0]], onMap));
  coasts.forEach((c) => coast.add(c, 0.04));
  const dry = (q: Pt, spare = 0) => water.room(q) > spare && coast.room(q) > spare && !wet(tileAt(world, q[0], q[1]));

  const streets = streetsOf(p, world, { heart, first, village, founded, streams, wet });
  const pave = (s: Street) => roads.add(s.line, s.half);
  streets.forEach(pave);
  const walls = wallsOf(p, world, streets, water, coast);
  walls.forEach((w) => w.runs.forEach((r) => stone.add(r, 0.1)));

  const clear = (q: readonly Pt[], spare = 0) => [...q, middle(q), ...q.map((a, i) => lerp(a, q[(i + 1) % q.length], 0.5))].every((a) => dry(a, spare) && roads.room(a) > spare && stone.room(a) > spare);
  const landmarks = landmarksOf(p, world, { first, village, roads, clear, walls, coasts, dry });
  const grounds = landmarks.map((l, i) => ({ l, i })).filter(({ l }) => l.ground.length > 0);

  const at0 = extentOf(first.keys(), at), none = new Map<number, number[]>();
  const plan: TownPlan = {
    whole: false, village, lots: [], parcels: [], streets, walls, landmarks, bridges: bridgesOf(streets, streams), streams, shore, coasts, extent: at0, lotsAt: none, parcelsAt: none, treesAt: none,
    trees: { x: new Float32Array(), y: new Float32Array(), r: new Float32Array(), tile: new Uint32Array(), parcel: new Int32Array(), fir: new Uint8Array(), count: 0 },
  };
  yield plan;

  // The ground cut up by the streets, the water and the walls: points in pairs across each, so an edge runs along it.
  const seeds: Pt[] = [], faces: { line: number; half: number }[] = [];
  const every = village ? 3.4 : 2.7, off = every * 0.42;
  const all = new Lines(1.5), guides: { line: Pt[]; half(i: number): number }[] = [];
  const guide = (line: Pt[], half: (i: number) => number) => { if (line.length > 1) { all.add(line, 0, guides.length); guides.push({ line, half }); } };
  for (const s of streets) guide(s.line, () => s.half + 0.02);
  for (const w of walls) for (const r of w.runs) guide(walk(r, 0.4), () => 0.15);
  for (const s of streams) if (s.line.length > 12) guide(s.line, (i) => Math.max(0.05, s.wide[i] / 2) + 0.12);
  for (const c of coasts) guide(c, () => 0.2);
  const sown = new Map<string, Pt[]>(), cell = every * 0.5;
  const crowded = (q: Pt, least: number) => {
    const c = Math.floor(q[0] / cell), r = Math.floor(q[1] / cell);
    for (let y = r - 2; y <= r + 2; y++) for (let x = c - 2; x <= c + 2; x++) for (const o of sown.get(`${x},${y}`) ?? []) if (dist(o, q) < least) return true;
    return false;
  };
  const sow = (q: Pt, line: number, half: number) => {
    const k = `${Math.floor(q[0] / cell)},${Math.floor(q[1] / cell)}`, l = sown.get(k);
    if (l) l.push(q); else sown.set(k, [q]);
    seeds.push(q);
    faces.push({ line, half });
  };
  // Only as far out as there are fields.
  const spread = village ? 13 : 7, x0 = at0.x0 - spread, x1 = at0.x1 + spread, y0 = at0.y0 - spread, y1 = at0.y1 + spread;
  guides.forEach(({ line, half }, id) => {
    const posts = walk(line, every * 0.85);
    posts.forEach((q, i) => {
      const a = posts[Math.max(0, i - 1)], b = posts[Math.min(posts.length - 1, i + 1)], len = dist(a, b);
      if (len < 1e-6 || q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1) return;
      const nx = ((b[1] - a[1]) / len) * off, ny = ((a[0] - b[0]) / len) * off, h = half(Math.round((i / Math.max(1, posts.length - 1)) * (line.length - 1)));
      const two: Pt[] = [[q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny]];
      if (two.every((o) => all.room(o, id) > off * 0.55 && !crowded(o, off * 0.95))) for (const o of two) sow(o, id, h);
    });
  });
  const throws = Math.round((((x1 - x0) * (y1 - y0)) / every ** 2) * 14), d = dice(heart * 7 + 3);
  for (let i = 0; i < throws; i++) {
    const q: Pt = [d.of(x0, x1), d.of(y0, y1)];
    // Wider apart where there will only be fields.
    if (!crowded(q, every * (village || first.has(tileAt(world, q[0], q[1])) ? 0.86 : 1.25)) && all.room(q) > every * 0.25) sow(q, -1 - i, 0);
  }
  yield plan;
  const patches = cells(seeds, every * 1.8), lane = village ? 0.05 : 0.07;
  const across = (i: number) => (side: number) => (side >= 0 && faces[side].line === faces[i].line ? faces[i].half : lane);

  yield plan;

  const lots: Lot[] = [], big = peak > 900 ? 1.35 : 1, last = walls[walls.length - 1];
  const within = new Set(p.town?.walls[p.town.walls.length - 1]?.tiles);
  /** How closely built a place is, from scattered to wall to wall. */
  const closeness = (q: Pt, tile: number): number => {
    const deep = depth.get(tile) ?? 0;
    if (last && within.has(tile)) return 1;
    return last ? Math.min(0.6, 0.3 + 0.08 * deep) : Math.min(0.95, 0.45 + 0.14 * deep - 0.1 * hills(q, 3, 41));
  };
  const lotOn = (lot: Cell, d: Dice): void => {
    const mid = middle(lot.at), tile = tileAt(world, mid[0], mid[1]);
    if (!first.has(tile) || area(lot.at) < 0.008 || !dry(mid, 0.03) || roads.room(mid) < 0.03 || stone.room(mid) < 0.03) return;
    const under = grounds.filter(({ l }) => dist(l.at, mid) < l.size[0] + l.size[1] + 0.6 && meets(l.ground, lot.at)).map(({ i }) => i);
    if (under.some((i) => landmarks[i].kind === "market")) return;
    const tight = closeness(mid, tile), tone = d.next();
    const [front] = lot.side.map((s, i) => ({ i, len: s === FENCE ? 0 : dist(lot.at[i], lot.at[(i + 1) % lot.at.length]) })).sort((a, b) => b.len - a.len);
    // Behind the street houses of a crowded block stand others, square to nothing but themselves.
    const home = front.len > 0 ? (d.one(0.42 + tight * 0.58) ? facing(lot, front.i, tight, d) : null) : tight > 0.9 && d.one(0.6) ? standing(lot) : null;
    const house = home && clear(home.house) ? home.house : null, wing = house && home?.wing && clear(home.wing) ? home.wing : null;
    lots.push({ ground: lot.at, house, wing, tile, kind: tight <= 0.85 ? "garden" : house ? "street" : "yard", tone, under });
  };
  if (village) villageLots({ world, heart, first, streets, roads, clear, grounds, lots, pave });
  else for (const [i, patch] of patches.entries()) {
    if (i % 12 === 0) yield plan;
    const inner = patch && inset(patch, across(i));
    if (!inner) continue;
    const d = dice(i * 31 + 5);
    for (const block of parts(inner, () => d.of(0.75, 1.35), () => d.of(0.4, 0.6), () => d.of(-0.05, 0.05), 0.1, STREET, undefined, 0.42)) {
      const mid = middle(block.at);
      if (![mid, ...block.at].some((q) => first.has(tileAt(world, q[0], q[1])))) continue;
      const size = (closeness(mid, tileAt(world, mid[0], mid[1])) > 0.85 ? 0.05 : 0.085) * big;
      for (const lot of parts(block, () => size * d.of(0.65, 1.6), () => d.of(0.4, 0.6), () => d.of(-0.03, 0.03), 0, FENCE, alongLongest(block.at), 0.13)) lotOn(lot, d);
    }
  }
  const lotsAt = byTile(lots, (l) => [l.tile]);

  // Ground the town has on most sides of it, its river's banks and its gaps, is no farmer's.
  const enclosed = new Set(first.keys());
  for (let turn = 0; turn < 3; turn++) for (const t of [...enclosed]) for (const s of SIDES) { const n = neighbor(world, t, s); if (n >= 0 && !enclosed.has(n) && SIDES.filter((o) => enclosed.has(neighbor(world, n, o))).length >= 4) enclosed.add(n); }

  // Fields, where the ground takes a plow and nothing stands in the way.
  const parcels: Parcel[] = [];
  const lived = (shape: readonly Pt[], over: readonly number[]) => over.some((t) => [t, ...SIDES.map((s) => neighbor(world, t, s))].some((n) => (lotsAt.get(n) ?? []).some((i) => meets(lots[i].ground, shape))));
  for (const [i, patch] of patches.entries()) {
    if (i % 12 === 0) yield plan;
    const inner = patch && inset(patch, (side) => across(i)(side) + 0.07);
    if (!inner || area(inner.at) < 0.8) continue;
    const d = dice(i * 17 + 9), crop = Math.floor(d.next() * 5);
    for (const strip of parts(inner, () => d.of(2, village ? 5 : 4), () => d.of(0.35, 0.65), () => d.of(-0.08, 0.08), 0.12, FENCE)) {
      const mid = middle(strip.at), shape = [1, 0.86, 0.72].map((k) => strip.at.map((q) => lerp(mid, q, k))).find((s) => clear(s, 0.03) && [0.8, 0.55, 0.3].every((k) => clear(s.map((q) => lerp(mid, q, k)))) && clear(walk([...s, s[0]], 0.25), 0.03));
      // The farthest out by turns nearer and farther, so the plowed land ends raggedly.
      const outside = Math.max(at0.x0 - mid[0], mid[0] - at0.x1, at0.y0 - mid[1], mid[1] - at0.y1);
      if (outside > spread * (0.35 + 0.6 * hills(mid, 5, 42))) continue;
      if (!shape || area(shape) < 0.5 || grounds.some(({ l }) => meets(l.ground, shape))) continue;
      const over = tilesUnder(world, shape);
      if (over.some((t) => wet(t) || UNPLOWED.has(biome[t]) || (enclosed.has(t) && !first.has(t))) || (village && lived(shape, over))) continue;
      parcels.push({ shape, angle: lie(shape).angle, crop: d.one(0.5) ? crop : Math.floor(d.next() * 5), tiles: over });
    }
  }
  const from = at(heart), far = new Map(parcels.map((q) => [q, dist(middle(q.shape), from) * (0.8 + 0.4 * hash(q.tiles[0], 77))]));
  parcels.sort((a, b) => far.get(a)! - far.get(b)!);
  const parcelsAt = byTile(parcels, (q) => q.tiles);

  const trees = yield* treesOf(world, { village, first, lots, lotsAt, grounds: grounds.map(({ l }) => l.ground), parcels, parcelsAt, dry, roads, stone }, plan);
  // All at once, for whoever draws it between two steps.
  Object.assign(plan, { whole: true, lots, lotsAt, parcels, parcelsAt, trees, treesAt: byTile(Array.from(trees.tile), (t) => [t]), bridges: bridgesOf(streets, streams) } satisfies Partial<TownPlan>);
}

/** Ice, wetland and mountain, by biome number. */
const UNPLOWED: ReadonlySet<number> = new Set([3, 13, 14]);

function byTile<T>(list: readonly T[], of: (x: T) => readonly number[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  list.forEach((x, i) => { for (const t of of(x)) { const l = out.get(t); if (l) l.push(i); else out.set(t, [i]); } });
  return out;
}

function extentOf(tiles: Iterable<number>, at: (t: number) => Pt): TownPlan["extent"] {
  const e = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const t of tiles) { const [x, y] = at(t); e.x0 = Math.min(e.x0, x); e.y0 = Math.min(e.y0, y); e.x1 = Math.max(e.x1, x); e.y1 = Math.max(e.y1, y); }
  return e.x1 >= e.x0 ? e : { x0: 0, y0: 0, x1: 1, y1: 1 };
}

/** The tiles a shape lies on. */
export function tilesUnder(world: HexWorld, shape: readonly Pt[]): number[] {
  const out = new Set<number>(), xs = shape.map((q) => q[0]), ys = shape.map((q) => q[1]), x1 = Math.max(...xs), y1 = Math.max(...ys);
  for (let y = Math.min(...ys); y <= y1; y += 0.4) for (let x = Math.min(...xs); x <= x1; x += 0.4) if (contains(shape, [x, y])) out.add(tileAt(world, x, y));
  for (const q of shape) out.add(tileAt(world, q[0], q[1]));
  return [...out];
}

/** The stretches of a line where a place passes. */
function cutWhere(line: readonly Pt[], passes: (q: Pt) => boolean): Pt[][] {
  const out: Pt[][] = [];
  let run: Pt[] = [];
  for (const q of [...line, null]) { if (q && passes(q)) { run.push(q); continue; } if (run.length > 1) out.push(run); run = []; }
  return out;
}

/** The way a block's longest side runs. */
function alongLongest(p: readonly Pt[]): number {
  let long = 0, angle = 0;
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], l = dist(a, b); if (l > long) { long = l; angle = Math.atan2(b[1] - a[1], b[0] - a[0]); } });
  return angle;
}

/** The narrowest a house is built, and how far a party wall may lean from square: ten degrees. */
const NARROW = 0.1, LEAN = Math.tan(Math.PI / 18);

interface Home { house: Pt[]; wing: Pt[] | null }

/** A house true to the street its lot faces, as deep as a house is and as wide as the lot lets it stand square: where the
 *  lot narrows the house stops short, and the rest is yard. In a close row its side walls follow the lots', if those are
 *  near enough to square. Some have a wing behind. */
function facing(lot: Cell, front: number, tight: number, d: Dice): Home | null {
  let a = lot.at[front], b = lot.at[(front + 1) % lot.at.length];
  const mid = middle(lot.at);
  // So the lot is on the side the frame counts up on.
  if ((b[0] - a[0]) * (mid[1] - a[1]) - (b[1] - a[1]) * (mid[0] - a[0]) < 0) [a, b] = [b, a];
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(angle), s = Math.sin(angle), close = tight > 0.85;
  const at = (u: number, v: number): Pt => [a[0] + u * c - v * s, a[1] + u * s + v * c], across = (v: number) => slice(lot.at, a, angle, v);
  const v0 = close ? 0.006 : 0.03, beside = close ? (d.one(0.2) ? 0.02 : 0.003) : d.of(0.025, 0.06), deep = d.of(0.17, 0.25), lean = close ? LEAN : 0;
  const near = across(v0 + 1e-4);
  if (!near) return null;
  let best: { l0: number; l1: number; r0: number; r1: number; v1: number } | null = null, most = 0;
  for (const share of [1, 0.85, 0.7, 0.55]) {
    const v1 = v0 + deep * share, far = across(v1);
    if (!far || deep * share < NARROW) continue;
    let [l0, r0] = [near[0] + beside, near[1] - beside], [l1, r1] = [far[0] + beside, far[1] - beside];
    const may = lean * deep * share;
    if (Math.abs(l1 - l0) > may) l0 = l1 = Math.max(l0, l1);
    if (Math.abs(r1 - r0) > may) r0 = r1 = Math.min(r0, r1);
    const wide = Math.min(r0 - l0, r1 - l1), size = wide * deep * share;
    if (wide >= NARROW && size > most) { most = size; best = { l0, l1, r0, r1, v1 }; }
  }
  if (!best) return null;
  const { l0, l1, r0, r1, v1 } = best, house = [at(l0, v0), at(r0, v0), at(r1, v1), at(l1, v1)];
  if (!d.one(close ? 0.62 : 0.2)) return { house, wing: null };
  const long = d.of(0.1, 0.2), wide = Math.min(d.of(0.1, 0.14), r1 - l1), left = d.one(0.5);
  for (const share of [1, 0.6]) {
    const v2 = v1 + long * share, back = across(v2 + beside);
    if (!back) continue;
    const u0 = left ? Math.max(l1, back[0] + beside) : Math.min(r1, back[1] - beside) - wide;
    if (u0 >= Math.max(l1, back[0] + beside) - 1e-9 && u0 + wide <= Math.min(r1, back[1] - beside) + 1e-9) return { house, wing: [at(u0, v1), at(u0 + wide, v1), at(u0 + wide, v2), at(u0, v2)] };
  }
  return { house, wing: null };
}

/** The largest house that stands square on a lot no street touches. */
function standing(lot: Cell): Home | null {
  const { angle, broad, at: mid } = lie(lot.at), c = Math.cos(angle), s = Math.sin(angle), STEPS = 7, rows = Array.from({ length: STEPS }, (_, i) => (i / (STEPS - 1) - 0.5) * broad * 0.94);
  const spans = rows.map((v) => slice(lot.at, mid, angle, v)), at = (u: number, v: number): Pt => [mid[0] + u * c - v * s, mid[1] + u * s + v * c];
  let house: Pt[] | null = null, most = 0;
  for (let i = 0; i < STEPS; i++) for (let j = i + 1; j < STEPS; j++) {
    const [p, q] = [spans[i], spans[j]], deep = rows[j] - rows[i];
    if (!p || !q || deep < NARROW || deep > 0.27) continue;
    const u0 = Math.max(p[0], q[0]) + 0.02, u1 = Math.min(p[1], q[1]) - 0.02;
    if (u1 - u0 >= NARROW && (u1 - u0) * deep > most) { most = (u1 - u0) * deep; house = [at(u0, rows[i]), at(u1, rows[i]), at(u1, rows[j]), at(u0, rows[j])]; }
  }
  return house && { house, wing: null };
}

// ─── Streets ───────────────────────────────────────────────────────────────────

interface StreetsAsk { heart: number; first: ReadonlyMap<number, number>; village: boolean; founded: number; streams: readonly Stream[]; wet(t: number): boolean }

const NAMED = ["Bread Street", "Candle Lane", "Fish Street", "High Street", "Tinker's Row", "Mill Lane", "Bell Street", "Cooper's Lane", "Salt Street", "Lantern Row", "Crooked Lane", "Honey Lane", "Cloth Street", "Goose Lane", "King's Way", "Wheel Street"];

/** The roads the map has, eased, and the streets a town of this size must have had: out from the middle by the easiest
 *  ground, wherever no road goes yet. */
function streetsOf(p: HexMapPayload, world: HexWorld, { heart, first, village, founded, streams, wet }: StreetsAsk): Street[] {
  const { tiles, flow, elevation, cols, rows } = world;
  // The easiest way from the middle to everywhere, a quarter of a step at a time.
  const spent = new Float64Array(tiles).fill(Infinity), back = new Int32Array(tiles).fill(-1), open: number[][] = [[heart]];
  spent[heart] = 0;
  const roaded = new Set(p.roads.flatMap((r) => r.path));
  for (let b = 0; b < open.length; b++) for (let i = 0; i < (open[b]?.length ?? 0); i++) {
    const t = open[b][i];
    if (Math.floor(spent[t] * 4) !== b) continue;
    for (const s of SIDES) {
      const n = neighbor(world, t, s);
      if (n < 0 || wet(n)) continue;
      const to = spent[t] + 0.6 + 1.1 * hash(n, 51) + Math.min(2, Math.abs(elevation[n] - elevation[t]) / 8) + (flow[n] > 0 ? 3 : 0) - (roaded.has(n) ? 0.35 : 0);
      if (to < spent[n] - 1e-9) { spent[n] = to; back[n] = t; (open[Math.floor(to * 4)] ??= []).push(n); }
    }
  }
  const mid = center(world, heart), angleTo = (t: number) => { const [x, y] = center(world, t); return Math.atan2(y - mid[1], x - mid[0]); };
  const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const steps = new Map<string, { a: number; b: number; from: number; to: number | null; path: boolean }>();
  const step = (a: number, b: number, from: number, to: number | null, path: boolean) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`, was = steps.get(key);
    if (!was) { steps.set(key, { a, b, from, to, path }); return; }
    was.from = Math.min(was.from, from);
    was.to = was.to === null || to === null ? null : Math.max(was.to, to);
    was.path &&= path;
  };
  for (const r of p.roads) for (let i = 1; i < r.path.length; i++) step(r.path[i - 1], r.path[i], r.built, r.lost, false);
  // Where the roads there are leave the middle.
  const taken = p.roads.flatMap((r) => { const i = r.path.indexOf(heart); return i < 0 ? [] : [r.path[i - 5], r.path[i + 5]].filter((t) => t !== undefined).map(angleTo); });
  const many = Math.max(0, (village ? 3 : p.town?.walls.length ? 6 : 5) - taken.length), turn = hash(heart, 52) * 2 * Math.PI;
  // Out over the country to the map's edge; toward the sea, only as far as the town goes.
  const edge = Array.from({ length: tiles }, (_, t) => t).filter((t) => { const c = t % cols, r = Math.floor(t / cols); return c === 0 || r === 0 || c === cols - 1 || r === rows - 1; });
  for (let n = 0, i = 0; n < many && i < 24; i++) {
    const a = turn + i * 2.399;
    if (taken.some((b) => apart(a, b) < (village ? 1.2 : 0.75))) continue;
    taken.push(a);
    let best = -1, most = -Infinity;
    for (const t of edge) { const side = apart(angleTo(t), a); if (side <= 0.3 && spent[t] < Infinity && -side > most) { most = -side; best = t; } }
    if (best < 0 && !village) {
      most = 3;
      for (const t of first.keys()) { const far = dist(center(world, t), mid); if (far > most && apart(angleTo(t), a) <= 0.3 && spent[t] < Infinity) { most = far; best = t; } }
    }
    if (best < 0) continue;
    n++;
    // The first few were there before the town; another came, all of it at once, when houses had gone a third of the way out.
    const way: number[] = [];
    for (let t = best; t >= 0; t = back[t]) way.push(t);
    way.reverse();
    const lived = way.flatMap((t) => first.get(t) ?? []), from = village || taken.length <= 3 ? founded : Math.max(founded, ...lived.slice(0, Math.ceil(lived.length / 3)));
    for (let j = 1; j < way.length; j++) step(way[j - 1], way[j], from, null, village);
  }
  // Runs of steps between one parting of the ways and the next.
  const beside = new Map<number, string[]>(), done = new Set<string>(), out: Street[] = [];
  for (const [key, s] of steps) for (const t of [s.a, s.b]) { const l = beside.get(t); if (l) l.push(key); else beside.set(t, [key]); }
  const follow = (start: number, key: string) => {
    const line = [start], from: number[] = [];
    let at = start, path = true, to: number | null = -1;
    for (let k: string | undefined = key; k !== undefined && !done.has(k);) {
      const s = steps.get(k)!;
      done.add(k);
      at = s.a === at ? s.b : s.a;
      line.push(at);
      from.push(s.from);
      path &&= s.path;
      to = to === null || s.to === null ? null : Math.max(to, s.to);
      const on: string[] = beside.get(at)!;
      k = on.length === 2 && at !== heart ? on.find((x) => !done.has(x)) : undefined;
    }
    const over = [line[0], line[line.length - 1]].map((t) => pastEdge(world, t)), tiled = line.map((t): Pt => center(world, t));
    const eased = onBank(ease([...(over[0] ? [over[0]] : []), ...tiled, ...(over[1] ? [over[1]] : [])], 7), streams), fine = ease(walk(eased, 0.3), 3);
    const when = fine.map((_, i) => from[Math.min(from.length - 1, Math.floor((i / Math.max(1, fine.length - 1)) * from.length))]);
    out.push({ line: fine, from: when, to, half: village ? 0.055 : 0.1, name: null, path });
  };
  for (const [t, on] of beside) if (on.length !== 2 || t === heart) for (const key of on) if (!done.has(key)) follow(t, key);
  for (const [key, s] of steps) if (!done.has(key)) follow(s.a, key);
  const names = NAMED.map((name, i) => ({ name, at: hash(heart * 3 + i, 53) })).sort((a, b) => a.at - b.at);
  out.sort((a, b) => b.line.length - a.line.length).forEach((s, i) => { if (!s.path && names[i]) s.name = names[i].name; });
  return out;
}

/** A road kept to its bank: where it runs into a river and out on the same side it is moved to that side, and where it
 *  comes out on the other it goes straight over. */
function onBank(line: Pt[], streams: readonly Stream[]): Pt[] {
  let out = line;
  for (const s of streams) {
    if (s.wide[s.wide.length - 1] < 0.12) continue;
    const fine = walk(out, 0.25);
    const seen = fine.map((q) => {
      let d = Infinity, side = 1, half = 0, near = q;
      for (let i = 1; i < s.line.length; i++) {
        const a = s.line[i - 1], b = s.line[i], x = fromSegment(q, a, b);
        if (x < d) { d = x; half = s.wide[i] / 2; side = Math.sign((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) || 1; near = lerp(a, b, 0.5); }
      }
      return { d, side, keep: half + 0.22, near };
    });
    const next: Pt[] = [];
    for (let i = 0; i < fine.length; i++) {
      if (seen[i].d >= seen[i].keep) { next.push(fine[i]); continue; }
      let j = i;
      while (j + 1 < fine.length && seen[j + 1].d < seen[j + 1].keep) j++;
      const before = seen[i - 1]?.side, after = seen[j + 1]?.side;
      if (before === undefined || after === undefined || before === after) for (let m = i; m <= j; m++) {
        const { near, keep, d, side } = seen[m], q = fine[m], away = Math.max(1e-6, dist(q, near));
        if (m === 0 || m === fine.length - 1) { next.push(q); continue; }
        const push = side === (before ?? after ?? side) ? keep - d : -(keep + d);
        next.push([q[0] + ((q[0] - near[0]) / away) * push, q[1] + ((q[1] - near[1]) / away) * push]);
      }
      i = j;
    }
    if (next.length > 1) out = next;
  }
  return out;
}

function bridgesOf(streets: readonly Street[], streams: readonly Stream[]): Bridge[] {
  const out: Bridge[] = [];
  for (const s of streets) for (const r of streams) {
    if (r.wide[r.wide.length - 1] < 0.06) continue;
    for (let i = 1; i < s.line.length; i++) for (let j = 1; j < r.line.length; j++) {
      const a = s.line[i - 1], b = s.line[i], c = r.line[j - 1], d = r.line[j];
      if (Math.abs(a[0] - c[0]) > 3 || Math.abs(a[1] - c[1]) > 3) continue;
      const x = crossing(a, b, c, d);
      if (!x) continue;
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), square = Math.abs(Math.sin(angle - Math.atan2(d[1] - c[1], d[0] - c[0])));
      if (square < 0.4 || out.some((o) => dist(o.at, x.at) < 0.9)) continue;
      out.push({ at: x.at, angle, long: r.wide[j] / square + 0.2, half: s.half, from: s.from[i] });
    }
  }
  return out;
}

// ─── Walls ─────────────────────────────────────────────────────────────────────

/** Each wall in straight lengths from tower to tower, open to the sea, with a gap for the river and a gate for a street. */
function wallsOf(p: HexMapPayload, world: HexWorld, streets: readonly Street[], water: Lines, coast: Lines): TownWall[] {
  const walls = p.town?.walls ?? [];
  return walls.map((w, n) => {
    const inside = new Set(w.tiles), runs: Pt[][] = [], towers: Pt[] = [], gates: Gate[] = [];
    const [loop] = contour(world, (t) => inside.has(t), 5).filter((l) => l.length > 8).sort((a, b) => b.length - a.length);
    const sea = loop?.map((q) => coast.room(q) < 0.62) ?? [], start = Math.max(0, sea.indexOf(true));
    const round = loop ? [...loop.slice(start), ...loop.slice(0, start + 1)] : [], half = round.length >> 1;
    const lengths = sea.includes(true)
      ? cutWhere(round, (q) => coast.room(q) >= 0.62).filter((r) => r.length > 4).map((r) => simplify(r, 0.3))
      : round.length > 0 ? [[...simplify(round.slice(0, half + 1), 0.3), ...simplify(round.slice(half), 0.3).slice(1)]] : [];
    for (const line of lengths) {
      // No length of wall longer than an arrow flies to the next tower.
      const posts: Pt[] = [line[0]];
      for (let i = 1; i < line.length; i++) { const many = Math.max(1, Math.round(dist(line[i - 1], line[i]) / 1.9)); for (let k = 1; k <= many; k++) posts.push(lerp(line[i - 1], line[i], k / many)); }
      const tidy = posts.filter((q, i) => i === 0 || i === posts.length - 1 || dist(q, posts[i - 1]) > 0.55);
      for (let i = 1; i < tidy.length; i++) for (const s of streets) for (let j = 1; j < s.line.length; j++) {
        const a = tidy[i - 1], b = tidy[i], x = crossing(a, b, s.line[j - 1], s.line[j]);
        if (x && water.room(x.at) > 0.1 && gates.every((g) => dist(g.at, x.at) >= 1)) gates.push({ at: x.at, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      }
      // Up to the water on one side and on from it on the other, a tower at each end.
      const over = cutWhere(tidy.flatMap((q, i) => (i === 0 ? [q] : walk([tidy[i - 1], q], 0.08).slice(1))), (q) => water.room(q) > 0.02);
      for (const r of over) { runs.push(simplify(r, 0.01)); towers.push(r[0], r[r.length - 1]); }
      towers.push(...tidy.filter((q) => water.room(q) > 0.02));
    }
    // A gate has two towers of its own.
    const alone = towers.filter((q, i) => gates.every((g) => dist(g.at, q) > 0.32) && towers.findIndex((o) => dist(o, q) < 0.25) === i);
    return { built: w.built, until: walls[n + 1]?.built ?? null, runs, towers: alone, gates };
  });
}

// ─── Landmarks ─────────────────────────────────────────────────────────────────

interface LandmarksAsk { first: ReadonlyMap<number, number>; village: boolean; roads: Lines; clear(q: readonly Pt[], spare?: number): boolean; walls: readonly TownWall[]; coasts: readonly Pt[][]; dry(q: Pt): boolean }

const KINDS: readonly (readonly [RegExp, LandmarkKind, number, number])[] = [
  [/^Market Square$/, "market", 0.62, 0.46], [/Temple/, "temple", 0.58, 0.42], [/^(Palace|Castle)/, "palace", 1.02, 0.84], [/Quays$/, "quays", 0.36, 0.17],
  [/^Grain Hall$/, "grain", 0.44, 0.26], [/^The Academy$/, "academy", 0.52, 0.44], [/ Gate$/, "gate", 0, 0], [/^Plague Pits/, "pits", 0.5, 0.36],
];

function landmarksOf(p: HexMapPayload, world: HexWorld, { first, village, roads, clear, walls, coasts, dry }: LandmarksAsk): Landmark[] {
  const out: Landmark[] = [];
  p.places.forEach((place, i) => {
    const known = KINDS.find(([says]) => says.test(place.name));
    if (!known || place.tile >= world.tiles) return;
    const at: Pt = center(world, place.tile), common = { place: i, from: place.from ?? 0, to: place.to };
    let [, kind, u, v] = known;
    if (kind === "gate") {
      const [gate] = walls.flatMap((w) => (w.until === null ? w.gates : [])).sort((a, b) => dist(a.at, at) - dist(b.at, at));
      if (gate) out.push({ ...common, kind, ...gate, size: [0.2, 0.2], ground: [] });
      return;
    }
    if (kind === "quays") {
      // On the shore, looking out.
      let best: Pt | null = null, angle = 0, near = 4;
      for (const c of coasts) for (let j = 2; j < c.length - 2; j++) { const d = dist(c[j], at); if (d < near) { near = d; best = c[j]; angle = Math.atan2(c[j + 2][1] - c[j - 2][1], c[j + 2][0] - c[j - 2][0]); } }
      if (!best) return;
      const [x, y] = best, inland = (a: number, far: number): Pt => [x - Math.sin(a) * far, y + Math.cos(a) * far];
      if (!dry(inland(angle, 0.7))) angle += Math.PI;
      out.push({ ...common, kind, at: best, angle, size: [u, v], ground: box(inland(angle, 0.36), angle, u, v) });
      return;
    }
    if (village) { kind = kind === "market" ? "green" : kind === "temple" ? "church" : kind; [u, v] = kind === "green" ? [0.42, 0.3] : [0.3, 0.2]; }
    // The nearest ground that holds it, square to the street beside it.
    let found: { at: Pt; angle: number } | null = null;
    search: for (let ring = 0; ring <= 9; ring++) for (let k = 0; k < Math.max(1, ring * 6); k++) {
      const a = (k / Math.max(1, ring * 6)) * 2 * Math.PI + ring, q: Pt = [at[0] + Math.cos(a) * ring * 0.22, at[1] + Math.sin(a) * ring * 0.22];
      if (kind !== "pits" && !first.has(tileAt(world, q[0], q[1]))) continue;
      const lies = roads.along(q) ?? hash(place.tile, 61) * Math.PI;
      for (const angle of [lies, lies + Math.PI / 2]) {
        const g = box(q, angle, u, v), inner = [0.75, 0.5, 0.25].map((k) => box(q, angle, u * k, v * k));
        if ([g, ...inner].every((o) => clear(o, 0.03)) && !out.some((o) => o.ground.length > 0 && meets(o.ground, g))) { found = { at: q, angle }; break search; }
      }
    }
    if (!found && kind !== "market" && kind !== "green") { u *= 0.6; v *= 0.6; }
    found ??= { at, angle: roads.along(at) ?? 0 };
    out.push({ ...common, kind, ...found, size: [u, v], ground: box(found.at, found.angle, u, v) });
  });
  return out;
}

// ─── A village ─────────────────────────────────────────────────────────────────

interface VillageAsk { world: HexWorld; heart: number; first: ReadonlyMap<number, number>; streets: Street[]; roads: Lines; clear(q: readonly Pt[], spare?: number): boolean; grounds: readonly { l: Landmark }[]; lots: Lot[]; pave(s: Street): void }

/** Houses one by one along the lanes, each with its front to the lane and most with a garden behind. */
function villageLots({ world, heart, first, streets, clear, roads, grounds, lots, pave }: VillageAsk): void {
  const d = dice(heart * 13 + 1), mid = center(world, heart), far = (t: number) => dist(center(world, t), mid);
  // A lane of its own to any houses no road passes.
  for (const [t, year] of [...first].sort((a, b) => a[1] - b[1] || far(a[0]) - far(b[0]))) {
    const c: Pt = center(world, t);
    if (roads.room(c) < 0.62) continue;
    const near = streets.flatMap((s) => s.line).reduce<Pt | null>((a, b) => (a && dist(a, c) <= dist(b, c) ? a : b), null);
    if (!near || dist(near, c) > 5) continue;
    // Round the green and the church, not over them.
    const ways = Array.from({ length: 6 }, (_, i) => { const by = 0.25 + i * 0.12, bend: Pt = [(near[0] + c[0]) / 2 + d.of(-by, by), (near[1] + c[1]) / 2 + d.of(-by, by)]; return ease(walk([near, bend, lerp(near, c, 1.12)], 0.15), 6); });
    const line = ways.find((way) => way.slice(2).every((q) => grounds.every(({ l }) => !contains(l.ground, q))));
    if (!line) continue;
    const lane: Street = { line, from: line.map(() => year), to: null, half: 0.04, name: null, path: false };
    streets.push(lane);
    pave(lane);
  }
  const homes = new Map<number, number>(), solid: Pt[][] = grounds.map(({ l }) => l.ground), gardens: Lot[] = [];
  const free = (q: readonly Pt[], at: Pt) => solid.every((o) => Math.abs(o[0][0] - at[0]) > 1.6 || Math.abs(o[0][1] - at[1]) > 1.6 || !meets(o, q));
  for (const s of streets.slice().sort((a, b) => a.from[0] - b.from[0])) for (const hand of [1, -1]) {
    const line = walk(s.line, 0.05);
    for (let i = 1, wait = d.of(0, 0.2); i < line.length; i++) {
      wait -= 0.05;
      if (wait > 0) continue;
      const [a, b] = [line[i - 1], line[i]], angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const out = (by: number): Pt => [b[0] - Math.sin(angle) * hand * by, b[1] + Math.cos(angle) * hand * by];
      const u = d.of(0.075, 0.12), v = d.of(0.05, 0.068), back = s.half + d.of(0.05, 0.12) + v, at = out(back), tile = tileAt(world, at[0], at[1]);
      if (!first.has(tile) || (homes.get(tile) ?? 0) >= 9) continue;
      const lies = angle + d.of(-0.12, 0.12), house = d.one(0.2) ? box(at, lies + Math.PI / 2, u * 0.9, v) : box(at, lies, u, v), ground = box(at, lies, u + 0.035, v + 0.03);
      if (!clear(house, 0.02) || !free(ground, at)) continue;
      solid.push(ground);
      homes.set(tile, (homes.get(tile) ?? 0) + 1);
      lots.push({ ground, house, wing: null, tile, kind: "yard", tone: d.next(), under: [] });
      const deep = d.of(0.1, 0.19), g = out(back + v + 0.045 + deep), behind = box(g, angle, u + 0.02, deep);
      if (d.one(0.62) && clear(behind, 0.03) && free(behind, g)) { solid.push(behind); gardens.push({ ground: behind, house: null, wing: null, tile, kind: "garden", tone: d.next(), under: [] }); }
      wait = 2 * u + d.of(0.05, d.one(0.3) ? 0.4 : 0.14);
    }
  }
  lots.push(...gardens);
}

// ─── Trees ─────────────────────────────────────────────────────────────────────

interface TreesAsk { village: boolean; first: ReadonlyMap<number, number>; lots: readonly Lot[]; lotsAt: ReadonlyMap<number, number[]>; grounds: readonly Pt[][]; parcels: readonly Parcel[]; parcelsAt: ReadonlyMap<number, number[]>; dry(q: Pt, spare?: number): boolean; roads: Lines; stone: Lines }

/** How thickly a biome is wooded, by its number, from none to a forest. */
export const WOODED: readonly number[] = [0, 0, 0, 0, 0.03, 0.62, 0.14, 0.62, 0.72, 0.1, 0.72, 0, 0.05, 0.22, 0.12];
/** Whether a biome's trees are firs. */
export const firs = (biome: number): boolean => biome === 4 || biome === 5;

/** Woods in clumps with clearings between, thinned about the houses, each tree where nothing else is. */
function* treesOf(world: HexWorld, { village, first, lots, lotsAt, grounds, parcels, parcelsAt, dry, roads, stone }: TreesAsk, sofar: TownPlan): Generator<TownPlan, Trees> {
  const big = village ? 0.17 : 0.26, step = big * 1.25, wide = Math.floor(world.cols / step), high = Math.floor(((world.rows - 1) * ROW) / (step * 0.9));
  const kept: { q: Pt; r: number; t: number; parcel: number }[] = [];
  for (let r = 0; r <= high; r++) for (let c = 0; c <= wide; c++) {
    if (c === 0) yield sofar;
    const id = r * (wide + 1) + c, q: Pt = [(c + (r & 1) * 0.5 + (hash(id, 81) - 0.5) * 0.7) * step, (r + (hash(id, 82) - 0.5) * 0.7) * step * 0.9], t = tileAt(world, q[0], q[1]);
    const wooded = t < 0 ? 0 : WOODED[world.biome[t]] ?? 0;
    if (wooded === 0) continue;
    // Edges ragged by a throw each, and a lone tree now and then.
    const thick = 0.62 * hills(q, 6.5, 83) + 0.38 * hills(q, 2.2, 84) + (hash(id, 85) - 0.5) * 0.1;
    if (thick < 1 - wooded * 0.86 + (first.has(t) ? 0.3 : 0) && hash(id, 86) > wooded * 0.045) continue;
    const size = big * (0.7 + 0.5 * hash(id, 87));
    if (!dry(q, size * 0.55) || roads.room(q) < size * 0.6 || stone.room(q) < size * 0.8) continue;
    const round = box(q, 0, size, size);
    if (grounds.some((g) => Math.abs(g[0][0] - q[0]) < 3 && Math.abs(g[0][1] - q[1]) < 3 && meets(g, round))) continue;
    if (village && [t, ...SIDES.map((s) => neighbor(world, t, s))].some((n) => (lotsAt.get(n) ?? []).some((i) => meets(lots[i].ground, round)))) continue;
    kept.push({ q, r: size, t, parcel: (parcelsAt.get(t) ?? []).find((i) => meets(parcels[i].shape, round)) ?? -1 });
  }
  return {
    x: Float32Array.from(kept, (k) => k.q[0]), y: Float32Array.from(kept, (k) => k.q[1]), r: Float32Array.from(kept, (k) => k.r), tile: Uint32Array.from(kept, (k) => k.t),
    parcel: Int32Array.from(kept, (k) => k.parcel), fir: Uint8Array.from(kept, (k) => Number(firs(world.biome[k.t]))), count: kept.length,
  };
}
