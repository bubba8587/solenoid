// [[B19]] spreadsheetHabits: the Solver's constraints popup (tree/specs/computation/frame-analysis-verbs.md § Solver),
// laid out as Excel's Solver: the constraints as finished lines with Edit and remove, and Add Constraint or Edit opening
// a form like Excel's Add Constraint dialog, whose Add or Save waits until the constraint is complete.
import { useId, useState, useSyncExternalStore } from "react";
import { solverLimits } from "../solverLimitsStore";
import { notifyGraphChanged, processGraph } from "../process";
import { appThemeStore } from "../appTheme";
import type { SolverLimit, SolverMeasure, SolverNode, SolverSign, SolverWhereOp } from "../nodes/optimize";
import { useFeedShape, useFeedRows } from "./ColumnPickerField";
import { RulesPopup, RulesSection, RulesRow, RulesSeg, RulesChoice, RulesColumn, RulesItem } from "./RulesPopup";
import {
  MEASURE_OPTIONS, constraintText, draftMissing, draftOf, whereOpOptions, type NumericColumn, limitFromColumnAllowed, limitOf, measureHasOf, measureNeedsOf,
  measureHasScope, rowLabel,
  newDraft, relationOptions, type ConstraintDraft,
} from "../solverConstraints";

import "./SolverLimitsPopup.css";

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

export function SolverLimitsPopup() {
  const state = useSyncExternalStore(solverLimits.subscribe, solverLimits.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const shape = useFeedShape(state?.node.id ?? "", "options");
  const rawColumns = shape.map((c) => c.name);
  const numeric = (name: string) => shape.some((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase() && c.type === "number");
  // The constraint being edited: its index, or -1 for a new one, tagged by node id and list reference so card switches
  // or card-side updates never overwrite another card's or shifted constraint.
  const [editing, setEditing] = useState<{ nodeId: string; list: SolverLimit[]; index: number; draft: ConstraintDraft } | null>(null);
  if (!state) return null;
  const node: SolverNode = state.node;
  const list = node.limitList;
  const variable = node.variableName();
  const columns = rawColumns.filter((c) => c.trim().toLowerCase() !== variable.toLowerCase());
  const wholeVar = node.varType !== "number";
  const active = editing && editing.nodeId === node.id && editing.list === list && (editing.index < 0 || editing.index < list.length)
    ? editing : null;
  // A draft left on another card or a shifted list is dropped, so it can't come back when that card reopens.
  if (editing && !active) setEditing(null);

  function commit(next: SolverLimit[]) {
    node.limitList = next;
    notifyGraphChanged();
    void processGraph(node.id);
    // Draw again: the store's version is what this popup listens to.
    solverLimits.open({ ...state! });
  }
  const close = () => { setEditing(null); solverLimits.close(); };
  const save = (limit: SolverLimit) => {
    if (!active) return;
    commit(active.index < 0 ? [...list, limit] : list.map((l, j) => (j === active.index ? limit : l)));
    setEditing(null);
  };

  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={close} footer={!active}>
      {active ? (
        <ConstraintForm nodeId={node.id} draft={active.draft} columns={columns} numeric={numeric} variable={variable} wholeVar={wholeVar} boolean={node.varType === "boolean"} adding={active.index < 0}
          onChange={(draft) => setEditing({ ...active, draft })} onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <RulesSection title="Constraints" action={{ label: "Add Constraint", onClick: () => setEditing({ nodeId: node.id, list, index: -1, draft: newDraft() }) }}>
          <div className="sol-solver__list">
            {list.length === 0 && <div className="sol-rules__empty">No constraints</div>}
            {list.map((l, i) => (
              <RulesItem key={i} index={i + 1} onRemove={() => commit(list.filter((_, j) => j !== i))} removeLabel="Remove constraint" clauses={[]}
                sentence={<>
                  <span className="sol-solver__formula">{constraintText(l, variable, node.varType === "boolean")}</span>
                  <button type="button" className="sol-rules__action" onPointerDown={stop} onClick={() => setEditing({ nodeId: node.id, list, index: i, draft: draftOf(l, variable) })}>Edit</button>
                </>} />
            ))}
          </div>
        </RulesSection>
      )}
    </RulesPopup>
  );
}

/** The Solver reads at most this many options, so the picker lists no more. */
const MAX_PICK_ROWS = 5000;

function ConstraintForm({ nodeId, draft: d, columns, numeric, variable, wholeVar, boolean, adding, onChange, onSave, onCancel }: {
  nodeId: string;
  draft: ConstraintDraft;
  columns: string[];
  numeric: NumericColumn;
  variable: string;
  wholeVar: boolean;
  boolean: boolean;
  adding: boolean;
  onChange: (d: ConstraintDraft) => void;
  onSave: (l: SolverLimit) => void;
  onCancel: () => void;
}) {
  const set = (p: Partial<ConstraintDraft>) => {
    const next = { ...d, ...p };
    if (!measureHasOf(next.measure)) next.of = "";
    // A relation the new measure doesn't take goes back to <=.
    if (!relationOptions(next.measure, next.of, wholeVar).some((o) => o.value === next.relation)) next.relation = "le";
    // Each row has no For each: the constraint is already per row; a Specific row is one option, with no Where either.
    if (next.measure === "each" || next.measure === "row") next.by = null;
    if (next.measure === "row") next.where = null;
    if (next.measure !== "row") next.row = null;
    // An order on a Where column that doesn't hold numbers goes back to =.
    if (!whereOpOptions(next.where ? numeric(next.where) : false).some((o) => o.value === next.isOp)) next.isOp = "eq";
    onChange(next);
  };
  const limit = limitOf(d, numeric);
  const missing = draftMissing(d, numeric);
  const columnValue = limitFromColumnAllowed(d.measure, d.by);
  const rows = useFeedRows(nodeId, "options", d.measure === "row" ? MAX_PICK_ROWS : 0);
  const listId = useId();
  // What's typed in the row field: a row is picked once it reads as one of the rows listed.
  const [rowText, setRowText] = useState(rowLabel(d.row));
  const pickRow = (text: string) => {
    setRowText(text);
    const hit = rows.find((r) => r.label === text.trim());
    set({ row: hit ? { ...hit.cells } : null });
  };
  return (
    <RulesSection title={adding ? "New constraint" : "Edit constraint"}>
      <RulesRow label="Measure">
        <RulesChoice label="Measure" value={d.measure} options={MEASURE_OPTIONS} onChange={(v: SolverMeasure) => set({ measure: v })} />
      </RulesRow>
      {measureHasOf(d.measure) && (
        <RulesRow label="Of">
          <RulesColumn label="Of" value={d.of} columns={columns} blank={measureNeedsOf(d.measure) ? "choose a column" : `[${variable}]`}
            onChange={(v) => set({ of: v })} />
        </RulesRow>
      )}
      {d.measure === "row" && (
        <RulesRow label="Row">
          <input className="sol-rules__input" aria-label="Row" list={listId} value={rowText} placeholder="type to find a row"
            onChange={(e) => pickRow(e.target.value)} onPointerDown={stop} />
          <datalist id={listId}>{rows.map((r, i) => <option key={i} value={r.label} />)}</datalist>
        </RulesRow>
      )}
      {d.measure !== "each" && measureHasScope(d.measure) && (
        <RulesRow label="For each">
          <RulesColumn label="For each" value={d.by ?? ""} columns={columns} blank="[none]" onChange={(v) => set({ by: v || null })} />
        </RulesRow>
      )}
      {measureHasScope(d.measure) && <RulesRow label="Where">
        <RulesColumn label="Where" value={d.where ?? ""} columns={columns} blank="[all]" onChange={(v) => set({ where: v || null })} />
        {d.where !== null && (
          <>
            <RulesChoice label="Where relation" value={d.isOp} options={whereOpOptions(numeric(d.where))} onChange={(v: SolverWhereOp) => set({ isOp: v })} />
            <input className="sol-rules__input" aria-label="Where value" value={d.is} placeholder="[blank]" onChange={(e) => set({ is: e.target.value })} onPointerDown={stop} />
          </>
        )}
      </RulesRow>}
      <RulesRow label="Relation">
        <RulesChoice label="Relation" value={d.relation} options={relationOptions(d.measure, d.of, wholeVar)} onChange={(v: SolverSign) => set({ relation: v })} />
      </RulesRow>
      <RulesRow label="Bound">
        {columnValue && (
          <RulesSeg label="Bound from" value={d.valueFrom} onChange={(v) => set({ valueFrom: v })}
            options={[{ value: "number", label: "Number" }, { value: "column", label: "Column" }]} />
        )}
        {columnValue && d.valueFrom === "column" ? (
          <RulesColumn label="Bound column" value={d.valueColumn} columns={columns} blank="choose a column" onChange={(v) => set({ valueColumn: v })} />
        ) : (
          <input className="sol-rules__input sol-rules__input--num" aria-label="Bound" value={d.number} inputMode="decimal"
            onChange={(e) => set({ number: e.target.value })} onPointerDown={stop} />
        )}
      </RulesRow>
      <div className="sol-solver__preview">{limit ? constraintText(limit, variable, boolean) : missing}</div>
      <div className="sol-solver__form-actions">
        <button type="button" className="sol-rules__action" onClick={onCancel}>Cancel</button>
        <button type="button" className="sol-rules__done" disabled={!limit} onClick={() => limit && onSave(limit)}>{adding ? "Add" : "Save"}</button>
      </div>
    </RulesSection>
  );
}
