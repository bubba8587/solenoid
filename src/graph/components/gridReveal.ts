// [[B19]] spreadsheetHabits, [[table-popup#The grid]]: the cell being typed in is never behind the header, the row numbers or
// the totals. They are pinned over the rows, so to the browser a cell under them is already in view.
const pinned = (el: Element | null | undefined): DOMRect | null => (el && getComputedStyle(el).position === "sticky" ? el.getBoundingClientRect() : null);

/** Scrolls `scroller` just far enough that `cell` stands clear of what is pinned over the rows. */
export function revealCell(scroller: HTMLElement, cell: Element): void {
  const at = (cell.closest("td") ?? cell).getBoundingClientRect(), box = scroller.getBoundingClientRect();
  const left = box.left + scroller.clientLeft, top = box.top + scroller.clientTop;
  // On screen a zoomed popup's pixels are not its own.
  const zoom = scroller.offsetWidth ? box.width / scroller.offsetWidth : 1;
  const head = pinned(scroller.querySelector("thead th")), foot = pinned(scroller.querySelector("tfoot td"));
  const rowHead = pinned(cell.closest("tr")?.querySelector("th"));
  const room = {
    top: top + (head?.height ?? 0), bottom: top + scroller.clientHeight * zoom - (foot?.height ?? 0),
    left: left + (rowHead?.width ?? 0), right: left + scroller.clientWidth * zoom,
  };
  const by = (lo: number, hi: number, from: number, to: number) => (lo < from ? lo - from : hi > to ? Math.min(hi - to, lo - from) : 0) / zoom;
  scroller.scrollTop += by(at.top, at.bottom, room.top, room.bottom);
  scroller.scrollLeft += by(at.left, at.right, room.left, room.right);
}

/** A grid's `onFocusCapture`: a cell reached by key is shown whole. One pressed stays under the pointer. */
export function revealFocused(e: { currentTarget: HTMLElement; target: EventTarget }): void {
  if (e.target instanceof Element && e.target.closest("tbody") && !e.currentTarget.matches(":active")) revealCell(e.currentTarget, e.target);
}
