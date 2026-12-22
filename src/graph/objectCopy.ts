// [[canvas-interactions#Copy an object]], [[C28]] literalsIffEditable
// The object a card shows, copied free of that card: the Input card of its kind on the canvas clipboard, holding the
// same values, and their text on the system's.
import { frameRowCount, frameSourceToText, isCubeValue, isFrameValue, cubeRowCount, type FrameColType } from "./frame";
import { readFrame, type FrameRef } from "./frameBackend";
import { fullList, frameRows, listLength, tableWidth } from "./listPreview";
import { elemFamilyOfCells, is2D, isArrayValue, popOutKindFor, type ElemFamily, type PopOutKind } from "./valuePopup";
import { dateSerialOf, datesAsSerials } from "./dateValue";
import { DEFAULT_DATE_FORMAT, formatDateSerial } from "./nodes/dateSerial";
import { isUnitCell, matrixUnitOf, type ColumnUnit } from "./unitValue";
import { cellUnitAnnotation, matrixCellsFromList } from "./unitColumn";
import { isSolError } from "./errorValue";
import { clipboardCell, listCopyText, listLiteralText } from "./listLiterals";
import { neutralizeFormulaCell } from "./csvSafety";
import { cubeSourceToText, type CubePath, type CubeRecord } from "./literalEditors";
import { tableKey, type NestedTables } from "./cubeTypes";
import { CubeInputNode, FormatControllerNode, FrameInputNode, ListInputNode, TableInputNode } from "./nodeClasses";
import { rawCellsToText, tableRawCells } from "./nodes/matrix";
import type { GraphNode } from "./graphModel";
import { copyCards } from "./copyPaste";
import { copyText } from "./clipboard";
import { shownObjectAt, type ShownObject } from "./shownObject";
import { pushNotice } from "./noticeStore";

/** The object a right-click landed on, its cells drawn beside it included. */
export function objectAt(target: EventTarget | null): { kind: PopOutKind; copy: () => Promise<void> } | null {
  const shown = shownObjectAt(target);
  const kind = shown ? popOutKindFor(shown.value) : null;
  return shown && kind ? { kind, copy: () => copyObject(shown) } : null;
}

/** Why an object can't be copied, for the notice. */
class CantHold extends Error {}

const cellText = (type: FrameColType | undefined, v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (isSolError(v)) return v.code;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v === Infinity || v === -Infinity) throw new CantHold("An Input card can't hold an infinite number.");
  // A day as the grids write it; an instant within one as its serial, which a date reads back exactly.
  return type === "date" && Number.isInteger(v) ? formatDateSerial(v as number, DEFAULT_DATE_FORMAT) : String(v);
};

function unitId(u: ColumnUnit | undefined): string | undefined {
  if (!u) return undefined;
  const { unit } = cellUnitAnnotation(u.display);
  if (!unit || unit === "none" || unit === "custom") throw new CantHold("An Input card can't hold its unit.");
  return unit;
}

function arrayParts(value: unknown[], elem: ElemFamily | undefined): { type: FrameColType; cells: unknown[]; unit?: string } {
  const { value: plain, dated } = datesAsSerials(value.flat());
  const found = elemFamilyOfCells(plain as never) ?? (plain.every((c) => c == null || isSolError(c)) ? elem ?? "number" : undefined);
  if (!found || found === "complex") throw new CantHold(found ? "No Input card holds complex numbers." : "Its cells mix types, and an Input card holds one.");
  const { mags, unit } = matrixCellsFromList(plain);
  if (!unit && plain.some(isUnitCell)) throw new CantHold("Its cells mix units, and an Input card holds one.");
  return { type: dated || (elem === "date" && found === "number") ? "date" : found, cells: mags, unit: unitId(unit) };
}

const tsv = (rows: string[][]): string => rows.map((r) => r.map((c) => clipboardCell(neutralizeFormulaCell(c))).join("\t")).join("\n");

/** The object on an Input card of its own, and as text. */
export function freed(v: unknown, elem?: ElemFamily): { cards: GraphNode[]; text: string; note?: string } {
  if (isFrameValue(v)) {
    const rows = Array.from({ length: frameRowCount(v) }, (_, i) => i);
    const source = v.columns.map((c) => ({ name: c.name, type: c.type, cells: rows.map((i) => cellText(c.type, c.values[i])), unit: unitId(c.unit) }));
    return { cards: [new FrameInputNode({ frameText: frameSourceToText(source) })], text: tsv([source.map((c) => c.name), ...rows.map((i) => source.map((c) => c.cells[i]))]) };
  }
  if (isCubeValue(v)) {
    const { rows, nested } = cubeRecords(v.columns, cubeRowCount(v));
    const cubeText = cubeSourceToText({ columns: v.columns.map((c) => ({ name: c.name, ...(c.type ? { type: c.type } : {}) })), rows, nested });
    return { cards: [new CubeInputNode({ cubeText })], text: cubeText };
  }
  const width = is2D(v as never) ? (v as unknown[][]).reduce((m, r) => Math.max(m, r.length), 0) : 0;
  const value = width ? (v as unknown[][]).map((r) => Array.from({ length: width }, (_, j) => r[j] ?? null)) : (v as unknown[]);
  const { type, cells, unit: cellUnit } = arrayParts(value, elem);
  const unit = cellUnit ?? unitId(matrixUnitOf(v));
  const texts = cells.map((c) => cellText(type, c));
  if (width) {
    const grid = value.map((_, i) => texts.slice(i * width, (i + 1) * width));
    const tableText = rawCellsToText(grid);
    const note = (tableRawCells(tableText)[0]?.length ?? 0) < width ? "Copied without the blank columns at its end." : undefined;
    return { cards: [new TableInputNode({ tableText, dataType: type, unit })], text: tsv(grid), note };
  }
  const list = new ListInputNode({ dataType: type });
  list.stringLiterals.v0 = type === "string" ? listLiteralText(texts) : texts.join(", ");
  // A list's unit is a Format Controller's to give.
  const fc = unit ? [new FormatControllerNode({ hostNodeId: list.id, socketKey: "list", side: "output", unit })] : [];
  return { cards: [list, ...fc], text: listCopyText(texts), note: texts[texts.length - 1]?.trim() === "" ? "Copied without the blanks at its end." : undefined };
}

/** A Cube's columns as the records Cube Input keeps, and what it declares of the tables nested in them. */
function cubeRecords(top: ReadonlyArray<{ name: string; type?: FrameColType; cells: readonly unknown[] }>, count: number): { rows: CubeRecord[]; nested: NestedTables } {
  const nested: Record<string, NestedTables[string]> = {};
  const json = (v: unknown, type: FrameColType | undefined, at: CubePath): unknown => {
    if (v === null || v === undefined || typeof v === "boolean" || typeof v === "string") return v ?? null;
    if (Array.isArray(v)) return v.map((x, i) => json(x, type, [...at, i]));
    if (isUnitCell(v)) throw new CantHold("Cube Input can't hold its units.");
    if (!isFrameValue(v) && !isCubeValue(v)) return typeof v === "number" && Number.isFinite(v) && type !== "date" ? v : cellText(type, dateSerialOf(v));
    const columns = isFrameValue(v) ? v.columns.map((c) => ({ name: c.name, type: c.type, cells: c.values })) : v.columns;
    if (isFrameValue(v)) v.columns.forEach((c) => { if (c.unit) throw new CantHold("Cube Input can't hold its units."); });
    nested[tableKey(at)] = { ...(isFrameValue(v) ? { frame: true as const } : {}), types: Object.fromEntries(columns.flatMap((c) => (c.type ? [[c.name, c.type]] : []))) };
    return records(columns, isFrameValue(v) ? frameRowCount(v) : cubeRowCount(v), at);
  };
  const records = (columns: typeof top, n: number, at: CubePath): CubeRecord[] =>
    Array.from({ length: n }, (_, r) => Object.fromEntries(columns.map((c) => [c.name, json(c.cells[r], c.type, [...at, r, c.name])])));
  return { rows: records(top, count, []), nested };
}

const holdsError = (v: unknown): boolean =>
  isSolError(v) || (Array.isArray(v) ? v.some(holdsError)
    : isFrameValue(v) ? v.columns.some((c) => holdsError(c.values))
    : isCubeValue(v) && v.columns.some((c) => holdsError(c.cells)));

/** A copy is saved in its document whole, so past this an object stays on its cable. */
const MAX_CELLS = 200_000;

async function copyObject({ value, elem }: ShownObject): Promise<void> {
  try {
    const cells = isFrameValue(value) ? (value.__totalRows ?? frameRows(value)) * value.columns.length
      : isCubeValue(value) ? cubeRowCount(value) * value.columns.length
      : isArrayValue(value) ? listLength(value) * (is2D(value) ? tableWidth(value) : 1) : 0;
    if (cells > MAX_CELLS) throw new CantHold(`It has ${cells.toLocaleString("en-US")} cells, and a copy takes up to ${MAX_CELLS.toLocaleString("en-US")}.`);
    let whole = fullList(value);
    if (isFrameValue(whole)) {
      if (whole.__approx) throw new CantHold("It's a sketch of a larger frame.");
      if (whole.__totalRows != null && whole.__ref) whole = await readFrame(whole.__ref as FrameRef);
      if (!isFrameValue(whole)) throw new CantHold(isSolError(whole) ? `Its rows read as ${whole.code}.` : "Its rows didn't read.");
    }
    const { cards, text, note } = freed(whole, elem);
    copyCards(cards);
    await copyText(text);
    if (note) pushNotice(note);
    if (holdsError(whole)) pushNotice("The errors in it copied as plain text or NaN, not as errors.", "warn");
  } catch (e) {
    if (!(e instanceof CantHold)) throw e;
    pushNotice(`Not copied. ${e.message}`, "warn");
  }
}
