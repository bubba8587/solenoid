// [[config-popups]], [[B19]] spreadsheetHabits: the Controls card's Edit Controls popup ([[controls]]).
import { useSyncExternalStore } from "react";
import { controlsEditor } from "../controlsEditorStore";
import { notifyGraphChanged, processEdited } from "../process";
import { appThemeStore } from "../appTheme";
import { getOwningView } from "../activeGraph";
import type { ControlSpec, ControlStyle } from "../nodes/control";
import { useFeedShape } from "./ColumnPickerField";
import { dropInputCables, dropOutputCables } from "./cablePrune";
import { bumpConnectionVersion } from "../graphSignals";
import { RulesPopup, RulesSection, RulesItem, RulesWord, RulesChoice, RulesColumn, RulesText } from "./RulesPopup";

const FILTER_STYLES: { value: ControlStyle; label: string }[] = [
  { value: "pills", label: "Pills" }, { value: "dropdown", label: "Dropdown" }, { value: "search", label: "Search" },
  { value: "range", label: "Range" },
];
const PICK_STYLES: { value: ControlStyle; label: string }[] = [
  { value: "pills", label: "Pills" }, { value: "dropdown", label: "Dropdown" },
];
const MULTI = [{ value: "one", label: "one at a time" }, { value: "many", label: "several at once" }];

/** A control as the card's step list names it: "Pills of Company", "Search in Project", "Pills choice: Show". */
export function controlSummary(c: ControlSpec): string {
  const style = (c.kind === "pick" ? PICK_STYLES : FILTER_STYLES).find((s) => s.value === c.style)?.label ?? "Pills";
  if (c.kind === "pick") return `${style} choice${c.label?.trim() ? `: ${c.label.trim()}` : ""}`;
  if (c.style === "search") return `Search in ${c.column?.trim() || "every text column"}`;
  return `${style} of ${c.column?.trim() || "?"}`;
}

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
    const relabel = p.label !== undefined && changed.kind === "pick";
    if (relabel) node.relabel(changed);
    void settle(relabel);
  };
  // A new filter takes the first column no control filters yet.
  const addFilter = () => { node.addControl("filter", columns.find((n) => !list.some((c) => c.column === n)) ?? ""); void settle(false); };
  const addPick = () => { node.addControl("pick"); void settle(true); };
  const remove = async (c: ControlSpec) => {
    const gone = node.socketsOf(c.id);
    if (gone.length) {
      await dropInputCables(node.id, gone.filter((k) => k.startsWith("options")));
      await dropOutputCables(node.id, gone.filter((k) => k.startsWith("pick")));
    }
    node.removeControl(c.id);
    await settle(gone.length > 0);
  };
  const filters = list.filter((c) => c.kind === "filter");
  const picks = list.filter((c) => c.kind === "pick");

  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={() => controlsEditor.close()} note="A choice's options come from its input on the card.">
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
    </RulesPopup>
  );
}
