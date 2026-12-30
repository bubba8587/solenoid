// [[C100]] chartIsAValue
import type { ChartValue } from "../chartValue";
import { chartPopup } from "../chartPopupStore";
import { chipNoun } from "./ChartChip";

/** Opens a figure in the chart popup, from a button inside the figure. */
export function expandFigure(value: ChartValue, from: Element | null, hostId: string | null): void {
  const accent = (from?.closest(".solenoid-node") as HTMLElement | null)?.style.getPropertyValue("--node-accent")?.trim() || undefined;
  chartPopup.open({ title: value.options?.title?.trim() || value.title || chipNoun(value), value, accent, pinNodeId: hostId ?? undefined });
}

/** Opens a combined piece's own figure, `value`, a level under `whole`: in the popup that shows it, or in a new one. */
export function drillFigure(whole: ChartValue, value: ChartValue, label: string, inPopup: boolean, from: Element | null, hostId: string | null): void {
  const open = inPopup ? chartPopup.get() : null;
  if (!open?.value) expandFigure(whole, from, hostId);
  const at = chartPopup.get();
  if (!at) return;
  const trail = at.trail ?? [{ label: at.title, value: at.value ?? whole }];
  chartPopup.open({ ...at, value, trail: [...trail, { label, value }] });
}

/** Back up the popup's trail to level `k`. */
export function drillBack(k: number): void {
  const at = chartPopup.get();
  if (!at?.trail?.[k]) return;
  chartPopup.open({ ...at, value: at.trail[k].value, trail: k > 0 ? at.trail.slice(0, k + 1) : undefined });
}
