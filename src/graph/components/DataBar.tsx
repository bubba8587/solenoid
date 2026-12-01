// [[components#The design system]] (DESIGN.md § Quiet Accent)
import type { ReactNode } from "react";
import { barSpan, type BarScale } from "../dataBar";
import { useSeriesColors } from "./seriesColors";
import "./DataBar.css";

/** A number cell as a bar on its column's scale, the value as the column formats it laid over it. A blank keeps its
 *  text alone; zero shows only the zero line. Positive bars take the palette's first slot, negative ones its second. */
export function DataBar({ value, scale, children }: { value: unknown; scale: BarScale; children: ReactNode }) {
  const palette = useSeriesColors();
  if (typeof value !== "number" || !Number.isFinite(value)) return <>{children}</>;
  const s = barSpan(value, scale);
  const hue = s.negative ? palette[1] ?? palette[0] : palette[0];
  return (
    <span className="sol-databar">
      <span className="sol-databar__fill" style={{ left: `${s.left}%`, width: `${s.width}%`, background: `color-mix(in srgb, ${hue} 38%, transparent)` }} />
      {s.zero > 0 && s.zero < 100 && <span className="sol-databar__zero" style={{ left: `${s.zero}%` }} />}
      <span className="sol-databar__text">{children}</span>
    </span>
  );
}
