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
import { serialToJsDate, jsDateToSerial, formatDateSerial, DEFAULT_DATE_FORMAT } from "../nodes/date";
import { stopDragStart } from "../coarse";
import "./TimelineNode.css";

interface PeriodTile {
  key: string;
  label: string;
  group: string;
  start: number;
  end: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_DAY_TILES = 730;

const GRANULARITY_OPTS: { value: TimelineGranularity; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
];

function utcSerial(year: number, month: number, day: number): number {
  return Math.floor(jsDateToSerial(new Date(Date.UTC(year, month, day))));
}

function buildTiles(minSerial: number, maxSerial: number, granularity: TimelineGranularity): { tiles: PeriodTile[]; tooManyDays: boolean } {
  const minD = serialToJsDate(Math.floor(minSerial));
  const maxD = serialToJsDate(Math.floor(maxSerial));
  const y0 = minD.getUTCFullYear();
  const m0 = minD.getUTCMonth();
  const y1 = maxD.getUTCFullYear();
  const m1 = maxD.getUTCMonth();
  const tiles: PeriodTile[] = [];

  if (granularity === "year") {
    for (let y = y0; y <= y1; y++) {
      tiles.push({
        key: `${y}`,
        label: String(y),
        group: "",
        start: utcSerial(y, 0, 1),
        end: utcSerial(y, 11, 31) + 0.99999,
      });
    }
    return { tiles, tooManyDays: false };
  }

  if (granularity === "quarter") {
    let y = y0;
    let q = Math.floor(m0 / 3);
    const endQ = Math.floor(m1 / 3);
    while (y < y1 || (y === y1 && q <= endQ)) {
      const startM = q * 3;
      const lastDay = new Date(Date.UTC(y, startM + 3, 0)).getUTCDate();
      tiles.push({
        key: `${y}-Q${q + 1}`,
        label: `Q${q + 1}`,
        group: String(y),
        start: utcSerial(y, startM, 1),
        end: utcSerial(y, startM + 2, lastDay) + 0.99999,
      });
      q += 1;
      if (q > 3) { q = 0; y += 1; }
    }
    return { tiles, tooManyDays: false };
  }

  if (granularity === "month") {
    let y = y0;
    let m = m0;
    while (y < y1 || (y === y1 && m <= m1)) {
      const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      tiles.push({
        key: `${y}-${m}`,
        label: MONTHS[m],
        group: String(y),
        start: utcSerial(y, m, 1),
        end: utcSerial(y, m, lastDay) + 0.99999,
      });
      m += 1;
      if (m > 11) { m = 0; y += 1; }
    }
    return { tiles, tooManyDays: false };
  }

  const s0 = Math.floor(minSerial);
  const s1 = Math.floor(maxSerial);
  if (s1 - s0 + 1 > MAX_DAY_TILES) {
    return { tiles: [], tooManyDays: true };
  }
  for (let s = s0; s <= s1; s++) {
    const d = serialToJsDate(s);
    tiles.push({
      key: `${s}`,
      label: String(d.getUTCDate()),
      group: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
      start: s,
      end: s + 0.99999,
    });
  }
  return { tiles, tooManyDays: false };
}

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

  const { tiles, tooManyDays } = useMemo(
    () => (hasRange ? buildTiles(minDate, maxDate, granularity) : { tiles: [], tooManyDays: false }),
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
            ) : tooManyDays ? (
              <span className="timeline-node__empty">Switch to Month, Quarter, or Year for ranges over 2 years</span>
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
