// [[A1]] visualGraphCalculator, [[pinned-cards]]
import { ConduitNode, FormatControllerNode } from "./nodeClasses";
import { pinStore } from "./pinStore";

/** Every card but the two that are part of the wiring: a Conduit and a Format Controller. */
export const canPin = (node: object): boolean => !(node instanceof ConduitNode) && !(node instanceof FormatControllerNode);

/** Pins every one of `nodes` that can be; when all are pinned already, unpins them. False when none can be. */
export function togglePins(nodes: ReadonlyArray<{ id: string }>): boolean {
  const ids = nodes.filter(canPin).map((n) => n.id);
  if (ids.length === 0) return false;
  pinStore.set(ids, ids.some((id) => !pinStore.has(id)));
  return true;
}
