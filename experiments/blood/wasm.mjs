// The same duel in WebAssembly, in Node: `node wasm.mjs <blood.wasm> <rust.wasm> [rust-label]`. The Rust module holds
// the whole core, so its size says nothing here; only speed is compared.
import { readFileSync } from "node:fs";
const [bloodPath, rustPath, label = "rust"] = process.argv.slice(2);
const load = (path) => {
  const module = new WebAssembly.Module(readFileSync(path));
  const imports = {};
  for (const { module: m, name } of WebAssembly.Module.imports(module)) (imports[m] ??= {})[name] = () => { throw new Error(`import ${name}`); };
  const e = new WebAssembly.Instance(module, imports).exports;
  e.__wasm_call_ctors?.();
  return e;
};
const B = load(bloodPath), R = load(rustPath);
// Rust's kernels take how to run (0 the core's own code, 1 the fast one); Blood's have a name each.
const sides = [
  { how: (n) => [n], fast: "smooth", fn: (k) => R[`rs_${k}`], mem: R.memory, alloc: (n) => R.rs_alloc(n) >>> 0 },
  { how: () => [], fast: "smooth_fast", fn: (k) => B[`bl_${k}`], mem: B.memory, alloc: (n) => B.blood_alloc(n, 16) >>> 0 },
];
/** A buffer on one side, read back through a fresh view, since the memory may have grown. */
const put = (s, data) => {
  const at = s.alloc(data.byteLength);
  if (!at) throw new Error("out of memory");
  new Uint8Array(s.mem.buffer, at, data.byteLength).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  return [at, data.length];
};
let seed = 7;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const from = (n, f) => Float64Array.from({ length: n }, (_, i) => f(i));
const money = from(800_000, () => Math.round(rnd() * 2e6) / 100 - 1e4);
const grid = from(512 * 512, () => rnd() * 100).map((x) => (rnd() < 0.01 ? NaN : x));
const serials = from(100_000, () => 20_000 + Math.floor(rnd() * 960_000) / 24);
const flows = new Float64Array(48_000), days = new Float64Array(48_000);
for (let i = 0; i < 2_000; i++) {
  const start = 40_000 + Math.floor(rnd() * 3000);
  for (let k = 0; k < 24; k++) {
    flows[i * 24 + k] = k ? Math.round(rnd() * 1000) : -10_000;
    days[i * 24 + k] = start + k * 30 + Math.floor(rnd() * 5);
  }
}
const pattern = new TextEncoder().encode("DD-MMM-YYYY");
// Each case readies its buffers once a side, then answers a run and the bytes it wrote.
const f64s = (n) => new Float64Array(n);
const cases = {
  "SUM 800,000": (s) => { const x = put(s, money); let v; return [() => { v = s.fn("sum")(...x); }, () => new Uint8Array(Float64Array.of(v).buffer)]; },
  "SORT 800,000": (s) => { const x = put(s, money), o = put(s, f64s(money.length)); return [() => s.fn("sort")(...x, ...o), () => read(s, o, 8)]; },
  "GAUSSIANSMOOTH 512x512 (x3)": (s) => { const x = put(s, grid), o = put(s, f64s(grid.length)); return [() => s.fn("smooth")(...x, 512n, 2, 3n, ...s.how(0n), ...o), () => read(s, o, 8)]; },
  "  fast": (s) => { const x = put(s, grid), o = put(s, f64s(grid.length)); return [() => s.fn(s.fast)(...x, 512n, 2, 3n, ...s.how(1n), ...o), () => read(s, o, 8)]; },
  "  fast (radix)": (s) => { const x = put(s, money), o = put(s, f64s(money.length)); return [() => s.fn("sort_fast")(...x, ...s.how(1n), ...o), () => read(s, o, 8)]; },
  "  Rust's sort_by, Blood's radix": (s) => { const x = put(s, money), o = put(s, f64s(money.length)); return [() => s.fn("sort_fast")(...x, ...s.how(0n), ...o), () => read(s, o, 8)]; },
  "date text 100,000": (s) => dateCase(s, "dates"),
  "date text 100,000, both tuned": (s) => dateCase(s, "dates_tuned"),
  "XIRR 2,000 x 24, libm's pow": (s) => rateCase(s, 0n),
  "XIRR 2,000 x 24, Blood's pow": (s) => rateCase(s, 1n),
};
function read(s, [at, n], width) { return new Uint8Array(s.mem.buffer, at, n * width).slice(); }
function dateCase(s, name) {
  const x = put(s, serials), p = put(s, pattern), o = put(s, new Uint8Array(1_600_000));
  return [() => s.fn(name)(...x, ...p, ...o), () => read(s, o, 1)];
}
function rateCase(s, std) {
  const v = put(s, flows), d = put(s, days), o = put(s, f64s(2_000));
  return [() => s.fn("xirr")(...v, ...d, 24n, std, ...o), () => read(s, o, 8)];
}
for (const [name, ready] of Object.entries(cases)) {
  const runs = sides.map(ready), ms = [[], []];
  for (let i = 0; i < 22; i++) for (const at of [i % 2, 1 - (i % 2)]) {
    const t = performance.now();
    runs[at][0]();
    ms[at].push(performance.now() - t);
  }
  const [r, b] = ms.map((m) => m.slice(2).sort((x, y) => x - y)).map((m) => ({ mid: m[10], best: m[0] }));
  const same = Buffer.compare(Buffer.from(runs[0][1]()), Buffer.from(runs[1][1]())) === 0;
  const show = (v) => `${v.mid.toFixed(2).padStart(8)} ms (best ${v.best.toFixed(2).padStart(8)})`;
  console.log(`${name.padEnd(31)} ${label} ${show(r)}   blood ${show(b)}   blood/rust ${(b.mid / r.mid).toFixed(2)}x   ${same ? "same answers" : "answers differ"}`);
}
