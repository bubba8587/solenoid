// [[C26]] opArgDistinct
import { useCallback, useState, useSyncExternalStore } from "react";
import { SlicerNode, type SlicerCell } from "../nodes/control";
import { NodeShell, ArgSelect, type NodeProps } from "./nodeKit";
import { InlineInputs } from "./inlineInput";
import { collapseStore } from "../collapseStore";
import { processGraph } from "../process";
import { formatScalar } from "./format";
import { formatFrameCell, type FrameColType } from "../frame";
import "./SlicerNode.css";
import { stopDragStart } from "../coarse";

/** A chip's text as its column shows it, so a date column's chips read as dates ([[C137]] datesNeverSerials). */
export function slicerCellText(v: SlicerCell, type: FrameColType = "number"): string {
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number" && type === "date") return String(formatFrameCell("date", v) ?? "");
  return typeof v === "number" ? formatScalar(v) : v;
}

// These classes override the default frame "wide" tier by CSS specificity.
function widthClass(vals: SlicerCell[], type: FrameColType): string | undefined {
  if (vals.length === 0) return undefined;
  const maxLen = vals.reduce<number>((m, v) => Math.max(m, slicerCellText(v, type).length), 0);
  const n = vals.length;
  if (maxLen > 18 || n > 30) return "solenoid-node--slicer-w3";
  if (maxLen > 9 || n > 10) return "solenoid-node--slicer-w2";
  return undefined;
}

export function SlicerComponent({ data, emit }: NodeProps<SlicerNode>) {
  // React state is mirrored onto the instance; the values/columns come the other way, off
  // the instance, since processGraph re-renders the node after each data() run.
  const [selected, setSelected] = useState<SlicerCell[]>(data.selectedValues);
  const [multiSelect, setMultiSelect] = useState(data.multiSelect);
  const [column, setColumn] = useState(data.selectedColumn);
  // The interactive block is only CSS-hidden when collapsed, so DROP it — a folded Slicer
  // shouldn't stay 30+ live buttons of DOM.
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));

  const columns = data.cachedColumns;
  const uniqueVals = data.cachedUniqueValues;
  // Resolve the column exactly as data() does, so dropdown and buttons always agree.
  const activeColumn = column && columns.includes(column) ? column : columns[0] ?? "";

  const isSelected = useCallback(
    (v: SlicerCell) => selected.length === 0 || selected.some((x) => x === v),
    [selected],
  );

  const toggleValue = useCallback(
    (v: SlicerCell) => {
      let next: SlicerCell[];
      if (multiSelect) {
        const inSet = selected.some((x) => x === v);
        if (inSet) {
          next = selected.filter((x) => x !== v);
        } else {
          next = [...selected, v];
          if (next.length === uniqueVals.length) next = []; // all → "all" sentinel
        }
      } else {
        const alreadySolo = selected.length === 1 && selected[0] === v;
        next = alreadySolo ? [] : [v];
      }
      setSelected(next);
      data.selectedValues = next;
      void processGraph(data.id);
    },
    [selected, multiSelect, uniqueVals.length, data],
  );

  const changeColumn = useCallback(
    (next: string) => {
      setColumn(next);
      data.selectedColumn = next;
      // A new column's values are unrelated to the old selection.
      setSelected([]);
      data.selectedValues = [];
      void processGraph(data.id);
    },
    [data],
  );

  const toggleMultiSelect = useCallback(() => {
    const next = !multiSelect;
    setMultiSelect(next);
    data.multiSelect = next;
  }, [multiSelect, data]);

  const hasFrame = columns.length > 0;
  const allSelected = selected.length === 0;
  const selCount = allSelected ? uniqueVals.length : selected.length;

  return (
    <NodeShell node={data} emit={emit} className={widthClass(uniqueVals, data.cachedColumnType)}>
      <InlineInputs node={data} emit={emit} />
      <div className="solenoid-node__collapsed-only slicer-node__summary">
        {!hasFrame ? "No frame" : uniqueVals.length === 0 ? "No values" : `${selCount} of ${uniqueVals.length}`}
      </div>
      {!collapsed && <div className="slicer-node">
        <div className="slicer-node__toolbar">
          {hasFrame ? (
            <ArgSelect
              value={activeColumn}
              onChange={changeColumn}
              options={columns.map((c) => ({ value: c, label: c }))}
            />
          ) : (
            <span className="slicer-node__count">No frame</span>
          )}
          <button
            className={`slicer-node__multiselect${multiSelect ? " slicer-node__multiselect--on" : ""}`}
            onClick={toggleMultiSelect}
            onPointerDown={stopDragStart}
            onMouseDown={(e) => e.stopPropagation()}
            title="Toggle multi-select"
          >
            multi
          </button>
        </div>
        {hasFrame && (
          <div className="slicer-node__subbar">
            <span className="slicer-node__count">
              {uniqueVals.length === 0 ? "No values" : `${selCount} / ${uniqueVals.length}`}
            </span>
          </div>
        )}
        <div
          className="slicer-node__values nowheel"
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {!hasFrame ? (
            <span className="slicer-node__empty">Wire a Frame to slice</span>
          ) : uniqueVals.length === 0 ? (
            <span className="slicer-node__empty">Column has no values to pick</span>
          ) : (
            uniqueVals.map((v) => (
              <button
                key={String(v)}
                className={`slicer-node__pill${isSelected(v) ? " slicer-node__pill--selected" : ""}`}
                title={slicerCellText(v, data.cachedColumnType)}
                onClick={() => toggleValue(v)}
              >
                {slicerCellText(v, data.cachedColumnType)}
              </button>
            ))
          )}
        </div>
      </div>}
    </NodeShell>
  );
}
