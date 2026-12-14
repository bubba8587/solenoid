// [[B19]] spreadsheetHabits
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useDraftCommit } from "./inlineInput";
import { connectionVersionStore } from "../graphSignals";
import { compositePassStore } from "../compositeEditorStore";
import { getOwningEditor } from "../activeGraph";
import { makeFrameShapeResolver } from "../frameShapeResolver";
import type { ShapeColumn } from "../frameShape";
import { stopDragStart } from "../coarse";
import { listLiteralItems } from "../listLiterals";
import { csvField } from "../csvSafety";
import { cableValueStore } from "../cableValueStore";
import { isFrameValue } from "../frame";
import { collectPreview } from "../frameBackend";

/** Column pickers: tree/specs/values/type-propagation-on-in-place-socket-retype.md; writes the same string literal the plain field does, and renders only for an unwired socket. */
export function ColumnPickerField({ nodeId, frameInput, exclude, value, onChange, placeholder }: {
  nodeId: string;
  frameInput: string;
  exclude?: string;
  value?: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const columns = useFeedColumns(nodeId, frameInput, exclude);
  const field = useDraftCommit(value ?? "", (v) => v, (t) => t, onChange);
  const listId = `colpick-${nodeId}-${frameInput}`;
  return (
    <span className="solenoid-node__quoted solenoid-node__quoted--inline">
      <span className="solenoid-node__quote" aria-hidden="true">"</span>
      <span className="solenoid-node__quoted-field">
        <input
          type="text"
          className="solenoid-node__quoted-input"
          value={field.draft}
          placeholder={placeholder}
          list={columns.length ? listId : undefined}
          onChange={(e) => field.setDraft(e.target.value)}
          onBlur={field.onBlur}
          onKeyDown={field.onKeyDown}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
          spellCheck={false}
        />
        {columns.length > 0 && (
          <datalist id={listId}>
            {columns.map((c) => <option key={c} value={c} />)}
          </datalist>
        )}
      </span>
      <span className="solenoid-node__quote" aria-hidden="true">"</span>
    </span>
  );
}

const NO_SUB = () => () => {};
const ZERO = () => 0;

/** The columns (name and type) of the Frame wired into `frameInput`: its static shape, else the columns of the table
 *  the last pass sent down the cable, so a card whose shape can't be told ahead still lists them; empty when unwired
 *  or neither is known. */
export function useFeedShape(nodeId: string, frameInput: string): ShapeColumn[] {
  // Resolve once per wiring change or graph pass (an upstream rename reaches the shape only through a pass), so typing never re-walks.
  const connVersion = useSyncExternalStore(connectionVersionStore.subscribe, connectionVersionStore.get);
  const passVersion = useSyncExternalStore(compositePassStore.subscribe, compositePassStore.version);
  const { feed, shape } = useMemo(() => {
    const editor = getOwningEditor(nodeId);
    const f = editor?.getConnections().find((c) => c.target === nodeId && c.targetInput === frameInput);
    if (!editor || !f) return { feed: undefined, shape: NONE };
    return { feed: f, shape: makeFrameShapeResolver(editor).outShape(f.source, f.sourceOutput)?.columns ?? NONE };
  }, [nodeId, frameInput, connVersion, passVersion]);
  const landedVersion = useSyncExternalStore(
    shape.length ? NO_SUB : cableValueStore.subscribe,
    shape.length ? ZERO : cableValueStore.version,
  );
  const landed = useMemo(
    () => (shape.length || !feed ? undefined : cableValueStore.get(feed.source, feed.sourceOutput as string)),
    [shape.length, feed, landedVersion],
  );
  const [seen, setSeen] = useState<{ from: unknown; columns: ShapeColumn[] }>({ from: undefined, columns: [] });
  useEffect(() => {
    if (landed === undefined) return;
    let live = true;
    // One row is enough to read a lazy table's columns.
    void collectPreview(landed, 1).then((f) => {
      if (live) setSeen({ from: landed, columns: isFrameValue(f) ? f.columns.map((c) => ({ name: c.name, type: c.type, unit: c.unit, format: c.format })) : [] });
    }, () => { if (live) setSeen({ from: landed, columns: [] }); });
    return () => { live = false; };
  }, [landed]);
  if (shape.length) return shape;
  return seen.from === landed ? seen.columns : NONE;
}
const NONE: ShapeColumn[] = [];

/** The static column names of the Frame wired into `frameInput`; empty when unwired or unknown. */
export function useFeedColumns(nodeId: string, frameInput: string, exclude?: string): string[] {
  const shape = useFeedShape(nodeId, frameInput);
  return useMemo(() => {
    const names = shape.map((c) => c.name);
    if (!exclude) return names;
    const drop = exclude.trim().toLowerCase();
    return names.filter((c) => c.trim().toLowerCase() !== drop);
  }, [shape, exclude]);
}

/** A list of column names: the plain list field, suggesting the feed's columns not yet listed after what is typed. */
export function ColumnListField({ nodeId, frameInput, exclude, value, onChange, placeholder }: {
  nodeId: string;
  frameInput: string;
  exclude?: string;
  value?: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const columns = useFeedColumns(nodeId, frameInput, exclude);
  const field = useDraftCommit(value ?? "", (v) => v, (t) => t, onChange);
  const listId = `collist-${nodeId}-${frameInput}`;
  const cut = field.draft.lastIndexOf(",");
  const head = cut < 0 ? "" : `${field.draft.slice(0, cut + 1)} `;
  const listed = new Set(listLiteralItems(head));
  const offers = columns.filter((c) => !listed.has(c));
  return (
    <>
      <input
        type="text"
        className="solenoid-node__inline-input solenoid-node__inline-input--list"
        value={field.draft}
        placeholder={placeholder}
        list={offers.length ? listId : undefined}
        onChange={(e) => field.setDraft(e.target.value)}
        onBlur={field.onBlur}
        onKeyDown={field.onKeyDown}
        onPointerDown={stopDragStart}
        onMouseDown={(e) => e.stopPropagation()}
        spellCheck={false}
      />
      {offers.length > 0 && (
        <datalist id={listId}>
          {offers.map((c) => <option key={c} value={head + csvField(c, false)} />)}
        </datalist>
      )}
    </>
  );
}

/** The rows of the Frame wired into `frameInput`, each as its text columns' cells (a row's name, as a Specific row rule
 *  saves it) and those cells joined `·` (what the picker lists), up to `limit` rows; empty until a pass lands one. */
export function useFeedRows(nodeId: string, frameInput: string, limit: number): { label: string; cells: Record<string, string> }[] {
  const connVersion = useSyncExternalStore(connectionVersionStore.subscribe, connectionVersionStore.get);
  const landedVersion = useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  const landed = useMemo(() => {
    const f = getOwningEditor(nodeId)?.getConnections().find((c) => c.target === nodeId && c.targetInput === frameInput);
    return f ? cableValueStore.get(f.source, f.sourceOutput as string) : undefined;
  }, [nodeId, frameInput, connVersion, landedVersion]);
  const [seen, setSeen] = useState<{ from: unknown; rows: { label: string; cells: Record<string, string> }[] }>({ from: undefined, rows: [] });
  useEffect(() => {
    if (landed === undefined) return;
    let live = true;
    void collectPreview(landed, limit).then((f) => {
      if (!live) return;
      if (!isFrameValue(f)) { setSeen({ from: landed, rows: [] }); return; }
      const text = f.columns.filter((c) => c.type === "string");
      const n = Math.max(0, ...f.columns.map((c) => c.values.length));
      const rows = Array.from({ length: n }, (_, r) => {
        const cells = Object.fromEntries(text.map((c) => [c.name, c.values[r] == null ? "" : String(c.values[r])]));
        return { label: Object.values(cells).join(" · "), cells };
      });
      setSeen({ from: landed, rows });
    }, () => { if (live) setSeen({ from: landed, rows: [] }); });
    return () => { live = false; };
  }, [landed, limit]);
  return seen.from === landed ? seen.rows : NO_ROWS;
}
const NO_ROWS: { label: string; cells: Record<string, string> }[] = [];
