// [[C100]] chartIsAValue: a world map's payload as lists a drawing can read, who holds each tile at any year, the hex
// geometry (the core's own, `world/hex.rs`), and where the names go. Pure: no canvas, no React.
import type { HexMapEvent, HexMapPayload, HexMapPlace, HexMapRealm, HexMapSettlement } from "../../chartValue";

/** How far apart two rows are, in hex widths: √3 / 2. */
export const ROW = Math.sqrt(3) / 2;
/** A hex's center to its corner, in hex widths. */
export const CORNER = 1 / Math.sqrt(3);
export const NONE = 0xffffffff;
export const LAKE = 2;

/** Tiles passing from one holder to another, in year order. */
export interface Changes {
  tiles: number;
  changeYear: Uint16Array;
  changeTile: Uint32Array;
  changeRealm: Uint16Array;
  /** Who held the tile before each change, so a change runs backward as well. */
  changeFrom: Uint16Array;
}

export interface HexWorld extends Changes {
  cols: number;
  rows: number;
  tileKm: number;
  years: number;
  elevation: Int16Array;
  temperature: Int8Array;
  rainfall: Uint16Array;
  biome: Uint8Array;
  feeds: Uint32Array;
  flow: Uint32Array;
  down: Uint32Array;
  /** What each tile gives, by its place in the payload's `goodNames`; 0 nothing. */
  goods: Uint8Array;
  /** The faiths' changes, `changeRealm` a faith by its place counted from 1; null in a world without any. */
  belief: Changes | null;
}

function bytes(b64: string, unit: number, count: number): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(count * unit);
  const n = Math.min(bin.length, out.length);
  for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** How many whole numbers of `unit` bytes a base64 text holds. */
function held(b64: string, unit: number): number {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((Math.floor((b64.length * 3) / 4) - pad) / unit);
}

const PACKED = ["elevation", "temperature", "rainfall", "biome", "feeds", "flow", "down", "goods", "changeYear", "changeTile", "changeRealm", "beliefYear", "beliefTile", "beliefFaith"] as const;

const byPayload = new WeakMap<HexMapPayload, HexWorld>();
const recent: { payload: HexMapPayload; world: HexWorld }[] = [];
const RECENT = 6;

/** The payload's lists, unpacked once. A payload made again with the same land and history (its card only took a new
 *  year or layer) gives the same lists, so what a drawing worked out from them holds. */
export function hexWorld(payload: HexMapPayload): HexWorld {
  const known = byPayload.get(payload);
  if (known) {
    // Still in use, so the last to be let go: a map open over a canvas of others has to be known again when its card answers.
    const at = recent.findIndex((r) => r.world === known);
    if (at > 0) recent.unshift(...recent.splice(at, 1));
    else if (at < 0) { recent.unshift({ payload, world: known }); recent.length = Math.min(recent.length, RECENT); }
    return known;
  }
  const alike = recent.findIndex(({ payload: p }) => p.cols === payload.cols && p.rows === payload.rows && p.tileKm === payload.tileKm
    && p.years === payload.years && PACKED.every((k) => p[k] === payload[k]));
  const world = alike >= 0 ? recent[alike].world : decode(payload);
  if (alike >= 0) recent.splice(alike, 1);
  recent.unshift({ payload, world });
  recent.length = Math.min(recent.length, RECENT);
  byPayload.set(payload, world);
  return world;
}

function changesOf(years: string, on: string, to: string, tiles: number): Changes {
  const changes = Math.min(held(years, 2), held(on, 4), held(to, 2));
  const changeTile = new Uint32Array(bytes(on, 4, changes));
  const changeRealm = new Uint16Array(bytes(to, 2, changes));
  const changeFrom = new Uint16Array(changes);
  const owner = new Uint16Array(tiles);
  for (let i = 0; i < changes; i++) {
    const t = changeTile[i];
    changeFrom[i] = owner[t] ?? 0;
    owner[t] = changeRealm[i];
  }
  return { tiles, changeYear: new Uint16Array(bytes(years, 2, changes)), changeTile, changeRealm, changeFrom };
}

function decode(p: HexMapPayload): HexWorld {
  const tiles = p.cols * p.rows;
  return {
    ...changesOf(p.changeYear, p.changeTile, p.changeRealm, tiles),
    belief: p.faiths?.length ? changesOf(p.beliefYear ?? "", p.beliefTile ?? "", p.beliefFaith ?? "", tiles) : null,
    cols: p.cols, rows: p.rows, tileKm: p.tileKm, years: p.years,
    elevation: new Int16Array(bytes(p.elevation, 2, tiles)),
    temperature: new Int8Array(bytes(p.temperature, 1, tiles)),
    rainfall: new Uint16Array(bytes(p.rainfall, 2, tiles)),
    biome: new Uint8Array(bytes(p.biome, 1, tiles)),
    feeds: new Uint32Array(bytes(p.feeds, 4, tiles)),
    flow: new Uint32Array(bytes(p.flow, 4, tiles)),
    down: new Uint32Array(bytes(p.down, 4, tiles)),
    goods: new Uint8Array(bytes(p.goods, 1, tiles)),
  };
}

/** Who holds each tile, a realm by its place counted from 1 and 0 nobody, moved between years by the changes alone. */
export class Territory {
  readonly owner: Uint16Array;
  year = -1;
  /** How many of the changes are in. */
  private at = 0;
  private readonly seen: Uint32Array;
  private pass = 0;

  constructor(private readonly world: Changes) {
    this.owner = new Uint16Array(world.tiles);
    this.seen = new Uint32Array(world.tiles);
  }

  /** Moves to the end of a year and says which tiles changed hands on the way, each once. */
  seek(year: number): number[] {
    const { changeYear, changeTile, changeRealm, changeFrom } = this.world;
    const changed: number[] = [];
    const pass = ++this.pass;
    const { owner, seen } = this;
    const touch = (t: number) => { if (seen[t] !== pass) { seen[t] = pass; changed.push(t); } };
    while (this.at < changeYear.length && changeYear[this.at] <= year) {
      const t = changeTile[this.at];
      owner[t] = changeRealm[this.at++];
      touch(t);
    }
    while (this.at > 0 && changeYear[this.at - 1] > year) {
      const t = changeTile[--this.at];
      owner[t] = changeFrom[this.at];
      touch(t);
    }
    this.year = year;
    return changed;
  }
}

export interface Holding { realm: number; from: number; /** The year it passed on; null while it holds. */ to: number | null }

/** Who held a tile and when, first to last, the years nobody did left out. */
export function holdings(world: Changes, tile: number): Holding[] {
  const out: Holding[] = [];
  for (let i = 0; i < world.changeTile.length; i++) {
    if (world.changeTile[i] !== tile) continue;
    const last = out[out.length - 1];
    if (last && last.to === null) last.to = world.changeYear[i];
    if (world.changeRealm[i] > 0) out.push({ realm: world.changeRealm[i], from: world.changeYear[i], to: null });
  }
  return out;
}

const EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]] as const;
const ODD = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]] as const;

export interface HexGrid { cols: number; rows: number }

const tables: { key: string; table: Int32Array }[] = [];
/** Every tile's six neighbors one after another, -1 off the map, for a pass over the whole world. */
function neighborTable(g: HexGrid): Int32Array {
  const key = `${g.cols}x${g.rows}`, known = tables.find((t) => t.key === key);
  if (known) return known.table;
  const table = new Int32Array(g.cols * g.rows * 6);
  for (let t = 0; t < g.cols * g.rows; t++) for (let s = 0; s < 6; s++) table[t * 6 + s] = neighbor(g, t, s);
  tables.unshift({ key, table });
  tables.length = Math.min(tables.length, RECENT);
  return table;
}

/** The neighbor on one side, east first and then counterclockwise; -1 off the map. */
export function neighbor(g: HexGrid, tile: number, side: number): number {
  const r = Math.floor(tile / g.cols), c = tile - r * g.cols;
  const [dc, dr] = (r & 1 ? ODD : EVEN)[side];
  const nc = c + dc, nr = r + dr;
  return nc >= 0 && nr >= 0 && nc < g.cols && nr < g.rows ? nr * g.cols + nc : -1;
}

/** A tile's center, in hex widths. */
export function center(g: HexGrid, tile: number): [number, number] {
  const r = Math.floor(tile / g.cols);
  return [tile - r * g.cols + (r & 1) * 0.5, r * ROW];
}

/** The tile under a point in hex widths, or -1 off the map. */
export function tileAt(g: HexGrid, x: number, y: number): number {
  let best = -1, near = Infinity;
  const r0 = Math.round(y / ROW);
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    const off = (r & 1) * 0.5;
    const c = Math.round(x - off);
    const d = (x - c - off) ** 2 + (y - r * ROW) ** 2;
    if (d < near) { near = d; best = c >= 0 && r >= 0 && c < g.cols && r < g.rows ? r * g.cols + c : -1; }
  }
  return best;
}

/** Every tile within `reach` steps of one, itself first. */
export function tilesWithin(g: HexGrid, tile: number, reach: number): number[] {
  const out = [tile];
  const seen = new Set(out);
  for (let from = 0, step = 0; step < reach; step++) {
    const to = out.length;
    for (; from < to; from++) {
      for (let s = 0; s < 6; s++) {
        const n = neighbor(g, out[from], s);
        if (n >= 0 && !seen.has(n)) { seen.add(n); out.push(n); }
      }
    }
  }
  return out;
}

/** The tiles a straight stroke passes over, so a fast brush leaves no gaps. */
export function tilesBetween(g: HexGrid, a: number, b: number): number[] {
  const [ax, ay] = center(g, a), [bx, by] = center(g, b);
  // Two tiles that don't touch are never less than a hex's side apart, so half a hex a step skips none.
  const steps = Math.max(1, Math.ceil(2 * Math.hypot(bx - ax, by - ay)));
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = tileAt(g, ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps);
    if (t >= 0 && out[out.length - 1] !== t) out.push(t);
  }
  return out;
}

/** Where a realm's name goes: centered on `tile`, on ground it holds for `width` hex widths. */
export interface LabelSpot { realm: number; tile: number; /** Steps to the nearest tile it doesn't hold. */ depth: number; x: number; y: number; width: number; tiles: number }

/** Lists as long as the world, kept between placings: a placing is asked for several times a second. */
let lent: { tiles: number; depth: Uint16Array; queue: Uint32Array; left: Uint16Array; right: Uint16Array } | null = null;
function lend(tiles: number) {
  if (lent?.tiles !== tiles) lent = { tiles, depth: new Uint16Array(tiles), queue: new Uint32Array(tiles), left: new Uint16Array(tiles), right: new Uint16Array(tiles) };
  lent.depth.fill(0); lent.left.fill(0); lent.right.fill(0);
  return lent;
}

/** A spot for each realm's name: well inside its ground, where the ground is widest. `keep` holds the last spots, and a
 *  name stays put while its old spot is nearly as good, so names don't jump about as the years pass. `deep` sets the spot
 *  as far from every edge as it goes instead, for a number. */
export function labelSpots(world: HexWorld, owner: Uint16Array, realms: number, keep?: ReadonlyMap<number, LabelSpot>, deep = false): LabelSpot[] {
  const { cols, rows, tiles } = world, near = neighborTable(world);
  const { depth, queue, left, right } = lend(tiles);
  let tail = 0;
  for (let t = 0; t < tiles; t++) {
    const o = owner[t];
    if (o === 0) continue;
    for (let s = 0; s < 6; s++) {
      const n = near[t * 6 + s];
      if (n < 0 || owner[n] !== o) { depth[t] = 1; queue[tail++] = t; break; }
    }
  }
  for (let head = 0; head < tail; head++) {
    const t = queue[head];
    for (let s = 0; s < 6; s++) {
      const n = near[t * 6 + s];
      if (n >= 0 && depth[n] === 0 && owner[n] === owner[t]) { depth[n] = depth[t] + 1; queue[tail++] = n; }
    }
  }
  const deepest = new Uint16Array(realms + 1);
  const size = new Uint32Array(realms + 1);
  for (let t = 0; t < tiles; t++) {
    const o = owner[t];
    if (o === 0 || o > realms) continue;
    size[o]++;
    if (depth[t] > deepest[o]) deepest[o] = depth[t];
  }
  // How far a tile's own row runs under one holder, to its left and to its right.
  for (let r = 0; r < rows; r++) {
    const start = r * cols;
    for (let t = start + 1; t < start + cols; t++) if (owner[t] === owner[t - 1]) left[t] = left[t - 1] + 1;
    for (let t = start + cols - 2; t >= start; t--) if (owner[t] === owner[t + 1]) right[t] = right[t + 1] + 1;
  }
  /** The span held around a tile across its row and the rows beside it, in hex widths. */
  const span = (t: number): [number, number] => {
    const o = owner[t], r = Math.floor(t / cols), c = t - r * cols;
    const off = (r & 1) * 0.5;
    let lo = c - left[t] + off - 0.5, hi = c + right[t] + off + 0.5;
    for (const n of [t - cols, t + cols]) {
      if (n < 0 || n >= tiles || owner[n] !== o) continue;
      const other = 0.5 - off;
      lo = Math.max(lo, c - left[n] + other - 0.5);
      hi = Math.min(hi, c + right[n] + other + 0.5);
    }
    return [lo, hi];
  };
  const spots = new Map<number, { spot: LabelSpot; score: number }>();
  for (let t = 0; t < tiles; t++) {
    const o = owner[t];
    if (o === 0 || o > realms || depth[t] < Math.max(1, Math.floor(deepest[o] * 0.7))) continue;
    const [lo, hi] = span(t);
    const score = deep ? depth[t] * 100 + Math.min(hi - lo, 99) - Math.abs(center(world, t)[0] - (lo + hi) / 2) : Math.min(hi - lo, depth[t] * 8) + depth[t] * 1.5;
    const best = spots.get(o);
    if (best && best.score >= score) continue;
    const [x, y] = [Math.max(lo, Math.min(hi, (lo + hi) / 2)), Math.floor(t / cols) * ROW];
    // The name's own middle has to stand on the realm's ground too.
    const at = deep ? t : tileAt(world, x, y);
    const mid = at >= 0 && owner[at] === o ? at : t;
    spots.set(o, { score, spot: { realm: o, tile: mid, depth: depth[mid], x: mid === at && !deep ? x : center(world, t)[0], y, width: hi - lo, tiles: size[o] } });
  }
  const out: LabelSpot[] = [];
  for (const [o, { spot, score }] of spots) {
    const old = keep?.get(o);
    if (old && owner[old.tile] === o && depth[old.tile] > 0) {
      const [lo, hi] = span(old.tile);
      if (Math.min(hi - lo, depth[old.tile] * 8) + depth[old.tile] * 1.5 > score * 0.72 && old.x > lo && old.x < hi) {
        out.push({ ...old, depth: depth[old.tile], width: 2 * Math.min(old.x - lo, hi - old.x), tiles: size[o] });
        continue;
      }
    }
    out.push(spot);
  }
  return out.sort((a, b) => b.tiles - a.tiles);
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Boxes already taken on the map, so a name goes only where there is room; first come, first served. */
export class Room {
  private readonly cells = new Map<number, Box[]>();
  private static readonly SIZE = 64;

  private *near(b: Box): Generator<number> {
    const s = Room.SIZE;
    for (let y = Math.floor(b.y0 / s); y <= Math.floor(b.y1 / s); y++) for (let x = Math.floor(b.x0 / s); x <= Math.floor(b.x1 / s); x++) yield y * 4096 + x;
  }

  free(b: Box): boolean {
    for (const k of this.near(b)) for (const o of this.cells.get(k) ?? []) if (b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1) return false;
    return true;
  }

  take(b: Box): void {
    for (const k of this.near(b)) { const list = this.cells.get(k); if (list) list.push(b); else this.cells.set(k, [b]); }
  }
}

export const townStands = (s: HexMapSettlement, year: number): boolean => year >= s.founded && (s.abandoned === null || year < s.abandoned);

/** A settlement's people as they are told: the last census at or before the year, as World Map's table has it. Null when
 *  it isn't there, or was founded since that census and hasn't been counted. */
export function countedPeople(s: HexMapSettlement, year: number, every: number): number | null {
  const at = Math.min(s.people.length - 1, Math.floor(year / Math.max(1, every)));
  return at < 0 || !townStands(s, year) || s.founded > at * every ? null : s.people[at];
}

/** About how large a settlement is, between the censuses either side: the size of its dot, never a number shown. */
export function dotPeople(s: HexMapSettlement, year: number, every: number): number {
  if (!townStands(s, year)) return 0;
  const at = year / Math.max(1, every), i = Math.floor(at);
  const a = s.people[i] ?? s.people[s.people.length - 1] ?? 0;
  const b = s.people[i + 1] ?? a;
  // A side of 0 is a year it wasn't there, not a town of nobody.
  if (a === 0 || b === 0) return a || b;
  return a + (b - a) * (at - i);
}

export const stands = (r: HexMapRealm, year: number): boolean => year >= r.founded && (r.fallen === null || year < r.fallen);

/** The tile a realm is ruled from in a year: the last seat it had taken by then. */
export function seatAt(r: HexMapRealm, year: number): number | null {
  let at: number | null = null;
  for (const [from, tile] of r.seats) if (from <= year) at = tile;
  return at;
}

/** The capitals of a year, each tile with the realm ruled from it, by its place counted from 1. */
export function seats(realms: readonly HexMapRealm[], year: number): Map<number, number> {
  const out = new Map<number, number>();
  realms.forEach((r, i) => { const t = stands(r, year) ? seatAt(r, year) : null; if (t !== null) out.set(t, i + 1); });
  return out;
}

/** Whether a place of the author's is there in a year, its first and last years included. A world with no years has it always. */
export const placeStands = (p: HexMapPlace, year: number, years: number): boolean =>
  years === 0 || ((p.from === null || p.from <= year) && (p.to === null || p.to >= year));

/** How many events have happened by the end of a year; the list is in year order. */
export function eventsBy(events: readonly HexMapEvent[], year: number): number {
  let lo = 0, hi = events.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (events[mid].year <= year) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The landmass each tile is part of, by its place in the payload's list, counted from 1; 0 water, or an islet unnamed. */
export function landOf(payload: HexMapPayload): Uint16Array {
  const world = hexWorld(payload), near = neighborTable(world), out = new Uint16Array(world.tiles);
  payload.lands.forEach((l, i) => {
    const queue = [l.tile];
    out[l.tile] = i + 1;
    for (const t of queue) for (let s = 0; s < 6; s++) {
      const n = near[t * 6 + s];
      if (n >= 0 && out[n] === 0 && world.biome[n] > LAKE) { out[n] = i + 1; queue.push(n); }
    }
  });
  return out;
}

/** Landmasses told by name: one the map's edge cuts in two is one, its tiles together and its larger piece its place. */
export function oneOfEach(lands: HexMapPayload["lands"]): HexMapPayload["lands"] {
  const out = new Map<string, HexMapPayload["lands"][number]>();
  for (const l of lands) { const was = out.get(l.name); out.set(l.name, was ? { ...(l.tiles > was.tiles ? l : was), tiles: l.tiles + was.tiles } : l); }
  return [...out.values()].sort((a, b) => b.tiles - a.tiles);
}

/** A place past the map's edge, straight out from a tile on it, for a road or a river to run on to; null for any other tile. */
export function pastEdge(g: HexGrid, tile: number): readonly [number, number] | null {
  const r = Math.floor(tile / g.cols), c = tile - r * g.cols, dx = Number(c === g.cols - 1) - Number(c === 0), dy = Number(r === g.rows - 1) - Number(r === 0);
  if (dx === 0 && dy === 0) return null;
  const [x, y] = center(g, tile);
  return [x + dx * 1.6, y + dy * 1.6];
}

/** How many tiles each realm holds at the end of a year, by its place counted from 1; 0 is what nobody does. */
export function holdCounts(world: Changes, year: number, realms: number): Uint32Array {
  const out = new Uint32Array(realms + 1);
  for (let i = 0; i < world.changeYear.length && world.changeYear[i] <= year; i++) {
    if (world.changeFrom[i] > 0) out[world.changeFrom[i]]--;
    if (world.changeRealm[i] <= realms) out[world.changeRealm[i]]++;
  }
  return out;
}

/** The river through each tile, by its place in the payload's list, counted from 1. */
export function riverOf(payload: HexMapPayload): Uint16Array {
  const out = new Uint16Array(payload.cols * payload.rows);
  payload.rivers.forEach((r, i) => { for (const t of r.path) out[t] = i + 1; });
  return out;
}
