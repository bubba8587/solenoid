// [[C100]] chartIsAValue; tree/specs/computation/distribution-pack.md § The colors: where an item is, as a color. Gold is buying and blue is
// sending, strong while it waits on you and faint once it's moving; green is done, and red is late,
// faint while it can still make it.
import { resolveColor, themeAccent } from "../palette";

/** As the core numbers them, the furthest from done first (`nodes/distribution_plan.rs`). */
export const SUPPLY_STATUSES = ["Late", "At risk", "To order", "On order", "To send", "On the way", "On site"] as const;
export const LATE = 0;
export const ON_SITE = 6;
/** An outline too, so late never rests on telling red from gold. */
export const LATE_EDGE = "color-mix(in srgb, var(--sol-error) 55%, var(--text))";

export function supplyFill(status: number, mode: "dark" | "light"): string {
  const wash = (color: string, share: number) => `color-mix(in srgb, ${color} ${share}%, var(--surface))`;
  const blue = themeAccent(resolveColor("blue"), mode);
  switch (status) {
    case LATE: return wash("var(--sol-error)", 72);
    case 1: return wash("var(--sol-error)", 40);
    case 2: return wash("var(--sol-warn)", 68);
    case 3: return wash("var(--sol-warn)", 30);
    case 4: return wash(blue, 66);
    case 5: return wash(blue, 34);
    default: return wash("var(--sol-ok)", 50);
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
