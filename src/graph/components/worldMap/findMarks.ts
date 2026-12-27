// [[C100]] chartIsAValue: the marks of what is to be found on a world map, one a kind, for its canvas, its legend and its
// Tile panel alike: drawn about a center in a box ten across, as a line or filled in.
import type { HexMapFind } from "../../chartValue";

export interface FindMark { kind: string; d: string; solid?: true }

export const FIND_MARKS: readonly FindMark[] = [
  { kind: "Ruin", d: "M-4.2 4H4.2M-2.8 4V-3.6M0 4V-.6M2.8 4V-2.2M-4 -3.6H-1.6" },
  { kind: "Battlefield", d: "M-3.8 -3.8L3.2 3.2M3.8 -3.8L-3.2 3.2M-4.2 1.2L-1.2 4.2M4.2 1.2L1.2 4.2" },
  { kind: "Old capital", d: "M-4 3.2V-2.2L-1.9 .4L0 -3.6L1.9 .4L4 -2.2V3.2Z" },
  { kind: "Tomb", d: "M-4.2 3.6A4.2 5.6 0 0 1 4.2 3.6ZM-1.2 3.6V.8H1.2V3.6" },
  { kind: "Plague grave", d: "M0 -4V4M-2.8 -1.5H2.8" },
  { kind: "Relic", d: "M0 -4L3.4 -.8L0 4L-3.4 -.8ZM-3.4 -.8H3.4" },
  { kind: "Lair", d: "M-3.2 -4Q-1.6 0 -3.6 4M0 -4Q1.6 0 -.4 4M3.2 -4Q4.8 0 2.8 4" },
  { kind: "Danger", d: "M0 -4.2L4.4 3.4H-4.4ZM0 -1.4V1M0 2.1V2.2" },
  { kind: "Treasure", d: "M-4 -.8V3.4H4V-.8M-4.4 -.8H4.4M-4 -.8A4 3 0 0 1 4 -.8M0 -.8V1.2" },
  { kind: "Secret", d: "M-4.4 0Q0 -4.4 4.4 0Q0 4.4 -4.4 0ZM0 -1.3A1.3 1.3 0 1 0 .01 -1.3Z" },
  { kind: "Wonder", d: "M0 -4.8Q.6 -.6 4.8 0Q.6 .6 0 4.8Q-.6 .6 -4.8 0Q-.6 -.6 0 -4.8Z", solid: true },
];
const PLAIN: FindMark = { kind: "", d: "M-2.6 0A2.6 2.6 0 1 0 2.6 0A2.6 2.6 0 1 0 -2.6 0" };

export const findMark = (kind: string): FindMark => FIND_MARKS.find((m) => m.kind === kind) ?? PLAIN;

/** Whether a find is there yet. A world with no years has them all. */
export const found = (f: HexMapFind, year: number, years: number): boolean => years === 0 || f.since <= year;

/** The find another points to, once that one is there too. */
export function leadOf(finds: readonly HexMapFind[], f: HexMapFind, year: number, years: number): HexMapFind | undefined {
  const to = f.leads === null ? undefined : finds[f.leads];
  return to && found(to, year, years) ? to : undefined;
}
