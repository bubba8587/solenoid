// [[table-popup#The Pivot view]]
import { useState, useSyncExternalStore } from "react";
import { PivotTableView } from "./PivotTableView";
import { cellUnitOf, fmtCell } from "./FrameDisplay";
import { frameFormatStore } from "../frameFormatStore";
import { getPivotHostAction } from "../tablePopupStore";
import { DEFAULT_PIVOT_VIEW, livePivotFolds, pivotAddress, type PivotLayout, type PivotViewOptions } from "../pivotLayout";
import { isSolError } from "../errorValue";
import type { FrameValue } from "../frame";
import type { NumberMark } from "../formatAnnotationStore";
import { markScale, type BarScale } from "../dataBar";

/** A PIVOTBY output where a Dashboard box or a Report shows a value: the popup's Pivot view in the Pivot node's own
 *  options, without the ribbon. A fold here is the node's, as in the popup. */
export function PivotFigure({ frame, layout, sourceId, query = "" }: { frame: FrameValue; layout: PivotLayout; sourceId?: string; query?: string }) {
  useSyncExternalStore(frameFormatStore.subscribe, frameFormatStore.version);
  const host = sourceId ? getPivotHostAction()?.find(sourceId) ?? null : null;
  const [options, setOptions] = useState<PivotViewOptions>(() => {
    const seeded = host?.view ?? DEFAULT_PIVOT_VIEW;
    return { ...seeded, collapsed: livePivotFolds(layout, seeded.collapsed) };
  });
  const onOptions = (next: PivotViewOptions) => { setOptions(next); host?.setView(next); };
  // The totals ride on the layout, the rest is the Frame's ([[table-popup#The Pivot view]]).
  const addr = pivotAddress(layout);
  const at = (r: number, c: number) => addr.cell(r, c, (or, oc) => frame.columns[oc]?.values[or] ?? null);
  const cellText = (r: number, c: number): string => {
    const col = frame.columns[addr.styleCol(c)];
    if (!col) return "";
    const ann = (sourceId ? frameFormatStore.get(sourceId, col.name) : undefined) ?? col.format;
    return fmtCell(at(r, c) ?? null, col.type, ann, cellUnitOf(col));
  };
  // A value field's mark reads its own leaf column, which the Frame holds without the totals.
  const scales = new Map<number, { mark: NumberMark; scale: BarScale } | null>();
  const cellMark = (r: number, c: number) => {
    const oc = addr.styleCol(c);
    if (!scales.has(oc)) {
      const col = frame.columns[oc];
      const mark = col?.type === "number" ? ((sourceId ? frameFormatStore.get(sourceId, col.name) : undefined) ?? col.format)?.mark : undefined;
      const scale = mark ? markScale(mark, col.values) : null;
      scales.set(oc, mark && scale ? { mark, scale } : null);
    }
    const m = scales.get(oc);
    return m ? { ...m, value: at(r, c) } : null;
  };
  return (
    <div className="pivot-figure">
      <PivotTableView
        cellMark={cellMark}
        layout={layout}
        options={options}
        onOptions={onOptions}
        cellText={cellText}
        isErrorAt={(r, c) => isSolError(at(r, c))}
        query={query}
        ribbon={null}
      />
    </div>
  );
}
