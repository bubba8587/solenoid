// [[C88]] collapsedGroupCard (mirrors the group readout), [[alert-node-alerts-hud#When it fires]]
import { useSyncExternalStore, useState, useRef, useEffect } from "react";
import { isMobile } from "../coarse";
import { pinStore } from "../pinStore";
import { registerChrome } from "../chromeToggle";
import { cableValueStore } from "../cableValueStore";
import { connectionVersionStore } from "../graphSignals";
import { flyToNode } from "../flyToNode";
import { nodeDisplayName } from "../catalogUtils";
import { GroupNode } from "../nodeClasses";
import type { SolenoidNode } from "../schemes";
import { groupReadouts, type RetainedTerminal } from "../groupCollapse";
import { formatScalar } from "./format";
import { formatAnnotationStore, formatNumberWithAnnotation, applyTextCase } from "../formatAnnotationStore";
import { isSolError } from "../errorValue";
import { errorTip } from "./ErrorChip";
import { ArrayChip, isArrayValue, arrayAccentFor } from "./ArrayChip";
import { CategoryChip } from "./CategoryChip";
import { nodeOutputElemFamily, formatListCell, resolveDisplayAnnotation, dateFormatDisplay } from "./valueDisplayFormat";
import { isCx } from "../cxValue";
import { isUnitCell } from "../unitValue";
import { FrameChip, FrameRefChip } from "./FrameChip";
import { isFrameRef } from "../frameBackend";
import { CubeChip } from "./CubeChip";
import { isFrameValue, isCubeValue } from "../frame";
import "./pinLayer.css";
import { CloseIcon } from "./CloseIcon";
import { getActiveEditor, getOwningEditor } from "../activeGraph";
import { presentSocketKeys } from "../presentSocketStore";
import { describeValueKind } from "../valueKindLabel";
import { valueChipFor } from "./ValueChip";
import { MoreList } from "./MoreButton";

// Mirrors GroupNode's readout: a Display reads cachedValue, a member its live output, else cachedResult (LAMBDA-style nodes cache there).
function readoutValue(t: RetainedTerminal): unknown {
  if (t.kind === "display") {
    return (getOwningEditor(t.displayId)?.getNode(t.displayId) as { cachedValue?: unknown } | undefined)?.cachedValue;
  }
  const v = cableValueStore.get(t.effNodeId, t.effSocketKey);
  if (v !== undefined && v !== null) return v;
  return (getOwningEditor(t.effNodeId)?.getNode(t.effNodeId) as { cachedResult?: unknown } | undefined)?.cachedResult ?? v;
}

// ValueDisplay without node or FC context; `label` titles the popup a chip opens.
function renderValue(v: unknown, label?: string, annNodeId?: string, outKey?: string) {
  const ann = resolveDisplayAnnotation(annNodeId ?? null, outKey);
  if (isSolError(v)) {
    return <span className="solenoid-pin__value solenoid-pin__value--error" title={errorTip(v)}>{v.code}</span>;
  }
  if (v === null || v === undefined) return <span className="solenoid-pin__value solenoid-pin__value--empty">—</span>;
  if (isCubeValue(v)) return <CubeChip value={v} label={label} size="sm" accent="var(--sock-cube)" />;
  if (isFrameRef(v)) return <FrameRefChip frameRef={v} label={label} size="sm" accent="var(--sock-frame)" />;
  if (isFrameValue(v)) return <FrameChip value={v} label={label} size="sm" accent="var(--sock-frame)" />;
  if (isArrayValue(v)) {
    const arr = v as (number | string)[] | (number | string)[][];
    const twoD = Array.isArray(arr[0]);
    // Family from the socket, not the cells: a date list's serials sniff numeric and a leading blank sniffs as neither.
    const family = nodeOutputElemFamily(annNodeId ?? null, outKey);
    return <ArrayChip value={arr} label={label} size="sm" accent={arrayAccentFor(family, twoD)} elem={family} />;
  }
  if (typeof v === "string") {
    if (ann?.chip) return <span className="solenoid-pin__value"><CategoryChip value={applyTextCase(v, ann.textCase)} index={0} /></span>;
    return <span className="solenoid-pin__value">{(ann ? applyTextCase(v, ann.textCase) : v) || "—"}</span>;
  }
  if (typeof v === "number") {
    // A date-typed output shows its serial as the date, as a card does ([[C136]] typesKnownAfterCalc).
    const shown = ann ? formatNumberWithAnnotation(v, ann) : nodeOutputElemFamily(annNodeId ?? null, outKey) === "date" ? String(dateFormatDisplay(v, true, false)) : formatScalar(v);
    return <span className="solenoid-pin__value">{shown}</span>;
  }
  if (typeof v === "boolean" || isCx(v) || isUnitCell(v)) {
    const one = (n: number) => (ann ? formatNumberWithAnnotation(n, ann) : formatScalar(n));
    return <span className="solenoid-pin__value">{formatListCell(v, one, ann)}</span>;
  }
  return valueChipFor(v, { label, pinNodeId: annNodeId, size: "sm" })
    ?? <span className="solenoid-pin__value">{describeValueKind(v) ?? "—"}</span>;
}

/** Rows a card with many outputs shows before the rest wait behind a count. */
const ROWS = 5;

/** A row per output the card shows; none for a card that only takes values in, such as a Dashboard. */
function outputReadouts(node: SolenoidNode): RetainedTerminal[] {
  return presentSocketKeys(node, "output").map((key) => ({
    kind: "node", displayId: node.id, label: node.outputs[key]?.label || key, effNodeId: node.id, effSocketKey: key,
  }));
}

// Lucide "pin" icon — https://lucide.dev/icons/pin
const PinSvg = ({ size = 14 }: { size?: number }) => (
  <svg viewBox="0 -1.4 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", flexShrink: 0 }}>
    <path d="M12 17v5" />
    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
  </svg>
);

/** The pinned-cards HUD section; <HudStack/> owns its placement. */
export function PinLayer() {
  const [collapsed, setCollapsed] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);

  // Mobile: a tap outside re-collapses, so the chips never linger over the graph.
  useEffect(() => {
    if (!isMobile() || collapsed) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setCollapsed(true);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [collapsed]);

  useSyncExternalStore(pinStore.subscribe, pinStore.version);
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  useSyncExternalStore(connectionVersionStore.subscribe, connectionVersionStore.get);
  useSyncExternalStore(formatAnnotationStore.subscribe, formatAnnotationStore.version);

  const pins = pinStore.list();
  // Join the chrome-toggle group (Tab) only while there are pins to show.
  useEffect(() => {
    if (pins.length === 0) return;
    return registerChrome("pins", { isOpen: () => !collapsed, setOpen: (o) => setCollapsed(!o) });
  }, [collapsed, pins.length]);
  if (pins.length === 0) return null;

  const editor = getActiveEditor();
  if (!editor) return null;

  const removeBtn = (label: string, nodeId: string) => (
    <button
      type="button"
      className="solenoid-pin__remove"
      aria-label={`Unpin ${label}`}
      title="Unpin"
      onClick={(e) => { e.stopPropagation(); pinStore.remove(nodeId); }}
    >
      <CloseIcon size={12} />
    </button>
  );

  const chips = pins.map((pin) => {
    const node = editor.getNode(pin.nodeId);
    if (!node) return null;
    const label = nodeDisplayName(node);

    const rows = node instanceof GroupNode ? groupReadouts(editor, node) : outputReadouts(node);
    const row = (t: RetainedTerminal) => (
      <div key={`${t.effNodeId}:${t.effSocketKey}`} className="solenoid-pin__row">
        <span className="solenoid-pin__row-label" title={t.label}>{t.label}</span>
        {renderValue(readoutValue(t), t.label, t.effNodeId, t.effSocketKey)}
      </div>
    );
    if (node instanceof GroupNode || rows.length > 1) {
      return (
        <div key={pin.nodeId} className="solenoid-pin solenoid-pin--group" onClick={() => flyToNode(pin.nodeId)} title="Go to this card">
          <div className="solenoid-pin__group-head">
            <span className="solenoid-pin__label">{label}</span>
            {removeBtn(label, pin.nodeId)}
          </div>
          <div className="solenoid-pin__rows">
            {rows.length === 0 && <span className="solenoid-pin__value solenoid-pin__value--empty">no readouts</span>}
            {rows.slice(0, rows.length > ROWS + 1 ? ROWS : rows.length).map(row)}
            {rows.length > ROWS + 1 && <MoreList n={rows.length - ROWS} title="Show every output">{rows.map(row)}</MoreList>}
          </div>
        </div>
      );
    }

    return (
      <div key={pin.nodeId} className="solenoid-pin" onClick={() => flyToNode(pin.nodeId)} title="Go to this card">
        <span className="solenoid-pin__label">{label}</span>
        {rows.length === 1 && renderValue(readoutValue(rows[0]), label, pin.nodeId, rows[0].effSocketKey)}
        {removeBtn(label, pin.nodeId)}
      </div>
    );
  });

  const trigger = (
    <button
      type="button"
      className="solenoid-pin-layer__trigger"
      title={collapsed ? `Show ${pins.length} pinned card${pins.length !== 1 ? "s" : ""}` : "Collapse pinned cards"}
      onClick={() => setCollapsed((c) => !c)}
    >
      <PinSvg size={10} />
      {collapsed && <span className="solenoid-pin-layer__count">{pins.length}</span>}
    </button>
  );

  return (
    <div ref={rootRef} className={`solenoid-pin-layer${collapsed ? " solenoid-pin-layer--collapsed" : ""}`}>
      {trigger}
      {chips}
    </div>
  );
}
