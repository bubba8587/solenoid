// [[standoffs#The solver runs last]] (the seed rule), [[A1]] visualGraphCalculator
// Console-only: group fit and a whole-canvas Tidy measure painted DOM, so they need the live app. scripts/tune-seeds.mjs
// patches the returned geometry in place, not as a re-export, which would rewrite every hand-authored id.
import { SEEDS, clearAndLoadSeed } from "./seeds";
import { getEditor, getView, graphBusy, graphSettled } from "./process";
import { autoArrange } from "./canvasCommands";
import { GroupNode } from "./nodeClasses";
import { autofitGroupWithHistory, majorityColor } from "./groupLogic";
import { setGroupsCollapsed } from "./groupPush";
import { standoffStore, settleStandoffs } from "./standoffs";
import { getLastLoadIdMap } from "./persistence";
import { hasInflightConnections } from "./connectionStore";

interface TunedNodeGeometry {
  x: number;
  y: number;
  width?: number;  // GroupNode only — the autofitted box
  height?: number;
  /** GroupNode only: the color the app gives a new group of these members. */
  color?: string;
}

const frames = (n: number) =>
  new Promise<void>((r) => {
    const step = (left: number) => (left <= 0 ? r() : requestAnimationFrame(() => step(left - 1)));
    step(n);
  });

/** Every card's painted size, as one string to compare frame to frame. */
const cardSizes = () =>
  [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map((n) => `${n.offsetWidth}x${n.offsetHeight}`).join(",");

/** Resolves once no card of `ids` is loading (a geocode, a forecast, a vault read: each grows its card when it lands,
 *  which no pass announces), no pass runs, and no card has changed size for `quietMs` and `quietFrames` both (an
 *  embed or a lazy figure renders a frame or two late, and frames come slower on a busy machine); or at `capMs`. A load
 *  of a card outside `ids`, left over from a graph already torn down, is not waited on. */
const settled = (ids: readonly string[], quietMs = 300, quietFrames = 10, capMs = 4000) =>
  new Promise<void>((r) => {
    const end = performance.now() + capMs;
    let last = cardSizes(), since = performance.now(), still = 0;
    const step = () => {
      const now = cardSizes(), t = performance.now();
      if (now !== last || hasInflightConnections(ids) || graphBusy()) { last = now; since = t; still = 0; } else still++;
      if ((t - since >= quietMs && still >= quietFrames) || t > end) r();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

/** Per-group tidy and autofit, a whole-canvas Tidy, then the standoffs. */
async function arrange(editor: NonNullable<ReturnType<typeof getEditor>>, view: NonNullable<ReturnType<typeof getView>>, groups: GroupNode[]): Promise<void> {
  const collapsed = groups.filter((g) => g.collapsed);
  if (collapsed.length) {
    await setGroupsCollapsed(editor, view, collapsed, false);
    await frames(2);
  }
  for (const g of groups) {
    if (g.members.length > 1) {
      await autoArrange({ groupId: g.id });
      await frames(2);
    }
    await autofitGroupWithHistory(editor, view, g);
    await frames(2);
  }

  // Then a whole-canvas Tidy, exactly what pressing T does, so the baked layout equals the tidied one. The groups are
  // still expanded: laid out collapsed, a group's hidden members would lie under its neighbors' boxes.
  await autoArrange({ skipConfirm: true });
  await frames(2);
  if (collapsed.length) {
    await setGroupsCollapsed(editor, view, collapsed, true);
    await frames(2);
  }

  // Standoffs settle last, against the tidied positions.
  if (!standoffStore.isEmpty()) {
    settleStandoffs();
    await frames(2);
  }
}

/** Collapsed groups are expanded around the pass so each box wraps REAL member
 *  sizes; the geometry comes back keyed by the seed file's node ids. */
async function tuneSeed(id: string, opts?: { colorsOnly?: boolean }): Promise<Record<string, TunedNodeGeometry>> {
  if (!SEEDS[id]) throw new Error(`unknown seed "${id}"`);
  // The page's last pass (the startup seed's, the last tune's) finishes before this seed replaces the graph, and the
  // fonts are in, since text sets a card's size.
  await graphSettled();
  await document.fonts.ready;
  const ok = await clearAndLoadSeed(id);
  if (!ok) throw new Error(`seed "${id}" failed to load`);
  const editor = getEditor();
  const view = getView();
  if (!editor || !view) throw new Error("editor/view not ready");
  const idMap = new Map(getLastLoadIdMap());

  // Async values (CSV fetches, chart renders) grow cards, and tidy must measure
  // the settled sizes.
  await graphSettled();
  await settled(editor.getNodes().map((n) => n.id));

  // Per group first, so each box wraps real painted member sizes before the whole-canvas pass moves it as a unit.
  const groups = editor.getNodes().filter((n): n is GroupNode => n instanceof GroupNode);
  if (!opts?.colorsOnly) await arrange(editor, view, groups);

  const out: Record<string, TunedNodeGeometry> = {};
  for (const [savedId, liveId] of idMap) {
    const node = editor.getNode(liveId);
    const pos = view.position(liveId);
    if (!node || !pos) continue;
    const geom: TunedNodeGeometry = { x: Math.round(pos.x), y: Math.round(pos.y) };
    if (node instanceof GroupNode) {
      geom.width = Math.round(node.width);
      geom.height = Math.round(node.height);
      geom.color = majorityColor(node.members.map((m) => editor.getNode(m)).filter((m): m is NonNullable<typeof m> => !!m));
    }
    out[savedId] = geom;
  }
  return out;
}

declare global {
  interface Window {
    __solenoidTuneSeed?: (id: string, opts?: { colorsOnly?: boolean }) => Promise<Record<string, TunedNodeGeometry>>;
  }
}
window.__solenoidTuneSeed = tuneSeed;
