// [[A1]] visualGraphCalculator (module-singleton store, storeKit); the World surface, open on one card.
import { createNotifier } from "./storeKit";
import { registerNodeForget, registerNodeForgetAll } from "./nodeStoreRegistry";
import { isGraphRebuilding } from "./process";
import { nodeNameStore } from "./nodeNameStore";

let _nodeId: string | null = null;
/** The card's addressable name, which finds it again after an undo reloads the graph under new ids, as the Dashboard's does. */
let _name: string | undefined;
const { notify, subscribe, version } = createNotifier();

export const worldSurfaceStore = {
  version,
  subscribe,
  openNodeId: (): string | null => (_name ? nodeNameStore.byName(_name) : undefined) ?? _nodeId,
  open(nodeId: string) {
    if (_nodeId === nodeId) return;
    _nodeId = nodeId;
    _name = nodeNameStore.get(nodeId);
    notify();
  },
  close() {
    if (_nodeId === null) return;
    _nodeId = null;
    _name = undefined;
    notify();
  },
};

registerNodeForget((id) => { if (id === worldSurfaceStore.openNodeId() && !isGraphRebuilding()) worldSurfaceStore.close(); });
registerNodeForgetAll(() => { if (!isGraphRebuilding()) worldSurfaceStore.close(); });
