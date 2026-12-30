// The strict validating reader (src/graph/graphValidate.ts) as a CLI, for a text-form or JSON graph.
// Prints every issue with its line anchor and exits 1 if any; silence and exit 0 mean the loader would
// apply the file with no silent repairs and the editor would accept every cable.
//   npm run validate-graph <graph.txt|graph.json> [--json | --text | --short]
// `--text` prints a clean graph in the text form, `--short` without its layout and the settings that repeat defaults, long tables cut;
// `--only <name>…` after it gives those cards whole. `--json` prints a clean graph as the JSON save in place of "OK", so a text-form file can go where a save goes
// (shot-graph asks for it); a card the sidecar gives no position is laid out by its depth in the cables.

import { readFileSync } from "node:fs";
import { isEntry } from "./entry";
import { formatIssues, hardIssues } from "../src/graph/graphValidate";
import { readGraph } from "../src/graph/agent/readGraph";
import { writeTextForm } from "../src/graph/textForm";
import { readableText } from "../src/graph/agent/editGraph";

/** Exits 1 on a hard issue, 2 on a missing file argument. */
export function main(args: string[]): void {
  const path = args[0];
  if (!path) {
    console.error("usage: npm run validate-graph <graph.txt|graph.json>");
    process.exit(2);
  }

  const raw = readFileSync(path, "utf8");
  const { graph: saved, issues } = readGraph(raw);
  if (issues.length > 0) console.error(formatIssues(issues));
  const hard = hardIssues(issues);
  if (hard.length > 0 || !saved) {
    console.error(`\n${path}: ${hard.length} issue${hard.length === 1 ? "" : "s"}.`);
    process.exit(1);
  }
  if (args.includes("--json")) console.log(JSON.stringify(saved, null, 1));
  else if (args.includes("--short")) console.log(readableText(saved, args.includes("--only") ? args.slice(args.indexOf("--only") + 1) : undefined));
  else if (args.includes("--text")) console.log(writeTextForm(saved));
  else console.log(`${path}: OK${issues.length > 0 ? ` (${issues.length} warning${issues.length === 1 ? "" : "s"})` : ""}`);
}

if (isEntry("validate-graph")) main(process.argv.slice(2));
