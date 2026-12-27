// [[C100]] chartIsAValue: the world map figure, the same drawing on a card, a Display, a popup, a Dashboard and a Report:
// the map, what its colors mean, and the years to move through. Scrubbing is the drawing's own; the year goes to the card
// that made the map once, when the scrubber says so, and nowhere where there is no way back to it or the year is wired.
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { HexMapLayer, HexMapPayload, HexMapSettlement } from "../../chartValue";
import type { ChartOptions } from "../../nodes/chartOptions";
import { appThemeStore } from "../../appTheme";
import { IS_COARSE, stopDragStart } from "../../coarse";
import { clamp } from "../../nodes/mathUtils";
import { FitIcon } from "../Icons";
import { HexMapCanvas, type HexMapHandle } from "./HexMapCanvas";
import { countedPeople, hexWorld, holdCounts, placeStands, riverOf, seatAt, stands, townStands, LAKE, type HexWorld } from "./hexMapData";
import { hiddenRooms, playersPlan } from "./hexMapPlan";
import { FaithSign } from "./FaithSign";
import { faithAt } from "./worldFaiths";
import { shownOn } from "./hexMapPaint";
import { MAP_PALETTE, cssOf, layerOn, layerScale, layersOf, modeOn, realmColor, type MapMode } from "./hexMapPalette";
import { FIND_MARKS, findMark, found } from "./findMarks";
import { Arms } from "./Arms";
import { wordsOf } from "./worldLevels";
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
  // On the move: dragged, played or stepped, until the year is handed over.
  const [running, setRunning] = useState(false);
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
  const scrub = useCallback((y: number) => { moving.current = true; setRunning(true); setYear(y); }, []);
  // One year at a time: the newest waits for the graph to take the last one in.
  const commit = useCallback(async (y: number) => {
    moving.current = false;
    setRunning(false);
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
  return { year, scrub, commit, layer, pickLayer, running };
}

/** How many people a settlement was last counted with, or undefined while it hasn't been. */
export function peopleText(s: HexMapSettlement, payload: HexMapPayload, year: number): string | undefined {
  const n = countedPeople(s, year, payload.censusEvery);
  return n === null ? undefined : Math.round(n).toLocaleString("en-US");
}

/** What a tile is, in words, at a year. */
export function tileFacts(payload: HexMapPayload, world: HexWorld, rivers: Uint16Array, tile: number, year: number, owner: number) {
  const wet = world.biome[tile] <= LAKE && !payload.plan;
  const s = payload.settlements.find((t) => t.tile === tile && townStands(t, year));
  const realm = owner > 0 ? payload.realms[owner - 1] : undefined;
  const capitalOf = payload.town || payload.plan ? undefined : payload.realms.find((r) => stands(r, year) && seatAt(r, year) === tile);
  return {
    land: payload.biomes[world.biome[tile]] ?? "",
    wet,
    height: `${world.elevation[tile].toLocaleString("en-US")} m`,
    climate: `${world.temperature[tile]} °C, ${world.rainfall[tile].toLocaleString("en-US")} mm of rain`,
    river: rivers[tile] > 0 && !wet ? payload.rivers[rivers[tile] - 1]?.name : undefined,
    feeds: wet ? undefined : Math.round(world.feeds[tile]).toLocaleString("en-US"),
    realm,
    faith: payload.faiths && !payload.town && !payload.plan ? faithAt(payload, tile, year) : 0,
    capitalOf,
    good: payload.goodNames[world.goods[tile]] || undefined,
    finds: payload.finds.filter((x) => x.tile === tile && found(x, year, payload.years)),
    places: payload.places.filter((p) => p.tile === tile && placeStands(p, year, payload.years)),
    settlement: s && {
      name: s.name, people: peopleText(s, payload, year),
      kind: capitalOf ? "Capital" : s.harbor ? "Harbor" : "Settlement",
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

/** A find's mark, as the map draws it. */
export function FindGlyph({ kind, size = 12 }: { kind: string; size?: number }) {
  const m = findMark(kind);
  return (
    <svg className="sol-hexmap__find" width={size} height={size} viewBox="-6 -6 12 12" aria-hidden="true">
      <path d={m.d} fill={m.solid ? "currentColor" : "none"} stroke={m.solid ? "none" : "currentColor"} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The card beside the pointer. */
export function TileCard({ payload, tile, year, owner, mode, secrets = false, x, y, width, height }: {
  payload: HexMapPayload; tile: number; year: number; owner: number; mode: MapMode; secrets?: boolean; x: number; y: number; width: number; height: number;
}) {
  const rivers = useMemo(() => riverOf(payload), [payload]);
  const f = tileFacts(payload, hexWorld(payload), rivers, tile, year, owner);
  const plan = !!payload.plan, words = wordsOf(payload);
  const finds = f.finds.filter((q) => !plan || (q.kind === "Room" ? false : secrets));
  // What the players haven't found reads as the wall or the floor they see.
  const seen = plan && !secrets ? playersPlan(payload, hexWorld(payload))[tile] : undefined, unknown = seen === "wall" || seen === "outside";
  const land = unknown ? "Wall" : f.land === "Pit" && seen !== undefined && seen !== "pit" ? "Floor" : f.land;
  return (
    <div className="sol-hexmap__card" style={{
      ...(x < width / 2 ? { left: x + 14 } : { right: width - x + 14 }),
      ...(y < height / 2 ? { top: y + 14 } : { bottom: height - y + 14 }),
    }}>
      {f.places.map((p) => <div key={p.name} className="sol-hexmap__card-head">{p.name}</div>)}
      {f.settlement && <div className="sol-hexmap__card-head">{f.settlement.name}<span>{f.settlement.kind}{f.settlement.people && `, ${f.settlement.people}`}</span></div>}
      {finds.map((x, i) => (
        <div key={i} className="sol-hexmap__card-find">
          <div className="sol-hexmap__card-head"><b><FindGlyph kind={x.kind} />{x.name}</b><span>{x.kind}{payload.years > 0 && !plan && `, ${x.since}`}</span></div>
          <p>{x.text}</p>
        </div>
      ))}
      {f.realm && !unknown && <div className="sol-hexmap__card-realm">{words.realm === "Realm" ? <Arms name={f.realm.name} color={f.realm.color} size={16} /> : <i style={{ background: realmColor(mode, f.realm.color).band }} />}{plan && `${owner}. `}{f.realm.name}</div>}
      {f.faith > 0 && payload.faiths && <div className="sol-hexmap__card-realm"><FaithSign faiths={payload.faiths} faith={f.faith} mode={mode} size={15} />{payload.faiths[f.faith - 1]?.name}</div>}
      <div className={f.settlement || f.realm || f.places.length + finds.length > 0 ? undefined : "sol-hexmap__card-head"}>{land}{f.wet || plan ? "" : `, ${f.height}`}</div>
      {f.good && <div>{f.good}</div>}
      {f.river && <div>{f.river}</div>}
      {!plan && !payload.town && <div>{f.wet ? `${f.height}, ${f.climate.split(",")[0]}` : f.climate}</div>}
    </div>
  );
}

/** What the layer's colors mean: the land on the map, a scale with its ends, or how many realms stand and which the map
 *  had no room to name. Keys past the width are counted. */
export const MapLegend = memo(function MapLegend({ payload, layer, year, mode, width, fs = 1, unnamed, marks = false, finds = false, secrets = false, kept = false }: {
  payload: HexMapPayload; layer: HexMapLayer; year: number; mode: MapMode; width: number; fs?: number; unnamed: readonly number[]; marks?: boolean; finds?: boolean; secrets?: boolean; /** Whether anything on the map wears a pin. */ kept?: boolean;
}) {
  const world = hexWorld(payload);
  const scale = useMemo(() => layerScale(world, layer, mode), [world, layer, mode]);
  const lands = useMemo(() => {
    const count = new Map<number, number>();
    for (const b of world.biome) if (b > LAKE) count.set(b, (count.get(b) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([b]) => b);
  }, [world]);
  const findKinds = useMemo(() => { const has = new Set(payload.finds.filter((f) => f.kind !== "Room" && (secrets || !payload.plan)).map((f) => f.kind)); return FIND_MARKS.filter((m) => has.has(m.kind)).map((m) => m.kind); }, [payload.finds, secrets]);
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
  const pal = MAP_PALETTE[mode], words = wordsOf(payload), faiths = layer === "faiths" ? payload.faiths ?? [] : null, realms = layer === "realms" || !!payload.plan;
  // Those with ground on this map: a region's list may hold realms that don't reach it this year.
  const standing = realms ? holdCounts(world, payload.plan ? payload.years : year, payload.realms.length).filter((n, r) => r > 0 && n > 0 && !(payload.plan && !secrets && hiddenRooms(payload, world).has(r))).length : 0;
  const followed = faiths && world.belief ? holdCounts(world.belief, year, faiths.length).filter((n, f) => f > 0 && n > 0).length : 0;
  const keys: { name: string; fill: string; rim: string; arms?: number; faith?: number }[] = faiths
    ? unnamed.flatMap((i) => { const f = faiths[i - 1]; return f ? [{ name: f.name, fill: realmColor(mode, f.color).fill, rim: realmColor(mode, f.color).band, faith: i }] : []; })
    : realms
    ? unnamed.flatMap((i) => { const r = payload.realms[i - 1]; return r ? [{ name: payload.plan ? `${i}. ${r.name}` : r.name, fill: realmColor(mode, r.color).fill, rim: realmColor(mode, r.color).band, arms: words.realm === "Realm" ? r.color : undefined }] : []; })
    // On a printed page the ground is white, and its marks say what it is.
    : mode === "ink" ? [] : lands.map((b) => ({ name: payload.biomes[b] ?? "", fill: cssOf(pal.biome[b] ?? pal.paper), rim: cssOf(pal.ink, 0.35), arms: undefined }));
  // About what a key takes at this size, so the row ends on a whole one.
  let left = width / fs - (realms || faiths ? 70 : 0) - (marks ? 320 : 0) - (finds && findKinds.length > 0 ? 66 : 0) - 24;
  const shown = keys.filter((k) => (left -= k.name.length * 5.3 + (k.arms !== undefined || k.faith ? 40 : 23)) > 0);
  return (
    <div className="sol-hexmap__legend">
      {realms && <span className="sol-hexmap__legend-name">{standing} {(standing === 1 ? words.realm : words.realms).toLowerCase()}</span>}
      {faiths && <span className="sol-hexmap__legend-name">{followed} {followed === 1 ? "faith" : "faiths"}</span>}
      {shown.map((k, i) => <span key={i} className="sol-hexmap__key">{k.faith === undefined && <i style={{ background: k.fill, borderColor: k.rim }} />}{k.arms !== undefined && <Arms name={k.name} color={k.arms} size={13} />}{k.faith !== undefined && faiths && <FaithSign faiths={faiths} faith={k.faith} mode={mode} size={14} />}{k.name}</span>)}
      {shown.length < keys.length && <span title={keys.slice(shown.length).map((k) => k.name).join(", ")}>+{keys.length - shown.length}</span>}
      {marks && !payload.plan && <MarkKeys payload={payload} mode={mode} kept={kept} holy={!!faiths && followed > 0} />}
      {finds && findKinds.length > 0 && (
        <span className="sol-hexmap__key sol-hexmap__finds" tabIndex={0} aria-label={`Finds: ${findKinds.join(", ")}`}>
          <FindGlyph kind={findKinds[0]} />{payload.plan ? "Key" : "Finds"}
          <span className="sol-hexmap__finds-list">{findKinds.map((k) => <span key={k} className="sol-hexmap__key"><FindGlyph kind={k} size={14} />{k}</span>)}</span>
        </span>
      )}
    </div>
  );
});

const KEYS: Record<"Capital" | "Harbor" | "Town" | "Road" | "Your place" | "Wall" | "Kept" | "Holy place", ReactNode> = {
  Capital: <><circle cx={6} cy={6} r={5} fill="var(--text)" /><path d="M6 2.2 7 5l3 .1-2.4 1.8.9 2.8L6 8 3.5 9.7l.9-2.8L2 5.1 5 5z" fill="var(--surface)" /></>,
  Harbor: <circle cx={6} cy={6} r={3} fill="none" stroke="var(--text)" strokeWidth={2} />,
  Town: <circle cx={6} cy={6} r={3.5} fill="var(--text)" />,
  Road: null,
  Wall: <path d="M0 6H12M2 4V8M10 4V8" fill="none" stroke="var(--text)" strokeWidth={2} />,
  "Holy place": <><circle cx={6} cy={6} r={4.8} fill="none" stroke="var(--text)" strokeWidth={1.4} /><circle cx={6} cy={6} r={1.8} fill="var(--text)" /></>,
  Kept: <><path d="M3 11 7 5" stroke="var(--text)" strokeWidth={1.5} strokeLinecap="round" /><circle cx={7.5} cy={4} r={3} fill="var(--accent)" stroke="var(--text)" /></>,
  "Your place": <><path d="M3.5 1.5 10 4 3.5 6.5z" fill="var(--accent)" stroke="var(--text)" strokeLinejoin="round" /><path d="M3.5 1v10" stroke="var(--text)" strokeWidth={1.5} strokeLinecap="round" /></>,
};

/** The marks' own keys, for the ones this world has. */
function MarkKeys({ payload, mode, kept, holy }: { payload: HexMapPayload; mode: MapMode; kept: boolean; holy: boolean }) {
  const town = !!payload.town;
  const has = { Capital: !town && payload.realms.length > 0, Harbor: !town && payload.settlements.some((s) => s.harbor), Town: !town && payload.settlements.length > 0, Road: !town && payload.roads.length > 0, "Your place": !town && payload.places.length > 0, Wall: (payload.town?.walls.length ?? 0) > 0, Kept: kept, "Holy place": holy };
  return (Object.keys(KEYS) as (keyof typeof KEYS)[]).filter((k) => has[k]).map((k) => (
    <span key={k} className="sol-hexmap__key">
      <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">{k === "Road" ? <path d="M0 8.5C4 8.5 7 4 12 4" fill="none" stroke={cssOf(MAP_PALETTE[mode].road)} strokeWidth={1.5} /> : KEYS[k]}</svg>{k}
    </span>
  ));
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
  const { year, scrub, commit, layer: picked, pickLayer, running } = useMapSettings(payload, onAction);
  const layer = layerOn(payload, picked);
  const [hover, setHover] = useState<{ tile: number; x: number; y: number } | null>(null);
  const [whole, setWhole] = useState(true);
  const [unnamed, setUnnamed] = useState<number[]>([]);
  const onHover = useCallback((tile: number | null, x: number, y: number) => setHover(tile === null ? null : { tile, x, y }), []);

  const scrubH = payload.years > 0 && !payload.plan ? (width < 560 ? SCRUB.narrow : SCRUB.wide) : 0;
  // A box cut to the land alone (a world with no history yet) gives its whole height to the land.
  const wants = (width * payload.rows * 0.866) / payload.cols;
  const legendH = height - scrubH >= Math.min(wants, 260) + LEGEND_H * 0.8 || height > 340 ? LEGEND_H * Math.max(1, fscale) : 0;
  const mapH = Math.max(60, height - scrubH - legendH);
  return (
    <div ref={box} className="sol-hexmap" style={{ width, ["--hexmap-fs" as string]: fscale }}>
      <div className="sol-hexmap__map" style={{ height: mapH }}>
        <HexMapCanvas ref={map} payload={payload} layer={layer} year={year} playing={running} width={width} height={mapH} fscale={fscale} onHover={onHover} onFit={setWhole} onUnnamed={setUnnamed} show={shownOn(payload)} />
        <div className="sol-hexmap__tools nodrag" onPointerDown={stopDragStart}>
          {!whole && <button type="button" className="sol-hexmap__tool" title="Show the whole map" aria-label="Show the whole map" onClick={() => map.current?.fit()}><FitIcon size={12} /></button>}
          {width >= 520 && layersOf(payload).length > 0 && (
            <select className="sol-rules__select sol-hexmap__layer" aria-label="Layer" value={layer} onChange={(e) => pickLayer(e.target.value as HexMapLayer)}>
              {layersOf(payload).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          )}
        </div>
        {hover && <TileCard payload={payload} tile={hover.tile} year={year} owner={map.current?.ownerAt(hover.tile) ?? 0} mode={mode} x={hover.x} y={hover.y} width={width} height={mapH} />}
      </div>
      {legendH > 0 && <div style={{ height: legendH, overflow: "hidden" }}><MapLegend payload={payload} layer={layer} year={year} mode={mode} width={width} fs={fscale} unnamed={unnamed} marks={width >= 700} /></div>}
      <YearScrubber years={payload.plan ? 0 : payload.years} year={year} events={payload.events} width={width} onYear={scrub} onCommit={(y) => void commit(y)} />
    </div>
  );
});
