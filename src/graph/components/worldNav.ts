// [[C100]] chartIsAValue
import { getOwningEditor, getOwningView } from "../activeGraph";
import { processEdited, processGraph } from "../process";
import { GraphConnection } from "../graphModel";
import { nodeNameStore } from "../nodeNameStore";
import { worldSurfaceStore } from "../worldSurfaceStore";
import type { Schemes } from "../schemes";
import { getVaultRoot, isDemoVaultPath } from "../demoVault";
import { openExternal } from "../fileBridge";
import { obsidianNewUrl, obsidianOpenUrl } from "../obsidianLinks";
import { HexWorldNode, WorldHistoryNode, WorldMapNode, WorldPlaceNode, WriteObsidianNode } from "../nodeClasses";
import type { KeptThing } from "../nodes/world";
import { NoLand, pickPicture, readRelief, rowsFor } from "../worldRelief";
import { rereadChanged } from "../vaultReturn";
import { keepThing, keptAs, keptName, type KeptKind } from "../worldKeep";
import type { GraphNode } from "../graphModel";
import { isChartValue, type HexMapPayload } from "../chartValue";
import type { HexMapAction } from "./worldMap/HexMapView";

/** The height a map's land takes at `width`, a hex grid's rows being √3/2 as far apart as its columns. */
export const landShapeHeight = (p: Pick<HexMapPayload, "cols" | "rows">, width: number): number =>
  Math.round(Math.min(560, Math.max(120, (width * p.rows * 0.866) / p.cols)));

const MAX_WALK = 8;

/** The World Map a surface draws: the node itself, or the one up to 8 single-inlet hops upstream, as a Controls panel is found. */
export function worldMapTarget(nodeId: string): string | null {
  const editor = getOwningEditor(nodeId);
  let cur = editor?.getNode(nodeId);
  for (let hops = 0; editor && cur && hops <= MAX_WALK; hops++) {
    if (cur instanceof WorldMapNode) return cur.id;
    const incoming = editor.getConnections().filter((c) => c.target === cur!.id);
    if (incoming.length !== 1) return null;
    cur = editor.getNode(incoming[0].source);
  }
  return null;
}

/** The nearest card of a kind a card's world came through: up the World cables. */
function upTheWorld<T extends GraphNode>(nodeId: string, is: (n: GraphNode) => n is T): T | null {
  const editor = getOwningEditor(nodeId);
  let cur: GraphNode | undefined = editor?.getNode(nodeId);
  for (let hops = 0; editor && cur && hops <= MAX_WALK; hops++) {
    if (is(cur)) return cur;
    const at: string = cur.id;
    const up = editor.getConnections().find((c) => c.target === at && c.targetInput === "world");
    cur = up && editor.getNode(up.source);
  }
  return null;
}

/** The Hex World a card's world was made by, through any World History between. */
export const worldMaker = (nodeId: string): HexWorldNode | null => upTheWorld(nodeId, (n) => n instanceof HexWorldNode);

/** The World History a card's world lived, if it has one. */
export const worldPast = (nodeId: string): WorldHistoryNode | null => upTheWorld(nodeId, (n) => n instanceof WorldHistoryNode);

/** The Cube a map shows: what the nearest card up its World cable made. */
export function worldShown(nodeId: string): unknown {
  const card = upTheWorld(nodeId, (n) => n instanceof HexWorldNode || n instanceof WorldHistoryNode || n instanceof WorldPlaceNode);
  return card?.cachedResult;
}

/** The rows of its tiles, each with its own tables inside; a world with no history has none. */
export function worldTiles(nodeId: string): unknown {
  return upTheWorld(nodeId, (n) => n instanceof WorldHistoryNode || n instanceof WorldPlaceNode)?.cachedTiles;
}

/** Whether a map shows a region, whose names and ground are the world's to change. */
export const isRegion = (nodeId: string): boolean => upTheWorld(nodeId, (n) => n instanceof HexWorldNode || n instanceof WorldPlaceNode) instanceof WorldPlaceNode;

type NamedThing = "land" | "river" | "realm" | "settlement";
const LONGEST_NAME = 40;

/** The author's names on the World surface: what a thing was made as, and a change to it, kept on the card that made it.
 *  Answers why a name can't be had, else null. */
export function worldNames(mapId: string, p: HexMapPayload) {
  const cards = (): (HexWorldNode | WorldHistoryNode | null)[] => [worldMaker(mapId), worldPast(mapId)];
  const keeper = (what: NamedThing) => (what === "land" || what === "river" ? worldMaker(mapId) : worldPast(mapId));
  const madeOf = (renames: Record<string, string>, name: string) => Object.keys(renames).find((k) => renames[k] === name);
  return {
    made: (name: string): string | undefined => p.made?.[name] ?? cards().map((c) => c && madeOf(c.renames, name)).find((n) => !!n) ?? undefined,
    async rename(what: NamedThing, from: string, to: string): Promise<string | null> {
      const card = keeper(what);
      if (!card) return "There is no card upstream to keep the name";
      const name = to.trim();
      const made = p.made?.[from] ?? madeOf(card.renames, from) ?? from;
      if (name === from) return null;
      const note = p.notes?.find((x) => x.kind === (what === "land" ? "landmass" : what) && x.name === from);
      if (note) return `Its note names it. Rename ${note.path} in Obsidian`;
      if (name.length > LONGEST_NAME) return `A name has at most ${LONGEST_NAME} letters`;
      const taken = [...p.realms, ...p.settlements, ...p.rivers, ...p.lands].some((x) => x.name.toLowerCase() === name.toLowerCase() && x.name !== from);
      if (name && name !== made && taken) return `Something is already called ${name}`;
      const { [made]: _was, ...rest } = card.renames;
      card.renames = !name || name === made ? rest : { ...rest, [made]: name };
      await processEdited(card.id);
      return null;
    },
  };
}

/** A year picked or a layer changed, wherever the map is drawn: the card's own setting moves and everything after it
 *  recalculates. A year another card sends stays that card's. */
export async function applyWorldAction(mapId: string, a: HexMapAction): Promise<void> {
  const editor = getOwningEditor(mapId);
  const node = editor?.getNode(mapId);
  if (!editor || !(node instanceof WorldMapNode)) return;
  let changed = false;
  if (a.layer && a.layer !== node.layer) { node.layer = a.layer; changed = true; }
  const wired = editor.getConnections().some((c) => c.target === mapId && c.targetInput === "year");
  if (a.year !== undefined && !wired && node.literals.year !== a.year) { node.literals.year = a.year; changed = true; }
  if (changed) await processEdited(mapId);
}

const NOTE_FOLDER = { realm: "Realms", settlement: "Settlements", river: "Rivers", landmass: "Landmasses", place: "Places", faith: "Religions" } as const;

/** What a new note about something on the map starts with: enough for the map to know it again when it is renamed. */
export function newWorldNote(folder: string, kind: keyof typeof NOTE_FOLDER, name: string, made: string, at: [number, number]): { path: string; text: string } {
  const [column, row] = at;
  const called = (name || `Place at ${column}, ${row}`).replace(/[<>:"|?*/\\]/g, "-");
  const props = [`type: ${kind === "faith" ? "religion" : kind}`, ...(kind === "place" ? [] : [`made: ${JSON.stringify(made)}`]), ...(kind === "place" || kind === "settlement" ? [`column: ${column}`, `row: ${row}`] : [])];
  return { path: [folder.trim().replace(/^\/+|\/+$/g, ""), NOTE_FOLDER[kind], `${called}.md`].filter(Boolean).join("/"), text: `---\n${props.join("\n")}\n---\n` };
}

/** Opening and making vault notes from the World surface; undefined with no vault of the person's own. */
export function worldNotes(mapId: string, p: HexMapPayload) {
  const vault = getVaultRoot().trim();
  if (!vault || isDemoVaultPath(vault)) return undefined;
  const go = (url: string | null) => { if (url) void openExternal(url); };
  return {
    open: (path: string) => go(obsidianOpenUrl(vault, path)),
    make(kind: keyof typeof NOTE_FOLDER, name: string, tile: number) {
      const map = getOwningEditor(mapId)?.getNode(mapId);
      const folder = map instanceof WorldMapNode ? map.stringLiterals.folder ?? "World" : "World";
      const note = newWorldNote(folder, kind, name, worldNames(mapId, p).made(name) ?? name, [tile % p.cols + 1, Math.floor(tile / p.cols) + 1]);
      go(obsidianNewUrl(vault, note.path, note.text));
    },
  };
}

/** Gives a world a history: a World History and a World Map beside it, connected, and the map open in its place. */
export async function giveHistory(world: HexWorldNode): Promise<void> {
  const editor = getOwningEditor(world.id), view = getOwningView(world.id);
  if (!editor || !view) return;
  const past = new WorldHistoryNode(), map = new WorldMapNode();
  const at = view.position(world.id) ?? { x: 0, y: 0 };
  let x = at.x + world.width + 80;
  for (const card of [past, map]) {
    await editor.addNode(card);
    nodeNameStore.ensure(card.id, card.constructor.name);
    await view.moveNode(card.id, { x, y: at.y });
    x += card.width + 80;
  }
  await editor.addConnection(new GraphConnection(world, "world", past, "world") as Schemes["Connection"]);
  await editor.addConnection(new GraphConnection(past, "world", map, "world") as Schemes["Connection"]);
  await processGraph(past.id, undefined, { topology: true });
  worldSurfaceStore.open(map.id);
}

/** What was kept from a map, and keeping more: each is a row of the card's Vault Notes, with its story as it was seen. */
export function worldKept(mapId: string, world: HexMapPayload) {
  const map = getOwningEditor(mapId)?.getNode(mapId);
  if (!(map instanceof WorldMapNode)) return undefined;
  const writer = (): WriteObsidianNode | null => {
    const editor = getOwningEditor(mapId);
    const to = editor?.getConnections().find((c) => c.source === mapId && c.sourceOutput === "notes" && editor.getNode(c.target) instanceof WriteObsidianNode);
    return to ? (editor!.getNode(to.target) as WriteObsidianNode) : null;
  };
  const is = (kind: KeptKind, name: string, of?: string) => {
    const made = keptAs(kind, name, world, of);
    return (k: KeptThing) => k.kind === kind && (k.made ?? k.name) === made;
  };
  return {
    list: map.kept.map((k) => ({ ...k, name: keptName(k, world) })),
    has: (kind: KeptKind, name: string, of?: string): boolean => map.kept.some(is(kind, name, of)),
    async toggle(kind: KeptKind, name: string, year: number, here?: HexMapPayload, of?: string, tile?: number): Promise<void> {
      const it = is(kind, name, of);
      if (map.kept.some(it)) map.kept = map.kept.filter((k) => !it(k));
      else {
        const thing = keepThing(kind, name, world, year, here, of, tile);
        if (!thing) return;
        map.kept = [...map.kept, thing];
      }
      await processEdited(mapId);
    },
    /** Whether a Write to Obsidian takes the notes. */
    writes: writer() !== null,
    /** Writes the notes by the card connected, adding one where there is none; answers what came of it. */
    async write(): Promise<string> {
      const card = writer() ?? await addWriter(mapId);
      if (!card) return "The notes couldn't be connected to a card that writes them";
      if (!card.enabled) return `Arm "${card.label}" on the canvas first, as it writes to your vault`;
      await card.run();
      const said = card.statusMessage;
      await rereadChanged();
      return said;
    },
  };
}

/** A Write to Obsidian beside a map, taking its notes and making those that aren't there; not armed. */
async function addWriter(mapId: string): Promise<WriteObsidianNode | null> {
  const editor = getOwningEditor(mapId), view = getOwningView(mapId), map = editor?.getNode(mapId);
  if (!editor || !view || !(map instanceof WorldMapNode)) return null;
  const card = new WriteObsidianNode({ label: "Write what I kept", target: "properties", createNotes: true });
  const at = view.position(mapId) ?? { x: 0, y: 0 };
  await editor.addNode(card);
  nodeNameStore.ensure(card.id, card.constructor.name);
  await view.moveNode(card.id, { x: at.x + map.width + 80, y: at.y });
  await editor.addConnection(new GraphConnection(map, "notes", card, "rows") as Schemes["Connection"]);
  await processGraph(card.id, undefined, { topology: true });
  return card;
}

/** The picture a world's land is made from, and changing it: the map takes the picture's shape. */
export function worldRelief(worldId: string) {
  const world = getOwningEditor(worldId)?.getNode(worldId);
  if (!(world instanceof HexWorldNode)) return undefined;
  /** The map's width as it is, wired or typed. */
  const wide = (): number => (isChartValue(world.cachedChart) ? (world.cachedChart.payload as HexMapPayload).cols : world.literals.cols ?? 120);
  return {
    name: world.relief ? world.reliefName || "A picture" : null,
    async pick(): Promise<string> {
      const file = await pickPicture();
      if (!file) return "";
      let relief;
      try { relief = await readRelief(file); } catch (e) { return e instanceof NoLand ? `${file.name} is all one shade, so there is no land in it` : `${file.name} can't be read as a picture`; }
      world.relief = relief.text;
      world.reliefName = file.name;
      const wired = getOwningEditor(worldId)?.getConnections().some((c) => c.target === worldId && c.targetInput === "rows");
      if (!wired) world.literals = { ...world.literals, rows: rowsFor(wide(), relief.wide, relief.tall) };
      await processEdited(worldId);
      return `The land is made from ${file.name}`;
    },
    clear(): void {
      // The height came with the picture, and goes with it unless it has been changed since.
      const [w, h] = world.relief.split("|")[0].split("x").map(Number);
      if (world.literals.rows === rowsFor(wide(), w, h)) { const { rows: _, ...rest } = world.literals; world.literals = rest; }
      world.relief = "";
      world.reliefName = "";
      void processEdited(worldId);
    },
  };
}
