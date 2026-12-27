// [[config-popups]], [[B19]] spreadsheetHabits: the Controls card's Edit Controls popup ([[controls]]).
import { useSyncExternalStore } from "react";
import { controlsEditor } from "../controlsEditorStore";
import { notifyGraphChanged, processEdited } from "../process";
import { appThemeStore } from "../appTheme";
import { getOwningView } from "../activeGraph";
import { NUMBER_ROW, type ControlSpec, type ControlStyle } from "../nodes/control";
import { isChartValue, type ControlRow } from "../chartValue";
import { useFeedShape } from "./ColumnPickerField";
import { dropInputCables, dropOutputCables } from "./cablePrune";
import { bumpConnectionVersion } from "../graphSignals";
import { RulesPopup, RulesSection, RulesItem, RulesRow, RulesSeg, RulesWord, RulesChoice, RulesColumn, RulesText, RulesNumber } from "./RulesPopup";

const FILTER_STYLES: { value: ControlStyle; label: string }[] = [
  { value: "pills", label: "Pills" }, { value: "dropdown", label: "Dropdown" }, { value: "search", label: "Search" },
  { value: "range", label: "Range" },
];
const PICK_STYLES: { value: ControlStyle; label: string }[] = [
  { value: "pills", label: "Pills" }, { value: "dropdown", label: "Dropdown" },
];
const NUMBER_STYLES: { value: ControlStyle; label: string }[] = [
  { value: "slider", label: "Slider" }, { value: "dial", label: "Dial" },
];
const MULTI = [{ value: "one", label: "one at a time" }, { value: "many", label: "several at once" }];

export function ControlsPopup() {
  const state = useSyncExternalStore(controlsEditor.subscribe, controlsEditor.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const columns = useFeedShape(state?.node.id ?? "", "data").map((c) => c.name);
  if (!state) return null;
  const node = state.node;
  const list = node.controlList;

  async function settle(topology: boolean) {
    notifyGraphChanged();
    if (topology) {
      await getOwningView(node.id)?.rerenderNode(node.id);
      bumpConnectionVersion();
    }
    await processEdited(node.id, [], { topology });
    // Draw again: the store's version is what this popup and the card listen to.
    controlsEditor.open({ ...state! });
  }
  const patch = (id: number, p: Partial<ControlSpec>) => {
    node.controlList = list.map((c) => (c.id === id ? { ...c, ...p } : c));
    const changed = node.controlList.find((c) => c.id === id)!;
    const relabel = "label" in p && changed.kind !== "filter";
    if (relabel) node.relabel(changed);
    void settle(relabel);
  };
  // A new filter takes the first column no control filters yet.
  const addFilter = () => { node.addControl("filter", columns.find((n) => !list.some((c) => c.column === n)) ?? ""); void settle(false); };
  const addPick = () => { node.addControl("pick"); void settle(true); };
  const addNumber = () => { node.addControl("number"); void settle(true); };
  const patchNumber = (id: number | string, p: Partial<ControlSpec>) => { node.setNumber(id, p); void settle(false); };
  const remove = async (c: ControlSpec) => {
    const gone = node.socketsOf(c.id);
    if (gone.length) {
      await dropInputCables(node.id, gone.filter((k) => k.startsWith("options")));
      await dropOutputCables(node.id, gone.filter((k) => !k.startsWith("options")));
    }
    node.removeControl(c.id);
    await settle(gone.length > 0);
  };
  const filters = list.filter((c) => c.kind === "filter");
  const picks = list.filter((c) => c.kind === "pick");
  // The panel's own rows: the hand-made numbers, then the connected table's, each with the range it got.
  const chart = node.cachedChart;
  const shown = isChartValue(chart) && chart.payload?.kind === "controls" ? chart.payload.rows.filter((r) => r.kind === "number") : [];
  const specOf = (r: ControlRow) => list.find((c) => c.kind === "number" && (c.row !== undefined ? NUMBER_ROW + c.row : String(c.id)) === String(r.id));
  const byHand = shown.filter((r) => !String(r.id).startsWith(NUMBER_ROW));
  const fromTable = shown.filter((r) => String(r.id).startsWith(NUMBER_ROW));
  // Set up here for a row the table no longer has: kept, in case the row comes back, and removable.
  const refused = isChartValue(chart) && chart.payload?.kind === "controls" ? chart.payload.numbersError : undefined;
  const inError = new Set(isChartValue(chart) && chart.payload?.kind === "controls" ? chart.payload.numbersHeld : []);
  const lost = refused ? [] : list.filter((c) => c.kind === "number" && c.row !== undefined && !inError.has(c.row) && !fromTable.some((r) => r.id === NUMBER_ROW + c.row));
  const range = (r: ControlRow) => {
    const spec = specOf(r);
    return (
      <>
        <RulesWord>from</RulesWord>
        <RulesNumber label="Lowest" value={spec?.min} placeholder={String(r.min ?? "")} onChange={(v) => patchNumber(r.id, { min: v })} />
        <RulesWord>to</RulesWord>
        <RulesNumber label="Highest" value={spec?.max} placeholder={String(r.max ?? "")} onChange={(v) => patchNumber(r.id, { max: v })} />
        <RulesWord>by</RulesWord>
        <RulesNumber label="Step" value={spec?.step} placeholder={String(r.step ?? "")} onChange={(v) => patchNumber(r.id, { step: v })} />
      </>
    );
  };

  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={() => controlsEditor.close()} note="A choice's options and a table of numbers come from their inputs on the card.">
      <RulesSection title="Filters" action={{ label: "Add Filter", onClick: addFilter }}>
        {filters.length === 0 && <div className="sol-rules__empty">No filters: every row of the data passes through.</div>}
        {filters.map((c, i) => (
          <RulesItem key={c.id} index={i + 1} onRemove={() => void remove(c)} removeLabel="Remove filter" clauses={[]}
            sentence={<>
              <RulesChoice label="Style" value={c.style} options={FILTER_STYLES} onChange={(v) => patch(c.id, { style: v })} />
              <RulesWord>{c.style === "search" ? "in" : "of"}</RulesWord>
              <RulesColumn label="Column" value={c.column ?? ""} columns={columns} blank={c.style === "search" ? "[every text column]" : "choose a column"} onChange={(v) => patch(c.id, { column: v, picked: undefined, from: undefined, to: undefined })} />
              {c.style !== "search" && c.style !== "range" && <>
                <RulesWord>picking</RulesWord>
                <RulesChoice label="Picks" value={c.multi ? "many" : "one"} options={MULTI} onChange={(v) => patch(c.id, { multi: v === "many", picked: v === "many" ? c.picked : c.picked?.slice(0, 1) })} />
              </>}
              <RulesWord>titled</RulesWord>
              <RulesText label="Title" value={c.label ?? ""} placeholder={c.column?.trim() || "its column"} onChange={(v) => patch(c.id, { label: v.trim() || undefined })} />
            </>} />
        ))}
      </RulesSection>
      <RulesSection title="Choices" action={{ label: "Add Choice", onClick: addPick }}>
        {picks.length === 0 && <div className="sol-rules__empty">No choices. A choice lists its connected options and passes the selected one on to drive settings such as Top N or a sort order.</div>}
        {picks.map((c, i) => (
          <RulesItem key={c.id} index={i + 1} onRemove={() => void remove(c)} removeLabel="Remove choice" clauses={[]}
            sentence={<>
              <RulesChoice label="Style" value={c.style === "search" ? "pills" : c.style} options={PICK_STYLES} onChange={(v) => patch(c.id, { style: v })} />
              <RulesWord>titled</RulesWord>
              <RulesText label="Title" value={c.label ?? ""} placeholder={`Choice ${c.id + 1}`} onChange={(v) => patch(c.id, { label: v.trim() || undefined })} />
            </>} />
        ))}
      </RulesSection>
      <RulesSection title="Numbers" action={{ label: "Add Number", onClick: addNumber }}>
        {refused && <div className="sol-rules__empty">{refused}</div>}
        {!refused && shown.length === 0 && lost.length === 0 && <div className="sol-rules__empty">No numbers. Connect a table of names and numbers to "Numbers" for a slider per row, or add one here.</div>}
        {byHand.map((r, i) => {
          const c = specOf(r);
          return c && (
            <RulesItem key={String(r.id)} index={i + 1} onRemove={() => void remove(c)} removeLabel="Remove number" clauses={[]}
              sentence={<>
                <RulesChoice label="Style" value={c.style} options={NUMBER_STYLES} onChange={(v) => patchNumber(r.id, { style: v })} />
                <RulesWord>titled</RulesWord>
                <RulesText label="Title" value={c.label ?? ""} placeholder={`Number ${c.id + 1}`} onChange={(v) => patch(c.id, { label: v.trim() || undefined })} />
                {range(r)}
              </>} />
          );
        })}
        {fromTable.length > 1 && (
          <RulesRow label="Connected rows" help="Shows every row of the table the same way.">
            <RulesSeg label="Connected rows" value={fromTable.every((r) => r.style === "dial") ? "dial" : fromTable.every((r) => r.style === "slider") ? "slider" : ""}
              options={[{ value: "slider", label: "Sliders" }, { value: "dial", label: "Dials" }]}
              onChange={(v) => { for (const r of fromTable) node.setNumber(r.id, { style: v as ControlStyle }); void settle(false); }} />
          </RulesRow>
        )}
        {fromTable.map((r, i) => (
          <RulesItem key={String(r.id)} index={byHand.length + i + 1} clauses={[]}
            sentence={<>
              <RulesChoice label="Style" value={r.style} options={NUMBER_STYLES} onChange={(v) => patchNumber(r.id, { style: v })} />
              <RulesWord>for {r.label}</RulesWord>
              {range(r)}
            </>} />
        ))}
        {lost.map((c, i) => (
          <RulesItem key={`lost-${c.id}`} index={shown.length + i + 1} onRemove={() => void remove(c)} removeLabel="Remove number" clauses={[]}
            sentence={<RulesWord>{c.row}, not in the table{c.value === undefined ? "" : `, set to ${c.value}`}</RulesWord>} />
        ))}
      </RulesSection>
    </RulesPopup>
  );
}
