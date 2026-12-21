// [[C23]] calcModes
// Open-Meteo geocoding (keyless, CORS-open). The node owns fetch and cache; the core reads the reply.
import { frameFnOnCore } from "./frameBackend";
import type { FrameValue } from "./frame";
import { solError, isSolError, type SolError } from "./errorValue";

/** The free service answers 600 requests a minute, one name each. */
export const LOOKUP_GAP_MS = 110;
/** About two minutes of requests at that pace. */
export const MAX_LOOKUPS = 1000;

export interface GeocodeMatch {
  /** "City, Region, Country" — stable across refreshes, so it is how a pick is stored. */
  label: string;
  lat: number;
  lon: number;
  /** IANA timezone (feeds Weather / Time Zone Convert); "" when the API omits it. */
  timezone: string;
}

export function geocodeUrl(place: string): string {
  const q = encodeURIComponent(place.trim());
  return `https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=10&language=en&format=json`;
}

/** Best first, as the API ranks, read on the core (`providers.rs`); a malformed body or no results gives []. */
export function parseGeocode(text: string): GeocodeMatch[] {
  const r = frameFnOnCore("geocode", [], [text]);
  const rows = (r && !("frame" in r) ? r.value : []) as [string, number, number, string][];
  return rows.map(([label, lat, lon, timezone]) => ({ label, lat, lon, timezone }));
}

/** Matched by label, since an index would swap cities when the API reorders on a refresh; else the top match. */
export function pickGeocodeMatch(matches: readonly GeocodeMatch[], pickedLabel: string): GeocodeMatch | null {
  if (matches.length === 0) return null;
  if (pickedLabel) {
    const hit = matches.find((m) => m.label === pickedLabel);
    if (hit) return hit;
  }
  return matches[0];
}

type Cell = string | number | SolError | null;
function placeTable(rows: Cell[][]): FrameValue {
  const col = (name: string, type: "string" | "number", i: number) => ({ name, type, values: rows.map((r) => r[i]) });
  return { __frame: true, columns: [col("Place", "string", 0), col("Lat", "number", 1), col("Lon", "number", 2), col("Time zone", "string", 3)] } as FrameValue;
}
const matchRow = (m: GeocodeMatch): Cell[] => [m.label, m.lat, m.lon, m.timezone || null];

/** One name's Place table: the picked match's row, or none. */
export function geocodeFrame(m: GeocodeMatch | null): FrameValue {
  return placeTable(m ? [matchRow(m)] : []);
}

/** A list's Place table, a row per name in its order, blanks and repeats included, each its top match; `[Searched]`
 *  is the name as it came in. A name with no match is #N/A across its row, and one `failure` cut off says so. */
export function geocodeTable(asked: readonly (string | SolError)[], found: ReadonlyMap<string, GeocodeMatch[]>, failure: string): FrameValue {
  const table = placeTable(asked.map((name) => {
    if (isSolError(name)) return Array(4).fill(name) as Cell[];
    if (name === "") return [null, null, null, null];
    const matches = found.get(name);
    if (matches?.length) return matchRow(matches[0]);
    return Array(4).fill(matches ? solError("#N/A", `No place found for "${name}"`) : solError("#ERROR!", `"${name}" wasn't looked up: ${failure}`)) as Cell[];
  }));
  return { ...table, columns: [...table.columns, { name: "Searched", type: "string", values: asked.map((n) => (n === "" ? null : n)) }] } as FrameValue;
}
