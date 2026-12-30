// [[B13]] aiInScope, [[workspace-tree#Changes on both sides]]
import type { SavedConnection, SavedGraph, SavedNode } from "./persistence";
import { chosenBeside, connKey, sameCard, sameValue as same, stableText as text } from "./flow/flowHistoryDigest";
import { buildCard } from "./graphDefaults";

type Fields = Record<string, unknown>;

const inputKey = (c: SavedConnection): string => [c.target, c.targetInput].join("\u0000");

/** One list both sides added to and took from: the person's, with the other's changes made to it. */
function mergeNames(base: string[], person: string[], other: string[]): string[] {
  const was = new Set(base), has = new Set(person), theirs = new Set(other);
  return [...person.filter((e) => !was.has(e) || theirs.has(e)), ...other.filter((e) => !was.has(e) && !has.has(e))];
}

/** The person's value where they changed it, else the other side's. */
const picked = <T>(base: T, person: T, other: T): T => (same(person, base) ? other : person);

/** Field by field; null when both sides set one field to different things. */
function mergeFields(base: Fields, person: Fields, other: Fields): Fields | null {
  const out: Fields = {};
  for (const k of new Set([...Object.keys(person), ...Object.keys(other)])) {
    if (k === "members" && [base[k], person[k], other[k]].every(Array.isArray)) {
      out[k] = mergeNames(base[k] as string[], person[k] as string[], other[k] as string[]);
      continue;
    }
    if (!same(person[k], base[k]) && !same(other[k], base[k]) && !same(person[k], other[k])) return null;
    const from = same(person[k], base[k]) ? other : person;
    if (k in from) out[k] = from[k];
  }
  return out;
}

/** A change of what a card does moves its other settings with it, so only its title can change beside one. */
const reshaped = (a: SavedNode, b: SavedNode): boolean => a.type !== b.type || !same(a.init?.op, b.init?.op);
const titleAside = (n: SavedNode): SavedNode => ({ ...n, init: { ...n.init, label: undefined } });

function mergeCard(base: SavedNode, person: SavedNode, other: SavedNode): SavedNode | null {
  const at = person.x !== base.x || person.y !== base.y ? person : other;
  const looks: Partial<SavedNode> = {
    x: at.x, y: at.y,
    size: picked(base.size, person.size, other.size), collapsed: picked(base.collapsed, person.collapsed, other.collapsed),
    flipped: picked(base.flipped, person.flipped, other.flipped), sections: picked(base.sections, person.sections, other.sections),
    // Who wrote a card is the person's side to say, whatever the other side's file says of it.
    foreign: person.foreign,
  };
  let card: SavedNode;
  if (sameCard(base, other)) card = person;
  else if (sameCard(base, person)) card = other;
  else {
    if (reshaped(base, other) && !sameCard(titleAside(base), titleAside(person))) return null;
    if (reshaped(base, person) && !sameCard(titleAside(base), titleAside(other))) return null;
    const init = mergeFields(chosenBeside(base, person, other), chosenBeside(person, base, other), chosenBeside(other, base, person));
    const literals = mergeFields(base.literals ?? {}, person.literals ?? {}, other.literals ?? {});
    const stringLiterals = mergeFields(base.stringLiterals ?? {}, person.stringLiterals ?? {}, other.stringLiterals ?? {});
    if (!init || !literals || !stringLiterals) return null;
    // What isn't chosen (a measured size, a settled type, a Conduit's own number) stays the person's, and settings keep the person's order.
    const chosen = chosenBeside(person, base, other);
    const kept = Object.fromEntries(Object.entries(person.init ?? {}).filter(([k]) => !(k in chosen) || k in init));
    card = {
      ...person, type: picked(base.type, person.type, other.type), init: { ...kept, ...init },
      ...(person.literals || other.literals ? { literals: literals as Record<string, number> } : {}),
      ...(person.stringLiterals || other.stringLiterals ? { stringLiterals: stringLiterals as Record<string, string> } : {}),
    };
  }
  const out = { ...card, ...looks } as unknown as Fields;
  for (const k of Object.keys(looks)) if (out[k] === undefined) delete out[k];
  return out as unknown as SavedNode;
}

/** The lists that hang on cards, and what tells one entry from another. */
const HUNG: Readonly<Record<string, (e: Fields) => string>> = {
  comments: (e) => text(e.id),
  pins: (e) => text([e.nodeId, e.outputKey]),
  frameFormats: (e) => text([e.nodeId, e.column]),
  standoffs: (e) => text([e.a, e.b]),
};
const cardsOf = (e: Fields): string[] => [e.nodeId, (e.a as Fields | undefined)?.nodeId, (e.b as Fields | undefined)?.nodeId].filter((id): id is string => typeof id === "string");
const listOf = (g: SavedGraph, k: string): Fields[] => ((g as unknown as Fields)[k] ?? []) as Fields[];

/** The entries `now` has that `was` doesn't hold just so. */
function newEntries(was: SavedGraph, now: SavedGraph, k: string): Fields[] {
  const held = new Set(listOf(was, k).map(text));
  return listOf(now, k).filter((e) => !held.has(text(e)));
}

/** The cards of `now` that can answer differently than in `was`: new, set, wired or column-formatted differently. */
export function changedCards(was: SavedGraph, now: SavedGraph): string[] {
  const before = new Map(was.nodes.map((n) => [n.id, n]));
  const old = new Set(was.connections.map(connKey)), current = new Set(now.connections.map(connKey));
  const moved = new Set([
    ...now.connections.filter((c) => !old.has(connKey(c))), ...was.connections.filter((c) => !current.has(connKey(c))),
  ].map((c) => c.target));
  for (const e of [...newEntries(was, now, "frameFormats"), ...newEntries(now, was, "frameFormats")]) for (const id of cardsOf(e)) moved.add(id);
  // Cables into one input are read in their order.
  const orders = (g: SavedGraph) => { const m = new Map<string, string[]>(); for (const c of g.connections) m.set(c.target, [...(m.get(c.target) ?? []), connKey(c)]); return m; };
  const from = orders(was), to = orders(now);
  return now.nodes.filter((n) => {
    const b = before.get(n.id);
    return !b || moved.has(n.id) || !sameCard(b, n) || inputsOrder(from.get(n.id)) !== inputsOrder(to.get(n.id));
  }).map((n) => n.id);
}
/** A card's cables grouped by input, the order kept within each and none between them. */
const inputsOrder = (keys: string[] = []): string => {
  const by = new Map<string, string[]>();
  for (const k of keys) { const input = k.slice(k.lastIndexOf("\u0000") + 1); by.set(input, [...(by.get(input) ?? []), k]); }
  return text(Object.fromEntries(by));
};

/** The cards of `now` a side set, cabled, commented on or formatted since `was`. */
function touchedCards(was: SavedGraph, now: SavedGraph): Set<string> {
  const before = new Map(was.nodes.map((n) => [n.id, n]));
  const old = new Set(was.connections.map(connKey));
  return new Set([
    ...now.nodes.filter((n) => { const b = before.get(n.id); return !b || !sameCard(b, n); }).map((n) => n.id),
    ...now.connections.filter((c) => !old.has(connKey(c))).flatMap((c) => [c.source, c.target]),
    ...Object.keys(HUNG).flatMap((k) => newEntries(was, now, k).flatMap(cardsOf)),
  ]);
}

function mergeHung(k: string, base: SavedGraph, person: SavedGraph, other: SavedGraph): Fields[] {
  const byKey = (g: SavedGraph) => new Map(listOf(g, k).map((e) => [HUNG[k](e), e]));
  const was = byKey(base), has = byKey(person), theirs = byKey(other);
  return [...new Set([...has.keys(), ...theirs.keys()])].flatMap((key) => {
    const e = picked(was.get(key), has.get(key), theirs.get(key));
    return e ? [e] : [];
  });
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
  const byPerson = touchedCards(base, person), byOther = touchedCards(base, other);
  const old = new Set(base.connections.map(connKey)), theirCables = new Set(other.connections.map(connKey));
  const mine = person.connections.filter((c) => !old.has(connKey(c))), added = other.connections.filter((c) => !old.has(connKey(c)));
  const cabled = (cables: SavedConnection[], id: string) => cables.filter((c) => c.target === id);

  const clash = new Set<string>();
  /** Cards kept just as the person has them, cables in and all; and of those, the ones the other side removed. */
  const whole = new Set<string>(), revived = new Set<string>();
  const made = new Map<string, SavedNode>();
  for (const p of person.nodes) {
    const b = was.get(p.id), o = theirs.get(p.id);
    if (!b) {
      if (o && !sameCard(p, o)) { clash.add(p.id); whole.add(p.id); }
      made.set(p.id, p);
    } else if (!o) {
      if (!byPerson.has(p.id)) continue;
      clash.add(p.id); whole.add(p.id); revived.add(p.id);
    } else {
      const merged = mergeCard(b, p, o);
      // A change on one side can take away the input the other side just cabled.
      const inputs = merged && (cabled(mine, p.id).length || cabled(added, p.id).length) ? buildCard(merged)?.inputs : undefined;
      const crossed = (reshaped(b, o) && cabled(mine, p.id).length > 0) || (reshaped(b, p) && cabled(added, p.id).length > 0)
        || (!!inputs && [...cabled(mine, p.id), ...cabled(added, p.id)].some((c) => !(c.targetInput in inputs)));
      if (!merged || crossed) { clash.add(p.id); whole.add(p.id); } else made.set(p.id, merged);
    }
  }
  // A card kept as the person has it keeps what feeds it, or it would answer from an empty input.
  const todo = [...whole];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    for (const c of cabled(person.connections, id)) {
      if (theirs.has(c.source) || !was.has(c.source) || revived.has(c.source)) continue;
      clash.add(c.source); whole.add(c.source); revived.add(c.source);
      todo.push(c.source);
    }
  }
  const nodes = person.nodes.flatMap((p) => (whole.has(p.id) ? [p] : made.get(p.id) ?? []));
  for (const o of other.nodes) {
    if (has.has(o.id)) continue;
    if (!was.has(o.id)) nodes.push(o);
    else if (byOther.has(o.id)) clash.add(o.id);
  }

  const live = new Set(nodes.map((n) => n.id));
  const cables = person.connections.filter((c) =>
    !old.has(connKey(c)) || theirCables.has(connKey(c)) || whole.has(c.target) || revived.has(c.source));
  // An input the person cabled, or kept a cable in that the other side took out, is theirs.
  const fed = new Set(cables.filter((c) => !theirCables.has(connKey(c))).map(inputKey));
  const have = new Set(cables.map(connKey));
  for (const c of added) {
    if (have.has(connKey(c)) || whole.has(c.target)) continue;
    if (fed.has(inputKey(c))) { clash.add(c.target); continue; }
    for (const end of [c.source, c.target]) if (!live.has(end)) clash.add(end);
    cables.push(c);
  }

  const graph: SavedGraph = { ...person, nodes, connections: cables.filter((c) => live.has(c.source) && live.has(c.target)) };
  const b = base as unknown as Fields, p = person as unknown as Fields, o = other as unknown as Fields, out = graph as unknown as Fields;
  for (const k of new Set([...Object.keys(p), ...Object.keys(o)])) {
    if (["nodes", "connections", "savedAt", "v"].includes(k)) continue;
    if (k in HUNG) {
      const entries = mergeHung(k, base, person, other).filter((e) => cardsOf(e).every((id) => live.has(id)));
      if (entries.length) out[k] = entries; else delete out[k];
    } else if (same(p[k], b[k]) && !same(o[k], b[k])) {
      if (k in o) out[k] = o[k]; else delete out[k];
    }
  }
  return { graph, clash: [...clash] };
}
