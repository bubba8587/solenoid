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

/** How many lines the legend wraps onto at `width`: a swatch, a gap and the label at about 5.6 px a character, and a
 *  line of its own for a numeric color scale. */
export function legendLines(p: LegendSource, width: number, fscale = 1): number {
  const entries = legendEntries(p);
  let lines = p.cRange ? 1 : 0;
  if (entries.length === 0) return lines;
  lines++;
  let x = 0;
  for (const e of entries) {
    const w = (Math.max(1, (e.label || "(blank)").length) * 5.6 + 18) * fscale;
    if (x > 0 && x + w > width) { lines++; x = 0; }
    x += w;
  }
  return lines;
}
