// [[B11]] maximalMerge
import { isUnitCell, type UnitCell } from "../unitValue";
import { dimEqual, fcUnitToUnit } from "../dimension";
import { displayMagnitudeOf } from "../unitBridge";
import { annotationForValue, unwrapUnitCells } from "./valueDisplayFormat";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { dashboardStore } from "../dashboardStore";
import { refreshAllConnections } from "../connectionStore";
import { RefreshIcon } from "./RefreshIcon";
import { cableValueStore } from "../cableValueStore";
import { appThemeStore } from "../appTheme";
import { getOwningEditor } from "../activeGraph";
import { flyToNode, flyToNodeAndFlash } from "../flyToNode";
import { isSolError, ERROR_EXPLANATIONS, type SolError } from "../errorValue";
import { errorTip } from "./ErrorChip";
import { notifyGraphChanged } from "../process";
import { resolveColor } from "../palette";
import { boxTintVars } from "./boxTint";
import { DashboardNode } from "../nodeClasses";
import type { BoxStyle } from "../nodes/dashboard";
import { isChartValue, stacksRecords } from "../chartValue";
import { isMermaidValue } from "../mermaidValue";
import { isSvgValue } from "../svgValue";
import { isImageValue } from "../imageValue";
import { isBox, removeBox as withoutBox, renameBox as withRename, type BoardLayout, type BoardGroup, type BoardNode, type BoardPath } from "../dashboardLayout";
import { installTouchScrollChain } from "../touchScrollChain";
import { InlineRefValue, refPreview, useRefAnnotation } from "./inlineRefDisplay";
import { prefersReducedMotion } from "../coarse";
import { FrameCards } from "./FrameCards";
import { isFrameValue } from "../frame";
import { describeTilesOf } from "../describeProfile";
import { formatScalar } from "./format";
import { commitDashboardLayout } from "./DashboardNode";
import { SwatchGrid } from "./SwatchGrid";
import { CloseIcon } from "./CloseIcon";
import { FocusIcon, TableIcon, Maximize2Icon, Minimize2Icon, PencilIcon, GripIcon, LockIcon, UnlockIcon, EyeIcon, EyeOffIcon, FrameIcon, AlignLeftIcon, AlignCenterIcon } from "./Icons";
import { useBoardEditing } from "./DashboardEditing";
import { useEscapeToClose } from "./useEscapeToClose";
import { useCoversCanvas } from "./useCoversCanvas";
import { useEscapeLayer } from "./escapeLayers";
import { useDismissOnOutside } from "./useDismissOnOutside";
import "./Markdown.css";
import "./ReportOverlay.css";
import "./DashboardOverlay.css";
import { isEnter } from "../enterKey";
import { SearchField } from "./SearchField";
import { pushNotice } from "../noticeStore";
import { boxFilterKind, boxFilterCount } from "./boxFilter";
import { recordFilterTarget, setRecordQuery } from "./recordNav";

/** How a box takes its height when no one has set it: a tile (a number, a KPI) and a figure (a chart, a diagram, a
 *  picture) a set default the figure fills, a stack of records (or Describe's profile tiles) a taller one it scrolls, a bar (a Controls panel) its
 *  content's, and anything else (a table, a document, text) its content's between a tile's height and a cap past which
 *  it scrolls. */
export type BoxKind = "tile" | "figure" | "stack" | "flow" | "bar";

/** A lone number, a unit's amount included ($697,500): a box draws it as one figure that scales to fit. */
const isAmount = (value: unknown): value is number | UnitCell => typeof value === "number" || isUnitCell(value);

export function boxKind(value: unknown): BoxKind {
  if (value === undefined || value === null || isAmount(value) || typeof value === "boolean" || isSolError(value)) return "tile";
  if (typeof value === "string") return value.length <= 24 ? "tile" : "flow";
  if (isChartValue(value)) {
    if (value.op === "controls") return "bar";
    if (value.op === "kpi" || value.op === "scale") return "tile";
    return stacksRecords(value) ? "stack" : "figure";
  }
  if (isMermaidValue(value) || isSvgValue(value) || isImageValue(value)) return "figure";
  if (isFrameValue(value) && describeTilesOf(value)) return "stack";
  return "flow";
}

/** A box narrower than this shows its Filter as a magnifier until tapped. */
const EMPTY_BOARD: BoardLayout = { dir: "col", items: [] };
const BOX_NARROW = { selector: ".dashboard-box", px: 380 };

/** A Record or Cards box's Filter narrows its records on the core, as the popup's does; it clears when the box goes
 *  (the board closing, another box expanded). */
function RecordQuery({ sourceId, query }: { sourceId: string; query: string }) {
  const target = recordFilterTarget(sourceId);
  useEffect(() => { if (target) void setRecordQuery(target, query); }, [target, query]);
  useEffect(() => () => { if (target) void setRecordQuery(target, ""); }, [target]);
  return null;
}

/** The board's motion window: every box's content animates within it, all at once (DashboardOverlay.css § Motion). */
const COUNT_MS = 900;

/** A number as the box's figure, counting up to its value when it appears and from the old value to a new one,
 *  formatted every frame as the box shows it. A date never counts: the days in between mean nothing. */
function CountUp({ nodeId, refKey, value: given }: { nodeId: string; refKey: string; value: number | UnitCell }) {
  // An amount counts up in the unit it shows in, and is written with that unit.
  const ann = annotationForValue(given, useRefAnnotation(nodeId, refKey));
  // With no annotation an amount counts in its own display unit (0 °C up, not 0 K; kilometres, not metres) and each frame
  // is written as that amount, never as its text.
  const unit = typeof given !== "number" && !ann && given.display ? fcUnitToUnit(given.display) : null;
  const shownUnit = unit && typeof given !== "number" && dimEqual(unit.dim, given.dim) ? unit : null;
  const value = typeof given === "number" ? given : ann ? unwrapUnitCells(given, ann) as number : shownUnit ? displayMagnitudeOf(given) : given.value;
  const preview = (n: number) => (typeof given === "number" || ann
    ? refPreview(n, ann)
    : refPreview(n === value ? given : { ...given, value: shownUnit ? n * shownUnit.scale + (shownUnit.offset ?? 0) : n }, undefined));
  const still = prefersReducedMotion();
  const [shown, setShown] = useState(still ? value : 0);
  const from = useRef(still ? value : 0);
  useEffect(() => {
    if (still) { from.current = value; setShown(value); return; }
    const start = from.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / COUNT_MS);
      const v = k < 1 ? start + (value - start) * (1 - (1 - k) ** 4) : value;
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, still]);
  // Unformatted, a passing value would print every float digit; it keeps the decimals its final value shows.
  const final = preview(value);
  const places = ((typeof given === "number" ? formatScalar(value) : final).split(".")[1] ?? "").replace(/\D.*/, "").length;
  const v = shown === value || ann ? shown : Math.round(shown * 10 ** places) / 10 ** places;
  // The final value's length, so a phone's half box can size the figure to fit while it counts.
  return <span className="solenoid-ref-inline" style={{ "--chars": final.length } as CSSProperties}>{preview(v)}</span>;
}

/** A box small enough to share a phone's row: a lone value, short text, or a widget figure (a KPI card or a gauge). */
function isCompact(value: unknown): boolean {
  if (value === undefined || value === null || isAmount(value) || typeof value === "boolean") return true;
  if (typeof value === "string") return value.length <= 24;
  return isChartValue(value) && (value.op === "kpi" || value.op === "scale");
}

/** The boxes that pair up two to a row on a phone: neighbors in reading order, both compact. A lone one keeps the row. */
function halfWidth(names: string[], compact: (name: string) => boolean): Set<string> {
  const half = new Set<string>();
  for (let i = 0; i + 1 < names.length; i++) {
    if (compact(names[i]) && compact(names[i + 1])) { half.add(names[i]).add(names[i + 1]); i++; }
  }
  return half;
}

/** An error as the box's figure: its code, what went wrong, and a way to the node that caused it. */
function BoxError({ err }: { err: SolError }) {
  const origin = err.origin;
  return (
    <div className="dashboard-box__error" title={errorTip(err)}>
      <span className="solenoid-ref-inline solenoid-ref-inline--error">{err.code}</span>
      <span className="dashboard-box__errmsg">{err.message || ERROR_EXPLANATIONS[err.code]}</span>
      {origin && (
        <button type="button" className="dashboard-box__errlink" onClick={() => { dashboardStore.close(); flyToNodeAndFlash(origin.nodeId); }}>
          Caused by {origin.nodeName}
        </button>
      )}
    </div>
  );
}

function BoxMenu({ color, cards, onCards, expanded, onExpand, onLocate, onColor, onRename, onRemove, style, onStyle }: {
  color?: string;
  /** The box's look, and a change to it. */
  style: BoxStyle;
  onStyle: (next: BoxStyle) => void;
  /** Present only on a box holding a Frame: whether it shows as cards, and the switch. */
  cards?: boolean;
  onCards?: () => void;
  /** The box is the one shown alone, so the item leads back to the board. */
  expanded?: boolean;
  onExpand: () => void;
  onLocate?: () => void;
  onColor: (slot: string | null) => void;
  onRename: () => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, () => setOpen(false), [btn, pop]);
  useEscapeLayer(open, () => setOpen(false));
  const act = (f: () => void) => () => { setOpen(false); f(); };
  const r = open ? btn.current?.getBoundingClientRect() : undefined;
  return (
    <span className="dashboard-box__menu">
      <button ref={btn} type="button" className="dashboard-box__dots" aria-label="Box actions" title="Box actions" onClick={() => setOpen((o) => !o)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {open && r && createPortal(
        <div ref={pop} className="dashboard-box__pop" style={{ top: r.bottom + 4, right: window.innerWidth - r.right }} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" className="dashboard-box__item" onClick={act(onExpand)}>
            {expanded ? <><Minimize2Icon size={14} />Back to Board</> : <><Maximize2Icon size={14} />Expand</>}
          </button>
          {onLocate && <button type="button" className="dashboard-box__item" onClick={act(onLocate)}><FocusIcon size={14} />Show on Canvas</button>}
          {onCards && <button type="button" className="dashboard-box__item" onClick={act(onCards)}><TableIcon size={14} />{cards ? "Show as Table" : "Show as Cards"}</button>}
          <div className="dashboard-box__swatches">
            <SwatchGrid value={color} onPick={(slot) => { setOpen(false); onColor(slot); }} />
            {color && <button type="button" className="dashboard-box__item" onClick={act(() => onColor(null))}>No Color</button>}
          </div>
          <button type="button" className="dashboard-box__item" onClick={act(() => onStyle(style.label === false ? { ...style, label: undefined } : { ...style, label: false }))}>
            {style.label === false ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />}{style.label === false ? "Show Label" : "Hide Label"}
          </button>
          <button type="button" className="dashboard-box__item" onClick={act(() => onStyle(style.frame === false ? { ...style, frame: undefined } : { ...style, frame: false }))}>
            <FrameIcon size={14} />{style.frame === false ? "Show Frame" : "Hide Frame"}
          </button>
          <button type="button" className="dashboard-box__item" onClick={act(() => onStyle(style.align === "left" ? { ...style, align: undefined } : { ...style, align: "left" }))}>
            {style.align === "left" ? <AlignCenterIcon size={14} /> : <AlignLeftIcon size={14} />}{style.align === "left" ? "Align Center" : "Align Left"}
          </button>
          <button type="button" className="dashboard-box__item" onClick={act(onRename)}><PencilIcon size={14} />Rename</button>
          <button type="button" className="dashboard-box__item dashboard-box__item--danger" onClick={act(onRemove)}><CloseIcon size={14} />Remove</button>
        </div>,
        document.body,
      )}
    </span>
  );
}

/** `embedded` draws one board in place (the site's surfaces section): its node rather than the open one, in the page
 *  rather than over the canvas, locked, with no close, Escape or canvas cover. */
export function DashboardOverlay({ embedded }: { embedded?: string } = {}) {
  const openId = useSyncExternalStore(dashboardStore.subscribe, dashboardStore.openNodeId);
  const nodeId = embedded ?? openId;
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const found = nodeId ? getOwningEditor(nodeId)?.getNode(nodeId) : undefined;
  const node = found instanceof DashboardNode ? found : undefined;

  const gridRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // Each box's Filter, by name; the board starts unfiltered.
  const [queries, setQueries] = useState<Record<string, string>>({});
  // The content's motion plays inside this window only, so a chart rebuilt by a later recompute does not replay it.
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    if (!nodeId) return;
    setIntro(true);
    const t = setTimeout(() => setIntro(false), COUNT_MS + 250);
    return () => clearTimeout(t);
  }, [nodeId, focus]);

  useEffect(() => { setFocus(null); setRenaming(null); setQueries({}); }, [nodeId]);
  // Arranging runs on the live board: a draft shows while a pointer is down and lands as one commit.
  const arrange = useBoardEditing(gridRef, node?.board ?? EMPTY_BOARD, (next) => { if (node) void commitDashboardLayout(node, next); });
  useEscapeLayer(!!renaming, () => setRenaming(null));
  useEscapeLayer(!!focus, () => setFocus(null));
  useEscapeToClose(() => dashboardStore.close(), !!node && !embedded);
  // A covered canvas stops painting, a drill-in's included.
  useCoversCanvas(!!node && !embedded, () => dashboardStore.close());
  const hasGrid = !!node && node.board.items.length > 0;
  useEffect(() => (hasGrid && gridRef.current ? installTouchScrollChain(gridRef.current) : undefined), [hasGrid, node]);
  // On a phone the board opens under the app's accent bar, which stays: its height holds the notch inset, so it is measured.
  useEffect(() => {
    if (!node || embedded) return;
    const root = document.documentElement;
    const place = () => root.style.setProperty("--dash-top", `${document.querySelector(".solenoid-menubar")?.getBoundingClientRect().bottom ?? 0}px`);
    place();
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("resize", place); root.style.removeProperty("--dash-top"); };
  }, [node]);
  if (!node) return null;

  const board: BoardLayout = arrange.shown;
  // The handles show unless the board is locked or one box is shown alone; a phone stacks the boxes, so it has none.
  const editable = !node.boardLocked && !focus && !embedded;
  function toggleLock() {
    if (!node) return;
    node.boardLocked = !node.boardLocked;
    node.edited();
    notifyGraphChanged();
    cableValueStore.bump();
  }
  const names = node.refKeys();
  const mode = appThemeStore.getMode();
  const tint = (name: string): CSSProperties | undefined => {
    const slot = node.boxColors[name];
    return slot ? boxTintVars(resolveColor(slot), mode) : undefined;
  };
  const sourceOf = (name: string) => getOwningEditor(node.id)?.getConnections().find((c) => c.target === node.id && c.targetInput === name)?.source;

  /** A new name a box can take: not blank, and not another box's, ignoring case. */
  async function renameBox(from: string, raw: string) {
    setRenaming(null);
    const to = raw.trim();
    if (!node || !to || to === from) return;
    const taken = names.find((n) => n !== from && n.toLowerCase() === to.toLowerCase());
    if (taken !== undefined) { pushNotice(`This dashboard already has a box named ${taken}`); return; }
    await commitDashboardLayout(node, withRename(board, from, to), new Map([[to, from]]));
  }

  async function removeBox(name: string) {
    if (!node) return;
    await commitDashboardLayout(node, withoutBox(board, name));
  }

  function setColor(name: string, slot: string | null) {
    if (!node) return;
    if (slot) node.boxColors = { ...node.boxColors, [name]: slot };
    else { const { [name]: _gone, ...rest } = node.boxColors; node.boxColors = rest; }
    node.edited();
    notifyGraphChanged();
    cableValueStore.bump();
  }

  function toggleCards(name: string) {
    if (!node) return;
    if (node.boxViews[name]) { const { [name]: _gone, ...rest } = node.boxViews; node.boxViews = rest; }
    else node.boxViews = { ...node.boxViews, [name]: "cards" };
    node.edited();
    notifyGraphChanged();
    cableValueStore.bump();
  }

  function setStyle(name: string, next: BoxStyle) {
    if (!node) return;
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as BoxStyle;
    if (Object.keys(kept).length) node.boxStyles = { ...node.boxStyles, [name]: kept };
    else { const { [name]: _gone, ...rest } = node.boxStyles; node.boxStyles = rest; }
    node.edited();
    notifyGraphChanged();
    cableValueStore.bump();
  }

  const half = focus ? new Set<string>() : halfWidth(names, (n) => isCompact(node.refValue(n)));

  /** One box: its label row (name, Filter, menu) over its value, at its own height or its kind's. */
  const renderBox = (name: string, sized = false, held = false) => {
    const source = sourceOf(name);
    const value = node.refValue(name);
    const kind = boxKind(value);
    const asCards = !!node.boxViews[name] && isFrameValue(value);
    const filterKind = boxFilterKind(value, source);
    const query = filterKind ? queries[name] ?? "" : "";
    const setQuery = (q: string) => setQueries((all) => ({ ...all, [name]: q }));
    const edge = arrange.edge;
    const style: BoxStyle = node.boxStyles[name] ?? {};
    return (
      <section
        key={name}
        data-name={name}
        className={`dashboard-box dashboard-box--${asCards ? "flow" : kind}${sized ? " dashboard-box--sized" : ""}${held ? " dashboard-box--held" : ""}${arrange.drag?.name === name ? " dashboard-box--dragging" : ""}${edge?.lit.includes(name) ? " dashboard-box--edge-lit" : ""}${style.label === false ? " dashboard-box--nolabel" : ""}${style.frame === false ? " dashboard-box--noframe" : ""}${style.align === "left" ? " dashboard-box--left" : ""}${node.boxColors[name] ? " dashboard-box--tinted" : ""}${half.has(name) ? " dashboard-box--half" : ""}`}
        style={tint(name)}
      >
        <div className="dashboard-box__label" onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest("button, input, .dashboard-box__grip")) setFocus(focus ? null : name); }}>
          {editable && (
            <span className="dashboard-box__grip" title="Move box" onPointerDown={(e) => arrange.grip(name, e)}><GripIcon size={14} /></span>
          )}
          {renaming === name ? (
            <input
              className="dashboard-box__rename"
              defaultValue={name}
              autoFocus
              spellCheck={false}
              aria-label="Box name"
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
              onBlur={(e) => { if (renaming === name) void renameBox(name, e.currentTarget.value); }}
            />
          ) : <span className="dashboard-box__name">{name}</span>}
          {filterKind && (
            <SearchField
              collapsible
              within={BOX_NARROW}
              className="dashboard-box__filter"
              value={query}
              onChange={setQuery}
              placeholder="Filter"
              label={filterKind === "records" ? "Filter records" : filterKind === "gantt" ? "Filter tasks" : "Filter rows"}
              count={boxFilterCount(filterKind, value, query, source)}
            />
          )}
          {filterKind === "records" && source && <RecordQuery sourceId={source} query={query} />}
          {!embedded && <BoxMenu
            color={node.boxColors[name]}
            cards={asCards}
            onCards={isFrameValue(value) ? () => toggleCards(name) : undefined}
            expanded={focus === name}
            onExpand={() => setFocus(focus === name ? null : name)}
            onLocate={source ? () => { dashboardStore.close(); flyToNode(source); } : undefined}
            onColor={(slot) => setColor(name, slot)}
            onRename={() => setRenaming(name)}
            onRemove={() => void removeBox(name)}
            style={style}
            onStyle={(next) => setStyle(name, next)}
          />}
        </div>
        <div className="dashboard-box__value sol-md" style={typeof value === "string" ? { "--chars": value.length } as CSSProperties : undefined}>
          {value === undefined
            ? <span className="dashboard-box__hint">—</span>
            : isSolError(value)
              ? <BoxError err={value} />
            : isAmount(value)
              ? <CountUp nodeId={node.id} refKey={name} value={value} />
            : asCards && isFrameValue(value)
              ? <FrameCards frame={value} query={query} />
              : <InlineRefValue nodeId={node.id} refKey={name} rich fill query={filterKind === "records" ? undefined : query} />}
        </div>
        {editable && (
          <div className="dashboard-box__edge" title="Box height"
            onPointerDown={(e) => arrange.boxEdge(name, e)} onDoubleClick={() => arrange.boxEdgeReset(name)} />
        )}
      </section>
    );
  };

  /** An item of a group in its cell: the cell carries the item's size as its group reads it (`dashboardLayout.ts`) and
   *  the handles on its edges; a group draws its own items inside. */
  /** `squeeze`: the group is held to a height a person set, so an item stretched to fill it may shrink to the floor. */
  const renderItem = (item: BoardNode, path: BoardPath, group: BoardGroup, squeeze = false): ReactNode => {
    const i = path[path.length - 1];
    const inRow = group.dir === "row";
    const last = i === group.items.length - 1;
    const ownH = item.h !== undefined && !(inRow && group.snap) ? item.h : undefined;
    const fills = inRow || (last && ownH === undefined);
    const held = ownH !== undefined || (squeeze && fills);
    const ownW = !inRow && !group.snap && item.w !== undefined ? item.w : undefined;
    const style: CSSProperties = {
      ...(inRow ? { flexGrow: item.w ?? 1 } : null),
      ...(ownH !== undefined ? { height: ownH } : null),
      ...(ownW !== undefined ? { width: `${ownW * 100}%` } : null),
    };
    return (
      <div key={isBox(item) ? item.box : `g${i}`} data-path={path.join(".")} style={style}
        className={`dashboard-cell${ownH !== undefined ? " dashboard-cell--sized" : ""}${ownW !== undefined ? " dashboard-cell--narrow" : ""}${!inRow && last && ownH === undefined ? " dashboard-cell--fill" : ""}`}>
        {isBox(item)
          ? renderBox(item.box, ownH !== undefined, held)
          : (
            <div className={`dashboard-group dashboard-group--${item.dir}${item.snap ? " dashboard-group--snap" : ""}`}>
              {item.items.map((x, j) => renderItem(x, [...path, j], item, held))}
            </div>
          )}
        {editable && inRow && !last && (
          <div className="dashboard-gap" title="Width" onPointerDown={(e) => arrange.gap(path.slice(0, -1), i, e)} />
        )}
        {editable && !inRow && !group.snap && (
          <div className="dashboard-share" title="Width" onPointerDown={(e) => arrange.share(path, e)} onDoubleClick={() => arrange.shareReset(path)} />
        )}
      </div>
    );
  };

  return (
    <div className={`dashboard-overlay${embedded ? " dashboard-overlay--embedded" : ""}${intro ? " dashboard-overlay--intro" : ""}`} onPointerDown={(e) => e.stopPropagation()}>
      {arrange.drag && <div className="dashboard-ghost" style={{ left: arrange.drag.x + 12, top: arrange.drag.y + 12 }}>{arrange.drag.name}</div>}
      <div className="report-header">
        <span className="report-title">
          {node.label?.trim() || "Dashboard"}
          {focus && <span className="dashboard-crumb"> › {focus}</span>}
        </span>
        <div className="report-header-actions">
          {focus && (
            <button type="button" className="report-close" onClick={() => setFocus(null)} title="Back to the board (Esc)" aria-label="Back to the board">
              <Minimize2Icon size={16} />
            </button>
          )}
          {!focus && !embedded && board.items.length > 0 && (
            <button type="button" className={`report-close dashboard-lock${node.boardLocked ? " dashboard-lock--on" : ""}`} onClick={toggleLock}
              title={node.boardLocked ? "Unlock the layout" : "Lock the layout"} aria-label={node.boardLocked ? "Unlock the layout" : "Lock the layout"} aria-pressed={node.boardLocked}>
              {node.boardLocked ? <LockIcon size={14} /> : <UnlockIcon size={14} />}
            </button>
          )}
          {!embedded && (
            <>
              <button type="button" className="report-close" onClick={() => void refreshAllConnections()} title="Refresh all connections" aria-label="Refresh all connections">
                <RefreshIcon size={14} />
              </button>
              <button className="report-close" onClick={() => dashboardStore.close()} title="Close (Esc)" aria-label="Close">
                <CloseIcon size={16} />
              </button>
            </>
          )}
        </div>
      </div>
      {board.items.length === 0 ? (
        <div className="dashboard-empty">No boxes yet</div>
      ) : focus ? (
        <div ref={gridRef} className="dashboard-board dashboard-board--focus">{renderBox(focus)}</div>
      ) : (
        <div ref={gridRef} data-path="" className={`dashboard-board dashboard-group dashboard-group--col${editable ? " dashboard-board--editable" : ""}`}>
          {board.items.map((item, i) => renderItem(item, [i], board))}
          {arrange.drag?.marker && (() => {
            const { outline, ...at } = arrange.drag.marker;
            return <div className={`dashboard-drop${outline ? " dashboard-drop--outline" : ""}`} style={at} />;
          })()}
        </div>
      )}
    </div>
  );
}
