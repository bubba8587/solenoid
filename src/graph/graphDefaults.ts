// [[mcp-server#Reading a saved graph]], [[canvas-interactions#Undo history]], [[A1]] visualGraphCalculator
import type { GraphNode } from "./graphModel";
import type { SavedGraph, SavedNode } from "./persistence";
import { ctorRegistry } from "./nodeCtorRegistry";
import { CompositeNode } from "./nodeClasses";
import { restoreLiterals } from "./literalFields";
import { readTextForm, writeTextForm } from "./textForm";
import { savedNodeBody } from "./savedNodeBody";
import { chosenInit, MADE_ANEW, sameCard, USER_SIZED } from "./flow/flowHistoryDigest";

/** The card a save describes, or null where this build lacks its type. */
export function buildCard(sn: SavedNode): GraphNode | null {
  const Ctor = ctorRegistry().get(sn.type);
  if (!Ctor) return null;
  const node = new Ctor({ ...sn.init });
  restoreLiterals(node, sn);
  return node;
}

/** `sn` with every setting its card holds spelled out, as a save spells it; a card this build lacks stays as it is. */
export function fullCard(sn: SavedNode): SavedNode {
  const node = buildCard(sn);
  if (!node || node instanceof CompositeNode) return sn;
  const { init, literals, stringLiterals } = savedNodeBody(node);
  for (const k of MADE_ANEW[sn.type] ?? []) if (!(k in (sn.init ?? {}))) delete init[k];
  return { ...sn, init, ...(literals ? { literals } : {}), ...(stringLiterals ? { stringLiterals } : {}) };
}

/** A graph written by hand or by an agent leaves the defaults out, and a delta compares what is saved. A card `current`
 *  already holds as written stays so. It passes through the text form, as every save does, so its fields come in one
 *  order. */
export function withDefaults(g: SavedGraph, current: SavedGraph): SavedGraph {
  const held = new Set(current.nodes.map((n) => JSON.stringify(n))), byId = new Map(current.nodes.map((n) => [n.id, n]));
  /** What the card on the canvas made up for itself stands where the file gives none. */
  const settled = (sn: SavedNode): SavedNode => {
    const now = byId.get(sn.id);
    const own = now?.type === sn.type ? (MADE_ANEW[sn.type] ?? []).filter((k) => now.init && k in now.init && !(k in (sn.init ?? {}))) : [];
    return own.length ? { ...sn, init: { ...sn.init, ...Object.fromEntries(own.map((k) => [k, now!.init![k]])) } } : sn;
  };
  return readTextForm(writeTextForm({ ...g, nodes: g.nodes.map((sn) => (held.has(JSON.stringify(sn)) ? sn : fullCard(settled(sn)))) }));
}

/** What a card does, said even at its default: a reader who can't see it guesses. */
const ALWAYS_SAID: ReadonlySet<string> = new Set(["op", "condConfig"]);

/** `sn` with the settings that only repeat the card's defaults left out, or as it is where the rest wouldn't build the
 *  same card again. */
export function shortCard(sn: SavedNode): SavedNode {
  if (!ctorRegistry().has(sn.type)) return sn;
  const init = chosenInit(sn), whole = chosenInit(fullCard(sn));
  for (const k of ALWAYS_SAID) if (!(k in init) && whole[k] !== undefined && JSON.stringify(whole[k]) !== "{}") init[k] = whole[k];
  const op = init.op !== undefined ? { op: init.op } : {};
  const plain = chosenInit(fullCard({ ...sn, init: op, literals: undefined, stringLiterals: undefined }));
  const said = Object.fromEntries(Object.entries(init).filter(([k, v]) => ALWAYS_SAID.has(k) || JSON.stringify(v) !== JSON.stringify(plain[k])));
  const map = (m: object | undefined) => (m && Object.keys(m).length ? m : undefined);
  const short = { ...sn, init: said, literals: map(sn.literals), stringLiterals: map(sn.stringLiterals) } as SavedNode;
  if (!short.literals) delete short.literals;
  if (!short.stringLiterals) delete short.stringLiterals;
  if (USER_SIZED.has(sn.type)) for (const k of ["width", "height"]) if (sn.init && k in sn.init) (short.init as Record<string, unknown>)[k] = sn.init[k];
  return sameCard(fullCard(short), fullCard(sn)) ? short : sn;
}
