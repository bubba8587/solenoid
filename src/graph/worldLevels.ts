// [[A1]] visualGraphCalculator; tree/specs/computation/worldbuilding-pack.md § Down into a tile: the maps under a world, made
// for the World surface with no card for them on the canvas.
import { isChartValue, type HexMapLayer, type HexMapPayload } from "./chartValue";
import { isSolError } from "./errorValue";
import { isCubeValue, isFrameValue, type CubeValue } from "./frame";
import { JourneyNode, WorldPlaceNode } from "./nodeClasses";

export type MapStep =
  | { kind: "country"; realm: number }
  | { kind: "province"; tile: number }
  | { kind: "town"; tile: number }
  | { kind: "property"; tile: number; floor?: number };

interface Level { cube: CubeValue; map: HexMapPayload; tiles: unknown }

const at = (m: HexMapPayload, tile: number): string => `${(tile % m.cols) + 1}, ${Math.floor(tile / m.cols) + 1}`;

/** The tile of the whole world a tile of one of its maps lies in: the nearest middle. */
export function tileAbove(world: HexMapPayload, map: HexMapPayload, tile: number): number {
  const ROW = Math.sqrt(3) / 2;
  const row = Math.floor(tile / map.cols), col = tile - row * map.cols;
  const [ox, oy] = map.atKm ?? [0, 0], [wx, wy] = world.atKm ?? [0, 0];
  const x = (ox + (col + (row & 1) / 2) * map.tileKm - wx) / world.tileKm, y = (oy + row * ROW * map.tileKm - wy) / world.tileKm;
  let best = 0, far = Infinity;
  const near = Math.round(y / ROW);
  for (let r = Math.max(0, near - 1); r <= Math.min(world.rows - 1, near + 1); r++) {
    const c = Math.max(0, Math.min(world.cols - 1, Math.round(x - (r & 1) / 2)));
    const d = (c + (r & 1) / 2 - x) ** 2 + (r * ROW - y) ** 2;
    if (d < far) { far = d; best = r * world.cols + c; }
  }
  return best;
}

/** Goes down from a world a step at a time. Each map is kept while the world is the same, so coming back and going in
 *  again is quick. */
export function levelsOf(world: CubeValue, tiles: unknown, top: HexMapPayload) {
  const root: Level = { cube: world, map: top, tiles };
  const made = new Map<string, Level>();
  /** The year the maps on screen were gone into in. */
  let asked = top.year;

  function below(above: Level, step: MapStep, year: number): Level | string {
    const card = new WorldPlaceNode({ scale: step.kind });
    let from = above, place: string;
    if (step.kind === "country") {
      const realm = above.map.realms[step.realm - 1];
      if (!realm) return "There is no such realm here";
      // Cut from the whole world, as a province is, so a place is in one spot by every way in.
      [from, place] = [root, realm.name];
    } else if (step.kind === "province") {
      from = root;
      place = at(root.map, above === root ? step.tile : tileAbove(root.map, above.map, step.tile));
    } else if (step.kind === "town") {
      const here = above.map.settlements.filter((s) => s.tile === step.tile);
      const town = here.find((s) => s.abandoned === null) ?? here[here.length - 1];
      if (!town) return "Nobody ever lived there";
      // A village is on its province's map alone.
      if (root.map.settlements.some((s) => s.name === town.name)) from = root;
      place = town.name;
    } else {
      place = at(above.map, step.tile);
      if (step.floor !== undefined) card.literals.floor = step.floor + 1;
      card.literals.year = year;
    }
    const { world: cube, tiles: inside } = card.data({ world: [from.cube], place: [place] });
    if (isSolError(cube)) return cube.message;
    const chart = card.cachedChart;
    if (!isCubeValue(cube) || !isChartValue(chart) || chart.payload?.kind !== "hexmap") return "This map couldn't be made";
    return { cube, map: chart.payload, tiles: inside };
  }

  function reach(chain: readonly MapStep[], year: number): Level | string {
    let level = root, key = "";
    for (const step of chain) {
      // A building is told as it stands in the year it is gone into; the land and the towns hold every year at once.
      key += `/${JSON.stringify(step)}${step.kind === "property" ? `@${year}` : ""}`;
      const next = made.get(key) ?? below(level, step, year);
      if (typeof next === "string") return next;
      made.set(key, next);
      level = next;
    }
    return level;
  }

  return {
    async open(chain: readonly MapStep[], year: number, layer: HexMapLayer): Promise<HexMapPayload | string> {
      // A turn for the page to draw the wait before the core takes the thread.
      await new Promise((r) => setTimeout(r, 0));
      asked = year;
      const level = reach(chain, year);
      return typeof level === "string" ? level : { ...level.map, year: Math.min(year, level.map.years), layer };
    },
    /** A tile's own row on the map gone down to, with the columns that have something in them; null with no history. */
    row(chain: readonly MapStep[], tile: number): CubeValue | null {
      const level = reach(chain, asked);
      const all = typeof level === "string" ? null : level.tiles;
      if (!isCubeValue(all) || (all.columns[0]?.cells.length ?? 0) <= tile) return null;
      const columns = all.columns.map((c) => ({ ...c, cells: [c.cells[tile] ?? null] })).filter((c) => c.cells[0] !== null);
      // Which tile it is, then what opens, then its plain facts: a row this wide shows its first few columns.
      const table = (v: unknown) => isCubeValue(v) || isFrameValue(v);
      const rank = (c: (typeof columns)[number]) => (["Tile", "Column", "Row"].includes(c.name) ? 0 : table(c.cells[0]) ? 1 : 2);
      columns.sort((a, b) => rank(a) - rank(b));
      return { ...all, columns };
    },
    /** The way between two tiles of the map gone down to, on foot, by ship where that is quicker. */
    async find(chain: readonly MapStep[], from: number, to: number): Promise<{ path: number[]; km: number; days: number; ships: boolean } | string> {
      const level = reach(chain, asked);
      if (typeof level === "string") return level;
      const { route, distance, days } = new JourneyNode().data({ world: [level.cube], from: [at(level.map, from)], to: [at(level.map, to)] });
      if (isSolError(route)) return route.message;
      if (!isFrameValue(route) || typeof distance !== "number" || typeof days !== "number") return "There is no way there";
      const col = (name: string) => route.columns.find((c) => c.name === name)?.values ?? [];
      return { path: col("Tile").map((t) => Number(t) - 1), km: distance, days, ships: col("By").includes("Ship") };
    },
  };
}
