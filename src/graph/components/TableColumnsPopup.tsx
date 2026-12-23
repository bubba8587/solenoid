// [[B19]] spreadsheetHabits: the columns popup (tree/specs/canvas/config-popups.md § The columns popup), for a card that reads
// columns of several tables. Everything in it comes from the card's own column pickers, sockets and help.
import { useSyncExternalStore } from "react";
import { tableColumns } from "../tableColumnsStore";
import { processEdited } from "../process";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { reconcileTypesAfterEdit } from "../fcReconcile";
import { appThemeStore } from "../appTheme";
import { columnPickersOf, type ColumnPickerSpec } from "../nodes/columnPickerHook";
import type { GraphNode } from "../graphModel";
import { emptyFieldShown } from "../emptySlots";
import { listLiteralItems, listLiteralText } from "../listLiterals";
import { nodeDisplayName } from "../catalogUtils";
import { useFeedShape } from "./ColumnPickerField";
import { InlineInputs, useConnectedInputs } from "./inlineInput";
import type { Emit } from "./nodeKit";
import { CardSection } from "./CardSection";
import { CardOpenButton } from "./CardOpenButton";
import { readChipPopupStyle } from "./chipStyle";
import { RulesColumn, RulesPicks, RulesPopup, RulesRow, RulesSection, RulesText, RulesWord } from "./RulesPopup";

export type TableColumnsCard = GraphNode & { stringLiterals: Record<string, string> };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const labelOf = (node: TableColumnsCard, key: string) => node.inputs[key]?.label || key;

/** What a card with a columns popup draws for its columns: the sockets folded away, the button, and the columns that
 *  aren't the usual ones. */
export function TableColumns({ node, emit, wiredWhole }: { node: TableColumnsCard; emit: Emit; wiredWhole: Set<string> }) {
  useSyncExternalStore(tableColumns.subscribe, tableColumns.version);
  const wired = useConnectedInputs(node.id);
  const keys = columnPickersOf(node).map((p) => p.key);
  const named = keys.flatMap((key) => {
    const value = wired.has(key) ? "wired" : listLiteralItems(node.stringLiterals[key] ?? "").join(", ");
    return value ? [{ key, name: labelOf(node, key), value }] : [];
  });
  return (
    <>
      <CardSection label="Columns" collapsible defaultOpen={false} sockets={{ node, emit, keys }}>
        <InlineInputs node={node} emit={emit} keys={keys} fullWiredKeys={wiredWhole} />
      </CardSection>
      <CardOpenButton label="Edit Columns" onOpen={(el) => tableColumns.open({ node, title: `${nodeDisplayName(node)}: Columns`, accent: readChipPopupStyle(el).accent })} />
      {named.length > 0 && (
        <div className="solenoid-pipeline">
          <div className="solenoid-pipeline__list nowheel">
            {named.map((c, i) => (
              <div key={c.key} className="solenoid-pipeline__step solenoid-edit-frame__edit" title={`${c.name}: ${c.value}`}>
                <span className="solenoid-pipeline__num">{i + 1}</span>
                <span className="solenoid-pipeline__name">{c.name}</span>
                <span className="solenoid-edit-frame__value">{c.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** One table's columns: a dropdown of the table's own per column the card reads. */
function TableSection({ node, table, pickers, wired, set }: {
  node: TableColumnsCard;
  table: string;
  pickers: ColumnPickerSpec[];
  wired: Set<string>;
  set: (key: string, value: string) => void;
}) {
  const shape = useFeedShape(node.id, table);
  const names = shape.map((c) => c.name);
  const connected = wired.has(table);
  const tableName = labelOf(node, table);
  const docs = (node.constructor as { socketDocs?: Record<string, string> }).socketDocs ?? {};
  return (
    <RulesSection title={tableName}>
      {!connected && <div className="sol-rules__empty">{`Connect "${tableName}" on the card to pick from its columns.`}</div>}
      {pickers.map(({ key, only }) => {
        const label = labelOf(node, key);
        const value = node.stringLiterals[key] ?? "";
        const empty = emptyFieldShown(node.constructor.name, key, undefined);
        const usual = empty?.kind === "fallback" ? empty.shown ?? "" : "";
        if (wired.has(key)) {
          return <RulesRow key={key} label={label} help={docs[key]}><RulesWord>wired</RulesWord></RulesRow>;
        }
        if (only) {
          const picked = listLiteralItems(value);
          const offers = shape.filter((c) => c.type === only).map((c) => c.name);
          const options = [...offers, ...picked.filter((p) => !offers.some((o) => same(o, p)))];
          return (
            <RulesRow key={key} label={label} help={docs[key]} stacked={options.length > 0} idle={!connected}>
              {options.length > 0
                ? <RulesPicks label={label} options={options} picked={options.filter((o) => picked.some((p) => same(o, p)))} onChange={(v) => set(key, listLiteralText(v))} />
                : <RulesText label={label} value={value} placeholder="none" onChange={(v) => set(key, v)} />}
            </RulesRow>
          );
        }
        const reads = value.trim() || usual;
        const missing = names.length > 0 && reads !== "" && !names.some((n) => same(n, reads));
        return (
          <RulesRow key={key} label={label} idle={!connected} help={missing ? `Your table has no "${reads}" column, so pick the one to use.` : docs[key]}>
            <RulesColumn label={label} value={value} columns={names} blank={usual || "None"} onChange={(v) => set(key, v)} />
          </RulesRow>
        );
      })}
    </RulesSection>
  );
}

export function TableColumnsPopup() {
  const state = useSyncExternalStore(tableColumns.subscribe, tableColumns.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const wired = useConnectedInputs(state?.node.id ?? "");
  if (!state) return null;
  const node = state.node;

  // A pick saves and recalculates as the card's own field does, then the card and this popup draw again.
  function set(key: string, value: string) {
    node.stringLiterals[key] = value;
    const ed = getOwningEditor(node.id);
    const view = getOwningView(node.id);
    void processEdited(node.id, ed && view ? reconcileTypesAfterEdit(ed, view) : []);
    tableColumns.open({ ...state! });
  }
  const pickers = columnPickersOf(node);
  const tables = [...new Set(pickers.map((p) => p.frameInput))];
  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={() => tableColumns.close()}>
      {tables.map((t) => <TableSection key={`${node.id}:${t}`} node={node} table={t} pickers={pickers.filter((p) => p.frameInput === t)} wired={wired} set={set} />)}
    </RulesPopup>
  );
}
