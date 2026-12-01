// [[A1]] visualGraphCalculator (module-singleton store, storeKit)
import { createValueStore } from "./storeKit";
import type { ControlsNode } from "./nodeClasses";

interface ControlsEditorState {
  node: ControlsNode;
  title: string;
  accent?: string;
}

/** The Controls card's Edit Controls popup, open on one card ([[controls]]). */
export const controlsEditor = createValueStore<ControlsEditorState>();
