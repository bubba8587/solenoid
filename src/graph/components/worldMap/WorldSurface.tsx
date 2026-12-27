// [[A1]] visualGraphCalculator, [[components#The design system]]: the World surface, a world over the whole window: its map,
// its years along the foot, its chronicle and a pressed tile beside it, and brushes where there is a world to paint. It
// stacks and closes as a Dashboard does ([[dashboards-and-html-pages]]) and wears the same frame.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HexMapEvent, HexMapPayload } from "../../chartValue";
import { useIsMobile } from "../../useDeviceMode";
import { CloseIcon } from "../CloseIcon";
import { FitIcon, MinusSquareIcon, PlusSquareIcon } from "../Icons";
import { SegToggle } from "../SegToggle";
import { useCoversCanvas } from "../useCoversCanvas";
import { useEscapeLayer } from "../escapeLayers";
import { useEscapeToClose } from "../useEscapeToClose";
import { HexMapCanvas, type HexMapHandle, type MapBrush } from "./HexMapCanvas";
import { hexWorld, LAKE } from "./hexMapData";
import { layersOf, MAP_PALETTE, cssOf, type MapMode } from "./hexMapPalette";
import { MapLegend, TileCard, useMapMode, useMapSettings, type OnHexMapAction } from "./HexMapView";
import { MARKED, OWN, YearScrubber, eventColor } from "./YearScrubber";
import { Chronicle, TilePanel } from "./WorldPanels";
import type { WorldNames, WorldNotes } from "./EditableName";
import { Inset, Trail, insetSize, shapeOf, tileName, useRegions, type WorldRegion } from "./regions";
import type { MapView } from "./hexMapPaint";
import { saveMapPicture } from "./mapPicture";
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

export function WorldSurface({ payload: top, title: topTitle, onClose, onAction, region, onRow, names: topNames, notes: topNotes, paint: topPaint }: {
  payload: HexMapPayload;
  title: string;
  onClose(): void;
  onAction?: OnHexMapAction;
  /** Makes the map inside a tile; without it there is no going in. */
  region?: WorldRegion;
  /** Opens a tile's own row, with its tables inside, on the map gone down to. */
  onRow?(chain: { tile: number }[], tile: number, name: string): void;
  /** The author's names, where a card upstream keeps them; without it a name is only read. */
  names?: WorldNames;
  /** The author's vault, for the notes about what is here. */
  notes?: WorldNotes;
  /** The paint on the world this map shows, as text; without it there are no brushes. */
  paint?: { value: string; onChange(next: string): void | Promise<unknown> };
}) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const map = useRef<HexMapHandle>(null);
  const mobile = useIsMobile();
  const mode = useMapMode(root);
  // The year and the layer are the whole world's, whichever of its maps is on screen.
  const { year, scrub, commit, layer, pickLayer, running } = useMapSettings(top, onAction);
  const { trail, opening, refused, goIn, goOut, cancel } = useRegions(top, region, year, layer);
  const openRow = (tile: number) => onRow?.(trail.map((s) => ({ tile: s.tile })), tile, tileName(trail[trail.length - 1]?.payload ?? top, tile, year));
  const inside = trail.length > 0, here = trail[trail.length - 1];
  const payload = here?.payload ?? top, title = here?.name ?? topTitle;
  // What the author changes, they change on the world itself.
  const names = inside ? undefined : topNames, notes = inside ? undefined : topNotes, paint = inside ? undefined : topPaint;
  const world = hexWorld(payload);
  const [size, setSize] = useState({ w: 0, h: 0, all: 0, tall: 0 });
  const [hover, setHover] = useState<{ tile: number; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [whole, setWhole] = useState(true);
  const lived = payload.years > 0;
  const [tab, setTab] = useState<"chronicle" | "tile">(lived ? "chronicle" : "tile");
  const [tool, setTool] = useState<Tool>("move");
  const [reach, setReach] = useState(1);
  const [biome, setBiome] = useState(7);
  const [grid, setGrid] = useState(true);
  const [finds, setFinds] = useState(true);
  const [unnamed, setUnnamed] = useState<number[]>([]);
  const [start, setStart] = useState<MapView | null>(null);

  const leave = (depth: number) => {
    const out = trail[depth];
    setStart(out?.back ?? null);
    setWhole(!out?.back);
    setPicked(out?.tile ?? null);
    setHover(null);
    goOut(depth);
  };
  const enter = async (tile: number) => {
    const seen = map.current?.seen(), back = seen && !seen.whole ? seen.view : null;
    setTool("move");
    setPicked(tile);
    setTab("tile");
    map.current?.lean(tile);
    if (await goIn(tile, back)) { setStart(null); setWhole(true); setPicked(null); setHover(null); return; }
    if (seen) map.current?.look(seen.view);
  };
  const enterNow = useRef(enter);
  enterNow.current = enter;
  const onOpen = useCallback((tile: number) => void enterNow.current(tile), []);

  useEscapeLayer(inside, () => leave(trail.length - 1));
  useEscapeLayer(opening !== null, cancel);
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
    const see = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight, all: all.clientWidth, tall: all.clientHeight }));
    see.observe(el);
    see.observe(all);
    return () => see.disconnect();
  }, []);

  // On a phone, and on a tablet held upright, the panel goes under the map, which gets the width.
  const narrow = size.all > 0 && size.all < 760;
  const stacked = narrow || (size.all < 1000 && size.tall > size.all);

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || t?.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t?.tagName ?? "")) return;
    if (t instanceof HTMLInputElement && t.type !== "checkbox") return;
    const pick = layersOf(payload)[Number(e.key) - 1];
    if (pick) pickLayer(pick.value);
    else if (e.key === "+" || e.key === "=") map.current?.zoom(1.4);
    else if (e.key === "-") map.current?.zoom(1 / 1.4);
    else if (e.key === "0") map.current?.fit();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const [saving, setSaving] = useState(false);
  const savePicture = async () => {
    if (!map.current || !root.current) return;
    setSaving(true);
    await saveMapPicture({ payload, layer, year, title, of: inside ? topTitle : undefined, grid, finds, seen: map.current.seen(), page: root.current });
    setSaving(false);
  };

  // What a whole map leaves beside and above it, for the buttons on it to keep clear of.
  const shape = shapeOf(payload);
  const blank = whole ? { x: Math.max(0, (size.w - size.h * shape) / 2), y: Math.max(0, (size.h - size.w / shape) / 2) } : { x: 0, y: 0 };
  const above = here && !stacked ? trail[trail.length - 2]?.payload ?? top : null;
  const inset = useMemo(() => {
    if (!above) return undefined;
    const { width, height } = insetSize(above), x0 = 10 + blank.x, y1 = size.h - 10 - blank.y;
    return { x0, y0: y1 - height, x1: x0 + width, y1 };
  }, [above, blank.x, blank.y, size.h]);
  const buttons = whole ? 2 : 3;
  const reserve = useMemo(() => [
    { x0: size.w - blank.x - 44, y0: blank.y, x1: size.w - blank.x, y1: blank.y + 14 + buttons * 34 },
    ...(inset ? [{ x0: inset.x0 - 2, y0: inset.y0 - 2, x1: inset.x1 + 2, y1: inset.y1 + 2 }] : []),
  ], [inset, size.w, blank.x, blank.y, buttons]);
  const onHover = useCallback((tile: number | null, x: number, y: number) => setHover(tile === null ? null : { tile, x, y }), []);
  const onPress = useCallback((tile: number) => { setPicked((t) => (t === tile ? null : tile)); setTab("tile"); }, []);
  const show = useCallback((tile: number) => { map.current?.show(tile); setPicked(tile); }, []);
  const jump = useCallback((e: HexMapEvent) => {
    void commit(e.year);
    if (e.tile !== null && e.tile < world.tiles) { map.current?.show(e.tile); setPicked(e.tile); }
  }, [commit, world]);

  const { stroke, onPaint, onEnd, onCancel } = usePainting(payload, paint, tool, biome);
  const brush = useMemo<MapBrush | null>(() => (tool === "move" || !paint ? null : { radius: reach, color: strokeColor(mode, tool, biome), onPaint, onEnd, onCancel }), [tool, !paint, reach, mode, biome, onPaint, onEnd, onCancel]); // eslint-disable-line react-hooks/exhaustive-deps
  const lands = useMemo(() => payload.biomes.map((name, i) => ({ name, i })).filter((b) => b.i > LAKE), [payload.biomes]);

  return (
    <div ref={root} className={`dashboard-overlay world-surface${stacked ? " world-surface--stacked" : ""}`} role="dialog" aria-label={topTitle} onPointerDown={(e) => e.stopPropagation()}>
      <div className="report-header">
        <Trail title={topTitle} trail={trail} onOut={leave} />
        <div className="report-header-actions">
          <button type="button" className="report-embed-btn" disabled={saving} title="The map as it is on screen, as a PNG" onClick={() => void savePicture()}>Save Picture</button>
          <button type="button" className="report-close" onClick={onClose} title="Close (Esc)" aria-label="Close"><CloseIcon size={16} /></button>
        </div>
      </div>
      <div className="world-surface__bar">
        <div className="world-surface__view">
        {narrow
          ? (
            <select className="sol-rules__select world-surface__select" aria-label="Layer" value={layer} onChange={(e) => pickLayer(e.target.value as typeof layer)}>
              {layersOf(payload).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          )
          : <SegToggle className="world-surface__seg" value={layer} options={layersOf(payload)} onChange={pickLayer} />}
          <label className="world-surface__check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />Hex grid</label>
          {payload.finds.length > 0 && <label className="world-surface__check" title="What is to be found, marked from closer in"><input type="checkbox" checked={finds} onChange={(e) => setFinds(e.target.checked)} />Finds</label>}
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
              <HexMapCanvas key={trail.map((s) => s.tile).join()} ref={map} payload={payload} start={start} reserve={reserve} finds={finds} scale onOpen={region ? onOpen : undefined} layer={layer} year={year} playing={running} width={size.w} height={size.h} fscale={mobile ? 1 : 1.1}
                selected={picked} brush={brush} stroke={stroke} grid={grid} onUnnamed={setUnnamed} onHover={onHover} onPress={onPress} onFit={setWhole} />
            )}
            <div className="world-surface__zoom" style={{ right: 10 + blank.x, top: 10 + blank.y }}>
              {!whole && <button type="button" className="report-close" title="Show the whole map" aria-label="Show the whole map" onClick={() => map.current?.fit()}><FitIcon size={14} /></button>}
              <button type="button" className="report-close" title="Zoom in" aria-label="Zoom in" onClick={() => map.current?.zoom(1.6)}><PlusSquareIcon size={14} /></button>
              <button type="button" className="report-close" title="Zoom out" aria-label="Zoom out" disabled={whole} onClick={() => map.current?.zoom(1 / 1.6)}><MinusSquareIcon size={14} /></button>
            </div>
            {above && inset && <Inset above={above} name={trail[trail.length - 2]?.name ?? topTitle} region={payload} layer={layer} year={year} left={inset.x0} bottom={size.h - inset.y1} onOut={() => leave(trail.length - 1)} />}
            {opening?.slow && <div className="world-opening" role="status">Opening {opening.name}</div>}
            {hover && !brush && <TileCard payload={payload} tile={hover.tile} year={year} owner={map.current?.ownerAt(hover.tile) ?? 0} mode={mode} x={hover.x} y={hover.y} width={size.w} height={size.h} />}
          </div>
          <div className="world-surface__legend"><MapLegend payload={payload} layer={layer} year={year} mode={mode} width={size.w} fs={1.1} unnamed={unnamed} marks={size.w > 700} finds={finds} /></div>
          {lived && (
            <div className="world-surface__foot">
              <YearScrubber autoFocus years={payload.years} year={year} events={payload.events} width={size.w} onYear={scrub} onCommit={(y) => void commit(y)} />
              {size.w >= 760 && (
                <div className="world-surface__keys">
                  {payload.events.some((e) => e.own) && <span><b className="world-surface__own" />{OWN}</span>}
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
            : <TilePanel payload={payload} tile={picked} year={year} title={inside ? title : "World"} mode={mode} onRow={onRow ? openRow : undefined} onGoIn={region ? onOpen : undefined} refused={refused && refused.tile === picked ? refused.why : null} names={names} notes={notes} onShow={show} onYear={(y) => void commit(y)} />}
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
  /** Tiles of strokes handed on whose world isn't back yet. */
  const sentTiles = useRef(new Set<number>());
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
    for (const t of tiles) sentTiles.current.add(t);
    if (q.busy) return;
    q.busy = true;
    try {
      for (let sent: string | null = null; q.text !== sent;) { sent = q.text; await now.current.paint?.onChange(sent ?? ""); }
    } finally {
      q.busy = false;
      q.text = null;
      sentTiles.current = new Set();
      setStroke(laid.current.size > 0 ? new Set(laid.current) : null);
    }
  }, []);
  const onCancel = useCallback(() => {
    laid.current = new Set();
    setStroke(sentTiles.current.size > 0 ? new Set(sentTiles.current) : null);
  }, []);
  return { stroke, onPaint, onEnd, onCancel };
}
