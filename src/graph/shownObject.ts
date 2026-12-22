// [[canvas-interactions#Copy an object]], [[C28]] literalsIffEditable
// Which value each drawn object shows. Free of the canvas, so the Obsidian plugin's displays can carry it.
import type { ElemFamily } from "./valuePopup";

export interface ShownObject { value: unknown; elem?: ElemFamily }

const shownObjects = new WeakMap<Element, ShownObject>();

/** A ref for the element that shows `value`: the value itself, never the text drawn for it. */
export const objectRef = (value: unknown, elem?: ElemFamily) => (el: Element | null): void => { if (el) shownObjects.set(el, { value, elem }); };

export function shownObjectAt(target: EventTarget | null): ShownObject | undefined {
  if (typeof Element === "undefined" || !(target instanceof Element)) return undefined;
  const box = target.closest(".solenoid-node__display-value");
  const chip = target.closest(".solenoid-array-chip") ?? box?.querySelector(".solenoid-array-chip");
  return (chip ? shownObjects.get(chip) : undefined) ?? (box ? shownObjects.get(box) : undefined);
}
