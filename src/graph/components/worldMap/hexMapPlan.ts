// [[C100]] chartIsAValue: one floor of a building or a dungeon, drawn as a game master draws one: solid walls, floors by
// what they are made of, doors across their openings, stairs, and rock hatched round what is dug. It stands still through
// the years, so it is drawn once a view.
import type { HexMapPayload } from "../../chartValue";
import { CORNER, ROW, Territory, center, neighbor, type HexWorld } from "./hexMapData";
import { contour, frameOf, hash, loopsPath } from "./hexMapShapes";
import { PLAN_PALETTE, cssOf, realmColor, type MapMode, type PlanPalette, type Rgb } from "./hexMapPalette";

type Ctx = CanvasRenderingContext2D;

export type Floor = keyof PlanPalette["floors"] | "outside" | "wall" | "door" | "secret" | "stairs" | "rubble" | "pit";
const NAMES: Readonly<Record<string, Floor>> = {
  Outside: "outside", Wall: "wall", Water: "water", "Stone floor": "stone", "Wood floor": "wood", "Earth floor": "earth", "Cave floor": "cave",
  Courtyard: "court", Garden: "garden", Door: "door", Stairs: "stairs", Rubble: "rubble", Pit: "pit", "Secret door": "secret",
};
/** Whether this floor is dug out of the ground rather than built on it. */
export const isDug = (plan: HexMapPayload["plan"]): boolean => !!plan && /tomb|barrow|ruin|lair|cave|dungeon|crypt|mine|grave|vault|cellar|relic/i.test(`${plan.kind} ${plan.floors[plan.floor] ?? ""}`);

/** What each tile of a plan is. A name it doesn't know is stone. */
export const floorsOf = (p: HexMapPayload, world: HexWorld): Floor[] => { const kinds = p.biomes.map((n) => NAMES[n] ?? "stone"); return Array.from(world.biome, (b) => kinds[b] ?? "stone"); };

const GROUNDS: ReadonlySet<Floor> = new Set<Floor>(["stone", "wood", "earth", "cave", "court", "garden", "water"]);

/** The floor under each open tile: a door's, a stair's, a pit's or a heap's is that of the tiles round it. */
function groundsOf(world: HexWorld, floor: readonly Floor[]): Floor[] {
  const under = floor.slice();
  let open: number[] = [];
  floor.forEach((f, t) => { if (f !== "wall" && f !== "outside" && !GROUNDS.has(f)) open.push(t); });
  while (open.length > 0) {
    const found: [number, Floor][] = [], left: number[] = [];
    for (const t of open) {
      const count = new Map<Floor, number>();
      for (let s = 0; s < 6; s++) { const n = neighbor(world, t, s); if (n >= 0 && GROUNDS.has(under[n]) && under[n] !== "water") count.set(under[n], (count.get(under[n]) ?? 0) + 1); }
      const [most] = [...count].sort((a, b) => b[1] - a[1]);
      if (most) found.push([t, most[0]]); else left.push(t);
    }
    if (found.length === 0) { for (const t of left) under[t] = "stone"; break; }
    for (const [t, f] of found) under[t] = f;
    open = left;
  }
  return under;
}

/** Whose room each tile is in, for a number to be set well inside it: a tile nobody's in the middle of one is its. */
export function roomsOf(p: HexMapPayload, world: HexWorld, owner: Uint16Array): Uint16Array {
  const floor = floorsOf(p, world), rooms = owner.slice();
  for (let turn = 0; turn < 3; turn++) {
    const was = rooms.slice();
    for (let t = 0; t < world.tiles; t++) {
      if (was[t] !== 0 || floor[t] === "wall" || floor[t] === "outside" || floor[t] === "door" || floor[t] === "secret") continue;
      const near = new Map<number, number>();
      for (let s = 0; s < 6; s++) { const n = neighbor(world, t, s); if (n >= 0 && was[n] > 0) near.set(was[n], (near.get(was[n]) ?? 0) + 1); }
      for (const [r, n] of near) if (n >= 3) rooms[t] = r;
    }
  }
  return rooms;
}

const toPlayers = new WeakMap<HexMapPayload, Floor[]>();

/** A plan as whoever comes in finds it: a secret door is wall, what lies only behind one isn't there, and a small pit
 *  something dangerous is written of is floor. A ditch is plain to see. */
export function playersPlan(p: HexMapPayload, world: HexWorld): Floor[] {
  const known = toPlayers.get(p);
  if (known) return known;
  const all = floorsOf(p, world), out = all.slice(), dug = isDug(p.plan);
  /** Every tile like this one that hangs together with it, up to so many. */
  const patch = (from: number, like: (t: number) => boolean, most = Infinity) => {
    const got = [from], seen = new Set(got);
    for (let i = 0; i < got.length && got.length <= most; i++) for (let s = 0; s < 6; s++) { const n = neighbor(world, got[i], s); if (n >= 0 && !seen.has(n) && like(n)) { seen.add(n); got.push(n); } }
    return got;
  };
  const under = groundsOf(world, all);
  for (const f of p.finds) if (f.kind === "Danger" && all[f.tile] === "pit") { const pit = patch(f.tile, (t) => all[t] === "pit", 7); if (pit.length <= 7) for (const t of pit) out[t] = under[t]; }

  const open = (t: number) => all[t] !== "wall" && all[t] !== "outside" && all[t] !== "secret";
  const ways = new Set(p.places.map((x) => x.tile)), seen = new Set<number>(), parts: number[][] = [];
  for (let t = 0; t < world.tiles; t++) if (open(t) && !seen.has(t)) { const part = patch(t, open); for (const u of part) seen.add(u); parts.push(part); }
  // With no way in marked, the largest part is taken for the way in.
  const comeInto = parts.filter((part) => part.some((t) => ways.has(t)));
  if (comeInto.length === 0 && parts.length > 0) comeInto.push(parts.reduce((a, b) => (b.length > a.length ? b : a)));
  const behind = (part: number[]) => !comeInto.includes(part) && part.some((t) => [0, 1, 2, 3, 4, 5].some((s) => { const n = neighbor(world, t, s); return n >= 0 && all[n] === "secret"; }));
  // In rock nothing shows; in a building it is wall as thick as the room is wide.
  const hidden = new Set(parts.filter(behind).flat());
  for (const t of hidden) out[t] = dug ? "outside" : "wall";
  all.forEach((f, t) => { if (f === "secret") out[t] = "wall"; });
  if (dug && hidden.size > 0) {
    const beside = (t: number, of: (n: number) => boolean) => [0, 1, 2, 3, 4, 5].some((s) => { const n = neighbor(world, t, s); return n >= 0 && of(n); });
    all.forEach((f, t) => { if ((f === "wall" || f === "secret") && beside(t, (n) => hidden.has(n)) && !beside(t, (n) => open(n) && !hidden.has(n))) out[t] = "outside"; });
    out.slice().forEach((f, t, was) => { if (f === "wall" && all[t] === "wall" && !beside(t, (n) => was[n] !== "outside")) out[t] = "outside"; });
  }
  toPlayers.set(p, out);
  return out;
}

/** Whether a tile is one the players don't know of. */
export const unseen = (floor: readonly Floor[], t: number): boolean => floor[t] === "wall" || floor[t] === "outside";

const kept = new WeakMap<HexMapPayload, ReadonlySet<number>>();

/** The rooms the players don't know of, by their place in `realms` counted from 1. */
export function hiddenRooms(p: HexMapPayload, world: HexWorld): ReadonlySet<number> {
  const known = kept.get(p);
  if (known) return known;
  const floor = playersPlan(p, world), at = new Territory(world), out = new Set<number>(), shown = new Set<number>();
  at.seek(p.years);
  at.owner.forEach((r, t) => { if (r > 0) (unseen(floor, t) ? out : shown).add(r); });
  for (const r of shown) out.delete(r);
  kept.set(p, out);
  return out;
}

/** The side of a door's tile its leaf lies along: the way the wall runs through it. */
export function wallThrough(world: HexWorld, floor: readonly Floor[], t: number): number {
  const solid = (n: number) => (n < 0 || floor[n] === "wall" || floor[n] === "outside" ? 1 : floor[n] === "secret" || floor[n] === "door" ? 0.5 : 0);
  let best = 0, most = -1;
  for (let side = 0; side < 3; side++) {
    const n = solid(neighbor(world, t, side)) + solid(neighbor(world, t, side + 3));
    if (n > most) { most = n; best = side; }
  }
  return best;
}

export function paintPlan(ctx: Ctx, world: HexWorld, p: HexMapPayload, owner: Uint16Array, mode: MapMode, k: number, show: { grid: boolean; secrets: boolean }): void {
  const pal = PLAN_PALETTE[mode], floor = show.secrets ? floorsOf(p, world) : playersPlan(p, world), f = frameOf(world), px = 1 / k, dug = isDug(p.plan), under = groundsOf(world, floor);
  const open = (t: number) => !unseen(floor, t);
  const tiles = (of: (t: number) => boolean) => { const out: number[] = []; for (let t = 0; t < world.tiles; t++) if (of(t)) out.push(t); return out; };
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.fillStyle = cssOf(pal.outside);
  ctx.fillRect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0);

  const mass = loopsPath(contour(world, (t) => floor[t] !== "outside", 3));
  const ink = mode === "ink";
  if (dug) hatch(ctx, world, floor, pal, px, ink ? 0 : 1);
  else { ctx.strokeStyle = cssOf(pal.wall, 0.1); for (const w of [1.6, 1, 0.5]) { ctx.lineWidth = w; ctx.stroke(mass); } }
  // A printer is spared the black: rock is hatched through, and a built wall ruled on a slant.
  if (!ink) { ctx.fillStyle = cssOf(pal.wall); ctx.fill(mass, "evenodd"); }
  else if (!dug) {
    const rules = new Path2D(), step = Math.max(0.16, 3.2 * px);
    for (let d = f.x0 - (f.y1 - f.y0); d < f.x1; d += step) { rules.moveTo(d, f.y1); rules.lineTo(d + f.y1 - f.y0, f.y0); }
    ctx.save();
    ctx.clip(mass, "evenodd");
    ctx.strokeStyle = cssOf(pal.ink, 0.75);
    ctx.lineWidth = Math.min(0.05, 0.8 * px);
    ctx.stroke(rules);
    ctx.restore();
    ctx.strokeStyle = cssOf(pal.line);
    ctx.lineWidth = Math.min(0.12, 1.6 * px);
    ctx.stroke(mass);
  }

  const rooms = loopsPath(contour(world, open, 3));
  ctx.save();
  ctx.clip(rooms, "evenodd");
  ctx.fillStyle = cssOf(pal.floors.stone);
  ctx.fillRect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0);
  // Each ground runs on under the walls beside it, so no other shows between it and them.
  for (const kind of ["cave", "earth", "wood", "court", "garden", "water"] as const) {
    const mine = new Set(tiles((t) => open(t) && under[t] === kind));
    if (mine.size === 0) continue;
    ctx.fillStyle = cssOf(pal.floors[kind]);
    ctx.fill(hexes(world, mine, 1.03));
    for (const t of [...mine]) for (let s = 0; s < 6; s++) { const n = neighbor(world, t, s); if (n >= 0 && !open(n)) mine.add(n); }
    ctx.fill(loopsPath(contour(world, (t) => mine.has(t), 2)), "evenodd");
  }
  texture(ctx, world, floor, pal, px);
  /** The room a pillar stands in: a wall tile with the one room on every side. */
  const pillarIn = (t: number) => {
    const n = neighbor(world, t, 0), r = n < 0 ? 0 : owner[n];
    return [1, 2, 3, 4, 5].every((s) => { const m = neighbor(world, t, s); return m >= 0 && owner[m] === r && open(m); }) ? r : 0;
  };
  p.realms.forEach((r, i) => {
    ctx.fillStyle = cssOf(rgb(realmColor(mode, r.color).fill), mode === "ink" ? 0 : mode === "light" ? 0.16 : 0.13);
    ctx.fill(hexes(world, tiles((t) => (open(t) ? owner[t] === i + 1 : pillarIn(t) === i + 1)), 1.02));
  });
  if (show.grid) { ctx.strokeStyle = cssOf(pal.ink, mode === "dark" ? 0.15 : mode === "ink" ? 0.3 : 0.17); ctx.lineWidth = 0.9 * px; ctx.stroke(hexes(world, tiles(open), 1)); }
  ctx.restore();

  ctx.strokeStyle = cssOf(pal.line);
  ctx.lineWidth = ink ? Math.min(0.2, 2.6 * px) : Math.min(0.14, 1.7 * px);
  ctx.stroke(rooms);
  for (let t = 0; t < world.tiles; t++) {
    const [x, y] = center(world, t);
    if (floor[t] === "door" || floor[t] === "secret") door(ctx, x, y, (-Math.PI / 3) * wallThrough(world, floor, t), floor[t] === "secret", pal, px);
    else if (floor[t] === "stairs") stairs(ctx, world, floor, t, pal, px);
    else if (floor[t] === "pit") pit(ctx, x, y, pal);
  }
}

const rgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function hexes(world: HexWorld, tiles: Iterable<number>, grow: number): Path2D {
  const p = new Path2D(), R = CORNER * grow, H = 0.5 * grow;
  for (const t of tiles) {
    const [x, y] = center(world, t);
    p.moveTo(x, y - R); p.lineTo(x + H, y - R / 2); p.lineTo(x + H, y + R / 2); p.lineTo(x, y + R); p.lineTo(x - H, y + R / 2); p.lineTo(x - H, y - R / 2); p.lineTo(x, y - R);
  }
  return p;
}

/** Clusters of short strokes in the rock, two tiles deep and thinning out, from the wall's outside or from ring `from` in. */
function hatch(ctx: Ctx, world: HexWorld, floor: readonly Floor[], pal: PlanPalette, px: number, from: 0 | 1): void {
  const p = new Path2D(), near = new Map<number, number>();
  let edge = Array.from({ length: world.tiles }, (_, t) => t).filter((t) => floor[t] !== "outside");
  for (const t of edge) near.set(t, 0);
  for (let ring = 1; ring <= 2; ring++) {
    const next: number[] = [];
    for (const t of edge) for (let s = 0; s < 6; s++) { const n = neighbor(world, t, s); if (n >= 0 && !near.has(n)) { near.set(n, ring); next.push(n); } }
    edge = next;
  }
  for (const [t, ring] of near) {
    if (ring < from || (ring === 0 && floor[t] !== "wall")) continue;
    const [cx, cy] = center(world, t);
    for (let i = 0; i < (ring === 0 ? 7 : ring === 1 ? 5 : 2); i++) {
      const x = cx + (hash(t, 100 + i) - 0.5) * 0.9, y = cy + (hash(t, 110 + i) - 0.5) * 0.9, a = hash(t, 120 + i) * Math.PI, c = Math.cos(a), s = Math.sin(a), long = 0.2 + 0.1 * hash(t, 130 + i);
      for (const o of [-0.1, 0, 0.1]) { p.moveTo(x - c * long - s * o, y - s * long + c * o); p.lineTo(x + c * long - s * o, y + s * long + c * o); }
    }
  }
  ctx.strokeStyle = cssOf(pal.line, 0.5);
  ctx.lineWidth = Math.min(0.05, 1 * px);
  ctx.stroke(p);
}

/** Planks, ripples, tufts, cobbles and stones, faint enough to write over. */
function texture(ctx: Ctx, world: HexWorld, floor: readonly Floor[], pal: PlanPalette, px: number): void {
  const planks = new Path2D(), waves = new Path2D(), tufts = new Path2D(), grains = new Path2D(), cobbles = new Path2D(), stones = new Path2D();
  const dot = (p: Path2D, x: number, y: number, r: number) => { p.moveTo(x + r, y); p.arc(x, y, r, 0, 2 * Math.PI); };
  for (let t = 0; t < world.tiles; t++) {
    const [x, y] = center(world, t), h = (salt: number) => hash(t, salt) - 0.5;
    switch (floor[t]) {
      case "wood":
        for (const o of [-ROW / 3, 0, ROW / 3]) { planks.moveTo(x - 0.52, y + o); planks.lineTo(x + 0.52, y + o); }
        for (const [i, o] of [-ROW / 3, 0, ROW / 3].entries()) { const j = x + h(140 + i) * 0.9; planks.moveTo(j, y + o); planks.lineTo(j, y + o + ROW / 3); }
        break;
      case "water": { const wx = x + h(150) * 0.4, wy = y + h(151) * 0.5; waves.moveTo(wx - 0.24, wy); waves.quadraticCurveTo(wx - 0.12, wy - 0.1, wx, wy); waves.quadraticCurveTo(wx + 0.12, wy + 0.1, wx + 0.24, wy); break; }
      case "garden": for (let i = 0; i < 4; i++) dot(tufts, x + h(160 + i) * 0.8, y + h(170 + i) * 0.8, 0.05 + 0.05 * hash(t, 180 + i)); break;
      case "earth": case "cave": for (let i = 0; i < 3; i++) dot(grains, x + h(190 + i) * 0.85, y + h(200 + i) * 0.85, 0.022); break;
      case "court": for (let i = 0; i < 3; i++) { const cx = x + h(210 + i) * 0.7, cy = y + h(220 + i) * 0.7; cobbles.moveTo(cx + 0.09, cy); cobbles.ellipse(cx, cy, 0.09, 0.06, 0, 0, 2 * Math.PI); } break;
      case "rubble": for (let i = 0; i < 6; i++) dot(stones, x + h(230 + i) * 0.75, y + h(240 + i) * 0.75, 0.05 + 0.07 * hash(t, 250 + i)); break;
      default:
    }
  }
  ctx.lineWidth = Math.min(0.03, 0.8 * px);
  ctx.strokeStyle = cssOf(pal.ink, 0.2); ctx.stroke(planks); ctx.stroke(cobbles);
  ctx.strokeStyle = cssOf(pal.ripple, 0.8); ctx.stroke(waves);
  ctx.fillStyle = cssOf(pal.leaf, 0.7); ctx.fill(tufts);
  ctx.fillStyle = cssOf(pal.ink, 0.3); ctx.fill(grains);
  ctx.fillStyle = cssOf(pal.stoneLit); ctx.fill(stones); ctx.strokeStyle = cssOf(pal.ink, 0.6); ctx.stroke(stones);
}

function door(ctx: Ctx, x: number, y: number, along: number, secret: boolean, pal: PlanPalette, px: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(along);
  const long = 0.92, thick = 0.26;
  ctx.fillStyle = cssOf(secret ? pal.wall : pal.door);
  ctx.strokeStyle = cssOf(secret ? pal.secret : pal.line);
  ctx.lineWidth = Math.min(0.08, 1.4 * px);
  ctx.beginPath();
  ctx.rect(-long / 2, -thick / 2, long, thick);
  ctx.fill();
  if (secret) ctx.setLineDash([0.14, 0.1]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!secret) { ctx.beginPath(); ctx.arc(long * 0.32, 0, 0.045, 0, 2 * Math.PI); ctx.fillStyle = cssOf(pal.line); ctx.fill(); }
  ctx.restore();
}

/** Treads across the way the flight runs: toward its next stair, or away from the wall behind it. */
function stairs(ctx: Ctx, world: HexWorld, floor: readonly Floor[], t: number, pal: PlanPalette, px: number): void {
  const sides = [0, 1, 2, 3, 4, 5], is = (s: number, kind: Floor) => { const n = neighbor(world, t, s); return n >= 0 && floor[n] === kind; };
  const run = sides.find((s) => is(s, "stairs")) ?? sides.find((s) => is(s, "wall")) ?? 0;
  const [x, y] = center(world, t);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((-Math.PI / 3) * run);
  ctx.strokeStyle = cssOf(pal.line);
  ctx.lineWidth = Math.min(0.07, 1.3 * px);
  ctx.beginPath();
  for (let i = 0; i < 5; i++) { const at = -0.4 + i * 0.2, w = 0.42 - i * 0.05; ctx.moveTo(at, -w); ctx.lineTo(at, w); }
  ctx.stroke();
  ctx.restore();
}

function pit(ctx: Ctx, x: number, y: number, pal: PlanPalette): void {
  const g = ctx.createRadialGradient(x, y, 0.08, x, y, 0.46);
  g.addColorStop(0, cssOf(pal.pit));
  g.addColorStop(0.8, cssOf(pal.pit, 0.92));
  g.addColorStop(1, cssOf(pal.pit, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, 0.46, 0, 2 * Math.PI);
  ctx.fill();
}
