// [[C100]] chartIsAValue
import type { ChartValue } from "../chartValue";
import { chartPopup } from "../chartPopupStore";
import { chipNoun } from "./ChartChip";

/** Opens a figure in the chart popup, from a button inside the figure. */
export function expandFigure(value: ChartValue, from: Element | null, hostId: string | null): void {
  const accent = (from?.closest(".solenoid-node") as HTMLElement | null)?.style.getPropertyValue("--node-accent")?.trim() || undefined;
  chartPopup.open({ title: value.options?.title?.trim() || value.title || chipNoun(value), value, accent, pinNodeId: hostId ?? undefined });
}
