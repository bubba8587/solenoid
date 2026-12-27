// [[A1]] visualGraphCalculator, [[worldbuilding-pack#The World surface]]: a map's heights as a grayscale picture, for a terrain tool to read or for this pack
// to read back: the sea floor to the highest peak from black to white, smooth between one hex's middle and the next.
import { center, neighbor, ROW, type HexWorld } from "./hexMapData";
import { frameOf } from "./hexMapShapes";

/** How steeply the ground runs at each hex's middle, by its neighbors: meters a hex width across and down. */
function slopes(world: HexWorld): Float32Array {
  const out = new Float32Array(world.tiles * 2);
  for (let t = 0; t < world.tiles; t++) {
    const [x, y] = center(world, t), h = world.elevation[t];
    let xx = 0, yy = 0, xy = 0, xh = 0, yh = 0;
    for (let s = 0; s < 6; s++) {
      const n = neighbor(world, t, s);
      if (n < 0) continue;
      const [nx, ny] = center(world, n), dx = nx - x, dy = ny - y, dh = world.elevation[n] - h;
      xx += dx * dx; yy += dy * dy; xy += dx * dy; xh += dx * dh; yh += dy * dh;
    }
    const det = xx * yy - xy * xy;
    if (Math.abs(det) > 1e-6) { out[2 * t] = (xh * yy - yh * xy) / det; out[2 * t + 1] = (yh * xx - xh * xy) / det; }
  }
  return out;
}

/** The height anywhere on a map: each hex's own at its middle, and between three middles their slopes run into each other,
 *  never past the highest or the lowest of the three, so land stays land. */
export function heightField(world: HexWorld): (x: number, y: number) => number {
  const run = slopes(world), { cols, rows, elevation } = world;
  const at = (c: number, r: number): number => Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c));
  return (x, y) => {
    // Between two rows of middles, one half a hex over from the other: three of them are the corners round any point.
    const v = Math.max(0, Math.min(rows - 1, y / ROW)), up = Math.max(0, Math.min(rows - 2, Math.floor(v))), low = Math.min(rows - 1, up + 1), down = v - up;
    const shift = (r: number) => (r & 1) * 0.5, right = shift(low) > shift(up);
    // `u` runs along the slant from the upper row to the middle over to the right of it below.
    const u = x - shift(up) - down * 0.5, c = Math.floor(u), part = u - c, below = right ? c : c + 1;
    const corners: [number, number, number][] = part + down <= 1
      ? [[c, up, 1 - part - down], [c + 1, up, part], [below, low, down]]
      : [[c + 1, up, 1 - down], [below, low, 1 - part], [below + 1, low, part + down - 1]];
    let lo = Infinity, hi = -Infinity, sum = 0, weight = 0;
    for (const [cc, r, l] of corners) {
      const t = at(cc, r), [ox, oy] = center(world, t), mx = cc + shift(r), my = r * ROW, w = l * l;
      // A middle past the map's edge is as high as the nearest hex's slope comes to there, so the edge doesn't step from row
      // to row; land stays land and sea sea.
      const out = elevation[t] + run[2 * t] * (mx - ox) + run[2 * t + 1] * (my - oy), h = elevation[t] > 0 ? Math.max(1, out) : Math.min(0, out);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      sum += w * (h + run[2 * t] * (x - mx) + run[2 * t + 1] * (y - my));
      weight += w;
    }
    return Math.max(lo, Math.min(hi, weight > 0 ? sum / weight : lo));
  };
}

export interface Heightmap { width: number; height: number; /** Row by row, 0 the deepest sea and 65535 the highest ground. */ gray: Uint16Array; /** The sea's level as a whole percent of the way from black to white. */ sea: number }

/** A map's heights as a picture so many pixels on its longest side. */
export function heightmapOf(world: HexWorld, longest: number): Heightmap {
  const f = frameOf(world), w = f.x1 - f.x0, h = f.y1 - f.y0, k = longest / Math.max(w, h);
  const width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k));
  let low = 0, high = 1;
  for (const e of world.elevation) { if (e < low) low = e; if (e > high) high = e; }
  // The sea on a whole percent, so what the name says is exact: the floor is let down a little to get there.
  const sea = low < 0 ? Math.min(99, Math.ceil((100 * -low) / (high - low))) : 0, floor = -(high * sea) / (100 - sea);
  const field = heightField(world), gray = new Uint16Array(width * height);
  for (let j = 0, i = 0; j < height; j++) for (let c = 0; c < width; c++, i++) gray[i] = Math.round((65535 * (field(f.x0 + ((c + 0.5) * w) / width, f.y0 + ((j + 0.5) * h) / height) - floor)) / (high - floor));
  return { width, height, gray, sea };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });

function chunk(kind: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}

/** A 16-bit grayscale PNG, which no canvas can write. */
export async function grayPng({ width, height, gray }: Pick<Heightmap, "width" | "height" | "gray">): Promise<Blob> {
  const raw = new Uint8Array(height * (1 + 2 * width));
  for (let j = 0, i = 0, o = 0; j < height; j++) {
    // Each pixel as its difference from the one before (PNG's "Sub"), byte by byte: smooth ground packs small.
    raw[o++] = 1;
    for (let c = 0, high = 0, low = 0; c < width; c++, i++) {
      const v = gray[i], a = v >> 8, b = v & 255;
      raw[o++] = a - high;
      raw[o++] = b - low;
      high = a;
      low = b;
    }
  }
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head.set([16, 0, 0, 0, 0], 8);
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", packed), chunk("IEND", new Uint8Array())], { type: "image/png" });
}
