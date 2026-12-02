// [[C100]] chartIsAValue: moving and resizing a Dashboard's boxes in place, on the live board
// ([[dashboards-and-html-pages#Dashboards]] § Arranging the board).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  boardNames, heightOwner, isSnapped, locate, moveBox, nodeAt, setHeight, setShare, setWeights, MIN_BOX_H,
  type BoardDrop, type BoardLayout, type BoardPath,
} from "../dashboardLayout";

/** Where a drop marker draws, in the board's own coordinates (its scrolled content); an outline marks a box loosened
 *  where it is. */
export type Marker = { left: number; top: number; width: number; height: number; outline?: boolean };
type Drag = { name: string; x: number; y: number; drop: BoardDrop | null; marker: Marker | null };
/** A bottom edge being dragged: the boxes whose bottoms move with it. */
export type EdgeDrag = { lit: string[] };

/** A pointer this near a box's left or right edge, as a share of its width, snaps beside it rather than into a stack. */
const SIDE = 0.22;
/** How far into an item of the board from its top or bottom edge a drop lands loose on the board there. */
const BOARD_EDGE = 14;
/** A width snaps to a twelfth of its group within this many pixels. */
const SNAP_PX = 10;
/** The narrowest an item of a row can be dragged. */
const MIN_COL_PX = 120;
/** How far a grip moves before the box is picked up, so a click on it moves nothing. */
const PICK_PX = 6;
/** How far a snapped box is carried within its own place before letting go there loosens it. */
const LOOSEN_PX = 24;

export const pathKey = (p: BoardPath) => p.join(".");

/** Where a box dragged to (x, y) on the page lands, and where its marker draws. Near the top or bottom edge of an item
 *  of the board, or in the gap beyond, it sits loose on the board there. Over another box: its outer fifths snap it
 *  beside, its upper or lower half snap it above or below. Over its own place, carried a little way from where it was
 *  picked up, a snapped box is loosened there. */
export function dropAt(board: BoardLayout, grid: HTMLElement, x: number, y: number, dragged: string, from: { x: number; y: number }): { drop: BoardDrop; marker: Marker } | null {
  const g = grid.getBoundingClientRect();
  const at = (r: DOMRect, dx = 0, dy = 0, w = r.width, h = r.height): Marker =>
    ({ left: r.left - g.left + grid.scrollLeft + dx, top: r.top - g.top + grid.scrollTop + dy, width: w, height: h });
  const items = [...grid.querySelectorAll<HTMLElement>(":scope > .dashboard-cell")];
  for (let i = 0; i < items.length; i++) {
    const r = items[i].getBoundingClientRect();
    if (y >= r.top - 12 && y < r.top + BOARD_EDGE) return { drop: { kind: "board", at: i }, marker: at(r, 0, -8, r.width, 4) };
    if (y > r.bottom - BOARD_EDGE && y <= r.bottom + 12) return { drop: { kind: "board", at: i + 1 }, marker: at(r, 0, r.height + 4, r.width, 4) };
  }
  for (const el of grid.querySelectorAll<HTMLElement>("section[data-name]")) {
    const name = el.dataset.name!;
    const r = el.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    if (name === dragged) {
      if (!isSnapped(board, name) || Math.hypot(x - from.x, y - from.y) < LOOSEN_PX) return null;
      return { drop: { kind: "unsnap" }, marker: { ...at(r), outline: true } };
    }
    const fx = (x - r.left) / r.width;
    if (fx < SIDE) return { drop: { kind: "beside", target: name, side: "before" }, marker: at(r, -8, 0, 4, r.height) };
    if (fx > 1 - SIDE) return { drop: { kind: "beside", target: name, side: "after" }, marker: at(r, r.width + 4, 0, 4, r.height) };
    const above = y < r.top + r.height / 2;
    return { drop: { kind: "stack", target: name, side: above ? "before" : "after" }, marker: at(r, 0, above ? -8 : r.height + 4, r.width, 4) };
  }
  const first = items[0]?.getBoundingClientRect();
  const last = items[items.length - 1]?.getBoundingClientRect();
  if (first && y < first.top) return { drop: { kind: "board", at: 0 }, marker: at(first, 0, -8, first.width, 4) };
  if (last && y > last.bottom) return { drop: { kind: "board", at: items.length }, marker: at(last, 0, last.height + 4, last.width, 4) };
  return null;
}

/** The board's arranging: a box dragged by its grip, the gap between items of a row, an item's right edge in a loose
 *  column, a box's bottom edge. Each change shows live as a draft and lands as one commit when the pointer lets go, if
 *  it changed anything; Escape drops it. */
export function useBoardEditing(gridRef: React.RefObject<HTMLDivElement | null>, board: BoardLayout, commit: (next: BoardLayout) => void) {
  const [draft, setDraft] = useState<BoardLayout | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [edge, setEdge] = useState<EdgeDrag | null>(null);
  const live = useRef<{ draft: BoardLayout | null; drag: Drag | null }>({ draft: null, drag: null });
  live.current = { draft, drag };


  /** A change lands only when it changes something, so a drop back where a box was leaves no undo step. */
  const land = (next: BoardLayout | null) => {
    if (next && JSON.stringify(next) !== JSON.stringify(board)) commit(next);
  };

  const clear = () => { setDraft(null); setDrag(null); setEdge(null); };

  /** A drag: `move` runs on each pointer move, and again each frame the board scrolls under a still pointer, since
   *  near the board's top or bottom edge it scrolls smoothly, faster the nearer, so a drag reaches what's out of view.
   *  It scrolls only the way the pointer has gone from where the drag began, so a handle that starts near an edge (the
   *  lowest box's bottom) doesn't set it scrolling. `cursor` names the drag for its cursor, held over the whole page
   *  while it lasts; `end` runs when it ends, however it ends; `room` makes room past the board's end, for a drag that
   *  grows the board as it goes. */
  const track = (move: (e: PointerEvent) => void, done: () => void, cursor: "grab" | "ns" | "ew", from?: number, end?: () => void, room?: (px: number) => void) => {
    let last: PointerEvent | null = null;
    let frame = 0;
    const scroll = () => {
      frame = 0;
      const grid = gridRef.current;
      if (!grid || !last) return;
      const g = grid.getBoundingClientRect();
      const into = last.clientY < g.top + 48 ? last.clientY - (g.top + 48) : last.clientY > g.bottom - 48 ? last.clientY - (g.bottom - 48) : 0;
      if (!into || (from !== undefined && Math.sign(into) !== Math.sign(last.clientY - from))) return;
      const step = Math.max(-12, Math.min(12, into / 4));
      if (step > 0 && room && grid.scrollTop + grid.clientHeight + step > grid.scrollHeight) room(step);
      const before = grid.scrollTop;
      grid.scrollTop += step;
      if (grid.scrollTop === before) return;
      move(last);
      frame = requestAnimationFrame(scroll);
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      move(e);
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const classes = ["dashboard-arranging", `dashboard-arranging--${cursor}`];
    const off = () => {
      end?.();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      document.body.classList.remove(...classes);
    };
    const up = () => { off(); done(); };
    const cancel = () => { off(); clear(); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    document.body.classList.add(...classes);
  };

  useEffect(() => {
    if (!drag && !draft) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); clear(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [drag, draft]);

  const begin = (e: ReactPointerEvent) => {
    if (e.button !== 0) return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  function finish() {
    const d = live.current.draft;
    clear();
    land(d);
  }

  /** A box picked up by its grip, once the pointer has moved a few pixels. */
  function grip(name: string, e: ReactPointerEvent) {
    if (!begin(e)) return;
    const from = { x: e.clientX, y: e.clientY };
    let picked = false;
    track((m) => {
      const grid = gridRef.current;
      if (!grid) return;
      if (!picked && Math.hypot(m.clientX - from.x, m.clientY - from.y) < PICK_PX) return;
      picked = true;
      const hit = dropAt(board, grid, m.clientX, m.clientY, name, from);
      setDrag({ name, x: m.clientX, y: m.clientY, drop: hit?.drop ?? null, marker: hit?.marker ?? null });
    }, () => {
      const d = live.current.drag;
      clear();
      if (d?.drop) land(moveBox(board, d.name, d.drop));
    }, "grab", from.y);
  }

  const cellAt = (p: BoardPath) => gridRef.current?.querySelector<HTMLElement>(`[data-path="${pathKey(p)}"]`) ?? null;

  /** The gap after item `i` of the row at `row`: the two items share their width, the boundary snapping to a twelfth
   *  of the row. */
  function gap(row: BoardPath, i: number, e: ReactPointerEvent) {
    if (!begin(e)) return;
    const g = nodeAt(board, row);
    const a = cellAt([...row, i])?.getBoundingClientRect();
    const b = cellAt([...row, i + 1])?.getBoundingClientRect();
    const rowEl = cellAt(row);
    if (!g || !("items" in g) || !a || !b || !rowEl) return;
    const rr = rowEl.getBoundingClientRect();
    const weights = g.items.map((x) => x.w ?? 1);
    const pair = weights[i] + weights[i + 1];
    const pairPx = a.width + b.width;
    track((m) => {
      let x = m.clientX - rr.left;
      const step = rr.width / 12;
      const snapped = Math.round(x / step) * step;
      if (Math.abs(snapped - x) < SNAP_PX) x = snapped;
      const leftPx = Math.max(MIN_COL_PX, Math.min(pairPx - MIN_COL_PX, x - (a.left - rr.left)));
      const next = [...weights];
      next[i] = (pair * leftPx) / pairPx;
      next[i + 1] = pair - next[i];
      setDraft(setWeights(board, row, next));
    }, finish, "ew");
  }

  /** The right edge of an item of a loose column: its own width, as a share of the column's, snapping to twelfths. */
  function share(path: BoardPath, e: ReactPointerEvent) {
    if (!begin(e)) return;
    const col = path.length > 1 ? cellAt(path.slice(0, -1)) : gridRef.current;
    const cell = cellAt(path);
    if (!col || !cell) return;
    const cr = col.getBoundingClientRect();
    const left = cell.getBoundingClientRect().left;
    const width = cr.right - left;
    track((m) => {
      let f = (m.clientX - left) / width;
      const snapped = Math.round(f * 12) / 12;
      if (Math.abs(snapped - f) * width < SNAP_PX) f = snapped;
      setDraft(setShare(board, path, Math.max(MIN_COL_PX / width, f)));
    }, finish, "ew");
  }

  /** A box's bottom edge: it sets the height of whatever that edge belongs to (`heightOwner`), so boxes snapped side by
   *  side move together. */
  function boxEdge(name: string, e: ReactPointerEvent) {
    if (!begin(e)) return;
    const p = locate(board, name);
    if (!p) return;
    const owner = heightOwner(board, p);
    const el = cellAt(owner);
    const grid = gridRef.current;
    if (!el || !grid) return;
    const start = el.getBoundingClientRect().height;
    const scroll0 = grid.scrollTop;
    const y0 = e.clientY;
    const key = pathKey(owner);
    setEdge({ lit: boardNames(board).filter((n) => { const q = locate(board, n); return !!q && pathKey(heightOwner(board, q)) === key; }) });
    // The board keeps its scroll height while the drag lasts: a box shrinking at the bottom of a board scrolled to its
    // end would otherwise shorten it, the browser would pull the scroll back, the box would slide under a still pointer
    // and shrink again.
    const hold = document.createElement("div");
    hold.className = "dashboard-hold";
    hold.style.height = `${grid.scrollHeight}px`;
    grid.appendChild(hold);
    track((m) => {
      setDraft(setHeight(board, owner, Math.max(MIN_BOX_H, start + m.clientY - y0 + grid.scrollTop - scroll0)));
    }, finish, "ns", y0, () => hold.remove(), (px) => { hold.style.height = `${grid.scrollTop + grid.clientHeight + px}px`; });
  }

  /** A double-click on a box's bottom edge clears the height it sets. */
  function boxEdgeReset(name: string) {
    const p = locate(board, name);
    if (p) land(setHeight(board, heightOwner(board, p), undefined));
  }

  /** A double-click on a loose item's right edge lets it fill its column's width again. */
  function shareReset(path: BoardPath) {
    land(setShare(board, path, undefined));
  }

  return { shown: draft ?? board, drag, edge, grip, gap, share, boxEdge, boxEdgeReset, shareReset };
}
