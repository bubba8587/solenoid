// [[table-popup#The Pivot view]]
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  buildPivotModel, detailCellText, emptyText, filterPivotBody, groupKey, liveDetailKeys, totalsModes, valueCaption,
  type GrandMode, type PivotBodyRow, type PivotEmpty, type PivotForm, type PivotLayout, type PivotTotals, type PivotViewOptions, type SubtotalMode,
} from "../pivotLayout";
import { formatFrameCell, type FrameCell } from "../frame";
import type { FormatAnnotation, NumberMark } from "../formatAnnotationStore";
import type { BarScale } from "../dataBar";
import { NumberMarkCell } from "./DataBar";
import { ChevronDownIcon, ChevronRightIcon, MinusSquareIcon, PlusSquareIcon, SlidersIcon } from "./Icons";
import { PopupChoice, segmentsWidth, useFitsWidth } from "./PopupChoice";
import { useEscapeLayer } from "./escapeLayers";
import { IS_COARSE } from "../coarse";
import { APP_LOCALE } from "../locale";
import { ColumnFormatButton } from "./columnHeadControls";
import { PointerMenu } from "./TableEditMenu";
import { axisFields, PivotFieldDropdown, pivotMenuSections, type PivotMenuHost, type PivotMenuTarget, type PivotPanelField, type PivotValueFormat } from "./PivotViewMenu";
import "./PivotTableView.css";

const FORM_OPTIONS: { value: PivotForm; label: string }[] = [
  { value: "compact", label: "Compact" }, { value: "outline", label: "Outline" }, { value: "tabular", label: "Tabular" },
];
const SUB_OPTIONS: { value: SubtotalMode; label: string }[] = [
  { value: "none", label: "No Subtotals" }, { value: "bottom", label: "Subtotals Below" }, { value: "top", label: "Subtotals Above" },
];
const GRAND_OPTIONS: { value: GrandMode; label: string }[] = [
  { value: "off", label: "No Grand Totals" }, { value: "both", label: "Grand Totals" },
  { value: "rows", label: "Grand Total Column" }, { value: "cols", label: "Grand Total Row" },
];
const EMPTY_OPTIONS: { value: PivotEmpty; label: string }[] = [
  { value: "blank", label: "Empty: Blank" }, { value: "zero", label: "Empty: 0" }, { value: "dash", label: "Empty: –" },
];
type Banding = "none" | "rows" | "cols" | "both";
const BAND_OPTIONS: { value: Banding; label: string }[] = [
  { value: "none", label: "No Bands" }, { value: "rows", label: "Banded Rows" }, { value: "cols", label: "Banded Columns" }, { value: "both", label: "Banded Both" },
];

const MAX_ROWS = 1000;
/** A group's source rows draw at most this many under it ([[table-popup#The Pivot view]]). */
const MAX_DETAIL_ROWS = 100;

interface PivotTotalsControl {
  totals: PivotTotals;
  setSubtotals: (mode: SubtotalMode) => void;
  setGrand: (mode: GrandMode) => void;
}

/** The fields' text in their own type and format: a date key reads as a date, not its serial, a month as `Jan 2026`. */
const itemText = (types: readonly string[], formats: readonly (FormatAnnotation | null)[] = []) => (field: number, cell: FrameCell): string => {
  if (cell == null) return "(blank)";
  const f = formatFrameCell((types[field] ?? "string") as never, cell, formats[field] ?? undefined);
  return f == null ? "(blank)" : String(f);
};

export interface PivotRibbonProps {
  layout: PivotLayout;
  options: PivotViewOptions;
  onOptions: (next: PivotViewOptions) => void;
  /** The node's own totals, when the popup can reach the Pivot node. */
  totals?: PivotTotalsControl;
  /** The Number format pick for one value field. */
  valueFormat?: (v: number) => ReactNode;
  /** Whether any value field carries a format pick, marking the paintbrush. */
  formatPicked?: boolean;
  onFields?: () => void;
}

/** The layout controls: one line over the table on a wide popup, or stacked in the footer's sheet on a phone (`sheet`). */
export function PivotRibbon({ layout, options, onOptions, totals, valueFormat, formatPicked = false, onFields, sheet = false }: PivotRibbonProps & { sheet?: boolean }) {
  const { ref: barRef, fits } = useFitsWidth(".pivot-view__layout", segmentsWidth(FORM_OPTIONS.map((o) => o.label), IS_COARSE));
  const set = (patch: Partial<PivotViewOptions>) => onOptions({ ...options, ...patch });
  const keyCols = layout.rowFields.length;
  const compact = options.form === "compact";
  const modes = totals ? totalsModes(totals.totals) : null;
  const foldKeys = keyCols >= 2 ? [...new Set(layout.rows.filter((it) => it.kind === "sub").map((it) => groupKey(it.tuple.slice(0, it.fill))))] : [];
  const banding: Banding = options.bandedRows ? (options.bandedCols ? "both" : "rows") : options.bandedCols ? "cols" : "none";
  const select = <T extends string>(value: T, opts: { value: T; label: string }[], onChange: (v: T) => void, title: string) => (
    <PopupChoice value={value} options={opts} onChange={onChange} label={title} segmented={false} />
  );
  const check = (key: "repeatLabels" | "blankRows" | "fieldHeaders", label: string, title: string, disabled = false) => (
    <label className={`table-popup__check${disabled ? " table-popup__check--off" : ""}`} title={title}>
      <input type="checkbox" checked={options[key]} disabled={disabled} onChange={() => set({ [key]: !options[key] })} />
      {label}
    </label>
  );
  return (
    <div ref={barRef} className={sheet ? "pivot-sheet__body" : "pivot-view__bar"} role="toolbar" focusgroup="toolbar inline" aria-label="Pivot table layout">
      <PopupChoice
        className="pivot-view__layout"
        label="Report layout"
        value={options.form}
        options={FORM_OPTIONS}
        onChange={(form) => set({ form })}
        segmented={sheet || fits}
      />
      {modes && totals && select(modes.sub, SUB_OPTIONS, totals.setSubtotals, "Subtotals. They change the Pivot's output.")}
      {modes && totals && select(modes.grand, GRAND_OPTIONS, totals.setGrand, "Grand totals. They change the Pivot's output.")}
      {select(options.emptyAs, EMPTY_OPTIONS, (emptyAs) => set({ emptyAs }), "What an empty value cell shows")}
      {select(banding, BAND_OPTIONS, (b) => set({ bandedRows: b === "rows" || b === "both", bandedCols: b === "cols" || b === "both" }), "Shade every other row or column")}
      <div className="pivot-view__checks" role="group" aria-label="Layout options">
        {check("repeatLabels", "Repeat Labels", "Repeat each item's label on every row of its group", compact || keyCols < 2)}
        {check("blankRows", "Blank Rows", "Put a blank row after each group", keyCols < 2)}
        {check("fieldHeaders", "Headers", "Show the field names over the labels")}
      </div>
      <div className="pivot-view__tail">
        {foldKeys.length > 0 && (
          <div className="pivot-view__actions" role="group" aria-label="Groups">
            <button type="button" className="sol-pill-btn sol-pill-btn--icon" onClick={() => set({ collapsed: [] })} disabled={options.collapsed.length === 0} title="Expand all groups" aria-label="Expand all groups"><PlusSquareIcon size={14} /></button>
            <button type="button" className="sol-pill-btn sol-pill-btn--icon" onClick={() => set({ collapsed: foldKeys })} title="Collapse all groups" aria-label="Collapse all groups"><MinusSquareIcon size={14} /></button>
          </div>
        )}
        {valueFormat && (
          <ColumnFormatButton picked={formatPicked} title="Value format" buttonClassName="sol-pill-btn">
            {layout.values.map((_, v) => (
              <label key={v} className="pivot-view__format">
                <span className="pivot-view__format-name">{valueCaption(layout, v)}</span>
                {valueFormat(v)}
              </label>
            ))}
          </ColumnFormatButton>
        )}
        {onFields && <button type="button" className="sol-pill-btn pivot-view__fields" onClick={onFields}>Fields</button>}
      </div>
    </div>
  );
}

/** A phone's way to the ribbon: a footer button whose sheet opens above the footer. */
export function PivotSheetButton({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEscapeLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = (e.composedPath()[0] ?? e.target) as Element | null;
      // The paintbrush's panel portals to the body, and still belongs to the sheet.
      if (wrapRef.current?.contains(t) || t?.closest?.(".table-popup__fmtpanel")) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  return (
    <div className="pivot-sheet" ref={wrapRef}>
      <button
        type="button"
        className="sol-pill-btn sol-pill-btn--icon"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Pivot table layout"
        aria-label="Pivot table layout"
        onClick={() => setOpen((o) => !o)}
      ><SlidersIcon size={14} /></button>
      {open && <div className="pivot-sheet__panel" role="dialog" aria-label="Pivot table layout">{children}</div>}
    </div>
  );
}

/** A leaf group's source rows, in source order, as a small table of the Details columns. */
function PivotDetails({ layout, item, indent }: { layout: PivotLayout; item: number; indent: number }) {
  const cols = layout.details ?? [];
  const sources = layout.rows[item]?.sources ?? [];
  const shown = sources.length > MAX_DETAIL_ROWS ? sources.slice(0, MAX_DETAIL_ROWS) : sources;
  return (
    <div className="pivot-view__detailin" style={indent ? { paddingLeft: 6 + indent } : undefined}>
      <table className="pivot-view__subtable">
        <thead>
          <tr>{cols.map((c, k) => <th key={k} scope="col" className={c.type === "number" ? "pivot-view__subnum" : undefined}>{c.name}</th>)}</tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r}>
              {cols.map((c, k) => <td key={k} className={c.type === "number" ? "pivot-view__subnum" : undefined}>{detailCellText(c, c.values[r] ?? null)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length < sources.length && (
        <div className="pivot-view__subnote">First {MAX_DETAIL_ROWS} of {sources.length.toLocaleString(APP_LOCALE)} rows</div>
      )}
    </div>
  );
}

/** A joined list, which wraps between its names and never inside one (`S-012` breaks at its hyphen otherwise). */
function JoinedText({ text }: { text: string }) {
  return <span className="pivot-view__joined">{text.split(", ").map((name, i, all) => (
    <Fragment key={i}><span className="pivot-view__name">{name}{i < all.length - 1 ? "," : ""}</span>{" "}</Fragment>
  ))}</span>;
}

export function PivotTableView({ layout, options, onOptions, cellText, isErrorAt, query, ribbon, menuHost, copyText, valueFormat, cellMark }: {
  layout: PivotLayout;
  /** A value cell's mark (a Bar or a Tint of its value field), by frame row and column: leaf cells only, never a total. */
  cellMark?: (r: number, c: number) => { mark: NumberMark; scale: BarScale; value: unknown } | null;
  options: PivotViewOptions;
  onOptions: (next: PivotViewOptions) => void;
  /** A value cell's shown text, by frame row and frame column. */
  cellText: (r: number, c: number) => string;
  isErrorAt: (r: number, c: number) => boolean;
  query: string;
  ribbon: ReactNode;
  /** The Pivot card the right-click menu edits; with none (a note's pivot) right-click is the browser's own. */
  menuHost?: PivotMenuHost;
  copyText?: (text: string) => void;
  valueFormat?: PivotValueFormat;
}) {
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; target: PivotMenuTarget } | null>(null);
  const [drop, setDrop] = useState<{ at: { x: number; y: number }; fields: PivotPanelField[]; field: number } | null>(null);
  const openDrop = (e: React.MouseEvent<HTMLElement>, fields: PivotPanelField[], field: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    setDrop({ at: { x: r.left, y: r.bottom + 2 }, fields, field });
  };
  // The fields hiding values, each with its count: the view says what it is not showing.
  const cfgNow = menuHost?.config();
  const filtered = cfgNow ? Object.entries(cfgNow.exclude).filter(([, ks]) => ks.length > 0) : [];
  const axisFiltered = (axis: "rows" | "cols") => {
    const names = axis === "rows" ? layout.rowFields : layout.colFields;
    return filtered.some(([n]) => names.includes(n));
  };
  const onMenu = (target: PivotMenuTarget | null) => (menuHost && target ? (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ at: { x: e.clientX, y: e.clientY }, target });
  } : undefined);
  // Which groups show their source rows is the popup's own state, never saved.
  const [openDetails, setOpenDetails] = useState<ReadonlySet<string>>(() => new Set());
  const model = buildPivotModel(layout, options, itemText(layout.rowTypes, layout.rowFormats), itemText(layout.colTypes, layout.colFormats), liveDetailKeys(layout, openDetails));
  const set = (patch: Partial<PivotViewOptions>) => onOptions({ ...options, ...patch });
  const toggleDetail = (key: string) => setOpenDetails((cur) => {
    const next = new Set(cur);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const keyCols = layout.rowFields.length;
  const compact = options.form === "compact";
  const toggleFold = (key: string) => {
    const cur = new Set(options.collapsed);
    if (cur.has(key)) cur.delete(key); else cur.add(key);
    set({ collapsed: [...cur] });
  };
  const allRows = query.trim() ? filterPivotBody(model.body, query) : model.body;
  // Drawing stops at the Grid's cap; a grand total at the bottom stays in view under it.
  const capped = allRows.length > MAX_ROWS;
  const shownBody = capped
    ? [...allRows.slice(0, MAX_ROWS), ...(allRows[allRows.length - 1].kind === "grand" ? [allRows[allRows.length - 1]] : [])]
    : allRows;

  const labelCell = (row: PivotBodyRow, col: number) => {
    const label = row.labels[col];
    const fold = row.folds?.find((f) => f.col === col);
    const sources = fold?.detail && row.src !== null ? layout.rows[row.src].sources?.length ?? 0 : 0;
    const foldTitle = !fold ? "" : fold.detail
      ? `${fold.collapsed ? "Show" : "Hide"} the ${sources.toLocaleString(APP_LOCALE)} source ${sources === 1 ? "row" : "rows"}`
      : fold.collapsed ? "Expand this group" : "Collapse this group";
    const indent = compact ? row.level * 16 + (model.foldable && !fold && row.kind !== "grand" ? 18 : 0) : 0;
    return (
      <th
        key={`l${col}`}
        scope="row"
        className={`pivot-view__label${label?.total ? " pivot-view__label--total" : ""}${compact && col === 0 ? " pivot-view__label--sticky" : ""}`}
        style={indent ? { paddingLeft: 6 + indent } : undefined}
        onContextMenu={onMenu(label?.field !== undefined && label.key !== undefined
          ? { kind: "item", axis: "rows", field: label.field, key: label.key, text: label.total ? label.text.replace(/ Total$/, "") : label.text }
          : null)}
      >
        <span className="pivot-view__labelin">
          {fold && (
            <button
              type="button"
              className={`pivot-view__fold${fold.detail ? " pivot-view__fold--detail" : ""}`}
              onClick={() => (fold.detail ? toggleDetail(fold.key) : toggleFold(fold.key))}
              title={foldTitle}
              aria-label={foldTitle}
              aria-expanded={!fold.collapsed}
            >
              {fold.detail
                ? (fold.collapsed ? <ChevronRightIcon size={12} strokeWidth={2.2} /> : <ChevronDownIcon size={12} strokeWidth={2.2} />)
                : fold.collapsed ? <PlusSquareIcon size={12} /> : <MinusSquareIcon size={12} />}
            </button>
          )}
          {label?.text ?? ""}
        </span>
      </th>
    );
  };

  const headTarget = (h: (typeof model.head)[number][number]): PivotMenuTarget | null => {
    if ((h.role === "item" || h.role === "total") && h.field !== undefined && h.key !== undefined) {
      return { kind: "item", axis: "cols", field: h.field, key: h.key, text: h.role === "total" ? h.text.replace(/ Total$/, "") : h.text };
    }
    if (h.role === "field") return { kind: "field", axis: "rows", field: h.field ?? 0 };
    if (h.role === "caption" && layout.colFields.length) return { kind: "field", axis: "cols", field: 0 };
    if (h.role === "value") return { kind: "value", value: layout.cols[h.col]?.value ?? 0 };
    if (h.role === "corner" && layout.values.length === 1) return { kind: "value", value: 0 };
    return null;
  };
  const empty = emptyText(options.emptyAs);
  return (
    <div className="pivot-view sol-popup__view">
      {ribbon}
      {filtered.length > 0 && menuHost && (
        <div className="pivot-view__filters" role="group" aria-label="Filters">
          {filtered.map(([name, ks]) => {
            const placed = axisFields(layout, "rows").concat(axisFields(layout, "cols")).find((f) => f.name === name);
            const field: PivotPanelField = placed ?? { name, type: menuHost.typeOf(name) };
            return (
              <span key={name} className="pivot-view__filter">
                <button type="button" className="pivot-view__filter-name" aria-haspopup="dialog" onClick={(e) => openDrop(e, [field], 0)}>
                  {name} · {ks.length.toLocaleString(APP_LOCALE)} hidden
                </button>
                <button type="button" className="pivot-view__filter-x" aria-label={`Clear filter from ${name}`} title="Clear filter"
                  onClick={() => { const c = menuHost.config(); menuHost.apply({ ...c, exclude: { ...c.exclude, [name]: [] } }); }}>×</button>
              </span>
            );
          })}
        </div>
      )}
      <div className="pivot-view__scroll sol-popup__scroll">
        <table className={`pivot-view__table${options.bandedRows ? " pivot-view__table--band-rows" : ""}${options.bandedCols ? " pivot-view__table--band-cols" : ""}`}>
          <thead>
            {model.head.map((row, i) => (
              <tr key={i}>
                {row.map((h, k) => (
                  <th
                    key={k}
                    colSpan={h.colSpan}
                    rowSpan={h.rowSpan}
                    scope={h.role === "field" || h.role === "corner" ? undefined : "col"}
                    className={`pivot-view__head pivot-view__head--${h.role}${h.colSpan > 1 ? " pivot-view__head--span" : ""}${h.role === "corner" || h.role === "field" ? (compact ? " pivot-view__label--sticky" : "") : ""}${h.role !== "caption" && layout.cols[h.col]?.text ? " pivot-view__text" : ""}`}
                    onContextMenu={onMenu(headTarget(h))}
                  >
                    {menuHost && (h.role === "field" || h.role === "caption") && (h.role === "caption" ? layout.colFields.length : layout.rowFields.length) > 0
                      ? (
                        <span className="pivot-view__fieldhead">
                          {h.text}
                          <button type="button" className={`pivot-view__drop${axisFiltered(h.role === "caption" ? "cols" : "rows") ? " pivot-view__drop--on" : ""}`}
                            aria-label="Sort and filter" title="Sort and filter" aria-haspopup="dialog"
                            onClick={(e) => openDrop(e, axisFields(layout, h.role === "caption" ? "cols" : "rows"), h.field ?? 0)}>
                            <ChevronDownIcon size={11} strokeWidth={2.2} />
                          </button>
                        </span>
                      )
                      : h.text}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {shownBody.map((row, i) => (
              <tr
                key={i}
                className={`pivot-view__row pivot-view__row--${row.kind}${options.bandedRows && row.band !== undefined && row.band % 2 === 1 ? " pivot-view__row--band" : ""}`}
              >
                {row.kind === "blank" ? (
                  <td colSpan={model.labelCols + layout.cols.length} className="pivot-view__blank" />
                ) : row.kind === "detail" && row.detail !== undefined ? (
                  <>
                    {/* Outline and Tabular start the rows under the leaf's own label column. */}
                    {model.labelCols > 1 && <td colSpan={model.labelCols - 1} className="pivot-view__detail" />}
                    <td colSpan={(model.labelCols > 1 ? 1 : model.labelCols) + layout.cols.length} className="pivot-view__detail">
                      <PivotDetails layout={layout} item={row.detail} indent={compact ? (row.level + 1) * 16 + 18 : 0} />
                    </td>
                  </>
                ) : (
                  <>
                    {row.kind === "grand" && model.labelCols > 1
                      ? <th scope="row" colSpan={model.labelCols} className="pivot-view__label pivot-view__label--total">{row.labels[0]?.text}</th>
                      : Array.from({ length: model.labelCols }, (_, c) => labelCell(row, c))}
                    {layout.cols.map((col, j) => {
                      const c = keyCols + j;
                      const text = row.src === null ? "" : cellText(row.src, c);
                      const err = row.src !== null && isErrorAt(row.src, c);
                      return (
                        <td
                          key={j}
                          className={`pivot-view__value${col.kind !== "leaf" ? " pivot-view__value--total" : ""}${options.bandedCols && j % 2 === 1 ? " pivot-view__value--band" : ""}${col.text ? " pivot-view__text" : ""}`}
                          onContextMenu={onMenu({ kind: "value", value: col.value, text })}
                        >
                          {err ? <span className="sol-error-chip">{text}</span> : text === "" && row.src !== null ? empty : (() => {
                            const m = cellMark && row.src !== null && row.kind === "leaf" && col.kind === "leaf" ? cellMark(row.src, c) : null;
                            if (m) return <NumberMarkCell {...m}>{text}</NumberMarkCell>;
                            return layout.funcs[col.value] === "textjoin" ? <JoinedText text={text} /> : text;
                          })()}
                        </td>
                      );
                    })}
                  </>
                )}
              </tr>
            ))}
            {capped && (
              <tr className="pivot-view__row pivot-view__row--note">
                <td colSpan={model.labelCols + layout.cols.length} className="pivot-view__note">
                  First {MAX_ROWS.toLocaleString(APP_LOCALE)} of {allRows.length.toLocaleString(APP_LOCALE)} rows
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {drop && menuHost && (
        <PivotFieldDropdown key={`${drop.fields.map((f) => f.name).join("|")}#${drop.field}`} at={drop.at} fields={drop.fields} initialField={drop.field} host={menuHost} onClose={() => setDrop(null)} />
      )}
      {menu && menuHost && (
        <PointerMenu at={menu.at} label="Pivot table" onClose={() => setMenu(null)}
          sections={pivotMenuSections({ target: menu.target, layout, host: menuHost, options, onOptions, copyText: copyText ?? (() => {}), format: valueFormat })} />
      )}
    </div>
  );
}
