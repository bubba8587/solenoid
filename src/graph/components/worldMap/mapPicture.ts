// [[C100]] chartIsAValue: the World surface's map as a picture to print: what is on screen, drawn again at print size, with
// a cartouche naming it where it covers the least land.
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import { isDesktop, pickSaveFilePath, writeBinaryFilePath } from "../../fileBridge";
import { pushNotice } from "../../noticeStore";
import { clamp } from "../../nodes/mathUtils";
import { canvasFont } from "../chartCore";
import { themeColor } from "../themeColor";
import { LAKE, hexWorld, tileAt, type Box } from "./hexMapData";
import { HexMapPainter, type MapScene, type MapView } from "./hexMapPaint";
import { floorsOf } from "./hexMapPlan";
import { MAP_PALETTE, cssOf, layerScale, layersOf, modeOn, type MapMode, type Scale } from "./hexMapPalette";
import { frameOf } from "./hexMapShapes";
import { grayPng, heightmapOf } from "./heightmap";
import { lengthText, roundKm } from "./mapScale";

/** The picture's long side, in pixels: a 13 inch print at 300 to the inch. */
const LONG = 4000;
/** The whole map is laid out for a sheet this wide, so its names keep an atlas's size whatever screen it was saved from. */
const SHEET = 1500;

export interface PictureAsk {
  payload: HexMapPayload;
  layer: HexMapLayer;
  year: number;
  title: string;
  /** The map it is a part of, for a region. */
  of?: string;
  /** The lens the map is seen through: what is shown, and what lies over it. */
  lens: Pick<MapScene, "show" | "above" | "country" | "way" | "quests">;
  seen: { view: MapView; width: number; height: number; whole: boolean };
  /** Whose colors and typeface it takes. */
  page: Element;
}

/** The part of the world a picture shows and the size it is laid out at. */
export function pictureFrame({ payload, seen }: Pick<PictureAsk, "payload" | "seen">): { view: MapView; width: number; height: number } {
  const f = frameOf(payload), { view, width, height, whole } = seen;
  if (whole) {
    const k = SHEET / Math.max(f.x1 - f.x0, f.y1 - f.y0);
    return { view: { x: (f.x0 + f.x1) / 2, y: (f.y0 + f.y1) / 2, k }, width: (f.x1 - f.x0) * k, height: (f.y1 - f.y0) * k };
  }
  const x0 = Math.max(f.x0, view.x - width / 2 / view.k), x1 = Math.min(f.x1, view.x + width / 2 / view.k);
  const y0 = Math.max(f.y0, view.y - height / 2 / view.k), y1 = Math.min(f.y1, view.y + height / 2 / view.k);
  return { view: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: view.k }, width: (x1 - x0) * view.k, height: (y1 - y0) * view.k };
}

type Ctx = CanvasRenderingContext2D;

interface Cartouche { width: number; height: number; draw(ctx: Ctx, x: number, y: number): void }

function cartouche(ctx: Ctx, ask: PictureAsk, k: number, size: number, mode: MapMode): Cartouche {
  const { payload, layer, year, title } = ask, pal = MAP_PALETTE[mode], u = clamp(size / 1300, 0.6, 1.2);
  const font = (weight: number, px: number) => canvasFont(weight, px * u, "sans", ask.page);
  const scale: Scale | null = layerScale(hexWorld(payload), layer, mode);
  const named = layersOf(payload).find((l) => l.value === layer)?.label ?? "";
  const plan = payload.plan, floor = plan && plan.floors.length > 1 ? plan.floors[plan.floor] ?? "" : "";
  const line = plan ? [ask.of ?? "", floor].filter(Boolean).join(", ") : [ask.of ?? "", payload.years > 0 ? `${ask.of ? "year" : "Year"} ${year}` : "", scale ? "" : ask.of ? named.toLowerCase() : named].filter(Boolean).join(", ");
  const km = roundKm((150 * u * payload.tileKm) / k), bar = (km / payload.tileKm) * k;
  const n = (v: number) => v.toLocaleString("en-US"), kmText = lengthText(km);
  const ends = scale && [n(scale.lo), `${n(scale.hi)} ${scale.unit}`];
  const wide = (weight: number, px: number, text: string) => { ctx.font = font(weight, px); return ctx.measureText(text).width; };
  const pad = 18 * u, ramp = 130 * u;
  const width = 2 * pad + Math.max(wide(700, 27, title), wide(450, 15, line), bar + 8 * u + wide(400, 12, kmText),
    scale && ends ? Math.max(wide(450, 15, scale.name), ramp + 12 * u + wide(400, 12, ends[0]) + wide(400, 12, ends[1])) : 0);
  const height = pad + 27 * u + (line ? 23 * u : 0) + (scale ? 46 * u : 0) + 30 * u + pad * 0.7;
  return {
    width, height,
    draw(c, x, y) {
      c.fillStyle = cssOf(pal.halo);
      c.fillRect(x, y, width, height);
      c.strokeStyle = cssOf(pal.ink, 0.85);
      c.lineWidth = 1.6 * u;
      c.strokeRect(x, y, width, height);
      c.lineWidth = 0.6 * u;
      c.strokeRect(x + 4 * u, y + 4 * u, width - 8 * u, height - 8 * u);
      c.fillStyle = cssOf(pal.ink);
      c.textBaseline = "middle";
      c.textAlign = "left";
      const left = x + pad;
      let at = y + pad + 11 * u;
      const say = (text: string, weight: number, px: number, tx: number) => { c.font = font(weight, px); c.fillText(text, tx, at); };
      say(title, 700, 27, left);
      at += 25 * u;
      if (line) { say(line, 450, 15, left); at += 23 * u; }
      if (scale && ends) {
        say(scale.name, 450, 15, left);
        at += 20 * u;
        const lo = left + wide(400, 12, ends[0]) + 6 * u, fill = c.createLinearGradient(lo, 0, lo + ramp, 0);
        for (let i = 0; i <= 8; i++) fill.addColorStop(i / 8, cssOf(scale.color(i / 8)));
        c.fillStyle = fill;
        c.fillRect(lo, at - 4.5 * u, ramp, 9 * u);
        c.fillStyle = cssOf(pal.ink);
        say(ends[0], 400, 12, left);
        say(ends[1], 400, 12, lo + ramp + 6 * u);
        at += 26 * u;
      }
      at += 6 * u;
      c.lineWidth = 1.4 * u;
      c.beginPath();
      c.moveTo(left, at - 4 * u); c.lineTo(left, at + 2 * u); c.lineTo(left + bar, at + 2 * u); c.lineTo(left + bar, at - 4 * u);
      c.moveTo(left + bar / 2, at - 1 * u); c.lineTo(left + bar / 2, at + 2 * u);
      c.stroke();
      say(kmText, 400, 12, left + bar + 8 * u);
    },
  };
}

/** The corner where a box covers the least land, the lower left when it makes no difference. */
export function quietCorner(payload: HexMapPayload, part: { view: MapView; width: number; height: number }, box: { width: number; height: number }, margin: number): { x: number; y: number } {
  const world = hexWorld(payload), { view, width, height } = part, floor = payload.plan && floorsOf(payload, world);
  const busy = (t: number) => (floor ? floor[t] !== "outside" : world.biome[t] > LAKE);
  const right = width - margin - box.width, low = height - margin - box.height;
  let best = { x: margin, y: low }, least = Infinity;
  for (const [x, y] of [[margin, low], [right, low], [margin, margin], [right, margin]]) {
    let land = 0;
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 8; j++) {
      const t = tileAt(world, view.x + (x + (box.width * i) / 12 - width / 2) / view.k, view.y + (y + (box.height * j) / 8 - height / 2) / view.k);
      if (t >= 0 && busy(t)) land++;
    }
    if (land < least) { least = land; best = { x, y }; }
  }
  return best;
}

/** The picture itself. */
export async function mapPicture(ask: PictureAsk): Promise<Blob> {
  const { payload, layer, year, lens, page } = ask;
  const part = pictureFrame(ask), { view, width, height } = part;
  const dpr = LONG / Math.max(width, height), mode = lens.show.ink ? "ink" : modeOn(page);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas to draw on");
  const label = cartouche(ctx, ask, view.k, Math.max(width, height), mode), margin = 16;
  const at = quietCorner(payload, part, label, margin);
  const reserve: Box[] = [{ x0: at.x - 4, y0: at.y - 4, x1: at.x + label.width + 4, y1: at.y + label.height + 4 }];
  const painter = new HexMapPainter(hexWorld(payload), payload);
  try {
    painter.draw(ctx, view, { layer, year, selected: null, hover: null, ...lens, show: { ...lens.show, scale: false }, brush: [], stroke: null },
      { width, height, dpr, mode, accent: themeColor("--accent", "", page), fscale: 1, reserve, within: page }, { settled: true, playing: false, margin: 0 });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    label.draw(ctx, at.x, at.y);
    return await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("the picture is too large for this browser"))), "image/png"));
  } finally {
    painter.dispose();
    canvas.width = canvas.height = 0;
  }
}

/** A title as a file name can have it. */
const plainTitle = (title: string): string => title.replace(/[^\p{L}\p{N} _,-]/gu, "").trim() || "World";

const fileName = ({ title, year, layer, payload, lens }: PictureAsk): string =>
  `${plainTitle(payload.plan && payload.plan.floors.length > 1 ? `${title}, ${payload.plan.floors[payload.plan.floor] ?? ""}` : title)}${payload.years > 0 && !payload.plan ? ` year ${year}` : ""}${payload.plan ? "" : ` ${layer}`}${lens.show.ink ? " in ink" : ""}.png`;

/** Draws the picture and saves it. */
export const saveMapPicture = (ask: PictureAsk): Promise<void> => saveAs(fileName(ask), () => mapPicture(ask));

/** Pixels along a heightmap's longest side. */
const HEIGHTS = 2048;

/** Saves a map's heights as a 16-bit grayscale picture, the sea's level in its name. */
export const saveHeightmap = (payload: HexMapPayload, title: string): Promise<void> => {
  const { sea, ...picture } = heightmapOf(hexWorld(payload), HEIGHTS);
  return saveAs(`${plainTitle(title)} heightmap, sea at ${sea}%.png`, () => grayPng(picture));
};

/** Through the system's dialog on desktop, as a download in a browser. */
async function saveAs(name: string, make: () => Promise<Blob>): Promise<void> {
  try {
    const path = isDesktop() ? await pickSaveFilePath(name, ["png"]) : null;
    if (isDesktop() && !path) return;
    const blob = await make();
    if (path) { await writeBinaryFilePath(path, new Uint8Array(await blob.arrayBuffer())); return; }
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    console.error("[solenoid] saving the map's picture failed", e);
    pushNotice("Couldn't save the picture.", "error", 0);
  }
}
