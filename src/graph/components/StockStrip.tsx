// tree/specs/computation/inventory-pack.md § The card: stock over the run, the reorder point dashed, the periods that ran short in red.
import { ACCENT, PLOT_H, Strip, WASH, type Pts } from "./probabilityPlot";

const PAD = 14;
const W = 312;

export function StockStrip({ per, stock, short, point }: { per: string; stock: Pts; short: Pts; point: number | null }) {
  const ys = (stock ?? []).map((v) => v ?? 0);
  if (ys.length === 0 || point == null) return null;
  let top = Math.max(point, 0), low = 0;
  for (const y of ys) { top = Math.max(top, y); low = Math.min(low, y); }
  const span = top - low || 1;
  const y = (v: number) => PAD + ((top - v) / span) * (PLOT_H - PAD - 6);
  const step = W / ys.length;
  // Each period is a flat step at the stock it ended on.
  let line = "";
  ys.forEach((v, i) => { line += `${i ? "L" : "M"}${(i * step).toFixed(1)},${y(v).toFixed(1)} L${((i + 1) * step).toFixed(1)},${y(v).toFixed(1)} `; });
  const zero = y(0).toFixed(1);
  return (
    <Strip width={W} title={`Stock left at the end of each ${per}. Red marks when you ran out. The dashed line is the reorder point, which also counts what's on the way.`} overlay={
      <span style={{ position: "absolute", left: 6, top: 2, fontSize: 9.5, lineHeight: "12px", color: "var(--text-muted)", pointerEvents: "none" }}>Stock left</span>
    }>
      <path d={`${line}L${W},${zero} L0,${zero} Z`} fill={WASH} />
      {(short ?? []).map((s, i) => (s ? (
        <rect key={i} x={i * step} y={0} width={Math.max(1.5, step)} height={PLOT_H} fill="var(--sol-error)" opacity={0.55} />
      ) : null))}
      <path d={line} fill="none" stroke={ACCENT} strokeWidth={1.25} />
      <line x1={0} x2={W} y1={y(point)} y2={y(point)} stroke="var(--text)" strokeWidth={1} strokeDasharray="3 2" />
    </Strip>
  );
}
