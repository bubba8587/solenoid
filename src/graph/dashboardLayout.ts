// [[C100]] chartIsAValue: a Dashboard's layout ([[reports-and-notes#Dashboards]]). A board is rows; a row splits into
// columns by width; a column stacks its boxes. Heights come from each box's content unless a box sets its own.

/** One box: the input it draws, and the height a person set, in px; none takes its kind's. A column's last box has no
 *  height of its own: it fills down to its row's bottom, so boxes side by side end on one line. */
export interface BoardBox { name: string; h?: number }
/** A column of a row: its share of the row's width (a weight against its neighbors) and its stack of boxes. */
export interface BoardCol { w: number; boxes: BoardBox[] }
/** A row: its columns, and the height a person set, in px; none takes its tallest column's. */
export interface BoardRow { cols: BoardCol[]; h?: number }
export type BoardLayout = BoardRow[];

/** Where a moved box lands: a new row before row `at` (the end with `at` past the last); a new column in a row
 *  before column `at`; or into a column's stack before box `at`. */
export type BoardDrop =
  | { kind: "row"; at: number }
  | { kind: "col"; row: number; at: number }
  | { kind: "stack"; row: number; col: number; at: number };

/** The smallest box height a person can set, and the heights a box takes when it sets none. */
export const MIN_BOX_H = 80;

/** Every box's name, row by row, column by column, down each stack: the board's reading order. */
export function boardNames(b: BoardLayout): string[] {
  return b.flatMap((r) => r.cols.flatMap((c) => c.boxes.map((x) => x.name)));
}

/** A layout read from a save: anything that isn't one is empty, a box without a name is dropped, a width that isn't a
 *  positive number is 1, a height under the floor is none. */
export function readBoard(raw: unknown): BoardLayout {
  if (!Array.isArray(raw)) return [];
  const rows: BoardLayout = [];
  for (const r of raw) {
    const cols: BoardCol[] = [];
    for (const c of (r as { cols?: unknown })?.cols instanceof Array ? (r as { cols: unknown[] }).cols : []) {
      const boxes: BoardBox[] = [];
      for (const x of (c as { boxes?: unknown })?.boxes instanceof Array ? (c as { boxes: unknown[] }).boxes : []) {
        const name = typeof (x as BoardBox)?.name === "string" ? (x as BoardBox).name : "";
        if (!name) continue;
        const h = (x as BoardBox).h;
        boxes.push(typeof h === "number" && Number.isFinite(h) && h >= MIN_BOX_H ? { name, h: Math.round(h) } : { name });
      }
      const w = (c as BoardCol).w;
      if (boxes.length) cols.push({ w: typeof w === "number" && w > 0 && Number.isFinite(w) ? w : 1, boxes });
    }
    const h = (r as BoardRow)?.h;
    if (cols.length) rows.push(typeof h === "number" && Number.isFinite(h) && h >= MIN_BOX_H ? { cols, h: Math.round(h) } : { cols });
  }
  return rows;
}

/** A deep copy, for a change that must not touch the layout it came from. */
export function copyBoard(b: BoardLayout): BoardLayout {
  return b.map((r) => ({ ...(r.h !== undefined ? { h: r.h } : null), cols: r.cols.map((c) => ({ w: c.w, boxes: c.boxes.map((x) => ({ ...x })) })) }));
}

/** Empty columns and rows leave, so a move or a removal never leaves a hole. */
function tidy(b: BoardLayout): BoardLayout {
  return b
    .map((r) => ({ ...r, cols: r.cols.filter((c) => c.boxes.length > 0) }))
    .filter((r) => r.cols.length > 0);
}

/** A new box at the end, alone on its own row. */
export function appendBox(b: BoardLayout, name: string): BoardLayout {
  return [...copyBoard(b), { cols: [{ w: 1, boxes: [{ name }] }] }];
}

export function removeBox(b: BoardLayout, name: string): BoardLayout {
  const next = copyBoard(b);
  for (const r of next) for (const c of r.cols) c.boxes = c.boxes.filter((x) => x.name !== name);
  return tidy(next);
}

export function renameBox(b: BoardLayout, from: string, to: string): BoardLayout {
  const next = copyBoard(b);
  for (const r of next) for (const c of r.cols) for (const x of c.boxes) if (x.name === from) x.name = to;
  return next;
}

/** Sets a box's own height, or with none lets it take its content's. */
export function setBoxHeight(b: BoardLayout, name: string, h: number | undefined): BoardLayout {
  const next = copyBoard(b);
  for (const r of next) for (const c of r.cols) for (const x of c.boxes) {
    if (x.name !== name) continue;
    if (h === undefined) delete x.h;
    else x.h = Math.max(MIN_BOX_H, Math.round(h));
  }
  return next;
}

/** Sets a row's height, or with none lets its tallest column decide. */
export function setRowHeight(b: BoardLayout, row: number, h: number | undefined): BoardLayout {
  const next = copyBoard(b);
  const r = next[row];
  if (!r) return next;
  if (h === undefined) delete r.h;
  else r.h = Math.max(MIN_BOX_H, Math.round(h));
  return next;
}

/** A row's column widths, as weights in column order. */
export function setColWidths(b: BoardLayout, row: number, weights: readonly number[]): BoardLayout {
  const next = copyBoard(b);
  const r = next[row];
  if (!r || weights.length !== r.cols.length) return next;
  r.cols.forEach((c, i) => { c.w = Math.max(0.05, weights[i]); });
  return next;
}

/** Where a box sits: its row, column and place in the stack. */
export function locate(b: BoardLayout, name: string): { row: number; col: number; at: number } | null {
  for (let row = 0; row < b.length; row++) {
    for (let col = 0; col < b[row].cols.length; col++) {
      const at = b[row].cols[col].boxes.findIndex((x) => x.name === name);
      if (at >= 0) return { row, col, at };
    }
  }
  return null;
}

/** The box taken from where it was and put where `to` says. Indexes in `to` read the layout before the move. A new
 *  column keeps the box's own width when the box had a column to itself in that same row; otherwise it takes the
 *  average width of the row it joins, so the others keep their proportions. */
export function moveBox(b: BoardLayout, name: string, to: BoardDrop): BoardLayout {
  const from = locate(b, name);
  if (!from) return copyBoard(b);
  const next = copyBoard(b);
  const box = next[from.row].cols[from.col].boxes[from.at];
  const ownW = next[from.row].cols[from.col].boxes.length === 1 ? next[from.row].cols[from.col].w : null;
  // Mark the old place, insert, then drop the mark, so every index in `to` keeps meaning the layout before the move.
  const gone = { name: "\u0000" };
  next[from.row].cols[from.col].boxes[from.at] = gone;
  if (to.kind === "row") {
    next.splice(Math.max(0, Math.min(to.at, next.length)), 0, { cols: [{ w: 1, boxes: [box] }] });
  } else if (to.kind === "col") {
    const r = next[to.row];
    if (!r) return copyBoard(b);
    const w = to.row === from.row && ownW !== null ? ownW : r.cols.reduce((s, c) => s + c.w, 0) / r.cols.length;
    r.cols.splice(Math.max(0, Math.min(to.at, r.cols.length)), 0, { w, boxes: [box] });
  } else {
    const c = next[to.row]?.cols[to.col];
    if (!c) return copyBoard(b);
    c.boxes.splice(Math.max(0, Math.min(to.at, c.boxes.length)), 0, box);
  }
  for (const r of next) for (const c of r.cols) c.boxes = c.boxes.filter((x) => x !== gone);
  return tidy(next);
}
