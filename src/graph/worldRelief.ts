// [[A1]] visualGraphCalculator, [[worldbuilding-pack#A land of your own]]: a picture as the land a world is made from, light where it is high. It is kept on
// Hex World as text, `200x120|` and a byte of gray a pixel in base64, small enough for a graph's file and finer than its hexes.
const LONGEST = 256;

export interface Relief { text: string; wide: number; tall: number }

/** Gray pixels as the card saves them. */
export function reliefText(gray: Uint8Array, wide: number, tall: number): string {
  let s = "";
  for (let i = 0; i < gray.length; i += 0x8000) s += String.fromCharCode(...gray.subarray(i, i + 0x8000));
  return `${wide}x${tall}|${btoa(s)}`;
}

/** How far apart two colors are, over the three channels. */
const apart = (d: Uint8ClampedArray, i: number, c: readonly number[]): number => Math.hypot(d[i * 4] - c[0], d[i * 4 + 1] - c[1], d[i * 4 + 2] - c[2]);

/** The commonest color among the pixels asked for, near enough to average over; null where there are none. */
function commonest(d: Uint8ClampedArray, of: (i: number) => boolean): number[] | null {
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < d.length / 4; i++) {
    if (!of(i)) continue;
    const key = (d[i * 4] >> 4) << 8 | (d[i * 4 + 1] >> 4) << 4 | d[i * 4 + 2] >> 4, b = bins.get(key) ?? [0, 0, 0, 0];
    b[0] += d[i * 4]; b[1] += d[i * 4 + 1]; b[2] += d[i * 4 + 2]; b[3]++;
    bins.set(key, b);
  }
  let best: [number, number, number, number] | null = null;
  for (const b of bins.values()) if (!best || b[3] > best[3]) best = b;
  return best && [best[0] / best[3], best[1] / best[3], best[2] / best[3]];
}

const NEAR = 40;
/** How far a drawing's own color strays, by a camera or a file that loses a little. Heights spread much wider. */
const SAME = 18;

/** Which pixels are land in a picture that is a drawing of a coast and not of heights, and null for a heightmap. A clear
 *  ground is the sea; so is the color that runs round the edge of a map in color, whatever else is painted on it; so is that of
 *  a picture in two shades, whichever two. */
export function drawnLand(d: Uint8ClampedArray, wide: number, tall: number): boolean[] | null {
  const n = wide * tall, pixels = Array.from({ length: n }, (_, i) => i);
  const clear = pixels.filter((i) => d[i * 4 + 3] < 128).length;
  if (clear > n * 0.03 && clear < n) {
    const ink = commonest(d, (i) => d[i * 4 + 3] >= 128)!, solid = n - clear;
    // One color on nothing is an outline filled in; many shades are heights cut out.
    const colored = pixels.filter((i) => d[i * 4 + 3] >= 128 && Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > 24).length;
    if (colored > solid * 0.3 || pixels.filter((i) => d[i * 4 + 3] >= 128 && apart(d, i, ink) < SAME).length > solid * 0.6) return pixels.map((i) => d[i * 4 + 3] >= 128);
    return null;
  }
  const rim = (i: number): boolean => i < wide || i >= n - wide || i % wide === 0 || i % wide === wide - 1;
  const sea = commonest(d, rim)!;
  const colorful = pixels.filter((i) => Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > 24).length;
  const first = commonest(d, () => true)!, second = commonest(d, (i) => apart(d, i, first) > NEAR);
  if (!second) return null;
  if (colorful > n * 0.3) return pixels.map((i) => apart(d, i, sea) > NEAR);
  // Two shades: nearly all of what isn't the one is the other, but for the soft pixels between them.
  const other = pixels.filter((i) => apart(d, i, first) > NEAR);
  if (other.filter((i) => apart(d, i, second) < SAME).length < other.length * 0.45) return null;
  const seaIsFirst = Math.hypot(...sea.map((c, k) => c - first[k])) < Math.hypot(...sea.map((c, k) => c - second[k]));
  const land = seaIsFirst ? second : first, water = seaIsFirst ? first : second;
  return pixels.map((i) => apart(d, i, land) < apart(d, i, water));
}

/** A picture's pixels as the grays a land is made from: a drawing in black and white, its land white; a heightmap by how light
 *  each looks, with what is clear at the bottom. `sea` is the shade a heightmap says its sea comes up to, as a share. */
export function reliefGrays(d: Uint8ClampedArray, wide: number, tall: number, sea: number | null = null): Uint8Array {
  const drawn = drawnLand(d, wide, tall), out = new Uint8Array(wide * tall);
  for (let i = 0; i < out.length; i++) {
    if (drawn) { out[i] = drawn[i] ? 255 : 0; continue; }
    const light = (d[i * 4] * 0.2126 + d[i * 4 + 1] * 0.7152 + d[i * 4 + 2] * 0.0722) / 255;
    if (d[i * 4 + 3] < 128) out[i] = 0;
    else if (sea === null) out[i] = Math.round(light * 255);
    else out[i] = light <= sea ? 0 : 3 + Math.round((light - sea) / (1 - sea) * 252);
  }
  return out;
}

/** The sea level a heightmap's name gives, as the ones saved from a map do: "Aurenne heightmap, sea at 38%.png". */
export const seaInName = (name: string): number | null => { const m = /sea at (\d{1,2}(?:\.\d+)?)%/i.exec(name); return m ? Number(m[1]) / 100 : null; };

/** The size a picture is kept at: its own shape, no longer than a side can be. */
export function keptSize(wide: number, tall: number): [number, number] {
  const by = Math.min(1, LONGEST / Math.max(wide, tall));
  return [Math.max(2, Math.round(wide * by)), Math.max(2, Math.round(tall * by))];
}

/** How many rows of hexes a map so many columns wide needs to keep a picture's shape. */
export const rowsFor = (cols: number, wide: number, tall: number): number => Math.max(8, Math.min(400, Math.round(cols * tall / wide / (Math.sqrt(3) / 2))));

/** A picture all of one shade. */
export class NoLand extends Error {}

/** A picture as the card keeps it; it throws a sentence for one that shows no land. */
export async function readRelief(file: File): Promise<Relief> {
  const bitmap = await createImageBitmap(file);
  try {
    const [wide, tall] = keptSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = wide; canvas.height = tall;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This picture can't be read here");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, wide, tall);
    const gray = reliefGrays(ctx.getImageData(0, 0, wide, tall).data, wide, tall, seaInName(file.name));
    if (gray.every((g) => g === gray[0])) throw new NoLand();
    return { text: reliefText(gray, wide, tall), wide, tall };
  } finally { bitmap.close(); }
}

/** Asks for a picture; null where none is chosen. */
export function pickPicture(): Promise<File | null> {
  return new Promise((done) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/*";
    input.onchange = () => done(input.files?.[0] ?? null);
    input.oncancel = () => done(null);
    input.click();
  });
}
