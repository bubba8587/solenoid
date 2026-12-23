// tree/specs/computation/distribution-pack.md § Distribution Plan: the soonest locations still missing something, each a bar of
// its items split by where they are.
import { useSyncExternalStore } from "react";
import { appThemeStore } from "../appTheme";
import { MUTED_WASH, stripStyle } from "./probabilityPlot";
import { SupplyBox } from "./SupplyBox";
import { ON_SITE, SUPPLY_STATUSES, shortDay } from "./supplyStatus";

const W = 312;
const ROW = 17;
const PAD = 5;
const NAME_W = 100;
const DATE_W = 42;
const TOTAL_W = 36;
const BAR_W = W - NAME_W - DATE_W - TOTAL_W - 14;

export function LocationBars({ names, dates, counts }: {
  names: string[] | null; dates: Array<number | null> | null; counts: number[] | null;
}) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const mode = appThemeStore.getMode();
  if (!names?.length || !dates || !counts) return null;
  const height = names.length * ROW + PAD * 2;
  const x0 = NAME_W + DATE_W + 6;
  return (
    <div
      style={{ ...stripStyle, width: W, height }}
      title="The next locations still missing something. Each bar is that location's items: green is on site, blue is to send, gold is to order and red is late. A border alone is one already moving: on the way, on order, or at risk of being late."
    >
      <svg width={W - 2} height={height - 2} style={{ display: "block" }}>
        {names.map((name, i) => {
          const y = PAD + i * ROW;
          const n = SUPPLY_STATUSES.map((_, s) => counts[i * SUPPLY_STATUSES.length + s] ?? 0);
          const all = n.reduce((a, b) => a + b, 0) || 1;
          let x = x0;
          return (
            <g key={i}>
              <text x={6} y={y + 11.5} fontSize={10.5} fill="var(--text)">{name.length > 16 ? `${name.slice(0, 15)}…` : name}</text>
              {dates[i] != null && <text x={x0 - 6} y={y + 11.5} fontSize={10} textAnchor="end" fill="var(--text-muted)">{shortDay(dates[i]!, false)}</text>}
              <rect x={x0} y={y + 3.5} width={BAR_W} height={9} rx={2} fill={MUTED_WASH} />
              {[6, 5, 4, 3, 2, 1, 0].filter((s) => n[s]! > 0).map((s) => {
                const w = (n[s]! / all) * BAR_W, at = x;
                x += w;
                return <SupplyBox key={s} status={s} mode={mode} x={at + 0.5} y={y + 3.5} width={Math.max(1, w - 1)} height={9} rx={2} edge={1.5} />;
              })}
              <text x={W - 8} y={y + 11.5} fontSize={10.5} textAnchor="end" fill="var(--text-muted)">{`${n[ON_SITE]}/${all}`}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
