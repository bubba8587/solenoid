// [[C100]] chartIsAValue; tree/specs/computation/chart-figures.md § What a figure shows at its size. The one rule for how much a
// figure draws: a card's keeps its plot, and a wide one (Expand, a big Display or Dashboard box) shows everything.
import { createContext } from "react";

/** From this width a figure is one to read, not glance at. */
const WIDE = 480;
/** Names drawn beside points, past which a card's plot is all text. */
const CARD_NAMES = 20;

export const isWide = (width: number): boolean => width >= WIDE;

/** True in the chart popup, which has nowhere bigger to open: a figure shows everything in place there, on a phone too. */
export const FullFigure = createContext(false);

/** The strip a figure with no headroom keeps clear above itself while its Expand button wears a count. */
export const COUNT_STRIP_H = 17;

/** Where a figure says how many things it left out, when it sits beside an Expand button (`ExpandableFigure`); null where
 *  it draws its own button for them. */
export const LeftOutSlot = createContext<((n: number) => void) | null>(null);

/** The legend rows a figure gives up at `rowH` a row: a quarter of its height on a card, half when it is wide. */
export const legendMaxRows = (width: number, height: number, rowH: number): number =>
  Math.max(1, Math.floor(height / (isWide(width) ? 2 : 4) / rowH));

/** Whether each point's name is drawn beside it; its hover card has the name either way. */
export const drawsNames = (count: number, width: number): boolean => isWide(width) || count <= CARD_NAMES;

/** The `fontsize` a figure draws at: as asked, up to a 25th of its width, so a size picked for a Dashboard doesn't
 *  crowd the plot out of its card. The default 10 always holds. */
export const roomyFontsize = (fontsize: number | undefined, width: number): number | undefined =>
  fontsize === undefined ? undefined : Math.min(fontsize, Math.max(10, width / 25));

/** What a legend entry takes: its name's `width` and `pad` for its swatch, `gap` between entries. */
export interface EntrySize { width: (name: string) => number; pad: number; gap: number }

export const moreText = (n: number): string => `+${n} more`;

/** A wrapped legend at `width` in at most `maxRows`: its rows, and how many entries they hold, with room after them for
 *  the button that counts the rest. Counted before drawing, so the plot can give up the height without jumping. */
export function legendFit(names: readonly string[], width: number, size: EntrySize, maxRows = Infinity): { rows: number; shown: number } {
  const wrap = (count: number): number => {
    let rows = 1, x = 0;
    const put = (text: string, extra = 0) => {
      const w = size.width(text) + size.pad + extra;
      if (x > 0 && x + size.gap + w > width) { rows++; x = w; } else x += (x > 0 ? size.gap : 0) + w;
    };
    for (let i = 0; i < count; i++) put(names[i]);
    // The button's border and padding, past a plain entry's.
    if (count < names.length) put(moreText(names.length - count), 6);
    return rows;
  };
  let shown = names.length;
  if (wrap(shown) > maxRows) {
    let lo = 0;
    while (lo < shown) { const mid = (lo + shown + 1) >> 1; if (mid < names.length && wrap(mid) <= maxRows) lo = mid; else shown = mid - 1; }
  }
  return { rows: wrap(shown), shown };
}
