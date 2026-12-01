// [[C100]] chartIsAValue: a Dashboard's row heights ([[reports-and-notes#The board]]).

/** The floor and share every board row takes, unless all it holds is compact. */
export const ROW_TRACK = "minmax(160px, 1fr)";

/** One track per grid row: a row whose boxes are all one row tall and all compact (a Controls panel, a filter bar)
 *  takes its content's height; any other row, an empty one included, keeps the floor and shares the spare height. */
export function rowTracks(placed: readonly { name: string; row: number; rowSpan: number }[], compact: (name: string) => boolean): string {
  const rows = placed.reduce((m, p) => Math.max(m, p.row + p.rowSpan - 1), 0);
  const tracks: string[] = [];
  for (let r = 1; r <= rows; r++) {
    const here = placed.filter((p) => p.row <= r && r < p.row + p.rowSpan);
    tracks.push(here.length > 0 && here.every((p) => p.rowSpan === 1 && compact(p.name)) ? "max-content" : ROW_TRACK);
  }
  return tracks.join(" ");
}
