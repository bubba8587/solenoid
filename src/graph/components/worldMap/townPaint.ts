// [[C100]] chartIsAValue, [[engineering#Performance]]: a town plan (`townPlan.ts`) drawn: its streets and bridges on one
// sheet, its fields, houses and trees on a second, its walls and great buildings on a third. The second is kept up in
// squares: a year's step marks the squares where something changed, and each frame repaints as many as it has time for,
// the longest waiting first, so a town played or dragged through its years stays quick and is exact once it stops.
import type { HexMapPayload } from "../../chartValue";
import { clamp } from "../../nodes/mathUtils";
import { LAKE, ROW, center, type Box, type HexWorld } from "./hexMapData";
import { hash, loopsPath, sheet } from "./hexMapShapes";
import { MAP_PALETTE, cssOf, mixRgb, type MapMode, type MapPalette, type Rgb } from "./hexMapPalette";
import { clip, dist, type Cell, type Pt } from "./polygons";
import { townMore, townSoFar, type Landmark, type Lot, type Parcel, type TownPlan, type TownWall } from "./townPlan";
import { byWidth } from "./waterways";
import { TreeMarks } from "./treeMarks";

type Ctx = CanvasRenderingContext2D;
type Sheet = NonNullable<ReturnType<typeof sheet>>;

/** What the sheets hold, as the map's painter has it. */
export interface Held { box: Box; scale: number; k: number }
/** How much a frame may do for the houses: all of it, what fits between two years on the move, or what fits at rest. */
export type Pace = "all" | "moving" | "resting" | "waiting";
/** By weight, a house 1: a frame in motion is to stay under a few milliseconds. */
const LOAD: Record<Pace, number> = { all: Infinity, moving: 100, resting: 1200, waiting: 0 };
/** What a square costs however little is on it, and a field and a tree beside a house. */
const SQUARE = 12, FIELD = 7, TREE = 0.5;

export interface TownScene { year: number; mode: MapMode; /** Ground and yards too, or the buildings alone, over a layer of colors. */ whole: boolean; fields: boolean }

/** How far anything on a tile reaches from its middle, in hex widths. */
const REACH = 1.15;
/** How long a frame spends laying a town out. */
const LAY_MS = 9;
/** The squares a sheet is repainted in: about as large as a tile's own reach, and never so small that there are too many. */
const squares = (s: Sheet, { scale }: Pick<Held, "scale">): { side: number; across: number; down: number } => {
  const side = Math.max(48, Math.round(1.6 * scale));
  return { side, across: Math.ceil(s.canvas.width / side), down: Math.ceil(s.canvas.height / side) };
};

const add = (p: Path2D, shape: readonly Pt[], dx = 0, dy = 0) => { shape.forEach(([x, y], i) => { if (i === 0) p.moveTo(x + dx, y + dy); else p.lineTo(x + dx, y + dy); }); p.closePath(); };
const trace = (p: Path2D, line: readonly Pt[]) => line.forEach(([x, y], i) => { if (i === 0) p.moveTo(x, y); else p.lineTo(x, y); });

/** Many shapes to fill or stroke alike, a few hundred to a path: one path of thousands takes a canvas far longer. Where
 *  the color is see-through, `of` starts a path of its own for each tile or field: two lines that cross are then one or
 *  two layers by what they are and not by what else was drawn, so a square comes out as the whole sheet does. */
class Batch {
  private readonly paths: Path2D[] = [];
  private left = 0;
  private whose = -1;
  get path(): Path2D { if (this.left-- <= 0) { this.paths.push(new Path2D()); this.left = 160; } return this.paths[this.paths.length - 1]; }
  of(whose: number): this { if (whose !== this.whose) { this.whose = whose; this.left = 0; } return this; }
  add(shape: readonly Pt[], dx = 0, dy = 0): void { add(this.path, shape, dx, dy); }
  fill(ctx: Ctx): void { for (const p of this.paths) ctx.fill(p); }
  stroke(ctx: Ctx): void { for (const p of this.paths) ctx.stroke(p); }
}

class ByColor {
  private readonly all = new Map<string, Batch>();
  of(css: string): Batch { let b = this.all.get(css); if (!b) this.all.set(css, (b = new Batch())); return b; }
  fill(ctx: Ctx): void { for (const [css, b] of this.all) { ctx.fillStyle = css; b.fill(ctx); } }
}

export class TownPainter {
  readonly plan: TownPlan;
  private readonly lanes = sheet();
  private readonly works = sheet();
  private readonly tops = sheet();
  private readonly trees = new TreeMarks();
  private laneKey = "";
  private workKey = "";
  private topKey = "";
  private worked = { year: -1, fields: 0, up: "" };
  /** How many tiles are built on. */
  private built = 0;
  /** The years a street comes or goes, and those a wall or a great building does. */
  private eras: { lanes: number[]; tops: number[] } = { lanes: [], tops: [] };
  /** Whether a sheet but the houses' was left as it stood, for the next frame. */
  private late = false;
  /** Whether the last frame drew the streets. */
  private paved = false;
  private laidOut = false;
  /** The squares to repaint, by number, the longest waiting first. */
  private readonly due = new Set<number>();
  /** Whether the houses have ever all been drawn: until then a frame doesn't wait for them. */
  private drawn = false;

  constructor(private readonly world: HexWorld, private readonly payload: HexMapPayload) {
    this.plan = townSoFar(payload);
    this.dated();
  }

  private dated(): void {
    const { streets, walls, landmarks } = this.plan;
    this.laidOut = this.plan.whole;
    this.laneKey = this.workKey = this.topKey = "";
    const years = (list: (number | null)[]) => [...new Set(list)].filter((y): y is number => y !== null).sort((a, b) => a - b);
    this.eras = { lanes: years(streets.flatMap((s) => [...s.from, s.to])), tops: years([...walls.map((w) => w.built), ...landmarks.flatMap((l) => [l.from, l.to])]) };
  }

  dispose(): void { for (const s of [this.lanes, this.works, this.tops]) if (s) s.canvas.width = s.canvas.height = 0; }

  /** Whether there is more to draw than the last frame had time for. */
  get behind(): boolean { return !this.plan.whole || this.late || this.due.size > 0; }

  /** The sheets from the ground up, each brought to the year, the houses as far as the pace allows. */
  sheets(held: Held, scene: TownScene, owner: Uint16Array, changed: readonly number[], open: (s: Sheet) => Ctx, pace: Pace): HTMLCanvasElement[] {
    const { lanes, works, tops } = this;
    if (!lanes || !works || !tops) return [];
    // The first frame shows the land, the streets and the walls; the houses are laid out in the ones after it.
    if (!this.plan.whole && (pace === "all" || this.laneKey !== "")) townMore(this.payload, pace === "all" ? Infinity : LAY_MS);
    if (this.plan.whole && !this.laidOut) this.dated();
    const { box: b } = held, at = `${scene.mode}|${scene.whole}|${held.scale}|${b.x0}|${b.y0}|${b.x1}|${b.y1}`;
    const era = (years: readonly number[]) => { let n = 0; while (n < years.length && years[n] <= scene.year) n++; return n; };
    const laneKey = `${at}|${era(this.eras.lanes)}`, topKey = `${at}|${era(this.eras.tops)}`;
    this.trees.at(scene.mode, held.scale, MAP_PALETTE[scene.mode]);
    // On the move a frame does one thing: walls and great buildings, else streets, else houses; and never streets twice
    // running while houses wait, or a street a year would leave them no turn.
    const old = { lanes: this.laneKey !== laneKey, tops: this.topKey !== topKey }, same = this.laneKey.startsWith(`${at}|`) && this.topKey.startsWith(`${at}|`), one = pace === "moving" && same;
    const doTops = old.tops, doLanes = old.lanes && (!one || (!doTops && !(this.paved && this.due.size > 0)));
    this.paved = doLanes;
    if (doLanes) { this.laneKey = laneKey; this.paintLanes(open(lanes), held, scene); }
    this.late = old.lanes && !doLanes;
    this.paintWorks(works, held, scene, owner, changed, `${at}|${scene.fields}`, open, one && (doTops || doLanes) ? "waiting" : pace);
    if (doTops) { this.topKey = topKey; this.paintTops(open(tops), held, scene); }
    return [lanes.canvas, works.canvas, tops.canvas];
  }

  /** The land's own edge and what the river cuts, for the ground's painter. */
  shore(): { land: Path2D; coast: Path2D } {
    const coast = new Path2D();
    for (const c of this.plan.coasts) trace(coast, c);
    return { land: loopsPath(this.plan.shore), coast };
  }

  /** Banks before the sea is laid, water after it, so a river runs out into it unbroken. */
  river(ctx: Ctx, held: Held, mode: MapMode, part: "banks" | "water"): void {
    const pal = MAP_PALETTE[mode], px = 1 / held.k;
    const lines = byWidth(this.plan.streams, (s, i) => Math.max(s.wide[i], 1.1 * px), seesIn(held.box));
    ctx.lineCap = ctx.lineJoin = "round";
    const stroke = (css: string, wide: (w: number) => number) => { ctx.strokeStyle = css; for (const [w, p] of lines) { const x = wide(w); if (x > 0) { ctx.lineWidth = x; ctx.stroke(p); } } };
    // The sea's own color inshore, so the one runs out into the other.
    const water = cssOf(mixRgb(pal.shallow, pal.deep, 0.12));
    if (part === "banks") {
      stroke(cssOf(pal.sand, 0.9), (w) => (w > 0.12 ? w + 0.26 : 0));
      stroke(cssOf(pal.coast), (w) => w + Math.max(0.03, 1.8 * px));
      return;
    }
    stroke(water, (w) => w);
    // A pale line inside each bank, where the current slows.
    stroke(cssOf(pal.lit, mode === "dark" ? 0.16 : 0.5), (w) => (w * held.k > 9 ? w * 0.72 : 0));
    stroke(water, (w) => (w * held.k > 9 ? w * 0.72 - Math.max(0.02, 1.6 * px) : 0));
  }

  // ─── Streets ────────────────────────────────────────────────────────────────

  private paintLanes(ctx: Ctx, { k }: Held, { year, mode }: TownScene): void {
    const pal = MAP_PALETTE[mode], px = 1 / k, { village } = this.plan;
    const wide = new Map<number, Path2D>(), far = new Path2D();
    for (const s of this.plan.streets) {
      if (s.to !== null && s.to <= year) continue;
      let p = wide.get(s.half);
      if (!p) wide.set(s.half, (p = new Path2D()));
      const into = s.path && !village ? far : p;
      for (let i = 1, on = false; i < s.line.length; i++) {
        const there = s.from[i] <= year;
        if (there) { if (!on) into.moveTo(s.line[i - 1][0], s.line[i - 1][1]); into.lineTo(s.line[i][0], s.line[i][1]); }
        on = there;
      }
    }
    ctx.lineCap = ctx.lineJoin = "round";
    for (const [half, p] of wide) { ctx.strokeStyle = cssOf(pal.ink, mode === "ink" ? 0.9 : 0.38); ctx.lineWidth = Math.max(2 * half, 1.6 * px) + 1.6 * px; ctx.stroke(p); }
    for (const [half, p] of wide) { ctx.strokeStyle = cssOf(pal.street); ctx.lineWidth = Math.max(2 * half, 1.6 * px); ctx.stroke(p); }
    for (const b of this.plan.bridges) {
      if (b.from > year) continue;
      ctx.save();
      ctx.translate(b.at[0], b.at[1]);
      ctx.rotate(b.angle);
      const u = b.long / 2 + 0.06, v = Math.max(b.half + 0.035, 1.4 * px);
      ctx.fillStyle = cssOf(pal.plank);
      ctx.fillRect(-u, -v, 2 * u, 2 * v);
      ctx.lineCap = "butt";
      if (k * 0.09 > 3) {
        ctx.strokeStyle = cssOf(pal.shade, 0.4);
        ctx.lineWidth = px;
        ctx.beginPath();
        for (let x = -u + 0.06; x < u; x += 0.06) { ctx.moveTo(x, -v); ctx.lineTo(x, v); }
        ctx.stroke();
      }
      ctx.strokeStyle = cssOf(mode === "dark" ? pal.wallRim : pal.ink, 0.9);
      ctx.lineWidth = Math.max(0.022, 1.1 * px);
      ctx.beginPath();
      ctx.moveTo(-u, -v); ctx.lineTo(u, -v); ctx.moveTo(-u, v); ctx.lineTo(u, v);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ─── Fields, houses and trees ───────────────────────────────────────────────

  private standing(year: number): boolean[] { return this.plan.landmarks.map((l) => l.from <= year && (l.to === null || l.to > year)); }

  private paintWorks(s: Sheet, held: Held, scene: TownScene, owner: Uint16Array, changed: readonly number[], key: string, open: (s: Sheet) => Ctx, pace: Pace): void {
    const { plan, world, worked, due } = this, afresh = key !== this.workKey, up = this.standing(scene.year);
    if (!plan.whole) return;
    if (!afresh && worked.year === scene.year && changed.length === 0 && due.size === 0) return;
    if (worked.year < 0 || changed.length > 0) { this.built = 0; for (let t = 0; t < world.tiles; t++) if (owner[t] > 0) this.built++; }
    // Six at a time, so not every year clears a field.
    const fields = !scene.fields || this.built === 0 ? 0 : Math.min(plan.parcels.length, 6 * Math.round(1 + this.built * 0.1 + 0.8 * Math.sqrt(this.built)));
    const mark = up.map(Number).join(""), show = { up, fields, owner }, before = worked;
    this.workKey = key;
    this.worked = { year: scene.year, fields, up: mark };
    if (afresh) {
      const ctx = open(s);
      due.clear();
      if (pace === "all" || this.drawn) { this.drawn = true; this.paintTiles(ctx, held, scene, show, this.tilesIn(held.box, 2), null); return; }
      // From the middle of the town outward.
      const { side, across, down } = squares(s, held), { extent: e } = plan, mx = ((e.x0 + e.x1) / 2 - held.box.x0) * held.scale / side, my = ((e.y0 + e.y1) / 2 - held.box.y0) * held.scale / side;
      const all = Array.from({ length: across * down }, (_, i) => ({ i, d: Math.hypot((i % across) + 0.5 - mx, Math.floor(i / across) + 0.5 - my) }));
      for (const { i } of all.sort((a, b) => a.d - b.d)) due.add(i);
    } else {
      const dirty = new Set<number>(), touch = (p: Parcel) => { for (const t of p.tiles) dirty.add(t); };
      for (const t of changed) { dirty.add(t); for (const i of plan.parcelsAt.get(t) ?? []) touch(plan.parcels[i]); }
      for (let i = Math.min(fields, before.fields); i < Math.max(fields, before.fields); i++) touch(plan.parcels[i]);
      if (mark !== before.up) for (const l of plan.lots) if (l.under.some((i) => mark[i] !== before.up[i])) dirty.add(l.tile);
      this.mark(s, held, dirty);
    }
    let load = LOAD[pace];
    if (load > 0) for (const i of due) {
      due.delete(i);
      load -= this.repaint(s, held, scene, show, i);
      if (load <= 0) break;
    }
    if (due.size === 0) this.drawn = true;
  }

  /** Marks the squares that anything on these tiles reaches into. */
  private mark(s: Sheet, { box: b, scale }: Held, tiles: Iterable<number>): void {
    const { side, across, down } = squares(s, { scale }), reach = REACH * scale;
    for (const t of tiles) {
      const [cx, cy] = center(this.world, t), x = (cx - b.x0) * scale, y = (cy - b.y0) * scale;
      for (let r = Math.max(0, Math.floor((y - reach) / side)); r <= Math.min(down - 1, Math.floor((y + reach) / side)); r++) for (let c = Math.max(0, Math.floor((x - reach) / side)); c <= Math.min(across - 1, Math.floor((x + reach) / side)); c++) this.due.add(r * across + c);
    }
  }

  /** Clears one square, on whole pixels so nothing shows where, and draws what lies there again; says what it cost. */
  private repaint(s: Sheet, held: Held, scene: TownScene, show: Show, i: number): number {
    const { ctx } = s, { box: b, scale } = held, { side, across } = squares(s, held), x = (i % across) * side, y = Math.floor(i / across) * side;
    const part: Box = { x0: b.x0 + x / scale, y0: b.y0 + y / scale, x1: b.x0 + (x + side) / scale, y1: b.y0 + (y + side) / scale };
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(x, y, side, side);
    ctx.clip();
    ctx.clearRect(x, y, side, side);
    ctx.setTransform(scale, 0, 0, scale, -b.x0 * scale, -b.y0 * scale);
    const cost = this.paintTiles(ctx, held, scene, show, this.tilesIn(part, REACH), part);
    ctx.restore();
    return cost;
  }

  private tilesIn(b: Box, m: number): number[] {
    const { world } = this, out: number[] = [];
    for (let r = Math.max(0, Math.floor((b.y0 - m) / ROW)); r <= Math.min(world.rows - 1, Math.ceil((b.y1 + m) / ROW)); r++) for (let c = Math.max(0, Math.floor(b.x0 - m)); c <= Math.min(world.cols - 1, Math.ceil(b.x1 + m)); c++) out.push(r * world.cols + c);
    return out;
  }

  private paintTiles(ctx: Ctx, held: Held, { mode, whole }: TownScene, { up, fields, owner }: Show, tiles: Iterable<number>, part: Box | null): number {
    const { plan } = this, pal = MAP_PALETTE[mode], parcels = new Set<number>(), lots: Lot[] = [], trees: number[] = [];
    const plowed = (i: number) => i < fields && plan.parcels[i].tiles.every((t) => owner[t] === 0);
    const reaches = (shape: readonly Pt[], by: number): boolean => {
      if (!part) return true;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of shape) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return x1 + by > part.x0 && x0 - by < part.x1 && y1 + by > part.y0 && y0 - by < part.y1;
    };
    const { x, y, r, fir } = plan.trees;
    for (const t of tiles) {
      if (whole) for (const i of plan.parcelsAt.get(t) ?? []) if (!parcels.has(i) && plowed(i) && reaches(plan.parcels[i].shape, 0.1)) parcels.add(i);
      if (owner[t] > 0) for (const i of plan.lotsAt.get(t) ?? []) { const l = plan.lots[i]; if (!l.under.some((j) => up[j]) && reaches(l.ground, 0.2)) lots.push(l); }
      if (whole && (owner[t] === 0 || plan.village)) for (const i of plan.treesAt.get(t) ?? []) if ((plan.trees.parcel[i] < 0 || !plowed(plan.trees.parcel[i])) && reaches([[x[i], y[i]]], r[i] * 1.5)) trees.push(i);
    }
    ctx.lineJoin = "round";
    if (parcels.size > 0) drawParcels(ctx, [...parcels].sort((a, b) => a - b).map((i) => plan.parcels[i]), pal, mode, held.k);
    if (lots.length > 0) {
      if (whole) { this.drawGround(ctx, lots, pal, mode, held.k); this.cutWater(ctx, held, part ?? held.box); }
      drawHouses(ctx, lots, pal, mode, held.k);
    }
    trees.sort((a, b) => a - b);
    for (const i of trees) this.trees.stamp(ctx, x[i], y[i], r[i], i, fir[i] === 1);
    return SQUARE + lots.length + FIELD * parcels.size + TREE * trees.length;
  }

  /** Takes the river and the sea out of the ground just laid, which is drawn a little wider than it is. */
  private cutWater(ctx: Ctx, held: Held, b: Box): void {
    const near = this.tilesIn(b, 1), { biome, flow } = this.world;
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = ctx.fillStyle = "#000";
    ctx.lineCap = "round";
    if (near.some((t) => flow[t] > 0)) for (const [w, p] of byWidth(this.plan.streams, (s, i) => Math.max(s.wide[i], 1.1 / held.k), seesIn(b))) { ctx.lineWidth = w + 0.04; ctx.stroke(p); }
    if (near.some((t) => biome[t] <= LAKE)) {
      const sea = loopsPath(this.plan.shore);
      sea.rect(-9, -9, this.world.cols + 18, this.world.rows + 18);
      ctx.fill(sea, "evenodd");
    }
    ctx.globalCompositeOperation = "source-over";
  }

  /** The lots themselves: earth trodden bare between the houses, gardens where there is room for them. */
  private drawGround(ctx: Ctx, lots: readonly Lot[], pal: MapPalette, mode: MapMode, k: number): void {
    const earth = new Batch(), wide = new Batch(), yard = new Batch(), garden = new Batch(), rows = new Batch(), { village } = this.plan;
    for (const l of lots) {
      if (!village) (l.kind === "garden" ? earth : wide).add(l.ground);
      if (l.kind === "yard") yard.of(l.tile).add(l.ground);
      if (l.kind !== "garden") continue;
      garden.of(l.tile).add(l.ground);
      if (k < 34 || (!village && l.tone < 0.6)) continue;
      furrows(rows.of(l.tile).path, l.ground, Math.atan2(l.ground[1][1] - l.ground[0][1], l.ground[1][0] - l.ground[0][0]), 0.045, 0.02);
    }
    // Drawn a street wider than they are, so the ground between two lots is trodden too.
    ctx.strokeStyle = ctx.fillStyle = cssOf(pal.street);
    ctx.lineWidth = 0.16;
    earth.stroke(ctx);
    earth.fill(ctx);
    ctx.lineWidth = 0.36;
    wide.stroke(ctx);
    wide.fill(ctx);
    ctx.fillStyle = cssOf(village ? pal.street : mixRgb(pal.street, pal.shade, mode === "ink" ? 0 : 0.1), village ? 0.45 : 1);
    yard.fill(ctx);
    ctx.fillStyle = cssOf(pal.garden, village ? 0.95 : 0.85);
    garden.fill(ctx);
    ctx.strokeStyle = cssOf(mode === "ink" ? pal.ink : pal.hedge, 0.75);
    ctx.lineWidth = Math.min(0.022, 1 / k);
    if (k >= 20) garden.stroke(ctx);
    rows.stroke(ctx);
  }

  // ─── Walls and great buildings ──────────────────────────────────────────────

  private paintTops(ctx: Ctx, { k }: Held, { year, mode, whole }: TownScene): void {
    const pal = MAP_PALETTE[mode], up = this.standing(year);
    for (const w of this.plan.walls) if (w.built <= year) drawWall(ctx, w, w.until !== null && w.until <= year, pal, k);
    this.plan.landmarks.forEach((l, i) => { if (up[i]) drawLandmark(ctx, l, pal, mode, k, whole); });
  }
}

/** Whether a step of a line comes near a box. */
const seesIn = (b: Box) => (p: Pt, q: Pt): boolean => Math.max(p[0], q[0]) > b.x0 - 1 && Math.min(p[0], q[0]) < b.x1 + 1 && Math.max(p[1], q[1]) > b.y0 - 1 && Math.min(p[1], q[1]) < b.y1 + 1;

interface Show { up: readonly boolean[]; fields: number; owner: Uint16Array }

/** Lines across a convex shape, one every `step`, kept `clear` of its edge. */
export function furrows(into: Path2D, shape: readonly Pt[], angle: number, step: number, clear: number): void {
  const c = Math.cos(angle), s = Math.sin(angle);
  let lo = Infinity, hi = -Infinity;
  for (const [x, y] of shape) { const v = y * c - x * s; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let v = lo + step * 0.7; v < hi - step * 0.3; v += step) {
    let u0 = Infinity, u1 = -Infinity;
    for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
      const a = shape[j][1] * c - shape[j][0] * s - v, b = shape[i][1] * c - shape[i][0] * s - v;
      if (a > 0 === b > 0) continue;
      const t = a / (a - b), x = shape[j][0] + (shape[i][0] - shape[j][0]) * t, y = shape[j][1] + (shape[i][1] - shape[j][1]) * t, u = x * c + y * s;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
    }
    if (u1 - u0 <= 2 * clear) continue;
    into.moveTo((u0 + clear) * c - v * s, (u0 + clear) * s + v * c);
    into.lineTo((u1 - clear) * c - v * s, (u1 - clear) * s + v * c);
  }
}

/** Plowed ground, each field a color, its furrows and the hedge round it. `per` is a hex width in the shapes' own measure. */
export function drawParcels(ctx: Ctx, parcels: readonly Pick<Parcel, "shape" | "angle" | "crop">[], pal: MapPalette, mode: MapMode, k: number, per = 1): void {
  const ground = new ByColor(), lines = new Batch(), edge = new Batch(), px = 1 / k;
  for (const [i, p] of parcels.entries()) { ground.of(cssOf(pal.soil[p.crop % pal.soil.length], mode === "ink" ? 1 : 0.92)).add(p.shape); edge.of(i).add(p.shape); }
  ground.fill(ctx);
  const step = Math.max(0.085 * per, 3.4 * px);
  for (const [i, p] of parcels.entries()) if (p.crop !== 3 || mode === "ink") furrows(lines.of(i).path, p.shape, p.angle, step, 0.05 * per);
  ctx.lineCap = "round";
  ctx.strokeStyle = cssOf(mode === "ink" ? pal.ink : pal.shade, mode === "ink" ? 0.55 : 0.26);
  ctx.lineWidth = Math.min(0.03 * per, 0.9 * px);
  lines.stroke(ctx);
  const hedge = Math.max(0.055 * per, 1.1 * px);
  ctx.strokeStyle = cssOf(pal.hedge, mode === "ink" ? 1 : 0.9);
  ctx.lineWidth = hedge;
  // Dots, so near each other that they read as bushes in a row.
  if (hedge * k > 2.2) ctx.setLineDash([0, hedge * 1.15]);
  edge.stroke(ctx);
  ctx.setLineDash([]);
}

function drawHouses(ctx: Ctx, lots: readonly Lot[], pal: MapPalette, mode: MapMode, k: number): void {
  const roofs = new ByColor(), dark = new ByColor(), shadow = new Batch(), edges = new Batch(), ridges = new Batch(), ink = mode === "ink";
  const roofOf = (l: Lot): Rgb => {
    // Neighbors roof alike; now and then one doesn't.
    const pick = l.tone < 0.72 ? hash(Math.floor(l.tile / 2), 95) : hash(l.tile, Math.floor(l.tone * 200)), i = pick < 0.46 ? 0 : pick < 0.74 ? 1 : pick < 0.88 ? 2 : pick < 0.95 ? 4 : 3;
    return mixRgb(pal.roofs[i], pal.lit, ink || k < 16 ? 0 : Math.floor(l.tone * 3) * 0.05);
  };
  for (const l of lots) for (const part of l.wing ? [l.wing, l.house] : [l.house]) {
    if (!part) continue;
    const roof = roofOf(l);
    roofs.of(cssOf(roof)).add(part);
    if (k >= 11) edges.of(l.tile).add(part);
    if (k >= 16 && !ink) shadow.of(l.tile).add(part, 0.022, 0.028);
    if (k < 24) continue;
    // Along its longer way, half way across.
    const mid = (i: number): Pt => { const p = part[i], q = part[(i + 1) % 4]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; }, first = dist(part[0], part[1]) >= dist(part[1], part[2]) ? 1 : 0;
    const a = mid(first), b = mid(first + 2), len = Math.max(1e-6, dist(a, b));
    let nx = (b[1] - a[1]) / len, ny = (a[0] - b[0]) / len;
    if (nx * 0.64 + ny * 0.77 > 0) { nx = -nx; ny = -ny; }
    // The side away from the light.
    const away: Cell | null = clip({ at: part, side: [0, 0, 0, 0] }, nx, ny, nx * a[0] + ny * a[1], 0);
    if (away) { if (ink) furrows(ridges.of(l.tile).path, away.at, Math.atan2(ny, nx), 0.024, 0.004); else dark.of(cssOf(mixRgb(roof, pal.shade, 0.26))).add(away.at); }
    if (k < 44) continue;
    trace(ridges.of(l.tile).path, [a, b]);
    if (!ink) furrows(ridges.of(l.tile).path, part, Math.atan2(ny, nx), 0.05, 0.012);
  }
  ctx.fillStyle = cssOf(pal.shade, 0.3);
  shadow.fill(ctx);
  roofs.fill(ctx);
  dark.fill(ctx);
  ctx.lineCap = "butt";
  ctx.strokeStyle = cssOf(ink ? pal.ink : pal.shade, ink ? 0.7 : 0.3);
  ctx.lineWidth = Math.min(0.012, 0.8 / k);
  ridges.stroke(ctx);
  ctx.strokeStyle = cssOf(ink ? pal.ink : pal.shade, ink ? 1 : clamp(0.35 + (k - 11) / 30, 0.35, 0.85));
  ctx.lineWidth = Math.min(0.03, (k < 16 ? 0.55 : 0.9) / k);
  edges.stroke(ctx);
}

function drawWall(ctx: Ctx, w: TownWall, old: boolean, pal: MapPalette, k: number): void {
  const p = new Path2D(), px = 1 / k, thick = Math.max(0.15, 2.4 * px), rim = Math.max(0.035, 1.1 * px);
  for (const r of w.runs) trace(p, r);
  ctx.lineJoin = "round";
  if (old) {
    // What is left once a wider wall stands: stretches of it, here and there.
    ctx.lineCap = "butt";
    ctx.strokeStyle = cssOf(pal.wallRim, 0.42);
    ctx.lineWidth = thick * 0.42;
    ctx.setLineDash([0.9, 0.35, 0.4, 0.7]);
    ctx.stroke(p);
    ctx.setLineDash([]);
    return;
  }
  ctx.lineCap = "butt";
  ctx.strokeStyle = cssOf(pal.wallRim); ctx.lineWidth = thick + 2 * rim; ctx.stroke(p);
  ctx.strokeStyle = cssOf(pal.wall); ctx.lineWidth = thick; ctx.stroke(p);
  if (thick * k > 6) { ctx.strokeStyle = cssOf(pal.wallRim, 0.55); ctx.lineWidth = thick * 0.5; ctx.setLineDash([px, 0.06]); ctx.stroke(p); ctx.setLineDash([]); }
  const r = Math.max(0.17, 2.9 * px), post = (x: number, y: number, a: number, square: boolean) => {
    ctx.beginPath();
    if (square) { for (let i = 0; i < 4; i++) { const b = a + Math.PI / 4 + (i * Math.PI) / 2; ctx.lineTo(x + Math.cos(b) * r * 1.12, y + Math.sin(b) * r * 1.12); } ctx.closePath(); } else ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = cssOf(pal.wall); ctx.fill();
    ctx.strokeStyle = cssOf(pal.wallRim); ctx.lineWidth = rim; ctx.stroke();
  };
  // On a card a tower would be larger than the houses about it.
  if (k < 8) return;
  for (const [x, y] of w.towers) post(x, y, 0, false);
  const gap = Math.max(0.13, r * 0.55);
  for (const g of w.gates) {
    const c = Math.cos(g.angle), s = Math.sin(g.angle);
    ctx.strokeStyle = cssOf(pal.street);
    ctx.lineWidth = thick + 2 * rim + px;
    ctx.beginPath();
    ctx.moveTo(g.at[0] - c * gap, g.at[1] - s * gap);
    ctx.lineTo(g.at[0] + c * gap, g.at[1] + s * gap);
    ctx.stroke();
    for (const side of [-1, 1]) post(g.at[0] + c * side * (gap + r * 0.75), g.at[1] + s * side * (gap + r * 0.75), g.angle, true);
  }
}

/** A great building on its own ground, drawn as if it lay along the page and turned to lie as it does. */
function drawLandmark(ctx: Ctx, l: Landmark, pal: MapPalette, mode: MapMode, k: number, whole: boolean): void {
  if (l.kind === "gate") return;
  const [u, v] = l.size, px = 1 / k, ink = mode === "ink", line = Math.min(0.035, 1.1 * px), rim = cssOf(ink ? pal.ink : pal.shade, 0.92);
  const c = Math.cos(l.angle), s = Math.sin(l.angle);
  // Which side of a roof is away from the light, in the building's own frame.
  const down = -0.64 * s + 0.77 * c > 0 ? 1 : -1;
  ctx.save();
  ctx.translate(l.at[0], l.at[1]);
  ctx.rotate(l.angle);
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";
  const rect = (x: number, y: number, w: number, h: number, css: string | null, edge = true) => { if (css) { ctx.fillStyle = css; ctx.fillRect(x, y, w, h); } if (edge) { ctx.strokeStyle = rim; ctx.lineWidth = line; ctx.strokeRect(x, y, w, h); } };
  /** A gabled roof, its ridge along x or along y. */
  const roof = (x: number, y: number, w: number, h: number, color: Rgb, long: "x" | "y" = "x") => {
    rect(x, y, w, h, cssOf(color), false);
    if (!ink) { ctx.fillStyle = cssOf(mixRgb(color, pal.shade, 0.26)); if (long === "x") ctx.fillRect(x, down > 0 ? y + h / 2 : y, w, h / 2); else ctx.fillRect(x + w / 2, y, w / 2, h); }
    ctx.strokeStyle = rim;
    ctx.lineWidth = line * 0.7;
    ctx.beginPath();
    if (long === "x") { ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); } else { ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); }
    ctx.stroke();
    rect(x, y, w, h, null);
  };
  const dot = (x: number, y: number, r: number, css: string) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = css; ctx.fill(); ctx.strokeStyle = rim; ctx.lineWidth = line; ctx.stroke(); };
  const shade = (x: number, y: number, w: number, h: number) => { if (!ink) { ctx.fillStyle = cssOf(pal.shade, 0.28); ctx.fillRect(x + 0.03 * c + 0.03 * s, y - 0.03 * s + 0.03 * c, w, h); } };
  const court = (css: string) => { if (!whole) return; ctx.beginPath(); ctx.roundRect(-u, -v, 2 * u, 2 * v, 0.06); ctx.fillStyle = css; ctx.fill(); };
  switch (l.kind) {
    case "market":
      court(cssOf(pal.paving));
      if (k >= 20) for (let i = 0; i < 6; i++) { const x = -u * 0.66 + (i % 3) * u * 0.66, y = (i < 3 ? -1 : 1) * v * 0.52; roof(x - 0.06, y - 0.045, 0.12, 0.09, i % 2 ? pal.roofs[0] : pal.sand); }
      dot(0, 0, Math.max(0.07, 1.8 * px), cssOf(pal.water));
      break;
    case "green":
      if (whole) { ctx.beginPath(); ctx.ellipse(0, 0, u, v, 0, 0, 2 * Math.PI); ctx.fillStyle = cssOf(mixRgb(pal.garden, pal.lit, ink ? 0 : 0.12)); ctx.fill(); ctx.strokeStyle = cssOf(pal.ink, 0.35); ctx.lineWidth = px; ctx.stroke(); }
      dot(u * 0.36, -v * 0.1, 0.045, cssOf(pal.water));
      break;
    case "church":
      court(cssOf(pal.garden, 0.9));
      shade(-0.17, -0.07, 0.36, 0.14);
      roof(-0.1, -0.07, 0.28, 0.14, pal.slate);
      rect(-0.2, -0.05, 0.1, 0.1, cssOf(mixRgb(pal.slate, pal.lit, 0.2)));
      break;
    case "temple":
      court(cssOf(pal.paving));
      shade(-u * 0.72, -v * 0.26, u * 1.44, v * 0.52);
      ctx.beginPath(); ctx.arc(u * 0.62, 0, v * 0.24, -Math.PI / 2, Math.PI / 2); ctx.fillStyle = cssOf(pal.slate); ctx.fill(); ctx.strokeStyle = rim; ctx.lineWidth = line; ctx.stroke();
      roof(u * 0.06, -v * 0.66, u * 0.3, v * 1.32, pal.slate, "y");
      roof(-u * 0.62, -v * 0.26, u * 1.24, v * 0.52, pal.slate);
      for (const y of [-v * 0.26, v * 0.06]) rect(-u * 0.78, y, u * 0.2, v * 0.2, cssOf(mixRgb(pal.slate, pal.lit, 0.2)));
      dot(u * 0.21, 0, v * 0.19, cssOf(mixRgb(pal.slate, pal.lit, 0.3)));
      break;
    case "palace": {
      court(cssOf(pal.street));
      const thick = Math.max(0.09, 1.8 * px);
      ctx.strokeStyle = cssOf(pal.wallRim); ctx.lineWidth = thick + 2 * line; ctx.strokeRect(-u, -v, 2 * u, 2 * v);
      ctx.strokeStyle = cssOf(pal.wall); ctx.lineWidth = thick; ctx.strokeRect(-u, -v, 2 * u, 2 * v);
      shade(-u * 0.62, -v * 0.6, u * 1.1, v * 0.7);
      roof(-u * 0.62, -v * 0.62, u * 0.34, v * 1.16, pal.slate, "y");
      roof(-u * 0.3, -v * 0.62, u * 0.86, v * 0.44, pal.slate);
      roof(u * 0.34, -v * 0.3, u * 0.24, v * 0.7, pal.slate, "y");
      rect(-u * 0.12, -v * 0.76, u * 0.36, v * 0.46, cssOf(mixRgb(pal.slate, pal.lit, 0.25)));
      for (const x of [-u, u]) for (const y of [-v, v]) dot(x, y, Math.max(0.13, 2.2 * px), cssOf(pal.wall));
      rect(-0.09, v - thick, 0.18, 2 * thick, cssOf(pal.street));
      break;
    }
    case "quays": {
      for (let i = 0; i < 4; i++) {
        const x = -0.95 + i * 0.63, far = 0.55 + 0.3 * hash(l.place, 96 + i), w = Math.max(0.07, 1.4 * px);
        rect(x - w / 2, -far, w, far + 0.12, cssOf(pal.plank));
        if (k >= 16 && i % 2 === 0) { ctx.beginPath(); ctx.ellipse(x + 0.17, -far * 0.6, 0.065, 0.19, 0, 0, 2 * Math.PI); ctx.fillStyle = cssOf(mixRgb(pal.plank, pal.lit, ink ? 0 : 0.25)); ctx.fill(); ctx.strokeStyle = rim; ctx.lineWidth = line; ctx.stroke(); }
      }
      for (let i = 0; i < 3; i++) roof(-u + (i * 2 * u) / 3 + 0.015, 0.36 - v * 0.8, (2 * u) / 3 - 0.03, v * 1.6, pal.roofs[4], "y");
      break;
    }
    case "grain":
      court(cssOf(pal.street));
      shade(-u * 0.88, -v * 0.66, u * 1.76, v * 1.32);
      roof(-u * 0.88, -v * 0.66, u * 1.76, v * 1.32, pal.roofs[2]);
      if (k >= 16) { ctx.strokeStyle = rim; ctx.lineWidth = line * 0.6; ctx.beginPath(); for (let i = 1; i < 6; i++) { const x = -u * 0.88 + (i * u * 1.76) / 6; ctx.moveTo(x, -v * 0.66); ctx.lineTo(x, v * 0.66); } ctx.stroke(); }
      break;
    case "academy":
      court(cssOf(pal.paving));
      shade(-u * 0.86, -v * 0.86, u * 1.72, v * 1.72);
      rect(-u * 0.86, -v * 0.86, u * 1.72, v * 1.72, cssOf(pal.garden));
      roof(-u * 0.86, -v * 0.86, u * 0.38, v * 1.72, pal.slate, "y");
      roof(u * 0.48, -v * 0.86, u * 0.38, v * 1.72, pal.slate, "y");
      roof(-u * 0.86, -v * 0.86, u * 1.72, v * 0.44, pal.slate);
      roof(-u * 0.86, v * 0.42, u * 1.72, v * 0.44, pal.slate);
      break;
    case "pits":
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(-u * 0.6 + (i % 3) * u * 0.6, (i < 3 ? -0.45 : 0.45) * v, u * 0.22, v * 0.2, hash(i, 97), 0, 2 * Math.PI); ctx.fillStyle = cssOf(mixRgb(pal.garden, pal.shade, ink ? 0 : 0.25)); ctx.fill(); ctx.strokeStyle = rim; ctx.lineWidth = line; ctx.stroke(); }
      break;
  }
  ctx.restore();
}

/** Where a first look at a town goes: everything ever built and a margin round it. */
export function townView(payload: HexMapPayload, width: number, height: number): { x: number; y: number; k: number } | null {
  if (!payload.town || width <= 0 || height <= 0) return null;
  const { extent: e, village } = townSoFar(payload), m = village ? 3.6 : 4.5;
  return { x: (e.x0 + e.x1) / 2, y: (e.y0 + e.y1) / 2, k: Math.min(width / (e.x1 - e.x0 + 2 * m), height / (e.y1 - e.y0 + 2 * m), 95) };
}
