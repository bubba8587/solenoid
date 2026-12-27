// [[C100]] chartIsAValue: the years of a world's history as a track to drag, play and step. A move only says which year to
// draw; the year is handed over once, when the hand lets go, play stops, a key comes up or a typed year is entered.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { HexMapEvent } from "../../chartValue";
import { appThemeStore } from "../../appTheme";
import { resolveColor, type PaletteSlot } from "../../palette";
import { stopDragStart } from "../../coarse";
import { clamp } from "../../nodes/mathUtils";
import { INVALID_DRAFT, useDraftCommit } from "../inlineInput";
import { stepNumber } from "../numberControl";
import { ChevronLeftIcon, ChevronRightIcon } from "../Icons";
import "./YearScrubber.css";

/** The events marked on the track, the weightiest first: where two share a place, the first here is drawn. */
export const MARKED: readonly { kind: string; slot: PaletteSlot | null; tall: number; /** With a round head: what turned a faith and not a border. */ head?: true }[] = [
  { kind: "Collapse", slot: null, tall: 12 },
  { kind: "Conquest", slot: "gold", tall: 9 },
  { kind: "Union", slot: "sky", tall: 9 },
  { kind: "Rebellion", slot: "purple", tall: 9 },
  { kind: "Plague", slot: "green", tall: 9 },
  { kind: "Revelation", slot: "pink", tall: 11, head: true },
  { kind: "Schism", slot: "violet", tall: 9, head: true },
  { kind: "Conversion", slot: "teal", tall: 6, head: true },
  { kind: "War", slot: "vermilion", tall: 6 },
];
/** What the author's own events are called; on the track each has a dot under it, whatever its kind. */
export const OWN = "Yours";
/** Null for a kind with no mark. */
export const eventColor = (kind: string): string | null => {
  const m = MARKED.find((e) => e.kind === kind);
  return m ? (m.slot ? resolveColor(m.slot) : "var(--text)") : null;
};

const RATES = [2, 5, 10, 20, 50, 100];
/** Years a second that play the whole history in about forty. */
const easyRate = (years: number) => RATES.find((r) => r >= years / 40) ?? RATES[RATES.length - 1];

/** Room between two marks, in px, so a crowded century never fills in. */
const APART = 5;
/** Past this share of the track's places, only the busiest years of war keep a mark. */
const CROWDED = 0.45;

/** Where the marks go on a track: one a place, by kind. */
export function trackMarks(events: readonly HexMapEvent[], years: number, width: number): Map<string, number[]> {
  const places = Math.max(1, Math.floor(width / APART));
  const held = new Array<{ kind: number; count: number } | undefined>(places);
  for (const e of events) {
    const kind = MARKED.findIndex((m) => m.kind === e.kind);
    if (kind < 0) continue;
    const at = clamp(Math.floor((e.year / Math.max(1, years)) * places), 0, places - 1);
    const now = held[at];
    if (!now || kind < now.kind) held[at] = { kind, count: 1 };
    else if (kind === now.kind) now.count++;
  }
  const least = MARKED.length - 1;
  const wars = held.filter((h) => h?.kind === least).map((h) => h!.count).sort((a, b) => b - a);
  const rest = held.filter((h) => h && h.kind < least).length;
  const room = Math.max(0, Math.floor(places * CROWDED) - rest);
  const floor = wars.length > room ? (wars[room] ?? 0) + 1 : 0;
  const out = new Map<string, number[]>();
  held.forEach((h, at) => {
    if (!h || (h.kind === least && h.count < floor)) return;
    const kind = MARKED[h.kind].kind, list = out.get(kind);
    const x = ((at + 0.5) * width) / places;
    if (list) list.push(x); else out.set(kind, [x]);
  });
  return out;
}

const Glyph = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" width={14} height={14} fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PLAY = "M7 4.5v15a.9.9 0 0 0 1.37.77l12-7.5a.9.9 0 0 0 0-1.54l-12-7.5A.9.9 0 0 0 7 4.5z";
const PAUSE = "M6 5.5A1.5 1.5 0 0 1 7.5 4h1A1.5 1.5 0 0 1 10 5.5v13A1.5 1.5 0 0 1 8.5 20h-1A1.5 1.5 0 0 1 6 18.5zM14 5.5A1.5 1.5 0 0 1 15.5 4h1A1.5 1.5 0 0 1 18 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5z";

export function YearScrubber({ years, year, events, width, badge, onYear, onCommit, autoFocus = false }: {
  years: number;
  year: number;
  events: readonly HexMapEvent[];
  /** Narrower than 560 it takes two rows. */
  width: number;
  /** What to set before an event's sentence: whose it was. */
  badge?(e: HexMapEvent): ReactNode;
  /** Each year passed over, as it moves. */
  onYear(year: number): void;
  onCommit(year: number): void;
  autoFocus?: boolean;
}) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(() => easyRate(years));
  const [peek, setPeek] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const [trackW, setTrackW] = useState(0);
  const dragging = useRef(false);
  const keyed = useRef(false);
  const at = useRef(year);
  at.current = year;
  const say = useRef({ onYear, onCommit });
  say.current = { onYear, onCommit };

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const see = new ResizeObserver(() => setTrackW(el.clientWidth));
    see.observe(el);
    return () => see.disconnect();
  }, [years]);
  useEffect(() => { if (autoFocus) track.current?.focus({ preventScroll: true }); }, [autoFocus]);

  const go = (y: number) => { const next = clamp(Math.round(y), 0, years); if (next !== at.current) { at.current = next; say.current.onYear(next); } };
  const run = (on: boolean) => {
    if (on === playing) return;
    if (on && at.current >= years) go(0);
    setPlaying(on);
    if (!on) say.current.onCommit(at.current);
  };
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    if (!playing) return;
    let req = 0, last = performance.now(), exact = at.current;
    const tick = (now: number) => {
      // A tab left in the background doesn't leap a century on its return.
      exact += (Math.min(100, now - last) / 1000) * rate;
      last = now;
      const next = Math.min(years, Math.floor(exact));
      if (next !== at.current) { at.current = next; say.current.onYear(next); }
      if (next >= years) { runRef.current(false); return; }
      req = requestAnimationFrame(tick);
    };
    req = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(req);
  }, [playing, rate, years]);

  const step = (by: number) => { if (playing) run(false); go(at.current + by); say.current.onCommit(at.current); };
  const field = useDraftCommit<number>(year, String, (t) => { const n = Number(t.replace(/[,\s]/g, "")); return t.trim() && Number.isFinite(n) ? clamp(Math.round(n), 0, years) : INVALID_DRAFT; },
    (y) => { if (playing) run(false); go(y); say.current.onCommit(at.current); });

  const marks = useMemo(() => trackMarks(events, years, trackW), [events, years, trackW]);
  const own = useMemo(() => [...new Set(events.filter((e) => e.own).map((e) => e.year))], [events]);
  const yearAt = (e: { clientX: number }) => {
    const r = track.current!.getBoundingClientRect();
    return clamp(Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * years), 0, years);
  };
  const share = (y: number) => `${(100 * y) / Math.max(1, years)}%`;
  // The weightiest event near the pointer, the author's own before any, then by the marks' own order.
  const near = useMemo(() => {
    if (peek === null || trackW <= 0) return null;
    const reach = (years / trackW) * 4;
    let best: HexMapEvent | null = null, rank = Infinity;
    for (const e of events) {
      if (Math.abs(e.year - peek) > reach) continue;
      const k = e.own ? -1 : MARKED.findIndex((m) => m.kind === e.kind), score = k < 0 && !e.own ? Infinity : k + Math.abs(e.year - peek) / (reach + 1);
      if (score < rank) { rank = score; best = e; }
    }
    return best;
  }, [peek, events, years, trackW]);

  const button = (title: string, onClick: () => void, icon: ReactNode, extra = "", off = false) => (
    <button type="button" className={`sol-years__btn${extra}`} title={title} aria-label={title} disabled={off} onClick={onClick}>{icon}</button>
  );
  const narrow = width < 560;
  if (years <= 0) return null;
  return (
    <div className={`sol-years nodrag nowheel${narrow ? " sol-years--narrow" : ""}`} onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}>
      <div className="sol-years__controls">
        {button("Back ten years", () => step(-10), <Glyph d="m11 17-5-5 5-5M18 17l-5-5 5-5" />, "", year <= 0)}
        {button("Back a year", () => step(-1), <ChevronLeftIcon size={14} strokeWidth={2.2} />, "", year <= 0)}
        {button(playing ? "Pause" : "Play", () => run(!playing), <Glyph fill d={playing ? PAUSE : PLAY} />, " sol-years__btn--play")}
        {button("Forward a year", () => step(1), <ChevronRightIcon size={14} strokeWidth={2.2} />, "", year >= years)}
        {button("Forward ten years", () => step(10), <Glyph d="m13 17 5-5-5-5M6 17l5-5-5-5" />, "", year >= years)}
        <button type="button" className="sol-years__rate" title="Years a second" aria-label={`Speed: ${rate} years a second`}
          onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}>{rate}/s</button>
      </div>
      <label className="sol-years__year">
        <span className="sol-years__word">Year</span>
        <input className="sol-years__field" aria-label="Year" inputMode="numeric" spellCheck={false} style={{ width: `${String(years).length + 0.5}ch` }}
          value={field.draft} onChange={(e) => field.setDraft(e.target.value)} onFocus={(e) => { if (playing) run(false); e.currentTarget.select(); }} onBlur={field.onBlur}
          onKeyDown={(e) => { e.stopPropagation(); field.onKeyDown(e); }} />
      </label>
      <div ref={track} className="sol-years__track" role="slider" tabIndex={0} aria-label="Year" aria-valuemin={0} aria-valuemax={years} aria-valuenow={year} aria-valuetext={`Year ${year}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          // The drag ends in one handover, so stopping play here says nothing yet.
          if (playing) setPlaying(false);
          setPeek(yearAt(e));
          go(yearAt(e));
        }}
        onPointerMove={(e) => { setPeek(yearAt(e)); if (dragging.current) go(yearAt(e)); }}
        onPointerUp={(e) => { if (!dragging.current) return; dragging.current = false; if (e.pointerType === "touch") setPeek(null); onCommit(at.current); }}
        onPointerCancel={() => { if (!dragging.current) return; dragging.current = false; setPeek(null); onCommit(at.current); }}
        onPointerLeave={() => { if (!dragging.current) setPeek(null); }}
        onKeyDown={(e) => {
          if (e.key === " ") { e.preventDefault(); e.stopPropagation(); if (!e.repeat) run(!playing); return; }
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          const next = stepNumber(e.key, at.current, 0, years, 1, e.shiftKey);
          if (next === null) return;
          e.preventDefault();
          e.stopPropagation();
          if (playing) setPlaying(false);
          keyed.current = true;
          go(next);
        }}
        onKeyUp={() => { if (keyed.current) { keyed.current = false; onCommit(at.current); } }}
        onBlur={() => { if (keyed.current) { keyed.current = false; onCommit(at.current); } }}>
        <svg className="sol-years__marks" width={trackW} height={12} aria-hidden="true">
          {MARKED.map(({ kind, tall, head }) => {
            const xs = marks.get(kind);
            const stroke = eventColor(kind) ?? undefined;
            return xs && (
              <g key={kind} style={{ stroke }}>
                <path d={xs.map((x) => `M${x.toFixed(1)} 12v-${tall}`).join("")} />
                {head && <path className="sol-years__head" d={xs.map((x) => `M${x.toFixed(1)} ${12 - tall}h.01`).join("")} />}
              </g>
            );
          })}
          <path className="sol-years__own" d={own.map((y) => `M${((y * trackW) / Math.max(1, years)).toFixed(1)} 25h.01`).join("")} />
        </svg>
        <span className="sol-years__rail"><span className="sol-years__past" style={{ width: share(year) }} /></span>
        <span className="sol-years__thumb" style={{ left: share(year) }} />
        {peek !== null && trackW > 0 && (
          <span className="sol-years__peek" style={peek * 2 < years ? { left: `max(0px, calc(${share(peek)} - 24px))` } : { right: `max(0px, calc(${share(years - peek)} - 24px))` }}>
            <b>{near?.year ?? peek}</b>{near && <> {badge?.(near)} {near.text}</>}
          </span>
        )}
      </div>
    </div>
  );
}
