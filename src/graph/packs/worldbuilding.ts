// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/worldbuilding-pack.md
import { HexWorldNode, JourneyNode, WorldHistoryNode, WorldMapNode, WorldPlaceNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import type { Pack } from "./packShared";

// Catalog type strings must not change: saves key on them.
const PATH = ["Packs", "Worldbuilding"];

export const WORLDBUILDING_PACK: Pack = {
  id: "worldbuilding",
  seed: "pack-worldbuilding",
  name: "Worldbuilding",
  description: "Makes hex-tile worlds for stories and games: land, climate and rivers, then a thousand years of realms rising and falling that you can scrub through year by year. Paint the land yourself, name your own realms, go down from a country to a town to a single cellar, and find what a thousand years left there.",
  builtin: true,
  defaultActive: false,
  group: "Stories & Games",
  nodes: [
    { path: PATH, entry: {
      type: "hex-world", added: NEXT_RELEASE, label: "Hex World",
      description: "Makes a world of hex tiles from a seed: coastlines, mountains, winds and rain, rivers that run to the sea, and what grows where. Raise, lower and paint the land by hand, and the rivers and weather answer.",
      create: () => new HexWorldNode(), parity: false,
      keywords: "world map hex hexagon tile fantasy worldbuilding generator terrain continent island planet land heightmap biome climate river procedural dnd rpg game master novel azgaar",
    } },
    { path: PATH, entry: {
      type: "world-history", added: NEXT_RELEASE, label: "World History",
      description: "Lives out a world's history year by year. Realms settle, spread, fight, split and fall, towns grow and empty, and every event is written down. Start it with realms of your own or let it find them.",
      create: () => new WorldHistoryNode(), parity: false,
      keywords: "world history simulation timeline years realms kingdoms empires nations states wars civilization rise fall chronicle lore events cities towns fantasy worldbuilding",
    } },
    { path: PATH, entry: {
      type: "world-map", added: NEXT_RELEASE, label: "World Map",
      description: "Draws a world and scrubs through its years. Shows the realms, the terrain, the climate or the farmland, and gives tables of who held what in the year you stop at.",
      create: () => new WorldMapNode(), parity: false,
      keywords: "world map hex atlas political borders realms time scrub scrubber timeline year slider play animate layers terrain chart fantasy worldbuilding",
    } },
    { path: PATH, entry: {
      type: "world-place", added: NEXT_RELEASE, label: "World Place",
      description: "Opens one place in a world: a country to its borders, the province round a hex, a town with its districts and walls, or a floor of a building or dungeon. Each is cut from the map above, so coasts, rivers and streets are where they were.",
      create: () => new WorldPlaceNode(), parity: false,
      keywords: "region local map zoom detail drill down hex subhex country province village town city castle dungeon building floor plan inn temple tomb battlemap area inset child map fantasy worldbuilding",
    } },
    { path: PATH, entry: {
      type: "world-journey", added: NEXT_RELEASE, label: "Journey",
      description: "Finds the quickest way between two places in a world and how many days it takes, around the mountains and through the passes, by land or by ship.",
      create: () => new JourneyNode(), parity: false,
      keywords: "journey travel route path distance days road quest trip march ship sail horse walking pace fantasy worldbuilding",
    } },
  ],
};
