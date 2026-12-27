// [[C100]] chartIsAValue; how a slider or a dial on the Controls panel moves ([[controls#Numbers]]).
import { clamp } from "../nodes/mathUtils";

/** How far round a dial goes, in degrees, the gap centered at its foot. */
export const DIAL_SWEEP = 270;

/** The decimals a step is written with, so a snapped number carries none of the arithmetic's own. */
function decimalsOf(n: number): number {
  if (n === 0) return 0;
  for (let d = 0; d < 20; d++) {
    const x = n * 10 ** d;
    if (Math.round(x) !== 0 && Math.abs(x - Math.round(x)) < 1e-6 * Math.abs(x)) return d;
  }
  return 20;
}

/** The nearest step from `min`, inside the range. Both ends are always reachable, whether or not the steps land on them. */
export function snapNumber(v: number, min: number, max: number, step: number): number {
  if (v >= max) return max;
  if (v <= min) return min;
  const at = min + Math.round((v - min) / step) * step;
  return clamp(Number(at.toFixed(Math.max(decimalsOf(step), decimalsOf(min)))), min, max);
}

/** Where a key takes a number: an arrow one step (ten with Shift), Page Up and Down ten, Home and End the ends. Null for
 *  any other key. */
export function stepNumber(key: string, v: number, min: number, max: number, step: number, big: boolean): number | null {
  const by = big ? 10 : 1;
  switch (key) {
    case "ArrowRight": case "ArrowUp": return snapNumber(v + by * step, min, max, step);
    case "ArrowLeft": case "ArrowDown": return snapNumber(v - by * step, min, max, step);
    case "PageUp": return snapNumber(v + 10 * step, min, max, step);
    case "PageDown": return snapNumber(v - 10 * step, min, max, step);
    case "Home": return min;
    case "End": return max;
    default: return null;
  }
}

export const dialShare = (v: number, min: number, max: number): number => (max > min ? clamp((v - min) / (max - min), 0, 1) : 0);

/** The share of the sweep a pointer points at from the dial's center (`dy` down). In the gap it takes the nearer end, and
 *  a turn already under way (`last`) stays at the end it reached rather than crossing to the other. */
export function dialAngle(dx: number, dy: number, last: number | null): number | null {
  if (Math.hypot(dx, dy) < 3) return null;
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const share = clamp(deg / DIAL_SWEEP + 0.5, 0, 1);
  if (last !== null && Math.abs(share - last) > 0.6) return last > 0.5 ? 1 : 0;
  return share;
}

/** The arc between two shares of the sweep, clockwise from the lower left. */
export function dialArc(cx: number, cy: number, r: number, from: number, to: number): string {
  const at = (s: number) => { const a = ((s - 0.5) * DIAL_SWEEP * Math.PI) / 180; return `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`; };
  return `M ${at(from)} A ${r} ${r} 0 ${(to - from) * DIAL_SWEEP > 180 ? 1 : 0} 1 ${at(to)}`;
}
