// [[B18]] safeToShare, [[workspace-tree#Trust after a change]]
import { changedCards } from "./graphMerge";
import type { SavedConnection, SavedGraph, SavedNode } from "./persistence";

const ASKS = { scripts: true, network: true, elsewhere: true } as const;

/** Every card the changed ones can reach: down the cables, onto the card a Format Controller is docked to, and into any
 *  text that names other cards, which no cable shows. */
function reached(changed: string[], g: SavedGraph): Set<string> {
  const out = new Set<string>();
  if (!changed.length) return out;
  const next = new Map<string, SavedConnection[]>();
  for (const c of g.connections) next.set(c.source, [...(next.get(c.source) ?? []), c]);
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const todo = [...changed, ...g.nodes.filter((n) => JSON.stringify(n.init ?? {}).includes("`=")).map((n) => n.id)];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    if (out.has(id)) continue;
    out.add(id);
    for (const c of next.get(id) ?? []) todo.push(c.target);
    const host = byId.get(id)?.init?.hostNodeId;
    if (typeof host === "string" && byId.has(host)) todo.push(host);
  }
  return out;
}

/** The card and, in a composite, every card inside it, made to ask before a script or a fetch. */
function asking(n: SavedNode): SavedNode {
  const internal = n.init?.internal as { nodes?: SavedNode[] } | undefined;
  return {
    ...n, foreign: { ...ASKS },
    ...(Array.isArray(internal?.nodes) ? { init: { ...n.init, internal: { ...internal, nodes: internal.nodes.map(asking) } } } : {}),
  };
}

/** A file's new version of a document, holding what the user allowed for the old one: the file's own word on trust is
 *  never taken, and every card the change can reach asks again. */
export function withTrustOf(was: SavedGraph, now: SavedGraph): SavedGraph {
  const { foreign: _f, networkAllowed: _n, scriptsAllowed: _s, ...said } = now.meta ?? {};
  const own = was.meta ?? {};
  const meta = {
    ...said,
    ...(own.foreign ? { foreign: true } : {}),
    ...(own.networkAllowed !== undefined ? { networkAllowed: own.networkAllowed } : {}),
    ...(own.scriptsAllowed !== undefined ? { scriptsAllowed: own.scriptsAllowed } : {}),
  };
  const before = new Map(was.nodes.map((n) => [n.id, n]));
  const reach = reached(changedCards(was, now), now);
  const out: SavedGraph = { ...now, nodes: now.nodes.map((n) => {
    if (reach.has(n.id)) return asking(n);
    const { foreign: _mark, ...rest } = n;
    const mark = before.get(n.id)?.foreign;
    return mark ? { ...rest, foreign: mark } : rest;
  }) };
  if (Object.keys(meta).length) out.meta = meta; else delete out.meta;
  return out;
}
