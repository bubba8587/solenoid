// [[C100]] chartIsAValue
import { getOwningEditor } from "../activeGraph";
import { processEdited } from "../process";
import { HexWorldNode, WorldMapNode } from "../nodeClasses";
import type { GraphNode } from "../graphModel";
import type { HexMapPayload } from "../chartValue";
import type { HexMapAction } from "./worldMap/HexMapView";

/** The height a map's land takes at `width`, a hex grid's rows being √3/2 as far apart as its columns. */
export const landShapeHeight = (p: Pick<HexMapPayload, "cols" | "rows">, width: number): number =>
  Math.round(Math.min(560, Math.max(120, (width * p.rows * 0.866) / p.cols)));

const MAX_WALK = 8;

/** The World Map a surface draws: the node itself, or the one up to 8 single-inlet hops upstream, as a Controls panel is found. */
export function worldMapTarget(nodeId: string): string | null {
  const editor = getOwningEditor(nodeId);
  let cur = editor?.getNode(nodeId);
  for (let hops = 0; editor && cur && hops <= MAX_WALK; hops++) {
    if (cur instanceof WorldMapNode) return cur.id;
    const incoming = editor.getConnections().filter((c) => c.target === cur!.id);
    if (incoming.length !== 1) return null;
    cur = editor.getNode(incoming[0].source);
  }
  return null;
}

/** The Hex World a card's world was made by: up the World cables, through any World History between. */
export function worldMaker(nodeId: string): HexWorldNode | null {
  const editor = getOwningEditor(nodeId);
  let cur: GraphNode | undefined = editor?.getNode(nodeId);
  for (let hops = 0; editor && cur && hops <= MAX_WALK; hops++) {
    if (cur instanceof HexWorldNode) return cur;
    const at: string = cur.id;
    const up = editor.getConnections().find((c) => c.target === at && c.targetInput === "world");
    cur = up && editor.getNode(up.source);
  }
  return null;
}

/** A year picked or a layer changed, wherever the map is drawn: the card's own setting moves and everything after it
 *  recalculates. A year another card sends stays that card's. */
export async function applyWorldAction(mapId: string, a: HexMapAction): Promise<void> {
  const editor = getOwningEditor(mapId);
  const node = editor?.getNode(mapId);
  if (!editor || !(node instanceof WorldMapNode)) return;
  let changed = false;
  if (a.layer && a.layer !== node.layer) { node.layer = a.layer; changed = true; }
  const wired = editor.getConnections().some((c) => c.target === mapId && c.targetInput === "year");
  if (a.year !== undefined && !wired && node.literals.year !== a.year) { node.literals.year = a.year; changed = true; }
  if (changed) await processEdited(mapId);
}
