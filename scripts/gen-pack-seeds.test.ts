// [[C79]] packActivationIsPresentation, [[vault-read#Which notes are read]]
// Writes every pack's example seed (src/graph/seedGraphs/packs/pack-<id>.json) from the recipes below. A card is
// made the way the Add menu makes it (its catalog entry's create(), or its class) and saved the way the app saves it
// (savedNodeBody), so a preset carries exactly what the app would write. Run:
//   GEN_PACK_SEEDS=distribution npx vitest run scripts/gen-pack-seeds.test.ts
// with the pack's id, or all for every one. All also rewrites seeds a tune has since moved, so read that diff.
// then check them: npx vitest run tests/graph/seeds.test.ts tests/graph/packSeeds.test.ts
import { it } from "vitest";
import { writeFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import * as Nodes from "../src/graph/nodeClasses";
import { FLAT_CATALOG } from "../src/graph/catalogUtils";
import { savedNodeBody } from "../src/graph/savedNodeBody";
import { CURRENT_SAVE_VERSION } from "../src/graph/persistenceCore";
import { BUILTIN_PACKS } from "../src/graph/packs";
import type { ChartValue, HexMapPayload } from "../src/graph/chartValue";
import type { KeptThing } from "../src/graph/nodes/world";
import { notesToCube } from "../src/graph/vaultCube";
import { keepThing } from "../src/graph/worldKeep";

type Spec = {
  id: string;
  at: [number, number];
  /** A catalog type (`geo-triangle-solver`, a preset's `ts-cagr`), made by its create(). */
  cat?: string;
  /** Or a class, made with `init`. */
  cls?: string;
  init?: Record<string, unknown>;
  lit?: Record<string, number>;
  str?: Record<string, string>;
  frame?: { name: string; type?: "date"; cells: (string | number)[] }[];
  /** A resizable card's size. */
  size?: [number, number];
};
type Recipe = { pack: string; label: string; nodes: Spec[]; cables: string[] };

const note = (id: string, at: [number, number], label: string, body: string, width = 760, height = 150): Spec =>
  ({ id, at, cls: "NoteNode", init: { label, body, width, height } });
const value = (id: string, at: [number, number], label: string, v: string | number, op = "number"): Spec =>
  ({ id, at, cls: "ValueInputNode", init: { label, op, value: String(v), width: op === "date" ? 210 : 180 } });
const list = (id: string, at: [number, number], label: string, values: string, dataType?: string): Spec =>
  ({ id, at, cls: "ListInputNode", init: { label, valueKeys: ["v0"], ...(dataType ? { dataType } : {}) }, str: { v0: values } });
const table = (id: string, at: [number, number], label: string, tableText: string): Spec =>
  ({ id, at, cls: "TableInputNode", init: { label, tableText } });
const preset = (id: string, at: [number, number], cat: string, lit?: Record<string, number>): Spec => ({ id, at, cat, lit });
const card = (id: string, at: [number, number], cls: string, init?: Record<string, unknown>, extra: Partial<Spec> = {}): Spec =>
  ({ id, at, cls, init, ...extra });

/** A formula card. */
const expr = (id: string, at: [number, number], label: string, e: string): Spec => ({ id, at, cls: "ExpressionNode", init: { label, expr: e } });
/** Frame from Lists: one named column per list, wired in as `vals0`, `vals1`, … */
const frameOf = (id: string, at: [number, number], label: string, names: string[]): Spec => ({
  id, at, cls: "FrameFromListsNode",
  init: { label, valueKeys: names.map((_, i) => `name${i}`) },
  str: Object.fromEntries(names.map((n, i) => [`name${i}`, n])),
});
/** A chart, its options as the card's own text. */
const chart = (id: string, at: [number, number], label: string, op: string, options = ""): Spec =>
  ({ id, at, cls: "ChartNode", init: { label, op }, ...(options ? { str: { options } } : {}) });

const COL = 440;
const c = (i: number) => i * COL;

/** A year of daily sales for the Inventory seed, the same every run. */
const YEAR = 365;
const yearOf = (seed: number, day: (r: () => number) => number): number[] => {
  let s = seed;
  const r = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  return Array.from({ length: YEAR }, () => day(r));
};
/** Mostly nothing, then a club buying several at once. */
const bursts = (r: () => number): number => { const x = Math.floor(r() * 14); return x < 11 ? 0 : [4, 6, 12][x - 11]!; };

/** Rosa's shop: each product, its supplier, stock, stock on the way, lead time, cost and case size, and its year of sales. */
const now_and_then = (chance: number, most: number) => (r: () => number): number => (r() < chance ? 1 + Math.floor(r() * most) : 0);
const SHOP: { name: string; from: string; stock: number; coming: number; lead: number; cost: number; box: number; sales: number[] }[] = [
  { name: "Helmet", from: "Summit Gear", stock: 38, coming: 0, lead: 10, cost: 34, box: 4, sales: yearOf(5, bursts) },
  { name: "Inner tube", from: "Wheelhouse", stock: 31, coming: 0, lead: 7, cost: 3.5, box: 25, sales: yearOf(11, now_and_then(0.75, 6)) },
  { name: "Tire", from: "Wheelhouse", stock: 46, coming: 0, lead: 7, cost: 18, box: 5, sales: yearOf(12, now_and_then(0.4, 2)) },
  { name: "Chain", from: "Wheelhouse", stock: 4, coming: 0, lead: 7, cost: 14, box: 1, sales: yearOf(13, now_and_then(0.2, 1)) },
  { name: "Brake pads", from: "Wheelhouse", stock: 9, coming: 40, lead: 7, cost: 6, box: 10, sales: yearOf(14, now_and_then(0.35, 3)) },
  { name: "Bike lock", from: "Summit Gear", stock: 7, coming: 0, lead: 10, cost: 22, box: 6, sales: yearOf(15, now_and_then(0.25, 2)) },
  { name: "Light set", from: "Brightside", stock: 3, coming: 0, lead: 21, cost: 16, box: 12, sales: yearOf(16, now_and_then(0.3, 2)) },
  { name: "Bell", from: "Brightside", stock: 58, coming: 0, lead: 21, cost: 4, box: 12, sales: yearOf(17, now_and_then(0.3, 2)) },
  { name: "Water bottle", from: "Summit Gear", stock: 64, coming: 0, lead: 10, cost: 5, box: 12, sales: yearOf(18, now_and_then(0.45, 4)) },
  { name: "Floor pump", from: "Wheelhouse", stock: 11, coming: 0, lead: 7, cost: 25, box: 1, sales: yearOf(19, now_and_then(0.12, 1)) },
  { name: "Saddle", from: "Summit Gear", stock: 6, coming: 0, lead: 10, cost: 28, box: 1, sales: yearOf(20, now_and_then(0.06, 1)) },
  { name: "Phone mount", from: "Brightside", stock: 14, coming: 0, lead: 21, cost: 9, box: 12, sales: yearOf(21, () => 0) },
];
/** The till's export: a row per product and day it sold, through 31-Dec-2025. */
const TILL = Array.from({ length: YEAR }, (_, i) => SHOP.filter((p) => p.sales[i]! > 0).map((p) => ({
  day: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), name: p.name, sold: p.sales[i]!,
}))).flat();

/** Maya's openings: when each one needs everything, where it is, and how many of each item it gets, in ITEMS' order. */
const OPENINGS: [string, string, number, number, (number | "")[]][] = [
  ["Austin", "2026-03-09", 30.27, -97.74, [200, 200, 160, 180, 24, 3, 2, 1, "", ""]],
  ["Denver", "2026-03-20", 39.74, -104.99, [220, 220, 180, 200, 24, 3, 2, 1, 18, 72]],
  ["Nashville", "2026-03-22", 36.16, -86.78, [200, 200, 160, 180, 20, 3, 2, 1, "", ""]],
  ["Phoenix", "2026-04-15", 33.45, -112.07, [220, 220, 180, 200, 24, 3, 2, 1, 16, 64]],
  ["Portland", "2026-05-15", 45.52, -122.68, [180, 180, 140, 160, 20, 2, 2, 1, "", ""]],
  ["Atlanta", "2026-06-12", 33.75, -84.39, [260, 260, 210, 240, 30, 4, 3, 2, 24, 96]],
  ["Chicago", "2026-08-07", 41.88, -87.63, [240, 240, 190, 220, 28, 4, 2, 1, 20, 80]],
  ["Boston", "2026-10-02", 42.36, -71.06, [180, 180, 150, 160, 20, 3, 2, 1, "", ""]],
];
/** Her warehouse: supplier, stock left, how many to keep for surprises, days to get more. */
const ITEMS: [string, string, number, number, number][] = [
  ["Forks", "Table & Co", 420, 0, 5],
  ["Knives", "Table & Co", 260, 0, 5],
  ["Plates", "Table & Co", 500, 0, 5],
  ["Glasses", "Table & Co", 300, 0, 5],
  ["Aprons", "Stitch House", 60, 0, 10],
  ["Tablets", "Northstar Tech", 4, 3, 14],
  ["Fryers", "Kitchen Depot", 1, 2, 21],
  ["Signs", "Bright Signs", 0, 1, 28],
  ["Tables", "Oak & Iron", 10, 18, 21],
  ["Chairs", "Oak & Iron", 80, 72, 21],
];
/** What suppliers owe her, and the day each says it'll come. */
const COMING: [string, number, string][] = [["Knives", 400, "2026-03-12"], ["Tablets", 6, "2026-03-20"], ["Signs", 1, "2026-03-08"], ["Signs", 1, "2026-03-24"]];
const gets = (place: string, item: string) => OPENINGS.find((o) => o[0] === place)![4][ITEMS.findIndex((i) => i[0] === item)] as number;
/** What has gone out by 2-Mar-2026, with the day it arrived or is due. */
const SENT: [string, string, number, string][] = [
  ...ITEMS.slice(0, 8).map(([item]): [string, string, number, string] => ["Austin", item, gets("Austin", item), "2026-02-20"]),
  ...ITEMS.slice(0, 4).map(([item]): [string, string, number, string] => ["Denver", item, gets("Denver", item), "2026-02-26"]),
  ["Denver", "Tables", 18, "2026-03-06"], ["Denver", "Chairs", 40, "2026-02-27"], ["Denver", "Tablets", 3, "2026-03-05"], ["Denver", "Signs", 1, "2026-02-27"],
  ["Nashville", "Forks", 200, "2026-02-27"], ["Nashville", "Fryers", 2, "2026-03-10"],
];

/** Ines's realms, and the column and row each starts at. */
/** What Ines kept on the map before the game, told as it was in 620: a run of the example's own chain says it. */
function inesKept(): KeptThing[] {
  const list = (dir: string): string[] => readdirSync(`demo-vault/${dir}`, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const notes = notesToCube(list("Aurenne").sort().map((path) => ({ path, text: readFileSync(`demo-vault/${path}`, "utf8") })), { mdbaseFor: () => ({}), obsidian: {} } as never);
  const land = new Nodes.HexWorldNode().data({ seed: [1] }).world;
  const past = new Nodes.WorldHistoryNode().data({ world: [land], seed: [7], conflict: [50], notes: [notes] } as never).world;
  const seen = (new Nodes.WorldMapNode().data({ world: [past], year: [620] }).chart as ChartValue).payload as HexMapPayload;
  // The faith that grew out of the comet she wrote of, and the quest after the bell.
  const faith = seen.faiths!.find((x) => x.founded === 619)?.name ?? "a faith of 619";
  const quest = seen.quests!.find((q) => q.about === "Bell of Avenmoor" && q.from <= 620 && (q.to ?? 9999) > 620)?.name ?? "a quest after the bell";
  return ([["faith", faith], ["quest", quest], ["settlement", "Skarmaheim"], ["ruler", "Rogerd III of Lofafjord"], ["find", "Grave of Saldino the Mourner"], ["find", "Bell of Avenmoor"]] as const)
    .map(([kind, name]) => {
      const thing = keepThing(kind, name, seen, 620);
      if (!thing) throw new Error(`Ines kept ${name}, and there is none`);
      return thing;
    });
}

/** The page Ines brings to the table: the plan, its key by room, and what the players shouldn't see. */
const SHEET = `# Tonight

{{ Plan }}

{% for r in Key %}{% if r.Kind == "Room" %}**{{ r.Room }}. {{ r.Find }}.** {{ r["What It Is"] }}

{% endif %}{% endfor %}
## For your eyes only

{% for r in Key %}{% if r.Kind != "Room" %}- **{{ r.Room }}. {{ r.Find }}** ({{ r.Kind | lower }}). {{ r["What It Is"] }}
{% endif %}{% endfor %}`;

/** A group box around the cards named. */
const group = (id: string, at: [number, number], label: string, color: string, members: string[], width: number, height: number): Spec =>
  ({ id, at, cls: "GroupNode", init: { label, members, color, width, height } });

const RECIPES: Recipe[] = [
  {
    pack: "geometry",
    label: "Geometry: figures that solve themselves",
    nodes: [
      note("head", [0, 0], "Geometry", "Every figure card here **solves**: give it enough parts and it works out the rest, drawn to scale. Type into a label on a figure to change it, or clear one to have it solved. Where two figures fit the parts (a chord with a radius fits a short and a long arc), the card says so instead of guessing. The Triangle Solver below reads three triangles from a table and steps through them."),
      card("tris", [c(0), 200], "FrameInputNode", { label: "Triangles" }, {
        frame: [
          { name: "a", cells: [3, 7, ""] }, { name: "b", cells: [4, 9, 8] }, { name: "c", cells: [5, "", ""] },
          { name: "A", cells: ["", "", 40] }, { name: "B", cells: ["", "", 60] }, { name: "C", cells: ["", 50, ""] },
        ],
      }),
      preset("tri", [c(1), 200], "geo-triangle-solver"),
      preset("uc", [c(2), 200], "geo-unit-circle"),
      preset("circ", [c(3), 200], "geo-circle-solver"),
      card("solid", [c(0), 900], "SolidNode", { op: "cone" }),
      preset("poly", [c(1), 900], "geo-polygon-points"),
      preset("pts", [c(2), 900], "geo-two-points"),
      preset("ngon", [c(3), 900], "geo-regular-polygon"),
    ],
    cables: ["tris.frame -> tri.triangles"],
  },
  {
    pack: "timesavers",
    label: "Timesavers: everyday formulas, ready-made",
    nodes: [
      note("head", [0, 0], "Common Excel Timesavers", "The formulas people rebuild in every spreadsheet, as cards: a percent change, a growth rate, a word count, an ordinal, a number spelled out. Each is an ordinary formula card underneath, locked so its formula can't drift; type into its fields or wire values in."),
      preset("pct", [c(0), 220], "ts-percent-change", { before: 80, after: 92 }),
      preset("cagr", [c(1), 220], "ts-cagr", { startval: 10000, endval: 26000, periods: 8 }),
      preset("ord", [c(2), 220], "ts-ordinal", { n: 23 }),
      value("txt", [c(0), 520], "A sentence", "The quick brown fox jumps over the lazy dog", "string"),
      preset("words", [c(1), 520], "ts-count-words"),
      card("spell", [c(2), 520], "SpellNumberNode", undefined, { lit: { value: 1234.5 } }),
      card("rev", [c(0), 780], "ReverseTextNode", undefined, { str: { text: "stressed" } }),
      value("url", [c(1), 780], "A link", "https://solenoid-ngc.com", "string"),
      card("qr", [c(2), 780], "QrCodeNode"),
    ],
    cables: ["txt.value -> words.t", "url.value -> qr.text"],
  },
  {
    pack: "scientific",
    label: "Scientific: roots, systems, fits and seasons",
    nodes: [
      note("head", [0, 0], "Scientific Computing", "Numerical methods as cards. **Polynomial Roots** finds where x³ − 6x² + 11x − 6 crosses zero (at 1, 2 and 3). **Solve** answers the system 2x + y = 3, x + 3y = 5. **Eigen** gives a symmetric matrix's eigenvalues. **Fit Distribution** ranks which distribution best explains a sample, and **Decompose** splits a seasonal series into trend, season and remainder."),
      list("coeffs", [c(0), 220], "Coefficients (x³ … x⁰)", "1, -6, 11, -6"),
      card("roots", [c(1), 220], "PolyRootsNode"),
      table("A", [c(0), 460], "A", "2, 1\n1, 3"),
      list("b", [c(0), 680], "b", "3, 5"),
      card("solve", [c(1), 520], "MatSolveNode"),
      table("S", [c(2), 220], "Symmetric matrix", "2, 1, 0\n1, 2, 1\n0, 1, 2"),
      card("eig", [c(3), 220], "MatEigenNode"),
      list("sample", [c(2), 520], "Sample", "5.0, 5.1, 4.9, 5.0, 5.2, 4.8, 5.0, 5.1, 4.9, 5.0, 5.3, 4.7, 5.0, 5.1, 4.9, 5.0, 5.4, 4.6, 5.0, 5.2, 4.8, 5.0, 5.1, 4.9"),
      card("fit", [c(3), 520], "FitDistributionNode"),
      list("sales", [c(0), 900], "Quarterly sales", "12, 18, 25, 14, 15, 21, 29, 17, 18, 24, 33, 20, 21, 27, 36, 23"),
      card("dec", [c(1), 900], "DecomposeNode", undefined, { lit: { period: 4 } }),
      card("hist", [c(4), 520], "HistogramNode", { label: "The sample's shape" }, { lit: { bins: 8 } }),
      chart("decChart", [c(2), 900], "Trend, season, remainder", "line", "title=Quarterly sales, decomposed;xlabel=quarter"),
    ],
    cables: ["coeffs.list -> roots.coeffs", "A.table -> solve.matrix", "b.list -> solve.b", "S.table -> eig.matrix", "sample.list -> fit.list", "sales.list -> dec.values", "sample.list -> hist.values", "dec.decomposition -> decChart.values"],
  },
  {
    pack: "signals",
    label: "Signals: a noisy wave, cleaned up",
    nodes: [
      note("head", [0, 0], "Signals & Grids", "A signal built from two sine waves, 4 and 16 cycles across 64 samples. **Spectrum** shows both frequencies as peaks; **Smooth** irons out the faster wave; **Find Peaks** marks the slow wave's crests; **Convolve** runs a small averaging kernel along the signal, the same operation as a moving average."),
      card("sig", [c(0), 220], "ExpressionNode", { label: "Signal", expr: "SIN(2*PI()*SEQUENCE(64)/16) + 0.4*SIN(2*PI()*SEQUENCE(64)/4)" }),
      card("spec", [c(1), 220], "SpectrumNode", undefined, { lit: { rate: 64 } }),
      card("smooth", [c(1), 520], "SmoothNode", { op: "savgol" }, { lit: { window: 7, order: 2 } }),
      card("peaks", [c(2), 520], "FindPeaksNode"),
      list("kernel", [c(0), 820], "Kernel", "0.25, 0.5, 0.25"),
      card("conv", [c(1), 820], "ConvolveNode"),
      expr("n", [c(2), 1000], "Sample", "SEQUENCE(64)"),
      frameOf("wave", [c(3), 1000], "Raw and smoothed", ["sample", "raw", "smoothed"]),
      chart("waveChart", [c(4), 1000], "Raw and smoothed", "line", "title=The fast wave smoothed away;xlabel=sample"),
      expr("half", [c(2), 220], "The useful half", "CHOOSECOLS(TAKE(s, 33), 1, 2)"),
      card("specFrame", [c(3), 220], "BuildFrameNode", { label: "Spectrum" }, { str: { headers: "cycles, magnitude" } }),
      chart("specChart", [c(4), 220], "Spectrum", "column", "title=Two frequencies, two peaks;xlabel=cycles per 64 samples;ylabel=magnitude"),
    ],
    cables: [
      "sig.result -> spec.list", "sig.result -> smooth.list", "smooth.result -> peaks.list", "sig.result -> conv.a", "kernel.list -> conv.b",
      "n.result -> wave.vals0", "sig.result -> wave.vals1", "smooth.result -> wave.vals2", "wave.frame -> waveChart.values",
      "spec.result -> half.s", "half.result -> specFrame.matrix", "specFrame.frame -> specChart.values",
    ],
  },
  {
    pack: "datascience",
    label: "Data science: clusters, components, a test",
    nodes: [
      note("head", [0, 0], "Data Science", "Eight points in two clumps. **K-Means** with k = 2 finds the clumps without being told which point is which; **PCA** finds the direction the points spread along most. **Mann–Whitney U** and **KS** ask whether two samples could come from the same population, without assuming either is normal."),
      list("xs", [c(0), 220], "x", "1.0, 1.4, 0.8, 1.2, 5.1, 5.6, 4.8, 5.3"),
      list("ys", [c(0), 400], "y", "2.1, 1.7, 2.4, 1.9, 6.2, 5.8, 6.5, 6.0"),
      frameOf("pts", [c(1), 220], "Points", ["x", "y"]),
      card("km", [c(2), 220], "KMeansNode", undefined, { lit: { k: 2 } }),
      card("pca", [c(2), 520], "PcaNode"),
      frameOf("clustered", [c(3), 220], "Points by cluster", ["x", "y", "cluster"]),
      chart("scatter", [c(4), 220], "Clusters", "scatter", "title=Two clumps, found;x=x;y=y;c=cluster"),
      list("a", [c(0), 860], "Group A", "12, 15, 14, 10, 13, 11"),
      list("b2", [c(0), 1080], "Group B", "18, 21, 19, 22, 17, 20"),
      card("mw", [c(1), 860], "HypothesisTestNode", { op: "mannwhitney" }),
      card("ks", [c(2), 860], "HypothesisTestNode", { op: "ks" }),
    ],
    cables: [
      "xs.list -> pts.vals0", "ys.list -> pts.vals1", "pts.frame -> km.frame", "pts.frame -> pca.frame",
      "xs.list -> clustered.vals0", "ys.list -> clustered.vals1", "km.labels -> clustered.vals2", "clustered.frame -> scatter.values",
      "a.list -> mw.a", "b2.list -> mw.b", "a.list -> ks.a", "b2.list -> ks.b",
    ],
  },
  {
    pack: "electricity",
    label: "Electricity: Ohm's law to the parts drawer",
    nodes: [
      note("head", [0, 0], "Electricity & Circuits", "**Ohm's Law** is one equation that solves for whichever of V, I and R isn't wired: here 9 V across 330 Ω gives the current, which feeds **Power**. An LED needs a series resistor; **E-Series** rounds the exact value to one you can buy. **Parallel Combine** gives three resistors' combined resistance, and the **Resistor Color Code** card reads the bands."),
      value("v", [c(0), 220], "Voltage (V)", 9),
      value("r", [c(0), 420], "Resistance (Ω)", 330),
      preset("ohm", [c(1), 220], "elec-ohms-law"),
      preset("pw", [c(2), 220], "elec-power-vi"),
      preset("led", [c(0), 680], "elec-led-resistor", { vs: 9, vf: 2, i: 0.02 }),
      card("es", [c(1), 680], "ESeriesNode", { op: "E24" }),
      list("rs", [c(2), 680], "Resistors (Ω)", "100, 220, 330"),
      card("par", [c(3), 680], "ParallelCombineNode"),
      card("bands", [c(3), 220], "ResistorCodeNode"),
      preset("tau", [c(0), 940], "elec-rc-tau", { r: 10000, c: 0.0001 }),
      expr("tt", [c(1), 940], "Time (s)", "SEQUENCE(21, 1, 0, 0.25)"),
      preset("charge", [c(2), 940], "elec-cap-charge", { v0: 9, r: 10000, c: 0.0001 }),
      frameOf("chargeFrame", [c(3), 940], "Charging curve", ["t (s)", "V"]),
      chart("chargeChart", [c(4), 940], "Capacitor charging", "line", "title=Charging: 63% after one τ = RC = 1 s;xlabel=t (s);ylabel=V"),
    ],
    cables: [
      "v.value -> ohm.v", "r.value -> ohm.r", "v.value -> pw.v", "ohm.i -> pw.i", "led.result -> es.value", "rs.list -> par.list",
      "tt.result -> charge.t", "tt.result -> chargeFrame.vals0", "charge.result -> chargeFrame.vals1", "chargeFrame.frame -> chargeChart.values",
    ],
  },
  {
    pack: "electromagnetism",
    label: "Electromagnetism: light, charge and fields",
    nodes: [
      note("head", [0, 0], "Electromagnetism", "Green light oscillates about 545 trillion times a second. From that one number: its **wavelength** (the equation solves λ = c / f), its place in the **spectrum**, and the **energy** of one photon (E = hf). Below, the force between two point charges and the field around a current-carrying wire."),
      value("f", [c(0), 220], "Frequency (Hz)", "5.45E+14"),
      card("cc", [c(0), 420], "PhysicsConstantNode", { op: "c" }),
      card("hh", [c(0), 580], "PhysicsConstantNode", { op: "h" }),
      preset("wl", [c(1), 220], "em-wavelength-frequency"),
      card("band", [c(2), 220], "EmSpectrumNode"),
      preset("pe", [c(3), 220], "em-photon-energy"),
      preset("coul", [c(1), 620], "em-coulomb-force", { q1: 1e-6, q2: -2e-6, r: 0.05 }),
      card("ke", [c(0), 760], "PhysicsConstantNode", { op: "ke" }),
      card("mu0", [c(2), 620], "PhysicsConstantNode", { op: "mu0" }),
      preset("bw", [c(3), 620], "em-wire-field", { i: 10, r: 0.02 }),
      expr("rr", [c(0), 940], "Distance (m)", "SEQUENCE(10, 1, 0.02, 0.02)"),
      preset("coulR", [c(1), 940], "em-coulomb-force", { q1: 1e-6, q2: 1e-6 }),
      frameOf("coulFrame", [c(2), 940], "Force by distance", ["r (m)", "F (N)"]),
      chart("coulChart", [c(3), 940], "Inverse square", "line", "title=Twice as far, a quarter the force;xlabel=r (m);ylabel=F (N)"),
    ],
    cables: [
      "f.value -> wl.f", "cc.value -> wl.c", "f.value -> band.freq", "f.value -> pe.f", "hh.value -> pe.h",
      "ke.value -> coul.ke", "ke.value -> coulR.ke", "mu0.value -> bw.mu0",
      "rr.result -> coulR.r", "rr.result -> coulFrame.vals0", "coulR.result -> coulFrame.vals1", "coulFrame.frame -> coulChart.values",
    ],
  },
  {
    pack: "health",
    label: "Health: zones, BMI and daily energy",
    nodes: [
      note("head", [0, 0], "Health & Fitness", "One age drives the heart-rate cards: **Max Heart Rate** (Tanaka's 208 − 0.7 × age), the **Karvonen** target at 70% effort, and the five training **zones**. **BMR** estimates the energy a body uses at rest, and **TDEE** scales it by activity. These are population formulas: a guide, not a diagnosis."),
      value("age", [c(0), 220], "Age (years)", 35),
      card("zones", [c(1), 220], "HrZonesNode", undefined, { lit: { resting: 60 } }),
      preset("mhr", [c(1), 620], "hf-maxhr-tanaka"),
      preset("karv", [c(2), 620], "hf-karvonen", { hrrest: 60, intensity: 0.7 }),
      preset("bmi", [c(0), 900], "hf-bmi", { w: 70, h: 1.75 }),
      preset("bmr", [c(1), 900], "hf-bmr-mifflin-w", { w: 62, hcm: 168 }),
      preset("tdee", [c(2), 900], "hf-tdee", { activity: 1.55 }),
      chart("zoneChart", [c(2), 220], "Training zones", "column", "title=Heart-rate zones;ylabel=bpm"),
    ],
    cables: ["zones.zones -> zoneChart.values", "age.value -> zones.age", "age.value -> mhr.age", "mhr.result -> karv.hrmax", "age.value -> bmr.age", "bmr.result -> tdee.bmr"],
  },
  {
    pack: "fluids",
    label: "Fluids: water through a pipe",
    nodes: [
      note("head", [0, 0], "Fluid Mechanics", "Water at 2 m/s through a 50 mm pipe, worked end to end. The **Reynolds number** says the flow is turbulent; the pipe's **roughness** (it reads the diameter in mm) and **Colebrook** give the friction factor; **Darcy–Weisbach** turns that into the pressure lost over 100 m of pipe. Change the velocity and watch every step follow."),
      value("rho", [c(0), 220], "Density (kg/m³)", 998),
      value("vel", [c(0), 400], "Velocity (m/s)", 2),
      value("d", [c(0), 580], "Diameter (m)", 0.05),
      value("mu", [c(0), 760], "Viscosity (Pa·s)", 0.001),
      preset("re", [c(1), 220], "fl-reynolds"),
      card("rough", [c(1), 640], "PipeRoughnessNode", undefined, { lit: { d: 50 } }),
      card("cb", [c(2), 220], "ColebrookNode"),
      preset("dp", [c(3), 220], "fl-darcy", { len: 100 }),
      expr("vs", [c(0), 1000], "Velocities (m/s)", "SEQUENCE(8, 1, 0.5, 0.5)"),
      preset("re2", [c(1), 1000], "fl-reynolds"),
      card("cb2", [c(2), 1000], "ColebrookNode"),
      preset("dp2", [c(3), 1000], "fl-darcy", { len: 100 }),
      frameOf("sweep", [c(4), 1000], "Pressure drop by velocity", ["v (m/s)", "Δp (Pa)"]),
      chart("sweepChart", [c(5), 1000], "Faster costs more", "line", "title=Pressure drop over 100 m, about v²;xlabel=v (m/s);ylabel=Δp (Pa)"),
    ],
    cables: [
      "rho.value -> re2.rho", "vs.result -> re2.v", "d.value -> re2.d", "mu.value -> re2.mu",
      "re2.result -> cb2.re", "rough.rel -> cb2.rr",
      "cb2.result -> dp2.f", "d.value -> dp2.d", "rho.value -> dp2.rho", "vs.result -> dp2.v",
      "vs.result -> sweep.vals0", "dp2.result -> sweep.vals1", "sweep.frame -> sweepChart.values",
      "rho.value -> re.rho", "vel.value -> re.v", "d.value -> re.d", "mu.value -> re.mu",
      "re.result -> cb.re", "rough.rel -> cb.rr",
      "cb.result -> dp.f", "d.value -> dp.d", "rho.value -> dp.rho", "vel.value -> dp.v",
    ],
  },
  {
    pack: "thermo",
    label: "Thermodynamics: air, heat and humidity",
    nodes: [
      note("head", [0, 0], "Thermodynamics & Air", "The **ideal gas law** solves for whichever of p, V, n and T isn't wired: one mole at 101,325 Pa in 22.4 L comes out near 0 °C. The **Standard Atmosphere** gives the air 3 km up. **Dew point** and **heat index** read a humid afternoon, and **Newton cooling** follows a cup of coffee left on the desk."),
      value("p", [c(0), 220], "Pressure (Pa)", 101325),
      value("vol", [c(0), 400], "Volume (m³)", 0.0224),
      value("n", [c(0), 580], "Amount (mol)", 1),
      card("rgas", [c(0), 760], "PhysicsConstantNode", { op: "rgas" }),
      preset("gas", [c(1), 220], "th-ideal-gas"),
      card("isa", [c(2), 220], "IsaAtmosphereNode", undefined, { lit: { alt: 3000 } }),
      preset("dew", [c(1), 700], "th-dew-point", { rh: 60, tc: 25 }),
      preset("hi", [c(2), 700], "th-heat-index", { tf: 90, rh: 60 }),
      preset("cool", [c(3), 700], "th-newton-cooling", { ta: 20, t0: 90, kk: 0.05, t: 30 }),
      card("ant", [c(3), 220], "AntoineNode", undefined, { lit: { t: 80 } }),
      expr("mins", [c(0), 1000], "Minutes", "SEQUENCE(13, 1, 0, 5)"),
      preset("coolT", [c(1), 1000], "th-newton-cooling", { ta: 20, t0: 90, kk: 0.05 }),
      frameOf("coolFrame", [c(2), 1000], "Coffee by the minute", ["minutes", "°C"]),
      chart("coolChart", [c(3), 1000], "Cooling curve", "line", "title=Coffee cooling toward the room's 20 °C;xlabel=minutes;ylabel=°C"),
    ],
    cables: [
      "p.value -> gas.p", "vol.value -> gas.vol", "n.value -> gas.n", "rgas.value -> gas.R",
      "mins.result -> coolT.t", "mins.result -> coolFrame.vals0", "coolT.result -> coolFrame.vals1", "coolFrame.frame -> coolChart.values",
    ],
  },
  {
    pack: "sets",
    label: "Sets: two lists compared",
    nodes: [
      note("head", [0, 0], "Sets & Comparisons", "Two shopping lists. **Sets** gives what's on either list (union) and what's on both (intersection); **Is In** marks each item of the first list that the second has. **Tally** counts how often each word appears, and **Between** tests which values fall in a range, ends included."),
      list("la", [c(0), 220], "List A", "apple, banana, cherry, date", "string"),
      list("lb", [c(0), 420], "List B", "banana, date, fig", "string"),
      card("union", [c(1), 220], "SetsNode", { op: "union" }),
      card("inter", [c(2), 220], "SetsNode", { op: "intersect" }),
      card("isin", [c(3), 220], "IsInNode"),
      list("words", [c(0), 680], "Votes", "red, blue, red, green, blue, red", "string"),
      card("tally", [c(1), 680], "TallyNode"),
      list("vals", [c(2), 680], "Values", "3, 7, 12, 18"),
      card("btw", [c(3), 680], "BetweenNode", undefined, { str: { lo: "5", hi: "15" } }),
      chart("tallyChart", [c(1), 980], "Votes counted", "column", "title=Red wins"),
    ],
    cables: ["tally.frame -> tallyChart.values", "la.list -> union.a", "lb.list -> union.b", "la.list -> inter.a", "lb.list -> inter.b", "la.list -> isin.a", "lb.list -> isin.b", "words.list -> tally.list", "vals.list -> btw.value"],
  },
  {
    pack: "earthsky",
    label: "Earth & Sky: distance, sun and moon",
    nodes: [
      note("head", [0, 0], "Earth & Sky", "London to New York along the Earth's surface (the **great-circle** distance) and the compass bearing to set out on. For midsummer's day in London: where the **sun** stands, when it **rises and sets**, and the **moon's** phase."),
      preset("gc", [c(0), 200], "es-haversine", { lat1: 51.5074, lon1: -0.1278, lat2: 40.7128, lon2: -74.006 }),
      preset("brg", [c(1), 200], "es-bearing", { lat1: 51.5074, lon1: -0.1278, lat2: 40.7128, lon2: -74.006 }),
      preset("hz", [c(2), 200], "es-horizon", { h: 1.7 }),
      value("day", [c(0), 640], "Date", "21-Jun-2026", "date"),
      card("sun", [c(1), 640], "SolarPositionNode", undefined, { lit: { lat: 51.5, lon: -0.13 } }),
      card("rise", [c(2), 640], "SunriseSunsetNode", undefined, { lit: { lat: 51.5, lon: -0.13 } }),
      card("moon", [c(3), 640], "MoonPhaseNode"),
      expr("hours", [c(0), 1000], "Hours", "SEQUENCE(25, 1, 0, 1)"),
      expr("times", [c(1), 1000], "Through the day", "day + hours/24"),
      card("sunDay", [c(2), 1000], "SolarPositionNode", undefined, { lit: { lat: 51.5, lon: -0.13 } }),
      frameOf("sunFrame", [c(3), 1000], "Sun by the hour", ["hour (UTC)", "elevation (°)"]),
      chart("sunChart", [c(4), 1000], "The sun's arc", "line", "title=Midsummer in London: the sun's height;xlabel=hour (UTC);ylabel=degrees above the horizon"),
    ],
    cables: [
      "day.value -> sun.when", "day.value -> rise.when", "day.value -> moon.when",
      "day.value -> times.day", "hours.result -> times.hours", "times.result -> sunDay.when",
      "hours.result -> sunFrame.vals0", "sunDay.elevation -> sunFrame.vals1", "sunFrame.frame -> sunChart.values",
    ],
  },
  {
    pack: "chemistry",
    label: "Chemistry: from formula to moles",
    nodes: [
      note("head", [0, 0], "Chemistry Basics", "**Molar Mass** reads a formula (H₂O is about 18 g/mol), and the **Moles ↔ Mass** equation turns 36 g of water into moles. **pH** is −log₁₀ of the hydrogen-ion concentration: 0.001 mol/L gives pH 3. **Dilution** and **half-life** below; the **Element** card looks up iron. At the bottom, one Element card reads the first 36 elements, and their **ionization energy** charted against atomic number climbs across each period and drops after every noble gas."),
      card("mm", [c(0), 220], "MolarMassNode", undefined, { str: { formula: "H2O" } }),
      value("m", [c(0), 460], "Mass (g)", 36),
      preset("mol", [c(1), 220], "ch-moles-mass"),
      value("h", [c(2), 220], "[H⁺] (mol/L)", 0.001),
      preset("ph", [c(3), 220], "ch-ph"),
      card("fe", [c(0), 700], "ElementNode", { symbol: "Fe" }),
      preset("dil", [c(1), 700], "ch-dilution", { c1: 2, v1: 0.05, v2: 0.5 }),
      preset("decay", [c(2), 700], "ch-half-life", { n0: 100, t: 11460, thalf: 5730 }),
      expr("years", [c(0), 1100], "Years", "SEQUENCE(11, 1, 0, 2865)"),
      preset("decayT", [c(1), 1100], "ch-half-life", { n0: 100, thalf: 5730 }),
      frameOf("decayFrame", [c(2), 1100], "Carbon-14 by year", ["years", "% left"]),
      chart("decayChart", [c(3), 1100], "Half-life", "line", "title=Carbon-14: half gone every 5,730 years;xlabel=years;ylabel=% left"),
      expr("zs", [c(0), 1440], "Atomic number", "SEQUENCE(36)"),
      card("first", [c(1), 1440], "ElementNode", { label: "Elements 1–36" }),
      card("ie", [c(2), 1440], "GetColumnNode", { label: "Ionization energy" }, { str: { name: "Ionization energy" } }),
      frameOf("ieFrame", [c(2), 1700], "By atomic number", ["Z", "kJ/mol"]),
      chart("ieChart", [c(3), 1440], "Periodic trend", "line", "title=Ionization energy peaks at every noble gas;xlabel=Z;ylabel=kJ/mol"),
    ],
    cables: [
      "m.value -> mol.m", "mm.result -> mol.mm", "h.value -> ph.h",
      "years.result -> decayT.t", "years.result -> decayFrame.vals0", "decayT.result -> decayFrame.vals1", "decayFrame.frame -> decayChart.values",
      "zs.result -> first.symbol", "first.elements -> ie.frame", "first.number -> ieFrame.vals0", "ie.values -> ieFrame.vals1",
      "ieFrame.frame -> ieChart.values",
    ],
  },
  {
    pack: "probability",
    label: "Probability: how sure can you be?",
    nodes: [
      note("head", [0, 0], "Probability", "**Probability Between** shades the chance a value lands in a range: drag its handles. **A/B Test** says how likely it is that version B really converts better than A. **Bootstrap** shows how far an average of twelve deliveries could be from the true one."),
      card("between", [c(0), 220], "ProbabilityBetweenNode"),
      card("ab", [c(1), 220], "AbTestNode"),
      list("days", [c(2), 220], "Delivery days", "3, 5, 4, 6, 2, 8, 5, 4, 7, 3, 5, 6"),
      card("boot", [c(3), 220], "BootstrapNode"),
    ],
    cables: ["days.list -> boot.list"],
  },
  {
    pack: "inventory",
    label: "Inventory: a bike shop's stockroom",
    // Placed by hand in reading order, so the seed needs no tune afterwards.
    nodes: [
      note("head", [0, 0], "Rosa's bike shop", "Rosa runs a bike shop with a small stockroom, and she does the ordering herself. She doesn't want to run out, and she doesn't want boxes piling up either. First she gets the whole shop's order list, then she looks closer at helmets, her trickiest product, and at winter gloves, which she can only buy once.", 560, 150),

      note("n0", [24, 278], "Order list method", "What does Rosa need to order today?\n\nShe keeps one table of what she sells, and her till saves every sale. **Reorder Planner** reads both and learns from each product's own sales how low it can get before she has to order.\n\nThe light set is urgent: it'll sell out before a delivery could get here. Brake pads look low, but more are on the way.", 340, 270),
      card("products", [404, 278], "FrameInputNode", { label: "Shop products" }, {
        frame: [
          { name: "Product", cells: SHOP.map((p) => p.name) },
          { name: "Supplier", cells: SHOP.map((p) => p.from) },
          { name: "In Stock", cells: SHOP.map((p) => p.stock) },
          { name: "On the Way", cells: SHOP.map((p) => p.coming) },
          { name: "Lead Time", cells: SHOP.map((p) => p.lead) },
          { name: "Unit Cost", cells: SHOP.map((p) => p.cost) },
          { name: "Case Size", cells: SHOP.map((p) => p.box) },
        ],
      }),
      card("till", [404, 600], "FrameInputNode", { label: "Last year's sales" }, {
        frame: [
          { name: "Date", type: "date", cells: TILL.map((t) => t.day) },
          { name: "Product", cells: TILL.map((t) => t.name) },
          { name: "Quantity", cells: TILL.map((t) => t.sold) },
        ],
      }),
      card("planner", [720, 278], "ReorderPlannerNode", {}, { str: { incoming: "On the Way", cost: "Unit Cost", case: "Case Size" } }),
      card("due", [1140, 278], "FilterFrameNode", { label: "Products to order", condConfig: { 0: { op: "gt" } }, valueKeys: ["value0"] }, { str: { column0: "Order Quantity", value0: "0" } }),
      card("purchase", [1470, 278], "PickColumnsNode", { label: "Order list" }, { str: { columns: "Supplier, Product, Order Quantity, Order Cost" } }),
      card("bySupplier", [1470, 620], "GroupByFrameNode", { label: "Order cost by supplier", agg: "sum" }, { str: { keys: "Supplier", column: "Order Cost" } }),
      group("g0", [0, 220], "1. Today's orders", "gold", ["n0", "products", "till", "planner", "due", "purchase", "bySupplier"], 1760, 830),

      note("n1", [24, 1138], "Reorder point method", "How low can helmets get before Rosa orders more? Here's the textbook way to work it out.\n\nA delivery takes 10 days, and she wants 95% of them to arrive before she runs out. **Reorder Point** gives the number to order at: what she'll sell while she waits, plus some extra. The extra is the \"Safety stock\".\n\nRosa checks her stock once a day, so she'll often notice a little late. That's why half a day is added to the lead time.", 340, 260),
      card("sales", [24, 1422], "FrameInputNode", { label: "Last year's helmet sales" }, {
        frame: [
          { name: "Day", cells: Array.from({ length: YEAR }, (_, i) => i + 1) },
          { name: "Helmets", cells: yearOf(5, bursts) },
        ],
      }),
      card("daily", [404, 1422], "GetColumnNode", { label: "Daily helmet sales", stat: "sum" }, { str: { name: "Helmets" } }),
      card("mean", [680, 1138], "AggregateNode", { label: "Average daily sales", op: "avg" }),
      card("sd", [680, 1330], "AggregateNode", { label: "Daily sales standard deviation", op: "stdev" }),
      value("lead", [404, 1690], "Lead time (days)", 10),
      card("late", [680, 1540], "ArithmeticNode", { label: "Lead time plus half a day", op: "add" }, { lit: { b: 0.5 } }),
      value("service", [680, 1755], "Target in-stock rate", 0.95),
      card("point", [960, 1260], "ReorderPointNode"),
      card("pointUp", [1250, 1260], "RoundNNode", { label: "Whole-helmet reorder point", op: "roundup" }, { lit: { digits: 0 } }),
      group("g1", [0, 1080], "2. Helmet reorder point", "blue", ["n1", "sales", "daily", "mean", "sd", "lead", "late", "service", "point", "pointUp"], 1454, 849),

      note("n2", [24, 2047], "Order quantity method", "How many helmets should Rosa order at a time?\n\nShipping costs $20 per order, however many she buys. Keeping one helmet on the shelf costs $30 a year. **Order Quantity** gives the number where those two add up to the least.", 640, 130),
      card("size", [960, 2047], "OrderQuantityNode", {}, { lit: { order_cost: 20, storage_cost: 30 } }),
      card("sizeWhole", [1250, 2090], "RoundNNode", { label: "Whole-helmet order quantity", op: "round" }, { lit: { digits: 0 } }),
      group("g2", [0, 1989], "3. Helmet order quantity", "violet", ["n2", "size", "sizeWhole"], 1454, 356),

      note("n3", [1578, 1138], "Reorder point test method", "Would that reorder point have worked last year?\n\nRiding clubs buy helmets 4, 6, or 12 at a time, and **Reorder Point** expects steady sales, so it can't see that coming.\n\nThe first **Inventory Simulator** plays last year back with that reorder point. The second has its \"Reorder point\" left blank, so it finds the lowest one that would have kept 95% of restocks on time. Compare \"On-time restocks\" to see how far off it was, and \"Average stock\" to see how many more helmets the safer number keeps on the shelf.\n\nThe lowest one matches what **Reorder Planner** found for helmets, and the two work it out in completely different ways.", 724, 222),
      card("textbook", [1578, 1380], "InventorySimulatorNode", { label: "Simulation with calculated reorder point", goal: "cycles" }),
      card("found", [1962, 1380], "InventorySimulatorNode", { label: "Simulation with lowest reorder point", goal: "cycles" }),
      group("g3", [1554, 1080], "4. Helmet reorder point test", "teal", ["n3", "textbook", "found"], 772, 1014),

      note("n5", [24, 2463], "Glove order method", "How many winter gloves should Rosa buy?\n\nShe can only order once, before winter. A pair costs her $30 and sells for $80, and leftovers go for $20 in spring.\n\nRunning out costs her $50 a pair, and a leftover costs her only $10. So **One-Time Order** tells her to buy more than she sells in an average winter.", 340, 240),
      list("winters", [404, 2540], "Winter glove sales (pairs)", "248, 195, 290, 231, 312, 214, 268, 242"),
      card("wmean", [680, 2463], "AggregateNode", { label: "Average winter glove sales", op: "avg" }),
      card("wsd", [680, 2658], "AggregateNode", { label: "Winter glove sales standard deviation", op: "stdev" }),
      card("buy", [960, 2463], "OneTimeOrderNode", {}, { lit: { price: 80, cost: 30, leftover_value: 20 } }),
      card("buyWhole", [1250, 2533], "RoundNNode", { label: "Glove order (pairs)", op: "round" }, { lit: { digits: 0 } }),
      group("g5", [0, 2405], "5. Winter glove order", "pink", ["n5", "winters", "wmean", "wsd", "buy", "buyWhole"], 1454, 450),
    ],
    cables: [
      "products.frame -> planner.products", "till.frame -> planner.sales", "planner.orders -> due.frame", "due.frame -> purchase.frame", "due.frame -> bySupplier.frame",
      "sales.frame -> daily.frame", "daily.values -> mean.list", "daily.values -> sd.list", "lead.value -> late.a",
      "mean.result -> point.average_demand", "sd.result -> point.demand_stdev", "late.result -> point.lead_time", "service.value -> point.in_stock_rate",
      "point.reorder -> pointUp.value",
      "daily.summary -> size.demand", "size.result -> sizeWhole.value",
      ...["textbook", "found"].flatMap((f) => [`daily.values -> ${f}.demand`, `lead.value -> ${f}.lead`, `sizeWhole.result -> ${f}.amount`]),
      "pointUp.result -> textbook.point", "service.value -> found.target",
      "winters.list -> wmean.list", "winters.list -> wsd.list", "wmean.result -> buy.expected_demand", "wsd.result -> buy.demand_stdev",
      "buy.result -> buyWhole.value",
    ],
  },
  {
    pack: "distribution",
    label: "Distribution Planning: a year of restaurant openings",
    // Placed by hand in reading order, so the seed needs no tune afterwards.
    nodes: [
      note("head", [0, 0], "Maya's restaurant openings", "Maya runs new openings for a restaurant chain. She knows what every restaurant needs, so nothing here is a forecast. Her job is getting all of it there in time, because a restaurant with no forks can't open. Today is March 2, 2026.", 560, 130),

      note("n1", [24, 258], "Restaurant needs method", "What does every restaurant need?\n\nMaya's table has a row per restaurant and a column per item. The numbers vary, because Atlanta is a lot bigger than Portland, and a blank means that restaurant doesn't need any.\n\nWhen another opening gets approved, she copies a row, changes what's different, and everything else on this page catches up.", 340, 260),
      card("places", [84, 550], "FrameInputNode", { label: "Restaurant needs" }, {
        frame: [
          { name: "Location", cells: OPENINGS.map((o) => o[0]) },
          { name: "Need By", type: "date", cells: OPENINGS.map((o) => o[1]) },
          ...ITEMS.map(([item], i) => ({ name: item, cells: OPENINGS.map((o) => o[4][i]!) })),
        ],
      }),
      group("g1", [0, 200], "1. Restaurant needs", "gold", ["n1", "places"], 388, 620),

      note("n2", [448, 258], "Distribution plan method", "Does every restaurant have what it needs?\n\n**Distribution Plan** checks the needs against Maya's warehouse and everything she's sent. Her stock is counted from before the shipments, so the plan takes those off. **Location Board** draws the answer: a row per restaurant, soonest first. A check means it's all there, and a number is how many are missing.\n\nShe wants everything on site 14 days early, because being late costs a lot more than storing things. Nashville is already into those 14 days, so it's \"At risk\", but it can still make it if she acts now. Denver is \"Late\": it's 2 fryers short with only 1 left in the warehouse, and a new one takes 21 days to come in.", 1100, 180),
      card("warehouse", [448, 740], "FrameInputNode", { label: "Maya's warehouse" }, {
        frame: [
          { name: "Item", cells: ITEMS.map((k) => k[0]) },
          { name: "In Stock", cells: ITEMS.map((k) => k[2] + SENT.filter((x) => x[1] === k[0]).reduce((n, x) => n + x[2], 0)) },
          { name: "Lead Time", cells: ITEMS.map((k) => k[4]) },
          { name: "Safety Stock", cells: ITEMS.map((k) => k[3]) },
          { name: "Supplier", cells: ITEMS.map((k) => k[1]) },
        ],
      }),
      card("coming", [448, 1040], "FrameInputNode", { label: "Supplier orders" }, {
        frame: [
          { name: "Item", cells: COMING.map((x) => x[0]) },
          { name: "Quantity", cells: COMING.map((x) => x[1]) },
          { name: "Arrival", type: "date", cells: COMING.map((x) => x[2]) },
        ],
      }),
      card("sent", [448, 1340], "FrameInputNode", { label: "Shipments so far" }, {
        frame: [
          { name: "Location", cells: SENT.map((x) => x[0]) },
          { name: "Item", cells: SENT.map((x) => x[1]) },
          { name: "Quantity", cells: SENT.map((x) => x[2]) },
          { name: "Arrived", type: "date", cells: SENT.map((x) => x[3]) },
        ],
      }),
      value("today", [448, 470], "Plan date", "2026-03-02", "date"),
      card("plan", [828, 470], "DistributionPlanNode", { counted: "before" }),
      card("board", [1208, 470], "LocationBoardNode"),
      card("big", [1588, 470], "DisplayNode", { label: "Restaurant board" }, { size: [724, 370] }),
      card("sites", [1208, 1090], "FrameInputNode", { label: "Restaurant places" }, {
        frame: [
          { name: "Location", cells: OPENINGS.map((o) => o[0]) },
          { name: "Latitude", cells: OPENINGS.map((o) => o[2]) },
          { name: "Longitude", cells: OPENINGS.map((o) => o[3]) },
        ],
      }),
      card("joined", [1208, 1325], "JoinNode", { label: "Restaurant status and place", how: "inner" }, { str: { leftKey: "Location", rightKey: "Location" } }),
      card("map", [1588, 1090], "UsMapNode", { label: "Restaurant map" }, { size: [724, 580], str: { options: "c=Status; palette=Late:vermilion, At risk:amber, To order:gold, On order:gold, To send:blue, On the way:sky, On site:green; annotate=Location; markersize=9; hover=Location, Need By, Status, Earliest Ready, Waiting On" } }),
      group("g2", [424, 200], "2. Restaurant board", "blue", ["n2", "warehouse", "coming", "sent", "today", "plan", "board", "big", "sites", "joined", "map"], 1912, 1540),

      note("n3", [2396, 258], "Shipping list method", "What should Maya do today?\n\nSend and order anything whose date has come up or already passed. The **Shipping list** is what's in her warehouse, ready to go. The **Order list** is what to buy, by when, and who it's for, with orders for the same item within 90 days of each other put together.\n\nOnce something goes out, she adds it to \"Shipments so far\" and the plan takes it off her stock. Once she orders something, she adds it to \"Supplier orders\".", 780, 180),
      card("sendlist", [2396, 490], "DisplayNode", { label: "Shipping list" }, { size: [780, 420] }),
      card("buylist", [2396, 1020], "DisplayNode", { label: "Order list" }, { size: [780, 600] }),
      group("g3", [2372, 200], "3. Shipping and order lists", "teal", ["n3", "sendlist", "buylist"], 828, 1540),

      note("n4", [1208, 1858], "New dates method", "What if a date changes?\n\nChicago's lease comes through early, and Maya's boss wants it open by March 27 instead of August 7. She puts that in **Edit Frame**, so her real table stays the way it is, and a second **Distribution Plan** works it out.\n\n**Plan Changes** compares the two and has her answer: Chicago can't be ready before March 31, and doing it puts Phoenix at risk too. If her boss still wants it, she changes the date in her real table.", 724, 200),
      card("moves", [448, 2090], "EditFrameNode", { label: "New dates", cellEdits: [{ row: "Chicago", column: "Need By", value: "2026-03-27" }] }, { str: { key: "Location" } }),
      card("plan2", [828, 2090], "DistributionPlanNode", { label: "New distribution plan", counted: "before" }),
      card("changes", [1208, 2090], "PlanChangesNode"),
      card("board2", [1588, 2090], "LocationBoardNode", { label: "New location board" }),
      group("g4", [424, 1800], "4. New dates", "purple", ["n4", "moves", "plan2", "changes", "board2"], 1544, 1090),
    ],
    cables: [
      "places.frame -> plan.needs", "places.frame -> moves.frame", "moves.frame -> plan2.needs",
      ...["plan", "plan2"].flatMap((p) => [`warehouse.frame -> ${p}.stock`, `coming.frame -> ${p}.purchases`, `sent.frame -> ${p}.shipments`, `today.value -> ${p}.today`]),
      "plan.plan -> changes.before", "plan2.plan -> changes.after", "plan2.plan -> board2.plan",
      "plan.plan -> board.plan", "board.chart -> big.in",
      "plan.locations -> joined.left", "sites.frame -> joined.right", "joined.frame -> map.frame",
      "plan.sends -> sendlist.in", "plan.orders -> buylist.in",
    ],
  },
  {
    pack: "worldbuilding",
    label: "Worldbuilding: a campaign in the year 620",
    // Placed by hand in reading order, so the seed needs no tune afterwards.
    nodes: [
      note("head", [0, 0], "Ines's campaign", "Ines runs a tabletop game for five friends. It starts in the year 620, in a world nobody at the table knows yet, her included. She needs a map, a past that explains the present, and an answer when a player asks how far it is.", 620, 130),

      note("n1", [24, 258], "Land method", "What does the world look like?\n\n**Hex World** makes it from a seed: another number is another world. Open World is where she paints. Raise a mountain in the way of the rain, and the land behind it dries out.", 340, 170),
      card("land", [24, 460], "HexWorldNode", { label: "Aurenne" }, { lit: { seed: 1 } }),
      group("g1", [0, 200], "1. Land", "green", ["n1", "land"], 388, 870),

      note("n2", [448, 258], "History method", "Who lives there, and what happened to them?\n\n**Ines's notes** reads her Aurenne folder in Obsidian: three realms, a port, a tower and a comet, a line or two each. **World History** takes all of it as true and makes up the rest. Veymar came apart in 161, and Avenmoor in 610, when its army went unpaid and marched home. Ines didn't plan either.", 620, 170),
      card("vault", [448, 460], "VaultFolderNode", { label: "Ines's notes", folder: "Aurenne" }),
      card("knobs", [448, 850], "ControlsNode", { label: "World settings", controlList: [
        { id: 0, kind: "number", style: "slider", label: "Conflict (%)", value: 50, min: 0, max: 100, step: 5 },
        { id: 1, kind: "number", style: "slider", label: "Pace (km a day)", value: 30, min: 10, max: 80, step: 5 },
      ] }),
      card("past", [828, 460], "WorldHistoryNode", { label: "History of Aurenne" }, { lit: { seed: 7 } }),
      group("g2", [424, 200], "2. History", "purple", ["n2", "vault", "knobs", "past"], 668, 1040),

      note("n3", [1152, 258], "Map method", "What does the map show in 620?\n\n**World Map** is set to the first night of the game. Drag the year back to see how the borders got there, or press play. The tables under it are for the year it's on.", 700, 130),
      card("map", [1152, 430], "WorldMapNode", { label: "Map of Aurenne", kept: inesKept() }, { lit: { year: 620 }, str: { folder: "Aurenne" } }),
      card("big", [1532, 430], "DisplayNode", { label: "Aurenne in 620" }, { size: [980, 740] }),
      group("g3", [1128, 200], "3. Map", "blue", ["n3", "map", "big"], 1420, 1060),

      note("n4", [24, 1378], "Journey method", "How long does the road take?\n\nSaldino the Mourner lost Avenmoor in 610, and a steward hid its great bronze bell that same year and told nobody who lived. The history did that, not Ines. Rogerd III of Tarsk will pay for the bell. The trail starts at Saldino's grave, **Journey** finds the way there from Skarmaheim, and **Map of Aurenne** draws it.", 340, 210),
      card("trip", [448, 1378], "JourneyNode", { label: "To the grave" }, { str: { from: "Skarmaheim", to: "Grave of Saldino the Mourner" } }),
      card("way", [828, 1378], "DisplayNode", { label: "Day by day" }, { size: [660, 330] }),
      group("g4", [0, 1320], "4. Journey", "gold", ["n4", "trip", "way"], 1512, 480),

      note("n6", [24, 1998], "Keeping method", "What goes back into her notes?\n\nWhat she wants to keep. In Open World she pressed Keep on the town they start in, the king who hires them, the bell, the grave and a quest after the bell. She kept a faith too: she had written one line about a comet, and the world made a religion of it. **Keep in Obsidian** gives each a note that starts with its story, and from then on the words are hers. The next world she makes over this vault has them in it, whatever its seed.", 360, 400),
      card("gaz", [448, 1998], "WriteObsidianNode", { label: "Keep in Obsidian", target: "properties", createNotes: true }),
      group("g6", [0, 1940], "6. Kept", "teal", ["n6", "gaz"], 860, 620),

      note("n7", [1228, 2258], "The places method", "What is out there when they arrive?\n\n**World Place** opens one place in a world. **Round the grave** is the country there, nine times finer, with the villages the big map has no room for. **Skarmaheim** is the town they set out from, and **Inside the grave** is the floor plan for the night they go in. Any hex, town or find on a map opens the same way in Open World.", 340, 250),
      card("near", [1608, 2258], "WorldPlaceNode", { label: "Round the grave" }, { str: { place: "Grave of Saldino the Mourner" } }),
      card("city", [1988, 2258], "WorldPlaceNode", { label: "Skarmaheim", scale: "town" }, { str: { place: "Skarmaheim" } }),
      card("grave", [2368, 2258], "WorldPlaceNode", { label: "Inside the grave", scale: "property" }, { str: { place: "Grave of Saldino the Mourner" }, lit: { year: 620 } }),
      group("g7", [1204, 2200], "7. The places", "sky", ["n7", "near", "city", "grave"], 1528, 780),

      note("n8", [24, 3098], "The sheet method", "What does she bring to the table?\n\nOne page. **Plan of the grave** draws the floor, and **Tonight** is a Report that sets it above its key: each room by its number, then what only she should know. Change where they go in **Inside the grave**, or set its Floor to 2 for the lower tomb, and the page is about that. **Put it in the vault** writes it as a note.", 340, 220),
      card("plan", [448, 3098], "WorldMapNode", { label: "Plan of the grave" }),
      card("sheet", [828, 3098], "ReportNode", { label: "Tonight", body: SHEET }, { size: [420, 560] }),
      card("page", [1288, 3098], "WriteObsidianNode", { label: "Put it in the vault", target: "note", subfolder: "Aurenne/Sessions" }, { str: { path: "Tonight" } }),
      group("g8", [0, 3040], "8. Tonight", "pink", ["n8", "plan", "sheet", "page"], 1600, 860),

      note("n5", [1576, 1378], "Rise and fall method", "How did her realms do?\n\nThe census counts every realm every ten years. Kept to her three, it's the story of how the bell came to be lost. **Her realms** says where they began, so the example is the same with no vault to read.", 340, 150),
      card("mine", [1576, 1560], "FrameInputNode", { label: "Her realms" }, { frame: [{ name: "Realm", cells: ["Avenmoor", "Tarsk", "Veymar"] }, { name: "Column", cells: [32, 64, 97] }, { name: "Row", cells: [42, 55, 44] }] }),
      card("hers", [1576, 1800], "JoinNode", { label: "Census of Ines's realms", how: "inner" }, { str: { leftKey: "Realm", rightKey: "Realm" } }),
      card("wide", [1956, 1560], "PivotNode", { label: "A column per realm", agg: "sum" }, { str: { rowFields: "Year", colFields: "Realm", values: "People" } }),
      chart("fate", [2216, 1378], "People of Ines's realms", "line", "xlabel=Year; ylabel=People"),
      group("g5", [1552, 1320], "5. Rise and fall", "vermilion", ["n5", "mine", "hers", "wide", "fate"], 1060, 860),
    ],
    cables: [
      "land.world -> past.world", "mine.frame -> past.starts", "vault.cube -> past.notes", "knobs.number0 -> past.conflict",
      "past.world -> map.world", "past.world -> near.world", "past.world -> city.world", "past.world -> grave.world", "grave.world -> plan.world", "plan.chart -> sheet.Plan", "grave.finds -> sheet.Key", "sheet.document -> page.in", "map.chart -> big.in", "map.notes -> gaz.rows", "past.world -> trip.world", "knobs.number1 -> trip.pace",
      "trip.route -> map.route", "trip.route -> way.in",
      "past.census -> hers.left", "mine.frame -> hers.right", "hers.frame -> wide.frame", "wide.frame -> fate.values",
    ],
  },
];

function make(spec: Spec): Nodes.GraphNode {
  let node: Nodes.GraphNode;
  if (spec.cat) {
    const entry = FLAT_CATALOG.get(spec.cat);
    if (!entry) throw new Error(`no catalog entry ${spec.cat}`);
    node = entry.create() as Nodes.GraphNode;
  } else {
    const Ctor = (Nodes as unknown as Record<string, new (init?: unknown) => Nodes.GraphNode>)[spec.cls!];
    if (!Ctor) throw new Error(`no class ${spec.cls}`);
    node = new Ctor(spec.init);
  }
  const n = node as unknown as { literals?: Record<string, number>; stringLiterals?: Record<string, string>; frameText?: string };
  if (spec.lit) n.literals = { ...(n.literals ?? {}), ...spec.lit };
  if (spec.str) n.stringLiterals = { ...(n.stringLiterals ?? {}), ...spec.str };
  if (spec.frame) {
    n.frameText = JSON.stringify(spec.frame.map((col) => ({
      name: col.name,
      type: col.type ?? (col.cells.every((x) => x === "" || typeof x === "number") ? "number" : "string"),
      cells: col.cells.map(String),
    })));
  }
  return node;
}

const ONLY = process.env.GEN_PACK_SEEDS;
it.skipIf(!ONLY)("writes the example seed of the pack named, or of all of them", () => {
  if (ONLY !== "all" && !RECIPES.some((r) => r.pack === ONLY)) throw new Error(`no recipe for "${ONLY}": ${RECIPES.map((r) => r.pack).join(", ")}, or all`);
  mkdirSync("src/graph/seedGraphs/packs", { recursive: true });
  RECIPES.forEach((r, i) => {
    if (ONLY !== "all" && r.pack !== ONLY) return;
    const pack = BUILTIN_PACKS.find((p) => p.id === r.pack);
    if (!pack) throw new Error(`no pack ${r.pack}`);
    const nodes = r.nodes.map((s) => ({ id: s.id, x: s.at[0], y: s.at[1], ...savedNodeBody(make(s)), ...(s.size ? { size: { w: s.size[0], h: s.size[1] } } : {}) }));
    const connections = r.cables.map((cable) => {
      const m = /^(\S+)\.(\S+) -> (\S+)\.(\S+)$/.exec(cable);
      if (!m) throw new Error(`bad cable ${cable}`);
      return { source: m[1], sourceOutput: m[2], target: m[3], targetInput: m[4] };
    });
    // A preset's constant has no default: the recipe cables its Physics Constant in, as the Add menu does.
    for (const s of r.nodes) {
      const required = (s.cat && (FLAT_CATALOG.get(s.cat)?.companions?.() ?? []).map((c) => c.input)) || [];
      for (const v of required) {
        if (!connections.some((c) => c.target === s.id && c.targetInput === v)) throw new Error(`${r.pack}: ${s.id}.${v} has no constant cabled in`);
      }
    }
    const seed = { v: CURRENT_SAVE_VERSION, order: 5000 + i * 10, label: r.label, group: "Packs", nodes, connections };
    writeFileSync(`src/graph/seedGraphs/packs/${pack.seed}.json`, `${JSON.stringify(seed, null, 2)}\n`);
  });
});
