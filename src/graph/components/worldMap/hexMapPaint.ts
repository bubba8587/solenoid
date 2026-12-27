// [[C100]] chartIsAValue, [[engineering#Performance]]: a world drawn on canvas. Three sheets are kept at the view's own
// scale and laid over each other every frame: the ground, the realms, and what lies over both (slopes, mountains, rivers,
// the sea and its coast). A year's step repaints the realms' sheet around the tiles that changed hands; a pan or a zoom
// slides the sheets and redraws them once it rests. Names, towns and the pointer's marks go straight on the canvas.
//
// Everything is drawn by the triangles between three neighboring tiles' centers, never by whole hexes: a border or a coast
// inside a triangle depends on its three tiles alone, so corners round off and a triangle repaints by itself.
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import { canvasFont } from "../chartCore";
import { clamp } from "../../nodes/mathUtils";
import {
  ROW, CORNER, LAKE, NONE, Room, Territory, center, labelSpots, neighbor, peopleAt, stands, tileAt,
  type Box, type HexGrid, type HexWorld, type LabelSpot,
} from "./hexMapData";
import { MAP_PALETTE, cssOf, layerScale, mixRgb, mostPeople, realmColor, scaleShare, type MapMode, type MapPalette, type Rgb } from "./hexMapPalette";

type Ctx = CanvasRenderingContext2D;

/** The point at the middle of the drawing, in hex widths, and how many CSS pixels a hex width takes. */
export interface MapView { x: number; y: number; k: number }

/** The map's edge: a straight frame, half a row's zigzag trimmed off each side. */
export const frameOf = (g: HexGrid): Box => ({ x0: -0.25, y0: -0.42, x1: g.cols - 0.25, y1: (g.rows - 1) * ROW + 0.42 });

export interface MapScene {
  layer: HexMapLayer;
  year: number;
  selected: number | null;
  hover: number | null;
  /** The hexes' outlines, over land and water. */
  grid: boolean;
  /** The tiles under a brush, and those a stroke has just covered in the color it lays. */
  brush: readonly number[];
  stroke: { tiles: Iterable<number>; color: string } | null;
}

export interface MapSheet { width: number; height: number; dpr: number; mode: MapMode; accent: string; fscale: number }

/** Mountain, by biome number (`world/mod.rs`). */
const MOUNTAIN = 14;

const hash = (t: number, salt: number): number => {
  let h = Math.imul(t + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
};

function sheet(): { canvas: HTMLCanvasElement; ctx: Ctx } | null {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  return ctx && { canvas, ctx };
}

// ─── Triangles ─────────────────────────────────────────────────────────────────
// Strip `s` lies between row s-1 and row s, the rows just off the map standing in with their nearest tile. Its centers,
// taken alternately from the two rows, make one zigzag half a hex apart; triangle i is points i, i+1 and i+2 of it.

const points = (g: HexGrid) => 2 * (g.cols + 2);
/** Triangles in a strip. */
const across = (g: HexGrid) => points(g) - 2;
const onTop = (s: number, i: number): boolean => ((i ^ (s - 1)) & 1) === 0;
const zigX = (i: number): number => i / 2 - 1;
const zigY = (s: number, i: number): number => (onTop(s, i) ? s - 1 : s) * ROW;
const zigTile = (g: HexGrid, s: number, i: number): number =>
  clamp(onTop(s, i) ? s - 1 : s, 0, g.rows - 1) * g.cols + clamp((i >> 1) - 1, 0, g.cols - 1);

/** The triangles a tile has a corner in, those of its stand-ins off the map's edge included. */
function trianglesOf(g: HexGrid, tile: number, out: Set<number>): void {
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
const spanOf = (g: HexGrid, b: Box): Span => ({
  s0: clamp(Math.floor(b.y0 / ROW) + 1, 0, g.rows), s1: clamp(Math.floor(b.y1 / ROW) + 1, 0, g.rows),
  i0: clamp(Math.floor((b.x0 + 1) * 2) - 2, 0, across(g) - 1), i1: clamp(Math.ceil((b.x1 + 1) * 2), 0, across(g) - 1),
});

/** One triangle's corners and its middle, which is where three hexes meet. */
interface Corner { x: number; y: number }
const corner = (s: number, i: number): Corner => ({ x: zigX(i), y: zigY(s, i) });
const half = (a: Corner, b: Corner): Corner => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const third = (a: Corner, b: Corner, c: Corner): Corner => ({ x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 });
/** `p` moved `d` from `from` toward `to`, which stand one apart. */
const toward = (p: Corner, from: Corner, to: Corner, d: number): Corner => ({ x: p.x + (to.x - from.x) * d, y: p.y + (to.y - from.y) * d });
/** The three-hex corner moved so that both borders through it sit `d` nearer to `c`. */
const inward = (v: Corner, c: Corner, d: number): Corner => ({ x: v.x + (c.x - v.x) * 2 * d, y: v.y + (c.y - v.y) * 2 * d });

/** Triangles i to j of a strip as one shape. No path here is closed: a fill closes it, and Chromium's `closePath` takes
 *  longer the longer the path already is. */
function runPath(p: Path2D, s: number, i: number, j: number): void {
  const a = corner(s, i), b = corner(s, i + 1), y = corner(s, j + 1), z = corner(s, j + 2);
  p.moveTo(a.x, a.y);
  p.lineTo(b.x, b.y);
  if (j > i) {
    // Around the far end by whichever of its last two points shares a row with b.
    if (y.y === b.y) { p.lineTo(y.x, y.y); p.lineTo(z.x, z.y); } else { p.lineTo(z.x, z.y); p.lineTo(y.x, y.y); }
  } else p.lineTo(z.x, z.y);
}

const triPath = (p: Path2D, a: Corner, b: Corner, c: Corner) => { p.moveTo(a.x, a.y); p.lineTo(b.x, b.y); p.lineTo(c.x, c.y); };
/** The part of a triangle nearest `c`, its corner rounded off. */
const roundPath = (p: Path2D, c: Corner, m1: Corner, v: Corner, m2: Corner) => { p.moveTo(c.x, c.y); p.lineTo(m1.x, m1.y); p.quadraticCurveTo(v.x, v.y, m2.x, m2.y); };
const quadPath = (p: Path2D, a: Corner, b: Corner, c: Corner, d: Corner) => { p.moveTo(a.x, a.y); p.lineTo(b.x, b.y); p.lineTo(c.x, c.y); p.lineTo(d.x, d.y); };
const curve = (p: Path2D, m1: Corner, v: Corner, m2: Corner) => { p.moveTo(m1.x, m1.y); p.quadraticCurveTo(v.x, v.y, m2.x, m2.y); };

/** The land inside a span as one shape, and its shores as two lines, the sea's and the lakes'. */
function landPaths(world: HexWorld, b: Span): { land: Path2D; coast: Path2D; banks: Path2D } {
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
function blend(world: HexWorld, colors: Uint8ClampedArray, skip: (t: number) => boolean, power: number): HTMLCanvasElement | null {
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
function slopes(world: HexWorld): Float32Array {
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

// ─── The painter ───────────────────────────────────────────────────────────────

type RealmLook = "fill" | "band" | "line";
const lookOf = (layer: HexMapLayer): RealmLook => (layer === "realms" ? "fill" : layer === "terrain" ? "band" : "line");

/** A layer of numbers, drawn plainly under thin borders. */
const isData = (layer: HexMapLayer): boolean => layer !== "terrain" && layer !== "realms";

/** A path a realm, made as it is first asked for. */
class PerRealm {
  readonly paths = new Map<number, Path2D>();
  of(realm: number): Path2D { let p = this.paths.get(realm); if (!p) this.paths.set(realm, (p = new Path2D())); return p; }
}

interface Mark { x: number; y: number; r: number; capital: boolean; harbor: boolean; realm: number }
interface Name { text: string; x: number; y: number; font: string; spacing: number; align: CanvasTextAlign; alpha: number; halo: number }

/** Widths of names already measured, by font and letter spacing. */
const widths = new Map<string, number>();
function widthOf(ctx: Ctx, text: string, font: string, spacing: number): number {
  const key = `${font}|${spacing}|${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  if (widths.size > 5000) widths.clear();
  ctx.font = font;
  const w = ctx.measureText(text).width + spacing * text.length;
  widths.set(key, w);
  return w;
}

/** Text with room between its letters, on a halo. Older webviews have no letter spacing of their own. */
function drawName(ctx: Ctx, n: Name, ink: string, halo: string): void {
  ctx.font = n.font;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.globalAlpha = n.alpha;
  const spaces = typeof (ctx as { letterSpacing?: string }).letterSpacing === "string";
  const put = (draw: (t: string, x: number, y: number) => void) => {
    if (n.spacing === 0 || spaces) {
      if (spaces) ctx.letterSpacing = `${n.spacing}px`;
      ctx.textAlign = n.align;
      draw(n.text, n.align === "center" ? n.x + n.spacing / 2 : n.x, n.y);
      if (spaces) ctx.letterSpacing = "0px";
      return;
    }
    ctx.textAlign = "left";
    let x = n.x - (n.align === "center" ? widthOf(ctx, n.text, n.font, n.spacing) / 2 : 0);
    ctx.font = n.font;
    for (const ch of n.text) { draw(ch, x, n.y); x += ctx.measureText(ch).width + n.spacing; }
  };
  ctx.strokeStyle = halo;
  ctx.lineWidth = n.halo;
  put((t, x, y) => ctx.strokeText(t, x, y));
  ctx.fillStyle = ink;
  put((t, x, y) => ctx.fillText(t, x, y));
  ctx.globalAlpha = 1;
}

const PLAY_LABELS_MS = 180;

export class HexMapPainter {
  readonly territory: Territory;
  private pictures = new Map<string, HTMLCanvasElement | null>();
  private slope: Float32Array | null = null;
  private ground = sheet();
  private realms = sheet();
  private over = sheet();
  private static scratch: ReturnType<typeof sheet> = null;
  /** The realms standing this year whose names found no room, largest first. */
  unnamed: number[] = [];
  /** What the sheets hold: a part of the world at a scale, in device pixels a hex width. */
  private held: { box: Box; scale: number; k: number; ground: string; over: string } | null = null;
  private realmKey = "";
  private spots: LabelSpot[] = [];
  private spotsAt = { year: -2, time: 0 };
  private most: number;

  constructor(private readonly world: HexWorld, private payload: HexMapPayload) {
    this.territory = new Territory(world);
    this.most = mostPeople(payload.settlements);
  }

  /** The same land and history under a new payload: its names, towns or route may differ. */
  update(payload: HexMapPayload): void {
    if (payload === this.payload) return;
    if (payload.realms !== this.payload.realms) this.realmKey = "";
    this.payload = payload;
    this.most = mostPeople(payload.settlements);
    this.spotsAt = { year: -2, time: 0 };
  }

  /** Lets go of the sheets, which a browser would keep until it collected them. */
  dispose(): void {
    for (const s of [this.ground, this.realms, this.over]) if (s) s.canvas.width = s.canvas.height = 0;
    this.pictures.clear();
    this.held = null;
  }

  draw(ctx: Ctx, view: MapView, scene: MapScene, at: MapSheet, opts: { settled: boolean; playing: boolean }): void {
    const { width, height, dpr, mode } = at;
    const changed = scene.year === this.territory.year ? [] : this.territory.seek(scene.year);
    this.hold(view, scene, at, opts.settled);
    const held = this.held;
    const pal = MAP_PALETTE[mode];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (!held || !this.ground || !this.realms || !this.over) return;

    const realmKey = `${mode}|${held.scale}|${held.box.x0}|${held.box.y0}|${this.realms.canvas.width}|${lookOf(scene.layer)}`;
    if (realmKey !== this.realmKey || changed.length > 3000) { this.realmKey = realmKey; this.paintRealms(scene.layer, mode, null); }
    else if (changed.length > 0) this.paintRealms(scene.layer, mode, changed);

    // The sheets onto the canvas, on whole device pixels when the scale is their own.
    const scale = view.k * dpr;
    const fx = (x: number) => (x - view.x) * scale + (width * dpr) / 2, fy = (y: number) => (y - view.y) * scale + (height * dpr) / 2;
    const own = Math.abs(scale - held.scale) < 1e-6;
    let dx = fx(held.box.x0), dy = fy(held.box.y0);
    if (own) { dx = Math.round(dx); dy = Math.round(dy); }
    const ratio = scale / held.scale;
    const frame = frameOf(this.world);
    const rim = { x: Math.round(fx(frame.x0)), y: Math.round(fy(frame.y0)), w: Math.round(fx(frame.x1)) - Math.round(fx(frame.x0)), h: Math.round(fy(frame.y1)) - Math.round(fy(frame.y0)) };
    ctx.save();
    ctx.beginPath();
    ctx.rect(rim.x, rim.y, rim.w, rim.h);
    ctx.clip();
    ctx.imageSmoothingEnabled = !own;
    const lay = (c: HTMLCanvasElement, alpha: number) => { ctx.globalAlpha = alpha; ctx.drawImage(c, dx, dy, c.width * ratio, c.height * ratio); };
    lay(this.ground.canvas, 1);
    if (this.payload.realms.length > 0) lay(this.realms.canvas, scene.layer === "realms" ? 0.88 : scene.layer === "terrain" ? 0.85 : 0.55);
    lay(this.over.canvas, 1);
    ctx.globalAlpha = 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = (x: number) => fx(x) / dpr, sy = (y: number) => fy(y) / dpr;
    this.tileMarks(ctx, view, scene, pal, sx, sy);
    this.route(ctx, view, at.accent, pal, sx, sy);
    this.names(ctx, view, scene, at, pal, sx, sy, opts.playing);
    ctx.restore();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = cssOf(pal.ink, mode === "light" ? 0.55 : 0.28);
    ctx.lineWidth = Math.max(1, Math.round(dpr));
    const e = ctx.lineWidth / 2;
    ctx.strokeRect(rim.x + e, rim.y + e, rim.w - 2 * e, rim.h - 2 * e);
  }

  /** Has the sheets cover the view: at once where they don't reach or their scale is far off, else when it rests. */
  private hold(view: MapView, scene: MapScene, at: MapSheet, settled: boolean): void {
    const f = frameOf(this.world), scale = view.k * at.dpr;
    const hw = at.width / 2 / view.k, hh = at.height / 2 / view.k;
    const seen: Box = { x0: Math.max(f.x0, view.x - hw), y0: Math.max(f.y0, view.y - hh), x1: Math.min(f.x1, view.x + hw), y1: Math.min(f.y1, view.y + hh) };
    if (seen.x1 <= seen.x0 || seen.y1 <= seen.y0) return;
    const ground = `${scene.layer}|${at.mode}`, over = `${isData(scene.layer)}|${at.mode}|${scene.grid}`;
    const h = this.held;
    const covers = h && h.box.x0 <= seen.x0 + 0.01 && h.box.y0 <= seen.y0 + 0.01 && h.box.x1 >= seen.x1 - 0.01 && h.box.y1 >= seen.y1 - 0.01;
    const ratio = h ? scale / h.scale : 0;
    if (h && covers && (settled ? Math.abs(ratio - 1) < 1e-6 : ratio > 0.6 && ratio < 1.7)) {
      if (h.ground !== ground) { h.ground = ground; this.paintGround(scene.layer, at.mode); }
      if (h.over !== over) { h.over = over; this.paintOver(scene.layer, at.mode, scene.grid); }
      return;
    }
    const mx = hw * 0.2, my = hh * 0.2;
    const box: Box = { x0: Math.max(f.x0, seen.x0 - mx), y0: Math.max(f.y0, seen.y0 - my), x1: Math.min(f.x1, seen.x1 + mx), y1: Math.min(f.y1, seen.y1 + my) };
    this.held = { box, scale, k: view.k, ground, over };
    this.paintGround(scene.layer, at.mode);
    this.paintOver(scene.layer, at.mode, scene.grid);
  }

  /** Sizes a sheet to what is held and sets it to draw in hex widths. */
  private open(s: { canvas: HTMLCanvasElement; ctx: Ctx }): Ctx {
    const { box, scale } = this.held!;
    const W = Math.max(1, Math.ceil((box.x1 - box.x0) * scale)), H = Math.max(1, Math.ceil((box.y1 - box.y0) * scale));
    if (s.canvas.width !== W || s.canvas.height !== H) { s.canvas.width = W; s.canvas.height = H; }
    s.ctx.setTransform(1, 0, 0, 1, 0, 0);
    s.ctx.globalCompositeOperation = "source-over";
    s.ctx.globalAlpha = 1;
    s.ctx.clearRect(0, 0, W, H);
    s.ctx.setTransform(scale, 0, 0, scale, -box.x0 * scale, -box.y0 * scale);
    s.ctx.imageSmoothingEnabled = true;
    s.ctx.imageSmoothingQuality = "high";
    s.ctx.lineJoin = "round";
    return s.ctx;
  }

  private picture(key: string, make: () => HTMLCanvasElement | null): HTMLCanvasElement | null {
    if (!this.pictures.has(key)) this.pictures.set(key, make());
    return this.pictures.get(key) ?? null;
  }

  private whole(ctx: Ctx, picture: HTMLCanvasElement | null): void {
    const f = frameOf(this.world);
    if (picture) ctx.drawImage(picture, f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0);
  }

  private colorsOf(of: (t: number) => Rgb, alpha: (t: number) => number = () => 1): Uint8ClampedArray {
    const out = new Uint8ClampedArray(this.world.tiles * 4);
    for (let t = 0; t < this.world.tiles; t++) {
      const [r, g, b] = of(t);
      out[t * 4] = r; out[t * 4 + 1] = g; out[t * 4 + 2] = b; out[t * 4 + 3] = alpha(t) * 255;
    }
    return out;
  }

  private colors = new Map<string, Uint8ClampedArray>();
  /** Each tile's own color on a layer. */
  private tileColors(layer: HexMapLayer, mode: MapMode): Uint8ClampedArray {
    const key = `${layer}|${mode}`, known = this.colors.get(key);
    if (known) return known;
    const { world } = this, pal = MAP_PALETTE[mode], scale = layerScale(world, layer, mode);
    const made = scale
      ? this.colorsOf((t) => scale.color(scaleShare(scale, scale.value(t))))
      : this.colorsOf((t) => {
        const land = pal.biome[world.biome[t]] ?? pal.paper;
        if (layer === "realms") return mixRgb(pal.paper, land, 0.3);
        // A little lighter and a little darker tile by tile, as a hand would lay it.
        const n = (hash(t, 1) - 0.5) * (mode === "light" ? 9 : 7);
        return [land[0] + n, land[1] + n, land[2] + n];
      });
    this.colors.set(key, made);
    return made;
  }

  private seaColors(mode: MapMode): Uint8ClampedArray {
    const key = `sea|${mode}`, known = this.colors.get(key);
    if (known) return known;
    const { world } = this, pal = MAP_PALETTE[mode];
    const made = this.colorsOf((t) => (world.biome[t] === LAKE ? pal.lake : mixRgb(pal.shallow, pal.deep, clamp(Math.sqrt(Math.max(0, -world.elevation[t]) / 3500), 0, 1))));
    this.colors.set(key, made);
    return made;
  }

  /** How far the map has gone from a blended picture to flat tiles: by the time one is easy to pick out, it is one color. */
  private flatness(): number { return clamp((this.held!.k - 7.5) / 4, 0, 1); }

  /** The held part's tiles as flat hexes, each in its own color; the ones `skip` names left out. */
  private flatTiles(ctx: Ctx, colors: Uint8ClampedArray, skip: (t: number) => boolean, alpha: number): void {
    if (alpha <= 0) return;
    const { world } = this, b = this.held!.box, h = CORNER, q = CORNER / 2;
    // Tiles of one color (to a step no eye tells apart) go down as one path: setting a color costs more than a hex.
    const paths = new Map<number, Path2D>();
    for (let r = Math.max(0, Math.floor(b.y0 / ROW) - 1); r <= Math.min(world.rows - 1, Math.ceil(b.y1 / ROW) + 1); r++) {
      const y = r * ROW;
      for (let c = Math.max(0, Math.floor(b.x0) - 1); c <= Math.min(world.cols - 1, Math.ceil(b.x1) + 1); c++) {
        const t = r * world.cols + c, a = colors[t * 4 + 3];
        if (a < 6 || skip(t)) continue;
        const key = (((colors[t * 4] >> 2) << 18) | ((colors[t * 4 + 1] >> 2) << 12) | ((colors[t * 4 + 2] >> 2) << 6) | (a >> 2)) >>> 0;
        let p = paths.get(key);
        if (!p) paths.set(key, (p = new Path2D()));
        const x = c + (r & 1) * 0.5;
        p.moveTo(x, y - h); p.lineTo(x + 0.5, y - q); p.lineTo(x + 0.5, y + q);
        p.lineTo(x, y + h); p.lineTo(x - 0.5, y + q); p.lineTo(x - 0.5, y - q);
      }
    }
    for (const [key, p] of paths) {
      const channel = (shift: number) => ((key >>> shift) & 63) * 4 + 2;
      ctx.fillStyle = cssOf([channel(18), channel(12), channel(6)], (channel(0) >= 250 ? 255 : channel(0)) / 255 * alpha);
      ctx.fill(p);
    }
  }

  private paintGround(layer: HexMapLayer, mode: MapMode): void {
    if (!this.ground) return;
    const { world } = this, wet = (t: number) => world.biome[t] <= LAKE;
    const ctx = this.open(this.ground), colors = this.tileColors(layer, mode);
    this.whole(ctx, this.picture(`${layer}|${mode}`, () => blend(world, colors, wet, 1.6)));
    this.flatTiles(ctx, colors, wet, this.flatness());
  }

  private paintOver(layer: HexMapLayer, mode: MapMode, grid: boolean): void {
    if (!this.over || !this.held) return;
    const { world, held } = this, pal = MAP_PALETTE[mode], { k } = held;
    const px = 1 / k;
    const ctx = this.open(this.over);
    const data = isData(layer);
    const wet = (t: number) => world.biome[t] <= LAKE, dry = (t: number) => world.biome[t] > LAKE;
    const flat = this.flatness(), relief = this.reliefColors(mode);
    if (flat < 1) {
      ctx.globalAlpha = (data ? 0.55 : 1) * (1 - flat);
      this.whole(ctx, this.picture(`relief|${mode}`, () => blend(world, relief, wet, 1)));
      ctx.globalAlpha = 1;
    }
    this.flatTiles(ctx, relief, wet, flat * (data ? 0.5 : 0.85));
    if (grid) this.tileLines(ctx, pal, false);
    if (!data) this.mountains(ctx, pal, mode);
    this.rivers(ctx, pal, data ? 0.5 : 1);

    // The sea on a sheet of its own, with the land cut out of it.
    const { land, coast, banks } = landPaths(world, spanOf(world, held.box));
    const sea = (HexMapPainter.scratch ??= sheet());
    if (!sea) return;
    const w = this.open(sea);
    this.whole(w, this.picture(`sea|${mode}`, () => blend(world, this.seaColors(mode), dry, 1)));
    this.flatTiles(w, this.seaColors(mode), dry, flat);
    // Rings of paler water along the shore, as an engraver would cut them.
    w.lineCap = "round";
    const ring = clamp(3.4 * px, 0.16, 0.55);
    w.strokeStyle = cssOf(mode === "light" ? [255, 255, 255] : pal.shallow, mode === "light" ? 0.2 : 0.42);
    for (const n of [3, 2, 1]) { w.lineWidth = ring * 2 * n; w.stroke(coast); }
    if (grid) this.tileLines(w, pal, true);
    w.globalCompositeOperation = "destination-out";
    w.fill(land);
    w.globalCompositeOperation = "source-over";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sea.canvas, 0, 0);
    ctx.setTransform(held.scale, 0, 0, held.scale, -held.box.x0 * held.scale, -held.box.y0 * held.scale);
    ctx.lineCap = "round";
    ctx.strokeStyle = cssOf(pal.coast);
    ctx.lineWidth = clamp(0.9 * px, 0.03, 0.22);
    ctx.stroke(coast);
    ctx.stroke(banks);
  }

  private reliefColors(mode: MapMode): Uint8ClampedArray {
    const key = `relief|${mode}`, known = this.colors.get(key);
    if (known) return known;
    const pal = MAP_PALETTE[mode], slope = (this.slope ??= slopes(this.world));
    const made = this.colorsOf((t) => (slope[t] > 0 ? pal.lit : pal.shade), (t) => Math.abs(slope[t]) * pal.relief * (slope[t] > 0 ? 0.8 : 1));
    this.colors.set(key, made);
    return made;
  }

  /** The hexes' own outlines, on the land's sheet or the sea's, plainer as a tile grows. */
  private tileLines(ctx: Ctx, pal: MapPalette, wet: boolean): void {
    const { k } = this.held!;
    const alpha = (k < 5 ? 0 : 0.05 + 0.13 * clamp((k - 5) / 14, 0, 1)) * (wet ? 0.65 : 1);
    if (alpha === 0) return;
    const { world } = this, b = this.held!.box;
    const p = new Path2D();
    for (let r = Math.max(0, Math.floor(b.y0 / ROW) - 1); r <= Math.min(world.rows - 1, Math.ceil(b.y1 / ROW) + 1); r++) {
      for (let c = Math.max(0, Math.floor(b.x0) - 1); c <= Math.min(world.cols - 1, Math.ceil(b.x1) + 1); c++) {
        const t = r * world.cols + c;
        if (world.biome[t] <= LAKE !== wet) continue;
        const x = c + (r & 1) * 0.5, y = r * ROW;
        // Three sides a tile: its neighbors draw the rest.
        p.moveTo(x - 0.5, y - CORNER / 2);
        p.lineTo(x, y - CORNER);
        p.lineTo(x + 0.5, y - CORNER / 2);
        p.lineTo(x + 0.5, y + CORNER / 2);
      }
    }
    ctx.strokeStyle = cssOf(pal.ink, alpha);
    ctx.lineWidth = 1 / this.held!.k;
    ctx.stroke(p);
  }

  /** Small peaks over the mountains, each with its lit side and its shaded side, fewer and larger as the map draws back. */
  private mountains(ctx: Ctx, pal: MapPalette, mode: MapMode): void {
    const { world } = this, { box: b, k } = this.held!;
    const every = Math.max(1, Math.round(10 / k));
    const size = clamp(13 / k, 0.95, 4);
    const lit = new Path2D(), dark = new Path2D(), line = new Path2D();
    const peak = (x: number, y: number, s: number, lean: number) => {
      const w = s * 0.44, h = s * 0.58, top = x + lean * s;
      lit.moveTo(x - w, y); lit.lineTo(x - w * 0.42, y - h * 0.5); lit.lineTo(x - w * 0.3, y - h * 0.52); lit.lineTo(top, y - h); lit.lineTo(top + w * 0.1, y - h * 0.5); lit.lineTo(top - w * 0.06, y);
      dark.moveTo(top, y - h); dark.lineTo(x + w * 0.4, y - h * 0.5); dark.lineTo(x + w * 0.52, y - h * 0.46); dark.lineTo(x + w, y); dark.lineTo(top - w * 0.06, y); dark.lineTo(top + w * 0.1, y - h * 0.5);
      line.moveTo(x - w, y); line.lineTo(x - w * 0.42, y - h * 0.5); line.lineTo(x - w * 0.3, y - h * 0.52); line.lineTo(top, y - h); line.lineTo(x + w * 0.4, y - h * 0.5); line.lineTo(x + w * 0.52, y - h * 0.46); line.lineTo(x + w, y);
    };
    for (let r = Math.max(0, Math.floor(b.y0 / ROW) - 2); r <= Math.min(world.rows - 1, Math.ceil(b.y1 / ROW) + 2); r++) {
      if (r % every) continue;
      for (let c = Math.max(0, Math.floor(b.x0) - 2); c <= Math.min(world.cols - 1, Math.ceil(b.x1) + 2); c++) {
        if ((c + (Math.floor(r / every) & 1) * (every >> 1)) % every) continue;
        const t = r * world.cols + c;
        if (world.biome[t] !== MOUNTAIN) continue;
        const x = c + (r & 1) * 0.5, y = r * ROW, lean = (hash(t, 5) - 0.5) * 0.14;
        // Not every tile its peak, or a range reads as a pattern.
        if (k < 20 && every === 1 && hash(t, 9) < 0.32) continue;
        if (k < 20) { peak(x + (hash(t, 3) - 0.5) * 0.3 * every, y + 0.25 * size + (hash(t, 4) - 0.5) * 0.2, size * (0.75 + 0.5 * hash(t, 2)), lean); continue; }
        // Close up a tile holds a small range, its tallest in front.
        peak(x - 0.2, y + 0.04 + hash(t, 3) * 0.06, 0.4 + 0.12 * hash(t, 2), lean);
        peak(x + 0.21, y + 0.09 + hash(t, 4) * 0.05, 0.36 + 0.14 * hash(t, 6), -lean);
        peak(x + (hash(t, 7) - 0.5) * 0.12, y + 0.3, 0.52 + 0.14 * hash(t, 8), lean);
      }
    }
    const rock = pal.biome[MOUNTAIN];
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = cssOf(mixRgb(rock, pal.lit, mode === "light" ? 0.72 : 0.42));
    ctx.fill(lit);
    ctx.fillStyle = cssOf(mixRgb(rock, pal.shade, 0.5));
    ctx.fill(dark);
    ctx.strokeStyle = cssOf(mode === "light" ? pal.ink : pal.shade, mode === "light" ? 0.5 : 0.75);
    ctx.lineWidth = clamp(0.8 / k, 0.02, 0.12);
    ctx.stroke(line);
    ctx.globalAlpha = 1;
  }

  /** Each river as one smooth line through its tiles, widening with the water it carries. */
  private rivers(ctx: Ctx, pal: MapPalette, alpha: number): void {
    const { world } = this, { box: b, k } = this.held!;
    let most = 0;
    const from = this.upstream();
    for (let t = 0; t < world.tiles; t++) if (world.biome[t] > LAKE && world.flow[t] > most) most = world.flow[t];
    if (most === 0) return;
    const at = (t: number): Corner => {
      const [x, y] = center(world, t);
      return world.biome[t] <= LAKE ? { x, y } : { x: x + (hash(t, 6) - 0.5) * 0.34, y: y + (hash(t, 7) - 0.5) * 0.34 };
    };
    const BINS = 8;
    const bins = Array.from({ length: BINS }, () => new Path2D());
    const grow = clamp(Math.sqrt(k / 9), 0.75, 2.4);
    const wide = (share: number) => (0.45 + 2.3 * share) * grow;
    for (let t = 0; t < world.tiles; t++) {
      const next = world.down[t];
      if (world.flow[t] === 0 || world.biome[t] <= LAKE || next === NONE || next >= world.tiles) continue;
      const share = Math.sqrt(world.flow[t] / most);
      // Far out, the small streams would only grey the land.
      if (wide(share) < (k < 6 ? 0.62 : 0.5)) continue;
      const p1 = at(t), p2 = at(next);
      if (Math.max(p1.x, p2.x) < b.x0 - 1 || Math.min(p1.x, p2.x) > b.x1 + 1 || Math.max(p1.y, p2.y) < b.y0 - 1 || Math.min(p1.y, p2.y) > b.y1 + 1) continue;
      const before = from[t], after = world.biome[next] <= LAKE ? NONE : world.down[next];
      const p0 = before === NONE ? p1 : at(before), p3 = after === NONE || after >= world.tiles ? p2 : at(after);
      const path = bins[Math.min(BINS - 1, Math.floor(share * BINS))];
      path.moveTo(p1.x, p1.y);
      path.bezierCurveTo(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6, p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y);
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = cssOf(pal.river);
    ctx.globalAlpha = alpha;
    bins.forEach((p, i) => { ctx.lineWidth = Math.min(0.42, wide((i + 0.5) / BINS) / k); ctx.stroke(p); });
    ctx.globalAlpha = 1;
  }

  private feeder: Uint32Array | null = null;
  /** The tile that brings each river tile most of its water. */
  private upstream(): Uint32Array {
    if (this.feeder) return this.feeder;
    const { world } = this, out = new Uint32Array(world.tiles).fill(NONE);
    for (let t = 0; t < world.tiles; t++) {
      const n = world.down[t];
      if (world.flow[t] > 0 && n < world.tiles && (out[n] === NONE || world.flow[t] > world.flow[out[n]])) out[n] = t;
    }
    return (this.feeder = out);
  }

  /** The realms' sheet: all of it, or only the triangles around the tiles that changed hands. */
  private paintRealms(layer: HexMapLayer, mode: MapMode, changed: number[] | null): void {
    if (!this.realms || !this.held || this.payload.realms.length === 0) return;
    const { world, held } = this, { owner } = this.territory, { biome } = world;
    const look = lookOf(layer), px = 1 / held.k, span = spanOf(world, held.box);
    const band = look === "line" ? 0 : clamp((look === "fill" ? 2.6 : 3) * px, 0.1, 0.32);
    const whole = new PerRealm(), bands = new PerRealm();
    const lines = new Path2D(), gone = new Path2D();
    const all = changed === null;
    /** Where a holder's ground is drawn: in its color, or cleared; a cleared sheet needs no clearing. */
    const ground = (o: number): Path2D | null => (o > 0 && look === "fill" ? whole.of(o) : all ? null : gone);

    const one = (s: number, i: number) => {
      const ta = zigTile(world, s, i), tb = zigTile(world, s, i + 1), tc = zigTile(world, s, i + 2);
      const wa = biome[ta] <= LAKE, wb = biome[tb] <= LAKE, wc = biome[tc] <= LAKE;
      const dry = Number(!wa) + Number(!wb) + Number(!wc);
      if (dry === 0) return;
      const a = corner(s, i), b = corner(s, i + 1), c = corner(s, i + 2);
      const oa = owner[ta], ob = owner[tb], oc = owner[tc];
      const fill = (o: number, draw: (p: Path2D) => void) => { const p = ground(o); if (p) draw(p); };
      // Water belongs to whoever is beside it here; the sea is laid over it.
      const o = wa ? (wb ? oc : ob) : oa;
      if ((wa || oa === o) && (wb || ob === o) && (wc || oc === o)) { fill(o, (p) => triPath(p, a, b, c)); return; }
      if (dry === 2) {
        const [p, q, w, op, oq] = wa ? [b, c, a, ob, oc] : wb ? [a, c, b, oa, oc] : [a, b, c, oa, ob];
        const m = half(p, q), end = toward(m, m, w, 0.75);
        fill(op, (path) => triPath(path, p, m, w));
        fill(oq, (path) => triPath(path, q, m, w));
        for (const [me, them, mine] of [[p, q, op], [q, p, oq]] as const) if (mine > 0 && band > 0) quadPath(bands.of(mine), m, end, toward(end, them, me, band), toward(m, them, me, band));
        lines.moveTo(m.x, m.y);
        lines.lineTo(end.x, end.y);
        return;
      }
      const v = third(a, b, c);
      if (oa !== ob && ob !== oc && oa !== oc) {
        for (const [me, p, q, mine] of [[a, b, c, oa], [b, c, a, ob], [c, a, b, oc]] as const) {
          const m1 = half(me, p), m2 = half(me, q);
          fill(mine, (path) => quadPath(path, me, m1, v, m2));
          if (mine > 0 && band > 0) {
            const n1 = toward(m1, p, me, band), n = inward(v, me, band), n2 = toward(m2, q, me, band), path = bands.of(mine);
            path.moveTo(m1.x, m1.y); path.lineTo(v.x, v.y); path.lineTo(m2.x, m2.y); path.lineTo(n2.x, n2.y); path.lineTo(n.x, n.y); path.lineTo(n1.x, n1.y);
          }
          lines.moveTo(m1.x, m1.y);
          lines.lineTo(v.x, v.y);
        }
        return;
      }
      const [odd, p, q, mine, theirs] = ob === oc ? [a, b, c, oa, ob] : oa === oc ? [b, a, c, ob, oa] : [c, a, b, oc, oa];
      const m1 = half(odd, p), m2 = half(odd, q);
      fill(mine, (path) => roundPath(path, odd, m1, v, m2));
      fill(theirs, (path) => { path.moveTo(p.x, p.y); path.lineTo(m1.x, m1.y); path.quadraticCurveTo(v.x, v.y, m2.x, m2.y); path.lineTo(q.x, q.y); });
      if (band > 0) {
        for (const [holder, d] of [[mine, band], [theirs, -band]]) {
          if (holder === 0) continue;
          const n1 = toward(m1, p, odd, d), n = inward(v, odd, d), n2 = toward(m2, q, odd, d), path = bands.of(holder);
          curve(path, m1, v, m2);
          path.lineTo(n2.x, n2.y); path.quadraticCurveTo(n.x, n.y, n1.x, n1.y);
        }
      }
      curve(lines, m1, v, m2);
    };

    let ctx: Ctx;
    if (all) {
      ctx = this.open(this.realms);
      for (let s = span.s0; s <= span.s1; s++) {
        let from = -1, who = 0;
        for (let i = span.i0; i <= span.i1 + 1; i++) {
          let same = false, o = 0;
          if (i <= span.i1) {
            const ta = zigTile(world, s, i), tb = zigTile(world, s, i + 1), tc = zigTile(world, s, i + 2);
            o = owner[ta];
            same = biome[ta] > LAKE && biome[tb] > LAKE && biome[tc] > LAKE && owner[tb] === o && owner[tc] === o;
          }
          if (from >= 0 && !(same && o === who)) { if (who > 0 && look === "fill") runPath(whole.of(who), s, from, i - 1); from = -1; }
          if (same) { if (from < 0) { from = i; who = o; } } else if (i <= span.i1) one(s, i);
        }
      }
    } else {
      ctx = this.realms.ctx;
      const around = new Set<number>(), m = across(world);
      for (const t of changed) trianglesOf(world, t, around);
      for (const id of around) {
        const s = Math.floor(id / m), i = id - s * m;
        if (s >= span.s0 && s <= span.s1 && i >= span.i0 && i <= span.i1) one(s, i);
      }
    }

    const colors = (o: number) => realmColor(mode, this.payload.realms[o - 1]?.color ?? 0);
    if (!all) { ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "#000"; ctx.fill(gone); ctx.globalCompositeOperation = "source-over"; }
    for (const [o, p] of whole.paths) { ctx.fillStyle = colors(o).fill; ctx.fill(p); }
    for (const [o, p] of bands.paths) { ctx.fillStyle = colors(o).band; ctx.fill(p); }
    ctx.lineCap = "round";
    ctx.lineWidth = clamp((look === "line" ? 1.2 : 1) * px, 0.035, 0.24);
    ctx.strokeStyle = cssOf(mode === "light" || look === "line" ? MAP_PALETTE[mode].ink : MAP_PALETTE[mode].shade, look === "line" ? 0.8 : 0.72);
    ctx.stroke(lines);
  }

  private hexes(tiles: Iterable<number>, k: number, sx: (x: number) => number, sy: (y: number) => number, grow = 0): Path2D {
    const p = new Path2D(), R = CORNER * k + grow, H = 0.5 * k + grow * ROW;
    for (const t of tiles) {
      const [cx, cy] = center(this.world, t), x = sx(cx), y = sy(cy);
      p.moveTo(x, y - R); p.lineTo(x + H, y - R / 2); p.lineTo(x + H, y + R / 2);
      p.lineTo(x, y + R); p.lineTo(x - H, y + R / 2); p.lineTo(x - H, y - R / 2); p.closePath();
    }
    return p;
  }

  private tileMarks(ctx: Ctx, view: MapView, scene: MapScene, pal: MapPalette, sx: (x: number) => number, sy: (y: number) => number): void {
    if (scene.stroke) { ctx.fillStyle = scene.stroke.color; ctx.globalAlpha = 0.62; ctx.fill(this.hexes(scene.stroke.tiles, view.k, sx, sy, 0.3)); ctx.globalAlpha = 1; }
    if (scene.brush.length > 0) {
      const inside = new Set(scene.brush), rim = new Path2D(), k = view.k;
      for (const t of scene.brush) {
        const [cx, cy] = center(this.world, t), x = sx(cx), y = sy(cy);
        for (let s = 0; s < 6; s++) {
          if (inside.has(neighbor(this.world, t, s))) continue;
          const a = (Math.PI / 3) * -s + Math.PI / 6, b = a - Math.PI / 3;
          rim.moveTo(x + Math.cos(a) * CORNER * k, y + Math.sin(a) * CORNER * k);
          rim.lineTo(x + Math.cos(b) * CORNER * k, y + Math.sin(b) * CORNER * k);
        }
      }
      ctx.lineCap = "round";
      ctx.strokeStyle = cssOf(pal.halo, 0.9); ctx.lineWidth = 4; ctx.stroke(rim);
      ctx.strokeStyle = cssOf(pal.ink); ctx.lineWidth = 1.5; ctx.stroke(rim);
    } else if (scene.hover !== null && view.k >= 6) {
      ctx.strokeStyle = cssOf(pal.ink, 0.65);
      ctx.lineWidth = 1.25;
      ctx.stroke(this.hexes([scene.hover], view.k, sx, sy));
    }
    if (scene.selected !== null) {
      const grow = Math.max(0, 5 - view.k * 0.5);
      const ring = this.hexes([scene.selected], view.k, sx, sy, grow);
      ctx.lineJoin = "round";
      ctx.strokeStyle = cssOf(pal.halo); ctx.lineWidth = 5; ctx.stroke(ring);
      ctx.strokeStyle = cssOf(pal.ink); ctx.lineWidth = 2; ctx.stroke(ring);
    }
  }

  private route(ctx: Ctx, view: MapView, accent: string, pal: MapPalette, sx: (x: number) => number, sy: (y: number) => number): void {
    const way = this.payload.route;
    if (!way || way.length < 2) return;
    const at = way.filter((t) => t >= 0 && t < this.world.tiles).map((t) => { const [x, y] = center(this.world, t); return { x: sx(x), y: sy(y) }; });
    const p = new Path2D();
    at.forEach((q, i) => { if (i === 0) p.moveTo(q.x, q.y); else if (i === at.length - 1) p.lineTo(q.x, q.y); else { const m = half(q, at[i + 1]); p.quadraticCurveTo(q.x, q.y, m.x, m.y); } });
    const w = clamp(view.k * 0.22, 2, 5);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = cssOf(pal.halo, 0.9); ctx.lineWidth = w + 3; ctx.stroke(p);
    ctx.strokeStyle = accent; ctx.lineWidth = w; ctx.setLineDash([w * 2.4, w * 2]); ctx.stroke(p); ctx.setLineDash([]);
    for (const q of [at[0], at[at.length - 1]]) {
      ctx.beginPath(); ctx.arc(q.x, q.y, w * 1.4, 0, 2 * Math.PI);
      ctx.fillStyle = cssOf(pal.halo); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = Math.max(2, w * 0.7); ctx.stroke();
    }
  }

  /** The names' places for this year, worked out again at most a few times a second while the years run. */
  private placeNames(year: number, playing: boolean): LabelSpot[] {
    const now = performance.now();
    if (this.spotsAt.year === year || (playing && now - this.spotsAt.time < PLAY_LABELS_MS)) return this.spots;
    const keep = Math.abs(year - this.spotsAt.year) <= 60 ? new Map(this.spots.map((s) => [s.realm, s])) : undefined;
    this.spots = labelSpots(this.world, this.territory.owner, this.payload.realms.length, keep);
    this.spotsAt = { year, time: now };
    return this.spots;
  }

  private names(ctx: Ctx, view: MapView, scene: MapScene, at: MapSheet, pal: MapPalette, sx: (x: number) => number, sy: (y: number) => number, playing: boolean): void {
    const { payload, world } = this, { k } = view, { width, height, fscale } = at;
    const data = isData(scene.layer);
    const room = new Room();
    const names: Name[] = [], marks: Mark[] = [];
    const f = frameOf(world);
    const edge: Box = { x0: Math.max(0, sx(f.x0)) + 2, y0: Math.max(0, sy(f.y0)) + 1, x1: Math.min(width, sx(f.x1)) - 2, y1: Math.min(height, sy(f.y1)) - 1 };
    const onSheet = (x: number, y: number, m = 0) => x > edge.x0 - m && y > edge.y0 - m && x < edge.x1 + m && y < edge.y1 + m;
    const boxOf = (x: number, y: number, w: number, h: number): Box => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
    const zoom = clamp(Math.sqrt(k / 8), 0.85, 1.5);

    const spaced = (text: string, x: number, y: number, room_: number, tall: number, weight: number, alpha: number): boolean => {
      const unit = widthOf(ctx, text, canvasFont(weight, 10, "sans", ctx.canvas), 1.6) / 10;
      const least = (small ? 8 : 9) * fscale;
      const px = Math.min((room_ * 0.9) / unit, tall, 30 * fscale);
      let size = Math.floor(px * 2) / 2, spacing = size * 0.16;
      if (size < least) {
        // Set tight at its smallest, a name may run a little over its ground's edge.
        size = least; spacing = 0;
        if (widthOf(ctx, text, canvasFont(weight, size, "sans", ctx.canvas), 0) > room_ * 1.25 || tall < 7) return false;
      }
      const font = canvasFont(weight, size, "sans", ctx.canvas);
      const w = widthOf(ctx, text, font, spacing), box = boxOf(x, y, w + 4, size * 1.15);
      if (!onSheet(x, y, w / 2) || !room.free(box)) return false;
      room.take(box);
      names.push({ text, x, y, font, spacing, align: "center", alpha, halo: Math.max(2.5, size * 0.22) });
      return true;
    };

    // By tile. The seat is the realm's last one, so it is starred only while the realm holds it.
    const capitals = new Map<number, number>();
    payload.realms.forEach((r, i) => { if (stands(r, scene.year) && this.territory.owner[r.capital] === i + 1) capitals.set(r.capital, i + 1); });
    const towns = payload.settlements.map((s) => ({ s, people: peopleAt(s, scene.year, payload.censusEvery) }))
      .filter((t) => t.people > 0 && t.s.tile < world.tiles)
      .sort((a, b) => Number(capitals.has(b.s.tile)) - Number(capitals.has(a.s.tile)) || b.people - a.people);
    // On a small map the realms' names come first; on a larger one a capital's mark is kept clear of them.
    const small = k < 5;
    const unnamed: number[] = [];
    if (!small) for (const t of towns) {
      if (!capitals.has(t.s.tile)) break;
      const [cx, cy] = center(world, t.s.tile);
      room.take(boxOf(sx(cx), sy(cy), 9 * zoom, 9 * zoom));
    }

    if (payload.realms.length > 0 && !data) {
      for (const s of this.placeNames(scene.year, playing)) {
        const r = payload.realms[s.realm - 1];
        if (!r) continue;
        const text = r.name.toLocaleUpperCase(), x = sx(s.x), y = sy(s.y), step = Math.max(6, Math.min(14, k));
        const alpha = scene.layer === "realms" ? 0.92 : 0.86;
        // Beside a capital's mark in the way, wherever the realm still lies under the whole name.
        const holds = (cx: number, cy: number, w: number) => [-0.5, -0.25, 0, 0.25, 0.5].every((f) => {
          const t = tileAt(world, view.x + (cx + f * w - width / 2) / k, view.y + (cy - height / 2) / k);
          return t >= 0 && this.territory.owner[t] === s.realm;
        });
        if (spaced(text, x, y, s.width * k, s.depth * k * 1.25, 650, alpha)) continue;
        let put = false;
        search: for (const share of [0.9, 0.65, 0.45]) {
          const w = s.width * k * share;
          for (let ring = 1; ring <= 5; ring++) for (const [ox, oy] of [[0, -1], [0, 1], [1, 0], [-1, 0], [0.7, -0.7], [0.7, 0.7], [-0.7, -0.7], [-0.7, 0.7]]) {
            const cx = x + ox * ring * step * 1.6, cy = y + oy * ring * step;
            if (holds(cx, cy, w) && spaced(text, cx, cy, w, s.depth * k, 650, alpha)) { put = true; break search; }
          }
        }
        if (!put) unnamed.push(s.realm);
      }
    } else if (payload.realms.length === 0) {
      for (const l of payload.lands) {
        const [x, y] = center(world, l.tile);
        const across_ = Math.sqrt(l.tiles) * k;
        spaced(l.name.toLocaleUpperCase(), sx(x), sy(y), across_ * 1.05, across_ * 0.3, 600, 0.78);
      }
    }

    this.unnamed = unnamed;
    let labels = small ? 4 : Math.max(3, Math.round((width * height) / (data ? 26000 : 9500)));
    let dots = small ? capitals.size : Math.max(6, Math.round((width * height) / 2600));
    for (const t of towns) {
      if (dots <= 0) break;
      const capital = capitals.has(t.s.tile);
      if (data && !capital) break;
      const [cx, cy] = center(world, t.s.tile), x = sx(cx), y = sy(cy);
      if (!onSheet(x, y, 8)) continue;
      const r = (capital ? (small ? 2.4 : 3.4) : 1.35 + 2.2 * Math.sqrt(t.people / Math.max(1, this.most))) * zoom * Math.sqrt(fscale);
      const own = boxOf(x, y, 2 * r + 3, 2 * r + 3);
      if ((!capital || small) && !room.free(own)) continue;
      room.take(own);
      dots--;
      marks.push({ x, y, r, capital, harbor: t.s.harbor, realm: capitals.get(t.s.tile) ?? 0 });
      if (labels <= 0) continue;
      const size = (capital ? 11 : 10) * fscale * clamp(zoom, 0.9, 1.2);
      const font = canvasFont(capital ? 600 : 450, size, "sans", ctx.canvas), w = widthOf(ctx, t.s.name, font, 0);
      const gap = r + 3;
      const places: [number, number, CanvasTextAlign, Box][] = [
        [x + gap, y, "left", { x0: x + gap, y0: y - size / 2, x1: x + gap + w, y1: y + size / 2 }],
        [x - gap - w, y, "left", { x0: x - gap - w, y0: y - size / 2, x1: x - gap, y1: y + size / 2 }],
        [x, y - gap - size / 2, "center", boxOf(x, y - gap - size / 2, w, size)],
        [x, y + gap + size / 2, "center", boxOf(x, y + gap + size / 2, w, size)],
      ];
      const spot = places.find(([, , , b]) => b.x0 > edge.x0 && b.x1 < edge.x1 && b.y0 > edge.y0 && b.y1 < edge.y1 && room.free(b));
      if (!spot) continue;
      room.take(spot[3]);
      labels--;
      names.push({ text: t.s.name, x: spot[0], y: spot[1], font, spacing: 0, align: spot[2], alpha: 1, halo: 2.6 * Math.sqrt(fscale) });
    }

    for (const m of marks) drawMark(ctx, m, pal);
    const ink = cssOf(pal.ink), halo = cssOf(pal.halo, 0.78);
    for (const n of names) drawName(ctx, n, ink, halo);
  }
}

/** A capital is a star in a ring, a harbor an open ring, any other town a dot. */
export function drawMark(ctx: Ctx, m: { x: number; y: number; r: number; capital: boolean; harbor: boolean }, pal: MapPalette): void {
  const { x, y, r } = m;
  const disc = (radius: number, css: string) => { ctx.beginPath(); ctx.arc(x, y, radius, 0, 2 * Math.PI); ctx.fillStyle = css; ctx.fill(); };
  const ink = cssOf(pal.mark), ring = cssOf(pal.markRing);
  if (m.capital) {
    disc(r + 2, ring);
    disc(r + 0.9, ink);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.4 : r * 0.98;
      if (i === 0) ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d); else ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fillStyle = ring;
    ctx.fill();
    return;
  }
  disc(r + 1.1, ring);
  disc(r, ink);
  if (m.harbor) disc(r * 0.5, ring);
}
