// [[B19]] spreadsheetHabits, [[table-popup#The Pivot view]]
import { isSolError } from "./errorValue";
import { frameRowCount, type FrameCell, type FrameColType, type FrameValue } from "./frame";
import type { AggOp } from "./frameOps";
import { frameSidecar } from "./frameSidecar";
import type { FormatAnnotation } from "./formatAnnotationStore";
import { defaultCellText } from "./cellText";

type PivotItemKind = "leaf" | "sub" | "grand";

/** One place on an axis: a leaf's whole tuple, a subtotal's prefix (`fill` long), or the grand total. */
interface PivotAxisItem {
  kind: PivotItemKind;
  tuple: FrameCell[];
  fill: number;
  /** A row leaf's source rows, in source order, kept only when the Pivot has Details ([[table-popup#The Pivot view]]). */
  sources?: number[];
  /** Past the first of the rows a leaf takes to list every value (`each`). */
  nth?: number;
}

/** A Details column: the source column's own values, which `sources` index. */
interface PivotDetailColumn { name: string; type: FrameColType; values: readonly FrameCell[]; format?: FormatAnnotation }

/** How PIVOTBY laid its Frame out: one row item per output row, one column item per value column after the row keys. */
export interface PivotLayout {
  rowFields: string[];
  rowTypes: FrameColType[];
  /** Each row field's display format, where its column carries one (a month field's `MMM YYYY`). */
  rowFormats?: (FormatAnnotation | null)[];
  colFields: string[];
  colTypes: FrameColType[];
  colFormats?: (FormatAnnotation | null)[];
  values: string[];
  /** Each value's function; `calc` for a calculated field, which a cell's LAMBDA answers. */
  funcs: (AggOp | "calc")[];
  rows: PivotAxisItem[];
  /** `text` marks a column of listed text, which reads from the left. */
  cols: (PivotAxisItem & { value: number; text?: boolean })[];
  details?: PivotDetailColumn[];
  /** The totals, which a PIVOTBY card keeps out of its Frame: each total row's cells across every view column, each
   *  total column's cells down every view row, by their place among `rows` and `cols` ([[table-popup#The Pivot view]]). */
  totals?: PivotTotalCells;
  /** Each wired calculated field's name by its id, on the pivot or dragged out of it, typed or wired alike. */
  calcNames?: Record<string, string>;
}

export interface PivotTotalCells {
  rows: { index: number; cells: FrameCell[] }[];
  cols: { index: number; name: string; type: FrameColType; unit?: unknown; values: FrameCell[] }[];
}

const layouts = frameSidecar<PivotLayout>((f, l) =>
  l.rows.length - (l.totals?.rows.length ?? 0) === frameRowCount(f)
  && l.rowFields.length + l.cols.length - (l.totals?.cols.length ?? 0) === f.columns.length);

export const setPivotLayout = layouts.set;
/** The layout a frame was pivoted with, or null once it no longer has that shape. */
export const pivotLayoutOf = layouts.of;

/** Where a place in the Pivot view reads (`r` among the layout's rows, `c` among its key and body columns): a total
 *  from the layout, any other cell from the Frame at its own place, which `out` reads. `styleCol` is the Frame column
 *  whose type and format a view column borrows: a total column borrows its value's first column. */
export interface PivotAddress {
  cell<T>(r: number, c: number, out: (row: number, col: number) => T): T | FrameCell;
  styleCol(c: number): number;
}

const addresses = new WeakMap<PivotLayout, PivotAddress>();

export function pivotAddress(layout: PivotLayout): PivotAddress {
  const known = addresses.get(layout);
  if (known) return known;
  const totalRows = new Map((layout.totals?.rows ?? []).map((t) => [t.index, t.cells]));
  const totalCols = new Map((layout.totals?.cols ?? []).map((t) => [t.index, t.values]));
  const before = (indices: Iterable<number>, at: number) => { let n = 0; for (const i of indices) if (i < at) n++; return n; };
  const outRow = (r: number) => r - before(totalRows.keys(), r);
  const outCol = (c: number) => c - before(totalCols.keys(), c);
  const keys = layout.rowFields.length;
  const addr: PivotAddress = {
    cell: (r, c, out) => {
      const row = totalRows.get(r);
      if (row) return row[c] ?? null;
      const col = totalCols.get(c);
      if (col) return col[r] ?? null;
      return out(outRow(r), outCol(c));
    },
    styleCol: (c) => {
      if (!totalCols.has(c)) return outCol(c);
      const v = layout.cols[c - keys]?.value ?? 0;
      const j = layout.cols.findIndex((it, k) => it.value === v && !totalCols.has(keys + k));
      return j < 0 ? outCol(c) : outCol(keys + j);
    },
  };
  addresses.set(layout, addr);
  return addr;
}

/** The pivot as its view lays it out, totals in their places: the card's Frame with each total row and column put back
 *  (`pivotAddress`). A Frame with no totals on its layout is itself. */
export function pivotViewFrame(f: FrameValue): FrameValue {
  const layout = pivotLayoutOf(f);
  if (!layout?.totals || (layout.totals.rows.length === 0 && layout.totals.cols.length === 0)) return f;
  const addr = pivotAddress(layout);
  const keys = layout.rowFields.length;
  const width = keys + layout.cols.length;
  const totalCols = new Map(layout.totals.cols.map((t) => [t.index, t]));
  const columns = Array.from({ length: width }, (_, c) => {
    const total = totalCols.get(c);
    const base = f.columns[addr.styleCol(c)];
    const values = layout.rows.map((_, r) => addr.cell<FrameCell>(r, c, (or, oc) => f.columns[oc]?.values[or] ?? null));
    return total ? { name: total.name, type: total.type, values } : { ...base, values };
  });
  return { __frame: true, columns };
}

/** A value's columns in the Frame: its leaf columns, past the row keys. */
export function valueColumns(layout: PivotLayout, v: number): number[] {
  const keys = layout.rowFields.length;
  const totals = new Set((layout.totals?.cols ?? []).map((t) => t.index));
  const out: number[] = [];
  let at = keys;
  layout.cols.forEach((it, j) => {
    if (totals.has(keys + j)) return;
    if (it.value === v) out.push(at);
    at++;
  });
  return out;
}

export type PivotForm = "compact" | "outline" | "tabular";
export type PivotEmpty = "blank" | "zero" | "dash";

export interface PivotViewOptions {
  form: PivotForm;
  repeatLabels: boolean;
  blankRows: boolean;
  bandedRows: boolean;
  bandedCols: boolean;
  fieldHeaders: boolean;
  emptyAs: PivotEmpty;
  collapsed: string[];
}

export const DEFAULT_PIVOT_VIEW: PivotViewOptions = {
  form: "compact", repeatLabels: false, blankRows: false, bandedRows: false, bandedCols: false,
  fieldHeaders: true, emptyAs: "blank", collapsed: [],
};

const FORMS: readonly PivotForm[] = ["compact", "outline", "tabular"];
const EMPTIES: readonly PivotEmpty[] = ["blank", "zero", "dash"];

/** A saved view read back whole: anything missing or unknown takes its default. */
export function readPivotView(raw: unknown): PivotViewOptions {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof PivotViewOptions) => (typeof r[k] === "boolean" ? (r[k]) : (DEFAULT_PIVOT_VIEW[k] as boolean));
  return {
    form: FORMS.includes(r.form as PivotForm) ? (r.form as PivotForm) : DEFAULT_PIVOT_VIEW.form,
    repeatLabels: bool("repeatLabels"),
    blankRows: bool("blankRows"),
    bandedRows: bool("bandedRows"),
    bandedCols: bool("bandedCols"),
    fieldHeaders: bool("fieldHeaders"),
    emptyAs: EMPTIES.includes(r.emptyAs as PivotEmpty) ? (r.emptyAs as PivotEmpty) : DEFAULT_PIVOT_VIEW.emptyAs,
    collapsed: Array.isArray(r.collapsed) ? r.collapsed.filter((k): k is string => typeof k === "string") : [],
  };
}

/** Only what differs from the defaults is saved; a view left at its defaults saves nothing. */
export function savedPivotView(v: PivotViewOptions): Partial<PivotViewOptions> | undefined {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_PIVOT_VIEW) as (keyof PivotViewOptions)[]) {
    if (k === "collapsed") { if (v.collapsed.length) out.collapsed = [...v.collapsed]; continue; }
    if (v[k] !== DEFAULT_PIVOT_VIEW[k]) out[k] = v[k];
  }
  return Object.keys(out).length ? (out) : undefined;
}

export const FUNC_CAPTION: Record<AggOp, string> = {
  sum: "Sum", avg: "Average", min: "Min", max: "Max", count: "Count", product: "Product",
  median: "Median", mode: "Mode", stdev: "StdDev", stdevp: "StdDevp", var: "Var", varp: "Varp",
  textjoin: "List", percentof: "Share", each: "All Values",
};

/** Excel's value field caption: "Sum of Revenue". */
export function valueCaption(layout: PivotLayout, v: number): string {
  const func = layout.funcs[v];
  // A calculated field is captioned by its own name: it is no function of one column. Nor are listed values.
  if (func === "calc" || func === "each") return layout.values[v];
  return `${FUNC_CAPTION[func] ?? "Sum"} of ${layout.values[v]}`;
}

/** The key a group is folded under: its prefix of the row tuple. */
export function groupKey(prefix: readonly FrameCell[]): string {
  return JSON.stringify(prefix.map((c) => (isSolError(c) ? { e: c.code } : c)));
}

/** A label, with the row field it names and that field's value there, for the view's menu. */
interface PivotLabel { text: string; total?: boolean; field?: number; key?: FrameCell }

export interface PivotBodyRow {
  kind: "header" | "leaf" | "sub" | "grand" | "blank" | "detail";
  /** The row-field depth of the row's own label: the compact form's indent. */
  level: number;
  /** One per label column: one in Compact, one per row field otherwise. */
  labels: (PivotLabel | null)[];
  /** The frame row whose values the row shows, or null for empty value cells. */
  src: number | null;
  /** Fold buttons, each beside the label in its `col`; a `detail` one opens the leaf's source rows. */
  folds?: { key: string; collapsed: boolean; col: number; detail?: true }[];
  /** A detail row: the layout row of the leaf whose source rows it lists. */
  detail?: number;
  /** Leaf-row parity, for banding. */
  band?: number;
  /** The label texts from the outermost field down to this row's own. */
  path: string[];
}

interface PivotHeadCell {
  text: string;
  colSpan: number;
  rowSpan: number;
  /** The body column the cell starts at, or -1 for the label corner. */
  col: number;
  role: "corner" | "field" | "item" | "total" | "value" | "caption";
  /** An item or subtotal cell's column field and its value there; a field cell's row field. */
  field?: number;
  key?: FrameCell;
}

interface PivotModel {
  labelCols: number;
  head: PivotHeadCell[][];
  body: PivotBodyRow[];
  /** Whether any row has a fold button, so labels leave room for one. */
  foldable: boolean;
}

type CellText = (field: number, cell: FrameCell) => string;

/**
 * The pivot table drawn from a layout and the view's options; values stay addressed by frame row and column.
 * `openDetails` holds the leaf groups (`groupKey` of the whole tuple) whose source rows show under them.
 */
export function buildPivotModel(layout: PivotLayout, opts: PivotViewOptions, rowText: CellText, colText: CellText, openDetails: ReadonlySet<string> = new Set()): PivotModel {
  const n = layout.rowFields.length;
  const compact = opts.form === "compact";
  const labelCols = n === 0 ? 0 : compact ? 1 : n;
  const collapsed = new Set(opts.collapsed);

  // Each subtotal row by its group, and whether it comes before the group's leaves.
  const subOf = new Map<string, { row: number; top: boolean }>();
  const seenLeaf = new Set<string>();
  layout.rows.forEach((it, i) => {
    if (it.kind === "leaf") for (let p = 1; p < n; p++) seenLeaf.add(groupKey(it.tuple.slice(0, p)));
    else if (it.kind === "sub") {
      const k = groupKey(it.tuple.slice(0, it.fill));
      subOf.set(k, { row: i, top: !seenLeaf.has(k) });
    }
  });
  const groupsFold = n >= 2 && subOf.size > 0;
  const details = labelCols > 0 && !!layout.details?.length;
  const foldable = groupsFold || details;
  const canFold = (k: string) => groupsFold && subOf.has(k);
  const isFolded = (k: string) => canFold(k) && collapsed.has(k);
  /** The shallowest folded group holding this prefix, as its level, or -1. */
  const foldedAbove = (t: readonly FrameCell[], upto: number): number => {
    for (let p = 0; p < upto; p++) if (isFolded(groupKey(t.slice(0, p + 1)))) return p;
    return -1;
  };

  const labelCells = (): (PivotLabel | null)[] => Array.from({ length: labelCols }, () => null);
  const put = (labels: (PivotLabel | null)[], level: number, label: PivotLabel) => { labels[compact ? 0 : level] = label; };
  const body: PivotBodyRow[] = [];
  const pathOf = (t: readonly FrameCell[], len: number) => Array.from({ length: len }, (_, l) => rowText(l, t[l] ?? null));
  let band = 0;
  let prevLeaf: FrameCell[] | null = null;
  // Blank Rows: a blank line wherever an outer group ends, compared over the prefix both rows carry.
  let lastOuter: readonly FrameCell[] | null = null;
  const blank = () => body.push({ kind: "blank", level: 0, labels: labelCells(), src: null, path: [] });
  const enterTop = (t: readonly FrameCell[]) => {
    if (!opts.blankRows || n < 2) return;
    const outer = t.slice(0, n - 1);
    const len = Math.min(outer.length, lastOuter?.length ?? 0);
    if (lastOuter && groupKey(outer.slice(0, len)) !== groupKey(lastOuter.slice(0, len))) blank();
    lastOuter = outer;
  };

  layout.rows.forEach((it, i) => {
    if (it.kind === "grand") {
      if (opts.blankRows && n >= 2 && lastOuter) blank();
      lastOuter = null;
      const labels = labelCells();
      if (labelCols) labels[0] = { text: "Grand Total", total: true };
      body.push({ kind: "grand", level: 0, labels, src: i, path: [] });
      return;
    }
    if (it.kind === "sub") {
      const p = it.fill;
      const k = groupKey(it.tuple.slice(0, p));
      if (foldedAbove(it.tuple, p) >= 0) return;
      const top = subOf.get(k)?.top;
      if (top && !compact && opts.form === "tabular") {
        enterTop(it.tuple);
      } else if (top) return; // Compact and Outline draw it on the group's own row.
      const labels = labelCells();
      if (opts.repeatLabels && !compact) for (let l = 0; l < p - 1; l++) labels[l] = { text: rowText(l, it.tuple[l] ?? null), field: l, key: it.tuple[l] ?? null };
      put(labels, p - 1, { text: `${rowText(p - 1, it.tuple[p - 1] ?? null)} Total`, total: true, field: p - 1, key: it.tuple[p - 1] ?? null });
      body.push({ kind: "sub", level: p - 1, labels, src: i, path: pathOf(it.tuple, p) });
      return;
    }
    // A leaf: open the groups it starts, then the leaf itself unless a fold hides it.
    const t = it.tuple;
    let d = 0;
    if (prevLeaf) while (d < n && groupKey([prevLeaf[d]]) === groupKey([t[d]])) d++;
    prevLeaf = t;
    if (d === n && n > 0) d = n - 1;
    enterTop(t);
    for (let level = d; level < n - 1; level++) {
      if (foldedAbove(t, level) >= 0) return;
      const k = groupKey(t.slice(0, level + 1));
      const folded = isFolded(k);
      const sub = subOf.get(k);
      if (compact || opts.form === "outline" || folded) {
        const labels = labelCells();
        if (!compact && (opts.repeatLabels || opts.form === "tabular")) {
          for (let l = 0; l < level; l++) labels[l] = { text: rowText(l, t[l] ?? null), field: l, key: t[l] ?? null };
        }
        put(labels, level, { text: rowText(level, t[level] ?? null), field: level, key: t[level] ?? null });
        body.push({
          kind: "header", level, labels,
          src: sub && (sub.top || folded) ? sub.row : null,
          ...(canFold(k) ? { folds: [{ key: k, collapsed: folded, col: compact ? 0 : level }] } : {}),
          band: band++,
          path: pathOf(t, level + 1),
        });
      }
      if (folded) return;
    }
    if (foldedAbove(t, n - 1) >= 0) return;
    const labels = labelCells();
    if (labelCols && !(it.nth && !opts.repeatLabels)) {
      if (compact) labels[0] = n ? { text: rowText(n - 1, t[n - 1] ?? null), field: n - 1, key: t[n - 1] ?? null } : { text: "" };
      else {
        for (let l = 0; l < n; l++) {
          const shown = l === n - 1 || opts.repeatLabels || (opts.form === "tabular" && l >= d && !isFolded(groupKey(t.slice(0, l + 1))));
          if (shown) labels[l] = { text: rowText(l, t[l] ?? null), field: l, key: t[l] ?? null };
        }
      }
    }
    // Tabular puts each group's fold on the group's first leaf row.
    const folds: NonNullable<PivotBodyRow["folds"]> = opts.form !== "tabular" ? [] : Array.from({ length: Math.max(0, n - 1 - d) }, (_, x) => d + x)
      .filter((l) => canFold(groupKey(t.slice(0, l + 1))))
      .map((l) => ({ key: groupKey(t.slice(0, l + 1)), collapsed: false, col: l }));
    const leafKey = groupKey(t);
    const open = details && !it.nth && openDetails.has(leafKey);
    if (details && !it.nth) folds.push({ key: leafKey, collapsed: !open, col: compact ? 0 : n - 1, detail: true });
    const path = pathOf(t, n);
    body.push({ kind: "leaf", level: Math.max(0, n - 1), labels, src: i, ...(folds.length ? { folds } : {}), band: band++, path });
    if (open) body.push({ kind: "detail", level: Math.max(0, n - 1), labels: labelCells(), src: null, detail: i, path });
  });

  return { labelCols, head: buildHead(layout, opts, labelCols, colText), body, foldable };
}

function buildHead(layout: PivotLayout, opts: PivotViewOptions, labelCols: number, colText: CellText): PivotHeadCell[][] {
  const L = layout.colFields.length;
  const V = layout.values.length;
  const cols = layout.cols;
  const caption = opts.fieldHeaders && L > 0;
  const valueRow = V > 1 || L === 0;
  const levelRows = L;
  const H = (caption ? 1 : 0) + levelRows + (valueRow ? 1 : 0);
  const head: PivotHeadCell[][] = Array.from({ length: H }, () => []);
  const firstLevelRow = caption ? 1 : 0;

  // The corner: the value caption above, the row field names on the last header row.
  if (labelCols > 0) {
    if (H > 1) head[0].push({ text: V === 1 && L > 0 ? valueCaption(layout, 0) : "", colSpan: labelCols, rowSpan: H - 1, col: -1, role: "corner" });
    const last = head[H - 1];
    if (opts.form === "compact") {
      last.push({ text: opts.fieldHeaders ? layout.rowFields.join(" / ") : "", colSpan: 1, rowSpan: 1, col: -1, role: "field" });
    } else {
      layout.rowFields.forEach((f, l) => last.push({ text: opts.fieldHeaders ? f : "", colSpan: 1, rowSpan: 1, col: -1, role: "field", field: l }));
    }
  }
  if (caption) head[0].push({ text: layout.colFields.join(" / "), colSpan: cols.length, rowSpan: 1, col: 0, role: "caption" });

  // Item rows: a run of columns sharing a path merges; a total spans down to the value row.
  for (let lvl = 0; lvl < levelRows; lvl++) {
    const row = head[firstLevelRow + lvl];
    let j = 0;
    while (j < cols.length) {
      const it = cols[j];
      const covered = (it.kind === "grand" && lvl > 0) || (it.kind === "sub" && lvl > it.fill);
      if (covered) { j++; continue; }
      const isTotal = it.kind === "grand" || (it.kind === "sub" && lvl === it.fill);
      const text = it.kind === "grand" ? "Grand Total"
        : isTotal ? `${colText(lvl - 1, it.tuple[lvl - 1] ?? null)} Total`
        : colText(lvl, it.tuple[lvl] ?? null);
      const path = isTotal ? `T${it.kind}${groupKey(it.tuple.slice(0, lvl))}` : `I${groupKey(it.tuple.slice(0, lvl + 1))}`;
      const pathAt = (k: number) => {
        const o = cols[k];
        const oTotal = o.kind === "grand" || (o.kind === "sub" && lvl === o.fill);
        const oCovered = (o.kind === "grand" && lvl > 0) || (o.kind === "sub" && lvl > o.fill);
        if (oCovered) return null;
        return oTotal ? `T${o.kind}${groupKey(o.tuple.slice(0, lvl))}` : `I${groupKey(o.tuple.slice(0, lvl + 1))}`;
      };
      let k = j + 1;
      while (k < cols.length && pathAt(k) === path) k++;
      const at = it.kind === "grand" ? {} : isTotal ? { field: lvl - 1, key: it.tuple[lvl - 1] ?? null } : { field: lvl, key: it.tuple[lvl] ?? null };
      row.push({ text, colSpan: k - j, rowSpan: isTotal ? levelRows - lvl : 1, col: j, role: isTotal ? "total" : "item", ...at });
      j = k;
    }
  }
  if (valueRow) {
    const row = head[H - 1];
    cols.forEach((it, j) => row.push({ text: valueCaption(layout, it.value), colSpan: 1, rowSpan: 1, col: j, role: "value" }));
  }
  return head;
}

/** The rows whose labels hold every word, with the group rows above them; the grand total always stays. */
export function filterPivotBody(body: readonly PivotBodyRow[], query: string): PivotBodyRow[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...body];
  const headerAt = new Map<string, number>();
  body.forEach((r, i) => { if (r.kind === "header") headerAt.set(JSON.stringify(r.path), i); });
  const keep = body.map((r) => r.kind === "grand" || (r.kind !== "blank" && words.every((w) => r.path.join(" ").toLowerCase().includes(w))));
  body.forEach((r, i) => {
    if (!keep[i] || r.kind === "grand") return;
    for (let l = 1; l < r.path.length; l++) {
      const h = headerAt.get(JSON.stringify(r.path.slice(0, l)));
      if (h !== undefined) keep[h] = true;
    }
  });
  return body.filter((_, i) => keep[i]);
}

/** The folded groups that still exist: a field change leaves keys behind that fold nothing. */
export function livePivotFolds(layout: PivotLayout, collapsed: readonly string[]): string[] {
  if (!collapsed.length) return [];
  const live = new Set(layout.rows.filter((it) => it.kind === "sub").map((it) => groupKey(it.tuple.slice(0, it.fill))));
  return collapsed.filter((k) => live.has(k));
}

/** A Details cell as the Grid shows it by default, in its source column's format pick. */
export function detailCellText(col: PivotDetailColumn, cell: FrameCell): string {
  return defaultCellText(col.type, cell, col.format);
}

/** The leaf groups still open after a field change: keys whose tuple no longer exists open nothing. */
export function liveDetailKeys(layout: PivotLayout, open: ReadonlySet<string>): Set<string> {
  if (!open.size || !layout.details?.length) return new Set();
  const live = new Set(layout.rows.filter((it) => it.kind === "leaf").map((it) => groupKey(it.tuple)));
  return new Set([...open].filter((k) => live.has(k)));
}

/** The empty-cell text the view's option asks for. */
export function emptyText(e: PivotEmpty): string {
  return e === "zero" ? "0" : e === "dash" ? "–" : "";
}

export type SubtotalMode = "none" | "bottom" | "top";
/** Excel's words: "rows" totals each row (a Grand Total column), "cols" each column (a Grand Total row). */
export type GrandMode = "off" | "both" | "rows" | "cols";

export interface PivotTotals { rowTotalDepth: number; colTotalDepth: number }

/** The ribbon's reading of PIVOTBY's two total depths. */
export function totalsModes(t: PivotTotals): { sub: SubtotalMode; grand: GrandMode } {
  const subDepth = Math.abs(t.rowTotalDepth) >= 2 ? t.rowTotalDepth : Math.abs(t.colTotalDepth) >= 2 ? t.colTotalDepth : 0;
  const sub: SubtotalMode = subDepth === 0 ? "none" : subDepth < 0 ? "top" : "bottom";
  const gRow = t.rowTotalDepth !== 0, gCol = t.colTotalDepth !== 0;
  return { sub, grand: gRow && gCol ? "both" : gCol ? "rows" : gRow ? "cols" : "off" };
}

/** Subtotals for every outer field of an axis with two or more, as Excel's do; PIVOTBY draws them only beside a grand total, so turning them on turns that on too. */
export function withSubtotals(t: PivotTotals, mode: SubtotalMode, rowFields: number, colFields: number): PivotTotals {
  const axis = (d: number, fields: number): number => {
    const sign = mode === "top" ? -1 : 1;
    if (mode === "none") return Math.sign(d) * Math.min(1, Math.abs(d));
    if (fields >= 2) return sign * fields;
    return d === 0 ? 0 : sign * Math.abs(d);
  };
  return { rowTotalDepth: axis(t.rowTotalDepth, rowFields), colTotalDepth: axis(t.colTotalDepth, colFields) };
}

/** Grand totals per axis; turning one off drops that axis's subtotals with it. */
export function withGrand(t: PivotTotals, mode: GrandMode): PivotTotals {
  const { sub } = totalsModes(t);
  const sign = sub === "top" ? -1 : 1;
  const axis = (d: number, on: boolean) => (!on ? 0 : d !== 0 ? d : sign);
  return {
    rowTotalDepth: axis(t.rowTotalDepth, mode === "both" || mode === "cols"),
    colTotalDepth: axis(t.colTotalDepth, mode === "both" || mode === "rows"),
  };
}
