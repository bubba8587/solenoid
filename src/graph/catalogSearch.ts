// [[B16]] oneFormulaSurface
import { CATALOG_TO_EXCEL } from "./excelToCatalog";
import { FIRST_PICKS, tagsOf } from "./catalogTags";
import { LEGACY_ALIASES } from "./excelFunctions";
import { fuzzyScoreLower, fieldScoreLower, tokenWordScore, withinOneEdit } from "./fuzzy";
import { opsFor, opEntry, excelEntry } from "./nodeOps";
import { nodeTypeName } from "./nodeNamer";
import { SolenoidSocket, canConnect, type SocketDataType } from "./sockets";
import type { NodeCatalogEntry, CatalogEntry, CatalogCategory, CatalogPair } from "./AddNodeMenu";

export function isCategory(e: CatalogEntry): e is CatalogCategory {
  return e.type === "category";
}
export function isPair(e: CatalogEntry): e is CatalogPair {
  return e.type === "pair";
}

export type LeafWithContext = { leaf: NodeCatalogEntry; categoryPath: string[] };

export function flattenLeaves(entries: CatalogEntry[], ancestors: string[] = []): LeafWithContext[] {
  const out = flattenTree(entries, ancestors);
  // A name any card or op already wears gets no alias row, so the menu never shows "Group Lists: GROUPBY" beside GROUPBY.
  const worn = new Set(out.flatMap(({ leaf }) => [leaf.label, ...(leaf.hiddenOps ?? []).map((o) => o.label)]).map(bareName));
  for (const { leaf, categoryPath } of [...out]) {
    const decl = leaf.hiddenOps?.length ? opsFor(leaf.type) : undefined;
    // hiddenOps is set only for a declaration that lists ops, so `create` is present; the guard tells the type checker.
    if (decl?.create) for (const op of leaf.hiddenOps!) out.push({ leaf: opEntry(decl, leaf, op), categoryPath });
    // An op whose formula name differs from its label gets a row that shows that name and places the op
    // ("NORM.DIST → Distributions: Normal"); it wins over the card-level row for the same name.
    const ops = opsFor(leaf.type);
    if (ops?.create) {
      for (const entry of ops.ops) {
        const name = entry.fx?.toUpperCase();
        if (!name || worn.has(name)) continue;
        worn.add(name);
        out.push({ leaf: excelEntry(leaf, entry.fx!, { decl: ops, entry }), categoryPath });
      }
    }
    for (const name of CATALOG_TO_EXCEL.get(leaf.type) ?? []) {
      if (!worn.has(name.toUpperCase())) { worn.add(name.toUpperCase()); out.push({ leaf: excelEntry(leaf, name), categoryPath }); }
    }
  }
  return out;
}

function flattenTree(entries: CatalogEntry[], ancestors: string[] = []): LeafWithContext[] {
  const out: LeafWithContext[] = [];
  for (const e of entries) {
    if (isCategory(e)) out.push(...flattenTree(e.children, [...ancestors, e.label]));
    else if (isPair(e)) out.push(...e.children.map((leaf) => ({ leaf, categoryPath: ancestors })));
    else out.push({ leaf: e, categoryPath: ancestors });
  }
  return out;
}

function bareName(label: string): string {
  return label.replace(/\s*\([^)]*\)\s*$/, "").trim().toUpperCase();
}

const LEGACY_BY_TARGET = new Map<string, string[]>();
for (const [legacy, target] of Object.entries(LEGACY_ALIASES)) {
  LEGACY_BY_TARGET.set(target, [...(LEGACY_BY_TARGET.get(target) ?? []), legacy]);
}

function legacyNamesOf(names: string[]): string[] {
  return [...new Set(names.flatMap((n) => LEGACY_BY_TARGET.get(n) ?? []))];
}

function typeWords(type: string): string {
  return type.replace(/[-_]/g, " ");
}

const dashes = (s: string) => s.replace(/[\u2010-\u2015]/g, "-");
const WORD_SEP = /[^\p{L}\p{N}.]+/u;

function stripGlyphPrefix(label: string): string {
  return label.replace(/^[^\p{L}\p{N}]+\s*/u, "");
}

type Prepared = {
  haystack: string;
  words: string[];
  // Each lowercased field the whole query is scored against, with its penalty.
  fields: [string, number][];
  label: string;
  nameWords: string[];
  tagWords: string[];
  // The names and tags that count as typed in full.
  exact: Set<string>;
  // Lowercased names a query one typo away still lands on.
  names: string[];
};

/** How far a tag's match outranks the same match on a label or op name. */
const TAG_LIFT = 30;

// Everything scoreLeaf reads from a leaf but not the query, built once per leaf: the Add menu and the label sweep score every leaf per query.
const prepared = new WeakMap<LeafWithContext, Prepared>();

function prepare(lc: LeafWithContext): Prepared {
  const hit = prepared.get(lc);
  if (hit) return hit;
  const { leaf, categoryPath } = lc;
  const excelNames = CATALOG_TO_EXCEL.get(leaf.type) ?? [];
  const category = categoryPath.join(" ");
  const keywords = leaf.keywords ?? "";
  // A generated op or alias row ("host__op-mean") carries its own names, never its host's tags.
  const tags = tagsOf(leaf.type);
  const haystack = dashes(`${leaf.label} ${excelNames.join(" ")} ${category} ${typeWords(leaf.type)} ${keywords} ${tags.join(" ")} ${familyOf(leaf)}`).toLowerCase();
  const bare = stripGlyphPrefix(leaf.label);
  const colon = leaf.label.indexOf(": ");
  const opName = colon > 0 && leaf.type.includes("__") ? leaf.label.slice(colon + 2) : null;
  const arrow = leaf.label.indexOf(" → ");
  const aliasName = arrow > 0 && leaf.type.includes("__excel-") ? leaf.label.slice(0, arrow) : null;
  const family = familyOf(leaf);
  // A retired Excel spelling (MATCH, FLOOR.PRECISE) finds the card that answers to its replacement.
  const legacy = legacyNamesOf([...excelNames, bare, ...(opName ? [opName] : [])]);
  const words = dashes(`${leaf.label} ${bare} ${typeWords(leaf.type)} ${keywords} ${tags.join(" ")} ${category} ${excelNames.join(" ")} ${legacy.join(" ")} ${family}`)
    .toLowerCase().split(WORD_SEP).filter(Boolean);
  const own = [leaf.label, `${leaf.label} ${category}`, typeWords(leaf.type), keywords];
  if (bare && bare !== leaf.label) own.push(bare);
  if (opName) own.push(opName);
  const fields: [string, number][] = [
    ...own.filter((f) => f.trim()).map((f): [string, number] => [f.toLowerCase(), 0]),
    // A row that shows the typed Excel name beats one that only hides it in its keywords, since only one of them shows.
    ...(aliasName ? [[aliasName.toLowerCase(), -5] as [string, number]] : []),
    ...(family ? [[family.toLowerCase(), 5] as [string, number]] : []),
    ...excelNames.map((n): [string, number] => [n.toLowerCase(), 10]),
    ...legacy.map((n): [string, number] => [n.toLowerCase(), 20]),
    // A tag ranks a step above any shown name, so the card a word means comes first ("mean" → AVERAGE, not Fill: Mean).
    ...tags.flatMap((t): [string, number][] => [[t, -TAG_LIFT], [t.replace(/\s+/g, ""), -TAG_LIFT]]),
  ];
  const names = [leaf.label, bare, ...excelNames, ...(aliasName ? [aliasName] : []), ...tags].map((n) => n.toLowerCase());
  const label = leaf.label.toLowerCase();
  const exact = new Set([leaf.label, bare, opName, aliasName, family, ...excelNames, ...legacy, ...tags, ...tags.map((t) => t.replace(/\s+/g, ""))]
    .filter((n): n is string => !!n).map((n) => n.toLowerCase()));
  const p = { haystack, words, fields, names, label, exact, nameWords: dashes(label).split(WORD_SEP).filter(Boolean), tagWords: tags.flatMap((t) => t.split(WORD_SEP)).filter(Boolean) };
  prepared.set(lc, p);
  return p;
}

// The card's family name, the hover hint's ("Table Reshape", "Bessel"), read off the class once per host type.
const families = new Map<string, string>();
function familyOf(leaf: NodeCatalogEntry): string {
  const host = leaf.type.split("__")[0];
  let f = families.get(host);
  if (f === undefined) {
    try { f = nodeTypeName(leaf.create() as { constructor: { name: string } }); } catch { f = ""; }
    families.set(host, f);
  }
  return f;
}

type Query = { tokens: string[]; squashed: string; trimmed: string };

function parseQuery(query: string): Query {
  const lower = dashes(query).toLowerCase();
  return {
    tokens: lower.split(WORD_SEP).filter(Boolean),
    squashed: query.toLowerCase().replace(/\s+/g, ""),
    trimmed: lower.trim(),
  };
}

/** The levels a match ranks in (tree/specs/canvas/add-menu.md § The levels): any match in one beats every match in the next. */
const LEVEL = { wholeLabel: 8, firstPick: 7, exact: 6, starts: 5, inName: 4, hidden: 3, loose: 2, scattered: 1 } as const;
/** A card over a function or op row it ties with. */
const CARD_LIFT = 10;
type Match = { level: number; score: number };

/** Every query word starts one of `words`. */
const allStart = (tokens: readonly string[], words: readonly string[]) => tokens.length > 0 && tokens.every((t) => words.some((w) => w.startsWith(t)));

function scoreLeaf(query: Query, lc: LeafWithContext): Match | null {
  const { haystack, words, fields, names, label, exact, nameWords, tagWords } = prepare(lc);
  const { tokens, squashed, trimmed: q } = query;
  const card = !lc.leaf.type.includes("__");
  if (card && label === q) return { level: LEVEL.wholeLabel, score: 0 };
  const pick = FIRST_PICKS.indexOf(lc.leaf.type);
  if (pick >= 0 && label.startsWith(q)) return { level: LEVEL.firstPick, score: -pick };

  let s = 0;
  // A sign ("%", "→") has no words to match: only a row that has it in a field lists.
  if (!tokens.length && !fields.some(([f]) => f.includes(q))) return null;
  let hit = tokens.length > 0;
  let near = hit;
  for (const token of tokens) {
    const sub = fuzzyScoreLower(token, haystack);
    const word = tokenWordScore(token, words);
    if (sub === null && word === 0) return null;
    if (word < 100) hit = false;
    if (word === 0) near = false;
    s += word >= 90 ? word : (sub ?? 0) + word;
  }
  let bonus = 0;
  let whole = false;
  for (const [f, penalty] of fields) {
    let fs = fieldScoreLower(squashed, f);
    if (fs === null) continue;
    // A typed phrase that opens a field ("date input" in "date input day …") ranks as a one-word prefix would.
    if (fs < 400 && q.includes(" ") && f.startsWith(q)) fs += 400;
    bonus = Math.max(bonus, fs - penalty);
    if (exact.has(f) && (f === q || f === squashed)) whole = true;
  }
  const typo = q.length >= 4 && names.some((n) => withinOneEdit(q, n));
  if (typo) bonus = Math.max(bonus, 200);
  const score = s + bonus;
  if (whole) return { level: LEVEL.exact, score };

  // In these two the menu's own order decides within a step.
  const starts = label.startsWith(q) || stripGlyphPrefix(label).startsWith(q);
  if (starts) return { level: LEVEL.starts, score: card ? 3 : 1 };
  if (q.length > 1 && tokens.length > 0 && tokens.every((t) => nameWords.includes(t))) return { level: LEVEL.starts, score: card ? 2 : 0 };
  if (allStart(tokens, nameWords)) return { level: LEVEL.inName, score: card ? 2 : 0 };
  if (q.length > 1 && allStart(tokens, tagWords)) return { level: LEVEL.inName, score: 1 };

  const lifted = score + (card ? CARD_LIFT : 0);
  if (hit) return { level: LEVEL.hidden, score: lifted };
  const inLabel = label.includes(q) || (near && tokens.every((t) => tokenWordScore(t, nameWords) > 0));
  if (near || typo || (q.length > 1 && haystack.includes(q))) return { level: LEVEL.loose, score: lifted + (inLabel ? 500 : 0) };
  return { level: LEVEL.scattered, score };
}

/** Best first, one row per thing placed: "SORT → List Sort" and "List Sort" place the same card, so only the better match shows. */
export function searchLeaves(leaves: LeafWithContext[], query: string): NodeCatalogEntry[] {
  const q = parseQuery(query);
  const scored: (Match & { leaf: NodeCatalogEntry })[] = [];
  for (const lc of leaves) {
    const m = scoreLeaf(q, lc);
    if (m) scored.push({ leaf: lc.leaf, ...m });
  }
  scored.sort((a, b) => b.level - a.level || b.score - a.score);
  // Letters scattered through a row are a last resort: they list only when nothing matched better.
  const least = (scored[0]?.level ?? 0) > LEVEL.scattered ? LEVEL.loose : LEVEL.scattered;
  const placed = new Set<string>();
  const out: NodeCatalogEntry[] = [];
  for (const { leaf, level } of scored) {
    if (level < least) break;
    const key = leaf.places ?? leaf.type;
    if (placed.has(key)) continue;
    placed.add(key);
    out.push(leaf);
  }
  return out;
}

type PortLike = { socket?: unknown };
type NodeLike = {
  inputs?: Record<string, PortLike | undefined>;
  outputs?: Record<string, PortLike | undefined>;
};

type SocketSignature = { inputs: SocketDataType[]; outputs: SocketDataType[] };
const _sigCache = new Map<string, SocketSignature>();

function socketTypesOf(ports: Record<string, PortLike | undefined> | undefined): SocketDataType[] {
  const out: SocketDataType[] = [];
  if (ports) {
    for (const port of Object.values(ports)) {
      const socket = port?.socket;
      if (socket instanceof SolenoidSocket) out.push(socket.dataType);
    }
  }
  return out;
}

function socketSignature(leaf: NodeCatalogEntry): SocketSignature {
  const cached = _sigCache.get(leaf.type);
  if (cached) return cached;
  const node = leaf.create() as NodeLike;
  const sig: SocketSignature = { inputs: socketTypesOf(node.inputs), outputs: socketTypesOf(node.outputs) };
  _sigCache.set(leaf.type, sig);
  return sig;
}

function hasCompatibleSocket(
  leaf: NodeCatalogEntry,
  origin: SolenoidSocket,
  originSide: "input" | "output",
): boolean {
  const sig = socketSignature(leaf);
  const candidates = originSide === "output" ? sig.inputs : sig.outputs;
  for (const dt of candidates) {
    const ok = originSide === "output" ? canConnect(origin.dataType, dt) : canConnect(dt, origin.dataType);
    if (ok) return true;
  }
  return false;
}

export function filterByCompatibleSocket(
  leaves: LeafWithContext[],
  origin: SolenoidSocket,
  originSide: "input" | "output",
): LeafWithContext[] {
  return leaves.filter((lc) => hasCompatibleSocket(lc.leaf, origin, originSide));
}

export function quickWireCompatibleTypes(
  entries: CatalogEntry[],
  origin: SolenoidSocket,
  originSide: "input" | "output",
): Set<string> {
  return new Set(filterByCompatibleSocket(flattenLeaves(entries), origin, originSide).map((lc) => lc.leaf.type));
}

export function firstCompatibleSocketKey(
  node: NodeLike,
  origin: SolenoidSocket,
  originSide: "input" | "output",
): string | null {
  const candidates = originSide === "output" ? node.inputs : node.outputs;
  if (!candidates) return null;
  for (const [key, port] of Object.entries(candidates)) {
    const socket = port?.socket;
    if (!(socket instanceof SolenoidSocket)) continue;
    const ok = originSide === "output" ? origin.canConnectTo(socket) : socket.canConnectTo(origin);
    if (ok) return key;
  }
  return null;
}
