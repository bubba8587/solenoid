// [[C100]] chartIsAValue, [[engineering#Performance]]: a world drawn on canvas. Three sheets are kept at the view's own
// scale and laid over each other every frame: the ground, the realms, and what lies over both (slopes, mountains, rivers,
// the sea and its coast). A year's step repaints the realms' sheet around the tiles that changed hands; a pan or a zoom
// slides the sheets and redraws them once it rests. Roads and names have sheets of their own (`hexMapNames.ts`); the
// pointer's marks go straight on the canvas.
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import { clamp } from "../../nodes/mathUtils";
import { ROW, CORNER, LAKE, NONE, Territory, center, neighbor, pastEdge, type Box, type HexWorld } from "./hexMapData";
import {
  across, blend, contour, corner, curve, frameOf, half, hash, inward, landPaths, loopsPath, quadPath, roundPath, runPath, sheet, slopes, spanOf, third, toward, triPath,
  trianglesOf, zigTile, type Corner,
} from "./hexMapShapes";
import { TREES_FROM, clearTiles, drawFields, fieldTiles, woodsOf } from "./hexMapWorks";
import { WOODED, firs } from "./townPlan";
import { TownPainter } from "./townPaint";
import { paintPlan } from "./hexMapPlan";
import { hexAbove, type HexesAbove } from "./worldLevels";
import { byWidth, streamsOf } from "./waterways";
import type { Pt } from "./polygons";
import { TreeMarks } from "./treeMarks";
import type { KeptMark } from "./kept";
import type { QuestMark } from "./worldQuests";
import { MapNames } from "./hexMapNames";
import { MAP_PALETTE, cssOf, isData, layerScale, mixRgb, realmColor, scaleShare, type MapMode, type MapPalette, type RealmColor, type Rgb } from "./hexMapPalette";

type Ctx = CanvasRenderingContext2D;

/** The point at the middle of the drawing, in hex widths, and how many CSS pixels a hex width takes. */
export interface MapView { x: number; y: number; k: number }


/** What is drawn besides the land, its borders and its names. */
export interface MapShow {
  /** The hexes' outlines, over land and water. */
  grid: boolean;
  finds: boolean;
  fields: boolean;
  goods: boolean;
  /** The world's own hexes, over a map cut from it. */
  hexes: boolean;
  /** On a floor plan, what the players haven't found. */
  secrets: boolean;
  /** Black on white, for a printer. */
  ink: boolean;
  /** A scale bar low on the right. */
  scale: boolean;
  /** Land and borders alone, no name or mark: an inset. */
  bare: boolean;
}
export const SHOWN: MapShow = { grid: true, finds: true, fields: true, goods: false, hexes: true, secrets: false, ink: false, scale: false, bare: false };

export interface MapScene {
  layer: HexMapLayer;
  year: number;
  selected: number | null;
  hover: number | null;
  show: MapShow;
  /** The hexes of the map above, and the realm a country's map is of, by its place counted from 1. */
  above: HexesAbove | null;
  country: number;
  /** A way to somewhere, first tile to last. */
  way: readonly number[] | null;
  /** What is kept from the world, each to wear a pin. */
  kept?: readonly KeptMark[];
  /** Where something is asked for, while quests are what the panel shows. */
  quests?: readonly QuestMark[];
  /** The tiles under a brush, and those a stroke has just covered in the color it lays. */
  brush: readonly number[];
  stroke: { tiles: Iterable<number>; color: string } | null;
}

export interface MapSheet { width: number; height: number; dpr: number; mode: MapMode; accent: string; fscale: number; /** Parts no name may lie on. */ reserve?: readonly Box[]; /** Whose typeface the names take: the canvas on the page. */ within: Element }

/** What a map shows at first: a town's streets and a building's walls need no hexes to be read by, but a building's are its
 *  measure. */
export const shownOn = (p: Pick<HexMapPayload, "town">): MapShow => (p.town ? SHOWN_IN_TOWN : SHOWN);
const SHOWN_IN_TOWN: MapShow = { ...SHOWN, grid: false };

/** Pixels a tile from which roads are drawn: smaller, they are scratches. */
const ROADS_FROM = 5;

/** The accent's stand-in on a printed page. */
const INKED = cssOf(MAP_PALETTE.ink.ink);

/** Biomes by number (`world/mod.rs`). */
const MOUNTAIN = 14, GRASS = 6, DESERT = 11, WETLAND = 13, ICE = 3;

// ─── The painter ───────────────────────────────────────────────────────────────

/** A faith's country has no border of its own drawn: the realms' are, over it. */
type RealmLook = "fill" | "band" | "line" | "faith";
const lookOf = (layer: HexMapLayer): RealmLook => (layer === "realms" ? "fill" : layer === "terrain" ? "band" : "line");

/** A path a realm, made as it is first asked for. */
class PerRealm {
  readonly paths = new Map<number, Path2D>();
  of(realm: number): Path2D { let p = this.paths.get(realm); if (!p) this.paths.set(realm, (p = new Path2D())); return p; }
}

export class HexMapPainter {
  readonly territory: Territory;
  readonly names: MapNames;
  private pictures = new Map<string, HTMLCanvasElement | null>();
  private slope: Float32Array | null = null;
  private ground = sheet();
  private realms = sheet();
  private over = sheet();
  /** What is believed where, and the sheet it is drawn on. */
  private readonly beliefs: Territory | null;
  private faiths = sheet();
  private faithKey = "";
  private static scratch: ReturnType<typeof sheet> = null;
  /** What the sheets hold: a part of the world at a scale, in device pixels a hex width. */
  private held: { box: Box; scale: number; k: number; ground: string; over: string } | null = null;
  private realmKey = "";
  private ways = sheet();
  /** Fields, and the tiles they are drawn on. */
  private works = sheet();
  private workKey = "";
  private workYear = -1;
  private worked = new Set<number>();
  private readonly trees = new TreeMarks();
  private woods = sheet();
  private woodKey = "";
  /** The fields the woods were last drawn round. */
  private cleared: ReadonlySet<number> = new Set();
  /** A town's streets, houses and walls, on sheets of their own. */
  private town: TownPainter | null = null;
  private wayKey = "";
  /** The years a road is built or lost, in order. */
  private wayYears: number[] | null = null;
  private townTiles: Set<number> | null = null;

  constructor(private readonly world: HexWorld, private payload: HexMapPayload) {
    this.territory = new Territory(world);
    this.beliefs = world.belief && new Territory(world.belief);
    this.names = new MapNames(world, payload);
  }

  /** The same land and history under a new payload: its names, towns or route may differ. */
  update(payload: HexMapPayload): void {
    if (payload === this.payload) return;
    this.realmKey = this.faithKey = this.wayKey = this.workKey = this.woodKey = "";
    this.wayYears = this.townTiles = null;
    this.payload = payload;
    if (this.town) { this.town.dispose(); this.town = null; }
    this.names.update(payload);
  }

  /** Lets go of the sheets, which a browser would keep until it collected them. */
  dispose(): void {
    for (const s of [this.ground, this.realms, this.faiths, this.over, this.ways, this.works, this.woods, HexMapPainter.scratch]) if (s) s.canvas.width = s.canvas.height = 0;
    this.town?.dispose();
    this.names.dispose();
    this.pictures.clear();
    this.held = null;
  }

  /** One frame. True when the names were left as they stood a moment ago, to be brought up in a later one. */
  draw(ctx: Ctx, view: MapView, scene: MapScene, on: MapSheet, opts: { settled: boolean; playing: boolean; /** How much past the view the sheets reach, for a pan to slide into. */ margin?: number; /** A town's houses may come a few frames after the land, and lag a year on the move (`unfinished`). */ patient?: boolean }): boolean {
    const at: MapSheet = scene.show.ink ? { ...on, mode: "ink", accent: INKED } : on, { width, height, dpr, mode } = at;
    const changed = scene.year === this.territory.year ? [] : this.territory.seek(scene.year);
    const beliefs = scene.layer === "faiths" ? this.beliefs : null, turned = beliefs && beliefs.year !== scene.year ? beliefs.seek(scene.year) : [];
    const lettered = beliefs?.owner ?? this.territory.owner;
    this.names.moved(beliefs ? turned : changed, lettered);
    this.hold(view, scene, at, opts.settled, opts.margin ?? 0.2);
    const held = this.held;
    const pal = MAP_PALETTE[mode];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (!held || !this.ground || !this.realms || !this.over) return false;

    const bareTown = !!this.payload.town && scene.layer === "terrain", realmKey = `${mode}|${held.scale}|${held.box.x0}|${held.box.y0}|${this.realms.canvas.width}|${lookOf(scene.layer)}`;
    if (bareTown) this.realmKey = "";
    else if (realmKey !== this.realmKey || changed.length > 3000) { this.realmKey = realmKey; this.paintRealms(scene.layer, mode, null); }
    else if (changed.length > 0) this.paintRealms(scene.layer, mode, changed);
    if (beliefs && this.faiths) {
      const key = `${mode}|${held.scale}|${held.box.x0}|${held.box.y0}|${held.box.x1}|${held.box.y1}`, afresh = key !== this.faithKey || turned.length > 3000;
      this.faithKey = key;
      if (afresh || turned.length > 0) this.paintHolders(this.faiths, beliefs.owner, (o) => realmColor(mode, this.payload.faiths?.[o - 1]?.color ?? 0), "faith", mode, afresh ? null : turned);
    }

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
    const plan = !!this.payload.plan, town = this.townPainter();
    lay(this.ground.canvas, 1);
    // Whose district is whose is on the layer for it: a town as it looks is houses and streets.
    if (beliefs && this.faiths) lay(this.faiths.canvas, 0.88);
    if (this.payload.realms.length > 0 && !plan && !bareTown) lay(this.realms.canvas, scene.layer === "realms" ? 0.88 : scene.layer === "terrain" ? 0.85 : beliefs ? 0.75 : 0.55);
    if (this.paintWorks(scene, mode) && this.works) lay(this.works.canvas, scene.layer === "terrain" ? 0.85 : 0.4);
    if (!plan) lay(this.over.canvas, 1);
    if (this.paintWoods(scene, mode) && this.woods) lay(this.woods.canvas, 1);
    if (town) for (const c of town.sheets(held, { year: scene.year, mode, whole: scene.layer === "terrain", fields: scene.show.fields }, this.territory.owner, changed, (s) => this.open(s), !opts.patient ? "all" : opts.playing ? "moving" : "resting")) lay(c, 1);
    else if (this.paintRoads(scene, mode) && this.ways) lay(this.ways.canvas, 1);
    ctx.globalAlpha = 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = (x: number) => fx(x) / dpr, sy = (y: number) => fy(y) / dpr;
    if (scene.country > 0) this.countryLine(ctx, view, scene.country, pal, width, height);
    // Hexes hardly larger than this map's own say nothing its grid doesn't.
    if (scene.show.hexes && scene.above && scene.above.k > 4 && !plan && !town) this.worldHexes(ctx, view, scene.above, pal, sx, sy);
    this.tileMarks(ctx, view, scene, pal, sx, sy);
    this.route(ctx, view, this.payload.route, at.accent, pal, sx, sy);
    this.route(ctx, view, scene.way, at.accent, pal, sx, sy);
    const late = !scene.show.bare && this.names.refresh(view, scene, at, lettered, opts.playing);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!scene.show.bare) ctx.drawImage(this.names.canvas, 0, 0);
    ctx.restore();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = cssOf(pal.ink, mode === "dark" ? 0.28 : 0.55);
    ctx.lineWidth = Math.max(1, Math.round(dpr));
    const e = ctx.lineWidth / 2;
    ctx.strokeRect(rim.x + e, rim.y + e, rim.w - 2 * e, rim.h - 2 * e);
    return late;
  }

  /** Whether another frame would show more of a town than the last one did. */
  get unfinished(): boolean { return this.town?.behind ?? false; }

  private townPainter(): TownPainter | null { return this.payload.town ? (this.town ??= new TownPainter(this.world, this.payload)) : null; }

  /** Has the sheets cover the view: at once where they don't reach or their scale is far off, else when it rests. */
  private hold(view: MapView, scene: MapScene, at: MapSheet, settled: boolean, margin: number): void {
    const f = frameOf(this.world), scale = view.k * at.dpr;
    const hw = at.width / 2 / view.k, hh = at.height / 2 / view.k;
    const seen: Box = { x0: Math.max(f.x0, view.x - hw), y0: Math.max(f.y0, view.y - hh), x1: Math.min(f.x1, view.x + hw), y1: Math.min(f.y1, view.y + hh) };
    if (seen.x1 <= seen.x0 || seen.y1 <= seen.y0) return;
    const ground = `${scene.layer}|${at.mode}${this.payload.plan ? `|${scene.show.grid}|${scene.show.secrets}` : ""}`, over = `${isData(scene.layer)}|${at.mode}|${scene.show.grid}`;
    const h = this.held;
    const covers = h && h.box.x0 <= seen.x0 + 0.01 && h.box.y0 <= seen.y0 + 0.01 && h.box.x1 >= seen.x1 - 0.01 && h.box.y1 >= seen.y1 - 0.01;
    const ratio = h ? scale / h.scale : 0;
    if (h && covers && (settled ? Math.abs(ratio - 1) < 1e-6 : ratio > 0.6 && ratio < 1.7)) {
      if (h.ground !== ground) { h.ground = ground; this.paintGround(scene, at.mode); }
      if (h.over !== over) { h.over = over; this.paintOver(scene.layer, at.mode, scene.show.grid); }
      return;
    }
    const mx = hw * margin, my = hh * margin;
    const box: Box = { x0: Math.max(f.x0, seen.x0 - mx), y0: Math.max(f.y0, seen.y0 - my), x1: Math.min(f.x1, seen.x1 + mx), y1: Math.min(f.y1, seen.y1 + my) };
    this.held = { box, scale, k: view.k, ground, over };
    this.paintGround(scene, at.mode);
    this.paintOver(scene.layer, at.mode, scene.show.grid);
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
        // Woods are drawn tree by tree on a town's map, over ground of one kind with the fields.
        if (this.payload.town && WOODED[world.biome[t]] > 0.3) return mixRgb(land, pal.biome[GRASS], 0.55);
        if (layer === "realms" || layer === "faiths") return mixRgb(pal.paper, land, 0.3);
        // A little lighter and a little darker tile by tile, as a hand would lay it.
        const n = mode === "ink" ? 0 : (hash(t, 1) - 0.5) * (mode === "light" ? 9 : 7);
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
  private flatness(): number { return this.payload.town ? 0 : clamp((this.held!.k - 7.5) / 4, 0, 1); }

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

  private paintGround({ layer, show }: MapScene, mode: MapMode): void {
    if (!this.ground) return;
    if (this.payload.plan) { paintPlan(this.open(this.ground), this.world, this.payload, this.territory.owner, mode, this.held!.k, show); return; }
    const { world } = this, wet = (t: number) => world.biome[t] <= LAKE;
    const ctx = this.open(this.ground), colors = this.tileColors(layer, mode);
    this.whole(ctx, this.picture(`${layer}|${mode}`, () => blend(world, colors, wet, 1.6)));
    this.flatTiles(ctx, colors, wet, this.flatness());
    if (mode === "ink" && layer === "terrain") this.texture(ctx);
  }

  /** What a biome is, said without color: dots for sand, tufts for grass and reeds, trees for a wood. */
  private texture(ctx: Ctx): void {
    const { world, payload } = this, { box: b, k } = this.held!, px = 1 / k, pal = MAP_PALETTE.ink, dots = new Path2D(), tufts = new Path2D();
    // Far out one tile in several stands for its neighbors, or the page goes grey.
    const every = Math.max(1, Math.round(11 / k)), size = 3 * px, grown = payload.town || (payload.atKm && k >= TREES_FROM);
    this.trees.at("ink", this.held!.scale, pal);
    for (let r = Math.max(0, Math.floor(b.y0 / ROW) - 1); r <= Math.min(world.rows - 1, Math.ceil(b.y1 / ROW) + 1); r++) {
      if (r % every) continue;
      for (let c = Math.max(0, Math.floor(b.x0) - 1); c <= Math.min(world.cols - 1, Math.ceil(b.x1) + 1); c++) {
        const t = r * world.cols + c, biome = world.biome[t];
        if ((c + (Math.floor(r / every) & 1) * (every >> 1)) % every || biome <= LAKE) continue;
        const [cx, cy] = center(world, t), x = cx + (hash(t, 141) - 0.5) * 0.5 * every, y = cy + (hash(t, 142) - 0.5) * 0.4 * every;
        if (WOODED[biome] > 0.3) { if (!grown) this.trees.stamp(ctx, x, y, (3.4 + hash(t, 143)) * px, t, firs(biome)); continue; }
        if (biome === DESERT) for (let i = 0; i < 3; i++) { const u = x + (hash(t, 144 + i) - 0.5) * 0.7 * every, v = y + (hash(t, 147 + i) - 0.5) * 0.7 * every; dots.moveTo(u + 0.6 * px, v); dots.arc(u, v, 0.6 * px, 0, 2 * Math.PI); }
        else if (biome === WETLAND) { tufts.moveTo(x - size, y); tufts.lineTo(x + size, y); tufts.moveTo(x - size * 0.4, y + size * 0.7); tufts.lineTo(x + size * 1.3, y + size * 0.7); }
        else if (biome !== MOUNTAIN && biome !== ICE && hash(t, 150) < 0.4) { tufts.moveTo(x - size * 0.5, y); tufts.lineTo(x - size * 0.7, y - size * 0.7); tufts.moveTo(x, y); tufts.lineTo(x, y - size); tufts.moveTo(x + size * 0.5, y); tufts.lineTo(x + size * 0.7, y - size * 0.7); }
      }
    }
    ctx.fillStyle = cssOf(pal.ink, 0.75);
    ctx.fill(dots);
    ctx.lineCap = "round";
    ctx.strokeStyle = cssOf(pal.ink, 0.55);
    ctx.lineWidth = 0.8 * px;
    ctx.stroke(tufts);
  }

  private paintOver(layer: HexMapLayer, mode: MapMode, grid: boolean): void {
    if (!this.over || !this.held || this.payload.plan) return;
    const { world, held } = this, pal = MAP_PALETTE[mode], { k } = held;
    const px = 1 / k;
    const ctx = this.open(this.over);
    const data = isData(layer);
    const wet = (t: number) => world.biome[t] <= LAKE, dry = (t: number) => world.biome[t] > LAKE;
    const flat = this.flatness(), relief = this.reliefColors(mode);
    if (flat < 1) {
      ctx.globalAlpha = (data ? 0.55 : 1) * (1 - flat) * (this.payload.town ? 0.5 : 1);
      this.whole(ctx, this.picture(`relief|${mode}`, () => blend(world, relief, wet, 1)));
      ctx.globalAlpha = 1;
    }
    this.flatTiles(ctx, relief, wet, flat * (data ? 0.5 : 0.85));
    if (grid) this.tileLines(ctx, pal, false);
    if (!data) this.mountains(ctx, pal, mode);
    const town = this.townPainter(), edge = town?.shore();
    if (town && edge) { town.river(ctx, held, mode, "banks"); ctx.strokeStyle = cssOf(pal.sand, 0.9); ctx.lineWidth = 0.42; ctx.stroke(edge.coast); }
    else this.rivers(ctx, pal, data ? 0.5 : 1);

    // The sea on a sheet of its own, with the land cut out of it.
    const { land, coast, banks } = edge ? { ...edge, banks: null } : landPaths(world, spanOf(world, held.box));
    const sea = (HexMapPainter.scratch ??= sheet());
    if (!sea) return;
    const w = this.open(sea);
    this.whole(w, this.picture(`sea|${mode}`, () => blend(world, this.seaColors(mode), dry, 1)));
    this.flatTiles(w, this.seaColors(mode), dry, flat);
    // Rings of paler water along the shore, as an engraver would cut them.
    w.lineCap = "round";
    const ring = clamp(3.4 * px, 0.16, 0.55);
    w.strokeStyle = cssOf(mode === "ink" ? pal.ink : mode === "light" ? [255, 255, 255] : pal.shallow, mode === "ink" ? 0.05 : mode === "light" ? 0.2 : 0.42);
    for (const n of [3, 2, 1]) { w.lineWidth = ring * 2 * n; w.stroke(coast); }
    if (grid) this.tileLines(w, pal, true);
    w.globalCompositeOperation = "destination-out";
    w.fill(land, edge ? "evenodd" : "nonzero");
    w.globalCompositeOperation = "source-over";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sea.canvas, 0, 0);
    ctx.setTransform(held.scale, 0, 0, held.scale, -held.box.x0 * held.scale, -held.box.y0 * held.scale);
    ctx.lineCap = "round";
    ctx.strokeStyle = cssOf(pal.coast);
    ctx.lineWidth = clamp(0.9 * px, 0.03, 0.22);
    ctx.stroke(coast);
    if (banks) ctx.stroke(banks);
    town?.river(ctx, held, mode, "water");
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
        if (k < 20 && hash(t, 9) < 0.32) continue;
        if (k < 20) { peak(x + (hash(t, 3) - 0.5) * (every > 1 ? 0.75 * every : 0.3), y + 0.25 * size + (hash(t, 4) - 0.5) * (every > 1 ? 0.6 * every : 0.2), size * (0.75 + 0.5 * hash(t, 2)), lean); continue; }
        // Close up a tile holds a small range, its tallest in front.
        peak(x - 0.2, y + 0.04 + hash(t, 3) * 0.06, 0.4 + 0.12 * hash(t, 2), lean);
        peak(x + 0.21, y + 0.09 + hash(t, 4) * 0.05, 0.36 + 0.14 * hash(t, 6), -lean);
        peak(x + (hash(t, 7) - 0.5) * 0.12, y + 0.3, 0.52 + 0.14 * hash(t, 8), lean);
      }
    }
    const rock = pal.biome[MOUNTAIN];
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = cssOf(mixRgb(rock, pal.lit, mode === "dark" ? 0.42 : 0.72));
    ctx.fill(lit);
    ctx.fillStyle = cssOf(mixRgb(rock, pal.shade, 0.5));
    ctx.fill(dark);
    ctx.strokeStyle = cssOf(mode === "dark" ? pal.shade : pal.ink, mode === "ink" ? 1 : mode === "light" ? 0.5 : 0.75);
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
    // Cut from a world, a river has room to wander, and near enough one has banks.
    if (this.payload.atKm) {
      const grow = clamp(Math.sqrt(k / 9), 0.75, 2.4), near = (p: Pt, q: Pt) => Math.max(p[0], q[0]) > b.x0 - 1 && Math.min(p[0], q[0]) < b.x1 + 1 && Math.max(p[1], q[1]) > b.y0 - 1 && Math.min(p[1], q[1]) < b.y1 + 1;
      const lines = byWidth(streamsOf(world), (s, i) => { const w = (0.35 + 3.1 * Math.sqrt(s.flow[i] / most)) * grow; return w < 0.5 ? 0 : Math.max(s.wide[i], w / k); }, near);
      ctx.lineCap = "round";
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = cssOf(pal.coast, 0.8);
      for (const [w, p] of lines) if (w * k > 2.6) { ctx.lineWidth = w + 1.5 / k; ctx.stroke(p); }
      for (const [w, p] of lines) { ctx.strokeStyle = cssOf(w * k > 2.6 ? pal.water : pal.river); ctx.lineWidth = w; ctx.stroke(p); }
      ctx.globalAlpha = 1;
      return;
    }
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

  /** A country map's fields on a sheet of their own; false when there are none to show. */
  private paintWorks(scene: MapScene, mode: MapMode): boolean {
    const { world, held, payload } = this;
    if (!this.works || !held || payload.plan || payload.town || !payload.atKm || isData(scene.layer)) return false;
    const key = `${mode}|${scene.show.fields}|${held.scale}|${held.box.x0}|${held.box.y0}|${held.box.x1}|${held.box.y1}`, afresh = key !== this.workKey;
    if (!afresh && this.workYear === scene.year) return true;
    this.workKey = key;
    this.workYear = scene.year;
    const was = this.worked, now = scene.show.fields ? fieldTiles(world, payload, scene.year) : new Set<number>();
    this.worked = now;
    const ctx = afresh ? this.open(this.works) : this.works.ctx;
    if (!afresh) clearTiles(ctx, world, [...was].filter((t) => !now.has(t)));
    drawFields(ctx, world, afresh ? now : [...now].filter((t) => !was.has(t)), mode, held.k);
    return now.size > 0;
  }

  /** A country map's trees, over its slopes and clear of its fields; false when none are drawn. */
  private paintWoods(scene: MapScene, mode: MapMode): boolean {
    const { world, held, payload, worked } = this;
    if (!this.woods || !held || !payload.atKm || payload.plan || payload.town || scene.layer !== "terrain" || held.k < TREES_FROM) return false;
    const key = `${mode}|${held.scale}|${held.box.x0}|${held.box.y0}|${held.box.x1}|${held.box.y1}`, afresh = key !== this.woodKey;
    if (!afresh && this.cleared === worked) return true;
    const trees = woodsOf(world, payload), b = held.box, was = this.cleared, ctx = afresh ? this.open(this.woods) : this.woods.ctx;
    this.woodKey = key;
    this.cleared = worked;
    this.trees.at(mode, held.scale, MAP_PALETTE[mode]);
    // In ink, small crowns shoulder to shoulder would be one grey.
    const thin = mode === "ink" && held.k < 30;
    const grow = (t: number) => { for (const w of trees.get(t) ?? []) if (!thin || w.id % 2 === 0) this.trees.stamp(ctx, w.x, w.y, w.r, w.id, w.fir); };
    if (!afresh) {
      clearTiles(ctx, world, [...worked].filter((t) => !was.has(t)));
      for (const t of was) if (!worked.has(t)) grow(t);
      return true;
    }
    for (let r = Math.max(0, Math.floor(b.y0 / ROW) - 1); r <= Math.min(world.rows - 1, Math.ceil(b.y1 / ROW) + 1); r++) for (let c = Math.max(0, Math.floor(b.x0) - 1); c <= Math.min(world.cols - 1, Math.ceil(b.x1) + 1); c++) { const t = r * world.cols + c; if (!worked.has(t)) grow(t); }
    return true;
  }

  /** A country's own border, and a veil over what isn't it. */
  private countryLine(ctx: Ctx, view: MapView, country: number, pal: MapPalette, width: number, height: number): void {
    const { owner } = this.territory, line = loopsPath(contour(this.world, (t) => owner[t] === country, 1)), f = frameOf(this.world);
    ctx.save();
    ctx.translate(width / 2 - view.x * view.k, height / 2 - view.y * view.k);
    ctx.scale(view.k, view.k);
    const veil = new Path2D(line);
    veil.rect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0);
    ctx.fillStyle = cssOf(pal.paper, 0.34);
    ctx.fill(veil, "evenodd");
    ctx.lineJoin = "round";
    ctx.strokeStyle = cssOf(pal.halo, 0.75); ctx.lineWidth = 5 / view.k; ctx.stroke(line);
    ctx.strokeStyle = cssOf(pal.ink, 0.9); ctx.lineWidth = 2 / view.k; ctx.stroke(line);
    ctx.restore();
  }

  /** The world's hexes, faint, and the one this map is the inside of. */
  private worldHexes(ctx: Ctx, view: MapView, h: HexesAbove, pal: MapPalette, sx: (x: number) => number, sy: (y: number) => number): void {
    const f = frameOf(this.world), all = new Path2D(), one = new Path2D(), R = CORNER * h.k * view.k, H = (h.k * view.k) / 2;
    const r0 = Math.floor((f.y0 - h.y) / (h.k * ROW)) - 1, r1 = Math.ceil((f.y1 - h.y) / (h.k * ROW)) + 1, c0 = Math.floor((f.x0 - h.x) / h.k) - 1, c1 = Math.ceil((f.x1 - h.x) / h.k) + 1;
    for (let r = Math.max(0, r0); r <= Math.min(h.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(h.cols - 1, c1); c++) {
      const t = r * h.cols + c, [cx, cy] = hexAbove(h, t), x = sx(cx), y = sy(cy);
      for (const p of t === h.tile ? [all, one] : [all]) { p.moveTo(x, y - R); p.lineTo(x + H, y - R / 2); p.lineTo(x + H, y + R / 2); p.lineTo(x, y + R); p.lineTo(x - H, y + R / 2); p.lineTo(x - H, y - R / 2); p.closePath(); }
    }
    ctx.lineJoin = "round";
    ctx.strokeStyle = cssOf(pal.ink, 0.2); ctx.lineWidth = 1; ctx.stroke(all);
    ctx.strokeStyle = cssOf(pal.halo, 0.7); ctx.lineWidth = 4.5; ctx.stroke(one);
    ctx.strokeStyle = cssOf(pal.ink, 0.8); ctx.lineWidth = 1.75; ctx.stroke(one);
  }

  /** The roads of a year on a sheet of their own, drawn again only in a year one is built or lost; false when none show. */
  private paintRoads(scene: MapScene, mode: MapMode): boolean {
    const { world, held, payload } = this;
    if (!this.ways || !held || isData(scene.layer) || held.k < ROADS_FROM || payload.plan || payload.roads.length === 0) return false;
    this.wayYears ??= [...new Set(payload.roads.flatMap((r) => (r.lost === null ? [r.built] : [r.built, r.lost])))].sort((a, b) => a - b);
    let era = 0;
    while (era < this.wayYears.length && this.wayYears[era] <= scene.year) era++;
    if (era === 0) return false;
    const key = `${era}|${mode}|${held.scale}|${held.box.x0}|${held.box.y0}|${held.box.x1}|${held.box.y1}`;
    if (key === this.wayKey) return true;
    this.wayKey = key;
    const ctx = this.open(this.ways), { box: b, k } = held, path = new Path2D(), towns = (this.townTiles ??= new Set(payload.settlements.map((s) => s.tile)));
    const at = (t: number): Corner => {
      const [x, y] = center(world, t);
      return towns.has(t) ? { x, y } : { x: x + (hash(t, 10) - 0.5) * 0.24, y: y + (hash(t, 11) - 0.5) * 0.24 };
    };
    for (const r of payload.roads) {
      if (r.built > scene.year || (r.lost !== null && r.lost <= scene.year)) continue;
      const line = r.path.map(at), out = [r.path[0], r.path[r.path.length - 1]].map((t) => (towns.has(t) ? null : pastEdge(world, t)));
      if (out[0]) line.unshift({ x: out[0][0], y: out[0][1] });
      if (out[1]) line.push({ x: out[1][0], y: out[1][1] });
      for (let i = 1; i < line.length; i++) {
        const p1 = line[i - 1], p2 = line[i], p0 = line[i - 2] ?? p1, p3 = line[i + 1] ?? p2;
        if (Math.max(p1.x, p2.x) < b.x0 - 1 || Math.min(p1.x, p2.x) > b.x1 + 1 || Math.max(p1.y, p2.y) < b.y0 - 1 || Math.min(p1.y, p2.y) > b.y1 + 1) continue;
        path.moveTo(p1.x, p1.y);
        path.bezierCurveTo(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6, p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y);
      }
    }
    const pal = MAP_PALETTE[mode];
    ctx.lineCap = "round";
    const w = clamp(0.45 + k * 0.06, 0.8, 2.2) / k, seen = clamp((k - ROADS_FROM) / 2.5 + 0.35, 0, 1);
    ctx.lineCap = "round";
    ctx.strokeStyle = cssOf(pal.halo, 0.55 * seen);
    ctx.lineWidth = w * 2.6;
    ctx.stroke(path);
    ctx.strokeStyle = cssOf(pal.road, seen);
    ctx.lineWidth = w;
    ctx.stroke(path);
    return true;
  }

  /** The realms' sheet: all of it, or only the triangles around the tiles that changed hands. */
  private paintRealms(layer: HexMapLayer, mode: MapMode, changed: number[] | null): void {
    if (!this.realms || this.payload.realms.length === 0 || this.payload.plan) return;
    this.paintHolders(this.realms, this.territory.owner, (o) => realmColor(mode, this.payload.realms[o - 1]?.color ?? 0), lookOf(layer), mode, changed);
  }

  /** Who holds what, on a sheet of its own. */
  private paintHolders(on: { canvas: HTMLCanvasElement; ctx: Ctx }, owner: Uint16Array, colors: (holder: number) => RealmColor, look: RealmLook, mode: MapMode, changed: number[] | null): void {
    if (!this.held) return;
    const { world, held } = this, { biome } = world, filled = look === "fill" || look === "faith";
    const px = 1 / held.k, span = spanOf(world, held.box);
    const band = look === "line" ? 0 : clamp((filled ? 2.6 : 3) * px, 0.1, 0.32);
    const whole = new PerRealm(), bands = new PerRealm();
    const lines = new Path2D(), gone = new Path2D();
    const all = changed === null;
    /** Where a holder's ground is drawn: in its color, or cleared; a cleared sheet needs no clearing. */
    const ground = (o: number): Path2D | null => (o > 0 && filled ? whole.of(o) : all ? null : gone);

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
      ctx = this.open(on);
      for (let s = span.s0; s <= span.s1; s++) {
        let from = -1, who = 0;
        for (let i = span.i0; i <= span.i1 + 1; i++) {
          let same = false, o = 0;
          if (i <= span.i1) {
            const ta = zigTile(world, s, i), tb = zigTile(world, s, i + 1), tc = zigTile(world, s, i + 2);
            o = owner[ta];
            same = biome[ta] > LAKE && biome[tb] > LAKE && biome[tc] > LAKE && owner[tb] === o && owner[tc] === o;
          }
          if (from >= 0 && !(same && o === who)) { if (who > 0 && filled) runPath(whole.of(who), s, from, i - 1); from = -1; }
          if (same) { if (from < 0) { from = i; who = o; } } else if (i <= span.i1) one(s, i);
        }
      }
    } else {
      ctx = on.ctx;
      const around = new Set<number>(), m = across(world);
      for (const t of changed) trianglesOf(world, t, around);
      for (const id of around) {
        const s = Math.floor(id / m), i = id - s * m;
        if (s >= span.s0 && s <= span.s1 && i >= span.i0 && i <= span.i1) one(s, i);
      }
    }

    if (!all) { ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "#000"; ctx.fill(gone); ctx.globalCompositeOperation = "source-over"; }
    for (const [o, p] of whole.paths) { ctx.fillStyle = colors(o).fill; ctx.fill(p); }
    for (const [o, p] of bands.paths) { ctx.fillStyle = colors(o).band; ctx.fill(p); }
    if (look === "faith") return;
    ctx.lineCap = "round";
    ctx.lineWidth = clamp((look === "line" ? 1.2 : 1) * px, 0.035, 0.24);
    ctx.strokeStyle = cssOf(mode !== "dark" || look === "line" ? MAP_PALETTE[mode].ink : MAP_PALETTE[mode].shade, look === "line" ? 0.8 : 0.72);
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

  private route(ctx: Ctx, view: MapView, way: readonly number[] | null | undefined, accent: string, pal: MapPalette, sx: (x: number) => number, sy: (y: number) => number): void {
    if (!way || way.length < 2) return;
    const at = way.filter((t) => t >= 0 && t < this.world.tiles).map((t) => { const [x, y] = center(this.world, t); return { x: sx(x), y: sy(y) }; });
    const p = new Path2D();
    at.forEach((q, i) => { if (i === 0) p.moveTo(q.x, q.y); else if (i === at.length - 1) p.lineTo(q.x, q.y); else { const m = half(q, at[i + 1]); p.quadraticCurveTo(q.x, q.y, m.x, m.y); } });
    const w = clamp(view.k * 0.22, 2, 5);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = cssOf(pal.halo, 0.9); ctx.lineWidth = w + 3; ctx.stroke(p);
    // Edged, or the accent is lost on pale ground.
    ctx.lineCap = "butt"; ctx.setLineDash([w * 3.2, w * 1.6]);
    ctx.strokeStyle = cssOf(pal.mark); ctx.lineWidth = w + 2; ctx.stroke(p);
    ctx.setLineDash([w * 3.2 - 2, w * 1.6 + 2]); ctx.lineDashOffset = -1;
    ctx.strokeStyle = accent; ctx.lineWidth = w; ctx.stroke(p); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    for (const q of [at[0], at[at.length - 1]]) {
      ctx.beginPath(); ctx.arc(q.x, q.y, w * 1.4, 0, 2 * Math.PI);
      ctx.fillStyle = cssOf(pal.halo); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = Math.max(2, w * 0.7); ctx.stroke();
    }
  }
}
