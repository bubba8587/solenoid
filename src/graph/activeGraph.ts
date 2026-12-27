// [[save-format#A save loses nothing quietly]]
import type { View } from "./view";
import type { GraphEditor } from "./graphEditor";
import type { Schemes } from "./schemes";
import { getEditor, getView, beginGraphRebuild, endGraphRebuild, bulkSettle } from "./process";
// Chrome acts on this graph; getEditor()/getView() stay main-only, or autosave would save a substituted surface.

/** How a bulk edit (paste, delete, wrap or unpack a composite) gates and settles on one surface ([[B3]] sameNodeEverywhere). */
export interface EditScope {
  /** Raise the surface's rebuild gate, which holds its per-event settles. */
  begin: () => void;
  end: () => void;
  /** The one settle after the gate; `renderOnly` names the only cards that need a re-render (the caller cleared what
   *  they reach), and `topology` says the cables changed, so the loops are found again. */
  settle: (renderOnly?: Set<string>, opts?: { topology?: boolean }) => Promise<void>;
}

export const MAIN_EDIT_SCOPE: EditScope = {
  begin: beginGraphRebuild,
  end: endGraphRebuild,
  settle: (renderOnly, opts) => bulkSettle(renderOnly, opts),
};

interface ActiveGraph {
  editor: GraphEditor<Schemes>;
  view: View;
  /** Absent means the main canvas's gate and settle. */
  scope?: EditScope;
}

let _override: ActiveGraph | null = null;
const listeners = new Set<() => void>();

const owned = new Set<ActiveGraph>();

export function registerOwnedGraph(ctx: ActiveGraph): () => void {
  owned.add(ctx);
  return () => { owned.delete(ctx); };
}

export function setActiveGraph(ctx: ActiveGraph | null): void {
  if (_override === ctx) return;
  _override = ctx;
  for (const l of listeners) l();
}

export function subscribeActiveGraph(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The scope a bulk edit of `editor` runs under: the open drill-in's own, or the main canvas's. */
export function editScopeFor(editor: GraphEditor<Schemes>): EditScope {
  return (_override?.editor === editor ? _override.scope : undefined) ?? MAIN_EDIT_SCOPE;
}

export function getActiveEditor(): GraphEditor<Schemes> | null {
  return _override?.editor ?? getEditor();
}

/** Render-time resolvers key on this: `getEditor()` finds nothing for a node in a drill-in or a locked scene canvas. */
export function getOwningEditor(nodeId: string): GraphEditor<Schemes> | null {
  if (_override && _override.editor.getNode(nodeId)) return _override.editor;
  const main = getEditor();
  if (main?.getNode(nodeId)) return main;
  for (const g of owned) if (g.editor.getNode(nodeId)) return g.editor;
  for (const top of allTopEditors()) { const inner = closedSubgraphOf(top, nodeId); if (inner) return inner; }
  return main;
}

type Subgraphed = { internalEditor?: GraphEditor<Schemes> };

/** A node inside a composite that isn't open: its editor is only reachable through the composite, at any depth. */
function closedSubgraphOf(editor: GraphEditor<Schemes>, nodeId: string, depth = 0): GraphEditor<Schemes> | null {
  if (depth > 16) return null;
  for (const n of editor.getNodes()) {
    const inner = (n as Subgraphed).internalEditor;
    if (!inner) continue;
    if (inner.getNode(nodeId)) return inner;
    const deeper = closedSubgraphOf(inner, nodeId, depth + 1);
    if (deeper) return deeper;
  }
  return null;
}

/** Every live graph's top editor: the main one, a drill-in, each owned canvas. */
export function allTopEditors(): GraphEditor<Schemes>[] {
  const out = new Set<GraphEditor<Schemes>>();
  const main = getEditor();
  if (main) out.add(main);
  if (_override) out.add(_override.editor);
  for (const g of owned) out.add(g.editor);
  return [...out];
}

/** Every live graph's cards, those inside composites that aren't open among them. */
export function* everyNode(): Generator<ReturnType<GraphEditor<Schemes>["getNodes"]>[number]> {
  const seen = new Set<string>();
  const walk = function* (editor: GraphEditor<Schemes>, depth: number): ReturnType<typeof everyNode> {
    for (const n of editor.getNodes()) {
      if (!seen.has(n.id)) { seen.add(n.id); yield n; }
      const inner = (n as Subgraphed).internalEditor;
      if (inner && depth < 16) yield* walk(inner, depth + 1);
    }
  };
  for (const top of allTopEditors()) yield* walk(top, 0);
}

export function getActiveView(): View | null {
  return _override?.view ?? getView();
}

/** Null for a node no surface shows (one in a closed composite): the main view would pan to, move or measure an id it doesn't hold. */
export function getOwningView(nodeId: string): View | null {
  if (_override && _override.editor.getNode(nodeId)) return _override.view;
  const main = getEditor();
  if (main?.getNode(nodeId)) return getView();
  for (const g of owned) if (g.editor.getNode(nodeId)) return g.view;
  return null;
}
