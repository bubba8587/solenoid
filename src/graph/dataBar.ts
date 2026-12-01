// [[C118]]
/** The span a column's bars share: its smallest and largest values, widened to take in zero, so every row's zero line
 *  sits at one place and a bar runs from it to its value. `null` with no finite value or no spread. */
export interface BarScale { lo: number; hi: number }

export function barScale(values: readonly unknown[]): BarScale | null {
  let lo = 0;
  let hi = 0;
  let any = false;
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    any = true;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return any && hi > lo ? { lo, hi } : null;
}

/** Where a value's bar sits, in percent of the cell: from zero to the value, either side. */
export function barSpan(v: number, s: BarScale): { left: number; width: number; zero: number; negative: boolean } {
  const span = s.hi - s.lo;
  const zero = ((0 - s.lo) / span) * 100;
  const at = ((v - s.lo) / span) * 100;
  return { left: Math.min(zero, at), width: Math.abs(at - zero), zero, negative: v < 0 };
}

/** The span a column's tints share: its own smallest and largest values. Crossing zero, the tints diverge from it. */
export function tintScale(values: readonly unknown[]): BarScale | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi > lo ? { lo, hi } : null;
}

/** How strongly a value tints its cell, 0 to 1, and which way: across the column's range, or out from zero when the
 *  column holds values either side of it, the farthest from zero full strength. */
export function tintOf(v: number, s: BarScale): { strength: number; negative: boolean } {
  if (s.lo < 0 && s.hi > 0) return { strength: Math.abs(v) / Math.max(-s.lo, s.hi), negative: v < 0 };
  return { strength: (v - s.lo) / (s.hi - s.lo), negative: false };
}

/** A column's scale under its mark: a bar's takes in zero, a tint's is the column's own range. */
export function markScale(mark: "bar" | "tint", values: readonly unknown[]): BarScale | null {
  return mark === "bar" ? barScale(values) : tintScale(values);
}
