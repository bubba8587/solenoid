// [[A1]] visualGraphCalculator, [[pinned-cards#The layout]]
import type { GraphEditor } from "./graphEditor";
import type { Schemes } from "./schemes";
import { GroupNode } from "./nodeClasses";

/** The pairs of pinned cards where the first feeds the second with no other pinned card on the way. */
export function pinLinks(editor: GraphEditor<Schemes>, pinned: readonly string[]): [string, string][] {
  const next = new Map<string, string[]>();
  for (const c of editor.getConnections()) {
    const list = next.get(c.source);
    if (list) list.push(c.target); else next.set(c.source, [c.target]);
  }
  const cardsOf = new Map(pinned.map((id) => {
    const n = editor.getNode(id);
    return [id, new Set(n instanceof GroupNode ? [id, ...n.members] : [id])];
  }));
  // A card pinned by itself stands for itself, and its group's pin for the rest.
  const pinOf = new Map<string, string>();
  for (const [id, cards] of cardsOf) for (const c of cards) if (c !== id && !cardsOf.has(c)) pinOf.set(c, id);
  for (const id of pinned) pinOf.set(id, id);
  const out: [string, string][] = [];
  for (const [id, cards] of cardsOf) {
    const seen = new Set(cards), queue = [...cards], found = new Set<string>();
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const to of next.get(at) ?? []) {
      if (seen.has(to)) continue;
      seen.add(to);
      const pin = pinOf.get(to);
      if (pin && pin !== id) found.add(pin); else queue.push(to);
    }
    for (const to of found) if (!cardsOf.get(to)!.has(id)) out.push([id, to]);
  }
  return out;
}
