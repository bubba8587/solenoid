// [[C130]] rustCore, [[rust-core#Performance]]: timing, not a check (`BENCH=1` prints the table).
import { describe, it, beforeAll } from "vitest";
import type { FrameOp } from "../../src/graph/frameOps";
import type { FrameValue } from "../../src/graph/frame";
import { coreStore } from "./coreStore";
import { wasmInvokeSync } from "../../src/graph/engineWasm";
import { computeColumnOnEngine, csvToFrame } from "../../src/graph/frameBackend";

const ROWS = Number(process.env.BENCH_ROWS ?? 200_000);

function bigFrame(rows: number): FrameValue {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const col = <T,>(f: (i: number) => T) => Array.from({ length: rows }, (_, i) => f(i));
  return {
    __frame: true,
    columns: [
      { name: "key", type: "string", values: col(() => `k${Math.floor(rand() * 1000)}`) },
      { name: "cat", type: "number", values: col(() => Math.floor(rand() * 50)) },
      { name: "value", type: "number", values: col(() => (rand() < 0.02 ? null : Math.round(rand() * 1e6) / 100 - 5000)) },
      { name: "day", type: "date", values: col((i) => 45000 + (i % 3650)) },
      { name: "flag", type: "logical", values: col(() => rand() < 0.5) },
    ],
  };
}

const lookup: FrameValue = {
  __frame: true,
  columns: [
    { name: "key", type: "string", values: Array.from({ length: 1000 }, (_, i) => `k${i}`) },
    { name: "region", type: "string", values: Array.from({ length: 1000 }, (_, i) => `r${i % 7}`) },
  ],
};

/** A sales export: whole numbers, ISO dates, names, quoted text, money, long decimals, a mostly blank column. */
function salesCsv(rows: number): string {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const upTo = (n: number) => Math.floor(rand() * n);
  const two = (n: number) => String(n).padStart(2, "0");
  const cities = ["Oslo", "Lima", "São Paulo", "Rome", '"New York, NY"'];
  const lines = Array.from({ length: rows }, (_, i) =>
    `${i},2026-${two(1 + upTo(12))}-${two(1 + upTo(28))},customer ${upTo(5000)},${cities[upTo(5)]},${(rand() * 1e4).toFixed(2)},${rand()},${i % 10 ? "" : '"said ""hi"""'}`);
  return `id,date,customer,city,amount,rate,note\n${lines.join("\n")}\n`;
}

const CASES: [string, FrameOp[]][] = [
  ["sort by a number", [{ kind: "sort", by: "value", dir: "desc" }]],
  ["sort by text", [{ kind: "sort", by: "key", dir: "asc" }]],
  ["filter value > 0", [{ kind: "filter", column: "value", op: "gt", value: 0 }]],
  ["filter text contains", [{ kind: "filter", column: "key", op: "contains", value: "K1", matchCase: false }]],
  ["distinct key", [{ kind: "distinct", columns: ["key"] }]],
  ["group by key: sum, avg, median", [{ kind: "groupBy", keys: ["key"], aggs: [
    { column: "value", op: "sum", as: "s" }, { column: "value", op: "avg", as: "a" }, { column: "value", op: "median", as: "m" }] }]],
  ["window: cumsum by cat over day", [{ kind: "window", partitionBy: ["cat"], orderBy: "day", fn: "cumsum", column: "value", as: "run" }]],
  ["window: rank by cat", [{ kind: "window", partitionBy: ["cat"], orderBy: "value", orderDir: "desc", fn: "rank", as: "rk" }]],
  ["pipeline: filter, group, sort", [
    { kind: "filter", column: "flag", op: "eq", value: true },
    { kind: "groupBy", keys: ["cat", "key"], aggs: [{ column: "value", op: "sum", as: "s" }] },
    { kind: "sort", by: "s", dir: "desc" }]],
];

function time(run: () => unknown, reps = 3): number {
  run();
  let best = Infinity;
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now();
    run();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

async function timeAsync(run: () => Promise<unknown>, reps = 3): Promise<number> {
  await run();
  let best = Infinity;
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now();
    await run();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

describe.skipIf(!process.env.BENCH)("frame engine timing", () => {
  beforeAll(() => {
    
  });

  it(`${ROWS} rows`, { timeout: 600_000 }, async () => {
    const f = bigFrame(ROWS);
    const be = coreStore();
    const rows: string[][] = [];
    const sourceMs = await timeAsync(async () => be.drop(await be.source(f)));
    const h = await be.source(f);
    const r = await be.source(lookup);
    const collectMs = await timeAsync(() => be.collect(h));
    for (const [name, ops] of CASES) {
      const rs = await timeAsync(async () => { const out = await be.applyMany(h, ops); await be.preview(out, 100); be.drop(out); });
      rows.push([name, rs.toFixed(1)]);
    }
    {
      const opts = { leftKeys: ["key"], rightKeys: ["key"], how: "left" as const };
      const rs = await timeAsync(async () => { const out = await be.join(h, r, opts); await be.preview(out, 100); be.drop(out); });
      rows.push(["left join a 1000-row lookup", rs.toFixed(1)]);
    }
    for (const expr of ["@value / SUM(value)", "@value * 1.2 + @cat", "IF(@value > 0, ROUND(@value * 1.2, 2), 0)", "@key & \"-\" & UPPER(@key)", "IFERROR(LN(@value), 0) + MAX(@cat, 10)", "IF(@value > PERCENTILE(value, 0.9), \"top\", PROPER(@key))", "SUMIFS(value, key, \"k1*\") + DATEDIF(45000, 45000 + @cat, \"md\")"]) {
      const rs = time(() => (computeColumnOnEngine(f, expr, ROWS) as { cells: unknown[] }).cells);
      rows.push([`fx: ${expr}`, rs.toFixed(1)]);
    }
    const csv = salesCsv(ROWS);
    rows.push(["read a 7-column CSV", time(() => csvToFrame(csv)).toFixed(1)]);
    const width = Math.max(...rows.map((x) => x[0].length));
    const lines = [
      `${ROWS} rows × 5 columns; best of 3; Rust = the op plus a 100-row preview, the frame already in wasm; an fx row uploads its columns and downloads the answer`,
      `upload into wasm ${sourceMs.toFixed(1)} ms, full download ${collectMs.toFixed(1)} ms`,
      `${"op".padEnd(width)}  ${"ms".padStart(8)}`,
      ...rows.map(([n, a]) => `${n.padEnd(width)}  ${a.padStart(8)}`),
    ];
    process.stderr.write(`${lines.join("\n")}\n`);
    wasmInvokeSync("engine_clear");
  });
});
