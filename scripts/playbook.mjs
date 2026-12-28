// Reads the playbook (playbook/README.md, playbook/chains/) for the test and for the hooks that hold a chain's agent to
// its areas.
//
//   node scripts/playbook.mjs area <file>...    which of Toroid's areas a file is in
//   node scripts/playbook.mjs changes <chain>   the areas a chain may change
//   node scripts/playbook.mjs overlap <a> <b>   the areas where two chains can get in each other's way
//   node scripts/playbook.mjs guard             a Claude Code hook: reads the event on stdin, exits 2 to refuse it
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(ROOT, p), "utf8");

export const toroid = JSON.parse(read("playbook/framework.json"));
export const areaNames = toroid.areas.map((a) => a.name);
export const processes = toroid.processes.domains.flatMap((d) => d.processes);
/** Each process and child form, by name, with the process it is a form of. */
export const parentOf = new Map([...processes.map((p) => [p.name, p.name]), ...toroid.childForms.forms.map((f) => [f.name, f.parent])]);
/** The processes that touch artifacts: Learn changes nothing, and what a Decide settles is recorded by the step after it. */
const CHANGING = new Set(toroid.processes.domains.filter((d) => d.name === "Balance" || d.name === "Refine").flatMap((d) => d.processes.map((p) => p.name)));
const LEARNING = new Set(toroid.processes.domains.filter((d) => d.name === "Learn").flatMap((d) => d.processes.map((p) => p.name)));

export function section(title) {
  const body = read("playbook/README.md").split(/^## /m).find((s) => s.startsWith(`${title}\n`));
  if (!body) throw new Error(`playbook/README.md has no section "${title}"`);
  return body;
}
export const rows = (text) =>
  text.split("\n").filter((l) => l.startsWith("|")).slice(2).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
export const ticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

/** An exact path beats a pattern with a `*`, which beats a folder. */
const tier = (p) => (p.includes("*") ? 1 : p.endsWith("/") ? 0 : 2);
export function matcher(p) {
  if (tier(p) === 2) return (f) => f === p;
  if (tier(p) === 0) return (f) => f.startsWith(p);
  const source = p.split(/(\*\*\/|\*\*|\*)/).map((part) =>
    part === "**/" ? "(?:.*/)?" : part === "**" ? ".*" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
  ).join("");
  const re = new RegExp(`^${source}$`);
  return (f) => re.test(f);
}
export const areaRows = rows(section("Areas"));
export const patterns = areaRows.flatMap(([, area, files]) => ticked(files).map((p) => ({ area, p, test: matcher(p) })));
/** The areas a file is in: one, unless the map has a hole or two rows claim it equally. */
export function areasOf(file) {
  const hits = patterns.filter((x) => x.test(file)).sort((a, b) => tier(b.p) - tier(a.p) || b.p.length - a.p.length);
  return [...new Set(hits.filter((h) => tier(h.p) === tier(hits[0].p) && h.p.length === hits[0].p.length).map((h) => h.area))];
}

export const chainNames = readdirSync(path.join(ROOT, "playbook/chains")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3));
export function chain(name) {
  const text = read(`playbook/chains/${name}.md`);
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fm) throw new Error(`playbook/chains/${name}.md has no front matter`);
  const facts = Object.fromEntries(fm[1].split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  const steps = rows(text.slice(fm[0].length)).map(([names, areas, config]) => ({ processes: names.split(", "), areas: areas.split(", "), config }));
  const changes = [...new Set(steps.filter((s) => s.processes.some((p) => CHANGING.has(parentOf.get(p)))).flatMap((s) => s.areas))];
  const learns = [...new Set(steps.filter((s) => s.processes.some((p) => LEARNING.has(parentOf.get(p)))).flatMap((s) => s.areas))];
  return { name, facts, steps, changes, learns };
}
/** The areas one of two chains changes and the other learns from or changes. */
export function overlap(a, b) {
  const touches = (c) => new Set([...c.changes, ...c.learns]);
  return [...new Set([...a.changes.filter((x) => touches(b).has(x)), ...b.changes.filter((x) => touches(a).has(x))])];
}

/** What the hook refuses: a chain's agent changing a file outside the areas its own steps change. */
function guard() {
  const event = JSON.parse(readFileSync(0, "utf8"));
  if (!event.agent_type || !existsSync(path.join(ROOT, `playbook/chains/${event.agent_type}.md`))) return;
  const git = (...args) => execFileSync("git", args, { cwd: event.cwd, encoding: "utf8" }).trimEnd();
  const top = git("rev-parse", "--show-toplevel");
  let files;
  if (event.hook_event_name === "SubagentStop") {
    // Only a linked worktree holds this agent's work alone. Its first reflog entry is the commit it began from.
    if (git("rev-parse", "--absolute-git-dir") === git("rev-parse", "--path-format=absolute", "--git-common-dir")) return;
    const began = git("reflog", "show", "--format=%H", "HEAD").split("\n").pop();
    files = [...git("diff", "--name-only", began).split("\n"), ...git("ls-files", "--others", "--exclude-standard").split("\n")].filter(Boolean);
  } else {
    const file = event.tool_input?.file_path ?? event.tool_input?.notebook_path;
    const rel = file ? path.relative(top, path.resolve(event.cwd, file)).split(path.sep).join("/") : "";
    if (!rel) return;
    if (rel.startsWith("../")) {
      // The main checkout is not this agent's to write; a scratch file outside any checkout is.
      const main = path.dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir"));
      if (path.relative(main, path.resolve(event.cwd, file)).startsWith("..")) return;
      fail(`${file} is in the main checkout. Work in your own worktree, ${top}.`);
    }
    files = [rel];
  }
  const { changes } = chain(event.agent_type);
  const outside = files.filter((f) => !areasOf(f).some((a) => changes.includes(a)));
  if (outside.length)
    fail(`The ${event.agent_type} chain changes ${changes.join(", ")} only. Outside them: ${outside.map((f) => `${f} (${areasOf(f).join(", ") || "no area"})`).join("; ")}. Put it back and add what you found to the Queue.`);
}
const fail = (why) => { process.stderr.write(`${why}\n`); process.exit(2); };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "area") for (const f of args) console.log(`${f}: ${areasOf(f).join(" or ") || "no area"}`);
  else if (cmd === "changes") console.log(chain(args[0]).changes.join(", "));
  else if (cmd === "overlap") console.log(overlap(chain(args[0]), chain(args[1])).join(", ") || "nowhere");
  else if (cmd === "guard") guard();
  else { console.error("area <file>... | changes <chain> | overlap <a> <b> | guard"); process.exit(1); }
}
