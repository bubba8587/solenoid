// Runs a saved graph (JSON or the text form) headlessly through a real editor and engine and prints
// every node's outputs as JSON, keyed by label (else its document name, else type; a #n suffix on repeats). The strict
// validator gates the run (--force skips it). Runs formulas, functions, table verbs, and card bodies on the
// WebAssembly Rust core with no Tauri dependency.
//   npm run run-graph -- <graph.json|graph.txt> [--set name=value]… [--out name]…
//   npm run run-graph -- --formula 'PMT(rate / 12, 60, 10000)' --set rate=0.05
// The JSON may be the short form shot-graph takes (`src/graph/agent/expand.mjs`: cables as "a.out -> b.in" strings,
// a Frame Input's `frame`). `--set` types a value into the input card of that name before the run, `--out` prints only
// the named cards, and `--formula` runs one formula, its variables set by `--set`, and prints its answer alone. A card
// is named by its document name (the text form's `Name:`) or its id, else by its label.
// `--data <folder>` is the data folder Local File reads from, a file or every file a pattern names (`monthly/*.csv`).
// What prints is plain JSON for another program to read (`plainValue`, `src/graph/agent/runGraph.ts`): a date as ISO text, a table as its rows, a
// value with a unit as `{value, unit}`, an error as `{error, message}`. `--raw` prints the engine's own values.
// Scripts are held unless `--scripts` is passed: Node has no worker to keep one in, so one that runs here reaches the
// disk. `--untrusted` holds the network too, as the app does with a document someone else wrote. Cards held, and cards whose data didn't load, are
// named on stderr.
// `npm run build:cli` bundles it into dist-cli/ as `solenoid run` (`cli.ts`), which needs only Node.

import { readFileSync, realpathSync } from "node:fs";
import { isEntry } from "./entry";
import { promises as nodeFs } from "node:fs";
import nodePath from "node:path";
import { formulaGraph, plainValue, runGraph as runAnywhere, type RunOptions } from "../src/graph/agent/runGraph";
import { readGraph } from "../src/graph/agent/readGraph";
import { loadWasmEngineSync, wasmUrl } from "../src/graph/engineWasm";
import type { FsProvider } from "../src/graph/fileBridge";
import { formatIssues, hardIssues } from "../src/graph/graphValidate";
export const nodeFsProvider: FsProvider = {
  readTextFile: (p) => nodeFs.readFile(p, "utf8"),
  readDir: async (p) => (await nodeFs.readdir(p, { withFileTypes: true })).map((e) => ({ name: e.name, isDirectory: e.isDirectory(), isFile: e.isFile() })),
  writeTextFile: (p, content) => nodeFs.writeFile(p, content, "utf8"),
  rename: (from, to) => nodeFs.rename(from, to),
  mkdir: async (p, recursive) => { await nodeFs.mkdir(p, { recursive }); },
  exists: async (p) => { try { await nodeFs.access(p); return true; } catch { return false; } },
  stat: async (p) => { const st = await nodeFs.stat(p); return { mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs }; },
  join: async (...parts) => nodePath.join(...parts),
  dirname: async (p) => nodePath.dirname(p),
  readBinary: async (p) => new Uint8Array(await nodeFs.readFile(p)),
  writeBinary: (p, bytes) => nodeFs.writeFile(p, bytes),
};

/** The provider for a run that may read only these folders: a link in one can lead out of it. */
function confined(roots: string[]): FsProvider {
  const real = roots.map((r) => realpathSync(r));
  const held = <A extends unknown[], T>(read: (p: string, ...rest: A) => Promise<T>) => async (p: string, ...rest: A): Promise<T> => {
    const at = await nodeFs.realpath(p);
    if (!real.some((r) => at === r || at.startsWith(r + nodePath.sep))) throw new Error("it is a link to a file outside the folder");
    return read(p, ...rest);
  };
  const { readTextFile, readDir, stat, readBinary } = nodeFsProvider;
  return { ...nodeFsProvider, readTextFile: held(readTextFile), readDir: held(readDir), stat: held(stat), readBinary: held(readBinary) };
}

/** `runGraph` with this computer's files under it. */
export function runGraph(g: Parameters<typeof runAnywhere>[0], opts: RunOptions = {}): ReturnType<typeof runAnywhere> {
  const data = opts.data && nodePath.resolve(opts.data);
  const folders = [opts.vault, data].filter((f): f is string => !!f);
  return runAnywhere(g, { ...opts, ...(data ? { data } : {}), ...(folders.length ? { fs: opts.untrusted ? confined(folders) : nodeFsProvider } : {}) });
}

export async function main(args: string[]): Promise<void> {
  // Before validating: the validator builds every node to learn its type, and a node needs the engine.
  loadWasmEngineSync(readFileSync(wasmUrl));
  const force = args.includes("--force");
  // A flag takes the word after it; `--set` and `--out` may repeat.
  const flags: Record<string, string[]> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--force" || a === "--raw" || a === "--solve" || a === "--untrusted" || a === "--scripts") continue;
    if (["--vault", "--data", "--tasknotes", "--run", "--set", "--out", "--formula"].includes(a)) {
      if (args[i + 1] === undefined) throw new Error(`${a} needs a value after it.`);
      (flags[a] ??= []).push(args[++i]);
    } else rest.push(a);
  }
  const set: Record<string, string> = {};
  for (const pair of flags["--set"] ?? []) {
    const eq = pair.indexOf("=");
    if (eq < 1) throw new Error(`--set ${pair}: write it as name=value.`);
    set[pair.slice(0, eq).trim()] = pair.slice(eq + 1);
  }
  const opts: RunOptions = { vault: flags["--vault"]?.[0], data: flags["--data"]?.[0], tasknotes: flags["--tasknotes"]?.[0], run: flags["--run"]?.[0], solve: args.includes("--solve"), untrusted: args.includes("--untrusted"), holdScripts: !args.includes("--scripts"), set, out: flags["--out"] ?? [] };
  const print = (v: unknown) => console.log(JSON.stringify(args.includes("--raw") ? v : plainValue(v), null, 2));
  const formula = flags["--formula"]?.[0];
  if (formula !== undefined) {
    const out = await runGraph(formulaGraph(formula, set), { ...opts, set: {}, out: [] });
    print((out["formula"] as { result?: unknown }).result ?? null);
    return;
  }
  const file = rest[0];
  if (!file) {
    console.error("Usage: npm run run-graph -- <graph.json|graph.txt> [--force] [--raw] [--set name=value]… [--out name]… [--vault <path>] [--data <folder>] [--tasknotes <url>] [--run <sink name>] [--solve] [--untrusted] [--scripts]\n       npm run run-graph -- --formula '<formula>' [--set name=number]… [--raw]");
    process.exit(1);
  }
  const raw = readFileSync(file, "utf8");
  const { graph: g, issues } = readGraph(raw);
  const hard = hardIssues(issues);
  if ((hard.length > 0 && !force) || !g) {
    console.error(formatIssues(hard));
    console.error(`\n${file}: ${hard.length} issue${hard.length === 1 ? "" : "s"} — not running${g ? " (pass --force to run anyway)" : ""}.`);
    process.exit(1);
  }
  const out = await runGraph(g as unknown as Parameters<typeof runAnywhere>[0], opts);
  print(out);
}

if (isEntry("run-graph")) {
  await main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
