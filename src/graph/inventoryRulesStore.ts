// [[A1]] visualGraphCalculator (module-singleton store, storeKit)
import { createValueStore } from "./storeKit";
import type { InventorySimulatorNode } from "./nodeClasses";

interface InventoryRulesState {
  node: InventorySimulatorNode;
  title: string;
  accent?: string;
}

/** Inventory Simulator's rules popup, open on one card (tree/specs/canvas/config-popups.md). The card listens to its
 *  version too, so an edit there redraws the card's list of rules. */
export const inventoryRules = createValueStore<InventoryRulesState>();
