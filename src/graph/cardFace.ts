// [[A1]] visualGraphCalculator, [[pinned-cards#The card faces]]
// A still copy of a card as the canvas draws it, for a picture of the card somewhere else.
import type { GraphEditor } from "./graphEditor";
import type { Schemes } from "./schemes";
import type { View } from "./view";
import { GroupNode } from "./nodeClasses";
import { groupCollapseStore } from "./groupCollapse";
import { measuredBox } from "./nodeSize";

/** What finds a live card or socket by attribute must never find its picture. */
const LIVE_MARKS = ["data-id", "data-node-id", "data-socket-key", "data-socket-side", "title"];
const SELECTED = ["solenoid-node--selected", "solenoid-group--selected", "solenoid-note--selected", "solenoid-conduit--selected"];

function still(live: Element): HTMLElement {
  const copy = live.cloneNode(true) as HTMLElement;
  // A clone keeps no drawing, no choice and no scroll.
  const canvases = live.querySelectorAll("canvas"), selects = live.querySelectorAll("select");
  copy.querySelectorAll("canvas").forEach((c, i) => {
    if (canvases[i].width && canvases[i].height) c.getContext("2d")?.drawImage(canvases[i], 0, 0);
  });
  copy.querySelectorAll("select").forEach((s, i) => { s.selectedIndex = selects[i].selectedIndex; });
  const all = live.querySelectorAll("*");
  const scrolled: [Element, number, number][] = [];
  copy.querySelectorAll("*").forEach((el, i) => {
    const from = all[i];
    if (from.scrollTop || from.scrollLeft) scrolled.push([el, from.scrollLeft, from.scrollTop]);
    for (const a of LIVE_MARKS) el.removeAttribute(a);
  });
  if (scrolled.length) requestAnimationFrame(() => { for (const [el, x, y] of scrolled) el.scrollTo(x, y); });
  for (const c of SELECTED) {
    copy.classList.remove(c);
    copy.querySelectorAll(`.${c}`).forEach((el) => el.classList.remove(c));
  }
  return copy;
}

/** The card's face at the canvas's own size, or null while it isn't drawn. An open group comes with its cards and cables. */
export function cardFace(editor: GraphEditor<Schemes>, view: View, id: string): HTMLElement | null {
  const live = view.nodeElement(id)?.firstElementChild;
  if (!live) return null;
  const node = editor.getNode(id);
  if (!(node instanceof GroupNode) || node.collapsed) return still(live);
  const at = view.position(id)!;
  const face = document.createElement("div");
  face.append(still(live));
  const layer = (z: number) => {
    const el = document.createElement("div");
    el.style.cssText = `position:absolute;left:${-at.x}px;top:${-at.y}px;width:0;height:0;z-index:${z}`;
    face.append(el);
    return el;
  };
  const members = new Set(node.members);
  const cables = layer(0);
  for (const c of editor.getConnections()) {
    if (!members.has(c.source) || !members.has(c.target) || groupCollapseStore.isConnHidden(c.id)) continue;
    const g = view.connectionElement(c.id);
    if (!g) continue;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.style.cssText = "position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible";
    svg.append(still(g));
    cables.append(svg);
  }
  const cards = layer(1);
  for (const m of node.members) {
    const b = measuredBox(view, m, editor), el = view.nodeElement(m)?.firstElementChild;
    if (!b || !el || groupCollapseStore.isNodeHidden(m)) continue;
    const holder = document.createElement("div");
    holder.style.cssText = `position:absolute;left:${b.x}px;top:${b.y}px`;
    holder.append(still(el));
    cards.append(holder);
  }
  return face;
}
