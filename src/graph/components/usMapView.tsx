// [[C100]] chartIsAValue: the US Map figure, the same drawing on a card, a Display, a popup and a Report. The wheel zooms
// about the pointer and a drag pans, inside the figure only: on the canvas the wheel is the map's once its card is
// selected (`.ownwheel`), and `nodrag nopan` keep the card and the canvas still under a drag. A double click goes back to
// the whole map. A click on a state, a legend entry or a pin narrows what the map shows, on the map alone
// ([[chart-figure-catalog#US Map]]).
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChartOptions, MarkerShape } from "../nodes/chartOptions";
import type { UsMapPayload, UsMapLayer } from "../chartValue";
import {
  usMapGeometry, placePins, placeOn, zoomBox, panBox, fitBox, greatCircle, groundCircle, regionShape, inState, clusterPins,
  type Box, type PlacedPin,
} from "../geo/usMapLayout";
import { placeLabels, POSTAL, type LabelAsk } from "../geo/usMapLabels";
import { LEGEND_H, legendEntries, mapLegendFit, mapLegendSide } from "../geo/usMapLegend";
import { legendMaxRows, moreText } from "./figureRoom";
import { LEGEND_GAP, LegendAround, SCALE_H, SideScale, rowInsets } from "./SeriesLegend";
import { MoreList, useLeftOut } from "./MoreButton";
import { fitText, textWidth, useAppFaces } from "./textWidth";
import { useChartColors } from "./chartCore";
import { FigureScope, useSeriesColors } from "./seriesColors";
import { themeColor } from "./themeColor";
import { colormapRgb } from "../colormaps";
import { resolveColor, PALETTE } from "../palette";
import { ChartTitle, titleHeight } from "./chartTitle";
import { formatScalar } from "./format";
import { FitIcon } from "./Icons";

const NOTE_H = 14;
const PIN_R = 3.2;
/** Pin diameters in px across the size column's range, unless `size_min` and `size_max` say otherwise. */
const SIZE_D: [number, number] = [5, 18];
/** Pins nearer than this many px draw as one count, with `cluster` on. */
const CLUSTER_PX = 22;
/** How far a region's shading reaches past its outermost places, in px. */
const REGION_PAD = 7;
/** A shape column's values take these in turn. */
const SHAPES: readonly MarkerShape[] = ["circle", "square", "diamond", "triangle", "cross", "star", "wye"];
/** The longest a label draws, in px at the usual text size, before it ends in an ellipsis. */
const LABEL_MAX = 130;
/** What a permanent label is of: a text of the Labels table, a region, a pin, a state. Its size is
 *  beside a pin's. */
type LabelKind = "text" | "region" | "pin" | "state";
const LOOK: Record<LabelKind, { size: number; weight: number }> = {
  text: { size: 1.2, weight: 500 }, region: { size: 1.2, weight: 600 }, pin: { size: 1, weight: 400 }, state: { size: 1, weight: 400 },
};
/** The closest a map opens, so one pin comes with the state around it. */
const OPENS_CLOSEST = 6;
/** A press that moves less than this many px is a click, not a pan. */
const CLICK_SLOP = 4;

function ramp(t: number, cmap: string | undefined): string {
  const [r, g, b] = colormapRgb(cmap ?? "viridis", t) ?? colormapRgb("viridis", t) ?? [128, 128, 128];
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

/** A marker of radius about `r` at the origin, the area a circle of `r` would cover. */
function shapePath(shape: MarkerShape, r: number): string {
  switch (shape) {
    case "square": { const a = r * 0.886; return `M${-a},${-a}H${a}V${a}H${-a}Z`; }
    case "diamond": { const a = r * 1.25; return `M0,${-a}L${a * 0.8},0L0,${a}L${-a * 0.8},0Z`; }
    case "triangle": { const a = r * 1.35; return `M0,${-a}L${a * 0.866},${a * 0.5}L${-a * 0.866},${a * 0.5}Z`; }
    case "cross": { const a = r * 1.1, b = a / 3; return `M${-b},${-a}H${b}V${-b}H${a}V${b}H${b}V${a}H${-b}V${b}H${-a}V${-b}H${-b}Z`; }
    case "star": {
      let d = "";
      for (let k = 0; k < 10; k++) {
        const rad = k % 2 ? r * 0.55 : r * 1.35, t = (k * Math.PI) / 5 - Math.PI / 2;
        d += `${k ? "L" : "M"}${(Math.cos(t) * rad).toFixed(2)},${(Math.sin(t) * rad).toFixed(2)}`;
      }
      return `${d}Z`;
    }
    case "wye": {
      const a = r * 1.2, b = a * 0.3;
      let d = "";
      for (let k = 0; k < 3; k++) {
        const t = (k * 2 * Math.PI) / 3 - Math.PI / 2, c = Math.cos(t), s = Math.sin(t), pc = Math.cos(t + Math.PI / 2), ps = Math.sin(t + Math.PI / 2);
        d += `M${(pc * b).toFixed(2)},${(ps * b).toFixed(2)}L${(c * a + pc * b).toFixed(2)},${(s * a + ps * b).toFixed(2)}L${(c * a - pc * b).toFixed(2)},${(s * a - ps * b).toFixed(2)}L${(-pc * b).toFixed(2)},${(-ps * b).toFixed(2)}Z`;
      }
      return `${d}M0,0m${-b},0a${b},${b} 0 1,0 ${2 * b},0a${b},${b} 0 1,0 ${-2 * b},0`;
    }
    default: return `M${-r},0a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
  }
}

/** What the map is narrowed to: a state, or a color category (the pins' and the layers' groups alike). */
type Filter = { kind: "state"; id: string; name: string } | { kind: "cat"; name: string };
/** A label as placed: its middle, in map units. */
interface MapLabel { key: string; text: string; x: number; y: number }
type Hover = { x: number; y: number; body: ReactNode };
/** What a press began on, read before the press captures the pointer. */
type Pressed = { state?: string; pin?: number; cluster?: number[] };

const points = (d: [number, number][]) => d.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");

export const UsMapView = memo(function UsMapView({ payload, options, width: figW, height, fscale = 1 }: {
  payload: UsMapPayload; options: ChartOptions; width: number; height: number; fscale?: number;
}) {
  const { viz } = useChartColors();
  const colors = useSeriesColors();
  // Read where the figure draws: an HTML Page's slot sets its own land, borders and ink.
  const scope = useContext(FigureScope) ?? undefined;
  const land = themeColor("--surface-raised", "#2a2d31", scope);
  const border = themeColor("--border-strong", "#555", scope);
  const ink = themeColor("--text-dim", "#888", scope);
  const textInk = themeColor("--text", "#ddd", scope);
  const { paths, box: home } = usMapGeometry(payload.scope);
  const { pins, off } = useMemo(() => placePins(payload, payload.scope), [payload]);
  const [view, setView] = useState<Box>(home);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  // The other scope opens whole; the first is left to the fit below.
  const drawn = useRef(home);
  useEffect(() => {
    if (drawn.current === home) return;
    drawn.current = home;
    setView(home);
    setFilter(null);
  }, [home]);
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; view: Box; moved: boolean; on: Pressed } | null>(null);

  const title = options.title?.trim();
  const cats = payload.cCats ?? payload.groups;
  const legendAll = legendEntries(payload);
  const side = mapLegendSide(payload, options, figW, fscale);
  const inRow = rowInsets(side);
  const legendRoom = side.aside ? null : mapLegendFit(payload, figW - inRow.insetLeft - inRow.insetRight, fscale, legendMaxRows(figW, height, LEGEND_H * fscale));
  const notes = off + payload.skipped > 0 ? `${off + payload.skipped} off the map` : "";
  const topH = title ? titleHeight(fscale) : 0;
  const legendH = legendRoom ? legendRoom.lines * LEGEND_H * fscale : 0;
  const mapH = Math.max(40, height - topH - legendH - (legendH ? LEGEND_GAP : 0) - (notes ? NOTE_H * fscale : 0));
  // Beside the map a name takes a line, the color scale two, and the button for the rest one.
  const room = Math.max(1, Math.floor(mapH / (LEGEND_H * fscale)) - (payload.cRange ? Math.ceil(SCALE_H / (LEGEND_H * fscale)) : 0));
  const legend = legendAll.slice(0, legendRoom ? legendRoom.shown : legendAll.length <= room ? legendAll.length : room - 1);
  const mapTop = topH + (side.pos === "top" && legendH ? legendH + LEGEND_GAP : 0);
  // Beside its legend the map is as wide as it draws, and the two are centered.
  const width = side.aside ? Math.min(figW - side.width - LEGEND_GAP, Math.round((mapH * home.w) / home.h)) : figW;
  const spare = side.aside ? (figW - width - side.width - LEGEND_GAP) / 2 : 0;
  const mapRight = side.aside ? spare + (side.pos === "right" ? side.width + LEGEND_GAP : 0) : 0;

  // Frame units per screen pixel, as `meet` fits the box into the drawing.
  const unit = Math.max(view.w / width, view.h / mapH);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.closest(".react-flow__node:not(.selected)")) return;
      e.preventDefault();
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025));
      setView((v) => {
        const u = Math.max(v.w / r.width, v.h / r.height);
        const left = (r.width - v.w / u) / 2, top = (r.height - v.h / u) / 2;
        const fx = Math.min(1, Math.max(0, (e.clientX - r.left - left) / (v.w / u)));
        const fy = Math.min(1, Math.max(0, (e.clientY - r.top - top) / (v.h / u)));
        return zoomBox(v, home, factor, fx, fy);
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [home]);

  // What passes the filter: a pin, a layer's place, a ring's middle.
  const keep = useMemo(() => {
    if (!filter) return () => true;
    if (filter.kind === "state") return (lon: number, lat: number) => inState(filter.id, lon, lat);
    // By name, so upstream categories reordered or dropped never leave the chip naming one and the map showing another.
    return (_lon: number, _lat: number, cat?: number | null) => cat != null && (cats?.[cat] ?? "") === filter.name;
  }, [filter, cats]);
  // A pin's category for narrowing: its color category, else its region's group (the legend lists those then).
  const pinCat = (i: number): number | null => (payload.cCats ? (payload.c?.[i] ?? null) : (payload.region?.[i] ?? null));
  const shownPins = useMemo(
    () => (filter ? pins.filter((p) => keep(payload.lon[p.i], payload.lat[p.i], pinCat(p.i))) : pins),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pins, keep, payload],
  );

  // A layer's places in its groups' order, each place on the map or null, so a line breaks where a place can't be drawn.
  const layerPlaces = (l: UsMapLayer | undefined) => {
    if (!l) return [];
    const byGroup = new Map<number, { at: [number, number]; lonlat: [number, number]; k: number }[]>();
    // A state keeps a line only whole: a line that leaves the state would lead to nothing.
    const out = new Set<number>();
    for (let k = 0; k < l.lat.length; k++) {
      const g = l.group?.[k] ?? -1;
      if (!keep(l.lon[k], l.lat[k], g < 0 ? null : g)) { if (filter?.kind === "state") out.add(g); continue; }
      const at = placeOn(l.lon[k], l.lat[k], payload.scope);
      if (!at) continue;
      const list = byGroup.get(g) ?? [];
      list.push({ at, lonlat: [l.lon[k], l.lat[k]], k });
      byGroup.set(g, list);
    }
    return [...byGroup.entries()].filter(([group]) => !out.has(group)).map(([group, places]) => ({ group, places }));
  };
  const lines = useMemo(() => layerPlaces(payload.lines), [payload, keep]); // eslint-disable-line react-hooks/exhaustive-deps
  // The pins' own layers follow the pins shown: each region's group, each pin's ring, each pin's line to its second place.
  const regions = useMemo(() => {
    if (!payload.region) return [];
    const byGroup = new Map<number, { at: [number, number] }[]>();
    for (const p of shownPins) {
      const g = payload.region[p.i];
      const list = byGroup.get(g) ?? [];
      list.push({ at: [p.x, p.y] });
      byGroup.set(g, list);
    }
    return [...byGroup.entries()].map(([group, places]) => ({ group, places }));
  }, [payload, shownPins]);
  // Each region's tight shape, in map units so it holds still as the view zooms; the floor is about 12 px of the whole map.
  const homeUnit = Math.max(home.w / width, home.h / mapH);
  const regionPaths = useMemo(() => regions.map(({ group, places }) => {
    const shape = regionShape(places.map((p) => p.at), 12 * homeUnit);
    const d = shape.triangles.map((t) => `${points(t)}Z`).join("")
      + shape.links.map(([a, b]) => points([a, b])).join("")
      + shape.dots.map(([x, y]) => `M${x.toFixed(1)},${y.toFixed(1)}l0.01,0`).join("");
    return { group, places, d };
  }), [regions, homeUnit]);
  const rings = useMemo(() => {
    const miles = payload.ring;
    if (!miles) return [];
    const out: { i: number; d: string; ring: [number, number][] }[] = [];
    for (const p of shownPins) {
      const m = miles[p.i];
      if (m == null) continue;
      const ring = groundCircle(payload.lon[p.i], payload.lat[p.i], m).map(([lo, la]) => placeOn(lo, la, payload.scope)).filter((q): q is [number, number] => !!q);
      if (ring.length > 2) out.push({ i: p.i, d: `${points(ring)}Z`, ring });
    }
    return out;
  }, [payload, shownPins]);
  /** The Labels table's places: a state keeps the texts in it, a category all of them. */
  const texts = useMemo(() => {
    const l = payload.labels;
    if (!l) return [];
    return l.lat.flatMap((lat, k) => {
      const at = filter?.kind === "state" && !inState(filter.id, l.lon[k], lat) ? null : placeOn(l.lon[k], lat, payload.scope);
      return at ? [{ x: at[0], y: at[1], k }] : [];
    });
  }, [payload, filter]);
  const spokes = useMemo(() => {
    const { toLat, toLon } = payload;
    if (!toLat || !toLon) return [];
    const out: { i: number; places: { at: [number, number]; lonlat: [number, number] }[] }[] = [];
    for (const p of shownPins) {
      const la = toLat[p.i], lo = toLon[p.i];
      if (la == null || lo == null) continue;
      if (filter?.kind === "state" && !inState(filter.id, lo, la)) continue;
      const at = placeOn(lo, la, payload.scope);
      if (at) out.push({ i: p.i, places: [{ at: [p.x, p.y], lonlat: [payload.lon[p.i], payload.lat[p.i]] }, { at, lonlat: [lo, la] }] });
    }
    return out;
  }, [payload, shownPins, filter]);

  // A line's path, along the great circle with `geodesic` on; a stretch that leaves the map, or jumps between the insets, is left out.
  const linePath = (places: { at: [number, number]; lonlat: [number, number] }[]): string => {
    let d = "";
    for (let k = 1; k < places.length; k++) {
      const a = places[k - 1], b = places[k];
      const run = options.geodesic
        ? greatCircle(a.lonlat, b.lonlat).map(([lo, la]) => placeOn(lo, la, payload.scope))
        : [a.at, b.at];
      let pen = false;
      for (let j = 0; j < run.length; j++) {
        const p = run[j];
        const prev = j > 0 ? run[j - 1] : null;
        if (!p || (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) > (options.geodesic ? 120 : 1e9))) { pen = false; continue; }
        d += `${pen ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
        pen = true;
      }
    }
    return d;
  };

  const everything = (): [number, number][] => [
    ...shownPins.map((p): [number, number] => [p.x, p.y]),
    ...lines.flatMap((g) => g.places.map((p) => p.at)),
    ...spokes.map((s) => s.places[1].at),
    ...texts.map((t): [number, number] => [t.x, t.y]),
    ...rings.flatMap((r) => r.ring),
  ];
  const fit = () => setView(fitBox(everything(), home, mapH / width));
  // Framed once, as soon as it has something to show: rows that change afterwards never move the view.
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current) return;
    const pts = everything();
    if (!pts.length) return;
    opened.current = true;
    if (options.autofit !== false) setView(fitBox(pts, home, mapH / width, OPENS_CLOSEST));
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // A filter frames what it keeps, a state's whole outline with it.
  const fitTo = useRef(false);
  useEffect(() => {
    if (!fitTo.current) return;
    fitTo.current = false;
    const pts = everything();
    const s = filter?.kind === "state" ? paths.find((p) => p.id === filter.id) : undefined;
    if (s) pts.push([s.box.x, s.box.y], [s.box.x + s.box.w, s.box.y + s.box.h]);
    setView(pts.length ? fitBox(pts, home, mapH / width) : home);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const narrow = (next: Filter | null) => {
    setFilter((f) => (next && f && f.kind === next.kind && (f.kind === "state" ? f.id === (next as typeof f).id : f.name === (next as typeof f).name) ? null : next));
    fitTo.current = true;
  };

  const named = (color: string): string => (color in PALETTE ? resolveColor(color) : color);
  const groupNames = payload.cCats ?? payload.groups ?? [];
  const colorOf = (cat: number | null | undefined): string => {
    if (cat == null || cat < 0) return viz;
    const own = options.palette?.[(groupNames[cat] ?? "").trim().toLowerCase()];
    return own ? named(own) : colors[cat % colors.length];
  };
  const fill = (i: number): string => {
    const c = payload.c?.[i];
    if (c == null) return options.color ? named(options.color) : viz;
    if (payload.cCats) return colorOf(c);
    const [lo, hi] = payload.cRange ?? [0, 1];
    return ramp(hi > lo ? (c - lo) / (hi - lo) : 0.5, options.cmap);
  };
  const [dLo, dHi] = [options.size_min ?? SIZE_D[0], options.size_max ?? Math.max(SIZE_D[1], options.size_min ?? 0)];
  const radius = (i: number): number => {
    const base = options.markersize ?? PIN_R;
    const s = payload.s?.[i];
    if (s == null || !payload.sRange) return base;
    const [lo, hi] = payload.sRange;
    return (dLo + (hi > lo ? (s - lo) / (hi - lo) : 0.5) * (dHi - dLo)) / 2;
  };
  const baseShape: MarkerShape = typeof options.marker === "string" ? options.marker : "circle";
  const shapeOf = (i: number): MarkerShape => {
    const k = payload.symbol?.[i];
    return k == null ? baseShape : SHAPES[k % SHAPES.length];
  };

  // The hover card, beside the pointer inside the figure: in the figure's own pixels, so a zoomed canvas places it right.
  const at = (e: { clientX: number; clientY: number }) => {
    const el = wrapRef.current;
    const r = el?.getBoundingClientRect();
    if (!el || !r || r.width <= 0 || r.height <= 0) return { x: 0, y: 0 };
    return { x: ((e.clientX - r.left) * el.offsetWidth) / r.width, y: ((e.clientY - r.top) * el.offsetHeight) / r.height };
  };
  const show = (e: { clientX: number; clientY: number }, body: ReactNode) => { if (!drag.current) setHover({ ...at(e), body }); };
  const Row = ({ name, value, swatch }: { name: string; value: string; swatch?: string }) => (
    <div style={{ display: "flex", gap: 6, alignItems: "center", whiteSpace: "nowrap" }}>
      {swatch && <span style={{ width: 7, height: 7, borderRadius: "50%", background: swatch, flexShrink: 0 }} />}
      <span style={{ color: "var(--text-dim)" }}>{name}</span>
      <span style={{ marginLeft: "auto", paddingLeft: 8 }}>{value || "(blank)"}</span>
    </div>
  );
  const pinCard = (i: number) => (
    <>
      <div style={{ color: "var(--text)", fontWeight: 500, marginBottom: 2 }}>{payload.text?.[i] || `${payload.lat[i].toFixed(4)}, ${payload.lon[i].toFixed(4)}`}</div>
      {payload.names.hover?.map((name, j) => (
        <Row key={j} name={name} value={payload.hover?.[i]?.[j] ?? ""} swatch={name === payload.names.c ? fill(i) : undefined} />
      ))}
      {!payload.hover && payload.names.c && payload.c?.[i] != null && (
        <Row name={payload.names.c} value={payload.cCats ? payload.cCats[payload.c[i] as number] : formatScalar(payload.c[i] as number)} swatch={fill(i)} />
      )}
    </>
  );

  const pinByI = useMemo(() => new Map(pins.map((p) => [p.i, p])), [pins]);
  const clusters = useMemo(
    () => (options.cluster ? clusterPins(shownPins, CLUSTER_PX * unit) : null),
    [options.cluster, shownPins, unit],
  );
  const drawPin = (p: PlacedPin) => (
    <path
      key={p.i}
      data-pin={p.i}
      d={shapePath(shapeOf(p.i), radius(p.i))}
      transform={`translate(${p.x},${p.y}) scale(${unit})`}
      fill={fill(p.i)}
      style={{ cursor: pinCat(p.i) != null ? "pointer" : "default" }}
      onPointerEnter={(e) => show(e, pinCard(p.i))}
      onPointerMove={(e) => show(e, pinCard(p.i))}
      onPointerLeave={() => setHover(null)}
    />
  );

  const entry = (e: (typeof legendAll)[number]) => e.kind === "color"
    ? (
      <span key={`c${e.index}`} className="nodrag" onClick={(ev) => { ev.stopPropagation(); narrow({ kind: "cat", name: e.label }); }}
        style={{ display: "inline-flex", alignItems: "center", gap: 3, cursor: "pointer", opacity: filter?.kind === "cat" && filter.name !== e.label ? 0.45 : 1 }}>
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: colorOf(e.index) }} />{e.label || "(blank)"}
      </span>
    )
    : (
      <span key={`s${e.index}`} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
        <svg width={9} height={9} viewBox="-5 -5 10 10" style={{ display: "block" }}><path d={shapePath(SHAPES[e.index % SHAPES.length], 3.2)} fill={ink} /></svg>{e.label || "(blank)"}
      </span>
    );

  const zoomed = view.w < home.w - 0.5 || filter != null;
  const fs = 9 * fscale;

  // The labels that are always there, first come first placed: the person's own texts, region names, the pins' (a larger
  // pin ahead of a smaller one), then the states' in what room is left.
  const faces = useAppFaces();
  const labels = useMemo(() => {
    const placed: Record<LabelKind, MapLabel[]> = { text: [], region: [], pin: [], state: [] };
    let left = 0;
    const asks: (LabelAsk & { kind: LabelKind; key: string; text: string })[] = [];
    /** Asks for `text` centered on the first free of `at`, given its own width and height in map units. */
    const ask = (kind: LabelKind, key: string, text: string | undefined, at: (w: number, h: number) => [number, number][]) => {
      const whole = text?.trim();
      if (!whole) return;
      const px = fs * LOOK[kind].size, style = { weight: LOOK[kind].weight };
      const shown = fitText(whole, px, LABEL_MAX * fscale, style);
      const w = textWidth(shown, px, style) * unit, h = px * 1.15 * unit;
      asks.push({ kind, key, text: shown, w, h, at: at(w, h) });
    };
    const nearby = (x: number, y: number, h: number): [number, number][] => [0, -1, 1, -2, 2, -3, 3].map((k) => [x, y + k * h]);
    const alone = clusters ? clusters.filter((c) => c.members.length === 1).map((c) => pinByI.get(c.members[0])!) : shownPins;
    const blocked = [
      ...alone.map((p) => ({ x: p.x, y: p.y, r: radius(p.i) })),
      ...(clusters ?? []).filter((c) => c.members.length > 1).map((c) => ({ x: c.x, y: c.y, r: 13 })),
    ].map(({ x, y, r }) => ({ x: x - r * unit, y: y - r * unit, w: 2 * r * unit, h: 2 * r * unit }));

    for (const { x, y, k } of texts) ask("text", `t${k}`, payload.labels?.name[k], (_w, h) => nearby(x, y, h));
    if (options.regionlabels) for (const { group, places } of regions) {
      const x = places.reduce((t, p) => t + p.at[0], 0) / places.length, y = places.reduce((t, p) => t + p.at[1], 0) / places.length;
      ask("region", `r${group}`, groupNames[group], (_w, h) => nearby(x, y, h));
    }
    if (options.annotate) {
      const size = payload.s;
      const order = size ? [...alone].sort((a, b) => (size[b.i] ?? -Infinity) - (size[a.i] ?? -Infinity)) : alone;
      for (const p of order) ask("pin", `p${p.i}`, payload.text?.[p.i], (w, h) => {
        const r = (radius(p.i) + 3) * unit;
        return [[p.x + r + w / 2, p.y], [p.x - r - w / 2, p.y], [p.x, p.y - r - h / 2], [p.x, p.y + r + h / 2]];
      });
    }
    if (options.statelabels) for (const s of paths) {
      const { x, y, w: across, h: down } = s.nameAt;
      const fits = [s.name, POSTAL[s.id]].find((t) => (textWidth(t, fs) + 4) * unit <= across);
      if (fits && fs * 1.15 * unit <= down) ask("state", `s${s.id}`, fits, (_w, h) => ([[x, y], [x, y - h], [x, y + h]] as [number, number][]).filter(([, at]) => Math.abs(at - y) + h / 2 <= down / 2));
    }
    placeLabels(asks, blocked).forEach((at, n) => {
      const { kind, key, text } = asks[n];
      if (at) placed[kind].push({ key, text, x: at[0], y: at[1] }); else if (kind !== "state") left++;
    });
    return { ...placed, left };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, payload, paths, shownPins, texts, clusters, regions, unit, fs, faces]);
  // Told of labels left out, the Expand button is as wide as its count.
  const expandW = useLeftOut(labels.left) && labels.left > 0 ? textWidth(moreText(labels.left), 9) + 28 : 26;
  const drawLabels = (kind: LabelKind) => labels[kind].length > 0 && (
    <g pointerEvents="none" textAnchor="middle" fill={kind === "state" ? ink : textInk} fontWeight={LOOK[kind].weight}
      fontSize={fs * LOOK[kind].size} stroke={land} strokeWidth={2.5} strokeLinejoin="round" style={{ paintOrder: "stroke" }}>
      {labels[kind].map((l) => <text key={l.key} transform={`translate(${l.x},${l.y}) scale(${unit})`} dy="0.35em">{l.text}</text>)}
    </g>
  );
  const chip = { fontSize: fs, padding: "0 5px", lineHeight: 1.5, background: "var(--surface)", color: "var(--text-dim)", border: "1px solid var(--border)", borderRadius: 3, cursor: "pointer" } as const;
  const ramped = (to: string) => `linear-gradient(${to}, ${[0, 0.25, 0.5, 0.75, 1].map((t) => ramp(t, options.cmap)).join(",")})`;
  const legendEl = (legendAll.length > 0 || payload.cRange) && (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "center", fontSize: fs, lineHeight: `${LEGEND_H * fscale}px`, color: ink, overflow: "hidden", whiteSpace: "nowrap",
      ...(side.aside ? { width: side.width, height: mapH, flex: "none", flexDirection: "column", alignItems: "flex-start" }
        : { minHeight: legendH, paddingLeft: inRow.insetLeft, paddingRight: inRow.insetRight, flexWrap: "wrap", columnGap: 8, alignContent: "center" }),
    }}>
      {payload.cRange && (side.aside ? (
        <SideScale name={payload.names.c} low={formatScalar(payload.cRange[0])} high={formatScalar(payload.cRange[1])} ramp={ramped} fs={fscale} color={ink} width={side.width} />
      ) : (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexBasis: legend.length ? "100%" : undefined, justifyContent: "center" }}>
          <span>{payload.names.c} {formatScalar(payload.cRange[0])}</span>
          <span style={{ width: 80, height: 6, borderRadius: 2, background: ramped("to right") }} />
          <span>{formatScalar(payload.cRange[1])}</span>
        </span>
      ))}
      {legend.map((e) => (side.aside ? <div key={`${e.kind}${e.index}`} title={e.label} style={{ maxWidth: "100%", boxSizing: "border-box", padding: "0 4px", overflow: "hidden", textOverflow: "ellipsis", flex: "none" }}>{entry(e)}</div> : entry(e)))}
      {legend.length < legendAll.length && (
        <MoreList n={legendAll.length - legend.length} fs={fscale} title="Show the whole legend">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>{legendAll.map(entry)}</div>
        </MoreList>
      )}
    </div>
  );
  return (
    <div ref={wrapRef} style={{ width: figW, position: "relative" }}>
      {title && <ChartTitle text={title} fs={fscale} />}
      <LegendAround side={side} legend={legendEl} plot={width}>
      <svg
        ref={svgRef}
        className="ownwheel nodrag nopan"
        width={width}
        height={mapH}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ display: "block", cursor: drag.current?.moved ? "grabbing" : zoomed ? "grab" : "default", touchAction: "none" }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const t = e.target as Element;
          // A region or a ring lies over the states; the press reaches the state beneath it.
          const under = t.hasAttribute("data-pin") || t.hasAttribute("data-cluster") ? null
            : document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.hasAttribute("data-state"));
          const on: Pressed = {
            state: (under ?? t).getAttribute("data-state") ?? undefined,
            pin: t.hasAttribute("data-pin") ? Number(t.getAttribute("data-pin")) : undefined,
            cluster: t.hasAttribute("data-cluster") ? JSON.parse(t.getAttribute("data-cluster") ?? "[]") : undefined,
          };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, view, moved: false, on };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < CLICK_SLOP) return;
          d.moved = true;
          setHover(null);
          setView(panBox(d.view, home, -(e.clientX - d.x) * unit, -(e.clientY - d.y) * unit));
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved) return;
          if (d.on.cluster) { setView(fitBox(d.on.cluster.map((i) => pinByI.get(i)).filter((p): p is PlacedPin => !!p).map((p) => [p.x, p.y]), home, mapH / width)); return; }
          if (d.on.pin != null) { const c = pinCat(d.on.pin); if (c != null) narrow({ kind: "cat", name: cats?.[c] ?? "" }); return; }
          if (d.on.state) { const s = paths.find((p) => p.id === d.on.state); if (s) narrow({ kind: "state", id: s.id, name: s.name }); }
        }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => { e.stopPropagation(); setView(home); }}
      >
        <g fill={land} stroke={border} strokeWidth={0.6 * unit} strokeLinejoin="round">
          {paths.map((s) => (
            <path key={s.id} d={s.d} data-state={s.id} style={{ cursor: "pointer" }}
              fillOpacity={filter?.kind === "state" && filter.id !== s.id ? 0.55 : 1} />
          ))}
        </g>
        {/* An area shows no hover card, a state's nor a region's: the pointer is over one almost everywhere. */}
        {regionPaths.map(({ group, d }) => (
          <g key={group} opacity={0.22} pointerEvents="none">
            <path d={d} fill={colorOf(group)} stroke={colorOf(group)} strokeWidth={2 * REGION_PAD * unit} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ))}
        {drawLabels("state")}
        {rings.map(({ i, d }) => {
          const card = (
            <>
              <div style={{ color: "var(--text)", fontWeight: 500, marginBottom: 2 }}>{payload.text?.[i] || "Ring"}</div>
              <Row name="Radius" value={`${formatScalar(payload.ring![i] as number)} mi`} swatch={fill(i)} />
            </>
          );
          return (
            <g key={i}>
              <path d={d} fill={fill(i)} fillOpacity={0.06} stroke={fill(i)} strokeOpacity={0.8} strokeWidth={1.2 * unit} strokeDasharray={`${4 * unit} ${3 * unit}`} pointerEvents="none" />
              {/* A ring's card shows on its edge alone, a few px either side of the dashes. */}
              <path d={d} fill="none" stroke="transparent" strokeWidth={8 * unit} pointerEvents="stroke"
                onPointerEnter={(e) => show(e, card)} onPointerMove={(e) => show(e, card)} onPointerLeave={() => setHover(null)} />
            </g>
          );
        })}
        {spokes.map(({ i, places }) => (
          <path key={`s${i}`} d={linePath(places)} fill="none" stroke={fill(i)} strokeOpacity={0.55} strokeWidth={(options.linewidth ?? 1) * unit} strokeLinecap="round" pointerEvents="none" />
        ))}
        {/* Lines show no hover card: a line is a hair-thin target, and the pins at its ends carry the cards. */}
        {lines.map(({ group, places }) => (
          <path key={group} d={linePath(places)} fill="none" stroke={colorOf(group)} strokeOpacity={0.85}
            strokeWidth={(options.linewidth ?? 1.6) * unit} strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />
        ))}
        <g stroke={land} strokeWidth={0.6 * unit} fillOpacity={options.alpha ?? 0.9}>
          {clusters
            ? clusters.map((c) => c.members.length === 1
              ? drawPin(pinByI.get(c.members[0])!)
              : (
                <g key={`c${c.members[0]}`} transform={`translate(${c.x},${c.y}) scale(${unit})`} style={{ cursor: "zoom-in" }}
                  onPointerEnter={(e) => show(e, <div style={{ color: "var(--text)" }}>{c.members.length} pins</div>)}
                  onPointerLeave={() => setHover(null)}>
                  <circle r={7 + Math.min(6, Math.log2(c.members.length) * 1.5)} fill={viz} data-cluster={JSON.stringify(c.members)} />
                  <text textAnchor="middle" dy="0.35em" fontSize={8} fill="var(--node-accent-ink, #fff)" stroke="none" pointerEvents="none" fillOpacity={1}>{c.members.length}</text>
                </g>
              ))
            : shownPins.map(drawPin)}
        </g>
        {(["pin", "region", "text"] as const).map((k) => <g key={k}>{drawLabels(k)}</g>)}
      </svg>
      </LegendAround>
      {/* Clear of the card's Expand button, which holds the corner. */}
      <div style={{ position: "absolute", right: Math.max(expandW, mapRight + 2), top: mapTop + 2, display: "flex", gap: 3, alignItems: "center" }}>
        {filter && (
          <button type="button" className="nodrag" title="Show everything" style={chip}
            onClick={(e) => { e.stopPropagation(); setFilter(null); fitTo.current = true; }}>
            {filter.name || "(blank)"} ✕
          </button>
        )}
        {(pins.length > 0 || lines.length > 0 || texts.length > 0) && (
          <button type="button" className="nodrag" title="Fit to what the map shows" aria-label="Fit" style={{ ...chip, padding: 3, display: "inline-flex" }}
            onClick={(e) => { e.stopPropagation(); fit(); }}>
            <FitIcon size={12 * fscale} />
          </button>
        )}
      </div>
      {hover && (
        <div style={{
          position: "absolute", pointerEvents: "none", zIndex: 2, whiteSpace: "nowrap",
          // Beside the pointer on the side with room: right of it in the map's left half, left of it in the right half,
          // below it in the top half, above it in the bottom half, so the card stays inside the figure.
          ...(hover.x < figW / 2 ? { left: hover.x + 12 } : { right: figW - hover.x + 12 }),
          ...(hover.y < mapTop + mapH / 2 ? { top: hover.y + 12 } : { bottom: (wrapRef.current?.offsetHeight ?? height) - hover.y + 12 }),
          fontSize: 11, padding: "3px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", minWidth: 90, maxWidth: 240,
        }}>
          {hover.body}
        </div>
      )}
      {notes && <div style={{ height: NOTE_H * fscale, fontSize: fs, color: ink, textAlign: "center" }}>{notes}</div>}
    </div>
  );
});
