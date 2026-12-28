// [[A1]] visualGraphCalculator. The practice it pins: docs/playbook.md.
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

interface Process { name: string; bounds: unknown[] }
interface Framework {
  areas: { name: string }[];
  processes: { domains: { processes: Process[] }[] };
  childForms: { forms: { name: string; parent: string }[] };
}
const toroid = JSON.parse(read("toroid-rules/framework.json")) as Framework;
const areaNames = toroid.areas.map((a) => a.name);
const processes = toroid.processes.domains.flatMap((d) => d.processes);
const parentOf = new Map([...processes.map((p) => [p.name, p.name] as const), ...toroid.childForms.forms.map((f) => [f.name, f.parent] as const)]);

const playbook = read("docs/playbook.md");
const section = (title: string) => {
  const body = playbook.split(/^## /m).find((s) => s.startsWith(`${title}\n`));
  if (!body) throw new Error(`docs/playbook.md has no section "${title}"`);
  return body;
};
const rows = (text: string) =>
  text.split("\n").filter((l) => l.startsWith("|")).slice(2).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
const ticked = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(Boolean);

/** An exact path beats a pattern with a `*`, which beats a folder. */
const tier = (p: string) => (p.includes("*") ? 1 : p.endsWith("/") ? 0 : 2);
function matcher(p: string): (file: string) => boolean {
  if (tier(p) === 2) return (f) => f === p;
  if (tier(p) === 0) return (f) => f.startsWith(p);
  const source = p.split(/(\*\*\/|\*\*|\*)/).map((part) =>
    part === "**/" ? "(?:.*/)?" : part === "**" ? ".*" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
  ).join("");
  const re = new RegExp(`^${source}$`);
  return (f) => re.test(f);
}

const areaRows = rows(section("Areas"));
const patterns = areaRows.flatMap(([, area, files]) => ticked(files).map((p) => ({ area, p, test: matcher(p) })));

describe("the playbook's area map", () => {
  it("lists Toroid's areas in Toroid's order", () => {
    expect(areaRows.map(([n, area]) => [n, area])).toEqual(areaNames.map((a, i) => [String(i + 1), a]));
  });

  it("gives every tracked file exactly one area", () => {
    const wrong: string[] = [];
    for (const f of tracked) {
      const hits = patterns.filter((x) => x.test(f)).sort((a, b) => tier(b.p) - tier(a.p) || b.p.length - a.p.length);
      if (!hits.length) wrong.push(`${f}: no area`);
      const tied = hits.filter((h) => tier(h.p) === tier(hits[0].p) && h.p.length === hits[0].p.length);
      if (new Set(tied.map((h) => h.area)).size > 1) wrong.push(`${f}: ${tied.map((h) => `${h.area} (${h.p})`).join(" or ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("names no path that is gone", () => {
    const exceptions = rows(section("Provenance")).flatMap(([what]) => ticked(what));
    const all = [...patterns, ...exceptions.map((p) => ({ p, test: matcher(p) }))];
    expect(all.filter((x) => !tracked.some(x.test)).map((x) => x.p)).toEqual([]);
  });
});

describe("the playbook's chains", () => {
  const chains = section("Chains").split(/^### /m).slice(1).map((c) => ({ name: c.slice(0, c.indexOf("\n")), steps: rows(c) }));
  // The two processes Toroid puts after others, with the words that say so.
  const AFTER = [
    { process: "Decide", needs: ["Search"], bound: "Comes after a Search." },
    { process: "Prove", needs: ["Observe", "Search"], bound: "Needs both an Observe and a Search." },
  ];

  it("Toroid still orders the processes this suite checks", () => {
    for (const a of AFTER) expect(processes.find((p) => p.name === a.process)?.bounds).toContain(a.bound);
  });

  it.each(chains.map((c) => [c.name, c.steps] as const))("%s uses Toroid's processes and areas, in an order it allows", (_name, steps) => {
    expect(steps.length).toBeGreaterThan(0);
    const before = new Set<string>();
    for (const [names, areas, config] of steps) {
      const parents = names.split(", ").map((n) => {
        expect(parentOf.has(n), `${n} is no Toroid process`).toBe(true);
        return parentOf.get(n)!;
      });
      for (const a of areas.split(", ")) expect(areaNames).toContain(a);
      for (const rule of AFTER) if (parents.includes(rule.process)) for (const n of rule.needs) expect(before.has(n), `${names} needs ${n} first`).toBe(true);
      if (!/\bends the chain\b/i.test(config)) parents.forEach((p) => before.add(p));
    }
  });
});
