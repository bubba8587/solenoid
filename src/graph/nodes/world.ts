// [[B15]] leanCore; the Worldbuilding pack, tree/specs/computation/worldbuilding-pack.md.
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { chartOut, cubeIn, cubeOut, frameIn, frameOut, numIn, numOut, strIn } from "./shared";
import { LEFT_OUT, setting } from "../inputRoles";
import type { ChartValue, HexMapLayer } from "../chartValue";
import type { ChartOptions } from "./chartOptions";
import type { CubeValue, FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { Shape } from "../frameShape";
import type { FrameHint } from "../frameHint";

type Table = FrameValue | SolError | null;
type WorldCube = CubeValue | SolError | null;
type Col = { name: string; type: "string" | "number" | "logical" };
const cols = (type: Col["type"], ...names: string[]): Col[] => names.map((name) => ({ name, type }));

/** The columns of a world's tables, as the core names them (`nodes/world.rs`). */
const TILE_COLUMNS: Col[] = [
  ...cols("number", "Tile", "Column", "Row"), ...cols("string", "Land"),
  ...cols("number", "Elevation", "Temperature", "Rainfall", "People Fed"), ...cols("string", "Goods", "Landmass", "River"),
  ...cols("number", "Flow", "Flows To"),
];
const COLUMNS: Record<string, Col[]> = {
  tiles: TILE_COLUMNS,
  realms: [...cols("string", "Realm"), ...cols("number", "Founded", "Fallen"), ...cols("string", "Capital", "Broke From"), ...cols("number", "Map Color")],
  settlements: [...cols("string", "Settlement"), ...cols("number", "Tile", "Column", "Row", "Founded", "Abandoned", "People"), ...cols("logical", "Harbor")],
  events: [...cols("number", "Year"), ...cols("string", "Event", "Realm", "Other Realm"), ...cols("number", "Tile"), ...cols("string", "What Happened"), ...cols("logical", "Yours")],
  census: [...cols("number", "Year"), ...cols("string", "Realm"), ...cols("number", "Tiles", "People", "Settlements")],
  mapRealms: [...cols("string", "Realm"), ...cols("number", "Tiles", "Area", "People", "Settlements", "Founded")],
  notes: [...cols("string", "path", "type", "made", "realm", "capital"), ...cols("number", "people", "tiles", "founded", "ended", "column", "row")],
  rulers: [...cols("string", "Ruler", "Realm"), ...cols("number", "From", "To"), ...cols("string", "How It Ended")],
  quests: [...cols("string", "Quest"), ...cols("number", "From", "To"), ...cols("string", "Asked By", "About", "What They Ask", "In The Way", "If Nobody Goes", "What They Don't Say", "Reward"), ...cols("number", "Tile", "Column", "Row", "Goal Tile"), ...cols("logical", "Yours")],
  religions: [...cols("string", "Religion"), ...cols("number", "Founded", "Faded"), ...cols("string", "Founder", "Holds Sacred", "Broke From"), ...cols("number", "Column", "Row", "People At The End"), ...cols("string", "Creed"), ...cols("number", "Map Color")],
  finds: [...cols("string", "Find", "Kind"), ...cols("number", "Room", "Tile", "Column", "Row", "Since"), ...cols("string", "What It Is", "Leads To")],
  mapTiles: [...TILE_COLUMNS, ...cols("string", "Realm")],
  mapSettlements: [...cols("string", "Settlement", "Realm"), ...cols("number", "People", "Tile", "Column", "Row"), ...cols("logical", "Harbor"), ...cols("number", "Founded")],
  route: [...cols("number", "Tile", "Column", "Row"), ...cols("string", "Land", "Settlement", "By"), ...cols("number", "Distance", "Day")],
};
const shape = (table: string): Shape | null => (COLUMNS[table] ? { columns: COLUMNS[table] } : null);

const LAND_SHAPE_META = {
  continents: { label: "Continents" },
  pangaea: { label: "One continent" },
  archipelago: { label: "Archipelago" },
  island: { label: "Large island" },
  inlandsea: { label: "Inland sea" },
  shattered: { label: "Scattered lands" },
} satisfies Record<string, { label: string }>;
export type LandShape = keyof typeof LAND_SHAPE_META;
export const LAND_SHAPE_OPTIONS = Object.entries(LAND_SHAPE_META).map(([value, m]) => ({ value: value as LandShape, label: m.label }));

const WORLD_DOC = "The \"World\" from \"Hex World\" or \"World History\".";

export class HexWorldNode extends GraphNode {
  static inputRoles = {
    seed: setting(1), cols: setting(120), rows: setting(80), land: setting(35), tileKm: setting(30),
    north: setting(65), south: setting(5), warmth: setting(0), wetness: setting(100),
  };
  static socketDocs: Record<string, string> = {
    seed: "Any number. Each one is a different world, and the same one with the same settings is always the same world.",
    land: "How much of the map is above the sea. A picture with a flat black sea has its own.",
    tileKm: "How far it is from the middle of one tile to the next.",
    north: "The latitude of the map's top edge, from 90 at the north pole to -90 at the south.",
    south: "The latitude of the map's bottom edge. For a southern land, make both negative.",
    warmth: "Degrees added everywhere. Try -8 for an ice age.",
    wetness: "100 is an ordinary world, 50 a dry one and 200 a wet one.",
    notes: "The Cube from \"Vault Folder\". A note with type: river or landmass names the one its made property gives.",
    world: "The whole world as one Cube: its tiles, rivers and landmasses are the tables inside.",
    tiles: "A row per tile: where it is, its land and climate, and how many people it could feed.",
  };
  label: string;
  shape: LandShape;
  /** The tiles painted by hand (`worldPaint.ts`). */
  paint: string;
  /** The picture the land is made from in place of its shape (`worldRelief.ts`), and its file's name. */
  relief: string;
  reliefName: string;
  /** The author's names for rivers and landmasses, by the names they are made with. */
  renames: Record<string, string>;
  literals: Record<string, number> = {};
  cachedResult: WorldCube = null;
  cachedChart: ChartValue | SolError | null = null;
  /** Tiles painted by hand, and those that fell off a map made smaller since. */
  cachedPainted: number | null = null;
  cachedOff: number | null = null;
  /** Notes that say something about no river or landmass here, and why. */
  cachedRefused: string[] | null = null;
  /** How many notes were read, and how many were about something else. */
  cachedRead: string | null = null;
  width = 340;
  height = 460;

  constructor(init?: { label?: string; shape?: LandShape; paint?: string; relief?: string; reliefName?: string; renames?: Record<string, string> }) {
    super("HexWorld");
    this.label = init?.label ?? "Hex World";
    this.shape = init?.shape && init.shape in LAND_SHAPE_META ? init.shape : "continents";
    this.paint = init?.paint ?? "";
    this.relief = init?.relief ?? "";
    this.reliefName = init?.reliefName ?? "";
    this.renames = { ...init?.renames };
    this.addInput("seed", numIn("Seed"));
    this.addInput("cols", numIn("Width (tiles)"));
    this.addInput("rows", numIn("Height (tiles)"));
    this.addInput("land", numIn("Land (%)"));
    this.addInput("tileKm", numIn("Tile size (km)"));
    this.addInput("north", numIn("Top latitude"));
    this.addInput("south", numIn("Bottom latitude"));
    this.addInput("warmth", numIn("Added warmth (°C)"));
    this.addInput("wetness", numIn("Rainfall (%)"));
    this.addInput("notes", cubeIn("Notes"));
    this.addOutput("world", cubeOut("World"));
    this.addOutput("tiles", frameOut("Tiles"));
  }

  frameShape(outKey: string): Shape | null {
    return outKey === "tiles" ? shape("tiles") : null;
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { world: WorldCube; tiles: Table } {
    return nodeOnCore(this, inputs) as { world: WorldCube; tiles: Table };
  }
}

export class WorldHistoryNode extends GraphNode {
  static inputRoles = { seed: setting(1), years: setting(1000), realms: setting(12), conflict: setting(50) };
  static socketDocs: Record<string, string> = {
    world: WORLD_DOC,
    starts: "Realms of your own: a name, and the column and row it starts at. Leave the place blank and it settles somewhere good.",
    events: "What you want to happen: a year, the event, the realm, the other realm or a settlement, and your own words for it. War, Collapse, Rebellion, Union, Plague, Settlement, Founding, Abandonment, Conquest, Siege and Peace really happen, and the years after follow. Note is only written down.",
    places: "Places of your own, such as a tower or where the party is: a name, a column and a row, then the first and last year it's there if that matters. \"World Map\" shows them and \"Journey\" goes to them.",
    notes: "The Cube from \"Vault Folder\". A note about a realm, a town, a religion, a ruler, a place or an event makes it so. Its type, a tag or its folder says what it is, in any everyday word.",
    seed: "Any number. Each one is a different history of the same world.",
    realms: "How many realms there are to begin with, yours included. More rise and fall on their own.",
    conflict: "How ready realms are to fight. 0 is a world at peace, 50 is ordinary and 100 is hardly ever quiet.",
    rulers: "Every reign, who and how it ended.",
    quests: "What somebody wants done, from which year to which: who asks, what is in the way, what happens if nobody goes, and what they don't say.",
    religions: "Every religion there was, where it began and with whom, what it broke from and what it asks of people.",
    finds: "What the history left to be found: ruins, tombs, battlefields, lost relics, and what each leads to.",
    tiles: "A row per tile. Open one for its settlements, finds, places and events, and every realm that has held it.",
    census: "Every realm's tiles, people and settlements, counted every ten years. Chart it to see them rise and fall.",
  };
  static frameHints: Record<string, FrameHint> = {
    starts: { columns: [
      { name: "Realm", type: "string", cells: ["Avenmoor", "Tarsk", "Veymar"] },
      { name: "Column", type: "number", cells: [32, 88, 60] },
      { name: "Row", type: "number", cells: [24, 40, 51] },
    ] },
    events: { columns: [
      { name: "Year", type: "number", cells: [214, 390, 611] },
      { name: "Event", type: "string", cells: ["War", "Rebellion", "Note"] },
      { name: "Realm", type: "string", cells: ["Tarsk", "Avenmoor", "Veymar"] },
      { name: "Other", type: "string", cells: ["Veymar", "Low Moor", "Harrowgate"] },
      { name: "What Happened", type: "string", cells: ["Tarsk came for the salt mines.", "Low Moor shut its gates.", "A comet hung there for nine nights."] },
    ] },
    places: { columns: [
      { name: "Place", type: "string", cells: ["The Drowned Tower", "Old Ford", "The party"] },
      { name: "Column", type: "number", cells: [41, 58, 33] },
      { name: "Row", type: "number", cells: [19, 37, 45] },
      { name: "From", type: "number", cells: [302, 0, 620] },
      { name: "To", type: "number", cells: [1000, 510, 640] },
    ] },
  };
  label: string;
  literals: Record<string, number> = {};
  cachedResult: WorldCube = null;
  cachedRealms: Table = null;
  cachedSettlements: Table = null;
  cachedRulers: Table = null;
  cachedReligions: Table = null;
  cachedQuests: Table = null;
  cachedEvents: Table = null;
  cachedFinds: Table = null;
  cachedCensus: Table = null;
  cachedTiles: WorldCube = null;
  /** Realms standing at the end, realms in all, settlements at the end, and wars. */
  cachedCounts: number[] | null = null;
  /** The events asked for that couldn't happen, and why. */
  cachedRefused: string[] | null = null;
  /** How many notes were read, and how many were about something else. */
  cachedRead: string | null = null;
  /** The author's names for realms and settlements, by the names they are made with. */
  renames: Record<string, string>;
  width = 240;
  height = 420;

  constructor(init?: { label?: string; renames?: Record<string, string> }) {
    super("WorldHistory");
    this.label = init?.label ?? "World History";
    this.renames = { ...init?.renames };
    this.addInput("world", cubeIn("World"));
    this.addInput("starts", frameIn("Starting Realms"));
    this.addInput("events", frameIn("Your Events"));
    this.addInput("places", frameIn("Your Places"));
    this.addInput("notes", cubeIn("Notes"));
    this.addInput("seed", numIn("Seed"));
    this.addInput("years", numIn("Years"));
    this.addInput("realms", numIn("Realm count"));
    this.addInput("conflict", numIn("Conflict (%)"));
    this.addOutput("world", cubeOut("World"));
    this.addOutput("realms", frameOut("Realms"));
    this.addOutput("settlements", frameOut("Settlements"));
    this.addOutput("rulers", frameOut("Rulers"));
    this.addOutput("religions", frameOut("Religions"));
    this.addOutput("events", frameOut("Events"));
    this.addOutput("finds", frameOut("Finds"));
    this.addOutput("quests", frameOut("Quests"));
    this.addOutput("census", frameOut("Census"));
    this.addOutput("tiles", cubeOut("Tiles"));
  }

  frameShape(outKey: string): Shape | null {
    return shape(outKey);
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { world: WorldCube; realms: Table; settlements: Table; rulers: Table; religions: Table; events: Table; finds: Table; quests: Table; census: Table; tiles: WorldCube } {
    return nodeOnCore(this, inputs) as { world: WorldCube; realms: Table; settlements: Table; rulers: Table; religions: Table; events: Table; finds: Table; quests: Table; census: Table; tiles: WorldCube };
  }
}

const LAYER_META = {
  realms: { label: "Realms" },
  faiths: { label: "Faiths" },
  terrain: { label: "Terrain" },
  elevation: { label: "Elevation" },
  temperature: { label: "Temperature" },
  rainfall: { label: "Rainfall" },
  farmland: { label: "Farmland" },
} satisfies Record<HexMapLayer, { label: string }>;
export const MAP_LAYER_OPTIONS = Object.entries(LAYER_META).map(([value, m]) => ({ value: value as HexMapLayer, label: m.label }));

/** Something kept from a map: what it is, and its story as it was seen, which its note in the vault starts with. */
export interface KeptThing {
  kind: "realm" | "settlement" | "ruler" | "find" | "event" | "river" | "landmass" | "place" | "building" | "faith" | "quest";
  name: string;
  /** On the whole world's map. */
  tile?: number;
  year?: number;
  /** The town a building is in, or the realm a ruler ruled or an event was in. */
  of?: string;
  /** What it was made as, which it is known by whatever it is called since (`keptAs`). */
  made?: string;
  /** What kind of event it is. */
  event?: string;
  /** Its note's properties as they were seen, for a history that doesn't have it. */
  facts?: Record<string, string | number>;
  text: string;
}
/** Which things World Map gives notes for. */
export type NotesOf = "kept" | "all";
export const NOTES_OF_OPTIONS: { value: NotesOf; label: string; title: string }[] = [
  { value: "kept", label: "Kept", title: "What you kept on the map, and what has a note already" },
  { value: "all", label: "Everything", title: "Every realm, settlement and religion up to that year" },
];

export class WorldMapNode extends GraphNode {
  static inputRoles = { year: setting(LEFT_OUT, "last"), folder: setting("World") };
  static socketDocs: Record<string, string> = {
    world: WORLD_DOC,
    year: "The year to show. The scrubber under the map sets it.",
    route: "The \"Route\" from \"Journey\", drawn on the map. Only the first column is read, the number of each tile.",
    folder: "The vault folder new notes would go in, with Realms and Settlements inside it.",
    options: "key=value pairs separated by semicolons, or a Chart Builder. Reads title and fontsize.",
    chart: "The map with its scrubber, for a Dashboard or a Report.",
    tiles: "Every tile, with the realm that holds it that year.",
    realms: "The realms standing that year, with their tiles and people.",
    settlements: "The settlements standing that year, and whose they are.",
    notes: "A row for each thing you kept on the map and each that has a note already, with its note's path, its properties and its story. Connect it to Rows on \"Write to Obsidian\". Empty on the map of one place, which has only a piece of the counts.",
  };
  static frameHints: Record<string, FrameHint> = {
    route: { columns: [{ name: "Tile", type: "number", cells: [4312, 4313, 4434] }] },
  };
  label: string;
  layer: HexMapLayer;
  /** What was kept from the map, in the order it was. */
  kept: KeptThing[];
  notesOf: NotesOf;
  literals: Record<string, number> = {};
  stringLiterals: Record<string, string> = {};
  chartOptions: ChartOptions = {};
  cachedChart: ChartValue | SolError | null = null;
  cachedYear: number | null = null;
  width = 340;
  height = 480;

  constructor(init?: { label?: string; layer?: HexMapLayer; kept?: KeptThing[]; notesOf?: NotesOf }) {
    super("WorldMap");
    this.label = init?.label ?? "World Map";
    this.layer = init?.layer && init.layer in LAYER_META ? init.layer : "realms";
    this.kept = (init?.kept ?? []).map((k) => ({ ...k }));
    this.notesOf = init?.notesOf === "all" ? "all" : "kept";
    this.addInput("world", cubeIn("World"));
    this.addInput("year", numIn("Year"));
    this.addInput("route", frameIn("Route"));
    this.addInput("folder", strIn("Notes folder"));
    this.addInput("options", strIn("Options"));
    this.addOutput("chart", chartOut("Map"));
    this.addOutput("year", numOut("Year"));
    this.addOutput("tiles", frameOut("Tiles that year"));
    this.addOutput("realms", frameOut("Realms that year"));
    this.addOutput("settlements", frameOut("Settlements that year"));
    this.addOutput("notes", frameOut("Vault Notes"));
  }

  frameShape(outKey: string): Shape | null {
    return outKey === "notes" ? shape("notes") : outKey === "tiles" ? shape("mapTiles") : outKey === "realms" ? shape("mapRealms") : outKey === "settlements" ? shape("mapSettlements") : null;
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { chart: ChartValue | SolError | null; year: number | SolError | null; tiles: Table; realms: Table; settlements: Table; notes: Table } {
    return nodeOnCore(this, inputs) as { chart: ChartValue | SolError | null; year: number | SolError | null; tiles: Table; realms: Table; settlements: Table; notes: Table };
  }
}

export type SeaTravel = "ships" | "land";
export const SEA_TRAVEL_OPTIONS: { value: SeaTravel; label: string; title: string }[] = [
  { value: "ships", label: "Ships where faster", title: "Takes a ship when that saves time. Finding one and landing takes a day." },
  { value: "land", label: "Land only", title: "Never crosses water." },
];

/** What World Place makes a map of; a province is the country round a hex. */
export type PlaceScale = "country" | "province" | "town" | "property";
export const PLACE_SCALE_META: Record<PlaceScale, { label: string }> = {
  country: { label: "Country" },
  province: { label: "Province" },
  town: { label: "Town" },
  property: { label: "Building or dungeon" },
};
export const PLACE_SCALE_OPTIONS = Object.entries(PLACE_SCALE_META).map(([value, m]) => ({ value: value as PlaceScale, label: m.label }));

export class WorldPlaceNode extends GraphNode {
  static inputRoles = { across: setting(8), cols: setting(72), floor: setting(LEFT_OUT, "ground"), year: setting(LEFT_OUT, "last") };
  static socketDocs: Record<string, string> = {
    world: `${WORLD_DOC} A building wants the map of its town, or a world for a find.`,
    place: "Which one. A country is a realm's name and a town a settlement's. A province goes round a settlement, a place of yours, a find, or a column and row such as 45, 12. A building is a landmark of a town, or a find.",
    across: "How much of the world a province covers, in that world's tiles from side to side.",
    cols: "How many tiles a province has from side to side. More is finer, down to a kilometer a tile.",
    year: "When a building is gone into, which decides what is told of it and how worn it is.",
    floor: "Which floor of a building, 1 the top one. Empty is the ground floor.",
    finds: "What is there to find. For a building it is the key: every room, what is dangerous, worth having or hidden.",
    tiles: "A row per tile. Open one for its settlements, finds, places and events, and every realm that has held it.",
  };
  label: string;
  scale: PlaceScale;
  literals: Record<string, number> = {};
  stringLiterals: Record<string, string> = {};
  cachedResult: WorldCube = null;
  cachedFinds: Table = null;
  cachedTiles: WorldCube = null;
  cachedChart: ChartValue | SolError | null = null;
  width = 340;
  height = 440;

  constructor(init?: { label?: string; scale?: PlaceScale }) {
    super("WorldPlace");
    this.label = init?.label ?? "World Place";
    this.scale = init?.scale && init.scale in PLACE_SCALE_META ? init.scale : "province";
    this.addInput("world", cubeIn("World"));
    this.addInput("place", strIn("Place"));
    this.addInput("across", numIn("Covers (tiles)"));
    this.addInput("cols", numIn("Width (tiles)"));
    this.addInput("floor", numIn("Floor"));
    this.addInput("year", numIn("Year"));
    this.addOutput("world", cubeOut("Map"));
    this.addOutput("finds", frameOut("Finds"));
    this.addOutput("tiles", cubeOut("Tiles"));
  }

  frameShape(outKey: string): Shape | null {
    return outKey === "finds" ? shape("finds") : null;
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { world: WorldCube; finds: Table; tiles: WorldCube } {
    return nodeOnCore(this, inputs) as { world: WorldCube; finds: Table; tiles: WorldCube };
  }
}

export class JourneyNode extends GraphNode {
  static inputRoles = { pace: setting(30) };
  static socketDocs: Record<string, string> = {
    world: WORLD_DOC,
    from: "A settlement, a place of yours or a find, or a column and row such as 45, 12.",
    to: "A settlement, a place of yours or a find, or a column and row such as 45, 12.",
    pace: "How far you get in a day on open grass. 30 is on foot and 50 on horseback. Woods, hills and swamps are slower.",
    route: "Every tile on the way, with the day you reach it. \"World Map\" draws it.",
  };
  label: string;
  sea: SeaTravel;
  literals: Record<string, number> = {};
  stringLiterals: Record<string, string> = {};
  cachedResult: Table = null;
  cachedDistance: number | SolError | null = null;
  cachedDays: number | SolError | null = null;
  width = 240;
  height = 300;

  constructor(init?: { label?: string; sea?: SeaTravel }) {
    super("Journey");
    this.label = init?.label ?? "Journey";
    this.sea = init?.sea === "land" ? "land" : "ships";
    this.addInput("world", cubeIn("World"));
    this.addInput("from", strIn("From"));
    this.addInput("to", strIn("To"));
    this.addInput("pace", numIn("Pace (km a day)"));
    this.addOutput("route", frameOut("Route"));
    this.addOutput("distance", numOut("Distance (km)"));
    this.addOutput("days", numOut("Days"));
  }

  frameShape(outKey: string): Shape | null {
    return outKey === "route" ? shape("route") : null;
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { route: Table; distance: number | SolError | null; days: number | SolError | null } {
    return nodeOnCore(this, inputs) as { route: Table; distance: number | SolError | null; days: number | SolError | null };
  }
}
