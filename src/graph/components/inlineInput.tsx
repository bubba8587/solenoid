// [[B19]] spreadsheetHabits (useDraftCommit, useEditableLabel), [[C28]] literalsIffEditable, [[B11]] maximalMerge. Mechanics: tree/specs/documents/literal-input-editors.md.
import { FieldResizeGrip } from "./FieldResizeGrip";
import type { Emit } from "./nodeKit";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from "react";
import { useKatexRender } from "./katexLoader";
import type { GraphSocket } from "../graphModel";
import { processGraph } from "../process";
import { scheduleAutosave } from "../persistence";
import { connectionVersionStore } from "../graphSignals";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { reconcileTypesAfterEdit } from "../fcReconcile";
import { collapseStore } from "../collapseStore";
import { NodeSocket, MeasuredSocketRow } from "./NodeSocket";
import { CollapsedInputPill } from "./CollapsedInputPill";
import { ColumnPickerField, ColumnListField } from "./ColumnPickerField";
import { columnPickersOf } from "../nodes/columnPickerHook";
import { stopDragStart } from "../coarse";
import { usePendingDraft } from "../draftFlush";
import { clipboardLines, linesToListLiteral, listLiteralLines, pasteIntoListLiteral } from "../listLiterals";
import { emptyFieldShown } from "../emptySlots";
import { cardName } from "../sourceNames";
import { rolesOf } from "../nodes/shared";
import { DEFAULT_DATE_FORMAT } from "../nodes/dateSerial";
import { COLTYPE_ORDER, COLTYPE_NAME, COLTYPE_CHOICES } from "./columnHeadControls";
import { CycleButton } from "./CycleButton";
import { drawnFieldOf, keyedKindOf, type KeyedKind, type DrawnField } from "../literalFields";
export type { KeyedKind } from "../literalFields";
import "./colType.css";
import { isEnter } from "../enterKey";

// Body-height estimate only; socket placement is measured per row.
export const INPUT_ROW_PITCH = 28;

/** Derived at render time, never cached in state, so any re-render sees the current graph. */
export function useConnectedInputs(nodeId: string): Set<string> {
  // getOwningEditor, not getEditor: a node inside a drill-in must read its own graph's connections. The snapshot is this
  // card's own wired inputs, so a cable elsewhere re-renders no card but the ones it touches.
  const key = useSyncExternalStore(connectionVersionStore.subscribe, () => wiredKeys(nodeId));
  return useMemo(() => new Set(key ? key.split("\u0001") : []), [key]);
}

function wiredKeys(nodeId: string): string {
  const keys: string[] = [];
  for (const c of getOwningEditor(nodeId)?.connectionsInto(nodeId) ?? []) {
    if (typeof c.targetInput === "string") keys.push(c.targetInput);
  }
  return keys.sort().join("\u0001");
}

type IncomingSource = { sourceId: string; sourceOutput: string; label: string };

/** Derived at render time because a source's label changes on rename, not only on connection changes; the snapshot is
 *  this card's own incoming cables and their sources' names, so only a change to those re-renders it. */
export function useIncomingSources(nodeId: string): Map<string, IncomingSource> {
  const key = useSyncExternalStore(connectionVersionStore.subscribe, () => incomingKey(nodeId));
  return useMemo(() => {
    const map = new Map<string, IncomingSource>();
    if (!key) return map;
    for (const row of key.split("\u0002")) {
      const [input, sourceId, sourceOutput, label] = row.split("\u0001");
      map.set(input, { sourceId, sourceOutput, label });
    }
    return map;
  }, [key]);
}

function incomingKey(nodeId: string): string {
  const editor = getOwningEditor(nodeId);
  const rows: string[] = [];
  for (const c of editor?.connectionsInto(nodeId) ?? []) {
    if (typeof c.targetInput !== "string") continue;
    rows.push([c.targetInput, c.source, String(c.sourceOutput), cardName(editor?.getNode(c.source))].join("\u0001"));
  }
  return rows.sort().join("\u0002");
}

/** `parse` result for a draft that can't become a value (commit reverts). */
export const INVALID_DRAFT = Symbol("invalid-draft");

/** [[B19]] spreadsheetHabits. `apply` owns the mirror + processGraph, never onChange. */
export function useDraftCommit<T>(
  committed: T,
  toText: (v: T) => string,
  parse: (text: string) => T | typeof INVALID_DRAFT,
  apply: (v: T) => void,
) {
  const [draft, setDraft] = useState(() => toText(committed));
  const canceled = useRef(false);
  useEffect(() => { setDraft(toText(committed)); }, [committed]);
  const commit = () => {
    const next = parse(draft);
    if (next === INVALID_DRAFT || Object.is(next, committed)) {
      setDraft(toText(committed));
      return;
    }
    apply(next);
  };
  usePendingDraft(draft !== toText(committed), commit);
  const onBlur = () => {
    if (canceled.current) { canceled.current = false; setDraft(toText(committed)); return; }
    commit();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur(); }
    else if (e.key === "Escape") { canceled.current = true; e.currentTarget.blur(); }
  };
  return { draft, setDraft, onBlur, onKeyDown };
}

// The title swallows the pointer (the caret needs it); the rest of the header stays the drag handle.
const stopTitle = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** A list field takes cells copied from a grid as its items; an <input> would run their lines together. */
const pasteCells = (setDraft: (v: string) => void) => (e: React.ClipboardEvent<HTMLInputElement>) => {
  const el = e.currentTarget;
  const next = pasteIntoListLiteral(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, e.clipboardData.getData("text/plain"));
  if (next === null) return;
  e.preventDefault();
  setDraft(next);
};

/** Spread `inputProps` onto the editing <input> and `displayProps` onto the display; Group drives `begin()` itself. */
export function useEditableLabel(node: { label: string; edited?: () => void }, onCommit?: () => void) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.label);
  const canceled = useRef(false);
  useEffect(() => { if (!editing) setDraft(node.label); }, [node.label, editing]);

  const begin = () => { setDraft(node.label); canceled.current = false; setEditing(true); };
  const commit = () => {
    setEditing(false);
    if (canceled.current) { canceled.current = false; return; }
    if (draft !== node.label) { node.label = draft; node.edited?.(); scheduleAutosave(); onCommit?.(); }
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur(); }
    else if (e.key === "Escape") { canceled.current = true; e.currentTarget.blur(); }
  };
  return {
    editing,
    begin,
    inputProps: {
      value: draft,
      autoFocus: true,
      spellCheck: false,
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value),
      onBlur: commit,
      onKeyDown,
      onPointerDown: stopTitle,
      onMouseDown: stopTitle,
    },
    displayProps: {
      onClick: begin,
      onPointerDown: stopTitle,
      onMouseDown: stopTitle,
    },
  };
}

const numToText = (v: number | undefined) => (v == null ? "" : String(v));
const parseNum = (t: string): number | undefined | typeof INVALID_DRAFT => {
  if (t.trim() === "") return undefined;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : INVALID_DRAFT;
};

export function InlineNumberField({
  value,
  onChange,
  placeholder,
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  placeholder?: string;
}) {
  const field = useDraftCommit(value, numToText, parseNum, onChange);

  return (
    <input
      type="number"
      className="solenoid-node__inline-input"
      value={field.draft}
      placeholder={placeholder}
      onChange={(e: ChangeEvent<HTMLInputElement>) => field.setDraft(e.target.value)}
      onBlur={field.onBlur}
      onKeyDown={field.onKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      spellCheck={false}
    />
  );
}

export function QuotedTextInput(props: {
  value: string;
  onChange: (v: string) => void;
  variant?: "inline" | "value";
  autoFocus?: boolean;
  placeholder?: string;
  /** The multi-line field shows a grip; a dragged height holds until the text outgrows it. */
  resizable?: boolean;
  /** A `<datalist>` id for type-ahead suggestions (the caller renders the list). */
  listId?: string;
}) {
  // Multi-line textarea: a single-line <input> silently strips newlines on paste.
  return props.variant === "value"
    ? <QuotedValueTextarea value={props.value} onChange={props.onChange} autoFocus={props.autoFocus} resizable={props.resizable} />
    : <QuotedInlineInput value={props.value} onChange={props.onChange} autoFocus={props.autoFocus} placeholder={props.placeholder} listId={props.listId} />;
}

function QuotedInlineInput({ value, onChange, autoFocus, placeholder, listId }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; placeholder?: string; listId?: string }) {
  const field = useDraftCommit(value, (v) => v, (t) => t, onChange);
  return (
    <span className="solenoid-node__quoted solenoid-node__quoted--inline">
      <span className="solenoid-node__quote" aria-hidden="true">"</span>
      <span className="solenoid-node__quoted-field">
        <input
          type="text"
          className="solenoid-node__quoted-input"
          value={field.draft}
          placeholder={placeholder}
          list={listId}
          onChange={(e) => field.setDraft(e.target.value)}
          onBlur={field.onBlur}
          onKeyDown={field.onKeyDown}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
          spellCheck={false}
          autoFocus={autoFocus}
        />
      </span>
      <span className="solenoid-node__quote" aria-hidden="true">"</span>
    </span>
  );
}

const VALUE_TEXTAREA_MAX = 200;

function QuotedValueTextarea({ value, onChange, autoFocus, resizable }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; resizable?: boolean }) {
  const [draft, setDraft] = useState(value);
  const canceled = useRef(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const dragged = useRef(0);
  useEffect(() => { setDraft(value); }, [value]);
  // Before paint, so the grow never flickers.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(dragged.current, Math.min(el.scrollHeight, VALUE_TEXTAREA_MAX))}px`;
  }, [draft]);
  const commit = () => {
    if (canceled.current) { canceled.current = false; setDraft(value); return; }
    if (draft === value) return;
    onChange(draft);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") { canceled.current = true; e.currentTarget.blur(); }
  };
  return (
    <span className="solenoid-node__quoted solenoid-node__quoted--value solenoid-node__quoted--multiline">
      <span className={`solenoid-node__quoted-field${resizable ? " solenoid-field-resizable" : ""}`}>
        <textarea
          ref={ref}
          className="solenoid-node__quoted-input solenoid-node__quoted-textarea nowheel"
          value={draft}
          rows={1}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          spellCheck={false}
          autoFocus={autoFocus}
        />
        {resizable && <FieldResizeGrip targetRef={ref} axes="both" minHeight={24} onResize={(h) => { dragged.current = h; }} />}
      </span>
    </span>
  );
}

export function InlineTextField({
  value,
  onChange,
  placeholder,
  listId,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  placeholder?: string;
  listId?: string;
}) {
  return <QuotedTextInput value={value ?? ""} onChange={onChange} placeholder={placeholder} listId={listId} />;
}

/** A wildcard slot's keyed literal: the text as keyed, and the type button beside it that says which kind the core reads
 *  it as ([[C10]] socketLattice: a kind shows before it is read, never guessed from the text; [[C58]] tableInputRawText).
 *  A kind picked or text keyed recolors the unwired socket (`keyedRestType`). */
export function KeyedField({ node, slot, placeholder }: { node: AutoLiteralHost & { id: string; edited?: () => void }; slot: string; placeholder?: string }) {
  const kind = keyedKindOf(node, slot);
  const text = node.stringLiterals?.[slot] ?? "";
  async function commit(next: { text?: string; kind?: KeyedKind }) {
    const strs = (node.stringLiterals ??= {});
    if (next.text !== undefined) {
      if (next.text === "") delete strs[slot];
      else strs[slot] = next.text;
    }
    if (next.kind !== undefined) (node.literalKinds ??= {})[slot] = next.kind;
    node.edited?.();
    const ed = getOwningEditor(node.id);
    const ar = getOwningView(node.id);
    if (ed && ar) reconcileTypesAfterEdit(ed, ar);
    await processGraph(node.id);
  }
  return (
    <span className="solenoid-node__keyed">
      {kind === "string" ? (
        <QuotedInlineInput value={text} onChange={(t) => void commit({ text: t })} placeholder={placeholder} />
      ) : (
        <KeyedInput value={text} onChange={(t) => void commit({ text: t })} placeholder={kind === "date" ? DEFAULT_DATE_FORMAT : placeholder} />
      )}
      <CycleButton
        title={`Read as ${COLTYPE_NAME[kind]}. Cycles Number / Text / Date / Boolean; hold to pick one.`}
        choices={COLTYPE_CHOICES}
        at={COLTYPE_ORDER.indexOf(kind)}
        onPick={(i) => void commit({ kind: COLTYPE_ORDER[i] })}
      />
    </span>
  );
}

function KeyedInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const field = useDraftCommit(value, (v) => v, (t) => t.trim(), onChange);
  return (
    <input
      type="text"
      className="solenoid-node__inline-input"
      value={field.draft}
      placeholder={placeholder}
      onChange={(e: ChangeEvent<HTMLInputElement>) => field.setDraft(e.target.value)}
      onBlur={field.onBlur}
      onKeyDown={field.onKeyDown}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
      spellCheck={false}
    />
  );
}

interface AutoLiteralHost {
  /** Each keyed wildcard slot's kind, where it isn't Number ([[C10]] socketLattice). */
  literalKinds?: Record<string, KeyedKind>;
  stringLiterals?: Record<string, string>;
}

/** The TRUE/FALSE checkbox: a logical Value Input, and every unwired logical input's field. */
export function LogicalCheck({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <label
      style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", padding: "2px 0" }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        style={{ width: 14, height: 14 }}
      />
      <span style={{ fontSize: 13, color: checked ? "color-mix(in srgb, var(--sol-ok) 70%, var(--text))" : "var(--text-dim)" }}>
        {checked ? "TRUE" : "FALSE"}
      </span>
    </label>
  );
}

export function InlineCsvField({
  value,
  onChange,
  listId,
  placeholder,
  sans,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  listId?: string;
  /** In the UI face, as List Input's rows are, not the value face. */
  sans?: boolean;
  /** What the field's declared empty kind shows ([[D96]] emptySlotShowsItsValue), "" for one that shows nothing; a field
   *  that declares none hints at the form. */
  placeholder?: string;
}) {
  const field = useDraftCommit(value ?? "", (v) => v, (t) => t, onChange);
  return (
    <input
      type="text"
      className={`solenoid-node__inline-input solenoid-node__inline-input--list${sans ? " solenoid-node__inline-input--sans" : ""}`}
      value={field.draft}
      placeholder={placeholder ?? "a, b, c"}
      list={listId}
      onPaste={pasteCells(field.setDraft)}
      onChange={(e: ChangeEvent<HTMLInputElement>) => field.setDraft(e.target.value)}
      onBlur={field.onBlur}
      onKeyDown={field.onKeyDown}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
      spellCheck={false}
    />
  );
}

const ITEM_LINES_MAX = 112;

/** A text list's items, a line each, so a comma is part of an item. The card keeps them as the comma-separated text every list field does. */
export function ItemLinesField({ value, onChange }: { value: string | undefined; onChange: (v: string) => void }) {
  const committed = value ?? "";
  // Text left as shown commits nothing: writing it back would respell the literal.
  const field = useDraftCommit(committed, listLiteralLines, (t) => (t === listLiteralLines(committed) ? committed : linesToListLiteral(t)), onChange);
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, ITEM_LINES_MAX)}px`;
  }, [field.draft]);
  return (
    <textarea
      ref={ref}
      className="solenoid-node__inline-input solenoid-node__inline-input--list solenoid-node__inline-input--sans solenoid-node__item-lines nowheel"
      title="One item per line"
      value={field.draft}
      rows={1}
      onPaste={(e) => {
        const lines = clipboardLines(e.clipboardData.getData("text/plain"));
        if (lines === null) return;
        e.preventDefault();
        const el = e.currentTarget;
        field.setDraft(el.value.slice(0, el.selectionStart) + lines + el.value.slice(el.selectionEnd));
      }}
      onChange={(e) => field.setDraft(e.target.value)}
      onBlur={field.onBlur}
      onKeyDown={(e) => { if (e.key === "Escape") field.onKeyDown(e); }}
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
      spellCheck={false}
    />
  );
}

type InputPort = { socket: GraphSocket; label?: string };
export type InlineNode = {
  id: string;
  inputs: Record<string, InputPort | undefined>;
  literals?: Record<string, number>;
  stringLiterals?: Record<string, string>;
  literalKinds?: Record<string, KeyedKind>;
  edited?: () => void;
};

type Props = {
  node: InlineNode;
  emit: Emit;
  keys?: string[];
  labelFor?: (key: string, index: number) => string;
  titleFor?: (key: string) => string | undefined;
  /** Socket and label only: the value comes from a cable or an editor elsewhere on the card. */
  cableOnlyKeys?: ReadonlySet<string>;
  /** Inputs whose wired card's name is shown whole, wrapping, not cut short: a rule wired in, whose name says what it is. */
  fullWiredKeys?: ReadonlySet<string>;
  mathLabelKeys?: ReadonlySet<string>;
  /** Rendered as a native `<datalist>`, so typing offers matches but any value still commits. */
  suggest?: Record<string, readonly string[]>;
  /** A control at the end of a key's row, such as Find's Aa. */
  trailing?: Record<string, ReactNode>;
};

function MathLabel({ text }: { text: string }) {
  const render = useKatexRender();
  const html = useMemo(() => {
    if (!render) return null;
    try {
      return render(text, { throwOnError: false, displayMode: false });
    } catch {
      return null;
    }
  }, [text, render]);
  return html == null
    ? <span className="solenoid-node__io-label">{text}</span>
    : <span className="solenoid-node__io-label" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function InlineInputs({ node, emit, keys, labelFor, titleFor, cableOnlyKeys, fullWiredKeys, mathLabelKeys, suggest, trailing }: Props) {
  const connected = useConnectedInputs(node.id);
  const incoming = useIncomingSources(node.id);
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(node.id));
  const literals = (node.literals ??= {});
  const roles = rolesOf(node as unknown as Parameters<typeof rolesOf>[0]);
  const suggestId = suggest ? `sol-suggest-${node.id}` : undefined;
  const suggestOptions = suggest ? Array.from(new Set(Object.values(suggest).flat())) : [];

  const entries: [string, InputPort][] = (keys ?? Object.keys(node.inputs))
    .map((k) => [k, node.inputs[k]] as [string, InputPort | undefined])
    .filter((e): e is [string, InputPort] => !!e[1]);

  const strLiterals = (node.stringLiterals ??= {});
  const pickerKeys = new Map(columnPickersOf(node).map((p) => [p.key, p]));

  // A literal edit can move a derived socket type with no connection event ([[B11]] maximalMerge).
  function settleTypes() {
    const ed = getOwningEditor(node.id);
    const ar = getOwningView(node.id);
    if (ed && ar) reconcileTypesAfterEdit(ed, ar);
  }

  // A card that tells typed values from its seeded defaults hears about each edit (Series).
  const noteEdit = (key: string, cleared: boolean) =>
    (node as { noteLiteralEdit?: (key: string, cleared: boolean) => void }).noteLiteralEdit?.(key, cleared);

  async function set(key: string, v: number | undefined) {
    if (v === undefined) delete literals[key];
    else literals[key] = v;
    noteEdit(key, v === undefined);
    settleTypes();
    await processGraph(node.id);
  }

  async function setStr(key: string, v: string) {
    strLiterals[key] = v;
    noteEdit(key, v === "");
    settleTypes();
    await processGraph(node.id);
  }

  if (collapsed) {
    if (entries.length >= 2) {
      return <CollapsedInputPill node={node} emit={emit} keys={entries.map(([k]) => k)} />;
    }
    return (
      <>
        {entries.map(([key, input]) => (
          <NodeSocket
            key={key}
            side="input"
            socketKey={key}
            nodeId={node.id}
            emit={emit}
            payload={input.socket}
          />
        ))}
      </>
    );
  }

  return (
    <>
      {entries.map(([key, input], i) => {
        const socket = input.socket;
        // One field per input, the one the core reads ([[C28]] literalsIffEditable).
        const field: DrawnField = cableOnlyKeys?.has(key) ? "none" : drawnFieldOf(node, key);
        const label = labelFor ? labelFor(key, i) : (input.label || key);
        const empty = emptyFieldShown(node.constructor.name, key, roles?.[key], (node as { op?: string }).op);
        const placeholder = empty?.shown;
        const isConn = connected.has(key);
        const picker = pickerKeys.get(key);
        return (
          <MeasuredSocketRow key={key} side="input" socketKey={key} nodeId={node.id} emit={emit} payload={socket} example={empty?.kind === "example"}>
            {mathLabelKeys?.has(key)
              ? <MathLabel text={label} />
              : <span className="solenoid-node__io-label" title={titleFor?.(key)}>{label}</span>}
            {isConn ? (
              <span
                className={fullWiredKeys?.has(key) ? "solenoid-node__io-wired solenoid-node__io-wired--whole" : "solenoid-node__io-wired"}
                title="Driven by the incoming cable named here"
              >↩ {incoming.get(key)?.label || "wired"}</span>
            ) : field === "keyed" ? (
              <KeyedField node={node} slot={key} placeholder={placeholder} />
            ) : field === "number" ? (
              <InlineNumberField value={literals[key]} onChange={(v) => set(key, v)} placeholder={placeholder} />
            ) : field === "logical" ? (
              <LogicalCheck checked={!!literals[key]} onToggle={() => void set(key, literals[key] ? 0 : 1)} />
            ) : field === "date" ? (
              <InlineTextField value={strLiterals[key]} onChange={(v) => setStr(key, v)} placeholder={DEFAULT_DATE_FORMAT} />
            ) : field === "text" ? (
              picker ? (
                <ColumnPickerField nodeId={node.id} frameInput={picker.frameInput} exclude={picker.exclude} value={strLiterals[key]} onChange={(v) => setStr(key, v)} placeholder={placeholder} />
              ) : (
                <InlineTextField value={strLiterals[key]} onChange={(v) => setStr(key, v)} placeholder={placeholder} listId={suggest && key in suggest ? suggestId : undefined} />
              )
            ) : field === "csv" ? (
              picker ? (
                <ColumnListField nodeId={node.id} frameInput={picker.frameInput} exclude={picker.exclude} value={strLiterals[key]} onChange={(v) => setStr(key, v)} placeholder={placeholder} />
              ) : (
                <InlineCsvField value={strLiterals[key]} onChange={(v) => setStr(key, v)} listId={suggest && key in suggest ? suggestId : undefined} placeholder={empty ? (placeholder ?? "") : undefined} />
              )
            ) : null}
            {trailing?.[key]}
          </MeasuredSocketRow>
        );
      })}
      {suggestId && (
        <datalist id={suggestId}>
          {suggestOptions.map((o) => <option key={o} value={o} />)}
        </datalist>
      )}
    </>
  );
}
