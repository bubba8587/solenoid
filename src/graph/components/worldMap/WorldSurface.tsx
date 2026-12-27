// [[A1]] visualGraphCalculator, [[components#The design system]]: the World surface, a world over the whole window: its map,
// its years along the foot, its chronicle and a pressed tile beside it, and brushes where there is a world to paint. It
// stacks and closes as a Dashboard does ([[dashboards-and-html-pages]]) and wears the same frame.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { HexMapEvent, HexMapPayload } from "../../chartValue";
import { useIsMobile } from "../../useDeviceMode";
import { CloseIcon } from "../CloseIcon";
import { FitIcon, MinusSquareIcon, PlusSquareIcon } from "../Icons";
import { SegToggle } from "../SegToggle";
import { useCoversCanvas } from "../useCoversCanvas";
import { useEscapeLayer } from "../escapeLayers";
import { useEscapeToClose } from "../useEscapeToClose";
import { HexMapCanvas, type HexMapHandle, type MapBrush } from "./HexMapCanvas";
import { eventsBy, hexWorld, holdings, peopleAt, riverOf, LAKE, ROW } from "./hexMapData";
import { layersOf, MAP_PALETTE, cssOf, realmColor, type MapMode } from "./hexMapPalette";
import { MapLegend, TileCard, tileFacts, useMapMode, useMapSettings, type OnHexMapAction } from "./HexMapView";
import { MARKED, YearScrubber, eventColor } from "./YearScrubber";
import { applyStroke, formatPaint, noPaint, parsePaint, resizePaint, type Brush } from "./worldPaint";
import "../ReportOverlay.css";
import "../DashboardOverlay.css";
import "../RulesPopup.css";
import "./WorldSurface.css";

type Tool = "move" | Brush["tool"];
const TOOLS: readonly { value: Tool; label: string }[] = [
  { value: "move", label: "Move" }, { value: "raise", label: "Raise" }, { value: "lower", label: "Lower" },
  { value: "water", label: "Water" }, { value: "biome", label: "Biome" }, { value: "clear", label: "Clear" },
];
const TOOL_TIPS: Record<Tool, string | undefined> = {
  move: "Move the map", raise: "Raise the land 200 m, or the sea bed into land", lower: "Lower the land 200 m", water: "Turn land into sea",
  biome: "Paint what grows there", clear: "Take the paint off",
};
const SIZES = [0, 1, 2, 3, 4].map((r) => ({ value: String(r), label: String(2 * r + 1), title: r === 0 ? "One tile" : `${2 * r + 1} tiles across` }));

export function WorldSurface({ payload, title, onClose, onAction, paint }: {
  payload: HexMapPayload;
  title: string;
  onClose(): void;
  onAction?: OnHexMapAction;
  /** The paint on the world this map shows, as text; without it there are no brushes. */
  paint?: { value: string; onChange(next: string): void | Promise<unknown> };
}) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const map = useRef<HexMapHandle>(null);
  const mobile = useIsMobile();
  const mode = useMapMode(root);
  const world = hexWorld(payload);
  const { year, scrub, commit, layer, pickLayer, playing, setPlaying } = useMapSettings(payload, onAction);
  const [size, setSize] = useState({ w: 0, h: 0, all: 0 });
  const [hover, setHover] = useState<{ tile: number; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [whole, setWhole] = useState(true);
  const lived = payload.years > 0;
  const [tab, setTab] = useState<"chronicle" | "tile">(lived ? "chronicle" : "tile");
  const [tool, setTool] = useState<Tool>("move");
  const [reach, setReach] = useState(1);
  const [biome, setBiome] = useState(7);
  const [grid, setGrid] = useState(true);
  const [unnamed, setUnnamed] = useState<number[]>([]);

  useEscapeLayer(tool !== "move", () => setTool("move"));
  useEscapeToClose(onClose);
  useCoversCanvas(true, onClose);
  // On a phone the surface opens under the app's accent bar, as a Dashboard does.
  useEffect(() => {
    const el = document.documentElement;
    const place = () => el.style.setProperty("--dash-top", `${document.querySelector(".solenoid-menubar")?.getBoundingClientRect().bottom ?? 0}px`);
    place();
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("resize", place); el.style.removeProperty("--dash-top"); };
  }, []);
  useEffect(() => {
    const el = stage.current, all = root.current;
    if (!el || !all) return;
    const see = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight, all: all.clientWidth }));
    see.observe(el);
    see.observe(all);
    return () => see.disconnect();
  }, []);

  const onHover = useCallback((tile: number | null, x: number, y: number) => setHover(tile === null ? null : { tile, x, y }), []);
  const onPress = useCallback((tile: number) => { setPicked((t) => (t === tile ? null : tile)); setTab("tile"); }, []);
  const show = useCallback((tile: number) => map.current?.show(tile), []);
  const jump = useCallback((e: HexMapEvent) => {
    void commit(e.year);
    if (e.tile >= 0 && e.tile < world.tiles) { map.current?.show(e.tile); setPicked(e.tile); }
  }, [commit, world]);

  const { stroke, onPaint, onEnd } = usePainting(payload, paint, tool, biome);
  const brush = useMemo<MapBrush | null>(() => (tool === "move" || !paint ? null : { radius: reach, color: strokeColor(mode, tool, biome), onPaint, onEnd }), [tool, !paint, reach, mode, biome, onPaint, onEnd]); // eslint-disable-line react-hooks/exhaustive-deps
  const lands = useMemo(() => payload.biomes.map((name, i) => ({ name, i })).filter((b) => b.i > LAKE), [payload.biomes]);

  return (
    <div ref={root} className="dashboard-overlay world-surface" role="dialog" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
      <div className="report-header">
        <span className="report-title">{title}</span>
        <div className="report-header-actions">
          <button type="button" className="report-close" onClick={onClose} title="Close (Esc)" aria-label="Close"><CloseIcon size={16} /></button>
        </div>
      </div>
      <div className="world-surface__bar">
        <div className="world-surface__view">
        {size.all > 0 && size.all < 760
          ? (
            <select className="sol-rules__select world-surface__select" aria-label="Layer" value={layer} onChange={(e) => pickLayer(e.target.value as typeof layer)}>
              {layersOf(payload).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          )
          : <SegToggle className="world-surface__seg" value={layer} options={layersOf(payload)} onChange={pickLayer} />}
          <label className="world-surface__check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />Hex grid</label>
        </div>
        {paint && (
          <div className="world-surface__brushes" role="group" aria-label="Brush">
            <SegToggle className="world-surface__seg" value={tool} options={TOOLS.map((t) => ({ ...t, title: TOOL_TIPS[t.value] }))} onChange={setTool} />
            {tool === "biome" && (
              <select className="sol-rules__select world-surface__select" aria-label="Biome" value={biome} onChange={(e) => setBiome(Number(e.target.value))}>
                {lands.map((b) => <option key={b.i} value={b.i}>{b.name}</option>)}
              </select>
            )}
            {tool !== "move" && (
              <label className="world-surface__size">Brush size
                <SegToggle className="world-surface__seg" value={String(reach)} options={SIZES} onChange={(v) => setReach(Number(v))} />
              </label>
            )}
          </div>
        )}
      </div>
      <div className="world-surface__body">
        <div className="world-surface__main">
          <div ref={stage} className="world-surface__stage">
            {size.w > 0 && (
              <HexMapCanvas ref={map} payload={payload} layer={layer} year={year} playing={playing} width={size.w} height={size.h} fscale={mobile ? 1 : 1.1}
                selected={picked} brush={brush} stroke={stroke} grid={grid} onUnnamed={setUnnamed} onHover={onHover} onPress={onPress} onFit={setWhole} />
            )}
            <div className="world-surface__zoom" style={{ right: 10 + (whole ? Math.max(0, (size.w - (size.h * world.cols) / (world.rows * ROW)) / 2) : 0) }}>
              {!whole && <button type="button" className="report-close" title="Show the whole map" aria-label="Show the whole map" onClick={() => map.current?.fit()}><FitIcon size={14} /></button>}
              <button type="button" className="report-close" title="Zoom in" aria-label="Zoom in" onClick={() => map.current?.zoom(1.6)}><PlusSquareIcon size={14} /></button>
              <button type="button" className="report-close" title="Zoom out" aria-label="Zoom out" disabled={whole} onClick={() => map.current?.zoom(1 / 1.6)}><MinusSquareIcon size={14} /></button>
            </div>
            {hover && !brush && <TileCard payload={payload} tile={hover.tile} year={year} owner={map.current?.ownerAt(hover.tile) ?? 0} mode={mode} x={hover.x} y={hover.y} width={size.w} height={size.h} />}
          </div>
          <div className="world-surface__legend"><MapLegend payload={payload} layer={layer} year={year} mode={mode} width={size.w} fs={1.1} unnamed={unnamed} marks={size.w > 700} /></div>
          {lived && (
            <div className="world-surface__foot">
              <YearScrubber autoFocus years={payload.years} year={year} events={payload.events} width={size.w} onYear={scrub} onCommit={(y) => void commit(y)} onPlaying={setPlaying} />
              {size.w >= 760 && (
                <div className="world-surface__keys">
                  {MARKED.map((m) => <span key={m.kind}><i style={{ background: eventColor(m.kind) ?? undefined, height: m.tall }} />{m.kind}</span>)}
                </div>
              )}
            </div>
          )}
        </div>
        <aside className="world-surface__side">
          {lived && <SegToggle className="world-surface__seg world-surface__tabs" value={tab} onChange={setTab} options={[{ value: "chronicle", label: "Chronicle" }, { value: "tile", label: "Tile" }]} />}
          {tab === "chronicle" && lived
            ? <Chronicle payload={payload} year={year} mode={mode} onJump={jump} />
            : <TilePanel payload={payload} tile={picked} year={year} owner={picked === null ? 0 : holderAt(payload, picked, year)} mode={mode} onShow={show} onYear={(y) => void commit(y)} />}
        </aside>
      </div>
    </div>
  );
}

function strokeColor(mode: MapMode, tool: Tool, biome: number): string {
  const pal = MAP_PALETTE[mode];
  switch (tool) {
    case "raise": return cssOf(pal.lit);
    case "lower": return cssOf(pal.shade);
    case "water": return cssOf(pal.shallow);
    case "biome": return cssOf(pal.biome[biome] ?? pal.paper);
    default: return cssOf(pal.paper);
  }
}

/** Strokes as they are laid: shown at once, handed on as one change when the hand lifts, and the newest paint waiting
 *  for the world to be made again before it is sent. */
function usePainting(payload: HexMapPayload, paint: { value: string; onChange(next: string): void | Promise<unknown> } | undefined, tool: Tool, biome: number) {
  const [stroke, setStroke] = useState<ReadonlySet<number> | null>(null);
  const laid = useRef(new Set<number>());
  const queue = useRef<{ text: string | null; busy: boolean }>({ text: null, busy: false });
  const now = useRef({ payload, paint, tool, biome });
  now.current = { payload, paint, tool, biome };
  const onPaint = useCallback((tiles: number[]) => {
    const before = laid.current.size;
    for (const t of tiles) laid.current.add(t);
    if (laid.current.size !== before) setStroke((s) => { const next = new Set(s); for (const t of tiles) next.add(t); return next; });
  }, []);
  const onEnd = useCallback(async () => {
    const { payload: p, paint: to, tool: with_, biome: b } = now.current;
    const tiles = laid.current;
    laid.current = new Set();
    if (!to || with_ === "move" || tiles.size === 0) return;
    const q = queue.current;
    const held = parsePaint(q.text ?? to.value, p.cols, p.rows) ?? noPaint(p.cols, p.rows);
    const next = formatPaint(applyStroke(resizePaint(held, p.cols, p.rows), with_ === "biome" ? { tool: with_, biome: b, isWater: (t) => hexWorld(p).biome[t] <= LAKE } : { tool: with_ }, tiles, hexWorld(p).elevation));
    if (next === (q.text ?? to.value)) { if (!q.busy) setStroke(null); return; }
    q.text = next;
    if (q.busy) return;
    q.busy = true;
    try {
      for (let sent: string | null = null; q.text !== sent;) { sent = q.text; await now.current.paint?.onChange(sent ?? ""); }
    } finally {
      q.busy = false;
      q.text = null;
      setStroke(laid.current.size > 0 ? new Set(laid.current) : null);
    }
  }, []);
  return { stroke, onPaint, onEnd };
}

function holderAt(payload: HexMapPayload, tile: number, year: number): number {
  let at = 0;
  for (const h of holdings(hexWorld(payload), tile)) if (h.from <= year && (h.to === null || h.to > year)) at = h.realm;
  return at;
}

/** What happened, a line an event, rolling along with the year; one pressed goes to its year and place. */
const Chronicle = memo(function Chronicle({ payload, year, mode, onJump }: { payload: HexMapPayload; year: number; mode: MapMode; onJump(e: HexMapEvent): void }) {
  const scroll = useRef<HTMLDivElement>(null);
  const reading = useRef(false);
  const [realm, setRealm] = useState(0);
  const events = useMemo(() => (realm === 0 ? payload.events : payload.events.filter((e) => e.realm === realm || e.other === realm)), [payload.events, realm]);
  const last = eventsBy(events, year) - 1;
  const rows = useVirtualizer({ count: events.length, getScrollElement: () => scroll.current, estimateSize: () => 44, overscan: 8 });
  // The list follows the year unless someone is in it, reading.
  useEffect(() => { if (!reading.current && events.length > 0) rows.scrollToIndex(Math.max(0, last), { align: "center" }); }, [last, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const named = useMemo(() => payload.realms.map((r, i) => ({ r, i: i + 1 })).sort((a, b) => a.r.name.localeCompare(b.r.name)), [payload.realms]);
  return (
    <>
      <select className="sol-rules__select world-surface__select world-surface__filter" aria-label="Realm" value={realm} onChange={(e) => setRealm(Number(e.target.value))}>
        <option value={0}>All realms</option>
        {named.map(({ r, i }) => <option key={i} value={i}>{r.name} ({r.founded} to {r.fallen ?? "now"})</option>)}
      </select>
      <div ref={scroll} className="world-surface__scroll" onPointerEnter={() => { reading.current = true; }} onPointerLeave={() => { reading.current = false; }}>
        {events.length === 0 && <p className="world-surface__empty">No events</p>}
        <div style={{ height: rows.getTotalSize(), position: "relative" }}>
          {rows.getVirtualItems().map((v) => {
            const e = events[v.index], who = payload.realms[e.realm - 1];
            const color = eventColor(e.kind) ?? (who ? realmColor(mode, who.color).band : "var(--border-strong)");
            return (
              <button key={v.key} ref={rows.measureElement} data-index={v.index} type="button"
                className={`world-surface__event${v.index > last ? " world-surface__event--ahead" : ""}${v.index === last ? " world-surface__event--now" : ""}`}
                style={{ transform: `translateY(${v.start}px)` }} aria-current={v.index === last || undefined} onClick={() => onJump(e)}>
                <span className="world-surface__when">{e.year}</span>
                <i style={{ background: color }} title={e.kind} />
                <span className="world-surface__what">{e.text}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
});

/** A pressed tile: its land, its town, and everyone who has held it. */
const TilePanel = memo(function TilePanel({ payload, tile, year, owner, mode, onShow, onYear }: { payload: HexMapPayload; tile: number | null; year: number; owner: number; mode: MapMode; onShow(tile: number): void; onYear(year: number): void }) {
  const world = hexWorld(payload);
  const rivers = useMemo(() => riverOf(payload), [payload]);
  const held = useMemo(() => (tile === null ? [] : holdings(world, tile)), [world, tile]);
  if (tile === null || tile >= world.tiles) return <WorldFacts payload={payload} onShow={onShow} />;
  const f = tileFacts(payload, world, rivers, tile, year, owner);
  const town = payload.settlements.filter((s) => s.tile === tile);
  const fact = (name: string, value: string | undefined) => value && <div><dt>{name}</dt><dd>{value}</dd></div>;
  return (
    <div className="world-surface__scroll world-surface__tile">
      <h3>{f.settlement?.name ?? town[0]?.name ?? f.land}</h3>
      <dl>
        {fact("Land", f.land)}
        {fact("Elevation", f.height)}
        {fact("Temperature", `${world.temperature[tile]} °C`)}
        {fact("Rainfall", `${world.rainfall[tile].toLocaleString("en-US")} mm a year`)}
        {fact("River", f.river)}
        {fact("Feeds", f.feeds && `${f.feeds} people`)}
        {fact("Column, row", `${(tile % world.cols) + 1}, ${Math.floor(tile / world.cols) + 1}`)}
      </dl>
      {town.map((s) => (
        <section key={`${s.name}|${s.founded}`}>
          <h4>{s.name}</h4>
          <dl>
            {fact("People", Math.round(peopleAt(s, year, payload.censusEvery)).toLocaleString("en-US"))}
            {fact("Founded", String(s.founded))}
            {fact("Abandoned", s.abandoned === null ? undefined : String(s.abandoned))}
            {fact("Harbor", s.harbor ? "Yes" : undefined)}
          </dl>
          <Growth people={s.people} every={payload.censusEvery} years={payload.years} year={year} />
        </section>
      ))}
      {payload.years > 0 && !f.wet && (
        <section>
          <h4>Held by</h4>
          {held.length === 0 && <p className="world-surface__none">Nobody yet</p>}
          <ol>
            {held.map((h) => {
              const r = payload.realms[h.realm - 1], now = h.from <= year && (h.to === null || h.to > year);
              return (
                <li key={h.from}>
                  <button type="button" className={`world-surface__holder${now ? " world-surface__holder--now" : ""}`} onClick={() => onYear(h.from)}>
                    <i style={{ background: r ? realmColor(mode, r.color).band : undefined }} />
                    <span>{r?.name ?? "Unknown"}</span>
                    <span className="world-surface__when">{h.from} to {h.to ?? "now"}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
});

const LONGEST = 8;

/** The world itself, while no tile is picked: how much of it is land, its landmasses, and its longest rivers. */
const WorldFacts = memo(function WorldFacts({ payload, onShow }: { payload: HexMapPayload; onShow(tile: number): void }) {
  const world = hexWorld(payload);
  const { tileKm } = world;
  const facts = useMemo(() => {
    let land = 0, peak = -1, feeds = 0;
    for (let t = 0; t < world.tiles; t++) {
      if (world.biome[t] <= LAKE) continue;
      land++;
      feeds += world.feeds[t];
      if (peak < 0 || world.elevation[t] > world.elevation[peak]) peak = t;
    }
    return { land, peak, feeds };
  }, [world]);
  const rivers = useMemo(() => [...payload.rivers].sort((a, b) => b.path.length - a.path.length).slice(0, LONGEST), [payload.rivers]);
  const area = (tiles: number) => `${rounded(tiles * ROW * tileKm * tileKm)} km²`;
  const row = (name: string, value: string, tile: number, key: number) => (
    <li key={key}><button type="button" className="world-surface__holder" onClick={() => onShow(tile)}><span>{name}</span><span className="world-surface__when">{value}</span></button></li>
  );
  return (
    <div className="world-surface__scroll world-surface__tile">
      <h3>World</h3>
      <dl>
        <div><dt>Land</dt><dd>{Math.round((100 * facts.land) / Math.max(1, world.tiles))}%, {area(facts.land)}</dd></div>
        <div><dt>Size</dt><dd>{rounded(world.cols * tileKm)} by {rounded(world.rows * ROW * tileKm)} km</dd></div>
        {facts.peak >= 0 && <div><dt>Highest point</dt><dd>{world.elevation[facts.peak].toLocaleString("en-US")} m</dd></div>}
        <div><dt>Feeds</dt><dd>{rounded(facts.feeds)} people</dd></div>
      </dl>
      {payload.lands.length > 0 && <section><h4>Landmasses</h4><ol>{payload.lands.slice(0, LONGEST).map((l, i) => row(l.name, area(l.tiles), l.tile, i))}</ol></section>}
      {rivers.length > 0 && <section><h4>Longest rivers</h4><ol>{rivers.map((r, i) => row(r.name, `${rounded(r.path.length * tileKm)} km`, r.path[Math.floor(r.path.length / 2)], i))}</ol></section>}
    </div>
  );
});

/** Three figures, written out: 1,240,000. */
const rounded = (v: number): string => Number(v.toPrecision(3)).toLocaleString("en-US");

/** A town's people over the years, and where this year stands. */
function Growth({ people, every, years, year }: { people: number[]; every: number; years: number; year: number }) {
  const most = people.reduce((a, b) => Math.max(a, b), 0);
  if (most <= 0 || years <= 0) return null;
  const x = (y: number) => (280 * y) / years, y = (n: number) => 46 - (42 * n) / most;
  const line = people.map((n, i) => `${i ? "L" : "M"}${x(Math.min(years, i * every)).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  return (
    <svg className="world-surface__growth" viewBox="0 0 280 48" preserveAspectRatio="none" role="img" aria-label={`People over the years, ${Math.round(most).toLocaleString("en-US")} at most`}>
      <path className="world-surface__growth-fill" d={`${line}L${x(Math.min(years, (people.length - 1) * every)).toFixed(1)} 46L0 46Z`} />
      <path className="world-surface__growth-line" d={line} />
      <path className="world-surface__growth-now" d={`M${x(year).toFixed(1)} 0V48`} />
    </svg>
  );
}
