// [[B13]] aiInScope, [[mcp-server#What the model is told, and when]]
// What an Excel habit gets wrong here, said with the answer of the graph that holds it: a model reads it when it matters,
// and nothing always in its sight has to carry it.
import type { SavedGraph } from "../persistence";

/** One call's inside, parentheses nested two deep. */
const IN = String.raw`(?:[^()]|\((?:[^()]|\([^()]*\))*\))+?`;
/** Nothing in a cell and zero-length text a formula made are two things here ([[C24]] arraySemantics). */
const EMPTY = "this finds zero-length text a formula made, not an empty cell, which is blank and leaves the test blank. ISBLANK(x) finds an empty cell, and OR(ISBLANK(x), LEN(x)=0) either";
const TIPS: readonly [RegExp, string][] = [
  [new RegExp(String.raw`\bLEN\s*\(${IN}\)\s*(?:=|<>|>|<|>=|<=)\s*[01]\b`, "i"), EMPTY],
  [/(?:=|<>)\s*""/, EMPTY],
  [new RegExp(String.raw`\bIF\s*\(\s*IS(?:ERROR|ERR)\s*\(`, "i"), "IFERROR(x, instead) does this in one"],
  [new RegExp(String.raw`\bIF\s*\((?:(?!\bIF\s*\().)*\bIF\s*\((?:(?!\bIF\s*\().)*\bIF\s*\(`, "is"), "IFS(test, value, …) or SWITCH(x, case, value, …) says this without nesting"],
];

/** The tips for the formulas of `g`, those of `names` alone when given. */
export function formulaTips(g: SavedGraph, names?: ReadonlySet<string>): string {
  const found = new Map<string, string[]>();
  for (const n of g.nodes) {
    const expr = n.init?.expr;
    if (typeof expr !== "string" || (names && !names.has(n.id))) continue;
    // Text in quotes is no formula, but an empty one is what a tip looks for.
    const code = expr.replace(/"[^"]+"/g, "\"_\"");
    for (const [habit, tip] of TIPS) if (habit.test(code) && !(tip === EMPTY && /\bISBLANK\s*\(/i.test(code))) found.set(tip, [...(found.get(tip) ?? []), n.id]);
  }
  return [...found].map(([tip, cards]) => `Formula in ${cards.slice(0, 5).join(", ")}${cards.length > 5 ? ` and ${cards.length - 5} more` : ""}: ${tip}.`).join("\n");
}
