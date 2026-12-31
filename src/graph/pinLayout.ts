// [[A1]] visualGraphCalculator, [[pinned-cards#The layout]]
// Lays pinned cards out as large as the screen allows, keeping left of, right of, above and below as the graph has them.

interface Box { x: number; y: number; w: number; h: number }
export interface PinCard {
  id: string;
  /** Its center on the canvas. */
  cx: number;
  cy: number;
  /** The size it is drawn at before scaling. */
  w: number;
  h: number;
}
export interface PinTile extends Box { id: string }

const GAP = 28;
const MAX_SCALE = 2.4;
/** Small cards are drawn up and large ones down, part of the way to one common area. */
const EVEN_AREA = 48_000;
const EVEN_POWER = 0.35;

export const evenScale = (w: number, h: number): number => (EVEN_AREA / Math.max(1, w * h)) ** EVEN_POWER;

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** Starts nearest their targets (least squares) for `sizes` in order, `gap` apart, inside 0..span. */
export function placeApart(targets: readonly number[], sizes: readonly number[], gap: number, span: number): number[] {
  const offset: number[] = [];
  let at = 0;
  for (const s of sizes) { offset.push(at); at += s + gap; }
  const slack = Math.max(0, span - (at - gap));
  // With each start less its offset, "in order and apart" is "never falling": pool what falls into its mean.
  const pools: { mean: number; n: number }[] = [];
  targets.forEach((t, i) => {
    let pool = { mean: t - sizes[i] / 2 - offset[i], n: 1 };
    while (pools.length && pools[pools.length - 1].mean > pool.mean) {
      const p = pools.pop()!;
      pool = { mean: (p.mean * p.n + pool.mean * pool.n) / (p.n + pool.n), n: p.n + pool.n };
    }
    pools.push(pool);
  });
  return pools.flatMap((p) => Array<number>(p.n).fill(Math.min(slack, Math.max(0, p.mean)))).map((v, i) => v + offset[i]);
}

/** Every value's place from 0 to 1: half its real distance along, half its rank, so one far-off card can't squash the rest. */
function places(values: readonly number[]): number[] {
  const lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < 1) return values.map(() => 0.5);
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  return values.map((v) => ((v - lo) / (hi - lo) + sorted.indexOf(v) / (sorted.length - 1)) / 2);
}

/** Cuts items in cross order into `lines` runs: `cost(from, to)` summed is least. */
function cut(n: number, lines: number, cost: (from: number, to: number) => number): number[][] {
  const best: { total: number; from: number }[][] = [];
  for (let l = 0; l < lines; l++) {
    best.push([]);
    for (let to = l + 1; to <= n; to++) {
      let pick = { total: l === 0 ? cost(0, to) : Infinity, from: 0 };
      if (l > 0) for (let from = l; from < to; from++) {
        const total = best[l - 1][from].total + cost(from, to);
        if (total < pick.total) pick = { total, from };
      }
      best[l][to] = pick;
    }
  }
  const out: number[][] = [];
  for (let l = lines - 1, to = n; l >= 0; l--) {
    const { from } = best[l][to];
    out.unshift(Array.from({ length: to - from }, (_, i) => from + i));
    to = from;
  }
  return out;
}

/** How much of the graph's left/right and above/below the tiles keep, 0 to 1. */
export function kept(cards: readonly PinCard[], tiles: readonly PinTile[]): number {
  let held = 0, all = 0;
  for (let i = 0; i < cards.length; i++) for (let j = 0; j < i; j++) {
    const dx = cards[i].cx - cards[j].cx, dy = cards[i].cy - cards[j].cy, far = Math.abs(dx) + Math.abs(dy);
    if (far < 1) continue;
    const a = tiles[i], b = tiles[j];
    const side = (graph: number, tile: number) => {
      const w = Math.abs(graph) / far;
      all += w;
      held += w * (Math.abs(tile) < 8 ? 0.5 : Math.sign(tile) === Math.sign(graph) ? 1 : 0);
    };
    side(dx, a.x + a.w / 2 - b.x - b.w / 2);
    side(dy, a.y + a.h / 2 - b.y - b.h / 2);
  }
  return all ? held / all : 1;
}

interface Laid { scale: number; tiles: PinTile[] }

/** `lines` rows of cards, top to bottom. */
function rowsOf(cards: readonly PinCard[], groups: readonly number[][], W: number, H: number): Laid {
  const px = places(cards.map((c) => c.cx)), py = places(cards.map((c) => c.cy));
  const heightOf = (g: readonly number[]) => Math.max(...g.map((i) => cards[i].h));
  const fits = [
    ...groups.map((g) => (W - GAP * (g.length - 1)) / sum(g.map((i) => cards[i].w))),
    (H - GAP * (groups.length - 1)) / sum(groups.map(heightOf)),
  ];
  const scale = Math.max(0.02, Math.min(MAX_SCALE, ...fits));
  // Spread over a little more than they need, not the whole screen: a few pins stay together in the middle.
  const need = Math.max(...groups.map((g) => sum(g.map((i) => cards[i].w * scale)) + GAP * (g.length - 1)));
  const heights = groups.map((g) => heightOf(g) * scale);
  const spanX = Math.min(W, need * 1.3), spanY = Math.min(H, (sum(heights) + GAP * (groups.length - 1)) * 1.15);
  const tops = placeApart(groups.map((g) => (sum(g.map((i) => py[i])) / g.length) * spanY), heights, GAP, spanY);
  const tiles: PinTile[] = new Array(cards.length);
  groups.forEach((g, r) => {
    const row = [...g].sort((a, b) => cards[a].cx - cards[b].cx || cards[a].cy - cards[b].cy);
    const lefts = placeApart(row.map((i) => px[i] * spanX), row.map((i) => cards[i].w * scale), GAP, spanX);
    const mid = sum(g.map((i) => cards[i].cy)) / g.length;
    const spread = Math.max(1, ...g.map((i) => Math.abs(cards[i].cy - mid)));
    row.forEach((i, k) => {
      const h = cards[i].h * scale, free = (heights[r] - h) / 2;
      tiles[i] = { id: cards[i].id, x: lefts[k], y: tops[r] + free + free * ((cards[i].cy - mid) / spread), w: cards[i].w * scale, h };
    });
  });
  const x0 = Math.min(...tiles.map((t) => t.x)), x1 = Math.max(...tiles.map((t) => t.x + t.w));
  const y0 = Math.min(...tiles.map((t) => t.y)), y1 = Math.max(...tiles.map((t) => t.y + t.h));
  for (const t of tiles) { t.x += (W - x0 - x1) / 2; t.y += (H - y0 - y1) / 2; }
  return { scale, tiles };
}

const turned = (c: PinCard): PinCard => ({ id: c.id, cx: c.cy, cy: c.cx, w: c.h, h: c.w });

/** Rows and columns of every count are tried; the largest cards win, less what the arrangement loses of the graph's. */
export function layoutPins(cards: readonly PinCard[], W: number, H: number): PinTile[] {
  if (cards.length === 0) return [];
  let best: { score: number; tiles: PinTile[] } | null = null;
  for (const across of [false, true]) {
    const way = across ? cards.map(turned) : [...cards];
    const [w, h] = across ? [H, W] : [W, H];
    const order = way.map((_, i) => i).sort((a, b) => way[a].cy - way[b].cy || way[a].cx - way[b].cx);
    const cy = order.map((i) => way[i].cy);
    for (let lines = 1; lines <= Math.min(cards.length, 10); lines++) {
      const even = (from: number, to: number) => sum(order.slice(from, to).map((i) => way[i].w)) ** 2;
      const near = (from: number, to: number) => {
        const run = cy.slice(from, to), mid = sum(run) / run.length;
        return sum(run.map((v) => (v - mid) ** 2));
      };
      for (const cost of [even, near]) {
        const laid = rowsOf(way, cut(cards.length, lines, cost).map((g) => g.map((i) => order[i])), w, h);
        const tiles = across ? laid.tiles.map((t) => ({ id: t.id, x: t.y, y: t.x, w: t.h, h: t.w })) : laid.tiles;
        const score = laid.scale * (0.15 + 0.85 * kept(cards, tiles) ** 2);
        if (!best || score > best.score) best = { score, tiles };
      }
    }
  }
  return best!.tiles;
}

/** The tile an arrow key moves to from `from`: the nearest one lying mostly that way, or null. */
export function tileToward(tiles: readonly PinTile[], from: string, dx: number, dy: number): string | null {
  const at = tiles.find((t) => t.id === from);
  if (!at) return tiles[0]?.id ?? null;
  let best: string | null = null, least = Infinity;
  for (const t of tiles) {
    if (t === at) continue;
    const x = t.x + t.w / 2 - at.x - at.w / 2, y = t.y + t.h / 2 - at.y - at.h / 2;
    const along = x * dx + y * dy, aside = Math.abs(x * dy) + Math.abs(y * dx);
    if (along <= 4 || aside > along * 3) continue;
    const far = along + aside * 2;
    if (far < least) { least = far; best = t.id; }
  }
  return best;
}

/** Tiles as they are read, a row at a time from the left: the order their number keys follow. */
export function readingOrder(tiles: readonly PinTile[]): PinTile[] {
  const rows: PinTile[][] = [];
  for (const t of [...tiles].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const row = rows[rows.length - 1];
    if (row && t.y + t.h / 2 < row[0].y + row[0].h) row.push(t); else rows.push([t]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}
