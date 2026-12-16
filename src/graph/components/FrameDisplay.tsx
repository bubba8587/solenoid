// [[C118]] formatTravelsWithValue, [[error-values#Producers and provenance]]
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Virtualizer } from "@tanstack/react-virtual";
import { VirtualRows, useHeldColumnWidths, heldColumns } from "./VirtualRows";
import "./TablePopup.css";
import { TypeIcon } from "./TypeIcon";
import { useColumnSort, sortedOrder, sortKeyOf, sortDirOf, SortButton } from "./columnSort";
import { RecordPeek } from "./RecordPeek";
import { frameRows, fullList } from "../listPreview";
import { FrameChip } from "./FrameChip";
import { CategoryChip } from "./CategoryChip";
import { NumberMarkCell } from "./DataBar";
import { barScale, tintScale, type BarScale } from "../dataBar";
import type { NumberMark } from "../formatAnnotationStore";
import { categoryColorIndexOf } from "../categoryColor";
import { formatFrameCell, type FrameCell, type FrameColType, type FrameValue, type FrameSourceColumn } from "../frame";
import type { SourceCommitRefresh } from "../tablePopupStore";
import { isSolError, type SolError } from "../errorValue";
import { errorTip } from "./ErrorChip";
import { flyToNode } from "../flyToNode";
import { useHostNodeId } from "./nodeContext";
import { CellImage } from "./cubeCell";
import { cellImageSrc } from "../recordLayout";
import { frameFormatStore } from "../frameFormatStore";
import { formatNumberWithAnnotation, applyLogicalStyle, applyTextCase, isDateStyle, type FormatAnnotation } from "../formatAnnotationStore";
import { formatScalar } from "./format";
import { settingsStore } from "../settingsStore";
import { APP_LOCALE } from "../locale";
import { cellUnitAnnotation } from "../unitColumn";
import { cellFormatStyle } from "./controlledCell";
import type { TablePopupState } from "../tablePopupStore";

function isNanCell(v: FrameCell): boolean {
  return typeof v === "number" && Number.isNaN(v);
}

/** The unit a number column's cells are written with: its own, unless the Settings' units in cells is off. */
export function cellUnitOf(col: { type: FrameColType; unit?: { display?: string } }): string | undefined {
  return col.type === "number" && settingsStore.get("tablePopupCellUnits") ? col.unit?.display : undefined;
}

/** `unitId` is the column's unit (`cellUnitOf`): a number is written in it, unless the format names its own. */
export function fmtCell(v: FrameCell, type: FrameColType = "number", ann?: FormatAnnotation, unitId?: string): string {
  const number = typeof v === "number" && Number.isFinite(v);
  const unit = () => cellUnitAnnotation(ann && ann.unit && ann.unit !== "none" ? ann.unit : unitId);
  if (ann) {
    if (type === "logical" && typeof v === "boolean") return applyLogicalStyle(v, ann.logicalStyle);
    if (number && (type === "date") === isDateStyle(ann.format)) {
      return formatNumberWithAnnotation(v, { ...ann, ...(type === "number" ? unit() : { unit: "none" }) });
    }
  } else if (number && type === "number" && unitId) {
    return formatNumberWithAnnotation(v, { format: "auto", ...unit() });
  }
  const c = formatFrameCell(type, v);
  if (c === null || c === undefined || c === "") return "";
  if (typeof c === "string") return type === "string" ? applyTextCase(c, ann?.textCase) : c;
  return formatScalar(c);
}

export function FrameDisplay({ frame: given, label, source, onSaveSource, onCommitSource, full, previewRows, previewCols, scroll, formatNodeId, lambdaOptions, formLayout, cardLayout, peek, popupOverrides, openRows, chip = true, windowed, sheet }: {
  frame: FrameValue | SolError | null;
  /** Every row and column, the rows drawn only as they scroll into the nearest scrolling box (a Dashboard's), with the
   *  row count beneath: no preview cap. */
  windowed?: boolean;
  /** Drawn as the Table popup's grid draws (its header, cell and value classes): a table on a Report or a Dashboard,
   *  read as a sheet rather than a card's compact preview. */
  sheet?: boolean;
  /** False where the surface opens the popup itself (a Dashboard box, a page slot): no chip under the grid. */
  chip?: boolean;
  /** A click on a row opens it whole (a Dashboard's, a Report's or a page's table); a card's preview stays still. */
  openRows?: boolean;
  label?: string;
  peek?: boolean;
  formatNodeId?: string;
  source?: FrameSourceColumn[];
  onSaveSource?: (columns: FrameSourceColumn[]) => void;
  onCommitSource?: (columns: FrameSourceColumn[]) => Promise<SourceCommitRefresh | null>;
  full?: boolean;
  previewRows?: number;
  previewCols?: number;
  scroll?: boolean;
  lambdaOptions?: string[];
  formLayout?: string;
  cardLayout?: string;
  popupOverrides?: Partial<TablePopupState>;
}) {
  // A big frame a card's box shows is its first rows (`listPreview.ts`); a full table takes the whole.
  const frame = (full || windowed) && given && !isSolError(given) ? fullList(given) : given;
  const ctxNodeId = useHostNodeId();
  const hostNodeId = formatNodeId ?? ctxNodeId;
  useSyncExternalStore(frameFormatStore.subscribe, frameFormatStore.version);
  useSyncExternalStore(settingsStore.subscribe, () => settingsStore.get("tablePopupCellUnits"));
  const annFor = (col: { name: string; format?: FormatAnnotation }): FormatAnnotation | undefined =>
    (hostNodeId ? frameFormatStore.get(hostNodeId, col.name) : undefined) ?? col.format;
  const [openRow, setOpenRow] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualRef = useRef<Virtualizer<HTMLDivElement, HTMLTableRowElement> | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const { sort, cycle: cycleSort } = useColumnSort(frame && !isSolError(frame) ? frame.columns.map((c) => c.name).join("\u0001") : "");
  // The widths are held while rows scroll in and out, and read again when the box changes width, so a Dashboard box
  // resized fits its table again: in 8px steps, so a drag re-reads a few times, not on every pixel.
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [boxSteps, setBoxSteps] = useState(0);
  const attachScroll = useCallback((el: HTMLDivElement | null) => {
    scrollRef.current = el ? scrollParentOf(el) : null;
    setScrollEl(scrollRef.current);
  }, []);
  useEffect(() => {
    if (!windowed || !scrollEl) return;
    const ro = new ResizeObserver(([e]) => setBoxSteps(Math.round(e.contentRect.width / 8)));
    ro.observe(scrollEl);
    return () => ro.disconnect();
  }, [windowed, scrollEl]);
  const heldWidths = useHeldColumnWidths(tableRef, windowed && frame && !isSolError(frame)
    ? `${frame.columns.map((c) => `${c.name}:${c.type}`).join("\u0001")}|${boxSteps}` : null);

  if (isSolError(frame)) {
    return (
      <div
        className={`solenoid-node__display-value solenoid-node__display-value--error${frame.origin ? " sol-error-chip--clickable" : ""}`}
        title={errorTip(frame)}
        onClick={frame.origin ? () => flyToNode(frame.origin!.nodeId) : undefined}
        onPointerDown={frame.origin ? (e) => e.stopPropagation() : undefined}
        onMouseDown={frame.origin ? (e) => e.stopPropagation() : undefined}
      >
        {frame.code}
      </div>
    );
  }
  if (!frame || frame.columns.length === 0) {
    if (source || onSaveSource || onCommitSource) {
      const stub: FrameValue = frame ?? { __frame: true, columns: [] };
      return (
        <div className="solenoid-node__display-value solenoid-table-display" style={{ padding: "4px 8px", userSelect: "text" }}>
          <div style={{ color: "var(--text-muted)", fontSize: 11, fontStyle: "italic" }}>empty</div>
          <div className="solenoid-table-display__chip">
            <FrameChip value={stub} label={label} size="sm" source={source} onSaveSource={onSaveSource} onCommitSource={onCommitSource} lambdaOptions={lambdaOptions} formLayout={formLayout} cardLayout={cardLayout} popupOverrides={popupOverrides} />
          </div>
        </div>
      );
    }
    return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;
  }
  const rows = frameRows(frame);
  const maxR = windowed ? rows : full ? Math.min(rows, 100) : Math.min(rows, previewRows ?? 3);
  const maxC = full || windowed ? frame.columns.length : Math.min(frame.columns.length, previewCols ?? 3);
  const extraCols = !full && frame.columns.length > maxC;
  const chipCols = new Map<number, Map<string, number>>();
  const barCols = new Map<number, { mark: NumberMark; scale: BarScale }>();
  frame.columns.slice(0, maxC).forEach((c, j) => {
    if (c.type === "string" && annFor(c)?.chip) chipCols.set(j, categoryColorIndexOf(c.values, () => c.values as (string | null)[]));
    const mark = c.type === "number" ? annFor(c)?.mark : undefined;
    const scale = mark === "bar" ? barScale(c.values) : mark === "tint" ? tintScale(c.values) : null;
    if (mark && scale) barCols.set(j, { mark, scale });
  });

  // A full table, or a windowed one, sizes each column to its content; a preview fits the box.
  const wide = full || windowed;
  // A sheet sorts as the popup does: drawn row `vi` shows the frame's row `order[vi]`.
  const order = sheet && sort.length > 0
    ? sortedOrder(rows, sort, (r, c) => sortKeyOf(frame.columns[c]?.values[r], frame.columns[c]?.type))
    : null;
  const row = (vi: number, measure?: (el: HTMLTableRowElement | null) => void) => { const i = order ? order[vi] : vi; return (
            <tr key={i} ref={measure} data-index={vi} className={openRows ? "solenoid-table-display__row--opens" : undefined} onClick={openRows ? () => setOpenRow(i) : undefined}>
              {frame.columns.slice(0, maxC).map((c, j) => {
                const cell = c.values[i] ?? null;
                const nan = isNanCell(cell);
                const cAnn = annFor(c);
                const cellStyle = cellFormatStyle(cAnn, c.type, cell);
                const content = cellImageSrc(cell) ? <CellImage src={cellImageSrc(cell)!} /> : cell !== null && chipCols.has(j)
                  ? <CategoryChip value={String(cell)} index={chipCols.get(j)!.get(String(cell)) ?? 0} />
                  : barCols.has(j)
                    ? <NumberMarkCell value={cell} {...barCols.get(j)!}>{fmtCell(cell, c.type, cAnn, cellUnitOf(c))}</NumberMarkCell>
                    : fmtCell(cell, c.type, cAnn, cellUnitOf(c));
                if (sheet) {
                  return (
                    <td key={j} className={`table-popup__cell${nan ? " table-popup__cell--nan" : ""}`} title={nan ? "Not a number: an undefined value in the data" : undefined}>
                      <div className={`table-popup__input table-popup__input--ro${c.type === "string" ? " table-popup__input--text" : ""}`} style={cellStyle}>{content}</div>
                    </td>
                  );
                }
                return (
                <td key={j} className={nan ? "solenoid-nan-cell" : undefined} title={nan ? "Not a number: an undefined value in the data" : undefined} style={{ padding: wide ? "2px 8px" : "1px 4px", textAlign: c.type === "string" ? "left" : "right", fontSize: wide ? 13 : 12, fontFamily: c.type === "string" ? "var(--font-sans)" : "var(--font-mono)", color: "var(--text)", borderRight: "1px solid var(--border)", whiteSpace: wide ? "nowrap" : undefined, ...(full ? {} : { overflow: "hidden", textOverflow: "ellipsis" }), ...cellStyle }}>
                  {content}
                </td>
                );
              })}
              {extraCols && <td style={{ color: "var(--text-muted)", fontSize: 10 }}>…</td>}
            </tr>
  ); };

  return (
    <div
      className={`solenoid-node__display-value solenoid-table-display${windowed ? " solenoid-table-display--windowed" : ""}`}
      style={{ padding: "4px 8px", userSelect: "text", ...(scroll && !windowed ? { overflowX: "auto" } : null) }}
      ref={windowed ? attachScroll : undefined}
    >
      {/* Separate borders where the header sticks: a collapsed border belongs to the table, not the stuck cell, so rows
          would show through a sliver along it (the Table popup and the Pivot do the same). */}
      <table ref={tableRef} className={`solenoid-table-display__grid${sheet ? " table-popup__grid" : ""}`} style={{ borderCollapse: windowed ? "separate" : "collapse", borderSpacing: 0, width: "100%", tableLayout: wide ? "auto" : "fixed", ...heldColumns(heldWidths, true).style }}>
        {heldColumns(heldWidths, true).colgroup}
        <thead>
          <tr>
            {frame.columns.slice(0, maxC).map((c, j) => (
              <th key={j} title={c.name} className={sheet ? "table-popup__colhead table-popup__colhead--name table-popup__colhead--sortpad" : undefined} style={sheet ? undefined : { padding: wide ? "2px 8px" : "1px 4px", textAlign: "left", fontSize: wide ? 13 : 11, fontWeight: 600, color: "light-dark(var(--text), var(--node-accent, var(--text-dim)))", borderRight: "1px solid var(--border)", whiteSpace: "nowrap", ...(full ? {} : { overflow: "hidden", textOverflow: "ellipsis" }) }}>
                {sheet ? (
                  <div className="table-popup__colhead-edit">
                    <span className="table-popup__typeglyph"><TypeIcon type={c.type} size={12} /></span>
                    <span className="table-popup__colhead-label">{c.name}</span>
                    <SortButton dir={sortDirOf(sort, j)} onCycle={() => cycleSort(j)} label={c.name} />
                  </div>
                ) : c.name}
              </th>
            ))}
            {extraCols && <th style={{ fontSize: 10, color: "var(--text-muted)", width: 14 }}>…</th>}
          </tr>
        </thead>
        <tbody>
          {windowed
            ? <VirtualRows count={maxR} scrollRef={scrollRef} virtualRef={virtualRef} colSpan={maxC} pinned={-1} row={(i, measure) => row(i, measure)} />
            : Array.from({ length: maxR }, (_, i) => row(i))}
          {rows > maxR && (
            <tr>
              <td colSpan={maxC + (extraCols ? 1 : 0)} style={{ textAlign: "center", color: "var(--text-muted)", fontSize: 10 }}>…</td>
            </tr>
          )}
        </tbody>
      </table>
      {windowed && <div className="solenoid-table-display__count">{rows.toLocaleString(APP_LOCALE)} {rows === 1 ? "row" : "rows"}</div>}
      {openRow !== null && openRow < rows && <RecordPeek frame={frame} row={openRow} annFor={annFor} onClose={() => setOpenRow(null)} />}
      {!full && !peek && chip && (
        <div className="solenoid-table-display__chip">
          <FrameChip value={frame} label={label} size="sm" source={source} onSaveSource={onSaveSource} onCommitSource={onCommitSource} lambdaOptions={lambdaOptions} formLayout={formLayout} cardLayout={cardLayout} popupOverrides={popupOverrides} />
        </div>
      )}
    </div>
  );
}

/** The nearest box that scrolls `el` (a Dashboard box's body): what a windowed table measures its rows against. */
function scrollParentOf(el: HTMLElement): HTMLDivElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p instanceof HTMLDivElement) return p;
  }
  return null;
}
