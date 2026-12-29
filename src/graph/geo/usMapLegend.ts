// [[C100]] chartIsAValue: the US Map legend's height, apart from the outlines so a card can size itself without loading them.
import type { UsMapPayload } from "../chartValue";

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

/** The lines a legend may take of a figure: a quarter of its height on a card, as every chart's does, and up to half
 *  where the figure is wide enough to read (Expand, a big dashboard box). */
export const legendMaxLines = (width: number, height: number, fscale = 1): number =>
  Math.max(1, Math.floor(height / (width >= 480 ? 2 : 4) / (LEGEND_H * fscale)));

/** The legend at `width` in at most `maxLines`: the lines it wraps onto and how many entries they hold, with room for
 *  "+12 more" after them where some are left out. An entry is a swatch, a gap and its label at about 5.6 px a
 *  character; a numeric color scale takes a line of its own. */
export function legendFit(p: LegendSource, width: number, fscale = 1, maxLines = Infinity): { lines: number; shown: number } {
  const entries = legendEntries(p);
  const scale = p.cRange ? 1 : 0;
  if (entries.length === 0) return { lines: scale, shown: 0 };
  const room = Math.max(1, maxLines - scale);
  const size = (text: string) => (text.length * 5.6 + 18) * fscale;
  const wrap = (count: number): number => {
    let lines = 1, x = 0;
    const put = (w: number) => { if (x > 0 && x + w > width) { lines++; x = 0; } x += w; };
    for (const e of entries.slice(0, count)) put(size(e.label || "(blank)"));
    if (count < entries.length) put(size(`+${entries.length - count} more`));
    return lines;
  };
  let shown = entries.length;
  while (shown > 0 && wrap(shown) > room) shown--;
  return { lines: scale + wrap(shown), shown };
}
