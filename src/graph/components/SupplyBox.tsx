// tree/specs/computation/distribution-pack.md § The colors: a status as a box, a cell, a slice of a bar or a legend's swatch.
import { LATE, supplyPaint } from "./supplyStatus";

/** The border sits inside the box, so neighbors never touch and nothing is cut off at a drawing's edge. */
export function SupplyBox({ status, mode, x, y, width, height, rx, edge = 2, hover = false }: {
  status: number; mode: "dark" | "light"; x: number; y: number; width: number; height: number; rx: number; edge?: number; hover?: boolean;
}) {
  const paint = supplyPaint(status, mode);
  const stroke = hover ? "var(--text)" : paint.edge;
  // Late is filled already, so its border is only an outline.
  const w = stroke ? Math.min(paint.edge && status !== LATE ? edge : Math.min(edge, 1.5), width / 2, height / 2) : 0;
  return (
    <rect x={x + w / 2} y={y + w / 2} width={Math.max(0, width - w)} height={Math.max(0, height - w)} rx={Math.max(0, rx - w / 2)}
      fill={paint.fill} stroke={stroke ?? "none"} strokeWidth={w} />
  );
}
