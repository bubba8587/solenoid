// [[C100]] chartIsAValue: the world map's shapes: the triangles its borders and coasts are drawn by, and the soft picture of
// the whole world a far view shows.
//
// Everything is drawn by the triangles between three neighboring tiles' centers, never by whole hexes: a border or a coast
// inside a triangle depends on its three tiles alone, so corners round off and a triangle repaints by itself.
import { clamp } from "../../nodes/mathUtils";
import { ROW, LAKE, center, neighbor, type Box, type HexGrid, type HexWorld } from "./hexMapData";

type Ctx = CanvasRenderingContext2D;

/** The map's edge: a straight frame, half a row's zigzag trimmed off each side. */
export const frameOf = (g: HexGrid): Box => ({ x0: -0.25, y0: -0.42, x1: g.cols - 0.25, y1: (g.rows - 1) * ROW + 0.42 });

export const hash = (t: number, salt: number): number => {
  let h = Math.imul(t + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
};

export function sheet(): { canvas: HTMLCanvasElement; ctx: Ctx } | null {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  return ctx && { canvas, ctx };
}

// ─── Triangles ─────────────────────────────────────────────────────────────────
// Strip `s` lies between row s-1 and row s, the rows just off the map standing in with their nearest tile. Its centers,
// taken alternately from the two rows, make one zigzag half a hex apart; triangle i is points i, i+1 and i+2 of it.

const points = (g: HexGrid) => 2 * (g.cols + 2);
/** Triangles in a strip. */
export const across = (g: HexGrid) => points(g) - 2;
const onTop = (s: number, i: number): boolean => ((i ^ (s - 1)) & 1) === 0;
const zigX = (i: number): number => i / 2 - 1;
const zigY = (s: number, i: number): number => (onTop(s, i) ? s - 1 : s) * ROW;
export const zigTile = (g: HexGrid, s: number, i: number): number =>
  clamp(onTop(s, i) ? s - 1 : s, 0, g.rows - 1) * g.cols + clamp((i >> 1) - 1, 0, g.cols - 1);

/** The triangles a tile has a corner in, those of its stand-ins off the map's edge included. */
export function trianglesOf(g: HexGrid, tile: number, out: Set<number>): void {
  const r = Math.floor(tile / g.cols), c = tile - r * g.cols, m = across(g);
  for (let row = r === 0 ? -1 : r; row <= (r === g.rows - 1 ? g.rows : r); row++) {
    for (let col = c === 0 ? -1 : c; col <= (c === g.cols - 1 ? g.cols : c); col++) {
      for (const s of [row, row + 1]) {
        if (s < 0 || s > g.rows) continue;
        const top = s === row + 1;
        const z = 2 * (col + 1) + (top ? (s - 1) & 1 : 1 - ((s - 1) & 1));
        for (let i = Math.max(0, z - 2); i <= Math.min(z, m - 1); i++) out.add(s * m + i);
      }
    }
  }
}

interface Span { s0: number; s1: number; i0: number; i1: number }
export const spanOf = (g: HexGrid, b: Box): Span => ({
  s0: clamp(Math.floor(b.y0 / ROW) + 1, 0, g.rows), s1: clamp(Math.floor(b.y1 / ROW) + 1, 0, g.rows),
  i0: clamp(Math.floor((b.x0 + 1) * 2) - 2, 0, across(g) - 1), i1: clamp(Math.ceil((b.x1 + 1) * 2), 0, across(g) - 1),
});

/** One triangle's corners and its middle, which is where three hexes meet. */
export interface Corner { x: number; y: number }
export const corner = (s: number, i: number): Corner => ({ x: zigX(i), y: zigY(s, i) });
export const half = (a: Corner, b: Corner): Corner => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const third = (a: Corner, b: Corner, c: Corner): Corner => ({ x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 });
/** `p` moved `d` from `from` toward `to`, which stand one apart. */
export const toward = (p: Corner, from: Corner, to: Corner, d: number): Corner => ({ x: p.x + (to.x - from.x) * d, y: p.y + (to.y - from.y) * d });
/** The three-hex corner moved so that both borders through it sit `d` nearer to `c`. */
export const inward = (v: Corner, c: Corner, d: number): Corner => ({ x: v.x + (c.x - v.x) * 2 * d, y: v.y + (c.y - v.y) * 2 * d });

/** Triangles i to j of a strip as one shape. No path here is closed: a fill closes it, and Chromium's `closePath` takes
 *  longer the longer the path already is. */
export function runPath(p: Path2D, s: number, i: number, j: number): void {
  const a = corner(s, i), b = corner(s, i + 1), y = corner(s, j + 1), z = corner(s, j + 2);
  p.moveTo(a.x, a.y);
  p.lineTo(b.x, b.y);
  if (j > i) {
    // Around the far end by whichever of its last two points shares a row with b.
    if (y.y === b.y) { p.lineTo(y.x, y.y); p.lineTo(z.x, z.y); } else { p.lineTo(z.x, z.y); p.lineTo(y.x, y.y); }
  } else p.lineTo(z.x, z.y);
}

export const triPath = (p: Path2D, a: Corner, b: Corner, c: Corner) => { p.moveTo(a.x, a.y); p.lineTo(b.x, b.y); p.lineTo(c.x, c.y); };
/** The part of a triangle nearest `c`, its corner rounded off. */
export const roundPath = (p: Path2D, c: Corner, m1: Corner, v: Corner, m2: Corner) => { p.moveTo(c.x, c.y); p.lineTo(m1.x, m1.y); p.quadraticCurveTo(v.x, v.y, m2.x, m2.y); };
export const quadPath = (p: Path2D, a: Corner, b: Corner, c: Corner, d: Corner) => { p.moveTo(a.x, a.y); p.lineTo(b.x, b.y); p.lineTo(c.x, c.y); p.lineTo(d.x, d.y); };
export const curve = (p: Path2D, m1: Corner, v: Corner, m2: Corner) => { p.moveTo(m1.x, m1.y); p.quadraticCurveTo(v.x, v.y, m2.x, m2.y); };

/** The land inside a span as one shape, and its shores as two lines, the sea's and the lakes'. */
export function landPaths(world: HexWorld, b: Span): { land: Path2D; coast: Path2D; banks: Path2D } {
  const land = new Path2D(), coast = new Path2D(), banks = new Path2D();
  const dry = (s: number, i: number) => world.biome[zigTile(world, s, i)] > LAKE;
  for (let s = b.s0; s <= b.s1; s++) {
    let from = -1;
    for (let i = b.i0; i <= b.i1 + 1; i++) {
      const wet = i > b.i1 ? 3 : Number(!dry(s, i)) + Number(!dry(s, i + 1)) + Number(!dry(s, i + 2));
      if (wet === 0) { if (from < 0) from = i; continue; }
      if (from >= 0) { runPath(land, s, from, i - 1); from = -1; }
      if (wet === 3) continue;
      // The one tile unlike the other two, and those two.
      const odd = [0, 1, 2].find((k) => dry(s, i + k) === (wet === 2)) ?? 0;
      const o = corner(s, i + odd), p = corner(s, i + ((odd + 1) % 3)), q = corner(s, i + ((odd + 2) % 3));
      const v = third(o, p, q), m1 = half(o, p), m2 = half(o, q);
      if (wet === 2) roundPath(land, o, m1, v, m2);
      else { land.moveTo(p.x, p.y); land.lineTo(m1.x, m1.y); land.quadraticCurveTo(v.x, v.y, m2.x, m2.y); land.lineTo(q.x, q.y); }
      const water = zigTile(world, s, i + (wet === 2 ? (odd + 1) % 3 : odd));
      curve(world.biome[water] === LAKE ? banks : coast, m1, v, m2);
    }
  }
  return { land, coast, banks };
}

// ─── Ground pictures: the whole world once, a few pixels a tile, softly blended ───────────────────────────────────────

const GROUND_PIXELS = 700_000;

/** Paints each pixel from the tiles around it, `power` keeping a tile's own color flat across its middle. Tiles `skip`
 *  names lend nothing, so a coast tile's color runs on under the sea. */
export function blend(world: HexWorld, colors: Uint8ClampedArray, skip: (t: number) => boolean, power: number): HTMLCanvasElement | null {
  const f = frameOf(world), w = f.x1 - f.x0, h = f.y1 - f.y0;
  const px = Math.min(9, Math.sqrt(GROUND_PIXELS / (w * h)));
  const W = Math.max(1, Math.round(w * px)), H = Math.max(1, Math.round(h * px));
  const out = sheet();
  if (!out) return null;
  out.canvas.width = W;
  out.canvas.height = H;
  const img = out.ctx.createImageData(W, H), data = img.data;
  const no = new Uint8Array(world.tiles);
  for (let t = 0; t < world.tiles; t++) no[t] = skip(t) ? 1 : 0;
  const shape = new Float32Array(257);
  for (let i = 0; i <= 256; i++) shape[i] = (i / 256) ** power;
  for (let py = 0, at = 0; py < H; py++) {
    const y = (f.y0 + ((py + 0.5) / H) * h) / ROW;
    const s = Math.floor(y) + 1, fy = y - Math.floor(y), par = (s - 1) & 1;
    for (let pxl = 0; pxl < W; pxl++, at += 4) {
      const X = 2 * (f.x0 + ((pxl + 0.5) / W) * w + 1);
      // The triangle with two corners on the upper row, or past its slanted side the one with two on the lower.
      let i = par + 2 * Math.floor((X - par - fy) / 2);
      let w2 = (X - i - fy) / 2, w1 = fy, w0 = 1 - fy - w2;
      if (w0 < 0) { i++; w2 = (X - i - 1 + fy) / 2; w1 = 1 - fy; w0 = fy - w2; }
      const a = zigTile(world, s, i), b = zigTile(world, s, i + 1), c = zigTile(world, s, i + 2);
      let wa = no[a] ? 0 : shape[(clamp(w0, 0, 1) * 256) | 0], wb = no[b] ? 0 : shape[(clamp(w1, 0, 1) * 256) | 0], wc = no[c] ? 0 : shape[(clamp(w2, 0, 1) * 256) | 0];
      const sum = wa + wb + wc;
      if (sum <= 0) continue;
      wa /= sum; wb /= sum; wc /= sum;
      const A = a * 4, B = b * 4, C = c * 4;
      data[at] = colors[A] * wa + colors[B] * wb + colors[C] * wc;
      data[at + 1] = colors[A + 1] * wa + colors[B + 1] * wb + colors[C + 1] * wc;
      data[at + 2] = colors[A + 2] * wa + colors[B + 2] * wb + colors[C + 2] * wc;
      data[at + 3] = colors[A + 3] * wa + colors[B + 3] * wb + colors[C + 3] * wc;
    }
  }
  out.ctx.putImageData(img, 0, 0);
  return out.canvas;
}

/** How each tile faces the light, from the upper left: 1 full on, -1 turned away. */
export function slopes(world: HexWorld): Float32Array {
  const out = new Float32Array(world.tiles);
  let sum = 0, n = 0;
  for (let t = 0; t < world.tiles; t++) {
    if (world.biome[t] <= LAKE) continue;
    const [x, y] = center(world, t), z = world.elevation[t];
    let d = 0;
    for (let s = 0; s < 6; s++) {
      const o = neighbor(world, t, s);
      if (o < 0) continue;
      const [ox, oy] = center(world, o);
      // The sea bed is no part of a slope: a cliff starts at the water.
      d += (Math.max(0, world.elevation[o]) - z) * ((ox - x) * 0.64 + (oy - y) * 0.77);
    }
    out[t] = d / 3;
    sum += Math.abs(out[t]);
    n++;
  }
  const typical = n > 0 ? sum / n : 1;
  for (let t = 0; t < world.tiles; t++) out[t] = typical > 0 ? Math.tanh(out[t] / (typical * 2.6)) : 0;
  return out;
}

/** The edges of a set of tiles as closed lines, each border passing midway between a tile in it and one out of it, then
 *  eased `ease` times so a wall down a column of hexes runs straight. */
export function contour(g: HexGrid, inside: (t: number) => boolean, ease: number): [number, number][][] {
  const held = (s: number, i: number): boolean => {
    const r = onTop(s, i) ? s - 1 : s, c = (i >> 1) - 1;
    return r >= 0 && c >= 0 && r < g.rows && c < g.cols && inside(r * g.cols + c);
  };
  const joins = new Map<number, { at: [number, number]; to: number[] }>();
  const spot = (a: Corner, b: Corner): number => {
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, key = Math.round((x + 2) * 4) * 1_000_003 + Math.round((y + 2) * 16);
    if (!joins.has(key)) joins.set(key, { at: [x, y], to: [] });
    return key;
  };
  const m = across(g);
  for (let s = 0; s <= g.rows; s++) for (let i = 0; i < m; i++) {
    const a = held(s, i), b = held(s, i + 1), c = held(s, i + 2);
    if (a === b && b === c) continue;
    const odd = a === b ? 2 : a === c ? 1 : 0, o = corner(s, i + odd);
    const p = spot(o, corner(s, i + ((odd + 1) % 3))), q = spot(o, corner(s, i + ((odd + 2) % 3)));
    joins.get(p)!.to.push(q);
    joins.get(q)!.to.push(p);
  }
  const loops: [number, number][][] = [], done = new Set<number>();
  for (const start of joins.keys()) {
    if (done.has(start)) continue;
    let loop: [number, number][] = [], at = start;
    for (;;) {
      done.add(at);
      const here = joins.get(at)!;
      loop.push(here.at);
      const next = here.to.find((n) => !done.has(n));
      if (next === undefined) break;
      at = next;
    }
    for (let n = 0; n < ease; n++) loop = loop.map(([x, y], j) => { const [ax, ay] = loop[(j + loop.length - 1) % loop.length], [bx, by] = loop[(j + 1) % loop.length]; return [x / 2 + (ax + bx) / 4, y / 2 + (ay + by) / 4]; });
    loops.push(loop);
  }
  return loops;
}

/** Closed lines as one path, holes and all, to fill by the even-odd rule. */
export function loopsPath(loops: readonly (readonly (readonly [number, number])[])[]): Path2D {
  const p = new Path2D();
  for (const loop of loops) { loop.forEach(([x, y], i) => { if (i === 0) p.moveTo(x, y); else p.lineTo(x, y); }); p.closePath(); }
  return p;
}
