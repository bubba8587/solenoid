// [[C100]] chartIsAValue
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSyncExternalStore } from "react";
import { chartPopup } from "../chartPopupStore";
import { appThemeStore } from "../appTheme";
import { formatAnnotationStore } from "../formatAnnotationStore";
import { ChartView, ChartFigure } from "./chartView";
import { facetHeight } from "./chartCore";
import { FullFigure } from "./figureRoom";
import { drillBack } from "./expandFigure";
import "./TablePopup.css"; // .cube-popup__crumbs
import { PopupSkeleton, useAfterPaint } from "./PopupSkeleton";
import { PopupShell, popupCardVars } from "./PopupShell";
import { clamp } from "../nodes/mathUtils";
import { recordNavTarget, recordFilterTarget, setRecordQuery, setRecordsShown, stepRecordRow } from "./recordNav";
import { ganttMatching } from "./ganttFilter";
import { ladderTarget, applyLadderAction } from "./ladderNav";
import { controlsTarget, applyControlAction } from "./controlsNav";
import type { ControlAction } from "./ControlsView";
import type { LadderAction } from "../nodes/ladderOps";
import { ganttSvg, type GanttPayload } from "@solenoid/gantt-layout";
import { holdsRecordsBack, stacksRecords } from "../chartValue";
import { boardFullHeight } from "./locationBoardLayout";

const MAX_W = 1000;
const MAX_H = 380;
const MAX_H_GANTT = 680;
const MARGIN_X = 32;
const CHROME_Y = 32 /* overlay margin */ + 38 /* header */ + 32 /* chart padding */;

function chartSize(maxH = MAX_H) {
  const w = clamp(window.innerWidth - MARGIN_X - 32, 200, MAX_W);
  const h = clamp(window.innerHeight - CHROME_Y, 140, maxH);
  return { w, h };
}
/** A facet panel's height in the popup, which scrolls through more rows than it holds. */
const FACET_PANEL_H = 130;
/** How many records the popup draws, and how many more each press of its button adds. */
const RECORDS_PAGE = 300;
const FIG_PAD = 16;    // the figure region's inline padding, each side
const CARD_CHROME = 40; // header height + the card's own top/bottom border

const matchCount = (n: number | null) => (n === null ? undefined : `${n} ${n === 1 ? "match" : "matches"}`);

export function ChartPopup() {
  const state = useSyncExternalStore(chartPopup.subscribe, chartPopup.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  useSyncExternalStore(formatAnnotationStore.subscribe, formatAnnotationStore.version);
  const fontScale = state?.pinNodeId
    ? formatAnnotationStore.getForNode(state.pinNodeId)?.chartFontScale
    : undefined;
  const figRef = useRef<HTMLDivElement>(null);
  const [{ w, h }, setFig] = useState(chartSize);
  const painted = useAfterPaint(state ? `${state.pinNodeId ?? ""}|${state.title}` : null);
  useLayoutEffect(() => {
    const el = figRef.current;
    if (!el) return;
    const measure = () => {
      const mw = Math.max(160, el.clientWidth - FIG_PAD * 2);
      const mh = Math.max(120, el.clientHeight - FIG_PAD * 2);
      setFig((prev) => (prev.w === mw && prev.h === mh ? prev : { w: mw, h: mh }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [state, painted]);

  // One value per opened chart, so a resize doesn't hand the figure a new value and redraw a heavy one.
  const shown = state?.value;
  const figValue = useMemo(() => shown && {
    ...shown,
    title: undefined,
    options: shown.options ? { ...shown.options, title: undefined } : shown.options,
  }, [shown]);

  // The header's Filter: a Record or Cards figure narrows its records on the core, a Gantt its task rows here. It lives
  // while the popup shows this figure and clears when it closes.
  const filterId = state?.value?.op === "record" && state.pinNodeId ? recordFilterTarget(state.pinNodeId) : null;
  const [query, setQuery] = useState("");
  const filterKey = state ? `${state.pinNodeId ?? ""}|${state.title}` : null;
  useEffect(() => {
    setQuery("");
    if (!filterId) return;
    return () => { void setRecordQuery(filterId, ""); };
  }, [filterId, filterKey]);
  // The popup draws more records than a card, and the button under them draws more again; the card gets its own number
  // back when it closes.
  const shownCount = useRef(RECORDS_PAGE);
  const showRecords = (count: number) => {
    if (!filterId) return;
    shownCount.current = count;
    void setRecordsShown(filterId, count).then((fresh) => {
      if (fresh && recordFilterTarget(chartPopup.get()?.pinNodeId ?? "") === filterId) chartPopup.open({ ...chartPopup.get()!, value: fresh });
    });
  };
  const holdsBack = holdsRecordsBack(state?.value);
  useEffect(() => {
    if (!filterId) return;
    if (holdsBack) showRecords(RECORDS_PAGE);
    return () => { void setRecordsShown(filterId, null); };
  }, [filterId, filterKey]);
  const onFilter = (next: string) => {
    setQuery(next);
    if (!filterId || !state) return;
    const s = state;
    void setRecordQuery(filterId, next).then((fresh) => {
      if (fresh && chartPopup.get()?.pinNodeId === s.pinNodeId) chartPopup.open({ ...chartPopup.get()!, value: fresh });
    });
  };

  const ganttFiltered = useMemo(() => {
    const p = figValue?.op === "gantt" && figValue.payload?.kind === "gantt" ? (figValue.payload as GanttPayload) : null;
    return p && query.trim() ? ganttMatching(p, query) : null;
  }, [figValue, query]);
  const drawn = ganttFiltered && figValue ? { ...figValue, payload: ganttFiltered.payload } : figValue;

  // A hook before the early return. canvasKeyboard stands down under the overlay (modalGuard), so this is the only arrow handler.
  useEffect(() => {
    if (!state) return;
    const s = state;
    const rid = s.value?.op === "record" && s.pinNodeId ? recordNavTarget(s.pinNodeId) : null;
    if (!rid) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      void stepRecordRow(rid, e.key === "ArrowRight" ? 1 : -1).then((fresh) => {
        if (fresh) chartPopup.open({ ...s, value: fresh });
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state]);

  if (!state) return null;
  const isGantt = state.value?.op === "gantt";
  const ganttPayload = isGantt && state.value?.payload?.kind === "gantt" ? (state.value.payload as GanttPayload) : null;
  // A ladder grows downward like a Gantt, so it opens as tall.
  const isTall = isGantt || state.value?.op === "ladder";
  const initialCard = (() => { const f = chartSize(isTall ? MAX_H_GANTT : MAX_H); return { w: f.w + FIG_PAD * 2, h: f.h + FIG_PAD * 2 + CARD_CHROME }; })();
  const cardStyle = popupCardVars(state);
  const resizable = { min: isGantt ? { w: 520, h: 300 } : { w: 260, h: 200 }, initial: initialCard };
  // Open at once: the shell (at its final size, which it takes only on mount) and a skeleton paint first, and the
  // figure draws the frame after.
  if (!painted) {
    return (
      <PopupShell title={state.title} onClose={() => chartPopup.close()} cardStyle={cardStyle} resizable={resizable}>
        <PopupSkeleton />
      </PopupShell>
    );
  }

  const copySvg = ganttPayload
    ? () => {
        const svg = ganttSvg(ganttPayload, { width: Math.round(w) });
        void navigator.clipboard?.writeText(svg);
      }
    : null;

  const recordId = state.value?.op === "record" && state.pinNodeId ? recordNavTarget(state.pinNodeId) : null;
  const recordStep = recordId
    ? (delta: number) => {
        void stepRecordRow(recordId, delta).then((fresh) => {
          if (fresh) chartPopup.open({ ...state, value: fresh });
        });
      }
    : undefined;

  const controlsId = state.value?.op === "controls" && state.pinNodeId ? controlsTarget(state.pinNodeId) : null;
  const controlAct = controlsId
    ? async (a: ControlAction) => {
        const fresh = await applyControlAction(controlsId, a);
        if (fresh && chartPopup.get()?.pinNodeId === state.pinNodeId) chartPopup.open({ ...state, value: fresh });
      }
    : undefined;
  const ladderId = state.value?.op === "ladder" && state.pinNodeId ? ladderTarget(state.pinNodeId) : null;
  const ladderAct = ladderId
    ? (a: LadderAction) => {
        void applyLadderAction(ladderId, a).then((fresh) => {
          if (fresh) chartPopup.open({ ...state, value: fresh });
        });
      }
    : undefined;

  // A stack scrolls from its top, where centering would push its first rows out of reach.
  const facetH = facetHeight(figValue, w, FACET_PANEL_H);
  const board = figValue?.op === "locboard" && figValue.payload?.kind === "locboard" ? figValue.payload : null;
  const fullH = facetH ?? (board ? boardFullHeight(board, w, fontScale) : 0);
  const stacked = stacksRecords(figValue) || fullH > h;
  return (
    <PopupShell
      title={state.title}
      onClose={() => chartPopup.close()}
      onEscape={state.trail ? () => drillBack(state.trail!.length - 2) : undefined}
      cardStyle={cardStyle}
      filter={filterId || ganttPayload
        ? {
            value: query,
            onChange: onFilter,
            label: filterId ? "Filter records" : "Filter tasks",
            count: matchCount(ganttFiltered ? ganttFiltered.matches : figValue?.payload?.kind === "record" ? figValue.payload.total : null),
          }
        : undefined}
      headerExtra={state.series && <span className="table-popup__dims">{state.series.length} pts</span>}
      menuItems={copySvg ? [{ label: "Copy SVG", onClick: copySvg }] : []}
      pinNodeId={state.pinNodeId}
      resizable={resizable}
    >
      {state.trail && (
        <div className="cube-popup__crumbs">
          {state.trail.map((level, i, all) => (
            <span key={i}>
              {i > 0 && <span className="cube-popup__crumb-sep"> ▸ </span>}
              {i === all.length - 1
                ? <span className="cube-popup__crumb cube-popup__crumb--here">{level.label}</span>
                : <button type="button" className="cube-popup__crumb" onClick={() => drillBack(i)}>{level.label}</button>}
            </span>
          ))}
        </div>
      )}
      <div ref={figRef} className="sol-popup__scroll" style={stacked ? { padding: FIG_PAD, overflow: "auto" } : { padding: FIG_PAD, display: "flex", justifyContent: "center", alignItems: "center", overflow: "hidden" }}>
        <FullFigure.Provider value={true}>
        {drawn ? (
          <ChartFigure
            value={drawn}
            width={w}
            height={Math.max(h, fullH)}
            fontScale={fontScale}
            recordNav={recordStep}
            recordMore={filterId ? () => showRecords(shownCount.current + RECORDS_PAGE) : undefined}
            ladderAction={ladderAct}
            controlAction={controlAct}
            virtualize={isGantt}
          />
        ) : !state.series || state.series.length === 0 ? (
          <div style={{ color: "var(--text-dim, #888)", padding: 40 }}>No data</div>
        ) : (
          <ChartView
            op={state.op ?? "column"}
            series={state.series}
            labels={state.labels}
            width={w}
            height={h}
            axes={state.axes ?? true}
            signColors={state.signColors}
            opts={state.opts ? { ...state.opts, title: undefined } : undefined}
            fontScale={fontScale}
          />
        )}
        </FullFigure.Provider>
      </div>
    </PopupShell>
  );
}
