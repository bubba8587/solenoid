// Writes the service-territory seed: who should cover which site. In: a table of sites (where, how many incidents a
// year, how severe, who covers it today) and a table of operators (home base, how many incidents a year they can take).
// Out: today's cost of driving to every incident, the allocation the Solver finds cheapest within each operator's
// capacity, what that saves in hours and dollars, each operator's load before and after, and the sites that change hands.
//   node scripts/service-territory/gen-seed.mjs [--seed 2026]
// then `npm run -s validate-graph -- scripts/service-territory/seed-graph.json --json`, with the menu fields added,
// is src/graph/seedGraphs/service-territory.json (`node scripts/service-territory/gen-seed.mjs --write` does both).
// Seeded, so the sites are the same on every run.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const seedArg = process.argv.indexOf("--seed");
let state = seedArg > 0 ? Number(process.argv[seedArg + 1]) : 2026;
const rand = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

// Operator, home base, base latitude and longitude, incidents a year they can take.
const OPERATORS = [
  ["OP-01", "Round Rock, TX", 30.5083, -97.6789],
  ["OP-02", "San Marcos, TX", 29.8833, -97.9414],
  ["OP-03", "Little Rock, AR", 34.7465, -92.2896],
  ["OP-04", "Houston, TX", 29.7604, -95.3698],
  ["OP-05", "Birmingham, AL", 33.5186, -86.8104],
  ["OP-06", "Montgomery, AL", 32.3792, -86.3077],
  ["OP-07", "Mobile, AL", 30.6954, -88.0399],
  ["OP-08", "Albany, GA", 31.5785, -84.1557],
  ["OP-09", "Chattanooga, TN", 35.0456, -85.3097],
  ["OP-10", "Knoxville, TN", 35.9606, -83.9207],
];
const CAPACITY = 220;
const INCIDENTS = 1500;

// Area, center, radius in miles, relative share of sites, the bearings land lies on.
const AREAS = [
  ["Austin", 30.27, -97.74, 55, 30],
  ["Round Rock", 30.62, -97.62, 40, 12],
  ["San Marcos", 29.85, -98.02, 40, 12],
  ["Houston", 29.85, -95.45, 60, 30],
  ["Bryan", 30.67, -96.37, 45, 10],
  ["Beaumont", 30.08, -94.13, 40, 10, [180, 360]],
  ["Victoria", 28.81, -97.00, 45, 10],
  ["East Texas", 31.25, -94.90, 70, 16],
  ["Southeast Texas", 29.90, -96.30, 110, 19],
  ["Little Rock", 34.75, -92.29, 50, 22],
  ["Hot Springs", 34.50, -93.06, 30, 6],
  ["Birmingham", 33.52, -86.80, 45, 30],
  ["Tuscaloosa", 33.21, -87.57, 35, 14],
  ["Huntsville", 34.73, -86.59, 40, 20],
  ["Montgomery", 32.37, -86.30, 45, 24],
  ["Mobile", 30.69, -88.04, 35, 18, [-15, 100]],
  ["Dothan", 31.22, -85.39, 35, 12],
  ["Albany", 31.58, -84.16, 45, 22],
  ["Valdosta", 30.83, -83.28, 35, 12],
  ["Waycross", 31.21, -82.35, 30, 8],
  ["Chattanooga", 35.05, -85.31, 45, 28],
  ["Knoxville", 35.96, -83.92, 45, 26],
];
// Far from the clusters, each covered today by the operator named: the sites history handed to whoever took them.
const OUTLIERS = [
  ["Laredo", 27.53, -99.49, "OP-02"],
  ["Corpus Christi", 27.80, -97.40, "OP-04"],
  ["Texarkana", 33.43, -94.05, "OP-03"],
  ["Jonesboro", 35.84, -90.70, "OP-03"],
  ["Nashville", 36.16, -86.78, "OP-10"],
  ["Panama City", 30.16, -85.66, "OP-06"],
  ["Tallahassee", 30.44, -84.28, "OP-07"],
  ["Atlanta", 33.75, -84.39, "OP-05"],
  ["Asheville", 35.60, -82.55, "OP-09"],
];
const SITES = 250;
// Sites covered today by their second-nearest operator, where the two are close calls: territory lines drawn by habit.
const CROSSOVERS = 30;

{
  const want = SITES - OUTLIERS.length;
  const total = AREAS.reduce((t, a) => t + a[4], 0);
  const exact = AREAS.map((a) => (a[4] * want) / total);
  AREAS.forEach((a, i) => { a[4] = Math.floor(exact[i]); });
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0, left = want - AREAS.reduce((t, a) => t + a[4], 0); k < left; k++) AREAS[order[k][1]][4]++;
}

// Mississippi, west Tennessee and the Gulf stay empty: a point that lands there is drawn again.
const offLimits = (lat, lon) =>
  (lat > 30.2 && lat < 35.0 && lon > -91.6 && lon < -88.1) || (lat >= 35.0 && lat < 36.7 && lon > -90.3 && lon < -87.9) ||
  (lon > -97.6 && lon < -93.6 && lat < 27.55 + (lon + 97.6) * 0.5) || (lon > -93.85 && lon < -91.6 && lat < 30.2);
const miles = (lat1, lon1, lat2, lon2) => {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
};
const byDistance = (lat, lon) =>
  OPERATORS.map(([id, , blat, blon]) => ({ id, d: miles(lat, lon, blat, blon) })).sort((a, b) => a.d - b.d);

const sites = [];
for (const [area, lat, lon, radius, n, arc = [0, 360]] of AREAS) {
  for (let k = 0; k < n; k++) {
    let sLat, sLon;
    do {
      const r = radius * Math.sqrt(rand());
      const bearing = ((arc[0] + rand() * (arc[1] - arc[0])) * Math.PI) / 180;
      sLat = lat + (r * Math.cos(bearing)) / 69;
      sLon = lon + (r * Math.sin(bearing)) / (69 * Math.cos((lat * Math.PI) / 180));
    } while (offLimits(sLat, sLon));
    const near = byDistance(sLat, sLon);
    sites.push({ area, lat: sLat, lon: sLon, op: near[0].id, near });
  }
}
const contested = sites.filter((s) => s.near[1].d < s.near[0].d * 1.6 && s.near[1].d < 150);
for (let k = 0; k < CROSSOVERS && contested.length > 0; k++) {
  const s = contested.splice(Math.floor(rand() * contested.length), 1)[0];
  s.op = s.near[1].id;
}
for (const [area, lat, lon, op] of OUTLIERS) {
  const oLat = lat + (rand() - 0.5) * 0.1;
  const oLon = lon + (rand() - 0.5) * 0.1;
  sites.push({ area, lat: oLat, lon: oLon, op, near: byDistance(oLat, oLon) });
}
if (sites.some((x) => offLimits(x.lat, x.lon))) throw new Error("a site landed in Mississippi, west Tennessee or the Gulf");

// Incidents a year: lognormal, so most sites see a few and a handful see many, scaled to INCIDENTS in all.
// Severity: the typical incident's, 1 (a nuisance) to 5 (a shutdown), most sites 2 or 3.
const weight = sites.map(() => Math.exp(0.6 * normal()));
const totalWeight = weight.reduce((a, b) => a + b, 0);
const rows = sites.map((s, i) => ({
  Site: `S-${String(i + 1).padStart(3, "0")}`,
  Area: s.area,
  Latitude: Math.round(s.lat * 10000) / 10000,
  Longitude: Math.round(s.lon * 10000) / 10000,
  "Incidents per Yr": Math.max(1, Math.round((weight[i] * INCIDENTS) / totalWeight)),
  Severity: [1, 2, 2, 2, 3, 3, 3, 4, 4, 5][Math.floor(rand() * 10)],
  "Current Operator": s.op,
}));
const col = (name, type) => ({ name, type, cells: rows.map((r) => r[name]) });
const cc = (id, label, name, expr, init = {}) => ({ id, type: "ComputedColumnNode", init: { label, expr, ...init }, stringLiterals: { name } });
const value = (id, label, v) => ({ id, type: "ValueInputNode", init: { label, value: String(v) } });
const filter = (id, label, column, op, v) => ({ id, type: "FilterFrameNode", init: { label, condConfig: { 0: { op } }, valueKeys: ["frame", "column0", "value0"] },
  stringLiterals: { column0: column, value0: String(v) } });
const sumOf = (id, label) => ({ id, type: "AggregateNode", init: { label, op: "sum" } });

const ROAD_MILES = "ROUND(road * 3958.8 * 2 * ASIN(SQRT(SIN((@[Base Lat] - @Latitude) * PI() / 360)^2 + COS(@Latitude * PI() / 180) * COS(@[Base Lat] * PI() / 180) * SIN((@[Base Lon] - @Longitude) * PI() / 360)^2)), 1)";

const graph = {
  nodes: [
    // ── what we know ──
    { id: "sites", type: "FrameInputNode", init: { label: "Sites" }, frame: [
      col("Site", "string"), col("Area", "string"), col("Latitude", "number"), col("Longitude", "number"),
      col("Incidents per Yr", "number"), col("Severity", "number"), col("Current Operator", "string"),
    ] },
    { id: "operators", type: "FrameInputNode", init: { label: "Operators" }, frame: [
      { name: "Operator", type: "string", cells: OPERATORS.map((o) => o[0]) },
      { name: "Home Base", type: "string", cells: OPERATORS.map((o) => o[1]) },
      { name: "Base Lat", type: "number", cells: OPERATORS.map((o) => o[2]) },
      { name: "Base Lon", type: "number", cells: OPERATORS.map((o) => o[3]) },
      { name: "Capacity", type: "number", cells: OPERATORS.map(() => CAPACITY) },
    ] },
    value("road", "Road factor (road miles per straight mile)", 1.25),
    value("mph", "Average speed (mph)", 50),
    value("rate", "Cost per drive hour ($)", 85),
    value("sevw", "Severity weight (0 ignores it, 1 counts it fully)", 1),
    value("reach", "Farthest a site is served from (road miles)", 300),
    // ── every site with every operator, and what each pairing would cost ──
    { id: "pairs", type: "JoinNode", init: { label: "Every site with every operator", how: "cross" } },
    cc("miles", "Road miles from home base", "Road Miles", ROAD_MILES, { sideVars: ["road"] }),
    cc("hours", "Drive hours a year (round trips)", "Drive Hours", "ROUND(@[Incidents per Yr] * 2 * @[Road Miles] / mph, 1)", { sideVars: ["mph"] }),
    cc("weighted", "Severity-weighted hours", "Weighted Hours", "@[Drive Hours] * @Severity ^ sevw", { sideVars: ["sevw"] }),
    // ── today ──
    cc("is_today", "Is today's operator?", "Today", "@Operator = @[Current Operator]", { addAs: "logical" }),
    filter("today", "Today's allocation", "Today", "eq", "TRUE"),
    // ── the optimized allocation ──
    filter("near", "Within reach", "Road Miles", "lte", ""),
    cc("whole", "One whole operator a site", "Whole", "TRUE", { addAs: "logical" }),
    { id: "solve", type: "SolverNode", init: { label: "Fewest severity-weighted hours within capacity", goal: "min", limitList: [
      { of: "", by: "Site", sign: "eq", limit: 1 },
      { of: "Incidents per Yr", by: "Operator", sign: "le", limit: null, limitColumn: "Capacity" },
    ] }, stringLiterals: { objective: "Weighted Hours" } },
    filter("best", "Optimized allocation", "Amount", "gt", 0.5),
    // ── the comparison ──
    sumOf("h_today", "Drive hours a year, today"),
    { id: "h_today_col", type: "GetColumnNode", init: { label: "Drive Hours" }, stringLiterals: { name: "Drive Hours" } },
    { id: "h_best_col", type: "GetColumnNode", init: { label: "Drive Hours" }, stringLiterals: { name: "Drive Hours" } },
    { id: "uncovered", type: "ExpressionNode", init: { label: "Sites outside reach", expr: "COUNT(today) - COUNT(best)" } },
    { id: "h_best", type: "ExpressionNode", init: { label: "Drive hours a year, optimized", expr: "IF(uncovered > 0, NA(), SUM(hours))" } },
    { id: "saved", type: "ExpressionNode", init: { label: "Saved a year ($)", expr: "ROUND((today - optimized) * rate, 0)" } },
    { id: "kpi", type: "KpiNode", init: { label: "Drive hours a year" }, literals: { goodUp: 0 }, stringLiterals: { options: "title=Drive hours a year, optimized vs today" } },
    cc("plan_today", "Mark as Today", "Plan", '"Today"', { addAs: "text" }),
    cc("plan_best", "Mark as Optimized", "Plan", '"Optimized"', { addAs: "text" }),
    { id: "both", type: "AppendNode", init: { label: "Both allocations" } },
    { id: "summary", type: "PivotNode", init: { label: "Today vs optimized", agg: "sum" },
      stringLiterals: { rowFields: "Plan", values: "Drive Hours, Weighted Hours" } },
    { id: "load", type: "PivotNode", init: { label: "Each operator's load (incidents a year)", agg: "sum" },
      stringLiterals: { rowFields: "Operator, Capacity", colFields: "Plan", values: "Incidents per Yr" } },
    cc("over", "Over capacity today?", "Over Today", "@Today > @Capacity", { addAs: "logical" }),
    // ── the decision: which sites change hands ──
    filter("moved", "Sites that change operator", "Today", "eq", "FALSE"),
    { id: "moved_cols", type: "PickColumnsNode", init: { label: "What moves" },
      stringLiterals: { columns: "Site, Area, Incidents per Yr, Severity, Current Operator, Operator, Drive Hours" } },
    { id: "new_op", type: "RenameNode", init: { label: "Name the new operator" }, stringLiterals: { from: "Operator", to: "New Operator" } },
    { id: "today_hours", type: "PickColumnsNode", init: { label: "Today's hours by site" }, stringLiterals: { columns: "Site, Drive Hours" } },
    { id: "today_hours_ren", type: "RenameNode", init: { label: "As Hours Today" }, stringLiterals: { from: "Drive Hours", to: "Hours Today" } },
    { id: "moved_join", type: "JoinNode", init: { label: "With today's hours", how: "left" }, stringLiterals: { leftKey: "Site" } },
    cc("moved_saved", "Hours each move saves", "Hours Saved", "ROUND(@[Hours Today] - @[Drive Hours], 1)"),
    cc("moved_why", "Why it moves", "Why", 'IF(@[Hours Saved] > 0, "A closer operator", "Takes load off a full operator")', { addAs: "text" }),
    { id: "moved_sort", type: "SortFrameNode", init: { label: "Biggest savings first", dir: "desc" }, stringLiterals: { column: "Hours Saved" } },
    // ── pictures ──
    { id: "map_today", type: "UsMapNode", init: { label: "Today" }, stringLiterals: { options: "c=Current Operator; s=Incidents per Yr; annotate=Site; title=Who covers each site today" } },
    { id: "map_best", type: "UsMapNode", init: { label: "Optimized" }, stringLiterals: { options: "c=Operator; s=Incidents per Yr; annotate=Site; title=Who covers each site, optimized" } },
  ],
  cables: [
    "sites.frame -> pairs.left",
    "operators.frame -> pairs.right",
    "pairs.frame -> miles.frame",
    "road.value -> miles.road",
    "miles.frame -> hours.frame",
    "mph.value -> hours.mph",
    "hours.frame -> weighted.frame",
    "sevw.value -> weighted.sevw",
    "weighted.frame -> is_today.frame",
    "is_today.frame -> today.frame",
    "is_today.frame -> near.frame",
    "reach.value -> near.value0",
    "near.frame -> whole.frame",
    "whole.frame -> solve.options",
    "solve.plan -> best.frame",
    "today.frame -> h_today_col.frame",
    "best.frame -> h_best_col.frame",
    "h_today_col.values -> h_today.list",
    "h_today_col.values -> uncovered.today",
    "h_best_col.values -> uncovered.best",
    "h_best_col.values -> h_best.hours",
    "uncovered.result -> h_best.uncovered",
    "h_today.result -> saved.today",
    "h_best.result -> saved.optimized",
    "rate.value -> saved.rate",
    "h_best.result -> kpi.value",
    "h_today.result -> kpi.prev",
    "today.frame -> plan_today.frame",
    "best.frame -> plan_best.frame",
    "plan_today.frame -> both.f0",
    "plan_best.frame -> both.f1",
    "both.frame -> summary.frame",
    "both.frame -> load.frame",
    "load.frame -> over.frame",
    "best.frame -> moved.frame",
    "moved.frame -> moved_cols.frame",
    "moved_cols.frame -> new_op.frame",
    "today.frame -> today_hours.frame",
    "today_hours.frame -> today_hours_ren.frame",
    "new_op.frame -> moved_join.left",
    "today_hours_ren.frame -> moved_join.right",
    "moved_join.frame -> moved_saved.frame",
    "moved_saved.frame -> moved_why.frame",
    "moved_why.frame -> moved_sort.frame",
    "sites.frame -> map_today.frame",
    "best.frame -> map_best.frame",
  ],
};
const out = new URL("./seed-graph.json", import.meta.url);
writeFileSync(out, JSON.stringify(graph, null, 1) + "\n");

const loads = OPERATORS.map(([id]) => `${id} ${rows.filter((r) => r["Current Operator"] === id).reduce((t, r) => t + r["Incidents per Yr"], 0)}`).join(", ");
console.log(`${rows.length} sites, ${rows.reduce((t, r) => t + r["Incidents per Yr"], 0)} incidents a year; today's load: ${loads}`);

if (process.argv.includes("--write")) {
  const json = JSON.parse(execFileSync("npm", ["run", "-s", "validate-graph", "--", out.pathname, "--json"], { encoding: "utf8", maxBuffer: 1 << 26 }));
  const connections = (json.connections ?? json.cables.map((c) => {
    const [, source, sourceOutput, target, targetInput] = c.match(/^(\w+)\.(\w+) -> (\w+)\.(\w+)$/);
    return { source, sourceOutput, target, targetInput };
  }));
  const { cables: _, ...rest } = json;
  const seed = { v: 2, order: 330, label: "Service territory: who covers which site", group: "Modeling", ...rest, connections };
  writeFileSync(new URL("../../src/graph/seedGraphs/service-territory.json", import.meta.url), JSON.stringify(seed, null, 2) + "\n");
  console.log("wrote src/graph/seedGraphs/service-territory.json");
}
