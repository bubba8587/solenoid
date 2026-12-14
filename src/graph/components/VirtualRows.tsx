// [[B19]] spreadsheetHabits, [[engineering#Performance]]
// A <tbody>'s rows windowed to the scroll view by TanStack Virtual: spacer rows stand in for the rest.
import { useEffect, useLayoutEffect, useReducer, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useVirtualizer, defaultRangeExtractor, type Virtualizer } from "@tanstack/react-virtual";

const ROW_ESTIMATE_PX = 28;

/** The grid's body rows inside the scroll window, with spacer rows standing in for the rest; `pinned` always draws. */
export function VirtualRows({ count, scrollRef, virtualRef, colSpan, pinned, row }: {
  count: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  virtualRef: { current: Virtualizer<HTMLDivElement, HTMLTableRowElement> | null };
  colSpan: number;
  pinned: number;
  row: (vi: number, measure: (el: HTMLTableRowElement | null) => void) => ReactNode;
}) {
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE_PX,
    overscan: 12,
    rangeExtractor: (range) => {
      const out = defaultRangeExtractor(range);
      return pinned >= 0 && pinned < count && !out.includes(pinned) ? [...out, pinned].sort((a, b) => a - b) : out;
    },
  });
  virtualRef.current = virtualizer;
  // The parent's scroll box gets its ref after this child's layout effects, so the first pass finds none: one re-render picks it up.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { if (virtualizer.scrollElement !== scrollRef.current) rerender(); });
  const items = virtualizer.getVirtualItems();
  const spacer = (h: number, key: string) => (h > 0 ? <tr key={key} aria-hidden="true" className="virtual-rows__gap"><td colSpan={colSpan} style={{ height: h, padding: 0, border: 0 }} /></tr> : null);
  const out: ReactNode[] = [];
  let cursor = 0;
  for (const item of items) {
    out.push(spacer(item.start - cursor, `gap-${item.index}`));
    out.push(row(item.index, virtualizer.measureElement));
    cursor = item.end;
  }
  out.push(spacer(virtualizer.getTotalSize() - cursor, "gap-end"));
  return <>{out}</>;
}

/** A windowed table's column widths, read once from its first layout (the header and the first rows drawn) and then
 *  held: drawn rows come and go as it scrolls, and a table sized by its content would change width with them. Read
 *  again only when `key` (what the columns are) changes; a null key holds nothing (a table that isn't windowed). Null
 *  until read: the table lays out on its own once. */
export function useHeldColumnWidths(tableRef: RefObject<HTMLTableElement | null>, key: string | null): number[] | null {
  const [held, setHeld] = useState<{ key: string; widths: number[] } | null>(null);
  useLayoutEffect(() => {
    if (key === null || held?.key === key) return;
    const head = tableRef.current?.querySelector("thead tr");
    if (!head) return;
    // The first pass has no scroll box yet and draws only a spacer: widths read then would be the header's alone.
    const body = tableRef.current?.querySelector("tbody");
    if (body?.querySelector(".virtual-rows__gap") && !body.querySelector("tr:not(.virtual-rows__gap)")) return;
    setHeld({ key, widths: Array.from(head.children, (th) => th.getBoundingClientRect().width) });
  });
  return held?.key === key ? held.widths : null;
}

/** The `<colgroup>` that holds `widths`, and the table style that keeps them: fixed layout, the widths' own total, or at
 *  least its box's width where the table `fills` its box (a Dashboard's; a popup's keeps its columns as read, since
 *  fixed layout would share the spare width out to every column, the row numbers' included). */
export function heldColumns(widths: number[] | null, fills = false): { colgroup: ReactNode; style: CSSProperties } {
  if (!widths) return { colgroup: null, style: {} };
  const total = widths.reduce((a, b) => a + b, 0);
  return {
    colgroup: <colgroup>{widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>,
    // Floored: the widths were read off a table that filled its box, and a total rounded up past it scrolls sideways.
    style: { tableLayout: "fixed", width: fills ? `max(100%, ${Math.floor(total)}px)` : total },
  };
}
