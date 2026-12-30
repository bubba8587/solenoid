// [[C100]] chartIsAValue: the US Map legend's height, apart from the outlines so a card can size itself without loading them.
import type { UsMapPayload } from "../chartValue";
import { legendFit } from "../components/figureRoom";

type LegendSource = Pick<UsMapPayload, "cCats" | "cRange" | "groups" | "symbolCats">;

/** The legend's entries: the color categories (the pins', or the layers' groups), then the shapes. */
export function legendEntries(p: LegendSource): { label: string; kind: "color" | "shape"; index: number }[] {
  const colors = p.cCats ?? p.groups ?? [];
  return [
    ...colors.map((label, index) => ({ label, kind: "color" as const, index })),
    ...(p.symbolCats ?? []).map((label, index) => ({ label, kind: "shape" as const, index })),
  ];
}

/** A legend line's height at scale 1. */
export const LEGEND_H = 16;

/** The legend at `width` in at most `maxLines`: the lines it wraps onto and how many entries they hold, the rest behind
 *  its button. A numeric color scale takes a line of its own. */
export function mapLegendFit(p: LegendSource, width: number, fscale = 1, maxLines = Infinity): { lines: number; shown: number } {
  const names = legendEntries(p).map((e) => e.label || "(blank)");
  const scale = p.cRange ? 1 : 0;
  if (names.length === 0) return { lines: scale, shown: 0 };
  const fit = legendFit(names, width, { char: 5.6 * fscale, pad: 10 * fscale, gap: 8 }, Math.max(1, maxLines - scale));
  return { lines: scale + fit.rows, shown: fit.shown };
}
