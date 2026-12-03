// [[C118]] formatTravelsWithValue, [[error-values#Producers and provenance]]
import { useState, useSyncExternalStore } from "react";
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

export function FrameDisplay({ frame: given, label, source, onSaveSource, onCommitSource, full, previewRows, previewCols, scroll, formatNodeId, lambdaOptions, formLayout, cardLayout, peek, popupOverrides, openRows, chip = true }: {
  frame: FrameValue | SolError | null;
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
  const frame = full && given && !isSolError(given) ? fullList(given) : given;
  const ctxNodeId = useHostNodeId();
  const hostNodeId = formatNodeId ?? ctxNodeId;
  useSyncExternalStore(frameFormatStore.subscribe, frameFormatStore.version);
  useSyncExternalStore(settingsStore.subscribe, () => settingsStore.get("tablePopupCellUnits"));
  const annFor = (col: { name: string; format?: FormatAnnotation }): FormatAnnotation | undefined =>
    (hostNodeId ? frameFormatStore.get(hostNodeId, col.name) : undefined) ?? col.format;
  const [openRow, setOpenRow] = useState<number | null>(null);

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
  const maxR = full ? Math.min(rows, 100) : Math.min(rows, previewRows ?? 3);
  const maxC = full ? frame.columns.length : Math.min(frame.columns.length, previewCols ?? 3);
  const extraCols = !full && frame.columns.length > maxC;
  const chipCols = new Map<number, Map<string, number>>();
  const barCols = new Map<number, { mark: NumberMark; scale: BarScale }>();
  frame.columns.slice(0, maxC).forEach((c, j) => {
    if (c.type === "string" && annFor(c)?.chip) chipCols.set(j, categoryColorIndexOf(c.values, () => c.values as (string | null)[]));
    const mark = c.type === "number" ? annFor(c)?.mark : undefined;
    const scale = mark === "bar" ? barScale(c.values) : mark === "tint" ? tintScale(c.values) : null;
    if (mark && scale) barCols.set(j, { mark, scale });
  });

  return (
    <div
      className="solenoid-node__display-value solenoid-table-display"
      style={{ padding: "4px 8px", userSelect: "text", ...(scroll ? { overflowX: "auto" } : null) }}
    >
      <table className="solenoid-table-display__grid" style={{ borderCollapse: "collapse", width: "100%", tableLayout: full ? "auto" : "fixed" }}>
        <thead>
          <tr>
            {frame.columns.slice(0, maxC).map((c, j) => (
              <th key={j} title={c.name} style={{ padding: full ? "2px 8px" : "1px 4px", textAlign: "left", fontSize: full ? 13 : 11, fontWeight: 600, color: "var(--node-accent, var(--text-dim))", borderRight: "1px solid var(--border)", whiteSpace: "nowrap", ...(full ? {} : { overflow: "hidden", textOverflow: "ellipsis" }) }}>
                {c.name}
              </th>
            ))}
            {extraCols && <th style={{ fontSize: 10, color: "var(--text-muted)", width: 14 }}>…</th>}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: maxR }, (_, i) => (
            <tr key={i} className={openRows ? "solenoid-table-display__row--opens" : undefined} onClick={openRows ? () => setOpenRow(i) : undefined}>
              {frame.columns.slice(0, maxC).map((c, j) => {
                const cell = c.values[i] ?? null;
                const nan = isNanCell(cell);
                const cAnn = annFor(c);
                const cellStyle = cellFormatStyle(cAnn, c.type, cell);
                return (
                <td key={j} className={nan ? "solenoid-nan-cell" : undefined} title={nan ? "Not a number: an undefined value in the data" : undefined} style={{ padding: full ? "2px 8px" : "1px 4px", textAlign: c.type === "string" ? "left" : "right", fontSize: full ? 13 : 12, fontFamily: c.type === "string" ? "var(--font-sans)" : "var(--font-mono)", color: "var(--text)", borderRight: "1px solid var(--border)", whiteSpace: full ? "nowrap" : undefined, ...(full ? {} : { overflow: "hidden", textOverflow: "ellipsis" }), ...cellStyle }}>
                  {cellImageSrc(cell) ? <CellImage src={cellImageSrc(cell)!} /> : cell !== null && chipCols.has(j)
                    ? <CategoryChip value={String(cell)} index={chipCols.get(j)!.get(String(cell)) ?? 0} />
                    : barCols.has(j)
                      ? <NumberMarkCell value={cell} {...barCols.get(j)!}>{fmtCell(cell, c.type, cAnn, cellUnitOf(c))}</NumberMarkCell>
                      : fmtCell(cell, c.type, cAnn, cellUnitOf(c))}
                </td>
                );
              })}
              {extraCols && <td style={{ color: "var(--text-muted)", fontSize: 10 }}>…</td>}
            </tr>
          ))}
          {rows > maxR && (
            <tr>
              <td colSpan={maxC + (extraCols ? 1 : 0)} style={{ textAlign: "center", color: "var(--text-muted)", fontSize: 10 }}>…</td>
            </tr>
          )}
        </tbody>
      </table>
      {openRow !== null && openRow < rows && <RecordPeek frame={frame} row={openRow} annFor={annFor} onClose={() => setOpenRow(null)} />}
      {!full && !peek && chip && (
        <div className="solenoid-table-display__chip">
          <FrameChip value={frame} label={label} size="sm" source={source} onSaveSource={onSaveSource} onCommitSource={onCommitSource} lambdaOptions={lambdaOptions} formLayout={formLayout} cardLayout={cardLayout} popupOverrides={popupOverrides} />
        </div>
      )}
    </div>
  );
}
