// [[C68]] knapIsTheDocumentSyntax
import { isSolDate } from "../dateValue";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { sanitizeNoteHtml, useNetworkGrant } from "../noteHtml";
import { WebImage } from "./WebImage";

import { cableValueStore } from "../cableValueStore";
import { formatAnnotationStore, formatNumberWithAnnotation, formatCxWithAnnotation, applyLogicalStyle, applyTextCase, type FormatAnnotation, type LambdaView } from "../formatAnnotationStore";
import { highlightFormula } from "../formulaSyntax";
import { sharedAnnotationResolver } from "../unitFlow";
import { isCx, formatCxDisplay } from "../cxValue";
import { isUnitCell } from "../unitValue";
import { unwrapUnitCells, annotationForValue } from "./valueDisplayFormat";
import { formatScalar } from "./format";
import { useKatexRender, useKatexReady } from "./katexLoader";
import { isFrameValue, isCubeValue } from "../frame";
import { isChartValue, stacksRecords, type ChartValue } from "../chartValue";
import { isMermaidValue } from "../mermaidValue";
import { isImageValue } from "../imageValue";
import { isSvgValue } from "../svgValue";
import { isDocumentValue, type DocumentValue } from "../documentValue";
import { parseNoteFrontmatter } from "../noteFrontmatter";
import { MermaidView } from "./MermaidView";
import { SvgFigure } from "./SvgFigure";
import { isLambdaValue, type LambdaValue } from "../nodes/lambda";
import { lambdaToLatex } from "../excelFormula";
import { FrameDisplay } from "./FrameDisplay";
import { FrameCards } from "./FrameCards";
import { TableIcon } from "./Icons";
import { notifyGraphChanged } from "../process";
import { specialFrameView } from "./SpecialFrameView";
import { filterFrameRows, filterGantt } from "./boxFilter";
import { CubeDisplay } from "./CubeDisplay";
import { ChartFigure } from "./chartView";
import { useFigureFontScale } from "./chartCore";
import { isSolError } from "../errorValue";
import { errorTip } from "./ErrorChip";
import { getOwningEditor } from "../activeGraph";
import { renderNoteMarkdown } from "../noteMarkdown";
import { recordNavTarget, stepRecordRow } from "./recordNav";
import { ladderTarget, applyLadderAction } from "./ladderNav";
import { controlsTarget, applyControlAction } from "./controlsNav";
import { worldMapTarget, applyWorldAction, landShapeHeight } from "./worldNav";
import type { ControlAction } from "./ControlsView";
import type { LadderAction } from "../nodes/ladderOps";
import { formatDateSerial, DEFAULT_DATE_FORMAT } from "../nodes/dateSerial";
import { substituteRefCodes, escapeHtml } from "../noteInlineRefs";


interface RefValueHost {
  refValue(key: string): unknown;
  /** A Report's per-embed views; a host without them offers no Show as Cards. */
  refViews?: Record<string, "cards">;
  setRefView?(key: string, cards: boolean): void;
  edited?(): void;
}

// Mirrors noteInlineRefs.ts's identifier grammar; keep the two in step.
const INLINE_REF_TEXT_RE = /^=([A-Za-z_][A-Za-z0-9_]*)(!?)$/;

/** A plain function, not a hook, so the static HTML export can freeze the same formatting. */
export function resolveRefAnnotation(nodeId: string, refKey: string): FormatAnnotation | undefined {
  const editor = getOwningEditor(nodeId);
  const resolver = editor ? sharedAnnotationResolver(editor) : undefined;
  return formatAnnotationStore.get(nodeId, refKey) ?? resolver?.inAnnotation(nodeId, refKey);
}

export function useRefAnnotation(nodeId: string, refKey: string): FormatAnnotation | undefined {
  useSyncExternalStore(formatAnnotationStore.subscribe, formatAnnotationStore.version);
  return resolveRefAnnotation(nodeId, refKey);
}

export function refPreview(value: unknown, ann: FormatAnnotation | undefined): string {
  if (value === null || value === undefined) return "—";
  if (isSolError(value)) return value.code;
  if (isSolDate(value)) return ann ? formatNumberWithAnnotation(value.__date, ann) : formatDateSerial(value.__date, DEFAULT_DATE_FORMAT);
  if (typeof value === "boolean") return applyLogicalStyle(value, ann?.logicalStyle);
  if (typeof value === "number") {
    if (ann) return formatNumberWithAnnotation(value, ann);
    return formatScalar(value);
  }
  if (typeof value === "string") return ann ? applyTextCase(value, ann.textCase) : value;
  if (isUnitCell(value)) {
    const a = annotationForValue(value, ann);
    return refPreview(unwrapUnitCells(value, a), a);
  }
  if (isCx(value)) return ann ? formatCxWithAnnotation(value, ann) : formatCxDisplay(value);
  if (isLambdaValue(value)) return lambdaText(value);
  if (isMermaidValue(value)) return value.title || "diagram";
  if (isImageValue(value)) return value.title || "image";
  if (isSvgValue(value)) return value.selected || value.title || "svg";
  if (isChartValue(value)) return value.title || "chart";
  if (isFrameValue(value)) return "frame";
  if (isCubeValue(value)) return "cube";
  if (isDocumentValue(value)) return "document";
  if (Array.isArray(value)) {
    const shown = value.slice(0, 4).map((v) => refPreview(v, ann));
    return `[${shown.join(", ")}${value.length > 4 ? ", …" : ""}]`;
  }
  return String(value);
}

function lambdaText(v: LambdaValue): string {
  const sig = `λ(${v.params.join(", ")})`;
  const expr = (v.expr ?? "").trim();
  return expr ? `${sig} = ${expr}` : sig;
}

function LambdaFormula({ value, view }: { value: LambdaValue; view?: LambdaView }) {
  const render = useKatexRender();
  if (view === "signature") {
    return <span className="solenoid-ref-inline">{`λ(${value.params.join(", ")})`}</span>;
  }
  if (view === "mono") {
    return <span className="solenoid-ref-inline solenoid-ref-inline--mono">{lambdaText(value)}</span>;
  }
  if (view === "syntax") {
    const src = (value.expr ?? "").trim();
    return (
      <span className="solenoid-ref-inline solenoid-ref-inline--mono fx-tokens">
        {`λ(${value.params.join(", ")})${src ? " = " : ""}`}
        {src ? <span dangerouslySetInnerHTML={{ __html: highlightFormula(src) }} /> : null}
      </span>
    );
  }
  const expr = (value.expr ?? "").trim();
  const latex = expr ? lambdaToLatex(value.params, expr) : null;
  const html = (() => {
    if (!render || !latex) return null;
    try {
      return render(latex, { throwOnError: false, displayMode: true });
    } catch { return null; }
  })();
  if (!html) return <span className="solenoid-ref-inline">{lambdaText(value)}</span>;
  const desc = value.descriptions;
  const described = desc
    ? [...value.params, ...Object.keys(desc).filter((k) => !value.params.includes(k))].filter((k) => desc[k]?.trim())
    : [];
  const figure = <span className="solenoid-ref-figure solenoid-ref-formula" dangerouslySetInnerHTML={{ __html: html }} />;
  if (described.length === 0) return figure;
  return (
    <span className="solenoid-ref-formula-block">
      {figure}
      <span className="solenoid-ref-where">
        <span className="solenoid-ref-where__lead">where</span>
        {described.map((k) => (
          <span key={k} className="solenoid-ref-where__item">
            <em>{k}</em>: {desc![k]}
          </span>
        ))}
      </span>
    </span>
  );
}

/** `fill` takes the container's whole box, as a Dashboard's does; otherwise 200 px high and at most 640 wide. */
/** `sourceId` is the node feeding the ref: a Record's pager and a Choice Ladder's actions step it, as on a Display. */
function ChartBody({ value: given, fontScale, fill, sourceId, query = "" }: { value: ChartValue; fontScale?: number; fill?: boolean; sourceId?: string; query?: string }) {
  const value = useMemo(() => filterGantt(given, query).chart, [given, query]);
  const recordId = sourceId && value.op === "record" ? recordNavTarget(sourceId) : null;
  const ladderId = sourceId && value.op === "ladder" ? ladderTarget(sourceId) : null;
  const controlsId = sourceId && value.op === "controls" ? controlsTarget(sourceId) : null;
  const worldId = sourceId && value.op === "hexmap" ? worldMapTarget(sourceId) : null;
  const ref = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(0);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => { setW(el.clientWidth); setH(el.clientHeight); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const width = fill ? w : Math.min(w, 640);
  // A KPI, a gauge and a Controls panel size to themselves, so they draw before the box is measured.
  const cardOp = value.op === "kpi" || value.op === "scale" || value.op === "controls";
  const scaled = (fontScale ?? 1) * useFigureFontScale();
  return (
    <span className={`solenoid-ref-chartbody${stacksRecords(value) ? " solenoid-ref-chartbody--stack" : ""}`} ref={ref}>
      {cardOp || width > 0
        ? <ChartFigure
            value={{ ...value, title: undefined, options: value.options ? { ...value.options, title: undefined } : value.options }}
            width={width || 320}
            height={fill && h > 0 ? h : value.payload?.kind === "hexmap" ? landShapeHeight(value.payload, width || 320) + 84 : 200}
            fontScale={scaled}
            recordNav={recordId ? (delta: number) => { void stepRecordRow(recordId, delta); } : undefined}
            valueFormat={sourceId && value.op === "kpi" ? resolveRefAnnotation(sourceId, "value") : undefined}
            ladderAction={ladderId ? (a: LadderAction) => { void applyLadderAction(ladderId, a); } : undefined}
            worldAction={worldId ? (a) => applyWorldAction(worldId, a) : undefined}
            controlAction={controlsId ? (a: ControlAction) => applyControlAction(controlsId, a) : undefined}
          />
        : null}
    </span>
  );
}

function CollapsibleFigure({ title, children, defaultOpen = true, action }: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** A button beside the bar, such as a Frame's Show as Cards. */
  action?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <span className="solenoid-ref-embed">
      <span className="solenoid-ref-embed__head">
        <button
          type="button"
          className="solenoid-ref-embed__bar"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className={`solenoid-ref-embed__chev${open ? " solenoid-ref-embed__chev--open" : ""}`} aria-hidden="true" />
          <span className="solenoid-ref-embed__title">{title}</span>
        </button>
        {open && action}
      </span>
      {open && <span className="solenoid-ref-embed__body">{children}</span>}
    </span>
  );
}

function DocumentEmbedBody({ value }: { value: DocumentValue }) {
  const tex = useKatexReady();
  const net = useNetworkGrant(value.sourceId);
  const html = useMemo(() => {
    const html = sanitizeNoteHtml(renderNoteMarkdown(parseNoteFrontmatter(value.body).body), value.sourceId);
    // Each value as the producing Report shows it, by its Format Controller.
    const src = value.sourceId;
    return substituteRefCodes(html, (name) => name in value.refs
      ? { html: escapeHtml(refPreview(value.refs[name], src ? resolveRefAnnotation(src, name) : undefined)) }
      : null);
  }, [value, tex, net]);
  return <span className="report-embed__body sol-md" dangerouslySetInnerHTML={{ __html: html }} />;
}

function figureFor(
  value: unknown,
  refKey: string,
  rich: boolean,
  ann?: FormatAnnotation,
  frameNodeId?: string,
  fill?: boolean,
  query = "",
): { title: string; caption: ReactNode; body: ReactNode } | null {
  if (isChartValue(value)) {
    // A Dashboard box is labeled with its name, so its caption shows only a title that says something else.
    const repeats = fill && value.title?.trim().toLowerCase() === refKey.trim().toLowerCase();
    return {
      title: value.title || refKey,
      caption: value.title && !repeats ? <span className="solenoid-ref-figure__title sol-box__title">{value.title}</span> : null,
      body: <ChartBody value={value} fontScale={ann?.chartFontScale} fill={fill} sourceId={frameNodeId} query={query} />,
    };
  }
  if (isMermaidValue(value)) {
    return {
      title: value.title || refKey,
      caption: value.title ? <span className="solenoid-ref-figure__title sol-box__title">{value.title}</span> : null,
      body: <MermaidView source={value.source} />,
    };
  }
  if (isImageValue(value)) {
    return {
      title: value.title || refKey,
      caption: value.title ? <span className="solenoid-ref-figure__title sol-box__title">{value.title}</span> : null,
      body: value.src
        ? (
          <WebImage
            className="solenoid-ref-image"
            src={value.src}
            held={value.held}
            alt={value.alt || refKey}
            style={{ height: value.height, maxWidth: "100%", objectFit: "contain" }}
          />
        )
        : <span className="report-embed-missing">no image attached</span>,
    };
  }
  if (isSvgValue(value)) {
    return {
      title: value.title || refKey,
      caption: value.title ? <span className="solenoid-ref-figure__title sol-box__title">{value.title}</span> : null,
      body: value.source
        ? <SvgFigure value={value} className="solenoid-ref-svg" />
        : <span className="report-embed-missing">no SVG loaded</span>,
    };
  }
  if (isFrameValue(value)) {
    const special = rich ? specialFrameView(value, frameNodeId, query) : null;
    if (special) return { title: refKey, caption: null, body: special };
    const shown = query.trim() ? filterFrameRows(value, query, frameNodeId).frame : value;
    return {
      title: refKey,
      caption: null,
      body: <FrameDisplay frame={shown} label={refKey} previewRows={rich ? 25 : 3} previewCols={rich ? 12 : 3} scroll={rich} formatNodeId={frameNodeId} openRows={rich} chip={!rich} windowed={rich && fill} sheet={rich} />,
    };
  }
  if (isCubeValue(value)) {
    return { title: refKey, caption: null, body: <CubeDisplay cube={value} label={refKey} full={false} /> };
  }
  if (isDocumentValue(value)) {
    return { title: refKey, caption: null, body: <DocumentEmbedBody value={value} /> };
  }
  return null;
}

/** `rich` draws a figure at full size (a Frame's 25 rows, scrolling); a collapsible figure is always rich. `fill`
 *  sizes a chart to its container's box. `query` is a Dashboard box's Filter (`boxFilter.ts`). */
export function InlineRefValue({ nodeId, refKey, collapsible, rich, fill, highlight, query }: { nodeId: string; refKey: string; collapsible?: boolean; rich?: boolean; fill?: boolean; highlight?: boolean; query?: string }) {
  const editor = getOwningEditor(nodeId);
  const node = editor?.getNode(nodeId) as unknown as RefValueHost | undefined;
  const value = useSyncExternalStore(cableValueStore.subscribe, () => node?.refValue(refKey));
  const ann = useRefAnnotation(nodeId, refKey);

  const srcNodeId = editor?.getConnections().find((c) => c.target === nodeId && c.targetInput === refKey)?.source;

  const viewable = collapsible && !!node?.setRefView && isFrameValue(value);
  const asCards = useSyncExternalStore(cableValueStore.subscribe, () => !!node?.refViews?.[refKey]) && viewable;
  if (asCards && isFrameValue(value)) {
    return (
      <CollapsibleFigure title={refKey} action={<RefViewButton node={node!} refKey={refKey} cards />}>
        <FrameCards frame={value} />
      </CollapsibleFigure>
    );
  }
  if (collapsible) {
    const fig = figureFor(value, refKey, true, ann, srcNodeId, fill, query);
    if (fig) return <CollapsibleFigure title={fig.title} action={viewable ? <RefViewButton node={node!} refKey={refKey} cards={false} /> : undefined}>{fig.body}</CollapsibleFigure>;
  }
  return <RefValueView value={value} refKey={refKey} ann={ann} rich={rich} fill={fill} highlight={highlight} query={query} sourceId={srcNodeId} />;
}

/** A value drawn as an inline reference draws it, from the value and its format alone: a figure, a formula, an error
 *  chip, or its text. A page window draws with it, holding no graph. */
export function RefValueView({ value, refKey, ann, rich, fill, highlight, query, sourceId }: { value: unknown; refKey: string; ann?: FormatAnnotation; rich?: boolean; fill?: boolean; highlight?: boolean; query?: string; sourceId?: string }) {
  const fig = figureFor(value, refKey, !!rich, ann, sourceId, fill, query);
  if (fig) return <span className="solenoid-ref-figure">{fig.caption}{fig.body}</span>;
  if (isLambdaValue(value)) return <LambdaFormula value={value} view={ann?.lambdaView} />;
  if (isSolError(value)) {
    return (
      <span className="solenoid-ref-inline solenoid-ref-inline--error" title={errorTip(value)}>
        {value.code}
      </span>
    );
  }
  const kind = typeof value === "string" ? " solenoid-ref-inline--text" : Array.isArray(value) ? " solenoid-ref-inline--list" : "";
  return (
    <span className={`solenoid-ref-inline${kind}${highlight ? " solenoid-ref-inline--hl" : ""}`}>
      {refPreview(value, ann)}
    </span>
  );
}

/** Switches a Report's Frame embed between the grid and the Table popup's cards, kept on the Report per embed. */
function RefViewButton({ node, refKey, cards }: { node: RefValueHost; refKey: string; cards: boolean }) {
  return (
    <button
      type="button"
      className="solenoid-ref-embed__view"
      onClick={() => {
        node.setRefView?.(refKey, !cards);
        node.edited?.();
        notifyGraphChanged();
        cableValueStore.bump();
      }}
    >
      <TableIcon size={12} />
      {cards ? "Show as Table" : "Show as Cards"}
    </button>
  );
}

/** By DOM query after parsing: splitting the HTML string would break marked's nesting. */
export function InlineRefBody({
  nodeId, bodyHtml, className, collapsibleEmbeds, onClick, onPointerDown, onMouseDown,
}: {
  nodeId: string;
  bodyHtml: string;
  className: string;
  collapsibleEmbeds?: boolean;
  onClick?: () => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onMouseDown?: (e: React.MouseEvent) => void;
}) {
  const htmlRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<{ el: HTMLElement; name: string; highlight: boolean }[]>([]);

  // Set imperatively: React-owned children would be re-applied on the setSlots re-render and orphan the portals.
  useLayoutEffect(() => {
    const root = htmlRef.current;
    if (!root) return;
    root.innerHTML = bodyHtml;
    const found: { el: HTMLElement; name: string; highlight: boolean }[] = [];
    root.querySelectorAll("code").forEach((codeEl) => {
      const m = INLINE_REF_TEXT_RE.exec(codeEl.textContent ?? "");
      if (!m) return;
      const span = document.createElement("span");
      codeEl.replaceWith(span);
      found.push({ el: span, name: m[1], highlight: m[2] === "!" });
    });
    setSlots(found);
  }, [bodyHtml]);

  return (
    <div className={className} onClick={onClick} onPointerDown={onPointerDown} onMouseDown={onMouseDown}>
      <div ref={htmlRef} />
      {slots.map((s, i) => createPortal(<InlineRefValue key={`${s.name}:${i}`} nodeId={nodeId} refKey={s.name} collapsible={collapsibleEmbeds} highlight={s.highlight} />, s.el))}
    </div>
  );
}
