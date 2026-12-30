// [[C100]] chartIsAValue; tree/specs/computation/distribution-pack.md § Location Board
import { useContext, useRef, useState, useSyncExternalStore } from "react";
import type { LocationBoardPayload } from "../chartValue";
import { appThemeStore } from "../appTheme";
import { boardLayout, NAME_PX, entryWidth } from "./locationBoardLayout";
import { fitText, textWidth } from "./textWidth";
import { useSeriesSpotlight } from "./chartCore";
import { COUNT_STRIP_H, FullFigure, LeftOutSlot } from "./figureRoom";
import { MoreButton, useLeftOut } from "./MoreButton";
import { SupplyBox } from "./SupplyBox";
import { ON_SITE, SUPPLY_STATUSES, shortDay, spansYears } from "./supplyStatus";

const FADED = 0.18;
/** A press on a name would start dragging the card. */
const hold = (e: { stopPropagation(): void }) => e.stopPropagation();

const whole = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : String(Math.round(n * 100) / 100));
const short = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : whole(n));

export function LocationBoardView({ payload: p, width: W, height: boxH, fscale = 1, onMore }: {
  payload: LocationBoardPayload; width: number; height: number; fscale?: number; onMore: (from: Element | null) => void;
}) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const mode = appThemeStore.getMode();
  const root = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ r: number; i: number } | null>(null);
  // One spotlight over the locations, the items and the statuses, in that order: a click keeps one and fades the rest.
  const nLoc = p.locations.length, nItem = p.items.length;
  const { on, pick } = useSeriesSpotlight([...p.locations.map((n) => `location ${n}`), ...p.items.map((n) => `item ${n}`), ...SUPPLY_STATUSES]);
  const used = SUPPLY_STATUSES.map((_, s) => s).filter((s) => p.status.some((row) => row.includes(s)));
  const years = spansYears(p.due);
  const lay = (height: number) => boardLayout({ locations: p.locations, items: p.items, years, legend: used.map((s) => SUPPLY_STATUSES[s]!), W, H: height, fscale });
  const beside = useContext(LeftOutSlot) !== null && !useContext(FullFigure);
  const draws = p.locations.length > 0 && W > 0 && boxH > 0;
  const strip = beside && draws && lay(boxH).rows < p.locations.length ? COUNT_STRIP_H : 0;
  const H = boxH - strip;
  const L = lay(Math.max(1, H));
  const told = useLeftOut(draws ? p.locations.length - L.rows : 0);
  if (!draws) return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;

  const { fs, rowH, x0, cellW } = L;
  const hidden = p.locations.length - L.rows;
  // Past the core's 400 the board has no rows to show.
  const beyond = !hidden && p.totalLocations && p.totalLocations > p.locations.length ? `First ${p.locations.length} of ${p.totalLocations} locations` : null;
  const rows = p.locations.slice(0, L.rows);
  const gridW = L.bars ? cellW : cellW * p.items.length;
  const text = NAME_PX * fs;
  const mid = (r: number) => L.headerH + r * rowH + rowH / 2 + text * 0.35;

  const only = on === null ? null
    : on < nLoc ? { r: on } : on < nLoc + nItem ? { i: on - nLoc } : { s: on - nLoc - nItem };
  const fadeRow = (r: number) => (only?.r !== undefined && only.r !== r ? FADED : 1);
  const fadeItem = (i: number) => (only?.i !== undefined && only.i !== i ? FADED : 1);
  const fadeStatus = (s: number) => (only?.s !== undefined && only.s !== s ? FADED : 1);
  const picks = (j: number) => ({ className: "nodrag", style: { cursor: "pointer" }, onPointerDown: hold, onMouseDown: hold, onClick: () => pick(j) });

  const missing = (r: number, i: number) => Math.max(0, (p.need[r]?.[i] ?? 0) - (p.have[r]?.[i] ?? 0));
  const counts = (r: number) => SUPPLY_STATUSES.map((_, s) => (p.status[r] ?? []).filter((x) => x === s).length);

  const cell = (r: number, i: number) => {
    const s = p.status[r]?.[i];
    const x = x0 + i * cellW, y = L.headerH + r * rowH;
    if (s === null || s === undefined) return <circle key={i} cx={x + cellW / 2} cy={y + rowH / 2} r={1} fill="var(--text-dim)" opacity={0.6 * (only?.s !== undefined ? FADED : fadeItem(i))} />;
    const count = short(missing(r, i));
    const size = Math.min(text, rowH * 0.62, (cellW - 5) / textWidth(count, 1, { weight: 600 }));
    const cx = x + cellW / 2, cy = y + rowH / 2, k = Math.min(4 * fs, rowH * 0.2);
    return (
      <g key={i} opacity={Math.min(fadeItem(i), fadeStatus(s))} onPointerEnter={() => setHover({ r, i })} onPointerLeave={() => setHover(null)}>
        <rect x={x} y={y} width={cellW} height={rowH} fill="transparent" />
        <SupplyBox status={s} mode={mode} x={x + 1} y={y + 1} width={cellW - 2} height={rowH - 2} rx={Math.min(4, rowH / 5)}
          edge={Math.min(2.5 * fs, rowH * 0.12)} hover={hover?.r === r && hover.i === i} />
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
        <g key={s} opacity={fadeStatus(s)}>
          <title>{`${p.locations[r]}: ${n[s]} of ${all} items ${SUPPLY_STATUSES[s]!.toLowerCase()}`}</title>
          <SupplyBox status={s} mode={mode} x={at + 1} y={L.headerH + r * rowH + rowH * 0.18} width={Math.max(1, w - 2)} height={rowH * 0.64} rx={3} edge={2 * fs} />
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
  const legendAt = beyond ? 14 * fs : 0;
  return (
    <div ref={root} style={{ position: "relative", width: W, height: H, margin: "0 auto", top: strip }}>
      {hidden > 0 && !told && (
        <div style={{ position: "absolute", left: 0, top: L.headerH + L.rows * rowH, height: rowH, display: "flex", alignItems: "center" }}>
          <MoreButton n={hidden} fs={fs} expands title="Show every location" onOpen={() => onMore(root.current)} />
        </div>
      )}
      <svg width={W} height={H} style={{ display: "block", fontFamily: "inherit" }} role="img" aria-label={`${p.locations.length} locations by ${p.items.length} items`}>
        {!L.bars && p.items.map((name, i) => {
          const cx = x0 + (i + 0.5) * cellW;
          const label = L.slant
            ? <text transform={`translate(${cx - 1},${L.headerH - 4}) rotate(-45)`} fontSize={text} fill={hover?.i === i ? "var(--text)" : "var(--text-muted)"}>
              <title>{name}</title>{fitText(name, text, (L.headerH - 8 * fs) / 0.71)}
            </text>
            : <text x={cx} y={L.headerH - 5} fontSize={text} textAnchor="middle" fill={hover?.i === i ? "var(--text)" : "var(--text-muted)"}>{name}</text>;
          return (
            <g key={i} opacity={fadeItem(i)} {...picks(nLoc + i)}>
              {!L.slant && <rect x={x0 + i * cellW} y={0} width={cellW} height={L.headerH} fill="transparent" />}
              {label}
            </g>
          );
        })}
        {rows.map((name, r) => {
          const n = counts(r), all = n.reduce((a, b) => a + b, 0), due = p.due[r];
          return (
            <g key={r} opacity={fadeRow(r)}>
              <g {...picks(r)}>
                <rect x={0} y={L.headerH + r * rowH} width={x0} height={rowH} fill="transparent" />
                <text x={0} y={mid(r)} fontSize={text} fontWeight={600} fill="var(--text)"><title>{name}</title>{fitText(name, text, L.nameW - 4, { weight: 600 })}</text>
                {due != null && <text x={x0 - 7 * fs} y={mid(r)} fontSize={text * 0.92} textAnchor="end" fill={n[0] ? "color-mix(in srgb, var(--sol-error) 70%, var(--text))" : "var(--text-muted)"}>{shortDay(due, years)}</text>}
              </g>
              {L.bars ? bar(r) : p.items.map((_, i) => cell(r, i))}
              <text x={x0 + gridW + 7 * fs} y={mid(r)} fontSize={text * 0.92} fill={n[ON_SITE] === all ? "var(--text)" : "var(--text-muted)"}>
                <title>{`${n[ON_SITE]} of ${all} items on site`}</title>{`${n[ON_SITE]}/${all}`}
              </text>
            </g>
          );
        })}
        {beyond && <text x={0} y={ly + 2 * fs} fontSize={text * 0.92} fill="var(--text-muted)">{beyond}</text>}
        {L.legendRows.map((ids, k) => {
          let x = 0;
          const y = ly + legendAt;
          ly += 15 * fs;
          return ids.map((id) => {
            const s = used[id]!, at = x, name = SUPPLY_STATUSES[s]!;
            x += entryWidth(name, fs);
            return (
              <g key={`${k}-${id}`} opacity={fadeStatus(s)} {...picks(nLoc + nItem + s)}>
                <rect x={at} y={y - 2 * fs} width={x - at - 6 * fs} height={14 * fs} fill="transparent" />
                <SupplyBox status={s} mode={mode} x={at} y={y} width={10 * fs} height={10 * fs} rx={2.5} edge={2 * fs} />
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
