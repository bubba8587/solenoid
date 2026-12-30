// [[C114]] cardsView, [[B11]] maximalMerge
import { GraphConnection } from "./graphModel";
import { getOwningEditor, getOwningView } from "./activeGraph";
import { cableValueStore } from "./cableValueStore";
import { isFrameValue } from "./frame";
import { isFrameRef } from "./frameBackend";
import { nodeNameStore } from "./nodeNameStore";
import { processGraph } from "./process";
import { scheduleAutosave } from "./persistence";
import { flyToNodeAndFlash } from "./flyToNode";
import { CardsNode } from "./nodeClasses";
import type { SolenoidConnection } from "./schemes";
import { setRecordCardsAction } from "./tablePopupStore";
import { freeSpotRightOf, type Box } from "./freeSpot";

/** The host's output carrying the frame the popup shows: `frame` when several do, else the first; null when none does. */
function frameOutputOf(hostId: string): string | null {
  const node = getOwningEditor(hostId)?.getNode(hostId);
  if (!node) return null;
  const keys = Object.keys(node.outputs).filter((k) => {
    const v = cableValueStore.get(hostId, k);
    return isFrameValue(v) || isFrameRef(v);
  });
  return keys.includes("frame") ? "frame" : keys[0] ?? null;
}

/** Places a Cards node right of the host, wired to its frame output, and flies to it. */
async function addRecordCards(hostId: string): Promise<string | null> {
  const editor = getOwningEditor(hostId);
  const view = getOwningView(hostId);
  const host = editor?.getNode(hostId);
  const out = frameOutputOf(hostId);
  if (!editor || !view || !host || !out) return null;
  const rec = new CardsNode();
  await editor.addNode(rec as never);
  nodeNameStore.ensure(rec.id, rec.constructor.name);
  const boxOf = (id: string): Box | null => {
    const at = view.position(id);
    const n = editor.getNode(id) as { width?: number; height?: number } | undefined;
    return at && n ? { x: at.x, y: at.y, w: n.width ?? 240, h: n.height ?? 160 } : null;
  };
  const from = boxOf(hostId) ?? { x: 0, y: 0, w: 240, h: 160 };
  const taken = editor.getNodes().flatMap((n) => (n.id === rec.id ? [] : [boxOf(n.id)].filter((b): b is Box => b !== null)));
  await view.moveNode(rec.id, freeSpotRightOf(from, taken));
  await editor.addConnection(new GraphConnection(host, out, rec, "frame") as unknown as SolenoidConnection);
  scheduleAutosave();
  await processGraph(rec.id);
  flyToNodeAndFlash(rec.id);
  return rec.id;
}

/** The app's startup hook; returns the uninstall, as `installExternalLinkGuard` does. */
export function installRecordCardsAction(): () => void {
  setRecordCardsAction({ canAdd: (hostId) => frameOutputOf(hostId) !== null, add: addRecordCards });
  return () => setRecordCardsAction(null);
}
