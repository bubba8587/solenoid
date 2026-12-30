// [[B3]] sameNodeEverywhere, [[A1]] visualGraphCalculator (the snapshot history)
import type { SavedGraph, SavedNode, SavedConnection } from "../persistence";

const nodeName = (n: SavedNode | undefined): string => n?.name || n?.type || "a node";

export const connKey = (c: SavedConnection): string =>
  `${c.source}\u0000${c.sourceOutput}\u0000${c.target}\u0000${c.targetInput}`;

function editBody(n: SavedNode): string {
  const { id: _id, name: _name, x: _x, y: _y, init, ...rest } = n;
  const { width: _w, height: _h, ...initRest } = (init ?? {}) as Record<string, unknown>;
  return JSON.stringify({ ...rest, init: initRest });
}

// These store the user's chosen size (a grip or a height field); every other card's size is a measure re-stamped after each restore.
export const USER_SIZED: ReadonlySet<string> = new Set(["GroupNode", "NoteNode", "ImportObsidianNode", "ImageNode", "SvgPickerNode"]);

/** Init fields a card saves only to seed its next load, which the type settle works out again: a Format Controller's
 *  type follows its socket's, with the memory an emptied socket keeps ([[socket-lattice#Requirements]]), so two canvases
 *  equal in everything a person made can hold different ones. No edit, and no difference between landings. */
export const SETTLED_INIT: Readonly<Record<string, readonly string[]>> = { FormatControllerNode: ["socketDataType"] };

/** `init` without the fields `SETTLED_INIT` names for the card's type. */
export function withoutSettled(type: string, init: Record<string, unknown> | undefined): Record<string, unknown> {
  const drop = SETTLED_INIT[type];
  if (!drop || !init) return init ?? {};
  const out = { ...init };
  for (const k of drop) delete out[k];
  return out;
}

/** The settings of a card a person or an agent chose: not the size it was measured at, nor a type the graph settles. */
export function chosenInit(n: SavedNode): Record<string, unknown> {
  const init = withoutSettled(n.type, n.init);
  if (USER_SIZED.has(n.type)) return init;
  const { width: _w, height: _h, ...rest } = init;
  return rest;
}

/** A value as text with every object's keys in one order. */
export const stableText = (v: unknown): string => JSON.stringify(v ?? null, (_k, x: unknown) =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
export const sameValue = (a: unknown, b: unknown): boolean => stableText(a) === stableText(b);

/** Settings a card makes up for itself where its save gives none: a Conduit takes the next number and is named by it.
 *  A save without one is no different from the card it became, unless a title was typed. */
export const MADE_ANEW: Readonly<Record<string, readonly string[]>> = { ConduitNode: ["seq", "label"] };

/** `chosenInit` without what the card made up for itself, where one of `others` gives none. */
export function chosenBeside(n: SavedNode, ...others: SavedNode[]): Record<string, unknown> {
  const init = chosenInit(n), out = { ...init };
  for (const k of MADE_ANEW[n.type] ?? []) {
    if (k === "label" && init.label !== "Conduit" && init.label !== `Conduit ${String(init.seq)}`) continue;
    if (others.some((o) => o.type === n.type && !(k in chosenInit(o)))) delete out[k];
  }
  return out;
}

/** Whether two saves of a card differ in anything chosen, where it sits aside. */
export function sameCard(a: SavedNode, b: SavedNode): boolean {
  if (a.type !== b.type) return false;
  return sameValue(chosenBeside(a, b), chosenBeside(b, a)) && sameValue(a.literals ?? {}, b.literals ?? {}) && sameValue(a.stringLiterals ?? {}, b.stringLiterals ?? {});
}

export function sameIgnoringDims(prev: SavedGraph, next: SavedGraph): boolean {
  if (prev.nodes.length !== next.nodes.length) return false;
  const strip = (g: SavedGraph) => JSON.stringify({
    ...g,
    nodes: g.nodes.map((n) => {
      if (USER_SIZED.has(n.type)) return n;
      const { init, ...rest } = n;
      const { width: _w, height: _h, ...initRest } = (init ?? {}) as Record<string, unknown>;
      return { ...rest, init: initRest };
    }),
  });
  return strip(prev) === strip(next);
}

/** The save with its top-level fields in one order (a history step keeps `nodes` apart from the rest), its cables
 *  grouped by the input they feed, and without
 *  an empty literal map: one a card made at run time and no load makes again is no difference. */
function comparable(g: SavedGraph): SavedGraph {
  const empty = (m: object | undefined) => !!m && Object.keys(m).length === 0;
  const { nodes, ...head } = g;
  // Cables into one input keep their order (a list input reads them in it); across inputs the order means nothing.
  const into = (c: SavedConnection) => `${c.target}\u0000${c.targetInput}`;
  const cables = [...(head.connections ?? [])].sort((a, b) => (into(a) < into(b) ? -1 : into(a) > into(b) ? 1 : 0));
  const sorted = Object.fromEntries(Object.keys(head).sort().map((k) => [k, k === "connections" ? cables : (head as Record<string, unknown>)[k]]));
  return { ...(sorted as Omit<SavedGraph, "nodes">), nodes: nodes.map((n) => {
    const out = SETTLED_INIT[n.type] ? { ...n, init: withoutSettled(n.type, n.init) } : { ...n };
    if (empty(out.literals)) delete out.literals;
    if (empty(out.stringLiterals)) delete out.stringLiterals;
    return out;
  }) };
}

/** Whether the canvas landed where the step is, as a whole load of it would: measures and empty maps aside. */
export function sameLanding(landed: SavedGraph, target: SavedGraph): boolean {
  return sameIgnoringDims(comparable(landed), comparable(target));
}

export function describeGraphDelta(prev: SavedGraph, next: SavedGraph): string {
  const prevNodes = new Map(prev.nodes.map((n) => [n.id, n]));
  const nextNodes = new Map(next.nodes.map((n) => [n.id, n]));

  const added = next.nodes.filter((n) => !prevNodes.has(n.id));
  const removed = prev.nodes.filter((n) => !nextNodes.has(n.id));
  const renamed: Array<{ from: string; to: string }> = [];
  const edited: SavedNode[] = [];
  const moved: SavedNode[] = [];
  for (const n of next.nodes) {
    const p = prevNodes.get(n.id);
    if (!p) continue;
    if ((p.name ?? "") !== (n.name ?? "")) renamed.push({ from: nodeName(p), to: nodeName(n) });
    if (editBody(p) !== editBody(n)) edited.push(n);
    if (p.x !== n.x || p.y !== n.y) moved.push(n);
  }

  const nextConns = new Set(next.connections.map(connKey));
  const prevConns = new Set(prev.connections.map(connKey));
  const connAdded = next.connections.filter((c) => !prevConns.has(connKey(c)));
  const connRemoved = prev.connections.filter((c) => !nextConns.has(connKey(c)));

  const nodeList = (ns: SavedNode[], verb: string) =>
    ns.length === 1 ? `${verb} node: ${nodeName(ns[0])}` : `${verb} ${ns.length} nodes`;
  const connList = (cs: SavedConnection[], verb: string) => {
    if (cs.length !== 1) return `${verb} ${cs.length} cables`;
    const c = cs[0];
    const end = (id: string) => nodeName(nextNodes.get(id) ?? prevNodes.get(id));
    return `${verb} ${end(c.source)} → ${end(c.target)}`;
  };

  const parts: string[] = [];
  if (added.length) parts.push(nodeList(added, "Added"));
  if (removed.length) parts.push(nodeList(removed, "Removed"));
  if (connAdded.length) parts.push(connList(connAdded, "Connected"));
  if (connRemoved.length) parts.push(connList(connRemoved, "Disconnected"));
  if (renamed.length === 1) parts.push(`Renamed ${renamed[0].from} → ${renamed[0].to}`);
  else if (renamed.length > 1) parts.push(`Renamed ${renamed.length} nodes`);
  if (edited.length) parts.push(nodeList(edited, "Edited"));
  if (!parts.length && moved.length)
    parts.push(moved.length === 1 ? `Moved node: ${nodeName(moved[0])}` : `Moved ${moved.length} nodes`);
  if (!parts.length && prev.nodes.map((n) => n.id).join() !== next.nodes.map((n) => n.id).join())
    parts.push("Changed the stacking order");
  if (!parts.length) {
    const pd = prev.drawnCables?.length ?? 0;
    const nd = next.drawnCables?.length ?? 0;
    if (JSON.stringify(prev.standoffs ?? []) !== JSON.stringify(next.standoffs ?? []))
      parts.push("Changed standoffs");
    else if (nd > pd) parts.push(nd - pd === 1 ? "Drew a cable" : `Drew ${nd - pd} cables`);
    else if (nd < pd) parts.push(pd - nd === 1 ? "Removed a drawn cable" : `Removed ${pd - nd} drawn cables`);
    else if (JSON.stringify(prev.drawnCables ?? []) !== JSON.stringify(next.drawnCables ?? []))
      parts.push("Edited a drawn cable");
    else parts.push("Edited document");
  }
  return parts.join("; ");
}
