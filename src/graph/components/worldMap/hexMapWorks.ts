// [[C100]] chartIsAValue, [[engineering#Performance]]: what people make of the ground, tile by tile: fields round the
// settlements of a country or a province, and the roofs and walls of a town. Each tile's drawing stays inside its hex, so
// a year's step redraws only the tiles that changed.
import type { HexMapPayload } from "../../chartValue";
import { CORNER, LAKE, ROW, center, dotPeople, neighbor, townStands, type HexWorld } from "./hexMapData";
import { contour, hash } from "./hexMapShapes";
import { MAP_PALETTE, cssOf, type MapMode, type Rgb } from "./hexMapPalette";

type Ctx = CanvasRenderingContext2D;

/** People a square kilometer of plowed and fallow ground feeds, by hand. */
const FED = 55;
const MOST_TILES = 90;
const ICE = 3, DESERT = 11, MOUNTAIN = 14;

/** The tiles under the plow in a year: round each settlement, as many as its people need, nearest first. Nothing grows on
 *  water, ice, a mountain or a desert, but along a river a desert is as good as any. */
export function fieldTiles(world: HexWorld, p: HexMapPayload, year: number): Set<number> {
  const out = new Set<number>(), area = ROW * world.tileKm ** 2;
  const good = (t: number) => { const b = world.biome[t]; return b > LAKE && b !== ICE && b !== MOUNTAIN && (b !== DESERT || world.flow[t] > 0); };
  const homes = new Set(p.settlements.filter((s) => townStands(s, year)).map((s) => s.tile));
  for (const s of p.settlements) {
    if (!homes.has(s.tile)) continue;
    let left = Math.min(MOST_TILES, Math.ceil(dotPeople(s, year, p.censusEvery) / (area * FED)));
    const queue = [s.tile], seen = new Set(queue);
    for (let i = 0; i < queue.length && left > 0 && i < 4 * MOST_TILES; i++) {
      const t = queue[i];
      if (!homes.has(t) && good(t)) { if (!out.has(t)) out.add(t); left--; }
      for (let side = 0; side < 6; side++) {
        const n = neighbor(world, t, side);
        if (n >= 0 && !seen.has(n) && world.biome[n] > LAKE) { seen.add(n); queue.push(n); }
      }
    }
  }
  return out;
}

/** How close a town stands at a tile, 1 at its first house and falling off to its furthest reach in any year. */
export function closeness(world: HexWorld): (t: number) => number {
  const first = world.changeTile[0];
  if (first === undefined) return () => 0;
  const [cx, cy] = center(world, first);
  let far = 1;
  for (const t of world.changeTile) { const [x, y] = center(world, t); far = Math.max(far, Math.hypot(x - cx, y - cy)); }
  return (t) => { const [x, y] = center(world, t); return Math.max(0, 1 - Math.hypot(x - cx, y - cy) / far); };
}

class ByColor {
  private readonly paths = new Map<string, Path2D>();
  of(css: string): Path2D { let p = this.paths.get(css); if (!p) this.paths.set(css, (p = new Path2D())); return p; }
  fill(ctx: Ctx): void { for (const [css, p] of this.paths) { ctx.fillStyle = css; ctx.fill(p); } }
}

/** Clears some tiles' own drawing. */
export function clearTiles(ctx: Ctx, world: HexWorld, tiles: Iterable<number>): void {
  const p = new Path2D(), q = CORNER / 2;
  for (const t of tiles) {
    const [x, y] = center(world, t);
    p.moveTo(x, y - CORNER); p.lineTo(x + 0.5, y - q); p.lineTo(x + 0.5, y + q); p.lineTo(x, y + CORNER); p.lineTo(x - 0.5, y + q); p.lineTo(x - 0.5, y - q);
  }
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  ctx.fill(p);
  ctx.globalCompositeOperation = "source-over";
}

/** Strips of crops and fallow, laid three ways as the ground runs. */
export function drawFields(ctx: Ctx, world: HexWorld, tiles: Iterable<number>, mode: MapMode, k: number): void {
  const crops = MAP_PALETTE[mode].crops, batch = new ByColor(), furrows = new Path2D();
  const CUTS = [-0.5, -0.24, 0, 0.22, 0.5], top = (x: number) => CORNER - Math.abs(x) * CORNER;
  for (const t of tiles) {
    const [cx, cy] = center(world, t), turn = (Math.floor(hash(t, 21) * 3) * Math.PI) / 3, c = Math.cos(turn), s = Math.sin(turn), g = 0.93;
    const at = (x: number, y: number): [number, number] => [cx + (x * c - y * s) * g, cy + (x * s + y * c) * g];
    for (let i = 0; i < 4; i++) {
      const a = CUTS[i] + (i > 0 ? 0.018 : 0), b = CUTS[i + 1] - (i < 3 ? 0.018 : 0), path = batch.of(cssOf(crops[Math.floor(hash(t, 22 + i) * crops.length)]));
      const quad = [at(a, -top(a)), at(b, -top(b)), at(b, top(b)), at(a, top(a))];
      path.moveTo(...quad[0]); path.lineTo(...quad[1]); path.lineTo(...quad[2]); path.lineTo(...quad[3]);
      if (k >= 16) for (const f of [0.33, 0.67]) { const x = a + (b - a) * f; furrows.moveTo(...at(x, -top(x) * 0.86)); furrows.lineTo(...at(x, top(x) * 0.86)); }
    }
  }
  batch.fill(ctx);
  if (k >= 16) { ctx.strokeStyle = cssOf(MAP_PALETTE[mode].shade, 0.16); ctx.lineWidth = 0.8 / k; ctx.stroke(furrows); }
}

/** Where a hex has room for a house: its middle and round it. */
const LOTS: readonly [number, number][] = [[0, 0], [0.27, -0.13], [-0.27, 0.13], [0.02, 0.32], [-0.02, -0.32], [-0.28, -0.19], [0.28, 0.2]];

/** Small roofs, each with its lit side and its shaded side, thick toward the middle of the town. */
export function drawRoofs(ctx: Ctx, world: HexWorld, tiles: Iterable<number>, close: (t: number) => number, mode: MapMode, k: number, ground: boolean): void {
  const pal = MAP_PALETTE[mode], batch = new ByColor(), earth = new ByColor(), edges = new Path2D(), shadow = new Path2D();
  for (const t of tiles) {
    const [cx, cy] = center(world, t), d = close(t);
    if (ground) {
      // Trodden earth, barer toward the middle.
      const p = earth.of(cssOf(pal.street, Math.round((0.42 + 0.4 * d) * 10) / 10)), R = CORNER;
      p.moveTo(cx, cy - R); p.lineTo(cx + 0.5, cy - R / 2); p.lineTo(cx + 0.5, cy + R / 2); p.lineTo(cx, cy + R); p.lineTo(cx - 0.5, cy + R / 2); p.lineTo(cx - 0.5, cy - R / 2); p.lineTo(cx, cy - R);
    }
    const houses = Math.max(1, Math.min(7, Math.round(1.4 + 6.2 * d + (hash(t, 30) - 0.5) * 2)));
    const lean = hash(t, 31) * Math.PI, from = Math.floor(hash(t, 32) * 7);
    for (let i = 0; i < houses; i++) {
      const [lx, ly] = LOTS[(from + i) % 7];
      const x = cx + lx + (hash(t, 40 + i) - 0.5) * 0.08, y = cy + ly + (hash(t, 50 + i) - 0.5) * 0.08;
      const w = 0.1 + 0.045 * hash(t, 60 + i) + 0.02 * d, h = 0.068 + 0.02 * hash(t, 70 + i), a = lean + (hash(t, 80 + i) < 0.3 ? Math.PI / 2 : 0);
      const c = Math.cos(a), s = Math.sin(a), p = (u: number, v: number): [number, number] => [x + u * c - v * s, y + u * s + v * c];
      const roof: Rgb = pal.roofs[Math.floor(hash(t, 90 + i) * pal.roofs.length)];
      // The half that faces up and left is the lit one.
      const lit = -s - c < 0 ? 1 : -1;
      for (const side of [1, -1]) {
        const path = batch.of(cssOf(side === lit ? roof : [roof[0] * 0.74, roof[1] * 0.74, roof[2] * 0.76]));
        path.moveTo(...p(-w, 0)); path.lineTo(...p(w, 0)); path.lineTo(...p(w, side * h)); path.lineTo(...p(-w, side * h));
      }
      edges.moveTo(...p(-w, -h)); edges.lineTo(...p(w, -h)); edges.lineTo(...p(w, h)); edges.lineTo(...p(-w, h)); edges.lineTo(...p(-w, -h));
      const o = 0.025;
      shadow.moveTo(p(-w, -h)[0] + o, p(-w, -h)[1] + o); for (const [u, v] of [[w, -h], [w, h], [-w, h]]) shadow.lineTo(p(u, v)[0] + o, p(u, v)[1] + o);
    }
  }
  earth.fill(ctx);
  ctx.fillStyle = cssOf(pal.shade, 0.28);
  ctx.fill(shadow);
  batch.fill(ctx);
  if (k >= 9) { ctx.strokeStyle = cssOf(pal.shade, 0.55); ctx.lineWidth = Math.min(0.02, 0.55 / k); ctx.stroke(edges); }
}

/** The walls standing in a year, the older ones inside a newer ring drawn as what is left of them. */
export function drawWalls(ctx: Ctx, world: HexWorld, walls: readonly { built: number; tiles: number[] }[], year: number, mode: MapMode, k: number): void {
  const pal = MAP_PALETTE[mode], up = walls.filter((w) => w.built <= year);
  up.forEach((w, i) => {
    const inside = new Set(w.tiles), old = i < up.length - 1, loops = contour(world, (t) => inside.has(t), 2);
    const line = new Path2D(), towers = new Path2D(), r = old ? 0.1 : 0.17;
    for (const loop of loops) {
      loop.forEach(([x, y], j) => { if (j === 0) line.moveTo(x, y); else line.lineTo(x, y); });
      line.closePath();
      let gone = 0;
      for (let j = 0; j < loop.length; j++) {
        const [x, y] = loop[j], [nx, ny] = loop[(j + 1) % loop.length];
        if (gone === 0) { towers.moveTo(x + r, y); towers.arc(x, y, r, 0, 2 * Math.PI); }
        gone += Math.hypot(nx - x, ny - y);
        if (gone > 4) gone = 0;
      }
    }
    const wide = Math.max(old ? 0.09 : 0.17, (old ? 1.4 : 2.6) / k);
    ctx.lineJoin = "round";
    ctx.globalAlpha = old ? 0.55 : 1;
    ctx.strokeStyle = cssOf(pal.wallRim); ctx.lineWidth = wide + 1.6 / k; ctx.stroke(line);
    ctx.fillStyle = cssOf(pal.wallRim); ctx.lineWidth = 1.6 / k; ctx.stroke(towers); ctx.fill(towers);
    ctx.strokeStyle = cssOf(pal.wall); ctx.lineWidth = wide; ctx.stroke(line);
    ctx.fillStyle = cssOf(pal.wall); ctx.fill(towers);
    ctx.globalAlpha = 1;
  });
}
