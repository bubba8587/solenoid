// [[A1]] visualGraphCalculator: a way between two places, as a traveler says it.

export interface FoundWay { path: number[]; km: number; days: number; ships: boolean }

const said = (d: number): string => (d < 0.4 ? "a few hours" : d < 0.75 ? "half a day" : d < 1.25 ? "a day" : `${(d < 10 ? Math.round(d * 2) / 2 : Math.round(d)).toLocaleString("en-US")} days`);

/** How far and how long, on foot and on a horse, which goes 5 miles to a walker's 3. A horse is no faster aboard a ship. */
export function wayText({ km, days, ships }: Omit<FoundWay, "path">): string {
  const far = km < 10 ? Math.round(km * 10) / 10 : Math.round(km);
  return `${far.toLocaleString("en-US")} km, ${said(days)} on foot${ships ? " and by ship" : `, ${said((days * 3) / 5)} on horseback`}`;
}
