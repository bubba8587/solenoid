// [[C100]] chartIsAValue: the US Map legend's height, apart from the outlines so a card can size itself without loading them.
import type { UsMapPayload } from "../chartValue";
import type { ChartOptions } from "../nodes/chartOptions";
import { legendFit } from "../components/figureRoom";
import { textWidth } from "../components/textWidth";
import { LEGEND_GAP, SCALE_H, legendSide, scaleWidth, type LegendSide } from "../components/SeriesLegend";
import { formatScalar } from "../components/format";

type LegendSource = Pick<UsMapPayload, "cCats" | "cRange" | "groups" | "symbolCats">;
type MapSource = LegendSource & Pick<UsMapPayload, "names" | "scope">;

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
  const fit = legendFit(names, width, { width: (t) => textWidth(t, 9 * fscale), pad: 10 * fscale, gap: 8 }, Math.max(1, maxLines - scale));
  return { lines: scale + fit.rows, shown: fit.shown };
}

/** The map's height for its width. */
export const mapShape = (p: Pick<UsMapPayload, "scope">): number => (p.scope === "all50" ? 0.63 : 0.6);

export function mapLegendSide(p: MapSource, options: Pick<ChartOptions, "legend_pos">, figure: number, fscale = 1): LegendSide {
  const scale = p.cRange ? scaleWidth([p.names.c ?? "", formatScalar(p.cRange[0]), formatScalar(p.cRange[1])], fscale) : 0;
  return legendSide(options.legend_pos, legendEntries(p).map((e) => e.label || "(blank)"), figure, fscale, {
    scale, rows: Math.max(1, Math.floor((figure * mapShape(p) - (scale ? SCALE_H : 0)) / (LEGEND_H * fscale))),
  });
}

/** The height a card gives the map and its legend. Beside the legend the map is narrower, so it is shorter too. */
export function mapCardHeight(p: MapSource, options: Pick<ChartOptions, "legend_pos">, width: number): number {
  const side = mapLegendSide(p, options, width);
  if (side.aside) return Math.max(Math.round((width - side.width - LEGEND_GAP) * mapShape(p)), p.cRange ? SCALE_H : 0);
  const map = Math.round(width * mapShape(p));
  // The legend is a quarter of the figure at most, so a third of the map above it.
  const lines = mapLegendFit(p, width, 1, Math.max(1, Math.floor(map / 3 / LEGEND_H))).lines;
  return map + (lines ? lines * LEGEND_H + LEGEND_GAP : 0);
}
