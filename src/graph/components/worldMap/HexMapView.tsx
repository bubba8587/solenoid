// [[C100]] chartIsAValue: the world map figure, the same drawing on a card, a Display, a popup, a Dashboard and a Report:
// the map, what its colors mean, and the years to move through. Scrubbing is the drawing's own; the year goes to the card
// that made the map once, when the scrubber says so, and nowhere where there is no way back to it or the year is wired.
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import type { ChartOptions } from "../../nodes/chartOptions";
import { appThemeStore } from "../../appTheme";
import { IS_COARSE, stopDragStart } from "../../coarse";
import { clamp } from "../../nodes/mathUtils";
import { FitIcon } from "../Icons";
import { HexMapCanvas, type HexMapHandle } from "./HexMapCanvas";
import { hexWorld, peopleAt, riverOf, stands, LAKE, type HexWorld } from "./hexMapData";
import { MAP_PALETTE, cssOf, layerScale, layersOf, modeOn, realmColor, type MapMode } from "./hexMapPalette";
import { YearScrubber } from "./YearScrubber";
import "../RulesPopup.css";
import "./HexMapView.css";

/** What a person changed on the map: the year they came to rest on, or the layer. */
export interface HexMapAction { year?: number; layer?: HexMapLayer }
export type OnHexMapAction = (a: HexMapAction) => void | Promise<unknown>;

/** The year and layer on screen: moved here at once, sent on where they can be, and following the payload when it
 *  changes under them. Shared by the figure and the World surface. */
export function useMapSettings(payload: HexMapPayload, onAction: OnHexMapAction | undefined) {
  const [year, setYear] = useState(payload.year);
  const [layer, setLayer] = useState(payload.layer);
  const [playing, setPlaying] = useState(false);
  const moving = useRef(false);
  const mine = useRef<number | null>(null);
  useEffect(() => {
    // An answer to an earlier year, come back after the hand moved on.
    if (moving.current || mine.current !== null) return;
    setYear(clamp(payload.year, 0, payload.years));
  }, [payload.year, payload.years]);
  useEffect(() => { setLayer(payload.layer); }, [payload.layer]);
  const send = useRef(onAction);
  send.current = onAction;
  const setsYear = !payload.yearWired;
  const scrub = useCallback((y: number) => { moving.current = true; setYear(y); }, []);
  // One year at a time: the newest waits for the graph to take the last one in.
  const commit = useCallback(async (y: number) => {
    moving.current = false;
    setYear(y);
    if (!send.current || !setsYear) return;
    const busy = mine.current !== null;
    mine.current = y;
    if (busy) return;
    try {
      for (let sent: number | null = null; mine.current !== sent;) { sent = mine.current; await send.current?.({ year: sent ?? 0 }); }
    } finally { mine.current = null; }
  }, [setsYear]);
  const pickLayer = useCallback((l: HexMapLayer) => { setLayer(l); void send.current?.({ layer: l }); }, []);
  return { year, scrub, commit, layer, pickLayer, playing, setPlaying };
}

/** What a tile is, in words, at a year. */
export function tileFacts(payload: HexMapPayload, world: HexWorld, rivers: Uint16Array, tile: number, year: number, owner: number) {
  const wet = world.biome[tile] <= LAKE;
  const s = payload.settlements.find((t) => t.tile === tile && peopleAt(t, year, payload.censusEvery) > 0);
  const realm = owner > 0 ? payload.realms[owner - 1] : undefined;
  return {
    land: payload.biomes[world.biome[tile]] ?? "",
    wet,
    height: `${world.elevation[tile].toLocaleString("en-US")} m`,
    climate: `${world.temperature[tile]} °C, ${world.rainfall[tile].toLocaleString("en-US")} mm of rain`,
    river: rivers[tile] > 0 && !wet ? payload.rivers[rivers[tile] - 1]?.name : undefined,
    feeds: wet ? undefined : Math.round(world.feeds[tile]).toLocaleString("en-US"),
    realm,
    settlement: s && {
      name: s.name, people: Math.round(peopleAt(s, year, payload.censusEvery)).toLocaleString("en-US"),
      kind: realm?.capital === tile ? "Capital" : s.harbor ? "Harbor" : "Settlement",
    },
  };
}

/** The mode the map around an element draws in. */
export function useMapMode(el: { current: Element | null }): MapMode {
  const theme = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const [mode, setMode] = useState<MapMode>(appThemeStore.getMode());
  useEffect(() => { if (el.current) setMode(modeOn(el.current)); }, [el, theme]);
  return mode;
}

/** The card beside the pointer. */
export function TileCard({ payload, tile, year, owner, mode, x, y, width, height }: {
  payload: HexMapPayload; tile: number; year: number; owner: number; mode: MapMode; x: number; y: number; width: number; height: number;
}) {
  const rivers = useMemo(() => riverOf(payload), [payload]);
  const f = tileFacts(payload, hexWorld(payload), rivers, tile, year, owner);
  return (
    <div className="sol-hexmap__card" style={{
      ...(x < width / 2 ? { left: x + 14 } : { right: width - x + 14 }),
      ...(y < height / 2 ? { top: y + 14 } : { bottom: height - y + 14 }),
    }}>
      {f.settlement && <div className="sol-hexmap__card-head">{f.settlement.name}<span>{f.settlement.kind}, {f.settlement.people}</span></div>}
      {f.realm && <div className="sol-hexmap__card-realm"><i style={{ background: realmColor(mode, f.realm.color).band }} />{f.realm.name}</div>}
      <div className={f.settlement || f.realm ? undefined : "sol-hexmap__card-head"}>{f.land}{f.wet ? "" : `, ${f.height}`}</div>
      {f.river && <div>{f.river}</div>}
      <div>{f.wet ? `${f.height}, ${f.climate.split(",")[0]}` : f.climate}</div>
    </div>
  );
}

/** What the layer's colors mean: the land on the map, a scale with its ends, or how many realms stand and which the map
 *  had no room to name. Keys past the width are counted. */
export const MapLegend = memo(function MapLegend({ payload, layer, year, mode, width, fs = 1, unnamed, marks = false }: {
  payload: HexMapPayload; layer: HexMapLayer; year: number; mode: MapMode; width: number; fs?: number; unnamed: readonly number[]; marks?: boolean;
}) {
  const world = hexWorld(payload);
  const scale = useMemo(() => layerScale(world, layer, mode), [world, layer, mode]);
  const lands = useMemo(() => {
    const count = new Map<number, number>();
    for (const b of world.biome) if (b > LAKE) count.set(b, (count.get(b) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([b]) => b);
  }, [world]);
  if (scale) {
    const n = (v: number) => v.toLocaleString("en-US");
    return (
      <div className="sol-hexmap__legend">
        <span className="sol-hexmap__legend-name">{scale.name}</span>
        <span>{n(scale.lo)}</span>
        <span className="sol-hexmap__ramp" style={{ background: `linear-gradient(to right, ${Array.from({ length: 9 }, (_, i) => cssOf(scale.color(i / 8))).join(",")})` }} />
        <span>{n(scale.hi)} {scale.unit}</span>
      </div>
    );
  }
  const pal = MAP_PALETTE[mode];
  const standing = layer === "realms" ? payload.realms.filter((r) => stands(r, year)).length : 0;
  const keys = layer === "realms"
    ? unnamed.flatMap((i) => { const r = payload.realms[i - 1]; return r ? [{ name: r.name, fill: realmColor(mode, r.color).fill, rim: realmColor(mode, r.color).band }] : []; })
    : lands.map((b) => ({ name: payload.biomes[b] ?? "", fill: cssOf(pal.biome[b] ?? pal.paper), rim: cssOf(pal.ink, 0.35) }));
  // About what a key takes at this size, so the row ends on a whole one.
  let left = width / fs - (layer === "realms" ? 60 : 0) - (marks ? 190 : 0) - 24;
  const shown = keys.filter((k) => (left -= k.name.length * 5.3 + 23) > 0);
  return (
    <div className="sol-hexmap__legend">
      {layer === "realms" && <span className="sol-hexmap__legend-name">{standing === 1 ? "1 realm" : `${standing} realms`}</span>}
      {shown.map((k, i) => <span key={i} className="sol-hexmap__key"><i style={{ background: k.fill, borderColor: k.rim }} />{k.name}</span>)}
      {shown.length < keys.length && <span title={keys.slice(shown.length).map((k) => k.name).join(", ")}>+{keys.length - shown.length}</span>}
      {marks && payload.settlements.length > 0 && <MarkKeys />}
    </div>
  );
});

function MarkKeys() {
  return (
    <>
      <span className="sol-hexmap__key"><svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true"><circle cx={6} cy={6} r={5} fill="var(--text)" /><path d="M6 2.2 7 5l3 .1-2.4 1.8.9 2.8L6 8 3.5 9.7l.9-2.8L2 5.1 5 5z" fill="var(--surface)" /></svg>Capital</span>
      <span className="sol-hexmap__key"><svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true"><circle cx={6} cy={6} r={3} fill="none" stroke="var(--text)" strokeWidth={2} /></svg>Harbor</span>
      <span className="sol-hexmap__key"><svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true"><circle cx={6} cy={6} r={3.5} fill="var(--text)" /></svg>Town</span>
    </>
  );
}

const LEGEND_H = 22;
const SCRUB = IS_COARSE ? { narrow: 78, wide: 52 } : { narrow: 56, wide: 44 };

export const HexMapView = memo(function HexMapView({ payload, width, height, fscale = 1, onAction }: {
  payload: HexMapPayload;
  options?: ChartOptions;
  width: number;
  height: number;
  fscale?: number;
  /** How the year and the layer get back to the card; without it both still move here. */
  onAction?: OnHexMapAction;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<HexMapHandle>(null);
  const mode = useMapMode(box);
  const { year, scrub, commit, layer, pickLayer, playing, setPlaying } = useMapSettings(payload, onAction);
  const [hover, setHover] = useState<{ tile: number; x: number; y: number } | null>(null);
  const [whole, setWhole] = useState(true);
  const [unnamed, setUnnamed] = useState<number[]>([]);
  const onHover = useCallback((tile: number | null, x: number, y: number) => setHover(tile === null ? null : { tile, x, y }), []);

  const scrubH = payload.years > 0 ? (width < 560 ? SCRUB.narrow : SCRUB.wide) : 0;
  // A box cut to the land alone (a world with no history yet) gives its whole height to the land.
  const wants = (width * payload.rows * 0.866) / payload.cols;
  const legendH = height - scrubH >= Math.min(wants, 260) + LEGEND_H * 0.8 || height > 340 ? LEGEND_H * Math.max(1, fscale) : 0;
  const mapH = Math.max(60, height - scrubH - legendH);
  return (
    <div ref={box} className="sol-hexmap" style={{ width, ["--hexmap-fs" as string]: fscale }}>
      <div className="sol-hexmap__map" style={{ height: mapH }}>
        <HexMapCanvas ref={map} payload={payload} layer={layer} year={year} playing={playing} width={width} height={mapH} fscale={fscale} onHover={onHover} onFit={setWhole} onUnnamed={setUnnamed} />
        <div className="sol-hexmap__tools nodrag" onPointerDown={stopDragStart}>
          {!whole && <button type="button" className="sol-hexmap__tool" title="Show the whole map" aria-label="Show the whole map" onClick={() => map.current?.fit()}><FitIcon size={12} /></button>}
          {width >= 520 && (
            <select className="sol-rules__select sol-hexmap__layer" aria-label="Layer" value={layer} onChange={(e) => pickLayer(e.target.value as HexMapLayer)}>
              {layersOf(payload).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          )}
        </div>
        {hover && <TileCard payload={payload} tile={hover.tile} year={year} owner={map.current?.ownerAt(hover.tile) ?? 0} mode={mode} x={hover.x} y={hover.y} width={width} height={mapH} />}
      </div>
      {legendH > 0 && <div style={{ height: legendH, overflow: "hidden" }}><MapLegend payload={payload} layer={layer} year={year} mode={mode} width={width} fs={fscale} unnamed={unnamed} marks={width >= 700} /></div>}
      <YearScrubber years={payload.years} year={year} events={payload.events} width={width} onYear={scrub} onCommit={(y) => void commit(y)} onPlaying={setPlaying} />
    </div>
  );
});
