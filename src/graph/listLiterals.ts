// [[C58]] tableInputRawText, [[C24]] arraySemantics
// The typed list literals: a list input's text as a card stores it, and how its items read. Arrival coercion itself
// is the graph core's input boundary (`crates/solenoid-graph/src/boundary.rs`, [[compute-pass#Arrival coercion]]).
import type { SocketDataType } from "./sockets";
import { solDate } from "./dateValue";
import { coerceFrameCell, type FrameColType } from "./frame";
import { parseCsvLine } from "./csv";
import { csvField } from "./csvSafety";

/** A list literal's items as typed: split like CSV, trimmed, blanks dropped. */
export function listLiteralItems(csv: string): string[] {
  return parseCsvLine(csv).map((s) => s.trim()).filter((s) => s !== "");
}

/** The literal `listLiteralItems` reads back as `items`: an item holding a comma or quote is quoted (`csvField`), and items join on a bare comma, since a quote after a space doesn't open a quoted field. */
export function listLiteralText(items: readonly string[]): string {
  return items.map((s) => csvField(s, false)).join(",");
}

const QUOTED = /"([^"]*(?:""[^"]*)*)"(?=[\t\n]|$)/y, PLAIN = /[^\t\n]*/y;

/** Cells copied from a spreadsheet: a line per row, a tab between cells. A cell holding a tab, line break or quote comes quoted; a comma splits nothing. */
export function clipboardCells(text: string): string[][] {
  const t = text.replace(/\r\n?/g, "\n");
  const rows: string[][] = [[]];
  let i = 0;
  while (i <= t.length) {
    // A quote opens a cell only when its closing quote ends one; else it is the cell's own text.
    QUOTED.lastIndex = PLAIN.lastIndex = i;
    const quoted = t[i] === '"' ? QUOTED.exec(t) : null;
    const plain = quoted ? null : PLAIN.exec(t)![0];
    rows[rows.length - 1].push(quoted ? quoted[1].replace(/""/g, '"') : plain!);
    i += quoted ? quoted[0].length : plain!.length;
    if (t[i] === "\n") { if (i + 1 >= t.length) break; rows.push([]); }
    i++;
  }
  return rows;
}

/** A cell as spreadsheets put it on the clipboard: quoted when it holds a tab or line break, or opens with a quote. */
export const clipboardCell = (s: string): string => (/^"|[\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** A list as copied: a line per item, the one form a comma inside an item can't split, whether it lands in a list field, a grid or a spreadsheet. */
export function listCopyText(items: readonly string[]): string {
  return items.map(clipboardCell).join("\n");
}

export const oneLine = (s: string) => s.trim().replace(/\s*[\r\n]+\s*/g, " ");

/** A list literal as its field shows it, a line per item. A blank between items keeps its line; trailing ones go, as the card reads them (`list_row_items`). */
export function listLiteralLines(csv: string): string {
  return parseCsvLine(csv).map(oneLine).join("\n").replace(/\n+$/, "");
}

/** The literal whose items are the text's lines, commas and all. */
export function linesToListLiteral(text: string): string {
  return listLiteralText(text.split("\n").map(oneLine)).replace(/,+$/, "");
}

/** Copied cells as a line per item; null when the text is already plain lines. */
export function clipboardLines(pasted: string): string | null {
  return /[\t"]/.test(pasted) ? clipboardCells(pasted).flat().map(oneLine).join("\n") : null;
}

/** A list field's text with cells copied from a grid put in over `[start, end)`: a cell is an item, whatever commas it
 *  holds. Null for a single line with no tab, which pastes as typed. */
export function pasteIntoListLiteral(draft: string, start: number, end: number, pasted: string): string | null {
  if (!/[\t\r\n]/.test(pasted.replace(/\r?\n$/, ""))) return null;
  const items = clipboardCells(pasted).flat().map(oneLine);
  const before = draft.slice(0, start).trim().replace(/,$/, ""), after = draft.slice(end).trim().replace(/^,/, "");
  return [before, listLiteralText(items), after].filter((s) => s !== "").join(",");
}

const LITERAL_READ: Partial<Record<SocketDataType, FrameColType>> = { numlist: "number", list: "number", datelist: "date", logicallist: "logical" };

/** Each typed item reads as a Frame cell of the list's type ([[C58]] tableInputRawText). */
export function parseListLiteral(csv: string, dt: SocketDataType): unknown[] {
  const parts = listLiteralItems(csv);
  const type = LITERAL_READ[dt];
  if (!type) return parts;
  const cells = parts.map((p) => coerceFrameCell(type, p));
  // A date list's items are dates ([[D114]] dateIsAKind).
  return type === "date" ? cells.map((c) => (typeof c === "number" && Number.isFinite(c) ? solDate(c) : c)) : cells;
}
