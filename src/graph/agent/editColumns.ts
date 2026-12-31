// [[B13]] aiInScope, [[mcp-server#Editing a graph]]
import { isSolError } from "../errorValue";
import { parseFormula } from "../excelFormula";
import { coerceFrameCell, frameSourceToText, parseFrameSource, type FrameColType, type FrameSourceColumn } from "../frame";
import type { SavedGraph } from "../persistence";

type Cell = string | number | boolean | null;
interface NewColumn { type?: FrameColType; formula?: string | null; values?: Cell[] }
/** Changes to the columns of a Frame Input's own table, made in this order: rename, set, add, remove. */
export interface ColumnEdit { add?: (NewColumn & { name: string; after?: string })[]; set?: Record<string, NewColumn>; rename?: Record<string, string>; remove?: string[] }

const KIND: Record<FrameColType, string> = { number: "numbers", date: "dates", logical: "TRUE or FALSE", string: "text" };
export const cellText = (v: unknown): string => (v === null ? "" : typeof v === "boolean" ? String(v).toUpperCase() : String(v));

/** The cell as a table keeps it, or why the column can't hold it. */
export function typedCell(card: string, column: string, type: FrameColType, value: unknown): string {
  const text = cellText(value), read = coerceFrameCell(type, text);
  if (isSolError(read) || Number.isNaN(read)) throw new Error(`${card}'s "${column}" holds ${KIND[type]}, and "${text}" isn't one.`);
  return text;
}

const guess = (values: readonly Cell[]): FrameColType => {
  const filled = values.filter((v) => v !== null && v !== "");
  return !filled.length || filled.every((v) => typeof v === "number") ? "number" : filled.every((v) => typeof v === "boolean") ? "logical" : "string";
};

/** The cards that still say a column's old name, in a setting or a formula. */
function stillSaying(g: SavedGraph, name: string, own: string): string[] {
  const word = new RegExp(`(^|[^\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w])`);
  return g.nodes.filter((n) => n.id !== own && [...Object.values(n.stringLiterals ?? {}), n.init?.expr, JSON.stringify(n.init?.condConfig ?? ""), JSON.stringify(n.init?.limitList ?? "")]
    .some((v) => typeof v === "string" && word.test(v))).map((n) => n.id);
}

/** Makes the change and says what the table's columns are now. */
export function editColumns(g: SavedGraph, card: string, edit: ColumnEdit): string {
  const i = g.nodes.findIndex((n) => n.id === card);
  if (i === -1) throw new Error(`No card is named "${card}".`);
  const typed = (g.nodes[i].init as { frameText?: unknown } | undefined)?.frameText;
  if (typeof typed !== "string") throw new Error(`${card} holds no table of its own to edit. columns is for a Frame Input: use Edit Frame, Computed Column or Select Columns on another table.`);
  let cols = parseFrameSource(typed).map((c) => ({ ...c, cells: [...c.cells] }));
  const rows = () => Math.max(0, ...cols.filter((c) => !c.expr).map((c) => c.cells.length));
  const find = (name: string): FrameSourceColumn => {
    const col = cols.find((c) => c.name === name);
    if (!col) throw new Error(`${card} has no column "${name}". Its columns: ${cols.map((c) => c.name).join(", ")}.`);
    return col;
  };
  const fresh = (name: string) => {
    if (!name.trim()) throw new Error(`A column of ${card} needs a name.`);
    if (cols.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new Error(`${card} has a column "${name}" already.`);
  };
  const fill = (col: FrameSourceColumn, { type, formula, values }: NewColumn, count: number) => {
    if (formula && values) throw new Error(`${card}'s "${col.name}" takes a formula or values, not both.`);
    if (formula && !parseFormula(formula.replace(/^\s*=/, ""))) throw new Error(`${card}'s "${col.name}": the formula "${formula}" doesn't parse.`);
    if (type) col.type = type;
    if (formula) { col.expr = formula.replace(/^\s*=/, ""); col.cells = []; return; }
    if (formula === null || values) delete col.expr;
    if (values) {
      if (count && values.length !== count) throw new Error(`${card} has ${count} rows, and "${col.name}" was given ${values.length} values. Add rows with rows.`);
      col.cells = [...values].map((v) => cellText(v));
    }
    while (col.cells.length < count) col.cells.push("");
    col.cells = col.cells.map((c) => typedCell(card, col.name, col.type, c));
  };

  const told: string[] = [];
  for (const [was, now] of Object.entries(edit.rename ?? {})) {
    const col = find(was);
    if (was.toLowerCase() !== now.toLowerCase()) fresh(now); else if (!now.trim()) throw new Error(`A column of ${card} needs a name.`);
    col.name = now;
    const formulas = cols.filter((c) => c.expr && new RegExp(`(^|[^\\w])${was.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w])`).test(c.expr)).map((c) => `${card}'s own "${c.name}"`);
    const others = [...formulas, ...stillSaying(g, was, card)];
    if (others.length) told.push(`Still saying "${was}", now "${now}": ${others.join(", ")}. Change those that mean this column.`);
  }
  for (const [name, change] of Object.entries(edit.set ?? {})) {
    const col = find(name), others = cols.filter((c) => c !== col && !c.expr);
    fill(col, change, others.length ? Math.max(0, ...others.map((c) => c.cells.length)) : change.values?.length ?? col.cells.length);
  }
  for (const { name, after, ...what } of edit.add ?? []) {
    fresh(name);
    const at = after === undefined ? cols.length : cols.indexOf(find(after)) + 1;
    const col: FrameSourceColumn = { name, type: what.type ?? (what.values ? guess(what.values) : "number"), cells: [] };
    fill(col, what, rows());
    cols.splice(at, 0, col);
  }
  for (const name of edit.remove ?? []) {
    const out = find(name);
    cols = cols.filter((c) => c !== out);
    const others = stillSaying(g, name, card);
    if (others.length) told.push(`Still saying "${name}", which is gone: ${others.join(", ")}.`);
  }
  if (!cols.length) throw new Error(`That would leave ${card} with no columns.`);
  g.nodes[i] = { ...g.nodes[i], init: { ...g.nodes[i].init, frameText: frameSourceToText(cols) } };
  return [`${card}'s columns now: ${cols.map((c) => (c.expr ? `${c.name} = ${c.expr}` : `${c.name} (${KIND[c.type]})`)).join(", ")}`, ...told].join("\n");
}
