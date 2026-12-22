import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { TimelineNode, type TimelineGranularity } from "../nodes/control";
import { NodeShell, ArgSelect, type NodeProps } from "./nodeKit";
import { InlineInputs } from "./inlineInput";
import { MeasuredSocketRow } from "./NodeSocket";
import { nodeDisplayName } from "../catalogUtils";
import { FrameDisplay } from "./FrameDisplay";
import { previewed } from "../listPreview";
import { collapseStore } from "../collapseStore";
import { processGraph } from "../process";
import { scheduleAutosave } from "../persistence";
import { formatDateSerial, DEFAULT_DATE_FORMAT } from "../nodes/date";
import { buildTiles, type PeriodTile } from "../timelineTiles";
import { stopDragStart } from "../coarse";
import "./TimelineNode.css";

const GRANULARITY_OPTS: { value: TimelineGranularity; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
];

function rangeLabel(start: number | null, end: number | null): string {
  if (start == null && end == null) return "All dates";
  const a = start != null ? formatDateSerial(Math.floor(start), DEFAULT_DATE_FORMAT) : "…";
  const b = end != null ? formatDateSerial(Math.floor(end), DEFAULT_DATE_FORMAT) : "…";
  return a === b ? a : `${a} to ${b}`;
}

export function TimelineComponent({ data, emit }: NodeProps<TimelineNode>) {
  const [column, setColumn] = useState(data.selectedColumn);
  const [granularity, setGranularity] = useState<TimelineGranularity>(data.granularity);
  const [startDate, setStartDate] = useState<number | null>(data.startDate);
  const [endDate, setEndDate] = useState<number | null>(data.endDate);
  const [dragAnchor, setDragAnchor] = useState<number | null>(null);
  const [dragHover, setDragHover] = useState<number | null>(null);
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));

  const dateCols = data.cachedDateColumns;
  const activeColumn = column && dateCols.includes(column) ? column : dateCols[0] ?? "";
  const minDate = data.cachedMinDate;
  const maxDate = data.cachedMaxDate;
  const hasRange = minDate != null && maxDate != null && Number.isFinite(minDate) && Number.isFinite(maxDate);

  const { tiles, refusal } = useMemo(
    () => (hasRange ? buildTiles(minDate, maxDate, granularity) : { tiles: [], refusal: undefined }),
    [hasRange, minDate, maxDate, granularity],
  );

  const commitRange = useCallback(
    (nextStart: number | null, nextEnd: number | null) => {
      setStartDate(nextStart);
      setEndDate(nextEnd);
      data.startDate = nextStart;
      data.endDate = nextEnd;
      void processGraph(data.id);
    },
    [data],
  );

  const dragStateRef = useRef<{ anchor: number; hover: number } | null>(null);

  useEffect(() => {
    if (dragAnchor == null) return;
    const finish = () => {
      const st = dragStateRef.current;
      dragStateRef.current = null;
      setDragAnchor(null);
      setDragHover(null);
      if (!st || tiles.length === 0) return;
      const lo = Math.min(st.anchor, st.hover);
      const hi = Math.max(st.anchor, st.hover);
      const nextStart = tiles[lo].start;
      const nextEnd = tiles[hi].end;
      // Clicking the already-selected single tile clears the filter, matching Slicer.
      if (lo === hi && startDate === nextStart && endDate === nextEnd) {
        commitRange(null, null);
      } else {
        commitRange(nextStart, nextEnd);
      }
    };
    // A touch that turns into scrolling the strip cancels the press, and picks nothing.
    const cancel = () => {
      dragStateRef.current = null;
      setDragAnchor(null);
      setDragHover(null);
    };
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [dragAnchor, tiles, startDate, endDate, commitRange]);

  const changeColumn = useCallback(
    (next: string) => {
      setColumn(next);
      data.selectedColumn = next;
      commitRange(null, null);
    },
    [data, commitRange],
  );

  const changeGranularity = useCallback(
    (next: TimelineGranularity) => {
      setGranularity(next);
      data.granularity = next;
      scheduleAutosave();
    },
    [data],
  );

  const activeStart = dragAnchor != null && dragHover != null && tiles.length > 0
    ? tiles[Math.min(dragAnchor, dragHover)].start
    : startDate;
  const activeEnd = dragAnchor != null && dragHover != null && tiles.length > 0
    ? tiles[Math.max(dragAnchor, dragHover)].end
    : endDate;

  const isTileSelected = (t: PeriodTile) => {
    if (activeStart == null && activeEnd == null) return false;
    return (activeStart == null || t.end >= activeStart) && (activeEnd == null || t.start <= activeEnd);
  };

  const summary = !dateCols.length ? "No date column" : rangeLabel(startDate, endDate);

  return (
    <NodeShell node={data} emit={emit} className="solenoid-node--timeline" hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      <div className="solenoid-node__collapsed-only timeline-node__summary">
        {summary}
      </div>
      {!collapsed && !dateCols.length && <div className="timeline-node__empty">No date column</div>}
      {!collapsed && dateCols.length > 0 && (
        <div className="timeline-node">
          <div className="timeline-node__toolbar">
            <ArgSelect
              value={activeColumn}
              onChange={changeColumn}
              options={dateCols.map((c) => ({ value: c, label: c }))}
            />
          </div>
          <div className="timeline-node__granularity">
            <div
              className="timeline-node__seg"
              onPointerDown={stopDragStart}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {GRANULARITY_OPTS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`timeline-node__seg-btn${granularity === opt.value ? " timeline-node__seg-btn--on" : ""}`}
                  onClick={() => changeGranularity(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="timeline-node__rangebar">
            <span className="timeline-node__range">{rangeLabel(activeStart, activeEnd)}</span>
            {(startDate != null || endDate != null) && (
              <button
                className="timeline-node__clear"
                onClick={() => commitRange(null, null)}
                onPointerDown={stopDragStart}
                onMouseDown={(e) => e.stopPropagation()}
                title="Clear date filter"
              >
                Clear
              </button>
            )}
          </div>
          <div
            className="timeline-node__strip nodrag nowheel"
            onPointerDown={stopDragStart}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {!hasRange ? (
              <span className="timeline-node__empty">Column has no dates</span>
            ) : refusal ? (
              <span className="timeline-node__empty">{refusal}</span>
            ) : (
              tiles.map((t, i) => {
                const showGroup = t.group !== "" && (i === 0 || tiles[i - 1].group !== t.group);
                return (
                  <div key={t.key} className="timeline-node__cell">
                    {t.group !== "" && (
                      <div className="timeline-node__group">{showGroup ? t.group : ""}</div>
                    )}
                    <button
                      type="button"
                      className={`timeline-node__tile${isTileSelected(t) ? " timeline-node__tile--selected" : ""}`}
                      title={t.group ? `${t.label} ${t.group}` : t.label}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (e.button !== 0) return;
                        dragStateRef.current = { anchor: i, hover: i };
                        setDragAnchor(i);
                        setDragHover(i);
                      }}
                      onClick={(e) => {
                        // A keyboard press (Enter, Space) has no pointer behind it.
                        if (e.detail === 0) commitRange(t.start, t.end);
                      }}
                      onPointerEnter={() => {
                        if (dragStateRef.current) {
                          dragStateRef.current.hover = i;
                          setDragHover(i);
                        }
                      }}
                    >
                      {t.label}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
      <MeasuredSocketRow side="output" socketKey="result" nodeId={data.id} emit={emit} payload={data.outputs.result!.socket} hero>
        <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="mask" nodeId={data.id} emit={emit} payload={data.outputs.mask!.socket}>
        <span className="solenoid-node__io-label">Mask</span>
      </MeasuredSocketRow>
    </NodeShell>
  );
}
