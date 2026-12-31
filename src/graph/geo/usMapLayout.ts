// [[C100]] chartIsAValue
// The US Map figure's geometry: the state outlines as SVG paths and each pin's place, both in the 975×610 Albers USA frame.
import { albersUsa, US_FRAME } from "./albersUsa";
import type { UsMapPayload } from "../chartValue";
import { nameSpot, type NameSpot } from "./usMapLabels";
import states from "./usStates.json";

export type UsMapScope = UsMapPayload["scope"];
export type Box = { x: number; y: number; w: number; h: number };

interface StateRecord { id: string; name: string; rings: number[][] }
export interface StatePath { id: string; name: string; d: string; box: Box; /** Where its name goes. */ nameAt: NameSpot }

const PROJ = albersUsa();
const OFF_48 = new Set(["02", "15"]);

function ringPath(ring: number[], project: (lon: number, lat: number) => [number, number], grow: (x: number, y: number) => void): string {
  let lon = 0, lat = 0, d = "";
  for (let i = 0; i < ring.length; i += 2) {
    lon += ring[i];
    lat += ring[i + 1];
    const [x, y] = project(lon / 100, lat / 100);
    grow(x, y);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return `${d}Z`;
}

const geometry = new Map<UsMapScope, { paths: StatePath[]; box: Box }>();

/** The scope's states and the box that frames them, with a little room at the edges. */
export function usMapGeometry(scope: UsMapScope): { paths: StatePath[]; box: Box } {
  const hit = geometry.get(scope);
  if (hit) return hit;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  const paths = (states as StateRecord[])
    .filter((s) => scope === "all50" || !OFF_48.has(s.id))
    .map((s) => {
      const project = PROJ.forState(s.id);
      let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
      const both = (x: number, y: number) => {
        grow(x, y);
        sx0 = Math.min(sx0, x); sy0 = Math.min(sy0, y); sx1 = Math.max(sx1, x); sy1 = Math.max(sy1, y);
      };
      // The name goes on the largest part: the ring whose own box is widest and tallest.
      let main: [number, number][] = [], most = -1;
      const d = s.rings.map((r) => {
        const pts: [number, number][] = [];
        const path = ringPath(r, project, (x, y) => { both(x, y); pts.push([x, y]); });
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const size = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
        if (size > most) { most = size; main = pts; }
        return path;
      }).join("");
      return { id: s.id, name: s.name, d, box: { x: sx0, y: sy0, w: sx1 - sx0, h: sy1 - sy0 }, nameAt: nameSpot(main) };
    });
  const pad = 8;
  const box = scope === "all50"
    ? { x: Math.min(0, x0) - pad, y: Math.min(0, y0) - pad, w: Math.max(US_FRAME.width, x1) - Math.min(0, x0) + 2 * pad, h: Math.max(US_FRAME.height, y1) - Math.min(0, y0) + 2 * pad }
    : { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  const out = { paths, box };
  geometry.set(scope, out);
  return out;
}

export interface PlacedPin { x: number; y: number; i: number }

/** Each pin's place on the scope's map, in row order; `off` counts the pins neither frame of the scope holds, so a
 *  place in Alaska on the lower-48 map, or outside the country on either, is reported rather than drawn somewhere. */
export function placePins(p: Pick<UsMapPayload, "lat" | "lon">, scope: UsMapScope): { pins: PlacedPin[]; off: number } {
  const pins: PlacedPin[] = [];
  let off = 0;
  for (let i = 0; i < p.lat.length; i++) {
    const at = scope === "all50" ? PROJ.point(p.lon[i], p.lat[i]) : lower48Only(p.lon[i], p.lat[i]);
    if (at) pins.push({ x: at[0], y: at[1], i });
    else off++;
  }
  return { pins, off };
}

function lower48Only(lon: number, lat: number): [number, number] | null {
  const at = PROJ.point(lon, lat);
  if (!at) return null;
  const main = PROJ.lower48(lon, lat);
  return main[0] === at[0] && main[1] === at[1] ? at : null;
}

/** The view box `factor` times closer about the point `(fx, fy)`, a fraction across and down the current box, at its
 *  aspect; no closer than 40 times, and home once it would need more than home. */
export function zoomBox(view: Box, home: Box, factor: number, fx: number, fy: number): Box {
  const aspect = view.h / view.w;
  const w = Math.max(home.w / 40, view.w / factor);
  const h = w * aspect;
  if (w > home.w || h > home.h) return home;
  return clampBox({ x: view.x + (view.w - w) * fx, y: view.y + (view.h - h) * fy, w, h }, home);
}

/** The box moved by `(dx, dy)` frame units, kept over the map so it can't be dragged off into empty space. */
export function panBox(view: Box, home: Box, dx: number, dy: number): Box {
  return clampBox({ ...view, x: view.x + dx, y: view.y + dy }, home);
}

function clampBox(b: Box, home: Box): Box {
  return {
    ...b,
    x: Math.min(home.x + home.w - b.w, Math.max(home.x, b.x)),
    y: Math.min(home.y + home.h - b.h, Math.max(home.y, b.y)),
  };
}

/** A place on the scope's map, or null where the scope has no room for it (see `placePins`). */
export function placeOn(lon: number, lat: number, scope: UsMapScope): [number, number] | null {
  return scope === "all50" ? PROJ.point(lon, lat) : lower48Only(lon, lat);
}

const RAD = Math.PI / 180;
const EARTH_MILES = 3958.8;

/** The great circle from `a` to `b` (each `[lon, lat]`) as `n + 1` places, ends included. */
export function greatCircle(a: [number, number], b: [number, number], n = 24): [number, number][] {
  const v = (lon: number, lat: number) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const p = v(a[0], a[1]), q = v(b[0], b[1]);
  const w = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (w < 1e-9) return [a, b];
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s0 = Math.sin((1 - t) * w) / Math.sin(w), s1 = Math.sin(t * w) / Math.sin(w);
    const x = s0 * p[0] + s1 * q[0], y = s0 * p[1] + s1 * q[1], z = s0 * p[2] + s1 * q[2];
    out.push([Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD]);
  }
  return out;
}

/** The places `miles` from `[lon, lat]` all the way round, `n` of them, as a circle on the ground is. */
export function groundCircle(lon: number, lat: number, miles: number, n = 72): [number, number][] {
  const d = miles / EARTH_MILES, la = lat * RAD, lo = lon * RAD;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const b = (i / n) * 2 * Math.PI;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    out.push([lo2 / RAD, la2 / RAD]);
  }
  return out;
}

const decoded = new Map<string, number[][]>();
function lonLatRings(s: StateRecord): number[][] {
  let hit = decoded.get(s.id);
  if (hit) return hit;
  hit = s.rings.map((r) => {
    let lon = 0, lat = 0;
    const out: number[] = [];
    for (let i = 0; i < r.length; i += 2) { lon += r[i]; lat += r[i + 1]; out.push(lon / 100, lat / 100); }
    return out;
  });
  decoded.set(s.id, hit);
  return hit;
}

/** Whether the place lies inside the state (even-odd over its rings, so a lake or an enclave is outside). */
export function inState(stateId: string, lon: number, lat: number): boolean {
  const s = (states as StateRecord[]).find((r) => r.id === stateId);
  if (!s) return false;
  let inside = false;
  for (const ring of lonLatRings(s)) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** The view that frames these map points with a margin, at the shown map's aspect (height over width; the whole map's
 *  by default), no closer than `closest` times; a view that would need more than home is home. */
export function fitBox(points: [number, number][], home: Box, aspect = home.h / home.w, closest = 40): Box {
  if (points.length === 0) return home;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 0.08;
  const w = Math.max((x1 - x0) * (1 + 2 * pad), ((y1 - y0) * (1 + 2 * pad)) / aspect, home.w / closest);
  const h = w * aspect;
  if (w > home.w || h > home.h) return home;
  return clampBox({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h }, home);
}

export interface PinCluster { x: number; y: number; members: number[] }

/** Pins within `reach` map units of a group's first pin join it, in row order, so a group never splits on a grid line;
 *  each group sits at its members' middle, and a lone pin is a group of one. A grid of `reach` cells finds the near groups. */
export function clusterPins(pins: PlacedPin[], reach: number): PinCluster[] {
  const groups: { ax: number; ay: number; members: PlacedPin[] }[] = [];
  const grid = new Map<string, number[]>();
  const cellOf = (x: number, y: number) => [Math.floor(x / reach), Math.floor(y / reach)];
  for (const p of pins) {
    const [cx, cy] = cellOf(p.x, p.y);
    let hit = -1;
    for (let dx = -1; dx <= 1 && hit < 0; dx++) {
      for (let dy = -1; dy <= 1 && hit < 0; dy++) {
        for (const g of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (Math.hypot(groups[g].ax - p.x, groups[g].ay - p.y) <= reach) { hit = g; break; }
        }
      }
    }
    if (hit >= 0) { groups[hit].members.push(p); continue; }
    grid.set(`${cx},${cy}`, [...(grid.get(`${cx},${cy}`) ?? []), groups.length]);
    groups.push({ ax: p.x, ay: p.y, members: [p] });
  }
  return groups.map(({ members }) => ({
    x: members.reduce((a, p) => a + p.x, 0) / members.length,
    y: members.reduce((a, p) => a + p.y, 0) / members.length,
    members: members.map((p) => p.i),
  }));
}

type Pt = [number, number];

/** The Delaunay triangles of the points (Bowyer–Watson), as index triples; fewer than three distinct points have none. */
export function delaunay(points: Pt[]): [number, number, number][] {
  const n = points.length;
  if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const d = Math.max(x1 - x0, y1 - y0, 1) * 20, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const P: Pt[] = [...points, [mx - d, my - d], [mx + d, my - d], [mx, my + d]];
  type Tri = { a: number; b: number; c: number; cx: number; cy: number; r2: number };
  const circum = (a: number, b: number, c: number): Tri => {
    const [ax, ay] = P[a], [bx, by] = P[b], [cx, cy] = P[c];
    const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)) || 1e-12;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / dd;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / dd;
    return { a, b, c, cx: ux, cy: uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2 };
  };
  let tris: Tri[] = [circum(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [px, py] = P[i];
    const bad: Tri[] = [], keep: Tri[] = [];
    for (const t of tris) ((px - t.cx) ** 2 + (py - t.cy) ** 2 < t.r2 ? bad : keep).push(t);
    // The hole's edges are the bad triangles' edges that only one of them has.
    const edges = new Map<string, [number, number]>();
    for (const t of bad) {
      for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as const) {
        const k = u < v ? `${u},${v}` : `${v},${u}`;
        if (edges.has(k)) edges.delete(k); else edges.set(k, [u, v]);
      }
    }
    for (const [u, v] of edges.values()) keep.push(circum(u, v, i));
    tris = keep;
  }
  return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}

const REACH = 3;
/** A tight shape around a group of places: the Delaunay triangles whose every edge is short, the spanning tree's short
 *  links between what they leave apart, and each place as a dot; a far place stands alone. "Short" is `REACH` times the
 *  group's wider spacing (three quarters of its spanning-tree links are shorter, so a tight clump in it doesn't make the
 *  whole group strict), and never under `floor`. Drawn with a round stroke, padded. */
export function regionShape(points: Pt[], floor: number): { triangles: Pt[][]; links: [Pt, Pt][]; dots: Pt[] } {
  const seen = new Set<string>();
  const pts = points.filter(([x, y]) => { const k = `${x.toFixed(2)},${y.toFixed(2)}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const n = pts.length;
  const dist = (i: number, j: number) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
  // Prim's spanning tree, O(n²): a group is at most a few hundred places.
  const tree: [number, number, number][] = [];
  if (n > 1) {
    const inTree = new Array<boolean>(n).fill(false), best = new Array<number>(n).fill(Infinity), from = new Array<number>(n).fill(-1);
    best[0] = 0;
    for (let k = 0; k < n; k++) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
      inTree[u] = true;
      if (from[u] >= 0) tree.push([from[u], u, best[u]]);
      for (let v = 0; v < n; v++) if (!inTree[v]) { const w = dist(u, v); if (w < best[v]) { best[v] = w; from[v] = u; } }
    }
  }
  const sorted = tree.map((e) => e[2]).sort((a, b) => a - b);
  const reach = Math.max(floor, REACH * (sorted.length ? sorted[Math.floor(sorted.length * 0.75)] : 0));
  const triangles = delaunay(pts)
    .filter(([a, b, c]) => dist(a, b) <= reach && dist(b, c) <= reach && dist(c, a) <= reach)
    .map((t) => t.map((i) => pts[i]));
  const links = tree.filter((e) => e[2] <= reach).map(([a, b]): [Pt, Pt] => [pts[a], pts[b]]);
  return { triangles, links, dots: pts };
}
