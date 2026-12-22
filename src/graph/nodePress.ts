// [[A1]] visualGraphCalculator

/** Whether a card keeps a press on `target` from reaching the canvas's node drag. The drag starts on mousedown, so a
 *  button keeps its pointerdown: a hold (the type buttons) or a sweep (Timeline) starts on it. */
export function cardStopsPress(type: "pointerdown" | "mousedown", target: Element | null): boolean {
  if (!target) return false;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || (target as HTMLElement).isContentEditable) return true;
  // The chevron's press must reach the header drag.
  return type === "mousedown" && !!target.closest("button:not(.solenoid-node__chevron)");
}
