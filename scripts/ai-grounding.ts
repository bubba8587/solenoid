// Prints the AI grounding spec (src/graph/aiGrounding.ts, which also feeds the palette's system prompt).
//   npm run ai-grounding [-- --out <file>]
//   npm run -s ai-grounding -- --guide           the text form's grammar and the socket types, without the cards
//   npm run -s ai-grounding -- --list            every card, one line each: its class, name and first sentence
//   npm run -s ai-grounding -- --search loan     the cards the Add menu's search finds, best first
//   npm run -s ai-grounding -- --card join sort  only the cards whose class or name holds one of those words

import { writeFileSync } from "node:fs";
import { isEntry } from "./entry";
import { cardGuide, cardList, cardSpec, findCards, readCards } from "../src/graph/agent/cards";

export function main(args: string[]): void {
  /** The words after a flag, up to the next flag. */
  const after = (flag: string): string[] | null => {
    const i = args.indexOf(flag);
    if (i === -1) return null;
    const end = args.findIndex((a, j) => j > i && a.startsWith("--"));
    return args.slice(i + 1, end === -1 ? undefined : end);
  };
  const out = after("--out")?.[0], search = after("--search");
  if (search) console.log(findCards(search.join(" ")));
  else if (args.includes("--guide")) console.log(cardGuide());
  else if (args.includes("--list")) console.log(cardList());
  else if (args.includes("--card")) {
    // `--card A B` and `--card A --card B` both name two cards.
    const { found, text } = readCards(args.filter((a) => a !== "--card"));
    if (found) console.log(text);
    else { console.error(text); process.exitCode = 1; }
  } else if (out) {
    writeFileSync(out, cardSpec());
    console.error(`wrote ${out} (${cardSpec().length} chars)`);
  } else console.log(cardSpec());
}

if (isEntry("ai-grounding")) main(process.argv.slice(2));
