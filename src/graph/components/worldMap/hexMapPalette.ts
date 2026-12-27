// [[worldbuilding-pack#World Map]], [[C100]] chartIsAValue: the world map's own colors. The land and the sea are a fixed atlas palette, one for a
// light ground and one for a dark; a layer of numbers takes the app's colormaps; the realms are 24 steps of one lightness
// band round the hue circle.
import type { HexMapLayer, HexMapPayload } from "../../chartValue";
import { colormapRgb } from "../../colormaps";
import { oklchToHex } from "../../palette";
import { iterMax } from "../../nodes/mathUtils";
import { themeColor } from "../themeColor";
import type { HexWorld } from "./hexMapData";

export type Rgb = readonly [number, number, number];
/** The app's light and dark, and black on white, for a printer. */
export type MapMode = "light" | "dark" | "ink";

const rgbOf = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
export const cssOf = ([r, g, b]: Rgb, alpha = 1): string => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;
export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export interface MapPalette {
  /** By biome number, the water's three first. */
  biome: readonly Rgb[];
  /** Land with nothing said about it, under the realms. */
  paper: Rgb;
  deep: Rgb;
  shallow: Rgb;
  lake: Rgb;
  coast: Rgb;
  river: Rgb;
  road: Rgb;
  ink: Rgb;
  /** Behind a name, so it reads over anything. */
  halo: Rgb;
  /** Where the light falls on a slope, and where it doesn't. */
  lit: Rgb;
  shade: Rgb;
  /** How strongly slopes are drawn. */
  relief: number;
  mark: Rgb;
  markRing: Rgb;
  /** Plowed ground, a strip a color. */
  crops: readonly Rgb[];
  roofs: readonly Rgb[];
  wall: Rgb;
  wallRim: Rgb;
  /** A street, and the trodden ground between houses. */
  street: Rgb;
  /** Paved: a market, a court. */
  paving: Rgb;
  garden: Rgb;
  /** A town's great roofs. */
  slate: Rgb;
  /** Fields up close, a crop a color, and what grows between them. */
  soil: readonly Rgb[];
  hedge: Rgb;
  /** Crowns of leaf and of needle, lit and dark by turns. */
  crowns: readonly Rgb[];
  firs: readonly Rgb[];
  sand: Rgb;
  /** A river wide enough to have banks. */
  water: Rgb;
  plank: Rgb;
}

const light: MapPalette = {
  biome: ["#9dbfd1", "#b9d3de", "#a9cbd9", "#f4f6f6", "#d3cfb9", "#9fbca0", "#cdd896", "#97bb7b", "#72a57f", "#e6d38c", "#6a9c62", "#f0dba3", "#dccb93", "#93bdb0", "#bda68c"].map(rgbOf),
  paper: rgbOf("#ede4cf"), deep: rgbOf("#8fb4c9"), shallow: rgbOf("#c3dae2"), lake: rgbOf("#abccda"),
  coast: rgbOf("#4f6f80"), river: rgbOf("#6f9db6"), road: rgbOf("#8f4a30"), ink: rgbOf("#33291f"), halo: rgbOf("#fbf6e9"),
  lit: rgbOf("#fffaf0"), shade: rgbOf("#4a3a2c"), relief: 0.5,
  mark: rgbOf("#33291f"), markRing: rgbOf("#fffaf0"),
  crops: ["#e6cf7c", "#d9c05f", "#bccb74", "#9fbd68", "#cdb58a"].map(rgbOf), roofs: ["#b8654a", "#a65640", "#c4805c", "#8e8b93", "#a98a68"].map(rgbOf),
  wall: rgbOf("#8d867b"), wallRim: rgbOf("#3b342c"), street: rgbOf("#ece1c6"), paving: rgbOf("#f6efdc"), garden: rgbOf("#c3cf97"), slate: rgbOf("#6f7480"),
  soil: ["#dcc48a", "#cdb07c", "#d9cf8d", "#b9c17c", "#c9a57d"].map(rgbOf), hedge: rgbOf("#6f8a52"),
  crowns: ["#86a765", "#769a5c", "#93b06d", "#6a8f58"].map(rgbOf), firs: ["#5f8a6c", "#527c62", "#6c9676", "#4a725a"].map(rgbOf),
  sand: rgbOf("#ecdfbd"), water: rgbOf("#9fc4d6"), plank: rgbOf("#b48a5c"),
};

const dark: MapPalette = {
  biome: ["#14262f", "#213b47", "#26454f", "#c3cfd3", "#84826d", "#4a6857", "#7f8c50", "#527745", "#366551", "#a08d4e", "#2f6239", "#b89c61", "#8f8152", "#4b7673", "#84705c"].map(rgbOf),
  paper: rgbOf("#6d675b"), deep: rgbOf("#11212a"), shallow: rgbOf("#294855"), lake: rgbOf("#25434f"),
  coast: rgbOf("#0a141a"), river: rgbOf("#6a9db3"), road: rgbOf("#e0ad8c"), ink: rgbOf("#f4eee0"), halo: rgbOf("#1a1712"),
  lit: rgbOf("#fff3dc"), shade: rgbOf("#0c0a08"), relief: 0.5,
  mark: rgbOf("#f7f1e3"), markRing: rgbOf("#1a1712"),
  crops: ["#a8934a", "#937f3b", "#7f8f49", "#64803f", "#85734f"].map(rgbOf), roofs: ["#9c553e", "#874634", "#a96b4d", "#74727b", "#8a6f53"].map(rgbOf),
  wall: rgbOf("#a59d90"), wallRim: rgbOf("#14110e"), street: rgbOf("#6f6552"), paving: rgbOf("#857a64"), garden: rgbOf("#5c6b3c"), slate: rgbOf("#5b616d"),
  soil: ["#7d6b43", "#6c573a", "#7a7143", "#5f6a3b", "#6f5440"].map(rgbOf), hedge: rgbOf("#34472a"),
  crowns: ["#4d6e3a", "#426234", "#587a42", "#385630"].map(rgbOf), firs: ["#35584a", "#2c4c40", "#3f6554", "#264238"].map(rgbOf),
  sand: rgbOf("#8a7c5c"), water: rgbOf("#2f5668"), plank: rgbOf("#8f6c46"),
};

const WHITE = rgbOf("#ffffff"), BLACK = rgbOf("#141414");
const greys = (...at: string[]): Rgb[] => at.map(rgbOf);
/** Black on white: what a biome is, its marks say (`drawTexture`). */
const ink: MapPalette = {
  biome: [...greys("#dedede", "#ebebeb", "#e6e6e6"), ...Array.from({ length: 12 }, () => WHITE)],
  paper: WHITE, deep: rgbOf("#d6d6d6"), shallow: rgbOf("#f0f0f0"), lake: rgbOf("#e9e9e9"),
  coast: BLACK, river: rgbOf("#6e6e6e"), road: BLACK, ink: BLACK, halo: WHITE,
  lit: WHITE, shade: BLACK, relief: 0.13,
  mark: BLACK, markRing: WHITE,
  crops: greys("#ffffff", "#f4f4f4", "#ededed", "#f8f8f8", "#f1f1f1"), roofs: greys("#ffffff", "#ffffff", "#f1f1f1", "#e4e4e4", "#ffffff"),
  wall: WHITE, wallRim: BLACK, street: WHITE, paving: WHITE, garden: WHITE, slate: rgbOf("#d9d9d9"),
  soil: greys("#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff"), hedge: rgbOf("#4c4c4c"),
  crowns: greys("#ffffff", "#ffffff", "#f3f3f3", "#ececec"), firs: greys("#ffffff", "#f3f3f3", "#ffffff", "#e8e8e8"),
  sand: WHITE, water: rgbOf("#ebebeb"), plank: WHITE,
};

export const MAP_PALETTE: Record<MapMode, MapPalette> = { light, dark, ink };

/** A floor plan's own colors: the page, the walls, and what a floor is made of. */
export interface PlanPalette {
  outside: Rgb;
  wall: Rgb;
  /** The line round a room and a door, and the ink on the floor. */
  line: Rgb;
  ink: Rgb;
  floors: Record<"stone" | "wood" | "earth" | "cave" | "court" | "garden" | "water", Rgb>;
  ripple: Rgb;
  leaf: Rgb;
  stoneLit: Rgb;
  door: Rgb;
  secret: Rgb;
  pit: Rgb;
}

export const PLAN_PALETTE: Record<MapMode, PlanPalette> = {
  light: {
    outside: rgbOf("#efe8d6"), wall: rgbOf("#3a332c"), line: rgbOf("#1f1a16"), ink: rgbOf("#33291f"),
    floors: { stone: rgbOf("#fbf8ef"), wood: rgbOf("#ecd9b4"), earth: rgbOf("#e2d2b2"), cave: rgbOf("#e9e2d3"), court: rgbOf("#e6dfcd"), garden: rgbOf("#d3dfb2"), water: rgbOf("#b3d3df") },
    ripple: rgbOf("#5f94ab"), leaf: rgbOf("#7c9a55"), stoneLit: rgbOf("#d8d0c0"), door: rgbOf("#b98149"), secret: rgbOf("#c2452f"), pit: rgbOf("#1d1814"),
  },
  dark: {
    outside: rgbOf("#23211e"), wall: rgbOf("#0a0908"), line: rgbOf("#cfc6b4"), ink: rgbOf("#f0e8d8"),
    floors: { stone: rgbOf("#59544b"), wood: rgbOf("#67543a"), earth: rgbOf("#5b4d3a"), cave: rgbOf("#4f4a42"), court: rgbOf("#4d4a40"), garden: rgbOf("#4a5a36"), water: rgbOf("#2c5262") },
    ripple: rgbOf("#7fb2c6"), leaf: rgbOf("#86a45e"), stoneLit: rgbOf("#847c6e"), door: rgbOf("#b98149"), secret: rgbOf("#e8745c"), pit: rgbOf("#050404"),
  },
  ink: {
    outside: WHITE, wall: WHITE, line: BLACK, ink: BLACK,
    floors: { stone: WHITE, wood: WHITE, earth: WHITE, cave: WHITE, court: WHITE, garden: WHITE, water: rgbOf("#e6e6e6") },
    ripple: rgbOf("#5a5a5a"), leaf: rgbOf("#4c4c4c"), stoneLit: WHITE, door: WHITE, secret: rgbOf("#8a8a8a"), pit: BLACK,
  },
};

/** The colors a realm is drawn in: its ground, the band inside its border, and the border line. */
export interface RealmColor { fill: string; band: string; line: string }

// Once round the wheel in order, every other step a tier darker: a history picks a realm's number far from its
// neighbors' (`Realm::color`, `world/mod.rs`), so numbers alike must be hues alike.
const REALM_HUES = Array.from({ length: 24 }, (_, i) => ({ hue: i * 15 + 25, tier: i % 2 }));
const REALM_TIERS = {
  light: { fill: [[0.83, 0.085], [0.72, 0.105]], drop: 0.15, line: 0.33 },
  dark: { fill: [[0.62, 0.095], [0.5, 0.1]], drop: -0.13, line: 0.22 },
} as const;

const realmColors = (mode: "light" | "dark"): RealmColor[] => REALM_HUES.map(({ hue, tier }) => {
  const t = REALM_TIERS[mode], [L, C] = t.fill[tier];
  return { fill: oklchToHex(L, C, hue), band: oklchToHex(L - t.drop, C * 1.25, hue), line: oklchToHex(t.line, 0.05, hue) };
});

const REALMS: Record<MapMode, RealmColor[]> = {
  light: realmColors("light"), dark: realmColors("dark"),
  ink: REALM_HUES.map(({ tier }) => ({ fill: tier ? "#e2e2e2" : "#f4f4f4", band: tier ? "#8c8c8c" : "#b8b8b8", line: "#141414" })),
};

export const realmColor = (mode: MapMode, color: number): RealmColor => REALMS[mode][((color % 24) + 24) % 24];

/** A layer of numbers: where a value sits on its colormap, and what its legend says. */
export interface Scale { lo: number; hi: number; unit: string; name: string; color: (t: number) => Rgb; value: (tile: number) => number }

const MAPS: Partial<Record<HexMapLayer, Record<MapMode, string>>> = {
  temperature: { light: "RdYlBu_r", dark: "RdYlBu_r", ink: "Greys" },
  rainfall: { light: "YlGnBu", dark: "YlGnBu", ink: "Greys" },
};

/** Heights as an atlas tints them, from the lowland's green to bare rock; two atlases, the light one's lowland palest. */
const HEIGHTS: Record<MapMode, Rgb[]> = {
  light: ["#a9c79a", "#cfd99f", "#efe2ab", "#dfbf85", "#c1956a", "#a2796a", "#efeae6"].map(rgbOf),
  dark: ["#48664c", "#6c7a50", "#93895a", "#93734d", "#7e5843", "#75605c", "#cfcac6"].map(rgbOf),
  ink: greys("#ffffff", "#ededed", "#d6d6d6", "#bcbcbc", "#a0a0a0", "#868686"),
};
const HARVEST: Record<MapMode, Rgb[]> = {
  light: ["#efe7d2", "#e6dba0", "#c8cc72", "#8fb055", "#4f8a45", "#24603a"].map(rgbOf),
  dark: ["#3f3b33", "#5a5638", "#77793f", "#8f9f4b", "#a9c862", "#d6ec9b"].map(rgbOf),
  ink: greys("#ffffff", "#ededed", "#d6d6d6", "#bcbcbc", "#a0a0a0", "#868686"),
};

const along = (stops: readonly Rgb[], t: number): Rgb => {
  const u = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(u));
  return mixRgb(stops[i], stops[i + 1], u - i);
};

/** The value a share `q` of the land sits under, so one freak peak doesn't flatten the rest. */
function landQuantile(world: HexWorld, value: (t: number) => number, q: number): number {
  const all: number[] = [];
  for (let t = 0; t < world.tiles; t++) if (world.biome[t] > 2) all.push(value(t));
  if (all.length === 0) return 0;
  all.sort((a, b) => a - b);
  return all[Math.min(all.length - 1, Math.floor(q * all.length))];
}

const roundUp = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8].find((m) => m * p >= v) ?? 10) * p;
};

/** People a square kilometer a tile feeds: the tile's own count says as much about its size as its soil. */
const density = (world: HexWorld) => { const area = Math.max(1e-9, (Math.sqrt(3) / 2) * world.tileKm ** 2); return (t: number) => world.feeds[t] / area; };

export function layerScale(world: HexWorld, layer: HexMapLayer, mode: MapMode): Scale | null {
  const map = MAPS[layer]?.[mode];
  // A pale colormap glares on a dark page, so there it is laid on a shade down.
  const dim = mode === "dark" ? 0.82 : 1;
  const named = (t: number): Rgb => { const c = colormapRgb(map ?? "viridis", mode === "ink" ? t * 0.55 : t) ?? [128, 128, 128]; return [c[0] * dim, c[1] * dim, c[2] * dim]; };
  switch (layer) {
    case "elevation": return { name: "Elevation", unit: "m", lo: 0, hi: roundUp(landQuantile(world, (t) => world.elevation[t], 0.995)), color: (t) => along(HEIGHTS[mode], t), value: (t) => world.elevation[t] };
    case "temperature": {
      const far = Math.max(10, roundUp(Math.max(Math.abs(landQuantile(world, (t) => world.temperature[t], 0.01) - 10), Math.abs(landQuantile(world, (t) => world.temperature[t], 0.99) - 10))));
      return { name: "Temperature", unit: "°C", lo: 10 - far, hi: 10 + far, color: named, value: (t) => world.temperature[t] };
    }
    case "rainfall": return { name: "Rainfall", unit: "mm", lo: 0, hi: roundUp(landQuantile(world, (t) => world.rainfall[t], 0.99)), color: named, value: (t) => world.rainfall[t] };
    case "farmland": {
      const v = density(world);
      return { name: "Feeds", unit: "people/km²", lo: 0, hi: roundUp(landQuantile(world, v, 0.99)), color: (t) => along(HARVEST[mode], t), value: v };
    }
    default: return null;
  }
}

/** A layer of numbers, drawn plainly under thin borders. */
export const isData = (layer: HexMapLayer): boolean => layer !== "terrain" && layer !== "realms" && layer !== "faiths";

const LAYERS: readonly { value: HexMapLayer; label: string }[] = [
  { value: "terrain", label: "Terrain" }, { value: "realms", label: "Realms" }, { value: "faiths", label: "Faiths" }, { value: "elevation", label: "Elevation" },
  { value: "temperature", label: "Temperature" }, { value: "rainfall", label: "Rainfall" }, { value: "farmland", label: "Farmland" },
];

const OF_TOWN: readonly HexMapLayer[] = ["terrain", "realms", "elevation"];

/** What a map can be colored by: no realms where nobody lives and no faiths where nobody believes, a town's districts and its hills, and a floor plan only as
 *  it is. */
export const layersOf = (p: HexMapPayload) => (p.plan ? [] : p.town ? LAYERS.filter((l) => OF_TOWN.includes(l.value)).map((l) => (l.value === "realms" ? { ...l, label: "Districts" } : l))
  : LAYERS.filter((l) => (l.value !== "realms" || p.realms.length > 0) && (l.value !== "faiths" || (p.faiths?.length ?? 0) > 0)));

/** The layer a map can show for the one picked. */
export const layerOn = (p: HexMapPayload, layer: HexMapLayer): HexMapLayer => (layersOf(p).some((l) => l.value === layer) ? layer : "terrain");

export const scaleShare = (s: Scale, v: number): number => (s.hi > s.lo ? (v - s.lo) / (s.hi - s.lo) : 0.5);

/** The most people any settlement ever had, so a town's mark means the same size all through the years. */
export const mostPeople = (lists: readonly { people: number[] }[]): number => iterMax(lists.map((s) => iterMax(s.people)));

/** Light or dark by the ground a figure stands on, so an HTML Page's own colors decide there. */
export function modeOn(el: Element): MapMode {
  const css = themeColor("--surface", "", el);
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(css), rgb = /([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/.exec(css);
  const c = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : rgb ? rgb.slice(1).map(Number) : null;
  return c && 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] <= 128 ? "dark" : "light";
}
