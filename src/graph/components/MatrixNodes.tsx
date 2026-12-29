import { useState } from "react";
import { applyShapeMode } from "./shapeMode";
import type {
  MatDetNode as MatDetNodeType, MatDetOp,
  TableMultNode as TableMultNodeType, TableMultOp,
  TableUnitNode as TableUnitNodeType,
  TableDiagNode as TableDiagNodeType,
  TableOuterNode as TableOuterNodeType,
  MatSolveNode as MatSolveNodeType,
  MatEigenNode as MatEigenNodeType, MatEigenOp,
  TableTransposeNode as TableTransposeNodeType, TableTransposeOp, TransposeMode,
  StackNode as StackNodeType, StackOp,
  TableReshapeNode as TableReshapeNodeType, TableReshapeOp,
  TableSelectNode as TableSelectNodeType, TableSelectOp,
  TakeDropNode as TakeDropNodeType, TakeDropOp,
  ExpandNode as ExpandNodeType,
  TableInfoNode as TableInfoNodeType,
} from "../nodeClasses";
import { dropInputCables } from "./cablePrune";
import {
  MAT_DET_OP_META, TABLE_MULT_OP_META, MAT_EIGEN_OP_META, TABLE_TRANSPOSE_OP_META, TRANSPOSE_MODE_META, TABLE_RESHAPE_OP_META, TABLE_SELECT_OP_META, TAKEDROP_OP_META, STACK_OP_META,
} from "../nodeClasses";
import { InlineInputs } from "./inlineInput";
import { ExtensibleInputs } from "./ExtensibleInputs";
import { TableDisplay } from "./TableDisplay";
import { transposeIcon } from "./opIcons";
import { FrameDisplay } from "./FrameDisplay";
import { isFrameValue } from "../frame";
import { SegToggle } from "./SegToggle";
import type { SkipCells } from "../nodes/matrixOps";
import { NodeShell, OpSelect, ArgSelect, ValueDisplay, InlineOutputRows, useNodeField, type NodeProps } from "./nodeKit";
import type { DisplayValue } from "./valueDisplayFormat";
import { MeasuredSocketRow } from "./NodeSocket";
import { makeToggleNodeComponent } from "./standardNode";
import { getOwningView, getOwningEditor } from "../activeGraph";
import { retypeOutputCables } from "../fcReconcile";
import { nodeDisplayName } from "../catalogUtils";

const MAT_DET_OPS = (Object.keys(MAT_DET_OP_META) as MatDetOp[]).map(op => ({
  value: op, label: MAT_DET_OP_META[op].label,
}));

export function MatDetComponent({ data, emit }: NodeProps<MatDetNodeType>) {
  const [op, setOpField] = useNodeField(data, "op");
  async function pickOp(next: MatDetOp) {
    if (next === data.op) return;
    data.setOp(next);
    // The output retyped in place (number ↔ table): drop cables the new type can't feed
    // and let docked FCs re-resolve — no connection event fires.
    const editor = getOwningEditor(data.id);
    const view = getOwningView(data.id);
    if (editor && view) await retypeOutputCables(editor, view, data.id, "result");
    if (view) await view.rerenderNode(data.id);
    setOpField(next);
  }
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <OpSelect value={op} onChange={(o) => void pickOp(o)} options={MAT_DET_OPS} />
      {op === "minverse" || op === "pinv"
        ? <TableDisplay table={data.cachedMatrix} label={nodeDisplayName(data)} elem="number" />
        : <ValueDisplay value={data.cachedScalar} />}
    </NodeShell>
  );
}

export function MatSolveComponent({ data, emit }: NodeProps<MatSolveNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <ValueDisplay value={data.cachedResult} />
    </NodeShell>
  );
}

const MAT_EIGEN_OPS = (Object.keys(MAT_EIGEN_OP_META) as MatEigenOp[]).map((op) => ({
  value: op, label: MAT_EIGEN_OP_META[op].label, title: MAT_EIGEN_OP_META[op].description,
}));

export function MatEigenComponent({ data, emit }: NodeProps<MatEigenNodeType>) {
  const valuesOut = data.outputs.values, vectorsOut = data.outputs.vectors;
  const [op, setOpField] = useNodeField(data, "op");
  async function pickOp(next: MatEigenOp) {
    data.setOp(next);
    await getOwningView(data.id)?.rerenderNode(data.id);
    setOpField(next);
  }
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <OpSelect value={op} onChange={(o) => void pickOp(o)} options={MAT_EIGEN_OPS} />
      <InlineInputs node={data} emit={emit} />
      {valuesOut && (
        <MeasuredSocketRow hero side="output" socketKey="values" nodeId={data.id} emit={emit} payload={valuesOut.socket}>
          <div style={{ width: "100%" }}><ValueDisplay value={data.cachedValues} /></div>
        </MeasuredSocketRow>
      )}
      {vectorsOut && (
        <MeasuredSocketRow hero side="output" socketKey="vectors" nodeId={data.id} emit={emit} payload={vectorsOut.socket}>
          <div style={{ width: "100%" }}><TableDisplay table={data.cachedVectors} label={nodeDisplayName(data)} elem="number" /></div>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

const TABLE_MULT_OPS = (Object.keys(TABLE_MULT_OP_META) as TableMultOp[]).map((op) => ({
  value: op, label: TABLE_MULT_OP_META[op].label, title: TABLE_MULT_OP_META[op].description,
}));

export function TableMultComponent({ data, emit }: NodeProps<TableMultNodeType>) {
  const [op, setOp] = useNodeField(data, "op");
  return (
    <NodeShell node={data} emit={emit}>
      <OpSelect value={op} onChange={setOp} options={TABLE_MULT_OPS} />
      <InlineInputs node={data} emit={emit} />
      <TableDisplay table={data.cachedResult} label={nodeDisplayName(data)} elem="number" />
    </NodeShell>
  );
}

const offDiagOptions = (zeroTitle: string) => [
  { value: "zero" as const, label: "0", title: zeroTitle },
  { value: "blank" as const, label: "blank", title: "Off-diagonal cells are blank, so sums and element-wise ops skip them" },
];

export const TableUnitComponent = makeToggleNodeComponent<TableUnitNodeType, TableUnitNodeType["offDiag"]>(
  { read: (n) => n.offDiag, write: (n, v) => { n.offDiag = v; }, options: offDiagOptions("Off-diagonal cells are 0 (Excel MUNIT)") },
  (n) => n.cachedResult,
  { table: true },
);

export const TableDiagComponent = makeToggleNodeComponent<TableDiagNodeType, TableDiagNodeType["offDiag"]>(
  { read: (n) => n.offDiag, write: (n, v) => { n.offDiag = v; }, options: offDiagOptions("Off-diagonal cells are 0 (numpy.diag)") },
  (n) => n.cachedResult,
  { table: true },
);

export function TableOuterComponent({ data, emit }: NodeProps<TableOuterNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <TableDisplay table={data.cachedResult} label={nodeDisplayName(data)} elem="number" />
    </NodeShell>
  );
}

const TABLE_TRANSPOSE_OPS = (Object.keys(TABLE_TRANSPOSE_OP_META) as TableTransposeOp[]).map((op) => ({
  value: op, label: TABLE_TRANSPOSE_OP_META[op].label, title: TABLE_TRANSPOSE_OP_META[op].description,
}));

const TRANSPOSE_MODES = (Object.keys(TRANSPOSE_MODE_META) as TransposeMode[]).map((m) => ({ value: m, ...TRANSPOSE_MODE_META[m] }));

export function TableTransposeComponent({ data, emit }: NodeProps<TableTransposeNodeType>) {
  const [op, setOpField] = useNodeField(data, "op");
  const [mode, setMode] = useState<TransposeMode>(data.mode);
  async function pickOp(next: TableTransposeOp) {
    if (next === data.op) return;
    if (next === "transpose") await dropInputCables(data.id, ["turns"]);
    data.setOp(next);
    await getOwningView(data.id)?.rerenderNode(data.id);
    setOpField(next);
  }
  const turned = mode === "table" && op === "rot90";
  return (
    <NodeShell node={data} emit={emit} iconCollapse={{ icon: transposeIcon(turned ? op : "transpose"), value: data.cachedResult, operands: turned ? ["turns"] : undefined, stock: "TRANSPOSE" }}>
      {mode === "table" && <OpSelect value={op} onChange={(o) => void pickOp(o)} options={TABLE_TRANSPOSE_OPS} />}
      <SegToggle value={mode} options={TRANSPOSE_MODES} onChange={(next) => { setMode(next); void applyShapeMode(data, next); }} />
      <InlineInputs node={data} emit={emit} />
      {isFrameValue(data.cachedResult)
        ? <FrameDisplay frame={data.cachedResult} label={nodeDisplayName(data)} />
        : <TableDisplay table={data.cachedResult} label={nodeDisplayName(data)} elem="number" />}
    </NodeShell>
  );
}

const STACK_OPS = (Object.keys(STACK_OP_META) as StackOp[]).map((op) => ({
  value: op, label: STACK_OP_META[op].label, title: STACK_OP_META[op].description,
}));

export function StackComponent({ data, emit }: NodeProps<StackNodeType>) {
  const [op, setOp] = useNodeField(data, "op");
  return (
    <NodeShell node={data} emit={emit}>
      <ExtensibleInputs node={data} emit={emit} />
      <OpSelect value={op} onChange={setOp} options={STACK_OPS} />
      <TableDisplay table={data.cachedResult} label={nodeDisplayName(data)} elem="number" />
    </NodeShell>
  );
}

const RESHAPE_OPS = (Object.keys(TABLE_RESHAPE_OP_META) as TableReshapeOp[]).map(op => ({
  value: op, label: TABLE_RESHAPE_OP_META[op].label,
}));

const SCAN_OPTS: ReadonlyArray<{ value: "row" | "col"; label: string; title: string }> = [
  { value: "row", label: "By row", title: "Read the table row by row" },
  { value: "col", label: "By column", title: "Read the table column by column" },
];
const SKIP_OPTS: ReadonlyArray<{ value: SkipCells; label: string }> = [
  { value: "none", label: "Keep every value" },
  { value: "blanks", label: "Skip blanks" },
  { value: "errors", label: "Skip errors" },
  { value: "both", label: "Skip blanks and errors" },
];

// [[B11]] maximalMerge: the wrap ops and the flatten ops have different sockets, so the switch reshapes the card.
export function TableReshapeComponent({ data, emit }: NodeProps<TableReshapeNodeType>) {
  const [op, setOpField] = useNodeField(data, "op");
  async function pickOp(next: TableReshapeOp) {
    if (next === data.op) return;
    const departing = data.keysDroppedBySwitch(next);
    if (departing.length > 0) await dropInputCables(data.id, departing);
    const { outputChanged } = data.setOp(next);
    const editor = getOwningEditor(data.id);
    const view = getOwningView(data.id);
    if (outputChanged && editor && view) await retypeOutputCables(editor, view, data.id, "result");
    if (view) await view.rerenderNode(data.id);
    setOpField(next);
  }
  const [scanBy, setScanBy] = useNodeField(data, "scanBy");
  const [skipCells, setSkipCells] = useNodeField(data, "skipCells");
  const flattens = op === "tocol" || op === "torow";
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <OpSelect value={op} onChange={(o) => void pickOp(o)} options={RESHAPE_OPS} />
      {flattens && <SegToggle value={scanBy} onChange={setScanBy} options={SCAN_OPTS} />}
      {flattens && <ArgSelect value={skipCells} onChange={setSkipCells} options={SKIP_OPTS} />}
      {op !== "torow"
        ? <TableDisplay table={data.cachedMatrix} label={nodeDisplayName(data)} elem="number" />
        : /* flattened list is homogeneous at runtime (matches the input's element
             type); ValueDisplay branches number-vs-text on the first cell. */
          <ValueDisplay value={data.cachedList as number[] | string[] | null} />}
    </NodeShell>
  );
}

const SELECT_OPS = (Object.keys(TABLE_SELECT_OP_META) as TableSelectOp[]).map(op => ({
  value: op, label: TABLE_SELECT_OP_META[op].label,
}));

export function TableSelectComponent({ data, emit }: NodeProps<TableSelectNodeType>) {
  const [op, setOp] = useNodeField(data, "op");
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <OpSelect value={op} onChange={setOp} options={SELECT_OPS} />
      <TableDisplay table={data.cachedResult} label={nodeDisplayName(data)} elem="number" />
    </NodeShell>
  );
}

const TAKEDROP_OPS = (Object.keys(TAKEDROP_OP_META) as TakeDropOp[]).map(op => ({
  value: op, label: TAKEDROP_OP_META[op].label,
}));

export function TakeDropComponent({ data, emit }: NodeProps<TakeDropNodeType>) {
  const [op, setOp] = useNodeField(data, "op");
  const r = data.cachedResult;
  // Same rank out as in: a matrix draws in the grid, a list or scalar in the value box.
  const isMatrix = Array.isArray(r) && r.length > 0 && Array.isArray(r[0]);
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <OpSelect value={op} onChange={setOp} options={TAKEDROP_OPS} />
      {isMatrix
        ? <TableDisplay table={r as (number | string | null)[][]} label={nodeDisplayName(data)} elem="number" />
        : <ValueDisplay value={r as DisplayValue} />}
    </NodeShell>
  );
}

export function ExpandTableComponent({ data, emit }: NodeProps<ExpandNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <TableDisplay table={data.cachedResult} label={nodeDisplayName(data)} elem="number" />
    </NodeShell>
  );
}

export function TableInfoComponent({ data, emit }: NodeProps<TableInfoNodeType>) {
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      <InlineOutputRows
        node={data}
        emit={emit}
        rows={[
          { key: "rows", label: "ROWS",    value: data.cachedRows },
          { key: "cols", label: "COLUMNS", value: data.cachedCols },
        ]}
      />
    </NodeShell>
  );
}
