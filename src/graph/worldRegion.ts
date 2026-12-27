// [[A1]] visualGraphCalculator; tree/specs/computation/worldbuilding-pack.md § World Region: a region made for the World
// surface, with no card for it on the canvas.
import { isChartValue, type HexMapLayer, type HexMapPayload } from "./chartValue";
import { isSolError } from "./errorValue";
import { isCubeValue, type CubeValue } from "./frame";
import { WorldRegionNode } from "./nodeClasses";

interface Step { cube: CubeValue; map: HexMapPayload; tiles: unknown }

/** Goes down from a world, a tile at a time; each level is kept, so coming back and going in again is quick. */
export function regionsOf(world: () => unknown, tiles: () => unknown, top: HexMapPayload) {
  const made = new Map<string, Step>();
  let from: unknown;
  return {
    async open(chain: { tile: number }[], year: number, layer: HexMapLayer): Promise<HexMapPayload | string> {
      const cube = world();
      if (!isCubeValue(cube)) return "The world this map shows isn't there now";
      if (from !== cube) { made.clear(); from = cube; }
      // A turn for the page to draw the wait before the core takes the thread.
      await new Promise((r) => setTimeout(r, 0));
      let at: Step = { cube, map: top, tiles: null }, key = "";
      for (const { tile } of chain) {
        key += `/${tile}`;
        let next = made.get(key);
        if (!next) {
          const card = new WorldRegionNode();
          const { world: region, tiles: inside } = card.data({ world: [at.cube], place: [`${(tile % at.map.cols) + 1}, ${Math.floor(tile / at.map.cols) + 1}`] });
          if (isSolError(region)) return region.message;
          const chart = card.cachedChart;
          if (!isCubeValue(region) || !isChartValue(chart) || chart.payload?.kind !== "hexmap") return "This map couldn't be made";
          next = { cube: region, map: chart.payload, tiles: inside };
          made.set(key, next);
        }
        at = next;
      }
      return { ...at.map, year: Math.min(year, at.map.years), layer };
    },
    /** A tile's own row on the map gone down to, with the columns that have something in them; null with no history. */
    row(chain: { tile: number }[], tile: number): CubeValue | null {
      const all = chain.length ? made.get(chain.map((c) => `/${c.tile}`).join(""))?.tiles : tiles();
      if (!isCubeValue(all) || (all.columns[0]?.cells.length ?? 0) <= tile) return null;
      const columns = all.columns.map((c) => ({ ...c, cells: [c.cells[tile] ?? null] })).filter((c) => c.cells[0] !== null);
      // Which tile it is, then what opens, then its plain facts: a row this wide shows its first few columns.
      const rank = (c: (typeof columns)[number]) => (["Tile", "Column", "Row"].includes(c.name) ? 0 : typeof c.cells[0] === "object" ? 1 : 2);
      columns.sort((a, b) => rank(a) - rank(b));
      return { ...all, columns };
    },
  };
}
