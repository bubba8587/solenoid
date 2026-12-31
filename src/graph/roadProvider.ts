// [[C23]] calcModes
// Road routes from OpenStreetMap's roads through the public OSRM server (keyless, CORS-open). The card owns the fetch,
// its pacing and its cache; the core reads the places, each reply and the routes table (`providers.rs`).
import { frameFnOnCore } from "./frameBackend";
import type { FrameValue } from "./frame";
import { isSolError } from "./errorValue";

export const ROUTE_SERVER = "router.project-osrm.org";
/** The server takes at most this many places in one request. */
const PLACES_PER_REQUEST = 100;
/** Its usage policy asks for no more than one request a second. */
export const REQUEST_GAP_MS = 1100;
/** About a minute of requests at that pace: past it, a table this large belongs on a server of one's own. */
export const MAX_REQUESTS = 60;

export type Place = [lat: number, lon: number];

/** A place table's latitudes and longitudes, read by position: `[name], [lat], [lon]` (Road Routes' From and To,
 *  Weather's Place). Throws the core's error, which names `side`. */
export function placesOf(frame: FrameValue, side: string): Place[] | null {
  const r = frameFnOnCore("places", [frame], [side]);
  if (!r || "frame" in r) return null;
  const flat = r.value as number[];
  return Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
}

/** What the card says of the names a place table holds more than once. Copies of one place can go; two places that share
 *  a name are both real, and what joins on the name alone afterwards mixes them up. */
export function repeatedNames(frame: FrameValue, side: string): string[] {
  const [name, lat, lon] = frame.columns;
  if (!name || !lat || !lon) return [];
  const spots = new Map<unknown, Map<string, number>>();
  name.values.forEach((v, i) => {
    if (v == null || isSolError(v)) return;
    const at = spots.get(v) ?? new Map<string, number>(), spot = `${String(lat.values[i])},${String(lon.values[i])}`;
    spots.set(v, at.set(spot, (at.get(spot) ?? 0) + 1));
  });
  const having = (test: (at: Map<string, number>) => boolean) => {
    const names = [...spots].filter(([, at]) => test(at)).map(([v]) => v);
    return names.length ? names.slice(0, 4).join("; ") + (names.length > 4 ? `; and ${names.length - 4} more` : "") : null;
  };
  const copies = having((at) => [...at.values()].some((n) => n > 1)), apart = having((at) => at.size > 1);
  return [
    ...(copies ? [`Repeated in "${side}": ${copies}. Each copy gets its own routes. To keep one of each, run "${side}" through "Distinct" first, with "${[name, lat, lon].map((c) => c.name).join(", ")}" as its "Columns".`] : []),
    ...(apart ? [`Same name, different locations in "${side}": ${apart}. Each gets its own routes. When you join these routes to another table, match on the coordinates too.`] : []),
  ];
}

/** The requests a From × To table takes: each a block of From places and a block of To places, 100 places at most. */
export function routeBlocks(m: number, n: number): { from: [number, number]; to: [number, number] }[] {
  const per = Math.max(1, Math.min(m, PLACES_PER_REQUEST / 2));
  const perTo = Math.max(1, Math.min(n, PLACES_PER_REQUEST - per));
  const blocks: { from: [number, number]; to: [number, number] }[] = [];
  for (let i = 0; i < m; i += per) for (let j = 0; j < n; j += perTo) blocks.push({ from: [i, Math.min(m, i + per)], to: [j, Math.min(n, j + perTo)] });
  return blocks;
}

export function routeUrl(from: Place[], to: Place[]): string {
  const places = [...from, ...to].map(([lat, lon]) => `${lon},${lat}`).join(";");
  const sources = from.map((_, k) => k).join(";");
  const destinations = to.map((_, k) => k + from.length).join(";");
  return `https://${ROUTE_SERVER}/table/v1/driving/${places}?sources=${sources}&destinations=${destinations}&annotations=distance,duration`;
}

/** One reply: miles and minutes per source and destination (null where no road joins them), and each place's distance
 *  from its road in miles. Throws the server's refusal. */
export function readRouteReply(text: string): { miles: (number | null)[][]; minutes: (number | null)[][]; fromSnap: number[]; toSnap: number[] } {
  const r = frameFnOnCore("osrmTable", [], [text]);
  if (!r || "frame" in r) throw new Error("The route reply couldn't be read");
  const [miles, minutes, fromSnap, toSnap] = r.value as [(number | null)[][], (number | null)[][], number[], number[]];
  return { miles, minutes, fromSnap, toSnap };
}

/** Every From row with every To row and the road between them, from the matrices the replies filled. */
export function routesFrame(from: FrameValue, to: FrameValue, m: RouteMatrix): FrameValue | null {
  const r = frameFnOnCore("roadRoutes", [from, to], [m.miles, m.minutes, m.fromSnap, m.toSnap]);
  return r && "frame" in r ? r.frame : null;
}

/** The replies merged, From by From. */
export interface RouteMatrix {
  miles: (number | null)[];
  minutes: (number | null)[];
  fromSnap: number[];
  toSnap: number[];
}
