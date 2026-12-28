// What a chain's run cost, read from its transcript: the `Run:` line for the commit that merges it, and where the tokens
// went (playbook/README.md § Running it like a factory).
//
//   node scripts/chain-cost.mjs <transcript.jsonl>... [--items <n>]
import { readFileSync } from "node:fs";
import * as path from "node:path";

const args = process.argv.slice(2);
const at = args.indexOf("--items"), items = at < 0 ? 0 : Number(args.splice(at, 2)[1]);
const k = (n) => `${Math.round(n / 1000)}k`;
/** What a token costs beside a fresh one read: a re-read is a tenth, one written five times. */
const WEIGHT = { read: 1.25, reread: 0.1, wrote: 5 };
const AREAS = [["Queue", /docs\/(queue|backlog|needs-author|deferrals)|backlog\.md|needs-author/], ["Playbook", /playbook\/|\.claude\/|CLAUDE\.md/], ["Decisions", /tree\/decisions|dte\.py/], ["Specs", /tree\/specs/], ["Code", /\b(src|crates|scripts|tests)\//], ["Docs", /docs\//]];

for (const file of args) {
  const turns = new Map(), calls = new Map(), read = {};
  let first, last;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    const d = JSON.parse(line), content = d.message?.content;
    if (d.type === "assistant" || d.type === "user") { first ??= d.timestamp; last = d.timestamp; }
    if (d.type === "assistant") {
      turns.set(d.message.id, d.message.usage ?? {});
      for (const c of content ?? []) if (c.type === "tool_use") calls.set(c.id, (c.input?.file_path ?? c.input?.path ?? c.input?.command ?? "").replaceAll(/\.claude\/worktrees\/[\w-]+\/?/g, ""));
    } else if (d.type === "user" && Array.isArray(content)) for (const c of content) if (c.type === "tool_result") {
      const area = AREAS.find(([, re]) => re.test(calls.get(c.tool_use_id) ?? ""))?.[0] ?? "Other";
      read[area] = (read[area] ?? 0) + JSON.stringify(c.content ?? "").length / 4;
    }
  }
  const U = [...turns.values()], sum = (f) => U.reduce((n, u) => n + (u[f] ?? 0), 0);
  const fresh = sum("input_tokens") + sum("cache_creation_input_tokens"), reread = sum("cache_read_input_tokens"), wrote = sum("output_tokens");
  const start = (U[0]?.input_tokens ?? 0) + (U[0]?.cache_creation_input_tokens ?? 0) + (U[0]?.cache_read_input_tokens ?? 0);
  const cost = fresh * WEIGHT.read + reread * WEIGHT.reread + wrote * WEIGHT.wrote;
  console.log(`${path.basename(file)}\nRun: ${items ? `${items} items, ` : ""}${((new Date(last) - new Date(first)) / 60000).toFixed(1)} min, ${k(cost)} weighted tokens${items ? ` (${k(cost / items)} an item)` : ""}`);
  console.log(`  ${U.length} turns; ${k(start)} loaded before it did anything; read ${k(fresh)}, re-read ${k(reread)}, wrote ${k(wrote)}`);
  console.log(`  of the weighted cost: reading ${Math.round((100 * fresh * WEIGHT.read) / cost)}%, re-reading ${Math.round((100 * reread * WEIGHT.reread) / cost)}%, writing ${Math.round((100 * wrote * WEIGHT.wrote) / cost)}%`);
  console.log(`  read by area: ${Object.entries(read).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${k(n)}`).join(", ")}`);
}
