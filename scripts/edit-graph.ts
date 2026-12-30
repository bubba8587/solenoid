// [[B13]] aiInScope, [[mcp-server#Editing a saved graph]]. `solenoid edit <request.json>`: an edit checked, merged with what the person
// changed meanwhile, placed and run, in one process. It writes nothing: the result is printed for the server to save.
import { readFileSync } from "node:fs";
import type { SavedConnection, SavedGraph, SavedNode } from "../src/graph/persistence";
import { validateGraph, formatIssues, hardIssues } from "../src/graph/graphValidate";
import { parseNodeLine, readTextForm, writeTextForm } from "../src/graph/textForm";
import { withImpliedRows } from "../src/graph/textFormRows";
import { fullCard, shortCard } from "../src/graph/graphDefaults";
import { cableKey, mergeGraphs, sameCard } from "../src/graph/graphMerge";
import { plainValue, runGraph, type RunOptions } from "./run-graph";

export interface EditRequest {
  /** The saved graph as the model read it, and as the file holds it now. */
  base: string;
  now: string;
  cards?: string[];
  change?: Record<string, Record<string, unknown>>;
  remove?: string[];
  rows?: Record<string, RowEdit>;
  /** In place of an edit: the save to go back to, `base` being what the edits being undone left. */
  back?: string;
  /** Run it with the edit and answer `cards` alone: a question put to the graph, nothing to save. */
  ask?: boolean;
  out?: string[];
}
/** Changes to a Frame Input's own table. A row is its number, counted from 1 as the table popup counts them, or what
 *  its cells hold, which every row holding it answers to. */
export interface RowEdit { add?: Record<string, unknown>[]; set?: { row?: number; where?: Record<string, unknown>; to: Record<string, unknown> }[]; remove?: (number | Record<string, unknown>)[] }
export interface EditResult { graph?: SavedGraph; refused?: string; told: string }

const MAX_TOLD = 6000;
const MAX_VALUE = 400;
const MAX_ANSWERS = 40;

/** The save as the text form spells it, so its cards' ids are their names, with every default filled in: the app
 *  writes them all, so a card saved without them would read as one the person changed. */
function canonical(json: string): SavedGraph {
  const g = readTextForm(writeTextForm(JSON.parse(json) as SavedGraph));
  return { ...g, nodes: g.nodes.map(fullCard) };
}

/** Opens a value cut for reading. No setting holds it otherwise, so a card sent back with one is refused. */
export const CUT = "\u27e6left out: ";
/** The longest setting shown whole: the first that brings a graph under `MAX_TEXT` characters is used throughout. */
const LONGEST = [3000, 600, 150];
const MAX_TEXT = 50_000;

/** What a long setting holds, in few words: a table's columns with their first values, or a text's opening. */
function cutText(v: string): string {
  try {
    const cols = JSON.parse(v) as { name?: string; type?: string; cells?: unknown[]; values?: unknown[] }[];
    const cells = (c: (typeof cols)[number]) => c.cells ?? c.values ?? [];
    if (Array.isArray(cols) && cols.length && cols.every((c) => typeof c?.name === "string")) {
      const some = cols.slice(0, 30).map((c) => `${c.name} (${c.type ?? "text"}) ${cells(c).slice(0, 3).map((x) => String(x).slice(0, 24)).join(", ")}…`);
      return `${CUT}a table of ${Math.max(...cols.map((c) => cells(c).length))} rows. ${some.join("; ")}${cols.length > 30 ? `; and ${cols.length - 30} more columns` : ""}\u27e7`;
    }
  } catch { /* not a table */ }
  return `${CUT}${v.length} characters, starting ${v.slice(0, 80)}\u27e7`;
}

function cutLong(v: unknown, longest: number): unknown {
  if (typeof v === "string") return v.length > longest ? cutText(v) : v;
  if (Array.isArray(v)) {
    if (v.length > 200 && JSON.stringify(v).length > longest) return `${CUT}a list of ${v.length}, starting ${JSON.stringify(v.slice(0, 5))}\u27e7`;
    return v.map((x) => cutLong(x, longest));
  }
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cutLong(x, longest)]));
  return v;
}

/** `shortText` with long settings cut until it is of a size to read. `only` gives the named cards, whole. */
export function readableText(g: SavedGraph, only?: string[]): string {
  if (only) {
    const names = new Set(only);
    const missing = only.filter((id) => !g.nodes.some((n) => (n.name ?? n.id) === id));
    if (missing.length) throw new Error(`No card is named ${missing.map((m) => `"${m}"`).join(" or ")}.`);
    return shortText(g).split("\n---\n")[0].split("\n").filter((l) => names.has(l.slice(0, l.indexOf(":")))).join("\n");
  }
  let text = "";
  for (const longest of LONGEST) {
    text = shortText({ ...g, nodes: g.nodes.map((n) => {
      const short = shortCard(n);
      const init = cutLong(short.init, longest) as SavedNode["init"], strings = cutLong(short.stringLiterals, longest) as SavedNode["stringLiterals"];
      return { ...short, init, ...(strings ? { stringLiterals: strings } : {}) };
    }) }, true);
    if (text.length <= MAX_TEXT) break;
  }
  return text;
}

/** The graph for a model to read: settings that repeat a card's defaults, measured sizes and the layout left out. */
export function shortText(g: SavedGraph, already = false): string {
  const { nodes, connections, v, comments, frameFormats, meta } = g;
  const text = writeTextForm({ v, nodes: nodes.map((n) => ({ ...(already ? n : shortCard(n)), size: undefined, sections: undefined, collapsed: undefined, flipped: undefined, foreign: undefined })), connections, comments, frameFormats, meta } as SavedGraph);
  const [cards, sidecar] = text.split("\n---\n");
  const { positions: _p, ...rest } = JSON.parse(sidecar) as Record<string, unknown>;
  return `${cards.replace(/ (lit|str):\{\}/g, "")}\n---\n${JSON.stringify(rest)}\n`;
}

function parseCards(lines: string[]): { nodes: SavedNode[]; connections: SavedConnection[] } {
  const nodes: SavedNode[] = [], connections: SavedConnection[] = [];
  for (const line of lines) {
    if (line.includes("\n")) throw new Error(`One card per entry: "${line.slice(0, 60)}…" holds a line break.`);
    if (line.includes(CUT)) throw new Error(`${line.slice(0, line.indexOf(":"))} was sent back with a setting that read_graph had cut, which would lose the rest of it. Use change for the settings that differ, or read that card alone first.`);
    const p = parseNodeLine(line);
    nodes.push({ id: p.name, name: p.name, type: p.type, x: 0, y: 0, init: p.init, ...(p.hasLiterals ? { literals: p.literals } : {}), ...(p.hasStringLiterals ? { stringLiterals: p.stringLiterals } : {}) });
    for (const c of p.conns) connections.push({ source: c.sourceName, sourceOutput: c.sourceOutput, target: p.name, targetInput: c.targetInput });
  }
  return { nodes, connections };
}

/** Settings set on a card in the text form's own spelling: `value`, `lit:b`, `str:column`, and `a<-` for a cable. */
function patchCard(g: SavedGraph, name: string, fields: Record<string, unknown>): void {
  const i = g.nodes.findIndex((n) => n.id === name);
  if (i === -1) throw new Error(`No card is named "${name}".`);
  if (JSON.stringify(fields).includes(CUT)) throw new Error(`${name} was given a setting that read_graph had cut, which would lose the rest of it.`);
  const node = structuredClone(g.nodes[i]);
  for (const [key, value] of Object.entries(fields)) {
    const map = /^(lit|str):(.+)$/.exec(key);
    if (key.endsWith("<-")) {
      const input = key.slice(0, -2);
      g.connections = g.connections.filter((c) => c.target !== name || c.targetInput !== input);
      const from = value === null || value === "" ? [] : Array.isArray(value) ? value : [value];
      for (const end of from) {
        const m = /^([A-Za-z_]\w*)\.(.+)$/.exec(String(end));
        if (!m) throw new Error(`${name}.${key} takes a card's output, such as "Total.result", or null to unplug it.`);
        g.connections.push({ source: m[1], sourceOutput: m[2], target: name, targetInput: input });
      }
    } else if (map) {
      const field = map[1] === "lit" ? "literals" : "stringLiterals";
      if (value !== null && typeof value !== (map[1] === "lit" ? "number" : "string")) throw new Error(`${name}.${key} takes ${map[1] === "lit" ? "a number" : "text"}.`);
      const next = { ...(node[field] as Record<string, unknown> | undefined) };
      if (value === null) delete next[map[2]]; else next[map[2]] = value;
      (node as unknown as Record<string, unknown>)[field] = next;
    } else if (value === null) delete (node.init as Record<string, unknown>)[key];
    else node.init = { ...node.init, [key]: value };
  }
  g.nodes[i] = node;
}

interface SavedColumn { name: string; type?: string; cells?: unknown[]; values?: unknown[]; expr?: string }

/** Makes the change and says which rows it touched, as they read now. */
function editRows(g: SavedGraph, name: string, edit: RowEdit): string {
  const i = g.nodes.findIndex((n) => n.id === name);
  if (i === -1) throw new Error(`No card is named "${name}".`);
  const typed = (g.nodes[i].init as { frameText?: unknown } | undefined)?.frameText;
  let cols: SavedColumn[] | null = null;
  try { cols = typeof typed === "string" ? JSON.parse(typed) as SavedColumn[] : null; } catch { /* told below */ }
  if (!Array.isArray(cols)) throw new Error(`${name} holds no table of its own to edit. rows is for a Frame Input: edit the one its table comes from.`);
  const own = cols.filter((c) => !c.expr);
  const cells = (c: SavedColumn) => (c.cells ??= c.values ? c.values.map((v) => (v === null ? "" : String(v))) : []);
  for (const c of own) { cells(c); delete c.values; }
  const count = Math.max(0, ...own.map((c) => cells(c).length));
  for (const c of own) while (cells(c).length < count) cells(c).push("");
  const put = (row: Record<string, unknown>, at: number) => {
    for (const [key, value] of Object.entries(row)) {
      const col = cols!.find((c) => c.name === key);
      if (!col) throw new Error(`${name} has no column "${key}". Its columns: ${own.map((c) => c.name).join(", ")}.`);
      if (col.expr) throw new Error(`${name}'s "${key}" is computed by its own formula, so its cells can't be typed.`);
      const text = value === null ? "" : typeof value === "boolean" ? String(value).toUpperCase() : String(value);
      if (col.type === "number" && text !== "" && !Number.isFinite(Number(text))) throw new Error(`${name}'s "${key}" holds numbers, and "${text}" isn't one.`);
      cells(col)[at] = text;
    }
  };
  const at = (row: unknown) => {
    if (typeof row !== "number" || !Number.isInteger(row) || row < 1 || row > count) throw new Error(`${name} has rows 1 to ${count}, and ${JSON.stringify(row)} is none of them.`);
    return row - 1;
  };
  const column = (key: string) => {
    const col = cols!.find((c) => c.name === key);
    if (!col || col.expr) throw new Error(`${name} has no typed column "${key}" to find a row by. Its columns: ${own.map((c) => c.name).join(", ")}.`);
    return col;
  };
  const holds = (cell: unknown, want: unknown) => {
    const a = String(cell ?? "").trim(), b = String(want ?? "").trim();
    return a.toLowerCase() === b.toLowerCase() || (a !== "" && b !== "" && Number(a) === Number(b));
  };
  const rowsOf = (which: unknown): number[] => {
    if (!which || typeof which !== "object") return [at(which)];
    const keys = Object.entries(which);
    if (!keys.length) throw new Error(`Say what the rows of ${name} hold, such as {"${own[0]?.name ?? "Name"}": "…"}.`);
    const tests = keys.map(([key, want]) => [cells(column(key)), want] as const);
    const found = Array.from({ length: count }, (_, i) => i).filter((i) => tests.every(([list, want]) => holds(list[i], want)));
    if (!found.length) throw new Error(`No row of ${name} holds ${keys.map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(" and ")}. Dates are matched as they are written in the table.`);
    return found;
  };
  // Every row is found in the table as it was read, before any of them changes.
  const sets = (edit.set ?? []).map(({ row, where, to }) => ({ rows: rowsOf(where ?? row), to }));
  const removed = [...new Set((edit.remove ?? []).flatMap(rowsOf))].sort((a, b) => b - a);
  for (const { rows, to } of sets) for (const i of rows) put(to, i);
  const reads = (i: number) => own.map((c) => `${c.name} ${JSON.stringify(cells(c)[i])}`).join(", ");
  const touched = [...new Set(sets.flatMap((x) => x.rows))].filter((i) => !removed.includes(i)).sort((a, b) => a - b);
  const told = touched.slice(0, 10).map((i) => `${name} row ${i + 1} now: ${reads(i)}`);
  if (touched.length > 10) told.push(`and ${touched.length - 10} more rows of ${name}`);
  if (removed.length) told.push(`${name}: ${removed.length} ${removed.length === 1 ? "row" : "rows"} removed, ${removed.length === 1 ? "" : "the first "}${reads(removed[removed.length - 1])}`);
  if (edit.add?.length) told.push(`${name}: ${edit.add.length} ${edit.add.length === 1 ? "row" : "rows"} added at the end`);
  for (const r of removed) for (const c of own) cells(c).splice(r, 1);
  for (const row of edit.add ?? []) {
    const end = count - removed.length + (edit.add ?? []).indexOf(row);
    for (const c of own) cells(c)[end] = "";
    put(row, end);
  }
  g.nodes[i] = { ...g.nodes[i], init: { ...g.nodes[i].init, frameText: JSON.stringify(cols) } };
  return told.join("\n");
}

function apply(base: SavedGraph, req: EditRequest): { graph: SavedGraph; added: string[]; touched: Set<string>; rows: string } {
  const g: SavedGraph = { ...base, nodes: [...base.nodes], connections: [...base.connections] };
  const put = parseCards(req.cards ?? []);
  const added: string[] = [];
  for (const card of put.nodes) {
    const i = g.nodes.findIndex((n) => n.id === card.id);
    if (i === -1) { g.nodes.push(card); added.push(card.id); continue; }
    const was = g.nodes[i];
    const sizes = Object.fromEntries(["width", "height"].filter((k) => was.init && k in was.init).map((k) => [k, was.init![k]]));
    g.nodes[i] = { ...was, type: card.type, init: { ...sizes, ...card.init }, literals: card.literals, stringLiterals: card.stringLiterals };
  }
  const names = new Set(put.nodes.map((n) => n.id));
  g.connections = [...g.connections.filter((c) => !names.has(c.target)), ...put.connections];
  for (const [name, fields] of Object.entries(req.change ?? {})) patchCard(g, name, fields);
  const rowsTold = Object.entries(req.rows ?? {}).map(([name, edit]) => editRows(g, name, edit)).join("\n");
  const gone = new Set(req.remove ?? []);
  for (const name of gone) if (!g.nodes.some((n) => n.id === name)) throw new Error(`No card is named "${name}".`);
  const inDoubt = g.connections.find((c) => gone.has(c.source) && !gone.has(c.target) && !names.has(c.target) && !(`${c.targetInput}<-` in (req.change?.[c.target] ?? {})));
  if (inDoubt) throw new Error(`${inDoubt.target} takes ${inDoubt.source}.${inDoubt.sourceOutput}, which would go. Rewire ${inDoubt.target} in the same edit, or set its "${inDoubt.targetInput}<-" to null.`);
  g.nodes = g.nodes.filter((n) => !gone.has(n.id)).map((n) => {
    const members = n.init?.members;
    return gone.size && Array.isArray(members) && members.some((m) => gone.has(m as string)) ? { ...n, init: { ...n.init, members: members.filter((m) => !gone.has(m as string)) } } : n;
  });
  g.connections = g.connections.filter((c) => !gone.has(c.source) && !gone.has(c.target));
  const touched = new Set([...names, ...Object.keys(req.change ?? {}), ...Object.keys(req.rows ?? {})]);
  return { graph: withImpliedRows(g), added, touched, rows: rowsTold };
}

interface Box { x: number; y: number; w: number; h: number }

const box = (n: SavedNode): Box => {
  const init = n.init as { width?: number; height?: number } | undefined;
  return { x: n.x, y: n.y, w: n.size?.w ?? init?.width ?? 240, h: n.size?.h ?? init?.height ?? 300 };
};
const GAP = 40;
const BESIDE = 80;

/** Lays cards out in columns by how far down the cables they are, from 0, 0. Returns the block's size. */
function layBlock(g: SavedGraph, block: SavedNode[]): { w: number; h: number } {
  const ids = new Set(block.map((n) => n.id));
  const inner = g.connections.filter((c) => ids.has(c.source) && ids.has(c.target));
  const column = new Map(block.map((n) => [n.id, 0]));
  // Bounded by the cards there are, since a loop would push its own members along forever.
  for (let pass = 1; pass < block.length; pass++) for (const c of inner) column.set(c.target, Math.min(block.length - 1, Math.max(column.get(c.target)!, column.get(c.source)! + 1)));
  // A card nothing here feeds sits just before the first one it feeds.
  for (const n of block) {
    const next = inner.filter((c) => c.source === n.id).map((c) => column.get(c.target)!);
    if (next.length && !inner.some((c) => c.target === n.id)) column.set(n.id, Math.max(0, Math.min(...next) - 1));
  }
  let x = 0, h = 0;
  for (const col of [...new Set(column.values())].sort((a, b) => a - b)) {
    const cards = block.filter((n) => column.get(n.id) === col);
    let y = 0;
    for (const n of cards) { n.x = x; n.y = y; y += box(n).h + GAP; }
    h = Math.max(h, y - GAP);
    x += Math.max(...cards.map((n) => box(n).w)) + BESIDE;
  }
  return { w: x - BESIDE, h };
}

/** The free place for a block nearest to where it would go, over the edges of what is there. */
function freePlace(at: { x: number; y: number }, size: { w: number; h: number }, taken: Box[], onRight: boolean): { x: number; y: number } {
  const clear = (x: number, y: number) => !taken.some((b) => x < b.x + b.w + GAP && b.x < x + size.w + GAP && y < b.y + b.h + GAP && b.y < y + size.h + GAP);
  const xs = [at.x, ...taken.flatMap((b) => [b.x + b.w + BESIDE, b.x - size.w - BESIDE])];
  const ys = [at.y, ...taken.flatMap((b) => [b.y + b.h + GAP, b.y - size.h - GAP])];
  let best: { x: number; y: number } | null = null, least = Infinity;
  for (const x of xs) for (const y of ys) {
    // Cables run left to right, so a place on the wrong side of what feeds the block counts as further.
    const wrongSide = onRight ? Math.max(0, at.x - x) : Math.max(0, x - at.x);
    const far = Math.abs(x - at.x) + Math.abs(y - at.y) + 2 * wrongSide;
    if (far < least && clear(x, y)) { best = { x, y }; least = far; }
  }
  return best ?? { x: at.x, y: Math.max(at.y, ...taken.map((b) => b.y + b.h)) + BESIDE };
}

/** Puts added cards on the canvas: those cabled to each other as one block, beside the card already there that feeds
 *  it most (past that card's group), else beside what it feeds, else under everything, covering nothing. */
export function placeAdded(g: SavedGraph, added: string[]): void {
  const waiting = new Set(added.filter((id) => g.nodes.some((n) => n.id === id)));
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  while (waiting.size) {
    const ids = new Set([[...waiting][0]]);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of g.connections) for (const [a, b] of [[c.source, c.target], [c.target, c.source]]) if (ids.has(a) && waiting.has(b) && !ids.has(b)) { ids.add(b); grew = true; }
    }
    const block = [...ids].map((id) => byId.get(id)!);
    const size = layBlock(g, block);
    const placed = g.nodes.filter((n) => !waiting.has(n.id));
    const outer = (n: SavedNode) => placed.find((p) => p.type === "GroupNode" && (p.init?.members as string[] | undefined)?.includes(n.id)) ?? n;
    const most = (ends: string[]) => {
      const count = new Map<string, number>();
      for (const id of ends) if (!waiting.has(id)) count.set(id, (count.get(id) ?? 0) + 1);
      return byId.get([...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "");
    };
    const from = most(g.connections.filter((c) => ids.has(c.target)).map((c) => c.source));
    const to = most(g.connections.filter((c) => ids.has(c.source)).map((c) => c.target));
    const taken = placed.map(box);
    let at = { x: 0, y: 0 };
    if (from) { const o = box(outer(from)); at = { x: o.x + o.w + BESIDE, y: from.y }; }
    else if (to) at = { x: outer(to).x - size.w - BESIDE, y: to.y };
    else if (placed.length) at = { x: Math.min(...taken.map((b) => b.x)), y: Math.max(...taken.map((b) => b.y + b.h)) + BESIDE };
    const spot = freePlace(at, size, taken, !!from);
    for (const n of block) { n.x = Math.round(n.x + spot.x); n.y = Math.round(n.y + spot.y); waiting.delete(n.id); }
  }
}

/** What the person changed since `base`, in words and in the cards' own lines. */
function theirChanges(base: SavedGraph, now: SavedGraph): string {
  const was = new Map(base.nodes.map((n) => [n.id, n]));
  const has = new Set(now.nodes.map((n) => n.id));
  const removed = base.nodes.filter((n) => !has.has(n.id)).map((n) => n.id);
  const old = new Set(base.connections.map(cableKey)), current = new Set(now.connections.map(cableKey));
  const rewired = new Set([...now.connections.filter((c) => !old.has(cableKey(c))), ...base.connections.filter((c) => !current.has(cableKey(c)))].map((c) => c.target));
  const changed = now.nodes.filter((n) => { const b = was.get(n.id); return !b || !sameCard(b, n) || rewired.has(n.id); }).map((n) => n.id);
  const lines = changed.length ? readableText(now).split("\n---\n")[0].split("\n").filter((l) => changed.includes(l.slice(0, l.indexOf(":")))).join("\n") : "";
  return [
    removed.length && `Since you read it, the person removed ${removed.join(", ")}. Don't put ${removed.length === 1 ? "it" : "them"} back unless they ask.`,
    changed.length && (lines.length > MAX_TOLD ? `Since you read it, the person changed ${changed.join(", ")}. Read the graph again to see how.` : `Since you read it, the person changed these cards, which now read:\n${lines}`),
  ].filter(Boolean).join("\n");
}

/** Every card's answers at a glance, for a run too long to send whole. */
export const glances = (answers: Record<string, unknown>): string => Object.entries(answers).flatMap(([card, value]) =>
  Object.entries((value ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null).map(([out, v], _i, all) => `${all.length > 1 ? `${card}.${out}` : card}: ${glance(v)}`)).join("\n");

/** A value small enough to read at a glance: a table or a long list as its size and its first rows. */
function glance(v: unknown): string {
  if (Array.isArray(v) && v.length > 3) {
    const rows = typeof v[0] === "object";
    const first = JSON.stringify(v.slice(0, rows ? 2 : 5)).slice(0, MAX_VALUE);
    return `${v.length} ${rows ? "rows" : "values"}, starting ${first}`;
  }
  const s = JSON.stringify(v) ?? "nothing";
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
}

type Answers = Record<string, unknown>;
const errorOf = (v: unknown): string | undefined => (v && typeof v === "object" && "error" in v ? `${(v as { error: string }).error} ${(v as { message?: string }).message ?? ""}`.trim() : undefined);

/** The answers that moved between two runs, a card a line, errors first. */
function answersTold(before: Answers, after: Answers, g: SavedGraph, added: string[]): string {
  // A Format Controller repeats what it is docked to.
  const repeats = new Set(g.nodes.filter((n) => n.type === "FormatControllerNode").map((n) => n.id));
  // A note's text carries an id made anew each run.
  const text = (v: unknown) => JSON.stringify(v, (k, x: unknown) => (k === "sourceId" ? undefined : x));
  const errors: string[] = [], moved: string[] = [];
  const isDrawn = (v: unknown) => !!v && typeof v === "object" && Object.keys(v).some((k) => k.startsWith("__"));
  for (const [card, value] of Object.entries(after)) {
    if (repeats.has(card)) continue;
    const was = (before[card] ?? {}) as Answers;
    for (const [out, v] of Object.entries((value ?? {}) as Answers)) {
      if (text(v) === text(was[out]) && !added.includes(card)) continue;
      const name = Object.keys(value as Answers).length > 1 ? `${card}.${out}` : card;
      const error = errorOf(v);
      if (error) { if (errorOf(was[out]) !== error) errors.push(`${name}: ${error}`); }
      else if (isDrawn(v)) moved.push(`${name}: redrawn`);
      else if (v !== null || (was[out] ?? null) !== null) moved.push(card in before ? `${name}: ${glance(was[out] ?? null)} → ${glance(v)}` : `${name}: ${glance(v)}`);
    }
  }
  const cut = (list: string[]) => (list.length > MAX_ANSWERS ? [...list.slice(0, MAX_ANSWERS), `and ${list.length - MAX_ANSWERS} more`] : list).join("\n");
  return [
    errors.length && `New errors, the first one causing the rest:\n${cut(errors)}`,
    moved.length ? `Answers now:\n${cut(moved)}` : "No answer changed.",
  ].filter(Boolean).join("\n\n");
}

export async function editGraph(req: EditRequest, opts: RunOptions): Promise<EditResult> {
  const base = canonical(req.base);
  const now = req.now === req.base ? base : canonical(req.now);
  const theirs = now === base ? "" : theirChanges(base, now);
  const edit = req.back === undefined ? apply(base, req) : { graph: canonical(req.back), added: [], touched: new Set<string>(), rows: "" };
  // A card's own mistake is told before a clash, against the graph the model read.
  const own = hardIssues(validateGraph(edit.graph)), wrong = new Set(hardIssues(validateGraph(base)).map((i) => i.message));
  const mistakes = own.filter((i) => !wrong.has(i.message));
  if (mistakes.length) return { refused: formatIssues(mistakes), told: theirs };
  // Filled in only once checked: building a card drops a setting it doesn't have, and the misspelling with it.
  const made = { ...edit.graph, nodes: edit.graph.nodes.map((n) => (edit.touched.has(n.id) ? fullCard(n) : n)) };
  const { graph, clash } = now === base ? { graph: made, clash: [] } : mergeGraphs(base, now, made);
  if (req.ask) {
    const names = parseCards(req.cards ?? []).nodes.map((n) => n.id);
    const found = plainValue(await runGraph(made as unknown as Parameters<typeof runGraph>[0], { ...opts, untrusted: true, byName: true, out: req.out?.length ? req.out : names })) as Answers;
    const whole = `{\n${Object.entries(found).map(([card, v]) => `  ${JSON.stringify(card)}: ${JSON.stringify(v)}`).join(",\n")}\n}`;
    return { told: whole.length <= MAX_TEXT ? whole : `Too long to send whole, so tables are given as their size and first rows. Narrow the question for all of it.\n${glances(found)}` };
  }
  // Where both set one thing the person's stands and the rest of the edit goes in. A card the edit builds on that is
  // gone takes the edit's meaning with it, so then nothing does.
  const lost = clash.filter((id) => !graph.nodes.some((n) => n.id === id));
  if (lost.length && req.back === undefined) return { refused: `The person removed ${lost.join(", ")}, which your edit changes or builds on. Redo the edit without ${lost.length === 1 ? "it" : "them"}, or ask them.`, told: theirs };
  const leftOut = clash.length ? `Left out: your change to ${clash.join(", ")}, which the person had changed too. Theirs stands, and the rest of ${req.back === undefined ? "your edit" : "the undo"} is in. Say so.` : "";
  const hard = hardIssues(validateGraph(graph)).filter((i) => !wrong.has(i.message));
  if (hard.length) return { refused: `With what the person changed meanwhile, the edit no longer fits:\n${formatIssues(hard)}`, told: theirs };
  placeAdded(graph, edit.added);
  const run = async (g: SavedGraph): Promise<Answers> => plainValue(await runGraph(g as unknown as Parameters<typeof runGraph>[0], { ...opts, untrusted: true, byName: true })) as Answers;
  let answers: string;
  try {
    const before = await run(now);
    answers = answersTold(before, await run(graph), graph, edit.added);
  } catch (e) { answers = `It couldn't be run: ${e instanceof Error ? e.message : String(e)}`; }
  return { graph, told: [leftOut, theirs, edit.rows, answers].filter(Boolean).join("\n\n") };
}

export async function main(args: string[]): Promise<void> {
  const req = JSON.parse(readFileSync(args[0], "utf8")) as EditRequest;
  const after = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  console.log(JSON.stringify(await editGraph(req, { vault: after("--vault"), data: after("--data") })));
}
