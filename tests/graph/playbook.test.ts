// [[A1]] visualGraphCalculator. The practice it pins: playbook/README.md.
import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
// @ts-expect-error a plain ES module the hooks run too
import { areaNames, areaRows, areasOf, chain, chainNames, lineOf, matcher, parentOf, patterns, processes, rows, section, ticked } from "../../scripts/playbook.mjs";

const ROOT = path.resolve(__dirname, "../..");
interface Step { processes: string[]; areas: string[]; config: string }
interface Chain { name: string; facts: Record<string, string>; steps: Step[]; changes: string[] }
const chains = (chainNames as string[]).map((n) => chain(n) as Chain);
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(Boolean);

describe("the playbook's area map", () => {
  it("lists Toroid's areas in Toroid's order", () => {
    expect(areaRows.map(([n, area]: string[]) => [n, area])).toEqual(areaNames.map((a: string, i: number) => [String(i + 1), a]));
  });

  it("gives every tracked file exactly one area", () => {
    const wrong = tracked.map((f) => [f, areasOf(f) as string[]] as const).filter(([, a]) => a.length !== 1);
    expect(wrong.map(([f, a]) => `${f}: ${a.join(" or ") || "no area"}`)).toEqual([]);
  });

  it("names no path that is gone", () => {
    const exceptions = rows(section("Provenance")).flatMap(([what]: string[]) => ticked(what) as string[]);
    const all = [...patterns, ...exceptions.map((p: string) => ({ p, test: matcher(p) }))] as { p: string; test: (f: string) => boolean }[];
    expect(all.filter((x) => !tracked.some(x.test)).map((x) => x.p)).toEqual([]);
  });
});

describe("the playbook's chains", () => {
  // The two processes Toroid puts after others, with the words that say so.
  const AFTER = [
    { process: "Decide", needs: ["Search"], bound: "Comes after a Search." },
    { process: "Prove", needs: ["Observe", "Search"], bound: "Needs both an Observe and a Search." },
  ];

  const changing = new Set(["Add", "Prune", "Deduplicate", "Split", "Replace", "Revise"]);

  it("Toroid still orders the processes this suite checks", () => {
    for (const a of AFTER) expect(processes.find((p: { name: string }) => p.name === a.process)?.bounds).toContain(a.bound);
  });

  it("the playbook lists every chain, and each agent runs one", () => {
    const listed = rows(section("Chains")).map(([c]: string[]) => c.match(/\(chains\/(.+)\.md\)/)?.[1]);
    expect(listed.sort()).toEqual([...chainNames].sort());
    for (const f of fs.readdirSync(path.join(ROOT, ".claude/agents"))) {
      const name = f.replace(/\.md$/, "");
      expect(chainNames).toContain(name);
      const text = fs.readFileSync(path.join(ROOT, ".claude/agents", f), "utf8");
      expect(text).toContain(`name: ${name}\n`);
      expect(text).toContain(`playbook/chains/${name}.md`);
    }
  });

  it.each(chains.map((c) => [c.name, c] as const))("%s uses Toroid's processes and areas, in an order it allows", (_name, c) => {
    for (const fact of ["trigger", "scope", "batch", "ring"]) expect(c.facts[fact], fact).toBeTruthy();
    expect(c.steps.length).toBeGreaterThan(0);
    const before = new Set<string>(), learned = new Set<string>();
    for (const s of c.steps) {
      for (const p of s.processes) expect(parentOf.has(p), `${p} is no Toroid process`).toBe(true);
      const parents = s.processes.map((p) => parentOf.get(p) as string);
      for (const a of s.areas) expect(areaNames).toContain(a);
      for (const rule of AFTER) if (parents.includes(rule.process)) for (const n of rule.needs) expect(before.has(n), `${rule.process} needs ${n} first`).toBe(true);
      // "it wouldn't make much sense to try and Prove things that you haven't actually Learned" (author 2026-12-28)
      if (parents.includes("Prove")) expect(s.areas.filter((a) => !learned.has(a)), `${s.processes.join(", ")} covers areas not Observed or Searched since they last changed`).toEqual([]);
      // "a Decide limited to the Queue"
      if (s.processes.includes("Triage")) expect(s.areas).toEqual(["Queue"]);
      // A step that changes an area leaves what was learned of it out of date.
      if (s.processes.some((p) => changing.has(parentOf.get(p) as string))) s.areas.forEach((a) => learned.delete(a));
      if (!/\bends the chain\b/i.test(s.config)) {
        parents.forEach((p) => before.add(p));
        if (parents.includes("Observe") || parents.includes("Search")) s.areas.forEach((a) => learned.add(a));
      }
    }
  });
});

describe("the hook that holds a chain's agent to its areas", () => {
  const guard = (agent_type: string | undefined, file_path: string) =>
    spawnSync(process.execPath, [path.join(ROOT, "scripts/playbook.mjs"), "guard"], {
      input: JSON.stringify({ hook_event_name: "PreToolUse", cwd: ROOT, agent_type, tool_input: { file_path: path.join(ROOT, file_path) } }),
      encoding: "utf8",
    });

  it("refuses the docs agent an edit to code or a decision, and allows a spec", () => {
    expect(guard("docs", "tree/specs/values/value-semantics.md").status).toBe(0);
    expect(guard("docs", "src/graph/release.ts").status).toBe(2);
    expect(guard("docs", "src/graph/release.ts").stderr).toContain("Builds and releases");
    expect(guard("docs", "tree/decisions/A/A1.md").status).toBe(2);
  });

  it("lets nobody but the tests chain change a test", () => {
    const dir = path.join(ROOT, ".claude/worktrees", `guard-${process.pid}`);
    execFileSync("git", ["worktree", "add", "-q", "--detach", "--no-checkout", dir], { cwd: ROOT });
    try {
      const there = (agent_type: string, file: string) => spawnSync(process.execPath, [path.join(ROOT, "scripts/playbook.mjs"), "guard"], {
        input: JSON.stringify({ hook_event_name: "PreToolUse", cwd: dir, agent_type, tool_input: { file_path: path.join(dir, file) } }), encoding: "utf8",
      }).status;
      // Files nobody has, since the guard also refuses one that another live worktree has changed.
      const test = `tests/graph/guard${process.pid}.test.ts`, code = `src/graph/guard${process.pid}.ts`;
      expect(there("general-purpose", test)).toBe(2);
      expect(there("general-purpose", code)).toBe(0);
      expect(there("tests", test)).toBe(0);
      expect(there("tests", code)).toBe(2);
    } finally { execFileSync("git", ["worktree", "remove", "--force", dir], { cwd: ROOT }); }
  });

  it("leaves every other session alone", () => {
    expect(guard(undefined, "src/graph/release.ts").status).toBe(0);
    expect(guard("general-purpose", "src/graph/release.ts").status).toBe(0);
  });
});

describe("the playbook's lines of work", () => {
  it("puts every source file on one line", () => {
    const roots = /^(crates|src|src-tauri|obsidian-plugin|packages|docs|tree|playbook|scripts|tools|public|prerender|assets|demo-vault)\//;
    expect(tracked.filter((f) => roots.test(f) && !lineOf(f))).toEqual([]);
    expect([lineOf("src/graph/landing/LandingPage.tsx"), lineOf("src/graph/nodeCatalog.ts"), lineOf("crates/solenoid-core/src/sort.rs")]).toEqual(["Site", "App", "Engine"]);
  });
});
