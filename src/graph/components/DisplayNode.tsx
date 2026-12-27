// [[D86]] blankRoles
import { useSyncExternalStore, useLayoutEffect, useRef, useState } from "react";
import type { DisplayNode as DisplayNodeType } from "../nodeClasses";
import { formatWithUnit } from "../unitFormat";
import { formatAnnotationStore, formatNumberWithAnnotation } from "../formatAnnotationStore";
import { collapseStore } from "../collapseStore";
import { NodeShell, PortSockets, ValueDisplay, type NodeProps } from "./nodeKit";
import { TableDisplay } from "./TableDisplay";
import { nodeOutputElemFamily, resolveDisplayAnnotation } from "./valueDisplayFormat";
import { FrameDisplay } from "./FrameDisplay";
import { specialFrameView } from "./SpecialFrameView";
import { getOwningEditor } from "../activeGraph";
import { CubeDisplay } from "./CubeDisplay";
import { ChartFigure, type ChartShape } from "./chartView";
import { ChartChip } from "./ChartChip";
import { ChartExpandButton } from "./ChartExpandButton";
import { ValueExpandButton } from "./ValueExpandButton";
import { popOutKindFor } from "../valuePopup";
import { MermaidView } from "./MermaidView";
import { DiagramChip } from "./DiagramChip";
import { SvgFigure } from "./SvgFigure";
import { isFrameValue, isCubeValue } from "../frame";
import { isChartValue, type ChartValue } from "../chartValue";
import { nodeSizeStore } from "../nodeSizeStore";
import { isMermaidValue } from "../mermaidValue";
import { isSvgValue } from "../svgValue";
import { isLambdaValue } from "../nodes/lambda";
import { LambdaValueView } from "./LambdaView";
import { isSolError } from "../errorValue";
import { recordNavTarget, stepRecordRow } from "./recordNav";
import { ladderTarget, applyLadderAction } from "./ladderNav";
import { controlsTarget, applyControlAction } from "./controlsNav";
import { worldMapTarget, applyWorldAction } from "./worldNav";
import type { HexMapAction } from "./worldMap/HexMapView";
import type { ControlAction, OnControlAction } from "./ControlsView";
import type { LadderAction } from "../nodes/ladderOps";
import { nodeDisplayName } from "../catalogUtils";

// Only for a definite size: measuring a content-driven card feeds back (chart size to card size) and oscillates.
function MeasuredChart({ value, fontScale, recordNav, ladderAction, controlAction, worldAction }: { value: ChartValue; fontScale?: number; recordNav?: (delta: number) => void; ladderAction?: (a: LadderAction) => void; controlAction?: OnControlAction; worldAction?: (a: HexMapAction) => void | Promise<unknown> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 210, h: 130 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(120, Math.round(el.clientWidth));
      const h = Math.max(90, Math.round(el.clientHeight));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    // A Record scrolls in its box. Its gutter is kept whether or not the bar shows: a bar taking width as it appears would
    // re-lay the cards narrower and shorter, the bar would go, the width come back, and the bar flash on and off.
    <div ref={ref} className={value.op === "record" ? "nowheel" : undefined} style={{ width: "100%", height: "100%", overflow: value.op === "record" ? "auto" : "hidden", scrollbarGutter: value.op === "record" ? "stable" : undefined }}>
      <ChartFigure value={value} width={size.w} height={size.h} fontScale={fontScale} recordNav={recordNav} ladderAction={ladderAction} controlAction={controlAction} worldAction={worldAction} />
    </div>
  );
}

export function DisplayComponent({ data, emit }: NodeProps<DisplayNodeType>) {
  useSyncExternalStore(formatAnnotationStore.subscribe, formatAnnotationStore.version);
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const full = !collapsed;
  // Unconditional: guarding it behind `!collapsed` changes the hook count with collapse (React #310).
  const manualSize = useSyncExternalStore(nodeSizeStore.subscribe, () => nodeSizeStore.get(data.id));
  const sized = !collapsed && !!manualSize;

  const ann = resolveDisplayAnnotation(data.id);

  function fmt(v: number): string {
    // Backstop: a stray non-number reaching formatWithUnit (.toFixed) crashes the node.
    if (typeof v !== "number") return String(v);
    if (ann) return formatNumberWithAnnotation(v, ann);
    return formatWithUnit(v, data.unitSuffix);
  }

  const v = data.cachedValue;
  const isError = isSolError(v);
  const recordId = isChartValue(v) && v.op === "record" ? recordNavTarget(data.id) : null;
  const recordStep = recordId ? (delta: number) => { void stepRecordRow(recordId, delta); } : undefined;
  const ladderId = isChartValue(v) && v.op === "ladder" ? ladderTarget(data.id) : null;
  const ladderAct = ladderId ? (a: LadderAction) => { void applyLadderAction(ladderId, a); } : undefined;
  const controlsId = isChartValue(v) && v.op === "controls" ? controlsTarget(data.id) : null;
  const controlAct = controlsId ? (a: ControlAction) => applyControlAction(controlsId, a) : undefined;
  const worldId = isChartValue(v) && v.op === "hexmap" ? worldMapTarget(data.id) : null;
  const worldAct = worldId ? (a: HexMapAction) => applyWorldAction(worldId, a) : undefined;
  const isFrame = isFrameValue(v);
  const isCube = isCubeValue(v);
  // Object-valued figures must not reach the number formatter, which calls .toFixed.
  const isChart = isChartValue(v);
  const isMermaid = isMermaidValue(v);
  const isSvg = isSvgValue(v);
  const isLambda = isLambdaValue(v);
  const isTable = Array.isArray(v) && Array.isArray((v as unknown[])[0]);
  const grow = full && (isFrame || isCube || isTable || isChart || isMermaid || isSvg);
  const growScalar = full && !grow && !isError && !isLambda && v != null && !Array.isArray(v) && typeof v !== "object";
  const growClass = grow ? "solenoid-node--display-grow" : growScalar ? "solenoid-node--display-grow-scalar" : undefined;

  const minSize = isChart && v.op === "record" ? { w: 260, h: 180 }
    : isChart ? { w: 230, h: 150 }
    : isMermaid ? { w: 200, h: 120 }
    : isSvg ? { w: 200, h: 120 }
    : (isFrame || isCube || isTable) ? { w: 200, h: 90 }
    : { w: 140, h: 40 };
  useLayoutEffect(() => {
    nodeSizeStore.setMin(data.id, minSize);
    return () => nodeSizeStore.setMin(data.id, undefined);
  }, [data.id, minSize.w, minSize.h]);

  // A sized body scrolls whatever overflows it (lists, text, lambda views), so only a figure that scales skips the wheel trap.
  // A Record figure is a stack of cards, not a drawing that scales, so a tall one scrolls like a frame does.
  const isRecord = isChart && v.op === "record";
  const figure = (isChart && !isRecord) || isSvg || isMermaid;

  const popKind = popOutKindFor(v);
  const expandBadge = full && popKind !== null
    ? <ValueExpandButton value={v} label={nodeDisplayName(data)} elem={popKind === "frame" ? undefined : nodeOutputElemFamily(data.id)} />
    : undefined;

  return (
    <NodeShell node={data} emit={emit} className={growClass} nonScrollingBody={figure} cappedBody={grow} cornerBadge={expandBadge} leading={<PortSockets node={data} emit={emit} side="input" />}>
      {isError ? (
        <ValueDisplay value={v} full={full} />
      ) : isFrame ? (
        // Open, a frame shows as its popup opens on it (a Pivot, Describe's tiles); collapsed, as its chip.
        (full && specialFrameView(v, getOwningEditor(data.id)?.getConnections().find((c) => c.target === data.id && c.targetInput === "in")?.source))
          || <FrameDisplay frame={v} label={nodeDisplayName(data)} full={full} />
      ) : isCube ? (
        <CubeDisplay cube={v} label={nodeDisplayName(data)} full={full} />
      ) : isChart ? (
        !full ? (
          <div className="solenoid-node__display-value solenoid-node__display-value--chip"><ChartChip value={v} /></div>
        ) : (
          <div style={{ position: "relative", width: sized ? "100%" : undefined, height: sized ? "100%" : undefined }}>
            {sized
              ? <MeasuredChart value={v} fontScale={ann?.chartFontScale} recordNav={recordStep} ladderAction={ladderAct} controlAction={controlAct} worldAction={worldAct} />
              : <ChartFigure value={v} width={v.op === "record" ? 280 : 210} height={130} fontScale={ann?.chartFontScale} recordNav={recordStep} ladderAction={ladderAct} controlAction={controlAct} worldAction={worldAct} />}
            <ChartExpandButton value={v} op={v.op as ChartShape} axes series={[]} title={v.title || nodeDisplayName(data)} />
          </div>
        )
      ) : isMermaid ? (
        !full ? (
          <div className="solenoid-node__display-value solenoid-node__display-value--chip"><DiagramChip value={v} /></div>
        ) : (
          <MermaidView source={v.source} />
        )
      ) : isSvg ? (
        <SvgFigure value={v} height={full ? 200 : 120} />
      ) : isLambda ? (
        <LambdaValueView value={v} view={ann?.lambdaView} />
      ) : isTable ? (
        <TableDisplay table={v as number[][]} label={nodeDisplayName(data)} full={full} elem={nodeOutputElemFamily(data.id)} ann={ann} />
      ) : (
        <ValueDisplay
          value={v as number | number[] | string | string[] | null}
          render={fmt}
          toClipboard={fmt}
          full={full}
        />
      )}
    </NodeShell>
  );
}
