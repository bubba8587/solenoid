// [[C100]] chartIsAValue: the world map's canvas, panned and zoomed as US Map is (`usMapView.tsx`): the wheel about the
// pointer, only once its card is selected (`.ownwheel`); a drag; a double click back to the whole map. Off the canvas a
// pinch zooms it, and a brush takes the drag where one is given, two fingers still moving the map.
import { memo, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import { appThemeStore } from "../../appTheme";
import { canvasDrawn } from "../../canvasDrawn";
import { prefersReducedMotion } from "../../coarse";
import { clamp } from "../../nodes/mathUtils";
import { useAppFaces } from "../chartCore";
import { FigureScope } from "../seriesColors";
import { themeColor } from "../themeColor";
import { center, hexWorld, tileAt, tilesBetween, tilesWithin, type Box } from "./hexMapData";
import { HexMapPainter, SHOWN, type MapShow, type MapView } from "./hexMapPaint";
import type { KeptMark } from "./kept";
import type { QuestMark } from "./worldQuests";
import type { HexesAbove } from "./worldLevels";
import { frameOf } from "./hexMapShapes";
import { townView } from "./townPaint";
import { modeOn, type MapMode } from "./hexMapPalette";

export interface HexMapHandle {
  fit(): void;
  /** Brings a tile to the middle, closer in when the whole map shows. */
  show(tile: number): void;
  /** Brings tiles into the drawing together, leaving it be when they are there already. */
  frame(tiles: readonly number[]): void;
  zoom(factor: number): void;
  /** Draws in on a tile, as far as the sheets it has will stretch. */
  lean(tile: number): void;
  look(view: MapView): void;
  /** What the drawing shows: its view, its size, and whether that is the whole map. */
  seen(): { view: MapView; width: number; height: number; whole: boolean };
  /** The realm holding a tile in the year drawn, by its place counted from 1; 0 nobody. */
  ownerAt(tile: number): number;
}

export interface MapBrush {
  radius: number;
  /** What a stroke lays, drawn over the tiles it has covered. */
  color: string;
  /** The tiles the brush has just passed over, each time it moves. */
  onPaint(tiles: number[]): void;
  onEnd(): void;
  /** The press turned out to be no stroke: what it laid is thrown away. */
  onCancel(): void;
}

const CLICK_SLOP = 4;
const REST_MS = 130;
/** How long after the last frame names left behind by a running year are brought up. */
const NAMES_MS = 160;
const LEAN_MS = 240;

export const HexMapCanvas = memo(function HexMapCanvas({ payload, layer, year, playing = false, width, height, fscale = 1, selected = null, brush = null, stroke = null, show = SHOWN, above = null, country = 0, way = null, kept, quests, start = null, reserve, onHover, onUnnamed, onOpen, onPress, onFit, ref }: {
  payload: HexMapPayload;
  layer: HexMapLayer;
  year: number;
  /** The years are running, so what is slow to place keeps up less often. */
  playing?: boolean;
  width: number;
  height: number;
  fscale?: number;
  selected?: number | null;
  brush?: MapBrush | null;
  /** Tiles painted and not yet in the payload. */
  stroke?: ReadonlySet<number> | null;
  /** What is drawn besides the land; one object, kept between renders. */
  show?: MapShow;
  above?: HexesAbove | null;
  /** The realm this map is of, by its place counted from 1; its border is drawn and the rest veiled. */
  country?: number;
  /** A way to somewhere. */
  way?: readonly number[] | null;
  /** What wears a pin; one list, kept between renders. */
  kept?: readonly KeptMark[];
  /** Where something is asked for; one list, kept between renders. */
  quests?: readonly QuestMark[];
  /** The view to open on; the whole map without it. */
  start?: MapView | null;
  /** Parts something else lies over, where no name may go. */
  reserve?: readonly Box[];
  /** The tile under the pointer and where the pointer is on the drawing, or null once it leaves. */
  onHover?(tile: number | null, x: number, y: number): void;
  onPress?(tile: number): void;
  /** A double click on a tile; without it one goes back to the whole map. */
  onOpen?(tile: number): void;
  /** Whether the whole map shows, each time that changes. */
  onFit?(whole: boolean): void;
  /** The standing realms whose names found no room on the map, each time they change. */
  onUnnamed?(realms: number[]): void;
  ref?: Ref<HexMapHandle>;
}) {
  const scope = useContext(FigureScope) ?? undefined;
  const theme = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const faces = useAppFaces();
  const world = hexWorld(payload);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painter = useRef<HexMapPainter | null>(null);
  // A town is a small thing on a map wide enough for the most it might have been, so a first look goes to the town.
  const closeIn = !!payload.town && !show.bare;
  const view = useRef<MapView | null>(start);
  const whole = useRef(start === null && !closeIn);
  const settled = useRef(true);
  const rest = useRef(0);
  const frameReq = useRef(0);
  const told = useRef("");
  const behind = useRef(0);
  const leaning = useRef(0);
  const ink = useRef<{ theme: number; el: Element; mode: MapMode; accent: string } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [grabbing, setGrabbing] = useState(false);

  const frame = useMemo(() => frameOf(world), [world]);
  const fitK = Math.max(0.01, Math.min(width / (frame.x1 - frame.x0), height / (frame.y1 - frame.y0)));
  const maxK = Math.max(payload.town ? 190 : 64, fitK * 4);
  const home = (): MapView => ({ x: (frame.x0 + frame.x1) / 2, y: (frame.y0 + frame.y1) / 2, k: fitK });
  /** Keeps the map over the drawing: centered along a side it doesn't fill, else no gap at its edges. */
  const within = (v: MapView): MapView => {
    const k = clamp(v.k, fitK, maxK), hw = width / 2 / k, hh = height / 2 / k;
    const hold = (at: number, lo: number, hi: number, h: number) => (hi - lo <= 2 * h ? (lo + hi) / 2 : clamp(at, lo + h, hi - h));
    return { x: hold(v.x, frame.x0, frame.x1, hw), y: hold(v.y, frame.y0, frame.y1, hh), k };
  };

  const brushTiles = useMemo(() => (brush && hover !== null ? tilesWithin(world, hover, brush.radius) : []), [brush, hover, world]);
  // Everything a frame needs, read when it is drawn: a pan asks for frames without a render.
  const draw = () => {
    const canvas = canvasRef.current, p = painter.current;
    if (!canvas || !p || !faces || width <= 0 || height <= 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // A card is scaled with the canvas it sits on, so a map there draws finer than its own pixels.
    const own = window.devicePixelRatio || 1, dpr = width < 700 && canvas.closest(".react-flow__node") ? Math.min(3, own * 2) : own;
    const W = Math.round(width * dpr), H = Math.round(height * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    p.update(payload);
    view.current = whole.current ? home() : within(view.current ?? townView(payload, width, height) ?? home());
    const el = scope ?? canvas;
    // Read once a theme: reading a color asks the page for its styles, too much for every frame.
    if (ink.current?.theme !== theme || ink.current.el !== el) ink.current = { theme, el, mode: modeOn(el), accent: themeColor("--accent", "", el) };
    const { mode, accent } = ink.current;
    const late = p.draw(ctx, view.current, { layer, year, selected, hover: brush ? null : hover, show, above, country, way, kept, quests, brush: brushTiles, stroke: stroke && brush ? { tiles: stroke, color: brush.color } : null },
      { width, height, dpr, mode, accent, fscale, reserve, within: canvas }, { settled: settled.current, playing, patient: true });
    if (p.unfinished) ask();
    canvasDrawn(canvas);
    window.clearTimeout(behind.current);
    if (late) behind.current = window.setTimeout(ask, NAMES_MS);
    const missing = p.names.unnamed.join();
    if (missing !== told.current) { told.current = missing; onUnnamed?.(p.names.unnamed); }
  };
  const latest = useRef(draw);
  latest.current = draw;
  const ask = () => { if (!frameReq.current) frameReq.current = requestAnimationFrame(() => { frameReq.current = 0; latest.current(); }); };
  /** The view is on the move: the sheets slide until it rests, then are drawn at its own scale. */
  const move = (next: MapView) => {
    const v = within(next);
    view.current = v;
    const full = v.k <= fitK * 1.0001;
    if (full !== whole.current) { whole.current = full; onFit?.(full); }
    settled.current = false;
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => { settled.current = true; ask(); }, REST_MS);
    ask();
  };

  // Made in an effect, so the double mount of development and a remount each get sheets of their own.
  useLayoutEffect(() => {
    const p = new HexMapPainter(world, payload);
    painter.current = p;
    return () => { painter.current = null; p.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);
  useLayoutEffect(() => { latest.current(); }, [payload, world, layer, year, playing, width, height, fscale, selected, stroke, brush, brushTiles, show, above, country, way, kept, quests, reserve, hover, theme, faces, scope]);
  // In step with the unmount, or a last frame of a map just left would speak for the one that replaced it.
  useLayoutEffect(() => () => { cancelAnimationFrame(frameReq.current); cancelAnimationFrame(leaning.current); frameReq.current = 0; window.clearTimeout(rest.current); window.clearTimeout(behind.current); }, []);
  useLayoutEffect(() => {
    if (closeIn) onFit?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A map of another size starts whole.
  const size = `${world.cols}x${world.rows}`;
  const sized = useRef(size);
  if (sized.current !== size) { sized.current = size; whole.current = !closeIn; view.current = null; }

  /** A place on the page as one on the drawing, whatever scale the canvas around it is at. */
  const spot = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * width) / Math.max(1, r.width), y: ((e.clientY - r.top) * height) / Math.max(1, r.height) };
  };
  const at = (p: { x: number; y: number }): { x: number; y: number } => {
    const v = view.current ?? home();
    return { x: v.x + (p.x - width / 2) / v.k, y: v.y + (p.y - height / 2) / v.k };
  };
  const tileUnder = (p: { x: number; y: number }): number | null => { const w = at(p), t = tileAt(world, w.x, w.y); return t < 0 ? null : t; };
  const zoomAt = (p: { x: number; y: number }, factor: number) => {
    const v = view.current ?? home(), w = at(p), k = clamp(v.k * factor, fitK, maxK);
    move({ x: w.x - (p.x - width / 2) / k, y: w.y - (p.y - height / 2) / k, k });
  };

  const live = useRef({ zoomAt, spot });
  live.current = { zoomAt, spot };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.closest(".react-flow__node:not(.selected)")) return;
      e.preventDefault();
      e.stopPropagation();
      live.current.zoomAt(live.current.spot(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useImperativeHandle(ref, () => ({
    fit: () => move(home()),
    show: (tile) => {
      const [x, y] = center(world, tile), v = view.current ?? home();
      move({ x, y, k: Math.max(v.k, Math.min(maxK, fitK * 2)) });
    },
    frame: (tiles) => {
      const v = view.current ?? home(), at = tiles.map((t) => center(world, t)), xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 30 / v.k, w = width / 2 / v.k - pad, h = height / 2 / v.k - pad;
      if (x0 >= v.x - w && x1 <= v.x + w && y0 >= v.y - h && y1 <= v.y + h) return;
      move({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(fitK, Math.min(v.k, (width - 90) / Math.max(1, x1 - x0), (height - 90) / Math.max(1, y1 - y0))) });
    },
    lean: (tile) => {
      if (prefersReducedMotion()) return;
      const from = view.current ?? home(), [x, y] = center(world, tile), k = Math.min(maxK, from.k * 1.6), t0 = performance.now();
      cancelAnimationFrame(leaning.current);
      const step = (now: number) => {
        const t = clamp((now - t0) / LEAN_MS, 0, 1), e = 1 - (1 - t) ** 3;
        move({ x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e, k: from.k * (k / from.k) ** e });
        if (t < 1) leaning.current = requestAnimationFrame(step);
      };
      leaning.current = requestAnimationFrame(step);
    },
    look: (to) => { cancelAnimationFrame(leaning.current); move(to); },
    zoom: (factor) => zoomAt({ x: width / 2, y: height / 2 }, factor),
    seen: () => ({ view: view.current ?? home(), width, height, whole: whole.current }),
    ownerAt: (tile) => painter.current?.territory.owner[tile] ?? 0,
  }));

  const touched = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{ x: number; y: number; view: MapView; moved: boolean; last: number | null; paints: boolean } | null>(null);
  const pinch = useRef<{ dist: number; k: number; at: { x: number; y: number } } | null>(null);
  const point = (tile: number | null, p: { x: number; y: number }) => { setHover(tile); onHover?.(tile, p.x, p.y); };
  const lay = (from: number | null, to: number) => {
    if (!brush) return;
    const over = new Set<number>();
    for (const t of from === null ? [to] : tilesBetween(world, from, to)) for (const n of tilesWithin(world, t, brush.radius)) over.add(n);
    brush.onPaint([...over]);
  };
  const lift = (id: number) => {
    pointers.current.delete(id);
    if (pinch.current) {
      // The finger left behind carries on as a pan from where it is, as the canvas's own pinch does.
      const [left] = pointers.current.values();
      pinch.current = null;
      press.current = left && pointers.current.size === 1 ? { ...left, view: view.current ?? home(), moved: true, last: null, paints: false } : null;
      return;
    }
    const d = press.current;
    press.current = null;
    setGrabbing(false);
    if (d?.paints) brush?.onEnd();
    else if (d && !d.moved && d.last !== null) onPress?.(d.last);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const v = view.current ?? home(), step = (e.shiftKey ? 240 : 60) / v.k;
    const go: Partial<Record<string, () => void>> = {
      ArrowLeft: () => move({ ...v, x: v.x - step }), ArrowRight: () => move({ ...v, x: v.x + step }),
      ArrowUp: () => move({ ...v, y: v.y - step }), ArrowDown: () => move({ ...v, y: v.y + step }),
      "+": () => move({ ...v, k: v.k * 1.4 }), "=": () => move({ ...v, k: v.k * 1.4 }), "-": () => move({ ...v, k: v.k / 1.4 }), "0": () => move(home()),
    };
    const act = go[e.key];
    if (!act || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };

  return (
    <canvas
      ref={canvasRef}
      className="sol-hexmap__canvas ownwheel nodrag nopan"
      tabIndex={show.bare ? -1 : 0}
      role="img"
      aria-hidden={show.bare || undefined}
      aria-label={`World map, ${world.cols} by ${world.rows} tiles`}
      style={{ display: "block", pointerEvents: show.bare ? "none" : undefined, width, height, touchAction: "none", cursor: brush ? "crosshair" : grabbing ? "grabbing" : whole.current ? "default" : "grab" }}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        touched.current = e.pointerType === "touch";
        const el = e.currentTarget, p = spot(e);
        pointers.current.set(e.pointerId, p);
        if (pointers.current.size === 2) {
          // The first finger was the start of a pinch, not a stroke.
          if (press.current?.paints) brush?.onCancel();
          press.current = null;
          setGrabbing(false);
          // On a card a second finger is the canvas's own pinch.
          if (el.closest(".react-flow__node")) { pointers.current.clear(); return; }
          el.setPointerCapture(e.pointerId);
          const [a, b] = [...pointers.current.values()];
          pinch.current = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), k: (view.current ?? home()).k, at: at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) };
          return;
        }
        if (pointers.current.size > 2) return;
        el.setPointerCapture(e.pointerId);
        const tile = tileUnder(p);
        press.current = { ...p, view: view.current ?? home(), moved: false, last: tile, paints: !!brush };
        if (brush) { point(tile, p); if (tile !== null) lay(null, tile); }
      }}
      onPointerMove={(e) => {
        const p = spot(e);
        if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
        const two = pinch.current;
        if (two) {
          if (pointers.current.size < 2) return;
          const [a, b] = [...pointers.current.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const k = clamp((two.k * Math.hypot(a.x - b.x, a.y - b.y)) / two.dist, fitK, maxK);
          move({ x: two.at.x - (mx - width / 2) / k, y: two.at.y - (my - height / 2) / k, k });
          return;
        }
        const d = press.current;
        if (d && !d.paints) {
          if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < CLICK_SLOP) return;
          if (!d.moved) { d.moved = true; setGrabbing(true); point(null, p); }
          move({ ...d.view, x: d.view.x - (p.x - d.x) / d.view.k, y: d.view.y - (p.y - d.y) / d.view.k });
          return;
        }
        const tile = tileUnder(p);
        if (d && tile !== null && tile !== d.last) { lay(d.last, tile); d.last = tile; }
        if (e.pointerType !== "touch" || d) point(tile, p);
      }}
      onPointerUp={(e) => { lift(e.pointerId); if (e.pointerType === "touch") point(null, spot(e)); }}
      onPointerCancel={(e) => { if (press.current?.paints) brush?.onCancel(); press.current = null; lift(e.pointerId); }}
      onPointerLeave={(e) => { if (!press.current) point(null, spot(e)); }}
      // Two quick taps are two tiles picked, not a way out.
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (brush || touched.current) return;
        const tile = tileUnder(spot(e));
        if (!onOpen) move(home()); else if (tile !== null) onOpen(tile);
      }}
    />
  );
});
