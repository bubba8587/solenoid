// [[B13]] aiInScope, [[workspace-tree#Changes on both sides]]
import type { SavedConnection, SavedGraph, SavedNode } from "./persistence";
import { SETTLED_INIT, USER_SIZED } from "./flow/flowHistoryDigest";

type Fields = Record<string, unknown>;

const text = (v: unknown): string => JSON.stringify(v ?? null, (_k, x: unknown) =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
const same = (a: unknown, b: unknown): boolean => text(a) === text(b);

export const cableKey = (c: SavedConnection): string => [c.source, c.sourceOutput, c.target, c.targetInput].join("\u0000");
const inputKey = (c: SavedConnection): string => [c.target, c.targetInput].join("\u0000");

/** The settings of a card a person or an agent chose: not the size it was measured at, nor a type the graph settles. */
export function chosenInit(n: SavedNode): Fields {
  const init = { ...(n.init ?? {}) };
  if (!USER_SIZED.has(n.type)) { delete init.width; delete init.height; }
  for (const k of SETTLED_INIT[n.type] ?? []) delete init[k];
  return init;
}

/** Whether two saves of a card differ in anything chosen, where it sits aside. */
export const sameCard = (a: SavedNode, b: SavedNode): boolean =>
  a.type === b.type && same(chosenInit(a), chosenInit(b)) && same(a.literals ?? {}, b.literals ?? {}) && same(a.stringLiterals ?? {}, b.stringLiterals ?? {});

/** One list both sides added to and took from: the person's, with the other's changes made to it. */
function mergeEntries<T>(base: T[], person: T[], other: T[], key: (t: T) => string): T[] {
  const was = new Set(base.map(key)), has = new Set(person.map(key)), theirs = new Set(other.map(key));
  return [...person.filter((e) => !was.has(key(e)) || theirs.has(key(e))), ...other.filter((e) => !was.has(key(e)) && !has.has(key(e)))];
}

/** Field by field; null when both sides set one field to different things. */
function mergeFields(base: Fields, person: Fields, other: Fields): Fields | null {
  const out: Fields = { ...person };
  for (const k of new Set([...Object.keys(base), ...Object.keys(other)])) {
    if (same(other[k], base[k]) || same(other[k], person[k])) continue;
    if (k === "members" && [base[k], person[k], other[k]].every(Array.isArray)) {
      out[k] = mergeEntries(base[k] as string[], person[k] as string[], other[k] as string[], String);
      continue;
    }
    if (!same(person[k], base[k])) return null;
    if (k in other) out[k] = other[k]; else delete out[k];
  }
  return out;
}

/** A change of what a card does moves its other settings with it, so only its title can change beside one. */
const reshaped = (a: SavedNode, b: SavedNode): boolean => a.type !== b.type || !same(a.init?.op, b.init?.op);
const titleAside = (n: SavedNode): SavedNode => ({ ...n, init: { ...n.init, label: undefined } });

function mergeCard(base: SavedNode, person: SavedNode, other: SavedNode): SavedNode | null {
  const place = person.x !== base.x || person.y !== base.y ? person : other;
  const look = {
    ...("size" in person && !same(person.size, base.size) ? { size: person.size } : other.size ? { size: other.size } : {}),
    x: place.x, y: place.y,
  };
  if (sameCard(base, other)) return { ...person, ...look };
  // Who wrote a card is the person's side to say, whatever the other side's file says of it.
  if (sameCard(base, person)) return { ...other, foreign: person.foreign, ...look };
  if (reshaped(base, other) && !sameCard(titleAside(base), titleAside(person))) return null;
  if (reshaped(base, person) && !sameCard(titleAside(base), titleAside(other))) return null;
  const init = mergeFields(chosenInit(base), chosenInit(person), chosenInit(other));
  const literals = mergeFields(base.literals ?? {}, person.literals ?? {}, other.literals ?? {});
  const stringLiterals = mergeFields(base.stringLiterals ?? {}, person.stringLiterals ?? {}, other.stringLiterals ?? {});
  if (!init || !literals || !stringLiterals) return null;
  return {
    ...person, ...look, type: person.type === base.type ? other.type : person.type,
    // The person's own order of settings, so a card the merge leaves alone reads the same.
    init: { ...person.init, ...init },
    ...(person.literals || other.literals ? { literals: literals as Record<string, number> } : {}),
    ...(person.stringLiterals || other.stringLiterals ? { stringLiterals: stringLiterals as Record<string, string> } : {}),
  };
}

export interface Merged {
  graph: SavedGraph;
  /** The cards both sides changed in ways that can't both stand, which `graph` holds as the person has them. Empty when
   *  it holds every change of both. */
  clash: string[];
}

/** Everything `person` and `other` each changed since `base`, in one graph. Cards are matched by id, which a save gives
 *  as their names. The person's side wins where the choice is only of looks. */
export function mergeGraphs(base: SavedGraph, person: SavedGraph, other: SavedGraph): Merged {
  const byId = (g: SavedGraph) => new Map(g.nodes.map((n) => [n.id, n]));
  const was = byId(base), theirs = byId(other), has = byId(person);
  const clash = new Set<string>();
  const nodes: SavedNode[] = [];
  for (const p of person.nodes) {
    const b = was.get(p.id), o = theirs.get(p.id);
    if (!b) {
      if (o && !sameCard(p, o)) clash.add(p.id);
      nodes.push(p);
    } else if (!o) {
      if (!sameCard(b, p)) { clash.add(p.id); nodes.push(p); }
    } else {
      const merged = mergeCard(b, p, o);
      if (!merged) clash.add(p.id);
      nodes.push(merged ?? p);
    }
  }
  for (const o of other.nodes) {
    if (has.has(o.id)) continue;
    const b = was.get(o.id);
    if (!b) nodes.push(o);
    else if (!sameCard(b, o)) clash.add(o.id);
  }

  const live = new Set(nodes.map((n) => n.id));
  const old = new Set(base.connections.map(cableKey));
  const added = (g: SavedGraph) => g.connections.filter((c) => !old.has(cableKey(c)));
  const personInto = new Map(added(person).map((c) => [inputKey(c), cableKey(c)]));
  const lost = new Set<string>();
  for (const c of added(other)) {
    const there = personInto.get(inputKey(c));
    if (there !== undefined && there !== cableKey(c)) { clash.add(c.target); lost.add(cableKey(c)); }
  }
  for (const c of [...added(person), ...added(other)]) for (const end of [c.source, c.target]) if (!live.has(end)) clash.add(end);
  const connections = mergeEntries(base.connections, person.connections, other.connections, cableKey)
    .filter((c) => live.has(c.source) && live.has(c.target) && !lost.has(cableKey(c)));

  const graph: SavedGraph = { ...person, nodes, connections };
  const b = base as unknown as Fields, p = person as unknown as Fields, o = other as unknown as Fields, out = graph as unknown as Fields;
  const refs = (e: Fields): unknown[] => [e.nodeId, (e.a as Fields | undefined)?.nodeId, (e.b as Fields | undefined)?.nodeId].filter((id) => id !== undefined);
  for (const k of new Set([...Object.keys(p), ...Object.keys(o)])) {
    if (["nodes", "connections", "savedAt", "v"].includes(k)) continue;
    if (["standoffs", "pins", "comments", "frameFormats"].includes(k)) {
      const list = (g: Fields) => (g[k] ?? []) as Fields[];
      const entries = mergeEntries(list(b), list(p), list(o), text).filter((e) => refs(e).every((id) => live.has(id as string)));
      if (entries.length) out[k] = entries; else delete out[k];
    } else if (same(p[k], b[k]) && !same(o[k], b[k])) {
      if (k in o) out[k] = o[k]; else delete out[k];
    }
  }
  return { graph, clash: [...clash] };
}
