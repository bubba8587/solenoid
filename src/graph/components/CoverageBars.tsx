// tree/specs/computation/inventory-pack.md § Reorder Planner: days of stock left per product, a tick where a delivery ordered
// today would arrive, red where the stock runs out first.
import { ACCENT, MUTED, MUTED_WASH, stripStyle } from "./probabilityPlot";

const W = 312;
const ROW = 17;
const PAD = 5;
const NAME_W = 104;
const DAYS_W = 34;
const BAR_W = W - NAME_W - DAYS_W - 14;

export function CoverageBars({ names, left, lead, status }: {
  names: string[] | null;
  left: Array<number | null> | null;
  lead: Array<number | null> | null;
  status: string[] | null;
}) {
  if (!names?.length || !left || !lead || !status) return null;
  // Twice the longest wait fills the bar, so a few slow sellers don't flatten the rest.
  const span = Math.max(1, ...lead.map((d) => d ?? 0)) * 2;
  const x = (days: number) => Math.min(1, Math.max(0, days) / span) * BAR_W;
  const height = names.length * ROW + PAD * 2;
  return (
    <div
      style={{ ...stripStyle, width: W, height }}
      title="Days of stock left, the most urgent products first. The tick is how long a delivery takes, and red means you'd run out before it arrives."
    >
      <svg width={W - 2} height={height - 2} style={{ display: "block" }}>
        {names.map((name, i) => {
          const y = PAD + i * ROW;
          const days = left[i] ?? 0;
          const urgent = status[i] === "Urgent order";
          const due = urgent || status[i] === "Order today";
          return (
            <g key={i}>
              <text x={6} y={y + 11.5} fontSize={10.5} fill="var(--text)">{name.length > 17 ? `${name.slice(0, 16)}…` : name}</text>
              <rect x={NAME_W + 6} y={y + 3.5} width={BAR_W} height={9} rx={2} fill={MUTED_WASH} />
              <rect x={NAME_W + 6} y={y + 3.5} width={Math.max(1.5, x(days))} height={9} rx={2}
                fill={urgent ? "var(--sol-error)" : due ? ACCENT : MUTED} opacity={due ? 0.9 : 0.5} />
              <line x1={NAME_W + 6 + x(lead[i] ?? 0)} x2={NAME_W + 6 + x(lead[i] ?? 0)} y1={y + 1.5} y2={y + 14.5} stroke="var(--text)" strokeWidth={1.25} />
              <text x={W - 8} y={y + 11.5} fontSize={10.5} textAnchor="end" fill={due ? "var(--text)" : "var(--text-muted)"}>{Math.floor(days)}d</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
