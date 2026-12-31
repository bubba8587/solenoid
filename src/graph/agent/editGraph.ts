// [[B13]] aiInScope, [[mcp-server#Editing a graph]]
// An edit checked, merged with what the person changed meanwhile, placed and run. It writes nothing: the graph it
// answers is the caller's to save or to put on the canvas.
import type { SavedConnection, SavedGraph, SavedNode } from "../persistence";
import { validateGraph, formatIssues, hardIssues } from "../graphValidate";
import { parseNodeLine, readTextForm, writeTextForm } from "../textForm";
import { withImpliedRows } from "../textFormRows";
import { buildCard, fullCard, shortCard } from "../graphDefaults";
import { freeSpotRightOf, NEW_H, NEW_W, type Box } from "../freeSpot";
import { changedCards, mergeGraphs } from "../graphMerge";
import { CARD_PREVIEW_ROWS } from "../frameBackend";
import { coerceFrameCell, frameFromInputText, frameSourceToText, parseFrameSource, type FrameSourceColumn } from "../frame";
import { GROUP_HEADER, GROUP_PAD } from "../groupBox";
import { CUT } from "./cut";
import { plainValue, runGraph, type RunOptions } from "./runGraph";
import { unitNote } from "./runNotes";
import { cellText, editColumns, typedCell, type ColumnEdit } from "./editColumns";
// @ts-expect-error a plain .mjs file, untyped
import { expand } from "./expand.mjs";

export interface EditRequest {
  /** The saved graph as the model read it, and as the file holds it now. */
  base: string;
  now: string;
  cards?: string[];
  change?: Record<string, Record<string, unknown>>;
  remove?: string[];
  rows?: Record<string, RowEdit>;
  columns?: Record<string, ColumnEdit>;
  /** The group the added cards go in, by its name or its title. */
  group?: string;
  /** Tell tables with their first rows, not only their size. */
  detail?: boolean;
  /** In place of an edit: the save to go back to, `base` being what the edits being undone left. */
  back?: string;
  /** Run it with the edit and answer `cards` alone: a question put to the graph, nothing to save. */
  ask?: boolean;
  out?: string[];
  /** With `ask`: values typed into input cards first, as `solenoid run --set` types them. */
  set?: Record<string, string>;
  /** Card lines to run on the graph as edited, for their answers alone. */
  then?: string[];
}
/** Changes to a Frame Input's own table. A row is its number, counted from 1 as the table popup counts them, or what
 *  its cells hold, which every row holding it answers to. */
export interface RowEdit { add?: Record<string, unknown>[]; set?: { row?: number; where?: Record<string, unknown>; to: Record<string, unknown> }[]; remove?: (number | Record<string, unknown>)[] }
export interface EditResult { graph?: SavedGraph; refused?: string; told: string }

const MAX_TOLD = 6000;
const MAX_VALUE = 400;
const MAX_ANSWERS = 40;
/** Between a group's cards and those added to it. */
const IN_GROUP_GAP = 40;

/** The save as the text form spells it, so its cards' ids are their names, with every default filled in: the app
 *  writes them all, so a card saved without them would read as one the person changed. */
function canonical(json: string): SavedGraph {
  const g = readTextForm(writeTextForm(JSON.parse(json) as SavedGraph));
  return { ...g, nodes: g.nodes.map(fullCard) };
}

/** The longest setting shown whole: the first that brings a graph under `MAX_TEXT` characters is used throughout. */
const LONGEST = [3000, 600, 150];
const MAX_TEXT = 50_000;

/** What a long setting holds, in few words: a table as its card previews it, or a text's opening. */
function cutText(key: string, v: string): string {
  if (key !== "frameText") return `${CUT}${v.length} characters, starting ${v.slice(0, 80)}\u27e7`;
  const f = frameFromInputText(v);
  return `${CUT}a table of ${glance(plainValue(f))}. Columns: ${f.columns.map((c) => `${c.name} (${c.type})`).join(", ")}\u27e7`;
}

function cutLong(v: unknown, longest: number, key = ""): unknown {
  if (typeof v === "string") return v.length > longest ? cutText(key, v) : v;
  if (Array.isArray(v)) {
    if (v.length > 200 && JSON.stringify(v).length > longest) return `${CUT}a list of ${v.length}, starting ${JSON.stringify(v.slice(0, 5))}\u27e7`;
    return v.map((x) => cutLong(x, longest));
  }
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cutLong(x, longest, k)]));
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
  const inputs = Object.keys(((made) => made?.inputs ?? {})(buildCard(node)));
  const known = (key: string) => {
    if (inputs.length && !inputs.includes(key)) throw new Error(`${name} has no input "${key}". Its inputs: ${inputs.join(", ")}.`);
  };
  for (const [key, value] of Object.entries(fields)) {
    const map = /^(lit|str):(.+)$/.exec(key);
    if (key.endsWith("<-")) {
      const input = key.slice(0, -2);
      if (value === null || value === "") known(input);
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
      if (value === null && !(map[2] in next)) known(map[2]);
      if (value === null) delete next[map[2]]; else next[map[2]] = value;
      (node as unknown as Record<string, unknown>)[field] = next;
    } else if (value === null) {
      const settings = (fullCard({ ...node, init: {} }).init ?? {}) as Record<string, unknown>;
      if (!(key in settings) && !(key in (node.init ?? {}))) throw new Error(`${name} has no setting "${key}". It has ${Object.keys(settings).join(", ")}.`);
      delete (node.init as Record<string, unknown>)[key];
    }
    else node.init = { ...node.init, [key]: value };
  }
  g.nodes[i] = node;
}

/** Makes the change and says which rows it touched, as they read now. */
function editRows(g: SavedGraph, name: string, edit: RowEdit): string {
  const i = g.nodes.findIndex((n) => n.id === name);
  if (i === -1) throw new Error(`No card is named "${name}".`);
  const typed = (g.nodes[i].init as { frameText?: unknown } | undefined)?.frameText;
  if (typeof typed !== "string") throw new Error(`${name} holds no table of its own to edit. rows is for a Frame Input: edit the one its table comes from.`);
  const cols = parseFrameSource(typed).map((c) => ({ ...c, cells: [...c.cells] }));
  const own = cols.filter((c) => !c.expr);
  const count = Math.max(0, ...own.map((c) => c.cells.length));
  for (const c of own) while (c.cells.length < count) c.cells.push("");
  const put = (row: Record<string, unknown>, at: number) => {
    for (const [key, value] of Object.entries(row)) {
      const col = cols.find((c) => c.name === key);
      if (!col) throw new Error(`${name} has no column "${key}". Its columns: ${own.map((c) => c.name).join(", ")}.`);
      if (col.expr) throw new Error(`${name}'s "${key}" is computed by its own formula, so its cells can't be typed.`);
      col.cells[at] = typedCell(name, key, col.type, value);
    }
  };
  const at = (row: unknown) => {
    if (typeof row !== "number" || !Number.isInteger(row) || row < 1 || row > count) throw new Error(`${name} has rows 1 to ${count}, and ${JSON.stringify(row)} is none of them.`);
    return row - 1;
  };
  const column = (key: string) => {
    const col = cols.find((c) => c.name === key);
    if (!col || col.expr) throw new Error(`${name} has no typed column "${key}" to find a row by. Its columns: ${own.map((c) => c.name).join(", ")}.`);
    return col;
  };
  // Read as the column reads its cells, so a date matches however it is written.
  const holds = (col: FrameSourceColumn, cell: string, want: unknown) => {
    const a = coerceFrameCell(col.type, cell), b = coerceFrameCell(col.type, cellText(want));
    return typeof a === "string" && typeof b === "string" ? a.trim().toLowerCase() === b.trim().toLowerCase() : a === b;
  };
  const rowsOf = (which: unknown, row?: number): number[] => {
    if (!which || typeof which !== "object") return [at(which ?? row)];
    const keys = Object.entries(which);
    if (!keys.length) throw new Error(`Say what the rows of ${name} hold, such as {"${own[0]?.name ?? "Name"}": "…"}.`);
    const tests = keys.map(([key, want]) => [column(key), want] as const);
    const found = Array.from({ length: count }, (_, i) => i).filter((i) => tests.every(([col, want]) => holds(col, col.cells[i], want)));
    if (row !== undefined) {
      if (!found.includes(at(row))) throw new Error(`Row ${row} of ${name} doesn't hold ${keys.map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(" and ")}.`);
      return [at(row)];
    }
    if (!found.length) throw new Error(`No row of ${name} holds ${keys.map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(" and ")}.`);
    return found;
  };
  // Every row is found in the table as it was read, before any of them changes.
  const sets = (edit.set ?? []).map(({ row, where, to }) => ({ rows: rowsOf(where, row), to }));
  const removed = [...new Set((edit.remove ?? []).flatMap((which) => rowsOf(which)))].sort((a, b) => b - a);
  for (const { rows, to } of sets) for (const i of rows) put(to, i);
  const reads = (i: number) => own.map((c) => `${c.name} ${JSON.stringify(c.cells[i])}`).join(", ");
  const touched = [...new Set(sets.flatMap((x) => x.rows))].filter((i) => !removed.includes(i)).sort((a, b) => a - b);
  const told = touched.slice(0, 10).map((i) => `${name} row ${i + 1} now: ${reads(i)}`);
  if (touched.length > 10) told.push(`and ${touched.length - 10} more rows of ${name}`);
  if (removed.length) told.push(`${name}: ${removed.length} ${removed.length === 1 ? "row" : "rows"} removed, ${removed.length === 1 ? "" : "the first "}${reads(removed[removed.length - 1])}`);
  if (edit.add?.length) told.push(`${name}: ${edit.add.length} ${edit.add.length === 1 ? "row" : "rows"} added at the end`);
  for (const r of removed) for (const c of own) c.cells.splice(r, 1);
  for (const row of edit.add ?? []) {
    const end = count - removed.length + (edit.add ?? []).indexOf(row);
    for (const c of own) c.cells[end] = "";
    put(row, end);
  }
  g.nodes[i] = { ...g.nodes[i], init: { ...g.nodes[i].init, frameText: frameSourceToText(cols) } };
  return told.join("\n");
}

/** The group a name or a title means. */
function groupNamed(g: SavedGraph, said: string): SavedNode {
  const groups = g.nodes.filter((n) => n.type === "GroupNode"), want = said.trim().toLowerCase();
  const title = (n: SavedNode) => String(n.init?.label ?? "");
  const own = groups.filter((n) => n.id.toLowerCase() === want), hits = own.length ? own : groups.filter((n) => title(n).trim().toLowerCase() === want);
  if (hits.length === 1) return hits[0];
  const all = groups.map((n) => (title(n) ? `${n.id} (${title(n)})` : n.id)).join(", ");
  throw new Error(hits.length ? `${hits.length} groups are titled "${said}". Use the name: ${hits.map((n) => n.id).join(", ")}.` : `No group is called "${said}". ${all ? `The groups: ${all}.` : "This graph has none."}`);
}

function apply(base: SavedGraph, req: EditRequest): { graph: SavedGraph; added: string[]; touched: Set<string>; rows: Map<string, string> } {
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
  const rowsTold = new Map(Object.entries(req.rows ?? {}).map(([name, edit]) => [name, editRows(g, name, edit)]));
  for (const [name, edit] of Object.entries(req.columns ?? {})) rowsTold.set(name, [rowsTold.get(name), editColumns(g, name, edit)].filter(Boolean).join("\n"));
  const group = req.group === undefined ? null : groupNamed(g, req.group);
  if (group && !added.length) throw new Error(`group says where added cards go, and this edit adds none.`);
  const gone = new Set(req.remove ?? []);
  for (const name of gone) if (!g.nodes.some((n) => n.id === name)) throw new Error(`No card is named "${name}".`);
  const inDoubt = g.connections.find((c) => gone.has(c.source) && !gone.has(c.target) && !names.has(c.target) && !(`${c.targetInput}<-` in (req.change?.[c.target] ?? {})));
  if (inDoubt) throw new Error(`${inDoubt.target} takes ${inDoubt.source}.${inDoubt.sourceOutput}, which would go. Rewire ${inDoubt.target} in the same edit, or set its "${inDoubt.targetInput}<-" to null.`);
  g.nodes = g.nodes.filter((n) => !gone.has(n.id)).map((n) => {
    const members = n.init?.members;
    return gone.size && Array.isArray(members) && members.some((m) => gone.has(m as string)) ? { ...n, init: { ...n.init, members: members.filter((m) => !gone.has(m as string)) } } : n;
  });
  g.connections = g.connections.filter((c) => !gone.has(c.source) && !gone.has(c.target));
  const touched = new Set([...names, ...Object.keys(req.change ?? {}), ...Object.keys(req.rows ?? {}), ...Object.keys(req.columns ?? {})]);
  return { graph: withImpliedRows(g), added, touched, rows: rowsTold };
}

const box = (n: SavedNode): Box => {
  const init = n.init as { width?: number; height?: number } | undefined;
  return { x: n.x, y: n.y, w: n.size?.w ?? init?.width ?? NEW_W, h: n.size?.h ?? init?.height ?? NEW_H };
};
const around = (cards: SavedNode[]): Box => {
  const b = cards.map(box), x = Math.min(...b.map((c) => c.x)), y = Math.min(...b.map((c) => c.y));
  return { x, y, w: Math.max(...b.map((c) => c.x + c.w)) - x, h: Math.max(...b.map((c) => c.y + c.h)) - y };
};

/** Puts added cards on the canvas: those cabled to each other laid out as a written graph is (`expand`), as one block in
 *  the first free place right of the card that feeds it most (past that card's group), else left of what it feeds, else
 *  under everything. */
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
    const laid = (expand({ v: g.v, nodes: block.map((n) => ({ id: n.id, type: n.type })), connections: g.connections.filter((c) => ids.has(c.source) && ids.has(c.target)) }) as { nodes: { x: number; y: number }[] }).nodes;
    block.forEach((n, i) => { n.x = laid[i].x; n.y = laid[i].y; });
    const placed = g.nodes.filter((n) => !waiting.has(n.id));
    const outer = (n: SavedNode) => placed.find((p) => p.type === "GroupNode" && (p.init?.members as string[] | undefined)?.includes(n.id)) ?? n;
    const most = (ends: string[]) => {
      const count = new Map<string, number>();
      for (const id of ends) if (!waiting.has(id)) count.set(id, (count.get(id) ?? 0) + 1);
      return byId.get([...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "");
    };
    const from = most(g.connections.filter((c) => ids.has(c.target)).map((c) => c.source));
    const to = most(g.connections.filter((c) => ids.has(c.source)).map((c) => c.target));
    const size = around(block), all = placed.length ? around(placed) : null;
    // `freeSpotRightOf` leaves its own gap after the box it is given.
    const beside: Box | null = from ? { ...box(outer(from)), y: from.y }
      : to ? { x: outer(to).x - size.w - 160, y: to.y, w: 0, h: 0 }
      : all && { x: all.x - 80, y: all.y + all.h + 80, w: 0, h: 0 };
    const spot = beside ? freeSpotRightOf(beside, placed.map(box), size) : { x: 0, y: 0 };
    for (const n of block) { n.x = Math.round(n.x - size.x + spot.x); n.y = Math.round(n.y - size.y + spot.y); waiting.delete(n.id); }
  }
}

/** Puts added cards in a group as one block under its cards, or right of them where that stays clear, the box grown to
 *  hold them. Cards the box would cover move down by what it grew. */
export function placeInGroup(g: SavedGraph, added: string[], groupId: string): void {
  const group = g.nodes.find((n) => n.id === groupId)!, isNew = new Set(added);
  const block = g.nodes.filter((n) => isNew.has(n.id));
  const members = new Set((group.init?.members as string[] | undefined) ?? []);
  const inside = g.nodes.filter((n) => members.has(n.id)), was = box(group);
  const laid = (expand({ v: g.v, nodes: block.map((n) => ({ id: n.id, type: n.type })), connections: g.connections.filter((c) => isNew.has(c.source) && isNew.has(c.target)) }) as { nodes: { x: number; y: number }[] }).nodes;
  block.forEach((n, i) => { n.x = laid[i].x; n.y = laid[i].y; });
  const size = around(block), held = inside.length ? around(inside) : { x: was.x + GROUP_PAD, y: was.y + GROUP_HEADER + GROUP_PAD, w: 0, h: -IN_GROUP_GAP };
  const grown = (at: { x: number; y: number }): Box => ({ ...was, w: Math.max(was.w, at.x + size.w + GROUP_PAD - was.x), h: Math.max(was.h, at.y + size.h + GROUP_PAD - was.y) });
  const outside = g.nodes.filter((n) => n !== group && !members.has(n.id) && !isNew.has(n.id));
  const covers = (b: Box) => outside.some((n) => { const o = box(n); return o.x < b.x + b.w && b.x < o.x + o.w && o.y < b.y + b.h && b.y < o.y + o.h; });
  const covered = covers(was);
  const under = { x: held.x, y: held.y + held.h + IN_GROUP_GAP }, beside = { x: held.x + held.w + IN_GROUP_GAP, y: held.y };
  const spot = !covers(grown(under)) || covered || covers(grown(beside)) ? under : beside, now = grown(spot);
  if (spot === under && !covered && covers(now)) for (const n of outside) if (n.y >= was.y + was.h) n.y += now.h - was.h;
  for (const n of block) { n.x = Math.round(n.x - size.x + spot.x); n.y = Math.round(n.y - size.y + spot.y); }
  const i = g.nodes.indexOf(group);
  g.nodes[i] = { ...group, ...(group.size ? { size: { ...group.size, w: now.w, h: now.h } } : {}), init: { ...group.init, width: now.w, height: now.h, members: [...members, ...added] } };
}

/** What the person changed since `base`, in words and in the cards' own lines. */
function theirChanges(base: SavedGraph, now: SavedGraph): string {
  const has = new Set(now.nodes.map((n) => n.id));
  const removed = base.nodes.filter((n) => !has.has(n.id)).map((n) => n.id);
  const changed = changedCards(base, now);
  const lines = changed.length ? readableText(now).split("\n---\n")[0].split("\n").filter((l) => changed.includes(l.slice(0, l.indexOf(":")))).join("\n") : "";
  return [
    removed.length && `Since you read it, the person removed ${removed.join(", ")}. Don't put ${removed.length === 1 ? "it" : "them"} back unless they ask.`,
    changed.length && (lines.length > MAX_TOLD ? `Since you read it, the person changed ${changed.join(", ")}. Read the graph again to see how.` : `Since you read it, the person changed these cards, which now read:\n${lines}`),
  ].filter(Boolean).join("\n");
}

/** Every card's answers at a glance, for a run too long to send whole. */
const glances = (answers: Record<string, unknown>): string => Object.entries(answers).flatMap(([card, value]) =>
  Object.entries((value ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null).map(([out, v], _i, all) => `${all.length > 1 ? `${card}.${out}` : card}: ${glance(v)}`)).join("\n");

/** Every card's answer, a card to a line; at a glance where that is too long to read. */
export function answersText(answers: Record<string, unknown>): string {
  const whole = `{\n${Object.entries(answers).map(([card, v]) => `  ${JSON.stringify(card)}: ${JSON.stringify(v)}`).join(",\n")}\n}`;
  return whole.length <= MAX_TEXT ? whole : `Too long to send whole, so tables are given as their size and first rows. Ask for the part you need with cards.\n${glances(answers)}`;
}

/** A value small enough to read at a glance: a table or a long list as its size and the rows its card previews. */
function glance(v: unknown): string {
  if (Array.isArray(v) && v.length > CARD_PREVIEW_ROWS) {
    const rows = typeof v[0] === "object";
    const first = JSON.stringify(v.slice(0, CARD_PREVIEW_ROWS)).slice(0, MAX_VALUE);
    return `${v.length} ${rows ? "rows" : "values"}, starting ${first}`;
  }
  const s = JSON.stringify(v) ?? "nothing";
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
}

type Answers = Record<string, unknown>;
const isTable = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.length > 0 && v.every((r) => r !== null && typeof r === "object" && !Array.isArray(r));
const ERROR_CELL = /^#(?:[A-Z/0-9]+[!?]|N\/A)$/;

/** A changed table or list as how many rows it has and how many differ, with any new errors in its cells. */
function moves(was: unknown, v: unknown[]): string {
  const before = Array.isArray(was) ? was : [], word = isTable(v) ? "rows" : "values";
  const old = before.map((r) => JSON.stringify(r)), differ = v.filter((r, i) => JSON.stringify(r) !== old[i]).length;
  const errorsIn = (rows: unknown[]) => rows.flatMap((r) => (r !== null && typeof r === "object" ? Object.values(r) : [r])).filter((c) => typeof c === "string" && ERROR_CELL.test(c)) as string[];
  const errors = errorsIn(v), more = errors.length - errorsIn(before).length;
  return [
    before.length === v.length ? `${v.length} ${word}, ${differ} changed` : `${before.length} → ${v.length} ${word}`,
    more > 0 && `${more} more error ${more === 1 ? "cell" : "cells"} (${[...new Set(errors)].slice(0, 3).join(", ")})`,
  ].filter(Boolean).join(", ");
}
const errorOf = (v: unknown): string | undefined => (v && typeof v === "object" && "error" in v ? `${(v as { error: string }).error} ${(v as { message?: string }).message ?? ""}`.trim() : undefined);

/** The answers that moved between two runs, a card a line, errors first. */
function answersTold(before: Answers, after: Answers, g: SavedGraph, added: string[], told: string[], detail: boolean): string {
  // A Format Controller repeats what it is docked to, and a table's changed rows are told by themselves.
  const repeats = new Set([...told, ...g.nodes.filter((n) => n.type === "FormatControllerNode").map((n) => n.id)]);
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
      else if (!detail && card in before && Array.isArray(v) && (v.length > CARD_PREVIEW_ROWS || Array.isArray(was[out]) && (was[out] as unknown[]).length > CARD_PREVIEW_ROWS)) moved.push(`${name}: ${moves(was[out], v)}`);
      else if (v !== null || (was[out] ?? null) !== null) moved.push(card in before ? `${name}: ${glance(was[out] ?? null)} → ${glance(v)}` : `${name}: ${glance(v)}`);
    }
  }
  const cut = (list: string[]) => (list.length > MAX_ANSWERS ? [...list.slice(0, MAX_ANSWERS), `and ${list.length - MAX_ANSWERS} more`] : list).join("\n");
  return [
    errors.length && `New errors, the first one causing the rest:\n${cut(errors)}`,
    moved.length ? `Answers now:\n${cut(moved)}` : "No answer changed.",
  ].filter(Boolean).join("\n\n");
}

export async function editGraph(req: EditRequest, opts: RunOptions, runs: typeof runGraph = runGraph): Promise<EditResult> {
  const base = canonical(req.base);
  const now = req.now === req.base ? base : canonical(req.now);
  const theirs = now === base ? "" : theirChanges(base, now);
  const edit = req.back === undefined ? apply(base, req) : { graph: canonical(req.back), added: [], touched: new Set<string>(), rows: new Map<string, string>() };
  // A card's own mistake is told before a clash, against the graph the model read.
  const own = hardIssues(validateGraph(edit.graph)), wrong = new Set(hardIssues(validateGraph(base)).map((i) => i.message));
  const mistakes = own.filter((i) => !wrong.has(i.message));
  // What the graph held before is not the undo's to judge.
  if (mistakes.length && req.back === undefined) return { refused: formatIssues(mistakes), told: theirs };
  // Filled in only once checked: building a card drops a setting it doesn't have, and the misspelling with it.
  const made = { ...edit.graph, nodes: edit.graph.nodes.map((n) => (edit.touched.has(n.id) ? fullCard(n) : n)) };
  const { graph, clash } = now === base ? { graph: made, clash: [] } : mergeGraphs(base, now, made);
  if (req.ask) {
    const put = parseCards(req.cards ?? []);
    // Of a chain of cards the last is the answer; the ones before it are the way there.
    const steps = new Set(put.connections.map((c) => c.source));
    const names = put.nodes.map((n) => n.id).filter((id) => !steps.has(id));
    const points: string[] = [];
    const found = await runs(made as unknown as Parameters<typeof runGraph>[0], { ...opts, untrusted: true, byName: true, set: req.set, out: req.out?.length ? req.out : names, points: (l) => { points.push(l); } });
    return { told: [...points, answersText(plainValue(found) as Answers), unitNote(found)].filter(Boolean).join("\n\n") };
  }
  // Where both set one thing the person's stands and the rest of the edit goes in. A card the edit builds on that is
  // gone takes the edit's meaning with it, so then nothing does.
  const lost = clash.filter((id) => !graph.nodes.some((n) => n.id === id));
  if (lost.length && req.back === undefined) return { refused: `The person removed ${lost.join(", ")}, which your edit changes or builds on. Redo the edit without ${lost.length === 1 ? "it" : "them"}, or ask them.`, told: theirs };
  const leftOut = clash.length ? `Left out: your change to ${clash.join(", ")}, which the person had changed too. Theirs stands, and the rest of ${req.back === undefined ? "your edit" : "the undo"} is in. Say so.` : "";
  const hard = hardIssues(validateGraph(graph)).filter((i) => !wrong.has(i.message));
  if (hard.length && req.back === undefined) return { refused: `With what the person changed meanwhile, the edit no longer fits:\n${formatIssues(hard)}`, told: theirs };
  const into = req.group === undefined ? null : groupNamed(graph, req.group);
  if (into) placeInGroup(graph, edit.added, into.id); else placeAdded(graph, edit.added);
  const run = async (g: SavedGraph, points: string[]): Promise<Answers> => plainValue(await runs(g as unknown as Parameters<typeof runGraph>[0], { ...opts, untrusted: true, byName: true, points: (l) => { points.push(l); } })) as Answers;
  const had: string[] = [], points: string[] = [];
  let answers: string;
  try {
    const before = await run(now, had);
    answers = answersTold(before, await run(graph, points), graph, edit.added, [...Object.keys(req.rows ?? {}), ...Object.keys(req.columns ?? {})], !!req.detail);
    // What was so before the edit isn't news.
    answers = [...points.filter((l) => !had.includes(l)), answers].join("\n\n");
  } catch (e) { answers = `It couldn't be run: ${e instanceof Error ? e.message : String(e)}`; }
  let asked = "";
  if (req.then?.length) {
    const as = JSON.stringify(graph);
    const put = await editGraph({ base: as, now: as, cards: req.then, ask: true }, opts, runs).catch((e: unknown): EditResult => ({ refused: e instanceof Error ? e.message : String(e), told: "" }));
    asked = put.refused ? `The question couldn't be asked, though the edit is saved:\n${put.refused}` : `What you asked:\n${put.told}`;
  }
  return { graph, told: [leftOut, theirs, [...edit.rows].filter(([name]) => !clash.includes(name)).map(([, told]) => told).join("\n"), asked, answers].filter(Boolean).join("\n\n") };
}
