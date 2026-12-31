// [[B13]] aiInScope, [[B16]] oneFormulaSurface, [[mcp-server#The tools]]
// The formula functions as an AI app finds them: each with its signature and what the card that does the same says of it.
import { flattenLeaves } from "../catalogSearch";
import type { NodeCatalogEntry } from "../AddNodeMenu";
import { formulaFunctionNames } from "../excelFunctions";
import { formulaHomes } from "../formulaCards";
import { signatureFor } from "../formulaSignatures";
import { buildCatalog } from "../catalogUtils";
import { initPackFormulas } from "../formulaExtensions";

/** How many of the cards found lend their functions: past the first few a card is a loose match. */
const NEAR_CARDS = 6;
/** A family of functions longer than this is named in part; its card's entry has them all. */
const MAX_FAMILY = 14;

interface Fn { name: string; call: string; /** Its card's class. */ card?: string; group: string; about: string }
const classOf = (leaf: NodeCatalogEntry): string => (leaf.create() as object).constructor.name;
let _all: Fn[] | null = null;

function all(): Fn[] {
  if (_all) return _all;
  // Every pack's functions and cards work in a run, switched on in Settings or not.
  initPackFormulas();
  const homes = formulaHomes(), leaves = new Map(flattenLeaves(buildCatalog(false)).map((l) => [l.leaf.type, l]));
  return (_all = formulaFunctionNames().map((name) => {
    const home = homes.get(name), at = home && leaves.get(home.type);
    const [args, note] = (signatureFor(name) ?? "").split(" \u2014 ");
    return {
      name, call: `${name}(${args})`, card: at && classOf(at.leaf),
      group: at?.categoryPath[0] ?? "Formula only",
      about: [at?.leaf.description?.split(/(?<=\.)\s/)[0], note && `${note[0].toUpperCase()}${note.slice(1)}.`].filter(Boolean).join(" "),
    };
  }));
}

/** Functions that say the same of themselves share a line. */
function lines(fns: Fn[], first: ReadonlySet<Fn> = new Set()): string[] {
  const by = new Map<string, Fn[]>();
  for (const f of fns) by.set(f.about || f.name, [...(by.get(f.about || f.name) ?? []), f]);
  return [...by.values()].map((group) => {
    const shown = [...group.filter((f) => first.has(f)), ...group.filter((f) => !first.has(f))];
    const more = shown.length - MAX_FAMILY;
    return `${shown.slice(0, MAX_FAMILY).map((f) => f.call).join(", ")}${more > 0 ? ` and ${more} more` : ""}${group[0].about ? `: ${group[0].about}` : ""}`;
  });
}

/** The functions `words` name, then those of the cards found, nearest first. */
export function functionsFor(words: string, cards: NodeCatalogEntry[]): string[] {
  const asked = words.toUpperCase().split(/[^A-Z0-9.]+/).filter((w) => w.length > 1), run = asked.join("");
  const named = all().filter((f) => asked.includes(f.name) || f.name === run || asked.some((w) => w.length > 4 && f.name.includes(w)));
  const near = [...new Set(cards.slice(0, NEAR_CARDS).map(classOf))].flatMap((c) => all().filter((f) => f.card === c));
  return lines([...new Set([...named, ...near])], new Set(named));
}

export const functionsNamed = (names: string[]): string[] => lines(all().filter((f) => names.some((n) => n.trim().toUpperCase().replace(/\(.*$/, "") === f.name)));

export const functionsOfCard = (card: string): string[] => all().filter((f) => f.card === card).map((f) => f.call);

/** Every function by name, under the Add menu's own headings. */
export function functionIndex(): string {
  const groups = new Map<string, string[]>();
  for (const f of all()) groups.set(f.group, [...(groups.get(f.group) ?? []), f.name]);
  return `## Formula functions\n\nEvery function a formula can call. find_cards searches them by what they do and gives their\narguments, as read_cards does for a name.\n\n${[...groups].map(([g, names]) => `- ${g}: ${names.join(", ")}`).join("\n")}`;
}
