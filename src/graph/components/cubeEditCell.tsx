// [[C28]] literalsIffEditable, [[B19]] spreadsheetHabits, [[frame-model#The Cube value]]
import { useEffect, useState, type ReactNode } from "react";
import type * as React from "react";
import { cubePopup, type CubeEditBinding, type DrillView, type CellRef } from "../cubePopupStore";
import { recordsToCube, frameCellFromRecords, cubeRowCount, cubeDepth, typedCubeCell, coerceListItem, type CubeCell } from "../frame";
import {
  getAtPath, setAtPath, parseCellText, cellTextOf, recordKeys, cellKindOf, convertCellKind, newColumnKey,
  type CellKind, type CubePath, type CubeRecord, type CubeSource, type CubeSourceColumn,
} from "../literalEditors";
import { typesAt, isFrameAt, withFrame, withNestedType, renameNestedColumn, dropNestedColumn, dropNestedUnder, shiftNestedRows, type NestedTables } from "../cubeTypes";
import { insertAt, removeAt, insertGridCols, removeGridCols } from "../tableEdit";
import { planPaste, pasteSummary, type PastePlan, type PasteTarget } from "../gridPaste";
import type { EditAxis } from "./TableEditMenu";
import { stopDragStart } from "../coarse";
import { elemChipClass } from "../valuePopup";
import { isSolError } from "../errorValue";
import { cubeCellToken, CubeCellChip } from "./cubeCell";
import { CellKindMenu } from "./CellKindMenu";
import { ColumnExprField, COLTYPE_ORDER, COLTYPE_NAME } from "./columnHeadControls";
import { TypeIcon } from "./TypeIcon";
import "./colType.css";
import { isEnter } from "../enterKey";


const rowsAt = (records: CubeRecord[], path: CubePath): CubeRecord[] => {
  const sub = path.length ? getAtPath(records, path) : records;
  if (sub !== null && typeof sub === "object" && !Array.isArray(sub)) return [sub as CubeRecord];
  return Array.isArray(sub) ? (sub as CubeRecord[]) : [];
};

/** A nested table as a cube, its columns read by the types declared for that one table. */
function cubeViewAt(records: CubeRecord[], path: CubePath, label: string, nested: NestedTables = {}): DrillView {
  return { kind: "cube", cube: recordsToCube(rowsAt(records, path), typesAt(nested, path), nested, path), label, path };
}

/** A nested Frame, its columns read by its own picks. */
function frameViewAt(records: CubeRecord[], path: CubePath, label: string, nested: NestedTables = {}): DrillView {
  return { kind: "frame", frame: frameCellFromRecords(rowsAt(records, path), typesAt(nested, path)), label, path };
}

/** `type` is the column the list sits in, so a date list drills in as dates ([[C137]] datesNeverSerials). */
function listViewAt(records: CubeRecord[], path: CubePath, label: string, type?: ColType): DrillView {
  const sub = getAtPath(records, path);
  const items = Array.isArray(sub) ? (sub as unknown[]) : [];
  return { kind: "list", items, label, path, ...(type ? { type } : {}) };
}

function gridViewAt(records: CubeRecord[], path: CubePath, label: string): DrillView {
  const sub = getAtPath(records, path);
  const cells = Array.isArray(sub) ? sub.map((row) => (Array.isArray(row) ? (row as CubeCell[]) : [])) : [];
  return { kind: "grid", cells, label, path };
}

function commitAt(edit: CubeEditBinding, path: CubePath, value: unknown, nested?: (n: NestedTables) => NestedTables) {
  const src = edit.source();
  const next: CubeSource = { ...src, rows: setAtPath(src.rows, path, value) };
  commitSource(edit, nested ? withNested(next, nested) : next);
}

function commitSource(edit: CubeEditBinding, next: CubeSource) {
  edit.save(next);
  cubePopup.refresh();
}

function withNested(src: CubeSource, fn: (n: NestedTables) => NestedTables): CubeSource {
  const nested = fn(src.nested ?? {});
  const { nested: _old, ...rest } = src;
  return Object.keys(nested).length ? { ...rest, nested } : rest;
}

/** Formula columns live on the root level only; the root's column list is its order too. */
const rootColumns = (edit: CubeEditBinding, path: CubePath): CubeSourceColumn[] | null =>
  path.length === 0 ? edit.source().columns : null;

function InlineCell({ value, shown, onCommit }: { value: unknown; shown?: string; onCommit: (text: string) => void }) {
  const [draft, setDraft] = useState(cellTextOf(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { setDraft(cellTextOf(value)); }, [value]);
  return (
    <input
      className="table-popup__input table-popup__input--text"
      value={focused || shown === undefined ? draft : shown}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); if (draft !== cellTextOf(value)) onCommit(draft); }}
      onKeyDown={(e) => {
        if (isEnter(e)) e.currentTarget.blur();
        if (e.key === "Escape") { setDraft(cellTextOf(value)); e.currentTarget.blur(); e.stopPropagation(); }
        // Text typed since a paste undoes first, as the field does it.
        if (e.code === "KeyZ" && draft !== cellTextOf(value)) e.stopPropagation();
      }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
    />
  );
}

type ColType = NonNullable<CubeSourceColumn["type"]>;

/** A column's declared type in the table at `tablePath`: the top level's column list, or that one nested table's own picks ([[frame-model#The Cube value]]). */
function columnTypeIn(edit: CubeEditBinding, tablePath: CubePath, column: string): ColType | undefined {
  const src = edit.source();
  if (tablePath.length === 0) {
    const col = src.columns.find((c) => c.name === column);
    return col && col.expr === undefined ? col.type : undefined;
  }
  return typesAt(src.nested ?? {}, tablePath)[column];
}

/** The type declared for a cell: its own column's on a Frame or Cube level; on a list or table level, the column the list or table sits in. */
function declaredTypeAt(edit: CubeEditBinding, path: CubePath, column?: string): ColType | undefined {
  if (column !== undefined) return columnTypeIn(edit, path, column);
  let k = path.length - 1;
  while (k >= 0 && typeof path[k] !== "string") k--;
  return k < 1 ? undefined : columnTypeIn(edit, path.slice(0, k - 1), path[k] as string);
}

/** What a typed cell reads as, printed: a record's cell as a Frame cell reads, a list or table item as List Input reads it. */
function shownAs(type: ColType, value: unknown, item: boolean): string {
  const v = value == null ? null : item ? coerceListItem(type, value) : typedCubeCell(type, value as CubeCell);
  return cubeCellToken(v, type);
}

const stop = (e: React.MouseEvent | React.PointerEvent) => e.stopPropagation();
const chipClass = (mod: "cube" | "frame" | "array") => `solenoid-array-chip solenoid-array-chip--${mod} solenoid-array-chip--sm`;

/** A list, table, Frame or Cube held in a cell, as the chip that drills into it. */
function NestedChip({ edit, cellPath, value, kind, crumb, from, type }: {
  edit: CubeEditBinding; cellPath: CubePath; value: unknown; kind: CellKind; crumb: string; from: CellRef; type?: ColType;
}): ReactNode {
  const src = edit.source();
  const records = src.rows;
  const drill = (view: DrillView) => (e: React.MouseEvent) => { stop(e); cubePopup.drill(view, from); };
  if (kind === "list") {
    const list = (value ?? []) as unknown[];
    const famClass = elemChipClass(list as Parameters<typeof elemChipClass>[0], false, type);
    return (
      <button type="button" className={chipClass("array") + famClass} title={`${list.length}-item list ${cubeCellToken(list as CubeCell, type)}. Drill in and edit.`}
        onPointerDown={stop} onMouseDown={stop} onClick={drill(listViewAt(records, cellPath, crumb, type))}>
        [{list.length}× List]
      </button>
    );
  }
  if (kind === "table") {
    const rows = value as unknown[][];
    const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const famClass = elemChipClass(rows as Parameters<typeof elemChipClass>[0], true, type);
    return (
      <button type="button" className={chipClass("array") + famClass} title={`${rows.length}×${cols} table. Drill in and edit.`}
        onPointerDown={stop} onMouseDown={stop} onClick={drill(gridViewAt(records, cellPath, crumb))}>
        [{rows.length}×{cols} Table]
      </button>
    );
  }
  const rows = Array.isArray(value) ? (value as CubeRecord[]) : [value as CubeRecord];
  // A lone record is a one-row table; it is saved as one before the drill, since the drill's edits address rows by index.
  const drillRecords = (view: (recs: CubeRecord[]) => DrillView) => (e: React.MouseEvent) => {
    stop(e);
    if (!Array.isArray(value)) commitAt(edit, cellPath, rows);
    cubePopup.drill(view(edit.source().rows), from);
  };
  if (kind === "frame") {
    const cols = recordKeys(rows).length;
    return (
      <button type="button" className={chipClass("frame")} title={`Frame ${rows.length}×${cols}. Drill in and edit.`}
        onPointerDown={stop} onMouseDown={stop} onClick={drillRecords((recs) => frameViewAt(recs, cellPath, crumb, src.nested))}>
        [{rows.length}×{cols} Frame]
      </button>
    );
  }
  const c = recordsToCube(rows);
  const dims = `${cubeRowCount(c)}×${c.columns.length}×${cubeDepth(c)}`;
  return (
    <button type="button" className={chipClass("cube")} title={`Cube ${dims} (rows × cols × depth). Drill in and edit.`}
      onPointerDown={stop} onMouseDown={stop} onClick={drillRecords((recs) => cubeViewAt(recs, cellPath, crumb, src.nested))}>
      [{dims} Cube]
    </button>
  );
}

/** What a kind switch does to the declarations inside the cell: a Frame and a Cube trade places keeping the table's own picks (a Frame drops what its now-blank cells held); anything else starts clean. */
function redeclare(n: NestedTables, cellPath: CubePath, from: CellKind, to: CellKind): NestedTables {
  const records = (k: CellKind) => k === "frame" || k === "cube";
  const kept = records(from) && records(to);
  const cleared = dropNestedUnder(n, cellPath, kept);
  return to === "frame" ? withFrame(cleared, cellPath, true) : kept ? withFrame(cleared, cellPath, false) : cleared;
}

/** One editing cell: a value types in place, anything else is a chip to drill into, and the edge menu switches between them ([[frame-model#The Cube value]]). */
function EditCell({ edit, cellPath, crumb, from, type, item, source, kinds = true }: {
  edit: CubeEditBinding; cellPath: CubePath; crumb: string; from: CellRef; type?: ColType; item: boolean; source: boolean;
  /** A table's or a Frame's cell stays a value: no menu. */
  kinds?: boolean;
}): ReactNode {
  const src = edit.source();
  const value = getAtPath(src.rows, cellPath);
  const kind = cellKindOf(value, isFrameAt(src.nested ?? {}, cellPath));
  const shownType = source ? undefined : type;
  const inline = kind === "value" || !kinds;
  return (
    <span className="cube-edit__cell">
      {inline
        ? <InlineCell value={value} shown={shownType && value != null ? shownAs(shownType, value, item) : undefined} onCommit={(text) => commitAt(edit, cellPath, parseCellText(text))} />
        : <NestedChip edit={edit} cellPath={cellPath} value={value} kind={kind} crumb={crumb} from={from} type={type} />}
      {kinds && <CellKindMenu kind={kind} onPick={(next) => commitAt(edit, cellPath, convertCellKind(value, kind, next), (n) => redeclare(n, cellPath, kind, next))} />}
    </span>
  );
}

export function CubeEditCell({ edit, path, row, column, source = false }: {
  edit: CubeEditBinding;
  path: CubePath;
  row: number;
  column: string;
  /** Show what was typed instead of the typed reading. */
  source?: boolean;
}): ReactNode {
  const fx = rootColumns(edit, path)?.find((c) => c.name === column)?.expr !== undefined;
  if (fx) {
    const cube = edit.cube();
    const col = cube && !isSolError(cube) ? cube.columns.find((c) => c.name === column) : undefined;
    return <CubeCellChip cell={col?.cells[row] ?? null} crumb={column} size="sm" type={col?.type} at={{ r: row }} />;
  }
  const inFrame = path.length > 0 && isFrameAt(edit.source().nested ?? {}, path);
  return <EditCell edit={edit} cellPath={[...path, row, column]} crumb={column} from={{ r: row }} type={declaredTypeAt(edit, path, column)} item={false} source={source} kinds={!inFrame} />;
}

/** An editable level's nested cell as its drill chip, for a card; null for a plain value. */
export function CubeEditChip({ edit, path, row, column }: { edit: CubeEditBinding; path: CubePath; row: number; column: string }): ReactNode {
  if (rootColumns(edit, path)?.find((c) => c.name === column)?.expr !== undefined) return null;
  const cellPath: CubePath = [...path, row, column];
  const src = edit.source();
  const value = getAtPath(src.rows, cellPath);
  const kind = cellKindOf(value, isFrameAt(src.nested ?? {}, cellPath));
  if (kind === "value") return null;
  return <NestedChip edit={edit} cellPath={cellPath} value={value} kind={kind} crumb={column} from={{ r: row }} type={declaredTypeAt(edit, path, column)} />;
}

export function ListEditCell({ edit, path, row, source = false }: { edit: CubeEditBinding; path: CubePath; row: number; source?: boolean }): ReactNode {
  return <EditCell edit={edit} cellPath={[...path, row]} crumb="item" from={{ item: row }} type={declaredTypeAt(edit, path)} item source={source} />;
}

export function GridEditCell({ edit, path, row, col, source = false }: { edit: CubeEditBinding; path: CubePath; row: number; col: number; source?: boolean }): ReactNode {
  return <EditCell edit={edit} cellPath={[...path, row, col]} crumb="item" from={{ r: row, c: col }} type={declaredTypeAt(edit, path)} item source={source} kinds={false} />;
}

type ColumnKind = CubeSourceColumn["type"] | "fx";
const KIND_ORDER: ColumnKind[] = [undefined, ...COLTYPE_ORDER, "fx"];
const kindOf = (c: CubeSourceColumn): ColumnKind => (c.expr !== undefined ? "fx" : c.type);
const KIND_GLYPH = (k: ColumnKind): ReactNode => (k === "fx" ? "Fx" : k ? <TypeIcon type={k} size={12} /> : "–");
const KIND_NAME = (k: ColumnKind): string => (k === "fx" ? "Formula" : k ? COLTYPE_NAME[k] : "None");

function setColumn(edit: CubeEditBinding, name: string, patch: (c: CubeSourceColumn) => CubeSourceColumn) {
  const src = edit.source();
  commitSource(edit, { ...src, columns: src.columns.map((c) => (c.name === name ? patch(c) : c)) });
}

function CubeExprField({ edit, column, expr }: { edit: CubeEditBinding; column: string; expr: string }) {
  const [draft, setDraft] = useState(expr);
  useEffect(() => { setDraft(expr); }, [expr]);
  return (
    <ColumnExprField
      value={draft}
      lambdaOptions={[]}
      onDraft={setDraft}
      onCommit={(text) => { if (text !== expr) setColumn(edit, column, (c) => ({ ...c, expr: text })); }}
      onRevert={() => setDraft(expr)}
    />
  );
}

export function CubeEditHeader({ edit, path, column }: { edit: CubeEditBinding; path: CubePath; column: string }): ReactNode {
  const cols = rootColumns(edit, path);
  /** False when the name is refused (blank, or another column's), so the field goes back to the column's name. */
  const rename = (next: string): boolean => {
    const key = next.trim();
    if (!key || key === column) return false;
    const src = edit.source();
    const level = (path.length ? getAtPath(src.rows, path) : src.rows) as unknown[];
    if (!Array.isArray(level) || recordKeys(level).includes(key) || (cols && cols.some((c) => c.name === key))) return false;
    const renamed = level.map((r) => {
      if (!r || typeof r !== "object" || Array.isArray(r)) return r;
      return Object.fromEntries(Object.entries(r as CubeRecord).map(([k, v]) => [k === column ? key : k, v]));
    });
    const moved = (n: NestedTables) => renameNestedColumn(n, path, column, key);
    if (path.length === 0) {
      commitSource(edit, withNested({ ...src, columns: src.columns.map((c) => (c.name === column ? { ...c, name: key } : c)), rows: renamed as CubeRecord[] }, moved));
      return true;
    }
    commitAt(edit, path, renamed, moved);
    return true;
  };
  const nameInput = (
    <input
      className="table-popup__input table-popup__input--text table-popup__colhead-input"
      defaultValue={column}
      key={column}
      size={Math.min(24, Math.max(3, column.length + 1))}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
      onBlur={(e) => { if (!rename(e.currentTarget.value)) e.currentTarget.value = column; }}
      onKeyDown={(e) => {
        if (isEnter(e)) e.currentTarget.blur();
        if (e.key === "Escape") { e.currentTarget.value = column; e.currentTarget.blur(); e.stopPropagation(); }
      }}
    />
  );
  const col = cols?.find((c) => c.name === column);
  if (cols && !col) return nameInput;
  const kind: ColumnKind = col ? kindOf(col) : columnTypeIn(edit, path, column);
  const formulas = !!col && !edit.noFormulaColumns;
  const cycle = () => {
    const order = formulas ? KIND_ORDER : KIND_ORDER.filter((k) => k !== "fx");
    const next = order[(order.indexOf(kind) + 1) % order.length];
    if (col) setColumn(edit, column, () => (next === "fx" ? { name: column, expr: "" } : next ? { name: column, type: next } : { name: column }));
    else commitSource(edit, withNested(edit.source(), (n) => withNestedType(n, path, column, next === "fx" ? undefined : next)));
  };
  return (
    <>
      <div className="table-popup__colhead-edit">
        <button
          type="button"
          className={`sol-coltype${kind === "fx" ? " sol-coltype--fx" : ""}`}
          title={`Column type: ${KIND_NAME(kind)}. Cycle None / Number / Text / Date / Boolean${formulas ? " / Formula" : ""}.`}
          onClick={(e) => { e.stopPropagation(); cycle(); }}
        >
          {KIND_GLYPH(kind)}
        </button>
        {nameInput}
      </div>
      {kind === "fx" && col && <CubeExprField edit={edit} column={column} expr={col.expr ?? ""} />}
    </>
  );
}

/** The Insert and Delete menus' axes for the level on screen (table-popup § Editing a Cube Input), at the given targets. */
export function cubeEditAxes(edit: CubeEditBinding, view: DrillView, target: { rows: number[]; cols: number[] }): { row?: EditAxis; col?: EditAxis } {
  const path = view.path ?? [];
  const src = edit.source();
  const level = (path.length ? getAtPath(src.rows, path) : src.rows) as unknown[] | undefined;
  const list = Array.isArray(level) ? level : [];
  const isList = view.kind === "list";
  const isGrid = view.kind === "grid";
  const cols = rootColumns(edit, path);
  const gridWidth = isGrid ? list.reduce<number>((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 0) : 0;
  const keys = isList || isGrid ? [] : cols ? cols.map((c) => c.name) : recordKeys(list);
  const colCount = isGrid ? gridWidth : keys.length;
  const clamp = (xs: number[], n: number) => xs.filter((i) => i >= 0 && i < n);

  const blank = () => (isList ? null : isGrid ? Array.from({ length: Math.max(1, gridWidth) }, () => null) : {});
  const row: EditAxis = {
    noun: isList ? "Item" : "Row",
    sides: isList ? ["before", "after"] : ["above", "below"],
    ends: isList ? ["start", "end"] : ["top", "bottom"],
    target: clamp(target.rows, list.length),
    total: list.length,
    canEmpty: true,
    insert: (at, count) => commitAt(edit, path, insertAt(list, at, Array.from({ length: count }, blank)), (n) => shiftNestedRows(n, path, at, count)),
    remove: (indices) => {
      const drop = new Set(indices);
      commitAt(edit, path, removeAt(list, drop), (n) => {
        let out = n;
        for (const d of [...drop].sort((a, b) => b - a)) out = shiftNestedRows(dropNestedUnder(out, [...path, d]), path, d + 1, -1);
        return out;
      });
    },
  };
  if (isList) return { row };

  const col: EditAxis = {
    noun: "Column",
    sides: ["left", "right"],
    ends: ["start", "end"],
    target: clamp(target.cols, colCount),
    total: colCount,
    canEmpty: true,
    nameOf: isGrid ? undefined : (i) => keys[i],
    insert: (at, count) => {
      if (isGrid) {
        commitAt(edit, path, insertGridCols(list.length ? (list as unknown[][]) : [[]], at, count, null));
        return;
      }
      const added: string[] = [];
      for (let n = keys.length + 1; added.length < count; n++) {
        const key = newColumnKey(n);
        if (!keys.includes(key)) added.push(key);
      }
      const order = insertAt(keys, at, added);
      const base = list.length ? (list as CubeRecord[]) : [{}];
      const rows = base.map((r) => {
        if (!r || typeof r !== "object" || Array.isArray(r)) return r;
        const out: CubeRecord = {};
        for (const k of order) out[k] = k in r ? r[k] : null;
        for (const k of Object.keys(r)) if (!(k in out)) out[k] = r[k];
        return out;
      });
      if (cols) commitSource(edit, { ...src, columns: insertAt(src.columns, at, added.map((name) => ({ name }))), rows });
      else commitAt(edit, path, rows);
    },
    remove: (indices) => {
      if (isGrid) {
        commitAt(edit, path, removeGridCols(list as unknown[][], new Set(indices)));
        return;
      }
      const names = new Set(indices.map((i) => keys[i]).filter((k): k is string => k !== undefined));
      const rows = (list as CubeRecord[]).map((r) => {
        if (!r || typeof r !== "object" || Array.isArray(r)) return r;
        return Object.fromEntries(Object.entries(r).filter(([k]) => !names.has(k)));
      });
      const dropped = (n: NestedTables) => [...names].reduce((acc, name) => dropNestedColumn(acc, path, name), n);
      if (cols) commitSource(edit, withNested({ ...src, columns: src.columns.filter((c) => !names.has(c.name)), rows }, dropped));
      else commitAt(edit, path, rows, dropped);
    },
  };
  return { row, col };
}

const HOLDS: Record<Exclude<CellKind, "value">, string> = { list: "a list", table: "a table", frame: "a Frame", cube: "a Cube" };

/** A block pasted in a cell of the level on screen ([[table-popup#Pasting a block]]): what to say of it and, once it landed, the source to undo to. */
export function pasteInCubeLevel(edit: CubeEditBinding, view: DrillView, block: string[][], at: { r: number; c: number; order: readonly number[]; across: boolean; filtering: boolean }): { text: string; before?: CubeSource } {
  const path = view.path ?? [];
  const src = edit.source();
  const level = path.length ? getAtPath(src.rows, path) : src.rows;
  const list: unknown[] = Array.isArray(level) ? level : [];
  const nested = src.nested ?? {};
  const isList = view.kind === "list", isGrid = view.kind === "grid";
  const cols = rootColumns(edit, path);
  const keys = isList || isGrid ? [] : cols ? cols.map((c) => c.name) : recordKeys(list);
  const nameOf = (c: number) => keys[c] ?? "";
  const cellPath = (r: number, c: number): CubePath => (isList ? [...path, r] : [...path, r, isGrid ? c : keys[c]]);
  // A list takes the block's cells one after another, as its own field does.
  const cells = isList ? block.flat().map((s) => [s]) : block;
  const order = at.across ? list.map((_, i) => i) : at.order;
  const target: PasteTarget = {
    order, at: order.indexOf(at.across ? at.c : at.r), rowCount: list.length,
    col: isList ? 0 : at.c,
    cols: isList ? 1 : isGrid ? list.reduce<number>((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 0) : keys.length,
    nameOf,
    isFormula: (c) => cols?.[c]?.expr !== undefined,
    filtering: at.filtering,
    held: (r, c) => {
      const kind = cellKindOf(getAtPath(src.rows, cellPath(r, c)), isFrameAt(nested, cellPath(r, c)));
      if (kind === "value") return null;
      return `${isList ? `Item ${r + 1}` : isGrid ? `Row ${r + 1}` : `"${keys[c]}" in row ${r + 1}`} holds ${HOLDS[kind]}, so you can't paste over it.`;
    },
  };
  const plan: PastePlan | { refused: string } = planPaste(cells, target);
  if ("refused" in plan) return { text: plan.refused };
  const next = [...list];
  plan.rows.forEach((r, i) => {
    const values = plan.cells[i].map(parseCellText);
    if (isList) next[r] = values[0];
    else if (isGrid) {
      const row = Array.isArray(next[r]) ? [...(next[r] as unknown[])] : [];
      while (row.length < target.cols) row.push(null);
      values.forEach((v, j) => { row[target.col + j] = v; });
      next[r] = row;
    } else next[r] = { ...(next[r] as CubeRecord | undefined), ...Object.fromEntries(values.map((v, j) => [keys[target.col + j], v])) };
  });
  commitAt(edit, path, next);
  return {
    text: pasteSummary(plan, target.col, {
      noun: isList ? "item" : "row",
      typeOf: (c) => declaredTypeAt(edit, path, isList || isGrid ? undefined : keys[c]),
      labelOf: (c) => (isList || isGrid ? view.label : keys[c]),
    }),
    before: src,
  };
}

export function undoCubePaste(edit: CubeEditBinding, before: CubeSource) {
  commitSource(edit, before);
}
