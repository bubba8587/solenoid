// [[components#The design system]] (DESIGN.md § Quiet Accent)
import { useSeriesColors } from "./seriesColors";
import "./CategoryChip.css";
import { headerBand } from "../appTheme";

/** The shared chart palette slot at `index` (first-appearance order, categoryColor.ts), so a value is the same color in a column and a chart.
 *  Tinted like a card's header band (`--header-tint` toward `--surface`, ink at `--mix-ink`), opaque and borderless. */
export function CategoryChip({ value, index, hue: given }: { value: string; index: number; hue?: string }) {
  const palette = useSeriesColors();
  const hue = given ?? palette[index % palette.length] ?? palette[0];
  return (
    <span
      className="solenoid-category-chip"
      title={value}
      style={{
        background: hue.startsWith("#") ? headerBand(hue) : `color-mix(in srgb, ${hue} var(--header-tint), var(--surface))`,
        color: `color-mix(in srgb, ${hue} var(--mix-ink, 55%), var(--text))`,
      }}
    >
      {value === "" ? "—" : value}
    </span>
  );
}
