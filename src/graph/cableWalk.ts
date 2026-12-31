// [[canvas-interactions#Walking the cables]], [[B3]] sameNodeEverywhere
// I steps the selection through the cards feeding a card, O through the cards it feeds. Home stays the card the walk
// began on, so each press is the next of ITS cables; Enter makes the card you are on the new home.
import type { GraphEditor } from "./graphEditor";
import type { Schemes, SolenoidNode } from "./schemes";
import type { View } from "./view";
import { ConduitNode, FormatControllerNode, GroupNode } from "./nodeClasses";
import { conduitInKey, conduitOutKey } from "./nodes/conduit";
import { cableGhostStore, cableSelectionStore, socketHoverCableStore } from "./cableState";
import { selectNode, unselectAllNodes } from "./canvasCommands";
import { dockedNodeStore } from "./dockedNodeStore";
import { nodeDisplayName } from "./catalogUtils";
import { resolveVisibleTarget } from "./flyToNode";
import { measuredBox } from "./nodeSize";
import { presentSocketKeys } from "./presentSocketStore";
import { registerNodeForget, registerNodeForgetAll } from "./nodeStoreRegistry";
import { createNotifier } from "./storeKit";
import { zoomAt } from "./zoomAt";

type Editor = GraphEditor<Schemes>;
export type WalkSide = "input" | "output";

interface WalkStop {
  nodeId: string;
  /** The home card's sockets that lead here, by label. */
  via: string[];
  cables: string[];
}

interface Walk {
  home: string;
  side: WalkSide;
  stops: WalkStop[];
  at: number;
  editor: Editor;
  view: View;
  camera: { x: number; y: number; k: number };
  /** Whether the view shows home beside the card arrived at. */
  homeShown: boolean;
}

let _walk: Walk | null = null;
const { notify, subscribe, version } = createNotifier();

const end = () => {
  if (!_walk) return;
  _walk = null;
  socketHoverCableStore.clear();
  notify();
};

const portLabel = (node: SolenoidNode, side: WalkSide, key: string): string => {
  const port = (side === "input" ? node.inputs : node.outputs)[key] as { label?: string } | undefined;
  return port?.label || key;
};

/** Where a cable goes on past a card that is only wiring: a Conduit's lane, or a Format Controller docked on a card. */
function through(node: SolenoidNode | undefined, side: WalkSide, key: string): string | null {
  if (node instanceof ConduitNode) {
    const lane = Number(key.split("_")[1]);
    return side === "input" ? conduitInKey(lane) : conduitOutKey(lane);
  }
  if (node instanceof FormatControllerNode && dockedNodeStore.get(node.id)) return side === "input" ? "in" : "out";
  return null;
}

/** The cards on `side` of `homeId`, in the order its sockets stand, one stop per card. A group's are its members' cables
 *  that cross its edge. */
export function walkStops(editor: Editor, homeId: string, side: WalkSide): WalkStop[] {
  const home = editor.getNode(homeId);
  if (!home) return [];
  const topDown = (a: SolenoidNode, b: SolenoidNode) => (a.position?.y ?? 0) - (b.position?.y ?? 0) || (a.position?.x ?? 0) - (b.position?.x ?? 0);
  const own = home instanceof GroupNode
    ? home.members.map((id) => editor.getNode(id)).filter((n): n is SolenoidNode => !!n).sort(topDown)
    : [home];
  const inside = new Set([homeId, ...own.map((n) => n.id)]);
  const leaving = new Map<string, { id: string; far: string; farKey: string }[]>();
  for (const c of editor.getConnections()) {
    if (cableGhostStore.isGhost(c.id)) continue;
    const [near, nearKey, far, farKey] = side === "input"
      ? [c.target, c.targetInput, c.source, c.sourceOutput] : [c.source, c.sourceOutput, c.target, c.targetInput];
    const k = `${near}\u0001${nearKey}`;
    const list = leaving.get(k);
    if (list) list.push({ id: c.id, far, farKey }); else leaving.set(k, [{ id: c.id, far, farKey }]);
  }
  const stops = new Map<string, WalkStop>();
  const reach = (nodeId: string, key: string, label: string, path: string[]) => {
    const ends = (leaving.get(`${nodeId}\u0001${key}`) ?? [])
      .map((e) => ({ ...e, node: editor.getNode(e.far) }))
      .filter((e): e is typeof e & { node: SolenoidNode } => !!e.node)
      .sort((a, b) => topDown(a.node, b.node));
    for (const e of ends) {
      if (path.includes(e.id)) continue;
      const cables = [...path, e.id];
      const on = through(e.node, side, e.farKey);
      if (on !== null) { reach(e.far, on, label, cables); continue; }
      if (inside.has(e.far)) continue;
      const stop = stops.get(e.far);
      if (!stop) { stops.set(e.far, { nodeId: e.far, via: [label], cables }); continue; }
      if (!stop.via.includes(label)) stop.via.push(label);
      stop.cables.push(...cables);
    }
  };
  for (const n of own) for (const key of presentSocketKeys(n, side)) reach(n.id, key, portLabel(n, side, key), []);
  return [...stops.values()];
}

const READABLE = 0.45;

/** Both cards in view when they fit at a size worth reading, else the one arrived at; says whether home is in view. The camera stays put when it already shows them. */
function show(editor: Editor, view: View, homeId: string, targetId: string): boolean {
  const el = view.container.getBoundingClientRect();
  const { x, y, k } = view.transform;
  const css = getComputedStyle(document.documentElement);
  const top = Math.max(0, (parseFloat(css.getPropertyValue("--chrome-top-px")) || 0) - el.top);
  const boxes = [homeId, targetId].map((id) => ({ id, b: measuredBox(view, id, editor) }));
  const seen = boxes.every(({ b }) => b && b.x * k + x >= 0 && b.y * k + y >= top && (b.x + b.w) * k + x <= el.width && (b.y + b.h) * k + y <= el.height);
  if (seen && k >= READABLE) return true;
  const [h, t] = boxes.map(({ b }) => b);
  const refs = boxes.map(({ id }) => ({ id }));
  if (h && t) {
    const w = Math.max(h.x + h.w, t.x + t.w) - Math.min(h.x, t.x), tall = Math.max(h.y + h.h, t.y + t.h) - Math.min(h.y, t.y);
    if (Math.min(el.width / w, (el.height - top) / tall) < READABLE) refs.shift();
  }
  void zoomAt(view, refs, { padding: "10%" });
  return refs.length === 2;
}

function arrive(w: Walk): void {
  const stop = w.stops[w.at];
  const target = resolveVisibleTarget(w.editor, stop?.nodeId ?? w.home);
  unselectAllNodes();
  cableSelectionStore.clear();
  selectNode(target, false);
  socketHoverCableStore.set(stop?.cables ?? []);
  _walk = { ...w, homeShown: !stop || show(w.editor, w.view, resolveVisibleTarget(w.editor, w.home), target) };
  notify();
}

export const cableWalk = {
  subscribe,
  version,
  active: (): boolean => _walk !== null,
  end,

  /** What the pill says, or null when no walk is on. `at` is 0 on the home card; `home` is its name when it is out of view. */
  now(): { side: WalkSide; via: string; at: number; of: number; home: string | null } | null {
    if (!_walk) return null;
    const { editor, home, side, stops, at, homeShown } = _walk;
    const node = homeShown ? undefined : editor.getNode(home), stop = stops[at];
    return { side, via: stop?.via.join(", ") ?? "", at: stop ? at + 1 : 0, of: stops.length, home: node ? nodeDisplayName(node) : null };
  },

  /** The next (`by` 1) or previous (-1) card on `side`. Begins a walk from the one selected card; false with none. */
  step(editor: Editor, view: View, side: WalkSide, by: 1 | -1): boolean {
    if (_walk && _walk.editor === editor) {
      const w = _walk;
      if (w.side === side && w.stops.length) {
        const n = w.stops.length;
        arrive({ ...w, at: w.at < 0 ? (by === 1 ? 0 : n - 1) : (w.at + by + n) % n });
        return true;
      }
      const stops = walkStops(editor, w.home, side);
      arrive({ ...w, side, stops, at: by === 1 ? 0 : Math.max(0, stops.length - 1) });
      return true;
    }
    const selected = editor.getNodes().filter((n) => (n as { selected?: boolean }).selected === true);
    if (selected.length !== 1) return false;
    const home = selected[0].id, stops = walkStops(editor, home, side);
    arrive({ home, side, stops, at: by === 1 ? 0 : Math.max(0, stops.length - 1), editor, view, camera: { ...view.transform }, homeShown: true });
    return true;
  },

  /** The card you are on becomes home, so the next press walks its cables. */
  settle(): void {
    if (!_walk) return;
    const { editor, view, stops, at, side } = _walk;
    const home = stops[at]?.nodeId;
    if (!home) return;
    arrive({ ..._walk, home, stops: walkStops(editor, home, side), at: -1, camera: { ...view.transform } });
  },

  /** Back to the home card and the view the walk began with. */
  back(): void {
    if (!_walk) return;
    const { view, editor, home, camera } = _walk;
    end();
    unselectAllNodes();
    selectNode(resolveVisibleTarget(editor, home), false);
    void view.setCamera(camera);
  },
};

registerNodeForget((id) => { if (_walk && (_walk.home === id || _walk.stops.some((s) => s.nodeId === id))) end(); });
registerNodeForgetAll(end);
