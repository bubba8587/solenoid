// [[C100]] chartIsAValue, [[B19]] spreadsheetHabits
import type { ControlRow, ControlsPayload } from "../chartValue";
import type { FrameColType } from "../frame";
import type { SlicerCell } from "../nodes/control";
import { slicerCellText } from "./SlicerNode";
import { useDraftCommit } from "./inlineInput";
import { stopDragStart } from "../coarse";
import "./SlicerNode.css";
import "./ControlsView.css";

/** A click on a control: its new picks, or its new search text. */
export interface ControlAction { id: number | string; picked?: SlicerCell[]; query?: string }

const same = (a: SlicerCell, b: SlicerCell) => a === b || (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b));

function Pills({ row, act }: { row: ControlRow; act: (a: ControlAction) => void }) {
  const options = row.options ?? [];
  const picked = row.picked ?? [];
  const type = (row.type ?? "string") as FrameColType;
  const isOn = (v: SlicerCell) => picked.some((p) => same(p, v));
  const toggle = (v: SlicerCell) => {
    if (row.kind === "pick") return act({ id: row.id, picked: [v] });
    if (!row.multi) return act({ id: row.id, picked: isOn(v) ? [] : [v] });
    const next = isOn(v) ? picked.filter((p) => !same(p, v)) : [...picked, v];
    // Every value picked is the same as none: the filter keeps every row either way, and All says so.
    act({ id: row.id, picked: next.length === options.length ? [] : next });
  };
  return (
    <div className="sol-controls__pills">
      {row.kind === "filter" && (
        <button type="button" className={`slicer-node__pill${picked.length === 0 ? " slicer-node__pill--selected" : ""}`}
          onClick={() => act({ id: row.id, picked: [] })}>All</button>
      )}
      {options.length === 0 && row.kind === "pick" && <span className="slicer-node__empty">Wire a list of options</span>}
      {options.map((v, i) => {
        const text = row.labels?.[i] ?? slicerCellText(v, type);
        return (
          <button key={i} type="button" title={text} className={`slicer-node__pill${isOn(v) ? " slicer-node__pill--selected" : ""}`}
            onClick={() => toggle(v)}>{text}</button>
        );
      })}
    </div>
  );
}

function Dropdown({ row, act }: { row: ControlRow; act: (a: ControlAction) => void }) {
  const options = row.options ?? [];
  const type = (row.type ?? "string") as FrameColType;
  const at = options.findIndex((v) => (row.picked ?? []).some((p) => same(p, v)));
  return (
    <select className="solenoid-node__select sol-controls__select" value={at < 0 ? "" : String(at)}
      onChange={(e) => act({ id: row.id, picked: e.target.value === "" ? [] : [options[Number(e.target.value)]] })}>
      {row.kind === "filter" && <option value="">All</option>}
      {options.map((v, i) => <option key={i} value={String(i)}>{row.labels?.[i] ?? slicerCellText(v, type)}</option>)}
    </select>
  );
}

function Search({ row, act }: { row: ControlRow; act: (a: ControlAction) => void }) {
  const field = useDraftCommit(row.query ?? "", (t) => t, (t) => t, (q) => act({ id: row.id, query: q }));
  return (
    <input className="sol-controls__search" type="search" aria-label={row.label} placeholder={row.column ? `Search ${row.column}` : "Search"}
      value={field.draft} onChange={(e) => field.setDraft(e.target.value)} onBlur={field.onBlur}
      onKeyDown={field.onKeyDown} />
  );
}

/** The panel: each control under its label, wrapping across the width it has. */
export function ControlsView({ payload, onAction, fscale = 1 }: { payload: ControlsPayload; onAction?: (a: ControlAction) => void; fscale?: number }) {
  const act = onAction ?? (() => {});
  return (
    <div className="sol-controls nowheel nodrag" style={{ ["--chart-fscale" as string]: fscale }}
      onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}>
      {payload.rows.length === 0 && <span className="slicer-node__empty">No controls yet</span>}
      {payload.rows.map((row) => (
        <div key={String(row.id)} className={`sol-controls__control sol-controls__control--${row.style}`}>
          <span className="sol-controls__label">{row.label}</span>
          {row.style === "search" && row.kind === "filter"
            ? <Search row={row} act={act} />
            : row.style === "dropdown" && !(row.kind === "filter" && row.multi)
              ? <Dropdown row={row} act={act} />
              : <Pills row={row} act={act} />}
        </div>
      ))}
    </div>
  );
}
