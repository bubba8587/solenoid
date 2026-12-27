// [[C100]] chartIsAValue, [[engineering#Performance]]: the names on a world map and the marks they belong to: the
// author's places, the realms or the landmasses, the capitals and the towns, each where there is room. They are set down
// on a sheet of their own, laid over the map as it is until the view, the year or the realms' shapes ask for another.
import type { HexMapPayload } from "../../chartValue";
import { signOf } from "./FaithSign";
import { faithStands } from "./worldFaiths";
import { hiddenRooms, roomsOf } from "./hexMapPlan";
import { canvasFont } from "../chartCore";
import { clamp } from "../../nodes/mathUtils";
import { ROW, Room, center, dotPeople, oneOfEach, labelSpots, neighbor, placeStands, seats, tileAt, townStands, type Box, type HexWorld, type LabelSpot } from "./hexMapData";
import { findMark, found } from "./findMarks";
import { townSoFar } from "./townPlan";
import { dist, fromSegment, lerp, type Pt } from "./polygons";
import { goodMark } from "./goodMarks";
import { roundKm, lengthText } from "./mapScale";
import { MAP_PALETTE, cssOf, isData, mostPeople, realmColor, type MapPalette, type RealmColor } from "./hexMapPalette";
import type { MapScene, MapSheet, MapView } from "./hexMapPaint";

type Ctx = CanvasRenderingContext2D;

type Mark = { x: number; y: number; r: number } & ({ kind: "town" | "harbor" | "capital" } | { kind: "place"; color: string } | { kind: "find"; find: string } | { kind: "good"; good: string } | { kind: "landmark" } | { kind: "holy"; sign: string; color: RealmColor } | { kind: "kept"; color: string } | { kind: "quest"; color: string; on: string; open: boolean } | { kind: "number"; n: number });
interface Name { text: string; x: number; y: number; font: string; spacing: number; align: CanvasTextAlign; alpha: number; halo: number; /** Turned to run along something. */ angle?: number }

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
  if (n.angle) {
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.rotate(n.angle);
    drawName(ctx, { ...n, x: 0, y: 0, angle: undefined }, ink, halo);
    ctx.restore();
    return;
  }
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

/** A capital is a star in a ring, a harbor an open ring, any other town a dot, and a place of the author's a flag. */
function drawMark(ctx: Ctx, m: Mark, pal: MapPalette): void {
  const { x, y, r } = m;
  const disc = (radius: number, css: string) => { ctx.beginPath(); ctx.arc(x, y, radius, 0, 2 * Math.PI); ctx.fillStyle = css; ctx.fill(); };
  const ink = cssOf(pal.mark), ring = cssOf(pal.markRing);
  if (m.kind === "number") {
    disc(r + 1.2, ring);
    disc(r, ink);
    ctx.fillStyle = ring;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(m.n), x, y + r * 0.06);
    return;
  }
  if (m.kind === "landmark") {
    const d = new Path2D(`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`);
    ctx.lineJoin = "round";
    ctx.strokeStyle = ring; ctx.lineWidth = 2.6; ctx.stroke(d);
    ctx.fillStyle = ink; ctx.fill(d);
    return;
  }
  if (m.kind === "holy") {
    disc(r + 2.2, ring);
    disc(r + 1.1, m.color.line);
    disc(r, m.color.fill);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r / 14, r / 14);
    ctx.fillStyle = m.color.line; ctx.fill(new Path2D(m.sign));
    ctx.restore();
    return;
  }
  if (m.kind === "kept") {
    // A pin in the map, its head up and to the right of what it is in.
    const hx = x + r * 1.5, hy = y - r * 2.1;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(hx, hy);
    ctx.strokeStyle = ring; ctx.lineWidth = r * 0.5 + 2.4; ctx.stroke();
    ctx.strokeStyle = ink; ctx.lineWidth = r * 0.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(hx, hy, r + 2.2, 0, 2 * Math.PI); ctx.fillStyle = ring; ctx.fill();
    ctx.beginPath(); ctx.arc(hx, hy, r + 0.9, 0, 2 * Math.PI); ctx.fillStyle = ink; ctx.fill();
    ctx.beginPath(); ctx.arc(hx, hy, r, 0, 2 * Math.PI); ctx.fillStyle = m.color; ctx.fill();
    return;
  }
  if (m.kind === "quest") {
    if (m.open) disc(r + 4, ring);
    disc(r + (m.open ? 2.6 : 2.2), m.open ? ink : ring);
    disc(r + 0.9, m.open ? ring : ink);
    disc(r, m.color);
    ctx.lineCap = "round";
    ctx.strokeStyle = m.on; ctx.lineWidth = r * 0.36;
    ctx.beginPath(); ctx.moveTo(x, y - r * 0.52); ctx.lineTo(x, y + r * 0.1); ctx.moveTo(x, y + r * 0.56); ctx.lineTo(x, y + r * 0.57); ctx.stroke();
    return;
  }
  if (m.kind === "good") {
    const u = r / 5.6;
    disc(r + 0.9, cssOf(pal.mark, 0.75));
    disc(r, ring);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(u, u);
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.stroke(new Path2D(goodMark(m.good)));
    ctx.restore();
    return;
  }
  if (m.kind === "find") {
    const mark = findMark(m.find), shape = new Path2D(mark.d), u = r / 5;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(u, u);
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = cssOf(pal.halo, 0.8); ctx.lineWidth = 1.2 + 2.6 / u; ctx.stroke(shape);
    ctx.globalAlpha = 0.86;
    if (mark.solid) { ctx.fillStyle = ink; ctx.fill(shape); }
    else { ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1.05, 0.95 / u); ctx.stroke(shape); }
    ctx.restore();
    return;
  }
  if (m.kind === "place") {
    const flag = new Path2D(`M${x - r * 0.1} ${y - r * 2.7}L${x + r * 1.9} ${y - r * 2}L${x - r * 0.1} ${y - r * 1.3}Z`);
    const pole = new Path2D(`M${x} ${y}V${y - r * 2.7}`);
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = ring; ctx.lineWidth = r * 0.4 + 3; ctx.stroke(pole); ctx.stroke(flag);
    disc(r * 0.42 + 1.4, ring);
    ctx.strokeStyle = ink; ctx.lineWidth = r * 0.4; ctx.stroke(pole);
    ctx.lineWidth = r * 0.32; ctx.stroke(flag);
    ctx.fillStyle = m.color; ctx.fill(flag);
    disc(r * 0.42, ink);
    return;
  }
  if (m.kind === "capital") {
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
  if (m.kind === "harbor") disc(r * 0.5, ring);
}

/** Pixels a tile from which finds are marked, and from which they are named. */
const FINDS_FROM = 9, FIND_NAMES_FROM = 24;
/** Pixels a tile from which streets are named. */
const STREETS_FROM = 26;
/** A town's dot is measured against at least this many people, so the villages of a region stay small. */
const A_CITY = 20_000;
/** Fewer people than this and a name is set a size smaller. */
const A_TOWN = 2_000;

/** While the years run, how long names stand before the next setting, and how long before one whose realm has gone from
 *  under it is seen to. */
const STAND_MS = 450, GONE_MS = 120;
/** A realm this much changed since its name was placed is looked at again; under it, a name would hardly move. */
const DRIFT = 0.05;

type NameScene = Pick<MapScene, "layer" | "year" | "show" | "kept" | "quests">;

export class MapNames {
  readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d");
  /** The realms standing this year whose names found no room, largest first. */
  unnamed: number[] = [];
  private key = "";
  private set_ = { year: -1, time: 0 };
  private spots: LabelSpot[] = [];
  /** Who held each tile when the names were placed, and how many tiles each realm has won or lost since. */
  private placed: Uint16Array | null = null;
  private drift = new Map<number, number>();
  private most = 1;
  /** Whether the names set are the faiths' and not the realms'. */
  private ofFaiths = false;

  constructor(private readonly world: HexWorld, private payload: HexMapPayload) { this.update(payload); }

  update(payload: HexMapPayload): void {
    this.payload = payload;
    this.most = Math.max(A_CITY, mostPeople(payload.settlements));
    this.key = "";
  }

  dispose(): void { this.canvas.width = this.canvas.height = 0; }

  /** Tiles that have just changed hands. */
  moved(tiles: readonly number[], owner: Uint16Array): void {
    if (!this.placed) return;
    for (const t of tiles) {
      const now = owner[t], then = this.placed[t];
      if (now === then) continue;
      this.drift.set(now, (this.drift.get(now) ?? 0) + 1);
      this.drift.set(then, (this.drift.get(then) ?? 0) + 1);
    }
  }

  /** Brings the sheet up to a view and a year. While the years run it may leave it a moment behind, and says so. */
  refresh(view: MapView, scene: NameScene, at: MapSheet, owner: Uint16Array, playing: boolean): boolean {
    const key = `${view.x}|${view.y}|${view.k}|${scene.layer}|${at.width}|${at.height}|${at.dpr}|${at.mode}|${at.accent}|${at.fscale}|${scene.show.finds}|${scene.show.goods}|${scene.show.secrets}|${scene.show.scale}|${scene.kept?.map((m) => m.tile).join()}|${scene.quests?.map((m) => `${m.tile}${m.open ? "!" : ""}`).join()}|${at.reserve?.map((b) => `${b.x0},${b.y0},${b.x1},${b.y1}`).join()}`;
    const now = performance.now(), waited = now - this.set_.time;
    if (key === this.key) {
      if (scene.year === this.set_.year) return false;
      const gone = this.spots.some((s) => owner[s.tile] !== s.realm);
      if (playing && waited < (gone ? GONE_MS : STAND_MS)) return true;
    }
    const ofFaiths = scene.layer === "faiths";
    if (ofFaiths !== this.ofFaiths) { this.ofFaiths = ofFaiths; this.placed = null; this.spots = []; this.drift.clear(); }
    if (this.lettered.length > 0) this.place(owner, playing, Math.abs(scene.year - this.set_.year) <= 60);
    this.key = key;
    this.set_ = { year: scene.year, time: now };
    this.lay(view, scene, at, owner);
    return false;
  }

  /** Whose names go over their ground. */
  private get lettered(): readonly { name: string; color: number }[] { return (this.ofFaiths ? this.payload.faiths : undefined) ?? this.payload.realms; }

  private place(owner: Uint16Array, playing: boolean, near: boolean): void {
    if (this.placed && this.drift.size === 0) return;
    if (this.placed && playing) {
      const size = new Map(this.spots.map((s) => [s.realm, s.tiles]));
      if (![...this.drift].some(([r, n]) => r > 0 && n > Math.max(3, DRIFT * (size.get(r) ?? 0)))) return;
    }
    this.spots = labelSpots(this.world, this.payload.plan ? roomsOf(this.payload, this.world, owner) : owner, this.lettered.length, near && this.placed ? new Map(this.spots.map((s) => [s.realm, s])) : undefined, !!this.payload.plan);
    if (this.placed) this.placed.set(owner); else this.placed = owner.slice();
    this.drift.clear();
  }

  private lay(view: MapView, scene: NameScene, at: MapSheet, owner: Uint16Array): void {
    const { ctx, canvas, payload, world } = this, { k } = view, { width, height, fscale, dpr } = at;
    if (!ctx) return;
    const W = Math.round(width * dpr), H = Math.round(height * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sx = (x: number) => (x - view.x) * k + width / 2, sy = (y: number) => (y - view.y) * k + height / 2;
    const spotOf = (t: number): [number, number] => { const [x, y] = center(world, t); return [sx(x), sy(y)]; };
    const data = isData(scene.layer), small = width < 620 && k < 5;
    const pal = MAP_PALETTE[at.mode];
    const face = canvasFont(400, 10, "sans", at.within).split("px ")[1];
    const fontOf = (weight: number, size: number) => `${weight} ${size}px ${face}`;
    const room = new Room();
    const names: Name[] = [], marks: Mark[] = [];
    const edge: Box = { x0: Math.max(0, sx(-0.25)) + 2, y0: Math.max(0, sy(-0.42)) + 1, x1: Math.min(width, sx(world.cols - 0.25)) - 2, y1: Math.min(height, sy((world.rows - 1) * ROW + 0.42)) - 1 };
    const onSheet = (x: number, y: number, m = 0) => x > edge.x0 - m && y > edge.y0 - m && x < edge.x1 + m && y < edge.y1 + m;
    const boxOf = (x: number, y: number, w: number, h: number): Box => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
    const zoom = clamp(Math.sqrt(k / 8), 0.85, 1.5);
    for (const b of at.reserve ?? []) room.take(b);
    const km = scene.show.scale ? roundKm((clamp(width * 0.12, 60, 110) * world.tileKm) / k) : 0, bar = { x: edge.x1 - 14 - (km / world.tileKm) * k, y: edge.y1 - 12, w: (km / world.tileKm) * k };
    if (km > 0) room.take({ x0: bar.x - 8, y0: bar.y - 20, x1: edge.x1, y1: edge.y1 });

    /** A name beside its mark, on whichever side has room. */
    const beside = (text: string, x: number, box: Box, size: number, weight: number, alpha = 1, under = false): boolean => {
      const font = fontOf(weight, size), w = widthOf(ctx, text, font, 0), h = size / 2;
      const my = (box.y0 + box.y1) / 2;
      const sides: [number, number, CanvasTextAlign, Box][] = [
        [box.x1 + 1.5, my, "left", { x0: box.x1 + 1.5, y0: my - h, x1: box.x1 + 1.5 + w, y1: my + h }],
        [box.x0 - 1.5 - w, my, "left", { x0: box.x0 - 1.5 - w, y0: my - h, x1: box.x0 - 1.5, y1: my + h }],
        [x, box.y0 - 1.5 - h, "center", boxOf(x, box.y0 - 1.5 - h, w, size)],
        [x, box.y1 + 1.5 + h, "center", boxOf(x, box.y1 + 1.5 + h, w, size)],
      ];
      if (under) sides.unshift(sides.pop()!);
      const side = sides.find(([, , , b]) => b.x0 > edge.x0 && b.x1 < edge.x1 && b.y0 > edge.y0 && b.y1 < edge.y1 && room.free(b));
      if (!side) return false;
      room.take(side[3]);
      names.push({ text, x: side[0], y: side[1], font, spacing: 0, align: side[2], alpha, halo: 2.6 * Math.sqrt(fscale) });
      return true;
    };

    /** A name across its ground, as large as the ground allows; false where it finds no room. */
    const spaced = (text: string, x: number, y: number, wide: number, tall: number, weight: number, alpha: number): boolean => {
      const unit = widthOf(ctx, text, fontOf(weight, 10), 1.6) / 10;
      const least = (small ? 8 : 9) * fscale;
      let size = Math.floor(Math.min((wide * 0.9) / unit, tall, 30 * fscale) * 2) / 2, spacing = size * 0.16;
      if (size < least) {
        // Set tight at its smallest, a name may run a little over its ground's edge.
        size = least; spacing = 0;
        if (widthOf(ctx, text, fontOf(weight, size), 0) > wide * 1.25 || tall < 7) return false;
      }
      const font = fontOf(weight, size);
      const w = widthOf(ctx, text, font, spacing), box = boxOf(x, y, w + 4, size * 1.15);
      if (box.x0 < edge.x0 || box.x1 > edge.x1 || box.y0 < edge.y0 || box.y1 > edge.y1 || !room.free(box)) return false;
      room.take(box);
      names.push({ text, x, y, font, spacing, align: "center", alpha, halo: Math.max(2.5, size * 0.22) });
      return true;
    };

    // Where a faith began, on the layer of faiths alone, before the towns: it is what that map is about.
    if (this.ofFaiths && payload.faiths) for (const [i, f] of payload.faiths.entries()) {
      if (f.tile === null || f.tile >= world.tiles || !faithStands(f, scene.year)) continue;
      // Over the town it is in, which keeps its own mark.
      const [x, on] = spotOf(f.tile), r = (small ? 4 : 6.5) * zoom * Math.sqrt(fscale), y = on - (payload.settlements.some((s) => s.tile === f.tile && townStands(s, scene.year)) ? r + 7 * zoom : 0), box = boxOf(x, y, 2 * r + 5, 2 * r + 5);
      if (!onSheet(x, y, r) || !room.free(box)) continue;
      room.take(box);
      marks.push({ kind: "holy", x, y, r, sign: signOf(payload.faiths, i + 1), color: realmColor(at.mode, f.color) });
    }

    for (const { tile, name } of scene.kept ?? []) {
      if (tile >= world.tiles) continue;
      const [cx, cy] = spotOf(tile), out = (small ? 2 : 4.5) * zoom, x = cx + out, y = cy - out, r = (small ? 2.4 : 3.2) * zoom * Math.sqrt(fscale);
      if (!onSheet(x, y, 8)) continue;
      const box: Box = { x0: x - 2, y0: y - r * 4.2, x1: x + r * 3.4, y1: y + 1 };
      room.take(box);
      marks.push({ kind: "kept", x, y, r, color: at.accent });
      // On a layer of numbers the towns go without names, and a pin would say nothing.
      if (data) beside(name, x, box, 10 * fscale, 550);
    }

    for (const { tile, open } of scene.quests ?? []) {
      // Up and to the left, clear of a pin, and beside a holy place's sign.
      const r = (small ? 3.6 : 5.4) * zoom * Math.sqrt(fscale), [cx, cy] = spotOf(tile), holy = marks.find((m) => m.kind === "holy" && m.x === cx && Math.abs(m.y - cy) < 20 * zoom);
      const x = holy ? cx - holy.r - r - 4 : cx - r - 1, y = holy ? holy.y : cy - r * 1.5;
      if (!onSheet(x, y, 8)) continue;
      room.take(boxOf(x, y, 2 * r + 5, 2 * r + 5));
      marks.push({ kind: "quest", x, y, r, color: at.accent, on: cssOf(at.mode === "light" ? pal.mark : pal.markRing), open });
    }

    // A town's landmarks are what it has to show; a world's places are the author's own.
    const town = !!payload.town, plan = !!payload.plan;
    if (town) for (const p of payload.places) {
      if (p.tile >= world.tiles || !placeStands(p, scene.year, payload.years)) continue;
      // A building that is drawn marks itself: only its name is wanted, under it.
      const drawn = townSoFar(payload).landmarks.find((l) => payload.places[l.place] === p), [x, y] = drawn ? [sx(drawn.at[0]), sy(drawn.at[1])] : spotOf(p.tile);
      if (!onSheet(x, y, 8)) continue;
      const r = 4.2 * zoom * Math.sqrt(fscale), reach = drawn ? 2 * k * Math.max(0.16, ...drawn.size.map((s) => s * 0.8)) : 0, box = boxOf(x, y, Math.max(reach, 2 * r + 3), Math.max(reach, 2 * r + 3));
      room.take(box);
      if (!drawn || k < 9) marks.push({ kind: "landmark", x, y, r });
      beside(p.name, x, box, 10.5 * fscale, 550, 1, !!drawn);
    } else if (plan) {
      // Where one comes in and where the stairs go, set quietly by the mark drawn there.
      const at = new Map<number, string[]>();
      for (const p of payload.places) if (p.tile < world.tiles) at.set(p.tile, [...(at.get(p.tile) ?? []), p.name.replace(/^Stairs (up|down)$/, (_, way: string) => way[0].toUpperCase() + way.slice(1))]);
      for (const [t, said] of at) {
        const [x, y] = spotOf(t), box = boxOf(x, y, k * 1.1, k * 0.9);
        room.take(box);
        if (k >= 9 && onSheet(x, y, 8)) beside(said.join(", ").replace(", Down", ", down").replace(", Up", ", up"), x, box, 8.5 * fscale * clamp(zoom, 0.9, 1.2), 450, 0.85);
      }
    } else for (const p of payload.places) {
      if (p.tile >= world.tiles || !placeStands(p, scene.year, payload.years)) continue;
      const [x, y] = spotOf(p.tile);
      if (!onSheet(x, y, 8)) continue;
      const r = (small ? 3.6 : 4.4) * zoom * Math.sqrt(fscale);
      const box: Box = { x0: x - r, y0: y - r * 3, x1: x + r * 2.6, y1: y + r * 0.7 };
      room.take(box);
      marks.push({ kind: "place", x, y, r, color: at.accent });
      beside(p.name, x, box, 11 * fscale * clamp(zoom, 0.9, 1.2), 650);
    }

    const capitals = town ? new Map<number, number>() : seats(payload.realms, scene.year);
    const towns = town || plan ? [] : payload.settlements.filter((s) => s.tile < world.tiles && townStands(s, scene.year)).map((s) => ({ s, people: dotPeople(s, scene.year, payload.censusEvery), capital: capitals.has(s.tile) }))
      .sort((a, b) => Number(b.capital) - Number(a.capital) || b.people - a.people);
    // On a small map the realms' names come first; on a larger one a capital's mark is kept clear of them.
    if (!small) for (const t of towns) {
      if (!t.capital) break;
      const [x, y] = spotOf(t.s.tile);
      room.take(boxOf(x, y, 9 * zoom, 9 * zoom));
    }

    const unnamed: number[] = [];
    if (plan) {
      // The number first, where the room is widest, and its name under it where the room is wide enough.
      const r = 7.5 * Math.sqrt(fscale) * clamp(zoom, 0.9, 1.3);
      // Room is kept for what is in a room whether or not it is shown, so the numbers stay where they are.
      for (const f of payload.finds) if (f.kind !== "Room" && f.tile < world.tiles) { const [x, y] = spotOf(f.tile), mark = 2 * clamp(k * 0.36, 3.6, 8.5) * Math.sqrt(fscale) + 2; room.take(boxOf(x, y, mark, mark)); }
      const rooms = roomsOf(payload, world, owner), hidden = scene.show.secrets ? null : hiddenRooms(payload, world);
      for (const s of this.spots) {
        if (hidden?.has(s.realm)) continue;
        const name = payload.realms[s.realm - 1]?.name;
        if (!name) continue;
        const [mx, my] = [sx(s.x), sy(s.y)], size = 10.5 * fscale * clamp(zoom, 0.9, 1.25), w = widthOf(ctx, name, fontOf(550, size), 0);
        const fits = w < s.width * k * 0.94 && s.depth * k > r * 2.2, up = fits ? size * 0.75 : 0;
        const inside = (x: number, y: number) => [-0.5, 0, 0.5].every((side) => { const t = tileAt(world, view.x + (x + side * (fits ? w : 2 * r) - width / 2) / k, view.y + (y - height / 2) / k); return t >= 0 && (owner[t] === s.realm || rooms[t] === s.realm); });
        const [ox, oy] = [[0, 0], [0, 1], [0, -1], [1.5, 0], [-1.5, 0], [1.5, 1], [-1.5, 1], [1.5, -1], [-1.5, -1], [0, 2], [0, -2]].find(([a, b]) => inside(mx + a * k, my + b * k)
          && room.free(boxOf(mx + a * k, my + b * k, fits ? w : 2 * r, 2 * r + (fits ? size * 1.5 : 0)))) ?? [0, 0];
        const x = mx + ox * k, y = my + oy * k;
        const box = boxOf(x, y - up, 2 * r + 3, 2 * r + 3);
        room.take(box);
        marks.push({ kind: "number", n: s.realm, x, y: y - up, r });
        if (!fits) { unnamed.push(s.realm); continue; }
        const under = y - up + r + size * 0.85;
        room.take(boxOf(x, under, w, size));
        names.push({ text: name, x, y: under, font: fontOf(550, size), spacing: 0, align: "center", alpha: 0.95, halo: 2.6 });
      }
    } else if (this.lettered.length === 0) {
      for (const l of oneOfEach(payload.lands)) {
        const [x, y] = spotOf(l.tile), wide = Math.sqrt(l.tiles) * k;
        spaced(l.name.toLocaleUpperCase(), x, y, wide * 1.05, wide * 0.3, 600, 0.78);
      }
    } else if (!data) for (const s of this.spots) {
      const r = this.lettered[s.realm - 1];
      // A village is all one district, and called what its map is.
      if (!r || owner[s.tile] !== s.realm || (town && r.name === payload.town?.name)) continue;
      const text = r.name.toLocaleUpperCase(), x = sx(s.x), y = sy(s.y), step = Math.max(6, Math.min(14, k));
      const alpha = scene.layer === "realms" || this.ofFaiths ? 0.92 : 0.86;
      // Beside a capital's mark in the way, wherever the realm still lies under the whole name.
      const holds = (cx: number, cy: number, w: number) => [-0.5, -0.25, 0, 0.25, 0.5].every((f) => {
        const t = tileAt(world, view.x + (cx + f * w - width / 2) / k, view.y + (cy - height / 2) / k);
        return t >= 0 && owner[t] === s.realm;
      });
      let put = spaced(text, x, y, s.width * k, s.depth * k * 1.25, 650, alpha);
      if (!put) search: for (const share of [0.9, 0.65, 0.45]) {
        const w = s.width * k * share;
        // A realm half off the drawing is named on the half that shows.
        const ix = clamp(x, edge.x0 + w / 2, Math.max(edge.x0 + w / 2, edge.x1 - w / 2)), iy = clamp(y, edge.y0 + 18, edge.y1 - 18);
        if ((ix !== x || iy !== y) && holds(ix, iy, w) && spaced(text, ix, iy, w, s.depth * k, 650, alpha)) { put = true; break; }
        for (let ring = 1; ring <= 5; ring++) for (const [ox, oy] of [[0, -1], [0, 1], [1, 0], [-1, 0], [0.7, -0.7], [0.7, 0.7], [-0.7, -0.7], [-0.7, 0.7]]) {
          const cx = x + ox * ring * step * 1.6, cy = y + oy * ring * step;
          if (holds(cx, cy, w) && spaced(text, cx, cy, w, s.depth * k, 650, alpha)) { put = true; break search; }
        }
      }
      if (!put && onSheet(x, y)) unnamed.push(s.realm);
    }
    this.unnamed = unnamed;

    // A street's name along its straightest stretch on the drawing, once a street is wide enough to read one in.
    if (town && !data && k >= STREETS_FROM) for (const s of townSoFar(payload).streets) {
      if (!s.name) continue;
      const size = 8.5 * fscale, font = fontOf(500, size), w = widthOf(ctx, s.name, font, 0.4), line = s.line.map(([x, y]): Pt => [sx(x), sy(y)]);
      let best: { x: number; y: number; angle: number; boxes: Box[] } | null = null, bow = size * 0.5;
      for (let i = 0; i < line.length; i++) {
        let j = i + 1;
        while (j < line.length && dist(line[i], line[j]) < w + 10) j++;
        if (j >= line.length || s.from[j] > scene.year || s.from[i] > scene.year) continue;
        const [a, b] = [line[i], line[j]], bent = Math.max(0, ...line.slice(i + 1, j).map((q) => fromSegment(q, a, b)));
        if (bent >= bow || !onSheet(...a, -4) || !onSheet(...b, -4)) continue;
        const boxes = Array.from({ length: 6 }, (_, n) => { const [x, y] = lerp(a, b, (n + 0.5) / 6); return boxOf(x, y, size * 1.5, size * 1.3); });
        if (!boxes.every((q) => room.free(q))) continue;
        const turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
        bow = bent;
        best = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, angle: Math.abs(turn) > Math.PI / 2 ? turn + Math.PI : turn, boxes };
      }
      if (!best) continue;
      for (const q of best.boxes) room.take(q);
      names.push({ text: s.name, x: best.x, y: best.y, angle: best.angle, font, spacing: 0.4, align: "center", alpha: 0.82, halo: 2.4 });
    }

    let labels = small ? 4 : Math.max(3, Math.round(((width * height) / (data ? 26000 : 9500)) * clamp(k / 7, 0.4, 1)));
    let dots = small ? capitals.size : Math.max(6, Math.round(((width * height) / 2600) * clamp(k / 7, 0.4, 1)));
    for (const { s, people, capital } of towns) {
      if (dots <= 0 || (data && !capital)) break;
      const [x, y] = spotOf(s.tile);
      if (!onSheet(x, y, 8)) continue;
      const r = (capital ? (small ? 2.4 : 3.4) : 1.35 + 2.2 * Math.sqrt(people / this.most)) * zoom * Math.sqrt(fscale);
      const own = boxOf(x, y, 2 * r + 3, 2 * r + 3);
      if ((!capital || small) && !room.free(own)) continue;
      room.take(own);
      dots--;
      marks.push({ kind: capital ? "capital" : s.harbor ? "harbor" : "town", x, y, r });
      if (labels > 0 && beside(s.name, x, own, (capital ? 11 : people < A_TOWN ? 9 : 10) * fscale * clamp(zoom, 0.9, 1.2), capital ? 600 : 450)) labels--;
    }

    if (scene.show.goods && !data && !plan && k >= FINDS_FROM * Math.sqrt(fscale)) {
      const r = clamp(k * 0.34, 4, 8.5) * Math.sqrt(fscale);
      for (let t = 0; t < world.tiles; t++) {
        const g = world.goods[t];
        // One mark for a stretch of the same thing.
        if (g === 0 || [3, 2, 1].some((side) => { const n = neighbor(world, t, side); return n >= 0 && world.goods[n] === g; })) continue;
        const [x, y] = spotOf(t), box = boxOf(x, y, 2 * r + 2, 2 * r + 2);
        if (!onSheet(x, y, r) || !room.free(box)) continue;
        room.take(box);
        marks.push({ kind: "good", good: payload.goodNames[g] ?? "", x, y, r });
      }
    }

    if (scene.show.finds && !data && (payload.plan || k >= FINDS_FROM * Math.sqrt(fscale))) {
      const r = clamp(k * 0.36, 3.6, 8.5) * Math.sqrt(fscale), here = new Map<number, number>();
      for (const s of payload.settlements) if (townStands(s, scene.year)) here.set(s.tile, 1);
      for (const f of payload.finds) {
        if (f.tile >= world.tiles || !found(f, scene.year, payload.years) || (payload.plan && (f.kind === "Room" || !scene.show.secrets))) continue;
        // Beside a town, or another find, on the same tile.
        const nth = here.get(f.tile) ?? 0, [cx, cy] = spotOf(f.tile);
        here.set(f.tile, nth + 1);
        const x = cx + (nth === 0 ? 0 : nth % 2 ? 1 : -1) * Math.max(k * 0.3, r * 1.7), y = cy + (nth === 0 ? 0 : Math.max(k * 0.26, r));
        const box = boxOf(x, y, 2 * r + 2, 2 * r + 2);
        if (!onSheet(x, y, r) || (!plan && !room.free(box))) continue;
        room.take(box);
        marks.push({ kind: "find", find: f.kind, x, y, r });
        if (k >= FIND_NAMES_FROM && !payload.plan) beside(f.name, x, box, 9 * fscale, 450, 0.8);
      }
    }

    // The author's places over the towns, the names over everything.
    const above = (m: Mark) => (m.kind === "quest" ? (m.open ? 4 : 3) : m.kind === "kept" ? 2 : m.kind === "place" ? 1 : 0);
    marks.sort((a, b) => above(a) - above(b));
    ctx.font = fontOf(700, 7.5 * 1.25 * Math.sqrt(fscale) * clamp(zoom, 0.9, 1.3));
    for (const m of marks) drawMark(ctx, m, pal);
    const ink = cssOf(pal.ink), halo = cssOf(pal.halo, 0.78);
    for (const n of names) drawName(ctx, n, ink, halo);
    if (km > 0) {
      const line = new Path2D(`M${bar.x} ${bar.y - 5}V${bar.y}H${bar.x + bar.w}V${bar.y - 5}`);
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.stroke(line);
      ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke(line);
      drawName(ctx, { text: lengthText(km), x: bar.x + bar.w / 2, y: bar.y - 9, font: fontOf(500, 10 * fscale), spacing: 0, align: "center", alpha: 1, halo: 3 }, ink, halo);
    }
  }
}
