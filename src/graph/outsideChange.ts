// [[B13]] aiInScope, [[workspace-tree#A file changed outside the app]]
import { flashNode, flyToNodes } from "./flyToNode";
import { displayNameOf } from "./nodeNamer";
import { nodeNameStore } from "./nodeNameStore";
import { dismissNotice, pushNotice } from "./noticeStore";
import type { SavedGraph } from "./persistence";
import { changedCards } from "./graphMerge";
import { getEditor } from "./process";

let _notice: number | undefined;

/** Lights up what a change to the open document's file did, and names it with a way there. `kept` when part of it was
 *  left out for what the person did to the same card. */
export function showOutsideChange(doc: string, was: SavedGraph, now: SavedGraph, { kept = false, by }: { kept?: boolean; by?: string } = {}): void {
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
  const who = by ?? "An edit outside Solenoid";
  // The last word on the document replaces the one before, so a run of edits is one notice.
  if (_notice !== undefined) dismissNotice(_notice);
  _notice = pushNotice(
    kept && !what ? `${who}'s change was left out: you had changed the same card.`
      : `${what ? `${who} ${what}.` : `“${doc}” was changed.`} ${kept ? "What you had changed yourself stays." : "Undo takes it back."}`,
    "info", 10_000,
    cards.length ? { label: "Show", onClick: () => flyToNodes(cards.map((n) => n.id)) } : undefined,
  );
}
