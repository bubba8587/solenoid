// [[B19]] spreadsheetHabits: the Solver's constraints popup (tree/specs/computation/frame-analysis-verbs.md § Solver),
// laid out as Excel's Solver: the constraints as finished lines with Change and Delete, and Add or Change opening a
// form like Excel's Add Constraint dialog, whose OK waits until the constraint is complete.
import { useState, useSyncExternalStore } from "react";
import { solverLimits } from "../solverLimitsStore";
import { notifyGraphChanged, processGraph } from "../process";
import { appThemeStore } from "../appTheme";
import type { SolverLimit, SolverNode, SolverSign } from "../nodes/optimize";
import { useFeedShape } from "./ColumnPickerField";
import { RulesPopup, RulesSection, RulesRow, RulesSeg, RulesChoice, RulesColumn } from "./RulesPopup";
import {
  MEASURE_OPTIONS, constraintFromColumnAllowed, constraintText, draftMissing, draftOf, limitOf, newDraft,
  measureNeedsColumn, relationOptions, relationTakesValue, type Measure, type ConstraintDraft,
} from "../solverConstraints";

import "./SolverLimitsPopup.css";

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

export function SolverLimitsPopup() {
  const state = useSyncExternalStore(solverLimits.subscribe, solverLimits.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const columns = useFeedShape(state?.node.id ?? "", "options").map((c) => c.name);
  // The constraint being edited: its index, or -1 for a new one.
  const [editing, setEditing] = useState<{ index: number; draft: ConstraintDraft } | null>(null);
  if (!state) return null;
  const node: SolverNode = state.node;
  const list = node.limitList;

  function commit(next: SolverLimit[]) {
    node.limitList = next;
    notifyGraphChanged();
    void processGraph(node.id);
    // Draw again: the store's version is what this popup listens to.
    solverLimits.open({ ...state! });
  }
  const close = () => { setEditing(null); solverLimits.close(); };
  const save = (limit: SolverLimit) => {
    if (!editing) return;
    commit(editing.index < 0 ? [...list, limit] : list.map((l, j) => (j === editing.index ? limit : l)));
    setEditing(null);
  };

  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={close} footer={!editing}>
      {editing ? (
        <ConstraintForm draft={editing.draft} columns={columns} adding={editing.index < 0}
          onChange={(draft) => setEditing({ ...editing, draft })} onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <RulesSection title="Subject to the Constraints" action={{ label: "Add", onClick: () => setEditing({ index: -1, draft: newDraft() }) }}>
          {list.length === 0 && <div className="sol-rules__empty">No constraints</div>}
          {list.map((l, i) => (
            <div key={i} className="sol-solver__constraint">
              <span className="sol-rules__num">{i + 1}</span>
              <span className="sol-solver__formula">{constraintText(l)}</span>
              <button type="button" className="sol-rules__action" onPointerDown={stop} onClick={() => setEditing({ index: i, draft: draftOf(l) })}>Change</button>
              <button type="button" className="sol-rules__action" onPointerDown={stop} onClick={() => commit(list.filter((_, j) => j !== i))}>Delete</button>
            </div>
          ))}
        </RulesSection>
      )}
    </RulesPopup>
  );
}

function ConstraintForm({ draft: d, columns, adding, onChange, onSave, onCancel }: {
  draft: ConstraintDraft;
  columns: string[];
  adding: boolean;
  onChange: (d: ConstraintDraft) => void;
  onSave: (l: SolverLimit) => void;
  onCancel: () => void;
}) {
  const set = (p: Partial<ConstraintDraft>) => {
    const next = { ...d, ...p };
    // A relation the new measure doesn't take goes back to <=.
    if (!relationOptions(next.measure).some((o) => o.value === next.relation)) next.relation = "le";
    // Each row has no For each: the constraint is already per row.
    if (next.measure === "each" || next.measure === "eachcol") next.by = null;
    onChange(next);
  };
  const limit = limitOf(d);
  const missing = draftMissing(d);
  const columnValue = constraintFromColumnAllowed(d.measure, d.by);
  const perRow = d.measure === "each" || d.measure === "eachcol";
  return (
    <RulesSection title={adding ? "Add Constraint" : "Change Constraint"}>
      <RulesRow label="Measure">
        <RulesChoice label="Measure" value={d.measure} options={MEASURE_OPTIONS} onChange={(v: Measure) => set({ measure: v })} />
        {measureNeedsColumn(d.measure) && (
          <RulesColumn label="Column" value={d.column} columns={columns} blank="choose a column" onChange={(v) => set({ column: v })} />
        )}
      </RulesRow>
      <RulesRow label="Relation">
        <RulesChoice label="Relation" value={d.relation} options={relationOptions(d.measure)} onChange={(v: SolverSign) => set({ relation: v })} />
      </RulesRow>
      {relationTakesValue(d.relation) && (
        <RulesRow label="Limit">
          {columnValue && (
            <RulesSeg label="Limit from" value={d.valueFrom} onChange={(v) => set({ valueFrom: v })}
              options={[{ value: "number", label: "Number" }, { value: "column", label: "Column" }]} />
          )}
          {columnValue && d.valueFrom === "column" ? (
            <RulesColumn label="Limit column" value={d.valueColumn} columns={columns} blank="choose a column" onChange={(v) => set({ valueColumn: v })} />
          ) : (
            <input className="sol-rules__input sol-rules__input--num" aria-label="Limit" value={d.number} inputMode="decimal"
              onChange={(e) => set({ number: e.target.value })} onPointerDown={stop} />
          )}
        </RulesRow>
      )}
      {!perRow && (
        <RulesRow label="For each">
          <RulesColumn label="For each" value={d.by ?? ""} columns={columns} blank="none" onChange={(v) => set({ by: v || null })} />
        </RulesRow>
      )}
      <RulesRow label="Where">
        <RulesColumn label="Where" value={d.where ?? ""} columns={columns} blank="every option" onChange={(v) => set({ where: v || null })} />
        {d.where !== null && (
          <>
            <span className="sol-rules__word">=</span>
            <input className="sol-rules__input" aria-label="Where value" value={d.is} placeholder="[blank]" onChange={(e) => set({ is: e.target.value })} onPointerDown={stop} />
          </>
        )}
      </RulesRow>
      <div className="sol-solver__preview">{limit ? constraintText(limit) : missing}</div>
      <div className="sol-solver__form-actions">
        <button type="button" className="sol-rules__action" onClick={onCancel}>Cancel</button>
        <button type="button" className="sol-rules__done" disabled={!limit} onClick={() => limit && onSave(limit)}>{adding ? "Add" : "OK"}</button>
      </div>
    </RulesSection>
  );
}
