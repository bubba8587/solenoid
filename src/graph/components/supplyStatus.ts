// [[C100]] chartIsAValue; tree/specs/computation/distribution-pack.md § The colors: where an item is, as a color. Gold is buying and blue is
// sending, filled while it waits on you and a border once it's moving; green is done, and red is late,
// a border while it can still make it.
import { resolveColor, themeAccent } from "../palette";

/** As the core numbers them, the furthest from done first (`nodes/distribution_plan.rs`). */
export const SUPPLY_STATUSES = ["Late", "At risk", "To order", "On order", "To send", "On the way", "On site"] as const;
export const LATE = 0;
export const ON_SITE = 6;
/** An outline too, so late never rests on telling red from gold. */
const LATE_EDGE = "color-mix(in srgb, var(--sol-error) 55%, var(--text))";

/** A status' fill, and its border where it has one. */
export function supplyPaint(status: number, mode: "dark" | "light"): { fill: string; edge: string | null } {
  const wash = (color: string, share: number) => `color-mix(in srgb, ${color} ${share}%, var(--surface))`;
  const blue = themeAccent(resolveColor("blue"), mode);
  switch (status) {
    case LATE: return { fill: wash("var(--sol-error)", 72), edge: LATE_EDGE };
    case 1: return { fill: wash("var(--sol-error)", 10), edge: wash("var(--sol-error)", 72) };
    case 2: return { fill: wash("var(--sol-warn)", 68), edge: null };
    case 3: return { fill: wash("var(--sol-warn)", 8), edge: wash("var(--sol-warn)", 68) };
    case 4: return { fill: wash(blue, 66), edge: null };
    case 5: return { fill: wash(blue, 10), edge: wash(blue, 66) };
    default: return { fill: wash("var(--sol-ok)", 50), edge: null };
  }
}

/** A day as a location's row shows it, with its year where the days span more than one. */
export function shortDay(serial: number, withYear: boolean): string {
  const d = new Date(Math.round((serial - 25569) * 86_400_000));
  const text = `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`;
  return withYear ? `${text} ${d.getUTCFullYear()}` : text;
}

export function spansYears(days: readonly (number | null)[]): boolean {
  const years = new Set(days.filter((d): d is number => d !== null).map((d) => new Date((d - 25569) * 86_400_000).getUTCFullYear()));
  return years.size > 1;
}
