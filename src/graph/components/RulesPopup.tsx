// [[B19]] spreadsheetHabits: the rules popups' kit (tree/specs/canvas/config-popups.md). A card
// whose settings outgrow its face keeps its wired inputs and outputs there and asks the rest here, a section per
// question, in PopupShell's chrome with the card's accent.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeLayer } from "./escapeLayers";
import { PopupShell, popupCardVars } from "./PopupShell";
import { useDraftCommit, INVALID_DRAFT } from "./inlineInput";
import { CloseIcon } from "./CloseIcon";
import "./RulesPopup.css";

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

export function RulesPopup({ title, accent, onClose, note, children, footer = true }: {
  title: string;
  accent?: string;
  onClose: () => void;
  /** A muted line in the footer, left of Done. */
  note?: ReactNode;
  children: ReactNode;
  /** The footer with Done; off while a form in the body has its own confirming button. */
  footer?: boolean;
}) {
  return (
    <PopupShell title={title} onClose={onClose} cardClassName="sol-rules" resizable={{ min: { w: 380, h: 220 } }} cardStyle={popupCardVars({ accent })}>
      <div className="sol-rules__body">{children}</div>
      {footer && (
        <div className="sol-rules__footer">
          {note && <span className="sol-rules__note">{note}</span>}
          <button type="button" className="sol-rules__done" onClick={onClose}>Done</button>
        </div>
      )}
    </PopupShell>
  );
}

export function RulesSection({ title, action, children }: { title: string; action?: { label: string; onClick: () => void }; children: ReactNode }) {
  return (
    <section className="sol-rules__section">
      <div className="sol-rules__head">
        <span className="sol-rules__title">{title}</span>
        {action && <button type="button" className="sol-rules__action" onClick={action.onClick}>{action.label}</button>}
      </div>
      {children}
    </section>
  );
}

/** Settings that belong to the row above them or to one thing (Transitions' settings, the choices that need groups): indented on
 *  the limits' guide line, under an optional small caption, so they read as that row's or that thing's. */
export function RulesGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="sol-rules__group">
      {title && <div className="sol-rules__group-title">{title}</div>}
      {children}
    </div>
  );
}

/** A setting: its label and help on the left, its control on the right. `idle`: the other rules leave it without effect. */
export function RulesRow({ label, help, idle, children }: { label: string; help?: ReactNode; idle?: boolean; children: ReactNode }) {
  return (
    <div className={`sol-rules__row${help ? " sol-rules__row--top" : ""}${idle ? " sol-rules__row--idle" : ""}`}>
      <span className="sol-rules__text">
        <span className="sol-rules__label">{label}</span>
        {help && <span className="sol-rules__help">{help}</span>}
      </span>
      <span className="sol-rules__control">{children}</span>
    </div>
  );
}

export function RulesSeg<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <span className="sol-rules__seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title}
          className={`sol-rules__segbtn${o.value === value ? " sol-rules__segbtn--on" : ""}`}
          onClick={() => onChange(o.value)} onPointerDown={stop}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** A column of the input, or the `blank` choice. A saved name the input lacks stays listed, so another never shows in its place.
 *  The blank choice is what the empty field reads as ([[D96]] emptySlotShowsItsValue): muted when chosen, set apart
 *  from the columns, with `blankHint` saying what it is. */
export function RulesColumn({ value, columns, blank, blankHint, prefix = "", onChange, label }: {
  value: string;
  columns: string[];
  blank: string;
  blankHint?: string;
  prefix?: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const names = value && !columns.includes(value) ? [...columns, value] : columns;
  return (
    <select className={`sol-rules__select${value ? "" : " sol-rules__select--empty"}`} aria-label={label} value={value}
      title={value ? undefined : blankHint} onChange={(e) => onChange(e.target.value)} onPointerDown={stop}>
      <option value="" className="sol-rules__blank" title={blankHint}>{blank}</option>
      {names.length > 0 && (
        <optgroup label="Columns">
          {names.map((c) => <option key={c} value={c}>{prefix}{c}</option>)}
        </optgroup>
      )}
    </select>
  );
}

export function RulesChoice<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <select className="sol-rules__select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} onPointerDown={stop}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** A number, committed on Enter or blur, commas allowed; blank commits none. `percent`: a fraction typed and shown as a percent. */
/** A number, or a percent typed and shown as one. Empty, it shows `placeholder`, else nothing: a required number
 *  ([[D96]] emptySlotShowsItsValue). */
export function RulesNumber({ value, onChange, percent = false, placeholder, label }: {
  value: number | null;
  onChange: (n: number | null) => void;
  percent?: boolean;
  placeholder?: string;
  label: string;
}) {
  const pct = (n: number) => `${Math.round(n * 1e6) / 1e4}%`;
  const field = useDraftCommit<number | null>(
    value,
    (v) => (v == null ? "" : percent ? pct(v) : String(v)),
    (t) => {
      const s = t.replace(/,/g, "").trim();
      if (s === "") return null;
      const n = Number(s.replace(/%$/, ""));
      if (!Number.isFinite(n)) return INVALID_DRAFT;
      return percent ? n / 100 : n;
    },
    onChange,
  );
  return (
    <input className="sol-rules__input sol-rules__input--num" aria-label={label} value={field.draft} inputMode="decimal"
      placeholder={placeholder}
      onChange={(e) => field.setDraft(e.target.value)} onBlur={field.onBlur} onKeyDown={field.onKeyDown} onPointerDown={stop} />
  );
}

export function RulesText({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  const field = useDraftCommit(value, (t) => t, (t) => t, onChange);
  return (
    <input className="sol-rules__input" aria-label={label} value={field.draft} placeholder={placeholder}
      onChange={(e) => field.setDraft(e.target.value)} onBlur={field.onBlur} onKeyDown={field.onKeyDown} onPointerDown={stop} />
  );
}

/** A button that opens a menu of what it can add (the app's popup menu, `sol-popup-menu`), each choice one click. The
 *  menu sits in the popup's overlay, placed from the button, so the body's scroll never clips it; it opens upward when
 *  there's no room below. */
function RulesAddMenu({ label, options }: { label: string; options: { label: string; onPick: () => void }[] }) {
  const [at, setAt] = useState<{ host: Element; style: CSSProperties } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = at !== null;
  useEscapeLayer(open, () => setAt(null));
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = (e.composedPath()[0] ?? e.target) as Node;
      if (!button.current?.contains(t) && !list.current?.contains(t)) setAt(null);
    };
    // Placed once from the button, so a scroll or resize that moves the button closes it, as the app's menus close.
    const close = () => setAt(null);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const toggle = () => {
    const b = button.current;
    if (open || !b) { setAt(null); return; }
    const host = b.closest(".sol-popup-overlay") ?? document.body;
    const r = b.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const below = window.innerHeight - r.bottom > 28 * options.length + 24;
    setAt({ host, style: below
      ? { position: "absolute", left: r.left - h.left, top: r.bottom - h.top + 4, right: "auto" }
      : { position: "absolute", left: r.left - h.left, bottom: h.bottom - r.top + 4, top: "auto", right: "auto" } });
  };
  return (
    <>
      <button ref={button} type="button" className="sol-rules__add" aria-haspopup="menu" aria-expanded={open} onPointerDown={stop} onClick={toggle}>
        {label}
      </button>
      {at && createPortal(
        <div ref={list} className="sol-popup-menu__list sol-rules__menu-list" role="menu" style={at.style}>
          {options.map((o) => (
            <button key={o.label} type="button" role="menuitem" className="sol-popup-menu__item" onClick={() => { setAt(null); o.onPick(); }}>
              {o.label}
            </button>
          ))}
        </div>,
        at.host,
      )}
    </>
  );
}

/** One numbered item of a list (a limit): its sentence of fields beside its number and remove ×, then, indented under
 *  the sentence on a guide line, its clauses (each a line of fields with its own ×) and the Add condition button whose
 *  menu offers the clauses not yet on it. */
export function RulesItem({ index, onRemove, removeLabel, sentence, clauses, add }: {
  index: number;
  onRemove: () => void;
  removeLabel: string;
  sentence: ReactNode;
  clauses: { key: string; content: ReactNode; onRemove: () => void; removeLabel: string }[];
  add?: { label: string; options: { label: string; onPick: () => void }[] };
}) {
  const adding = !!add && add.options.length > 0;
  return (
    <div className="sol-rules__item">
      <span className="sol-rules__num">{index}</span>
      <div className="sol-rules__line">{sentence}</div>
      <RemoveButton onClick={onRemove} label={removeLabel} />
      {(clauses.length > 0 || adding) && (
        <div className={`sol-rules__clauses${clauses.length === 0 ? " sol-rules__clauses--none" : ""}`}>
          {clauses.map((c) => (
            <div key={c.key} className="sol-rules__clause">
              <div className="sol-rules__line">{c.content}</div>
              <RemoveButton onClick={c.onRemove} label={c.removeLabel} />
            </div>
          ))}
          {adding && <div className="sol-rules__clause-add"><RulesAddMenu label={add.label} options={add.options} /></div>}
        </div>
      )}
    </div>
  );
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="sol-rules__remove" onClick={onClick} aria-label={label} title={label}>
      <CloseIcon size={10} />
    </button>
  );
}

/** Where a sentence of fields breaks on a narrow screen (what is measured, then its rule), so it wraps there and only
 *  there; on a wide one the sentence stays on one line. */
export function RulesBreak() {
  return <span className="sol-rules__break" aria-hidden="true" />;
}

export function RulesWord({ children }: { children: ReactNode }) {
  return <span className="sol-rules__word">{children}</span>;
}
