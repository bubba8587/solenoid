// Which open Queue items name code that has changed since the item was written: the ones worth a Clear run
// (playbook/chains/clear.md). It proves nothing by itself, and reads only git.
//
//   node scripts/queue-moved.mjs [queue file]... [--rev <commit>] [--all]
//
// An item's date is when its title first entered the file, or its section's "Checked against the code" line if that is
// later. The code it names is its backticked file names, and the files that define its backticked identifiers.
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args.splice(i, n === "--all" ? 1 : 2).at(-1); };
const rev = flag("--rev") ?? "HEAD", all = flag("--all");
const git = (...a) => { try { return execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };

const QUEUE = args.length ? args : git("ls-tree", "-r", "--name-only", rev, "--", "docs/queue", "docs/backlog.md").split("\n").filter(Boolean);

const CODE = /^(src|crates|src-tauri|obsidian-plugin|packages|scripts|tools|\.github)\/(?!graph\/engineWasm)|^[\w.-]+\.(ts|toml|json|html)$/;
const files = git("ls-tree", "-r", "--name-only", rev).split("\n").filter((f) => CODE.test(f) && !/\.(lock|png|svg|webp|json)$/.test(f));

// Every version of the file, oldest first, gives each title the day it was first seen.
const history = git("log", "--reverse", "--format=\u0001%cI", "-p", "-U0", rev, "--", "docs/queue", "docs/backlog.md").split("\u0001").slice(1);
const seen = new Map();
const titleOf = (line) => line.match(/^- \[ \] (.{12,60})/)?.[1];
for (const h of history) {
  const when = h.slice(0, h.indexOf("\n"));
  for (const l of h.split("\n")) if (l.startsWith("+")) { const t = titleOf(l.slice(1)); if (t && !seen.has(t)) seen.set(t, when); }
}

const items = [];
for (const file of QUEUE) {
let section = "", checked = "";
for (const block of git("show", `${rev}:${file}`).split(/\n(?=#+ |- \[ \] |Checked against the code )/)) {
  const head = block.match(/^#+ (.*)/);
  if (head) { section = head[1]; if (block.startsWith("## ")) checked = ""; }
  const c = block.match(/^Checked against the code (\d{4}-\d\d-\d\d)/m);
  if (c) checked = `${c[1]}T23:59:59Z`;
  const title = titleOf(block);
  if (title) items.push({ file, section, title, block, since: [seen.get(title) ?? "", checked].sort().at(-1) });
}
}

const defines = new Map();
const definers = (name) => {
  if (!defines.has(name)) defines.set(name, git("grep", "-lE", `(fn|function|const|let|class|struct|enum|static|interface|type) +${name}\\b`, rev, "--", "src", "crates", "src-tauri", "scripts", "obsidian-plugin", "packages").split("\n").map((l) => l.slice(l.indexOf(":") + 1)).filter((f) => f && !/\.test\.|engineWasm/.test(f)));
  return defines.get(name);
};
let moved = 0, silent = 0;
for (const it of items) {
  const names = [...it.block.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const touched = new Set();
  for (const n of names) {
    const path = n.match(/^[\w./-]+\.(rs|tsx?|mjs|css|yml|toml|html)$/)?.[0];
    if (path) files.filter((f) => f === path || f.endsWith(`/${path}`)).forEach((f) => touched.add(f));
    else if (/^\.?[A-Za-z_][\w-]{5,}(\(\))?$/.test(n)) { const id = n.replace(/[().]/g, ""); if (/[A-Z_]/.test(id)) { const d = definers(id); if (d.length <= 3) d.forEach((f) => touched.add(f)); } }
  }
  if (!touched.size) { silent++; if (all) console.log(`?     ${it.title}`); continue; }
  const commits = git("log", "--no-merges", "--format=%h %cs %s", `--since=${it.since}`, rev, "--", ...touched).split("\n").filter(Boolean);
  if (!commits.length) { if (all) console.log(`still ${it.title}`); continue; }
  moved++;
  console.log(`${String(commits.length).padStart(3)}   ${it.title}\n        ${it.file} · since ${it.since.slice(0, 10)} · ${[...touched].slice(0, 3).join(", ")}\n        ${commits.slice(0, 2).join("\n        ")}`);
}
console.log(`${items.length} items: ${moved} name code that moved, ${items.length - moved - silent} name code that hasn't, ${silent} name none.`);
