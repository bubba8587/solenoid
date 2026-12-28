// What GitHub's checks say about `develop`: what is red, since when, and which commits could have done it. The first step
// of the Tests chain (playbook/chains/tests.md); when it says all green there is nothing for an agent to do.
//
//   node scripts/test-health.mjs [--at <commit>]              the newest finished run of each check, up to a commit
//   node scripts/test-health.mjs --bisect <test file> <good> [bad]  the commit that broke one TypeScript test, found by running it
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";

const args = process.argv.slice(2);
const run = (cmd, a, opts = {}) => execFileSync(cmd, a, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"], ...opts }).trimEnd();
const git = (...a) => run("git", a);
const short = (sha) => sha.slice(0, 8);

if (args[0] === "--bisect") {
  const [, test, good, bad = "HEAD"] = args;
  if (!test || !good) { console.error("--bisect <test file> <good commit> [bad commit]"); process.exit(1); }
  const commits = git("rev-list", "--reverse", "--topo-order", `${good}..${bad}`).split("\n").filter(Boolean);
  const dir = path.resolve(`.claude/worktrees/bisect-${process.pid}`), vitest = path.resolve("node_modules/vitest/vitest.mjs");
  git("worktree", "add", "-q", "--detach", dir, good);
  const passes = (sha) => {
    run("git", ["checkout", "-q", "--detach", sha], { cwd: dir });
    if (!existsSync(path.join(dir, test))) return true;
    const ok = spawnSync(process.execPath, [vitest, "run", test], { cwd: dir, encoding: "utf8" }).status === 0;
    console.log(`${ok ? "passes" : "FAILS "} ${git("log", "-1", "--format=%h %s", sha)}`);
    return ok;
  };
  try {
    if (!passes(good)) console.log(`It fails at ${good} too, run alone: the break is older, or the test leans on another one having run first.`);
    else if (passes(commits.at(-1))) console.log(`It passes at ${bad} too, run alone. A failure in the whole suite is another test's doing, or chance.`);
    else {
      let lo = -1, hi = commits.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (passes(commits[mid])) lo = mid; else hi = mid; }
      console.log(`\nBroken by ${git("log", "-1", "--format=%h %an, %ad: %s", "--date=short", commits[hi])}`);
    }
  } finally { spawnSync("git", ["worktree", "remove", "--force", dir]); }
  process.exit(0);
}

const at = args[0] === "--at" ? git("rev-parse", args[1]) : "";
const api = (p, jq) => run("gh", ["api", p, "--jq", jq]);
const repo = git("remote", "get-url", "origin").match(/([\w.-]+\/[\w.-]+?)(\.git)?$/)[1];
const queue = ["docs/backlog.md", ...readdirSync("docs/queue").map((f) => `docs/queue/${f}`)].map((f) => [f, readFileSync(f, "utf8")]);
const isAncestor = (a, b) => spawnSync("git", ["merge-base", "--is-ancestor", a, b]).status === 0;

/** What failed in a job, each as a name a person can run or look up. */
function failures(log) {
  const lines = log.split("\n").map((l) => l.replace(/^\S+Z /, "").replace(/\u001b\[[\d;]*m/g, ""));
  const found = new Set();
  for (const l of lines) {
    const ts = l.match(/^\s*FAIL\s+(?:\|?\s*\w+\s*\|?\s+)?((?:tests|scripts|packages)\/\S+?\.test\.tsx?)(?: > (.*))?/);
    if (ts) found.add(ts[2] ? `${ts[1]} > ${ts[2]}` : ts[1]);
    const rs = l.match(/^test (\S+) \.\.\. FAILED/);
    if (rs) found.add(`cargo test ${rs[1]}`);
    const advisory = l.match(/\bRUSTSEC-\d{4}-\d{4}\b/);
    if (advisory) found.add(advisory[0]);
    if (/^error(\[E\d+\])?: /.test(l) && !/could not compile|aborting due|override toolchain/.test(l)) found.add(l.slice(0, 160));
  }
  return [...found];
}

let red = 0, known = 0, waiting = 0;
for (const name of ["test.yml", "engine-test.yml", "rust-supply-chain.yml"]) {
  const runs = api(`repos/${repo}/actions/workflows/${name}/runs?branch=develop&per_page=100`, '.workflow_runs[]|[.id,.head_sha,.status,.conclusion//"",.name]|@tsv')
    .split("\n").filter(Boolean).map((l) => l.split("\t")).map(([id, sha, status, conclusion, title]) => ({ id, sha, status, conclusion, title }))
    .filter((r) => !at || r.sha === at || isAncestor(r.sha, at));
  if (!runs.length) continue;
  const title = runs[0].title;
  if (runs[0].status !== "completed") { waiting++; console.log(`…    ${title}: still running at ${short(runs[0].sha)}`); }
  const done = runs.filter((r) => r.conclusion === "success" || r.conclusion === "failure");
  const last = done[0], good = done.find((r) => r.conclusion === "success");
  if (!last) continue;
  if (last.conclusion === "success") { console.log(`ok   ${title}: green at ${short(last.sha)}`); continue; }
  const jobs = api(`repos/${repo}/actions/runs/${last.id}/jobs?per_page=100`, '.jobs[]|select(.conclusion=="failure")|[.id,.name,([.steps[]|select(.conclusion=="failure")|.name]|join(", "))]|@tsv').split("\n").filter(Boolean).map((l) => l.split("\t"));
  const what = jobs.flatMap(([id, job, step]) => { const f = failures(run("gh", ["api", `repos/${repo}/actions/jobs/${id}/logs`])); return f.length ? f : [`${job}: ${step}`]; });
  const where = what.map((w) => { const key = w.match(/RUSTSEC-\S+|[\w.-]+\.test\.tsx?|cargo test (\S+)/)?.[0].replace("cargo test ", ""); return key && queue.find(([, t]) => t.includes(key))?.[0]; });
  const allKnown = where.every(Boolean);
  if (allKnown) known++; else red++;
  console.log(`${allKnown ? "known" : "RED "} ${title}: failing at ${short(last.sha)}, last green ${good ? short(good.sha) : "not in the last 100 runs"}`);
  what.forEach((w, i) => console.log(`       ${w}${where[i] ? `  (in ${where[i]})` : ""}`));
  if (!allKnown && good) {
    const paths = { "engine-test.yml": ["crates", "fixtures"], "rust-supply-chain.yml": ["crates", "src-tauri", "deny.toml"] }[name] ?? [];
    const between = git("log", "--no-merges", "--format=%h %cs %s", `${good.sha}..${last.sha}`, "--", ...paths).split("\n").filter(Boolean);
    console.log(`     ${between.length} commits since: ${between.slice(0, 12).map((c) => `\n       ${c}`).join("")}`);
  }
}
if (!at) {
  const ahead = git("rev-list", "--count", "origin/develop..HEAD");
  if (ahead !== "0") console.log(`     ${ahead} local commits aren't pushed, so no check has seen them.`);
}
console.log(red ? `\n${red} to look into.` : waiting ? "\nNothing new is red; wait for what is still running." : `\nNothing for the Tests chain to look into${known ? `: ${known} red, and in the Queue already` : ""}.`);
