// [[C58]] tableInputRawText
import { calcFieldName, calcIsOff } from "../pivotConfig";
import { csvList } from "../nodes/frameShapeHook";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import type {
  FrameInputNode as FrameInputNodeType,
  BuildFrameNode as BuildFrameNodeType,
  SplitFrameNode as SplitFrameNodeType,
  GetColumnNode as GetColumnNodeType,
  AddColumnNode as AddColumnNodeType,
  ComputedColumnNode as ComputedColumnNodeType,
  GetRowNode as GetRowNodeType,
  DistinctNode as DistinctNodeType,
  HeadNode as HeadNodeType,
  SortFrameNode as SortFrameNodeType,
  FilterFrameNode as FilterFrameNodeType,
  JoinNode as JoinNodeType,
  PickColumnsNode as ColumnsNodeType,
  GroupByFrameNode as GroupByFrameNodeType,
  PivotNode as PivotNodeType,
  UnpivotNode as UnpivotNodeType,
  NestNode as NestNodeType,
  UnnestNode as UnnestNodeType,
  AppendNode as AppendNodeType, BindColumnsNode as BindColumnsNodeType,
  RenameNode as RenameNodeType,
  SplitColumnNode as SplitColumnNodeType,
  AddIndexNode as AddIndexNodeType,
  FillBlanksNode as FillBlanksNodeType,
  ReplaceValuesNode as ReplaceValuesNodeType,
  MergeColumnsNode as MergeColumnsNodeType,
  HeadersNode as HeadersNodeType,
  DropBlankRowsNode as DropBlankRowsNodeType,
  EditFrameNode as EditFrameNodeType,
  DecisionMatrixNode as DecisionMatrixNodeType,
  DecisionSensitivityNode as DecisionSensitivityNodeType,
  SensitivityMode,
  ChoiceLadderNode as ChoiceLadderNodeType,
  SettleNode as SettleNodeType,
  PayoffPlannerNode as PayoffPlannerNodeType,
  AllocatorNode as AllocatorNodeType,
  ReconcileNode as ReconcileNodeType,
  XLookupNode as XLookupNodeType,
  FrameSortDir,
  DecisionDetail,
  SplitColType,
  ComputedColumnAs,
  HeadOp,
  ColumnsOp,
  FillDir,
  ReplaceMode,
  HeaderOp,
  BlankRowMode,
} from "../nodeClasses";
import { AGG_OP_META, CORR_METHOD_META, WINDOW_FN_META,
  SOLVER_GOAL_OPTIONS, SOLVER_VAR_TYPE_OPTIONS, ASSIGN_GOAL_OPTIONS, PATH_DIRECTION_OPTIONS } from "../nodeClasses";
import type { DescribeNode as DescribeNodeType, CorrMatrixNode as CorrMatrixNodeType, KMeansNode as KMeansNodeType, PcaNode as PcaNodeType, LogisticNode as LogisticNodeType, CorrMethod, WindowNode as WindowNodeType, WindowFn, GreedyQueueNode as GreedyQueueNodeType, LocalSearchNode as LocalSearchNodeType, SolverNode as SolverNodeType,
  AssignmentNode as AssignmentNodeType, ShortestPathNode as ShortestPathNodeType, ParetoNode as ParetoNodeType, StaffingNode as StaffingNodeType } from "../nodeClasses";
import { VALUELESS_FILTER_OPS } from "../frameOps";
import type { FilterOp, FilterCombine, JoinHow, AsofDirection, AggOp, DecisionNormalize, LookupMatchMode, LookupSearchMode } from "../frameOps";
import type { FilterCondConfig, SettleMode } from "../nodes/frame";
import { RecordLayoutField } from "./RecordLayoutField";
import { XLookupNode, type LookupDirection } from "../nodes/frame";
import { suggestFrameLayout } from "../cardLayout";
import { CloseIcon } from "./CloseIcon";
import { APPEND_ICON, BIND_ICON, COLUMN_ICON, FILTER_ICON, GROUP_ICON, joinIcon, pickColumnsIcon, sortIcon } from "./opIcons";
import { ErrorChip } from "./ErrorChip";
import { openEditFramePopup } from "./editFramePopup";
import { HEAD_OP_META, HEADER_OP_META, BLANK_ROW_OP_META, COLUMNS_OP_META, lambdaSocketName } from "../nodes/frame";
import { CubeDisplay } from "./CubeDisplay";
import { isCubeValue } from "../frame";
import { parseFrameSource, frameSourceToText, isFrameValue, frameRowCount, type FrameSourceColumn, type FrameValue, type CubeValue } from "../frame";
import type { SolError } from "../errorValue";

/** A text field's typed entry for an icon box's caption, or undefined while a cable drives it or it is empty. */
function typedText(node: { id: string; stringLiterals?: Record<string, string> }, key: string): string | undefined {
  if (getOwningEditor(node.id)?.connectionsInto(node.id).some((c) => c.targetInput === key)) return undefined;
  return node.stringLiterals?.[key]?.trim() || undefined;
}

function FrameOrCubeDisplay({ value, label }: { value: FrameValue | CubeValue | SolError | null; label?: string }) {
  return isCubeValue(value)
    ? <CubeDisplay cube={value} label={label} />
    : <FrameDisplay frame={value} label={label} />;
}
import { processGraph, processEdited } from "../process";
import { bumpConnectionVersion } from "../graphSignals";
import { scheduleAutosave } from "../persistence";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { SolenoidSocket } from "../sockets";
import { cableGhostStore } from "../cableState";
import { reconcileTypesAfterEdit, retypeOutputCables } from "../fcReconcile";
import { collapseStore } from "../collapseStore";
import { pivotEditor } from "../pivotEditorStore";
import { solverLimits } from "../solverLimitsStore";
import { queueRules } from "../queueRulesStore";
import { queueRuleSteps } from "./QueueRulesPopup";
import { RecalcButton } from "./RecalcButton";
import { StatusDot } from "./StatusDot";
import { InlineInputs, InlineTextField, useConnectedInputs } from "./inlineInput";
import { CollapsedInputPill } from "./CollapsedInputPill";
import { ExtensibleInputs } from "./ExtensibleInputs";
import { FrameDisplay } from "./FrameDisplay";
import { FrameChip, openFrameChipPopup } from "./FrameChip";
import { CardOpenButton } from "./CardOpenButton";
import { FormulaField } from "./FormulaField";
import { formulaPopup } from "../formulaPopupStore";
import { ResultDisplay } from "./ResultDisplay";
import { nodeOutputElemFamily } from "./valueDisplayFormat";
import { ArrayChip } from "./ArrayChip";
import { readChipPopupStyle } from "./chipStyle";
import { NodeShell, ValueDisplay, OpSelect, ArgSelect, InlineOutputRows, useNodeField, MarkdownDiv, type NodeProps, type OpOption, type Emit } from "./nodeKit";
import { SegToggle } from "./SegToggle";
import { TypeIcon } from "./TypeIcon";
import { CardSection, useRowsInUse } from "./CardSection";
import { MeasuredSocketRow } from "./NodeSocket";
import { RowCountNote } from "./RowCountNote";
import { ColumnPickerField, useFeedShape } from "./ColumnPickerField";
import { STATS_BY_TYPE, FOOTER_STAT_LABEL, footerStatFor, type FooterColType } from "./tableFooterStats";
import { cableValueStore } from "../cableValueStore";
import { ChartChip } from "./ChartChip";
import { applyLadderAction } from "./ladderNav";
import type { LadderAction } from "../nodes/ladderOps";
import "./ladderView.css";
import { isSolError } from "../errorValue";
import { isSolDate } from "../dateValue";
import { applyGetColumnReadAs, applyGetColumnStat, applyAddColumnAddAs, applySplitColType } from "./frameEdit";
import type { GetColumnReadAs, AddColumnAddAs } from "../nodeClasses";
import { stopDragStart } from "../coarse";
import { dropInputCables } from "./cablePrune";
import { nodeDisplayName } from "../catalogUtils";
import { ALLOCATE_MODE_META } from "../nodeClasses";
import type { AllocateMode } from "../nodes/allocateOps";
import type { PayoffOrder } from "../nodes/frame";
import { PAYOFF_ORDER_META } from "../nodes/frame";
import { previewed } from "../listPreview";
import { PairHead, PairedExtensibleInputs } from "./PairedExtensibleInputs";
import { DateOrderToggle } from "./DateOrderToggle";

const ALLOCATE_MODE_OPTIONS: OpOption<AllocateMode>[] =
  (Object.entries(ALLOCATE_MODE_META) as [AllocateMode, { label: string }][]).map(([value, m]) => ({ value, label: m.label }));
const BUDGET_CABLE_ONLY_PROP = new Set(["amount"]);

// ─── FRAME INPUT ─────────────────────────────────────────────────────────────

export function FrameInputComponent({ data, emit }: NodeProps<FrameInputNodeType>) {
  const source = useMemo(() => parseFrameSource(data.frameText), [data.frameText]);
  const onSaveSource = useCallback((columns: FrameSourceColumn[]) => {
    data.frameText = frameSourceToText(columns);
    // A text edit fires no connection event, so downstream types are settled by hand.
    const ed = getOwningEditor(data.id);
    const ar = getOwningView(data.id);
    const retyped = ed && ar ? reconcileTypesAfterEdit(ed, ar) : [];
    scheduleAutosave();
    void processEdited(data.id, retyped);
  }, [data]);
  const onCommitSource = useCallback(async (columns: FrameSourceColumn[]) => {
    data.frameText = frameSourceToText(columns);
    const ed = getOwningEditor(data.id);
    const ar = getOwningView(data.id);
    if (ed && ar) reconcileTypesAfterEdit(ed, ar);
    scheduleAutosave();
    await processGraph(data.id);
    const derived = data.cachedResult;
    if (!isFrameValue(derived)) return null;
    const src = parseFrameSource(data.frameText);
    const rows = frameRowCount(derived);
    return {
      computedCells: Array.from({ length: rows }, (_, r) =>
        src.map((c, j) => (c.expr ? (derived.columns[j]?.values[r] ?? null) : null))),
      columnTypes: src.map((c, j) => (c.expr ? (derived.columns[j]?.type ?? "number") : c.type)),
    };
  }, [data]);
  function commitLayout(next: string, key: "layout" | "cardLayout" = "layout") {
    if (next.trim()) data.stringLiterals[key] = next;
    else delete data.stringLiterals[key];
    data.edited();
    scheduleAutosave();
  }
  const [showCardLayout, setShowCardLayout] = useState(false);
  const [cardLayoutHidden, setCardLayoutHidden] = useState(data.cardLayoutHidden);
  function setCardHidden(next: boolean) {
    data.cardLayoutHidden = next;
    setCardLayoutHidden(next);
    data.edited();
    scheduleAutosave();
  }
  const hasCardLayout = !!data.stringLiterals.cardLayout;
  // The Suggest button's layout, read from the frame the card outputs ([[table-popup#The Cards view]]).
  const suggestFor = (units: number) => () => (isFrameValue(data.cachedResult) ? suggestFrameLayout(data.cachedResult, units) : "");
  const [showLayout, setShowLayout] = useState(false);
  const [layoutHidden, setLayoutHidden] = useState(data.layoutHidden);
  function setHidden(next: boolean) {
    data.layoutHidden = next;
    setLayoutHidden(next);
    data.edited();
    scheduleAutosave();
  }
  const hasLayout = !!data.stringLiterals.layout;
  const popupOverrides = { dateOrder: data.dateOrder };

  return (
    <NodeShell node={data} emit={emit}>
      <CardOpenButton
        label="Edit Frame"
        onOpen={(el) => openFrameChipPopup(el, {
          value: isFrameValue(data.cachedResult) ? data.cachedResult : { __frame: true, columns: [] },
          label: nodeDisplayName(data), hostId: data.id, source, onSaveSource, onCommitSource,
          lambdaOptions: data.lambdaKeys.map(lambdaSocketName), formLayout: data.activeLayout, cardLayout: data.activeCardLayout,
          popupOverrides,
        })}
      />
      <CardSection
        label="Advanced"
        collapsible
        defaultOpen={data.lambdaKeys.length > 0 || (hasLayout && !layoutHidden) || (hasCardLayout && !cardLayoutHidden) || data.dateOrder !== ""}
        sockets={{ node: data, emit, keys: data.lambdaKeys }}
      >
        {source.some((c) => c.type === "date") && <DateOrderToggle node={data} />}
        {/* A column formula in the grid editor reaches each λ input by its socket name. */}
        <ExtensibleInputs node={data} emit={emit} valueKeys={data.lambdaKeys} minRows={0} addLabel="Add LAMBDA" />
        {!layoutHidden && (hasLayout || showLayout) ? (
          <div className="solenoid-layout-field">
            <RecordLayoutField value={data.stringLiterals.layout ?? ""} onCommit={(v) => commitLayout(v)} onSuggest={suggestFor(4)} placeholder="Form layout" />
            <button
              type="button"
              className="solenoid-layout-field__hide"
              title="Hide the form layout"
              aria-label="Hide the form layout"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setHidden(true); }}
            >
              <CloseIcon size={10} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="solenoid-node__add-input"
            onClick={(e) => { e.stopPropagation(); if (layoutHidden) setHidden(false); setShowLayout(true); }}
          >
            {layoutHidden && hasLayout ? "Show Form Layout" : "Form Layout"}
          </button>
        )}
        {!cardLayoutHidden && (hasCardLayout || showCardLayout) ? (
          <div className="solenoid-layout-field">
            <RecordLayoutField value={data.stringLiterals.cardLayout ?? ""} onCommit={(v) => commitLayout(v, "cardLayout")} onSuggest={suggestFor(2)} placeholder="Card layout" />
            <button
              type="button"
              className="solenoid-layout-field__hide"
              title="Hide the card layout"
              aria-label="Hide the card layout"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setCardHidden(true); }}
            >
              <CloseIcon size={10} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="solenoid-node__add-input"
            onClick={(e) => { e.stopPropagation(); if (cardLayoutHidden) setCardHidden(false); setShowCardLayout(true); }}
          >
            {cardLayoutHidden && hasCardLayout ? "Show Card Layout" : "Card Layout"}
          </button>
        )}
      </CardSection>
      <FrameDisplay
        frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} source={source}
        onSaveSource={onSaveSource} onCommitSource={onCommitSource} lambdaOptions={data.lambdaKeys.map(lambdaSocketName)}
        formLayout={data.activeLayout} cardLayout={data.activeCardLayout} popupOverrides={popupOverrides}
      />
    </NodeShell>
  );
}

// ─── BUILD FRAME ───────────────────────────────────────────────────────────────

export function BuildFrameComponent({ data, emit }: NodeProps<BuildFrameNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── DISTINCT ────────────────────────────────────────────────────────────────

export function DistinctComponent({ data, emit }: NodeProps<DistinctNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── HEAD ────────────────────────────────────────────────────────────────────

const HEAD_OP_OPTIONS = (Object.entries(HEAD_OP_META) as [HeadOp, { label: string; description: string }][])
  .map(([value, m]) => ({ value, label: m.label, title: m.description }));

export function HeadComponent({ data, emit }: NodeProps<HeadNodeType>) {
  const [op, setOp] = useNodeField(data, "op");
  const keys = op === "range" ? ["frame", "rows", "to"] : op === "top" || op === "bottom" ? ["frame", "rows", "column"] : ["frame", "rows"];
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} keys={keys} labelFor={(k) => (k === "rows" && op === "range" ? "From" : (data.inputs[k]?.label ?? k))} />
      <OpSelect value={op} onChange={setOp} options={HEAD_OP_OPTIONS} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── SORT FRAME ────────────────────────────────────────────────────────────────

const SORT_DIR_OPTIONS: { value: FrameSortDir; label: string; title: string }[] = [
  { value: "asc", label: "Asc", title: "Ascending (A→Z, low→high). Blanks last." },
  { value: "desc", label: "Desc", title: "Descending (Z→A, high→low). Blanks last." },
];

export function SortFrameComponent({ data, emit }: NodeProps<SortFrameNodeType>) {
  const [dir, setDir] = useNodeField(data, "dir");
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: sortIcon(dir), value: previewed(() => data.cachedResult), note: typedText(data, "column"), stock: "Frame Sort" }}>
      <InlineInputs node={data} emit={emit} />
      <SegToggle value={dir} options={SORT_DIR_OPTIONS} onChange={setDir} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── FILTER FRAME ──────────────────────────────────────────────────────────────

export const FILTER_OP_OPTIONS: { value: FilterOp; label: string }[] = [
  { value: "gt", label: "＞ greater than" },
  { value: "gte", label: "≥ at least" },
  { value: "lt", label: "＜ less than" },
  { value: "lte", label: "≤ at most" },
  { value: "eq", label: "＝ equals" },
  { value: "neq", label: "≠ not equal" },
  { value: "contains", label: "contains" },
  { value: "startsWith", label: "starts with" },
  { value: "endsWith", label: "ends with" },
  { value: "isblank", label: "is blank" },
  { value: "notblank", label: "not blank" },
];

export const FILTER_OP_OPTIONS_WITH_ERROR: { value: FilterOp; label: string }[] = [
  ...FILTER_OP_OPTIONS,
  { value: "noterror", label: "no error" },
  { value: "iserror", label: "has error" },
];

const FILTER_OP_OPTIONS_WITH_LIST: { value: FilterOp; label: string }[] = [
  ...FILTER_OP_OPTIONS_WITH_ERROR,
  { value: "listContains", label: "list contains" },
  { value: "listContainsAny", label: "list contains any" },
  { value: "listContainsAll", label: "list contains all" },
  { value: "listEmpty", label: "list is empty" },
];

const FILTER_OP_SIGN: Partial<Record<FilterOp, string>> = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=", neq: "≠" };

export const VALUELESS_OPS: ReadonlySet<FilterOp> = VALUELESS_FILTER_OPS;

export const TEXT_MATCH_OPS: ReadonlySet<FilterOp> = new Set(["eq", "neq", "contains", "startsWith", "endsWith"]);

export function MatchCaseButton({ on, onToggle, label = "Aa", title = "Match case. Off matches text like Excel's = does." }: { on: boolean; onToggle: () => void; label?: string; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={on}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        flexShrink: 0, fontSize: 11, lineHeight: 1, padding: "3px 5px",
        border: "1px solid var(--border)", borderRadius: 4, cursor: "pointer",
        background: on ? "var(--node-accent, var(--accent))" : "transparent",
        color: on ? "var(--surface)" : "var(--text-muted)",
      }}
    >
      {label}
    </button>
  );
}

export const FILTER_COMBINE_OPTIONS: { value: FilterCombine; label: string; title: string }[] = [
  { value: "and", label: "AND", title: "Keep rows matching every condition" },
  { value: "or", label: "OR", title: "Keep rows matching any condition" },
];

export function FilterFrameComponent({ data, emit }: NodeProps<FilterFrameNodeType>) {
  const connected = useConnectedInputs(data.id);
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const [combine, setCombine] = useNodeField(data, "combine");
  const [cfg, setCfg] = useState<Record<string, FilterCondConfig>>(() => ({ ...data.condConfig }));
  const strLiterals = (data.stringLiterals ??= {});
  const pairs = data.valuePairKeys();

  const rowCfg = (id: string): FilterCondConfig => cfg[id] ?? data.condConfig[id] ?? { op: "gt" };
  const updateCfg = (id: string, patch: Partial<FilterCondConfig>) => {
    const next = { ...rowCfg(id), ...patch };
    setCfg((c) => ({ ...c, [id]: next }));
    data.condConfig[id] = next;
    void processGraph(data.id);
  };
  const setStr = (key: string, v: string) => {
    strLiterals[key] = v;
    void processGraph(data.id);
  };

  /** One condition as typed, or how many there are. */
  function filterNote(): string | undefined {
    if (pairs.length !== 1) return `${pairs.length} conditions`;
    const [colKey, valKey] = pairs[0];
    const column = typedText(data, colKey);
    if (!column) return undefined;
    const c = rowCfg(colKey.slice(6));
    const word = FILTER_OP_SIGN[c.op] ?? FILTER_OP_OPTIONS_WITH_LIST.find((o) => o.value === c.op)?.label ?? c.op;
    if (VALUELESS_OPS.has(c.op)) return `${column} ${word}`;
    return `${column} ${word} ${typedText(data, valKey) ?? "…"}`;
  }

  async function addPair() {
    data.addValuePair();
    await getOwningView(data.id)?.rerenderNode(data.id);
    await processEdited(data.id, [], { topology: true });
  }

  async function removePair(aKey: string, bKey: string) {
    await dropInputCables(data.id, [aKey, bKey]);
    data.removeValuePair(aKey);
    await getOwningView(data.id)?.rerenderNode(data.id);
    bumpConnectionVersion();
    await processEdited(data.id, [], { topology: true });
  }

  return (
    <NodeShell node={data} emit={emit} hideOutputSockets iconCollapse={{ icon: FILTER_ICON, value: previewed(() => data.cachedResult), hover: filterNote(), stock: "Frame Filter" }}>
      {collapsed ? (
        <CollapsedInputPill node={data} emit={emit} keys={["frame", ...pairs.flat()]} />
      ) : (
        <>
          <InlineInputs node={data} emit={emit} keys={["frame"]} />
          {pairs.length > 1 && (
            <SegToggle value={combine} options={FILTER_COMBINE_OPTIONS} onChange={setCombine} />
          )}
          {pairs.map(([colKey, valKey], i) => {
            const id = colKey.slice(6);
            const c = rowCfg(id);
            return (
              <div key={colKey} className="solenoid-node__pair-group solenoid-node__pair-group--headed">
                {pairs.length > 1 && <PairHead title="Remove this condition" onRemove={() => void removePair(colKey, valKey)} />}
                <MeasuredSocketRow side="input" socketKey={colKey} nodeId={data.id} emit={emit} payload={data.inputs[colKey]!.socket}>
                  <span className="solenoid-node__io-label">Column{pairs.length > 1 ? ` ${i + 1}` : ""}</span>
                  {connected.has(colKey) ? (
                    <span className="solenoid-node__io-wired" title="Driven by an incoming cable">↩ wired</span>
                  ) : (
                    <ColumnPickerField nodeId={data.id} frameInput="frame" value={strLiterals[colKey]} onChange={(v) => setStr(colKey, v)} />
                  )}
                </MeasuredSocketRow>
                <ArgSelect value={c.op} options={FILTER_OP_OPTIONS_WITH_LIST} onChange={(op) => updateCfg(id, { op })} />
                {(!VALUELESS_OPS.has(c.op) || connected.has(valKey)) && (
                <MeasuredSocketRow side="input" socketKey={valKey} nodeId={data.id} emit={emit} payload={data.inputs[valKey]!.socket}>
                  <span className="solenoid-node__io-label">Value</span>
                  {connected.has(valKey) ? (
                    <span className="solenoid-node__io-wired" title={VALUELESS_OPS.has(c.op) ? "Ignored by this condition" : "Driven by an incoming cable"}>↩ wired</span>
                  ) : (
                    <InlineTextField value={strLiterals[valKey]} onChange={(v) => setStr(valKey, v)} />
                  )}
                  {TEXT_MATCH_OPS.has(c.op) && (
                    <MatchCaseButton on={c.matchCase ?? false} onToggle={() => updateCfg(id, { matchCase: !c.matchCase })} />
                  )}
                </MeasuredSocketRow>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className="solenoid-node__add-input"
            onClick={(e) => { e.stopPropagation(); void addPair(); }}
          >
            Add Condition
          </button>
        </>
      )}
      <MeasuredSocketRow side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={data.outputs.frame!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      {/* The complement stays a lazy ref: a chip here would collect a frame nobody asked for. */}
      <MeasuredSocketRow side="output" socketKey="dropped" nodeId={data.id} emit={emit} payload={data.outputs.dropped!.socket}>
        <span className="solenoid-node__io-label">Dropped</span>
      </MeasuredSocketRow>
    </NodeShell>
  );
}

// ─── JOIN ──────────────────────────────────────────────────────────────────────

const JOIN_HOW_OPTIONS: OpOption<JoinHow>[] = [
  { value: "inner", label: "Inner", title: "Only rows that match in both" },
  { value: "left", label: "Left", title: "All left rows. Unmatched right side is blank." },
  { value: "right", label: "Right", title: "All right rows. Unmatched left side is blank." },
  { value: "outer", label: "Outer", title: "All rows from both sides" },
  { value: "semi", label: "Semi", title: "Left rows with a match in right. Keeps left columns only." },
  { value: "anti", label: "Anti", title: "Left rows with no match in right. Keeps left columns only." },
  { value: "asof", label: "As-of", title: "Nearest match on a sorted number or date key. No exact match required." },
  { value: "cross", label: "Cross", title: "Every left row paired with every right row. No keys." },
];

const ASOF_DIRECTION_OPTIONS: { value: AsofDirection; label: string; title: string }[] = [
  { value: "backward", label: "≤", title: "Latest right key at or before the left key" },
  { value: "forward", label: "≥", title: "Earliest right key at or after the left key" },
  { value: "nearest", label: "≈", title: "Whichever right key is closest" },
];

const unmatchedTitle = (how: JoinHow, other: string) =>
  `Rows with no match in the ${other} table${how === "inner" ? ", so they aren't in the result" : `. Their ${other} columns are blank`}. ${how === "asof" ? "" : "If they should match, check the spelling and the capital letters."}`.trim();

const repeatedTitle = (other: string) =>
  `Rows that match more than one row in the ${other} table, so they're in the result once for each. A total counts them every time.`;

export function JoinComponent({ data, emit }: NodeProps<JoinNodeType>) {
  const [how, setHow] = useNodeField(data, "how");
  const [asofDirection, setAsofDirection] = useNodeField(data, "asofDirection");
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: joinIcon(how), value: previewed(() => data.cachedResult), note: String(JOIN_HOW_OPTIONS.find((o) => o.value === how)?.label ?? how), stock: "Join" }}>
      {/* Collapsed, one InlineInputs carries every input, so the card shows one pill, not one per group. */}
      {collapsed ? <InlineInputs node={data} emit={emit} keys={["left", "right", "leftKey", "rightKey", "tolerance"]} /> : <>
      <InlineInputs node={data} emit={emit} keys={["left", "right"]} />
      <CardSection label="Keys">
        <InlineInputs node={data} emit={emit} keys={["leftKey", "rightKey", "tolerance"]} />
      </CardSection>
      </>}
      <ArgSelect value={how} options={JOIN_HOW_OPTIONS} onChange={setHow} />
      {how === "asof" && <SegToggle value={asofDirection} options={ASOF_DIRECTION_OPTIONS} onChange={setAsofDirection} />}
      <RowCountNote label="Unmatched left rows" count={data.cachedLeftUnmatched} title={unmatchedTitle(how, "right")} />
      <RowCountNote label="Unmatched right rows" count={data.cachedRightUnmatched} title={unmatchedTitle(how, "left")} />
      <RowCountNote label="Repeated left rows" count={data.cachedLeftRepeated} title={repeatedTitle("right")} />
      <RowCountNote label="Repeated right rows" count={data.cachedRightRepeated} title={repeatedTitle("left")} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── COLUMNS (KEEP / DROP) ───────────────────────────────────────────────────

const COLUMNS_OP_OPTIONS = (Object.entries(COLUMNS_OP_META) as [ColumnsOp, { label: string; description: string; fx: string }][])
  .map(([value, m]) => ({ value, label: m.label, title: m.description }));

export function ColumnsComponent({ data, emit }: NodeProps<ColumnsNodeType>) {
  const [op, setOp] = useNodeField(data, "op");
  const named = csvList(typedText(data, "columns")).filter(Boolean).join(", ");
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: pickColumnsIcon(op), value: previewed(() => data.cachedResult), hover: named }}>
      <InlineInputs node={data} emit={emit} labelFor={(k) => (k === "columns" ? COLUMNS_OP_META[op].label : (data.inputs[k]?.label ?? k))} />
      <OpSelect value={op} onChange={setOp} options={COLUMNS_OP_OPTIONS} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── GROUP BY / PIVOT (shared aggregate-op selector) ─────────────────────────

export const AGG_OP_OPTIONS: { value: AggOp; label: string }[] =
  (Object.keys(AGG_OP_META) as AggOp[])
    .filter((op) => !AGG_OP_META[op].pivotOnly)
    .map((value) => ({ value, label: AGG_OP_META[value].label }));

const GROUP_TOTAL_OPTIONS = [
  { value: "0", label: "No totals" }, { value: "1", label: "Grand total" }, { value: "2", label: "Grand + subtotals" },
  { value: "-1", label: "Grand at start" }, { value: "-2", label: "Grand + sub at start" },
];

export function GroupByFrameComponent({ data, emit }: NodeProps<GroupByFrameNodeType>) {
  const [agg, setAgg] = useNodeField(data, "agg");
  const [totalDepth, setTotalDepth] = useNodeField(data, "totalDepth");
  const keys = typedText(data, "keys");
  const groupNote = keys && `${AGG_OP_META[agg].label} by ${keys}`;
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: GROUP_ICON, value: previewed(() => data.cachedResult), hover: groupNote, stock: "GROUPBY" }}>
      <InlineInputs node={data} emit={emit} />
      <ArgSelect value={agg} options={AGG_OP_OPTIONS} onChange={setAgg} />
      <ArgSelect value={String(totalDepth)} options={GROUP_TOTAL_OPTIONS} onChange={(v) => setTotalDepth(Number(v))} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── PIVOT (full Excel PIVOTBY) ────────────────────────────────────────────────

const PIVOT_CABLE_ONLY = new Set(["rowFields", "colFields", "values", "filter"]);
const splitNames = (s: string | undefined) => csvList(s).filter(Boolean);

function pivotSummary(data: PivotNodeType): string {
  const rows = splitNames(data.stringLiterals?.rowFields);
  const cols = splitNames(data.stringLiterals?.colFields);
  const vals = splitNames(data.stringLiterals?.values);
  if (!rows.length && !cols.length && !vals.length) return "Not configured";
  const parts: string[] = [];
  if (rows.length) parts.push(`Rows: ${rows.join(", ")}`);
  if (cols.length) parts.push(`Cols: ${cols.join(", ")}`);
  if (vals.length) parts.push(`Σ ${vals.map((v) => `${v} (${AGG_OP_META[data.funcs?.[v] ?? data.agg].label})`).join(", ")}`);
  // A field dragged out of the values is off the pivot, so off its summary.
  const calcs = data.valuePairKeys()
    .map(([name], i) => (calcIsOff(data.calcPlace, name.slice(8)) ? "" : calcFieldName(data, name.slice(8), i)))
    .filter(Boolean);
  if (calcs.length) parts.push(`λ ${calcs.join(", ")}`);
  return parts.join(" · ");
}

const PIVOT_ROW_OUTPUTS = ["rowTotals", "colTotals"] as const;

export function PivotComponent({ data, emit }: NodeProps<PivotNodeType>) {
  const openEditor = (e: MouseEvent<HTMLButtonElement>) => {
    const { accent } = readChipPopupStyle(e.currentTarget);
    pivotEditor.open({ node: data, nodeId: data.id, title: nodeDisplayName(data), accent });
  };
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets={PIVOT_ROW_OUTPUTS}>
      <InlineInputs node={data} emit={emit} keys={["frame", "rowFields", "colFields", "values", "filter"]} cableOnlyKeys={PIVOT_CABLE_ONLY} />
      <button
        type="button"
        className="solenoid-node__pivot-config"
        onClick={openEditor}
        onPointerDown={stopDragStart}
        onMouseDown={(e) => e.stopPropagation()}
      >
        Configure fields…
      </button>
      <div className="solenoid-node__pivot-summary" title={pivotSummary(data)}>{pivotSummary(data)}</div>
      <CardSection label="Calculated fields" collapsible defaultOpen={data.valuePairKeys().length > 0} sockets={{ node: data, emit, keys: data.valuePairKeys().flat() }}>
        <PairedExtensibleInputs node={data} emit={emit} rowNoun="calculated field" minRows={0} />
      </CardSection>
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      <PivotTotalsRow data={data} emit={emit} socketKey="rowTotals" label="Row Totals" />
      <PivotTotalsRow data={data} emit={emit} socketKey="colTotals" label="Column Totals" />
    </NodeShell>
  );
}

/** An exported totals output on its own row under the table, so it never shares the table's socket. */
function PivotTotalsRow({ data, emit, socketKey, label }: { data: PivotNodeType; emit: Emit; socketKey: "rowTotals" | "colTotals"; label: string }) {
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  const port = data.outputs[socketKey];
  if (!port) return null;
  const value = cableValueStore.get(data.id, socketKey);
  return (
    <MeasuredSocketRow side="output" socketKey={socketKey} nodeId={data.id} emit={emit} payload={port.socket}>
      <span className="solenoid-node__io-label">{label}</span>
      <span className="solenoid-node__output-value" style={{ display: "flex", justifyContent: "flex-end" }}>
        {isFrameValue(value) ? <FrameChip value={value} label={`${nodeDisplayName(data)}: ${label.toLowerCase()}`} size="sm" /> : "—"}
      </span>
    </MeasuredSocketRow>
  );
}

export function UnpivotComponent({ data, emit }: NodeProps<UnpivotNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── NEST / UNNEST (frame ⟷ cube) ────────────────────────────────────────────

export function NestComponent({ data, emit }: NodeProps<NestNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <CubeDisplay cube={data.cachedResult} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function UnnestComponent({ data, emit }: NodeProps<UnnestNodeType>) {
  const result = data.cachedResult;
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      {/* Peeling a deeper cube yields a Cube; flattening the last level yields a Frame. */}
      {isCubeValue(result)
        ? <CubeDisplay cube={result} label={nodeDisplayName(data)} />
        : <FrameDisplay frame={result} label={nodeDisplayName(data)} />}
    </NodeShell>
  );
}

// ─── APPEND / RENAME ─────────────────────────────────────────────────────────

export function AppendComponent({ data, emit }: NodeProps<AppendNodeType>) {
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: APPEND_ICON, value: previewed(() => data.cachedResult), stock: "Append" }}>
      <ExtensibleInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function BindColumnsComponent({ data, emit }: NodeProps<BindColumnsNodeType>) {
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: BIND_ICON, value: previewed(() => data.cachedResult), stock: "Bind Columns" }}>
      <ExtensibleInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function RenameComponent({ data, emit }: NodeProps<RenameNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function SplitColumnComponent({ data, emit }: NodeProps<SplitColumnNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function AddIndexComponent({ data, emit }: NodeProps<AddIndexNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── TIMESAVER CLEANUP VERBS ─────────────────────────────────────────────────────

const FILL_DIR_OPTIONS: { value: FillDir; label: string; title: string }[] = [
  { value: "down", label: "Down", title: "Carry the last present value forward over blanks" },
  { value: "up", label: "Up", title: "Carry the next present value backward over blanks" },
];

export function FillBlanksComponent({ data, emit }: NodeProps<FillBlanksNodeType>) {
  const [dir, setDir] = useNodeField(data, "dir");
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <SegToggle value={dir} options={FILL_DIR_OPTIONS} onChange={setDir} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

const REPLACE_MODE_OPTIONS: { value: ReplaceMode; label: string; title: string }[] = [
  { value: "cell", label: "Whole cell", title: "Replace cells whose whole value equals Find (numbers match numerically)" },
  { value: "substring", label: "Substring", title: "Rewrite occurrences of Find inside text cells" },
];

export function ReplaceValuesComponent({ data, emit }: NodeProps<ReplaceValuesNodeType>) {
  const [mode, setMode] = useNodeField(data, "mode");
  const [matchCase, setMatchCase] = useNodeField(data, "matchCase");
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} trailing={{ find: <MatchCaseButton on={matchCase} onToggle={() => setMatchCase(!matchCase)} title="Match case. Off finds text whatever its case." /> }} />
      <SegToggle value={mode} options={REPLACE_MODE_OPTIONS} onChange={setMode} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function MergeColumnsComponent({ data, emit }: NodeProps<MergeColumnsNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

const HEADER_OP_OPTIONS = (Object.entries(HEADER_OP_META) as [HeaderOp, { label: string; description: string }][])
  .map(([value, m]) => ({ value, label: m.label, title: m.description }));

export function HeadersComponent({ data, emit }: NodeProps<HeadersNodeType>) {
  const [action, setAction] = useNodeField(data, "action");
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <ArgSelect value={action} onChange={setAction} options={HEADER_OP_OPTIONS} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

const BLANK_ROW_OPTIONS = (Object.entries(BLANK_ROW_OP_META) as [BlankRowMode, { label: string; description: string }][])
  .map(([value, m]) => ({ value, label: m.label, title: m.description }));

export function DropBlankRowsComponent({ data, emit }: NodeProps<DropBlankRowsNodeType>) {
  const [mode, setMode] = useNodeField(data, "mode");
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <ArgSelect value={mode} onChange={setMode} options={BLANK_ROW_OPTIONS} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── DECISION MATRIX ───────────────────────────────────────────────────────────

const DECISION_NORMALIZE_OPTIONS: { value: DecisionNormalize; label: string; title: string }[] = [
  { value: "none", label: "Raw", title: "Use the numbers as they are. Right when every column shares one scale, like all out of 10." },
  { value: "max", label: "÷ Max", title: "Divide each column by its biggest value so each tops out at 1. Puts dollars and out-of-10 scores on the same footing." },
  { value: "range", label: "Range", title: "Stretch each column so its lowest value is 0 and its highest 1. Spreads out ratings that all sit between 6 and 10." },
  { value: "rank", label: "Rank", title: "Keep only each column's order, worst 0 to best 1. An extreme value counts no more than its place in line." },
];

const DECISION_DETAIL_OPTIONS: { value: DecisionDetail; label: string; title: string }[] = [
  { value: "summary", label: "Summary", title: "Output just Option · Score · Rank" },
  { value: "breakdown", label: "Breakdown", title: "Add a signed column per criterion: its weighted contribution. The contributions sum to the Score." },
];

export function DecisionMatrixComponent({ data, emit }: NodeProps<DecisionMatrixNodeType>) {
  const [normalize, setNormalize] = useNodeField(data, "normalize");
  const [detail, setDetail] = useNodeField(data, "detail");

  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <CardSection label="Normalize" title="The fallback for a criterion whose Weights-frame Norm cell is blank.">
        <SegToggle value={normalize} options={DECISION_NORMALIZE_OPTIONS} onChange={setNormalize} />
      </CardSection>
      <CardSection label="Output">
        <SegToggle value={detail} options={DECISION_DETAIL_OPTIONS} onChange={setDetail} />
      </CardSection>
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── DECISION SENSITIVITY ───────────────────────────────────────────────────────

const SENSITIVITY_MODES: { value: SensitivityMode; label: string; title: string }[] = [
  { value: "scenarios", label: "Scenarios", title: "Re-rank under each named set of weights." },
  { value: "flips", label: "Flip points", title: "For each criterion, the weight at which another option would win." },
];

export function DecisionSensitivityComponent({ data, emit }: NodeProps<DecisionSensitivityNodeType>) {
  const [normalize, setNormalize] = useNodeField(data, "normalize");
  const [mode, setModeField] = useNodeField(data, "mode");
  async function pickMode(next: SensitivityMode) {
    const { outputChanged } = data.setMode(next);
    const editor = getOwningEditor(data.id), view = getOwningView(data.id);
    if (outputChanged && editor && view) await retypeOutputCables(editor, view, data.id, "cube");
    if (view) await view.rerenderNode(data.id);
    setModeField(next);
  }
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <SegToggle value={mode} options={SENSITIVITY_MODES} onChange={(m) => void pickMode(m)} />
      <CardSection label="Normalize" title="The fallback for a criterion whose Norm cell is blank.">
        <SegToggle value={normalize} options={DECISION_NORMALIZE_OPTIONS} onChange={setNormalize} />
      </CardSection>
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── CHOICE LADDER ──────────────────────────────────────────────────────────────

export function ChoiceLadderComponent({ data, emit }: NodeProps<ChoiceLadderNodeType>) {
  const [normalize, setNormalize] = useNodeField(data, "normalize");
  const [, bump] = useState(0);
  const act = (a: LadderAction) => { void applyLadderAction(data.id, a).then(() => bump((n) => n + 1)); };
  const payload = data.cachedChart && !isSolError(data.cachedChart) && data.cachedChart.payload?.kind === "ladder" ? data.cachedChart.payload : null;
  const live = new Set((payload?.choices ?? []).map((n) => n.toLowerCase()));
  const frameOut = data.outputs.frame;
  const chartOutPort = data.outputs.chart;
  const chart = data.cachedChart && !isSolError(data.cachedChart) ? data.cachedChart : null;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      <CardSection label="Normalize" title="The fallback for a criterion whose Weights-frame Norm cell is blank.">
        <SegToggle value={normalize} options={DECISION_NORMALIZE_OPTIONS} onChange={setNormalize} />
      </CardSection>
      {data.choices.length > 0 && (
        <CardSection label="Your picks" title="Options taken at forks.">
          <div className="solenoid-ladder-picks">
            {data.choices.map((c) => (
              <span key={c} className={`solenoid-ladder-pick${live.has(c.toLowerCase()) ? "" : " is-dropped"}`}>
                {c}
                <button type="button" aria-label={`Undo ${c}`} onPointerDown={stopDragStart} onClick={() => act({ remove: c })}>×</button>
              </span>
            ))}
            <button type="button" className="solenoid-ladder-reset" onPointerDown={stopDragStart} onClick={() => act({ reset: true })}>Clear</button>
          </div>
        </CardSection>
      )}
      {frameOut && (
        <MeasuredSocketRow hero side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={frameOut.socket}>
          <div style={{ width: "100%" }}>
            <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
          </div>
        </MeasuredSocketRow>
      )}
      {chartOutPort && (
        <MeasuredSocketRow hero side="output" socketKey="chart" nodeId={data.id} emit={emit} payload={chartOutPort.socket}>
          {chart
            ? <div className="solenoid-node__display-value solenoid-node__display-value--chip"><ChartChip value={chart} /></div>
            : <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>}
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

export function AllocatorComponent({ data, emit }: NodeProps<AllocatorNodeType>) {
  const [mode, setMode] = useNodeField(data, "mode");
  // The amount socket stays when its field hides, so no cable is left on an undrawn dot.
  const cableOnly = mode === "minProportional" ? BUDGET_CABLE_ONLY_PROP : undefined;
  return (
    <NodeShell node={data} emit={emit}>
      <ArgSelect value={mode} onChange={setMode} options={ALLOCATE_MODE_OPTIONS} />
      <InlineInputs node={data} emit={emit} cableOnlyKeys={cableOnly} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── PAYOFF PLANNER ──────────────────────────────────────────────────────────
const PAYOFF_ORDER_OPTIONS: { value: PayoffOrder; label: string; title: string }[] =
  (Object.entries(PAYOFF_ORDER_META) as [PayoffOrder, { label: string; description: string }][])
    .map(([value, m]) => ({ value, label: m.label, title: m.description }));
const PAYOFF_VIEW_OPTIONS: { value: "summary" | "schedule"; label: string; title: string }[] = [
  { value: "summary", label: "Summary", title: "One row per debt: months to clear, interest paid, payoff date" },
  { value: "schedule", label: "Schedule", title: "One row per month: each debt's remaining balance" },
];

export function PayoffPlannerComponent({ data, emit }: NodeProps<PayoffPlannerNodeType>) {
  const [order, setOrder] = useNodeField(data, "order");
  const [mode, setMode] = useNodeField(data, "mode");
  return (
    <NodeShell node={data} emit={emit}>
      <SegToggle value={order} options={PAYOFF_ORDER_OPTIONS} onChange={setOrder} />
      <InlineInputs node={data} emit={emit} />
      <SegToggle value={mode} options={PAYOFF_VIEW_OPTIONS} onChange={setMode} />
      <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── GROUP COST SETTLE ───────────────────────────────────────────────────────
const SETTLE_SPLIT_OPTIONS: { value: "equal" | "weighted"; label: string; title: string }[] = [
  { value: "equal", label: "Equal split", title: "Everyone owes the same share" },
  { value: "weighted", label: "By Share", title: "Each person owes in proportion to their Share column (blank = 1)" },
];
const SETTLE_MODE_OPTIONS: { value: SettleMode; label: string; title: string }[] = [
  { value: "totals", label: "Totals", title: "One row per person: what each Paid, split by an optional Share weight" },
  { value: "transactions", label: "Transactions", title: "A cube ledger of expenses: each Amount, who Paid, and who it is For, split equally" },
];

export function SettleComponent({ data, emit }: NodeProps<SettleNodeType>) {
  const [mode, setModeMirror] = useState<SettleMode>(data.mode);
  useEffect(() => { setModeMirror(data.mode); }, [data.mode]);
  const [split, setSplit] = useNodeField(data, "split");

  async function pickMode(next: SettleMode) {
    if (next === data.mode) return;
    data.setMode(next);
    setModeMirror(next);
    const ed = getOwningEditor(data.id);
    const inSock = data.inputs.in?.socket;
    if (ed && inSock) {
      for (const c of ed.getConnections()) {
        if (c.target !== data.id || c.targetInput !== "in") continue;
        const srcSock = ed.getNode(c.source)?.outputs?.[c.sourceOutput]?.socket;
        const fits = srcSock instanceof SolenoidSocket && srcSock.canConnectTo(inSock);
        if (fits) cableGhostStore.commit(c.id); else cableGhostStore.mark(c.id);
      }
    }
    const view = getOwningView(data.id);
    const retyped = ed && view ? reconcileTypesAfterEdit(ed, view) : [];
    await getOwningView(data.id)?.rerenderNode(data.id);
    await processEdited(data.id, retyped, { topology: true });
  }

  const transfersOut = data.outputs.transfers;
  const netOut = data.outputs.net;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <SegToggle value={mode} options={SETTLE_MODE_OPTIONS} onChange={(m) => void pickMode(m)} />
      <InlineInputs node={data} emit={emit} />
      {mode === "totals" && <SegToggle value={split} options={SETTLE_SPLIT_OPTIONS} onChange={setSplit} />}
      {/* The per-person chip sits on top; the settle-up output is the hero at the bottom. */}
      {netOut && (
        <MeasuredSocketRow side="output" socketKey="net" nodeId={data.id} emit={emit} payload={netOut.socket}>
          <span className="solenoid-node__io-label">NET</span>
          <span className="solenoid-node__output-value" style={{ display: "flex", justifyContent: "flex-end" }}>
            {isFrameValue(data.cachedNet) ? <FrameChip value={data.cachedNet} label={`${nodeDisplayName(data)}: net`} size="sm" /> : "—"}
          </span>
        </MeasuredSocketRow>
      )}
      {transfersOut && (
        <MeasuredSocketRow hero side="output" socketKey="transfers" nodeId={data.id} emit={emit} payload={transfersOut.socket}>
          <div style={{ width: "100%" }}>
            <span className="solenoid-node__io-label" style={{ display: "block", marginBottom: 2 }}>WHO PAYS WHOM</span>
            <FrameDisplay frame={previewed(() => data.cachedResult)} label={`${nodeDisplayName(data)}: transfers`} />
          </div>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

// ─── RECONCILE ───────────────────────────────────────────────────────────────

export function ReconcileComponent({ data, emit }: NodeProps<ReconcileNodeType>) {
  const reconcileCollapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const frameOut = data.outputs.frame;
  const summaryOut = data.outputs.summary;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      {reconcileCollapsed ? <InlineInputs node={data} emit={emit} keys={["left", "right", "key", "priceColumn", "qtyColumn"]} /> : <>
      <InlineInputs node={data} emit={emit} keys={["left", "right"]} />
      <CardSection label="Columns">
        <InlineInputs node={data} emit={emit} keys={["key", "priceColumn", "qtyColumn"]} />
      </CardSection>
      </>}
      {frameOut && (
        <MeasuredSocketRow hero side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={frameOut.socket}>
          <div style={{ width: "100%" }}>
            <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
          </div>
        </MeasuredSocketRow>
      )}
      {summaryOut && (
        <MeasuredSocketRow hero side="output" socketKey="summary" nodeId={data.id} emit={emit} payload={summaryOut.socket}>
          {/* The markdown summary renders here; the raw markdown also flows out the socket. */}
          {data.cachedSummary ? (
            <MarkdownDiv
              className="solenoid-node__display-value solenoid-node__md"
              style={{ width: "100%", fontFamily: "var(--font-sans)", fontSize: 11.5, textAlign: "left", color: "var(--text)" }}
              markdown={data.cachedSummary}
              nodeId={data.id}
            />
          ) : (
            <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>
          )}
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

// ─── SPLIT FRAME ───────────────────────────────────────────────────────────────

const SPLIT_COLTYPE_OPTIONS: { value: SplitColType; label: ReactNode; title: string }[] = [
  { value: "all", label: "All", title: "Keep every column. A text or date column leaves no Matrix." },
  { value: "number", label: <TypeIcon type="number" />, title: "Keep only number columns" },
  { value: "date", label: <TypeIcon type="date" />, title: "Keep only date columns, as a date matrix." },
  { value: "logical", label: <TypeIcon type="logical" />, title: "Keep only logical columns. The Matrix carries 1/0." },
  { value: "string", label: <TypeIcon type="text" />, title: "Keep only text columns, as a text matrix." },
];

export function SplitFrameComponent({ data, emit }: NodeProps<SplitFrameNodeType>) {
  const [colType, setColType] = useState<SplitColType>(data.colType);
  useEffect(() => { setColType(data.colType); }, [data.colType]);
  const matrix = data.cachedMatrix;
  const headers = data.cachedHeaders;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      <SegToggle value={colType} options={SPLIT_COLTYPE_OPTIONS} onChange={(next) => { setColType(next); void applySplitColType(data, next); }} />
      <MeasuredSocketRow side="output" socketKey="matrix" nodeId={data.id} emit={emit} payload={data.outputs.matrix!.socket}>
        <span className="solenoid-node__io-label">Matrix</span>
        <span className="solenoid-node__output-value" style={{ display: "flex", justifyContent: "flex-end" }}>
          {matrix && matrix.length
            ? <ArrayChip value={matrix} label={`${nodeDisplayName(data)}: Matrix`} size="sm" elem={nodeOutputElemFamily(data.id, "matrix")} />
            : data.cachedMixed
              ? <span style={{ fontSize: 10, color: "var(--text-muted)", fontStyle: "italic" }} title="A frame with text or date columns has no number matrix. Pick Text or Date, or pull a column with Get Column.">mixed; use Get Column</span>
              : "—"}
        </span>
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="headers" nodeId={data.id} emit={emit} payload={data.outputs.headers!.socket}>
        <span className="solenoid-node__io-label">Headers</span>
        <span className="solenoid-node__output-value" style={{ display: "flex", justifyContent: "flex-end" }}>
          {headers && headers.length ? <ArrayChip value={headers} label={`${nodeDisplayName(data)}: Headers`} size="sm" elem={nodeOutputElemFamily(data.id, "headers")} /> : "—"}
        </span>
      </MeasuredSocketRow>
    </NodeShell>
  );
}

// ─── GET COLUMN ────────────────────────────────────────────────────────────────

const GET_COLUMN_READ_OPTIONS: { value: GetColumnReadAs; label: ReactNode; title: string }[] = [
  { value: "auto", label: "Auto", title: "Read the column as its own type" },
  { value: "number", label: <TypeIcon type="number" />, title: "Read the column as numbers" },
  { value: "text", label: <TypeIcon type="text" />, title: "Read the column as text" },
  { value: "date", label: <TypeIcon type="date" />, title: "Read the column as dates" },
  { value: "logical", label: <TypeIcon type="logical" />, title: "Read the column as logicals (TRUE/FALSE). A 0/1 or true/false column coerces." },
];

/** The type of a column's values as Auto read them, by the first that isn't blank or an error. */
function typeOfRead(values: unknown): FooterColType | undefined {
  // An upstream error (a Solver with no plan yet) arrives as one error value, not a list.
  if (!Array.isArray(values)) return undefined;
  const v = values.find((x) => x !== null && x !== undefined && x !== "" && !isSolError(x));
  if (v === undefined) return undefined;
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "logical";
  return isSolDate(v) ? "date" : "number";
}

export function GetColumnComponent({ data, emit }: NodeProps<GetColumnNodeType>) {
  const [readAs, setReadAs] = useState<GetColumnReadAs>(data.readAs);
  useEffect(() => { setReadAs(data.readAs); }, [data.readAs]);
  const [stat, setStatShown] = useState(data.stat);
  useEffect(() => { setStatShown(data.stat); }, [data.stat]);
  const setStat = (next: typeof stat) => { setStatShown(next); void applyGetColumnStat(data, next); };
  // The Summary offers what the values as read offer, as the table footer does: Auto reads the column as its own type.
  const shape = useFeedShape(data.id, "frame");
  const named = (data.stringLiterals.name ?? "").trim();
  // A name wired in has no literal to look up: the values as Auto read them carry the column's type.
  const ownType = shape.find((c) => c.name === named)?.type ?? (readAs === "auto" ? typeOfRead(data.cachedResult) : undefined);
  const readType: FooterColType = readAs === "text" ? "string" : readAs === "auto" ? (ownType ?? "number") as FooterColType : readAs;
  // The footer's rule: the pick while the read's type offers it, else the type's default.
  const shown = footerStatFor(readType, stat || undefined);
  const statOptions = STATS_BY_TYPE[readType].map((s) => ({ value: s, label: FOOTER_STAT_LABEL[s] }));

  return (
    <NodeShell node={data} emit={emit} hideOutputSockets iconCollapse={{ icon: COLUMN_ICON, value: data.cachedResult, note: typedText(data, "name"), stock: "Get Column" }}>
      <InlineInputs node={data} emit={emit} />
      <SegToggle
        value={readAs}
        options={GET_COLUMN_READ_OPTIONS}
        onChange={(next) => {
          setReadAs(next);
          void applyGetColumnReadAs(data, next);
        }}
      />
      {readAs === "date" && <DateOrderToggle node={data} />}
      <MeasuredSocketRow side="output" socketKey="values" nodeId={data.id} emit={emit} payload={data.outputs.values!.socket} hero>
        <ValueDisplay value={data.cachedResult} />
      </MeasuredSocketRow>
      <InlineOutputRows node={data} emit={emit} rows={[{
        key: "summary", label: FOOTER_STAT_LABEL[shown], value: data.cachedSummary as never,
        control: <ArgSelect value={shown} options={statOptions} onChange={setStat} />,
      }]} />
    </NodeShell>
  );
}

// ─── ADD COLUMN ────────────────────────────────────────────────────────────────

const ADD_COLUMN_OPTIONS: { value: AddColumnAddAs; label: ReactNode; title: string }[] = [
  { value: "number", label: <TypeIcon type="number" />, title: "Add a numeric column" },
  { value: "text", label: <TypeIcon type="text" />, title: "Add a text column" },
  { value: "date", label: <TypeIcon type="date" />, title: "Add a date column" },
  { value: "logical", label: <TypeIcon type="logical" />, title: "Add a logical column (TRUE/FALSE). A 0/1 list coerces." },
];

export function AddColumnComponent({ data, emit }: NodeProps<AddColumnNodeType>) {
  const [addAs, setAddAs] = useState<AddColumnAddAs>(data.addAs);
  useEffect(() => { setAddAs(data.addAs); }, [data.addAs]);

  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <SegToggle
        value={addAs}
        options={ADD_COLUMN_OPTIONS}
        onChange={(next) => { setAddAs(next); void applyAddColumnAddAs(data, next); }}
      />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── COMPUTED COLUMN ───────────────────────────────────────────────────────────

const COMPUTED_AS_OPTIONS: { value: ComputedColumnAs; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "number", label: "Number" },
  { value: "text", label: "Text" },
  { value: "date", label: "Date" },
  { value: "logical", label: "Boolean" },
];

export function ComputedColumnComponent({ data, emit }: NodeProps<ComputedColumnNodeType>) {
  const [expr, setExpr] = useState(data.expr);
  useEffect(() => { setExpr(data.expr); }, [data.expr]);
  const [addAs, setAddAs] = useNodeField(data, "addAs");
  const [, bumpBindings] = useState(0);
  const bind = useCallback((v: string, col: string) => {
    if (col) data.bindings[v] = col; else delete data.bindings[v];
    bumpBindings((x) => x + 1);
    void processGraph(data.id);
  }, [data]);
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      {/* A wired λ takes over and the field goes quiet. */}
      <FormulaField
        value={expr}
        placeholder="@price * @qty …"
        locked={false}
        onOpen={() => formulaPopup.open(data.id)}
      />
      <ArgSelect value={addAs} onChange={setAddAs} options={COMPUTED_AS_OPTIONS} />
      {/* Auto binds by name; a picked column always reads that column. */}
      {data.defVars.length > 0 && data.sourceColumns.length > 0 && data.defVars.map((v) => (
        <div key={v} className="solenoid-node__field-row" title={`Where ${v} reads from`}>
          <span className="solenoid-node__field-label">{v}</span>
          <ArgSelect
            value={data.bindings[v] ?? ""}
            onChange={(next) => bind(v, next)}
            options={[{ value: "", label: "auto" }, ...data.sourceColumns.map((c) => ({ value: c, label: c }))]}
          />
        </div>
      ))}
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── GET ROW ────────────────────────────────────────────────────────────────────

export function GetRowComponent({ data, emit }: NodeProps<GetRowNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── XLOOKUP (table / cube / widened list) ──────────────────────────────────────

// Filter's own ops in Filter's order, with the symbols kept for Excel parity; the four comparisons read as the lookup
// means them, the closest key rather than every one past it.
const LOOKUP_NEAREST: Partial<Record<LookupMatchMode, string>> = {
  lte: "≤ equal or nearest below",
  gte: "≥ equal or nearest above",
  lt: "＜ nearest below",
  gt: "＞ nearest above",
};
const LOOKUP_MATCH_OPTIONS = (FILTER_OP_OPTIONS as { value: LookupMatchMode; label: string }[])
  .map((o) => ({ value: o.value, label: LOOKUP_NEAREST[o.value] ?? o.label }));

const LOOKUP_SEARCH_OPTIONS: { value: LookupSearchMode; label: string; title: string }[] = [
  { value: "first", label: "First", title: "On duplicate keys, return the first match, scanning top to bottom" },
  { value: "last", label: "Last", title: "On duplicate keys, return the last match, scanning bottom to top" },
];

const XLOOKUP_OPTION_KEYS = ["ifNotFound"];
const LOOKUP_DIRECTION_OPTIONS: { value: LookupDirection; label: string; title: string }[] = [
  { value: "rows", label: "Rows", title: "Search a column, return a cell from the matched row" },
  { value: "columns", label: "Columns", title: "Search a row, return the matched column" },
];

export function XLookupComponent({ data, emit }: NodeProps<XLookupNodeType>) {
  const [matchMode, setMatchMode] = useNodeField(data, "matchMode");
  const [searchMode, setSearchMode] = useNodeField(data, "searchMode");
  const [direction, setDirectionState] = useState<LookupDirection>(data.direction);
  async function pickDirection(next: LookupDirection) {
    if (next === data.direction) return;
    setDirectionState(next);
    await dropInputCables(data.id, [...XLookupNode.axisKeys(data.direction)]);
    data.setDirection(next);
    await getOwningView(data.id)?.rerenderNode(data.id);
    await processEdited(data.id, [], { topology: true });
  }
  const fallback = useRowsInUse(data, XLOOKUP_OPTION_KEYS);
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  return (
    <NodeShell node={data} emit={emit}>
      <SegToggle value={direction} options={LOOKUP_DIRECTION_OPTIONS} onChange={(d) => void pickDirection(d)} />
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : ["frame", "lookup", ...XLookupNode.axisKeys(direction)]} />
      {!collapsed && <ArgSelect value={matchMode} options={LOOKUP_MATCH_OPTIONS} onChange={setMatchMode} />}
      {!collapsed && <CardSection
        label="Options"
        collapsible
        defaultOpen={fallback || searchMode !== "first"}
        sockets={{ node: data, emit, keys: XLOOKUP_OPTION_KEYS }}
      >
        <InlineInputs node={data} emit={emit} keys={XLOOKUP_OPTION_KEYS} />
        <SegToggle value={searchMode} options={LOOKUP_SEARCH_OPTIONS} onChange={setSearchMode} />
      </CardSection>}
      {/* ResultDisplay routes a whole-row or nested-cell return to its display. */}
      <ResultDisplay value={data.cachedResult} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── DESCRIBE / CORRELATION MATRIX ───────────────────────────────────────────
export function DescribeComponent({ data, emit }: NodeProps<DescribeNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

const CORR_METHOD_OPTIONS = (Object.keys(CORR_METHOD_META) as CorrMethod[]).map((m) => ({
  value: m, label: CORR_METHOD_META[m].label, title: CORR_METHOD_META[m].description,
}));

export function CorrMatrixComponent({ data, emit }: NodeProps<CorrMatrixNodeType>) {
  const [method, setMethod] = useNodeField(data, "method");
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <ArgSelect value={method} onChange={setMethod} options={CORR_METHOD_OPTIONS} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

export function KMeansComponent({ data, emit }: NodeProps<KMeansNodeType>) {
  const labelsOut = data.outputs.labels, centersOut = data.outputs.centers;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      {labelsOut && (
        <MeasuredSocketRow hero side="output" socketKey="labels" nodeId={data.id} emit={emit} payload={labelsOut.socket}>
          <div style={{ width: "100%" }}><ValueDisplay value={data.cachedLabels} /></div>
        </MeasuredSocketRow>
      )}
      {centersOut && (
        <MeasuredSocketRow hero side="output" socketKey="centers" nodeId={data.id} emit={emit} payload={centersOut.socket}>
          <div style={{ width: "100%" }}><FrameDisplay frame={previewed(() => data.cachedCenters)} label={nodeDisplayName(data)} /></div>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

const PCA_SCALE_OPTIONS: { value: "cov" | "corr"; label: string; title: string }[] = [
  { value: "cov", label: "Centered", title: "Covariance PCA: features keep their scale (prcomp's default)" },
  { value: "corr", label: "Standardized", title: "Correlation PCA: each feature is scaled to unit variance first (prcomp scale. = TRUE)" },
];

export function PcaComponent({ data, emit }: NodeProps<PcaNodeType>) {
  const [std, setStd] = useState<"cov" | "corr">(data.standardize ? "corr" : "cov");
  useEffect(() => { setStd(data.standardize ? "corr" : "cov"); }, [data.standardize]);
  const scoresOut = data.outputs.scores, loadingsOut = data.outputs.loadings, explainedOut = data.outputs.explained;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      <SegToggle value={std} options={PCA_SCALE_OPTIONS} onChange={(v) => { setStd(v); data.standardize = v === "corr"; void processGraph(data.id); }} />
      {scoresOut && (
        <MeasuredSocketRow hero side="output" socketKey="scores" nodeId={data.id} emit={emit} payload={scoresOut.socket}>
          <div style={{ width: "100%" }}><FrameDisplay frame={previewed(() => data.cachedScores)} label={nodeDisplayName(data)} /></div>
        </MeasuredSocketRow>
      )}
      {loadingsOut && (
        <MeasuredSocketRow hero side="output" socketKey="loadings" nodeId={data.id} emit={emit} payload={loadingsOut.socket}>
          <div style={{ width: "100%" }}><FrameDisplay frame={previewed(() => data.cachedLoadings)} label={nodeDisplayName(data)} /></div>
        </MeasuredSocketRow>
      )}
      {explainedOut && (
        <MeasuredSocketRow hero side="output" socketKey="explained" nodeId={data.id} emit={emit} payload={explainedOut.socket}>
          <div style={{ width: "100%" }}><ValueDisplay value={data.cachedExplained} /></div>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

export function LogisticComponent({ data, emit }: NodeProps<LogisticNodeType>) {
  const coefOut = data.outputs.coefficients, probOut = data.outputs.probabilities;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      {coefOut && (
        <MeasuredSocketRow hero side="output" socketKey="coefficients" nodeId={data.id} emit={emit} payload={coefOut.socket}>
          <div style={{ width: "100%" }}><FrameDisplay frame={previewed(() => data.cachedCoefficients)} label={nodeDisplayName(data)} /></div>
        </MeasuredSocketRow>
      )}
      {probOut && (
        <MeasuredSocketRow hero side="output" socketKey="probabilities" nodeId={data.id} emit={emit} payload={probOut.socket}>
          <div style={{ width: "100%" }}><ValueDisplay value={data.cachedProbabilities} /></div>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

// ─── WINDOW ───────────────────────────────────────────────────────────────────
const WINDOW_FN_OPTIONS = (Object.keys(WINDOW_FN_META) as WindowFn[]).map((f) => ({
  value: f, label: WINDOW_FN_META[f].label, title: WINDOW_FN_META[f].description,
}));

// The picks are the card's table; the items left ride a second output with their count. Order by and Cost are LAMBDA cards
// on the canvas, wired in, so the rule stays where it can be read.
export function GreedyQueueComponent({ data, emit }: NodeProps<GreedyQueueNodeType>) {
  const left = previewed(() => data.cachedLeft);
  const count = left && isFrameValue(left) ? frameRowCount(left) : null;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={QUEUE_TABLES} fullWiredKeys={QUEUE_WHOLE} />
      <QueueCardRules data={data} emit={emit} formulas={["order", "cost", "allowed"]} numbers={["budget", "perStep", "steps"]}
        columns={["orderColumn", "costColumn", "group", "step"]} whole={QUEUE_WHOLE} />
      <MeasuredSocketRow side="output" socketKey="picks" nodeId={data.id} emit={emit} payload={data.outputs.picks!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="left" nodeId={data.id} emit={emit} payload={data.outputs.left!.socket}>
        <span className="solenoid-node__io-label">Left</span>
        {count !== null && <span className="solenoid-node__io-wired">{count}</span>}
      </MeasuredSocketRow>
      {!!data.cachedOver && (
        <div className="solenoid-node__io-row" title="Picks over the budget on their own.">
          <span className="solenoid-node__io-label">Over budget</span>
          <span className="solenoid-node__io-wired">{data.cachedOver}</span>
        </div>
      )}
      <MeasuredSocketRow side="output" socketKey="total" nodeId={data.id} emit={emit} payload={data.outputs.total!.socket}>
        <span className="solenoid-node__io-label">Total</span>
        <ValueDisplay value={data.cachedTotal} />
      </MeasuredSocketRow>
    </NodeShell>
  );
}
/** Greedy Queue's and Local Search's face below their tables (tree/specs/canvas/config-popups.md § What stays on the card): folded sections of
 *  their formulas, numbers and column sockets (each open once one is used), the Edit Rules button and the rules they
 *  run by, one plain line each. Every setting is asked in the rules popup. */
const QUEUE_TABLES = ["items", "start", "transitions"];
function QueueCardRules({ data, emit, formulas, numbers, columns, whole }: {
  data: GreedyQueueNodeType | LocalSearchNodeType;
  emit: NodeProps<GreedyQueueNodeType>["emit"];
  formulas: string[];
  numbers: string[];
  columns: string[];
  whole: Set<string>;
}) {
  useSyncExternalStore(queueRules.subscribe, queueRules.version);
  const connected = useConnectedInputs(data.id);
  const formulasUsed = formulas.some((k) => connected.has(k));
  const numbersUsed = useRowsInUse(data, numbers);
  const columnsWired = columns.some((k) => connected.has(k));
  const steps = queueRuleSteps(data, connected);
  return (
    <>
      <CardSection label="Formulas" collapsible defaultOpen={formulasUsed} sockets={{ node: data, emit, keys: formulas }}>
        <InlineInputs node={data} emit={emit} keys={formulas} cableOnlyKeys={new Set(formulas)} fullWiredKeys={whole} />
      </CardSection>
      <CardSection label="Numbers" collapsible defaultOpen={numbersUsed} sockets={{ node: data, emit, keys: numbers }}>
        <InlineInputs node={data} emit={emit} keys={numbers} fullWiredKeys={whole} />
      </CardSection>
      <CardSection label="Columns" collapsible defaultOpen={columnsWired} sockets={{ node: data, emit, keys: columns }}>
        <InlineInputs node={data} emit={emit} keys={columns} cableOnlyKeys={new Set(columns)} fullWiredKeys={whole} />
      </CardSection>
      <CardOpenButton label="Edit Rules" onOpen={(el) => queueRules.open({ node: data, title: `${nodeDisplayName(data)}: Rules`, accent: readChipPopupStyle(el).accent })} />
      <div className="solenoid-pipeline">
        <div className="solenoid-pipeline__list nowheel">
          {steps.map((st, i) => (
            <div key={st.name} className="solenoid-pipeline__step solenoid-edit-frame__edit" title={`${st.name}: ${st.value}`}>
              <span className="solenoid-pipeline__num">{i + 1}</span>
              <span className="solenoid-pipeline__name">{st.name}</span>
              <span className="solenoid-edit-frame__value">{st.value}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
// Every input shows the wired card's whole name: a card named "Hours a machine works a day" says what the Budget means.
const QUEUE_WHOLE = new Set(["items", "orderColumn", "order", "costColumn", "cost", "transitions", "start", "allowed", "group", "step", "steps", "budget", "perStep"]);

// The improved plan is the card's table; the total and the moves made ride below it. Cost, Penalty and Allowed are
// LAMBDA cards on the canvas, as on Greedy Queue, so the plan it feeds in and the rule both stay in view.
export function LocalSearchComponent({ data, emit }: NodeProps<LocalSearchNodeType>) {
  const history = previewed(() => data.cachedHistory);
  const steps = history && isFrameValue(history) ? history : null;
  const moves = steps ? Math.max(0, frameRowCount(steps) - 1) : null;
  const lastOf = (name: string) => steps?.columns.find((c) => c.name === name)?.values[frameRowCount(steps) - 1];
  const refused = Number(lastOf("Not Allowed") ?? 0);
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={QUEUE_TABLES} fullWiredKeys={SEARCH_WHOLE} />
      <QueueCardRules data={data} emit={emit as unknown as NodeProps<GreedyQueueNodeType>["emit"]} formulas={["cost", "penalty", "allowed"]} numbers={["passes"]}
        columns={["costColumn", "group"]} whole={SEARCH_WHOLE} />
      <MeasuredSocketRow side="output" socketKey="plan" nodeId={data.id} emit={emit} payload={data.outputs.plan!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="total" nodeId={data.id} emit={emit} payload={data.outputs.total!.socket}>
        <span className="solenoid-node__io-label">Total</span>
        <ValueDisplay value={data.cachedTotal} />
      </MeasuredSocketRow>
      {refused > 0 && (
        <div className="solenoid-node__io-row" title="Items the plan leaves where Allowed if refuses them. No move found fits them all.">
          <span className="solenoid-node__io-label">Not allowed</span>
          <span className="solenoid-node__io-wired">{refused}</span>
        </div>
      )}
      <MeasuredSocketRow side="output" socketKey="history" nodeId={data.id} emit={emit} payload={data.outputs.history!.socket}>
        <span className="solenoid-node__io-label">Changes</span>
        {moves !== null && <span className="solenoid-node__io-wired">{lastOf("Kind") === "time limit" ? `${moves - 1}, time limit` : moves}</span>}
      </MeasuredSocketRow>
    </NodeShell>
  );
}

// The plan is the card's table; the best total and the limits, with their slack and shadow prices, ride below it.
export function SolverComponent({ data, emit }: NodeProps<SolverNodeType>) {
  const [goal, setGoal] = useNodeField(data, "goal");
  const [varType, setVarType] = useNodeField(data, "varType");
  const connected = useConnectedInputs(data.id);
  // Balancing reads the goal column alone: with a goal formula wired it stays, under a caption saying it isn't used,
  // as Chart Builder's options its chart ignores do (DESIGN.md § Card sections).
  const balanceIdle = connected.has("goalFormula");
  const limits = previewed(() => data.cachedLimits);
  const count = limits && isFrameValue(limits) ? frameRowCount(limits) : null;
  // A held plan's outputs don't change, so the pass doesn't redraw the card: it reads its staleness at each pass's end.
  const stale = useSyncExternalStore(cableValueStore.subscribe, () => data.cachedStale);
  // Collapsed, one InlineInputs carries every input, so the card draws one pill.
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : ["options"]} cableOnlyKeys={SOLVER_LAMBDA} fullWiredKeys={SOLVER_WHOLE} />
      {!collapsed && <>
      <CardSection label="Goal" collapsible sockets={{ node: data, emit, keys: balanceIdle ? ["objective", "goalFormula"] : ["objective", "goalFormula", "balance"] }}>
        <SegToggle value={goal} options={SOLVER_GOAL_OPTIONS} onChange={setGoal} />
        <InlineInputs node={data} emit={emit} keys={balanceIdle ? ["objective", "goalFormula"] : ["objective", "goalFormula", "balance"]} cableOnlyKeys={SOLVER_LAMBDA} fullWiredKeys={SOLVER_WHOLE} />
      </CardSection>
      {balanceIdle && (
        <CardSection label="Unused by goal">
          <div style={{ opacity: 0.45 }}>
            <InlineInputs node={data} emit={emit} keys={["balance"]} fullWiredKeys={SOLVER_WHOLE} />
          </div>
        </CardSection>
      )}
      <CardSection label="By changing…">
        <InlineInputs node={data} emit={emit} keys={["variable"]} fullWiredKeys={SOLVER_WHOLE} />
        <SegToggle value={varType} options={SOLVER_VAR_TYPE_OPTIONS} onChange={setVarType} />
      </CardSection>
      </>}
      <CardSection label="Constraints">
        <CardOpenButton label="Edit Constraints" onOpen={(el) => solverLimits.open({ node: data, title: `${nodeDisplayName(data)}: Constraints`, accent: readChipPopupStyle(el).accent })} />
      </CardSection>
      <div className="solenoid-composite__solve">
        <RecalcButton title="Solve again (F9 recalculates every card that waits for it)" />
        <StatusDot state={stale ? "stale" : isSolError(data.cachedBest) ? "failed" : "ok"} />
      </div>
      <MeasuredSocketRow side="output" socketKey="plan" nodeId={data.id} emit={emit} payload={data.outputs.plan!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="best" nodeId={data.id} emit={emit} payload={data.outputs.best!.socket}>
        <span className="solenoid-node__io-label">Best</span>
        <ValueDisplay value={data.cachedBest} />
      </MeasuredSocketRow>
      {data.cachedStatus && data.cachedStatus !== "Optimal" && (
        <div className="solenoid-node__io-row"><span className="solenoid-node__io-wired">{data.cachedStatus}</span></div>
      )}
      <MeasuredSocketRow side="output" socketKey="limits" nodeId={data.id} emit={emit} payload={data.outputs.limits!.socket}>
        <span className="solenoid-node__io-label">Constraints</span>
        {count !== null && <span className="solenoid-node__io-wired">{count}</span>}
      </MeasuredSocketRow>
    </NodeShell>
  );
}
const SOLVER_WHOLE = new Set(["options", "objective", "goalFormula", "balance"]);
const SOLVER_LAMBDA = new Set(["goalFormula"]);

export function AssignmentComponent({ data, emit }: NodeProps<AssignmentNodeType>) {
  const [goal, setGoal] = useNodeField(data, "goal");
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={["costs"]} fullWiredKeys={OPT_WHOLE} />
      <CardSection label="Goal">
        <SegToggle value={goal} options={ASSIGN_GOAL_OPTIONS} onChange={setGoal} />
      </CardSection>
      <MeasuredSocketRow side="output" socketKey="pairs" nodeId={data.id} emit={emit} payload={data.outputs.pairs!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="total" nodeId={data.id} emit={emit} payload={data.outputs.total!.socket}>
        <span className="solenoid-node__io-label">Total</span>
        <ValueDisplay value={data.cachedTotal} />
      </MeasuredSocketRow>
    </NodeShell>
  );
}

export function ShortestPathComponent({ data, emit }: NodeProps<ShortestPathNodeType>) {
  const [direction, setDirection] = useNodeField(data, "direction");
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={["links"]} fullWiredKeys={OPT_WHOLE} />
      <CardSection label="Each link">
        <InlineInputs node={data} emit={emit} keys={["cost"]} labelFor={() => "Cost"} fullWiredKeys={OPT_WHOLE} />
        <SegToggle value={direction} options={PATH_DIRECTION_OPTIONS} onChange={setDirection} />
      </CardSection>
      <CardSection label="Route">
        <InlineInputs node={data} emit={emit} keys={["from", "to"]} fullWiredKeys={OPT_WHOLE} />
      </CardSection>
      <MeasuredSocketRow side="output" socketKey="path" nodeId={data.id} emit={emit} payload={data.outputs.path!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="total" nodeId={data.id} emit={emit} payload={data.outputs.total!.socket}>
        <span className="solenoid-node__io-label">Total</span>
        <ValueDisplay value={data.cachedTotal} />
      </MeasuredSocketRow>
    </NodeShell>
  );
}

export function ParetoComponent({ data, emit }: NodeProps<ParetoNodeType>) {
  const all = previewed(() => data.cachedAll);
  const count = all && isFrameValue(all) ? frameRowCount(all) : null;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={["options"]} fullWiredKeys={OPT_WHOLE} />
      <CardSection label="Columns">
        <InlineInputs node={data} emit={emit} keys={["lower", "higher"]} labelFor={(k) => (k === "lower" ? "Lower-is-better" : "Higher-is-better")} fullWiredKeys={OPT_WHOLE} />
      </CardSection>
      <MeasuredSocketRow side="output" socketKey="front" nodeId={data.id} emit={emit} payload={data.outputs.front!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="all" nodeId={data.id} emit={emit} payload={data.outputs.all!.socket}>
        <span className="solenoid-node__io-label">All</span>
        {count !== null && <span className="solenoid-node__io-wired">{count}</span>}
      </MeasuredSocketRow>
    </NodeShell>
  );
}
const OPT_WHOLE = new Set(["costs", "links", "cost", "from", "to", "options", "lower", "higher", "arrivals", "minutes", "target", "share"]);

export function StaffingComponent({ data, emit }: NodeProps<StaffingNodeType>) {
  // Collapsed, one InlineInputs carries every input, so the card draws one pill.
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      {collapsed ? <InlineInputs node={data} emit={emit} fullWiredKeys={OPT_WHOLE} /> : <>
      <CardSection label="Work">
        <InlineInputs node={data} emit={emit} keys={["arrivals", "minutes"]} fullWiredKeys={OPT_WHOLE} />
      </CardSection>
      <CardSection label="Target">
        <InlineInputs node={data} emit={emit} keys={["target", "share"]} fullWiredKeys={OPT_WHOLE} />
      </CardSection>
      </>}
      <MeasuredSocketRow side="output" socketKey="options" nodeId={data.id} emit={emit} payload={data.outputs.options!.socket} hero>
        <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="needed" nodeId={data.id} emit={emit} payload={data.outputs.needed!.socket}>
        <span className="solenoid-node__io-label">Staff needed</span>
        <ValueDisplay value={data.cachedNeeded} />
      </MeasuredSocketRow>
    </NodeShell>
  );
}
const SEARCH_WHOLE = new Set(["items", "costColumn", "cost", "transitions", "penalty", "group", "start", "allowed", "passes"]);

export function WindowComponent({ data, emit }: NodeProps<WindowNodeType>) {
  const [agg, setAgg] = useNodeField(data, "agg");
  return (
    <NodeShell node={data} emit={emit}>
      <ArgSelect value={agg} onChange={setAgg} options={WINDOW_FN_OPTIONS} />
      <InlineInputs node={data} emit={emit} />
      <FrameOrCubeDisplay value={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
    </NodeShell>
  );
}

// ─── EDIT FRAME ────────────────────────────────────────────────────────────────

/** How many edits the card lists; the rest are counted under them. */
const EDIT_LIST_CAP = 20;

const EDIT_STATUS_TITLE: Record<string, string> = {
  stale: "No row has this key now, or the column is gone, so this edit changes nothing.",
  ambiguous: "Two or more rows have this key, so this edit changes none of them. Add a column to Key that tells them apart.",
};

export function EditFrameComponent({ data, emit }: NodeProps<EditFrameNodeType>) {
  const [, bump] = useState(0);
  const edits = data.cellEdits;
  const shown = edits.slice(0, EDIT_LIST_CAP);
  const frame = isFrameValue(data.cachedResult) ? data.cachedResult : null;
  const remove = (i: number) => {
    data.removeCellEdit(i);
    bump((n) => n + 1);
    data.edited();
    void processGraph(data.id);
  };
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <CardOpenButton label="Edit Cells" onOpen={(el) => openEditFramePopup(data, el)} />
      <InlineInputs node={data} emit={emit} />
      <MeasuredSocketRow side="output" socketKey="edits" nodeId={data.id} emit={emit} payload={data.outputs.edits!.socket} hero>
        <div className="solenoid-pipeline solenoid-edit-frame__edits">
          {edits.length === 0
            ? <div className="solenoid-node__text-empty">no edits</div>
            : (
              <div className="solenoid-pipeline__list nowheel">
                {shown.map((e, i) => {
                  const status = data.editStatus[i];
                  const off = status === "stale" || status === "ambiguous";
                  return (
                    <div key={`${e.column}\u001f${e.row}`} className={`solenoid-pipeline__step solenoid-edit-frame__edit${off ? " solenoid-edit-frame__edit--off" : ""}`} title={off ? EDIT_STATUS_TITLE[status] : `${e.row}: ${e.column} is ${e.value === "" ? "blank" : e.value}`}>
                      <span className="solenoid-pipeline__num">{i + 1}</span>
                      <span className="solenoid-pipeline__name">{e.row}</span>
                      <span className="solenoid-edit-frame__value">{off ? status : `${e.column} = ${e.value === "" ? "blank" : e.value}`}</span>
                      <button
                        type="button"
                        className="solenoid-edit-frame__remove"
                        title="Take this edit back"
                        aria-label="Take this edit back"
                        onPointerDown={stopDragStart}
                        onMouseDown={stopDragStart}
                        onClick={(ev) => { ev.stopPropagation(); remove(i); }}
                      >
                        <CloseIcon size={10} />
                      </button>
                    </div>
                  );
                })}
                {edits.length > EDIT_LIST_CAP && <div className="solenoid-edit-frame__more">+{edits.length - EDIT_LIST_CAP} more…</div>}
              </div>
            )}
        </div>
      </MeasuredSocketRow>
      <MeasuredSocketRow side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={data.outputs.frame!.socket}>
        <span className="solenoid-node__io-label">Frame</span>
        <span className="solenoid-node__output-value" style={{ display: "flex", justifyContent: "flex-end" }}>
          {frame ? <FrameChip value={frame} label={nodeDisplayName(data)} size="sm" /> : isSolError(data.cachedResult) ? <ErrorChip err={data.cachedResult} /> : "—"}
        </span>
      </MeasuredSocketRow>
    </NodeShell>
  );
}
