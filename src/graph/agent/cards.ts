// [[B13]] aiInScope, [[mcp-server#The tools]]
import { buildGroundingSpec } from "../aiGrounding";
import { flattenLeaves, searchLeaves } from "../catalogSearch";
import { buildCatalog } from "../catalogUtils";
import { functionIndex, functionsFor, functionsNamed, functionsOfCard } from "./functions";

const MAX_FOUND = 25;
let _spec: string | null = null;
export const cardSpec = (): string => (_spec ??= buildGroundingSpec());

// A card's entry runs from its `#### ` heading to the next heading of any level.
const entries = (): string[] => cardSpec().split(/\n(?=#### )/).slice(1).map((entry) => entry.split(/\n(?=###? )/)[0].trimEnd());
const classOf = (entry: string): string => /`(\w+)`/.exec(entry.split("\n")[0])?.[1] ?? "";

function line(entry: string): string {
  const [heading, ...body] = entry.split("\n");
  const about = body.find((l) => l !== "" && !l.startsWith("- ")) ?? "";
  return `${heading.slice(5)}${about ? `: ${about.split(/(?<=\.)\s/)[0]}` : ""}`;
}

/** The text form's grammar, the socket types, the structured settings and the functions' names, without the cards. */
export const cardGuide = (): string => `${cardSpec().split(/\n(?=## Node classes)/)[0].trimEnd()}\n\n${functionIndex()}`;

export const cardList = (): string => entries().map(line).join("\n");

/** The cards the Add menu's own search finds, best first, so a word finds here what it finds there, then the formula
 *  functions that do the same. */
export function findCards(words: string): string {
  const byClass = new Map(entries().map((e) => [classOf(e), e]));
  const shown = new Map<string, string>();
  const leaves = searchLeaves(flattenLeaves(buildCatalog(false)), words);
  for (const leaf of leaves) {
    const cls = (leaf.create() as object).constructor.name, entry = byClass.get(cls);
    if (!entry || shown.has(cls)) continue;
    const own = line(entry);
    shown.set(cls, own.includes(leaf.label) ? own : `${own} (found as ${leaf.label})`);
    if (shown.size === MAX_FOUND) break;
  }
  const inFormula = functionsFor(words, leaves);
  if (inFormula.length) return [...shown.values(), "", "In a formula:", ...inFormula].join("\n").trim();
  return shown.size ? [...shown.values()].join("\n") : `No card is found for "${words}". Try another word for it.`;
}

/** The full entries of the cards whose class or name holds one of `names`, and the functions so called; `found` false,
 *  with a hint, when there is neither. */
export function readCards(names: string[]): { found: boolean; text: string } {
  const all = entries();
  const hits = all.filter((e) => names.some((word) => e.split("\n")[0].toLowerCase().includes(word.toLowerCase())));
  const fns = functionsNamed(names);
  if (hits.length || fns.length) {
    const whole = hits.map((e) => {
      const own = functionsOfCard(classOf(e));
      return own.length ? `${e}\n- in a formula: ${own.join(", ")}` : e;
    });
    return { found: true, text: [...(fns.length ? [`In a formula:\n${fns.join("\n")}`] : []), ...whole].join("\n\n") };
  }
  // The cards whose heading holds every word of a guess: "GroupByNode" finds GroupByFrameNode.
  const words = (w: string) => w.split(/(?=[A-Z])|[\s_-]+/).map((x) => x.toLowerCase()).filter((x) => x !== "" && x !== "node");
  const near = all.filter((e) => names.some((w) => words(w).length > 0 && words(w).every((x) => e.split("\n")[0].toLowerCase().includes(x)))).map(classOf);
  const hint = near.length > 0 ? ` Did you mean ${near.slice(0, 6).join(", ")}?` : "";
  return { found: false, text: `No card's class or name holds ${names.map((w) => `"${w}"`).join(" or ")}.${hint} --list shows them all.` };
}
