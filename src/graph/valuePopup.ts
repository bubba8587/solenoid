// [[C24]] arraySemantics
import { tablePopup, type Cell, type TablePopupState } from "./tablePopupStore";
import { cubePopup, type CubeEditBinding } from "./cubePopupStore";
import { frameToGrid, frameRowCount, isFrameValue, isCubeValue, type FrameValue, type CubeValue } from "./frame";
import { collectPreview, readFrame } from "./frameBackend";
import { afterNextPaint } from "./components/PopupSkeleton";
import { matrixUnitOf, isUnitCell } from "./unitValue";
import { isSolError } from "./errorValue";
import { isCx } from "./cxValue";
import { pivotLayoutOf } from "./pivotLayout";
import { describeTilesOf } from "./describeProfile";

export type ElemFamily = "number" | "string" | "date" | "logical" | "complex";

type ArrayValue = Cell[] | Cell[][];

export function isArrayValue(v: unknown): v is ArrayValue {
  return Array.isArray(v) && v.length > 0;
}

export function is2D(v: ArrayValue): v is Cell[][] {
  return Array.isArray(v[0]);
}
function to2D(v: ArrayValue): Cell[][] {
  return is2D(v) ? v : [v];
}
/** A list of one kind shows as that kind; a mixed list has nothing to render as, so it shows its items as they are. */
function cellTypeOf(v: ArrayValue, family?: ElemFamily): "number" | "string" | "date" | "logical" {
  if (family) return family === "complex" ? "string" : family;
  const present = (is2D(v) ? (v as Cell[][]).flat() : v).some((c) => c !== null && c !== undefined && !isSolError(c));
  return present ? "string" : "number";
}

export function elemFamilyOfCells(v: ArrayValue): ElemFamily | undefined {
  let fam: ElemFamily | undefined;
  for (const cell of cellsOf(v)) {
    if (cell === null || cell === undefined || isSolError(cell)) continue;
    const f: ElemFamily | undefined =
      typeof cell === "number" ? "number"
      : typeof cell === "string" ? "string"
      : typeof cell === "boolean" ? "logical"
      : isCx(cell) ? "complex"
      : isUnitCell(cell) ? "number"
      : undefined;
    if (!f) return undefined;
    if (fam && fam !== f) return undefined;
    fam = f;
  }
  return fam;
}

/** The chip tint's modifier: a list of one kind wears that kind's color, a mixed list the neutral "any" gray, and an empty one the default. */
export function elemChipClass(v: ArrayValue, table: boolean, family = elemFamilyOfCells(v)): string {
  if (family) return family === "number" ? "" : ` solenoid-array-chip--elem-${family}${table ? "-table" : ""}`;
  for (const c of cellsOf(v)) {
    if (c !== null && c !== undefined && !isSolError(c)) return " solenoid-array-chip--elem-any";
  }
  return "";
}

function* cellsOf(v: ArrayValue): Iterable<Cell> {
  if (!is2D(v)) { yield* v; return; }
  for (const row of v as Cell[][]) yield* row;
}

export const POP_OUT_KINDS = ["frame", "cube", "table", "list"] as const;
export type PopOutKind = (typeof POP_OUT_KINDS)[number];
export function popOutKindFor(value: unknown): PopOutKind | null {
  if (isFrameValue(value)) return "frame";
  if (isCubeValue(value)) return "cube";
  if (isArrayValue(value)) return is2D(value) ? "table" : "list";
  return null;
}

export function accentFallbackVar(value: unknown): string | undefined {
  switch (popOutKindFor(value)) {
    case "frame": return "--sock-frame";
    case "cube":  return "--sock-cube";
    case "table":
    case "list":  return "--sock-list";
    default:      return undefined;
  }
}

interface PopupStyle {
  label?: string;
  hostId?: string | null;
  accent?: string;
  groupColor?: string;
  groupColorDark?: string;
}

export async function openFramePopup(
  value: FrameValue,
  { label, hostId, accent, groupColor, groupColorDark }: PopupStyle,
  overrides?: Partial<TablePopupState>,
): Promise<void> {
  // First rows only read: nothing that writes the table back (a save would keep only those rows).
  const readOnly = (o: Partial<TablePopupState> | undefined): Partial<TablePopupState> | undefined =>
    o && Object.fromEntries(Object.entries(o).filter(([k]) => !/^on[A-Z]/.test(k) && k !== "editableHeaders"));
  const opened = (f: FrameValue, partialOf?: number): TablePopupState => ({
    title: label || "Frame",
    ...framePopupData(f),
    cellType: "number",
    formatControls: "columns",
    accent,
    groupColor,
    groupColorDark,
    pinNodeId: hostId ?? undefined,
    ...(partialOf !== undefined ? { partialOf } : {}),
    ...(partialOf !== undefined ? readOnly(overrides) : overrides),
  });
  if (value.__totalRows != null && value.__ref) {
    // Opens at once on its skeleton, then on the frame's first rows (the card's preview, read longer), while the whole
    // frame is read; unless something else opened meanwhile.
    const loading = { title: label || "Frame", data: [], loading: true, accent, groupColor, groupColorDark, pinNodeId: hostId ?? undefined };
    tablePopup.open(loading);
    await afterNextPaint();
    if (tablePopup.get() !== loading) return;
    let showing: TablePopupState = loading;
    const first = await collectPreview(value.__ref, POPUP_FIRST_ROWS).catch(() => null);
    if (tablePopup.get() !== loading) return;
    if (isFrameValue(first) && first.__totalRows != null) {
      showing = opened(first, first.__totalRows);
      tablePopup.open(showing);
      await afterNextPaint();
      if (tablePopup.get() !== showing) return;
    }
    const collected = await readFrame(value.__ref);
    if (tablePopup.get() !== showing) return;
    // A failed read shows its error, never the card's few preview rows as if they were the table.
    if (isSolError(collected)) {
      tablePopup.open({ title: label || "Frame", data: [[collected]], accent, groupColor, groupColorDark, pinNodeId: hostId ?? undefined });
      return;
    }
    tablePopup.open(opened(isFrameValue(collected) ? collected : value));
    return;
  }
  // A long frame already in hand: its first rows paint at once, and the whole grid is built after that paint.
  const total = frameRowCount(value);
  if (total > 2 * POPUP_FIRST_ROWS && !pivotLayoutOf(value) && !describeTilesOf(value)) {
    const showing = opened(headOf(value, POPUP_FIRST_ROWS), total);
    tablePopup.open(showing);
    // Two paints: the popup's skeleton, then its grid of these rows (it draws one frame after its shell).
    await afterNextPaint();
    await afterNextPaint();
    if (tablePopup.get() !== showing) return;
  }
  tablePopup.open(opened(value));
}

/** A frame's first `n` rows, its columns otherwise as they are. */
function headOf(f: FrameValue, n: number): FrameValue {
  return { __frame: true, columns: f.columns.map((c) => ({ ...c, values: c.values.slice(0, n), ...(c.raw ? { raw: c.raw.slice(0, n) } : {}) })) };
}

/** The rows a lazy frame's popup shows while the rest is read: enough to fill the window. */
const POPUP_FIRST_ROWS = 60;

/** What a frame popup shows of a whole frame: its cells, names, types, units, formats, typed text and pivot layout. */
export function framePopupData(f: FrameValue): Pick<TablePopupState, "data" | "headers" | "columnTypes" | "sourceCells" | "columnUnits" | "columnFormats" | "pivot" | "describe"> {
  return {
    data: frameToGrid(f),
    headers: f.columns.map((c) => c.name),
    columnTypes: f.columns.map((c) => c.type),
    sourceCells: !f.columns.some((c) => c.raw)
      ? undefined
      : Array.from({ length: frameRowCount(f) }, (_, r) => f.columns.map((c) => c.raw?.[r] ?? null)),
    columnUnits: f.columns.map((c) => c.unit),
    columnFormats: f.columns.map((c) => c.format),
    pivot: pivotLayoutOf(f) ?? undefined,
    describe: describeTilesOf(f) ?? undefined,
  };
}

export function openArrayPopup(
  value: ArrayValue,
  { label, hostId, accent, groupColor, groupColorDark, elem, popupOverrides }: PopupStyle & {
    elem?: ElemFamily;
    popupOverrides?: Partial<TablePopupState>;
  },
): void {
  const table = is2D(value);
  const family = elem ?? elemFamilyOfCells(value);
  const matUnit = table ? matrixUnitOf(value) : undefined;
  tablePopup.open({
    title: label || (table ? "Table" : "List"),
    data: to2D(value),
    cellType: cellTypeOf(value, family),
    list: !table,
    formatControls: table && cellTypeOf(value, family) === "number" ? "matrix" : undefined,
    columnUnits: matUnit ? [matUnit] : undefined,
    accent,
    groupColor,
    groupColorDark,
    pinNodeId: hostId ?? undefined,
    ...popupOverrides,
  });
}

export function openCubePopup(
  value: CubeValue,
  { label, hostId, accent, groupColor, groupColorDark, edit }: PopupStyle & { edit?: CubeEditBinding },
): void {
  cubePopup.open(
    { kind: "cube", cube: value, label: label || "Cube", ...(edit ? { path: [] } : {}) },
    { accent, groupColor, groupColorDark, pinNodeId: hostId ?? undefined, edit },
  );
}

export function openValuePopup(value: unknown, opts: PopupStyle & { elem?: ElemFamily }): void {
  const kind = popOutKindFor(value);
  if (kind === "frame") { void openFramePopup(value as FrameValue, opts); return; }
  if (kind === "cube") { openCubePopup(value as CubeValue, opts); return; }
  if (kind === "table" || kind === "list") openArrayPopup(value as ArrayValue, opts);
}
