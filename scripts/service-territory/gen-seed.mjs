// Writes the service-territory seed: who should cover which site. In: a table of sites (where, how many incidents a
// year, who covers it today) and a table of operators (home base, how many incidents a year they can take).
// Out: today's cost of driving to every incident, the allocation the Solver finds cheapest within each operator's
// capacity, the drive hours that saves, each operator's load before and after, and the sites that change hands.
//   node scripts/service-territory/gen-seed.mjs [--seed 2026] [--refetch]
// Road miles and drive times come from OpenStreetMap's roads through the public OSRM server (router.project-osrm.org),
// fetched once and kept in routes.json beside this script; a site that moved, or --refetch, asks the server again.
// then `npm run -s validate-graph -- scripts/service-territory/seed-graph.json --json`, with the menu fields added,
// is src/graph/seedGraphs/service-territory.json (`node scripts/service-territory/gen-seed.mjs --write` does both).
// Seeded, so the sites are the same on every run.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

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
const CROSSOVERS = 70;
// Sites each operator covers today from well outside its patch (its third to fifth nearest, within a day's drive):
// contracts inherited and never redrawn. Every operator has some.
const STRAYS_EACH = 4;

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
const contested = sites.filter((s) => s.near[1].d < s.near[0].d * 2.2 && s.near[1].d < 180);
for (let k = 0; k < CROSSOVERS && contested.length > 0; k++) {
  const s = contested.splice(Math.floor(rand() * contested.length), 1)[0];
  s.op = s.near[1].id;
}
for (let round = 0; round < STRAYS_EACH; round++) {
  for (const [id] of OPERATORS) {
    const far = sites.filter((s) => s.op === s.near[0].id && s.near.slice(2, 5).some((n) => n.id === id && n.d < 230));
    if (far.length > 0) far[Math.floor(rand() * far.length)].op = id;
  }
}
for (const [area, lat, lon, op] of OUTLIERS) {
  const oLat = lat + (rand() - 0.5) * 0.1;
  const oLon = lon + (rand() - 0.5) * 0.1;
  sites.push({ area, lat: oLat, lon: oLon, op, near: byDistance(oLat, oLon) });
}
if (sites.some((x) => offLimits(x.lat, x.lon))) throw new Error("a site landed in Mississippi, west Tennessee or the Gulf");

// Incidents a year: lognormal, so most sites see a few and a handful see many, scaled to INCIDENTS in all.
const weight = sites.map(() => Math.exp(0.6 * normal()));
const totalWeight = weight.reduce((a, b) => a + b, 0);
// Listed by today's operator, as a roster would be; with the routes listed operator by operator below, both maps meet the
// operators in the same order and so give each the same color.
const rows = sites.map((s, i) => ({ s, i })).sort((a, b) => a.s.op.localeCompare(b.s.op) || a.i - b.i).map(({ s, i }, k) => ({
  Site: `S-${String(k + 1).padStart(3, "0")}`,
  Area: s.area,
  Latitude: Math.round(s.lat * 10000) / 10000,
  Longitude: Math.round(s.lon * 10000) / 10000,
  "Incidents per Yr": Math.max(1, Math.round((weight[i] * INCIDENTS) / totalWeight)),
  "Current Operator": s.op,
}));
// Each site's state, from the outlines the US Map draws (lon/lat in hundredths, each ring's points as deltas).
const STATES = JSON.parse(readFileSync(new URL("../../src/graph/geo/usStates.json", import.meta.url), "utf8"));
const inRing = (ring, x, y) => {
  let inside = false;
  const pts = [];
  for (let i = 0, lon = 0, lat = 0; i < ring.length; i += 2) { lon += ring[i]; lat += ring[i + 1]; pts.push([lon / 100, lat / 100]); }
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const stateOf = (lat, lon) => {
  for (const s of STATES) if (s.rings.reduce((n, r) => n + (inRing(r, lon, lat) ? 1 : 0), 0) % 2 === 1) return s.name;
  // On a coast the outline is coarser than the shore: the state whose outline comes nearest.
  let best = null, bestD = Infinity;
  for (const s of STATES) for (const r of s.rings) {
    for (let i = 0, x = 0, y = 0; i < r.length; i += 2) {
      x += r[i]; y += r[i + 1];
      const d = (x / 100 - lon) ** 2 + (y / 100 - lat) ** 2;
      if (d < bestD) { bestD = d; best = s.name; }
    }
  }
  return best;
};
for (const r of rows) r.State = stateOf(r.Latitude, r.Longitude);
const col = (name, type) => ({ name, type, cells: rows.map((r) => r[name]) });

// Every operator's route to every site, by road: miles and minutes one way. OSRM's table takes 100 places a request.
const routesFile = new URL("./routes.json", import.meta.url);
const placesKey = JSON.stringify([OPERATORS.map((o) => [o[2], o[3]]), rows.map((r) => [r.Latitude, r.Longitude])]);
const cached = existsSync(routesFile) ? JSON.parse(readFileSync(routesFile, "utf8")) : null;
let routes = cached?.places === placesKey && !process.argv.includes("--refetch") ? cached.routes : null;
if (!routes) {
  routes = OPERATORS.map(() => []);
  const PER = 100 - OPERATORS.length;
  for (let i = 0; i < rows.length; i += PER) {
    const chunk = rows.slice(i, i + PER);
    const places = [...OPERATORS.map((o) => [o[2], o[3]]), ...chunk.map((r) => [r.Latitude, r.Longitude])];
    const url = `https://router.project-osrm.org/table/v1/driving/${places.map(([la, lo]) => `${lo},${la}`).join(";")}` +
      `?sources=${OPERATORS.map((_, k) => k).join(";")}&destinations=${chunk.map((_, k) => k + OPERATORS.length).join(";")}` +
      "&annotations=distance,duration";
    const r = await (await fetch(url)).json();
    if (r.code !== "Ok") throw new Error(`OSRM: ${r.code} ${r.message ?? ""}`);
    OPERATORS.forEach((_, o) => chunk.forEach((_, k) => routes[o].push([
      Math.round((r.distances[o][k] / 1609.344) * 10) / 10,
      Math.round((r.durations[o][k] / 60) * 10) / 10,
    ])));
    await new Promise((done) => setTimeout(done, 1100));
  }
  writeFileSync(routesFile, JSON.stringify({ source: "router.project-osrm.org, OpenStreetMap data", places: placesKey, routes }) + "\n");
  console.log("fetched routes from OSRM");
}
const routeRows = OPERATORS.flatMap((o, i) => rows.map((r, k) => [o[0], r.Site, ...routes[i][k]]));
const routeCol = (name, j) => ({ name, type: j < 2 ? "string" : "number", cells: routeRows.map((x) => x[j]) });
const cc = (id, label, name, expr, init = {}) => ({ id, type: "ComputedColumnNode", init: { label, expr, ...init }, stringLiterals: { name } });
const value = (id, label, v) => ({ id, type: "ValueInputNode", init: { label, value: String(v) } });
const filter = (id, label, column, op, v) => ({ id, type: "FilterFrameNode", init: { label, condConfig: { 0: { op } }, valueKeys: ["frame", "column0", "value0"] },
  stringLiterals: { column0: column, value0: String(v) } });


const group = (id, label, members, collapsed) => ({ id, type: "GroupNode", init: { label, members, color: "gray", collapsed } });

const graph = {
  nodes: [
    // ── what we know ──
    { id: "g_inputs", type: "GroupNode", init: { label: "Sites, operators and the roads between them", members: ["sites", "operators", "routes", "credit"], color: "gray", collapsed: false } },
    { id: "sites", type: "FrameInputNode", init: { label: "Sites" }, frame: [
      col("Site", "string"), col("Area", "string"), col("State", "string"), col("Latitude", "number"), col("Longitude", "number"),
      col("Incidents per Yr", "number"), col("Current Operator", "string"),
    ] },
    { id: "operators", type: "FrameInputNode", init: { label: "Operators" }, frame: [
      { name: "Operator", type: "string", cells: OPERATORS.map((o) => o[0]) },
      { name: "Home Base", type: "string", cells: OPERATORS.map((o) => o[1]) },
      { name: "Base Lat", type: "number", cells: OPERATORS.map((o) => o[2]) },
      { name: "Base Lon", type: "number", cells: OPERATORS.map((o) => o[3]) },
      { name: "Capacity", type: "number", cells: OPERATORS.map(() => CAPACITY) },
    ] },
    { id: "routes", type: "FrameInputNode", init: { label: "Roads from each home base (OpenStreetMap)" }, frame: [
      routeCol("Operator", 0), routeCol("Site", 1), routeCol("Road Miles", 2), routeCol("Drive Minutes", 3),
    ] },
    { id: "credit", type: "NoteNode", init: { label: "Where the roads come from", body:
      "Road miles and drive minutes, one way, from each operator's home base to each site, routed over OpenStreetMap's roads by OSRM (router.project-osrm.org). Road data © OpenStreetMap contributors, ODbL." } },
    // ── every site with every operator, what each pairing costs, and which pairings are today's ──
    group("g_cost", "Drive hours for every site and operator", ["with_sites", "pairs", "hours", "is_today", "today"], true),
    { id: "with_sites", type: "JoinNode", init: { label: "Each route with its site", how: "inner" }, stringLiterals: { leftKey: "Site", rightKey: "Site" } },
    { id: "pairs", type: "JoinNode", init: { label: "Each route with its operator", how: "inner" }, stringLiterals: { leftKey: "Operator", rightKey: "Operator" } },
    cc("hours", "Drive hours a year (round trips)", "Drive Hours", "ROUND(@[Incidents per Yr] * 2 * @[Drive Minutes] / 60, 1)"),
    cc("is_today", "Is today's operator?", "Today", "@Operator = @[Current Operator]", { addAs: "logical" }),
    filter("today", "Today's allocation", "Today", "eq", "TRUE"),
    // ── the optimized allocation ──
    group("g_solve", "Optimize", ["solve", "best"], false),
    // Covers is Boolean, an operator covering a site or not; each site is covered once, each operator within capacity,
    // and none from more than 300 road miles.
    { id: "solve", type: "SolverNode", init: { label: "Fewest drive hours within capacity", goal: "min", varType: "boolean", limitList: [
      { of: "", by: "Site", sign: "eq", limit: 1 },
      { of: "Incidents per Yr", by: "Operator", sign: "le", limit: null, limitColumn: "Capacity" },
      { measure: "each", of: "", where: "Road Miles", is: 300, isOp: "gt", sign: "eq", limit: 0 },
    ] }, stringLiterals: { variable: "Covers", objective: "Drive Hours" } },
    filter("best", "Optimized allocation", "Covers", "eq", "TRUE"),
    // ── the headline: drive hours today vs optimized ──
    group("g_hours", "Total drive hours", ["h_today_col", "h_best_col"], true),
    // A column's Summary is its total: Sum, the default for numbers.
    { id: "h_today_col", type: "GetColumnNode", init: { label: "Drive hours a year, today" }, stringLiterals: { name: "Drive Hours" } },
    { id: "h_best_col", type: "GetColumnNode", init: { label: "Drive hours a year, optimized" }, stringLiterals: { name: "Drive Hours" } },
    { id: "kpi", type: "KpiNode", init: { label: "Drive hours a year" }, literals: { goodUp: 0 }, stringLiterals: { options: "title=Drive hours a year, optimized vs today" } },
    // ── each operator's load, today vs optimized ──
    group("g_stack", "Both allocations in one table", ["plan_today", "plan_best", "both"], true),
    cc("plan_today", "Mark as Today", "Plan", '"Today"', { addAs: "text" }),
    cc("plan_best", "Mark as Optimized", "Plan", '"Optimized"', { addAs: "text" }),
    { id: "both", type: "AppendNode", init: { label: "Both allocations" } },
    { id: "g_load", type: "GroupNode", init: { label: "Each operator's load", members: ["load", "over"], color: "gray", collapsed: false } },
    { id: "load", type: "PivotNode", init: { label: "Each operator's load (incidents a year)", agg: "sum" },
      stringLiterals: { rowFields: "Operator, Capacity", colFields: "Plan", values: "Incidents per Yr" } },
    cc("over", "Over capacity today?", "Over Today", "@Today > @Capacity", { addAs: "logical" }),
    // ── the board: what's shown, narrowed by state or operator ──
    { id: "g_board", type: "GroupNode", init: { label: "What the board shows, as filtered", members: ["ctl", "show_today", "show_best"], color: "gray", collapsed: false } },
    { id: "ctl", type: "ControlsNode", init: { label: "Filters", controlList: [
      { id: 0, kind: "filter", style: "pills", column: "State", multi: true },
      { id: 1, kind: "filter", style: "search", column: "Operator" },
    ] } },
    filter("show_today", "Today, as filtered", "Plan", "eq", "Today"),
    filter("show_best", "Optimized, as filtered", "Plan", "eq", "Optimized"),
    { id: "moved_site_col", type: "GetColumnNode", init: { label: "Sites that change operator", stat: "count" }, stringLiterals: { name: "Site" } },
    { id: "board", type: "DashboardNode", init: { label: "Service territory", board: { dir: "col", items: [
      { dir: "row", snap: true, items: [{ box: "Filters", w: 2 }, { box: "Drive hours a year", w: 1 }, { box: "Sites changing operator", w: 1 }] },
      { dir: "row", snap: true, h: 560, items: [{ box: "Today", w: 1 }, { box: "Optimized", w: 1 }] },
      { box: "What moves" },
    ] } } },
    // ── the decision: which sites change hands ──
    { id: "g_moves", type: "GroupNode", init: { label: "Which sites change hands", members: ["moved", "moved_cols", "new_op", "moved_site_col"], color: "gray", collapsed: false } },
    filter("moved", "Sites that change operator", "Today", "eq", "FALSE"),
    { id: "moved_cols", type: "PickColumnsNode", init: { label: "What moves" },
      stringLiterals: { columns: "Site, Area, State, Incidents per Yr, Current Operator, Operator" } },
    { id: "new_op", type: "RenameNode", init: { label: "Name the new operator" }, stringLiterals: { from: "Operator", to: "New Operator" } },
    // ── pictures ──
    { id: "g_maps", type: "GroupNode", init: { label: "Who covers each site, today and optimized", members: ["map_today", "map_best"], color: "gray", collapsed: false } },
    { id: "map_today", type: "UsMapNode", init: { label: "Today" }, stringLiterals: { options: "c=Operator; s=Incidents per Yr; annotate=Site; title=Who covers each site today; order=" + OPERATORS.map((o) => o[0]).join(",") + "" } },
    { id: "map_best", type: "UsMapNode", init: { label: "Optimized" }, stringLiterals: { options: "c=Operator; s=Incidents per Yr; annotate=Site; title=Who covers each site, optimized; order=" + OPERATORS.map((o) => o[0]).join(",") + "" } },
  ],
  cables: [
    "routes.frame -> with_sites.left",
    "sites.frame -> with_sites.right",
    "with_sites.frame -> pairs.left",
    "operators.frame -> pairs.right",
    "pairs.frame -> hours.frame",
    "hours.frame -> is_today.frame",
    "is_today.frame -> today.frame",
    "is_today.frame -> solve.options",
    "solve.plan -> best.frame",
    "show_today.frame -> h_today_col.frame",
    "show_best.frame -> h_best_col.frame",
    "h_best_col.summary -> kpi.value",
    "h_today_col.summary -> kpi.prev",
    "today.frame -> plan_today.frame",
    "best.frame -> plan_best.frame",
    "plan_today.frame -> both.f0",
    "plan_best.frame -> both.f1",
    "both.frame -> load.frame",
    "load.frame -> over.frame",
    "both.frame -> ctl.data",
    "ctl.data -> show_today.frame",
    "ctl.data -> show_best.frame",
    "show_best.frame -> moved.frame",
    "moved.frame -> moved_cols.frame",
    "moved_cols.frame -> new_op.frame",
    "new_op.frame -> moved_site_col.frame",
    "show_today.frame -> map_today.frame",
    "show_best.frame -> map_best.frame",
    "ctl.controls -> board.Filters",
    "kpi.chart -> board.Drive hours a year",
    "moved_site_col.summary -> board.Sites changing operator",
    "map_today.chart -> board.Today",
    "map_best.chart -> board.Optimized",
    "new_op.frame -> board.What moves",
  ],
};
const out = new URL("./seed-graph.json", import.meta.url);
writeFileSync(out, JSON.stringify(graph, null, 1) + "\n");

const loads = OPERATORS.map(([id]) => `${id} ${rows.filter((r) => r["Current Operator"] === id).reduce((t, r) => t + r["Incidents per Yr"], 0)}`).join(", ");
console.log(`${rows.length} sites, ${rows.reduce((t, r) => t + r["Incidents per Yr"], 0)} incidents a year; today's load: ${loads}`);

if (process.argv.includes("--write")) {
  const json = JSON.parse(execFileSync("npm", ["run", "-s", "validate-graph", "--", out.pathname, "--json"], { encoding: "utf8", maxBuffer: 1 << 26 }));
  const connections = (json.connections ?? json.cables.map((c) => {
    const [, source, sourceOutput, target, targetInput] = c.match(/^(\w+)\.(\w+) -> (\w+)\.(.+)$/);
    return { source, sourceOutput, target, targetInput };
  }));
  // Cards keep where they stand in the seed now; a new card takes the place of the one it replaced.
  const seedFile = new URL("../../src/graph/seedGraphs/service-territory.json", import.meta.url);
  const was = existsSync(seedFile) ? JSON.parse(readFileSync(seedFile, "utf8")).nodes : [];
  const at = new Map(was.map((n) => [n.id, n]));
  const REPLACED = { routes: "road", credit: "mph", with_sites: "pairs", pairs: "miles" };
  const PLACE = {
    g_inputs: [-24, 1950], credit: [0, 2010], routes: [0, 2200], sites: [0, 2560], operators: [0, 2900],
    pairs: [771, 2467],
    ctl: [4100, 3960], show_today: [4500, 3960], show_best: [4500, 4290],
    map_today: [4900, 3960], map_best: [4900, 4290], board: [5320, 3960],
    moved_site_col: [4950, 1426], g_board: [4076, 3900],
    g_moves: [3587, 1180], g_load: [4261, 2860], g_maps: [4876, 3900],
  };
  for (const n of json.nodes) {
    const old = at.get(n.id) ?? at.get(REPLACED[n.id]);
    // Where `tune-seeds` left it (its Tidy and autofit); a new card starts at its place below until the next tune.
    if (old?.x !== undefined) Object.assign(n, { x: old.x, y: old.y });
    else if (PLACE[n.id]) Object.assign(n, { x: PLACE[n.id][0], y: PLACE[n.id][1] });
    if (old?.init?.width !== undefined && n.type === "GroupNode") Object.assign(n.init, { width: old.init.width, height: old.init.height });
  }
  const { cables: _, ...rest } = json;
  const seed = { v: 2, order: 330, label: "Service territory: who covers which site", group: "Modeling", ...rest, connections };
  writeFileSync(new URL("../../src/graph/seedGraphs/service-territory.json", import.meta.url), JSON.stringify(seed, null, 2) + "\n");
  console.log("wrote src/graph/seedGraphs/service-territory.json");
}
