// [[A1]] visualGraphCalculator
import { describe, expect, it } from "vitest";
import * as fs from "fs";
import * as path from "path";

// The docs are load-bearing for agent sessions (CLAUDE.md "Docs map",
// README's routing table), and pointer drift was the dominant rot found in the
// 2026-08-07 cutdown: docs citing moved/archived/deleted files read as current
// truth. This suite makes the whole class a CI failure:
//  1. every live doc under docs/ appears in the docs/README.md index;
//  2. every `*.md` path cited from a live doc resolves to a real file;
//  3. every archived doc is listed in docs/archive/README.md;
//  4. every code file the README index cites exists in the repo;
//  5. the routing table never sends live work into docs/archive.
//  6. every code name a spec, a skill or CLAUDE.md cites is a word somewhere in the code;
//  7. every script and code file a skill, a command or CLAUDE.md cites exists, and none says to `pkill -f`.

const ROOT = path.resolve(__dirname, "../..");
const DOCS = path.join(ROOT, "docs");
const ARCHIVE = path.join(DOCS, "archive");

const read = (p: string) => fs.readFileSync(p, "utf8");
const mdFiles = (dir: string) =>
  fs.readdirSync(dir).filter((f) => f.endsWith(".md"));

const liveDocs = mdFiles(DOCS).map((f) => path.join(DOCS, f));
/** What an agent is told to follow: the standing orders, each skill and each command. */
const instructions = [
  path.join(ROOT, "CLAUDE.md"),
  ...fs.readdirSync(path.join(ROOT, ".claude/skills")).map((d) => path.join(ROOT, ".claude/skills", d, "SKILL.md")),
  ...mdFiles(path.join(ROOT, ".claude/commands")).map((f) => path.join(ROOT, ".claude/commands", f)),
  ...mdFiles(path.join(ROOT, ".claude/agents")).map((f) => path.join(ROOT, ".claude/agents", f)),
];
const v2Docs = mdFiles(path.join(DOCS, "v2.0")).map((f) => path.join(DOCS, "v2.0", f));
const scanned = [
  ...mdFiles(path.join(DOCS, "queue")).map((f) => path.join(DOCS, "queue", f)),
  ...liveDocs,
  ...v2Docs,
  ...instructions,
  path.join(ROOT, "DESIGN.md"),
  path.join(ARCHIVE, "README.md"),
  path.join(ROOT, "playbook/README.md"),
  ...mdFiles(path.join(ROOT, "playbook/chains")).map((f) => path.join(ROOT, "playbook/chains", f)),
];

// Backticked `path/to/file.md` and markdown-link (path/to/file.md) citations.
// Globs (`*`) are skipped; anchors/queries are stripped.
function mdCitations(text: string): string[] {
  const out: string[] = [];
  for (const re of [/`([A-Za-z0-9_.][A-Za-z0-9_./-]*\.md)`/g, /\]\(([^)\s#]+\.md)\)/g]) {
    for (const m of text.matchAll(re)) out.push(m[1]);
  }
  return out.filter((t) => !t.includes("*"));
}

// A citation may be written relative to its file, relative to the repo root,
// or as a bare basename (searched across the doc homes).
const BASENAME_DIRS = [DOCS, ARCHIVE, path.join(DOCS, "v2.0"), path.join(ROOT, "src/graph/help"), ROOT];
function resolves(fromFile: string, token: string): boolean {
  const candidates = [
    path.resolve(path.dirname(fromFile), token),
    path.resolve(ROOT, token),
  ];
  if (!token.includes("/")) {
    for (const d of BASENAME_DIRS) candidates.push(path.join(d, token));
  }
  return candidates.some((c) => fs.existsSync(c));
}

describe("docs index completeness (docs/README.md)", () => {
  const index = read(path.join(DOCS, "README.md"));
  it.each(mdFiles(DOCS).filter((f) => f !== "README.md"))(
    "%s is listed in the index",
    (f) => {
      expect(index.includes(f)).toBe(true);
    },
  );
});

describe("no dead .md pointers in live docs", () => {
  it.each(scanned.map((p) => [path.relative(ROOT, p), p] as const))(
    "%s cites only existing files",
    (_rel, file) => {
      const dead = mdCitations(read(file)).filter((t) => !resolves(file, t));
      expect(dead).toEqual([]);
    },
  );
});

describe("archive completeness (docs/archive/README.md)", () => {
  const index = read(path.join(ARCHIVE, "README.md"));
  it.each(mdFiles(ARCHIVE).filter((f) => f !== "README.md"))(
    "%s is listed in the archive index",
    (f) => {
      expect(index.includes(f)).toBe(true);
    },
  );
});

describe("the routing table sends live work to LIVE docs", () => {
  // `docs/archive/` is finished, point-in-time material — CLAUDE.md tells an agent
  // exactly that, so anything routed there reads as skippable and gets skipped.
  // A doc the routing table names is by definition still load-bearing: it belongs
  // in the working set. (2026-08-11: the Formula.js divergence catalogue sat in
  // archive while routing live `excelFunctions.ts` edits at it, and a session
  // re-derived a documented failure class by hand.)
  it("routes no file into docs/archive", () => {
    const table = read(path.join(DOCS, "README.md")).split("## Code → spec routing")[1] ?? "";
    const rows = table.split("\n").filter((l) => l.startsWith("|") && l.includes("archive/"));
    expect(rows, rows.join("\n")).toEqual([]);
  });
});

describe("README routing-table code citations exist", () => {
  // Collect every code basename in the repo once; README citations are checked
  // by basename so a file move inside src/ doesn't false-fail the index.
  const basenames = new Set<string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "target" || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else basenames.add(e.name);
    }
  };
  walk(path.join(ROOT, "src"));
  walk(path.join(ROOT, "tests"));
  walk(path.join(ROOT, "scripts"));
  walk(path.join(ROOT, "src-tauri", "src"));
  walk(path.join(ROOT, "crates"));

  const readme = read(path.join(DOCS, "README.md"));
  const cited = new Set<string>();
  for (const m of readme.matchAll(/`([A-Za-z0-9_./-]+\.(?:ts|tsx|css|rs|mjs))`/g)) {
    cited.add(path.basename(m[1]));
  }
  it.each([...cited])("%s exists in the repo", (base) => {
    expect(basenames.has(base)).toBe(true);
  });
});

describe("the instructions name scripts and files that exist", () => {
  // A skill is followed to the letter, so a script it names that has moved costs a session its first minutes.
  /** Files a command writes, named where the skill says what it makes. */
  const WRITTEN = new Set([".dev/current-graph.json", "dist-cli/solenoid.mjs", "solenoid.mjs", "model.json", "scene.json", "pieces.json"]);
  const files = new Set<string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "target", "dist", "pkg"].includes(e.name) || (e.name.startsWith(".") && ![".github", ".claude"].includes(e.name))) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else files.add(path.relative(ROOT, p).split(path.sep).join("/"));
    }
  };
  walk(ROOT);
  const basenames = new Set([...files].map((f) => path.posix.basename(f)));
  const npmScripts = Object.keys((JSON.parse(read(path.join(ROOT, "package.json"))) as { scripts: Record<string, string> }).scripts);
  it.each(instructions.map((p) => [path.relative(ROOT, p), p] as const))("%s", (_rel, file) => {
    const text = read(file);
    const dead = [
      // `foo.ts` alone may live anywhere; with a folder it is a path from the root or the end of one.
      ...[...text.matchAll(/(?<![\w./~<>*-])([\w.-]+(?:\/[\w.-]+)*\.(?:tsx|ts|mjs|rs|py|sh|css|json))(?![\w*])/g)]
        .map((m) => m[1])
        .filter((t) => !WRITTEN.has(t) && !(t.includes("/") ? [...files].some((f) => f === t || f.endsWith(`/${t}`)) : basenames.has(t))),
      ...[...text.matchAll(/npm run (?:-s )?([\w:-]+)/g)].map((m) => m[1]).filter((n) => !npmScripts.includes(n)).map((n) => `npm run ${n}`),
    ];
    expect([...new Set(dead)]).toEqual([]);
  });

  it("no command says to stop a program with pkill -f, which matches the shell running it", () => {
    const told = instructions.filter((f) => /pkill -f ['"]/.test(read(f)));
    expect(told.map((f) => path.relative(ROOT, f))).toEqual([]);
  });
});

describe("the tree/ vault's wikilinks resolve", () => {
  // tree/ is one Obsidian vault ([[B1]] obsidianBet): a node by ID or name,
  // a spec by file name or title alias. Links inside code spans are code, not links.
  const TREE = path.join(ROOT, "tree");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) files.push(p);
    }
  };
  walk(TREE);
  const targets = new Set<string>();
  for (const f of files) {
    const text = read(f);
    targets.add(path.basename(f, ".md"));
    const fm = text.match(/^---\n([\s\S]*?)\n---/);
    const names = fm?.[1].match(/^(?:name|aliases):\s*(.+)$/gm) ?? [];
    for (const line of names) {
      const v = line.replace(/^(?:name|aliases):\s*/, "").replace(/^\[|\]$/g, "");
      for (const a of v.split(",")) targets.add(a.trim().replace(/^"|"$/g, ""));
    }
  }
  // A retired node's ID stays citable (History lines name what was merged or moved).
  for (const line of read(path.join(TREE, "decisions", "RETIRED")).split("\n")) {
    const id = line.match(/^([A-Z]\d+)\b/)?.[1];
    if (id) targets.add(id);
  }
  it.each(files.map((p) => [path.relative(ROOT, p), p] as const))("%s links only to vault notes", (_rel, file) => {
    const body = read(file).replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
    const dead = [...body.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)]
      .map((m) => m[1].trim())
      .filter((t) => !targets.has(t));
    expect(dead).toEqual([]);
  });
});

describe("a link to a note's heading names a heading the note has", () => {
  // `[[graph-core#Direct calls]]` in a spec, a code file or a test points at one section; renaming the heading must
  // move the links with it, or they point at nothing. Obsidian matches a heading ignoring case.
  const TREE = path.join(ROOT, "tree");
  const notes = new Map<string, string>();
  const walkTree = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkTree(p);
      else if (e.name.endsWith(".md")) {
        notes.set(path.basename(p, ".md"), p);
        const fm = read(p).match(/^---\n([\s\S]*?)\n---/);
        for (const line of fm?.[1].match(/^(?:name|aliases):\s*(.+)$/gm) ?? []) {
          const v = line.replace(/^(?:name|aliases):\s*/, "").replace(/^\[|\]$/g, "");
          for (const a of v.split(",")) notes.set(a.trim().replace(/^"|"$/g, ""), p);
        }
      }
    }
  };
  walkTree(TREE);
  const norm = (h: string) => h.trim().replace(/\s+/g, " ").toLowerCase();
  const headings = new Map<string, Set<string>>();
  const headingsOf = (file: string) => {
    let hs = headings.get(file);
    if (!hs) {
      hs = new Set((read(file).replace(/```[\s\S]*?```/g, "").match(/^#{1,6} .+$/gm) ?? []).map((h) => norm(h.replace(/^#+ /, ""))));
      headings.set(file, hs);
    }
    return hs;
  };
  const sources: string[] = [];
  const walkSrc = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "target", "dist", "pkg", "archive"].includes(e.name) || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkSrc(p);
      else if (/\.(ts|tsx|rs|mjs|md)$/.test(e.name)) sources.push(p);
    }
  };
  for (const d of ["tree", "src", "tests", "crates", "scripts", "docs"]) walkSrc(path.join(ROOT, d));
  it("every [[note#Heading]] link resolves", () => {
    const dead: string[] = [];
    for (const f of sources) {
      const text = f.endsWith(".md") ? read(f).replace(/```[\s\S]*?```/g, "") : read(f);
      for (const m of text.matchAll(/\[\[([^\]|#]+)#([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
        // In a note, a link inside a code span is code, not a link: an odd number of backticks before it on its line.
        const lineStart = text.lastIndexOf("\n", m.index) + 1;
        if (f.endsWith(".md") && (text.slice(lineStart, m.index).match(/`/g) ?? []).length % 2 === 1) continue;
        const note = notes.get(m[1].trim());
        if (!note) continue; // a dead note is the vault test's to report
        if (!headingsOf(note).has(norm(m[2]))) dead.push(`${path.relative(ROOT, f)}: [[${m[1]}#${m[2]}]]`);
      }
    }
    expect(dead).toEqual([]);
  });
});

describe("the specs name code that exists", () => {
  // A spec that names a deleted function sends a reader looking for nothing, and the Rust port renamed most of
  // them. Every backticked camelCase, snake_case or CONSTANT name in the specs and the index docs must be a word
  // somewhere in the code. Names that belong to someone else, or that a spec names to say they don't exist, are
  // listed with why.
  const NOT_OURS = new Set([
    "getDiagonalPath", "getSmoothStepPath", "HandleComponent", "useConnection", // React Flow
    "useReducer", "ElementImage", "WM_CLASS", "requireLiteralLeadingDot", // React, the browser, X11, Tauri's fs
    "RegularGridInterpolator", "yaml_property", "row_num", // SciPy, a Knap filter, an Excel argument
    "__content", "__body", // BEM suffixes of a class named in the same sentence
    "globalGen", "nodeToken", // placeholders in a key's written form
    "withAngleLeads", "MatrixValue", "columnFromCells", "WritePropertiesNode", "parent_id", // named as gone or rejected
  ]);
  const words = new Set<string>();
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "target", "dist", "pkg"].includes(e.name) || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|rs|mjs|cjs|js|css|py|toml|json)$/.test(e.name) && fs.statSync(p).size < 2_000_000)
        for (const w of read(p).match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) words.add(w);
    }
  };
  for (const d of ["src", "crates", "tests", "scripts", "tools", "src-tauri", "obsidian-plugin", "packages"]) walk(path.join(ROOT, d));
  for (const f of ["vite.config.ts", "vitest.config.ts", "package.json"]) for (const w of read(path.join(ROOT, f)).match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) words.add(w);

  const specs: string[] = [];
  const walkMd = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkMd(p);
      else if (e.name.endsWith(".md")) specs.push(p);
    }
  };
  walkMd(path.join(ROOT, "tree", "specs"));
  for (const f of ["glossary.md", "README.md", "architecture.md", "mental-model.md", "node-coverage.md", "subsystem-invariants.md"])
    specs.push(path.join(DOCS, f));
  specs.push(...instructions);

  it("every code name a spec cites is in the code", () => {
    const dead = specs.flatMap((f) =>
      [...read(f).matchAll(/`([A-Za-z_][A-Za-z0-9_]{5,})(?:\(\)`|`|\()/g)]
        .map((m) => m[1])
        .filter((n) => /[A-Z]/.test(n.slice(1)) || n.includes("_"))
        .filter((n) => !words.has(n) && !NOT_OURS.has(n))
        .map((n) => `${path.relative(ROOT, f)}: ${n}`),
    );
    expect([...new Set(dead)]).toEqual([]);
  });
});
