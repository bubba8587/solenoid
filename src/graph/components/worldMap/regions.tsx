// [[A1]] visualGraphCalculator: going down a level on the World surface: the maps gone down through, the trail back out of
// them, and where on the map above the one on screen lies.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import { HexMapCanvas } from "./HexMapCanvas";
import { hexWorld, ROW, type Box, type HexWorld } from "./hexMapData";
import { SHOWN, type MapShow, type MapView } from "./hexMapPaint";
import type { WorldStep } from "./worldLevels";
import { frameOf } from "./hexMapShapes";

/** Makes the map a step down from the ones above it. */
export interface WorldRegion {
  /** `chain` is the steps taken from the top map down. Resolves to the last one's map, or to a sentence saying why there
   *  is none. */
  open(chain: WorldStep[], year: number, layer: HexMapLayer): Promise<HexMapPayload | string>;
}

/** Where a region lies on the map above it, in that map's hex widths. */
export function regionBox(above: HexMapPayload, region: HexMapPayload): Box {
  const f = frameOf(region), k = region.tileKm / above.tileKm;
  const [ax, ay] = above.atKm ?? [0, 0], [x, y] = region.atKm ?? [0, 0];
  const left = (x - ax) / above.tileKm, top = (y - ay) / above.tileKm;
  return { x0: left + f.x0 * k, y0: top + f.y0 * k, x1: left + f.x1 * k, y1: top + f.y1 * k };
}

export interface Level { step: WorldStep; name: string; payload: HexMapPayload; /** The view of the map above, to come back to. */ back: MapView | null }

/** How long a map may take to open before the wait is shown. */
const PATIENCE_MS = 150;

/** The maps gone into, the last on screen. Going in leaves the map above up until the finer one is made. */
export function useRegions(top: HexMapPayload, region: WorldRegion | undefined, year: number, layer: HexMapLayer) {
  const [trail, setTrail] = useState<Level[]>([]);
  const [opening, setOpening] = useState<{ name: string; slow: boolean } | null>(null);
  const [refused, setRefused] = useState<{ step: WorldStep; why: string } | null>(null);
  const asked = useRef(0);
  const world = hexWorld(top);
  // Another world under the trail: the maps on it are of a country that isn't there.
  const made = useRef<HexWorld>(world);
  if (made.current !== world) { made.current = world; asked.current++; if (trail.length > 0) setTrail([]); if (opening) setOpening(null); }
  useEffect(() => () => { asked.current++; }, []);

  /** Opens one step after `above`, in place of anything that was under it. */
  const open = useCallback(async (above: Level[], step: WorldStep, name: string, back: MapView | null): Promise<boolean> => {
    if (!region) return false;
    const mine = ++asked.current;
    setRefused(null);
    setOpening({ name, slow: false });
    const slow = window.setTimeout(() => { if (asked.current === mine) setOpening({ name, slow: true }); }, PATIENCE_MS);
    let got: HexMapPayload | string;
    try { got = await region.open([...above.map((l) => l.step), step], year, layer); }
    catch (e) { console.error("[solenoid] opening a map failed", e); got = "This map couldn't be made"; }
    window.clearTimeout(slow);
    if (asked.current !== mine) return false;
    setOpening(null);
    if (typeof got === "string") { setRefused({ step, why: got }); return false; }
    setTrail([...above, { step, name, payload: got, back }]);
    return true;
  }, [region, year, layer]);
  const goIn = useCallback((step: WorldStep, name: string, back: MapView | null) => open(trail, step, name, back), [open, trail]);
  /** Another floor of the building on screen. */
  const goFloor = useCallback((floor: number) => {
    const last = trail[trail.length - 1];
    return last?.step.kind === "property" ? open(trail.slice(0, -1), { ...last.step, floor }, last.name, last.back) : Promise.resolve(false);
  }, [open, trail]);
  const goOut = useCallback((depth: number) => { asked.current++; setOpening(null); setRefused(null); setTrail((t) => t.slice(0, depth)); }, []);
  const cancel = useCallback(() => { asked.current++; setOpening(null); }, []);
  return { trail, opening, refused, goIn, goFloor, goOut, cancel };
}

const KIND = { country: "Country", province: "Province", town: "Town", property: "Inside" } as const;

/** The way back out: every map above the one on screen. */
export function Trail({ title, trail, onOut }: { title: string; trail: readonly Level[]; onOut(depth: number): void }) {
  if (trail.length === 0) return <span className="report-title">{title}</span>;
  const names = [title, ...trail.map((s) => s.name)];
  return (
    <nav className="report-title world-trail" aria-label="Maps">
      {names.map((n, i) => (
        <span key={i} className="world-trail__step">
          {i > 0 && <span className="world-trail__slash" aria-hidden="true">/</span>}
          {i < names.length - 1
            ? <button type="button" title={`Back out to ${n}`} onClick={() => onOut(i)}>{n}</button>
            : <span aria-current="page">{n}</span>}
          {i > 0 && <span className="world-trail__kind">{KIND[trail[i - 1].step.kind]}</span>}
        </span>
      ))}
    </nav>
  );
}

const INSET_W = 168;
const INSET: MapShow = { ...SHOWN, grid: false, bare: true };

export function insetSize(above: HexMapPayload): { width: number; height: number } {
  const f = frameOf(above), w = f.x1 - f.x0, h = f.y1 - f.y0, width = Math.min(INSET_W, (120 * w) / h);
  return { width, height: Math.round((width * h) / w) };
}

/** The map above in small, with the part on screen marked: a way back out as well. */
export const Inset = memo(function Inset({ above, name, region, layer, year, left, bottom, onOut }: {
  above: HexMapPayload; name: string; region: HexMapPayload; layer: HexMapLayer; year: number; left: number; bottom: number; onOut(): void;
}) {
  const f = frameOf(above), w = f.x1 - f.x0, h = f.y1 - f.y0, b = regionBox(above, region), { width, height } = insetSize(above);
  // Never smaller than can be seen.
  const wide = Math.max(9, ((b.x1 - b.x0) * width) / w), tall = Math.max(7, ((b.y1 - b.y0) * height) / h);
  const x = (((b.x0 + b.x1) / 2 - f.x0) * width) / w, y = (((b.y0 + b.y1) / 2 - f.y0) * height) / h;
  return (
    <button type="button" className="world-inset" style={{ left, bottom, width, height }} title={`Back out to ${name}`} aria-label={`Back out to ${name}`} onClick={onOut}>
      <HexMapCanvas payload={above} layer={layer} year={year} width={width} height={height} show={INSET} />
      <span className="world-inset__here" style={{ left: x - wide / 2, top: y - tall / 2, width: wide, height: tall }} />
    </button>
  );
});

/** A region is as tall for its width as its rows make it. */
export const shapeOf = (p: Pick<HexMapPayload, "cols" | "rows">): number => p.cols / (p.rows * ROW);
