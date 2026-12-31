// [[A1]] visualGraphCalculator (module-singleton store, storeKit), [[pinned-cards]]

import { createNotifier, createToggleStore } from "./storeKit";
import { registerNodeForget, registerNodeForgetAll } from "./nodeStoreRegistry";

/** A pinned card. */
export interface Pin {
  nodeId: string;
}

let _pins: Pin[] = [];
const { notify, subscribe, version } = createNotifier();

export const pinStore = {
  list: (): readonly Pin[] => _pins,
  has: (nodeId: string): boolean => _pins.some((p) => p.nodeId === nodeId),

  toggle(nodeId: string): void {
    pinStore.set([nodeId], !pinStore.has(nodeId));
  },

  /** Pins or unpins several cards as one change. */
  set(nodeIds: readonly string[], pinned: boolean): void {
    const next = pinned
      ? [..._pins, ...nodeIds.filter((id) => !pinStore.has(id)).map((nodeId) => ({ nodeId }))]
      : _pins.filter((p) => !nodeIds.includes(p.nodeId));
    if (next.length === _pins.length) return;
    _pins = next;
    notify();
  },

  remove(nodeId: string): void {
    pinStore.set([nodeId], false);
  },

  clear(): void {
    if (_pins.length > 0) { _pins = []; notify(); }
  },

  serialize: (): Pin[] => _pins.map((p) => ({ ...p })),

  /** Adds loaded pins to the current ones. */
  merge(pins: Pin[]): void {
    pinStore.set(pins.map((p) => p.nodeId), true);
  },

  subscribe,
  version,
};

/** The overlay of every pinned card (`PinSwitcher.tsx`). */
export const pinSwitcher = createToggleStore();

registerNodeForget((nodeId) => pinStore.remove(nodeId));
registerNodeForgetAll(() => pinStore.clear());
