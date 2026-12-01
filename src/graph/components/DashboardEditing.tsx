// [[C100]] chartIsAValue: moving and resizing a Dashboard's boxes in place, on the live board
// ([[reports-and-notes#Dashboards]] § Arranging the board).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { linkBox, linkedWith, locate, moveBox, setBoxHeight, setColWidths, MIN_BOX_H, type BoardDrop, type BoardLayout } from "../dashboardLayout";

/** Where a drop marker draws, in the board's own coordinates (its scrolled content). */
type Marker = { left: number; top: number; width: number; height: number };
type Drag = { name: string; x: number; y: number; drop: BoardDrop | null; marker: Marker | null };
/** A box's bottom edge being dragged: the boxes whose edges light up, and the one it snaps to, if any. */
export type EdgeDrag = { name: string; lit: string[]; snap: string | null };

/** A pointer this near a box's left or right edge, as a share of its width, drops beside it rather than into its stack. */
const SIDE = 0.22;
/** How far into a row from its top or bottom edge a drop starts a new row there. */
const ROW_EDGE = 14;
/** A column boundary snaps to a twelfth of its row within this many pixels. */
const SNAP_PX = 10;
/** How far a grip moves before the box is picked up, so a click on it moves nothing. */
const PICK_PX = 6;
/** How far sideways within its own column a box's edge goes before it lets go of its height and its link. */
const UNSNAP_PX = 36;
/** The narrowest a column can be dragged. */
const MIN_COL_PX = 120;

/** Where a box dragged to (x, y) on the page lands, and where its marker draws: a new row at a row's top or bottom
 *  edge (or the gap beyond it); beside the box under the pointer (its outer fifths); above or below it in its stack (its
 *  middle); or, off every box, into a new row at that height or a new column at that gap. */
export function dropAt(board: BoardLayout, grid: HTMLElement, x: number, y: number, dragged: string): { drop: BoardDrop; marker: Marker } | null {
  const g = grid.getBoundingClientRect();
  const at = (r: DOMRect, dx = 0, dy = 0, w = r.width, h = r.height): Marker =>
    ({ left: r.left - g.left + grid.scrollLeft + dx, top: r.top - g.top + grid.scrollTop + dy, width: w, height: h });
  const rows = [...grid.querySelectorAll<HTMLElement>(":scope > .dashboard-row")];
  // A row's top and bottom edges start a new row above or below it, so a new row needn't be aimed at the thin gap.
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].getBoundingClientRect();
    if (x < r.left || x > r.right) continue;
    if (y >= r.top - 12 && y < r.top + ROW_EDGE) return { drop: { kind: "row", at: i }, marker: at(r, 0, -8, r.width, 4) };
    if (y > r.bottom - ROW_EDGE && y <= r.bottom + 12) return { drop: { kind: "row", at: i + 1 }, marker: at(r, 0, r.height + 4, r.width, 4) };
  }
  for (const el of grid.querySelectorAll<HTMLElement>("section[data-name]")) {
    const name = el.dataset.name!;
    if (name === dragged) continue;
    const r = el.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const p = locate(board, name);
    if (!p) return null;
    const fx = (x - r.left) / r.width;
    const row = rows[p.row]?.getBoundingClientRect() ?? r;
    if (fx < SIDE) return { drop: { kind: "col", row: p.row, at: p.col }, marker: at(r, -8, row.top - r.top, 4, row.height) };
    if (fx > 1 - SIDE) return { drop: { kind: "col", row: p.row, at: p.col + 1 }, marker: at(r, r.width + 4, row.top - r.top, 4, row.height) };
    const above = y < r.top + r.height / 2;
    return { drop: { kind: "stack", row: p.row, col: p.col, at: above ? p.at : p.at + 1 }, marker: at(r, 0, above ? -8 : r.height + 4, r.width, 4) };
  }
  // Off every box: a new row in the gap the pointer is in, or a new column in a row's gap.
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].getBoundingClientRect();
    if (y < r.top) return { drop: { kind: "row", at: i }, marker: at(r, 0, -8, r.width, 4) };
    if (y <= r.bottom) {
      const cols = [...rows[i].querySelectorAll<HTMLElement>(":scope > .dashboard-col")];
      const k = cols.findIndex((c) => x < c.getBoundingClientRect().left);
      const at0 = k < 0 ? cols.length : k;
      const edge = k < 0 ? r.right + 4 : cols[k].getBoundingClientRect().left - 8;
      return { drop: { kind: "col", row: i, at: at0 }, marker: { ...at(r, edge - r.left, 0, 4, r.height) } };
    }
  }
  const last = rows[rows.length - 1]?.getBoundingClientRect();
  return last ? { drop: { kind: "row", at: rows.length }, marker: at(last, 0, last.height + 4, last.width, 4) } : null;
}

/** The board's arranging: a box dragged by its grip, a column's edge, a box's bottom edge. Each change shows live as a
 *  draft and lands as one commit when the pointer lets go, if it changed anything; Escape drops it. */
export function useBoardEditing(gridRef: React.RefObject<HTMLDivElement | null>, board: BoardLayout, commit: (next: BoardLayout) => void) {
  const [draft, setDraft] = useState<BoardLayout | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [edge, setEdge] = useState<EdgeDrag | null>(null);
  const live = useRef<{ draft: BoardLayout | null; drag: Drag | null }>({ draft: null, drag: null });
  live.current = { draft, drag };

  /** Near the board's top or bottom edge the board scrolls, so a drag reaches what's out of view. */
  const autoscroll = (y: number) => {
    const grid = gridRef.current;
    if (!grid) return;
    const g = grid.getBoundingClientRect();
    if (y < g.top + 48) grid.scrollTop -= 14;
    else if (y > g.bottom - 48) grid.scrollTop += 14;
  };

  /** A change lands only when it changes something, so a drop back where a box was leaves no undo step. */
  const land = (next: BoardLayout | null) => {
    if (next && JSON.stringify(next) !== JSON.stringify(board)) commit(next);
  };

  const track = (move: (e: PointerEvent) => void, done: () => void) => {
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); document.body.classList.remove("dashboard-arranging"); done(); };
    const cancel = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); document.body.classList.remove("dashboard-arranging"); setDraft(null); setDrag(null); setEdge(null); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    document.body.classList.add("dashboard-arranging");
  };

  useEffect(() => {
    if (!drag && !draft) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setDraft(null); setDrag(null); setEdge(null); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [drag, draft]);

  /** A box picked up by its grip, once the pointer has moved a few pixels. */
  function grip(name: string, e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const [x0, y0] = [e.clientX, e.clientY];
    let picked = false;
    track((m) => {
      const grid = gridRef.current;
      if (!grid) return;
      if (!picked && Math.hypot(m.clientX - x0, m.clientY - y0) < PICK_PX) return;
      picked = true;
      autoscroll(m.clientY);
      const hit = dropAt(board, grid, m.clientX, m.clientY, name);
      setDrag({ name, x: m.clientX, y: m.clientY, drop: hit?.drop ?? null, marker: hit?.marker ?? null });
    }, () => {
      const d = live.current.drag;
      setDrag(null);
      if (d?.drop) land(moveBox(board, d.name, d.drop));
    });
  }

  /** The edge between a row's column `col` and the next: the two share their width, the boundary snapping to a
   *  twelfth of the row. */
  function colEdge(row: number, col: number, e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rowEl = gridRef.current?.querySelectorAll<HTMLElement>(":scope > .dashboard-row")[row];
    const cols = rowEl ? [...rowEl.querySelectorAll<HTMLElement>(":scope > .dashboard-col")] : [];
    const [a, b] = [cols[col]?.getBoundingClientRect(), cols[col + 1]?.getBoundingClientRect()];
    if (!rowEl || !a || !b) return;
    const rr = rowEl.getBoundingClientRect();
    const weights = board[row].cols.map((c) => c.w);
    const pair = weights[col] + weights[col + 1];
    const pairPx = a.width + b.width;
    track((m) => {
      let edge = m.clientX - rr.left;
      const step = rr.width / 12;
      const snapped = Math.round(edge / step) * step;
      if (Math.abs(snapped - edge) < SNAP_PX) edge = snapped;
      const leftPx = Math.max(MIN_COL_PX, Math.min(pairPx - MIN_COL_PX, edge - (a.left - rr.left)));
      const next = [...weights];
      next[col] = (pair * leftPx) / pairPx;
      next[col + 1] = pair - next[col];
      setDraft(setColWidths(board, row, next));
    }, finish);
  }

  /** A box's bottom edge. Straight down or up it sets the box's height, and its linked boxes' with it. Slid sideways
   *  over another column of its row it snaps to the height of the box there whose bottom is nearest, and on letting go
   *  the two are linked. Slid sideways within its own column it lets go of its link and its height, back to its kind's. */
  function boxEdge(name: string, e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const grid = gridRef.current;
    const p = locate(board, name);
    const el = grid?.querySelector<HTMLElement>(`section[data-name="${CSS.escape(name)}"]`);
    const rowEl = grid?.querySelectorAll<HTMLElement>(":scope > .dashboard-row")[p?.row ?? -1];
    if (!grid || !p || !el || !rowEl) return;
    const x0 = e.clientX;
    // Heights read in the board's scrolled content, so a drag that scrolls the board keeps its place.
    const inBoard = (clientY: number) => clientY - grid.getBoundingClientRect().top + grid.scrollTop;
    const top = inBoard(el.getBoundingClientRect().top);
    const linked = linkedWith(board, name);
    const cols = [...rowEl.querySelectorAll<HTMLElement>(":scope > .dashboard-col")];
    setEdge({ name, lit: linked, snap: null });
    track((m) => {
      autoscroll(m.clientY);
      const y = inBoard(m.clientY);
      const ci = cols.findIndex((c) => { const r = c.getBoundingClientRect(); return m.clientX >= r.left && m.clientX <= r.right; });
      if (ci >= 0 && ci !== p.col) {
        let best: HTMLElement | null = null;
        for (const b of cols[ci].querySelectorAll<HTMLElement>(":scope > section[data-name]")) {
          if (!best || Math.abs(inBoard(b.getBoundingClientRect().bottom) - y) < Math.abs(inBoard(best.getBoundingClientRect().bottom) - y)) best = b;
        }
        if (best) {
          const target = best.dataset.name!;
          setDraft(linkBox(board, name, target, best.getBoundingClientRect().height));
          setEdge({ name, lit: [name, ...linkedWith(board, target)], snap: target });
          return;
        }
      }
      if (ci === p.col && Math.abs(m.clientX - x0) > UNSNAP_PX) {
        setDraft(setBoxHeight(board, name, undefined));
        setEdge({ name, lit: [name], snap: null });
        return;
      }
      setDraft(setBoxHeight(board, name, Math.max(MIN_BOX_H, y - top)));
      setEdge({ name, lit: linked, snap: null });
    }, () => { setEdge(null); finish(); });
  }

  function finish() {
    const d = live.current.draft;
    setDraft(null);
    land(d);
  }

  /** A double-click on a box's bottom edge lets go of its height and its link. */
  function boxEdgeReset(name: string) {
    land(setBoxHeight(board, name, undefined));
  }

  return { shown: draft ?? board, drag, edge, grip, colEdge, boxEdge, boxEdgeReset };
}
