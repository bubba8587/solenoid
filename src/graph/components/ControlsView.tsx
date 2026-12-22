// [[C100]] chartIsAValue, [[B19]] spreadsheetHabits
import type { ControlRow, ControlsPayload } from "../chartValue";
import type { FrameColType } from "../frame";
import type { SlicerCell } from "../nodes/control";
import { slicerCellText } from "./SlicerNode";
import { fmtCell, cellUnitOf } from "./FrameDisplay";
import { useDraftCommit, INVALID_DRAFT } from "./inlineInput";
import { parseDate } from "../nodes/dateSerial";
import { isSolError } from "../errorValue";
import { stopDragStart } from "../coarse";
import "./SlicerNode.css";
import "./ControlsView.css";

/** A click on a control: its new picks, its new search text, or a range's new ends (null an open end). */
export interface ControlAction { id: number | string; picked?: SlicerCell[]; query?: string; range?: [number | null, number | null]; clear?: true }

/** Everything a control has picked, the values its column no longer holds first. */
const picks = (r: ControlRow): SlicerCell[] => [...(r.missing ?? []), ...(r.picked ?? [])];

const NOT_IN_DATA = "not in the data";

/** Whether any filter narrows the data: a pick, a search's text or a range's end. */
function filtering(rows: ControlRow[]): boolean {
  return rows.some((r) => r.kind === "filter" && (picks(r).length > 0 || !!r.query?.trim() || r.from != null || r.to != null));
}

/** A filter's value as its column writes it: the column's format and unit, as a table cell or a chart label. */
function cellText(v: SlicerCell, row: ControlRow, type: FrameColType): string {
  if (row.kind === "pick" || (row.format === undefined && row.unit === undefined)) return slicerCellText(v, type);
  return fmtCell(v, type, row.format, cellUnitOf({ type, unit: row.unit }));
}

const same = (a: SlicerCell, b: SlicerCell) => a === b || (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b));

function Pills({ row, act }: { row: ControlRow; act: (a: ControlAction) => void }) {
  const options = row.options ?? [];
  const picked = row.picked ?? [];
  const type = (row.type ?? "string") as FrameColType;
  const missing = row.missing ?? [];
  const none = picks(row).length === 0;
  const isOn = (v: SlicerCell) => picked.some((p) => same(p, v));
  const toggle = (v: SlicerCell) => {
    if (row.kind === "pick") return act({ id: row.id, picked: [v] });
    if (!row.multi) return act({ id: row.id, picked: isOn(v) ? [] : [v] });
    const next = isOn(v) ? picked.filter((p) => !same(p, v)) : [...picked, v];
    // Every value picked is the same as none: the filter keeps every row either way, and All says so.
    act({ id: row.id, picked: next.length === options.length ? [] : [...missing, ...next] });
  };
  return (
    <div className="sol-controls__pills">
      {row.kind === "filter" && (
        <button type="button" aria-pressed={none} className={`sol-controls__pill${none ? " sol-controls__pill--on" : ""}`}
          onClick={() => act({ id: row.id, picked: [] })}>All</button>
      )}
      {missing.map((v, i) => (
        <button key={`missing-${i}`} type="button" aria-pressed className="sol-controls__pill sol-controls__pill--missing" title="Drop this pick"
          onClick={() => act({ id: row.id, picked: picks(row).filter((p) => !same(p, v)) })}>{cellText(v, row, type)}, {NOT_IN_DATA}</button>
      ))}
      {options.length === 0 && row.kind === "pick" && <span className="slicer-node__empty">Connect a list of options</span>}
      {options.map((v, i) => {
        const text = row.labels?.[i] ?? cellText(v, row, type);
        return (
          <button key={i} type="button" title={text} aria-pressed={isOn(v)} className={`sol-controls__pill${isOn(v) ? " sol-controls__pill--on" : ""}`}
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
  const gone = at < 0 ? row.missing?.[0] : undefined;
  return (
    <select className={`sol-controls__select${gone !== undefined ? " sol-controls__select--missing" : ""}`} value={at >= 0 ? String(at) : gone !== undefined ? "missing" : ""}
      onChange={(e) => act({ id: row.id, picked: e.target.value === "" ? [] : [options[Number(e.target.value)]] })}>
      {row.kind === "filter" && <option value="">All</option>}
      {gone !== undefined && <option value="missing" disabled>{cellText(gone, row, type)}, {NOT_IN_DATA}</option>}
      {options.map((v, i) => <option key={i} value={String(i)}>{row.labels?.[i] ?? cellText(v, row, type)}</option>)}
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

/** A typed number as the column writes it back: commas, a currency sign and the column's unit dropped, a percent read
 *  as its fraction. */
function readNumber(text: string, unit: string | undefined): number | null {
  let t = text.replace(/[,\s]/g, "").replace(/^[-+]?[$€£¥]/, (m) => m.replace(/[$€£¥]/, ""));
  if (unit) t = t.replace(unit.replace(/\s/g, ""), "");
  const pct = t.endsWith("%");
  const n = Number(pct ? t.slice(0, -1) : t);
  return Number.isFinite(n) ? (pct ? n / 100 : n) : null;
}

/** One end of a range: blank is open, a date reads as the app reads dates, a number as typed (commas, a currency sign,
 *  the column's unit and a percent allowed). Both show in the column's format. */
function RangeEnd({ value, type, show, unit, hint, label, onCommit }: { value: number | null; type: FrameColType; show: (v: number) => string; unit?: string; hint: string; label: string; onCommit: (v: number | null) => void }) {
  const date = type === "date";
  const field = useDraftCommit<number | null>(
    value,
    (v) => (v === null ? "" : show(v)),
    (t) => {
      const text = t.trim();
      if (!text) return null;
      // Text left as shown is the value it shows: a formatted end (`$1,435,954`, `Mar 2026`) never re-reads as a
      // rounded or month-start value just because the field lost focus.
      if (value !== null && text === show(value).trim()) return value;
      if (date) { const d = parseDate(text); return isSolError(d) ? INVALID_DRAFT : d; }
      return readNumber(text, unit) ?? INVALID_DRAFT;
    },
    onCommit,
  );
  return (
    <input className="sol-controls__search sol-controls__range-end" aria-label={label} placeholder={hint}
      value={field.draft} onChange={(e) => field.setDraft(e.target.value)} onBlur={field.onBlur} onKeyDown={field.onKeyDown} />
  );
}

function Range({ row, act }: { row: ControlRow; act: (a: ControlAction) => void }) {
  const type = (row.type ?? "number") as FrameColType;
  const from = row.from ?? null, to = row.to ?? null;
  const show = (v: number) => cellText(v, row, type);
  const unit = cellUnitOf({ type, unit: row.unit });
  const hint = (v: number | undefined) => (v === undefined ? "" : show(v));
  return (
    <div className="sol-controls__range">
      <RangeEnd value={from} type={type} show={show} unit={unit} hint={hint(row.bounds?.[0])} label={`${row.label} from`} onCommit={(v) => act({ id: row.id, range: [v, to] })} />
      <span className="sol-controls__range-to">to</span>
      <RangeEnd value={to} type={type} show={show} unit={unit} hint={hint(row.bounds?.[1])} label={`${row.label} to`} onCommit={(v) => act({ id: row.id, range: [from, v] })} />
    </div>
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
          {row.style === "range" && row.kind === "filter"
            ? <Range row={row} act={act} />
            : row.style === "search" && row.kind === "filter"
            ? <Search row={row} act={act} />
            : row.style === "dropdown" && !(row.kind === "filter" && row.multi)
              ? <Dropdown row={row} act={act} />
              : <Pills row={row} act={act} />}
        </div>
      ))}
      {filtering(payload.rows) && (
        <button type="button" className="sol-controls__clear" title="Clear every filter"
          onClick={() => act({ id: "", clear: true })}>Clear Filters</button>
      )}
    </div>
  );
}
