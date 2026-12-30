// [[B13]] aiInScope, [[save-format#The strict validator]]
import { validateGraph, validateText, type GraphIssue } from "../graphValidate";
import type { SavedGraph } from "../persistence";
import { validateSavedGraph } from "../persistenceCore";
// @ts-expect-error a plain .mjs file, untyped
import { expand } from "./expand.mjs";

/** A graph written as a save, as the short form the example graphs use, or as the text form, with what the strict
 *  validator says of it. Cards the text gives no place are laid out by their depth in the cables. */
export function readGraph(raw: string): { graph: SavedGraph | null; issues: GraphIssue[] } {
  if (raw.trimStart().startsWith("{")) {
    const parsed = JSON.parse(raw) as { v?: unknown; nodes?: unknown };
    const graph = (parsed.v === undefined && Array.isArray(parsed.nodes) ? expand(parsed) : parsed) as SavedGraph;
    const shape = validateSavedGraph(graph);
    if (!shape.ok) return { graph: null, issues: [{ line: null, node: null, message: `${shape.reason}.` }] };
    return { graph, issues: validateGraph(graph) };
  }
  const { issues, graph } = validateText(raw);
  if (!graph) return { graph, issues };
  const sep = raw.indexOf("\n---");
  let sidecar: { positions?: Record<string, unknown> } = {};
  try { if (sep >= 0) sidecar = JSON.parse(raw.slice(sep + 4).trim() || "{}") as typeof sidecar; } catch { /* reported as an issue */ }
  const placed = new Set(Object.keys(sidecar.positions ?? {}));
  return { issues, graph: expand({ ...graph, nodes: graph.nodes.map((n) => (placed.has(n.name ?? n.id) ? n : { ...n, x: undefined, y: undefined })) }) as SavedGraph };
}
