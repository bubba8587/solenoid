// [[C118]] formatTravelsWithValue, [[C25]] firstClassUnits, [[C79]] packActivationIsPresentation

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type * as React from "react";
import {
  FORMAT_STYLE_LABELS, FORMAT_STYLE_GROUPS, DATE_FORMAT_STYLES, UNIT_ANNOTATIONS,
  LOGICAL_STYLE_LABELS, TEXT_CASE_LABELS, unitGroupLabel, type FormatStyleId, type LogicalStyle, type TextCase,
} from "../formatAnnotationStore";
import { packsStore } from "../packs";
import { activePackUnits, activePackFormats } from "../fcExtensions";
import { LazySelect } from "./LazySelect";
import { usePendingDraft } from "../draftFlush";
import { stopDragStart } from "../coarse";
import { isEnter } from "../enterKey";

// The FC's flow states (authored ← →, inherited → →, dictated ← ←): tree/specs/values/format-model.md.

export function FcArrow({ dir, title }: { dir: "back" | "fwd"; title?: string }) {
  return (
    <span
      className="solenoid-fc__arrow"
      aria-hidden="true"
      title={title}
      style={{ display: "inline-flex", opacity: 0.72, flex: "0 0 auto" }}
    >
      <svg width="9" height="9" viewBox="0 0 14 14" fill="none" stroke="currentColor"
           strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {dir === "fwd"
          ? (<><path d="M2.5 7h8.2" /><path d="M7 3.3 10.7 7 7 10.7" /></>)
          : (<><path d="M11.5 7H3.3" /><path d="M7 3.3 3.3 7 7 10.7" /></>)}
      </svg>
    </span>
  );
}

// Pack groups append before "custom"; mirrors FormatControllerNode.
const BASE_UNIT_GROUP_ORDER: string[] = [
  "none", "angle", "length", "mass", "temperature",
  "time", "area", "volume", "speed", "data", "currency",
];

type FcOption = { id: string; label: string };

interface FcFormatOptions {
  unitGroups: Map<string, FcOption[]>;
  unitGroupOrder: string[];
  packFormatGroups: Map<string, FcOption[]>;
}

export function useFcFormatOptions(): FcFormatOptions {
  const packsVersion = useSyncExternalStore(packsStore.subscribe, packsStore.version);
  return useMemo(() => {
    const unitGroups = new Map<string, FcOption[]>();
    const add = (g: string, u: FcOption) => {
      if (!unitGroups.has(g)) unitGroups.set(g, []);
      unitGroups.get(g)!.push({ id: u.id, label: u.label });
    };
    for (const u of UNIT_ANNOTATIONS) add(u.group, u);
    const unitGroupOrder = [...BASE_UNIT_GROUP_ORDER];
    for (const u of activePackUnits()) {
      add(u.group, u);
      if (!unitGroupOrder.includes(u.group)) unitGroupOrder.push(u.group);
    }
    if (unitGroups.has("custom")) unitGroupOrder.push("custom");

    const packFormatGroups = new Map<string, FcOption[]>();
    for (const f of activePackFormats()) {
      const g = f.group ?? "Pack";
      if (!packFormatGroups.has(g)) packFormatGroups.set(g, []);
      packFormatGroups.get(g)!.push({ id: f.id, label: f.label });
    }
    return { unitGroups, unitGroupOrder, packFormatGroups };
  }, [packsVersion]);
}

export function numberFormatOptions(packFormatGroups: Map<string, FcOption[]> = new Map()) {
  return (
    <>
      {Object.entries(FORMAT_STYLE_GROUPS).map(([group, styles]) =>
        styles.length === 1 && group === "General" ? (
          <option key={styles[0]} value={styles[0]}>{FORMAT_STYLE_LABELS[styles[0]]}</option>
        ) : (
          <optgroup key={group} label={group}>
            {styles.map((s) => (
              <option key={s} value={s}>{FORMAT_STYLE_LABELS[s]}</option>
            ))}
          </optgroup>
        )
      )}
      {[...packFormatGroups].map(([group, items]) => (
        <optgroup key={`pack:${group}`} label={group}>
          {items.map((f) => (
            <option key={f.id} value={f.id}>{f.label}</option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

function unitOptions(opts: FcFormatOptions) {
  return (
    <>
      {opts.unitGroupOrder.map((group) => {
        const items = opts.unitGroups.get(group);
        if (!items?.length) return null;
        if (group === "none") {
          return items.map((u) => (
            <option key={u.id} value={u.id}>No unit</option>
          ));
        }
        return (
          <optgroup key={group} label={unitGroupLabel(group)}>
            {items.map((u) => (
              <option key={u.id} value={u.id}>
                {u.id === "custom" ? "Custom…" : (u.label.trim() || u.id)}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}


/** A caller passing `inherit` handles `""` in `onChange` by dropping its pick; an element, not a component, because LazySelect's collapsed render walks for `type === "option"`. */
function inheritOption(show?: boolean) {
  return show ? <option value="" title="Inherit the upstream format">—</option> : null;
}

export function FormatStyleSelect({ value, onChange, className, title, inherit }: {
  value: FormatStyleId | "";
  onChange: (v: FormatStyleId | "") => void;
  className?: string;
  title?: string;
  inherit?: boolean;
}) {
  const opts = useFcFormatOptions();
  return (
    <LazySelect
      className={className}
      value={value}
      title={title ?? "Number format"}
      onChange={(e) => onChange(e.target.value)}
    >
      {inheritOption(inherit)}
      {numberFormatOptions(opts.packFormatGroups)}
    </LazySelect>
  );
}

export function DateStyleSelect({ value, onChange, className, title, inherit }: {
  value: FormatStyleId | "";
  onChange: (v: FormatStyleId | "") => void;
  className?: string;
  title?: string;
  inherit?: boolean;
}) {
  return (
    <LazySelect
      className={className}
      value={value}
      title={title ?? "Date format"}
      onChange={(e) => onChange(e.target.value)}
    >
      {inheritOption(inherit)}
      {DATE_FORMAT_STYLES.map((s) => (
        <option key={s} value={s}>
          {s === "date_custom" ? "Custom…" : FORMAT_STYLE_LABELS[s]}
        </option>
      ))}
    </LazySelect>
  );
}

export function LogicalStyleSelect({ value, onChange, className, title, inherit }: {
  value: string | undefined;
  onChange: (v: LogicalStyle | "") => void;
  className?: string;
  title?: string;
  inherit?: boolean;
}) {
  return (
    <LazySelect
      className={className}
      value={value ?? "truefalse"}
      title={title ?? "TRUE/FALSE display"}
      onChange={(e) => onChange(e.target.value as LogicalStyle | "")}
    >
      {inheritOption(inherit)}
      {Object.entries(LOGICAL_STYLE_LABELS).map(([id, label]) => (
        <option key={id} value={id}>{label}</option>
      ))}
    </LazySelect>
  );
}

export function TextCaseSelect({ value, onChange, className, title, inherit }: {
  value: string | undefined;
  onChange: (v: TextCase | "" | "chip") => void;
  className?: string;
  title?: string;
  inherit?: boolean;
}) {
  return (
    <LazySelect
      className={className}
      value={value ?? "none"}
      title={title ?? "Letter case / chip, display only"}
      onChange={(e) => onChange(e.target.value as TextCase | "" | "chip")}
    >
      {inheritOption(inherit)}
      {Object.entries(TEXT_CASE_LABELS).map(([id, label]) => (
        <option key={id} value={id}>{label}</option>
      ))}
      <option value="chip" title="Render as a categorical color chip">Chip</option>
    </LazySelect>
  );
}

/** `disabled` is the locked state ([[C25]] firstClassUnits). */
export function UnitSelect({ value, onChange, className, title, disabled }: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  const opts = useFcFormatOptions();
  return (
    <LazySelect
      className={className}
      value={value}
      disabled={disabled}
      title={title ?? "Unit"}
      onChange={(e) => onChange(e.target.value)}
    >
      {unitOptions(opts)}
    </LazySelect>
  );
}

/** A Custom style's pattern, committed on Enter or blur ([[B19]] spreadsheetHabits); a blank entry keeps the pattern shown. */
export function CustomPatternField({ value, date, onCommit, className }: {
  value: string;
  date: boolean;
  onCommit: (pattern: string) => void;
  className?: string;
}) {
  // Its own draft, not inlineInput's useDraftCommit: that module reaches the graph editor, which the Obsidian plugin can't bundle.
  const [draft, setDraft] = useState(value);
  const canceled = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);
  const commit = () => { const next = draft.trim() || value; if (next !== value) onCommit(next); else setDraft(value); };
  usePendingDraft(draft !== value, commit);
  const field = {
    draft,
    setDraft,
    onBlur: () => { if (canceled.current) { canceled.current = false; setDraft(value); return; } commit(); },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur(); }
      else if (e.key === "Escape") { canceled.current = true; e.currentTarget.blur(); }
    },
  };
  return (
    <input
      type="text"
      className={className}
      value={field.draft}
      spellCheck={false}
      aria-label="Custom format pattern"
      title={date ? "Date pattern: DD, MMM, YYYY, HH, mm and so on" : "Number pattern: 0, # and . for digits, a comma for grouping"}
      placeholder={date ? "pattern, for example YYYY-MM-DD" : 'format, for example "0.00"'}
      onChange={(e) => field.setDraft(e.target.value)}
      onBlur={field.onBlur}
      onKeyDown={(e) => { e.stopPropagation(); field.onKeyDown(e); }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
    />
  );
}

/** A custom unit suffix (e.g. `widgets`, `bpm`), committed on Enter or blur ([[B19]] spreadsheetHabits). */
export function CustomUnitField({ value, onCommit, className }: {
  value: string;
  onCommit: (unit: string) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const canceled = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);
  const commit = () => { const next = draft.trim(); if (next !== value) onCommit(next); else setDraft(value); };
  usePendingDraft(draft !== value, commit);
  return (
    <input
      type="text"
      className={className}
      value={draft}
      spellCheck={false}
      aria-label="Custom unit"
      title="Custom unit label (for example widgets or bpm)"
      placeholder="unit, e.g. widgets"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (canceled.current) { canceled.current = false; setDraft(value); return; } commit(); }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur(); }
        else if (e.key === "Escape") { canceled.current = true; e.currentTarget.blur(); }
      }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
    />
  );
}
