// [[C100]] chartIsAValue; tree/specs/computation/distribution-pack.md § Location Board: the grid's geometry at any size.

import { textWidth, widestText } from "./textWidth";
import { SUPPLY_STATUSES } from "./supplyStatus";

export interface BoardLayout {
  fs: number;
  nameW: number; dateW: number; totalW: number;
  headerH: number; legendH: number; legendRows: number[][];
  x0: number; cellW: number; rowH: number;
  /** How many locations fit; the rest are counted in a line under the grid. */
  rows: number;
  /** The item names run at a slant, since they're wider than their columns. */
  slant: boolean;
  /** Too many items for a cell each: a bar per location, split by status. */
  bars: boolean;
}

/** Widths at font scale 1: the narrowest cell, the widest cell. */
const MIN_CELL = 13;
const MAX_CELL = 60;
const MIN_ROW = 15;
const MAX_ROW = 34;
const LEGEND_ROW = 15;

/** The board's type at scale 1: a name, and a legend entry's, which has a box and gaps beside it. */
export const NAME_PX = 10;
const LOCATION = { weight: 600 };
export const entryWidth = (name: string, fs: number): number => textWidth(name, NAME_PX * 0.95 * fs) + 24 * fs;

export function boardLayout(a: {
  locations: readonly string[]; items: readonly string[]; years: boolean; legend: readonly string[];
  W: number; H: number; fscale: number;
}): BoardLayout {
  const { W, H } = a;
  // A big box (a Dashboard tile, the popup) grows the type with it.
  const fs = a.fscale * Math.max(1, Math.min(1.35, W / 640, H / 380));
  const nameW = Math.min(widestText(a.locations, NAME_PX * fs, LOCATION) + 6, W * 0.3);
  const dateW = (a.years ? 62 : 38) * fs;
  const totalW = 34 * fs;
  const x0 = nameW + dateW;
  const room = Math.max(1, W - x0 - totalW);
  const n = Math.max(1, a.items.length);
  const cellW = Math.min(room / n, MAX_CELL * fs);
  const bars = cellW < MIN_CELL * fs;
  const label = widestText(a.items, NAME_PX * fs);
  const slant = !bars && label > cellW - 4;
  // Bars have no item names, but the corner still holds the expand button.
  const headerH = !bars && slant ? Math.min(label * 0.71, H * 0.28) + 10 * fs : 16 * fs;

  const legendRows: number[][] = [[]];
  let x = 0;
  a.legend.forEach((name, i) => {
    const w = entryWidth(name, fs);
    if (x + w > W && legendRows[legendRows.length - 1]!.length) { legendRows.push([]); x = 0; }
    legendRows[legendRows.length - 1]!.push(i);
    x += w;
  });
  const legendH = legendRows.length * LEGEND_ROW * fs + 6;
  const tall = Math.max(1, H - headerH - legendH);
  const count = Math.max(1, a.locations.length);
  let rows = count, rowH = Math.min(MAX_ROW * fs, tall / count);
  if (rowH < MIN_ROW * fs) {
    // One row's room goes to the line that counts the rest.
    rows = Math.max(1, Math.floor(tall / (MIN_ROW * fs)) - 1);
    rowH = Math.min(MAX_ROW * fs, tall / (rows + 1));
  }
  return { fs, nameW, dateW, totalW, headerH, legendH, legendRows, x0, cellW: bars ? room : cellW, rowH, rows: Math.min(rows, count), slant, bars };
}

/** The height at which a board shows every location, for the popup, which scrolls. */
export function boardFullHeight(p: { locations: readonly string[]; items: readonly string[] }, W: number, fscale = 1): number {
  const tall = boardLayout({ ...p, years: true, legend: SUPPLY_STATUSES, W, H: 100_000, fscale });
  const label = widestText(p.items, NAME_PX * tall.fs);
  const header = tall.slant ? label * 0.71 + 10 * tall.fs : tall.headerH;
  return Math.ceil(header + tall.legendH + p.locations.length * MIN_ROW * 1.2 * tall.fs);
}

/** The height a card's board needs to show every location, up to a tall card's. */
export function boardCardHeight(locations: number, items: readonly string[], W: number): number {
  const label = widestText(items, NAME_PX);
  const header = label > W * 0.5 / Math.max(1, items.length) ? Math.min(label * 0.71, 110) + 10 : 16;
  return Math.round(Math.max(110, Math.min(460, header + locations * 24 + LEGEND_ROW * 2 + 6)));
}
