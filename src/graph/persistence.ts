// [[B12]] noForwardCompat, [[save-format#A save loses nothing quietly]]
import { flushDrafts } from "./draftFlush";
import { isDesktop, isAndroidApp } from "./fileBridge";
import { GraphConnection, GraphNode } from "./graphModel";
import type { SolenoidNode, SolenoidConnection } from "./schemes";
import { getEditor, getView, processGraph, beginGraphRebuild, endGraphRebuild } from "./process";
import { repositionDockedNodes, clearHistory } from "./canvasCommands";
import { savedNodeBody, restoreNodeState, savedSideTables, restoreSideTables, type SavedNodeBody, type SavedStandoff, type SideTables } from "./savedNodeBody";
import { ctorRegistry } from "./nodeCtorRegistry";
import { FormatControllerNode, PlaceholderNode, CompositeNode, placeholderFor } from "./nodeClasses";
import { reconcileFcTypes } from "./fcReconcile";
import { rebuildGroupMembership } from "./groupMembership";
import { syncGroupCollapse } from "./groupCollapse";
import { forgetAllNodes } from "./nodeStoreRegistry";
import { drawnCableStore, type SavedDrawnCable } from "./drawnCables";
import { nodeNameStore } from "./nodeNameStore";
import { writeTextForm, readTextForm } from "./textForm";
import { validateSavedGraph, CURRENT_SAVE_VERSION, deriveMissingNodeSockets, remapNodeRefs, type NodeRefs } from "./persistenceCore";
import { packsStore, allPacks } from "./packs";
import { pushNotice } from "./noticeStore";
import { documentStore } from "./documentStore";
import "./reportStore"; // registers its forget-all, which closes the report on load
import { presentationStore } from "./presentationStore";
import { compositeEditorStore } from "./compositeEditorStore";
import { paletteStore, reportPaletteStore } from "./palette";
import { docMetaStore } from "./docMetaStore";
import { commentStore } from "./commentStore";
import { pinStore } from "./pinStore";
import { loadRevealStore } from "./loadReveal";
import { zoomAt } from "./zoomAt";
import { restoreLiterals } from "./literalFields";
import { displayNameOf } from "./nodeNamer";


const SWITCH_CURTAIN_MIN_WORK = 300;


export interface SavedNode extends SavedNodeBody {
  id: string;
  name?: string;
  x: number;
  y: number;
}

export interface SavedConnection {
  source: string;
  sourceOutput: string;
  target: string;
  targetInput: string;
}

export type { SavedStandoff };

export interface SavedGraph extends SideTables {
  v: number;
  nodes: SavedNode[];
  connections: SavedConnection[];
  drawnCables?: SavedDrawnCable[];
  palette?: { base?: string; overrides?: Record<string, string> };
  reportPalette?: { base?: string; overrides?: Record<string, string> };
  meta?: { author?: string; tags?: string[]; foreign?: boolean; networkAllowed?: boolean; scriptsAllowed?: boolean };
  savedAt?: number;
  packs?: string[];
}


export function serializeGraph(): SavedGraph | null {
  const raw = buildRawSavedGraph();
  if (!raw) return null;
  return readTextForm(writeTextForm(raw));
}

function buildRawSavedGraph(): SavedGraph | null {
  const editor = getEditor();
  const view = getView();
  if (!editor || !view) return null;

  const nodes: SavedNode[] = editor.getNodes().map((n) => {
    const pos = view.position(n.id) ?? { x: 0, y: 0 };
    const body = savedNodeBody(n);
    return {
      id: n.id,
      name: nodeNameStore.ensure(n.id, body.type),
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      ...body,
    };
  });

  const connections: SavedConnection[] = editor.getConnections().map((c) => ({
    source: c.source,
    sourceOutput: c.sourceOutput,
    target: c.target,
    targetInput: c.targetInput,
  }));

  const g: SavedGraph = { v: CURRENT_SAVE_VERSION, nodes, connections, ...savedSideTables((id) => !!editor.getNode(id)) };
  const drawnCables = drawnCableStore.serialize();
  if (drawnCables.length > 0) g.drawnCables = drawnCables;
  const palette = paletteStore.docPalette();
  if (palette) g.palette = palette;
  const reportPalette = reportPaletteStore.reportPalette();
  if (reportPalette) g.reportPalette = reportPalette;
  const meta = docMetaStore.docMeta();
  if (meta) g.meta = meta;
  const packs = allPacks().filter((p) => packsStore.isActive(p.id)).map((p) => p.id);
  if (packs.length > 0) g.packs = packs;
  return g;
}

let _lastLoadIdMap: ReadonlyMap<string, string> = new Map();
export function getLastLoadIdMap(): ReadonlyMap<string, string> {
  return _lastLoadIdMap;
}

/** The notice a load would refuse this graph with (the structural gate, then the version gate), or null when it loads. */
export function loadRefusal(g: SavedGraph): string | null {
  const valid = validateSavedGraph(g);
  if (!valid.ok) return `Couldn't open this graph: ${valid.reason}. Your current work is unchanged.`;
  if (g.v !== CURRENT_SAVE_VERSION) {
    return g.v > CURRENT_SAVE_VERSION
      ? `This file was saved by a newer version of Solenoid (format v${g.v}) and can't be opened here. Update the app to load it.`
      : `This file uses an old save format (v${g.v}) that this build no longer opens.`;
  }
  return null;
}

export async function loadGraph(g: SavedGraph, opts?: { curtain?: boolean }): Promise<boolean> {
  const editor = getEditor();
  const view = getView();
  if (!editor || !view) return false;

  const refusal = loadRefusal(g);
  if (refusal) {
    pushNotice(refusal, "error", 0);
    return false;
  }

  const snapshot = serializeGraph();

  _edits++;
  suspendAutosave();
  beginGraphRebuild();
  try {
    const { placeholdered, unplugged } = await rebuildGraph(g, editor, view, opts?.curtain ?? true);
    if (placeholdered.length > 0) {
      const types = [...new Set(placeholdered)].join(", ");
      pushNotice(
        `${placeholdered.length} node${placeholdered.length === 1 ? "" : "s"} (type: ${types}) couldn't be loaded here. Placeholders keep your wiring and data intact. Turn the matching pack on, or open the file in a build that has them, to restore.`,
        "warn",
      );
    }
    if (unplugged.length > 0) pushNotice(unpluggedText(unplugged), "warn", 0);
    return true;
  } catch (err) {
    console.error("[solenoid] graph load failed; rolling back to the previous graph", err);
    if (snapshot) {
      try {
        await rebuildGraph(snapshot, editor, view);
        pushNotice("That graph couldn't be loaded, so your previous work was restored.", "error");
      } catch (err2) {
        console.error("[solenoid] rollback also failed", err2);
        // Deliberately unbalanced: autosave must never write the wreckage over the good copy.
        suspendAutosave();
        pushNotice(
          "That graph couldn't be loaded and the previous graph couldn't be restored. Reload the app to recover your last autosave.",
          "error",
          0,
        );
      }
    } else {
      pushNotice("That graph couldn't be loaded.", "error");
    }
    return false;
  } finally {
    loadRevealStore.finish();
    endGraphRebuild();
    resumeAutosave();
    clearHistory();
  }
}

/** The cables a load had to leave out, each as "Geocode to Weather": the next autosave writes the file without them. */
function unpluggedText(cables: string[]): string {
  const shown = [...new Set(cables)];
  const more = shown.length > 4 ? `, and ${shown.length - 4} more` : "";
  const one = cables.length === 1;
  return `${cables.length} ${one ? "cable" : "cables"} couldn't be reconnected, since a card no longer has that socket or takes that type: ${shown.slice(0, 4).join("; ")}${more}. Rewire ${one ? "it" : "them"} to get the old answers back.`;
}

async function rebuildGraph(
  g: SavedGraph,
  editor: NonNullable<ReturnType<typeof getEditor>>,
  view: NonNullable<ReturnType<typeof getView>>,
  allowCurtain = true,
): Promise<{ placeholdered: string[]; unplugged: string[] }> {
  const oldWork = editor.getNodes().length + editor.getConnections().length;
  const newWork = (g.nodes?.length ?? 0) + (g.connections?.length ?? 0);
  const curtain = allowCurtain && oldWork + newWork > SWITCH_CURTAIN_MIN_WORK;
  // rAF then a task: the build yields only to microtasks, so without a real paint the curtain never shows.
  const paint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  if (curtain) { loadRevealStore.begin(); await paint(); }
  const buildTotal = Math.max(1, curtain ? oldWork + newWork : newWork);
  let buildDone = 0;
  const bump = () => { if (curtain) loadRevealStore.setProgress((buildDone += 1) / buildTotal); };
  const yieldEvery = 24;
  let n = 0;
  const chunkYield = async () => { if (curtain && ++n % yieldEvery === 0) await paint(); };
  for (const c of [...editor.getConnections()]) {
    await editor.removeConnection(c.id);
    if (curtain) bump();
    await chunkYield();
  }
  for (const node of [...editor.getNodes()]) {
    await editor.removeNode(node.id);
    if (curtain) bump();
    await chunkYield();
  }
  forgetAllNodes();
  presentationStore.stop();
  compositeEditorStore.close();
  paletteStore.setDocPalette(g.palette ?? null);
  reportPaletteStore.setReportPalette(g.reportPalette ?? null);
  docMetaStore.setDocMeta(g.meta ?? null);

  const reg = ctorRegistry();
  const idMap = new Map<string, string>();
  _lastLoadIdMap = idMap;
  const created: GraphNode[] = [];
  const placeholdered: string[] = [];
  const unplugged: string[] = [];

  const unknownIds = new Set(g.nodes.filter((sn) => !reg.has(sn.type)).map((sn) => sn.id));
  const phSockets = deriveMissingNodeSockets(unknownIds, g.connections ?? []);

  const toBuild: Array<{ node: GraphNode; x: number; y: number }> = [];
  for (const sn of g.nodes) {
    const Ctor = reg.get(sn.type);
    let node: GraphNode;
    if (!Ctor) {
      node = placeholderFor(sn, phSockets.get(sn.id));
      placeholdered.push(sn.type);
    } else {
      node = new Ctor({ ...sn.init });
      restoreLiterals(node, sn);
    }
    idMap.set(sn.id, node.id);
    nodeNameStore.claim(node.id, sn.name, sn.type);
    restoreNodeState(node.id, sn);
    created.push(node);
    toBuild.push({ node, x: sn.x ?? 0, y: sn.y ?? 0 });
  }
  for (let i = 0; i < toBuild.length; i += yieldEvery) {
    await Promise.all(toBuild.slice(i, i + yieldEvery).map(async ({ node, x, y }) => {
      await editor.addNode(node as SolenoidNode);
      await view.moveNode(node.id, { x, y });
      bump();
    }));
    if (curtain) await paint();
  }

  const isLive = (id: string) => !!editor.getNode(id);
  for (const node of created) {
    remapNodeRefs(node as unknown as NodeRefs, idMap, isLive);
    if (node instanceof PlaceholderNode) remapNodeRefs(node.savedInit, idMap, isLive);
  }

  for (const sc of g.connections) {
    const s = idMap.get(sc.source);
    const t = idMap.get(sc.target);
    if (!s || !t) continue;
    const src = editor.getNode(s);
    const tgt = editor.getNode(t);
    if (!src || !tgt) continue;
    try {
      await editor.addConnection(
        new GraphConnection(src, sc.sourceOutput, tgt, sc.targetInput) as SolenoidConnection,
      );
    } catch {
      const twice = editor.connectionsInto(t).some((c) => c.source === s && c.sourceOutput === sc.sourceOutput && c.targetInput === sc.targetInput);
      if (!twice) unplugged.push(`${displayNameOf(src)} to ${displayNameOf(tgt)}`);
    }
    bump();
  }

  restoreSideTables(g, (id) => {
    const live = idMap.get(id);
    return live && editor.getNode(live) ? live : undefined;
  });

  for (const node of created) {
    if (node instanceof CompositeNode) await node.hydrate(reg);
  }
  for (const node of created) {
    if (node instanceof FormatControllerNode) node.dockSelf(editor);
  }
  reconcileFcTypes(editor, null);

  drawnCableStore.load(g.drawnCables ?? []);

  rebuildGroupMembership(editor);

  await processGraph();
  // zoomAt over an empty node set yields a NaN transform.
  if (editor.getNodes().length > 0) await zoomAt(view, editor.getNodes());
  syncGroupCollapse(editor, view);

  // Two frames: a Decimal chip lays out late, so docked FCs can snap only once heights settle.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const hosts = new Set<string>();
    for (const n of editor.getNodes()) {
      const h = (n as { hostNodeId?: string }).hostNodeId;
      if (n instanceof FormatControllerNode && h) hosts.add(h);
    }
    for (const h of hosts) repositionDockedNodes(h);
  }));

  return { placeholdered, unplugged };
}


const AUTOSAVE_DELAY = 700;

let _suspend = 0;
let _timer: ReturnType<typeof setTimeout> | null = null;
/** Every edit that changes the save asks for an autosave, so the asks count the edits; a load counts too. */
let _edits = 0;
/** The canvas as the history last serialized it, the edit count, document and fresh-capture count it was taken at. */
let _offered: { graph: SavedGraph; edits: number; docId: string | null; fresh: number } | null = null;

function suspendAutosave() { _suspend++; }
function resumeAutosave() { _suspend = Math.max(0, _suspend - 1); }

/** The history's capture of the live canvas (a draft left uncommitted, as the idle autosave takes it), which the
 *  pending autosave writes instead of serializing again while no edit and no load has come since. */
export function offerCapture(graph: SavedGraph): void {
  _offered = { graph, edits: _edits, docId: documentStore.currentId(), fresh: documentStore.freshCaptures() };
}

export function scheduleAutosave(): void {
  _edits++;
  if (_suspend > 0) return;
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(() => {
    _timer = null;
    if (_suspend > 0) return;
    const o = _offered;
    _offered = null;
    // A save or swap since the capture wrote a newer canvas, which may hold an edit no ask counted.
    const fresh = o && o.edits === _edits && o.docId === documentStore.currentId() && o.fresh === documentStore.freshCaptures();
    const graph = fresh ? o.graph : undefined;
    documentStore.captureCurrent({ keepDrafts: true, graph });
  }, AUTOSAVE_DELAY);
}

// The stores a save holds beside the cards ask for an autosave themselves, so a store-only edit (a pack turned on, a
// foreign document's network allowed, a palette, a comment, a pin) is saved and counts as an edit; a load's own
// settings only count.
for (const subscribe of [docMetaStore.subscribe, paletteStore.subscribe, reportPaletteStore.subscribe, packsStore.subscribe, commentStore.subscribe, pinStore.subscribe]) {
  subscribe(scheduleAutosave);
}

/** Saves a pending edit now: leaving the app (Android's back gesture, `androidBack.ts`) doesn't wait for the timer. */
export function flushSaveNow(): void {
  flushOnExit();
}

function flushOnExit(): void {
  if (_suspend > 0) return;
  const flushed = flushDrafts();
  if (_timer === null && !flushed) return;
  if (_timer) clearTimeout(_timer);
  _timer = null;
  documentStore.captureCurrent();
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushOnExit);
  // Android can end an app in the background without a pagehide, so leaving it saves too.
  if (isAndroidApp()) document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushOnExit(); });
  // Closing the desktop window has no guaranteed pagehide; a throwing handler would keep the window open.
  else if (isDesktop()) {
    void import("@tauri-apps/api/window").then((m) =>
      m.getCurrentWindow().onCloseRequested(() => { try { flushOnExit(); } catch (e) { console.error("[solenoid] close flush failed", e); } }));
  }
}

