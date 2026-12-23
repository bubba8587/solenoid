// [[A1]] visualGraphCalculator (module-singleton store, storeKit)
import { createValueStore } from "./storeKit";
import type { TableColumnsCard } from "./components/TableColumnsPopup";

interface TableColumnsState {
  node: TableColumnsCard;
  title: string;
  accent?: string;
}

/** The columns popup, open on one card (tree/specs/canvas/config-popups.md § The columns popup). The card listens to
 *  its version too, so a pick there redraws the card's list of columns. */
export const tableColumns = createValueStore<TableColumnsState>();
