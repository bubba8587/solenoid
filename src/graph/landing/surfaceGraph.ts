// [[B3]] sameNodeEverywhere: the /about surfaces section shows a real Dashboard, Report and HTML Page, each built from
// its showcase seed into a stack of its own, as the hero's scenes are.
import { GraphConnection, type GraphNode } from "../graphModel";
import type { SolenoidConnection, SolenoidNode } from "../schemes";
import * as Nodes from "../nodeClasses";
import { ctorRegistry, type NodeCtor } from "../nodeCtorRegistry";
import { restoreLiterals } from "../literalFields";
import { restoreNodeState, restoreSideTables } from "../savedNodeBody";
import { remapNodeRefs, type NodeRefs } from "../persistenceCore";
import { reconcileFcTypes } from "../fcReconcile";
import type { SavedGraph } from "../persistence";
import type { SurfaceStack } from "../flow/FlowSurface";

// One chunk per seed, fetched when its tab is first shown; the page doesn't carry the seed library.
const seedFiles = import.meta.glob<SavedGraph>("../seedGraphs/*.json", { import: "default" });

function resolveCtor(type: string): NodeCtor | undefined {
  const fromBarrel = (Nodes as unknown as Record<string, unknown>)[type];
  if (typeof fromBarrel === "function") return fromBarrel as NodeCtor;
  return ctorRegistry().get(type);
}

/** The saved ids of the targets and every node that feeds them, by cable. */
function upstreamOf(g: SavedGraph, targets: string[]): Set<string> {
  const keep = new Set(targets);
  const stack = [...targets];
  while (stack.length) {
    const id = stack.pop()!;
    for (const c of g.connections) {
      if (c.target === id && !keep.has(c.source)) { keep.add(c.source); stack.push(c.source); }
    }
  }
  return keep;
}

/** Builds the part of seed `seedId` that the named nodes (saved ids) draw, into the stack, and returns each one's live
 *  id. Only what feeds them is built: a seed may hold more than the surfaces need. */
export async function buildSeedSurfaces(
  stack: SurfaceStack,
  seedId: string,
  targets: string[],
): Promise<Record<string, string> | null> {
  const load = seedFiles[`../seedGraphs/${seedId}.json`];
  if (!load) return null;
  const g = await load();
  const found = targets.filter((t) => g.nodes.some((n) => n.id === t));
  if (found.length === 0) return null;
  const keep = upstreamOf(g, found);

  const { editor, view } = stack;
  const idMap = new Map<string, string>();
  const created: GraphNode[] = [];
  for (const sn of g.nodes) {
    if (!keep.has(sn.id)) continue;
    const Ctor = resolveCtor(sn.type);
    if (!Ctor) continue;
    const node = new Ctor({ ...sn.init });
    restoreLiterals(node, sn);
    idMap.set(sn.id, node.id);
    restoreNodeState(node.id, sn);
    created.push(node);
    await editor.addNode(node as SolenoidNode);
    await view.moveNode(node.id, { x: sn.x ?? 0, y: sn.y ?? 0 });
  }
  const isLive = (id: string) => !!editor.getNode(id);
  for (const node of created) remapNodeRefs(node as unknown as NodeRefs, idMap, isLive);
  for (const c of g.connections) {
    const s = idMap.get(c.source);
    const t = idMap.get(c.target);
    const src = s ? editor.getNode(s) : undefined;
    const tgt = t ? editor.getNode(t) : undefined;
    if (!src || !tgt) continue;
    try { await editor.addConnection(new GraphConnection(src, c.sourceOutput, tgt, c.targetInput) as SolenoidConnection); }
    catch { /* a cable the build can't make is left out, as a load does */ }
  }
  restoreSideTables(g, (id) => idMap.get(id));
  reconcileFcTypes(editor, view);
  const live: Record<string, string> = {};
  for (const t of found) { const id = idMap.get(t); if (id) live[t] = id; }
  return live;
}
