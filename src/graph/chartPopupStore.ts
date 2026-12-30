// [[C100]] chartIsAValue
import { createValueStore } from "./storeKit";
import type { ChartShape } from "./components/chartView";
import type { ChartOptions } from "./nodes/chartOptions";
import type { ChartValue } from "./chartValue";

interface ChartPopupState {
  title: string;
  /** When set, the series fields below are ignored. */
  value?: ChartValue;
  op?: ChartShape;
  axes?: boolean;
  series?: { i: number; v: number }[];
  labels?: (string | number)[];
  opts?: ChartOptions;
  signColors?: { pos: string; neg: string };
  accent?: string;
  pinNodeId?: string;
  /** The levels drilled through to get here, the whole figure first: each one's name and figure. */
  trail?: { label: string; value: ChartValue }[];
}

export const chartPopup = createValueStore<ChartPopupState>();
