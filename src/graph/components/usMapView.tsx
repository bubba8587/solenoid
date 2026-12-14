// [[C100]] chartIsAValue: the US Map figure, the same drawing on a card, a Display, a popup and a Report. The wheel zooms
// about the pointer and a drag pans, inside the figure only: on the canvas the wheel is the map's once its card is
// selected (`.ownwheel`), and `nodrag nopan` keep the card and the canvas still under a drag. A double click goes back to
// the whole map. A click on a state, a legend entry or a pin narrows what the map shows, on the map alone
// ([[chart-figure-catalog#US Map]]).
import { memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChartOptions, MarkerShape } from "../nodes/chartOptions";
import type { UsMapPayload, UsMapLayer } from "../chartValue";
import {
  usMapGeometry, placePins, placeOn, zoomBox, panBox, fitBox, greatCircle, groundCircle, regionShape, inState, clusterPins,
  type Box, type PlacedPin,
} from "../geo/usMapLayout";
import { legendEntries, legendLines } from "../geo/usMapLegend";
import { useChartColors } from "./chartCore";
import { FigureScope, useSeriesColors } from "./seriesColors";
import { themeColor } from "./themeColor";
import { colormapRgb } from "../colormaps";
import { resolveColor, PALETTE } from "../palette";
import { ChartTitle, titleHeight } from "./chartTitle";
import { formatScalar } from "./format";
import { FitIcon } from "./Icons";

const LEGEND_H = 16;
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
/** The marker where lines from pins end (a base), its radius in px. */
const END_R = 5.5;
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
type Filter = { kind: "state"; id: string; name: string } | { kind: "cat"; index: number; name: string };
type Hover = { x: number; y: number; body: ReactNode };
/** What a press began on, read before the press captures the pointer. */
type Pressed = { state?: string; pin?: number; cluster?: number[] };

const points = (d: [number, number][]) => d.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");

export const UsMapView = memo(function UsMapView({ payload, options, width, height, fscale = 1 }: {
  payload: UsMapPayload; options: ChartOptions; width: number; height: number; fscale?: number;
}) {
  const { viz } = useChartColors();
  const colors = useSeriesColors();
  // Read where the figure draws: an HTML Page's slot sets its own land, borders and ink.
  const scope = useContext(FigureScope) ?? undefined;
  const land = themeColor("--surface-raised", "#2a2d31", scope);
  const border = themeColor("--border-strong", "#555", scope);
  const ink = themeColor("--text-dim", "#888", scope);
  const { paths, box: home } = usMapGeometry(payload.scope);
  const { pins, off } = useMemo(() => placePins(payload, payload.scope), [payload]);
  const [view, setView] = useState<Box>(home);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  useEffect(() => { setView(home); setFilter(null); }, [home]);
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; view: Box; moved: boolean; on: Pressed } | null>(null);

  const title = options.title?.trim();
  const cats = payload.cCats ?? payload.groups;
  const legend = legendEntries(payload);
  const legendH = legendLines(payload, width, fscale) * LEGEND_H * fscale;
  const notes = off + payload.skipped > 0 ? `${off + payload.skipped} off the map` : "";
  const topH = title ? titleHeight(fscale) : 0;
  const mapH = Math.max(40, height - topH - legendH - (notes ? NOTE_H * fscale : 0));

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
    return (_lon: number, _lat: number, cat?: number | null) => cat === filter.index;
  }, [filter]);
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
    for (let k = 0; k < l.lat.length; k++) {
      const g = l.group?.[k] ?? -1;
      if (!keep(l.lon[k], l.lat[k], g < 0 ? null : g)) continue;
      const at = placeOn(l.lon[k], l.lat[k], payload.scope);
      if (!at) continue;
      const list = byGroup.get(g) ?? [];
      list.push({ at, lonlat: [l.lon[k], l.lat[k]], k });
      byGroup.set(g, list);
    }
    return [...byGroup.entries()].map(([group, places]) => ({ group, places }));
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
    const out: { i: number; d: string }[] = [];
    for (const p of shownPins) {
      const m = miles[p.i];
      if (m == null) continue;
      const ring = groundCircle(payload.lon[p.i], payload.lat[p.i], m).map(([lo, la]) => placeOn(lo, la, payload.scope)).filter((q): q is [number, number] => !!q);
      if (ring.length > 2) out.push({ i: p.i, d: `${points(ring)}Z` });
    }
    return out;
  }, [payload, shownPins]);
  const spokes = useMemo(() => {
    const { toLat, toLon } = payload;
    if (!toLat || !toLon) return [];
    const out: { i: number; places: { at: [number, number]; lonlat: [number, number] }[] }[] = [];
    for (const p of shownPins) {
      const la = toLat[p.i], lo = toLon[p.i];
      if (la == null || lo == null) continue;
      const at = placeOn(lo, la, payload.scope);
      if (at) out.push({ i: p.i, places: [{ at: [p.x, p.y], lonlat: [payload.lon[p.i], payload.lat[p.i]] }, { at, lonlat: [lo, la] }] });
    }
    return out;
  }, [payload, shownPins]);

  // Each place the lines end at, once however many lines reach it (a base its sites share), in the first such pin's color.
  const ends = useMemo(() => {
    const byPlace = new Map<string, { at: [number, number]; i: number; count: number }>();
    for (const { i, places } of spokes) {
      const at = places[1].at, k = `${at[0].toFixed(1)},${at[1].toFixed(1)}`;
      const hit = byPlace.get(k);
      if (hit) hit.count++; else byPlace.set(k, { at, i, count: 1 });
    }
    return [...byPlace.values()];
  }, [spokes]);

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
  ];
  const fit = () => setView(fitBox(everything(), home));
  // A filter frames what it keeps, a state's whole outline with it.
  const fitTo = useRef(false);
  useEffect(() => {
    if (!fitTo.current) return;
    fitTo.current = false;
    const pts = everything();
    const s = filter?.kind === "state" ? paths.find((p) => p.id === filter.id) : undefined;
    if (s) pts.push([s.box.x, s.box.y], [s.box.x + s.box.w, s.box.y + s.box.h]);
    setView(pts.length ? fitBox(pts, home) : home);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const narrow = (next: Filter | null) => {
    setFilter((f) => (next && f && f.kind === next.kind && (f.kind === "state" ? f.id === (next as typeof f).id : f.index === (next as typeof f).index) ? null : next));
    fitTo.current = true;
  };

  const colorOf = (cat: number | null | undefined): string =>
    cat == null || cat < 0 ? viz : colors[cat % colors.length];
  const fill = (i: number): string => {
    const c = payload.c?.[i];
    if (c == null) return options.color ? (options.color in PALETTE ? resolveColor(options.color) : options.color) : viz;
    if (payload.cCats) return colorOf(c);
    const [lo, hi] = payload.cRange ?? [0, 1];
    return ramp(hi > lo ? (c - lo) / (hi - lo) : 0.5, options.cmap);
  };
  const [dLo, dHi] = [options.size_min ?? SIZE_D[0], options.size_max ?? Math.max(SIZE_D[1], options.size_min ?? 0)];
  const radius = (i: number): number => {
    const base = (options.markersize ? Math.sqrt(options.markersize) : PIN_R);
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

  // The hover card, beside the pointer inside the figure.
  const at = (e: { clientX: number; clientY: number }) => {
    const r = wrapRef.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 };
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
  const groupCard = (kind: string, groupName: string | undefined, group: number, count: number) => (
    <>
      <div style={{ color: "var(--text)", fontWeight: 500, marginBottom: 2 }}>{group >= 0 ? (cats?.[group] || "(blank)") : kind}</div>
      <Row name={groupName ?? kind} value={`${count} place${count === 1 ? "" : "s"}`} swatch={colorOf(group)} />
    </>
  );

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
      style={{ cursor: payload.cCats ? "pointer" : "default" }}
      onPointerEnter={(e) => show(e, pinCard(p.i))}
      onPointerMove={(e) => show(e, pinCard(p.i))}
      onPointerLeave={() => setHover(null)}
    />
  );

  const zoomed = view.w < home.w - 0.5 || filter != null;
  const fs = 9 * fscale;
  const chip = { fontSize: fs, padding: "0 5px", lineHeight: 1.5, background: "var(--surface)", color: "var(--text-dim)", border: "1px solid var(--border)", borderRadius: 3, cursor: "pointer" } as const;
  return (
    <div ref={wrapRef} style={{ width, position: "relative" }}>
      {title && <ChartTitle text={title} fs={fscale} />}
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
          if (d.on.cluster) { setView(fitBox(d.on.cluster.map((i) => pins.find((p) => p.i === i)).filter((p): p is PlacedPin => !!p).map((p) => [p.x, p.y]), home)); return; }
          if (d.on.pin != null) { const c = pinCat(d.on.pin); if (c != null) narrow({ kind: "cat", index: c, name: cats?.[c] ?? "" }); return; }
          if (d.on.state) { const s = paths.find((p) => p.id === d.on.state); if (s) narrow({ kind: "state", id: s.id, name: s.name }); }
        }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => { e.stopPropagation(); setView(home); }}
      >
        <g fill={land} stroke={border} strokeWidth={0.6 * unit} strokeLinejoin="round">
          {paths.map((s) => (
            <path key={s.id} d={s.d} data-state={s.id} style={{ cursor: "pointer" }}
              fillOpacity={filter?.kind === "state" && filter.id !== s.id ? 0.55 : 1}
              onPointerEnter={(e) => show(e, <div style={{ color: "var(--text)" }}>{s.name}</div>)}
              onPointerMove={(e) => show(e, <div style={{ color: "var(--text)" }}>{s.name}</div>)} />
          ))}
        </g>
        {regionPaths.map(({ group, places, d }) => {
          const card = groupCard("Region", payload.names.region, group, places.length);
          return (
            <g key={group} opacity={0.22} onPointerEnter={(e) => show(e, card)} onPointerMove={(e) => show(e, card)} onPointerLeave={() => setHover(null)}>
              <path d={d} fill={colorOf(group)} stroke={colorOf(group)} strokeWidth={2 * REGION_PAD * unit} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          );
        })}
        {rings.map(({ i, d }) => {
          const card = (
            <>
              <div style={{ color: "var(--text)", fontWeight: 500, marginBottom: 2 }}>{payload.text?.[i] || "Ring"}</div>
              <Row name="Radius" value={`${formatScalar(payload.ring![i] as number)} mi`} swatch={fill(i)} />
            </>
          );
          return (
            <path key={i} d={d} fill={fill(i)} fillOpacity={0.06} stroke={fill(i)} strokeOpacity={0.8} strokeWidth={1.2 * unit} strokeDasharray={`${4 * unit} ${3 * unit}`}
              onPointerEnter={(e) => show(e, card)} onPointerMove={(e) => show(e, card)} onPointerLeave={() => setHover(null)} />
          );
        })}
        {spokes.map(({ i, places }) => (
          <path key={`s${i}`} d={linePath(places)} fill="none" stroke={fill(i)} strokeOpacity={0.55} strokeWidth={(options.linewidth ?? 1) * unit} strokeLinecap="round"
            onPointerEnter={(e) => show(e, pinCard(i))} onPointerMove={(e) => show(e, pinCard(i))} onPointerLeave={() => setHover(null)} />
        ))}
        {lines.map(({ group, places }) => {
          const card = groupCard("Line", payload.lines?.groupName, group, places.length);
          return (
            <path key={group} d={linePath(places)} fill="none" stroke={colorOf(group)} strokeOpacity={0.85}
              strokeWidth={(options.linewidth ?? 1.6) * unit} strokeLinejoin="round" strokeLinecap="round"
              onPointerEnter={(e) => show(e, card)} onPointerMove={(e) => show(e, card)} onPointerLeave={() => setHover(null)} />
          );
        })}
        <g stroke={land} strokeWidth={0.6 * unit} fillOpacity={options.alpha ?? 0.9}>
          {clusters
            ? clusters.map((c) => c.members.length === 1
              ? drawPin(shownPins.find((p) => p.i === c.members[0])!)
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
        {ends.map(({ at, i, count }) => {
          const cat = payload.cCats && payload.c?.[i] != null ? payload.cCats[payload.c[i] as number] : undefined;
          const card = (
            <>
              <div style={{ color: "var(--text)", fontWeight: 500, marginBottom: 2 }}>{cat || "Line end"}</div>
              <Row name="Lines here" value={String(count)} swatch={fill(i)} />
            </>
          );
          return (
            <path key={`e${i}`} d={shapePath("square", END_R)} transform={`translate(${at[0]},${at[1]}) scale(${unit})`}
              fill={fill(i)} stroke={land} strokeWidth={1.4} vectorEffect="non-scaling-stroke"
              onPointerEnter={(e) => show(e, card)} onPointerMove={(e) => show(e, card)} onPointerLeave={() => setHover(null)} />
          );
        })}
      </svg>
      <div style={{ position: "absolute", right: 2, top: topH + 2, display: "flex", gap: 3, alignItems: "center" }}>
        {filter && (
          <button type="button" className="nodrag" title="Show everything" style={chip}
            onClick={(e) => { e.stopPropagation(); setFilter(null); fitTo.current = true; }}>
            {filter.name || "(blank)"} ✕
          </button>
        )}
        {(pins.length > 0 || lines.length > 0) && (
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
          ...(hover.x < width / 2 ? { left: hover.x + 12 } : { right: width - hover.x + 12 }),
          ...(hover.y < (topH + mapH) / 2 ? { top: hover.y + 12 } : { bottom: (wrapRef.current?.offsetHeight ?? height) - hover.y + 12 }),
          fontSize: 11, padding: "3px 6px", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", minWidth: 90, maxWidth: 240,
        }}>
          {hover.body}
        </div>
      )}
      {legendH > 0 && (
        <div style={{ minHeight: legendH, display: "flex", flexWrap: "wrap", columnGap: 8, alignItems: "center", alignContent: "center", justifyContent: "center", fontSize: fs, lineHeight: `${LEGEND_H * fscale}px`, color: ink, overflow: "hidden", whiteSpace: "nowrap" }}>
          {payload.cRange && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexBasis: legend.length ? "100%" : undefined, justifyContent: "center" }}>
              <span>{payload.names.c} {formatScalar(payload.cRange[0])}</span>
              <span style={{ width: 80, height: 6, borderRadius: 2, background: `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((t) => ramp(t, options.cmap)).join(",")})` }} />
              <span>{formatScalar(payload.cRange[1])}</span>
            </span>
          )}
          {legend.map((e) => e.kind === "color"
            ? (
              <span key={`c${e.index}`} className="nodrag" onClick={(ev) => { ev.stopPropagation(); narrow({ kind: "cat", index: e.index, name: e.label }); }}
                style={{ display: "inline-flex", alignItems: "center", gap: 3, cursor: "pointer", opacity: filter?.kind === "cat" && filter.index !== e.index ? 0.45 : 1 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: colorOf(e.index) }} />{e.label || "(blank)"}
              </span>
            )
            : (
              <span key={`s${e.index}`} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                <svg width={9} height={9} viewBox="-5 -5 10 10" style={{ display: "block" }}><path d={shapePath(SHAPES[e.index % SHAPES.length], 3.2)} fill={ink} /></svg>{e.label || "(blank)"}
              </span>
            ))}
        </div>
      )}
      {notes && <div style={{ height: NOTE_H * fscale, fontSize: fs, color: ink, textAlign: "center" }}>{notes}</div>}
    </div>
  );
});
