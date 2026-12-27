// [[worldbuilding-pack#Painted tiles]], [[B15]] leanCore: what a person painted on a world, as the text Hex World keeps:
// `<cols>x<rows>|<entry>,…`, an entry being a tile or a run of them, then `e` and the meters added to the height the
// world was made with, `b` and a biome, or both (`120x80|512-530e300,531e-200b5`). No paint is no text.

export interface WorldPaint {
  cols: number;
  rows: number;
  /** Meters added to a tile's made height. */
  height: ReadonlyMap<number, number>;
  biome: ReadonlyMap<number, number>;
}

export const noPaint = (cols: number, rows: number): WorldPaint => ({ cols, rows, height: new Map(), biome: new Map() });

/** Null for a text that isn't paint; an empty text is no paint on a world of the given size. An entry over an earlier one
 *  replaces what it names. */
export function parsePaint(text: string, cols = 0, rows = 0): WorldPaint | null {
  if (!text.trim()) return noPaint(cols, rows);
  const m = /^\s*(\d+)x(\d+)\|(.*)$/s.exec(text);
  if (!m) return null;
  const c = Number(m[1]), r = Number(m[2]), tiles = c * r;
  const height = new Map<number, number>(), biome = new Map<number, number>();
  for (const part of m[3].split(",")) {
    if (!part.trim()) continue;
    const e = /^\s*(\d+)(?:-(\d+))?(?:e([-+]?\d+))?(?:b(\d+))?\s*$/.exec(part);
    if (!e) return null;
    const from = Number(e[1]), to = Math.min(tiles - 1, Number(e[2] ?? e[1]));
    for (let t = from; t <= to; t++) {
      if (e[3] !== undefined) height.set(t, Number(e[3]));
      if (e[4] !== undefined) biome.set(t, Number(e[4]));
    }
  }
  return { cols: c, rows: r, height, biome };
}

/** The same paint is the same text: tiles in order, a run where neighbors match, nothing that changes nothing. */
export function formatPaint(p: WorldPaint): string {
  const tiles = new Set<number>();
  for (const [t, e] of p.height) if (Math.round(e) !== 0) tiles.add(t);
  for (const t of p.biome.keys()) tiles.add(t);
  if (tiles.size === 0) return "";
  const mark = (t: number) => {
    const e = Math.round(p.height.get(t) ?? 0), b = p.biome.get(t);
    return `${e !== 0 ? `e${e}` : ""}${b !== undefined ? `b${b}` : ""}`;
  };
  const runs: string[] = [];
  let from = -1, to = -1, held = "";
  const close = () => { if (from >= 0) runs.push(`${from}${to > from ? `-${to}` : ""}${held}`); };
  for (const t of [...tiles].sort((a, b) => a - b)) {
    const m = mark(t);
    if (t === to + 1 && m === held) { to = t; continue; }
    close();
    from = to = t;
    held = m;
  }
  close();
  return `${p.cols}x${p.rows}|${runs.join(",")}`;
}

/** The paint on a world of another size: each tile keeps its column and row, and one off the map goes. */
export function resizePaint(p: WorldPaint, cols: number, rows: number): WorldPaint {
  if (p.cols === cols && p.rows === rows) return p;
  const move = (from: ReadonlyMap<number, number>) => {
    const out = new Map<number, number>();
    for (const [t, v] of from) {
      const r = Math.floor(t / p.cols), c = t - r * p.cols;
      if (c < cols && r < rows) out.set(r * cols + c, v);
    }
    return out;
  };
  return { cols, rows, height: move(p.height), biome: move(p.biome) };
}

export type Brush = { tool: "raise" | "lower" | "water" | "clear" } | { tool: "biome"; biome: number; isWater: (tile: number) => boolean };

/** What a stroke of Raise or Lower adds, in meters. */
export const STROKE_METERS = 200;
/** Where Water leaves a tile, and the least height Raise lifts one out of the sea to. */
const UNDER = -60, SHORE = 40;
const DEEPEST = -9000, HIGHEST = 9000;

/** One stroke over some tiles, each taken once. `elevation` is the map as it stands, this paint in it. */
export function applyStroke(p: WorldPaint, brush: Brush, tiles: Iterable<number>, elevation: ArrayLike<number>, meters = STROKE_METERS): WorldPaint {
  const height = new Map(p.height), biome = new Map(p.biome);
  const limit = p.cols * p.rows;
  for (const t of new Set(tiles)) {
    if (t < 0 || t >= limit) continue;
    if (brush.tool === "clear") { height.delete(t); biome.delete(t); continue; }
    // Nothing planted grows in a sea or a lake, so the brush passes over them.
    if (brush.tool === "biome") { if (!brush.isWater(t)) biome.set(t, brush.biome); continue; }
    const now = elevation[t] ?? 0;
    const to = brush.tool === "raise" ? Math.min(HIGHEST, Math.max(now + meters, SHORE))
      : brush.tool === "lower" ? Math.max(DEEPEST, now - meters)
      : Math.min(now, UNDER);
    const next = Math.round((height.get(t) ?? 0) + to - now);
    if (next === 0) height.delete(t); else height.set(t, next);
    // A painted land biome can't stay on what is now sea.
    if (brush.tool === "water") biome.delete(t);
  }
  return { ...p, height, biome };
}
