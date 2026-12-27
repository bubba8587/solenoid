// [[C100]] chartIsAValue
import { getOwningEditor } from "../activeGraph";
import { processGraph } from "../process";
import { ControlsNode } from "../nodeClasses";
import type { ChartValue } from "../chartValue";
import type { ControlAction } from "./ControlsView";

const MAX_WALK = 8;

/** The Controls card a surface draws: the node itself, or the one up to 8 single-inlet hops upstream (a Display's source). */
export function controlsTarget(nodeId: string): string | null {
  const editor = getOwningEditor(nodeId);
  if (!editor) return null;
  let cur = editor.getNode(nodeId);
  for (let hops = 0; cur && hops <= MAX_WALK; hops++) {
    if (cur instanceof ControlsNode) return cur.id;
    const incoming = editor.getConnections().filter((c) => c.target === cur!.id);
    if (incoming.length !== 1) return null;
    cur = editor.getNode(incoming[0].source);
  }
  return null;
}

/** A click on a control, wherever it is drawn: the card's own picks change, and everything after it recomputes. */
export async function applyControlAction(controlsId: string, a: ControlAction): Promise<ChartValue | null> {
  const node = getOwningEditor(controlsId)?.getNode(controlsId);
  if (!(node instanceof ControlsNode)) return null;
  if (a.reset) node.resetNumbers();
  else if (a.number !== undefined) node.setNumber(a.id, { value: a.number ?? undefined });
  else node.controlList = node.controlList.map((c) => {
    if (a.clear) return c.kind === "filter" ? { ...c, picked: undefined, query: undefined, from: undefined, to: undefined } : c;
    if (String(c.id) !== String(a.id)) return c;
    const next = { ...c };
    if (a.picked !== undefined) next.picked = a.picked.length ? [...a.picked] : undefined;
    if (a.query !== undefined) next.query = a.query || undefined;
    if (a.range) { next.from = a.range[0] ?? undefined; next.to = a.range[1] ?? undefined; }
    return next;
  });
  await processGraph(controlsId);
  const v = node.cachedChart;
  return v && "__chart" in v ? v : null;
}
