// [[B13]] aiInScope, [[workspace-tree#A file changed outside the app]]
import { cableKey, sameCard } from "./graphMerge";
import { flashNode, flyToNodes } from "./flyToNode";
import { displayNameOf } from "./nodeNamer";
import { nodeNameStore } from "./nodeNameStore";
import { dismissNotice, pushNotice } from "./noticeStore";
import type { SavedGraph } from "./persistence";
import { getEditor } from "./process";

/** The cards of `now` that are new, set differently or wired differently than in `was`, by saved id. */
export function changedCards(was: SavedGraph, now: SavedGraph): string[] {
  const before = new Map(was.nodes.map((n) => [n.id, n]));
  const cables = (g: SavedGraph) => {
    const into = new Map<string, string[]>();
    for (const c of g.connections) into.set(c.target, [...(into.get(c.target) ?? []), cableKey(c)]);
    return into;
  };
  const old = cables(was), current = cables(now);
  const wired = (m: Map<string, string[]>, id: string) => [...(m.get(id) ?? [])].sort().join("\n");
  return now.nodes.filter((n) => {
    const b = before.get(n.id);
    return !b || !sameCard(b, n) || wired(old, n.id) !== wired(current, n.id);
  }).map((n) => n.id);
}

let _notice: number | undefined;

/** Lights up what a change to the open document's file did, and names it with a way there. `kept` when part of it was
 *  left out for what the person did to the same card. */
export function showOutsideChange(doc: string, was: SavedGraph, now: SavedGraph, kept = false): void {
  const editor = getEditor();
  if (!editor) return;
  const cards = changedCards(was, now).flatMap((id) => {
    const node = editor.getNode(nodeNameStore.byName(id) ?? "");
    return node ? [node] : [];
  });
  const has = new Set(now.nodes.map((n) => n.id));
  const removed = was.nodes.filter((n) => !has.has(n.id)).length;
  // Two frames: a card built for the change isn't drawn until the next.
  requestAnimationFrame(() => requestAnimationFrame(() => { for (const n of cards) flashNode(n.id, true); }));
  const named = cards.slice(0, 3).map((n) => `“${displayNameOf(n)}”`).join(", ") + (cards.length > 3 ? ` and ${cards.length - 3} more` : "");
  const what = [cards.length && `changed ${named}`, removed && `removed ${removed} ${removed === 1 ? "card" : "cards"}`].filter(Boolean).join(" and ");
  // The last word on the document replaces the one before, so a run of edits is one notice.
  if (_notice !== undefined) dismissNotice(_notice);
  _notice = pushNotice(
    kept && !what ? "An edit outside Solenoid was left out: you had changed the same card."
      : `${what ? `An edit outside Solenoid ${what}.` : `“${doc}” was changed outside Solenoid.`} ${kept ? "What you had changed yourself stays." : "Undo takes it back."}`,
    "info", 10_000,
    cards.length ? { label: "Show", onClick: () => flyToNodes(cards.map((n) => n.id)) } : undefined,
  );
}
