// [[C100]] chartIsAValue; tree/specs/computation/distribution-pack.md § Location Board
import { useState, useSyncExternalStore } from "react";
import type { LocationBoardPayload } from "../chartValue";
import { appThemeStore } from "../appTheme";
import { boardLayout, clip } from "./locationBoardLayout";
import { LATE, ON_SITE, SUPPLY_STATUSES, shortDay, spansYears, supplyFill } from "./supplyStatus";

const whole = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : String(Math.round(n * 100) / 100));
const short = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : whole(n));

/** An outline too, so late never rests on telling red from gold. */
const LATE_EDGE = "color-mix(in srgb, var(--sol-error) 55%, var(--text))";

export function LocationBoardView({ payload: p, width: W, height: H, fscale = 1 }: {
  payload: LocationBoardPayload; width: number; height: number; fscale?: number;
}) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const mode = appThemeStore.getMode();
  const [hover, setHover] = useState<{ r: number; i: number } | null>(null);
  if (!p.locations.length || W <= 0 || H <= 0) return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;

  const used = SUPPLY_STATUSES.map((_, s) => s).filter((s) => p.status.some((row) => row.includes(s)));
  const years = spansYears(p.due);
  const L = boardLayout({ locations: p.locations, items: p.items, years, legend: used.map((s) => SUPPLY_STATUSES[s]!), W, H, fscale });
  const { fs, rowH, x0, cellW } = L;
  const hidden = (p.totalLocations ?? p.locations.length) - L.rows;
  const rows = p.locations.slice(0, L.rows);
  const gridW = L.bars ? cellW : cellW * p.items.length;
  const text = 10 * fs;
  const mid = (r: number) => L.headerH + r * rowH + rowH / 2 + text * 0.35;

  const missing = (r: number, i: number) => Math.max(0, (p.need[r]?.[i] ?? 0) - (p.have[r]?.[i] ?? 0));
  const counts = (r: number) => SUPPLY_STATUSES.map((_, s) => (p.status[r] ?? []).filter((x) => x === s).length);

  const cell = (r: number, i: number) => {
    const s = p.status[r]?.[i];
    const x = x0 + i * cellW, y = L.headerH + r * rowH;
    if (s === null || s === undefined) return <circle key={i} cx={x + cellW / 2} cy={y + rowH / 2} r={1} fill="var(--text-dim)" opacity={0.6} />;
    const count = short(missing(r, i));
    const size = Math.min(text, rowH * 0.62, (cellW - 5) / (count.length * 0.6));
    const cx = x + cellW / 2, cy = y + rowH / 2, k = Math.min(4 * fs, rowH * 0.2);
    return (
      <g key={i} onPointerEnter={() => setHover({ r, i })} onPointerLeave={() => setHover(null)}>
        <rect x={x} y={y} width={cellW} height={rowH} fill="transparent" />
        <rect x={x + 1} y={y + 1} width={cellW - 2} height={rowH - 2} rx={Math.min(4, rowH / 5)} fill={supplyFill(s, mode)}
          stroke={hover?.r === r && hover.i === i ? "var(--text)" : s === LATE ? LATE_EDGE : "none"} strokeWidth={s === LATE ? 1.5 : 1} />
        {s === ON_SITE
          ? <path d={`M${cx - k},${cy} l${k * 0.75},${k * 0.75} l${k * 1.35},${-k * 1.6}`} fill="none" stroke="var(--text)" strokeWidth={1.5 * fs} strokeLinecap="round" strokeLinejoin="round" />
          : size >= 6.5 * fs
            ? <text x={cx} y={cy + size * 0.35} fontSize={size} fontWeight={600} textAnchor="middle" fill="var(--text)">{count}</text> : null}
      </g>
    );
  };

  const bar = (r: number) => {
    const n = counts(r), all = n.reduce((a, b) => a + b, 0) || 1;
    let x = x0;
    // Done first, so every bar grows from the left.
    return [6, 5, 4, 3, 2, 1, 0].filter((s) => n[s]! > 0).map((s) => {
      const w = (n[s]! / all) * cellW;
      const at = x;
      x += w;
      return (
        <g key={s}>
          <title>{`${p.locations[r]}: ${n[s]} of ${all} items ${SUPPLY_STATUSES[s]!.toLowerCase()}`}</title>
          <rect x={at + 1} y={L.headerH + r * rowH + rowH * 0.18} width={Math.max(1, w - 2)} height={rowH * 0.64} rx={3} fill={supplyFill(s, mode)} />
        </g>
      );
    });
  };

  const tip = hover && p.status[hover.r]?.[hover.i] != null ? (() => {
    const { r, i } = hover, s = p.status[r]![i]!;
    const need = p.need[r]![i] ?? 0, have = p.have[r]![i] ?? 0;
    const due = p.due[r];
    return {
      head: `${p.items[i]}, ${p.locations[r]}`,
      body: s === ON_SITE ? `All ${whole(need)} on site` : `${whole(have)} of ${whole(need)} on site. ${SUPPLY_STATUSES[s]}: ${whole(need - have)}`,
      due: due == null ? null : `Needed by ${shortDay(due, true)}`,
      left: Math.max(0, Math.min(W - 170 * fs, x0 + i * cellW - 60 * fs)),
      top: L.headerH + (r + 1) * rowH + 3, above: L.headerH + (r + 1) * rowH + 52 * fs > H,
    };
  })() : null;

  let ly = L.headerH + (L.rows + (hidden > 0 ? 1 : 0)) * rowH + 6;
  return (
    <div style={{ position: "relative", width: W, height: H, margin: "0 auto" }}>
      <svg width={W} height={H} style={{ display: "block", fontFamily: "inherit" }} role="img" aria-label={`${p.locations.length} locations by ${p.items.length} items`}>
        {!L.bars && p.items.map((name, i) => {
          const cx = x0 + (i + 0.5) * cellW;
          return L.slant
            ? <text key={i} transform={`translate(${cx - 1},${L.headerH - 4}) rotate(-45)`} fontSize={text} fill={hover?.i === i ? "var(--text)" : "var(--text-muted)"}>
              <title>{name}</title>{clip(name, (L.headerH - 8 * fs) / 0.71, fs)}
            </text>
            : <text key={i} x={cx} y={L.headerH - 5} fontSize={text} textAnchor="middle" fill={hover?.i === i ? "var(--text)" : "var(--text-muted)"}>{name}</text>;
        })}
        {rows.map((name, r) => {
          const n = counts(r), all = n.reduce((a, b) => a + b, 0), due = p.due[r];
          return (
            <g key={r}>
              <text x={0} y={mid(r)} fontSize={text} fontWeight={600} fill="var(--text)"><title>{name}</title>{clip(name, L.nameW - 4, fs)}</text>
              {due != null && <text x={x0 - 7 * fs} y={mid(r)} fontSize={text * 0.92} textAnchor="end" fill={n[0] ? "color-mix(in srgb, var(--sol-error) 70%, var(--text))" : "var(--text-muted)"}>{shortDay(due, years)}</text>}
              {L.bars ? bar(r) : p.items.map((_, i) => cell(r, i))}
              <text x={x0 + gridW + 7 * fs} y={mid(r)} fontSize={text * 0.92} fill={n[ON_SITE] === all ? "var(--text)" : "var(--text-muted)"}>
                <title>{`${n[ON_SITE]} of ${all} items on site`}</title>{`${n[ON_SITE]}/${all}`}
              </text>
            </g>
          );
        })}
        {hidden > 0 && <text x={0} y={mid(L.rows)} fontSize={text * 0.92} fill="var(--text-muted)">{`+ ${hidden} more ${hidden === 1 ? "location" : "locations"}`}</text>}
        {L.legendRows.map((ids, k) => {
          let x = 0;
          const y = ly;
          ly += 15 * fs;
          return ids.map((id) => {
            const s = used[id]!, at = x, name = SUPPLY_STATUSES[s]!;
            const inset = s === LATE ? 0.5 : 0; // the outline stays inside the swatch: at x = 0 its outer half would be cut off
            x += name.length * 5.7 * fs + 24 * fs;
            return (
              <g key={`${k}-${id}`}>
                <rect x={at + inset} y={y + inset} width={10 * fs - 2 * inset} height={10 * fs - 2 * inset} rx={2.5} fill={supplyFill(s, mode)} stroke={s === LATE ? LATE_EDGE : "none"} />
                <text x={at + 14 * fs} y={y + 8.6 * fs} fontSize={text * 0.95} fill="var(--text-muted)">{name}</text>
              </g>
            );
          });
        })}
      </svg>
      {tip && (
        <div style={{
          position: "absolute", left: tip.left, ...(tip.above ? { bottom: H - tip.top + rowH + 6 } : { top: tip.top }), pointerEvents: "none", zIndex: 1,
          padding: "4px 8px", borderRadius: 6, background: "var(--surface-raised, var(--surface))", border: "1px solid var(--border-strong)",
          fontSize: 10.5 * fs, lineHeight: 1.4, color: "var(--text)", whiteSpace: "nowrap",
        }}>
          <div style={{ fontWeight: 600 }}>{tip.head}</div>
          <div>{tip.body}</div>
          {tip.due && <div style={{ color: "var(--text-muted)" }}>{tip.due}</div>}
        </div>
      )}
    </div>
  );
}
