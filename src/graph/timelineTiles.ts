// [[B19]] spreadsheetHabits, [[controls#The Timeline card]]
import type { TimelineGranularity } from "./nodes/control";
import { serialToJsDate, jsDateToSerial, formatDateSerial, DEFAULT_DATE_FORMAT } from "./nodes/date";

export interface PeriodTile {
  key: string;
  label: string;
  group: string;
  start: number;
  end: number;
}

/** The most tiles the strip draws, whatever the period: two years of days. */
export const MAX_TILES = 730;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Months in a period; none for Day, which counts days. */
const SPAN: Record<Exclude<TimelineGranularity, "day">, number> = { month: 1, quarter: 3, year: 12 };
const LONGER: { value: TimelineGranularity; label: string }[] = [
  { value: "month", label: "Month" }, { value: "quarter", label: "Quarter" }, { value: "year", label: "Year" },
];

const monthStart = (month: number): number =>
  Math.floor(jsDateToSerial(new Date(Date.UTC(Math.floor(month / 12), month % 12, 1))));

/** A date's month, counted from year 0. */
const monthOf = (serial: number): number => {
  const d = serialToJsDate(serial);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

/** The first period and how many there are from it to the last. */
function periods(lo: number, hi: number, granularity: TimelineGranularity): { first: number; count: number } {
  if (granularity === "day") return { first: lo, count: hi - lo + 1 };
  const span = SPAN[granularity];
  const first = Math.floor(monthOf(lo) / span);
  return { first, count: Math.floor(monthOf(hi) / span) - first + 1 };
}

/** The strip's tiles from the column's first date to its last, or the sentence it shows when they are too many. */
export function buildTiles(minSerial: number, maxSerial: number, granularity: TimelineGranularity): { tiles: PeriodTile[]; refusal?: string } {
  const lo = Math.floor(minSerial), hi = Math.floor(maxSerial);
  const { first, count } = periods(lo, hi, granularity);
  if (count > MAX_TILES) {
    const fits = LONGER.filter((g) => periods(lo, hi, g.value).count <= MAX_TILES).map((g) => g.label);
    const date = (s: number) => formatDateSerial(s, DEFAULT_DATE_FORMAT);
    return {
      tiles: [],
      refusal: fits.length > 0
        ? `Too many ${granularity}s to show. Switch to ${fits.length > 1 ? `${fits.slice(0, -1).join(", ")} or ` : ""}${fits[fits.length - 1]}`
        : `The dates run from ${date(lo)} to ${date(hi)}, too long to show. Check the column for a stray date`,
    };
  }
  return {
    tiles: Array.from({ length: count }, (_, i): PeriodTile => {
      const at = first + i;
      if (granularity === "day") {
        const d = serialToJsDate(at);
        return { key: `${at}`, label: String(d.getUTCDate()), group: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`, start: at, end: at + 0.99999 };
      }
      const span = SPAN[granularity];
      const month = at * span;
      const year = String(Math.floor(month / 12));
      return {
        key: `${granularity}-${at}`,
        label: granularity === "year" ? year : granularity === "quarter" ? `Q${(at % 4) + 1}` : MONTHS[month % 12],
        group: granularity === "year" ? "" : year,
        start: monthStart(month),
        end: monthStart(month + span) - 1 + 0.99999,
      };
    }),
  };
}
