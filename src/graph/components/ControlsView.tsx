// [[C100]] chartIsAValue, [[B19]] spreadsheetHabits
import { useEffect, useRef, useState } from "react";
import type { ControlRow, ControlsPayload } from "../chartValue";
import type { FrameColType } from "../frame";
import type { SlicerCell } from "../nodes/control";
import { slicerCellText } from "./SlicerNode";
import { fmtCell, cellUnitOf } from "./FrameDisplay";
import { useDraftCommit, INVALID_DRAFT } from "./inlineInput";
import { parseDate } from "../nodes/dateSerial";
import { isSolError } from "../errorValue";
import { stopDragStart } from "../coarse";
import { clamp } from "../nodes/mathUtils";
import { UndoGlyph } from "../touchActions";
import { snapNumber, stepNumber, dialAngle, dialShare, dialArc, DIAL_SWEEP } from "./numberControl";
import "./SlicerNode.css";
import "./ControlsView.css";

/** A click on a control: its new picks, its new search text, a range's new ends (null an open end), or a number's new
 *  setting (null back to its table's). `reset` puts every number back. */
export interface ControlAction { id: number | string; picked?: SlicerCell[]; query?: string; range?: [number | null, number | null]; clear?: true; number?: number | null; reset?: true }

/** Answers once the graph has taken the change in, so a drag can wait for one answer before asking for the next. */
export type OnControlAction = (a: ControlAction) => void | Promise<unknown>;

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
      {options.length === 0 && row.kind === "pick" && !row.errors && <span className="slicer-node__empty">Connect a list of options</span>}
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
  const digits = pct ? t.slice(0, -1) : t;
  const n = Number(digits);
  // Number("") is 0, and an empty field is no number.
  return digits !== "" && Number.isFinite(n) ? (pct ? n / 100 : n) : null;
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

/** A number while it's dragged: the handle follows at once, and the graph takes the newest value each time it is done
 *  with the last, so a slow graph falls behind the hand without queueing. */
function useLiveNumber(row: ControlRow, act: OnControlAction) {
  const shown = useRef(row);
  shown.current = row;
  const [live, setLive] = useState<number | null>(null);
  const queue = useRef<{ busy: boolean; next: number | null; held: boolean }>({ busy: false, next: null, held: false });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const latest = useRef(act);
  latest.current = act;
  const send = async (v: number) => {
    const q = queue.current;
    q.next = v;
    setLive(v);
    if (q.busy) return;
    q.busy = true;
    const before = shown.current;
    try {
      while (q.next !== null) {
        const n = q.next;
        q.next = null;
        await latest.current({ id: row.id, number: n });
      }
    } finally {
      q.busy = false;
      // In manual calculation the panel hasn't caught up: the number stays where it was put until it does.
      if (alive.current && !q.held && shown.current !== before) setLive(null);
    }
  };
  useEffect(() => { if (!queue.current.busy && !queue.current.held) setLive(null); }, [row]);
  return {
    value: live ?? row.value ?? null,
    send: (v: number) => { void send(v); },
    hold: () => { queue.current.held = true; },
    release: () => { queue.current.held = false; },
  };
}

/** Where a thumb's center sits along the track, whose ends it stops half its width short of; an end itself is the track's. */
const thumbAt = (share: number) => (share <= 0 ? "0%" : share >= 1 ? "100%" : `calc(${share * 100}% + ${7 - 14 * share}px)`);

/** Numbers past this many scroll inside the panel. */
const NUMBERS_SHOWN = 8;

/** A number by its name: a slider or a dial, its value typed as well as dragged, and a way back once it is moved off its
 *  table's. */
function NumberControl({ row, act }: { row: ControlRow; act: OnControlAction }) {
  const live = useLiveNumber(row, act);
  // The range the drag began in: one worked out from the number would move under the hand.
  const own = { min: row.min ?? 0, max: row.max ?? 100, step: row.step ?? 1 };
  const [heldRange, setHeldRange] = useState<typeof own | null>(null);
  const { min, max, step } = heldRange ?? own;
  const hold = () => { live.hold(); setHeldRange(own); };
  const release = () => { live.release(); setHeldRange(null); };
  const slider = useRef<HTMLInputElement>(null);
  const press = useRef({ hold, release });
  press.current = { hold, release };
  // On the window, since a card stops the press before the slider hears of it (`cardStopsPress`).
  useEffect(() => {
    let down = false;
    const start = (e: PointerEvent) => { if (e.target === slider.current && slider.current) { down = true; press.current.hold(); } };
    const end = () => { if (down) { down = false; press.current.release(); } };
    window.addEventListener("pointerdown", start, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    return () => {
      window.removeEventListener("pointerdown", start, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
  }, []);
  const at = live.value;
  const show = (v: number) => cellText(v, row, "number");
  const field = useDraftCommit<number | null>(
    at,
    (v) => (v === null ? "" : show(v)),
    (t) => {
      // Emptied, it goes back to what it was: a row is reset by its button.
      if (!t.trim() || (at !== null && t.trim() === show(at).trim())) return at;
      return readNumber(t, cellUnitOf({ type: "number", unit: row.unit })) ?? INVALID_DRAFT;
    },
    (v) => { if (v !== null) live.send(v); },
  );
  const move = (v: number) => { const next = snapNumber(v, min, max, step); if (next !== at) live.send(next); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const next = stepNumber(e.key, at ?? min, min, max, step, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (next !== at) live.send(next);
  };
  const aria = {
    "aria-label": row.label, "aria-valuemin": min, "aria-valuemax": max,
    "aria-valuenow": at ?? undefined, "aria-valuetext": at === null ? "blank" : show(at),
  };
  const value = (
    <span className="sol-controls__number-value">
      <input className="sol-controls__number-field" aria-label={`${row.label} value`} inputMode="decimal" placeholder="blank" size={1}
        style={{ width: `${Math.max(4, field.draft.length + 1)}ch` }}
        value={field.draft} onChange={(e) => field.setDraft(e.target.value)} onBlur={field.onBlur} onKeyDown={field.onKeyDown} />
    </span>
  );
  const reset = row.moved && (
    <button type="button" className="sol-controls__reset" title="Back to the table's value" aria-label={`Reset ${row.label}`}
      onClick={() => void act({ id: row.id, number: null })}><UndoGlyph size={14} /></button>
  );
  const share = at === null ? 0 : dialShare(at, min, max);
  // The bar grows from 0 where the range holds it, so a cost of -2200 reads as that much below nothing.
  const zero = at === null ? 0 : dialShare(0, min, max);
  if (row.style === "dial") {
    return (
      <div className="sol-controls__number sol-controls__number--dial">
        <span className="sol-controls__label" title={row.label}>{row.label}</span>
        <Dial share={share} zero={zero} blank={at === null} aria={aria} onKeyDown={onKeyDown} hold={hold} release={release}
          onShare={(s) => move(min + s * (max - min))} />
        <span className="sol-controls__number-foot">{value}{reset}</span>
      </div>
    );
  }
  return (
    <div className="sol-controls__number">
      <span className="sol-controls__number-head">
        <span className="sol-controls__label" title={row.label}>{row.label}</span>
        {reset}
        {value}
      </span>
      <input ref={slider} type="range" className={`sol-controls__slider${at === null ? " sol-controls__slider--blank" : ""}`} {...aria}
        min={min} max={max} step="any" value={at === null ? min : clamp(at, min, max)}
        style={{ ["--a" as string]: thumbAt(Math.min(zero, share)), ["--b" as string]: thumbAt(Math.max(zero, share)) }}
        onKeyDown={onKeyDown} onChange={(e) => move(Number(e.target.value))} />
    </div>
  );
}

/** A dial of 270°, lowest at the lower left. It turns by the angle around its center, never jumping across the gap at the
 *  foot from one end to the other. */
function Dial({ share, zero, blank, aria, onShare, onKeyDown, hold, release }: {
  share: number; zero: number; blank: boolean; aria: Record<string, string | number | undefined>;
  onShare: (share: number) => void; onKeyDown: (e: React.KeyboardEvent) => void; hold: () => void; release: () => void;
}) {
  const last = useRef<number | null>(null);
  const turn = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const next = dialAngle(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), last.current);
    if (next === null) return;
    last.current = next;
    onShare(next);
  };
  const end = () => { last.current = null; release(); };
  const a = ((share - 0.5) * DIAL_SWEEP * Math.PI) / 180;
  return (
    <svg className={`sol-controls__dial${blank ? " sol-controls__dial--blank" : ""}`} viewBox="0 0 56 50" role="slider" tabIndex={0} {...aria}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = null;
        hold();
        turn(e);
      }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) turn(e); }}
      onPointerUp={end} onPointerCancel={end}>
      <path className="sol-controls__dial-track" d={dialArc(28, 28, 23, 0, 1)} />
      {!blank && share !== zero && <path className="sol-controls__dial-fill" d={dialArc(28, 28, 23, Math.min(zero, share), Math.max(zero, share))} />}
      <circle className="sol-controls__dial-face" cx={28} cy={28} r={16} />
      <line className="sol-controls__dial-hand" x1={28 + 7 * Math.sin(a)} y1={28 - 7 * Math.cos(a)} x2={28 + 13 * Math.sin(a)} y2={28 - 13 * Math.cos(a)} />
    </svg>
  );
}

/** The panel: each control under its label, wrapping across the width it has. */
export function ControlsView({ payload, onAction, fscale = 1 }: { payload: ControlsPayload; onAction?: OnControlAction; fscale?: number }) {
  const act = onAction ?? (() => {});
  const isDial = (r: ControlRow) => r.style === "dial";
  // Sliders before dials, so a narrow panel never strands one slider among the dials.
  const numbers = payload.rows.filter((r) => r.kind === "number").sort((a, b) => Number(isDial(a)) - Number(isDial(b)));
  const others = payload.rows.filter((r) => r.kind !== "number");
  return (
    <div className="sol-controls nowheel nodrag" style={{ ["--chart-fscale" as string]: fscale }}
      onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}>
      {payload.rows.length === 0 && !payload.numbersError && <span className="slicer-node__empty">No controls yet</span>}
      {others.map((row) => (
        <div key={String(row.id)} className={`sol-controls__control sol-controls__control--${row.style}`}>
          <span className="sol-controls__label">{row.label}</span>
          {row.style === "range" && row.kind === "filter"
            ? <Range row={row} act={act} />
            : row.style === "search" && row.kind === "filter"
            ? <Search row={row} act={act} />
            : row.style === "dropdown" && !(row.kind === "filter" && row.multi)
              ? <Dropdown row={row} act={act} />
              : <Pills row={row} act={act} />}
          {row.errors && <span className="sol-controls__error">{row.errors.count === 1 ? `1 value is ${row.errors.code}` : `${row.errors.count} values are errors, the first ${row.errors.code}`}</span>}
        </div>
      ))}
      {filtering(payload.rows) && (
        <button type="button" className="sol-controls__clear" title="Clear every filter"
          onClick={() => void act({ id: "", clear: true })}>Clear Filters</button>
      )}
      {numbers.length > 0 && (
        <div className={`sol-controls__numbers${numbers.length > NUMBERS_SHOWN ? " sol-controls__numbers--long" : ""}`}>
          {numbers.map((row) => <NumberControl key={String(row.id)} row={row} act={act} />)}
        </div>
      )}
      {payload.numbersError && <span className="sol-controls__error">{payload.numbersError}</span>}
      {numbers.filter((r) => r.moved).length > 1 && (
        <button type="button" className="sol-controls__clear" title="Put every number back to its table's value"
          onClick={() => void act({ id: "", reset: true })}>Reset Numbers</button>
      )}
    </div>
  );
}
