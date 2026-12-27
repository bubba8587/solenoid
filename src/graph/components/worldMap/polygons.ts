// [[C100]] chartIsAValue: the plane geometry a town is laid out with: cells round points, polygons cut in two and drawn in
// from their edges, lines smoothed and crossed. Every polygon here is convex. Pure.

export type Pt = readonly [number, number];

/** A convex polygon and what lies along each of its edges, edge `i` running from corner `i` to the next. */
export interface Cell { at: Pt[]; side: number[] }

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function area(p: readonly Pt[]): number {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(s) / 2;
}

export function middle(p: readonly Pt[]): Pt {
  let x = 0, y = 0;
  for (const [a, b] of p) { x += a; y += b; }
  return [x / Math.max(1, p.length), y / Math.max(1, p.length)];
}

export function contains(p: readonly Pt[], [x, y]: Pt): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether two convex polygons share any ground: no edge of either has the other wholly outside it. */
export function meets(a: readonly Pt[], b: readonly Pt[]): boolean {
  for (const [p, q] of [[a, b], [b, a]]) for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], nx = y1 - y0, ny = x0 - x1;
    let lo = Infinity, hi = -Infinity, lo2 = Infinity, hi2 = -Infinity;
    for (const [x, y] of p) { const d = x * nx + y * ny; lo = Math.min(lo, d); hi = Math.max(hi, d); }
    for (const [x, y] of q) { const d = x * nx + y * ny; lo2 = Math.min(lo2, d); hi2 = Math.max(hi2, d); }
    if (hi <= lo2 + 1e-9 || hi2 <= lo + 1e-9) return false;
  }
  return true;
}

/** What is left of a cell on the side of a line where `x·nx + y·ny ≤ d`; the new edge is marked `side`. */
export function clip(c: Cell, nx: number, ny: number, d: number, side: number): Cell | null {
  const at: Pt[] = [], sides: number[] = [], n = c.at.length;
  let cut = false;
  for (let i = 0; i < n; i++) {
    const p = c.at[i], q = c.at[(i + 1) % n], a = p[0] * nx + p[1] * ny - d, b = q[0] * nx + q[1] * ny - d;
    if (a <= 0) { at.push(p); sides.push(c.side[i]); }
    if (a <= 0 !== b <= 0) {
      cut = true;
      const m = lerp(p, q, a / (a - b));
      // Leaving, the cut's own edge begins here; coming back, this edge goes on.
      at.push(m);
      sides.push(a <= 0 ? side : c.side[i]);
    }
  }
  if (!cut) return at.length === n ? c : null;
  return at.length >= 3 ? { at, side: sides } : null;
}

/** A cell drawn in from each edge by what `by` says of it; null once nothing is left. */
export function inset(c: Cell, by: (side: number) => number): Cell | null {
  let out: Cell | null = c;
  const [mx, my] = middle(c.at);
  for (let i = 0; i < c.at.length && out; i++) {
    const d = by(c.side[i]);
    if (d <= 0) continue;
    const [x0, y0] = c.at[i], [x1, y1] = c.at[(i + 1) % c.at.length], len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-9) continue;
    let nx = (y1 - y0) / len, ny = (x0 - x1) / len;
    if (nx * (mx - x0) + ny * (my - y0) > 0) { nx = -nx; ny = -ny; }
    out = clip(out, nx, ny, nx * x0 + ny * y0 - d, c.side[i]);
  }
  return out;
}

interface Lie { angle: number; long: number; broad: number; at: Pt }

/** A polygon's box at an angle: its length along whichever way is longer, its breadth, and the box's middle. */
function boxAt(p: readonly Pt[], angle: number): Lie {
  const c = Math.cos(angle), s = Math.sin(angle);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, y] of p) { const u = x * c + y * s, v = y * c - x * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const u = (u0 + u1) / 2, v = (v0 + v1) / 2, at: Pt = [u * c - v * s, u * s + v * c];
  return u1 - u0 >= v1 - v0 ? { angle, long: u1 - u0, broad: v1 - v0, at } : { angle: angle + Math.PI / 2, long: v1 - v0, broad: u1 - u0, at };
}

/** The way a polygon lies: along the edge whose box round it is least. */
export function lie(p: readonly Pt[]): Lie {
  let best: Lie = { angle: 0, long: 1, broad: 1, at: middle(p) }, least = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    if (Math.hypot(x1 - x0, y1 - y0) < 1e-6) continue;
    const box = boxAt(p, Math.atan2(y1 - y0, x1 - x0));
    if (box.long * box.broad < least) { least = box.long * box.broad; best = box; }
  }
  return best;
}

/** Cuts a cell across its long way, `share` of the way along and a little askew, leaving `gap` between the halves. With
 *  `square` its long way is taken along that angle or across it, whichever is longer. */
export function halve(c: Cell, share: number, askew: number, gap: number, side: number, square?: number): Cell[] {
  const { angle, long, at } = square === undefined ? lie(c.at) : boxAt(c.at, square), a = angle + askew, nx = Math.cos(a), ny = Math.sin(a), off = (share - 0.5) * long;
  const d = (at[0] + Math.cos(angle) * off) * nx + (at[1] + Math.sin(angle) * off) * ny;
  return [clip(c, nx, ny, d - gap / 2, side), clip(c, -nx, -ny, -d - gap / 2, side)].filter((x): x is Cell => x !== null);
}

/** A cell cut and cut again until every piece is as small as asked. A cut that would leave a piece narrower than `least`
 *  isn't made, so a sliver stays with its neighbor. */
export function parts(c: Cell, small: () => number, share: () => number, askew: () => number, gap: number, side: number, square?: number, least = 0): Cell[] {
  const out: Cell[] = [], left = [c];
  for (let c = left.pop(); c; c = left.pop()) {
    if (area(c.at) <= small()) { out.push(c); continue; }
    const two = halve(c, share(), askew(), gap, side, square);
    if (two.length < 2 || (least > 0 && two.some((h) => lie(h.at).broad < least))) out.push(c); else left.push(two[1], two[0]);
  }
  return out;
}

/** Where a convex polygon begins and ends along a line `v` up from `from`, in the frame that lies at an angle. */
export function slice(p: readonly Pt[], from: Pt, angle: number, v: number): readonly [number, number] | null {
  const c = Math.cos(angle), s = Math.sin(angle);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = [p[j][0] - from[0], p[j][1] - from[1]], [bx, by] = [p[i][0] - from[0], p[i][1] - from[1]], a = ay * c - ax * s - v, b = by * c - bx * s - v;
    if (a > 0 === b > 0) continue;
    const t = a / (a - b), u = (ax + (bx - ax) * t) * c + (ay + (by - ay) * t) * s;
    lo = Math.min(lo, u);
    hi = Math.max(hi, u);
  }
  return hi > lo ? [lo, hi] : null;
}

/** The ground nearer each point than any other, no wider than `reach`; an edge is marked with the point beyond it, or -1
 *  where only the reach ends it. */
export function cells(points: readonly Pt[], reach: number): (Cell | null)[] {
  const buckets = new Map<string, number[]>(), key = (x: number, y: number) => `${x},${y}`, of = (v: number) => Math.floor(v / reach);
  points.forEach(([x, y], i) => { const k = key(of(x), of(y)), b = buckets.get(k); if (b) b.push(i); else buckets.set(k, [i]); });
  return points.map(([x, y], i) => {
    const near: { j: number; d: number }[] = [];
    for (let r = of(y) - 2; r <= of(y) + 2; r++) for (let c = of(x) - 2; c <= of(x) + 2; c++) for (const j of buckets.get(key(c, r)) ?? []) if (j !== i) near.push({ j, d: dist(points[j], [x, y]) });
    near.sort((a, b) => a.d - b.d);
    let cell: Cell | null = { at: [[x - reach, y - reach], [x + reach, y - reach], [x + reach, y + reach], [x - reach, y + reach]], side: [-1, -1, -1, -1] };
    for (const { j, d } of near) {
      if (!cell || d < 1e-9) return null;
      if (d / 2 > cell.at.reduce((m, p) => Math.max(m, dist(p, [x, y])), 0)) break;
      const nx = (points[j][0] - x) / d, ny = (points[j][1] - y) / d;
      cell = clip(cell, nx, ny, x * nx + y * ny + d / 2, j);
    }
    return cell;
  });
}

// ─── Lines ─────────────────────────────────────────────────────────────────────

/** A line eased `turns` times, its ends staying. */
export function ease(line: readonly Pt[], turns: number): Pt[] {
  let out = line.slice();
  for (let n = 0; n < turns; n++) out = out.map((p, i) => (i === 0 || i === out.length - 1 ? p : [p[0] / 2 + (out[i - 1][0] + out[i + 1][0]) / 4, p[1] / 2 + (out[i - 1][1] + out[i + 1][1]) / 4]));
  return out;
}

/** The same line with a point every `step` of its length. */
export function walk(line: readonly Pt[], step: number): Pt[] {
  if (line.length < 2) return line.slice();
  const out: Pt[] = [line[0]];
  let owed = step;
  for (let i = 1; i < line.length; i++) {
    const len = dist(line[i - 1], line[i]);
    let at = owed;
    for (; at < len; at += step) out.push(lerp(line[i - 1], line[i], at / len));
    owed = at - len;
  }
  const last = line[line.length - 1];
  if (dist(out[out.length - 1], last) < step * 0.4 && out.length > 1) out[out.length - 1] = last; else out.push(last);
  return out;
}

/** A line with only the points it needs to stay within `off` of itself. */
export function simplify(line: readonly Pt[], off: number): Pt[] {
  if (line.length < 3) return line.slice();
  const keep = new Set([0, line.length - 1]), left: [number, number][] = [[0, line.length - 1]];
  for (let s = left.pop(); s; s = left.pop()) {
    const [a, b] = s;
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const d = fromSegment(line[i], line[a], line[b]); if (d > far) { far = d; at = i; } }
    if (at > 0 && far > off) { keep.add(at); left.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep.has(i));
}

export function fromSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Where two segments cross, as shares of each, or null. */
export function crossing(a: Pt, b: Pt, c: Pt, d: Pt): { at: Pt; t: number; u: number } | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], k = rx * sy - ry * sx;
  if (Math.abs(k) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { at: lerp(a, b, t), t, u } : null;
}

/** Lines, each with half its width, to ask how much room a place has: the least distance to any line's edge, below zero on
 *  it, and `far` when nothing is within that. */
export class Lines {
  private readonly grid = new Map<number, { a: Pt; b: Pt; half: number; of: number }[]>();
  constructor(private readonly far: number) {}

  private cell(x: number, y: number): number { return (Math.floor(y / this.far) + 512) * 4096 + Math.floor(x / this.far) + 512; }

  add(line: readonly Pt[], half: number | ((i: number) => number), of = 0): void {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], h = typeof half === "number" ? half : half(i), seg = { a, b, half: h, of }, m = this.far + h;
      const x0 = Math.min(a[0], b[0]) - m, x1 = Math.max(a[0], b[0]) + m, y0 = Math.min(a[1], b[1]) - m, y1 = Math.max(a[1], b[1]) + m;
      for (let y = Math.floor(y0 / this.far); y <= Math.floor(y1 / this.far); y++) for (let x = Math.floor(x0 / this.far); x <= Math.floor(x1 / this.far); x++) {
        const k = (y + 512) * 4096 + x + 512, list = this.grid.get(k);
        if (list) list.push(seg); else this.grid.set(k, [seg]);
      }
    }
  }

  room(p: Pt, but = -1): number {
    let least = this.far;
    for (const s of this.grid.get(this.cell(p[0], p[1])) ?? []) if (s.of !== but) least = Math.min(least, fromSegment(p, s.a, s.b) - s.half);
    return least;
  }

  /** The nearest line's direction at a place, or null with none near. */
  along(p: Pt): number | null {
    let least = this.far, angle: number | null = null;
    for (const s of this.grid.get(this.cell(p[0], p[1])) ?? []) { const d = fromSegment(p, s.a, s.b) - s.half; if (d < least) { least = d; angle = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]); } }
    return angle;
  }
}
