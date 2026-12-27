// [[C100]] chartIsAValue, [[engineering#Performance]]: what people make of the ground, tile by tile: fields round the
// settlements of a country or a province. Each tile's drawing stays inside its hex, so a year's step redraws only the
// tiles that changed.
import type { HexMapPayload } from "../../chartValue";
import { CORNER, LAKE, ROW, center, dotPeople, neighbor, townStands, type HexWorld } from "./hexMapData";
import { hash } from "./hexMapShapes";
import { MAP_PALETTE, cssOf, type MapMode } from "./hexMapPalette";

import { Lines, lie, parts, type Cell, type Pt } from "./polygons";
import { WOODED, firs, type Parcel } from "./townPlan";
import { drawParcels } from "./townPaint";
import { streamsOf } from "./waterways";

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

/** Pixels a hex from which trees are drawn one by one, and fields as plots with hedges. */
export const TREES_FROM = 14;
const PLOTS_FROM = 24;

interface Tree { x: number; y: number; r: number; id: number; fir: boolean }
const woods = new WeakMap<HexWorld, { of: HexMapPayload["roads"]; trees: Map<number, Tree[]> }>();

/** The trees of a country map's wooded tiles, clear of its rivers, its roads and its towns. */
export function woodsOf(world: HexWorld, p: HexMapPayload): ReadonlyMap<number, Tree[]> {
  const known = woods.get(world);
  if (known?.of === p.roads) return known.trees;
  const busy = new Lines(1), trees = new Map<number, Tree[]>(), homes = new Set(p.settlements.map((s) => s.tile));
  for (const s of streamsOf(world)) if (s.flow[s.flow.length - 1] > 20) busy.add(s.line, 0.04);
  for (const r of p.roads) busy.add(r.path.map((t): Pt => center(world, t)), 0.1);
  for (let t = 0; t < world.tiles; t++) {
    const wooded = WOODED[world.biome[t]] ?? 0;
    if (wooded === 0 || homes.has(t) || world.biome[t] === MOUNTAIN) continue;
    const [cx, cy] = center(world, t), many = wooded > 0.3 ? Math.round(4 + wooded * 7 + 3 * hash(t, 101)) : Number(hash(t, 102) < wooded * 2.4) + Number(hash(t, 103) < wooded), here: Tree[] = [];
    for (let i = 0; i < many; i++) {
      // Round the hex by the golden angle, so they fill it however many there are.
      const a = i * 2.4 + hash(t, 104) * 6.3, d = 0.5 * Math.sqrt((i + 0.5) / many), x = cx + Math.cos(a) * d + (hash(t, 110 + i) - 0.5) * 0.09, y = cy + Math.sin(a) * d + (hash(t, 130 + i) - 0.5) * 0.09, r = 0.105 + 0.055 * hash(t, 150 + i);
      if (busy.room([x, y]) > r * 0.6) here.push({ x, y, r, id: t * 16 + i, fir: firs(world.biome[t]) });
    }
    if (here.length > 0) trees.set(t, here.sort((a, b) => a.y - b.y));
  }
  woods.set(world, { of: p.roads, trees });
  return trees;
}

/** A tile's fields as plots, each worked its own way. */
function plots(world: HexWorld, t: number): Pick<Parcel, "shape" | "angle" | "crop">[] {
  const [x, y] = center(world, t), R = CORNER * 0.97, H = 0.485;
  const hex: Cell = { at: [[x, y - R], [x + H, y - R / 2], [x + H, y + R / 2], [x, y + R], [x - H, y + R / 2], [x - H, y - R / 2]], side: [0, 0, 0, 0, 0, 0] };
  let n = 0;
  const next = () => hash(t, 170 + n++);
  return parts(hex, () => 0.13 + 0.16 * next(), () => 0.38 + 0.24 * next(), () => (next() - 0.5) * 0.24, 0.02, 1).map(({ at }) => ({ shape: at, angle: lie(at).angle, crop: Math.floor(next() * 5) }));
}

/** Strips of crops and fallow, laid three ways as the ground runs; near enough, plots with hedges between. */
export function drawFields(ctx: Ctx, world: HexWorld, tiles: Iterable<number>, mode: MapMode, k: number): void {
  if (k >= PLOTS_FROM) { drawParcels(ctx, [...tiles].flatMap((t) => plots(world, t)), MAP_PALETTE[mode], mode, k, 0.35); return; }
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
  if (k >= 16) { ctx.strokeStyle = cssOf(MAP_PALETTE[mode].shade, mode === "ink" ? 0.5 : 0.16); ctx.lineWidth = 0.8 / k; ctx.stroke(furrows); }
}
