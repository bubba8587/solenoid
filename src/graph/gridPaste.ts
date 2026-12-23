// [[C58]] tableInputRawText, [[table-popup#Pasting a block]]
// A block of cells copied from a spreadsheet, laid into a table editor from the cell it is pasted in.
import { coerceFrameCell, type FrameColType } from "./frame";
import { clipboardCells, oneLine } from "./listLiterals";
import { isSolError } from "./errorValue";
import { APP_LOCALE } from "./locale";

export interface PasteTarget {
  /** Source rows in the order shown, and where the focused cell's row stands in it. */
  order: readonly number[];
  at: number;
  rowCount: number;
  col: number;
  cols: number;
  /** A column's own name, or "" when it has none. */
  nameOf: (c: number) => string;
  isFormula: (c: number) => boolean;
  /** Why the cell can't be overwritten, or null. */
  held?: (r: number, c: number) => string | null;
  /** The filter hides some rows, so a row added past the last match could land out of sight. */
  filtering?: boolean;
  fixedRows?: boolean;
  fixedCols?: boolean;
}

export interface PastePlan {
  /** The block, a row per target row. A short row leaves the cells past its end alone. */
  cells: string[][];
  /** The source row each block row lands on; `rowCount` and up are new. */
  rows: number[];
  added: number;
  /** The block opened with the columns' own names, which were left out. */
  heading: boolean;
}

/** The pasted text as a block, or null for a single cell, which pastes as ordinary text. */
export function pastedBlock(text: string): string[][] | null {
  const cells = clipboardCells(text);
  if (cells.length === 1 && cells[0].length === 1 && !cells[0][0].includes("\n")) return null;
  return cells.map((row) => row.map(oneLine));
}

const count = (n: number, noun: string) => `${n.toLocaleString(APP_LOCALE)} ${noun}${n === 1 ? "" : "s"}`;
const isBlankRow = (row: readonly string[]) => row.every((s) => s === "");
const widthOf = (block: readonly (readonly string[])[]) => block.reduce((m, r) => Math.max(m, r.length), 0);

/** Where the block goes, or the reason it can't. Nothing is ever dropped or pushed onto another column. */
export function planPaste(block: string[][], t: PasteTarget): PastePlan | { refused: string } {
  const first = block[0];
  const heading = block.length > 1 && first.every((s, j) => s !== "" && s.toLowerCase() === t.nameOf(t.col + j).trim().toLowerCase());
  let cells = heading ? block.slice(1) : block;

  // A selection dragged past the data copies blank rows and columns: they never make the table bigger.
  const colsLeft = t.cols - t.col, rowsLeft = t.order.length - t.at;
  if (widthOf(cells) > colsLeft && cells.every((r) => isBlankRow(r.slice(colsLeft)))) cells = cells.map((r) => r.slice(0, colsLeft));
  let end = cells.length;
  while (end > rowsLeft && isBlankRow(cells[end - 1])) end--;
  cells = cells.slice(0, end);

  const width = widthOf(cells);
  if (width > colsLeft) {
    const fix = width <= t.cols ? " Start further left." : t.fixedCols ? "" : ` Add ${count(width - t.cols, "column")} first.`;
    return { refused: `You're pasting ${count(width, "column")} and only ${colsLeft} fit${colsLeft === 1 ? "s" : ""} from here.${fix}` };
  }
  for (let c = t.col; c < t.col + width; c++) {
    if (!t.isFormula(c)) continue;
    const name = t.nameOf(c).trim();
    return { refused: `${name ? `"${name}"` : `Column ${c + 1}`} is a formula column, so you can't paste over it.` };
  }
  const added = Math.max(0, cells.length - rowsLeft);
  if (added > 0 && (t.fixedRows || t.filtering)) {
    const from = `You're pasting ${count(cells.length, "row")} and only ${rowsLeft} `;
    return { refused: t.fixedRows ? `${from}fit${rowsLeft === 1 ? "s" : ""} from here.` : `${from}${rowsLeft === 1 ? "is" : "are"} showing from here. Clear the filter first.` };
  }
  const rows = cells.map((_, i) => (i < rowsLeft ? t.order[t.at + i] : t.rowCount + i - rowsLeft));
  if (t.held) {
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] >= t.rowCount) break;
      for (let j = 0; j < cells[i].length; j++) {
        const why = t.held(rows[i], t.col + j);
        if (why) return { refused: why };
      }
    }
  }
  return { cells, rows, added, heading };
}

/** The grid with the block in place, its rows padded to `cols`. */
export function pasteIntoGrid(grid: readonly (readonly string[])[], plan: PastePlan, col: number, cols: number): string[][] {
  const out = [...grid, ...Array.from({ length: plan.added }, () => [] as string[])] as string[][];
  plan.rows.forEach((r, i) => {
    const row = Array.from({ length: Math.max(cols, out[r].length) }, (_, c) => out[r][c] ?? "");
    plan.cells[i].forEach((s, j) => { row[col + j] = s; });
    out[r] = row;
  });
  return out;
}

const READ_AS: Record<FrameColType, string> = { number: "numbers", date: "dates", logical: "TRUE or FALSE", string: "text" };

const unread = (v: ReturnType<typeof coerceFrameCell>) => isSolError(v) || (typeof v === "number" && Number.isNaN(v));

/** What landed, in a line: the rows, and any cells their column can't read. */
export function pasteSummary(plan: PastePlan, col: number, opts: {
  typeOf: (c: number) => FrameColType | undefined;
  labelOf: (c: number) => string;
  /** The order the card reads numeric dates by, "" while it has yet to be picked there; absent where a card has no such setting. */
  dateOrder?: string;
  noun?: string;
}): string {
  const noun = opts.noun ?? "row";
  const parts = [`Pasted ${count(plan.cells.length, noun)}${plan.added ? `, ${plan.added.toLocaleString(APP_LOCALE)} of them new` : ""}.`];
  if (plan.heading) parts.push("The heading row was left out.");
  const width = widthOf(plan.cells);
  // The card's own date order would read some of them; others only want for the rest of their year (3/15/27).
  let orderReads = false, shortYear = false;
  for (let j = 0; j < width; j++) {
    const type = opts.typeOf(col + j);
    if (!type || type === "string") continue;
    let bad = 0, ambiguous = 0;
    for (const row of plan.cells) {
      const text = row[j] ?? "";
      const v = coerceFrameCell(type, text, opts.dateOrder);
      if (!unread(v)) continue;
      if (isSolError(v) && v.code === "#AMBIGUOUS!") ambiguous++;
      else bad++;
      if (type !== "date") continue;
      orderReads ||= opts.dateOrder === "" && ["MDY", "DMY"].some((order) => !unread(coerceFrameCell(type, text, order)));
      shortYear ||= ["MDY", "DMY"].some((order) => !unread(coerceFrameCell(type, text, order, true)) && unread(coerceFrameCell(type, text, order)));
    }
    if (ambiguous) parts.push(`${count(ambiguous, "date")} in "${opts.labelOf(col + j)}" ${ambiguous === 1 ? "is" : "are"} #AMBIGUOUS!, either month first or day first.`);
    if (bad) parts.push(`${count(bad, "cell")} in "${opts.labelOf(col + j)}" can't be read as ${READ_AS[type]}.`);
  }
  if (shortYear) parts.push("A date's year needs four digits.");
  if (orderReads) parts.push('To set which comes first, save, then pick "MDY" or "DMY" under "Advanced" on the card.');
  return parts.join(" ");
}
