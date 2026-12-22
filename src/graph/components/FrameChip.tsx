// [[C130]] rustCore (a lazy frame ref, head-N preview)
import { useEffect, useState } from "react";
import { tablePopup, type SourceCommitRefresh, type TablePopupState } from "../tablePopupStore";
import { frameRowCount, isFrameValue, type FrameValue, type FrameSourceColumn } from "../frame";
import { frameRows, fullList } from "../listPreview";
import { collectPreview, type FrameRef } from "../frameBackend";
import { useHostNodeId } from "./nodeContext";
import { readChipPopupStyle } from "./chipStyle";
import { openFramePopup } from "../valuePopup";
import { objectRef } from "../shownObject";
import "./ArrayChip.css";
import { stopDragStart } from "../coarse";

export function FrameRefChip({ frameRef, label, size = "sm", accent }: {
  frameRef: FrameRef; label?: string; size?: "sm" | "md"; accent?: string;
}) {
  const [value, setValue] = useState<FrameValue | null>(null);
  useEffect(() => {
    let live = true;
    void collectPreview(frameRef).then((r) => { if (live && isFrameValue(r)) setValue(r); });
    return () => { live = false; };
  }, [frameRef]);
  if (!value) return <span className="array-chip array-chip--placeholder" style={accent ? { color: accent } : undefined}>{label ? `${label}: ` : ""}Frame…</span>;
  return <FrameChip value={value} label={label} size={size} accent={accent} />;
}

type FrameOpenProps = {
  value: FrameValue;
  label?: string;
  hostId?: string | null;
  accent?: string;
  source?: FrameSourceColumn[];
  onSaveSource?: (columns: FrameSourceColumn[]) => void;
  onCommitSource?: (columns: FrameSourceColumn[]) => Promise<SourceCommitRefresh | null>;
  lambdaOptions?: string[];
  formLayout?: string;
  cardLayout?: string;
  popupOverrides?: Partial<TablePopupState>;
};

/** What a frame chip's click opens: the grid editor for a source, else the value popup. `el` lends the popup its accent and group colors. */
export function openFrameChipPopup(el: HTMLElement, { value, label, hostId, accent, source, onSaveSource, onCommitSource, lambdaOptions, formLayout, cardLayout, popupOverrides }: FrameOpenProps): void {
  const st = readChipPopupStyle(el, "--sock-frame");
  if (!source || !onSaveSource) {
    void openFramePopup(value, {
      label, hostId,
      accent: accent || st.accent, groupColor: st.groupColor, groupColorDark: st.groupColorDark,
    }, popupOverrides);
    return;
  }
  const rowCount = source.reduce((m, c) => Math.max(m, c.cells.length), 0);
  tablePopup.open({
    title: label || "Frame",
    data: Array.from({ length: rowCount }, (_, r) => source.map((c) => c.cells[r] ?? "")),
    headers: source.map((c) => c.name),
    columnTypes: source.map((c, j) => (c.expr ? (value.columns[j]?.type ?? "number") : c.type)),
    cellType: "number",
    formatControls: "columns",
    columnUnits: value.columns.map((c) => c.unit),
    columnFormats: value.columns.map((c) => c.format),
    unitTaggable: true,
    editableHeaders: true,
    onSaveSource,
    onCommitSource,
    accent: accent || st.accent,
    groupColor: st.groupColor,
    groupColorDark: st.groupColorDark,
    pinNodeId: hostId ?? undefined,
    formLayout,
    cardLayout,
    lambdaOptions: lambdaOptions ?? [],
    sourceExprs: source.map((c) => c.expr),
    computedCells: Array.from(
      { length: Math.max(rowCount, frameRowCount(value)) },
      (_, r) => source.map((c, j) =>
        c.expr ? (value.columns[j]?.values[r] ?? null) : null),
    ),
    ...popupOverrides,
  });
}

export function FrameChip({ value, label, size = "md", accent, source, onSaveSource, onCommitSource, pinNodeId, lambdaOptions, formLayout, cardLayout, popupOverrides }: {
  value: FrameValue;
  label?: string;
  size?: "sm" | "md";
  accent?: string;
  source?: FrameSourceColumn[];
  onSaveSource?: (columns: FrameSourceColumn[]) => void;
  onCommitSource?: (columns: FrameSourceColumn[]) => Promise<SourceCommitRefresh | null>;
  pinNodeId?: string;
  lambdaOptions?: string[];
  formLayout?: string;
  cardLayout?: string;
  popupOverrides?: Partial<TablePopupState>;
}) {
  const ctxHostId = useHostNodeId();
  const hostId = pinNodeId ?? ctxHostId;
  // A big frame a card's box shows is its first rows (`listPreview.ts`): the chip counts the whole, the popup opens on it.
  const rows = frameRows(value);
  const cols = value.columns.length;
  const totalRows = value.__totalRows ?? rows;
  const approx = value.__approx != null;
  const computedCols = source?.filter((c) => c.expr).length ?? 0;

  return (
    <button
      ref={objectRef(cols > 0 ? value : null)}
      type="button"
      className={`solenoid-array-chip solenoid-array-chip--frame${size === "sm" ? " solenoid-array-chip--sm" : ""}`}
      title={`${approx ? "≈ " : ""}${totalRows}×${cols} frame${approx ? ", extrapolated from a sketch-mode sample" : ""}${computedCols ? `, ${computedCols} computed column${computedCols === 1 ? "" : "s"}` : ""}. ${onSaveSource ? "Edit" : "View"}.`}
      onClick={(e) => {
        e.stopPropagation();
        openFrameChipPopup(e.currentTarget, { value: fullList(value), label, hostId, accent, source, onSaveSource, onCommitSource, lambdaOptions, formLayout, cardLayout, popupOverrides });
      }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
    >
      [{approx ? "≈" : ""}{totalRows}×{cols} Frame{computedCols ? " ƒ" : ""}]
    </button>
  );
}
