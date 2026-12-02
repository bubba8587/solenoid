// [[C100]] chartIsAValue: a Dashboard's layout ([[dashboards-and-html-pages#Dashboards]]). A board is a tree of groups. A group
// lays its items side by side (a row) or stacked (a column), snapped or loose. Snapped side by side, items share their
// top and bottom edges, so one height, and keep their own widths; snapped stacked, they share their left and right
// edges, so one width, and keep their own heights. Loose, each item sizes on its own and, unsized, fills its place.

/** One box: the input it draws. */
export interface BoardBox { box: string; w?: number; h?: number }
/** A group of items side by side (`row`) or stacked (`col`), snapped or loose. */
export interface BoardGroup { dir: "row" | "col"; snap?: true; items: BoardNode[]; w?: number; h?: number }
/** An item of a group. Its sizes read by the group it sits in. In a row, `w` is its width as a weight against its
 *  neighbors; `h`, its own height in px, holds only in a loose row (a snapped row's items share the row's). In a
 *  column, `h` is its height in px; `w`, its own width as a share of the column's, holds only in a loose column (a
 *  snapped column's items share the column's). An item with no height takes its content's, and fills down to its
 *  group's bottom where its group is taller. */
export type BoardNode = BoardBox | BoardGroup;
/** The board: a loose column of everything on it. */
export type BoardLayout = BoardGroup;
/** An item's place: the index at each level down from the board. */
export type BoardPath = number[];

/** Where a moved box lands: snapped beside a box (`side` before is its left), snapped into a stack with a box
 *  (`side` before is above it), loose on the board at `at` among its items, or loosened where it is. */
export type BoardDrop =
  | { kind: "beside"; target: string; side: "before" | "after" }
  | { kind: "stack"; target: string; side: "before" | "after" }
  | { kind: "board"; at: number }
  | { kind: "unsnap" };

/** The smallest height a person can set. */
export const MIN_BOX_H = 80;

export const emptyBoard = (): BoardLayout => ({ dir: "col", items: [] });
export const isBox = (n: BoardNode): n is BoardBox => "box" in n;

/** Every box's name in reading order: down the board, across a row, down a column. */
export function boardNames(b: BoardNode): string[] {
  return isBox(b) ? [b.box] : b.items.flatMap(boardNames);
}

const sizeOk = (v: unknown, least: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= least;

function readNode(raw: unknown): BoardNode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const sizes = { ...(sizeOk(r.w, 0) && r.w > 0 ? { w: r.w } : null), ...(sizeOk(r.h, MIN_BOX_H) ? { h: Math.round(r.h) } : null) };
  if (typeof r.box === "string") return r.box ? { box: r.box, ...sizes } : null;
  if ((r.dir === "row" || r.dir === "col") && Array.isArray(r.items)) {
    const items = r.items.map(readNode).filter((x): x is BoardNode => x !== null);
    return { dir: r.dir, ...(r.snap === true ? { snap: true as const } : null), items, ...sizes };
  }
  return null;
}

/** A layout read from a save: anything that isn't one is an empty board, an item that isn't one goes, a size that isn't
 *  one goes, and the tree is tidied (`tidy`). */
export function readBoard(raw: unknown): BoardLayout {
  return tidy(readNode(raw) ?? emptyBoard());
}

/** A deep copy, for a change that must not touch the layout it came from. */
export function copyBoard<T extends BoardNode>(b: T): T {
  return JSON.parse(JSON.stringify(b)) as T;
}

/** The tree with nothing that means nothing: an empty group goes; a group of one is its item, which takes the group's
 *  place and sizes; a group inside one of the same direction and kind joins it (a row's weights scaled to keep every
 *  width); a size its group doesn't read goes. The board is always a loose column. */
export function tidy(b: BoardNode): BoardLayout {
  const copy = copyBoard(b);
  const asRoot: BoardGroup = !isBox(copy) && copy.dir === "col" && !copy.snap ? copy : { dir: "col", items: [copy] };
  const root = norm(asRoot, true) as BoardGroup | null;
  if (!root) return emptyBoard();
  delete root.w;
  delete root.h;
  return root;
}

function norm(n: BoardNode, root = false): BoardNode | null {
  if (isBox(n)) return n;
  const items: BoardNode[] = [];
  for (const raw of n.items) {
    const it = norm(raw);
    if (!it) continue;
    if (!isBox(it) && it.dir === n.dir && !!it.snap === !!n.snap) {
      if (n.dir === "row") {
        const total = it.items.reduce((s, x) => s + (x.w ?? 1), 0);
        for (const x of it.items) {
          x.w = ((x.w ?? 1) / total) * (it.w ?? 1);
          if (it.h !== undefined && x.h === undefined) x.h = it.h;
        }
      }
      items.push(...it.items);
    } else items.push(it);
  }
  if (items.length === 0) return root ? { ...n, items } : null;
  if (items.length === 1 && !root) {
    const only = items[0];
    if (n.w !== undefined) only.w = n.w; else delete only.w;
    if (n.h !== undefined) only.h = n.h;
    return only;
  }
  for (const x of items) {
    if (n.dir === "row" && n.snap) delete x.h;
    if (n.dir === "col" && (n.snap || !(x.w !== undefined && x.w > 0 && x.w < 1))) delete x.w;
  }
  return { ...n, items };
}

/** The item at a path. */
export function nodeAt(b: BoardLayout, path: BoardPath): BoardNode | null {
  let n: BoardNode = b;
  for (const i of path) {
    if (isBox(n) || !n.items[i]) return null;
    n = n.items[i];
  }
  return n;
}

/** The group holding the item at a path. */
const parentOf = (b: BoardLayout, path: BoardPath) => nodeAt(b, path.slice(0, -1)) as BoardGroup | null;

/** Where a box sits. */
export function locate(b: BoardNode, name: string, path: BoardPath = []): BoardPath | null {
  if (isBox(b)) return b.box === name ? path : null;
  for (let i = 0; i < b.items.length; i++) {
    const p = locate(b.items[i], name, [...path, i]);
    if (p) return p;
  }
  return null;
}

/** A new box at the end of the board, loose. */
export function appendBox(b: BoardLayout, name: string): BoardLayout {
  const next = copyBoard(b);
  next.items.push({ box: name });
  return tidy(next);
}

export function removeBox(b: BoardLayout, name: string): BoardLayout {
  const strip = (n: BoardNode): BoardNode | null => (isBox(n) ? (n.box === name ? null : n) : { ...n, items: n.items.map(strip).filter((x): x is BoardNode => x !== null) });
  return tidy(strip(copyBoard(b)) ?? emptyBoard());
}

export function renameBox(b: BoardLayout, from: string, to: string): BoardLayout {
  const walk = (n: BoardNode): BoardNode => (isBox(n) ? (n.box === from ? { ...n, box: to } : n) : { ...n, items: n.items.map(walk) });
  return walk(copyBoard(b)) as BoardLayout;
}

/** Whose bottom edge a box's bottom edge is: the box's own, or, where the box fills down to its group's bottom, the
 *  group's (a snapped row's items all end on its bottom; a column's last item, unsized, ends on the column's bottom
 *  when the column is stretched by a row or sized). A drag on the box's bottom edge sets that item's height. */
export function heightOwner(b: BoardLayout, path: BoardPath): BoardPath {
  let p = path;
  while (p.length > 1) {
    const parent = parentOf(b, p);
    const node = nodeAt(b, p);
    if (!parent || !node) break;
    if (parent.dir === "row" && parent.snap) { p = p.slice(0, -1); continue; }
    if (parent.dir === "col" && p[p.length - 1] === parent.items.length - 1 && node.h === undefined) {
      const outer = parentOf(b, p.slice(0, -1));
      if (outer?.dir === "row" || parent.h !== undefined) { p = p.slice(0, -1); continue; }
    }
    break;
  }
  return p;
}

/** Sets an item's height, or with none lets it take its content's. */
export function setHeight(b: BoardLayout, path: BoardPath, h: number | undefined): BoardLayout {
  const next = copyBoard(b);
  const n = nodeAt(next, path);
  if (!n || path.length === 0) return next;
  if (h === undefined) delete n.h;
  else n.h = Math.max(MIN_BOX_H, Math.round(h));
  return next;
}

/** A row's widths, as weights in item order. */
export function setWeights(b: BoardLayout, row: BoardPath, weights: readonly number[]): BoardLayout {
  const next = copyBoard(b);
  const g = nodeAt(next, row);
  if (!g || isBox(g) || g.dir !== "row" || weights.length !== g.items.length) return next;
  g.items.forEach((x, i) => { x.w = Math.max(0.05, weights[i]); });
  return next;
}

/** An item of a loose column's own width, as a share of the column's; none, or nearly all of it, fills it. */
export function setShare(b: BoardLayout, path: BoardPath, f: number | undefined): BoardLayout {
  const next = copyBoard(b);
  const n = nodeAt(next, path);
  const g = parentOf(next, path);
  if (!n || !g || g.dir !== "col" || g.snap) return next;
  if (f === undefined || f >= 0.98) delete n.w;
  else n.w = Math.max(0.1, f);
  return next;
}

/** Can the box at `path` be loosened where it is: it sits in a snapped group. */
export function isSnapped(b: BoardLayout, name: string): boolean {
  const p = locate(b, name);
  return !!p && !!parentOf(b, p)?.snap;
}

/** The box taken from where it was and put where `to` says. A box dropped beside another snaps into a row with it,
 *  taking half its width; dropped above or below, into a column with it; dropped on the board, it sits loose there;
 *  loosened, it leaves its snapped group where it is, the boxes before and after it staying snapped to each other. */
export function moveBox(b: BoardLayout, name: string, to: BoardDrop): BoardLayout {
  const from = locate(b, name);
  if (!from) return copyBoard(b);
  if (to.kind === "unsnap") return unsnap(b, from);
  if (to.kind !== "board" && to.target === name) return copyBoard(b);
  const next = copyBoard(b);
  // Mark the old place, insert, then drop the mark, so every place in `to` keeps meaning the layout before the move.
  const gone: BoardBox = { box: "\u0000" };
  const old = parentOf(next, from)!;
  old.items[from[from.length - 1]] = gone;
  const moved: BoardBox = { box: name };
  if (to.kind === "board") {
    next.items.splice(Math.max(0, Math.min(to.at, next.items.length)), 0, moved);
  } else {
    const tp = locate(next, to.target);
    if (!tp) return copyBoard(b);
    const g = parentOf(next, tp)!;
    const i = tp[tp.length - 1];
    const target = g.items[i];
    const dir = to.kind === "beside" ? "row" : "col";
    const at = to.side === "before" ? i : i + 1;
    if (g.dir === dir && g.snap) {
      if (dir === "row") { target.w = (target.w ?? 1) / 2; moved.w = target.w; }
      g.items.splice(at, 0, moved);
    } else {
      // The new group takes the target's place and its size across the group it joins; inside it, the target keeps a
      // height it set in a column, and the moved box starts at its content's.
      const group: BoardGroup = { dir, snap: true, items: [], ...(target.w !== undefined ? { w: target.w } : null) };
      if (dir === "row" && target.h !== undefined) group.h = target.h;
      const inner: BoardNode = { ...target };
      delete inner.w;
      if (dir === "row") delete inner.h;
      group.items = to.side === "before" ? [moved, inner] : [inner, moved];
      g.items[i] = group;
    }
  }
  const strip = (n: BoardNode): BoardNode | null => (isBox(n) ? (n === gone ? null : n) : { ...n, items: n.items.map(strip).filter((x): x is BoardNode => x !== null) });
  return tidy(strip(next) ?? emptyBoard());
}

function unsnap(b: BoardLayout, from: BoardPath): BoardLayout {
  const next = copyBoard(b);
  const gPath = from.slice(0, -1);
  const g = nodeAt(next, gPath) as BoardGroup | null;
  if (!g || !g.snap || gPath.length === 0) return next;
  const i = from[from.length - 1];
  const box = { ...g.items[i] };
  // Loosened, the box lets go of the size it shared: across a row, its height; down a column, its width.
  if (g.dir === "row") delete box.h; else delete box.w;
  const run = (items: BoardNode[]): BoardNode | null => {
    if (!items.length) return null;
    const r: BoardGroup = { dir: g.dir, snap: true, items };
    if (g.dir === "row") { r.w = items.reduce((s, x) => s + (x.w ?? 1), 0); if (g.h !== undefined) r.h = g.h; }
    return r;
  };
  const loose: BoardGroup = {
    dir: g.dir,
    items: [run(g.items.slice(0, i)), box, run(g.items.slice(i + 1))].filter((x): x is BoardNode => x !== null),
    ...(g.w !== undefined ? { w: g.w } : null),
    ...(g.h !== undefined ? { h: g.h } : null),
  };
  const outer = parentOf(next, gPath)!;
  outer.items[gPath[gPath.length - 1]] = loose;
  return tidy(next);
}
